import { Controller, Get, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Dir } from '../go/path';
import { one } from './one';

@Controller('dir')
export class DirController {
  @Get()
  handle(@Req() req: Request, @Res() res: Response) {
    one(req, res, Dir);
  }
}
