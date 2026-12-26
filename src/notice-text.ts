// One place that words the bell: "ai làm · việc gì · kết quả", the project on
// the first line of the body. The page reads the last part of the title to
// decide the level (cần bạn / lỗi / để biết), so keep the result words here.
export const PART_LABELS: Record<string, string> = {
  script: "Kịch bản", illustrations: "Tranh minh họa", voice: "Voice", video: "Video",
  thumbnail: "Thumbnail", title: "Tiêu đề", tags: "Hashtag + Mô tả",
};

export const NEEDS_REVIEW = "Chờ bạn duyệt";
export const FAILED = "Bị lỗi";
const PART_RESULTS: Record<string, string> = { review: NEEDS_REVIEW, waiting: NEEDS_REVIEW, done: "Xong", doing: "Đang làm", error: FAILED, todo: "Chưa làm" };

export const noticeTitle = (who: string, what: string, result: string) => `${who} · ${what} · ${result}`;
export const noticeBody = (project: string | null | undefined, detail?: string | null) => [project, detail].filter(Boolean).join("\n") || null;

/** kind + title of a part notice; "waiting" counts as waiting for the owner. */
export function partNotice(who: string, part: string, status: string): { kind: string; title: string } {
  const shown = status === "waiting" ? "review" : status;
  return { kind: `claude_part_${shown}`, title: noticeTitle(who, PART_LABELS[part] ?? part, PART_RESULTS[shown] ?? shown) };
}

/** An order closed by the app or the owner, not by an agent failing. */
const CLOSED_BY_OWNER = /^(Đã thay bằng|Đã giao lại|Đã chia clip lại|Chủ đã|Agent này đã bị xóa)/;

/** Bell entry of a finished order; null = its parts were already reported. */
export function orderNotice(kind: string, failed: boolean, payload: Record<string, unknown>, note: string | null): { title: string; needsReview: boolean } | null {
  if (failed && CLOSED_BY_OWNER.test(note ?? "")) return null;
  if (payload.projectDeleted) return null;
  const who = typeof payload.agentName === "string" && payload.agentName ? payload.agentName : "Muse";
  const part = PART_LABELS[String(payload.part ?? "")] ?? "Phần việc";
  const hasProject = Boolean(payload.projectId);
  const [what, done]: [string, string | null] = ({
    channel_reload: ["Số liệu kênh", "Đã cập nhật"],
    product_search: ["Tìm sản phẩm", "Chờ bạn duyệt vào kho"],
    story_key: ["Kịch bản Story", "Đã ghi vào Sheet"],
    aff_script: ["Kịch bản", hasProject ? null : "Xong"],
    story_production: ["Sản xuất dự án", null],
    part_approved: [part, null],
    part_revise: [part, null],
    part_cancelled: [part, "Đã dừng theo ý bạn"],
    subtitle_translate: payload.purpose === "voice" ? ["Dịch lời voice", NEEDS_REVIEW] : ["Dịch phụ đề", "Đã xong"],
    clip_frames: ["Khung hình", NEEDS_REVIEW],
    clip_videos: ["Clip", NEEDS_REVIEW],
    clip_revise: [payload.slot === "frame" ? "Khung hình sửa lại" : "Clip sửa lại", NEEDS_REVIEW],
  } as Record<string, [string, string | null]>)[kind] ?? ["Việc được giao", "Xong"];
  if (failed) return { title: noticeTitle(who, what, FAILED), needsReview: false };
  return done ? { title: noticeTitle(who, what, done), needsReview: done.startsWith("Chờ bạn") } : null;
}

/** Raw engine errors in words the owner can act on. */
export function friendlyJobError(message: string | null | undefined): string | null {
  const text = (message ?? "").trim();
  if (!text) return null;
  if (/timed out|no exit|ETIMEDOUT/i.test(text)) return "Chạy quá lâu nên app đã dừng. Bấm tạo lại, nếu lặp lại thì mở lại app.";
  if (/ENOSPC|no space left/i.test(text)) return "Ổ đĩa đã đầy. Xóa bớt file rồi tạo lại.";
  if (/ENOENT|No such file|not found/i.test(text)) return "Thiếu một file cần dùng. Kiểm tra lại ảnh, voice của dự án rồi tạo lại.";
  if (/fetch failed|ECONNRESET|ECONNREFUSED|ENOTFOUND|network/i.test(text)) return "Mất kết nối mạng giữa chừng. Kiểm tra mạng rồi tạo lại.";
  return text.slice(0, 300);
}
