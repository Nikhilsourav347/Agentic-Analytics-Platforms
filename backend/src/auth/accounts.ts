import { randomBytes, randomUUID, scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { z } from 'zod';
import { MongoService } from '../services/database/mongoService.js';

export const roles = ['ADMIN', 'TEAM_LEADER', 'WORKER'] as const;
export type Role = typeof roles[number];
export const usernameSchema = z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9_.-]{2,39}$/);
export const passwordSchema = z.string().min(12).refine((value) => Buffer.byteLength(value) <= 256, 'Password must be at most 256 bytes.');
export const idSchema = z.string().regex(/^[a-z0-9_-]{1,64}$/);
export const firstAdmin = 'first-admin';
const db = () => MongoService.getInstance().getNativeDb();

export interface UserPreferences {
  theme?: 'light' | 'dark' | 'system';
  currency?: string;
  locale?: string;
  timezone?: string;
  notificationsEnabled?: boolean;
  emailAlerts?: boolean;
}

export interface Account {
  _id: string;
  username: string;
  name: string;
  email?: string;
  avatarUrl?: string;
  role: Role;
  enabled: boolean;
  teamId: string | null;
  datasetIds: string[];
  activeDatasetId?: string;
  credentialVersion: number;
  passwordHash: string;
  createdAt?: Date;
  lastLoginAt?: Date;
  preferences?: UserPreferences;
}

export type Actor = Omit<Account, 'passwordHash'>;
export const accountView = ({ passwordHash, credentialVersion, ...rest }: Account | Actor & { passwordHash?: string }) => rest;
const actorOf = ({ passwordHash, ...rest }: Account): Actor => rest;

interface LoginSession { _id: string; userId: string; version: number; expiresAt: Date }

const accounts = async () => (await db()).collection<Account>('auth_users');
const sessions = async () => (await db()).collection<LoginSession>('auth_sessions');
const derive = promisify(scrypt) as (password: string, salt: string, length: number, options: object) => Promise<Buffer>;
const scryptOptions = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const digest = (token: string) => createHash('sha256').update(token).digest('hex');

export class RequestError extends Error {
  constructor(public readonly status: number, message: string) { super(message); }
}

let indexes: Promise<unknown> | undefined;
export function prepareAuth(): Promise<unknown> {
  indexes ??= Promise.all([
    accounts().then((users) => users.createIndex({ username: 1 }, { unique: true })),
    sessions().then((tokens) => tokens.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })),
    db().then((database) => database.collection('conversations').createIndex({ ownerId: 1, updatedAt: -1 })),
  ]).catch((error) => { indexes = undefined; throw error; });
  return indexes;
}

async function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex');
  return `scrypt:${salt}:${(await derive(password, salt, 64, scryptOptions)).toString('hex')}`;
}

export async function checkCredentials(username: string, password: string): Promise<Actor | undefined> {
  const parsedName = usernameSchema.safeParse(username);
  const parsedPassword = passwordSchema.safeParse(password);
  if (!parsedName.success || !parsedPassword.success) return undefined;
  const existing = await (await accounts()).findOne({ username: parsedName.data });
  const parts = existing?.passwordHash?.split(':');
  const validFormat = parts?.length === 3 && parts[0] === 'scrypt' && /^[0-9a-f]{32}$/i.test(parts[1]) && /^[0-9a-f]{128}$/i.test(parts[2]);
  if (existing && !validFormat) console.warn('Account password hash format is invalid.');
  const [, salt, hash] = validFormat ? parts! : ['scrypt', '0'.repeat(32), '0'.repeat(128)];
  const computed = await derive(password, salt, 64, scryptOptions);
  if (!validFormat || !timingSafeEqual(computed, Buffer.from(hash, 'hex')) || !existing?.enabled) return undefined;
  return actorOf(existing);
}

export async function issueSession(actor: Actor) {
  await prepareAuth();
  const token = randomBytes(32).toString('base64url');
  const maxAge = 8 * 60 * 60 * 1000;
  await (await sessions()).insertOne({ _id: digest(token), userId: actor._id, version: actor.credentialVersion, expiresAt: new Date(Date.now() + maxAge) });
  return { token, maxAge };
}

export async function getActor(id: string): Promise<Actor | undefined> {
  const user = await (await accounts()).findOne({ _id: id, enabled: true });
  return user ? actorOf(user) : undefined;
}

export async function sessionActor(token: string): Promise<Actor | undefined> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return undefined;
  const saved = await (await sessions()).findOne({ _id: digest(token), expiresAt: { $gt: new Date() } });
  const user = saved ? await getActor(saved.userId) : undefined;
  return user?.credentialVersion === saved?.version ? user : undefined;
}

export async function revokeSession(token: string) {
  if (/^[A-Za-z0-9_-]{43}$/.test(token)) await (await sessions()).deleteOne({ _id: digest(token) });
}

export const accountSchema = z.object({
  username: usernameSchema, name: z.string().trim().min(1).max(80),
  role: z.enum(roles), enabled: z.boolean().default(true), teamId: idSchema.nullable().default(null),
  datasetIds: z.array(idSchema).max(100).default([]),
});

export async function createAccount(input: z.output<typeof accountSchema>, password: string, bootstrap = false) {
  await prepareAuth();
  const users = await accounts();
  if (bootstrap && await users.countDocuments({}, { limit: 1 })) throw new RequestError(409, 'An administrator has already been configured.');
  const entry: Account = { ...input, _id: bootstrap ? firstAdmin : randomUUID(), passwordHash: await hashPassword(password), credentialVersion: 0, createdAt: new Date() };
  try { await users.insertOne(entry); }
  catch (error) {
    if ((error as { code?: number }).code === 11000) throw new RequestError(409, 'Username or initial administrator already exists.');
    throw error;
  }
  return accountView(entry);
}

export async function changeAccount(id: string, values: Partial<z.output<typeof accountSchema>>, password?: string) {
  if (id === firstAdmin && (values.enabled === false || (values.role && values.role !== 'ADMIN'))) {
    throw new RequestError(400, 'The initial administrator must remain enabled with the ADMIN role.');
  }
  const fields = password ? { ...values, passwordHash: await hashPassword(password) } : values;
  const revoke = !!password || values.enabled === false || values.role !== undefined ||
    values.teamId !== undefined || values.datasetIds !== undefined;
  let updated: Account | null;
  try {
    updated = await (await accounts()).findOneAndUpdate({ _id: id }, {
      $set: fields, ...(revoke ? { $inc: { credentialVersion: 1 } } : {}),
    }, { returnDocument: 'after' });
  } catch (error) {
    if ((error as { code?: number }).code === 11000) throw new RequestError(409, 'Username already exists.');
    throw error;
  }
  if (!updated) throw new RequestError(404, 'User was not found.');
  return accountView(updated);
}

export async function listAccounts() {
  return (await (await accounts()).find().sort({ username: 1 }).limit(500).toArray()).map(accountView);
}

export async function revokeDatasetAssignments(datasetId: string) {
  await (await accounts()).updateMany({ datasetIds: datasetId }, { $pull: { datasetIds: datasetId } });
}

export async function selectDataset(actor: Actor, datasetId: string) {
  await (await accounts()).updateOne({ _id: actor._id }, { $set: { activeDatasetId: datasetId } });
}
