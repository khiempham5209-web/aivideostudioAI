/**
 * R2 storage classification + cleanup rules.
 *
 * Every object the app puts in Cloudflare R2 belongs to exactly one storage
 * class, decided at upload time from the R2 key category / asset context
 * (see r2Key() in src/api.ts: "<owner>/<projectId>/<category>/<file>").
 * The class drives retention:
 *
 *  - project_asset — source material of a project (uploads, stock downloads,
 *    generated voice/SFX, thumbnails). Kept while the project is active;
 *    NEVER auto-deleted. Only becomes a cleanup candidate (confirm-required)
 *    when its project has been inactive for a long time.
 *  - final_output — a finished render (render_jobs.video_path). Permanent
 *    until the user confirms the file is saved on their PC; even then it is
 *    only clearable through the confirm/trash flow, never auto-deleted.
 *  - proxy — preview proxies. Temporary: 7-day TTL.
 *  - exchange_tmp — scratch files exchanged between desktop/web/Muse.
 *    Temporary: 72-hour TTL.
 *  - draft — outputs of render jobs that closed without becoming a final
 *    (failed/cancelled). Temporary: expires 7 days after the job closes.
 *
 * Unknown/unclassified items default to project_asset — the safe class that
 * is never auto-deleted.
 */

export type StorageClass = "project_asset" | "final_output" | "proxy" | "exchange_tmp" | "draft";

export const STORAGE_CLASSES: StorageClass[] = ["project_asset", "final_output", "proxy", "exchange_tmp", "draft"];

const DAY_MS = 24 * 60 * 60 * 1000;

/** TTL per class, in ms from creation. null = no automatic expiry. */
export const STORAGE_CLASS_TTL_MS: Record<StorageClass, number | null> = {
  project_asset: null,
  final_output: null,
  proxy: 7 * DAY_MS,
  exchange_tmp: 3 * DAY_MS, // 72 hours
  draft: 7 * DAY_MS,
};

/** Cloudflare R2 free tier storage allowance — the reference the usage
 *  endpoint reports against. */
export const R2_FREE_TIER_BYTES = 10 * 1024 * 1024 * 1024;

/** Orphaned R2 objects larger than this always need a human confirm before
 *  they can even be trashed; smaller orphans also need confirm (they are
 *  unclassified by definition) — the size is reported so the user can
 *  prioritise. */
export const ORPHAN_CONFIRM_BYTES = 50 * 1024 * 1024;

/** Two-stage trash: an item flagged trashed is only permanently deleted
 *  once this grace period has passed (or the user confirms immediately). */
export const TRASH_GRACE_MS = 7 * DAY_MS;

/** A project_asset becomes a confirm-required cleanup candidate when its
 *  project has not been touched for this long. */
export const PROJECT_INACTIVE_MS = 30 * DAY_MS;

export function isStorageClass(value: unknown): value is StorageClass {
  return typeof value === "string" && (STORAGE_CLASSES as string[]).includes(value);
}

export interface ClassifyInput {
  /** R2 key category segment (see r2Key in src/api.ts): "source", "audio",
   *  "image", "output", "proxy", "tmp", a downloaded stock asset type, … */
  category?: string | null;
  /** Asset type as stored on the assets row: video | audio | image | other. */
  assetType?: string | null;
  fileName?: string | null;
  /** True when the file is a preview proxy (assets.proxy_path). */
  isProxy?: boolean;
}

/**
 * Derives the storage class for a file being stored. Pure and deterministic
 * so it can be unit-tested; callers pass whatever context they have and any
 * missing/unknown context falls back to the safe project_asset class.
 */
export function classifyStorage(input: ClassifyInput): StorageClass {
  const category = (input.category ?? "").trim().toLowerCase();
  const fileName = (input.fileName ?? "").trim().toLowerCase();

  if (input.isProxy || category === "proxy" || /(^|[-_.])proxy([-_.]|$)/.test(fileName)) {
    return "proxy";
  }
  if (category === "tmp" || category === "temp" || category === "exchange" || category === "exchange_tmp" || category === "scratch") {
    return "exchange_tmp";
  }
  if (category === "output") {
    // Render outputs published under "output": the finished video is the
    // final; its sidecar files (script/subtitle/thumbnail) belong to the
    // project, and the generated voice track is a project asset too.
    if (fileName === "video.mp4" || fileName.endsWith(".mp4") || fileName.endsWith(".webm") || fileName.endsWith(".mov")) {
      return "final_output";
    }
    return "project_asset";
  }
  // "source" | "audio" | "image" | "video" | "other" | stock types | anything
  // unknown → project material, never auto-deleted.
  return "project_asset";
}

