// Development: read server/.env if present. Real environment variables (e.g. from Docker) take precedence.
try {
  process.loadEnvFile();
} catch {
  /* no .env file: use the environment as-is */
}

function num(v: string | undefined, def: number) {
  const n = Number(v);
  return Number.isFinite(n) && v !== undefined && v !== '' ? n : def;
}

export const config = {
  port: num(process.env.PORT, 4000),
  databaseUrl: process.env.DATABASE_URL ?? 'postgres://sve:change-me-db@localhost:5432/sve_iot',
  mqttUrl: process.env.MQTT_URL ?? 'mqtt://localhost:1883',
  mqttUsername: process.env.MQTT_USERNAME || undefined,
  mqttPassword: process.env.MQTT_PASSWORD || undefined,
  jwtSecret: process.env.JWT_SECRET ?? 'dev-secret',
  adminUser: process.env.ADMIN_USER ?? 'admin',
  adminPassword: process.env.ADMIN_PASSWORD ?? 'admin123',
  tz: process.env.PLANT_TZ ?? 'Asia/Kolkata',
  idleMinutes: num(process.env.IDLE_MINUTES, 3),
  /** A device with no message for this long is marked offline (firmware sends every 5 s). */
  offlineSeconds: num(process.env.OFFLINE_SECONDS, 60),
  publicDashboard: (process.env.PUBLIC_DASHBOARD ?? 'true') !== 'false',
  /** Supervisors may reset a press's count only this long after its first stroke (admins: any time). */
  resetWindowMinutes: num(process.env.RESET_WINDOW_MINUTES, 30),
  /** Built dashboard (web/dist) to serve from this server. Unset in Docker/dev (nginx / Vite serve it). */
  webDir: process.env.WEB_DIR || undefined,
  topicPrefix: 'sve/v1/dev',
};
