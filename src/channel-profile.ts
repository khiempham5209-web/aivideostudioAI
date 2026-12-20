/**
 * Thông tin công khai của một kênh (tên, ảnh, số theo dõi, giới thiệu),
 * đọc từ chính trang kênh qua link người dùng gắn trong Cài đặt.
 *
 * Chỉ tải từ đúng tên miền của các nền tảng dưới đây: link do người dùng
 * gõ, server không được gọi tới địa chỉ bất kỳ (mạng nội bộ…).
 */
export interface ChannelProfile {
  name: string | null;
  handle: string | null;
  followers: string | null;
  posts: string | null;
  bio: string | null;
  /** data: URL, vì ảnh của Facebook/Instagram không cho nhúng từ trang khác. */
  avatar: string | null;
  at: string;
}

const PAGE_HOSTS: Record<string, string[]> = {
  youtube: ["youtube.com"],
  facebook: ["facebook.com"],
  instagram: ["instagram.com"],
  threads: ["threads.net", "threads.com"],
};
const IMAGE_HOSTS = ["googleusercontent.com", "ggpht.com", "fbcdn.net", "cdninstagram.com", "tiktokcdn.com", "tiktokcdn-us.com", "tiktokcdn-eu.com"];
const MAX_PAGE = 6_000_000;
const MAX_IMAGE = 600_000;

export const canReadChannelProfile = (platform: string) => platform in PAGE_HOSTS;

function allowed(url: URL, hosts: string[]) {
  return url.protocol === "https:" && !url.port && hosts.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`));
}

async function fetchAllowed(address: string, hosts: string[], accept: string, limit: number): Promise<{ body: Buffer; type: string; url: URL }> {
  let url = new URL(address);
  if (url.protocol === "http:") url.protocol = "https:";
  for (let hop = 0; hop < 5; hop += 1) {
    if (!allowed(url, hosts)) throw new Error("Link không đúng tên miền của nền tảng");
    const response = await fetch(url, {
      redirect: "manual",
      headers: { "User-Agent": "Mozilla/5.0 (compatible; LinkPreview/1.0)", "Accept-Language": "vi,en;q=0.8", Accept: accept },
      signal: AbortSignal.timeout(15_000),
    });
    const next = response.status >= 300 && response.status < 400 ? response.headers.get("location") : null;
    if (next) {
      await response.body?.cancel().catch(() => {});
      url = new URL(next, url);
      continue;
    }
    if (response.status === 404) throw new Error("Không tìm thấy kênh này, kiểm tra lại link");
    if (!response.ok || !response.body) throw new Error(`Nền tảng không cho đọc (mã ${response.status})`);
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
      size += chunk.length;
      if (size > limit) throw new Error("Trang quá lớn");
      chunks.push(Buffer.from(chunk));
    }
    return { body: Buffer.concat(chunks), type: response.headers.get("content-type") ?? "", url };
  }
  throw new Error("Link chuyển hướng quá nhiều lần");
}

function decodeEntities(text: string) {
  const named: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
  return text
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
      if (code[0] !== "#") return named[code.toLowerCase()] ?? whole;
      const point = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : Number(code.slice(1));
      return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : "";
    })
    .replace(/[\s\u00a0\u202f]+/g, " ")
    .trim();
}

function metaOf(html: string, key: string) {
  for (const tag of html.match(/<meta\s[^>]*>/gi) ?? []) {
    if (!new RegExp(`(?:property|name)=["']${key}["']`, "i").test(tag)) continue;
    const content = tag.match(/content=(?:"([^"]*)"|'([^']*)')/i);
    if (content) return decodeEntities(content[1] ?? content[2] ?? "");
  }
  return "";
}

const COUNT = "(\\d[\\d.,]*(?: ?(?:triệu|nghìn|tỷ|Tr|N|T|K|M|B))?)";
const countBefore = (text: string, words: string) => text.match(new RegExp(`${COUNT} (?:${words})`, "i"))?.[1] ?? null;

