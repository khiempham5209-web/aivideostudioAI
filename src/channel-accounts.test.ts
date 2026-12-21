import { describe, expect, it } from "vitest";
import { channelAccounts, channelBase, readAccountKey, tiktokConnectionId } from "./channel-accounts.js";

describe("nhiều tài khoản mỗi nền tảng", () => {
  it("nhận ra nền tảng gốc", () => {
    expect(channelBase("tiktok-ab12")).toBe("tiktok");
    for (const same of ["tiktok", "khac-ab12", "tiktok-", "tiktok-A b"]) expect(channelBase(same)).toBe(same);
  });
  it("mã lạ quay về tài khoản chính", () => {
    expect(readAccountKey("youtube-x1", "youtube")).toBe("youtube-x1");
    for (const bad of [undefined, "tiktok-x1", "youtube-#", {}]) expect(readAccountKey(bad, "youtube")).toBe("youtube");
  });
  it("liệt kê tài khoản, chịu được cấu hình hỏng", () => {
    expect(channelAccounts(JSON.stringify({ extra: [{ key: "tiktok-b" }, { key: "x" }, { key: "khac-1" }, null] }), "tiktok")).toEqual(["tiktok", "tiktok-b"]);
    for (const bad of [null, "{", "null"]) expect(channelAccounts(bad, "tiktok")).toEqual(["tiktok"]);
  });
  it("kết nối cũ giữ nguyên khóa", () => {
    expect(tiktokConnectionId("a@x.test", "tiktok")).toBe("a@x.test");
    expect(tiktokConnectionId("a@x.test", "tiktok-b")).toBe("a@x.test#tiktok-b");
  });
});
