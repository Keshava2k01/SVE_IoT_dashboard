# SVE Press Production Monitor

Live stroke and part counts for every press at Sree Vaari Enterprises, on one page.

An industrial ESP32 board (Waveshare ESP32-S3-POE-ETH-8DI-8RO) on each press counts the stroke pulse from a cam switch on the crankshaft and sends its running total to a server on the plant LAN. The server turns strokes into parts using the part currently running on that press (parts per stroke), and the dashboard shows every press live.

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
2. Power it on. It opens a WiFi hotspot **`SVE-Setup-XXXXXX`** (password `sve12345`); the RGB LED blinks amber.
3. Join that hotspot from a phone, and the setup page opens (or go to `192.168.4.1`). Tap **Configure WiFi**, choose the plant WiFi (the same network as the server PC), enter its password, the **server IP** and port **1883**, then **Save**.
4. **Stay on the hotspot for about 20 s after Save.** The board needs that time to join the WiFi and store the settings; leaving early can lose them.
5. The LED turns **solid green** once the board reaches the server. Within seconds the device appears in **Settings → Devices** as *waiting for a press*. The dashboard also shows a banner. Pick its press.
6. Not sure which box is which? Use **Identify**: the LED on that unit blinks blue for 10 s.

The server IP is the IP of the server PC on the plant network (on Windows: `ipconfig`, the IPv4 address of the WiFi/Ethernet adapter). It **must not change**: see §1 (fixed IP) and §10 if it did.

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

### The board

**Waveshare ESP32-S3-POE-ETH-8DI-8RO** (ESP32-S3, 16 MB flash, 8 MB PSRAM, 8 opto-isolated digital inputs, 8 relays, Ethernet/PoE, RS485). The firmware uses WiFi; Ethernet and the relays are not used yet.

| Board part | GPIO | Used for |
|---|---|---|
| **DI1** (terminal) | **GPIO4** | Stroke input. Measured: the GPIO reads LOW while 24 V is on DI1 (`PULSE_ACTIVE_LOW true`) |
| WS2812 RGB LED | GPIO38 | Status LED |
| BOOT button | GPIO0 | Hold 5 s = WiFi/server setup (see §10) |
| I2C SDA / SCL | GPIO42 / GPIO41 | Clock chip + relay chip (not used by the firmware) |
| Pin header, free | GPIO1, 2, 3, 21 | Spare |

Power: USB-C (fine for testing) or the **7–36 V DC** screw terminal.

### Wiring the cam switch

The stroke signal comes from a **cam switch on the crankshaft**: one pulse per stroke. It counts what the press physically does and is independent of the PLC. Never connect 24 V directly to an ESP32 pin; always go through the board's DI terminals.

The DI1 input only lights (and counts) when **current flows from DI1 to COM**. How to wire depends on the sensor:

**Plain cam contact / limit switch (2 wires, "completes the circuit"):** it supplies no voltage, so put a 24 V DC supply in the loop. This is the setup tested at SVE:

```
24 V supply (+) ──── cam contact ──── DI1
24 V supply (−) ──────────────────── COM
```

**PNP proximity sensor (3 wires):** brown → +24 V, blue → 0 V **and COM**, black (signal) → DI1.

**NPN proximity sensor (3 wires):** brown → +24 V, blue → 0 V, COM → **+24 V**, black → DI1. (The inputs are bidirectional, so no firmware change, but bench-test the count after wiring.)

- Leave **DGND** unconnected; the cam circuit only needs DI1 and COM.
- **Test with a meter:** with the cam closed, DI1 to COM reads about 24 V and the board's small **DI1 LED lights**. If the DI1 LED doesn't light, the board can't count: fix the wiring first.
- A PLC output that pulses once per completed stroke works the same way.

**Checks for the maintenance team:**
- **Exactly one pulse per stroke**, at a fixed crank angle (e.g. top dead centre), not a signal that stays on while the press runs.
- **Pulse length at top speed ≥ about 10 ms.** The firmware ignores a second pulse within 40 ms of the last one (`STROKE_LOCKOUT_MS`, contact-bounce filter), which allows up to ~1500 strokes/min.
- **Input polarity:** `PULSE_ACTIVE_LOW true` in `config.h` is correct for this board (measured). Only change it for a different board.
- **Shielded cable**, routed away from motor and VFD cables, shield grounded at the cabinet end only. Loose or unshielded wires can give short false pulses (seen as ~40 ms blips on several inputs while wiring).
- Inching and setup strokes are counted like any other; remove them with the **Reset** button (see §4).

### Configure and flash

Settings live in `firmware/include/config.h`: `PULSE_PIN`, `PULSE_ACTIVE_LOW`, `RGB_LED_PIN`, `STATUS_LED_BRIGHTNESS`, and `STROKE_LOCKOUT_MS` (debounce, default 40 ms; raise it if you see double counts). They are already set for the Waveshare board.

