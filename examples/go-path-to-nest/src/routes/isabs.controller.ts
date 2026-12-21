import { Controller, Get, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { IsAbs } from '../go/path';
import { one } from './one';

@Controller('isabs')
export class IsAbsController {
  @Get()
  handle(@Req() req: Request, @Res() res: Response) {
    one(req, res, IsAbs);
  }
}
