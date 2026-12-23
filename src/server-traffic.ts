/** Bytes the web server sends out, by kind. Render's free plan stops the whole
 *  server at 5 GB a month, so what leaves it is counted here and kept in Neon,
 *  where the desktop app can still read it once the server is stopped. */
export const RENDER_FREE_BYTES = 5 * 1024 ** 3;
export type TrafficKind = "web" | "shop" | "agent" | "app" | "files" | "neon";
type Count = { bytes: number; hits: number };
const pending = new Map<string, Count>(); // "2026-12-23|web"

export const trafficDay = (d = new Date()) => d.toISOString().slice(0, 10); // Render's month runs on UTC

export function addTraffic(kind: TrafficKind, bytes: number, hits = 1) {
  if (!(bytes > 0)) return;
  const key = `${trafficDay()}|${kind}`, count = pending.get(key) ?? { bytes: 0, hits: 0 };
  count.bytes += bytes; count.hits += hits;
  pending.set(key, count);
}

/** What was counted since the last call; the caller puts it back if it cannot be saved. */
export function takeTraffic() {
  const rows = [...pending].map(([key, count]) => { const [day, kind] = key.split("|"); return { day, kind, ...count }; });
  pending.clear();
  return rows;
}
export function putBackTraffic(rows: ReturnType<typeof takeTraffic>) {
  for (const row of rows) {
    const key = `${row.day}|${row.kind}`, count = pending.get(key) ?? { bytes: 0, hits: 0 };
    count.bytes += row.bytes; count.hits += row.hits;
    pending.set(key, count);
  }
}

export function trafficKindOf(pathname: string, host = ""): TrafficKind {
  if (pathname.startsWith("/api/public/") || (/(^|\.)hukiai258\.com$/.test(host) && !pathname.startsWith("/api/"))) return "shop";
  if (pathname.startsWith("/api/bridge/")) return "agent";
  if (pathname.startsWith("/api/desktop/")) return "app";
  return "web";
}

/** 80 or 95 once that share of the month is used, else 0. */
export const trafficLevel = (bytes: number) => bytes >= RENDER_FREE_BYTES * 0.95 ? 95 : bytes >= RENDER_FREE_BYTES * 0.8 ? 80 : 0;
