/* Tranh cử động (chủ chốt 2026-12-26): agent chỉ nộp tranh, kèm "ai đang nói,
 * tâm trạng gì". Lúc dựng video, máy này tự làm người trong tranh cử động theo
 * giọng đọc bằng scripts/scene-acting.py (ComfyUI + FLUX.2 Klein trong
 * AI-tao-hinh). Cảnh nào không làm được thì giữ tranh tĩnh, video vẫn ra. */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { checkLocalMaker, findMakerRoot } from "./local-maker.js";
import { FFMPEG_BIN } from "./utils/binaries.js";

export interface ActingPerson { who: string; mood: string; speaks: boolean }
export interface SceneActing { people: ActingPerson[]; hand?: string }

/** Cách làm cảnh chuyển động của dự án: clip MP4 của agent, hay tranh cử động trên máy này. */
export type MotionMode = "clip" | "acting";
export const cleanMotionMode = (value: unknown): MotionMode => (value === "acting" ? "acting" : "clip");

export const ACTED_PREFIX = "cu-dong-canh-";

/** Thông tin cử động agent gửi kèm tranh. Trả về lỗi bằng lời khi sai form. */
export function readActing(raw: unknown): { acting: SceneActing | null; error: string } {
  if (raw === null || raw === undefined || raw === "") return { acting: null, error: "" };
  let v: unknown = raw;
  if (typeof raw === "string") {
    try { v = JSON.parse(raw); } catch { return { acting: null, error: "acting phải là JSON hợp lệ, đã mã hóa URL." }; }
  }
  const list = v && typeof v === "object" ? (v as { people?: unknown }).people : null;
  if (!Array.isArray(list) || !list.length) return { acting: null, error: "acting cần people: ít nhất một người thấy rõ mặt, xếp từ trái sang phải." };
  if (list.length > 3) return { acting: null, error: "acting nhận tối đa 3 người. Cảnh đông người thì để tranh tĩnh." };
  const clean = (x: unknown, cap: number) => (typeof x === "string" ? x.replace(/\s+/g, " ").trim().slice(0, cap) : "");
  const people = list.map((p) => {
    const o = (p && typeof p === "object" ? p : {}) as Record<string, unknown>;
    return { who: clean(o.who, 120), mood: clean(o.mood, 160), speaks: o.speaks === true };
  });
  if (people.some((p) => !p.who || !p.mood)) return { acting: null, error: "acting: mỗi người cần who (cách nhận ra người đó trong tranh) và mood (tâm trạng lúc này), viết tiếng Anh." };
  if (people.filter((p) => p.speaks).length > 1) return { acting: null, error: "acting: mỗi cảnh chỉ một người nói (speaks: true). Hai người nói thì tách hai cảnh." };
  const hand = clean((v as { hand?: unknown }).hand, 120);
  return { acting: { people, ...(hand ? { hand } : {}) }, error: "" };
}

/** Quy tắc gửi agent khi dự án dùng tranh cử động. */
export function actingRuleText(where: string): string {
  return `Dự án này dùng TRANH CỬ ĐỘNG: KHÔNG tạo clip MP4, mọi cảnh nộp tranh PNG canh-001.png, canh-002.png… ${where}`
    + "Với các cảnh cử động đó, thêm tham số acting (JSON, mã hóa URL) vào địa chỉ nộp tranh: "
    + `&acting={"people":[{"who":"the older man in the green shirt","mood":"sad and worried, tired eyes","speaks":true},{"who":"the boy","mood":"listening, holding back tears","speaks":false}],"hand":"the older man's hand on the boy's shoulder"}. `
    + "people xếp TỪ TRÁI SANG PHẢI trong tranh, đủ mọi người thấy rõ mặt, tối đa 3 người; who và mood viết tiếng Anh, mood đúng tâm trạng của cốt truyện ở cảnh đó. "
    + "speaks = true chỉ khi lời đọc của cảnh là lời của chính người đó, mỗi cảnh nhiều nhất một người; lời dẫn truyện thì mọi người đều false. "
    + "hand chỉ ghi khi có bàn tay đang đặt lên người khác để vỗ nhẹ, không có thì bỏ. "
    + "Tranh của cảnh cử động: thấy rõ mặt và miệng, mặt cao ít nhất 1/8 khung hình, không bị tay hay đồ vật che, người nghe ngậm miệng. App tự làm miệng, mắt và tay cử động theo giọng đọc. ";
}

export interface ActingJob { id: string; image: string; voice: string | null; voiceStart: number; duration: number; out: string; acting: SceneActing }

/** Dựng clip cho từng cảnh; trả về các cảnh làm được. Không bao giờ ném lỗi làm hỏng video. */
export async function makeActedClips(jobs: ActingJob[], dir: string, fps: number, onStep: (text: string, done: number) => void, stopped: () => boolean = () => false): Promise<Map<string, string>> {
  const failed = new Map<string, string>();
  const all = (why: string) => { for (const j of jobs) failed.set(j.id, why); return failed; };
  if (!jobs.length) return failed;
  const root = findMakerRoot(process.cwd(), "acting");
  const state = (await checkLocalMaker()).acting;
  if (!root || !state.ok) return all(state.text);
  const comfy = join(root, "AI-tao-hinh", "ComfyUI");
  const file = join(dir, "acting-job.json");
  await writeFile(file, JSON.stringify({
    comfy, ffmpeg: FFMPEG_BIN, cache: resolve("storage", "scene-acting"), fps,
    scenes: jobs.map(({ acting, ...j }) => ({ ...j, people: acting.people, hand: acting.hand })),
  }));
  const seen = new Set<string>();
  let tail = "";
  await new Promise<void>((done) => {
    const proc = spawn(join(comfy, "python_embeded", "python.exe"), ["-X", "utf8", resolve("scripts", "scene-acting.py"), file], { windowsHide: true });
    const watch = setInterval(() => { if (stopped()) proc.kill(); }, 2000);
    let rest = "";
    proc.stdout.on("data", (d: Buffer) => {
      rest += d.toString("utf8");
      const lines = rest.split("\n");
      rest = lines.pop() ?? "";
      for (const line of lines) {
        let m: { id?: string; ok?: boolean; why?: string; step?: string };
        try { m = JSON.parse(line) as typeof m; } catch { continue; }
        if (m.id && m.ok !== undefined) {
          seen.add(m.id);
          if (!m.ok) failed.set(m.id, m.why || "không rõ lý do");
        }
        const at = m.id ? jobs.findIndex((j) => j.id === m.id) + 1 : 1;
        onStep(`Nhân vật cử động: cảnh ${at}/${jobs.length}${m.step ? `, ${m.step}` : ""}`, seen.size / jobs.length);
      }
    });
    proc.stderr.on("data", (d: Buffer) => { tail = (tail + d.toString("utf8")).slice(-600); });
    const end = () => { clearInterval(watch); done(); };
    proc.on("error", (e) => { tail = e.message; end(); });
    proc.on("close", end);
  });
  for (const j of jobs) {
    if (!failed.has(j.id) && (!seen.has(j.id) || !existsSync(j.out))) failed.set(j.id, tail.trim().split("\n").pop() || "bộ vẽ dừng giữa chừng");
    if (failed.has(j.id)) await rm(j.out, { force: true });
  }
  await rm(file, { force: true });
  return failed;
}
