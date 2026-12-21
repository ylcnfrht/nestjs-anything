// ported from: resolvers.go
import { Module } from '@nestjs/common';
import { ChatResolver, ChatroomResolver, MessageResolver } from './chat.resolver';
import { ChatService } from './chat.service';

@Module({ providers: [ChatService, ChatResolver, ChatroomResolver, MessageResolver] })
export class ChatModule {}
