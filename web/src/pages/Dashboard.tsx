import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Cpu, Search } from 'lucide-react';
import { api, rangeQuery, type RangeParam } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useSocketEvent } from '../lib/socket';
import type { PressStatus, PressSummary, Summary, TickEvent } from '../lib/types';
import { Header } from '../components/Header';
import { RangePicker } from '../components/RangePicker';
import { KpiStrip } from '../components/KpiStrip';
import { PressCard } from '../components/PressCard';
import { HourlyChart } from '../components/HourlyChart';
import { ProductTable } from '../components/ProductTable';
import { ChangeoverDialog } from '../components/ChangeoverDialog';
import { PressDrawer } from '../components/PressDrawer';
import { Empty, useCssColors } from '../components/ui';
import { plantOee, pressOee } from '../lib/oee';
import { resetAvailability } from '../lib/reset';
import { ResetDialog } from '../components/ResetDialog';

const RANGE_KEY = 'sve-range';
const STATUS_FILTERS: { key: PressStatus | 'all'; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'running', label: 'Running' },
  { key: 'idle', label: 'Idle' },
  { key: 'offline', label: 'Offline' },
];

function loadRange(): RangeParam {
  try {
    const r = JSON.parse(localStorage.getItem(RANGE_KEY) ?? 'null');
    if (r && typeof r.range === 'string') return r;
  } catch {
    /* ignore */
  }
  return { range: 'current' };
}

/** Applies one live stroke delta to the summary without a refetch. */
function applyTick(s: Summary, t: TickEvent): Summary {
  const minute = Math.floor(new Date(t.ts).getTime() / 60_000);
  const lastMinute = Math.floor(new Date(s.generatedAt).getTime() / 60_000);
  // When the minute rolls over, every sparkline slides left together.
  const shift = Math.max(0, minute - lastMinute);
  const presses = s.presses.map((p) => {
    if (p.id !== t.pressId && shift === 0) return p;
    const spark = shift >= p.spark.length ? p.spark.map(() => 0) : [...p.spark.slice(shift), ...new Array(shift).fill(0)];
    if (p.id !== t.pressId) return { ...p, spark };
    spark[spark.length - 1] += t.strokes;
    // Live strokes also grow what a count reset would remove; the first one starts the supervisor window.
    const reset = {
      ...p.reset,
      strokes: p.reset.strokes + t.strokes,
      parts: p.reset.parts + t.parts,
      firstStrokeAt: p.reset.firstStrokeAt ?? t.ts,
      supervisorUntil: p.reset.supervisorUntil ?? new Date(new Date(t.ts).getTime() + s.resetWindowMinutes * 60_000).toISOString(),
    };
    return { ...p, strokes: p.strokes + t.strokes, parts: p.parts + t.parts, lastStrokeAt: t.ts, status: 'running' as const, spark, reset };
  });
  const products = s.products.map((x) => (x.id === t.productId ? { ...x, strokes: x.strokes + t.strokes, parts: x.parts + t.parts } : x));
  const hourly = [...s.hourly];
  if (t.pressId !== null) {
    const hourStart = new Date(s.window.from).getTime() + Math.floor((new Date(t.ts).getTime() - new Date(s.window.from).getTime()) / 3_600_000) * 3_600_000;
    const idx = hourly.findIndex((h) => h.pressId === t.pressId && h.productId === t.productId && Math.abs(new Date(h.hour).getTime() - hourStart) < 60_000);
    if (idx >= 0) hourly[idx] = { ...hourly[idx], parts: hourly[idx].parts + t.parts, strokes: hourly[idx].strokes + t.strokes };
    else hourly.push({ hour: new Date(hourStart).toISOString(), pressId: t.pressId, productId: t.productId, parts: t.parts, strokes: t.strokes });
  }
  const running = presses.filter((p) => p.status === 'running').length;
  const idle = presses.filter((p) => p.status === 'idle').length;
  const parts = s.kpis.parts + t.parts;
  return {
    ...s,
    generatedAt: shift > 0 ? new Date(minute * 60_000).toISOString() : s.generatedAt,
    presses,
    products,
    hourly,
    kpis: {
      ...s.kpis,
      parts,
      strokes: s.kpis.strokes + t.strokes,
      running,
      idle,
      achievement: s.kpis.target > 0 ? Math.round((parts / s.kpis.target) * 1000) / 10 : null,
    },
  };
}

