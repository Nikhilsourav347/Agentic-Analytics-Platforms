import { useState } from 'react';
import { ArrowRight, Bot, Database, Layers3, Search, ShieldCheck } from 'lucide-react';

const steps = [
  { label: 'Authorize', icon: ShieldCheck, detail: 'Validate the local session and recheck Hub membership, legacy dataset grants and source ownership before returning evidence.' },
  { label: 'Plan scope', icon: Layers3, detail: 'Match selected sources to the question and bound how many collections and documents each request can use.' },
  { label: 'Orchestrate', icon: Bot, detail: 'The existing local orchestrator resolves a structured question into an intent. The query model proposes a MongoDB aggregation and the insights model interprets verified evidence.' },
  { label: 'Retrieve', icon: Database, detail: 'Query Guardian validates aggregations before MCP executes read-only MongoDB commands. The local knowledge index retrieves bounded excerpts with source locations.' },
  { label: 'Return evidence', icon: Search, detail: 'Show results and citations by source, with measured timings from executed analytics steps. Direct comparisons require compatible units, periods and metric definitions.' },
];

export function WorkspaceArchitecture() {
  const [selected, setSelected] = useState(0);
  return <section className="mx-auto max-w-6xl rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
    <h2 className="text-xl font-semibold">From question to evidence</h2>
    <div className="mt-5 flex flex-wrap items-center gap-2" aria-label="Workflow steps">
      {steps.map(({ label, icon: Icon }, index) => <div className="flex items-center gap-2" key={label}>
        <button aria-pressed={index === selected} onClick={() => setSelected(index)}
          className={('inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm ') + (index === selected ? 'border-blue-600 bg-blue-50 text-blue-700' : 'border-slate-200')}>
          <Icon size={15} />{label}</button>{index < steps.length - 1 && <ArrowRight size={14} aria-hidden className="text-slate-400" />}
      </div>)}
    </div>
    <div className="mt-5 rounded-xl bg-slate-50 p-4"><h3 className="font-semibold">{steps[selected].label}</h3><p className="mt-1 text-sm text-slate-700">{steps[selected].detail}</p></div>
  </section>;
}
