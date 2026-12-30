import React from 'react';
import { Activity, Database, HelpCircle, Home, Layers3, LayoutDashboard, PanelLeftClose, PanelLeftOpen, Plug, Settings, ShieldCheck, Sparkles, Users, Workflow, X } from 'lucide-react';
import type { Role } from '../services/workspace';

const navigation = [
  { title: 'Home', icon: Home }, { title: 'Ask Agent', icon: Sparkles }, { title: 'Insight Hubs', icon: Layers3 },
  { title: 'Dashboard', icon: LayoutDashboard }, { title: 'Integrations', icon: Plug }, { title: 'Architecture', icon: Workflow },
  { title: 'Data', icon: Database }, { title: 'Accuracy', icon: ShieldCheck },
  { title: 'User Management', icon: Users, admin: true }, { title: 'Settings', icon: Settings, admin: true },
  { title: 'Help & Support', icon: HelpCircle },
];

export const Sidebar: React.FC<{
  activeTab: string; setActiveTab: (tab: string) => void; isOpen: boolean; onClose: () => void;
  compact: boolean; onCompact: () => void; role: Role;
}> = ({ activeTab, setActiveTab, isOpen, onClose, compact, onCompact, role }) => (
  <>
    {isOpen && <button type="button" aria-label="Close navigation overlay" onClick={onClose} className="fixed inset-0 z-40 bg-slate-900/50 md:hidden" />}
    <aside className={`fixed inset-y-0 left-0 z-50 flex w-60 flex-col border-r border-slate-200 bg-white p-4 transition-[transform,width] md:translate-x-0 ${isOpen ? '' : 'invisible -translate-x-full md:visible'} ${compact ? 'md:w-[76px]' : ''}`}>
      <div className="mb-7 flex items-center gap-2 px-1">
        <div className="grid size-9 shrink-0 place-items-center rounded-xl bg-blue-600 text-white"><Activity size={19} /></div>
        <span className={`flex-1 font-semibold tracking-tight ${compact ? 'md:hidden' : ''}`}>InsightAI</span>
        <button aria-label="Close navigation" onClick={onClose} className="p-1 md:hidden"><X size={19} /></button>
      </div>
      <nav aria-label="Workspace navigation" className="space-y-1 overflow-auto">
        {navigation.filter((item) => !item.admin || role === 'ADMIN').map(({ title, icon: Icon }) => <button type="button" key={title} title={title} aria-label={title}
          aria-current={title === activeTab ? 'page' : undefined}
          onClick={() => { setActiveTab(title); onClose(); }}
          className={`flex w-full min-w-0 items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition ${title === activeTab ? 'bg-blue-50 text-blue-700' : 'text-slate-600 hover:bg-slate-50'}`}>
          <Icon size={17} className="shrink-0" /><span className={compact ? 'md:hidden' : ''}>{title}</span>
        </button>)}
      </nav>
      <button onClick={onCompact} aria-label={compact ? 'Expand navigation' : 'Collapse navigation'}
        className="mt-auto hidden items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-500 hover:bg-slate-100 md:flex">
        {compact ? <PanelLeftOpen size={17} /> : <><PanelLeftClose size={17} /> Collapse menu</>}
      </button>
    </aside>
  </>
);
