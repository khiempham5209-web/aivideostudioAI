import { expect, test } from "vitest";
import { targetVoiceWords, voiceWordsPerSec } from "./voice-rate.js";

test("uses the measured rate of each voice", () => {
  expect(voiceWordsPerSec("vieneu-minan-admin")).toBe(4.2);
  expect(voiceWordsPerSec("clone:minan_admin")).toBe(4.2);
  expect(voiceWordsPerSec("vieneu-ngochuyen")).toBe(3.75);
  expect(voiceWordsPerSec(undefined)).toBe(3.9);
});

test("targets match voiceovers that were really produced (within 10%)", () => {
  // [words, seconds, speed, voice]
  const real: Array<[number, number, number, string]> = [
    [75, 18.02, 1, "vieneu-minan-admin"],
    [740, 179.7, 1, "vieneu-minan-admin"],
    [891, 196.5, 1, "vieneu-minan-admin"],
    [2091, 462.9, 1.2, "vieneu-ngochuyen"],
    [1562, 379.8, 1.2, "vieneu-ngochuyen"],
  ];
  for (const [words, sec, speed, voice] of real) {
    expect(Math.abs(targetVoiceWords(sec, speed, voice) - words) / words, `${words} words / ${sec}s`).toBeLessThan(0.1);
  }
});
