// File R2 chủ cho vào thùng rác từ màn Quản lý dung lượng (khác thùng rác
// dự án ở trash.ts). File vẫn nằm trên R2 tới khi xóa hẳn nên khôi phục được.
// Mỗi file là một bản ghi "filetrash:<email>:<id>" trong site_settings.
import { randomBytes } from "node:crypto";
import { deleteSiteSetting, listSiteSettings, setSiteSetting } from "./storage/db.js";

export interface FileTrash {
  id: string;
  ownerEmail: string;
  at: string;
  /** asset:<id> | job:<id> | orphan:<uri> */
  ref: string;
  uri: string;
  name: string;
  bytes: number;
  projectId: string | null;
  purgedAt: string | null;
}

const keyOf = (owner: string, id = "") => `filetrash:${owner}:${id}`;

export async function saveFileTrash(entry: FileTrash): Promise<void> {
  const stored = await setSiteSetting(keyOf(entry.ownerEmail, entry.id), JSON.stringify(entry));
  if (!stored && process.env.DATABASE_URL) throw Object.assign(new Error("Chưa nối được máy chủ dữ liệu. Thử lại sau."), { statusCode: 503 });
}

export async function listFileTrash(ownerEmail: string): Promise<FileTrash[]> {
  const out: FileTrash[] = [];
  for (const row of await listSiteSettings(keyOf(ownerEmail))) {
    try { out.push(JSON.parse(row.value) as FileTrash); } catch { /* bản ghi hỏng: bỏ qua */ }
  }
  return out.sort((a, b) => b.at.localeCompare(a.at));
}

export const newFileTrash = (ownerEmail: string, item: { ref: string; uri: string; fileName: string; sizeBytes: number; projectId: string | null }, at: string): FileTrash => ({
  id: `file-${Date.now().toString(36)}${randomBytes(4).toString("hex")}`,
  ownerEmail, at, ref: item.ref, uri: item.uri, name: item.fileName, bytes: item.sizeBytes, projectId: item.projectId, purgedAt: null,
});

export const forgetFileTrash = (entry: FileTrash) => deleteSiteSetting(keyOf(entry.ownerEmail, entry.id));
