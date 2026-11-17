import type { Server } from 'socket.io';

let io: Server | null = null;

export function setIo(server: Server) {
  io = server;
}

/** Live stroke delta for one press. */
export type TickEvent = {
  pressId: number | null;
  deviceId: string;
  productId: number | null;
  strokes: number;
  parts: number;
  ts: string;
};

export function emitTick(e: TickEvent) {
  io?.emit('tick', e);
}

export function emitDevice(e: { id: string; online: boolean; lastSeen: string | null; rssi?: number | null }) {
  io?.emit('device', e);
}

/** Something structural changed (changeover, new device, CRUD): clients refetch. */
export function emitConfig(reason: string) {
  io?.emit('config', { reason });
}
