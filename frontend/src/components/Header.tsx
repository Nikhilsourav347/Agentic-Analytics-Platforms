import React, { useEffect, useRef, useState } from 'react';
import { Bell, CheckCheck, KeyRound, LogOut, Menu, Moon, Plug, Sun, Trash2, User as UserIcon, Users } from 'lucide-react';
import { getNotifications, markAllRead, markNotificationRead, NotificationItem, removeNotification } from '../services/platform';
import { roleName, User } from '../services/workspace';

interface HeaderProps {
  user: User;
  onLogout: () => void;
  title: string;
  subtitle: string;
  theme: 'light' | 'dark';
  onThemeToggle: () => void;
  onMenuClick: () => void;
  onNavigate: (tab: string) => void;
}

export const Header: React.FC<HeaderProps> = ({
  title, subtitle, theme, onThemeToggle, onMenuClick, user, onLogout, onNavigate,
}) => {
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unread, setUnread] = useState(0);
  const notifRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);

  const loadNotifs = () => {
    void getNotifications()
      .then((d) => { setNotifications(d.notifications); setUnread(d.unread); })
      .catch(() => undefined);
  };

  useEffect(() => {
    loadNotifs();
    const id = setInterval(loadNotifs, 45_000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const close = (event: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(event.target as Node)) setNotifOpen(false);
      if (profileRef.current && !profileRef.current.contains(event.target as Node)) setProfileOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const avatarInitial = (user.name || user.username || '?').slice(0, 1).toUpperCase();
  const avatarUrl = (user as User & { avatarUrl?: string }).avatarUrl;

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur-lg">
      <div className="mx-auto flex max-w-[1600px] items-center gap-3 px-4 py-3.5 md:px-8">
        <button type="button" aria-label="Open navigation" onClick={onMenuClick} className="grid size-10 place-items-center rounded-lg border border-slate-200 md:hidden">
          <Menu size={19} />
        </button>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-lg font-semibold tracking-tight">{title}</h2>
          <p className="truncate text-xs text-slate-500">{subtitle}</p>
        </div>

        {/* Notifications */}
        <div ref={notifRef} className="relative">
          <button
            type="button"
            aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}
            onClick={() => { setNotifOpen((v) => !v); setProfileOpen(false); if (!notifOpen) loadNotifs(); }}
            className="relative grid size-10 place-items-center rounded-lg border border-slate-200 transition hover:border-blue-400 hover:text-blue-600"
          >
            <Bell size={18} />
            {unread > 0 && (
              <span className="absolute -right-1 -top-1 grid min-w-5 place-items-center rounded-full bg-rose-600 px-1 text-[10px] font-semibold text-white">
                {unread > 99 ? '99+' : unread}
              </span>
            )}
          </button>
          {notifOpen && (
            <div className="absolute right-0 z-50 mt-2 w-80 max-w-[90vw] rounded-2xl border border-slate-200 bg-white p-3 shadow-xl">
              <div className="mb-2 flex items-center justify-between px-1">
                <strong className="text-sm">Notifications</strong>
                {unread > 0 && (
                  <button
                    type="button"
                    onClick={() => void markAllRead().then(loadNotifs)}
                    className="inline-flex items-center gap-1 text-xs text-blue-600 hover:underline"
                  >
                    <CheckCheck size={13} /> Mark all read
                  </button>
                )}
              </div>
              <div className="max-h-72 space-y-1.5 overflow-y-auto">
                {notifications.length === 0 ? (
                  <p className="px-2 py-6 text-center text-xs text-slate-500">You are all caught up.</p>
                ) : notifications.map((n) => (
                  <div key={n.id} className={`rounded-xl border p-2.5 text-xs ${n.read ? 'border-slate-100 bg-white' : 'border-blue-100 bg-blue-50/50'}`}>
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (!n.read) void markNotificationRead(n.id).then(loadNotifs);
                          if (n.link) { onNavigate(n.link); setNotifOpen(false); }
                        }}
                        className="text-left"
                      >
                        <strong className="block font-semibold text-slate-800">{n.title}</strong>
                        <span className="text-slate-600">{n.body}</span>
                      </button>
                      <button type="button" aria-label="Dismiss notification" onClick={() => void removeNotification(n.id).then(loadNotifs)} className="text-slate-400 hover:text-rose-600">
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          aria-label={theme === 'dark' ? 'Use light theme' : 'Use dark theme'}
          onClick={onThemeToggle}
          className="grid size-10 shrink-0 place-items-center rounded-lg border border-slate-200 transition hover:border-blue-400 hover:text-blue-600"
        >
          {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
        </button>

        {/* Profile menu */}
        <div ref={profileRef} className="relative">
          <button
            type="button"
            aria-label="Profile menu"
            aria-expanded={profileOpen}
            onClick={() => { setProfileOpen((v) => !v); setNotifOpen(false); }}
            className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-2 py-1.5 hover:border-blue-400"
          >
            {avatarUrl ? (
              <img src={avatarUrl} alt="" className="size-7 rounded-lg object-cover" />
            ) : (
              <span className="grid size-7 place-items-center rounded-lg bg-blue-600 text-xs font-semibold text-white">{avatarInitial}</span>
            )}
            <span className="hidden text-left text-xs sm:block">
              <strong className="block max-w-28 truncate">{user.name}</strong>
              <span className="text-slate-500">{roleName[user.role]}</span>
            </span>
          </button>
          {profileOpen && (
            <div className="absolute right-0 z-50 mt-2 w-56 rounded-2xl border border-slate-200 bg-white p-2 shadow-xl">
              <div className="mb-1 border-b border-slate-100 px-2.5 py-2">
                <p className="truncate text-sm font-semibold">{user.name}</p>
                <p className="truncate text-xs text-slate-500">{user.username} · {roleName[user.role]}</p>
              </div>
              <button type="button" onClick={() => { onNavigate('My Profile'); setProfileOpen(false); }} className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm hover:bg-slate-50">
                <UserIcon size={15} /> My Profile
              </button>
              <button type="button" onClick={() => { onNavigate('My Team'); setProfileOpen(false); }} className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm hover:bg-slate-50">
                <Users size={15} /> My Team
              </button>
              <button type="button" onClick={() => { onNavigate('Integrations'); setProfileOpen(false); }} className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm hover:bg-slate-50">
                <Plug size={15} /> Connected Accounts
              </button>
              <button type="button" onClick={() => { onNavigate('Security & Password'); setProfileOpen(false); }} className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm hover:bg-slate-50">
                <KeyRound size={15} /> Security and Password
              </button>
              <button type="button" onClick={() => { onThemeToggle(); setProfileOpen(false); }} className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm hover:bg-slate-50">
                {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />} Appearance ({theme === 'dark' ? 'Light' : 'Dark'})
              </button>
              <div className="my-1 border-t border-slate-100" />
              <button type="button" onClick={onLogout} className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-rose-700 hover:bg-rose-50">
                <LogOut size={15} /> Sign Out
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
