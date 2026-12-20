// Xóa dự án / sản phẩm / nội dung: một lần bấm dọn hết những gì liên quan.
// Dự án nằm trong thùng rác 7 ngày (dấu "trash" trong parts_json, mọi danh
// sách bỏ qua), hết hạn mới xóa hẳn file trên server và trên PC.
// Mỗi lần xóa là một bản ghi "trash:<email>:<id>" trong site_settings.
import { randomBytes } from "node:crypto";
import { readdir, rm, stat } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { deleteR2Object, deleteR2Prefix, isR2Configured, r2PrefixSize } from "./cloud/r2-storage.js";
import { clearContentQueueRow, deleteProductRowsFromSheet, isProductSheetConfigured, pushProductUpdatesToSheet, restoreContentQueueRow } from "./cloud/product-sheet-sync.js";
import {
  closeProjectOrders, createClaudeRequest, deleteProduct, deleteProject, deleteProjectHistory, deleteProjectNotifications, deleteSiteSetting, getProduct, getProject,
  listAssets, listProducts, listProjects, listRenderJobsOfProject, listScenes, listSiteSettings, listTrashOwners, restoreProductRow, setProjectQueueRow,
  setProjectTrash, setSiteSetting, updateRenderJob, type ProductRecord, type ProjectRecord,
} from "./storage/db.js";

export const TRASH_DAYS = 7;
const DAY = 86_400_000;
const FORGET_AFTER = 60 * DAY;
type Clean = (name: string) => string;

export interface TrashEntry {
  id: string;
  ownerEmail: string;
  at: string;
  label: string;
  projects: Array<{ id: string; title: string }>;
  orders: number;
  bytes: number;
  product: ProductRecord | null;
  /** pending = dòng Sheet chưa xóa được, app vẫn chặn nó quay lại kho. */
  sheet: { itemId: string; values: Record<string, unknown> | null; pending: boolean } | null;
  content: { row: number; topic: string; values: unknown[] | null; pending: boolean; linked: string[] } | null;
  /** Dòng nội dung vẫn để trên Sheet: không tự tạo lại dự án từ đó. */
  keepRows: Array<{ row: number; topic: string }>;
  sheetError?: string;
  purgedAt: string | null;
  /** Những gì có trong các dự án, chụp lại lúc xóa hẳn. */
  contents?: string[];
}

/** Đếm từng loại trong dự án: scene, voice, clip, ảnh, video hoàn chỉnh… */
export function trashContents(entry: Pick<TrashEntry, "projects" | "contents" | "purgedAt">): string[] {
  if (entry.purgedAt) return entry.contents ?? [];
  const counts = new Map<string, number>();
  const add = (name: string, n: number) => { if (n) counts.set(name, (counts.get(name) ?? 0) + n); };
  for (const { id } of entry.projects) {
    add("scene", listScenes(id).length);
    for (const asset of listAssets(id)) {
      add(asset.type === "audio" ? (/^voice/i.test(asset.file_name) ? "voice" : "nhạc/âm thanh") : asset.type === "video" ? "clip video" : asset.type === "image" ? "ảnh" : "file khác", 1);
    }
    add("thumbnail", getProject(id)?.thumbnail_path ? 1 : 0);
    add("video hoàn chỉnh", listRenderJobsOfProject(id).filter((job) => job.status === "completed" && job.video_path).length);
  }
  return ["scene", "voice", "nhạc/âm thanh", "clip video", "ảnh", "thumbnail", "video hoàn chỉnh", "file khác"].flatMap((name) => (counts.has(name) ? [`${counts.get(name)} ${name}`] : []));
}

const keyOf = (owner: string, id = "") => `trash:${owner}:${id}`;
const plain = (text: unknown) => String(text ?? "").trim().toLowerCase();
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
const fail = (text: string, statusCode: number) => Object.assign(new Error(text), { statusCode });

async function save(entry: TrashEntry) {
  const stored = await setSiteSetting(keyOf(entry.ownerEmail, entry.id), JSON.stringify(entry));
  if (!stored && process.env.DATABASE_URL) throw fail("Chưa nối được máy chủ dữ liệu. Thử lại sau.", 503);
}

export async function listTrash(ownerEmail: string): Promise<TrashEntry[]> {
  const out: TrashEntry[] = [];
  for (const row of await listSiteSettings(keyOf(ownerEmail))) {
    try { out.push(JSON.parse(row.value) as TrashEntry); } catch { /* bản ghi hỏng: bỏ qua */ }
  }
  return out.sort((a, b) => b.at.localeCompare(a.at));
}

/* ===== Dung lượng ===== */
const projectPrefix = (owner: string, projectId: string, clean: Clean) => `${clean(owner.replace("@", "_at_"))}/${projectId}/`;

