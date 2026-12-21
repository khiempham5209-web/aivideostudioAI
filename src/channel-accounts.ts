/**
 * Một nền tảng gắn được nhiều tài khoản. Tài khoản đầu dùng mã của chính nền
 * tảng ("tiktok"), tài khoản gắn thêm có mã "tiktok-<đuôi>". Mã này nằm trong
 * user_settings.channel_links và cột platform của các mốc số liệu.
 */
const ACCOUNT_KEY = /^(tiktok|shopee|facebook|youtube|instagram|threads|x|zalo)-[a-z0-9]{1,20}$/;

/** "tiktok-ab12" → "tiktok"; mã khác giữ nguyên. */
export const channelBase = (key: string): string => key.match(ACCOUNT_KEY)?.[1] ?? key;

/** Mã tài khoản do giao diện gửi lên; không hợp lệ thì coi như tài khoản chính. */
export const readAccountKey = (raw: unknown, base: string): string => (typeof raw === "string" && channelBase(raw) === base ? raw : base);

/** Các tài khoản đang có tag của một nền tảng, tài khoản chính đứng đầu. */
export function channelAccounts(channelLinks: string | null | undefined, base: string): string[] {
  let extra: unknown;
  try { extra = (JSON.parse(channelLinks ?? "{}") as { extra?: unknown } | null)?.extra; } catch { extra = []; }
  const keys = (Array.isArray(extra) ? extra : []).map((x: { key?: unknown } | null) => String(x?.key ?? ""));
  return [base, ...keys.filter((key) => key !== base && channelBase(key) === base)];
}

/** Khóa cất kết nối TikTok: tài khoản chính giữ đúng email như trước giờ. */
export const tiktokConnectionId = (email: string, account: string): string => (account === "tiktok" ? email : `${email}#${account}`);
