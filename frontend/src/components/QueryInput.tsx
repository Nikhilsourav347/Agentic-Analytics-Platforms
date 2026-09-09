import React, { useState } from 'react';
import { Plus, Paperclip, Mic, ArrowUp, Loader2 } from 'lucide-react';

interface QueryInputProps {
  onSearch: (question: string) => void;
  isLoading: boolean;
}

export const QueryInput: React.FC<QueryInputProps> = ({ onSearch, isLoading }) => {
  const [question, setQuestion] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (question.trim() && !isLoading) {
      onSearch(question.trim());
      setQuestion('');
    }
  };

  return (
    <div className="w-full mb-4">
      <form onSubmit={handleSubmit} className="relative max-w-[800px] mx-auto">
        <div className="flex flex-col bg-white border border-slate-200 rounded-[28px] p-2 shadow-sm focus-within:ring-2 focus-within:ring-blue-500/10 focus-within:border-slate-300 transition-all duration-300">
          <textarea
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSubmit(e);
              }
            }}
            placeholder="Ask a follow-up, or start a new question"
            className="w-full bg-transparent px-4 py-3 text-slate-800 placeholder-slate-400 text-[15px] focus:outline-none font-sans resize-none min-h-[56px] mt-1"
            rows={1}
            disabled={isLoading}
          />
          <div className="flex items-center justify-between px-2 pb-1 pt-2">
            <div className="flex items-center gap-2">
              <button type="button" className="h-9 w-9 flex items-center justify-center rounded-full border border-slate-200 text-slate-400 hover:text-slate-600 hover:bg-slate-50 transition">
                <Plus className="h-4 w-4" />
              </button>
              <button type="button" className="h-9 w-9 flex items-center justify-center rounded-full border border-slate-200 text-slate-400 hover:text-slate-600 hover:bg-slate-50 transition">
                <Paperclip className="h-4 w-4" />
              </button>
            </div>
            <div className="flex items-center gap-2">
              <button type="button" className="h-9 w-9 flex items-center justify-center rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-50 transition">
                <Mic className="h-5 w-5" />
              </button>
              <button
                type="submit"
                disabled={isLoading || !question.trim()}
                className="h-9 w-9 flex items-center justify-center rounded-full bg-[#8fb2fb] hover:bg-blue-500 text-white disabled:opacity-50 disabled:cursor-not-allowed transition shadow-sm"
              >
                {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-5 w-5" />}
              </button>
            </div>
          </div>
        </div>
      </form>
    </div>
  );
};