async function dirSize(dir: string): Promise<number> {
  let total = 0;
  for (const item of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const path = join(dir, item.name);
    total += item.isDirectory() ? await dirSize(path) : (await stat(path).catch(() => null))?.size ?? 0;
  }
  return total;
}

/** Thư mục của dự án trên máy này: file tải lên và bản render. */
async function localDirs(projectId: string): Promise<string[]> {
  if (!/^[\w-]{6,}$/.test(projectId)) return [];
  const output = resolve("output");
  const names = await readdir(output).catch(() => [] as string[]);
  const dirs = new Set([resolve("storage", "projects", projectId), ...names.filter((n) => n.endsWith(`-${projectId}`)).map((n) => join(output, n))]);
  for (const job of listRenderJobsOfProject(projectId)) {
    // Chỉ thư mục nằm trong output/ của app; nơi chủ tự chọn để lưu thì giữ.
    const dir = job.output_dir ? resolve(job.output_dir) : "";
    if (dir.startsWith(output + sep)) dirs.add(dir);
  }
  return [...dirs];
}

async function projectBytes(project: ProjectRecord, clean: Clean): Promise<{ server: number; local: number }> {
  let local = 0;
  for (const dir of await localDirs(project.id)) local += await dirSize(dir);
  const listed = listAssets(project.id).reduce((sum, a) => sum + (a.file_path.startsWith("r2://") ? a.file_size ?? 0 : 0), 0);
  const server = isR2Configured() ? await r2PrefixSize(projectPrefix(project.owner_email, project.id, clean)).catch(() => listed) : listed;
  return { server, local };
}

/* ===== Xem trước ===== */
export interface TrashTarget { projectId?: string; productId?: string; contentRow?: number; contentTopic?: string }

export async function previewTrash(ownerEmail: string, target: TrashTarget, clean: Clean) {
  const live = listProjects(ownerEmail);
  const picked = target.projectId ? live.find((p) => p.id === target.projectId) : undefined;
  if (target.projectId && !picked) return null;
  const productId = target.productId ?? picked?.product_id ?? undefined;
  const found = productId ? getProduct(ownerEmail, productId) : undefined;
  if (target.productId && !found) return null;
  const row = target.contentRow ?? picked?.content_queue_row ?? undefined;
  const topic = target.contentTopic ?? picked?.topic ?? "";
  const related = (p: ProjectRecord) => (found ? p.product_id === found.id : Boolean(row) && p.content_queue_row === row);
  const projects = picked ? [picked] : live.filter(related);
  const sizes = await Promise.all(projects.map((p) => projectBytes(p, clean)));
  return {
    label: picked ? picked.title || picked.topic : found ? found.product_name : topic,
    from: picked ? "project" : "stock",
    projects: projects.map((p) => ({ id: p.id, title: p.title || p.topic })),
    otherProjects: picked ? live.filter((p) => p.id !== picked.id && related(p)).length : 0,
    serverBytes: sizes.reduce((sum, s) => sum + s.server, 0),
    localBytes: sizes.reduce((sum, s) => sum + s.local, 0),
    orders: closeProjectOrders(ownerEmail, { projectIds: projects.map((p) => p.id), productId: target.productId }, null).map((o) => o.worker),
    product: found ? { id: found.id, name: found.product_name, itemId: found.item_id, pending: found.approval_state === "pending" } : null,
    content: row ? { row, topic } : null,
    sheet: isProductSheetConfigured(),
  };
}

/* ===== Cho vào thùng rác ===== */
export interface TrashInput { projectIds: string[]; productId?: string; content?: { row: number; topic: string }; label?: string }

