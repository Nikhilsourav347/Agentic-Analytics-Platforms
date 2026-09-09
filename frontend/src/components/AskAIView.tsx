import React from 'react';
import { Database, Plus, MessageSquare, ChevronDown, CheckCircle2, ShieldAlert, AlertCircle, RefreshCw, BarChart2, Mic } from 'lucide-react';
import { DynamicChart } from '../charts/DynamicChart';
import { InsightCard } from './InsightCard';
import { QueryInput } from './QueryInput';

interface AskAIViewProps {
  loading: boolean;
  error: string | null;
  responseData: any;
  lastQuestion: string;
  onSearch: (q: string) => void;
  onRetry: () => void;
}

export const AskAIView: React.FC<AskAIViewProps> = ({ 
  loading, error, responseData, lastQuestion, onSearch, onRetry 
}) => {
  const hasContent = loading || error || responseData;

  const mockQuestions = [
    { text: "Show monthly sales for the last 12 months", time: "10m ago" },
    { text: "Why did sales decrease in Q2?", time: "25m ago" },
    { text: "Headcount by department", time: "1h ago" }
  ];

  const suggestedQuestions = [
    "What was total revenue last month?",
    "Show revenue trend by month",
    "Which region has the highest sales?",
    "Compare revenue across product categories",
    "Why did revenue drop in the North region?",
    "Show units sold by customer segment"
  ];

  return (
    <div className="flex h-[calc(100vh-140px)] gap-6">
      {/* Left Rail */}
      <div className="hidden xl:flex w-[260px] flex-col shrink-0 sticky top-24 h-[calc(100vh-120px)] bg-white border border-slate-200 rounded-2xl p-4 shadow-sm">
        <button className="w-full bg-blue-600 hover:bg-blue-700 text-white font-medium py-2.5 px-4 rounded-xl flex items-center justify-center gap-2 transition shadow-sm">
          <Plus className="h-4 w-4" /> New conversation
        </button>
        <p className="text-xs text-slate-400 mt-4 mb-6 px-2 text-center leading-relaxed">
          Your questions in this session will show up here.
        </p>
        <div className="flex-1 overflow-y-auto">
          <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-3">This session</p>
          <div className="space-y-1">
            {mockQuestions.map((q, i) => (
              <button key={i} className="w-full text-left p-2 hover:bg-slate-50 rounded-lg group transition">
                <div className="flex items-center gap-2 mb-1">
                  <MessageSquare className="h-3.5 w-3.5 text-slate-400 group-hover:text-blue-500 shrink-0" />
                  <span className="text-sm text-slate-700 truncate">{q.text}</span>
                </div>
                <p className="text-[10px] text-slate-400 ml-5">{q.time}</p>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Center Column (Chat) */}
      <div className="flex-1 flex flex-col min-w-0 relative h-full bg-[radial-gradient(#e2e8f0_1px,transparent_1px)] [background-size:24px_24px]">
        <div className="flex-1 overflow-y-auto pb-40 no-scrollbar px-2">
          {!hasContent ? (
            <div className="h-full flex flex-col items-center justify-center text-center max-w-3xl mx-auto space-y-8 animate-fade-in pt-10">
              <div className="flex flex-col items-center">
                <div className="h-14 w-14 rounded-2xl bg-blue-600 flex items-center justify-center mb-6 shadow-lg shadow-blue-600/20">
                  <BarChart2 className="text-white h-7 w-7" />
                </div>
                <h2 className="text-3xl font-bold text-slate-800 mb-3 tracking-tight">Ask your business data anything.</h2>
                <p className="text-slate-500 text-[15px]">Start with a question. InsightAI will find the relevant data and build the analysis for you.</p>
              </div>
              <div className="grid grid-cols-2 gap-4 w-full">
                {suggestedQuestions.map((q, i) => (
                  <button key={i} onClick={() => onSearch(q)} className="p-4 bg-white border border-slate-200 rounded-2xl text-sm font-medium text-slate-600 hover:border-blue-300 hover:text-blue-700 hover:shadow-md transition text-left shadow-sm">
                    {q}
                  </button>
                ))}
              </div>
              <button className="text-sm text-slate-500 flex items-center gap-2 hover:text-slate-800 transition pt-4">
                <Mic className="h-4 w-4" /> Try asking with your voice
              </button>
            </div>
          ) : (
            <div className="space-y-8 max-w-4xl mx-auto w-full pt-4">
              {/* User Bubble */}
              {lastQuestion && (
                <div className="flex justify-end animate-fade-in">
                  <div className="bg-blue-600 text-white px-5 py-3.5 rounded-2xl rounded-tr-sm max-w-[85%] shadow-sm">
                    <p className="text-[15px]">{lastQuestion}</p>
                  </div>
                </div>
              )}

              {/* Error State */}
              {error && !loading && (
                <div className="flex gap-4 animate-fade-in">
                  <div className="h-8 w-8 rounded-full bg-rose-100 flex items-center justify-center shrink-0 border border-rose-200">
                    <ShieldAlert className="h-4 w-4 text-rose-600" />
                  </div>
                  <div className="flex-1 max-w-[85%]">
                    <div className="bg-rose-50 border border-rose-200 p-5 rounded-2xl rounded-tl-sm text-rose-700 shadow-sm">
                      <div className="flex items-start justify-between mb-2">
                        <h3 className="font-bold text-rose-800 flex items-center gap-2">
                          <AlertCircle className="h-4 w-4" /> Agent Notice
                        </h3>
                        <button onClick={onRetry} className="px-3 py-1.5 rounded-lg bg-white border border-rose-200 hover:bg-rose-50 text-rose-700 font-medium text-xs transition flex items-center gap-1.5">
                          <RefreshCw className="h-3 w-3" /> Retry
                        </button>
                      </div>
                      <p className="text-sm text-rose-600">{error}</p>
                    </div>
                  </div>
                </div>
              )}

              {/* AI Thinking State */}
              {loading && (
                <div className="flex gap-4 animate-fade-in">
                  <div className="h-8 w-8 rounded-full bg-blue-100 flex items-center justify-center shrink-0 border border-blue-200">
                    <div className="h-4 w-4 border-2 border-blue-200 border-t-blue-600 rounded-full animate-spin"></div>
                  </div>
                  <div className="bg-white border border-slate-200 p-5 rounded-2xl rounded-tl-sm shadow-sm max-w-[85%] w-full">
                    <h3 className="text-sm font-bold text-slate-700 mb-4 flex items-center gap-2">
                      Executing Multi-Agent Workflow
                    </h3>
                    <div className="space-y-3">
                      <div className="flex items-center gap-3 text-sm text-slate-500"><CheckCircle2 className="h-4 w-4 text-emerald-500" /> Analyzing intent with Orchestrator</div>
                      <div className="flex items-center gap-3 text-sm text-slate-500"><CheckCircle2 className="h-4 w-4 text-emerald-500" /> Discovering schema with Guardian</div>
                      <div className="flex items-center gap-3 text-sm text-blue-600 font-medium"><div className="h-2 w-2 rounded-full bg-blue-600 animate-pulse ml-1 mr-1"></div> Querying MCP Data Source...</div>
                    </div>
                  </div>
                </div>
              )}

              {/* AI Response State */}
              {responseData && responseData.success && !loading && (
                <div className="flex gap-4 animate-fade-in">
                  <div className="h-8 w-8 rounded-full bg-blue-600 flex items-center justify-center shrink-0 shadow-sm shadow-blue-600/20">
                    <span className="text-white text-xs font-bold font-mono">AI</span>
                  </div>
                  <div className="flex-1 max-w-[100%] xl:max-w-[95%]">
                    {/* Summary Row */}
                    <div className="flex flex-wrap items-start justify-between gap-4 mb-4 bg-white p-4 rounded-2xl rounded-tl-sm border border-slate-200 shadow-sm">
                      <p className="text-sm text-slate-700 leading-relaxed flex-1 min-w-[200px]">
                        {responseData.insight?.summary || "Here is the data visualization based on your request. I have queried the relevant collections and compiled the results below."}
                      </p>
                      <div className="bg-emerald-50 border border-emerald-100 px-3 py-1.5 rounded-full flex items-center gap-1.5 shrink-0">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500"></span>
                        <span className="text-xs font-bold text-emerald-700 tracking-wide uppercase">High Confidence</span>
                      </div>
                    </div>

                    {/* Content Grid */}
                    {responseData.data && (
                      <div className="space-y-4">
                        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
                          <DynamicChart visualization={responseData.visualization} data={responseData.data} />
                        </div>
                        <InsightCard insight={responseData.insight} />
                      </div>
                    )}

                    {/* Agent Trace Mock */}
                    <div className="mt-4 bg-slate-50 border border-slate-200 rounded-xl overflow-hidden">
                      <button className="w-full px-4 py-3 flex items-center justify-between text-sm font-medium text-slate-600 hover:bg-slate-100 transition">
                        <div className="flex items-center gap-2">
                          <Database className="h-4 w-4 text-slate-400" />
                          <span>View Agent Trace & Queries</span>
                        </div>
                        <ChevronDown className="h-4 w-4 text-slate-400" />
                      </button>
                    </div>

                    {/* Follow-up Chips */}
                    <div className="mt-6 flex gap-2 overflow-x-auto pb-2 no-scrollbar">
                      <button onClick={() => onSearch("Break this down by region")} className="px-4 py-1.5 bg-white border border-slate-200 text-slate-600 text-xs font-medium rounded-full hover:border-blue-300 hover:text-blue-600 whitespace-nowrap transition">
                        Break this down by region
                      </button>
                      <button onClick={() => onSearch("How does this compare to last year?")} className="px-4 py-1.5 bg-white border border-slate-200 text-slate-600 text-xs font-medium rounded-full hover:border-blue-300 hover:text-blue-600 whitespace-nowrap transition">
                        Compare to last year
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Pinned Input */}
        <div className="absolute bottom-0 left-0 right-0 pt-12 pb-4 bg-gradient-to-t from-[#f8fafc] via-[#f8fafc] to-transparent">
          <div className="max-w-3xl mx-auto w-full px-2">
            <QueryInput onSearch={onSearch} isLoading={loading} />
          </div>
        </div>
      </div>

      {/* Right Rail */}
      <div className="hidden xl:flex w-[300px] flex-col shrink-0 sticky top-24 h-[calc(100vh-120px)] bg-white border border-slate-200 rounded-2xl p-5 shadow-sm overflow-y-auto">
        <div className="mb-8">
          <h3 className="text-sm font-bold text-slate-800 mb-3">Data in scope</h3>
          <div className="flex flex-wrap gap-2">
            <span className="px-3 py-1 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-600 shadow-sm">
              Sales
            </span>
          </div>
        </div>

        <div className="mb-8 border-t border-slate-100 pt-6">
          <h3 className="text-sm font-bold text-slate-800 mb-4">How InsightAI answers</h3>
          <ul className="space-y-3 pl-1">
            <li className="flex items-start gap-3">
              <span className="text-xs font-medium text-slate-400 mt-0.5">1.</span>
              <p className="text-sm text-slate-600">Understands your question</p>
            </li>
            <li className="flex items-start gap-3">
              <span className="text-xs font-medium text-slate-400 mt-0.5">2.</span>
              <p className="text-sm text-slate-600">Finds the right data through MCP</p>
            </li>
            <li className="flex items-start gap-3">
              <span className="text-xs font-medium text-slate-400 mt-0.5">3.</span>
              <p className="text-sm text-slate-600">Checks the query is safe and read-only</p>
            </li>
            <li className="flex items-start gap-3">
              <span className="text-xs font-medium text-slate-400 mt-0.5">4.</span>
              <p className="text-sm text-slate-600">Builds the visual</p>
            </li>
            <li className="flex items-start gap-3">
              <span className="text-xs font-medium text-slate-400 mt-0.5">5.</span>
              <p className="text-sm text-slate-600">Explains the result</p>
            </li>
          </ul>
        </div>
        
        <div className="mt-auto border-t border-slate-100 pt-6">
           <div className="flex items-start gap-2 text-xs text-slate-500 leading-relaxed">
             <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
             <p>
               Answers come from the AgentVerse backend running locally. If it's not running yet, start it with <code className="font-mono bg-slate-100 px-1 rounded">npm run dev</code> in <code className="font-mono bg-slate-100 px-1 rounded">backend/</code>.
             </p>
           </div>
        </div>
      </div>
    </div>
  );
};
