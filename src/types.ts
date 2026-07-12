export interface Env {
  /** KV namespace for per-station cooldowns and per-IP rate limits. */
  RATE_KV: KVNamespace;
  /** Discord incoming webhook URL. Set as a secret, never a plaintext var. */
  DISCORD_WEBHOOK_URL: string;
  /** Numeric Discord role ID to @mention (no <@&> wrapper). */
  DISCORD_ROLE_ID: string;
  /** Published-to-web CSV URL of the station assignment Google Sheet. */
  SHEET_CSV_URL: string;
}

/** A station's current assignment, as read from the Google Sheet. */
export interface Station {
  number: string;
  system: string;
  game: string;
}
