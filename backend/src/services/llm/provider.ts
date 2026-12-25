import { LLMRole } from '../../config/env.js';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatRequest {
  role?: LLMRole;
  messages: ChatMessage[];
  json?: boolean;
  format?: Record<string, unknown>;
  temperature?: number;
}

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
}

export interface ChatResponse {
  content: string;
  usage: TokenUsage;
  model: string;
  latencyMs: number;
  retries: number;
}

export type LLMErrorKind = 'disabled' | 'rate_limit' | 'timeout' | 'network' | 'http' | 'parse' |
  'validation' | 'budget' | 'missing_model' | 'out_of_memory' | 'context';

export class LLMError extends Error {
  constructor(public readonly kind: LLMErrorKind, message: string, public readonly status?: number) {
    super(message);
    this.name = 'LLMError';
  }
}

export interface LLMProvider {
  readonly name: string;
  readonly model: string;
  chat(request: ChatRequest): Promise<ChatResponse>;
  ping(): Promise<{ ok: boolean; error?: string }>;
}
