import { createHash, timingSafeEqual } from 'node:crypto';
import type { Request, Response, RequestHandler, NextFunction } from 'express';
import type { Config } from './config.js';

export class HttpError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}
export function asyncRoute(fn: (req: Request, res: Response, next: NextFunction) => Promise<void>): RequestHandler {
  return (req, res, next) => { void fn(req, res, next).catch(next); };
}
export function operatorGate(config: Config): RequestHandler {
  const token = config.e.STILLHERE_OPERATOR_TOKEN;
  const digest = (value: string) => createHash('sha256').update(value).digest();
  const expected = token ? digest(`Bearer ${token}`) : undefined;
  return (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (expected && !timingSafeEqual(digest(req.get('authorization') ?? ''), expected)) {
      res.set('WWW-Authenticate', 'Bearer');
      next(new HttpError(401, 'Operator authentication required'));
      return;
    }
    if (!['GET', 'HEAD'].includes(req.method) && req.get('sec-fetch-site') === 'cross-site') {
      next(new HttpError(403, 'Cross-site plan mutation rejected'));
      return;
    }
    next();
  };
}
