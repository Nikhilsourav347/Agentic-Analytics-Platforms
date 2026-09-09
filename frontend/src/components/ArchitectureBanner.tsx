import React from 'react';
import { Database, ArrowRight, ShieldCheck, Bot, Sparkles, Cpu, CheckCircle2 } from 'lucide-react';

export const ArchitectureBanner: React.FC = () => {
  return (
    <div className="w-full mb-8">
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
        <div className="flex flex-col lg:flex-row gap-6 lg:items-center justify-between">
          
          {/* Data Source Indicator (Left Column) */}
          <div className="flex items-center space-x-4 lg:border-r border-slate-200 pb-4 lg:pb-0 lg:pr-6 shrink-0">
            <div className="h-12 w-12 rounded-lg bg-emerald-50 border border-emerald-100 flex items-center justify-center text-emerald-600 shrink-0">
              <Database className="h-6 w-6" />
            </div>
            <div className="min-w-0">
              <div className="text-[10px] font-mono font-bold uppercase tracking-widest text-slate-400">
                Data Source
              </div>
              <div className="flex items-center space-x-2 mt-1">
                <span className="relative flex h-2 w-2 shrink-0">
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                </span>
                <span className="text-sm font-bold text-slate-800 tracking-wide truncate">
                  Connected through MCP
                </span>
              </div>
              <p className="text-[11px] text-slate-500 font-mono mt-1 truncate max-w-[200px]">
                mongodb://127.0.0.1:27017/agentverse
              </p>
            </div>
          </div>

          {/* AI Workflow Flowchart (Right Column) */}
          <div className="flex-1 flex flex-col justify-center min-w-0">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[10px] font-mono font-bold uppercase tracking-widest text-slate-400">
                AI Workflow Architecture
              </span>
              <div className="flex items-center gap-2">
                <span className="text-[10px] text-indigo-700 font-mono flex items-center gap-1.5 bg-indigo-50 px-2 py-0.5 rounded border border-indigo-100 font-bold">
                  <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                  LLM: qwen2.5:3b (Local)
                </span>
                <span className="text-[10px] text-emerald-700 font-mono flex items-center gap-1 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-100 font-bold">
                  <CheckCircle2 className="h-3 w-3" /> Zero-Trust Pipeline
                </span>
              </div>
            </div>

            {/* Workflow Step Nodes */}
            <div className="flex items-center space-x-2 font-mono text-xs overflow-x-auto pb-1">
              
              {/* Step 1: Orchestrator */}
              <div className="flex items-center space-x-1.5 px-3 py-1.5 rounded bg-slate-50 border border-slate-200 text-slate-700 shadow-sm shrink-0">
                <Bot className="h-3.5 w-3.5 text-blue-500" />
                <span className="font-bold text-[11px]">Orchestrator</span>
              </div>

              <ArrowRight className="h-3.5 w-3.5 text-slate-300 shrink-0" />

              {/* Step 2: Query Agent */}
              <div className="flex items-center space-x-1.5 px-3 py-1.5 rounded bg-slate-50 border border-slate-200 text-slate-700 shadow-sm shrink-0">
                <Cpu className="h-3.5 w-3.5 text-blue-500" />
                <span className="font-bold text-[11px]">Query Agent</span>
              </div>

              <ArrowRight className="h-3.5 w-3.5 text-slate-300 shrink-0" />

              {/* Step 3: Guardian */}
              <div className="flex items-center space-x-1.5 px-3 py-1.5 rounded bg-slate-50 border border-slate-200 text-slate-700 shadow-sm shrink-0">
                <ShieldCheck className="h-3.5 w-3.5 text-blue-500" />
                <span className="font-bold text-[11px]">Guardian</span>
              </div>

              <ArrowRight className="h-3.5 w-3.5 text-slate-300 shrink-0" />

              {/* Step 4: MCP */}
              <div className="flex items-center space-x-1.5 px-3 py-1.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 shadow-sm shrink-0">
                <Database className="h-3.5 w-3.5 text-emerald-600" />
                <span className="font-bold text-[11px]">MCP</span>
              </div>

              <ArrowRight className="h-3.5 w-3.5 text-slate-300 shrink-0" />

              {/* Step 5: Insight */}
              <div className="flex items-center space-x-1.5 px-3 py-1.5 rounded bg-slate-50 border border-slate-200 text-slate-700 shadow-sm shrink-0">
                <Sparkles className="h-3.5 w-3.5 text-blue-500" />
                <span className="font-bold text-[11px]">Insight</span>
              </div>

            </div>
          </div>

        </div>
      </div>
    </div>
  );
};


