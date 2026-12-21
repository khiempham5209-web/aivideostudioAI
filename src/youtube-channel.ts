/**
 * Số liệu công khai của một kênh YouTube qua YouTube Data API v3.
 * Chỉ cần API key (không cần đăng nhập kênh); mỗi lần đọc tốn 1 trong
 * 10.000 lượt miễn phí mỗi ngày.
 */
export interface YouTubeChannelStats {
  name: string | null;
  avatar: string | null;
  /** null khi kênh ẩn số đăng ký. */
  followers: number | null;
  videoCount: number | null;
  totalViews: number | null;
}

/** Link kênh → tham số tìm kênh của API; null = dạng link API không tra được. */
export function youtubeChannelQuery(link: string): Record<string, string> | null {
  let url: URL;
  try { url = new URL(link); } catch { return null; }
  if (!/(^|\.)youtube\.com$/i.test(url.hostname)) return null;
  let parts: string[];
  try { parts = decodeURIComponent(url.pathname).split("/").filter(Boolean); } catch { return null; }
  if (/^@./.test(parts[0] ?? "")) return { forHandle: parts[0] };
  if (parts[0] === "channel" && /^UC[\w-]{20,}$/.test(parts[1] ?? "")) return { id: parts[1] };
  if (parts[0] === "user" && parts[1]) return { forUsername: parts[1] };
  return null;
}

/** Lỗi của Google → câu người dùng hiểu và biết phải làm gì. */
export function youtubeErrorText(status: number, body: unknown): string {
  const error = (body as { error?: { message?: string; errors?: Array<{ reason?: string }>; details?: Array<{ reason?: string }> } } | null)?.error;
  const reasons = [...(error?.errors ?? []), ...(error?.details ?? [])].map((x) => x?.reason ?? "").join(" ");
  if (/API_KEY_INVALID|keyInvalid/.test(reasons)) return "Key không đúng, kiểm tra lại đã sao chép đủ chưa";
  if (/quotaExceeded|rateLimitExceeded|dailyLimitExceeded/.test(reasons)) return "Hết lượt gọi YouTube API hôm nay, mai tự chạy lại";
  if (/accessNotConfigured|SERVICE_DISABLED/.test(reasons)) return "Dự án Google của key này chưa bật YouTube Data API v3";
  if (/API_KEY_SERVICE_BLOCKED/.test(reasons)) return "Key đang bị giới hạn, chưa cho dùng YouTube Data API v3";
  if (/API_KEY_(HTTP_REFERRER|IP_ADDRESS|ANDROID_APP|IOS_APP)_BLOCKED|ipRefererBlocked/.test(reasons)) return "Key đang giới hạn nơi dùng. Đặt Application restrictions về None";
  return `YouTube API báo lỗi (mã ${status})`;
}

export async function fetchYouTubeChannel(key: string, link: string, call: typeof fetch = fetch): Promise<YouTubeChannelStats> {
  const query = youtubeChannelQuery(link);
  if (!query) throw new Error("Link YouTube cần có dạng youtube.com/@tenkenh hoặc youtube.com/channel/…");
  const url = `https://www.googleapis.com/youtube/v3/channels?${new URLSearchParams({ part: "snippet,statistics", ...query })}`;
  let response: Response;
  // Key đi trong header, không nằm trên URL để khỏi lọt vào nhật ký.
  try { response = await call(url, { headers: { "X-Goog-Api-Key": key }, signal: AbortSignal.timeout(15_000) }); }
  catch { throw new Error("Không kết nối được tới YouTube"); }
  const body = (await response.json().catch(() => null)) as { items?: Array<{ snippet?: { title?: string; thumbnails?: Record<string, { url?: string }> }; statistics?: { subscriberCount?: string; hiddenSubscriberCount?: boolean; videoCount?: string; viewCount?: string } }> } | null;
  if (!response.ok) throw new Error(youtubeErrorText(response.status, body));
  const channel = body?.items?.[0];
  if (!channel) throw new Error("Không tìm thấy kênh YouTube theo link này");
  const num = (v?: string) => (v !== undefined && /^\d+$/.test(v) ? Number(v) : null);
  const { statistics: s = {}, snippet = {} } = channel;
  return {
    name: snippet.title ?? null,
    avatar: snippet.thumbnails?.medium?.url ?? snippet.thumbnails?.default?.url ?? null,
    followers: s.hiddenSubscriberCount ? null : num(s.subscriberCount),
    videoCount: num(s.videoCount),
    totalViews: num(s.viewCount),
  };
}
