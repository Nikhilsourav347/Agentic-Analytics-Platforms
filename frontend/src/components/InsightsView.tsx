import React from 'react';
import { Lightbulb, TrendingUp, Users, Activity, BarChart2, PieChart, ArrowRight, MoreHorizontal, Download, Pin } from 'lucide-react';
import { ResponsiveContainer, AreaChart, Area, BarChart, Bar, XAxis, Tooltip, LineChart, Line } from 'recharts';

export const InsightsView: React.FC = () => {
  return (
    <div className="space-y-6 animate-fade-in">
      {/* KPI Row */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
          <div className="flex justify-between items-start mb-2">
            <h3 className="text-sm font-medium text-slate-500">Insights Generated</h3>
            <div className="p-1.5 bg-blue-50 text-blue-600 rounded-lg"><Lightbulb className="h-4 w-4" /></div>
          </div>
          <p className="text-3xl font-bold text-slate-800 tracking-tight">1,204</p>
          <div className="flex items-center space-x-1.5 mt-2">
            <TrendingUp className="h-3 w-3 text-emerald-500" />
            <span className="text-xs font-semibold text-emerald-600">12%</span>
            <span className="text-xs text-slate-500">this month</span>
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
          <div className="flex justify-between items-start mb-2">
            <h3 className="text-sm font-medium text-slate-500">Active Dashboards</h3>
            <div className="p-1.5 bg-emerald-50 text-emerald-600 rounded-lg"><BarChart2 className="h-4 w-4" /></div>
          </div>
          <p className="text-3xl font-bold text-slate-800 tracking-tight">24</p>
          <div className="flex items-center space-x-1.5 mt-2">
            <TrendingUp className="h-3 w-3 text-emerald-500" />
            <span className="text-xs font-semibold text-emerald-600">3 new</span>
            <span className="text-xs text-slate-500">this week</span>
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
          <div className="flex justify-between items-start mb-2">
            <h3 className="text-sm font-medium text-slate-500">Data Sources</h3>
            <div className="p-1.5 bg-purple-50 text-purple-600 rounded-lg"><Activity className="h-4 w-4" /></div>
          </div>
          <p className="text-3xl font-bold text-slate-800 tracking-tight">5</p>
          <div className="flex items-center space-x-1.5 mt-2">
            <span className="text-xs font-semibold text-slate-600">All sources healthy</span>
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
          <div className="flex justify-between items-start mb-2">
            <h3 className="text-sm font-medium text-slate-500">Team Members</h3>
            <div className="p-1.5 bg-amber-50 text-amber-600 rounded-lg"><Users className="h-4 w-4" /></div>
          </div>
          <p className="text-3xl font-bold text-slate-800 tracking-tight">12</p>
          <div className="flex items-center space-x-1.5 mt-2">
            <span className="text-xs font-semibold text-slate-600">2 admins, 10 viewers</span>
          </div>
        </div>
      </div>

      {/* Full-width chart */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm flex flex-col">
        <div className="flex justify-between items-start mb-6">
          <div>
            <h3 className="font-bold text-slate-800">Organization Health Score</h3>
            <p className="text-xs text-slate-500">Aggregated Metric · YTD · Updated today</p>
          </div>
          <div className="flex items-center gap-2">
            <select className="text-sm border border-slate-200 rounded-lg px-3 py-1.5 bg-slate-50 text-slate-600 outline-none cursor-pointer">
              <option>Health Score</option>
              <option>Risk Index</option>
            </select>
            <button className="text-slate-400 hover:bg-slate-50 p-1.5 rounded-lg"><MoreHorizontal className="h-4 w-4" /></button>
          </div>
        </div>
        <div className="h-[300px]">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={[{v: 85}, {v: 86}, {v: 84}, {v: 88}, {v: 89}, {v: 91}, {v: 93}]}>
              <defs>
                <linearGradient id="colorHealth" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#8b5cf6" stopOpacity={0.2}/>
                  <stop offset="95%" stopColor="#8b5cf6" stopOpacity={0}/>
                </linearGradient>
              </defs>
              <Area type="monotone" dataKey="v" stroke="#8b5cf6" fillOpacity={1} fill="url(#colorHealth)" strokeWidth={2} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Two 2-column chart rows */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm flex flex-col">
          <div className="flex justify-between items-start mb-6">
            <div>
              <h3 className="font-bold text-slate-800">Resource Utilization</h3>
              <p className="text-xs text-slate-500">Operations · This Quarter · Updated 2h ago</p>
            </div>
            <button className="text-slate-400 hover:bg-slate-50 p-1.5 rounded-lg"><MoreHorizontal className="h-4 w-4" /></button>
          </div>
          <div className="h-[250px]">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={[{name: 'W1', v: 65}, {name: 'W2', v: 70}, {name: 'W3', v: 85}, {name: 'W4', v: 82}]}>
                <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{fontSize: 12, fill: '#64748b'}} />
                <Tooltip />
                <Line type="monotone" dataKey="v" stroke="#3b82f6" strokeWidth={2} dot={{r: 4}} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm flex flex-col">
          <div className="flex justify-between items-start mb-6">
            <div>
              <h3 className="font-bold text-slate-800">Project Velocity</h3>
              <p className="text-xs text-slate-500">Engineering · Last 6 Sprints · Updated yesterday</p>
            </div>
            <button className="text-slate-400 hover:bg-slate-50 p-1.5 rounded-lg"><MoreHorizontal className="h-4 w-4" /></button>
          </div>
          <div className="h-[250px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={[{name: 'S1', v: 40}, {name: 'S2', v: 45}, {name: 'S3', v: 38}, {name: 'S4', v: 50}]}>
                <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{fontSize: 12, fill: '#64748b'}} />
                <Tooltip />
                <Bar dataKey="v" fill="#10b981" radius={[4, 4, 0, 0]} barSize={40} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm flex flex-col">
          <div className="flex justify-between items-start mb-6">
            <div>
              <h3 className="font-bold text-slate-800">Sales Conversion Rate</h3>
              <p className="text-xs text-slate-500">Sales · YTD · Updated today</p>
            </div>
            <button className="text-slate-400 hover:bg-slate-50 p-1.5 rounded-lg"><MoreHorizontal className="h-4 w-4" /></button>
          </div>
          <div className="h-[250px]">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={[{v: 2.1}, {v: 2.4}, {v: 2.3}, {v: 2.8}, {v: 3.1}]}>
                <defs>
                  <linearGradient id="colorConv" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.2}/>
                    <stop offset="95%" stopColor="#f59e0b" stopOpacity={0}/>
                  </linearGradient>
                </defs>
                <Area type="monotone" dataKey="v" stroke="#f59e0b" fillOpacity={1} fill="url(#colorConv)" strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm flex flex-col">
          <div className="flex justify-between items-start mb-6">
            <div>
              <h3 className="font-bold text-slate-800">Customer Satisfaction</h3>
              <p className="text-xs text-slate-500">Support · Last 30 Days · Updated 5m ago</p>
            </div>
            <button className="text-slate-400 hover:bg-slate-50 p-1.5 rounded-lg"><MoreHorizontal className="h-4 w-4" /></button>
          </div>
          <div className="h-[250px] flex items-center justify-center relative">
            <svg viewBox="0 0 100 100" className="w-48 h-48 drop-shadow-sm">
              <circle cx="50" cy="50" r="35" fill="none" stroke="#e2e8f0" strokeWidth="12" />
              <circle cx="50" cy="50" r="35" fill="none" stroke="#ec4899" strokeWidth="12" strokeDasharray="180 220" strokeDashoffset="0"/>
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
              <span className="text-3xl font-bold text-slate-800">4.8</span>
              <span className="text-[10px] text-slate-500 font-bold uppercase tracking-widest mt-0.5">/ 5.0</span>
            </div>
          </div>
        </div>
      </div>

      {/* Highlighted Insights Grid */}
      <div>
        <h2 className="text-xl font-bold text-slate-800 mb-4">Highlighted insights</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="bg-white border border-slate-200 p-5 rounded-xl shadow-sm hover:shadow-md transition">
            <div className="flex items-start gap-3 mb-3">
              <div className="h-8 w-8 rounded-full bg-blue-100 flex items-center justify-center text-blue-600 shrink-0"><Lightbulb className="h-4 w-4" /></div>
              <div>
                <h4 className="font-bold text-slate-800">Revenue Growth Anomaly</h4>
                <p className="text-[10px] text-slate-400">Detected 2 days ago</p>
              </div>
            </div>
            <p className="text-sm text-slate-600 mb-4">Q3 revenue in the APAC region grew 18% faster than projected, largely driven by the new Enterprise tier.</p>
            <button className="text-xs font-bold text-blue-600 hover:text-blue-800 transition">View Details &rarr;</button>
          </div>
          
          <div className="bg-white border border-slate-200 p-5 rounded-xl shadow-sm hover:shadow-md transition">
            <div className="flex items-start gap-3 mb-3">
              <div className="h-8 w-8 rounded-full bg-emerald-100 flex items-center justify-center text-emerald-600 shrink-0"><TrendingUp className="h-4 w-4" /></div>
              <div>
                <h4 className="font-bold text-slate-800">Improved Retention</h4>
                <p className="text-[10px] text-slate-400">Detected yesterday</p>
              </div>
            </div>
            <p className="text-sm text-slate-600 mb-4">Employee retention in Engineering has improved by 4% following the implementation of the flexible work policy.</p>
            <button className="text-xs font-bold text-blue-600 hover:text-blue-800 transition">View Details &rarr;</button>
          </div>

          <div className="bg-white border border-slate-200 p-5 rounded-xl shadow-sm hover:shadow-md transition">
            <div className="flex items-start gap-3 mb-3">
              <div className="h-8 w-8 rounded-full bg-purple-100 flex items-center justify-center text-purple-600 shrink-0"><PieChart className="h-4 w-4" /></div>
              <div>
                <h4 className="font-bold text-slate-800">Market Share Shift</h4>
                <p className="text-[10px] text-slate-400">Detected today</p>
              </div>
            </div>
            <p className="text-sm text-slate-600 mb-4">Our market share in mid-market SaaS increased to 22%, capturing accounts primarily from Competitor A.</p>
            <button className="text-xs font-bold text-blue-600 hover:text-blue-800 transition">View Details &rarr;</button>
          </div>
        </div>
      </div>
    </div>
  );
};
