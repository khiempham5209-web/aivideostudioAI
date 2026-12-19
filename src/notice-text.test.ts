import { describe, expect, it } from "vitest";
import { friendlyJobError, orderNotice, partNotice } from "./notice-text.js";

describe("notice text", () => {
  it("names who, what and the result", () => {
    expect(partNotice("Claude", "thumbnail", "waiting")).toEqual({ kind: "claude_part_review", title: "Claude · Thumbnail · Chờ bạn duyệt" });
    expect(orderNotice("clip_frames", false, { agentName: "Claude" }, null)?.title).toBe("Claude · Khung hình · Chờ bạn duyệt");
    expect(orderNotice("channel_reload", true, {}, "x")?.title).toBe("Muse · Số liệu kênh · Bị lỗi");
  });
  it("stays silent when the parts were reported or the owner closed the order", () => {
    expect(orderNotice("part_revise", false, { projectId: "p", part: "title" }, null)).toBeNull();
    expect(orderNotice("part_revise", true, { projectId: "p", part: "title" }, "Đã thay bằng lệnh sửa mới.")).toBeNull();
    expect(orderNotice("part_revise", true, { part: "title" }, "Hết lượt")?.title).toBe("Muse · Tiêu đề · Bị lỗi");
  });
  it("explains engine errors", () => {
    expect(friendlyJobError("python.exe timed out after 120000ms (hung, no exit)")).toMatch(/quá lâu/);
    expect(friendlyJobError("Cần ít nhất 3 scene")).toBe("Cần ít nhất 3 scene");
  });
});
