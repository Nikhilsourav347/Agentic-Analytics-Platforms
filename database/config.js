const mongoose = require('mongoose');
const path = require('node:path');
require('dotenv').config({ path: path.resolve(__dirname, '../backend/.env') });

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/insightai';

const connectDB = async () => {
  try {
    const conn = await mongoose.connect(MONGODB_URI, {
      dbName: process.env.DB_NAME || undefined,
      serverSelectionTimeoutMS: 3500,
    });
    console.log(`🔌 MongoDB Connected: ${conn.connection.host}/${conn.connection.name}`);
    return conn;
  } catch (err) {
    console.error('❌ MongoDB Connection Error:', err.message);
    process.exit(1);
  }
};

const disconnectDB = async () => {
  try {
    await mongoose.disconnect();
    console.log('🔌 MongoDB Disconnected cleanly.');
  } catch (err) {
    console.error('❌ Error disconnecting MongoDB:', err.message);
  }
};

module.exports = { connectDB, disconnectDB, MONGODB_URI };
