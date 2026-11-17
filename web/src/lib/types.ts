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
  product: { id: number; partNo: string; name: string; partsPerStroke: number; targetPerHour: number } | null;
  strokes: number;
  parts: number;
  target: number;
  spm: number;
  lastStrokeAt: string | null;
  spark: number[];
};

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
  kpis: {
    parts: number;
    strokes: number;
    target: number;
    achievement: number | null;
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
  active: boolean;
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
