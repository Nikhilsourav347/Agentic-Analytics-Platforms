import React, { useState } from 'react';
import { ArrowUp, Loader2 } from 'lucide-react';

interface QueryInputProps {
  onSearch: (question: string) => void;
  isLoading: boolean;
}

export const QueryInput: React.FC<QueryInputProps> = ({ onSearch, isLoading }) => {
  const [question, setQuestion] = useState('');
  return (
    <form className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-2 shadow-lg focus-within:border-blue-500"
      onSubmit={(event) => {
        event.preventDefault();
        if (!question.trim() || isLoading) return;
        onSearch(question.trim());
        setQuestion('');
      }}>
      <input aria-label="Analytics question" value={question} onChange={(event) => setQuestion(event.target.value)}
        maxLength={500} placeholder="Ask a question about your data…" className="min-w-0 flex-1 bg-transparent px-3 py-2 text-sm outline-none" />
      <button type="submit" aria-label="Send question" disabled={!question.trim() || isLoading}
        className="grid size-10 shrink-0 place-items-center rounded-xl bg-blue-600 text-white transition hover:bg-blue-700 disabled:opacity-50">
        {isLoading ? <Loader2 size={18} className="animate-spin" /> : <ArrowUp size={18} />}
      </button>
    </form>
  );
};
