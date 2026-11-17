import { useCallback, useEffect, useState } from 'react';
import { Lightbulb, MoreHorizontal, RotateCcw, Trash2, Wifi, WifiOff } from 'lucide-react';
import { api } from '../lib/api';
import { useSocketEvent } from '../lib/socket';
import type { Device, Press } from '../lib/types';
import { ago, fmt } from '../lib/format';
import { ErrorText, Modal } from './ui';

function signal(rssi: number | null) {
  if (rssi === null) return { label: '–', cls: 'text-muted' };
  if (rssi >= -60) return { label: 'Strong', cls: 'text-good' };
  if (rssi >= -72) return { label: 'OK', cls: 'text-ink2' };
  return { label: 'Weak', cls: 'text-bad' };
}

/** ESP32 counters: new ones register themselves; here they get a name and a press. */
export function DevicesSection() {
  const [devices, setDevices] = useState<Device[]>([]);
  const [presses, setPresses] = useState<Press[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [menu, setMenu] = useState<Device | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [d, p] = await Promise.all([api<Device[]>('/devices'), api<Press[]>('/presses')]);
      setDevices(d);
      setPresses(p);
    } catch (e: any) {
      setError(e.message);
    }
  }, []);
  useEffect(() => {
    load();
    const t = setInterval(load, 15_000);
    return () => clearInterval(t);
  }, [load]);
  useSocketEvent('config', load);
  useSocketEvent('device', load);

  async function update(d: Device, patch: Partial<Pick<Device, 'name' | 'pressId'>>) {
    setError(null);
    try {
      await api(`/devices/${encodeURIComponent(d.id)}`, { method: 'PUT', body: { name: patch.name !== undefined ? patch.name : d.name, pressId: patch.pressId !== undefined ? patch.pressId : d.pressId } });
      load();
    } catch (e: any) {
      setError(e.message);
    }
  }

  async function command(d: Device, cmd: string) {
    setMsg(null);
    try {
      await api(`/devices/${encodeURIComponent(d.id)}/command`, { method: 'POST', body: { cmd } });
      setMsg(cmd === 'identify' ? `${d.id}: LED blinking for 10 seconds` : `${d.id}: command "${cmd}" sent`);
    } catch (e: any) {
      setMsg(e.message);
    }
  }

  const unassigned = devices.filter((d) => !d.pressId);

  return (
    <section className="card overflow-hidden">
      <div className="p-5">
        <h2 className="font-semibold">Devices (ESP32 counters)</h2>
        <p className="mt-0.5 max-w-3xl text-sm text-ink2">
          Power on a new ESP32 and connect it to the plant WiFi. It appears here within a few seconds. Pick its press and production is tracked from that moment. Use <b>Identify</b> to blink its LED when you are not sure which box is which.
        </p>
        {unassigned.length > 0 && (
          <p className="mt-3 inline-flex rounded-lg bg-accent/10 px-3 py-1.5 text-sm text-accent">
            {unassigned.length} device{unassigned.length > 1 ? 's' : ''} waiting for a press
          </p>
        )}
      </div>
      <ErrorText error={error} />
      {msg && <p className="mx-5 mb-3 rounded-lg bg-ink/5 px-3 py-2 text-sm">{msg}</p>}
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr className="border-y border-line">
              <th className="th">Device</th>
              <th className="th">Name</th>
              <th className="th">Press</th>
              <th className="th">Status</th>
              <th className="th">WiFi</th>
              <th className="th text-right">Counter</th>
              <th className="th">Firmware</th>
              <th className="th w-12" />
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {devices.map((d) => {
              const sig = signal(d.rssi);
              return (
                <tr key={d.id} className={!d.pressId ? 'bg-accent/[0.04]' : ''}>
                  <td className="td font-mono text-xs">{d.id}</td>
                  <td className="td">
                    <input className="input h-8 w-40" defaultValue={d.name ?? ''} placeholder="e.g. ESP P-01" onBlur={(e) => e.target.value !== (d.name ?? '') && update(d, { name: e.target.value || null })} aria-label={`Name for ${d.id}`} />
                  </td>
                  <td className="td">
                    <select className={`input h-8 w-40 ${!d.pressId ? 'border-accent' : ''}`} value={d.pressId ?? ''} onChange={(e) => update(d, { pressId: e.target.value ? Number(e.target.value) : null })} aria-label={`Press for ${d.id}`}>
                      <option value="">— Not assigned —</option>
                      {presses.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}{p.deviceId && p.deviceId !== d.id ? ' (replace device)' : ''}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="td">
                    {d.online ? (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-good"><Wifi size={13} /> Online</span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-bad"><WifiOff size={13} /> Offline</span>
                    )}
                    <span className="block text-xs text-muted">{ago(d.lastSeen)}</span>
                  </td>
                  <td className={`td text-xs ${sig.cls}`}>{sig.label}{d.rssi !== null && <span className="text-muted"> · {d.rssi} dBm</span>}</td>
                  <td className="td text-right text-xs num">{fmt(d.lastCum)}</td>
                  <td className="td text-xs text-ink2">{d.fw ?? '–'}{d.ip && <span className="block text-muted">{d.ip}</span>}</td>
                  <td className="td">
                    <button className="btn-ghost h-8 w-8 px-0" onClick={() => setMenu(d)} aria-label={`Actions for ${d.id}`}>
                      <MoreHorizontal size={16} />
                    </button>
                  </td>
                </tr>
              );
            })}
            {devices.length === 0 && (
              <tr>
                <td colSpan={8} className="td py-10 text-center text-muted">No devices have connected yet. Flash an ESP32 with the SVE firmware and power it on.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <Modal open={!!menu} onClose={() => setMenu(null)} title={`Device ${menu?.id ?? ''}`}>
        {menu && (
          <div className="space-y-2">
            <button className="btn-outline w-full justify-start" onClick={() => { command(menu, 'identify'); setMenu(null); }}>
              <Lightbulb size={16} /> Identify (blink LED)
            </button>
            <button className="btn-outline w-full justify-start" onClick={() => { command(menu, 'reboot'); setMenu(null); }}>
              <RotateCcw size={16} /> Reboot
            </button>
            <button
              className="btn-outline w-full justify-start"
              onClick={() => {
                if (confirm('Reset the stroke counter stored on this device to 0? Production already recorded is kept.')) command(menu, 'reset_counter');
                setMenu(null);
              }}
            >
              <RotateCcw size={16} /> Reset device counter
            </button>
            <button
              className="btn-danger w-full justify-start"
              onClick={async () => {
                if (!confirm('Remove this device? It re-registers if it connects again. Production history is kept.')) return;
                await api(`/devices/${encodeURIComponent(menu.id)}`, { method: 'DELETE' }).catch((e) => setError(e.message));
                setMenu(null);
                load();
              }}
            >
              <Trash2 size={16} /> Remove device
            </button>
          </div>
        )}
      </Modal>
    </section>
  );
}
