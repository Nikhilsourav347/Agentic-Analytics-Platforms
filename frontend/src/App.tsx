import React, { useState, useEffect } from 'react';
import { Header } from './components/Header';
import { QueryInput } from './components/QueryInput';
import { DynamicChart } from './charts/DynamicChart';
import { InsightCard } from './components/InsightCard';
import { Sidebar } from './components/Sidebar';
import { SchemaViewerModal } from './components/SchemaViewerModal';
import { AuditLogsModal } from './components/AuditLogsModal';
import { executeAnalyticsQuery } from './services/api';
import { AlertCircle, RefreshCw, Database, ShieldAlert, Activity } from 'lucide-react';
import { DashboardView } from './components/DashboardView';
import { SettingsView } from './components/SettingsView';
import { HelpGuideView } from './components/HelpGuideView';
import { AskAIView } from './components/AskAIView';
import { InsightsView } from './components/InsightsView';
import { DashboardDetailView } from './components/DashboardDetailView';

export const App: React.FC = () => {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [activeTab, setActiveTab] = useState('Dashboard');
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [responseData, setResponseData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastQuestion, setLastQuestion] = useState<string>('');
  const [isSchemaOpen, setIsSchemaOpen] = useState(false);
  const [isAuditLogsOpen, setIsAuditLogsOpen] = useState(false);

  useEffect(() => {
    handleSearch('Show monthly sales for the last 12 months');
  }, []);

  const handleSearch = async (question: string) => {
    setActiveTab('Ask AI');
    setLoading(true);
    setError(null);
    setLastQuestion(question);
    try {
      const res = await executeAnalyticsQuery(question);
      if (res.success === false) {
        setError(res.error || 'The agent encountered an issue processing your request.');
        setResponseData(null);
      } else {
        setResponseData(res);
      }
      setLoading(false);
    } catch (err: any) {
      console.error('Query execution error:', err);
      setError(err.message || 'Failed to process analytics query');
      setLoading(false);
    }
  };

  const handleRetry = () => {
    if (lastQuestion) handleSearch(lastQuestion);
    else handleSearch('Show monthly sales for the last 12 months');
  };

  const renderContent = () => {
    if (activeTab === 'Dashboard') {
      return <DashboardView activeTab={activeTab} responseData={responseData} setActiveTab={setActiveTab} />;
    }

    if (activeTab === 'Dashboard Detail') {
      return <DashboardDetailView setActiveTab={setActiveTab} />;
    }

    if (activeTab === 'Saved Dashboards') {
      return <DashboardView activeTab={activeTab} responseData={responseData} setActiveTab={setActiveTab} />;
    }

    if (activeTab === 'Insights & Reports') {
      return <InsightsView />;
    }

    if (activeTab === 'Settings') {
      return <SettingsView />;
    }

    if (activeTab === 'Help & Support') {
      return <HelpGuideView setActiveTab={setActiveTab} onAskQuestion={handleSearch} />;
    }

    // Default: 'Ask AI' Workspace (The original core flow)
    return (
      <div className="animate-fade-in h-full">
        <AskAIView 
          loading={loading}
          error={error}
          responseData={responseData}
          lastQuestion={lastQuestion}
          onSearch={handleSearch}
          onRetry={handleRetry}
        />
      </div>
    );
  };

  const getPageTitle = () => {
    switch (activeTab) {
      case 'Dashboard': return { title: 'Organisation Dashboard', subtitle: 'What is happening across your organisation today' };
      case 'Insights & Reports': return { title: 'Insights & Reports', subtitle: 'Automated discoveries from your connected databases' };
      case 'Dashboard Detail': return { title: 'Dashboard Detail', subtitle: 'Deep dive into your saved dashboard' };
      case 'Saved Dashboards': return { title: 'Saved Dashboards', subtitle: 'Business views your team returns to' };
      case 'Ask AI': return { title: 'Ask AI Workspace', subtitle: 'Enterprise natural language analytics powered by MERN & MCP' };
      case 'Settings': return { title: 'Settings', subtitle: 'Manage your account and workspace preferences' };
      case 'Help & Support': return { title: 'Help & Guide', subtitle: 'Get started and find answers to common questions' };
      default: return { title: 'Organisation Dashboard', subtitle: 'What is happening across your organisation today' };
    }
  };

  const { title, subtitle } = getPageTitle();

  if (!isAuthenticated) {
    return (
      <div className="min-h-screen bg-[#1b1c22] relative overflow-hidden flex items-center justify-center p-4">
        {/* Background Blobs */}
        <div className="absolute top-[-10%] left-[-10%] w-[500px] h-[500px] rounded-full bg-blue-600/20 blur-[120px] pointer-events-none" />
        <div className="absolute bottom-[-10%] right-[-10%] w-[500px] h-[500px] rounded-full bg-orange-600/20 blur-[120px] pointer-events-none" />
        
        <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-2 gap-12 items-center relative z-10">
          {/* Left Column (hidden on mobile) */}
          <div className="hidden lg:block space-y-8 pr-12">
            <div className="flex items-center space-x-3">
              <div className="h-10 w-10 rounded-xl flex items-center justify-center bg-blue-600 shadow-lg shadow-blue-600/20">
                <Activity className="h-6 w-6 text-white" />
              </div>
              <h1 className="text-2xl font-bold text-white tracking-tight">InsightAI</h1>
            </div>
            <div>
              <h2 className="text-4xl font-bold text-white leading-tight mb-4">Enterprise natural language analytics.</h2>
              <p className="text-slate-400 text-lg">Query your business data instantly without writing SQL or building complex dashboards.</p>
            </div>
            <ul className="space-y-4 text-slate-300">
              <li className="flex items-center space-x-3">
                <div className="h-6 w-6 rounded-full bg-blue-500/20 flex items-center justify-center text-blue-400">✓</div>
                <span>Connect your data sources in minutes</span>
              </li>
              <li className="flex items-center space-x-3">
                <div className="h-6 w-6 rounded-full bg-blue-500/20 flex items-center justify-center text-blue-400">✓</div>
                <span>Multi-agent reasoning for complex queries</span>
              </li>
              <li className="flex items-center space-x-3">
                <div className="h-6 w-6 rounded-full bg-blue-500/20 flex items-center justify-center text-blue-400">✓</div>
                <span>Bank-grade security and audit logging</span>
              </li>
            </ul>
          </div>

          {/* Right Column: Sign In Card */}
          <div className="w-full max-w-md mx-auto">
            <div className="bg-white/[0.06] backdrop-blur-xl border border-white/10 p-8 rounded-3xl shadow-2xl">
              <div className="mb-8 lg:hidden flex items-center space-x-3 justify-center">
                <div className="h-10 w-10 rounded-xl flex items-center justify-center bg-blue-600">
                  <Activity className="h-6 w-6 text-white" />
                </div>
                <h1 className="text-2xl font-bold text-white tracking-tight">InsightAI</h1>
              </div>
              
              <div className="mb-8 text-center lg:text-left">
                <h2 className="text-2xl font-bold text-white mb-2">Welcome back</h2>
                <p className="text-slate-400 text-sm">Sign in to your Command Center</p>
              </div>

              <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); setIsAuthenticated(true); }}>
                <div className="space-y-1.5">
                  <label className="text-sm font-medium text-slate-300 block">Work Email</label>
                  <input 
                    type="email" 
                    defaultValue="admin@insightai.enterprise"
                    className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500 transition-shadow"
                    placeholder="name@company.com"
                  />
                </div>
                <div className="space-y-1.5">
                  <div className="flex justify-between">
                    <label className="text-sm font-medium text-slate-300 block">Password</label>
                    <a href="#" className="text-sm text-blue-400 hover:text-blue-300 transition-colors">Forgot?</a>
                  </div>
                  <input 
                    type="password" 
                    defaultValue="password123"
                    className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500 transition-shadow"
                    placeholder="••••••••"
                  />
                </div>
                <div className="pt-2">
                  <button 
                    type="submit" 
                    className="w-full bg-blue-600 hover:bg-blue-500 text-white font-medium py-3 rounded-xl transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 focus:ring-offset-[#1b1c22]"
                  >
                    Sign in
                  </button>
                </div>
                <div className="relative py-2">
                  <div className="absolute inset-0 flex items-center"><div className="w-full border-t border-white/10"></div></div>
                  <div className="relative flex justify-center"><span className="bg-[#1b1c22] px-3 text-xs text-slate-500">OR</span></div>
                </div>
                <div>
                  <button 
                    type="button" 
                    className="w-full bg-white/5 hover:bg-white/10 text-white font-medium py-3 rounded-xl border border-white/10 transition-colors flex items-center justify-center gap-2 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 focus:ring-offset-[#1b1c22]"
                  >
                    <svg className="w-5 h-5" viewBox="0 0 24 24"><path fill="currentColor" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" /><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" /><path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" /><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" /></svg>
                    Continue with Google
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex bg-[#f8fafc] text-slate-800 font-sans min-h-screen">
      <Sidebar activeTab={activeTab} setActiveTab={setActiveTab} isOpen={isSidebarOpen} onClose={() => setIsSidebarOpen(false)} />

      <div className="flex-1 md:ml-64 flex flex-col min-h-screen z-10 overflow-x-hidden">
        <Header title={title} subtitle={subtitle} onMenuClick={() => setIsSidebarOpen(true)} />

        <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 w-full flex-grow">
          {renderContent()}
        </main>
      </div>

      <SchemaViewerModal isOpen={isSchemaOpen} onClose={() => setIsSchemaOpen(false)} />
      <AuditLogsModal isOpen={isAuditLogsOpen} onClose={() => setIsAuditLogsOpen(false)} />
    </div>
  );
};

export default App;
