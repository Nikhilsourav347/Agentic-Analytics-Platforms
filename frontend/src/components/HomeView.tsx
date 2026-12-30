import React, { useEffect, useState } from 'react';
import {
  ArrowUpRight, Bell, CalendarClock, Download, FileText, GitBranch,
  Layers3, MessageSquare, Pin, Sparkles, Trash2, X,
} from 'lucide-react';
import { DynamicChart } from '../charts/DynamicChart';
import { api } from '../services/api';
import { loadHubs, type Hub } from '../services/hubs';
import {
  deleteReportApi, getFlows, getNotifications, getReportDetail, getReports,
  getSchedules, getWidgets, unpinWidgetApi,
  type InsightFlow, type NotificationItem, type PinnedWidget, type ReportDetail,
  type ReportSummary, type ScheduleItem,
} from '../services/platform';
import { Conversation, conversations, message, User } from '../services/workspace';

interface HomeViewProps {
  user: User;
  onNavigate: (tab: string) => void;
  onOpenHub: (hubId: string) => void;
  onOpenChat: (chatId: string) => void;
}

export const HomeView: React.FC<HomeViewProps> = ({ user, onNavigate, onOpenHub, onOpenChat }) => {
  const [hubs, setHubs] = useState<Hub[]>([]);
  const [chats, setChats] = useState<Conversation[]>([]);
  const [widgets, setWidgets] = useState<PinnedWidget[]>([]);
  const [reports, setReports] = useState<ReportSummary[]>([]);
  const [schedules, setSchedules] = useState<ScheduleItem[]>([]);
  const [flows, setFlows] = useState<InsightFlow[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [localStatus, setLocalStatus] = useState<{ offlineMode: boolean; reachable: boolean; models: { model: string; available: boolean }[] }>();
  const [activeReport, setActiveReport] = useState<ReportDetail>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const loadAll = async () => {
    setLoading(true);
    setError('');
    try {
      const [h, c, w, r, s, f, n, ls] = await Promise.allSettled([
        loadHubs(),
        conversations(),
        getWidgets(),
        getReports(),
        getSchedules(),
        getFlows(),
        getNotifications(),
        api.get('/api/local-status').then((res) => res.data),
      ]);
      if (h.status === 'fulfilled') setHubs(h.value.hubs.filter((x) => !x.archived));
      if (c.status === 'fulfilled') setChats(c.value.slice(0, 6));
      if (w.status === 'fulfilled') setWidgets(w.value);
      if (r.status === 'fulfilled') setReports(r.value);
      if (s.status === 'fulfilled') setSchedules(s.value.schedules);
      if (f.status === 'fulfilled') setFlows(f.value.slice(0, 6));
      if (n.status === 'fulfilled') setNotifications(n.value.notifications.slice(0, 5));
      if (ls.status === 'fulfilled') setLocalStatus(ls.value);
    } catch (err) {
      setError(message(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void loadAll(); }, []);

  const upcoming = schedules
    .filter((s) => s.status === 'active' && s.nextRunAt)
    .sort((a, b) => new Date(a.nextRunAt!).getTime() - new Date(b.nextRunAt!).getTime())
    .slice(0, 5);

  const scheduledReports = reports.filter((r) => r.sourceType === 'schedule');
  const alerts = [
    ...(localStatus && !localStatus.reachable ? ['Local Ollama endpoint is unreachable. Start Ollama to run local AI models.'] : []),
    ...schedules.filter((s) => s.consecutiveFailures > 0).map((s) => `Schedule "${s.name}" failed ${s.consecutiveFailures} time(s).`),
  ];

  const openReport = async (id: string) => {
    try { setActiveReport(await getReportDetail(id)); }
    catch (err) { setError(message(err)); }
  };

  const removeReport = async (id: string) => {
    try {
      await deleteReportApi(id);
      setReports((prev) => prev.filter((r) => r.id !== id));
      if (activeReport?.id === id) setActiveReport(undefined);
    } catch (err) { setError(message(err)); }
  };

  const unpin = async (id: string) => {
    try {
      await unpinWidgetApi(id);
      setWidgets((prev) => prev.filter((w) => w.id !== id));
    } catch (err) { setError(message(err)); }
  };

  const pinnedKpis = widgets.flatMap((w) => (w.kpis ?? []).map((k) => ({ ...k, widgetTitle: w.title })));

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      {/* Welcome */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-6">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">Welcome back, {user.name.split(' ')[0]}</h2>
          <p className="mt-1 text-sm text-slate-600">
            {hubs.length
              ? `${hubs.length} authorized Hub${hubs.length === 1 ? '' : 's'} · ${reports.length} report${reports.length === 1 ? '' : 's'} · ${upcoming.length} upcoming schedule${upcoming.length === 1 ? '' : 's'}`
              : 'Connect a data source inside an Insight Hub or ask a question to begin.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => onNavigate('Ask Agent')} className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700">
            <Sparkles size={16} /> Ask Agent
          </button>
          <button type="button" onClick={() => onNavigate('Insight Hubs')} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium hover:border-blue-400">
            <Layers3 size={16} /> Insight Hubs
          </button>
        </div>
      </section>

      {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}

      {alerts.length > 0 && (
        <section className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <strong className="block font-semibold">Connection & Schedule Alerts</strong>
          <ul className="mt-1 list-disc pl-5">{alerts.map((a, i) => <li key={i}>{a}</li>)}</ul>
        </section>
      )}

      {/* Real Pinned KPIs (zero hardcoded sales numbers) */}
      {pinnedKpis.length > 0 && (
        <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {pinnedKpis.slice(0, 4).map((kpi, idx) => (
            <article key={idx} className="rounded-2xl border border-slate-200 bg-white p-4">
              <p className="truncate text-xs text-slate-500">{kpi.label}</p>
              <p className="mt-1 text-2xl font-semibold tracking-tight">{kpi.value}</p>
              <p className="mt-1 truncate text-[11px] text-slate-400">{kpi.widgetTitle}</p>
            </article>
          ))}
        </section>
      )}

      {/* Pinned Analytical Results */}
      {widgets.length > 0 && (
        <section className="space-y-3">
          <h3 className="flex items-center gap-2 text-base font-semibold"><Pin size={16} className="text-blue-600" /> Pinned analytical results</h3>
          <div className="grid gap-4 lg:grid-cols-2">
            {widgets.map((w) => (
              <article key={w.id} className="rounded-2xl border border-slate-200 bg-white p-5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h4 className="font-semibold">{w.title}</h4>
                    {w.datasetTitle && <p className="text-xs text-slate-500">{w.datasetTitle}</p>}
                  </div>
                  <button type="button" aria-label={`Unpin ${w.title}`} onClick={() => void unpin(w.id)} className="text-slate-400 hover:text-rose-600">
                    <Trash2 size={15} />
                  </button>
                </div>
                {w.summary && <p className="mt-2 text-sm text-slate-600">{w.summary}</p>}
                {w.rows && w.rows.length > 0 && w.visualization && !['kpi', 'table'].includes(w.visualization.type) && (
                  <div className="mt-3">
                    <DynamicChart visualization={w.visualization} data={{ rows: w.rows, columns: Object.keys(w.rows[0] ?? {}) }} hideBackground />
                  </div>
                )}
              </article>
            ))}
          </div>
        </section>
      )}

      {/* Report Modal/Drawer */}
      {activeReport && (
        <section className="rounded-2xl border border-blue-200 bg-white p-6 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h3 className="text-xl font-semibold">{activeReport.title}</h3>
              <p className="text-xs text-slate-500">{activeReport.sourceType} · {new Date(activeReport.createdAt).toLocaleString()}{activeReport.periodLabel ? ` · ${activeReport.periodLabel}` : ''}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {(['markdown', 'csv', 'json'] as const).map((fmt) => (
                <a key={fmt} href={`/api/reports/${activeReport.id}/download?format=${fmt}`}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium hover:border-blue-400">
                  <Download size={13} /> {fmt.toUpperCase()}
                </a>
              ))}
              <button type="button" aria-label="Close report" onClick={() => setActiveReport(undefined)} className="rounded-lg border border-slate-200 p-1.5 hover:bg-slate-50"><X size={16} /></button>
            </div>
          </div>
          <div className="mt-4 space-y-4">
            {activeReport.sections.map((section, idx) => (
              <div key={idx} className="rounded-xl border border-slate-100 bg-slate-50 p-4">
                <h4 className="font-semibold">{section.title}</h4>
                <p className="mt-1 text-sm text-slate-700">{section.summary}</p>
                {section.kpis?.length ? (
                  <dl className="mt-3 grid gap-2 sm:grid-cols-3">
                    {section.kpis.map((k) => (
                      <div key={k.label} className="rounded-lg bg-white p-2.5"><dt className="text-xs text-slate-500">{k.label}</dt><dd className="font-semibold">{k.value}</dd></div>
                    ))}
                  </dl>
                ) : null}
                {section.sources?.length ? <p className="mt-2 text-xs text-slate-500">Sources: {section.sources.join(', ')}</p> : null}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Main grid */}
      <div className="grid gap-5 lg:grid-cols-2">
        {/* Authorized Insight Hubs */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="flex items-center gap-2 font-semibold"><Layers3 size={17} className="text-blue-600" /> Authorized Insight Hubs</h3>
            <button type="button" onClick={() => onNavigate('Insight Hubs')} className="text-xs font-medium text-blue-600 hover:underline">View all</button>
          </div>
          {loading ? <div className="h-24 animate-pulse rounded-xl bg-slate-100" /> : hubs.length ? (
            <div className="grid gap-2 sm:grid-cols-2">
              {hubs.slice(0, 6).map((h) => (
                <button key={h.id} type="button" onClick={() => onOpenHub(h.id)}
                  className="flex items-center justify-between rounded-xl border border-slate-200 p-3 text-left transition hover:border-blue-400">
                  <div className="min-w-0"><strong className="block truncate text-sm">{h.name}</strong><span className="text-xs text-slate-500">{h.sources.length} source{h.sources.length === 1 ? '' : 's'}</span></div>
                  <ArrowUpRight size={15} className="shrink-0 text-slate-400" />
                </button>
              ))}
            </div>
          ) : <p className="text-sm text-slate-500">No authorized Insight Hubs yet. Create or request access to a Hub.</p>}
        </section>

        {/* Recent & Scheduled Reports */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="flex items-center gap-2 font-semibold"><FileText size={17} className="text-blue-600" /> Recent & Scheduled Reports</h3>
            <span className="text-xs text-slate-500">{scheduledReports.length} scheduled</span>
          </div>
          {reports.length ? (
            <ul className="divide-y divide-slate-100 text-sm">
              {reports.slice(0, 6).map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-2 py-2.5">
                  <button type="button" onClick={() => void openReport(r.id)} className="min-w-0 flex-1 text-left">
                    <strong className="block truncate font-medium text-blue-700 hover:underline">{r.title}</strong>
                    <span className="text-xs text-slate-500">{r.sourceType} · {new Date(r.createdAt).toLocaleDateString()}</span>
                  </button>
                  <a href={`/api/reports/${r.id}/download?format=${r.format}`} aria-label={`Download ${r.title}`} className="text-slate-400 hover:text-blue-600"><Download size={15} /></a>
                  {r.canDelete && <button type="button" aria-label={`Delete ${r.title}`} onClick={() => void removeReport(r.id)} className="text-slate-400 hover:text-rose-600"><Trash2 size={15} /></button>}
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-slate-500">Generated Flow and Scheduled reports will automatically appear here.</p>}
        </section>

        {/* Recent Questions */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="flex items-center gap-2 font-semibold"><MessageSquare size={17} className="text-blue-600" /> Recent Conversations</h3>
            <button type="button" onClick={() => onNavigate('Ask Agent')} className="text-xs font-medium text-blue-600 hover:underline">Ask new</button>
          </div>
          {chats.length ? (
            <ul className="divide-y divide-slate-100 text-sm">
              {chats.map((c) => (
                <li key={c.id} className="py-2">
                  <button type="button" onClick={() => onOpenChat(c.id)} className="flex w-full items-center justify-between gap-2 text-left hover:text-blue-700">
                    <span className="truncate font-medium">{c.title}</span>
                    <span className="shrink-0 text-xs text-slate-400">{new Date(c.updatedAt).toLocaleDateString()}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-slate-500">Your Ask Agent conversations will appear here.</p>}
        </section>

        {/* Upcoming Schedules & Saved Flows */}
        <section className="space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="flex items-center gap-2 font-semibold"><CalendarClock size={17} className="text-blue-600" /> Upcoming Schedules</h3>
              <button type="button" onClick={() => onNavigate('Schedules')} className="text-xs font-medium text-blue-600 hover:underline">Manage</button>
            </div>
            {upcoming.length ? (
              <ul className="space-y-2 text-sm">
                {upcoming.map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium">{s.name}</span>
                    <span className="shrink-0 text-xs text-slate-500">{s.nextRunAt ? new Date(s.nextRunAt).toLocaleString() : '—'}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-slate-500">No active schedules yet.</p>}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="flex items-center gap-2 font-semibold"><GitBranch size={17} className="text-blue-600" /> Saved Flows</h3>
              <button type="button" onClick={() => onNavigate('Flows')} className="text-xs font-medium text-blue-600 hover:underline">Open Flows</button>
            </div>
            {flows.length ? (
              <ul className="space-y-1.5 text-sm">
                {flows.map((f) => (
                  <li key={f.id} className="flex items-center justify-between gap-2">
                    <span className="truncate">{f.name}</span>
                    <span className="text-xs text-slate-400">v{f.version}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-slate-500">Save reusable analytical workflows in Flows.</p>}
          </div>
        </section>
      </div>

      {/* Notifications summary */}
      {notifications.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <h3 className="mb-2 flex items-center gap-2 font-semibold"><Bell size={16} className="text-blue-600" /> Recent notifications</h3>
          <ul className="divide-y divide-slate-100 text-sm">
            {notifications.map((n) => (
              <li key={n.id} className="flex items-center justify-between gap-2 py-2">
                <div><strong className="font-medium">{n.title}</strong> <span className="text-slate-500">— {n.body}</span></div>
                <span className="shrink-0 text-xs text-slate-400">{new Date(n.createdAt).toLocaleDateString()}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
};
