import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Database, FileUp, FolderOpen, Loader2, Trash2, UploadCloud } from 'lucide-react';
import { activateDataset, api, DatasetPreview, DatasetSummary, deleteDataset, fetchDatasetPreview, fetchDatasets, loadSamples } from '../services/api';
import { importFiles, ImportFile, message, User } from '../services/workspace';

async function readDroppedFiles(transfer: DataTransfer): Promise<ImportFile[]> {
  const entries = Array.from(transfer.items).map((item) => item.webkitGetAsEntry()).filter((entry): entry is FileSystemEntry => !!entry);
  if (!entries.length) return Array.from(transfer.files, (file) => ({ file, path: file.name }));
  const files: ImportFile[] = [];
  async function visit(entry: FileSystemEntry, depth: number) {
    if (depth > 12 || files.length >= 20) throw new Error('Choose a folder with up to 20 files and 12 nested levels.');
    if (entry.isFile) {
      const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));
      files.push({ file, path: entry.fullPath.replace(/^\//, '') });
    } else if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      for (;;) {
        const page = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
        if (!page.length) return;
        for (const child of page) await visit(child, depth + 1);
      }
    }
  }
  for (const entry of entries) await visit(entry, 0);
  return files;
}

export function DataView({ user, analysisBusy, onActiveChanged }: {
  user: User; analysisBusy: boolean; onActiveChanged: (dataset: DatasetSummary | null) => void;
}) {
  const [datasets, setDatasets] = useState<DatasetSummary[]>([]);
  const [preview, setPreview] = useState<{ title: string; data: DatasetPreview } | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [progress, setProgress] = useState<number>();
  const filePicker = useRef<HTMLInputElement>(null);
  const folderPicker = useRef<HTMLInputElement>(null);
  const previewPanel = useRef<HTMLElement>(null);
  const manages = user.role === 'ADMIN' || (user.role === 'TEAM_LEADER' && !!user.teamId);
  const disabled = busy || analysisBusy;
  const refresh = async () => { const data = await fetchDatasets(); setDatasets(data); return data; };
  useEffect(() => { void refresh().catch((err) => setError(message(err))); }, []);
  useEffect(() => { folderPicker.current?.setAttribute('webkitdirectory', ''); }, [manages]);
  useEffect(() => { previewPanel.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [preview]);

  async function perform(action: () => Promise<unknown>) {
    setBusy(true); setError(''); setNotice('');
    try { await action(); } catch (err) { setError(message(err)); } finally { setBusy(false); }
  }
  async function upload(getItems: () => Promise<ImportFile[]>) {
    if (!manages || disabled) return;
    await perform(async () => {
      setProgress(0);
      try {
        const items = await getItems();
        const results = await importFiles(items, setProgress);
        const finished = results.filter((result) => result.dataset);
        await refresh();
        setNotice(finished.length ? `Imported ${finished.length} of ${items.length} files into MongoDB.` : '');
        setError(results.filter((result) => result.error).map((result) => `${result.path} — ${result.error}`).join('\n'));
      } finally { setProgress(undefined); }
    });
  }
  function choose(input: HTMLInputElement) {
    const entries = Array.from(input.files ?? [], (file) => ({ file, path: file.webkitRelativePath || file.name }));
    input.value = '';
    if (entries.length) void upload(async () => entries);
  }
  function drop(event: React.DragEvent) {
    event.preventDefault(); setDragging(false);
    const files = readDroppedFiles(event.dataTransfer);
    if (!disabled) void upload(() => files);
    else void files.catch(() => undefined);
  }
  async function remove(id: string, folder?: string) {
    if (!window.confirm(folder ? 'Delete the imported datasets in this folder batch?' : 'Delete this imported dataset?')) return;
    await perform(async () => {
      if (folder) await api.delete('/api/datasets/folders/' + id, { params: { folder } });
      else await deleteDataset(id);
      setPreview(null);
      const list = await refresh();
      onActiveChanged(list.find((dataset) => dataset.active) ?? null);
    });
  }
  const folders = [...new Map(datasets.flatMap(({ importFile }) => {
    if (!importFile?.path.includes('/')) return [];
    const name = importFile.path.split('/')[0];
    return [[importFile.batchId + '/' + name, { id: importFile.batchId, name }] as const];
  })).values()];

  return <div className="mx-auto max-w-6xl space-y-5">
    <section className="workspace-panel flex flex-wrap items-center justify-between gap-4">
      <div><h2 className="flex items-center gap-2 text-lg font-semibold"><Database size={19} className="text-blue-600" /> Database connection</h2>
        <p className="mt-1 text-sm text-slate-500">Browse local datasets and any MongoDB Atlas collections configured by your administrator.</p></div>
      {user.role === 'ADMIN' && <button disabled={disabled} className="workspace-button" onClick={() => void perform(async () => {
        const result = await loadSamples(); await refresh(); setNotice(`${result.length} sample datasets are available.`);
      })}>Load sample datasets</button>}
    </section>
    <section className="workspace-panel">
      <h2 className="text-lg font-semibold">Files &amp; Folders</h2>
      {manages ? <div onDragOver={(event) => { event.preventDefault(); if (!disabled) setDragging(true); }}
        onDragLeave={() => setDragging(false)} onDrop={drop}
        className={`mt-4 rounded-2xl border-2 border-dashed p-6 text-center transition ${dragging ? 'border-blue-600 bg-blue-50' : 'border-slate-200 bg-slate-50'}`}>
        <UploadCloud className="mx-auto mb-3 text-blue-600" size={26} />
        <p className="font-medium">Drop your files or a folder here</p>
        <p className="mt-1 text-xs text-slate-500">CSV, JSON or XLSX · up to 5 MB per file and 25 MB per batch</p>
        <input type="file" ref={filePicker} multiple accept=".csv,.json,.xlsx" hidden onChange={(e) => choose(e.currentTarget)} />
        <input type="file" ref={folderPicker} multiple hidden onChange={(e) => choose(e.currentTarget)} />
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          <button disabled={disabled} className="workspace-button" onClick={() => filePicker.current?.click()}><FileUp size={16} /> Add files</button>
          <button disabled={disabled} className="workspace-button" onClick={() => folderPicker.current?.click()}><FolderOpen size={16} /> Add folder</button>
        </div>
        {progress !== undefined && <div className="mx-auto mt-4 max-w-xs text-xs text-slate-600" role="status">
          <progress max={100} value={progress} className="w-full" aria-label="Upload progress" />
          {progress >= 95 ? 'Validating and importing files…' : `Upload ${progress}%`}
        </div>}
      </div> : <p className="mt-2 text-sm text-slate-500">Preview and analyze datasets assigned to your account.</p>}
      {notice && <p role="status" className="mt-4 text-sm text-emerald-700">{notice}</p>}
      {error && <p role="alert" className="mt-4 whitespace-pre-wrap rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      {manages && folders.length > 0 && <div className="mt-4 flex flex-wrap gap-2">{folders.map(({ id, name }) => <button key={id + '/' + name}
        disabled={disabled} className="workspace-button" title="Delete imported folder batch" onClick={() => remove(id, name)}><FolderOpen size={15} /> {name} <Trash2 size={13} /></button>)}</div>}
    </section>
    <section aria-label="Available datasets" className="grid gap-4 sm:grid-cols-2">
      {!datasets.length && <p className="col-span-full rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-500">No datasets are available to this account.</p>}
      {datasets.map((dataset) => <article key={dataset.id} className={`workspace-panel space-y-3 ${dataset.active ? 'ring-2 ring-blue-500/25' : ''}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-semibold">{dataset.title}</h3>
            {dataset.source === 'atlas' && <p className="mt-0.5 text-xs text-slate-500">MongoDB Atlas · Read-only</p>}
          </div>
          {dataset.active ? <span className="inline-flex items-center gap-1 text-xs font-medium text-blue-700"><CheckCircle2 size={15} /> Active</span> :
            <button disabled={disabled} className="workspace-button" onClick={() => void perform(async () => {
              const next = await activateDataset(dataset.id); await refresh(); onActiveChanged(next);
            })}>Use this data</button>}
        </div>
        <p className="break-all text-xs text-slate-500">{dataset.importFile?.path ?? dataset.description}</p>
        <p className="text-xs text-slate-600">{dataset.source === 'atlas' ? dataset.metrics.join(', ') :
          `${dataset.rows?.toLocaleString() ?? '—'} rows · ${dataset.metrics.join(', ')}`}</p>
        <div className="flex items-center gap-3">
          <button disabled={disabled} className="text-sm font-medium text-blue-600 hover:underline" onClick={() => void perform(async () => {
            setPreview({ title: dataset.title, data: await fetchDatasetPreview(dataset.id) });
          })}>Preview &amp; schema</button>
          {manages && dataset.source === 'upload' && <button disabled={disabled} className="ml-auto text-xs font-medium text-rose-700"
            onClick={() => remove(dataset.id)} aria-label={`Delete ${dataset.title}`}><Trash2 size={16} /></button>}
        </div>
      </article>)}
    </section>
    {busy && progress === undefined && <p role="status" className="flex items-center gap-2 text-sm text-slate-600"><Loader2 size={16} className="animate-spin" /> Updating datasets</p>}
    {preview && <section ref={previewPanel} aria-label="Dataset preview" className="workspace-panel">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">{preview.title} preview</h3>
        <button className="workspace-button" onClick={() => setPreview(null)}>Close preview</button></div>
      <div className="overflow-x-auto"><table className="w-full text-left text-sm">
        <thead><tr>{preview.data.fields.map((field) => <th key={field.name} scope="col" className="whitespace-nowrap bg-slate-50 p-3">
          {field.label ?? field.name}<span className="block text-xs font-normal text-slate-500">{field.type} · {field.role}</span></th>)}</tr></thead>
        <tbody>{preview.data.rows.map((row, index) => <tr key={index} className="border-t border-slate-100">
          {preview.data.fields.map((field) => <td key={field.name} className="max-w-60 truncate p-3">{field.type === 'date' ? String(row[field.name] ?? '—').slice(0, 10) : String(row[field.name] ?? '—')}</td>)}
        </tr>)}</tbody>
      </table></div>
    </section>}
  </div>;
}
