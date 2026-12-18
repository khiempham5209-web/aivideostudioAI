import { expect, test } from "vitest";
import { buildClipPlan, checkSubmission, MAX_CLIP_SEC, planPartStatus, retimePlan } from "./clip-plan.js";

const words = (n: number) => Array.from({ length: n }, (_, i) => `t${i}`).join(" ");
const scenes = [
  { voiceText: `${words(14)}. ${words(16)}.`, visual: "phòng tối" },
  { voiceText: `${words(33)}.`, visual: "trần nhà" },
  { voiceText: `${words(20)}. ${words(13)}.`, visual: "cận cảnh đèn" },
  { voiceText: `${words(30)}.`, visual: "Ômaichi cười" },
];

test("a 30 s script becomes 4 clips cut at scene borders, nothing lost", () => {
  const plan = buildClipPlan(scenes, 30, "9:16");
  expect(plan.items.map((i) => i.visual)).toEqual(scenes.map((s) => s.visual));
  expect(plan.items.map((i) => i.voiceText).join(" ")).toBe(scenes.map((s) => s.voiceText).join(" "));
  expect(plan.items[0].start).toBe(0);
  plan.items.slice(1).forEach((item, i) => expect(item.start).toBe(plan.items[i].end));
  expect(plan.totalSec).toBe(30.4);
});

test("no clip goes over the limit, even for one long sentence", () => {
  for (const input of [[{ voiceText: words(200) }], [{ voiceText: `${words(90)}, ${words(10)}.` }, { voiceText: words(3) }]]) {
    const plan = buildClipPlan(input, 45, "9:16");
    plan.items.forEach((item) => expect(item.durationSec).toBeLessThanOrEqual(MAX_CLIP_SEC + 0.5));
    expect(plan.items[1].continues).toBe(true);
  }
});

test("a very short script stays one clip; an empty one is refused", () => {
  expect(buildClipPlan([{ voiceText: "Chào bạn." }], 2, "9:16").items).toHaveLength(1);
  expect(() => buildClipPlan([{ voiceText: " " }], 10, "9:16")).toThrow();
});

test("a new voice only moves the timings", () => {
  const plan = buildClipPlan(scenes, 30, "9:16");
  const slower = retimePlan(plan, 33);
  expect(slower.totalSec).toBe(33.4);
  expect(slower.items.map((i) => i.voiceText)).toEqual(plan.items.map((i) => i.voiceText));
});

test("submissions are measured", () => {
  const item = buildClipPlan(scenes, 30, "9:16").items[0];
  expect(checkSubmission("frame", item, "9:16", { width: 1080, height: 1920 })).toEqual([]);
  expect(checkSubmission("frame", item, "9:16", { width: 1920, height: 1080 })[0]).toContain("Sai tỉ lệ");
  expect(checkSubmission("clip", item, "9:16", { width: 720, height: 1280, durationSec: 3 })[0]).toContain("Quá ngắn");
  expect(checkSubmission("clip", item, "9:16", { width: 720, height: 1280, durationSec: 8 })).toEqual([]);
  expect(checkSubmission("clip", item, "9:16", null)).toHaveLength(1);
});

test("the Video row asks for approval while something waits", () => {
  const plan = buildClipPlan(scenes, 30, "9:16");
  expect(planPartStatus(plan).status).toBe("doing");
  plan.items[0].frame.status = "review";
  expect(planPartStatus(plan).status).toBe("review");
});
