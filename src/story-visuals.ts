/* Quy tắc Story + hình theo từng cảnh (chủ chốt 2026-12-18).
 * Quy tắc sửa được ở Cài đặt → "Bộ quy tắc Story" (user_settings.story_rules);
 * chưa sửa thì dùng bản mặc định dưới đây. Mỗi cảnh kịch bản có đúng một file
 * hình: tranh (PNG/JPG) hoặc clip chuyển động (MP4), tên file mang số cảnh. */
import type { MediaInfo } from "./clip-plan.js";

export const DEFAULT_STORY_RULES = [
  "ĐỊNH DẠNG: truyện tranh kể chuyện, nét mực đen tối giản trên nền trắng, một tranh cho một tình huống/nhịp kể, KHÔNG chữ trong tranh (phụ đề là lớp riêng), trừ chi tiết nhỏ ở quy tắc khóa số 2. Giọng kể: clone minan (exe tạo).",
  "NHÂN VẬT: nhân vật/động vật/bối cảnh tạo riêng cho từng truyện, khóa nét bằng một mô tả gốc (prompt gốc) dùng NGUYÊN VĂN ở mọi cảnh + ảnh mẫu dàn nhân vật. Chỉ đổi hành động, tư thế, biểu cảm.",
  "CHỮ KÝ KÊNH: một vật màu điểm nhấn duy nhất trong thế giới đen trắng + chữ \"K\" khoanh tròn nhỏ, mờ ở góc mọi khung; màu K khớp màu điểm nhấn của truyện. Lớp chi tiết môi trường mặc định mọi cảnh (khói, mây, cỏ, hơi thở, bụi).",
  "NHỊP: một hoạt cảnh = một lần tình huống thay đổi (đổi người, nơi, hành động hoặc cảm xúc). Trung bình 5,5 giây/tranh, trần cứng 10 giây/tranh, mở đầu/cao trào 2–4 giây. Số tranh ≈ thời lượng(giây) ÷ 5,5 (5 phút ≈ 55, 10 phút ≈ 110).",
  "SỐ CẢNH CHUYỂN ĐỘNG: 1 phút = 3, 3 phút = 6, 5 phút = 10, 10 phút = 20.",
  "CHUYỂN ĐỘNG: cảnh chuyển động là clip MP4 có nhân vật cử động thật (miệng người đang nói, chớp mắt, quay đầu, bàn tay), giữ nguyên nét vẽ và nhân vật đã khóa, không làm giống người thật. Số clip và vị trí làm đúng quy tắc Hình theo cảnh, ưu tiên cảnh có hành động rõ và đoạn cao trào. Không nộp MP4 chỉ phóng to/thu nhỏ một ảnh đứng yên.",
  "CẢNH TRANH TĨNH: vẽ tách lớp nhân vật và nền, có tiền cảnh và hậu cảnh để máy quay lia có chiều sâu. Hai cảnh liền nhau phải khác góc máy hoặc cỡ cảnh, nhưng cùng nơi thì vẫn đúng bối cảnh đã khóa.",
  "CHUYỂN CẢNH: chọn theo nội dung từng đoạn. Cảnh nối tiếp nhau thì cắt thẳng; đổi nơi chốn hoặc thời gian thì Crossfade; sang chương mới hoặc khoảng lặng thì Fade Through Black; hồi tưởng thì Circle Open. KHÔNG lặp một chu kỳ cố định, không dùng y hệt trình tự của video trước. Không zoom ra/vào luân phiên gây rung mỏi mắt.",
  "KHÔNG LẶP KHUÔN: mỗi truyện có mở đầu, bố cục và kết riêng; không dùng lại nguyên câu mở, câu kết hay dàn cảnh của truyện khác.",
  "THỨ TỰ: bảng nhịp/kịch bản (lời kể | mô tả tranh | nhân vật) → dàn nhân vật → ảnh mẫu từng địa điểm → tranh và clip theo từng cảnh. Tự kiểm tra theo quy tắc khóa, làm lại cảnh hỏng trước khi nộp. Khoảng 60% tranh vẽ mới, còn lại cắt khung/lia máy từ tranh toàn cảnh + thư viện hình dùng lại.",
].join("\n");

/** Khóa cho MỌI dự án, Story và AFF, đi kèm mọi lệnh có làm hình hoặc kịch bản.
 *  Không sửa được ở Cài đặt; Cài đặt chỉ hiện ra để xem. */