Flashing needs **PlatformIO** (VS Code extension). In VS Code, open the **`firmware/` folder** itself (File → Open Folder), not the repo root, or PlatformIO won't find the project. Connect the board by USB-C; it shows up as a COM port (e.g. `COM5`, "USB Serial Device") with no driver needed.

- **Build:** ✓ button in the bottom bar (or `pio run`). The first build downloads the ESP32 toolchain and takes ~6 min.
- **Upload:** → button (or `pio run -t upload`). Uploading keeps the saved WiFi/server settings and the stroke total.
- **Serial log:** plug button (or `pio device monitor`, 115200 baud).

If the upload can't connect, put the board in download mode: hold **BOOT**, press and release **RESET**, release BOOT, upload again, then press RESET.

On Windows 11, **Smart App Control** blocks PlatformIO's programs ("An Application Control policy has blocked this file"). It has to be turned off (Windows Security → App & browser control → Smart App Control) before PlatformIO can install or build.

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

## 10. Device troubleshooting

### Status LED (RGB LED on the board)

| LED | Meaning |
|---|---|
| Solid **green**, blinks off briefly on each stroke | Connected to the server, counting |
| **Amber**, slow blink | Not connected: no WiFi, or WiFi OK but the server can't be reached |
| **Blue**, fast blink (10 s) | Identify (sent from Settings → Devices) |
| Off | No power, or firmware not running |

### Restart the WiFi setup (new WiFi, new password, or the server IP changed)

1. **Hold the BOOT button for 5 seconds** while the board is running. Do **not** press RESET at the same time (that enters firmware-download mode).
2. The board clears its WiFi and server settings and restarts. **The stroke total is kept.** The LED blinks amber and the hotspot **`SVE-Setup-XXXXXX`** appears (XXXXXX = last 6 characters of the device ID, e.g. `SVE-Setup-D8EEE4`).
3. Join it from a phone (password `sve12345`), open `192.168.4.1` → **Configure WiFi**, pick the WiFi, enter its password, the **server IP** and port **1883**, **Save**, and stay on the hotspot ~20 s.
4. The LED turns solid green once it reaches the server.

Pressing **RESET** alone just restarts the board with its saved settings (useful after a power or WiFi glitch). If the saved WiFi can't be found at startup, the setup hotspot opens by itself.

### Device shows Offline on the dashboard

1. **Check the LED.** Amber = the board can't reach the server.
2. **Did the server PC's IP change?** Run `ipconfig` on the server PC. If the IPv4 address is different from the one entered on the boards, every board loses the server. Either give the PC back its old IP, or redo the WiFi setup above on each board with the new IP. Avoid this with a **fixed IP / DHCP reservation** for the server PC (§1). Phone hotspots change the address often, so don't use one for the plant.
3. **Is the board on the same network as the server?** It must join the WiFi the server PC is on.
4. **Is the server running?** `cd deploy && docker compose ps` should show `mosquitto`, `server`, `db`, `web` all Up. Start with `docker compose up -d`.
5. **Can the network reach the broker?** From another PC on the LAN: `Test-NetConnection <server-ip> -Port 1883` (PowerShell) must say `True`. If not, allow inbound TCP 1883 in the server PC's firewall.

### Device is online but the count doesn't go up

- Watch the board's **DI1 LED** when the cam triggers. If it never lights, no current flows through the input: check the wiring (§5). A plain cam contact needs a 24 V supply in the loop: +24 V → contact → DI1, 0 V → COM.
- If the DI1 LED lights but the count stays the same, check the press is assigned to the device (Settings → Devices) and look at the serial log.

### Dashboard count is lower than expected

- Check the press's **reset log** (press details). A **Reset** removes strokes from the dashboard on purpose; an admin can **Undo** it.
- The board's own total never goes down: the `cum` value in its status message (or `docker compose exec mosquitto mosquitto_sub -t 'sve/v1/dev/<id>/#' -v -C 2`) is the raw stroke count since it was installed.

### Watch the board's live log

Connect the board to a PC by USB-C and open the serial monitor (§5, 115200 baud). Useful lines:
- `SVE stroke counter 1.0.0  id=SVE-XXXXXX  total=…`: board started; shows its ID and saved stroke total.
- `[wifi] not configured: join hotspot …`: no saved WiFi; do the setup.
- `[mqtt] connecting to <ip>:1883` then `[mqtt] connected`: reached the server. `failed rc=-2` means the server IP is wrong or unreachable.
- `nvs_get_str len fail: mqttHost NOT_FOUND`: normal on first start (no server saved yet).

## 11. Windows Server without Docker

Use this when Docker can't run Linux containers, for example on Windows Server 2019 or on a domain controller. Each part is installed as a Windows service, and the Node server serves the dashboard itself on **port 8080**. Port 80 is usually taken by IIS. Run every step in an **administrator** PowerShell. The paths assume the repo is at `E:\SVE_IoT_dashboard`.

