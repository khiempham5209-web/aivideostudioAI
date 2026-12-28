/* Mẫu lệnh cố định cho agent (chủ chốt 2026-12-11): MỌI lệnh app giao cho
 * agent (Muse hay bất kỳ agent nào) đều được SERVER đóng gói theo đúng một
 * form — payload.order — gồm 5 mục cố định:
 *   1. task         việc gì, dự án nào, CHỈ làm phần nào
 *   2. rules        quy tắc bắt buộc, chép nguyên văn từ Cài đặt / chuẩn đã
 *                   chốt TẠI LÚC GIAO (đổi Cài đặt sau thì lệnh mới mang bản mới)
 *   3. inputs       dữ liệu đầu vào
 *   4. deliverables nộp gì, định dạng nào, gọi endpoint nào, body ra sao
 *   5. after        sau khi nộp: chờ duyệt hay xong, đóng lệnh thế nào, lệnh
 *                   nào có thể tới tiếp
 * + instruction: bản chữ gộp 5 mục để agent đọc là làm, không cần nhớ gì.
 * Các field cũ của payload giữ nguyên (agent đang chạy không gãy); order
 * chỉ được THÊM vào. Đóng gói ở server nên giao từ web, exe hay server tự
 * giao đều ra cùng một form. */
import {
  DEFAULT_PRODUCT_RULES,
  getProduct,
  getProject,
  getUserSettings,
  listScenes,
} from "./storage/db.js";

import { imageStyleRule } from "./image-styles.js";
import { actingRuleText, cleanMotionMode } from "./scene-acting.js";
import { cleanMotionClips, clipRuleText, DEFAULT_STORY_RULES, LOCKED_SCENE_RULES, sceneNumberOf, STORY_MOTION_RULE, storyClipTarget } from "./story-visuals.js";
import { SUBTITLE_LANGS } from "./subtitle-langs.js";
import { productPhotoOrder } from "./product-photos.js";
import { targetVoiceWords, voiceWordsPerSec } from "./voice-rate.js";

export const ORDER_FORM = "AVS-LENH/v1";

type Dict = Record<string, unknown>;

export interface OrderDeliverable {
  part: string;
  what: string;
  format: string;
  method: "POST";
  endpoint: string;
  body: string;
  required: boolean;
}

export interface AgentOrder {
  form: string;
  kind: string;
  task: { title: string; projectId: string | null; projectTitle: string; doOnly: string[]; doNot: string[] };
  rules: Array<{ source: string; text: string }>;
  inputs: Dict;
  deliverables: OrderDeliverable[];
  after: { needsApproval: string[]; close: string; closesItself: boolean; nextOrders: string[]; notes: string[] };
  instruction: string;
}

/** Luật chung cho mọi lệnh — không đổi theo loại việc. */
const GENERAL_RULES = [
  "Chỉ làm đúng các phần ghi trong task.doOnly. Không làm phần khác, không tự mở rộng phạm vi.",
  "Làm đúng mọi quy tắc trong rules. Không tự đổi, không tự 'sáng tạo' ngoài quy tắc.",
  "Nộp đúng định dạng và đúng endpoint ghi trong deliverables. Kết quả phải là nội dung/file thật trong app — không báo Xong suông, không chỉ trả lời trong chat.",
  "Thiếu dữ liệu đầu vào hoặc không làm được: báo POST /api/bridge/projects/{projectId}/part-status { part, status:\"error\", note:\"<lý do cụ thể>\" } (hoặc đóng lệnh status:\"failed\" kèm resultNote) — KHÔNG đoán, không bịa dữ liệu.",
  "Các phần làm ĐỘC LẬP: một phần bị kẹt (hết lượt, bị giới hạn tạo ảnh hoặc video, lỗi công cụ) thì báo part-status \"error\" kèm lý do cho RIÊNG phần đó, rồi làm tiếp ngay các phần còn lại trong lệnh và các lệnh khác đang chờ. Làm xong mà KHÔNG GỬI ĐƯỢC FILE vào app (phiên nền không được phép tải file, chờ chủ phê duyệt...) cũng là kẹt: báo error kèm đúng lý do và việc chủ cần bấm, không để nguyên \"đang làm 90%\". Không dừng cả dự án, không đóng cả lệnh failed vì một phần. Chỉ chờ khi phần sau thật sự cần phần trước (chưa có kịch bản). Chủ sẽ bấm Tiếp tục hoặc giao người khác, lúc đó có lệnh mới.",
  "Báo tiến độ để chủ thấy trên app: nhận việc xong gửi ngay POST /api/bridge/projects/{projectId}/part-status { part, status:\"doing\", progress: 5, progressNote:\"đã nhận\" }, rồi cập nhật progress (0-100) ở mỗi mốc thật, ít nhất 2 phút một lần. Lệnh clip_* không cần.",
];

type StoryScene = ReturnType<typeof listScenes>[number];
/** Độ dài thật theo voice khi mọi cảnh đã có voice, chưa có thì độ dài mục tiêu. */
export function storyLengthSec(targetSec: number, scenes: StoryScene[]): number {
  if (!scenes.length || scenes.some((s) => !s.voice_duration_sec)) return targetSec;
  return Math.min(targetSec, scenes.reduce((sum, s) => sum + (s.voice_duration_sec ?? 0), 0));
}
function sceneInputs(scenes: StoryScene[]) {
  if (!scenes.length) return undefined;
  return scenes.map((s, i) => ({ n: i + 1, text: s.voice_text, ...(s.visual_query ? { visual: s.visual_query } : {}), ...(s.voice_duration_sec ? { sec: Math.round(s.voice_duration_sec * 10) / 10 } : {}) }));
}

/** Số cảnh đã nộp hình. */
function deliveredScenes(parts: Dict): number[] {
  const files = (parts.illustrations as { files?: Array<{ fileName?: string }> } | undefined)?.files ?? [];
  return [...new Set(files.map((f) => sceneNumberOf(String(f.fileName ?? ""))).filter((n): n is number => Boolean(n)))].sort((x, y) => x - y);
}

