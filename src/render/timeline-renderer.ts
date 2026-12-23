import { spawn } from "node:child_process";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { FFMPEG_BIN } from "../utils/binaries.js";
import { concatVideos, muxAudioOntoVideo, shrinkFilter } from "./video-tools.js";
import { loadTimelineFx, type ClipState, type MotionPart } from "./timeline-fx.js";
import { buildTimelineAss } from "./timeline-text.js";
import { warpAudioFile } from "./warp-audio.js";
import { listTracks, listClips, getAsset, type TimelineClipRecord, type TimelineTrackRecord, type AssetRecord } from "../storage/db.js";

const RENDER_FPS = 30;

function run(cmd: string, args: string[], cwd?: string): Promise<string> {
  return new Promise((done, reject) => {
    const proc = spawn(cmd, args, { windowsHide: true, cwd });
    let out = "", err = "";
    proc.stdout.on("data", (d) => (out += d.toString()));
    proc.stderr.on("data", (d) => (err += d.toString()));
    proc.on("close", (code) =>
      code === 0 ? done(out) : reject(new Error(`${cmd} failed (exit ${code}): ${err.slice(-1500)}`)),
    );
    proc.on("error", reject);
  });
}

function canvasSize(aspect: "16:9" | "9:16" | "1:1"): [number, number] {
  if (aspect === "16:9") return [1920, 1080];
  if (aspect === "1:1") return [1080, 1080];
  return [1080, 1920];
}

function formatSrtTime(seconds: number): string {
  const totalMillis = Math.max(0, Math.round(seconds * 1000));
  const hours = Math.floor(totalMillis / 3600000);
  const minutes = Math.floor((totalMillis % 3600000) / 60000);
  const wholeSeconds = Math.floor((totalMillis % 60000) / 1000);
  const millis = totalMillis % 1000;
  const pad = (value: number, width = 2) => String(value).padStart(width, "0");
  return `${pad(hours)}:${pad(minutes)}:${pad(wholeSeconds)},${pad(millis, 3)}`;
}

function clampSpeed(speed: number): number {
  if (!speed || Number.isNaN(speed)) return 1;
  return Math.min(4, Math.max(0.25, speed));
}

export interface ResolveAssetPath {
  /** With a clip: the file for its picture, which may be a steadied copy. */
  (asset: AssetRecord, clip?: TimelineClipRecord): Promise<string>;
}

export interface TimelineRenderResult {
  outputDir: string;
  videoPath: string;
  audioPath: string;
  subtitlePath: string | null;
  durationSec: number;
}

/**
 * Renders a project's real multi-track timeline (timeline_tracks/timeline_clips)
 * to a single MP4. Video clips are laid down first, overlay clips above them
 * (same stacking as the editor preview), then text and subtitles from one .ass
 * file; Voice/Music/SFX clips are delayed to their start_time and mixed. What
 * each filter, effect, transition and animation looks like is defined in
 * public/assets/timeline-fx.js, shared with the preview.
 */