export const LOCKED_SCENE_RULES = [
  "1. BÁM KHUNG CẢNH: các cảnh cùng một nơi giữ nguyên phòng, đồ đạc và chỗ của từng người; chỉ đổi góc máy và hành động.",
  "2. CHI TIẾT NHỎ: nhân vật nhìn vào thứ gì thì thứ đó phải có nội dung đúng lời kể, không để trống (ví dụ: tra điểm thì màn hình có bảng môn và điểm). Mỗi cảnh chỉ thêm 1-2 chi tiết mà lời kể cần, không bày thêm. Riêng chỗ này được có chữ và số, chèn bằng lớp đồ họa cho đúng.",
  "3. ĐÚNG NHÂN VẬT 100%: mỗi nhân vật là CÙNG MỘT NGƯỜI ở mọi cảnh, cả tranh lẫn clip: mặt, tuổi, tóc, dáng, quần áo (chỉ đổi đồ khi lời kể nói đổi). Chốt ảnh mẫu nhân vật trước, rồi dựng mọi cảnh từ đúng ảnh mẫu đó, không vẽ lại chỉ bằng lời tả. Clip làm từ đúng tranh của cảnh, mặt và tuổi không được đổi giữa chừng. Trước khi nộp, đặt từng cảnh cạnh ảnh mẫu để so; lệch thì làm lại.",
  "4. ĐÚNG TÂM TRẠNG: nét mặt, ánh mắt và dáng người theo đúng cốt truyện ở cảnh đó (vui, buồn, lo, giận, ngỡ ngàng…), không cười khi chuyện buồn. Khi một người đang nói thì chỉ người đó mở miệng; người nghe ngậm miệng, nhìn người nói, không cười hở răng, trừ khi lời kể nói họ cười.",
];

/** Khóa cho Story có cảnh chuyển động (chủ chốt 2026-12-26). */
export const STORY_MOTION_RULE = "CHỈ NHÂN VẬT CỬ ĐỘNG: trong cảnh chuyển động chỉ có miệng người đang nói, chớp mắt, bàn tay và cử chỉ nhỏ đúng lời kể. Miệng chỉ động lúc có tiếng nói, người nghe chỉ chớp mắt. Nhà cửa, cửa, cây, đồ đạc và góc máy đứng yên. Mặt, tuổi, quần áo và nét vẽ không được đổi, rung hay mờ giữa chừng.";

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

/** The owner's own number of clips for a project (parts_json.motionClips); null = by length. */
export function cleanMotionClips(value: unknown): number | null {
  const n = value === "" || value === null || value === undefined ? NaN : Number(value);
  return Number.isInteger(n) && n >= 0 && n <= 100 ? n : null;
}
export function storyClipTarget(own: unknown, rules: string, durationSec: number, sceneCount = 0): number {
  const n = cleanMotionClips(own);
  if (n === null) return motionSceneTarget(rules, durationSec, sceneCount);
  return sceneCount > 0 ? Math.min(n, sceneCount) : n;
}
/** n shared over the start, the middle and the end; extras go to the start, then the end. */
export function thirds(n: number): [number, number, number] {
  const start = Math.ceil(n / 3), end = Math.ceil((n - start) / 2);
  return [start, n - start - end, end];
}
const ZONES = ["đầu", "giữa", "cuối"];
/** Scenes of each third, [from, to], 1-based. */
export function clipZones(sceneCount: number): Array<[number, number]> {
  const [a, b] = thirds(sceneCount);
  return [[1, a], [a + 1, a + b], [a + b + 1, sceneCount]];
}
/** Why a clip for this scene is not wanted; "" = it is. */
export function clipSlotProblem(files: StoryVisualFile[], sceneNo: number, sceneCount: number, target: number): string {
  const others = [...new Set(files.filter(moves).map((f) => sceneNumberOf(String(f.fileName ?? ""))))].filter((n): n is number => Boolean(n) && n !== sceneNo);
  if (files.some((f) => moves(f) && sceneNumberOf(String(f.fileName ?? "")) === sceneNo)) return ""; // a better take of the same clip
  if (others.length >= target) return `Chủ chỉ cần đúng ${target} clip và đã đủ. Cảnh ${sceneNo} nộp tranh canh-${String(sceneNo).padStart(3, "0")}.png.`;
  const zones = clipZones(sceneCount), quota = thirds(target);
  const z = zones.findIndex(([from, to]) => sceneNo >= from && sceneNo <= to);
  const [from, to] = zones[z];
  const inZone = others.filter((n) => n >= from && n <= to);
  if (inZone.length >= quota[z]) return `Đoạn ${ZONES[z]} (cảnh ${from}-${to}) đã đủ ${quota[z]} clip. Cảnh ${sceneNo} nộp tranh; clip còn lại làm ở đoạn khác.`;
  if (z === 0 && sceneNo !== 1 && !others.includes(1) && inZone.length === quota[0] - 1) return `Đoạn đầu còn đúng 1 clip và phải dành cho cảnh 1. Cảnh ${sceneNo} nộp tranh.`;
  return "";
}
/** The clip rule of an order, in words. */
export function clipRuleText(target: number, sceneCount: number, acting = false): string {
  if (!target) return acting ? "Dự án này không cần cảnh cử động nào. " : "Video này KHÔNG dùng clip: mọi cảnh nộp tranh PNG. ";
  const quota = thirds(target), zones = sceneCount ? clipZones(sceneCount) : null;
  const where = ZONES.map((name, i) => `${quota[i]} ${acting ? "cảnh" : "clip"} ở đoạn ${name}${zones ? ` (cảnh ${zones[i][0]}-${zones[i][1]})` : " (một phần ba số cảnh)"}`).join(", ");
  if (acting) return `Video này cần ĐÚNG ${target} cảnh cử động: ${where}. Cảnh 1 bắt buộc là cảnh cử động. Chọn cảnh có người nói chuyện hoặc cảm xúc rõ, thấy rõ mặt, không nằm sát nhau. `;
  return `Video này cần ĐÚNG ${target} clip MP4, không hơn không kém: ${where}. Cảnh 1 bắt buộc là clip. Trong mỗi đoạn, chọn cảnh có hành động rõ và không nằm sát nhau. App từ chối clip thừa, nên đừng tạo dư kẻo phí lượt. `;
}

