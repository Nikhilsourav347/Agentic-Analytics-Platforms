import React, { useState } from 'react';
import { HelpCircle, ChevronDown, MessageSquare, ArrowRight, Settings } from 'lucide-react';

interface HelpGuideViewProps {
  setActiveTab: (tab: string) => void;
  onAskQuestion?: (question: string) => void;
}

export const HelpGuideView: React.FC<HelpGuideViewProps> = ({ setActiveTab, onAskQuestion }) => {
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  const steps = [
    { title: 'Pick a dataset', desc: 'Open Data to use the Sales or HR sample, or upload your own CSV with a date column and number columns.' },
    { title: 'Ask a question', desc: 'Type or speak a question in Ask AI. Follow-ups such as "Break that down by product" use the answer before them.' },
    { title: 'Check the answer', desc: 'Read the summary, the headline numbers and the evidence. Open "How this was calculated" to see the query and edit it.' },
    { title: 'Keep what matters', desc: 'Every answer is added to the Dashboard, which also shows a "What changed" briefing of the biggest movers.' },
  ];

  const faqs = [
    {
      q: 'Where do the numbers come from?',
      a: 'Every number is computed by a read-only MongoDB query on the active dataset. The model only writes the wording. A sentence that adds a number, place, product, month or cause that is not in the computed evidence is rejected, and the plain engine summary is shown instead.',
    },
    {
      q: 'Is my data safe here?',
      a: 'The app has no sign-in, so anyone who can reach it can ask questions, upload datasets and delete uploads. Use sample or non-sensitive data only. Queries are read-only and every query is recorded in the audit log.',
    },
    {
      q: 'Why does an answer say "Fallback rules"?',
      a: 'The language model was unavailable or rate-limited for that step, so the rules and templates produced the answer. Open the trace for the step to see the error. The numbers are still computed from the data.',
    },
    {
      q: 'What kinds of question work best?',
      a: 'Totals, trends, rankings by a field, top N, root cause of a change ("why did ... drop"), and forecasts for the next month. Questions that name a specific month, ask for an average, or compare several filters take a little longer, because the model plans the query.',
    },
  ];

  const suggestedQuestions = [
    'What was total revenue last month?',
    'Show monthly sales for the last 12 months',
    'Which region has the highest sales?',
    'Why did sales decrease last month?',
    'Forecast revenue for next month',
  ];

  const handleAsk = (q: string) => {
    setActiveTab('Ask Agent');
    if (onAskQuestion) {
      onAskQuestion(q);
    }
  };

  return (
    <div className="animate-fade-in flex flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_300px] gap-8">
      {/* Left Column */}
      <div className="order-1">
        {/* Getting Started */}
        <section className="mb-10">
          <h2 className="text-xl font-bold text-slate-800 mb-6 flex items-center gap-2">
            <HelpCircle className="h-6 w-6 text-blue-600" /> Getting Started
          </h2>
          <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm">
            <div className="space-y-6">
              {steps.map((step, i) => (
                <div key={i} className="flex gap-4">
                  <div className="h-8 w-8 rounded-full bg-blue-50 text-blue-600 font-bold flex items-center justify-center shrink-0 border border-blue-100">
                    {i + 1}
                  </div>
                  <div>
                    <h3 className="font-bold text-slate-800">{step.title}</h3>
                    <p className="text-sm text-slate-600 mt-1">{step.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section>
          <h2 className="text-xl font-bold text-slate-800 mb-6">Frequently Asked Questions</h2>
          <div className="space-y-3">
            {faqs.map((faq, i) => {
              const isOpen = openFaq === i;
              return (
                <div key={i} className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm transition-all duration-200">
                  <button
                    onClick={() => setOpenFaq(isOpen ? null : i)}
                    className="w-full text-left px-5 py-4 flex items-center justify-between hover:bg-slate-50 transition-colors focus:outline-none"
                  >
                    <span className="font-medium text-slate-800">{faq.q}</span>
                    <ChevronDown className={`h-5 w-5 text-slate-400 transition-transform duration-300 ${isOpen ? 'rotate-180' : ''}`} />
                  </button>
                  <div className={`px-5 overflow-hidden transition-all duration-300 ease-in-out ${isOpen ? 'max-h-40 pb-4 opacity-100' : 'max-h-0 opacity-0'}`}>
                    <p className="text-sm text-slate-600 leading-relaxed">{faq.a}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Right Column */}
      <div className="order-2 space-y-6">
        <div className="bg-gradient-to-b from-blue-50 to-white border border-blue-100 rounded-2xl p-6 shadow-sm">
          <div className="flex items-center gap-2 mb-4">
            <MessageSquare className="h-5 w-5 text-blue-600" />
            <h3 className="font-bold text-slate-800">Questions to try</h3>
          </div>
          <div className="space-y-2">
            {suggestedQuestions.map((q) => (
              <button
                key={q}
                onClick={() => handleAsk(q)}
                className="w-full text-left px-4 py-3 bg-white border border-slate-200 rounded-lg text-sm text-slate-600 hover:border-blue-300 hover:text-blue-700 hover:shadow-sm transition-all group flex justify-between items-center"
              >
                <span className="truncate pr-4">{q}</span>
                <ArrowRight className="h-4 w-4 text-blue-400 opacity-0 -translate-x-2 group-hover:opacity-100 group-hover:translate-x-0 transition-all duration-300 shrink-0" />
              </button>
            ))}
          </div>
        </div>

        <div className="bg-slate-800 rounded-2xl p-6 text-white shadow-lg relative overflow-hidden">
          <div className="absolute top-0 right-0 w-32 h-32 bg-blue-500/20 blur-2xl rounded-full -mr-10 -mt-10"></div>
          <h3 className="font-bold text-lg mb-2 relative z-10">Need a hand?</h3>
          <p className="text-sm text-slate-300 mb-6 relative z-10">Check that the backend, the database and the model are connected.</p>
          <button
            onClick={() => setActiveTab('Settings')}
            className="w-full bg-white text-slate-900 font-medium py-2.5 rounded-lg text-sm hover:bg-slate-100 transition-colors flex items-center justify-center gap-2 relative z-10"
          >
            <Settings className="h-4 w-4" /> Go to Settings
          </button>
        </div>
      </div>
    </div>
  );
};
