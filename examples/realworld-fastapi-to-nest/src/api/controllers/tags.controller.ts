// ported from: app/api/routes/tags.py, app/models/schemas/tags.py
import { Controller, Get } from '@nestjs/common';
import { TagsService } from '../../business/tags.service';

@Controller('api/tags')
export class TagsController {
  constructor(private readonly tags: TagsService) {}

  @Get()
  async all() {
    return { tags: await this.tags.all() };
  }
}
