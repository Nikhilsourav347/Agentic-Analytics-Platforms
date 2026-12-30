import React, { useState } from 'react';
import { HelpCircle, Info, Monitor, Moon, Save, Shield, Sun, Trash2 } from 'lucide-react';
import { api } from '../services/api';
import { message, Role } from '../services/workspace';
import { AdminOperations } from './AdminOperations';
import { WorkspaceArchitecture } from './WorkspaceArchitecture';
import { HelpGuideView } from './HelpGuideView';

interface SettingsViewProps {
  role: Role;
  theme: 'light' | 'dark';
  onThemeChange: (theme: 'light' | 'dark' | 'system') => void;
  onNavigate?: (tab: string) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({ role, theme, onThemeChange, onNavigate }) => {
  const [tab, setTab] = useState<'general' | 'privacy' | 'system' | 'about' | 'help'>('general');
  const [currency, setCurrency] = useState('USD');
  const [locale, setLocale] = useState(navigator.language || 'en-US');
  const [timezone, setTimezone] = useState(Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const savePrefs = async () => {
    setError(''); setNotice('');
    try {
      await api.patch('/api/profile', { preferences: { currency, locale, timezone, notificationsEnabled } });
      setNotice('Preferences saved.');
    } catch (e) { setError(message(e)); }
  };

  const clearCache = async () => {
    setError(''); setNotice('');
    try {
      await api.post('/api/profile/clear-cache');
      localStorage.removeItem('insightai.lastQuery');
      setNotice('Local browser cache cleared.');
    } catch (e) { setError(message(e)); }
  };

  const tabs: { id: typeof tab; label: string }[] = [
    { id: 'general', label: 'General & Appearance' },
    { id: 'privacy', label: 'Privacy & Storage' },
    ...(role === 'ADMIN' ? [{ id: 'system' as const, label: 'System (Admin)' }] : []),
    { id: 'about', label: 'About InsightAI' },
    { id: 'help', label: 'Help & Troubleshooting' },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {tabs.map((item) => (
          <button
            type="button"
            key={item.id}
            onClick={() => setTab(item.id)}
            className={`rounded-xl px-3.5 py-2 text-sm font-medium transition ${
              tab === item.id ? 'bg-blue-600 text-white' : 'bg-white text-slate-600 hover:bg-slate-100'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      {notice && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</p>}

      {tab === 'general' && (
        <div className="grid gap-5 lg:grid-cols-2">
          <section className="workspace-panel space-y-4">
            <h3 className="text-base font-semibold">Appearance</h3>
            <div className="grid grid-cols-3 gap-2">
              {([
                { value: 'light', label: 'Light', icon: Sun },
                { value: 'dark', label: 'Dark', icon: Moon },
                { value: 'system', label: 'System', icon: Monitor },
              ] as const).map(({ value, label, icon: Icon }) => (
                <button
                  type="button"
                  key={value}
                  onClick={() => onThemeChange(value)}
                  className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-3 text-sm font-medium ${
                    theme === value ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-slate-200 bg-white hover:border-blue-300'
                  }`}
                >
                  <Icon size={16} /> {label}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={notificationsEnabled} onChange={(e) => setNotificationsEnabled(e.target.checked)} />
              Enable in-app schedule and report notifications
            </label>
          </section>

          <section className="workspace-panel space-y-4">
            <h3 className="text-base font-semibold">Language, Region & Currency</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm font-medium">Currency
                <select className="workspace-input mt-1" value={currency} onChange={(e) => setCurrency(e.target.value)}>
                  <option value="USD">USD ($)</option>
                  <option value="EUR">EUR (€)</option>
                  <option value="GBP">GBP (£)</option>
                  <option value="INR">INR (₹)</option>
                </select>
              </label>
              <label className="text-sm font-medium">Locale
                <input className="workspace-input mt-1" value={locale} onChange={(e) => setLocale(e.target.value)} />
              </label>
            </div>
            <label className="block text-sm font-medium">Time zone (used for Flows & Schedules)
              <input className="workspace-input mt-1" value={timezone} onChange={(e) => setTimezone(e.target.value)} />
            </label>
            <button type="button" onClick={savePrefs} className="workspace-button"><Save size={16} /> Save preferences</button>
          </section>
        </div>
      )}

      {tab === 'privacy' && (
        <section className="workspace-panel max-w-2xl space-y-4">
          <h3 className="flex items-center gap-2 text-base font-semibold"><Shield size={18} className="text-blue-600" /> Privacy & Local Storage</h3>
          <p className="text-sm text-slate-600">All AI inference executes locally on Ollama (<code>127.0.0.1:11434</code>). Private mailboxes, personal conversations, and chat attachments remain isolated per owner by default — including from administrators.</p>
          <button type="button" onClick={clearCache} className="inline-flex items-center gap-2 rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium hover:border-rose-400 hover:text-rose-700">
            <Trash2 size={15} /> Clear local client cache
          </button>
        </section>
      )}

      {tab === 'system' && role === 'ADMIN' && <AdminOperations />}

      {tab === 'about' && (
        <div className="space-y-5">
          <section className="workspace-panel space-y-2">
            <h3 className="flex items-center gap-2 text-lg font-semibold"><Info size={19} className="text-blue-600" /> About InsightAI 2.0</h3>
            <p className="text-sm text-slate-600">
              Local-first Agentic Enterprise Intelligence Platform powered by three custom 1.5B quantized models (<code>insightai-orchestrator:1.5b</code>, <code>insightai-query:1.5b</code>, <code>insightai-insights:1.5b</code>), MongoDB, MCP tool isolation, Query Guardian, Evidence Engine, Insight Hubs, Flows, and persistent Scheduling.
            </p>
          </section>
          <WorkspaceArchitecture />
        </div>
      )}

      {tab === 'help' && (
        <div className="space-y-3">
          <p className="flex items-center gap-2 text-sm text-slate-600"><HelpCircle size={16} /> Local setup, troubleshooting, and usage documentation.</p>
          <HelpGuideView setActiveTab={onNavigate ?? (() => undefined)} />
        </div>
      )}
    </div>
  );
};
