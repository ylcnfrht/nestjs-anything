// ported from: src/lib.rs (rocket(): the mounted routes, catchers and fairings)
import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { ArticlesModule } from './articles/articles.module';
import { AuthModule } from './common/auth/auth.module';
import { JsonBodyPipe, JsonContentTypeGuard } from './common/body/json-body';
import { rulesPipe } from './common/body/validation';
import { ApiErrorFilter } from './common/errors/api-error.filter';
import { SortedJsonInterceptor } from './common/http/sorted-json.interceptor';
import { DatabaseModule } from './database/database.module';
import { ProfilesModule } from './profiles/profiles.module';
import { TagsModule } from './tags/tags.module';
import { UsersModule } from './users/users.module';

@Module({
  imports: [DatabaseModule, AuthModule, UsersModule, ProfilesModule, ArticlesModule, TagsModule],
  providers: [
    { provide: APP_FILTER, useClass: ApiErrorFilter },
    { provide: APP_GUARD, useClass: JsonContentTypeGuard },
    // serde reads the body first (400/422 error pages), then the validator rules (422 {"errors": ...})
    { provide: APP_PIPE, useClass: JsonBodyPipe },
    { provide: APP_PIPE, useFactory: rulesPipe },
    { provide: APP_INTERCEPTOR, useClass: SortedJsonInterceptor },
  ],
})
export class AppModule {}
