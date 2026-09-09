export interface MCPField {
  name: string;
  type: string;
}

export interface MCPCollectionSchema {
  name: string;
  fields: MCPField[];
}

export interface MCPGetSchemaResponse {
  collections: MCPCollectionSchema[];
}

export interface MCPExecuteQueryRequest {
  collection: string;
  pipeline: any[];
}

export interface MCPExecuteQueryResponse {
  success: boolean;
  collection?: string;
  data?: Record<string, any>[];
  rowCount?: number;
  columns?: string[];
  rows?: Record<string, any>[];
  error?: string;
  executionTimeMs?: number;
}

export interface MCPToolDefinition {
  name: string;
  description: string;
  inputSchema: object;
}
