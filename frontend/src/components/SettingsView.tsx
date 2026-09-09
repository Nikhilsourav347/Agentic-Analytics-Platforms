import React, { useState } from 'react';
import { Save, Bot, Users, Building2, ShoppingCart, Wallet, Plus, RefreshCw, Check, Shield, Key } from 'lucide-react';

export const SettingsView: React.FC = () => {
  const [activeSettingTab, setActiveSettingTab] = useState('Data Sources');

  const tabs = [
    { id: 'Profile' },
    { id: 'Data Sources' },
    { id: 'Preferences' },
    { id: 'Notifications' },
    { id: 'Access' },
  ];

  return (
    <div className="flex flex-col md:flex-row gap-8 animate-fade-in w-full">
      {/* Settings Sidebar */}
      <div className="w-full md:w-48 flex-shrink-0">
        <nav className="space-y-1">
          {tabs.map((tab) => {
            const isActive = activeSettingTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveSettingTab(tab.id)}
                className={`w-full text-left px-4 py-2 text-sm font-medium rounded-xl transition-all ${
                  isActive 
                    ? 'bg-[#eef2ff] text-slate-800 border border-slate-900 shadow-sm relative' 
                    : 'text-slate-500 hover:bg-slate-50 hover:text-slate-800'
                }`}
              >
                {tab.id}
                {isActive && <div className="absolute right-3 top-1/2 -translate-y-1/2 w-1.5 h-1.5 rounded-full bg-blue-600"></div>}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Settings Content */}
      <div className="flex-1 w-full min-w-0">
        <div className="flex flex-col w-full">
          <div className="space-y-6 w-full">
            {activeSettingTab === 'Profile' && (
              <div className="space-y-5">
                <div className="flex items-center space-x-6">
                  <div className="h-20 w-20 rounded-full bg-blue-100 flex items-center justify-center text-blue-600 font-bold text-2xl border-4 border-white shadow-sm">
                    A
                  </div>
                  <div>
                    <button className="px-4 py-2 bg-white border border-slate-200 text-sm font-medium text-slate-700 rounded-lg hover:bg-slate-50 transition">
                      Change Avatar
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium text-slate-700">First Name</label>
                    <input type="text" defaultValue="Admin" className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent text-slate-700" />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium text-slate-700">Last Name</label>
                    <input type="text" defaultValue="User" className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent text-slate-700" />
                  </div>
                  <div className="space-y-1.5 md:col-span-2">
                    <label className="text-sm font-medium text-slate-700">Email Address</label>
                    <input type="email" defaultValue="admin@insightai.enterprise" className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent text-slate-700" />
                  </div>
                  <div className="space-y-1.5 md:col-span-2">
                    <label className="text-sm font-medium text-slate-700">Role</label>
                    <input type="text" defaultValue="System Administrator" disabled className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-slate-50 text-slate-500 cursor-not-allowed" />
                  </div>
                </div>
              </div>
            )}

            {activeSettingTab === 'Preferences' && (
              <div className="space-y-6">
                <div>
                  <h3 className="text-sm font-bold text-slate-800 mb-3">Interface Theme</h3>
                  <div className="grid grid-cols-3 gap-4">
                    <div className="border-2 border-blue-600 rounded-xl p-4 cursor-pointer bg-blue-50/30">
                      <div className="h-12 w-full bg-slate-100 rounded mb-2 border border-slate-200"></div>
                      <p className="text-sm font-medium text-center text-blue-700">Light (Default)</p>
                    </div>
                    <div className="border-2 border-slate-200 rounded-xl p-4 cursor-pointer hover:border-slate-300">
                      <div className="h-12 w-full bg-slate-800 rounded mb-2 border border-slate-700"></div>
                      <p className="text-sm font-medium text-center text-slate-600">Dark Mode</p>
                    </div>
                    <div className="border-2 border-slate-200 rounded-xl p-4 cursor-pointer hover:border-slate-300">
                      <div className="flex h-12 w-full rounded mb-2 overflow-hidden border border-slate-200">
                        <div className="w-1/2 bg-slate-100"></div>
                        <div className="w-1/2 bg-slate-800"></div>
                      </div>
                      <p className="text-sm font-medium text-center text-slate-600">System</p>
                    </div>
                  </div>
                </div>
                <div className="pt-4 border-t border-slate-100">
                  <h3 className="text-sm font-bold text-slate-800 mb-3">Language & Region</h3>
                  <div className="grid grid-cols-2 gap-5">
                    <div className="space-y-1.5">
                      <label className="text-sm font-medium text-slate-700">Language</label>
                      <select className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm text-slate-700 outline-none focus:ring-2 focus:ring-blue-500">
                        <option>English (US)</option>
                        <option>English (UK)</option>
                        <option>Spanish</option>
                        <option>French</option>
                      </select>
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-sm font-medium text-slate-700">Timezone</label>
                      <select className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm text-slate-700 outline-none focus:ring-2 focus:ring-blue-500">
                        <option>UTC (Coordinated Universal Time)</option>
                        <option>EST (Eastern Standard Time)</option>
                        <option>PST (Pacific Standard Time)</option>
                        <option>IST (Indian Standard Time)</option>
                      </select>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {activeSettingTab === 'Notifications' && (
              <div className="space-y-6">
                <div>
                  <h3 className="text-sm font-bold text-slate-800 mb-3">Email Notifications</h3>
                  <div className="space-y-3">
                    <label className="flex items-start space-x-3 cursor-pointer group">
                      <input type="checkbox" defaultChecked className="mt-1 h-4 w-4 text-blue-600 rounded border-slate-300 focus:ring-blue-500" />
                      <div>
                        <p className="text-sm font-medium text-slate-700 group-hover:text-blue-700 transition">Weekly Analytics Digest</p>
                        <p className="text-xs text-slate-500">Receive a weekly summary of your top KPIs and insights.</p>
                      </div>
                    </label>
                    <label className="flex items-start space-x-3 cursor-pointer group">
                      <input type="checkbox" defaultChecked className="mt-1 h-4 w-4 text-blue-600 rounded border-slate-300 focus:ring-blue-500" />
                      <div>
                        <p className="text-sm font-medium text-slate-700 group-hover:text-blue-700 transition">Security Alerts</p>
                        <p className="text-xs text-slate-500">Get notified immediately when anomalous query patterns are detected.</p>
                      </div>
                    </label>
                  </div>
                </div>
                <div className="pt-4 border-t border-slate-100">
                  <h3 className="text-sm font-bold text-slate-800 mb-3">In-App Notifications</h3>
                  <div className="space-y-3">
                    <label className="flex items-start space-x-3 cursor-pointer group">
                      <input type="checkbox" defaultChecked className="mt-1 h-4 w-4 text-blue-600 rounded border-slate-300 focus:ring-blue-500" />
                      <div>
                        <p className="text-sm font-medium text-slate-700 group-hover:text-blue-700 transition">Agent Tracing Alerts</p>
                        <p className="text-xs text-slate-500">Show a toast notification when an agent execution fails or retries.</p>
                      </div>
                    </label>
                  </div>
                </div>
              </div>
            )}

            {activeSettingTab === 'Security' && (
              <div className="space-y-6">
                <div>
                  <h3 className="text-sm font-bold text-slate-800 mb-3">Authentication</h3>
                  <div className="flex items-center justify-between p-4 bg-slate-50 border border-slate-200 rounded-xl">
                    <div>
                      <p className="text-sm font-medium text-slate-800">Two-Factor Authentication (2FA)</p>
                      <p className="text-xs text-slate-500 mt-0.5">Add an extra layer of security to your account.</p>
                    </div>
                    <button className="px-4 py-1.5 bg-white border border-slate-300 text-slate-700 text-sm font-medium rounded-lg hover:bg-slate-50 transition shadow-sm">
                      Enable
                    </button>
                  </div>
                </div>
                <div className="pt-4 border-t border-slate-100">
                  <h3 className="text-sm font-bold text-slate-800 mb-3">Change Password</h3>
                  <div className="grid grid-cols-1 gap-4 max-w-md">
                    <input type="password" placeholder="Current Password" className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
                    <input type="password" placeholder="New Password" className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
                    <button className="w-full py-2 bg-slate-800 text-white text-sm font-medium rounded-lg hover:bg-slate-900 transition">Update Password</button>
                  </div>
                </div>
              </div>
            )}

            {activeSettingTab === 'API Keys' && (
              <div className="space-y-6">
                <div className="flex justify-between items-center">
                  <p className="text-sm text-slate-600">Manage your secret keys for accessing the Analytics API.</p>
                  <button className="px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-blue-700 transition shadow-sm flex items-center gap-2">
                    <Key className="h-4 w-4" /> Create New Key
                  </button>
                </div>
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 border-b border-slate-200">
                      <tr>
                        <th className="px-4 py-3 font-semibold text-slate-700">Name</th>
                        <th className="px-4 py-3 font-semibold text-slate-700">Key</th>
                        <th className="px-4 py-3 font-semibold text-slate-700">Created</th>
                        <th className="px-4 py-3 text-right font-semibold text-slate-700">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      <tr className="hover:bg-slate-50">
                        <td className="px-4 py-3 font-medium text-slate-800">Production Integration</td>
                        <td className="px-4 py-3 font-mono text-slate-500 text-xs">sk_live_8f92...a1b2</td>
                        <td className="px-4 py-3 text-slate-500">Oct 12, 2025</td>
                        <td className="px-4 py-3 text-right">
                          <button className="text-blue-600 hover:text-blue-800 font-medium text-xs">Revoke</button>
                        </td>
                      </tr>
                      <tr className="hover:bg-slate-50">
                        <td className="px-4 py-3 font-medium text-slate-800">Testing Environment</td>
                        <td className="px-4 py-3 font-mono text-slate-500 text-xs">sk_test_4c31...9d8e</td>
                        <td className="px-4 py-3 text-slate-500">Nov 04, 2025</td>
                        <td className="px-4 py-3 text-right">
                          <button className="text-blue-600 hover:text-blue-800 font-medium text-xs">Revoke</button>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {activeSettingTab === 'Data Sources' && (
              <div className="space-y-6 w-full">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
                  <p className="text-sm text-slate-600 max-w-2xl leading-relaxed">
                    Business applications InsightAI can read. Connecting an application makes its information available across dashboards and reports.
                  </p>
                  <button className="px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-blue-700 transition shadow-sm flex items-center gap-2 shrink-0">
                    <Plus className="h-4 w-4" /> Connect application
                  </button>
                </div>

                <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 w-full">
                  {/* Card 1: AgentVerse Backend */}
                  <div className="border border-slate-200 bg-white rounded-2xl p-5 flex flex-col justify-between shadow-sm">
                    <div className="flex justify-between items-start mb-4">
                      <div className="flex items-start gap-3">
                        <div className="h-10 w-10 rounded-xl bg-slate-50 flex items-center justify-center border border-slate-200 shrink-0">
                          <Bot className="h-5 w-5 text-slate-600" />
                        </div>
                        <div>
                          <h4 className="font-bold text-slate-800">AgentVerse Backend</h4>
                          <p className="text-xs text-slate-500 mt-0.5">Express + MCP + multi-agent analytics · http://localhost:5000</p>
                        </div>
                      </div>
                      <span className="text-rose-600 text-[10px] font-bold px-2 py-0.5 rounded-full border border-rose-200 bg-rose-50 flex items-center gap-1 shrink-0">
                        Offline
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mb-5 leading-relaxed">
                      Can't reach the AgentVerse backend at http://localhost:5000. Is it running (cd backend && npm run dev)?
                    </p>
                    <button className="w-full py-2 bg-white border border-slate-200 text-slate-700 text-sm font-medium rounded-xl hover:bg-slate-50 transition flex items-center justify-center gap-2">
                      <RefreshCw className="h-4 w-4" /> Re-check connection
                    </button>
                  </div>

                  {/* Card 2: HRMS */}
                  <div className="border border-slate-200 bg-white rounded-2xl p-5 flex flex-col justify-between shadow-sm">
                    <div className="flex justify-between items-start mb-4">
                      <div className="flex items-start gap-3">
                        <div className="h-10 w-10 rounded-xl bg-blue-50 flex items-center justify-center border border-blue-100 shrink-0">
                          <Users className="h-5 w-5 text-blue-600" />
                        </div>
                        <div>
                          <h4 className="font-bold text-slate-800">HRMS</h4>
                          <p className="text-xs text-slate-500 mt-0.5">People and payroll</p>
                        </div>
                      </div>
                      <span className="text-emerald-600 text-[10px] font-bold px-2 py-0.5 rounded-full border border-emerald-200 bg-emerald-50 flex items-center gap-1 shrink-0">
                        <Check className="h-3 w-3" /> Connected
                      </span>
                    </div>
                    <div className="flex items-end justify-between text-xs mb-5">
                      <div className="space-y-1">
                        <p className="text-slate-500">Last schema sync</p>
                        <p className="text-slate-500">Records</p>
                      </div>
                      <div className="space-y-1 text-right font-medium text-slate-700">
                        <p>2 minutes ago</p>
                        <p>224K</p>
                      </div>
                    </div>
                    <button className="w-full py-2 bg-white border border-slate-200 text-slate-700 text-sm font-medium rounded-xl hover:bg-slate-50 transition flex items-center justify-center">
                      Manage
                    </button>
                  </div>

                  {/* Card 3: CRM */}
                  <div className="border border-slate-200 bg-white rounded-2xl p-5 flex flex-col justify-between shadow-sm">
                    <div className="flex justify-between items-start mb-4">
                      <div className="flex items-start gap-3">
                        <div className="h-10 w-10 rounded-xl bg-indigo-50 flex items-center justify-center border border-indigo-100 shrink-0">
                          <Users className="h-5 w-5 text-indigo-600" />
                        </div>
                        <div>
                          <h4 className="font-bold text-slate-800">CRM</h4>
                          <p className="text-xs text-slate-500 mt-0.5">Customer relationships</p>
                        </div>
                      </div>
                      <span className="text-emerald-600 text-[10px] font-bold px-2 py-0.5 rounded-full border border-emerald-200 bg-emerald-50 flex items-center gap-1 shrink-0">
                        <Check className="h-3 w-3" /> Connected
                      </span>
                    </div>
                    <div className="flex items-end justify-between text-xs mb-5">
                      <div className="space-y-1">
                        <p className="text-slate-500">Last schema sync</p>
                        <p className="text-slate-500">Records</p>
                      </div>
                      <div className="space-y-1 text-right font-medium text-slate-700">
                        <p>6 minutes ago</p>
                        <p>348K</p>
                      </div>
                    </div>
                    <button className="w-full py-2 bg-white border border-slate-200 text-slate-700 text-sm font-medium rounded-xl hover:bg-slate-50 transition flex items-center justify-center">
                      Manage
                    </button>
                  </div>

                  {/* Card 4: ERP */}
                  <div className="border border-slate-200 bg-white rounded-2xl p-5 flex flex-col justify-between shadow-sm">
                    <div className="flex justify-between items-start mb-4">
                      <div className="flex items-start gap-3">
                        <div className="h-10 w-10 rounded-xl bg-violet-50 flex items-center justify-center border border-violet-100 shrink-0">
                          <Building2 className="h-5 w-5 text-violet-600" />
                        </div>
                        <div>
                          <h4 className="font-bold text-slate-800">ERP</h4>
                          <p className="text-xs text-slate-500 mt-0.5">Resource planning</p>
                        </div>
                      </div>
                      <span className="text-emerald-600 text-[10px] font-bold px-2 py-0.5 rounded-full border border-emerald-200 bg-emerald-50 flex items-center gap-1 shrink-0">
                        <Check className="h-3 w-3" /> Connected
                      </span>
                    </div>
                    <div className="flex items-end justify-between text-xs mb-5">
                      <div className="space-y-1">
                        <p className="text-slate-500">Last schema sync</p>
                        <p className="text-slate-500">Records</p>
                      </div>
                      <div className="space-y-1 text-right font-medium text-slate-700">
                        <p>11 minutes ago</p>
                        <p>298K</p>
                      </div>
                    </div>
                    <button className="w-full py-2 bg-white border border-slate-200 text-slate-700 text-sm font-medium rounded-xl hover:bg-slate-50 transition flex items-center justify-center">
                      Manage
                    </button>
                  </div>

                  {/* Card 5: E-Commerce */}
                  <div className="border border-slate-200 bg-white rounded-2xl p-5 flex flex-col justify-between shadow-sm">
                    <div className="flex justify-between items-start mb-4">
                      <div className="flex items-start gap-3">
                        <div className="h-10 w-10 rounded-xl bg-sky-50 flex items-center justify-center border border-sky-100 shrink-0">
                          <ShoppingCart className="h-5 w-5 text-sky-600" />
                        </div>
                        <div>
                          <h4 className="font-bold text-slate-800">E-Commerce</h4>
                          <p className="text-xs text-slate-500 mt-0.5">Online storefront</p>
                        </div>
                      </div>
                      <span className="text-amber-600 text-[10px] font-bold px-2 py-0.5 rounded-full border border-amber-200 bg-amber-50 flex items-center gap-1 shrink-0">
                        ... Syncing
                      </span>
                    </div>
                    <div className="flex items-end justify-between text-xs mb-5">
                      <div className="space-y-1">
                        <p className="text-slate-500">Last schema sync</p>
                        <p className="text-slate-500">Records</p>
                      </div>
                      <div className="space-y-1 text-right font-medium text-slate-700">
                        <p>syncing now</p>
                        <p>198K</p>
                      </div>
                    </div>
                    <button className="w-full py-2 bg-white border border-slate-200 text-slate-700 text-sm font-medium rounded-xl hover:bg-slate-50 transition flex items-center justify-center">
                      Manage
                    </button>
                  </div>

                  {/* Card 6: Finance */}
                  <div className="border border-slate-200 bg-white rounded-2xl p-5 flex flex-col justify-between shadow-sm">
                    <div className="flex justify-between items-start mb-4">
                      <div className="flex items-start gap-3">
                        <div className="h-10 w-10 rounded-xl bg-fuchsia-50 flex items-center justify-center border border-fuchsia-100 shrink-0">
                          <Wallet className="h-5 w-5 text-fuchsia-600" />
                        </div>
                        <div>
                          <h4 className="font-bold text-slate-800">Finance</h4>
                          <p className="text-xs text-slate-500 mt-0.5">Ledger and expenses</p>
                        </div>
                      </div>
                      <span className="text-rose-600 text-[10px] font-bold px-2 py-0.5 rounded-full border border-rose-200 bg-rose-50 flex items-center gap-1 shrink-0">
                        ! Error
                      </span>
                    </div>
                    <div className="flex items-end justify-between text-xs mb-5">
                      <div className="space-y-1">
                        <p className="text-slate-500">Last schema sync</p>
                        <p className="text-slate-500">Records</p>
                      </div>
                      <div className="space-y-1 text-right font-medium text-slate-700">
                        <p>3 hours ago</p>
                        <p>112K</p>
                      </div>
                    </div>
                    <button className="w-full py-2 bg-white border border-slate-200 text-slate-700 text-sm font-medium rounded-xl hover:bg-slate-50 transition flex items-center justify-center">
                      Manage
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
          
          {(activeSettingTab === 'Profile' || activeSettingTab === 'Preferences' || activeSettingTab === 'Notifications') && (
            <div className="p-4 bg-slate-50 border-t border-slate-200 flex justify-end gap-3">
              <button className="px-5 py-2 text-sm font-medium text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 transition">
                Cancel
              </button>
              <button className="px-5 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition flex items-center gap-2 shadow-sm">
                <Save className="h-4 w-4" /> Save Changes
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
