import { expect, test } from "vitest";
import { nextWorkLog, withWorkLog } from "./work-log.js";

type Parts = Record<string, unknown>;
const at = (min: number, sec = 0) => new Date(Date.UTC(2026, 11, 26, 7, min, sec)).toISOString();
/** Lưu lần lượt nhiều bản, trả nhật ký cuối. */
function run(steps: Array<[string, Parts]>, first: Parts = {}) {
  let now: Parts = first;
  for (const [time, change] of steps) { const next = { ...now, ...change }; now = { ...next, log: nextWorkLog(now, next, time) }; }
  return now.log as Array<Record<string, unknown>>;
}
const muse = (status: string, more: Parts = {}) => ({ status, provider: "Muse", ...more });
const files = (n: number) => Array.from({ length: n }, (_, i) => ({ fileName: `canh-${i + 1}.png` }));

test("one agent, several parts: time is never counted twice", () => {
  const log = run([
    [at(0), { script: muse("doing"), illustrations: muse("doing"), thumbnail: muse("doing") }],
    [at(10), { script: muse("review") }],
    [at(30), { script: muse("doing", { approvedAt: at(30) }) }],
    [at(31), { script: muse("done", { approvedAt: at(30) }) }],
    [at(35), { illustrations: muse("doing", { files: files(5) }) }],
    [at(40), { illustrations: muse("doing", { files: files(9) }) }],
    [at(45), { illustrations: muse("done", { files: files(10) }) }],
    [at(50, 20), { thumbnail: muse("review") }],
  ]);
  expect(log.filter((r) => r.sec != null).map((r) => [r.ev, r.part, r.sec])).toEqual([
    ["submit", "script", 600], ["deliver", "illustrations", 600], ["done", "illustrations", 300], ["submit", "thumbnail", 320],
  ]);
  expect(log.find((r) => r.ev === "deliver")).toMatchObject({ n: 9, have: 9, at: at(40) });
  expect(log.filter((r) => r.part === "script").map((r) => r.ev)).toEqual(["start", "submit", "approve"]);
});

test("pause stops the clock, resume starts it again", () => {
  const log = run([
    [at(0), { illustrations: muse("doing") }],
    [at(5), { illustrations: muse("cancelled"), paused: { parts: ["illustrations"] } }],
    [at(50), { illustrations: muse("doing") }],
    [at(52), { illustrations: muse("done"), paused: undefined }],
  ]);
  expect(log.map((r) => [r.ev, r.sec])).toEqual([["start", undefined], ["pause", 300], ["resume", undefined], ["done", 120]]);
});

test("reject keeps the reason; voice and video belong to this machine", () => {
  const log = run([
    [at(0), { voice: { status: "doing" } }],
    [at(6, 4), { voice: { status: "done" } }],
    [at(7), { thumbnail: muse("review") }],
    [at(8), { thumbnail: muse("doing", { lastRejectedAt: at(8), lastRejectReason: "chữ hơi nhỏ" }) }],
    [at(17, 5), { thumbnail: muse("review", { lastRejectedAt: at(8) }) }],
  ]);
  expect(log.map((r) => [r.ev, r.who, r.sec])).toEqual([["start", "exe", undefined], ["done", "exe", 364], ["submit", "Muse", undefined], ["reject", "owner", undefined], ["submit", "Muse", 545]]);
  expect(log[3].note).toBe("chữ hơi nhỏ");
});

test("work already running before the log existed gets no made-up time", () => {
  expect(run([[at(9), { script: muse("done") }]], { script: muse("doing") })).toEqual([{ at: at(9), part: "script", ev: "done", who: "Muse" }]);
});

test("a writer holding an old copy cannot erase the log", () => {
  const first = withWorkLog("{}", JSON.stringify({ script: muse("doing") }), at(0));
  const second = withWorkLog(first, JSON.stringify({ script: muse("done"), log: [] }), at(3));
  expect((JSON.parse(second) as { log: unknown[] }).log).toHaveLength(2);
  expect(withWorkLog(first, "hỏng", at(4))).toBe("hỏng");
});

