import { readFileSync } from 'node:fs';
import mongoose from 'mongoose';
import { z } from 'zod';
import { createAccount, passwordSchema, usernameSchema } from './accounts.js';

async function main() {
  const source = z.object({ username: usernameSchema, name: z.string().trim().min(1).max(80), password: passwordSchema });
  const input = source.parse(JSON.parse(readFileSync(0, 'utf8')));
  await createAccount({ username: input.username, name: input.name, role: 'ADMIN', enabled: true, teamId: null, datasetIds: [] }, input.password, true);
  console.log('Administrator created. Sign in with the credentials you just chose.');
}

main().catch((error) => {
  console.error(error instanceof z.ZodError ? error.issues.map((issue) => issue.message).join(' ') : (error as Error).message);
  process.exitCode = 1;
}).finally(() => mongoose.disconnect());
