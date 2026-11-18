#!/usr/bin/env node
// Creates demo presses + products through the API, assigns the simulator devices
// (SIM-001..) to presses and starts a production run on each.
// Run the simulator first so the devices have registered.
//
// Usage: node seed.mjs [--api http://localhost:4000/api] [--user admin] [--password admin123] [--count 10]
const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, arr) => {
    if (a.startsWith('--')) acc.push([a.slice(2), arr[i + 1]]);
    return acc;
  }, []),
);
const API = args.api ?? 'http://localhost:4000/api';
const COUNT = Number(args.count ?? 10);
let token = '';

async function call(method, path, body) {
  const res = await fetch(API + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${path}: ${data.error ?? res.status}`);
  return data;
}

const login = await call('POST', '/auth/login', { username: args.user ?? 'admin', password: args.password ?? 'admin123' });
token = login.token;

const productDefs = [
  ['SVE-BRK-101', 'Brake bracket LH', 2, 3360],
  ['SVE-BRK-102', 'Brake bracket RH', 2, 3360],
  ['SVE-CLP-210', 'Hose clamp 32mm', 4, 6720],
  ['SVE-WSH-055', 'Spring washer M8', 8, 13440],
  ['SVE-PLT-330', 'Mounting plate', 1, 1680],
  ['SVE-HNG-412', 'Door hinge leaf', 2, 3360],
  ['SVE-BKT-520', 'Seat frame bracket', 1, 1680],
  ['SVE-REI-610', 'Reinforcement panel', 1, 1680],
  ['SVE-CLP-215', 'Hose clamp 40mm', 4, 6720],
  ['SVE-TAB-707', 'Battery tab', 6, 10080],
  ['SVE-SHM-808', 'Shim 0.5mm', 6, 10080],
  ['SVE-GSK-909', 'Exhaust gasket', 2, 3360],
];

const existingProducts = await call('GET', '/products');
const productIds = [];
for (const [partNo, name, pps, tph] of productDefs) {
  const found = existingProducts.find((p) => p.partNo === partNo);
  const id = found ? found.id : (await call('POST', '/products', { partNo, name, partsPerStroke: pps, targetPerHour: tph, maxSpm: 50 })).id;
  productIds.push(id);
}

const existingPresses = await call('GET', '/presses');
const devices = await call('GET', '/devices');
const tonnages = [63, 100, 150, 200, 250, 315];
for (let i = 0; i < COUNT; i++) {
  const name = `P-${String(i + 1).padStart(2, '0')}`;
  const found = existingPresses.find((p) => p.name === name);
  const pressId = found
    ? found.id
    : (await call('POST', '/presses', { name, line: i < COUNT / 2 ? 'Line 1' : 'Line 2', tonnage: tonnages[i % tonnages.length], sortOrder: i + 1 })).id;
  const devId = `SIM-${String(i + 1).padStart(3, '0')}`;
  if (devices.find((d) => d.id === devId)) await call('PUT', `/devices/${devId}`, { name: `ESP ${name}`, pressId });
  else console.warn(`device ${devId} has not registered yet; start the simulator first`);
  if (!found?.productId) await call('POST', `/presses/${pressId}/changeover`, { productId: productIds[i % productIds.length] });
}
console.log(`Seeded ${productDefs.length} products and ${COUNT} presses.`);
