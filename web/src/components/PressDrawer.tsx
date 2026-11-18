import { useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowLeftRight, Cpu, RotateCcw, X } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import type { CountReset, PressSummary, Summary } from '../lib/types';
import type { ResetAvailability } from '../lib/reset';
import { ago, compact, dateTimeOf, duration, fmt, timeOf } from '../lib/format';
import { StatusBadge, useCssColors } from './ui';
import { OVER_MAX_HINT, oeeHint } from '../lib/oee';

type Detail = {
  runs: { id: number; startedAt: string; endedAt: string | null; startedBy: string | null; partNo: string; productName: string; strokes: number; parts: number }[];
  series: { t: string; strokes: number; parts: number }[];
  resets: CountReset[];
};

/** Side panel for one press: 5-minute production chart and the runs (products) in the period. */
export function PressDrawer({
  press,
  oee,
  win,
  onClose,
  canChange,
  onChangeover,
  reset,
  onReset,
}: {
  press: PressSummary | null;
  oee: number | null;
  win: Summary['window'];
  onClose: () => void;
  canChange: boolean;
  onChangeover: (p: PressSummary) => void;
  reset: ResetAvailability;
  onReset: (p: PressSummary) => void;
}) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const { can } = useAuth();
  const isAdmin = can('admin');
  const [reloadKey, setReloadKey] = useState(0);
  const [undoError, setUndoError] = useState<string | null>(null);
  const [undoing, setUndoing] = useState<number | null>(null);

  /** Admin-only rollback of a reset (e.g. a supervisor's mistake). */
  async function undo(r: CountReset) {
    if (!confirm(`Undo this reset?

The ${fmt(r.strokes)} strokes (${fmt(r.parts)} parts) it removed will count again.`)) return;
    setUndoing(r.id);
    setUndoError(null);
    try {
      await api(`/resets/${r.id}/undo`, { method: 'POST' });
      setReloadKey((k) => k + 1); // the dashboard itself refetches via the socket "config" event
    } catch (e: any) {
      setUndoError(e.message);
    } finally {
      setUndoing(null);
    }
  }
  const [accent, grid, axis] = useCssColors(['--s1', '--grid', '--axis']);

  useEffect(() => {
    if (!press) return;
    setDetail(null);
    const load = () =>
      api<Detail>(`/presses/${press.id}/detail?from=${encodeURIComponent(win.from)}&to=${encodeURIComponent(win.to)}`).then(setDetail).catch(() => {});
    load();
    const t = setInterval(load, 30_000);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', esc);
    return () => {
      clearInterval(t);
      window.removeEventListener('keydown', esc);
    };
  }, [press?.id, win.from, win.to, press?.product?.id, press?.reset.strokes === 0, reloadKey]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!press) return null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/30" onMouseDown={onClose}>
      <aside
        className="flex h-full w-full max-w-xl flex-col overflow-y-auto border-l border-line bg-page shadow-pop"
        onMouseDown={(e) => e.stopPropagation()}
        aria-label={`${press.name} details`}
      >
        <header className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-line bg-page/95 px-5 py-4 backdrop-blur">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-xl font-semibold">{press.name}</h2>
              <StatusBadge status={press.status} />
            </div>
            <p className="text-sm text-muted">
              {[press.line, press.tonnage ? `${press.tonnage} T` : null, win.label].filter(Boolean).join(' · ')}
            </p>
          </div>
          <button className="btn-ghost h-9 w-9 px-0" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </header>

        <div className="space-y-4 p-5">
          <div className="card flex items-center justify-between gap-3 p-4">
            <div className="min-w-0">
              <p className="text-xs text-muted">Now running</p>
              <p className="truncate font-semibold">{press.product ? `${press.product.partNo} · ${press.product.name}` : 'No product selected'}</p>
              {press.run && <p className="text-xs text-ink2">for {duration(press.run.startedAt)} (since {timeOf(press.run.startedAt)})</p>}
            </div>
            <div className="flex shrink-0 gap-2">
              {reset.allowed && (
                <button className="btn-outline text-bad" onClick={() => onReset(press)}>
                  <RotateCcw size={15} /> Reset{reset.minutesLeft !== null && <span className="text-muted num">· {reset.minutesLeft}m</span>}
                </button>
              )}
              {canChange && (
                <button className="btn-outline" onClick={() => onChangeover(press)}>
                  <ArrowLeftRight size={15} /> Change
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              ['Parts', fmt(press.parts)],
              ['Strokes', fmt(press.strokes)],
              ['Strokes/min', String(press.spm)],
              ['OEE', oee === null ? '–' : `${oee.toFixed(1)}%`],
            ].map(([l, v]) => (
              <div key={l} className="card p-3">
                <p className="text-xs text-muted">{l}</p>
                <p className="text-xl font-semibold">{v}</p>
              </div>
            ))}
          </div>
          <p className="-mt-2 text-xs text-muted">
            {oee === null
              ? oeeHint(press)
              : oee > 100
                ? OVER_MAX_HINT
                : `Max speed ${press.product?.maxSpm ?? '–'} strokes/min for ${press.product?.partNo ?? 'the last part'}. OEE counts all elapsed time, including stops.`}
          </p>

          <section className="card p-4">
            <h3 className="text-sm font-semibold">Parts per 5 minutes</h3>
            <div className="mt-3 h-48">
              {detail && detail.series.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={detail.series} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
                    <CartesianGrid vertical={false} stroke={grid} />
                    <XAxis dataKey="t" tickFormatter={timeOf} tick={{ fill: axis, fontSize: 11 }} axisLine={{ stroke: grid }} tickLine={false} minTickGap={24} />
                    <YAxis tickFormatter={compact} tick={{ fill: axis, fontSize: 11 }} axisLine={false} tickLine={false} width={40} />
                    <Tooltip
                      cursor={{ fill: 'rgb(var(--ink) / 0.05)' }}
                      content={({ active, payload }) =>
                        active && payload?.length ? (
                          <div className="rounded-lg border border-line bg-raised px-3 py-2 text-xs shadow-pop">
                            <p className="font-semibold">{timeOf(payload[0].payload.t)}</p>
                            <p className="text-ink2">
                              {fmt(payload[0].payload.parts)} parts · {fmt(payload[0].payload.strokes)} strokes
                            </p>
                          </div>
                        ) : null
                      }
                    />
                    <Bar dataKey="parts" fill={accent} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <p className="grid h-full place-items-center text-sm text-muted">{detail ? 'No strokes in this period.' : 'Loading…'}</p>
              )}
            </div>
          </section>

          <section className="card overflow-hidden">
            <h3 className="px-4 pt-4 text-sm font-semibold">Runs in this period</h3>
            <table className="mt-2 w-full">
              <thead>
                <tr className="border-y border-line">
                  <th className="th">Part</th>
                  <th className="th">Time</th>
                  <th className="th text-right">Parts</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {detail?.runs.map((r) => (
                  <tr key={r.id}>
                    <td className="td">
                      <p className="font-medium">{r.partNo}</p>
                      <p className="text-xs text-muted">{r.productName}</p>
                    </td>
                    <td className="td text-xs text-ink2">
                      {dateTimeOf(r.startedAt)} → {r.endedAt ? timeOf(r.endedAt) : 'now'}
                      {r.startedBy && <span className="block text-muted">by {r.startedBy}</span>}
                    </td>
                    <td className="td text-right font-semibold num">{fmt(r.parts)}</td>
                  </tr>
                ))}
                {detail && detail.runs.length === 0 && (
                  <tr>
                    <td colSpan={3} className="td py-6 text-center text-muted">No runs in this period.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </section>

          {detail && detail.resets.length > 0 && (
            <section className="card overflow-hidden">
              <h3 className="px-4 pt-4 text-sm font-semibold">Count resets in this period</h3>
              <ul className="mt-2 divide-y divide-line border-t border-line">
                {detail.resets.map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                    <span className="flex items-center gap-2">
                      <RotateCcw size={14} className="text-muted" />
                      <span>
                        {timeOf(r.to)} · <span className="text-ink2">by {r.resetBy}</span>
                        <span className="block text-xs text-muted">counted since {timeOf(r.from)}</span>
                        {r.undoneAt && (
                          <span className="block text-xs font-medium text-ink2">
                            Undone by {r.undoneBy} at {timeOf(r.undoneAt)}
                          </span>
                        )}
                      </span>
                    </span>
                    <span className="flex items-center gap-3">
                      <span className={`text-right num ${r.undoneAt ? 'text-muted line-through' : ''}`}>
                        <span className="font-semibold">−{fmt(r.strokes)}</span> <span className="text-xs text-muted">strokes</span>
                        <span className="block text-xs text-muted">−{fmt(r.parts)} parts</span>
                      </span>
                      {isAdmin && !r.undoneAt && (
                        <button className="btn-outline h-8 px-2 text-xs" onClick={() => undo(r)} disabled={undoing !== null} title="Undo this reset: the removed strokes count again">
                          {undoing === r.id ? 'Undoing…' : 'Undo'}
                        </button>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
              {undoError && <p className="mx-4 mb-3 rounded-lg bg-bad/10 px-3 py-2 text-sm text-bad">{undoError}</p>}
            </section>
          )}

          {press.device && (
            <section className="card flex items-center gap-3 p-4 text-sm">
              <Cpu size={18} className="text-muted" />
              <div className="min-w-0 flex-1">
                <p className="font-medium">{press.device.name || press.device.id}</p>
                <p className="text-xs text-muted">
                  {press.device.id} · fw {press.device.fw ?? '?'} · WiFi {press.device.rssi ?? '?'} dBm · seen {ago(press.device.lastSeen)}
                </p>
              </div>
            </section>
          )}
        </div>
      </aside>
    </div>
  );
}
