import { Global, MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { ClassSerializerInterceptor } from '@nestjs/common';
import { ApiValidationPipe } from './common/validation';
import { UsersService } from './users/users.service';
import { NotTakenConstraint } from './users/users.dto';
import { TitleFreeConstraint } from './articles/articles.dto';
import { PrismaService } from './db/prisma.service';
import { JwtService } from './auth/jwt.service';
import { AccessGuard, AuthMiddleware } from './auth/auth';
import { UsersRepository } from './users/users.repository';
import { UsersController } from './users/users.controller';
import { ProfilesController } from './profiles/profiles.controller';
import { ArticlesRepository } from './articles/articles.repository';
import { ArticlesService } from './articles/articles.service';
import { ArticlesController } from './articles/articles.controller';
import { CommentsController, CommentsRepository } from './comments/comments.controller';
import { TagsController } from './tags.controller';
import { LegacyGraphqlModule } from './graphql/graphql.module';

@Global()
@Module({ providers: [PrismaService, JwtService, UsersRepository, ArticlesRepository], exports: [PrismaService, JwtService, UsersRepository, ArticlesRepository] })
export class CoreModule {}

@Module({ providers: [UsersService, NotTakenConstraint], controllers: [UsersController] })
export class UsersModule {}

@Module({ controllers: [ProfilesController] })
export class ProfilesModule {}

@Module({ providers: [ArticlesService, TitleFreeConstraint], controllers: [ArticlesController, TagsController] })
export class ArticlesModule {}

@Module({ providers: [CommentsRepository], controllers: [CommentsController] })
export class CommentsModule {}

@Module({
  imports: [CoreModule, UsersModule, ProfilesModule, ArticlesModule, CommentsModule, LegacyGraphqlModule],
  providers: [
    { provide: APP_GUARD, useClass: AccessGuard },
    { provide: APP_PIPE, useClass: ApiValidationPipe },
    { provide: APP_INTERCEPTOR, useClass: ClassSerializerInterceptor },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(AuthMiddleware).forRoutes('*');
  }
}
