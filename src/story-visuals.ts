/* Quy tắc Story + hình theo từng cảnh (chủ chốt 2026-12-18).
 * Quy tắc sửa được ở Cài đặt → "Bộ quy tắc Story" (user_settings.story_rules);
 * chưa sửa thì dùng bản mặc định dưới đây. Mỗi cảnh kịch bản có đúng một file
 * hình: tranh (PNG/JPG) hoặc clip chuyển động (MP4), tên file mang số cảnh. */
import type { MediaInfo } from "./clip-plan.js";

export const DEFAULT_STORY_RULES = [
  "ĐỊNH DẠNG: truyện tranh kể chuyện, nét mực đen tối giản trên nền trắng, một tranh cho một tình huống/nhịp kể, KHÔNG chữ trong tranh (phụ đề là lớp riêng). Giọng kể: clone minan (exe tạo).",
  "NHÂN VẬT: nhân vật/động vật/bối cảnh tạo riêng cho từng truyện, khóa nét bằng một mô tả gốc (prompt gốc) dùng NGUYÊN VĂN ở mọi cảnh + ảnh mẫu dàn nhân vật. Chỉ đổi hành động, tư thế, biểu cảm.",
  "CHỮ KÝ KÊNH: một vật màu điểm nhấn duy nhất trong thế giới đen trắng + chữ \"K\" khoanh tròn nhỏ, mờ ở góc mọi khung; màu K khớp màu điểm nhấn của truyện. Lớp chi tiết môi trường mặc định mọi cảnh (khói, mây, cỏ, hơi thở, bụi).",
  "NHỊP: một hoạt cảnh = một lần tình huống thay đổi (đổi người, nơi, hành động hoặc cảm xúc). Trung bình 5,5 giây/tranh, trần cứng 10 giây/tranh, mở đầu/cao trào 2–4 giây. Số tranh ≈ thời lượng(giây) ÷ 5,5 (5 phút ≈ 55, 10 phút ≈ 110).",
  "SỐ CẢNH CHUYỂN ĐỘNG: 1 phút = 3, 3 phút = 6, 5 phút = 10, 10 phút = 20.",
  "CHUYỂN ĐỘNG: cảnh chuyển động là clip MP4 có nhân vật hoặc vật thể cử động thật (bước đi, quay đầu, tay, tóc, khói, mưa, nước), giữ nguyên nét mực đen và nhân vật đã khóa, không làm giống người thật. Cảnh 1 và đoạn cao trào bắt buộc là clip, số còn lại rải đều cả video. Không nộp MP4 chỉ phóng to/thu nhỏ một ảnh đứng yên.",
  "CẢNH TRANH TĨNH: vẽ tách lớp nhân vật và nền, có tiền cảnh và hậu cảnh để máy quay lia có chiều sâu. Hai cảnh liền nhau phải khác góc máy hoặc cỡ cảnh.",
  "CHUYỂN CẢNH: chọn theo nội dung từng đoạn. Cảnh nối tiếp nhau thì cắt thẳng; đổi nơi chốn hoặc thời gian thì Crossfade; sang chương mới hoặc khoảng lặng thì Fade Through Black; hồi tưởng thì Circle Open. KHÔNG lặp một chu kỳ cố định, không dùng y hệt trình tự của video trước. Không zoom ra/vào luân phiên gây rung mỏi mắt.",
  "KHÔNG LẶP KHUÔN: mỗi truyện có mở đầu, bố cục và kết riêng; không dùng lại nguyên câu mở, câu kết hay dàn cảnh của truyện khác.",
  "THỨ TỰ: bảng nhịp/kịch bản (lời kể | mô tả tranh | nhân vật) → dàn nhân vật → tranh và clip theo từng cảnh. Tự kiểm tra, làm lại cảnh hỏng trước khi nộp. Khoảng 60% tranh vẽ mới, còn lại cắt khung/lia máy từ tranh toàn cảnh + thư viện hình dùng lại.",
].join("\n");

/** Số cảnh chuyển động cho một độ dài, đọc từ dòng "SỐ CẢNH CHUYỂN ĐỘNG"
 *  ("5 phút = 10"). Giữa hai mốc thì nội suy. Chủ xóa dòng đó = 0. */
