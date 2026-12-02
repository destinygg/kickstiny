export function extractUsernameFromUrl(url) {
  // Extract username from URL: https://player.kick.com/<name>
  const match = url.match(/player\.kick\.com\/([^\/\?#]+)/);

  if (!match) {
    console.warn("[Kickstiny] Could not extract username from URL");
    return null;
  }

  return match[1];
}

export function formatPlaybackRate(rate) {
  return rate === 1 ? "Normal" : `${rate}×`;
}

// Kick sends UTC times as "YYYY-MM-DD HH:mm:ss"; full ISO strings also parse.
// Returns milliseconds since the epoch, or NaN.
export function parseKickTime(value) {
  if (typeof value !== "string") return NaN;
  const kickTime = Date.parse(value.replace(" ", "T") + "Z");
  return Number.isFinite(kickTime) ? kickTime : Date.parse(value);
}

export function formatUptime(startTime) {
  if (!startTime) return null;

  try {
    const start = new Date(parseKickTime(startTime));

    if (isNaN(start.getTime())) {
      console.warn("[Kickstiny] Invalid start time format", startTime);
      return null;
    }

    const now = new Date();
    const diffMs = now - start;

    if (diffMs < 0) {
      return null;
    }

    const totalSeconds = Math.floor(diffMs / 1000);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    // Format as h:mm:ss (e.g., "2:34:15")
    const paddedMinutes = String(minutes).padStart(2, "0");
    const paddedSeconds = String(seconds).padStart(2, "0");

    return `${hours}:${paddedMinutes}:${paddedSeconds}`;
  } catch (error) {
    console.error("[Kickstiny] Error formatting uptime", error, startTime);
    return null;
  }
}
