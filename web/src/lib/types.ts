export type Role = 'viewer' | 'supervisor' | 'admin';
export type User = { id: number; username: string; role: Role };

export type PressStatus = 'running' | 'idle' | 'offline' | 'no-device';

export type PressSummary = {
  id: number;
  name: string;
  line: string | null;
  tonnage: number | null;
  status: PressStatus;
  device: { id: string; name: string | null; online: boolean; lastSeen: string | null; rssi: number | null; fw: string | null } | null;
  run: { id: number; startedAt: string } | null;
  product: { id: number; partNo: string; name: string; partsPerStroke: number; targetPerHour: number; maxSpm: number | null } | null;
  strokes: number;
  parts: number;
  target: number;
  spm: number;
  lastStrokeAt: string | null;
  spark: number[];
  oee: PressOee;
  /** What a count reset would remove now (current shift or run so far). */
  reset: {
    since: string | null;
    firstStrokeAt: string | null;
    strokes: number;
    parts: number;
    /** Supervisors may reset until this time; admins any time while strokes > 0. */
    supervisorUntil: string | null;
  };
};

export type CountReset = {
  id: number;
  from: string;
  to: string;
  strokes: number;
  parts: number;
  resetBy: string;
  role: Role;
  undoneAt: string | null;
  undoneBy: string | null;
};

/**
 * OEE inputs as of the last server refresh. maxParts grows by ratePerHour while the window is live,
 * so the client keeps OEE moving between refreshes (see lib/oee.ts).
 */
export type PressOee =
  | { status: 'ok'; pct: number | null; maxParts: number; ratePerHour: number | null; countedHours: number }
  | { status: 'missing-rate' | 'no-runs'; pct: null; maxParts: null; ratePerHour: null; countedHours: null };

export type ProductSummary = {
  id: number;
  partNo: string;
  name: string;
  presses: string[];
  strokes: number;
  parts: number;
  target: number;
};

export type HourlyRow = { hour: string; pressId: number; productId: number | null; parts: number; strokes: number };

export type Summary = {
  window: { from: string; to: string; label: string; live: boolean };
  generatedAt: string;
  idleMinutes: number;
  resetWindowMinutes: number;
  kpis: {
    parts: number;
    strokes: number;
    target: number;
    achievement: number | null;
    oee: number | null;
    oeePresses: number;
    running: number;
    idle: number;
    offline: number;
    presses: number;
    unassignedDevices: number;
  };
  presses: PressSummary[];
  products: ProductSummary[];
  hourly: HourlyRow[];
};

export type Product = {
  id: number;
  partNo: string;
  name: string;
  customer: string | null;
  partsPerStroke: number;
  targetPerHour: number;
  maxSpm: number | null;
  active: boolean;
};

export type Rate = {
  id: number;
  pressId: number;
  pressName: string;
  productId: number;
  partNo: string;
  productName: string;
  maxSpm: number;
  productMaxSpm: number | null;
};

export type Press = { id: number; name: string; line: string | null; tonnage: number | null; sortOrder: number; deviceId: string | null; productId: number | null };

export type Device = {
  id: string;
  name: string | null;
  pressId: number | null;
  pressName: string | null;
  fw: string | null;
  ip: string | null;
  rssi: number | null;
  uptimeS: number | null;
  online: boolean;
  lastSeen: string | null;
  firstSeen: string;
  lastCum: number | null;
};

export type Shift = { id: number; name: string; startTime: string; endTime: string; sortOrder: number };

export type TickEvent = { pressId: number | null; deviceId: string; productId: number | null; strokes: number; parts: number; ts: string };
