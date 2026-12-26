/** Where an installed app learns about a new version. GitHub comes first: it
 *  holds the installer anyway and keeps answering while Render has the web
 *  server suspended. The web server is the spare. */
export interface PublishedVersion { version: string; downloadUrl: string; notes?: string; minVersion?: string }

export const GITHUB_VERSION_URL = "https://raw.githubusercontent.com/khiempham5209-web/aivideostudioAI/main/desktop/version.json";

type Fetcher = (url: string, init: { signal: AbortSignal }) => Promise<Response>;

/** The first source that gives a usable answer, or null when none does. */
export async function fetchPublishedVersion(sources: string[], get: Fetcher = fetch, timeoutMs = 8000): Promise<PublishedVersion | null> {
  for (const url of sources) {
    try {
      const res = await get(url, { signal: AbortSignal.timeout(timeoutMs) });
      if (!res.ok) continue;
      const info = (await res.json()) as PublishedVersion | null;
      if (info && /^\d+(\.\d+)+$/.test(info.version) && info.version !== "0.0.0" && /^https:\/\//.test(info.downloadUrl)) return info;
    } catch { /* unreachable or not JSON: ask the next one */ }
  }
  return null;
}
