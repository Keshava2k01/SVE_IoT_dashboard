import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Download } from 'lucide-react';
import type { ProductSummary } from '../lib/types';
import { fmt, fmt1, pct } from '../lib/format';
import { getToken, rangeQuery, type RangeParam } from '../lib/api';
import { Meter } from './ui';

type Key = 'partNo' | 'strokes' | 'parts' | 'target' | 'ach';

export function ProductTable({ products, range, live }: { products: ProductSummary[]; range: RangeParam; live: boolean }) {
  const [sort, setSort] = useState<{ key: Key; dir: 1 | -1 }>({ key: 'parts', dir: -1 });
  const [downloading, setDownloading] = useState(false);

  const rows = useMemo(() => {
    const val = (p: ProductSummary, k: Key) => (k === 'ach' ? pct(p.parts, p.target) ?? -1 : p[k]);
    return [...products].sort((a, b) => {
      const va = val(a, sort.key);
      const vb = val(b, sort.key);
      return (typeof va === 'string' ? va.localeCompare(vb as string, undefined, { numeric: true }) : (va as number) - (vb as number)) * sort.dir;
    });
  }, [products, sort]);

  const head = (key: Key, label: string, right = true) => (
    <th className={`th ${right ? 'text-right' : ''}`} aria-sort={sort.key === key ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
      <button
        className="inline-flex items-center gap-1 hover:text-ink"
        onClick={() => setSort((s) => ({ key, dir: s.key === key ? ((-s.dir) as 1 | -1) : key === 'partNo' ? 1 : -1 }))}
      >
        {label}
        {sort.key === key && (sort.dir === 1 ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
      </button>
    </th>
  );

  async function downloadCsv() {
    setDownloading(true);
    try {
      const token = getToken();
      const res = await fetch(`/api/reports/production.csv?${rangeQuery(range)}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
      if (!res.ok) throw new Error('Export failed');
      const blob = await res.blob();
      const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? 'sve-production.csv';
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (e: any) {
      alert(e.message);
    } finally {
      setDownloading(false);
    }
  }

  return (
    <section className="card overflow-hidden" aria-labelledby="products-title">
      <div className="flex flex-wrap items-center justify-between gap-3 p-5 pb-3">
        <div>
          <h2 id="products-title" className="font-semibold">Production by part</h2>
          <p className="text-sm text-muted">{products.length} part{products.length === 1 ? '' : 's'} produced in this period</p>
        </div>
        <button className="btn-outline" onClick={downloadCsv} disabled={downloading}>
          <Download size={15} /> {downloading ? 'Exporting…' : 'Export CSV'}
        </button>
      </div>
      <div className="max-h-[420px] overflow-auto">
        <table className="w-full">
          <thead className="sticky top-0 z-10 bg-surface">
            <tr className="border-y border-line">
              {head('partNo', 'Part', false)}
              <th className="th">Presses</th>
              {head('strokes', 'Strokes')}
              {head('parts', 'Parts')}
              {head('target', 'Target')}
              {head('ach', 'Achievement')}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((p) => {
              const a = pct(p.parts, p.target);
              return (
                <tr key={p.id} className="hover:bg-ink/[0.025]">
                  <td className="td">
                    <p className="font-medium">{p.partNo}</p>
                    <p className="text-xs text-muted">{p.name}</p>
                  </td>
                  <td className="td text-ink2">{p.presses.join(', ')}</td>
                  <td className="td text-right num">{fmt(p.strokes)}</td>
                  <td className="td text-right font-semibold num">{fmt(p.parts)}</td>
                  <td className="td text-right text-ink2 num">{p.target ? fmt(p.target) : '–'}</td>
                  <td className="td">
                    <div className="ml-auto flex w-36 items-center gap-2">
                      <Meter value={a} behind={live && a !== null && a < 85} thin />
                      <span className="w-12 text-right text-xs font-medium num">{a === null ? '–' : `${fmt1(a)}%`}</span>
                    </div>
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 && (
              <tr>
                <td colSpan={6} className="td py-10 text-center text-muted">No parts produced in this period yet.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
