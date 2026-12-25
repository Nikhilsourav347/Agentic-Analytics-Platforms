import React, { useState } from 'react';
import { ArrowDown, ArrowRight, Bot, Database, Fingerprint, GitFork, Layers3, ShieldCheck, Sparkles, TableProperties } from 'lucide-react';

const stages = [
  { name: 'Sign in and choose data', layer: 'Authorization', icon: Fingerprint, detail: 'Express validates the local session. Dataset permissions are resolved from the account, its team, and its explicit assignments before analysis starts.', example: 'A worker selects their assigned Sales dataset.' },
  { name: 'Classify intent', layer: 'Orchestrator', icon: GitFork, detail: 'The Orchestrator receives the authorized schema and this conversation’s context. It identifies the question, metric, period, and dimensions.', example: 'Monthly revenue trend over the latest 12 data months.' },
  { name: 'Build aggregation', layer: 'Query Agent', icon: Bot, detail: 'The Query Agent returns a read-only MongoDB aggregation. Optimized mode can use deterministic rules and templates for supported requests.', example: 'Group Sales rows by year and month and sum revenue.' },
  { name: 'Check the query', layer: 'Query Guardian', icon: ShieldCheck, detail: 'The Guardian checks the collection, stage order, fields, dates, and operators. Only the authorized dataset is in scope.', example: 'The grouping key and metric must exist in the Sales schema.' },
  { name: 'Read authorized rows', layer: 'MCP and MongoDB', icon: Database, detail: 'MCP confirms dataset access and runs the guarded aggregation with server-side time, row, and response-size limits.', example: 'MongoDB returns a row for each month with matching records.' },
  { name: 'Compute evidence', layer: 'Evidence Engine', icon: TableProperties, detail: 'The engine computes figures, period comparisons, contributors, and forecast estimates from the returned rows.', example: 'Calculate the total, the peak month, and the change from the previous month.' },
  { name: 'Validate the summary', layer: 'Insights Agent', icon: Sparkles, detail: 'The local Insights model receives verified evidence and chooses engine-backed wording. The application checks the output before showing the answer and trace.', example: 'Display the verified trend with its KPI cards and an interactive chart.' },
];

export function ArchitectureView() {
  const [selected, setSelected] = useState(0);
  const stage = stages[selected];
  return <div className="mx-auto max-w-6xl space-y-5">
    <section className="analytics-hero relative isolate overflow-hidden rounded-3xl p-7 text-white lg:p-10">
      <div aria-hidden="true" className="analytics-hero-chart" />
      <h2 className="relative text-3xl font-semibold tracking-tight sm:text-4xl">From question to verified answer</h2>
      <p className="relative mt-3 max-w-xl text-sm leading-relaxed text-indigo-100">Follow the production flow from account authorization to evidence-backed analytics.</p>
    </section>
    <section aria-label="Actual system workflow" className="workspace-panel min-w-0">
      <div className="mb-4 flex items-center gap-2"><Layers3 size={19} className="text-blue-600" /><h2 className="font-semibold">Actual system workflow</h2></div>
      <ol className="grid min-w-0 grid-cols-1 gap-2 lg:grid-cols-7">
        {stages.map(({ name, layer, icon: Icon }, index) => <li key={name} className="relative min-w-0">
          <button type="button" aria-pressed={selected === index} onClick={() => setSelected(index)}
            className={`architecture-node min-h-20 w-full rounded-xl border p-3 text-left transition lg:min-h-36 ${selected === index ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-slate-200 bg-white hover:border-blue-300'}`}>
            <Icon size={20} className="mb-2 text-blue-600" />
            <span className="block text-xs text-slate-500">{layer}</span><span className="block text-sm font-semibold">{name}</span>
          </button>
          {index < stages.length - 1 && <span aria-hidden="true" className="architecture-arrow absolute bottom-[-11px] left-1/2 z-10 text-blue-600 lg:bottom-auto lg:left-auto lg:right-[-13px] lg:top-1/2">
            <ArrowDown size={15} className="lg:hidden" /><ArrowRight size={16} className="hidden lg:block" /></span>}
        </li>)}
      </ol>
      <div key={stage.name} className="mt-5 grid gap-4 rounded-xl bg-slate-50 p-4 animate-fade-in md:grid-cols-2">
        <div><h3 className="font-semibold">{stage.name}</h3><p className="mt-1 text-sm leading-relaxed text-slate-600">{stage.detail}</p></div>
        <div className="rounded-lg border border-slate-200 bg-white p-3"><p className="text-xs font-semibold text-blue-600">Illustrative example</p>
          <p className="mt-1 text-sm text-slate-600">{stage.example}</p></div>
      </div>
    </section>
    <div className="grid gap-4 md:grid-cols-2">
      <section className="workspace-panel"><h2 className="font-semibold">Local inference</h2><p className="mt-2 text-sm leading-relaxed text-slate-600">Three role-specific Qwen models run through Ollama one at a time. Prompts receive authorized context and results stay on the local application and database.</p></section>
      <section className="workspace-panel"><h2 className="font-semibold">Read-only tools and role boundaries</h2><p className="mt-2 text-sm leading-relaxed text-slate-600">Administrators manage accounts and system settings. Team leaders manage their team's data. Workers have read access to explicitly assigned datasets and their own conversations.</p></section>
    </div>
  </div>;
}
