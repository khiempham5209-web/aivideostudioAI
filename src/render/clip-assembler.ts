import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { FFMPEG_BIN, FFPROBE_BIN } from "../utils/binaries.js";
import type { MediaInfo } from "../clip-plan.js";
import { transitionFilter, transitionFrames, transitionInto } from "./scene-transitions.js";

const FPS = 30;
const SIZES: Record<string, [number, number]> = { "9:16": [1080, 1920], "16:9": [1920, 1080], "1:1": [1080, 1080] };

function run(cmd: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const proc = spawn(cmd, args, { windowsHide: true });
    let out = "";
    let err = "";
    proc.stdout.on("data", (c) => (out += c));
    proc.stderr.on("data", (c) => (err = (err + c).slice(-4000)));
    proc.on("error", reject);
    proc.on("close", (code) => (code === 0 ? resolve(out) : reject(new Error(err.trim().split("\n").slice(-3).join(" ") || `exit ${code}`))));
  });
}

/** Size as displayed (phone videos carry a rotation flag), or null. */
export async function probeMedia(file: string): Promise<(MediaInfo & { hasAudio: boolean }) | null> {
  try {
    const data = JSON.parse(await run(FFPROBE_BIN, ["-v", "error", "-show_streams", "-show_format", "-of", "json", file])) as {
      streams?: Array<{ codec_type?: string; width?: number; height?: number; duration?: string; side_data_list?: Array<{ rotation?: number }> }>;
      format?: { duration?: string };
    };
    const video = data.streams?.find((s) => s.codec_type === "video");
    if (!video?.width || !video.height) return null;
    const turned = Math.abs(video.side_data_list?.find((d) => d.rotation)?.rotation ?? 0) % 180 === 90;
    return {
      width: turned ? video.height : video.width,
      height: turned ? video.width : video.height,
      durationSec: Number(video.duration ?? data.format?.duration) || 0,
      hasAudio: Boolean(data.streams?.some((s) => s.codec_type === "audio")),
    };
  } catch {
    return null;
  }
}

/** Joins approved clips in order under one voice. A clip slightly off its
 *  slot is played a little faster/slower; a much longer one is trimmed.
 *  Clip sound stays as quiet ambience, music (optional) is looped lower. */
export async function assembleClips(options: {
  /** continues: same shot as the clip before, so it is always cut straight. */
  clips: Array<{ file: string; start: number; end: number; continues?: boolean }>;
  transition?: string;
  voiceFile: string;
  musicFile?: string | null;
  aspect: string;
  workDir: string;
  outFile: string;
}): Promise<void> {
  const { clips, voiceFile, musicFile, workDir, outFile } = options;
  const [w, h] = SIZES[options.aspect] ?? SIZES["9:16"];
  await mkdir(workDir, { recursive: true });
  const names: string[] = [];
  const sceneFrames = clips.map((c) => Math.round(c.end * FPS) - Math.round(c.start * FPS));
  const into = clips.map((c, i) => (c.continues ? "" : transitionInto(options.transition ?? "", i)));
  for (const [i, clip] of clips.entries()) {
    const media = await probeMedia(clip.file);
    if (!media) throw new Error(`Không đọc được clip ${i + 1}`);
    // Frame counts come from absolute times so rounding never adds up.
    const frames = sceneFrames[i];
    const target = frames / FPS;
    const ratio = (media.durationSec || target) / target;
    const speed = ratio > 1.25 ? 1 : Math.max(0.85, ratio);
    const name = `clip-${i + 1}.mkv`;
    // The frames after this clip's slot, to lie over the start of the next one.
    const after = into[i + 1] ? transitionFrames(sceneFrames[i + 1], into[i + 1]) : 0;
    const before = into[i] ? transitionFrames(frames, into[i]) : 0;
    const tail = (n: number) => join(workDir, `tail-${n}.mkv`);
    await run(FFMPEG_BIN, [
      "-y", "-i", clip.file, "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo", ...(before ? ["-i", tail(i - 1)] : []),
      "-filter_complex",
      `[0:v:0]setpts=(PTS-STARTPTS)/${speed.toFixed(5)},scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},setsar=1,fps=${FPS},tpad=stop_mode=clone:stop_duration=${Math.ceil(target) + 1}${after ? `,split[va][vb];[vb]trim=start_frame=${frames}:end_frame=${frames + after},setpts=PTS-STARTPTS[tail];[va]null` : ""}${before ? `[vm];${transitionFilter(into[i], "[2:v]", "[vm]", before, FPS, "[v]")}` : "[v]"};`
      + (media.hasAudio ? `[0:a:0]asetpts=PTS-STARTPTS,atempo=${speed.toFixed(5)},aresample=48000,aformat=channel_layouts=stereo,apad[a]` : "[1:a]anull[a]"),
      "-map", "[v]", "-map", "[a]", "-frames:v", String(frames), "-t", target.toFixed(5),
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "19", "-pix_fmt", "yuv420p", "-c:a", "pcm_s16le", join(workDir, name),
      ...(after ? ["-map", "[tail]", "-frames:v", String(after), "-c:v", "libx264", "-preset", "veryfast", "-crf", "12", "-pix_fmt", "yuv420p", tail(i)] : []),
    ]);
    names.push(name);
  }
  const list = join(workDir, "list.txt");
  await writeFile(list, names.map((name) => `file '${name}'`).join("\n"), "utf8");
  const total = Math.round(clips[clips.length - 1].end * FPS) / FPS;
  const music = musicFile ? ["-stream_loop", "-1", "-i", musicFile] : [];
  await run(FFMPEG_BIN, [
    "-y", "-f", "concat", "-safe", "0", "-i", list, "-i", voiceFile, ...music,
    "-filter_complex",
    `[0:a]volume=0.18[amb];[1:a]aresample=48000,aformat=channel_layouts=stereo,apad[voice];`
    + (musicFile ? "[2:a]aresample=48000,aformat=channel_layouts=stereo,volume=0.12[mus];" : "")
    + `[voice][amb]${musicFile ? "[mus]" : ""}amix=inputs=${musicFile ? 3 : 2}:duration=longest:normalize=0,alimiter=limit=0.95[a]`,
    "-map", "0:v", "-map", "[a]", "-t", total.toFixed(5), "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", outFile,
  ]);
}
