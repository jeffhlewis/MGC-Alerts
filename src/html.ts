// Inline HTML pages. Mobile-first (visitors are on phones), lightweight (no
// external requests, tiny inline CSS), and friendly.

import type { Station } from "./types";

/** Escape untrusted text before dropping it into HTML. */
function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const BASE_STYLE = `
  :root { color-scheme: light dark; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    min-height: 100vh;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    background: #0f172a;
    color: #f8fafc;
    line-height: 1.5;
  }
  .card {
    width: 100%;
    max-width: 440px;
    background: #1e293b;
    border-radius: 20px;
    padding: 32px 24px;
    text-align: center;
    box-shadow: 0 12px 40px rgba(0,0,0,0.35);
  }
  .emoji { font-size: 56px; line-height: 1; margin-bottom: 12px; }
  h1 { font-size: 24px; margin: 0 0 8px; }
  p { font-size: 17px; margin: 8px 0 0; color: #cbd5e1; }
  .station {
    display: inline-block;
    margin: 18px 0 4px;
    padding: 10px 16px;
    border-radius: 12px;
    background: #334155;
    font-weight: 600;
    font-size: 18px;
  }
  .muted { font-size: 14px; color: #94a3b8; margin-top: 22px; }
`;

function page(title: string, style: string, inner: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex">
<title>${esc(title)}</title>
<style>${style}</style>
</head>
<body>
<main class="card">
${inner}
</main>
</body>
</html>`;
}

/** Human-readable "Station 42 — SNES — Chrono Trigger" style label. */
function stationLabel(station: Station): string {
  const parts = [`Station ${station.number}`];
  if (station.system) parts.push(station.system);
  if (station.game) parts.push(station.game);
  return parts.join(" — ");
}

export function thankYouPage(station: Station): string {
  const label = esc(stationLabel(station));
  const inner = `
  <div class="emoji">🎮</div>
  <h1>Thanks for the heads-up!</h1>
  <div class="station">${label}</div>
  <p>Our volunteer team has been notified and will check on it shortly.</p>
  <p class="muted">You can put your phone away — no further action needed.</p>`;
  return page(`Reported — Station ${esc(station.number)}`, BASE_STYLE, inner);
}

export function notFoundPage(rawStation: string): string {
  const shown = esc(rawStation);
  const inner = `
  <div class="emoji">🤔</div>
  <h1>Station not found</h1>
  <p>We couldn't find station <strong>${shown}</strong> in our list.</p>
  <p class="muted">Please double-check the number on the placard, or flag down a
  volunteer wearing a staff badge and we'll take care of it.</p>`;
  return page("Station not found", BASE_STYLE, inner);
}

export function homePage(): string {
  const inner = `
  <div class="emoji">🕹️</div>
  <h1>Retro Game Museum</h1>
  <p>Scan the QR code at a station to report an issue.</p>`;
  return page("Retro Game Museum — Issue Reporter", BASE_STYLE, inner);
}

export function htmlResponse(body: string, status = 200): Response {
  return new Response(body, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      // Never cache the report pages — each scan must hit the Worker.
      "Cache-Control": "no-store",
    },
  });
}
