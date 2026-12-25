import React, { useState } from 'react';
import { ChevronDown, ChevronUp, Code2, Play } from 'lucide-react';

interface QueryExplainerProps {
  description?: string[];
  pipeline?: unknown[];
  busy: boolean;
  /** Re-run with an edited pipeline. The backend's Query Guardian still validates it. */
  onRun: (pipeline: Record<string, unknown>[]) => void;
}

/** "How this was calculated": the query in plain English, with an editor to change and re-run it. */
export const QueryExplainer: React.FC<QueryExplainerProps> = ({ description = [], pipeline = [], busy, onRun }) => {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(() => JSON.stringify(pipeline, null, 2));
  const [error, setError] = useState<string | null>(null);

  if (!description.length && !pipeline.length) return null;

  const run = () => {
    try {
      const parsed = JSON.parse(text);
      if (!Array.isArray(parsed) || parsed.length === 0 || !parsed.every((s) => s && typeof s === 'object' && !Array.isArray(s))) {
        throw new Error('The pipeline must be a JSON array of stage objects.');
      }
      setError(null);
      onRun(parsed);
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl shadow-sm">
      <button onClick={() => setOpen(!open)} className="w-full flex items-center justify-between px-4 py-3 text-sm font-semibold text-slate-700">
        <span className="inline-flex items-center gap-2">
          <Code2 className="h-4 w-4 text-blue-600" /> How this was calculated
        </span>
        {open ? <ChevronUp className="h-4 w-4 text-slate-400" /> : <ChevronDown className="h-4 w-4 text-slate-400" />}
      </button>
      {open && (
        <div className="px-4 pb-4 space-y-3">
          <ol className="list-decimal pl-5 space-y-1 text-sm text-slate-600">
            {description.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ol>
          {!editing ? (
            <button onClick={() => setEditing(true)} className="text-xs font-medium text-blue-600 hover:text-blue-800">
              Edit the query and re-run it
            </button>
          ) : (
            <div className="space-y-2">
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                spellCheck={false}
                aria-label="Aggregation pipeline JSON"
                className="w-full h-56 font-mono text-xs bg-slate-50 border border-slate-200 rounded-lg p-3 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
              {error && <p className="text-xs text-rose-600">{error}</p>}
              <div className="flex items-center gap-2">
                <button
                  onClick={run}
                  disabled={busy}
                  className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Play className="h-3 w-3" /> Run edited query
                </button>
                <button onClick={() => { setEditing(false); setError(null); setText(JSON.stringify(pipeline, null, 2)); }} className="px-3 py-1.5 rounded-lg text-xs text-slate-600 hover:bg-slate-100">
                  Cancel
                </button>
                <span className="text-[11px] text-slate-400">Read-only stages only. The Query Guardian checks every edit.</span>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
