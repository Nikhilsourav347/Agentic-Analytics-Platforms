import React from 'react';
import { Home, LayoutGrid, Lightbulb, Sparkles, Settings, HelpCircle, Activity } from 'lucide-react';

interface SidebarProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  isOpen: boolean;
  onClose: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({ activeTab, setActiveTab, isOpen, onClose }) => {
  const mainItems = [
    { label: 'Dashboard', icon: LayoutGrid },
    { label: 'Insights & Reports', icon: Lightbulb },
    { label: 'Saved Dashboards', icon: Home },
  ];

  const workspaceItems = [
    { label: 'Ask AI', icon: Sparkles },
  ];

  const bottomItems = [
    { label: 'Settings', icon: Settings },
    { label: 'Help & Support', icon: HelpCircle },
  ];

  return (
    <>
      {/* Mobile Overlay */}
      {isOpen && (
        <div 
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-40 md:hidden animate-fade-in"
          onClick={onClose}
        />
      )}
      
      <aside className={`fixed left-0 top-0 h-screen w-64 bg-white border-r border-slate-200 flex flex-col justify-between z-50 shadow-sm transition-transform duration-300 ease-in-out md:translate-x-0 ${
        isOpen ? 'translate-x-0' : '-translate-x-full'
      }`}>
      <div className="p-5 overflow-y-auto">
        {/* Logo Section */}
        <div className="flex items-center space-x-2.5 mb-8 pl-2">
          <div className="h-8 w-8 rounded-lg flex items-center justify-center bg-blue-600 shadow-sm">
            <Activity className="h-5 w-5 text-white" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-800 tracking-tight leading-none">InsightAI</h1>
            <p className="text-[10px] text-slate-500 font-medium">Agentic Analytics</p>
          </div>
        </div>

        {/* MAIN Section */}
        <div className="mb-6">
          <p className="text-[10px] font-bold text-slate-400 tracking-wider mb-2 pl-3 uppercase">Main</p>
          <nav className="space-y-1">
            {mainItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.label;
              return (
                <button
                  key={item.label}
                  onClick={() => { setActiveTab(item.label); onClose(); }}
                  className={`w-full flex items-center space-x-3 px-3 py-2 rounded-lg text-sm font-medium transition-all duration-200 group relative
                    ${isActive ? 'bg-blue-50 text-blue-700' : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'}
                  `}
                >
                  {isActive && <div className="absolute left-0 top-1/2 -translate-y-1/2 h-5 w-1 bg-blue-600 rounded-r-full" />}
                  <Icon className={`h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:scale-110 ${isActive ? 'text-blue-600' : 'text-slate-400'}`} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* WORKSPACE Section */}
        <div>
          <p className="text-[10px] font-bold text-slate-400 tracking-wider mb-2 pl-3 uppercase">Workspace</p>
          <nav className="space-y-1">
            {workspaceItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.label;
              return (
                <button
                  key={item.label}
                  onClick={() => { setActiveTab(item.label); onClose(); }}
                  className={`w-full flex items-center space-x-3 px-3 py-2 rounded-lg text-sm font-medium transition-all duration-200 group relative
                    ${isActive ? 'bg-blue-50 text-blue-700' : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'}
                  `}
                >
                  {isActive && <div className="absolute left-0 top-1/2 -translate-y-1/2 h-5 w-1 bg-blue-600 rounded-r-full" />}
                  <Icon className={`h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:scale-110 ${isActive ? 'text-blue-600' : 'text-slate-400'}`} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </div>

      {/* Bottom Section */}
      <div className="p-4 border-t border-slate-100 bg-white">
        <nav className="space-y-1 mb-4">
          {bottomItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.label;
            return (
              <button
                key={item.label}
                onClick={() => { setActiveTab(item.label); onClose(); }}
                className={`w-full flex items-center space-x-3 px-3 py-2 rounded-lg text-sm font-medium transition-all duration-200 group relative
                  ${isActive ? 'bg-blue-50 text-blue-700' : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'}
                `}
              >
                {isActive && <div className="absolute left-0 top-1/2 -translate-y-1/2 h-5 w-1 bg-blue-600 rounded-r-full" />}
                <Icon className={`h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:scale-110 ${isActive ? 'text-blue-600' : 'text-slate-400'}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* User Profile */}
        <div className="flex items-center space-x-3 pl-3 py-2">
          <div className="h-8 w-8 rounded-full bg-blue-100 border border-blue-200 flex items-center justify-center shrink-0">
            <span className="text-xs font-bold text-blue-700">A</span>
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-slate-800 truncate">Admin</p>
            <div className="flex items-center space-x-1">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500"></span>
              <p className="text-[10px] text-slate-500">Online</p>
            </div>
          </div>
        </div>
      </div>
    </aside>
    </>
  );
};

