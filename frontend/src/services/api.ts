import axios from 'axios';

export interface QueryRequest {
  question: string;
  sessionId?: string;
}

const API_BASE_URL = 'http://localhost:5000';

export const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
});

export const executeAnalyticsQuery = async (question: string, sessionId: string = 'demo-session') => {
  try {
    const response = await api.post('/api/analytics/query', { question, sessionId });
    return response.data;
  } catch (error: any) {
    if (error.response && error.response.data) {
      throw new Error(error.response.data.error || 'Failed to process analytics query');
    }
    throw new Error(error.message || 'Network error connecting to AI Analytics backend server.');
  }
};

export const fetchMCPSchema = async () => {
  try {
    const response = await api.get('/api/analytics/schema');
    return response.data;
  } catch (error: any) {
    throw new Error('Failed to fetch MCP schema');
  }
};

export const fetchAuditLogs = async () => {
  try {
    const response = await api.get('/api/analytics/audit-logs');
    return response.data;
  } catch (error: any) {
    throw new Error('Failed to fetch audit logs');
  }
};
