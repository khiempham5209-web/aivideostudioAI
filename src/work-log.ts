/** Nhật ký của dự án (parts_json.log): mấy giờ, ai làm gì, mất bao lâu.
 *  Ghi ở một chỗ duy nhất, lúc parts_json được lưu, bằng cách so trạng thái
 *  trước và sau. Thời gian tạm dừng, chờ duyệt, chờ nhận việc không tính. */
export interface WorkLogRow {
  at: string;
  ev: "start" | "pick" | "deliver" | "submit" | "done" | "approve" | "reject" | "redo" | "error" | "cancel" | "pause" | "resume" | "handover" | "reset" | "posted";
  part?: string;
  /** "exe", "Muse", "agent:<id>"; việc của chủ thì là "owner". */
  who?: string;
  /** Agent mà việc của chủ nhắm tới. */
  for?: string;
  sec?: number;
  n?: number;
  have?: number;
  from?: string;
  note?: string;
  /** AFF làm từng clip: khung hình hay clip, và số mấy. */
  slot?: "frame" | "clip";
  clip?: number;
  /** Tranh cảnh máy này vẽ: việc của dàn nhân vật, chưa phải từng cảnh. */
  cast?: true;
}
type Dict = Record<string, unknown>;
const KEYS = ["script", "illustrations", "voice", "video", "thumbnail", "title", "tags"];
const KEEP = 150;
const isAgent = (v: unknown): v is string => v === "Muse" || /^agent:/.test(String(v ?? ""));
const obj = (v: unknown) => (v && typeof v === "object" ? v : {}) as Dict;
const landed = (s: unknown) => s === "done" || s === "review";
const count = (rec: Dict) => (Array.isArray(rec.files) ? rec.files.length : 0);

function workerOf(parts: Dict, key: string, rec: Dict): string {
  const set = obj(parts.workConfig)[key === "title" || key === "tags" ? "metadata" : key];
  if (key === "voice" || key === "video") return isAgent(set) ? (isAgent(rec.provider) ? rec.provider : set) : "exe";
  if (key === "illustrations" && (rec.provider === "exe" || (set === "exe" && !isAgent(rec.provider)))) return "exe";
  return isAgent(rec.provider) ? rec.provider : isAgent(set) ? set : "Muse";
}
/** Người này đang tính giờ từ lúc nào; chưa từng thấy bắt đầu thì không đoán. */
export function workSince(log: WorkLogRow[], part: string, who: string): string | null {
  if (!log.some((r) => r.part === part && ["start", "resume", "handover", "redo", "reject", "approve"].includes(r.ev))) return null;
  return log.filter((r) => r.who === who || r.for === who).reduce((max, r) => (r.at > max ? r.at : max), "") || null;
}

interface PlanItem { n: number; frame: Dict; clip: Dict }
const planOf = (parts: Dict) => { const p = obj(parts.clipPlan); return obj(parts.clipMode).enabled === true && Array.isArray(p.items) ? p as Dict & { items: PlanItem[] } : null; };
/** Dự án chia clip: mỗi khung hình, mỗi clip nộp / duyệt / từ chối là một dòng. */
function clipRows(before: Dict, after: Dict, log: WorkLogRow[], now: string) {
  const a = planOf(before), b = planOf(after);
  if (!b) return;
  const maker = String(obj(after.clipMode).maker ?? "Muse"), who = maker === "me" ? "owner" : maker;
  const fresh = !a || a.scriptKey !== b.scriptKey || a.createdAt !== b.createdAt || b.items.length !== a.items.length || (a.status !== "frames" && b.status === "frames");
  if (fresh) { log.push({ at: now, ev: "start", part: "video", who: "owner", for: who, slot: "frame" }); return; }
  for (const item of b.items) for (const slot of ["frame", "clip"] as const) {
    const was = obj(a.items.find((i) => i.n === item.n)?.[slot]), is = obj(item[slot]);
    const row = { at: now, part: "video", slot, clip: item.n };
    if (is.status === "review" && (was.status !== "review" || was.round !== is.round)) {
      const since = who === "owner" ? null : workSince(log, "video", who);
      log.push({ ...row, ev: "submit", who, ...(since ? { sec: Math.max(0, Math.round((Date.parse(now) - Date.parse(since)) / 1000)) } : {}) });
    } else if (is.status === "done" && was.status === "review") log.push({ ...row, ev: "approve", who: "owner", for: who });
    else if (is.status === "doing" && landed(was.status)) log.push({ ...row, ev: "reject", who: "owner", for: who, note: String(is.reason ?? "").slice(0, 200) });
    else if (is.status === "error" && was.status !== "error") log.push({ ...row, ev: "error", who, note: String(is.note ?? "").slice(0, 200) });
  }
}

