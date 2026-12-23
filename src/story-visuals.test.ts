import assert from "node:assert/strict";
import { test } from "vitest";
import { DEFAULT_STORY_RULES, checkSceneVisual, cleanMotionClips, clipRuleText, clipSlotProblem, clipZones, storyClipTarget, thirds, motionSceneTarget, sceneNumberOf, storyVisualState } from "./story-visuals.js";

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
test("số clip chủ đặt thắng số tự tính", () => {
  assert.deepEqual([10, "12", 0, "", null, undefined, -1, 2.5, 500].map(cleanMotionClips), [10, 12, 0, null, null, null, null, null, null]);
  assert.equal(storyClipTarget(10, DEFAULT_STORY_RULES, 500, 150), 10);
  assert.equal(storyClipTarget(undefined, DEFAULT_STORY_RULES, 600, 150), 20);
  assert.equal(storyClipTarget(10, DEFAULT_STORY_RULES, 500, 4), 4);
});
test("nộp thế nào cũng ra đúng số clip, chia đều ba đoạn, có cảnh 1", () => {
  assert.deepEqual(thirds(10), [4, 3, 3]);
  assert.deepEqual(clipZones(150), [[1, 50], [51, 100], [101, 150]]);
  for (let scenes = 1; scenes <= 40; scenes += 1) for (let want = 1; want <= scenes; want += 1) {
    for (const order of [Array.from({ length: scenes }, (_, i) => i + 1), Array.from({ length: scenes }, (_, i) => scenes - i)]) {
      const files: Array<{ fileName: string; mimeType: string }> = [];
      for (const n of order) if (!clipSlotProblem(files, n, scenes, want)) files.push({ fileName: `canh-${n}.mp4`, mimeType: "video/mp4" });
      assert.equal(files.length, want, `${want}/${scenes}`);
      assert.ok(files.some((f) => f.fileName === "canh-1.mp4"));
    }
  }
  const full = [{ fileName: "canh-001.mp4", mimeType: "video/mp4" }];
  assert.equal(clipSlotProblem(full, 1, 9, 1), "");
  assert.match(clipSlotProblem(full, 5, 9, 1), /đúng 1 clip và đã đủ/);
  assert.match(clipRuleText(10, 150), /ĐÚNG 10 clip.*4 clip ở đoạn đầu \(cảnh 1-50\)/);
});
test("hết lượt thì đủ tranh là xong", () => {
  const files = [{ fileName: "canh-1.png", mimeType: "image/png" }, { fileName: "canh-2.png", mimeType: "image/png" }];
  assert.equal(storyVisualState(files, 2, 1).complete, false);
  assert.equal(storyVisualState(files, 2, 1, true).complete, true);
  assert.equal(storyVisualState(files, 3, 1, true).complete, false);
});
