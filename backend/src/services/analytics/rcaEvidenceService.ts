import { RunContext } from '../../core/context.js';
import { MCPGetSchemaResponse } from '../../mcp/schemas/mcpSchemas.js';
import { QueryResultData } from '../../types/contracts.js';
import { timeContextFromSchema } from '../query/timeContext.js';

/**
 * Fetches the detailed two-period data needed to calculate RCA contributors. The main query stays
 * small (monthly totals for the chart); this supplemental query is deterministic and makes no LLM call.
 */
export class RCAEvidenceService {
  public static async collect(
    intent: any,
    schema: MCPGetSchemaResponse,
    ctx: RunContext
  ): Promise<QueryResultData | null> {
    const collection = ctx.dataset.primaryCollection;
    const config = ctx.dataset.collections[collection];
    const dateField = config?.dateField;
    if (!config || !dateField) return null;

    const time = timeContextFromSchema(schema, collection, ctx.config.timeAnchor);
    const range = time.ranges.find((r) => r.label === 'last 2 months');
    if (!range) return null;

    const dimensions = config.fields.filter((field) => field.role === 'dimension').map((field) => field.name);
    const metrics = config.fields.filter((field) => field.role === 'metric').map((field) => field.name);
    if (dimensions.length === 0 || metrics.length === 0) return null;

    const match: Record<string, any> = {
      [dateField]: { $gte: range.start, $lt: range.end },
    };
    // Only dataset-approved scalar filters can enter the deterministic pipeline.
    for (const [field, value] of Object.entries(intent?.filters ?? {})) {
      if (dimensions.includes(field) && ['string', 'number', 'boolean'].includes(typeof value)) match[field] = value;
    }

    const groupId: Record<string, any> = {
      month: { $dateToString: { format: '%Y-%m', date: `$${dateField}` } },
    };
    dimensions.forEach((field) => (groupId[field] = `$${field}`));
    const group: Record<string, any> = { _id: groupId };
    metrics.forEach((field) => (group[field] = { $sum: `$${field}` }));

    const pipeline = [{ $match: match }, { $group: group }, { $sort: { '_id.month': 1 } }, { $limit: 1000 }];
    const response = await ctx.mcp.executeQuery(collection, pipeline);
    if (!response.success) return null;
    const rows = response.rows ?? response.data ?? [];
    return {
      rows,
      columns: response.columns ?? (rows[0] ? Object.keys(rows[0]) : []),
      rowCount: response.rowCount ?? rows.length,
      executionTimeMs: response.executionTimeMs ?? 0,
    };
  }
}
