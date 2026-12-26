import { describe, expect, it, test } from "vitest";
import { EXE_BUSY_NOTES, settledPart, autoVideoGaveUp, autoVideoStep, pipelineSceneIds } from "./story-video.js";

test("scenes sharing a key get their own id, others keep theirs", () => {
  expect(pipelineSceneIds(["hook", "body-1", "outro", "outro", null])).toEqual(["hook", "body-1", "outro-canh-3", "outro-canh-4", "scene-5"]);
  const ids = pipelineSceneIds(["a", "a", "a-canh-1", "", "scene-4"]);
  expect(new Set(ids).size).toBe(5);
});

const base = { key: "k", voiceId: "v", missingVoices: 0, hasOutput: false };
test("joins once, again only for new material or a cut-off run", () => {
  expect(autoVideoStep(base)).toBe("render");
  expect(autoVideoStep({ ...base, videoStatus: "waiting", auto: { key: "k", tries: 1 } })).toBe("wait");
  expect(autoVideoStep({ ...base, videoStatus: "error", auto: { key: "k", tries: 1 } })).toBe("render");
  expect(autoVideoStep({ ...base, videoStatus: "error", auto: { key: "k", tries: 3 } })).toBe("wait");
  expect(autoVideoStep({ ...base, videoStatus: "doing", auto: { key: "k", tries: 1 } })).toBe("render");
  expect(autoVideoStep({ ...base, videoStatus: "doing", auto: { key: "k", tries: 3 } })).toBe("render");
  expect(autoVideoStep({ ...base, videoStatus: "doing", auto: { key: "k", tries: 6 } })).toBe("wait");
  expect(autoVideoStep({ ...base, videoStatus: "todo", hasOutput: true, auto: { key: "k", tries: 6 } })).toBe("render");
  expect(autoVideoGaveUp("k", "doing", { key: "k", tries: 6 })).toBe(true);
  expect(autoVideoGaveUp("k", "doing", { key: "k", tries: 5 })).toBe(false);
  expect(autoVideoStep({ ...base, videoStatus: "waiting", hasOutput: true, auto: { key: "old", tries: 1 } })).toBe("render");
});
test("leaves approved, cancelled and hand-made videos alone", () => {
  expect(autoVideoStep({ ...base, videoStatus: "done", auto: { key: "old" } })).toBe("wait");
  expect(autoVideoStep({ ...base, videoStatus: "cancelled" })).toBe("wait");
  expect(autoVideoStep({ ...base, hasOutput: true })).toBe("wait");
  expect(autoVideoStep({ ...base, videoStatus: "waiting" })).toBe("wait");
});
test("missing scene voices are made first, one time", () => {
  expect(autoVideoStep({ ...base, missingVoices: 9 })).toBe("voice");
  expect(autoVideoStep({ ...base, missingVoices: 9, auto: { voiceFixedFor: "v" } })).toBe("wait");
  expect(autoVideoStep({ ...base, auto: { voiceFixedFor: "old" } })).toBe("render");
});

describe("settledPart", () => {
  const now = Date.parse("2026-12-23T12:00:00Z");
  const base = { part: "video" as const, status: "doing", note: EXE_BUSY_NOTES.timeline, updatedAt: "2026-12-23T11:00:00Z", hasResult: true, now, graceMs: 600_000 };
  it("puts a stopped export back to what is there", () => {
    expect(settledPart({ ...base, job: { status: "cancelled" } })?.status).toBe("done");
    expect(settledPart({ ...base, hasResult: false, job: { status: "cancelled" } })?.status).toBe("todo");
    expect(settledPart({ ...base, hasResult: false, job: { status: "failed", error: "đứt" } })).toEqual({ status: "error", note: "Chưa có video: đứt" });
  });
  it("leaves running work, agents, fresh rows and auto joins alone", () => {
    expect(settledPart({ ...base, job: { status: "running" } })).toBeNull();
    expect(settledPart({ ...base, note: "Đã giao Muse, đang xử lý", job: { status: "failed" } })).toBeNull();
    expect(settledPart({ ...base, updatedAt: "2026-12-23T11:55:00Z", job: { status: "cancelled" } })).toBeNull();
    expect(settledPart({ ...base, auto: true, job: { status: "failed" } })).toBeNull();
  });
});
