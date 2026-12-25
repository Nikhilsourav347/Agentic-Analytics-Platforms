import { listDatasetSummaries } from '../../services/datasets/datasetService.js';
import { MCPMongoTools } from '../tools/mongoTools.js';
import { MCPExecuteQueryResponse, MCPGetSchemaResponse, MCPToolDefinition } from '../schemas/mcpSchemas.js';

export class MCPServer {
  private static instance: MCPServer;

  private constructor() {}

  public static getInstance(): MCPServer {
    if (!MCPServer.instance) {
      MCPServer.instance = new MCPServer();
    }
    return MCPServer.instance;
  }

  public getAvailableTools(): MCPToolDefinition[] {
    return [
      { name: 'list_datasets', description: 'List available analytics datasets and the active dataset.', inputSchema: { type: 'object', properties: {} } },
      {
        name: 'get_schema',
        description: 'Dynamically inspects MongoDB collections, field names, and data types via MCP boundary.',
        inputSchema: {
          type: 'object',
          properties: {},
        },
      },
      {
        name: 'execute_query',
        description: 'Executes a validated read-only MongoDB aggregation pipeline for structured analytics.',
        inputSchema: {
          type: 'object',
          properties: {
            collection: { type: 'string', description: 'Target MongoDB collection name (e.g., "sales")' },
            pipeline: { type: 'array', description: 'Array of MongoDB aggregation pipeline stages' },
          },
          required: ['collection', 'pipeline'],
        },
      },
    ];
  }

  public async callTool(toolName: string, args: any = {}): Promise<any> {

    switch (toolName) {
      case 'list_datasets': return listDatasetSummaries();
      case 'get_schema': {
        const schema: MCPGetSchemaResponse = await MCPMongoTools.getSchema();
        return schema;
      }
      case 'execute_query': {
        const collection = args.collection || args.query?.collection || 'sales';
        const pipeline = args.pipeline || args.query?.pipeline || [];
        const result: MCPExecuteQueryResponse = await MCPMongoTools.executeQuery(collection, pipeline);
        return result;
      }
      default:
        throw new Error(`MCP_ERROR: Unknown tool "${toolName}".`);
    }
  }
}
