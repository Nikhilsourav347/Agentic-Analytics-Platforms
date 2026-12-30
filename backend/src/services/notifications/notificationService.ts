import { randomUUID } from 'node:crypto';
import { MongoService } from '../database/mongoService.js';

export type NotificationKind = 'info' | 'success' | 'warning' | 'error' | 'schedule' | 'report' | 'connection' | 'security';

export interface NotificationRecord {
  _id: string;
  userId: string;
  kind: NotificationKind;
  title: string;
  body: string;
  link?: string;
  read: boolean;
  createdAt: Date;
}

const col = async () => (await MongoService.getInstance().getNativeDb()).collection<NotificationRecord>('notifications');
let indexed: Promise<unknown> | undefined;

export function ensureNotificationIndexes() {
  indexed ??= col().then((c) => c.createIndex({ userId: 1, createdAt: -1 })).catch((err) => { indexed = undefined; throw err; });
  return indexed;
}

export async function createNotification(
  userId: string,
  kind: NotificationKind,
  title: string,
  body: string,
  link?: string
): Promise<NotificationRecord> {
  await ensureNotificationIndexes();
  const record: NotificationRecord = {
    _id: randomUUID(),
    userId,
    kind,
    title: title.slice(0, 120),
    body: body.slice(0, 500),
    ...(link ? { link: link.slice(0, 120) } : {}),
    read: false,
    createdAt: new Date(),
  };
  await (await col()).insertOne(record);
  return record;
}

export async function listNotifications(userId: string, limit = 40) {
  await ensureNotificationIndexes();
  const c = await col();
  const [items, unread] = await Promise.all([
    c.find({ userId }).sort({ createdAt: -1 }).limit(Math.min(limit, 100)).toArray(),
    c.countDocuments({ userId, read: false }),
  ]);
  return {
    unread,
    notifications: items.map(({ _id: id, kind, title, body, link, read, createdAt }) => ({
      id, kind, title, body, link, read, createdAt,
    })),
  };
}

export async function markNotificationRead(userId: string, id: string) {
  const updated = await (await col()).updateOne({ _id: id, userId }, { $set: { read: true } });
  return updated.matchedCount > 0;
}

export async function markAllNotificationsRead(userId: string) {
  await (await col()).updateMany({ userId, read: false }, { $set: { read: true } });
}

export async function deleteNotification(userId: string, id: string) {
  const removed = await (await col()).deleteOne({ _id: id, userId });
  return removed.deletedCount > 0;
}
