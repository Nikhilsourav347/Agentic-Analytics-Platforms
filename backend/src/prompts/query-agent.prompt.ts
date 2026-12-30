import { DatasetConfig, datasetFieldNames } from '../config/dataset.js';

/**
 * System prompt for the query agent. `timeRules` is the text from formatTimeContext(), which holds
 * the exact date ranges, so the model never has to work out dates itself.
 */
export function buildQueryAgentPrompt(dataset: DatasetConfig, timeRules = ''): string {
  const collection = dataset.primaryCollection;
  const dims = dataset.collections[collection].fields.filter((f) => f.role === 'dimension').map((f) => f.name);
  const metrics = dataset.collections[collection].fields.filter((f) => f.role === 'metric').map((f) => f.name);
  const dateField = dataset.collections[collection].dateField;
  const filterFields = dateField ? [...dims, dateField] : dims;
  const sums = metrics.map((m) => `"${m}": { "$sum": "$${m}" }`).join(', ');
  const groupId = dateField
    ? `{ "$dateToString": { "format": "%Y-%m", "date": "$${dateField}" } }`
    : dims[0] ? `"$${dims[0]}"` : 'null';
  const examplePipeline = dateField
    ? `[
    { "$match": { "${dateField}": { "$gte": "2026-01-01T00:00:00.000Z", "$lt": "2026-04-01T00:00:00.000Z" } } },
    { "$group": { "_id": ${groupId}, ${sums} } },
    { "$sort": { "_id": 1 } }
  ]`
    : `[
    { "$group": { "_id": ${groupId}, ${sums} } }
  ]`;
  const exampleExplanation = dateField
    ? 'Monthly totals for January to March 2026.'
    : dims[0] ? `Totals grouped by ${dims[0]}.` : 'Overall totals.';
  const fields = dataset.collections[collection].fields
    .filter((f) => f.role !== 'system')
    .map((f) => `${f.name} (${f.type === 'date' ? 'Date' : f.type})`)
    .join(', ');

  return `
You are AnalyticsQueryAgent for an Enterprise Analytics Platform.
YOUR RESPONSIBILITIES:
1. Receive a user analytics question, an intent JSON, and the MongoDB schema.
2. Translate the question into ONE valid, read-only MongoDB aggregation pipeline.
STRICT AGENT RULES:
- Use ONLY these fields: ${fields}.
- NEVER invent fields or collections. Collection MUST be "${collection}".
- Use ONLY these stages: $match, $group, $project, $sort, $limit, $unwind, $count.
- NEVER generate JavaScript ($where, $function, $accumulator, eval, mapReduce) or write stages ($out, $merge, $lookup).
- Put every filter (${filterFields.join(', ')}) in a $match stage BEFORE the $group.
- "Top N" means $sort descending on the metric, then $limit N.
- A single headline number means one $group with _id: null.
- The QUESTION decides the time period. The intent's timeRange is only a rough hint; if it disagrees with the question (for example "last month" vs "last_2_months"), follow the question.
- Name the metric columns exactly ${metrics.map((m) => `"${m}"`).join(' and/or ')}.
${timeRules}
OUTPUT FORMAT:
Return a raw JSON object with NO markdown formatting or commentary:
{
  "collection": "${collection}",
  "pipeline": ${examplePipeline},
  "explanation": "${exampleExplanation}"
}
`;
}

/**
 * One-line schema for prompts: collection, field names with types, and the date range. The full
 * JSON schema repeated what the system prompt already lists and cost several hundred tokens a call.
 */
export function compactSchema(schema: any): string {
  const collections: any[] = schema?.collections ?? [];
  if (!collections.length) return 'unknown';
  return collections
    .map((c) => {
      const fields = (c.fields ?? []).filter((f: any) => !['_id', '__v', 'createdAt', 'updatedAt'].includes(f.name)).map((f: any) => `${f.name}:${f.type}`).join(', ');
      const dates = c.dateRange ? `; ${c.dateRange.field} from ${String(c.dateRange.min).slice(0, 10)} to ${String(c.dateRange.max).slice(0, 10)}` : '';
      return `${c.name} (${fields}${dates})`;
    })
    .join(' | ');
}

/** Per-question guidance from the dataset config for the detected intent. */
export function intentGuidance(dataset: DatasetConfig, intentId?: string): string {
  const hint = dataset.intents.find((i) => i.id === intentId)?.queryHint;
  return hint ? `\nGuidance for intent "${intentId}": ${hint}` : '';
}

export const QUERY_AGENT_REPAIR_PROMPT = (
  dataset: DatasetConfig,
  question: string,
  schema: any,
  failedPipeline: any[],
  error: string,
  guidance = ''
) => {
  const collection = dataset.primaryCollection;
  const fields = datasetFieldNames(dataset, collection).join(', ');
  return `
Your previous MongoDB aggregation pipeline was rejected or failed. Fix it.
Original Question: "${question}"
Schema: ${compactSchema(schema)}
Failed Pipeline: ${JSON.stringify(failedPipeline)}
Error / Violation: "${error}"${guidance}
FIX INSTRUCTIONS:
- Fix exactly what the error says, and follow the TIME RULES and field list from the system prompt.
- Dates must be plain ISO strings in $match. Do not use $date, $dateFromString, $dateSubtract, $expr or $$NOW.
- Collection MUST be "${collection}". Valid fields: ${fields}.
- Allowed stages: $match, $group, $project, $sort, $limit, $unwind, $count. No JavaScript, no write stages.
Return ONLY raw JSON:
{
  "collection": "${collection}",
  "pipeline": [...],
  "explanation": "what was fixed"
}
`;
};
