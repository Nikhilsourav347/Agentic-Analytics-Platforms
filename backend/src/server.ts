import mongoose from 'mongoose';
import './config/registry.js';
import { createApp } from './app.js';
import { getConfig } from './config/env.js';
import { MongoService } from './services/database/mongoService.js';
import { getLLMService } from './services/llm/llmService.js';
import { restoreModelSettings } from './routes/adminRoutes.js';
import { prepareAuth } from './auth/accounts.js';
import { loadSavedDatasets } from './services/datasets/datasetService.js';
import { startSchedulerDaemon, stopSchedulerDaemon } from './services/scheduler/scheduler.js';

const config = getConfig();

async function start() {
  try {
    await MongoService.getInstance().connect();
    await loadSavedDatasets();
    await prepareAuth();
    await restoreModelSettings();
  } catch (err) {
    console.warn((err as Error).message);
    const retry = setInterval(async () => {
      try {
        await loadSavedDatasets();
    await prepareAuth();
    await restoreModelSettings();
        clearInterval(retry);
      } catch { /* The health endpoint shows MongoDB's connection state. */ }
    }, 8000);
    retry.unref();
  }
  const server = createApp(config).listen(config.port, config.bindHost, async () => {
    console.log(`InsightAI API listening on http://${config.bindHost}:${config.port}`);
    const llm = await getLLMService().status();
    if (llm.error) console.log(llm.error);
    const missing = llm.models?.filter((model) => !model.available).map((model) => model.model);
    if (llm.reachable && missing?.length) console.log(`Missing local models: ${missing.join(', ')}`);
    startSchedulerDaemon();
  });
  server.on('error', (error: NodeJS.ErrnoException) => {
    const detail = error.code === 'EADDRINUSE'
      ? `Port ${config.port} is already in use on ${config.bindHost}.`
      : error.message;
    console.error(`InsightAI API failed to start: ${detail}`);
    process.exitCode = 1;
  });
  const shutdown = async () => {
    stopSchedulerDaemon();
    server.close();
    await MongoService.getInstance().closeAtlas().catch(() => undefined);
    await mongoose.disconnect().catch(() => undefined);
  };
  process.once('SIGINT', () => { void shutdown(); });
  process.once('SIGTERM', () => { void shutdown(); });
}

void start();
