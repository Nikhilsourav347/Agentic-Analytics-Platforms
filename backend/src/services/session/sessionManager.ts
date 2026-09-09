export interface SessionState {
  sessionId: string;
  previousIntent?: string;
  previousMetric?: string;
  previousDimensions?: string[];
  filters?: Record<string, any>;
  timeRange?: string;
  lastUpdated: number;
}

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
      filters: { ...existing.filters, ...(state.filters || {}) },
      lastUpdated: Date.now(),
    };

    this.sessions.set(sessionId, updated);
    return updated;
  }
}
