import React, { useEffect, useState } from 'react';
import { X, FileText, ShieldCheck, Clock } from 'lucide-react';
import { fetchAuditLogs } from '../services/api';

interface AuditLogsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const AuditLogsModal: React.FC<AuditLogsModalProps> = ({ isOpen, onClose }) => {
  const [logs, setLogs] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setLoading(true);
      fetchAuditLogs()
        .then((res) => {
          setLogs(res.logs || []);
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
      <div className="glass-panel w-full max-w-3xl rounded-2xl border border-slate-700 p-6 shadow-2xl overflow-hidden animate-in fade-in duration-200">
        <div className="flex items-center justify-between pb-4 mb-4 border-b border-slate-800">
          <div className="flex items-center space-x-2.5">
            <div className="p-2 rounded-xl bg-sky-950 text-sky-400 border border-sky-800">
              <FileText className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">System Audit & Compliance Log</h3>
              <p className="text-xs text-slate-400">Read-only Query Guardian verification records for MongoDB pipelines</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white transition">
            <X className="h-5 w-5" />
          </button>
        </div>

        {loading ? (
          <div className="py-12 text-center text-slate-400 text-sm">Loading audit logs...</div>
        ) : logs.length > 0 ? (
          <div className="space-y-3 max-h-[60vh] overflow-y-auto pr-2">
            {logs.map((log, idx) => (
              <div key={idx} className="bg-slate-900/80 border border-slate-800 rounded-xl p-4 text-xs font-mono">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-slate-400 font-bold">{log.requestId}</span>
                  <span className="flex items-center gap-1 text-emerald-400 bg-emerald-950 px-2 py-0.5 rounded border border-emerald-800">
                    <ShieldCheck className="h-3 w-3" /> {log.validationStatus}
                  </span>
                </div>
                <div className="text-slate-300 mb-2">{log.userQuestion}</div>
                <pre className="text-emerald-300 bg-slate-950 p-2.5 rounded-lg border border-slate-800 overflow-x-auto text-[11px] mb-2">
                  {log.generatedPipeline}
                </pre>
                <div className="flex items-center justify-between text-slate-500 text-[10px]">
                  <span>Rows: {log.rowsReturned}</span>
                  <span className="flex items-center gap-1"><Clock className="h-3 w-3" /> {log.durationMs}ms</span>
                  <span>{new Date(log.timestamp).toLocaleTimeString()}</span>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="py-8 text-center text-slate-400 text-sm">No audit records logged yet.</div>
        )}
      </div>
    </div>
  );
};