function scriptLengthRule(durationSec: number, voiceSpeed: number, voice: string): string {
  const words = targetVoiceWords(durationSec, voiceSpeed, voice);
  const rate = String(voiceWordsPerSec(voice)).replace(".", ",");
  return `ĐỘ DÀI KỊCH BẢN: viết theo cặp (độ dài × tốc độ đọc): ${durationSec} giây × ${rate} từ/giây × tốc độ ${voiceSpeed} ≈ ${words} từ lời đọc (sai lệch tối đa ±5%), để voice ra đúng độ dài video.`;
}

function thumbnailSize(aspect: string): string {
  return aspect === "16:9" ? "1280×720" : aspect === "1:1" ? "1080×1080" : "1080×1920";
}

function parseJson(text: string | null | undefined): Dict {
  try { const v = JSON.parse(text || "{}"); return v && typeof v === "object" ? v as Dict : {}; } catch { return {}; }
}

const PART_LABEL: Record<string, string> = {
  script: "Kịch bản", illustrations: "Tranh minh họa", voice: "Voice", video: "Video",
  frame: "Khung hình", clip: "Clip", thumbnail: "Thumbnail", title: "Tiêu đề", tags: "Hashtag + Mô tả", metadata: "Tiêu đề + Hashtag + Mô tả", subtitles: "Phụ đề dịch",
};

/** Khớp readCast / sceneText / sceneWords trong src/scene-drawing.ts. */
export const DRAWN_HERE_SCRIPT_RULE = `Máy của chủ tự vẽ tranh từ visualQuery, nên MỌI visualQuery viết đúng khuôn: "KHÓA NHÂN VẬT: <Tên> <số> tuổi, <mặt, tóc, dáng, quần áo>. <Tên> <số> tuổi, <...>." (giống hệt nhau ở mọi cảnh, đủ mọi nhân vật có tên của truyện, mỗi người một câu bắt đầu bằng tên), xuống dòng trống, rồi "MÔ TẢ CẢNH <số> — <cỡ cảnh, nơi chốn, ai ở đâu, đang làm gì, nét mặt>". Trong mô tả cảnh luôn gọi nhân vật bằng đúng tên đó, tối đa 3 người rõ mặt. Chữ hay số cần hiện trong tranh viết trong “ngoặc kép” ngay sau chữ "hiện" hoặc "ghi"; app tự in lên.`;

/** Phần nào của workConfig đang giao cho agent (khóa part thật). */
function assignedParts(cfg: Dict): string[] {
  const out: string[] = [];
  if (cfg.script === "Muse") out.push("script");
  if (cfg.illustrations === "Muse") out.push("illustrations");
  if (cfg.thumbnail === "Muse") out.push("thumbnail");
  if (cfg.metadata === "Muse") out.push("title", "tags");
  if (cfg.video === "Muse") out.push("video");
  return out;
}

function approvalParts(parts: Dict, assigned: string[]): string[] {
  const ac = (parts.approvalConfig && typeof parts.approvalConfig === "object" ? parts.approvalConfig : null) as Dict | null;
  if (!ac) return [];
  const keyOf: Record<string, string> = { script: "script", illustrations: "illustrations", voice: "voice", video: "video", thumbnail: "thumbnail", title: "metadata", tags: "metadata" };
  return assigned.filter((p) => ac[keyOf[p]] === true);
}

function partDeliverable(part: string, projectId: string, aspect: string, mode: string, acting = false): OrderDeliverable {
  const filesEp = `/api/bridge/projects/${projectId}/part-files`;
  switch (part) {
    case "script":
      return {
        part, required: true, method: "POST", endpoint: `/api/bridge/projects/${projectId}/script`,
        what: mode === "affiliate" ? "Kịch bản video sản phẩm chia cảnh" : "Bảng nhịp kịch bản Story: mỗi scene = một nhịp/một tranh",
        format: mode === "affiliate"
          ? "JSON. Cảnh đầu type \"hook\", cảnh cuối \"outro\", còn lại \"body\". voiceText = lời đọc nguyên văn; visualQuery = mô tả hình của cảnh, ghi rõ nơi chốn và chi tiết nhỏ phải thấy."
          : "JSON. Mỗi scene: voiceText = lời kể của nhịp; visualQuery = mô tả tranh (hành động/tư thế/biểu cảm, dùng prompt gốc nhân vật, ghi rõ nơi chốn và chi tiết nhỏ phải thấy); speaker = nhân vật nói (nếu có). Lời nói của nhân vật để riêng một cảnh, không trộn với lời dẫn.",
        body: `{ "requestId": "<id lệnh>", "title": "<tiêu đề>", "scenes": [ { "type": "hook|body|outro", "voiceText": "...", "visualQuery": "...", "speaker": "..." } ] }`,
      };
    case "illustrations":
      if (acting) return {
        part, required: true, method: "POST", endpoint: `${filesEp}?part=illustrations&fileName=<canh-001.png>&acting=<JSON mã hóa URL, chỉ ở cảnh cử động>`,
        what: "Tranh cho từng cảnh của kịch bản đã Xong; cảnh cử động gửi kèm acting",
        format: `Body là BYTES THÔ của ảnh PNG/JPG, kèm đúng Content-Type, tỉ lệ ${aspect}, cạnh ngắn từ 720. Mỗi cảnh một lần gọi, tên file mang số cảnh. App kiểm tra ngay: sai trả 422 kèm lỗi, sửa rồi nộp lại. Tối đa 64 MB/file.`,
        body: "<bytes file ảnh>",
      };
      return {
        part, required: true, method: "POST", endpoint: `${filesEp}?part=illustrations&fileName=<canh-001.png | canh-001.mp4>`,
        what: "Hình cho từng cảnh của kịch bản đã Xong: tranh, hoặc clip ở cảnh chuyển động",
        format: `Body là BYTES THÔ của ảnh PNG/JPG hoặc video MP4 (H.264), kèm đúng Content-Type, tỉ lệ ${aspect}, cạnh ngắn từ 720, clip dài ít nhất bằng lời đọc của cảnh. Mỗi cảnh một lần gọi, tên file mang số cảnh. App đo file ngay: sai trả 422 kèm lỗi, sửa rồi nộp lại. Tối đa 64 MB/file.`,
        body: "<bytes file ảnh hoặc MP4>",
      };
    case "thumbnail":
      return {
        part, required: true, method: "POST", endpoint: `${filesEp}?part=thumbnail&fileName=<thumbnail.jpg>`,
        what: "Ảnh thumbnail của video",
        format: `Body là BYTES THÔ của ảnh JPG/PNG đúng ${thumbnailSize(aspect)} (tỉ lệ ${aspect}).`,
        body: "<bytes file ảnh>",
      };
    case "title":
      return {
        part, required: true, method: "POST", endpoint: filesEp,
        what: "Tiêu đề cuối của video",
        format: "JSON, tiêu đề tiếng Việt, tối đa 100 ký tự, bám đúng nội dung thật.",
        body: `{ "part": "title", "finalTitle": "<tiêu đề>" }`,
      };
    case "tags":
      return {
        part, required: true, method: "POST", endpoint: filesEp,
        what: "Hashtag + mô tả video",
        format: "JSON. hashtags: 3–8 hashtag cách nhau dấu cách; description: mô tả ngắn đúng nội dung.",
        body: `{ "part": "tags", "hashtags": "#a #b #c", "description": "<mô tả>" }`,
      };
    case "video":
      return {
        part, required: true, method: "POST", endpoint: `${filesEp}?part=video&fileName=<video.mp4>`,
        what: mode === "affiliate" ? "Video (kèm nhạc nền + âm thanh phụ khớp cảnh)" : "Video ghép tranh theo nhịp",
        format: `Body là BYTES THÔ của file MP4 (H.264), tỉ lệ ${aspect}. Tối đa 64 MB/file — lớn hơn thì chia phần.`,
        body: "<bytes file mp4>",
      };
    default:
      return { part, required: true, method: "POST", endpoint: filesEp, what: PART_LABEL[part] || part, format: "JSON { part, text }", body: `{ "part": "${part}", "text": "..." }` };
  }
}

