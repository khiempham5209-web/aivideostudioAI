// Cửa nhận lệnh của agent, chạy trên Supabase Edge Functions (tên hàm: agent, tắt "Verify JWT":
// cửa tự kiểm token của từng agent). Lệnh đọc thẳng từ bảng; việc nộp được chuyển cho app trên máy
// xử lý. File không đi qua đây: agent xin chỗ gửi rồi gửi thẳng lên R2.
type Env = { url: string; key: string };
type Row = Record<string, any>;

const HOME_ALIVE_MS = 45_000, SESSION_TAIL_MS = 120_000;
const FILE_RULE = "Chỗ nào ghi body là file: gọi POST /api/bridge/upload-url trước, PUT file vào url nhận được, rồi gọi đúng địa chỉ ghi trong lệnh, thêm uploaded=<uploadId> vào sau dấu ? (hoặc &), body để trống. Mỗi uploadId dùng cho một file.";
const HOME_OFF = "Máy của chủ đang tắt.";

export async function handle(req: Request, env: Env, waitMs = 50_000): Promise<Response> {
  const url = new URL(req.url), at = url.pathname.indexOf("/api/bridge/");
  const path = at < 0 ? "" : url.pathname.slice(at);
  const db = async (query: string, method = "GET", body?: unknown, prefer = "return=representation"): Promise<Row[]> => {
    const r = await fetch(`${env.url}/rest/v1/${query}`, {
      method, body: body === undefined ? undefined : JSON.stringify(body),
      headers: { apikey: env.key, Authorization: `Bearer ${env.key}`, "Content-Type": "application/json", ...(method === "GET" ? {} : { Prefer: prefer }) },
    });
    const text = await r.text();
    if (!r.ok) throw new Error(`${method} ${query.split("?")[0]} ${r.status} ${text.slice(0, 200)}`);
    return text ? JSON.parse(text) : [];
  };
  let me: Row | undefined, hash = "";
  const reply = async (status: number, data: unknown) => {
    const text = typeof data === "string" ? data : JSON.stringify(data), size = new TextEncoder().encode(text).length + 500;
    if (me) {
      const now = new Date().toISOString(), month = now.slice(0, 7);
      await db(`agent_keys?token_hash=eq.${hash}`, "PATCH", { last_seen_at: now, month, month_bytes: (me.month === month ? Number(me.month_bytes) || 0 : 0) + size }, "return=minimal").catch(() => []);
    }
    return new Response(text, { status, headers: { "Content-Type": "application/json; charset=utf-8" } });
  };
  try {
    if (path === "/api/bridge/signal") {
      const [m] = await db("chat_messages?select=created_at&role=eq.user&order=created_at.desc&limit=1");
      return reply(200, { gate: 1, latestUserMessageAt: m?.created_at ?? null, chatOpen: false });
    }
    if (!path) return reply(404, { error: "Địa chỉ phải bắt đầu bằng /api/bridge/." });

    const auth = req.headers.get("authorization") ?? "";
    const token = (/^bearer\s+(.+)$/i.exec(auth)?.[1] ?? req.headers.get("x-bridge-token") ?? "").trim();
    if (!token) return reply(401, { error: "Thiếu token. Gửi header Authorization: Bearer <token>." });
    hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)))].map((b) => b.toString(16).padStart(2, "0")).join("");
    [me] = await db(`agent_keys?token_hash=eq.${hash}&select=caller,name,guide,month,month_bytes`);
    if (!me) return reply(401, { error: "Token không đúng hoặc đã bị thay." });
    const caller = encodeURIComponent(me.caller), get = req.method === "GET";

    if (get && path === "/api/bridge/hello") return reply(200, { ok: true, agent: me.name, guide: me.guide ?? undefined });

    if (get && path === "/api/bridge/requests") {
      const rows = await db(`agent_orders?caller=eq.${caller}&status=eq.pending&select=id,kind,title,problem,created_at,updated_at&order=created_at.asc`);
      // Đã báo xong mà app chưa kịp xử lý (máy tắt): không bắt agent chờ lệnh đó nữa.
      const sent = rows.length ? await db(`agent_calls?caller=eq.${caller}&status=in.(waiting,taken)&method=eq.POST&select=path`) : [];
      const open = rows.filter((r) => !sent.some((c) => String(c.path).split("?")[0] === `/api/bridge/requests/${r.id}/complete`));
      if (open.length) return reply(200, { ok: true, agent: me.name, session: "work", checkAgainSeconds: 20, requests: open, next: "Lệnh nào chưa làm thì lấy nội dung bằng GET /api/bridge/requests/<id>, chỉ cần lấy một lần." });
      // Vừa đóng một lệnh thì lệnh nối tiếp có thể đang được app tạo: nán lại 2 phút.
      const [fresh] = await db(`agent_orders?caller=eq.${caller}&updated_at=gt.${encodeURIComponent(new Date(Date.now() - SESSION_TAIL_MS).toISOString())}&select=id&limit=1`);
      if (fresh) return reply(200, { ok: true, agent: me.name, session: "work", checkAgainSeconds: 20, requests: [] });
      return reply(200, { ok: true, agent: me.name, session: "end", requests: [], next: "Hết lệnh, kết thúc phiên. Đọc inbox một lần, trả lời tin mới nếu có, rồi DỪNG vòng lặp. Chỉ gọi lại khi đến giờ hẹn hoặc khi chủ nhắn bắt đầu." });
    }
    const one = get && /^\/api\/bridge\/requests\/([^/]+)$/.exec(path);
    if (one) {
      const [row] = await db(`agent_orders?id=eq.${one[1]}&caller=eq.${caller}&select=body,status,problem`);
      if (!row) return reply(404, { error: "Không có lệnh này, hoặc lệnh không giao cho bạn." });
      if (row.status !== "pending") return reply(410, { error: "Lệnh này đã đóng. Dừng việc, không nộp thêm." });
      await db("agent_calls", "POST", { caller: me.caller, method: "POST", path: `${path}/picked`, body: "{}" }, "return=minimal");
      return reply(200, { ok: true, request: JSON.parse(row.body), ...(row.problem ? { problem: row.problem } : {}), fileRule: FILE_RULE });
    }

    if (req.method === "POST" && path === "/api/bridge/upload-url") {
      for (let i = 0; i < 5; i++) {
        const free = await db(`agent_slots?used_at=is.null&expires_at=gt.${encodeURIComponent(new Date(Date.now() + 3_600_000).toISOString())}&select=id&limit=8`);
        if (!free.length) break;
        const pick = free[Math.floor(Math.random() * free.length)];
        const [slot] = await db(`agent_slots?id=eq.${pick.id}&used_at=is.null`, "PATCH", { used_at: new Date().toISOString(), caller: me.caller });
        if (slot) return reply(200, { ok: true, uploadId: slot.id, method: "PUT", url: slot.url, next: `PUT file vào url (không gửi token). Xong thì gọi địa chỉ nộp ghi trong lệnh, thêm uploaded=${slot.id}, body để trống.` });
      }
      return reply(503, { error: "Tạm hết chỗ gửi file. App trên máy của chủ mở lên sẽ tạo thêm; thử lại sau ít phút." });
    }

    if (get && path === "/api/bridge/inbox") {
      const asked = Date.parse(url.searchParams.get("since") ?? ""), since = new Date(Number.isNaN(asked) ? Date.now() - 86_400_000 : asked).toISOString();
      const news = await db(`chat_messages?select=id,thread_id,role,content,created_at&role=eq.user&created_at=gt.${encodeURIComponent(since)}&order=created_at.asc&limit=200`);
      const ids = [...new Set(news.map((m) => m.thread_id))];
      const threads = ids.length ? await db(`chat_threads?select=id,title,source&id=in.(${ids.map((x) => `"${x}"`).join(",")})`) : [];
      const agentOf = (source: unknown) => { const who = String(source ?? "").split("#")[0]; return who.startsWith("agent:") ? who : "Muse"; };
      const mine = new Map(threads.filter((t) => agentOf(t.source) === me!.caller).map((t) => [t.id, t]));
      const own = news.filter((m) => mine.has(m.thread_id));
      if (!own.length) return reply(200, { messages: [] });
      if (!(await homeAlive())) {
        return reply(200, { messages: own.map((m) => { const t = mine.get(m.thread_id)!; return { ...m, thread_title: t.title, project_id: /#(proj_\w+)$/.exec(String(t.source))?.[1] ?? null }; }), note: `${HOME_OFF} Trả lời vẫn gửi được, app nhận khi máy bật.` });
      }
    }

    let body = "";
    if (!get) {
      const type = req.headers.get("content-type") ?? "", size = Number(req.headers.get("content-length") ?? 0);
      if (size > 1_000_000 || (size > 2 && !/json|text\/plain/i.test(type) && !url.searchParams.has("uploaded"))) return reply(413, { error: "File không gửi qua đây.", fileRule: FILE_RULE });
      body = await req.text();
    }
    const home = await homeAlive();
    if (get && !home) return reply(503, { error: `${HOME_OFF} Phần này cần máy bật, thử lại sau.` });
    const [call] = await db("agent_calls", "POST", { caller: me.caller, method: req.method, path: path + url.search, body });
    const queued = { ok: true, queued: true, note: `${home ? "App đang bận." : HOME_OFF} Đã nhận, app sẽ xử lý sau. Coi như đã nộp, không gửi lại. Nếu bị từ chối, lệnh sẽ còn trong danh sách kèm problem.` };
    if (!home) return reply(202, queued);
    for (const end = Date.now() + waitMs; Date.now() < end;) {
      await new Promise((r) => setTimeout(r, 700));
      const [done] = await db(`agent_calls?id=eq.${call.id}&status=eq.done&select=answer_status,answer`);
      if (done) return reply(done.answer_status, done.answer || "{}");
    }
    return get ? reply(504, { error: "App chưa trả lời, thử lại sau." }) : reply(202, queued);
  } catch (error) {
    console.error(error);
    return reply(500, { error: "Cửa nhận lệnh gặp lỗi, thử lại sau ít phút." });
  }

  async function homeAlive() {
    const [s] = await db("agent_state?k=eq.home&select=at");
    return Boolean(s) && Date.now() - Date.parse(s.at) < HOME_ALIVE_MS;
  }
}

const deno = (globalThis as any).Deno;
if (deno) deno.serve((req: Request) => handle(req, { url: deno.env.get("SUPABASE_URL"), key: deno.env.get("SUPABASE_SERVICE_ROLE_KEY") }));
