import React, { useState } from 'react';
import { ArrowLeft, GripHorizontal, MoreHorizontal, Download, Pin } from 'lucide-react';
import { ResponsiveContainer, AreaChart, Area, BarChart, Bar, XAxis, Tooltip } from 'recharts';

interface DashboardDetailViewProps {
  setActiveTab: (tab: string) => void;
}

export const DashboardDetailView: React.FC<DashboardDetailViewProps> = ({ setActiveTab }) => {
  const [draggedIdx, setDraggedIdx] = useState<number | null>(null);
  
  // 4 mock charts for the detail view
  const [panels, setPanels] = useState([
    { id: '1', title: 'Q3 Revenue Trajectory', type: 'area' },
    { id: '2', title: 'Headcount by Region', type: 'bar' },
    { id: '3', title: 'Marketing Spend vs ROI', type: 'area' },
    { id: '4', title: 'Customer Churn Rate', type: 'bar' }
  ]);

  const handleDragStart = (e: React.DragEvent, index: number) => {
    setDraggedIdx(index);
    // Add visual feedback to the dragged element
    e.currentTarget.classList.add('opacity-50', 'scale-95');
  };

  const handleDragEnd = (e: React.DragEvent) => {
    e.currentTarget.classList.remove('opacity-50', 'scale-95');
    setDraggedIdx(null);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault(); // allow drop
  };

  const handleDrop = (e: React.DragEvent, dropIndex: number) => {
    e.preventDefault();
    if (draggedIdx === null || draggedIdx === dropIndex) return;
    
    // Swap the panels
    const newPanels = [...panels];
    const temp = newPanels[draggedIdx];
    newPanels[draggedIdx] = newPanels[dropIndex];
    newPanels[dropIndex] = temp;
    setPanels(newPanels);
  };

  return (
    <div className="animate-fade-in">
      <div className="mb-6">
        <button 
          onClick={() => setActiveTab('Saved Dashboards')}
          className="flex items-center gap-2 text-sm font-medium text-slate-500 hover:text-slate-800 transition mb-4"
        >
          <ArrowLeft className="h-4 w-4" /> All dashboards
        </button>
        <h2 className="text-2xl font-bold text-slate-800 tracking-tight">Executive Management Overview</h2>
        <p className="text-slate-500 mt-1">Key metrics across all departments filtered for executive visibility.</p>
        <p className="text-xs text-blue-600 mt-3 font-medium flex items-center gap-1.5">
          <GripHorizontal className="h-3.5 w-3.5" /> Drag and drop panels to reorder your view.
        </p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {panels.map((panel, index) => (
          <div 
            key={panel.id}
            draggable
            onDragStart={(e) => handleDragStart(e, index)}
            onDragEnd={handleDragEnd}
            onDragOver={handleDragOver}
            onDrop={(e) => handleDrop(e, index)}
            className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm flex flex-col cursor-grab active:cursor-grabbing relative group transition-all"
          >
            {/* Grip handle visible on hover for xl screens */}
            <div className="hidden xl:flex absolute top-4 left-4 h-6 w-6 items-center justify-center text-slate-300 opacity-0 group-hover:opacity-100 transition cursor-grab active:cursor-grabbing">
              <GripHorizontal className="h-5 w-5" />
            </div>

            <div className="flex justify-between items-start mb-6 xl:pl-8">
              <div>
                <h3 className="font-bold text-slate-800">{panel.title}</h3>
                <p className="text-xs text-slate-500">Live data · Updated just now</p>
              </div>
              <div className="flex items-center gap-1">
                <button className="text-slate-400 hover:bg-slate-50 p-1.5 rounded-lg"><Pin className="h-4 w-4" /></button>
                <button className="text-slate-400 hover:bg-slate-50 p-1.5 rounded-lg"><Download className="h-4 w-4" /></button>
                <button className="text-slate-400 hover:bg-slate-50 p-1.5 rounded-lg"><MoreHorizontal className="h-4 w-4" /></button>
              </div>
            </div>

            <div className="flex-grow h-[250px] pointer-events-none">
              <ResponsiveContainer width="100%" height="100%">
                {panel.type === 'area' ? (
                  <AreaChart data={[{v: 40}, {v: 30}, {v: 45}, {v: 60}, {v: 55}, {v: 75}, {v: 90}]}>
                    <defs>
                      <linearGradient id={`color-${panel.id}`} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.2}/>
                        <stop offset="95%" stopColor="#3b82f6" stopOpacity={0}/>
                      </linearGradient>
                    </defs>
                    <Area type="monotone" dataKey="v" stroke="#3b82f6" fillOpacity={1} fill={`url(#color-${panel.id})`} strokeWidth={2} />
                  </AreaChart>
                ) : (
                  <BarChart data={[{name: 'A', val: 40}, {name: 'B', val: 30}, {name: 'C', val: 45}, {name: 'D', val: 60}, {name: 'E', val: 55}]} margin={{top: 10, right: 10, left: -20, bottom: 0}}>
                    <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{fontSize: 12, fill: '#64748b'}} />
                    <Tooltip cursor={{fill: '#f1f5f9'}} />
                    <Bar dataKey="val" fill="#8b5cf6" radius={[4, 4, 0, 0]} barSize={40} />
                  </BarChart>
                )}
              </ResponsiveContainer>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
