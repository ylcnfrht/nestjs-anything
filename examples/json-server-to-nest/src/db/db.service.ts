import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { rename, writeFile } from 'node:fs/promises';
import { Injectable } from '@nestjs/common';

export type Item = Record<string, unknown>;
export type Data = Record<string, unknown>;

export const randomId = () => randomBytes(8).toString('base64url');
export const isItem = (v: unknown): v is Item => typeof v === 'object' && v !== null && !Array.isArray(v);

// The database is one JSON file, given on the command line like `json-server db.json`.
// shortcut: no file watcher (json-server reloads the file when someone else edits it); add fs.watch if that is needed.
@Injectable()
export class DbService {
  readonly file = process.argv[2] ?? 'db.json';
  data: Data = this.read();

  private read(): Data {
    const text = readFileSync(this.file, 'utf8');
    const data: Data = text.trim() === '' ? {} : JSON.parse(text);
    delete data['$schema'];
    // Every item of a collection gets a string id: numbers are turned into strings, missing ones are generated.
    for (const value of Object.values(data)) {
      if (!Array.isArray(value)) continue;
      for (const item of value) {
        if (typeof item.id === 'number') item.id = String(item.id);
        if (item.id === undefined) item.id = randomId();
      }
    }
    return data;
  }

  async write(): Promise<void> {
    const tmp = `${this.file}.tmp`;
    await writeFile(tmp, JSON.stringify({ ...this.data, $schema: './node_modules/json-server/schema.json' }, null, 2));
    await rename(tmp, this.file);
  }
}
