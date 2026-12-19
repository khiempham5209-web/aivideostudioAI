// File và ảnh trong đoạn chat. Supabase chỉ giữ dòng chữ
// "📎 tên: /api/files?path=…"; file nằm ở R2 (hoặc storage/projects/chat khi máy chưa
// nối R2), mỗi đoạn chat một thư mục để xem và dọn theo đoạn.
import { mkdir, readdir, rm, stat, writeFile } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { deleteR2Object, isR2Configured, listR2Prefix, parseR2Uri, r2Uri, signedR2Url, uploadBufferToR2 } from "./cloud/r2-storage.js";

type Clean = (name: string) => string;
export interface ChatFile { path: string; name: string; size: number; at: string | null }

export const CHAT_MAX_FILES = 10;
const AGENT_LINK_SEC = 24 * 3600;
const FILE_LINE = /^📎 (.+?): \/api\/files\?path=(\S+)$/gm;

const r2Folder = (owner: string, threadId: string, clean: Clean) => `${clean(owner.replace("@", "_at_"))}/chat/${clean(threadId)}/`;
const localFolder = (owner: string, threadId: string, clean: Clean) => resolve("storage", "projects", "chat", clean(owner.replace("@", "_at_")), clean(threadId));
/** Tên lưu có dấu thời gian ở đầu để không trùng; bỏ đi khi hiện. */
const shownName = (stored: string) => stored.replace(/^(\d{8}-\d{6}|\d{13})-(\d{1,3}-)?/, "") || stored;

export const fileLine = (file: { name: string; path: string }) => `📎 ${file.name.replace(/[\r\n]+/g, " ")}: /api/files?path=${encodeURIComponent(file.path)}`;

let counter = 0;
export async function saveChatFile(owner: string, threadId: string, name: string, body: Buffer, mimeType: string, clean: Clean): Promise<ChatFile> {
  // Số đếm: hai ảnh dán cùng lúc trùng tên vẫn là hai file.
  const stored = `${Date.now()}-${(counter = (counter + 1) % 1000)}-${name}`;
  let path: string;
  if (isR2Configured()) path = await uploadBufferToR2(body, r2Folder(owner, threadId, clean) + stored, mimeType);
  else {
    const dir = localFolder(owner, threadId, clean);
    await mkdir(dir, { recursive: true });
    path = join(dir, stored);
    await writeFile(path, body);
  }
  return { path, name, size: body.length, at: new Date().toISOString() };
}

export async function listChatFiles(owner: string, threadId: string, clean: Clean): Promise<ChatFile[]> {
  if (!clean(threadId)) return [];
  if (isR2Configured()) {
    return (await listR2Prefix(r2Folder(owner, threadId, clean))).map((o) => ({ path: r2Uri(o.key), name: shownName(o.key.split("/").pop() ?? ""), size: o.size, at: o.lastModified }));
  }
  const dir = localFolder(owner, threadId, clean);
  const out: ChatFile[] = [];
  for (const name of await readdir(dir).catch(() => [] as string[])) {
    const info = await stat(join(dir, name)).catch(() => null);
    if (info?.isFile()) out.push({ path: join(dir, name), name: shownName(name), size: info.size, at: info.mtime.toISOString() });
  }
  return out;
}

/** Chỉ xóa được file thật sự nằm trong đoạn chat này. paths = null: tất cả. */
export async function deleteChatFiles(owner: string, threadId: string, paths: string[] | null, clean: Clean): Promise<{ count: number; bytes: number }> {
  const files = (await listChatFiles(owner, threadId, clean)).filter((f) => !paths || paths.includes(f.path));
  for (const file of files) {
    if (file.path.startsWith("r2://")) await deleteR2Object(file.path);
    else if (file.path.startsWith(localFolder(owner, threadId, clean) + sep)) await rm(file.path, { force: true });
  }
  return { count: files.length, bytes: files.reduce((sum, f) => sum + f.size, 0) };
}

/** Agent không có phiên đăng nhập để mở /api/files: kèm đường tải riêng, hết
 *  hạn sau 24 giờ. File chủ đã xóa thì ghi deleted. */
export async function withAgentFiles<T extends Record<string, unknown>>(messages: T[], clean: Clean): Promise<T[]> {
  const folders = new Map<string, Promise<Set<string>>>();
  return Promise.all(messages.map(async (message) => {
    const found = [...String(message.content ?? "").matchAll(FILE_LINE)];
    if (!found.length || !isR2Configured()) return message;
    const files = (await Promise.all(found.map(async ([, name, encoded]) => {
      let path = "";
      try { path = decodeURIComponent(encoded); } catch { return null; }
      const folder = path.match(/^r2:\/\/[^/]+\/([^/]+\/chat\/([^/]+)\/)[^/]+$/);
      if (!folder || folder[2] !== clean(String(message.thread_id ?? "")) || parseR2Uri(path).bucket !== process.env.R2_BUCKET) return null;
      if (!folders.has(folder[1])) folders.set(folder[1], listR2Prefix(folder[1]).then((list) => new Set(list.map((o) => r2Uri(o.key)))));
      if (!(await folders.get(folder[1])!).has(path)) return { name, deleted: true };
      return { name, url: await signedR2Url(path, AGENT_LINK_SEC, name), expiresAt: new Date(Date.now() + AGENT_LINK_SEC * 1000).toISOString() };
    }))).filter((f) => f !== null);
    return files.length ? { ...message, files } : message;
  }));
}
