import mongoose from 'mongoose';
import { getConfig } from '../../config/env.js';

export class MongoService {
  private static instance = new MongoService();
  private connecting?: Promise<void>;

  private constructor() {}

  public static getInstance(): MongoService {
    return this.instance;
  }

  public async connect(): Promise<void> {
    if (mongoose.connection.readyState === 1) return;
    const config = getConfig();
    this.connecting ??= mongoose.connect(config.mongoUri, {
      dbName: config.dbName,
      serverSelectionTimeoutMS: 3500,
      socketTimeoutMS: 12000,
      directConnection: config.offlineMode,
      maxPoolSize: 8,
    }).then(() => undefined).catch(() => {
      throw new Error('MONGODB_UNAVAILABLE: Start your local MongoDB server and check MONGODB_URI.');
    }).finally(() => {
      this.connecting = undefined;
    });
    await this.connecting;
  }

  public async getNativeDb() {
    await this.connect();
    if (!mongoose.connection.db) throw new Error('MONGODB_UNAVAILABLE: MongoDB has no active database connection.');
    return mongoose.connection.db;
  }
}
