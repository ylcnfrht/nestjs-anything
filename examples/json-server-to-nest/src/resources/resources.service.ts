import { Injectable } from '@nestjs/common';
import { pluralize, singularize } from 'inflection';
import sortOn from 'sort-on';
import { DbService, Item, randomId } from '../db/db.service';
import { ListParams, matchesWhere, paginate, Page } from '../db/query';

const asList = (v: string | string[] | undefined): string[] => (v === undefined ? [] : Array.isArray(v) ? v : [v]);

// A top-level key of the database is a resource: an array is a collection (/posts, /posts/:id), anything else a
// single object (/profile). Lookups read the plain object, prototype included, as json-server does:
// GET /__proto__ answers {} and GET /toString an empty 200.
@Injectable()
export class ResourcesService {
  constructor(private readonly db: DbService) {}

  private get(name: string): any {
    return this.db.data[name];
  }

  find(name: string, { where, sort, page, perPage, embed }: ListParams): unknown {
    const items = this.get(name);
    if (!Array.isArray(items)) return items;
    let results: Item[] = items;
    for (const related of asList(embed)) results = results.map((item) => this.embed(name, item, related));
    results = results.filter((item) => matchesWhere(item, where));
    if (sort) results = sortOn(results, sort.split(','));
    return page === undefined ? results : (paginate(results, page, perPage ?? 10) as Page<Item>);
  }

  findById(name: string, id: string, embed?: string | string[]): Item | undefined {
    const items = this.get(name);
    if (!Array.isArray(items)) return undefined;
    let item: Item | undefined = items.find((i) => i.id === id);
    for (const related of asList(embed)) if (item !== undefined) item = this.embed(name, item, related);
    return item;
  }

  // ?_embed=user on /posts adds the user whose id is post.userId; ?_embed=comments adds the comments whose postId
  // is post.id. Singular or plural is decided by the word itself.
  private embed(name: string, item: Item, related: string): Item {
    if (singularize(related) === related) {
      // Named like json-server's variable: a non-array here fails with the same TypeError text.
      const relatedData = this.get(pluralize(related));
      if (!relatedData) return item;
      return { ...item, [related]: relatedData.find((r: Item) => r.id === item[`${related}Id`]) };
    }
    const relatedData = this.get(related);
    if (!relatedData) return item;
    const foreignKey = `${singularize(name)}Id`;
    return { ...item, [related]: relatedData.filter((r: Item) => r[foreignKey] === item.id) };
  }

  async create(name: string, body: Item): Promise<Item | undefined> {
    const items = this.get(name);
    if (!Array.isArray(items)) return undefined;
    const item = { ...body, id: randomId() };
    items.push(item);
    await this.db.write();
    return item;
  }

  // PUT replaces a single-object resource, PATCH merges into it. Collections are not replaced as a whole.
  async replace(name: string, body: Item, merge: boolean): Promise<unknown> {
    const current = this.get(name);
    if (current === undefined || Array.isArray(current)) return undefined;
    const next = (this.db.data[name] = merge ? { ...current, ...body } : body);
    await this.db.write();
    return next;
  }

  // The id in the URL wins over an id in the body.
  async replaceById(name: string, id: string, body: Item, merge: boolean): Promise<Item | undefined> {
    const items = this.get(name);
    if (!Array.isArray(items)) return undefined;
    const index = items.findIndex((i) => i.id === id);
    if (index === -1) return undefined;
    const next = merge ? { ...items[index], ...body, id } : { ...body, id };
    items.splice(index, 1, next);
    await this.db.write();
    return next;
  }

  // Deleting a post sets postId to null everywhere else; ?_dependent=comments then deletes every comment whose
  // postId is null (including ones that were null before).
  async remove(name: string, id: string, dependent?: string | string[]): Promise<Item | undefined> {
    const items = this.get(name);
    if (!Array.isArray(items)) return undefined;
    const index = items.findIndex((i) => i.id === id);
    if (index === -1) return undefined;
    const [removed] = items.splice(index, 1);
    const foreignKey = `${singularize(name)}Id`;
    const dependents = asList(dependent);
    for (const [key, value] of Object.entries(this.db.data)) {
      if (key === name || !Array.isArray(value)) continue;
      for (const other of value) if (other[foreignKey] === id) other[foreignKey] = null;
    }
    for (const [key, value] of Object.entries(this.db.data)) {
      if (key !== name && dependents.includes(key) && Array.isArray(value)) this.db.data[key] = value.filter((other) => other[foreignKey] !== null);
    }
    await this.db.write();
    return removed;
  }
}
