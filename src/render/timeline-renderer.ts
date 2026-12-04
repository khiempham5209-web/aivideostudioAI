import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { FFMPEG_BIN } from "../utils/binaries.js";
import { muxAudioOntoVideo } from "./video-tools.js";
import { listTracks, listClips, getAsset, type TimelineClipRecord, type TimelineTrackRecord, type AssetRecord } from "../storage/db.js";

const RENDER_FPS = 30;

function run(cmd: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const proc = spawn(cmd, args, { windowsHide: true });
    let out = "", err = "";
    proc.stdout.on("data", (d) => (out += d.toString()));
    proc.stderr.on("data", (d) => (err += d.toString()));
    proc.on("close", (code) =>
      code === 0 ? resolve(out) : reject(new Error(`${cmd} failed (exit ${code}): ${err.slice(-1500)}`)),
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
  return Math.min(2, Math.max(0.5, speed));
}

function escapeDrawtext(text: string): string {
  return String(text || "")
    .replace(/\\/g, "\\\\")
    .replace(/:/g, "\\:")
    .replace(/'/g, "\\'")
    .replace(/%/g, "\\%")
    .replace(/\r?\n/g, " ");
}

export interface ResolveAssetPath {
  (asset: AssetRecord): Promise<string>;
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
 * to a single MP4. Video/Overlay tracks are composited via a chained
 * `overlay` filter graph (each clip time-shifted to its own start_time and
 * gated with `enable=between(t,start,end)`); Text is drawn on top with
 * `drawtext`; Subtitle clips are written to an .srt and burned in via the
 * same subtitle filter used by the scene-based pipeline; Voice/Music/SFX
 * clips are delayed to their start_time and mixed with `amix`.
 */
export async function renderProjectTimeline(
  projectId: string,
  outputDir: string,
  aspect: "16:9" | "9:16" | "1:1" = "9:16",
  resolveAssetPath: ResolveAssetPath = async (asset) => asset.file_path,
  onProgress?: (step: string, progress: number) => void,
): Promise<TimelineRenderResult> {
  await mkdir(outputDir, { recursive: true });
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
  const visualClips = [...byType("video"), ...byType("overlay")]
    .filter((c) => c.source_asset_id)
    .sort((a, b) => a.start_time - b.start_time);
  const textClips = byType("text").sort((a, b) => a.start_time - b.start_time);
  const subtitleClips = byType("subtitle").sort((a, b) => a.start_time - b.start_time);
  const transitionClips = byType("transition");
  const audioClips = [...byType("voice"), ...byType("music"), ...byType("sfx")].filter((c) => c.source_asset_id);

  report("Ghép video/overlay/text", 10);
  const silentVideoPath = join(outputDir, "timeline-silent.mp4");
  await renderVisualComposite(visualClips, textClips, transitionClips, width, height, durationSec, silentVideoPath, resolveAssetPath, new Set(byType("overlay").map((c) => c.id)));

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
  const subtitleTrack = tracks.find((t) => t.track_type === "subtitle");
  await muxAudioOntoVideo(
    silentVideoPath,
    audioPath,
    videoPath,
    subtitlePath ?? undefined,
    aspect,
    subtitlePath && subtitleTrack
      ? {
          fontFamily: subtitleTrack.sub_font_family,
          fontSizePx: subtitleTrack.sub_font_size,
          color: subtitleTrack.sub_color,
          bgColor: subtitleTrack.sub_bg_color,
          strokeWidth: subtitleTrack.sub_stroke_width,
          strokeColor: subtitleTrack.sub_stroke_color,
        }
      : undefined,
  );

  report("Hoàn tất", 100);
  return { outputDir, videoPath, audioPath, subtitlePath, durationSec };
}

const ANIM_FADE_SEC = 0.5;
const TRANSITION_FADE_SEC = 0.5;

/**
 * A transition clip only marks a moment in time (it has no source of its
 * own). We turn it into a real effect on the neighbouring visual clips,
 * by preset (stored in the transition clip's text_content):
 *  - fade: alpha dissolve on both sides (slide/blur also land here as a
 *    fallback for the parts ffmpeg cannot animate per-frame)
 *  - flash: both sides fade through white (a colour fade, not alpha)
 *  - zoom: the incoming clip also scales 115% -> 100% over the window
 *  - slide: the incoming clip also slides in from the right
 *  - spin: the incoming clip also rotates from -0.6 rad to 0
 * Blur has no per-frame sigma in ffmpeg, so it stays a dissolve.
 */
function computeTransitionEffects(
  visualClips: TimelineClipRecord[],
  transitionClips: TimelineClipRecord[],
): {
  fadeIn: Map<string, number>;
  fadeOut: Map<string, number>;
  whiteIn: Set<string>;
  whiteOut: Set<string>;
  zoomIn: Set<string>;
  slideIn: Set<string>;
  spinIn: Set<string>;
} {
  const fadeIn = new Map<string, number>();
  const fadeOut = new Map<string, number>();
  const whiteIn = new Set<string>();
  const whiteOut = new Set<string>();
  const zoomIn = new Set<string>();
  const slideIn = new Set<string>();
  const spinIn = new Set<string>();
  for (const t of transitionClips) {
    let bestOut: TimelineClipRecord | null = null;
    let bestOutDelta = Infinity;
    let bestIn: TimelineClipRecord | null = null;
    let bestInDelta = Infinity;
    for (const clip of visualClips) {
      const endDelta = Math.abs(clip.start_time + clip.duration - t.start_time);
      if (endDelta <= 1.0 && endDelta < bestOutDelta) {
        bestOut = clip;
        bestOutDelta = endDelta;
      }
      const startDelta = Math.abs(clip.start_time - t.start_time);
      if (startDelta <= 1.0 && startDelta < bestInDelta) {
        bestIn = clip;
        bestInDelta = startDelta;
      }
    }
    if (!bestOut && !bestIn) continue;
    if (bestOut) fadeOut.set(bestOut.id, TRANSITION_FADE_SEC);
    if (bestIn) fadeIn.set(bestIn.id, TRANSITION_FADE_SEC);
    const preset = (t.text_content || "fade").toLowerCase();
    if (preset === "flash") {
      if (bestOut) whiteOut.add(bestOut.id);
      if (bestIn) whiteIn.add(bestIn.id);
    } else if (preset === "zoom" && bestIn) {
      zoomIn.add(bestIn.id);
    } else if (preset === "slide" && bestIn) {
      slideIn.add(bestIn.id);
    } else if (preset === "spin" && bestIn) {
      spinIn.add(bestIn.id);
    }
  }
  return { fadeIn, fadeOut, whiteIn, whiteOut, zoomIn, slideIn, spinIn };
}

async function renderVisualComposite(
  visualClips: TimelineClipRecord[],
  textClips: TimelineClipRecord[],
  transitionClips: TimelineClipRecord[],
  width: number,
  height: number,
  durationSec: number,
  outPath: string,
  resolveAssetPath: ResolveAssetPath,
  overlayClipIds: Set<string> = new Set(),
): Promise<void> {
  const ffArgs: string[] = ["-y", "-f", "lavfi", "-i", `color=c=black:s=${width}x${height}:d=${durationSec.toFixed(3)}:r=${RENDER_FPS}`];
  const filterParts: string[] = [];
  let base = "[0:v]";
  let inputIdx = 1;
  const fx = computeTransitionEffects(visualClips, transitionClips);

  for (const clip of visualClips) {
    const asset = clip.source_asset_id ? getAsset(clip.source_asset_id) : undefined;
    if (!asset || (asset.type !== "video" && asset.type !== "image")) continue;
    const localPath = await resolveAssetPath(asset);
    const idx = inputIdx++;
    if (asset.type === "image" && !localPath.toLowerCase().endsWith(".gif")) {
      ffArgs.push("-loop", "1", "-i", localPath);
    } else if (asset.type === "image") {
      // GIF: the demuxer rejects -loop but loops the animation natively.
      ffArgs.push("-i", localPath);
    } else {
      ffArgs.push("-i", localPath);
    }
    const label = `v${idx}`;
    const speed = clampSpeed(Number(clip.speed) || 1);
    const trimIn = Math.max(0, Number(clip.trim_in) || 0);
    const scale = Math.max(0.05, Number(clip.scale) || 100) / 100;
    const basePct = Math.round(scale * 100);
    const opacity = Math.min(1, Math.max(0, Number(clip.opacity ?? 100) / 100));
    const scaledW = Math.max(2, Math.round(width * scale));
    const scaledH = Math.max(2, Math.round(height * scale));
    const startExpr = clip.start_time.toFixed(3);
    const endTimeNum = clip.start_time + clip.duration;
    const endTime = endTimeNum.toFixed(3);
    const durExpr = clip.duration.toFixed(3);
    const halfDur = clip.duration / 2;
    const sourceSpan = clip.duration * speed;
    const progress = `min(1,max(0,(t-${startExpr})/${durExpr}))`;

    // Colour grade — applied while the stream is still YUV (eq and
    // colortemperature would destroy the alpha channel after format=rgba).
    const eqParts: string[] = [];
    const bVal = (Number(clip.brightness ?? 100) - 100) / 100;
    const cVal = Number(clip.contrast ?? 100) / 100;
    const sVal = Number(clip.saturation ?? 100) / 100;
    if (bVal !== 0 || cVal !== 1 || sVal !== 1) {
      eqParts.push(`eq=brightness=${bVal.toFixed(3)}:contrast=${cVal.toFixed(3)}:saturation=${sVal.toFixed(3)}`);
    }
    const tempVal = Number(clip.temperature ?? 0) || 0;
    if (tempVal !== 0) eqParts.push(`colortemperature=temperature=${Math.round(6500 + tempVal * 30)}`);
    const colorSteps = eqParts.length ? `,${eqParts.join(",")}` : "";
    const flipStep = clip.flip === "h" ? ",hflip" : clip.flip === "v" ? ",vflip" : clip.flip === "hv" ? ",hflip,vflip" : "";
    const fxSteps =
      clip.fx_effect === "vignette" ? ",vignette=angle=0.55"
      : clip.fx_effect === "grain" ? ",noise=alls=16:allf=t+u"
      : clip.fx_effect === "glitch" ? ",format=rgb24,rgbashift=rh=10:bh=-10"
      : clip.fx_effect === "pixelize" ? ",pixelize=width=26:height=26"
      : "";
    // Speed ramps use the exact integral of an exponential speed curve so
    // the rendered segment still fills the clip's timeline slot precisely.
    const RAMP_K = 1.1;
    let setptsExpr = `(PTS-STARTPTS)/${speed}`;
    if ((clip.speed_mode === "ramp-up" || clip.speed_mode === "ramp-down") && asset.type !== "image") {
      const sLow = (speed * (1 - Math.exp(-RAMP_K))) / RAMP_K;
      const sHigh = (speed * (Math.exp(RAMP_K) - 1)) / RAMP_K;
      setptsExpr =
        clip.speed_mode === "ramp-up"
          ? `((${sourceSpan.toFixed(3)}/TB/(${sLow.toFixed(4)}*${RAMP_K}))*(1-exp(-${RAMP_K}*(PTS-STARTPTS)/(${sourceSpan.toFixed(3)}/TB))))`
          : `((${sourceSpan.toFixed(3)}/TB/(${sHigh.toFixed(4)}*${RAMP_K}))*(exp(${RAMP_K}*(PTS-STARTPTS)/(${sourceSpan.toFixed(3)}/TB))-1))`;
    }
    // Reverse buffers the whole trimmed segment in memory — cap it.
    const reverseStepV = clip.reverse && asset.type === "video" && sourceSpan <= 60 ? ",reverse" : "";
    const freezeActive = Boolean(clip.freeze) && asset.type !== "image";
    const mainTrim = freezeActive
      ? `trim=${trimIn.toFixed(3)}:${(trimIn + 0.04).toFixed(3)},setpts=PTS-STARTPTS+${startExpr}/TB,fps=30,tpad=stop_mode=clone:stop_duration=${clip.duration.toFixed(3)}`
      : `trim=${trimIn.toFixed(3)}:${(trimIn + sourceSpan).toFixed(3)}${reverseStepV},setpts=${setptsExpr}+${startExpr}/TB`;

    // Fades: the clip's own animation + its fade_in/fade_out fields + any
    // transition fade. A white (flash) transition replaces the alpha fade
    // on that side with a colour fade applied before the rgba conversion.
    const isWhiteIn = fx.whiteIn.has(clip.id);
    const isWhiteOut = fx.whiteOut.has(clip.id);
    const fadeInDur = isWhiteIn ? 0 : Math.min(halfDur, Math.max(
      clip.animation === "fade-in" ? ANIM_FADE_SEC : 0,
      fx.fadeIn.get(clip.id) || 0,
      Math.max(0, Number(clip.fade_in) || 0),
    ));
    const fadeOutDur = isWhiteOut ? 0 : Math.min(halfDur, Math.max(
      clip.animation === "fade-out" ? ANIM_FADE_SEC : 0,
      fx.fadeOut.get(clip.id) || 0,
      Math.max(0, Number(clip.fade_out) || 0),
    ));
    const fadeSteps = [
      fadeInDur > 0 ? `fade=t=in:st=${startExpr}:d=${fadeInDur.toFixed(3)}:alpha=1` : "",
      fadeOutDur > 0 ? `fade=t=out:st=${(endTimeNum - fadeOutDur).toFixed(3)}:d=${fadeOutDur.toFixed(3)}:alpha=1` : "",
    ].filter(Boolean).map((f) => `,${f}`).join("");
    const whiteSteps = [
      isWhiteIn ? `fade=t=in:st=${startExpr}:d=${TRANSITION_FADE_SEC.toFixed(3)}:color=white` : "",
      isWhiteOut ? `fade=t=out:st=${(endTimeNum - TRANSITION_FADE_SEC).toFixed(3)}:d=${TRANSITION_FADE_SEC.toFixed(3)}:color=white` : "",
    ].filter(Boolean).map((f) => `,${f}`).join("");

    // Animated scale: 2-point keyframes win, then the enter animations
    // that change size, then a Zoom transition on this (incoming) clip.
    // scale eval=frame expressions read the frame timestamp `t`; this
    // chain shifts timestamps to global timeline time before scaling
    // (verified against ffmpeg 8), so `t` below is timeline time.
    const kfScaleFrom = clip.kf_scale_from != null ? Number(clip.kf_scale_from) : null;
    const kfScaleTo = clip.kf_scale_to != null ? Number(clip.kf_scale_to) : null;
    const hasKf = kfScaleFrom != null || kfScaleTo != null
      || clip.kf_x_from != null || clip.kf_x_to != null || clip.kf_y_from != null || clip.kf_y_to != null;
    let scalePctExpr: string | null = null;
    if (kfScaleFrom != null || kfScaleTo != null) {
      const from = kfScaleFrom ?? basePct;
      const to = kfScaleTo ?? basePct;
      scalePctExpr = `${from}+(${to}-${from})*${progress}`;
    } else if (clip.animation === "zoom-in") {
      scalePctExpr = `${basePct}+${Math.round(basePct * 0.3)}*${progress}`;
    } else if (clip.animation === "ken-burns") {
      scalePctExpr = `${basePct}+${Math.round(basePct * 0.18)}*${progress}`;
    } else if (clip.animation === "pulse") {
      scalePctExpr = `${basePct}*(1+0.05*sin(6.2832*(t-${startExpr})/0.900))`;
    } else if (fx.zoomIn.has(clip.id)) {
      scalePctExpr = `${basePct}*(1.15-0.15*min(1,max(0,(t-${startExpr})/${TRANSITION_FADE_SEC.toFixed(3)})))`;
    }
    const scaleFilter = scalePctExpr
      ? `scale=w='${width}*(${scalePctExpr})/100':h='${height}*(${scalePctExpr})/100':eval=frame:force_original_aspect_ratio=decrease`
      : `scale=${scaledW}:${scaledH}:force_original_aspect_ratio=decrease`;

    // Rotation is applied within the clip's own scaled box (matching the
    // editor preview's convention). It is skipped while the scale is
    // animated — the rotate box is fixed-size and would no longer match
    // the animated frame. A Spin transition replaces it with an animated
    // angle on clips that have no static rotation of their own.
    const rotationDeg = Number(clip.rotation) || 0;
    let rotateStep = "";
    if (!scalePctExpr && fx.spinIn.has(clip.id) && rotationDeg === 0) {
      rotateStep = `,rotate='(1-min(1,max(0,(t-${startExpr})/${TRANSITION_FADE_SEC.toFixed(3)})))*-0.6':ow=${scaledW}:oh=${scaledH}:c=black@0`;
    } else if (!scalePctExpr && rotationDeg !== 0) {
      rotateStep = `,rotate=${(rotationDeg * Math.PI / 180).toFixed(6)}:ow=${scaledW}:oh=${scaledH}:c=black@0`;
    }

    // Position: keyframes win, then enter animations, then static.
    const posX = Math.round(Number(clip.pos_x) || 0);
    const posY = Math.round(Number(clip.pos_y) || 0);
    let xExpr = `(W-w)/2+${posX}`;
    let yExpr = `(H-h)/2+${posY}`;
    const slideDur = Math.min(halfDur, ANIM_FADE_SEC);
    const slideWin = `if(lt(t-${startExpr},${slideDur.toFixed(3)}),(1-(t-${startExpr})/${slideDur.toFixed(3)})*60,0)`;
    if (hasKf) {
      const xFrom = clip.kf_x_from != null ? Math.round(Number(clip.kf_x_from)) : posX;
      const xTo = clip.kf_x_to != null ? Math.round(Number(clip.kf_x_to)) : posX;
      const yFrom = clip.kf_y_from != null ? Math.round(Number(clip.kf_y_from)) : posY;
      const yTo = clip.kf_y_to != null ? Math.round(Number(clip.kf_y_to)) : posY;
      xExpr = `(W-w)/2+${xFrom}+(${xTo}-${xFrom})*${progress}`;
      yExpr = `(H-h)/2+${yFrom}+(${yTo}-${yFrom})*${progress}`;
    } else if (clip.animation === "slide-up") {
      yExpr = `(H-h)/2+${posY}+${slideWin}`;
    } else if (clip.animation === "slide-down") {
      yExpr = `(H-h)/2+${posY}-${slideWin}`;
    } else if (clip.animation === "slide-left") {
      xExpr = `(W-w)/2+${posX}+${slideWin}`;
    } else if (clip.animation === "slide-right") {
      xExpr = `(W-w)/2+${posX}-${slideWin}`;
    } else if (clip.animation === "ken-burns") {
      xExpr = `(W-w)/2+${posX}+30*${progress}`;
    } else if (clip.animation === "shake") {
      xExpr = `(W-w)/2+${posX}+6*sin(39.8*(t-${startExpr}))+4*sin(27.3*(t-${startExpr}))`;
      yExpr = `(H-h)/2+${posY}+5*cos(34.1*(t-${startExpr}))`;
    }
    if (!hasKf && fx.slideIn.has(clip.id)) {
      xExpr += `+if(lt(t-${startExpr},${TRANSITION_FADE_SEC.toFixed(3)}),(1-(t-${startExpr})/${TRANSITION_FADE_SEC.toFixed(3)})*W,0)`;
    }

    // Optional blurred background fill: the same source, scaled to cover
    // the canvas and blurred, sits behind the fitted foreground clip so
    // mismatched aspect ratios fill the frame CapCut-style.
    let head = `[${idx}:v]`;
    if (clip.bg_blur) {
      const bgLabel = `bg${idx}`;
      filterParts.push(`[${idx}:v]split=2[rawF${idx}][rawB${idx}]`);
      head = `[rawF${idx}]`;
      const bgTrim = asset.type === "image"
        ? `trim=duration=${clip.duration.toFixed(3)},setpts=PTS-STARTPTS+${startExpr}/TB`
        : `trim=${trimIn.toFixed(3)}:${(trimIn + sourceSpan).toFixed(3)}${reverseStepV},setpts=(PTS-STARTPTS)/${speed}+${startExpr}/TB`;
      filterParts.push(
        `[rawB${idx}]${bgTrim}${colorSteps},scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},gblur=sigma=32,setsar=1,format=rgba${fadeSteps}[${bgLabel}]`,
      );
      const bgNext = `ovbg${idx}`;
      filterParts.push(`${base}[${bgLabel}]overlay=0:0:enable='between(t,${startExpr},${endTime})'[${bgNext}]`);
      base = `[${bgNext}]`;
    }

    if (asset.type === "image") {
      filterParts.push(
        `${head}trim=duration=${clip.duration.toFixed(3)},setpts=PTS-STARTPTS+${startExpr}/TB${colorSteps},${scaleFilter},setsar=1${flipStep}${fxSteps}${whiteSteps},format=rgba,colorchannelmixer=aa=${opacity}${rotateStep}${fadeSteps}[${label}]`,
      );
    } else {
      filterParts.push(
        `${head}${mainTrim}${colorSteps},${scaleFilter},setsar=1${flipStep}${fxSteps}${whiteSteps},format=rgba,colorchannelmixer=aa=${opacity}${rotateStep}${fadeSteps}[${label}]`,
      );
    }

    const nextLabel = `ov${idx}`;
    const blendMode = overlayClipIds.has(clip.id) ? clip.blend_mode || "normal" : "normal";
    if (blendMode !== "normal") {
      // Blend modes (CapCut's overlay blending): the clip is first composited
      // over a NEUTRAL canvas (black for screen/add/lighten/difference, white
      // for multiply/darken, 50% gray for overlay/softlight/hardlight), where
      // the blend is the identity — so outside the clip's window the base
      // passes through unchanged, and inside it the pixels blend for real.
      const neutral = blendMode === "multiply" || blendMode === "darken" ? "white" : blendMode === "overlay" || blendMode === "softlight" || blendMode === "hardlight" ? "0x808080" : "black";
      filterParts.push(`color=c=${neutral}:s=${width}x${height}:r=${RENDER_FPS}:d=${durationSec.toFixed(3)},format=rgba[neut${idx}]`);
      filterParts.push(`[neut${idx}][${label}]overlay=x='${xExpr}':y='${yExpr}':enable='between(t,${startExpr},${endTime})'[nlay${idx}]`);
      filterParts.push(`[nlay${idx}]format=rgb24[nlayf${idx}]`);
      filterParts.push(`${base}format=rgb24[bb${idx}]`);
      filterParts.push(`[bb${idx}][nlayf${idx}]blend=all_mode=${blendMode}:shortest=1,format=rgb24[${nextLabel}]`);
    } else {
      filterParts.push(`${base}[${label}]overlay=x='${xExpr}':y='${yExpr}':enable='between(t,${startExpr},${endTime})'[${nextLabel}]`);
    }
    base = `[${nextLabel}]`;
  }

  textClips.forEach((clip, i) => {
    const text = escapeDrawtext(clip.text_content || clip.label);
    if (!text) return;
    const startExpr = clip.start_time.toFixed(3);
    const endTime = (clip.start_time + clip.duration).toFixed(3);
    const nextLabel = `txt${i}`;
    const opacity = Math.min(1, Math.max(0, Number(clip.opacity ?? 100) / 100));
    // drawtext evaluates alpha/x/y per frame, so text clips get the same
    // fade/slide enter animations as visual clips. The background box
    // keeps its constant alpha (drawtext has one alpha for text only).
    const anim = clip.animation || "none";
    const slideWinT = `if(lt(t-${startExpr},0.500),(1-(t-${startExpr})/0.500)*60,0)`;
    let alphaStep = "";
    if (anim === "fade-in") alphaStep = `:alpha='min(1,max(0,(t-${startExpr})/0.500))*${opacity}'`;
    else if (anim === "fade-out") alphaStep = `:alpha='(1-min(1,max(0,(t-${(clip.start_time + clip.duration - 0.5).toFixed(3)})/0.500)))*${opacity}'`;
    const xOff = anim === "slide-left" ? `+${slideWinT}` : anim === "slide-right" ? `-${slideWinT}` : "";
    const yOff = anim === "slide-up" ? `+${slideWinT}` : anim === "slide-down" ? `-${slideWinT}` : "";
    const fontColor = (clip.sub_color || "#ffffff").replace("#", "0x");
    const fontSize = Math.max(10, Math.round((Number(clip.sub_font_size) || 18) * (height / 660)));
    const strokeStep = Number(clip.sub_stroke_width) > 0
      ? `:borderw=${Math.max(1, Math.round(Number(clip.sub_stroke_width) * (height / 660)))}:bordercolor=${(clip.sub_stroke_color || "#000000").replace("#", "0x")}`
      : "";
    filterParts.push(
      `${base}drawtext=text='${text}':fontcolor=${fontColor}@${alphaStep ? 1 : opacity}:fontsize=${fontSize}:` +
        `x=(w-text_w)/2+${Math.round(Number(clip.pos_x) || 0)}${xOff}:y=(h-text_h)/2+${Math.round(Number(clip.pos_y) || 0)}${yOff}:` +
        `box=1:boxcolor=black@0.35:boxborderw=14${strokeStep}${alphaStep}:enable='between(t,${startExpr},${endTime})'[${nextLabel}]`,
    );
    base = `[${nextLabel}]`;
  });

  filterParts.push(`${base}format=yuv420p[vout]`);
  ffArgs.push(
    "-filter_complex", filterParts.join(";"),
    "-map", "[vout]",
    "-an",
    "-c:v", "libx264",
    "-preset", "medium",
    "-crf", "18",
    "-r", String(RENDER_FPS),
    "-t", durationSec.toFixed(3),
    outPath,
  );
  await run(FFMPEG_BIN, ffArgs);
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
  const entries: Array<{ label: string; isVoice: boolean; duck: boolean }> = [];
  let idx = 0;

  for (const clip of audioClips) {
    const asset = clip.source_asset_id ? getAsset(clip.source_asset_id) : undefined;
    if (!asset || asset.type !== "audio") continue;
    const localPath = await resolveAssetPath(asset);
    ffArgs.push("-i", localPath);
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
    filterParts.push(
      `[${idx}:a]atrim=${trimIn.toFixed(3)}:${(trimIn + sourceSpan).toFixed(3)}${clip.reverse ? ",areverse" : ""},asetpts=PTS-STARTPTS,atempo=${speed},${voiceFxSteps(clip)}` +
        `aresample=44100,aformat=sample_fmts=fltp:channel_layouts=mono,volume=${volume}${rampStep}${audioFadeSteps}` +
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
  await run(FFMPEG_BIN, ffArgs);
}
