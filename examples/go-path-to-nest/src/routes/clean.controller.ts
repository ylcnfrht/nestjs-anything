import { Controller, Get, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Clean } from '../go/path';
import { one } from './one';

@Controller('clean')
export class CleanController {
  @Get()
  handle(@Req() req: Request, @Res() res: Response) {
    one(req, res, Clean);
  }
}
