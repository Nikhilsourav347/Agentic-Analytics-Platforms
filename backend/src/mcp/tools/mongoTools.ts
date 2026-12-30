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
    const dataset = getDataset();
    await assertDatasetAccess(dataset);
    if (dataset.source === 'atlas') {
      try { return await this.readSchema(dataset); } catch {
        throw new Error('ATLAS_UNAVAILABLE: Check the Atlas collection permissions and network access.');
      }
    }
    return this.readSchema(dataset);
  }

  private static async readSchema(dataset: ReturnType<typeof getDataset>): Promise<MCPGetSchemaResponse> {
    const db = await MongoService.getInstance().getDatasetDb(dataset);
    const allowedNames = new Set(Object.keys(dataset.collections));
    const listOptions = dataset.source === 'atlas'
      ? { nameOnly: true, authorizedCollections: true, maxTimeMS: 3000 }
      : { nameOnly: true };
    // Filter collection names in JS because Atlas M0 rejects `{ name: { $in: [...] } }` in listCollections.
    const allCollections = await db.listCollections({ type: 'collection' }, listOptions).toArray();
    const collectionsInfo = allCollections.filter((colInfo) => allowedNames.has(colInfo.name));
    const resultCollections: MCPCollectionSchema[] = [];
    // Only the dataset's collections are exposed. App-internal collections (sessions, audit
    // records, run summaries) live in the same database and must stay invisible to the model.
    const datasetCollections = new Set(Object.keys(dataset.collections).map((c) => c.toLowerCase()));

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
        dateRange: await MCPMongoTools.readDateRange(db, dataset, colName),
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
      const db = await MongoService.getInstance().getDatasetDb(dataset);

      // 2. Execute Aggregation Pipeline
      // Agents send dates as ISO strings (JSON has no Date type); convert them using the dataset's date fields.
      const sanitizedPipeline = coerceDates(validation.sanitizedPipeline || pipeline, dateFieldsOf(dataset, collection));
      const exposed = dataset.collections[collection].fields.filter((field) => field.role !== 'system');
      const projection = Object.fromEntries(exposed.map((field) => {
        if (dataset.source !== 'atlas') return [field.name, 1];
        const value = `$${field.name}`;
        const expression = field.type === 'number'
          ? { $cond: [{ $isNumber: value }, { $convert: { input: value, to: 'double', onError: null, onNull: null } }, null] }
          : { $cond: [{ $eq: [{ $type: value }, field.type] }, value, null] };
        return [field.name, expression];
      }));
      if (dataset.source === 'atlas') projection._id = 0;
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
          } else if (v && typeof v === 'object' && (v._bsontype === 'ObjectId' || v._bsontype === 'Decimal128' || v._bsontype === 'Long')) {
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
        error: dataset.source === 'atlas' ? 'ATLAS_QUERY_FAILED: Check collection permissions or narrow the query.' : `MONGODB_EXECUTION_ERROR: ${err.message}`,
        executionTimeMs: Date.now() - startTime,
      };
    }
  }

  /** Oldest and newest value of the dataset's configured date field, if any. */
  private static async readDateRange(db: any, dataset: ReturnType<typeof getDataset>, collection: string) {
    const field = dataset.collections[collection]?.dateField;
    if (!field) return undefined;
    const coll = db.collection(collection);
    const opts = { projection: { [field]: 1, _id: 0 }, maxTimeMS: 2000 };
    const [oldest] = await coll.find({ [field]: { $type: 'date' } }, opts).sort({ [field]: 1 }).limit(1).toArray();
    const [newest] = await coll.find({ [field]: { $type: 'date' } }, opts).sort({ [field]: -1 }).limit(1).toArray();
    if (!oldest || !newest) return undefined;
    return { field, min: new Date(oldest[field]).toISOString(), max: new Date(newest[field]).toISOString() };
  }

  private static inferType(value: any): string {
    if (value === null || value === undefined) return 'unknown';
    if (value instanceof Date) return 'date';
    if (typeof value === 'number') return 'number';
    if (value && ['Decimal128', 'Int32', 'Long', 'Double'].includes(value._bsontype)) return 'number';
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
