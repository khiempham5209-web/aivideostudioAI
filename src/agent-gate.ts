/** The agents' door on Supabase (supabase/functions/agent). This side puts the
 *  open orders there, and on the owner's PC answers what the agents hand in,
 *  by passing each call to this app's own /api/bridge addresses. */
import { createHash, randomBytes } from "node:crypto";

export interface GateKey { caller: string; name: string; hash: string; guide: string; updatedAt: string | null }
export interface GateOrder { id: string; caller: string; kind: string; title: string; createdAt: string; updatedAt: string; body: string }
export interface GateCall { id: number; caller: string; method: string; path: string; body: string | null; created_at: string; tries: number }
type Db = (query: string, opts?: { method?: string; body?: unknown; prefer?: string }) => Promise<unknown>;
export interface GateDeps {
  db: Db;
  /** Is the function there? false until the owner has set it up. */
  probe: () => Promise<boolean>;
  /** This process answers the agents (the owner's PC); else it only puts orders there. */
  worker: boolean;
  device: string;
  keys: () => Promise<GateKey[]>;
  /** Agents the owner removed. */
  removed: () => string[];
  orders: () => GateOrder[];
  /** When this machine closed the order; null = open or not known here. */
  closedAt: (id: string) => string | null;
  signSlot: (key: string) => Promise<string>;
  dispatch: (call: GateCall, slot: { key: string } | null) => Promise<{ status: number; body: string }>;
  dropFile: (key: string) => Promise<void>;
  /** The agent had already left when the app refused its call. */
  refused: (call: GateCall, message: string) => string[];
  bytesReceived: () => number;
}

export const SLOT_TARGET = 200, SLOT_LOW = 120;
const SLOT_DAYS = 7, LATE_MS = 50_000, STUCK_MS = 15 * 60_000;
const enc = encodeURIComponent;

/** One call per agent at a time, oldest first: a "finished" never overtakes its files. */
export function nextCalls<T extends { id: number; caller: string; status: string; taken_at: string | null }>(rows: T[], now: number): { take: T[]; free: T[] } {
  const first = new Map<string, T>();
  for (const row of [...rows].sort((a, b) => a.id - b.id)) if (!first.has(row.caller)) first.set(row.caller, row);
  const heads = [...first.values()];
  return { take: heads.filter((r) => r.status === "waiting"), free: heads.filter((r) => r.status === "taken" && now - Date.parse(r.taken_at ?? "") > STUCK_MS) };
}

