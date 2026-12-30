import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { Actor, RequestError } from '../../auth/accounts.js';
import { MongoService } from '../database/mongoService.js';
import { listHubs, requireHub } from '../hubs/hubStore.js';
import { retrieveHubEvidence } from '../../mcp/tools/hubKnowledgeTools.js';
import { saveReport } from '../reports/reportService.js';

export const researchPlanSchema = z.object({
  objective: z.string().trim().min(5).max(500),
  location: z.string().trim().max(120).optional(),
  hubIds: z.array(z.string().uuid()).max(12).default([]),
  includeWeb: z.boolean().default(false),
  reportFormat: z.enum(['markdown', 'json', 'csv']).default('markdown'),
});

export interface ResearchRecord {
  _id: string;
  ownerId: string;
  objective: string;
  location?: string;
  hubIds: string[];
  webSearchAvailable: boolean;
  webSearchUsed: boolean;
  plan: string[];
  internalFindings: Array<{ hub: string; title: string; location: string; excerpt: string }>;
  externalFindings: Array<{ title: string; url: string; snippet: string }>;
  limitations: string[];
  reportId?: string;
  createdAt: Date;
}

const col = async () => (await MongoService.getInstance().getNativeDb()).collection<ResearchRecord>('insight_research');

export function isWebSearchConfigured(): boolean {
  return Boolean(process.env.INSIGHTAI_WEB_SEARCH_URL && process.env.INSIGHTAI_WEB_SEARCH_KEY);
}

export async function generateResearchPlan(actor: Actor, input: z.infer<typeof researchPlanSchema>) {
  for (const hubId of input.hubIds) await requireHub(actor, hubId);
  const webAvailable = isWebSearchConfigured();
  const plan = [
    'Scope objective and verify authorized internal Insight Hubs.',
    'Search indexed Hub documents, uploaded reports, and connected snapshots for internal context.',
    ...(input.includeWeb
      ? [webAvailable
          ? `Query configured public web search provider using non-sensitive terms${input.location ? ` near ${input.location}` : ''}.`
          : 'Public web search is not configured; record limitation without fabricating external facts.']
      : ['External web search skipped (internal-only mode).']),
    'Synthesize citation-backed findings and save report.',
  ];
  return {
    ...input,
    webSearchAvailable: webAvailable,
    plan,
  };
}

export async function runResearch(actor: Actor, input: z.infer<typeof researchPlanSchema>): Promise<ResearchRecord> {
  const hubs = input.hubIds.length
    ? await Promise.all([...new Set(input.hubIds)].map((id) => requireHub(actor, id)))
    : await listHubs(actor, true);

  const internalFindings: ResearchRecord['internalFindings'] = [];
  for (const hub of hubs.slice(0, 6)) {
    const hits = await retrieveHubEvidence(actor, hub, input.objective).catch(() => []);
    for (const hit of hits.slice(0, 4)) {
      internalFindings.push({
        hub: hub.name,
        title: hit.title,
        location: hit.location,
        excerpt: hit.excerpt,
      });
    }
  }

  const limitations: string[] = [];
  const webSearchAvailable = isWebSearchConfigured();
  if (input.includeWeb && !webSearchAvailable) {
    limitations.push('Public web search provider is not configured (set INSIGHTAI_WEB_SEARCH_URL and INSIGHTAI_WEB_SEARCH_KEY in backend/.env). Only authorized internal Hub sources were searched; no external competitors or facts were fabricated.');
  }
  if (!internalFindings.length) {
    limitations.push('No matching documents were found inside the selected authorized Insight Hubs.');
  }

  const record: ResearchRecord = {
    _id: randomUUID(),
    ownerId: actor._id,
    objective: input.objective,
    location: input.location,
    hubIds: hubs.map((h) => h._id),
    webSearchAvailable,
    webSearchUsed: false,
    plan: (await generateResearchPlan(actor, input)).plan,
    internalFindings,
    externalFindings: [],
    limitations,
    createdAt: new Date(),
  };

  const report = await saveReport({
    ownerId: actor._id,
    teamId: actor.teamId,
    sharedWithTeam: false,
    title: `Research: ${input.objective.slice(0, 68)}`,
    sourceType: 'research',
    sourceId: record._id,
    format: input.reportFormat,
    sections: [
      {
        title: 'Internal Hub Evidence',
        summary: internalFindings.length
          ? `Found ${internalFindings.length} citation-backed excerpts across ${new Set(internalFindings.map((f) => f.hub)).size} authorized Hub(s).`
          : 'No matching internal evidence was found.',
        rows: internalFindings.map((f) => ({ hub: f.hub, title: f.title, location: f.location, excerpt: f.excerpt.slice(0, 220) })),
        sources: [...new Set(internalFindings.map((f) => f.hub))],
      },
      ...(limitations.length ? [{ title: 'Scope & Limitations', summary: limitations.join(' ') }] : []),
    ],
  });
  record.reportId = report._id;
  await (await col()).insertOne(record);
  return record;
}

export async function listResearch(actor: Actor) {
  const rows = await (await col()).find({ ownerId: actor._id }).sort({ createdAt: -1 }).limit(30).toArray();
  return rows.map(({ _id: id, ...rest }) => ({ id, ...rest }));
}

export async function deleteResearch(actor: Actor, id: string) {
  const res = await (await col()).deleteOne({ _id: id, ownerId: actor._id });
  if (!res.deletedCount) throw new RequestError(404, 'Research record was not found.');
}
