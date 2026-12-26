import { describe, expect, it } from "vitest";
import { fetchPublishedVersion } from "./update-check.js";

const good = (version: string) => new Response(JSON.stringify({ version, downloadUrl: "https://example.test/Setup.exe" }));
const ask = async (answers: Record<string, () => Response>) => {
  const asked: string[] = [];
  const got = await fetchPublishedVersion(["github", "render"], async (url) => { asked.push(url); return answers[url](); });
  return { asked, version: got?.version ?? null };
};

describe("fetchPublishedVersion", () => {
  it("asks only GitHub when it answers", async () =>
    expect(await ask({ github: () => good("1.4.26"), render: () => good("1.4.25") })).toEqual({ asked: ["github"], version: "1.4.26" }));
  it("falls back to the web server when GitHub fails or answers rubbish", async () => {
    for (const bad of [() => { throw new Error("offline"); }, () => new Response("x", { status: 404 }), () => new Response("<html>"), () => good("0.0.0"), () => new Response("null")])
      expect(await ask({ github: bad, render: () => good("1.4.26") })).toEqual({ asked: ["github", "render"], version: "1.4.26" });
  });
  it("says nothing when both are down", async () =>
    expect((await ask({ github: () => { throw new Error("offline"); }, render: () => new Response("", { status: 503 }) })).version).toBeNull());
});
