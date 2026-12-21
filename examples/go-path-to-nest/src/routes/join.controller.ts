import { Controller, Get, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { query, reply } from '../go/http';
import { Join } from '../go/path';

@Controller('join')
export class JoinController {
  @Get()
  handle(@Req() req: Request, @Res() res: Response) {
    reply(res, 200, { result: Join(...(query(req).get('e') ?? [])) });
  }
}