/** "canh-012.png", "nhip-012.mp4" → 12. Tên khác (dàn nhân vật…) → null. */
export function sceneNumberOf(fileName: string): number | null {
  const m = /^(?:canh|nhip|scene)[-_ ]?0*(\d{1,4})\.[a-z0-9]+$/i.exec(fileName.trim());
  return m && Number(m[1]) > 0 ? Number(m[1]) : null;
}

export interface StoryVisualFile { fileName?: unknown; mimeType?: unknown; assetId?: unknown; acting?: unknown }
const isClip = (f: StoryVisualFile) => String(f.mimeType ?? "").startsWith("video/") || /\.(mp4|mov|webm|mkv)$/i.test(String(f.fileName ?? ""));
/** A scene that moves: a clip, or a picture the exe makes act. */
const moves = (f: StoryVisualFile) => isClip(f) || Boolean(f.acting);

export interface StoryVisualState { scenes: number; have: number; motion: number; motionTarget: number; missing: number[]; firstIsClip: boolean; complete: boolean; note: string; gap: string }

export function storyVisualState(files: StoryVisualFile[], sceneCount: number, motionTarget: number, clipLimit = false, acting = false): StoryVisualState {
  const noun = acting ? "cảnh cử động (tranh kèm acting)" : "clip chuyển động (MP4)";
  const byScene = new Map<number, StoryVisualFile>();
  for (const f of files) {
    const n = sceneNumberOf(String(f.fileName ?? ""));
    if (n && n <= sceneCount) byScene.set(n, f);
  }
  const missing: number[] = [];
  for (let n = 1; n <= sceneCount; n += 1) if (!byScene.has(n)) missing.push(n);
  const motion = [...byScene.values()].filter(moves).length;
  const first = byScene.get(1);
  const firstIsClip = Boolean(first && moves(first));
  const gaps: string[] = [];
  if (missing.length) gaps.push(`thiếu hình cảnh ${missing.slice(0, 15).join(", ")}${missing.length > 15 ? `… (${missing.length} cảnh)` : ""}`);
  // Out of video turns: the scenes left keep their drawing and the video still gets made.
  if (!clipLimit && motion < motionTarget) gaps.push(`mới có ${motion}/${motionTarget} ${noun}`);
  if (!clipLimit && motionTarget > 0 && first && !firstIsClip) gaps.push(`cảnh 1 phải là ${noun}`);
  return {
    scenes: sceneCount, have: byScene.size, motion, motionTarget, missing, firstIsClip, complete: !gaps.length,
    note: `Đã có ${byScene.size}/${sceneCount} cảnh · ${acting ? "cảnh cử động" : "clip chuyển động"} ${motion}/${motionTarget}${clipLimit && motion < motionTarget ? ` · ${acting ? "các cảnh còn lại không hợp cử động" : "agent hết lượt tạo video"}, cảnh còn lại dùng tranh` : ""}`, gap: gaps.join("; "),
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
