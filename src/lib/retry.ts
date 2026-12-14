/** Pure helpers for retry/backoff decisions on Gemini API errors. */

/** Longest server-requested wait we will sit through inside a single HTTP request. */
export const MAX_HONORED_RETRY_MS = 30_000;

/**
 * Extract a server-suggested retry delay from an error message or body.
 * Understands "retry in 43m21s", "retry in 12.5s", "Please retry in 1h2m" and
 * google.rpc.RetryInfo's `"retryDelay": "43s"`. Returns undefined if none found.
 */
export function parseRetryDelayMs(text: string): number | undefined {
  const rpc = text.match(/"retryDelay"\s*:\s*"([\d.]+)s"/i);
  if (rpc) return Math.round(parseFloat(rpc[1]) * 1000);
  const m = text.match(/retry (?:in|after) ((?:\d+(?:\.\d+)?\s*[hms]\s*)+)/i);
  if (!m) return undefined;
  let ms = 0;
  for (const [, n, unit] of m[1].matchAll(/(\d+(?:\.\d+)?)\s*([hms])/gi)) {
    const v = parseFloat(n);
    ms += unit.toLowerCase() === "h" ? v * 3_600_000 : unit.toLowerCase() === "m" ? v * 60_000 : v * 1000;
  }
  return ms > 0 ? Math.round(ms) : undefined;
}

/** Exponential backoff with up to 50% jitter, capped at 20s. */
export function backoffDelayMs(attempt: number, random: () => number = Math.random): number {
  const base = 1000 * 2 ** attempt;
  return Math.min(20_000, base + random() * base * 0.5);
}

/** Human-friendly duration, e.g. "43 min", "2 h 5 min", "30 s". */
export function formatDuration(ms: number): string {
  const totalMin = Math.ceil(ms / 60_000);
  if (ms < 60_000) return `${Math.ceil(ms / 1000)} s`;
  if (totalMin < 60) return `${totalMin} min`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}
