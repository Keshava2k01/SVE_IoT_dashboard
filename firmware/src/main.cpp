// SVE press stroke counter
//
// Counts stroke pulses from the press PLC on an isolated digital input and reports the
// running total to the plant server over MQTT. The total lives in flash, so neither a
// WiFi outage nor a reboot loses strokes: the server computes the difference between
// consecutive totals.
//
// MQTT contract (see README):
//   sve/v1/dev/<id>/count   {"cum":123456,"seq":42,"ts":1731830000}      every 5 s
//   sve/v1/dev/<id>/status  {"online":true,"fw":"1.0.0","rssi":-61,...}  retained, every 30 s; LWT {"online":false}
//   sve/v1/dev/<id>/cmd     {"cmd":"identify"|"reset_counter"|"reboot"|"ota","url":"http://..."}

#include <Arduino.h>
#include <WiFi.h>
#include <WiFiManager.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>
#include <Preferences.h>
#include <HTTPUpdate.h>
#include <esp_task_wdt.h>
#include <time.h>
#include "config.h"

#ifndef FW_VERSION
#define FW_VERSION "dev"
#endif

// ---------- stroke counting (interrupt) ----------
static volatile uint32_t isrStrokes = 0;     // strokes counted by the ISR, not yet folded into cum
static volatile uint32_t isrLastMs = 0;
static portMUX_TYPE isrMux = portMUX_INITIALIZER_UNLOCKED;

void IRAM_ATTR onPulse() {
  uint32_t now = millis();
  // Accept only if the input is really active (rejects noise spikes) and outside the lockout.
  bool active = digitalRead(PULSE_PIN) == (PULSE_ACTIVE_LOW ? LOW : HIGH);
  if (active && (now - isrLastMs) >= STROKE_LOCKOUT_MS) {
    portENTER_CRITICAL_ISR(&isrMux);
    isrStrokes++;
    isrLastMs = now;
    portEXIT_CRITICAL_ISR(&isrMux);
  }
}

// ---------- state ----------
Preferences prefs;
WiFiManager wm;
WiFiClient net;
PubSubClient mqtt(net);

String deviceId;
String topicCount, topicStatus, topicCmd;
char mqttHost[64] = "";
char mqttPort[6] = DEFAULT_MQTT_PORT;
WiFiManagerParameter *pHost, *pPort;

uint64_t cum = 0;         // running stroke total (persisted)
uint64_t savedCum = 0;    // value last written to flash
uint32_t lastSaveMs = 0;
uint32_t seq = 0;
uint32_t lastPublishMs = 0, lastStatusMs = 0, lastMqttTryMs = 0;
uint32_t mqttBackoffMs = 2000;
uint32_t identifyUntil = 0;
uint32_t buttonDownSince = 0;

// ---------- persistence ----------
void saveCounter(bool force = false) {
  if (cum == savedCum) return;
  if (!force && (cum - savedCum) < SAVE_EVERY_STROKES && (millis() - lastSaveMs) < SAVE_MAX_DELAY_MS) return;
  prefs.putULong64("cum", cum);
  savedCum = cum;
  lastSaveMs = millis();
}

void loadSettings() {
  cum = savedCum = prefs.getULong64("cum", 0);
  prefs.getString("mqttHost", mqttHost, sizeof(mqttHost));
  String port = prefs.getString("mqttPort", DEFAULT_MQTT_PORT);
  strlcpy(mqttPort, port.c_str(), sizeof(mqttPort));
}

void onPortalSave() {
  strlcpy(mqttHost, pHost->getValue(), sizeof(mqttHost));
  strlcpy(mqttPort, pPort->getValue(), sizeof(mqttPort));
  prefs.putString("mqttHost", mqttHost);
  prefs.putString("mqttPort", mqttPort);
  Serial.printf("[cfg] MQTT server set to %s:%s\n", mqttHost, mqttPort);
  mqtt.disconnect();
  mqtt.setServer(mqttHost, atoi(mqttPort));
  lastMqttTryMs = 0;
}

