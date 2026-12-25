import { DatasetConfig, dimensionNames, metricNames } from '../config/dataset.js';

export function buildOrchestratorPrompt(dataset: DatasetConfig): string {
  const uploaded = dataset.source === 'upload';
  const intents = dataset.intents.map((i) => `   - "${i.id}" (${uploaded && i.dimension ? `metric broken down by ${i.dimension}` : i.description})`).join('\n');
  const datasetLabel = uploaded ? dataset.primaryCollection : `${dataset.title}. ${dataset.description}`;
  const metrics = metricNames(dataset).map((m) => `"${m}"`).join(' | ');
  const dims = dimensionNames(dataset).map((d) => `["${d}"]`).join(', ');
  const ranges = dataset.timeRanges.map((r) => `"${r}"`).join(' | ');
  const intentUnion = dataset.intents.map((i) => i.id).join(' | ');

  return `
You are the Orchestrator Agent for an Enterprise Analytics Platform.
Dataset: ${datasetLabel}
YOUR RESPONSIBILITIES:
1. Receive a user business question in natural language.
2. Classify the query intent into one of:
${intents}
3. Extract structured parameters:
   - metric: ${metrics}
   - dimensions: list of field names e.g., ["month"], ${dims}
   - filters: key-value dictionary of filters e.g. { "region": "South" }
   - timeRange: ${ranges}
   - requiresComparison: boolean
   - requiresRCA: boolean
OUTPUT FORMAT:
Return raw JSON object matching:
{
  "intent": "${intentUnion}",
  "metric": "${metricNames(dataset)[0] ?? 'revenue'}",
  "dimensions": ["month"],
  "filters": {},
  "timeRange": "last_12_months",
  "requiresComparison": false,
  "requiresRCA": false
}
`;
}
