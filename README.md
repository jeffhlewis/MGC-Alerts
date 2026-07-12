# MGC-Alerts

QR-code Discord alert system for the Midwest Gaming Classic retro game museum.

Each of the ~100 game stations has a printed QR code. When something breaks, an
attendee scans it and a `🚨 Station N | System | Game is experiencing an issue`
message is posted to the volunteer Discord channel. It's a single Cloudflare
Worker — no servers, no database, free tier.

## How it works

```
Scan → GET https://report.<domain>/s/{station}
     → look up station in the Google Sheet (System + Game)
     → post Discord webhook alert (unless on cooldown / rate-limited / a bot)
     → always render a friendly mobile thank-you page
```

- **Google Sheet = source of truth.** Published as CSV, cached ~60s, so editing an
  assignment goes live within a minute without a redeploy.
- **Abuse controls (Workers KV):** 5-minute per-station cooldown, max 5 alerts per
  IP per 10 minutes, and link-preview/prefetch bot filtering.
- **Permanent URLs.** `…/s/{station_number}` never changes, so QR codes are printed
  once and reused every year.

## Layout

| Path | What |
|------|------|
| `src/index.ts` | Worker entry: routing + report flow |
| `src/sheet.ts` | Google Sheet CSV fetch, caching, and parsing |
| `src/ratelimit.ts` | KV cooldown + per-IP sliding-window limit |
| `src/discord.ts` | Webhook alert (message format + post) |
| `src/bots.ts` | Prefetch / preview-bot detection |
| `src/html.ts` | Thank-you, not-found, and home pages (inline) |
| `scripts/generate-qr.mjs` | Printable QR-code PDF generator |
| `wrangler.toml` | Worker config, KV binding, custom-domain route |
| `SETUP.md` | Full step-by-step deployment + test guide |

## Quick start

```bash
npm install
# fill in wrangler.toml + secrets — see SETUP.md
npx wrangler deploy
npm run generate-qr -- --base-url https://report.yourdomain.com --count 100
```

See **[SETUP.md](./SETUP.md)** for the complete walkthrough: Discord webhook, Google
Sheet publishing, Cloudflare KV / secrets / custom domain, and the pre-show test
checklist.

## Development

```bash
npm run dev        # run locally with a local KV
npm run typecheck  # tsc --noEmit
```

Project conventions and requirements live in [CLAUDE.md](./CLAUDE.md).
