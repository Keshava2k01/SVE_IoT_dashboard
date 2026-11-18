import { useEffect, useMemo, useState } from 'react';
import { Check, Search, Square } from 'lucide-react';
import { api } from '../lib/api';
import type { Product, PressSummary } from '../lib/types';
import { ErrorText, Modal } from './ui';

/** Changeover: pick the product the press is now making. Strokes from now on count toward it. */
export function ChangeoverDialog({ press, onClose, onDone }: { press: PressSummary | null; onClose: () => void; onDone: () => void }) {
  const [products, setProducts] = useState<Product[]>([]);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!press) return;
    setQ('');
    setError(null);
    api<Product[]>('/products').then((all) => setProducts(all.filter((p) => p.active))).catch((e) => setError(e.message));
  }, [press]);

  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? products.filter((p) => `${p.partNo} ${p.name} ${p.customer ?? ''}`.toLowerCase().includes(s)) : products;
  }, [products, q]);

  async function choose(productId: number | null) {
    if (!press) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/presses/${press.id}/changeover`, { method: 'POST', body: { productId } });
      onDone();
      onClose();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={!!press} onClose={onClose} title={`Changeover · ${press?.name ?? ''}`}>
      <p className="mb-3 text-sm text-ink2">
        Choose the part now running on this press. Strokes from this moment are counted for it. Earlier production stays with the previous part.
      </p>
      <div className="relative mb-3">
        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
        <input className="input pl-9" placeholder="Search part no or name" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
      </div>
      <ul className="max-h-[45vh] divide-y divide-line overflow-y-auto rounded-lg border border-line">
        {list.map((p) => {
          const current = press?.product?.id === p.id;
          return (
            <li key={p.id}>
              <button
                disabled={busy || current}
                onClick={() => choose(p.id)}
                className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left hover:bg-ink/5 disabled:cursor-default"
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{p.partNo}</span>
                  <span className="block truncate text-xs text-ink2">
                    {p.name} · {p.partsPerStroke}/stroke · target {p.targetPerHour}/h{p.maxSpm ? ` · max ${p.maxSpm} SPM` : ''}
                  </span>
                </span>
                {current && (
                  <span className="flex shrink-0 items-center gap-1 text-xs font-medium text-accent">
                    <Check size={14} /> Running
                  </span>
                )}
              </button>
            </li>
          );
        })}
        {list.length === 0 && <li className="px-3 py-6 text-center text-sm text-muted">No matching products. Add them in Settings.</li>}
      </ul>
      {press?.product && (
        <button className="btn-danger mt-3 w-full" disabled={busy} onClick={() => choose(null)}>
          <Square size={14} /> Stop run (no product)
        </button>
      )}
      <ErrorText error={error} />
    </Modal>
  );
}
