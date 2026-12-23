import { expect, it } from "vitest";
import { addTraffic, putBackTraffic, RENDER_FREE_BYTES, takeTraffic, trafficKindOf, trafficLevel } from "./server-traffic.js";

it("adds up per day and kind, and loses nothing when saving fails", () => {
  addTraffic("agent", 100); addTraffic("agent", 50); addTraffic("web", 10); addTraffic("web", 0);
  const rows = takeTraffic();
  expect(rows.map((r) => [r.kind, r.bytes, r.hits])).toEqual([["agent", 150, 2], ["web", 10, 1]]);
  expect(takeTraffic()).toEqual([]);
  addTraffic("agent", 1); putBackTraffic(rows);
  expect(takeTraffic().find((r) => r.kind === "agent")).toMatchObject({ bytes: 151, hits: 3 });
});
it("tells agents, shop visitors, the desktop app and the web app apart", () => {
  expect(["/api/bridge/inbox", "/api/public/products", "/api/desktop/events", "/api/projects", "/"].map((p) => trafficKindOf(p))).toEqual(["agent", "shop", "app", "web", "web"]);
  expect(trafficKindOf("/", "www.hukiai258.com")).toBe("shop");
});
it("warns at 80 and 95 percent", () => {
  expect([0.5, 0.8, 0.95, 1.2].map((x) => trafficLevel(RENDER_FREE_BYTES * x))).toEqual([0, 80, 95, 95]);
});
