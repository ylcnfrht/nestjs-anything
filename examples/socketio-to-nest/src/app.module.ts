import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { ChatGateway } from './chat.gateway';
import { HelloGateway } from './hello.gateway';

@Module({ controllers: [AppController], providers: [HelloGateway, ChatGateway] })
export class AppModule {}
