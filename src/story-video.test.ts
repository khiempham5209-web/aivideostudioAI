import { expect, test } from "vitest";
import { autoVideoGaveUp, autoVideoStep, pipelineSceneIds } from "./story-video.js";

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
