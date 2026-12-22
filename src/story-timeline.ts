/** Lays a joined Story video out on the Edit timeline piece by piece, at the
 *  times the exe gives them (see template-pipeline.ts). Pure, so it is tested
 *  without a database. */
import { transitionFrames, transitionInto } from "./render/scene-transitions.js";
import { chunkSceneSubtitle, OUTRO_HOLD_SEC, SCENE_GAP_SEC } from "./render/template-pipeline.js";
import { movesFor, type ImageMotion } from "./render/video-tools.js";

const FPS = 30;
/** ffmpeg xfade name -> the same look on the Edit screen. */
const TO_EDIT: Record<string, string> = { fade: "fade", fadeblack: "black", smoothleft: "wipel", slideleft: "pushl", zoomin: "zoom", hblur: "blur", circleopen: "circle" };

export interface StoryScene {
  id: string; text: string; voiceSec: number; assetId: string | null; kind: "image" | "video" | null;
  /** Seconds the clip file lasts, 0 when unknown. */
  fileSec: number; trimIn: number; trimEnd: number | null;
}
export interface StoryPiece {
  track: "video" | "voice" | "subtitle" | "transition";
  startTime: number; duration: number; label: string; textContent?: string;
  sceneId?: string; sourceAssetId?: string; trimIn?: number;
  more?: Record<string, number | string | null>;
}
export interface StoryCue { start: number; end: number; text: string }

const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** The subtitle lines of the joined video. */
export function storyCues(scenes: Array<{ text: string; voiceSec: number }>): StoryCue[] {
  let at = SCENE_GAP_SEC;
  return scenes.flatMap((scene) => {
    const cues = chunkSceneSubtitle(scene.text, at, scene.voiceSec).map(({ start, end, text }) => ({ start, end, text }));
    at += scene.voiceSec + SCENE_GAP_SEC;
    return cues;
  });
}

export function storyPieces(scenes: StoryScene[], opts: { transition: string; motion?: ImageMotion; voice: { id: string; sec: number }; width: number; height: number }): StoryPiece[] {
  const { width: W, height: H } = opts;
  const last = scenes.length - 1;
  const sec = scenes.map((s, i) => s.voiceSec + (i < last ? SCENE_GAP_SEC : OUTRO_HOLD_SEC));
  const marks = sec.reduce<number[]>((list, v) => [...list, list[list.length - 1] + v], [0]).map((v) => Math.round(v * FPS));
  const moves = movesFor(opts.motion ?? "", scenes.map((s) => s.text));
  const out: StoryPiece[] = [];
  scenes.forEach((scene, i) => {
    const start = marks[i] / FPS, frames = marks[i + 1] - marks[i], duration = frames / FPS;
    if (scene.assetId && scene.kind) {
      const more: Record<string, number | string | null> = { fx_json: JSON.stringify({ fitCover: 1 }) };
      if (scene.kind === "image") {
        const move = moves[i];
        // The picture is 10% larger than the frame, so it can slide 5% each way.
        const x = W * 0.05, y = H * 0.05;
        if (move === "in") { more.kf_scale_from = 100; more.kf_scale_to = Math.round(100 * Math.min(1.12, 1 + 0.0008 * frames) * 10) / 10; }
        else if (move !== "still") {
          more.scale = 110;
          if (move === "right" || move === "left") { more.kf_x_from = move === "right" ? x : -x; more.kf_x_to = -(more.kf_x_from as number); }
          else { more.kf_y_from = move === "down" ? y : -y; more.kf_y_to = -(more.kf_y_from as number); }
        }
      } else {
        const have = Math.max(0, (scene.trimEnd ?? scene.fileSec) - scene.trimIn);
        // A short clip plays up to 1.5 times slower, then holds its last picture.
        if (have > 0 && duration > have + 0.02) more.speed = Math.round((1 / Math.min(1.5, duration / have)) * 1000) / 1000;
      }
      out.push({ track: "video", startTime: r3(start), duration: r3(duration), label: `Cảnh ${i + 1}`, sceneId: scene.id, sourceAssetId: scene.assetId, trimIn: scene.kind === "video" ? scene.trimIn : 0, more });
    }
    const into = transitionInto(opts.transition, i), name = TO_EDIT[into];
    if (name && scene.assetId && scenes[i - 1]?.assetId) {
      const d = Math.max(0.2, transitionFrames(frames, into) / FPS);
      out.push({ track: "transition", startTime: r3(Math.max(0, start - d / 2)), duration: r3(d), label: name, textContent: name });
    }
  });
  out.push({ track: "voice", startTime: 0, duration: r3(opts.voice.sec), label: "Voice", sourceAssetId: opts.voice.id });
  for (const cue of storyCues(scenes)) out.push({ track: "subtitle", startTime: r3(cue.start), duration: r3(Math.max(0.1, cue.end - cue.start)), label: cue.text.slice(0, 40), textContent: cue.text });
  return out;
}
