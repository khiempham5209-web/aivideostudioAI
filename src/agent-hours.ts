/** Fixed times of day at which agents come by for work. Outside a work session
 *  they ask nothing; in one they ask every 20 seconds until the door says "end". */
export interface AgentHours { times: string[]; tz: string }
export const DEFAULT_AGENT_TIMES = ["08:00", "13:00", "20:00"];
const MAX_TIMES = 8;

const minuteOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const isZone = (tz: unknown): tz is string => {
  if (typeof tz !== "string" || !tz) return false;
  try { new Intl.DateTimeFormat("en-GB", { timeZone: tz }); return true; } catch { return false; }
};

export function readAgentHours(stored: string | null | undefined, localZone = Intl.DateTimeFormat().resolvedOptions().timeZone): AgentHours {
  let raw: { times?: unknown; tz?: unknown } = {};
  try { raw = JSON.parse(stored || "{}") ?? {}; } catch { raw = {}; }
  const times = [...new Set((Array.isArray(raw.times) ? raw.times : []).filter((t): t is string => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(t))))].sort().slice(0, MAX_TIMES);
  return { times: times.length ? times : DEFAULT_AGENT_TIMES, tz: isZone(raw.tz) ? raw.tz : localZone };
}

/** The next visit, as the owner's clock shows it. */
export function nextVisit(hours: AgentHours, now = new Date()): string {
  const clock = new Intl.DateTimeFormat("en-GB", { timeZone: hours.tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now);
  const later = hours.times.find((t) => minuteOf(t) > minuteOf(clock));
  return later ?? `${hours.times[0]} ngày mai`;
}
