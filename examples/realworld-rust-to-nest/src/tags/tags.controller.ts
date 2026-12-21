// ported from: src/routes/tags.rs
import { Controller, Get } from '@nestjs/common';
import { TagsService } from './tags.service';

@Controller('api/tags')
export class TagsController {
  constructor(private readonly tags: TagsService) {}

  @Get()
  async list() {
    return { tags: await this.tags.all() };
  }
}