function renderInstruction(o: Omit<AgentOrder, "instruction">): string {
  const lines: string[] = [];
  lines.push(`[${o.form}] LỆNH ${o.kind.toUpperCase()} — ${o.task.title}`);
  if (o.task.projectId) lines.push(`Dự án: ${o.task.projectTitle || "(không tên)"} (id ${o.task.projectId})`);
  lines.push("", "1) VIỆC — CHỈ làm:");
  o.task.doOnly.forEach((x) => lines.push(`  - ${x}`));
  if (o.task.doNot.length) { lines.push("  KHÔNG làm:"); o.task.doNot.forEach((x) => lines.push(`  - ${x}`)); }
  lines.push("", "2) QUY TẮC BẮT BUỘC:");
  o.rules.forEach((r) => lines.push(`  [${r.source}] ${r.text}`));
  lines.push("", "3) ĐẦU VÀO:");
  for (const [k, v] of Object.entries(o.inputs)) {
    if (v === undefined || v === null || v === "") continue;
    lines.push(`  - ${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`);
  }
  lines.push("", "4) CẦN NỘP:");
  o.deliverables.forEach((d) => lines.push(`  - ${PART_LABEL[d.part] || d.part}: ${d.what}. ${d.format}\n    → ${d.method} ${d.endpoint}\n    body: ${d.body}`));
  lines.push("", "5) SAU KHI NỘP:");
  if (o.after.needsApproval.length) lines.push(`  - Phần cần chủ duyệt: ${o.after.needsApproval.map((p) => PART_LABEL[p] || p).join(", ")} → nộp xong app để "Chờ duyệt". KHÔNG làm tiếp phần phụ thuộc cho tới khi có lệnh part_approved.`);
  o.after.notes.forEach((x) => lines.push(`  - ${x}`));
  lines.push(`  - Đóng lệnh: ${o.after.close}`);
  if (o.after.nextOrders.length) lines.push(`  - Lệnh có thể tới sau: ${o.after.nextOrders.join("; ")}`);
  return lines.join("\n");
}

function finish(o: Omit<AgentOrder, "instruction">): AgentOrder {
  return { ...o, instruction: renderInstruction(o) };
}

const CLOSE_GENERIC = "POST /api/bridge/requests/<id lệnh>/complete { \"status\": \"done\" | \"failed\", \"resultNote\": \"...\" } — app trả 409 nếu chưa nộp đủ, đọc lỗi rồi nộp bổ sung.";
const NEXT_AFTER_REVIEW = ["part_approved (chủ duyệt → hoàn thiện phần đó rồi báo done)", "part_revise (chủ từ chối kèm lý do → chỉ sửa đúng lý do, nộp lại)", "part_cancelled (chủ hủy → dừng ngay)"];

