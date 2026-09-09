import React, { useState } from 'react';
import { Users, TrendingUp, TrendingDown, Clock, Activity, Layout, Briefcase, UserCheck, Star, AlertTriangle, AlertCircle, ArrowRight, MoreHorizontal, Download, Pin } from 'lucide-react';
import { DynamicChart } from '../charts/DynamicChart';
import { ResponsiveContainer, AreaChart, Area, BarChart, Bar, XAxis, Tooltip } from 'recharts';

interface DashboardViewProps {
  activeTab: string;
  responseData: any;
  setActiveTab?: (tab: string) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({ activeTab, responseData, setActiveTab }) => {
  const [selectedCategory, setSelectedCategory] = useState('All');

  // Safe extraction of metrics from dynamic backend data
  const rows = responseData?.data?.rows || [];
  let totalRevenue = 0;
  let totalUnits = 0;
  
  rows.forEach((r: any) => {
    if (r.revenue) totalRevenue += r.revenue;
    if (r.unitsSold) totalUnits += r.unitsSold;
  });

  const formattedRevenue = new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0
  }).format(totalRevenue || 5150660); // fallback if empty

  // Component: KPI Card matching InsightAI screenshot
  const KPICard = ({ title, value, icon: Icon, trend, isPositive, comparison }: any) => (
    <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm flex flex-col justify-between">
      <div className="flex justify-between items-start mb-2">
        <h3 className="text-sm font-medium text-slate-500">{title}</h3>
        <div className="p-1.5 bg-blue-50 text-blue-600 rounded-lg">
          <Icon className="h-4 w-4" />
        </div>
      </div>
      <div>
        <p className="text-3xl font-bold text-slate-800 tracking-tight">{value}</p>
        <div className="flex items-center space-x-1.5 mt-2">
          {isPositive ? (
            <TrendingUp className="h-3 w-3 text-emerald-500" />
          ) : (
            <TrendingDown className="h-3 w-3 text-rose-500" />
          )}
          <span className={`text-xs font-semibold ${isPositive ? 'text-emerald-600' : 'text-rose-600'}`}>
            {trend}
          </span>
          <span className="text-xs text-slate-500">{comparison}</span>
        </div>
      </div>
    </div>
  );

  if (activeTab === 'Saved Dashboards') {
    const categories = ['All', 'People', 'Management', 'Department', 'Performance'];
    const dashboards = [
      { id: 1, title: 'Headcount & Payroll', category: 'People', widgets: 6, data: [{pv: 2400}, {pv: 1398}, {pv: 9800}, {pv: 3908}, {pv: 4800}, {pv: 3800}, {pv: 4300}] },
      { id: 2, title: 'Department Distribution', category: 'Department', widgets: 4, data: [{pv: 1400}, {pv: 2398}, {pv: 1800}, {pv: 4908}, {pv: 2800}, {pv: 5800}, {pv: 3300}] },
      { id: 3, title: 'Executive Management', category: 'Management', widgets: 8, data: [{pv: 5400}, {pv: 4398}, {pv: 3800}, {pv: 6908}, {pv: 7800}, {pv: 6800}, {pv: 9300}] },
      { id: 4, title: 'Performance Metrics', category: 'Performance', widgets: 5, data: [{pv: 8400}, {pv: 7398}, {pv: 6800}, {pv: 5908}, {pv: 4800}, {pv: 5800}, {pv: 4300}] },
      { id: 5, title: 'Retention Overview', category: 'People', widgets: 3, data: [{pv: 3400}, {pv: 4398}, {pv: 5800}, {pv: 4908}, {pv: 3800}, {pv: 4800}, {pv: 6300}] },
      { id: 6, title: 'Managerial Growth', category: 'Management', widgets: 6, data: [{pv: 2400}, {pv: 3398}, {pv: 4800}, {pv: 5908}, {pv: 6800}, {pv: 7800}, {pv: 8300}] },
    ];

    const filteredDashboards = selectedCategory === 'All' 
      ? dashboards 
      : dashboards.filter(d => d.category === selectedCategory);

    return (
      <div>
        <div className="flex items-center space-x-2 mb-6 border-b border-slate-200 pb-2 overflow-x-auto">
          {categories.map(cat => (
            <button 
              key={cat}
              onClick={() => setSelectedCategory(cat)}
              className={`px-4 py-1.5 text-sm font-medium rounded-full transition ${
                selectedCategory === cat 
                  ? 'bg-blue-600 text-white shadow-sm' 
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
        
        {filteredDashboards.length === 0 ? (
          <div className="text-center py-12 text-slate-500">No dashboards found for this category.</div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 animate-fade-in">
            {filteredDashboards.map((dash) => (
              <div 
                key={dash.id} 
                onClick={() => setActiveTab && setActiveTab('Dashboard Detail')}
                className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm hover:shadow-md hover:border-blue-300 transition-all cursor-pointer flex flex-col group"
              >
                <div className="h-24 bg-blue-50/50 border-b border-slate-100 flex items-end pt-4">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={dash.data} margin={{ top: 0, right: 0, left: 0, bottom: 0 }}>
                      <Area type="monotone" dataKey="pv" stroke="#3b82f6" fill="#eff6ff" strokeWidth={2} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
                <div className="p-5 flex-grow flex flex-col justify-between">
                  <div>
                    <h3 className="font-bold text-slate-800 group-hover:text-blue-700 transition-colors">{dash.title}</h3>
                    <p className="text-xs text-slate-500 mt-1">Key metrics including headcount, department distribution, and payroll.</p>
                  </div>
                  <div className="flex items-center justify-between mt-4">
                    <div className="flex space-x-2">
                      <span className="text-[10px] bg-slate-100 px-2 py-0.5 rounded text-slate-600 font-medium">{dash.category}</span>
                      <span className="text-[10px] bg-slate-100 px-2 py-0.5 rounded text-slate-600">{dash.widgets} widgets</span>
                    </div>
                    <span className="text-xs text-blue-600 font-medium group-hover:translate-x-1 transition-transform">Open &rarr;</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top KPIs mapping backend data to the screenshot visual style */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5 gap-4">
        <KPICard title="Total Payroll" value={formattedRevenue} icon={Briefcase} trend="8.4%" isPositive={true} comparison="compared with last month" />
        <KPICard title="Total Employees" value={(totalUnits || 1248).toLocaleString()} icon={Users} trend="12.1%" isPositive={true} comparison="compared with last month" />
        <KPICard title="Active Departments" value={rows.length > 0 ? rows.length : 12} icon={Layout} trend="3.6%" isPositive={false} comparison="compared with last month" />
        <KPICard title="Retention Rate" value="94.2%" icon={UserCheck} trend="1.8%" isPositive={true} comparison="compared with last month" />
        <KPICard title="Avg Performance" value="4.3/5" icon={Star} trend="2.2%" isPositive={true} comparison="compared with last quarter" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Main Chart Card matching screenshot */}
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5 shadow-sm min-h-[400px] flex flex-col">
          <div className="flex justify-between items-center mb-6">
            <div>
              <h3 className="font-bold text-slate-800">Payroll Growth Trend</h3>
              <p className="text-xs text-slate-500">HR · Jan-Dec 2026 · Updated today</p>
            </div>
            <select className="text-sm border border-slate-200 rounded-lg px-3 py-1.5 bg-slate-50 text-slate-600 outline-none cursor-pointer">
              <option>Payroll</option>
            </select>
          </div>
          <div className="flex-grow min-h-[300px]">
             {responseData?.data ? (
               <DynamicChart visualization={responseData.visualization} data={responseData.data} hideHeader={true} hideBackground={true} />
             ) : (
               <div className="flex items-center justify-center h-full text-slate-400">Loading metrics...</div>
             )}
          </div>
        </div>

        {/* Donut Chart Card matching screenshot */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm flex flex-col">
          <div className="flex justify-between items-center mb-6">
            <div>
              <h3 className="font-bold text-slate-800">Department Distribution</h3>
              <p className="text-xs text-slate-500">HR · Current quarter · Updated today</p>
            </div>
          </div>
          <div className="flex-grow flex items-center justify-center relative">
            {/* Custom SVG Donut matching screenshot colors */}
            <svg viewBox="0 0 100 100" className="w-48 h-48 drop-shadow-sm">
              <circle cx="50" cy="50" r="35" fill="none" stroke="#2563eb" strokeWidth="16" strokeDasharray="90 130" strokeDashoffset="0"/>
              <circle cx="50" cy="50" r="35" fill="none" stroke="#059669" strokeWidth="16" strokeDasharray="50 170" strokeDashoffset="-92"/>
              <circle cx="50" cy="50" r="35" fill="none" stroke="#d97706" strokeWidth="16" strokeDasharray="25 195" strokeDashoffset="-144"/>
              <circle cx="50" cy="50" r="35" fill="none" stroke="#7c3aed" strokeWidth="16" strokeDasharray="30 190" strokeDashoffset="-171"/>
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
              <span className="text-2xl font-bold text-slate-800">{(totalUnits || 1248).toLocaleString()}</span>
              <span className="text-[10px] text-slate-500 font-bold uppercase tracking-widest mt-0.5">Records</span>
            </div>
          </div>
          <div className="mt-6 space-y-2">
            <div className="flex justify-between items-center text-xs">
               <div className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-blue-600"></span><span className="text-slate-600">Engineering</span></div>
               <span className="font-bold text-slate-800">42%</span>
            </div>
            <div className="flex justify-between items-center text-xs">
               <div className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-emerald-600"></span><span className="text-slate-600">Sales</span></div>
               <span className="font-bold text-slate-800">23%</span>
            </div>
            <div className="flex justify-between items-center text-xs">
               <div className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-amber-600"></span><span className="text-slate-600">Marketing</span></div>
               <span className="font-bold text-slate-800">13%</span>
            </div>
            <div className="flex justify-between items-center text-xs">
               <div className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-purple-600"></span><span className="text-slate-600">HR & Admin</span></div>
               <span className="font-bold text-slate-800">12%</span>
            </div>
          </div>
        </div>
      </div>

      {/* Second Chart Row: Attendance Rate vs Headcount */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm flex flex-col">
          <div className="flex justify-between items-start mb-6">
            <div>
              <h3 className="font-bold text-slate-800">Attendance Rate</h3>
              <p className="text-xs text-slate-500">HR · Last 30 Days · Updated 1h ago</p>
            </div>
            <button className="text-slate-400 hover:bg-slate-50 p-1.5 rounded-lg"><MoreHorizontal className="h-4 w-4" /></button>
          </div>
          <div className="flex-grow h-[250px]">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={[{d: '1', v: 92}, {d: '5', v: 94}, {d: '10', v: 89}, {d: '15', v: 95}, {d: '20', v: 96}, {d: '25', v: 94}, {d: '30', v: 95}]}>
                <defs>
                  <linearGradient id="colorV" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10b981" stopOpacity={0.2}/>
                    <stop offset="95%" stopColor="#10b981" stopOpacity={0}/>
                  </linearGradient>
                </defs>
                <Area type="monotone" dataKey="v" stroke="#10b981" fillOpacity={1} fill="url(#colorV)" strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm flex flex-col">
          <div className="flex justify-between items-start mb-6">
            <div>
              <h3 className="font-bold text-slate-800">Headcount by Department</h3>
              <p className="text-xs text-slate-500">HR · Current · Updated today</p>
            </div>
            <button className="text-slate-400 hover:bg-slate-50 p-1.5 rounded-lg"><MoreHorizontal className="h-4 w-4" /></button>
          </div>
          <div className="flex-grow h-[250px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={[{name: 'Eng', val: 420}, {name: 'Sales', val: 230}, {name: 'Mktg', val: 130}, {name: 'HR', val: 120}, {name: 'Ops', val: 80}]} margin={{top: 10, right: 10, left: -20, bottom: 0}}>
                <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{fontSize: 12, fill: '#64748b'}} />
                <Tooltip cursor={{fill: '#f1f5f9'}} contentStyle={{borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)'}} />
                <Bar dataKey="val" fill="#3b82f6" radius={[4, 4, 0, 0]} barSize={32} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Alerts and Activity Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden flex flex-col">
          <div className="p-5 border-b border-slate-100 flex justify-between items-center">
            <h3 className="font-bold text-slate-800">Needs attention</h3>
            <span className="text-xs font-medium text-rose-600 bg-rose-50 px-2 py-1 rounded-md">2 Critical</span>
          </div>
          <div className="divide-y divide-slate-100 flex-grow">
            <div className="p-4 hover:bg-slate-50 transition flex gap-3">
              <div className="h-8 w-8 rounded-full bg-rose-100 flex items-center justify-center shrink-0">
                <AlertCircle className="h-4 w-4 text-rose-600" />
              </div>
              <div className="flex-1">
                <div className="flex justify-between items-start mb-0.5">
                  <h4 className="text-sm font-bold text-slate-800">High Turnover in Sales</h4>
                  <span className="text-[10px] text-slate-400">2h ago</span>
                </div>
                <p className="text-xs text-slate-600">Sales department attrition has spiked 14% above quarterly average.</p>
              </div>
            </div>
            <div className="p-4 hover:bg-slate-50 transition flex gap-3">
              <div className="h-8 w-8 rounded-full bg-amber-100 flex items-center justify-center shrink-0">
                <AlertTriangle className="h-4 w-4 text-amber-600" />
              </div>
              <div className="flex-1">
                <div className="flex justify-between items-start mb-0.5">
                  <h4 className="text-sm font-bold text-slate-800">Pending Approvals</h4>
                  <span className="text-[10px] text-slate-400">5h ago</span>
                </div>
                <p className="text-xs text-slate-600">42 payroll adjustments require manager approval before Friday.</p>
              </div>
            </div>
            <div className="p-4 hover:bg-slate-50 transition flex gap-3">
              <div className="h-8 w-8 rounded-full bg-blue-100 flex items-center justify-center shrink-0">
                <Activity className="h-4 w-4 text-blue-600" />
              </div>
              <div className="flex-1">
                <div className="flex justify-between items-start mb-0.5">
                  <h4 className="text-sm font-bold text-slate-800">Quarterly Reviews Due</h4>
                  <span className="text-[10px] text-slate-400">1d ago</span>
                </div>
                <p className="text-xs text-slate-600">Engineering department has 12 overdue performance reviews.</p>
              </div>
            </div>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden flex flex-col">
          <div className="p-5 border-b border-slate-100">
            <h3 className="font-bold text-slate-800">Recent activity</h3>
          </div>
          <div className="divide-y divide-slate-100 flex-grow">
            <div className="p-4 flex items-center justify-between hover:bg-slate-50 transition">
              <div className="flex items-center gap-3">
                <div className="h-2 w-2 rounded-full bg-emerald-500"></div>
                <div>
                  <p className="text-sm font-medium text-slate-800">New hires onboarded</p>
                  <p className="text-xs text-slate-500 mt-0.5">14 employees joined Engineering</p>
                </div>
              </div>
              <div className="text-right">
                <span className="inline-block bg-slate-100 text-slate-600 text-[10px] font-bold px-2 py-0.5 rounded uppercase tracking-wide mb-1">HR Data</span>
                <p className="text-[10px] text-slate-400">10:42 AM</p>
              </div>
            </div>
            <div className="p-4 flex items-center justify-between hover:bg-slate-50 transition">
              <div className="flex items-center gap-3">
                <div className="h-2 w-2 rounded-full bg-blue-500"></div>
                <div>
                  <p className="text-sm font-medium text-slate-800">Report exported</p>
                  <p className="text-xs text-slate-500 mt-0.5">"Q3 Diversity Metrics" downloaded</p>
                </div>
              </div>
              <div className="text-right">
                <span className="inline-block bg-slate-100 text-slate-600 text-[10px] font-bold px-2 py-0.5 rounded uppercase tracking-wide mb-1">System</span>
                <p className="text-[10px] text-slate-400">09:15 AM</p>
              </div>
            </div>
            <div className="p-4 flex items-center justify-between hover:bg-slate-50 transition">
              <div className="flex items-center gap-3">
                <div className="h-2 w-2 rounded-full bg-purple-500"></div>
                <div>
                  <p className="text-sm font-medium text-slate-800">Dashboard modified</p>
                  <p className="text-xs text-slate-500 mt-0.5">Added "Retention Trend" widget</p>
                </div>
              </div>
              <div className="text-right">
                <span className="inline-block bg-slate-100 text-slate-600 text-[10px] font-bold px-2 py-0.5 rounded uppercase tracking-wide mb-1">Workspace</span>
                <p className="text-[10px] text-slate-400">Yesterday</p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Quick Insights */}
      <div>
        <div className="flex justify-between items-end mb-4">
          <h2 className="text-xl font-bold text-slate-800">Quick insights</h2>
          <button className="text-sm font-medium text-blue-600 hover:text-blue-800 transition flex items-center gap-1 group">
            View all reports <ArrowRight className="h-3.5 w-3.5 group-hover:translate-x-0.5 transition-transform" />
          </button>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="bg-gradient-to-br from-blue-50 to-white border border-blue-100 p-5 rounded-xl shadow-sm hover:shadow-md transition hover:-translate-y-0.5 cursor-pointer">
            <div className="p-1.5 bg-blue-100 text-blue-600 w-fit rounded-lg mb-3"><Layout className="h-4 w-4" /></div>
            <h4 className="font-bold text-blue-800 mb-2">Compensation Equity</h4>
            <p className="text-sm text-blue-900/70 mb-4">Analysis of pay distribution across comparable roles indicates a 3% variance.</p>
            <span className="text-xs font-bold text-blue-600 uppercase tracking-wide">Read Analysis &rarr;</span>
          </div>
          <div className="bg-gradient-to-br from-emerald-50 to-white border border-emerald-100 p-5 rounded-xl shadow-sm hover:shadow-md transition hover:-translate-y-0.5 cursor-pointer">
            <div className="p-1.5 bg-emerald-100 text-emerald-600 w-fit rounded-lg mb-3"><Briefcase className="h-4 w-4" /></div>
            <h4 className="font-bold text-emerald-800 mb-2">Benefits Utilization</h4>
            <p className="text-sm text-emerald-900/70 mb-4">Healthcare plan enrollment increased by 12% during the open enrollment period.</p>
            <span className="text-xs font-bold text-emerald-600 uppercase tracking-wide">Read Analysis &rarr;</span>
          </div>
          <div className="bg-gradient-to-br from-purple-50 to-white border border-purple-100 p-5 rounded-xl shadow-sm hover:shadow-md transition hover:-translate-y-0.5 cursor-pointer">
            <div className="p-1.5 bg-purple-100 text-purple-600 w-fit rounded-lg mb-3"><TrendingUp className="h-4 w-4" /></div>
            <h4 className="font-bold text-purple-800 mb-2">Training ROI</h4>
            <p className="text-sm text-purple-900/70 mb-4">Employees who completed leadership training show 22% higher team retention.</p>
            <span className="text-xs font-bold text-purple-600 uppercase tracking-wide">Read Analysis &rarr;</span>
          </div>
        </div>
      </div>
    </div>
  );
};
