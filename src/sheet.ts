// Reads the station-assignment Google Sheet (published as CSV) and turns it into
// a lookup of station number -> { system, game }.
//
// Caching strategy (per CLAUDE.md):
//   - Serve from an in-memory copy for ~60s so edits go live within a minute
//     without hammering Google.
//   - On a fetch failure, fall back to the last successfully parsed copy.
//   - If we have never parsed a copy, return null so the caller can degrade
//     gracefully (alert with just the station number).

import type { Station } from "./types";

export type StationMap = Map<string, Station>;

const CACHE_TTL_MS = 60_000;

// Module-level cache. Cloudflare may run several isolates, so this is a
// best-effort cache per isolate; combined with the `cacheTtl` hint on the fetch
// below it keeps Google requests to roughly one per minute per isolate.
let cache: { at: number; map: StationMap } | null = null;
// The last copy we ever parsed successfully, used as a fallback when Google is
// unreachable. Never expires.
let lastGood: StationMap | null = null;

/** Result of a sheet lookup attempt. */
export interface SheetResult {
  /** Parsed station map, or null if we have no data at all (degraded mode). */
  map: StationMap | null;
  /** True when `map` came from stale/fallback data rather than a fresh fetch. */
  stale: boolean;
}

export async function getStationMap(
  sheetCsvUrl: string,
): Promise<SheetResult> {
  const now = Date.now();

  if (cache && now - cache.at < CACHE_TTL_MS) {
    return { map: cache.map, stale: false };
  }

  try {
    const res = await fetch(sheetCsvUrl, {
      // Let Cloudflare's edge cache the CSV too, so multiple isolates share it.
      cf: { cacheTtl: 60, cacheEverything: true },
      headers: { "User-Agent": "mgc-alerts-worker" },
    });
    if (!res.ok) {
      throw new Error(`Sheet fetch returned HTTP ${res.status}`);
    }
    const csv = await res.text();
    const map = parseStationCsv(csv);
    // Only trust a non-empty parse; an empty map usually means the publish link
    // broke or the layout changed, in which case stale data is safer.
    if (map.size > 0) {
      cache = { at: now, map };
      lastGood = map;
      return { map, stale: false };
    }
    throw new Error("Sheet parsed to zero stations");
  } catch (err) {
    console.error("getStationMap: falling back to cached copy:", err);
    if (lastGood) {
      // Keep serving the last good copy; refresh the timer so we don't retry on
      // every single request while Google is down.
      cache = { at: now, map: lastGood };
      return { map: lastGood, stale: true };
    }
    return { map: null, stale: true };
  }
}

// --- CSV parsing -----------------------------------------------------------

const STATION_ALIASES = ["station #", "station#", "station number", "station no", "station", "#"];
const SYSTEM_ALIASES = ["system", "console", "platform"];
const GAME_ALIASES = ["game", "title", "game title"];

/** Normalize a header cell for tolerant matching (case/whitespace-insensitive). */
function normalizeHeader(h: string): string {
  return h.trim().toLowerCase().replace(/\s+/g, " ");
}

function findColumn(headers: string[], aliases: string[], contains: string): number {
  const normalized = headers.map(normalizeHeader);
  // Exact alias match first.
  for (let i = 0; i < normalized.length; i++) {
    if (aliases.includes(normalized[i])) return i;
  }
  // Fall back to a substring match ("current station", "system/console", ...).
  for (let i = 0; i < normalized.length; i++) {
    if (normalized[i].includes(contains)) return i;
  }
  return -1;
}

export function parseStationCsv(csv: string): StationMap {
  const rows = parseCsvRows(csv);
  const map: StationMap = new Map();
  if (rows.length === 0) return map;

  const headers = rows[0];
  const stationCol = findColumn(headers, STATION_ALIASES, "station");
  const systemCol = findColumn(headers, SYSTEM_ALIASES, "system");
  const gameCol = findColumn(headers, GAME_ALIASES, "game");

  // Without a station column we cannot key anything.
  if (stationCol === -1) return map;

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    const rawStation = (row[stationCol] ?? "").trim();
    if (rawStation === "") continue; // skip blank rows

    // Normalize the key to bare digits so "42", " 42 ", "#42", "Station 42",
    // and "42.0" all resolve to "42".
    const key = normalizeStationKey(rawStation);
    if (key === "") continue;

    const system = (systemCol === -1 ? "" : row[systemCol] ?? "").trim();
    const game = (gameCol === -1 ? "" : row[gameCol] ?? "").trim();
    map.set(key, { number: key, system, game });
  }

  return map;
}

/** Reduce a station cell to its numeric identity ("Station 42" -> "42"). */
export function normalizeStationKey(raw: string): string {
  const digits = raw.match(/\d+/);
  if (!digits) return "";
  // Strip a leading zero-pad but keep "0" itself out (stations start at 1).
  return String(parseInt(digits[0], 10));
}

/**
 * Minimal RFC-4180-ish CSV parser: handles quoted fields, escaped quotes (""),
 * embedded commas/newlines, and both \n and \r\n line endings. Returns an array
 * of rows, each an array of string cells.
 */
export function parseCsvRows(input: string): string[][] {
  const rows: string[][] = [];
  let field = "";
  let row: string[] = [];
  let inQuotes = false;

  // Strip a leading UTF-8 BOM if present.
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;

  for (let i = 0; i < text.length; i++) {
    const c = text[i];

    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++; // consume the escaped quote
        } else {
          inQuotes = false;
        }
      } else {
        field += c;
      }
      continue;
    }

    if (c === '"') {
      inQuotes = true;
    } else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      // End of line. Handle \r\n as a single break.
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      rows.push(row);
      row = [];
    } else {
      field += c;
    }
  }

  // Flush the final field/row if the file didn't end with a newline.
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  // Drop rows that are entirely empty (e.g. trailing blank lines).
  return rows.filter((r) => r.some((cell) => cell.trim() !== ""));
}

/** Test seam: reset module caches (used by unit tests). */
export function __resetSheetCacheForTests(): void {
  cache = null;
  lastGood = null;
}
