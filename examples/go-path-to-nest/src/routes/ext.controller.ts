import { Controller, Get, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Ext } from '../go/path';
import { one } from './one';

@Controller('ext')
export class ExtController {
  @Get()
  handle(@Req() req: Request, @Res() res: Response) {
    one(req, res, Ext);
  }
}
