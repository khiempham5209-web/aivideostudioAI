/**
 * Gộp hai bản cài đặt giao diện (user_settings.client_prefs) theo từng mục.
 *
 * Trước đây cả gói đi theo bản lưu sau cùng: một trang web mở sẵn, chưa biết
 * link kênh vừa thêm ở app, chỉ cần đổi dự án đang chọn là xóa mất link.
 * Giờ mỗi mục (khóa ngoài cùng của prefs) có giờ sửa riêng trong `stamps`;
 * mục sửa sau thắng, mục bên kia không biết thì giữ nguyên.
 * Giao diện có bản sao của luật này: mergePrefs trong public/index.html.
 */
interface Pack { savedAt: number; prefs: Record<string, unknown>; stamps: Record<string, number> }

function read(raw: unknown): Pack | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const data = JSON.parse(raw) as Partial<Pack> | null;
    if (!data || typeof data !== "object" || !data.prefs || typeof data.prefs !== "object") return null;
    return { savedAt: Number(data.savedAt) || 0, prefs: data.prefs, stamps: data.stamps && typeof data.stamps === "object" ? data.stamps : {} };
  } catch {
    return null;
  }
}

export function mergeClientPrefs(first: string | null | undefined, second: string | null | undefined): string | null {
  const a = read(first), b = read(second);
  if (!a || !b) return (a ? first : b ? second : second ?? first) ?? null;
  const prefs: Pack["prefs"] = {}, stamps: Pack["stamps"] = {};
  for (const key of new Set([...Object.keys(a.prefs), ...Object.keys(b.prefs), ...Object.keys(a.stamps), ...Object.keys(b.stamps)])) {
    const at = Number(a.stamps[key]) || 0, bt = Number(b.stamps[key]) || 0;
    // Bằng nhau (bản cũ chưa có giờ): bên có mục thắng, cả hai cùng có thì theo gói lưu sau.
    const from = at !== bt ? (at > bt ? a : b) : !(key in a.prefs) ? b : !(key in b.prefs) ? a : a.savedAt > b.savedAt ? a : b;
    if (key in from.prefs) prefs[key] = from.prefs[key];
    if (at || bt) stamps[key] = Math.max(at, bt);
  }
  return JSON.stringify({ savedAt: Math.max(a.savedAt, b.savedAt), prefs, stamps });
}
