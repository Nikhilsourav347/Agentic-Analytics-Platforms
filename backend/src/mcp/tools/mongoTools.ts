import { assertDatasetAccess } from '../../auth/access.js';
import { MongoService } from '../../services/database/mongoService.js';
import { getDataset } from '../../config/dataset.js';
import { QueryGuardian } from '../../security/queryGuardian.js';
import { coerceDates, dateFieldsOf } from '../../security/dateCoercion.js';
import { MCPGetSchemaResponse, MCPExecuteQueryResponse, MCPField, MCPCollectionSchema } from '../schemas/mcpSchemas.js';

export class MCPMongoTools {
  /**
   * Dynamically inspects MongoDB collections and infers document fields & data types.
   */
  public static async getSchema(): Promise<MCPGetSchemaResponse> {
    await MongoService.getInstance().connect();
    const db = await MongoService.getInstance().getNativeDb();

    const dataset = getDataset();
    await assertDatasetAccess(dataset);
    const collectionsInfo = await db.listCollections({ name: { $in: Object.keys(dataset.collections) }, type: 'collection' }, { nameOnly: true }).toArray();
    const resultCollections: MCPCollectionSchema[] = [];
    // Only the dataset's collections are exposed. App-internal collections (sessions, audit
    // records, run summaries) live in the same database and must stay invisible to the model.
    const datasetCollections = new Set(Object.keys(getDataset().collections).map((c) => c.toLowerCase()));

    for (const colInfo of collectionsInfo) {
      const colName = colInfo.name;
      if (colName.startsWith('system.') || !datasetCollections.has(colName.toLowerCase())) continue;

      const exposed = dataset.collections[colName].fields.filter((field) => field.role !== 'system');
      const projection = Object.fromEntries(exposed.map((field) => [field.name, 1]));
      const sampleDocs = await db.collection(colName).find({}, { projection, limit: 50, maxTimeMS: 2500 }).toArray();
      const fieldTypeMap = new Map<string, string>();

      for (const doc of sampleDocs) {
        for (const [key, value] of Object.entries(doc)) {
          if (!exposed.some((field) => field.name === key)) continue;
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
        dateRange: await MCPMongoTools.readDateRange(db, colName),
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

    const dataset = getDataset();
    await assertDatasetAccess(dataset);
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
      // Agents send dates as ISO strings (JSON has no Date type); convert them using the dataset's date fields.
      const sanitizedPipeline = coerceDates(validation.sanitizedPipeline || pipeline, dateFieldsOf(dataset, collection));
      const exposed = dataset.collections[collection].fields.filter((field) => field.role !== 'system');
      const projection = Object.fromEntries(exposed.map((field) => [field.name, 1]));
      const cursor = db.collection(collection).aggregate(
        [{ $project: projection }, ...sanitizedPipeline, { $limit: 1001 }],
        { maxTimeMS: 5000, allowDiskUse: false, batchSize: 100 }
      );
      const rawResults = [];
      let bytes = 0;
      try {
        for await (const row of cursor) {
          bytes += Buffer.byteLength(JSON.stringify(row));
          if (rawResults.length >= 1000 || bytes > 2 * 1024 * 1024) {
            return { success: false, error: 'RESULT_LIMIT: Narrow the date range or group the results before requesting rows.' };
          }
          rawResults.push(row);
        }
      } finally {
        await cursor.close();
      }

      const executionTimeMs = Date.now() - startTime;
      const columns = rawResults.length > 0 ? Object.keys(rawResults[0]) : [];

      // Clean ObjectIDs and format dates if needed for JSON compliance
      const cleanedData = rawResults.map((doc) => {
        const cleanedDoc: Record<string, any> = {};
        for (const [k, v] of Object.entries(doc)) {
          if (v instanceof Date) {
            cleanedDoc[k] = v.toISOString();
          } else if (v && typeof v === 'object' && v._bsontype === 'ObjectId') {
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

  /** Oldest and newest value of the dataset's configured date field, if any. */
  private static async readDateRange(db: any, collection: string) {
    const field = getDataset().collections[collection]?.dateField;
    if (!field) return undefined;
    const coll = db.collection(collection);
    const [oldest] = await coll.find({ [field]: { $type: 'date' } }, { maxTimeMS: 2000 }).sort({ [field]: 1 }).limit(1).toArray();
    const [newest] = await coll.find({ [field]: { $type: 'date' } }, { maxTimeMS: 2000 }).sort({ [field]: -1 }).limit(1).toArray();
    if (!oldest || !newest) return undefined;
    return { field, min: new Date(oldest[field]).toISOString(), max: new Date(newest[field]).toISOString() };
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
