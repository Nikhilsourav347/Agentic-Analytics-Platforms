import { Router } from 'express';
import { z } from 'zod';
import { Account, accountView, changeAccount, checkCredentials, idSchema, passwordSchema, RequestError } from '../auth/accounts.js';
import { listTeams, Team } from '../auth/access.js';
import { actorOf, asyncRoute } from '../auth/http.js';
import { MongoService } from '../services/database/mongoService.js';
import { listHubs } from '../services/hubs/hubStore.js';
import { deleteNotification, listNotifications, markAllNotificationsRead, markNotificationRead } from '../services/notifications/notificationService.js';

export const profileRouter = Router();

const prefsSchema = z.object({
  theme: z.enum(['light', 'dark', 'system']).optional(),
  currency: z.string().trim().min(1).max(6).optional(),
  locale: z.string().trim().min(2).max(20).optional(),
  timezone: z.string().trim().min(1).max(64).refine((tz) => {
    try { Intl.DateTimeFormat(undefined, { timeZone: tz }); return true; } catch { return false; }
  }, 'Use a valid IANA time zone.').optional(),
  notificationsEnabled: z.boolean().optional(),
  emailAlerts: z.boolean().optional(),
});

const profileUpdateSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  email: z.string().trim().email().max(120).or(z.literal('')).optional(),
  avatarUrl: z.string().max(120_000).refine((v) => !v || /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(v), 'Avatar must be a PNG, JPEG, or WebP image.').optional(),
  preferences: prefsSchema.optional(),
}).strict();

profileRouter.get('/', asyncRoute(async (_req, res) => {
  const actor = actorOf(res);
  const [teams, hubs] = await Promise.all([listTeams(), listHubs(actor, true)]);
  const team = actor.teamId ? teams.find((t) => t._id === actor.teamId) ?? null : null;
  res.json({
    user: accountView(actor),
    team,
    hubs: hubs.map((h) => ({ id: h._id, name: h.name, sourceCount: h.sources.length })),
  });
}));

profileRouter.patch('/', asyncRoute(async (req, res) => {
  const actor = actorOf(res);
  const input = profileUpdateSchema.parse(req.body);
  const update: Record<string, unknown> = {};
  if (input.name !== undefined) update.name = input.name;
  if (input.email !== undefined) update.email = input.email || undefined;
  if (input.avatarUrl !== undefined) update.avatarUrl = input.avatarUrl || undefined;
  if (input.preferences) {
    update.preferences = { ...(actor.preferences ?? {}), ...input.preferences };
  }
  const db = await MongoService.getInstance().getNativeDb();
  const users = db.collection<Account>('auth_users');
  if (Object.keys(update).length) {
    await users.updateOne({ _id: actor._id }, { $set: update });
  }
  const fresh = await users.findOne({ _id: actor._id }, { projection: { passwordHash: 0, credentialVersion: 0 } });
  res.json({ user: fresh });
}));

profileRouter.post('/password', asyncRoute(async (req, res) => {
  const actor = actorOf(res);
  const { currentPassword, newPassword } = z.object({
    currentPassword: z.string().min(1).max(256),
    newPassword: passwordSchema,
  }).parse(req.body);
  if (currentPassword === newPassword) throw new RequestError(400, 'Choose a new password different from your current password.');
  const verified = await checkCredentials(actor.username, currentPassword);
  if (!verified || verified._id !== actor._id) throw new RequestError(401, 'Current password is incorrect.');
  await changeAccount(actor._id, {}, newPassword);
  const db = await MongoService.getInstance().getNativeDb();
  await db.collection('security_audit').insertOne({ userId: actor._id, action: 'auth.password.changed', subject: actor._id, at: new Date() });
  res.json({ changed: true, message: 'Password updated. Please sign in again.' });
}));

profileRouter.get('/notifications', asyncRoute(async (_req, res) => {
  res.json(await listNotifications(actorOf(res)._id));
}));

profileRouter.post('/notifications/:id/read', asyncRoute(async (req, res) => {
  const ok = await markNotificationRead(actorOf(res)._id, z.string().uuid().parse(req.params.id));
  if (!ok) throw new RequestError(404, 'Notification was not found.');
  res.status(204).end();
}));

profileRouter.post('/notifications/read-all', asyncRoute(async (_req, res) => {
  await markAllNotificationsRead(actorOf(res)._id);
  res.status(204).end();
}));

profileRouter.delete('/notifications/:id', asyncRoute(async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  if (!await deleteNotification(actorOf(res)._id, id)) throw new RequestError(404, 'Notification was not found.');
  res.status(204).end();
}));

profileRouter.get('/team', asyncRoute(async (_req, res) => {
  const actor = actorOf(res);
  if (!actor.teamId) return res.json({ team: null, members: [] });
  const db = await MongoService.getInstance().getNativeDb();
  const [team, members] = await Promise.all([
    db.collection<Team>('auth_teams').findOne({ _id: actor.teamId }),
    db.collection<Account>('auth_users').find({ teamId: actor.teamId, enabled: true }, { projection: { passwordHash: 0, credentialVersion: 0, email: 0, preferences: 0 } }).sort({ name: 1 }).limit(100).toArray(),
  ]);
  res.json({
    team,
    members: members.map((m) => ({ _id: m._id, name: m.name, username: m.username, role: m.role })),
  });
}));

profileRouter.post('/clear-cache', asyncRoute(async (_req, res) => {
  const actor = actorOf(res);
  const db = await MongoService.getInstance().getNativeDb();
  await db.collection('security_audit').insertOne({ userId: actor._id, action: 'user.cache.cleared', subject: actor._id, at: new Date() });
  res.json({ cleared: true });
}));
