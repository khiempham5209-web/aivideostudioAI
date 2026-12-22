/** Pure rules for the exe joining a Story video by itself. */

/** One id per scene for file names. Agents may send the same key for several
 *  scenes ("outro" nine times): those would share one voice file and one
 *  picture, so every repeated key gets its turn number. */
export function pipelineSceneIds(keys: Array<string | null | undefined>): string[] {
  const count = new Map<string, number>();
  for (const key of keys) if (key) count.set(key, (count.get(key) ?? 0) + 1);
  const used = new Set(keys.filter((key): key is string => Boolean(key) && count.get(key as string) === 1));
  return keys.map((key, index) => {
    if (key && count.get(key) === 1) return key;
    let id = key ? `${key}-canh-${index + 1}` : `scene-${index + 1}`;
    while (used.has(id)) id += "x";
    used.add(id);
    return id;
  });
}

export interface AutoVideoState { key?: string; tries?: number; voiceFixedFor?: string }
export type AutoVideoStep = "render" | "voice" | "wait";
export const AUTO_VIDEO_MAX_TRIES = 3;

/** What to do now that the voice and every picture are in. */
export function autoVideoStep(x: {
  key: string; voiceId: string; missingVoices: number;
  videoStatus?: string; hasOutput: boolean; auto?: AutoVideoState;
}): AutoVideoStep {
  const status = x.videoStatus || "todo";
  if (status === "cancelled" || status === "done") return "wait";
  // A video the owner made (or an agent delivered) is never replaced.
  if (!x.auto && (x.hasOutput || status !== "todo")) return "wait";
  if (x.auto?.key === x.key) {
    // Same voice and pictures: only go on with a run that was cut off or failed;
    // finished scenes are reused, so another try is cheap.
    return (status === "doing" || status === "error") && (x.auto.tries ?? 0) < AUTO_VIDEO_MAX_TRIES ? "render" : "wait";
  }
  if (x.missingVoices > 0) return x.auto?.voiceFixedFor === x.voiceId ? "wait" : "voice";
  return "render";
}
