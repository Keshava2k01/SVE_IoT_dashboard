import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Table2, BarChart3 } from 'lucide-react';
import type { Summary } from '../lib/types';
import { compact, fmt, timeOf } from '../lib/format';
import { SERIES_VARS } from '../lib/theme';
import { useCssColors } from './ui';

const MAX_SERIES = 7; // 7 named + "Other" = 8 fixed palette slots

type Series = { key: string; label: string; total: number };

export function HourlyChart({ s }: { s: Summary }) {
  const [by, setBy] = useState<'press' | 'product'>('press');
  const [asTable, setAsTable] = useState(false);
  const cols = useCssColors([...SERIES_VARS, '--s-other', '--grid', '--axis']);
  const palette = cols.slice(0, 8);
  const otherColor = cols[8];
  const grid = cols[9];
  const axis = cols[10];
  const surface = `rgb(${getComputedStyle(document.documentElement).getPropertyValue('--surface').trim().split(' ').join(',')})`;

  const { rows, series } = useMemo(() => {
    const fromMs = new Date(s.window.from).getTime();
    const endMs = Math.min(new Date(s.window.to).getTime(), Date.now());
    const nHours = Math.max(1, Math.ceil((endMs - fromMs) / 3_600_000));

    const pressName = new Map(s.presses.map((p) => [p.id, p.name]));
    const productName = new Map(s.products.map((p) => [p.id, p.partNo]));
    const keyOf = (r: Summary['hourly'][number]) => (by === 'press' ? `p${r.pressId}` : `x${r.productId ?? 0}`);
    const labelOf = (r: Summary['hourly'][number]) =>
      by === 'press' ? pressName.get(r.pressId) ?? `#${r.pressId}` : r.productId ? productName.get(r.productId) ?? `#${r.productId}` : 'No product';

    const totals = new Map<string, Series>();
    for (const r of s.hourly) {
      const k = keyOf(r);
      const t = totals.get(k) ?? { key: k, label: labelOf(r), total: 0 };
      t.total += r.parts;
      totals.set(k, t);
    }
    const ranked = [...totals.values()].sort((a, b) => b.total - a.total);
    // Top series by volume, then ordered by name so a series keeps its color while it stays in the top group.
    const named = ranked.slice(0, ranked.length > MAX_SERIES + 1 ? MAX_SERIES : MAX_SERIES + 1).sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
    const namedKeys = new Set(named.map((x) => x.key));
    const hasOther = ranked.length > named.length;
    const series: Series[] = [...named, ...(hasOther ? [{ key: 'other', label: 'Other', total: ranked.filter((x) => !namedKeys.has(x.key)).reduce((a, x) => a + x.total, 0) }] : [])];

    const rows = Array.from({ length: nHours }, (_, i) => {
      const row: Record<string, number | string> = { t: new Date(fromMs + i * 3_600_000).toISOString(), total: 0 };
      for (const se of series) row[se.key] = 0;
      return row;
    });
    for (const r of s.hourly) {
      const i = Math.min(nHours - 1, Math.max(0, Math.floor((new Date(r.hour).getTime() - fromMs + 1000) / 3_600_000)));
      const k = namedKeys.has(keyOf(r)) ? keyOf(r) : 'other';
      rows[i][k] = (rows[i][k] as number) + r.parts;
      rows[i].total = (rows[i].total as number) + r.parts;
    }
    return { rows, series };
  }, [s, by]);

  const colorOf = (key: string, i: number) => (key === 'other' ? otherColor : palette[i]);

  return (
    <section className="card p-5" aria-labelledby="hourly-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="hourly-title" className="font-semibold">Parts per hour</h2>
          <p className="text-sm text-muted">Stacked by {by}</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex rounded-lg border border-line p-0.5" role="group" aria-label="Group by">
            {(['press', 'product'] as const).map((k) => (
              <button key={k} onClick={() => setBy(k)} className={`h-8 rounded-md px-3 text-sm capitalize ${by === k ? 'bg-ink/10 font-medium text-ink' : 'text-ink2 hover:text-ink'}`}>
                {k}
              </button>
            ))}
          </div>
          <button className="btn-ghost h-9 w-9 px-0" onClick={() => setAsTable((v) => !v)} aria-label={asTable ? 'Show chart' : 'Show table'} title={asTable ? 'Chart view' : 'Table view'}>
            {asTable ? <BarChart3 size={17} /> : <Table2 size={17} />}
          </button>
        </div>
      </div>

      {/* Legend: always present for 2+ series; text in ink, identity on the swatch. */}
      {series.length > 1 && (
        <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-ink2">
          {series.map((se, i) => (
            <li key={se.key} className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm" style={{ background: colorOf(se.key, i) }} />
              {se.label}
            </li>
          ))}
        </ul>
      )}

      {series.length === 0 ? (
        <p className="py-16 text-center text-sm text-muted">No production recorded in this period yet.</p>
      ) : asTable ? (
        <div className="mt-4 max-h-80 overflow-auto">
          <table className="w-full">
            <thead className="sticky top-0 bg-surface">
              <tr className="border-b border-line">
                <th className="th">Hour</th>
                {series.map((se) => <th key={se.key} className="th text-right">{se.label}</th>)}
                <th className="th text-right">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((r) => (
                <tr key={r.t as string}>
                  <td className="td num">{timeOf(r.t as string)}</td>
                  {series.map((se) => <td key={se.key} className="td text-right num">{fmt(r[se.key] as number)}</td>)}
                  <td className="td text-right font-medium num">{fmt(r.total as number)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="mt-4 h-72">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rows} margin={{ top: 4, right: 4, bottom: 0, left: 0 }} barCategoryGap="20%">
              <CartesianGrid vertical={false} stroke={grid} />
              <XAxis dataKey="t" tickFormatter={(t) => timeOf(t)} tick={{ fill: axis, fontSize: 11 }} axisLine={{ stroke: grid }} tickLine={false} minTickGap={16} />
              <YAxis tickFormatter={(v) => compact(v)} tick={{ fill: axis, fontSize: 11 }} axisLine={false} tickLine={false} width={44} />
              <Tooltip cursor={{ fill: 'rgb(var(--ink) / 0.05)' }} content={<HourTip series={series} colorOf={colorOf} />} />
              {series.map((se, i) => (
                <Bar
                  key={se.key}
                  dataKey={se.key}
                  name={se.label}
                  stackId="a"
                  fill={colorOf(se.key, i)}
                  stroke={surface}
                  strokeWidth={1}
                  maxBarSize={24}
                  radius={i === series.length - 1 ? [4, 4, 0, 0] : 0}
                  isAnimationActive={false}
                />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}

function HourTip({ active, payload, label, series, colorOf }: any) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  const items = (series as Series[])
    .map((se, i) => ({ ...se, v: row[se.key] as number, c: colorOf(se.key, i) }))
    .filter((x) => x.v > 0)
    .sort((a, b) => b.v - a.v);
  return (
    <div className="min-w-[180px] rounded-lg border border-line bg-raised p-3 text-xs shadow-pop">
      <p className="mb-2 font-semibold">
        {timeOf(label)} – {timeOf(new Date(new Date(label).getTime() + 3_600_000).toISOString())}
      </p>
      <ul className="space-y-1">
        {items.map((x) => (
          <li key={x.key} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-ink2">
              <span className="h-2 w-2 rounded-sm" style={{ background: x.c }} /> {x.label}
            </span>
            <span className="font-medium num">{fmt(x.v)}</span>
          </li>
        ))}
      </ul>
      <p className="mt-2 flex justify-between border-t border-line pt-2 font-semibold">
        <span>Total</span>
        <span className="num">{fmt(row.total)}</span>
      </p>
    </div>
  );
}
