import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { Actor, getActor, RequestError } from '../../auth/accounts.js';
import { MongoService } from '../database/mongoService.js';
import { listHubs, requireHub } from '../hubs/hubStore.js';
import { runHubAnalysis } from '../hubs/hubAnalytics.js';
import { saveReport } from '../reports/reportService.js';

export const flowParamType = z.enum(['month', 'year', 'date_range', 'region', 'product', 'department', 'text', 'number']);
export const flowStepOp = z.enum([
  'aggregate_metric',
  'breakdown',
  'compare_previous',
  'underperforming',
  'search_knowledge',
  'summary_section',
]);

export const flowParamSchema = z.object({
  key: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,39}$/),
  label: z.string().trim().min(1).max(60),
  type: flowParamType,
  required: z.boolean().default(false),
  defaultValue: z.string().max(120).optional(),
});

export const flowStepSchema = z.object({
  id: z.string().min(1).max(64),
  title: z.string().trim().min(1).max(100),
  operation: flowStepOp,
  prompt: z.string().trim().min(1).max(400),
  metrics: z.array(z.string().trim().min(1).max(60)).max(10).default([]),
  chartType: z.enum(['none', 'kpi', 'bar', 'line', 'pie', 'table']).default('bar'),
});

export const flowInputSchema = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(500).default(''),
  hubIds: z.array(z.string().uuid()).max(12).default([]),
  parameters: z.array(flowParamSchema).max(12).default([]),
  steps: z.array(flowStepSchema).min(1).max(12),
  reportFormat: z.enum(['markdown', 'json', 'csv']).default('markdown'),
  reportSections: z.array(z.string().trim().min(1).max(80)).max(12).default([]),
  sharedWithTeam: z.boolean().default(false),
});

export type FlowInput = z.infer<typeof flowInputSchema>;
export type FlowParam = z.infer<typeof flowParamSchema>;
export type FlowStep = z.infer<typeof flowStepSchema>;

export interface FlowVersion {
  version: number;
  savedAt: Date;
  savedBy: string;
  definition: FlowInput;
}

export interface InsightFlow extends FlowInput {
  _id: string;
  ownerId: string;
  teamId: string | null;
  version: number;
  versions: FlowVersion[];
  createdAt: Date;
  updatedAt: Date;
  lastRunAt?: Date;
}

export interface FlowRunRecord {
  _id: string;
  flowId: string;
  flowName: string;
  ownerId: string;
  triggeredBy: string;
  triggerType: 'manual' | 'schedule' | 'preview';
  params: Record<string, string>;
  status: 'running' | 'completed' | 'partial' | 'failed';
  startedAt: Date;
  finishedAt?: Date;
  durationMs?: number;
  reportId?: string;
  stepResults: Array<{
    stepId: string;
    title: string;
    operation: string;
    success: boolean;
    summary: string;
    kpis?: Array<{ label: string; value: string }>;
    rows?: Record<string, unknown>[];
    hubs?: string[];
    error?: string;
    durationMs: number;
  }>;
  error?: string;
}

const flowsCol = async () => (await MongoService.getInstance().getNativeDb()).collection<InsightFlow>('insight_flows');
const runsCol = async () => (await MongoService.getInstance().getNativeDb()).collection<FlowRunRecord>('insight_flow_runs');

export function canReadFlow(actor: Actor, flow: InsightFlow): boolean {
  if (flow.ownerId === actor._id) return true;
  if (flow.sharedWithTeam && actor.teamId && flow.teamId === actor.teamId) return true;
  return false;
}

export function canManageFlow(actor: Actor, flow: InsightFlow): boolean {
  if (flow.ownerId === actor._id) return true;
  if (actor.role === 'ADMIN' && flow.sharedWithTeam) return true;
  return false;
}

export function flowView(flow: InsightFlow, actor: Actor) {
  return {
    id: flow._id,
    name: flow.name,
    description: flow.description,
    hubIds: flow.hubIds,
    parameters: flow.parameters,
    steps: flow.steps,
    reportFormat: flow.reportFormat,
    reportSections: flow.reportSections,
    sharedWithTeam: flow.sharedWithTeam,
    teamId: flow.teamId,
    ownerId: flow.ownerId,
    canManage: canManageFlow(actor, flow),
    version: flow.version,
    versions: flow.versions.slice(-10).map((v) => ({ version: v.version, savedAt: v.savedAt, name: v.definition.name })),
    createdAt: flow.createdAt,
    updatedAt: flow.updatedAt,
    lastRunAt: flow.lastRunAt,
  };
}

