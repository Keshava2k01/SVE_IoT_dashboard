import { useState } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { Header } from '../components/Header';
import { CrudSection } from '../components/Crud';
import { DevicesSection } from '../components/DevicesSection';
import { RatesSection } from '../components/RatesSection';
import { ErrorText } from '../components/ui';
import { useAuth } from '../lib/auth';
import { api } from '../lib/api';
import type { Press, Product, Shift, User } from '../lib/types';
import { fmt } from '../lib/format';

const TABS = [
  { key: 'devices', label: 'Devices' },
  { key: 'presses', label: 'Presses' },
  { key: 'products', label: 'Products' },
  { key: 'speeds', label: 'Speed overrides' },
  { key: 'shifts', label: 'Shifts' },
  { key: 'users', label: 'Users' },
  { key: 'account', label: 'My account' },
] as const;

export default function Settings() {
  const { can, ready, user } = useAuth();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') ?? 'devices';

  if (!ready) return null;
  if (!user || !can('admin')) return <Navigate to="/" replace />;

  return (
    <>
      <Header />
      <main className="mx-auto max-w-[1400px] px-4 py-5 sm:px-6">
        <h1 className="text-xl font-semibold">Settings</h1>
        <nav className="mt-4 flex gap-1 overflow-x-auto border-b border-line" aria-label="Settings sections">
          {TABS.map((t) => (
            <button
              key={t.key}
              onClick={() => setParams({ tab: t.key })}
              className={`-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm ${tab === t.key ? 'border-accent font-medium text-ink' : 'border-transparent text-ink2 hover:text-ink'}`}
            >
              {t.label}
            </button>
          ))}
        </nav>
        <div className="mt-5">
          {tab === 'devices' && <DevicesSection />}
          {tab === 'presses' && (
            <CrudSection<Press>
              title="Presses"
              description="Each press gets one ESP32 counter (assign it on the Devices tab). Line groups presses for filtering; order sets their position on the dashboard."
              endpoint="/presses"
              empty="No presses yet. Add your first press."
              defaults={{ sortOrder: 0 }}
              columns={[
                { label: 'Name', render: (r) => <span className="font-medium">{r.name}</span> },
                { label: 'Line', render: (r) => r.line ?? '–' },
                { label: 'Tonnage', render: (r) => (r.tonnage ? `${r.tonnage} T` : '–') },
                { label: 'Device', render: (r) => (r.deviceId ? <span className="font-mono text-xs">{r.deviceId}</span> : <span className="text-muted">none</span>) },
                { label: 'Order', render: (r) => r.sortOrder, right: true },
              ]}
              fields={[
                { key: 'name', label: 'Press name', required: true, placeholder: 'P-01' },
                { key: 'line', label: 'Line / area', placeholder: 'Line 1' },
                { key: 'tonnage', label: 'Tonnage (T)', type: 'number' },
                { key: 'sortOrder', label: 'Display order', type: 'number' },
              ]}
            />
          )}
          {tab === 'products' && (
            <CrudSection<Product>
              title="Products"
              description="Parts made on the presses. Parts per stroke turns strokes into parts (e.g. a 4-cavity die = 4). Target per hour drives the achievement %. Max strokes/min is the die's best speed and drives OEE. Products with history can only be archived (untick Active)."
              endpoint="/products"
              empty="No products yet."
              deleteLabel="Delete"
              defaults={{ partsPerStroke: 1, targetPerHour: 0, active: true }}
              columns={[
                { label: 'Part no', render: (r) => <span className="font-medium">{r.partNo}</span> },
                { label: 'Name', render: (r) => r.name },
                { label: 'Customer', render: (r) => r.customer ?? '–' },
                { label: 'Parts/stroke', render: (r) => r.partsPerStroke, right: true },
                { label: 'Target/hour', render: (r) => fmt(r.targetPerHour), right: true },
                { label: 'Max SPM', render: (r) => r.maxSpm ?? <span className="text-bad">not set</span>, right: true },
                { label: 'Status', render: (r) => (r.active ? 'Active' : <span className="text-muted">Archived</span>) },
              ]}
              fields={[
                { key: 'partNo', label: 'Part number', required: true },
                { key: 'name', label: 'Description', required: true },
                { key: 'customer', label: 'Customer' },
                { key: 'partsPerStroke', label: 'Parts per stroke', type: 'number', required: true, hint: 'Number of parts each press stroke makes' },
                { key: 'targetPerHour', label: 'Target parts per hour', type: 'number', required: true },
                {
                  key: 'maxSpm',
                  label: 'Max strokes per minute (for OEE)',
                  type: 'number',
                  hint: 'Fastest this die can run. Max parts/hour = this × parts per stroke × 60. Press-specific speeds go in Speed overrides.',
                },
                { key: 'active', label: 'Active (can be selected at changeover)', type: 'checkbox' },
              ]}
            />
          )}
          {tab === 'speeds' && <RatesSection />}
          {tab === 'shifts' && (
            <CrudSection<Shift>
              title="Shifts"
              description="Shift times decide the 'Current shift' view and reports. A shift may cross midnight (e.g. 22:00–06:00). The first shift's start is when the production day begins."
              endpoint="/shifts"
              empty="No shifts. The dashboard falls back to calendar days."
              defaults={{ sortOrder: 0 }}
              columns={[
                { label: 'Shift', render: (r) => <span className="font-medium">{r.name}</span> },
                { label: 'Start', render: (r) => r.startTime },
                { label: 'End', render: (r) => r.endTime },
                { label: 'Order', render: (r) => r.sortOrder, right: true },
              ]}
              fields={[
                { key: 'name', label: 'Name', required: true, placeholder: 'A' },
                { key: 'startTime', label: 'Start', type: 'time', required: true },
                { key: 'endTime', label: 'End', type: 'time', required: true },
                { key: 'sortOrder', label: 'Order', type: 'number' },
              ]}
            />
          )}
          {tab === 'users' && (
            <CrudSection<User & { password?: string }>
              title="Users"
              description="Viewer: dashboard only. Supervisor: can also do changeovers. Admin: full setup."
              endpoint="/users"
              empty="No users."
              defaults={{ role: 'supervisor' }}
              columns={[
                { label: 'Username', render: (r) => <span className="font-medium">{r.username}</span> },
                { label: 'Role', render: (r) => <span className="capitalize">{r.role}</span> },
              ]}
              fields={[
                { key: 'username', label: 'Username', required: true },
                { key: 'password', label: 'Password', type: 'password', hint: 'At least 6 characters. Leave blank to keep the current password.' },
                {
                  key: 'role',
                  label: 'Role',
                  type: 'select',
                  options: [
                    { value: 'viewer', label: 'Viewer' },
                    { value: 'supervisor', label: 'Supervisor' },
                    { value: 'admin', label: 'Admin' },
                  ],
                },
              ]}
            />
          )}
          {tab === 'account' && <ChangePassword />}
        </div>
      </main>
    </>
  );
}

function ChangePassword() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  return (
    <section className="card max-w-md p-5">
      <h2 className="font-semibold">Change password</h2>
      <form
        className="mt-4 space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setError(null);
          setMsg(null);
          try {
            await api('/auth/password', { method: 'POST', body: { current, next } });
            setMsg('Password changed.');
            setCurrent('');
            setNext('');
          } catch (err: any) {
            setError(err.message);
          }
        }}
      >
        <div>
          <label className="label" htmlFor="cur">Current password</label>
          <input id="cur" type="password" className="input" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" />
        </div>
        <div>
          <label className="label" htmlFor="new">New password</label>
          <input id="new" type="password" className="input" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" minLength={6} />
        </div>
        <ErrorText error={error} />
        {msg && <p className="text-sm text-good">{msg}</p>}
        <button className="btn-primary" disabled={!current || next.length < 6}>Change password</button>
      </form>
    </section>
  );
}
