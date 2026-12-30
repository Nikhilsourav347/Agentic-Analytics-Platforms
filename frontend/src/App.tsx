import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Header } from './components/Header';
import { Sidebar } from './components/Sidebar';
import { api, DatasetSummary, EditedRun, ExecutionMode, executeAnalyticsQuery, fetchActiveDataset } from './services/api';
import { DataView } from './components/DataView';
import { AccuracyView } from './components/AccuracyView';
import { newRunId } from './services/trace';
import { useRunTrace } from './hooks/useRunTrace';
import { SettingsView } from './components/SettingsView';
import { HelpGuideView } from './components/HelpGuideView';
import { AskAIView } from './components/AskAIView';
import { Turn } from './components/AnswerTurn';
import { DashboardItem, DashboardView, toDashboardItem } from './components/DashboardView';
import { ConversationHistory } from './components/ConversationHistory';
import { LoginView } from './components/LoginView';
import { UserManagement } from './components/UserManagement';
import { InsightHubs } from './components/InsightHubs';
import { HubAsk } from './components/HubAsk';
import { ConnectedApps } from './components/ConnectedApps';
import { WorkspaceArchitecture } from './components/WorkspaceArchitecture';
import { Conversation, conversations, deleteChat, logout, message, newChat, openChat, renameChat, User, whoAmI } from './services/workspace';

const DASHBOARD_MAX = 12;
type Theme = 'light' | 'dark';

