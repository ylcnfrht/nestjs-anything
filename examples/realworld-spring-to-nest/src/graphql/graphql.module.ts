// ported from: src/main/resources/schema/schema.graphqls, src/main/java/io/spring/graphql/SecurityUtil.java
// The legacy GraphQL API at /graphql, schema-first: schema.graphqls is the legacy SDL copied as is, so field order,
// nullability and the union stay what clients know. Apollo runs it (DECISIONS.md says why), with the legacy error
// shapes (legacy-errors.ts) and the legacy endpoint's HTTP handling in front (transport.ts, registered in main.ts).
import { Module } from '@nestjs/common';
import { GraphQLModule } from '@nestjs/graphql';
import { ApolloDriver, type ApolloDriverConfig } from '@nestjs/apollo';
import type { Request } from 'express';
import { join } from 'node:path';
import { JwtService } from '../auth/jwt.service';
import { tokenOf } from '../auth/auth';
import { UsersRepository } from '../users/users.repository';
import { ArticlesService } from '../articles/articles.service';
import { CommentsRepository } from '../comments/comments.controller';
import { ApolloServerPluginCacheControlDisabled } from '@apollo/server/plugin/disabled';
import { formatError, legacyResponse } from './legacy-errors';
import { ArticleFields, ArticlePayloadFields, ArticleQueries, ProfileArticles } from './article.resolver';
import { ArticleMutations } from './article-mutation.resolver';
import { ArticleComments, CommentFields, CommentMutations, CommentPayloadFields } from './comment.resolver';
import { UserFields, UserMutations, UserPayloadFields, UserQueries, UserResultType } from './user.resolver';

@Module({
  imports: [
    GraphQLModule.forRootAsync<ApolloDriverConfig>({
      driver: ApolloDriver,
      inject: [JwtService, UsersRepository],
      useFactory: (jwt: JwtService, users: UsersRepository) => ({
        typePaths: [join(__dirname, '..', '..', 'src', 'graphql', 'schema.graphqls')],
        path: '/graphql',
        playground: false,
        introspection: true, // the legacy endpoint answers __schema
        csrfPrevention: false, // the legacy endpoint takes any content type (transport.ts)
        stringifyResult: (value) => JSON.stringify(value), // Apollo's default ends the body with a newline; the legacy one does not
        formatError,
        // No cache-control of Apollo's own: the legacy answers carry Spring Security's (common/http.ts).
        plugins: [legacyResponse, ApolloServerPluginCacheControlDisabled() as any], // ESM and CJS typings of @apollo/server do not mix
        // The caller, like the legacy JWT filter: a valid token of an existing user, or nobody (never an error).
        context: async ({ req }: { req: Request }) => {
          const id = tokenOf(req.headers.authorization) ? jwt.subject(tokenOf(req.headers.authorization)!) : null;
          return { req, user: (id && (await users.byId(id))) || undefined };
        },
      }),
    }),
  ],
  providers: [ArticlesService, CommentsRepository, ArticleQueries, ProfileArticles, ArticlePayloadFields, ArticleFields, ArticleMutations, ArticleComments, CommentPayloadFields, CommentFields, CommentMutations, UserQueries, UserPayloadFields, UserFields, UserResultType, UserMutations],
})
export class LegacyGraphqlModule {}
