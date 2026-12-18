/** AFF video made of small clips (owner 2026-12-18). The script is cut into
 *  clips of at most MAX_CLIP_SEC; every clip has an approved opening frame
 *  first, then the clip itself, then the exe joins them under one voice. The
 *  plan lives in parts_json.clipPlan. This file is pure logic, no I/O. */
export const MAX_CLIP_SEC = 10;
const IDEAL_CLIP_SEC = 7.5;
const FINAL_TAIL_SEC = 0.4;

export type ClipSlotName = "frame" | "clip";
export type ClipSlotStatus = "todo" | "doing" | "review" | "done" | "error";
export interface ClipFile { assetId: string; fileName: string; mimeType: string; filePath: string; fileSize: number; durationSec?: number; deliveredAt: string }
export interface ClipSlot { status: ClipSlotStatus; file?: ClipFile; reason?: string; round: number; note?: string }
export interface ClipItem {
  n: number; start: number; end: number; durationSec: number; words: number;
  voiceText: string; visual: string;
  /** Script scenes this clip covers, 1-based. */
  scenes?: number[];
  /** Starts inside the same scene as the previous clip: same shot goes on. */
  continues: boolean;
  frame: ClipSlot; clip: ClipSlot;
}
export type ClipPlanStatus = "frames" | "clips" | "ready" | "assembling" | "final" | "error";
export interface ClipPlan {
  status: ClipPlanStatus; scriptKey: string; voiceSec: number; totalSec: number; aspect: string;
  items: ClipItem[]; note?: string; assemblingBy?: string; assemblingAt?: string; createdAt: string; updatedAt: string;
}
export interface PlanScene { voiceText: string; visual?: string | null }

const wordsOf = (text: string) => text.trim().split(/\s+/).filter(Boolean);
const round1 = (n: number) => Math.round(n * 10) / 10;

export function scriptKeyOf(scenes: PlanScene[]): string {
  let hash = 5381;
  for (const ch of scenes.map((s) => s.voiceText.trim()).join("\n")) hash = ((hash * 33) ^ ch.codePointAt(0)!) >>> 0;
  return hash.toString(36);
}

/** Sentences; one longer than maxWords is cut at commas, then by words. */
function speakableUnits(text: string, maxWords: number): string[] {
  const cut = (chunk: string, separators: RegExp[]): string[] => {
    const words = wordsOf(chunk);
    if (words.length <= maxWords) return words.length ? [words.join(" ")] : [];
    const [separator, ...rest] = separators;
    if (separator) return chunk.split(separator).flatMap((piece) => cut(piece, rest));
    const pieces = Math.ceil(words.length / maxWords);
    const size = Math.ceil(words.length / pieces);
    return Array.from({ length: pieces }, (_, i) => words.slice(i * size, (i + 1) * size).join(" ")).filter(Boolean);
  };
  return text.split(/(?<=[.!?…])\s+/).flatMap((sentence) => cut(sentence, [/(?<=[,;:])\s+/]));
}

export function buildClipPlan(scenes: PlanScene[], voiceSec: number, aspect: string, now = new Date().toISOString()): ClipPlan {
  const totalWords = scenes.reduce((n, s) => n + wordsOf(s.voiceText).length, 0);
  if (!totalWords || !(voiceSec > 0)) throw new Error("Cần có kịch bản và voice trước khi chia clip.");
  const secPerWord = voiceSec / totalWords;
  // A sentence may not take a whole clip by itself, so cuts stay balanced.
  const maxWords = Math.max(1, Math.floor(MAX_CLIP_SEC / secPerWord));
  const units = scenes.flatMap((scene, sceneIndex) =>
    speakableUnits(scene.voiceText, maxWords).map((text) => ({ text, sceneIndex, words: wordsOf(text).length, visual: (scene.visual ?? "").trim() })));

  // Best cut into k clips: near-equal lengths, preferring scene borders.
  const prefix = [0];
  units.forEach((u) => prefix.push(prefix[prefix.length - 1] + u.words));
  const solve = (k: number): number[] | null => {
    const target = totalWords / k;
    const cost: number[][] = Array.from({ length: k + 1 }, () => Array(units.length + 1).fill(Infinity) as number[]);
    const from: number[][] = Array.from({ length: k + 1 }, () => Array(units.length + 1).fill(-1) as number[]);
    cost[0][0] = 0;
    for (let c = 1; c <= k; c++) for (let end = c; end <= units.length; end++) for (let start = c - 1; start < end; start++) {
      const words = prefix[end] - prefix[start];
      if (words > maxWords || cost[c - 1][start] === Infinity) continue;
      const midScene = start > 0 && units[start].sceneIndex === units[start - 1].sceneIndex;
      const value = cost[c - 1][start] + ((words - target) / target) ** 2 + (midScene ? 0.05 : 0);
      if (value < cost[c][end]) { cost[c][end] = value; from[c][end] = start; }
    }
    if (cost[k][units.length] === Infinity) return null;
    const cuts = [units.length];
    for (let c = k, end = units.length; c > 0; c--) { end = from[c][end]; cuts.unshift(end); }
    return cuts;
  };
  let cuts: number[] | null = null;
  for (let k = Math.min(units.length, Math.max(1, Math.round(voiceSec / IDEAL_CLIP_SEC))); k <= units.length && !cuts; k++) cuts = solve(k);
  if (!cuts) throw new Error("Không chia được kịch bản thành clip.");

  const items: ClipItem[] = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const part = units.slice(cuts[i], cuts[i + 1]);
    items.push({
      n: i + 1, start: 0, end: 0, durationSec: 0,
      words: part.reduce((n, u) => n + u.words, 0),
      voiceText: part.map((u) => u.text).join(" "),
      visual: [...new Set(part.map((u) => u.visual).filter(Boolean))].join(" → "),
      scenes: [...new Set(part.map((u) => u.sceneIndex + 1))],
      continues: cuts[i] > 0 && units[cuts[i]].sceneIndex === units[cuts[i] - 1].sceneIndex,
      frame: { status: "doing", round: 0 }, clip: { status: "todo", round: 0 },
    });
  }
  return retimePlan({ status: "frames", scriptKey: scriptKeyOf(scenes), voiceSec, totalSec: 0, aspect, items, createdAt: now, updatedAt: now }, voiceSec);
}

