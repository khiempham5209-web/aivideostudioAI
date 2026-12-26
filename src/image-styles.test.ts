import { test } from "vitest";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { IMAGE_STYLES, cleanImageStyle, imageStyleRule } from "./image-styles.js";

test("every style has its own id, name and preview picture", () => {
  assert.equal(new Set(IMAGE_STYLES.map((s) => s.id)).size, IMAGE_STYLES.length);
  assert.equal(new Set(IMAGE_STYLES.map((s) => s.name)).size, IMAGE_STYLES.length);
  for (const s of IMAGE_STYLES) assert.ok(existsSync(`public/assets/styles/${s.id}.webp`), s.id);
});
test("unknown or empty style means the Story rules decide", () => {
  for (const v of ["", null, undefined, "x", 3]) { assert.equal(cleanImageStyle(v), null); assert.equal(imageStyleRule(v), null); }
});
test("the order carries the chosen style word for word", () => {
  const s = IMAGE_STYLES[1];
  const rule = imageStyleRule(s.id);
  assert.ok(rule?.text.includes(s.name) && rule.text.includes(s.prompt));
});
test("only coloured styles spell out how the accent object stands out", () => {
  for (const s of IMAGE_STYLES) {
    assert.equal(Boolean(imageStyleRule(s.id)?.text.includes("Vật màu điểm nhấn")), Boolean(s.coloured), s.id);
    assert.equal(s.prompt.includes("monochrome"), !s.coloured, s.id);
  }
});
