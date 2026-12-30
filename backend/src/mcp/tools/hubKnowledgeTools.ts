import { Actor, RequestError } from '../../auth/accounts.js';
import { canReadSource, confirmHub, Hub } from '../../services/hubs/hubStore.js';
import { searchKnowledge } from '../../services/hubs/knowledge.js';

/** Internal MCP boundary. Only server code supplies the identity and the authorized Hub snapshot. */
export async function retrieveHubEvidence(actor: Actor, snapshot: Hub, question: string, requestedIds?: ReadonlySet<string>) {
  const hub = await confirmHub(actor, snapshot);
  if (hub.archived) throw new RequestError(404, 'Archived Hub sources are unavailable.');
  const allowed = hub.sources.filter((source) => canReadSource(actor, source) &&
    (!requestedIds || requestedIds.has(source.id)));
  const hits = await searchKnowledge(hub._id, allowed, question, 5);
  await confirmHub(actor, snapshot);
  return hits;
}
