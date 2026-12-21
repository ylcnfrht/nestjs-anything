import { Controller, Get, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { get, query, reply } from '../go/http';
import { BadPattern, Match } from '../go/path';

@Controller('match')
export class MatchController {
  @Get()
  handle(@Req() req: Request, @Res() res: Response) {
    const q = query(req);
    let matched: boolean;
    try {
      matched = Match(get(q, 'pattern'), get(q, 'name'));
    } catch (err) {
      if (!(err instanceof BadPattern)) throw err;
      return reply(res, 400, { error: err.message });
    }
    reply(res, 200, { matched });
  }
}