export function motionSceneTarget(rules: string, durationSec: number, sceneCount = 0): number {
  const line = rules.split("\n").find((l) => /SỐ CẢNH CHUYỂN ĐỘNG/i.test(l)) ?? "";
  const marks = [...line.matchAll(/(\d+(?:[.,]\d+)?)\s*(phút|giây)\s*=\s*(\d+)/gi)]
    .map((m) => ({ sec: Number(m[1].replace(",", ".")) * (m[2].toLowerCase() === "phút" ? 60 : 1), n: Number(m[3]) }))
    .filter((m) => m.sec > 0).sort((a, b) => a.sec - b.sec);
  if (!marks.length || !(durationSec > 0)) return 0;
  const first = marks[0], last = marks[marks.length - 1];
  let n: number;
  if (durationSec <= first.sec) n = Math.max(Math.min(2, first.n), (first.n * durationSec) / first.sec);
  else if (durationSec >= last.sec) n = (last.n * durationSec) / last.sec;
  else {
    const hi = marks.findIndex((m) => m.sec >= durationSec);
    const a = marks[hi - 1], b = marks[hi];
    n = a.n + ((b.n - a.n) * (durationSec - a.sec)) / (b.sec - a.sec);
  }
  n = Math.round(n);
  return sceneCount > 0 ? Math.min(n, sceneCount) : n;
}

/** "canh-012.png", "nhip-012.mp4" → 12. Tên khác (dàn nhân vật…) → null. */
export function sceneNumberOf(fileName: string): number | null {
  const m = /^(?:canh|nhip|scene)[-_ ]?0*(\d{1,4})\.[a-z0-9]+$/i.exec(fileName.trim());
  return m && Number(m[1]) > 0 ? Number(m[1]) : null;
}

export interface StoryVisualFile { fileName?: unknown; mimeType?: unknown; assetId?: unknown }
const isClip = (f: StoryVisualFile) => String(f.mimeType ?? "").startsWith("video/") || /\.(mp4|mov|webm|mkv)$/i.test(String(f.fileName ?? ""));

export interface StoryVisualState { scenes: number; have: number; motion: number; motionTarget: number; missing: number[]; firstIsClip: boolean; complete: boolean; note: string; gap: string }

export function storyVisualState(files: StoryVisualFile[], sceneCount: number, motionTarget: number): StoryVisualState {
  const byScene = new Map<number, StoryVisualFile>();
  for (const f of files) {
    const n = sceneNumberOf(String(f.fileName ?? ""));
    if (n && n <= sceneCount) byScene.set(n, f);
  }
  const missing: number[] = [];
  for (let n = 1; n <= sceneCount; n += 1) if (!byScene.has(n)) missing.push(n);
  const motion = [...byScene.values()].filter(isClip).length;
  const first = byScene.get(1);
  const firstIsClip = Boolean(first && isClip(first));
  const gaps: string[] = [];
  if (missing.length) gaps.push(`thiếu hình cảnh ${missing.slice(0, 15).join(", ")}${missing.length > 15 ? `… (${missing.length} cảnh)` : ""}`);
  if (motion < motionTarget) gaps.push(`mới có ${motion}/${motionTarget} clip chuyển động (MP4)`);
  if (motionTarget > 0 && first && !firstIsClip) gaps.push("cảnh 1 phải là clip chuyển động");
  return {
    scenes: sceneCount, have: byScene.size, motion, motionTarget, missing, firstIsClip, complete: !gaps.length,
    note: `Đã có ${byScene.size}/${sceneCount} cảnh · clip chuyển động ${motion}/${motionTarget}`, gap: gaps.join("; "),
  };
}

/** Đo file nộp cho một cảnh. Trả danh sách lỗi (rỗng = đạt). */
export function checkSceneVisual(kind: "image" | "video", aspect: string, media: MediaInfo | null): string[] {
  if (!media || !media.width || !media.height) return [kind === "image" ? "File không phải ảnh PNG/JPG đọc được." : "File không phải video đọc được."];
  const errors: string[] = [];
  const [w, h] = aspect.split(":").map(Number);
  if (w && h && Math.abs(media.width / media.height / (w / h) - 1) > 0.03) errors.push(`Sai tỉ lệ: nhận ${media.width}×${media.height}, cần ${aspect}.`);
  if (Math.min(media.width, media.height) < 700) errors.push(`Quá nhỏ: nhận ${media.width}×${media.height}, cạnh ngắn cần ít nhất 720.`);
  if (kind === "video" && (media.durationSec ?? 0) < 2) errors.push(`Quá ngắn: nhận ${Math.round((media.durationSec ?? 0) * 10) / 10} giây, clip cần ít nhất 2 giây.`);
  return errors;
}
