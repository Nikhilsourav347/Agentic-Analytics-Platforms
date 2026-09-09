import React, { useEffect, useState } from 'react';
import { X, Database, Table } from 'lucide-react';
import { fetchMCPSchema } from '../services/api';

interface SchemaViewerModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const SchemaViewerModal: React.FC<SchemaViewerModalProps> = ({ isOpen, onClose }) => {
  const [schema, setSchema] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setLoading(true);
      fetchMCPSchema()
        .then((res) => {
          setSchema(res.data);
          setLoading(false);
        })
        .catch((err) => {
          console.error(err);
          setLoading(false);
        });
    }
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm">
      <div className="glass-panel w-full max-w-2xl rounded-2xl border border-slate-700 p-6 shadow-2xl overflow-hidden animate-in fade-in duration-200">
        <div className="flex items-center justify-between pb-4 mb-4 border-b border-slate-800">
          <div className="flex items-center space-x-2.5">
            <div className="p-2 rounded-xl bg-emerald-950 text-emerald-400 border border-emerald-800">
              <Database className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">MCP Discovered MongoDB Schema</h3>
              <p className="text-xs text-slate-400">Collections & fields fetched dynamically via Model Context Protocol</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white transition">
            <X className="h-5 w-5" />
          </button>
        </div>

        {loading ? (
          <div className="py-12 text-center text-slate-400 text-sm">Fetching MongoDB schema via MCP...</div>
        ) : schema && schema.tables ? (
          <div className="space-y-4 max-h-[60vh] overflow-y-auto pr-2">
            {schema.tables.map((table: any, idx: number) => (
              <div key={idx} className="bg-slate-900/80 border border-slate-800 rounded-xl p-4">
                <div className="flex items-center space-x-2 mb-3 pb-2 border-b border-slate-800/80">
                  <Table className="h-4 w-4 text-emerald-400" />
                  <span className="font-mono font-bold text-sm text-white">{table.name}</span>
                  <span className="text-xs text-slate-500 font-mono">({table.columns.length} fields)</span>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5">
                  {table.columns.map((col: any, cIdx: number) => (
                    <div key={cIdx} className="bg-slate-950/80 p-2.5 rounded-lg border border-slate-800 flex items-center justify-between text-xs">
                      <span className="font-mono text-slate-200">{col.name}</span>
                      <span className="font-mono text-[10px] text-emerald-400 bg-emerald-950 px-1.5 py-0.5 rounded border border-emerald-900">
                        {col.type}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="py-8 text-center text-slate-400 text-sm">No schema available.</div>
        )}
      </div>
    </div>
  );
};
