import { spawn, type ChildProcess } from "node:child_process";

/** One sentence for a voice engine: `voice` and `lang` as its script knows them, `out` the wav to write. */
export interface VoiceLine { text: string; voice: string; out: string; lang?: string }

interface Waiting { line: VoiceLine; retried: boolean; resolve: () => void; reject: (error: Error) => void }

export interface VoiceWorkerOptions {
  env?: Record<string, string>;
  /** Longest wait for one sentence, the engine's own start included. */
  timeoutMs?: number;
  /** The engine is closed after this long without work, to give its memory back. */
  idleMs?: number;
}

/** Keeps a voice engine open and hands it sentences one by one. Starting the
 *  engine costs far more than reading a sentence, so it is started once per
 *  run instead of once per scene. The script is called with `--serve`: a JSON
 *  line in per sentence, a JSON line back when its wav is written. If the
 *  engine hangs or dies, it is started again and the same sentence is read
 *  once more; sentences already read are not touched. The script ends by
 *  itself when this app is gone (its input closes). */
export class VoiceWorker {
  private proc: ChildProcess | null = null;
  private queue: Waiting[] = [];
  private now: Waiting | null = null;
  private timer: NodeJS.Timeout | null = null;
  private idle: NodeJS.Timeout | null = null;
  private stderr = "";
  private stdout = "";
  /** How many times the engine was started (tests). */
  starts = 0;

  constructor(private command: string, private args: string[], private options: VoiceWorkerOptions = {}) {}

  read(line: VoiceLine): Promise<void> {
    return new Promise((resolve, reject) => {
      this.queue.push({ line, retried: false, resolve, reject });
      this.next();
    });
  }

  close(): void {
    if (this.idle) clearTimeout(this.idle);
    this.idle = null;
    const proc = this.proc;
    this.proc = null;
    proc?.stdin?.end();
    proc?.kill();
  }

  private next(): void {
    if (this.now) return;
    if (this.idle) clearTimeout(this.idle);
    this.idle = null;
    const job = this.queue.shift();
    if (!job) {
      this.hold(false);
      if (this.proc) {
        this.idle = setTimeout(() => this.close(), this.options.idleMs ?? 60_000);
        this.idle.unref();
      }
      return;
    }
    this.now = job;
    const proc = this.proc ?? this.start();
    this.hold(true);
    const limit = this.options.timeoutMs ?? 120_000;
    this.timer = setTimeout(() => this.broke(proc, `không trả lời sau ${Math.round(limit / 1000)} giây`), limit);
    proc.stdin!.write(JSON.stringify(job.line) + "\n", "utf8");
  }

  private start(): ChildProcess {
    this.starts += 1;
    this.stdout = this.stderr = "";
    const proc = spawn(this.command, [...this.args, "--serve"], {
      windowsHide: true,
      env: this.options.env ? { ...process.env, ...this.options.env } : undefined,
    });
    this.proc = proc;
    proc.stdout!.setEncoding("utf8").on("data", (d: string) => {
      if (this.proc !== proc) return;
      this.stdout += d;
      let end: number;
      while ((end = this.stdout.indexOf("\n")) >= 0) {
        const text = this.stdout.slice(0, end).trim();
        this.stdout = this.stdout.slice(end + 1);
        if (text) this.answered(text);
      }
    });
    proc.stderr!.setEncoding("utf8").on("data", (d: string) => { if (this.proc === proc) this.stderr = (this.stderr + d).slice(-2000); });
    proc.stdin!.on("error", () => {}); // the close event below says why
    proc.on("error", (error) => this.broke(proc, error.message));
    proc.on("close", (code) => this.broke(proc, `đã tắt (mã ${code}) ${this.stderr.slice(-800)}`));
    return proc;
  }

  private answered(text: string): void {
    const job = this.now;
    if (!job) return;
    let answer: { ok?: boolean; error?: string };
    try { answer = JSON.parse(text); } catch { return; }
    this.finish();
    if (answer.ok) job.resolve();
    else job.reject(new Error(`Bộ đọc giọng báo lỗi: ${answer.error ?? "không rõ"}`));
    this.next();
  }

  private broke(proc: ChildProcess, why: string): void {
    if (this.proc !== proc) return;
    this.proc = null;
    proc.kill("SIGKILL");
    const job = this.now;
    this.finish();
    if (job) {
      if (job.retried) job.reject(new Error(`Bộ đọc giọng ${why}`.trim()));
      else { job.retried = true; this.queue.unshift(job); }
    }
    this.next();
  }

  private finish(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.now = null;
  }

  /** While nothing is being read, an open engine must not keep the app (or a script) from ending. */
  private hold(on: boolean): void {
    const proc = this.proc;
    if (!proc) return;
    for (const part of [proc, proc.stdin, proc.stdout, proc.stderr] as Array<{ ref?: () => void; unref?: () => void } | null>) {
      if (on) part?.ref?.(); else part?.unref?.();
    }
  }
}

const workers = new Map<string, VoiceWorker>();

/** The one open engine for this script. */
export function voiceWorker(command: string, script: string, options?: VoiceWorkerOptions): VoiceWorker {
  const key = `${command}\n${script}`;
  let worker = workers.get(key);
  if (!worker) workers.set(key, worker = new VoiceWorker(command, [script], options));
  return worker;
}
