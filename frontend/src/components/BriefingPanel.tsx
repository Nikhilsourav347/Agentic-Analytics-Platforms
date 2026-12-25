import React, { useEffect, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Activity, RefreshCw } from 'lucide-react';
import { Briefing, fetchBriefing } from '../services/api';

const STYLE = {
  overall: { box: 'border-blue-200 bg-blue-50/60', icon: <Activity className="h-4 w-4 text-blue-600" />, change: 'text-blue-700' },
  decline: { box: 'border-rose-200 bg-rose-50/60', icon: <ArrowDownRight className="h-4 w-4 text-rose-600" />, change: 'text-rose-700' },
  gain: { box: 'border-emerald-200 bg-emerald-50/60', icon: <ArrowUpRight className="h-4 w-4 text-emerald-600" />, change: 'text-emerald-700' },
};

/** "What changed" cards. Each one asks the question that investigates it. */
export const BriefingPanel: React.FC<{ onAsk: (question: string) => void }> = ({ onAsk }) => {
  const [briefing, setBriefing] = useState<Briefing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = () => {
    setLoading(true);
    setError(null);
    fetchBriefing()
      .then(setBriefing)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  };
  useEffect(load, []);

  return (
    <section>
      <div className="flex items-end justify-between mb-3">
        <div>
          <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">What changed</p>
          <p className="text-xs text-slate-500 mt-0.5">
            {briefing ? `${briefing.period.current} compared with ${briefing.period.previous} · computed from the data, no model call` : 'Biggest movers between the last two months'}
          </p>
        </div>
        <button onClick={load} disabled={loading} className="text-xs text-slate-500 hover:text-slate-800 inline-flex items-center gap-1 disabled:opacity-50">
          <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>
      {error && <p className="text-sm text-rose-600 bg-rose-50 border border-rose-200 rounded-xl p-3">{error}</p>}
      {loading && !briefing && <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">{[0, 1, 2, 3].map((i) => <div key={i} className="h-28 rounded-xl bg-slate-100 animate-pulse" />)}</div>}
      {briefing && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
          {briefing.cards.map((card) => {
            const style = STYLE[card.kind];
            return (
              <button
                key={card.title}
                onClick={() => onAsk(card.question)}
                className={`text-left border rounded-xl p-4 shadow-sm hover:shadow-md transition ${style.box}`}
              >
                <div className="flex items-center gap-2 mb-1.5">
                  {style.icon}
                  <h3 className="text-sm font-bold text-slate-800">{card.title}</h3>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">{card.detail}</p>
                <p className={`text-xs font-semibold mt-2 ${style.change}`}>{card.question} →</p>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
};
