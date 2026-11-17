import { useEffect, useState } from 'react';
import { CalendarRange } from 'lucide-react';
import { api, type RangeParam } from '../lib/api';
import type { Shift } from '../lib/types';
import { Modal } from './ui';

/** Time window selector: current shift, today, yesterday, each shift's latest run, or a custom range. */
export function RangePicker({ value, onChange, label }: { value: RangeParam; onChange: (r: RangeParam) => void; label?: string }) {
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [customOpen, setCustomOpen] = useState(false);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  useEffect(() => {
    api<Shift[]>('/shifts').then(setShifts).catch(() => {});
  }, []);

  return (
    <>
      <div className="flex items-center gap-2">
        <label className="sr-only" htmlFor="range">Time range</label>
        <select
          id="range"
          className="input h-9 w-auto pr-8 font-medium"
          value={value.range}
          onChange={(e) => {
            if (e.target.value === 'custom') setCustomOpen(true);
            else onChange({ range: e.target.value });
          }}
        >
          <option value="current">Current shift</option>
          <option value="today">Today</option>
          <option value="yesterday">Yesterday</option>
          {shifts.length > 0 && (
            <optgroup label="Latest shift">
              {shifts.map((s) => (
                <option key={s.id} value={`shift:${s.id}`}>
                  Shift {s.name} ({s.startTime}–{s.endTime})
                </option>
              ))}
            </optgroup>
          )}
          <option value="custom">Custom range…</option>
        </select>
        {label && <span className="hidden text-sm text-muted lg:inline">{label}</span>}
      </div>

      <Modal open={customOpen} onClose={() => setCustomOpen(false)} title={<span className="flex items-center gap-2"><CalendarRange size={18} /> Custom range</span>}>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            onChange({ range: 'custom', from, to });
            setCustomOpen(false);
          }}
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="from">From</label>
              <input id="from" type="datetime-local" className="input" value={from} onChange={(e) => setFrom(e.target.value)} required />
            </div>
            <div>
              <label className="label" htmlFor="to">To</label>
              <input id="to" type="datetime-local" className="input" value={to} onChange={(e) => setTo(e.target.value)} required />
            </div>
          </div>
          <button className="btn-primary w-full" disabled={!from || !to || to <= from}>Apply</button>
        </form>
      </Modal>
    </>
  );
}
