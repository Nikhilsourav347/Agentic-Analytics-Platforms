import React from 'react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
  AreaChart,
  Area,
} from 'recharts';
import { BarChart3, Table as TableIcon } from 'lucide-react';
import { formatAxisTick, formatMetricValue, metricLabel, ValueFormat } from '../utils/format';

interface DynamicChartProps {
  visualization: {
    type: 'line' | 'bar' | 'pie' | 'kpi' | 'area' | 'table';
    title: string;
    xAxis: string;
    yAxis: string;
    format?: ValueFormat;
  };
  data: {
    columns: string[];
    rows: Record<string, any>[];
  };
  hideHeader?: boolean;
  hideBackground?: boolean;
  /** Called with the category label when a bar or slice is clicked (drill-down). */
  onSelect?: (label: string) => void;
}

const COLORS = ['#2563eb', '#059669', '#d97706', '#7c3aed', '#0891b2', '#e11d48', '#ca8a04'];

const CustomTooltip = ({ active, payload, label, metric, format }: any) => {
  if (active && payload && payload.length) {
    return (
      <div className="bg-white p-3 rounded-lg border border-slate-200 text-xs shadow-lg">
        <p className="font-semibold text-slate-800 mb-1">{`${label || ''}`}</p>
        {payload.map((entry: any, index: number) => (
          <div key={`item-${index}`} className="flex items-center space-x-2 text-slate-600">
            <div className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: entry.color }} />
            <span>{entry.name === 'forecast' ? 'Forecast' : metricLabel(entry.name, format) || entry.name}:</span>
            <span className="font-bold text-slate-800">
              {formatMetricValue(entry.value, metric, format)}
            </span>
          </div>
        ))}
      </div>
    );
  }
  return null;
};

