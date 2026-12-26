import { describe, expect, it } from "vitest";
import { chunkSceneSubtitle } from "./render/template-pipeline.js";
import { foreignVoice, japaneseLines, langStatus, mergeVoiceLangs, readVoiceLangs, secondForeignVoice, wantsRun, wordsKey } from "./voice-langs.js";

describe("voice languages", () => {
  it("keeps only languages this PC can read, and the finished videos", () => {
    const done = { key: "k", at: "", sec: 1, path: "p" };
    const saved = mergeVoiceLangs({ voiceLangs: { langs: ["en"], voice: "F2", runs: { en: { done } } } }, { langs: ["ja", "zh-Hans", "th", "ja"], voice: "X9", runs: {} });
    expect(saved).toEqual({ langs: ["ja"], voice: "", runs: { en: { done } } });
    expect(JSON.stringify(saved)).toContain('{"langs":["'); // how the list of such projects is found
    expect(readVoiceLangs({})).toEqual({ langs: [], voice: "", runs: {} });
  });
  it("picks a voice of the same gender and a different second one", () => {
    expect(foreignVoice("", "male")).toBe("M1");
    expect(foreignVoice("F4", "male")).toBe("F4");
    expect(secondForeignVoice("F1", "female")).toBe("F2");
    expect(secondForeignVoice("F1", "male")).toBe("M1");
  });
  it("follows one language from words to video", () => {
    const words = wordsKey(["Hello"]), at = { ready: true, missing: 0, words, key: "k1", live: false };
    const done = { key: "k1", at: "", sec: 1, path: "p" };
    expect(langStatus({ ...at, ready: false, run: {} })).toBe("wait");
    expect(langStatus({ ...at, missing: 2, run: {} })).toBe("translate");
    expect(langStatus({ ...at, run: {} })).toBe("review");
    expect(langStatus({ ...at, run: { approved: words } })).toBe("queue");
    expect(langStatus({ ...at, run: { approved: words, state: "doing" } })).toBe("queue");
    expect(langStatus({ ...at, live: true, run: { approved: words } })).toBe("doing");
    expect(langStatus({ ...at, run: { approved: words, state: "error" } })).toBe("error");
    expect(langStatus({ ...at, run: { approved: words, done } })).toBe("done");
    expect(langStatus({ ...at, key: "k2", run: { approved: words, done } })).toBe("old");
    expect(langStatus({ ...at, words: "other", key: "k2", run: { approved: words, done } })).toBe("review");
  });
  it("reads only approved words and never remakes a video by itself", () => {
    const done = { key: "k", at: "", sec: 1, path: "p" };
    expect(wantsRun({})).toBe(false);
    expect(wantsRun({ approved: "a" })).toBe(true);
    expect(wantsRun({ approved: "a", state: "doing" })).toBe(true);
    expect(wantsRun({ approved: "a", state: "stopped" })).toBe(false);
    expect(wantsRun({ approved: "a", done })).toBe(false);
    expect(wantsRun({ approved: "a", done, state: "want" })).toBe(true);
  });
  it("cuts Japanese, which has no spaces, into short lines", () => {
    const text = "雨が降る夜、父は古い赤い傘を持って、駅の前でずっと私を待っていました。私は何も言えませんでした。";
    const lines = japaneseLines(text).map((l) => l.join(""));
    expect(lines.join("")).toBe(text);
    expect(Math.max(...lines.map((l) => l.length))).toBeLessThanOrEqual(22);
    expect(lines.some((l) => /^[、。]/.test(l))).toBe(false);
    expect(japaneseLines("十年後、あの傘が誰のためのものだったのか、ようやく分かった。").map((l) => l.join(""))).toEqual(["十年後、", "あの傘が誰のためのものだったのか、", "ようやく分かった。"]);
    const cues = chunkSceneSubtitle(text, 1, 10, "ja");
    expect(cues.map((c) => c.text).join("")).toBe(text);
    expect(cues.at(-1)!.end).toBeCloseTo(11);
  });
});
