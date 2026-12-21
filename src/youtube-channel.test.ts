import { describe, expect, it } from "vitest";
import { fetchYouTubeChannel, youtubeChannelQuery, youtubeErrorText } from "./youtube-channel.js";

const reply = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

describe("YouTube Data API", () => {
  it("tìm kênh theo link", () => {
    expect(youtubeChannelQuery("https://www.youtube.com/channel/UC1McjnQAMr_Cp0D9MmzGCug")).toEqual({ id: "UC1McjnQAMr_Cp0D9MmzGCug" });
    expect(youtubeChannelQuery("https://youtube.com/@Minan?si=x")).toEqual({ forHandle: "@Minan" });
    for (const bad of ["https://youtube.com.evil.test/@a", "https://www.youtube.com/c/ten", "https://youtu.be/x", "", "https://www.youtube.com/%E0%A4%A"]) expect(youtubeChannelQuery(bad)).toBeNull();
  });
  it("đọc số, key chỉ nằm trong header", async () => {
    let seen: [string, RequestInit] | undefined;
    const call = (async (url: string, init: RequestInit) => { seen = [url, init]; return new Response(JSON.stringify({ items: [{ snippet: { title: "Minan", thumbnails: { default: { url: "https://yt3.ggpht.com/a" } } }, statistics: { subscriberCount: "1200", videoCount: "2", viewCount: "0" } }] })); }) as unknown as typeof fetch;
    expect(await fetchYouTubeChannel("bi-mat", "https://youtube.com/@Minan", call)).toEqual({ name: "Minan", avatar: "https://yt3.ggpht.com/a", followers: 1200, videoCount: 2, totalViews: 0 });
    expect(seen![0]).not.toContain("bi-mat");
    expect((seen![1].headers as Record<string, string>)["X-Goog-Api-Key"]).toBe("bi-mat");
  });
  it("kênh ẩn số đăng ký thì để trống, không ghi 0", async () => {
    expect((await fetchYouTubeChannel("k", "https://youtube.com/@a", reply(200, { items: [{ statistics: { subscriberCount: "0", hiddenSubscriberCount: true } }] }))).followers).toBeNull();
  });
  it("báo lỗi dễ hiểu", async () => {
    expect(youtubeErrorText(400, { error: { details: [{ reason: "API_KEY_INVALID" }] } })).toMatch(/Key không đúng/);
    expect(youtubeErrorText(403, { error: { errors: [{ reason: "quotaExceeded" }] } })).toMatch(/Hết lượt/);
    expect(youtubeErrorText(500, null)).toMatch(/mã 500/);
    await expect(fetchYouTubeChannel("k", "https://youtube.com/@a", reply(200, {}))).rejects.toThrow(/Không tìm thấy/);
  });
});
