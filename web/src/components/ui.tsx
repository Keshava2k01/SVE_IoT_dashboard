import { useEffect, useState, type ReactNode } from 'react';
import { Activity, PauseCircle, Unplug, WifiOff, X } from 'lucide-react';
import type { PressStatus } from '../lib/types';

export function Modal({
  open,
  onClose,
  title,
  children,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const fn = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', fn);
    return () => window.removeEventListener('keydown', fn);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 pt-[10vh]" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        className={`card w-full ${wide ? 'max-w-2xl' : 'max-w-md'} bg-raised shadow-pop`}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
          <h2 className="text-base font-semibold">{title}</h2>
          <button className="btn-ghost h-8 w-8 px-0" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

const statusMeta: Record<PressStatus, { label: string; cls: string; Icon: typeof Activity }> = {
  running: { label: 'Running', cls: 'text-good bg-good/10', Icon: Activity },
  idle: { label: 'Idle', cls: 'text-[#9a6a00] dark:text-warn bg-warn/15', Icon: PauseCircle },
  offline: { label: 'Offline', cls: 'text-bad bg-bad/10', Icon: WifiOff },
  'no-device': { label: 'No device', cls: 'text-muted bg-ink/5', Icon: Unplug },
};

/** Status always carries icon + label, never color alone. */
export function StatusBadge({ status }: { status: PressStatus }) {
  const m = statusMeta[status];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${m.cls}`}>
      <m.Icon size={13} className={status === 'running' ? 'pulse-dot' : ''} aria-hidden />
      {m.label}
    </span>
  );
}

/** Progress toward target. The fill turns amber when behind; the track is a lighter step of the same hue. */
export function Meter({ value, behind, thin }: { value: number | null; behind?: boolean; thin?: boolean }) {
  const w = Math.max(0, Math.min(100, value ?? 0));
  return (
    <div
      className={`w-full overflow-hidden rounded-full ${thin ? 'h-1.5' : 'h-2'} ${behind ? 'bg-warn/20' : 'bg-accent-soft/70 dark:bg-accent-soft/60'}`}
      role="progressbar"
      aria-valuenow={value === null ? undefined : Math.round(value)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div className={`h-full rounded-full transition-[width] duration-700 ${behind ? 'bg-warn' : 'bg-accent'}`} style={{ width: `${w}%` }} />
    </div>
  );
}

/** Resolves CSS custom properties to concrete colors (SVG attributes can't use var()). Re-reads on theme change. */
export function useCssColors(names: string[]) {
  const read = () => {
    const cs = getComputedStyle(document.documentElement);
    return names.map((n) => cs.getPropertyValue(n).trim());
  };
  const [vals, setVals] = useState(read);
  useEffect(() => {
    const update = () => setVals(read());
    const mo = new MutationObserver(update);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', update);
    return () => {
      mo.disconnect();
      mq.removeEventListener('change', update);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [names.join()]);
  return vals;
}

/** 60-minute strokes sparkline: 2px line, 10% wash, end dot with a surface ring, hover readout. */
export function Sparkline({ data, color, surface }: { data: number[]; color: string; surface: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 240;
  const H = 40;
  const max = Math.max(1, ...data);
  const x = (i: number) => (i / (data.length - 1)) * (W - 8) + 2;
  const y = (v: number) => H - 3 - (v / max) * (H - 10);
  const pts = data.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const last = data.length - 1;
  const hi = hover ?? null;
  return (
    <div className="relative">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-10 w-full overflow-visible"
        preserveAspectRatio="none"
        onMouseMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setHover(Math.round(((e.clientX - r.left) / r.width) * last));
        }}
        onMouseLeave={() => setHover(null)}
        role="img"
        aria-label={`Strokes per minute, last 60 minutes. Latest ${data[last]}`}
      >
        <polygon points={`${x(0)},${H} ${pts} ${x(last)},${H}`} fill={color} opacity={0.1} />
        <polyline points={pts} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        {hi !== null && <line x1={x(hi)} x2={x(hi)} y1={0} y2={H} stroke="rgb(var(--muted))" strokeWidth={1} vectorEffect="non-scaling-stroke" />}
      </svg>
      {/* End dot drawn in HTML so it stays round when the SVG stretches. */}
      <span
        className="pointer-events-none absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full"
        style={{ left: `${(x(hi ?? last) / W) * 100}%`, top: `${(y(data[hi ?? last]) / H) * 100}%`, background: color, boxShadow: `0 0 0 2px ${surface}` }}
      />
      {hi !== null && (
        <span className="pointer-events-none absolute -top-7 rounded-md bg-ink px-1.5 py-0.5 text-[11px] text-page num"
          style={{ left: `${Math.min(80, Math.max(0, (x(hi) / W) * 100 - 10))}%` }}>
          {data[hi]} strokes · {last - hi === 0 ? 'now' : `${last - hi} min ago`}
        </span>
      )}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="card flex flex-col items-center justify-center gap-2 px-6 py-14 text-center">
      <p className="font-medium">{title}</p>
      {children && <div className="max-w-md text-sm text-ink2">{children}</div>}
    </div>
  );
}

export function ErrorText({ error }: { error: string | null }) {
  if (!error) return null;
  return <p className="mt-3 rounded-lg bg-bad/10 px-3 py-2 text-sm text-bad">{error}</p>;
}
