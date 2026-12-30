import { Router } from 'express';
import { z } from 'zod';
import { Account, accountView, changeAccount, createAccount, idSchema, passwordSchema, RequestError, usernameSchema } from '../auth/accounts.js';
import { accessibleDatasets, datasetTeams, Team } from '../auth/access.js';
import { actorOf, asyncRoute } from '../auth/http.js';
import { MongoService } from '../services/database/mongoService.js';
import { listHubs } from '../services/hubs/hubStore.js';

export const teamRouter = Router();

function requireTeamLeaderOrAdmin(actor: ReturnType<typeof actorOf>) {
  if (actor.role !== 'ADMIN' && actor.role !== 'TEAM_LEADER') {
    throw new RequestError(403, 'Team management access is required.');
  }
  if (actor.role === 'TEAM_LEADER' && !actor.teamId) {
    throw new RequestError(403, 'No team is assigned to your account.');
  }
}

async function audit(actorId: string, action: string, subject: string) {
  await (await MongoService.getInstance().getNativeDb()).collection('security_audit')
    .insertOne({ userId: actorId, action, subject, at: new Date() });
}

teamRouter.get('/overview', asyncRoute(async (_req, res) => {
  const actor = actorOf(res);
  requireTeamLeaderOrAdmin(actor);
  const db = await MongoService.getInstance().getNativeDb();
  const teamId = actor.role === 'ADMIN' ? null : actor.teamId;
  const userQuery = teamId ? { teamId } : {};
  const [members, teams, datasets, hubs] = await Promise.all([
    db.collection<Account>('auth_users').find(userQuery, { projection: { passwordHash: 0, credentialVersion: 0 } }).sort({ username: 1 }).limit(200).toArray(),
    teamId ? db.collection<Team>('auth_teams').find({ _id: teamId }).toArray() : db.collection<Team>('auth_teams').find().sort({ name: 1 }).toArray(),
    accessibleDatasets(actor),
    listHubs(actor),
  ]);
  res.json({
    teamId: actor.teamId,
    teams,
    members: members.map((m) => accountView(m as any)),
    datasets: datasets.map((d) => ({ id: d.id, title: d.title })),
    hubs: hubs.map((h) => ({ id: h._id, name: h.name, memberIds: h.memberIds, ownerId: h.ownerId, teamId: h.teamId, sourceCount: h.sources.length })),
  });
}));

teamRouter.post('/workers', asyncRoute(async (req, res) => {
  const actor = actorOf(res);
  requireTeamLeaderOrAdmin(actor);
  const input = z.object({
    username: usernameSchema,
    name: z.string().trim().min(1).max(80),
    email: z.string().trim().email().max(120).optional(),
    password: passwordSchema,
    datasetIds: z.array(idSchema).max(100).default([]),
    teamId: idSchema.optional(),
    role: z.string().optional(),
  }).parse(req.body);

  // Team Leaders can ONLY create WORKER accounts inside their own team.
  if (actor.role === 'TEAM_LEADER') {
    if (input.role && input.role !== 'WORKER') {
      throw new RequestError(403, 'Team Leaders can only create Worker accounts.');
    }
    if (input.teamId && input.teamId !== actor.teamId) {
      throw new RequestError(403, 'Team Leaders cannot create accounts in other teams.');
    }
  }
  const targetTeam = actor.role === 'TEAM_LEADER' ? actor.teamId! : (input.teamId ?? actor.teamId ?? null);
  const byDataset = await datasetTeams();
  if (actor.role === 'TEAM_LEADER' && input.datasetIds.some((id) => byDataset.get(id) !== targetTeam)) {
    throw new RequestError(403, 'You can only assign datasets belonging to your team.');
  }

  const created = await createAccount({
    username: input.username,
    name: input.name,
    role: 'WORKER',
    enabled: true,
    teamId: targetTeam,
    datasetIds: input.datasetIds,
  }, input.password);
  if (input.email) {
    await (await MongoService.getInstance().getNativeDb()).collection<Account>('auth_users')
      .updateOne({ _id: created._id }, { $set: { email: input.email } });
  }
  await audit(actor._id, 'team.worker.created', created._id);
  res.status(201).json({ user: { ...created, email: input.email } });
}));

teamRouter.patch('/workers/:id', asyncRoute(async (req, res) => {
  const actor = actorOf(res);
  requireTeamLeaderOrAdmin(actor);
  const workerId = idSchema.parse(req.params.id);
  const db = await MongoService.getInstance().getNativeDb();
  const target = await db.collection<Account>('auth_users').findOne({ _id: workerId });
  if (!target) throw new RequestError(404, 'User was not found.');

  if (actor.role === 'TEAM_LEADER') {
    if (target.role !== 'WORKER' || target.teamId !== actor.teamId) {
      throw new RequestError(403, 'Team Leaders can only manage Workers within their own team.');
    }
  }

  const input = z.object({
    name: z.string().trim().min(1).max(80).optional(),
    enabled: z.boolean().optional(),
    datasetIds: z.array(idSchema).max(100).optional(),
    password: passwordSchema.optional(),
    role: z.string().optional(),
    teamId: idSchema.nullable().optional(),
  }).parse(req.body);

  if (actor.role === 'TEAM_LEADER') {
    if (input.role && input.role !== 'WORKER') throw new RequestError(403, 'Team Leaders cannot modify roles.');
    if (input.teamId !== undefined && input.teamId !== actor.teamId) throw new RequestError(403, 'Team Leaders cannot move users between teams.');
    if (input.datasetIds) {
      const byDataset = await datasetTeams();
      if (input.datasetIds.some((id) => byDataset.get(id) !== actor.teamId)) {
        throw new RequestError(403, 'You can only assign datasets belonging to your team.');
      }
    }
  }

  const updated = await changeAccount(workerId, {
    ...(input.name !== undefined ? { name: input.name } : {}),
    ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
    ...(input.datasetIds !== undefined ? { datasetIds: input.datasetIds } : {}),
  }, input.password);
  await audit(actor._id, 'team.worker.updated', workerId);
  res.json({ user: updated });
}));

teamRouter.get('/activity', asyncRoute(async (_req, res) => {
  const actor = actorOf(res);
  requireTeamLeaderOrAdmin(actor);
  const db = await MongoService.getInstance().getNativeDb();
  let filter: Record<string, unknown> = {};
  if (actor.role === 'TEAM_LEADER') {
    const teamUsers = await db.collection('auth_users').find({ teamId: actor.teamId }, { projection: { _id: 1 } }).toArray();
    const ids = teamUsers.map((u) => String(u._id));
    filter = { userId: { $in: ids } };
  }
  const events = await db.collection('security_audit').find(filter, { projection: { _id: 0 } })
    .sort({ at: -1 }).limit(80).toArray();
  res.json({ events });
}));