export function parseChannelPage(platform: string, html: string, pageUrl: string): Omit<ChannelProfile, "avatar" | "at"> & { image: string | null } {
  const title = metaOf(html, "og:title"), about = metaOf(html, "og:description");
  const path = (() => { try { return decodeURIComponent(new URL(pageUrl).pathname); } catch { return ""; } })();
  // "Tên (@taikhoan) • …": Instagram, Threads
  const named = title.match(/^(.*?) \((@[^)]+)\)/);
  const first = path.split("/").filter(Boolean)[0] ?? "";
  // Link dạng /channel/UC…: tài khoản nằm trong trang, không nằm trong link.
  const vanity = platform === "youtube" ? html.match(/"vanityChannelUrl":"[^"]*\/(@[^"\/]+)"/)?.[1] : undefined;
  const handle = named?.[2] ?? vanity ?? (first.startsWith("@") ? first : platform === "facebook" && first && !/\.php$|^(people|pages|share)$/.test(first) ? `@${first}` : null);
  let text = about, bio: string | null = null;
  if (platform === "youtube") {
    // Trang còn liệt kê kênh khác, nên số đăng ký phải đi liền tài khoản của
    // chính kênh này, hoặc là dòng chỉ ghi riêng số (phần đầu trang kênh).
    const plain = html.replace(/[\u200e\u200f\u2066-\u2069]/g, "");
    const own = handle ? plain.match(new RegExp(`${handle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[ •"]{1,5}(\\d[^"\\\\]{0,30}(?:người đăng ký|subscribers?))`, "i"))?.[1] : undefined;
    const head = plain.match(/"(\d[^"\\]{0,30}(?:người đăng ký|subscribers?))"[^]{0,1500}?"(\d[^"\\]{0,20}videos?)"/);
    // Kênh không hiện số đăng ký: cạnh tài khoản của nó chỉ còn số video.
    const at = handle ? plain.indexOf(`"content":"${handle}"`) : -1;
    const videos = at < 0 ? undefined : plain.slice(at, at + 1200).match(/"accessibilityLabel":"(\d[^"\\]{0,20}videos?)"/i)?.[1];
    text = decodeEntities([own ?? head?.[1], head?.[2] ?? videos].filter(Boolean).join(" | "));
    bio = about || null;
  } else if (platform === "facebook") {
    bio = about.match(/(?:nói về điều này|talking about this|lượt thích|likes|đã ở đây|were here)\. (.+)$/i)?.[1] ?? null;
  } else if (platform === "threads") {
    bio = about.match(/(?:thread|threads|bài viết) • (.+?)\.? (?:Xem c|See the)/i)?.[1]?.replace(/[▓░]+/g, "").trim() || null;
  }
  return {
    name: named?.[1] || title || null,
    handle,
    followers: countBefore(text, "người theo dõi|người đăng ký|followers?|subscribers?"),
    posts: countBefore(text, "bài viết|posts?|threads?|videos?"),
    bio,
    image: metaOf(html, "og:image") || null,
  };
}

export async function fetchChannelAvatar(address: string | null): Promise<string | null> {
  if (!address) return null;
  try {
    const { body, type } = await fetchAllowed(address, IMAGE_HOSTS, "image/*", MAX_IMAGE);
    const kind = type.split(";")[0].trim();
    return /^image\/(jpeg|png|webp|gif)$/.test(kind) ? `data:${kind};base64,${body.toString("base64")}` : null;
  } catch {
    return null; // thiếu ảnh thì vẫn hiện tên
  }
}

const cache = new Map<string, { until: number; profile: ChannelProfile }>();

export async function readChannelProfile(platform: string, address: string, fresh = false): Promise<ChannelProfile> {
  const key = `${platform} ${address}`;
  const saved = cache.get(key);
  if (saved && !fresh && saved.until > Date.now()) return saved.profile;
  const { body, url } = await fetchAllowed(address, PAGE_HOSTS[platform] ?? [], "text/html", MAX_PAGE);
  if (/^\/(login|accounts\/login|checkpoint)/.test(url.pathname)) throw new Error("Nền tảng bắt đăng nhập mới cho xem kênh này");
  const { image, ...info } = parseChannelPage(platform, body.toString("utf8"), url.href);
  if (!info.name || (!image && !info.followers)) throw new Error("Không đọc được thông tin từ link này");
  const profile = { ...info, avatar: await fetchChannelAvatar(image), at: new Date().toISOString() };
  if (cache.size > 200) cache.clear();
  cache.set(key, { until: Date.now() + 6 * 3600_000, profile });
  return profile;
}