export default function Dashboard() {
  const [params] = useSearchParams();
  const kiosk = params.get('kiosk') === '1';
  const { can, setLoginOpen, user, ready, publicDashboard } = useAuth();
  const [resetId, setResetId] = useState<number | null>(null);
  const [range, setRange] = useState<RangeParam>(loadRange);
  const [s, setS] = useState<Summary | null>(null);
  // Client time of the last summary load + a 5 s clock: OEE's max keeps growing between refreshes.
  const [loadedAt, setLoadedAt] = useState(() => Date.now());
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 5000);
    return () => clearInterval(t);
  }, []);
  const [error, setError] = useState<string | null>(null);
  const [changeover, setChangeover] = useState<PressSummary | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const [q, setQ] = useState('');
  const [line, setLine] = useState('all');
  const [statusF, setStatusF] = useState<PressStatus | 'all'>('all');
  const [accent, muted] = useCssColors(['--s1', '--s-other']);
  const surface = useCssColors(['--surface'])[0];
  const colors = useMemo(() => ({ accent, muted, surface: `rgb(${surface.split(' ').join(',')})` }), [accent, muted, surface]);

  const reqId = useRef(0);
  const load = useCallback(async () => {
    const id = ++reqId.current;
    try {
      const data = await api<Summary>(`/dashboard/summary?${rangeQuery(range)}`);
      if (id === reqId.current) {
        setS(data);
        setLoadedAt(Date.now());
        setNowMs(Date.now());
        setError(null);
      }
    } catch (e: any) {
      if (id === reqId.current) setError(e.status === 401 ? 'login' : e.message);
    }
  }, [range]);

  useEffect(() => {
    try {
      localStorage.setItem(RANGE_KEY, JSON.stringify(range));
    } catch {
      /* ignore */
    }
    setS(null);
    load();
    // Full refresh keeps SPM, idle status and targets accurate between ticks.
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, [load, range, user]);

  // Live updates
  useSocketEvent<TickEvent>('tick', (t) => setS((cur) => (cur && cur.window.live ? applyTick(cur, t) : cur)));
  const refetchSoon = useRef<number>();
  const scheduleRefetch = useCallback(() => {
    window.clearTimeout(refetchSoon.current);
    refetchSoon.current = window.setTimeout(load, 400);
  }, [load]);
  useSocketEvent('config', scheduleRefetch);
  useSocketEvent('device', scheduleRefetch);

  const lines = useMemo(() => [...new Set((s?.presses ?? []).map((p) => p.line).filter(Boolean) as string[])].sort(), [s?.presses]);
  const visible = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (s?.presses ?? []).filter(
      (p) =>
        (line === 'all' || p.line === line) &&
        (statusF === 'all' || p.status === statusF || (statusF === 'offline' && p.status === 'no-device')) &&
        (!term || `${p.name} ${p.product?.partNo ?? ''} ${p.product?.name ?? ''}`.toLowerCase().includes(term)),
    );
  }, [s?.presses, q, line, statusF]);

  const openPress = s?.presses.find((p) => p.id === openId) ?? null;
  const elapsed = Math.max(0, nowMs - loadedAt);
  const oeeByPress = useMemo(
    () => new Map((s?.presses ?? []).map((p) => [p.id, pressOee(p, !!s?.window.live, elapsed)])),
    [s, elapsed],
  );
  const canChange = can('supervisor');
  // Resets always refer to the shift running now, so they're offered only while viewing a live range.
  const resetByPress = useMemo(
    () =>
      new Map(
        (s?.presses ?? []).map((p) => [p.id, s?.window.live && !kiosk ? resetAvailability(p, user?.role, nowMs) : { allowed: false, minutesLeft: null }]),
      ),
    [s, user?.role, nowMs, kiosk],
  );
  const onReset = useCallback((p: PressSummary) => setResetId(p.id), []);
  const resetPress = s?.presses.find((p) => p.id === resetId) ?? null;
  const onOpen = useCallback((p: PressSummary) => setOpenId(p.id), []);
  const onChangeover = useCallback((p: PressSummary) => setChangeover(p), []);

  if (ready && error === 'login' && !publicDashboard) {
    return (
      <>
        <Header kiosk={kiosk} />
        <main className="mx-auto max-w-lg px-4 py-20">
          <Empty title="Sign in to view the dashboard">
            <button className="btn-primary mt-3" onClick={() => setLoginOpen(true)}>Sign in</button>
          </Empty>
        </main>
      </>
    );
  }

  return (
    <>
      <Header kiosk={kiosk}>
        {!kiosk && <RangePicker value={range} onChange={setRange} label={s?.window.label} />}
      </Header>

      <main className="mx-auto max-w-[1800px] space-y-5 px-4 py-5 sm:px-6">
        {error && error !== 'login' && <p className="rounded-lg bg-bad/10 px-4 py-2.5 text-sm text-bad">Could not load data: {error}. Retrying…</p>}

        {s && s.kpis.unassignedDevices > 0 && can('admin') && !kiosk && (
          <Link to="/settings?tab=devices" className="flex items-center gap-3 rounded-xl border border-accent/30 bg-accent/10 px-4 py-3 text-sm hover:bg-accent/15">
            <Cpu size={18} className="text-accent" />
            <span>
              <b>{s.kpis.unassignedDevices} new device{s.kpis.unassignedDevices > 1 ? 's' : ''}</b> connected and waiting to be assigned to a press.
            </span>
            <span className="ml-auto font-medium text-accent">Assign →</span>
          </Link>
        )}

        {!s ? (
          <LoadingSkeleton />
        ) : (
          <>
            <KpiStrip s={s} oee={plantOee(s, elapsed)} />

            <section aria-labelledby="presses-title" className="space-y-3">
              <div className="flex flex-wrap items-center gap-3">
                <h2 id="presses-title" className="mr-auto text-lg font-semibold">
                  Presses <span className="font-normal text-muted">· {visible.length} of {s.presses.length}</span>
                </h2>
                {!kiosk && s.presses.length > 0 && (
                  <>
                    <div className="flex rounded-lg border border-line bg-surface p-0.5" role="group" aria-label="Filter by status">
                      {STATUS_FILTERS.map((f) => (
                        <button key={f.key} onClick={() => setStatusF(f.key)} className={`h-8 rounded-md px-3 text-sm ${statusF === f.key ? 'bg-ink/10 font-medium text-ink' : 'text-ink2 hover:text-ink'}`}>
                          {f.label}
                        </button>
                      ))}
                    </div>
                    {lines.length > 1 && (
                      <select className="input h-9 w-auto" value={line} onChange={(e) => setLine(e.target.value)} aria-label="Filter by line">
                        <option value="all">All lines</option>
                        {lines.map((l) => <option key={l}>{l}</option>)}
                      </select>
                    )}
                    <div className="relative">
                      <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
                      <input className="input h-9 w-48 pl-9" placeholder="Press or part" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search presses" />
                    </div>
                  </>
                )}
              </div>

              {s.presses.length === 0 ? (
                <Empty title="No presses yet">
                  Add presses and products in <Link className="text-accent underline" to="/settings">Settings</Link>, then power on an ESP32. It appears there automatically, ready to assign.
                </Empty>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 min-[2200px]:grid-cols-5">
                  {visible.map((p) => (
                    <PressCard key={p.id} p={p} oee={oeeByPress.get(p.id) ?? null} live={s.window.live} canChange={canChange && !kiosk} colors={colors} reset={resetByPress.get(p.id) ?? { allowed: false, minutesLeft: null }} onOpen={onOpen} onChangeover={onChangeover} onReset={onReset} />
                  ))}
                </div>
              )}
            </section>

            <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
              <HourlyChart s={s} />
              <ProductTable products={s.products} range={range} live={s.window.live} />
            </div>

            <p className="pb-4 text-center text-xs text-muted">
              Idle = no stroke for {s.idleMinutes} min · Parts = strokes × parts per stroke of the running part · Target counts only while a part is running ·
              OEE = parts ÷ (max strokes/min × parts per stroke × all elapsed time) × 100
            </p>
          </>
        )}
      </main>

      {s && (
        <PressDrawer press={openPress} oee={openPress ? oeeByPress.get(openPress.id) ?? null : null} win={s.window} onClose={() => setOpenId(null)} canChange={canChange} onChangeover={onChangeover} reset={openPress ? resetByPress.get(openPress.id) ?? { allowed: false, minutesLeft: null } : { allowed: false, minutesLeft: null }} onReset={onReset} />
      )}
      <ChangeoverDialog press={changeover} onClose={() => setChangeover(null)} onDone={load} />
      {s && resetPress && <ResetDialog press={resetPress} windowMinutes={s.resetWindowMinutes} onClose={() => setResetId(null)} onDone={load} />}
    </>
  );
}

function LoadingSkeleton() {
  return (
    <div className="animate-pulse space-y-5" aria-busy="true" aria-label="Loading">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => <div key={i} className="card h-36" />)}
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
        {Array.from({ length: 8 }, (_, i) => <div key={i} className="card h-72" />)}
      </div>
    </div>
  );
}
