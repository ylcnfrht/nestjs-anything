import { Controller, Get } from '@nestjs/common';
import { ArticlesRepository } from './articles/articles.repository';

// Every tag ever used, in the order first used; tags of deleted articles stay.
@Controller('tags')
export class TagsController {
  constructor(private readonly articles: ArticlesRepository) {}
  @Get()
  async all() {
    return { tags: await this.articles.tagNames() };
  }
}