test("clip by clip: each frame and clip has its own line, joining is the exe's", () => {
  const plan = (status: string, frames: string[], clips: string[], more: Parts = {}) => ({
    clipMode: { enabled: true, maker: "Muse" },
    clipPlan: { status, scriptKey: "k", createdAt: "c", items: frames.map((s, i) => ({ n: i + 1, frame: { status: s }, clip: { status: clips[i], ...((more.clip as Parts[])?.[i] ?? {}) } })) },
  });
  const video = (status: string, provider = "Muse", more: Parts = {}) => ({ video: { status, provider, ...more } });
  const log = run([
    [at(0), { ...plan("frames", ["doing", "doing"], ["todo", "todo"]), ...video("doing") }],
    [at(5), { ...plan("frames", ["review", "doing"], ["todo", "todo"]), ...video("review") }],
    [at(8), { ...plan("frames", ["review", "review"], ["todo", "todo"]), ...video("review") }],
    [at(9), { ...plan("clips", ["done", "done"], ["doing", "doing"]), ...video("doing") }],
    [at(12), { ...video("cancelled"), paused: { parts: ["video"] } }],
    [at(20), { ...video("doing") }],
    [at(20), { paused: undefined }],
    [at(24), { ...plan("clips", ["done", "done"], ["review", "doing"]), ...video("review") }],
    [at(25), { ...plan("clips", ["done", "done"], ["doing", "doing"], { clip: [{ reason: "sai màu" }] }), ...video("doing") }],
    [at(28), { ...plan("clips", ["done", "done"], ["review", "review"]), ...video("review") }],
    [at(29), { ...plan("ready", ["done", "done"], ["done", "done"]), ...video("doing", "exe") }],
    [at(29), { ...plan("assembling", ["done", "done"], ["done", "done"]), ...video("doing", "exe") }],
    [at(30), { ...plan("final", ["done", "done"], ["done", "done"]), ...video("review", "exe") }],
    [at(31), { ...video("done", "exe") }],
  ]);
  expect(log.map((r) => [r.ev, r.who, r.slot ?? "", r.clip ?? "", r.sec ?? ""])).toEqual([
    ["start", "owner", "frame", "", ""],
    ["submit", "Muse", "frame", 1, 300], ["submit", "Muse", "frame", 2, 180],
    ["approve", "owner", "frame", 1, ""], ["approve", "owner", "frame", 2, ""],
    ["pause", "owner", "", "", 180], ["resume", "owner", "", "", ""],
    ["submit", "Muse", "clip", 1, 240],
    ["reject", "owner", "clip", 1, ""],
    ["submit", "Muse", "clip", 1, 180], ["submit", "Muse", "clip", 2, 0],
    ["approve", "owner", "clip", 1, ""], ["approve", "owner", "clip", 2, ""],
    ["start", "exe", "", "", ""], ["submit", "exe", "", "", 60], ["approve", "owner", "", "", ""],
  ]);
});

test("pictures drawn on this machine: the cast stage has its own lines", () => {
  const exe = (status: string, cast: string, more: Parts = {}) => ({ illustrations: { status, provider: "exe", cast: { status: cast, people: [] }, ...more } });
  const log = run([
    [at(-60), { illustrations: { status: "doing", provider: "exe" } }],
    [at(0), exe("doing", "draw")],
    [at(3), exe("review", "review")],
    [at(5), exe("doing", "draw")],
    [at(6), exe("review", "review")],
    [at(8), exe("doing", "ok", { approvedAt: at(8) })],
    [at(18), exe("review", "ok", { files: files(8) })],
    [at(20), exe("doing", "ok", { files: files(8), redo: [{ n: 3 }] })],
    [at(21), exe("review", "ok", { files: files(8) })],
    [at(22), exe("done", "ok", { files: files(8), approvedAt: at(22) })],
  ]);
  expect(log.map((r) => [r.ev, r.who, r.cast ?? false, r.sec ?? 0])).toEqual([
    ["start", "exe", true, 0], ["submit", "exe", true, 180], ["redo", "owner", true, 0], ["submit", "exe", true, 60], ["approve", "owner", true, 0],
    ["submit", "exe", false, 600], ["redo", "owner", false, 0], ["submit", "exe", false, 60], ["approve", "owner", false, 0],
  ]);
});
