import { Activity, PauseCircle, WifiOff } from 'lucide-react';
import type { Summary } from '../lib/types';
import { compact, fmt, fmt1 } from '../lib/format';
import { Meter } from './ui';

export function KpiStrip({ s }: { s: Summary }) {
  const k = s.kpis;
  const behind = k.achievement !== null && k.achievement < 85;
  return (
    <section className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-[1.4fr_1fr_1fr_1.2fr]" aria-label="Plant totals">
      {/* Hero figure: the one number the page leads with. */}
      <div className="card p-5">
        <p className="text-sm text-ink2">Parts produced</p>
        <p className="mt-1 text-5xl font-semibold tracking-tight sm:text-[56px] sm:leading-[1.05]" title={fmt(k.parts)}>
          {fmt(k.parts)}
        </p>
        <p className="mt-2 text-sm text-muted">{s.window.label}</p>
      </div>

      <div className="card p-5">
        <p className="text-sm text-ink2">Target achievement</p>
        <p className="mt-1 text-3xl font-semibold">{k.achievement === null ? '–' : `${fmt1(k.achievement)}%`}</p>
        <div className="mt-3">
          <Meter value={k.achievement} behind={behind} />
        </div>
        <p className="mt-2 text-sm text-muted">
          {fmt(k.parts)} of {compact(k.target)} expected so far
        </p>
      </div>

      <div className="card p-5">
        <p className="text-sm text-ink2">Total strokes</p>
        <p className="mt-1 text-3xl font-semibold">{fmt(k.strokes)}</p>
        <p className="mt-2 text-sm text-muted">
          Plant rate{' '}
          <span className="font-medium text-ink">{fmt1(s.presses.reduce((a, p) => a + p.spm, 0))}</span> strokes/min
        </p>
      </div>

      <div className="card p-5">
        <p className="text-sm text-ink2">Presses · {k.presses}</p>
        <ul className="mt-2 grid grid-cols-3 gap-2">
          <StatusCount Icon={Activity} n={k.running} label="Running" cls="text-good" />
          <StatusCount Icon={PauseCircle} n={k.idle} label="Idle" cls="text-[#9a6a00] dark:text-warn" />
          <StatusCount Icon={WifiOff} n={k.offline} label="Offline" cls="text-bad" />
        </ul>
        {k.presses > 0 && (
          <div className="mt-3 flex h-2 gap-0.5 overflow-hidden rounded-full" aria-hidden>
            <span className="bg-good" style={{ flexGrow: k.running }} />
            <span className="bg-warn" style={{ flexGrow: k.idle }} />
            <span className="bg-bad" style={{ flexGrow: k.offline }} />
          </div>
        )}
      </div>
    </section>
  );
}

function StatusCount({ Icon, n, label, cls }: { Icon: typeof Activity; n: number; label: string; cls: string }) {
  return (
    <li>
      <p className="text-3xl font-semibold">{n}</p>
      <p className={`mt-0.5 flex items-center gap-1 text-xs font-medium ${cls}`}>
        <Icon size={13} aria-hidden /> {label}
      </p>
    </li>
  );
}