export function nextWorkLog(before: Dict, after: Dict, now: string): WorkLogRow[] {
  const log = (Array.isArray(before.log) ? [...before.log] : []) as WorkLogRow[];
  const paused = (parts: Dict, key: string) => { const list = obj(parts.paused).parts; return Array.isArray(list) && list.includes(key); };
  clipRows(before, after, log, now);
  const planWas = planOf(before)?.status, planIs = planOf(after)?.status;
  for (const part of KEYS) {
    const a = obj(before[part]), b = obj(after[part]), was = a.status ?? "todo", is = b.status ?? "todo";
    const clips = part === "video" && planIs !== undefined, maker = obj(after.clipMode).maker;
    const joining = !["frames", "clips"].includes(String(planIs));
    const who = !clips ? workerOf(after, part, b) : joining ? "exe" : maker === "me" ? "owner" : String(maker ?? "Muse");
    const sec = () => { const since = was === "doing" ? workSince(log, part, who) : null; return since ? { sec: Math.max(0, Math.round((Date.parse(now) - Date.parse(since)) / 1000)) } : {}; };
    // Máy này vẽ dàn nhân vật trước, chủ duyệt rồi mới tới từng cảnh.
    const drawing = part === "illustrations" && who === "exe", castWas = obj(a.cast).status, castIs = obj(b.cast).status;
    const cast = drawing && (landed(is) && was !== "review" ? castIs === "review" : was === "review" ? castWas === "review" : castIs !== "ok");
    const add = (row: Omit<WorkLogRow, "at" | "part">, at = now) => log.push({ at, part, ...row, ...(cast ? { cast } : {}) });
    // Hàng Video của dự án chia clip đổi trạng thái theo từng clip (đã ghi ở trên); ở đây chỉ còn việc ghép.
    if (clips && !["cancelled", "error"].includes(String(is)) && was !== "cancelled" && !(planWas === "final" && planIs === "final")) {
      if (planIs === "assembling" && planWas !== "assembling") add({ ev: "start", who: "exe" });
      if (planIs === "final" && planWas === "assembling") { const from = workSince(log, part, "exe"); add({ ev: "submit", who: "exe", ...(from ? { sec: Math.max(0, Math.round((Date.parse(now) - Date.parse(from)) / 1000)) } : {}) }); }
      continue;
    }
    if (clips && is === "error" && !joining) continue;
    // Giao lại: việc đang dở chuyển sang người khác.
    if (is === "doing" && (was === "cancelled" || was === "error") && (clips ? !joining && obj(before.clipMode).maker !== maker : a.provider && workerOf(before, part, a) !== who)) { add({ ev: "handover", who: "owner", for: who }); continue; }
    // Bấm Bắt đầu lúc chưa có kịch bản thì máy còn chờ: chỉ tính giờ từ lúc vẽ thật.
    if (drawing && is === "doing" && !paused(before, part) && (!b.cast || (was === "doing" && !a.cast))) { if (b.cast) add({ ev: "start", who }); continue; }
    if (was === is) {
      const more = count(b) - count(a);
      if (is !== "doing" || part !== "illustrations" || more <= 0) continue;
      const took = sec().sec, last = log.filter((r) => r.who === who).at(-1);
      if (last?.ev === "deliver" && last.part === part && (took ?? 0) < 600 && Date.parse(now) - Date.parse(last.from ?? last.at) < 1_800_000) {
        Object.assign(last, { at: now, n: (last.n ?? 0) + more, have: count(b) }, took == null ? {} : { sec: (last.sec ?? 0) + took });
        log.push(...log.splice(log.indexOf(last), 1));
      } else add({ ev: "deliver", who, n: more, have: count(b), from: now, ...sec() });
      continue;
    }
    if (is === "doing") {
      if (b.lastRejectedAt && b.lastRejectedAt !== a.lastRejectedAt) add({ ev: "reject", who: "owner", for: who, note: String(b.lastRejectReason ?? "").slice(0, 200) });
      else if (b.redoAt && b.redoAt !== a.redoAt) add({ ev: "redo", who: "owner", for: who });
      else if (drawing && castIs === "ok" && Array.isArray(b.redo) && b.redo.length && was !== "cancelled") add({ ev: "redo", who: "owner", for: who, n: b.redo.length });
      else if (drawing && was === "review" && castIs !== "ok") add({ ev: "redo", who: "owner", for: who });
      else if (was === "review" && b.approvedAt) add({ ev: "approve", who: "owner", for: who });
      else if ((was === "cancelled" && paused(before, part)) || (was === "error" && a.note === "Làm tiếp sau khi tạm dừng")) add({ ev: "resume", who: "owner", for: who });
      else add(who === "exe" ? { ev: "start", who } : { ev: "start", who: "owner", for: who });
    } else if (landed(is)) {
      if (was === "review") add({ ev: "approve", who: "owner", for: who });
      // Duyệt rồi agent chỉ báo đóng việc: không phải một lần làm mới.
      else if (!(was === "doing" && a.approvedAt && is === "done")) {
        // Voice có sẵn được ghi nhận sau: giữ đúng giờ file ra đời.
        const file = was === "todo" && Array.isArray(b.files) ? String(obj(b.files.at(-1)).deliveredAt ?? "") : "";
        add({ ev: is === "review" ? "submit" : "done", who, ...(part === "illustrations" ? { have: count(b) } : {}), ...sec() }, file && file < now ? file : now);
      }
    } else if (is === "error") add({ ev: "error", who, note: String(b.note ?? "").slice(0, 200), ...sec() });
    else if (is === "cancelled") add({ ev: paused(after, part) ? "pause" : "cancel", who: "owner", for: who, ...sec() });
    else if (is === "todo" && b.lastRejectedAt && b.lastRejectedAt !== a.lastRejectedAt) add({ ev: "reject", who: "owner", for: who, note: String(b.lastRejectReason ?? "").slice(0, 200) });
    else if (is === "todo" && was !== "waiting" && was !== "cancelled") add({ ev: was === "doing" ? "cancel" : "reset", who: "owner", for: who, ...sec() });
  }
  if (after.postedUrl && after.postedUrl !== before.postedUrl) log.push({ at: now, ev: "posted", who: "owner" });
  return log.slice(-KEEP);
}

/** Nhật ký luôn lấy từ bản đang lưu: người ghi cầm bản cũ không xóa mất dòng nào. */
export function withWorkLog(beforeJson: string | null | undefined, afterJson: string, now: string): string {
  try {
    const before = JSON.parse(beforeJson || "{}") as Dict, after = JSON.parse(afterJson || "{}") as Dict;
    const log = nextWorkLog(before, after, now);
    if (log.length) after.log = log; else delete after.log;
    return JSON.stringify(after);
  } catch { return afterJson; }
}
