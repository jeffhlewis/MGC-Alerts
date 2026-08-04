import logging
import os
import threading
import time
from datetime import datetime, timezone

import requests
from flask import Flask, render_template, request

app = Flask(__name__)
logging.basicConfig(level=logging.INFO)

DISCORD_WEBHOOK_URL = os.environ.get("DISCORD_WEBHOOK_URL", "").strip()
RATE_LIMIT_SECONDS = int(os.environ.get("RATE_LIMIT_SECONDS", "60"))
EMBED_COLOR = 0xE74C3C  # Discord embed sidebar color (red)
BOT_USERNAME = "MuseumBot"

MAX_ID_LEN = 32
MAX_CONSOLE_LEN = 100
MAX_GAME_LEN = 200

# In-memory cooldown tracker. Adequate for a single-process deployment;
# swap for Redis if running multiple workers.
_last_alert: dict[str, float] = {}
_lock = threading.Lock()


def _within_cooldown(station_id: str) -> bool:
    now = time.time()
    with _lock:
        last = _last_alert.get(station_id, 0.0)
        if now - last < RATE_LIMIT_SECONDS:
            return True
        _last_alert[station_id] = now
        return False


def _build_payload(station_id: str, console: str, game: str) -> dict:
    return {
        "username": BOT_USERNAME,
        "content": "@here",
        "allowed_mentions": {"parse": ["everyone"]},
        "embeds": [
            {
                "title": "🚨 Game Station Alert",
                "description": "A station has been flagged for attention.",
                "color": EMBED_COLOR,
                "fields": [
                    {"name": "Station", "value": station_id, "inline": True},
                    {"name": "Console", "value": console, "inline": True},
                    {"name": "Game", "value": game, "inline": False},
                ],
                "footer": {"text": "MGC Alerts"},
                "timestamp": datetime.now(timezone.utc).isoformat(),
            }
        ],
    }


@app.get("/alert")
def alert():
    if not DISCORD_WEBHOOK_URL:
        app.logger.error("DISCORD_WEBHOOK_URL is not configured")
        return (
            render_template(
                "confirmation.html",
                status="error",
                message="Alert system is not configured. Please flag a staff member directly.",
            ),
            500,
        )

    station_id = (request.args.get("id") or "").strip()
    console = (request.args.get("console") or "").strip()
    game = (request.args.get("game") or "").strip()

    if not station_id or not console or not game:
        return (
            render_template(
                "confirmation.html",
                status="error",
                message="This QR code is missing required information. Please flag a staff member directly.",
            ),
            400,
        )

    if (
        len(station_id) > MAX_ID_LEN
        or len(console) > MAX_CONSOLE_LEN
        or len(game) > MAX_GAME_LEN
    ):
        return (
            render_template(
                "confirmation.html",
                status="error",
                message="This QR code contains invalid information. Please flag a staff member directly.",
            ),
            400,
        )

    if _within_cooldown(station_id):
        app.logger.info("Cooldown hit for station %s", station_id)
        return render_template(
            "confirmation.html",
            status="ok",
            station_id=station_id,
            console=console,
            game=game,
            message="An alert for this station was just sent. Our team is on the way.",
        )

    try:
        response = requests.post(
            DISCORD_WEBHOOK_URL,
            json=_build_payload(station_id, console, game),
            timeout=5,
        )
        response.raise_for_status()
    except requests.RequestException:
        app.logger.exception("Failed to post Discord alert")
        return (
            render_template(
                "confirmation.html",
                status="error",
                message="We could not send the alert. Please flag a staff member directly.",
            ),
            502,
        )

    app.logger.info(
        "Alert sent for station=%s console=%s game=%s", station_id, console, game
    )
    return render_template(
        "confirmation.html",
        status="ok",
        station_id=station_id,
        console=console,
        game=game,
        message="Your alert has been sent. Our team is on the way.",
    )


@app.get("/health")
def health():
    return {"status": "ok"}, 200


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", "8080")))
