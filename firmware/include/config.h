#pragma once
// ---- Hardware: adjust to your industrial ESP32 board ----

// Digital input wired (through the board's opto-isolated 24V input) to the PLC/press stroke output.
#define PULSE_PIN 4
// Most opto-isolated inputs pull the GPIO LOW when 24V is present. Set false if yours goes HIGH.
#define PULSE_ACTIVE_LOW true

// Status LED (solid = connected to server, slow blink = no WiFi/MQTT, fast blink = identify).
#define LED_PIN 2
#define LED_ON HIGH

// Hold this button for 5 s to clear WiFi/MQTT settings and reopen the setup portal (counter is kept).
#define SETUP_BUTTON_PIN 0

// ---- Counting ----

// Lockout after an accepted stroke. Pulses closer than this are treated as contact bounce.
// 40 ms allows up to 1500 strokes/min; raise it (e.g. 100 ms) if you see double counts.
#define STROKE_LOCKOUT_MS 40

// The running total is saved to flash every N strokes or after this many ms with unsaved strokes.
// Worst case after a sudden power cut: up to SAVE_EVERY_STROKES-1 strokes are not saved.
#define SAVE_EVERY_STROKES 10
#define SAVE_MAX_DELAY_MS 5000

// ---- Network ----
#define PUBLISH_INTERVAL_MS 5000   // count message
#define STATUS_INTERVAL_MS 30000   // status/heartbeat message
#define DEFAULT_MQTT_PORT "1883"
#define TOPIC_PREFIX "sve/v1/dev/"
#define SETUP_AP_PASSWORD "sve12345"  // WiFi password of the setup hotspot "SVE-Setup-XXXXXX"
#define WATCHDOG_TIMEOUT_S 30
