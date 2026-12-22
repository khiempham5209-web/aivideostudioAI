import { storyTransition } from "./render/scene-transitions.js";
import { expect, test } from "vitest";
import { storyCues, storyPieces, type StoryScene } from "./story-timeline.js";
import { cleanSubtitleMode, fillTranslations, matchSubmitted, secondLang, toSrt, zipFiles } from "./subtitles.js";
import { readSubtitlePlan } from "./subtitle-langs.js";
import { timelineCuts } from "./render/timeline-renderer.js";

const scene = (i: number, more: Partial<StoryScene> = {}): StoryScene => ({ id: `s${i}`, text: `Câu kể số ${i} của truyện hôm nay.`, voiceSec: 2 + i / 7, assetId: `a${i}`, kind: "image", fileSec: 0, trimIn: 0, trimEnd: null, ...more });
const opts = { transition: "mix", voice: { id: "v", sec: 40 }, width: 1920, height: 1080 };

test("scenes touch each other and end with the final's hold", () => {
  const scenes = Array.from({ length: 12 }, (_, i) => scene(i));
  const pieces = storyPieces(scenes, opts), video = pieces.filter((p) => p.track === "video");
  expect(video).toHaveLength(12);
  for (let i = 1; i < 12; i++) expect(Math.abs(video[i - 1].startTime + video[i - 1].duration - video[i].startTime)).toBeLessThan(0.002);
  const total = scenes.reduce((s, x) => s + x.voiceSec, 0) + 11 * 0.3 + 3;
  expect(Math.abs(video[11].startTime + video[11].duration - total)).toBeLessThan(0.02);
  expect(pieces.filter((p) => p.track === "transition").map((p) => p.textContent).slice(0, 6)).toEqual(["fade", "wipel", "fade", "zoom", "fade", "pushl"]);
});
test("a short clip is slowed down at most 1.5 times, a long one is not", () => {
  const [a, b, c] = storyPieces([scene(0, { kind: "video", voiceSec: 5.7, fileSec: 5 }), scene(1, { kind: "video", voiceSec: 9, fileSec: 2 }), scene(2, { kind: "video", fileSec: 60 })], opts).filter((p) => p.track === "video");
  expect(a.more?.speed).toBeCloseTo(5 / 6, 2);
  expect(b.more?.speed).toBeCloseTo(1 / 1.5, 2);
  expect(c.more?.speed).toBeUndefined();
});
test("cues start after the leading silence and stay inside their scene", () => {
  const cues = storyCues([{ text: "Một câu rất dài để phải chia ra thành nhiều dòng phụ đề khác nhau trên màn hình", voiceSec: 6 }, { text: "Hết.", voiceSec: 1 }]);
  expect(cues[0].start).toBeCloseTo(0.3); expect(cues.length).toBeGreaterThan(2);
  expect(cues.at(-1)!.start).toBeCloseTo(6.6);
  expect(toSrt(cues.slice(0, 1))).toMatch(/^1\n00:00:00,300 --> 00:00:0\d,\d{3}\nMột câu/);
});
test("long timelines are split inside clips, short ones are not", () => {
  const clips = Array.from({ length: 40 }, (_, i) => ({ start_time: i * 3, duration: 3 }));
  const cuts = timelineCuts(clips, 120);
  expect(cuts[0]).toBe(0); expect(cuts.at(-1)).toBe(3600); expect(cuts.length).toBeGreaterThan(3);
  for (const c of cuts.slice(1, -1)) expect((c / 30) % 3).toBeCloseTo(1.8, 1);
  expect(timelineCuts(clips.slice(0, 12), 36)).toEqual([0, 1080]);
});
test("only missing lines are asked for, lost ones again", async () => {
  const known: Record<string, string> = {}; let calls = 0;
  const ask = async (g: string[]) => { calls++; return g.map((l, i) => (calls === 1 && i === 1 ? undefined : `EN ${l}`)); };
  expect(await fillTranslations(["a", "b", "c"], known, ask)).toEqual(["EN a", "EN b", "EN c"]);
  expect(calls).toBe(2);
  await fillTranslations(["b", "a"], known, ask); expect(calls).toBe(2);
  await expect(fillTranslations(["x"], {}, async () => [])).rejects.toThrow("chưa dịch");
});
test("an agent's lines are matched by number, Vietnamese sent back is refused", () => {
  const r = matchSubmitted(["Tôi về nhà lúc chiều", "Mai"], [{ i: 1, text: "Tôi về nhà lúc chiều" }, { i: 2, text: "Mai" }, { i: 9, text: "x" }, { i: 1, text: " I got  home " }]);
  expect(r).toEqual({ pairs: [{ from: "Mai", to: "Mai" }, { from: "Tôi về nhà lúc chiều", to: "I got home" }], untranslated: 1 });
  expect(matchSubmitted(["a"], "x").pairs).toEqual([]);
});
test("subtitle choices read back safely", () => {
  expect(cleanSubtitleMode("both:ja")).toBe("both:ja"); expect(secondLang("both")).toBe("en"); expect(secondLang("both:ja")).toBe("ja");
  expect(cleanSubtitleMode("both:toString")).toBe("vi"); expect(secondLang("none")).toBeNull();
  expect(readSubtitlePlan('{"langs":["en","xx","en"],"worker":"agent:x"}')).toEqual({ langs: ["en"], worker: "Muse", auto: true, savedAt: "" });
  expect(readSubtitlePlan("hỏng").langs).toEqual([]);
  expect(zipFiles([{ name: "a", text: "b" }]).subarray(0, 4).toString("latin1")).toBe("PK\x03\x04");
});
test("pictures stay still unless the owner wants them to move", () => {
  const video = (motion?: "" | "in" | "mix") => storyPieces([0, 1, 2, 3].map((i) => scene(i)), { ...opts, motion }).filter((p) => p.track === "video").map((p) => Object.keys(p.more ?? {}).join());
  expect(new Set(video())).toEqual(new Set(["fx_json"]));
  expect(new Set(video("in"))).toEqual(new Set(["fx_json,kf_scale_from,kf_scale_to"]));
  expect(video("mix").some((k) => /kf_[xy]_from/.test(k))).toBe(true);
  expect([storyTransition(undefined), storyTransition(""), storyTransition("mix")]).toEqual(["fade", "", "mix"]);
});
