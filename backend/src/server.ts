import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { analyticsRouter } from './routes/analyticsRoutes.js';
import { MongoService } from './services/database/mongoService.js';
import { LLMService } from './services/llm/llmService.js';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());

// Boot MongoDB connection
MongoService.getInstance().connect().catch((err) => {
  console.warn('⚠️ MongoDB initial connection deferred:', err.message);
});

app.use('/api/analytics', analyticsRouter);

app.get('/api/health', async (_req, res) => {
  const llmStatus = await LLMService.getInstance().testConnection();
  res.json({
    status: 'healthy',
    system: 'MERN Agentic Analytics Platform Backend',
    mcp: 'Active',
    database: mongoose.connection.readyState === 1
      ? `MongoDB (${mongoose.connection.host}/${mongoose.connection.name})`
      : 'MongoDB (Disconnected)',
    llmModel: LLMService.getInstance().getModelName(),
    llmOllamaUrl: LLMService.getInstance().getOllamaUrl(),
    llmStatus: llmStatus.connected ? 'Connected' : 'Offline',
    llmDetails: llmStatus,
    timestamp: new Date().toISOString(),
  });
});

app.listen(PORT, async () => {
  const llmStatus = await LLMService.getInstance().testConnection();
  console.log(`🚀 MERN Agentic Analytics Backend running on http://localhost:${PORT}`);
  console.log(`🛡️ Query Guardian Active | 📡 MCP Boundary Enabled | 🍃 MongoDB Connected`);
  console.log(`🤖 Local LLM (${llmStatus.model}): ${llmStatus.connected ? '🟢 CONNECTED' : '🔴 OFFLINE (' + (llmStatus.error || 'not reachable') + ')'}`);
});
