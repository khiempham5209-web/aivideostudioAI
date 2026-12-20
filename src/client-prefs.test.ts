import { describe, expect, it } from "vitest";
import { mergeClientPrefs } from "./client-prefs.js";

const pack = (savedAt: number, prefs: object, stamps?: object) => JSON.stringify({ savedAt, prefs, stamps });
const merged = (a: string | null, b: string | null) => JSON.parse(mergeClientPrefs(a, b)!) as { prefs: Record<string, unknown>; stamps: Record<string, number> };

describe("mergeClientPrefs", () => {
  const app = pack(10, { channelLinks: { facebook: "f" }, activeProjectId: "p1" }, { channelLinks: 10, activeProjectId: 5 });
  it("giữ mục mà bản lưu sau không biết, dù bản đó là trang web cũ", () => {
    for (const web of [pack(99, { activeProjectId: "p2" }, { activeProjectId: 99 }), pack(99, { pageSizes: { r2: 50 } })])
      for (const r of [merged(app, web), merged(web, app)]) expect(r.prefs.channelLinks).toEqual({ facebook: "f" });
    expect(merged(app, pack(99, { activeProjectId: "p2" }, { activeProjectId: 99 })).prefs.activeProjectId).toBe("p2");
  });
  it("mục đã xóa không sống lại", () => {
    const gone = pack(20, {}, { channelLinks: 20 });
    expect("channelLinks" in merged(app, gone).prefs).toBe(false);
    expect("channelLinks" in merged(gone, app).prefs).toBe(false);
  });
  it("bản cũ chưa có giờ từng mục thì theo gói lưu sau; gói hỏng thì bỏ qua", () => {
    expect(merged(pack(1, { a: 1, b: 1 }), pack(2, { a: 2 })).prefs).toEqual({ a: 2, b: 1 });
    expect(mergeClientPrefs(app, "hỏng")).toBe(app);
    expect(mergeClientPrefs(null, app)).toBe(app);
  });
});
