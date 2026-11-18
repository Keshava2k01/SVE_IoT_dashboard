# SVE Press Production Monitor

Live stroke and part counts for every press at Sree Vaari Enterprises, on one page.

An industrial ESP32 on each press counts the stroke pulse from the PLC and sends its running total to a server on the plant LAN. The server turns strokes into parts using the part currently running on that press (parts per stroke), and the dashboard shows every press live.

```
ESP32 (one per press) ──MQTT──▶ Mosquitto ──▶ Node server ──▶ TimescaleDB
                                                  │
                                         REST + WebSocket
                                                  ▼
                                    Dashboard (browser / shop-floor TV)
```

| Folder | What it is |
|---|---|
| `firmware/` | ESP32 firmware (PlatformIO, Arduino) |
| `server/` | API, MQTT ingest, database migrations (Node.js + TypeScript) |
| `web/` | Dashboard (React + Tailwind + Recharts) |
| `deploy/` | `docker-compose.yml` for the whole stack |
| `tools/simulator/` | Fake ESP32s for testing and demos without hardware |

---

## 1. Install the server (plant PC)

You need a Windows or Linux PC that stays on, connected to the plant LAN, with [Docker](https://docs.docker.com/get-docker/) installed.

```bash
cd deploy
cp .env.example .env        # then edit: passwords, JWT secret
docker compose up -d --build
```

- Dashboard: `http://<server-ip>/`
- First login: the `ADMIN_USER` / `ADMIN_PASSWORD` from `.env` (default `admin` / `admin123`). **Change it** in Settings → My account.
- Give the PC a **fixed IP address** (DHCP reservation on the router). The ESP32s connect to it by IP.
- Firewall: allow inbound TCP **80** (dashboard) and **1883** (MQTT from the ESP32s).

## 2. Set up presses and parts

Sign in as admin and open **Settings**:

1. **Products**: part number, description, **parts per stroke** (cavities in the die) and **target per hour**.
2. **Presses**: name (P-01 …), line, tonnage, display order.
3. **Shifts**: defaults are A 06:00–14:00, B 14:00–22:00, C 22:00–06:00. The production day starts at the first shift.
4. **Users**: *viewer* (dashboard only), *supervisor* (can do changeovers), *admin* (everything).

## 3. Connect an ESP32 (adding a press)

1. Flash the firmware (see section 5).
2. Power it on. It opens a WiFi hotspot **`SVE-Setup-XXXXXX`** (password `sve12345`).
3. Join that hotspot from a phone, and the setup page opens (or go to `192.168.4.1`). Choose the plant WiFi, enter its password and the **server IP**.
4. Within seconds the device appears in **Settings → Devices** as *waiting for a press*. The dashboard also shows a banner. Pick its press.
5. Not sure which box is which? Use **Identify**: the LED on that unit blinks fast for 10 s.

To replace a faulty unit, assign the new device to the same press. The old one is unassigned automatically.

## 4. Daily use: changeover

When a press switches to a different part, a supervisor taps **Change** on the press card and picks the new part. Strokes from that moment count toward the new part; earlier production stays with the previous one. Each changeover is recorded with time and user, and shows in the press detail panel and the CSV report.

Other dashboard features:
- **Range**: current shift, today, yesterday, any shift, or a custom range.
- **TV mode**: `http://<server-ip>/?kiosk=1` hides all controls, for a wall screen.
- **Export CSV**: one row per production run (press, part, start, end, strokes, parts, target, achievement %). Opens in Excel.
- Click a press card for its 5-minute chart and run history.

### Resetting setup strokes

At the start of a shift (or after a die change) a press usually does some trial strokes before real production. To keep them out of the count, tap **Reset** on the press card (or in the press details):

- It removes everything the press counted **since the shift started, or since the last changeover** if one happened later in the shift. Counting continues from zero.
- **Supervisors** can reset within **30 minutes of the press's first stroke** (the button shows the minutes left; set `RESET_WINDOW_MINUTES` to change it). **Admins** can reset any time during the shift or run.
- A reset needs **two confirmations**: the first pop-up shows what will be removed, then **"Are you sure?"** ("Yes, reset" / "No, go back").
- **Undo (admins only):** if a supervisor resets by mistake, an admin opens the press details and clicks **Undo** on that reset in the reset log; the removed strokes count again. To undo an older reset, first pick a range that includes it (e.g. Yesterday). The log keeps the entry, marked "Undone by …".
- Nothing is deleted: the strokes are cancelled by correction entries, and each reset is logged (who, when, how many). The log shows in the press details, and the CSV has a "Strokes reset (setup)" column.
- The ESP32's own counter is not touched.
- The removed time still counts toward OEE (all shift time counts), only the parts are removed.

### OEE

**OEE = actual parts ÷ max possible parts × 100**, shown for every press and for the whole plant, updating live.

- **Max possible parts** = max strokes/min × parts per stroke × 60 × **all elapsed time** in the selected period. Stops, idle time, offline time and time with no part selected all lower OEE.
- **Max strokes/min** is set per product (Settings → Products: the die's best speed). If a part runs at a different max speed on a particular press, add a **Speed override** for that press + part (Settings → Speed overrides). Only the exceptions need an override.
- Time with no part selected counts at the speed of the last part that ran on that press. Time before a press's first-ever run is not counted.
- A press running a part that has no max speed shows OEE as "–" and is left out of plant OEE until the speed is set (the OEE tile says how many presses are included).
- Plant OEE = total parts ÷ total max possible parts across the included presses, so busy, fast presses weigh more.
- Changing a max speed or override recalculates OEE for past periods too: useful for correcting a wrong value, but past reports will change.
- The CSV report adds **Max parts** and **Run OEE %** per run. Run OEE covers only that run's own time, so it reads higher than the press OEE on the dashboard, which also counts time with no part selected.
- Rule of thumb: 85%+ is world class; under 60% (shown in amber) needs attention.

Status meanings: **Running** = stroke in the last `IDLE_MINUTES` (default 3). **Idle** = device online but no strokes. **Offline** = device not heard from for 60 s (power cut, WiFi down).

## 5. Firmware and wiring

### Wiring

Use an industrial ESP32 board with **opto-isolated 24 V digital inputs** (e.g. Norvi, KinCony or Olimex ESP32-PoE-ISO class boards). Never connect 24 V directly to an ESP32 pin.

The stroke signal comes from a **cam switch on the crankshaft** (a cam limit switch, or a proximity sensor reading a cam): 24 V on/off, one pulse per stroke. It counts what the press physically does and is independent of the PLC.

```
Cam switch / proximity sensor (24 V, one pulse per stroke) ──▶ isolated DI+ on ESP32 board
Sensor 0 V                                                 ──▶ DI− / COM
Isolated input's ESP32 side                                ──▶ GPIO set as PULSE_PIN in firmware/include/config.h
```

A PLC output that pulses once per completed stroke works the same way, wired identically.

**Checks for the maintenance team:**
- **Exactly one pulse per stroke**, at a fixed crank angle (e.g. top dead centre), not a signal that stays on while the press runs.
- **Pulse length at top speed ≥ about 10 ms.** The firmware ignores a second pulse within 40 ms of the last one (`STROKE_LOCKOUT_MS`, contact-bounce filter), which allows up to ~1500 strokes/min.
- **PNP (sourcing) vs NPN (sinking):** the sensor's output type must match the board's isolated input, or the input never triggers. Most 24 V industrial inputs expect PNP.
- **Input polarity:** `PULSE_ACTIVE_LOW` in `config.h` (default `true`, typical for opto-isolated inputs that pull the GPIO low when 24 V is present). Set `false` if your board's input goes high. With the wrong setting, every stroke is still counted once but slightly late, at the end of the pulse instead of the start; bench-test to confirm.
- **Shielded cable**, routed away from motor and VFD cables.
- Inching and setup strokes are counted like any other; remove them with the **Reset** button (see §4).

### Configure and flash

Edit `firmware/include/config.h` for your board: `PULSE_PIN`, `PULSE_ACTIVE_LOW`, `LED_PIN`, and `STROKE_LOCKOUT_MS` (debounce, default 40 ms; raise it if you see double counts).

```bash
cd firmware
pio run -t upload          # needs PlatformIO (VS Code extension or `pip install platformio`)
pio device monitor         # serial log at 115200
```

Hold the BOOT button for 5 s to clear the WiFi and server settings and reopen the setup hotspot. The stroke counter is kept.

### How counting stays accurate

- Pulses are counted by an interrupt with a lockout window (debounce).
- The device keeps a **running total in flash** and sends that total every 5 s, not individual strokes. The server works out the difference between totals, so a lost message, a WiFi outage or a server restart loses nothing: the strokes arrive with the next total.
- On a sudden power cut, at most `SAVE_EVERY_STROKES − 1` (default 9) strokes can be lost.
- Strokes counted while WiFi was down are recorded at the time they reach the server. A long outage that crosses a shift change is credited to the shift in which the device reconnects.

### MQTT contract

| Topic | Payload | When |
|---|---|---|
| `sve/v1/dev/<id>/count` | `{"cum":123456,"seq":42,"ts":1731830000}` | every 5 s |
| `sve/v1/dev/<id>/status` (retained) | `{"online":true,"fw":"1.0.0","ip":"…","rssi":-61,"uptime":3600}`; last will `{"online":false}` | on connect, every 30 s |
| `sve/v1/dev/<id>/cmd` (to device) | `{"cmd":"identify"}`, `reset_counter`, `reboot`, `{"cmd":"ota","url":"http://…/firmware.bin"}` | from Settings |

`<id>` is `SVE-` plus the last 3 bytes of the MAC address. Any device that speaks this contract (another microcontroller, a PLC with an MQTT client, a gateway) works with no server changes.

## 6. Try it without hardware

```bash
cd deploy && docker compose up -d --build
cd ../tools/simulator && npm install
node simulate.mjs --count 10          # 10 fake presses (keep running)
node seed.mjs                         # in a second terminal: demo parts + presses, assigns SIM devices
```

Open `http://localhost/`. Use `--count 50` for a load test and `--speed 5` for faster demo numbers.

## 7. Development

```bash
cd deploy && docker compose up -d db mosquitto
cd server && cp .env.example .env && npm install && npm run dev     # API on :4000
cd web && npm install && npm run dev                                # http://localhost:5173
cd server && npm test                                               # unit tests (counting + shift logic)
```

Do not run the dev server and the Docker `server` container at the same time: both would read the same MQTT messages and record strokes twice. Stop one with `docker compose stop server`.

## 8. Environment settings

There are two env files for two ways of running the server. Only one is used at a time.

| File | Used by | When |
|---|---|---|
| `deploy/.env` | `docker compose` | **Production** on the plant PC |
| `server/.env` | `npm run dev` | Development on a laptop |

Copy each from its `.env.example`. Both are git-ignored, so passwords never get committed. If a variable is set in the shell as well as in a file, the shell value wins.

Gotchas:
- **`POSTGRES_PASSWORD` is only applied when the database is first created.** Changing it later in `.env` breaks the server's connection. To change it: `docker exec -it sve-iot-db-1 psql -U sve -d sve_iot -c "ALTER USER sve PASSWORD 'new'"`, then update `.env` and run `docker compose up -d`.
- **`ADMIN_USER` / `ADMIN_PASSWORD` only create the first admin** when there are no users yet. After that, change passwords in Settings.
- **Changing `JWT_SECRET` signs everyone out.**
- After editing `deploy/.env`, run `docker compose up -d` (no rebuild needed) to apply it.

## 9. Operations

- **Backup** (daily, e.g. Windows Task Scheduler):
  `docker exec sve-iot-db-1 pg_dump -U sve sve_iot > backup-%date%.sql`
- **Data volume**: raw stroke rows are compressed after 7 days. Charts and reports read a 1-minute summary table that TimescaleDB keeps up to date, so the dashboard stays fast as history grows.
- **Updating**: `git pull` then `docker compose up -d --build`. Database migrations run automatically.
- **MQTT security**: the broker accepts anonymous connections on the LAN by default. Firmware 1.0.0 connects without a username, so keep the broker on an isolated plant network/VLAN. Adding broker passwords (see `deploy/mosquitto.conf`, plus `MQTT_USERNAME` / `MQTT_PASSWORD` for the server) also needs credential fields added to the firmware's setup portal.
- **Remote viewing** (owners off-site): use a VPN or Tailscale on the server PC rather than exposing ports to the internet.
