import type { Request, Response } from 'express';
import { get, query, reply } from '../go/http';

// The legacy one(f): read ?p=, answer {"result": f(p)}.
export const one = (req: Request, res: Response, f: (p: string) => string | boolean) => reply(res, 200, { result: f(get(query(req), 'p')) });
