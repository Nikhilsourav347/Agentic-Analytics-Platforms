import { loadSession, saveSession } from '../persistence/persistence.js';

export interface SessionState {
  sessionId: string;
  previousIntent?: string;
  previousMetric?: string;
  aggregation?: 'count' | 'average' | null;
  previousDimensions?: string[];
  filters?: Record<string, any>;
  timeRange?: string;
  lastUpdated: number;
}

/**
 * Conversation state per session. Memory is the working copy; MongoDB (when connected) is the
 * durable copy, so follow-ups keep working after a backend restart.
 */
export class SessionManager {
  private static instance: SessionManager;
  private sessions: Map<string, SessionState> = new Map();

  private constructor() {}

  public static getInstance(): SessionManager {
    if (!SessionManager.instance) {
      SessionManager.instance = new SessionManager();
    }
    return SessionManager.instance;
  }

  /** Loads a session from MongoDB into memory if it is not already there. Call before a run. */
  public async hydrate(sessionId: string): Promise<void> {
    if (this.sessions.has(sessionId)) return;
    const stored = await loadSession(sessionId);
    if (stored && !this.sessions.has(sessionId)) this.sessions.set(sessionId, stored);
  }

  public getSession(sessionId: string): SessionState | undefined {
    return this.sessions.get(sessionId);
  }

  public updateSession(sessionId: string, state: Partial<SessionState>): SessionState {
    const existing = this.sessions.get(sessionId) || {
      sessionId,
      filters: {},
      lastUpdated: Date.now(),
    };

    const updated: SessionState = {
      ...existing,
      ...state,
      filters: state.filters ?? existing.filters,
      lastUpdated: Date.now(),
    };

    this.sessions.set(sessionId, updated);
    void saveSession(updated);
    return updated;
  }
}