export async function listFlows(actor: Actor) {
  const scope = actor.teamId
    ? { $or: [{ ownerId: actor._id }, { sharedWithTeam: true, teamId: actor.teamId }] }
    : { ownerId: actor._id };
  const rows = await (await flowsCol()).find(scope).sort({ updatedAt: -1 }).limit(100).toArray();
  return rows.map((f) => flowView(f, actor));
}

export async function requireFlow(actor: Actor, id: string, manage = false): Promise<InsightFlow> {
  const flow = await (await flowsCol()).findOne({ _id: id });
  if (!flow || !canReadFlow(actor, flow)) throw new RequestError(404, 'Flow is unavailable to this account.');
  if (manage && !canManageFlow(actor, flow)) throw new RequestError(403, 'You do not have permission to edit this Flow.');
  return flow;
}

export async function createFlow(actor: Actor, input: FlowInput) {
  // Validate every referenced Hub belongs to actor right now.
  for (const hubId of [...new Set(input.hubIds)]) await requireHub(actor, hubId);
  const now = new Date();
  const clean: FlowInput = { ...input, hubIds: [...new Set(input.hubIds)] };
  const flow: InsightFlow = {
    _id: randomUUID(),
    ownerId: actor._id,
    teamId: actor.teamId,
    ...clean,
    version: 1,
    versions: [{ version: 1, savedAt: now, savedBy: actor._id, definition: clean }],
    createdAt: now,
    updatedAt: now,
  };
  await (await flowsCol()).insertOne(flow);
  return flowView(flow, actor);
}

export async function updateFlow(actor: Actor, id: string, input: FlowInput) {
  const existing = await requireFlow(actor, id, true);
  for (const hubId of [...new Set(input.hubIds)]) await requireHub(actor, hubId);
  const now = new Date();
  const clean: FlowInput = { ...input, hubIds: [...new Set(input.hubIds)] };
  const nextVersion = existing.version + 1;
  const updated = await (await flowsCol()).findOneAndUpdate(
    { _id: existing._id },
    {
      $set: { ...clean, version: nextVersion, updatedAt: now },
      $push: { versions: { $each: [{ version: nextVersion, savedAt: now, savedBy: actor._id, definition: clean }], $slice: -20 } },
    },
    { returnDocument: 'after' }
  );
  if (!updated) throw new RequestError(404, 'Flow was not found.');
  return flowView(updated, actor);
}

export async function duplicateFlow(actor: Actor, id: string) {
  const existing = await requireFlow(actor, id);
  return createFlow(actor, {
    name: `${existing.name} (Copy)`.slice(0, 100),
    description: existing.description,
    hubIds: existing.hubIds,
    parameters: existing.parameters,
    steps: existing.steps.map((s) => ({ ...s, id: randomUUID() })),
    reportFormat: existing.reportFormat,
    reportSections: existing.reportSections,
    sharedWithTeam: false,
  });
}

export async function deleteFlow(actor: Actor, id: string) {
  const existing = await requireFlow(actor, id, true);
  await (await flowsCol()).deleteOne({ _id: existing._id });
}

export async function listFlowRuns(actor: Actor, flowId?: string) {
  if (flowId) await requireFlow(actor, flowId);
  const query = flowId ? { flowId, ownerId: actor._id } : { ownerId: actor._id };
  const rows = await (await runsCol()).find(query).sort({ startedAt: -1 }).limit(50).toArray();
  return rows.map(({ _id: id, ...rest }) => ({ id, ...rest }));
}

function interpolatePrompt(template: string, params: Record<string, string>): string {
  const suffixParts: string[] = [];
  let prompt = template.replace(/\{\{([a-zA-Z0-9_]+)\}\}/g, (_match, key: string) => params[key] ?? '');
  for (const [key, value] of Object.entries(params)) {
    if (!value || template.includes(`{{${key}}}`)) continue;
    suffixParts.push(`${key}: ${value}`);
  }
  if (suffixParts.length) prompt = `${prompt.trim()} (${suffixParts.join(', ')})`;
  return prompt.slice(0, 500);
}

