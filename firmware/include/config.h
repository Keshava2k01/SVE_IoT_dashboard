#pragma once
// ---- Hardware: Waveshare ESP32-S3-POE-ETH-8DI-8RO ----
// Pin map (DI1 measured with a probe on 2026-12-03, rest from the Waveshare wiki):
//   DI1 = GPIO4 (DI1 terminal + COM; the board's opto input pulls the GPIO LOW while 24 V is applied)
//   WS2812 RGB LED = GPIO38, BOOT button = GPIO0, I2C (RTC + TCA9554 relay expander) = GPIO42 SDA / GPIO41 SCL
//   Free on the pin header: GPIO1, 2, 3, 21. SD card: GPIO45/47/48. USB: GPIO19/20.

// Stroke input: cam switch wired to DI1.
#define PULSE_PIN 4
// true: the GPIO goes LOW while 24 V is on the input (measured on this board).
#define PULSE_ACTIVE_LOW true

// Status RGB LED: green = connected to server (flashes off on each stroke),
// amber slow blink = no WiFi/MQTT, blue fast blink = identify.
#define RGB_LED_PIN 38
#define STATUS_LED_BRIGHTNESS 40  // 0-255; the WS2812 is very bright at full power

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
