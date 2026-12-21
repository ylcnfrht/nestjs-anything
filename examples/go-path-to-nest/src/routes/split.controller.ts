import { Controller, Get, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { get, query, reply } from '../go/http';
import { Split } from '../go/path';

@Controller('split')
export class SplitController {
  @Get()
  handle(@Req() req: Request, @Res() res: Response) {
    const [dir, file] = Split(get(query(req), 'p'));
    reply(res, 200, { dir, file });
  }
}