export function createGate(deps: GateDeps) {
  const { db } = deps;
  const rows = async <T>(query: string, opts?: Parameters<Db>[1]) => { const r = await db(query, opts); return (Array.isArray(r) ? r : []) as T[]; };
  let ready = false, probedAt = 0, activeAt = 0, slotsAt = 0, cleanedAt = 0, trafficAt = 0, trafficBase: { month: string; bytes: number; from: number } | null = null;
  let running = false, stopped = false;
  const gone = new Set<string>(), sentKeys = new Map<string, string>(), sentOrders = new Map<string, string>();
  let openThere: Set<string> | null = null;

  async function probe() {
    probedAt = Date.now();
    const ok = await deps.probe().catch(() => false);
    if (ok !== ready) console.log(`[agent-gate] ${ok ? "Supabase nhận lệnh cho agent" : "chưa dùng được cửa Supabase"}`);
    const first = ok && !ready;
    ready = ok;
    if (first && deps.worker) await beat();
  }

  async function publishKeys() {
    for (const key of await deps.keys()) {
      const mark = `${key.hash}|${key.name}|${key.guide}|${key.updatedAt}`;
      if (sentKeys.get(key.caller) === mark) continue;
      const there = await rows<{ token_hash: string; updated_at: string }>(`agent_keys?caller=eq.${enc(key.caller)}&select=token_hash,updated_at`);
      // Another machine may already hold a newer token of this agent.
      const newer = key.updatedAt && there.some((r) => r.token_hash !== key.hash && Date.parse(r.updated_at) > Date.parse(key.updatedAt!));
      if (!newer) {
        await db("agent_keys?on_conflict=token_hash", { method: "POST", prefer: "resolution=merge-duplicates,return=minimal", body: { token_hash: key.hash, caller: key.caller, name: key.name, guide: key.guide, ...(key.updatedAt ? { updated_at: key.updatedAt } : {}) } });
        if (key.updatedAt) await db(`agent_keys?caller=eq.${enc(key.caller)}&token_hash=neq.${key.hash}`, { method: "DELETE" });
      }
      sentKeys.set(key.caller, mark);
    }
    for (const caller of deps.removed()) if (!gone.has(caller)) { await dropKey(caller); gone.add(caller); }
  }
  /** The token was replaced or its agent removed: the old one stops working at once. */
  async function dropKey(caller: string, keepHash = "") {
    sentKeys.delete(caller);
    if (ready) await db(`agent_keys?caller=eq.${enc(caller)}${keepHash ? `&token_hash=neq.${keepHash}` : ""}`, { method: "DELETE" });
  }

  async function publishOrders() {
    openThere ??= new Set((await rows<{ id: string }>("agent_orders?status=eq.pending&select=id")).map((r) => r.id));
    const open = deps.orders();
    for (const order of open) {
      const mark = createHash("sha1").update(`${order.caller}|${order.updatedAt}|${order.body}`).digest("hex");
      if (sentOrders.get(order.id) === mark) continue;
      const row = { caller: order.caller, kind: order.kind, title: order.title, body: order.body, status: "pending", updated_at: order.updatedAt };
      const hit = await rows(`agent_orders?id=eq.${enc(order.id)}&updated_at=lte.${enc(order.updatedAt)}&select=id`, { method: "PATCH", body: row, prefer: "return=representation" });
      if (!hit.length) await db("agent_orders?on_conflict=id", { method: "POST", body: { id: order.id, created_at: order.createdAt, ...row }, prefer: "resolution=ignore-duplicates,return=minimal" });
      sentOrders.set(order.id, mark); openThere.add(order.id);
    }
    const mine = new Set(open.map((o) => o.id));
    for (const id of openThere) {
      if (mine.has(id)) continue;
      const at = deps.closedAt(id);
      if (!at) continue; // another machine's order, not here yet
      await db(`agent_orders?id=eq.${enc(id)}&updated_at=lte.${enc(at)}`, { method: "PATCH", body: { status: "closed", updated_at: at }, prefer: "return=minimal" });
      openThere.delete(id); sentOrders.delete(id);
    }
  }

  async function fillSlots() {
    slotsAt = Date.now();
    const soon = new Date(Date.now() + 86_400_000).toISOString();
    const free = (await rows(`agent_slots?used_at=is.null&expires_at=gt.${enc(soon)}&select=id&limit=${SLOT_TARGET}`)).length;
    if (free >= SLOT_LOW) return;
    const expires_at = new Date(Date.now() + SLOT_DAYS * 86_400_000).toISOString();
    const made = await Promise.all(Array.from({ length: SLOT_TARGET - free }, async () => {
      const id = `up_${randomBytes(9).toString("hex")}`, key = `agent-gate/${id}`;
      return { id, key, url: await deps.signSlot(key), expires_at };
    }));
    await db("agent_slots", { method: "POST", body: made, prefer: "return=minimal" });
  }
  /** Files sent but never handed in, and calls long answered. */
  async function clean() {
    cleanedAt = Date.now();
    const now = Date.now(), iso = (ms: number) => enc(new Date(ms).toISOString());
    for (const old of await rows<{ id: string; key: string; used_at: string | null }>(`agent_slots?expires_at=lt.${iso(now - 86_400_000)}&select=id,key,used_at&limit=300`)) {
      if (old.used_at) await deps.dropFile(old.key).catch(() => {});
      await db(`agent_slots?id=eq.${old.id}`, { method: "DELETE", prefer: "return=minimal" });
    }
    await db(`agent_calls?status=eq.done&created_at=lt.${iso(now - 3 * 86_400_000)}`, { method: "DELETE", prefer: "return=minimal" });
    await db(`agent_orders?status=eq.closed&updated_at=lt.${iso(now - 14 * 86_400_000)}`, { method: "DELETE", prefer: "return=minimal" });
  }

  async function answer(call: GateCall) {
    const uploaded = new URL(call.path, "http://x").searchParams.get("uploaded");
    let result: { status: number; body: string }, slot: { key: string } | undefined;
    try {
      if (uploaded) {
        [slot] = await rows<{ key: string }>(`agent_slots?id=eq.${enc(uploaded)}&caller=eq.${enc(call.caller)}&select=key`);
        if (!slot) result = { status: 409, body: JSON.stringify({ error: "uploadId này không đúng hoặc đã dùng. Xin chỗ gửi mới." }) };
      }
      result ??= await deps.dispatch(call, slot ?? null);
    } catch (error) {
      console.error("[agent-gate] call failed:", error instanceof Error ? error.message : String(error));
      result = { status: 502, body: JSON.stringify({ error: "App chưa xử lý được, thử lại sau." }) };
    }
    await db(`agent_calls?id=eq.${call.id}`, { method: "PATCH", body: { status: "done", answer_status: result.status, answer: result.body, body: null }, prefer: "return=minimal" });
    if (slot && result.status < 400) {
      await deps.dropFile(slot.key).catch(() => {});
      await db(`agent_slots?id=eq.${enc(uploaded!)}`, { method: "DELETE", prefer: "return=minimal" });
    }
    if (result.status < 400 || Date.now() - Date.parse(call.created_at) < LATE_MS) return;
    let message = `HTTP ${result.status}`;
    try { message = String(JSON.parse(result.body).error ?? message); } catch { /* not JSON */ }
    for (const id of deps.refused(call, message)) {
      await db(`agent_orders?id=eq.${enc(id)}`, { method: "PATCH", body: { problem: `${call.path.split("?")[0]}: ${message}`.slice(0, 600) }, prefer: "return=minimal" });
    }
  }

  async function work() {
    const open = await rows<{ id: number; caller: string; status: string; taken_at: string | null; tries: number }>("agent_calls?status=in.(waiting,taken)&select=id,caller,status,taken_at,tries&order=id.asc&limit=100");
    const { take, free } = nextCalls(open, Date.now());
    for (const row of free) {
      const again = row.tries < 3;
      await db(`agent_calls?id=eq.${row.id}&status=eq.taken`, { method: "PATCH", body: again ? { status: "waiting" } : { status: "done", answer_status: 500, answer: JSON.stringify({ error: "App bị ngắt nhiều lần khi xử lý." }) }, prefer: "return=minimal" });
    }
    if (open.length) activeAt = Date.now();
    await Promise.all(take.map(async (row) => {
      const [call] = await rows<GateCall>(`agent_calls?id=eq.${row.id}&status=eq.waiting`, { method: "PATCH", body: { status: "taken", taken_by: deps.device, taken_at: new Date().toISOString(), tries: row.tries + 1 }, prefer: "return=representation" });
      if (call) await answer(call);
    }));
    return take.length > 0;
  }

  async function saveTraffic() {
    trafficAt = Date.now();
    const month = new Date().toISOString().slice(0, 7), k = `traffic:${deps.device}`;
    if (trafficBase?.month !== month) {
      const [had] = await rows<{ month: string; bytes: number }>(`agent_state?k=eq.${enc(k)}&select=month,bytes`);
      trafficBase = { month, bytes: had?.month === month ? Number(had.bytes) || 0 : 0, from: trafficBase ? deps.bytesReceived() : 0 };
    }
    await db("agent_state?on_conflict=k", { method: "POST", body: { k, at: new Date().toISOString(), month, bytes: trafficBase.bytes + deps.bytesReceived() - trafficBase.from }, prefer: "resolution=merge-duplicates,return=minimal" });
  }
  /** Bytes Supabase sent out this month, every machine and the door together. */
  async function monthBytes(): Promise<number | null> {
    if (!ready) return null;
    const month = new Date().toISOString().slice(0, 7);
    const [pcs, keys] = await Promise.all([rows<{ bytes: number }>(`agent_state?month=eq.${month}&select=bytes`), rows<{ month_bytes: number }>(`agent_keys?month=eq.${month}&select=month_bytes`)]);
    return pcs.reduce((a, r) => a + (Number(r.bytes) || 0), 0) + keys.reduce((a, r) => a + (Number(r.month_bytes) || 0), 0);
  }

  async function lastSeen(): Promise<Map<string, string | null> | null> {
    if (!ready) return null;
    const seen = await rows<{ caller: string; last_seen_at: string | null }>("agent_keys?select=caller,last_seen_at");
    if (seen.some((r) => r.last_seen_at && Date.now() - Date.parse(r.last_seen_at) < 180_000)) activeAt = Date.now();
    const out = new Map<string, string | null>();
    for (const r of seen) if ((r.last_seen_at ?? "") >= (out.get(r.caller) ?? "")) out.set(r.caller, r.last_seen_at);
    return out;
  }

  async function pass() {
    if (running || stopped) return false;
    running = true;
    try {
      if (!ready) { if (Date.now() - probedAt > 10 * 60_000) await probe(); if (!ready) return false; }
      await publishKeys();
      await publishOrders();
      if (Date.now() - trafficAt > 10 * 60_000) await saveTraffic();
      if (!deps.worker) return false;
      if (Date.now() - slotsAt > 10 * 60_000) await fillSlots();
      if (Date.now() - cleanedAt > 6 * 3_600_000) await clean();
      return await work();
    } catch (error) {
      console.error("[agent-gate]", error instanceof Error ? error.message : String(error));
      return false;
    } finally { running = false; }
  }
  /** "The PC is on": kept up while a long call is being worked on. */
  const beat = async () => {
    if (ready && !stopped) await db("agent_state?on_conflict=k", { method: "POST", body: { k: "home", at: new Date().toISOString() }, prefer: "resolution=merge-duplicates,return=minimal" }).catch(() => {});
  };
  function start(fastMs = 3_000, slowMs = 10_000) {
    const loop = async () => {
      if (stopped) return;
      const more = await pass();
      setTimeout(loop, more ? 50 : Date.now() - activeAt < 180_000 ? fastMs : slowMs).unref();
    };
    setTimeout(loop, 1_500).unref();
    if (deps.worker) setInterval(beat, 20_000).unref();
  }
  return { start, probe, isReady: () => ready, dropKey, lastSeen, monthBytes, stop: () => { stopped = true; } };
}
