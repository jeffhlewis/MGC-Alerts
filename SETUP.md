# MGC-Alerts — Setup Guide

This is the step-by-step guide to deploying the QR Station Issue Reporter for the
Midwest Gaming Classic retro game museum. Follow it top to bottom the first time;
the year-to-year refresh is just the last two sections.

**What you'll end up with:** a QR code at each station that, when scanned, posts a
`🚨 Station N | System | Game is experiencing an issue` alert into your volunteer
Discord channel, with per-station cooldowns and anti-spam controls.

---

## 0. Prerequisites

- Node.js 18+ and npm.
- A Cloudflare account (free plan is fine).
- The Wrangler CLI: this repo pins it as a dev dependency, so `npx wrangler ...`
  works after `npm install`. (You can also `npm install -g wrangler`.)
- A Discord server where you have **Manage Webhooks** permission.
- A Google account for the assignment Sheet.

```bash
npm install
npx wrangler login   # opens a browser to authorize Wrangler with Cloudflare
```

---

## 1. Create the Discord incoming webhook + find the role ID

### Webhook
1. In Discord, open the channel you want alerts posted to.
2. **Edit Channel → Integrations → Webhooks → New Webhook.**
3. Name it (e.g. "Station Alerts"), pick the channel, and **Copy Webhook URL**.
   It looks like `https://discord.com/api/webhooks/123.../abc...`.
4. Keep this URL secret — anyone who has it can post to your channel. You'll store
   it as a Wrangler *secret* (Section 4), not in any file.

### Role ID to @mention
1. Discord **User Settings → Advanced → enable Developer Mode.**
2. **Server Settings → Roles**, right-click the volunteer role you want pinged
   (e.g. "@Floor Team") → **Copy Role ID.** It's a long number like
   `112233445566778899`.
3. That number is your `DISCORD_ROLE_ID`. (The Worker wraps it as `<@&ID>` for you
   — store just the number.)

> Tip: make sure the role is *mentionable*, or that the webhook/channel allows the
> mention, so volunteers actually get pinged.

---

## 2. Publish the Google Sheet as CSV

The Sheet is the single source of truth for which System + Game is at each station.

1. Create (or reuse) a Sheet with a header row and these columns:

   | Station # | System | Game |
   |-----------|--------|------|
   | 1 | SNES | Chrono Trigger |
   | 2 | Sega Genesis | Sonic 2 |
   | 42 | N64 | GoldenEye |

   - Header names are matched **case- and whitespace-insensitively**, and common
     variants work too (`Station`, `Station Number`, `#` for the number;
     `Console`/`Platform` for System; `Title` for Game). Extra columns (section,
     location, notes) are ignored.
   - The station cell just needs to contain the number — `42`, `#42`, and
     `Station 42` all resolve to `42`.
2. **File → Share → Publish to web.**
3. In the dialog, choose the specific sheet/tab (not "Entire Document"), and set
   the format to **Comma-separated values (.csv)**.
4. Click **Publish**, confirm, and copy the generated URL. It looks like:
   `https://docs.google.com/spreadsheets/d/e/2PACX-.../pub?gid=0&single=true&output=csv`
5. That URL is your `SHEET_CSV_URL`.

> Edits to the Sheet go live within ~60 seconds (the Worker caches the parsed CSV
> for a minute). No redeploy needed to change assignments.

---

## 3. Create the KV namespace

KV stores per-station cooldowns and per-IP rate-limit counters.

```bash
npx wrangler kv namespace create RATE_KV
```

Copy the `id` it prints and paste it into `wrangler.toml`, replacing
`REPLACE_ME_KV_NAMESPACE_ID`:

```toml
[[kv_namespaces]]
binding = "RATE_KV"
id = "the-id-wrangler-printed"
```

---

## 4. Configure secrets and vars

**Non-secret vars** go in `wrangler.toml`. Edit it and replace:

- `DISCORD_ROLE_ID` → the role ID from Section 1.
- `SHEET_CSV_URL` → the published CSV URL from Section 2.

**The webhook is a secret** — never commit it. Set it with:

```bash
npx wrangler secret put DISCORD_WEBHOOK_URL
# paste the webhook URL when prompted
```

---

## 5. Set up the custom domain (stable QR URL)

QR codes are printed once and reused every year, so the host must never change.
Pick a subdomain now and keep it forever, e.g. `report.yourdomain.com`.

