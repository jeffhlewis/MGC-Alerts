// MGC-Alerts — QR Station Issue Reporter
//
// A single Cloudflare Worker. On GET /s/{station_number} it looks up the
// station in a Google Sheet, posts a Discord alert (subject to cooldown, per-IP
// limits, and bot filtering), and always renders a friendly thank-you page.

import type { Env, Station } from "./types";
import { isPrefetchOrBot } from "./bots";
import { getStationMap, normalizeStationKey } from "./sheet";
import {
  isStationOnCooldown,
  setStationCooldown,
  checkIpBudget,
  recordIpAlert,
} from "./ratelimit";
import { postDiscordAlert } from "./discord";
import { thankYouPage, notFoundPage, homePage, htmlResponse } from "./html";

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    // Only the report route does anything interesting.
    const match = url.pathname.match(/^\/s\/([^/]+)\/?$/);
    if (match) {
      return handleReport(request, env, ctx, decodeURIComponent(match[1]));
    }

    if (url.pathname === "/" || url.pathname === "") {
      return htmlResponse(homePage());
    }

    // Lightweight health check for uptime monitors.
    if (url.pathname === "/healthz") {
      return new Response("ok", { headers: { "Cache-Control": "no-store" } });
    }

    return htmlResponse(notFoundPage(url.pathname), 404);
  },
};

async function handleReport(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  rawStation: string,
): Promise<Response> {
  const stationKey = normalizeStationKey(rawStation);

  // A non-numeric or empty station id can't be valid.
  if (stationKey === "") {
    return htmlResponse(notFoundPage(rawStation), 404);
  }

  // Look up the station in the Sheet. `map === null` means we couldn't read the
  // Sheet at all and have no cached copy — degrade gracefully rather than drop
  // a potential alert.
  const { map } = await getStationMap(env.SHEET_CSV_URL);

  let station: Station;
  if (map === null) {
    // Degraded mode: we can't verify the station, so accept it with number only.
    station = { number: stationKey, system: "", game: "" };
  } else {
    const found = map.get(stationKey);
    if (!found) {
      // Sheet is readable and the station isn't in it → genuinely not found.
      return htmlResponse(notFoundPage(rawStation), 404);
    }
    station = found;
  }

  // Decide whether to actually post an alert. The page is always returned.
  const bot = isPrefetchOrBot(request);
  if (!bot) {
    ctx.waitUntil(maybeAlert(request, env, station));
  }

  return htmlResponse(thankYouPage(station));
}

/**
 * Run the alerting side effects: cooldown check, per-IP budget, Discord post,
 * and the follow-up KV writes. Runs in waitUntil so the page returns instantly.
 * Any error here is swallowed — it must never surface to the visitor.
 */
async function maybeAlert(request: Request, env: Env, station: Station): Promise<void> {
  try {
    // Per-station cooldown takes precedence: if it's active, no alert and no IP
    // budget is consumed.
    if (await isStationOnCooldown(env.RATE_KV, station.number)) {
      return;
    }

    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    const now = Date.now();
    const { overLimit, recent } = await checkIpBudget(env.RATE_KV, ip, now);
    if (overLimit) {
      return;
    }

    const posted = await postDiscordAlert(
      env.DISCORD_WEBHOOK_URL,
      env.DISCORD_ROLE_ID,
      station,
    );

    // Only consume the cooldown / IP budget if the alert actually went out, so a
    // Discord hiccup doesn't lock the station out for five minutes.
    if (posted) {
      await Promise.all([
        setStationCooldown(env.RATE_KV, station.number),
        recordIpAlert(env.RATE_KV, ip, recent, now),
      ]);
    }
  } catch (err) {
    console.error("maybeAlert failed:", err);
  }
}
