import { expect, test } from "vitest";
import { cleanVoiceDefault, readVoiceDefault } from "./voice-default.js";

const known = (id: string) => ["minan", "huyen"].includes(id);

test("keeps valid values and clamps the rest", () => {
  expect(cleanVoiceDefault({ voiceId: "minan", voice2Id: "huyen", speed: 1.2, pitch: -20, volume: 999 }, known))
    .toEqual({ voiceId: "minan", voice2Id: "huyen", speed: 1.2, pitch: -12, volume: 150 });
  expect(cleanVoiceDefault({ voiceId: "minan", voice2Id: "x", speed: "2" }, known))
    .toEqual({ voiceId: "minan", voice2Id: "", speed: 1, pitch: 0, volume: 100 });
  expect(cleanVoiceDefault({ voiceId: "x" }, known)).toBeNull();
});

test("nothing or broken data falls back to minan", () => {
  for (const raw of [null, undefined, "", "{", "[]"]) expect(readVoiceDefault(raw).voiceId).toBe("vieneu-minan-admin");
  expect(readVoiceDefault('{"voiceId":"huyen","speed":1.1}')).toMatchObject({ voiceId: "huyen", speed: 1.1, volume: 100 });
});
