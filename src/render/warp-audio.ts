import { readFile, writeFile } from "node:fs/promises";

/** Sound that follows a speed curve. ffmpeg's tempo filter takes one speed at
 *  a time and changes it too early, so the steps are laid out here: short
 *  overlapping pieces are taken from where the picture is at that moment, each
 *  nudged a little so that its wave runs on from the piece before it. The
 *  pitch stays as it was.
 *  `input` and the result are interleaved stereo; `share[i]` says which part of
 *  the source (0..1) has played after i/(share.length - 1) of the clip. */
export function warpAudio(input: Float32Array, frames: number, share: number[], rate = 44100): Float32Array {
  const size = Math.round(rate * 0.04) & ~1, hop = size / 2, reach = Math.round(rate * 0.009), total = input.length / 2;
  const out = new Float32Array(frames * 2), steps = share.length - 1;
  if (total < size || steps < 1) return out;
  const window = Float32Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
  const placeAt = (o: number) => { const x = Math.min(steps, Math.max(0, (o / frames) * steps)), i = Math.min(steps - 1, Math.floor(x)); return (share[i] + (share[i + 1] - share[i]) * (x - i)) * total; };
  const last = total - size;
  let before = -1;
  // The first piece starts half a window early so the clip opens at full level.
  for (let o = -hop; o < frames; o += hop) {
    const want = Math.round(placeAt(o + hop)) - hop;
    let at = want;
    if (before >= 0) {
      const next = before + hop;
      let best = -Infinity;
      for (let d = -reach; d <= reach; d += 3) {
        const p = want + d;
        if (p < 0 || p > last || next > last) continue;
        let same = 0, power = 1e-9;
        for (let i = 0; i < size; i += 6) { const a = input[2 * (next + i)] + input[2 * (next + i) + 1], b = input[2 * (p + i)] + input[2 * (p + i) + 1]; same += a * b; power += b * b; }
        // Equal matches stay at the true place.
        const score = same / Math.sqrt(power) - Math.abs(d) * 1e-6;
        if (score > best) { best = score; at = p; }
      }
    }
    for (let i = 0; i < size; i++) {
      const t = o + i, s = at + i;
      if (t < 0 || t >= frames || s < 0 || s >= total) continue;
      out[2 * t] += input[2 * s] * window[i];
      out[2 * t + 1] += input[2 * s + 1] * window[i];
    }
    before = at;
  }
  return out;
}

/** Same for raw files (32-bit float, stereo, 44.1 kHz). */
export async function warpAudioFile(from: string, to: string, seconds: number, share: number[]): Promise<void> {
  const raw = await readFile(from);
  const input = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + (raw.byteLength & ~7)));
  const out = warpAudio(input, Math.round(seconds * 44100), share);
  await writeFile(to, Buffer.from(out.buffer));
}
