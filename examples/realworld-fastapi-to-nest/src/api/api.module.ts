// ported from: app/api/routes/api.py, app/api/routes/articles/api.py, app/api/routes/__init__.py
import { Module } from '@nestjs/common';
import { BusinessModule } from '../business/business.module';
import { ArticleAuthorGuard, ArticleGuard, CommentAuthorGuard, CommentGuard, OptionalUserGuard, ProfileGuard, UserGuard } from './auth/guards';
import { ArticlesController } from './controllers/articles.controller';
import { AuthenticationController } from './controllers/authentication.controller';
import { CommentsController } from './controllers/comments.controller';
import { ProfilesController } from './controllers/profiles.controller';
import { TagsController } from './controllers/tags.controller';
import { UsersController } from './controllers/users.controller';

@Module({
  imports: [BusinessModule],
  controllers: [AuthenticationController, UsersController, ProfilesController, ArticlesController, CommentsController, TagsController],
  providers: [OptionalUserGuard, UserGuard, ProfileGuard, ArticleGuard, ArticleAuthorGuard, CommentGuard, CommentAuthorGuard],
})
export class ApiModule {}