/** Deterministic natural-language Flow drafter (matches authorized Hubs and builds declarative steps). */
export async function draftFlowFromPrompt(actor: Actor, promptText: string, requestedHubIds?: string[]): Promise<FlowInput> {
  const text = promptText.trim();
  const hubs = await listHubs(actor, true);
  const lower = text.toLowerCase();
  let hubIds: string[] = [];
  if (requestedHubIds?.length) {
    for (const id of requestedHubIds) {
      await requireHub(actor, id);
      hubIds.push(id);
    }
  } else {
    hubIds = hubs
      .filter((h) => lower.includes(h.name.toLowerCase()) ||
        h.sources.some((s) => lower.includes(s.title.toLowerCase().split(' ')[0])))
      .map((h) => h._id);
    if (!hubIds.length && hubs.length) hubIds = hubs.slice(0, 4).map((h) => h._id);
  }

  const parameters: FlowParam[] = [];
  if (/monthly|month\b/i.test(text)) {
    const now = new Date();
    parameters.push(
      { key: 'month', label: 'Month', type: 'month', required: true, defaultValue: String(now.getMonth() + 1) },
      { key: 'year', label: 'Year', type: 'year', required: true, defaultValue: String(now.getFullYear()) }
    );
  } else if (/week|daily|today|yesterday|last \d+ days|date/i.test(text)) {
    parameters.push({ key: 'period', label: 'Report period', type: 'date_range', required: false, defaultValue: 'previous_week' });
  }
  if (/region|regional/i.test(text)) {
    parameters.push({ key: 'region', label: 'Region filter (optional)', type: 'region', required: false });
  }
  if (/product/i.test(text)) {
    parameters.push({ key: 'product', label: 'Product filter (optional)', type: 'product', required: false });
  }
  if (/department/i.test(text)) {
    parameters.push({ key: 'department', label: 'Department filter (optional)', type: 'department', required: false });
  }

  const steps: FlowStep[] = [];
  const sections: string[] = [];
  const metricsDetected: string[] = [];
  for (const [regex, label] of [
    [/\brevenue\b|\bsales\b/i, 'revenue'],
    [/\bprofit\b|\bmargin\b/i, 'profit'],
    [/\bexpense|cost\b/i, 'expenses'],
    [/\bpayroll|salary|headcount\b/i, 'payroll'],
    [/\binventory|stock|warehouse\b/i, 'inventory'],
  ] as const) {
    if (regex.test(text)) metricsDetected.push(label);
  }

  if (metricsDetected.length) {
    steps.push({
      id: randomUUID(),
      title: 'Core KPI summary',
      operation: 'aggregate_metric',
      prompt: `What is total ${metricsDetected.join(' and ')}?`,
      metrics: metricsDetected,
      chartType: 'kpi',
    });
    sections.push('Executive KPIs');
  }
  if (/region|regional/i.test(text)) {
    steps.push({
      id: randomUUID(),
      title: 'Regional breakdown',
      operation: 'breakdown',
      prompt: `Show ${metricsDetected[0] ?? 'revenue'} by region.`,
      metrics: metricsDetected.slice(0, 2),
      chartType: 'bar',
    });
    sections.push('Regional Performance');
  }
  if (/best product|top product|underperform|product/i.test(text)) {
    const under = /underperform|worst|lowest|bottom/i.test(text);
    steps.push({
      id: randomUUID(),
      title: under ? 'Underperforming products' : 'Top products',
      operation: under ? 'underperforming' : 'breakdown',
      prompt: under
        ? `Show lowest performing products by ${metricsDetected[0] ?? 'revenue'}.`
        : `Show top products by ${metricsDetected[0] ?? 'revenue'}.`,
      metrics: metricsDetected.slice(0, 2),
      chartType: 'bar',
    });
    sections.push(under ? 'Underperforming Products' : 'Product Performance');
  }
  if (/compar|previous|last month|last week|trend/i.test(text)) {
    steps.push({
      id: randomUUID(),
      title: 'Period-over-period comparison',
      operation: 'compare_previous',
      prompt: `Compare ${metricsDetected[0] ?? 'performance'} trend by month.`,
      metrics: metricsDetected.slice(0, 2),
      chartType: 'line',
    });
    sections.push('Period Comparison');
  }
  if (/email|document|note|contract|policy|pdf/i.test(text)) {
    steps.push({
      id: randomUUID(),
      title: 'Supporting document evidence',
      operation: 'search_knowledge',
      prompt: text.slice(0, 240),
      metrics: [],
      chartType: 'none',
    });
    sections.push('Document Evidence');
  }
  if (/recommend|insight|summary|action/i.test(text) || !steps.length) {
    steps.push({
      id: randomUUID(),
      title: steps.length ? 'Recommendations & summary' : 'Primary analysis',
      operation: 'summary_section',
      prompt: text.slice(0, 300),
      metrics: metricsDetected,
      chartType: steps.length ? 'none' : 'bar',
    });
    sections.push('Key Findings & Recommendations');
  }

  const nameBase = text.replace(/^create\s+(?:a|an)\s+/i, '').replace(/[.?!]+$/, '').slice(0, 72);
  return {
    name: nameBase ? nameBase.charAt(0).toUpperCase() + nameBase.slice(1) : 'Custom Analytics Flow',
    description: `Drafted from request: ${text.slice(0, 220)}`,
    hubIds,
    parameters,
    steps,
    reportFormat: 'markdown',
    reportSections: sections,
    sharedWithTeam: false,
  };
}

