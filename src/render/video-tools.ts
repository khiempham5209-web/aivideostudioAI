import { spawn } from "node:child_process";
import { mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { getDurationSec } from "../assets/audio-tools.js";
import { FFMPEG_BIN } from "../utils/binaries.js";
import { transitionFilter, transitionFrames, transitionInto } from "./scene-transitions.js";

function run(cmd: string, args: string[], onSec?: (sec: number) => void): Promise<string> {
  return new Promise((resolve, reject) => {
    const proc = spawn(cmd, args, { windowsHide: true });
    let out = "", err = "";
    proc.stdout.on("data", (d) => (out += d.toString()));
    proc.stderr.on("data", (d) => {
      err = (err + d.toString()).slice(-20_000);
      const at = onSec && /time=(\d+):(\d+):([\d.]+)(?!.*time=)/s.exec(d.toString());
      if (at) onSec(Number(at[1]) * 3600 + Number(at[2]) * 60 + Number(at[3]));
    });
    proc.on("close", (code) =>
      code === 0 ? resolve(out) : reject(new Error(`${cmd} failed (exit ${code}): ${err.slice(-800)}`)),
    );
    proc.on("error", reject);
  });
}

/** Common encode flags so every fitted clip is concat-compatible (same codec). */
const ENCODE = (fps: number) => [
  "-an",
  "-c:v", "libx264",
  "-preset", "medium",
  "-crf", "18",
  "-pix_fmt", "yuv420p",
  "-r", String(fps),
];

/**
 * Re-encode `inPath` to exactly `targetSec` seconds (video only):
 * - longer target → freeze the last frame (tpad clone) to fill the remainder,
 *   so a 5s poster animation holds while the scene's narration continues;
 * - shorter target → trim. Output is normalized for concat.
 */
export async function fitClipToDuration(
  inPath: string,
  targetSec: number,
  outPath: string,
  fps = 30,
  /** Play a too short clip up to this many times slower before holding its last frame. */
  maxSlow = 1,
): Promise<void> {
  const inDur = await getDurationSec(inPath);
  const target = Math.max(0.1, targetSec);
  const args = ["-y", "-i", inPath];
  if (target > inDur + 0.02) {
    const slow = Math.min(maxSlow, target / inDur);
    const ext = target - inDur * slow;
    args.push("-vf", [...(slow > 1 ? [`setpts=PTS*${slow.toFixed(4)}`, `fps=${fps}`] : []), `tpad=stop_mode=clone:stop_duration=${(ext + 0.1).toFixed(3)}`].join(","));
  }
  args.push("-t", target.toFixed(3), ...ENCODE(fps), outPath);
  await run(FFMPEG_BIN, args);
}

function aspectFilter(aspect: "16:9" | "9:16" | "1:1"): string {
  if (aspect === "16:9") {
    return "scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080";
  }
  if (aspect === "1:1") {
    return "scale=1080:1080:force_original_aspect_ratio=increase,crop=1080:1080";
  }
  return "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920";
}

/**
 * Cut a real footage clip for one narration scene and normalize it for concat.
 * The source audio is removed; narration is muxed later.
 */
export async function cutFootageToDuration(
  inPath: string,
  startSec: number,
  targetSec: number,
  outPath: string,
  aspect: "16:9" | "9:16" | "1:1" = "9:16",
  fps = 30,
): Promise<void> {
  const target = Math.max(0.1, targetSec);
  await run(FFMPEG_BIN, [
    "-y",
    "-ss", Math.max(0, startSec).toFixed(3),
    "-i", inPath,
    "-t", target.toFixed(3),
    "-vf", aspectFilter(aspect),
    ...ENCODE(fps),
    outPath,
  ]);
}

export const ASPECT_RESOLUTION: Record<"16:9" | "9:16" | "1:1", [number, number]> = {
  "16:9": [1920, 1080],
  "9:16": [1080, 1920],
  "1:1": [1080, 1080],
};

export interface KaraokeWord {
  text: string;
  /** Estimated speaking duration in seconds (proportional, not real ASR timing). */
  durationSec: number;
}

export interface KaraokeLine {
  start: number;
  end: number;
  words: KaraokeWord[];
  /** The same line in another language, shown under it. */
  second?: string;
  /** What stands between two words; "" for Japanese. */
  glue?: string;
}

function formatAssTime(seconds: number): string {
  const cs = Math.max(0, Math.round(seconds * 100));
  const hours = Math.floor(cs / 360000);
  const minutes = Math.floor((cs % 360000) / 6000);
  const secs = Math.floor((cs % 6000) / 100);
  const centis = cs % 100;
  const pad = (v: number, w = 2) => String(v).padStart(w, "0");
  return `${hours}:${pad(minutes)}:${pad(secs)}.${pad(centis)}`;
}

/** ASS Dialogue text is a single line — strip anything that would break the
 *  format (literal braces open override blocks, backslashes start tags). */
function escapeAssText(text: string): string {
  return text.replace(/[{}\\]/g, "");
}

/**
 * Builds a karaoke-style .ass subtitle: one Dialogue line per caption chunk,
 * each word wrapped in a `\k` hard-karaoke tag so libass sweeps it from the
 * "not yet spoken" to the "spoken" color at its estimated time — burned via
 * ffmpeg's `ass` filter (not `subtitles`+force_style, which only applies
 * uniform styling and can't carry per-word timing tags).
 */
export function buildKaraokeAss(lines: KaraokeLine[], aspect: "16:9" | "9:16" | "1:1"): string {
  const [w, h] = ASPECT_RESOLUTION[aspect];
  const fontSize = Math.round(h * 0.026);
  const marginV = Math.round(h * 0.05);
  const header = [
    "[Script Info]",
    "ScriptType: v4.00+",
    `PlayResX: ${w}`,
    `PlayResY: ${h}`,
    "ScaledBorderAndShadow: yes",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    // PrimaryColour = already-spoken (stays highlighted after \k sweeps past it), yellow.
    // SecondaryColour = not-yet-spoken (default resting color), white.
    `Style: Caption,Arial,${fontSize},&H0000FFFF,&H00FFFFFF,&H00000000,&H64000000,-1,0,0,0,100,100,0,0,1,2,1,2,80,80,${marginV},1`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  ].join("\n");

  const events = lines.map((line) => {
    const text = line.words
      .map((word) => `{\\k${Math.max(1, Math.round(word.durationSec * 100))}}${escapeAssText(word.text)}`)
      .join(line.glue ?? " ") + (line.second ? `\\N{\\k0\\1c&HFFFFFF&\\fs${Math.round(fontSize * 0.86)}}${escapeAssText(line.second)}` : "");
    return `Dialogue: 0,${formatAssTime(line.start)},${formatAssTime(line.end)},Caption,,0,0,0,,${text}`;
  }).join("\n");

  return `${header}\n${events}\n`;
}

export type CameraMove = "still" | "in" | "right" | "left" | "up" | "down";
/** How the pictures of a Story move (parts_json.imageMotion). "" = they stay still. */
export type ImageMotion = "" | "in" | "mix";
export const cleanImageMotion = (value: unknown): ImageMotion => (value === "in" || value === "mix" ? value : "");
export function movesFor(motion: ImageMotion, texts: string[]): CameraMove[] {
  return motion === "mix" ? cameraMovesFor(texts) : texts.map(() => (motion === "in" ? "in" : "still"));
}
/** One gentle camera move per scene, taken from its text: stable when the
 *  same video is rendered again, different from video to video, and never
 *  the same as the scene before. No zooming out (tiring next to zoom in). */
export function cameraMovesFor(texts: string[]): CameraMove[] {
  const all: CameraMove[] = ["in", "right", "left", "up", "down"];
  const moves: CameraMove[] = [];
  for (const text of texts) {
    let hash = 7;
    for (const ch of text) hash = (hash * 31 + ch.codePointAt(0)!) >>> 0;
    const choices = all.filter((m) => m !== moves[moves.length - 1]);
    moves.push(choices[hash % choices.length]);
  }
  return moves;
}

/**
 * Turn a static image into a narration-length clip with a slow Ken Burns
 * zoom (the same treatment scene visuals get when no real footage/AI-drawn
 * template is assigned — see the image branch in template-pipeline.ts).
 */
export async function imageToKenBurnsClip(
  inPath: string,
  targetSec: number,
  outPath: string,
  aspect: "16:9" | "9:16" | "1:1" = "9:16",
  fps = 30,
  move?: CameraMove,
): Promise<void> {
  const target = Math.max(0.1, targetSec);
  const [w, h] = ASPECT_RESOLUTION[aspect];
  const frames = Math.max(1, Math.round(target * fps));
  if (move === "still") {
    await run(FFMPEG_BIN, ["-y", "-framerate", String(fps), "-loop", "1", "-i", inPath, "-frames:v", String(frames), "-vf", aspectFilter(aspect), ...ENCODE(fps), outPath]);
    return;
  }
  // Gentle zoom-in (up to ~1.12x by the end) — subtle enough not to feel
  // like a slideshow gimmick over several seconds of narration.
  const p = `(on/${frames})`;
  const [midX, midY] = ["(iw-iw/zoom)/2", "(ih-ih/zoom)/2"];
  const pan: Record<Exclude<CameraMove, "still">, string> = {
    in: `z='min(zoom+0.0008,1.12)':x='${midX}':y='${midY}'`,
    right: `z='1.1':x='(iw-iw/zoom)*${p}':y='${midY}'`,
    left: `z='1.1':x='(iw-iw/zoom)*(1-${p})':y='${midY}'`,
    down: `z='1.1':x='${midX}':y='(ih-ih/zoom)*${p}'`,
    up: `z='1.1':x='${midX}':y='(ih-ih/zoom)*(1-${p})'`,
  };
  const zoompan = `zoompan=${move ? pan[move] : "z='min(zoom+0.0008,1.12)'"}:d=${frames}:s=${w}x${h}:fps=${fps}`;
  await run(FFMPEG_BIN, [
    "-y",
    "-loop", "1",
    "-i", inPath,
    "-t", target.toFixed(3),
    "-vf", `${aspectFilter(aspect)},${zoompan}`,
    ...ENCODE(fps),
    outPath,
  ]);
}

/** Concatenate uniformly-encoded clips into one silent video (stream copy). */
export async function concatVideos(clipPaths: string[], outPath: string): Promise<void> {
  if (clipPaths.length === 0) throw new Error("concatVideos: empty clipPaths");
  const tmp = await mkdtemp(join(tmpdir(), "vconcat-"));
  try {
    const listFile = join(tmp, "list.txt");
    // Absolute paths: the concat demuxer resolves `file '...'` relative to the
    // list file's directory (the temp dir), not the process cwd.
    const body = clipPaths
      .map((p) => `file '${resolve(p).replace(/'/g, "'\\''")}'`)
      .join("\n");
    await writeFile(listFile, body, "utf8");
    await run(FFMPEG_BIN, ["-y", "-f", "concat", "-safe", "0", "-i", listFile, "-c", "copy", outPath]);
  } finally {
    await rm(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {}); // a locked temp file must not fail a finished job
  }
}

/** Seconds each scene must be drawn past its own end for the transition into
 *  the next one; `into` is the index of that next scene. */
export function transitionTailSec(setting: string, into: number, nextSec: number, fps: number): number {
  const name = transitionInto(setting, into);
  return name ? transitionFrames(Math.floor(nextSec * fps), name) / fps : 0;
}

/**
 * Joins scenes with a transition at every cut. `clipPaths[i]` runs on past
 * `sceneSec[i]` (see transitionTailSec). Every scene is encoded again at its
 * exact place in frames, with the end of the scene before fading out on top, so
 * the total is as long as the scenes add up to. Finished pieces are then
 * joined without another encode.
 */
export async function concatWithTransitions(
  clipPaths: string[], sceneSec: number[], setting: string, outPath: string, fps = 30, onScene?: (done: number, total: number) => void,
): Promise<void> {
  const marks = sceneSec.reduce<number[]>((list, sec) => [...list, list[list.length - 1] + sec], [0]).map((sec) => Math.round(sec * fps));
  const tmp = await mkdtemp(join(tmpdir(), "vtrans-"));
  try {
    const pieces = clipPaths.map((_, i) => join(tmp, `s${i}.mp4`));
    let next = 0, done = 0;
    const worker = async () => {
      for (let i = next++; i < clipPaths.length; i = next++) {
        const frames = marks[i + 1] - marks[i], name = transitionInto(setting, i), lap = name ? transitionFrames(frames, name) : 0;
        // A scene drawn too short holds its last picture.
        const fill = (from: number, count: number) => `fps=${fps},tpad=stop_mode=clone:stop_duration=${Math.ceil((from + count) / fps) + 1},trim=start_frame=${from}:end_frame=${from + count},setpts=PTS-STARTPTS,format=yuv420p,setsar=1`;
        const graph = lap
          ? `[0:v]${fill(0, frames)}[this];[1:v]${fill(marks[i] - marks[i - 1], lap)}[last];${transitionFilter(name, "[last]", "[this]", lap, fps, "[v]")}`
          : `[0:v]${fill(0, frames)}[v]`;
        await run(FFMPEG_BIN, ["-y", "-i", clipPaths[i], ...(lap ? ["-i", clipPaths[i - 1]] : []), "-filter_complex", graph, "-map", "[v]", "-frames:v", String(frames),
          "-an", "-c:v", "libx264", "-preset", "fast", "-crf", "17", "-pix_fmt", "yuv420p", "-r", String(fps), pieces[i]]);
        onScene?.(++done, clipPaths.length);
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    await concatVideos(pieces, outPath);
  } finally {
    await rm(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {}); // a locked temp file must not fail a finished job
  }
}

/**
 * Mux an audio track onto a silent video. The video length wins (no -shortest),
 * so an outro visual hold past the end of narration is preserved as silent tail.
 */
export interface SubtitleStyleInput {
  fontFamily?: string;
  fontSizePx?: number;
  color?: string;
  bgColor?: string;
  strokeWidth?: number;
  strokeColor?: string;
}

function parseColourParts(input?: string): { r: number; g: number; b: number; a: number } {
  const fallback = { r: 255, g: 255, b: 255, a: 1 };
  if (!input) return fallback;
  const s = input.trim();
  const hex = s.match(/^#([0-9a-f]{6})$/i);
  if (hex) {
    const n = parseInt(hex[1], 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255, a: 1 };
  }
  const rgba = s.match(/^rgba?\(([^)]+)\)$/i);
  if (rgba) {
    const parts = rgba[1].split(",").map((x) => Number(x.trim()));
    if (parts.length >= 3) return { r: parts[0] || 0, g: parts[1] || 0, b: parts[2] || 0, a: parts.length >= 4 ? Math.min(1, Math.max(0, parts[3])) : 1 };
  }
  return fallback;
}

function toAssColour(input: string | undefined, alphaOverride?: number): string {
  const { r, g, b, a } = parseColourParts(input);
  const alpha = Math.round((1 - (alphaOverride ?? a)) * 255);
  const h2 = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0").toUpperCase();
  return `&H${h2(alpha)}${h2(b)}${h2(g)}${h2(r)}&`;
}

/** Filter that brings the finished 1080p picture down to a smaller short side
 *  (720); "" at 1080. Everything is laid out at 1080p, so text and positions
 *  stay the same in both sizes. */
export function shrinkFilter(aspect: "16:9" | "9:16" | "1:1", shortSide = 1080): string {
  if (shortSide >= 1080) return "";
  const [w, h] = ASPECT_RESOLUTION[aspect].map((v) => Math.round((v * shortSide) / 1080 / 2) * 2);
  return `scale=${w}:${h}:flags=lanczos`;
}

export async function muxAudioOntoVideo(
  videoPath: string,
  audioPath: string,
  outPath: string,
  subtitlePath?: string,
  aspect: "16:9" | "9:16" | "1:1" = "9:16",
  subtitleStyle?: SubtitleStyleInput,
  onSec?: (sec: number) => void,
  shortSide = 1080,
): Promise<void> {
  const shrink = shrinkFilter(aspect, shortSide), after = shrink ? `,${shrink}` : "";
  const args = [
    "-y",
    "-i", videoPath,
    "-i", audioPath,
    "-map", "0:v:0",
    "-map", "1:a:0",
    "-c:a", "aac",
    "-b:a", "192k",
  ];

  if (subtitlePath && subtitlePath.toLowerCase().endsWith(".ass")) {
    // A real .ass file (see buildKaraokeAss) already carries its own
    // PlayResX/PlayResY and per-word \k karaoke timing — burn it as-is via
    // the `ass` filter rather than `subtitles`+force_style, which only
    // applies one uniform style and can't carry per-word override tags (it
    // converts SRT text through libass's own auto-styling, discarding any
    // control codes typed into the plain text).
    const escapedSubtitle = resolve(subtitlePath).replace(/\\/g, "/").replace(/:/g, "\\:");
    args.push("-vf", `ass='${escapedSubtitle}'${after}`, "-c:v", "libx264", "-preset", "veryfast", "-crf", "23");
  } else if (subtitlePath) {
    // Plain .srt carries no resolution info, so libass's SRT->ASS conversion
    // falls back to an internal default reference size unless told the real
    // frame size via `original_size` — without it, FontSize is computed
    // against that (much smaller) default and comes out several times too
    // large on our actual 1080x1920/1920x1080 output, burying the frame.
    const [w, h] = ASPECT_RESOLUTION[aspect];
    const escapedSubtitle = resolve(subtitlePath).replace(/\\/g, "/").replace(/:/g, "\\:");
    // The preview's canonical frame height is 660px (the bounded preview
    // wrap) — Inspector subtitle sizes are CSS px at that scale, so render
    // sizes scale by h/660 to look the same in the exported video.
    const scale = h / 660;
    let forceStyle: string;
    if (subtitleStyle) {
      const fontName = (subtitleStyle.fontFamily || "Arial").split(",")[0].replace(/["']/g, "").trim() || "Arial";
      const fontSize = Math.max(10, Math.round((subtitleStyle.fontSizePx || 16) * scale));
      const bg = parseColourParts(subtitleStyle.bgColor);
      const useBox = bg.a > 0.02;
      const primary = toAssColour(subtitleStyle.color || "#ffffff", 1);
      const back = toAssColour(subtitleStyle.bgColor, bg.a);
      const outlineColour = toAssColour(subtitleStyle.strokeColor || "#000000", 1);
      const outline = useBox ? 0 : Math.max(0, Math.round((subtitleStyle.strokeWidth ?? 2) * scale * 10) / 10);
      const shadow = useBox ? 0 : 1;
      // MarginV stays at the long-proven 60: in libass's SRT script space a
      // larger MarginV throws the text far up the frame (verified by frame
      // extraction), so the preview's drag offset is not mapped onto it.
      forceStyle = `FontName=${fontName},FontSize=${fontSize},PrimaryColour=${primary},OutlineColour=${outlineColour},BackColour=${back},BorderStyle=${useBox ? 3 : 1},Outline=${outline},Shadow=${shadow},Alignment=2,MarginV=60`;
    } else {
      const fontSize = Math.round(h * 0.032);
      forceStyle = `FontName=Arial,FontSize=${fontSize},PrimaryColour=&H00FFFFFF&,OutlineColour=&H80000000&,BorderStyle=1,Outline=2,Shadow=1,Alignment=2,MarginV=60`;
    }
    args.push(
      "-vf",
      `subtitles='${escapedSubtitle}':original_size=${w}x${h}:force_style='${forceStyle}'${after}`,
      "-c:v", "libx264",
      "-preset", "veryfast",
      "-crf", "23",
    );
  } else if (shrink) {
    args.push("-vf", shrink, "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p");
  } else {
    args.push("-c:v", "copy");
  }

  // Written under another name first: a run the PC cuts off must not leave a
  // broken file that looks like the finished video.
  const part = outPath.replace(/\.mp4$/i, "") + ".part.mp4";
  args.push(part);
  await run(FFMPEG_BIN, args, onSec);
  await rename(part, outPath);
}
