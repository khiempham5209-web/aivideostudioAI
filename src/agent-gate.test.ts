import { expect, test } from "vitest";
import { nextCalls } from "./agent-gate.js";

const now = Date.parse("2026-12-23T12:00:00Z");
const row = (id: number, caller: string, status: string, minutesAgo = 0) => ({ id, caller, status, taken_at: status === "taken" ? new Date(now - minutesAgo * 60_000).toISOString() : null });

test("one call per agent at a time, oldest first", () => {
  const { take, free } = nextCalls([row(3, "Muse", "waiting"), row(1, "Muse", "waiting"), row(2, "agent:a", "waiting")], now);
  expect(take.map((r) => r.id)).toEqual([1, 2]);
  expect(free).toEqual([]);
});
test("a call being worked on holds the later ones back until it is clearly stuck", () => {
  expect(nextCalls([row(1, "Muse", "taken", 2), row(2, "Muse", "waiting")], now)).toEqual({ take: [], free: [] });
  expect(nextCalls([row(1, "Muse", "taken", 20), row(2, "Muse", "waiting")], now).free.map((r) => r.id)).toEqual([1]);
});
