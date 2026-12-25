import React, { useMemo, useState } from 'react';
import { ChevronLeft, History, MessageSquare, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { Conversation } from '../services/workspace';

function group(date: string) {
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(date).setHours(0, 0, 0, 0)) / 86_400_000);
  return days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : days <= 7 ? 'Last 7 days' : 'Older';
}

export function ConversationHistory({ items, current, busy, onNew, onOpen, onRename, onDelete }: {
  items: Conversation[]; current?: string; busy: boolean; onNew: () => void;
  onOpen: (id: string) => void; onRename: (id: string, title: string) => void; onDelete: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState('');
  const [editing, setEditing] = useState<{ id: string; title: string } | null>(null);
  const grouped = useMemo(() => {
    const result = new Map<string, Conversation[]>();
    for (const item of items.filter((chat) => chat.title.toLowerCase().includes(filter.toLowerCase().trim()))) {
      const key = group(item.updatedAt);
      result.set(key, [...(result.get(key) ?? []), item]);
    }
    return Array.from(result);
  }, [items, filter]);

  if (!open) return <button onClick={() => setOpen(true)} className="workspace-button mb-4"><History size={16} /> Conversation history</button>;

  return <aside aria-label="Conversation history" className="mb-4 max-h-[65vh] min-w-0 overflow-auto rounded-2xl border border-slate-200 bg-white p-4 xl:sticky xl:top-24 xl:mb-0 xl:w-64 xl:shrink-0">
    <div className="flex items-center justify-between gap-2">
      <h2 className="text-sm font-semibold">Conversation history</h2>
      <button onClick={() => setOpen(false)} aria-label="Collapse history" className="rounded p-1 hover:bg-slate-100"><ChevronLeft size={16} /></button>
    </div>
    <button disabled={busy} onClick={onNew} className="workspace-button mt-3 w-full"><Plus size={16} /> New chat</button>
    <label className="my-3 flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-1"><Search size={15} className="shrink-0 text-slate-500" />
      <input className="w-full min-w-0 bg-transparent py-1 text-sm" aria-label="Search history" placeholder="Search titles" value={filter} onChange={(event) => setFilter(event.target.value)} />
    </label>
    {!grouped.length && <p className="py-2 text-xs text-slate-500">{filter ? 'No matching conversations.' : 'Your conversations will appear here.'}</p>}
    {grouped.map(([date, chats]) => <div key={date} className="mb-3">
      <h3 className="px-2 py-1 text-xs font-semibold text-slate-500">{date}</h3>
      {chats.map((chat) => editing?.id === chat.id ? <form key={chat.id} onSubmit={(event) => {
        event.preventDefault();
        if (editing.title.trim()) { onRename(chat.id, editing.title.trim()); setEditing(null); }
      }} className="space-y-1 py-1">
        <input aria-label="Conversation title" autoFocus className="workspace-input" maxLength={100} value={editing.title} onChange={(event) => setEditing({ id: chat.id, title: event.target.value })} />
        <div className="flex gap-2 text-xs"><button className="workspace-button" type="submit">Save</button><button className="workspace-button" type="button" onClick={() => setEditing(null)}>Cancel</button></div>
      </form> : <div key={chat.id} className={`flex items-center gap-1 rounded-lg px-1 py-1 ${current === chat.id ? 'bg-blue-50' : 'hover:bg-slate-50'}`}>
        <button disabled={busy} aria-current={current === chat.id ? 'true' : undefined} title={chat.title} onClick={() => onOpen(chat.id)} className="flex min-w-0 flex-1 items-center gap-1.5 px-1 py-1 text-left text-xs">
          <MessageSquare size={13} className="shrink-0 text-blue-600" /><span className="truncate">{chat.title}</span>
        </button>
        <button disabled={busy} aria-label={`Rename ${chat.title}`} onClick={() => setEditing({ id: chat.id, title: chat.title })} className="p-1 text-slate-500 hover:text-blue-600"><Pencil size={13} /></button>
        <button disabled={busy} aria-label={`Delete ${chat.title}`} onClick={() => {
          if (window.confirm(`Delete “${chat.title}” and its messages?`)) onDelete(chat.id);
        }} className="p-1 text-slate-500 hover:text-rose-700"><Trash2 size={13} /></button>
      </div>)}
    </div>)}
  </aside>;
}
