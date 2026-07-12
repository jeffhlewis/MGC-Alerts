// Abuse controls backed by Workers KV.
//
//   - Per-station cooldown: 5 minutes. Key `cooldown:{station}` with a 5-minute
//     TTL. While it exists we skip the Discord post.
//   - Per-IP limit: at most 5 Discord alerts per 10 minutes per IP, across all
//     stations, keyed on CF-Connecting-IP. Implemented as a sliding window of
//     recent alert timestamps.

const COOLDOWN_SECONDS = 5 * 60; // 5 minutes
const IP_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
const IP_MAX_ALERTS = 5;

const cooldownKey = (station: string) => `cooldown:${station}`;
const ipKey = (ip: string) => `ip:${ip}`;

/** True if the station is currently cooling down (skip the alert). */
export async function isStationOnCooldown(
  kv: KVNamespace,
  station: string,
): Promise<boolean> {
  const v = await kv.get(cooldownKey(station));
  return v !== null;
}

/** Start the 5-minute cooldown for a station after an alert is posted. */
export async function setStationCooldown(
  kv: KVNamespace,
  station: string,
): Promise<void> {
  await kv.put(cooldownKey(station), "1", { expirationTtl: COOLDOWN_SECONDS });
}

/**
 * Read the per-IP sliding window and report whether this IP is already at or
 * over its alert budget. Returns the surviving (in-window) timestamps so the
 * caller can append to them without a second read.
 */
export async function checkIpBudget(
  kv: KVNamespace,
  ip: string,
  now: number,
): Promise<{ overLimit: boolean; recent: number[] }> {
  const raw = await kv.get(ipKey(ip));
  let timestamps: number[] = [];
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        timestamps = parsed.filter(
          (t): t is number => typeof t === "number" && now - t < IP_WINDOW_MS,
        );
      }
    } catch {
      // Corrupt value: treat as empty window.
      timestamps = [];
    }
  }
  return { overLimit: timestamps.length >= IP_MAX_ALERTS, recent: timestamps };
}

/**
 * Record that an alert was sent for this IP, given the already-filtered recent
 * timestamps from checkIpBudget. Writes the window back with a TTL matching the
 * window length so stale keys self-expire.
 */
export async function recordIpAlert(
  kv: KVNamespace,
  ip: string,
  recent: number[],
  now: number,
): Promise<void> {
  const next = [...recent, now];
  await kv.put(ipKey(ip), JSON.stringify(next), {
    expirationTtl: Math.ceil(IP_WINDOW_MS / 1000),
  });
}
