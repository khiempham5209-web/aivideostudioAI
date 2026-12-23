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
/** A run the PC or the app stopped is not the video's fault, but a PC that dies
 *  on every try must not be sent back into it forever. */
export const AUTO_VIDEO_MAX_CUT_OFF = 6;
/** Tries used up while the row still says "doing": nothing will go on by itself. */
export const autoVideoGaveUp = (key: string, status: string | undefined, auto?: AutoVideoState) =>
  status === "doing" && auto?.key === key && (auto.tries ?? 0) >= AUTO_VIDEO_MAX_CUT_OFF;

/** What to do now that the voice and every picture are in. */
export function autoVideoStep(x: {
  key: string; voiceId: string; missingVoices: number;
  videoStatus?: string; hasOutput: boolean; auto?: AutoVideoState;
}): AutoVideoStep {
  const status = x.videoStatus || "todo";
  if (status === "cancelled" || status === "done") return "wait";
  // A video the owner made (or an agent delivered) is never replaced.
  if (!x.auto && (x.hasOutput || status !== "todo")) return "wait";
  // The owner pressed "Làm lại" on a video the exe joined.
  if (x.auto?.key === x.key && status === "todo" && x.missingVoices === 0) return "render";
  if (x.auto?.key === x.key) {
    // Same voice and pictures: only go on with a run that was cut off or failed;
    // finished scenes are reused, so another try is cheap.
    const max = status === "doing" ? AUTO_VIDEO_MAX_CUT_OFF : status === "error" ? AUTO_VIDEO_MAX_TRIES : 0;
    return (x.auto.tries ?? 0) < max ? "render" : "wait";
  }
  if (x.missingVoices > 0) return x.auto?.voiceFixedFor === x.voiceId ? "wait" : "voice";
  return "render";
}

/** Notes the exe writes on a row while its own job runs; a row an agent works on never carries them. */
export const EXE_BUSY_NOTES = { render: "Đang render video", timeline: "Đang ghép/render video từ timeline", voice: "Đang tạo voice trên exe" };
const busyNotes: string[] = Object.values(EXE_BUSY_NOTES);

/** A row still saying "doing" after its job ended (stopped, or the app closed
 *  halfway): what it should say. null = leave it alone. */
export function settledPart(x: {
  part: "voice" | "video"; status?: string; note?: string; updatedAt?: string; auto?: boolean;
  job?: { status: string; error?: string | null }; hasResult: boolean; now: number; graceMs: number;
}): { status: "todo" | "done" | "error"; note: string } | null {
  if (x.status !== "doing" || !busyNotes.includes(x.note ?? "")) return null;
  if (x.job && !["completed", "failed", "cancelled"].includes(x.job.status)) return null;
  if (x.now - Date.parse(x.updatedAt ?? "") < x.graceMs) return null;
  // A join cut off halfway is picked up again by autoJoinStories.
  if (x.auto && x.job?.status === "failed") return null;
  const what = x.part === "video" ? "video" : "voice";
  if (x.job?.status === "completed" && x.hasResult) return { status: "done", note: x.part === "video" ? "Video đã ghép xong" : "Voice xong" };
  const failed = x.job?.status === "failed";
  if (x.hasResult) return { status: "done", note: `Lần làm sau ${failed ? "bị ngắt" : "đã dừng"}, vẫn giữ ${what} trước đó` };
  return failed
    ? { status: "error", note: `Chưa có ${what}: ${x.job?.error || "bị ngắt giữa chừng, bấm tạo lại"}`.slice(0, 300) }
    : { status: "todo", note: `Đã dừng, chưa có ${what}` };
}
