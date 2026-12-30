import type { KnowledgeHit } from './knowledge.js';

export function fuseEvidence(hits: KnowledgeHit[], max = 6) {
  const seen = new Set<string>();
  return [...hits].sort((a, b) => b.score - a.score).filter((hit) => {
    const identity = hit.hubId + ':' + hit.sourceId + ':' + hit.excerpt.replace(/\s+/g, ' ').trim();
    if (seen.has(identity)) return false;
    seen.add(identity);
    return true;
  }).slice(0, max);
}

export function evidenceSummary(results: { success: boolean }[], excerpts: number) {
  const successful = results.filter((result) => result.success).length;
  if (!successful && !excerpts) return 'The selected scope returned no usable evidence. Choose sources that cover the question or narrow the request.';
  if (successful > 1) return 'The comparison lists verified figures by source. A combined total or join needs matching units, periods and verified metric or entity definitions.';
  if (successful && excerpts) return 'The analytical result and document excerpts are presented together with their sources.';
  if (excerpts) return 'These excerpts matched your question. Use the citations to review their context.';
  return 'The selected source returned the analytical result below.';
}
