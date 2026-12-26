/** Translated subtitles: line by line, so every language shares the Vietnamese
 *  times, and kept, so the same line is never asked for twice. */
import { createHash } from "node:crypto";
import { GoogleGenAI } from "@google/genai";
import { DEFAULT_MODEL } from "./agent/prompt-to-script.js";
import { getSiteSetting, setSiteSetting } from "./storage/db.js";
import { isSubtitleLang, langName, SUBTITLE_LANGS, subtitleKey } from "./subtitle-langs.js";

/** none | vi | both (Vietnamese + English) | both:<language> */
export type SubtitleMode = "none" | "vi" | "both" | `both:${string}`;
export function secondLang(mode: SubtitleMode): string | null {
  return mode === "both" ? "en" : mode.startsWith("both:") ? mode.slice(5) : null;
}
export function cleanSubtitleMode(value: unknown): SubtitleMode {
  if (value === "none" || value === "both") return value;
  return typeof value === "string" && value.startsWith("both:") && isSubtitleLang(value.slice(5)) ? (value as SubtitleMode) : "vi";
}

export interface Cue { start: number; end: number; text: string }

function srtTime(seconds: number): string {
  const ms = Math.max(0, Math.round(seconds * 1000)), pad = (v: number, w = 2) => String(v).padStart(w, "0");
  return `${pad(Math.floor(ms / 3600000))}:${pad(Math.floor(ms / 60000) % 60)}:${pad(Math.floor(ms / 1000) % 60)},${pad(ms % 1000, 3)}`;
}
export function toSrt(cues: Cue[]): string {
  return `${cues.filter((c) => c.text.trim()).map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.end)}\n${c.text.replace(/\s+/g, " ").trim()}`).join("\n\n")}\n`;
}

/** Free Gemini keys allow few requests a day, so lines go in large groups. */
const GROUP = 160;
const keyOf = (text: string) => createHash("sha1").update(text.replace(/\s+/g, " ").trim()).digest("base64").slice(0, 10);

/** Fills `known` for every line it misses; `ask` answers one group. */
export async function fillTranslations(lines: string[], known: Record<string, string>, ask: (group: string[]) => Promise<Array<string | undefined>>): Promise<string[]> {
  for (let round = 0; round < 3; round++) {
    const missing = lines.filter((l) => l.trim() && !known[keyOf(l)]);
    if (!missing.length) break;
    const groups: string[][] = [];
    for (let i = 0; i < missing.length; i += GROUP) groups.push(missing.slice(i, i + GROUP));
    for (const group of groups) {
      const got = await ask(group);
      group.forEach((line, i) => { const en = got[i]?.replace(/\s+/g, " ").trim(); if (en) known[keyOf(line)] = en; });
    }
  }
  const left = lines.filter((l) => l.trim() && !known[keyOf(l)]).length;
  if (left) throw new Error(`Còn ${left} câu chưa dịch được, bấm lại để dịch tiếp.`);
  return lines.map((l) => known[keyOf(l)] ?? "");
}

const voicePrompt = (lang: string) => `You translate the narration of a Vietnamese story into natural spoken ${SUBTITLE_LANGS[lang].en}, to be read aloud by one voice.
Each numbered item is one scene; read them all first, they are one continuous story. Write what a native storyteller would say, about as long as the original. Keep names of people and places and keep them the same everywhere.
Never merge, skip or add items, no notes.
Answer with JSON only: an array with one object per item, {"i": item number, "en": "the translated item"}.`;

const prompt = (lang: string) => `You translate Vietnamese video subtitles into natural, simple ${SUBTITLE_LANGS[lang].en} for YouTube.
The lines are consecutive pieces of one narration; one sentence may run over several lines. Translate so that it also reads naturally when the lines are read in order, and each line carries what its Vietnamese line says.
Keep names of people and places. Keep each line short. Never merge, skip or add lines.
Answer with JSON only: an array with one object per line, {"i": line number, "en": "the translated line"}.`;

async function askGemini(lang: string, group: string[], voice = false): Promise<Array<string | undefined>> {
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  const result = await ai.models.generateContent({
    model: DEFAULT_MODEL,
    contents: [{ role: "user", parts: [{ text: `${(voice ? voicePrompt : prompt)(lang)}\n\n${group.map((l, i) => `${i + 1}. ${l.replace(/\s+/g, " ").trim()}`).join("\n")}` }] }],
    config: { maxOutputTokens: 32768, temperature: 0.2, responseMimeType: "application/json", thinkingConfig: { thinkingBudget: 0 } },
  });
  let rows: unknown;
  try { rows = JSON.parse(result.text || "[]"); } catch { return []; } // cut short: the lines are asked for again
  const out: Array<string | undefined> = [];
  if (Array.isArray(rows)) for (const row of rows as Array<{ i?: unknown; en?: unknown }>) if (typeof row?.en === "string" && Number(row.i) >= 1) out[Number(row.i) - 1] = row.en;
  return out;
}

const running = new Map<string, Promise<unknown>>();
/** One at a time per project and language: nothing is paid twice or lost. */
async function inTurn<T>(key: string, job: () => Promise<T>): Promise<T> {
  const work = (running.get(key) ?? Promise.resolve()).catch(() => {}).then(job);
  running.set(key, work);
  try { return await work; } finally { if (running.get(key) === work) running.delete(key); }
}

async function readKnown(key: string): Promise<Record<string, string>> {
  try { return (JSON.parse((await getSiteSetting(key)) || "{}") ?? {}) as Record<string, string>; } catch { return {}; }
}

/** Lines of this list that have no translation yet. */
export async function missingLines(projectId: string, lang: string, lines: string[]): Promise<string[]> {
  const known = await readKnown(subtitleKey(projectId, lang));
  return [...new Set(lines.map((l) => l.replace(/\s+/g, " ").trim()).filter((l) => l && !known[keyOf(l)]))];
}

/** Keeps what an agent sent. */
export async function saveTranslations(projectId: string, lang: string, pairs: Array<{ from: string; to: string }>): Promise<void> {
  const key = subtitleKey(projectId, lang);
  await inTurn(key, async () => {
    const known = await readKnown(key);
    for (const { from, to } of pairs) known[keyOf(from)] = to.replace(/\s+/g, " ").trim();
    await setSiteSetting(key, JSON.stringify(known));
  });
}

/** These lines in `lang`, in the same order. Lines nobody translated yet go to
 *  Gemini only when the owner chose it; an agent's work is waited for instead. */
export async function translateLines(projectId: string, lang: string, lines: string[], worker: { gemini: boolean; name: string; voice?: boolean }): Promise<string[]> {
  const key = subtitleKey(projectId, lang);
  return inTurn(key, async () => {
    const known = await readKnown(key);
    const count = Object.keys(known).length;
    const missing = lines.filter((l) => l.trim() && !known[keyOf(l)]).length;
    if (missing && !worker.gemini) throw new Error(`Còn ${missing} câu ${langName(lang)} chưa dịch. Bấm "Giao dịch" ở mục Dịch phụ đề và chờ ${worker.name} làm xong.`);
    if (missing && !process.env.GEMINI_API_KEY) throw new Error("Chưa có khóa Gemini để dịch phụ đề. Dán khóa trong Cài đặt, hoặc chọn agent dịch.");
    try {
      return await fillTranslations(lines, known, (group) => askGemini(lang, group, worker.voice));
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      if (/429|RESOURCE_EXHAUSTED|quota/i.test(text)) throw new Error("Khóa Gemini hôm nay đã hết lượt dịch miễn phí. Thử lại ngày mai, phần đã dịch vẫn được giữ.");
      if (/API key|API_KEY|PERMISSION_DENIED|401|403/i.test(text)) throw new Error("Khóa Gemini không dùng được. Kiểm tra lại khóa trong Cài đặt.");
      throw error;
    } finally {
      if (Object.keys(known).length > count) await setSiteSetting(key, JSON.stringify(known));
    }
  });
}

/** What an agent posted, matched to the numbered lines of its order. */
export function matchSubmitted(orderLines: string[], sent: unknown, maxChars = 400): { pairs: Array<{ from: string; to: string }>; untranslated: number } {
  const pairs: Array<{ from: string; to: string }> = [];
  let untranslated = 0;
  for (const row of Array.isArray(sent) ? sent as Array<{ i?: unknown; text?: unknown }> : []) {
    const from = orderLines[Number(row?.i) - 1], to = typeof row?.text === "string" ? row.text.replace(/\s+/g, " ").trim().slice(0, maxChars) : "";
    if (!from || !to) continue;
    // The Vietnamese line sent back as it was, unless it is only a name or a number.
    if (to === from && /[ăâđêôơưàáạảãèéẹẻẽìíịỉĩòóọỏõùúụủũỳýỵỷỹ]/i.test(from) && from.split(" ").length > 3) { untranslated++; continue; }
    pairs.push({ from, to });
  }
  return { pairs, untranslated };
}

/** A .zip of small text files, stored as they are. */
export function zipFiles(files: Array<{ name: string; text: string }>): Buffer {
  const crc = (data: Buffer) => { let c = ~0; for (const b of data) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0); } return ~c >>> 0; };
  const body: Buffer[] = [], index: Buffer[] = [];
  let at = 0;
  for (const file of files) {
    const name = Buffer.from(file.name), data = Buffer.from(file.text);
    const head = Buffer.alloc(26);
    head.writeUInt16LE(20, 0); head.writeUInt16LE(0x800, 2); head.writeUInt16LE(0x21, 8);
    head.writeUInt32LE(crc(data), 10); head.writeUInt32LE(data.length, 14); head.writeUInt32LE(data.length, 18); head.writeUInt16LE(name.length, 22);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(20, 4); head.copy(entry, 6, 0, 24); entry.writeUInt32LE(at, 42);
    body.push(Buffer.from([0x50, 0x4b, 3, 4]), head, name, data); index.push(entry, name);
    at += 30 + name.length + data.length;
  }
  const size = index.reduce((n, b) => n + b.length, 0), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(size, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...body, ...index, end]);
}