/** Spread the clips over a (new) voice length, proportional to their words. */
export function retimePlan(plan: ClipPlan, voiceSec: number): ClipPlan {
  const words = plan.items.reduce((n, item) => n + item.words, 0);
  let spoken = 0;
  const items = plan.items.map((item, i) => {
    const start = round1((spoken / words) * voiceSec);
    spoken += item.words;
    const end = round1((spoken / words) * voiceSec + (i === plan.items.length - 1 ? FINAL_TAIL_SEC : 0));
    return { ...item, start, end, durationSec: round1(end - start) };
  });
  return { ...plan, voiceSec, totalSec: items[items.length - 1].end, items };
}

export interface MediaInfo { width: number; height: number; durationSec?: number }

/** What the app can measure before bothering the owner. Empty = passed. */
export function checkSubmission(slot: ClipSlotName, item: ClipItem, aspect: string, media: MediaInfo | null): string[] {
  if (!media || !media.width || !media.height) return [slot === "frame" ? "File không phải ảnh PNG/JPG đọc được." : "File không phải video đọc được."];
  const errors: string[] = [];
  const [w, h] = aspect.split(":").map(Number);
  if (Math.abs(media.width / media.height / (w / h) - 1) > 0.03) errors.push(`Sai tỉ lệ: nhận ${media.width}×${media.height}, cần ${aspect}.`);
  if (Math.min(media.width, media.height) < 700) errors.push(`Quá nhỏ: nhận ${media.width}×${media.height}, cạnh ngắn cần ít nhất 720.`);
  if (slot === "clip") {
    const sec = media.durationSec ?? 0;
    if (sec < item.durationSec - 0.3) errors.push(`Quá ngắn: nhận ${round1(sec)} giây, cần ít nhất ${item.durationSec} giây.`);
    if (sec > item.durationSec + 8) errors.push(`Quá dài: nhận ${round1(sec)} giây, clip này chỉ cần ${item.durationSec} giây.`);
  }
  return errors;
}

/** Status shown on the project's Video row. */
export function planPartStatus(plan: ClipPlan): { status: string; note: string } {
  const slot: ClipSlotName = plan.status === "frames" ? "frame" : "clip";
  const name = slot === "frame" ? "khung hình" : "clip";
  const count = (status: ClipSlotStatus) => plan.items.filter((item) => item[slot].status === status).length;
  const total = plan.items.length;
  if (plan.status === "ready") return { status: "doing", note: "Đủ clip đã duyệt — chờ app trên máy tính ghép" };
  if (plan.status === "assembling") return { status: "doing", note: "Đang ghép video final" };
  if (plan.status === "final") return { status: "review", note: "Video final đã ghép xong — chờ bạn duyệt" };
  if (plan.status === "error" || count("error")) return { status: "error", note: plan.note || `Có ${name} bị lỗi` };
  if (count("review")) return { status: "review", note: `${count("review")} ${name} chờ bạn duyệt · đã duyệt ${count("done")}/${total}` };
  return { status: "doing", note: `Agent đang làm ${name} · đã duyệt ${count("done")}/${total}` };
}
