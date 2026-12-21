import { Module } from '@nestjs/common';
import { BaseController } from './routes/base.controller';
import { CleanController } from './routes/clean.controller';
import { DirController } from './routes/dir.controller';
import { ExtController } from './routes/ext.controller';
import { IsAbsController } from './routes/isabs.controller';
import { JoinController } from './routes/join.controller';
import { MatchController } from './routes/match.controller';
import { SplitController } from './routes/split.controller';

@Module({ controllers: [CleanController, BaseController, DirController, ExtController, IsAbsController, SplitController, JoinController, MatchController] })
export class AppModule {}