/** Đóng gói payload thành form cố định. Trả payload mới (field cũ giữ nguyên + order). */
export function buildAgentOrder(ownerEmail: string, kind: string, payloadIn: unknown): Dict {
  const payload: Dict = { ...((payloadIn && typeof payloadIn === "object" ? payloadIn : {}) as Dict) };
  delete payload.order;
  const projectId = typeof payload.projectId === "string" ? payload.projectId : "";
  const project = projectId ? getProject(projectId) : undefined;
  const parts = parseJson(project?.parts_json);
  const mode = String(payload.mode || project?.mode || "content") === "affiliate" ? "affiliate" : "content";
  const aspect = String(payload.aspectRatio || project?.aspect_ratio || (mode === "affiliate" ? "9:16" : "16:9"));
  const durationSec = Number(payload.targetDurationSec || payload.durationSec || project?.target_duration_sec) || (mode === "affiliate" ? 30 : 300);
  const voiceSpeed = Number(payload.voiceSpeed || project?.voice_speed) || 1;
  // Agent projects are voiced by the exe with the minan clone unless the
  // project picked another voice.
  const voice = project?.voice_id || "vieneu-minan-admin";
  // Older clients still send a count made with the former formula.
  if (payload.targetWords != null) payload.targetWords = targetVoiceWords(durationSec, voiceSpeed, voice);
  const settings = (() => { try { return getUserSettings(ownerEmail); } catch { return null; } })();
  const productRules = settings?.product_rules?.trim() || DEFAULT_PRODUCT_RULES;
  const productId = (typeof payload.productId === "string" && payload.productId) || project?.product_id || "";
  const product = productId ? getProduct(ownerEmail, productId) : undefined;
  const projectTitle = String(payload.title || payload.projectTitle || project?.title || project?.topic || "");
  const general = GENERAL_RULES.map((text) => ({ source: "Luật chung", text }));
  // Báo hủy, dịch phụ đề, tìm sản phẩm… không làm hình thì không cần.
  if (/^(aff_script|story_production|clip_frames|clip_videos|clip_revise|part_approved|part_revise)$/.test(kind)) general.push(...LOCKED_SCENE_RULES.map((text) => ({ source: "Quy tắc khóa, mọi dự án", text })));
  const brief = parts.brief as { want?: string; avoid?: string } | undefined;
  if (/^(story_production|part_revise|clip_frames|clip_videos|clip_revise)$/.test(kind)) {
    if (brief?.want) general.push({ source: "Yêu cầu của chủ", text: `Chủ muốn: ${brief.want}` });
    if (brief?.avoid) general.push({ source: "Yêu cầu của chủ", text: `Chủ dặn tránh: ${brief.avoid}` });
  }
  if (projectId) general.push({ source: "Chat", text: `Cần hỏi hoặc báo chủ về dự án này: POST /api/bridge/reply { "projectId": "${projectId}", "content": "..." }. App tự mở đoạn chat riêng mang tên dự án. Gửi file vào đó: POST /api/bridge/chat-file?projectId=${projectId}&fileName=<tên>. Không bàn dự án này ở đoạn chat khác.` });
  const productRuleList = productRules.split("\n").map((t) => t.trim()).filter(Boolean).map((text) => ({ source: "Bộ quy tắc video sản phẩm (Cài đặt)", text }));
  const storyRules = settings?.story_rules?.trim() || DEFAULT_STORY_RULES;
  // Tranh cử động có quy tắc riêng, dòng CHUYỂN ĐỘNG (clip MP4) không gửi nữa.
  const acting = mode === "content" && cleanMotionMode(parts.motionMode) === "acting";
  const storyRuleList = storyRules.split("\n").map((t) => t.trim()).filter((t) => t && !(acting && /^\W*(?:\d+\.\s*)?CHUYỂN ĐỘNG\s*:/i.test(t)) && !(cleanMotionClips(parts.motionClips) !== null && /SỐ CẢNH CHUYỂN ĐỘNG/i.test(t))).map((text) => ({ source: "Bộ quy tắc Story (Cài đặt)", text }));
  // Lệnh cũ còn mang chu kỳ chuyển cảnh cố định; giờ theo bộ quy tắc ở trên.
  if (mode === "content") delete payload.transitionRule;
  const storyScenes = mode === "content" && projectId ? listScenes(projectId) : [];
  const storySec = storyLengthSec(durationSec, storyScenes);
  const motionTarget = mode === "content" ? storyClipTarget(parts.motionClips, storyRules, storySec, storyScenes.length) : 0;
  const visualRule = { source: "Hình theo cảnh", text: acting ? `Mỗi cảnh kịch bản nộp ĐÚNG MỘT tranh mang số cảnh. ${actingRuleText(clipRuleText(motionTarget, storyScenes.length, true))}Nộp lại cùng số cảnh là thay bản cũ, nhớ gửi lại acting. Ảnh mẫu dàn nhân vật đặt tên dan-nhan-vat.png. Truyện không đủ cảnh hợp để cử động: nộp đủ tranh rồi báo POST /api/bridge/projects/${projectId}/part-status { "part": "illustrations", "status": "done", "clipLimit": true, "note": "cảnh ... không hợp cử động vì ..." }.` : `Mỗi cảnh kịch bản nộp ĐÚNG MỘT file mang số cảnh: canh-001.png (tranh) hoặc canh-001.mp4 (clip chuyển động). ${clipRuleText(motionTarget, storyScenes.length)}Nộp lại cùng số cảnh là thay bản cũ. Ảnh mẫu dàn nhân vật đặt tên dan-nhan-vat.png. HẾT LƯỢT tạo video giữa chừng: nộp tranh PNG cho các cảnh clip còn thiếu, rồi báo POST /api/bridge/projects/${projectId}/part-status { "part": "illustrations", "status": "done", "clipLimit": true, "note": "hết lượt video, còn thiếu clip cảnh ..." }. Chỉ báo vậy khi thật sự hết lượt.` };
  const styleRules = [imageStyleRule(mode === "content" ? parts.imageStyle : null)].filter((r) => r !== null);
  const productInputs: Dict = product ? {
    productName: product.product_name, keyPoints: product.key_points, originalUrl: product.original_url,
    imageUrl: product.image_url, priceReference: product.price_reference,
  } : { productName: payload.productName, keyPoints: payload.keyPoints, originalUrl: payload.originalUrl };

  const photoOrder = mode === "affiliate" && projectId ? productPhotoOrder(projectId, parts, product) : null;
  const photoRules = photoOrder?.rules ?? [];
  if (photoOrder) productInputs.productPhotos = photoOrder.photos;

  switch (kind) {
    case "channel_reload":
      return { ...payload, order: finish({
        form: ORDER_FORM, kind,
        task: { title: "Cập nhật số liệu kênh", projectId: null, projectTitle: "", doOnly: [`Lấy số liệu hiện tại của kênh ${payload.platform || "tiktok"} của chủ qua Chrome của chủ`], doNot: ["Không đăng/sửa/xóa gì trên kênh"] },
        rules: [...general, { source: "Kênh", text: "Lấy số đúng như đang hiển thị trên trang kênh tại thời điểm lấy, không làm tròn, không ước lượng." }],
        inputs: { platform: payload.platform || "tiktok", source: payload.source || "owner", slot: payload.slot, date: payload.date },
        deliverables: [{ part: "channel", required: true, method: "POST", endpoint: "/api/bridge/channel-snapshots", what: "Ảnh chụp số liệu kênh", format: "JSON, số nguyên.", body: `{ "requestId": "<id lệnh>", "platform": "${payload.platform || "tiktok"}", "channelName": "...", "followers": 0, "videoCount": 0, "totalLikes": 0, "totalViews": 0, "source": "Chrome" }` }],
        after: { needsApproval: [], close: "Tự đóng khi nộp snapshot kèm requestId (không cần gọi /complete).", closesItself: true, nextOrders: [], notes: [] },
      }) };
    case "product_search":
      return { ...payload, order: finish({
        form: ORDER_FORM, kind,
        task: { title: "Tìm sản phẩm affiliate", projectId: null, projectTitle: "", doOnly: ["Tìm sản phẩm khớp tiêu chí đầu vào, nộp từng sản phẩm vào khu Chờ duyệt"], doNot: ["Không tự duyệt vào kho chính (chủ duyệt)", "Không nộp sản phẩm thiếu tên/giá/ảnh/link gốc"] },
        rules: [...general,
          { source: "Tìm sản phẩm", text: "Mỗi sản phẩm phải có: itemId, productName, priceReference, imageUrl, originalUrl (link gốc thật). Thiếu một trong các trường này thì không nộp sản phẩm đó." },
          { source: "Tìm sản phẩm", text: "Số liệu bán (soldCount, creatorCount) chỉ ghi khi thấy thật, kèm soldSource/evidenceLabel nói rõ lấy ở đâu; không thấy thì để trống, không ước lượng." },
          { source: "Tìm sản phẩm", text: "niche/category ghi đúng ngách đầu vào; claudePropose = true thì tự đề xuất ngách và ghi vào niche." }],
        inputs: { mode: payload.mode, niche: payload.niche, claudePropose: payload.claudePropose, category: payload.category, gender: payload.gender, age: payload.age, context: payload.context, note: payload.note },
        deliverables: [{ part: "product", required: true, method: "POST", endpoint: "/api/bridge/products", what: "Một sản phẩm (gọi một lần cho mỗi sản phẩm)", format: "JSON.", body: `{ "requestId": "<id lệnh>", "itemId": "...", "productName": "...", "shopName": "...", "originalUrl": "...", "affiliateUrl": "...", "priceReference": "...", "imageUrl": "...", "category": "...", "niche": "...", "keyPoints": "...", "commissionType": "...", "soldCount": "...", "soldSource": "...", "creatorCount": 0, "evidenceLabel": "..." }` }],
        after: { needsApproval: [], close: CLOSE_GENERIC, closesItself: false, nextOrders: [], notes: ["Sản phẩm vào khu Chờ duyệt — chủ duyệt vào kho chính."] },
      }) };
    case "story_key":
      return { ...payload, order: finish({
        form: ORDER_FORM, kind,
        task: { title: "Tìm đề tài + viết kịch bản Story", projectId: null, projectTitle: "", doOnly: ["Chọn một đề tài khớp đầu vào và viết kịch bản kể chuyện hoàn chỉnh"], doNot: ["Không tạo dự án, không vẽ tranh (việc đó có lệnh riêng)"] },
        rules: [...general, ...storyRuleList.filter((r) => /^\W*(?:\d+\.\s*)?(?:ĐỊNH DẠNG|NHỊP|KHÔNG LẶP)/.test(r.text)),
          { source: "Story", text: "Kịch bản viết để đọc bằng giọng minan: câu ngắn, tự nhiên, không chữ chú thích trong lời kể." }],
        inputs: { genre: payload.genre, style: payload.style, length: payload.length, note: payload.note },
        deliverables: [{ part: "script", required: true, method: "POST", endpoint: "/api/bridge/story-rows", what: "Một dòng đề tài + kịch bản vào tab KichBanYTB", format: "JSON.", body: `{ "requestId": "<id lệnh>", "topic": "<đề tài>", "script": "<toàn văn kịch bản>", "style": "${payload.style || ""}", "length": "${payload.length || ""}" }` }],
        after: { needsApproval: [], close: "Tự đóng khi nộp kèm requestId.", closesItself: true, nextOrders: [], notes: ["App tự tạo dự án Story từ dòng Sheet đã có kịch bản."] },
      }) };
    case "aff_script": {
      return { ...payload, order: finish({
        form: ORDER_FORM, kind,
        task: { title: "Viết kịch bản video sản phẩm AFF", projectId: projectId || null, projectTitle, doOnly: ["Kịch bản chia cảnh cho dự án này"], doNot: ["Không làm thumbnail/tiêu đề/video (có lệnh riêng)"] },
        rules: [...general, ...productRuleList, ...photoRules, { source: "Độ dài", text: scriptLengthRule(durationSec, voiceSpeed, voice) }],
        inputs: { ...productInputs, platform: payload.platform, aspectRatio: aspect, durationSec, voiceSpeed, targetWords: targetVoiceWords(durationSec, voiceSpeed, voice), prompt: payload.prompt },
        deliverables: [partDeliverable("script", projectId, aspect, "affiliate")],
        after: { needsApproval: approvalParts(parts, ["script"]), close: CLOSE_GENERIC, closesItself: false, nextOrders: approvalParts(parts, ["script"]).length ? NEXT_AFTER_REVIEW : [], notes: [] },
      }) };
    }
    case "story_production": {
      const cfg = (payload.parts && typeof payload.parts === "object" ? payload.parts : parts.workConfig || {}) as Dict;
      const assigned = assignedParts(cfg);
      const notAssigned = ["script", "illustrations", "thumbnail", "title", "tags", "video", "voice"].filter((p) => !assigned.includes(p));
      const assembleOnly = payload.assembleOnly === true;
      const rules = [...general];
      if (mode === "affiliate") {
        rules.push(...productRuleList, ...photoRules);
        if (assigned.includes("script")) rules.push({ source: "Độ dài", text: scriptLengthRule(durationSec, voiceSpeed, voice) });
        rules.push({ source: "Nhân vật AFF", text: `Nhân vật: ${payload.character || "Ômaichi"}. Trang phục: ${String(payload.outfit || "").trim() ? `đúng ghi chú "${payload.outfit}"` : "tự chọn hợp sản phẩm/bối cảnh"}.` });
        if (assigned.includes("video")) rules.push({ source: "Video AFF", text: "Video gồm nhạc nền + âm thanh phụ (SFX/tiếng môi trường) khớp cảnh. Voice do exe tạo (giọng minan) rồi ghép — không tự tạo giọng khác." });
      } else {
        rules.push(...storyRuleList);
        if (assigned.some((p) => p === "illustrations" || p === "thumbnail")) rules.push(...styleRules);
        if (assigned.includes("illustrations")) rules.push({ source: "Quy tắc khóa, Story", text: STORY_MOTION_RULE }, visualRule);
        if (assigned.includes("script")) rules.push({ source: "Độ dài", text: scriptLengthRule(durationSec, voiceSpeed, voice) });        // Máy của chủ tự vẽ tranh thì đọc người và cảnh từ chính visualQuery.
        if (assigned.includes("script") && cfg.illustrations === "exe") rules.push({ source: "Tranh do máy của chủ vẽ", text: DRAWN_HERE_SCRIPT_RULE });
      }
      rules.push({ source: "Thứ tự phần việc", text: "Kịch bản trước. Tranh/thumbnail/tiêu đề/video dựa trên kịch bản đã Xong (nếu kịch bản cần duyệt: chờ lệnh part_approved rồi mới làm các phần dựa trên nó). Tranh, thumbnail, tiêu đề không chờ nhau." });
      const drawn = payload.resume === true && mode === "content" && assigned.includes("illustrations") ? deliveredScenes(parts) : [];
      const from = typeof payload.handover === "string" ? payload.handover : "", anew = payload.redraw === true && assigned.includes("illustrations");
      if (payload.resume === true) rules.unshift({ source: from ? "Nhận việc dở" : "Làm tiếp", text: `${from ? `${from} đang làm dở việc này, chủ giao lại cho bạn làm nốt.` : "Chủ cho làm tiếp việc này."} ${anew ? "Tranh cảnh: vẽ MỚI tất cả các cảnh, nộp cùng số cảnh là thay bản cũ." : "Giữ nguyên mọi thứ đã nộp, chỉ làm phần còn thiếu."}${from && !anew && drawn.length ? " Xem các tranh đã có (inputs.projectFiles, gồm dan-nhan-vat.png nếu có) và vẽ đúng mặt, tóc, quần áo, nét vẽ đó." : ""}${drawn.length && !anew ? ` Cảnh đã có hình: ${drawn.join(", ")}. Không vẽ lại các cảnh này.` : ""}` });
      if (assembleOnly) rules.push({ source: "Ghép", text: String(payload.videoNote || "Ghép voice exe đã tạo vào video, giao video final vào hàng Video.") });
      const needs = approvalParts(parts, assigned);
      return { ...payload, order: finish({
        form: ORDER_FORM, kind,
        task: {
          title: assembleOnly ? "Làm video với voice đã có" : `Sản xuất dự án ${mode === "affiliate" ? "AFF" : "Story"}`,
          projectId: projectId || null, projectTitle,
          doOnly: assigned.map((p) => PART_LABEL[p] || p),
          doNot: notAssigned.map((p) => `${PART_LABEL[p] || p}${p === "voice" ? " (exe làm bằng giọng minan)" : p === "illustrations" && cfg.illustrations === "exe" ? " (máy của chủ tự vẽ)" : ""}`),
        },
        rules,
        inputs: {
          ...(mode === "affiliate" ? productInputs : {}),
          aspectRatio: aspect, thumbnailSize: thumbnailSize(aspect), targetDurationSec: durationSec, voiceSpeed,
          ...(assigned.includes("script") ? { targetWords: targetVoiceWords(durationSec, voiceSpeed, voice) } : {}),
          ...(mode === "content" ? {
            estimatedPanels: storyScenes.length || Math.round(durationSec / 5.5),
            ...(assigned.includes("illustrations") ? { motionScenes: motionTarget, scenes: sceneInputs(storyScenes) } : {}),
          } : {}),
          style: payload.style || parts.style, prompt: payload.prompt || project?.topic,
          ...(assembleOnly ? { voiceAssetId: payload.voiceAssetId, voiceJobId: payload.voiceJobId, waitForRequestId: payload.waitForRequestId } : {}),
          projectFiles: projectId ? `GET /api/bridge/projects/${projectId}/assets → tải: GET /api/bridge/projects/${projectId}/assets/<assetId|latest-audio|latest-video>/download` : undefined,
        },
        deliverables: assigned.map((p) => partDeliverable(p, projectId, aspect, mode, acting)),
        after: {
          needsApproval: needs,
          close: CLOSE_GENERIC + " Chỉ đóng khi MỌI phần trong doOnly đã có nội dung/file.",
          closesItself: false,
          nextOrders: needs.length ? NEXT_AFTER_REVIEW : ["part_revise / part_cancelled nếu chủ từ chối hoặc hủy một phần"],
          notes: ["Phần không cần duyệt: nộp xong là Xong."],
        },
      }) };
    }
    case "clip_frames":
    case "clip_videos":
    case "clip_revise": {
      const slot = payload.slot === "frame" ? "frame" : "clip";
      const targets = (Array.isArray(payload.targets) ? payload.targets : []) as number[];
      const name = slot === "frame" ? "khung hình mở đầu" : "clip";
      const lock = (payload.lock && typeof payload.lock === "object" ? payload.lock : {}) as Dict;
      const clips = (Array.isArray(payload.clips) ? payload.clips : []) as Dict[];
      const which = targets.join(", ");
      const rules = [...general, ...productRuleList, ...photoRules,
        { source: "Bộ khóa hình", text: `Dùng CHUNG cho mọi ${name}, không đổi: nhân vật ${lock.character}; trang phục: ${lock.outfit}; bối cảnh + ánh sáng: ${lock.setting}; sản phẩm ${lock.productName} đúng hình dáng, màu, logo như ${photoOrder ? "ảnh chuẩn trong inputs.productPhotos" : "ảnh thật của sản phẩm"}.` },
        ...(slot === "frame" ? [
          { source: "Khung hình", text: "Làm khung 1 trước rồi dùng chính khung 1 làm ảnh mẫu nhân vật + bối cảnh cho các khung sau (sản phẩm vẫn theo ảnh chuẩn). Mỗi khung là cảnh MỞ ĐẦU của clip cùng số, đúng lời đọc và mô tả hình của clip đó. Không chữ trong ảnh, trừ nhãn sản phẩm và chi tiết nhỏ ở quy tắc khóa số 2." },
          { source: "Khung hình", text: "continuesPrevious = true: khung này là điểm KẾT của clip trước (cùng góc máy, hành động đi tiếp). false: đổi góc máy hoặc cảnh, vẫn giữ nguyên bộ khóa hình." },
        ] : [
          { source: "Clip", text: "Tạo mỗi clip TỪ khung hình đã duyệt cùng số (image-to-video, frameAssetId). Không tạo clip chỉ từ chữ. Công cụ không nhận ảnh mở đầu thì đóng lệnh status failed và ghi rõ." },
          { source: "Clip", text: "Nếu clip sau có continuesPrevious = true: khung cuối của clip này phải khớp khung hình đã duyệt của clip sau." },
          { source: "Clip", text: "Mỗi clip dài ít nhất durationSec, không dài quá mức cần (app tự căn khớp giọng đọc). Chỉ âm thanh môi trường: KHÔNG giọng nói, KHÔNG nhạc, KHÔNG phụ đề." },
        ])];
      if (kind === "clip_revise") rules.unshift({ source: "Lệnh sửa", text: `CHỈ làm lại ${name} số ${which} theo đúng lý do của chủ: "${payload.reason}". Bản cũ là previousAssetId: giữ nguyên mọi thứ khác. Không đụng các ${name} khác.` });
      return { ...payload, order: finish({
        form: ORDER_FORM, kind,
        task: {
          title: kind === "clip_revise" ? `Sửa ${name} số ${which}` : `Làm ${targets.length} ${name}`,
          projectId: projectId || null, projectTitle,
          doOnly: [`${slot === "frame" ? "Khung hình mở đầu" : "Clip"} số ${which}`],
          doNot: [slot === "frame" ? "Không làm clip (có lệnh riêng sau khi chủ duyệt khung hình)" : "Không ghép video tổng, không thêm giọng đọc (app tự ghép)", `Không nộp lại ${name} đã duyệt`],
        },
        rules,
        inputs: {
          ...(kind === "clip_revise" ? { reason: payload.reason } : {}),
          aspectRatio: aspect, size: aspect === "16:9" ? "1920×1080" : aspect === "1:1" ? "1080×1080" : "1080×1920",
          ...(photoOrder ? { productPhotos: photoOrder.photos } : {}),
          lock, totalSec: payload.totalSec, clips,
          files: `Tải file theo id: GET /api/bridge/projects/${projectId}/assets/<assetId>/download → { url }`,
        },
        deliverables: targets.map((n) => ({
          part: slot, required: true, method: "POST" as const,
          endpoint: `/api/bridge/projects/${projectId}/clips/${n}/${slot}?fileName=${slot === "frame" ? `khung-${n}.png` : `clip-${n}.mp4`}`,
          what: slot === "frame" ? `Khung hình mở đầu clip ${n}` : `Clip ${n}, dài ít nhất ${clips.find((c) => c.n === n)?.durationSec ?? "?"} giây`,
          format: `Body là BYTES THÔ ${slot === "frame" ? "ảnh PNG/JPG" : "MP4 (H.264)"}, kèm đúng Content-Type, tỉ lệ ${aspect}, cạnh ngắn từ 720. App đo file ngay: sai trả 422 kèm lỗi, sửa rồi nộp lại.`,
          body: "<bytes file>",
        })),
        after: {
          needsApproval: [slot], close: "Lệnh tự đóng khi app nhận đủ file đạt yêu cầu.", closesItself: true,
          nextOrders: slot === "frame" ? ["clip_videos (chủ duyệt hết khung hình)", "clip_revise (chủ từ chối một khung)"] : ["clip_revise (chủ từ chối một clip)"],
          notes: ["Chủ duyệt từng cái. Cái đã duyệt bị khóa, nộp đè trả 409."],
        },
      }) };
    }
    case "part_approved":
    case "part_revise":
    case "part_cancelled": {
      const part = String(payload.part || "");
      const gone = payload.projectDeleted === true;
      const others = Array.isArray(payload.others) ? payload.others.map((p) => PART_LABEL[String(p)] || String(p)).join(", ") : "";
      const hold = Array.isArray(payload.paused) ? payload.paused.map((p) => PART_LABEL[String(p)] || String(p)).join(", ") : "";
      const label = gone ? "cả dự án (chủ đã xóa)" : hold || PART_LABEL[part] || part;
      const rules = [...general, ...(mode === "affiliate" ? [...productRuleList, ...photoRules] : storyRuleList)];
      const photoInputs = photoOrder && kind !== "part_cancelled" ? { productPhotos: photoOrder.photos } : {};
      if (part === "illustrations" || part === "thumbnail") rules.push(...styleRules);
      if (mode === "content" && part === "illustrations") rules.push({ source: "Quy tắc khóa, Story", text: STORY_MOTION_RULE }, visualRule);
      if (others) rules.unshift({ source: "Phần khác vẫn làm", text: `CHỈ dừng ${hold}. Vẫn làm tiếp bình thường: ${others}, theo lệnh đã nhận trước đó.` });
      const redo = payload.redo === true;
      if (redo) rules.unshift({ source: "Làm lại", text: "Chủ muốn một bản MỚI của phần này: làm từ đầu theo kịch bản và quy tắc, khác rõ với bản cũ (inputs.previousText / previousFiles). Không đụng phần khác của dự án." });
      if (redo && part === "script") rules.push({ source: "Độ dài", text: scriptLengthRule(durationSec, voiceSpeed, voice) });
      const redoInputs: Dict = redo ? {
        ...(mode === "affiliate" ? productInputs : {}), targetDurationSec: durationSec, style: payload.style || parts.style, prompt: project?.topic,
        ...(part === "thumbnail" ? { thumbnailSize: thumbnailSize(aspect), currentTitle: parts.finalTitle } : {}),
        ...(part === "script" ? { targetWords: targetVoiceWords(durationSec, voiceSpeed, voice) } : { scenes: sceneInputs(listScenes(projectId)) }),
      } : {};
      if (kind === "part_revise" && !redo) rules.unshift({ source: "Lệnh sửa", text: `CHỈ sửa đúng lý do của chủ: "${payload.reason}". Giữ nguyên mọi phần khác của bản cũ (inputs.previousText / previousFiles).` });
      const deliverables = kind === "part_cancelled" ? [] : [partDeliverable(part, projectId, aspect, mode, acting)];
      return { ...payload, order: finish({
        form: ORDER_FORM, kind,
        task: {
          title: kind === "part_approved" ? `Chủ đã DUYỆT ${label} — hoàn thiện phần này` : redo ? `Làm lại ${label}` : kind === "part_revise" ? `Chủ TỪ CHỐI ${label} — sửa theo lý do` : hold ? `Chủ TẠM DỪNG ${label} — dừng ngay, giữ lại những gì đã làm` : `Chủ HỦY ${label} — dừng ngay`,
          projectId: projectId || null, projectTitle,
          doOnly: kind === "part_cancelled" ? [gone ? `Dừng mọi việc của dự án "${payload.projectTitle}"` : `Dừng mọi việc của phần ${label}`] : [label],
          doNot: kind === "part_cancelled" ? [...(others ? [`Không dừng các phần khác: ${others} vẫn làm tiếp`] : []), hold ? "Không nộp gì thêm cho tới khi có lệnh làm tiếp (app trả 409)" : "Không nộp gì thêm cho phần này (app trả 409)"] : ["Không làm phần khác trong lệnh này"],
        },
        rules,
        inputs: kind === "part_revise"
          ? { ...redoInputs, reason: payload.reason, round: payload.round, previousText: payload.previousText, previousFiles: payload.previousFiles, aspectRatio: aspect, ...photoInputs }
          : { aspectRatio: aspect, ...photoInputs },
        deliverables,
        after: {
          needsApproval: kind === "part_revise" ? [part] : [],
          close: kind === "part_revise" ? `${CLOSE_GENERIC} (409 nếu chưa nộp lại bản sửa)` : CLOSE_GENERIC,
          closesItself: false,
          nextOrders: kind === "part_revise" ? NEXT_AFTER_REVIEW : [],
          notes: kind === "part_approved" ? [`Hoàn thiện xong báo POST /api/bridge/projects/${projectId}/part-status { "part": "${part}", "status": "done" } (lần này thành Xong).`] : [],
        },
      }) };
    }
    case "subtitle_translate": {
      const langs = (Array.isArray(payload.langs) ? payload.langs : []) as string[];
      const lines = (Array.isArray(payload.lines) ? payload.lines : []) as string[];
      const voice = payload.purpose === "voice", topic = voice ? "Dịch lời đọc" : "Dịch phụ đề";
      const names = langs.map((l) => `${SUBTITLE_LANGS[l]?.vi ?? l} (${l})`).join(", ");
      return { ...payload, order: finish({
        form: ORDER_FORM, kind,
        task: { title: `${topic} sang ${langs.length} thứ tiếng`, projectId: projectId || null, projectTitle, doOnly: [voice ? `Dịch lời đọc của ${lines.length} cảnh sang: ${names}` : `Dịch ${lines.length} câu phụ đề sang: ${names}`], doNot: ["Không sửa kịch bản, voice, hình hay video", "Không gộp, bỏ hoặc thêm câu"] },
        rules: [...GENERAL_RULES.filter((t) => !t.includes("part-status")).map((text) => ({ source: "Luật chung", text })),
          ...(voice ? [
            { source: topic, text: "Đọc hết inputs.lines trước khi dịch: đây là một câu chuyện liền mạch, mỗi dòng là lời đọc của một cảnh. Bản dịch sẽ được máy ĐỌC THÀNH TIẾNG, nên viết như người bản xứ kể chuyện, dễ nghe, không dịch từng chữ." },
            { source: topic, text: "Mỗi dòng i cho ra ĐÚNG một dòng dịch cùng số i, đủ ý của cảnh đó, dài gần bằng bản gốc. Không thêm ngoặc, ký hiệu hay chú thích vì máy sẽ đọc cả." },
          ] : [
            { source: topic, text: "Đọc hết inputs.lines trước khi dịch: đây là lời kể liền mạch, một câu nói có thể nằm trên nhiều dòng. Dịch sát nghĩa, tự nhiên như người bản xứ kể chuyện, không dịch từng chữ." },
            { source: topic, text: "Mỗi dòng i cho ra ĐÚNG một dòng dịch cùng số i, mang phần nghĩa của dòng đó. Ngắn gọn để kịp đọc (khoảng 42 ký tự với chữ Latin, 20 ký tự với Trung/Nhật/Hàn)." },
          ]),
          { source: "Dịch phụ đề", text: "Tên người, tên riêng dùng thống nhất trong cả bài. Xưng hô hợp quan hệ nhân vật. Không thêm chú thích, không để sót tiếng Việt." },
          { source: "Dịch phụ đề", text: "Tự dịch bằng khả năng ngôn ngữ của bạn, không gọi dịch vụ trả phí." },
          { source: "Dịch phụ đề", text: "Không làm được thì đóng lệnh status \"failed\" kèm resultNote ghi rõ lý do." }],
        inputs: { langs, lines: lines.map((text, i) => ({ i: i + 1, text })) },
        deliverables: langs.map((lang) => ({
          part: "subtitles", required: true, method: "POST" as const, endpoint: `/api/bridge/projects/${projectId}/subtitles`,
          what: `Bản dịch ${SUBTITLE_LANGS[lang]?.vi ?? lang}`,
          format: `JSON, đủ ${lines.length} dòng. Có thể gửi làm nhiều lần, app trả về số dòng còn thiếu.`,
          body: `{ "requestId": "<id lệnh>", "lang": "${lang}", "lines": [ { "i": 1, "text": "..." } ] }`,
        })),
        after: { needsApproval: [], close: "Lệnh tự đóng khi app nhận đủ mọi dòng của mọi thứ tiếng.", closesItself: true, nextOrders: ["subtitle_translate (chỉ những câu chủ vừa sửa)"], notes: [] },
      }) };
    }
    default:
      return payload;
  }
}
