import React from 'react';
import { LogOut, Menu, Moon, Sun } from 'lucide-react';

import { roleName, User } from '../services/workspace';

interface HeaderProps {
  user: User;
  onLogout: () => void;
  title: string;
  subtitle: string;
  theme: 'light' | 'dark';
  onThemeToggle: () => void;
  onMenuClick: () => void;
}

export const Header: React.FC<HeaderProps> = ({ title, subtitle, theme, onThemeToggle, onMenuClick, user, onLogout }) => (
  <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur-lg">
    <div className="mx-auto flex max-w-[1600px] items-center gap-3 px-4 py-4 md:px-8">
      <button aria-label="Open navigation" onClick={onMenuClick} className="grid size-10 place-items-center rounded-lg border border-slate-200 md:hidden">
        <Menu size={19} />
      </button>
      <div className="min-w-0 flex-1">
        <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
        <p className="text-xs text-slate-500">{subtitle}</p>
      </div>
      <button aria-label={theme === 'dark' ? 'Use light theme' : 'Use dark theme'} onClick={onThemeToggle}
        className="grid size-10 shrink-0 place-items-center rounded-lg border border-slate-200 transition hover:border-blue-400 hover:text-blue-600">
        {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
      </button>
      <details className="relative">
        <summary aria-label="Profile menu" className="flex cursor-pointer list-none items-center gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5">
          <span className="grid size-7 place-items-center rounded-lg bg-blue-50 text-xs font-semibold text-blue-700">{user.name.slice(0, 1).toUpperCase()}</span>
          <span className="hidden text-left text-xs sm:block"><strong className="block max-w-28 truncate">{user.name}</strong><span className="text-slate-500">{roleName[user.role]}</span></span>
        </summary>
        <div className="absolute right-0 z-40 mt-2 min-w-44 rounded-xl border border-slate-200 bg-white p-2 shadow-lg">
          <p className="px-2 py-1 text-xs text-slate-500">{roleName[user.role]}</p>
          <button onClick={onLogout} className="flex w-full items-center gap-2 rounded-lg p-2 text-sm hover:bg-slate-50"><LogOut size={15} /> Sign out</button>
        </div>
      </details>
    </div>
  </header>
);
