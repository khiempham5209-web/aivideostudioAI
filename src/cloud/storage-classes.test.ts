import { describe, expect, it } from "vitest";
import {
  classifyStorage,
  computeExpiresAt,
  decideSweepAction,
  parseR2Key,
  type SweepItem,
} from "./storage-classes.js";

const NOW = new Date("2026-12-04T00:00:00.000Z");
const daysAgo = (days: number) => new Date(NOW.getTime() - days * 24 * 60 * 60 * 1000).toISOString();

function item(overrides: Partial<SweepItem>): SweepItem {
  return {
    ref: "asset:a1",
    uri: "r2://bucket/owner/p1/source/file.mp4",
    projectId: "p1",
    fileName: "file.mp4",
    sizeBytes: 1024,
    storageClass: "project_asset",
    expiresAt: null,
    trashedAt: null,
    localSaved: false,
    projectUpdatedAt: NOW.toISOString(),
    ...overrides,
  };
}

describe("classifyStorage", () => {
  it("classifies render video output as final_output", () => {
    expect(classifyStorage({ category: "output", fileName: "video.mp4" })).toBe("final_output");
  });

  it("classifies render sidecars (script/subtitle/thumbnail/voice) as project_asset", () => {
    expect(classifyStorage({ category: "output", fileName: "script.json" })).toBe("project_asset");
    expect(classifyStorage({ category: "output", fileName: "subtitle.srt" })).toBe("project_asset");
    expect(classifyStorage({ category: "output", fileName: "thumbnail.jpg" })).toBe("project_asset");
    expect(classifyStorage({ category: "output", fileName: "voice.mp3" })).toBe("project_asset");
  });

  it("classifies proxies and scratch files as temp classes", () => {
    expect(classifyStorage({ category: "proxy" })).toBe("proxy");
    expect(classifyStorage({ isProxy: true, category: "source" })).toBe("proxy");
    expect(classifyStorage({ fileName: "clip-proxy.mp4" })).toBe("proxy");
    expect(classifyStorage({ category: "tmp" })).toBe("exchange_tmp");
    expect(classifyStorage({ category: "exchange" })).toBe("exchange_tmp");
  });

  it("defaults uploads, stock and unknown categories to project_asset", () => {
    expect(classifyStorage({ category: "source", assetType: "video" })).toBe("project_asset");
    expect(classifyStorage({ category: "audio" })).toBe("project_asset");
    expect(classifyStorage({ category: "image" })).toBe("project_asset");
    expect(classifyStorage({ category: "something-new" })).toBe("project_asset");
    expect(classifyStorage({})).toBe("project_asset");
  });
});

describe("computeExpiresAt", () => {
  it("gives proxies 7 days and exchange_tmp 72 hours", () => {
    expect(computeExpiresAt("proxy", NOW)).toBe("2026-12-11T00:00:00.000Z");
    expect(computeExpiresAt("exchange_tmp", NOW)).toBe("2026-12-07T00:00:00.000Z");
    expect(computeExpiresAt("draft", NOW)).toBe("2026-12-11T00:00:00.000Z");
  });

  it("never expires project assets or finals", () => {
    expect(computeExpiresAt("project_asset", NOW)).toBeNull();
    expect(computeExpiresAt("final_output", NOW)).toBeNull();
  });
});

describe("parseR2Key", () => {
  it("splits a standard key", () => {
    expect(parseR2Key("owner_at_x.com/p1/output/20260101-video.mp4")).toEqual({
      owner: "owner_at_x.com",
      projectId: "p1",
      category: "output",
      fileName: "20260101-video.mp4",
    });
  });

  it("returns nulls for foreign keys", () => {
    expect(parseR2Key("random.bin").projectId).toBeNull();
  });
});

describe("decideSweepAction", () => {
  it("auto-deletes expired temp classes only", () => {
    expect(decideSweepAction(item({ storageClass: "proxy", expiresAt: daysAgo(1) }), NOW).action).toBe("delete_now");
    expect(decideSweepAction(item({ storageClass: "exchange_tmp", expiresAt: daysAgo(1) }), NOW).action).toBe("delete_now");
    expect(decideSweepAction(item({ storageClass: "draft", expiresAt: daysAgo(1) }), NOW).action).toBe("delete_now");
  });

  it("keeps temp classes that have not expired", () => {
    const future = new Date(NOW.getTime() + 60_000).toISOString();
    expect(decideSweepAction(item({ storageClass: "proxy", expiresAt: future }), NOW).action).toBe("keep");
  });

  it("never auto-deletes an unsaved final; saved finals still need confirm", () => {
    const unsaved = decideSweepAction(item({ storageClass: "final_output", localSaved: false }), NOW);
    expect(unsaved).toEqual({ action: "needs_confirm", reason: "final_not_saved" });
    const saved = decideSweepAction(item({ storageClass: "final_output", localSaved: true }), NOW);
    expect(saved).toEqual({ action: "needs_confirm", reason: "final_saved_clearable" });
  });

  it("keeps active project assets, flags inactive ones for confirm", () => {
    expect(decideSweepAction(item({}), NOW).action).toBe("keep");
    const stale = decideSweepAction(item({ projectUpdatedAt: daysAgo(45) }), NOW);
    expect(stale).toEqual({ action: "needs_confirm", reason: "inactive_project" });
  });

  it("flags orphans and unclassified items for confirm, never auto", () => {
    const orphan = decideSweepAction(
      item({ ref: "orphan:r2://bucket/x", storageClass: null, sizeBytes: 60 * 1024 * 1024 }),
      NOW,
    );
    expect(orphan).toEqual({ action: "needs_confirm", reason: "orphan_large" });
    const unclassified = decideSweepAction(item({ storageClass: null }), NOW);
    expect(unclassified.action).toBe("needs_confirm");
  });

  it("deletes trashed items only after the 7-day grace", () => {
    expect(decideSweepAction(item({ trashedAt: daysAgo(8) }), NOW)).toEqual({
      action: "delete_now",
      reason: "trashed_past_grace",
    });
    expect(decideSweepAction(item({ trashedAt: daysAgo(2) }), NOW).action).toBe("keep");
  });
});
