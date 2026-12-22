/** Transitions between scenes when the app joins a video by itself (Story
 *  render and AFF small clips). The scene before keeps playing for `frames`
 *  more frames on top of the scene after it, so no scene moves and the voice
 *  stays where it was. The Edit screen has its own in timeline-fx.js. */
export const TRANSITION_FRAMES = 15;
/** A plain fade takes longer, so one picture melts into the next. */
const FADE_FRAMES = 24;

const XFADE: Record<string, string> = {
  fade: "fade", black: "fadeblack", smooth: "smoothleft", slide: "slideleft", zoom: "zoomin", blur: "hblur", circle: "circleopen",
};
const MIX = ["fade", "smooth", "fade", "zoom", "fade", "slide"];

/** "" = cut straight, which is also what an unknown value means. */
export function cleanTransition(value: unknown): string {
  return typeof value === "string" && (value === "mix" || Object.hasOwn(XFADE, value)) ? value : "";
}

/** A Story whose owner never chose one fades softly from picture to picture. */
export const storyTransition = (value: unknown): string => (value == null ? "fade" : cleanTransition(value));

/** ffmpeg xfade name for the cut into scene `index` (0-based), "" for none. */
export function transitionInto(setting: string, index: number): string {
  if (index < 1) return "";
  return setting === "mix" ? XFADE[MIX[(index - 1) % MIX.length]] : XFADE[setting] ?? "";
}

/** Frames the transition into a scene may take: never over half of it. */
export function transitionFrames(sceneFrames: number, name = ""): number {
  return Math.min(name === "fade" ? FADE_FRAMES : TRANSITION_FRAMES, Math.floor(sceneFrames / 2));
}

/** Filter that lays the end of the scene before ([from]) over the start of
 *  this one ([to]); the result is as long as [to]. */
export function transitionFilter(name: string, from: string, to: string, frames: number, fps: number, out: string): string {
  return `${from}settb=1/${fps}[tf];${to}settb=1/${fps}[tt];[tf][tt]xfade=transition=${name}:duration=${(frames / fps).toFixed(5)}:offset=0${out}`;
}
