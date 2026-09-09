import React, { useState } from 'react';
import { ChevronDown, ChevronUp, Check, Clock, ShieldCheck, Database, Bot, Zap, Code, Terminal, CheckCircle2, AlertTriangle } from 'lucide-react';

export interface ExecutionStep {
  name: string;
  action: string;
  status: 'completed' | 'failed' | 'in_progress' | 'pending';
  durationMs: number;
  tool?: string;
  details?: any;
}

interface AgentTraceTimelineProps {
  steps?: ExecutionStep[];
  trace?: any[];
  totalDurationMs: number;
  mongoPipeline?: any[];
}

export const AgentTraceTimeline: React.FC<AgentTraceTimelineProps> = ({
  steps = [],
  trace = [],
  totalDurationMs,
  mongoPipeline,
}) => {
  const [isOpen, setIsOpen] = useState(true);

  // Normalize steps from execution.steps or trace
  const displaySteps: ExecutionStep[] = steps && steps.length > 0
    ? steps
    : (trace || []).map((t: any) => ({
        name: t.name || t.agentName || 'Agent Step',
        action: t.action || 'Processing',
        status: t.status || 'completed',
        durationMs: t.durationMs || 0,
        tool: t.tool,
        details: typeof t.details === 'object' ? JSON.stringify(t.details) : t.details,
      }));

  return (
    <div className="bg-white rounded-2xl border border-slate-200 mb-8 overflow-hidden transition-all duration-300 shadow-sm hover-lift">
      {/* Header Bar */}
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="w-full px-6 py-4 flex items-center justify-between bg-slate-50 hover:bg-slate-100 transition border-b border-slate-200"
      >
        <div className="flex items-center space-x-3">
          <div className="p-2 rounded-lg bg-blue-100 border border-blue-200 text-blue-600">
            <Zap className="h-4 w-4" />
          </div>
          <div className="text-left">
            <div className="flex items-center space-x-2">
              <h3 className="text-sm font-bold tracking-wider text-slate-800 uppercase font-mono">AGENT EXECUTION</h3>
              <span className="px-2 py-0.5 text-[10px] font-mono font-medium bg-emerald-50 text-emerald-700 border border-emerald-100 rounded-full">
                Safe Operational Tracing
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">Real-time step-by-step multi-agent orchestration timeline</p>
          </div>
        </div>

        <div className="flex items-center space-x-4">
          <span className="inline-flex items-center space-x-1.5 px-3 py-1 rounded-lg bg-white text-slate-600 font-mono text-xs border border-slate-200 shadow-sm">
            <Clock className="h-3.5 w-3.5 text-blue-500" />
            <span>Total: {totalDurationMs} ms</span>
          </span>
          {isOpen ? <ChevronUp className="h-4 w-4 text-slate-400" /> : <ChevronDown className="h-4 w-4 text-slate-400" />}
        </div>
      </button>

      {/* Expandable Body */}
      {isOpen && (
        <div className="p-6 bg-white">
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3 mb-6">
            {displaySteps.map((step, idx) => {
              let icon = <Bot className="h-3.5 w-3.5 text-blue-500" />;
              if (step.name.includes('MCP') || step.tool) icon = <Database className="h-3.5 w-3.5 text-emerald-500" />;
              if (step.name.includes('Guardian') || step.name.includes('Security')) icon = <ShieldCheck className="h-3.5 w-3.5 text-sky-500" />;

              const isCompleted = step.status === 'completed';
              const isFailed = step.status === 'failed';

              return (
                <div
                  key={idx}
                  className="bg-slate-50 p-3 rounded-xl border border-slate-200 flex flex-col justify-between hover:border-slate-300 transition shadow-sm"
                >
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-[10px] font-mono font-bold text-slate-400">0{idx + 1}</span>
                      {isCompleted ? (
                        <div className="h-4 w-4 rounded-full bg-emerald-100 border border-emerald-200 flex items-center justify-center">
                          <Check className="h-2.5 w-2.5 text-emerald-600" />
                        </div>
                      ) : isFailed ? (
                        <div className="h-4 w-4 rounded-full bg-rose-100 border border-rose-200 flex items-center justify-center">
                          <AlertTriangle className="h-2.5 w-2.5 text-rose-600" />
                        </div>
                      ) : (
                        <div className="h-3 w-3 rounded-full border-2 border-blue-500 border-t-transparent animate-spin" />
                      )}
                    </div>

                    <div className="flex items-center space-x-1.5 mb-1">
                      {icon}
                      <h4 className="text-xs font-bold text-slate-800 truncate">{step.name}</h4>
                    </div>
                    <p className="text-[11px] text-slate-500 leading-tight mb-2 truncate">{step.action}</p>

                    {step.tool && (
                      <div className="mb-2">
                        <span className="px-1.5 py-0.5 text-[9px] font-mono font-bold bg-blue-50 text-blue-700 border border-blue-100 rounded">
                          tool: {step.tool}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="pt-2 border-t border-slate-200 flex items-center justify-between text-[10px] font-mono">
                    <span className="text-slate-500">{step.durationMs}ms</span>
                    <span className={isCompleted ? 'text-emerald-600 font-bold' : 'text-slate-400'}>
                      {isCompleted ? '✓ Done' : isFailed ? '✕ Failed' : 'Running'}
                    </span>
                  </div>

                  {step.details && (
                    <div className="mt-1.5 pt-1.5 border-t border-slate-200 text-[10px] font-mono text-slate-500 truncate">
                      {typeof step.details === 'string' ? step.details : JSON.stringify(step.details)}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Executed Pipeline Code Box */}
          {mongoPipeline && mongoPipeline.length > 0 && (
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5 font-mono">
                  <Code className="h-3.5 w-3.5 text-blue-600" /> Sanitized Aggregation Pipeline (MCP Boundary):
                </span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-100 font-bold">
                  Query Guardian Approved
                </span>
              </div>
              <pre className="text-xs font-mono text-blue-800 bg-white p-3 rounded-lg overflow-x-auto border border-slate-200 shadow-inner">
                {JSON.stringify(mongoPipeline, null, 2)}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
