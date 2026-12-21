// ported from: src/routes/articles.rs, src/database/articles.rs, src/database/comments.rs
import { Module } from '@nestjs/common';
import { ArticlesController } from './articles.controller';
import { ArticlesService } from './articles.service';
import { CommentsController } from './comments.controller';
import { CommentsService } from './comments.service';

@Module({ controllers: [ArticlesController, CommentsController], providers: [ArticlesService, CommentsService] })
export class ArticlesModule {}
