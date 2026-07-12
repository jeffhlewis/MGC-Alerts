// Detects requests that should never trigger a Discord alert: link-preview
// crawlers and prefetching QR scanners / chat apps. These still receive the
// normal thank-you page — they just don't fire an alert.

// Known link-preview / unfurl bots. Matched case-insensitively against the
// User-Agent. Kept deliberately broad; a false positive only means "no alert
// for this one prefetch", which is the safe direction.
const BOT_UA_PATTERN =
  /(bot|crawler|spider|preview|scanner|fetch|curl|wget|python-requests|okhttp|java\/|libwww|headless|monitor|uptime|slack|discord|whatsapp|telegram|twitter|facebookexternalhit|facebot|linkedin|pinterest|redditbot|skype|viber|line-podcast|googlebot|bingbot|applebot|embedly|quora|vkshare|tumblr|flipboard|nuzzel|snapchat|iframely)/i;

/**
 * True when the request looks like a prefetch / preview fetch rather than a
 * real human tapping the QR link, so we should skip the Discord post.
 */
export function isPrefetchOrBot(request: Request): boolean {
  // HEAD requests are never real scans.
  if (request.method === "HEAD") return true;

  // Explicit prefetch signals sent by browsers and some scanners.
  const secPurpose = (
    request.headers.get("Sec-Purpose") ||
    request.headers.get("Purpose") ||
    request.headers.get("X-Purpose") ||
    request.headers.get("X-Moz") ||
    ""
  ).toLowerCase();
  if (secPurpose.includes("prefetch") || secPurpose.includes("preview")) {
    return true;
  }

  const ua = request.headers.get("User-Agent") || "";
  // No UA at all is characteristic of automated fetchers, not phone browsers.
  if (ua.trim() === "") return true;

  return BOT_UA_PATTERN.test(ua);
}
