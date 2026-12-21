// ported from: app/db/repositories/base.py, app/db/queries/queries.py, app/api/dependencies/database.py
import { Global, Module } from '@nestjs/common';
import { Database } from './database';
import { ArticlesRepository } from './repositories/articles.repository';
import { CommentsRepository } from './repositories/comments.repository';
import { ProfilesRepository } from './repositories/profiles.repository';
import { TagsRepository } from './repositories/tags.repository';
import { UsersRepository } from './repositories/users.repository';

const repositories = [Database, UsersRepository, ProfilesRepository, ArticlesRepository, CommentsRepository, TagsRepository];

@Global()
@Module({ providers: repositories, exports: repositories })
export class DataAccessModule {}