/** Executes an approved declarative Flow using the OWNER's live permissions at runtime. */
export async function executeFlowDefinition(
  owner: Actor,
  flow: { id: string; name: string; hubIds: string[]; steps: FlowStep[]; reportFormat: 'markdown' | 'json' | 'csv'; reportSections?: string[]; teamId?: string | null; sharedWithTeam?: boolean },
  params: Record<string, string>,
  triggerType: 'manual' | 'schedule' | 'preview',
  triggeredBy = owner._id,
  resolvedPeriodLabel?: string
): Promise<FlowRunRecord> {
  const freshOwner = await getActor(owner._id);
  if (!freshOwner || !freshOwner.enabled) {
    throw new RequestError(401, 'Flow owner account is disabled or unavailable.');
  }

  const started = Date.now();
  const runId = randomUUID();
  const run: FlowRunRecord = {
    _id: runId,
    flowId: flow.id,
    flowName: flow.name,
    ownerId: freshOwner._id,
    triggeredBy,
    triggerType,
    params,
    status: 'running',
    startedAt: new Date(),
    stepResults: [],
  };

  if (triggerType !== 'preview') await (await runsCol()).insertOne(run);

  let okCount = 0;
  let failCount = 0;

  try {
    // Revalidate Hub permissions before executing ANY step.
    for (const hubId of flow.hubIds) await requireHub(freshOwner, hubId);
    const scopeMode = flow.hubIds.length ? 'selected' as const : 'all' as const;

    for (const step of flow.steps) {
      const stepStarted = Date.now();
      const query = interpolatePrompt(step.prompt, params);
      try {
        const analysis = await runHubAnalysis(
          freshOwner,
          query,
          { mode: scopeMode, hubIds: flow.hubIds, sourceIds: [] },
          async () => {
            const check = await getActor(freshOwner._id);
            return !!check && check.enabled && check.credentialVersion === freshOwner.credentialVersion;
          }
        );
        const firstGood = analysis.results.find((r) => r.success);
        run.stepResults.push({
          stepId: step.id,
          title: step.title,
          operation: step.operation,
          success: true,
          summary: firstGood?.insight?.summary ?? analysis.answer,
          kpis: firstGood?.insight?.kpis,
          rows: firstGood?.rows?.slice(0, 25),
          hubs: analysis.hubs.map((h) => h.name),
          durationMs: Date.now() - stepStarted,
        });
        okCount++;
      } catch (err) {
        if (err instanceof RequestError && [401, 403].includes(err.status)) throw err;
        run.stepResults.push({
          stepId: step.id,
          title: step.title,
          operation: step.operation,
          success: false,
          summary: 'Step could not be completed with the currently authorized data.',
          error: (err as Error).message,
          durationMs: Date.now() - stepStarted,
        });
        failCount++;
      }
    }

    run.status = failCount === 0 ? 'completed' : okCount > 0 ? 'partial' : 'failed';
  } catch (err) {
    run.status = 'failed';
    run.error = (err as Error).message;
  }

  run.finishedAt = new Date();
  run.durationMs = Date.now() - started;

  if (triggerType !== 'preview' && run.status !== 'failed') {
    const report = await saveReport({
      ownerId: freshOwner._id,
      teamId: flow.teamId ?? freshOwner.teamId,
      sharedWithTeam: !!flow.sharedWithTeam,
      title: resolvedPeriodLabel ? `${flow.name} — ${resolvedPeriodLabel}` : flow.name,
      sourceType: triggerType === 'schedule' ? 'schedule' : 'flow',
      sourceId: flow.id,
      format: flow.reportFormat,
      params,
      periodLabel: resolvedPeriodLabel,
      sections: run.stepResults.map((s) => ({
        title: s.title,
        summary: s.summary,
        kpis: s.kpis,
        rows: s.rows,
        sources: s.hubs,
        error: s.error,
      })),
    });
    run.reportId = report._id;
  }

  if (triggerType !== 'preview') {
    await (await runsCol()).updateOne({ _id: runId }, { $set: {
      status: run.status, finishedAt: run.finishedAt, durationMs: run.durationMs,
      stepResults: run.stepResults, reportId: run.reportId, error: run.error,
    } });
    await (await flowsCol()).updateOne({ _id: flow.id }, { $set: { lastRunAt: run.finishedAt } });
  }

  return run;
}
