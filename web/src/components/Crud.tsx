import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { ErrorText, Modal } from './ui';

export type Field<T> = {
  key: keyof T & string;
  label: string;
  type?: 'text' | 'number' | 'time' | 'password' | 'select' | 'checkbox';
  options?: { value: string; label: string }[];
  required?: boolean;
  placeholder?: string;
  hint?: string;
  /** Only shown when creating (e.g. password). */
  createOnly?: boolean;
};

export type Column<T> = { label: string; render: (row: T) => ReactNode; right?: boolean };

/** A list + add/edit dialog for one REST resource (GET/POST/PUT/DELETE on `endpoint`). */
export function CrudSection<T extends { id: number }>({
  title,
  description,
  endpoint,
  columns,
  fields,
  empty,
  defaults,
  toBody,
  deleteLabel = 'Delete',
}: {
  title: string;
  description?: ReactNode;
  endpoint: string;
  columns: Column<T>[];
  fields: Field<T>[];
  empty: string;
  defaults: Partial<T>;
  toBody?: (v: Record<string, any>) => Record<string, any>;
  deleteLabel?: string;
}) {
  const [rows, setRows] = useState<T[]>([]);
  const [editing, setEditing] = useState<{ row: T | null; values: Record<string, any> } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => api<T[]>(endpoint).then(setRows).catch((e) => setListError(e.message)), [endpoint]);
  useEffect(() => {
    load();
  }, [load]);

  const save = async () => {
    if (!editing) return;
    setBusy(true);
    setError(null);
    const values = { ...editing.values };
    for (const f of fields) {
      if (f.type === 'number') values[f.key] = values[f.key] === '' || values[f.key] === null || values[f.key] === undefined ? null : Number(values[f.key]);
      if ((f.type === 'text' || !f.type) && values[f.key] === '') values[f.key] = null;
      if (f.type === 'password' && !values[f.key]) delete values[f.key];
    }
    const body = toBody ? toBody(values) : values;
    try {
      if (editing.row) await api(`${endpoint}/${editing.row.id}`, { method: 'PUT', body });
      else await api(endpoint, { method: 'POST', body });
      setEditing(null);
      load();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (row: T) => {
    if (!confirm(`${deleteLabel} this item?`)) return;
    try {
      await api(`${endpoint}/${row.id}`, { method: 'DELETE' });
      load();
    } catch (e: any) {
      alert(e.message);
    }
  };

  return (
    <section className="card overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-3 p-5">
        <div>
          <h2 className="font-semibold">{title}</h2>
          {description && <p className="mt-0.5 max-w-2xl text-sm text-ink2">{description}</p>}
        </div>
        <button className="btn-primary" onClick={() => { setError(null); setEditing({ row: null, values: { ...defaults } }); }}>
          <Plus size={16} /> Add
        </button>
      </div>
      <ErrorText error={listError} />
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr className="border-y border-line">
              {columns.map((c) => <th key={c.label} className={`th ${c.right ? 'text-right' : ''}`}>{c.label}</th>)}
              <th className="th w-24" />
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((r) => (
              <tr key={r.id} className="hover:bg-ink/[0.025]">
                {columns.map((c) => <td key={c.label} className={`td ${c.right ? 'text-right num' : ''}`}>{c.render(r)}</td>)}
                <td className="td text-right">
                  <button className="btn-ghost h-8 w-8 px-0" onClick={() => { setError(null); setEditing({ row: r, values: { ...r } }); }} aria-label="Edit">
                    <Pencil size={15} />
                  </button>
                  <button className="btn-danger h-8 w-8 px-0" onClick={() => remove(r)} aria-label={deleteLabel}>
                    <Trash2 size={15} />
                  </button>
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={columns.length + 1} className="td py-10 text-center text-muted">{empty}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <Modal open={!!editing} onClose={() => setEditing(null)} title={`${editing?.row ? 'Edit' : 'Add'} ${title.replace(/s$/, '').toLowerCase()}`}>
        {editing && (
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save(); }}>
            {fields
              .filter((f) => !(f.createOnly && editing.row))
              .map((f) => {
                const v = editing.values[f.key];
                const set = (val: any) => setEditing((ed) => ed && { ...ed, values: { ...ed.values, [f.key]: val } });
                if (f.type === 'checkbox') {
                  return (
                    <label key={f.key} className="flex items-center gap-2 text-sm">
                      <input type="checkbox" checked={!!v} onChange={(e) => set(e.target.checked)} className="h-4 w-4 accent-[rgb(var(--accent))]" />
                      {f.label}
                    </label>
                  );
                }
                return (
                  <div key={f.key}>
                    <label className="label" htmlFor={`f-${f.key}`}>{f.label}{f.required && ' *'}</label>
                    {f.type === 'select' ? (
                      <select id={`f-${f.key}`} className="input" value={v ?? ''} onChange={(e) => set(e.target.value)} required={f.required}>
                        {f.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                      </select>
                    ) : (
                      <input
                        id={`f-${f.key}`}
                        className="input"
                        type={f.type ?? 'text'}
                        value={v ?? ''}
                        placeholder={f.placeholder}
                        required={f.required}
                        min={f.type === 'number' ? 0 : undefined}
                        onChange={(e) => set(e.target.value)}
                      />
                    )}
                    {f.hint && <p className="mt-1 text-xs text-muted">{f.hint}</p>}
                  </div>
                );
              })}
            <ErrorText error={error} />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="btn-ghost" onClick={() => setEditing(null)}>Cancel</button>
              <button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
            </div>
          </form>
        )}
      </Modal>
    </section>
  );
}
