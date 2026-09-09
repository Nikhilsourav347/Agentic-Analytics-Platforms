import React from 'react';
import { Calendar, Sun, Bell } from 'lucide-react';

interface HeaderProps {
  title: string;
  subtitle: string;
  onMenuClick?: () => void;
}

export const Header: React.FC<HeaderProps> = ({ title, subtitle, onMenuClick }) => {
  return (
    <header className="bg-white/80 backdrop-blur-xl border-b border-slate-200 px-8 py-5 z-40 sticky top-0">
      <div className="max-w-7xl mx-auto flex flex-col md:flex-row md:items-center justify-between gap-4">
        {/* Page Context */}
        <div className="flex items-center space-x-3">
          {onMenuClick && (
            <button onClick={onMenuClick} className="md:hidden p-2 -ml-2 text-slate-600 hover:bg-slate-100 rounded-lg">
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" /></svg>
            </button>
          )}
          <div>
            <h2 className="text-xl font-bold text-slate-800 tracking-tight">{title}</h2>
            <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>
          </div>
        </div>

        {/* Right Actions */}
        <div className="flex items-center space-x-4">
          {/* Date Picker Pill */}
          <div className="flex items-center space-x-2 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 text-xs font-medium shadow-sm">
            <Calendar className="h-3.5 w-3.5 text-slate-400" />
            <span>Jan 2026 - Dec 2026</span>
          </div>

          <div className="h-4 w-px bg-slate-200"></div>

          <button className="text-slate-400 hover:text-slate-600 transition">
            <Sun className="h-4 w-4" />
          </button>
          
          <button className="text-slate-400 hover:text-slate-600 transition relative">
            <Bell className="h-4 w-4" />
            <span className="absolute -top-0.5 -right-0.5 h-1.5 w-1.5 rounded-full bg-blue-500"></span>
          </button>

          {/* User Badge */}
          <div className="flex items-center space-x-2 pl-2">
            <div className="h-7 w-7 rounded-full bg-blue-100 flex items-center justify-center text-xs font-bold text-blue-700 border border-blue-200">
              A
            </div>
            <span className="text-sm font-semibold text-slate-700">Admin</span>
          </div>
        </div>
      </div>
    </header>
  );
};