// ---------- MQTT ----------
void publishStatus() {
  JsonDocument doc;
  doc["online"] = true;
  doc["fw"] = FW_VERSION;
  doc["ip"] = WiFi.localIP().toString();
  doc["rssi"] = WiFi.RSSI();
  doc["uptime"] = millis() / 1000;
  doc["cum"] = cum;
  char buf[256];
  size_t n = serializeJson(doc, buf);
  mqtt.publish(topicStatus.c_str(), (const uint8_t *)buf, n, true);
  lastStatusMs = millis();
}

void publishCount() {
  JsonDocument doc;
  doc["cum"] = cum;
  doc["seq"] = ++seq;
  time_t now = time(nullptr);
  doc["ts"] = now > 1700000000 ? (uint32_t)now : 0;  // 0 when NTP time is not available
  char buf[128];
  size_t n = serializeJson(doc, buf);
  mqtt.publish(topicCount.c_str(), (const uint8_t *)buf, n, false);
  lastPublishMs = millis();
}

void runOta(const char *url) {
  Serial.printf("[ota] updating from %s\n", url);
  saveCounter(true);
  esp_task_wdt_delete(NULL);  // download can take longer than the watchdog
  WiFiClient client;
  httpUpdate.rebootOnUpdate(true);
  t_httpUpdate_return r = httpUpdate.update(client, url);
  Serial.printf("[ota] failed (%d): %s\n", r, httpUpdate.getLastErrorString().c_str());
  esp_task_wdt_add(NULL);
}

void onMessage(char *topic, byte *payload, unsigned int len) {
  JsonDocument doc;
  if (deserializeJson(doc, payload, len)) return;
  const char *cmd = doc["cmd"] | "";
  Serial.printf("[cmd] %s\n", cmd);
  if (!strcmp(cmd, "identify")) {
    identifyUntil = millis() + 10000;
  } else if (!strcmp(cmd, "reset_counter")) {
    cum = 0;
    saveCounter(true);
    publishCount();
  } else if (!strcmp(cmd, "reboot")) {
    saveCounter(true);
    delay(200);
    ESP.restart();
  } else if (!strcmp(cmd, "ota")) {
    const char *url = doc["url"] | "";
    if (strlen(url)) runOta(url);
  }
}

void mqttLoop() {
  if (WiFi.status() != WL_CONNECTED || mqttHost[0] == 0) return;
  if (mqtt.connected()) {
    mqtt.loop();
    return;
  }
  if (millis() - lastMqttTryMs < mqttBackoffMs) return;
  lastMqttTryMs = millis();
  const char *lwt = "{\"online\":false}";
  Serial.printf("[mqtt] connecting to %s:%s as %s\n", mqttHost, mqttPort, deviceId.c_str());
  if (mqtt.connect(deviceId.c_str(), topicStatus.c_str(), 1, true, lwt)) {
    Serial.println("[mqtt] connected");
    mqttBackoffMs = 2000;
    mqtt.subscribe(topicCmd.c_str(), 1);
    publishStatus();
    publishCount();
  } else {
    mqttBackoffMs = min<uint32_t>(mqttBackoffMs * 2, 60000);
    Serial.printf("[mqtt] failed rc=%d, retry in %us\n", mqtt.state(), mqttBackoffMs / 1000);
  }
}

// ---------- LED & button ----------
void ledLoop() {
  uint32_t t = millis();
  bool on;
  if (t < identifyUntil) on = (t / 100) % 2;                 // fast blink: identify
  else if (!mqtt.connected()) on = (t / 700) % 2;             // slow blink: not connected
  else on = (t - isrLastMs) > 80;                             // solid, short off-flash on each stroke

  // WS2812: identify = blue, not connected = amber, connected = green.
  const uint8_t b = STATUS_LED_BRIGHTNESS;
  uint32_t color = 0;
  if (on) {
    if (t < identifyUntil) color = b;                                            // blue
    else if (!mqtt.connected()) color = ((uint32_t)b << 16) | ((uint32_t)(b / 2) << 8);  // amber
    else color = (uint32_t)b << 8;                                               // green
  }
  static uint32_t shown = 0xFFFFFFFF;  // only send to the LED when the colour changes
  if (color != shown) {
    neopixelWrite(RGB_LED_PIN, color >> 16, (color >> 8) & 0xFF, color & 0xFF);
    shown = color;
  }
}

