// ported from: Features/Tags/TagsController.cs, Features/Tags/List.cs
import { Controller, Get } from '@nestjs/common';
import { PrismaService } from '../db/prisma.service';

@Controller('api/tags')
export class TagsController {
  constructor(private readonly db: PrismaService) {}

  // Every tag ever used (also those no article has any more), in binary order.
  @Get()
  async list() {
    return { tags: (await this.db.tags.findMany({ orderBy: { TagId: 'asc' } })).map((t) => t.TagId) };
  }
}
