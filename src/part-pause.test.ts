import { expect, test } from "vitest";
import { nextWorkLog } from "./work-log.js";
const t = (m: number) => new Date(Date.UTC(2026, 11, 28, 1, m)).toISOString();
test("pausing one part leaves the others running, and handing over names the new worker", () => {
  const cfg = { illustrations: "Muse", thumbnail: "Muse" }, muse = (status: string) => ({ status, provider: "Muse" });
  const steps: Array<[string, Record<string, unknown>]> = [
    [t(0), { workConfig: cfg, illustrations: muse("doing"), thumbnail: muse("doing") }],
    [t(5), { workConfig: cfg, illustrations: muse("cancelled"), thumbnail: muse("doing"), paused: { parts: ["illustrations"] } }],
    [t(6), { workConfig: { ...cfg, illustrations: "exe" }, illustrations: { status: "doing", provider: "exe" }, thumbnail: muse("doing"), paused: { parts: ["illustrations"] } }],
    [t(9), { workConfig: { ...cfg, illustrations: "exe" }, illustrations: { status: "doing", provider: "exe" }, thumbnail: muse("done") }],
  ];
  let before: Record<string, unknown> = {};
  for (const [at, next] of steps) before = { ...next, log: nextWorkLog(before, next, at) };
  const log = before.log as Array<{ ev: string; part?: string; for?: string }>;
  expect(log.map((r) => [r.ev, r.part, r.for])).toEqual([["start", "illustrations", "Muse"], ["start", "thumbnail", "Muse"], ["pause", "illustrations", "Muse"], ["handover", "illustrations", "exe"], ["done", "thumbnail", undefined]]);
});