1. Add your domain to Cloudflare (if it isn't already): Cloudflare dashboard →
   **Add a site**, then update your registrar's nameservers to the pair Cloudflare
   gives you. Wait for the domain to show **Active**.
2. In `wrangler.toml`, uncomment and edit the route block:

   ```toml
   routes = [
     { pattern = "report.yourdomain.com", custom_domain = true }
   ]
   ```

   With `custom_domain = true`, Wrangler creates the DNS record and TLS cert for
   that hostname automatically on deploy — you don't add a separate CNAME.
3. Deploy (next section). After the first deploy, `https://report.yourdomain.com/`
   should show the museum landing page.

> Whatever host you settle on here **must** match the `--base-url` you give the QR
> generator in Section 7, because the printed codes are permanent.

---

## 6. Deploy

```bash
npx wrangler deploy
```

Wrangler prints the deployed URL. If you configured the custom domain, your report
URLs are `https://report.yourdomain.com/s/{station_number}`.

Local development / iteration:

```bash
npm run dev   # runs the Worker locally with a local KV
```

---

## 7. Generate the printable QR PDF

The generator writes one labeled QR per station into a print-ready grid.

```bash
# Stations 1..100 (default):
npm run generate-qr -- --base-url https://report.yourdomain.com --count 100

# Or pull the exact station list from your Sheet's published CSV:
npm run generate-qr -- --base-url https://report.yourdomain.com \
  --csv <(curl -s "PASTE_SHEET_CSV_URL")
```

Options: `--out <file.pdf>` (default `station-qrcodes.pdf`), `--cols` / `--rows`
(grid per page, default 3×4), `--title "..."` (page header). Each cell shows the QR,
`Station N`, and the exact URL it encodes so you can proofread before printing.

Print, cut, and mount one at each station. **The `--base-url` must exactly match
your permanent host** (Section 5) — reprinting every year defeats the purpose.

---

## 8. Test end-to-end before the show

Do this dress rehearsal with the real deployment a day or two ahead.

1. **Happy path.** On your phone, scan a station's QR (or open
   `https://report.yourdomain.com/s/42`). You should:
   - see the "Thanks for the heads-up!" page with the right System + Game, and
   - get a Discord alert: `@Role 🚨 Station 42 | SNES | Chrono Trigger is
     experiencing an issue`.
2. **Cooldown (5 min).** Immediately reload the same station URL. You should still
   see the thank-you page, but **no second Discord alert** should appear. After 5
   minutes it will alert again. (Cooldown is per-station.)
3. **Wrong station.** Open `.../s/99999` (a number not in the Sheet). You should get
   the polite "Station not found" page and **no** Discord post.
4. **Sheet edit goes live.** Change a Game in the Sheet, wait ~60 seconds, scan that
   station, and confirm the new Game shows on the page and in the alert.
5. **Bot filtering.** Paste a station URL into a Discord message and send it. The
   link-preview fetch should **not** trigger an alert (you'll see the unfurl but the
   channel gets no 🚨). This confirms prefetch filtering works.
6. **IP spam guard (optional).** From one phone/network, trigger alerts on 6
   different stations within 10 minutes. The 6th should be silently dropped (max 5
   alerts per IP per 10 min). All still show the thank-you page.

If all six behave as described, you're ready for the floor.

---

## Year-to-year refresh (the only recurring work)

Because the URL format and QR codes are permanent, each year you only:

1. **Update the Google Sheet** with the new System/Game assignments. Live within a
   minute — no redeploy.
2. **Reuse the same printed QR codes.** Only reprint if a station's placard is lost
   or you add stations beyond your last printed range (`--count`).

Optional: if you rotate the Discord webhook or role, re-run the relevant command in
Section 4. If you change the alert channel, create a new webhook and
`wrangler secret put DISCORD_WEBHOOK_URL` again.

---

## Troubleshooting

- **No Discord alert but page loads:** check the webhook secret
  (`npx wrangler secret put DISCORD_WEBHOOK_URL` again), and confirm you weren't
  within a station's 5-minute cooldown or over the per-IP limit. Link-preview bots
  and HEAD requests never alert by design.
- **Page says "Station not found" for a real station:** the number isn't in the
  Sheet, or the Sheet isn't published as CSV / the publish link changed. Re-copy the
  CSV URL into `wrangler.toml` and redeploy.
- **Assignments look stale:** the parsed Sheet is cached ~60s; wait a minute. If it
  persists, open the `SHEET_CSV_URL` in a browser and confirm it returns CSV.
- **Alert shows only "Station N" with no System/Game:** the Worker couldn't read the
  Sheet at all (Google outage) and had no cached copy, so it degraded rather than
  drop the alert. It self-heals once the Sheet is reachable again.
- **Logs:** `npx wrangler tail` streams live Worker logs while you test.
