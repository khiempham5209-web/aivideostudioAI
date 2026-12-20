import { spawn } from "node:child_process";
import { mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { FFMPEG_BIN } from "../utils/binaries.js";

/** Steadied copies of shaky videos. The whole source is done once and kept, so
 *  the Edit preview and the export show the same picture, and cutting the clip
 *  again costs nothing. 1 light, 2 medium, 3 strong. */
const LEVELS: Record<number, { shakiness: number; smoothing: number }> = {
  1: { shakiness: 5, smoothing: 10 },
  2: { shakiness: 7, smoothing: 22 },
  3: { shakiness: 10, smoothing: 45 },
};
export const STAB_MAX_SEC = 300;
/** Phone videos in 4K are brought down to the size videos are exported at. */
const FIT = "scale=w='trunc(iw*min(1,1080/min(iw,ih))/2)*2':h='trunc(ih*min(1,1080/min(iw,ih))/2)*2'";

export function stabLevel(value: unknown): number {
  const n = Math.round(Number(value) || 0);
  return LEVELS[n] ? n : 0;
}
export function stabFileName(assetId: string, level: number): string {
  return `${assetId}-${level}.mp4`;
}

function ffmpeg(args: string[], cwd: string, onSeconds?: (done: number, total: number) => void): Promise<void> {
  return new Promise((done, reject) => {
    const proc = spawn(FFMPEG_BIN, args, { windowsHide: true, cwd });
    let err = "", total = 0;
    proc.stderr.on("data", (chunk: Buffer) => {
      err = (err + chunk.toString()).slice(-6000);
      const sec = (m: RegExpMatchArray | null) => (m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : 0);
      total ||= sec(/Duration: (\d+):(\d+):([\d.]+)/.exec(err));
      const now = sec([...err.matchAll(/time=(\d+):(\d+):([\d.]+)/g)].pop() ?? null);
      if (now && total) onSeconds?.(now, total);
    });
    proc.on("error", reject);
    proc.on("close", (code) => (code === 0 ? done() : reject(new Error(`Chống rung lỗi: ${err.trim().split("\n").slice(-2).join(" ")}`.slice(0, 400)))));
  });
}

/** Two jobs for the same file share one run; different files wait in line, as
 *  each run already uses every core. */
const running = new Map<string, { job: Promise<string>; progress: number }>();
let line: Promise<unknown> = Promise.resolve();

export function stabProgress(dir: string, assetId: string, level: number): number | null {
  return running.get(join(resolve(dir), stabFileName(assetId, level)))?.progress ?? null;
}

export async function stabilizedFile(source: string | (() => Promise<string>), dir: string, assetId: string, level: number): Promise<string> {
  const folder = resolve(dir), name = stabFileName(assetId, level), out = join(folder, name);
  const busy = running.get(out);
  if (busy) return busy.job;
  const entry = { progress: 0, job: Promise.resolve("") };
  const work = async () => {
    if (await stat(out).then((s) => s.size > 0, () => false)) return out;
    await mkdir(folder, { recursive: true });
    const file = resolve(typeof source === "string" ? source : await source());
    const trf = `${name}.trf`, part = `${name}.tmp.mp4`, set = LEVELS[level];
    try {
      const share = (from: number) => (now: number, total: number) => { entry.progress = Math.min(99, Math.round(from + (now / total) * 50)); };
      await ffmpeg(["-y", "-i", file, "-map", "0:v:0", "-vf", `${FIT},vidstabdetect=shakiness=${set.shakiness}:accuracy=15:result=${trf}`, "-fps_mode", "passthrough", "-f", "null", "-"], folder, share(0));
      await ffmpeg(["-y", "-i", file, "-map", "0:v:0", "-map", "0:a:0?",
        "-vf", `${FIT},vidstabtransform=input=${trf}:smoothing=${set.smoothing}:optzoom=1:interpol=bilinear,unsharp=5:5:0.8:3:3:0.4,format=yuv420p`,
        "-fps_mode", "passthrough", "-c:v", "libx264", "-preset", "veryfast", "-crf", "17", "-g", "30", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", part], folder, share(50));
      await rename(join(folder, part), out);
      return out;
    } finally {
      await rm(join(folder, trf), { force: true }).catch(() => {});
      await rm(join(folder, part), { force: true }).catch(() => {});
    }
  };
  entry.job = line.then(work, work).finally(() => running.delete(out));
  line = entry.job.catch(() => {});
  running.set(out, entry);
  return entry.job;
}

/** Removes steadied copies no clip uses any more. */
export async function pruneStabilized(dir: string, keep: Set<string>): Promise<void> {
  for (const name of await readdir(dir).catch(() => [] as string[])) {
    if (/-[123]\.mp4$/.test(name) && !keep.has(name)) await rm(join(dir, name), { force: true }).catch(() => {});
  }
}
