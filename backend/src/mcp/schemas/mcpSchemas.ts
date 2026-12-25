export interface MCPField {
  name: string;
  type: string;
}

export interface MCPDateRange {
  field: string;
  /** ISO timestamps of the oldest and newest value of the field. */
  min: string;
  max: string;
}

export interface MCPCollectionSchema {
  name: string;
  fields: MCPField[];
  /** Present for collections whose dataset config names a date field. */
  dateRange?: MCPDateRange;
}

export interface MCPGetSchemaResponse {
  collections: MCPCollectionSchema[];
  /** True when served from the result cache. */
  cached?: boolean;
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
  /** True when served from the result cache. */
  cached?: boolean;
}

export interface MCPToolDefinition {
  name: string;
  description: string;
  inputSchema: object;
}