export const DynamicChart: React.FC<DynamicChartProps> = ({ visualization, data, hideHeader = false, hideBackground = false, onSelect }) => {
  const { type = 'bar', title = 'Analytics Chart', xAxis = '_id', yAxis = 'revenue', format } = visualization || {};
  const rows = data?.rows || [];
  // Forecast answers carry a "forecast" column: drawn as a dashed continuation of the actual line.
  const hasForecast = rows.some((r) => typeof r.forecast === 'number');
  const select = onSelect
    ? (entry: any) => {
        const label = entry?.payload?.[xAxis] ?? entry?.[xAxis] ?? entry?.name;
        if (typeof label === 'string' && label) onSelect(label);
      }
    : undefined;

  const wrapperClass = hideBackground 
    ? "h-full w-full flex flex-col justify-between"
    : "glass-panel rounded-2xl p-5 min-h-[360px] flex flex-col justify-between hover-lift transition-all duration-300 h-full";

  if (!rows || rows.length === 0) {
    return (
      <div className={hideBackground ? "flex flex-col items-center justify-center h-full text-slate-400" : "glass-panel rounded-2xl p-8 flex flex-col items-center justify-center min-h-[320px] text-slate-400"}>
        <BarChart3 className="h-10 w-10 text-slate-300 mb-2" />
        <p className="text-sm text-slate-500">No visualization data available for this query.</p>
      </div>
    );
  }

  const formatVal = (val: any): string => {
    if (typeof val === 'number') {
      return isNaN(val) ? '0' : val.toLocaleString();
    }
    return String(val ?? '0');
  };

  if (type === 'kpi') {
    const mainVal = rows[0]?.[yAxis] ?? rows[0]?.[data.columns?.[1]] ?? rows[0]?.[data.columns?.[0]] ?? 0;
    const rawLabel = rows[0]?.[xAxis];
    const labelVal = rawLabel === null || rawLabel === undefined || typeof rawLabel === 'object' ? metricLabel(yAxis, format) : rawLabel;

    return (
      <div className={hideBackground ? "flex flex-col justify-between h-full" : "glass-panel rounded-2xl p-6 flex flex-col justify-between h-full min-h-[280px] hover-lift transition-all duration-300"}>
        {!hideHeader && (
          <div>
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">{title}</span>
            <h3 className="text-sm text-slate-600 mt-1">{String(labelVal)}</h3>
          </div>
        )}
        <div className="my-4">
          <div className="text-4xl font-bold text-slate-800 tracking-tight">
            {formatMetricValue(mainVal, yAxis, format)}
          </div>
        </div>
        {!hideHeader && (
          <div className="text-xs text-slate-400 border-t border-slate-100 pt-3">
            Verified via Agentic Analytics
          </div>
        )}
      </div>
    );
  }

  if (type === 'table') {
    const cols = data.columns && data.columns.length > 0 ? data.columns : Object.keys(rows[0] || {});

    return (
      <div className={hideBackground ? "flex flex-col h-full" : "glass-panel rounded-2xl p-5 min-h-[340px] flex flex-col hover-lift transition-all duration-300"}>
        {!hideHeader && (
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
              <TableIcon className="h-4 w-4 text-blue-600" /> {title}
            </h3>
            <span className="text-xs text-slate-500">{rows.length} records</span>
          </div>
        )}
        <div className="overflow-x-auto rounded-xl border border-slate-200 flex-grow">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
              <tr>
                {cols.map((col, idx) => (
                  <th key={idx} className="px-4 py-3 capitalize font-sans tracking-wide">
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {rows.map((row, rIdx) => (
                <tr key={rIdx} className="hover:bg-slate-50 transition">
                  {cols.map((col, cIdx) => (
                    <td key={cIdx} className="px-4 py-3 font-sans">
                      {typeof row[col] === 'object' && row[col] !== null ? Object.values(row[col]).join(' · ') : formatVal(row[col])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  return (
    <div className={wrapperClass}>
      {!hideHeader && (
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-sm font-bold text-slate-800 tracking-wide">{title}</h3>
            <p className="text-xs text-slate-500">
              {metricLabel(yAxis, format)} · {rows.length} {rows.length === 1 ? 'row' : 'rows'}
              {onSelect && (type === 'bar' || type === 'pie') ? ' · Click a bar to drill down' : ''}
              {hasForecast ? ' · Dashed line: estimate' : ''}
            </p>
          </div>
        </div>
      )}

      <div className={`w-full ${hideHeader ? 'h-full' : 'h-[280px] mt-2'}`}>
        <ResponsiveContainer width="100%" height="100%">
          {type === 'line' ? (
            <LineChart data={rows} margin={{ top: 10, right: 20, left: 10, bottom: 20 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
              <XAxis dataKey={xAxis} stroke="#94a3b8" fontSize={11} tickLine={false} axisLine={{ stroke: '#e2e8f0' }} />
              <YAxis
                stroke="#94a3b8"
                fontSize={11}
                tickLine={false}
                axisLine={false}
                tickFormatter={(v) => formatAxisTick(v, yAxis, format)}
              />
              <Tooltip content={<CustomTooltip metric={yAxis} format={format} />} />
              <Line
                type="monotone"
                dataKey={yAxis}
                stroke="#2563eb"
                strokeWidth={3}
                dot={false}
                activeDot={{ r: 6, fill: '#2563eb', stroke: '#fff', strokeWidth: 2 }}
              />
              {hasForecast && (
                <Line
                  type="linear"
                  dataKey="forecast"
                  name="forecast"
                  stroke="#d97706"
                  strokeWidth={3}
                  strokeDasharray="6 4"
                  dot={{ r: 4, fill: '#d97706' }}
                  connectNulls
                />
              )}
            </LineChart>
          ) : type === 'area' ? (
            <AreaChart data={rows} margin={{ top: 10, right: 20, left: 10, bottom: 20 }}>
              <defs>
                <linearGradient id="areaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#2563eb" stopOpacity={0.2} />
                  <stop offset="95%" stopColor="#2563eb" stopOpacity={0.0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
              <XAxis dataKey={xAxis} stroke="#94a3b8" fontSize={11} tickLine={false} axisLine={{ stroke: '#e2e8f0' }} />
              <YAxis
                stroke="#94a3b8"
                fontSize={11}
                tickLine={false}
                axisLine={false}
                tickFormatter={(v) => formatAxisTick(v, yAxis, format)}
              />
              <Tooltip content={<CustomTooltip metric={yAxis} format={format} />} />
              <Area type="monotone" dataKey={yAxis} stroke="#2563eb" strokeWidth={2} fillOpacity={1} fill="url(#areaGrad)" />
            </AreaChart>
          ) : type === 'pie' ? (
            <PieChart>
              <Tooltip content={<CustomTooltip metric={yAxis} format={format} />} />
              <Legend verticalAlign="bottom" height={36} wrapperStyle={{ fontSize: '11px', color: '#64748b' }} iconType="circle" />
              <Pie
                data={rows}
                dataKey={yAxis}
                nameKey={xAxis}
                cx="50%"
                cy="50%"
                outerRadius={90}
                innerRadius={50}
                paddingAngle={2}
                stroke="none"
                onClick={select}
                cursor={select ? 'pointer' : undefined}
              >
                {rows.map((_, index) => (
                  <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                ))}
              </Pie>
            </PieChart>
          ) : (
            <BarChart data={rows} margin={{ top: 10, right: 20, left: 10, bottom: 20 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
              <XAxis dataKey={xAxis} stroke="#94a3b8" fontSize={11} tickLine={false} axisLine={{ stroke: '#e2e8f0' }} />
              <YAxis
                stroke="#94a3b8"
                fontSize={11}
                tickLine={false}
                axisLine={false}
                tickFormatter={(v) => formatAxisTick(v, yAxis, format)}
              />
              <Tooltip content={<CustomTooltip metric={yAxis} format={format} />} />
              <Bar dataKey={yAxis} fill="#2563eb" radius={[4, 4, 0, 0]} maxBarSize={40} onClick={select} cursor={select ? 'pointer' : undefined}>
                {rows.map((_, index) => (
                  <Cell key={`bar-${index}`} fill={COLORS[index % COLORS.length]} />
                ))}
              </Bar>
            </BarChart>
          )}
        </ResponsiveContainer>
      </div>
    </div>
  );
};
