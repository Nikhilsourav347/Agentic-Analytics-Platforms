import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Header } from './components/Header';
import { Sidebar } from './components/Sidebar';
import { api } from './services/api';
import { HomeView } from './components/HomeView';
import { AskAgentView } from './components/AskAgentView';
import { InsightHubs } from './components/InsightHubs';
import { ConnectedApps } from './components/ConnectedApps';
import { FlowsView } from './components/FlowsView';
import { ResearchView } from './components/ResearchView';
import { SchedulesView } from './components/SchedulesView';
import { ModelsView } from './components/ModelsView';
import { AdminView } from './components/AdminView';
import { SettingsView } from './components/SettingsView';
import { ProfileView } from './components/ProfileView';
import { LoginView } from './components/LoginView';
import { logout, message, User, whoAmI } from './services/workspace';

type Theme = 'light' | 'dark';

const subtitles: Record<string, string> = {
  Home: 'Personalized business intelligence, pinned insights, reports, and schedules.',
  'Ask Agent': 'Query authorized Insight Hubs with local AI models and source citations.',
  'Insight Hubs': 'Independent business knowledge workspaces and live data connections.',
  Integrations: 'Read-only OAuth connections for Gmail, Google Drive, Outlook, OneDrive, and Calendar.',
  Flows: 'Reusable declarative analytical workflows with parameters and version history.',
  Research: 'Internal Hub evidence research with optional configured web search.',
  Schedules: 'Ask Schedule Agent, dynamic periods, and persistent local report scheduling.',
  'AI Models': 'Status and real telemetry for your three local quantized Ollama models.',
  Administration: 'Hierarchical role-based access, team management, and security controls.',
  Settings: 'Appearance, preferences, privacy, About InsightAI, architecture, and help.',
  'My Profile': 'Account details, assigned team, and authorized Insight Hubs.',
  'My Team': 'View members in your assigned team.',
  'Security & Password': 'Update your password and invalidate active sessions.',
};

function Workspace({ user: initialUser, signOut, theme, setThemeMode }: {
  user: User; signOut: () => void; theme: Theme; setThemeMode: (mode: 'light' | 'dark' | 'system') => void;
}) {
  const [user, setUser] = useState(initialUser);
  const [activeTab, setActiveTab] = useState(() => new URLSearchParams(location.search).get('view') === 'integrations' ? 'Integrations' : 'Home');
  const [hubId, setHubId] = useState<string>();
  const [askPrompt, setAskPrompt] = useState<string>();
  const [flowPrompt, setFlowPrompt] = useState<string>();
  const [scheduleFlowId, setScheduleFlowId] = useState<string>();
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [compact, setCompact] = useState(false);
  const [error, setError] = useState('');

  const navigate = (tab: string) => {
    setError('');
    setActiveTab(tab);
  };

  const toggleTheme = () => setThemeMode(theme === 'dark' ? 'light' : 'dark');

  function content() {
    switch (activeTab) {
      case 'Home':
        return (
          <HomeView
            user={user}
            onNavigate={navigate}
            onOpenHub={(id) => { setHubId(id); navigate('Insight Hubs'); }}
            onOpenChat={() => navigate('Ask Agent')}
          />
        );
      case 'Ask Agent':
        return (
          <AskAgentView
            user={user}
            initialHubId={hubId}
            initialQuestion={askPrompt}
            onSaveAsFlow={(prompt) => { setFlowPrompt(prompt); navigate('Flows'); }}
            onCreateSchedule={(prompt) => { setFlowPrompt(prompt); navigate('Schedules'); }}
            onNavigateHome={() => navigate('Home')}
          />
        );
      case 'Insight Hubs':
        return (
          <InsightHubs
            initialId={hubId}
            openAsk={(id, question) => { setHubId(id); setAskPrompt(question); navigate('Ask Agent'); }}
          />
        );
      case 'Integrations':
        return <ConnectedApps />;
      case 'Flows':
        return (
          <FlowsView
            initialPrompt={flowPrompt}
            onScheduleFlow={(flowId) => { setScheduleFlowId(flowId); navigate('Schedules'); }}
          />
        );
      case 'Research':
        return <ResearchView />;
      case 'Schedules':
        return <SchedulesView initialFlowId={scheduleFlowId} />;
      case 'AI Models':
        return <ModelsView />;
      case 'Administration':
        return user.role === 'ADMIN' || user.role === 'TEAM_LEADER'
          ? <AdminView role={user.role} />
          : <p className="rounded-xl bg-rose-50 p-4 text-sm text-rose-700">Administrative access is required.</p>;
      case 'Settings':
        return <SettingsView role={user.role} theme={theme} onThemeChange={setThemeMode} onNavigate={navigate} />;
      case 'My Profile':
        return <ProfileView section="profile" onUpdated={setUser} onPasswordChanged={signOut} />;
      case 'My Team':
        return <ProfileView section="team" onUpdated={setUser} onPasswordChanged={signOut} />;
      case 'Security & Password':
        return <ProfileView section="security" onUpdated={setUser} onPasswordChanged={signOut} />;
      default:
        return <HomeView user={user} onNavigate={navigate} onOpenHub={(id) => { setHubId(id); navigate('Insight Hubs'); }} onOpenChat={() => navigate('Ask Agent')} />;
    }
  }

  return (
    <div className="min-h-screen overflow-x-clip bg-slate-50 text-slate-800">
      <Sidebar
        activeTab={activeTab}
        setActiveTab={navigate}
        isOpen={isSidebarOpen}
        onClose={() => setIsSidebarOpen(false)}
        compact={compact}
        onCompact={() => setCompact(!compact)}
        role={user.role}
      />
      <div className={`min-w-0 transition-[margin] duration-200 ${compact ? 'md:ml-[76px]' : 'md:ml-60'}`}>
        <Header
          title={activeTab}
          subtitle={subtitles[activeTab] ?? ''}
          user={user}
          onLogout={async () => {
            try { await logout(); signOut(); } catch (err) { setError(message(err)); }
          }}
          theme={theme}
          onThemeToggle={toggleTheme}
          onMenuClick={() => setIsSidebarOpen(true)}
          onNavigate={navigate}
        />
        <main key={activeTab} className="motion-safe:animate-fade-in mx-auto w-full max-w-[1600px] px-4 py-6 sm:px-6 lg:px-8">
          {error && <p role="alert" className="mb-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
          {content()}
        </main>
      </div>
    </div>
  );
}

export const App: React.FC = () => {
  const [theme, setTheme] = useState<Theme>(() => {
    const current = localStorage.getItem('insightai.theme');
    return current === 'dark' || current === 'light'
      ? current
      : matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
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

  const setThemeMode = (mode: 'light' | 'dark' | 'system') => {
    if (mode === 'system') {
      localStorage.removeItem('insightai.theme');
      setTheme(matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    } else {
      setTheme(mode);
    }
  };

  if (user === undefined) {
    return (
      <main className="grid min-h-screen place-content-center bg-slate-50 text-blue-600" role="status" aria-label="Checking local session">
        <Loader2 className="animate-spin" />
      </main>
    );
  }
  if (!user) return <LoginView onLogin={setUser} dark={theme === 'dark'} onTheme={() => setThemeMode(theme === 'dark' ? 'light' : 'dark')} />;
  return <Workspace key={user._id} user={user} signOut={() => setUser(null)} theme={theme} setThemeMode={setThemeMode} />;
};

export default App;
