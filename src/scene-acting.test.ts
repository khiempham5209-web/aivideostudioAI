import { test } from "vitest";
import assert from "node:assert/strict";
import { actingRuleText, cleanMotionMode, readActing } from "./scene-acting.js";
import { LOCKED_SCENE_RULES, clipRuleText, clipSlotProblem, storyVisualState } from "./story-visuals.js";

const person = (speaks?: unknown) => ({ who: " the  boy ", mood: "sad", speaks });

test("đọc thông tin cử động agent gửi", () => {
  assert.deepEqual(readActing(null), { acting: null, error: "" });
  assert.deepEqual(readActing(JSON.stringify({ people: [person(true), person("yes")], hand: "" })).acting,
    { people: [{ who: "the boy", mood: "sad", speaks: true }, { who: "the boy", mood: "sad", speaks: false }] });
  assert.equal(readActing({ people: [person()], hand: " his hand " }).acting?.hand, "his hand");
});
test("sai form thì nói rõ vì sao", () => {
  const why = (v: unknown) => readActing(v).error;
  assert.match(why("{x"), /JSON/);
  assert.match(why({ people: [] }), /people/);
  assert.match(why("5"), /people/);
  assert.match(why({ people: [person(), person(), person(), person()] }), /tối đa 3/);
  assert.match(why({ people: [person(true), person(true)] }), /chỉ một người nói/);
  assert.match(why({ people: [{ who: "a" }] }), /who.*mood/);
});
test("mẫu trong lệnh gửi agent là mẫu app nhận được", () => {
  const sample = actingRuleText("").match(/&acting=(\{.*?\})\. /)?.[1];
  assert.equal(readActing(sample).acting?.people.length, 2);
  assert.match(actingRuleText(clipRuleText(6, 30, true)), /KHÔNG tạo clip MP4.*ĐÚNG 6 cảnh cử động.*TRÁI SANG PHẢI/s);
  assert.ok(!clipRuleText(6, 30, true).includes("clip"));
});
test("tranh kèm acting được tính là cảnh chuyển động", () => {
  const f = (n: number, acting?: unknown) => ({ fileName: `canh-00${n}.png`, mimeType: "image/png", acting });
  assert.match(storyVisualState([f(1), f(2, {})], 2, 2, false, true).gap, /1\/2 cảnh cử động/);
  assert.equal(storyVisualState([f(1, {}), f(2)], 2, 1, false, true).complete, true);
  assert.ok(clipSlotProblem([f(1, {})], 2, 2, 1));
});
test("dự án cũ giữ cách cũ; quy tắc tâm trạng luôn có", () => {
  assert.deepEqual([undefined, "x", "clip", "acting"].map(cleanMotionMode), ["clip", "clip", "clip", "acting"]);
  assert.ok(LOCKED_SCENE_RULES.some((r) => r.includes("người nghe ngậm miệng")));
});
