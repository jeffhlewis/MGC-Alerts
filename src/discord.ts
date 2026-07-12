// Posts station alerts to Discord via an incoming webhook.

import type { Station } from "./types";

/**
 * Build the plain-text alert message. Matches the format in CLAUDE.md:
 *   <@&ROLE_ID> 🚨 Station 42 | SNES | Chrono Trigger is experiencing an issue
 * When system/game are unknown (degraded mode), fall back to just the station:
 *   <@&ROLE_ID> 🚨 Station 42 is experiencing an issue
 */
export function buildAlertMessage(roleId: string, station: Station): string {
  const parts = [`Station ${station.number}`];
  if (station.system) parts.push(station.system);
  if (station.game) parts.push(station.game);
  const descriptor = parts.join(" | ");
  const mention = roleId ? `<@&${roleId}> ` : "";
  return `${mention}🚨 ${descriptor} is experiencing an issue`;
}

/**
 * Post the alert. Returns true on success. Never throws — a Discord outage must
 * not break the thank-you page or consume the station cooldown.
 */
export async function postDiscordAlert(
  webhookUrl: string,
  roleId: string,
  station: Station,
): Promise<boolean> {
  if (!webhookUrl) {
    console.error("postDiscordAlert: DISCORD_WEBHOOK_URL is not configured");
    return false;
  }

  const content = buildAlertMessage(roleId, station);
  const body = {
    content,
    // Only allow the one role to actually ping; block @everyone/@here and user
    // pings even if they somehow appear in the text.
    allowed_mentions: roleId ? { parse: [], roles: [roleId] } : { parse: [] },
  };

  try {
    const res = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      console.error(`postDiscordAlert: Discord returned HTTP ${res.status} ${text}`);
      return false;
    }
    return true;
  } catch (err) {
    console.error("postDiscordAlert: request failed:", err);
    return false;
  }
}
