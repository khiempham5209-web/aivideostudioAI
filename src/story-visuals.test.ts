import assert from "node:assert/strict";
import { test } from "vitest";
import { DEFAULT_STORY_RULES, checkSceneVisual, motionSceneTarget, sceneNumberOf, storyVisualState } from "./story-visuals.js";

test("số cảnh chuyển động theo độ dài", () => {
  const t = (sec: number, n = 0) => motionSceneTarget(DEFAULT_STORY_RULES, sec, n);
  assert.deepEqual([30, 60, 180, 300, 600, 750].map((s) => t(s)), [2, 3, 6, 10, 20, 25]);
  assert.equal(t(600, 12), 12);
  assert.equal(motionSceneTarget("SỐ CẢNH CHUYỂN ĐỘNG: 5 phút = 4", 300), 4);
  assert.equal(motionSceneTarget("không có dòng đó", 300), 0);
});
test("số cảnh trong tên file", () => {
  assert.deepEqual(["canh-012.png", "nhip-001.mp4", "scene_3.jpg", "dan-nhan-vat.png", "canh-0.png", "canh-12-b.png"].map(sceneNumberOf), [12, 1, 3, null, null, null]);
});
test("đủ cảnh và đủ clip mới xong", () => {
  const f = (n: number, ext: string) => ({ fileName: `canh-00${n}.${ext}`, mimeType: ext === "mp4" ? "video/mp4" : "image/png" });
  assert.match(storyVisualState([f(1, "png"), f(2, "mp4")], 3, 2).gap, /thiếu hình cảnh 3; mới có 1\/2 clip.*; cảnh 1 phải/);
  assert.equal(storyVisualState([f(1, "mp4"), f(2, "png"), f(3, "mp4")], 3, 2).complete, true);
});
test("đo file", () => {
  assert.deepEqual(checkSceneVisual("video", "16:9", { width: 1280, height: 720, durationSec: 4 }), []);
  assert.equal(checkSceneVisual("video", "16:9", { width: 720, height: 1280, durationSec: 1 }).length, 2);
});
