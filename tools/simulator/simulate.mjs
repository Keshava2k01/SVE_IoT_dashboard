#!/usr/bin/env node
// Simulates ESP32 stroke counters using the same MQTT contract as the firmware:
//   sve/v1/dev/<id>/count   {"cum":1234,"seq":56,"ts":1731830000}   every 5 s
//   sve/v1/dev/<id>/status  {"online":true,"fw":"sim","rssi":-60,...} retained, every 30 s, LWT offline
//
// Usage: node simulate.mjs [--count 10] [--host mqtt://localhost:1883] [--prefix SIM] [--speed 1]
import mqtt from 'mqtt';
import { readFileSync, writeFileSync } from 'node:fs';

// Like the ESP32's flash, totals survive restarts (otherwise the server would see a counter reset).
const STATE_FILE = new URL('./.sim-state.json', import.meta.url);
let saved = {};
try {
  saved = JSON.parse(readFileSync(STATE_FILE, 'utf8'));
} catch {
  /* first run */
}

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, arr) => {
    if (a.startsWith('--')) acc.push([a.slice(2), arr[i + 1]]);
    return acc;
  }, []),
);
const COUNT = Number(args.count ?? 10);
const HOST = args.host ?? 'mqtt://localhost:1883';
const PREFIX = args.prefix ?? 'SIM';
const SPEED = Number(args.speed ?? 1); // >1 = more strokes per real second (demo mode)

const rand = (a, b) => a + Math.random() * (b - a);

class FakePress {
  constructor(i) {
    this.id = `${PREFIX}-${String(i + 1).padStart(3, '0')}`;
    this.cum = saved[this.id] ?? Math.floor(rand(1000, 50000)); // device flash already has a total
    this.seq = 0;
    this.spm = rand(12, 45); // strokes per minute while running
    this.running = Math.random() > 0.2;
    this.carry = 0;
    this.started = Date.now();
    this.client = mqtt.connect(HOST, {
      clientId: `sim-${this.id}`,
      will: { topic: this.topic('status'), payload: JSON.stringify({ online: false }), qos: 1, retain: true },
      reconnectPeriod: 2000,
    });
    this.client.on('connect', () => {
      this.status();
      this.publish();
    });
    this.client.on('message', (_t, msg) => {
      const cmd = JSON.parse(msg.toString());
      console.log(`[${this.id}] command`, cmd);
      if (cmd.cmd === 'reset_counter') this.cum = 0;
    });
    this.client.subscribe(this.topic('cmd'));
    this.timers = [setInterval(() => this.step(), 1000), setInterval(() => this.publish(), 5000), setInterval(() => this.status(), 30000)];
  }
  topic(kind) {
    return `sve/v1/dev/${this.id}/${kind}`;
  }
  step() {
    // Random stops (die change, breakdown, break) and restarts.
    if (this.running && Math.random() < 0.004) this.running = false;
    else if (!this.running && Math.random() < 0.02) this.running = true;
    if (!this.running) return;
    this.carry += (this.spm / 60) * SPEED * rand(0.8, 1.2);
    const whole = Math.floor(this.carry);
    this.carry -= whole;
    this.cum += whole;
  }
  publish() {
    if (!this.client.connected) return;
    this.seq++;
    this.client.publish(this.topic('count'), JSON.stringify({ cum: this.cum, seq: this.seq, ts: Math.floor(Date.now() / 1000) }), { qos: 1 });
  }
  status() {
    if (!this.client.connected) return;
    this.client.publish(
      this.topic('status'),
      JSON.stringify({
        online: true,
        fw: 'sim-1.0.0',
        ip: `10.0.0.${100 + Number(this.id.slice(-3))}`,
        rssi: Math.round(rand(-75, -45)),
        uptime: Math.floor((Date.now() - this.started) / 1000),
      }),
      { qos: 1, retain: true },
    );
  }
}

console.log(`Simulating ${COUNT} presses -> ${HOST} (speed x${SPEED}). Ctrl+C to stop.`);
const presses = Array.from({ length: COUNT }, (_, i) => new FakePress(i));
const persist = () => writeFileSync(STATE_FILE, JSON.stringify(Object.fromEntries(presses.map((p) => [p.id, p.cum]))));
setInterval(persist, 2000);
setInterval(() => {
  const line = presses.map((p) => `${p.id}:${p.running ? 'RUN' : '---'}`).join(' ');
  console.log(new Date().toLocaleTimeString(), line);
}, 30000);

process.on('SIGINT', () => {
  // Graceful stop: publish offline like a real device losing power would (via LWT).
  persist();
  for (const p of presses) p.client.end(true);
  process.exit(0);
});
