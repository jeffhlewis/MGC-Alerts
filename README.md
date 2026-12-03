# MGC-Alerts

QR code Discord alerts system for the Midwest Gaming Classic museum.

Each game station gets a sign with a QR code that encodes a URL like:

```
https://alerts.example.com/alert?id=12&console=NES&game=Super%20Mario%20Bros
```

When an attendee scans the code, the Flask app:

1. Validates the query parameters (`id`, `console`, `game`).
2. Rate-limits per station id so a single station can't spam the channel.
3. Posts a rich embed to a private Discord channel via webhook, pinging `@here`.
4. Returns a small mobile-friendly confirmation page to the scanner.

## Setup

```bash
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env  # edit DISCORD_WEBHOOK_URL
```

Create the Discord webhook in **Server Settings → Integrations → Webhooks** and
paste the URL into `.env`.

## Run

```bash
export $(cat .env | xargs)
python app.py
```

The server listens on `http://0.0.0.0:8080` by default. For production, run
behind gunicorn / a reverse proxy with HTTPS:

```bash
gunicorn -w 1 -b 0.0.0.0:8080 app:app
```

Use a single worker so the in-memory rate-limit dict stays consistent, or
swap it for Redis if you need to scale out.

## Generating the QR codes

Any QR generator works. Each sign encodes a URL with the station's data:

```
https://alerts.example.com/alert?id=12&console=NES&game=Super%20Mario%20Bros
```

URL-encode the console and game strings (spaces → `%20`).

## Endpoints

| Method | Path      | Description                                |
| ------ | --------- | ------------------------------------------ |
| GET    | `/alert`  | Posts to Discord and shows confirmation.   |
| GET    | `/health` | Returns `{"status": "ok"}` for monitoring. |
