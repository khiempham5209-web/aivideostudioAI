import { spawn } from "node:child_process";
import { rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { FFMPEG_BIN, PIPER_PYTHON } from "../utils/binaries.js";
import { voiceWorker } from "./voice-worker.js";

/** The very first use on a PC downloads the model, which can take minutes. */
const FIRST_USE_MS = 15 * 60_000;

export interface SupertonicOpts {
  /** One of Supertonic's built-in voice styles: M1-M5, F1-F5. */
  voiceName: string;
  /** Language of the text, "vi" when left out. */
  lang?: string;
}

function run(command: string, args: string[]): Promise<void> {
  return new Promise((resolvePromise, reject) => {
    const proc = spawn(command, args, { windowsHide: true });
    let stderr = "";
    proc.stderr.on("data", (d) => (stderr += d.toString()));
    proc.on("close", (code) => (code === 0 ? resolvePromise() : reject(new Error(`${command} failed (exit ${code}): ${stderr.slice(-800)}`))));
    proc.on("error", reject);
  });
}

export class SupertonicClient {
  private voiceName: string;
  private lang: string;

  constructor(options: SupertonicOpts) {
    this.voiceName = options.voiceName;
    this.lang = options.lang ?? "vi";
  }

  async generate(text: string, audioOutPath: string, srtOutPath?: string): Promise<void> {
    const wavPath = `${audioOutPath}.supertonic.wav`;
    const scriptPath = resolve("scripts", "supertonic-synth.py");
    await voiceWorker(PIPER_PYTHON, scriptPath, { timeoutMs: FIRST_USE_MS }).read({ text, voice: this.voiceName, out: wavPath, lang: this.lang });
    await run(FFMPEG_BIN, ["-y", "-i", wavPath, "-codec:a", "libmp3lame", "-qscale:a", "4", audioOutPath]);
    await rm(wavPath, { force: true });

    if (srtOutPath) {
      await writeFile(srtOutPath, "", "utf-8");
    }
  }
}
