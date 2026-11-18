import { memo } from 'react';
import { AlertTriangle, ArrowLeftRight, RotateCcw } from 'lucide-react';
import type { PressSummary } from '../lib/types';
import { ago, fmt, fmt1, pct, timeOf } from '../lib/format';
import { Meter, Sparkline, StatusBadge } from './ui';
import { OEE_LOW, OVER_MAX_HINT, oeeHint } from '../lib/oee';
import type { ResetAvailability } from '../lib/reset';

type Props = {
  p: PressSummary;
  /** Live OEE % (null when it can't be calculated). */
  oee: number | null;
  live: boolean;
  canChange: boolean;
  reset: ResetAvailability;
  colors: { accent: string; surface: string; muted: string };
  onOpen: (p: PressSummary) => void;
  onChangeover: (p: PressSummary) => void;
  onReset: (p: PressSummary) => void;
};

export const PressCard = memo(function PressCard({ p, oee, live, canChange, reset, colors, onOpen, onChangeover, onReset }: Props) {
  const achievement = pct(p.parts, p.target);
  const behind = live && achievement !== null && achievement < 85;
  const quiet = p.status !== 'running';

  return (
    <article
      className="card group flex cursor-pointer flex-col p-4 transition hover:border-accent/50 focus-within:border-accent/50"
      onClick={() => onOpen(p)}
      aria-label={`${p.name}, ${p.status}`}
    >
      <header className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-lg font-semibold leading-tight">{p.name}</h3>
          <p className="truncate text-xs text-muted">
            {[p.line, p.tonnage ? `${p.tonnage} T` : null].filter(Boolean).join(' · ') || ' '}
          </p>
        </div>
        <StatusBadge status={p.status} />
      </header>

      <div className="mt-3 flex items-center justify-between gap-2 rounded-lg bg-ink/[0.035] px-3 py-2">
        {p.product ? (
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{p.product.partNo}</p>
            <p className="truncate text-xs text-ink2">
              {p.product.name} · {p.product.partsPerStroke}/stroke
            </p>
          </div>
        ) : (
          <p className="text-sm text-muted">No product selected</p>
        )}
        <div className="flex shrink-0 items-center">
          {reset.allowed && (
            <button
              className="btn-ghost h-8 px-2 text-xs text-bad hover:bg-bad/10 hover:text-bad"
              onClick={(e) => {
                e.stopPropagation();
                onReset(p);
              }}
              title={
                reset.minutesLeft !== null
                  ? `Reset setup/trial strokes (${reset.minutesLeft} min left for supervisors)`
                  : 'Reset setup/trial strokes'
              }
            >
              <RotateCcw size={14} /> Reset{reset.minutesLeft !== null && <span className="text-muted num">· {reset.minutesLeft}m</span>}
            </button>
          )}
          {canChange && (
            <button
              className="btn-ghost h-8 px-2 text-xs"
              onClick={(e) => {
                e.stopPropagation();
                onChangeover(p);
              }}
              title="Change product (changeover)"
            >
              <ArrowLeftRight size={14} /> Change
            </button>
          )}
        </div>
      </div>

      <div className="mt-4 flex items-end justify-between gap-2">
        <div>
          <p key={p.parts} className="-mx-1 rounded px-1 text-3xl font-semibold tracking-tight flash">{fmt(p.parts)}</p>
          <p className="text-xs text-muted">parts{p.target > 0 ? ` of ${fmt(p.target)} target` : ''}</p>
        </div>
        <p className="pb-1 text-sm font-medium text-ink2">{achievement === null ? '' : `${fmt1(achievement)}%`}</p>
      </div>
      <div className="mt-2">
        <Meter value={achievement} behind={behind} thin />
      </div>

      <dl className="mt-4 grid grid-cols-4 gap-2 text-xs">
        <div>
          <dt className="text-muted">Strokes/min</dt>
          <dd className="mt-0.5 text-sm font-semibold num">{fmt1(p.spm)}</dd>
        </div>
        <div>
          <dt className="text-muted">Strokes</dt>
          <dd className="mt-0.5 text-sm font-semibold num">{fmt(p.strokes)}</dd>
        </div>
        <div title={oee === null ? oeeHint(p) : oee > 100 ? OVER_MAX_HINT : 'Parts ÷ max possible at full speed × 100'}>
          <dt className="text-muted">OEE</dt>
          <dd
            className={`mt-0.5 flex items-center gap-1 text-sm font-semibold num ${
              oee !== null && (oee < OEE_LOW || oee > 100) ? 'text-[#9a6a00] dark:text-warn' : ''
            }`}
          >
            {oee === null ? '–' : `${fmt1(oee)}%`}
            {oee !== null && oee > 100 && <AlertTriangle size={13} aria-label={OVER_MAX_HINT} />}
          </dd>
        </div>
        <div>
          <dt className="text-muted">{quiet ? 'Last stroke' : 'Run since'}</dt>
          <dd className="mt-0.5 text-sm font-semibold num">
            {quiet ? ago(p.lastStrokeAt) : p.run ? timeOf(p.run.startedAt) : '–'}
          </dd>
        </div>
      </dl>

      <div className="mt-3 border-t border-line pt-2">
        <div className="mb-1 flex justify-between text-[11px] text-muted">
          <span>Strokes · last 60 min</span>
          {p.device && <span title={p.device.id}>{p.device.name || p.device.id}</span>}
        </div>
        <Sparkline data={p.spark} color={quiet ? colors.muted : colors.accent} surface={colors.surface} />
      </div>
    </article>
  );
});
