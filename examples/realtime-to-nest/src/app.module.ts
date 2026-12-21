import { Module } from '@nestjs/common';
import { ChatGateway } from './chat.gateway';
import { AppController } from './app.controller';

@Module({ controllers: [AppController], providers: [ChatGateway] })
export class AppModule {}
