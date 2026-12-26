import { expect, test } from "vitest";
import { nextVisit, readAgentHours } from "./agent-hours.js";

test("nothing or rubbish stored: three visits a day in the machine's own time", () => {
  expect(readAgentHours(null, "America/New_York")).toEqual({ times: ["08:00", "13:00", "20:00"], tz: "America/New_York" });
  expect(readAgentHours('{"times":["25:00","x"],"tz":"Sao Hỏa"}', "America/New_York").tz).toBe("America/New_York");
});
test("times are kept sorted, once each", () => {
  expect(readAgentHours('{"times":["21:30","07:15","21:30"],"tz":"Asia/Ho_Chi_Minh"}')).toEqual({ times: ["07:15", "21:30"], tz: "Asia/Ho_Chi_Minh" });
});
test("next visit follows the owner's clock and rolls over to tomorrow", () => {
  const hours = readAgentHours(null, "America/New_York");
  expect(nextVisit(hours, new Date("2026-12-23T15:00:00Z"))).toBe("13:00"); // 10:00 there
  expect(nextVisit(hours, new Date("2026-12-24T02:00:00Z"))).toBe("08:00 ngày mai"); // 21:00 there
});
