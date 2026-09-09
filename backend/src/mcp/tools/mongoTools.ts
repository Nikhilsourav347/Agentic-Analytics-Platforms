import mongoose from 'mongoose';
import { MongoService } from '../../services/database/mongoService.js';
import { QueryGuardian } from '../../security/queryGuardian.js';
import { MCPGetSchemaResponse, MCPExecuteQueryResponse, MCPField, MCPCollectionSchema } from '../schemas/mcpSchemas.js';

export class MCPMongoTools {
  /**
   * Dynamically inspects MongoDB collections and infers document fields & data types.
   */
  public static async getSchema(): Promise<MCPGetSchemaResponse> {
    await MongoService.getInstance().connect();
    const db = await MongoService.getInstance().getNativeDb();

    const collectionsInfo = await db.listCollections().toArray();
    const resultCollections: MCPCollectionSchema[] = [];

    for (const colInfo of collectionsInfo) {
      const colName = colInfo.name;
      // Skip system collections
      if (colName.startsWith('system.')) continue;

      const sampleDocs = await db.collection(colName).find().limit(50).toArray();
      const fieldTypeMap = new Map<string, string>();

      for (const doc of sampleDocs) {
        for (const [key, value] of Object.entries(doc)) {
          if (key === '__v') continue;
          if (!fieldTypeMap.has(key)) {
            fieldTypeMap.set(key, MCPMongoTools.inferType(value));
          }
        }
      }

      const fields: MCPField[] = Array.from(fieldTypeMap.entries()).map(([name, type]) => ({
        name,
        type,
      }));

      resultCollections.push({
        name: colName,
        fields,
      });
    }

    return {
      collections: resultCollections,
    };
  }

  /**
   * Translates structured analytics query into MongoDB aggregation pipeline.
   */
  public static async executeQuery(collection: string, pipeline: any[] = []): Promise<MCPExecuteQueryResponse> {
    const startTime = Date.now();

    // 1. Query Guardian Security Check
    const validation = QueryGuardian.validate(collection, pipeline);
    if (!validation.valid) {
      return {
        success: false,
        error: `QUERY_GUARDIAN_SECURITY_REJECTION: ${validation.violations.join(' | ')}`,
        executionTimeMs: Date.now() - startTime,
      };
    }

    try {
      await MongoService.getInstance().connect();
      const db = await MongoService.getInstance().getNativeDb();

      // 2. Execute Aggregation Pipeline
      const sanitizedPipeline = validation.sanitizedPipeline || pipeline;
      const rawResults = await db.collection(collection).aggregate(sanitizedPipeline).toArray();

      const executionTimeMs = Date.now() - startTime;
      const columns = rawResults.length > 0 ? Object.keys(rawResults[0]) : [];

      // Clean ObjectIDs and format dates if needed for JSON compliance
      const cleanedData = rawResults.map((doc) => {
        const cleanedDoc: Record<string, any> = {};
        for (const [k, v] of Object.entries(doc)) {
          if (v instanceof Date) {
            cleanedDoc[k] = v.toISOString();
          } else if (v && typeof v === 'object' && v._bsontype === 'ObjectID') {
            cleanedDoc[k] = v.toString();
          } else {
            cleanedDoc[k] = v;
          }
        }
        return cleanedDoc;
      });

      return {
        success: true,
        collection,
        rowCount: cleanedData.length,
        data: cleanedData,
        columns,
        rows: cleanedData,
        executionTimeMs,
      };
    } catch (err: any) {
      return {
        success: false,
        error: `MONGODB_EXECUTION_ERROR: ${err.message}`,
        executionTimeMs: Date.now() - startTime,
      };
    }
  }

  private static inferType(value: any): string {
    if (value === null || value === undefined) return 'unknown';
    if (value instanceof Date) return 'date';
    if (typeof value === 'number') return 'number';
    if (typeof value === 'boolean') return 'boolean';
    if (typeof value === 'string') {
      if (/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2})?/.test(value)) return 'date';
      return 'string';
    }
    if (Array.isArray(value)) return 'array';
    if (value && (value._bsontype === 'ObjectID' || value.constructor?.name === 'ObjectId')) return 'objectId';
    if (typeof value === 'object') return 'object';
    return 'unknown';
  }
}