/** ISO expiry for a class counted from `from` (creation/close time), or null
 *  when the class never expires automatically. */
export function computeExpiresAt(storageClass: StorageClass, from: Date = new Date()): string | null {
  const ttl = STORAGE_CLASS_TTL_MS[storageClass];
  if (ttl === null) return null;
  return new Date(from.getTime() + ttl).toISOString();
}

/** Splits an R2 key built by r2Key() into its segments. Returns nulls for
 *  keys that do not follow the "<owner>/<projectId>/<category>/<file>"
 *  shape (legacy or foreign objects). */
export function parseR2Key(key: string): {
  owner: string | null;
  projectId: string | null;
  category: string | null;
  fileName: string | null;
} {
  const parts = key.replace(/^\/+/, "").split("/");
  if (parts.length < 4) return { owner: null, projectId: null, category: null, fileName: null };
  return {
    owner: parts[0] || null,
    projectId: parts[1] || null,
    category: parts[2] || null,
    fileName: parts.slice(3).join("/") || null,
  };
}

/** One stored file considered by the cleanup sweeper, normalised from an
 *  assets row, a render job's final video, or an orphaned R2 object. */
export interface SweepItem {
  /** Stable identifier used by the API/UI: "asset:<id>", "job:<id>" or
   *  "orphan:<r2 uri>". */
  ref: string;
  /** r2:// URI of the object, when it lives in R2. */
  uri: string | null;
  projectId: string | null;
  fileName: string;
  sizeBytes: number;
  /** null = unclassified (legacy row or orphan) — always confirm-required. */
  storageClass: StorageClass | null;
  expiresAt: string | null;
  trashedAt: string | null;
  /** Only meaningful for final_output: has the user confirmed a local copy? */
  localSaved: boolean;
  /** Project's updated_at, for the inactive-project rule. */
  projectUpdatedAt: string | null;
}

export type SweepAction = "delete_now" | "needs_confirm" | "keep";

export interface SweepDecision {
  action: SweepAction;
  reason: string;
}

function isPast(iso: string | null, now: Date): boolean {
  if (!iso) return false;
  const t = Date.parse(iso);
  return Number.isFinite(t) && t < now.getTime();
}

/**
 * The sweeper's rulebook, as a pure function:
 *
 *  delete_now (the ONLY auto-delete cases):
 *   - already trashed and the 7-day grace has passed;
 *   - expired proxy / exchange_tmp / draft items.
 *
 *  needs_confirm (never auto-deleted; the user must approve trashing):
 *   - final_output not yet confirmed saved to PC (clearable only by hand);
 *   - final_output saved to PC (clearable — still goes through confirm);
 *   - project_asset of a project inactive > 30 days;
 *   - orphaned objects (no DB row) — flagged with size, >50MB called out;
 *   - any unclassified item.
 *
 *  keep: everything else.
 */
export function decideSweepAction(item: SweepItem, now: Date = new Date()): SweepDecision {
  if (item.trashedAt) {
    if (isPast(item.trashedAt, new Date(now.getTime() - TRASH_GRACE_MS))) {
      return { action: "delete_now", reason: "trashed_past_grace" };
    }
    return { action: "keep", reason: "trashed_within_grace" };
  }

  if (item.storageClass === null) {
    return {
      action: "needs_confirm",
      reason: item.uri && item.ref.startsWith("orphan:")
        ? item.sizeBytes > ORPHAN_CONFIRM_BYTES
          ? "orphan_large"
          : "orphan"
        : "unclassified",
    };
  }

  switch (item.storageClass) {
    case "proxy":
    case "exchange_tmp":
    case "draft":
      if (isPast(item.expiresAt, now)) {
        return { action: "delete_now", reason: `expired_${item.storageClass}` };
      }
      return { action: "keep", reason: "temp_not_expired" };
    case "final_output":
      return {
        action: "needs_confirm",
        reason: item.localSaved ? "final_saved_clearable" : "final_not_saved",
      };
    case "project_asset":
      if (item.projectUpdatedAt && isPast(item.projectUpdatedAt, new Date(now.getTime() - PROJECT_INACTIVE_MS))) {
        return { action: "needs_confirm", reason: "inactive_project" };
      }
      return { action: "keep", reason: "active_project_asset" };
  }
}
