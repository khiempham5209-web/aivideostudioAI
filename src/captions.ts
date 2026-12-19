/** Words spoken in one audio or video file, with the time of each line. The
 *  answer always belongs to the file itself: a file this app made is matched
 *  to the script it was made from, any other file is listened to. */
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GoogleGenAI } from "@google/genai";
import { DEFAULT_MODEL } from "./agent/prompt-to-script.js";
import { getProject, listAssetsForOwner, listScenes, type AssetRecord } from "./storage/db.js";
import { FFMPEG_BIN } from "./utils/binaries.js";

export interface CaptionLine { start: number; end: number; text: string }
export interface Captions { source: "script" | "speech"; projectTitle: string; lines: CaptionLine[] }

/** Silence before, between and after scenes in a voice this app joins. */
const SCENE_GAP_SEC = 0.3;
/** A file is taken for "made from this script" only when its length says so. */
const LENGTH_TOLERANCE_SEC = 1;
/** Speech is listened to in short pieces so times cannot drift. */
const PIECE_SEC = 45;

function ffmpeg(args: string[]): Promise<{ code: number | null; log: string }> {
  return new Promise((done, reject) => {
    const proc = spawn(FFMPEG_BIN, ["-hide_banner", "-nostdin", ...args], { windowsHide: true });
    let log = "";
    proc.stderr.on("data", (d) => (log += d.toString()));
    proc.on("close", (code) => done({ code, log }));
    proc.on("error", reject);
  });
}

const round = (v: number) => Math.round(v * 100) / 100;

/** The script a file was made from. The same file can sit in several projects
 *  (a finished video added to another one), so copies are looked up too. */
function fromScript(asset: AssetRecord, duration: number, ownerEmail: string): Captions | null {
  const copies = [asset, ...listAssetsForOwner(ownerEmail).filter((a) => a.id !== asset.id && a.file_name === asset.file_name && a.file_size > 0 && a.file_size === asset.file_size)];
  for (const copy of copies) {
    if (!/\/(output|clip-final|claude-video)\//.test(copy.file_path.replace(/\\/g, "/")) && !/^(voiceover|video-final)-\d/.test(copy.file_name)) continue;
    const scenes = listScenes(copy.project_id);
    if (!scenes.length || scenes.some((s) => !(Number(s.voice_duration_sec) > 0))) continue;
    const total = scenes.reduce((sum, s) => sum + Number(s.voice_duration_sec) + SCENE_GAP_SEC, SCENE_GAP_SEC);
    if (Math.abs(total - duration) > LENGTH_TOLERANCE_SEC) continue;
    let at = SCENE_GAP_SEC;
    const lines = scenes.map((s) => {
      const line = { start: round(at), end: round(at + Number(s.voice_duration_sec)), text: (s.voice_text || "").trim() };
      at += Number(s.voice_duration_sec) + SCENE_GAP_SEC;
      return line;
    }).filter((l) => l.text);
    if (lines.length) return { source: "script", projectTitle: getProject(copy.project_id)?.title ?? "", lines };
  }
  return null;
}

/** Cuts the file at pauses into pieces of at most about PIECE_SEC. */
export function pieces(duration: number, pauses: Array<[number, number]>): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  let from = 0;
  while (duration - from > PIECE_SEC * 1.3) {
    const fits = pauses.map(([a, b]) => (a + b) / 2).filter((t) => t > from + 8 && t <= from + PIECE_SEC);
    const to = fits.length ? fits[fits.length - 1] : from + PIECE_SEC;
    out.push([from, to]);
    from = to;
  }
  out.push([from, duration]);
  return out;
}

/** Moves the ends of a line onto the nearest real start or end of speech. */
export function snap(lines: CaptionLine[], pauses: Array<[number, number]>): CaptionLine[] {
  const near = (t: number, marks: number[]) => marks.reduce((best, m) => (Math.abs(m - t) < Math.abs(best - t) ? m : best), Infinity);
  const starts = pauses.map((p) => p[1]), ends = pauses.map((p) => p[0]);
  const out = lines.map((l) => {
    const a = near(l.start, starts), b = near(l.end, ends);
    const start = Math.abs(a - l.start) <= 0.6 ? a : l.start, end = Math.abs(b - l.end) <= 0.6 ? b : l.end;
    return end > start + 0.2 ? { ...l, start: round(start), end: round(end) } : l;
  });
  // Lines never overlap.
  for (let i = 1; i < out.length; i++) if (out[i].start < out[i - 1].end) {
    if (out[i].start > out[i - 1].start + 0.2) out[i - 1].end = out[i].start; else out[i].start = out[i - 1].end;
  }
  return out.filter((l) => l.end > l.start + 0.1);
}

