import React from 'react';
import { Lightbulb, CheckCircle2, AlertTriangle, Info, ArrowDownRight, ArrowUpRight } from 'lucide-react';
import { changeDirection } from '../utils/format';

interface InsightCardProps {
  insight: {
    summary: string;
    evidence: Array<{
      label: string;
      change: string;
      type: 'FACT' | 'EVIDENCE' | 'POSSIBLE CONTRIBUTION';
      value?: any;
    }>;
    confidence: number;
  };
}

export const InsightCard: React.FC<InsightCardProps> = ({ insight }) => {
  const { summary = 'Insufficient evidence.', evidence = [], confidence = 0 } = insight || {};
  const confidencePct = isNaN(confidence) ? 0 : Math.round(confidence * 100);

  return (
    <div className="glass-panel rounded-2xl p-6 flex flex-col justify-between h-full min-h-[360px] hover-lift transition-all duration-300">
      <div>
        {/* Header */}
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center space-x-2">
            <div className="p-2 rounded-xl bg-blue-50 text-blue-600">
              <Lightbulb className="h-4 w-4" />
            </div>
            <h3 className="text-sm font-bold text-slate-800 tracking-wide">Executive AI Insight</h3>
          </div>
          <span className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-100 text-xs font-medium">
            <CheckCircle2 className="h-3 w-3" />
            <span>{confidencePct}% Confidence</span>
          </span>
        </div>

        {/* Plain English Summary */}
        <p className="text-sm text-slate-700 leading-relaxed font-normal bg-slate-50 border border-slate-200 p-4 rounded-xl mb-5 shadow-sm">
          "{summary}"
        </p>

        {/* Evidence Breakdown Section */}
        {evidence && evidence.length > 0 && (
          <div>
            <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-3 flex items-center gap-1.5">
              <Info className="h-3.5 w-3.5 text-blue-500" /> Evidence Breakdown
            </h4>
            <div className="space-y-2.5">
              {evidence.map((item, idx) => {
                let badgeStyle = 'bg-blue-50 text-blue-700 border-blue-100';
                let icon = <Info className="h-3 w-3 text-blue-500" />;

                if (item.type === 'EVIDENCE') {
                  badgeStyle = 'bg-emerald-50 text-emerald-700 border-emerald-100';
                  icon = <CheckCircle2 className="h-3 w-3 text-emerald-500" />;
                } else if (item.type === 'POSSIBLE CONTRIBUTION') {
                  badgeStyle = 'bg-amber-50 text-amber-700 border-amber-100';
                  icon = <AlertTriangle className="h-3 w-3 text-amber-500" />;
                }

                return (
                  <div
                    key={idx}
                    className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-white border border-slate-200 text-xs shadow-sm"
                  >
                    <div className="flex min-w-0 items-center space-x-2.5">
                      <span className={`px-2 py-0.5 rounded-md border text-[10px] font-bold flex items-center gap-1 ${badgeStyle}`}>
                        {icon} {item.type}
                      </span>
                      <span className="font-semibold text-slate-700 truncate">{item.label}</span>
                    </div>

                    <div className="flex items-center space-x-2">
                      {item.value && <span className="text-slate-500 font-mono text-[11px] text-right">{String(item.value)}</span>}
                      {(() => {
                        const direction = changeDirection(item.change);
                        const style =
                          direction === 'down'
                            ? 'text-rose-600 bg-rose-50 border-rose-100'
                            : direction === 'up'
                              ? 'text-emerald-600 bg-emerald-50 border-emerald-100'
                              : 'text-slate-600 bg-slate-50 border-slate-200';
                        return (
                          <span className={`font-bold px-2 py-0.5 rounded-md border flex items-center whitespace-nowrap ${style}`}>
                            {direction === 'down' && <ArrowDownRight className="h-3 w-3 mr-0.5" />}
                            {direction === 'up' && <ArrowUpRight className="h-3 w-3 mr-0.5" />}
                            {item.change}
                          </span>
                        );
                      })()}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <div className="mt-6 pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-400 font-medium">
        <span>Verified against MongoDB MCP data</span>
        <span>Calculated in real-time</span>
      </div>
    </div>
  );
};

