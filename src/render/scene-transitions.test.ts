import { describe, expect, it } from "vitest";
import { TRANSITION_FRAMES, cleanTransition, transitionFrames, transitionInto } from "./scene-transitions.js";

describe("scene transitions", () => {
  it("treats unknown values as a straight cut", () => {
    for (const bad of [undefined, null, 3, "", "toString", "xfade"]) expect(cleanTransition(bad)).toBe("");
    expect(cleanTransition("mix")).toBe("mix");
    expect(transitionInto("", 2)).toBe("");
  });
  it("never transitions into the first scene", () => {
    expect(transitionInto("fade", 0)).toBe("");
    expect(transitionInto("black", 1)).toBe("fadeblack");
    expect([1, 2, 7].map((i) => transitionInto("mix", i))).toEqual(["fade", "smoothleft", "fade"]);
  });
  it("takes at most half of a short scene", () => {
    expect(transitionFrames(300)).toBe(TRANSITION_FRAMES);
    expect(transitionFrames(11)).toBe(5);
    expect([transitionFrames(300, "fade"), transitionFrames(30, "fade"), transitionFrames(300, "zoomin")]).toEqual([24, 15, 15]);
  });
});
