/**
 * The ESP32 reports its running stroke total (`cum`), stored in its flash.
 * The server turns consecutive totals into deltas. A lost message or WiFi
 * outage therefore never loses strokes: they arrive with the next total.
 */
export type DeltaResult = {
  delta: number;
  /** true when the device counter went backwards (reset_counter or flash wiped). */
  reset: boolean;
  /** true on the very first message from a device: only a baseline is stored. */
  baseline: boolean;
};

export function computeDelta(lastCum: number | null | undefined, cum: number): DeltaResult {
  if (lastCum === null || lastCum === undefined) return { delta: 0, reset: false, baseline: true };
  if (cum >= lastCum) return { delta: cum - lastCum, reset: false, baseline: false };
  // Counter restarted from zero; everything it has counted since is new.
  return { delta: cum, reset: true, baseline: false };
}

/** Validates an MQTT count payload. Returns null if unusable. */
export function parseCountPayload(raw: Buffer | string): { cum: number; seq?: number } | null {
  try {
    const p = JSON.parse(raw.toString());
    const cum = Number(p?.cum);
    if (!Number.isFinite(cum) || cum < 0 || !Number.isInteger(cum)) return null;
    const seq = Number(p?.seq);
    return { cum, seq: Number.isFinite(seq) ? seq : undefined };
  } catch {
    return null;
  }
}
