# Retro Game Museum — QR Station Issue Reporter

## Background

We run a retro game museum at the Midwest Gaming Classic convention with ~100 game
stations. Each station has a console, a specific game, and a TV. When something breaks
(game freezes, hardware issue, etc.), attendees should be able to scan a QR code at the
station to alert our volunteer team, which coordinates via Discord.

## What to build

A Cloudflare Worker (deployed with Wrangler) that:

1. Serves permanent per-station report URLs of the form:
   `https://REPORT_SUBDOMAIN/s/{station_number}`
   (e.g., `https://report.EXAMPLE.com/s/42`)
   - QR codes are printed once and reused year to year, so **the URL format must never
     change**. Station number is the only stable identifier.
2. On a valid scan (GET request):
   - Looks up the station number in a Google Sheet to get the current System and Game
     assignment (assignments change every year; the Sheet is the source of truth).
   - If the station is not on cooldown, posts an alert to a Discord channel via an
     **incoming webhook**:
     `<@&ROLE_ID> 🚨 Station 42 | SNES | Chrono Trigger is experiencing an issue`
     (plain text message with a role mention — not an embed).
   - Always renders a thank-you HTML page: "Thanks for reporting an issue with
     Station 42 — SNES — Chrono Trigger. Our team has been notified." The page should
     be mobile-first (visitors are on phones), lightweight, and friendly. If the station
     was on cooldown, still show the same thank-you page (do not reveal that no alert
     was sent).
   - If the station number doesn't exist in the Sheet, show a polite "station not
     found" page and do NOT post to Discord.

## Google Sheet integration

- The Sheet is published to the web as CSV; the Worker fetches that CSV URL.
- Cache the parsed sheet in memory / Cloudflare cache for ~60 seconds so edits go live
  within a minute without hammering Google.
- Expected columns: `Station #`, `System`, `Game`.
  **TODO (ask the user):** confirm exact column names and whether there are extra
  columns (e.g., location/section within the museum).
- Parsing must tolerate header-name whitespace/case differences and skip blank rows.
- If the Sheet fetch fails, fall back to the last successfully cached copy; if none
  exists, still allow the report with "Station 42" only (degrade gracefully — never
  drop an alert because Google is unreachable).

## Rate limiting / abuse controls (Workers KV)

- **Per-station cooldown: 5 minutes.** Implement with a KV key `cooldown:{station}`
  written with a 5-minute TTL. If the key exists, skip the Discord post.
- **Per-IP limit:** max 5 Discord alerts per 10 minutes per IP (use `CF-Connecting-IP`),
  across all stations, to stop someone with the URL list from spamming the channel.
  Over-limit requests still get the thank-you page.
- **Prefetch/bot filtering:** many QR scanners and chat apps prefetch URLs. Ignore
  (no Discord post, but return the page) for: HEAD requests, and requests whose
  User-Agent matches known preview bots (Discordbot, Slackbot, WhatsApp, Telegram,
  facebookexternalhit, Twitterbot, etc.).

## Configuration (Wrangler secrets / vars)

- `DISCORD_WEBHOOK_URL` — secret
- `DISCORD_ROLE_ID` — the role to @mention
- `SHEET_CSV_URL` — published-CSV URL of the Google Sheet
- KV namespace binding for cooldowns/rate limits (e.g., `RATE_KV`)
- Custom domain route. **TODO (ask the user):** which subdomain on their domain
  (e.g., `report.theirdomain.com`).

## Deliverables

1. The Worker (TypeScript preferred), with `wrangler.toml`, ready to deploy via
   `wrangler deploy`.
2. Thank-you and station-not-found HTML pages (inline in the Worker is fine).
3. A QR code generator script (Python or Node) that reads the list of station numbers
   (1–100 or from the Sheet CSV) and produces a **printable PDF**: one QR code per
   page or a labeled grid, each clearly labeled with its station number, encoding
   `https://REPORT_SUBDOMAIN/s/{n}`.
4. A `SETUP.md` covering, step by step:
   - Creating the Discord incoming webhook and finding the role ID
   - Publishing the Google Sheet as CSV
   - Cloudflare setup: KV namespace, secrets, custom-domain routing/DNS
   - How to test end-to-end before the show (including verifying cooldown behavior)

## Non-goals

- No confirmation button or issue-type picker — the report fires instantly on scan
  (accepted tradeoff; cooldowns + bot filtering mitigate false positives).
- No admin web UI — the Google Sheet is the only management surface.
- No two-way Discord interaction (no "mark resolved" buttons); the webhook is
  send-only.

## Notes

- Free tiers only: Cloudflare Workers free plan and KV comfortably cover a convention
  weekend (a few thousand requests).
- Keep everything in a single Worker; no external services beyond Google Sheets CSV
  and the Discord webhook.
