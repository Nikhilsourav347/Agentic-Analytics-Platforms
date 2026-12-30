import React, { useState } from 'react';
import {
  Activity, Bot, CalendarClock, ChevronDown, ChevronRight, Compass,
  GitBranch, Home, Layers3, MoreHorizontal, PanelLeftClose, PanelLeftOpen,
  Plug, Settings, Shield, Sparkles, X,
} from 'lucide-react';
import type { Role } from '../services/workspace';

interface NavProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  isOpen: boolean;
  onClose: () => void;
  compact: boolean;
  onCompact: () => void;
  role: Role;
}

const moreItems = [
  { title: 'Flows', icon: GitBranch },
  { title: 'Research', icon: Compass },
  { title: 'Schedules', icon: CalendarClock },
];

export const Sidebar: React.FC<NavProps> = ({ activeTab, setActiveTab, isOpen, onClose, compact, onCompact, role }) => {
  const isMoreActive = moreItems.some((item) => item.title === activeTab);
  const [moreOpen, setMoreOpen] = useState(isMoreActive || false);
  const canAdmin = role === 'ADMIN' || role === 'TEAM_LEADER';

  const primaryBefore = [
    { title: 'Home', icon: Home },
    { title: 'Ask Agent', icon: Sparkles },
    { title: 'Insight Hubs', icon: Layers3 },
    { title: 'Integrations', icon: Plug },
  ];
  const primaryAfter = [
    { title: 'AI Models', icon: Bot },
    ...(canAdmin ? [{ title: 'Administration', icon: Shield }] : []),
    { title: 'Settings', icon: Settings },
  ];

  const renderBtn = (title: string, Icon: React.ElementType, nested = false) => (
    <button
      type="button"
      key={title}
      title={title}
      aria-label={title}
      aria-current={title === activeTab ? 'page' : undefined}
      onClick={() => { setActiveTab(title); onClose(); }}
      className={`flex w-full min-w-0 items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm font-medium transition ${
        nested ? 'pl-9 text-[13px]' : 'py-2.5'
      } ${
        title === activeTab
          ? 'bg-blue-50 text-blue-700'
          : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
      }`}
    >
      <Icon size={nested ? 15 : 17} className="shrink-0" />
      <span className={`truncate ${compact ? 'md:hidden' : ''}`}>{title}</span>
    </button>
  );

  return (
    <>
      {isOpen && <button type="button" aria-label="Close navigation overlay" onClick={onClose} className="fixed inset-0 z-40 bg-slate-900/50 md:hidden" />}
      <aside className={`fixed inset-y-0 left-0 z-50 flex w-60 flex-col border-r border-slate-200 bg-white p-4 transition-[transform,width] md:translate-x-0 ${isOpen ? '' : 'invisible -translate-x-full md:visible'} ${compact ? 'md:w-[76px]' : ''}`}>
        <div className="mb-6 flex items-center gap-2 px-1">
          <div className="grid size-9 shrink-0 place-items-center rounded-xl bg-blue-600 text-white"><Activity size={19} /></div>
          <span className={`flex-1 font-semibold tracking-tight ${compact ? 'md:hidden' : ''}`}>InsightAI</span>
          <button type="button" aria-label="Close navigation" onClick={onClose} className="p-1 md:hidden"><X size={19} /></button>
        </div>

        <nav aria-label="Workspace navigation" className="space-y-1 overflow-y-auto">
          {primaryBefore.map(({ title, icon }) => renderBtn(title, icon))}

          <div className="pt-0.5">
            <button
              type="button"
              aria-expanded={moreOpen}
              aria-label="More navigation items"
              onClick={() => setMoreOpen((v) => !v)}
              className={`flex w-full min-w-0 items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition ${
                isMoreActive && !moreOpen
                  ? 'bg-blue-50 text-blue-700'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <MoreHorizontal size={17} className="shrink-0" />
              <span className={`flex-1 ${compact ? 'md:hidden' : ''}`}>More</span>
              <span className={compact ? 'md:hidden' : ''}>
                {moreOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
              </span>
            </button>
            {(moreOpen || compact) && (
              <div className={`mt-0.5 space-y-0.5 ${compact ? 'md:space-y-1' : ''}`}>
                {moreItems.map(({ title, icon }) => renderBtn(title, icon, !compact))}
              </div>
            )}
          </div>

          <div className="my-2 border-t border-slate-100" />
          {primaryAfter.map(({ title, icon }) => renderBtn(title, icon))}
        </nav>

        <button
          type="button"
          onClick={onCompact}
          aria-label={compact ? 'Expand navigation' : 'Collapse navigation'}
          className="mt-auto hidden items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-500 hover:bg-slate-100 md:flex"
        >
          {compact ? <PanelLeftOpen size={17} /> : <><PanelLeftClose size={17} /> Collapse menu</>}
        </button>
      </aside>
    </>
  );
};
