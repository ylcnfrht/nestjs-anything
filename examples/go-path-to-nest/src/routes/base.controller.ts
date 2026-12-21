import { Controller, Get, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Base } from '../go/path';
import { one } from './one';

@Controller('base')
export class BaseController {
  @Get()
  handle(@Req() req: Request, @Res() res: Response) {
    one(req, res, Base);
  }
}
