import React from 'react';
import { ArrowDownRight, ArrowUpRight, BarChart2, Clock, LayoutDashboard, RefreshCw, Sparkles, Trash2, X } from 'lucide-react';
import { DynamicChart } from '../charts/DynamicChart';
import { InsightCard } from './InsightCard';
import { changeDirection } from '../utils/format';
import { BriefingPanel } from './BriefingPanel';

export interface DashboardKpi {
  label: string;
  value: string;
  change?: string;
  detail?: string;
}

/** One answered question, reduced to what the dashboard needs. Built only from real API responses. */
export interface DashboardItem {
  id: string;
  question: string;
  at: number;
  periodLabel?: string;
  /** Dataset the question was asked about. */
  dataset?: string;
  datasetId?: string;
  model?: string;
  fallback: boolean;
  /** Drill-down question template from the API, e.g. "Break {value} down by product". */
  drillDown?: string;
  visualization: any;
  data: { columns: string[]; rows: Record<string, any>[] };
  insight: {
    summary: string;
    evidence: any[];
    confidence: number;
    kpis: DashboardKpi[];
  };
}

const MAX_ROWS = 60;

export function toDashboardItem(response: any, dataset?: string): DashboardItem | null {
  if (!response?.success || !response.data?.rows?.length || !response.insight) return null;
  return {
    id: response.runId ?? `item-${Date.now()}`,
    question: response.question,
    at: Date.now(),
    periodLabel: response.insight.periodLabel,
    dataset,
    model: response.metrics?.llmModel,
    fallback: (response.metrics?.fallbackSteps ?? 0) > 0,
    drillDown: response.drillDown,
    visualization: response.visualization,
    data: { columns: response.data.columns ?? [], rows: response.data.rows.slice(0, MAX_ROWS) },
    insight: {
      summary: response.insight.summary,
      evidence: response.insight.evidence ?? [],
      confidence: response.insight.confidence ?? 0,
      kpis: response.insight.kpis ?? [],
    },
  };
}

interface DashboardViewProps {
  items: DashboardItem[];
  onRemove: (id: string) => void;
  onClear: () => void;
  onAsk: (question: string) => void;
  onGoToAsk: () => void;
}

const SUGGESTIONS = [
  'Show monthly sales for the last 12 months',
  'Which region has the highest sales?',
  'What was total revenue last month?',
  'Why did sales decrease last month?',
];

