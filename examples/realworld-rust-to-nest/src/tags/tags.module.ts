// ported from: src/routes/tags.rs, src/database/articles.rs
import { Module } from '@nestjs/common';
import { TagsController } from './tags.controller';
import { TagsService } from './tags.service';

@Module({ controllers: [TagsController], providers: [TagsService] })
export class TagsModule {}
