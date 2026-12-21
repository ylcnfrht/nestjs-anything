// ported from: app/services/__init__.py, app/core/config.py, app/core/settings/app.py
import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { DataAccessModule } from '../data-access/data-access.module';
import { ArticlesService } from './articles.service';
import { CommentsService } from './comments.service';
import { ProfilesService } from './profiles.service';
import { TagsService } from './tags.service';
import { TokenService } from './token.service';
import { UsersService } from './users.service';

const services = [UsersService, ProfilesService, ArticlesService, CommentsService, TagsService, TokenService];

// SECRET_KEY: settings.secret_key (app/core/settings/app.py)
@Module({ imports: [DataAccessModule, JwtModule.register({ secret: process.env.SECRET_KEY ?? 'local-test-secret-not-for-production', signOptions: { algorithm: 'HS256' } })], providers: services, exports: services })
export class BusinessModule {}