1. **Install the software:**
   - [Node.js 22 LTS](https://nodejs.org/)
   - [PostgreSQL 16](https://www.postgresql.org/download/windows/). Remember the `postgres` password you choose.
   - [TimescaleDB for Windows](https://docs.timescale.com/self-hosted/latest/install/installation-windows/), the PostgreSQL 16 build. Unzip it, run `setup.exe` as admin and accept the settings it proposes.
   - [Mosquitto](https://mosquitto.org/download/)
   - [NSSM](https://nssm.cc/download). Use the 2.24-101 pre-release: 2.24 has a service-start bug on Windows 10 / Server 2016 and later. Put the `win64\nssm.exe` somewhere permanent, e.g. `C:\Tools\nssm.exe`.
2. **Set up the database.** Restart PostgreSQL so TimescaleDB loads, then create the user and database:
   ```powershell
   Restart-Service postgresql-x64-16
   & "C:\Program Files\PostgreSQL\16\bin\psql.exe" -U postgres -c "CREATE ROLE sve LOGIN PASSWORD 'choose-a-password'" -c "CREATE DATABASE sve_iot OWNER sve"
   & "C:\Program Files\PostgreSQL\16\bin\psql.exe" -U postgres -d sve_iot -c "CREATE EXTENSION IF NOT EXISTS timescaledb"
   ```
   The last command is needed because `sve` is not a superuser, so the server's first migration can't create the extension itself.
   In `C:\Program Files\PostgreSQL\16\data\postgresql.conf`, set `listen_addresses = 'localhost'` so the database is only reachable from this PC, then restart the service again. Also check that `shared_preload_libraries = 'timescaledb'` is set there. TimescaleDB's `setup.exe` normally sets it.
3. **Set up the broker.** Copy `deploy\windows\mosquitto.conf` over `C:\Program Files\mosquitto\mosquitto.conf`, then:
   ```powershell
   New-Item -ItemType Directory -Force C:\ProgramData\mosquitto
   Set-Service mosquitto -StartupType Automatic; Restart-Service mosquitto
   ```
4. **Build the server and dashboard:**
   ```powershell
   cd E:\SVE_IoT_dashboard\web;    npm ci; npm run build
   cd E:\SVE_IoT_dashboard\server; npm ci; npm run build
   ```
5. **Configure the server.** Copy `deploy\windows\server.env.example` to `server\.env` and fill in the database password, `JWT_SECRET` and the admin password.
6. **Run the server as a service:**
   ```powershell
   $n = "C:\Tools\nssm.exe"
   & $n install SVE-Server "C:\Program Files\nodejs\node.exe" "dist\index.js"
   & $n set SVE-Server AppDirectory E:\SVE_IoT_dashboard\server
   & $n set SVE-Server DependOnService postgresql-x64-16 mosquitto
   New-Item -ItemType Directory -Force E:\SVE_IoT_dashboard\logs
   & $n set SVE-Server AppStdout E:\SVE_IoT_dashboard\logs\server.log
   & $n set SVE-Server AppStderr E:\SVE_IoT_dashboard\logs\server.log
   & $n set SVE-Server AppRotateFiles 1
   & $n set SVE-Server AppRotateBytes 10485760
   Start-Service SVE-Server
   ```
7. **Open the firewall** for the dashboard and the ESP32s. Plant network only; never open these to the internet:
   ```powershell
   New-NetFirewallRule -DisplayName "SVE dashboard (8080)" -Direction Inbound -Protocol TCP -LocalPort 8080 -Action Allow -Profile Domain,Private
   New-NetFirewallRule -DisplayName "SVE MQTT (1883)" -Direction Inbound -Protocol TCP -LocalPort 1883 -Action Allow -Profile Domain,Private
   ```

The dashboard is then at `http://<server-ip>:8080/` (TV mode: `http://<server-ip>:8080/?kiosk=1`). Check it with `http://localhost:8080/api/health`, which should show `{"ok":true,"mqtt":true}`. On each ESP32, enter the server IP and port **1883** (§3).

**Updating:** `git pull`, repeat step 4, then `Restart-Service SVE-Server`. Database migrations run automatically.

**Backup:** run `& "C:\Program Files\PostgreSQL\16\bin\pg_dump.exe" -U sve sve_iot -f E:\backups\sve-$(Get-Date -f yyyyMMdd).sql` daily from Task Scheduler. Use a `pgpass.conf` so it doesn't prompt for the password.

**Logs:** `E:\SVE_IoT_dashboard\logs\server.log` (server) and `C:\ProgramData\mosquitto\mosquitto.log` (broker). Mosquitto 2.1 makes its log readable by SYSTEM only. To read it as admin, first run `icacls C:\ProgramData\mosquitto\mosquitto.log /grant Administrators:R`.

**Static IP:** the ESP32s store the server's IP, so give this PC a fixed address: either a static IP or a DHCP reservation.