const PROMPT = `Listen to this audio and write down every spoken word exactly as said, in the language spoken (usually Vietnamese, with full diacritics).
Split it into short subtitle lines of at most 12 words, cut where the speaker pauses.
Answer with JSON only: [{"start": seconds, "end": seconds, "text": "..."}]. Times are decimal seconds from the start of this audio.
Do not describe music or noise and do not invent words. If nobody speaks, answer [].`;

async function listen(path: string, duration: number): Promise<CaptionLine[]> {
  if (!process.env.GEMINI_API_KEY) throw new Error("File này không phải do app tạo nên cần nghe ra chữ, mà app chưa có khóa Gemini (Cài đặt). Bạn cũng có thể bấm chuột phải vào clip tiếng → Tạo phụ đề từ lời thoại để dán lời.");
  const { log } = await ffmpeg(["-i", path, "-vn", "-af", "silencedetect=noise=-35dB:d=0.25", "-f", "null", "-"]);
  const from = [...log.matchAll(/silence_start: (-?[\d.]+)/g)].map((m) => Math.max(0, Number(m[1])));
  const to = [...log.matchAll(/silence_end: ([\d.]+)/g)].map((m) => Number(m[1]));
  const pauses = from.map((a, i) => [a, to[i] ?? duration] as [number, number]);
  if (pauses.length === 1 && pauses[0][0] < 0.1 && pauses[0][1] > duration - 0.2) return [];
  const dir = await mkdtemp(join(tmpdir(), "captions-"));
  try {
    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    const work = pieces(duration, pauses), found: CaptionLine[][] = [];
    const one = async (i: number) => {
      const [a, b] = work[i], file = join(dir, `${i}.mp3`);
      const made = await ffmpeg(["-y", "-ss", a.toFixed(3), "-t", (b - a).toFixed(3), "-i", path, "-vn", "-ac", "1", "-ar", "16000", "-b:a", "48k", file]);
      if (made.code !== 0) throw new Error("Không đọc được tiếng của file này.");
      const ask = async () => {
        const result = await ai.models.generateContent({
          model: DEFAULT_MODEL,
          contents: [{ role: "user", parts: [{ inlineData: { mimeType: "audio/mp3", data: (await readFile(file)).toString("base64") } }, { text: PROMPT }] }],
          config: { maxOutputTokens: 8192, temperature: 0, responseMimeType: "application/json", thinkingConfig: { thinkingBudget: 0 } },
        });
        const rows = JSON.parse(result.text || "[]") as unknown;
        if (!Array.isArray(rows)) throw new Error("Gemini trả về sai dạng.");
        return rows as Array<{ start?: unknown; end?: unknown; text?: unknown }>;
      };
      const rows = await ask().catch(ask);
      found[i] = rows.map((r) => ({ start: a + Number(r.start), end: Math.min(b, a + Number(r.end)), text: String(r.text ?? "").trim() })).filter((l) => l.text && l.start >= a && l.start < b && l.end > l.start);
    };
    for (let i = 0; i < work.length; i += 3) await Promise.all(work.slice(i, i + 3).map((_, j) => one(i + j)));
    return snap(found.flat(), pauses);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const heard = new Map<string, CaptionLine[]>();

export async function captionsForAsset(asset: AssetRecord, ownerEmail: string, openFile: () => Promise<string>, scriptOnly = false): Promise<Captions> {
  const known = Number(asset.duration) > 0 ? fromScript(asset, Number(asset.duration), ownerEmail) : null;
  if (known) return known;
  const path = await openFile();
  const { log } = await ffmpeg(["-i", path]);
  const none: Captions = { source: "speech", projectTitle: "", lines: [] };
  if (!/Stream #.*Audio:/.test(log)) return none;
  const time = /Duration: (\d+):(\d+):([\d.]+)/.exec(log);
  const duration = time ? Number(time[1]) * 3600 + Number(time[2]) * 60 + Number(time[3]) : Number(asset.duration) || 0;
  const script = fromScript(asset, duration, ownerEmail);
  if (script || scriptOnly || !duration) return script ?? none;
  const key = `${asset.id}:${(await stat(path)).size}`;
  if (!heard.has(key)) heard.set(key, await listen(path, duration));
  return { ...none, lines: heard.get(key) ?? [] };
}
