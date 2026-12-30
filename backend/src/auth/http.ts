import { NextFunction, Request, Response, Router } from 'express';
import rateLimit from 'express-rate-limit';
import mongoose from 'mongoose';
import { z } from 'zod';
import { accountView, Actor, checkCredentials, issueSession, RequestError, revokeSession, roles, sessionActor } from './accounts.js';

const COOKIE = 'insightai_session';
const token = (req: Request) => req.get('Cookie')?.split(';').map((value) => value.trim()).find((value) => value.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1) ?? '';
export const currentSession = (req: Request) => sessionActor(token(req));
const options = { httpOnly: true, sameSite: 'strict' as const, path: '/api' };
export const actorOf = (res: Response): Actor => res.locals.actor;

function logAuth(action: string, actor?: Actor) {
  if (mongoose.connection.readyState !== 1) return;
  const userId = actor?._id ?? '-';
  void mongoose.connection.db?.collection('security_audit')
    .insertOne({ userId, action, subject: userId, at: new Date() }).catch(() => console.warn('Authentication audit write failed.'));
}

export async function requireSession(req: Request, res: Response, next: NextFunction) {
  try {
    const user = await currentSession(req);
    if (!user) return res.status(401).json({ success: false, error: 'Sign in to continue.' });
    res.locals.actor = user;
    next();
  } catch (error) { next(error); }
}

export function requireAdmin(_req: Request, res: Response, next: NextFunction) {
  if (actorOf(res).role !== 'ADMIN') return next(new RequestError(403, 'Administrator access is required.'));
  next();
}

export const asyncRoute = (fn: (req: Request, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) => { void fn(req, res).catch(next); };

export const authRouter = Router();
const login = z.object({ username: z.string().trim().min(1).max(40), password: z.string().min(1).max(256), role: z.enum(roles).optional() });
authRouter.post('/login', rateLimit({ windowMs: 10 * 60_000, limit: 20, skipSuccessfulRequests: true, standardHeaders: true, legacyHeaders: false,
  message: { success: false, error: 'Too many login attempts. Wait before trying again.' } }), asyncRoute(async (req, res) => {
  const input = login.safeParse(req.body);
  if (!input.success) {
    logAuth('auth.login.denied');
    throw new RequestError(400, 'Enter a valid username, password, and account type.');
  }
  const { username, password, role } = input.data;
  const actor = await checkCredentials(username, password);
  if (!actor || (role && actor.role !== role)) {
    logAuth('auth.login.denied');
    throw new RequestError(401, role ? 'Invalid username or password for the selected role.' : 'Invalid username or password.');
  }
  await revokeSession(token(req));
  const session = await issueSession(actor);
  void mongoose.connection.db?.collection('auth_users').updateOne({ _id: actor._id as any }, { $set: { lastLoginAt: new Date() } }).catch(() => undefined);
  logAuth('auth.login', actor);
  res.cookie(COOKIE, session.token, { ...options, maxAge: session.maxAge, secure: req.secure });
  res.json({ user: accountView(actor) });
}));
authRouter.get('/me', requireSession, (_req, res) => res.json({ user: accountView(actorOf(res)) }));
authRouter.post('/logout', asyncRoute(async (req, res) => {
  const actor = await currentSession(req);
  await revokeSession(token(req));
  if (actor) logAuth('auth.logout', actor);
  res.clearCookie(COOKIE, { ...options, secure: req.secure }).status(204).end();
}));
