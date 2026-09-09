import mongoose from 'mongoose';
import dns from 'dns';

// Configure DNS resolution on Windows for SRV records (mongodb+srv://)
try {
  dns.setServers(['8.8.8.8', '1.1.1.1']);
} catch {
  // Ignore fallback if restricted
}

export class MongoService {
  private static instance: MongoService;
  private isConnected: boolean = false;

  private constructor() {}

  public static getInstance(): MongoService {
    if (!MongoService.instance) {
      MongoService.instance = new MongoService();
    }
    return MongoService.instance;
  }

  public async connect(): Promise<void> {
    if (this.isConnected && mongoose.connection.readyState === 1) return;

    const mongoUri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/agentverse';
    const dbName = process.env.DB_NAME || 'agentverse';

    try {
      const conn = await mongoose.connect(mongoUri, {
        dbName,
        serverSelectionTimeoutMS: 5000,
      });
      this.isConnected = true;
      console.log(`🔌 MongoDB connection established to ${conn.connection.host}/${conn.connection.name}`);
    } catch (err: any) {
      console.error('❌ Failed to connect to MongoDB URI:', err.message);

      // Auto-fallback to local MongoDB if remote connection fails
      if (!mongoUri.includes('127.0.0.1') && !mongoUri.includes('localhost')) {
        console.log('🔄 Attempting fallback to local MongoDB (mongodb://127.0.0.1:27017/agentverse)...');
        try {
          const fallbackConn = await mongoose.connect('mongodb://127.0.0.1:27017/agentverse', {
            serverSelectionTimeoutMS: 3000,
          });
          this.isConnected = true;
          console.log(`🔌 Connected to fallback local MongoDB: ${fallbackConn.connection.host}/${fallbackConn.connection.name}`);
          return;
        } catch (fallbackErr: any) {
          console.error('❌ Local MongoDB fallback also failed:', fallbackErr.message);
        }
      }
      throw err;
    }
  }

  public async getNativeDb() {
    await this.connect();
    if (!mongoose.connection.db) {
      throw new Error('MongoDB connection not established.');
    }
    return mongoose.connection.db;
  }
}