function Workspace({ user, signOut, theme, toggleTheme }: { user: User; signOut: () => void; theme: Theme; toggleTheme: () => void }) {
  const [mode, setMode] = useState<ExecutionMode>();
  const [activeTab, setActiveTab] = useState(() => new URLSearchParams(location.search).get('view') === 'integrations' ? 'Integrations' : 'Home');
  const [hubId, setHubId] = useState<string>();
  const [hubQuestion, setHubQuestion] = useState<string>();
  const [hubMode, setHubMode] = useState(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [compact, setCompact] = useState(false);
  const [loading, setLoading] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [chat, setChat] = useState<Conversation>();
  const [history, setHistory] = useState<Conversation[]>([]);
  const [dataset, setDataset] = useState<DatasetSummary | null>(null);
  const [dashboard, setDashboard] = useState<DashboardItem[]>([]);
  const [error, setError] = useState('');
  const trace = useRunTrace();

  const refreshHistory = async () => setHistory(await conversations());
  useEffect(() => {
    void fetchActiveDataset().then(setDataset).catch((err) => setError(message(err)));
    void refreshHistory().catch((err) => setError(message(err)));
    void api.get('/api/conversations/dashboard').then(({ data }) => {
      setDashboard(data.results.flatMap((row: any) => {
        const card = toDashboardItem(row.response, row.datasetTitle);
        return card ? [{ ...card, at: row.at, datasetId: row.datasetId }] : [];
      }));
    }).catch((err) => setError(message(err)));
  }, []);

  function addToDashboard(result: any) {
    const item = toDashboardItem(result, dataset?.title);
    if (!item) return;
    item.datasetId = dataset?.id;
    setDashboard((previous) => [item, ...previous.filter((other) => other.dataset !== item.dataset ||
      other.question.trim().toLowerCase() !== item.question.trim().toLowerCase())].slice(0, DASHBOARD_MAX));
  }

  const startNew = () => { setChat(undefined); setTurns([]); setHubMode(false); setActiveTab('Ask Agent'); setError(''); };
  const openPrevious = async (id: string) => {
    setError('');
    try {
      const opened = await openChat(id);
      const next = await fetchActiveDataset();
      if (!next || next.id !== opened.datasetId) throw new Error('This dataset is no longer available.');
      setChat(opened);
      setDataset(next);
      setTurns(opened.turns ?? []);
    } catch (err) { setError(message(err)); }
  };
  const modifyHistory = async (operation: () => Promise<unknown>) => {
    try { await operation(); await refreshHistory(); } catch (err) { setError(message(err)); }
  };

  const updateTurn = (id: string, patch: Partial<Turn>) =>
    setTurns((previous) => previous.map((turn) => (turn.id === id ? { ...turn, ...patch } : turn)));

  async function handleSearch(question: string, edited?: EditedRun) {
    if (loading) return;
    if (!dataset) { setError('Select an available dataset before asking a question.'); setActiveTab('Data'); return; }
    setError('');
    setHubMode(false);
    setActiveTab('Ask Agent');
    setLoading(true);
    const runId = newRunId();
    setTurns((previous) => [...previous, { id: runId, question, at: Date.now(), status: 'running' as const, edited: !!edited }].slice(-30));
    try {
      const activeChat = chat ?? await newChat(dataset.id, question.slice(0, 100));
      if (!chat) setChat(activeChat);
      trace.start(runId, dataset.id);
      const result = await executeAnalyticsQuery(question, activeChat.id, runId, edited, mode, dataset.id);
      trace.finish(runId, result.trace);
      if (result.success === false) updateTurn(runId, { status: 'error', response: result, error: result.error });
      else {
        updateTurn(runId, { status: 'done', response: result });
        addToDashboard(result);
      }
      await refreshHistory();
    } catch (err) {
      trace.finish(runId);
      updateTurn(runId, { status: 'error', error: message(err) });
    } finally { setLoading(false); }
  }

  function navigate(tab: string) {
    setError('');
    setActiveTab(tab);
    window.scrollTo(0, 0);
  }

  const pages: Record<string, string> = {
    'Ask Agent': hubMode ? 'Hub-scoped intelligence' : dataset ? `Analytics for ${dataset.title}` : 'Choose a dataset to start asking questions',
    Dashboard: 'Your analytics results and recent changes',
    Data: 'Database connection, files, and dataset access',
    Accuracy: 'Measurements from the local evaluation suite',
    'User Management': 'Local accounts, teams, and dataset assignments',
    Settings: 'Local model and database configuration',
    'Help & Support': 'Supported questions and setup',
  };

  function openHubAsk(id: string, question?: string) {
    setHubId(id);
    setHubQuestion(question);
    setHubMode(true);
    navigate('Ask Agent');
  }

  function content() {
    switch (activeTab) {
      case 'Home': return <InsightHubs home openAsk={openHubAsk} openHubs={(id) => { setHubId(id); navigate('Insight Hubs'); }} />;
      case 'Insight Hubs': return <InsightHubs initialId={hubId} openAsk={openHubAsk} />;
      case 'Integrations': return <ConnectedApps />;
      case 'Architecture': return <WorkspaceArchitecture />;
      case 'Settings': return user.role === 'ADMIN' ? <SettingsView /> : null;
      case 'User Management': return user.role === 'ADMIN' ? <UserManagement /> : null;
      case 'Accuracy': return <AccuracyView />;
      case 'Data': return <DataView user={user} analysisBusy={loading} onActiveChanged={(next) => {
        setDataset(next);
        setChat(undefined);
        setTurns([]);
      }} />;
      case 'Dashboard': return <DashboardView items={dashboard.filter((item) => item.datasetId === dataset?.id)} onRemove={(id) => setDashboard((prev) => prev.filter((item) => item.id !== id))}
        onClear={() => setDashboard([])} onAsk={handleSearch} onGoToAsk={() => navigate('Ask Agent')} />;
      case 'Help & Support': return <HelpGuideView setActiveTab={navigate} onAskQuestion={handleSearch} />;
      default: return <div className="mx-auto max-w-[1320px]">
        <div className="mb-4 flex flex-wrap gap-2" aria-label="Ask Agent scope">
          <button className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm aria-pressed:border-blue-600 aria-pressed:text-blue-700" aria-pressed={!hubMode} onClick={() => setHubMode(false)}>Dataset analytics</button>
          <button className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm aria-pressed:border-blue-600 aria-pressed:text-blue-700" aria-pressed={hubMode} disabled={loading} onClick={() => { setHubId(undefined); setHubQuestion(undefined); setHubMode(true); }}>Insight Hubs</button>
        </div>
        {hubMode ? <HubAsk key={hubId ?? 'all'} initialId={hubId} initialQuestion={hubQuestion} /> : <div className="xl:flex xl:items-start xl:gap-5">
        <ConversationHistory items={history} current={chat?.id} busy={loading} onNew={startNew} onOpen={openPrevious}
          onRename={(id, title) => void modifyHistory(() => renameChat(id, title))}
          onDelete={(id) => void modifyHistory(async () => { await deleteChat(id); if (chat?.id === id) startNew(); })} />
        <div className="min-w-0 flex-1">
          <AskAIView turns={turns} loading={loading} onSearch={handleSearch} onRunEdited={handleSearch}
            trace={trace} onNewConversation={startNew} onOpenDashboard={() => navigate('Dashboard')}
            dataset={dataset} onOpenData={() => navigate('Data')} mode={mode} onModeChange={setMode} />
        </div>
        </div>}
      </div>;
    }
  }

  return <div className="min-h-screen overflow-x-clip bg-slate-50 text-slate-800">
    <Sidebar activeTab={activeTab} setActiveTab={navigate} isOpen={isSidebarOpen} onClose={() => setIsSidebarOpen(false)}
      compact={compact} onCompact={() => setCompact(!compact)} role={user.role} />
    <div className={`min-w-0 transition-[margin] duration-200 ${compact ? 'md:ml-[76px]' : 'md:ml-60'}`}>
      <Header title={activeTab} subtitle={pages[activeTab]} user={user} onLogout={async () => {
        try { await logout(); signOut(); } catch (err) { setError(message(err)); }
      }} theme={theme} onThemeToggle={toggleTheme} onMenuClick={() => setIsSidebarOpen(true)} />
      <main key={activeTab} className="motion-safe:animate-fade-in mx-auto w-full max-w-[1600px] px-4 py-6 sm:px-6 lg:px-8">
        {error && <p role="alert" className="mb-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
        {content()}
      </main>
    </div>
  </div>;
}

export const App: React.FC = () => {
  const [theme, setTheme] = useState<Theme>(() => {
    const current = localStorage.getItem('insightai.theme');
    return current === 'dark' || current === 'light' ? current : matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });
  const [user, setUser] = useState<User | null | undefined>();
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('insightai.theme', theme);
  }, [theme]);
  useEffect(() => {
    void whoAmI().then(setUser).catch(() => setUser(null));
    const id = api.interceptors.response.use(undefined, (error) => {
      if (error?.response?.status === 401 && !error.config?.url?.includes('/auth/')) setUser(null);
      return Promise.reject(error);
    });
    return () => api.interceptors.response.eject(id);
  }, []);
  const toggleTheme = () => setTheme((value) => value === 'light' ? 'dark' : 'light');
  if (user === undefined) return <main className="grid min-h-screen place-content-center bg-slate-50 text-blue-600" role="status" aria-label="Checking local session"><Loader2 className="animate-spin" /></main>;
  if (!user) return <LoginView onLogin={setUser} dark={theme === 'dark'} onTheme={toggleTheme} />;
  return <Workspace key={user._id} user={user} signOut={() => setUser(null)} theme={theme} toggleTheme={toggleTheme} />;
};

export default App;
