// ported from: Program.cs, ServicesExtensions.cs
import { ClassSerializerInterceptor, Global, MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { PrismaService } from './db/prisma.service';
import { JwtService } from './auth/jwt.service';
import { AuthenticationMiddleware, AuthorizeGuard } from './auth/auth';
import { ModelBindingInterceptor } from './common/model-binding';
import { ApiValidationPipe } from './common/validation';
import { UsersController } from './users/users.controller';
import { UsersService } from './users/users.service';
import { ProfilesController } from './profiles/profiles.controller';
import { ProfilesService } from './profiles/profiles.service';
import { ArticlesController } from './articles/articles.controller';
import { ArticlesService } from './articles/articles.service';
import { CommentsController } from './comments/comments.controller';
import { CommentsService } from './comments/comments.service';
import { TagsController } from './tags/tags.controller';

@Global()
@Module({ providers: [PrismaService, JwtService], exports: [PrismaService, JwtService] })
export class CoreModule {}

@Module({ providers: [UsersService], controllers: [UsersController] })
export class UsersModule {}

@Module({ providers: [ProfilesService], controllers: [ProfilesController] })
export class ProfilesModule {}

@Module({ providers: [ArticlesService], controllers: [ArticlesController, TagsController] })
export class ArticlesModule {}

@Module({ providers: [CommentsService], controllers: [CommentsController] })
export class CommentsModule {}

// Order per request: authentication (middleware) -> @Authorize (guard) -> binding (interceptor) -> request rules
// (pipe) -> handler; the serializer writes the answers.
@Module({
  imports: [CoreModule, UsersModule, ProfilesModule, ArticlesModule, CommentsModule],
  providers: [
    { provide: APP_GUARD, useClass: AuthorizeGuard },
    { provide: APP_INTERCEPTOR, useClass: ClassSerializerInterceptor },
    { provide: APP_INTERCEPTOR, useClass: ModelBindingInterceptor },
    { provide: APP_PIPE, useClass: ApiValidationPipe },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(AuthenticationMiddleware).forRoutes('*');
  }
}
