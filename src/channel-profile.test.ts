import { describe, expect, it } from "vitest";
import { parseChannelPage, readChannelProfile } from "./channel-profile.js";

const page = (title: string, about: string, more = "") =>
  `<meta property="og:title" content="${title}"/><meta property="og:image" content="https://a.fbcdn.net/x.jpg?a=1&amp;b=2"><meta content="${about}" property="og:description">${more}`;

describe("parseChannelPage", () => {
  it("đọc Instagram", () => {
    const r = parseChannelPage("instagram", page("Mi Nan (&#064;minan) &#x2022; Ảnh", "684M ng&#x1b0;&#x1edd;i theo d&#xf5;i, 189 đang theo dõi, 8,686 bài viết – Xem ảnh"), "https://www.instagram.com/minan/");
    expect(r).toMatchObject({ name: "Mi Nan", handle: "@minan", followers: "684M", posts: "8,686", image: "https://a.fbcdn.net/x.jpg?a=1&b=2" });
  });
  it("đọc Facebook", () => {
    const r = parseChannelPage("facebook", page("Minan", "Minan. 155.169.514 người theo dõi · 1.423 người đang nói về điều này. Chuyện kể"), "https://www.facebook.com/minan");
    expect(r).toMatchObject({ name: "Minan", handle: "@minan", followers: "155.169.514", bio: "Chuyện kể" });
  });
  it("đọc YouTube", () => {
    const r = parseChannelPage("youtube", page("Minan", "Kênh kể chuyện", '{"content":"1,2\u00a0Tr người đăng ký"},{"content":"48 video"}'), "https://www.youtube.com/@minan");
    expect(r).toMatchObject({ name: "Minan", handle: "@minan", followers: "1,2 Tr", posts: "48", bio: "Kênh kể chuyện" });
  });
});

it("YouTube: không lấy nhầm số của kênh khác trên trang", () => {
  const r = parseChannelPage("youtube", page("Minan", "", '{"content":"\u2068@khac\u2069 • \u206814,1 Tr người đăng ký\u2069"},{"content":"1 video"},{"content":"\u2068@minan\u2069 • \u20682,5 N người đăng ký\u2069"}'), "https://www.youtube.com/@Minan");
  expect(r).toMatchObject({ followers: "2,5 N", posts: null });
});

it("YouTube: link /channel/UC… của kênh không hiện số đăng ký", () => {
  const r = parseChannelPage("youtube", page("Minan", "", '"vanityChannelUrl":"http://www.youtube.com/@Minan" [{"text":{"content":"@Minan"}},{"text":{"content":"2"},"accessibilityLabel":"2 video"}]'), "https://www.youtube.com/channel/UCabc");
  expect(r).toMatchObject({ handle: "@Minan", followers: null, posts: "2" });
});

describe("readChannelProfile", () => {
  it("không gọi tới địa chỉ ngoài nền tảng", async () => {
    for (const url of ["http://127.0.0.1:8787/", "https://youtube.com.evil.test/@a", "https://youtube.com:8443/@a"])
      await expect(readChannelProfile("youtube", url)).rejects.toThrow("tên miền");
  });
});