export async function moveToTrash(ownerEmail: string, input: TrashInput, clean: Clean): Promise<TrashEntry> {
  const live = listProjects(ownerEmail);
  const projects = live.filter((p) => input.projectIds.includes(p.id));
  const product = input.productId ? getProduct(ownerEmail, input.productId) : undefined;
  if (!projects.length && !product && !input.content) throw fail("Mục này không còn trong app.", 404);
  const at = new Date().toISOString();
  const sizes = await Promise.all(projects.map((p) => projectBytes(p, clean)));
  const linked = input.content ? live.filter((p) => p.content_queue_row === input.content!.row).map((p) => p.id) : [];
  const entry: TrashEntry = {
    id: `${Date.now().toString(36)}${randomBytes(3).toString("hex")}`, ownerEmail, at,
    label: input.label || product?.product_name || input.content?.topic || projects[0].title || projects[0].topic,
    projects: projects.map((p) => ({ id: p.id, title: p.title || p.topic })),
    orders: 0,
    bytes: sizes.reduce((sum, s) => sum + s.server + s.local, 0),
    product: product ?? null,
    // Sản phẩm chờ duyệt chưa có dòng trên Sheet.
    sheet: product && product.approval_state !== "pending" && isProductSheetConfigured() ? { itemId: product.item_id, values: null, pending: true } : null,
    content: input.content ? { ...input.content, values: null, pending: true, linked } : null,
    keepRows: input.content ? [] : projects.filter((p) => p.content_queue_row).map((p) => ({ row: p.content_queue_row!, topic: p.topic })),
    purgedAt: null,
  };
  // Ghi bản ghi trước: có trục trặc giữa chừng vẫn khôi phục được.
  await save(entry);
  const ids = projects.map((p) => p.id);
  for (const id of ids) {
    setProjectTrash(id, { id: entry.id, at });
    for (const job of listRenderJobsOfProject(id)) {
      if (job.status === "queued" || job.status === "running") updateRenderJob(job.id, { status: "cancelled", current_step: "Cancelled", finished_at: at });
    }
  }
  const closed = closeProjectOrders(ownerEmail, { projectIds: ids, productId: product?.id }, "Chủ đã xóa dự án này.");
  entry.orders = closed.length;
  // Agent đã cầm việc thì gửi lệnh dừng, khỏi làm tiếp cho dự án đã xóa.
  const stops = new Map(closed.filter((o) => o.picked && o.projectId).map((o) => [`${o.agentId}|${o.projectId}`, o]));
  for (const o of stops.values()) {
    createClaudeRequest({
      ownerEmail,
      kind: "part_cancelled",
      payload: {
        ...(o.agentId === "Muse" ? {} : { agentId: o.agentId, agentName: o.worker }),
        projectId: o.projectId, part: "all", projectDeleted: true, projectTitle: o.title,
        instruction: `Chủ đã XÓA dự án "${o.title}". DỪNG mọi việc của dự án này, không nộp gì thêm (app sẽ từ chối). Đóng lệnh bằng POST /api/bridge/requests/<id lệnh>/complete với {"status":"done"}.`,
      },
    });
  }
  deleteProjectNotifications(ownerEmail, ids);
  if (product) deleteProduct(ownerEmail, product.id);
  await clearSheetRows([entry]);
  await save(entry);
  return entry;
}

/** Xóa dòng Sheet còn nợ. Không ném lỗi: chưa xóa được thì giữ pending, lần đồng bộ sau thử lại. */
async function clearSheetRows(entries: TrashEntry[]): Promise<TrashEntry[]> {
  const changed = new Set<TrashEntry>();
  const products = entries.filter((e) => e.sheet?.pending);
  if (products.length) {
    try {
      const deleted = await deleteProductRowsFromSheet(products.map((e) => e.sheet!.itemId));
      for (const e of products) {
        if (!(e.sheet!.itemId in deleted)) continue;
        e.sheet = { ...e.sheet!, pending: false, values: deleted[e.sheet!.itemId] };
        delete e.sheetError;
        changed.add(e);
      }
    } catch (error) { for (const e of products) e.sheetError = message(error); }
  }
  for (const e of entries.filter((x) => x.content?.pending)) {
    try {
      const values = await clearContentQueueRow(e.content!.row, e.content!.topic);
      e.content = { ...e.content!, pending: false, values };
      for (const id of e.content.linked) setProjectQueueRow(id, null);
      delete e.sheetError;
      changed.add(e);
    } catch (error) { e.sheetError = message(error); }
  }
  return [...changed];
}

/* ===== Khôi phục, xóa hẳn ===== */
export async function restoreTrash(entry: TrashEntry): Promise<void> {
  if (entry.purgedAt) throw fail("Mục này đã xóa hẳn, không khôi phục được.", 410);
  // Sheet trước: lỗi ở đây thì chưa đổi gì, bấm lại được.
  const back = entry.product && !listProducts(entry.ownerEmail).some((p) => p.id === entry.product!.id || p.item_id === entry.product!.item_id);
  if (back && entry.sheet?.values) await pushProductUpdatesToSheet([{ ...entry.sheet.values, item_id: entry.sheet.itemId }]);
  if (entry.content?.values) {
    const row = await restoreContentQueueRow(entry.content.row, entry.content.values);
    for (const id of entry.content.linked) setProjectQueueRow(id, row);
  }
  if (back) restoreProductRow(entry.product!);
  const ids = entry.projects.map((p) => p.id);
  for (const id of ids) setProjectTrash(id, null);
  closeProjectOrders(entry.ownerEmail, { projectIds: ids }, "Chủ đã khôi phục dự án.");
  await deleteSiteSetting(keyOf(entry.ownerEmail, entry.id));
}

