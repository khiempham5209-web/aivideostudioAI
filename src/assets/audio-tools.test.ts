import { warpAudio } from "../render/warp-audio.js";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { getDurationSec, concatWithSilence } from "./audio-tools.js";

let tmp: string;
beforeEach(() => { tmp = mkdtempSync(join(tmpdir(), "aud-")); });
afterEach(() => { rmSync(tmp, { recursive: true, force: true }); });

describe("getDurationSec", () => {
  it("returns ~2s for sample-audio-1.mp3", async () => {
    const d = await getDurationSec("tests/fixtures/sample-audio-1.mp3");
    expect(d).toBeGreaterThan(1.9);
    expect(d).toBeLessThan(2.2);
  });
});

describe("concatWithSilence", () => {
  it("concatenates two mp3s with 0.3s gap", async () => {
    const out = join(tmp, "voice.mp3");
    await concatWithSilence(
      ["tests/fixtures/sample-audio-1.mp3", "tests/fixtures/sample-audio-2.mp3"],
      0.3,
      out,
    );
    expect(existsSync(out)).toBe(true);
    const d = await getDurationSec(out);
    // 0.3s lead-in + 2s + 0.3s + 3s = 5.6s, allow ±0.3s
    expect(d).toBeGreaterThan(5.3);
    expect(d).toBeLessThan(5.9);
  });
});

describe("warpAudio", () => {
  it("puts each sound where the speed curve puts the picture", () => {
    // A click every half second of a 4 s source; it starts faster than it ends.
    const rate = 44100, input = new Float32Array(rate * 8);
    for (let k = 1; k < 8; k++) for (let i = 0; i < 600; i++) { const s = (k * rate) / 2 + i; input[2 * s] = input[2 * s + 1] = Math.sin(i / 7); }
    const share = [0, 0.33, 0.6, 0.8, 1], out = warpAudio(input, rate * 3, share), found: number[] = [];
    for (let i = 0; i < rate * 3; i++) if (Math.abs(out[2 * i]) > 0.3 && (!found.length || i / rate - found[found.length - 1] > 0.12)) found.push(i / rate);
    const where = (v: number) => { const i = Math.min(3, share.findIndex((x) => x > v) - 1); return ((i + (v - share[i]) / (share[i + 1] - share[i])) / 4) * 3; };
    const want = [1, 2, 3, 4, 5, 6, 7].map((k) => where(k / 8));
    expect(found).toHaveLength(want.length);
    found.forEach((t, i) => expect(Math.abs(t - want[i])).toBeLessThan(0.03));
  });
});
