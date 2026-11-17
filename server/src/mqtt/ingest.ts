import mqtt, { type MqttClient } from 'mqtt';
import { config } from '../config.js';
import { sql } from '../db.js';
import { computeDelta, parseCountPayload } from './delta.js';
import { emitConfig, emitDevice, emitTick, type TickEvent } from '../realtime.js';

let client: MqttClient | null = null;

// Messages from one device are processed strictly in order (each waits for the previous).
const queues = new Map<string, Promise<void>>();
function enqueue(deviceId: string, job: () => Promise<void>) {
  const prev = queues.get(deviceId) ?? Promise.resolve();
  const next = prev.then(job).catch((err) => console.error(`[mqtt] ${deviceId}:`, err));
  queues.set(deviceId, next);
  next.finally(() => {
    if (queues.get(deviceId) === next) queues.delete(deviceId);
  });
}

const DEVICE_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

export function startIngest() {
  client = mqtt.connect(config.mqttUrl, {
    clientId: `sve-server-${Math.random().toString(16).slice(2, 8)}`,
    username: config.mqttUsername,
    password: config.mqttPassword,
    reconnectPeriod: 2000,
  });

  client.on('connect', () => {
    console.log(`[mqtt] connected to ${config.mqttUrl}`);
    client!.subscribe([`${config.topicPrefix}/+/count`, `${config.topicPrefix}/+/status`], { qos: 1 });
  });
  client.on('error', (err) => console.error('[mqtt] error:', err.message));

  client.on('message', (topic, payload) => {
    const parts = topic.split('/');
    const deviceId = parts[3];
    const kind = parts[4];
    if (!deviceId || !DEVICE_ID_RE.test(deviceId)) return;
    if (kind === 'count') enqueue(deviceId, () => handleCount(deviceId, payload));
    else if (kind === 'status') enqueue(deviceId, () => handleStatus(deviceId, payload));
  });

  // Heartbeat watchdog: mark devices offline when they go quiet (power cut, cable pulled).
  setInterval(async () => {
    try {
      const rows = await sql`
        UPDATE devices SET online = false
        WHERE online AND last_seen < now() - make_interval(secs => ${config.offlineSeconds})
        RETURNING id, last_seen`;
      for (const r of rows) emitDevice({ id: r.id, online: false, lastSeen: r.last_seen?.toISOString() ?? null });
    } catch (err) {
      console.error('[watchdog]', err);
    }
  }, 15_000);
}

export function mqttConnected() {
  return !!client?.connected;
}

export function publishCommand(deviceId: string, payload: Record<string, unknown>) {
  if (!client?.connected) throw new Error('MQTT broker not connected');
  client.publish(`${config.topicPrefix}/${deviceId}/cmd`, JSON.stringify(payload), { qos: 1 });
}

async function handleCount(deviceId: string, raw: Buffer) {
  const msg = parseCountPayload(raw);
  if (!msg) return;

  let isNew = false;
  let wasOffline = false;
  const tick: TickEvent | null = await sql.begin(async (tx) => {
    const inserted = await tx`
      INSERT INTO devices (id, online, last_seen) VALUES (${deviceId}, true, now())
      ON CONFLICT (id) DO NOTHING RETURNING id`;
    isNew = inserted.length > 0;

    const [dev] = await tx`
      SELECT d.press_id, d.last_cum, d.online, r.id AS run_id, r.product_id, pr.parts_per_stroke
      FROM devices d
      LEFT JOIN presses p ON p.id = d.press_id
      LEFT JOIN production_runs r ON r.id = p.active_run_id
      LEFT JOIN products pr ON pr.id = r.product_id
      WHERE d.id = ${deviceId}
      FOR UPDATE OF d`;
    wasOffline = !isNew && !dev.online;

    const { delta, reset, baseline } = computeDelta(dev.last_cum, msg.cum);
    if (reset) console.warn(`[mqtt] ${deviceId} counter reset (${dev.last_cum} -> ${msg.cum})`);

    await tx`UPDATE devices SET last_cum = ${msg.cum}, online = true, last_seen = now() WHERE id = ${deviceId}`;
    if (baseline || delta <= 0) return null;

    const parts = dev.product_id ? delta * dev.parts_per_stroke : 0;
    const [row] = await tx`
      INSERT INTO stroke_counts (ts, device_id, press_id, run_id, product_id, strokes, parts)
      VALUES (now(), ${deviceId}, ${dev.press_id}, ${dev.run_id}, ${dev.product_id}, ${delta}, ${parts})
      RETURNING ts`;
    return {
      pressId: dev.press_id,
      deviceId,
      productId: dev.product_id,
      strokes: delta,
      parts,
      ts: (row.ts as Date).toISOString(),
    };
  });

  if (isNew) {
    console.log(`[mqtt] new device registered: ${deviceId}`);
    emitConfig('device-registered');
  } else if (wasOffline) {
    emitDevice({ id: deviceId, online: true, lastSeen: new Date().toISOString() });
  }
  if (tick) emitTick(tick);
}

async function handleStatus(deviceId: string, raw: Buffer) {
  let p: any;
  try {
    p = JSON.parse(raw.toString());
  } catch {
    return;
  }
  const online = p?.online !== false;
  const fw = typeof p?.fw === 'string' ? p.fw.slice(0, 32) : null;
  const ip = typeof p?.ip === 'string' ? p.ip.slice(0, 45) : null;
  const rssi = Number.isFinite(Number(p?.rssi)) && p?.rssi !== undefined ? Math.round(Number(p.rssi)) : null;
  const uptime = Number.isFinite(Number(p?.uptime)) && p?.uptime !== undefined ? Math.round(Number(p.uptime)) : null;

  const [row] = await sql`
    INSERT INTO devices (id, online, last_seen, fw, ip, rssi, uptime_s)
    VALUES (${deviceId}, ${online}, ${online ? new Date() : null}, ${fw}, ${ip}, ${rssi}, ${uptime})
    ON CONFLICT (id) DO UPDATE SET
      online    = EXCLUDED.online,
      last_seen = COALESCE(EXCLUDED.last_seen, devices.last_seen),
      fw        = COALESCE(EXCLUDED.fw, devices.fw),
      ip        = COALESCE(EXCLUDED.ip, devices.ip),
      rssi      = COALESCE(EXCLUDED.rssi, devices.rssi),
      uptime_s  = COALESCE(EXCLUDED.uptime_s, devices.uptime_s)
    RETURNING (xmax = 0) AS inserted, last_seen`;
  if (row.inserted) {
    console.log(`[mqtt] new device registered: ${deviceId}`);
    emitConfig('device-registered');
  }
  emitDevice({ id: deviceId, online, lastSeen: row.last_seen?.toISOString() ?? null, rssi });
}