async function removeFiles(entry: TrashEntry, clean: Clean) {
  for (const { id } of entry.projects) {
    if (isR2Configured()) {
      const paths = [getProject(id)?.thumbnail_path, ...listAssets(id).flatMap((a) => [a.file_path, a.proxy_path]), ...listRenderJobsOfProject(id).flatMap((j) => [j.video_path, j.audio_path, j.script_path])];
      for (const path of new Set(paths.filter((p): p is string => Boolean(p?.startsWith("r2://") && p.includes(`/${id}/`))))) await deleteR2Object(path);
      await deleteR2Prefix(projectPrefix(entry.ownerEmail, id, clean));
    }
    for (const dir of await localDirs(id)) await rm(dir, { recursive: true, force: true });
  }
}

export async function purgeTrash(entry: TrashEntry, clean: Clean): Promise<void> {
  const contents = trashContents(entry);
  // File trước, dữ liệu sau: file xóa lỗi thì mục vẫn ở thùng rác để thử lại.
  await removeFiles(entry, clean);
  for (const { id } of entry.projects) { deleteProject(id); deleteProjectHistory(entry.ownerEmail, id); }
  deleteProjectNotifications(entry.ownerEmail, entry.projects.map((p) => p.id));
  await save({ ...entry, contents, purgedAt: new Date().toISOString(), product: null });
}

/** Chạy lúc mở app và mỗi 6 giờ, trên cả PC lẫn máy chủ: mỗi nơi dọn file của mình. */
export async function sweepTrash(clean: Clean, now = Date.now()): Promise<number> {
  let purged = 0;
  for (const owner of listTrashOwners()) {
    for (const entry of await listTrash(owner)) {
      try {
        if (!entry.purgedAt) {
          if (now - Date.parse(entry.at) < TRASH_DAYS * DAY) continue;
          await purgeTrash(entry, clean);
          purged += 1;
        } else if (now - Date.parse(entry.purgedAt) > FORGET_AFTER && !entry.sheet?.pending && !entry.content?.pending) {
          await deleteSiteSetting(keyOf(owner, entry.id));
        } else {
          // Lệnh dừng mà agent không tới lấy sau 1 ngày thì đóng.
          if (now - Date.parse(entry.purgedAt) > DAY) closeProjectOrders(owner, { projectIds: entry.projects.map((p) => p.id) }, "Chủ đã xóa dự án này.");
          // Máy khác đã xóa hẳn: dọn nốt thư mục trên máy này.
          for (const { id } of entry.projects) if (!getProject(id)) for (const dir of await localDirs(id)) await rm(dir, { recursive: true, force: true });
        }
      } catch (error) { console.error(`[trash] ${entry.id} failed:`, message(error)); }
    }
  }
  return purged;
}

/* ===== Đồng bộ Sheet không kéo lại mục đã xóa ===== */
/** item_id đã xóa khỏi kho mà dòng Sheet còn đó. Thử xóa lại trước. */
export async function blockedItemIds(ownerEmail: string): Promise<Set<string>> {
  const owed = (await listTrash(ownerEmail)).filter((e) => e.sheet?.pending);
  if (!owed.length) return new Set();
  // Chủ đã tự thêm lại sản phẩm đó: dòng Sheet là của sản phẩm mới, để yên.
  const have = new Set(listProducts(ownerEmail).map((p) => p.item_id));
  const readded = owed.filter((e) => have.has(e.sheet!.itemId));
  for (const e of readded) e.sheet!.pending = false;
  const rest = owed.filter((e) => e.sheet!.pending);
  for (const e of [...readded, ...await clearSheetRows(rest)]) await save(e).catch(() => {});
  return new Set(rest.filter((e) => e.sheet!.pending).map((e) => e.sheet!.itemId));
}

/** Bỏ dòng nội dung đã xóa; skip = dòng có dự án chủ đã xóa, không tự tạo lại. */
export async function visibleQueue<T extends { row: number; deTai: string }>(ownerEmail: string, items: T[]): Promise<{ items: T[]; skip: Set<number> }> {
  const entries = await listTrash(ownerEmail);
  const owed = entries.filter((e) => e.content?.pending);
  const gone = new Set(owed.map((e) => `${e.content!.row}|${plain(e.content!.topic)}`));
  if (owed.length) for (const e of await clearSheetRows(owed)) await save(e).catch(() => {});
  const shown = items.filter((i) => !gone.has(`${i.row}|${plain(i.deTai)}`));
  const kept = entries.flatMap((e) => e.keepRows ?? []);
  return { items: shown, skip: new Set(shown.filter((i) => kept.some((k) => k.row === i.row && plain(k.topic) === plain(i.deTai))).map((i) => i.row)) };
}
