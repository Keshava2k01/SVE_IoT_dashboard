// Indian digit grouping (1,23,456) to match how the plant reads numbers.
const full = new Intl.NumberFormat('en-IN');
const one = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 1 });

export const fmt = (n: number | null | undefined) => (n === null || n === undefined ? '–' : full.format(Math.round(n)));
export const fmt1 = (n: number) => one.format(n);

/** 1,284 / 12.9K / 1.2L / 3.4Cr: compact for axes and tight spaces. */
export function compact(n: number) {
  const a = Math.abs(n);
  if (a >= 1e7) return `${one.format(n / 1e7)}Cr`;
  if (a >= 1e5) return `${one.format(n / 1e5)}L`;
  if (a >= 1e4) return `${one.format(n / 1e3)}K`;
  return full.format(Math.round(n));
}

export function pct(part: number, whole: number) {
  return whole > 0 ? (part / whole) * 100 : null;
}

export function ago(iso: string | null, now = Date.now()) {
  if (!iso) return 'never';
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} d ago`;
}

export function duration(fromIso: string, now = Date.now()) {
  const m = Math.max(0, Math.round((now - new Date(fromIso).getTime()) / 60000));
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

export const timeOf = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false });
export const dateTimeOf = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