export async function renderProjectTimeline(
  projectId: string,
  outputDir: string,
  aspect: "16:9" | "9:16" | "1:1" = "9:16",
  resolveAssetPath: ResolveAssetPath = async (asset) => asset.file_path,
  onProgress?: (step: string, progress: number) => void,
  subtitles: { mode?: "none" | "vi" | "both"; translate?: (lines: string[]) => Promise<string[]> } = {},
  shortSide = 1080,
): Promise<TimelineRenderResult> {
  const shrink = shrinkFilter(aspect, shortSide);
  await mkdir(outputDir, { recursive: true });
  // Neighbouring pieces of a long timeline ask for the same files at once.
  const opened = new Map<string, Promise<string>>(), openFile = resolveAssetPath;
  resolveAssetPath = (asset, clip) => {
    const key = `${asset.id}|${clip?.fx_json ?? ""}`;
    if (!opened.has(key)) opened.set(key, openFile(asset, clip));
    return opened.get(key)!;
  };
  const report = (step: string, progress: number) => onProgress?.(step, progress);

  const tracks = listTracks(projectId);
  const clips = listClips(projectId);
  const trackById = new Map<string, TimelineTrackRecord>(tracks.map((t) => [t.id, t]));
  const activeClips = clips.filter((c) => {
    const track = trackById.get(c.track_id);
    return track && !track.muted;
  });

  const durationSec = Math.max(0.5, activeClips.reduce((max, c) => Math.max(max, c.start_time + c.duration), 0.5));
  const [width, height] = canvasSize(aspect);

  const byType = (type: string) => activeClips.filter((c) => trackById.get(c.track_id)?.track_type === type);
  // Stacking: every overlay sits above every main-track clip, whatever their
  // start times; within a type, tracks keep their order on the timeline.
  const trackOrder = new Map(tracks.map((t, i) => [t.id, i]));
  const stacked = (type: string) => byType(type)
    .filter((c) => c.source_asset_id)
    .sort((a, b) => (trackOrder.get(a.track_id)! - trackOrder.get(b.track_id)!) || a.start_time - b.start_time);
  const visualClips = [...stacked("video"), ...stacked("overlay")];
  const textClips = byType("text").sort((a, b) => a.start_time - b.start_time);
  const subtitleClips = byType("subtitle").sort((a, b) => a.start_time - b.start_time);
  const transitionClips = byType("transition");
  const fx = await loadTimelineFx();
  const audioClips = [...byType("voice"), ...byType("music"), ...byType("sfx"), ...visualClips.filter((c) => fx.soundOn(c, byType("voice").length > 0))].filter((c) => c.source_asset_id);

  const lineOf = (c: TimelineClipRecord) => (c.text_content || c.label || "").replace(/\s+/g, " ").trim();
  let printed = subtitles.mode === "none" ? [] : subtitleClips;
  if (subtitles.mode === "both" && subtitles.translate && subtitleClips.length) {
    report("Đang dịch phụ đề sang tiếng Anh", 6);
    const second = await subtitles.translate(subtitleClips.map(lineOf));
    printed = subtitleClips.map((c, i) => ({ ...c, text_content: `${lineOf(c)}\n${second[i]}` }));
  }
  report("Ghép video/overlay/text", 10);
  const silentVideoPath = join(outputDir, "timeline-silent.mp4");
  const flyers = [...visualClips.flatMap((c) => fx.sprites(c, 0, width, height)), ...fx.lightSprites(fx.pairTransitions(visualClips, transitionClips), width, height)];
  const ass = textClips.length || printed.length || flyers.length
    ? buildTimelineAss(fx, textClips, printed, tracks.find((t) => t.track_type === "subtitle" && !t.muted), width, height, RENDER_FPS, flyers)
    : "";
  const overlayIds = new Set(byType("overlay").map((c) => c.id));
  const cuts = timelineCuts(visualClips, durationSec);
  if (cuts.length === 2) {
    await renderVisualComposite(visualClips, transitionClips, width, height, durationSec, silentVideoPath, resolve(outputDir), ass, resolveAssetPath, overlayIds, undefined, shrink);
  } else {
    // A long timeline is drawn in pieces: one ffmpeg with 150 pictures needs
    // more memory and a longer command line than Windows gives it.
    const files: string[] = [];
    let next = 0, done = 0;
    const worker = async () => {
      for (let i = next++; i < cuts.length - 1; i = next++) {
        const from = cuts[i] / RENDER_FPS, frames = cuts[i + 1] - cuts[i], to = cuts[i + 1] / RENDER_FPS;
        const dir = resolve(outputDir, `part-${i}`);
        await mkdir(dir, { recursive: true });
        files[i] = join(dir, "part.mp4");
        // Clips and transitions just outside are kept so they pair up as in the whole.
        const near = visualClips.filter((c) => c.start_time < to + 3 && c.start_time + c.duration > from - 3);
        const moves = transitionClips.filter((c) => { const mid = c.start_time + c.duration / 2; return mid > from - 2.2 && mid < to + 2.2; });
        const shift = (c: TimelineClipRecord) => ({ ...c, start_time: c.start_time - from });
        await renderVisualComposite(near.map(shift), moves.map(shift), width, height, frames / RENDER_FPS, files[i], dir, ass, resolveAssetPath, overlayIds, { from, frames }, shrink);
        done++;
        report(`Dựng hình đoạn ${done}/${cuts.length - 1}`, 10 + Math.round((done / (cuts.length - 1)) * 44));
      }
    };
    await Promise.all([worker(), worker()]);
    await concatVideos(files, silentVideoPath);
    for (let i = 0; i < files.length; i++) await rm(resolve(outputDir, `part-${i}`), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
  }

  report("Trộn voice/nhạc/SFX", 55);
  const audioPath = join(outputDir, "voice.mp3");
  if (audioClips.length > 0) {
    await mixTimelineAudio(audioClips, durationSec, audioPath, resolveAssetPath, new Set(byType("voice").map((c) => c.id)));
  } else {
    await run(FFMPEG_BIN, ["-y", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono", "-t", durationSec.toFixed(3), "-c:a", "libmp3lame", "-b:a", "192k", audioPath]);
  }

  let subtitlePath: string | null = null;
  if (subtitleClips.length > 0) {
    report("Tạo subtitle", 75);
    const subDir = join(outputDir, "subtitles");
    await mkdir(subDir, { recursive: true });
    subtitlePath = join(subDir, "subtitle.srt");
    const body = subtitleClips
      .map((c, i) => [String(i + 1), `${formatSrtTime(c.start_time)} --> ${formatSrtTime(c.start_time + c.duration)}`, (c.text_content || c.label || "").replace(/\s+/g, " ").trim()].join("\n"))
      .join("\n\n");
    await writeFile(subtitlePath, `${body}\n`, "utf8");
  }

  report("Ghép video + audio + subtitle", 90);
  const videoPath = join(outputDir, "video.mp4");
  // Text and subtitles are already in the picture, so the video is copied.
  await muxAudioOntoVideo(silentVideoPath, audioPath, videoPath, undefined, aspect);

  report("Hoàn tất", 100);
  return { outputDir, videoPath, audioPath, subtitlePath, durationSec };
}

/** Frames at which a long timeline is split for drawing, first and last
 *  included. A split falls inside a clip, away from its transitions. */
export function timelineCuts(clips: Array<Pick<TimelineClipRecord, "start_time" | "duration">>, durationSec: number, perPiece = 10): number[] {
  const end = Math.max(1, Math.round(durationSec * RENDER_FPS)), cuts = [0];
  if (clips.length > perPiece * 1.5) {
    const sorted = [...clips].sort((a, b) => a.start_time - b.start_time);
    for (let i = perPiece; i < sorted.length - perPiece / 2; i += perPiece) {
      const at = Math.round((sorted[i].start_time + sorted[i].duration * 0.6) * RENDER_FPS);
      if (at > cuts[cuts.length - 1] + RENDER_FPS && at < end - RENDER_FPS) cuts.push(at);
    }
  }
  return [...cuts, end];
}

/** Piecewise-linear ffmpeg expression (variable t = timeline seconds) for one
 *  value of one motion part; null when the part never touches that value. */
function partExpr(part: MotionPart, key: keyof ClipState, neutral: number, at: (p: MotionPart, t: number) => Partial<ClipState>): string | null {
  const span = part.kind === "loop" ? part.sec : part.b - part.a;
  const steps = part.lin ? 1 : part.kind === "loop" ? 24 : Math.min(24, Math.max(8, Math.ceil(span * 20)));
  const knots = part.knots ?? Array.from({ length: steps + 1 }, (_, i) => i / steps), count = knots.length - 1;
  // The last sample of a loop is its end, not its wrapped-around start.
  const values = knots.map((u) => (part.kind === "loop" || part.knots ? part.f(u) : at(part, part.a + span * u))[key] ?? neutral);
  if (values.every((v) => Math.abs(v - neutral) < 1e-5)) return null;
  const n = (v: number) => String(Math.round(v * 1e5) / 1e5);
  const clock = part.kind === "loop" ? `mod(t-${n(part.a)},${n(span)})` : `clip(t-${n(part.a)},0,${n(span)})`;
  const segments = values.slice(0, -1).map((v, i) => {
    const t0 = knots[i] * span, t1 = knots[i + 1] * span, slope = (values[i + 1] - v) / Math.max(1e-5, t1 - t0);
    const body = `(${n(v)}+(${n(slope)})*(${clock}-${n(t0)}))`;
    const open = i === 0 ? "" : `gte(${clock},${n(t0)})*`;
    const shut = i === count - 1 ? "" : `lt(${clock},${n(t1)})*`;
    return `${open}${shut}${body}`;
  });
  return `(${segments.join("+")})`;
}

async function renderVisualComposite(
  visualClips: TimelineClipRecord[],
  transitionClips: TimelineClipRecord[],
  width: number,
  height: number,
  durationSec: number,
  outPath: string,
  workDir: string,
  ass: string,
  resolveAssetPath: ResolveAssetPath,
  overlayClipIds: Set<string> = new Set(),
  /** One piece of a longer timeline: clip times are counted from `from`, so
   *  clips already running have a start below zero. */
  piece?: { from: number; frames: number },
  /** Last filter, for a video smaller than it was laid out. */
  shrink = "",
): Promise<void> {
  const tl = await loadTimelineFx();
  // Sizes in timeline-fx.js are for a short side of 1080.
  const unit = Math.min(width, height) / 1080;
  const ffArgs: string[] = ["-y", "-f", "lavfi", "-i", `color=c=black:s=${width}x${height}:d=${durationSec.toFixed(3)}:r=${RENDER_FPS}`];
  const filterParts: string[] = [];
  let base = "[0:v]";
  let inputIdx = 1;
  const transitions = tl.pairTransitions(visualClips, transitionClips);
  const luts = new Map<string, string>();
  const lutFile = async (stages: Parameters<typeof tl.applyColor>[0]) => {
    const key = JSON.stringify(stages);
    const known = luts.get(key);
    if (known) return known;
    const size = 33;
    const rows: string[] = [`LUT_3D_SIZE ${size}`];
    for (let b = 0; b < size; b++) for (let g = 0; g < size; g++) for (let r = 0; r < size; r++) {
      rows.push(tl.applyColor(stages, r / (size - 1), g / (size - 1), b / (size - 1)).map((v) => v.toFixed(5)).join(" "));
    }
    const name = `timeline-color-${luts.size}.cube`;
    await writeFile(join(workDir, name), `${rows.join("\n")}\n`, "utf8");
    luts.set(key, name);
    return name;
  };

  for (const clip of visualClips) {
    const asset = clip.source_asset_id ? getAsset(clip.source_asset_id) : undefined;
    if (!asset || (asset.type !== "video" && asset.type !== "image")) continue;
    const localPath = resolve(await resolveAssetPath(asset, clip));
    const idx = inputIdx++;
    const isGif = asset.type === "image" && localPath.toLowerCase().endsWith(".gif");
    if (isGif) ffArgs.push("-ignore_loop", "0", "-i", localPath);
    else if (asset.type === "image") ffArgs.push("-loop", "1", "-framerate", String(RENDER_FPS), "-i", localPath);
    else ffArgs.push("-i", localPath);

    const label = `v${idx}`;
    const x = tl.extra(clip);
    const look = tl.look(clip);
    const parts = tl.parts(clip, { W: width, H: height, transitions });
    const held = tl.heldFor(clip, transitions);
    const start = clip.start_time;
    const stop = start + clip.duration + held;
    const startExpr = start.toFixed(3);
    const speed = clampSpeed(Number(clip.speed) || 1);
    const trimIn = Math.max(0, Number(clip.trim_in) || 0);
    const sourceSpan = clip.duration * speed;
    const expr = (key: keyof ClipState, neutral: number) => parts.map((p) => partExpr(p, key, neutral, tl.partAt)).filter((v): v is string => v !== null);
    const sum = (key: keyof ClipState) => expr(key, 0);

    // ---- time ----
    // A speed curve says which share of the source has played after each share
    // of the clip; read backwards it gives every source frame its time.
    const map = asset.type !== "image" ? tl.speedMap(clip) : null;
    const ramp = map !== null;
    let setptsExpr = `(PTS-STARTPTS)/${speed}`;
    if (map) {
      const N = map.table.length - 1, f = (v: number) => v.toFixed(6);
      const pieces = map.table.slice(0, -1).map((q, i) => `${i ? `gte(ld(0),${f(q)})*` : ""}${i < N - 1 ? `lt(ld(0),${f(map.table[i + 1])})*` : ""}(${f(i / N)}+(ld(0)-${f(q)})*${f(1 / N / Math.max(1e-6, map.table[i + 1] - q))})`);
      setptsExpr = `(st(0,(PTS-STARTPTS)*TB/${sourceSpan.toFixed(4)})*0+${pieces.join("+")})*${clip.duration.toFixed(4)}/TB`;
    }
    // Reverse buffers the whole trimmed segment in memory, so it is capped.
    const reversed = Boolean(clip.reverse) && asset.type === "video" && sourceSpan <= 60;
    const freeze = Boolean(clip.freeze) && asset.type !== "image";
    // Held under the next clip during a transition: keep playing the source
    // when it goes on, and repeat the last frame when it does not.
    const tail = held > 0 ? `,tpad=stop_mode=clone:stop_duration=${(held + 0.1).toFixed(3)}` : "";
    const extraSpan = held > 0 && !reversed && !ramp ? held * speed : 0;
    let timing: string;
    if (asset.type === "image") timing = `trim=duration=${(clip.duration + held).toFixed(3)},setpts=PTS-STARTPTS+${startExpr}/TB,fps=${RENDER_FPS}`;
    else if (freeze) timing = `trim=${trimIn.toFixed(3)}:${(trimIn + 0.04).toFixed(3)},setpts=PTS-STARTPTS+${startExpr}/TB,fps=${RENDER_FPS},tpad=stop_mode=clone:stop_duration=${(clip.duration + held).toFixed(3)}`;
    else timing = `trim=${trimIn.toFixed(3)}:${(trimIn + sourceSpan + extraSpan).toFixed(3)}${reversed ? ",reverse" : ""},setpts='${setptsExpr}+${startExpr}/TB',fps=${RENDER_FPS}${tail}`;

    const chain: string[] = [timing];
    const crop = x.crop;
    if (crop && (crop.l || crop.r || crop.t || crop.b)) {
      const f = (v: number | undefined) => Math.min(90, Math.max(0, Number(v) || 0)) / 100;
      const w = Math.max(0.05, 1 - f(crop.l) - f(crop.r)), h = Math.max(0.05, 1 - f(crop.t) - f(crop.b));
      chain.push(`crop=iw*${w.toFixed(4)}:ih*${h.toFixed(4)}:iw*${f(crop.l).toFixed(4)}:ih*${f(crop.t).toFixed(4)}`);
    }

    // ---- size: fit once at the largest size the clip reaches, then animate ----
    const staticScale = Math.max(0.05, Number(clip.scale) || 100) / 100;
    const scaleExprs = expr("s", 1);
    let peak = 1;
    if (scaleExprs.length) {
      for (let t = start; t <= stop + 1e-6; t += 1 / 15) peak = Math.max(peak, tl.stateAt(parts, t).s);
      peak = Math.min(3, peak);
    }
    const boxW = Math.max(2, Math.round(width * staticScale * peak));
    const boxH = Math.max(2, Math.round(height * staticScale * peak));
    const px = unit * staticScale * peak;
    chain.push(x.fitCover === 1
      ? `scale=${boxW}:${boxH}:force_original_aspect_ratio=increase,crop=${boxW}:${boxH}`
      : `scale=${boxW}:${boxH}:force_original_aspect_ratio=decrease`, "setsar=1");

    // ---- green screen, before any colour change moves the key colour ----
    const key = tl.keyOf(x);
    if (key) chain.push(`format=yuva444p,chromakey=color=0x${key.hex}:similarity=${key.sim.toFixed(4)}:blend=${key.soft.toFixed(4)}`);

    // ---- look ----
    const colour = look.stages.length ? `,lut3d=file=${await lutFile(look.stages)}` : "";
    if (look.mirror === "hv") {
      chain.push(`format=rgba,crop=iw/2:ih/2:0:0,split[m${idx}a][m${idx}b];[m${idx}b]hflip[m${idx}c];[m${idx}a][m${idx}c]hstack,split[m${idx}d][m${idx}e];[m${idx}e]vflip[m${idx}f];[m${idx}d][m${idx}f]vstack`);
    } else if (look.mirror) {
      const h = look.mirror === "h";
      chain.push(`format=rgba,${h ? "crop=iw/2:ih:0:0" : "crop=iw:ih/2:0:0"},split[m${idx}a][m${idx}b];[m${idx}b]${h ? "hflip" : "vflip"}[m${idx}c];[m${idx}a][m${idx}c]${h ? "hstack" : "vstack"}`);
    }
    if (look.pixel) chain.push(`pixelize=width=${Math.max(2, Math.round(look.pixel * px))}:height=${Math.max(2, Math.round(look.pixel * px))}`);
    chain.push(`format=rgba${colour}`);
    if (look.blur) chain.push(`gblur=sigma=${(look.blur * px).toFixed(2)}`);
    if (look.sharp) chain.push(`unsharp=5:5:${Math.min(3, look.sharp).toFixed(2)}:5:5:0,format=rgba`);
    if (look.glow) {
      chain.push(`format=gbrap,split[g${idx}a][g${idx}b];[g${idx}b]gblur=sigma=${(16 * px).toFixed(2)}[g${idx}c];[g${idx}c][g${idx}a]blend=all_mode=screen:all_opacity=${look.glow.toFixed(3)}:c3_mode=normal:c3_opacity=0,format=rgba`);
    }
    if (look.split) chain.push(`rgbashift=rh=${Math.round(look.split * px)}:bh=${-Math.round(look.split * px)}`);
    if (look.grain) chain.push(`format=gbrap,noise=c0s=${look.grain}:c0f=t+u:c1s=${look.grain}:c1f=t+u:c2s=${look.grain}:c2f=t+u,format=rgba`);
    if (look.scan) {
      const gap = Math.max(3, Math.round(6 * px));
      chain.push(`drawgrid=x=-10:y=0:w=iw*2:h=${gap}:t=${Math.max(1, Math.round(gap / 2.5))}:c=black@${look.scan.toFixed(3)}`);
    }
    if (look.bars) {
      const bar = `ih*${look.bars.toFixed(4)}`;
      chain.push(`drawbox=x=0:y=0:w=iw:h=${bar}:c=black:t=fill,drawbox=x=0:y=ih-${bar}:w=iw:h=${bar}:c=black:t=fill`);
    }
    if (look.vig) {
      // vignette has no alpha format, so the alpha is carried round it.
      chain.push(`split[n${idx}a][n${idx}b];[n${idx}a]alphaextract[n${idx}c];[n${idx}b]format=rgb24,vignette=angle=${look.vig.toFixed(3)}[n${idx}d];[n${idx}d][n${idx}c]alphamerge,format=rgba`);
    }
    if (x.mask?.id) {
      // The mask is drawn at the clip's own proportions, then stretched to the
      // exact size the clip has here and multiplied into its alpha.
      const size = await frameSize(localPath);
      const cw = size[0] * Math.max(0.05, 1 - ((crop?.l ?? 0) + (crop?.r ?? 0)) / 100), ch = size[1] * Math.max(0.05, 1 - ((crop?.t ?? 0) + (crop?.b ?? 0)) / 100);
      const [aw, ah] = x.fitCover === 1 ? [width, height] : [cw, ch];
      const k = 720 / Math.max(aw, ah), mw = Math.max(2, Math.round(aw * k)), mh = Math.max(2, Math.round(ah * k));
      const pixels = tl.maskPixels(x.mask, mw, mh);
      if (pixels) {
        const file = `timeline-mask-${idx}.pgm`;
        await writeFile(join(workDir, file), Buffer.concat([Buffer.from(`P5\n${mw} ${mh}\n255\n`, "latin1"), Buffer.from(pixels)]));
        filterParts.push(`movie=${file},format=gray[mk${idx}]`);
        chain.push(`split[ma${idx}][mb${idx}];[mk${idx}][mb${idx}]scale2ref[mr${idx}][mc${idx}];[mc${idx}]alphaextract,format=gray[md${idx}];[md${idx}][mr${idx}]blend=all_mode=multiply:eof_action=repeat,format=gray[me${idx}];[ma${idx}][me${idx}]alphamerge,format=rgba`);
      }
    }
    const flip = clip.flip === "h" ? "hflip" : clip.flip === "v" ? "vflip" : clip.flip === "hv" ? "hflip,vflip" : "";
    if (flip) chain.push(flip);

    // ---- animated blur and opacity: one command per frame while they move ----
    const opacity = Math.min(1, Math.max(0, Number(clip.opacity ?? 100) / 100));
    const watch = (key: "o" | "b") => parts.filter((p) => partExpr(p, key, key === "o" ? 1 : 0, tl.partAt) !== null);
    const fadeParts = watch("o"), blurParts = watch("b");
    const touched = (list: MotionPart[], t: number) => list.some((p) => p.kind === "loop" || (t >= p.a - 0.05 && t <= p.b + 0.07));
    const motionFile = `timeline-motion-${idx}.txt`;
    const commands: string[] = [];
    for (let f = Math.ceil(start * RENDER_FPS - 1e-6); (fadeParts.length || blurParts.length) && f <= Math.ceil(stop * RENDER_FPS); f++) {
      const t = f / RENDER_FPS;
      if (t < 0) continue;
      const s = tl.stateAt(parts, t);
      const at = Math.max(0, t - 0.01).toFixed(3);
      if (touched(fadeParts, t)) commands.push(`${at} colorchannelmixer@o${idx} aa ${(opacity * s.o).toFixed(4)};`);
      if (touched(blurParts, t)) commands.push(`${at} gblur@b${idx} sigma ${Math.max(0.1, s.b * px).toFixed(2)};`);
    }
    if (commands.length) {
      await writeFile(join(workDir, motionFile), `${commands.join("\n")}\n`, "utf8");
      chain.push(`sendcmd=f=${motionFile}`);
    }
    if (blurParts.length) {
      const when = blurParts.map((p) => (p.kind === "loop" ? "1" : `between(t,${p.a.toFixed(3)},${p.b.toFixed(3)})`)).join("+");
      chain.push(`gblur@b${idx}=sigma=0.1:enable='${when}'`);
    }
    const firstOpacity = (opacity * tl.stateAt(parts, Math.max(0, start)).o).toFixed(4);
    const opacityStep = opacity < 1 || fadeParts.length ? `colorchannelmixer@o${idx}=aa=${firstOpacity}` : "";
    if (opacityStep) chain.push(opacityStep);

    // ---- rotation (the box grows so corners are not cut), then animated size ----
    const turn = Number(clip.rotation) || 0;
    const turnExprs = sum("r");
    if (turn !== 0 || turnExprs.length) {
      chain.push(`rotate=a='(${[String(turn), ...turnExprs].join("+")})*PI/180':ow='hypot(iw,ih)':oh='hypot(iw,ih)':c=black@0`);
    }
    const wide = expr("sx", 1), tall = expr("sy", 1);
    if (scaleExprs.length || wide.length || tall.length) {
      const mult = (list: string[]) => `${[...scaleExprs, ...list, "1"].join("*")}/${peak.toFixed(4)}`;
      chain.push(`scale=w='max(2,iw*${mult(wide)})':h='max(2,ih*${mult(tall)})':eval=frame`);
    }

    // ---- place it ----
    const posX = Math.round(Number(clip.pos_x) || 0);
    const posY = Math.round(Number(clip.pos_y) || 0);
    const xExpr = [`(W-w)/2+${posX}`, ...sum("x").map((e) => `W*${e}`)].join("+");
    const yExpr = [`(H-h)/2+${posY}`, ...sum("y").map((e) => `H*${e}`)].join("+");
    const enable = `enable='between(t,${startExpr},${(stop - 0.001).toFixed(3)})'`;

    // Blurred copy of the same source behind a clip that does not fill the frame.
    let head = `[${idx}:v]`;
    if (clip.bg_blur) {
      filterParts.push(`[${idx}:v]split=2[rawF${idx}][rawB${idx}]`);
      head = `[rawF${idx}]`;
      const fadeBg = opacityStep ? `${commands.length ? `,sendcmd=f=${motionFile}` : ""},${opacityStep}` : "";
      filterParts.push(
        `[rawB${idx}]${timing},scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1,format=rgba${colour},gblur=sigma=${(32 * unit).toFixed(1)}${fadeBg}[bg${idx}]`,
      );
      filterParts.push(`${base}[bg${idx}]overlay=0:0:${enable}[ovbg${idx}]`);
      base = `[ovbg${idx}]`;
    }
    filterParts.push(`${head}${chain.join(",")}[${label}]`);

    const nextLabel = `ov${idx}`;
    const wipeX = sum("wx"), wipeY = sum("wy");
    const shaped = transitions.find((t) => t.b?.id === clip.id && t.type.m);
    // See-through frames that last only as long as the clip, on whole frames.
    const first = Math.floor(start * RENDER_FPS + 1e-6) / RENDER_FPS;
    const clear = `color=c=black@0:s=${width}x${height}:r=${RENDER_FPS}:d=${(stop - first + 0.1).toFixed(3)},format=rgba,setpts=PTS+${first.toFixed(5)}/TB`;
    const blendMode = overlayClipIds.has(clip.id) ? clip.blend_mode || "normal" : "normal";
    if (blendMode !== "normal") {
      // Blend modes: the clip is first composited over a NEUTRAL canvas (black
      // for screen/add/lighten/difference, white for multiply/darken, 50% gray
      // for overlay/softlight/hardlight), where the blend changes nothing, so
      // outside the clip's window the base passes through as it is.
      const neutral = blendMode === "multiply" || blendMode === "darken" ? "white" : blendMode === "overlay" || blendMode === "softlight" || blendMode === "hardlight" ? "0x808080" : "black";
      filterParts.push(`color=c=${neutral}:s=${width}x${height}:r=${RENDER_FPS}:d=${durationSec.toFixed(3)},format=rgba[neut${idx}]`);
      filterParts.push(`[neut${idx}][${label}]overlay=x='${xExpr}':y='${yExpr}':${enable}[nlay${idx}]`);
      filterParts.push(`[nlay${idx}]format=gbrp[nlayf${idx}]`);
      filterParts.push(`${base}format=gbrp[bb${idx}]`);
      filterParts.push(`[bb${idx}][nlayf${idx}]blend=all_mode=${blendMode}:shortest=1[${nextLabel}]`);
    } else if (wipeX.length || wipeY.length) {
      // Wipe: draw the clip in a see-through frame pushed one way and push
      // the frame back the other way; its edge uncovers the clip.
      const sx = wipeX.length ? `(W*(${wipeX.join("+")}))` : "0", sy = wipeY.length ? `(H*(${wipeY.join("+")}))` : "0";
      filterParts.push(`${clear}[wp${idx}]`);
      filterParts.push(`[wp${idx}][${label}]overlay=x='${xExpr}-${sx}':y='${yExpr}-${sy}':format=auto:${enable}[wq${idx}]`);
      filterParts.push(`${base}[wq${idx}]overlay=x='${sx}':y='${sy}':${enable}:eof_action=pass[${nextLabel}]`);
    } else if (shaped) {
      // A wipe with a shape (heart, torn paper...): the clip is drawn in a
      // see-through frame whose alpha is cut by a small film of the shape.
      const mw = Math.round(width / 8) * 2, mh = Math.round(height / 8) * 2, from = Math.floor(shaped.at * RENDER_FPS + 1e-6) / RENDER_FPS;
      const masks: Uint8Array[] = [], rims: Uint8Array[] = [];
      for (let f = 0; ; f++) {
        const u = (from + f / RENDER_FPS - shaped.at) / shaped.d, film = tl.wipePixels(shaped.type, u, mw, mh);
        masks.push(film.mask);
        if (film.grey && film.alpha) { const two = new Uint8Array(mw * mh * 2); for (let i = 0; i < mw * mh; i++) { two[i * 2] = film.grey[i]; two[i * 2 + 1] = film.alpha[i]; } rims.push(two); }
        if (u >= 1) break;
      }
      const film = async (name: string, fmt: string, frames: Uint8Array[]) => {
        await writeFile(join(workDir, name), Buffer.concat(frames));
        ffArgs.push("-f", "rawvideo", "-pix_fmt", fmt, "-video_size", `${mw}x${mh}`, "-framerate", String(RENDER_FPS), "-i", name);
        return inputIdx++;
      };
      const mi = await film(`timeline-wipe-${idx}.gray`, "gray", masks);
      filterParts.push(`${clear}[wp${idx}]`);
      filterParts.push(`[wp${idx}][${label}]overlay=x='${xExpr}':y='${yExpr}':format=auto:${enable},split[wa${idx}][wb${idx}]`);
      filterParts.push(`[${mi}:v]scale=${width}:${height},format=gray,setpts=PTS+${from.toFixed(5)}/TB[wm${idx}]`);
      filterParts.push(`[wb${idx}]alphaextract,format=gray[wc${idx}];[wc${idx}][wm${idx}]blend=all_mode=multiply:eof_action=repeat,format=gray[wd${idx}]`);
      filterParts.push(`[wa${idx}][wd${idx}]alphamerge[we${idx}]`);
      filterParts.push(`${base}[we${idx}]overlay=0:0:${enable}:eof_action=pass[${nextLabel}]`);
      if (rims.length) {
        const ri = await film(`timeline-rim-${idx}.ya8`, "ya8", rims);
        filterParts.push(`[${ri}:v]format=rgba,scale=${width}:${height},setpts=PTS+${from.toFixed(5)}/TB[wr${idx}]`);
        filterParts.push(`[${nextLabel}][wr${idx}]overlay=0:0:eof_action=pass:enable='between(t,${shaped.at.toFixed(3)},${(shaped.at + shaped.d).toFixed(3)})'[ovr${idx}]`);
        base = `[ovr${idx}]`;
        continue;
      }
    } else {
      filterParts.push(`${base}[${label}]overlay=x='${xExpr}':y='${yExpr}':${enable}[${nextLabel}]`);
    }
    base = `[${nextLabel}]`;
  }

  // "Through black" and "white flash": a colour that rises to full at the
  // middle of the transition and falls again.
  transitions.forEach((t, i) => {
    if (!t.type.cover || !t.a || !t.b) return;
    const half = (t.d / 2).toFixed(3);
    filterParts.push(`color=c=${t.type.cover.replace("#", "0x")}:s=${width}x${height}:r=${RENDER_FPS}:d=${t.d.toFixed(3)},format=rgba,fade=t=in:st=0:d=${half}:alpha=1,fade=t=out:st=${half}:d=${half}:alpha=1,setpts=PTS+${t.at.toFixed(3)}/TB[cv${i}]`);
    filterParts.push(`${base}[cv${i}]overlay=0:0:enable='between(t,${t.at.toFixed(3)},${(t.at + t.d).toFixed(3)})'[cw${i}]`);
    base = `[cw${i}]`;
  });

  let last = "format=yuv420p";
  if (ass) {
    await writeFile(join(workDir, "timeline-text.ass"), ass, "utf8");
    // The text is timed for the whole timeline.
    last = piece ? `setpts=PTS+${piece.from.toFixed(5)}/TB,ass=timeline-text.ass,setpts=PTS-STARTPTS,format=yuv420p` : "ass=timeline-text.ass,format=yuv420p";
  }
  filterParts.push(`${base}${last}${shrink ? `,${shrink}` : ""}[vout]`);
  const graph = filterParts.join(";\n");
  // Windows refuses command lines over 32k characters; long timelines pass that.
  if (graph.length > 12000) {
    await writeFile(join(workDir, "timeline-filters.txt"), graph, "utf8");
    ffArgs.push("-filter_complex_script", "timeline-filters.txt");
  } else ffArgs.push("-filter_complex", graph);
  ffArgs.push(
    "-map", "[vout]",
    "-an",
    "-c:v", "libx264",
    "-preset", "medium",
    "-crf", "18",
    "-r", String(RENDER_FPS),
    ...(piece ? ["-frames:v", String(piece.frames)] : ["-t", durationSec.toFixed(3)]),
    resolve(outPath),
  );
  await run(FFMPEG_BIN, ffArgs, workDir);
}

/** Width and height of a picture or video as it is shown (phone videos are
 *  often stored lying down with a rotation note). */
function frameSize(path: string): Promise<[number, number]> {
  return run(FFMPEG_BIN, ["-hide_banner", "-i", path]).then(() => "", (error: Error) => error.message).then((text) => {
    const m = /Stream #.*Video:.*?[ ,](\d{2,5})x(\d{2,5})/.exec(text);
    if (!m) return [1080, 1920] as [number, number];
    const turned = /rotation of -?(90|270)/.test(text);
    return (turned ? [Number(m[2]), Number(m[1])] : [Number(m[1]), Number(m[2])]) as [number, number];
  });
}

/** ffmpeg lists the streams of an input (and exits with an error, as there is
 *  no output): the quickest way to know whether a video has any sound. */
function hasSound(path: string): Promise<boolean> {
  return run(FFMPEG_BIN, ["-hide_banner", "-i", path]).then(() => false, (error: Error) => /Stream #.*Audio:/.test(error.message));
}

function voiceFxSteps(clip: TimelineClipRecord): string {
  switch (clip.voice_fx) {
    case "echo": return "aecho=0.8:0.88:60:0.35,";
    case "deep": return "asetrate=44100*0.85,atempo=1.176,";
    case "chipmunk": return "asetrate=44100*1.28,atempo=0.781,";
    case "radio": return "highpass=f=400,lowpass=f=3400,";
    default: return "";
  }
}

function eqSteps(clip: TimelineClipRecord): string {
  switch (clip.eq_preset) {
    case "bass": return ",bass=g=8:f=120";
    case "treble": return ",treble=g=8:f=3000";
    case "clear": return ",highpass=f=70,equalizer=f=2800:width_type=o:width=1.2:g=5";
    default: return "";
  }
}

async function mixTimelineAudio(
  audioClips: TimelineClipRecord[],
  durationSec: number,
  outPath: string,
  resolveAssetPath: ResolveAssetPath,
  voiceClipIds: Set<string> = new Set(),
): Promise<void> {
  const ffArgs: string[] = ["-y"];
  const filterParts: string[] = [];
  const labels: string[] = [];
  const tl = await loadTimelineFx();
  const entries: Array<{ label: string; isVoice: boolean; duck: boolean }> = [];
  const scratch: string[] = [];
  let idx = 0;

  for (const clip of audioClips) {
    const asset = clip.source_asset_id ? getAsset(clip.source_asset_id) : undefined;
    if (!asset || (asset.type !== "audio" && asset.type !== "video")) continue;
    const localPath = await resolveAssetPath(asset);
    if (asset.type === "video" && !(await hasSound(localPath))) continue;
    const speed = clampSpeed(Number(clip.speed) || 1);
    const trimIn = Math.max(0, Number(clip.trim_in) || 0);
    const sourceSpan = clip.duration * speed;
    const volume = Math.max(0, Number(clip.volume ?? 100) / 100);
    const delayMs = Math.max(0, Math.round(clip.start_time * 1000));
    const label = `a${idx}`;
    const fadeInA = Math.min(clip.duration, Math.max(0, Number(clip.fade_in) || 0));
    const fadeOutA = Math.min(clip.duration, Math.max(0, Number(clip.fade_out) || 0));
    const audioFadeSteps =
      (fadeInA > 0 ? `,afade=t=in:st=0:d=${fadeInA.toFixed(3)}` : "") +
      (fadeOutA > 0 ? `,afade=t=out:st=${(clip.duration - fadeOutA).toFixed(3)}:d=${fadeOutA.toFixed(3)}` : "");
    // Volume keyframes: a linear ramp between the clip's volume_from and
    // volume_to percents, evaluated per frame over the clip's own timeline
    // (t restarts at 0 after asetpts, before the delay is applied).
    const rampStep =
      clip.volume_from >= 0 && clip.volume_to >= 0 && clip.volume_from !== clip.volume_to
        ? `,volume='(${(clip.volume_from / 100).toFixed(3)}+(${(clip.volume_to / 100).toFixed(3)}-${(clip.volume_from / 100).toFixed(3)})*t/${clip.duration.toFixed(3)})':eval=frame`
        : "";
    const cut = `atrim=${trimIn.toFixed(3)}:${(trimIn + sourceSpan).toFixed(3)}${clip.reverse ? ",areverse" : ""},asetpts=PTS-STARTPTS`;
    // Two tempo filters in a row below half speed, as one alone cannot do it.
    let timed = `${cut},${speed < 0.5 ? `atempo=0.5,atempo=${speed * 2}` : `atempo=${speed}`}`;
    const map = tl.speedMap(clip);
    if (map) {
      const raw = `${outPath}.curve${idx}`, form = ["-f", "f32le", "-ar", "44100", "-ac", "2"];
      await run(FFMPEG_BIN, ["-y", "-i", localPath, "-vn", "-af", `${cut},apad=whole_dur=${sourceSpan.toFixed(3)}`, ...form, `${raw}.in`]);
      await warpAudioFile(`${raw}.in`, `${raw}.out`, clip.duration, map.table);
      await rm(`${raw}.in`, { force: true });
      scratch.push(`${raw}.out`);
      ffArgs.push(...form, "-i", `${raw}.out`);
      timed = "anull";
    } else ffArgs.push("-i", localPath);
    filterParts.push(
      `[${idx}:a]${timed},${voiceFxSteps(clip)}` +
        `aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${volume}${rampStep}${audioFadeSteps}` +
        `${clip.denoise ? ",afftdn=nf=-25" : ""}${clip.normalize ? ",loudnorm=I=-16:TP=-1.5:LRA=11,aresample=44100" : ""}${eqSteps(clip)},adelay=${delayMs}|${delayMs}[${label}]`,
    );
    labels.push(`[${label}]`);
    entries.push({ label: `[${label}]`, isVoice: voiceClipIds.has(clip.id), duck: Number(clip.duck) === 1 });
    idx++;
  }

  if (labels.length === 0) {
    await run(FFMPEG_BIN, ["-y", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono", "-t", durationSec.toFixed(3), "-c:a", "libmp3lame", "-b:a", "192k", outPath]);
    return;
  }

  // Ducking: music clips flagged duck=1 are compressed by the voice bus via
  // sidechaincompress, so the music dips under speech and comes back after.
  const voiceLabels = entries.filter((e) => e.isVoice).map((e) => e.label);
  const duckEntries = entries.filter((e) => e.duck && !e.isVoice);
  let finalLabels = entries.map((e) => e.label);
  if (duckEntries.length > 0 && voiceLabels.length > 0) {
    if (voiceLabels.length === 1) filterParts.push(`${voiceLabels[0]}asplit=2[vmix][voicebus]`);
    else filterParts.push(`${voiceLabels.join("")}amix=inputs=${voiceLabels.length}:duration=longest:dropout_transition=0:normalize=0,asplit=2[vmix][voicebus]`);
    // sidechaincompress ends its output when the sidechain ends, so the
    // voice bus is padded with silence to the full timeline duration —
    // otherwise the music (and the mix) would be cut off with the voice.
    filterParts.push(`[voicebus]apad=whole_dur=${durationSec.toFixed(3)}[voicebusp]`);
    let busLabels = ["[voicebusp]"];
    if (duckEntries.length > 1) {
      const splitLabels = duckEntries.map((_, i) => `[vb${i}]`);
      filterParts.push(`[voicebusp]asplit=${duckEntries.length}${splitLabels.join("")}`);
      busLabels = splitLabels;
    }
    const duckedTo = new Map<string, string>();
    duckEntries.forEach((e, i) => {
      const outLabel = `${e.label.slice(1, -1)}d`;
      filterParts.push(`${e.label}${busLabels[i]}sidechaincompress=threshold=0.02:ratio=8:attack=40:release=350:makeup=1[${outLabel}]`);
      duckedTo.set(e.label, `[${outLabel}]`);
    });
    finalLabels = entries.map((e) => (e.isVoice ? "[vmix]" : duckedTo.get(e.label) ?? e.label));
    // [vmix] carries the voice into the final mix exactly once.
    const seen = new Set<string>();
    finalLabels = finalLabels.filter((l) => (l === "[vmix]" ? (seen.has(l) ? false : (seen.add(l), true)) : true));
  }

  if (finalLabels.length === 1) {
    filterParts.push(`${finalLabels[0]}anull[out]`);
  } else {
    filterParts.push(`${finalLabels.join("")}amix=inputs=${finalLabels.length}:duration=longest:dropout_transition=0:normalize=0[out]`);
  }

  ffArgs.push(
    "-filter_complex", filterParts.join(";"),
    "-map", "[out]",
    "-t", durationSec.toFixed(3),
    "-c:a", "libmp3lame",
    "-b:a", "192k",
    "-ar", "44100",
    outPath,
  );
  await run(FFMPEG_BIN, ffArgs).finally(() => Promise.all(scratch.map((f) => rm(f, { force: true }))));
}
