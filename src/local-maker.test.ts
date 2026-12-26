import { test } from "vitest";
import assert from "node:assert/strict";
import { judgeMaker, parseGpu } from "./local-maker.js";

test("reads the biggest card, or none", () => {
  assert.deepEqual(parseGpu("NVIDIA GeForce GT 710, 1024\r\nNVIDIA GeForce RTX 3060, 12288\r\n"), { name: "NVIDIA GeForce RTX 3060", gb: 12 });
  assert.equal(parseGpu(""), null);
});
test("says plainly why a machine cannot make pictures", () => {
  assert.match(judgeMaker(null, true, "hình").text, /không có card NVIDIA/);
  assert.match(judgeMaker({ name: "a", gb: 1 }, true, "tranh cử động").text, /chỉ có 1 GB/);
  assert.match(judgeMaker({ name: "a", gb: 12 }, false, "tranh cử động").text, /chưa cài/);
  assert.ok(judgeMaker({ name: "a", gb: 12 }, true, "hình").ok);
  assert.equal(judgeMaker({ name: "a", gb: 6 }, true, "hình").ok, false);
});
