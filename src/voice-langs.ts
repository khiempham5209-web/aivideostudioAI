/** The same Story read in other languages: one separate video per language,
 *  sharing the pictures. Everything sits in parts_json.voiceLangs. */
import { createHash } from "node:crypto";
import { SUBTITLE_LANGS } from "./subtitle-langs.js";

/** Languages this PC can read aloud (Supertonic). The others in SUBTITLE_LANGS are shown locked. */
export const VOICE_LANGS = ["en", "ja", "ko", "es", "pt", "fr", "de", "id", "hi", "ru"];
export const isVoiceLang = (value: unknown): value is string => typeof value === "string" && VOICE_LANGS.includes(value);
export const FOREIGN_VOICES = ["F1", "F2", "F3", "F4", "F5", "M1", "M2", "M3", "M4", "M5"];

export interface LangRun {
  /** Hash of the words the owner approved. */
  approved?: string;
  /** What the last try left behind; a finished video clears it. */
  state?: "want" | "doing" | "error" | "stopped";
  note?: string;
  at?: string;
  /** Starts since the owner last asked: a PC that dies every time is not sent back forever. */
  tries?: number;
  done?: { key: string; at: string; sec: number; path: string };
}
export interface VoiceLangs { langs: string[]; voice: string; runs: Record<string, LangRun> }

export function readVoiceLangs(parts: Record<string, unknown>): VoiceLangs {
  const raw = (parts.voiceLangs && typeof parts.voiceLangs === "object" ? parts.voiceLangs : {}) as Partial<VoiceLangs>;
  return {
    langs: [...new Set((Array.isArray(raw.langs) ? raw.langs : []).filter(isVoiceLang))],
    voice: FOREIGN_VOICES.includes(String(raw.voice)) ? String(raw.voice) : "",
    runs: raw.runs && typeof raw.runs === "object" ? raw.runs : {},
  };
}
/** What the page may change: languages and voice. Finished videos stay. */
export function mergeVoiceLangs(parts: Record<string, unknown>, sent: unknown): VoiceLangs {
  const now = readVoiceLangs(parts), next = readVoiceLangs({ voiceLangs: sent });
  return { ...next, runs: now.runs };
}

/** The voice used when the owner picked none: same gender as the Vietnamese one. */
export const foreignVoice = (picked: string, gender: string | undefined): string => picked || (gender === "male" ? "M1" : "F1");
/** Second speaker: the first voice of that gender that is not taken. */
export const secondForeignVoice = (first: string, gender: string | undefined): string =>
  [gender === "male" ? "M1" : "F1", gender === "male" ? "M2" : "F2"].find((v) => v !== first) as string;

/** Translations of whole scenes are kept apart from those of subtitle lines. */
export const voiceStore = (projectId: string) => `${projectId}:voice`;
export const wordsKey = (texts: string[]) => createHash("sha1").update(texts.map((t) => t.replace(/\s+/g, " ").trim()).join("|")).digest("hex").slice(0, 16);
/** Folder of one language's video; ends in the project id so Trash finds it. */
export const langFolder = (lang: string, projectId: string) => `tieng-${lang}-${projectId}`;

/** Text as the foreign voice gets it: only marks that are not read are dropped. */
export const foreignSpeech = (text: string) => text.replace(/["“”„‟«»「」『』]/g, "").replace(/…/g, "...").replace(/\s+/g, " ").trim();

const JA_LINE = 20;
/** Japanese has no spaces: words come from the dictionary, a line ends
 *  after a comma or full stop, or where a new phrase begins. */
export function japaneseLines(text: string): string[][] {
  const words: string[] = [];
  for (const { segment } of new Intl.Segmenter("ja", { granularity: "word" }).segment(text.replace(/\s+/g, " ").trim())) {
    // Marks never start a line.
    if (words.length && /^[\p{P}\p{S}ー]+$/u.test(segment) && !/^[「『（(]/.test(segment)) words[words.length - 1] += segment;
    else if (segment.trim()) words.push(segment);
  }
  const size = (list: string[]) => list.join("").length;
  // Phrases first: up to each comma or full stop, a long one cut before a word that is not a particle.
  const phrases: string[][] = [[]];
  for (const word of words) {
    const now = phrases[phrases.length - 1];
    if (size(now) + word.length > JA_LINE && now.length) {
      let cut = now.length;
      while (cut > 1 && size(now.slice(0, cut)) > JA_LINE / 2 && !/^[\p{Script=Han}\p{Script=Katakana}]/u.test(now[cut] ?? word)) cut--;
      phrases.push(size(now.slice(0, cut)) > JA_LINE / 2 ? now.splice(cut) : []);
    }
    phrases[phrases.length - 1].push(word);
    if (/[、。！？!?,]$/.test(word)) phrases.push([]);
  }
  const lines: string[][] = [];
  for (const phrase of phrases.filter((x) => x.length)) {
    const last = lines[lines.length - 1];
    if (last && !/[。！？!?]$/.test(last[last.length - 1]) && size(last) + size(phrase) <= JA_LINE) last.push(...phrase);
    else lines.push(phrase);
  }
  return lines;
}

export type LangStatus = "wait" | "translate" | "review" | "queue" | "doing" | "done" | "old" | "error" | "stopped";
/** Where one language stands, from what is really there. */
export function langStatus(x: { ready: boolean; missing: number; words: string; key: string; run: LangRun; live: boolean }): LangStatus {
  if (x.live) return "doing";
  const { run } = x;
  if (run.done && run.done.key === x.key && !run.state) return "done";
  if (!x.ready) return run.done ? "old" : "wait";
  if (x.missing) return "translate";
  if (run.approved !== x.words) return "review";
  if (run.state === "error" || run.state === "stopped") return run.state;
  if (run.done && !run.state) return "old";
  return "queue";
}
/** Only words the owner approved are read, and a video that is there is only
 *  made again when asked for. "doing" without a live job = the app was closed. */
export const wantsRun = (run: LangRun): boolean => Boolean(run.approved) && (run.state === "want" || run.state === "doing" || (!run.done && !run.state));

export const langLabel = (lang: string) => SUBTITLE_LANGS[lang]?.vi ?? lang;
