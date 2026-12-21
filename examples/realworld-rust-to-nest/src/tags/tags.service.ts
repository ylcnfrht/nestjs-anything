// ported from: src/database/articles.rs (tags)
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Article } from '../database/entities';

@Injectable()
export class TagsService {
  constructor(@InjectRepository(Article) private readonly articles: Repository<Article>) {}

  // `select distinct unnest(tag_list) from articles`, no ORDER BY: PostgreSQL's order, as the legacy has it
  async all(): Promise<string[]> {
    const rows: { tag: string }[] = await this.articles.createQueryBuilder('articles').select('distinct unnest(tag_list)', 'tag').getRawMany();
    return rows.map((r) => r.tag);
  }
}
