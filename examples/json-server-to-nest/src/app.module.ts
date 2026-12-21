import { Module } from '@nestjs/common';
import { DbService } from './db/db.service';
import { ResourcesController } from './resources/resources.controller';
import { ResourcesService } from './resources/resources.service';

@Module({
  controllers: [ResourcesController],
  providers: [DbService, ResourcesService],
})
export class AppModule {}