void buttonLoop() {
  if (digitalRead(SETUP_BUTTON_PIN) == LOW) {
    if (!buttonDownSince) buttonDownSince = millis();
    if (millis() - buttonDownSince > 5000) {
      Serial.println("[cfg] factory reset of network settings");
      saveCounter(true);
      prefs.remove("mqttHost");
      prefs.remove("mqttPort");
      wm.resetSettings();
      delay(300);
      ESP.restart();
    }
  } else {
    buttonDownSince = 0;
  }
}

// ---------- setup / loop ----------
void setup() {
  Serial.begin(115200);
  pinMode(SETUP_BUTTON_PIN, INPUT_PULLUP);
  pinMode(PULSE_PIN, PULSE_ACTIVE_LOW ? INPUT_PULLUP : INPUT_PULLDOWN);

  uint8_t mac[6];
  WiFi.macAddress(mac);
  char id[16];
  snprintf(id, sizeof(id), "SVE-%02X%02X%02X", mac[3], mac[4], mac[5]);
  deviceId = id;
  topicCount = String(TOPIC_PREFIX) + deviceId + "/count";
  topicStatus = String(TOPIC_PREFIX) + deviceId + "/status";
  topicCmd = String(TOPIC_PREFIX) + deviceId + "/cmd";

  prefs.begin("sve", false);
  loadSettings();
  Serial.printf("\nSVE stroke counter %s  id=%s  total=%llu\n", FW_VERSION, deviceId.c_str(), cum);

  attachInterrupt(digitalPinToInterrupt(PULSE_PIN), onPulse, PULSE_ACTIVE_LOW ? FALLING : RISING);

  esp_task_wdt_init(WATCHDOG_TIMEOUT_S, true);
  esp_task_wdt_add(NULL);

  // WiFi setup portal runs non-blocking, so counting and saving continue while unconfigured.
  pHost = new WiFiManagerParameter("mqtt_host", "Server IP (MQTT broker)", mqttHost, sizeof(mqttHost) - 1);
  pPort = new WiFiManagerParameter("mqtt_port", "MQTT port", mqttPort, sizeof(mqttPort) - 1);
  wm.addParameter(pHost);
  wm.addParameter(pPort);
  wm.setSaveParamsCallback(onPortalSave);
  wm.setSaveConfigCallback(onPortalSave);
  wm.setConfigPortalBlocking(false);
  wm.setConfigPortalTimeout(0);
  wm.setWiFiAutoReconnect(true);
  wm.setHostname(deviceId.c_str());
  String ap = "SVE-Setup-" + deviceId.substring(4);
  if (!wm.autoConnect(ap.c_str(), SETUP_AP_PASSWORD)) {
    Serial.printf("[wifi] not configured: join hotspot %s (password %s) and open 192.168.4.1\n", ap.c_str(), SETUP_AP_PASSWORD);
  }
  if (mqttHost[0] == 0) wm.startWebPortal();  // WiFi known but no server yet: keep portal on the LAN IP

  configTime(0, 0, "pool.ntp.org", "time.google.com");
  mqtt.setServer(mqttHost, atoi(mqttPort));
  mqtt.setCallback(onMessage);
  mqtt.setBufferSize(512);
  mqtt.setKeepAlive(15);
}

void loop() {
  esp_task_wdt_reset();
  wm.process();

  // Fold ISR strokes into the persistent total.
  uint32_t n;
  portENTER_CRITICAL(&isrMux);
  n = isrStrokes;
  isrStrokes = 0;
  portEXIT_CRITICAL(&isrMux);
  if (n) cum += n;
  saveCounter();

  mqttLoop();
  if (mqtt.connected()) {
    if (millis() - lastPublishMs >= PUBLISH_INTERVAL_MS) publishCount();
    if (millis() - lastStatusMs >= STATUS_INTERVAL_MS) publishStatus();
  }

  ledLoop();
  buttonLoop();
  delay(5);
}
