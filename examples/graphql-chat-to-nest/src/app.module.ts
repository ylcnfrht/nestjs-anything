// ported from: server/server.go
import { Module } from '@nestjs/common';
import { GraphQLModule } from '@nestjs/graphql';
import { join } from 'node:path';
import { ChatModule } from './chat/chat.module';
import { ChatDriver } from './graphql/chat.driver';

@Module({
  imports: [
    ChatModule,
    // Schema-first: schema.graphql is the legacy SDL, copied as is.
    GraphQLModule.forRoot({ driver: ChatDriver, path: '/query', typePaths: [join(__dirname, '..', 'src', 'graphql', 'schema.graphql')] }),
  ],
})
export class AppModule {}