const timeAgo = (at: number) => {
  const minutes = Math.round((Date.now() - at) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return new Date(at).toLocaleDateString();
};

const KpiTile: React.FC<{ kpi: DashboardKpi }> = ({ kpi }) => {
  const direction = changeDirection(kpi.change);
  return (
    <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm min-w-0">
      <p className="text-xs font-medium text-slate-500 truncate" title={kpi.label}>{kpi.label}</p>
      <p className="text-2xl font-bold text-slate-800 tracking-tight mt-1 truncate" title={kpi.value}>{kpi.value}</p>
      <div className="flex items-center gap-1.5 mt-1.5 min-h-[18px]">
        {kpi.change && (
          <span
            className={`inline-flex items-center text-xs font-semibold ${
              direction === 'down' ? 'text-rose-600' : direction === 'up' ? 'text-emerald-600' : 'text-slate-600'
            }`}
          >
            {direction === 'down' && <ArrowDownRight className="h-3 w-3" />}
            {direction === 'up' && <ArrowUpRight className="h-3 w-3" />}
            {kpi.change}
          </span>
        )}
        {kpi.detail && <span className="text-xs text-slate-500 truncate" title={kpi.detail}>{kpi.detail}</span>}
      </div>
    </div>
  );
};

const SourceBadge: React.FC<{ item: DashboardItem }> = ({ item }) =>
  item.fallback ? (
    <span className="text-[10px] font-bold uppercase tracking-wide text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full">Fallback rules</span>
  ) : (
    <span className="text-[10px] font-bold uppercase tracking-wide text-emerald-700 bg-emerald-50 border border-emerald-100 px-2 py-0.5 rounded-full">{item.model ?? 'Engine'}</span>
  );

export const DashboardView: React.FC<DashboardViewProps> = ({ items, onRemove, onClear, onAsk, onGoToAsk }) => {
  if (items.length === 0) {
    return (
      <div className="space-y-8 animate-fade-in">
      <BriefingPanel onAsk={onAsk} />
      <div className="max-w-2xl mx-auto text-center py-10">
        <div className="h-14 w-14 rounded-2xl bg-blue-600 flex items-center justify-center mb-6 mx-auto shadow-lg shadow-blue-600/20">
          <LayoutDashboard className="text-white h-7 w-7" />
        </div>
        <h2 className="text-2xl font-bold text-slate-800 mb-2">Your dashboard fills up as you ask questions</h2>
        <p className="text-slate-500 mb-8">
          Every answered question appears here with its headline numbers, chart and verified evidence. Nothing on this page is sample data.
        </p>
        <div className="grid sm:grid-cols-2 gap-3 text-left">
          {SUGGESTIONS.map((q) => (
            <button
              key={q}
              onClick={() => onAsk(q)}
              className="p-4 bg-white border border-slate-200 rounded-xl text-sm font-medium text-slate-600 hover:border-blue-300 hover:text-blue-700 hover:shadow-md transition shadow-sm"
            >
              {q}
            </button>
          ))}
        </div>
        <button onClick={onGoToAsk} className="mt-6 text-sm text-blue-600 hover:text-blue-800 font-medium inline-flex items-center gap-1.5">
          <Sparkles className="h-4 w-4" /> Open Ask AI
        </button>
      </div>
      </div>
    );
  }

  const [latest, ...earlier] = items;
  return (
    <div className="space-y-8 animate-fade-in">
      <BriefingPanel onAsk={onAsk} />

      {/* Latest result */}
      <section>
        <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
          <div className="min-w-0">
            <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-1">Latest result</p>
            <h2 className="text-xl font-bold text-slate-800 break-words">{latest.question}</h2>
            <div className="flex flex-wrap items-center gap-2 mt-1.5 text-xs text-slate-500">
              <span className="inline-flex items-center gap-1"><Clock className="h-3 w-3" /> {timeAgo(latest.at)}</span>
              {latest.dataset && <span>· {latest.dataset}</span>}
              {latest.periodLabel && <span>· Period {latest.periodLabel}</span>}
              <SourceBadge item={latest} />
            </div>
          </div>
          <div className="flex gap-2 shrink-0">
            <button
              onClick={() => onAsk(latest.question)}
              className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium inline-flex items-center gap-1.5"
            >
              <RefreshCw className="h-3 w-3" /> Refresh
            </button>
            <button
              onClick={onClear}
              className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-rose-50 hover:border-rose-200 text-slate-600 hover:text-rose-700 text-xs font-medium inline-flex items-center gap-1.5"
            >
              <Trash2 className="h-3 w-3" /> Clear dashboard
            </button>
          </div>
        </div>

        {latest.insight.kpis.length > 0 && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-4">
            {latest.insight.kpis.slice(0, 4).map((kpi) => (
              <KpiTile key={kpi.label} kpi={kpi} />
            ))}
          </div>
        )}

        <div className="grid min-w-0 grid-cols-1 items-start gap-4 lg:grid-cols-5">
          <div className="min-w-0 lg:col-span-3 bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
            <DynamicChart
              visualization={latest.visualization}
              data={latest.data}
              onSelect={latest.drillDown ? (label) => onAsk(latest.drillDown!.replace('{value}', label)) : undefined}
            />
          </div>
          <div className="min-w-0 lg:col-span-2">
            <InsightCard insight={latest.insight} />
          </div>
        </div>
      </section>

      {/* Earlier results */}
      {earlier.length > 0 && (
        <section>
          <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-3">Earlier results ({earlier.length})</p>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {earlier.map((item) => {
              const headline = item.insight.kpis[0];
              return (
                <article key={item.id} className="bg-white border border-slate-200 rounded-xl shadow-sm flex flex-col overflow-hidden">
                  <div className="p-4 pb-2 flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-slate-800 line-clamp-2" title={item.question}>{item.question}</h3>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {timeAgo(item.at)}
                        {item.dataset ? ` · ${item.dataset}` : ''}
                        {item.periodLabel ? ` · ${item.periodLabel}` : ''}
                      </p>
                    </div>
                    <button
                      onClick={() => onRemove(item.id)}
                      className="p-1 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 shrink-0"
                      aria-label={`Remove "${item.question}" from dashboard`}
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  {headline && (
                    <div className="px-4">
                      <p className="text-[11px] text-slate-500">{headline.label}</p>
                      <p className="text-lg font-bold text-slate-800">
                        {headline.value}
                        {headline.change && (
                          <span className={`ml-2 text-xs font-semibold ${changeDirection(headline.change) === 'down' ? 'text-rose-600' : 'text-emerald-600'}`}>
                            {headline.change}
                          </span>
                        )}
                      </p>
                    </div>
                  )}
                  <div className="h-[220px] px-2">
                    <DynamicChart visualization={item.visualization} data={item.data} hideHeader hideBackground />
                  </div>
                  <p className="text-xs text-slate-600 px-4 pb-3 line-clamp-3" title={item.insight.summary}>{item.insight.summary}</p>
                  <div className="mt-auto border-t border-slate-100 px-4 py-2 flex items-center justify-between">
                    <SourceBadge item={item} />
                    <button onClick={() => onAsk(item.question)} className="text-xs text-blue-600 hover:text-blue-800 font-medium inline-flex items-center gap-1">
                      <BarChart2 className="h-3 w-3" /> Ask again
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
};
