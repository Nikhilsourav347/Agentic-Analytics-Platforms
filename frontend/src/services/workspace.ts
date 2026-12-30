import { api, DatasetSummary } from './api';
import type { Turn } from '../components/AnswerTurn';

export type Role = 'ADMIN' | 'TEAM_LEADER' | 'WORKER';
export const roleName: Record<Role, string> = { ADMIN: 'Administrator', TEAM_LEADER: 'Team leader', WORKER: 'Worker' };
export interface User {
  _id: string; name: string; username: string; role: Role;
  teamId: string | null; datasetIds: string[]; enabled: boolean;
}
export interface Team { _id: string; name: string }
export interface Conversation { id: string; title: string; datasetId: string; updatedAt: string; turns?: Turn[] }
export interface ImportFile { path: string; file: File }
interface ImportResult { path: string; dataset?: DatasetSummary; skippedRows?: number; error?: string }

export function message(error: any): string {
  const apiError = error?.response?.data?.error;
  if (typeof apiError === 'string' && apiError.trim()) return apiError;
  const status = error?.response?.status;
  if (status === 429) return 'Too many attempts. Wait before trying again.';
  if (status === 502 || status === 503 || status === 504 || (status === 500 && !apiError)) {
    return 'InsightAI backend API is unavailable. Start the backend server and try again.';
  }
  return error?.message ?? 'Request could not be completed.';
}

export const whoAmI = async (): Promise<User> => (await api.get('/api/auth/me')).data.user;
export const login = async (username: string, password: string, role: Role): Promise<User> =>
  (await api.post('/api/auth/login', { username, password, role })).data.user;
export const logout = () => api.post('/api/auth/logout');
export const conversations = async (): Promise<Conversation[]> => (await api.get('/api/conversations')).data.conversations;
export const openChat = async (id: string): Promise<Conversation> => (await api.get('/api/conversations/' + id)).data.conversation;
export const newChat = async (datasetId: string, title: string): Promise<Conversation> =>
  (await api.post('/api/conversations', { datasetId, title })).data.conversation;
export const renameChat = (id: string, title: string) => api.patch('/api/conversations/' + id, { title });
export const deleteChat = (id: string) => api.delete('/api/conversations/' + id);

function readContent(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read ' + file.name));
    reader.onload = () => resolve(String(reader.result).split(',', 2)[1]);
    reader.readAsDataURL(file);
  });
}
export async function importFiles(input: ImportFile[], progress: (done: number) => void): Promise<ImportResult[]> {
  if (input.length === 0 || input.length > 20) throw new Error('Select between 1 and 20 files.');
  if (input.some(({ file }) => !file.size || file.size > 5 * 1024 ** 2)) throw new Error('Each file must contain data and be at most 5 MB.');
  if (input.reduce((total, item) => total + item.file.size, 0) > 25 * 1024 ** 2) throw new Error('A batch can contain up to 25 MB.');
  const files = [];
  for (const { path, file } of input) {
    files.push({ path, content: await readContent(file) });
    progress(Math.round(15 * files.length / input.length));
  }
  const response = await api.post('/api/datasets/import', { files }, {
    validateStatus: (status) => status === 201 || status === 400,
    onUploadProgress: ({ progress: fraction }) => { if (fraction !== undefined) progress(Math.round(15 + 80 * fraction)); },
  });
  if (!Array.isArray(response.data.files)) throw new Error(response.data.error ?? 'Import failed.');
  progress(100);
  return response.data.files;
}
