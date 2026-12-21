// ported from: app/db/repositories/tags.py, app/api/routes/tags.py
import { Injectable } from '@nestjs/common';
import { TagsRepository } from '../data-access/repositories/tags.repository';

@Injectable()
export class TagsService {
  constructor(private readonly tags: TagsRepository) {}

  all() {
    return this.tags.all();
  }
}
