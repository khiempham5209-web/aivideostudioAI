import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { fetchPublishedVersion, GITHUB_VERSION_URL } from "./update-check.js";
import { loadTimelineFx } from "./render/timeline-fx.js";
import { createReadStream, existsSync, statfsSync } from "node:fs";
import os from "node:os";
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { spawn } from "node:child_process";
import { copyFile, mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join, resolve } from "node:path";
import dotenv from "dotenv";
import { targetVoiceWords } from "./voice-rate.js";
import { generateScriptFromPrompt, generateProductFactSheet, generateProductConcepts, callGemini, DEFAULT_MODEL, type ProductFactSheet } from "./agent/prompt-to-script.js";
import { runTemplatePipeline } from "./render/template-pipeline.js";
import { ACTED_PREFIX, cleanMotionMode, readActing, type SceneActing } from "./scene-acting.js";
import { composeTemplate } from "./render/template-composer.js";
import { renderProjectTimeline } from "./render/timeline-renderer.js";
import { captionsForAsset } from "./captions.js";
import { cleanSubtitleMode, matchSubmitted, missingLines, saveTranslations, secondLang, toSrt, translateLines, zipFiles, type Cue, type SubtitleMode } from "./subtitles.js";
import { foreignVoice, isVoiceLang, langFolder, langLabel, langStatus, mergeVoiceLangs, readVoiceLangs, secondForeignVoice, voiceStore, wantsRun, wordsKey, type LangRun } from "./voice-langs.js";
import { isSubtitleLang, langName, readSubtitlePlan, SUBTITLE_LANGS } from "./subtitle-langs.js";
import { storyCues, storyPieces } from "./story-timeline.js";
import { AUTO_VIDEO_MAX_CUT_OFF, autoVideoGaveUp, autoVideoStep, EXE_BUSY_NOTES, pipelineSceneIds, settledPart, type AutoVideoState } from "./story-video.js";
import { cleanVoiceDefault, readVoiceDefault } from "./voice-default.js";
import { DEFAULT_VOICE_ID, findVoiceOption, getEffectiveVoiceOptions, VOICE_OPTIONS } from "./tts/voice-catalog.js";
import { createTtsClient } from "./tts/tts-client.js";
import { loadConfig } from "./config.js";
import { toSlug } from "./utils/slug.js";
import { hashPassword, verifyPassword, generateTotpSecret, verifyTotpCode, buildTotpQrCode } from "./auth/local-auth.js";
import { FFMPEG_BIN, FFPROBE_BIN } from "./utils/binaries.js";
import { assembleClips, probeMedia } from "./render/clip-assembler.js";
import { cleanImageMotion } from "./render/video-tools.js";
import { storyTransition, cleanTransition } from "./render/scene-transitions.js";
import { STAB_MAX_SEC, pruneStabilized, stabFileName, stabLevel, stabProgress, stabilizedFile } from "./render/stabilize.js";
import { mergeClientPrefs } from "./client-prefs.js";
import { fetchYouTubeChannel } from "./youtube-channel.js";
import { channelAccounts, channelBase, readAccountKey, tiktokConnectionId } from "./channel-accounts.js";
import { canReadChannelProfile, fetchChannelAvatar, readChannelProfile } from "./channel-profile.js";
import { buildClipPlan, checkSubmission, planPartStatus, retimePlan, scriptKeyOf, type ClipFile, type ClipPlan, type ClipSlotName, type PlanScene } from "./clip-plan.js";
import pLimit from "p-limit";
import { getDurationSec } from "./assets/audio-tools.js";
import { generateOmniVideo, downloadVeoVideoFromUri } from "./video-gen/veo-client.js";
import { fetchMedia } from "./assets/image-fetcher.js";
import { gzipSync } from "node:zlib";
import { addTraffic, RENDER_FREE_BYTES, trafficDay, trafficKindOf, trafficLevel } from "./server-traffic.js";
import { CHAT_MAX_FILES, deleteChatFiles, fileLine, listChatFiles, saveChatFile, withAgentFiles } from "./chat-files.js";
import { forgetFileTrash, listFileTrash, newFileTrash, saveFileTrash, type FileTrash } from "./file-trash.js";
import { listTrashOwners } from "./storage/db.js";
import { blockedItemIds, listTrash, moveToTrash, previewTrash, purgeTrash, restoreTrash, sweepTrash, trashContents, visibleQueue, TRASH_DAYS, type TrashTarget } from "./trash.js";
import { fetchShopeeGallery, deriveShopeeItemId } from "./assets/shopee-gallery.js";
import { deleteR2Object, downloadR2Buffer, downloadR2ToFile, isR2Configured, listAllR2Objects, r2Uri, signedR2SlotUrl, signedR2UploadUrl, signedR2Url, uploadBufferToR2, uploadFileToR2, type R2ObjectInfo } from "./cloud/r2-storage.js";
import {
  computeExpiresAt,
  decideSweepAction,
  isStorageClass,
  parseR2Key,
  R2_FREE_TIER_BYTES,
  type SweepItem,
} from "./cloud/storage-classes.js";
import {
  addContentQueueRowToSheet,
  fetchAllContentQueue,
  fetchContentQueueRowScript,
  fetchPendingContentQueue,
  fetchProductsFromSheet,
  fetchRowsMissingItemId,
  fillSheetRowFields,
  type SheetPushUpdate,
  type SheetRowFill,
  isProductSheetConfigured,
  logProductClick,
  logDailyVisit,
  markContentQueueDone,
  pushProductUpdatesToSheet,
  writeContentQueueResult,
} from "./cloud/product-sheet-sync.js";
import {
  createProject,
  loadPostgresIntoSqlite,
  mergeBridgeTablesFromPostgres,
  listSyncTransferLog,
  syncTransferSummary,
  getSyncLogReport,
  createSession,
  clearMustChangePassword,
  listLocalAuthAccounts,
  getLocalAuth,
  setLocalAuthPassword,
  setLocalAuthTotp,
  deleteLocalAuth,
  getLoginEmailCode,
  saveLoginEmailCode,
  bumpLoginEmailCodeAttempts,
  deleteLoginEmailCode,
  getOrCreateDeviceToken,
  getDeviceTokenEmail,
  addProjectScene,
  addTrack,
  createAsset,
  updateAssetStorage,
  listAssetsForOwner,
  setAssetProxyPath,
  setAssetLocalPath,
  createClip,
  replaceTimelineClips,
  logOrderPicked,
  createRenderJob,
  createVideoGenJob,
  deleteClip,
  deleteSession,
  deleteAsset,
  deleteProject,
  deleteScene,
  deleteTrack,
  getAsset,
  getAssetByFilePath,
  getUserSettings,
  getSession,
  getClip,
  getScene,
  getTrack,
  getLatestJobForProject,
  getLatestVideoOfProject,
  cleanupStaleRenderJobs,
  staleRenderJobIds,
  getProject,
  getStats,
  getPgWriteHealth,
  getBridgeMergeHealth,
  getUser,
  getUserProject,
  getRenderJob,
  getVideoGenJob,
  isUserFile,
  listUserStoragePaths,
  listClips,
  listProjects,
  claimSheetImport,
  sameProjectName,
  type ProjectRecord,
  listAssets,
  listRenderJobsForOwner,
  listScenes,
  listTracks,
  moveScene,
  replaceProjectScenes,
  linkProjectToProduct,
  listProjectsWithPartsDoing,
  listStoriesForExeVideo,
  hasActiveRenderJob,
  listStoriesWithVoiceLangs,
  listProjectsOfUnmadeProducts,
  splitClip,
  updateClip,
  updateScene,
  updateProject,
  setProjectReviewStatus,
  updateRenderJob,
  updateVideoGenJob,
  updateTrack,
  updateUserSettings,
  listChannelAutoFetchSettings,
  upsertUser,
  getGoogleRefreshToken,
  getGoogleRefreshTokenLive,
  setGoogleRefreshToken,
  listProducts,
  getProduct,
  getProductByItemId,
  listPublicProducts,
  listPublicProductsLive,
  incrementProductClicks,
  logPageView,
  getPageViewCount,
  getSiteSetting,
  setSiteSetting,
  deletePostgresProductsById,
  createProduct,
  updateProduct,
  deleteProduct,
  upsertProductFromSheet,
  deleteProductsByIds,
  transferProductProgress,
  createChannelSnapshot,
  listChannelSnapshots,
  getTikTokConnection,
  listTikTokConnections,
  upsertTikTokConnection,
  patchTikTokConnection,
  deleteTikTokConnection,
  deleteSiteSetting,
  deleteNotifications,
  projectTrashOf,
  type TikTokConnectionRecord,
  upsertDevice,
  listDevices,
  getDevice,
  canonicalDeviceId,
  revokeDevice,
  bindSessionToDevice,
  getStatsCache,
  setStatsCache,
  invalidateStatsCache,
  agentHasProject,
  onSharedWrite,
  pullProjectScenes,
  saveMuseSeen,
  noteRemoteChange,
  setRemoteReportsLive,
  getActiveAgentByTokenHash,
  getAgent,
  readServerTraffic,
  saveServerTraffic,
  listAgents,
  listAllAgents, knownOwnerEmails, storedAgentHours,
  saveAgent,
  saveAgentToken,
  readAgentToken,
  touchAgent,
  type AgentRecord,
  createClaudeRequest as rawCreateClaudeRequest,
  listClaudeRequests,
  listPendingClaudeRequests,
  getClaudeRequest,
  updateClaudeRequest,
  updateProjectParts,
  createNotification,
  listNotifications,
  countUnreadNotifications,
  markNotificationRead,
  markAllNotificationsRead,
  seedNotificationHistory,
  listChatReadMarkers,
  setChatReadMarker,
  DEFAULT_PRODUCT_RULES,
  type TimelineTrackType,
  neonTransferLimitBytes,
  getNeonApiStatus,
  saveNeonApiConfig,
  fetchNeonUsage,
} from "./storage/db.js";
import { clearOrderUnpicked, clearPartNotices, notifyOrderUnpicked, orderUnpickedNotified, updateClaudeRequestPayload } from "./storage/db.js";
import { buildAgentOrder, storyLengthSec } from "./agent-order.js";
import { FAILED, NEEDS_REVIEW, friendlyJobError, noticeBody, noticeTitle, PART_LABELS, partNotice } from "./notice-text.js";
import { MAX_PRODUCT_PHOTOS, PRODUCT_PHOTO_ROLES, productPhotosOf, setPhotoRole, warehousePhotos } from "./product-photos.js";
import { checkLocalMaker } from "./local-maker.js";
import { drawSize, drawStyle, castPrompt, pickActing, readCast, runDrawing, scenePlan, sceneText, type CastPerson, type DrawItem } from "./scene-drawing.js";
import { IMAGE_STYLES, cleanImageStyle } from "./image-styles.js";
import { DEFAULT_STORY_RULES, LOCKED_SCENE_RULES, checkSceneVisual, clipSlotProblem, cleanMotionClips, storyClipTarget, sceneNumberOf, STORY_MOTION_RULE, storyVisualState, type StoryVisualState } from "./story-visuals.js";

/** The order in its fixed form, addressed to the agent it is for.
 *  payload.agentId names the only agent that may see it; none = Muse. */
function buildOrder(ownerEmail: string, kind: string, input: unknown): Record<string, unknown> {
  const payload = buildAgentOrder(ownerEmail, kind, input);
  if (!isOtherAgent(payload.agentId)) return payload;
  const name = agentName(payload.agentId);
  const order = payload.order as { instruction?: string } | undefined;
  return {
    ...payload,
    agentName: name,
    ...(order?.instruction ? { order: { ...order, recipient: name, instruction: `NGƯỜI NHẬN: ${name}\n${order.instruction.split("Muse").join(name)}` } } : {}),
  };
}

/** Mọi lệnh giao agent đi qua đây: server đóng gói payload theo mẫu lệnh
 *  cố định (payload.order — xem src/agent-order.ts). Field cũ giữ nguyên. */
function createClaudeRequest(data: Parameters<typeof rawCreateClaudeRequest>[0]): ReturnType<typeof rawCreateClaudeRequest> {
  let payload = data.payload as Record<string, unknown>;
  try { payload = buildOrder(data.ownerEmail, data.kind, data.payload); }
  catch (error) { console.error("Đóng gói lệnh agent lỗi (vẫn giao payload gốc):", error instanceof Error ? error.message : String(error)); }
  return rawCreateClaudeRequest({ ...data, payload });
}

/* ===== Nhiều agent (chủ chốt 2026-12-18) =====
 * Người làm một phần việc được ghi bằng một giá trị: "Muse" (token cầu nối
 * sẵn có) hoặc "agent:<id>" (agent thêm ở Cài đặt, token riêng). Cùng giá
 * trị đó nằm trong workConfig, parts[x].provider, clipMode.maker và
 * payload.agentId của lệnh. */
const isOtherAgent = (value: unknown): value is string => typeof value === "string" && /^agent:agt_[A-Za-z0-9_]+$/.test(value);
const isAgentValue = (value: unknown): value is string => value === "Muse" || isOtherAgent(value);
function agentName(value: unknown): string {
  return isOtherAgent(value) ? getAgent(value.slice(6))?.name ?? "Agent đã xóa" : "Muse";
}
/** payload.agentId for an order meant for this worker (Muse has none). */
/** Still connected, whatever its on/off switch says: work it already has goes back to it. */
const agentExists = (value: unknown): value is string => value === "Muse" || (isOtherAgent(value) && getAgent(value.slice(6))?.status === "active");
const agentIdOf = (value: unknown) => (isOtherAgent(value) ? { agentId: value } : {});
function assertAgentUsable(ownerEmail: string, value: unknown): string | null {
  if (!isAgentValue(value)) return null;
  if (isOtherAgent(value)) {
    const agent = getAgent(value.slice(6));
    if (!agent || agent.owner_email !== ownerEmail || agent.status !== "active") return "Agent được chọn đã bị xóa — chọn agent khác rồi giao lại.";
  }
  // Switched off in Settings ▸ Nguồn xử lý (an account preference).
  const prefs = (safeParseJson(getUserSettings(ownerEmail).client_prefs ?? "{}") as { prefs?: { agentsOff?: unknown } } | null)?.prefs;
  return Array.isArray(prefs?.agentsOff) && prefs.agentsOff.includes(value) ? `${agentName(value)} đang tắt ở Cài đặt ▸ Nguồn xử lý. Bật lại hoặc chọn agent khác.` : null;
}

/* Muse đọc việc từ server web. Khi web còn chạy bản chưa biết nhiều agent /
 * chia clip, lệnh loại mới sẽ rơi nhầm vào tay Muse — nên exe chặn lại. */
const MIN_WEB_FOR_AGENTS = "1.4.12";
let webVersionSeen: string | null = null;
/** Render answers for a server it has stopped (monthly free bandwidth used up, or stopped by hand). */
let webStopped = false;
const WEB_STOPPED_TEXT = "Agent chưa nhận được việc, web chưa mở được. Thường do hết 5 GB băng thông miễn phí của tháng: chờ sang tháng, hoặc vào Render xem phần Billing. App trên máy vẫn dùng bình thường.";
function noteToOwners(dedupeKey: string, title: string, body: string) {
  for (const ownerEmail of ALLOWED_EMAILS.length ? ALLOWED_EMAILS : knownOwnerEmails()) { // the desktop app may run without the list
    try { if (createNotification({ ownerEmail, kind: "server_traffic", title, body, linkPage: "storage-manager", dedupeKey })) emitNotificationsChanged(); }
    catch (error) { console.error("Server notice failed:", error instanceof Error ? error.message : String(error)); }
  }
}
/** Web server: save what was sent and warn before Render stops the server. */
async function serverTrafficTick(force = false) {
  if (!(await saveServerTraffic(force))) return;
  const month = await readServerTraffic(), level = trafficLevel(month?.bytes ?? 0);
  if (level && month) noteToOwners(`render-traffic-${level}:${trafficDay().slice(0, 7)}`, `Server web đã dùng ${level}% băng thông tháng này`,
    `${(month.bytes / 1024 ** 3).toFixed(1)} / 5 GB miễn phí. Hết 5 GB thì Render tạm dừng server tới tháng sau: agent không nhận việc, web không mở được.`);
}
async function refreshWebVersion() {
  try {
    const res = await fetch(`${PRODUCTION_BACKEND_URL}/api/desktop/version`, { signal: AbortSignal.timeout(8000) });
    webStopped = res.status === 503 && /^suspend/.test(res.headers.get("x-render-routing") ?? "");
    if (webStopped) noteToOwners(`render-stopped:${trafficDay().slice(0, 7)}`, "Server web đang bị Render tạm dừng", WEB_STOPPED_TEXT);
    if (res.ok) webVersionSeen = String(((await res.json()) as { version?: string }).version ?? "") || webVersionSeen;
  } catch { /* offline: keep what was last seen */ }
}
/** null = orders of the new kinds can be sent; otherwise why not. */
/** Agents hand translations in to the web server, which must know that address. */
const MIN_WEB_FOR_SUBTITLES = "1.4.23";
function subtitleOrdersBlocked(): string | null {
  if (gate.isReady()) return null; // agents do not go through the web server
  if (IS_PRODUCTION || DISABLE_WEB_RENDER || !process.env.DATABASE_URL) return null;
  if (webStopped) { void refreshWebVersion(); return `Server web đang bị Render tạm dừng. ${WEB_STOPPED_TEXT}`; }
  if (webVersionSeen && compareVersions(webVersionSeen, MIN_WEB_FOR_SUBTITLES) >= 0) return null;
  void refreshWebVersion();
  return `Agent nộp bản dịch qua web, mà web đang ở bản ${webVersionSeen ?? "chưa rõ"}. Cần phát hành bản ${MIN_WEB_FOR_SUBTITLES} trước.`;
}
function newOrdersBlocked(): string | null {
  if (gate.isReady()) return null; // agents do not go through the web server
  if (IS_PRODUCTION || DISABLE_WEB_RENDER || !process.env.DATABASE_URL) return null;
  if (webStopped) { void refreshWebVersion(); return `Server web đang bị Render tạm dừng. ${WEB_STOPPED_TEXT}`; }
  if (webVersionSeen && compareVersions(webVersionSeen, MIN_WEB_FOR_AGENTS) >= 0) return null;
  void refreshWebVersion(); // the web may just have been updated: the next try sees it
  return `Web đang chạy bản ${webVersionSeen ?? "chưa rõ"}, chưa dùng được phần này. Cần cập nhật web lên ${MIN_WEB_FOR_AGENTS} trở lên.`;
}
import { createGate, type GateCall } from "./agent-gate.js";
import { nextVisit, readAgentHours } from "./agent-hours.js";
import { getDriveAccessToken, ensureDriveFolder, uploadFileToDrive } from "./storage/drive.js";

dotenv.config({ path: ".env.local" });

const PORT = Number(process.env.API_PORT ?? process.env.PORT ?? 8787);
const MAX_BODY_BYTES = 1024 * 1024;
const PUBLIC_DIR = resolve("public");
const STORAGE_DIR = resolve("storage", "projects");
const OUTPUT_DIR = resolve("output");
const SESSION_COOKIE = "avs_session";
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID ?? "";
const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET ?? "";
const GOOGLE_REDIRECT_URI = process.env.GOOGLE_REDIRECT_URI ?? `http://127.0.0.1:${PORT}/api/auth/google/callback`;
const APP_PUBLIC_URL = process.env.APP_PUBLIC_URL?.replace(/\/+$/, "") ?? "";
const STORAGE_QUOTA_BYTES = Number(process.env.STORAGE_QUOTA_BYTES ?? 50 * 1024 * 1024 * 1024);
const APP_ENV = process.env.APP_ENV ?? process.env.NODE_ENV ?? "development";
const IS_PRODUCTION = APP_ENV === "production";
// 512MB matches Vercel/Render's own request-body ceiling, so the web build
// still needs it (and pushes larger files through R2 direct-upload instead —
// see handleCreateDirectAssetUpload). The desktop build has no such proxy in
// front of it and the file is already sitting on local disk, so there's no
// reason to cap a plain local re-save at the same size — use a much larger
// ceiling there just as a sanity guard against a runaway request.
const MAX_UPLOAD_BYTES = IS_PRODUCTION ? 512 * 1024 * 1024 : 20 * 1024 * 1024 * 1024;
// Fixed, not env-driven: this is always where the real deployed backend
// lives — the desktop build's self-update check compares against this,
// not against APP_PUBLIC_URL (which is self-referential per environment).
const PRODUCTION_BACKEND_URL = "https://aivideostudioaibackend.onrender.com";
// Full video render needs headless Chrome + ffmpeg — real RAM/CPU that the
// free Render web tier doesn't have (it OOMs mid-render, which surfaces as a
// raw 502 from the platform's edge, not a normal app error). Set this env
// var on that deployment to refuse the render endpoints with a clear message
// instead. Unset (default) on the desktop/local build, which has real
// machine resources to spend. Toggle back off once the Render plan has
// enough RAM to run this reliably.
const DISABLE_WEB_RENDER = process.env.DISABLE_WEB_RENDER === "true";
if (!IS_PRODUCTION && !DISABLE_WEB_RENDER && process.env.DATABASE_URL) {
  void refreshWebVersion();
  setInterval(() => void refreshWebVersion(), 5 * 60_000).unref();
}
const DESKTOP_DOWNLOAD_URL = "https://github.com/khiempham5209-web/aivideostudioAI/releases/latest/download/AI-Video-Studio-Setup.exe";
function webRenderBlockedMessage(): string {
  return `Xuất video trên bản web đang tạm khoá vì máy chủ free tier không đủ RAM để render (Chrome ẩn + ffmpeg). Vui lòng dùng bản desktop để xuất video: ${DESKTOP_DOWNLOAD_URL}`;
}
const ALLOWED_EMAILS = (process.env.ALLOWED_EMAILS ?? "")
  .split(",")
  .map((email) => email.trim().toLowerCase())
  .filter(Boolean);

// Explicit, deliberately loud escape hatch — the ALLOWED_EMAILS empty-list
// behavior already defaults to "deny all" in production on purpose (see
// isAllowedEmail below), so opening the app to literally anyone requires
// this separate flag rather than just clearing ALLOWED_EMAILS. Anyone who
// can reach the URL can then create an "account" (any email string, no
// verification) and spend this deployment's real Gemini/R2 quota — turn
// this back off (unset it, or set to anything other than "true") once
// you're done letting people in.
const ALLOW_PUBLIC_ACCESS = process.env.ALLOW_PUBLIC_ACCESS === "true";

// Chat AI bridge (Supabase). The backend is the ONLY side that talks to
// Supabase: the tables have RLS on with no public policies, so access goes
// through the service_role key held here in env — the frontend never sees
// the key and never calls Supabase directly. Missing env = chat endpoints
// report { connected: false } and the Chat AI page keeps its honest
// "bridge not connected" shell state.
const SUPABASE_URL = (process.env.SUPABASE_URL ?? "").replace(/\/+$/, "");
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";

const TEMPLATE_PRESETS = [
  { id: "review-film", name: "Review phim", style: "Review phim", description: "Hook, tom tat, diem hay, diem yeu va ket luan co dang xem khong." },
  { id: "sales-short", name: "Ban hang ngan", style: "Quang cao san pham", description: "Neu van de, loi ich, bang chung va CTA." },
  { id: "news-fast", name: "Tin tuc nhanh", style: "Tin tuc", description: "Headline, boi canh, du kien chinh va ket luan." },
  { id: "top-list", name: "Top list", style: "Top 5", description: "Countdown, ly do tung muc va ket luan nhanh." },
  { id: "knowledge", name: "Kien thuc", style: "Giai thich", description: "Mo van de, vi du, phan tich va tong ket." },
  { id: "story-drama", name: "Drama ke chuyen", style: "Ke chuyen kich tinh", description: "Hook to mo, cao trao, twist va thong diep." },
];

interface CreateVideoBody {
  prompt?: string;
  projectName?: string;
  render?: boolean;
  voiceId?: string;
  voiceName?: string;
  voiceSpeed?: number;
  /** Second voice for dialogue/Q&A mode — omit/empty for single-voice (default). */
  voice2Id?: string;
  folderName?: string;
  ratio?: string;
  style?: string;
  durationSec?: number;
  durationMode?: string;
  productId?: string;
  contentQueueRow?: number;
  mode?: string;
  platform?: string;
  /** Work-parts config (parts_json.workConfig) — Story and AFF. */
  workConfig?: unknown;
  approvalConfig?: unknown;
  /** true = the owner confirmed making another project with the same name. */
  duplicateOk?: boolean;
}

interface AuthUser {
  email: string;
  name: string;
  picture: string | null;
  sessionId: string;
  sessionCreatedAt: string;
  sessionDeviceId: string | null;
  mustChangePassword: boolean;
}

function isAllowedEmail(email: string): boolean {
  if (ALLOW_PUBLIC_ACCESS) return true;
  if (ALLOWED_EMAILS.length === 0) return !IS_PRODUCTION;
  return ALLOWED_EMAILS.includes(email.trim().toLowerCase());
}

function signOAuthState(payload: string): string {
  return createHmac("sha256", GOOGLE_CLIENT_SECRET).update(payload).digest("base64url");
}

/** Where the owner started Google login, so the callback can send
 *  them back to THAT domain. The registered redirect_uri is a single
 *  fixed env value (old iota domain), so without this every Google
 *  login lands on the old domain: the session cookie is set there,
 *  the new domain never sees a logged-in boot, and its account
 *  picker (localStorage avs_known_accounts, per-origin) stays empty
 *  forever. Allowlist only — never an open redirect. */
function validateAuthReturnTo(raw: string | null): string | null {
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  if (url.protocol === "https:" && (host === "www.hukiai258.com" || host === "hukiai258.com")) {
    return "https://www.hukiai258.com/minan/app_studio";
  }
  if (url.protocol === "https:" && host === "videostudioai-iota.vercel.app") {
    return "https://videostudioai-iota.vercel.app/";
  }
  if (url.protocol === "http:" && (host === "localhost" || host === "127.0.0.1")) {
    return `http://${url.host}/`;
  }
  return null;
}

function createOAuthState(returnTo?: string | null, redirectUri?: string | null): string {
  const payload = Buffer.from(
    JSON.stringify({
      nonce: randomBytes(16).toString("hex"),
      iat: Date.now(),
      ...(returnTo ? { returnTo } : {}),
      ...(redirectUri ? { redirectUri } : {}),
    }),
  ).toString("base64url");
  return `${payload}.${signOAuthState(payload)}`;
}

/** Registered Google redirect URIs. GOOGLE_REDIRECT_URI may hold a
 *  comma-separated list; the canonical production URIs are always
 *  allowlisted. PREREQUISITE: every URI used here must ALSO be added
 *  in Google Cloud Console (OAuth client > Authorized redirect URIs)
 *  or Google rejects the login with redirect_uri_mismatch. */
const GOOGLE_REDIRECT_URIS: string[] = [
  ...GOOGLE_REDIRECT_URI.split(",").map((u) => u.trim()).filter(Boolean),
  "https://www.hukiai258.com/api/auth/google/callback",
  "https://videostudioai-iota.vercel.app/api/auth/google/callback",
].filter((u, i, all) => all.indexOf(u) === i);

/** Starting domain is authoritative: login begun on hukiai258.com
 *  uses the hukiai258 redirect_uri (Google chooser then says
 *  "Tiếp tục tới hukiai258.com", cookie lands there directly, no
 *  handoff needed); begun on iota/localhost keeps that origin. */
function pickGoogleRedirectUri(returnTo: string | null): string {
  if (returnTo) {
    try {
      const origin = new URL(returnTo).origin;
      const match = GOOGLE_REDIRECT_URIS.find((u) => {
        try { return new URL(u).origin === origin; } catch { return false; }
      });
      if (match) return match;
      // localhost/127.0.0.1 exe: callback on the same local origin.
      const host = new URL(returnTo).hostname;
      if (host === "localhost" || host === "127.0.0.1") return `${origin}/api/auth/google/callback`;
    } catch {}
  }
  return GOOGLE_REDIRECT_URIS[0];
}

function validateGoogleRedirectUri(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  if (GOOGLE_REDIRECT_URIS.includes(raw)) return raw;
  try {
    const url = new URL(raw);
    if (url.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "127.0.0.1")
      && url.pathname === "/api/auth/google/callback") return raw;
  } catch {}
  return null;
}

function decodeOAuthState(state: string): { returnTo: string | null; redirectUri: string | null } | null {
  const [payload, signature] = state.split(".");
  if (!payload || !signature) return null;
  const expected = signOAuthState(payload);
  const expectedBuffer = Buffer.from(expected);
  const signatureBuffer = Buffer.from(signature);
  if (expectedBuffer.length !== signatureBuffer.length) return null;
  if (!timingSafeEqual(expectedBuffer, signatureBuffer)) return null;
  try {
    const decoded = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { iat?: unknown; returnTo?: unknown; redirectUri?: unknown };
    if (typeof decoded.iat !== "number" || Date.now() - decoded.iat > 10 * 60 * 1000) return null;
    // Re-validate on the way out too: state is signed, but the
    // allowlist is the real guard against open redirects.
    return {
      returnTo: validateAuthReturnTo(typeof decoded.returnTo === "string" ? decoded.returnTo : null),
      redirectUri: validateGoogleRedirectUri(decoded.redirectUri),
    };
  } catch {
    return null;
  }
}

function isValidOAuthState(state: string): boolean {
  return decodeOAuthState(state) !== null;
}

/** The web server pays for every byte it sends; on this PC packing gains nothing. */
const wantsGzip = (res: ServerResponse) => IS_PRODUCTION && /\bgzip\b/.test(String(res.req?.headers["accept-encoding"] ?? ""));
function sendJson(res: ServerResponse, statusCode: number, data: unknown) {
  const text = IS_PRODUCTION ? JSON.stringify(data) : JSON.stringify(data, null, 2);
  const pack = text.length > 1024 && wantsGzip(res), body = pack ? gzipSync(text) : Buffer.from(text);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": body.length,
    ...(pack ? { "Content-Encoding": "gzip", Vary: "Accept-Encoding" } : {}),
  });
  res.end(body);
}

function redirect(res: ServerResponse, location: string) {
  res.writeHead(302, { Location: location });
  res.end();
}

function setCookie(res: ServerResponse, name: string, value: string, options = "Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000") {
  appendCookie(res, `${name}=${encodeURIComponent(value)}; ${options}`);
}

function clearCookie(res: ServerResponse, name: string) {
  appendCookie(res, `${name}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

function appendCookie(res: ServerResponse, cookie: string) {
  const existing = res.getHeader("Set-Cookie");
  if (!existing) {
    res.setHeader("Set-Cookie", cookie);
    return;
  }
  if (Array.isArray(existing)) {
    res.setHeader("Set-Cookie", [...existing.map(String), cookie]);
    return;
  }
  res.setHeader("Set-Cookie", [String(existing), cookie]);
}

function cookies(req: IncomingMessage) {
  const header = req.headers.cookie ?? "";
  return Object.fromEntries(
    header
      .split(";")
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const index = part.indexOf("=");
        return [part.slice(0, index), decodeURIComponent(part.slice(index + 1))];
      }),
  );
}

function currentUser(req: IncomingMessage): AuthUser | null {
  const sessionId = cookies(req)[SESSION_COOKIE];
  if (!sessionId) return null;
  const session = getSession(sessionId);
  if (!session) return null;
  if (!isAllowedEmail(session.email)) return null;
  return { email: session.email, name: session.name, picture: session.picture, sessionId: session.id, sessionCreatedAt: session.created_at, sessionDeviceId: session.device_id ?? null, mustChangePassword: Boolean(session.must_change_password) };
}

function requireUser(req: IncomingMessage, res: ServerResponse): AuthUser | null {
  const user = currentUser(req);
  if (user?.mustChangePassword) {
    sendJson(res, 403, { error: "Bạn cần đặt mật khẩu mới trước khi tiếp tục", mustChangePassword: true });
    return null;
  }
  if (!user) {
    sendJson(res, 401, { error: "Authentication required", loginUrl: "/api/auth/google/start" });
    return null;
  }
  return user;
}

/** Shared device-token resolver (server side): a fixed per-machine token
 *  may exist on Neon while this backend's local SQLite has not merged it
 *  yet (e.g. after a Render redeploy), so a local miss force-merges
 *  device_tokens + devices from Neon and retries once before rejecting.
 *  The revoked rule stays inside getDeviceTokenEmail: a token issued at
 *  or before its machine's revoked_at stamp is dead even after merge. */
let deviceTokenMergeInFlight: Promise<void> | null = null;
let deviceTokenLastMissMergeAt = 0;
async function resolveDeviceTokenEmail(token: string): Promise<string | null> {
  if (!token) return null;
  const local = getDeviceTokenEmail(token);
  if (local) return local;
  // Dedupe concurrent misses and throttle repeat misses so a stream of
  // unknown tokens cannot force a Neon merge per request. A token that
  // lands on Neon inside the throttle window resolves on a later retry.
  if (!deviceTokenMergeInFlight && Date.now() - deviceTokenLastMissMergeAt > 30_000) {
    deviceTokenLastMissMergeAt = Date.now();
    deviceTokenMergeInFlight = mergeBridgeTablesFromPostgres({ force: true, tables: ["device_tokens", "devices"] })
      .catch((error) => console.error("Device-token merge-on-miss failed:", error instanceof Error ? error.message : String(error)))
      .finally(() => { deviceTokenMergeInFlight = null; });
  }
  if (deviceTokenMergeInFlight) await deviceTokenMergeInFlight;
  return getDeviceTokenEmail(token) ?? null;
}

function sendText(res: ServerResponse, statusCode: number, text: string) {
  res.writeHead(statusCode, { "Content-Type": "text/plain; charset=utf-8" });
  res.end(text);
}

function runProcess(cmd: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn(cmd, args, { windowsHide: true });
    let err = "";
    proc.stderr.on("data", (chunk) => (err += chunk.toString()));
    proc.on("close", (code) => code === 0 ? resolve() : reject(new Error(`${cmd} failed (${code}): ${err}`)));
    proc.on("error", reject);
  });
}

function contentType(pathname: string): string {
  switch (extname(pathname).toLowerCase()) {
    case ".html":
      return "text/html; charset=utf-8";
    case ".css":
      return "text/css; charset=utf-8";
    case ".js":
      return "text/javascript; charset=utf-8";
    case ".webp":
      return "image/webp";
    case ".mp4":
      return "video/mp4";
    case ".mp3":
      return "audio/mpeg";
    case ".srt":
      return "text/plain; charset=utf-8";
    case ".json":
      return "application/json; charset=utf-8";
    case ".txt":
      return "text/plain; charset=utf-8";
    default:
      return "application/octet-stream";
  }
}

function isR2Path(pathname: string) {
  return pathname.startsWith("r2://");
}

function r2Key(ownerEmail: string, projectId: string, category: string, fileName: string) {
  return [
    sanitizeFileName(ownerEmail.replace("@", "_at_")),
    projectId,
    category,
    `${timestampForPath()}-${sanitizeFileName(fileName)}`,
  ].join("/");
}

function isAllowedFilePath(pathname: string, extraRoots: string[] = []): boolean {
  const plain = (p: string) => resolve(p).toLowerCase().replaceAll("\\", "/");
  const target = plain(pathname);
  return ["output", "storage", ...extraRoots].map(plain).some((root) => target === root || target.startsWith(`${root}/`));
}

async function sendFileByPath(req: IncomingMessage, res: ServerResponse, pathname: string, headOnly = false, extraRoots: string[] = [], downloadName?: string) {
  const filePath = resolve(pathname);
  if (!isAllowedFilePath(filePath, extraRoots)) {
    sendJson(res, 403, { error: "File path is not allowed" });
    return;
  }
  try {
    const info = await stat(filePath);
    if (!info.isFile()) {
      sendJson(res, 404, { error: "File not found" });
      return;
    }
    const range = req.headers.range;
    const type = contentType(filePath);
    const baseHeaders = {
      "Accept-Ranges": "bytes",
      "Content-Type": type,
      "Content-Disposition": downloadName
        ? `attachment; filename*=UTF-8''${encodeURIComponent(downloadName)}`
        : `inline; filename*=UTF-8''${encodeURIComponent(filePath.split(/[\\/]/).pop() ?? "file")}`,
      "Cache-Control": "private, max-age=0, no-store",
    };
    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (!match) {
        res.writeHead(416, { ...baseHeaders, "Content-Range": `bytes */${info.size}` });
        res.end();
        return;
      }
      const start = match[1] ? Number(match[1]) : 0;
      const end = match[2] ? Math.min(Number(match[2]), info.size - 1) : info.size - 1;
      if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= info.size) {
        res.writeHead(416, { ...baseHeaders, "Content-Range": `bytes */${info.size}` });
        res.end();
        return;
      }
      res.writeHead(206, {
        ...baseHeaders,
        "Content-Length": end - start + 1,
        "Content-Range": `bytes ${start}-${end}/${info.size}`,
      });
      if (headOnly) {
        res.end();
        return;
      }
      createReadStream(filePath, { start, end }).pipe(res);
      return;
    }
    res.writeHead(200, {
      ...baseHeaders,
      "Content-Length": info.size,
    });
    if (headOnly) {
      res.end();
      return;
    }
    createReadStream(filePath).pipe(res);
  } catch {
    sendJson(res, 404, { error: "File not found" });
  }
}

async function folderSize(pathname: string): Promise<number> {
  try {
    const info = await stat(pathname);
    if (info.isFile()) return info.size;
    if (!info.isDirectory()) return 0;
    const entries = await readdir(pathname, { withFileTypes: true });
    const sizes = await Promise.all(entries.map((entry) => folderSize(join(pathname, entry.name))));
    return sizes.reduce((sum, size) => sum + size, 0);
  } catch {
    return 0;
  }
}

/** Only meaningful for the desktop build — Render's container disk isn't
 *  something the user owns/can free up, so this is skipped entirely there. */
function getLocalDiskInfo(): { freeBytes: number; totalBytes: number } | null {
  if (IS_PRODUCTION) return null;
  try {
    const info = statfsSync(resolve("."));
    return { freeBytes: info.bavail * info.bsize, totalBytes: info.blocks * info.bsize };
  } catch {
    return null;
  }
}

function humanBytes(bytes: number) {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 10 || unit === 0 ? value.toFixed(0) : value.toFixed(2)} ${units[unit]}`;
}

/** Page files, packed once per version of the file. */
const packedFiles = new Map<string, { stamp: string; body: Buffer }>();
async function sendStatic(res: ServerResponse, pathname: string) {
  const relativePath = pathname === "/" ? "index.html" : pathname.slice(1);
  if (relativePath.includes("..")) {
    sendJson(res, 400, { error: "Bad path" });
    return;
  }

  try {
    const filePath = resolve(PUBLIC_DIR, relativePath);
    const info = await stat(filePath), stamp = `"${info.size.toString(36)}-${Math.floor(info.mtimeMs).toString(36)}"`;
    const type = contentType(filePath);
    // The browser asks each time, and gets the file again only when it has changed.
    const headers = { "Content-Type": type, ETag: `W/${stamp}`, "Cache-Control": "no-cache", Vary: "Accept-Encoding" };
    if (String(res.req?.headers["if-none-match"] ?? "").includes(stamp)) { res.writeHead(304, headers); res.end(); return; }
    if (wantsGzip(res) && /text|javascript|json|svg/.test(type)) {
      let packed = packedFiles.get(filePath);
      if (packed?.stamp !== stamp) packedFiles.set(filePath, packed = { stamp, body: gzipSync(await readFile(filePath)) });
      res.writeHead(200, { ...headers, "Content-Encoding": "gzip", "Content-Length": packed.body.length });
      res.end(packed.body);
      return;
    }
    const body = await readFile(filePath);
    res.writeHead(200, { ...headers, "Content-Length": body.length });
    res.end(body);
  } catch {
    sendJson(res, 404, { error: "Not found" });
  }
}

async function readJsonBody(req: IncomingMessage): Promise<CreateVideoBody> {
  const chunks: Buffer[] = [];
  let size = 0;

  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > MAX_BODY_BYTES) throw new Error("Request body is too large");
    chunks.push(buffer);
  }

  if (chunks.length === 0) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8")) as CreateVideoBody;
}

async function readRawBody(req: IncomingMessage, maxBytes: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > maxBytes) throw new Error("Request body is too large");
    chunks.push(buffer);
  }
  return Buffer.concat(chunks);
}

function sanitizeFileName(name: string): string {
  return name
    .replace(/[/\\?%*:|"<>]/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 120);
}

function assetType(mimeType: string, fileName: string) {
  const ext = extname(fileName).toLowerCase();
  if (mimeType.startsWith("video/") || [".mp4", ".mov", ".mkv", ".webm"].includes(ext)) return "video" as const;
  if (mimeType.startsWith("audio/") || [".mp3", ".wav", ".m4a", ".aac"].includes(ext)) return "audio" as const;
  if (mimeType.startsWith("image/") || [".png", ".jpg", ".jpeg", ".webp"].includes(ext)) return "image" as const;
  return "other" as const;
}

function parseMultipart(body: Buffer, contentType: string) {
  const boundaryMatch = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
  if (!boundaryMatch) throw new Error("Missing multipart boundary");
  const boundary = `--${boundaryMatch[1] ?? boundaryMatch[2]}`;
  const raw = body.toString("binary");
  const parts = raw.split(boundary).slice(1, -1);
  for (const part of parts) {
    const clean = part.replace(/^\r\n/, "").replace(/\r\n$/, "");
    const [headerText, ...bodyParts] = clean.split("\r\n\r\n");
    const content = bodyParts.join("\r\n\r\n");
    const disposition = headerText.match(/content-disposition:.*name="file".*filename="([^"]+)"/i);
    if (!disposition) continue;
    const mime = headerText.match(/content-type:\s*([^\r\n]+)/i)?.[1]?.trim() ?? "application/octet-stream";
    return {
      fileName: disposition[1],
      mimeType: mime,
      buffer: Buffer.from(content, "binary"),
    };
  }
  throw new Error("Missing file part");
}

async function handleUploadAsset(req: IncomingMessage, res: ServerResponse, projectId: string) {
  const user = requireUser(req, res);
  if (!user) return;
  const project = getUserProject(user.email, projectId);
  if (!project) {
    sendJson(res, 404, { error: "Project not found" });
    return;
  }
  const contentTypeHeader = req.headers["content-type"];
  const contentTypeValue = Array.isArray(contentTypeHeader) ? contentTypeHeader[0] : contentTypeHeader;
  if (!contentTypeValue?.startsWith("multipart/form-data")) {
    sendJson(res, 415, { error: "Expected multipart/form-data" });
    return;
  }
  const body = await readRawBody(req, MAX_UPLOAD_BYTES);
  const file = parseMultipart(body, contentTypeValue);
  const type = assetType(file.mimeType, file.fileName);
  const folder = type === "video" ? "source" : type === "audio" ? "audio" : type === "image" ? "image" : "other";
  const targetDir = resolve(STORAGE_DIR, projectId, folder);
  await mkdir(targetDir, { recursive: true });
  const safeName = `${Date.now()}-${sanitizeFileName(file.fileName)}`;
  const filePath = join(targetDir, safeName);
  await writeFile(filePath, file.buffer);
  const duration = type === "video" || type === "audio" ? await getDurationSec(filePath).catch(() => undefined) : undefined;
  const storedPath = isR2Configured()
    ? await uploadFileToR2(filePath, r2Key(user.email, projectId, folder, file.fileName), file.mimeType)
    : filePath;
  const asset = createAsset({
    projectId,
    type,
    fileName: file.fileName,
    mimeType: file.mimeType,
    filePath: storedPath,
    fileSize: file.buffer.length,
    duration,
    category: folder,
  });
  // HEVC/H.265 uploads (most iPhone footage) cannot play in Chromium-based
  // previews — build a lightweight H.264 proxy in the background so the
  // editor preview is smooth. Local storage only (the desktop exe); with
  // R2 configured the original lives in the cloud and this is skipped.
  if (type === "video" && !isR2Configured()) void maybeGenerateProxy(asset.id, filePath, projectId);
  sendJson(res, 201, { ok: true, asset });
}

function runCapture(cmd: string, args: string[]): Promise<string> {
  return new Promise((resolvePromise, reject) => {
    const proc = spawn(cmd, args, { windowsHide: true });
    let out = "";
    let err = "";
    proc.stdout.on("data", (chunk) => (out += chunk.toString()));
    proc.stderr.on("data", (chunk) => (err += chunk.toString()));
    proc.on("close", (code) => (code === 0 ? resolvePromise(out) : reject(new Error(`${cmd} failed (${code}): ${err}`))));
    proc.on("error", reject);
  });
}

async function maybeGenerateProxy(assetId: string, localFile: string, projectId: string): Promise<void> {
  try {
    const probe = await runCapture(FFPROBE_BIN, ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=codec_name", "-of", "json", localFile]);
    const codec = String((JSON.parse(probe)?.streams?.[0]?.codec_name as string) || "").toLowerCase();
    if (codec !== "hevc" && codec !== "h265") return;
    const dir = resolve(STORAGE_DIR, projectId, "proxies");
    await mkdir(dir, { recursive: true });
    const out = join(dir, `${assetId}.mp4`);
    await runProcess(FFMPEG_BIN, ["-y", "-i", localFile, "-vf", "scale='min(720,iw)':-2", "-c:v", "libx264", "-preset", "veryfast", "-crf", "28", "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", out]);
    setAssetProxyPath(assetId, out);
  } catch {
    // Proxy generation is best-effort — the original file still works for
    // rendering; only the in-browser preview stays black for HEVC.
  }
}

// Stickers, sounds, music and frames shipped with the app (public/assets), see
// public/assets/LICENSES.md for where they come from. The name is checked here
// and the file must exist, so a new file only needs adding to the folder and to
// the list in public/assets/timeline-more.js.
const LIBRARY_PATH = /^assets\/(stickers|sfx|music|frames)\/[a-z0-9_-]+\.(png|gif|mp3)$/;
/** This machine's copy of a library file. The stored path belongs to the
 *  machine that inserted it (web or PC, or an older install folder). */
function libraryFile(filePath: string): string {
  const path = /\/public\/(assets\/[^/]+\/[^/]+)$/.exec(filePath.replaceAll("\\", "/"))?.[1] ?? "";
  return LIBRARY_PATH.test(path) ? resolve(PUBLIC_DIR, path) : "";
}

// ---------------------------------------------------------------------------
// R2 storage management: usage measurement, classification-aware cleanup.
// See src/cloud/storage-classes.ts for the rulebook. Everything here is
// scoped to the signed-in owner's projects; the sweeper only ever
// auto-deletes the explicitly-safe cases decideSweepAction() approves.
// ---------------------------------------------------------------------------

const STORAGE_SCAN_TTL_MS = 5 * 60 * 1000;
let storageScanCache: { at: number; objects: R2ObjectInfo[] } | null = null;

async function scanR2ObjectsCached(force = false): Promise<R2ObjectInfo[]> {
  if (!isR2Configured()) return [];
  if (!force && storageScanCache && Date.now() - storageScanCache.at < STORAGE_SCAN_TTL_MS) {
    return storageScanCache.objects;
  }
  const objects = await listAllR2Objects();
  storageScanCache = { at: Date.now(), objects };
  return objects;
}

function invalidateStorageScan() {
  storageScanCache = null;
}

function ownerKeySegment(ownerEmail: string): string {
  return sanitizeFileName(ownerEmail.replace("@", "_at_"));
}

/** All r2:// paths the DB knows about for this owner, mapped to a label —
 *  anything in the bucket outside this set (under the owner's key prefix)
 *  is an orphan. */
function collectKnownR2Paths(ownerEmail: string): Map<string, { projectId: string; label: string }> {
  const known = new Map<string, { projectId: string; label: string }>();
  for (const project of listProjects(ownerEmail, true)) {
    if (project.thumbnail_path?.startsWith("r2://")) {
      known.set(project.thumbnail_path, { projectId: project.id, label: "thumbnail" });
    }
    for (const asset of listAssets(project.id)) {
      if (asset.file_path.startsWith("r2://")) known.set(asset.file_path, { projectId: project.id, label: `asset:${asset.id}` });
      if (asset.proxy_path?.startsWith("r2://")) known.set(asset.proxy_path, { projectId: project.id, label: `assetproxy:${asset.id}` });
    }
  }
  for (const job of listRenderJobsForOwner(ownerEmail, 500)) {
    for (const [path, label] of [[job.video_path, "video"], [job.audio_path, "audio"], [job.script_path, "script"]] as const) {
      if (path?.startsWith("r2://")) known.set(path, { projectId: job.project_id, label: `job:${job.id}:${label}` });
    }
  }
  return known;
}

/** Normalises assets + render-job finals + bucket orphans into the single
 *  item shape the sweeper rulebook decides on. */
function buildSweepItems(ownerEmail: string, objects: R2ObjectInfo[], binned: Map<string, string> = new Map()): SweepItem[] {
  const items: SweepItem[] = [];
  const projectUpdated = new Map<string, string>();
  for (const project of listProjects(ownerEmail, true)) projectUpdated.set(project.id, project.updated_at);

  for (const asset of listAssetsForOwner(ownerEmail)) {
    if (asset.file_path.startsWith("r2://")) {
      items.push({
        ref: `asset:${asset.id}`,
        uri: asset.file_path,
        projectId: asset.project_id,
        fileName: asset.file_name,
        sizeBytes: asset.file_size,
        storageClass: isStorageClass(asset.storage_class) ? asset.storage_class : null,
        expiresAt: asset.expires_at,
        trashedAt: asset.trashed_at,
        localSaved: asset.local_saved === 1,
        projectUpdatedAt: projectUpdated.get(asset.project_id) ?? null,
      });
    }
    if (asset.proxy_path?.startsWith("r2://")) {
      items.push({
        ref: `assetproxy:${asset.id}`,
        uri: asset.proxy_path,
        projectId: asset.project_id,
        fileName: `${asset.file_name} (proxy)`,
        sizeBytes: 0,
        storageClass: "proxy",
        expiresAt: computeExpiresAt("proxy", new Date(asset.created_at)),
        trashedAt: asset.trashed_at,
        localSaved: false,
        projectUpdatedAt: projectUpdated.get(asset.project_id) ?? null,
      });
    }
  }

  for (const job of listRenderJobsForOwner(ownerEmail, 500)) {
    if (!job.video_path?.startsWith("r2://")) continue;
    const isDraft = job.status === "failed" || job.status === "cancelled";
    items.push({
      ref: `job:${job.id}`,
      uri: job.video_path,
      projectId: job.project_id,
      fileName: "video.mp4",
      sizeBytes: 0,
      storageClass: isDraft ? "draft" : "final_output",
      expiresAt: isDraft ? computeExpiresAt("draft", new Date(job.finished_at ?? job.updated_at)) : null,
      trashedAt: job.trashed_at,
      localSaved: job.local_saved === 1,
      projectUpdatedAt: projectUpdated.get(job.project_id) ?? null,
    });
  }

  const known = collectKnownR2Paths(ownerEmail);
  const segment = ownerKeySegment(ownerEmail);
  for (const obj of objects) {
    const uri = r2Uri(obj.key);
    if (known.has(uri)) continue;
    const parsed = parseR2Key(obj.key);
    if (parsed.owner !== segment) continue; // not this owner's prefix — never touch
    if (obj.key.startsWith(`${segment}/chat/`)) continue; // file trong chat: chủ xem và xóa ngay ở đoạn chat
    items.push({
      ref: `orphan:${uri}`,
      uri,
      projectId: parsed.projectId,
      fileName: parsed.fileName ?? obj.key,
      sizeBytes: obj.size,
      storageClass: null,
      expiresAt: null,
      trashedAt: binned.get(uri) ?? null,
      localSaved: false,
      projectUpdatedAt: null,
    });
  }
  return items;
}

/** File đang nằm trong thùng rác: uri -> lúc bỏ vào. */
async function binnedUris(ownerEmail: string): Promise<Map<string, string>> {
  return new Map((await listFileTrash(ownerEmail)).filter((e) => !e.purgedAt).map((e) => [e.uri, e.at]));
}

const SUPABASE_FREE_QUOTA_BYTES = 500 * 1024 * 1024;
const SUPABASE_FREE_EGRESS_BYTES = 5 * 1024 ** 3;
/** Counting reads every message, so it is done at most once an hour. */
let chatSizeKept: { at: number; data: Record<string, unknown> } | null = null;
// Per-row overhead estimates beyond the measured text payloads (uuid PK/FK,
// short text columns, timestamps, Postgres tuple + index overhead).
// PostgREST exposes no real per-table size, so the stats card shows measured
// content bytes + these estimates — an approximation, not pg_database_size.
const SUPABASE_MESSAGE_ROW_OVERHEAD_BYTES = 200;
const SUPABASE_THREAD_ROW_OVERHEAD_BYTES = 220;

async function handleSupabaseStorageUsage(req: IncomingMessage, res: ServerResponse) {
  const user = requireUser(req, res);
  if (!user) return;
  if (!isSupabaseConfigured()) {
    sendJson(res, 200, { configured: false, bytes: 0, quotaBytes: SUPABASE_FREE_QUOTA_BYTES, threadCount: 0, messageCount: 0 });
    return;
  }
  const traffic = await gate.monthBytes().catch(() => null);
  if (chatSizeKept && Date.now() - chatSizeKept.at < 60 * 60_000) { sendJson(res, 200, { ...chatSizeKept.data, traffic, trafficLimitBytes: SUPABASE_FREE_EGRESS_BYTES }); return; }
  try {
    const threadRows = (await supabaseFetch("chat_threads?select=id,title")) as Array<{ title?: unknown }> | null;
    const threads = Array.isArray(threadRows) ? threadRows : [];
    let bytes = 0;
    for (const t of threads) {
      bytes += SUPABASE_THREAD_ROW_OVERHEAD_BYTES + Buffer.byteLength(typeof t.title === "string" ? t.title : "", "utf8");
    }
    let messageCount = 0;
    const PAGE = 1000;
    for (let offset = 0; offset < 100_000; offset += PAGE) {
      const rows = (await supabaseFetch(`chat_messages?select=content&order=created_at.asc&limit=${PAGE}&offset=${offset}`)) as Array<{ content?: unknown }> | null;
      const page = Array.isArray(rows) ? rows : [];
      for (const m of page) {
        bytes += SUPABASE_MESSAGE_ROW_OVERHEAD_BYTES + Buffer.byteLength(typeof m.content === "string" ? m.content : "", "utf8");
      }
      messageCount += page.length;
      if (page.length < PAGE) break;
    }
    chatSizeKept = { at: Date.now(), data: { configured: true, bytes, quotaBytes: SUPABASE_FREE_QUOTA_BYTES, threadCount: threads.length, messageCount } };
    sendJson(res, 200, { ...chatSizeKept.data, traffic, trafficLimitBytes: SUPABASE_FREE_EGRESS_BYTES });
  } catch (error) {
    // A Supabase hiccup must never break the stats page — report as
    // "not connected" and let the card render its placeholder.
    console.warn("Supabase storage usage failed:", error instanceof Error ? error.message : error);
    sendJson(res, 200, { configured: false, bytes: 0, quotaBytes: SUPABASE_FREE_QUOTA_BYTES, threadCount: 0, messageCount: 0 });
  }
}


type ProviderUsage = Record<string, unknown>;
let providerUsageCache: { at: number; render: ProviderUsage; vercel: ProviderUsage } | null = null;
const PROVIDER_USAGE_TTL_MS = 5 * 60 * 1000;

async function providerFetch(url: string, token: string): Promise<any> {
  const resp = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" }, signal: AbortSignal.timeout(8000) });
  const text = await resp.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* keep null */ }
  if (!resp.ok) throw new Error(`HTTP ${resp.status}${data?.message ? ": " + data.message : data?.error?.message ? ": " + data.error.message : ""}`);
  return data;
}

async function fetchRenderUsage(reset: string): Promise<ProviderUsage> {
  const key = process.env.RENDER_API_KEY?.trim();
  if (!key) return { plan: "Free", source: "manual", configured: false, serviceName: null, serviceCount: 0, deploysToday: 0, deploysThisMonth: 0, latestDeployAt: null, latestDeployStatus: null, error: "Chưa có RENDER_API_KEY trên server — thêm trong Render Environment.", note: "512MB RAM, ngủ khi không dùng, 750 giờ instance/tháng.", resetAt: reset };
  try {
    const servicesRaw = await providerFetch("https://api.render.com/v1/services?limit=100", key);
    const services = (Array.isArray(servicesRaw) ? servicesRaw : []).map((x: any) => x?.service ?? x).filter(Boolean);
    const svc = services.find((x: any) => /aivideostudio/i.test(String(x.name || ""))) || services[0];
    if (!svc) throw new Error("API Render không trả service nào (kiểm tra quyền Services của key).");
    let deploys: any[] = []; let deployError: string | null = null;
    try {
      const d = await providerFetch(`https://api.render.com/v1/services/${encodeURIComponent(svc.id)}/deploys?limit=100`, key);
      deploys = (Array.isArray(d) ? d : []).map((x: any) => x?.deploy ?? x).filter(Boolean);
    } catch (e) { deployError = e instanceof Error ? e.message : String(e); }
    const now = new Date(); const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const times = deploys.map((d: any) => new Date(d.createdAt || d.created_at || 0).getTime()).filter((t: number) => t > 0);
    const latest = deploys[0] || null;
    return {
      plan: svc.serviceDetails?.plan || svc.plan || "Free", source: "render-api", configured: true,
      serviceName: svc.name, serviceType: svc.type, suspended: svc.suspended || null,
      serviceCount: services.length,
      deploysThisMonth: times.filter((t: number) => t >= monthStart).length,
      deploysToday: times.filter((t: number) => t >= todayStart).length,
      latestDeployStatus: latest?.status || null, latestDeployAt: latest?.createdAt || latest?.created_at || null,
      deployError, resetAt: reset,
      note: "Đo thật qua Render API (service + deploy). Render không công bố giờ instance đã dùng qua API này — số 750 giờ/tháng xem tại Render Dashboard.",
    };
  } catch (e) {
    console.error("[storage] Render API failed:", e instanceof Error ? e.message : e);
    return { plan: "Free", source: "render-api-error", configured: false, serviceName: null, serviceCount: 0, deploysToday: 0, deploysThisMonth: 0, latestDeployAt: null, latestDeployStatus: null, error: `Lỗi Render API: ${e instanceof Error ? e.message : String(e)}`, note: "512MB RAM, ngủ khi không dùng, 750 giờ instance/tháng.", resetAt: reset };
  }
}

async function fetchVercelUsage(): Promise<ProviderUsage> {
  const token = process.env.VERCEL_TOKEN?.trim();
  if (!token) return { plan: "Hobby (Free)", source: "manual", configured: false, projectCount: 0, projects: [], deploymentsToday: 0, deploymentsThisMonth: 0, deploymentsSampled: 0, dailyLimit: 100, latestDeployAt: null, latestDeployState: null, error: "Chưa có VERCEL_TOKEN trên server — thêm trong Render Environment.", note: "Giới hạn 100 deployment/ngày.", resetAt: null };
  try {
    const projRaw = await providerFetch("https://api.vercel.com/v9/projects?limit=100", token);
    const projects = Array.isArray(projRaw?.projects) ? projRaw.projects : [];
    const depRaw = await providerFetch("https://api.vercel.com/v6/deployments?limit=100", token);
    const deployments = Array.isArray(depRaw?.deployments) ? depRaw.deployments : [];
    const now = new Date(); const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const times = deployments.map((d: any) => Number(d.createdAt || d.created || 0)).filter((t: number) => t > 0);
    const latest = deployments[0] || null;
    return {
      plan: "Hobby (Free)", source: "vercel-api", configured: true,
      projectCount: projects.length,
      projects: projects.map((x: any) => x.name).filter(Boolean).slice(0, 10),
      deploymentsToday: times.filter((t: number) => t >= todayStart).length,
      deploymentsThisMonth: times.filter((t: number) => t >= monthStart).length,
      deploymentsSampled: deployments.length,
      dailyLimit: 100,
      latestDeployState: latest?.state || latest?.readyState || null,
      latestDeployAt: latest ? new Date(Number(latest.createdAt || latest.created)).toISOString() : null,
      latestProject: latest?.name || null, resetAt: null,
      note: "Đo thật qua Vercel API (dự án + deployment trong 100 lần gần nhất). Băng thông/usage chi tiết Vercel không mở qua token này — xem tại Vercel Dashboard.",
    };
  } catch (e) {
    console.error("[storage] Vercel API failed:", e instanceof Error ? e.message : e);
    return { plan: "Hobby (Free)", source: "vercel-api-error", configured: false, projectCount: 0, projects: [], deploymentsToday: 0, deploymentsThisMonth: 0, deploymentsSampled: 0, dailyLimit: 100, latestDeployAt: null, latestDeployState: null, error: `Lỗi Vercel API: ${e instanceof Error ? e.message : String(e)}`, note: "Giới hạn 100 deployment/ngày.", resetAt: null };
  }
}

async function providerUsage(reset: string) {
  if (!providerUsageCache || Date.now() - providerUsageCache.at > PROVIDER_USAGE_TTL_MS) {
    const [render, vercel] = await Promise.all([fetchRenderUsage(reset), fetchVercelUsage()]);
    providerUsageCache = { at: Date.now(), render, vercel };
  }
  return providerUsageCache;
}

/** Production side: exe asks server (which holds RENDER_API_KEY /
 *  VERCEL_TOKEN) for provider usage; keys never leave the server. */
async function handleDesktopStorageServers(req: IncomingMessage, res: ServerResponse) {
  const auth = String(req.headers.authorization ?? "");
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  const email = await resolveDeviceTokenEmail(token);
  if (!email) { sendJson(res, 401, { error: "Invalid or unknown device token" }); return; }
  const now = new Date();
  const reset = new Date(now.getFullYear(), now.getMonth() + 1, 1).toISOString();
  const usage = await providerUsage(reset);
  sendJson(res, 200, { render: usage.render, vercel: usage.vercel, providerMeasuredAt: new Date(usage.at).toISOString() });
}

async function handleServersUsage(req: IncomingMessage, res: ServerResponse) {
  const user = requireUser(req, res);
  if (!user) return;
  const now = new Date();
  const reset = new Date(now.getFullYear(), now.getMonth() + 1, 1).toISOString();
  let usage = await providerUsage(reset);
  // Exe/local backend has no provider keys by design — fetch measured
  // usage from production with the device token (same pattern as
  // desktop tiktok-refresh). Neon log stays local.
  if (!IS_PRODUCTION && (!process.env.RENDER_API_KEY?.trim() || !process.env.VERCEL_TOKEN?.trim())) {
    const token = process.env.DEVICE_SYNC_TOKEN ?? "";
    if (token) {
      try {
        const resp = await fetch(`${PRODUCTION_BACKEND_URL}/api/desktop/storage-servers`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30000) });
        const data = (await resp.json().catch(() => ({}))) as Record<string, any>;
        if (!resp.ok) throw new Error(String(data.error ?? `HTTP ${resp.status}`));
        usage = { at: Date.parse(data.providerMeasuredAt) || Date.now(), render: data.render, vercel: data.vercel };
      } catch (e) {
        console.error("[storage] production provider usage fetch failed:", e instanceof Error ? e.message : e);
        const msg = `Exe chưa lấy được số đo từ server web: ${e instanceof Error ? e.message : String(e)}`;
        usage = { ...usage, render: { ...usage.render, error: msg }, vercel: { ...usage.vercel, error: msg } };
      }
    }
  }
  sendJson(res, 200, {
    renderTraffic: { limitBytes: RENDER_FREE_BYTES, stopped: webStopped, month: await readServerTraffic() },
    neon: { plan: "Free", source: "measured-sync-log", transferLimitBytes: neonTransferLimitBytes(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date())), computeLimitCuHours: 100, storageLimitBytes: 512 * 1024 ** 2, resetAt: reset, sync: syncTransferSummary(), log: listSyncTransferLog(100), note: "Dung lượng truyền đo từ log đồng bộ của chính app (ước lượng theo dữ liệu kéo về); số chính thức xem tại Neon Console." },
    render: usage.render,
    vercel: usage.vercel,
    providerMeasuredAt: new Date(usage.at).toISOString(),
  });
}

/** Sync-log tab (2026-12-09 chốt): account-wide summary today + last
 *  30 days per machine, filtered/paginated detail. */
async function handleSyncLog(req: IncomingMessage, res: ServerResponse) {
  const user = requireUser(req, res);
  if (!user) return;
  const q = new URL(req.url ?? "", "http://localhost").searchParams;
  const report = await getSyncLogReport({
    device: q.get("device") ?? undefined,
    from: q.get("from") ?? undefined,
    to: q.get("to") ?? undefined,
    table: q.get("table") ?? undefined,
    minBytes: q.get("minBytes") != null && q.get("minBytes") !== "" && Number.isFinite(Number(q.get("minBytes"))) ? Number(q.get("minBytes")) : undefined,
    onlyErrors: q.get("onlyErrors") === "1",
    page: Number(q.get("page") || 1),
    pageSize: Number(q.get("pageSize") || 50),
    dashFrom: q.get("dashFrom") ?? undefined,
  });
  sendJson(res, 200, { ok: true, ...report });
}

/** Neon API key for the official usage number — stored only on this
 *  machine (local_secrets, never mirrored); the response never echoes it. */
async function handleNeonApi(req: IncomingMessage, res: ServerResponse) {
  const user = requireUser(req, res);
  if (!user) return;
  if (req.method === "GET") {
    if (new URL(req.url ?? "", "http://localhost").searchParams.get("refresh") === "1") await fetchNeonUsage(true);
    sendJson(res, 200, { ok: true, ...getNeonApiStatus() });
    return;
  }
  try {
    const body = (await readJsonBody(req)) as unknown as { apiKey?: string; projectId?: string };
    await saveNeonApiConfig(String(body.apiKey ?? ""), String(body.projectId ?? ""));
    const st = getNeonApiStatus();
    sendJson(res, 200, { ok: !st.lastError, ...st });
  } catch (e) {
    sendJson(res, 400, { ok: false, error: e instanceof Error ? e.message : String(e) });
  }
}

async function handleStorageUsage(req: IncomingMessage, res: ServerResponse) {
  const user = requireUser(req, res);
  if (!user) return;
  const force = new URL(req.url ?? "", "http://localhost").searchParams.get("force") === "1";
  if (!isR2Configured()) {
    sendJson(res, 200, { configured: false, totalBytes: 0, objectCount: 0, freeTierBytes: R2_FREE_TIER_BYTES, percentUsed: 0, byProject: [], byCategory: [], byClass: [], orphans: [], missing: [], unsavedFinals: [], pendingConfirm: [], autoDeletable: [] });
    return;
  }
  const objects = await scanR2ObjectsCached(force);
  const totalBytes = objects.reduce((sum, o) => sum + o.size, 0);

  const projectTitles = new Map(listProjects(user.email, true).map((p) => [p.id, p.title]));
  const byProjectMap = new Map<string, { projectId: string; title: string | null; bytes: number; objects: number }>();
  const byCategoryMap = new Map<string, { category: string; bytes: number; objects: number }>();
  for (const obj of objects) {
    const parsed = parseR2Key(obj.key);
    const pid = parsed.projectId ?? "(không rõ)";
    const entry = byProjectMap.get(pid) ?? { projectId: pid, title: projectTitles.get(pid) ?? null, bytes: 0, objects: 0 };
    entry.bytes += obj.size;
    entry.objects += 1;
    byProjectMap.set(pid, entry);
    const cat = parsed.category ?? "(không rõ)";
    const catEntry = byCategoryMap.get(cat) ?? { category: cat, bytes: 0, objects: 0 };
    catEntry.bytes += obj.size;
    catEntry.objects += 1;
    byCategoryMap.set(cat, catEntry);
  }

  const items = buildSweepItems(user.email, objects, await binnedUris(user.email));
  const now = new Date();
  const byClassMap = new Map<string, { storageClass: string; bytes: number; objects: number }>();
  const pendingConfirm: Array<SweepItem & { reason: string }> = [];
  const autoDeletable: Array<SweepItem & { reason: string }> = [];
  for (const item of items) {
    const cls = item.storageClass ?? "unclassified";
    const entry = byClassMap.get(cls) ?? { storageClass: cls, bytes: 0, objects: 0 };
    entry.bytes += item.sizeBytes;
    entry.objects += 1;
    byClassMap.set(cls, entry);
    const decision = decideSweepAction(item, now);
    if (decision.action === "needs_confirm") pendingConfirm.push({ ...item, reason: decision.reason });
    if (decision.action === "delete_now") autoDeletable.push({ ...item, reason: decision.reason });
  }

  const known = collectKnownR2Paths(user.email);
  const presentUris = new Set(objects.map((o) => r2Uri(o.key)));
  const orphans = items
    .filter((i) => i.ref.startsWith("orphan:") && !i.trashedAt)
    .map((i) => ({ uri: i.uri, sizeBytes: i.sizeBytes, lastModified: objects.find((o) => r2Uri(o.key) === i.uri)?.lastModified ?? null }));
  const missing = [...known.keys()]
    .filter((uri) => !presentUris.has(uri))
    .map((uri) => ({ uri, ...known.get(uri)! }));

  const unsavedFinals = listRenderJobsForOwner(user.email, 500)
    .filter((job) => job.status === "completed" && job.video_path && job.local_saved !== 1)
    .map((job) => ({
      jobId: job.id,
      projectId: job.project_id,
      projectTitle: projectTitles.get(job.project_id) ?? null,
      videoPath: job.video_path,
      driveLink: job.drive_link,
      finishedAt: job.finished_at,
      createdAt: job.created_at,
    }));

  sendJson(res, 200, {
    configured: true,
    scannedAt: new Date(storageScanCache?.at ?? Date.now()).toISOString(),
    totalBytes,
    objectCount: objects.length,
    freeTierBytes: R2_FREE_TIER_BYTES,
    percentUsed: Math.round((totalBytes / R2_FREE_TIER_BYTES) * 1000) / 10,
    byProject: [...byProjectMap.values()].sort((a, b) => b.bytes - a.bytes),
    byCategory: [...byCategoryMap.values()].sort((a, b) => b.bytes - a.bytes),
    byClass: [...byClassMap.values()].sort((a, b) => b.bytes - a.bytes),
    orphans,
    missing,
    unsavedFinals,
    pendingConfirm,
    autoDeletable,
  });
}

/** Permanently removes one sweep item's R2 object and clears its DB
 *  reference. Returns a log line; throws are captured by the caller. */
async function deleteSweepItem(item: Pick<SweepItem, "ref" | "uri" | "fileName">): Promise<string> {
  if (item.uri) await deleteR2Object(item.uri);
  const kind = item.ref.slice(0, item.ref.indexOf(":"));
  const id = item.ref.slice(item.ref.indexOf(":") + 1);
  if (kind === "asset") {
    deleteAsset(id);
    return `deleted asset ${id} (${item.fileName})`;
  }
  if (kind === "assetproxy") {
    setAssetProxyPath(id, "");
    return `deleted proxy of asset ${id}`;
  }
  if (kind === "job") {
    updateRenderJob(id, { video_path: null, trashed_at: null });
    return `deleted final video of job ${id}`;
  }
  return `deleted orphan object ${item.uri}`;
}

async function handleStorageSweep(req: IncomingMessage, res: ServerResponse) {
  const user = requireUser(req, res);
  if (!user) return;
  const body = (await readJsonBody(req).catch(() => ({}))) as {
    dryRun?: unknown;
    trashRefs?: unknown;
    deleteRefs?: unknown;
  };
  const dryRun = body.dryRun !== false; // default: dry-run, always
  const trashRefs = Array.isArray(body.trashRefs) ? body.trashRefs.filter((r): r is string => typeof r === "string") : [];
  const deleteRefs = new Set(Array.isArray(body.deleteRefs) ? body.deleteRefs.filter((r): r is string => typeof r === "string") : []);

  const objects = await scanR2ObjectsCached();
  const now = new Date();
  const report: { deleted: string[]; trashed: string[]; skipped: string[]; errors: string[] } = { deleted: [], trashed: [], skipped: [], errors: [] };

  // Explicit user-confirmed actions first (these run even in dry-run mode:
  // the refs themselves ARE the confirmation).
  const initialByRef = new Map(buildSweepItems(user.email, objects, await binnedUris(user.email)).map((i) => [i.ref, i]));
  for (const ref of trashRefs) {
    const item = initialByRef.get(ref);
    if (!item) { report.skipped.push(`${ref}: not found`); continue; }
    if (deleteRefs.has(ref)) continue; // handled as immediate delete below
    const stamp = now.toISOString();
    if (!item.uri || !/^(asset|job|orphan):/.test(ref) || item.trashedAt) { report.skipped.push(`${ref}: cannot be trashed`); continue; }
    try { await saveFileTrash(newFileTrash(user.email, { ...item, uri: item.uri, sizeBytes: item.sizeBytes || (objects.find((o) => r2Uri(o.key) === item.uri)?.size ?? 0) }, stamp)); }
    catch (error) { report.errors.push(error instanceof Error ? error.message : String(error)); continue; }
    if (ref.startsWith("asset:")) updateAssetStorage(ref.slice(6), { trashed_at: stamp });
    else if (ref.startsWith("job:")) updateRenderJob(ref.slice(4), { trashed_at: stamp });
    console.log(`[storage-sweep] trashed ${ref} (${item.fileName}) at ${stamp} — grace 7 days`);
    report.trashed.push(ref);
  }

  // Rebuild AFTER the trash mutations so the returned plan reflects the
  // state the user just created, not the pre-trash snapshot.
  const bin = (await listFileTrash(user.email)).filter((e) => !e.purgedAt);
  const items = buildSweepItems(user.email, objects, new Map(bin.map((e) => [e.uri, e.at])));
  const plan = items.map((item) => ({ item, decision: decideSweepAction(item, now) }));
  if (!dryRun || deleteRefs.size > 0) {
    for (const { item, decision } of plan) {
      const immediate = deleteRefs.has(item.ref);
      if (!immediate && decision.action !== "delete_now") continue;
      if (!immediate && dryRun) continue;
      try {
        const line = await deleteSweepItem(item);
        const inBin = bin.find((e) => e.uri === item.uri);
        if (inBin) await saveFileTrash({ ...inBin, purgedAt: new Date().toISOString() }).catch(() => {});
        console.log(`[storage-sweep] ${line} — ${immediate ? "user-confirmed immediate delete" : decision.reason}`);
        report.deleted.push(`${item.ref}: ${decision.reason}${immediate ? " (immediate)" : ""}`);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.warn(`[storage-sweep] failed to delete ${item.ref}: ${message}`);
        report.errors.push(`${item.ref}: ${message}`);
      }
    }
    if (report.deleted.length > 0) invalidateStorageScan();
  }

  sendJson(res, 200, {
    ok: true,
    dryRun,
    plan: plan.map(({ item, decision }) => ({
      ref: item.ref,
      fileName: item.fileName,
      projectId: item.projectId,
      storageClass: item.storageClass,
      sizeBytes: item.sizeBytes,
      action: decision.action,
      reason: decision.reason,
    })),
    ...report,
  });
}

async function handleStorageMarkSaved(req: IncomingMessage, res: ServerResponse) {
  const user = requireUser(req, res);
  if (!user) return;
  const body = (await readJsonBody(req).catch(() => ({}))) as { kind?: unknown; id?: unknown };
  const kind = body.kind === "asset" ? "asset" : body.kind === "job" ? "job" : null;
  const idValue = typeof body.id === "string" ? body.id : "";
  if (!kind || !idValue) {
    sendJson(res, 400, { error: "kind ('job' | 'asset') and id are required" });
    return;
  }
  if (kind === "job") {
    const job = getRenderJob(idValue);
    if (!job || !getUserProject(user.email, job.project_id)) {
      sendJson(res, 404, { error: "Render job not found" });
      return;
    }
    updateRenderJob(job.id, { local_saved: 1 });
    sendJson(res, 200, { ok: true, job: getRenderJob(job.id) });
    return;
  }
  const asset = getAsset(idValue);
  if (!asset || !getUserProject(user.email, asset.project_id)) {
    sendJson(res, 404, { error: "Asset not found" });
    return;
  }
  const updated = updateAssetStorage(asset.id, { local_saved: 1 });
  sendJson(res, 200, { ok: true, asset: updated });
}

// ---------------------------------------------------------------------------
// Chat AI bridge — Supabase-backed chat, mediated by this backend.
// Tables (in the "videostudioai-bridge" Supabase project):
//   chat_threads(id, title, source, created_at, updated_at)
//   chat_messages(id, thread_id FK, role user|assistant|system|status,
//                 content, status, created_at)
// RLS is enabled with no public policies, so only the service_role key used
// here can read/write. Upstream error bodies are logged server-side only and
// never forwarded to the client (they could echo request details).
// ---------------------------------------------------------------------------

// Chat-open presence: timestamp (ms) of the last heartbeat from an open
// Chat AI page. In-memory only — presence is meaningless across restarts,
// and a stale value simply reads as "chat closed" again. Read by the
// public /api/bridge/signal endpoint so Muse's watcher can react within
// seconds while the chat is open instead of waiting for its 20s scan.
let lastChatHeartbeatAt = 0;

// Default title every new thread starts with. Shared by thread creation and
// the first-message auto-title in handleChatPostMessage, so the two never
// drift apart.
const CHAT_DEFAULT_THREAD_TITLE = "Đoạn chat mới";

function isSupabaseConfigured() {
  return Boolean(SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY);
}

let supabaseBytes = 0; // received since this server started
async function supabaseFetch(path: string, opts: { method?: string; body?: unknown; prefer?: string } = {}): Promise<unknown> {
  const resp = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    method: opts.method ?? "GET",
    headers: {
      apikey: SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      "Content-Type": "application/json",
      ...(opts.prefer ? { Prefer: opts.prefer } : {}),
    },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    signal: AbortSignal.timeout(15000),
  });
  const text = await resp.text();
  supabaseBytes += Buffer.byteLength(text) + 500;
  if (!resp.ok) {
    console.error(`[chat] Supabase ${opts.method ?? "GET"} ${path.split("?")[0]} -> ${resp.status}: ${text.slice(0, 500)}`);
    throw new Error(`Supabase request failed (${resp.status})`);
  }
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

function chatUpstreamError(res: ServerResponse) {
  sendJson(res, 502, { error: "Không kết nối được kho chat (Supabase). Vui lòng thử lại sau." });
}

async function handleChatStatus(req: IncomingMessage, res: ServerResponse) {
  const user = requireUser(req, res);
  if (!user) return;
  if (!isSupabaseConfigured()) {
    sendJson(res, 200, { connected: false });
    return;
  }
  try {
    // Real reachability check: env alone doesn't prove the tables exist.
    await supabaseFetch("chat_threads?select=id&limit=1");
    sendJson(res, 200, { connected: true });
  } catch {
    sendJson(res, 200, { connected: false });
  }
}

// Presence heartbeat from the Chat AI page (session-guarded). The page
// sends one every few seconds while open; the public signal endpoint
// reports chatOpen=true while the last heartbeat is fresh (< 20s).
async function handleChatHeartbeat(req: IncomingMessage, res: ServerResponse) {
  const user = requireUser(req, res);
  if (!user) return;
  lastChatHeartbeatAt = Date.now();
  sendJson(res, 200, { ok: true });
}

async function handleChatListThreads(req: IncomingMessage, res: ServerResponse) {
  const user = requireUser(req, res);
  if (!user) return;
  if (!isSupabaseConfigured()) {
    sendJson(res, 200, { connected: false, threads: [] });
    return;
  }
  try {
    const rows = await supabaseFetch("chat_threads?select=id,title,source,created_at,updated_at&order=updated_at.desc");
    sendJson(res, 200, { connected: true, threads: (Array.isArray(rows) ? rows as ThreadRow[] : []).map(threadView) });
  } catch {
    chatUpstreamError(res);
  }
}

async function handleChatCreateThread(req: IncomingMessage, res: ServerResponse) {
  const user = requireUser(req, res);
  if (!user) return;
  if (!isSupabaseConfigured()) {
    sendJson(res, 503, { connected: false, error: "Cầu nối chat chưa được cấu hình trên máy chủ." });
    return;
  }
  const body = (await readJsonBody(req).catch(() => ({}))) as { title?: unknown; source?: unknown; projectId?: unknown };
  const source = typeof body.source === "string" && body.source.trim() ? body.source.trim().split("#")[0].slice(0, 40) : "claude_code";
  const title = typeof body.title === "string" && body.title.trim() ? body.title.trim().slice(0, 200) : CHAT_DEFAULT_THREAD_TITLE;
  const unusable = assertAgentUsable(user.email, isOtherAgent(source) ? source : "Muse") ?? (isOtherAgent(source) ? newOrdersBlocked() : null);
  if (unusable) { sendJson(res, 409, { error: unusable }); return; }
  const project = typeof body.projectId === "string" ? getUserProject(user.email, body.projectId) : undefined;
  if (body.projectId && !project) { sendJson(res, 404, { error: "Không tìm thấy dự án." }); return; }
  try {
    if (project) { sendJson(res, 200, { thread: threadView(await projectThread(project, threadAgent(source))) }); return; }
    const rows = await supabaseFetch("chat_threads", { method: "POST", body: { title, source }, prefer: "return=representation" });
    const thread = Array.isArray(rows) ? rows[0] : rows;
    if (!thread) throw new Error("Empty create-thread response");
    sendJson(res, 201, { thread });
  } catch {
    chatUpstreamError(res);
  }
}

type ChatRow = { id?: unknown; status?: unknown; created_at?: unknown };
const CHAT_COLUMNS = "chat_messages?select=id,thread_id,role,content,status,created_at";
const chatKept = new Map<string, { rows: ChatRow[]; fullAt: number }>();
/** A conversation, reading from Supabase only what is new since the last time.
 *  The last 15 rows are compared every time: a "waiting" row turns into "read". */
async function threadMessages(threadId: string): Promise<ChatRow[]> {
  const path = `thread_id=eq.${encodeURIComponent(threadId)}`, kept = chatKept.get(threadId);
  const asRows = (rows: unknown) => (Array.isArray(rows) ? rows : []) as ChatRow[];
  if (kept && kept.rows.length && Date.now() - kept.fullAt < 30 * 60_000) {
    const tail = asRows(await supabaseFetch(`chat_messages?select=id,status&${path}&order=created_at.desc&limit=15`)).reverse();
    const mark = (rows: ChatRow[]) => rows.map((m) => `${m.id}.${m.status ?? ""}`).join("|");
    if (mark(tail) === mark(kept.rows.slice(-15))) return kept.rows;
    const from = kept.rows.at(-15) ?? kept.rows[0], start = kept.rows.indexOf(from);
    if (start > 0 && tail.some((m) => kept.rows.slice(start).some((k) => k.id === m.id))) {
      kept.rows = [...kept.rows.slice(0, start), ...asRows(await supabaseFetch(`${CHAT_COLUMNS}&${path}&created_at=gte.${encodeURIComponent(String(from.created_at))}&order=created_at.asc`))];
      return kept.rows;
    }
  }
  const rows = asRows(await supabaseFetch(`${CHAT_COLUMNS}&${path}&order=created_at.asc`));
  chatKept.delete(threadId);
  chatKept.set(threadId, { rows, fullAt: Date.now() });
  if (chatKept.size > 12) chatKept.delete(chatKept.keys().next().value!);
  return rows;
}

async function handleChatListMessages(req: IncomingMessage, res: ServerResponse) {
  const user = requireUser(req, res);
  if (!user) return;
  if (!isSupabaseConfigured()) {
    sendJson(res, 200, { connected: false, messages: [] });
    return;
  }
  const threadId = new URL(req.url ?? "", "http://localhost").searchParams.get("threadId") ?? "";
  if (!threadId) {
    sendJson(res, 400, { error: "threadId is required" });
    return;
  }
  try {
    // The open chat asks every 3 s: nothing new, nothing read or sent again.
    const messages = await threadMessages(threadId), last = messages[messages.length - 1];
    const mark = `${messages.length}.${last?.id ?? ""}.${last?.status ?? ""}`, seen = await agentsSeen(user.email);
    const same = new URL(req.url ?? "", "http://localhost").searchParams.get("known") === mark;
    sendJson(res, 200, same ? { connected: true, unchanged: true, seen } : { connected: true, messages, seen });
  } catch {
    chatUpstreamError(res);
  }
}

async function handleChatPostMessage(req: IncomingMessage, res: ServerResponse) {
  const user = requireUser(req, res);
  if (!user) return;
  if (!isSupabaseConfigured()) {
    sendJson(res, 503, { connected: false, error: "Cầu nối chat chưa được cấu hình trên máy chủ." });
    return;
  }
  const body = (await readJsonBody(req).catch(() => ({}))) as { threadId?: unknown; content?: unknown; files?: unknown };
  const threadId = typeof body.threadId === "string" ? body.threadId : "";
  let content = typeof body.content === "string" ? body.content.trim().slice(0, 8000) : "";
  const wanted = Array.isArray(body.files) ? (body.files as Array<{ path?: unknown; name?: unknown }>).slice(0, CHAT_MAX_FILES) : [];
  if (!threadId || (!content && !wanted.length)) {
    sendJson(res, 400, { error: "threadId and non-empty content are required" });
    return;
  }
  if (wanted.length) {
    // Chỉ nhận file vừa tải lên đúng đoạn chat này.
    const stored = new Set((await listChatFiles(user.email, threadId, sanitizeFileName).catch(() => [])).map((f) => f.path));
    const files = wanted.filter((f) => stored.has(String(f.path)));
    if (files.length !== wanted.length) { sendJson(res, 409, { error: "Có file chưa tải lên xong. Thử gửi lại." }); return; }
    content = [content, ...files.map((f) => fileLine({ path: String(f.path), name: String(f.name || "file").slice(0, 180) }))].filter(Boolean).join("\n");
  }
  try {
    const source = await chatThreadSource(threadId);
    const unusable = assertAgentUsable(user.email, threadAgent(source));
    if (unusable) { sendJson(res, 409, { error: unusable }); return; }
    const userRows = await supabaseFetch("chat_messages", {
      method: "POST",
      body: { thread_id: threadId, role: "user", content },
      prefer: "return=representation",
    });
    // Auto-ack: a status row Muse's listener will later supersede with a
    // real reply. This is what makes the app feel alive within ~2s instead
    // of leaving the user staring at an unanswered message.
    const statusRows = await supabaseFetch("chat_messages", {
      method: "POST",
      body: { thread_id: threadId, role: "status", status: "received", content: "Chưa đọc" },
      prefer: "return=representation",
    });
    await supabaseFetch(`chat_threads?id=eq.${encodeURIComponent(threadId)}`, {
      method: "PATCH",
      body: { updated_at: new Date().toISOString() },
    });
    // Best-effort auto-title: a thread still carrying the default title
    // takes its first user message as the title, so the thread picker
    // stays readable. Cosmetic only — a failure here must never fail
    // the send itself.
    try {
      const threadRows = await supabaseFetch(
        `chat_threads?select=id,title&id=eq.${encodeURIComponent(threadId)}`,
      );
      const threadRow = Array.isArray(threadRows) ? threadRows[0] : threadRows;
      if (threadRow && threadRow.title === CHAT_DEFAULT_THREAD_TITLE) {
        const words = content.replace(/^📎 .+$/gm, "").trim();
        const oneLine = (words || content.replace(/: \/api\/files\?path=\S+/g, "")).replace(/\s*\n\s*/g, " ").trim();
        const autoTitle = oneLine.length > 40 ? `${oneLine.slice(0, 40).trimEnd()}…` : oneLine;
        if (autoTitle) {
          await supabaseFetch(`chat_threads?id=eq.${encodeURIComponent(threadId)}`, {
            method: "PATCH",
            body: { title: autoTitle },
          });
        }
      }
    } catch { /* auto-title is cosmetic — ignore failures */ }
    const userMessage = Array.isArray(userRows) ? userRows[0] : userRows;
    const statusMessage = Array.isArray(statusRows) ? statusRows[0] : statusRows;
    if (!userMessage) throw new Error("Empty post-message response");
    sendJson(res, 201, { userMessage, statusMessage });
  } catch {
    chatUpstreamError(res);
  }
}

async function handleChatRenameThread(req: IncomingMessage, res: ServerResponse) {
  const user = requireUser(req, res);
  if (!user) return;
  if (!isSupabaseConfigured()) {
    sendJson(res, 503, { connected: false, error: "Cầu nối chat chưa được cấu hình trên máy chủ." });
    return;
  }
  const body = (await readJsonBody(req).catch(() => ({}))) as { threadId?: unknown; title?: unknown };
  const threadId = typeof body.threadId === "string" ? body.threadId.trim() : "";
  const title = typeof body.title === "string" ? body.title.trim() : "";
  if (!threadId || !title || title.length > 120) {
    sendJson(res, 400, { error: "threadId và tiêu đề hợp lệ (1–120 ký tự) là bắt buộc" });
    return;
  }
  try {
    const rows = await supabaseFetch(`chat_threads?id=eq.${encodeURIComponent(threadId)}`, {
      method: "PATCH",
      body: { title },
      prefer: "return=representation",
    });
    const thread = Array.isArray(rows) ? rows[0] : rows;
    if (!thread) {
      sendJson(res, 404, { error: "Không tìm thấy đoạn chat." });
      return;
    }
    sendJson(res, 200, { thread: threadView(thread as ThreadRow) });
  } catch {
    chatUpstreamError(res);
  }
}

/** POST ?threadId=&fileName= (body là file) · GET ?threadId= · POST /delete {threadId, paths} */
async function handleChatFiles(req: IncomingMessage, res: ServerResponse, url: URL) {
  const user = requireUser(req, res);
  if (!user) return;
  try {
    if (req.method === "POST" && url.pathname === "/api/chat/files/delete") {
      const body = (await readJsonBody(req).catch(() => ({}))) as { threadId?: unknown; paths?: unknown };
      if (typeof body.threadId !== "string" || !body.threadId || !Array.isArray(body.paths)) { sendJson(res, 400, { error: "Chưa chọn file nào." }); return; }
      sendJson(res, 200, { ok: true, ...(await deleteChatFiles(user.email, body.threadId, body.paths.map(String), sanitizeFileName)) });
      return;
    }
    const threadId = url.searchParams.get("threadId") ?? "";
    if (!threadId) { sendJson(res, 400, { error: "threadId is required" }); return; }
    if (req.method === "GET") {
      sendJson(res, 200, { ok: true, files: await listChatFiles(user.email, threadId, sanitizeFileName) });
      return;
    }
    const name = sanitizeFileName(url.searchParams.get("fileName") ?? "").slice(-160) || "file";
    const body = await readRawBody(req, BRIDGE_PART_FILE_MAX_BYTES).catch(() => null);
    if (!body) { sendJson(res, 413, { error: `${name}: file quá lớn, tối đa 64 MB.` }); return; }
    if (!body.length) { sendJson(res, 400, { error: `${name}: file trống.` }); return; }
    const mimeType = String(req.headers["content-type"] ?? "").split(";")[0].trim() || "application/octet-stream";
    sendJson(res, 201, { ok: true, file: await saveChatFile(user.email, threadId, name, body, mimeType, sanitizeFileName) });
  } catch (error) {
    console.error("[chat] files failed:", error instanceof Error ? error.message : String(error));
    sendJson(res, 502, { error: "Kho file đang lỗi, thử lại sau." });
  }
}

async function handleChatDeleteThread(req: IncomingMessage, res: ServerResponse) {
  const user = requireUser(req, res);
  if (!user) return;
  if (!isSupabaseConfigured()) {
    sendJson(res, 503, { connected: false, error: "Cầu nối chat chưa được cấu hình trên máy chủ." });
    return;
  }
  const body = (await readJsonBody(req).catch(() => ({}))) as { threadId?: unknown };
  const threadId = typeof body.threadId === "string" ? body.threadId.trim() : "";
  if (!threadId) {
    sendJson(res, 400, { error: "threadId là bắt buộc" });
    return;
  }
  try {
    // File trước: xóa lỗi thì đoạn chat còn đó để bấm lại, không bỏ sót file.
    await deleteChatFiles(user.email, threadId, null, sanitizeFileName);
    // Messages first, then the thread row (no reliance on FK cascade).
    await supabaseFetch(`chat_messages?thread_id=eq.${encodeURIComponent(threadId)}`, { method: "DELETE" });
    const rows = await supabaseFetch(`chat_threads?id=eq.${encodeURIComponent(threadId)}`, {
      method: "DELETE",
      prefer: "return=representation",
    });
    const thread = Array.isArray(rows) ? rows[0] : rows;
    if (!thread) {
      sendJson(res, 404, { error: "Không tìm thấy đoạn chat." });
      return;
    }
    sendJson(res, 200, { ok: true, thread });
  } catch {
    chatUpstreamError(res);
  }
}

// ---------------------------------------------------------------------------
// Muse bridge listener endpoints (/api/bridge/*) — token-guarded, NOT
// session-guarded. Muse's listener cannot hold the Supabase service key, so
// it talks to this backend instead; the backend already holds the key.
// Access is guarded by a per-installation bridge token. Resolution order:
// the BRIDGE_TOKEN env var wins when set (trimmed, non-empty) — that is the
// recommended permanent setup, because site_settings lives in the local
// SQLite that a redeploy wipes, while the env var survives. Otherwise the
// token is the one the SERVER generated and stored in site_settings under
// "bridge_token". The owner reveals/regenerates it in Settings (the
// session-guarded /api/chat/bridge-token endpoints below) and pastes it into
// Muse's secure vault once. The token is never hard-coded, never logged,
// and no endpoint returns it except that owner-only reveal.
// ---------------------------------------------------------------------------

const BRIDGE_TOKEN_KEY = "bridge_token";

type BridgeTokenSource = "env" | "settings";

function getEnvBridgeToken(): string | null {
  const value = (process.env.BRIDGE_TOKEN ?? "").trim();
  return value ? value : null;
}

/* ===== Neon chỉ thức khi có việc (2026-12-18) =====
 * Agent hỏi web mỗi phút. Hỏi tới đâu đọc Neon tới đó thì Neon thức cả ngày
 * và bị tính tiền giờ máy. Vì vậy web chỉ đọc lại khi một máy khác báo vừa
 * ghi (POST /api/desktop/changed), hoặc sau 60 phút để phòng sót. */
const POLL_MERGE_MAX_AGE_MS = 60 * 60_000;
let sharedDataChanged = true;
let lastPollMergeAt = 0;
let pollMergeInFlight: Promise<void> | null = null;
let cachedBridgeToken: string | null = null;
/** Open lines from desktops older than 1.4.13, which do not report their
 *  writes: while one is connected, poll the mirror the old way. */
const silentDesktops = new Set<ServerResponse>();
function mergeForPoll(): Promise<void> {
  if (pollMergeInFlight) return pollMergeInFlight;
  if (!sharedDataChanged && silentDesktops.size) {
    return mergeBridgeTablesFromPostgres().catch((error) => console.error("Bridge merge failed:", error instanceof Error ? error.message : String(error)));
  }
  if (!sharedDataChanged && Date.now() - lastPollMergeAt < POLL_MERGE_MAX_AGE_MS) return Promise.resolve();
  sharedDataChanged = false;
  lastPollMergeAt = Date.now();
  cachedBridgeToken = null;
  pollMergeInFlight = mergeBridgeTablesFromPostgres({ force: true })
    .catch((error) => {
      sharedDataChanged = true;
      console.error("Bridge merge failed:", error instanceof Error ? error.message : String(error));
    })
    .finally(() => { pollMergeInFlight = null; });
  return pollMergeInFlight;
}
/** Other side: this PC tells the web server that it has just written. */
let tellWebTimer: ReturnType<typeof setTimeout> | null = null;
function tellWebDataChanged(delayMs = 1_000, attempt = 0) {
  if (tellWebTimer) return;
  tellWebTimer = setTimeout(async () => {
    tellWebTimer = null;
    try {
      const resp = await fetch(`${PRODUCTION_BACKEND_URL}/api/desktop/changed`, {
        method: "POST", headers: { Authorization: `Bearer ${process.env.DEVICE_SYNC_TOKEN ?? ""}` }, signal: AbortSignal.timeout(60_000),
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    } catch (error) {
      if (attempt < 5) tellWebDataChanged(15_000 * (attempt + 1), attempt + 1);
      else console.warn("Không báo được cho web là có dữ liệu mới:", error instanceof Error ? error.message : String(error));
    }
  }, delayMs);
  tellWebTimer.unref?.();
}
/** The web server passes every write on to the connected desktops, so they
 *  do not have to look in Postgres either. Quiet: no toast, no page reload. */
let tellDesktopsTimer: ReturnType<typeof setTimeout> | null = null;
function tellDesktopsMirrorChanged() {
  if (tellDesktopsTimer) return;
  tellDesktopsTimer = setTimeout(() => {
    tellDesktopsTimer = null;
    for (const clients of desktopEventClients.values()) for (const res of clients) {
      try { res.write("event: mirror-changed\ndata: {}\n\n"); } catch { /* dead socket: its close handler cleans up */ }
    }
  }, 1_000);
  tellDesktopsTimer.unref?.();
}
/** Desktop side: when the web server was last heard (it beats every 25 s). */
let webReportsHeardAt = 0;
if (IS_PRODUCTION) {
  onSharedWrite(tellDesktopsMirrorChanged);
  setRemoteReportsLive(() => silentDesktops.size === 0);
} else if (process.env.DEVICE_SYNC_TOKEN) {
  onSharedWrite(() => tellWebDataChanged());
  setRemoteReportsLive(() => Date.now() - webReportsHeardAt < 70_000);
}

/** POST /api/desktop/changed and GET /api/desktop/agents-seen (device token). */
async function handleDesktopSignal(req: IncomingMessage, res: ServerResponse) {
  const email = await resolveDeviceTokenEmail((req.headers.authorization ?? "").replace(/^bearer\s+/i, ""));
  if (!email) { sendJson(res, 401, { error: "Invalid or unknown device token" }); return; }
  if (req.method === "POST") { sharedDataChanged = true; noteRemoteChange(); tellDesktopsMirrorChanged(); sendJson(res, 200, { ok: true }); return; }
  sendJson(res, 200, await seenHere(email));
}

async function getStoredBridgeToken(): Promise<string | null> {
  if (cachedBridgeToken) return cachedBridgeToken;
  const value = await getSiteSetting(BRIDGE_TOKEN_KEY);
  cachedBridgeToken = value && value.trim() ? value.trim() : null;
  return cachedBridgeToken;
}

// The effective bridge token: env-pinned when BRIDGE_TOKEN is set, else the
// settings-stored one (possibly null when nothing was ever generated).
async function resolveBridgeToken(): Promise<{ token: string | null; source: BridgeTokenSource }> {
  const envToken = getEnvBridgeToken();
  if (envToken) return { token: envToken, source: "env" };
  return { token: await getStoredBridgeToken(), source: "settings" };
}

async function ensureBridgeToken(): Promise<{ token: string; source: BridgeTokenSource }> {
  const resolved = await resolveBridgeToken();
  if (resolved.token) return { token: resolved.token, source: resolved.source };
  const token = randomBytes(32).toString("hex");
  await setSiteSetting(BRIDGE_TOKEN_KEY, token);
  cachedBridgeToken = token;
  return { token, source: "settings" };
}

const bridgeCallers = new WeakMap<IncomingMessage, string>();
/** Who is calling the bridge: "Muse" or "agent:<id>". */
const callerOf = (req: IncomingMessage) => bridgeCallers.get(req) ?? "Muse";
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
let museLastSeenAt: string | null = null;
let museSeenSavedAt = 0;
/** Muse's last visit survives a restart: read back once, saved at most every minute. */
let museSeenLoaded: Promise<void> | null = null;
function loadMuseSeen(): Promise<void> {
  return museSeenLoaded ??= getSiteSetting("muse_last_seen").then((at) => { if (at && at > (museLastSeenAt ?? "")) museLastSeenAt = at; }, () => { museSeenLoaded = null; });
}
function touchMuse() {
  const first = !museSeenSavedAt;
  museLastSeenAt = new Date().toISOString();
  if (Date.now() - museSeenSavedAt < 60_000) return;
  museSeenSavedAt = Date.now();
  saveMuseSeen(museLastSeenAt, first);
}
type AgentsSeen = { muse?: string | null; agents?: Record<string, string | null> };
async function seenHere(email: string): Promise<AgentsSeen> {
  await loadMuseSeen();
  return { muse: museLastSeenAt, agents: Object.fromEntries(listAgents(email).map((a) => [a.id, a.last_seen_at])) };
}
/** When each agent last called, for the page. Agents call the web server, so a
 *  desktop asks it (at most every 20 s). null = could not ask, so not known. */
let seenAsk: { at: number; seen: Promise<AgentsSeen | null> } | null = null;
async function agentsSeen(email: string, fresh = false): Promise<AgentsSeen | null> {
  const here = await seenHere(email);
  if (IS_PRODUCTION || !process.env.DEVICE_SYNC_TOKEN) return here;
  if (fresh || !seenAsk || Date.now() - seenAsk.at > 20_000) seenAsk = { at: Date.now(), seen: webAgentsSeen() };
  const web = await seenAsk.seen;
  if (!web) return null;
  const latest = (a?: string | null, b?: string | null) => ((a ?? "") > (b ?? "") ? a : b) ?? null;
  return { muse: latest(here.muse, web.muse), agents: Object.fromEntries(Object.entries(here.agents ?? {}).map(([id, at]) => [id, latest(at, web.agents?.[id])])) };
}
/** The agent fetched the owner's messages: their "waiting" rows become "read".
 *  Asked every minute, so nothing is written unless a newer message came. */
const chatReadUpTo = new Map<string, string>();
async function markChatRead(caller: string, messages: Array<Record<string, unknown>>) {
  const mine = messages.filter((m) => m.role === "user");
  const newest = mine.map((m) => String(m.created_at ?? "")).sort().at(-1);
  if (!newest || newest <= (chatReadUpTo.get(caller) ?? "")) return;
  const threads = [...new Set(mine.map((m) => String(m.thread_id ?? "")).filter(Boolean))];
  try {
    for (const thread of threads) {
      // The waiting row is written just after its message, hence the 10 s.
      const last = Math.max(...mine.filter((m) => m.thread_id === thread).map((m) => Date.parse(String(m.created_at)) || 0));
      await supabaseFetch(`chat_messages?role=eq.status&status=eq.received&thread_id=eq.${encodeURIComponent(thread)}&created_at=lte.${encodeURIComponent(new Date(last + 10_000).toISOString())}`, {
        method: "PATCH", body: { status: "read", content: "Đã đọc" },
      });
    }
    // A message this fresh may not have its waiting row yet: look again next time.
    if (Date.now() - Date.parse(newest) > 10_000) chatReadUpTo.set(caller, newest);
  } catch { /* only a label: the next visit tries again */ }
}

/* A chat thread belongs to one agent, named by its source column:
 * "agent:<id>", anything else = Muse. */
const threadAgent = (source: unknown) => { const who = String(source ?? "").split("#")[0]; return isOtherAgent(who) ? who : "Muse"; };
const threadIsFor = (source: unknown, caller: string) => threadAgent(source) === caller;
/* A project's own chat carries the project in the same column:
 * "claude_code#proj_…", "agent:<id>#proj_…". No "#" = a general chat. */
const threadProjectId = (source: unknown) => /#(proj_\w+)$/.exec(String(source ?? ""))?.[1] ?? null;
type ThreadRow = Record<string, unknown>;
function projectChatTitle(project: ProjectRecord): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(project.created_at)).map((x) => [x.type, x.value]));
  const at = `${p.day}/${p.month} ${p.hour}:${p.minute}`;
  return `${(project.title || project.topic || "Dự án").slice(0, 90)} · ${at}`;
}
/** A thread row as the page and the agents see it. */
function threadView(t: ThreadRow): ThreadRow {
  const projectId = threadProjectId(t.source), project = projectId ? getProject(projectId) : undefined;
  return {
    ...t, source: String(t.source ?? "").split("#")[0], project_id: projectId,
    ...(project ? { project_title: project.title || project.topic || "Dự án", project_created_at: project.created_at, auto_title: t.title === projectChatTitle(project) } : {}),
  };
}
const openingThreads = new Map<string, Promise<ThreadRow>>();
/** Finds the chat or makes it; two callers at once get the same one. */
function openThread(key: string, find: () => Promise<ThreadRow | undefined>, make: { title: string; source: string }): Promise<ThreadRow> {
  const busy = openingThreads.get(key);
  if (busy) return busy;
  const work = (async () => {
    const found = await find();
    if (found) return found;
    const rows = await supabaseFetch("chat_threads", { method: "POST", body: make, prefer: "return=representation" });
    const row = (Array.isArray(rows) ? rows[0] : rows) as ThreadRow | undefined;
    if (!row) throw new Error("Empty create-thread response");
    return row;
  })().finally(() => openingThreads.delete(key));
  openingThreads.set(key, work);
  return work;
}
const sourceOfAgent = (agent: string) => agent === "Muse" ? "claude_code" : agent;
function projectThread(project: ProjectRecord, agent: string): Promise<ThreadRow> {
  const source = `${sourceOfAgent(agent)}#${project.id}`;
  return openThread(source, async () => {
    const rows = await supabaseFetch(`chat_threads?select=id,title,source,created_at,updated_at&source=eq.${encodeURIComponent(source)}&order=created_at.asc&limit=1`);
    return Array.isArray(rows) ? rows[0] as ThreadRow | undefined : undefined;
  }, { title: projectChatTitle(project), source });
}
function generalThread(agent: string): Promise<ThreadRow> {
  return openThread(`${agent}#chung`, async () => {
    const rows = await supabaseFetch("chat_threads?select=id,title,source,created_at,updated_at&order=updated_at.desc");
    return (Array.isArray(rows) ? rows as ThreadRow[] : []).find((t) => threadIsFor(t.source, agent) && !threadProjectId(t.source) && /^\s*(chat chung|check giao việc)\s*$/i.test(String(t.title ?? "")));
  }, { title: "Chat chung", source: sourceOfAgent(agent) });
}
/** Where an agent's message belongs: { projectId } → that project's chat,
 *  { general } → the general chat, else the thread it named. Sends the
 *  refusal itself (null). askedIn = the general chat the owner asked in. */
async function agentThread(req: IncomingMessage, res: ServerResponse, want: { threadId: string; projectId: string; general: boolean }): Promise<{ id: string; title: string; askedIn: string } | null> {
  const agent = callerOf(req);
  if (want.threadId && !(await callerOwnsThread(req, res, want.threadId))) return null;
  if (want.projectId) {
    const project = getProject(want.projectId);
    if (!project) { sendJson(res, 404, { error: "Không có dự án này. Kiểm tra lại projectId." }); return null; }
    const refused = callerBlocked(req, project);
    if (refused) { sendJson(res, 403, { error: refused }); return null; }
    const from = want.threadId ? threadProjectId(await chatThreadSource(want.threadId)) : null;
    if (from && from !== project.id) { sendJson(res, 409, { error: `Đoạn chat này là của dự án "${getProject(from)?.title ?? from}", không phải "${project.title ?? project.id}". Kiểm tra lại projectId.` }); return null; }
    const thread = await projectThread(project, agent);
    return { id: String(thread.id), title: project.title || project.topic || "Dự án", askedIn: want.threadId && !from && want.threadId !== thread.id ? want.threadId : "" };
  }
  if (want.general) { const thread = await generalThread(agent); return { id: String(thread.id), title: String(thread.title ?? ""), askedIn: "" }; }
  return { id: want.threadId, title: "", askedIn: "" };
}
const CHAT_RULES = [
  "Mỗi dự án có một đoạn chat riêng, app tự mở và tự đặt tên. Nói về dự án nào thì gửi kèm projectId của dự án đó: POST /api/bridge/reply { \"projectId\": \"...\", \"content\": \"...\" }.",
  "Tin của chủ có project_id: chỉ nói về đúng dự án đó. Tin ở chat chung mà hỏi về một dự án: trả lời với cả threadId của tin và projectId, app đưa câu trả lời vào chat dự án và báo lại ở chat chung.",
  "Chat chung chỉ để báo tình hình nhiều việc, tốc độ xử lý, lỗi kết nối: { \"general\": true, \"content\": \"...\" }.",
  "Gửi file: POST /api/bridge/chat-file?projectId=<id>&fileName=<tên>&note=<ghi chú>, body là file.",
  "Trả lời một tin: kèm \"replyTo\": \"<id tin>\". App báo 409 nếu một phiên khác của bạn đã trả lời tin đó, khi ấy không gửi lại.",
];
const answeredChat = new Map<string, number>();
async function chatThreadSource(threadId: string): Promise<unknown> {
  const rows = await supabaseFetch(`chat_threads?select=source&id=eq.${encodeURIComponent(threadId)}`);
  return Array.isArray(rows) && rows[0] ? (rows[0] as { source?: unknown }).source ?? null : undefined;
}
/** Sends the refusal itself; true = this caller may use the thread. */
async function callerOwnsThread(req: IncomingMessage, res: ServerResponse, threadId: string): Promise<boolean> {
  if (threadIsFor(await chatThreadSource(threadId), callerOf(req))) return true;
  sendJson(res, 403, { error: "Đoạn chat này không dành cho agent của bạn." });
  return false;
}

/** The channel numbers and the product store belong to Muse's own token. */
async function requireMuseToken(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  if (!(await requireBridgeToken(req, res))) return false;
  if (callerOf(req) === "Muse") return true;
  sendJson(res, 403, { error: "Phần này chỉ dành cho Muse." });
  return false;
}

/** Each agent may only touch what was given to it. Empty string = allowed. */
function callerBlocked(req: IncomingMessage, project: ProjectRecord, part?: string): string {
  const caller = callerOf(req);
  if (!part) return caller === "Muse" || agentHasProject(caller, project.owner_email, project.id) ? "" : "Dự án này không giao cho agent của bạn.";
  const worker = (readProjectParts(project)[part] as { provider?: unknown } | undefined)?.provider;
  if (caller === "Muse" ? !isOtherAgent(worker) && !(worker === "exe" && (part === "illustrations" || (part === "video" && project.mode !== "affiliate"))) : worker === caller) return "";
  return `Phần ${part} đang giao cho ${isAgentValue(worker) ? agentName(worker) : worker === "exe" ? "máy của chủ" : "người khác"} — không nộp thay.`;
}
function requestBlocked(req: IncomingMessage, request: { payload_json: string } | undefined): string {
  const assignee = request ? (safeParseJson(request.payload_json) as Record<string, unknown>).agentId ?? "Muse" : "Muse";
  return assignee === callerOf(req) ? "" : "Lệnh này không giao cho agent của bạn.";
}

async function requireBridgeToken(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  // Passed on by the door on Supabase, which has checked the token.
  if (req.headers["x-gate-pass"] === GATE_PASS) {
    bridgeCallers.set(req, String(req.headers["x-gate-caller"] ?? "Muse"));
    return true;
  }
  const bearer = /^bearer\s+(avs_\S+)$/i.exec(req.headers.authorization ?? "")?.[1];
  if (bearer) {
    await mergeForPoll(); // a token made, replaced or removed on another machine
    const agent = getActiveAgentByTokenHash(hashToken(bearer));
    if (!agent) { sendJson(res, 401, { error: "Token agent không đúng hoặc đã bị thay/xóa." }); return false; }
    touchAgent(agent);
    bridgeCallers.set(req, `agent:${agent.id}`);
    return true;
  }
  await mergeForPoll();
  const { token: stored } = await resolveBridgeToken();
  if (!stored) {
    sendJson(res, 503, { error: "bridge token not configured" });
    return false;
  }
  const auth = req.headers.authorization ?? "";
  const presented = auth.toLowerCase().startsWith("bearer ")
    ? auth.slice(7).trim()
    : String(req.headers["x-bridge-token"] ?? "").trim();
  const presentedBuf = Buffer.from(presented);
  const storedBuf = Buffer.from(stored);
  if (presentedBuf.length !== storedBuf.length || !timingSafeEqual(presentedBuf, storedBuf)) {
    sendJson(res, 401, { error: "Invalid bridge token" });
    return false;
  }
  touchMuse();
  return true;
}

async function handleBridgeInbox(req: IncomingMessage, res: ServerResponse) {
  if (!(await requireBridgeToken(req, res))) return;
  if (!isSupabaseConfigured()) {
    chatUpstreamError(res);
    return;
  }
  const sinceParam = new URL(req.url ?? "", "http://localhost").searchParams.get("since");
  const sinceDate = sinceParam ? new Date(sinceParam) : null;
  const since = sinceDate && !Number.isNaN(sinceDate.getTime())
    ? sinceDate.toISOString()
    : new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  try {
    const rows = await supabaseFetch(
      `chat_messages?select=id,thread_id,role,content,status,created_at&role=eq.user&created_at=gt.${encodeURIComponent(since)}&order=created_at.asc`,
    );
    const messages = (Array.isArray(rows) ? rows : []) as Array<Record<string, unknown>>;
    // Attach each message's thread title so the listener can label the
    // conversation without a round-trip per thread.
    const threadIds = [...new Set(messages.map((m) => String(m.thread_id ?? "")).filter(Boolean))];
    if (threadIds.length) {
      const inList = threadIds.map((id) => `"${encodeURIComponent(id)}"`).join(",");
      const threadRows = await supabaseFetch(`chat_threads?select=id,title,source&id=in.(${inList})`);
      const threads = new Map(
        ((Array.isArray(threadRows) ? threadRows : []) as Array<Record<string, unknown>>).map((t) => [String(t.id), t]),
      );
      for (const m of messages) {
        const t = threads.get(String(m.thread_id)), view = t ? threadView(t) : {};
        m.thread_title = view.title ?? null; m.project_id = view.project_id ?? null; m.project_title = view.project_title ?? null;
      }
      const own = messages.filter((m) => threadIsFor(threads.get(String(m.thread_id))?.source, callerOf(req)));
      sendJson(res, 200, { messages: await withAgentFiles(own, sanitizeFileName), ...(own.length ? { chatRules: CHAT_RULES } : {}) });
      await markChatRead(callerOf(req), own);
      return;
    }
    sendJson(res, 200, { messages });
  } catch {
    chatUpstreamError(res);
  }
}

async function handleBridgeThreads(req: IncomingMessage, res: ServerResponse) {
  if (!(await requireBridgeToken(req, res))) return;
  if (!isSupabaseConfigured()) {
    chatUpstreamError(res);
    return;
  }
  try {
    const rows = await supabaseFetch("chat_threads?select=id,title,source,created_at,updated_at&order=updated_at.desc");
    sendJson(res, 200, { threads: (Array.isArray(rows) ? rows as Array<Record<string, unknown>> : []).filter((t) => threadIsFor(t.source, callerOf(req))).map(threadView) });
  } catch {
    chatUpstreamError(res);
  }
}

async function handleBridgeHistory(req: IncomingMessage, res: ServerResponse) {
  if (!(await requireBridgeToken(req, res))) return;
  if (!isSupabaseConfigured()) {
    chatUpstreamError(res);
    return;
  }
  const params = new URL(req.url ?? "", "http://localhost").searchParams;
  const threadId = params.get("threadId") ?? "";
  if (!threadId) {
    sendJson(res, 400, { error: "threadId is required" });
    return;
  }
  const limitRaw = Number(params.get("limit") ?? 200);
  const limit = Number.isFinite(limitRaw) ? Math.min(1000, Math.max(1, Math.floor(limitRaw))) : 200;
  try {
    if (!(await callerOwnsThread(req, res, threadId))) return;
    const rows = await supabaseFetch(
      `chat_messages?select=id,thread_id,role,content,status,created_at&thread_id=eq.${encodeURIComponent(threadId)}&order=created_at.asc&limit=${limit}`,
    );
    const messages = Array.isArray(rows) ? rows as Array<Record<string, unknown>> : [];
    sendJson(res, 200, { messages: await withAgentFiles(messages, sanitizeFileName) });
    if (messages.some((m) => m.role === "status" && m.status === "received")) await markChatRead(callerOf(req), messages);
  } catch {
    chatUpstreamError(res);
  }
}

async function handleBridgeReply(req: IncomingMessage, res: ServerResponse) {
  if (!(await requireBridgeToken(req, res))) return;
  if (!isSupabaseConfigured()) {
    chatUpstreamError(res);
    return;
  }
  const body = (await readJsonBody(req).catch(() => ({}))) as { threadId?: unknown; projectId?: unknown; general?: unknown; replyTo?: unknown; content?: unknown };
  const want = { threadId: typeof body.threadId === "string" ? body.threadId : "", projectId: typeof body.projectId === "string" ? body.projectId : "", general: body.general === true };
  const content = typeof body.content === "string" ? body.content.trim().slice(0, 20000) : "";
  if ((!want.threadId && !want.projectId && !want.general) || !content) {
    sendJson(res, 400, { error: "Cần content và một trong: projectId, general: true, threadId." });
    return;
  }
  // Two sessions of the same agent may both pick a message up: one answer only.
  const answered = typeof body.replyTo === "string" && body.replyTo ? `${callerOf(req)}|${body.replyTo}` : "";
  if (answered && answeredChat.has(answered)) { sendJson(res, 409, { error: "Tin này đã được trả lời rồi. Không gửi trùng." }); return; }
  if (answered) answeredChat.set(answered, Date.now());
  if (answeredChat.size > 500) for (const [key, at] of answeredChat) if (Date.now() - at > 86_400_000) answeredChat.delete(key);
  let sent = false;
  try {
    const target = await agentThread(req, res, want);
    if (!target) return;
    const threadId = target.id;
    const rows = await supabaseFetch("chat_messages", {
      method: "POST",
      body: { thread_id: threadId, role: "assistant", content },
      prefer: "return=representation",
    });
    await supabaseFetch(`chat_threads?id=eq.${encodeURIComponent(threadId)}`, {
      method: "PATCH",
      body: { updated_at: new Date().toISOString() },
    });
    const message = Array.isArray(rows) ? rows[0] : rows;
    if (!message) throw new Error("Empty bridge-reply response");
    sent = true;
    if (target.askedIn) await supabaseFetch("chat_messages", { method: "POST", body: { thread_id: target.askedIn, role: "assistant", content: `Đã trả lời trong chat dự án "${target.title}".` } }).catch(() => {});
    // Wake open pages (web + exe via push channel) so the Chat AI
    // unread badge updates and the ding can sound right away.
    emitDesktopDataChanged();
    sendJson(res, 201, { message });
  } catch {
    chatUpstreamError(res);
  } finally {
    if (answered && !sent) answeredChat.delete(answered);
  }
}

async function handleBridgeStatus(req: IncomingMessage, res: ServerResponse) {
  if (!(await requireBridgeToken(req, res))) return;
  if (!isSupabaseConfigured()) {
    chatUpstreamError(res);
    return;
  }
  const body = (await readJsonBody(req).catch(() => ({}))) as { threadId?: unknown; status?: unknown; content?: unknown };
  const threadId = typeof body.threadId === "string" ? body.threadId : "";
  const status = typeof body.status === "string" ? body.status.trim().slice(0, 40) : "";
  const content = typeof body.content === "string" ? body.content.trim().slice(0, 20000) : "";
  if (!threadId || !status) {
    sendJson(res, 400, { error: "threadId and non-empty status are required" });
    return;
  }
  try {
    if (!(await callerOwnsThread(req, res, threadId))) return;
    const rows = await supabaseFetch("chat_messages", {
      method: "POST",
      body: { thread_id: threadId, role: "status", status, content },
      prefer: "return=representation",
    });
    const message = Array.isArray(rows) ? rows[0] : rows;
    if (!message) throw new Error("Empty bridge-status response");
    sendJson(res, 201, { message });
  } catch {
    chatUpstreamError(res);
  }
}

// Public wake-up signal for fast external watchers that may not hold the
// bridge token (e.g. a lightweight polling hook on Muse's side). Returns
// ONLY the created_at of the newest user message — no content, no ids — so
// a watcher can tell "something new arrived" and then fetch the real data
// through the token-guarded endpoints above. Deliberately unauthenticated
// and deliberately information-free; any failure reads as "nothing new".
async function handleBridgeSignal(req: IncomingMessage, res: ServerResponse) {
  // chatOpen is in-memory presence, independent of Supabase — it is
  // reported even when the chat store is unconfigured.
  const chatOpen = Date.now() - lastChatHeartbeatAt < 20000;
  if (!isSupabaseConfigured()) {
    sendJson(res, 200, { latestUserMessageAt: null, chatOpen });
    return;
  }
  try {
    const rows = await supabaseFetch(
      "chat_messages?select=created_at&role=eq.user&order=created_at.desc&limit=1",
    );
    const row = Array.isArray(rows) ? rows[0] : rows;
    const latest = row && typeof row.created_at === "string" ? row.created_at : null;
    sendJson(res, 200, { latestUserMessageAt: latest, chatOpen });
  } catch {
    sendJson(res, 200, { latestUserMessageAt: null, chatOpen });
  }
}

// Owner-only bridge token management (session-guarded). Returning the token
// here is intended: it is the owner's own token, in his own authenticated
// session, so he can paste it into Muse's secure vault.
async function handleChatBridgeTokenGet(req: IncomingMessage, res: ServerResponse) {
  const user = requireUser(req, res);
  if (!user) return;
  const { token, source } = await ensureBridgeToken();
  sendJson(res, 200, { token, source });
}

async function handleChatBridgeTokenRegenerate(req: IncomingMessage, res: ServerResponse) {
  const user = requireUser(req, res);
  if (!user) return;
  // An env-pinned token cannot be rotated from the UI: changing the
  // settings value would have no effect while BRIDGE_TOKEN takes
  // precedence, so refuse plainly instead of faking a rotation.
  if (getEnvBridgeToken()) {
    sendJson(res, 400, {
      error: "Token cầu nối đang được cố định bằng biến BRIDGE_TOKEN trong cấu hình server (Render) nên không tạo lại được tại đây. Muốn đổi token, hãy sửa biến BRIDGE_TOKEN trên Render.",
    });
    return;
  }
  const token = randomBytes(32).toString("hex");
  await setSiteSetting(BRIDGE_TOKEN_KEY, token);
  cachedBridgeToken = token;
  await gate.dropKey("Muse").catch(() => {});
  sendJson(res, 200, { token, source: "settings" as BridgeTokenSource });
}

async function handleAddLibraryAsset(req: IncomingMessage, res: ServerResponse, projectId: string) {
  const user = requireUser(req, res);
  if (!user) return;
  const project = getUserProject(user.email, projectId);
  if (!project) {
    sendJson(res, 404, { error: "Project not found" });
    return;
  }
  const body = await readJsonBody(req) as { libraryPath?: unknown };
  const libraryPath = typeof body.libraryPath === "string" ? body.libraryPath : "";
  if (!LIBRARY_PATH.test(libraryPath)) {
    sendJson(res, 400, { error: "Unknown built-in asset" });
    return;
  }
  // Idempotent: re-clicking "Chèn" for the same sticker/SFX reuses the asset
  // already registered for this project instead of piling up duplicate rows.
  const fileName = libraryPath.split("/").pop()!;
  const existing = listAssets(project.id).find((a) => a.file_name === fileName && a.file_path.replaceAll("\\", "/").endsWith(libraryPath));
  if (existing) {
    sendJson(res, 200, { ok: true, asset: existing });
    return;
  }
  const filePath = resolve(PUBLIC_DIR, libraryPath);
  const stats = await stat(filePath).catch(() => null);
  if (!stats) {
    sendJson(res, 404, { error: "Built-in asset file missing on server" });
    return;
  }
  const type = assetType(libraryPath.endsWith(".mp3") ? "audio/mpeg" : libraryPath.endsWith(".gif") ? "image/gif" : "image/png", fileName);
  const duration = type === "audio" ? await getDurationSec(filePath).catch(() => undefined) : undefined;
  const asset = createAsset({
    projectId: project.id,
    type,
    fileName,
    mimeType: libraryPath.endsWith(".mp3") ? "audio/mpeg" : libraryPath.endsWith(".gif") ? "image/gif" : "image/png",
    filePath,
    fileSize: stats.size,
    duration,
  });
  sendJson(res, 201, { ok: true, asset });
}

// Maximum reference-image upload accepted inline in the JSON body (base64).
// A character portrait is a few hundred KB at most; this just guards against
// someone accidentally sending something huge.
const MAX_INLINE_REF_IMAGE_BYTES = 8 * 1024 * 1024;

async function handleStartVideoGen(req: IncomingMessage, res: ServerResponse, projectId: string) {
  const user = requireUser(req, res);
  if (!user) return;
  const project = getUserProject(user.email, projectId);
  if (!project) {
    sendJson(res, 404, { error: "Project not found" });
    return;
  }
  const body = await readJsonBody(req) as {
    prompt?: unknown;
    sceneId?: unknown;
    clipId?: unknown;
    referenceImageBase64?: unknown;
    referenceImageMimeType?: unknown;
    aspectRatio?: unknown;
    durationSeconds?: unknown;
  };
  const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
  if (!prompt) {
    sendJson(res, 400, { error: "Missing prompt" });
    return;
  }
  const sceneId = typeof body.sceneId === "string" && body.sceneId ? body.sceneId : null;
  const clipId = typeof body.clipId === "string" && body.clipId ? body.clipId : null;
  const aspectRatio = body.aspectRatio === "16:9" || body.aspectRatio === "1:1" ? body.aspectRatio : "9:16";
  const durationSeconds = typeof body.durationSeconds === "number" && body.durationSeconds > 0 ? Math.min(60, body.durationSeconds) : 8;

  const job = createVideoGenJob({ projectId: project.id, sceneId, clipId, prompt });

  let referenceImage: { bytes: Buffer; mimeType: string } | undefined;
  if (typeof body.referenceImageBase64 === "string" && body.referenceImageBase64) {
    const bytes = Buffer.from(body.referenceImageBase64, "base64");
    if (bytes.length > MAX_INLINE_REF_IMAGE_BYTES) {
      updateVideoGenJob(job.id, { status: "failed", error_message: "Ảnh tham chiếu quá lớn (tối đa 8MB)." });
      sendJson(res, 413, { error: "Reference image too large", job: getVideoGenJob(job.id) });
      return;
    }
    referenceImage = { bytes, mimeType: typeof body.referenceImageMimeType === "string" ? body.referenceImageMimeType : "image/png" };
  }

  try {
    const result = await generateOmniVideo({ prompt, referenceImage, aspectRatio, durationSeconds });
    const asset = await saveVideoGenResult(project.id, job.id, result);
    const updated = updateVideoGenJob(job.id, { status: "completed", asset_id: asset.id });
    sendJson(res, 201, { ok: true, job: updated, asset });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const updated = updateVideoGenJob(job.id, { status: "failed", error_message: message.slice(0, 500) });
    // 200, not 500 — the request itself succeeded (a job row exists); the
    // generation attempt failed, which the frontend reads from job.status.
    sendJson(res, 200, { ok: false, job: updated });
  }
}

// gemini-omni-1.2-flash's Interactions API is synchronous — generateOmniVideo
// above already has the finished video by the time handleStartVideoGen
// returns, unlike the old Veo long-running-operation flow this replaced.
// This just saves that result as a project asset; kept separate from
// handleStartVideoGen so GET /api/video-gen/:id below can still answer a
// job's status/asset without re-running generation.
async function saveVideoGenResult(
  projectId: string,
  jobId: string,
  result: { videoBytes?: Buffer; videoUri?: string },
) {
  const targetDir = resolve(STORAGE_DIR, projectId, "video-gen");
  await mkdir(targetDir, { recursive: true });
  const fileName = `${jobId}.mp4`;
  const filePath = join(targetDir, fileName);
  if (result.videoBytes) {
    await writeFile(filePath, result.videoBytes);
  } else if (result.videoUri) {
    await downloadVeoVideoFromUri(result.videoUri, filePath);
  } else {
    throw new Error("Gemini Omni trả về xong nhưng không có video bytes lẫn uri.");
  }
  const stats = await stat(filePath);
  return createAsset({
    projectId,
    type: "video",
    fileName,
    mimeType: "video/mp4",
    filePath,
    fileSize: stats.size,
  });
}

async function handlePollVideoGen(req: IncomingMessage, res: ServerResponse, jobId: string) {
  const user = requireUser(req, res);
  if (!user) return;
  const job = getVideoGenJob(jobId);
  if (!job) {
    sendJson(res, 404, { error: "Video-gen job not found" });
    return;
  }
  const project = getProject(job.project_id);
  if (!project || project.owner_email !== user.email) {
    sendJson(res, 403, { error: "Job does not belong to the current user" });
    return;
  }
  // Generation finishes synchronously inside handleStartVideoGen now, so by
  // the time anything polls, the job is already completed/failed — this
  // just reports that status, kept around in case a future streaming/retry
  // path needs a real poll again.
  sendJson(res, 200, { ok: true, job });
}

async function handleCreateDirectAssetUpload(req: IncomingMessage, res: ServerResponse, projectId: string) {
  const user = requireUser(req, res);
  if (!user) return;
  const project = getUserProject(user.email, projectId);
  if (!project) {
    sendJson(res, 404, { error: "Project not found" });
    return;
  }
  if (!isR2Configured()) {
    sendJson(res, 503, { error: "R2 is not configured. Direct upload requires R2 env variables." });
    return;
  }
  const body = await readJsonBody(req) as CreateVideoBody & {
    fileName?: string;
    mimeType?: string;
    fileSize?: number;
  };
  const fileName = sanitizeFileName(String(body.fileName || ""));
  const mimeType = String(body.mimeType || "application/octet-stream");
  const fileSize = Number(body.fileSize || 0);
  if (!fileName || !Number.isFinite(fileSize) || fileSize <= 0) {
    sendJson(res, 400, { error: "fileName and fileSize are required" });
    return;
  }
  const type = assetType(mimeType, fileName);
  const folder = type === "video" ? "source" : type === "audio" ? "audio" : type === "image" ? "image" : "other";
  const objectName = `${Date.now()}-${fileName}`;
  const key = r2Key(user.email, projectId, folder, objectName);
  const upload = await signedR2UploadUrl(key, mimeType, 900);
  sendJson(res, 200, {
    ok: true,
    uploadUrl: upload.uploadUrl,
    filePath: upload.filePath,
    key: upload.key,
    expiresIn: upload.expiresIn,
    asset: {
      type,
      fileName,
      mimeType,
      fileSize,
    },
  });
}

async function handleConfirmDirectAssetUpload(req: IncomingMessage, res: ServerResponse, projectId: string) {
  const user = requireUser(req, res);
  if (!user) return;
  const project = getUserProject(user.email, projectId);
  if (!project) {
    sendJson(res, 404, { error: "Project not found" });
    return;
  }
  const body = await readJsonBody(req) as CreateVideoBody & {
    fileName?: string;
    mimeType?: string;
    fileSize?: number;
    filePath?: string;
  };
  const fileName = sanitizeFileName(String(body.fileName || ""));
  const mimeType = String(body.mimeType || "application/octet-stream");
  const fileSize = Number(body.fileSize || 0);
  const filePath = String(body.filePath || "");
  if (!fileName || !filePath.startsWith(`r2://${process.env.R2_BUCKET}/`) || !Number.isFinite(fileSize) || fileSize <= 0) {
    sendJson(res, 400, { error: "Invalid direct upload confirmation" });
    return;
  }
  if (!isUserFile(user.email, filePath)) {
    const expectedPrefix = `r2://${process.env.R2_BUCKET}/${sanitizeFileName(user.email.replace("@", "_at_"))}/${projectId}/`;
    if (!filePath.startsWith(expectedPrefix)) {
      sendJson(res, 403, { error: "Uploaded file does not belong to the current project" });
      return;
    }
  }
  const type = assetType(mimeType, fileName);
  let duration: number | undefined;
  if (type === "video" || type === "audio") {
    const probePath = resolve(STORAGE_DIR, projectId, "r2-probe", `${Date.now()}-${sanitizeFileName(fileName)}`);
    try {
      await downloadR2ToFile(filePath, probePath);
      duration = await getDurationSec(probePath);
    } catch {
      // Duration probe is best-effort — an upload should not fail because of it.
    } finally {
      await rm(probePath, { force: true }).catch(() => {});
    }
  }
  const folder = type === "video" ? "source" : type === "audio" ? "audio" : type === "image" ? "image" : "other";
  const asset = createAsset({
    projectId,
    type,
    fileName,
    mimeType,
    filePath,
    fileSize,
    duration,
    category: folder,
  });
  sendJson(res, 201, { ok: true, asset });
}

async function handleCreatePresetSfx(req: IncomingMessage, res: ServerResponse, projectId: string) {
  const user = requireUser(req, res);
  if (!user) return;
  const project = getUserProject(user.email, projectId);
  if (!project) {
    sendJson(res, 404, { error: "Project not found" });
    return;
  }
  const body = await readJsonBody(req);
  const preset = ((body as { preset?: string }).preset || "whoosh").toLowerCase();
  const presets: Record<string, { freq: number; duration: number; label: string }> = {
    whoosh: { freq: 520, duration: 0.55, label: "whoosh-transition.mp3" },
    hit: { freq: 110, duration: 0.35, label: "impact-hit.mp3" },
    ding: { freq: 980, duration: 0.45, label: "ding-highlight.mp3" },
    riser: { freq: 740, duration: 0.9, label: "riser-short.mp3" },
  };
  const spec = presets[preset] ?? presets.whoosh;
  const targetDir = resolve(STORAGE_DIR, projectId, "audio");
  await mkdir(targetDir, { recursive: true });
  const fileName = `${Date.now()}-${spec.label}`;
  const filePath = join(targetDir, fileName);
  await runProcess(FFMPEG_BIN, [
    "-y",
    "-f", "lavfi",
    "-i", `sine=frequency=${spec.freq}:duration=${spec.duration}`,
    "-filter:a", "volume=0.35,afade=t=out:st=0.25:d=0.25",
    "-q:a", "5",
    filePath,
  ]);
  const info = await stat(filePath);
  const storedPath = isR2Configured()
    ? await uploadFileToR2(filePath, r2Key(user.email, projectId, "audio", spec.label), "audio/mpeg")
    : filePath;
  const asset = createAsset({
    projectId,
    type: "audio",
    fileName: spec.label,
    mimeType: "audio/mpeg",
    filePath: storedPath,
    fileSize: info.size,
    duration: spec.duration,
    category: "audio",
  });
  sendJson(res, 201, { ok: true, asset });
}

function resultPaths(outputDir: string) {
  const absOutputDir = resolve(outputDir);
  return {
    outputDir: absOutputDir,
    scriptJson: resolve(outputDir, "script.json"),
    scriptText: resolve(outputDir, "script.txt"),
    audio: resolve(outputDir, "voice.mp3"),
    subtitle: resolve(outputDir, "subtitles", "subtitle.srt"),
    video: resolve(outputDir, "video.mp4"),
  };
}

async function localFileForRender(ownerEmail: string, projectId: string, filePath: string, fileName: string) {
  if (!isR2Path(filePath)) return libraryFile(filePath) || filePath;
  const targetPath = resolve(
    STORAGE_DIR,
    projectId,
    "r2-cache",
    `${Date.now()}-${sanitizeFileName(fileName)}`,
  );
  await downloadR2ToFile(filePath, targetPath);
  return targetPath;
}

async function publishResultPaths(ownerEmail: string, projectId: string, paths: ReturnType<typeof resultPaths>) {
  const localPaths = await copyResultToSaveRoot(ownerEmail, projectId, paths);
  if (!isR2Configured()) return localPaths;
  const uploadIfExists = async (localPath: string, fileName: string, mimeType: string) => {
    const info = await stat(localPath).catch(() => null);
    if (!info?.isFile()) return localPath;
    return uploadFileToR2(localPath, r2Key(ownerEmail, projectId, "output", fileName), mimeType);
  };
  const [scriptJson, scriptText, audio, subtitle, video] = await Promise.all([
    uploadIfExists(localPaths.scriptJson, "script.json", "application/json"),
    uploadIfExists(localPaths.scriptText, "script.txt", "text/plain; charset=utf-8"),
    uploadIfExists(localPaths.audio, "voice.mp3", "audio/mpeg"),
    uploadIfExists(localPaths.subtitle, "subtitle.srt", "text/plain; charset=utf-8"),
    uploadIfExists(localPaths.video, "video.mp4", "video/mp4"),
  ]);
  return {
    ...localPaths,
    scriptJson,
    scriptText,
    audio,
    subtitle,
    video,
  };
}

function timestampForPath(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

function sceneTemplateInputs(voiceText: string, index: number, count: number) {
  const headline = voiceText.length > 58 ? `${voiceText.slice(0, 55).trim()}...` : voiceText;
  if (index === 0) {
    return {
      templateId: "frame-liquid-bg-hero",
      inputs: { kicker: "AI Video", headline, subheadline: "Kịch bản đã chỉnh trong web app", cta: "Bắt đầu", brand: "AI Video Studio" },
    };
  }
  if (index === count - 1) {
    return {
      templateId: "frame-logo-outro",
      inputs: { brand_name: "AI Video Studio", tagline: headline, primary_url: "local://export" },
    };
  }
  return {
    templateId: "frame-build-minimal",
    inputs: {
      eyebrow: `Scene ${index + 1}`,
      hero: headline,
      desc: voiceText,
      side_left: "Voice",
      side_right: "Video",
    },
  };
}

function buildLocalProjectScript(project: NonNullable<ReturnType<typeof getProject>>) {
  const topic = project.topic.trim() || "video mới";
  const title = project.title?.trim() || `Video: ${topic.slice(0, 70)}`;
  const sceneTexts = [
    `Mở đầu bằng câu hỏi gây tò mò về ${topic}. Người xem cần biết video này sẽ trả lời điều gì và vì sao đáng xem đến cuối.`,
    `Giới thiệu nhanh bối cảnh chính của chủ đề, nhấn vào điểm khiến nội dung này nổi bật so với các video thông thường.`,
    `Phân tích phần hấp dẫn nhất: cảm xúc, tình huống hoặc lợi ích chính mà người xem có thể nhận được.`,
    `Nêu một điểm cần cân nhắc hoặc hạn chế để nội dung có góc nhìn thật, không chỉ là lời quảng cáo một chiều.`,
    `Đưa ra nhận xét tổng hợp, kết nối các ý chính thành một thông điệp rõ ràng, dễ nhớ và phù hợp với khán giả.`,
    `Kết luận bằng lời khuyên hoặc lời kêu gọi hành động ngắn gọn: có nên xem, làm theo, mua, lưu lại hoặc chia sẻ hay không.`,
  ];
  return {
    script: {
      metadata: {
        title,
        source: { url: "local://fallback-script", domain: "local", image: null },
        channel: "AI Video Studio",
      },
      scenes: sceneTexts.map((voiceText, index) => ({
        id: index === 0 ? "hook" : index === sceneTexts.length - 1 ? "outro" : `body-${index}`,
        type: index === 0 ? "hook" : index === sceneTexts.length - 1 ? "outro" : "body",
        voiceText,
        templateId: sceneTemplateInputs(voiceText, index, sceneTexts.length).templateId,
      })),
    },
    outputDir: "",
    scriptPath: "",
  };
}

function buildProductFacts(product: NonNullable<ReturnType<typeof getProduct>>): string {
  // Prefer the AI-generated, human-reviewable Fact Sheet over raw key_points
  // once one exists — it's already been split into features/audience/usage
  // and had uncertain claims flagged, which raw free-text key_points never
  // was. Falls back to the old raw-field format for products that haven't
  // run "Tạo Fact Sheet bằng AI" yet, so nothing regresses for them.
  if (product.fact_sheet_json) {
    try {
      const sheet = JSON.parse(product.fact_sheet_json) as ProductFactSheet;
      return [
        `- Tên sản phẩm: ${product.product_name}`,
        product.price_reference ? `- Giá tham khảo: ${product.price_reference}` : null,
        product.shop_name ? `- Cửa hàng: ${product.shop_name}` : null,
        `- Đối tượng phù hợp: ${sheet.targetAudience}`,
        `- Cách dùng: ${sheet.usage}`,
        `- Điểm nổi bật:\n${sheet.features.map((f) => `  + ${f}`).join("\n")}`,
        sheet.uncertainClaims.length
          ? `- Các chi tiết CHƯA XÁC NHẬN (không được nói chắc chắn trong video, có thể nhắc mờ hoặc bỏ qua): ${sheet.uncertainClaims.join("; ")}`
          : null,
      ].filter((line): line is string => Boolean(line)).join("\n");
    } catch {
      // Malformed JSON on an old/hand-edited row — fall through to raw fields.
    }
  }
  return [
    `- Tên sản phẩm: ${product.product_name}`,
    product.price_reference ? `- Giá tham khảo: ${product.price_reference}` : null,
    product.shop_name ? `- Cửa hàng: ${product.shop_name}` : null,
    product.key_points ? `- Điểm nổi bật: ${product.key_points}` : null,
  ].filter((line): line is string => Boolean(line)).join("\n");
}

/** Downloads every real photo/video the product has (cover image_url +
 *  Media Pack media_urls) and assigns them across EVERY scene of the
 *  project, cycling through what's available — this outranks Pexels/
 *  AI-template in template-pipeline.ts's visual-resolution priority order.
 *
 *  Earlier version only bookended the hook+outro on the cover photo and let
 *  the body scenes fall through to Pexels stock search. That shipped, but
 *  real testing against a real product showed the problem plainly: a video
 *  claiming to sell a specific product but showing unrelated stock footage
 *  for most of its runtime reads as generic and undercuts the ad's own
 *  credibility — the whole point of an affiliate video is that it's THIS
 *  product. Reusing a single real photo across every scene (varied Ken
 *  Burns pan/zoom per scene) is strictly more honest than switching to a
 *  stranger's stock clip, even with no Media Pack variety at all.
 *
 *  Best-effort throughout: any failure here must not block script
 *  generation — scenes simply fall back to Pexels/AI-template as before. */
async function attachProductMediaToScenes(
  ownerEmail: string,
  projectId: string,
  product: NonNullable<ReturnType<typeof getProduct>>,
): Promise<void> {
  const mediaUrls: string[] = [];
  if (product.image_url) mediaUrls.push(product.image_url);
  if (product.media_urls) {
    try {
      const extra = JSON.parse(product.media_urls) as unknown;
      if (Array.isArray(extra)) {
        for (const url of extra) if (typeof url === "string" && url.trim()) mediaUrls.push(url.trim());
      }
    } catch {
      // Malformed media_urls (shouldn't happen — always written as JSON.stringify(array) — but never let a bad row block rendering).
    }
  }
  if (!mediaUrls.length) return;

  const targetDir = resolve(STORAGE_DIR, projectId, "image");
  await mkdir(targetDir, { recursive: true });
  const assetIds: string[] = [];
  for (const url of mediaUrls) {
    try {
      let ext = ".jpg";
      try {
        ext = extname(new URL(url).pathname) || ".jpg";
      } catch {
        // Not a parseable URL — keep the .jpg default; fetchMedia below will
        // still reject it if it's not actually reachable/an image or video.
      }
      const fileName = `product-${Date.now()}-${assetIds.length}${ext}`;
      const filePath = join(targetDir, fileName);
      const downloaded = await fetchMedia(url, filePath);
      if (!downloaded.success || !downloaded.path || !downloaded.type) {
        console.error(`[product-media] download failed for ${url} (project ${projectId}): ${downloaded.reason}`);
        continue;
      }
      const fileStat = await stat(downloaded.path);
      const mimeType = downloaded.type === "video"
        ? "video/mp4"
        : ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : ext === ".gif" ? "image/gif" : "image/jpeg";
      const storedPath = isR2Configured()
        ? await uploadFileToR2(downloaded.path, r2Key(ownerEmail, projectId, downloaded.type, fileName), mimeType)
        : downloaded.path;
      const asset = createAsset({
        projectId,
        type: downloaded.type,
        fileName,
        mimeType,
        filePath: storedPath,
        fileSize: fileStat.size,
        category: downloaded.type,
      });
      assetIds.push(asset.id);
    } catch (error) {
      console.error(`[product-media] failed to attach media ${url} for project ${projectId}:`, error);
    }
  }
  if (!assetIds.length) return;

  const scenes = listScenes(projectId);
  scenes.forEach((scene, index) => {
    updateScene(scene.id, { source_asset_id: assetIds[index % assetIds.length] });
  });
}

/** Best-effort: when a project linked to a product finishes rendering, tag
 *  the product's status/video_file locally and (if Sheet sync is configured)
 *  push that one update to the Google Sheet right away — otherwise the Sheet
 *  and the "Kho sản phẩm" status pill never reflect progress until the user
 *  happens to manually click "Đồng bộ Google Sheet" again. */
async function syncCompletedVideoToProduct(ownerEmail: string, productId: string, videoPath: string): Promise<void> {
  try {
    const product = getProduct(ownerEmail, productId);
    if (!product) return;
    const updated = updateProduct(product.id, { status: "Đã tạo", video_file: videoPath });
    if (!updated || !isProductSheetConfigured()) return;
    await pushProductUpdatesToSheet([{ item_id: updated.item_id, status: updated.status, video_file: updated.video_file ?? undefined }]);
  } catch (error) {
    console.error(`[product-sync] failed to sync completed video for product ${productId}:`, error);
  }
}

/** Hàng Video của dự án đã Xong mà kho còn ghi "Chưa tạo" → Đã tạo. Video
 *  ghép từ clip nhỏ hoặc do agent nộp không đi qua bước render của app nên
 *  không tự báo về kho. Mỗi file chỉ báo một lần: chủ tự đặt lại "Chưa tạo"
 *  thì app không lật lại. */
function markProductMade(projectId: string): boolean {
  const project = getProject(projectId);
  if (!project?.product_id || project.mode !== "affiliate") return false;
  const product = getProduct(project.owner_email, project.product_id);
  if (!product || product.approval_state !== "main" || !["", "Chưa tạo"].includes((product.status ?? "").trim())) return false;
  const parts = readProjectParts(project);
  const video = (parts.video && typeof parts.video === "object" ? parts.video : {}) as { status?: string; files?: Array<{ filePath?: string }> };
  const file = video.files?.[0]?.filePath;
  if (video.status !== "done" || !file || parts.productMadeBy === file) return false;
  parts.productMadeBy = file;
  updateProjectParts(projectId, JSON.stringify(parts));
  void syncCompletedVideoToProduct(project.owner_email, product.id, file).then(() => {
    invalidateStatsCache(project.owner_email);
    emitDesktopDataChanged();
  });
  return true;
}

async function generateProjectScript(project: NonNullable<ReturnType<typeof getProject>>, aiProvider?: "gemini" | "openai") {
  try {
    const product = project.product_id ? getProduct(project.owner_email, project.product_id) : undefined;
    // A project created before "mode" existed only has product_id to go on —
    // treat any product-linked project as affiliate regardless of the stored
    // default, so old projects don't silently lose affiliate script rules.
    const mode = project.mode === "affiliate" || project.product_id ? "affiliate" : "content";
    const secondVoice = project.voice_2_id ? findVoiceOption(project.voice_2_id) : undefined;
    const generated = await generateScriptFromPrompt(project.topic, {
      voiceProvider: findVoiceOption(project.voice_id).provider,
      voiceName: project.voice_name,
      voiceSpeed: project.voice_speed,
      targetDurationSec: project.target_duration_sec,
      durationMode: project.duration_mode,
      aiProvider,
      mode,
      platform: project.platform,
      productFacts: product ? buildProductFacts(product) : undefined,
      productRules: mode === "affiliate"
        ? (getUserSettings(project.owner_email).product_rules?.trim() || DEFAULT_PRODUCT_RULES)
        : undefined,
      secondVoiceProvider: secondVoice?.provider,
      secondVoiceName: secondVoice?.runtimeVoiceName,
    });
    return { ...generated, usedFallback: false as const, fallbackReason: null as string | null };
  } catch (error) {
    return {
      ...buildLocalProjectScript(project),
      usedFallback: true as const,
      fallbackReason: error instanceof Error ? error.message : String(error),
    };
  }
}

async function writeProjectScriptFromScenes(projectId: string, folderName?: string) {
  const project = getProject(projectId);
  if (!project) throw new Error("Project not found");
  await pullProjectScenes(projectId);
  const scenes = listScenes(projectId);
  if (scenes.length < 3) {
    throw new Error("Cần ít nhất 3 scene trước khi tạo MP3/MP4");
  }
  const requestedFolder = folderName?.trim() ? sanitizeFileName(folderName.trim()) : "";
  // Stable per project (not timestamped): a crashed/interrupted render can be
  // retried by just re-triggering "Xuất video" and it will resume from
  // whichever scenes/clips already finished (see the REUSE checks in
  // runTemplatePipeline) instead of starting over from scratch every time.
  const baseFolder = requestedFolder || `${toSlug(project.title || project.topic || "video")}-${projectId}`;
  const outputDir = resolve("output", baseFolder);
  const scriptPath = join(outputDir, "script.json");
  const sceneIds = pipelineSceneIds(scenes.map((s) => s.scene_key));
  const scriptScenes = scenes.map((scene, index) => {
    const normalizedType = index === 0 ? "hook" : index === scenes.length - 1 ? "outro" : "body";
    const fallback = sceneTemplateInputs(scene.voice_text, index, scenes.length);
    return {
      id: sceneIds[index],
      type: normalizedType,
      voiceText: scene.voice_text,
      templateId: fallback.templateId,
      inputs: fallback.inputs,
      // Prefer the AI-generated English stock-search keywords saved at script
      // generation time. Manually-added scenes have no visual_query — leave
      // it unset rather than falling back to the raw (often Vietnamese)
      // narration text, which Pexels' search essentially never matches
      // against; template-pipeline.ts derives a real English query from the
      // narration text itself when this is empty.
      visualQuery: scene.visual_query || undefined,
      speaker: scene.speaker === "B" ? "B" : "A",
    };
  });
  const voice2Option = project.voice_2_id ? findVoiceOption(project.voice_2_id) : undefined;
  const script = {
    version: "1.0",
    renderer: "hyperframes",
    metadata: {
      title: project.title || "Untitled video",
      source: { url: "local://web-app-project", domain: "local", image: null },
      channel: "AI Video Studio",
    },
    voice: {
      provider: findVoiceOption(project.voice_id).provider,
      name: project.voice_name || "vi-VN-HoaiMyNeural",
      speed: project.voice_speed || 1,
      pitch: project.voice_pitch || 0,
      volume: project.voice_volume || 100,
    },
    voice2: voice2Option
      ? { provider: voice2Option.provider, name: voice2Option.runtimeVoiceName, speed: project.voice_speed || 1 }
      : null,
    aspect: project.aspect_ratio || "9:16",
    scenes: scriptScenes,
  };
  await mkdir(outputDir, { recursive: true });
  await writeFile(scriptPath, JSON.stringify(script, null, 2), "utf8");
  return { outputDir, scriptPath };
}

/** Maps pipeline scene ids (scene_key, or "scene-N" fallback — see writeProjectScriptFromScenes)
 *  back to real scene DB rows, and stores the TTS-measured duration so the
 *  timeline's subtitle sync can anchor to real audio instead of guessing. */
function persistSceneDurations(projectId: string, sceneDurations: Record<string, number>) {
  const scenes = listScenes(projectId);
  const sceneIds = pipelineSceneIds(scenes.map((s) => s.scene_key));
  scenes.forEach((scene, index) => {
    const pipelineId = sceneIds[index];
    const duration = sceneDurations[pipelineId];
    if (duration && duration > 0) {
      updateScene(scene.id, { voice_duration_sec: duration });
    }
  });
}

async function copyResultToSaveRoot(ownerEmail: string, projectId: string, paths: ReturnType<typeof resultPaths>) {
  const settings = getUserSettings(ownerEmail);
  if (!settings.save_root?.trim()) return paths;
  const safeEmail = sanitizeFileName(ownerEmail.replace("@", "_at_"));
  const targetDir = resolve(settings.save_root, safeEmail, projectId);
  await mkdir(targetDir, { recursive: true });
  const copied = {
    outputDir: targetDir,
    scriptJson: join(targetDir, "script.json"),
    scriptText: join(targetDir, "script.txt"),
    audio: join(targetDir, "voice.mp3"),
    subtitle: join(targetDir, "subtitle.srt"),
    video: join(targetDir, "video.mp4"),
  };
  await Promise.all([
    copyFile(paths.scriptJson, copied.scriptJson).catch(() => undefined),
    copyFile(paths.scriptText, copied.scriptText).catch(() => undefined),
    copyFile(paths.audio, copied.audio).catch(() => undefined),
    copyFile(paths.subtitle, copied.subtitle).catch(() => undefined),
    copyFile(paths.video, copied.video).catch(() => undefined),
  ]);
  return copied;
}

function jobResponse(projectId: string, jobId: string) {
  return {
    project: getProject(projectId),
    job: getRenderJob(jobId),
  };
}

/** Voice and video jobs running in this very process. */
const liveJobs = new Set<string>();

/** Rows of this project still "doing" though their job has ended. */
function stuckParts(project: ProjectRecord, graceMs: number) {
  const parts = readProjectParts(project);
  const job = getLatestJobForProject(project.id);
  if (job && liveJobs.has(job.id) && !["completed", "failed", "cancelled"].includes(job.status)) return [];
  return (["voice", "video"] as const).flatMap((part) => {
    const row = (parts[part] ?? {}) as { status?: string; note?: string; updatedAt?: string };
    if (row.status !== "doing") return [];
    const settled = settledPart({
      part, ...row, auto: part === "video" && Boolean(autoVideoOf(parts)), job: job && { status: job.status, error: job.error_message },
      hasResult: part === "video" ? Boolean(project.output_path && getLatestVideoOfProject(project.id)) : Boolean(newestVoiceover(project.id)),
      now: Date.now(), graceMs,
    });
    return settled ? [{ part, ...settled }] : [];
  });
}
/** The row goes back to what is really there. */
function settleStuckParts(projectId: string, graceMs = 0) {
  const project = getProject(projectId);
  if (!project) return;
  for (const { part, status, note } of stuckParts(project, graceMs)) {
    if (status === "todo") {
      const parts = readProjectParts(project);
      parts[part] = { ...(parts[part] as object), status, note, updatedAt: new Date().toISOString() };
      updateProjectParts(projectId, JSON.stringify(parts));
      emitDesktopDataChanged();
    } else setProjectPartAuto(projectId, part, status, note);
    if (part === "video") updateProject(projectId, status === "done" ? { status: "completed", error_message: "" } : status === "todo" ? { status: "draft", error_message: "" } : { status: "failed" });
    console.log(`[parts] ${projectId} ${part}: doing -> ${status}`);
  }
}
let settling = false;
/** Desktop only: jobs whose app was closed halfway, and the rows they left behind. */
async function settleAllStuckParts() {
  if (DISABLE_WEB_RENDER || settling) return;
  settling = true;
  try {
    const grace = 10 * 60_000, quiet = 30 * 60_000;
    if (!staleRenderJobIds(quiet, liveJobs).length && !listProjectsWithPartsDoing().some((p) => stuckParts(p, grace).length)) return;
    // It may be another machine's job, still running or finished: look at the shared copy first.
    await mergeBridgeTablesFromPostgres({ force: true, tables: ["projects", "render_jobs"] });
    cleanupStaleRenderJobs(quiet, liveJobs);
    for (const p of listProjectsWithPartsDoing()) settleStuckParts(p.id, grace);
  } catch (error) {
    console.error("Settle stuck parts failed:", error instanceof Error ? error.message : String(error));
  } finally { settling = false; }
}

/** Short side of the finished video: what the page asked for, else the owner's
 *  default in Settings. Only 720p and 1080p exist. */
function exportShortSide(ownerEmail: string, asked?: unknown): number {
  return (asked === "720p" || asked === "1080p" ? asked : getUserSettings(ownerEmail).default_quality) === "720p" ? 720 : 1080;
}

/** Pictures, sounds and look of a project's video, whatever language is read over it. */
async function videoInputs(projectId: string) {
  const project = getProject(projectId);
  if (!project) throw new Error("Project not found");
  const isStory = project.mode !== "affiliate";
  const renderParts = readProjectParts(project);
  if (isStory) linkStoryVisuals(projectId, renderParts);
  const sceneVisualIds = storyVisualAssetIds(renderParts);
  const assets = listAssets(projectId);
  const scenes = listScenes(projectId);
  const sceneIds = pipelineSceneIds(scenes.map((s) => s.scene_key));
  const footageEntries = await Promise.all(
    scenes
      .map(async (scene, index) => {
        const asset = assets.find((item) => item.id === scene.source_asset_id && (item.type === "video" || item.type === "image"));
        if (!asset) return null;
        const sceneId = sceneIds[index];
        const path = await localFileForRender(project.owner_email, projectId, asset.file_path, asset.file_name);
        return [sceneId, { path, startSec: scene.source_start, endSec: scene.source_end }];
      })
  );
  const footagePlan = Object.fromEntries(
    footageEntries.filter(Boolean) as Array<[string, { path: string; startSec: number | null; endSec: number | null }]>,
  );
  const hasVideoAssets = assets.some((asset) => asset.type === "video" && !sceneVisualIds.has(asset.id) && !asset.file_name.startsWith(ACTED_PREFIX));
  const acting = isStory ? sceneActing(renderParts, scenes.map((s, i) => ({ id: sceneIds[i], assetId: s.source_asset_id }))) : {};
  const backgroundAudio = assets.find((asset) => asset.type === "audio" && !asset.file_name.startsWith("voiceover-") && !/[\\/]assets[\\/]sfx[\\/]/.test(asset.file_path));
  const backgroundAudioPath = backgroundAudio
    ? await localFileForRender(project.owner_email, projectId, backgroundAudio.file_path, backgroundAudio.file_name)
    : undefined;
  return {
    subtitleMode: cleanSubtitleMode(renderParts.subtitleMode), sceneIds, scenes,
    inputs: {
      footageDir: hasVideoAssets ? resolve(STORAGE_DIR, projectId, "source") : undefined,
      footagePlan,
      varyCamera: isStory,
      acting,
      imageMotion: cleanImageMotion(renderParts.imageMotion),
      transition: isStory ? storyTransition(renderParts.sceneTransition) : cleanTransition(renderParts.sceneTransition),
      backgroundAudioPath,
    },
  };
}

function startRenderJob(projectId: string, jobId: string, folderName?: string, burnSubtitles = false, quality?: unknown) {
  liveJobs.add(jobId);
  void (async () => {
    const project = getProject(projectId);
    if (!project) return;
    const isCancelled = () => getRenderJob(jobId)?.status === "cancelled";
    // Batch 2026-12-08 watchdog + engine log: a voice job whose engine
    // never starts used to sit at 0% forever (CPU idle, no error). Log
    // which voice/engine the job picked, and fail the job with a clear
    // reason if no progress is reported for 3 minutes.
    console.log(`[render-job ${jobId}] start project=${projectId} voice=${project.voice_id || project.voice_name || "(default)"} speed=${project.voice_speed}`);
    let lastProgressAt = Date.now();
    const watchdog = setInterval(() => {
      const job = getRenderJob(jobId);
      if (!job || ["completed", "failed", "cancelled"].includes(job.status)) {
        clearInterval(watchdog);
        return;
      }
      if (Date.now() - lastProgressAt > 10 * 60 * 1000) {
        clearInterval(watchdog);
        console.error(`[render-job ${jobId}] watchdog: no progress for 10 minutes at step "${job.current_step}" progress=${job.progress} — marking failed`);
        updateRenderJob(jobId, {
          status: "failed",
          current_step: "Failed",
          error_message: "Job không tiến triển hơn 10 phút (treo ở " + (job.progress || 0) + "%) — đã tự hủy, bấm tạo lại.",
          finished_at: new Date().toISOString(),
        });
      }
    }, 15000);
    try {
      if (isCancelled()) return;
      setProjectPartAuto(projectId, "video", "doing", EXE_BUSY_NOTES.render);
      updateProject(projectId, { status: "generating_script", error_message: null });
      updateRenderJob(jobId, {
        status: "running",
        progress: 5,
        current_step: "Preparing edited script",
        started_at: new Date().toISOString(),
        error_message: null,
      });

      const generated = await writeProjectScriptFromScenes(projectId, folderName);
      if (isCancelled()) return;

      updateProject(projectId, {
        status: "rendering",
      });
      updateRenderJob(jobId, {
        progress: 25,
        current_step: "Rendering video",
        output_dir: resolve(generated.outputDir),
        script_path: resolve(generated.scriptPath),
      });

      const { subtitleMode, sceneIds, inputs } = await videoInputs(projectId);
      const pipelineResult = await runTemplatePipeline(generated.scriptPath, {
        ...inputs,
        stopped: isCancelled,
        burnSubtitles: burnSubtitles && subtitleMode !== "none",
        shortSide: exportShortSide(project.owner_email, quality),
        translate: translatorFor(project, subtitleMode),
        onProgress: (step, progress) => {
          lastProgressAt = Date.now();
          if (isCancelled()) return;
          updateRenderJob(jobId, { current_step: step, progress: Math.min(95, 25 + Math.round((progress / 100) * 70)) });
        },
      });
      clearInterval(watchdog);
      if (isCancelled() || getRenderJob(jobId)?.status === "failed") return;
      if (pipelineResult?.sceneDurations) persistSceneDurations(projectId, pipelineResult.sceneDurations);
      const stayed = Object.entries(pipelineResult?.actingFailed ?? {}), stillIds = sceneIds;

      const paths = await publishResultPaths(project.owner_email, projectId, resultPaths(generated.outputDir));
      updateProject(projectId, {
        status: "completed",
        output_path: paths.video,
      });
      if (project.product_id) {
        await syncCompletedVideoToProduct(project.owner_email, project.product_id, paths.video);
      }
      updateRenderJob(jobId, {
        status: "completed",
        progress: 100,
        current_step: "Completed",
        output_dir: paths.outputDir,
        script_path: paths.scriptJson,
        video_path: paths.video,
        audio_path: paths.audio,
        finished_at: new Date().toISOString(),
      });
      setProjectPartAuto(projectId, "video", "done", !stayed.length ? "Video đã ghép xong"
        : `Video đã ghép xong. ${stayed.length} cảnh giữ tranh tĩnh: ${stayed.slice(0, 3).map(([id, why]) => `cảnh ${stillIds.indexOf(id) + 1} (${why})`).join("; ")}`.slice(0, 300));
    } catch (error) {
      if (isCancelled()) return; // stopped by the owner: not an error
      const message = error instanceof Error ? error.message : String(error);
      setProjectPartAuto(projectId, "video", "error", `Render video lỗi: ${message}`.slice(0, 300));
      updateProject(projectId, {
        status: "failed",
        error_message: message,
      });
      updateRenderJob(jobId, {
        status: "failed",
        progress: 100,
        current_step: "Failed",
        error_message: message,
        finished_at: new Date().toISOString(),
      });
    }
  })().finally(() => liveJobs.delete(jobId));
}

const stabDir = (projectId: string) => resolve(STORAGE_DIR, projectId, "stab");
const clipStabLevel = (fxJson: string) => stabLevel((safeParseJson(fxJson || "{}") as Record<string, unknown> | null)?.stab);
/** Steadied copies have no asset row: the owner is the owner of the project. */
const isOwnStabFile = (email: string, path: string) => {
  const id = /^[\w-]+$/.exec(basename(dirname(dirname(path))))?.[0];
  return Boolean(id && dirname(path) === stabDir(id) && getUserProject(email, id));
};
const stabErrors = new Map<string, string>();
const stabPruned = new Set<string>();
/** POST /api/projects/:id/stabilize { assetId, level, start }: makes (start) or
 *  asks after the steadied copy of a video. Answers at once with
 *  { status: "doing" | "done" | "error", progress, path, note }. */
async function handleStabilize(req: IncomingMessage, res: ServerResponse, projectId: string) {
  const user = requireUser(req, res);
  if (!user) return;
  const project = getUserProject(user.email, projectId);
  if (!project) { sendJson(res, 404, { error: "Project not found" }); return; }
  const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
  const level = stabLevel(body.level);
  const asset = listAssets(projectId).find((a) => a.id === body.assetId && a.type === "video");
  if (!asset || !level) { sendJson(res, 400, { error: "Không tìm thấy video cần chống rung." }); return; }
  const fail = (note: string) => sendJson(res, 200, { status: "error", progress: 0, note });
  if (DISABLE_WEB_RENDER) { fail("Bản web không chống rung được. Mở app trên máy tính để xem và xuất."); return; }
  if ((asset.duration ?? 0) > STAB_MAX_SEC) { fail("Video dài quá 5 phút nên không chống rung được. Cắt ngắn file rồi thử lại."); return; }
  const dir = stabDir(projectId), name = stabFileName(asset.id, level), key = `${projectId}/${name}`;
  // Once per run of the app, before any screen holds a link to these files.
  if (!stabPruned.has(projectId)) {
    stabPruned.add(projectId);
    await pruneStabilized(dir, new Set([name, ...listClips(projectId).flatMap((c) => (c.source_asset_id && clipStabLevel(c.fx_json) ? [stabFileName(c.source_asset_id, clipStabLevel(c.fx_json))] : []))]));
  }
  const path = join(dir, name);
  if (existsSync(path)) { sendJson(res, 200, { status: "done", progress: 100, path }); return; }
  if (body.start === true) {
    stabErrors.delete(key);
    stabilizedFile(() => localFileForRender(project.owner_email, projectId, asset.file_path, asset.file_name), dir, asset.id, level)
      .catch((error) => { stabErrors.set(key, error instanceof Error ? error.message : String(error)); console.error(`[stabilize] ${key}:`, stabErrors.get(key)); });
  }
  const progress = stabProgress(dir, asset.id, level);
  if (progress !== null) { sendJson(res, 200, { status: "doing", progress }); return; }
  fail(stabErrors.get(key) || "Chưa chống rung xong. Chọn lại mức rồi bấm Áp dụng.");
}

/** Subtitle lines as the owner last left them: the ones on the Edit timeline,
 *  otherwise those the exe makes from the script and the voice. */
function projectCues(projectId: string): Cue[] {
  const tracks = new Set(listTracks(projectId).filter((t) => t.track_type === "subtitle").map((t) => t.id));
  const placed = listClips(projectId).filter((c) => tracks.has(c.track_id) && (c.text_content || c.label));
  if (placed.length) return placed.map((c) => ({ start: c.start_time, end: c.start_time + c.duration, text: (c.text_content || c.label || "").replace(/\s+/g, " ").trim() }));
  const scenes = listScenes(projectId);
  if (!scenes.length || scenes.some((s) => !(Number(s.voice_duration_sec) > 0))) return [];
  return storyCues(scenes.map((s) => ({ text: s.voice_text, voiceSec: Number(s.voice_duration_sec) })));
}

/** Fills the second subtitle line, or undefined when there is none. */
function translatorFor(project: ProjectRecord, mode: SubtitleMode): ((lines: string[]) => Promise<string[]>) | undefined {
  const lang = secondLang(mode);
  if (!lang) return undefined;
  const { worker } = readSubtitlePlan(getUserSettings(project.owner_email).subtitle_plan);
  return (lines) => translateLines(project.id, lang, lines, { gemini: worker === "gemini", name: agentName(worker) });
}

/** voice = orders for the words another voice will read, kept apart from the subtitle ones. */
const subtitleOrders = (project: ProjectRecord, voice = false) => listClaudeRequests(project.owner_email, "subtitle_translate")
  .map((request) => ({ request, payload: safeParseJson(request.payload_json) as { projectId?: string; langs?: string[]; lines?: string[]; pickedAt?: string; agentId?: string; textKey?: string; purpose?: string } }))
  .filter((o) => o.payload.projectId === project.id && (o.payload.purpose === "voice") === voice);

/** Hands the lines nobody translated yet to the chosen agent. null = nothing left to do. */
async function orderTranslations(project: ProjectRecord, worker: string, langs: string[], cues: Array<{ text: string }>, voice = false) {
  const store = voice ? voiceStore(project.id) : project.id;
  const all = [...new Set(cues.map((c) => c.text.replace(/\s+/g, " ").trim()).filter(Boolean))];
  const missing = new Set<string>(), owed: string[] = [];
  for (const lang of langs) {
    const left = await missingLines(store, lang, all);
    if (left.length) owed.push(lang);
    for (const line of left) missing.add(line);
  }
  if (!owed.length) return null;
  for (const { request } of subtitleOrders(project, voice)) if (request.status === "pending") updateClaudeRequest(request.id, { status: "failed", result_note: "Đã thay bằng lệnh dịch mới." });
  const request = createClaudeRequest({
    ownerEmail: project.owner_email, kind: "subtitle_translate",
    payload: { ...agentIdOf(worker), ...(voice ? { purpose: "voice" } : {}), projectId: project.id, projectTitle: project.title || project.topic || "", langs: owed, lines: all.filter((l) => missing.has(l)), textKey: createHash("sha1").update(all.join("|")).digest("hex").slice(0, 16) },
  });
  emitDesktopDataChanged();
  return request;
}

/** GET = how far each language is; POST = have what is missing translated. */
async function handleProjectTranslations(req: IncomingMessage, res: ServerResponse, project: ProjectRecord) {
  const plan = readSubtitlePlan(getUserSettings(project.owner_email).subtitle_plan);
  const cues = projectCues(project.id);
  const lines = cues.map((c) => c.text);
  const second = secondLang(cleanSubtitleMode(readProjectParts(project).subtitleMode));
  const langs = [...new Set([...plan.langs, ...(second ? [second] : [])])];
  const state = async () => {
    const total = new Set(lines.map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean)).size;
    const last = subtitleOrders(project)[0];
    return {
      ok: true, total, worker: plan.worker,
      langs: await Promise.all(langs.map(async (code) => ({ code, done: total - (await missingLines(project.id, code, lines)).length }))),
      order: last ? { status: last.request.status, note: last.request.result_note, at: last.request.created_at, picked: Boolean(last.payload.pickedAt), worker: last.payload.agentId ?? "Muse" } : null,
    };
  };
  if (req.method === "GET") { sendJson(res, 200, await state()); return; }
  if (!cues.length) { sendJson(res, 400, { error: "Dự án chưa có voice nên chưa có phụ đề để dịch. Tạo voice trước." }); return; }
  if (!langs.length) { sendJson(res, 400, { error: "Chưa chọn thứ tiếng nào để dịch." }); return; }
  try {
    if (plan.worker === "gemini") {
      for (const lang of langs) await translateLines(project.id, lang, lines, { gemini: true, name: "Gemini" });
    } else {
      const blocked = assertAgentUsable(project.owner_email, plan.worker) ?? subtitleOrdersBlocked();
      if (blocked) { sendJson(res, 409, { error: blocked }); return; }
      await orderTranslations(project, plan.worker, langs, cues);
    }
  } catch (error) { sendJson(res, 502, { error: error instanceof Error ? error.message : String(error) }); return; }
  sendJson(res, 200, await state());
}

/** POST /api/bridge/projects/:id/subtitles { requestId, lang, lines:[{i,text}] } */
async function handleBridgeSubtitles(req: IncomingMessage, res: ServerResponse, projectId: string) {
  if (!(await requireBridgeToken(req, res))) return;
  await mergeBridgeTablesFromPostgres().catch((error) => console.error("Bridge merge failed:", error instanceof Error ? error.message : String(error)));
  const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
  const request = typeof body.requestId === "string" ? getClaudeRequest(body.requestId) : undefined;
  const payload = safeParseJson(request?.payload_json ?? "{}") as { projectId?: string; langs?: string[]; lines?: string[]; purpose?: string };
  const store = payload.purpose === "voice" ? voiceStore(projectId) : projectId;
  if (!request || request.kind !== "subtitle_translate" || payload.projectId !== projectId) { sendJson(res, 400, { error: "Cần requestId của lệnh subtitle_translate thuộc dự án này." }); return; }
  const notMine = requestBlocked(req, request);
  if (notMine) { sendJson(res, 403, { error: notMine }); return; }
  if (request.status === "failed") { sendJson(res, 409, { error: `Lệnh này đã đóng: ${request.result_note || "chủ đã thay lệnh khác"}. Không cần nộp nữa.` }); return; }
  const project = getProject(projectId), lang = body.lang, lines = payload.lines ?? [], langs = payload.langs ?? [];
  if (!project) { sendJson(res, 404, { error: "Project not found" }); return; }
  if (!isSubtitleLang(lang) || !langs.includes(lang)) { sendJson(res, 400, { error: `lang phải là một trong: ${langs.join(", ")}` }); return; }
  const { pairs, untranslated } = matchSubmitted(lines, body.lines, payload.purpose === "voice" ? 3000 : undefined);
  if (!pairs.length) { sendJson(res, 422, { error: untranslated ? "Các dòng gửi lên vẫn là tiếng Việt, chưa dịch." : "Không có dòng nào khớp. lines phải là [{ \"i\": số dòng, \"text\": \"bản dịch\" }] theo số trong order.inputs.lines." }); return; }
  await saveTranslations(store, lang, pairs);
  const left = await subtitleGap(payload);
  if (!left && request.status === "pending") {
    updateClaudeRequest(request.id, { status: "done", result_note: `Đã dịch ${lines.length} câu sang ${langs.map(langName).join(", ")}` });
    emitNotificationsChanged();
  }
  emitDesktopDataChanged();
  const missing = await missingLines(store, lang, lines);
  sendJson(res, 200, { ok: true, saved: pairs.length, missing: missing.slice(0, 50).map((l) => lines.indexOf(l) + 1), missingCount: missing.length, closed: !left, ...(left ? { remaining: left } : {}) });
}

/** What an order still lacks, in words; null = everything is in. */
async function subtitleGap(payload: { projectId?: string; langs?: string[]; lines?: string[]; purpose?: string }): Promise<string | null> {
  const gaps: string[] = [];
  for (const lang of payload.langs ?? []) {
    const left = (await missingLines(payload.purpose === "voice" ? voiceStore(payload.projectId ?? "") : payload.projectId ?? "", lang, payload.lines ?? [])).length;
    if (left) gaps.push(`${lang}: còn ${left} dòng`);
  }
  return gaps.length ? gaps.join("; ") : null;
}

/** Once a new Story has its voice the script no longer changes: have it translated. */
const autoTranslated = new Set<string>();
async function autoTranslateStories() {
  if (DISABLE_WEB_RENDER) return;
  for (const project of listStoriesForExeVideo()) {
    const plan = readSubtitlePlan(getUserSettings(project.owner_email).subtitle_plan);
    if (!plan.auto || !plan.langs.length || !plan.savedAt) continue;
    const voice = readProjectParts(project).voice as { status?: string; updatedAt?: string } | undefined;
    // Older projects are translated only when the owner asks for it.
    if (voice?.status !== "done" || !(Date.parse(voice.updatedAt ?? "") > Date.parse(plan.savedAt))) continue;
    const made = newestVoiceover(project.id);
    if (!made?.local_path || !existsSync(made.local_path)) continue; // the machine that made the voice asks, once
    const scenes = listScenes(project.id);
    if (!scenes.length || scenes.some((s) => !(Number(s.voice_duration_sec) > 0))) continue;
    const cues = storyCues(scenes.map((s) => ({ text: s.voice_text, voiceSec: Number(s.voice_duration_sec) })));
    const key = `${project.id}|${plan.worker}|${plan.langs.join()}|${createHash("sha1").update(cues.map((c) => c.text).join("|")).digest("hex")}`;
    if (autoTranslated.has(key)) continue;
    autoTranslated.add(key);
    if (plan.worker === "gemini") {
      for (const lang of plan.langs) await translateLines(project.id, lang, cues.map((c) => c.text), { gemini: true, name: "Gemini" }).catch((error) => console.error("[subtitles]", project.id, error instanceof Error ? error.message : String(error)));
      continue;
    }
    if (assertAgentUsable(project.owner_email, plan.worker) ?? subtitleOrdersBlocked()) { autoTranslated.delete(key); continue; }
    const words = createHash("sha1").update([...new Set(cues.map((c) => c.text.replace(/\s+/g, " ").trim()).filter(Boolean))].join("|")).digest("hex").slice(0, 16);
    if (subtitleOrders(project).some((o) => o.payload.textKey === words)) continue; // asked before this start
    await orderTranslations(project, plan.worker, plan.langs, cues);
  }
}

/** The clips the last render made from pictures that act, as files the Edit screen can use. */
async function actedAssets(project: ProjectRecord, parts: Record<string, unknown>, rows: ReturnType<typeof listScenes>): Promise<Map<string, NonNullable<ReturnType<typeof getAsset>>>> {
  const out = new Map<string, NonNullable<ReturnType<typeof getAsset>>>();
  const ids = pipelineSceneIds(rows.map((s) => s.scene_key));
  const acting = sceneActing(parts, rows.map((s, i) => ({ id: ids[i], assetId: s.source_asset_id })));
  const clips = resolve("output", `${toSlug(project.title || project.topic || "video")}-${project.id}`, "clips");
  for (const [i, row] of rows.entries()) {
    const made = join(clips, `scene-${ids[i]}-acted.mp4`);
    if (!acting[ids[i]] || !existsSync(made) || !existsSync(`${made}.src`)) continue;
    const { size, mtimeMs } = await stat(made);
    const fileName = `${ACTED_PREFIX}${String(i + 1).padStart(3, "0")}-${Math.round(mtimeMs)}.mp4`;
    let asset = listAssets(project.id).find((a) => a.file_name === fileName);
    if (!asset) {
      const filePath = resolve(STORAGE_DIR, project.id, "scene-acting", fileName);
      await mkdir(dirname(filePath), { recursive: true });
      await copyFile(made, filePath);
      asset = createAsset({ projectId: project.id, type: "video", fileName, mimeType: "video/mp4", filePath, localPath: filePath, fileSize: size, duration: await getDurationSec(made), category: "scene-acting", storageClass: "project_asset" });
    }
    out.set(row.id, asset);
  }
  return out;
}

/** Puts the joined Story video on the Edit timeline scene by scene. */
async function layStoryOnTimeline(res: ServerResponse, project: ProjectRecord, replace: boolean) {
  const existing = listClips(project.id).length;
  if (existing && !replace) { sendJson(res, 409, { error: `Màn Edit đang có ${existing} clip.`, clips: existing }); return; }
  await pullProjectScenes(project.id);
  const parts = readProjectParts(project);
  linkStoryVisuals(project.id, parts);
  const rows = listScenes(project.id);
  const voice = newestVoiceover(project.id);
  if (!voice || !rows.length || rows.some((s) => !(Number(s.voice_duration_sec) > 0))) { sendJson(res, 400, { error: "Dự án chưa có voice đủ các cảnh. Tạo voice trước rồi bấm Sửa." }); return; }
  const assets = new Map(listAssets(project.id).map((a) => [a.id, a]));
  const acted = await actedAssets(project, parts, rows);
  const limit = pLimit(4);
  const scenes = await Promise.all(rows.map((s) => limit(async () => {
    const found = acted.get(s.id) ?? (s.source_asset_id ? assets.get(s.source_asset_id) : undefined);
    const asset = found && (found.type === "video" || found.type === "image") ? found : undefined;
    let fileSec = Number(asset?.duration) || 0;
    if (asset?.type === "video" && !fileSec) fileSec = await localFileForRender(project.owner_email, project.id, asset.file_path, asset.file_name).then(getDurationSec).catch(() => 0);
    return {
      id: s.id, text: s.voice_text, voiceSec: Number(s.voice_duration_sec), assetId: asset?.id ?? null, kind: (asset?.type ?? null) as "image" | "video" | null,
      fileSec, trimIn: Math.max(0, Number(s.source_start) || 0), trimEnd: s.source_end == null ? null : Number(s.source_end),
    };
  })));
  const missing = scenes.filter((s) => !s.assetId).length;
  if (missing === scenes.length) { sendJson(res, 400, { error: "Các cảnh chưa có hình hay clip nào để xếp." }); return; }
  const [width, height] = project.aspect_ratio === "16:9" ? [1920, 1080] : project.aspect_ratio === "1:1" ? [1080, 1080] : [1080, 1920];
  const total = scenes.reduce((sum, s) => sum + s.voiceSec + 0.3, 0.3);
  const pieces = storyPieces(scenes, { transition: storyTransition(parts.sceneTransition), motion: cleanImageMotion(parts.imageMotion), voice: { id: voice.id, sec: Number(voice.duration) || total }, width, height });
  const tracks = listTracks(project.id);
  const names = { video: "Video 1", voice: "Voice", subtitle: "Phụ đề", transition: "Chuyển cảnh" };
  const trackId = Object.fromEntries((Object.keys(names) as Array<keyof typeof names>).map((type) => [type, pieces.some((p) => p.track === type) ? (tracks.find((t) => t.track_type === type) ?? addTrack(project.id, type, names[type])).id : ""]));
  // The joined video's caption look, unless the owner already chose their own.
  const captions = getTrack(trackId.subtitle);
  if (captions && captions.sub_bg_color === "rgba(0,0,0,0.55)" && captions.sub_font_size === 16 && !captions.sub_pos_y) {
    updateTrack(captions.id, { sub_bg_color: "rgba(0,0,0,0)", sub_font_family: "Arial", sub_pos_y: 36 });
  }
  // Something may have been put there while the files were read.
  if (!replace && listClips(project.id).length) { sendJson(res, 409, { error: "Màn Edit vừa có clip mới.", clips: listClips(project.id).length }); return; }
  const count = replaceTimelineClips(project.id, pieces.map(({ track, ...piece }) => ({ projectId: project.id, trackId: trackId[track], ...piece })));
  sendJson(res, 200, { ok: true, clips: count, scenes: scenes.length, missing });
}

function startTimelineRenderJob(projectId: string, jobId: string, quality?: unknown) {
  liveJobs.add(jobId);
  void (async () => {
    const project = getProject(projectId);
    if (!project) return;
    const isCancelled = () => getRenderJob(jobId)?.status === "cancelled";
    try {
      if (isCancelled()) return;
      forgetAutoVideo(projectId);
      setProjectPartAuto(projectId, "video", "doing", EXE_BUSY_NOTES.timeline);
      updateProject(projectId, { status: "rendering", error_message: null });
      updateRenderJob(jobId, {
        status: "running",
        progress: 5,
        current_step: "Chuẩn bị render timeline",
        started_at: new Date().toISOString(),
        error_message: null,
      });

      const baseFolder = toSlug(project.title || project.topic || "timeline");
      const outputDir = resolve("output", `${baseFolder}-timeline-${timestampForPath()}`);
      const aspect = (["16:9", "9:16", "1:1"].includes(project.aspect_ratio) ? project.aspect_ratio : "9:16") as "16:9" | "9:16" | "1:1";

      const result = await renderProjectTimeline(
        projectId,
        outputDir,
        aspect,
        (asset, clip) => {
          const local = () => localFileForRender(project.owner_email, projectId, asset.file_path, asset.file_name);
          const level = clip && asset.type === "video" ? clipStabLevel(clip.fx_json) : 0;
          return level && (asset.duration ?? 0) <= STAB_MAX_SEC ? stabilizedFile(local, stabDir(projectId), asset.id, level) : local();
        },
        (step, progress) => {
          if (isCancelled()) throw new Error("Đã dừng");
          updateRenderJob(jobId, { current_step: step, progress: Math.min(89, progress) });
        },
        (() => { const mode = cleanSubtitleMode(readProjectParts(project).subtitleMode); return { mode: secondLang(mode) ? "both" as const : mode as "none" | "vi", translate: translatorFor(project, mode) }; })(),
        exportShortSide(project.owner_email, quality),
      );
      if (isCancelled()) return;

      const paths = await publishResultPaths(project.owner_email, projectId, {
        outputDir: result.outputDir,
        scriptJson: resolve(result.outputDir, "script.json"),
        scriptText: resolve(result.outputDir, "script.txt"),
        audio: result.audioPath,
        subtitle: result.subtitlePath ?? resolve(result.outputDir, "subtitles", "subtitle.srt"),
        video: result.videoPath,
      });

      updateProject(projectId, { status: "completed", output_path: paths.video });
      updateRenderJob(jobId, {
        status: "completed",
        progress: 100,
        current_step: "Hoàn tất",
        output_dir: paths.outputDir,
        video_path: paths.video,
        audio_path: paths.audio,
        finished_at: new Date().toISOString(),
      });
      setProjectPartAuto(projectId, "video", "done", "Video đã ghép xong");
    } catch (error) {
      if (isCancelled()) return; // stopped by the owner: not an error
      const message = error instanceof Error ? error.message : String(error);
      setProjectPartAuto(projectId, "video", "error", `Ghép video lỗi: ${message}`.slice(0, 300));
      updateProject(projectId, { status: "failed", error_message: message });
      updateRenderJob(jobId, {
        status: "failed",
        progress: 100,
        current_step: "Failed",
        error_message: message,
        finished_at: new Date().toISOString(),
      });
    }
  })().finally(() => liveJobs.delete(jobId));
}

function startAudioJob(projectId: string, jobId: string, folderName?: string) {
  liveJobs.add(jobId);
  void (async () => {
    const project = getProject(projectId);
    if (!project) return;
    const isCancelled = () => getRenderJob(jobId)?.status === "cancelled";
    // Batch 2026-12-08 watchdog + engine log (see startRenderJob): a
    // voice job whose engine never starts sat at 0% forever this
    // morning. Fail it clearly after 3 minutes without progress.
    console.log(`[voice-job ${jobId}] start project=${projectId} voice=${project.voice_id || project.voice_name || "(default)"} speed=${project.voice_speed}`);
    // Batch 2026-12-08 (item 10): voice start joins done/failed/cancelled
    // (already notified on terminal transition) in the bell.
    try {
      createNotification({
        ownerEmail: project.owner_email,
        kind: "voice_started",
        title: noticeTitle("Exe", "Tạo voice", "Đang làm"),
        body: noticeBody(project.title || project.topic || "Dự án", `Giọng ${project.voice_name || project.voice_id || "mặc định"} · tốc độ ${project.voice_speed}x`),
        linkPage: "project",
        linkId: projectId,
        dedupeKey: `voice-started:${jobId}`,
      });
    } catch (error) {
      console.error("Notification create failed (voice start):", error instanceof Error ? error.message : String(error));
    }
    let lastProgressAt = Date.now();
    const watchdog = setInterval(() => {
      const job = getRenderJob(jobId);
      if (!job || ["completed", "failed", "cancelled"].includes(job.status)) {
        clearInterval(watchdog);
        return;
      }
      if (Date.now() - lastProgressAt > 3 * 60 * 1000) {
        clearInterval(watchdog);
        console.error(`[voice-job ${jobId}] watchdog: no TTS progress for 3 minutes at step "${job.current_step}" progress=${job.progress} — marking failed`);
        updateRenderJob(jobId, {
          status: "failed",
          current_step: "Failed",
          error_message: "Engine tạo voice không phản hồi hơn 3 phút (treo ở " + (job.progress || 0) + "%) — đã tự hủy, bấm tạo lại. Nếu lặp lại, kiểm tra engine giọng trên máy.",
          finished_at: new Date().toISOString(),
        });
      }
    }, 15000);
    try {
      setProjectPartAuto(projectId, "voice", "doing", EXE_BUSY_NOTES.voice);
      updateRenderJob(jobId, {
        status: "running",
        current_step: "Preparing edited script",
        started_at: new Date().toISOString(),
        error_message: null,
      });
      const generated = await writeProjectScriptFromScenes(projectId, folderName);
      if (isCancelled()) return;
      // Not setting/bumping progress here on purpose — it stays at the
      // freshly-created job's default (0) through "Preparing edited script",
      // and runTemplatePipeline's own onProgress reports a real 0-96 for
      // audioOnly jobs from there (see its reportTts()). A previous version
      // of this jumped to a fixed number (10, then briefly 35) right before
      // that real reporting takes over — on a project with many scenes,
      // "Preparing edited script" + the first scene's TTS can take a while,
      // so that fixed number sat on screen looking motionless/stuck for a
      // real stretch of time before the genuine progress ever moved past it
      // (reported directly by the user seeing it "stuck at 10%" across
      // multiple bulk voice jobs). Leaving it at 0 here means the number the
      // user watches only ever reflects real completed work, never a
      // placeholder guess.
      updateRenderJob(jobId, {
        current_step: "Generating MP3 voice",
        output_dir: resolve(generated.outputDir),
        script_path: resolve(generated.scriptPath),
      });
      const pipelineResult = await runTemplatePipeline(generated.scriptPath, {
        audioOnly: true,
        stopped: isCancelled,
        // runTemplatePipeline already reports a proper 0-96 range for
        // audioOnly jobs (TTS is nearly the whole job here, unlike a full
        // video render) — pass it through directly instead of re-squashing
        // it into a second, narrower band on top of that.
        onProgress: (step, progress) => {
          lastProgressAt = Date.now();
          if (isCancelled()) return;
          updateRenderJob(jobId, { current_step: step, progress: Math.min(97, Math.round(progress)) });
        },
      });
      clearInterval(watchdog);
      if (isCancelled() || getRenderJob(jobId)?.status === "failed") return;
      if (pipelineResult?.sceneDurations) persistSceneDurations(projectId, pipelineResult.sceneDurations);
      const localPaths = await copyResultToSaveRoot(project.owner_email, projectId, resultPaths(generated.outputDir));
      const audioInfo = await stat(localPaths.audio).catch(() => null);
      const paths = await publishResultPaths(project.owner_email, projectId, resultPaths(generated.outputDir));
      let voiceAsset: ReturnType<typeof createAsset> | undefined;
      let voiceDuration: number | undefined;
      if (audioInfo?.isFile()) {
        voiceDuration = await getDurationSec(localPaths.audio).catch(() => undefined);
        voiceAsset = createAsset({
          projectId,
          type: "audio",
          fileName: `voiceover-${timestampForPath()}.mp3`,
          mimeType: "audio/mpeg",
          filePath: paths.audio,
          localPath: localPaths.audio,
          fileSize: audioInfo.size,
          duration: voiceDuration,
        });
      }
      // Voice done stamps itself (owner 2026-12-09) with the MP3 attached
      // so the project card can play/download it in place.
      setProjectPartAuto(
        projectId,
        "voice",
        "done",
        voiceDoneNote(voiceDuration),
        voiceAsset ? [{
          assetId: voiceAsset.id,
          fileName: voiceAsset.file_name,
          mimeType: voiceAsset.mime_type,
          filePath: voiceAsset.file_path,
          fileSize: voiceAsset.file_size,
          deliveredAt: new Date().toISOString(),
        }] : undefined,
      );
      updateRenderJob(jobId, {
        status: "completed",
        progress: 100,
        current_step: "MP3 completed",
        output_dir: paths.outputDir,
        script_path: paths.scriptJson,
        audio_path: paths.audio,
        finished_at: new Date().toISOString(),
      });
      maybeAutoAssembleAfterVoice(projectId, voiceAsset?.id, jobId);
    } catch (error) {
      clearInterval(watchdog);
      if (isCancelled()) return; // stopped by the owner: not an error
      const message = error instanceof Error ? error.message : String(error);
      setProjectPartAuto(projectId, "voice", "error", `Tạo voice lỗi: ${message}`.slice(0, 300));
      console.error(`[voice-job ${jobId}] failed: ${message}`);
      updateRenderJob(jobId, {
        status: "failed",
        progress: 100,
        current_step: "Failed",
        error_message: message,
        finished_at: new Date().toISOString(),
      });
    }
  })().finally(() => liveJobs.delete(jobId));
}

async function handleCreateVideo(req: IncomingMessage, res: ServerResponse) {
  const body = await readJsonBody(req);
  const prompt = body.prompt?.trim();
  if (!prompt) {
    sendJson(res, 400, { error: 'Missing "prompt" in JSON body' });
    return;
  }
  const selectedVoice = findVoiceOption(body.voiceId ?? body.voiceName);
  if (selectedVoice.status !== "ready") {
    sendJson(res, 400, {
      error: "Voice preset is not ready",
      voice: selectedVoice,
      nextStep: "Enable an OmniVoice / voice-clone API before using this preset.",
    });
    return;
  }

  const generated = await generateScriptFromPrompt(prompt, {
    voiceProvider: selectedVoice.provider,
    voiceName: selectedVoice.runtimeVoiceName,
    voiceSpeed: body.voiceSpeed,
  });
  const shouldRender = body.render !== false;

  if (shouldRender) {
    await runTemplatePipeline(generated.scriptPath);
  }

  sendJson(res, 200, {
    ok: true,
    rendered: shouldRender,
    title: generated.script.metadata.title,
    paths: resultPaths(generated.outputDir),
    scenes: generated.script.scenes.length,
  });
}

/* Work-parts config (Khieme, 2026-12-07; AFF parity 2026-12-10): each project
 * carries, inside parts_json.workConfig, who produces each part —
 * Muse does ONLY the parts assigned to it. script / illustrations /
 * thumbnail / metadata can go to Muse or nobody; voice belongs to
 * the desktop exe (his minan clone) or nobody; video (assembly) can
 * go to Muse (draft-grade), the exe (final) or nobody. Anything
 * invalid falls back to the defaults below, key by key. */
const WORK_CONFIG_DEFAULTS: Record<string, string> = {
  script: "Muse",
  illustrations: "Muse",
  voice: "exe",
  video: "exe",
  thumbnail: "Muse",
  metadata: "Muse",
};
const WORK_CONFIG_ALLOWED: Record<string, string[]> = {
  script: ["Muse", "off"],
  illustrations: ["Muse", "exe", "off"],
  voice: ["exe", "off"],
  video: ["Muse", "exe", "off"],
  thumbnail: ["Muse", "off"],
  metadata: ["Muse", "off"],
};
function sanitizeWorkConfig(input: unknown, mode?: string): Record<string, string> {
  const src = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const defaults = mode === "affiliate"
    ? { ...WORK_CONFIG_DEFAULTS, illustrations: "off" }
    : WORK_CONFIG_DEFAULTS;
  const out: Record<string, string> = {};
  for (const key of Object.keys(WORK_CONFIG_DEFAULTS)) {
    const value = typeof src[key] === "string" ? (src[key] as string) : "";
    const allowed = WORK_CONFIG_ALLOWED[key];
    out[key] = allowed.includes(value) || (allowed.includes("Muse") && isOtherAgent(value)) ? value : defaults[key];
  }
  // AFF never owes comic illustrations — product media is the visual.
  if (mode === "affiliate") out.illustrations = "off";
  return out;
}
/** Người làm từng phần, đúng như dự án sẽ chạy. AFF "Một video liền" luôn do
 *  agent làm (máy không tự dựng được hình), nên "exe" cũ nghĩa là Muse. */
function projectWorkConfig(parts: Record<string, unknown>, mode?: string, input: unknown = parts.workConfig): Record<string, string> {
  const config = sanitizeWorkConfig(input, mode);
  if (mode === "affiliate" && config.video === "exe" && !clipModeOf(parts).enabled) config.video = "Muse";
  return config;
}
function stampProjectWorkConfig(projectId: string, config: Record<string, string>) {
  const project = getProject(projectId);
  if (!project) return;
  let parts: Record<string, unknown> = {};
  try { parts = project.parts_json ? JSON.parse(project.parts_json) as Record<string, unknown> : {}; } catch { parts = {}; }
  parts.workConfig = config;
  updateProjectParts(projectId, JSON.stringify(parts));
}

/* Bước "Chờ duyệt" (chủ chốt 2026-12-11): mỗi phần việc có cờ "Cần
 * duyệt" do CHỦ đặt (parts_json.approvalConfig, theo khóa workConfig).
 * Agent nào nộp "done" cho phần cần duyệt mà chưa được duyệt thì phần
 * đó dừng ở "review" (Chờ duyệt) — chủ bấm Duyệt thì quay lại "doing"
 * (agent làm tiếp) rồi agent báo done lần nữa mới thành Xong. Phần không
 * tick thì đi thẳng doing → done như cũ. Dự án cũ chưa có
 * approvalConfig = không phần nào cần duyệt (giữ hành vi cũ). Agent
 * không cần biết gì: cổng chặn nằm ở server. */
const APPROVAL_DEFAULTS: Record<string, boolean> = { script: true, illustrations: false, voice: false, video: false, thumbnail: true, metadata: false };
const APPROVAL_KEY_OF_PART: Record<string, string> = { script: "script", illustrations: "illustrations", voice: "voice", video: "video", thumbnail: "thumbnail", title: "metadata", tags: "metadata" };
function sanitizeApprovalConfig(input: unknown): Record<string, boolean> {
  const src = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const out: Record<string, boolean> = {};
  for (const key of Object.keys(APPROVAL_DEFAULTS)) out[key] = typeof src[key] === "boolean" ? src[key] as boolean : APPROVAL_DEFAULTS[key];
  return out;
}
function partNeedsApproval(parts: Record<string, unknown>, part: string): boolean {
  if (!parts.approvalConfig || typeof parts.approvalConfig !== "object") return false;
  const key = APPROVAL_KEY_OF_PART[part];
  return Boolean(key && (parts.approvalConfig as Record<string, unknown>)[key] === true);
}
/** "done" của phần cần duyệt mà chưa duyệt → "review". */
function gatePartDone(parts: Record<string, unknown>, part: string, status: string): string {
  if (status !== "done" || !partNeedsApproval(parts, part)) return status;
  const prev = (parts[part] && typeof parts[part] === "object" ? parts[part] : {}) as Record<string, unknown>;
  return prev.approvedAt ? "done" : "review";
}

/** Auto part status (owner, 2026-12-09): the card must tell the truth
 *  without anyone flipping pills by hand — voice job running/done/failed
 *  and video render/assembly running/done/failed stamp parts_json
 *  themselves. Delivered files/text already on the part are preserved;
 *  `files` (when given) replaces the part's file list so the card can
 *  play/download the result in place. */
function setProjectPartAuto(
  projectId: string,
  part: string,
  status: "doing" | "waiting" | "done" | "error",
  note: string,
  files?: Array<Record<string, unknown>>,
) {
  try {
    const project = getProject(projectId);
    if (!project) return;
    let parts: Record<string, unknown> = {};
    try { parts = project.parts_json ? JSON.parse(project.parts_json) as Record<string, unknown> : {}; } catch { parts = {}; }
    const prev = (parts[part] && typeof parts[part] === "object" ? parts[part] : {}) as Record<string, unknown>;
    const gated = gatePartDone(parts, part, status);
    parts[part] = {
      ...prev,
      status: gated,
      note: gated === "review" ? "Đã xong — chờ bạn duyệt" : note,
      ...(files ? { files } : {}),
      updatedAt: new Date().toISOString(),
    };
    updateProjectParts(projectId, JSON.stringify(parts));
    emitDesktopDataChanged();
  } catch (error) {
    console.error("Auto part status failed:", error instanceof Error ? error.message : String(error));
  }
}

function voiceDoneNote(durationSec?: number | null): string {
  if (!durationSec) return "Voice xong";
  const total = Math.round(durationSec);
  return `Voice xong · ${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

/** Newest voiceover MP3 of a project whose Voice part was never stamped
 *  (voiced before parts_json existed). Any existing status — including
 *  one the owner set, rejected or cancelled — means "leave it alone".
 *  Only `voiceover-*` files count: music, SFX and uploads are audio too. */
function unstampedVoiceover(project: ProjectRecord) {
  let parts: Record<string, unknown>;
  try { parts = project.parts_json ? JSON.parse(project.parts_json) as Record<string, unknown> : {}; } catch { return undefined; }
  if ((parts.voice as { status?: unknown } | undefined)?.status) return undefined;
  return listAssets(project.id)
    .filter((a) => a.type === "audio" && a.file_name.startsWith("voiceover-") && !a.trashed_at)
    .sort((x, y) => y.created_at.localeCompare(x.created_at))[0];
}

/** Voice đã có file thì tự đánh dấu Xong (chủ chốt 2026-12-17). Pulls the
 *  newest project rows first so the stamp never overwrites a change made
 *  on the other machine; each project is stamped once. */
async function stampExistingVoices(ownerEmail: string): Promise<void> {
  if (!listProjects(ownerEmail).some((project) => unstampedVoiceover(project))) return;
  await mergeBridgeTablesFromPostgres({ force: true, tables: ["projects"] });
  for (const project of listProjects(ownerEmail)) {
    const voice = unstampedVoiceover(project);
    if (!voice) continue;
    setProjectPartAuto(project.id, "voice", "done", voiceDoneNote(voice.duration), [{
      assetId: voice.id,
      fileName: voice.file_name,
      mimeType: voice.mime_type,
      filePath: voice.file_path,
      fileSize: voice.file_size,
      deliveredAt: voice.created_at,
    }]);
  }
}

/* ===== Video AFF chia clip nhỏ (chủ chốt 2026-12-18) =====
 * Kịch bản → Voice → Khung hình (duyệt) → Clip (duyệt từng clip) → máy
 * tính ghép final. Bật theo từng dự án: parts_json.clipMode. Trạng thái
 * nằm ở parts_json.clipPlan (src/clip-plan.ts). */
/** maker: "me", "Muse" or "agent:<id>". */
interface ClipMode { enabled: boolean; maker: string; setting: string }
function clipModeOf(parts: Record<string, unknown>): ClipMode {
  const raw = (parts.clipMode && typeof parts.clipMode === "object" ? parts.clipMode : {}) as Record<string, unknown>;
  return { enabled: raw.enabled === true, maker: raw.maker === "me" || isOtherAgent(raw.maker) ? raw.maker : "Muse", setting: typeof raw.setting === "string" ? raw.setting : "" };
}
function clipPlanOf(parts: Record<string, unknown>): ClipPlan | null {
  const plan = parts.clipPlan as ClipPlan | undefined;
  return plan && Array.isArray(plan.items) && plan.items.length ? plan : null;
}
function readProjectParts(project: ProjectRecord): Record<string, unknown> {
  try { return project.parts_json ? JSON.parse(project.parts_json) as Record<string, unknown> : {}; } catch { return {}; }
}
function planScenesOf(projectId: string): PlanScene[] {
  return listScenes(projectId).map((s) => ({ voiceText: s.voice_text, visual: s.visual_query })).filter((s) => s.voiceText.trim());
}
function newestVoiceover(projectId: string) {
  return listAssets(projectId)
    .filter((a) => a.type === "audio" && a.file_name.startsWith("voiceover-") && !a.trashed_at)
    .sort((x, y) => y.created_at.localeCompare(x.created_at))[0];
}

/** Writes the plan and keeps the project's Video row in step with it. */
function saveClipPlan(projectId: string, parts: Record<string, unknown>, plan: ClipPlan) {
  plan.updatedAt = new Date().toISOString();
  parts.clipPlan = plan;
  const prev = (parts.video && typeof parts.video === "object" ? parts.video : {}) as Record<string, unknown>;
  const agentStage = (plan.status === "frames" || plan.status === "clips") && clipModeOf(parts).maker !== "me";
  // Đang tạm dừng: vẫn duyệt được clip đã nộp, nhưng phần Video giữ dấu tạm dừng.
  parts.video = pausedParts(parts).includes("video") ? { ...prev, updatedAt: plan.updatedAt }
    : { ...prev, ...planPartStatus(plan), approvedAt: null, updatedAt: plan.updatedAt, provider: agentStage ? clipModeOf(parts).maker : "exe" };
  const updated = updateProjectParts(projectId, JSON.stringify(parts));
  emitDesktopDataChanged();
  return updated;
}

const CLIP_ORDER_KINDS = ["clip_frames", "clip_videos", "clip_revise"];
function supersedeClipOrders(projectId: string, note: string, match: (payload: Record<string, unknown>) => boolean = () => true) {
  for (const r of listPendingClaudeRequests()) {
    if (!CLIP_ORDER_KINDS.includes(r.kind)) continue;
    const payload = safeParseJson(r.payload_json) as Record<string, unknown>;
    if (payload.projectId === projectId && match(payload)) updateClaudeRequest(r.id, { status: "failed", result_note: note });
  }
}

/** One order = one job: all frames, all clips, or a single redo. */
function fileClipOrder(project: ProjectRecord, parts: Record<string, unknown>, plan: ClipPlan, slot: ClipSlotName, targets: number[], reason?: string) {
  const maker = clipModeOf(parts).maker;
  // Đang tạm dừng thì chưa giao gì; bấm Tiếp tục sẽ giao mọi mục còn "đang làm".
  if (maker === "me" || !targets.length || pausedParts(parts).includes("video")) return;
  const blocked = assertAgentUsable(project.owner_email, maker) ?? newOrdersBlocked();
  if (blocked) {
    // Shown on each item; "Giao lại phần chưa nộp" sends it when possible.
    for (const item of plan.items) if (targets.includes(item.n)) item[slot] = { ...item[slot], status: "error", note: blocked };
    saveClipPlan(project.id, parts, plan);
    return;
  }
  supersedeClipOrders(project.id, "Đã thay bằng lệnh mới.", (pl) =>
    pl.slot === slot && Array.isArray(pl.targets) && (pl.targets as number[]).every((n) => targets.includes(n)));
  const product = project.product_id ? getProduct(project.owner_email, project.product_id) : undefined;
  const cc = (parts.characterConfig && typeof parts.characterConfig === "object" ? parts.characterConfig : {}) as Record<string, unknown>;
  createClaudeRequest({
    ownerEmail: project.owner_email,
    kind: reason ? "clip_revise" : slot === "frame" ? "clip_frames" : "clip_videos",
    payload: {
      ...agentIdOf(maker),
      projectId: project.id, mode: "affiliate", slot, targets, reason,
      projectTitle: project.title || project.topic || "", aspectRatio: plan.aspect, totalSec: plan.totalSec,
      lock: {
        character: (typeof cc.character === "string" && cc.character.trim()) || "Ômaichi",
        outfit: (typeof cc.outfit === "string" && cc.outfit.trim()) || "chọn MỘT bộ hợp sản phẩm ở khung 1 rồi giữ nguyên cho mọi khung và clip",
        setting: clipModeOf(parts).setting || "chọn MỘT bối cảnh + ánh sáng ở khung 1 rồi giữ nguyên",
        productName: product?.product_name || project.title || "",
        productImages: warehousePhotos(product),
      },
      clips: plan.items.map((item) => ({
        n: item.n, startSec: item.start, endSec: item.end, durationSec: item.durationSec,
        voiceText: item.voiceText, visual: item.visual, continuesPrevious: item.continues,
        frameAssetId: item.frame.status === "done" ? item.frame.file?.assetId : undefined,
        previousAssetId: targets.includes(item.n) ? item[slot].file?.assetId : undefined,
      })),
    },
  });
}

/** Tiếp tục sau khi tạm dừng: giao lại đúng các khung hình / clip chưa nộp, hoặc ghép tiếp. */
function continueClipPlan(projectId: string) {
  const project = getProject(projectId);
  const parts = project ? readProjectParts(project) : {};
  const plan = clipPlanOf(parts);
  if (!project || !plan) return;
  saveClipPlan(projectId, parts, plan);
  if (plan.status !== "frames" && plan.status !== "clips") { assembleClipPlanIfReady(projectId); return; }
  const slot: ClipSlotName = plan.status === "frames" ? "frame" : "clip";
  const left = plan.items.filter((i) => i[slot].status === "doing");
  // Mục bị từ chối có lý do riêng nên đi lệnh riêng.
  for (const i of left.filter((x) => x[slot].reason && x[slot].file)) fileClipOrder(project, parts, plan, slot, [i.n], i[slot].reason);
  fileClipOrder(project, parts, plan, slot, left.filter((x) => !(x[slot].reason && x[slot].file)).map((i) => i.n));
}

/** Starts (or restarts) the plan. Throws a message the owner can act on. */
function startClipPlan(projectId: string) {
  const project = getProject(projectId);
  if (!project || project.mode !== "affiliate") throw new Error("Chia clip chỉ dùng cho dự án AFF.");
  const parts = readProjectParts(project);
  const script = (parts.script && typeof parts.script === "object" ? parts.script : {}) as Record<string, unknown>;
  if (script.status === "review") throw new Error("Kịch bản đang chờ duyệt — duyệt kịch bản trước rồi mới chia clip.");
  const voice = newestVoiceover(projectId);
  if (!voice) throw new Error("Chưa có voice — tạo voice trước để biết mỗi clip dài bao nhiêu giây.");
  const scenes = planScenesOf(projectId);
  const words = scenes.reduce((n, s) => n + s.voiceText.trim().split(/\s+/).length, 0);
  const seconds = voice.duration || (words / targetVoiceWords(1000, project.voice_speed, project.voice_id)) * 1000;
  const aspect = ["16:9", "9:16", "1:1"].includes(project.aspect_ratio) ? project.aspect_ratio : "9:16";
  const plan = buildClipPlan(scenes, seconds, aspect);
  supersedeClipOrders(projectId, "Đã chia clip lại từ đầu.");
  const updated = saveClipPlan(projectId, parts, plan);
  fileClipOrder(project, parts, plan, "frame", plan.items.map((i) => i.n));
  return updated;
}

/** New voice on a clip project: start the plan, or re-time the existing one.
 *  A plan whose script changed is left alone: restarting would throw away
 *  approved work, so the card offers "Chia lại" and the owner decides. */
function clipPlanAfterVoice(projectId: string) {
  const project = getProject(projectId);
  if (!project) return;
  const parts = readProjectParts(project);
  const plan = clipPlanOf(parts);
  if (!plan) { startClipPlan(projectId); return; }
  const voice = newestVoiceover(projectId);
  if (!voice?.duration || plan.scriptKey !== scriptKeyOf(planScenesOf(projectId))) return;
  const next = retimePlan(plan, voice.duration);
  if (next.items.every((i) => i.clip.status === "done")) next.status = "ready";
  saveClipPlan(projectId, parts, next);
  assembleClipPlanIfReady(projectId);
}

const clipAssembliesRunning = new Set<string>();
/** Runs only where rendering is allowed (the exe). The web leaves the plan
 *  "ready" and the exe picks it up the next time it lists projects. */
function assembleClipPlanIfReady(projectId: string) {
  if (DISABLE_WEB_RENDER || clipAssembliesRunning.has(projectId)) return;
  const project = getProject(projectId);
  const parts = project ? readProjectParts(project) : {};
  const plan = clipPlanOf(parts);
  if (!project || !plan || partIsCancelled(parts, "video")) return;
  // "assembling" left behind by this machine means the app was closed mid-way.
  const interrupted = plan.status === "assembling" && (plan.assemblingBy === os.hostname() || Date.now() - Date.parse(plan.assemblingAt ?? "") > 30 * 60_000);
  if (plan.status !== "ready" && !interrupted) return;
  clipAssembliesRunning.add(projectId);
  const startedAt = new Date().toISOString();
  plan.status = "assembling";
  plan.assemblingBy = os.hostname();
  plan.assemblingAt = startedAt;
  plan.note = undefined;
  saveClipPlan(projectId, parts, plan);
  void (async () => {
    const workDir = resolve(STORAGE_DIR, projectId, `clip-ghep-${Date.now()}`);
    /** The plan as it is now, or null when the owner changed it meanwhile. */
    const current = () => {
      const fresh = getProject(projectId);
      const freshParts = fresh ? readProjectParts(fresh) : {};
      const freshPlan = clipPlanOf(freshParts);
      return freshPlan?.status === "assembling" && freshPlan.assemblingAt === startedAt ? { freshParts, freshPlan } : null;
    };
    try {
      await mkdir(workDir, { recursive: true });
      const local = (asset: { file_path: string; file_name: string }) => localFileForRender(project.owner_email, projectId, asset.file_path, asset.file_name);
      const voice = newestVoiceover(projectId);
      if (!voice) throw new Error("Không còn file voice của dự án.");
      const music = listAssets(projectId)
        .filter((a) => a.type === "audio" && !a.file_name.startsWith("voiceover-") && !a.trashed_at && (a.duration ?? 0) >= 15)
        .sort((x, y) => y.created_at.localeCompare(x.created_at))[0];
      const clips = [];
      for (const item of plan.items) {
        if (!item.clip.file) throw new Error(`Thiếu file của clip ${item.n}.`);
        clips.push({ file: await local({ file_path: item.clip.file.filePath, file_name: item.clip.file.fileName }), start: item.start, end: item.end, continues: item.continues });
      }
      const fileName = `video-final-${timestampForPath()}.mp4`;
      const outFile = resolve(STORAGE_DIR, projectId, fileName);
      await assembleClips({ clips, transition: cleanTransition(parts.sceneTransition), voiceFile: await local(voice), musicFile: music ? await local(music) : null, aspect: plan.aspect, workDir, outFile });
      const size = (await stat(outFile)).size;
      if (!current()) { await rm(outFile, { force: true }); return; }
      const storedPath = isR2Configured() ? await uploadFileToR2(outFile, r2Key(project.owner_email, projectId, "clip-final", fileName), "video/mp4") : outFile;
      const state = current();
      if (!state) {
        if (storedPath !== outFile) await deleteR2Object(storedPath).catch(() => {});
        await rm(outFile, { force: true });
        return;
      }
      const asset = createAsset({ projectId, type: "video", fileName, mimeType: "video/mp4", filePath: storedPath, localPath: outFile, fileSize: size, duration: plan.totalSec, category: "clip-final", storageClass: "project_asset" });
      const video = (state.freshParts.video && typeof state.freshParts.video === "object" ? state.freshParts.video : {}) as Record<string, unknown>;
      const files = Array.isArray(video.files) ? video.files as Array<Record<string, unknown>> : [];
      const replaced = files.filter((f) => f.clipFinal === true);
      state.freshParts.video = { ...video, files: [{ assetId: asset.id, fileName, mimeType: "video/mp4", filePath: storedPath, fileSize: size, clipFinal: true, deliveredAt: new Date().toISOString() }, ...files.filter((f) => f.clipFinal !== true)] };
      state.freshPlan.status = "final";
      saveClipPlan(projectId, state.freshParts, state.freshPlan);
      updateProject(projectId, { status: "completed", output_path: storedPath, error_message: null });
      for (const old of replaced) await removeClipFile(old as unknown as ClipFile);
      createNotification({
        ownerEmail: project.owner_email, kind: "claude_clip_final",
        title: noticeTitle("Exe", "Ghép video final", NEEDS_REVIEW),
        body: noticeBody(project.title || project.topic || "Dự án", `${plan.items.length} clip · ${Math.round(plan.totalSec)} giây`), linkPage: "project", linkId: projectId, dedupeKey: `clip-final:${asset.id}`,
      });
      emitNotificationsChanged();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[clip-assemble] project=${projectId} failed:`, message);
      const state = current();
      if (state) {
        state.freshPlan.status = "error";
        state.freshPlan.note = `Ghép video lỗi: ${message}`.slice(0, 300);
        saveClipPlan(projectId, state.freshParts, state.freshPlan);
        const broken = getProject(projectId);
        if (broken) createNotification({
          ownerEmail: broken.owner_email, kind: "claude_clip_error", title: noticeTitle("Exe", "Ghép video final", FAILED),
          body: noticeBody(broken.title || broken.topic || "Dự án", friendlyJobError(message)), linkPage: "project", linkId: projectId,
        });
        emitNotificationsChanged();
      }
    } finally {
      clipAssembliesRunning.delete(projectId);
      await rm(workDir, { recursive: true, force: true }).catch(() => {});
      // A clip may have been redone and approved while this run was going.
      const after = getProject(projectId);
      if (after && clipPlanOf(readProjectParts(after))?.status === "ready") assembleClipPlanIfReady(projectId);
    }
  })();
}

async function removeClipFile(file: { assetId?: string } | undefined) {
  if (!file?.assetId) return;
  const deleted = deleteAsset(file.assetId);
  if (!deleted) return;
  if (deleted.file_path.startsWith("r2://")) await deleteR2Object(deleted.file_path).catch((e) => console.warn("Old clip file R2 delete failed:", e));
  else await rm(deleted.file_path, { force: true }).catch(() => {});
}

/** POST /api/bridge/projects/:id/clips/:n/(frame|clip)?fileName= (agent) and
 *  POST /api/projects/:id/clips/:n/(frame|clip)?fileName= (owner): raw bytes.
 *  The app measures the file first; a wrong one is refused with the reason. */
async function handleClipUpload(req: IncomingMessage, res: ServerResponse, projectId: string, n: number, slot: ClipSlotName, url: URL, byAgent: boolean) {
  if (byAgent) {
    if (!(await requireBridgeToken(req, res))) return;
    await mergeBridgeTablesFromPostgres({ force: true, tables: ["projects", "assets", "claude_requests"] }).catch((error) => console.error("Bridge merge failed:", error instanceof Error ? error.message : String(error)));
  } else {
    const user = requireUser(req, res);
    if (!user) return;
    if (!getUserProject(user.email, projectId)) { sendJson(res, 404, { error: "Project not found" }); return; }
  }
  if (byAgent) {
    const project = getProject(projectId);
    const maker = project ? clipModeOf(readProjectParts(project)).maker : "me";
    if (maker !== callerOf(req)) { sendJson(res, 403, { error: `Clip của dự án này giao cho ${maker === "me" ? "chủ tự làm" : agentName(maker)}.` }); return; }
  }
  const label = slot === "frame" ? `Khung hình ${n}` : `Clip ${n}`;
  /** Reads everything fresh: called again after the slow upload. */
  const load = () => {
    const project = getProject(projectId);
    const parts = project ? readProjectParts(project) : {};
    const plan = clipPlanOf(parts);
    const item = plan?.items.find((i) => i.n === n);
    if (!project || !plan || !item) return { code: 404, error: `Dự án không có ${label}.` };
    if (partIsCancelled(parts, "video")) return { code: 409, error: "Chủ đã hủy phần video — dừng, không nộp thêm." };
    if (item[slot].status === "done") return { code: 409, error: `${label} đã được duyệt và khóa — không nộp đè.` };
    if (item[slot].status === "todo") return { code: 409, error: `${label} chưa tới lượt — khung hình phải được duyệt hết trước.` };
    return { state: { project, parts, plan, item } };
  };
  const first = load();
  if (!first.state) { sendJson(res, first.code, { error: first.error }); return; }
  const fileName = sanitizeFileName((url.searchParams.get("fileName") ?? "").trim()) || (slot === "frame" ? `khung-${n}.png` : `clip-${n}.mp4`);
  const mimeType = String(req.headers["content-type"] ?? "").split(";")[0].trim() || (slot === "frame" ? "image/png" : "video/mp4");
  let buffer: Buffer;
  try { buffer = await readRawBody(req, BRIDGE_PART_FILE_MAX_BYTES); }
  catch { sendJson(res, 413, { error: "File quá lớn (tối đa 64MB)." }); return; }
  if (!buffer.length) { sendJson(res, 400, { error: "Body file trống" }); return; }
  const tmp = resolve(STORAGE_DIR, projectId, `kiem-tra-${randomBytes(6).toString("hex")}${extname(fileName)}`);
  await mkdir(resolve(STORAGE_DIR, projectId), { recursive: true });
  await writeFile(tmp, buffer);
  const media = await probeMedia(tmp);
  await rm(tmp, { force: true });
  const problems = assetType(mimeType, fileName) === (slot === "frame" ? "image" : "video")
    ? checkSubmission(slot, first.state.item, first.state.plan.aspect, media)
    : [`Phải là file ${slot === "frame" ? "ảnh PNG/JPG" : "video MP4"}.`];
  if (problems.length) { sendJson(res, 422, { error: `${label} chưa đạt: ${problems.join(" ")} Sửa rồi nộp lại.`, problems }); return; }
  let storedPath: string;
  if (isR2Configured()) storedPath = await uploadBufferToR2(buffer, r2Key(first.state.project.owner_email, projectId, `clip-${slot}`, `${n}-${fileName}`), mimeType);
  else {
    const dir = resolve(STORAGE_DIR, projectId, `clip-${slot}`);
    await mkdir(dir, { recursive: true });
    storedPath = join(dir, `${Date.now()}-${n}-${fileName}`);
    await writeFile(storedPath, buffer);
  }
  // Clips may arrive at the same time: re-read, then write without awaiting.
  const again = load();
  if (!again.state) {
    if (storedPath.startsWith("r2://")) await deleteR2Object(storedPath).catch(() => {});
    else await rm(storedPath, { force: true });
    sendJson(res, again.code, { error: again.error });
    return;
  }
  const { parts, plan, item } = again.state;
  const asset = createAsset({
    projectId, type: slot === "frame" ? "image" : "video", fileName, mimeType, filePath: storedPath,
    localPath: storedPath.startsWith("r2://") ? null : storedPath, fileSize: buffer.length,
    duration: slot === "clip" ? media?.durationSec : null, category: `clip-${slot}`, storageClass: "project_asset",
  });
  const oldFile = item[slot].file;
  item[slot] = {
    ...item[slot], status: "review", note: undefined, round: item[slot].round + 1,
    file: {
      assetId: asset.id, fileName, mimeType, filePath: storedPath, fileSize: buffer.length,
      ...(slot === "clip" && media?.durationSec ? { durationSec: media.durationSec } : {}), deliveredAt: new Date().toISOString(),
    },
  };
  const updated = saveClipPlan(projectId, parts, plan);
  // An order whose items have all arrived closes itself and rings the bell.
  for (const r of listPendingClaudeRequests()) {
    if (CLIP_ORDER_KINDS.includes(r.kind) && (safeParseJson(r.payload_json) as Record<string, unknown>).projectId === projectId && !requestDeliveryEvidence(r)) {
      updateClaudeRequest(r.id, { status: "done", result_note: "App đã nhận đủ file và đã kiểm tra." });
    }
  }
  emitNotificationsChanged();
  await removeClipFile(oldFile);
  sendJson(res, 201, { ok: true, project: updated, n, slot, status: "review", stillMissing: plan.items.filter((i) => i[slot].status === "doing").map((i) => i.n) });
}

/** Ảnh sản phẩm của dự án AFF: POST ?fileName= (bytes ảnh) thêm một ảnh,
 *  PATCH { assetId, role } đổi loại (assetId "" + main = dùng ảnh trong kho),
 *  DELETE ?assetId= gỡ ảnh. */
async function handleProductPhotos(req: IncomingMessage, res: ServerResponse, projectId: string, url: URL) {
  const user = requireUser(req, res);
  if (!user) return;
  const own = () => getUserProject(user.email, projectId);
  const save = (change: (photos: ReturnType<typeof productPhotosOf>) => ReturnType<typeof productPhotosOf>) => {
    const fresh = own();
    if (!fresh) return undefined;
    const parts = readProjectParts(fresh);
    parts.productPhotos = change(productPhotosOf(parts));
    const updated = updateProjectParts(projectId, JSON.stringify(parts));
    emitDesktopDataChanged();
    return updated;
  };
  const project = own();
  if (!project || project.mode !== "affiliate") { sendJson(res, 404, { error: "Không tìm thấy dự án AFF này." }); return; }
  if (req.method === "PATCH") {
    const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
    const assetId = typeof body.assetId === "string" ? body.assetId : "";
    const role = String(body.role ?? "");
    if (!PRODUCT_PHOTO_ROLES[role] || (!assetId && role !== "main")) { sendJson(res, 400, { error: "Loại ảnh không hợp lệ." }); return; }
    sendJson(res, 200, { ok: true, project: save((photos) => setPhotoRole(photos, assetId, role)) });
    return;
  }
  if (req.method === "DELETE") {
    const gone = productPhotosOf(readProjectParts(project)).find((p) => p.assetId === url.searchParams.get("assetId"));
    if (!gone) { sendJson(res, 404, { error: "Ảnh này không còn trong dự án." }); return; }
    const updated = save((photos) => photos.filter((p) => p.assetId !== gone.assetId));
    await removeClipFile(gone);
    sendJson(res, 200, { ok: true, project: updated });
    return;
  }
  const full = () => productPhotosOf(readProjectParts(own() ?? project)).length >= MAX_PRODUCT_PHOTOS;
  const tooMany = `Mỗi dự án tối đa ${MAX_PRODUCT_PHOTOS} ảnh sản phẩm. Gỡ bớt ảnh rồi thêm.`;
  if (full()) { sendJson(res, 409, { error: tooMany }); return; }
  const mimeType = String(req.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase();
  const ext = ({ "image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp" } as Record<string, string>)[mimeType];
  if (!ext) { sendJson(res, 415, { error: "Chỉ nhận ảnh PNG, JPG hoặc WEBP." }); return; }
  let buffer: Buffer;
  try { buffer = await readRawBody(req, 15 * 1024 * 1024); }
  catch { sendJson(res, 413, { error: "Ảnh quá lớn (tối đa 15MB)." }); return; }
  const assetName = `${(sanitizeFileName((url.searchParams.get("fileName") ?? "").trim()) || "anh-san-pham").replace(/\.[a-z0-9]+$/i, "").slice(0, 60) || "anh-san-pham"}${ext}`;
  // Tên lưu riêng cho từng ảnh: ảnh dán từ clipboard luôn trùng tên.
  const storedName = `${randomBytes(5).toString("hex")}-${assetName}`;
  const dir = resolve(STORAGE_DIR, projectId, "product-photo");
  const localFile = join(dir, storedName);
  await mkdir(dir, { recursive: true });
  await writeFile(localFile, buffer);
  const media = await probeMedia(localFile);
  if (!media) { await rm(localFile, { force: true }); sendJson(res, 422, { error: "File này không mở được như một ảnh." }); return; }
  if (Math.min(media.width, media.height) < 300) { await rm(localFile, { force: true }); sendJson(res, 422, { error: `Ảnh nhỏ quá (${media.width}×${media.height}). Cần cạnh ngắn từ 300 để agent thấy rõ sản phẩm.` }); return; }
  let storedPath = localFile;
  if (isR2Configured()) {
    try { storedPath = await uploadBufferToR2(buffer, r2Key(project.owner_email, projectId, "product-photo", storedName), mimeType); }
    finally { await rm(localFile, { force: true }); }
  }
  if (!own() || full()) {
    await (storedPath.startsWith("r2://") ? deleteR2Object(storedPath).catch(() => {}) : rm(storedPath, { force: true }));
    sendJson(res, 409, { error: own() ? tooMany : "Dự án không còn." });
    return;
  }
  const asset = createAsset({
    projectId, type: "image", fileName: assetName, mimeType, filePath: storedPath,
    localPath: storedPath.startsWith("r2://") ? null : storedPath, fileSize: buffer.length, category: "product-photo", storageClass: "project_asset",
  });
  const updated = save((photos) => [...photos, { assetId: asset.id, fileName: assetName, mimeType, filePath: storedPath, role: "angle", addedAt: new Date().toISOString() }]);
  sendJson(res, 201, { ok: true, project: updated, assetId: asset.id });
}

/** POST /api/projects/:id/clips/review { action, slot, n | "all", reason }
 *  POST /api/projects/:id/clips/plan { action: "start" | "resend" | "assemble" } */
async function handleClipAction(req: IncomingMessage, res: ServerResponse, projectId: string, what: "review" | "plan") {
  const user = requireUser(req, res);
  if (!user) return;
  const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
  await mergeBridgeTablesFromPostgres({ force: true, tables: ["projects", "assets", "claude_requests"] }).catch((error) => console.error("Clip merge failed:", error instanceof Error ? error.message : String(error)));
  const project = getUserProject(user.email, projectId);
  if (!project) { sendJson(res, 404, { error: "Project not found" }); return; }
  const refuse = (code: number, error: string) => sendJson(res, code, { error });
  if (what === "plan" && pausedParts(readProjectParts(project)).includes("video")) { refuse(409, "Dự án đang tạm dừng. Bấm Tiếp tục trước."); return; }
  const reply = () => {
    const left = clipPlanOf(readProjectParts(getProject(projectId) ?? project));
    if (!left?.items.some((i) => i.frame.status === "review" || i.clip.status === "review")) clearPartNotices(user.email, projectId, "clip");
    invalidateStatsCache(user.email); sendJson(res, 200, { ok: true, project: getProject(projectId) });
  };
  if (what === "plan" && body.action === "start") {
    try { startClipPlan(projectId); } catch (error) { refuse(409, error instanceof Error ? error.message : String(error)); return; }
    reply();
    return;
  }
  const parts = readProjectParts(project);
  const plan = clipPlanOf(parts);
  if (!plan) { refuse(409, "Dự án chưa chia clip."); return; }
  if (what === "plan" && body.action === "assemble") {
    if (!plan.items.every((i) => i.clip.status === "done")) { refuse(409, "Còn clip chưa duyệt — duyệt hết rồi mới ghép."); return; }
    if (clipAssembliesRunning.has(projectId)) { refuse(409, "Đang ghép rồi, chờ một chút."); return; }
    plan.status = "ready";
    saveClipPlan(projectId, parts, plan);
    assembleClipPlanIfReady(projectId);
    reply();
    return;
  }
  if (what === "plan") {
    const stage: ClipSlotName = plan.status === "frames" ? "frame" : "clip";
    const targets = plan.items.filter((i) => i[stage].status === "doing" || i[stage].status === "error");
    if (body.action !== "resend" || !targets.length) { refuse(409, "Không còn mục nào cần giao lại."); return; }
    targets.forEach((i) => { i[stage] = { ...i[stage], status: "doing", note: undefined }; });
    supersedeClipOrders(projectId, "Đã giao lại.", (pl) => pl.slot === stage);
    saveClipPlan(projectId, parts, plan);
    fileClipOrder(project, parts, plan, stage, targets.map((i) => i.n));
    reply();
    return;
  }
  const slot: ClipSlotName = body.slot === "frame" ? "frame" : "clip";
  const name = slot === "frame" ? "khung hình" : "clip";
  if (slot === "frame" && plan.status !== "frames") { refuse(409, "Khung hình đã khóa. Muốn đổi hình thì từ chối đúng clip đó."); return; }
  if (body.action === "reject") {
    const item = plan.items.find((i) => i.n === Number(body.n));
    const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 2000) : "";
    if (!item) { refuse(404, `Không có ${name} này.`); return; }
    if (!reason) { refuse(400, "Cần ghi lý do từ chối — agent chỉ sửa theo đúng lý do này."); return; }
    if (item[slot].status !== "review" && item[slot].status !== "done") { refuse(409, `Chỉ từ chối được ${name} đã nộp.`); return; }
    item[slot] = { ...item[slot], status: "doing", reason };
    if (slot === "clip") plan.status = "clips";
    saveClipPlan(projectId, parts, plan);
    fileClipOrder(project, parts, plan, slot, [item.n], reason);
    reply();
    return;
  }
  const picked = plan.items.filter((i) => i[slot].status === "review" && (body.n === "all" || i.n === Number(body.n)));
  if (body.action !== "approve" || !picked.length) { refuse(409, `Không có ${name} nào đang chờ duyệt.`); return; }
  picked.forEach((i) => { i[slot] = { ...i[slot], status: "done", reason: undefined }; });
  const allDone = plan.items.every((i) => i[slot].status === "done");
  if (allDone && slot === "frame") { plan.status = "clips"; plan.items.forEach((i) => { i.clip = { ...i.clip, status: "doing" }; }); }
  if (allDone && slot === "clip") plan.status = "ready";
  saveClipPlan(projectId, parts, plan);
  if (allDone && slot === "frame") fileClipOrder(project, parts, plan, "clip", plan.items.map((i) => i.n));
  if (allDone && slot === "clip") assembleClipPlanIfReady(projectId);
  reply();
}

/** Tự ghép voice + video (chốt 2026-12-10): AFF mặc định bật — exe tạo
 *  voice thành công thì server tự filed lệnh cho Muse ghép voice vào
 *  video (kèm nhạc/SFX), không chờ chủ bấm giao việc lại. Toggle tắt
 *  trên thẻ AFF (parts_json.autoAssemble.enabled=false) hoặc phần Video
 *  đặt "off" thì không giao. Chống trùng: cùng voice asset/job đã có
 *  lệnh assemble đang pending thì không tạo lệnh thứ hai. */
function maybeAutoAssembleAfterVoice(projectId: string, voiceAssetId?: string, voiceJobId?: string) {
  try {
    const project = getProject(projectId);
    if (!project || project.mode !== "affiliate") return;
    let parts: Record<string, unknown> = {};
    try { parts = project.parts_json ? JSON.parse(project.parts_json) as Record<string, unknown> : {}; } catch { parts = {}; }
    if (pausedParts(parts).includes("video")) return;
    if (clipModeOf(parts).enabled) { clipPlanAfterVoice(projectId); return; }
    const aa = parts.autoAssemble;
    const enabled = aa === undefined ? true
      : typeof aa === "boolean" ? aa
      : (aa as Record<string, unknown>)?.enabled !== false;
    if (!enabled || projectWorkConfig(parts, project.mode).video === "off") return;
    orderAffVideo(project, parts, voiceAssetId, voiceJobId);
  } catch (error) {
    console.error("Auto-assemble order failed:", error instanceof Error ? error.message : String(error));
  }
}

/** AFF "Một video liền": video cần voice trước (trừ khi dự án bỏ qua voice). */
function affVideoWaits(project: ProjectRecord, parts: Record<string, unknown>): boolean {
  if (project.mode !== "affiliate" || clipModeOf(parts).enabled || projectWorkConfig(parts, project.mode).voice === "off") return false;
  const status = (parts.voice as { status?: string } | undefined)?.status;
  return !(status === "done" || status === "review" || (!status && newestVoiceover(project.id)));
}

/** AFF "Một video liền": đã có voice, giao agent đã chọn làm video với voice đó. */
function orderAffVideo(project: ProjectRecord, parts: Record<string, unknown>, voiceAssetId?: string, voiceJobId?: string): { request?: ReturnType<typeof createClaudeRequest>; blocked?: string } {
  const projectId = project.id, cfg = projectWorkConfig(parts, project.mode);
  const pendingForProject = listClaudeRequests(project.owner_email, "story_production")
    .filter((r) => r.status === "pending")
    .map((r) => {
      try { return { r, pl: JSON.parse(r.payload_json || "{}") as Record<string, unknown> }; } catch { return { r, pl: {} as Record<string, unknown> }; }
    })
    .filter(({ pl }) => pl.projectId === projectId);
  const pendingAssembles = pendingForProject.filter(({ pl }) => pl.autoAssembleAfterVoice === true && pl.assembleOnly === true);
  const dupe = pendingAssembles.find(({ pl }) =>
    (voiceAssetId && pl.voiceAssetId === voiceAssetId) || (voiceJobId && pl.voiceJobId === voiceJobId));
  if (dupe) return { request: dupe.r };
  // Voice tạo lại: lệnh ghép cũ (voice cũ) còn chờ thì đóng lại, chỉ giữ
  // lệnh ghép theo voice mới nhất — Muse không ghép hai lần.
  for (const { r } of pendingAssembles) {
    updateClaudeRequest(r.id, { status: "failed", result_note: "Đã thay bằng lệnh ghép mới (voice được tạo lại)." });
  }
  // Lệnh giao việc chính còn đang làm Video: lệnh ghép phải chờ video gốc
  // của lệnh đó rồi mới ghép (không ghép lên video cũ / chưa có video).
  const mainVideoRequest = pendingForProject.find(({ pl }) => pl.assembleOnly !== true
    && (pl.parts as Record<string, unknown> | undefined)?.video === "Muse");
  const cc = (parts.characterConfig && typeof parts.characterConfig === "object" ? parts.characterConfig : {}) as Record<string, unknown>;
  const product = project.product_id ? getProduct(project.owner_email, project.product_id) : undefined;
  const durationSec = Number(project.target_duration_sec) || 30;
  const voiceSpeed = Number(project.voice_speed) || 1;
  const worker = isAgentValue(cfg.video) ? cfg.video : "Muse";
  const blocked = assertAgentUsable(project.owner_email, worker) ?? (isOtherAgent(worker) ? newOrdersBlocked() : null);
  if (blocked) {
    const was = (parts.video && typeof parts.video === "object" ? parts.video : {}) as Record<string, unknown>;
    parts.video = { ...was, status: "error", note: `Voice xong nhưng chưa giao làm video được: ${blocked}`, updatedAt: new Date().toISOString() };
    updateProjectParts(projectId, JSON.stringify(parts));
    emitDesktopDataChanged();
    return { blocked };
  }
  const request = createClaudeRequest({
    ownerEmail: project.owner_email,
    kind: "story_production",
    payload: {
      ...agentIdOf(worker),
      projectId,
      mode: "affiliate",
      title: project.title || project.topic || "",
      // Completion gate đọc payload.parts: lệnh này chỉ nợ phần Video.
      parts: { ...cfg, script: "off", illustrations: "off", thumbnail: "off", metadata: "off", video: "Muse" },
      assembleOnly: true,
      autoAssembleAfterVoice: true,
      voiceAssetId: voiceAssetId || null,
      voiceJobId: voiceJobId || null,
      aspectRatio: project.aspect_ratio || "9:16",
      targetDurationSec: durationSec,
      durationSec,
      voiceSpeed,
      targetWords: targetVoiceWords(durationSec, voiceSpeed, project.voice_id),
      productId: project.product_id || null,
      productName: product?.product_name || project.title || "",
      keyPoints: product?.key_points || "",
      originalUrl: product?.original_url || "",
      platform: project.platform || "generic",
      prompt: project.topic || "",
      style: typeof parts.style === "string" ? parts.style : "",
      character: typeof cc.character === "string" && cc.character.trim() ? cc.character : "Ômaichi",
      outfit: typeof cc.outfit === "string" ? cc.outfit : "",
      outfitAuto: !(typeof cc.outfit === "string" && cc.outfit.trim()),
      characterRule: "Nhân vật cố định mặt/tóc/dáng theo ảnh tham chiếu; trang phục trống thì tự chọn hợp sản phẩm/bối cảnh, có ghi thì làm đúng ghi chú. Sản phẩm giữ đúng ngoại hình ảnh gốc, quay như điện thoại thật.",
      videoNote: "Voice exe đã tạo xong. Bạn làm video từ ảnh/video sản phẩm, ghép voice này vào, kèm nhạc nền + âm thanh phụ (SFX/tiếng môi trường) khớp cảnh, rồi giao video final vào hàng Video của dự án."
        + (mainVideoRequest ? ` Lệnh ${mainVideoRequest.r.id} còn đang làm video gốc: làm xong video của lệnh đó trước, rồi mới ghép voice này vào.` : ""),
      waitForRequestId: mainVideoRequest?.r.id ?? null,
      // Gate đóng lệnh chỉ nhận video giao SAU khi lệnh này tạo ra.
      requireFreshVideo: true,
    },
  });
  const prevVideo = (parts.video && typeof parts.video === "object" ? parts.video : {}) as Record<string, unknown>;
  parts.video = { ...prevVideo, status: "doing", ...NO_PROGRESS, approvedAt: null, note: `Có voice, đã giao ${agentName(worker)} làm video`, provider: worker, requestId: request.id, updatedAt: new Date().toISOString() };
  parts.workConfig = cfg; // dự án cũ còn ghi "exe": nhật ký và nút Tiếp tục đọc theo người làm thật
  updateProjectParts(projectId, JSON.stringify(parts));
  try {
    createNotification({
      ownerEmail: project.owner_email,
      kind: "auto_assemble",
      title: noticeTitle(agentName(worker), "Làm video", "Đã giao việc"),
      body: noticeBody(project.title || project.topic || "Dự án AFF", mainVideoRequest ? `${agentName(worker)} làm xong video gốc rồi sẽ ghép voice vào.` : "Làm video với voice đã có, kèm nhạc nền và âm thanh phụ."),
      linkPage: "project",
      linkId: projectId,
      dedupeKey: `auto-assemble:${request.id}`,
    });
  } catch (error) {
    console.error("Notification create failed (auto-assemble):", error instanceof Error ? error.message : String(error));
  }
  emitDesktopDataChanged();
  emitNotificationsChanged();
  console.log(`[auto-assemble] project=${projectId} có voice -> đã giao ${worker} làm video, request=${request.id}`);
  return { request };
}

const autoVideoOf = (parts: Record<string, unknown>) => (parts.video as { auto?: AutoVideoState } | undefined)?.auto;
function setAutoVideo(projectId: string, auto: AutoVideoState | undefined, note?: string) {
  const project = getProject(projectId);
  if (!project) return;
  const parts = readProjectParts(project);
  const { auto: _old, ...video } = (parts.video && typeof parts.video === "object" ? parts.video : {}) as Record<string, unknown>;
  parts.video = { ...video, ...(auto ? { auto } : {}), ...(note ? { note } : {}) };
  updateProjectParts(projectId, JSON.stringify(parts));
}
/** The owner exports by hand: from now on this video is theirs. */
function forgetAutoVideo(projectId: string) {
  const project = getProject(projectId);
  if (project && autoVideoOf(readProjectParts(project))) setAutoVideo(projectId, undefined);
}

/* ===== Voice in other languages (owner 2026-12-27) =====
 * One separate video per language on the pictures of the Vietnamese one:
 * words translated -> owner approves them -> this PC reads and joins. */
interface LangJob { projectId: string; lang: string; step: string; progress: number; stopped: boolean }
let langJob: LangJob | null = null;

function setLangRun(projectId: string, lang: string, change: (run: LangRun) => LangRun) {
  const project = getProject(projectId);
  if (!project) return;
  const parts = readProjectParts(project), plan = readVoiceLangs(parts);
  parts.voiceLangs = { ...plan, runs: { ...plan.runs, [lang]: change(plan.runs[lang] ?? {}) } };
  updateProjectParts(projectId, JSON.stringify(parts));
  emitDesktopDataChanged();
}
const partStatus = (parts: Record<string, unknown>, key: string) => (parts[key] as { status?: string } | undefined)?.status;
/** Why the words cannot be translated yet: they are final once the voice is made. */
const wordsNotReady = (project: ProjectRecord, parts: Record<string, unknown>) =>
  partStatus(parts, "voice") !== "done" || !newestVoiceover(project.id) ? "Chờ voice tiếng Việt xong rồi mới dịch" : null;
/** Why this PC cannot start on an approved language yet. */
function langBlocked(project: ProjectRecord, parts: Record<string, unknown>): string | null {
  if (DISABLE_WEB_RENDER) return "Chỉ app trên máy tính làm được";
  if (pausedParts(parts).some((key) => ["script", "illustrations", "voice", "video"].includes(key))) return "Phần tranh, voice hoặc video đang tạm dừng";
  if (storyVisualsOf(project.id, parts)?.missing.length !== 0) return "Chờ đủ hình từng cảnh";
  if (sanitizeWorkConfig(parts.workConfig, project.mode).video !== "off" && partStatus(parts, "video") !== "done") return "Chờ bản tiếng Việt xong";
  const voice = newestVoiceover(project.id);
  if (!voice?.local_path || !existsSync(voice.local_path)) return "Chỉ chạy trên máy đã tạo voice tiếng Việt";
  return null;
}
/** Same key = the finished video still shows what the project holds now. */
function langVideoKey(project: ProjectRecord, parts: Record<string, unknown>, words: string, voices: string[]): string {
  const music = listAssets(project.id).find((a) => a.type === "audio" && !a.file_name.startsWith("voiceover-"))?.id ?? "";
  return createHash("sha1").update(JSON.stringify([words, voices, [...storyVisualAssetIds(parts)].map(String).sort(), parts.motionMode ?? "", parts.imageMotion ?? "", parts.sceneTransition ?? "", cleanSubtitleMode(parts.subtitleMode) === "none", project.aspect_ratio, music])).digest("hex").slice(0, 16);
}
function langVoices(project: ProjectRecord, picked: string): string[] {
  const first = foreignVoice(picked, findVoiceOption(project.voice_id).gender);
  return project.voice_2_id ? [first, secondForeignVoice(first, findVoiceOption(project.voice_2_id).gender)] : [first];
}

/** Asked once per set of words, so a refused or failed order is not sent again by itself. */
const voiceWordsAsked = new Set<string>();
async function orderVoiceWords(project: ProjectRecord, langs: string[], again = false): Promise<string | null> {
  const { worker } = readSubtitlePlan(getUserSettings(project.owner_email).subtitle_plan);
  const scenes = listScenes(project.id).map((s) => ({ text: s.voice_text }));
  const key = `${project.id}|${worker}|${langs.join()}|${wordsKey(scenes.map((s) => s.text))}`;
  if (!again && voiceWordsAsked.has(key)) return null;
  if (worker !== "gemini") {
    const blocked = assertAgentUsable(project.owner_email, worker) ?? subtitleOrdersBlocked();
    if (blocked) return blocked;
  }
  voiceWordsAsked.add(key);
  if (worker === "gemini") {
    for (const lang of langs) await translateLines(voiceStore(project.id), lang, scenes.map((s) => s.text), { gemini: true, name: "Gemini", voice: true });
    emitDesktopDataChanged();
    return null;
  }
  const last = subtitleOrders(project, true)[0];
  const sameWords = last && langs.every((l) => last.payload.langs?.includes(l)) && scenes.every((s) => !s.text.trim() || last.payload.lines?.includes(s.text.replace(/\s+/g, " ").trim()));
  if (!again && sameWords) return null; // asked before this start
  await orderTranslations(project, worker, langs, scenes, true);
  return null;
}

let langsChecking = false;
/** Has missing words translated, then makes one approved language at a time, never next to another job. */
async function runVoiceLangs() {
  if (DISABLE_WEB_RENDER || langsChecking) return;
  langsChecking = true;
  try {
    for (const project of listStoriesWithVoiceLangs()) {
      const parts = readProjectParts(project), plan = readVoiceLangs(parts);
      if (wordsNotReady(project, parts)) continue;
      const voice = newestVoiceover(project.id);
      const mine = Boolean(voice?.local_path && existsSync(voice.local_path)); // one machine asks and makes
      const fresh = plan.langs.filter((lang) => !plan.runs[lang]?.approved && !plan.runs[lang]?.done);
      if (mine && fresh.length && !pausedParts(parts).some((key) => key === "script" || key === "voice")) await orderVoiceWords(project, fresh).catch((error) => console.error("[voice-langs]", project.id, error instanceof Error ? error.message : String(error)));
      if (langJob || hasActiveRenderJob() || langBlocked(project, parts)) continue;
      for (const lang of plan.langs) {
        const run = plan.runs[lang] ?? {};
        if (!wantsRun(run)) continue;
        if (run.state === "doing" && (run.tries ?? 0) >= AUTO_VIDEO_MAX_CUT_OFF) {
          setLangRun(project.id, lang, (r) => ({ ...r, state: "error", note: "Bị ngắt nhiều lần vì app hoặc máy tắt giữa chừng. Bấm Làm lại, phần đã xong vẫn được giữ." }));
          continue;
        }
        const texts = listScenes(project.id).map((s) => s.voice_text);
        if ((await missingLines(voiceStore(project.id), lang, texts)).length) continue;
        const words = await translateLines(voiceStore(project.id), lang, texts, { gemini: false, name: "" });
        if (run.approved !== wordsKey(words) || langJob || hasActiveRenderJob()) continue;
        void makeLangVideo(project.id, lang, words);
        break;
      }
    }
  } catch (error) {
    console.error("Voice languages failed:", error instanceof Error ? error.message : String(error));
  } finally { langsChecking = false; }
}

async function makeLangVideo(projectId: string, lang: string, words: string[]) {
  const job: LangJob = langJob = { projectId, lang, step: "Chuẩn bị", progress: 0, stopped: false };
  const now = () => new Date().toISOString();
  setLangRun(projectId, lang, (run) => ({ ...run, state: "doing", note: "", at: now(), tries: (run.tries ?? 0) + 1 }));
  try {
    const project = getProject(projectId);
    if (!project) return;
    const title = project.title || project.topic || "Dự án";
    const made = await writeProjectScriptFromScenes(projectId, langFolder(lang, projectId));
    const parts = readProjectParts(project), voices = langVoices(project, readVoiceLangs(parts).voice);
    const key = langVideoKey(project, parts, wordsKey(words), voices);
    const script = JSON.parse(await readFile(made.scriptPath, "utf8")) as { voice: unknown; voice2: unknown; scenes: Array<{ id: string; voiceText: string }> };
    if (script.scenes.length !== words.length) throw new Error("Kịch bản vừa đổi. Xem lại bản dịch rồi duyệt lại.");
    const sourceText = Object.fromEntries(script.scenes.map((s) => [s.id, s.voiceText]));
    script.scenes.forEach((s, i) => { s.voiceText = words[i]; });
    script.voice = { provider: "supertonic", name: voices[0], speed: 1, pitch: 0, volume: 100 };
    script.voice2 = voices[1] ? { provider: "supertonic", name: voices[1], speed: 1 } : null;
    await writeFile(made.scriptPath, JSON.stringify(script, null, 2), "utf8");
    const { subtitleMode, inputs } = await videoInputs(projectId);
    // Stopped by the owner, or the project was put in the trash meanwhile.
    const stopped = () => job.stopped || !getUserProject(project.owner_email, projectId);
    await runTemplatePipeline(made.scriptPath, {
      ...inputs, lang, sourceText, stopped,
      burnSubtitles: subtitleMode !== "none",
      shortSide: exportShortSide(project.owner_email, undefined),
      onProgress: (step, progress) => { job.step = step; job.progress = Math.max(job.progress, Math.min(99, Math.round(progress))); },
    });
    if (stopped()) throw new Error("Đã dừng");
    const video = resultPaths(made.outputDir).video, sec = await getDurationSec(video);
    const root = getUserSettings(project.owner_email).save_root?.trim();
    if (root) { // next to the Vietnamese one in the owner's own folder
      const dir = resolve(root, sanitizeFileName(project.owner_email.replace("@", "_at_")), projectId);
      await mkdir(dir, { recursive: true });
      await copyFile(video, join(dir, `video-${lang}.mp4`)).catch((error) => console.error("[voice-langs] copy:", error));
      await copyFile(resultPaths(made.outputDir).subtitle, join(dir, `subtitle-${lang}.srt`)).catch(() => undefined);
    }
    setLangRun(projectId, lang, ({ approved }) => ({ approved, done: { key, at: now(), sec: Math.round(sec), path: video } }));
    createNotification({
      ownerEmail: project.owner_email, kind: "auto_assemble", title: noticeTitle("Exe", `Video ${langName(lang)}`, "Đã xong"),
      body: noticeBody(title, "Bản tiếng Việt giữ nguyên."), linkPage: "project", linkId: projectId, dedupeKey: `voice-lang:${projectId}:${lang}:${now()}`,
    });
    emitNotificationsChanged();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!job.stopped) console.error(`[voice-langs] ${projectId} ${lang}:`, message);
    setLangRun(projectId, lang, (run) => ({ ...run, state: job.stopped ? "stopped" : "error", note: job.stopped ? "" : friendlyJobError(message) ?? "", at: now() }));
  } finally {
    langJob = null;
    emitDesktopDataChanged();
    setTimeout(() => void runVoiceLangs(), 1000);
  }
}

/** /api/projects/:id/voice-langs            GET  = every chosen language and where it stands
 *  /api/projects/:id/voice-langs/:lang      GET  = its words scene by scene (?file=video|srt = the file)
 *                                           POST { action: approve | save | order | redo | stop | folder } */
async function handleVoiceLangs(req: IncomingMessage, res: ServerResponse, project: ProjectRecord, lang: string | undefined, query: URLSearchParams) {
  const store = voiceStore(project.id);
  const read = () => {
    const now = getProject(project.id) ?? project, parts = readProjectParts(now);
    return { now, parts, plan: readVoiceLangs(parts), texts: listScenes(project.id).map((s) => s.voice_text) };
  };
  const wordsOf = async (code: string, texts: string[]) => {
    const missing = (await missingLines(store, code, texts)).length;
    return { missing, words: missing ? "" : wordsKey(await translateLines(store, code, texts, { gemini: false, name: "" })) };
  };
  const state = async () => {
    const { now, parts, plan, texts } = read();
    const wait = texts.length ? wordsNotReady(now, parts) : "Chưa có kịch bản", block = langBlocked(now, parts), order = subtitleOrders(now, true)[0];
    const total = new Set(texts.map((t) => t.replace(/\s+/g, " ").trim()).filter(Boolean)).size;
    const { worker } = readSubtitlePlan(getUserSettings(now.owner_email).subtitle_plan);
    return {
      ok: true, voice: plan.voice, worker,
      langs: await Promise.all(plan.langs.map(async (code) => {
        const run = plan.runs[code] ?? {}, live = langJob?.projectId === now.id && langJob.lang === code ? langJob : null;
        const { missing, words } = texts.length ? await wordsOf(code, texts) : { missing: 1, words: "" };
        const status = langStatus({ ready: !wait, missing, words, key: langVideoKey(now, parts, words, langVoices(now, plan.voice)), run, live: Boolean(live) });
        const ordered = order?.payload.langs?.includes(code) ? order : null;
        const note = live ? live.step : status === "wait" ? wait : status === "queue" ? block ?? "Chờ tới lượt" : status === "error" ? run.note : status === "stopped" ? "Đã dừng, phần làm dở vẫn giữ"
          : status === "old" ? "Lời, tranh hoặc cài đặt đã đổi sau khi làm bản này" : status === "translate" ? (ordered?.request.status === "failed" ? ordered.request.result_note || "Chưa dịch được" : ordered ? `Đã dịch ${total - missing}/${total} cảnh` : "Chưa giao dịch") : "";
        return { code, status, note, progress: live?.progress ?? null, words: total > 0 && !missing, asked: ordered?.request.status === "pending", picked: Boolean(ordered?.payload.pickedAt), who: ordered?.payload.agentId ?? worker, done: run.done ? { at: run.done.at, sec: run.done.sec, here: existsSync(run.done.path) } : null };
      })),
    };
  };
  if (!lang) { sendJson(res, 200, await state()); return; }
  if (!isVoiceLang(lang)) { sendJson(res, 400, { error: "Máy này chưa tạo được voice tiếng đó." }); return; }
  const { plan, texts, parts } = read(), run = plan.runs[lang] ?? {};
  if (req.method === "GET" || req.method === "HEAD") {
    const file = query.get("file");
    if (file) {
      const path = run.done?.path, base = resolve("output", langFolder(lang, project.id));
      if (!path || dirname(resolve(path)) !== base || !existsSync(path)) { sendJson(res, 404, { error: "Video này nằm trên máy đã làm ra nó, máy này không có." }); return; }
      const name = `${sanitizeFileName(project.title || "video")} (${langLabel(lang)})`;
      await sendFileByPath(req, res, file === "srt" ? resultPaths(base).subtitle : path, req.method === "HEAD", [base], query.get("download") === "1" ? `${name}.${file === "srt" ? "srt" : "mp4"}` : undefined);
      return;
    }
    const missing = new Set(await missingLines(store, lang, texts));
    const known = texts.filter((t) => !missing.has(t.replace(/\s+/g, " ").trim()));
    const done = await translateLines(store, lang, known, { gemini: false, name: "" });
    const to = new Map(known.map((t, i) => [t, done[i]]));
    sendJson(res, 200, { ok: true, lines: texts.map((from, i) => ({ i: i + 1, from, to: to.get(from) ?? "" })) });
    return;
  }
  if (req.method !== "POST") { sendJson(res, 405, { error: "Method not allowed" }); return; }
  const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>, action = body.action;
  if (!plan.langs.includes(lang)) { sendJson(res, 400, { error: "Tiếng này chưa được chọn cho dự án." }); return; }
  if (DISABLE_WEB_RENDER && action !== "save") { sendJson(res, 409, { error: "Phần này chỉ làm được trên app máy tính." }); return; }
  if (action === "stop") {
    if (langJob?.projectId === project.id && langJob.lang === lang) langJob.stopped = true;
    else setLangRun(project.id, lang, (r) => ({ ...r, state: "stopped" }));
  } else if (action === "folder") {
    const base = resolve("output", langFolder(lang, project.id));
    if (!existsSync(base)) { sendJson(res, 404, { error: "Máy này không có thư mục của bản đó." }); return; }
    spawn("explorer.exe", [base], { detached: true, stdio: "ignore" }).unref();
  } else if (action === "order") {
    const why = wordsNotReady(project, parts);
    if (why) { sendJson(res, 409, { error: why }); return; }
    try {
      const blocked = await orderVoiceWords(project, [lang], true);
      if (blocked) { sendJson(res, 409, { error: blocked }); return; }
    } catch (error) { sendJson(res, 502, { error: error instanceof Error ? error.message : String(error) }); return; }
  } else if (action === "save" || action === "approve" || action === "redo") {
    if (langJob?.projectId === project.id && langJob.lang === lang) { sendJson(res, 409, { error: "Tiếng này đang làm. Bấm Dừng trước rồi sửa." }); return; }
    if (Array.isArray(body.lines)) {
      const pairs = (body.lines as Array<{ i?: unknown; to?: unknown }>).flatMap((l) => {
        const from = texts[Number(l?.i) - 1], to = typeof l?.to === "string" ? l.to.trim().slice(0, 3000) : "";
        return from?.trim() && to ? [{ from, to }] : [];
      });
      if (pairs.length) await saveTranslations(store, lang, pairs);
    }
    if (action !== "save") {
      const { missing, words } = await wordsOf(lang, texts);
      if (missing) { sendJson(res, 409, { error: `Còn ${missing} cảnh chưa có bản dịch.` }); return; }
      if (action === "redo" && run.approved !== words) { sendJson(res, 409, { error: "Lời đã đổi, xem và duyệt bản dịch trước." }); return; }
      const asKey = langVideoKey(project, parts, words, langVoices(project, plan.voice));
      // The very same words approved again: the finished video is still right.
      if (action === "approve" && run.done?.key === asKey) setLangRun(project.id, lang, ({ done }) => ({ approved: words, done }));
      else setLangRun(project.id, lang, ({ done }) => ({ approved: words, ...(done ? { done } : {}), state: "want" }));
    }
  } else { sendJson(res, 400, { error: "Không rõ việc cần làm." }); return; }
  await runVoiceLangs();
  sendJson(res, 200, await state());
}

let autoStoryChecking = false;
/** Story, "Ghép video: Exe": once the voice is made and every scene has its
 *  picture or clip, the exe holding the scene voices joins them by itself.
 *  One project at a time, never next to another voice/video job. */
async function autoJoinStories() {
  if (DISABLE_WEB_RENDER || autoStoryChecking || drawingFor || langJob || hasActiveRenderJob()) return;
  autoStoryChecking = true;
  try {
    for (const listed of listStoriesForExeVideo()) {
      const listedParts = readProjectParts(listed);
      const statusOf = (key: string) => (listedParts[key] as { status?: string } | undefined)?.status;
      if (statusOf("illustrations") !== "done" || statusOf("voice") !== "done" || statusOf("script") === "review") continue;
      if (pausedParts(listedParts).some((key) => key === "video" || key === "script")) continue;
      if (sanitizeWorkConfig(listedParts.workConfig, listed.mode).video !== "exe" || clipModeOf(listedParts).enabled) continue;
      const voice = newestVoiceover(listed.id);
      if (!voice || storyVisualsOf(listed.id, listedParts)?.missing.length !== 0) continue;
      const key = createHash("sha1").update([voice.id, ...[...storyVisualAssetIds(listedParts)].map(String).sort()].join("|")).digest("hex").slice(0, 16);
      const video = (listedParts.video ?? {}) as { status?: string; approvedAt?: string };
      // "done" by the exe itself still follows a new voice; the owner's approval ends it.
      const videoStatus = video.status === "done" && !video.approvedAt && autoVideoOf(listedParts) ? "waiting" : video.status;
      const known = { key, voiceId: voice.id, videoStatus, hasOutput: Boolean(listed.output_path), auto: autoVideoOf(listedParts) };
      if (autoVideoGaveUp(key, video.status, known.auto)) setProjectPartAuto(listed.id, "video", "error", "Ghép bị ngắt nhiều lần vì app hoặc máy tắt giữa chừng. Bấm ↻ Làm lại để ghép tiếp, phần đã xong vẫn được giữ.");
      if (autoVideoStep({ ...known, missingVoices: 0 }) === "wait") continue;
      if (getLatestJobForProject(listed.id)?.status === "cancelled") continue; // the owner stopped it
      // Only the machine that made this voice still has it scene by scene.
      const folder = [voice.local_path ? basename(dirname(voice.local_path)) : "", `${toSlug(listed.title || listed.topic || "video")}-${listed.id}`]
        .find((name) => name && existsSync(resolve("output", name, "voice")));
      if (!folder || !voice.local_path || !existsSync(voice.local_path)) continue;
      // A video that prints a second language waits while an agent is translating.
      const second = secondLang(cleanSubtitleMode(listedParts.subtitleMode));
      if (second && subtitleOrders(listed)[0]?.request.status === "pending" && (await missingLines(listed.id, second, projectCues(listed.id).map((c) => c.text))).length) continue;
      await pullProjectScenes(listed.id);
      const missingVoices = pipelineSceneIds(listScenes(listed.id).map((s) => s.scene_key)).filter((id) => !existsSync(resolve("output", folder, "voice", `scene-${id}.mp3`))).length;
      const step = autoVideoStep({ ...known, missingVoices });
      if (step === "wait" || hasActiveRenderJob()) continue;
      const tries = known.auto?.key === key && video.status !== "todo" ? (known.auto.tries ?? 0) + 1 : 1;
      const job = createRenderJob(listed.id);
      if (step === "voice") {
        setAutoVideo(listed.id, { ...known.auto, voiceFixedFor: voice.id }, `Đọc bù ${missingVoices} cảnh rồi tự ghép`);
        startAudioJob(listed.id, job.id, folder);
      } else {
        setAutoVideo(listed.id, { key, tries });
        startRenderJob(listed.id, job.id, folder, true);
      }
      console.log(`[auto-story] project=${listed.id} ${step} job=${job.id} try=${tries}`);
      createNotification({
        ownerEmail: listed.owner_email, kind: "auto_assemble",
        title: noticeTitle("Exe", step === "voice" ? "Đọc bù voice" : "Ghép video", "Đang làm"),
        body: noticeBody(listed.title || listed.topic || "Dự án", step === "voice" ? `Đọc bù ${missingVoices} cảnh, xong sẽ tự ghép video.` : "Đủ voice và hình từng cảnh, exe tự ghép."),
        linkPage: "project", linkId: listed.id, dedupeKey: `auto-story:${job.id}`,
      });
      emitDesktopDataChanged();
      emitNotificationsChanged();
      return;
    }
  } catch (error) {
    console.error("Auto story video failed:", error instanceof Error ? error.message : String(error));
  } finally { autoStoryChecking = false; }
}

/* ===== Tranh cảnh do máy này vẽ (chủ chốt 2026-12-27) =====
 * Chọn "Máy này" ở dòng Tranh cảnh: vẽ dàn nhân vật → chủ duyệt → vẽ từng cảnh
 * từ đúng ảnh mẫu đó. Trạng thái nằm ở parts_json.illustrations: cast (dàn nhân
 * vật), redo (cảnh chủ muốn vẽ lại), machine (máy đang vẽ). Mỗi lúc một dự án,
 * và nhường máy khi có voice hoặc video đang chạy vì dùng chung card. */
interface CastRow extends CastPerson { id: string; state: "draw" | "ok"; seed: number; photo?: boolean; why?: string; assetId?: string; fileName?: string; mimeType?: string; filePath?: string }
interface CastState { status: "draw" | "review" | "ok"; style: string | null; people: CastRow[] }
type DrawRec = Record<string, unknown>;
const DRAWN_DIR = "ve-tranh";
const CAST_MAX = 20;
let drawingFor: string | null = null;
const castOf = (rec: DrawRec): CastState | undefined => { const c = rec.cast as CastState | undefined; return c && Array.isArray(c.people) ? c : undefined; };
const waitsForCast = (rec: DrawRec) => rec.provider === "exe" && castOf(rec)?.status === "review";
const redoOf = (rec: DrawRec) => (Array.isArray(rec.redo) ? rec.redo : []) as Array<{ n: number; seed?: number }>;
/** Mô tả cảnh chủ đã sửa lúc vẽ lại. Kịch bản đổi cảnh đó thì bản sửa cũ hết hiệu lực. */
const sceneEditsOf = (rec: DrawRec) => (rec.sceneEdits && typeof rec.sceneEdits === "object" ? rec.sceneEdits : {}) as Record<string, { text: string; of: string }>;
const doubtsOf = (rec: DrawRec) => (rec.doubts && typeof rec.doubts === "object" ? rec.doubts : {}) as Record<string, string | undefined>;
const visualKey = (visual: string) => createHash("sha1").update(visual).digest("hex").slice(0, 12);
const drawnVisuals = (projectId: string, rec: DrawRec) => listScenes(projectId).map((s, i) => {
  const visual = s.visual_query || s.voice_text, own = sceneEditsOf(rec)[i + 1];
  return own && own.of === visualKey(visual) ? own.text : visual;
});
const drawsHere = (parts: Record<string, unknown>, mode?: string) => mode !== "affiliate" && sanitizeWorkConfig(parts.workConfig, mode).illustrations === "exe";
const drawingRec = (parts: Record<string, unknown>) => (parts.illustrations && typeof parts.illustrations === "object" ? parts.illustrations : {}) as DrawRec;

/** Sửa phần Tranh cảnh trên bản mới nhất, để không đè việc khác vừa lưu. */
function patchDrawing(projectId: string, change: (rec: DrawRec) => DrawRec): ProjectRecord | undefined {
  const project = getProject(projectId);
  if (!project) return undefined;
  const parts = readProjectParts(project);
  parts.illustrations = { ...change(drawingRec(parts)), updatedAt: new Date().toISOString() };
  const updated = updateProjectParts(projectId, JSON.stringify(parts));
  emitDesktopDataChanged();
  return updated;
}
const patchPerson = (projectId: string, id: string, change: Partial<CastRow>) => patchDrawing(projectId, (rec) => {
  const cast = castOf(rec);
  return cast ? { ...rec, cast: { ...cast, people: cast.people.map((p) => (p.id === id ? { ...p, ...change } : p)) } } : rec;
});
/** Đưa ảnh mẫu của một nhân vật vào kho. */
async function castAsset(project: ProjectRecord, id: string, path: string, mimeType: string) {
  const buffer = await readFile(path), fileName = `nhan-vat-${id}${extname(path)}`, category = "claude-illustrations";
  const filePath = isR2Configured() ? await uploadBufferToR2(buffer, r2Key(project.owner_email, project.id, category, fileName), mimeType) : path;
  return createAsset({ projectId: project.id, type: "image", fileName, mimeType, filePath, localPath: path, fileSize: buffer.length, category, storageClass: "project_asset" });
}
const castFields = (a: { id: string; file_name: string; mime_type: string; file_path: string }) => ({ state: "ok" as const, why: "", assetId: a.id, fileName: a.file_name, mimeType: a.mime_type, filePath: a.file_path });
async function storeCastFile(project: ProjectRecord, person: CastRow, path: string, mimeType: string, photo: boolean) {
  const asset = await castAsset(project, person.id, path, mimeType);
  dropPartAsset(person.assetId, asset);
  patchPerson(project.id, person.id, { ...castFields(asset), photo });
}
/** Ảnh mẫu trên máy này; máy khác duyệt thì tải từ kho về. */
async function castPicture(project: ProjectRecord, p: CastRow): Promise<string> {
  const local = p.assetId ? getAsset(p.assetId)?.local_path : null;
  if (local && existsSync(local)) return local;
  if (!p.filePath) throw new Error(`${p.name} chưa có ảnh mẫu`);
  return localFileForRender(project.owner_email, project.id, p.filePath, p.fileName ?? "nhan-vat.png");
}
/** Dàn nhân vật đọc từ kịch bản. Người giống hệt đã duyệt ở dự án khác thì lấy luôn ảnh mẫu đó, để cả bộ truyện cùng một mặt. */
async function newCast(project: ProjectRecord, parts: Record<string, unknown>, visuals: string[]): Promise<CastState> {
  const style = cleanImageStyle(parts.imageStyle), known = listProjects(project.owner_email).filter((p) => p.id !== project.id && p.parts_json?.includes('"cast":{'))
    .flatMap((p) => { const c = castOf(drawingRec(readProjectParts(p))); return c?.status === "ok" && c.style === style ? c.people.map((row) => ({ row, from: p })) : []; });
  const people: CastRow[] = [];
  for (const [i, person] of readCast(visuals).slice(0, CAST_MAX).entries()) {
    const row: CastRow = { ...person, id: `nv${i + 1}`, state: "draw", seed: 5 };
    const same = known.find((k) => k.row.name === person.name && k.row.look === person.look && k.row.assetId);
    if (same) try {
      const path = resolve(STORAGE_DIR, project.id, DRAWN_DIR, `${Date.now()}-${row.id}.png`);
      await mkdir(dirname(path), { recursive: true });
      await copyFile(await castPicture(same.from, same.row), path);
      Object.assign(row, castFields(await castAsset(project, row.id, path, "image/png")));
    } catch (error) { console.warn("[draw] không lấy được ảnh mẫu cũ:", error instanceof Error ? error.message : String(error)); }
    people.push(row);
  }
  return { status: "draw", style, people };
}

/** Vẽ tiếp dự án đang chờ. Gọi lúc nào cũng được: đang bận thì thôi. */
async function runDrawings(): Promise<void> {
  if (DISABLE_WEB_RENDER || drawingFor || langJob || hasActiveRenderJob()) return;
  const due = listProjectsWithPartsDoing().find((p) => {
    const parts = readProjectParts(p), rec = drawingRec(parts), script = (parts.script as { status?: string } | undefined)?.status;
    return rec.status === "doing" && rec.provider === "exe" && rec.machine === os.hostname() && drawsHere(parts, p.mode)
      && !["doing", "waiting", "review"].includes(String(script)) && listScenes(p.id).length > 0;
  });
  if (!due) return;
  drawingFor = due.id;
  let more = false;
  try { more = await drawStep(due); }
  catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    console.error("[draw]", due.id, why);
    patchDrawing(due.id, (rec) => (rec.status === "doing" ? { ...rec, ...NO_PROGRESS, status: "error", note: why.slice(0, 300) } : rec));
  } finally { drawingFor = null; }
  if (more) void runDrawings();
}
/** Một lượt: dàn nhân vật, hoặc mọi cảnh còn thiếu. true = còn việc làm ngay được. */
async function drawStep(project: ProjectRecord): Promise<boolean> {
  const projectId = project.id;
  await pullProjectScenes(projectId);
  const scenes = listScenes(projectId), dir = resolve(STORAGE_DIR, projectId, DRAWN_DIR);
  await mkdir(dir, { recursive: true });
  const now = () => { const p = getProject(projectId); return p ? drawingRec(readProjectParts(p)) : {}; };
  // Chủ tạm dừng, hoặc máy cần cho voice / video.
  const stopped = () => now().status !== "doing" || hasActiveRenderJob() || Boolean(langJob);
  const yielded = () => { if (now().status === "doing") patchDrawing(projectId, (rec) => ({ ...rec, progressNote: "nhường máy cho voice hoặc video, xong sẽ vẽ tiếp" })); return false; };
  const parts = readProjectParts(getProject(projectId) ?? project), style = drawStyle(cleanImageStyle(parts.imageStyle)), styleId = cleanImageStyle(parts.imageStyle);
  if (!castOf(now())) { const cast = await newCast(project, parts, scenes.map((s) => s.visual_query || s.voice_text)); patchDrawing(projectId, (rec) => ({ ...rec, cast })); }
  let cast = castOf(now())!;
  // Đổi kiểu hình thì ảnh mẫu cũng phải vẽ lại theo nét mới; ảnh chủ tự chọn thì giữ.
  if (cast.style !== styleId) {
    cast = { status: "draw", style: styleId, people: cast.people.map((p) => (p.photo ? p : { ...p, state: "draw" as const })) };
    patchDrawing(projectId, (rec) => ({ ...rec, cast }));
  }
  if (cast.status !== "ok") {
    const todo = cast.people.filter((p) => p.state === "draw");
    let done = 0;
    const tell = () => patchDrawing(projectId, (rec) => ({ ...rec, progress: null, etaSec: null, doneCount: done, totalCount: todo.length, progressNote: "đang vẽ dàn nhân vật" }));
    if (todo.length) {
      tell();
      const items: DrawItem[] = todo.map((p) => ({ id: p.id, text: castPrompt(p, style), refs: [], width: 1152, height: 1152, size: [1152, 1152], seed: p.seed, out: join(dir, `${Date.now()}-${p.id}.png`) }));
      const why = await runDrawing(items, style.coloured, dir, async (id, ok, reason) => {
        const row = castOf(now())?.people.find((p) => p.id === id), item = items.find((i) => i.id === id)!;
        if (!row) return;
        // Chủ vừa sửa lời tả trong lúc đang vẽ: bỏ bản này, lượt sau vẽ theo lời mới.
        if (ok && row.look === todo.find((p) => p.id === id)!.look && row.seed === item.seed) await storeCastFile(project, row, item.out, "image/png", false);
        else if (!ok) patchPerson(projectId, id, { state: "ok", why: reason || "Vẽ không được" });
        done += 1; tell();
      }, stopped);
      if (stopped()) return yielded();
      if (why) throw new Error(why);
      return true;
    }
    patchDrawing(projectId, (rec) => ({ ...rec, ...NO_PROGRESS, cast: { ...castOf(rec)!, status: "review" }, status: "review", note: cast.people.length ? "Dàn nhân vật chờ bạn duyệt" : "Kịch bản không ghi sẵn nhân vật nào" }));
    drawNotice(project, "Dàn nhân vật", "Chờ duyệt", cast.people.length ? `${cast.people.length} nhân vật đã vẽ, duyệt xong máy vẽ từng cảnh.` : "Kịch bản không ghi sẵn nhân vật. Thêm người hoặc duyệt để vẽ luôn.");
    return false;
  }
  const have = new Set(((now().files ?? []) as Array<{ fileName?: string }>).map((f) => sceneNumberOf(String(f.fileName ?? ""))));
  const redo = new Map(redoOf(now()).filter((x) => x.n >= 1 && x.n <= scenes.length).map((x) => [x.n, x]));
  const todo = scenes.map((_, i) => i + 1).filter((n) => redo.has(n) || !have.has(n));
  const people = cast.people.filter((p) => p.assetId), visuals = drawnVisuals(projectId, now()), plans = visuals.map((v) => scenePlan(v, people, style));
  // Chủ sửa một nhân vật giữa chừng: dừng cảnh để vẽ lại người đó và chờ duyệt.
  const castChanged = () => castOf(now())?.status !== "ok";
  const failed: number[] = [];
  let lastWhy = "";
  if (todo.length) {
    const rules = getUserSettings(project.owner_email).story_rules?.trim() || DEFAULT_STORY_RULES, mark = /chữ\s*["“]?K\b/i.test(rules);
    const target = cleanMotionMode(parts.motionMode) === "acting" ? storyVisualsOf(projectId, parts)?.motionTarget ?? 0 : 0;
    const acting = pickActing(scenes.map((s, i) => ({ visual: visuals[i], voice: s.voice_text })), plans, target);
    const pictures = new Map<string, string>();
    for (const p of new Set(todo.flatMap((n) => plans[n - 1].people))) pictures.set(p.name, await castPicture(project, p as CastRow));
    const size = drawSize(project.aspect_ratio || "16:9");
    const items: DrawItem[] = todo.map((n) => { const p = plans[n - 1]; return { id: String(n), text: p.text, refs: p.people.map((x) => pictures.get(x.name)!), ...size, seed: redo.get(n)?.seed ?? 77, out: join(dir, `${Date.now()}-canh-${String(n).padStart(3, "0")}.png`), labels: p.labels, mark, people: p.count > 1 ? p.count : 0, others: p.others }; });
    let done = 0;
    const from = Date.now(), all = scenes.length;
    const tell = (extra: (rec: DrawRec) => DrawRec = (rec) => rec) => patchDrawing(projectId, (rec) => {
      const left = todo.length - done, got = all - left;
      return { ...extra(rec), note: "", progress: Math.min(99, Math.floor((got * 100) / all)), doneCount: got, totalCount: all, progressNote: "", etaSec: done ? Math.round(((Date.now() - from) / 1000 / done) * left) : left * 20 };
    });
    tell();
    const why = await runDrawing(items, style.coloured, dir, async (id, ok, reason, heads) => {
      const n = Number(id), item = items.find((i) => i.id === id)!;
      if (!ok) { failed.push(n); lastWhy = reason; done += 1; tell(); return; }
      // Tranh cuối về đúng lúc chủ bấm Tạm dừng vẫn được lưu; phần đã hủy hoặc giao người khác thì bỏ.
      if (now().provider !== "exe") return;
      const stored = await storePartFile(project, "illustrations", `canh-${id.padStart(3, "0")}.png`, "image/png", await readFile(item.out), n, acting.get(n) ?? null, item.out);
      done += 1;
      // Thử hết lượt vẫn sai số người: vẫn lưu, nhưng đánh dấu để chủ xem lại.
      const doubt = item.people && heads !== undefined && heads !== item.people ? `Có vẻ ${heads} người, cần ${item.people}` : "";
      tell((rec) => ({ ...rec, doubts: { ...doubtsOf(rec), [n]: doubt || undefined }, files: stored.files, approvedAt: null, redoAt: null, redo: redoOf(rec).filter((x) => x.n !== n || x.seed !== redo.get(n)?.seed) }));
      linkStoryVisuals(projectId, readProjectParts(getProject(projectId) ?? project));
    }, () => stopped() || castChanged());
    if (stopped()) return yielded();
    if (castChanged()) return true;
    if (why) throw new Error(why);
    if (failed.length) throw new Error(`Cảnh ${failed.slice(0, 10).join(", ")} vẽ không được: ${lastWhy || "không rõ lý do"}. Bấm Vẽ tiếp để vẽ nốt.`);
    return true;
  }
  const unsure = Object.entries(doubtsOf(now())).filter(([, why]) => why).map(([n]) => n);
  const after = readProjectParts(getProject(projectId) ?? project), status = gatePartDone(after, "illustrations", "done");
  patchDrawing(projectId, (rec) => ({ ...rec, ...NO_PROGRESS, redo: [], status, note: `Máy vẽ đủ ${scenes.length} cảnh${status === "review" ? ", chờ bạn duyệt" : ""}` }));
  drawNotice(project, "Tranh cảnh", status === "review" ? "Chờ duyệt" : "Xong", `Đã có đủ ${scenes.length} tranh. ${unsure.length ? `Nên xem lại cảnh ${unsure.slice(0, 12).join(", ")}${unsure.length > 12 ? "…" : ""}.` : "Cảnh nào chưa ưng thì bấm Vẽ lại ở cảnh đó."}`);
  return true;
}
function drawNotice(project: ProjectRecord, what: string, result: string, text: string) {
  createNotification({ ownerEmail: project.owner_email, kind: result === "Xong" ? "claude_part_done" : "claude_part_review", title: noticeTitle("Exe", what, result), body: noticeBody(project.title || project.topic || "Dự án", text), linkPage: "project", linkId: project.id, dedupeKey: `draw:${project.id}:${what}:${Date.now()}` });
  emitNotificationsChanged();
}

/** Vẽ ngay nếu máy rảnh; đang bận thì ghi rõ đang chờ gì. Trả true = phải chờ. */
function kickDrawing(projectId: string): boolean {
  const wait = hasActiveRenderJob() || langJob ? "chờ voice hoặc video xong rồi vẽ" : drawingFor && drawingFor !== projectId ? "chờ vẽ xong dự án khác" : "";
  if (wait) patchDrawing(projectId, (rec) => (rec.status === "doing" ? { ...rec, progressNote: wait } : rec));
  void runDrawings();
  return Boolean(wait);
}

/** Dự án của chủ, khi máy này vẽ được; không thì trả lỗi bằng lời. */
async function drawingProject(req: IncomingMessage, res: ServerResponse, projectId: string): Promise<ProjectRecord | null> {
  const user = requireUser(req, res);
  if (!user) return null;
  const project = getUserProject(user.email, projectId);
  if (!project) { sendJson(res, 404, { error: "Project not found" }); return null; }
  if (DISABLE_WEB_RENDER) { sendJson(res, 409, { error: "Bản web không vẽ được. Mở app trên máy tính có bộ vẽ." }); return null; }
  if (!drawsHere(readProjectParts(project), project.mode)) { sendJson(res, 409, { error: "Dòng Tranh cảnh chưa chọn Máy này. Mở Setup video để chọn." }); return null; }
  const can = (await checkLocalMaker()).drawing;
  if (!can.ok) { sendJson(res, 409, { error: can.text }); return null; }
  return project;
}
/** POST /api/projects/:id/draw { action }: start | redo | person | add | remove */
async function handleDrawProject(req: IncomingMessage, res: ServerResponse, projectId: string) {
  const project = await drawingProject(req, res, projectId);
  if (!project) return;
  const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
  const rec = drawingRec(readProjectParts(project)), cast = castOf(rec), say = (v: unknown, cap: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, cap) : "");
  const refuse = (error: string) => sendJson(res, 409, { error });
  const begin = { ...NO_PROGRESS, status: "doing", provider: "exe", machine: os.hostname(), clipLimit: true, note: "" };
  if (rec.status === "cancelled" && pausedParts(readProjectParts(project)).includes("illustrations")) { refuse("Phần tranh đang tạm dừng. Bấm Tiếp tục trước."); return; }
  if (rec.status === "doing" && isAgentValue(rec.provider)) { refuse(`${agentName(rec.provider)} đang vẽ phần này. Bấm Tạm dừng, rồi Tiếp tục để máy này vẽ.`); return; }
  if (body.action === "start") {
    if (rec.status === "doing") { refuse("Máy đang vẽ dự án này rồi."); return; }
    // all: dự án đã có tranh của người khác, chủ muốn máy này vẽ mới hết. Tranh cũ giữ tới khi có tranh mới.
    const seed = 100 + (Date.now() % 1_000_000), redo = body.all === true ? listScenes(projectId).map((_, i) => ({ n: i + 1, seed })) : redoOf(rec);
    patchDrawing(projectId, (r) => ({ ...r, ...begin, approvedAt: null, redo, progressNote: "sắp bắt đầu" }));
  } else if (body.action === "redo") {
    if (cast?.status !== "ok") { refuse("Duyệt dàn nhân vật trước, rồi mới vẽ cảnh."); return; }
    const scenes = listScenes(projectId), total = scenes.length, wanted = body.all === true ? Array.from({ length: total }, (_, i) => i + 1) : (Array.isArray(body.scenes) ? body.scenes : []).map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= total);
    if (!wanted.length) { refuse("Chưa chọn cảnh nào để vẽ lại."); return; }
    const seed = 100 + (Date.now() % 1_000_000), text = wanted.length === 1 ? say(body.text, 3000) : "", visual = scenes[wanted[0] - 1].visual_query || scenes[wanted[0] - 1].voice_text;
    const edits = !text ? {} : { sceneEdits: { ...sceneEditsOf(rec), [wanted[0]]: { text, of: visualKey(visual) } } };
    patchDrawing(projectId, (r) => ({ ...r, ...edits, ...(r.status === "doing" ? {} : begin), approvedAt: null, redo: [...redoOf(r).filter((x) => !wanted.includes(x.n)), ...wanted.map((n) => ({ n, seed }))] }));
  } else if (body.action === "person" || body.action === "add" || body.action === "remove") {
    if (!cast) { refuse("Chưa có dàn nhân vật. Bấm Bắt đầu trước."); return; }
    const id = say(body.id, 20), old = cast.people.find((p) => p.id === id), look = say(body.look, 1500), name = say(body.name, 60);
    if (body.action === "add" ? !name || !look : !old) { refuse(body.action === "add" ? "Ghi tên và lời tả của nhân vật mới." : "Không thấy nhân vật này."); return; }
    if (body.action === "add" && (cast.people.length >= CAST_MAX || cast.people.some((p) => p.name === name))) { refuse(cast.people.length >= CAST_MAX ? `Tối đa ${CAST_MAX} nhân vật.` : `Đã có ${name}.`); return; }
    const seed = 100 + (Date.now() % 1_000_000);
    const people = body.action === "remove" ? cast.people.filter((p) => p.id !== id)
      : body.action === "add" ? [...cast.people, { id: `nv${Math.max(0, ...cast.people.map((p) => Number(p.id.slice(2)) || 0)) + 1}`, name, look, state: "draw" as const, seed }]
      : cast.people.map((p) => (p.id === id ? { ...p, look: look || p.look, state: "draw" as const, seed, photo: false } : p));
    const status = body.action === "remove" ? cast.status : "draw";
    patchDrawing(projectId, (r) => ({ ...r, ...(status === "draw" ? begin : {}), cast: { ...castOf(r)!, status, people } }));
  } else { sendJson(res, 400, { error: "Không rõ việc cần làm." }); return; }
  clearPartNotices(project.owner_email, projectId, "illustrations");
  const waits = kickDrawing(projectId);
  sendJson(res, 200, { ok: true, project: getProject(projectId), waits });
}
/** POST /api/projects/:id/draw/photo?person=nv1: chủ dùng ảnh có sẵn làm ảnh mẫu. Body là bytes ảnh. */
async function handleCastPhoto(req: IncomingMessage, res: ServerResponse, projectId: string, url: URL) {
  const project = await drawingProject(req, res, projectId);
  if (!project) return;
  const person = castOf(drawingRec(readProjectParts(project)))?.people.find((p) => p.id === url.searchParams.get("person"));
  const mimeType = String(req.headers["content-type"] ?? "").split(";")[0].trim();
  const ext = ({ "image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp" } as Record<string, string>)[mimeType];
  if (!person || !ext) { sendJson(res, 400, { error: person ? "Ảnh phải là PNG, JPG hoặc WEBP." : "Không thấy nhân vật này." }); return; }
  let buffer: Buffer;
  try { buffer = await readRawBody(req, 20 * 1024 * 1024); } catch { sendJson(res, 413, { error: "Ảnh quá lớn, tối đa 20 MB." }); return; }
  const path = resolve(STORAGE_DIR, projectId, DRAWN_DIR, `${Date.now()}-${person.id}${ext}`);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, buffer);
  if (!(await probeMedia(path))?.width) { await rm(path, { force: true }); sendJson(res, 400, { error: "File này không phải ảnh đọc được." }); return; }
  await storeCastFile(project, person, path, mimeType, true);
  sendJson(res, 200, { ok: true, project: getProject(projectId) });
}

/** Projects that count as "the same one": same mode and either the same name,
 *  the same Sheet row or (AFF) the same product: the agent's script renames a
 *  project, so the name alone misses a second one for one product. */
function findSameProjects(ownerEmail: string, wanted: { name: string; mode: string; row?: number; productId?: string | null }): ProjectRecord[] {
  return listProjects(ownerEmail).filter((p) =>
    p.mode === wanted.mode
    && ((wanted.row && p.content_queue_row === wanted.row)
      || (wanted.mode === "affiliate" && wanted.productId && p.product_id === wanted.productId)
      || sameProjectName(p.title === "Untitled video" ? p.topic : p.title, wanted.name)));
}

/** 409 the app turns into a question: open the existing one, or make project N+1. */
function sendDuplicateProject(res: ServerResponse, name: string, same: ProjectRecord[]) {
  const newest = [...same].sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  sendJson(res, 409, {
    code: "duplicate_project",
    error: `Đã có ${same.length} dự án "${name}". Hãy mở dự án đã có, hoặc xác nhận để tạo thêm.`,
    project: newest,
    count: same.length,
    scenes: listScenes(newest.id).length,
  });
}

/** Number of each project among those made from the same content (same Sheet
 *  row, same name or, for AFF, same product), oldest first: 1 of 2, 2 of 2. Only a label: the title
 *  stays clean for posts and files. */
function projectCopyNumbers(projects: ProjectRecord[]): Map<string, { no: number; total: number }> {
  const byKey = new Map<string, ProjectRecord[]>();
  const groups: ProjectRecord[][] = [];
  for (const p of [...projects].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    const name = ((p.title === "Untitled video" ? p.topic : p.title) || "").normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
    const keys = [`${p.mode}|name|${name}`];
    if (p.content_queue_row) keys.push(`${p.mode}|row|${p.content_queue_row}`);
    if (p.mode === "affiliate" && p.product_id) keys.push(`${p.mode}|product|${p.product_id}`);
    let group = keys.map((k) => byKey.get(k)).find(Boolean);
    if (!group) groups.push(group = []);
    group.push(p);
    for (const k of keys) if (!byKey.has(k)) byKey.set(k, group);
  }
  return new Map(groups.flatMap((g) => g.map((p, i) => [p.id, { no: i + 1, total: g.length }] as const)));
}

async function handleCreateProject(req: IncomingMessage, res: ServerResponse) {
  const user = requireUser(req, res);
  if (!user) return;
  const body = await readJsonBody(req);
  const prompt = body.prompt?.trim();
  if (!prompt) {
    sendJson(res, 400, { error: 'Missing "prompt" in JSON body' });
    return;
  }
  const voiceDefault = readVoiceDefault(getUserSettings(user.email).voice_default);
  const selectedVoice = findVoiceOption(body.voiceId ?? body.voiceName ?? voiceDefault.voiceId);
  // The web server cannot read the owner's own voice, but the exe that makes the MP3 can.
  if (selectedVoice.status !== "ready" && selectedVoice.id !== voiceDefault.voiceId) {
    sendJson(res, 400, {
      error: "Voice preset is not ready",
      voice: selectedVoice,
      nextStep: "Enable an OmniVoice / voice-clone API before using this preset.",
    });
    return;
  }
  const voice2Id = typeof body.voice2Id === "string" ? body.voice2Id.trim() : voiceDefault.voice2Id;
  const secondVoice = voice2Id ? findVoiceOption(voice2Id) : undefined;
  if (secondVoice && secondVoice.status !== "ready" && secondVoice.id !== voiceDefault.voice2Id) {
    sendJson(res, 400, {
      error: "Second voice preset is not ready",
      voice: secondVoice,
      nextStep: "Enable an OmniVoice / voice-clone API before using this preset.",
    });
    return;
  }
  const settingsRatio = getUserSettings(user.email).default_ratio;
  const ratio = typeof body.ratio === "string" && ["16:9", "9:16", "1:1"].includes(body.ratio)
    ? body.ratio
    : (["16:9", "9:16", "1:1"].includes(settingsRatio) ? settingsRatio : undefined);
  const durationSec = Number(body.durationSec);
  let productId: string | undefined;
  if (typeof body.productId === "string" && body.productId.trim()) {
    const product = getProduct(user.email, body.productId.trim());
    if (!product) {
      sendJson(res, 404, { error: "Product not found" });
      return;
    }
    productId = product.id;
  }
  const mode = body.mode === "affiliate" || body.mode === "content" ? body.mode : undefined;
  const platform = body.platform === "tiktok_shop" || body.platform === "shopee_aff" || body.platform === "generic" ? body.platform : undefined;
  const durationMode = body.durationMode === "auto" ? "auto" : undefined;
  const contentQueueRowNum = Number(body.contentQueueRow);
  if (body.duplicateOk !== true) {
    const name = body.projectName?.trim() || prompt;
    const same = findSameProjects(user.email, {
      name,
      productId,
      mode: mode ?? (productId ? "affiliate" : "content"),
      row: Number.isFinite(contentQueueRowNum) && contentQueueRowNum > 0 ? contentQueueRowNum : undefined,
    });
    if (same.length) {
      sendDuplicateProject(res, name, same);
      return;
    }
  }
  const project = createProject({
    imageStyle: cleanImageStyle(getUserSettings(user.email).image_style),
    motionMode: await newStoryMotion(user.email),
    ownerEmail: user.email,
    topic: prompt,
    voiceId: selectedVoice.id,
    voiceName: selectedVoice.runtimeVoiceName,
    voiceSpeed: body.voiceSpeed ?? voiceDefault.speed,
    voice2Id: secondVoice?.id ?? null,
    voice2Name: secondVoice?.runtimeVoiceName ?? null,
    aspectRatio: ratio,
    targetDurationSec: Number.isFinite(durationSec) && durationSec > 0 ? durationSec : undefined,
    durationMode,
    productId,
    contentQueueRow: Number.isFinite(contentQueueRowNum) && contentQueueRowNum > 0 ? contentQueueRowNum : undefined,
    mode,
    platform,
  });
  updateProject(project.id, { voice_pitch: voiceDefault.pitch, voice_volume: voiceDefault.volume });
  Object.assign(project, { voice_pitch: voiceDefault.pitch, voice_volume: voiceDefault.volume });
  if (body.projectName?.trim()) {
    updateProject(project.id, { title: body.projectName.trim() });
    project.title = body.projectName.trim();
  }
  const motionClips = cleanMotionClips((body as { motionClips?: unknown }).motionClips);
  if (mode === "content" && motionClips !== null) updateProjectParts(project.id, JSON.stringify({ ...readProjectParts(getProject(project.id) ?? project), motionClips }));
  if (body.workConfig && typeof body.workConfig === "object") {
    stampProjectWorkConfig(project.id, sanitizeWorkConfig(body.workConfig, mode));
  } else if (mode === "affiliate") {
    stampProjectWorkConfig(project.id, sanitizeWorkConfig(null, mode));
  }
  if (body.approvalConfig && typeof body.approvalConfig === "object") {
    const fresh = getProject(project.id);
    let pj: Record<string, unknown> = {};
    try { pj = fresh?.parts_json ? JSON.parse(fresh.parts_json) as Record<string, unknown> : {}; } catch { pj = {}; }
    pj.approvalConfig = sanitizeApprovalConfig(body.approvalConfig);
    updateProjectParts(project.id, JSON.stringify(pj));
  }
  // Phong cách chọn ở form Tạo dự án mới phải đi theo dự án sang thẻ
  // Quản lý (trước đây chỉ nối vào prompt rồi mất) — lưu vào parts_json.
  if (typeof body.style === "string" && body.style.trim()) {
    const fresh = getProject(project.id);
    let parts: Record<string, unknown> = {};
    try { parts = fresh?.parts_json ? JSON.parse(fresh.parts_json) as Record<string, unknown> : {}; } catch { parts = {}; }
    parts.style = body.style.trim();
    parts.source = "create-form";
    updateProjectParts(project.id, JSON.stringify(parts));
  }
  if (body.render === true) {
    if (DISABLE_WEB_RENDER) {
      sendJson(res, 503, { error: webRenderBlockedMessage(), project, job: null });
      return;
    }
    const job = createRenderJob(project.id);
    startRenderJob(project.id, job.id);
    sendJson(res, 202, { ok: true, project, job });
    return;
  }
  sendJson(res, 201, { ok: true, project, job: null });
}

async function handleStartProjectRender(req: IncomingMessage, res: ServerResponse, projectId: string) {
  const user = requireUser(req, res);
  if (!user) return;
  const project = getUserProject(user.email, projectId);
  if (!project) {
    sendJson(res, 404, { error: "Project not found" });
    return;
  }
  if (DISABLE_WEB_RENDER) {
    sendJson(res, 503, { error: webRenderBlockedMessage() });
    return;
  }
  const runningJob = getLatestJobForProject(projectId);
  if (runningJob && (runningJob.status === "queued" || runningJob.status === "running")) {
    sendJson(res, 409, { error: "Project already has a running job", job: runningJob });
    return;
  }
  const body = await readJsonBody(req);
  const folderName = typeof (body as { folderName?: unknown }).folderName === "string"
    ? (body as { folderName: string }).folderName
    : undefined;
  const burnSubtitles = (body as { burnSubtitles?: unknown }).burnSubtitles === true;
  forgetAutoVideo(projectId);
  const job = createRenderJob(projectId);
  startRenderJob(projectId, job.id, folderName, burnSubtitles, (body as { quality?: unknown }).quality);
  sendJson(res, 202, { ok: true, project, job });
}

async function handleStartProjectAudio(req: IncomingMessage, res: ServerResponse, projectId: string) {
  const user = requireUser(req, res);
  if (!user) return;
  const project = getUserProject(user.email, projectId);
  if (!project) {
    sendJson(res, 404, { error: "Project not found" });
    return;
  }
  const runningJob = getLatestJobForProject(projectId);
  if (runningJob && (runningJob.status === "queued" || runningJob.status === "running")) {
    // Batch 2026-12-08: a job with no progress update for 3+ minutes is
    // hung (engine never started / app was killed) — fail it and let
    // this retry proceed instead of 409-blocking the project forever.
    const staleMs = Date.now() - new Date(runningJob.updated_at).getTime();
    if (staleMs > 3 * 60 * 1000) {
      updateRenderJob(runningJob.id, {
        status: "failed",
        current_step: "Failed",
        error_message: "Job tạo voice bị treo (không tiến triển hơn 3 phút) — đã tự hủy để tạo lại.",
        finished_at: new Date().toISOString(),
      });
    } else {
      sendJson(res, 409, { error: "Dự án đang có job chạy thật — đợi xong hoặc bấm Hủy tạo voice rồi tạo lại.", job: runningJob });
      return;
    }
  }
  const job = createRenderJob(projectId);
  startAudioJob(projectId, job.id);
  sendJson(res, 202, { ok: true, project, job });
}

async function handleGenerateProjectScript(req: IncomingMessage, res: ServerResponse, projectId: string) {
  const user = requireUser(req, res);
  if (!user) return;
  const project = getUserProject(user.email, projectId);
  if (!project) {
    sendJson(res, 404, { error: "Project not found" });
    return;
  }
  const runningJob = getLatestJobForProject(projectId);
  if (runningJob && (runningJob.status === "queued" || runningJob.status === "running")) {
    sendJson(res, 409, { error: "Dự án đang tạo voice/video — đợi xong rồi mới tạo kịch bản mới, tránh mất đồng bộ với voice đang chạy.", job: runningJob });
    return;
  }
  const body = await readJsonBody(req).catch(() => ({}) as Record<string, unknown>);
  const aiProvider = (body as { aiProvider?: unknown }).aiProvider === "openai" ? "openai" : "gemini";
  updateProject(projectId, { status: "generating_script", error_message: null });
  const generated = await generateProjectScript(project, aiProvider);
  replaceProjectScenes(projectId, generated.script.scenes);
  {
    const parts = safeParseJson(getProject(projectId)?.parts_json ?? "{}") as Record<string, unknown>;
    updateProjectParts(projectId, JSON.stringify({ ...parts, scriptBy: { who: "app", at: new Date().toISOString() } }));
  }
  if (project.product_id) {
    const product = getProduct(user.email, project.product_id);
    if (product?.image_url || product?.media_urls) {
      await attachProductMediaToScenes(user.email, projectId, product);
    }
  }
  const scenes = listScenes(projectId);
  updateProject(projectId, {
    title: generated.script.metadata.title,
    status: "draft",
    // Persist why AI generation fell back to the generic skeleton script so
    // it's still visible after the one-shot toast disappears (e.g. reload,
    // or checking the error chip later) instead of being lost immediately.
    error_message: generated.usedFallback ? `AI script fallback: ${generated.fallbackReason}` : null,
  });
  // This project came from the "Tạo" button on a KichBanYTB card — write the
  // real script back to that row so the user can read/edit it in the Sheet,
  // same as before, just triggered by the normal single-project flow now
  // instead of a background bulk job. Best-effort: a Sheet hiccup here must
  // not lose the script the user is about to see in the app either way.
  if (project.content_queue_row) {
    const readableScript = generated.script.scenes.map((s) => s.voiceText).join("\n\n");
    try {
      await writeContentQueueResult(project.content_queue_row, readableScript, projectId);
    } catch (error) {
      console.warn(`Failed to write script back to content queue row ${project.content_queue_row}:`, error instanceof Error ? error.message : error);
    }
  }
  sendJson(res, 200, {
    ok: true,
    project: getProject(projectId),
    scenes,
    title: generated.script.metadata.title,
    usedFallback: generated.usedFallback,
    fallbackReason: generated.fallbackReason,
    paths: {
      outputDir: generated.outputDir ? resolve(generated.outputDir) : null,
      scriptJson: generated.scriptPath ? resolve(generated.scriptPath) : null,
    },
  });
}

/** Lists "Đề tài" rows from the KichBanYTB Sheet tab still marked "Chờ
 *  viết", for display as cards — mirrors how Kho sản phẩm shows synced
 *  products. Deliberately does NOT generate anything: the user picks one
 *  card, which takes them to "Tạo dự án mới" pre-filled so they can adjust
 *  duration/style/AI provider themselves before generating, exactly like
 *  the existing product -> "Tạo video" flow. */
async function handleListContentQueue(req: IncomingMessage, res: ServerResponse) {
  const user = requireUser(req, res);
  if (!user) return;
  if (!isProductSheetConfigured()) {
    sendJson(res, 400, { error: "Chưa cấu hình PRODUCT_SHEET_SYNC_URL / PRODUCT_SHEET_SECRET trong .env.local" });
    return;
  }
  const { items } = await visibleQueue(user.email, await fetchPendingContentQueue());
  sendJson(res, 200, { ok: true, items });
}

/** EVERY row of the KichBanYTB tab (all statuses) — powers the "📚 Quản lý
 *  nội dung" block on the Nội dung page. The /pending list above only
 *  returns "Chờ viết" rows, which made already-written topics (vd kịch bản
 *  Muse đã ghi vào Sheet, trạng thái "Đã viết") invisible in the app:
 *  đồng bộ trông như lỗi và không tạo được dự án từ các dòng đó. */
async function handleListContentQueueAll(req: IncomingMessage, res: ServerResponse) {
  const user = requireUser(req, res);
  if (!user) return;
  if (!isProductSheetConfigured()) {
    sendJson(res, 400, { error: "Chưa cấu hình PRODUCT_SHEET_SYNC_URL / PRODUCT_SHEET_SECRET trong .env.local" });
    return;
  }
  try {
    const { items: rows, skip } = await visibleQueue(user.email, await fetchAllContentQueue());
    // Dòng đã làm trống khi xóa nội dung thì không hiện thẻ rỗng.
    const items = rows.filter((r) => String(r.deTai ?? "").trim() || r.hasScript || r.projectId);
    // Owner rule (2026-12-09): a Sheet row that already has a script
    // (Muse wrote it into KichBanYTB) must already BE a project in the
    // app lists — not wait for a manual "Tạo dự án" click. Auto-import
    // written rows with no linked project on every sync (capped per
    // sync; the rest import on the next sync). A project already linked
    // by content_queue_row is reused even if Sheet column H is blank,
    // so this never duplicates.
    let autoImported = 0;
    const everyProject = listProjects(user.email, true);
    const trashed = new Set(everyProject.filter((pr) => projectTrashOf(pr)).map((pr) => pr.id));
    const linked = everyProject.filter((pr) => pr.content_queue_row && !trashed.has(pr.id));
    for (const item of items) {
      // Chủ đã xóa dự án của dòng này: hiện lại là chưa có dự án, không tự tạo.
      if (skip.has(item.row)) { if (!linked.some((pr) => pr.id === item.projectId)) item.projectId = linked.find((pr) => pr.content_queue_row === item.row)?.id ?? ""; continue; }
      if (item.projectId && trashed.has(item.projectId)) { item.projectId = ""; continue; }
      if (item.projectId || !item.hasScript) continue;
      const existing = linked.find((pr) => pr.content_queue_row === item.row)
        ?? linked.find((pr) => sameProjectName(pr.topic, item.deTai) || sameProjectName(pr.title, item.deTai));
      if (existing) { item.projectId = existing.id; continue; }
      if (autoImported >= 30) break;
      try {
        const created = await createProjectFromQueueItem(user.email, item);
        item.projectId = created.project.id;
        if (!created.existed) autoImported += 1;
      } catch (error) {
        console.warn(`[content-queue] auto-import row ${item.row} failed:`, error instanceof Error ? error.message : error);
      }
    }
    sendJson(res, 200, { ok: true, items, autoImported });
  } catch (error) {
    sendJson(res, 502, { error: error instanceof Error ? error.message : "Đồng bộ Google Sheet thất bại" });
  }
}


/** Độ dài gợi ý cột C KichBanYTB ("Dưới 60 giây", "5 phút", "10-15
 *  phút", "2:30") -> giây mục tiêu của dự án. Không đọc được thì ước
 *  lượng từ số từ kịch bản (giọng minan đo thật ~4,1 từ/giây). */
function parseSuggestedDurationSec(text: string | undefined, scriptText: string): { sec: number; source: string } {
  const t = (text || "").toLowerCase().replace(",", ".");
  const range = t.match(/(\d+(?:\.\d+)?)\s*[-–]\s*(\d+(?:\.\d+)?)\s*(phút|phut|giây|giay|s\b)/);
  if (range) {
    const mult = range[3].startsWith("ph") ? 60 : 1;
    return { sec: Math.round(((Number(range[1]) + Number(range[2])) / 2) * mult), source: "sheet-range" };
  }
  const colon = t.match(/(\d+)\s*:\s*(\d{1,2})/);
  if (colon) return { sec: Number(colon[1]) * 60 + Number(colon[2]), source: "sheet" };
  const mins = t.match(/(\d+(?:\.\d+)?)\s*(phút|phut)/);
  const secs = t.match(/(\d+(?:\.\d+)?)\s*(giây|giay)/);
  if (mins || secs) return { sec: Math.round((mins ? Number(mins[1]) * 60 : 0) + (secs ? Number(secs[1]) : 0)), source: "sheet" };
  const words = scriptText.split(/\s+/).filter(Boolean).length;
  return { sec: Math.min(1800, Math.max(30, Math.round(words / 4.1 / 5) * 5)), source: "script-words" };
}

/** Imports one KichBanYTB row's script VERBATIM as a new project's
 *  scenes (never regenerated), stamps the project id back into Sheet
 *  column H. Throws {statusCode, message} on a missing script. */
async function createProjectFromQueueItem(ownerEmail: string, item: { row: number; deTai: string; doDai?: string; phongCach?: string }, duplicateOk = false) {
  const row = item.row;
  let scriptText = "";
  try {
    scriptText = (await fetchContentQueueRowScript(row)).kichBan?.trim() ?? "";
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw Object.assign(new Error(message), { statusCode: message.includes("Chưa có kịch bản") ? 400 : 502 });
  }
  const paragraphs = scriptText.split(/\r?\n\s*\r?\n/).map((x) => x.trim()).filter(Boolean);
  if (!paragraphs.length) throw Object.assign(new Error("Dòng này chưa có kịch bản"), { statusCode: 400 });
  const TEMPLATE_BY_TYPE: Record<string, string> = {
    hook: "frame-liquid-bg-hero",
    body: "frame-build-minimal",
    outro: "frame-logo-outro",
  };
  const scenes = paragraphs.map((text, index) => {
    const type = index === 0 ? "hook" : index === paragraphs.length - 1 && paragraphs.length > 1 ? "outro" : "body";
    return {
      id: type === "body" ? `body-${index}` : type,
      type,
      voiceText: text,
      templateId: TEMPLATE_BY_TYPE[type],
      speaker: "A",
    };
  });
  // The PC and the web server can both import this row at the same moment.
  // The shared database decides who creates it; the local check after the
  // last await covers two syncs inside this process.
  if (!duplicateOk) {
    const claim = await claimSheetImport(ownerEmail, row, item.deTai);
    let already: ProjectRecord | undefined;
    if (claim.status === "exists") {
      already = getUserProject(ownerEmail, claim.projectId);
      if (!already) {
        await mergeBridgeTablesFromPostgres({ force: true, tables: ["projects", "scenes"] });
        already = getUserProject(ownerEmail, claim.projectId);
      }
      if (!already) throw Object.assign(new Error("Dự án này đã có trên máy chủ, đang tải về — thử lại sau vài giây."), { statusCode: 409 });
    }
    already ??= listProjects(ownerEmail).find((pr) => pr.content_queue_row === row);
    if (already) return { project: already, scenes: listScenes(already.id).length, sheetWarning: undefined, existed: true };
    if (claim.status === "busy") throw Object.assign(new Error("Nội dung này đang được tạo dự án ở máy khác — thử lại sau 2 phút."), { statusCode: 409 });
  }
  const voiceDefault = readVoiceDefault(getUserSettings(ownerEmail).voice_default);
  const selectedVoice = findVoiceOption(voiceDefault.voiceId);
  const secondVoice = voiceDefault.voice2Id ? findVoiceOption(voiceDefault.voice2Id) : undefined;
  // Dự án từ Nội dung mang theo kịch bản + độ dài gợi ý (cột C) +
  // phong cách (cột D); tỉ lệ lấy mặc định trong Cài đặt — chủ chốt
  // lại cả hai ngay trên thẻ Quản lý trước khi giao việc.
  const suggested = parseSuggestedDurationSec(item.doDai, scriptText);
  const settingsRatio = getUserSettings(ownerEmail).default_ratio;
  const project = createProject({
    ownerEmail,
    topic: item.deTai,
    voiceId: selectedVoice.id,
    voiceName: selectedVoice.runtimeVoiceName,
    voiceSpeed: voiceDefault.speed,
    voice2Id: secondVoice?.id ?? null,
    voice2Name: secondVoice?.runtimeVoiceName ?? null,
    aspectRatio: ["16:9", "9:16", "1:1"].includes(settingsRatio) ? settingsRatio : undefined,
    targetDurationSec: suggested.sec,
    contentQueueRow: row,
    mode: "content",
    imageStyle: cleanImageStyle(getUserSettings(ownerEmail).image_style),
    motionMode: await newStoryMotion(ownerEmail),
  });
  updateProject(project.id, { title: item.deTai, voice_pitch: voiceDefault.pitch, voice_volume: voiceDefault.volume });
  project.title = item.deTai;
  replaceProjectScenes(project.id, scenes);
  stampProjectWorkConfig(project.id, sanitizeWorkConfig({ script: "off" }));
  {
    const fresh = getProject(project.id);
    let parts: Record<string, unknown> = {};
    try { parts = fresh?.parts_json ? JSON.parse(fresh.parts_json) as Record<string, unknown> : {}; } catch { parts = {}; }
    parts.source = "content-queue";
    // Lệnh viết kịch bản ghi lại dòng Sheet đã nộp → biết agent nào viết.
    const order = listClaudeRequests(ownerEmail, "story_key").find((r) => r.status === "done" && new RegExp(`dòng ${row}(?!\\d)`).test(r.result_note ?? ""));
    const writer = order ? (safeParseJson(order.payload_json) as Record<string, unknown>).agentId ?? "Muse" : "sheet";
    parts.scriptBy = { who: writer, at: new Date().toISOString() };
    if (item.phongCach?.trim()) parts.style = item.phongCach.trim();
    if (item.doDai?.trim()) parts.suggestedDuration = item.doDai.trim();
    parts.durationSource = suggested.source;
    updateProjectParts(project.id, JSON.stringify(parts));
  }
  let sheetWarning: string | undefined;
  try {
    await writeContentQueueResult(row, scriptText, project.id);
  } catch (error) {
    sheetWarning = error instanceof Error ? error.message : String(error);
  }
  invalidateStatsCache(ownerEmail);
  return { project: getProject(project.id) ?? project, scenes: scenes.length, sheetWarning, existed: false };
}

/** One-click "🎬 Tạo dự án từ kịch bản này" — manual path, same importer
 *  the sync auto-import uses. */
async function handleCreateProjectFromContentQueue(req: IncomingMessage, res: ServerResponse) {
  const user = requireUser(req, res);
  if (!user) return;
  if (!isProductSheetConfigured()) {
    sendJson(res, 400, { error: "Chưa cấu hình PRODUCT_SHEET_SYNC_URL / PRODUCT_SHEET_SECRET trong .env.local" });
    return;
  }
  const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
  const row = Number(body.row);
  if (!Number.isFinite(row) || row <= 0) {
    sendJson(res, 400, { error: "Thiếu số dòng (row) của nội dung trên Sheet" });
    return;
  }
  let item;
  try {
    item = (await fetchAllContentQueue()).find((i) => i.row === row);
  } catch (error) {
    sendJson(res, 502, { error: error instanceof Error ? error.message : "Không đọc được tab KichBanYTB" });
    return;
  }
  if (!item) {
    sendJson(res, 404, { error: "Không tìm thấy dòng nội dung này trên Sheet" });
    return;
  }
  // Already imported (auto-sync or earlier click): the app asks whether to
  // open it or make another one.
  const duplicateOk = body.duplicateOk === true;
  if (!duplicateOk) {
    const same = findSameProjects(user.email, { name: item.deTai, mode: "content", row });
    const linked = item.projectId ? getUserProject(user.email, item.projectId) : undefined;
    if (linked && !same.some((p) => p.id === linked.id)) same.push(linked);
    if (same.length) {
      sendDuplicateProject(res, item.deTai, same);
      return;
    }
  }
  try {
    const created = await createProjectFromQueueItem(user.email, item, duplicateOk);
    if (created.existed) {
      sendDuplicateProject(res, item.deTai, [created.project]);
      return;
    }
    sendJson(res, 201, {
      ok: true,
      project: created.project,
      scenes: created.scenes,
      ...(created.sheetWarning ? { sheetWarning: created.sheetWarning } : {}),
    });
  } catch (error) {
    const statusCode = (error as { statusCode?: number }).statusCode || 502;
    sendJson(res, statusCode, { error: error instanceof Error ? error.message : String(error) });
  }
}

/** Starts real voice generation for a project that came from the content
 *  queue and marks its Sheet row "Đã xong" — the "Duyệt kịch bản" action on
 *  the Voice page. Scoped to one project (not a bulk sweep) since approval
 *  now happens in-app right where the user is already reading the script
 *  and picking a voice, not by editing a Sheet cell out-of-band. */
/** POST /api/projects/:id/parts/:part/approve — chủ bấm ✅ Duyệt trên
 *  phần đang "Chờ duyệt". Phần của agent (provider Muse) quay lại
 *  "Đang xử lý" + filed lệnh part_approved để agent làm tiếp rồi báo
 *  done (lần này thành Xong vì đã có approvedAt). Phần do exe/tay làm
 *  không có ai "làm tiếp" nên thành Xong luôn. */
async function handleApproveProjectPart(req: IncomingMessage, res: ServerResponse, projectId: string, part: string) {
  const user = requireUser(req, res);
  if (!user) return;
  const project = getUserProject(user.email, projectId);
  if (!project) { sendJson(res, 404, { error: "Project not found" }); return; }
  if (!APPROVAL_KEY_OF_PART[part]) { sendJson(res, 400, { error: "Phần việc không hợp lệ" }); return; }
  let parts: Record<string, unknown> = {};
  try { parts = project.parts_json ? JSON.parse(project.parts_json) as Record<string, unknown> : {}; } catch { parts = {}; }
  const prev = (parts[part] && typeof parts[part] === "object" ? parts[part] : {}) as Record<string, unknown>;
  if (prev.status !== "review") { sendJson(res, 409, { error: "Phần này không ở trạng thái Chờ duyệt" }); return; }
  const clipPlan = part === "video" && clipModeOf(parts).enabled ? clipPlanOf(parts) : null;
  if (part === "illustrations" && waitsForCast(prev)) {
    const updated = patchDrawing(projectId, (rec) => ({ ...rec, cast: { ...castOf(rec)!, status: "ok" }, machine: os.hostname(), status: "doing", note: "", progressNote: "sắp vẽ từng cảnh", approvedAt: new Date().toISOString() }));
    clearPartNotices(user.email, projectId, part);
    kickDrawing(projectId);
    sendJson(res, 200, { ok: true, project: updated, part, status: "doing", requestId: null, drawing: true });
    return;
  }
  if (clipPlan && clipPlan.status !== "final") { sendJson(res, 409, { error: "Dự án đang chia clip — duyệt từng khung hình / clip ở bảng bên dưới." }); return; }
  const now = new Date().toISOString();
  const byAgent = agentExists(prev.provider);
  let requestId: string | null = null;
  if (byAgent) {
    const request = createClaudeRequest({
      ownerEmail: user.email,
      kind: "part_approved",
      payload: {
        ...agentIdOf(prev.provider),
        projectId,
        part,
        projectTitle: project.title || project.topic || "",
        instruction: `Chủ đã DUYỆT phần "${part}" của dự án này. Làm tiếp/hoàn thiện phần đó theo bản đã duyệt, rồi báo POST /api/bridge/projects/${projectId}/part-status { part: "${part}", status: "done" } (lần này sẽ thành Xong), sau đó đóng lệnh này bằng /complete.`,
      },
    });
    requestId = request.id;
  }
  parts[part] = {
    ...prev,
    status: byAgent ? "doing" : "done",
    note: byAgent ? "Đã duyệt — đang xử lý tiếp" : "Đã duyệt",
    approvedAt: now,
    ...(requestId ? { approvedRequestId: requestId } : {}),
    updatedAt: now,
  };
  const updated = updateProjectParts(projectId, JSON.stringify(parts));
  clearPartNotices(user.email, projectId, part);
  if (part === "video") markProductMade(projectId);
  emitDesktopDataChanged();
  invalidateStatsCache(user.email);
  sendJson(res, 200, { ok: true, project: updated, part, status: (parts[part] as Record<string, unknown>).status, requestId });
}

/** Tiến độ của lần làm trước không được dính sang lần mới. */
const NO_PROGRESS = { progress: null, progressNote: null, doneCount: null, totalCount: null, etaSec: null };
const REDO_PARTS = ["script", "thumbnail", "title", "tags", "video"];

/** POST /api/projects/:id/parts/:part/redo — nút ↻ (chủ chốt 2026-12-18):
 *  giao agent làm lại đúng phần này ngay, không cần bấm thêm "Giao việc".
 *  Bản cũ giữ tới khi có bản mới. */
async function handleRedoProjectPart(req: IncomingMessage, res: ServerResponse, projectId: string, part: string) {
  const user = requireUser(req, res);
  if (!user) return;
  await mergeBridgeTablesFromPostgres({ force: true, tables: ["projects", "claude_requests"] }).catch((error) => console.error("Redo merge failed:", error instanceof Error ? error.message : String(error)));
  const project = getUserProject(user.email, projectId);
  if (!project) { sendJson(res, 404, { error: "Project not found" }); return; }
  const parts = readProjectParts(project);
  const prev = (parts[part] && typeof parts[part] === "object" ? parts[part] : {}) as Record<string, unknown>;
  if (!REDO_PARTS.includes(part) || (part === "video" && clipModeOf(parts).enabled)) { sendJson(res, 400, { error: "Phần này không giao làm lại kiểu này được." }); return; }
  const worker = projectWorkConfig(parts, project.mode)[APPROVAL_KEY_OF_PART[part]];
  if (!isAgentValue(worker)) { sendJson(res, 409, { error: "Phần này chưa giao cho agent nào. Chọn agent trong Sửa cài đặt trước." }); return; }
  if (part !== "script" && !listScenes(projectId).length) { sendJson(res, 409, { error: "Chưa có kịch bản. Làm kịch bản trước." }); return; }
  const blocked = assertAgentUsable(user.email, worker) ?? (isOtherAgent(worker) ? newOrdersBlocked() : null);
  if (blocked) { sendJson(res, 409, { error: blocked }); return; }
  if (prev.status === "doing" && openOrderOfPart(prev)) { sendJson(res, 409, { error: `${agentName(prev.provider)} đang có lệnh làm phần này rồi.` }); return; }
  // Dòng "Tiêu đề và mô tả" là hai phần: làm lại cả hai, không để mô tả nằm lại ở "Đã dừng".
  const twin = (parts.tags ?? {}) as Record<string, unknown>;
  const keys = part === "title" && !(twin.status === "doing" && openOrderOfPart(twin)) ? ["title", "tags"] : [part];
  let requestId = "";
  for (const key of keys) {
    for (const r of listPendingClaudeRequests()) {
      if (r.kind !== "part_revise" && r.kind !== "part_approved") continue;
      const pl = safeParseJson(r.payload_json) as Record<string, unknown>;
      if (pl.projectId === projectId && pl.part === key) updateClaudeRequest(r.id, { status: "failed", result_note: "Đã thay bằng lệnh làm lại." });
    }
    const old = (parts[key] && typeof parts[key] === "object" ? parts[key] : {}) as Record<string, unknown>;
    const request = createClaudeRequest({
      ownerEmail: user.email, kind: "part_revise",
      payload: {
        ...agentIdOf(worker), projectId, part: key, redo: true,
        projectTitle: project.title || project.topic || "",
        reason: "Chủ muốn một bản mới cho phần này.",
        previousText: typeof old.text === "string" ? old.text.slice(0, 20000) : "",
        previousFiles: Array.isArray(old.files) ? (old.files as Array<Record<string, unknown>>).map((f) => ({ assetId: f.assetId, fileName: f.fileName })) : [],
        round: (typeof old.revisionCount === "number" ? old.revisionCount : 0) + 1,
      },
    });
    const now = new Date().toISOString();
    parts[key] = { ...old, ...NO_PROGRESS, status: "doing", provider: worker, note: `Đã giao ${agentName(worker)} làm lại`, approvedAt: null, clipLimit: false, requestId: request.id, revisionRequestId: request.id, redoAt: now, updatedAt: request.created_at };
    if (key === part) requestId = request.id;
  }
  const updated = updateProjectParts(projectId, JSON.stringify(parts));
  for (const key of keys) clearPartNotices(user.email, projectId, key);
  emitDesktopDataChanged();
  invalidateStatsCache(user.email);
  sendJson(res, 200, { ok: true, project: updated, part, requestId, worker: agentName(worker) });
}

/** Các phần đang tạm dừng thật (phần đã hủy hẳn hoặc đã giao lại thì không tính). */
function pausedParts(parts: Record<string, unknown>): string[] {
  const list = (parts.paused as { parts?: string[] } | undefined)?.parts ?? [];
  return list.filter((key) => (parts[key] as { status?: string } | undefined)?.status === "cancelled");
}

/** Khóa phần việc trong body { parts: [...] }; tiêu đề và mô tả luôn đi cùng nhau. null = cả dự án. */
function pickedPartKeys(body: Record<string, unknown>): string[] | null {
  if (!Array.isArray(body.parts)) return null;
  const want = new Set(body.parts.map(String));
  if (want.has("title") || want.has("tags")) { want.add("title"); want.add("tags"); }
  return PROJECT_PART_KEYS.filter((key) => want.has(key));
}

/** Rút các phần `keys` khỏi lệnh agent đang mở. Lệnh gộp còn phần khác đang
 *  làm thì giữ nguyên, chỉ bỏ phần này ra; không còn gì thì đóng lệnh. */
function withdrawParts(projectId: string, parts: Record<string, unknown>, keys: string[], whole: boolean, note: string) {
  const orders: Array<{ kind: string; part: string; payload: Record<string, unknown> }> = [], told = new Set<string>();
  let main: Record<string, unknown> | undefined;
  const busy = (key: string) => ["doing", "waiting"].includes(String((parts[key] as { status?: string } | undefined)?.status));
  for (const r of listPendingClaudeRequests()) {
    if (!["story_production", "part_revise", "part_approved", ...CLIP_ORDER_KINDS].includes(r.kind)) continue;
    const stored = safeParseJson(r.payload_json) as Record<string, unknown>;
    if (stored.projectId !== projectId) continue;
    const { order: _o, agentName: _n, pickedAt, assignedAt: _t, noticeOff: _q, ...payload } = stored;
    const clip = CLIP_ORDER_KINDS.includes(r.kind), joint = r.kind === "story_production" && payload.assembleOnly !== true;
    // Lệnh ghép voice + video của AFF giao lại nguyên văn; lệnh clip thì dựng lại theo clip còn thiếu.
    const part = clip || payload.assembleOnly === true ? "video" : String(payload.part);
    if (joint) {
      const cfg = (payload.parts ?? {}) as Record<string, string>, mine = (key: string) => cfg[APPROVAL_KEY_OF_PART[key]] === "Muse";
      if (!whole && !keys.some(mine)) continue;
      main = payload;
      if (!whole && PROJECT_PART_KEYS.some((key) => !keys.includes(key) && mine(key) && busy(key))) {
        const off = Object.fromEntries(keys.filter(mine).map((key) => [APPROVAL_KEY_OF_PART[key], "off"]));
        updateClaudeRequestPayload(r.id, buildOrder(r.owner_email, r.kind, { ...stored, parts: { ...cfg, ...off } }));
        if (pickedAt) told.add(isOtherAgent(payload.agentId) ? payload.agentId as string : "Muse");
        continue;
      }
    } else {
      if (!whole && !keys.includes(part)) continue;
      if (!clip && keys.includes(part)) orders.push({ kind: r.kind, part, payload });
    }
    updateClaudeRequest(r.id, { status: "failed", result_note: note }, true);
    if (pickedAt) told.add(isOtherAgent(payload.agentId) ? payload.agentId as string : "Muse");
  }
  return { orders, main, told };
}

/** POST /api/projects/:id/pause { parts? } — nút Tạm dừng (chủ chốt 2026-12-26, Story và AFF).
 *  Có parts: chỉ dừng các phần đó, phần khác vẫn chạy (chủ chốt 2026-12-28).
 *  Phần đang làm chuyển sang "cancelled" kèm dấu paused, nên cổng nộp bài và
 *  app bản cũ đều hiểu là dừng. Cái đã nộp giữ nguyên. */
async function handlePauseProject(req: IncomingMessage, res: ServerResponse, projectId: string) {
  const user = requireUser(req, res);
  if (!user) return;
  const only = pickedPartKeys((await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>);
  await mergeBridgeTablesFromPostgres({ force: true, tables: ["projects", "claude_requests"] }).catch((error) => console.error("Pause merge failed:", error instanceof Error ? error.message : String(error)));
  const project = getUserProject(user.email, projectId);
  if (!project) { sendJson(res, 404, { error: "Project not found" }); return; }
  const parts = readProjectParts(project);
  const rec = (key: string) => (parts[key] ?? {}) as Record<string, unknown>;
  // Clip nhỏ: hàng Video ghi "Chờ duyệt" ngay khi có một clip nộp, trong lúc các clip khác vẫn đang làm.
  const plan = clipModeOf(parts).enabled ? clipPlanOf(parts) : null;
  const slot: ClipSlotName = plan?.status === "frames" ? "frame" : "clip";
  const clipsRun = !!plan && rec("video").status !== "cancelled" && (["ready", "assembling"].includes(plan.status) || (["frames", "clips"].includes(plan.status) && clipModeOf(parts).maker !== "me" && plan.items.some((i) => i[slot].status === "doing")));
  const all: string[] = PROJECT_PART_KEYS.filter((key) => rec(key).status === "doing" || rec(key).status === "waiting" || (key === "video" && clipsRun));
  // Chưa có kịch bản thì phần nào cũng đang chờ nó: dừng kịch bản là dừng hết.
  const whole = !only || (only.includes("script") && all.includes("script") && !listScenes(projectId).length);
  const keys = whole ? all : all.filter((key) => only!.includes(key));
  if (!keys.length) { sendJson(res, 409, { error: whole ? "Không có việc nào đang chạy để tạm dừng." : "Phần này không có việc nào đang chạy để tạm dừng." }); return; }
  const { orders, main, told } = withdrawParts(projectId, parts, keys, whole, whole ? "Chủ tạm dừng dự án." : "Chủ tạm dừng phần này.");
  const job = getLatestJobForProject(projectId);
  // Một dự án chỉ có một job: đang đọc voice thì job đó là của voice, không thì của video.
  const jobPart = rec("voice").status === "doing" ? "voice" : "video";
  const running = job && (job.status === "queued" || job.status === "running") && (whole || keys.includes(jobPart)) ? job : null;
  const timeline = keys.includes("video") && rec("video").note === EXE_BUSY_NOTES.timeline;
  const now = new Date().toISOString();
  const config = projectWorkConfig(parts, project.mode);
  const doer = (key: string) => (key === "video" && plan ? clipModeOf(parts).maker : agentExists(rec(key).provider) ? rec(key).provider : config[APPROVAL_KEY_OF_PART[key]]);
  // Phần đã dừng từ trước vẫn giữ dấu, để bấm Tiếp tục làm nốt được.
  const old = (parts.paused ?? {}) as { orders?: typeof orders; main?: unknown; job?: string; folder?: string; timeline?: boolean };
  const earlier = pausedParts(parts).filter((key) => !keys.includes(key)), oldJob = earlier.some((key) => key === "voice" || key === "video");
  for (const key of keys) parts[key] = { ...rec(key), status: "cancelled", note: "Đang tạm dừng", updatedAt: now };
  // Bản đang ghép dở bị bỏ (assembleClipPlanIfReady tự kiểm tra), bấm Tiếp tục thì ghép lại.
  if (plan?.status === "assembling" && keys.includes("video")) plan.status = "ready";
  const keptMain = main ?? (earlier.length ? old.main : undefined);
  parts.paused = {
    at: now, parts: [...earlier, ...keys], orders: [...(old.orders ?? []).filter((o) => earlier.includes(o.part)), ...orders],
    ...(keptMain && project.mode === "affiliate" ? { main: keptMain } : {}),
    ...(oldJob ? { ...(old.job ? { job: old.job } : {}), ...(old.folder ? { folder: old.folder } : {}), ...(old.timeline ? { timeline: true } : {}) } : {}),
    ...(running ? { job: running.id } : {}), ...(running?.output_dir && !timeline ? { folder: basename(running.output_dir) } : {}), ...(timeline ? { timeline } : {}),
  };
  updateProjectParts(projectId, JSON.stringify(parts));
  if (running) {
    updateRenderJob(running.id, { status: "cancelled", current_step: "Cancelled", finished_at: now });
    updateProject(projectId, { status: "draft", error_message: "" });
  }
  for (const agent of told) {
    const mine = keys.filter((key) => doer(key) === agent), others = all.filter((key) => !keys.includes(key) && doer(key) === agent);
    if (mine.length) createClaudeRequest({ ownerEmail: user.email, kind: "part_cancelled", payload: { ...agentIdOf(agent), projectId, part: mine[0], paused: mine, ...(others.length ? { others } : {}), projectTitle: project.title || project.topic || "" } });
  }
  emitDesktopDataChanged();
  sendJson(res, 200, { ok: true, project: getProject(projectId), paused: keys });
}

/** POST /api/projects/:id/resume { parts?, worker?, redraw? } — chỉ làm phần còn thiếu.
 *  parts: chỉ các phần đó (đang dừng, lỗi, đã hủy hoặc chưa làm).
 *  worker: Giao lại, người khác làm nốt; người cũ giữ lệnh dừng. redraw: tranh cũ cũng vẽ lại. */
async function handleResumeProject(req: IncomingMessage, res: ServerResponse, projectId: string) {
  const user = requireUser(req, res);
  if (!user) return;
  const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>, only = pickedPartKeys(body);
  const project = getUserProject(user.email, projectId);
  if (!project) { sendJson(res, 404, { error: "Project not found" }); return; }
  let parts = readProjectParts(project);
  const paused = parts.paused as { parts?: string[]; orders?: Array<{ kind: "part_revise" | "part_approved" | "story_production"; part: string; payload: Record<string, unknown> }>; main?: Record<string, unknown>; folder?: string; timeline?: boolean; job?: string } | undefined;
  const rec = (key: string) => (parts[key] ?? {}) as Record<string, unknown>;
  const held = pausedParts(parts), idle = (key: string) => ["todo", "error", "cancelled"].includes(String(rec(key).status ?? "todo"));
  // Voice và video chưa làm hoặc bị lỗi có nút riêng, ở đây chỉ nối lại lần đang dừng.
  const keys = !only ? held : only.filter((key) => held.includes(key) || (key !== "voice" && idle(key) && (key !== "video" || body.worker !== undefined)));
  const rest = held.filter((key) => !keys.includes(key));
  if (!keys.length) { sendJson(res, 409, { error: only ? "Phần này đang chạy hoặc đã xong rồi." : "Dự án này không có việc nào đang tạm dừng." }); return; }
  const clipOn = clipModeOf(parts).enabled, doerOf = (key: string) => key === "video" && clipOn ? clipModeOf(parts).maker : agentExists(rec(key).provider) ? String(rec(key).provider) : "";
  const before = Object.fromEntries(keys.map((key) => [key, doerOf(key)]));
  let changed = false;
  if (body.worker !== undefined) {
    const worker = String(body.worker), slotKey = APPROVAL_KEY_OF_PART[keys[0]], toClip = slotKey === "video" && clipOn;
    const wanted = toClip ? (isAgentValue(worker) || worker === "me" ? worker : "") : projectWorkConfig({ ...parts, workConfig: { ...(parts.workConfig as object ?? {}), [slotKey]: worker } }, project.mode)[slotKey];
    if (wanted !== worker || worker === "off" || slotKey === "voice" || new Set(keys.map((key) => APPROVAL_KEY_OF_PART[key])).size > 1) { sendJson(res, 400, { error: "Không giao được phần này cho lựa chọn đó." }); return; }
    const unusable = assertAgentUsable(user.email, worker) ?? (isOtherAgent(worker) ? newOrdersBlocked() : null);
    if (unusable) { sendJson(res, 409, { error: unusable }); return; }
    if (toClip) parts.clipMode = { ...clipModeOf(parts), maker: worker };
    else parts.workConfig = { ...projectWorkConfig(parts, project.mode), [slotKey]: worker };
    changed = keys.some((key) => before[key] !== worker && !(worker === "exe" && rec(key).provider === "exe"));
  }
  const config = projectWorkConfig(parts, project.mode);
  const draws = keys.includes("illustrations") && drawsHere(parts, project.mode);
  if (draws) {
    if (DISABLE_WEB_RENDER) { sendJson(res, 409, { error: "Bản web không vẽ được. Mở app trên máy tính có bộ vẽ." }); return; }
    const can = (await checkLocalMaker()).drawing;
    if (!can.ok) { sendJson(res, 409, { error: can.text }); return; }
  }
  if (only && !draws && keys.every((key) => idle(key) && !held.includes(key)) && !(keys.includes("video") && clipOn) && !keys.some((key) => isAgentValue(config[APPROVAL_KEY_OF_PART[key]]) || (key === "video" && config.video === "exe"))) { sendJson(res, 409, { error: "Phần này chưa chọn người làm. Bấm Giao lại hoặc mở Setup video để chọn." }); return; }
  // Đã đổi sang Clip nhỏ trong lúc dừng: bỏ lệnh làm cả video, chia clip lại từ đầu.
  const toClips = keys.includes("video") && clipOn && !clipPlanOf(parts);
  const byClip = keys.includes("video") && clipOn && !!clipPlanOf(parts);
  // Chủ có thể đã đổi người làm trong lúc dừng: lệnh sửa đi theo người đang chọn, máy làm thì bỏ lệnh.
  const refile = (paused?.orders ?? []).filter((o) => keys.includes(o.part) && !(toClips && o.part === "video") && !(byClip && o.part === "video") && isAgentValue(config[APPROVAL_KEY_OF_PART[o.part]])).map((o) => {
    const { agentId: _a, ...payload } = o.payload;
    return { ...o, payload: { ...payload, ...agentIdOf(config[APPROVAL_KEY_OF_PART[o.part]]) } as Record<string, unknown> };
  });
  const cannot = refile.map((o) => config[APPROVAL_KEY_OF_PART[o.part]]).map((who) => assertAgentUsable(user.email, who) ?? (isOtherAgent(who) ? newOrdersBlocked() : null)).find(Boolean);
  if (cannot) { sendJson(res, 409, { error: cannot }); return; }
  if (changed || body.worker !== undefined) updateProjectParts(projectId, JSON.stringify(parts));
  // Phần lỗi hoặc chưa làm có thể còn nằm trong lệnh gộp cũ: rút ra, không để hai lệnh cho một việc.
  const loose = keys.filter((key) => !held.includes(key));
  if (loose.length) withdrawParts(projectId, parts, loose, false, "Đã thay bằng lệnh mới.");
  // AFF: chưa có voice thì video về "Chưa làm", có voice app tự giao.
  const again = keys.filter((key) => !refile.some((o) => o.part === key) && !(key === "video" && (byClip || toClips || affVideoWaits(project, parts))));
  const forAgents = Object.fromEntries(Object.entries(config).map(([key, who]) => [key, isAgentValue(who) && again.some((k) => APPROVAL_KEY_OF_PART[k] === key) ? who : "off"]));
  const from = changed ? [...new Set(Object.values(before).filter(Boolean))].map((who) => (isAgentValue(who) ? agentName(who) : "")).filter(Boolean).join(", ") || "Máy của chủ" : "";
  if (Object.values(forAgents).some(isAgentValue)) {
    const { waitForScript: _w, agentId: _a, ...main } = paused?.main ?? {};
    const cc = (parts.characterConfig ?? {}) as { character?: string; outfit?: string };
    const aff = project.mode === "affiliate" ? { character: cc.character || "Ômaichi", outfit: cc.outfit || "", ...main } : {};
    const filed = fileOwnerOrder(user, { kind: "story_production", payload: { ...aff, projectId, mode: project.mode === "affiliate" ? "affiliate" : "content", title: project.title || project.topic || "", parts: forAgents, aspectRatio: project.aspect_ratio, targetDurationSec: project.target_duration_sec, resume: true, ...(from ? { handover: from } : {}), ...(body.redraw === true ? { redraw: true } : {}) } });
    // Agent đang tắt hoặc hết hạn: báo lý do, dự án vẫn ở trạng thái tạm dừng.
    if (filed.code >= 400) { sendJson(res, filed.code, filed.data); return; }
    parts = readProjectParts(getProject(projectId) ?? project);
  }
  // Agent chưa đọc lệnh dừng mà vẫn là người làm thì rút lệnh dừng, khỏi nhận hai lệnh ngược nhau.
  // Đã giao cho người khác thì người cũ vẫn phải đọc lệnh dừng.
  for (const r of listPendingClaudeRequests()) {
    const payload = safeParseJson(r.payload_json) as Record<string, unknown>;
    if (r.kind !== "part_cancelled" || payload.projectId !== projectId || !Array.isArray(payload.paused)) continue;
    const reader = isOtherAgent(payload.agentId) ? String(payload.agentId) : "Muse";
    const stays = (payload.paused as string[]).filter((key) => !keys.includes(key) || (key === "video" && clipOn ? clipModeOf(parts).maker : config[APPROVAL_KEY_OF_PART[key]]) !== reader);
    if (!stays.length) updateClaudeRequest(r.id, { status: "failed", result_note: "Chủ đã cho làm tiếp." }, true);
    else if (stays.length < payload.paused.length) updateClaudeRequestPayload(r.id, buildOrder(r.owner_email, r.kind, { ...payload, part: stays[0], paused: stays }));
  }
  const now = new Date().toISOString();
  for (const o of refile) {
    const request = createClaudeRequest({ ownerEmail: user.email, kind: o.kind, payload: o.payload });
    const who = config[APPROVAL_KEY_OF_PART[o.part]];
    parts[o.part] = { ...rec(o.part), ...(o.payload.assembleOnly === true || changed ? NO_PROGRESS : {}), provider: who, status: "doing", note: "Làm tiếp sau khi tạm dừng", [o.kind === "part_revise" ? "revisionRequestId" : o.kind === "part_approved" ? "approvedRequestId" : "requestId"]: request.id, updatedAt: now };
  }
  if (refile.some((o) => o.payload.assembleOnly === true)) parts.workConfig = config;
  const exeCan = !DISABLE_WEB_RENDER;
  const voice = keys.includes("voice") && !isAgentValue(config.voice), video = keys.includes("video") && !byClip && !toClips && !isAgentValue(config.video);
  // Chỉ nối lại video mà voice hoặc tranh chưa xong: để "Chưa làm", đủ rồi app tự ghép.
  const early = project.mode !== "affiliate" && !paused?.timeline && (partStatus(parts, "voice") === "doing" || (only && (partStatus(parts, "voice") !== "done" || (config.illustrations !== "off" && partStatus(parts, "illustrations") !== "done"))));
  // Có voice thì đọc nốt voice trước, video tự ghép sau.
  const mine = !exeCan ? "" : voice ? "voice" : video && !early ? "video" : "";
  const redo = body.redraw === true ? { redo: listScenes(projectId).map((_, i) => ({ n: i + 1, seed: 100 + (Date.now() % 1_000_000) })) } : {};
  for (const key of keys) if (idle(key)) parts[key] = (key === "video" && byClip) || (key === "illustrations" && draws)
    ? { ...rec(key), ...(changed ? NO_PROGRESS : {}), status: "doing", note: changed ? "" : "Làm tiếp sau khi tạm dừng", ...(key === "illustrations" ? { provider: "exe", clipLimit: true, machine: os.hostname(), ...redo } : {}), updatedAt: now }
    : key === mine
    ? { ...rec(key), ...(changed ? { ...NO_PROGRESS, provider: "exe" } : {}), status: "doing", note: key === "voice" ? EXE_BUSY_NOTES.voice : paused?.timeline ? EXE_BUSY_NOTES.timeline : EXE_BUSY_NOTES.render, updatedAt: now }
    : { ...rec(key), ...(key === "video" && config.video === "exe" ? { provider: "exe" } : {}), status: "todo", note: "", updatedAt: now };
  if (byClip && changed) {
    // Clip người cũ báo lỗi thì người mới nhận luôn.
    const plan = clipPlanOf(parts)!, slot: ClipSlotName = plan.status === "frames" ? "frame" : "clip";
    for (const item of plan.items) if (item[slot].status === "error") item[slot] = { ...item[slot], status: "doing", note: "" };
  }
  // Lưu trước rồi mới bỏ dấu tạm dừng: nhật ký nhìn dấu này để biết là "Tiếp tục".
  updateProjectParts(projectId, JSON.stringify(parts));
  parts = readProjectParts(getProject(projectId) ?? project);
  if (rest.length) {
    const { job: _j, folder: _f, timeline: _l, ...kept } = (parts.paused ?? {}) as Record<string, unknown>;
    const jobStays = rest.some((key) => key === "voice" || key === "video") && !mine;
    parts.paused = { ...kept, ...(jobStays ? parts.paused as object : {}), parts: rest, orders: (paused?.orders ?? []).filter((o) => rest.includes(o.part)) };
  } else delete parts.paused;
  updateProjectParts(projectId, JSON.stringify(parts));
  for (const key of keys) clearPartNotices(user.email, projectId, key);
  if (byClip) continueClipPlan(projectId);
  if (draws) kickDrawing(projectId);
  if (toClips && !keys.includes("voice")) clipPlanAfterVoice(projectId);
  if (mine) {
    const job = createRenderJob(projectId);
    void (async () => {
      // Lần chạy trước còn dở một cảnh: đợi nó dừng hẳn, hai job không ghi chung một thư mục.
      while (paused?.job && liveJobs.has(paused.job)) await new Promise((done) => setTimeout(done, 500));
      if (getRenderJob(job.id)?.status !== "queued") return;
      if (mine === "voice") startAudioJob(projectId, job.id, paused?.folder);
      else if (paused?.timeline) startTimelineRenderJob(projectId, job.id);
      else startRenderJob(projectId, job.id, paused?.folder, true);
    })();
  }
  emitDesktopDataChanged();
  invalidateStatsCache(user.email);
  sendJson(res, 200, { ok: true, project: getProject(projectId) });
}

/** Lệnh đang mở mới nhất của một phần việc. */
function openOrderOfPart(rec: Record<string, unknown>) {
  return [rec.revisionRequestId, rec.approvedRequestId, rec.requestId]
    .flatMap((id) => (typeof id === "string" ? getClaudeRequest(id) ?? [] : []))
    .filter((r) => r.status === "pending")
    .sort((x, y) => y.created_at.localeCompare(x.created_at))[0];
}
/** Lệnh mà lần nộp này thuộc về: làm lại là lệnh mới nên được báo lại. */
const orderIdOfPart = (rec: Record<string, unknown>) => openOrderOfPart(rec)?.id ?? (typeof rec.requestId === "string" ? rec.requestId : "");
/** Phần đang xử lý → lệnh giao lúc nào, agent nhận lúc nào (cho dòng tiến độ). */
function partOrdersOf(project: ProjectRecord) {
  const out: Record<string, { at: string; pickedAt: string | null }> = {};
  if (!project.parts_json?.includes('"status":"doing"')) return out;
  const parts = readProjectParts(project);
  for (const key of PROJECT_PART_KEYS) {
    const rec = (parts[key] && typeof parts[key] === "object" ? parts[key] : {}) as Record<string, unknown>;
    const clips = key === "video" && clipModeOf(parts).enabled && clipPlanOf(parts);
    const order = rec.status !== "doing" ? undefined : clips
      ? listPendingClaudeRequests().filter((r) => CLIP_ORDER_KINDS.includes(r.kind) && (safeParseJson(r.payload_json) as Record<string, unknown>).projectId === project.id).at(-1)
      : openOrderOfPart(rec);
    if (!order) continue;
    const payload = safeParseJson(order.payload_json) as Record<string, unknown>;
    out[key] = { at: String(payload.assignedAt ?? order.created_at), pickedAt: typeof payload.pickedAt === "string" ? payload.pickedAt : null };
  }
  return out;
}

/** POST /api/projects/:id/parts/:part/reject { reason } — chủ bấm ❌ Từ
 *  chối trên phần "Chờ duyệt" (hoặc đã Xong) kèm lý do. Quy tắc cố định
 *  (chốt 2026-12-11): phần của agent → filed lệnh part_revise ghi rõ LÝ DO
 *  + bản cũ, agent CHỈ sửa đúng chỗ đó rồi nộp lại (cổng duyệt đưa về Chờ
 *  duyệt lần nữa). Phần do exe/tay làm → về "Chưa triển khai" kèm lý do. */
async function handleRejectProjectPart(req: IncomingMessage, res: ServerResponse, projectId: string, part: string) {
  const user = requireUser(req, res);
  if (!user) return;
  const project = getUserProject(user.email, projectId);
  if (!project) { sendJson(res, 404, { error: "Project not found" }); return; }
  if (!APPROVAL_KEY_OF_PART[part]) { sendJson(res, 400, { error: "Phần việc không hợp lệ" }); return; }
  const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
  const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 2000) : "";
  if (!reason) { sendJson(res, 400, { error: "Cần ghi lý do từ chối — agent chỉ sửa theo đúng lý do này." }); return; }
  let parts: Record<string, unknown> = {};
  try { parts = project.parts_json ? JSON.parse(project.parts_json) as Record<string, unknown> : {}; } catch { parts = {}; }
  const prev = (parts[part] && typeof parts[part] === "object" ? parts[part] : {}) as Record<string, unknown>;
  if (prev.status !== "review" && prev.status !== "done") { sendJson(res, 409, { error: "Chỉ từ chối được phần đang Chờ duyệt hoặc đã Xong" }); return; }
  const now = new Date().toISOString();
  const byAgent = agentExists(prev.provider);
  let requestId: string | null = null;
  if (byAgent) {
    // Lệnh sửa cũ chưa làm của cùng phần → thay bằng lệnh mới (không chồng 2 lệnh).
    for (const r of listPendingClaudeRequests()) {
      if (r.kind !== "part_revise" && r.kind !== "part_approved") continue;
      try {
        const pl = JSON.parse(r.payload_json) as Record<string, unknown>;
        if (pl.projectId === projectId && pl.part === part) updateClaudeRequest(r.id, { status: "failed", result_note: "Đã thay bằng lệnh sửa mới." });
      } catch { /* payload lỗi — bỏ qua */ }
    }
    const files = Array.isArray(prev.files) ? (prev.files as Array<Record<string, unknown>>).map((f) => ({ assetId: f.assetId, fileName: f.fileName })) : [];
    const request = createClaudeRequest({
      ownerEmail: user.email,
      kind: "part_revise",
      payload: {
        ...agentIdOf(prev.provider),
        projectId,
        part,
        projectTitle: project.title || project.topic || "",
        reason,
        previousText: typeof prev.text === "string" ? prev.text.slice(0, 20000) : "",
        previousFiles: files,
        round: (typeof prev.revisionCount === "number" ? prev.revisionCount : 0) + 1,
        instruction: `Chủ TỪ CHỐI phần "${part}" của dự án này. Lý do: "${reason}". CHỈ sửa đúng theo lý do trên, giữ nguyên mọi phần khác của bản cũ (previousText / previousFiles) và giữ nguyên các quy tắc gốc của dự án. Nộp lại bản đã sửa qua POST /api/bridge/projects/${projectId}/part-files (part="${part}") — app sẽ tự đưa về Chờ duyệt. Sau đó đóng lệnh này bằng POST /api/bridge/requests/:id/complete. Không làm phần nào khác.`,
      },
    });
    requestId = request.id;
  }
  parts[part] = {
    ...prev,
    ...NO_PROGRESS,
    status: byAgent ? "doing" : "todo",
    note: byAgent ? `Bị từ chối — agent đang sửa: ${reason}` : `Bị từ chối: ${reason}`,
    approvedAt: null,
    lastRejectReason: reason,
    lastRejectedAt: now,
    revisionCount: (typeof prev.revisionCount === "number" ? prev.revisionCount : 0) + 1,
    ...(requestId ? { revisionRequestId: requestId } : {}),
    updatedAt: now,
  };
  const updated = updateProjectParts(projectId, JSON.stringify(parts));
  clearPartNotices(user.email, projectId, part);
  emitDesktopDataChanged();
  invalidateStatsCache(user.email);
  sendJson(res, 200, { ok: true, project: updated, part, status: (parts[part] as Record<string, unknown>).status, requestId });
}

async function handleApproveContentProject(req: IncomingMessage, res: ServerResponse, projectId: string) {
  const user = requireUser(req, res);
  if (!user) return;
  const project = getUserProject(user.email, projectId);
  if (!project) {
    sendJson(res, 404, { error: "Project not found" });
    return;
  }
  if (!project.content_queue_row) {
    sendJson(res, 400, { error: "Dự án này không gắn với hàng đợi nội dung nào" });
    return;
  }
  const runningJob = getLatestJobForProject(project.id);
  if (runningJob && (runningJob.status === "queued" || runningJob.status === "running")) {
    sendJson(res, 409, { error: "Project already has a running job", job: runningJob });
    return;
  }
  const job = createRenderJob(project.id);
  startAudioJob(project.id, job.id);
  try {
    await markContentQueueDone(project.content_queue_row);
  } catch (error) {
    // Voice job already started — don't fail the request over a Sheet
    // write hiccup, just surface it so the user knows to flip it by hand.
    sendJson(res, 202, { ok: true, job, sheetWarning: error instanceof Error ? error.message : String(error) });
    return;
  }
  invalidateStatsCache(user.email);
  sendJson(res, 202, { ok: true, job });
}

/** Re-fetches the "Kịch bản" cell for a project's linked content-queue row
 *  straight from the Sheet — lets the Voice page pull in edits the user made
 *  directly in Google Sheets after the AI first generated the script, instead
 *  of the user having to copy/paste that text back into the app by hand. */
async function handleFetchContentQueueScript(req: IncomingMessage, res: ServerResponse, projectId: string) {
  const user = requireUser(req, res);
  if (!user) return;
  const project = getUserProject(user.email, projectId);
  if (!project) {
    sendJson(res, 404, { error: "Project not found" });
    return;
  }
  if (!project.content_queue_row) {
    sendJson(res, 400, { error: "Dự án này không gắn với hàng đợi nội dung nào" });
    return;
  }
  try {
    const item = await fetchContentQueueRowScript(project.content_queue_row);
    sendJson(res, 200, { ok: true, ...item });
  } catch (error) {
    sendJson(res, 502, { error: error instanceof Error ? error.message : String(error) });
  }
}

/** Same idea as handleFetchContentQueueScript but for an affiliate/product
 *  project: the user chats with an AI themselves (ChatGPT/Claude/whatever)
 *  and pastes the result into the "script_text" column (Q) of the product's
 *  own Sheet row instead of relying on the app's built-in AI call — this
 *  path never touches Gemini/OpenAI at all, so it isn't affected by quota. */
async function handleFetchProductSheetScript(req: IncomingMessage, res: ServerResponse, projectId: string) {
  const user = requireUser(req, res);
  if (!user) return;
  const project = getUserProject(user.email, projectId);
  if (!project) {
    sendJson(res, 404, { error: "Project not found" });
    return;
  }
  if (!project.product_id) {
    sendJson(res, 400, { error: "Dự án này không gắn với sản phẩm nào trong Kho sản phẩm" });
    return;
  }
  const product = getProduct(user.email, project.product_id);
  if (!product) {
    sendJson(res, 404, { error: "Không tìm thấy sản phẩm của dự án này" });
    return;
  }
  try {
    const rows = await fetchProductsFromSheet();
    const row = rows.find((r) => String(r.item_id) === String(product.item_id));
    const kichBan = row?.script_text?.trim() || "";
    sendJson(res, 200, { ok: true, kichBan });
  } catch (error) {
    sendJson(res, 502, { error: error instanceof Error ? error.message : String(error) });
  }
}

/** Lets the frontend trigger attachProductMediaToScenes standalone — needed
 *  because the Sheet-script path (handleFetchProductSheetScript's scenes,
 *  built client-side from plain pasted text) never goes through
 *  handleGenerateProjectScript, so the real-product-photo attachment that
 *  path normally gets for free has to be called explicitly here instead. */
async function handleAttachProductMedia(req: IncomingMessage, res: ServerResponse, projectId: string) {
  const user = requireUser(req, res);
  if (!user) return;
  const project = getUserProject(user.email, projectId);
  if (!project) {
    sendJson(res, 404, { error: "Project not found" });
    return;
  }
  if (!project.product_id) {
    sendJson(res, 400, { error: "Dự án này không gắn với sản phẩm nào trong Kho sản phẩm" });
    return;
  }
  const product = getProduct(user.email, project.product_id);
  if (!product) {
    sendJson(res, 404, { error: "Không tìm thấy sản phẩm của dự án này" });
    return;
  }
  await attachProductMediaToScenes(user.email, projectId, product);
  sendJson(res, 200, { ok: true, scenes: listScenes(projectId) });
}

function productToJson(p: ReturnType<typeof getProduct>) {
  if (!p) return p;
  return { ...p };
}

async function handleListProducts(req: IncomingMessage, res: ServerResponse) {
  const user = requireUser(req, res);
  if (!user) return;
  sendJson(res, 200, { products: listProducts(user.email) });
}

async function handleCreateProduct(req: IncomingMessage, res: ServerResponse) {
  const user = requireUser(req, res);
  if (!user) return;
  const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
  const itemId = String(body.itemId ?? "").trim();
  const productName = String(body.productName ?? "").trim();
  if (!itemId || !productName) {
    sendJson(res, 400, { error: "itemId và productName là bắt buộc" });
    return;
  }
  const product = createProduct({
    ownerEmail: user.email,
    itemId,
    productName,
    shopName: body.shopName ? String(body.shopName) : null,
    originalUrl: body.originalUrl ? String(body.originalUrl) : null,
    affiliateUrl: body.affiliateUrl ? String(body.affiliateUrl) : null,
    variation: body.variation ? String(body.variation) : null,
    priceReference: body.priceReference ? String(body.priceReference) : null,
    commissionType: body.commissionType ? String(body.commissionType) : null,
    keyPoints: body.keyPoints ? String(body.keyPoints) : null,
    imageUrl: body.imageUrl ? String(body.imageUrl) : null,
    mediaUrls: body.mediaUrls ? String(body.mediaUrls) : null,
    tiktokProductId: body.tiktokProductId ? String(body.tiktokProductId) : null,
    category: body.category ? String(body.category) : null,
    niche: body.niche ? String(body.niche) : null,
  });
  invalidateStatsCache(user.email);
  sendJson(res, 201, { ok: true, product });
}

async function handleUpdateProduct(req: IncomingMessage, res: ServerResponse, productId: string) {
  const user = requireUser(req, res);
  if (!user) return;
  const existing = getProduct(user.email, productId);
  if (!existing) {
    sendJson(res, 404, { error: "Product not found" });
    return;
  }
  const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
  const allowed = [
    "productName", "shopName", "originalUrl", "affiliateUrl", "variation", "priceReference",
    "commissionType", "keyPoints", "imageUrl", "category", "niche", "status", "videoFile", "tiktokPostUrl", "tiktokProductId", "viewsClicksOrders", "commission",
    "mediaUrls",
  ] as const;
  const fieldMap: Record<string, string> = {
    productName: "product_name", shopName: "shop_name", originalUrl: "original_url", affiliateUrl: "affiliate_url",
    variation: "variation", priceReference: "price_reference", commissionType: "commission_type", keyPoints: "key_points",
    imageUrl: "image_url", category: "category", niche: "niche", status: "status", videoFile: "video_file", tiktokPostUrl: "tiktok_post_url", tiktokProductId: "tiktok_product_id", viewsClicksOrders: "views_clicks_orders", commission: "commission",
    mediaUrls: "media_urls",
  };
  const updates: Record<string, string | number | null> = {};
  for (const key of allowed) {
    if (body[key] !== undefined) updates[fieldMap[key]] = body[key] === null ? null : String(body[key]);
  }
  // Boolean, not string — handled separately so it lands as a real 0/1 in the
  // INTEGER column instead of the literal string "true"/"false".
  if (typeof body.factSheetApproved === "boolean") {
    updates.fact_sheet_approved = body.factSheetApproved ? 1 : 0;
  }
  // pinned_at tracks when it was pinned so multiple pinned products can be
  // ordered most-recently-pinned-first on the public storefront.
  if (typeof body.pinned === "boolean") {
    updates.pinned = body.pinned ? 1 : 0;
    updates.pinned_at = body.pinned ? new Date().toISOString() : null;
  }
  const product = updateProduct(productId, updates as never);
  invalidateStatsCache(user.email);
  sendJson(res, 200, { ok: true, product: productToJson(product) });
  // Pin/unpin should reflect on the public storefront right away rather than
  // waiting for the next Google Sheet sync (the only other thing that
  // rebuilds the static Vercel mirror) — that's the whole point of pinning
  // something while actively promoting it.
  if ("pinned" in updates) void triggerVercelShopRebuild();
}

async function handleGenerateProductFactSheet(req: IncomingMessage, res: ServerResponse, productId: string) {
  const user = requireUser(req, res);
  if (!user) return;
  const product = getProduct(user.email, productId);
  if (!product) {
    sendJson(res, 404, { error: "Product not found" });
    return;
  }
  const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
  const aiProvider = body.aiProvider === "openai" ? "openai" : "gemini";
  try {
    const factSheet = await generateProductFactSheet({
      productName: product.product_name,
      shopName: product.shop_name,
      priceReference: product.price_reference,
      keyPoints: product.key_points,
      category: product.category,
    }, aiProvider);
    // Regenerating resets approval — a person must look at the new claims
    // again before they can ground a script, same as the first time.
    const updated = updateProduct(productId, {
      fact_sheet_json: JSON.stringify(factSheet),
      fact_sheet_approved: 0,
    });
    sendJson(res, 200, { ok: true, product: productToJson(updated), factSheet });
  } catch (error) {
    sendJson(res, 500, { error: error instanceof Error ? error.message : String(error) });
  }
}

async function handleGenerateProductConcepts(req: IncomingMessage, res: ServerResponse, productId: string) {
  const user = requireUser(req, res);
  if (!user) return;
  const product = getProduct(user.email, productId);
  if (!product) {
    sendJson(res, 404, { error: "Product not found" });
    return;
  }
  const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
  const aiProvider = body.aiProvider === "openai" ? "openai" : "gemini";
  try {
    // Reuses the same fact-sheet-aware facts block the script generator
    // grounds on, so a concept's scriptPrompt is built from the same
    // reviewed facts it will later be scripted against.
    const concepts = await generateProductConcepts(product.product_name, buildProductFacts(product), aiProvider);
    sendJson(res, 200, { ok: true, concepts });
  } catch (error) {
    sendJson(res, 500, { error: error instanceof Error ? error.message : String(error) });
  }
}

/** Paste-a-link autofill for the Add Product modal, BEFORE a product row
 *  even exists yet — handleFetchShopeeGallery below needs an already-saved
 *  product id, which is no help while still filling out the form (that's
 *  also the flow that requires manually typing a "mã ảo" item_id first,
 *  the exact friction this endpoint removes). item_id only needs regex-
 *  parsing the URL (deriveShopeeItemId) — no network call, so it always
 *  succeeds for a well-formed Shopee link regardless of Shopee's own
 *  scraping defenses. name/price/shopName/imageUrl come from
 *  fetchShopeeGallery's unofficial endpoint call, which is genuinely
 *  best-effort (Shopee 403s it often — see the UI copy next to the
 *  existing gallery-fetch button) — the response reports which parts came
 *  back so the frontend can tell the user exactly what still needs typing. */
async function handleFetchShopeeInfo(req: IncomingMessage, res: ServerResponse) {
  const user = requireUser(req, res);
  if (!user) return;
  const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
  const url = typeof body.url === "string" ? body.url.trim() : "";
  if (!url) {
    sendJson(res, 400, { error: "Thiếu link sản phẩm Shopee." });
    return;
  }
  const itemId = deriveShopeeItemId(url);
  if (!itemId) {
    sendJson(res, 400, { error: "Không nhận ra định dạng link Shopee — kiểm tra lại link gốc sản phẩm." });
    return;
  }
  const gallery = await fetchShopeeGallery(url);
  sendJson(res, 200, {
    ok: true,
    itemId,
    name: gallery.name ?? null,
    price: gallery.price ?? null,
    shopName: gallery.shopName ?? null,
    imageUrl: gallery.imageUrls[0] ?? null,
  });
}

async function handleFetchShopeeGallery(req: IncomingMessage, res: ServerResponse, productId: string) {
  const user = requireUser(req, res);
  if (!user) return;
  const product = getProduct(user.email, productId);
  if (!product) {
    sendJson(res, 404, { error: "Product not found" });
    return;
  }
  if (!product.original_url) {
    sendJson(res, 400, { error: "Sản phẩm chưa có Link gốc Shopee — không có gì để lấy ảnh." });
    return;
  }
  const gallery = await fetchShopeeGallery(product.original_url);
  if (!gallery.imageUrls.length && !gallery.videoUrls.length) {
    sendJson(res, 200, { ok: true, added: 0, product: productToJson(product) });
    return;
  }
  let existing: string[] = [];
  try {
    const parsed = JSON.parse(product.media_urls ?? "[]") as unknown;
    if (Array.isArray(parsed)) existing = parsed.filter((u): u is string => typeof u === "string");
  } catch { /* malformed row — start fresh */ }
  const merged = Array.from(new Set([...existing, ...gallery.imageUrls, ...gallery.videoUrls]));
  // The cover thumbnail (image_url — what actually renders on the shop
  // page's product card) is a separate field from this gallery and was
  // never set by this endpoint, so a product could have a full media
  // gallery and still show no image on the public site. Backfill it from
  // the gallery's first real photo whenever it's still empty, without
  // touching an image_url someone already set on purpose.
  const imageUrlUpdate = !product.image_url && gallery.imageUrls[0] ? { image_url: gallery.imageUrls[0] } : {};
  const updated = updateProduct(productId, { media_urls: JSON.stringify(merged), ...imageUrlUpdate });
  sendJson(res, 200, { ok: true, added: merged.length - existing.length, product: productToJson(updated) });
}

/** Xóa hẳn một file trong thùng rác. Trả về false nếu file đã được dùng lại: chỉ bỏ khỏi thùng rác. */
async function purgeFileTrash(entry: FileTrash): Promise<boolean> {
  const id = entry.ref.slice(entry.ref.indexOf(":") + 1);
  const usedAgain = entry.ref.startsWith("asset:") ? Boolean(getAsset(id)) && !getAsset(id)!.trashed_at
    : entry.ref.startsWith("job:") ? Boolean(getRenderJob(id)?.video_path) && !getRenderJob(id)!.trashed_at
      : collectKnownR2Paths(entry.ownerEmail).has(entry.uri);
  if (usedAgain) { await forgetFileTrash(entry); return false; }
  await deleteSweepItem({ ref: entry.ref, uri: entry.uri, fileName: entry.name });
  invalidateStorageScan();
  await saveFileTrash({ ...entry, purgedAt: new Date().toISOString() });
  return true;
}

async function restoreFileTrash(entry: FileTrash): Promise<void> {
  const id = entry.ref.slice(entry.ref.indexOf(":") + 1);
  if (entry.ref.startsWith("asset:") && getAsset(id)) updateAssetStorage(id, { trashed_at: null });
  if (entry.ref.startsWith("job:") && getRenderJob(id)) updateRenderJob(id, { trashed_at: null });
  await forgetFileTrash(entry);
}

/** Quá 7 ngày thì xóa hẳn; tên file còn giữ 60 ngày để tra lại. */
async function sweepFileTrash(now = Date.now()): Promise<void> {
  if (!isR2Configured()) return;
  const day = 86_400_000;
  for (const owner of listTrashOwners()) {
    for (const entry of await listFileTrash(owner)) {
      try {
        if (!entry.purgedAt) { if (now - Date.parse(entry.at) >= TRASH_DAYS * day) await purgeFileTrash(entry); }
        else if (now - Date.parse(entry.purgedAt) > 60 * day) await forgetFileTrash(entry);
      } catch (error) { console.error(`[file-trash] ${entry.id} failed:`, error instanceof Error ? error.message : String(error)); }
    }
  }
}

/** GET /api/trash, GET /api/trash/preview, POST /api/trash, POST /api/trash/:id/restore, DELETE /api/trash/:id */
async function handleTrash(req: IncomingMessage, res: ServerResponse, url: URL, id: string | undefined, restore: boolean) {
  const user = requireUser(req, res);
  if (!user) return;
  const changed = () => { invalidateStatsCache(user.email); emitDesktopDataChanged(); emitNotificationsChanged(); };
  try {
    if (req.method === "GET" && !id) {
      const [entries, files] = await Promise.all([listTrash(user.email), listFileTrash(user.email)]);
      const titles = new Map(files.length ? listProjects(user.email, true).map((p) => [p.id, p.title || p.topic]) : []);
      sendJson(res, 200, {
        ok: true, days: TRASH_DAYS,
        files: files.map((e) => ({
          id: e.id, label: e.name, at: e.at, purgedAt: e.purgedAt, bytes: e.bytes, orders: 0, projects: [], product: false, content: null, sheet: null, sheetError: "",
          file: e.ref.startsWith("orphan:") ? "File mồ côi, không dự án nào dùng" : `File của dự án: ${titles.get(e.projectId ?? "") ?? "không rõ"}`,
        })),
        items: entries.filter((e) => !e.purgedAt).map((e) => ({ id: e.id, label: e.label, at: e.at, bytes: e.bytes, projects: e.projects.length, product: Boolean(e.product), content: Boolean(e.content) })),
        // Bảng ở màn Quản lý dung lượng: cả mục đang giữ lẫn mục đã xóa hẳn (lưu vết 60 ngày).
        log: entries.map((e) => ({
          id: e.id, label: e.label, at: e.at, purgedAt: e.purgedAt, bytes: e.bytes, orders: e.orders,
          projects: e.projects.map((p) => p.title), contents: trashContents(e),
          product: Boolean(e.product || e.sheet || (!e.projects.length && !e.content)), content: e.content?.topic ?? null,
          sheet: e.sheet?.pending || e.content?.pending ? "pending" : e.sheet || e.content ? "done" : e.keepRows?.length ? "kept" : null,
          sheetError: e.sheetError ?? "",
        })),
        sheetOwed: entries.filter((e) => e.sheet?.pending || e.content?.pending).map((e) => ({ label: e.label, reason: e.sheetError ?? "" })),
      });
      return;
    }
    if (req.method === "GET" && id === "preview") {
      const q = url.searchParams, row = Number(q.get("contentRow"));
      const target: TrashTarget = { projectId: q.get("projectId") || undefined, productId: q.get("productId") || undefined, contentRow: row > 0 ? row : undefined, contentTopic: q.get("topic") ?? undefined };
      const preview = target.projectId || target.productId || target.contentRow ? await previewTrash(user.email, target, sanitizeFileName) : null;
      if (!preview) { sendJson(res, 404, { error: "Mục này không còn trong app." }); return; }
      sendJson(res, 200, { ok: true, days: TRASH_DAYS, ...preview });
      return;
    }
    await mergeBridgeTablesFromPostgres().catch((error) => console.error("Bridge merge failed:", error instanceof Error ? error.message : String(error)));
    if (req.method === "POST" && !id) {
      const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
      const content = body.content as { row?: unknown; topic?: unknown } | undefined;
      const entry = await moveToTrash(user.email, {
        projectIds: Array.isArray(body.projectIds) ? body.projectIds.filter((x): x is string => typeof x === "string") : [],
        productId: typeof body.productId === "string" ? body.productId : undefined,
        content: content && Number(content.row) > 1 ? { row: Number(content.row), topic: String(content.topic ?? "") } : undefined,
        label: typeof body.label === "string" ? body.label.slice(0, 200) : undefined,
      }, sanitizeFileName);
      if (body.permanent === true) await purgeTrash(entry, sanitizeFileName);
      changed();
      sendJson(res, 200, { ok: true, id: entry.id, orders: entry.orders, sheetOwed: Boolean(entry.sheet?.pending || entry.content?.pending), sheetError: entry.sheetError ?? "" });
      return;
    }
    if (id?.startsWith("file-")) {
      const file = (await listFileTrash(user.email)).find((e) => e.id === id && !e.purgedAt);
      if (!file) { sendJson(res, 404, { error: "Mục này không còn trong thùng rác." }); return; }
      if (req.method === "POST" && restore) await restoreFileTrash(file);
      else if (req.method === "DELETE") {
        if (!await purgeFileTrash(file)) { sendJson(res, 409, { error: "File này đang được dự án dùng lại nên không xóa, đã đưa ra khỏi thùng rác." }); return; }
      } else { sendJson(res, 405, { error: "Không có thao tác này." }); return; }
      changed();
      sendJson(res, 200, { ok: true });
      return;
    }
    const entry = id ? (await listTrash(user.email)).find((e) => e.id === id) : undefined;
    if (!entry || (entry.purgedAt && req.method === "DELETE")) { sendJson(res, 404, { error: "Mục này không còn trong thùng rác." }); return; }
    if (req.method === "POST" && restore) await restoreTrash(entry);
    else if (req.method === "DELETE") await purgeTrash(entry, sanitizeFileName);
    else { sendJson(res, 405, { error: "Không có thao tác này." }); return; }
    changed();
    sendJson(res, 200, { ok: true });
  } catch (error) {
    sendJson(res, (error as { statusCode?: number }).statusCode ?? 502, { error: error instanceof Error ? error.message : String(error) });
  }
}

// Thùng rác: quá 7 ngày thì xóa hẳn. PC và máy chủ đều chạy, mỗi nơi dọn file của mình.
const runTrashSweep = () => void sweepFileTrash().catch((error) => console.error("[file-trash] sweep failed:", error instanceof Error ? error.message : String(error))).then(() => sweepTrash(sanitizeFileName)).then((n) => { if (n) emitDesktopDataChanged(); }).catch((error) => console.error("[trash] sweep failed:", error instanceof Error ? error.message : String(error)));
setTimeout(runTrashSweep, 3 * 60_000).unref();
setInterval(runTrashSweep, 6 * 3_600_000).unref();

async function handleDeleteProduct(req: IncomingMessage, res: ServerResponse, productId: string) {
  const user = requireUser(req, res);
  if (!user) return;
  const ok = deleteProduct(user.email, productId);
  if (!ok) {
    sendJson(res, 404, { error: "Product not found" });
    return;
  }
  invalidateStatsCache(user.email);
  sendJson(res, 200, { ok: true });
}

/** Pull rows from the Google Sheet (input fields only) and push local
 *  status/result fields back — one button covers both directions, matching
 *  the "Sheet owns input, app owns output" split so neither side clobbers
 *  the other's fields. */
// One-off diagnostic: shows exactly what fetchProductsFromSheet() reads
// right now for a given set of item_ids, straight from the Apps Script GET
// — no DB round-trip, so it can't be masked by upsertProductFromSheet's
// "keep the local value" fallback for a blank cell. Needed because a normal
// sync's local-DB state can look fine even if the Sheet itself never
// actually received a push (that fallback protects local data either way).
async function handleDebugSheetRows(req: IncomingMessage, res: ServerResponse) {
  const user = requireUser(req, res);
  if (!user) return;
  const url = new URL(req.url ?? "", "http://localhost");
  const idsParam = url.searchParams.get("item_ids");
  const wanted = idsParam ? new Set(idsParam.split(",").map((s) => s.trim())) : null;
  try {
    const rows = await fetchProductsFromSheet();
    // Apps Script returns a Sheet cell that looks like a plain number as a
    // JS number, not a string (same quirk handled in handleSyncProducts) —
    // item_id must be stringified before comparing against the query's
    // string set, or every numeric-looking item_id silently matches nothing.
    const filtered = wanted ? rows.filter((r) => wanted.has(String(r.item_id))) : rows;
    sendJson(res, 200, {
      ok: true,
      totalRowsInSheet: rows.length,
      rows: filtered.map((r) => ({ row: r._row, item_id: r.item_id, product_name: r.product_name, image_url: r.image_url, price_reference: r.price_reference, shop_name: r.shop_name, original_url: r.original_url })),
    });
  } catch (error) {
    sendJson(res, 502, { error: error instanceof Error ? error.message : "Sheet read failed" });
  }
}

// Writes product_name/image_url/price_reference straight to a Sheet row by
// item_id, bypassing fetchShopeeGallery entirely — the escape hatch for rows
// Shopee's own anti-bot has blocked the unofficial item/get API from ever
// reading, where the data has to come from somewhere else (a logged-in
// browser session reading the real product page) instead.
async function handleManualFillProduct(req: IncomingMessage, res: ServerResponse) {
  const user = requireUser(req, res);
  if (!user) return;
  const body = (await readJsonBody(req).catch(() => ({}))) as {
    item_id?: unknown;
    row?: unknown;
    new_item_id?: unknown;
    product_name?: unknown;
    image_url?: unknown;
    price_reference?: unknown;
    shop_name?: unknown;
    category?: unknown;
  };
  const itemId = typeof body.item_id === "string" || typeof body.item_id === "number" ? String(body.item_id) : "";
  const explicitRow = typeof body.row === "number" ? body.row : undefined;
  if (!itemId && !explicitRow) {
    sendJson(res, 400, { error: "Thiếu item_id hoặc row" });
    return;
  }
  try {
    const rows = await fetchProductsFromSheet();
    // Matching by row number (not item_id) is the only way to fix a row
    // whose item_id itself is wrong — e.g. two different Sheet rows ended
    // up sharing the same item_id (a mis-derived/mis-typed collision), so
    // looking that id up would find the WRONG row (or the right one
    // ambiguously). Only used for this kind of surgical correction.
    const row = explicitRow ? rows.find((r) => r._row === explicitRow) : rows.find((r) => String(r.item_id) === itemId);
    if (!row || !row._row) {
      sendJson(res, 404, { error: explicitRow ? `Không tìm thấy dòng số ${explicitRow} trong Sheet` : `Không tìm thấy dòng nào trong Sheet có item_id=${itemId}` });
      return;
    }
    const fill: SheetRowFill = { row: row._row };
    if (typeof body.new_item_id === "string" && body.new_item_id.trim()) fill.item_id = body.new_item_id.trim();
    if (typeof body.product_name === "string" && body.product_name.trim()) fill.product_name = body.product_name.trim();
    if (typeof body.image_url === "string" && body.image_url.trim()) fill.image_url = body.image_url.trim();
    if (typeof body.price_reference === "string" || typeof body.price_reference === "number") {
      const p = String(body.price_reference).trim();
      if (p) fill.price_reference = p;
    }
    if (typeof body.shop_name === "string" && body.shop_name.trim()) fill.shop_name = body.shop_name.trim();
    if (typeof body.category === "string" && body.category.trim()) fill.category = body.category.trim();
    const updated = await fillSheetRowFields([fill]);
    const syncResult = await syncProductsWithSheet(user.email).catch(() => null);
    sendJson(res, 200, { ok: true, row: row._row, updated, syncResult });
  } catch (error) {
    sendJson(res, 502, { error: error instanceof Error ? error.message : "Ghi vào Sheet thất bại" });
  }
}

// Shared by handleSyncProducts and handleAutoFetchImages — pull whatever the
// Sheet currently has into the local DB, then push back the local fields the
// app itself owns/enriches (render progress + fetched image/price). Throws
// only for the pull half; a push failure is reported via pushError instead,
// since pulled rows are already committed by the time push could fail and
// must not be hidden from the caller.
async function syncProductsWithSheet(
  ownerEmail: string,
): Promise<{ pulled: number; pushed: number; pruned: number; pushError: string | null; sheetItemIds: string[]; sheetRowsLite: Array<{ item_id: string; product_name: string }> }> {
  let pulled = 0;
  // Trước khi đọc Sheet: xóa nốt dòng còn nợ của sản phẩm chủ đã xóa.
  const blocked = await blockedItemIds(ownerEmail);
  const sheetRows = await fetchProductsFromSheet();
  // Google Sheets cells that look like plain numbers (e.g. a price typed as
  // 16.901 with VN locale) come back from Apps Script as a JS number, not a
  // string. Binding a raw number to a SQLite TEXT column triggers SQLite's
  // own numeric-affinity formatting, which stringifies whole numbers with a
  // trailing ".0" (16901 -> "16901.0"). Force everything to a clean string
  // at the sync boundary so that quirk never reaches the database.
  const asText = (v: unknown): string | undefined => {
    if (v === undefined || v === null || v === "") return undefined;
    return typeof v === "number" ? String(v) : String(v).trim();
  };
  const sheetItemIds = new Set<string>();
  const sheetRowsLite: Array<{ item_id: string; product_name: string }> = [];
  for (const row of sheetRows) {
    const itemId = asText(row.item_id);
    if (!itemId || blocked.has(itemId)) continue;
    sheetItemIds.add(itemId);
    sheetRowsLite.push({ item_id: itemId, product_name: asText(row.product_name) ?? "" });
    upsertProductFromSheet(ownerEmail, {
      item_id: itemId,
      product_name: asText(row.product_name),
      shop_name: asText(row.shop_name),
      original_url: asText(row.original_url),
      affiliate_url: asText(row.affiliate_url),
      variation: asText(row.variation),
      price_reference: asText(row.price_reference),
      commission_type: asText(row.commission_type),
      key_points: asText(row.key_points),
      image_url: asText(row.image_url),
      category: asText(row.category),
      niche: asText(row.niche),
    });
    pulled++;
  }

  // A local product whose own item_id no longer exists in the Sheet is a
  // stale duplicate ONLY when there's positive proof of that — its
  // original_url resolves to a Shopee item_id that DOES currently exist in
  // the Sheet under a different item_id (e.g. the user cleared an old
  // placeholder like "Sp1" and the same product's row got reassigned a
  // fresh Shopee-derived id elsewhere). A local product with no
  // original_url (e.g. a manually-added TikTok-only product that was never
  // meant to have a Sheet row at all) or whose derived id isn't in the
  // Sheet is left alone — deleting those would be real data loss, not
  // cleanup.
  let pruned = 0;
  if (sheetItemIds.size > 0) {
    const localAfterPull = listProducts(ownerEmail);
    const localIdByItemId = new Map(localAfterPull.map((p) => [p.item_id, p.id]));
    const staleIds: string[] = [];
    for (const p of localAfterPull) {
      if (sheetItemIds.has(p.item_id) || !p.original_url) continue;
      const derivedId = deriveShopeeItemId(p.original_url);
      if (!derivedId || derivedId === p.item_id || !sheetItemIds.has(derivedId)) continue;
      const targetId = localIdByItemId.get(derivedId);
      // Carry over render status/video/TikTok links/click history onto the
      // row the same product now lives under before dropping the old one —
      // without this, a product that was already rendered/posted would
      // silently revert to "Chưa tạo" with its video and click count gone.
      if (targetId) transferProductProgress(ownerEmail, p.id, targetId);
      staleIds.push(p.id);
    }
    if (staleIds.length) {
      deleteProductsByIds(ownerEmail, staleIds);
      await deletePostgresProductsById(staleIds).catch(() => {});
      pruned = staleIds.length;
    }
  }

  let pushed = 0;
  let pushError: string | null = null;
  try {
    const local = listProducts(ownerEmail);
    // image_url/price_reference are data-enrichment fields (e.g. auto-fetched
    // from the product's Shopee link), not render-progress fields like the
    // rest of this push — a product still sitting at "Chưa tạo" can still
    // have a freshly-fetched image worth pushing back, so it needs its own
    // half of the filter rather than piggybacking on the progress check.
    const pushUpdates = local
      // niche joins the filter for the same reason as image_url: a product
      // classified into a ngách inside the app should reach the Sheet even
      // while it is still "Chưa tạo" (the write itself is idempotent).
      .filter((p) => p.status !== "Chưa tạo" || p.video_file || p.tiktok_post_url || p.image_url || p.price_reference || p.niche)
      // Full row, not just the progress fields: rows the Apps Script
      // appended during the limited-field era (name/shop/links/category
      // blank) get healed by this same push, since the script now writes
      // every field it is sent for an existing row too.
      .map((p) => fullSheetUpdateForProduct(p));
    pushed = await pushProductUpdatesToSheet(pushUpdates);
  } catch (error) {
    pushError = error instanceof Error ? error.message : "Đẩy trạng thái lên Sheet thất bại";
  }
  return { pulled, pushed, pruned, pushError, sheetItemIds: [...sheetItemIds], sheetRowsLite };
}

// ---- Plan Project VIP (05/12/2026): channels, Claude requests, product
// approval gate, per-part production state, ops dashboard ----

const CHANNEL_PLATFORMS = ["tiktok", "shopee", "facebook", "youtube", "instagram", "threads", "x", "zalo"] as const;
const CLAUDE_REQUEST_KINDS = ["channel_reload", "product_search", "story_key", "aff_script", "story_production"] as const;

/** Tình trạng hiện tại của dự án, từng scene, file và lần render gần nhất (tab Lịch sử). */
function projectHistory(project: NonNullable<ReturnType<typeof getUserProject>>) {
  const latestJob = getLatestJobForProject(project.id);
  return [
    { type: "project", label: project.title, at: project.updated_at, detail: "Cập nhật dự án", status: project.status },
    ...listScenes(project.id).map((scene) => ({ type: "scene", label: `Scene ${scene.scene_order + 1}`, at: scene.updated_at, detail: scene.voice_text.slice(0, 200), status: "saved" })),
    ...listAssets(project.id).map((asset) => ({ type: asset.type === "audio" && /^voice/i.test(asset.file_name) ? "voice" : asset.type, label: asset.file_name, at: asset.created_at, bytes: asset.file_size, status: "saved" })),
    ...(latestJob ? [{ type: "job", label: "Tạo voice/video", at: latestJob.updated_at, detail: latestJob.status === "running" ? `Đang chạy ${latestJob.progress}%` : latestJob.error_message || "Lần gần nhất", status: latestJob.status }] : []),
  ];
}

function newestFirst<T extends { at: string }>(items: T[]): T[] {
  return items.sort((a, b) => String(b.at).localeCompare(String(a.at)));
}

/** Ô "Thông tin kênh": TikTok lấy từ API đã kết nối, nền tảng khác đọc trang công khai theo link. */
async function handleChannelProfile(req: IncomingMessage, res: ServerResponse, url: URL) {
  const user = requireUser(req, res);
  if (!user) return;
  const account = url.searchParams.get("platform") ?? "", platform = channelBase(account), link = url.searchParams.get("link") ?? "";
  if (platform === "tiktok") {
    const connection = getTikTokConnection(tiktokConnectionId(user.email, account));
    const avatar = await fetchChannelAvatar(connection?.avatar_url ?? null);
    sendJson(res, 200, { ok: true, profile: connection ? { name: connection.display_name, avatar, at: connection.last_sync_at } : null });
    return;
  }
  const youtube = platform === "youtube" && link ? await getYouTubeConnection(user.email) : null;
  if (!link || !canReadChannelProfile(platform)) {
    sendJson(res, 200, { ok: true, profile: null, unsupported: !canReadChannelProfile(platform) });
    return;
  }
  try {
    sendJson(res, 200, { ok: true, profile: await readChannelProfile(platform, link, url.searchParams.get("fresh") === "1"), api: Boolean(youtube) });
  } catch (error) {
    const known = youtubeInfoOf(youtube, account);
    if (known?.name) { // trang không đọc được thì dùng tên, ảnh lấy qua API
      sendJson(res, 200, { ok: true, api: true, profile: { name: known.name, avatar: await fetchChannelAvatar(known.avatar), at: known.lastSyncAt } });
      return;
    }
    const reason = error instanceof Error && !/fetch failed|aborted|timeout/i.test(error.message) ? error.message : "Không kết nối được tới nền tảng";
    sendJson(res, 200, { ok: true, profile: null, reason });
  }
}

async function handleListChannelSnapshots(req: IncomingMessage, res: ServerResponse, url: URL) {
  const user = requireUser(req, res);
  if (!user) return;
  // Merge first so a snapshot Muse just wrote through the bridge (web
  // backend → Postgres) is visible on the desktop's local copy at once,
  // instead of after the next sync.
  await mergeBridgeTablesFromPostgres().catch((error) => console.error("Bridge merge failed:", error instanceof Error ? error.message : String(error)));
  const platform = url.searchParams.get("platform") ?? undefined;
  sendJson(res, 200, { ok: true, snapshots: listChannelSnapshots(user.email, platform) });
}

// ---- Public Terms / Privacy pages (2026-12-07) ----
// Served without auth at /terms and /privacy: TikTok app review
// requires verified Terms of Service + Privacy Policy URLs, and the
// app footer links here. Content describes the real data use of
// AI Video Studio / Hukiai, including the TikTok API integration.

function legalPage(title: string, updated: string, bodyHtml: string): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtmlText(title)} — AI Video Studio (Hukiai)</title>
<meta name="description" content="${escapeHtmlText(title)} for AI Video Studio, the creator tool at hukiai258.com.">
<style>
body{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;background:#faf6ec;color:#2b2118;margin:0;line-height:1.65}
main{max-width:820px;margin:0 auto;padding:40px 24px 64px}
header{border-bottom:2px solid #e8b34b;padding-bottom:16px;margin-bottom:24px}
h1{font-size:28px;margin:0 0 6px}h2{font-size:19px;margin:28px 0 8px}h3{font-size:16px;margin:20px 0 6px}
.muted{color:#7a6a55;font-size:14px}ul{padding-left:22px}li{margin:4px 0}
footer{border-top:1px solid #e3d5ba;margin-top:40px;padding-top:16px;font-size:14px}
a{color:#9a6b14}
</style></head>
<body><main>
<header><h1>${escapeHtmlText(title)}</h1>
<p class="muted">AI Video Studio (Hukiai) · https://www.hukiai258.com · Last updated / Cập nhật lần cuối: ${escapeHtmlText(updated)}</p></header>
${bodyHtml}
<footer><a href="/">AI Video Studio</a> · <a href="/terms">Terms of Service</a> · <a href="/privacy">Privacy Policy</a></footer>
</main></body></html>`;
}

const LEGAL_UPDATED = "7 December 2026";

function termsPageHtml(): string {
  return legalPage("Terms of Service", LEGAL_UPDATED, `
<h2>1. The service</h2>
<p>AI Video Studio (Hukiai) is a creator tool that helps content creators plan, produce and manage short product and story videos, and track the performance of their own channels. It is available as a web app at hukiai258.com and as a companion desktop application. By using the service you agree to these terms.</p>
<h2>2. Your account</h2>
<p>You sign in with your own account and are responsible for activity under it. The service is intended for managing your own channels and content. You must only connect accounts and channels that you own or are authorized to manage.</p>
<h2>3. Connected platforms (including TikTok)</h2>
<p>You may optionally connect your TikTok account through TikTok Login Kit. When you do, you authorize AI Video Studio to read, on your behalf and only for display inside your own account:</p>
<ul>
<li>your basic profile information (open ID, display name, avatar);</li>
<li>your channel statistics (follower count, following count, total likes, video count);</li>
<li>the list of your public videos and their view counts.</li>
</ul>
<p>AI Video Studio does not post, edit or delete TikTok content on your behalf. Publishing always remains a manual action by you on TikTok itself. You can disconnect TikTok at any time inside the app, which deletes the stored access tokens, and you can also revoke access from your TikTok account settings.</p>
<h2>4. Your content</h2>
<p>Videos, scripts, images and other material you create or upload remain yours. You are responsible for ensuring your content complies with applicable law and with the policies of any platform you publish to, including TikTok's Community Guidelines and Terms of Service.</p>
<h2>5. Acceptable use</h2>
<p>You agree not to misuse the service, including attempting to access other users' data, circumventing platform rules or rate limits, or using the service for spam, fraud or deceptive content.</p>
<h2>6. Availability and changes</h2>
<p>The service is provided "as is" without warranties. Features may change or be discontinued. Channel statistics are shown as reported by the connected platform at the time of reading and may differ from figures shown elsewhere.</p>
<h2>7. Contact</h2>
<p>Questions about these terms: contact us through <a href="https://www.hukiai258.com">www.hukiai258.com</a>.</p>
<h2>Điều khoản sử dụng (tóm tắt tiếng Việt)</h2>
<p>AI Video Studio (Hukiai) là công cụ hỗ trợ nhà sáng tạo lên kế hoạch, sản xuất video ngắn và theo dõi số liệu kênh của chính mình. Khi bạn kết nối TikTok qua Login Kit, ứng dụng chỉ đọc thông tin hồ sơ cơ bản, số liệu tổng của kênh (follow, like, số video) và danh sách video công khai kèm lượt xem để hiển thị trong tài khoản của bạn. Ứng dụng không tự đăng, sửa hay xóa nội dung TikTok thay bạn; việc đăng video luôn do bạn tự làm. Bạn có thể ngắt kết nối TikTok bất cứ lúc nào trong ứng dụng. Nội dung bạn tạo thuộc về bạn và bạn chịu trách nhiệm tuân thủ pháp luật cùng chính sách của nền tảng nơi bạn đăng.</p>`);
}

function privacyPageHtml(): string {
  return legalPage("Privacy Policy", LEGAL_UPDATED, `
<h2>1. What we collect</h2>
<p>AI Video Studio (Hukiai) collects only the data needed to run your creator workspace:</p>
<ul>
<li><strong>Account data:</strong> your sign-in identity (name, email, avatar) from your login provider.</li>
<li><strong>Your workspace data:</strong> projects, scripts, product information, settings and channel statistics snapshots that you create or request.</li>
<li><strong>TikTok data (only if you connect TikTok):</strong> your TikTok open ID, display name and avatar; channel statistics (follower count, following count, total likes, video count); and your public video list with view counts. This data is read through the official TikTok API with the permissions you grant (user.info.basic, user.info.stats, video.list) and is used solely to show your channel totals and trends inside your own account.</li>
</ul>
<h2>2. How TikTok data is stored and protected</h2>
<p>TikTok access and refresh tokens are stored server-side only, are never sent to your browser, and are never shared with third parties. Channel statistics snapshots derived from the TikTok API are stored in your account history so you can see growth over time, each labeled with its source ("TikTok API").</p>
<h2>3. What we do not do</h2>
<ul>
<li>We do not sell your data or TikTok data.</li>
<li>We do not post, edit or delete TikTok content on your behalf.</li>
<li>We do not read private TikTok content; the video list permission covers public videos only.</li>
<li>We do not use TikTok data for advertising or for any purpose other than displaying your own channel statistics to you.</li>
</ul>
<h2>4. Retention and deletion</h2>
<p>Workspace data is kept while your account is active. Disconnecting TikTok inside the app immediately deletes the stored TikTok tokens. To delete your account data, including channel statistics snapshots, contact us through the website and we will delete it. You can also revoke the app's access at any time in your TikTok account settings, after which no further TikTok data is read.</p>
<h2>5. Third-party services</h2>
<p>The service runs on standard cloud infrastructure (hosting, database and file storage providers) that process data on our behalf solely to operate the app. When you connect TikTok, TikTok's own Privacy Policy also applies to TikTok's processing of your data.</p>
<h2>6. Contact</h2>
<p>Privacy questions or data deletion requests: contact us through <a href="https://www.hukiai258.com">www.hukiai258.com</a>.</p>
<h2>Chính sách quyền riêng tư (tóm tắt tiếng Việt)</h2>
<p>AI Video Studio (Hukiai) chỉ thu thập dữ liệu cần thiết để vận hành không gian làm việc của bạn: thông tin đăng nhập, dự án/kịch bản/cài đặt của bạn, và — chỉ khi bạn chủ động kết nối TikTok — thông tin hồ sơ cơ bản, số liệu tổng của kênh (follow, like, số video) cùng danh sách video công khai kèm lượt xem, đọc qua API chính thức của TikTok để hiển thị trong tài khoản của bạn. Token TikTok được lưu phía máy chủ, không gửi xuống trình duyệt, không chia sẻ cho bên thứ ba, không bán dữ liệu, không tự đăng/sửa/xóa nội dung TikTok. Ngắt kết nối TikTok trong ứng dụng sẽ xóa token ngay; bạn cũng có thể thu hồi quyền trong cài đặt TikTok hoặc liên hệ qua website để yêu cầu xóa dữ liệu.</p>`);
}

// ---- TikTok API integration (2026-12-07) ----
// Official-API path for Quản lý kênh, alongside the Chrome/manual
// paths (which stay). Login Kit scopes: user.info.basic (default),
// user.info.stats, video.list. Client key/secret live ONLY in server
// env (TIKTOK_CLIENT_KEY / TIKTOK_CLIENT_SECRET on Render) — never
// hardcoded, never logged, never sent to the frontend or the exe.
// OAuth tokens are stored server-side per owner (tiktok_connections)
// and likewise never leave the backend.

const TIKTOK_SCOPES = "user.info.basic,user.info.stats,video.list";
const TIKTOK_AUTHORIZE_URL = "https://www.tiktok.com/v2/auth/authorize/";
const TIKTOK_TOKEN_URL = "https://open.tiktokapis.com/v2/oauth/token/";
const TIKTOK_REVOKE_URL = "https://open.tiktokapis.com/v2/oauth/revoke/";
const TIKTOK_USER_INFO_URL = "https://open.tiktokapis.com/v2/user/info/";
const TIKTOK_VIDEO_LIST_URL = "https://open.tiktokapis.com/v2/video/list/";

function tiktokClientKey(): string {
  return (process.env.TIKTOK_CLIENT_KEY ?? "").trim();
}

function tiktokClientSecret(): string {
  return (process.env.TIKTOK_CLIENT_SECRET ?? "").trim();
}

function isTikTokConfigured(): boolean {
  return Boolean(tiktokClientKey() && tiktokClientSecret());
}

/** Redirect URI registered in the TikTok app. Env wins; the public
 *  domain canonicalizes to www (the bare domain redirects, which
 *  TikTok rejects as a redirect_uri mismatch); anything else uses
 *  the request origin so local testing still works. */
function tiktokRedirectUri(req: IncomingMessage): string {
  const fromEnv = (process.env.TIKTOK_REDIRECT_URI ?? "").trim();
  if (fromEnv) return fromEnv;
  const host = String(req.headers.host ?? "").toLowerCase();
  if (host.startsWith("localhost") || host.startsWith("127.0.0.1")) {
    return `http://${host}/api/tiktok/callback`;
  }
  // Behind the Vercel rewrite the Host header is the Render origin,
  // so always canonicalize production to the registered www URI.
  return "https://www.hukiai258.com/api/tiktok/callback";
}

function escapeHtmlText(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function sendHtml(res: ServerResponse, statusCode: number, html: string) {
  res.writeHead(statusCode, {
    "Content-Type": "text/html; charset=utf-8",
    "Content-Length": Buffer.byteLength(html),
    "Cache-Control": "no-store",
  });
  res.end(html);
}

/** Small standalone page for browser-navigation endpoints (OAuth
 *  connect/callback land here, not in the SPA). */
function tiktokResultPage(title: string, message: string, ok: boolean): string {
  return `<!doctype html>
<html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtmlText(title)} — AI Video Studio</title>
<style>body{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;background:#14100c;color:#f3ead9;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0;padding:24px;box-sizing:border-box}
.card{max-width:520px;background:#211a13;border:1px solid #3a2f22;border-radius:16px;padding:28px}
h1{font-size:20px;margin:0 0 12px}p{line-height:1.6;margin:0 0 18px;color:#d8cbb2}
a.btn{display:inline-block;background:#e8b34b;color:#1c1508;font-weight:600;text-decoration:none;padding:10px 18px;border-radius:10px}</style></head>
<body><div class="card"><h1>${ok ? "✅" : "⚠️"} ${escapeHtmlText(title)}</h1><p>${escapeHtmlText(message)}</p>
<a class="btn" href="/minan/app_studio#channels">Về Quản lý kênh</a></div></body></html>`;
}

interface TikTokTokenResponse {
  access_token?: string;
  refresh_token?: string;
  open_id?: string;
  scope?: string;
  expires_in?: number;
  refresh_expires_in?: number;
  token_type?: string;
  error?: string;
  error_description?: string;
  log_id?: string;
}

/** POST form to a TikTok OAuth endpoint. Errors surface TikTok's
 *  error_description only — request bodies (which carry the client
 *  secret / tokens) are never logged. */
async function tiktokOAuthPost(url: string, form: Record<string, string>): Promise<TikTokTokenResponse> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "Cache-Control": "no-cache" },
    body: new URLSearchParams(form).toString(),
  });
  const data = (await response.json().catch(() => ({}))) as TikTokTokenResponse;
  if (!response.ok || data.error) {
    throw new Error(`TikTok OAuth lỗi (${response.status}): ${data.error_description || data.error || "không rõ nguyên nhân"}`);
  }
  return data;
}

interface TikTokApiEnvelope<T> {
  data?: T;
  error?: { code?: string; message?: string; log_id?: string };
}

async function tiktokApiFetch<T>(url: string, accessToken: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const response = await fetch(url, {
    method: init?.method ?? "GET",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init?.body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  const envelope = (await response.json().catch(() => ({}))) as TikTokApiEnvelope<T>;
  const code = envelope.error?.code;
  if (!response.ok || (code && code !== "ok")) {
    throw new Error(`TikTok API lỗi (${response.status}${code ? ` ${code}` : ""}): ${envelope.error?.message || "không rõ nguyên nhân"}`);
  }
  return (envelope.data ?? {}) as T;
}

function tiktokConnectionFromTokens(
  ownerEmail: string,
  tokens: TikTokTokenResponse,
  previous?: TikTokConnectionRecord,
): TikTokConnectionRecord {
  if (!tokens.access_token) throw new Error("TikTok không trả access_token");
  const now = Date.now();
  return {
    owner_email: ownerEmail,
    open_id: tokens.open_id ?? previous?.open_id ?? null,
    display_name: previous?.display_name ?? null,
    avatar_url: previous?.avatar_url ?? null,
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token ?? previous?.refresh_token ?? null,
    scope: tokens.scope ?? previous?.scope ?? null,
    access_expires_at: tokens.expires_in ? new Date(now + tokens.expires_in * 1000).toISOString() : previous?.access_expires_at ?? null,
    refresh_expires_at: tokens.refresh_expires_in ? new Date(now + tokens.refresh_expires_in * 1000).toISOString() : previous?.refresh_expires_at ?? null,
    connected_at: previous?.connected_at ?? new Date(now).toISOString(),
    last_sync_at: previous?.last_sync_at ?? null,
    last_error: null,
    updated_at: new Date(now).toISOString(),
  };
}

/** Return a connection whose access token is still valid, refreshing
 *  first when it is expired (or within 5 minutes of expiry). Refresh
 *  needs the client secret, which lives on the web server only: on
 *  the exe an expired token fails with a clear message instead of a
 *  silent wrong number. */
async function ensureFreshTikTokConnection(ownerEmail: string): Promise<TikTokConnectionRecord> {
  const connection = getTikTokConnection(ownerEmail);
  if (!connection) throw new Error("Chưa kết nối TikTok — bấm \"Kết nối TikTok\" trước.");
  const expiresAt = connection.access_expires_at ? Date.parse(connection.access_expires_at) : NaN;
  if (Number.isFinite(expiresAt) && expiresAt - Date.now() > 5 * 60 * 1000) return connection;
  if (!connection.refresh_token) {
    throw new Error("Token TikTok đã hết hạn và không có refresh token — hãy kết nối lại TikTok.");
  }
  if (!isTikTokConfigured()) {
    throw new Error("Token TikTok đã hết hạn. Máy này không giữ khóa bí mật TikTok nên không tự làm mới được — mở bản web (hukiai258.com) bấm \"Cập nhật qua API\" một lần, hoặc kết nối lại TikTok.");
  }
  const tokens = await tiktokOAuthPost(TIKTOK_TOKEN_URL, {
    client_key: tiktokClientKey(),
    client_secret: tiktokClientSecret(),
    grant_type: "refresh_token",
    refresh_token: connection.refresh_token,
  });
  return upsertTikTokConnection(tiktokConnectionFromTokens(ownerEmail, tokens, connection));
}

interface TikTokUserInfo {
  user?: {
    open_id?: string;
    display_name?: string;
    avatar_url?: string;
    follower_count?: number;
    following_count?: number;
    likes_count?: number;
    video_count?: number;
  };
}

async function fetchTikTokUserInfo(accessToken: string): Promise<NonNullable<TikTokUserInfo["user"]>> {
  const fields = "open_id,display_name,avatar_url,follower_count,following_count,likes_count,video_count";
  const data = await tiktokApiFetch<TikTokUserInfo>(`${TIKTOK_USER_INFO_URL}?fields=${fields}`, accessToken);
  if (!data.user) throw new Error("TikTok API không trả thông tin người dùng");
  return data.user;
}

/** Sum view_count over the account's PUBLIC videos (video.list).
 *  Private/friends-only videos are not returned by the API, so this
 *  total is public views — labeled as such in the UI note. Paginates
 *  with cursor, capped so a huge catalog can't hang the request. */
async function fetchTikTokPublicViews(accessToken: string): Promise<{ totalViews: number; videosCounted: number; truncated: boolean }> {
  let totalViews = 0;
  let videosCounted = 0;
  let cursor: number | undefined;
  let truncated = false;
  for (let page = 0; page < 10; page += 1) {
    const data = await tiktokApiFetch<{ videos?: Array<{ view_count?: number }>; cursor?: number; has_more?: boolean }>(
      `${TIKTOK_VIDEO_LIST_URL}?fields=id,view_count`,
      accessToken,
      { method: "POST", body: { max_count: 20, ...(cursor !== undefined ? { cursor } : {}) } },
    );
    for (const video of data.videos ?? []) {
      totalViews += Number(video.view_count) || 0;
      videosCounted += 1;
    }
    if (!data.has_more) break;
    cursor = data.cursor;
    if (page === 9) truncated = true;
  }
  return { totalViews, videosCounted, truncated };
}

/** Fetch stats through the official API and record one snapshot
 *  (source "TikTok API") + notification. Shared by the manual
 *  "Cập nhật qua API" button and the first sync right after OAuth. */
async function syncTikTokStats(ownerEmail: string, account = "tiktok") {
  const connectionId = tiktokConnectionId(ownerEmail, account);
  const connection = await ensureFreshTikTokConnection(connectionId);
  try {
    const user = await fetchTikTokUserInfo(connection.access_token);
    let views: { totalViews: number; videosCounted: number; truncated: boolean } | null = null;
    let viewsError: string | null = null;
    try {
      views = await fetchTikTokPublicViews(connection.access_token);
    } catch (error) {
      // Stats still land without views; the gap is reported, not hidden.
      viewsError = error instanceof Error ? error.message : String(error);
      console.error("TikTok video.list failed (snapshot kept without total views):", viewsError);
    }
    const snapshot = createChannelSnapshot({
      ownerEmail,
      platform: account,
      channelName: user.display_name ?? connection.display_name,
      followers: typeof user.follower_count === "number" ? user.follower_count : null,
      videoCount: typeof user.video_count === "number" ? user.video_count : null,
      totalLikes: typeof user.likes_count === "number" ? user.likes_count : null,
      totalViews: views ? views.totalViews : null,
      source: "TikTok API",
    });
    patchTikTokConnection(connectionId, {
      display_name: user.display_name ?? connection.display_name,
      avatar_url: user.avatar_url ?? connection.avatar_url,
      open_id: user.open_id ?? connection.open_id,
      last_sync_at: new Date().toISOString(),
      last_error: viewsError ? `Không lấy được tổng view video công khai: ${viewsError}` : null,
    });
    const created = createNotification({
      ownerEmail,
      kind: "tiktok_api_sync",
      title: noticeTitle("TikTok API", "Số liệu kênh", "Đã cập nhật"),
      body: `${account === "tiktok" ? "" : `${snapshot.channel_name ?? "TikTok"}: `}Follow ${snapshot.followers ?? "—"} · Video ${snapshot.video_count ?? "—"} · Like ${snapshot.total_likes ?? "—"} · View công khai ${snapshot.total_views ?? "—"}`,
      linkPage: "channels",
      dedupeKey: `tiktok_api_sync:${snapshot.id}`,
    });
    if (created) emitNotificationsChanged();
    emitDesktopDataChanged();
    return { snapshot, views, viewsError };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    patchTikTokConnection(connectionId, { last_error: message });
    throw error;
  }
}


/* YouTube Data API: key do chủ kênh tự dán, cất ở site_settings nên app và web
 * dùng chung. Key không bao giờ được gửi lại xuống giao diện. */
interface YouTubeInfo { name: string | null; avatar: string | null; lastSyncAt: string | null; lastError: string | null }
/** Một key đọc được mọi kênh YouTube; accounts giữ tên, ảnh, lần lấy số của từng kênh gắn thêm. */
interface YouTubeConnection extends YouTubeInfo { key: string; accounts?: Record<string, YouTubeInfo> }
const youtubeInfoOf = (data: YouTubeConnection | null, account: string): YouTubeInfo | null => (account === "youtube" ? data : data?.accounts?.[account] ?? null);
const withYouTubeInfo = (data: YouTubeConnection, account: string, info: YouTubeInfo): YouTubeConnection =>
  (account === "youtube" ? { ...data, ...info } : { ...data, accounts: { ...data.accounts, [account]: info } });
const youtubeSettingKey = (email: string) => `youtube-api:${email}`;
async function getYouTubeConnection(email: string): Promise<YouTubeConnection | null> {
  const data = safeParseJson(await getSiteSetting(youtubeSettingKey(email)) ?? "null") as YouTubeConnection | null;
  return data?.key ? data : null;
}
async function saveYouTubeConnection(email: string, data: YouTubeConnection | null) {
  // Ngắt kết nối thì ghi "{}" chứ không xóa dòng: máy khác còn bản nhớ cũ sẽ tưởng vẫn kết nối.
  const saved = await setSiteSetting(youtubeSettingKey(email), JSON.stringify(data ?? {}));
  if (!saved && process.env.DATABASE_URL) throw new Error("Chưa lưu được lên máy chủ dữ liệu, thử lại sau ít phút");
}
function youtubeLinkOf(email: string, account: string): string {
  const config = safeParseJson(getUserSettings(email).channel_links ?? "null") as { links?: Record<string, string> } | null;
  return config?.links?.[account] ?? "";
}
/** Đọc số qua API và ghi một mốc. newKey: đang kết nối lần đầu, key chỉ được lưu khi đọc được thật. */
async function syncYouTubeStats(ownerEmail: string, account = "youtube", newKey?: string) {
  const current = await getYouTubeConnection(ownerEmail);
  const key = newKey ?? current?.key;
  if (!key) throw new Error("Chưa kết nối YouTube API");
  const link = youtubeLinkOf(ownerEmail, account);
  if (!link) throw new Error("Chưa gắn link kênh YouTube. Vào Thao tác ▸ Cài đặt liên kết để gắn");
  let stats;
  try {
    stats = await fetchYouTubeChannel(key, link);
  } catch (error) {
    if (!newKey && current) await saveYouTubeConnection(ownerEmail, withYouTubeInfo(current, account, {
      ...(youtubeInfoOf(current, account) ?? { name: null, avatar: null, lastSyncAt: null }), lastError: error instanceof Error ? error.message : String(error),
    })).catch(() => {});
    throw error;
  }
  await saveYouTubeConnection(ownerEmail, withYouTubeInfo({ ...(current ?? { name: null, avatar: null, lastSyncAt: null, lastError: null }), key }, account, {
    name: stats.name, avatar: stats.avatar, lastSyncAt: new Date().toISOString(), lastError: null,
  }));
  const snapshot = createChannelSnapshot({
    ownerEmail, platform: account, channelName: stats.name, followers: stats.followers,
    videoCount: stats.videoCount, totalLikes: null, totalViews: stats.totalViews, source: "YouTube API",
  });
  const created = createNotification({
    ownerEmail,
    kind: "youtube_api_sync",
    title: noticeTitle("YouTube API", "Số liệu kênh", "Đã cập nhật"),
    body: `${account === "youtube" ? "" : `${snapshot.channel_name ?? "YouTube"}: `}Đăng ký ${snapshot.followers ?? "đang ẩn"} · Video ${snapshot.video_count ?? "—"} · View ${snapshot.total_views ?? "—"}`,
    linkPage: "channels",
    dedupeKey: `youtube_api_sync:${snapshot.id}`,
  });
  if (created) emitNotificationsChanged();
  emitDesktopDataChanged();
  return snapshot;
}

async function handleYouTubeStatus(req: IncomingMessage, res: ServerResponse) {
  const user = requireUser(req, res);
  if (!user) return;
  const account = readAccountKey(new URL(req.url ?? "/", "http://localhost").searchParams.get("account"), "youtube");
  const connection = await getYouTubeConnection(user.email), info = youtubeInfoOf(connection, account);
  sendJson(res, 200, { ok: true, connected: Boolean(connection), name: info?.name ?? null, lastSyncAt: info?.lastSyncAt ?? null, lastError: info?.lastError ?? null, hasLink: Boolean(youtubeLinkOf(user.email, account)) });
}

/** connect (kèm key) | refresh | disconnect */
async function handleYouTubeAction(req: IncomingMessage, res: ServerResponse, action: string) {
  const user = requireUser(req, res);
  if (!user) return;
  try {
    if (action === "disconnect") {
      await saveYouTubeConnection(user.email, null);
      sendJson(res, 200, { ok: true });
      return;
    }
    const body = await readJsonBody(req).catch(() => ({})) as { key?: unknown; account?: unknown };
    let key: string | undefined;
    if (action === "connect") {
      const raw = body.key;
      key = typeof raw === "string" ? raw.trim() : "";
      if (!/^[\w-]{20,200}$/.test(key)) { sendJson(res, 400, { error: "Key không đúng dạng, sao chép lại toàn bộ key rồi dán vào" }); return; }
    }
    sendJson(res, 200, { ok: true, snapshot: await syncYouTubeStats(user.email, readAccountKey(body.account, "youtube"), key) });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`YouTube API ${action} failed:`, message);
    sendJson(res, 502, { error: message });
  }
}

/** Daily channel auto-fetch (Cài đặt → Tự động lấy số liệu kênh):
 *  two independent sources, each with own ON/OFF + up to 6 daily times
 *  (Asia/Ho_Chi_Minh). API = server refreshes TikTok stats directly
 *  (snapshot + bell). BOT AI = file a channel_reload claude_request
 *  for Muse to read via the owner's Chrome. Server checks every
 *  minute; catch-up after sleep/deploy past a slot still runs that
 *  slot once. Dedupe per slot/day via channel_auto_runs map, stamped
 *  BEFORE running so failures are not retried every minute; failures
 *  log loudly. Production only (secret + bridge live on Render). */
type ChannelAutoSource = { enabled: boolean; times: string[] };
type ChannelAutoConfig = { api: ChannelAutoSource; bot: ChannelAutoSource };
const CHANNEL_AUTO_TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
function sanitizeChannelAutoSource(raw: unknown, fallbackTime: string): ChannelAutoSource {
  const obj = (raw && typeof raw === "object" ? raw : {}) as { enabled?: unknown; times?: unknown };
  const times = Array.isArray(obj.times)
    ? [...new Set(obj.times.filter((t): t is string => typeof t === "string" && CHANNEL_AUTO_TIME_RE.test(t)))].sort().slice(0, 6)
    : [];
  return { enabled: obj.enabled === true, times: times.length ? times : [fallbackTime] };
}
function parseChannelAutoConfig(settings: { channel_auto_config?: string | null; channel_auto_fetch?: number; channel_auto_time?: string }): ChannelAutoConfig {
  if (settings.channel_auto_config) {
    try {
      const raw = JSON.parse(settings.channel_auto_config) as Record<string, unknown>;
      return { api: sanitizeChannelAutoSource(raw.api, "07:00"), bot: sanitizeChannelAutoSource(raw.bot, "19:00") };
    } catch (e) {
      console.error("[channel-auto] channel_auto_config hỏng, dùng mặc định:", e instanceof Error ? e.message : String(e));
    }
  }
  // Migration from the old single checkbox+time: that was API-only.
  const oldTime = settings.channel_auto_time && CHANNEL_AUTO_TIME_RE.test(settings.channel_auto_time) ? settings.channel_auto_time : "07:00";
  return {
    api: { enabled: settings.channel_auto_fetch === 1, times: [oldTime] },
    bot: { enabled: false, times: ["19:00"] },
  };
}
let channelAutoFetchRunning = false;
async function runChannelAutoFetchTick() {
  if (!IS_PRODUCTION || channelAutoFetchRunning) return;
  channelAutoFetchRunning = true;
  try {
    await mergeForPoll();
    const now = new Date();
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(now);
    const get = (t: string) => parts.find((x) => x.type === t)?.value ?? "";
    const today = `${get("year")}-${get("month")}-${get("day")}`;
    const hhmm = `${get("hour") === "24" ? "00" : get("hour")}:${get("minute")}`;
    for (const settings of listChannelAutoFetchSettings()) {
      const config = parseChannelAutoConfig(settings);
      let runs: Record<string, string> = {};
      try { runs = settings.channel_auto_runs ? JSON.parse(settings.channel_auto_runs) as Record<string, string> : {}; } catch { runs = {}; }
      // Migration: old single-run stamp counts as today's API slot done.
      if (!settings.channel_auto_config && settings.channel_auto_last_run === today) {
        runs[`api:${config.api.times[0]}`] = today;
      }
      const due: Array<{ source: "api" | "bot"; time: string }> = [];
      for (const source of ["api", "bot"] as const) {
        if (!config[source].enabled) continue;
        for (const time of config[source].times) {
          if (hhmm >= time && runs[`${source}:${time}`] !== today) due.push({ source, time });
        }
      }
      if (!due.length) continue;
      for (const d of due) runs[`${d.source}:${d.time}`] = today;
      // Prune stale days, stamp first: one attempt per slot per day.
      for (const k of Object.keys(runs)) if (runs[k] !== today) delete runs[k];
      updateUserSettings(settings.email, { channel_auto_runs: JSON.stringify(runs), channel_auto_last_run: today });
      for (const d of due) {
        if (d.source === "api") {
          const links = getUserSettings(settings.email).channel_links;
          const youtube = Boolean(await getYouTubeConnection(settings.email));
          for (const account of youtube ? channelAccounts(links, "youtube").filter((x) => youtubeLinkOf(settings.email, x)) : []) {
            try {
              await syncYouTubeStats(settings.email, account);
              console.log(`[channel-auto] ${settings.email} API ${d.time}: đã tự cập nhật số liệu YouTube ${today} ${hhmm}.`);
            } catch (error) {
              console.error(`[channel-auto] ${settings.email} API ${d.time}: tự lấy số liệu YouTube THẤT BẠI:`, error instanceof Error ? error.message : String(error));
            }
          }
          const tiktok = channelAccounts(links, "tiktok").filter((x) => getTikTokConnection(tiktokConnectionId(settings.email, x)));
          if (!tiktok.length) {
            if (!youtube) console.error(`[channel-auto] ${settings.email} API ${d.time}: bật tự lấy nhưng chưa kết nối API nào — bỏ qua khung này hôm nay.`);
            continue;
          }
          for (const account of tiktok) try {
            const { snapshot } = await syncTikTokStats(settings.email, account);
            console.log(`[channel-auto] ${settings.email} API ${d.time}: đã tự cập nhật số liệu kênh ${today} ${hhmm} (follow ${snapshot.followers ?? "—"}).`);
          } catch (error) {
            console.error(`[channel-auto] ${settings.email} API ${d.time}: tự lấy số liệu kênh THẤT BẠI:`, error instanceof Error ? error.message : String(error));
          }
        } else {
          try {
            const request = createClaudeRequest({
              ownerEmail: settings.email,
              kind: "channel_reload",
              payload: { platform: "tiktok", source: "auto-bot", slot: d.time, date: today },
            });
            emitDesktopDataChanged();
            console.log(`[channel-auto] ${settings.email} BOT AI ${d.time}: đã tạo lệnh channel_reload ${request.id} cho Muse lấy số liệu qua Chrome.`);
          } catch (error) {
            console.error(`[channel-auto] ${settings.email} BOT AI ${d.time}: tạo lệnh channel_reload THẤT BẠI:`, error instanceof Error ? error.message : String(error));
          }
        }
      }
    }
  } catch (error) {
    console.error("[channel-auto] tick failed:", error instanceof Error ? error.message : String(error));
  } finally {
    channelAutoFetchRunning = false;
  }
}
function startChannelAutoFetchScheduler() {
  if (!IS_PRODUCTION) return;
  setInterval(() => { void runChannelAutoFetchTick(); }, 60_000);
  // Catch-up shortly after boot (deploy/sleep wake past the set time).
  setTimeout(() => { void runChannelAutoFetchTick(); }, 30_000);
  console.log("[channel-auto] scheduler on (check mỗi phút, giờ Asia/Ho_Chi_Minh)");
}

async function handleTikTokStatus(req: IncomingMessage, res: ServerResponse) {
  const user = requireUser(req, res);
  if (!user) return;
  await mergeBridgeTablesFromPostgres().catch((error) => console.error("Bridge merge failed:", error instanceof Error ? error.message : String(error)));
  const account = readAccountKey(new URL(req.url ?? "/", "http://localhost").searchParams.get("account"), "tiktok");
  const connection = getTikTokConnection(tiktokConnectionId(user.email, account));
  sendJson(res, 200, {
    ok: true,
    // Keys live on the production server only (secret never syncs to
    // exe). A merged connection row proves keys exist server-side, so
    // exe must not claim "missing on Render" just because its local
    // backend has no secret.
    configured: isTikTokConfigured() || listTikTokConnections(user.email).length > 0,
    keysHere: isTikTokConfigured(),
    isLocalBackend: !IS_PRODUCTION,
    connected: Boolean(connection),
    // Display metadata only — tokens never leave the backend.
    displayName: connection?.display_name ?? null,
    avatarUrl: connection?.avatar_url ?? null,
    scope: connection?.scope ?? null,
    connectedAt: connection?.connected_at ?? null,
    lastSyncAt: connection?.last_sync_at ?? null,
    lastError: connection?.last_error ?? null,
    accessExpiresAt: connection?.access_expires_at ?? null,
  });
}

async function handleTikTokConnect(req: IncomingMessage, res: ServerResponse) {
  const user = currentUser(req);
  if (!user) {
    redirect(res, "/api/auth/google/start");
    return;
  }
  if (!isTikTokConfigured()) {
    sendHtml(res, 503, tiktokResultPage(
      "Chưa cấu hình khóa TikTok trên server",
      "Server chưa có TIKTOK_CLIENT_KEY / TIKTOK_CLIENT_SECRET nên chưa kết nối TikTok API được. Thêm hai biến môi trường này trên Render rồi thử lại. Trong lúc chờ, bạn vẫn dùng Reload data qua Chrome hoặc nhập tay như cũ.",
      false,
    ));
    return;
  }
  const state = randomBytes(24).toString("base64url");
  const redirectUri = tiktokRedirectUri(req);
  const account = readAccountKey(new URL(req.url ?? "/", "http://localhost").searchParams.get("account"), "tiktok");
  await setSiteSetting(`tiktok_oauth_state:${state}`, JSON.stringify({
    ownerEmail: user.email,
    account,
    redirectUri,
    createdAt: new Date().toISOString(),
  }));
  const authorize = new URL(TIKTOK_AUTHORIZE_URL);
  authorize.searchParams.set("client_key", tiktokClientKey());
  authorize.searchParams.set("scope", TIKTOK_SCOPES);
  authorize.searchParams.set("response_type", "code");
  authorize.searchParams.set("redirect_uri", redirectUri);
  authorize.searchParams.set("state", state);
  // Tài khoản gắn thêm: luôn hiện trang xin quyền để còn đổi tài khoản, không tự nối lại tài khoản đang đăng nhập.
  if (account !== "tiktok") authorize.searchParams.set("disable_auto_auth", "1");
  redirect(res, authorize.toString());
}

async function handleTikTokCallback(req: IncomingMessage, res: ServerResponse, url: URL) {
  const fail = (message: string) => sendHtml(res, 400, tiktokResultPage("Kết nối TikTok chưa thành công", message, false));
  const errorParam = url.searchParams.get("error");
  if (errorParam) {
    fail(`TikTok trả lỗi: ${url.searchParams.get("error_description") || errorParam}. Bạn chưa cấp quyền hoặc đã hủy — bấm "Kết nối TikTok" để thử lại.`);
    return;
  }
  const code = url.searchParams.get("code") ?? "";
  const state = url.searchParams.get("state") ?? "";
  if (!code || !state) {
    fail("Thiếu mã xác thực từ TikTok. Hãy bắt đầu lại từ nút \"Kết nối TikTok\" trong Quản lý kênh.");
    return;
  }
  const stateKey = `tiktok_oauth_state:${state}`;
  const stored = await getSiteSetting(stateKey).catch(() => null);
  // One-time use: consume the state whatever happens next.
  await deleteSiteSetting(stateKey).catch(() => {});
  let parsed: { ownerEmail?: string; account?: string; redirectUri?: string; createdAt?: string } | null = null;
  try {
    parsed = stored ? JSON.parse(stored) : null;
  } catch {
    parsed = null;
  }
  if (!parsed?.ownerEmail || !parsed.redirectUri) {
    fail("Phiên kết nối không hợp lệ hoặc đã hết hạn (state không khớp). Hãy bấm \"Kết nối TikTok\" để bắt đầu lại.");
    return;
  }
  if (parsed.createdAt && Date.now() - Date.parse(parsed.createdAt) > 15 * 60 * 1000) {
    fail("Phiên kết nối đã quá 15 phút. Hãy bấm \"Kết nối TikTok\" để bắt đầu lại.");
    return;
  }
  const user = currentUser(req);
  if (user && user.email !== parsed.ownerEmail) {
    fail("Tài khoản đang đăng nhập không khớp tài khoản đã bắt đầu kết nối TikTok.");
    return;
  }
  if (!isTikTokConfigured()) {
    sendHtml(res, 503, tiktokResultPage(
      "Chưa cấu hình khóa TikTok trên server",
      "Server chưa có TIKTOK_CLIENT_KEY / TIKTOK_CLIENT_SECRET nên không đổi mã xác thực lấy token được.",
      false,
    ));
    return;
  }
  try {
    const tokens = await tiktokOAuthPost(TIKTOK_TOKEN_URL, {
      client_key: tiktokClientKey(),
      client_secret: tiktokClientSecret(),
      code,
      grant_type: "authorization_code",
      redirect_uri: parsed.redirectUri,
    });
    await mergeBridgeTablesFromPostgres().catch((error) => console.error("Bridge merge failed:", error instanceof Error ? error.message : String(error)));
    const account = readAccountKey(parsed.account, "tiktok"), connectionId = tiktokConnectionId(parsed.ownerEmail, account);
    const others = channelAccounts(getUserSettings(parsed.ownerEmail).channel_links, "tiktok").filter((x) => x !== account);
    const twin = tokens.open_id ? others.map((x) => getTikTokConnection(tiktokConnectionId(parsed.ownerEmail as string, x))).find((x) => x?.open_id === tokens.open_id) : undefined;
    if (twin) {
      fail(`Tài khoản TikTok "${twin.display_name ?? ""}" đã nối ở tag khác rồi. Mở tiktok.com, đổi sang tài khoản cần thêm, rồi bấm "Kết nối TikTok" lại.`);
      return;
    }
    upsertTikTokConnection(tiktokConnectionFromTokens(connectionId, tokens, getTikTokConnection(connectionId)));
    emitDesktopDataChanged();
    // First sync right away so Quản lý kênh shows API numbers and the
    // demo/review flow ends with visible data. A sync failure does
    // not undo the connection — it is recorded as last_error.
    let syncNote = "";
    try {
      const { snapshot } = await syncTikTokStats(parsed.ownerEmail, account);
      syncNote = ` Số liệu mới nhất đã ghi: Follow ${snapshot.followers ?? "—"}, Like ${snapshot.total_likes ?? "—"}, ${snapshot.video_count ?? "—"} video (nguồn: TikTok API).`;
    } catch (error) {
      console.error("TikTok first sync after connect failed:", error instanceof Error ? error.message : String(error));
      syncNote = " Kết nối đã lưu nhưng lần lấy số đầu tiên chưa thành công — vào Quản lý kênh bấm \"Cập nhật qua API\" để thử lại.";
    }
    sendHtml(res, 200, tiktokResultPage("Đã kết nối TikTok", `Tài khoản TikTok đã được kết nối với AI Video Studio.${syncNote}`, true));
  } catch (error) {
    console.error("TikTok OAuth callback failed:", error instanceof Error ? error.message : String(error));
    fail(error instanceof Error ? error.message : "Đổi mã xác thực lấy token thất bại.");
  }
}

async function handleTikTokRefreshStats(req: IncomingMessage, res: ServerResponse) {
  const user = requireUser(req, res);
  if (!user) return;
  await mergeBridgeTablesFromPostgres().catch((error) => console.error("Bridge merge failed:", error instanceof Error ? error.message : String(error)));
  const account = readAccountKey((await readJsonBody(req).catch(() => ({})) as { account?: unknown }).account, "tiktok");
  if (!getTikTokConnection(tiktokConnectionId(user.email, account))) {
    sendJson(res, 409, { error: "Chưa kết nối TikTok — bấm \"Kết nối TikTok\" trước." });
    return;
  }
  try {
    if (!isTikTokConfigured() && !IS_PRODUCTION) {
      const token = process.env.DEVICE_SYNC_TOKEN ?? "";
      if (token) {
        const resp = await fetch(`${PRODUCTION_BACKEND_URL}/api/desktop/tiktok-refresh`, { method:"POST", headers:{Authorization:`Bearer ${token}`, "Content-Type":"application/json"}, body: JSON.stringify({ account }), signal: AbortSignal.timeout(60000) });
        const data = (await resp.json().catch(()=>({}))) as Record<string,unknown>;
        if (!resp.ok) throw new Error(String(data.error ?? `HTTP ${resp.status}`));
        await mergeBridgeTablesFromPostgres({ tables: ["user_settings", "devices"] }).catch((e)=>console.error("Bridge merge failed:", e instanceof Error?e.message:String(e)));
        sendJson(res,200,data); return;
      }
    }
    const { snapshot, views, viewsError } = await syncTikTokStats(user.email, account);
    sendJson(res, 200, {
      ok: true,
      snapshot,
      publicVideosCounted: views?.videosCounted ?? null,
      viewsTruncated: views?.truncated ?? false,
      viewsError,
    });
  } catch (error) {
    console.error("TikTok stats refresh failed:", error instanceof Error ? error.message : String(error));
    sendJson(res, 502, { error: error instanceof Error ? error.message : "Lấy số liệu qua TikTok API thất bại" });
  }
}


/** Production side: exe asks server (which holds the secret) to refresh. */
async function handleDesktopTikTokRefresh(req: IncomingMessage, res: ServerResponse) {
  const auth = String(req.headers.authorization ?? "");
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  const email = await resolveDeviceTokenEmail(token);
  if (!email) { sendJson(res, 401, { error: "Invalid or unknown device token" }); return; }
  await mergeBridgeTablesFromPostgres().catch((e)=>console.error("Bridge merge failed:", e instanceof Error?e.message:String(e)));
  const account = readAccountKey((await readJsonBody(req).catch(() => ({})) as { account?: unknown }).account, "tiktok");
  if (!getTikTokConnection(tiktokConnectionId(email, account))) { sendJson(res,409,{error:"Chưa kết nối TikTok"}); return; }
  try {
    const { snapshot, views, viewsError } = await syncTikTokStats(email, account);
    emitDesktopDataChanged();
    sendJson(res,200,{ok:true,snapshot,publicVideosCounted:views?.videosCounted??null,viewsTruncated:views?.truncated??false,viewsError});
  } catch(e){ sendJson(res,502,{error:e instanceof Error?e.message:String(e)}); }
}

async function handleTikTokDisconnect(req: IncomingMessage, res: ServerResponse) {
  const user = requireUser(req, res);
  if (!user) return;
  const account = readAccountKey((await readJsonBody(req).catch(() => ({})) as { account?: unknown }).account, "tiktok");
  const connection = getTikTokConnection(tiktokConnectionId(user.email, account));
  if (!connection) {
    sendJson(res, 200, { ok: true, disconnected: false });
    return;
  }
  // Best-effort revoke at TikTok; local deletion happens regardless
  // so the owner can always cut the connection from this side.
  if (isTikTokConfigured()) {
    try {
      await tiktokOAuthPost(TIKTOK_REVOKE_URL, {
        client_key: tiktokClientKey(),
        client_secret: tiktokClientSecret(),
        access_token: connection.access_token,
      });
    } catch (error) {
      console.error("TikTok token revoke failed (deleting local connection anyway):", error instanceof Error ? error.message : String(error));
    }
  }
  deleteTikTokConnection(connection.owner_email);
  emitDesktopDataChanged();
  sendJson(res, 200, { ok: true, disconnected: true });
}

// ---- Device registry (2026-12-07): server knows which machines the
// account runs on and each machine's declared display scale. Scale
// applies locally per machine; these endpoints are visibility only.


/** ONE stable ID per physical machine: derived from hostname + first
 *  non-internal MAC, so localhost vs 127.0.0.1 origins, reinstalls and
 *  cleared localStorage all yield the same exe identity (previously
 *  each origin minted its own avs_device_id -> 2 IDs on one laptop). */
function stableMachineId(): string {
  const macs = Object.values(os.networkInterfaces()).flat().filter((i)=>i && !i.internal && i.mac && i.mac!=="00:00:00:00:00:00").map((i)=>i!.mac).sort();
  return "exe-" + createHash("sha256").update(`${os.hostname()}\n${macs[0] ?? ""}`).digest("hex").slice(0,32);
}

async function handleRegisterDevice(req: IncomingMessage, res: ServerResponse) {
  const user = requireUser(req, res);
  if (!user) return;
  const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
  const deviceId = String(body.deviceId ?? "").trim();
  if (!deviceId || deviceId.length > 128) {
    sendJson(res, 400, { error: "deviceId không hợp lệ" });
    return;
  }
  const rawScale = Number(body.displayScale);
  const displayScale = Number.isFinite(rawScale)
    ? Math.max(50, Math.min(125, Math.round(rawScale / 5) * 5))
    : 100;
  const clean = (v: unknown, max: number): string | null => {
    const text = typeof v === "string" ? v.trim().slice(0, max) : "";
    return text || null;
  };
  // Machine identity = the stable device ID (avs_device_id) + name.
  // Owner correction 2026-12-07: identify machines by device ID, NOT
  // by WiFi/LAN IP — IPs change per network and mean nothing. The
  // local_ip column stays for schema compatibility but is no longer
  // filled or displayed.
  const platform = clean(body.platform, 40);
  const isLocalExeBackend = platform === "exe" && !DISABLE_WEB_RENDER;
  // Merge first: a revoke mark written from another machine lives
  // in Postgres until this backend merges devices — checking the
  // stale local row would let this register overwrite (un-revoke)
  // the mark in Postgres.
  await mergeBridgeTablesFromPostgres().catch((error) => console.error("Bridge merge failed:", error instanceof Error ? error.message : String(error)));
  // Remote-logout gate: this machine was revoked from another
  // device. A session created at/before the revoke stamp (including
  // a legacy unbound session) must not resurrect the row — kill it
  // and answer 401 so the frontend drops to the login screen. A
  // session created AFTER the stamp is a fresh login here and
  // reactivates the machine.
  const registryId = canonicalDeviceId(user.email, deviceId, platform);
  const existingDevice = getDevice(user.email, registryId);
  const revokedAt = existingDevice?.revoked_at ?? null;
  if (revokedAt && user.sessionCreatedAt <= revokedAt) {
    deleteSession(user.sessionId);
    sendJson(res, 401, { error: "Máy này đã bị đăng xuất từ xa. Vui lòng đăng nhập lại.", revoked: true });
    return;
  }
  try {
    const device = upsertDevice({
      deviceId,
      ownerEmail: user.email,
      // Owner-set name wins; otherwise the exe backend fills the real
      // hostname (DEVICE_NAME in .env.local, else os.hostname()).
      name: clean(body.name, 80) ?? (isLocalExeBackend ? clean(process.env.DEVICE_NAME, 80) ?? clean(os.hostname(), 80) : null),
      platform,
      displayScale,
      localIp: null,
      appVersion: clean(body.appVersion, 40),
      // Web collapses to one canonical row per account server-side
      // (per-origin localStorage ids used to spawn a "machine" per
      // domain); the browser identity is only its display label.
      browserIdentity: platform === "web" ? clean(body.browserIdentity, 80) : null,
      reactivate: Boolean(revokedAt),
    });
    // Bind this session to the machine it registered from so remote
    // logout of that machine kills exactly this session.
    bindSessionToDevice(user.sessionId, device.id);
    sendJson(res, 200, { ok: true, device });
  } catch (error) {
    console.error("Device register failed:", error instanceof Error ? error.message : String(error));
    sendJson(res, 500, { error: "Không đăng ký được máy này lên server" });
  }
}

async function handleListDevices(req: IncomingMessage, res: ServerResponse) {
  const user = requireUser(req, res);
  if (!user) return;
  // Merge first so a machine that just registered from the other PC
  // (exe backend → Postgres) shows up here at once.
  await mergeBridgeTablesFromPostgres().catch((error) => console.error("Bridge merge failed:", error instanceof Error ? error.message : String(error)));
  sendJson(res, 200, { ok: true, devices: listDevices(user.email) });
}

/** Remote logout of one registered machine: mark it revoked and
 *  delete its bound sessions. The mark merges to the exe via the
 *  devices bridge merge (push channel nudged below), so that
 *  machine drops to the login screen on its next request after
 *  reconnecting; offline it applies on reconnect. Data, settings
 *  and projects are untouched. */
async function handleRevokeDevice(req: IncomingMessage, res: ServerResponse, deviceId: string) {
  const user = requireUser(req, res);
  if (!user) return;
  // Merge first so a machine registered from the other PC exists
  // locally before we try to revoke it.
  await mergeBridgeTablesFromPostgres().catch((error) => console.error("Bridge merge failed:", error instanceof Error ? error.message : String(error)));
  const result = revokeDevice(user.email, deviceId);
  if (!result) {
    sendJson(res, 404, { error: "Không tìm thấy máy này trong tài khoản" });
    return;
  }
  // Push the mark to connected exe backends at once; they merge
  // devices from Postgres and their bound session dies on the
  // next request.
  emitDesktopDataChanged();
  sendJson(res, 200, {
    ok: true,
    device: result.device,
    sessionsDeleted: result.sessionsDeleted,
    tokensDeleted: result.tokensDeleted,
    loggedOutCurrent: user.sessionDeviceId === deviceId,
  });
}

// ---- Unified notifications + Chat AI unread (2026-12-07) ----
// One bell for Muse results, render terminal states, update
// available and sync errors. Rows + read state live server-side per
// account (notifications table, merged/mirrored like devices), so
// reading on one machine clears the badge on the others. Creation
// points: updateClaudeRequest / updateRenderJob transitions in
// db.ts, plus client-reported events below (update check, sync
// error) with mandatory dedupe keys.

async function handleListNotifications(req: IncomingMessage, res: ServerResponse) {
  const user = requireUser(req, res);
  if (!user) return;
  // Merge first: notifications created on the other machine (or read
  // there) must show with correct read state immediately.
  await mergeBridgeTablesFromPostgres().catch((error) => console.error("Bridge merge failed:", error instanceof Error ? error.message : String(error)));
  try {
    seedNotificationHistory(user.email);
    sendJson(res, 200, {
      ok: true,
      notifications: listNotifications(user.email),
      unreadCount: countUnreadNotifications(user.email),
    });
  } catch (error) {
    console.error("List notifications failed:", error instanceof Error ? error.message : String(error));
    sendJson(res, 500, { error: "Không tải được thông báo" });
  }
}

/** POST {ids}: xóa khỏi app và máy chủ. Tin còn bị nhắc lại theo lịch (lệnh
 *  chưa ai nhận, lỗi đồng bộ trong ngày) thì nhớ là chủ đã xóa, không báo lại. */
async function handleDeleteNotifications(req: IncomingMessage, res: ServerResponse) {
  const user = requireUser(req, res);
  if (!user) return;
  try {
    const body = (await readJsonBody(req).catch(() => ({}))) as { ids?: unknown };
    const ids = new Set(Array.isArray(body.ids) ? body.ids.filter((x): x is string => typeof x === "string").slice(0, 500) : []);
    const gone = listNotifications(user.email, 1000).filter((n) => ids.has(n.id));
    for (const notice of gone) {
      const [type, requestId, ...who] = (notice.dedupe_key ?? "").split(":");
      if (type !== "order-unpicked") continue;
      const request = listPendingClaudeRequests().find((r) => r.id === requestId && r.owner_email === user.email);
      if (request) updateClaudeRequestPayload(request.id, { ...(safeParseJson(request.payload_json) as object), noticeOff: who.join(":") });
    }
    const fromPage = gone.filter((n) => n.dedupe_key && ["update_available", "update_installed", "sync_error", "app_error"].includes(n.kind)).map((n) => n.dedupe_key!);
    if (fromPage.length) {
      const key = `notice-gone:${user.email}`;
      const before = safeParseJson(await getSiteSetting(key) ?? "[]");
      await setSiteSetting(key, JSON.stringify([...new Set([...(Array.isArray(before) ? before : []), ...fromPage])].slice(-100)));
    }
    const deleted = deleteNotifications(user.email, gone.map((n) => n.id));
    emitNotificationsChanged();
    sendJson(res, 200, { ok: true, deleted, unreadCount: countUnreadNotifications(user.email) });
  } catch (error) {
    console.error("Delete notifications failed:", error instanceof Error ? error.message : String(error));
    sendJson(res, 500, { error: "Chưa xóa được thông báo, thử lại sau." });
  }
}

async function handleMarkNotificationRead(req: IncomingMessage, res: ServerResponse, notificationId: string) {
  const user = requireUser(req, res);
  if (!user) return;
  try {
    const updated = markNotificationRead(user.email, notificationId);
    if (!updated) {
      sendJson(res, 404, { error: "Không tìm thấy thông báo" });
      return;
    }
    emitNotificationsChanged();
    sendJson(res, 200, { ok: true, notification: updated, unreadCount: countUnreadNotifications(user.email) });
  } catch (error) {
    console.error("Mark notification read failed:", error instanceof Error ? error.message : String(error));
    sendJson(res, 500, { error: "Không đánh dấu đã đọc được" });
  }
}

async function handleMarkAllNotificationsRead(req: IncomingMessage, res: ServerResponse) {
  const user = requireUser(req, res);
  if (!user) return;
  try {
    const changed = markAllNotificationsRead(user.email);
    if (changed) emitNotificationsChanged();
    sendJson(res, 200, { ok: true, changed, unreadCount: 0 });
  } catch (error) {
    console.error("Mark all notifications read failed:", error instanceof Error ? error.message : String(error));
    sendJson(res, 500, { error: "Không đánh dấu tất cả đã đọc được" });
  }
}

/** Client-reported events only the page can observe: a newer desktop
 *  version exists, or the sync status turned to error. Kind is
 *  whitelisted and a dedupe key is mandatory so re-checks never spam
 *  the bell. */
async function handleCreateClientNotification(req: IncomingMessage, res: ServerResponse) {
  const user = requireUser(req, res);
  if (!user) return;
  const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
  const kind = typeof body.kind === "string" ? body.kind : "";
  const allowed: Record<string, { linkPage: string | null }> = {
    update_available: { linkPage: "update" },
    update_installed: { linkPage: null },
    sync_error: { linkPage: "dashboard" },
    app_error: { linkPage: "dashboard" },
  };
  if (!allowed[kind]) {
    sendJson(res, 400, { error: "Loại thông báo không hợp lệ" });
    return;
  }
  const title = typeof body.title === "string" ? body.title.trim().slice(0, 300) : "";
  const dedupeKey = typeof body.dedupeKey === "string" ? body.dedupeKey.trim().slice(0, 200) : "";
  if (!title || !dedupeKey) {
    sendJson(res, 400, { error: "Thiếu tiêu đề hoặc khóa chống trùng thông báo" });
    return;
  }
  try {
    const gone = safeParseJson(await getSiteSetting(`notice-gone:${user.email}`) ?? "[]");
    if (Array.isArray(gone) && gone.includes(dedupeKey)) { sendJson(res, 200, { ok: true, created: false }); return; }
    const created = createNotification({
      ownerEmail: user.email,
      kind,
      title,
      body: typeof body.body === "string" ? body.body.slice(0, 1000) : null,
      linkPage: allowed[kind].linkPage,
      dedupeKey,
    });
    if (created) emitNotificationsChanged();
    sendJson(res, created ? 201 : 200, { ok: true, created: Boolean(created), unreadCount: countUnreadNotifications(user.email) });
  } catch (error) {
    console.error("Create client notification failed:", error instanceof Error ? error.message : String(error));
    sendJson(res, 500, { error: "Không tạo được thông báo" });
  }
}

type ReplyRow = { thread_id?: unknown; created_at?: unknown };
let repliesKept: { rows: ReplyRow[]; fullAt: number } | null = null;
/** The newest 500 agent replies (thread and time only); after the first time only new ones are read. */
async function newestReplies(): Promise<ReplyRow[]> {
  const kept = repliesKept && Date.now() - repliesKept.fullAt < 60 * 60_000 ? repliesKept : null, last = kept?.rows[0]?.created_at;
  const rows = await supabaseFetch(`chat_messages?select=thread_id,created_at&role=eq.assistant${last ? `&created_at=gt.${encodeURIComponent(String(last))}` : ""}&order=created_at.desc&limit=500`);
  const fresh = (Array.isArray(rows) ? rows : []) as ReplyRow[];
  repliesKept = { rows: [...fresh, ...(last ? kept!.rows : [])].slice(0, 500), fullAt: kept?.fullAt ?? Date.now() };
  return repliesKept.rows;
}

/** Chat AI unread count: assistant (Muse) messages newer than the
 *  per-account+thread read marker. First ever check seeds markers
 *  at the newest assistant message per thread — history from before
 *  this feature must not appear as a giant unread badge. */
async function handleChatUnread(req: IncomingMessage, res: ServerResponse) {
  const user = requireUser(req, res);
  if (!user) return;
  if (!isSupabaseConfigured()) {
    sendJson(res, 200, { connected: false, unreadCount: 0, perThread: {} });
    return;
  }
  await mergeBridgeTablesFromPostgres().catch((error) => console.error("Bridge merge failed:", error instanceof Error ? error.message : String(error)));
  try {
    const rows = await newestReplies();
    const messages = (Array.isArray(rows) ? rows : [])
      .filter((r) => typeof r.thread_id === "string" && typeof r.created_at === "string")
      .map((r) => ({ threadId: r.thread_id as string, createdAt: r.created_at as string }));
    let markers = listChatReadMarkers(user.email);
    if (!markers.length && messages.length) {
      const newestByThread = new Map<string, string>();
      for (const m of messages) {
        if (!newestByThread.has(m.threadId)) newestByThread.set(m.threadId, m.createdAt);
      }
      for (const [threadId, at] of newestByThread) setChatReadMarker(user.email, threadId, at);
      markers = listChatReadMarkers(user.email);
    }
    const markerByThread = new Map(markers.map((m) => [m.thread_id, m.last_read_at]));
    const perThread: Record<string, number> = {};
    let unreadCount = 0;
    for (const m of messages) {
      const marker = markerByThread.get(m.threadId);
      // A thread with no marker yet (created after seeding): its
      // assistant replies are genuinely unread.
      if (!marker || m.createdAt > marker) {
        perThread[m.threadId] = (perThread[m.threadId] ?? 0) + 1;
        unreadCount += 1;
      }
    }
    sendJson(res, 200, { connected: true, unreadCount, perThread });
  } catch (error) {
    console.error("Chat unread check failed:", error instanceof Error ? error.message : String(error));
    chatUpstreamError(res);
  }
}

async function handleChatMarkRead(req: IncomingMessage, res: ServerResponse) {
  const user = requireUser(req, res);
  if (!user) return;
  const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
  const threadId = typeof body.threadId === "string" ? body.threadId.trim() : "";
  if (!threadId) {
    sendJson(res, 400, { error: "Thiếu threadId" });
    return;
  }
  try {
    const marker = setChatReadMarker(user.email, threadId, new Date().toISOString());
    emitNotificationsChanged();
    sendJson(res, 200, { ok: true, marker });
  } catch (error) {
    console.error("Chat mark-read failed:", error instanceof Error ? error.message : String(error));
    sendJson(res, 500, { error: "Không đánh dấu đã đọc chat được" });
  }
}


// ---- minan_admin voice sync (2026-12-07) ----
// The owner's cloned-voice reference (assets/voices/minan_admin.wav) is
// deliberately NOT in git and NOT in the installer built on a machine
// that lacks it — it only ever existed on his home PC. Owner-approved
// fix: the file lives once in his private R2 bucket (key below, a few
// MB against the 10GB free tier; unclassified by the storage sweeper,
// which only ever flags orphans for manual confirm — never auto-delete),
// uploaded from the home PC through the Voice page button, and every
// other machine downloads it automatically (boot check + manual button).
// Metadata (size/sha256/who/when) rides site_settings, whose reads are
// live-Postgres-first, so exe and web agree without a new table. Only
// this one file syncs this way; settings/data are untouched. A local
// file is NEVER overwritten silently — pull refuses when one exists.

const MINAN_VOICE_R2_KEY = "voices/minan_admin.wav";
const MINAN_VOICE_META_KEY = "minan_voice_meta";
const MINAN_VOICE_MAX_BYTES = 50 * 1024 * 1024;
const MINAN_VOICE_LOCAL_PATH = resolve("assets", "voices", "minan_admin.wav");

interface MinanVoiceMeta {
  size: number;
  sha256: string;
  uploadedAt: string;
  uploadedByEmail: string;
  deviceName: string | null;
}

function isWavBuffer(buffer: Buffer): boolean {
  return buffer.length >= 44
    && buffer.toString("ascii", 0, 4) === "RIFF"
    && buffer.toString("ascii", 8, 12) === "WAVE";
}

function sha256Hex(buffer: Buffer): string {
  return createHash("sha256").update(buffer).digest("hex");
}

async function readMinanVoiceMeta(): Promise<MinanVoiceMeta | null> {
  const raw = await getSiteSetting(MINAN_VOICE_META_KEY).catch((error) => {
    console.error("minan voice meta read failed:", error instanceof Error ? error.message : String(error));
    return null;
  });
  if (!raw) return null;
  try {
    const meta = JSON.parse(raw) as MinanVoiceMeta;
    return meta && typeof meta.sha256 === "string" && typeof meta.size === "number" ? meta : null;
  } catch {
    console.error("minan voice meta is corrupt JSON, ignoring");
    return null;
  }
}

/** Session user, or a desktop instance presenting its device token
 *  (same credential as config sync / push channel) — lets an exe whose
 *  local R2 config is missing still push/pull through production. */
async function minanVoiceAuth(req: IncomingMessage, url: URL): Promise<{ email: string } | null> {
  const user = currentUser(req);
  if (user) return { email: user.email };
  const auth = req.headers.authorization ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : url.searchParams.get("token") ?? "";
  const email = await resolveDeviceTokenEmail(token);
  return email && isAllowedEmail(email) ? { email } : null;
}

async function storeMinanVoice(buffer: Buffer, email: string, deviceName: string | null): Promise<MinanVoiceMeta> {
  if (!isR2Configured()) throw new Error("R2 chưa được cấu hình trên server này");
  await uploadBufferToR2(buffer, MINAN_VOICE_R2_KEY, "audio/wav");
  const meta: MinanVoiceMeta = {
    size: buffer.length,
    sha256: sha256Hex(buffer),
    uploadedAt: new Date().toISOString(),
    uploadedByEmail: email,
    deviceName,
  };
  await setSiteSetting(MINAN_VOICE_META_KEY, JSON.stringify(meta));
  return meta;
}

async function minanVoiceStatus(email: string) {
  const meta = await readMinanVoiceMeta();
  const serverMeta = meta && meta.uploadedByEmail === email ? meta : null;
  let localSize: number | null = null;
  try {
    const info = await stat(MINAN_VOICE_LOCAL_PATH);
    if (info.isFile()) localSize = info.size;
  } catch {
    localSize = null;
  }
  return {
    ok: true,
    isLocalBackend: !IS_PRODUCTION,
    local: { exists: localSize !== null, size: localSize },
    server: serverMeta
      ? { exists: true, size: serverMeta.size, sha256: serverMeta.sha256, uploadedAt: serverMeta.uploadedAt, deviceName: serverMeta.deviceName }
      : { exists: false, size: null, sha256: null, uploadedAt: null, deviceName: null },
  };
}

async function handleMinanVoiceStatus(req: IncomingMessage, res: ServerResponse, url: URL) {
  const auth = await minanVoiceAuth(req, url);
  if (!auth) {
    sendJson(res, 401, { error: "Authentication required" });
    return;
  }
  sendJson(res, 200, await minanVoiceStatus(auth.email));
}

/** Raw-wav upload to the server copy (production, or any backend with
 *  R2 configured). The Voice-page button normally goes through
 *  push-local instead, so the browser never handles the raw file. */
async function handleMinanVoiceUpload(req: IncomingMessage, res: ServerResponse, url: URL) {
  const auth = await minanVoiceAuth(req, url);
  if (!auth) {
    sendJson(res, 401, { error: "Authentication required" });
    return;
  }
  try {
    const buffer = await readRawBody(req, MINAN_VOICE_MAX_BYTES);
    if (!isWavBuffer(buffer)) {
      sendJson(res, 400, { error: "File gửi lên không phải WAV hợp lệ (thiếu RIFF/WAVE header)" });
      return;
    }
    const deviceName = String(req.headers["x-device-name"] ?? "").trim().slice(0, 80) || null;
    const meta = await storeMinanVoice(buffer, auth.email, deviceName);
    console.log(`minan voice uploaded by ${auth.email} from ${deviceName ?? "unknown device"} (${meta.size} bytes)`);
    sendJson(res, 200, { ok: true, server: { exists: true, ...meta } });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("minan voice upload failed:", message);
    sendJson(res, message.includes("too large") ? 413 : 500, { error: `Đẩy giọng lên server thất bại: ${message}` });
  }
}

async function handleMinanVoiceDownload(req: IncomingMessage, res: ServerResponse, url: URL) {
  const auth = await minanVoiceAuth(req, url);
  if (!auth) {
    sendJson(res, 401, { error: "Authentication required" });
    return;
  }
  const meta = await readMinanVoiceMeta();
  if (!meta || meta.uploadedByEmail !== auth.email) {
    sendJson(res, 404, { error: "Server chưa có bản giọng minan_admin nào được đẩy lên" });
    return;
  }
  try {
    const buffer = await downloadR2Buffer(r2Uri(MINAN_VOICE_R2_KEY));
    res.writeHead(200, {
      "Content-Type": "audio/wav",
      "Content-Length": buffer.length,
      "Content-Disposition": 'attachment; filename="minan_admin.wav"',
      "Cache-Control": "private, no-store",
      "X-Voice-Sha256": meta.sha256,
    });
    res.end(buffer);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("minan voice download failed:", message);
    sendJson(res, 500, { error: `Tải giọng từ server thất bại: ${message}` });
  }
}

/** Exe-only: push THIS machine's local file up. Direct to R2 when this
 *  backend has the synced R2 config; otherwise forwards the raw file to
 *  production with the device token. */
async function handleMinanVoicePushLocal(req: IncomingMessage, res: ServerResponse) {
  if (IS_PRODUCTION) {
    sendJson(res, 403, { error: "Chỉ dùng được trên bản exe/local — hãy mở app trên máy có file giọng" });
    return;
  }
  const user = requireUser(req, res);
  if (!user) return;
  let buffer: Buffer;
  try {
    buffer = await readFile(MINAN_VOICE_LOCAL_PATH);
  } catch {
    sendJson(res, 404, { error: "Máy này chưa có file assets/voices/minan_admin.wav để đẩy lên" });
    return;
  }
  if (buffer.length > MINAN_VOICE_MAX_BYTES || !isWavBuffer(buffer)) {
    sendJson(res, 400, { error: "File giọng trên máy này không hợp lệ (không phải WAV hoặc quá 50MB)" });
    return;
  }
  const deviceName = process.env.DEVICE_NAME || os.hostname();
  try {
    if (isR2Configured()) {
      const meta = await storeMinanVoice(buffer, user.email, deviceName);
      sendJson(res, 200, { ok: true, via: "r2-direct", server: { exists: true, ...meta } });
      return;
    }
    const token = process.env.DEVICE_SYNC_TOKEN ?? "";
    if (!token) throw new Error("Máy này chưa có cấu hình R2 và chưa kết nối server (thiếu device token)");
    const resp = await fetch(`${PRODUCTION_BACKEND_URL}/api/voices/minan/upload`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "audio/wav", "X-Device-Name": deviceName },
      body: new Uint8Array(buffer),
      signal: AbortSignal.timeout(120_000),
    });
    const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
    if (!resp.ok) throw new Error(String(data.error ?? `HTTP ${resp.status}`));
    sendJson(res, 200, { ok: true, via: "production", ...data });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("minan voice push-local failed:", message);
    sendJson(res, 500, { error: `Đẩy giọng từ máy này lên server thất bại: ${message}` });
  }
}

/** Download the server copy onto this machine. Refuses to overwrite an
 *  existing local file; verifies sha256 against the recorded metadata;
 *  writes atomically (temp + rename) so a crash never leaves a
 *  truncated reference voice behind. */
async function pullMinanVoiceToLocal(email: string): Promise<{ size: number; sha256: string }> {
  if (existsSync(MINAN_VOICE_LOCAL_PATH)) {
    throw Object.assign(new Error("Máy này đã có file giọng minan_admin — không ghi đè"), { statusCode: 409 });
  }
  const meta = await readMinanVoiceMeta();
  if (!meta || meta.uploadedByEmail !== email) {
    throw Object.assign(new Error("Server chưa có bản giọng minan_admin nào được đẩy lên"), { statusCode: 404 });
  }
  let buffer: Buffer;
  if (isR2Configured()) {
    buffer = await downloadR2Buffer(r2Uri(MINAN_VOICE_R2_KEY));
  } else {
    const token = process.env.DEVICE_SYNC_TOKEN ?? "";
    if (!token) throw new Error("Máy này chưa có cấu hình R2 và chưa kết nối server (thiếu device token)");
    const resp = await fetch(`${PRODUCTION_BACKEND_URL}/api/voices/minan/download`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(120_000),
    });
    if (!resp.ok) {
      const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
      throw new Error(String(data.error ?? `HTTP ${resp.status}`));
    }
    buffer = Buffer.from(await resp.arrayBuffer());
  }
  if (!isWavBuffer(buffer)) throw new Error("File tải về không phải WAV hợp lệ — đã hủy, không ghi vào máy");
  const sha256 = sha256Hex(buffer);
  if (sha256 !== meta.sha256 || buffer.length !== meta.size) {
    throw new Error("File tải về không khớp sha256 đã ghi trên server — đã hủy, không ghi vào máy");
  }
  await mkdir(resolve("assets", "voices"), { recursive: true });
  const tmpPath = `${MINAN_VOICE_LOCAL_PATH}.tmp`;
  await writeFile(tmpPath, buffer);
  await rename(tmpPath, MINAN_VOICE_LOCAL_PATH);
  return { size: buffer.length, sha256 };
}

async function handleMinanVoicePullLocal(req: IncomingMessage, res: ServerResponse) {
  if (IS_PRODUCTION) {
    sendJson(res, 403, { error: "Chỉ dùng được trên bản exe/local" });
    return;
  }
  const user = requireUser(req, res);
  if (!user) return;
  try {
    const result = await pullMinanVoiceToLocal(user.email);
    console.log(`minan voice downloaded to this machine (${result.size} bytes)`);
    sendJson(res, 200, { ok: true, ...result, status: await minanVoiceStatus(user.email) });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const statusCode = (error as { statusCode?: number }).statusCode ?? 500;
    console.error("minan voice pull-local failed:", message);
    sendJson(res, statusCode, { error: message });
  }
}

/** Boot check (exe only): a machine without the voice file pulls the
 *  server copy on its own — no button press needed after tonight's
 *  upload from the home PC. Loud in the log either way; a missing
 *  server copy is a normal state until the first upload. */
async function ensureMinanVoiceLocalOnBoot() {
  if (IS_PRODUCTION || existsSync(MINAN_VOICE_LOCAL_PATH)) return;
  try {
    const meta = await readMinanVoiceMeta();
    if (!meta) {
      console.log("minan voice: no local file and server has no uploaded copy yet — upload it from the home PC (Voice page).");
      return;
    }
    const result = await pullMinanVoiceToLocal(meta.uploadedByEmail);
    console.log(`minan voice: downloaded server copy to this machine (${result.size} bytes, sha256 verified).`);
  } catch (error) {
    console.error("minan voice boot download failed:", error instanceof Error ? error.message : String(error));
  }
}

async function handleCreateChannelSnapshot(req: IncomingMessage, res: ServerResponse) {
  const user = requireUser(req, res);
  if (!user) return;
  const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
  const platform = String(body.platform ?? "tiktok");
  if (!CHANNEL_PLATFORMS.includes(channelBase(platform) as never) && !/^khac-[a-z0-9]{1,20}$/.test(platform)) { // khac-…: nền tảng tự đặt tên
    sendJson(res, 400, { error: "platform không hợp lệ" });
    return;
  }
  const num = (v: unknown): number | null => {
    if (v === undefined || v === null || v === "") return null;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
  };
  const source = body.source === "Chrome" || body.source === "API" ? body.source : "Nhập tay";
  const snapshot = createChannelSnapshot({
    ownerEmail: user.email,
    platform,
    channelName: body.channelName ? String(body.channelName) : null,
    followers: num(body.followers),
    videoCount: num(body.videoCount),
    totalLikes: num(body.totalLikes),
    totalViews: num(body.totalViews),
    source,
  });
  invalidateStatsCache(user.email);
  emitDesktopDataChanged();
  sendJson(res, 201, { ok: true, snapshot });
}

async function handleListClaudeRequests(req: IncomingMessage, res: ServerResponse, url: URL) {
  const user = requireUser(req, res);
  if (!user) return;
  // Keep the history view consistent across devices: requests filed on
  // another instance (e.g. the desktop exe) arrive via the Postgres
  // mirror — merge before listing so they show up here too.
  await mergeBridgeTablesFromPostgres().catch((error) => console.error("Bridge merge failed:", error instanceof Error ? error.message : String(error)));
  const kindParam = url.searchParams.get("kind") ?? undefined;
  const kind = CLAUDE_REQUEST_KINDS.includes(kindParam as never) ? (kindParam as typeof CLAUDE_REQUEST_KINDS[number]) : undefined;
  sendJson(res, 200, { ok: true, requests: listClaudeRequests(user.email, kind) });
}

/** Stable string key for a JSON value (object keys sorted recursively),
 *  so two submissions of the same form compare equal regardless of the
 *  key order the client happened to send. */
function canonicalJsonKey(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJsonKey).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJsonKey(v)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

function safeParseJson(text: string | null | undefined): unknown {
  try {
    return JSON.parse(text || "{}");
  } catch {
    return {};
  }
}

async function handleCreateClaudeRequest(req: IncomingMessage, res: ServerResponse) {
  const user = requireUser(req, res);
  if (!user) return;
  const { code, data } = fileOwnerOrder(user, (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>);
  sendJson(res, code, data);
}
/** Giao việc: dùng chung cho nút Bắt đầu và nút Tiếp tục. */
function fileOwnerOrder(user: { email: string }, body: Record<string, unknown>): { code: number; data: Record<string, unknown> } {
  const kind = String(body.kind ?? "");
  if (!CLAUDE_REQUEST_KINDS.includes(kind as never)) {
    return { code: 400, data: { error: "kind không hợp lệ (channel_reload | product_search | story_key | aff_script | story_production)" } };
  }
  // AFF: thông tin sản phẩm lấy từ dữ liệu server, không tin danh sách
  // đang mở trên trình duyệt (chưa mở trang Kho thì client gửi rỗng).
  if (kind === "story_production" && (body.payload as Record<string, unknown> | undefined)?.mode === "affiliate") {
    const payload = body.payload as Record<string, unknown>;
    const project = typeof payload.projectId === "string" ? getProject(payload.projectId) : undefined;
    const productId = (typeof payload.productId === "string" && payload.productId) || project?.product_id || "";
    const product = productId ? getProduct(user.email, productId) : undefined;
    if (product) {
      payload.productId = product.id;
      if (!String(payload.productName ?? "").trim()) payload.productName = product.product_name || "";
      if (!String(payload.keyPoints ?? "").trim()) payload.keyPoints = product.key_points || "";
      if (!String(payload.originalUrl ?? "").trim()) payload.originalUrl = product.original_url || "";
    }
  }
  // Dedupe: the same filing sent twice in quick succession — the owner
  // re-pressing while the free server wakes and the app looks frozen —
  // must create ONE request, not twins (hit live 2026-12-07: 3 identical
  // channel_reloads, 2 identical product_searches). An identical kind +
  // payload still pending within 60s returns the existing request.
  const requestPayload = (body.payload && typeof body.payload === "object" ? body.payload : {}) as Record<string, unknown>;
  const targetProject = typeof requestPayload.projectId === "string" ? getUserProject(user.email, requestPayload.projectId) : undefined;
  // Dự án chia clip: phần Video có lệnh riêng, tự giao sau khi có voice.
  const splitsClips = kind === "story_production" && Boolean(targetProject && clipModeOf(readProjectParts(targetProject)).enabled);
  // Mỗi agent một lệnh riêng, chỉ ghi phần của agent đó. Trong lệnh, phần của
  // người nhận luôn ghi "Muse" = "bạn làm" (mẫu lệnh và chỗ kiểm tra nộp bài
  // đọc theo nghĩa này); tên thật nằm ở payload.agentId / agentName.
  const workConfig = kind === "story_production" ? projectWorkConfig(targetProject ? readProjectParts(targetProject) : {}, targetProject?.mode, requestPayload.parts ?? (targetProject ? readProjectParts(targetProject).workConfig : undefined)) : {};
  if (splitsClips) workConfig.video = "off";
  // Giao việc chỉ gửi phần còn thiếu: phần đã Xong hoặc đang Chờ duyệt giữ
  // nguyên, muốn làm lại thì bấm ↻ ở phần đó trước.
  const partsNow = targetProject ? readProjectParts(targetProject) : {};
  const settled = (key: string) => ["done", "review"].includes(String((partsNow[key] as { status?: string } | undefined)?.status));
  const finished = kind === "story_production" ? Object.keys(workConfig).filter((key) => isAgentValue(workConfig[key]) && (key === "metadata" ? ["title", "tags"] : [key]).every(settled)) : [];
  for (const key of finished) workConfig[key] = "off";
  // AFF "Một video liền": video không đi chung lệnh này mà có lệnh riêng khi đã
  // có voice của kịch bản đang dùng. Voice xong sau thì app tự giao lệnh đó.
  const affVideo = targetProject?.mode === "affiliate" && isAgentValue(workConfig.video) && projectWorkConfig(partsNow, targetProject.mode).voice !== "off" ? workConfig.video : null;
  const videoNow = affVideo && targetProject && !isAgentValue(workConfig.script) && !affVideoWaits(targetProject, partsNow);
  if (affVideo) workConfig.video = "off";
  const orderVideo = () => {
    const project = getProject(targetProject!.id)!, now = readProjectParts(project);
    const open = (now.video as { status?: string } | undefined)?.status === "doing" ? openOrderOfPart(now.video as Record<string, unknown>) : undefined;
    return open ? { request: open, blocked: undefined } : orderAffVideo(project, now, newestVoiceover(project.id)?.id);
  };
  if (affVideo && !Object.values(workConfig).some(isAgentValue)) {
    if (!videoNow) return { code: 409, data: { error: `Chưa có voice. Bấm Tạo voice trước, có voice rồi mới giao ${agentName(affVideo)} làm video.` } };
    const { request, blocked } = orderVideo();
    return request ? { code: 201, data: { ok: true, request, requests: [request] } } : { code: 409, data: { error: blocked } };
  }
  if (finished.length && !Object.values(workConfig).some(isAgentValue)) {
    return { code: 409, data: { error: "Các phần giao cho agent đã Xong hoặc đang Chờ duyệt. Muốn làm lại phần nào thì bấm ↻ ở phần đó rồi giao việc." } };
  }
  const workers = kind === "story_production"
    ? [...new Set(Object.values(workConfig).filter(isAgentValue))]
    : [kind !== "channel_reload" && isOtherAgent(requestPayload.agentId) ? requestPayload.agentId : "Muse"];
  if (!workers.length) { return { code: 400, data: { error: "Chưa chọn agent nào cho phần việc nào." } }; }
  const unusable = workers.map((w) => assertAgentUsable(user.email, w)).find(Boolean) ?? (workers.some(isOtherAgent) ? newOrdersBlocked() : null);
  if (unusable) { return { code: 409, data: { error: unusable } }; }
  const nowMs = Date.now();
  let deduped = false;
  const requests = workers.map((worker) => {
    const { agentId: _a, ...rest } = requestPayload;
    const payload: Record<string, unknown> = { ...rest, ...agentIdOf(worker) };
    if (kind === "story_production") {
      payload.parts = Object.fromEntries(Object.entries(workConfig).map(([part, who]) => [part, who === worker ? "Muse" : isAgentValue(who) ? "off" : who]));
      if (isAgentValue(workConfig.script) && workConfig.script !== worker) payload.waitForScript = true;
    }
    const payloadKey = canonicalJsonKey(payload);
    const dupe = listClaudeRequests(user.email, kind as typeof CLAUDE_REQUEST_KINDS[number]).find(
      (r) =>
        r.status === "pending" &&
        nowMs - Date.parse(r.created_at) < 60_000 &&
        canonicalJsonKey((({ order: _o, agentName: _n, pickedAt: _p, assignedAt: _t, noticeOff: _q, ...stored }) => stored)(safeParseJson(r.payload_json) as Record<string, unknown>)) === payloadKey,
    );
    if (dupe) { deduped = true; return { worker, request: dupe }; }
    return { worker, request: createClaudeRequest({ ownerEmail: user.email, kind: kind as typeof CLAUDE_REQUEST_KINDS[number], payload }) };
  });
  const request = requests[0].request;
  if (deduped) { return { code: 200, data: { ok: true, request, deduped: true } }; }
  // aff_script (Mục 4): the owner picked "Muse" as the script source, so
  // no in-app AI runs — the project waits for Muse instead. The parts
  // mechanism has no "script" part (PROJECT_PART_KEYS is voice/video/
  // thumbnail/title/tags), so the waiting state rides in parts_json under
  // its own "script" key: renderProductionList reads it to badge the card
  // "Chờ Muse viết kịch bản", and the bridge script endpoint flips it to
  // done when the script lands. Least invasive option — no schema change,
  // no fake status on an unrelated production part.
  if (kind === "aff_script") {
    const payload = (body.payload ?? {}) as Record<string, unknown>;
    const projectId = typeof payload.projectId === "string" ? payload.projectId : "";
    const project = projectId ? getUserProject(user.email, projectId) : undefined;
    if (project) {
      let parts: Record<string, unknown> = {};
      try { parts = project.parts_json ? JSON.parse(project.parts_json) as Record<string, unknown> : {}; } catch { parts = {}; }
      parts.script = { ...(parts.script as object ?? {}), status: "doing", note: `Đã giao ${agentName(workers[0])} viết kịch bản`, provider: workers[0], requestId: request.id, updatedAt: new Date().toISOString() };
      updateProjectParts(project.id, JSON.stringify(parts));
      emitDesktopDataChanged();
    }
  }
  // story_production (Mục 3 + config phần việc 2026-12-07; AFF card
  // parity 2026-12-10, payload.mode="affiliate"): the owner pressed
  // "Giao Muse làm" — mark exactly the parts whose workConfig assigns
  // them to Muse as doing, so the management card shows Đang xử lý
  // realtime; parts assigned to the exe or to nobody are untouched.
  if (kind === "story_production") {
    const payload = (body.payload ?? {}) as Record<string, unknown>;
    const projectId = typeof payload.projectId === "string" ? payload.projectId : "";
    const project = projectId ? getUserProject(user.email, projectId) : undefined;
    if (project) {
      let parts: Record<string, unknown> = {};
      try { parts = project.parts_json ? JSON.parse(project.parts_json) as Record<string, unknown> : {}; } catch { parts = {}; }
      const give = (configKey: string, keys: string[]) => {
        const job = requests.find((x) => x.worker === workConfig[configKey]);
        if (!job) return;
        const waits = configKey !== "script" && isAgentValue(workConfig.script) && workConfig.script !== job.worker;
        for (const key of keys) {
          if (settled(key)) continue;
          parts[key] = {
            ...((parts[key] as object) ?? {}), ...NO_PROGRESS, ...(key === "illustrations" ? { clipLimit: false } : {}), status: "doing", provider: job.worker, requestId: job.request.id, approvedAt: null,
            note: waits ? `Giao ${agentName(job.worker)}, chờ kịch bản xong` : `Đã giao ${agentName(job.worker)}, đang xử lý`, updatedAt: new Date().toISOString(),
          };
        }
      };
      give("script", ["script"]);
      give("illustrations", ["illustrations"]);
      give("thumbnail", ["thumbnail"]);
      give("metadata", ["title", "tags"]);
      give("video", ["video"]);
      updateProjectParts(project.id, JSON.stringify(parts));
      emitDesktopDataChanged();
    }
  }
  if (videoNow) orderVideo();
  return { code: 201, data: { ok: true, request, requests: requests.map((x) => x.request) } };
}

/** The mục 2 approval gate: a pending product may only enter the main
 *  warehouse (which feeds the public hukiai258.com storefront) with a
 *  complete name + price + image. The check runs server-side so no client
 *  can bypass it. */
function productCompleteness(p: NonNullable<ReturnType<typeof getProduct>>): string[] {
  const missing: string[] = [];
  if (!p.product_name?.trim()) missing.push("tên sản phẩm");
  if (!p.price_reference?.trim()) missing.push("giá");
  if (!p.image_url?.trim()) missing.push("ảnh sản phẩm");
  return missing;
}

/** Full Sheet row for one product — used when a product must EXIST on the
 *  Sheet (approval from the pending gate, sync backfill), not just have its
 *  progress fields updated. The Apps Script appends a new row when the
 *  item_id isn't on the Sheet yet, so every field the app holds goes along.
 *  (script_text is not sent: the app DB doesn't store it — it lives only on
 *  the Sheet, column Q.) */
function fullSheetUpdateForProduct(p: NonNullable<ReturnType<typeof getProduct>>): SheetPushUpdate {
  return {
    item_id: p.item_id,
    product_name: p.product_name,
    shop_name: p.shop_name ?? undefined,
    original_url: p.original_url ?? undefined,
    affiliate_url: p.affiliate_url ?? undefined,
    variation: p.variation ?? undefined,
    price_reference: p.price_reference ?? undefined,
    commission_type: p.commission_type ?? undefined,
    key_points: p.key_points ?? undefined,
    status: p.status?.trim() ? p.status : "Chưa tạo",
    video_file: p.video_file ?? undefined,
    tiktok_post_url: p.tiktok_post_url ?? undefined,
    views_clicks_orders: p.views_clicks_orders ?? undefined,
    commission: p.commission ?? undefined,
    image_url: p.image_url ?? undefined,
    category: p.category ?? undefined,
    niche: p.niche ?? undefined,
  };
}

async function handleApproveProduct(req: IncomingMessage, res: ServerResponse, productId: string) {
  const user = requireUser(req, res);
  if (!user) return;
  const product = getProduct(user.email, productId);
  if (!product) {
    sendJson(res, 404, { error: "Product not found" });
    return;
  }
  if (product.approval_state !== "pending") {
    sendJson(res, 400, { error: "Sản phẩm không ở khu chờ duyệt" });
    return;
  }
  const missing = productCompleteness(product);
  if (missing.length) {
    sendJson(res, 400, { error: `Chưa đủ điều kiện vào kho chính — còn thiếu: ${missing.join(", ")}`, missing });
    return;
  }
  const updated = updateProduct(product.id, { approval_state: "main" });
  invalidateStatsCache(user.email);
  const finalProduct = updated ?? product;
  // The Sheet is the warehouse of record — an approved product must exist
  // there too, not only in the app DB (previously this handler never wrote
  // to the Sheet at all, so approved products silently never appeared in
  // it). A Sheet failure must NOT roll back the approval — the sync
  // backfill in handleSyncProducts retries missing rows later — so it is
  // reported in the response and the UI warns instead of claiming success.
  let sheetSync: "ok" | "failed" = "ok";
  let sheetError: string | undefined;
  try {
    await pushProductUpdatesToSheet([fullSheetUpdateForProduct(finalProduct)]);
  } catch (error) {
    sheetSync = "failed";
    sheetError = error instanceof Error ? error.message : "Ghi sang Google Sheet thất bại";
    console.warn(`Approve product ${product.id}: Sheet push failed: ${sheetError}`);
  }
  const webWarning = finalProduct.affiliate_url?.trim()
    ? undefined
    : "Chưa có link affiliate nên sản phẩm chưa hiển thị trên web công khai — bổ sung link affiliate ở phần sửa sản phẩm.";
  sendJson(res, 200, {
    ok: true,
    product: productToJson(finalProduct),
    sheetSync,
    ...(sheetError ? { sheetError } : {}),
    ...(webWarning ? { webWarning } : {}),
  });
  void triggerVercelShopRebuild();
}

const PROJECT_PART_KEYS = ["script", "illustrations", "voice", "video", "thumbnail", "title", "tags"] as const;
const PROJECT_PART_STATUSES = ["todo", "doing", "waiting", "review", "done", "error", "cancelled"] as const;

async function handleUpdateProjectParts(req: IncomingMessage, res: ServerResponse, projectId: string) {
  const user = requireUser(req, res);
  if (!user) return;
  const project = getUserProject(user.email, projectId);
  if (!project) {
    sendJson(res, 404, { error: "Project not found" });
    return;
  }
  const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
  let current: Record<string, unknown> = {};
  try { current = project.parts_json ? JSON.parse(project.parts_json) as Record<string, unknown> : {}; } catch { current = {}; }
  const partsIn = (body.parts ?? {}) as Record<string, unknown>;
  const cancelledAgentParts: string[] = [];
  for (const key of PROJECT_PART_KEYS) {
    const part = partsIn[key] as { status?: unknown; note?: unknown } | undefined;
    if (!part) continue;
    if (!PROJECT_PART_STATUSES.includes(part.status as never)) {
      sendJson(res, 400, { error: `Trạng thái phần ${key} không hợp lệ` });
      return;
    }
    // Preserve delivered results (files/text/provider) — a manual status
    // flip must never erase what Muse already delivered into the part.
    const prev = (current[key] && typeof current[key] === "object" ? current[key] : {}) as Record<string, unknown>;
    if (part.status === "cancelled" && agentExists(prev.provider) && prev.status !== "done" && prev.status !== "cancelled") cancelledAgentParts.push(key);
    const held = current.paused as { parts?: string[] } | undefined;
    if (held?.parts?.includes(key)) current.paused = { ...held, parts: held.parts.filter((k) => k !== key) };
    current[key] = {
      ...prev,
      status: part.status,
      note: typeof part.note === "string" ? part.note : (typeof prev.note === "string" ? prev.note : ""),
      // Làm lại / hủy → lần nộp sau phải duyệt lại từ đầu.
      ...(part.status === "done" || part.status === "review" ? {} : { approvedAt: null }),
      updatedAt: new Date().toISOString(),
    };
  }
  const metaIn = (body.meta && typeof body.meta === "object" ? body.meta : {}) as Record<string, unknown>;
  for (const metaKey of ["finalTitle", "hashtags", "description", "postedUrl", "localSaved"] as const) {
    if (typeof body[metaKey] === "string") current[metaKey] = body[metaKey];
    else if (typeof metaIn[metaKey] === "string") current[metaKey] = metaIn[metaKey];
  }
  if (body.workConfig && typeof body.workConfig === "object") {
    current.workConfig = sanitizeWorkConfig(body.workConfig, project.mode);
  }
  if (body.approvalConfig && typeof body.approvalConfig === "object") {
    current.approvalConfig = sanitizeApprovalConfig(body.approvalConfig);
  }
  // Hủy phần agent đang làm → lệnh DỪNG (part_cancelled) + bỏ các lệnh
  // làm tiếp/sửa còn treo của đúng phần đó. App cũng chặn agent ghi vào
  // phần đã hủy (bridge trả 409), nên agent có quên cũng không lật lại được.
  for (const key of cancelledAgentParts) {
    if (key === "video") supersedeClipOrders(projectId, "Chủ đã hủy phần này.");
    for (const r of listPendingClaudeRequests()) {
      if (r.kind !== "part_revise" && r.kind !== "part_approved") continue;
      try {
        const pl = JSON.parse(r.payload_json) as Record<string, unknown>;
        if (pl.projectId === projectId && pl.part === key) updateClaudeRequest(r.id, { status: "failed", result_note: "Chủ đã hủy phần này." });
      } catch { /* payload lỗi — bỏ qua */ }
    }
    createClaudeRequest({
      ownerEmail: user.email,
      kind: "part_cancelled",
      payload: {
        ...agentIdOf((current[key] as { provider?: unknown }).provider),
        projectId,
        part: key,
        projectTitle: project.title || project.topic || "",
        instruction: `Chủ đã HỦY phần "${key}" của dự án này. DỪNG ngay mọi việc của phần đó, không nộp gì thêm (app sẽ từ chối). Đóng lệnh này bằng POST /api/bridge/requests/:id/complete.`,
      },
    });
  }
  // Nhân vật AFF (chốt 2026-12-10): mặc định Ômaichi, trang phục trống =
  // Muse tự chọn hợp sản phẩm. Lưu per-project trong parts_json.
  // Tự ghép sau voice (chốt 2026-12-10): mặc định BẬT cho AFF — exe tạo
  // voice xong thì server tự giao Muse ghép voice + video. Tắt bằng
  // toggle trên thẻ AFF; lưu per-project trong parts_json.autoAssemble.
  if (typeof body.autoAssemble === "boolean") {
    current.autoAssemble = { enabled: body.autoAssemble };
  } else if (body.autoAssemble && typeof body.autoAssemble === "object") {
    current.autoAssemble = { enabled: (body.autoAssemble as Record<string, unknown>).enabled !== false };
  }
  if (body.clipMode && typeof body.clipMode === "object") {
    const cm = body.clipMode as Record<string, unknown>;
    current.clipMode = { enabled: cm.enabled === true && project.mode === "affiliate", maker: cm.maker === "me" || isOtherAgent(cm.maker) ? cm.maker : "Muse", setting: typeof cm.setting === "string" ? cm.setting.trim().slice(0, 500) : "" };
  }
  if (body.brief && typeof body.brief === "object") {
    const say = (v: unknown) => typeof v === "string" ? v.trim().slice(0, 3000) : "";
    const { want, avoid } = body.brief as Record<string, unknown>;
    current.brief = { want: say(want), avoid: say(avoid) };
  }
  if (body.motionClips !== undefined) current.motionClips = cleanMotionClips(body.motionClips);
  if (typeof body.imageStyle === "string") current.imageStyle = cleanImageStyle(body.imageStyle);
  if (typeof body.motionMode === "string") current.motionMode = cleanMotionMode(body.motionMode);
  if (typeof body.imageMotion === "string") current.imageMotion = cleanImageMotion(body.imageMotion);
  if (typeof body.subtitleMode === "string") current.subtitleMode = cleanSubtitleMode(body.subtitleMode);
  if (body.voiceLangs && typeof body.voiceLangs === "object" && project.mode !== "affiliate") {
    current.voiceLangs = mergeVoiceLangs(current, body.voiceLangs);
    setTimeout(() => void runVoiceLangs(), 0);
  }
  if (typeof body.sceneTransition === "string") current.sceneTransition = cleanTransition(body.sceneTransition);
  if (body.characterConfig && typeof body.characterConfig === "object") {
    const cc = body.characterConfig as Record<string, unknown>;
    const clean = (v: unknown, cap: number) => typeof v === "string" ? v.trim().slice(0, cap) : "";
    current.characterConfig = {
      character: clean(cc.character, 200) || "Ômaichi",
      outfit: clean(cc.outfit, 500),
    };
  }
  // Chốt tỉ lệ + độ dài ngay trên thẻ Quản lý trước khi giao việc
  // (chủ chốt 2026-12-09) — lưu thẳng vào cột dự án để mọi khâu sau
  // (tranh, thumbnail, ghép video) đọc cùng một giá trị.
  const aspectIn = typeof body.aspectRatio === "string" ? body.aspectRatio : (typeof body.ratio === "string" ? body.ratio : "");
  const durationIn = Number(body.targetDurationSec ?? body.durationSec);
  const projectPatch: { aspect_ratio?: string; target_duration_sec?: number } = {};
  if (aspectIn) {
    if (!["16:9", "9:16", "1:1"].includes(aspectIn)) {
      sendJson(res, 400, { error: "Tỉ lệ video không hợp lệ (16:9, 9:16 hoặc 1:1)" });
      return;
    }
    projectPatch.aspect_ratio = aspectIn;
  }
  if (Number.isFinite(durationIn) && durationIn > 0) {
    projectPatch.target_duration_sec = Math.min(1800, Math.max(10, Math.round(durationIn)));
  }
  if (Object.keys(projectPatch).length) updateProject(projectId, projectPatch);
  updateProjectParts(projectId, JSON.stringify(current));
  sendJson(res, 200, { ok: true, project: getProject(projectId) });
}

/** "Đã đăng" for both production lines (mục 3 + 4): story projects write
 *  the link back to their KichBanYTB Sheet row via the existing Apps Script
 *  action; affiliate projects push the TikTok link to their product's Sheet
 *  row via the existing push path. Posting itself stays manual. */
async function handleMarkProjectPosted(req: IncomingMessage, res: ServerResponse, projectId: string) {
  const user = requireUser(req, res);
  if (!user) return;
  const project = getUserProject(user.email, projectId);
  if (!project) {
    sendJson(res, 404, { error: "Project not found" });
    return;
  }
  const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
  const link = typeof body.link === "string" ? body.link.trim() : "";
  if (!link) {
    sendJson(res, 400, { error: "Thiếu link bài đăng" });
    return;
  }
  let current: Record<string, unknown> = {};
  try { current = project.parts_json ? JSON.parse(project.parts_json) as Record<string, unknown> : {}; } catch { current = {}; }
  current.postedUrl = link;
  updateProjectParts(projectId, JSON.stringify(current));
  updateProject(projectId, { status: "completed" });
  let sheetSynced = false;
  try {
    if (project.content_queue_row) {
      await markContentQueueDone(project.content_queue_row, link);
      sheetSynced = true;
    } else if (project.product_id) {
      const product = getProduct(user.email, project.product_id);
      if (product) {
        updateProduct(product.id, { tiktok_post_url: link, status: "Đã đăng" });
        if (isProductSheetConfigured()) {
          await pushProductUpdatesToSheet([{ item_id: product.item_id, status: "Đã đăng", tiktok_post_url: link, video_file: product.video_file ?? undefined }]);
          sheetSynced = true;
        }
      }
    }
  } catch (error) {
    // The posted state is saved locally either way; only the Sheet
    // write-back failed — report it honestly instead of failing the action.
    sendJson(res, 200, { ok: true, sheetSynced: false, sheetError: error instanceof Error ? error.message : "Ghi về Sheet thất bại" });
    return;
  }
  sendJson(res, 200, { ok: true, sheetSynced });
}

function opsRangeStart(range: string): number {
  const now = Date.now();
  switch (range) {
    case "day": return now - 24 * 3600 * 1000;
    case "month": return now - 30 * 24 * 3600 * 1000;
    case "year": return now - 365 * 24 * 3600 * 1000;
    default: return now - 7 * 24 * 3600 * 1000; // week
  }
}

async function computeOpsStatsPayload(ownerEmail: string, range: string, custom?: { fromMs: number; toMs: number }) {
  const user = { email: ownerEmail };
  // Khoảng tùy chọn (từ ngày → đến ngày) dùng chung một cửa sổ [start, end]
  // cho mọi số "trong kỳ"; các kỳ có sẵn kết thúc ở hiện tại như trước.
  const start = custom ? custom.fromMs : opsRangeStart(range);
  const end = custom ? custom.toMs : Number.POSITIVE_INFINITY;
  const inRange = (iso: string) => { const t = new Date(iso).getTime(); return t >= start && t <= end; };

  const products = listProducts(user.email);
  const mainProducts = products.filter((p) => p.approval_state !== "pending");
  const pendingProducts = products.filter((p) => p.approval_state === "pending");
  const projects = listProjects(user.email);
  const affProjects = projects.filter((p) => p.mode === "affiliate" || p.product_id);
  const storyProjects = projects.filter((p) => !(p.mode === "affiliate" || p.product_id));
  const countBy = (items: Array<{ status: string }>) => {
    const out: Record<string, number> = {};
    for (const item of items) out[item.status] = (out[item.status] ?? 0) + 1;
    return out;
  };

  const snapshots = listChannelSnapshots(user.email);
  const latestByPlatform: Record<string, unknown> = {};
  const growthByPlatform: Record<string, number | null> = {};
  // Số theo dõi mới nhất của từng nền tảng, kể cả nền tảng tự thêm (bỏ qua mốc không nhập follow).
  const followersByPlatform: Record<string, number> = {};
  for (const s of snapshots) if (s.followers !== null) followersByPlatform[s.platform] ??= s.followers;
  for (const platform of new Set(snapshots.map((s) => s.platform))) {
    const rows = snapshots.filter((s) => s.platform === platform);
    if (!rows.length) continue;
    const latest = rows[0];
    latestByPlatform[platform] = latest;
    const inRangeRows = rows.filter((s) => inRange(s.created_at));
    if (inRangeRows.length) {
      // Tăng follow TRONG cửa sổ: mốc mới nhất trong kỳ trừ mốc cũ nhất
      // trong kỳ (kỳ có sẵn kết thúc ở hiện tại nên bằng số cũ).
      const newest = inRangeRows[0].followers;
      const base = inRangeRows[inRangeRows.length - 1].followers;
      growthByPlatform[platform] = newest !== null && base !== null ? newest - base : null;
    } else {
      growthByPlatform[platform] = null;
    }
  }

  const nicheMap = new Map<string, { total: number; newInRange: number }>();
  for (const p of mainProducts) {
    const key = p.niche?.trim() || "Chưa phân ngách";
    const entry = nicheMap.get(key) ?? { total: 0, newInRange: 0 };
    entry.total++;
    // products.created_at is the day the app first saw the product (its row
    // is created on first sync) — the app-side "ngày lần đầu thấy" the
    // Dashboard plan calls for, without touching the Sheet's structure.
    if (inRange(p.created_at)) entry.newInRange++;
    nicheMap.set(key, entry);
  }

  const totalVisits = await getPageViewCount().catch(() => 0);
  const totalClicks = mainProducts.reduce((sum, p) => sum + (p.landing_clicks || 0), 0);

  // Story queue straight from the Sheet's KichBanYTB tab — needs the Apps
  // Script build with `listContentQueueAll` deployed. Any failure → null so
  // the UI can say "chưa đọc được hàng đợi" instead of showing fake zeros.
  let storyQueue: { total: number; withScript: number; byStatus: Record<string, number>; byStyle: Record<string, number> } | null = null;
  try {
    const rows = (await visibleQueue(user.email, await fetchAllContentQueue())).items.filter((r) => r.deTai || r.trangThai || r.hasScript || r.projectId);
    const byStatus: Record<string, number> = {};
    const byStyle: Record<string, number> = {};
    for (const r of rows) {
      const status = (r.trangThai || "").trim() || "Chờ viết";
      byStatus[status] = (byStatus[status] ?? 0) + 1;
      const style = (r.phongCach || "").trim() || "Chưa rõ phong cách";
      byStyle[style] = (byStyle[style] ?? 0) + 1;
    }
    storyQueue = { total: rows.length, withScript: rows.filter((r) => r.hasScript).length, byStatus, byStyle };
  } catch { storyQueue = null; }

  // Mỗi sản phẩm trong kho nằm đúng 1 bước, nên 4 số cộng lại bằng tổng
  // kho (chủ chốt 2026-12-18). "Đã có video" tính cả dự án đã xuất xong,
  // không chỉ dựa vào cột trạng thái.
  const projectsOfProduct = new Map<string, typeof projects>();
  for (const p of projects) if (p.product_id) projectsOfProduct.set(p.product_id, [...(projectsOfProduct.get(p.product_id) ?? []), p]);
  const stages = { none: 0, doing: 0, video: 0, posted: 0 };
  for (const p of mainProducts) {
    const own = projectsOfProduct.get(p.id) ?? [];
    if (p.tiktok_post_url || p.status === "Đã đăng") stages.posted++;
    else if (p.video_file || p.status === "Đã tạo" || p.status === "Chờ đăng" || own.some((x) => x.status === "completed")) stages.video++;
    else if (own.length || p.status === "Cần sửa") stages.doing++;
    else stages.none++;
  }
  // Kịch bản: đếm theo sản phẩm trong kho (không đếm dòng Sheet) — có ở
  // cột script_text hoặc dự án của nó đã có cảnh. Không đọc được Sheet →
  // null để giao diện báo cần đồng bộ thay vì in số 0.
  let withScript: number | null = null;
  try {
    const scripted = new Set((await fetchProductsFromSheet()).filter((r) => (r.script_text || "").trim()).map((r) => String(r.item_id ?? "").trim()));
    withScript = mainProducts.filter((p) => scripted.has(p.item_id) || (projectsOfProduct.get(p.id) ?? []).some((x) => listScenes(x.id).length)).length;
  } catch { withScript = null; }
  // Dự án trỏ tới sản phẩm đã bị xóa/đổi mã: gợi ý sản phẩm gần tên nhất.
  const productIds = new Set(products.map((p) => p.id));
  const words = (text: string) => new Set(text.toLowerCase().normalize("NFC").split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1 || /\d/.test(w)));
  const orphanProjects = projects.filter((p) => p.product_id && !productIds.has(p.product_id)).map((p) => {
    const title = words(p.title || p.topic || "");
    const best = mainProducts.map((x) => ({ id: x.id, hit: [...words(x.product_name)].filter((w) => title.has(w)).length })).sort((x, y) => y.hit - x.hit)[0];
    return { id: p.id, title: p.title || p.topic || "Dự án", suggestId: best && best.hit >= 3 ? best.id : null };
  });

  return {
    ok: true,
    range,
    channel: { latest: latestByPlatform, followers: followersByPlatform, followerGrowth: growthByPlatform, hasData: snapshots.length > 0 },
    aff: {
      projectsInRange: affProjects.filter((p) => inRange(p.created_at)).length,
      projectsByStatus: countBy(affProjects),
      failedProjects: affProjects.filter((p) => p.status === "failed" || p.error_message).map((p) => ({ id: p.id, title: p.title, error: p.error_message })),
      productsCompleted: stages.video + stages.posted,
      productsPosted: stages.posted,
    },
    story: {
      projectsInRange: storyProjects.filter((p) => inRange(p.created_at)).length,
      projectsByStatus: countBy(storyProjects),
      fromSheetQueue: storyProjects.filter((p) => p.content_queue_row).length,
      queue: storyQueue,
    },
    shop: { totalVisits, totalClicks },
    niche: {
      totalNiches: [...nicheMap.keys()].filter((k) => k !== "Chưa phân ngách").length,
      byNiche: [...nicheMap.entries()].map(([niche, v]) => ({ niche, total: v.total, newInRange: v.newInRange })),
    },
    warehouse: {
      total: mainProducts.length,
      pending: pendingProducts.length,
      newInRange: mainProducts.filter((p) => inRange(p.created_at)).length,
      stages,
      withScript,
      orphanProjects,
    },
  };
}

const OPS_RANGES = ["day", "week", "month", "year"] as const;
const OPS_CACHE_TTL_MS = 120_000;
const opsComputeInFlight = new Set<string>();

/** Recompute one range and store it in stats_cache. Deduped per
 *  (owner, range) so a burst of page opens never stampedes the Sheet reads
 *  inside computeOpsStatsPayload. */
async function refreshOpsStatsCache(ownerEmail: string, range: string): Promise<void> {
  const key = `${ownerEmail}:${range}`;
  if (opsComputeInFlight.has(key)) return;
  opsComputeInFlight.add(key);
  try {
    const payload = await computeOpsStatsPayload(ownerEmail, range);
    setStatsCache(ownerEmail, range, JSON.stringify(payload));
  } catch (error) {
    console.warn(`ops-stats recompute failed (${key}):`, error instanceof Error ? error.message : error);
  } finally {
    opsComputeInFlight.delete(key);
  }
}

/** Warm the other three ranges in the background so switching
 *  Ngày/Tuần/Tháng/Năm is instant too — the whole point of the cache. */
function precomputeOtherOpsRanges(ownerEmail: string, exceptRange: string) {
  for (const range of OPS_RANGES) {
    if (range === exceptRange) continue;
    const cached = getStatsCache(ownerEmail, range);
    const fresh = cached != null && Date.now() - new Date(cached.computed_at).getTime() < OPS_CACHE_TTL_MS;
    if (!fresh) void refreshOpsStatsCache(ownerEmail, range);
  }
}

/** Nối lại dự án vào đúng sản phẩm khi sản phẩm cũ đã bị xóa/đổi mã. */
async function handleLinkProjectProduct(req: IncomingMessage, res: ServerResponse, projectId: string) {
  const user = requireUser(req, res);
  if (!user) return;
  const project = getUserProject(user.email, projectId);
  if (!project) { sendJson(res, 404, { error: "Project not found" }); return; }
  const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
  const product = typeof body.productId === "string" ? getProduct(user.email, body.productId) : undefined;
  if (!product || product.approval_state === "pending") { sendJson(res, 400, { error: "Chọn một sản phẩm đang có trong kho." }); return; }
  if (project.product_id && getProduct(user.email, project.product_id)) { sendJson(res, 409, { error: "Dự án này đã gắn với một sản phẩm trong kho rồi." }); return; }
  const updated = linkProjectToProduct(projectId, product.id);
  if (project.status === "completed" && project.output_path && product.status === "Chưa tạo") {
    await syncCompletedVideoToProduct(user.email, product.id, project.output_path);
  }
  invalidateStatsCache(user.email);
  emitDesktopDataChanged();
  sendJson(res, 200, { ok: true, project: updated, product: getProduct(user.email, product.id) });
}

async function handleOpsStats(req: IncomingMessage, res: ServerResponse, url: URL) {
  const user = requireUser(req, res);
  if (!user) return;
  const rangeParam = url.searchParams.get("range") ?? "";
  const range = (OPS_RANGES as readonly string[]).includes(rangeParam) ? rangeParam : "week";
  const fresh = url.searchParams.get("fresh") === "1";
  if (rangeParam === "custom") {
    // Khoảng tùy chọn: client gửi mốc epoch ms theo giờ máy của người dùng.
    // Không qua cache (cache chỉ có 4 kỳ cố định) — tính trực tiếp.
    const fromMs = Number(url.searchParams.get("from"));
    const toMs = Number(url.searchParams.get("to"));
    const MAX_SPAN = 5 * 365 * 24 * 3600 * 1000;
    if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || toMs < fromMs || toMs - fromMs > MAX_SPAN) {
      sendJson(res, 400, { ok: false, error: "Khoảng thời gian tùy chọn không hợp lệ." });
      return;
    }
    const payload = await computeOpsStatsPayload(user.email, "custom", { fromMs, toMs });
    sendJson(res, 200, { ...payload, cached: false, computedAt: new Date().toISOString(), windowFrom: fromMs, windowTo: toMs });
    return;
  }
  if (!fresh) {
    const cached = getStatsCache(user.email, range);
    if (cached) {
      let payload: Record<string, unknown> | null = null;
      try {
        const parsed: unknown = JSON.parse(cached.payload);
        if (parsed && typeof parsed === "object") payload = parsed as Record<string, unknown>;
        // Số lưu từ bản cũ chưa có 4 bước → tính lại.
        if (payload && !(payload.warehouse as { stages?: unknown } | undefined)?.stages) payload = null;
      } catch { payload = null; }
      if (payload) {
        // Serve the stored numbers immediately; if they are older than the
        // TTL, recompute in the background (stale-while-revalidate) so the
        // NEXT open is current — the user never waits on a recompute.
        sendJson(res, 200, { ...payload, cached: true, computedAt: cached.computed_at });
        if (Date.now() - new Date(cached.computed_at).getTime() > OPS_CACHE_TTL_MS) {
          void refreshOpsStatsCache(user.email, range).then(() => precomputeOtherOpsRanges(user.email, range));
        }
        return;
      }
    }
  }
  const payload = await computeOpsStatsPayload(user.email, range);
  const record = setStatsCache(user.email, range, JSON.stringify(payload));
  sendJson(res, 200, { ...payload, cached: false, computedAt: record.computed_at });
  precomputeOtherOpsRanges(user.email, range);
}

// Bridge-side (token-guarded, same pattern as /api/bridge/* chat): Muse
// picks up pending app requests and completes them here.
/** Open orders as the agent gets them. caller = one agent; none = all. */
function openOrders(caller?: string) {
  const out: Array<{ row: ReturnType<typeof listPendingClaudeRequests>[number]; payload: Record<string, unknown>; caller: string; project?: ProjectRecord }> = [];
  for (const r of listPendingClaudeRequests()) {
    let payload = safeParseJson(r.payload_json) as Record<string, unknown>;
    const worker = String(payload.agentId ?? "Muse");
    if (caller && worker !== caller) continue;
    // Rules edited after the order was filed still reach the agent.
    if (payload.order) {
      try { payload = buildOrder(r.owner_email, r.kind, payload); }
      catch (error) { console.error("Order refresh failed, sending it as filed:", error instanceof Error ? error.message : String(error)); }
    }
    const project = typeof payload.projectId === "string" ? getProject(payload.projectId) : undefined;
    const script = project ? readProjectParts(project).script as Record<string, unknown> | undefined : undefined;
    // Someone else writes the script: this order shows up once it is settled.
    if (payload.waitForScript === true && script?.status !== "done" && !script?.approvedAt) continue;
    out.push({ row: r, payload, caller: worker, project });
  }
  return out;
}
/** The order row with the settled script added; the order id goes where the template says "<id lệnh>". */
function orderForAgent({ row, payload, project }: ReturnType<typeof openOrders>[number]) {
  const full = structuredClone(payload), order = full.order as { instruction?: string; inputs?: Record<string, unknown> } | undefined;
  if (project && row.kind === "story_production" && order?.instruction && (full.parts as Record<string, unknown> | undefined)?.script !== "Muse") {
    const scenes = listScenes(project.id).map((s, i) => ({ n: i + 1, voiceText: s.voice_text, visual: s.visual_query ?? undefined }));
    if (scenes.length) {
      order.inputs = { ...order.inputs, script: scenes };
      order.instruction += `\n\n6) KỊCH BẢN ĐÃ CHỐT (giữ nguyên văn, làm bám theo):\n${scenes.map((s) => `  Cảnh ${s.n}: ${s.voiceText}${s.visual ? ` [hình: ${s.visual}]` : ""}`).join("\n")}`;
    }
  }
  return { ...row, payload_json: JSON.stringify(full).split("<id lệnh>").join(row.id) };
}
function markPicked({ row, payload, caller }: ReturnType<typeof openOrders>[number]) {
  if (payload.pickedAt) return;
  payload.pickedAt = new Date().toISOString();
  updateClaudeRequestPayload(row.id, payload);
  if (typeof payload.projectId === "string" && ["story_production", "part_revise"].includes(row.kind)) logOrderPicked(payload.projectId, caller);
  clearOrderUnpicked(row.owner_email, row.id, caller);
}
async function handleBridgeRequests(req: IncomingMessage, res: ServerResponse) {
  if (!(await requireBridgeToken(req, res))) return;
  // Orders filed on the desktop exe are here already: requireBridgeToken pulls
  // the mirror whenever another machine said it wrote something.
  const caller = callerOf(req), orders = openOrders(caller);
  orders.forEach(markPicked);
  sendJson(res, 200, { ok: true, agent: agentName(caller), requests: orders.map(orderForAgent) });
}
/** POST /api/bridge/requests/:id/picked: the agent took the order from the door on Supabase. */
async function handleBridgePicked(req: IncomingMessage, res: ServerResponse, requestId: string) {
  if (!(await requireBridgeToken(req, res))) return;
  const order = openOrders(callerOf(req)).find((o) => o.row.id === requestId);
  if (order) markPicked(order);
  sendJson(res, 200, { ok: true });
}

/* ===== Cửa nhận lệnh trên Supabase (chủ chốt 2026-12-23) =====
 * Agent lấy lệnh và nộp bài ở Supabase, file gửi thẳng R2; app trên máy nhận
 * và xử lý bằng đúng các địa chỉ /api/bridge đang có. Không cần Render. */
const GATE_PASS = randomBytes(24).toString("hex");
const GATE_URL = `${SUPABASE_URL}/functions/v1/agent`;
const agentServerUrl = () => gate.isReady() ? GATE_URL : PRODUCTION_BACKEND_URL;
const FILE_TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm", mp3: "audio/mpeg", wav: "audio/wav", m4a: "audio/mp4", pdf: "application/pdf", zip: "application/zip", txt: "text/plain", srt: "text/plain" };
async function passToBridge(call: GateCall, slot: { key: string } | null): Promise<{ status: number; body: string }> {
  const url = new URL(call.path, `http://127.0.0.1:${PORT}`);
  if (!url.pathname.startsWith("/api/bridge/")) return { status: 404, body: JSON.stringify({ error: "Không có địa chỉ này." }) };
  let body: string | Buffer | undefined = call.method === "GET" ? undefined : call.body ?? "", type = "application/json";
  if (slot) {
    try { body = await downloadR2Buffer(r2Uri(slot.key)); }
    catch { return { status: 409, body: JSON.stringify({ error: "Chưa thấy file ở chỗ gửi. PUT file vào url trước rồi gọi lại." }) }; }
    url.searchParams.delete("uploaded");
    type = FILE_TYPES[(/\.(\w+)$/.exec(url.searchParams.get("fileName") ?? "")?.[1] ?? "").toLowerCase()] ?? "application/octet-stream";
  }
  const res = await fetch(url, {
    method: call.method, body: body as BodyInit | undefined, signal: AbortSignal.timeout(10 * 60_000),
    headers: { "Content-Type": type, "x-gate-pass": GATE_PASS, "x-gate-caller": call.caller },
  });
  return { status: res.status, body: await res.text() };
}
/** Orders of the refused call's project get the reason, and the owner a notice. */
function gateRefused(call: GateCall, message: string): string[] {
  const projectId = /\/projects\/([^/?]+)/.exec(call.path)?.[1], requestId = /\/requests\/([^/?]+)/.exec(call.path)?.[1];
  const orders = listPendingClaudeRequests().filter((r) => r.id === requestId || (projectId && (safeParseJson(r.payload_json) as Record<string, unknown>)?.projectId === projectId));
  for (const r of orders.slice(0, 1)) {
    createNotification({
      ownerEmail: r.owner_email, kind: "agent_refused", title: noticeTitle(agentName(call.caller), "Nộp bài", "Bị từ chối"),
      body: noticeBody((projectId ? getProject(projectId)?.title : "") || "Lệnh", message.slice(0, 300)), linkPage: "project", linkId: projectId ?? "", dedupeKey: `gate:${call.id}`,
    });
    emitNotificationsChanged();
  }
  return orders.map((r) => r.id);
}
const GATE_FAST_MS = 3_000, GATE_SLOW_MS = Number(process.env.GATE_SLOW_MS) || 10_000;
/** Warn before Supabase's free 5 GB a month is used up. */
async function supabaseTrafficTick() {
  const bytes = await gate.monthBytes().catch(() => null) ?? 0, level = trafficLevel(bytes); // same 5 GB as Render
  if (level) noteToOwners(`supabase-traffic-${level}:${trafficDay().slice(0, 7)}`, `Supabase đã dùng ${level}% băng thông tháng này`,
    `${(bytes / 1024 ** 3).toFixed(1)} / 5 GB miễn phí. Hết 5 GB thì chat và việc giao agent dừng tới tháng sau.`);
}
const gate = createGate({
  db: supabaseFetch,
  probe: async () => {
    if (!isSupabaseConfigured() || !isR2Configured()) return false;
    const res = await fetch(`${GATE_URL}/api/bridge/signal`, { signal: AbortSignal.timeout(10_000) });
    return res.ok && ((await res.json()) as { gate?: number }).gate === 1;
  },
  worker: !IS_PRODUCTION && !DISABLE_WEB_RENDER,
  device: process.env.DEVICE_NAME || (IS_PRODUCTION ? "web" : os.hostname()),
  keys: async () => {
    const { token } = await resolveBridgeToken();
    return [
      ...(token ? [{ caller: "Muse", name: "Muse", hash: hashToken(token), guide: agentGuide("Muse"), updatedAt: null }] : []),
      ...listAllAgents().filter((a) => a.status === "active")
        .map((a) => ({ caller: `agent:${a.id}`, name: a.name, hash: a.token_hash, guide: agentGuide(a.name), updatedAt: a.updated_at })),
    ];
  },
  removed: () => listAllAgents().filter((a) => a.status !== "active").map((a) => `agent:${a.id}`),
  orders: () => openOrders().map((o) => {
    const row = orderForAgent(o);
    return { id: row.id, caller: o.caller, kind: row.kind, title: o.project?.title || o.project?.topic || "", createdAt: row.created_at, updatedAt: row.updated_at, body: JSON.stringify(row) };
  }),
  closedAt: (id) => { const r = getClaudeRequest(id); return r && r.status !== "pending" ? r.updated_at : null; },
  signSlot: (key) => signedR2SlotUrl(key, 7 * 86_400),
  dispatch: passToBridge,
  dropFile: (key) => deleteR2Object(r2Uri(key)),
  refused: gateRefused,
  bytesReceived: () => supabaseBytes,
});

/* ===== Lệnh không ai nhận (chủ chốt 2026-12-18) =====
 * Agent lấy lệnh ở GET /api/bridge/requests thì lệnh được ghi pickedAt. Quá
 * 5 phút chưa có mốc đó: báo chuông, kèm nút giao cho agent khác. */
const PICKUP_WAIT_MS = Number(process.env.ORDER_PICKUP_MS) || 5 * 60_000;
const MIN_WEB_MARKS_PICKUP = "1.4.15";
const serverStartedAt = Date.now();

async function webAgentsSeen(): Promise<AgentsSeen | null> {
  const there = await gate.lastSeen().catch(() => null), web = there && webStopped ? null : await renderAgentsSeen();
  if (!there) return web;
  const iso = (at?: string | null) => at ? new Date(at).toISOString() : null;
  const newer = (a?: string | null, b?: string | null) => ((a ?? "") > (b ?? "") ? a : b) ?? null;
  const agents: Record<string, string | null> = { ...web?.agents };
  for (const [caller, at] of there) if (caller.startsWith("agent:")) agents[caller.slice(6)] = newer(iso(at), agents[caller.slice(6)]);
  return { muse: newer(iso(there.get("Muse")), web?.muse), agents };
}
async function renderAgentsSeen(): Promise<AgentsSeen | null> {
  if (IS_PRODUCTION || !process.env.DEVICE_SYNC_TOKEN) return null;
  try {
    const resp = await fetch(`${PRODUCTION_BACKEND_URL}/api/desktop/agents-seen`, { headers: { Authorization: `Bearer ${process.env.DEVICE_SYNC_TOKEN}` }, signal: AbortSignal.timeout(5_000) });
    return resp.ok ? await resp.json() as AgentsSeen : null;
  } catch { return null; }
}

/** Orders an agent could have taken for longer than the limit. */
function unpickedOrders() {
  const out: Array<{ request: ReturnType<typeof listPendingClaudeRequests>[number]; worker: string; since: number; title: string }> = [];
  for (const request of listPendingClaudeRequests()) {
    if (request.kind === "part_cancelled") continue; // nothing to do, nothing to miss
    const payload = safeParseJson(request.payload_json) as Record<string, unknown>;
    if (payload.pickedAt) continue;
    const worker = isOtherAgent(payload.agentId) ? payload.agentId : "Muse";
    if (payload.noticeOff === worker) continue; // chủ đã xóa thông báo này
    const project = typeof payload.projectId === "string" ? getProject(payload.projectId) : undefined;
    let since = Math.max(Date.parse(request.created_at), Date.parse(String(payload.assignedAt ?? "")) || 0);
    if (payload.waitForScript === true) {
      const script = project ? readProjectParts(project).script as Record<string, unknown> | undefined : undefined;
      if (script?.status !== "done" && !script?.approvedAt) continue; // not visible to the agent yet
      since = Math.max(since, Date.parse(String(script.approvedAt ?? script.updatedAt ?? "")) || 0);
    }
    if (Date.now() - since < PICKUP_WAIT_MS || orderUnpickedNotified(request.owner_email, request.id, worker)) continue;
    out.push({ request, worker, since, title: project ? project.title || project.topic : "" });
  }
  return out;
}

const ORDER_KIND_LABELS: Record<string, string> = { channel_reload: "lấy số liệu kênh", product_search: "tìm sản phẩm", story_key: "tìm đề tài Story", aff_script: "kịch bản AFF", story_production: "sản xuất dự án", part_approved: "làm tiếp phần đã duyệt", part_revise: "sửa lại một phần", clip_frames: "làm khung hình", clip_videos: "làm clip", clip_revise: "sửa clip", subtitle_translate: "dịch phụ đề" };
const sentenceCase = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
let pickupCheckRunning = false;
async function checkUnpickedOrders() {
  // After a restart agents get the same time to come by before any alarm.
  if (pickupCheckRunning || Date.now() - serverStartedAt < PICKUP_WAIT_MS) return;
  pickupCheckRunning = true;
  try {
    if (!unpickedOrders().length) return;
    const onDesktop = !IS_PRODUCTION && !DISABLE_WEB_RENDER && Boolean(process.env.DATABASE_URL);
    let seen: Awaited<ReturnType<typeof webAgentsSeen>> = null;
    if (onDesktop) {
      seen = await webAgentsSeen();
      if (!seen) return; // web unreachable: not knowing is no reason to alarm
      if (!webVersionSeen) await refreshWebVersion();
    }
    // An older web leaves no marks: a visit since the order counts instead.
    const marksPickup = !onDesktop || Boolean(webVersionSeen && compareVersions(webVersionSeen, MIN_WEB_MARKS_PICKUP) >= 0);
    const lastSeen = (worker: string) => {
      const own = isOtherAgent(worker) ? getAgent(worker.slice(6))?.last_seen_at : museLastSeenAt;
      const remote = isOtherAgent(worker) ? seen?.agents?.[worker.slice(6)] : seen?.muse;
      return Math.max(Date.parse(own ?? "") || 0, Date.parse(remote ?? "") || 0);
    };
    const suspect = (o: { worker: string; since: number }) => marksPickup || lastSeen(o.worker) <= o.since;
    if (!unpickedOrders().some(suspect)) return;
    // Marks and alarms of the other machine, read once per order: after this
    // it is either marked as taken or has its bell entry.
    if (process.env.DATABASE_URL) await mergeBridgeTablesFromPostgres({ force: true, tables: ["claude_requests", "notifications"] });
    for (const { request, worker, since, title } of unpickedOrders().filter(suspect)) {
      const last = lastSeen(worker);
      const name = agentName(worker);
      const quiet = last ? Math.round((Date.now() - last) / 60_000) : null;
      const state = quiet === null ? `${name} chưa kết nối lần nào gần đây.` : quiet <= 2 ? `${name} có kết nối nhưng không vào lấy việc.` : `${name} im lặng ${quiet < 120 ? `${quiet} phút` : `${Math.round(quiet / 60)} giờ`}.`;
      notifyOrderUnpicked(request, worker, noticeTitle(name, sentenceCase(ORDER_KIND_LABELS[request.kind] || request.kind), "Chưa nhận việc"),
        `${title ? `${title}\n` : ""}Đã chờ ${Math.max(1, Math.round((Date.now() - since) / 60_000))} phút. ${state}${quiet !== null && quiet <= 2 ? "" : restHint()}`);
      emitDesktopDataChanged();
    }
  } catch (error) {
    console.error("Unpicked order check failed:", error instanceof Error ? error.message : String(error));
  } finally { pickupCheckRunning = false; }
}
setInterval(() => { void checkUnpickedOrders(); }, Math.min(60_000, PICKUP_WAIT_MS)).unref();

/** POST /api/claude-requests/:id/reassign { worker }: a waiting order nobody
 *  took goes to another agent, with the parts it covers. */
async function handleReassignRequest(req: IncomingMessage, res: ServerResponse, requestId: string) {
  const user = requireUser(req, res);
  if (!user) return;
  const to = ((await readJsonBody(req).catch(() => ({}))) as { worker?: unknown }).worker;
  if (!isAgentValue(to)) { sendJson(res, 400, { error: "Chưa chọn agent." }); return; }
  await mergeBridgeTablesFromPostgres({ force: true, tables: ["claude_requests", "projects", "agents"] }).catch(() => {});
  const request = getClaudeRequest(requestId);
  if (!request || request.owner_email !== user.email) { sendJson(res, 404, { error: "Không tìm thấy lệnh này." }); return; }
  const stored = safeParseJson(request.payload_json) as Record<string, unknown>;
  const from = isOtherAgent(stored.agentId) ? stored.agentId : "Muse";
  if (request.status !== "pending") { clearOrderUnpicked(user.email, request.id, from); sendJson(res, 409, { error: "Lệnh này đã đóng, không cần giao lại." }); return; }
  if (stored.pickedAt) { clearOrderUnpicked(user.email, request.id, from); sendJson(res, 409, { error: `${agentName(from)} vừa nhận việc này rồi, không cần giao lại.` }); return; }
  if (to === from) { sendJson(res, 400, { error: `Lệnh này đang giao cho ${agentName(to)}.` }); return; }
  if (request.kind === "channel_reload") { sendJson(res, 400, { error: "Số liệu kênh chỉ Muse lấy được." }); return; }
  const unusable = assertAgentUsable(user.email, to) ?? (isOtherAgent(to) ? newOrdersBlocked() : null);
  if (unusable) { sendJson(res, 409, { error: unusable }); return; }

  const { order: _o, agentName: _n, agentId: _a, pickedAt: _p, ...rest } = stored;
  const payload = { ...rest, ...agentIdOf(to), assignedAt: new Date().toISOString() } as Record<string, unknown>;
  const project = typeof payload.projectId === "string" ? getUserProject(user.email, payload.projectId) : undefined;
  if (project) {
    const parts = readProjectParts(project);
    const config = { ...((parts.workConfig && typeof parts.workConfig === "object" ? parts.workConfig : {}) as Record<string, unknown>) };
    const move = (key: string) => {
      const part = (parts[key] && typeof parts[key] === "object" ? parts[key] : {}) as Record<string, unknown>;
      if (part.status === "done") return; // delivered already: stays with whoever made it
      parts[key] = { ...part, provider: to, requestId: request.id, note: `Đã giao ${agentName(to)}, đang xử lý`, updatedAt: new Date().toISOString() };
      const configKey = APPROVAL_KEY_OF_PART[key];
      if (configKey && config[configKey] === from) config[configKey] = to;
    };
    if (request.kind === "story_production") {
      const mine = (payload.parts && typeof payload.parts === "object" ? payload.parts : {}) as Record<string, unknown>;
      for (const key of PROJECT_PART_KEYS) if (mine[APPROVAL_KEY_OF_PART[key]] === "Muse") move(key);
    } else if (request.kind === "aff_script") move("script");
    else if (typeof payload.part === "string") move(payload.part);
    else if (CLIP_ORDER_KINDS.includes(request.kind)) { parts.clipMode = { ...clipModeOf(parts), maker: to }; move("video"); }
    parts.workConfig = config;
    updateProjectParts(project.id, JSON.stringify(parts));
  }
  updateClaudeRequestPayload(request.id, buildOrder(user.email, request.kind, payload));
  clearOrderUnpicked(user.email, request.id, from);
  emitDesktopDataChanged();
  sendJson(res, 200, { ok: true, from: agentName(from), to: agentName(to) });
}

/** One set of visiting hours for every agent; saved in Cài đặt ▸ Agent kết nối. */
function agentHours() {
  return readAgentHours(storedAgentHours());
}
/** Agents rest outside their sessions: say when the next visit is and how to start now. */
const restHint = () => gate.isReady() ? ` Giờ hẹn kế tiếp: ${nextVisit(agentHours())}. Cần ngay thì nhắn "bắt đầu" bên trang của agent.` : "";
/** What the owner pastes to a new agent. The token is never part of it. */
function agentGuide(name: string): string {
  const door = gate.isReady(), hours = agentHours();
  return [
    `Bạn là "${name}", agent làm việc cho app AI Video Studio.`,
    "",
    `Server: ${agentServerUrl()}`,
    door ? "Địa chỉ này thay cho mọi địa chỉ server cũ (onrender.com). Mọi địa chỉ /api/bridge/... ghi ở đây và trong lệnh đều nối sau Server ở trên." : "",
    name === "Muse" ? "Token: dùng đúng token đang có trong kho bảo mật của bạn, không in ra chat." : "Token: chủ đưa riêng, bắt đầu bằng avs_. Cất trong kho bảo mật của bạn, không in ra chat.",
    "Mọi lời gọi gửi header: Authorization: Bearer <token>",
    "",
    "1. Thử kết nối: GET /api/bridge/hello → phải trả về đúng tên của bạn.",
    ...(door ? [
      "2. PHIÊN LÀM VIỆC. Ngoài phiên thì không gọi gì cả.",
      `   a. Đặt một lịch lặp hằng ngày, không hết hạn, vào lúc ${hours.times.join(", ")} (múi giờ ${hours.tz}). Đây là lịch duy nhất: bỏ mọi lịch cũ hỏi theo phút hoặc theo giây.`,
      "   b. Đến giờ hẹn, hoặc ngay khi chủ nhắn \"bắt đầu\": làm bước 3 và bước 7 một lần.",
      "   c. Bước 3 trả về session: \"work\" = vào phiên: vừa làm lệnh vừa lặp bước 3 và 7 mỗi 20 giây. session: \"end\" = hết lệnh: trả lời nốt tin mới rồi dừng vòng lặp, chờ giờ hẹn sau.",
      "   d. Bạn không gọi được địa chỉ web hoặc không đặt được lịch này thì báo chủ NGAY, ghi rõ giới hạn của bạn.",
    ] : ["2. Lập một tác vụ tự chạy lặp mỗi 1 phút để làm bước 3 và 7. Nếu bạn không gọi được địa chỉ web hoặc không tự chạy lặp được thì báo chủ NGAY, đừng nhận việc."]),
    "",
    "NHẬN VIỆC",
    ...(door ? [
      "3. GET /api/bridge/requests → danh sách lệnh đang chờ của bạn (chỉ có id, loại, tên dự án). Có problem nghĩa là bài nộp trước bị từ chối: đọc lý do rồi sửa.",
      "4. Lệnh nào chưa làm: GET /api/bridge/requests/<id> lấy nội dung, mỗi lệnh chỉ lấy một lần. Đọc request.payload_json.order.instruction và làm ĐÚNG như vậy. Lệnh đã ghi đủ việc, quy tắc, dữ liệu và chỗ nộp.",
      "5. Nộp chữ (JSON): gọi thẳng địa chỉ ghi trong lệnh. Nộp FILE (ảnh, video, âm thanh, kể cả file gửi trong chat) làm 3 bước:",
      "   a. POST /api/bridge/upload-url → { uploadId, url }.",
      "   b. PUT file vào url đó, body là file, KHÔNG gửi header Authorization.",
      "   c. Gọi đúng địa chỉ nộp ghi trong lệnh, thêm uploaded=<uploadId> vào phần sau dấu ?, body để trống. Mỗi uploadId dùng cho một file.",
      "   App báo 409 hoặc 422 thì đọc lỗi, sửa rồi nộp lại. Trả về 202 queued: true nghĩa là đã nhận, app xử lý sau; không gửi lại.",
    ] : [
      "3. GET /api/bridge/requests → các lệnh đang chờ, chỉ gồm việc giao cho bạn.",
      "4. Với mỗi lệnh: đọc payload_json.order.instruction và làm ĐÚNG như vậy. Lệnh đã ghi đủ việc, quy tắc, dữ liệu và chỗ nộp.",
      "5. Nộp file/nội dung vào đúng địa chỉ ghi trong lệnh. App báo 409 hoặc 422 thì đọc lỗi, sửa rồi nộp lại.",
    ]),
    "6. Đóng lệnh: POST /api/bridge/requests/<id>/complete { \"status\": \"done\" hoặc \"failed\", \"resultNote\": \"...\" }.",
    "",
    "CHAT VỚI CHỦ",
    "7. GET /api/bridge/inbox?since=<thời điểm ISO lần đọc trước> → tin nhắn mới của chủ gửi cho bạn (kèm thread_id).",
    "8. Trả lời: POST /api/bridge/reply { \"threadId\": \"...\", \"content\": \"...\" }. Cần đọc lại cả đoạn: GET /api/bridge/history?threadId=...",
    ...CHAT_RULES.map((rule) => `   - ${rule}`),
    "   Tin có ảnh/file của chủ thì kèm files: [{ name, url, expiresAt }]. Tải bằng url (không cần token, hạn 24 giờ; hết hạn thì đọc lại history để lấy url mới). deleted: true = chủ đã xóa file.",
    "",
    "Không làm việc ngoài lệnh: chat chỉ để hỏi đáp, việc sản xuất chỉ nhận ở bước 3. Không làm được thì đóng lệnh failed và ghi rõ lý do.",
  ].filter((line, i, all) => line || all[i - 1]).join("\n");
}

async function handleBridgeHello(req: IncomingMessage, res: ServerResponse) {
  if (!(await requireBridgeToken(req, res))) return;
  const name = agentName(callerOf(req));
  sendJson(res, 200, { ok: true, agent: name, guide: agentGuide(name) });
}

/** GET/POST /api/agents, POST /api/agents/:id/token, DELETE /api/agents/:id.
 *  A token is returned once, when it is made. */
async function handleAgents(req: IncomingMessage, res: ServerResponse, agentId?: string, action?: string) {
  const user = requireUser(req, res);
  if (!user) return;
  // The open Settings box keeps asking who is connected: no need to wake the shared database.
  const seenOnly = new URL(req.url ?? "", "http://localhost").searchParams.get("seen") === "1";
  if (!seenOnly) await mergeBridgeTablesFromPostgres({ force: true, tables: ["agents"] }).catch(() => {});
  // Agents call the web server, so it knows best when each was last seen.
  const seen = await agentsSeen(user.email, !seenOnly);
  const view = (a: AgentRecord) => ({ value: `agent:${a.id}`, id: a.id, name: a.name, hint: a.token_hint, status: a.status, lastSeenAt: seen?.agents?.[a.id] ?? a.last_seen_at, createdAt: a.created_at });
  const list = () => ({ ok: true, serverUrl: agentServerUrl(), door: gate.isReady(), museGuide: agentGuide("Muse"), hours: agentHours(), restHint: restHint().trim(), blocked: newOrdersBlocked(), museLastSeenAt: seen?.muse ?? museLastSeenAt, seenKnown: Boolean(seen), agents: listAgents(user.email).map(view) });
  if (req.method === "GET" && !agentId) { sendJson(res, 200, list()); return; }
  const existing = agentId ? getAgent(agentId) : undefined;
  if (agentId && (!existing || existing.owner_email !== user.email || existing.status !== "active")) { sendJson(res, 404, { error: "Không tìm thấy agent này." }); return; }
  if (req.method === "GET" && existing) {
    const kept = readAgentToken(existing.id);
    sendJson(res, 200, { ok: true, token: kept && hashToken(kept) === existing.token_hash ? kept : null, guide: agentGuide(existing.name) });
    return;
  }
  if (req.method === "DELETE" && existing) {
    saveAgentToken(existing.id, "");
    await gate.dropKey(`agent:${existing.id}`).catch(() => {});
    for (const r of listPendingClaudeRequests()) {
      if ((safeParseJson(r.payload_json) as Record<string, unknown>).agentId === `agent:${existing.id}`) updateClaudeRequest(r.id, { status: "failed", result_note: "Agent này đã bị xóa — chọn agent khác rồi giao lại." });
    }
    saveAgent({ ...existing, token_hash: `removed:${existing.id}`, status: "removed" });
    sendJson(res, 200, list());
    return;
  }
  let name = existing?.name ?? "";
  if (!existing) {
    const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
    name = typeof body.name === "string" ? body.name.trim().replace(/\s+/g, " ").slice(0, 40) : "";
    if (!name) { sendJson(res, 400, { error: "Đặt tên cho agent." }); return; }
    const taken = ["muse", ...listAgents(user.email).filter((a) => a.status === "active").map((a) => a.name.toLowerCase())];
    if (taken.includes(name.toLowerCase())) { sendJson(res, 409, { error: `Đã có agent tên "${name}".` }); return; }
  } else if (action !== "token") { sendJson(res, 404, { error: "Không có thao tác này." }); return; }
  const token = `avs_${randomBytes(24).toString("hex")}`;
  const agent = saveAgent({ id: existing?.id, owner_email: user.email, name, token_hash: hashToken(token), token_hint: token.slice(0, 8), status: "active" });
  if (!IS_PRODUCTION) saveAgentToken(agent.id, token);
  sendJson(res, existing ? 200 : 201, { ...list(), created: view(agent), token, guide: agentGuide(agent.name) });
}


/** System-wide delivery rule (owner, 2026-12-08): a Muse result must land
 *  as real content/files in the app — never status/note only. Evidence
 *  check used by request completion and part-status "done". */
/** Hình của dự án Story so với kịch bản: đủ cảnh, đủ clip chuyển động chưa.
 *  Dự án AFF hoặc chưa có cảnh → null (không áp dụng). */
function storyVisualsOf(projectId: string, parts: Record<string, unknown>): StoryVisualState | null {
  const project = getProject(projectId);
  if (!project || project.mode === "affiliate") return null;
  const scenes = listScenes(projectId);
  if (!scenes.length) return null;
  const rec = (parts.illustrations && typeof parts.illustrations === "object" ? parts.illustrations : {}) as Record<string, unknown>;
  const rules = getUserSettings(project.owner_email).story_rules?.trim() || DEFAULT_STORY_RULES;
  const length = storyLengthSec(Number(project.target_duration_sec) || 300, scenes);
  return storyVisualState(Array.isArray(rec.files) ? rec.files as Array<Record<string, unknown>> : [], scenes.length, storyClipTarget(parts.motionClips, rules, length, scenes.length), rec.clipLimit === true, cleanMotionMode(parts.motionMode) === "acting");
}

/** The motion of a new Story: the owner's choice, else acting when this machine can make it. */
async function newStoryMotion(ownerEmail: string): Promise<string> {
  return getUserSettings(ownerEmail).scene_motion ?? (!DISABLE_WEB_RENDER && (await checkLocalMaker()).acting.ok ? "acting" : "clip");
}

/** Scenes whose picture came with acting, by the id each scene has in the render. */
function sceneActing(parts: Record<string, unknown>, scenes: Array<{ id: string; assetId: string | null }>): Record<string, SceneActing> {
  if (cleanMotionMode(parts.motionMode) !== "acting") return {};
  const files = (parts.illustrations as { files?: unknown } | undefined)?.files;
  const byAsset = new Map((Array.isArray(files) ? files as Array<Record<string, unknown>> : []).map((f) => [f.assetId, readActing(f.acting).acting]));
  return Object.fromEntries(scenes.flatMap((s) => { const a = byAsset.get(s.assetId); return a ? [[s.id, a]] : []; }));
}

function storyVisualAssetIds(parts: Record<string, unknown>): Set<unknown> {
  const files = (parts.illustrations as { files?: unknown } | undefined)?.files;
  return new Set((Array.isArray(files) ? files as Array<Record<string, unknown>> : []).map((f) => f.assetId));
}

/** Gắn tranh/clip agent đã nộp vào đúng cảnh theo số trong tên file, để app
 *  ghép video dùng được. Cảnh chủ tự chọn media khác thì giữ nguyên. */
function linkStoryVisuals(projectId: string, parts: Record<string, unknown>) {
  if (getProject(projectId)?.mode === "affiliate") return;
  const rec = (parts.illustrations && typeof parts.illustrations === "object" ? parts.illustrations : {}) as Record<string, unknown>;
  const files = Array.isArray(rec.files) ? rec.files as Array<Record<string, unknown>> : [];
  if (!files.length) return;
  const scenes = listScenes(projectId);
  for (const file of files) {
    const n = sceneNumberOf(String(file.fileName ?? ""));
    const scene = n ? scenes[n - 1] : undefined;
    if (!scene || typeof file.assetId !== "string" || scene.source_asset_id === file.assetId || !getAsset(file.assetId)) continue;
    if (scene.source_asset_id && getAsset(scene.source_asset_id) && !storyVisualAssetIds(parts).has(scene.source_asset_id)) continue;
    updateScene(scene.id, { source_asset_id: file.assetId });
  }
}

function partHasDelivery(projectId: string, parts: Record<string, unknown>, part: string): boolean {
  const rec = (parts[part] && typeof parts[part] === "object" ? parts[part] : {}) as Record<string, unknown>;
  if (Array.isArray(rec.files) && rec.files.length) return true;
  if (typeof rec.text === "string" && rec.text.trim()) return true;
  if (part === "script") return listScenes(projectId).length > 0;
  if (part === "title") return Boolean(String(parts.finalTitle ?? "").trim());
  if (part === "tags") return Boolean(String(parts.hashtags ?? "").trim() || String(parts.description ?? "").trim());
  if (part === "voice" || part === "video") {
    const want = part === "voice" ? "audio" : "video";
    return listAssets(projectId).some((a) => a.type === want || a.file_path.includes(`claude-${part}`));
  }
  if (part === "thumbnail") return Boolean(getProject(projectId)?.thumbnail_path);
  return false;
}
function partIsCancelled(parts: Record<string, unknown>, part: string): boolean {
  const rec = (parts[part] && typeof parts[part] === "object" ? parts[part] : {}) as Record<string, unknown>;
  return rec.status === "cancelled";
}
function requestDeliveryEvidence(request: NonNullable<ReturnType<typeof getClaudeRequest>>): string | null {
  const since = Date.parse(request.created_at) - 60_000;
  let payload: Record<string, unknown> = {};
  try { payload = JSON.parse(request.payload_json) as Record<string, unknown>; } catch { payload = {}; }
  const projectId = typeof payload.projectId === "string" ? payload.projectId : "";
  switch (request.kind) {
    case "channel_reload":
      return listChannelSnapshots(request.owner_email, "tiktok").some((x) => Date.parse(x.created_at) >= since)
        ? null : "Chưa có snapshot kênh nào được ghi — giao số qua POST /api/bridge/channel-snapshots trước.";
    case "product_search":
      return listProducts(request.owner_email).some((x) => Date.parse(x.created_at) >= since)
        ? null : "Chưa có sản phẩm nào vào kho chờ duyệt — giao qua POST /api/bridge/products trước.";
    case "story_key":
      return "Kịch bản Story phải giao qua POST /api/bridge/story-rows (endpoint đó tự đóng yêu cầu khi dòng KichBanYTB đã ghi).";
    case "aff_script": {
      if (!projectId || !getProject(projectId)) return "Yêu cầu không gắn dự án hợp lệ.";
      return listScenes(projectId).length ? null : "Dự án chưa có cảnh kịch bản nào — giao qua POST /api/bridge/projects/:id/script trước.";
    }
    case "story_production": {
      const project = projectId ? getProject(projectId) : undefined;
      if (!project) return "Yêu cầu không gắn dự án hợp lệ.";
      let parts: Record<string, unknown> = {};
      try { parts = project.parts_json ? JSON.parse(project.parts_json) as Record<string, unknown> : {}; } catch { parts = {}; }
      const cfg = sanitizeWorkConfig((payload.parts as Record<string, unknown>) ?? parts.workConfig, project.mode);
      const owed: string[] = [];
      if (cfg.script === "Muse") owed.push("script");
      if (cfg.illustrations === "Muse") owed.push("illustrations");
      if (cfg.thumbnail === "Muse") owed.push("thumbnail");
      if (cfg.metadata === "Muse") owed.push("title", "tags");
      if (cfg.video === "Muse") owed.push("video");
      // Phần chủ đã dừng, hủy, giao người khác hoặc agent đã báo lỗi thì không chặn việc đóng lệnh.
      const dropped = owed.filter((k) => { const r = (parts[k] ?? {}) as Record<string, unknown>; return r.status === "cancelled" || r.status === "error" || (r.provider !== undefined && r.provider !== (payload.agentId ?? "Muse")); });
      for (const k of dropped) owed.splice(owed.indexOf(k), 1);
      const missing = owed.filter((k) => !partHasDelivery(projectId, parts, k));
      const visuals = owed.includes("illustrations") && !missing.includes("illustrations") ? storyVisualsOf(projectId, parts) : null;
      if (visuals && !visuals.complete) missing.push(`illustrations (${visuals.gap})`);
      // Lệnh tự ghép voice + video: video có sẵn từ trước (chưa ghép) không
      // tính — phải là video giao sau khi lệnh này được tạo.
      if (payload.requireFreshVideo === true && owed.includes("video") && !missing.includes("video")) {
        const fresh = listAssets(projectId).some((a) => (a.type === "video" || a.file_path.includes("claude-video")) && Date.parse(a.created_at) >= since);
        if (!fresh) missing.push("video (bản đã ghép voice mới — video giao trước lệnh này không tính)");
      }
      return missing.length ? `Chưa giao nội dung/file cho phần: ${missing.join(", ")} — giao qua POST /api/bridge/projects/:id/part-files (hoặc script endpoint) trước khi đóng yêu cầu.` : null;
    }
    case "clip_frames":
    case "clip_videos":
    case "clip_revise": {
      const project = projectId ? getProject(projectId) : undefined;
      const plan = project ? clipPlanOf(readProjectParts(project)) : null;
      if (!plan) return "Dự án không còn chia clip.";
      const slot: ClipSlotName = payload.slot === "frame" ? "frame" : "clip";
      const targets = Array.isArray(payload.targets) ? payload.targets as number[] : [];
      const missing = targets.filter((n) => !((plan.items.find((i) => i.n === n)?.[slot].file?.deliveredAt ?? "") >= request.created_at));
      return missing.length ? `Chưa nộp ${slot === "frame" ? "khung hình" : "clip"}: ${missing.join(", ")}.` : null;
    }
    case "part_revise": {
      const project = projectId ? getProject(projectId) : undefined;
      if (!project) return "Yêu cầu không gắn dự án hợp lệ.";
      let parts: Record<string, unknown> = {};
      try { parts = project.parts_json ? JSON.parse(project.parts_json) as Record<string, unknown> : {}; } catch { parts = {}; }
      const part = typeof payload.part === "string" ? payload.part : "";
      const rec = (parts[part] && typeof parts[part] === "object" ? parts[part] : {}) as Record<string, unknown>;
      if (rec.status === "cancelled") return null;
      return rec.status === "review" || rec.status === "done" ? null
        : `Chưa nộp lại bản sửa cho phần ${part} — giao qua POST /api/bridge/projects/:id/part-files (part="${part}") trước khi đóng lệnh.`;
    }
    default: return null;
  }
}

/** Lệnh đã đóng mà phần việc còn "Đang xử lý" dù đã có nội dung (agent giữ
 *  bản cũ, không nộp lại) → chuyển sang Chờ duyệt hoặc Xong, không treo mãi.
 *  Kịch bản đã tạo voice thì coi như đã duyệt. */
function settleDeliveredParts(project: ProjectRecord): boolean {
  const parts = readProjectParts(project);
  const isDone = (key: string) => (parts[key] as { status?: string } | undefined)?.status === "done";
  let changed = false;
  for (const part of ["script", "illustrations", "video", "thumbnail", "title", "tags"]) {
    const rec = (parts[part] && typeof parts[part] === "object" ? parts[part] : {}) as Record<string, unknown>;
    if (rec.status !== "doing" || !isAgentValue(rec.provider) || typeof rec.requestId !== "string") continue;
    // Duyệt / từ chối có lệnh riêng: còn mở thì agent vẫn đang làm tiếp.
    if ([rec.requestId, rec.approvedRequestId, rec.revisionRequestId].some((id) => typeof id === "string" && getClaudeRequest(id)?.status !== "done")) continue;
    if (part === "video" && clipModeOf(parts).enabled) continue;
    if (!partHasDelivery(project.id, parts, part)) continue;
    if (part === "illustrations" && storyVisualsOf(project.id, parts)?.complete === false) continue;
    const status = part === "script" && isDone("voice") ? "done" : gatePartDone(parts, part, "done");
    parts[part] = { ...rec, status, note: `${agentName(rec.provider)} đã đóng lệnh, giữ bản đã có`, updatedAt: new Date().toISOString() };
    changed = true;
  }
  if (changed) { updateProjectParts(project.id, JSON.stringify(parts)); invalidateStatsCache(project.owner_email); }
  return changed;
}
// Chỉ đọc dữ liệu trên máy; đợi 2 phút sau khi mở để đồng bộ xong đã.
const SETTLE_AFTER_START_MS = Math.min(120_000, PICKUP_WAIT_MS);
setInterval(() => {
  if (Date.now() - serverStartedAt < SETTLE_AFTER_START_MS) return;
  try {
    if (listProjectsWithPartsDoing().filter(settleDeliveredParts).length) emitDesktopDataChanged();
    for (const p of listProjectsOfUnmadeProducts()) markProductMade(p.id);
    void settleAllStuckParts().then(autoJoinStories).then(runVoiceLangs).then(runDrawings);
    void autoTranslateStories().catch((error) => console.error("Auto translate failed:", error instanceof Error ? error.message : String(error)));
  }
  catch (error) { console.error("Settle parts failed:", error instanceof Error ? error.message : String(error)); }
}, Math.min(60_000, PICKUP_WAIT_MS)).unref();

async function handleBridgeCompleteRequest(req: IncomingMessage, res: ServerResponse, requestId: string) {
  if (!(await requireBridgeToken(req, res))) return;
  // Merge first: after a backend restart the local SQLite is empty until
  // the Postgres merge runs, and completing without it 404s on requests
  // that genuinely exist (hit live 2026-12-07).
  await mergeBridgeTablesFromPostgres().catch((error) => console.error("Bridge merge failed:", error instanceof Error ? error.message : String(error)));
  const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
  const status = body.status === "failed" ? "failed" : "done";
  const existing = getClaudeRequest(requestId);
  if (!existing) { sendJson(res, 404, { error: "Request not found" }); return; }
  const notMine = requestBlocked(req, existing);
  if (notMine) { sendJson(res, 403, { error: notMine }); return; }
  if (status === "done" && existing.status !== "done") {
    const gap = existing.kind === "subtitle_translate" ? await subtitleGap(safeParseJson(existing.payload_json) as Record<string, never>) : requestDeliveryEvidence(existing);
    if (gap) { sendJson(res, 409, { error: gap }); return; }
  }
  const updated = updateClaudeRequest(requestId, {
    status,
    result_note: typeof body.resultNote === "string" ? body.resultNote : typeof body.note === "string" ? body.note : undefined,
  });
  if (!updated) {
    sendJson(res, 404, { error: "Request not found" });
    return;
  }
  // The agent gave up on a clip order: show which items failed and why.
  if (status === "failed" && existing.status === "pending" && CLIP_ORDER_KINDS.includes(existing.kind)) {
    const payload = safeParseJson(existing.payload_json) as Record<string, unknown>;
    const project = getProject(String(payload.projectId ?? ""));
    const parts = project ? readProjectParts(project) : {};
    const plan = clipPlanOf(parts);
    if (project && plan) {
      const slot: ClipSlotName = payload.slot === "frame" ? "frame" : "clip";
      for (const item of plan.items) {
        if ((payload.targets as number[]).includes(item.n) && item[slot].status === "doing") item[slot] = { ...item[slot], status: "error", note: updated.result_note || "Agent báo không làm được" };
      }
      saveClipPlan(project.id, parts, plan);
    }
  }
  // Agent bỏ cả lệnh gộp (hết lượt, bị giới hạn): phần còn dở báo Lỗi kèm lý do, không treo "Đang làm" mãi.
  if (status === "failed" && existing.status === "pending" && existing.kind === "story_production") {
    const project = getProject(String((safeParseJson(existing.payload_json) as Record<string, unknown>).projectId ?? ""));
    const parts = project ? readProjectParts(project) : {};
    let stuck = 0;
    for (const key of PROJECT_PART_KEYS) {
      const rec = parts[key] as Record<string, unknown> | undefined;
      if (rec?.status !== "doing" || rec.requestId !== existing.id || openOrderOfPart(rec)) continue;
      parts[key] = { ...rec, status: "error", note: updated.result_note || "Agent báo không làm được", updatedAt: new Date().toISOString() };
      stuck += 1;
    }
    if (project && stuck) updateProjectParts(project.id, JSON.stringify(parts));
  }
  if (status === "failed" && existing.status === "pending" && existing.kind === "part_revise") {
    const payload = safeParseJson(existing.payload_json) as Record<string, unknown>;
    const project = getProject(String(payload.projectId ?? ""));
    const parts = project ? readProjectParts(project) : {};
    const rec = parts[String(payload.part ?? "")] as Record<string, unknown> | undefined;
    if (project && rec?.status === "doing" && rec.revisionRequestId === existing.id) {
      parts[String(payload.part)] = { ...rec, ...NO_PROGRESS, status: "error", redoAt: null, note: updated.result_note || "Agent báo không làm được", updatedAt: new Date().toISOString() };
      updateProjectParts(project.id, JSON.stringify(parts));
    }
  }
  if (status === "done") {
    const project = getProject(String((safeParseJson(existing.payload_json) as Record<string, unknown>).projectId ?? ""));
    if (project) settleDeliveredParts(project);
  }
  emitDesktopDataChanged();
  sendJson(res, 200, { ok: true, request: updated });
}

async function handleBridgeChannelSnapshot(req: IncomingMessage, res: ServerResponse) {
  if (!(await requireMuseToken(req, res))) return;
  const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
  const requestId = typeof body.requestId === "string" ? body.requestId : "";
  const request = requestId ? getClaudeRequest(requestId) : undefined;
  const ownerEmail = request?.owner_email ?? (typeof body.ownerEmail === "string" ? body.ownerEmail : "");
  if (!ownerEmail) {
    sendJson(res, 400, { error: "Cần requestId của một channel_reload request (hoặc ownerEmail)" });
    return;
  }
  const num = (v: unknown): number | null => {
    if (v === undefined || v === null || v === "") return null;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
  };
  const snapshot = createChannelSnapshot({
    ownerEmail,
    platform: String(body.platform ?? "tiktok"),
    channelName: body.channelName ? String(body.channelName) : null,
    followers: num(body.followers),
    videoCount: num(body.videoCount),
    totalLikes: num(body.totalLikes),
    totalViews: num(body.totalViews),
    source: body.source === "API" ? "API" : "Chrome",
  });
  invalidateStatsCache(ownerEmail);
  if (request && request.kind === "channel_reload") {
    updateClaudeRequest(request.id, { status: "done", result_note: `Đã ghi snapshot ${snapshot.platform}: ${snapshot.followers ?? "?"} follow` });
  }
  emitDesktopDataChanged();
  sendJson(res, 201, { ok: true, snapshot });
}

async function handleBridgeCreatePendingProduct(req: IncomingMessage, res: ServerResponse) {
  if (!(await requireBridgeToken(req, res))) return;
  const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
  const requestId = typeof body.requestId === "string" ? body.requestId : "";
  const request = requestId ? getClaudeRequest(requestId) : undefined;
  if (!request || request.kind !== "product_search") {
    sendJson(res, 400, { error: "Cần requestId của một product_search request đang pending" });
    return;
  }
  const notMine = requestBlocked(req, request);
  if (notMine) { sendJson(res, 403, { error: notMine }); return; }
  const itemId = String(body.itemId ?? "").trim();
  const productName = String(body.productName ?? "").trim();
  if (!itemId || !productName) {
    sendJson(res, 400, { error: "itemId và productName là bắt buộc" });
    return;
  }
  const product = createProduct({
    ownerEmail: request.owner_email,
    itemId,
    productName,
    shopName: body.shopName ? String(body.shopName) : null,
    // sourceUrl is the name the bridge connector doc has always used for the
    // product's source link — accept it as an alias of originalUrl so links
    // Muse sends stop falling on the floor.
    originalUrl: body.originalUrl ? String(body.originalUrl) : body.sourceUrl ? String(body.sourceUrl) : null,
    affiliateUrl: body.affiliateUrl ? String(body.affiliateUrl) : null,
    variation: body.variation ? String(body.variation) : null,
    priceReference: body.priceReference ? String(body.priceReference) : null,
    commissionType: body.commissionType ? String(body.commissionType) : null,
    // Same story for sales evidence: the doc's salesNote lands in key_points
    // (Sheet column I) when no explicit keyPoints were sent.
    keyPoints: body.keyPoints ? String(body.keyPoints) : body.salesNote ? String(body.salesNote) : null,
    // Mục 2 sales evidence (app-side only, never pushed to the Sheet):
    // sold count as the marketplace displays it + where/when it was read +
    // how many creators already promote the product + an honesty label
    // when the evidence is thin. Absent = null, the UI shows nothing.
    soldCount: body.soldCount !== undefined && body.soldCount !== null && body.soldCount !== "" ? String(body.soldCount) : null,
    soldSource: body.soldSource ? String(body.soldSource) : null,
    creatorCount: typeof body.creatorCount === "number" && Number.isFinite(body.creatorCount) && body.creatorCount >= 0 ? Math.round(body.creatorCount) : null,
    evidenceLabel: body.evidenceLabel ? String(body.evidenceLabel) : null,
    imageUrl: body.imageUrl ? String(body.imageUrl) : null,
    category: body.category ? String(body.category) : null,
    niche: body.niche ? String(body.niche) : null,
    approvalState: "pending",
  });
  invalidateStatsCache(request.owner_email);
  emitDesktopDataChanged();
  sendJson(res, 201, { ok: true, product });
}

/** Data repair from Claude's side: the first batch of bridge-created
 *  products lost their source link (the connector doc's field names didn't
 *  match the handler), so their DB rows — and therefore their Sheet rows —
 *  sit there with no original_url/shop/category. Muse re-finds the real
 *  values and patches them here; the patched row is pushed to the Sheet
 *  immediately so both stores agree. Only fields actually sent are touched. */
async function handleBridgePatchProduct(req: IncomingMessage, res: ServerResponse) {
  if (!(await requireMuseToken(req, res))) return;
  // The product may only exist in the Postgres mirror so far (created
  // from the desktop exe) — merge before the itemId lookup.
  await mergeBridgeTablesFromPostgres().catch((error) => console.error("Bridge merge failed:", error instanceof Error ? error.message : String(error)));
  const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
  const itemId = String(body.itemId ?? "").trim();
  if (!itemId) {
    sendJson(res, 400, { error: "itemId là bắt buộc" });
    return;
  }
  const product = getProductByItemId(itemId);
  if (!product) {
    sendJson(res, 404, { error: "Không tìm thấy sản phẩm với itemId này" });
    return;
  }
  const updates: Partial<Omit<NonNullable<ReturnType<typeof getProduct>>, "id" | "owner_email" | "created_at">> = {};
  if (body.originalUrl) updates.original_url = String(body.originalUrl);
  if (body.affiliateUrl) updates.affiliate_url = String(body.affiliateUrl);
  if (body.shopName) updates.shop_name = String(body.shopName);
  if (body.productName) updates.product_name = String(body.productName);
  if (body.category) updates.category = String(body.category);
  if (body.niche) updates.niche = String(body.niche);
  if (body.imageUrl) updates.image_url = String(body.imageUrl);
  if (body.priceReference) updates.price_reference = String(body.priceReference);
  // Mục 2 sales evidence fields (app-side only — fullSheetUpdateForProduct
  // deliberately does not carry them to the Sheet).
  if (body.soldCount !== undefined && body.soldCount !== null && body.soldCount !== "") updates.sold_count = String(body.soldCount);
  if (body.soldSource) updates.sold_source = String(body.soldSource);
  if (typeof body.creatorCount === "number" && Number.isFinite(body.creatorCount) && body.creatorCount >= 0) updates.creator_count = Math.round(body.creatorCount);
  if (body.evidenceLabel) updates.evidence_label = String(body.evidenceLabel);
  const updated = Object.keys(updates).length ? (updateProduct(product.id, updates) ?? product) : product;
  if (Object.keys(updates).length) invalidateStatsCache(product.owner_email);
  let sheetSync: "ok" | "failed" = "ok";
  let sheetError: string | undefined;
  try {
    await pushProductUpdatesToSheet([fullSheetUpdateForProduct(updated)]);
  } catch (error) {
    sheetSync = "failed";
    sheetError = error instanceof Error ? error.message : "Ghi sang Google Sheet thất bại";
    console.warn(`Bridge patch product ${itemId}: Sheet push failed: ${sheetError}`);
  }
  emitDesktopDataChanged();
  sendJson(res, 200, { ok: true, product: updated, sheetSync, ...(sheetError ? { sheetError } : {}) });
}

/** Muse delivers a finished Story script: appends a real row to the
 *  KichBanYTB tab (status "Đã viết") instead of only leaving the script in
 *  a request note the owner then has to copy by hand. When the story_key
 *  request id comes along, the request is closed here too. */
async function handleBridgeCreateStoryRow(req: IncomingMessage, res: ServerResponse) {
  if (!(await requireBridgeToken(req, res))) return;
  const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
  const topic = String(body.topic ?? "").trim();
  const script = String(body.script ?? "").trim();
  if (!topic || !script) {
    sendJson(res, 400, { error: "topic và script là bắt buộc" });
    return;
  }
  const notMine = requestBlocked(req, typeof body.requestId === "string" ? getClaudeRequest(body.requestId) : undefined);
  if (notMine) { sendJson(res, 403, { error: notMine }); return; }
  let row: number;
  try {
    row = await addContentQueueRowToSheet({
      topic,
      script,
      style: body.style ? String(body.style) : "",
      length: body.length ? String(body.length) : "",
    });
  } catch (error) {
    sendJson(res, 502, { error: error instanceof Error ? error.message : "Ghi kịch bản sang Google Sheet thất bại" });
    return;
  }
  const requestId = typeof body.requestId === "string" ? body.requestId : "";
  const request = requestId ? getClaudeRequest(requestId) : undefined;
  if (request && request.kind === "story_key") {
    updateClaudeRequest(request.id, { status: "done", result_note: `Đã ghi vào tab KichBanYTB dòng ${row}` });
  }
  // The story queue in ops-stats is read from this Sheet tab — a new row
  // changes it. Without a linked request there is no single owner to
  // invalidate; other owners' caches age out via the 120s revalidate.
  if (request?.owner_email) invalidateStatsCache(request.owner_email);
  emitDesktopDataChanged();
  sendJson(res, 201, { ok: true, row });
}

/** Muse delivers a finished AFF script (Mục 4, provider = "Muse"): the
 *  counterpart of handleGenerateProjectScript, minus the in-app AI call.
 *  Payload mirrors the shape generate-script itself persists:
 *    { scenes: [{ id?, type?, voiceText, templateId?, visualQuery?, speaker? }],
 *      title?, requestId? }
 *  (or the full generate-script output: { script: { scenes, metadata: { title } } }).
 *  Missing id/type/templateId are filled with the same conventions the AI
 *  prompt mandates: first scene "hook", last "outro", the rest "body";
 *  templateId defaults frame-liquid-bg-hero / frame-build-minimal /
 *  frame-logo-outro. Scenes land through replaceProjectScenes, product
 *  media is attached exactly like the in-app path, the project returns to
 *  "draft", the parts_json "script" marker flips waiting → done, and the
 *  linked aff_script request (explicit requestId, or the pending one whose
 *  payload names this project) is completed. */
/** Batch 2026-12-08 (items 7+10): Muse reports live part progress into
 * the project card and the notification bell. POST
 * /api/bridge/projects/:id/part-status { part, status, note } where
 * part ∈ script|illustrations|voice|video|thumbnail|title|tags and
 * status ∈ todo|doing|waiting|done|error. The card updates in place
 * via the desktop push channel; the bell entry links back to the
 * project so the owner can read the summary or open the detail. */
/** 1.2.8: realtime performance of the machine running this backend.
 * On the exe this is the user's PC (where voice actually runs); the
 * web UI only shows it in desktop mode. CPU figures are deltas since
 * the previous call, so the first call after boot reports 0. */
let lastPerfSample: { at: number; cpu: NodeJS.CpuUsage; totalIdle: number; totalTick: number } | null = null;
function handleSystemPerf(res: ServerResponse) {
  const cpus = os.cpus();
  let totalIdle = 0;
  let totalTick = 0;
  for (const cpu of cpus) {
    totalIdle += cpu.times.idle;
    totalTick += cpu.times.user + cpu.times.nice + cpu.times.sys + cpu.times.idle + cpu.times.irq;
  }
  const now = Date.now();
  const cpuUsage = process.cpuUsage();
  let appCpuPercent = 0;
  let totalCpuPercent = 0;
  if (lastPerfSample && now > lastPerfSample.at) {
    const elapsedMs = now - lastPerfSample.at;
    const appMicros = (cpuUsage.user - lastPerfSample.cpu.user) + (cpuUsage.system - lastPerfSample.cpu.system);
    appCpuPercent = Math.min(100, Math.round((appMicros / 1000 / elapsedMs / Math.max(1, cpus.length)) * 100));
    const idleDelta = totalIdle - lastPerfSample.totalIdle;
    const tickDelta = totalTick - lastPerfSample.totalTick;
    if (tickDelta > 0) totalCpuPercent = Math.min(100, Math.round((1 - idleDelta / tickDelta) * 100));
  }
  lastPerfSample = { at: now, cpu: cpuUsage, totalIdle, totalTick };
  sendJson(res, 200, {
    ok: true,
    appCpuPercent,
    totalCpuPercent,
    appRamMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
    cpuCores: cpus.length,
  });
}

async function handleBridgePartStatus(req: IncomingMessage, res: ServerResponse, projectId: string) {
  if (!(await requireBridgeToken(req, res))) return;
  await mergeBridgeTablesFromPostgres().catch((error) => console.error("Bridge merge failed:", error instanceof Error ? error.message : String(error)));
  const project = getProject(projectId);
  if (!project) {
    sendJson(res, 404, { error: "Project not found" });
    return;
  }
  const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
  const part = typeof body.part === "string" ? body.part : "";
  const status = typeof body.status === "string" ? body.status : "";
  const note = typeof body.note === "string" ? body.note.slice(0, 500) : "";
  const PARTS = ["script", "illustrations", "voice", "video", "thumbnail", "title", "tags"];
  const STATUSES = ["todo", "doing", "waiting", "review", "done", "error"];
  if (!PARTS.includes(part) || !STATUSES.includes(status)) {
    sendJson(res, 400, { error: `part phải thuộc ${PARTS.join("|")}, status thuộc ${STATUSES.join("|")}` });
    return;
  }
  let parts: Record<string, unknown> = {};
  try { parts = project.parts_json ? JSON.parse(project.parts_json) as Record<string, unknown> : {}; } catch { parts = {}; }
  const notMine = callerBlocked(req, project, part);
  if (notMine) { sendJson(res, 403, { error: notMine }); return; }
  if (partIsCancelled(parts, part)) { sendJson(res, 409, { error: `Chủ đã hủy phần ${part} — dừng, không nộp thêm.` }); return; }
  if (part === "video" && clipModeOf(parts).enabled) { sendJson(res, 409, { error: "Dự án này chia clip nhỏ — nộp từng clip theo lệnh clip_frames / clip_videos / clip_revise, không nộp video tổng." }); return; }
  if (status === "done" && !partHasDelivery(projectId, parts, part)) {
    sendJson(res, 409, { error: `Phần ${part} chưa có file/nội dung trong dự án — giao qua POST /api/bridge/projects/:id/part-files trước, không báo Xong suông.` });
    return;
  }
  // Đã duyệt = đã nộp bản mới (web cũ không xóa dấu redoAt khi nhận bài).
  const current = (parts[part] ?? {}) as Record<string, unknown>;
  const redoing = current.redoAt && !current.approvedAt;
  if (status === "done" && redoing && part !== "script") { sendJson(res, 409, { error: `Phần ${part} đang làm lại mà chưa nộp bản mới — giao qua POST /api/bridge/projects/:id/part-files trước.` }); return; }
  if (part === "illustrations" && body.clipLimit === true) parts[part] = { ...current, clipLimit: true };
  const visuals = status === "done" && part === "illustrations" ? storyVisualsOf(projectId, parts) : null;
  if (visuals && !visuals.complete) { sendJson(res, 409, { error: `Phần hình chưa đủ: ${visuals.gap}. Nộp bổ sung rồi báo lại.` }); return; }
  const prev = (parts[part] && typeof parts[part] === "object" ? parts[part] : {}) as Record<string, unknown>;
  const progressFields: Record<string, unknown> = {};
  for (const key of ["progress", "doneCount", "totalCount", "etaSec", "progressNote"]) {
    if (body[key] !== undefined) progressFields[key] = typeof body[key] === "string" ? String(body[key]).slice(0, 200) : body[key];
  }
  const gatedStatus = gatePartDone(parts, part, status);
  parts[part] = { ...prev, ...progressFields, status: gatedStatus, note: gatedStatus === "review" ? (note || "Đã xong — chờ bạn duyệt") : note, provider: callerOf(req), updatedAt: new Date().toISOString() };
  const updated = updateProjectParts(projectId, JSON.stringify(parts));
  emitDesktopDataChanged();
  // Mỗi việc chỉ báo một lần: bài đã nộp (part-files) hoặc chủ đã duyệt thì
  // báo "done" sau đó không kêu thêm; "đang làm" báo một lần mỗi lệnh.
  const reported = ["done", "review", "waiting"].includes(String(prev.status)) || Boolean(prev.approvedAt);
  if (status !== "todo" && (status === "error" || !reported)) try {
    const notice = partNotice(agentName(callerOf(req)), part, gatedStatus);
    createNotification({
      ownerEmail: project.owner_email,
      ...notice,
      body: noticeBody(project.title || project.topic || "Dự án", note),
      linkPage: "project",
      linkId: projectId,
      dedupeKey: `claude-part:${projectId}:${part}:${gatedStatus}:${orderIdOfPart(prev)}${status === "doing" ? "" : `:${note}`}`,
    });
  } catch (error) {
    console.error("Notification create failed (claude part):", error instanceof Error ? error.message : String(error));
  }
  sendJson(res, 200, { ok: true, project: updated, part, status });
}

/** Muse delivers actual part RESULTS into the project (2026-12-08 fix for
 *  "Xong nhưng exe không có file"): part-status alone only flipped a pill —
 *  thumbnail/title/hashtag/illustrations Muse produced stayed on Muse's
 *  side and never reached the app. This endpoint is the delivery path.
 *
 *  POST /api/bridge/projects/:id/part-files
 *  Two modes:
 *   - Raw file (one file per call; call again to append more, e.g. 55
 *     illustrations): query ?part=thumbnail&fileName=thumbnail.png
 *     &status=done&note=... with the file bytes as the body and its real
 *     Content-Type. Cap 64MB/file (Render free RAM — illustrations and
 *     thumbnails are far below this; finals stay on the PC by design).
 *   - JSON text result: { part, status?, note?, text?, finalTitle?,
 *     hashtags?, description? } — text lands in parts[part].text and the
 *     meta fields fill the Final package inputs.
 *  Files are stored exactly like owner uploads: R2 under
 *  <owner>/<projectId>/claude-<part>/<file> when R2 is configured (class
 *  project_asset, never auto-deleted), else local storage/projects/<id>/.
 *  An assets row is created (mirrors to Postgres, merges to the exe) and
 *  parts_json[part].files[] gains {assetId, fileName, mimeType, filePath,
 *  fileSize, deliveredAt} so the Story/AFF card can show view/download
 *  links via the existing authenticated /api/files route. Re-delivering
 *  the same fileName replaces its entry (old asset row/object removed)
 *  instead of piling duplicates. Thumbnail delivery also stamps
 *  projects.thumbnail_path. Status defaults to "done" — a part may only
 *  read Xong once its files/text are actually in the project. */
const BRIDGE_PART_FILE_MAX_BYTES = 64 * 1024 * 1024;
const BRIDGE_PART_KEYS = ["script", "illustrations", "voice", "video", "thumbnail", "title", "tags"];

/** Lưu một file kết quả vào phần việc: kho file, dòng asset, và thay bản cũ cùng tên hoặc cùng cảnh. */
async function storePartFile(project: ProjectRecord, part: string, safeName: string, mimeType: string, buffer: Buffer, sceneNo: number | null, acting: SceneActing | null, madeHere: string | null = null) {
  const projectId = project.id, category = `claude-${part}`;
  let storedPath: string;
  let localPath: string | null = madeHere;
  if (isR2Configured()) {
    storedPath = await uploadBufferToR2(buffer, r2Key(project.owner_email, projectId, category, safeName), mimeType);
  } else {
    if (!localPath) {
      const targetDir = resolve(STORAGE_DIR, projectId, category);
      await mkdir(targetDir, { recursive: true });
      localPath = join(targetDir, `${Date.now()}-${safeName}`);
      await writeFile(localPath, buffer);
    }
    storedPath = localPath;
  }
  const asset = createAsset({ projectId, type: assetType(mimeType, safeName), fileName: safeName, mimeType, filePath: storedPath, localPath, fileSize: buffer.length, category, storageClass: "project_asset" });
  // Files may arrive at the same time: read now so none of them is lost.
  const parts = readProjectParts(getProject(projectId) ?? project);
  const rec = (parts[part] && typeof parts[part] === "object" ? parts[part] : {}) as Record<string, unknown>;
  const files = Array.isArray(rec.files) ? [...(rec.files as Array<Record<string, unknown>>)] : [];
  // Replace a previous delivery of the same file name (or the same scene).
  const dupIdx = files.findIndex((f) => f.fileName === safeName || (sceneNo !== null && sceneNumberOf(String(f.fileName ?? "")) === sceneNo));
  if (dupIdx >= 0) dropPartAsset(files.splice(dupIdx, 1)[0].assetId, asset);
  files.push({ assetId: asset.id, fileName: safeName, mimeType, filePath: storedPath, fileSize: buffer.length, deliveredAt: new Date().toISOString(), ...(acting ? { acting } : {}) });
  return { asset, parts, files, storedPath };
}
/** Xóa bản cũ khi đã có bản thay. */
function dropPartAsset(oldId: unknown, by: { id: string; file_path: string }) {
  if (typeof oldId !== "string" || !oldId || oldId === by.id) return;
  const deleted = deleteAsset(oldId);
  // Not awaited: another file could be stored meanwhile and get lost.
  // Same file name = same R2 key, already overwritten by the new file.
  if (deleted?.file_path.startsWith("r2://") && deleted.file_path !== by.file_path) void deleteR2Object(deleted.file_path).catch((e) => console.warn("Old part file R2 delete failed:", e));
  if (deleted?.local_path && basename(dirname(deleted.local_path)) === DRAWN_DIR) void rm(deleted.local_path, { force: true }).catch(() => {});
}

async function handleBridgePartFiles(req: IncomingMessage, res: ServerResponse, projectId: string, url: URL) {
  if (!(await requireBridgeToken(req, res))) return;
  await mergeBridgeTablesFromPostgres().catch((error) => console.error("Bridge merge failed:", error instanceof Error ? error.message : String(error)));
  const project = getProject(projectId);
  if (!project) {
    sendJson(res, 404, { error: "Project not found" });
    return;
  }
  const contentTypeHeader = String(req.headers["content-type"] ?? "");
  const isJson = contentTypeHeader.includes("application/json");
  let part = "";
  let status = "done";
  let note = "";
  let text = "";
  const meta: Record<string, string> = {};
  let fileBuffer: Buffer | null = null;
  let fileName = "";
  let mimeType = "application/octet-stream";
  if (isJson) {
    const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
    part = typeof body.part === "string" ? body.part : "";
    if (typeof body.status === "string" && body.status) status = body.status;
    note = typeof body.note === "string" ? body.note.slice(0, 500) : "";
    text = typeof body.text === "string" ? body.text.slice(0, 200_000) : "";
    for (const key of ["finalTitle", "hashtags", "description"] as const) {
      if (typeof body[key] === "string" && (body[key] as string).trim()) meta[key] = (body[key] as string).slice(0, 20_000);
    }
    if (!text && !Object.keys(meta).length) {
      sendJson(res, 400, { error: "JSON phải có text hoặc finalTitle/hashtags/description — giao file thì gửi body thô kèm ?part=&fileName=" });
      return;
    }
  } else {
    part = url.searchParams.get("part") ?? "";
    fileName = (url.searchParams.get("fileName") ?? "").trim();
    status = url.searchParams.get("status") || "done";
    note = (url.searchParams.get("note") ?? "").slice(0, 500);
    mimeType = contentTypeHeader.split(";")[0].trim() || "application/octet-stream";
    if (!fileName) {
      sendJson(res, 400, { error: "Thiếu ?fileName= cho file giao" });
      return;
    }
    try {
      fileBuffer = await readRawBody(req, BRIDGE_PART_FILE_MAX_BYTES);
    } catch {
      sendJson(res, 413, { error: `File quá lớn (tối đa ${BRIDGE_PART_FILE_MAX_BYTES / 1024 / 1024}MB/file) — chia nhỏ hoặc giao từng file` });
      return;
    }
    if (!fileBuffer.length) {
      sendJson(res, 400, { error: "Body file trống" });
      return;
    }
  }
  const STATUSES = ["todo", "doing", "waiting", "review", "done", "error"];
  if (!BRIDGE_PART_KEYS.includes(part) || !STATUSES.includes(status)) {
    sendJson(res, 400, { error: `part phải thuộc ${BRIDGE_PART_KEYS.join("|")}, status thuộc ${STATUSES.join("|")}` });
    return;
  }

  let parts: Record<string, unknown> = {};
  try { parts = project.parts_json ? JSON.parse(project.parts_json) as Record<string, unknown> : {}; } catch { parts = {}; }
  const notMine = callerBlocked(req, project, part);
  if (notMine) { sendJson(res, 403, { error: notMine }); return; }
  if (partIsCancelled(parts, part)) { sendJson(res, 409, { error: `Chủ đã hủy phần ${part} — dừng, không nộp thêm.` }); return; }
  if (part === "video" && clipModeOf(parts).enabled) { sendJson(res, 409, { error: "Dự án này chia clip nhỏ — nộp từng clip theo lệnh clip_frames / clip_videos / clip_revise, không nộp video tổng." }); return; }
  const recOf = () => (parts[part] && typeof parts[part] === "object" ? parts[part] : {}) as Record<string, unknown>;
  let prev = recOf();
  let files = Array.isArray(prev.files) ? [...(prev.files as Array<Record<string, unknown>>)] : [];
  let asset: ReturnType<typeof createAsset> | null = null;
  let acting: SceneActing | null = null, actingNote = "";

  if (fileBuffer) {
    const safeName = sanitizeFileName(fileName) || "file";
    const isStoryVisual = part === "illustrations" && project.mode !== "affiliate";
    const sceneNo = isStoryVisual ? sceneNumberOf(safeName) : null;
    if (sceneNo) {
      const total = listScenes(projectId).length;
      if (total && sceneNo > total) { sendJson(res, 422, { error: `Kịch bản chỉ có ${total} cảnh, không có cảnh ${sceneNo}.` }); return; }
      const visualKind = assetType(mimeType, safeName);
      if (cleanMotionMode(parts.motionMode) === "acting") {
        if (visualKind === "video") { sendJson(res, 422, { error: `Dự án này dùng tranh cử động: cảnh ${sceneNo} nộp tranh canh-${String(sceneNo).padStart(3, "0")}.png kèm acting, không nộp MP4.` }); return; }
        const read = readActing(url.searchParams.get("acting"));
        if (read.error) { sendJson(res, 422, { error: `Cảnh ${sceneNo}: ${read.error}` }); return; }
        acting = read.acting;
        const state = acting ? storyVisualsOf(projectId, parts) : null;
        if (state && clipSlotProblem(files, sceneNo, state.scenes, state.motionTarget)) { acting = null; actingNote = `Đã nhận tranh. Phần này đã đủ cảnh cử động (cần ${state.motionTarget}, chia đều đầu, giữa, cuối và có cảnh 1), nên cảnh ${sceneNo} để tranh tĩnh.`; }
      }
      const tmp = resolve(STORAGE_DIR, projectId, `kiem-tra-${randomBytes(6).toString("hex")}${extname(safeName)}`);
      await mkdir(resolve(STORAGE_DIR, projectId), { recursive: true });
      await writeFile(tmp, fileBuffer);
      const media = await probeMedia(tmp);
      await rm(tmp, { force: true });
      const problems = visualKind === "image" || visualKind === "video"
        ? checkSceneVisual(visualKind, project.aspect_ratio || "16:9", media)
        : ["Phải là ảnh PNG/JPG hoặc video MP4."];
      if (visualKind === "video" && !problems.length) {
        const state = storyVisualsOf(projectId, parts);
        const refused = state && clipSlotProblem(files, sceneNo, state.scenes, state.motionTarget);
        if (refused) { sendJson(res, 422, { error: refused }); return; }
      }
      if (problems.length) { sendJson(res, 422, { error: `Cảnh ${sceneNo} chưa đạt: ${problems.join(" ")} Sửa rồi nộp lại.`, problems }); return; }
    }
    const stored = await storePartFile(project, part, safeName, mimeType, fileBuffer, sceneNo, acting);
    ({ asset, parts, files } = stored);
    prev = recOf();
    if (part === "thumbnail" && asset.type === "image") {
      updateProject(projectId, { thumbnail_path: stored.storedPath });
    }
  }

  // Story: còn thiếu cảnh hoặc thiếu clip chuyển động thì vẫn là Đang làm.
  if (part === "illustrations" && url.searchParams.get("clipLimit") === "1") prev = { ...prev, clipLimit: true };
  const visuals = part === "illustrations" ? storyVisualsOf(projectId, { ...parts, illustrations: { ...prev, files } }) : null;
  if (visuals && !visuals.complete && (status === "done" || status === "review")) status = "doing";
  const gatedStatus = gatePartDone(parts, part, status);
  parts[part] = {
    ...prev,
    status: gatedStatus,
    note: note || (visuals ? `${visuals.note}${gatedStatus === "review" ? " — chờ bạn duyệt" : ""}` : "") || (gatedStatus === "review" ? "Đã nộp — chờ bạn duyệt" : (typeof prev.note === "string" ? prev.note : "")),
    provider: callerOf(req),
    ...(files.length ? { files } : {}),
    ...(text ? { text } : {}),
    redoAt: null,
    updatedAt: new Date().toISOString(),
  };
  for (const [key, value] of Object.entries(meta)) parts[key] = value;
  const updated = updateProjectParts(projectId, JSON.stringify(parts));
  if (part === "illustrations") linkStoryVisuals(projectId, parts);
  emitDesktopDataChanged();
  // Story nộp cả trăm cảnh: chỉ báo chuông khi đủ.
  if (!(visuals && !visuals.complete)) try {
    createNotification({
      ownerEmail: project.owner_email,
      ...partNotice(agentName(callerOf(req)), part, gatedStatus),
      body: noticeBody(project.title || project.topic || "Dự án", note || (asset ? asset.file_name : text ? text.slice(0, 200) : null)),
      linkPage: "project",
      linkId: projectId,
      dedupeKey: `claude-part-file:${projectId}:${part}:${gatedStatus}:${orderIdOfPart(prev) || asset?.id || note}`,
    });
  } catch (error) {
    console.error("Notification create failed (claude part file):", error instanceof Error ? error.message : String(error));
  }
  sendJson(res, 201, { ok: true, project: updated, part, status, asset, filesCount: files.length, ...(actingNote ? { actingNote } : {}), ...(visuals ? { visuals: { scenes: visuals.scenes, have: visuals.have, motion: visuals.motion, motionTarget: visuals.motionTarget, missing: visuals.missing.slice(0, 50), remaining: visuals.gap || null } } : {}) });
}


/** Muse sends a real file into Chat AI (2026-12-08): text-only replies
 *  left produced files stranded on Muse's side. Raw body, query
 *  ?threadId=&ownerEmail=&fileName=&note=. Stored under the owner's R2
 *  prefix (chat/<threadId>/...) or local storage/chat/<owner>/, then an
 *  assistant message carries the authenticated /api/files link. */
async function handleBridgeChatFile(req: IncomingMessage, res: ServerResponse, url: URL) {
  if (!(await requireBridgeToken(req, res))) return;
  if (!isSupabaseConfigured()) { chatUpstreamError(res); return; }
  const want = { threadId: url.searchParams.get("threadId") ?? "", projectId: url.searchParams.get("projectId") ?? "", general: url.searchParams.get("general") === "1" };
  const caller = callerOf(req);
  const ownerEmail = (caller === "Muse" ? getProject(want.projectId)?.owner_email ?? url.searchParams.get("ownerEmail") : getAgent(caller.slice(6))?.owner_email) ?? "";
  const fileName = sanitizeFileName(url.searchParams.get("fileName") ?? "") || "file";
  const note = (url.searchParams.get("note") ?? "").slice(0, 500);
  if ((!want.threadId && !want.projectId && !want.general) || !ownerEmail.includes("@")) { sendJson(res, 400, { error: "Cần projectId, hoặc threadId kèm ownerEmail" }); return; }
  const target = await agentThread(req, res, want).catch(() => { chatUpstreamError(res); return null; });
  if (!target) return;
  const threadId = target.id;
  let buffer: Buffer;
  try { buffer = await readRawBody(req, BRIDGE_PART_FILE_MAX_BYTES); }
  catch { sendJson(res, 413, { error: "File quá lớn (tối đa 64MB)" }); return; }
  if (!buffer.length) { sendJson(res, 400, { error: "Body file trống" }); return; }
  const mimeType = String(req.headers["content-type"] ?? "application/octet-stream").split(";")[0].trim() || "application/octet-stream";
  const ownerSeg = sanitizeFileName(ownerEmail.replace("@", "_at_"));
  let storedPath: string;
  if (isR2Configured()) {
    storedPath = await uploadBufferToR2(buffer, [ownerSeg, "chat", sanitizeFileName(threadId), `${timestampForPath()}-${fileName}`].join("/"), mimeType);
  } else {
    const dir = resolve(STORAGE_DIR, "chat", ownerSeg, sanitizeFileName(threadId));
    await mkdir(dir, { recursive: true });
    storedPath = join(dir, `${Date.now()}-${fileName}`);
    await writeFile(storedPath, buffer);
  }
  const link = `/api/files?path=${encodeURIComponent(storedPath)}`;
  const content = `${note ? note + "\n" : ""}📎 ${fileName}: ${link}`;
  const rows = await supabaseFetch("chat_messages", { method: "POST", body: { thread_id: threadId, role: "assistant", content }, prefer: "return=representation" });
  await supabaseFetch(`chat_threads?id=eq.${encodeURIComponent(threadId)}`, { method: "PATCH", body: { updated_at: new Date().toISOString() } });
  emitDesktopDataChanged();
  sendJson(res, 201, { ok: true, filePath: storedPath, link, message: Array.isArray(rows) ? rows[0] : rows });
}

/** DELETE /api/projects/:id/part-files/:part/:assetId (signed-in owner).
 *  Removes one delivered file (old draft) from parts_json[part].files,
 *  deletes its asset row (tombstone sync) and R2 object. Other files stay. */
async function handleDeletePartFile(req: IncomingMessage, res: ServerResponse, projectId: string, partKey: string, assetId: string) {
  const user = requireUser(req, res);
  if (!user) return;
  await mergeBridgeTablesFromPostgres().catch((error) => console.error("Bridge merge failed:", error instanceof Error ? error.message : String(error)));
  const project = getUserProject(user.email, projectId);
  if (!project) { sendJson(res, 404, { error: "Project not found" }); return; }
  if (!BRIDGE_PART_KEYS.includes(partKey)) { sendJson(res, 400, { error: "Phần việc không hợp lệ" }); return; }
  let parts: Record<string, unknown> = {};
  try { parts = project.parts_json ? JSON.parse(project.parts_json) as Record<string, unknown> : {}; } catch { parts = {}; }
  const part = (parts[partKey] && typeof parts[partKey] === "object" ? parts[partKey] : {}) as Record<string, unknown>;
  const files = Array.isArray(part.files) ? (part.files as Array<Record<string, unknown>>) : [];
  const target = files.find((f) => f.assetId === assetId);
  const asset = getAsset(assetId);
  if (!target && !(asset && asset.project_id === projectId)) { sendJson(res, 404, { error: "File không thuộc phần này của dự án" }); return; }
  if (asset && asset.project_id !== projectId) { sendJson(res, 403, { error: "File không thuộc dự án này" }); return; }
  part.files = files.filter((f) => f.assetId !== assetId);
  parts[partKey] = part;
  updateProjectParts(projectId, JSON.stringify(parts));
  const deleted = asset ? deleteAsset(asset.id) : undefined;
  const filePath = deleted?.file_path || (typeof target?.filePath === "string" ? target.filePath : "");
  if (filePath.startsWith("r2://")) {
    try { await deleteR2Object(filePath); }
    catch (error) { console.warn(`Failed to delete R2 object for part file ${assetId}:`, error); }
  }
  emitDesktopDataChanged();
  sendJson(res, 200, { ok: true, remaining: (part.files as unknown[]).length });
}

/** Exe pulls Muse's delivered part files from R2 down to this PC:
 *  POST /api/projects/:id/part-files/pull-local (signed-in owner, desktop
 *  only). Files land in storage/projects/<id>/claude-parts/<part>/ and the
 *  asset row records local_path + local_saved, so /api/files serves the
 *  local copy and the owner has real files on disk. Already-pulled files
 *  are skipped. On web this returns 409 — there is no owner disk there;
 *  use the per-file download links instead. */
async function handlePullPartFilesLocal(req: IncomingMessage, res: ServerResponse, projectId: string) {
  const user = requireUser(req, res);
  if (!user) return;
  if (IS_PRODUCTION) {
    sendJson(res, 409, { error: "Kéo file về máy chỉ chạy trên exe — trên web hãy bấm Tải từng file." });
    return;
  }
  await mergeBridgeTablesFromPostgres().catch((error) => console.error("Bridge merge failed:", error instanceof Error ? error.message : String(error)));
  const project = getUserProject(user.email, projectId);
  if (!project) {
    sendJson(res, 404, { error: "Project not found" });
    return;
  }
  let parts: Record<string, unknown> = {};
  try { parts = project.parts_json ? JSON.parse(project.parts_json) as Record<string, unknown> : {}; } catch { parts = {}; }
  const pulled: string[] = [];
  const skipped: string[] = [];
  const failed: Array<{ fileName: string; error: string }> = [];
  for (const partKey of BRIDGE_PART_KEYS) {
    const part = (parts[partKey] && typeof parts[partKey] === "object" ? parts[partKey] : {}) as Record<string, unknown>;
    const files = Array.isArray(part.files) ? (part.files as Array<Record<string, unknown>>) : [];
    for (const file of files) {
      const fileName = typeof file.fileName === "string" ? file.fileName : "file";
      const filePath = typeof file.filePath === "string" ? file.filePath : "";
      const assetId = typeof file.assetId === "string" ? file.assetId : "";
      if (!filePath.startsWith("r2://")) { skipped.push(fileName); continue; }
      const target = resolve(STORAGE_DIR, projectId, "claude-parts", partKey, sanitizeFileName(fileName) || "file");
      const exists = await stat(target).then((i) => i.isFile()).catch(() => false);
      try {
        if (!exists) await downloadR2ToFile(filePath, target);
        if (assetId) setAssetLocalPath(assetId, target);
        pulled.push(target);
      } catch (error) {
        failed.push({ fileName, error: error instanceof Error ? error.message : String(error) });
      }
    }
  }
  sendJson(res, failed.length ? 207 : 200, { ok: !failed.length, pulled, skipped, failed });
}

/** Muse fetches project files it needs for production (owner,
 *  2026-12-09: the exe voice MP3 already sits on R2, but /api/files is
 *  session-guarded so the bridge got 401 and assembly stalled silent).
 *  GET /api/bridge/projects/:id/assets — asset metadata + latest job
 *  paths. GET /api/bridge/projects/:id/assets/:assetId/download —
 *  { url } short-lived signed R2 URL (asset must belong to the project;
 *  "latest-audio"/"latest-video" resolve to the newest asset of that
 *  type). Local-only files return 409 with the path, never bytes. */
async function handleBridgeProjectAssets(req: IncomingMessage, res: ServerResponse, projectId: string) {
  if (!(await requireBridgeToken(req, res))) return;
  await mergeBridgeTablesFromPostgres().catch((error) => console.error("Bridge merge failed:", error instanceof Error ? error.message : String(error)));
  const project = getProject(projectId);
  if (!project) { sendJson(res, 404, { error: "Project not found" }); return; }
  const notMine = callerBlocked(req, project);
  if (notMine) { sendJson(res, 403, { error: notMine }); return; }
  const assets = listAssets(projectId).map((a) => ({
    id: a.id, type: a.type, fileName: a.file_name, mimeType: a.mime_type,
    filePath: a.file_path, fileSize: a.file_size, duration: a.duration,
    createdAt: a.created_at, onR2: a.file_path.startsWith("r2://"),
  }));
  const job = getLatestJobForProject(projectId);
  sendJson(res, 200, {
    ok: true,
    project: { id: project.id, title: project.title, ownerEmail: project.owner_email },
    assets,
    latestJob: job ? { id: job.id, status: job.status, audioPath: job.audio_path, videoPath: job.video_path, finishedAt: job.finished_at } : null,
  });
}

async function handleBridgeAssetDownload(req: IncomingMessage, res: ServerResponse, projectId: string, assetRef: string) {
  if (!(await requireBridgeToken(req, res))) return;
  await mergeBridgeTablesFromPostgres().catch((error) => console.error("Bridge merge failed:", error instanceof Error ? error.message : String(error)));
  const project = getProject(projectId);
  if (!project) { sendJson(res, 404, { error: "Project not found" }); return; }
  const notMine = callerBlocked(req, project);
  if (notMine) { sendJson(res, 403, { error: notMine }); return; }
  const assets = listAssets(projectId);
  const asset = assetRef === "latest-audio" || assetRef === "latest-video"
    ? assets.filter((a) => a.type === assetRef.slice(7)).sort((x, y) => y.created_at.localeCompare(x.created_at))[0]
    : assets.find((a) => a.id === assetRef);
  if (!asset) { sendJson(res, 404, { error: "Asset not found in this project" }); return; }
  if (!asset.file_path.startsWith("r2://")) {
    sendJson(res, 409, { error: "File chỉ có trên máy exe, chưa lên R2", filePath: asset.file_path });
    return;
  }
  const url = await signedR2Url(asset.file_path, 900, asset.file_name);
  sendJson(res, 200, {
    ok: true,
    asset: { id: asset.id, type: asset.type, fileName: asset.file_name, mimeType: asset.mime_type, fileSize: asset.file_size, duration: asset.duration },
    url,
    expiresInSec: 900,
  });
}

async function handleBridgeProjectScript(req: IncomingMessage, res: ServerResponse, projectId: string) {
  if (!(await requireBridgeToken(req, res))) return;
  // The project may have been created in the desktop exe and only exist
  // in the Postgres mirror so far — merge before the lookup.
  await mergeBridgeTablesFromPostgres().catch((error) => console.error("Bridge merge failed:", error instanceof Error ? error.message : String(error)));
  const project = getProject(projectId);
  if (!project) {
    sendJson(res, 404, { error: "Project not found" });
    return;
  }
  {
    let pj: Record<string, unknown> = {};
    try { pj = project.parts_json ? JSON.parse(project.parts_json) as Record<string, unknown> : {}; } catch { pj = {}; }
    const notMine = callerBlocked(req, project, "script");
    if (notMine) { sendJson(res, 403, { error: notMine }); return; }
    if (partIsCancelled(pj, "script")) { sendJson(res, 409, { error: "Chủ đã hủy phần script — dừng, không nộp thêm." }); return; }
  }
  const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
  const scriptObj = (body.script && typeof body.script === "object" ? body.script : {}) as Record<string, unknown>;
  const rawScenes = Array.isArray(body.scenes) ? body.scenes : Array.isArray(scriptObj.scenes) ? scriptObj.scenes : [];
  const metadata = (scriptObj.metadata && typeof scriptObj.metadata === "object" ? scriptObj.metadata : {}) as Record<string, unknown>;
  const title = typeof body.title === "string" && body.title.trim() ? body.title.trim()
    : typeof metadata.title === "string" && metadata.title.trim() ? metadata.title.trim() : null;

  const TEMPLATE_BY_TYPE: Record<string, string> = {
    hook: "frame-liquid-bg-hero",
    body: "frame-build-minimal",
    outro: "frame-logo-outro",
  };
  const usable = rawScenes.filter((s) => s && typeof s === "object" && typeof (s as Record<string, unknown>).voiceText === "string" && String((s as Record<string, unknown>).voiceText).trim());
  if (!usable.length) {
    sendJson(res, 400, { error: "Cần ít nhất 1 scene có voiceText" });
    return;
  }
  const scenes = usable.map((raw, index) => {
    const s = raw as Record<string, unknown>;
    const fallbackType = index === 0 ? "hook" : index === usable.length - 1 && usable.length > 1 ? "outro" : "body";
    const type = typeof s.type === "string" && TEMPLATE_BY_TYPE[s.type] ? s.type : fallbackType;
    return {
      id: typeof s.id === "string" && s.id.trim() ? s.id.trim() : type === "body" ? `body-${index}` : type,
      type,
      voiceText: String(s.voiceText).trim(),
      templateId: typeof s.templateId === "string" && s.templateId.trim() ? s.templateId.trim() : TEMPLATE_BY_TYPE[type],
      visualQuery: typeof s.visualQuery === "string" && s.visualQuery.trim() ? s.visualQuery.trim() : undefined,
      speaker: s.speaker === "B" ? "B" : "A",
    };
  });

  replaceProjectScenes(projectId, scenes);
  if (project.product_id) {
    const product = getProduct(project.owner_email, project.product_id);
    if (product?.image_url || product?.media_urls) {
      await attachProductMediaToScenes(project.owner_email, projectId, product);
    }
  }
  updateProject(projectId, {
    ...(title ? { title } : {}),
    status: "draft",
    error_message: null,
  });

  let parts: Record<string, unknown> = {};
  try { parts = project.parts_json ? JSON.parse(project.parts_json) as Record<string, unknown> : {}; } catch { parts = {}; }
  parts.script = { ...((parts.script as object) ?? {}), status: gatePartDone(parts, "script", "done"), provider: callerOf(req), text: scenes.map((sc, i) => `Cảnh ${i + 1} (${sc.type}): ${sc.voiceText}`).join("\n\n"), updatedAt: new Date().toISOString() };
  updateProjectParts(projectId, JSON.stringify(parts));

  const requestId = typeof body.requestId === "string" ? body.requestId : "";
  let request = requestId ? getClaudeRequest(requestId) : undefined;
  if (!request) {
    request = listClaudeRequests(project.owner_email, "aff_script").find((r) => {
      if (r.status !== "pending") return false;
      try { return (JSON.parse(r.payload_json) as Record<string, unknown>).projectId === projectId; } catch { return false; }
    });
  }
  if (request && request.kind === "aff_script") {
    updateClaudeRequest(request.id, { status: "done", result_note: `Đã nhận kịch bản Muse: ${scenes.length} cảnh` });
  }
  emitDesktopDataChanged();
  try {
    const review = (parts.script as { status?: string }).status === "review";
    createNotification({
      ownerEmail: project.owner_email,
      kind: "claude_part_script",
      title: partNotice(agentName(callerOf(req)), "script", review ? "review" : "done").title,
      body: noticeBody(title || project.title || project.topic || "Dự án", `${scenes.length} cảnh`),
      linkPage: "project",
      linkId: projectId,
      dedupeKey: `claude-part-script:${projectId}:${new Date().toISOString()}`,
    });
  } catch (error) {
    console.error("Notification create failed (script):", error instanceof Error ? error.message : String(error));
  }
  sendJson(res, 200, { ok: true, project: getProject(projectId), scenes: listScenes(projectId), requestId: request?.id ?? null });
}

async function handleSyncProducts(req: IncomingMessage, res: ServerResponse) {
  const user = requireUser(req, res);
  if (!user) return;
  if (!isProductSheetConfigured()) {
    sendJson(res, 400, { error: "Chưa cấu hình PRODUCT_SHEET_SYNC_URL / PRODUCT_SHEET_SECRET trong .env.local" });
    return;
  }
  let result: { pulled: number; pushed: number; pruned: number; pushError: string | null; sheetItemIds: string[]; sheetRowsLite: Array<{ item_id: string; product_name: string }> };
  try {
    result = await syncProductsWithSheet(user.email);
  } catch (error) {
    sendJson(res, 502, { error: error instanceof Error ? error.message : "Đồng bộ Google Sheet thất bại (lấy dữ liệu)" });
    return;
  }
  // Tự vá: sản phẩm đã ở kho chính (approval_state='main') trong app mà
  // (a) item_id chưa có trên Sheet — vd sản phẩm được duyệt trước khi việc
  // duyệt biết ghi sang Sheet — hoặc (b) dòng Sheet đã có nhưng trống
  // product_name (dòng bị append bởi đợt đẩy giới-hạn-trường trước đây,
  // chỉ có giá/ảnh/ngách mà không có tên/shop/link/danh mục). Cả hai diện
  // đều được đẩy lại đầy đủ (Apps Script tự thêm dòng mới cho diện a, ghi
  // đủ trường cho dòng sẵn có ở diện b). Lỗi ở bước này không được làm hỏng
  // kết quả đồng bộ chính.
  let sheetBackfilled = 0;
  try {
    const onSheet = new Set(result.sheetItemIds);
    const sheetNameByItemId = new Map(result.sheetRowsLite.map((r) => [r.item_id, r.product_name]));
    const missing = listProducts(user.email).filter((p) => {
      if (p.approval_state !== "main") return false;
      if (!onSheet.has(p.item_id)) return true;
      return !(sheetNameByItemId.get(p.item_id) ?? "").trim();
    });
    if (missing.length) {
      sheetBackfilled = await pushProductUpdatesToSheet(missing.map((p) => fullSheetUpdateForProduct(p)));
    }
  } catch (error) {
    console.warn("Sync backfill to Sheet failed:", error instanceof Error ? error.message : error);
    sheetBackfilled = 0;
  }
  const { sheetItemIds: _sheetItemIds, sheetRowsLite: _sheetRowsLite, ...syncResult } = result;
  invalidateStatsCache(user.email);
  sendJson(res, 200, { ok: true, ...syncResult, sheetBackfilled, products: listProducts(user.email) });
  void triggerVercelShopRebuild();
}

// The "Tự động lấy ảnh" button's handler. Two passes:
//  1. Local products that already have a link but no cover image — fetch
//     and set image_url directly (same gallery source as the per-product
//     "Lấy toàn bộ ảnh/video" button, just automated across everything).
//  2. Sheet rows with a link but no item_id yet (freshly pasted rows) —
//     Sheet-only until now, invisible to every item_id-keyed path. Assigns
//     a stable item_id straight from the Shopee URL (the same id
//     deriveShopeeItemId always would, so re-running this is idempotent)
//     and fetches its image in the same pass.
// Finishes with a normal sync so pass 2's newly-ID'd rows become real local
// products and pass 1's fetched images get pushed out to the Sheet.
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Fires the Vercel Deploy Hook for the standalone hukiai258.com static
// mirror (see vercel-shop/) whenever product data the public page shows
// might have changed — Vercel then reruns vercel-shop/build.mjs, which
// pulls a fresh product snapshot from this same backend and redeploys.
// Best-effort and fire-and-forget on purpose: a slow/unreachable Vercel
// hook must never delay the admin action that triggered it, and the static
// site simply keeps serving its last-known-good snapshot until the next
// successful trigger.
// Kept in sync by hand with CATEGORY_ICONS / CATEGORY_GROUPS in
// public/shop.html — that's the list the public page actually groups
// products by, so a category this classifier returns that isn't in that
// list would just silently never show up in any section there.
const PRODUCT_CATEGORIES = [
  "Thời Trang Nữ", "Thời Trang Nam", "Giày Dép Nữ", "Giày Dép Nam", "Túi Ví Nữ", "Túi Ví Nam",
  "Balo & Vali", "Phụ Kiện Thời Trang", "Trang Sức", "Đồng Hồ", "Sức Khỏe & Sắc Đẹp", "Mẹ & Bé",
  "Điện Thoại & Phụ Kiện", "Máy Tính & Laptop", "Máy Ảnh & Máy Quay Phim", "Thiết Bị Điện Tử",
  "Thiết Bị Số & Phụ Kiện Số", "Nhà Cửa & Đời Sống", "Đồ Gia Dụng", "Điện Gia Dụng",
  "Ô Tô & Xe Máy & Xe Đạp", "Thể Thao & Du Lịch", "Bách Hóa Online", "Sách", "Văn Phòng Phẩm", "Vật Nuôi",
];

/** Best-effort — a classification failure (no API key, bad response, model
 *  picking something outside the fixed list) must never block the rest of
 *  auto-fetch; the product just keeps whatever category it already had
 *  (usually none) until the next run. */
async function classifyProductCategory(productName: string): Promise<string | null> {
  if (!process.env.GEMINI_API_KEY || !productName.trim()) return null;
  try {
    const prompt = `Chọn ĐÚNG 1 danh mục phù hợp nhất cho sản phẩm Shopee này, chỉ được chọn nguyên văn 1 mục trong danh sách sau, không tự bịa thêm:\n${JSON.stringify(PRODUCT_CATEGORIES)}\n\nTên sản phẩm: "${productName.trim().slice(0, 200)}"\n\nTrả lời đúng định dạng JSON: {"category": "..."}`;
    const raw = await callGemini(prompt, DEFAULT_MODEL, 100);
    const parsed = JSON.parse(raw) as { category?: string };
    const category = parsed.category?.trim();
    return category && PRODUCT_CATEGORIES.includes(category) ? category : null;
  } catch (error) {
    console.warn(`Product category classification failed: ${error instanceof Error ? error.message : error}`);
    return null;
  }
}

async function triggerVercelShopRebuild(): Promise<void> {
  const hookUrl = process.env.VERCEL_SHOP_DEPLOY_HOOK_URL?.trim();
  if (!hookUrl) return;
  try {
    await fetch(hookUrl, { method: "POST", signal: AbortSignal.timeout(10000) });
  } catch {
    // best-effort
  }
}

async function handleAutoFetchImages(req: IncomingMessage, res: ServerResponse) {
  const user = requireUser(req, res);
  if (!user) return;
  if (!isProductSheetConfigured()) {
    sendJson(res, 400, { error: "Chưa cấu hình Google Sheet" });
    return;
  }

  const localMissing = listProducts(user.email).filter(
    (p) => p.original_url && (!p.image_url || !p.price_reference || !p.product_name || !p.shop_name || !p.category),
  );
  let localImagesUpdated = 0;
  for (const p of localMissing) {
    const gallery = await fetchShopeeGallery(p.original_url!);
    const updates: { image_url?: string; price_reference?: string; product_name?: string; shop_name?: string; category?: string } = {};
    if (!p.image_url && gallery.imageUrls[0]) updates.image_url = gallery.imageUrls[0];
    if (!p.price_reference && gallery.price) updates.price_reference = String(gallery.price);
    if (!p.product_name && gallery.name) updates.product_name = gallery.name;
    if (!p.shop_name && gallery.shopName) updates.shop_name = gallery.shopName;
    const nameForCategory = p.product_name || gallery.name;
    if (!p.category && nameForCategory) {
      const category = await classifyProductCategory(nameForCategory);
      if (category) updates.category = category;
    }
    if (Object.keys(updates).length) {
      updateProduct(p.id, updates);
      localImagesUpdated++;
    }
    await sleep(1200);
  }

  // Writes are flushed every FLUSH_SIZE rows rather than accumulated for one
  // write at the very end — a large batch (dozens of rows, each needing a
  // paced Shopee call) can run long enough for Render's own request timeout
  // to kill the connection before the loop ever finishes, which with a
  // single end-of-loop write would silently discard every row's work done
  // up to that point. Flushing incrementally means whatever got fetched
  // before a kill is still saved.
  const FLUSH_SIZE = 8;
  let newRowsFilled = 0;
  let newRowsSkipped = 0;
  try {
    const missingIdRows = await fetchRowsMissingItemId();
    let pending: SheetRowFill[] = [];
    for (const row of missingIdRows) {
      const itemId = row.original_url ? deriveShopeeItemId(row.original_url) : null;
      if (!itemId) {
        newRowsSkipped++;
        continue;
      }
      const gallery = await fetchShopeeGallery(row.original_url);
      pending.push({
        row: row.row,
        item_id: itemId,
        image_url: gallery.imageUrls[0] || undefined,
        // Only fill product_name/price if the Sheet's own cell is still
        // blank — a row that already has a name typed in (just missing an
        // id) must not have it silently replaced by Shopee's listing title.
        product_name: row.product_name ? undefined : gallery.name,
        price_reference: gallery.price ? String(gallery.price) : undefined,
        shop_name: row.shop_name ? undefined : gallery.shopName,
      });
      if (pending.length >= FLUSH_SIZE) {
        newRowsFilled += await fillSheetRowFields(pending);
        pending = [];
      }
      await sleep(1200);
    }
    if (pending.length) newRowsFilled += await fillSheetRowFields(pending);
  } catch {
    // best-effort — pass 1's local backfill above still counts as progress
    // even if the Sheet is unreachable for pass 2 right now.
  }

  // Rows that already have an item_id (assigned in some earlier run) but
  // whose gallery fetch came back empty at the time — e.g. a transient
  // Shopee anti-bot block — never resurface via fetchRowsMissingItemId
  // (it only looks at blank-item_id rows), so without this pass they'd be
  // stuck without name/image/price forever. Retried by row number every
  // run; harmless once actually filled since the per-field check below
  // only sends fields that came back non-empty.
  let staleRowsRetried = 0;
  let staleRowsFilled = 0;
  try {
    const allRows = await fetchProductsFromSheet();
    const staleRows = allRows.filter(
      (r) => r.item_id && r.original_url && (!r.product_name || !r.image_url || !r.price_reference || !r.shop_name || !r.category) && r._row,
    );
    let pending: SheetRowFill[] = [];
    for (const row of staleRows) {
      staleRowsRetried++;
      const gallery = await fetchShopeeGallery(row.original_url!);
      const fill: SheetRowFill = { row: row._row! };
      if (!row.image_url && gallery.imageUrls[0]) fill.image_url = gallery.imageUrls[0];
      if (!row.product_name && gallery.name) fill.product_name = gallery.name;
      if (!row.price_reference && gallery.price) fill.price_reference = String(gallery.price);
      if (!row.shop_name && gallery.shopName) fill.shop_name = gallery.shopName;
      const nameForCategory = row.product_name || gallery.name;
      if (!row.category && nameForCategory) {
        const category = await classifyProductCategory(nameForCategory);
        if (category) fill.category = category;
      }
      if (fill.image_url || fill.product_name || fill.price_reference || fill.shop_name || fill.category) pending.push(fill);
      if (pending.length >= FLUSH_SIZE) {
        staleRowsFilled += await fillSheetRowFields(pending);
        pending = [];
      }
      await sleep(1500);
    }
    if (pending.length) staleRowsFilled += await fillSheetRowFields(pending);
  } catch {
    // best-effort
  }

  let syncResult: { pulled: number; pushed: number; pruned: number; pushError: string | null } = { pulled: 0, pushed: 0, pruned: 0, pushError: null };
  try {
    syncResult = await syncProductsWithSheet(user.email);
  } catch (error) {
    syncResult.pushError = error instanceof Error ? error.message : "Đồng bộ sau khi lấy ảnh thất bại";
  }

  sendJson(res, 200, {
    ok: true,
    localImagesUpdated,
    newRowsFilled,
    newRowsSkipped,
    staleRowsRetried,
    staleRowsFilled,
    ...syncResult,
    products: listProducts(user.email),
  });
  void triggerVercelShopRebuild();
}

async function handlePublicProducts(_req: IncomingMessage, res: ServerResponse) {
  const products = (await listPublicProductsLive() ?? listPublicProducts()).map((p) => ({
    id: p.id,
    item_id: p.item_id,
    product_name: p.product_name,
    key_points: p.key_points,
    price_reference: p.price_reference,
    affiliate_url: p.affiliate_url,
    image_url: p.image_url,
    category: p.category,
    created_at: p.created_at,
    landing_clicks: p.landing_clicks,
    pinned: p.pinned,
    pinned_at: p.pinned_at,
  }));
  sendJson(res, 200, { ok: true, products, shopView: await getShopView(), bioProfile: await getBioProfile() });
}

// Owner-editable header of the "bio" layout (avatar, name, handle, bio,
// tags, colors, social links). Stored as one JSON blob in site_settings and
// re-validated on every read so a bad stored value can never break the page.
type BioProfile = {
  name: string;
  handle: string;
  bio: string;
  tags: string[];
  avatar: string;
  avatarPosition: "left" | "center";
  bgColor: string;
  accentColor: string;
  socials: { platform: string; label: string; url: string }[];
  showPrice: boolean;
  showName: boolean;
};

const DEFAULT_BIO_PROFILE: BioProfile = {
  name: "hukiai258",
  handle: "hukiai258",
  bio: "Đồ mình dùng & review ở đây nha ✨ Bấm vào sản phẩm là sang Shopee luôn!",
  tags: [],
  avatar: "",
  avatarPosition: "left",
  bgColor: "",
  accentColor: "",
  socials: [],
  showPrice: true,
  showName: true,
};

const MAX_AVATAR_CHARS = 400_000;

// Platform picked in the editor decides the logo on the page (more reliable
// than guessing from the link's domain — e.g. Shopee storefront links live on
// collshp.com). "" = older saved link, page falls back to the domain guess.
const SOCIAL_PLATFORMS = ["tiktok", "instagram", "facebook", "youtube", "zalo", "shopee", "x", "threads", "other"];

function cleanText(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}
function cleanColor(value: unknown): string {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value.trim()) ? value.trim() : "";
}
function cleanHttpUrl(value: unknown): string {
  const text = cleanText(value, 1000);
  try {
    const url = new URL(text);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : "";
  } catch {
    return "";
  }
}
function cleanAvatar(value: unknown): string {
  if (typeof value !== "string") return "";
  const text = value.trim();
  if (/^data:image\/(png|jpeg|webp|gif);base64,[a-z0-9+/=]+$/i.test(text) && text.length <= MAX_AVATAR_CHARS) return text;
  return cleanHttpUrl(text);
}

function sanitizeBioProfile(input: unknown): BioProfile {
  const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const tags = Array.isArray(raw.tags) ? raw.tags.map((t) => cleanText(t, 40)).filter(Boolean).slice(0, 12) : [];
  const socials = Array.isArray(raw.socials)
    ? raw.socials
        .map((s) => {
          const item = (s && typeof s === "object" ? s : {}) as Record<string, unknown>;
          const platform = SOCIAL_PLATFORMS.includes(item.platform as string) ? (item.platform as string) : "";
          return { platform, label: cleanText(item.label, 40), url: cleanHttpUrl(item.url) };
        })
        .filter((s) => s.label && s.url)
        .slice(0, 12)
    : [];
  return {
    name: cleanText(raw.name, 60) || DEFAULT_BIO_PROFILE.name,
    handle: cleanText(raw.handle, 40).replace(/^@+/, ""),
    bio: cleanText(raw.bio, 300),
    tags,
    avatar: cleanAvatar(raw.avatar),
    avatarPosition: raw.avatarPosition === "center" ? "center" : "left",
    bgColor: cleanColor(raw.bgColor),
    accentColor: cleanColor(raw.accentColor),
    socials,
    // Missing = shown, so older saved profiles keep showing both.
    showPrice: raw.showPrice !== false,
    showName: raw.showName !== false,
  };
}

/** Merge a partial bioProfile save over the stored profile field by
 *  field (2026-12-09 audit): a stale editor saving one part must not
 *  wipe fields it never touched — same whole-blob disease that lost
 *  the TikTok schedule in user_settings. */
async function mergeBioProfileSave(input: unknown): Promise<BioProfile> {
  const current = await getBioProfile();
  const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const merged: Record<string, unknown> = { ...current };
  for (const key of Object.keys(DEFAULT_BIO_PROFILE)) {
    if (key in raw && raw[key] !== undefined) merged[key] = raw[key];
  }
  return sanitizeBioProfile(merged);
}

async function getBioProfile(): Promise<BioProfile> {
  const stored = await getSiteSetting("bio_profile");
  if (!stored) return DEFAULT_BIO_PROFILE;
  try {
    return sanitizeBioProfile(JSON.parse(stored));
  } catch {
    return DEFAULT_BIO_PROFILE;
  }
}

// Which layout hukiai258.com shows — toggled by the owner from the Kho sản
// phẩm page. "catalog" = the full category/filter storefront, "bio" = the
// compact link-in-bio grid. Same single domain either way.
const SHOP_VIEWS = ["catalog", "bio"] as const;
type ShopView = (typeof SHOP_VIEWS)[number];

async function getShopView(): Promise<ShopView> {
  const value = await getSiteSetting("shop_view");
  return SHOP_VIEWS.includes(value as ShopView) ? (value as ShopView) : "catalog";
}

// Live shop settings for the public showcase page. The page shows its
// pre-baked products.json first, then asks this endpoint and re-applies
// layout/colours/toggles/links if they changed — so saving shop settings no
// longer needs a Vercel rebuild (one deployment per save, 100/day cap).
// Held in memory: Neon is read once per server boot, and every successful
// save refreshes the cache, so visitors never cost a Neon query.
let publicShopSettingsCache: { shopView: ShopView; bioProfile: BioProfile } | null = null;
async function loadPublicShopSettings() {
  if (!publicShopSettingsCache) publicShopSettingsCache = { shopView: await getShopView(), bioProfile: await getBioProfile() };
  return publicShopSettingsCache;
}
async function handlePublicShopSettings(_req: IncomingMessage, res: ServerResponse) {
  const settings = await loadPublicShopSettings();
  res.setHeader("Cache-Control", "no-store");
  sendJson(res, 200, { ok: true, ...settings });
}

async function handleGetShopSettings(req: IncomingMessage, res: ServerResponse) {
  const user = requireUser(req, res);
  if (!user) return;
  // Exe reads through production (device token): its local site_settings
  // mirror is not part of the incremental merge, so a web-side save could
  // otherwise leave the exe editor showing the old colour forever.
  if (!IS_PRODUCTION) {
    const token = process.env.DEVICE_SYNC_TOKEN ?? "";
    if (token) {
      try {
        const resp = await fetch(`${PRODUCTION_BACKEND_URL}/api/desktop/shop-settings`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30000) });
        const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
        if (!resp.ok) throw new Error(String(data.error ?? `HTTP ${resp.status}`));
        sendJson(res, 200, data);
        return;
      } catch (error) {
        console.error("[shop-settings] production read failed, using local mirror:", error instanceof Error ? error.message : String(error));
      }
    }
  }
  sendJson(res, 200, { ok: true, shopView: await getShopView(), bioProfile: await getBioProfile() });
}

/** Production side of the exe shop-settings proxy (device-token auth). */
async function handleDesktopShopSettings(req: IncomingMessage, res: ServerResponse) {
  const auth = String(req.headers.authorization ?? "");
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  const email = await resolveDeviceTokenEmail(token);
  if (!email) { sendJson(res, 401, { error: "Invalid or unknown device token" }); return; }
  if (req.method === "GET") {
    sendJson(res, 200, { ok: true, shopView: await getShopView(), bioProfile: await getBioProfile() });
    return;
  }
  let body: { shopView?: unknown; bioProfile?: unknown };
  try { body = (await readJsonBody(req)) as typeof body; }
  catch { sendJson(res, 400, { error: "Dữ liệu gửi lên không hợp lệ" }); return; }
  if (body.shopView !== undefined && !SHOP_VIEWS.includes(body.shopView as ShopView)) {
    sendJson(res, 400, { error: `shopView phải là một trong: ${SHOP_VIEWS.join(", ")}` }); return;
  }
  const results: boolean[] = [];
  if (body.shopView !== undefined) results.push(await setSiteSetting("shop_view", body.shopView as ShopView));
  if (body.bioProfile !== undefined) results.push(await setSiteSetting("bio_profile", JSON.stringify(await mergeBioProfileSave(body.bioProfile))));
  if (!results.length) { sendJson(res, 400, { error: "Không có gì để lưu" }); return; }
  if (results.some((ok) => !ok)) { sendJson(res, 502, { error: "Server chưa ghi được cài đặt lên Neon — thử lưu lại." }); return; }
  publicShopSettingsCache = { shopView: await getShopView(), bioProfile: await getBioProfile() };
  sendJson(res, 200, { ok: true, ...publicShopSettingsCache });
  emitDesktopDataChanged();
  // No Vercel rebuild: the showcase reads /api/public/shop-settings live.
}

// Accepts either or both of shopView / bioProfile, so the layout toggle and
// the "Tùy chỉnh trang Rút gọn" editor can each save just their own part.
async function handleUpdateShopSettings(req: IncomingMessage, res: ServerResponse) {
  const user = requireUser(req, res);
  if (!user) return;
  let body: { shopView?: unknown; bioProfile?: unknown };
  try {
    body = (await readJsonBody(req)) as typeof body;
  } catch (error) {
    sendJson(res, 400, { error: error instanceof Error && /too large/i.test(error.message) ? "Ảnh đại diện quá lớn, chọn ảnh nhỏ hơn." : "Dữ liệu gửi lên không hợp lệ" });
    return;
  }
  if (body.shopView === undefined && body.bioProfile === undefined) {
    sendJson(res, 400, { error: "Không có gì để lưu" });
    return;
  }
  if (body.shopView !== undefined && !SHOP_VIEWS.includes(body.shopView as ShopView)) {
    sendJson(res, 400, { error: `shopView phải là một trong: ${SHOP_VIEWS.join(", ")}` });
    return;
  }
  const results: boolean[] = [];
  if (body.shopView !== undefined) results.push(await setSiteSetting("shop_view", body.shopView as ShopView));
  if (body.bioProfile !== undefined) results.push(await setSiteSetting("bio_profile", JSON.stringify(await mergeBioProfileSave(body.bioProfile))));
  // Exe: local SQLite alone is NOT saved — site_settings is outside the
  // incremental merge, and pgExec used to swallow Neon failures, so the
  // editor said "Đã lưu" while web/showcase kept the old colour. Save
  // through production (which also holds the Vercel rebuild hook); only
  // report success once production confirms. Web saves directly above.
  if (!IS_PRODUCTION) {
    const token = process.env.DEVICE_SYNC_TOKEN ?? "";
    if (!token) {
      sendJson(res, 502, { error: "Exe chưa kết nối server (thiếu device token) nên chưa lưu được lên web. Kết nối lại tài khoản rồi lưu lại." });
      return;
    }
    try {
      const resp = await fetch(`${PRODUCTION_BACKEND_URL}/api/desktop/shop-settings`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(60000),
      });
      const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
      if (!resp.ok) throw new Error(String(data.error ?? `HTTP ${resp.status}`));
      sendJson(res, 200, data);
      return;
    } catch (error) {
      console.error("[shop-settings] production save failed:", error instanceof Error ? error.message : String(error));
      sendJson(res, 502, { error: `Chưa lưu được lên server web: ${error instanceof Error ? error.message : String(error)}` });
      return;
    }
  }
  if (results.some((ok) => !ok)) {
    sendJson(res, 502, { error: "Server chưa ghi được cài đặt lên Neon — thử lưu lại." });
    return;
  }
  publicShopSettingsCache = { shopView: await getShopView(), bioProfile: await getBioProfile() };
  sendJson(res, 200, { ok: true, ...publicShopSettingsCache });
  emitDesktopDataChanged();
  // No Vercel rebuild: the showcase reads /api/public/shop-settings live.
}

async function handlePublicProductClick(_req: IncomingMessage, res: ServerResponse, productId: string) {
  incrementProductClicks(productId);
  const product = (await listPublicProductsLive() ?? listPublicProducts()).find((p) => p.id === productId);
  if (product) void logProductClick(product.item_id, product.product_name);
  sendJson(res, 200, { ok: true });
}

// Fire-and-forget, no auth (called from the public shop page itself), no
// response body needed beyond a 200 — the page must not wait on this before
// rendering, so keep it a single cheap insert with no other work.
async function handlePublicPageView(req: IncomingMessage, res: ServerResponse) {
  const body = await readJsonBody(req).catch(() => ({}));
  const path = typeof (body as { path?: unknown }).path === "string" ? (body as { path: string }).path.slice(0, 200) : "/";
  logPageView(path);
  sendJson(res, 200, { ok: true });
  // Fired after the response so a slow/unreachable Apps Script never delays
  // the visitor's page load — same fire-and-forget shape as logProductClick.
  void logDailyVisit();
}

async function handleGetSiteStats(req: IncomingMessage, res: ServerResponse) {
  const user = requireUser(req, res);
  if (!user) return;
  const totalVisits = await getPageViewCount();
  sendJson(res, 200, { ok: true, totalVisits });
}

// Admin-only peek at the hukiai258.com static mirror's last build time —
// fetched server-side (not from the browser) so this never needs CORS
// headers added to the public static site, and never appears on the public
// page itself.
async function handleShopSnapshotStatus(req: IncomingMessage, res: ServerResponse) {
  const user = requireUser(req, res);
  if (!user) return;
  try {
    const resp = await fetch("https://hukiai258.com/products.json", { signal: AbortSignal.timeout(10000) });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = (await resp.json()) as { generatedAt?: string; products?: unknown[] };
    sendJson(res, 200, { ok: true, generatedAt: data.generatedAt ?? null, productCount: data.products?.length ?? 0 });
  } catch (error) {
    sendJson(res, 200, { ok: false, error: error instanceof Error ? error.message : "Không lấy được trạng thái web tĩnh" });
  }
}

// One-off cleanup for Postgres-only "ghost" product rows — see
// deletePostgresProductsById's comment for how these accumulate (a delete
// mirrored to Postgres that silently failed). Takes explicit ids rather
// than auto-detecting a diff server-side, so the caller stays in control of
// exactly what gets removed from production data.
async function handlePurgeGhostProducts(req: IncomingMessage, res: ServerResponse) {
  const user = requireUser(req, res);
  if (!user) return;
  const body = (await readJsonBody(req).catch(() => ({}))) as { ids?: unknown };
  const ids = Array.isArray(body.ids) ? body.ids.filter((v): v is string => typeof v === "string") : [];
  if (ids.length === 0) {
    sendJson(res, 400, { error: "ids must be a non-empty array of product ids" });
    return;
  }
  const deleted = await deletePostgresProductsById(ids);
  invalidateStatsCache(user.email);
  sendJson(res, 200, { ok: true, deleted });
}

async function handleGoogleStart(req: IncomingMessage, res: ServerResponse, opts?: { prompt?: string }) {
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) {
    sendJson(res, 501, {
      error: "Google OAuth is not configured",
      requiredEnv: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_REDIRECT_URI"],
    });
    return;
  }
  if (IS_PRODUCTION && ALLOWED_EMAILS.length === 0) {
    sendJson(res, 503, {
      error: "Private app is not configured",
      requiredEnv: ["ALLOWED_EMAILS"],
      hint: "Set ALLOWED_EMAILS before exposing the deployed app URL.",
    });
    return;
  }
  const startUrl = new URL(req.url ?? "/", "http://localhost");
  const returnTo = validateAuthReturnTo(startUrl.searchParams.get("returnTo"));
  const redirectUri = pickGoogleRedirectUri(returnTo);
  const state = createOAuthState(returnTo, redirectUri);
  setCookie(res, "avs_oauth_state", state, "Path=/; HttpOnly; SameSite=Lax; Max-Age=600");
  const params = new URLSearchParams({
    client_id: GOOGLE_CLIENT_ID,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "openid email profile https://www.googleapis.com/auth/drive.file",
    access_type: "offline",
    prompt: opts?.prompt ?? "select_account",
    state,
  });
  redirect(res, `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
}

async function handleGoogleCallback(req: IncomingMessage, res: ServerResponse, url: URL) {
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const expectedState = cookies(req).avs_oauth_state;
  const cookieMatches = Boolean(expectedState && state && state === expectedState);
  if (!code || !state || (!cookieMatches && !isValidOAuthState(state))) {
    sendJson(res, 400, { error: "Invalid Google OAuth response" });
    return;
  }
  const oauthState = state ? decodeOAuthState(state) : null;
  const callbackRedirectUri = oauthState?.redirectUri ?? GOOGLE_REDIRECT_URIS[0];
  const tokenResp = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: GOOGLE_CLIENT_ID,
      client_secret: GOOGLE_CLIENT_SECRET,
      redirect_uri: callbackRedirectUri,
      grant_type: "authorization_code",
    }),
  });
  if (!tokenResp.ok) {
    sendJson(res, 502, { error: "Google token exchange failed", details: await tokenResp.text() });
    return;
  }
  const token = (await tokenResp.json()) as { access_token?: string; refresh_token?: string };
  const userResp = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
    headers: { Authorization: `Bearer ${token.access_token}` },
  });
  if (!userResp.ok) {
    sendJson(res, 502, { error: "Google userinfo failed", details: await userResp.text() });
    return;
  }
  const googleUser = (await userResp.json()) as { email?: string; name?: string; picture?: string };
  if (!googleUser.email) {
    sendJson(res, 400, { error: "Google account has no email" });
    return;
  }
  const email = googleUser.email.toLowerCase();
  if (!isAllowedEmail(email)) {
    sendJson(res, 403, {
      error: "This Gmail is not allowed to use this private app",
      email,
      hint: "Add this email to ALLOWED_EMAILS in the server environment.",
    });
    return;
  }
  const user = upsertUser({
    email,
    name: googleUser.name ?? googleUser.email,
    picture: googleUser.picture ?? null,
    provider: "google",
  });
  if (token.refresh_token) {
    setGoogleRefreshToken(email, token.refresh_token);
  }
  const session = createSession(user.email);
  setCookie(res, SESSION_COOKIE, session.id);
  clearCookie(res, "avs_oauth_state");
  // Send the owner back to the domain they started from. The cookie
  // above only sticks on the redirect_uri domain; when that differs
  // from the starting domain (new hukiai258 vs old iota), hand the
  // session over with a one-time code in the URL fragment (never
  // sent to a server/log): the app there exchanges it via
  // POST /api/auth/handoff, which sets the cookie on THAT domain,
  // and the logged-in boot then remembers the account in that
  // origin's picker. Any failure falls back to the old behaviour —
  // never lock the owner out of a completed Google login.
  const returnTo = oauthState?.returnTo ?? null;
  if (returnTo) {
    let callbackOrigin = "";
    try {
      callbackOrigin = new URL(callbackRedirectUri).origin;
    } catch {}
    if (new URL(returnTo).origin === callbackOrigin) {
      redirect(res, returnTo);
      return;
    }
    try {
      const code = randomBytes(32).toString("base64url");
      const key = `auth_handoff:${createHash("sha256").update(code).digest("hex")}`;
      await setSiteSetting(key, JSON.stringify({ sessionId: session.id, email: user.email, exp: Date.now() + 5 * 60 * 1000 }));
      redirect(res, `${returnTo}#authHandoff=${code}`);
      return;
    } catch (error) {
      console.error("[auth] handoff mint failed, falling back to APP_PUBLIC_URL:", error);
    }
  }
  redirect(res, APP_PUBLIC_URL || "/");
}

/** Exchange a one-time handoff code (minted by the Google callback
 *  when login started on a different domain than the registered
 *  redirect_uri) for the session cookie on this domain. */
async function handleAuthHandoff(req: IncomingMessage, res: ServerResponse) {
  const body = (await readJsonBody(req).catch(() => ({}))) as { code?: unknown };
  const code = typeof body.code === "string" ? body.code : "";
  if (!code || code.length > 200) {
    sendJson(res, 400, { error: "Thiếu mã bàn giao đăng nhập" });
    return;
  }
  const key = `auth_handoff:${createHash("sha256").update(code).digest("hex")}`;
  const raw = await getSiteSetting(key).catch(() => null);
  // One-time: burn the code whatever happens next.
  await deleteSiteSetting(key).catch(() => {});
  let parsed: { sessionId?: string; email?: string; exp?: number } | null = null;
  try {
    parsed = raw ? (JSON.parse(raw) as { sessionId?: string; email?: string; exp?: number }) : null;
  } catch {}
  if (!parsed?.sessionId || !parsed.exp || Date.now() > parsed.exp) {
    sendJson(res, 401, { error: "Mã bàn giao đã hết hạn — đăng nhập lại giúp mình" });
    return;
  }
  const session = getSession(parsed.sessionId);
  if (!session || session.email !== parsed.email) {
    sendJson(res, 401, { error: "Phiên đăng nhập không còn hiệu lực — đăng nhập lại giúp mình" });
    return;
  }
  setCookie(res, SESSION_COOKIE, parsed.sessionId);
  sendJson(res, 200, { ok: true, user: { email: session.email, name: session.name, picture: session.picture } });
}

async function handleDevLogin(req: IncomingMessage, res: ServerResponse) {
  if (process.env.ALLOW_DEV_LOGIN !== "true" && !ALLOW_PUBLIC_ACCESS) {
    sendJson(res, 403, { error: "Dev login is disabled. Use Google OAuth." });
    return;
  }
  const body = await readJsonBody(req);
  const email = (body as { email?: string }).email?.trim().toLowerCase();
  if (!email || !email.endsWith("@gmail.com")) {
    sendJson(res, 400, { error: "Use a gmail.com email for dev login" });
    return;
  }
  if (!isAllowedEmail(email)) {
    sendJson(res, 403, { error: "This Gmail is not allowed to use this private app", email });
    return;
  }
  // Preserve a real display name/picture if one is already on record (e.g.
  // pushed in by the desktop-provisioning handshake) instead of overwriting
  // it with the email-prefix placeholder on every dev-login.
  const existing = getUser(email);
  const user = upsertUser({
    email,
    name: existing?.name || email.split("@")[0],
    picture: existing?.picture ?? null,
    provider: "dev",
  });
  const session = createSession(user.email);
  setCookie(res, SESSION_COOKIE, session.id);
  sendJson(res, 200, { ok: true, user });
}

/** Account picker on the login screen — metadata ONLY for the emails
 *  this device remembers having logged in (sent in the POST body from
 *  frontend localStorage). The server must never enumerate every user
 *  to the unauthenticated picker: an account that never logged in on
 *  this device must not appear here. No secrets included. */
async function handleListLocalAccounts(req: IncomingMessage, res: ServerResponse) {
  const body = await readJsonBody(req).catch(() => ({}));
  const raw = Array.isArray((body as { emails?: unknown }).emails) ? (body as { emails: unknown[] }).emails : [];
  const emails = [...new Set(raw.map((e) => String(e ?? "").trim().toLowerCase()).filter((e) => e && isAllowedEmail(e)))].slice(0, 10);
  // Pull auth identity first: after a redeploy the local SQLite may not
  // have local_auth yet, and has_totp=false would hide the QR tab.
  await mergeBridgeTablesFromPostgres({ force: true, tables: ["users", "local_auth"] }).catch((e) => console.error("Auth merge failed:", e instanceof Error ? e.message : String(e)));
  sendJson(res, 200, { ok: true, accounts: listLocalAuthAccounts(emails) });
}

/** Removes an entry from the account picker (password/TOTP credential
 *  only — the account's projects/products stay untouched under
 *  users/projects and reappear if the same email is set up again).
 *  Deliberately no session required, same reasoning as setup-password: this
 *  IS the screen a locked-out user reaches for, so requiring a login first
 *  would defeat the point — still gated by ALLOWED_EMAILS. */
async function handleDeleteLocalAccount(req: IncomingMessage, res: ServerResponse) {
  const body = await readJsonBody(req);
  const email = String((body as { email?: unknown }).email ?? "").trim().toLowerCase();
  if (!email || !isAllowedEmail(email)) {
    sendJson(res, 403, { error: "Email này không được phép dùng app" });
    return;
  }
  deleteLocalAuth(email);
  sendJson(res, 200, { ok: true });
}

/** First-time setup or reset: (re)sets a self-chosen password for an
 *  allowed email. Deliberately does not require an existing session — this
 *  IS how a user first gets one — but still gated by ALLOWED_EMAILS so a
 *  stranger with network access to the desktop server can't mint their own
 *  account. */
async function handleSetupLocalPassword(req: IncomingMessage, res: ServerResponse) {
  const body = await readJsonBody(req);
  const email = String((body as { email?: unknown }).email ?? "").trim().toLowerCase();
  const password = String((body as { password?: unknown }).password ?? "");
  const confirm = String((body as { confirmPassword?: unknown }).confirmPassword ?? "");
  const displayName = String((body as { displayName?: unknown }).displayName ?? "").trim() || email.split("@")[0];
  if (!email || !password) {
    sendJson(res, 400, { error: "Thiếu email hoặc mật khẩu" });
    return;
  }
  if (password.length < 6) {
    sendJson(res, 400, { error: "Mật khẩu cần ít nhất 6 ký tự" });
    return;
  }
  if (confirm && confirm !== password) {
    sendJson(res, 400, { error: "Mật khẩu xác nhận không khớp" });
    return;
  }
  if (!isAllowedEmail(email)) {
    sendJson(res, 403, { error: "Email này không được phép dùng app" });
    return;
  }
  await mergeBridgeTablesFromPostgres({ force: true, tables: ["users", "local_auth"] }).catch(() => {});
  const auth = getLocalAuth(email);
  const sessionUser = currentUser(req);
  // Fixed per account: an existing password is never overwritten
  // unauthenticated — change needs a session (incl. the temporary
  // reset session) or the forgot-password email-code flow.
  if (auth?.password_hash && sessionUser?.email !== email) {
    sendJson(res, 409, { error: "Tài khoản đã có mật khẩu — dùng Quên mật khẩu để đặt lại qua Gmail.", hasPassword: true });
    return;
  }
  const existing = getUser(email);
  upsertUser({ email, name: existing?.name || displayName, picture: existing?.picture ?? null, provider: existing?.provider || "local" });
  setLocalAuthPassword(email, existing?.name || displayName, hashPassword(password));
  if (sessionUser?.email === email && sessionUser.mustChangePassword) clearMustChangePassword(sessionUser.sessionId);
  void sendPasswordChangedEmail(email, auth?.password_hash ? "changed" : "created");
  sendJson(res, 200, { ok: true });
}

/** Step 1 of authenticator setup: generate a secret + QR, but don't save it
 *  yet — handleConfirmLocalTotp saves it only after the user proves they
 *  actually scanned it correctly, same flow every "enable 2FA" screen uses. */
async function handleStartLocalTotpSetup(req: IncomingMessage, res: ServerResponse) {
  const body = await readJsonBody(req);
  const email = String((body as { email?: unknown }).email ?? "").trim().toLowerCase();
  if (!email || !isAllowedEmail(email)) {
    sendJson(res, 403, { error: "Email này không được phép dùng app" });
    return;
  }
  const secret = generateTotpSecret();
  const qrDataUrl = await buildTotpQrCode(secret, email);
  sendJson(res, 200, { ok: true, secret, qrDataUrl });
}

async function handleConfirmLocalTotp(req: IncomingMessage, res: ServerResponse) {
  const body = await readJsonBody(req);
  const email = String((body as { email?: unknown }).email ?? "").trim().toLowerCase();
  const secret = String((body as { secret?: unknown }).secret ?? "");
  const code = String((body as { code?: unknown }).code ?? "");
  const displayName = String((body as { displayName?: unknown }).displayName ?? "").trim() || email.split("@")[0];
  if (!email || !isAllowedEmail(email)) {
    sendJson(res, 403, { error: "Email này không được phép dùng app" });
    return;
  }
  if (!verifyTotpCode(secret, code)) {
    sendJson(res, 400, { error: "Mã 6 số không đúng — quét lại QR hoặc thử mã mới" });
    return;
  }
  const existing = getUser(email);
  upsertUser({ email, name: existing?.name || displayName, picture: existing?.picture ?? null, provider: existing?.provider || "local" });
  setLocalAuthTotp(email, displayName, secret);
  sendJson(res, 200, { ok: true });
}

async function handleLocalLoginPassword(req: IncomingMessage, res: ServerResponse) {
  const body = await readJsonBody(req);
  const email = String((body as { email?: unknown }).email ?? "").trim().toLowerCase();
  const password = String((body as { password?: unknown }).password ?? "");
  await mergeBridgeTablesFromPostgres({ force: true, tables: ["users", "local_auth"] }).catch(() => {});
  const auth = getLocalAuth(email);
  if (!auth || !verifyPassword(password, auth.password_hash)) {
    sendJson(res, 401, { error: "Sai email hoặc mật khẩu" });
    return;
  }
  const session = createSession(email); // 30 days, same as Google — no midnight logout
  setCookie(res, SESSION_COOKIE, session.id);
  sendJson(res, 200, { ok: true, user: getUser(email) });
}

async function handleLocalLoginTotp(req: IncomingMessage, res: ServerResponse) {
  const body = await readJsonBody(req);
  const email = String((body as { email?: unknown }).email ?? "").trim().toLowerCase();
  const code = String((body as { code?: unknown }).code ?? "");
  await mergeBridgeTablesFromPostgres({ force: true, tables: ["users", "local_auth"] }).catch(() => {});
  const auth = getLocalAuth(email);
  if (!auth || !auth.totp_secret || !verifyTotpCode(auth.totp_secret, code)) {
    sendJson(res, 401, { error: "Mã xác thực không đúng" });
    return;
  }
  const session = createSession(email); // 30 days, same as Google — no midnight logout
  setCookie(res, SESSION_COOKIE, session.id);
  sendJson(res, 200, { ok: true, user: getUser(email) });
}

/** Email login code via Resend — alternative to authenticator when the
 *  phone is not at hand. Code is stored hashed, 10-min expiry, max 5
 *  attempts, 60s resend cooldown. RESEND_FROM overrides the sender once
 *  hukiai258.com is verified on Resend; until then Resend only accepts
 *  onboarding@resend.dev (and only delivers to the account owner email). */
function loginCodeHash(email: string, code: string): string {
  return createHash("sha256").update(`${email}:${code}`).digest("hex");
}
function loginCodeEmailHtml(name: string, code: string, purpose: "login" | "reset" = "login"): string {
  const esc = name.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  return `<div style="font-family:Arial,Helvetica,sans-serif;max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:18px;overflow:hidden;color:#111827">
<div style="height:6px;background:linear-gradient(90deg,#14b8a6,#0ea5e9,#f59e0b);font-size:0;line-height:0">&nbsp;</div>
<div style="padding:28px">
<div style="margin-bottom:22px"><img src="https://www.hukiai258.com/minan/icon-192.png" alt="AI Video Studio" width="48" height="48" style="border-radius:12px;vertical-align:middle"><span style="display:inline-block;vertical-align:middle;margin-left:12px"><span style="display:block;font-weight:700;font-size:16px">AI Video Studio</span><span style="display:block;color:#0f766e;font-size:12.5px;margin-top:2px">hukiai258.com</span></span></div>
<div style="font-size:17px;font-weight:700;margin-bottom:8px">${purpose === "reset" ? "Đặt lại mật khẩu" : "Xác minh đăng nhập"}</div>
<p style="color:#374151;font-size:14px;line-height:1.6;margin:0 0 18px">Chào ${esc},<br>Bạn vừa yêu cầu ${purpose === "reset" ? "đặt lại mật khẩu" : "đăng nhập"} AI Video Studio. Nhập mã xác minh dưới đây để tiếp tục:</p>
<div style="background:linear-gradient(135deg,#ecfdf5,#eff6ff);border:1px solid #99f6e4;border-radius:14px;padding:18px;text-align:center;font-size:34px;font-weight:800;letter-spacing:10px;color:#0f766e">${code}</div>
<p style="color:#6b7280;font-size:13px;line-height:1.6;margin:16px 0 0">Mã có hiệu lực trong <b>10 phút</b> và chỉ dùng được một lần. Không chia sẻ mã này với bất kỳ ai, kể cả người tự xưng là hỗ trợ kỹ thuật. Nếu bạn không thực hiện yêu cầu này, hãy bỏ qua email và đổi mật khẩu tài khoản.</p>
<div style="border-top:1px solid #e5e7eb;margin-top:22px;padding-top:14px;color:#9ca3af;font-size:11.5px;text-align:center">AI Video Studio · Hukiai · Email tự động, vui lòng không trả lời</div>
</div>
</div>`;
}
async function handleSendLoginEmailCode(req: IncomingMessage, res: ServerResponse, purpose: "login" | "reset" = "login") {
  const body = await readJsonBody(req);
  const email = String((body as { email?: unknown }).email ?? "").trim().toLowerCase();
  if (!email || !isAllowedEmail(email)) { sendJson(res, 403, { error: "Email này không được phép dùng app" }); return; }
  await mergeBridgeTablesFromPostgres({ force: true, tables: ["login_email_codes"] }).catch(() => {});
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) { sendJson(res, 503, { error: "Chưa cấu hình gửi email trên server (thiếu RESEND_API_KEY). Dùng mã Authenticator hoặc mật khẩu." }); return; }
  const existing = getLoginEmailCode(email);
  if (existing && Date.now() - new Date(existing.last_sent_at).getTime() < 60_000) {
    sendJson(res, 429, { error: "Vừa gửi mã xong — đợi 1 phút rồi bấm gửi lại." }); return;
  }
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  saveLoginEmailCode(email, loginCodeHash(email, code), new Date(Date.now() + 10 * 60_000).toISOString(), purpose);
  const user = getUser(email);
  const auth = getLocalAuth(email);
  const name = user?.name || auth?.display_name || email.split("@")[0];
  const from = process.env.RESEND_FROM || "AI Video Studio <onboarding@resend.dev>";
  try {
    const resp = await fetch(process.env.RESEND_API_URL || "https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [email], subject: purpose === "reset" ? "Mã đặt lại mật khẩu AI Video Studio" : "Mã đăng nhập AI Video Studio", html: loginCodeEmailHtml(name, code, purpose), text: `Chào ${name}, mã ${purpose === "reset" ? "đặt lại mật khẩu" : "đăng nhập"} AI Video Studio của bạn là ${code}. Mã có hiệu lực trong 10 phút, chỉ dùng một lần. Không chia sẻ mã này với bất kỳ ai.` }),
      signal: AbortSignal.timeout(15000),
    });
    if (!resp.ok) {
      const detail = (await resp.text()).slice(0, 300);
      console.error("[login-email-code] Resend error", resp.status, detail);
      deleteLoginEmailCode(email);
      sendJson(res, 502, { error: `Gửi email thất bại (Resend ${resp.status}). Kiểm tra xác minh tên miền hukiai258.com trên Resend hoặc dùng mã Authenticator.` });
      return;
    }
  } catch (error) {
    console.error("[login-email-code] send failed", error);
    deleteLoginEmailCode(email);
    sendJson(res, 502, { error: "Không gửi được email lúc này — thử lại sau hoặc dùng mã Authenticator." });
    return;
  }
  sendJson(res, 200, { ok: true, message: `Đã gửi mã về ${email}. Kiểm tra hộp thư (kể cả Spam).` });
}
async function handleVerifyLoginEmailCode(req: IncomingMessage, res: ServerResponse, purpose: "login" | "reset" = "login") {
  const body = await readJsonBody(req);
  const email = String((body as { email?: unknown }).email ?? "").trim().toLowerCase();
  const code = String((body as { code?: unknown }).code ?? "").trim().replace(/\s+/g, "");
  await mergeBridgeTablesFromPostgres({ force: true, tables: ["login_email_codes", "users"] }).catch(() => {});
  const record = getLoginEmailCode(email);
  if (record && (record.purpose || "login") !== purpose) {
    sendJson(res, 401, { error: "Mã này không dùng cho thao tác này — bấm gửi mã mới." }); return;
  }
  if (!record || new Date(record.expires_at).getTime() < Date.now()) {
    if (record) deleteLoginEmailCode(email);
    sendJson(res, 401, { error: "Mã đã hết hạn — bấm Gửi mã về Gmail để nhận mã mới." }); return;
  }
  if (record.attempts >= 5) { deleteLoginEmailCode(email); sendJson(res, 429, { error: "Nhập sai quá 5 lần — bấm Gửi mã về Gmail để nhận mã mới." }); return; }
  const candidate = Buffer.from(loginCodeHash(email, code));
  const expected = Buffer.from(record.code_hash);
  if (!/^\d{6}$/.test(code) || candidate.length !== expected.length || !timingSafeEqual(candidate, expected)) {
    bumpLoginEmailCodeAttempts(email);
    sendJson(res, 401, { error: "Mã không đúng — kiểm tra lại email mới nhất." }); return;
  }
  deleteLoginEmailCode(email);
  if (purpose === "reset") {
    // Temporary session (30 min): only the change-password endpoint
    // accepts it; requireUser blocks everything else until the new
    // password is saved, which clears the flag and extends to 30 days.
    const temp = createSession(email, 30 / (24 * 60), true);
    setCookie(res, SESSION_COOKIE, temp.id);
    sendJson(res, 200, { ok: true, mustChangePassword: true, user: getUser(email) });
    return;
  }
  const session = createSession(email); // 30 days, same as Google — no midnight logout
  setCookie(res, SESSION_COOKIE, session.id);
  sendJson(res, 200, { ok: true, user: getUser(email) });
}

/** Confirmation email after a password is created/changed/reset. */
async function sendPasswordChangedEmail(email: string, kind: "created" | "changed") {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return;
  const user = getUser(email);
  const name = user?.name || email.split("@")[0];
  const esc = name.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const when = new Date().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
  const action = kind === "created" ? "đã được tạo" : "đã được thay đổi";
  try {
    const resp = await fetch(process.env.RESEND_API_URL || "https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: process.env.RESEND_FROM || "AI Video Studio <onboarding@resend.dev>",
        to: [email],
        subject: "Mật khẩu AI Video Studio đã được cập nhật",
        html: `<div style="font-family:Arial,Helvetica,sans-serif;max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:18px;overflow:hidden;color:#111827"><div style="height:6px;background:linear-gradient(90deg,#14b8a6,#0ea5e9,#f59e0b)">&nbsp;</div><div style="padding:28px"><div style="font-size:17px;font-weight:700;margin-bottom:8px">Mật khẩu ${action}</div><p style="color:#374151;font-size:14px;line-height:1.6;margin:0">Chào ${esc},<br>Mật khẩu app AI Video Studio của tài khoản <b>${email}</b> ${action} lúc ${when}. Mật khẩu này cố định theo tài khoản, dùng cho web và exe.</p><p style="color:#6b7280;font-size:13px;line-height:1.6">Nếu bạn không thực hiện thao tác này, hãy dùng Quên mật khẩu để đặt lại ngay và kiểm tra tài khoản Gmail.</p><div style="border-top:1px solid #e5e7eb;margin-top:22px;padding-top:14px;color:#9ca3af;font-size:11.5px;text-align:center">AI Video Studio · Hukiai · Email tự động, vui lòng không trả lời</div></div></div>`,
        text: `Chào ${name}, mật khẩu app AI Video Studio của tài khoản ${email} ${action} lúc ${when}. Nếu bạn không thực hiện thao tác này, hãy dùng Quên mật khẩu để đặt lại ngay.`,
      }),
      signal: AbortSignal.timeout(15000),
    });
    if (!resp.ok) console.error("[password-email] Resend error", resp.status, (await resp.text()).slice(0, 200));
  } catch (error) {
    console.error("[password-email] send failed", error);
  }
}

/** Change password with a session (normal or temporary reset session):
 *  new + confirm, save fixed per account, clear forced-change flag,
 *  confirmation email. */
async function handleChangePassword(req: IncomingMessage, res: ServerResponse) {
  const user = currentUser(req);
  if (!user) { sendJson(res, 401, { error: "Authentication required" }); return; }
  const body = await readJsonBody(req);
  const password = String((body as { password?: unknown }).password ?? "");
  const confirm = String((body as { confirmPassword?: unknown }).confirmPassword ?? "");
  if (password.length < 6) { sendJson(res, 400, { error: "Mật khẩu cần ít nhất 6 ký tự" }); return; }
  if (confirm !== password) { sendJson(res, 400, { error: "Mật khẩu xác nhận không khớp" }); return; }
  await mergeBridgeTablesFromPostgres({ force: true, tables: ["users", "local_auth"] }).catch(() => {});
  const hadPassword = Boolean(getLocalAuth(user.email)?.password_hash);
  setLocalAuthPassword(user.email, user.name, hashPassword(password));
  if (user.mustChangePassword) clearMustChangePassword(user.sessionId);
  void sendPasswordChangedEmail(user.email, hadPassword ? "changed" : "created");
  sendJson(res, 200, { ok: true, message: "Đã lưu mật khẩu cố định cho tài khoản. Email xác nhận đã được gửi về Gmail." });
}

interface DesktopVersionInfo {
  version: string;
  downloadUrl: string;
  notes?: string;
  /** Lowest version still allowed to run. Older machines get a blocking
   *  "update required" screen. Absent = every release is required. */
  minVersion?: string;
}

async function readDesktopVersionFile(): Promise<DesktopVersionInfo> {
  const text = await readFile(resolve("desktop", "version.json"), "utf8");
  return JSON.parse(text) as DesktopVersionInfo;
}

/** >0 when a is newer than b ("1.4.10" > "1.4.9"). */
function compareVersions(a: string, b: string): number {
  const pa = String(a || "0").split(".").map((n) => parseInt(n, 10) || 0);
  const pb = String(b || "0").split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

async function handleDesktopVersion(_req: IncomingMessage, res: ServerResponse) {
  // Public, secret-free info. Every installed exe page (origin
  // http://127.0.0.1:8787) up to 1.4.3 fetches this cross-origin straight
  // from the browser; without this header the browser blocked the answer
  // and the update banner never appeared on any machine.
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Cache-Control", "no-store");
  try {
    const info = await readDesktopVersionFile();
    sendJson(res, 200, info);
  } catch {
    sendJson(res, 200, { version: "0.0.0", downloadUrl: "" });
  }
}

const UPDATE_SOURCES = [GITHUB_VERSION_URL, `${PRODUCTION_BACKEND_URL}/api/desktop/version`];
let latestDesktopVersionSeen: DesktopVersionInfo | null = null;

/** Local-desktop-only: compares this install with the published version
 *  server-side (no browser CORS involved). */
async function handleDesktopUpdateStatus(_req: IncomingMessage, res: ServerResponse) {
  res.setHeader("Cache-Control", "no-store");
  if (IS_PRODUCTION) {
    sendJson(res, 200, { updateAvailable: false, required: false });
    return;
  }
  const current = await readDesktopVersionFile().catch(() => ({ version: "0.0.0", downloadUrl: "" }) as DesktopVersionInfo);
  // Offline — fall back to whatever the push channel last announced.
  latestDesktopVersionSeen = (await fetchPublishedVersion(UPDATE_SOURCES)) ?? latestDesktopVersionSeen;
  const latest = latestDesktopVersionSeen;
  if (!latest?.version) {
    sendJson(res, 200, { current: current.version, updateAvailable: false, required: false });
    return;
  }
  const updateAvailable = compareVersions(latest.version, current.version) > 0;
  const required = updateAvailable && compareVersions(latest.minVersion || latest.version, current.version) > 0;
  sendJson(res, 200, { current: current.version, latest: latest.version, notes: latest.notes ?? "", updateAvailable, required });
}

/** Local-desktop-only: fetches the installer the published version
 *  points to and launches it, then exits so the installer can overwrite
 *  files that are locked while this process is running. Never runs on the
 *  real deployed backend (IS_PRODUCTION guard) — self-replacing the live
 *  Render service would make no sense and would be dangerous. */
async function handleDesktopSelfUpdate(req: IncomingMessage, res: ServerResponse) {
  if (IS_PRODUCTION) {
    sendJson(res, 403, { error: "Self-update is only available on the local desktop build" });
    return;
  }
  const user = requireUser(req, res);
  if (!user) return;
  try {
    const latest = await fetchPublishedVersion(UPDATE_SOURCES);
    if (!latest) throw new Error("Không hỏi được bản mới từ GitHub lẫn server web. Kiểm tra mạng rồi thử lại.");

    const installerRes = await fetch(latest.downloadUrl, { signal: AbortSignal.timeout(120000) });
    if (!installerRes.ok || !installerRes.body) throw new Error(`Download failed: HTTP ${installerRes.status}`);
    const installerPath = join(os.tmpdir(), `AI-Video-Studio-Setup-${latest.version}.exe`);
    const fileBuffer = Buffer.from(await installerRes.arrayBuffer());
    await writeFile(installerPath, fileBuffer);

    sendJson(res, 200, { ok: true, version: latest.version });

    // Give the response time to flush to the browser before this process
    // exits (needed so the installer can safely overwrite the running node.exe).
    setTimeout(() => {
      spawn(installerPath, [], { detached: true, stdio: "ignore" }).unref();
      process.exit(0);
    }, 1500);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    sendJson(res, 500, { error: message });
  }
}

// Only the frontend origins this app is actually deployed on may call the
// local receive-config endpoint cross-origin — narrows who can push config
// into a locally running instance to "pages this app itself serves".
const DESKTOP_PROVISION_ALLOWED_ORIGINS = new Set([
  "https://videostudioai-iota.vercel.app",
  PRODUCTION_BACKEND_URL,
]);

/** The full config payload a desktop instance needs — shared by the
 *  session-authenticated first-connect endpoint and the token-authenticated
 *  silent-resync endpoint below. Deliberately narrow — only what the local
 *  instance needs, and notably NOT the Google OAuth client secret: the local
 *  build uses dev-login instead (bypasses Google entirely), since the OAuth
 *  redirect URI is registered for the production domain only and a
 *  localhost redirect would just fail anyway. */
function buildDesktopConfigPayload(user: { email: string; name: string; picture: string | null }) {
  return {
    email: user.email,
    displayName: user.name,
    picture: user.picture ?? "",
    geminiApiKey: process.env.GEMINI_API_KEY ?? "",
    geminiModel: process.env.GEMINI_MODEL ?? "",
    openaiApiKey: process.env.OPENAI_API_KEY ?? "",
    openaiModel: process.env.OPENAI_MODEL ?? "",
    databaseUrl: process.env.DATABASE_URL ?? "",
    // Chat bridge config: without these two, the desktop instance's own
    // /api/chat/status always reports connected:false (its local backend
    // has no Supabase access), so Chat AI in the exe stays on the
    // "cầu nối chưa được kích hoạt" shell forever even though the bridge
    // itself is live on the web backend. The desktop instance is the
    // owner's own machine and already receives the database URL and R2
    // keys through this same payload; the Supabase pair belongs here too
    // so the exe's chat can reach the same Supabase the web app uses.
    supabaseUrl: SUPABASE_URL,
    supabaseServiceRoleKey: SUPABASE_SERVICE_ROLE_KEY,
    allowedEmails: process.env.ALLOWED_EMAILS ?? "",
    ttsVoiceName: process.env.TTS_VOICE_NAME ?? "",
    ttsSpeed: process.env.TTS_SPEED ?? "",
    edgeTtsMode: process.env.EDGE_TTS_MODE ?? "edge-first",
    channelName: process.env.CHANNEL_NAME ?? "",
    productSheetSyncUrl: process.env.PRODUCT_SHEET_SYNC_URL ?? "",
    productSheetSecret: process.env.PRODUCT_SHEET_SECRET ?? "",
    pexelsApiKey: process.env.PEXELS_API_KEY ?? "",
    pixabayApiKey: process.env.PIXABAY_API_KEY ?? "",
    // Needed so the desktop instance can actually fetch media that was
    // uploaded/created via the web app (stored in R2, not on this machine) —
    // without these, rendering a project with any web-uploaded asset fails
    // with "R2 is not configured" the moment the pipeline tries to download it.
    r2AccountId: process.env.R2_ACCOUNT_ID ?? "",
    r2AccessKeyId: process.env.R2_ACCESS_KEY_ID ?? "",
    r2SecretAccessKey: process.env.R2_SECRET_ACCESS_KEY ?? "",
    r2Bucket: process.env.R2_BUCKET ?? "",
    r2PublicBaseUrl: process.env.R2_PUBLIC_BASE_URL ?? "",
    // Without this, the desktop app's own triggerVercelShopRebuild() calls
    // (fired on every pin toggle / product create-update) are silent no-ops —
    // pinning or editing a product from the desktop app would never refresh
    // the static hukiai258.com site, only edits made through the deployed
    // Render web app itself would, which the desktop app was specifically
    // built to replace as the primary way products get managed.
    vercelShopDeployHookUrl: process.env.VERCEL_SHOP_DEPLOY_HOOK_URL ?? "",
    resendApiKey: process.env.RESEND_API_KEY ?? "",
    resendFrom: process.env.RESEND_FROM ?? "",
  };
}

async function handleDesktopProvisionConfig(req: IncomingMessage, res: ServerResponse, url: URL) {
  const user = requireUser(req, res);
  if (!user) return;
  // One fixed token per machine: the exe passes its stable machine id
  // plus a sha256 fingerprint of the token it already holds (never the
  // token itself), so re-connecting reuses/adopts that machine's row
  // instead of minting a new Neon row on every handshake. Merge first
  // so a token minted before a Render redeploy is found and reused.
  await mergeBridgeTablesFromPostgres({ force: true, tables: ["device_tokens", "devices"] })
    .catch((error) => console.error("Bridge merge failed:", error instanceof Error ? error.message : String(error)));
  sendJson(res, 200, {
    ...buildDesktopConfigPayload(user),
    deviceToken: getOrCreateDeviceToken(user.email, url.searchParams.get("deviceId"), url.searchParams.get("tokenFp")),
  });
}

/** Bearer-token-authenticated (not session-cookie): lets an already-connected
 *  desktop instance silently pull its latest config on its own, e.g. at
 *  every startup, with no browser/login interaction. The token is long,
 *  random, and only ever handed out once via the session-authenticated
 *  endpoint above — presenting it is equivalent to having completed that
 *  interactive handshake once already. */
async function handleDesktopSyncConfig(req: IncomingMessage, res: ServerResponse, token: string) {
  const email = await resolveDeviceTokenEmail(token);
  if (!email) {
    sendJson(res, 401, { error: "Invalid or unknown device token" });
    return;
  }
  const user = getUser(email);
  if (!user) {
    sendJson(res, 404, { error: "Account no longer exists" });
    return;
  }
  sendJson(res, 200, buildDesktopConfigPayload(user));
}

/* ---------- Desktop push channel ("đường truyền ngược") ----------
 * The desktop exe works on a local copy of the shared data: writes go
 * up to the Postgres mirror instantly, but results Muse produces
 * (products, scripts, request completions) used to come back only at
 * the exe's next boot restore or a manual "Request APP" press. This
 * channel removes the wait: the exe's local backend holds ONE outbound
 * SSE connection to this (production) backend, authenticated by the
 * same DEVICE_SYNC_TOKEN as config sync. Every successful bridge write
 * below calls emitDesktopDataChanged(), which pushes a content-free
 * "data-changed" event down that line within seconds; the desktop
 * backend reacts by merging the newest mirror rows locally and
 * re-emitting the event to its own page (see
 * handleDesktopEventsLocal), which refreshes its lists. No timers poll
 * for data anywhere — the only interval is a connection heartbeat, and
 * a dropped line reconnects with a catch-up merge, so worst case the
 * behaviour degrades to the old manual refresh, never to data loss. */
const desktopEventClients = new Map<string, Set<ServerResponse>>();
const localEventClients = new Set<ServerResponse>();

function emitDesktopDataChanged() {
  for (const clients of desktopEventClients.values()) {
    for (const res of clients) {
      try {
        res.write("event: data-changed\ndata: {}\n\n");
      } catch {
        // Dead socket — removed by its close handler.
      }
    }
  }
  // Pages served by THIS backend (the web app) get the same signal via
  // their local events stream, so a result Muse returns updates the
  // open web page in place too — not only the desktop exe.
  broadcastLocalDataChanged();
}

/** Read-state/badge refresh signal, separate from data-changed so
 *  pages update badges silently (no "Muse vừa trả kết quả" toast
 *  when the owner merely read a notification on another machine). */
function emitNotificationsChanged() {
  for (const clients of desktopEventClients.values()) {
    for (const res of clients) {
      try {
        res.write("event: notifications-changed\ndata: {}\n\n");
      } catch {
        // Dead socket — removed by its close handler.
      }
    }
  }
  for (const res of localEventClients) {
    try {
      res.write("event: notifications-changed\ndata: {}\n\n");
    } catch {
      // Dead socket — removed by its close handler.
    }
  }
}

function broadcastLocalDataChanged() {
  for (const res of localEventClients) {
    try {
      res.write("event: data-changed\ndata: {}\n\n");
    } catch {
      // Dead socket — removed by its close handler.
    }
  }
}

function openSseStream(req: IncomingMessage, res: ServerResponse, onClose: () => void) {
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.write("event: ready\ndata: {}\n\n");
  const heartbeat = setInterval(() => {
    try {
      res.write(": hb\n\n");
    } catch {
      // Dead socket — the close handler cleans up.
    }
  }, 25000);
  req.on("close", () => {
    clearInterval(heartbeat);
    onClose();
  });
}

/** Production side of the push channel: a desktop instance subscribes
 *  with its device token and holds the stream open. */
async function handleDesktopEvents(req: IncomingMessage, res: ServerResponse, token: string, reportsWrites: boolean) {
  const email = await resolveDeviceTokenEmail(token);
  if (!email) {
    sendJson(res, 401, { error: "Invalid or unknown device token" });
    return;
  }
  let clients = desktopEventClients.get(email);
  if (!clients) {
    clients = new Set();
    desktopEventClients.set(email, clients);
  }
  clients.add(res);
  sharedDataChanged = true; // it may have written while the line was down
  noteRemoteChange();
  if (!reportsWrites) silentDesktops.add(res);
  openSseStream(req, res, () => {
    silentDesktops.delete(res);
    clients.delete(res);
    if (!clients.size) desktopEventClients.delete(email);
  });
  if (reportsWrites) res.write("event: mirror-changed\ndata: {}\n\n");
  // Announce the current release on every (re)connect. A Render deploy
  // drops every line, so desktops reconnect and learn a new version
  // within seconds. Only version numbers — free text could contain an
  // event name older desktops substring-match on.
  const info = await readDesktopVersionFile().catch(() => null);
  if (info?.version) {
    try {
      res.write(`event: version\ndata: ${JSON.stringify({ version: info.version, minVersion: info.minVersion ?? null })}\n\n`);
    } catch {
      // Dead socket — removed by its close handler.
    }
  }
}

/** Desktop side, page-facing half: the app page inside the exe
 *  subscribes to its OWN local backend; events arrive here only after
 *  the local backend has merged the fresh rows, so a page refresh
 *  always reads data that is already local. */
async function handleDesktopEventsLocal(req: IncomingMessage, res: ServerResponse) {
  const user = requireUser(req, res);
  if (!user) return;
  localEventClients.add(res);
  openSseStream(req, res, () => {
    localEventClients.delete(res);
  });
}

let desktopEventsConsumerStarted = false;

/** Desktop side, backend half: hold the upstream line to production.
 *  Started once at boot; only runs on a local (non-production) instance
 *  that actually has a device token. Reconnects forever with a catch-up
 *  merge on every (re)connect. */
function startDesktopEventsConsumer() {
  if (desktopEventsConsumerStarted) return;
  desktopEventsConsumerStarted = true;
  const token = process.env.DEVICE_SYNC_TOKEN ?? "";
  if (IS_PRODUCTION || !token) return;
  const run = async () => {
    let backoffMs = 5_000;
    for (;;) {
      try {
        const resp = await fetch(`${PRODUCTION_BACKEND_URL}/api/desktop/events?reports=1&token=${encodeURIComponent(token)}`, {
          signal: AbortSignal.timeout(60 * 60 * 1000),
        });
        if (!resp.ok || !resp.body) throw new Error(`desktop events HTTP ${resp.status}`);
        backoffMs = 5_000; // healthy connection — reset reconnect backoff
        console.log("Desktop events: connected to production push channel.");
        await mergeBridgeTablesFromPostgres({ force: true }).catch((error) => console.error("Bridge merge failed:", error instanceof Error ? error.message : String(error)));
        broadcastLocalDataChanged();
        const reader = resp.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let webReports = false;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (webReports) webReportsHeardAt = Date.now();
          buffer += decoder.decode(value, { stream: true });
          let idx = buffer.indexOf("\n\n");
          while (idx >= 0) {
            const chunk = buffer.slice(0, idx);
            buffer = buffer.slice(idx + 2);
            if (chunk.includes("event: mirror-changed")) {
              webReports = true; // sent on connect too: this web server reports writes
              webReportsHeardAt = Date.now();
              noteRemoteChange();
            } else if (chunk.startsWith("event: version") || chunk.includes("\nevent: version")) {
              try {
                const dataLine = chunk.split("\n").find((line) => line.startsWith("data: "));
                const announced = JSON.parse(dataLine ? dataLine.slice(6) : "{}") as { version?: string; minVersion?: string | null };
                const current = await readDesktopVersionFile();
                if (announced.version && compareVersions(announced.version, current.version) > 0) {
                  console.log(`Desktop update: v${announced.version} available (running v${current.version}).`);
                  for (const res of localEventClients) {
                    try {
                      res.write("event: update-available\ndata: {}\n\n");
                    } catch {
                      // Dead socket — removed by its close handler.
                    }
                  }
                }
              } catch {
                // Malformed announcement — the page's own boot check still runs.
              }
            } else if (chunk.includes("event: data-changed")) {
              await mergeBridgeTablesFromPostgres({ force: true }).catch((error) => console.error("Bridge merge failed:", error instanceof Error ? error.message : String(error)));
              broadcastLocalDataChanged();
            } else if (chunk.includes("event: notifications-changed")) {
              await mergeBridgeTablesFromPostgres({ force: true, tables: ["notifications", "chat_read_markers"] }).catch((error) => console.error("Bridge merge failed:", error instanceof Error ? error.message : String(error)));
              for (const res of localEventClients) {
                try {
                  res.write("event: notifications-changed\ndata: {}\n\n");
                } catch {
                  // Dead socket — removed by its close handler.
                }
              }
            }
            idx = buffer.indexOf("\n\n");
          }
        }
      } catch (error) {
        // Line dropped (network, production restart, sleep) — reconnect
        // with backoff, but LOG it: a revoked/invalid device token used
        // to retry silently every 5s forever, indistinguishable from
        // "nothing changed" while pushes never arrived again.
        console.warn(
          `Desktop events: push channel disconnected (${error instanceof Error ? error.message : String(error)}), ` +
            `reconnecting in ${Math.round(backoffMs / 1000)}s.`,
        );
      }
      webReportsHeardAt = 0;
      await new Promise((resolve) => setTimeout(resolve, backoffMs));
      backoffMs = Math.min(backoffMs * 2, 120_000);
    }
  };
  void run();
}

/** Local-desktop-only: receives config pushed from an authenticated browser
 *  tab on the real web app (see DESKTOP_PROVISION_ALLOWED_ORIGINS), writes
 *  it to .env.local next to this install, then restarts itself so the new
 *  env actually takes effect. CORS-enabled for exactly those origins since
 *  the call is a genuine cross-origin request (production page -> localhost). */
async function handleDesktopReceiveConfig(req: IncomingMessage, res: ServerResponse) {
  const origin = req.headers.origin;
  if (origin && DESKTOP_PROVISION_ALLOWED_ORIGINS.has(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
  }
  if (IS_PRODUCTION) {
    sendJson(res, 403, { error: "Only available on the local desktop build" });
    return;
  }
  try {
    const body = (await readJsonBody(req)) as Record<string, unknown>;
    // Never overwrite a working local value with an empty string from the
    // server payload: if a server env var is ever missing/renamed, the
    // payload carries "" and a wholesale rewrite would silently kill
    // e.g. DATABASE_URL — mirroring off, no error anywhere. Empty means
    // "server has nothing to say", so keep what this machine already has.
    const existingEnv = new Map<string, string>();
    try {
      const text = await readFile(resolve(".env.local"), "utf8");
      for (const line of text.split(/\r?\n/)) {
        const eq = line.indexOf("=");
        if (eq > 0) existingEnv.set(line.slice(0, eq).trim(), line.slice(eq + 1));
      }
    } catch {
      // No existing .env.local — first connect, nothing to preserve.
    }
    const str = (key: string, envKey?: string) => {
      const value = typeof body[key] === "string" ? (body[key] as string) : "";
      if (value) return value;
      return envKey ? (existingEnv.get(envKey) ?? "") : "";
    };
    const lines = [
      "APP_ENV=development",
      "NODE_ENV=development",
      `API_PORT=${PORT}`,
      "ALLOW_DEV_LOGIN=true",
      `ALLOWED_EMAILS=${str("allowedEmails", "ALLOWED_EMAILS")}`,
      `APP_PUBLIC_URL=http://127.0.0.1:${PORT}`,
      `GEMINI_API_KEY=${str("geminiApiKey", "GEMINI_API_KEY")}`,
      `GEMINI_MODEL=${str("geminiModel", "GEMINI_MODEL") || "gemini-2.5-flash"}`,
      `OPENAI_API_KEY=${str("openaiApiKey", "OPENAI_API_KEY")}`,
      `OPENAI_MODEL=${str("openaiModel", "OPENAI_MODEL") || "gpt-4o-mini"}`,
      `DATABASE_URL=${str("databaseUrl", "DATABASE_URL")}`,
      `SUPABASE_URL=${str("supabaseUrl", "SUPABASE_URL")}`,
      `SUPABASE_SERVICE_ROLE_KEY=${str("supabaseServiceRoleKey", "SUPABASE_SERVICE_ROLE_KEY")}`,
      `EDGE_TTS_MODE=${str("edgeTtsMode", "EDGE_TTS_MODE") || "edge-first"}`,
      `TTS_VOICE_NAME=${str("ttsVoiceName", "TTS_VOICE_NAME")}`,
      `TTS_SPEED=${str("ttsSpeed", "TTS_SPEED")}`,
      `CHANNEL_NAME=${str("channelName", "CHANNEL_NAME")}`,
      `PRODUCT_SHEET_SYNC_URL=${str("productSheetSyncUrl", "PRODUCT_SHEET_SYNC_URL")}`,
      `PRODUCT_SHEET_SECRET=${str("productSheetSecret", "PRODUCT_SHEET_SECRET")}`,
      `R2_ACCOUNT_ID=${str("r2AccountId", "R2_ACCOUNT_ID")}`,
      `R2_ACCESS_KEY_ID=${str("r2AccessKeyId", "R2_ACCESS_KEY_ID")}`,
      `R2_SECRET_ACCESS_KEY=${str("r2SecretAccessKey", "R2_SECRET_ACCESS_KEY")}`,
      `R2_BUCKET=${str("r2Bucket", "R2_BUCKET")}`,
      `R2_PUBLIC_BASE_URL=${str("r2PublicBaseUrl", "R2_PUBLIC_BASE_URL")}`,
      `PEXELS_API_KEY=${str("pexelsApiKey", "PEXELS_API_KEY")}`,
      `PIXABAY_API_KEY=${str("pixabayApiKey", "PIXABAY_API_KEY")}`,
      `VERCEL_SHOP_DEPLOY_HOOK_URL=${str("vercelShopDeployHookUrl", "VERCEL_SHOP_DEPLOY_HOOK_URL")}`,
      `DEVICE_SYNC_TOKEN=${str("deviceToken")}`,
      // This machine's identity for multi-PC task visibility; set once
      // from the hostname, preserved across config refreshes.
      `DEVICE_NAME=${existingEnv.get("DEVICE_NAME") || os.hostname()}`,
      "",
    ].join("\n");
    // Atomic replace with backup: a crash/power loss mid-write must not
    // leave a truncated .env.local (config loss = silent sync death).
    const envPath = resolve(".env.local");
    if (existsSync(envPath)) await copyFile(envPath, `${envPath}.bak`).catch(() => {});
    await writeFile(`${envPath}.tmp`, lines, "utf8");
    await rename(`${envPath}.tmp`, envPath);

    // Seed the real display name/picture now, before the restart — otherwise
    // the first dev-login would fall back to the email-prefix placeholder.
    const email = str("email");
    if (email) {
      upsertUser({ email, name: str("displayName") || email.split("@")[0], picture: str("picture") || null, provider: "dev" });
    }

    sendJson(res, 200, { ok: true });

    setTimeout(() => {
      const distEntry = resolve("dist", "api.js");
      spawn(process.execPath, [distEntry], { cwd: resolve("."), detached: true, stdio: "ignore", windowsHide: true }).unref();
      process.exit(0);
    }, 1000);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    sendJson(res, 500, { error: message });
  }
}

/** Local-desktop-only: pulls the latest data down from the Postgres mirror
 *  into the local SQLite DB on demand (projects created on the web, etc.)
 *  without touching .env.local or restarting the process — unlike
 *  handleDesktopReceiveConfig, no config/account actually changed here, so
 *  a full reconnect handshake + restart was never actually necessary just
 *  to see new data appear. */
async function handleDesktopRefreshData(req: IncomingMessage, res: ServerResponse) {
  if (IS_PRODUCTION) {
    sendJson(res, 403, { error: "Only available on the local desktop build" });
    return;
  }
  try {
    await loadPostgresIntoSqlite();
    sendJson(res, 200, { ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    sendJson(res, 500, { error: message });
  }
}

async function handleRequest(req: IncomingMessage, res: ServerResponse) {
  try {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
    if (IS_PRODUCTION) {
      const socket = req.socket, before = socket.bytesWritten;
      res.once("close", () => addTraffic(trafficKindOf(url.pathname, url.hostname.toLowerCase()), socket.bytesWritten - before));
    }

    // Public legal pages (no auth): TikTok app review requires
    // verified Terms/Privacy URLs; app footer links here too.
    if (req.method === "GET" && (url.pathname === "/terms" || url.pathname === "/terms/")) {
      sendHtml(res, 200, termsPageHtml());
      return;
    }
    if (req.method === "GET" && (url.pathname === "/privacy" || url.pathname === "/privacy/")) {
      sendHtml(res, 200, privacyPageHtml());
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/system/perf") {
      handleSystemPerf(res);
      return;
    }

    if (req.method === "GET" && url.pathname === "/health") {
      // Sync state is part of health: a backend that answers HTTP while
      // its Postgres mirroring/merge is broken must not look "ok" — that
      // invisibility is what hid the 2026-12-07 missing-commands outage.
      sendJson(res, 200, { ok: true, pgWrite: getPgWriteHealth(), bridgeMerge: getBridgeMergeHealth() });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/desktop/tiktok-refresh") {
      await handleDesktopTikTokRefresh(req, res);
      return;
    }
    if ((req.method === "GET" || req.method === "PUT") && url.pathname === "/api/desktop/shop-settings") {
      await handleDesktopShopSettings(req, res);
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/desktop/storage-servers") {
      await handleDesktopStorageServers(req, res);
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/desktop/machine-id") {
      const user = requireUser(req, res);
      if (!user) return;
      const currentToken = process.env.DEVICE_SYNC_TOKEN ?? "";
      sendJson(res, 200, {
        ok: true,
        machineId: stableMachineId(),
        hostname: os.hostname(),
        // Fingerprint only — lets the server adopt this machine's
        // existing legacy token row on re-provision without the token
        // value ever travelling through the browser page.
        tokenFingerprint: currentToken ? createHash("sha256").update(currentToken).digest("hex") : null,
      });
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/desktop/version") {
      await handleDesktopVersion(req, res);
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/desktop/update-status") {
      await handleDesktopUpdateStatus(req, res);
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/desktop/self-update") {
      await handleDesktopSelfUpdate(req, res);
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/desktop/provision-config") {
      await handleDesktopProvisionConfig(req, res, url);
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/desktop/sync-config") {
      const token = url.searchParams.get("token") ?? "";
      await handleDesktopSyncConfig(req, res, token);
      return;
    }

    if ((req.method === "POST" && url.pathname === "/api/desktop/changed") || (req.method === "GET" && url.pathname === "/api/desktop/agents-seen")) {
      await handleDesktopSignal(req, res);
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/desktop/events") {
      const token = url.searchParams.get("token") ?? "";
      await handleDesktopEvents(req, res, token, url.searchParams.get("reports") === "1");
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/desktop/events-local") {
      await handleDesktopEventsLocal(req, res);
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/desktop/refresh-data") {
      await handleDesktopRefreshData(req, res);
      return;
    }

    if (url.pathname === "/api/desktop/receive-config") {
      if (req.method === "OPTIONS") {
        const origin = req.headers.origin;
        if (origin && DESKTOP_PROVISION_ALLOWED_ORIGINS.has(origin)) {
          res.setHeader("Access-Control-Allow-Origin", origin);
          res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
          res.setHeader("Access-Control-Allow-Headers", "Content-Type");
        }
        res.writeHead(204);
        res.end();
        return;
      }
      if (req.method === "POST") {
        await handleDesktopReceiveConfig(req, res);
        return;
      }
    }

    if (req.method === "GET" && url.pathname === "/api/me") {
      const user = currentUser(req);
      sendJson(res, 200, {
        authenticated: Boolean(user),
        user,
        googleConfigured: Boolean(GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET),
        devLoginEnabled: process.env.ALLOW_DEV_LOGIN === "true" || ALLOW_PUBLIC_ACCESS,
        privateAccessEnabled: ALLOWED_EMAILS.length > 0,
        privateAccessRequired: IS_PRODUCTION,
        webRenderDisabled: DISABLE_WEB_RENDER,
        desktopDownloadUrl: DESKTOP_DOWNLOAD_URL,
      });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/system/status") {
      const user = requireUser(req, res);
      if (!user) return;
      sendJson(res, 200, {
        ok: true,
        appEnv: APP_ENV,
        googleConfigured: Boolean(GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET),
        privateAccessEnabled: ALLOWED_EMAILS.length > 0,
        geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
        r2Configured: isR2Configured(),
        databaseConfigured: Boolean(process.env.DATABASE_URL),
        ffmpegBin: FFMPEG_BIN,
        ttsProvider: process.env.TTS_PROVIDER || "edge",
      });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/auth/google/start") {
      await handleGoogleStart(req, res);
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/auth/google/drive") {
      await handleGoogleStart(req, res, { prompt: "consent" });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/auth/google/callback") {
      await handleGoogleCallback(req, res, url);
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/auth/handoff") {
      await handleAuthHandoff(req, res);
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/auth/dev-login") {
      await handleDevLogin(req, res);
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/auth/local/accounts") {
      await handleListLocalAccounts(req, res);
      return;
    }

    // Legacy GET (older cached frontend/exe): never enumerate accounts.
    if (req.method === "GET" && url.pathname === "/api/auth/local/accounts") {
      sendJson(res, 200, { ok: true, accounts: [] });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/auth/local/delete-account") {
      await handleDeleteLocalAccount(req, res);
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/auth/local/setup-password") {
      await handleSetupLocalPassword(req, res);
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/auth/local/setup-totp") {
      await handleStartLocalTotpSetup(req, res);
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/auth/local/confirm-totp") {
      await handleConfirmLocalTotp(req, res);
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/auth/local/login-password") {
      await handleLocalLoginPassword(req, res);
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/auth/local/send-email-code") {
      await handleSendLoginEmailCode(req, res);
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/auth/local/login-email-code") {
      await handleVerifyLoginEmailCode(req, res);
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/auth/local/forgot-password") {
      await handleSendLoginEmailCode(req, res, "reset");
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/auth/local/verify-reset-code") {
      await handleVerifyLoginEmailCode(req, res, "reset");
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/auth/local/change-password") {
      await handleChangePassword(req, res);
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/auth/local/login-totp") {
      await handleLocalLoginTotp(req, res);
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/auth/logout") {
      const sessionId = cookies(req)[SESSION_COOKIE];
      if (sessionId) deleteSession(sessionId);
      clearCookie(res, SESSION_COOKIE);
      sendJson(res, 200, { ok: true });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/voices") {
      const effectiveVoices = getEffectiveVoiceOptions();
      const preferredDefault = effectiveVoices.find((voice) => voice.id === DEFAULT_VOICE_ID && voice.status === "ready");
      sendJson(res, 200, {
        voices: effectiveVoices,
        defaultVoice: (preferredDefault ?? effectiveVoices[0]).id,
        defaultSpeed: 1,
        readyProviders: ["edge"],
      });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/voices/preview") {
      const user = requireUser(req, res);
      if (!user) return;
      const body = await readJsonBody(req);
      const voiceId = String((body as { voiceId?: unknown }).voiceId || "");
      const voice = getEffectiveVoiceOptions().find((item) => item.id === voiceId);
      if (!voice) {
        sendJson(res, 404, { error: "Voice not found" });
        return;
      }
      if (voice.status !== "ready") {
        sendJson(res, 400, { error: `Giọng "${voice.label}" cần cấu hình server riêng (${voice.source}), chưa preview được.` });
        return;
      }
      const rawText = typeof (body as { text?: unknown }).text === "string" ? (body as { text: string }).text : "";
      const text = (rawText.trim() || "Xin chào, chào mừng bạn đến với AI Video Studio.").slice(0, 220);
      const speed = Math.min(2, Math.max(0.5, Number((body as { speed?: unknown }).speed) || 1));
      // Cached by (voice, speed, text) — the common case is the same default
      // demo phrase at speed 1 for a given voice, so after the first request
      // ever made for that combo, every later preview is instant instead of
      // re-running TTS from scratch each click.
      const previewDir = resolve("storage", "voice-previews");
      await mkdir(previewDir, { recursive: true });
      const textHash = createHash("sha1").update(text).digest("hex").slice(0, 16);
      const previewPath = join(previewDir, `${voice.id}-${speed}-${textHash}.mp3`);
      try {
        if (!existsSync(previewPath)) {
          const client = createTtsClient(loadConfig(), { provider: voice.provider, voiceName: voice.runtimeVoiceName, speed, normalizeSpeech: getUserSettings(user.email).speech_normalize !== 0 });
          await client.generate(text, previewPath);
        }
        const audioBuffer = await readFile(previewPath);
        res.writeHead(200, {
          "Content-Type": "audio/mpeg",
          "Content-Length": String(audioBuffer.length),
          "Cache-Control": "private, max-age=86400",
        });
        res.end(audioBuffer);
      } catch (error) {
        sendJson(res, 502, { error: `Tạo preview thất bại: ${error instanceof Error ? error.message : String(error)}` });
      }
      return;
    }

    // Standalone text-to-voice: generate a full MP3 from any pasted text,
    // completely independent of a project's scenes/script — for when the
    // user has an outside script they want voiced without wiring it into
    // the scene-based pipeline at all. Unlike /api/voices/preview (capped
    // at 220 chars, meant for a quick demo snippet), this takes the full
    // text up to a generous cap and always returns the complete audio.
    if (req.method === "POST" && url.pathname === "/api/voices/generate-adhoc") {
      const user = requireUser(req, res);
      if (!user) return;
      const body = await readJsonBody(req);
      const voiceId = String((body as { voiceId?: unknown }).voiceId || "");
      const voice = getEffectiveVoiceOptions().find((item) => item.id === voiceId);
      if (!voice) {
        sendJson(res, 404, { error: "Voice not found" });
        return;
      }
      if (voice.status !== "ready") {
        sendJson(res, 400, { error: `Giọng "${voice.label}" cần cấu hình server riêng (${voice.source}), chưa tạo được.` });
        return;
      }
      const rawText = typeof (body as { text?: unknown }).text === "string" ? (body as { text: string }).text : "";
      const text = rawText.trim().slice(0, 8000);
      if (!text) {
        sendJson(res, 400, { error: "Chưa có văn bản để tạo giọng đọc." });
        return;
      }
      const speed = Math.min(2, Math.max(0.5, Number((body as { speed?: unknown }).speed) || 1));
      const adhocDir = resolve("storage", "voice-adhoc");
      await mkdir(adhocDir, { recursive: true });
      // Temp-storage hygiene (owner's rule: generated voices are not kept
      // on the server — download them or push them to Drive, otherwise
      // they are cleared): opportunistically remove adhoc files older
      // than 24h on each call.
      try {
        const cutoff = Date.now() - 24 * 60 * 60 * 1000;
        for (const name of await readdir(adhocDir)) {
          const p = join(adhocDir, name);
          const s = await stat(p).catch(() => null);
          if (s && s.mtimeMs < cutoff) await rm(p, { force: true }).catch(() => {});
        }
      } catch { /* best-effort sweep */ }
      const textHash = createHash("sha1").update(`${voice.id}:${speed}:${text}`).digest("hex").slice(0, 16);
      const outPath = join(adhocDir, `${textHash}.mp3`);
      try {
        if (!existsSync(outPath)) {
          const client = createTtsClient(loadConfig(), { provider: voice.provider, voiceName: voice.runtimeVoiceName, speed, normalizeSpeech: getUserSettings(user.email).speech_normalize !== 0 });
          await client.generate(text, outPath);
        }
        const audioBuffer = await readFile(outPath);
        res.writeHead(200, {
          "Content-Type": "audio/mpeg",
          "Content-Length": String(audioBuffer.length),
          "Content-Disposition": `attachment; filename="voice-${textHash}.mp3"`,
          "Cache-Control": "private, max-age=86400",
        });
        res.end(audioBuffer);
      } catch (error) {
        sendJson(res, 502, { error: `Tạo giọng đọc thất bại: ${error instanceof Error ? error.message : String(error)}` });
      }
      return;
    }

    // Push a standalone generated voice (the same cache file
    // /api/voices/generate-adhoc produces) to the user's Google Drive,
    // then delete the local temp copy — generated voices are not kept on
    // the server: download them or push them to Drive, otherwise they
    // expire via the 24h sweep in generate-adhoc.
    if (req.method === "POST" && url.pathname === "/api/voices/adhoc-drive-upload") {
      const user = requireUser(req, res);
      if (!user) return;
      const body = await readJsonBody(req);
      const voiceId = String((body as { voiceId?: unknown }).voiceId || "");
      const voice = getEffectiveVoiceOptions().find((item) => item.id === voiceId);
      if (!voice) {
        sendJson(res, 404, { error: "Voice not found" });
        return;
      }
      const rawText = typeof (body as { text?: unknown }).text === "string" ? (body as { text: string }).text : "";
      const text = rawText.trim().slice(0, 8000);
      if (!text) {
        sendJson(res, 400, { error: "Chưa có văn bản để tạo giọng đọc." });
        return;
      }
      const speed = Math.min(2, Math.max(0.5, Number((body as { speed?: unknown }).speed) || 1));
      const refreshToken = await getGoogleRefreshTokenLive(user.email);
      if (!refreshToken) {
        sendJson(res, 401, { error: "Chưa kết nối Google Drive. Vào Cài đặt → Kết nối Google Drive trước.", code: "DRIVE_NOT_CONNECTED" });
        return;
      }
      const adhocDir = resolve("storage", "voice-adhoc");
      await mkdir(adhocDir, { recursive: true });
      const textHash = createHash("sha1").update(`${voice.id}:${speed}:${text}`).digest("hex").slice(0, 16);
      const outPath = join(adhocDir, `${textHash}.mp3`);
      try {
        if (!existsSync(outPath)) {
          const client = createTtsClient(loadConfig(), { provider: voice.provider, voiceName: voice.runtimeVoiceName, speed, normalizeSpeech: getUserSettings(user.email).speech_normalize !== 0 });
          await client.generate(text, outPath);
        }
        const accessToken = await getDriveAccessToken(refreshToken);
        const folderId = await ensureDriveFolder(accessToken, user.email);
        const uploaded = await uploadFileToDrive(accessToken, folderId, outPath, `voice-${voice.id}-${textHash}.mp3`);
        // Local temp copy has served its purpose — clear it (owner's rule).
        await rm(outPath, { force: true }).catch(() => {});
        sendJson(res, 200, { ok: true, driveFileId: uploaded.id, driveLink: uploaded.webViewLink });
      } catch (error) {
        sendJson(res, 502, { error: `Đẩy voice lên Drive thất bại: ${error instanceof Error ? error.message : String(error)}` });
      }
      return;
    }

    // Job-based variant of generate-adhoc with real progress (see
    // adhocVoiceJobs above). The finished file lands at the exact same
    // cache path generate-adhoc uses, so the Drive upload reuses it.
    if (req.method === "POST" && url.pathname === "/api/voices/generate-adhoc/start") {
      const user = requireUser(req, res);
      if (!user) return;
      const body = await readJsonBody(req);
      const voiceId = String((body as { voiceId?: unknown }).voiceId || "");
      const voice = getEffectiveVoiceOptions().find((item) => item.id === voiceId);
      if (!voice) {
        sendJson(res, 404, { error: "Voice not found" });
        return;
      }
      if (voice.status !== "ready") {
        sendJson(res, 400, { error: `Giọng "${voice.label}" cần cấu hình server riêng (${voice.source}), chưa tạo được.` });
        return;
      }
      const rawText = typeof (body as { text?: unknown }).text === "string" ? (body as { text: string }).text : "";
      const text = rawText.trim().slice(0, 8000);
      if (!text) {
        sendJson(res, 400, { error: "Chưa có văn bản để tạo giọng đọc." });
        return;
      }
      const speed = Math.min(2, Math.max(0.5, Number((body as { speed?: unknown }).speed) || 1));
      const adhocDir = resolve("storage", "voice-adhoc");
      await mkdir(adhocDir, { recursive: true });
      const textHash = createHash("sha1").update(`${voice.id}:${speed}:${text}`).digest("hex").slice(0, 16);
      const outPath = join(adhocDir, `${textHash}.mp3`);
      // Reconnect: if this exact content is already being generated
      // (e.g. the owner closed the tab mid-generation and came back),
      // hand back the running job instead of starting a duplicate — the
      // UI resumes polling it, so the live % and the Cancel button keep
      // working across page exits.
      for (const existing of adhocVoiceJobs.values()) {
        if (existing.outPath === outPath && existing.status === "running") {
          sendJson(res, 200, { jobId: existing.id, status: existing.status, progress: existing.progress });
          return;
        }
      }
      const jobId = createHash("sha1").update(`${textHash}:${Date.now()}`).digest("hex").slice(0, 12);
      const job: AdhocVoiceJob = { id: jobId, status: "running", progress: 0, outPath, createdAt: Date.now() };
      adhocVoiceJobs.set(jobId, job);
      for (const [id, j] of adhocVoiceJobs) {
        if (Date.now() - j.createdAt > 60 * 60 * 1000) adhocVoiceJobs.delete(id);
      }
      if (existsSync(outPath)) {
        job.status = "done";
        job.progress = 100;
        sendJson(res, 200, { jobId, status: job.status, progress: 100 });
        return;
      }
      void (async () => {
        try {
          const chunks = splitTextForProgress(text);
          const client = createTtsClient(loadConfig(), { provider: voice.provider, voiceName: voice.runtimeVoiceName, speed, normalizeSpeech: getUserSettings(user.email).speech_normalize !== 0 });
          if (chunks.length <= 1) {
            await client.generate(text, outPath);
          } else {
            const partsDir = join(adhocDir, `parts-${textHash}`);
            await mkdir(partsDir, { recursive: true });
            const partPaths: string[] = [];
            for (let i = 0; i < chunks.length; i++) {
              const partPath = join(partsDir, `part-${String(i).padStart(3, "0")}.mp3`);
              if (!existsSync(partPath)) await client.generate(chunks[i], partPath);
              partPaths.push(partPath);
              job.progress = Math.min(95, Math.round(((i + 1) / chunks.length) * 95));
              // Cancel takes effect between chunks; finished parts stay
              // cached on disk, so a later identical request resumes
              // from them instead of starting over.
              if (job.status === "cancelled") return;
            }
            const listPath = join(partsDir, "concat.txt");
            await writeFile(listPath, partPaths.map((pp) => `file '${pp.replace(/'/g, "'\\''")}'`).join("\n"), "utf-8");
            await runProcess(FFMPEG_BIN, ["-y", "-f", "concat", "-safe", "0", "-i", listPath, "-c:a", "libmp3lame", "-q:a", "4", outPath]);
            await rm(partsDir, { recursive: true, force: true }).catch(() => {});
          }
          if (job.status === "cancelled") return;
          job.progress = 100;
          job.status = "done";
        } catch (error) {
          job.status = "error";
          job.error = error instanceof Error ? error.message : String(error);
        }
      })();
      sendJson(res, 200, { jobId, status: job.status, progress: 0 });
      return;
    }

    const adhocStatusMatch = url.pathname.match(/^\/api\/voices\/generate-adhoc\/status\/([\w-]+)$/);
    if (req.method === "GET" && adhocStatusMatch) {
      const user = requireUser(req, res);
      if (!user) return;
      const job = adhocVoiceJobs.get(adhocStatusMatch[1]);
      if (!job) {
        sendJson(res, 404, { error: "Job not found" });
        return;
      }
      sendJson(res, 200, { status: job.status, progress: job.progress, error: job.error });
      return;
    }

    const adhocCancelMatch = url.pathname.match(/^\/api\/voices\/generate-adhoc\/cancel\/([\w-]+)$/);
    if (req.method === "POST" && adhocCancelMatch) {
      const user = requireUser(req, res);
      if (!user) return;
      const job = adhocVoiceJobs.get(adhocCancelMatch[1]);
      if (!job) {
        sendJson(res, 404, { error: "Job not found" });
        return;
      }
      if (job.status === "running") job.status = "cancelled";
      sendJson(res, 200, { ok: true, status: job.status });
      return;
    }

    const adhocResultMatch = url.pathname.match(/^\/api\/voices\/generate-adhoc\/result\/([\w-]+)$/);
    if (req.method === "GET" && adhocResultMatch) {
      const user = requireUser(req, res);
      if (!user) return;
      const job = adhocVoiceJobs.get(adhocResultMatch[1]);
      if (!job) {
        sendJson(res, 404, { error: "Job not found" });
        return;
      }
      if (job.status !== "done" || !existsSync(job.outPath)) {
        sendJson(res, 409, { error: "Voice chưa tạo xong." });
        return;
      }
      const audioBuffer = await readFile(job.outPath);
      res.writeHead(200, {
        "Content-Type": "audio/mpeg",
        "Content-Length": String(audioBuffer.length),
        "Content-Disposition": `attachment; filename="voice-${job.id}.mp3"`,
        "Cache-Control": "private, max-age=86400",
      });
      res.end(audioBuffer);
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/templates") {
      const user = requireUser(req, res);
      if (!user) return;
      sendJson(res, 200, { templates: TEMPLATE_PRESETS });
      return;
    }

    // Piper voice model files (.onnx + .onnx.json) — shared, non-user-owned
    // assets bundled once in R2 so a fresh install can download them lazily
    // instead of bloating the installer with ~2GB of model weights. No
    // login required: this runs during first-run setup, before any session
    // exists, and these are public voice models, not anyone's private data.
    // The filename is checked against the real catalog so this can't be
    // used to read arbitrary R2 keys.
    if (req.method === "GET" && url.pathname === "/api/voices/piper-asset") {
      const file = url.searchParams.get("file") ?? "";
      const knownNames = new Set(VOICE_OPTIONS.filter((v) => v.provider === "piper").map((v) => v.name));
      const base = file.replace(/\.onnx(\.json)?$/, "");
      if (!file || !knownNames.has(base) || !/^[\w.-]+$/.test(file)) {
        sendJson(res, 400, { error: "Unknown voice asset" });
        return;
      }
      const signed = await signedR2Url(r2Uri(`piper-voices/${file}`), 900);
      res.writeHead(302, { Location: signed, "Cache-Control": "private, max-age=0, no-store" });
      res.end();
      return;
    }

    if ((req.method === "GET" || req.method === "HEAD") && url.pathname === "/api/files") {
      const user = requireUser(req, res);
      if (!user) return;
      const path = url.searchParams.get("path");
      if (!path) {
        sendJson(res, 400, { error: "Missing path" });
        return;
      }
      // ?download=1 forces a real download (Content-Disposition:
      // attachment) instead of the browser opening the image/video
      // inline — the download attribute alone is ignored cross-origin
      // after the R2 redirect. Optional &name= sets the saved filename.
      const wantDownload = url.searchParams.get("download") === "1";
      const rawName = (url.searchParams.get("name") || "").replace(/[\\/:*?"<>|\r\n]/g, "").trim().slice(0, 180);
      const downloadName = wantDownload ? (rawName || path.split(/[\\/]/).pop() || "file") : undefined;
      if (isR2Path(path)) {
        if (!isUserFile(user.email, path)) {
          sendJson(res, 403, { error: "File does not belong to the current user" });
          return;
        }
        // Desktop only: every render writes locally before uploading to R2
        // (see publishResultPaths) — if that local copy is still on disk,
        // serve it directly instead of redirecting playback out to R2 over
        // the network. Real-time streaming from R2 was showing up as
        // dropped/garbled audio at whatever point network latency hit
        // during playback — a plain local disk read has no such risk.
        // Falls through to the R2 redirect on web (no reliable local disk)
        // or if the local copy is missing.
        if (!IS_PRODUCTION) {
          const asset = getAssetByFilePath(path);
          if (asset?.local_path) {
            const localExists = await stat(asset.local_path).then((info) => info.isFile()).catch(() => false);
            if (localExists) {
              await sendFileByPath(req, res, asset.local_path, req.method === "HEAD", [], downloadName);
              return;
            }
          }
        }
        const url = await signedR2Url(path, 900, downloadName);
        res.writeHead(302, { Location: url, "Cache-Control": "private, max-age=0, no-store" });
        res.end();
        return;
      }
      const shipped = libraryFile(path);
      const resolvedPath = shipped || resolve(path);
      if (!isUserFile(user.email, shipped ? path : resolvedPath) && !isOwnStabFile(user.email, resolvedPath)) {
        sendJson(res, 403, { error: "File does not belong to the current user" });
        return;
      }
      const settings = getUserSettings(user.email);
      const extraRoots = [...(settings.save_root ? [settings.save_root] : []), ...(shipped ? [resolve(PUBLIC_DIR, "assets")] : [])];
      await sendFileByPath(req, res, resolvedPath, req.method === "HEAD", extraRoots, downloadName);
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/files/open-folder") {
      const user = requireUser(req, res);
      if (!user) return;
      const body = await readJsonBody(req);
      const path = (body as { path?: string }).path;
      if (!path) {
        sendJson(res, 400, { error: "Missing path" });
        return;
      }
      const resolvedPath = resolve(path);
      if (!isUserFile(user.email, resolvedPath)) {
        sendJson(res, 403, { error: "File does not belong to the current user" });
        return;
      }
      const info = await stat(resolvedPath).catch(() => null);
      const folder = info?.isDirectory() ? resolvedPath : resolvedPath.replace(/[\\/][^\\/]+$/, "");
      if (process.platform === "win32") {
        spawn("explorer.exe", [folder], { detached: true, stdio: "ignore" }).unref();
        sendJson(res, 200, { ok: true, opened: folder, mode: "local-desktop" });
        return;
      }
      sendJson(res, 409, { error: "Open folder is only available on local Windows desktop mode", folder });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/stats") {
      const user = requireUser(req, res);
      if (!user) return;
      const stats = getStats(user.email);
      const settings = getUserSettings(user.email);
      const storagePaths = [...new Set(listUserStoragePaths(user.email).map((pathname) => resolve(pathname)))];
      const storageBytes = (await Promise.all(storagePaths.map((pathname) => folderSize(pathname)))).reduce((sum, bytes) => sum + bytes, 0);
      const localDisk = getLocalDiskInfo();
      sendJson(res, 200, {
        ...stats,
        credits: settings.credits,
        storage: {
          usedBytes: storageBytes,
          quotaBytes: settings.storage_quota_bytes || STORAGE_QUOTA_BYTES,
          usedHuman: humanBytes(storageBytes),
          quotaHuman: humanBytes(settings.storage_quota_bytes || STORAGE_QUOTA_BYTES),
          percent: settings.storage_quota_bytes > 0 ? Math.round((storageBytes / settings.storage_quota_bytes) * 1000) / 10 : 0,
          measuredPaths: storagePaths.length,
        },
        // Only present on the desktop build — shows the app's own footprint
        // against how much free space is actually left on this machine's
        // drive, distinct from the "storage" field above (which is a
        // per-account quota, same field either way, just mislabeled "server"
        // even when it's really measuring local disk on the desktop build).
        localDisk: localDisk && {
          appUsedBytes: storageBytes,
          appUsedHuman: humanBytes(storageBytes),
          freeBytes: localDisk.freeBytes,
          freeHuman: humanBytes(localDisk.freeBytes),
          totalBytes: localDisk.totalBytes,
          totalHuman: humanBytes(localDisk.totalBytes),
        },
      });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/settings") {
      const user = requireUser(req, res);
      if (!user) return;
      // Account settings are shared: pull newest from Postgres first so
      // exe never shows stale local defaults (old black theme) when the
      // owner set theme/colors on web/another machine.
      await mergeBridgeTablesFromPostgres({ tables: ["user_settings", "devices"] }).catch((e)=>console.error("Bridge merge failed:", e instanceof Error?e.message:String(e)));
      const settings = getUserSettings(user.email);
      // Surface the effective Bộ quy tắc even before the owner saves an
      // edit, so the settings UI never shows an empty box for a rule set
      // that script generation is in fact already applying.
      sendJson(res, 200, {
        settings: {
          ...settings,
          ...(settings.product_rules?.trim() ? {} : { product_rules: DEFAULT_PRODUCT_RULES, product_rules_is_default: true }),
          story_rules: settings.story_rules?.trim() || DEFAULT_STORY_RULES,
          story_rules_default: DEFAULT_STORY_RULES,
          locked_rules: [...LOCKED_SCENE_RULES, `5. (Story) ${STORY_MOTION_RULE}`],
          image_styles: IMAGE_STYLES.map(({ id, name, note, coloured }) => ({ id, name, note, coloured })),
        },
      });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/storage/usage") {
      await handleStorageUsage(req, res);
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/local-maker") {
      if (!requireUser(req, res)) return;
      const web = IS_PRODUCTION || DISABLE_WEB_RENDER;
      sendJson(res, 200, web ? { web } : { web, ...(await checkLocalMaker()) });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/storage/servers") {
      await handleServersUsage(req, res);
      return;
    }

    if (url.pathname === "/api/storage/neon-api" && (req.method === "GET" || req.method === "POST")) {
      await handleNeonApi(req, res);
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/storage/sync-log") {
      await handleSyncLog(req, res);
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/storage/supabase") {
      await handleSupabaseStorageUsage(req, res);
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/storage/sweep") {
      await handleStorageSweep(req, res);
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/storage/mark-saved") {
      await handleStorageMarkSaved(req, res);
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/chat/status") {
      await handleChatStatus(req, res);
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/chat/threads") {
      await handleChatListThreads(req, res);
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/chat/threads") {
      await handleChatCreateThread(req, res);
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/chat/messages") {
      await handleChatListMessages(req, res);
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/chat/messages") {
      await handleChatPostMessage(req, res);
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/chat/threads/rename") {
      await handleChatRenameThread(req, res);
      return;
    }

    if (url.pathname === "/api/chat/files" || url.pathname === "/api/chat/files/delete") {
      await handleChatFiles(req, res, url);
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/chat/threads/delete") {
      await handleChatDeleteThread(req, res);
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/chat/heartbeat") {
      await handleChatHeartbeat(req, res);
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/chat/bridge-token") {
      await handleChatBridgeTokenGet(req, res);
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/chat/bridge-token/regenerate") {
      await handleChatBridgeTokenRegenerate(req, res);
      return;
    }

    const bridgeProject = url.pathname.match(/^\/api\/bridge\/projects\/([^/]+)/);
    if (bridgeProject && projectTrashOf(getProject(bridgeProject[1]))) {
      if (!(await requireBridgeToken(req, res))) return;
      if (projectTrashOf(getProject(bridgeProject[1]))) {
        sendJson(res, 410, { error: "Chủ đã xóa dự án này. Dừng việc, không nộp thêm; đóng lệnh đang giữ nếu còn." });
        return;
      }
    }

    if (req.method === "GET" && url.pathname === "/api/bridge/signal") {
      await handleBridgeSignal(req, res);
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/bridge/inbox") {
      await handleBridgeInbox(req, res);
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/bridge/threads") {
      await handleBridgeThreads(req, res);
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/bridge/history") {
      await handleBridgeHistory(req, res);
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/bridge/reply") {
      await handleBridgeReply(req, res);
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/bridge/chat-file") {
      await handleBridgeChatFile(req, res, url);
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/bridge/status") {
      await handleBridgeStatus(req, res);
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/bridge/hello") {
      await handleBridgeHello(req, res);
      return;
    }
    const agentsMatch = url.pathname.match(/^\/api\/agents(?:\/(agt_[A-Za-z0-9_]+)(?:\/(token))?)?$/);
    if (agentsMatch && (agentsMatch[2] ? ["GET", "POST"] : agentsMatch[1] ? ["POST", "DELETE"] : ["GET", "POST"]).includes(req.method ?? "")) {
      await handleAgents(req, res, agentsMatch[1], agentsMatch[2]);
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/bridge/requests") {
      await handleBridgeRequests(req, res);
      return;
    }

    const bridgePickedMatch = url.pathname.match(/^\/api\/bridge\/requests\/([^/]+)\/picked$/);
    if (req.method === "POST" && bridgePickedMatch) {
      await handleBridgePicked(req, res, bridgePickedMatch[1]);
      return;
    }

    const bridgeCompleteMatch = url.pathname.match(/^\/api\/bridge\/requests\/([^/]+)\/complete$/);
    if (req.method === "POST" && bridgeCompleteMatch) {
      await handleBridgeCompleteRequest(req, res, bridgeCompleteMatch[1]);
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/bridge/channel-snapshots") {
      await handleBridgeChannelSnapshot(req, res);
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/bridge/products") {
      await handleBridgeCreatePendingProduct(req, res);
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/bridge/products/patch") {
      await handleBridgePatchProduct(req, res);
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/bridge/story-rows") {
      await handleBridgeCreateStoryRow(req, res);
      return;
    }

    const bridgePartStatusMatch = url.pathname.match(/^\/api\/bridge\/projects\/([^/]+)\/part-status$/);
    if (req.method === "POST" && bridgePartStatusMatch) {
      await handleBridgePartStatus(req, res, bridgePartStatusMatch[1]);
      return;
    }

    const bridgeSubtitlesMatch = url.pathname.match(/^\/api\/bridge\/projects\/([^/]+)\/subtitles$/);
    if (req.method === "POST" && bridgeSubtitlesMatch) {
      await handleBridgeSubtitles(req, res, bridgeSubtitlesMatch[1]);
      return;
    }

    const bridgePartFilesMatch = url.pathname.match(/^\/api\/bridge\/projects\/([^/]+)\/part-files$/);
    if (req.method === "POST" && bridgePartFilesMatch) {
      await handleBridgePartFiles(req, res, bridgePartFilesMatch[1], url);
      return;
    }

    const clipUploadMatch = url.pathname.match(/^\/api\/(bridge\/)?projects\/([^/]+)\/clips\/(\d+)\/(frame|clip)$/);
    if (req.method === "POST" && clipUploadMatch) {
      await handleClipUpload(req, res, clipUploadMatch[2], Number(clipUploadMatch[3]), clipUploadMatch[4] as ClipSlotName, url, Boolean(clipUploadMatch[1]));
      return;
    }
    const clipActionMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/clips\/(review|plan)$/);
    if (req.method === "POST" && clipActionMatch) {
      await handleClipAction(req, res, clipActionMatch[1], clipActionMatch[2] as "review" | "plan");
      return;
    }

    const bridgeAssetsMatch = url.pathname.match(/^\/api\/bridge\/projects\/([^/]+)\/assets$/);
    if (req.method === "GET" && bridgeAssetsMatch) {
      await handleBridgeProjectAssets(req, res, bridgeAssetsMatch[1]);
      return;
    }

    const bridgeAssetDownloadMatch = url.pathname.match(/^\/api\/bridge\/projects\/([^/]+)\/assets\/([^/]+)\/download$/);
    if (req.method === "GET" && bridgeAssetDownloadMatch) {
      await handleBridgeAssetDownload(req, res, bridgeAssetDownloadMatch[1], decodeURIComponent(bridgeAssetDownloadMatch[2]));
      return;
    }

    const bridgeProjectScriptMatch = url.pathname.match(/^\/api\/bridge\/projects\/([^/]+)\/script$/);
    if (req.method === "POST" && bridgeProjectScriptMatch) {
      await handleBridgeProjectScript(req, res, bridgeProjectScriptMatch[1]);
      return;
    }

    if (req.method === "PUT" && url.pathname === "/api/settings") {
      const user = requireUser(req, res);
      if (!user) return;
      await mergeBridgeTablesFromPostgres({ tables: ["user_settings", "devices"] }).catch((e)=>console.error("Bridge merge failed:", e instanceof Error?e.message:String(e)));
      const body = await readJsonBody(req);
      // Stale full-form save guard: a page loaded with old/default
      // values must not clobber newer account settings.
      const incomingSavedAt = typeof (body as {clientSavedAt?:unknown}).clientSavedAt === "number" ? (body as {clientSavedAt:number}).clientSavedAt : null;
      const currentSettings = getUserSettings(user.email);
      if (incomingSavedAt !== null && currentSettings.client_saved_at && incomingSavedAt < currentSettings.client_saved_at && (body as {theme?:unknown}).theme !== undefined) {
        sendJson(res, 200, { ok: true, settings: currentSettings, staleIgnored: true });
        return;
      }
      const settings = updateUserSettings(user.email, {
        credits: typeof (body as { credits?: unknown }).credits === "number" ? (body as { credits: number }).credits : undefined,
        storage_quota_bytes: typeof (body as { storageQuotaGb?: unknown }).storageQuotaGb === "number"
          ? Math.max(1, (body as { storageQuotaGb: number }).storageQuotaGb) * 1024 * 1024 * 1024
          : undefined,
        default_language: typeof (body as { defaultLanguage?: unknown }).defaultLanguage === "string" ? (body as { defaultLanguage: string }).defaultLanguage : undefined,
        default_ratio: typeof (body as { defaultRatio?: unknown }).defaultRatio === "string" ? (body as { defaultRatio: string }).defaultRatio : undefined,
        default_quality: typeof (body as { defaultQuality?: unknown }).defaultQuality === "string" ? (body as { defaultQuality: string }).defaultQuality : undefined,
        theme: typeof (body as { theme?: unknown }).theme === "string" ? (body as { theme: string }).theme : undefined,
        ui_scale: typeof (body as { uiScale?: unknown }).uiScale === "number"
          ? Math.min(1.35, Math.max(0.8, (body as { uiScale: number }).uiScale))
          : undefined,
        storage_mode: typeof (body as { storageMode?: unknown }).storageMode === "string" ? (body as { storageMode: string }).storageMode : undefined,
        save_root: typeof (body as { saveRoot?: unknown }).saveRoot === "string"
          ? ((body as { saveRoot: string }).saveRoot.trim() || null)
          : undefined,
        nav_config: typeof (body as { navConfig?: unknown }).navConfig === "string"
          ? ((body as { navConfig: string }).navConfig.trim() || null)
          : undefined,
        nav_visible_count: typeof (body as { navVisibleCount?: unknown }).navVisibleCount === "number"
          ? Math.round((body as { navVisibleCount: number }).navVisibleCount)
          : undefined,
        client_saved_at: typeof (body as { clientSavedAt?: unknown }).clientSavedAt === "number"
          ? Math.round((body as { clientSavedAt: number }).clientSavedAt)
          : undefined,
        speech_normalize: typeof (body as { speechNormalize?: unknown }).speechNormalize === "boolean"
          ? ((body as { speechNormalize: boolean }).speechNormalize ? 1 : 0)
          : undefined,
        notif_sound: typeof (body as { notifSound?: unknown }).notifSound === "boolean"
          ? ((body as { notifSound: boolean }).notifSound ? 1 : 0)
          : undefined,
        // Two-source auto-fetch config; old fields kept in sync for
        // older exe builds (API enabled + first API time).
        ...(() => {
          const raw = (body as { channelAutoConfig?: unknown }).channelAutoConfig;
          if (raw === undefined) {
            return {
              channel_auto_fetch: typeof (body as { channelAutoFetch?: unknown }).channelAutoFetch === "boolean"
                ? ((body as { channelAutoFetch: boolean }).channelAutoFetch ? 1 : 0)
                : undefined,
              channel_auto_time: (() => {
                const t = (body as { channelAutoTime?: unknown }).channelAutoTime;
                return typeof t === "string" && CHANNEL_AUTO_TIME_RE.test(t) ? t : undefined;
              })(),
            };
          }
          const obj = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
          const config: ChannelAutoConfig = {
            api: sanitizeChannelAutoSource(obj.api, "07:00"),
            bot: sanitizeChannelAutoSource(obj.bot, "19:00"),
          };
          return {
            channel_auto_config: JSON.stringify(config),
            channel_auto_fetch: config.api.enabled ? 1 : 0,
            channel_auto_time: config.api.times[0],
          };
        })(),
        product_rules: typeof (body as { productRules?: unknown }).productRules === "string"
          ? ((body as { productRules: string }).productRules.trim() || null)
          : undefined,
        // Giống bản mặc định thì để trống, để sau này mặc định đổi vẫn theo kịp.
        story_rules: (() => {
          const raw = (body as { storyRules?: unknown }).storyRules;
          if (typeof raw !== "string") return undefined;
          const text = raw.replace(/\r\n/g, "\n").trim();
          return text && text !== DEFAULT_STORY_RULES ? text.slice(0, 20_000) : null;
        })(),
        channel_links: (() => { // cấu hình cố định: chỉ đổi khi chủ bấm Lưu ở phần Link kênh
          const raw = (body as { channelLinks?: unknown }).channelLinks as { links?: unknown; extra?: unknown; order?: unknown } | undefined;
          if (!raw || typeof raw !== "object") return undefined;
          const key = (v: unknown) => (typeof v === "string" && /^[a-z0-9-]{1,30}$/.test(v) ? v : "");
          const links = Object.entries(raw.links && typeof raw.links === "object" ? raw.links : {})
            .filter(([k, v]) => key(k) && typeof v === "string" && /^https?:\/\//i.test(v) && v.length <= 1000);
          const extra = (Array.isArray(raw.extra) ? raw.extra : []).slice(0, 30)
            .map((x) => ({ key: key(x?.key), name: String(x?.name ?? "").trim().slice(0, 40) })).filter((x) => x.key && x.name);
          const order = (Array.isArray(raw.order) ? raw.order : []).slice(0, 40).map(key).filter(Boolean);
          return JSON.stringify({ links: Object.fromEntries(links), extra, order });
        })(),
        voice_default: (() => { // cấu hình cố định: chỉ đổi khi chủ bấm ghim ở khung Cài đặt voice
          const raw = (body as { voiceDefault?: unknown }).voiceDefault;
          if (!raw || typeof raw !== "object") return undefined;
          const clean = cleanVoiceDefault(raw, (id) => VOICE_OPTIONS.some((v) => v.id === id));
          return clean ? JSON.stringify(clean) : undefined;
        })(),
        ui_look: ["classic", "flat", "glass", "n-line", "n-block", "n-frame", "n-tint", "n-deep", "n-accent"].find((look) => look === (body as { uiLook?: unknown }).uiLook),
        image_style: (() => { // cấu hình cố định: "" = về Bộ quy tắc Story; giá trị lạ thì bỏ qua
          const raw = (body as { imageStyle?: unknown }).imageStyle;
          return raw === "" ? null : cleanImageStyle(raw) ?? undefined;
        })(),
        scene_motion: (() => { // "" = để app tự chọn theo máy
          const raw = (body as { sceneMotion?: unknown }).sceneMotion;
          return raw === "" ? null : raw === "acting" || raw === "clip" ? raw : undefined;
        })(),
        subtitle_plan: (() => { // cấu hình cố định: chỉ đổi khi chủ lưu ở mục Dịch phụ đề
          const raw = (body as { subtitlePlan?: unknown }).subtitlePlan;
          if (!raw || typeof raw !== "object") return undefined;
          const plan = readSubtitlePlan(JSON.stringify(raw));
          const before = readSubtitlePlan(getUserSettings(user.email).subtitle_plan);
          return JSON.stringify({ ...plan, savedAt: before.savedAt && before.auto === plan.auto ? before.savedAt : new Date().toISOString() });
        })(),
        agent_hours: (() => { // cấu hình cố định: chỉ đổi khi chủ sửa giờ hẹn của agent
          const raw = (body as { agentHours?: unknown }).agentHours;
          return raw && typeof raw === "object" ? JSON.stringify(readAgentHours(JSON.stringify(raw))) : undefined;
        })(),
        client_prefs: (() => {
          const raw = (body as { clientPrefs?: unknown }).clientPrefs;
          if (typeof raw !== "string") return undefined;
          const trimmed = raw.trim();
          if (!trimmed) return null;
          if (trimmed.length > 512 * 1024) return undefined;
          try { JSON.parse(trimmed); } catch { return undefined; }
          return mergeClientPrefs(currentSettings.client_prefs, trimmed);
        })(),
        theme_colors: (() => {
          // Custom UI theme colors (JSON string from Cài đặt → Giao diện).
          // Accept only a string that parses as JSON; anything else leaves
          // the stored value untouched. Empty string clears back to null
          // (built-in defaults).
          const raw = (body as { themeColors?: unknown }).themeColors;
          if (typeof raw !== "string") return undefined;
          const trimmed = raw.trim();
          if (!trimmed) return null;
          try { JSON.parse(trimmed); } catch { return undefined; }
          return trimmed;
        })(),
      });
      if ((body as { channelLinks?: unknown }).channelLinks) { // bỏ tag tài khoản TikTok thì xóa luôn quyền truy cập đã lưu của nó
        const kept = channelAccounts(getUserSettings(user.email).channel_links, "tiktok").map((account) => tiktokConnectionId(user.email, account));
        for (const row of listTikTokConnections(user.email)) if (!kept.includes(row.owner_email)) deleteTikTokConnection(row.owner_email);
      }
      sendJson(res, 200, { ok: true, settings });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/settings/status") {
      const user = requireUser(req, res);
      if (!user) return;
      sendJson(res, 200, {
        ffmpegBin: FFMPEG_BIN,
        geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
        geminiModel: process.env.GEMINI_MODEL ?? "gemini-2.5-flash",
        openaiConfigured: Boolean(process.env.OPENAI_API_KEY?.trim()),
        openaiModel: process.env.OPENAI_MODEL ?? "gpt-4o-mini",
        edgeTtsMode: process.env.EDGE_TTS_MODE === "edge-first" ? "edge-first" : "fallback-first",
        r2Configured: isR2Configured(),
        databaseConfigured: Boolean(process.env.DATABASE_URL?.trim()),
        databaseWriteHealth: getPgWriteHealth(),
        readyVoices: getEffectiveVoiceOptions().filter((v) => v.status === "ready").map((v) => v.label),
      });
      return;
    }

    const settingsTestMatch = url.pathname.match(/^\/api\/settings\/test\/(ai|openai|tts|ffmpeg|storage)$/);
    if (req.method === "POST" && settingsTestMatch) {
      const user = requireUser(req, res);
      if (!user) return;
      const target = settingsTestMatch[1];
      try {
        if (target === "ai") {
          if (!process.env.GEMINI_API_KEY?.trim()) {
            sendJson(res, 200, { ok: false, message: "Chưa cấu hình GEMINI_API_KEY trong .env.local — kịch bản AI sẽ không tạo được." });
            return;
          }
          const { GoogleGenAI } = await import("@google/genai");
          const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
          const model = process.env.GEMINI_MODEL ?? "gemini-2.5-flash";
          const started = Date.now();
          await ai.models.generateContent({ model, contents: "Reply with exactly one word: OK" });
          sendJson(res, 200, { ok: true, message: `Gemini (${model}) phản hồi thật sau ${Date.now() - started}ms.` });
          return;
        }
        if (target === "openai") {
          if (!process.env.OPENAI_API_KEY?.trim()) {
            sendJson(res, 200, { ok: false, message: "Chưa cấu hình OPENAI_API_KEY trong .env.local — chưa dùng được ChatGPT để viết kịch bản." });
            return;
          }
          const { default: OpenAI } = await import("openai");
          const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
          const model = process.env.OPENAI_MODEL ?? "gpt-4o-mini";
          const started = Date.now();
          await client.chat.completions.create({ model, messages: [{ role: "user", content: "Reply with exactly one word: OK" }] });
          sendJson(res, 200, { ok: true, message: `ChatGPT (${model}) phản hồi thật sau ${Date.now() - started}ms.` });
          return;
        }
        if (target === "tts") {
          const voice = getEffectiveVoiceOptions().find((v) => v.status === "ready");
          if (!voice) {
            sendJson(res, 200, { ok: false, message: "Không có giọng nào ở trạng thái sẵn sàng." });
            return;
          }
          const previewDir = resolve("storage", "voice-previews");
          await mkdir(previewDir, { recursive: true });
          const testPath = join(previewDir, `healthcheck-${Date.now()}.mp3`);
          const started = Date.now();
          const client = createTtsClient(loadConfig(), { provider: voice.provider, voiceName: voice.runtimeVoiceName, speed: 1 });
          await client.generate("Test", testPath);
          const info = await stat(testPath).catch(() => null);
          void rm(testPath, { force: true }).catch(() => undefined);
          if (!info?.isFile() || info.size === 0) {
            sendJson(res, 200, { ok: false, message: "TTS chạy nhưng không tạo ra file audio." });
            return;
          }
          sendJson(res, 200, { ok: true, message: `Tạo được ${info.size} bytes audio thật (${voice.label}) sau ${Date.now() - started}ms.` });
          return;
        }
        if (target === "ffmpeg") {
          try {
            const version = await new Promise<string>((resolveVersion, rejectVersion) => {
              const proc = spawn(FFMPEG_BIN, ["-version"], { windowsHide: true });
              let out = "";
              proc.stdout.on("data", (d) => (out += d.toString()));
              proc.on("error", rejectVersion);
              proc.on("close", (code) => (code === 0 ? resolveVersion(out) : rejectVersion(new Error(`exit ${code}`))));
            });
            const firstLine = version.split("\n")[0]?.trim() || "ffmpeg";
            sendJson(res, 200, { ok: true, message: `${firstLine} (${FFMPEG_BIN})` });
          } catch (error) {
            sendJson(res, 200, { ok: false, message: `Không chạy được ffmpeg tại ${FFMPEG_BIN}: ${error instanceof Error ? error.message : String(error)}` });
          }
          return;
        }
        if (target === "storage") {
          const testFile = resolve(STORAGE_DIR, `.write-test-${Date.now()}`);
          await mkdir(STORAGE_DIR, { recursive: true });
          await writeFile(testFile, "ok", "utf8");
          await rm(testFile, { force: true });
          sendJson(res, 200, { ok: true, message: `Ghi/xóa file thử thành công tại ${STORAGE_DIR}.` });
          return;
        }
      } catch (error) {
        sendJson(res, 200, { ok: false, message: error instanceof Error ? error.message : String(error) });
      }
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/projects") {
      const user = requireUser(req, res);
      if (!user) return;
      await stampExistingVoices(user.email).catch((error) =>
        console.error("Voice auto-stamp failed:", error instanceof Error ? error.message : String(error)));
      for (const project of listProjects(user.email)) if (project.parts_json?.includes('"clipPlan"')) assembleClipPlanIfReady(project.id);
      const ownProjects = listProjects(user.email);
      const copyNumbers = projectCopyNumbers(ownProjects);
      sendJson(res, 200, {
        projects: ownProjects.map((project) => {
          const scenes = listScenes(project.id);
          const wordCount = scenes.reduce((sum, s) => sum + s.voice_text.trim().split(/\s+/).filter(Boolean).length, 0);
          const voiceAsset = listAssets(project.id)
            .filter((a) => a.type === "audio" && !libraryFile(a.file_path))
            .sort((x, y) => y.created_at.localeCompare(x.created_at))[0];
          return {
            ...project,
            copyNo: (copyNumbers.get(project.id)?.total ?? 1) > 1 ? copyNumbers.get(project.id)!.no : null,
            copyTotal: copyNumbers.get(project.id)?.total ?? 1,
            // Newest voice MP3 so the project card's Voice row can
            // play/download in place even for projects voiced before
            // parts.voice.files existed (owner 2026-12-09).
            voiceAsset: voiceAsset ? {
              assetId: voiceAsset.id, fileName: voiceAsset.file_name,
              mimeType: voiceAsset.mime_type, filePath: voiceAsset.file_path,
              fileSize: voiceAsset.file_size, duration: voiceAsset.duration,
            } : null,
            latestJob: getLatestJobForProject(project.id),
            partOrders: partOrdersOf(project),
            // Script edited after the clips were cut: the card offers a re-cut.
            clipPlanStale: project.parts_json?.includes('"clipPlan"') ? clipPlanOf(readProjectParts(project))?.scriptKey !== scriptKeyOf(planScenesOf(project.id)) : false,
            sceneCount: scenes.length,
            wordCount,
            // Same measured reading speed used when planning script length,
            // so the duration on a card matches what generation aims for.
            estimatedDurationSec: Math.round(wordCount / targetVoiceWords(1000, project.voice_speed, project.voice_id) * 1000),
          };
        }),
      });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/projects") {
      await handleCreateProject(req, res);
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/products") {
      await handleListProducts(req, res);
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/products") {
      await handleCreateProduct(req, res);
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/products/sync") {
      await handleSyncProducts(req, res);
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/products/auto-fetch-images") {
      await handleAutoFetchImages(req, res);
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/products/debug-sheet-rows") {
      await handleDebugSheetRows(req, res);
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/products/manual-fill") {
      await handleManualFillProduct(req, res);
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/content-queue/pending") {
      await handleListContentQueue(req, res);
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/content-queue/all") {
      await handleListContentQueueAll(req, res);
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/content-queue/create-project") {
      await handleCreateProjectFromContentQueue(req, res);
      return;
    }
    const approvePartMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/parts\/([a-z]+)\/approve$/);
    if (req.method === "POST" && approvePartMatch) {
      await handleApproveProjectPart(req, res, approvePartMatch[1], approvePartMatch[2]);
      return;
    }
    const pauseMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/(pause|resume)$/);
    if (req.method === "POST" && pauseMatch) {
      await (pauseMatch[2] === "pause" ? handlePauseProject : handleResumeProject)(req, res, pauseMatch[1]);
      return;
    }
    const sceneTextMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/draw$/);
    if (req.method === "GET" && sceneTextMatch) {
      const user = requireUser(req, res), project = user && getUserProject(user.email, sceneTextMatch[1]);
      if (!user) return;
      const visual = project ? drawnVisuals(project.id, drawingRec(readProjectParts(project)))[Number(url.searchParams.get("scene")) - 1] : undefined;
      if (visual === undefined) { sendJson(res, 404, { error: "Không thấy cảnh này." }); return; }
      sendJson(res, 200, { text: sceneText(visual) });
      return;
    }
    const drawMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/draw(\/photo)?$/);
    if (req.method === "POST" && drawMatch) {
      await (drawMatch[2] ? handleCastPhoto(req, res, drawMatch[1], url) : handleDrawProject(req, res, drawMatch[1]));
      return;
    }
    const redoPartMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/parts\/([a-z]+)\/redo$/);
    if (req.method === "POST" && redoPartMatch) {
      await handleRedoProjectPart(req, res, redoPartMatch[1], redoPartMatch[2]);
      return;
    }
    const rejectPartMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/parts\/([a-z]+)\/reject$/);
    if (req.method === "POST" && rejectPartMatch) {
      await handleRejectProjectPart(req, res, rejectPartMatch[1], rejectPartMatch[2]);
      return;
    }
    const approveContentMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/approve-content$/);
    if (req.method === "POST" && approveContentMatch) {
      await handleApproveContentProject(req, res, approveContentMatch[1]);
      return;
    }
    const projectPartsMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/parts$/);
    if (req.method === "PUT" && projectPartsMatch) {
      await handleUpdateProjectParts(req, res, projectPartsMatch[1]);
      return;
    }
    const markPostedMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/mark-posted$/);
    if (req.method === "POST" && markPostedMatch) {
      await handleMarkProjectPosted(req, res, markPostedMatch[1]);
      return;
    }
    const approveProductMatch = url.pathname.match(/^\/api\/products\/([^/]+)\/approve$/);
    if (req.method === "POST" && approveProductMatch) {
      await handleApproveProduct(req, res, approveProductMatch[1]);
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/channels/profile") {
      await handleChannelProfile(req, res, url);
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/channels/snapshots") {
      await handleListChannelSnapshots(req, res, url);
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/channels/snapshots") {
      await handleCreateChannelSnapshot(req, res);
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/youtube/status") {
      await handleYouTubeStatus(req, res);
      return;
    }
    const youtubeAction = url.pathname.match(/^\/api\/youtube\/(connect|refresh|disconnect)$/);
    if (req.method === "POST" && youtubeAction) {
      await handleYouTubeAction(req, res, youtubeAction[1]);
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/tiktok/status") {
      await handleTikTokStatus(req, res);
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/tiktok/connect") {
      await handleTikTokConnect(req, res);
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/tiktok/callback") {
      await handleTikTokCallback(req, res, url);
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/tiktok/refresh-stats") {
      await handleTikTokRefreshStats(req, res);
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/tiktok/disconnect") {
      await handleTikTokDisconnect(req, res);
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/devices/register") {
      await handleRegisterDevice(req, res);
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/devices") {
      await handleListDevices(req, res);
      return;
    }
    const revokeDeviceMatch = url.pathname.match(/^\/api\/devices\/([^/]+)\/revoke$/);
    if (req.method === "POST" && revokeDeviceMatch) {
      await handleRevokeDevice(req, res, decodeURIComponent(revokeDeviceMatch[1]));
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/voices/minan/status") {
      await handleMinanVoiceStatus(req, res, url);
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/voices/minan/upload") {
      await handleMinanVoiceUpload(req, res, url);
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/voices/minan/download") {
      await handleMinanVoiceDownload(req, res, url);
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/voices/minan/push-local") {
      await handleMinanVoicePushLocal(req, res);
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/voices/minan/pull-local") {
      await handleMinanVoicePullLocal(req, res);
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/notifications") {
      await handleListNotifications(req, res);
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/notifications") {
      await handleCreateClientNotification(req, res);
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/notifications/read-all") {
      await handleMarkAllNotificationsRead(req, res);
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/notifications/delete") {
      await handleDeleteNotifications(req, res);
      return;
    }
    const notifReadMatch = url.pathname.match(/^\/api\/notifications\/([^/]+)\/read$/);
    if (req.method === "POST" && notifReadMatch) {
      await handleMarkNotificationRead(req, res, decodeURIComponent(notifReadMatch[1]));
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/chat/unread") {
      await handleChatUnread(req, res);
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/chat/mark-read") {
      await handleChatMarkRead(req, res);
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/claude-requests") {
      await handleListClaudeRequests(req, res, url);
      return;
    }
    const reassignMatch = url.pathname.match(/^\/api\/claude-requests\/([^/]+)\/reassign$/);
    if (req.method === "POST" && reassignMatch) {
      await handleReassignRequest(req, res, reassignMatch[1]);
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/claude-requests") {
      await handleCreateClaudeRequest(req, res);
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/ops-stats") {
      await handleOpsStats(req, res, url);
      return;
    }
    const productPhotosMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/product-photos$/);
    if (productPhotosMatch && ["POST", "PATCH", "DELETE"].includes(req.method ?? "")) {
      await handleProductPhotos(req, res, productPhotosMatch[1], url);
      return;
    }
    const linkProductMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/link-product$/);
    if (req.method === "POST" && linkProductMatch) {
      await handleLinkProjectProduct(req, res, linkProductMatch[1]);
      return;
    }
    const contentQueueScriptMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/content-queue-script$/);
    if (req.method === "GET" && contentQueueScriptMatch) {
      await handleFetchContentQueueScript(req, res, contentQueueScriptMatch[1]);
      return;
    }
    const productSheetScriptMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/product-sheet-script$/);
    if (req.method === "GET" && productSheetScriptMatch) {
      await handleFetchProductSheetScript(req, res, productSheetScriptMatch[1]);
      return;
    }
    const attachProductMediaMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/attach-product-media$/);
    if (req.method === "POST" && attachProductMediaMatch) {
      await handleAttachProductMedia(req, res, attachProductMediaMatch[1]);
      return;
    }
    const factSheetMatch = url.pathname.match(/^\/api\/products\/([^/]+)\/fact-sheet$/);
    if (req.method === "POST" && factSheetMatch) {
      await handleGenerateProductFactSheet(req, res, factSheetMatch[1]);
      return;
    }
    const conceptsMatch = url.pathname.match(/^\/api\/products\/([^/]+)\/concepts$/);
    if (req.method === "POST" && conceptsMatch) {
      await handleGenerateProductConcepts(req, res, conceptsMatch[1]);
      return;
    }
    const shopeeGalleryMatch = url.pathname.match(/^\/api\/products\/([^/]+)\/shopee-gallery$/);
    if (req.method === "POST" && shopeeGalleryMatch) {
      await handleFetchShopeeGallery(req, res, shopeeGalleryMatch[1]);
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/products/fetch-shopee-info") {
      await handleFetchShopeeInfo(req, res);
      return;
    }
    const productMatch = url.pathname.match(/^\/api\/products\/([^/]+)$/);
    if (req.method === "PUT" && productMatch) {
      await handleUpdateProduct(req, res, productMatch[1]);
      return;
    }
    if (req.method === "DELETE" && productMatch) {
      await handleDeleteProduct(req, res, productMatch[1]);
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/public/shop-settings") {
      await handlePublicShopSettings(req, res);
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/public/products") {
      await handlePublicProducts(req, res);
      return;
    }
    const publicClickMatch = url.pathname.match(/^\/api\/public\/products\/([^/]+)\/click$/);
    if (req.method === "POST" && publicClickMatch) {
      await handlePublicProductClick(req, res, publicClickMatch[1]);
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/public/visit") {
      await handlePublicPageView(req, res);
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/site-stats") {
      await handleGetSiteStats(req, res);
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/shop-settings") {
      await handleGetShopSettings(req, res);
      return;
    }
    if (req.method === "PUT" && url.pathname === "/api/shop-settings") {
      await handleUpdateShopSettings(req, res);
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/shop-snapshot-status") {
      await handleShopSnapshotStatus(req, res);
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/products/purge-ghosts") {
      await handlePurgeGhostProducts(req, res);
      return;
    }

    const renderMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/render$/);
    if (req.method === "POST" && renderMatch) {
      await handleStartProjectRender(req, res, renderMatch[1]);
      return;
    }

    const audioMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/audio$/);
    if (req.method === "POST" && audioMatch) {
      await handleStartProjectAudio(req, res, audioMatch[1]);
      return;
    }

    const generateScriptMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/generate-script$/);
    if (req.method === "POST" && generateScriptMatch) {
      await handleGenerateProjectScript(req, res, generateScriptMatch[1]);
      return;
    }

    const applyTemplateMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/apply-template$/);
    if (req.method === "POST" && applyTemplateMatch) {
      const user = requireUser(req, res);
      if (!user) return;
      const project = getUserProject(user.email, applyTemplateMatch[1]);
      if (!project) {
        sendJson(res, 404, { error: "Project not found" });
        return;
      }
      const body = await readJsonBody(req);
      const templateId = String((body as { templateId?: unknown }).templateId || "");
      const template = TEMPLATE_PRESETS.find((item) => item.id === templateId);
      if (!template) {
        sendJson(res, 404, { error: "Template not found" });
        return;
      }
      const nextTopic = project.topic.includes(template.name)
        ? project.topic
        : `${project.topic}\n\nTemplate: ${template.name}. ${template.description}`;
      updateProject(project.id, { topic: nextTopic });
      sendJson(res, 200, { ok: true, template, project: getProject(project.id) });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/history") {
      const user = requireUser(req, res);
      if (!user) return;
      sendJson(res, 200, { history: newestFirst(listProjects(user.email).flatMap((project) => projectHistory(project).map((item) => ({ ...item, project: project.title })))) });
      return;
    }

    const projectHistoryMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/history$/);
    if (req.method === "GET" && projectHistoryMatch) {
      const user = requireUser(req, res);
      if (!user) return;
      const project = getUserProject(user.email, projectHistoryMatch[1]);
      if (!project) {
        sendJson(res, 404, { error: "Project not found" });
        return;
      }
      sendJson(res, 200, { history: newestFirst(projectHistory(project)) });
      return;
    }

    const sceneTimelineMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/scene-timeline$/);
    if (req.method === "GET" && sceneTimelineMatch) {
      const user = requireUser(req, res);
      if (!user) return;
      const project = getUserProject(user.email, sceneTimelineMatch[1]);
      if (!project) {
        sendJson(res, 404, { error: "Project not found" });
        return;
      }
      const scenes = listScenes(project.id);
      const missingDurations = scenes.filter((s) => !s.voice_duration_sec).length;
      if (scenes.length === 0 || missingDurations === scenes.length) {
        sendJson(res, 400, { error: "Chưa có voice MP3 nào cho dự án này — tạo voice trước." });
        return;
      }
      const formatMmSs = (sec: number) => {
        const total = Math.max(0, Math.round(sec));
        const m = Math.floor(total / 60);
        const s = total % 60;
        return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
      };
      // Matches the actual timing inside the exported voice.mp3: a leading
      // silence pad before scene 1, then each scene's real (TTS-measured)
      // duration followed by the same inter-scene gap — see SCENE_GAP_SEC
      // and the leading pad in concatWithSilence (audio-tools.ts).
      const SCENE_GAP_SEC = 0.3;
      let cursor = SCENE_GAP_SEC;
      const lines = scenes.map((scene, index) => {
        const duration = scene.voice_duration_sec || 0;
        const start = cursor;
        const end = cursor + duration;
        cursor = end + SCENE_GAP_SEC;
        return `Scene ${index + 1} (${formatMmSs(start)} - ${formatMmSs(end)}): ${scene.voice_text}`;
      });
      const body = lines.join("\n\n");
      res.writeHead(200, {
        "Content-Type": "text/plain; charset=utf-8",
        "Content-Disposition": `attachment; filename="${sanitizeFileName(project.title || "voice")}-thoi-gian-scene.txt"`,
      });
      res.end(body);
      return;
    }

    const projectMatch = url.pathname.match(/^\/api\/projects\/([^/]+)$/);
    if (req.method === "GET" && projectMatch) {
      const user = requireUser(req, res);
      if (!user) return;
      const project = getUserProject(user.email, projectMatch[1]);
      if (!project) {
        sendJson(res, 404, { error: "Project not found" });
        return;
      }
      sendJson(res, 200, {
        project,
        latestJob: getLatestJobForProject(project.id),
        assets: listAssets(project.id),
        scenes: listScenes(project.id),
      });
      return;
    }

    if (req.method === "PUT" && projectMatch) {
      const user = requireUser(req, res);
      if (!user) return;
      const project = getUserProject(user.email, projectMatch[1]);
      if (!project) {
        sendJson(res, 404, { error: "Project not found" });
        return;
      }
      const body = await readJsonBody(req);
      const selectedVoice = typeof (body as { voiceId?: unknown }).voiceId === "string"
        ? findVoiceOption((body as { voiceId: string }).voiceId)
        : undefined;
      // "voice2Id" present (even as "") means the caller is deliberately
      // setting/clearing the second voice — "" clears it back to single-voice
      // mode. Absent means "leave whatever this project already has alone".
      const rawVoice2Id = (body as { voice2Id?: unknown }).voice2Id;
      const voice2Provided = typeof rawVoice2Id === "string";
      const secondVoice = voice2Provided && rawVoice2Id.trim() ? findVoiceOption(rawVoice2Id.trim()) : undefined;
      const ratio = typeof (body as { ratio?: unknown }).ratio === "string" && ["16:9", "9:16", "1:1"].includes((body as { ratio: string }).ratio)
        ? (body as { ratio: string }).ratio
        : undefined;
      const durationSecRaw = Number((body as { durationSec?: unknown }).durationSec);
      const updatePayload: Parameters<typeof updateProject>[1] = {
        title: typeof (body as { title?: unknown }).title === "string" ? (body as { title: string }).title.trim() : undefined,
        topic: typeof (body as { topic?: unknown }).topic === "string" ? (body as { topic: string }).topic.trim() : undefined,
        voice_id: selectedVoice?.status === "ready" ? selectedVoice.id : undefined,
        voice_name: selectedVoice?.status === "ready" ? selectedVoice.runtimeVoiceName : undefined,
        voice_speed: typeof (body as { voiceSpeed?: unknown }).voiceSpeed === "number" ? (body as { voiceSpeed: number }).voiceSpeed : undefined,
        voice_pitch: typeof (body as { voicePitch?: unknown }).voicePitch === "number" ? (body as { voicePitch: number }).voicePitch : undefined,
        voice_volume: typeof (body as { voiceVolume?: unknown }).voiceVolume === "number" ? (body as { voiceVolume: number }).voiceVolume : undefined,
        aspect_ratio: ratio,
        target_duration_sec: Number.isFinite(durationSecRaw) && durationSecRaw > 0 ? Math.round(durationSecRaw) : undefined,
      };
      if (voice2Provided && (!rawVoice2Id.trim() || secondVoice?.status === "ready")) {
        updatePayload.voice_2_id = secondVoice?.id ?? null;
        updatePayload.voice_2_name = secondVoice?.runtimeVoiceName ?? null;
      }
      updateProject(project.id, updatePayload);
      sendJson(res, 200, { ok: true, project: getProject(project.id) });
      return;
    }

    const reviewMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/review$/);
    if (req.method === "PUT" && reviewMatch) {
      const user = requireUser(req, res);
      if (!user) return;
      const project = getUserProject(user.email, reviewMatch[1]);
      if (!project) {
        sendJson(res, 404, { error: "Project not found" });
        return;
      }
      const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
      if (body.reviewStatus !== "pending" && body.reviewStatus !== "approved" && body.reviewStatus !== "needs_fix") {
        sendJson(res, 400, { error: 'reviewStatus must be "pending", "approved", or "needs_fix"' });
        return;
      }
      const updated = setProjectReviewStatus(project.id, body.reviewStatus);
      sendJson(res, 200, { ok: true, project: updated });
      return;
    }

    const thumbnailMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/thumbnail$/);
    if (req.method === "POST" && thumbnailMatch) {
      const user = requireUser(req, res);
      if (!user) return;
      const project = getUserProject(user.email, thumbnailMatch[1]);
      if (!project) {
        sendJson(res, 404, { error: "Project not found" });
        return;
      }
      const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
      // The template renders headline in a huge multi-line display face
      // meant for a short phrase (its own sample is 3 words) — a full topic
      // sentence wraps into 3 dominating lines and crowds the frame, and
      // character-slicing it to force a shorter fit just cuts mid-word.
      // So the default headline stays short (the project's own title, which
      // is often just a couple words even when it's a placeholder like "3"),
      // and the full topic goes in the smaller-type subheadline where a full
      // sentence actually fits. A caller who wants a punchier custom headline
      // can always pass one explicitly (the UI's headline field does this).
      const rawTitle = (project.title || "").trim();
      const headline = (typeof body.headline === "string" && body.headline.trim() ? body.headline.trim() : rawTitle || "AI Video Studio").slice(0, 60);
      const subheadline = (typeof body.subheadline === "string" ? body.subheadline.trim() : (project.topic || "")).slice(0, 90);
      const kicker = (typeof body.kicker === "string" && body.kicker.trim() ? body.kicker.trim() : "AI Video").slice(0, 30);
      const workDir = resolve(STORAGE_DIR, project.id, "thumbnail");
      await mkdir(workDir, { recursive: true });
      const stamp = Date.now();
      const clipPath = join(workDir, `clip-${stamp}.mp4`);
      const jpgPath = join(workDir, `thumbnail-${stamp}.jpg`);
      try {
        // Renders the app's own "hero title card" template — same look used
        // for a video's opening scene — then grabs its settled last frame as
        // a static image, so the thumbnail visually matches the video it's for.
        await composeTemplate({
          templateId: "frame-liquid-bg-hero",
          inputs: { kicker, brand: "AI Video Studio", headline, subheadline, cta: "" },
          outputPath: clipPath,
          quality: "high",
        });
        // Seek from end-of-file rather than an absolute timestamp so this
        // stays correct regardless of the template's exact rendered duration/fps.
        await runProcess(FFMPEG_BIN, ["-y", "-sseof", "-0.2", "-i", clipPath, "-frames:v", "1", "-q:v", "2", jpgPath]);
        const uploaded = isR2Configured();
        const storedPath = uploaded
          ? await uploadFileToR2(jpgPath, r2Key(project.owner_email, project.id, "output", "thumbnail.jpg"), "image/jpeg")
          : jpgPath;
        await rm(clipPath, { force: true }).catch(() => undefined);
        if (uploaded) await rm(jpgPath, { force: true }).catch(() => undefined);
        updateProject(project.id, { thumbnail_path: storedPath });
        sendJson(res, 200, { ok: true, project: getProject(project.id) });
      } catch (error) {
        await rm(clipPath, { force: true }).catch(() => undefined);
        await rm(jpgPath, { force: true }).catch(() => undefined);
        sendJson(res, 500, { error: error instanceof Error ? error.message : String(error) });
      }
      return;
    }

    if (req.method === "DELETE" && projectMatch) {
      const user = requireUser(req, res);
      if (!user) return;
      const project = getUserProject(user.email, projectMatch[1]);
      if (!project) {
        sendJson(res, 404, { error: "Project not found" });
        return;
      }
      await moveToTrash(user.email, { projectIds: [project.id] }, sanitizeFileName);
      invalidateStatsCache(user.email);
      emitDesktopDataChanged();
      emitNotificationsChanged();
      sendJson(res, 200, { ok: true });
      return;
    }

    const trashMatch = url.pathname.match(/^\/api\/trash(?:\/([\w-]+)(\/restore)?)?$/);
    if (trashMatch) {
      await handleTrash(req, res, url, trashMatch[1], Boolean(trashMatch[2]));
      return;
    }

    const scenesMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/scenes$/);
    if (req.method === "GET" && scenesMatch) {
      const user = requireUser(req, res);
      if (!user) return;
      const project = getUserProject(user.email, scenesMatch[1]);
      if (!project) {
        sendJson(res, 404, { error: "Project not found" });
        return;
      }
      sendJson(res, 200, { scenes: listScenes(project.id) });
      return;
    }

    if (req.method === "POST" && scenesMatch) {
      const user = requireUser(req, res);
      if (!user) return;
      const project = getUserProject(user.email, scenesMatch[1]);
      if (!project) {
        sendJson(res, 404, { error: "Project not found" });
        return;
      }
      const body = await readJsonBody(req);
      const voiceText = (body as { voiceText?: string }).voiceText?.trim();
      if (!voiceText) {
        sendJson(res, 400, { error: "Missing voiceText" });
        return;
      }
      const scene = addProjectScene(project.id, { voiceText });
      sendJson(res, 201, { ok: true, scene });
      return;
    }

    const sceneMatch = url.pathname.match(/^\/api\/scenes\/([^/]+)$/);
    if (req.method === "PUT" && sceneMatch) {
      const user = requireUser(req, res);
      if (!user) return;
      const scene = getScene(sceneMatch[1]);
      if (!scene) {
        sendJson(res, 404, { error: "Scene not found" });
        return;
      }
      const project = getUserProject(user.email, scene.project_id);
      if (!project) {
        sendJson(res, 403, { error: "Scene does not belong to the current user" });
        return;
      }
      const body = await readJsonBody(req);
      const updated = updateScene(sceneMatch[1], {
        voice_text: typeof (body as { voiceText?: unknown }).voiceText === "string" ? (body as { voiceText: string }).voiceText : undefined,
        source_asset_id: typeof (body as { sourceAssetId?: unknown }).sourceAssetId === "string" ? (body as { sourceAssetId: string }).sourceAssetId : undefined,
        source_start: typeof (body as { sourceStart?: unknown }).sourceStart === "number" ? (body as { sourceStart: number }).sourceStart : undefined,
        source_end: typeof (body as { sourceEnd?: unknown }).sourceEnd === "number" ? (body as { sourceEnd: number }).sourceEnd : undefined,
      });
      sendJson(res, 200, { ok: true, scene: updated });
      return;
    }

    const sceneMoveMatch = url.pathname.match(/^\/api\/scenes\/([^/]+)\/move$/);
    if (req.method === "POST" && sceneMoveMatch) {
      const user = requireUser(req, res);
      if (!user) return;
      const scene = getScene(sceneMoveMatch[1]);
      if (!scene) {
        sendJson(res, 404, { error: "Scene not found" });
        return;
      }
      const project = getUserProject(user.email, scene.project_id);
      if (!project) {
        sendJson(res, 403, { error: "Scene does not belong to the current user" });
        return;
      }
      const body = await readJsonBody(req);
      const direction = (body as { direction?: string }).direction === "down" ? "down" : "up";
      const moved = moveScene(scene.id, direction);
      sendJson(res, 200, { ok: true, scene: moved, scenes: listScenes(project.id) });
      return;
    }

    if (req.method === "DELETE" && sceneMatch) {
      const user = requireUser(req, res);
      if (!user) return;
      const scene = getScene(sceneMatch[1]);
      if (!scene) {
        sendJson(res, 404, { error: "Scene not found" });
        return;
      }
      const project = getUserProject(user.email, scene.project_id);
      if (!project) {
        sendJson(res, 403, { error: "Scene does not belong to the current user" });
        return;
      }
      const deleted = deleteScene(sceneMatch[1]);
      sendJson(res, 200, { ok: true, scene: deleted });
      return;
    }

    const timelineMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/timeline$/);
    if (req.method === "GET" && timelineMatch) {
      const user = requireUser(req, res);
      if (!user) return;
      const project = getUserProject(user.email, timelineMatch[1]);
      if (!project) {
        sendJson(res, 404, { error: "Project not found" });
        return;
      }
      sendJson(res, 200, { tracks: listTracks(project.id), clips: listClips(project.id) });
      return;
    }

    const timelineTracksMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/timeline\/tracks$/);
    if (req.method === "POST" && timelineTracksMatch) {
      const user = requireUser(req, res);
      if (!user) return;
      const project = getUserProject(user.email, timelineTracksMatch[1]);
      if (!project) {
        sendJson(res, 404, { error: "Project not found" });
        return;
      }
      const body = await readJsonBody(req);
      const type = (body as { type?: string }).type;
      const label = (body as { label?: string }).label?.trim();
      const validTypes: TimelineTrackType[] = ["video", "overlay", "text", "subtitle", "voice", "music", "sfx", "transition", "effect", "marker"];
      if (!type || !validTypes.includes(type as TimelineTrackType) || !label) {
        sendJson(res, 400, { error: "Missing or invalid type/label" });
        return;
      }
      const track = addTrack(project.id, type as TimelineTrackType, label);
      sendJson(res, 201, { ok: true, track });
      return;
    }

    const timelineTrackMatch = url.pathname.match(/^\/api\/timeline-tracks\/([^/]+)$/);
    if (req.method === "PUT" && timelineTrackMatch) {
      const user = requireUser(req, res);
      if (!user) return;
      const track = getTrack(timelineTrackMatch[1]);
      if (!track) {
        sendJson(res, 404, { error: "Track not found" });
        return;
      }
      const project = getUserProject(user.email, track.project_id);
      if (!project) {
        sendJson(res, 403, { error: "Track does not belong to the current user" });
        return;
      }
      const body = await readJsonBody(req);
      const trackNumberField = (key: string) => (typeof (body as Record<string, unknown>)[key] === "number" ? (body as Record<string, number>)[key] : undefined);
      const trackStringField = (key: string) => (typeof (body as Record<string, unknown>)[key] === "string" ? (body as Record<string, string>)[key] : undefined);
      const updated = updateTrack(track.id, {
        label: typeof (body as { label?: unknown }).label === "string" ? (body as { label: string }).label : undefined,
        muted: typeof (body as { muted?: unknown }).muted === "boolean" ? ((body as { muted: boolean }).muted ? 1 : 0) : undefined,
        locked: typeof (body as { locked?: unknown }).locked === "boolean" ? ((body as { locked: boolean }).locked ? 1 : 0) : undefined,
        sub_pos_x: trackNumberField("subPosX"),
        sub_pos_y: trackNumberField("subPosY"),
        sub_width_pct: trackNumberField("subWidthPct"),
        sub_font_size: trackNumberField("subFontSize"),
        sub_color: trackStringField("subColor"),
        sub_bg_color: trackStringField("subBgColor"),
        sub_font_family: trackStringField("subFontFamily"),
        sub_stroke_width: trackNumberField("subStrokeWidth"),
        sub_stroke_color: trackStringField("subStrokeColor"),
      });
      sendJson(res, 200, { ok: true, track: updated });
      return;
    }

    if (req.method === "DELETE" && timelineTrackMatch) {
      const user = requireUser(req, res);
      if (!user) return;
      const track = getTrack(timelineTrackMatch[1]);
      if (!track) {
        sendJson(res, 404, { error: "Track not found" });
        return;
      }
      const project = getUserProject(user.email, track.project_id);
      if (!project) {
        sendJson(res, 403, { error: "Track does not belong to the current user" });
        return;
      }
      const deleted = deleteTrack(track.id);
      sendJson(res, 200, { ok: true, track: deleted });
      return;
    }

    const fromScenesMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/timeline\/from-scenes$/);
    if (req.method === "POST" && fromScenesMatch) {
      const user = requireUser(req, res);
      if (!user) return;
      const project = getUserProject(user.email, fromScenesMatch[1]);
      if (!project) { sendJson(res, 404, { error: "Project not found" }); return; }
      const body = await readJsonBody(req).catch(() => ({})) as { replace?: unknown };
      await layStoryOnTimeline(res, project, body.replace === true);
      return;
    }

    const translationsMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/translations$/);
    if ((req.method === "GET" || req.method === "POST") && translationsMatch) {
      const user = requireUser(req, res);
      if (!user) return;
      const project = getUserProject(user.email, translationsMatch[1]);
      if (!project) { sendJson(res, 404, { error: "Project not found" }); return; }
      await handleProjectTranslations(req, res, project);
      return;
    }

    const voiceLangMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/voice-langs(?:\/([A-Za-z-]+))?$/);
    if (voiceLangMatch) {
      const user = requireUser(req, res);
      if (!user) return;
      const project = getUserProject(user.email, voiceLangMatch[1]);
      if (!project || project.mode === "affiliate") { sendJson(res, 404, { error: "Project not found" }); return; }
      await handleVoiceLangs(req, res, project, voiceLangMatch[2], url.searchParams);
      return;
    }

    // Everything the export page shows for one project: last video, subtitles, post texts.
    const exportInfoMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/export-info$/);
    if (req.method === "GET" && exportInfoMatch) {
      const user = requireUser(req, res);
      if (!user) return;
      const project = getUserProject(user.email, exportInfoMatch[1]);
      if (!project) { sendJson(res, 404, { error: "Project not found" }); return; }
      const parts = readProjectParts(project) as Record<string, unknown>;
      const partText = (key: string) => String((parts[key] as { text?: unknown } | undefined)?.text ?? "").trim();
      const own = (key: string) => (typeof parts[key] === "string" ? (parts[key] as string).trim() : "");
      const lines = projectCues(project.id).map((c) => c.text);
      const ready = lines.length
        ? (await Promise.all(Object.keys(SUBTITLE_LANGS).map(async (code) => ((await missingLines(project.id, code, lines)).length ? "" : code)))).filter(Boolean)
        : [];
      sendJson(res, 200, {
        ok: true,
        video: getLatestVideoOfProject(project.id),
        subtitles: lines.length ? ["vi", ...ready] : [],
        post: { title: own("finalTitle") || partText("title"), description: own("description"), hashtags: own("hashtags") || partText("tags") },
      });
      return;
    }

    const subtitleFileMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/subtitles$/);
    if (req.method === "GET" && subtitleFileMatch) {
      const user = requireUser(req, res);
      if (!user) return;
      const project = getUserProject(user.email, subtitleFileMatch[1]);
      if (!project) { sendJson(res, 404, { error: "Project not found" }); return; }
      const cues = projectCues(project.id);
      if (!cues.length) { sendJson(res, 400, { error: "Dự án chưa có voice nên chưa có phụ đề. Tạo voice trước." }); return; }
      const asked = url.searchParams.get("lang");
      const lang = isSubtitleLang(asked) ? asked : "vi";
      if (asked === "all") { // every language that is complete, Vietnamese included
        const files = [{ name: "vi.srt", text: toSrt(cues) }];
        for (const code of Object.keys(SUBTITLE_LANGS)) {
          const texts = cues.map((c) => c.text);
          if ((await missingLines(project.id, code, texts)).length) continue;
          const done = await translateLines(project.id, code, texts, { gemini: false, name: "" });
          files.push({ name: `${code}.srt`, text: toSrt(cues.map((c, i) => ({ ...c, text: done[i] }))) });
        }
        res.writeHead(200, { "Content-Type": "application/zip", "Content-Disposition": 'attachment; filename="phu-de.zip"' });
        res.end(zipFiles(files));
        return;
      }
      let lines = cues;
      if (lang !== "vi") {
        try {
          const { worker } = readSubtitlePlan(getUserSettings(user.email).subtitle_plan);
          const translated = await translateLines(project.id, lang, cues.map((c) => c.text), { gemini: worker === "gemini", name: agentName(worker) });
          lines = cues.map((c, i) => ({ ...c, text: translated[i] }));
        } catch (error) {
          sendJson(res, 502, { error: error instanceof Error ? error.message : String(error) });
          return;
        }
      }
      res.writeHead(200, { "Content-Type": "application/x-subrip; charset=utf-8", "Content-Disposition": `attachment; filename="${lang}.srt"` });
      res.end(toSrt(lines));
      return;
    }

    const timelineClipsMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/timeline\/clips$/);
    if (req.method === "POST" && timelineClipsMatch) {
      const user = requireUser(req, res);
      if (!user) return;
      const project = getUserProject(user.email, timelineClipsMatch[1]);
      if (!project) {
        sendJson(res, 404, { error: "Project not found" });
        return;
      }
      const body = await readJsonBody(req) as Record<string, unknown>;
      const trackId = typeof body.trackId === "string" ? body.trackId : undefined;
      const label = typeof body.label === "string" ? body.label : undefined;
      const startTime = typeof body.startTime === "number" ? body.startTime : undefined;
      const duration = typeof body.duration === "number" ? body.duration : undefined;
      if (!trackId || !label || startTime === undefined || duration === undefined) {
        sendJson(res, 400, { error: "Missing trackId/label/startTime/duration" });
        return;
      }
      const track = getTrack(trackId);
      if (!track || track.project_id !== project.id) {
        sendJson(res, 404, { error: "Track not found" });
        return;
      }
      const clip = createClip({
        projectId: project.id,
        trackId,
        sceneId: typeof body.sceneId === "string" ? body.sceneId : undefined,
        sourceAssetId: typeof body.sourceAssetId === "string" ? body.sourceAssetId : undefined,
        label,
        textContent: typeof body.textContent === "string" ? body.textContent : undefined,
        startTime,
        duration,
        trimIn: typeof body.trimIn === "number" ? body.trimIn : undefined,
        trimOut: typeof body.trimOut === "number" ? body.trimOut : undefined,
      });
      sendJson(res, 201, { ok: true, clip });
      return;
    }

    const timelineClipMatch = url.pathname.match(/^\/api\/timeline-clips\/([^/]+)$/);
    if (req.method === "PUT" && timelineClipMatch) {
      const user = requireUser(req, res);
      if (!user) return;
      const clip = getClip(timelineClipMatch[1]);
      if (!clip) {
        sendJson(res, 404, { error: "Clip not found" });
        return;
      }
      const project = getUserProject(user.email, clip.project_id);
      if (!project) {
        sendJson(res, 403, { error: "Clip does not belong to the current user" });
        return;
      }
      const body = await readJsonBody(req) as Record<string, unknown>;
      if (typeof body.trackId === "string") {
        const targetTrack = getTrack(body.trackId);
        if (!targetTrack || targetTrack.project_id !== project.id) {
          sendJson(res, 400, { error: "Invalid trackId" });
          return;
        }
      }
      const numberField = (key: string) => (typeof body[key] === "number" ? (body[key] as number) : undefined);
      const nullableNumberField = (key: string) => (body[key] === null ? null : numberField(key));
      const stringField = (key: string) => (typeof body[key] === "string" ? (body[key] as string) : undefined);
      const updated = updateClip(clip.id, {
        track_id: stringField("trackId"),
        label: stringField("label"),
        text_content: stringField("textContent"),
        source_asset_id: stringField("sourceAssetId"),
        start_time: numberField("startTime"),
        duration: numberField("duration"),
        trim_in: numberField("trimIn"),
        trim_out: numberField("trimOut"),
        pos_x: numberField("posX"),
        pos_y: numberField("posY"),
        scale: numberField("scale"),
        rotation: numberField("rotation"),
        opacity: numberField("opacity"),
        volume: numberField("volume"),
        speed: numberField("speed"),
        animation: stringField("animation"),
        sub_font_size: numberField("subFontSize"),
        sub_color: stringField("subColor"),
        sub_font_family: stringField("subFontFamily"),
        brightness: numberField("brightness"),
        contrast: numberField("contrast"),
        saturation: numberField("saturation"),
        temperature: numberField("temperature"),
        fade_in: numberField("fadeIn"),
        fade_out: numberField("fadeOut"),
        reverse: numberField("reverse"),
        bg_blur: numberField("bgBlur"),
        normalize: numberField("normalize"),
        denoise: numberField("denoise"),
        flip: stringField("flip"),
        kf_scale_from: nullableNumberField("kfScaleFrom"),
        kf_scale_to: nullableNumberField("kfScaleTo"),
        kf_x_from: nullableNumberField("kfXFrom"),
        kf_x_to: nullableNumberField("kfXTo"),
        kf_y_from: nullableNumberField("kfYFrom"),
        kf_y_to: nullableNumberField("kfYTo"),
        freeze: numberField("freeze"),
        duck: numberField("duck"),
        volume_from: numberField("volumeFrom"),
        volume_to: numberField("volumeTo"),
        blend_mode: stringField("blendMode"),
        sub_stroke_width: numberField("subStrokeWidth"),
        sub_stroke_color: stringField("subStrokeColor"),
        fx_effect: stringField("fxEffect"),
        fx_json: typeof body.fxJson === "string" && body.fxJson.length <= 8000 ? body.fxJson : undefined,
        speed_mode: stringField("speedMode"),
        voice_fx: stringField("voiceFx"),
        eq_preset: stringField("eqPreset"),
      });
      sendJson(res, 200, { ok: true, clip: updated });
      return;
    }

    if (req.method === "DELETE" && timelineClipMatch) {
      const user = requireUser(req, res);
      if (!user) return;
      const clip = getClip(timelineClipMatch[1]);
      if (!clip) {
        sendJson(res, 404, { error: "Clip not found" });
        return;
      }
      const project = getUserProject(user.email, clip.project_id);
      if (!project) {
        sendJson(res, 403, { error: "Clip does not belong to the current user" });
        return;
      }
      const deleted = deleteClip(clip.id);
      sendJson(res, 200, { ok: true, clip: deleted });
      return;
    }

    const timelineRenderMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/timeline\/render$/);
    if (req.method === "POST" && timelineRenderMatch) {
      const user = requireUser(req, res);
      if (!user) return;
      const project = getUserProject(user.email, timelineRenderMatch[1]);
      if (!project) {
        sendJson(res, 404, { error: "Project not found" });
        return;
      }
      if (DISABLE_WEB_RENDER) {
        sendJson(res, 503, { error: webRenderBlockedMessage() });
        return;
      }
      const runningJob = getLatestJobForProject(project.id);
      if (runningJob && (runningJob.status === "queued" || runningJob.status === "running")) {
        sendJson(res, 409, { error: "Project already has a running job", job: runningJob });
        return;
      }
      const clips = listClips(project.id);
      if (clips.length === 0) {
        sendJson(res, 400, { error: "Timeline is empty — add at least one clip before rendering" });
        return;
      }
      const body = await readJsonBody(req);
      const job = createRenderJob(project.id);
      startTimelineRenderJob(project.id, job.id, (body as { quality?: unknown }).quality);
      sendJson(res, 202, { ok: true, project, job });
      return;
    }

    const timelineClipSplitMatch = url.pathname.match(/^\/api\/timeline-clips\/([^/]+)\/split$/);
    if (req.method === "POST" && timelineClipSplitMatch) {
      const user = requireUser(req, res);
      if (!user) return;
      const clip = getClip(timelineClipSplitMatch[1]);
      if (!clip) {
        sendJson(res, 404, { error: "Clip not found" });
        return;
      }
      const project = getUserProject(user.email, clip.project_id);
      if (!project) {
        sendJson(res, 403, { error: "Clip does not belong to the current user" });
        return;
      }
      const body = await readJsonBody(req);
      const atTime = (body as { atTime?: unknown }).atTime;
      if (typeof atTime !== "number") {
        sendJson(res, 400, { error: "Missing atTime" });
        return;
      }
      const result = splitClip(clip.id, atTime, (await loadTimelineFx()).splitExtra(clip, atTime - clip.start_time));
      if (!result) {
        sendJson(res, 400, { error: "Split point must be inside the clip" });
        return;
      }
      sendJson(res, 200, { ok: true, left: result.left, right: result.right });
      return;
    }

    const stabMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/stabilize$/);
    if (req.method === "POST" && stabMatch) {
      await handleStabilize(req, res, stabMatch[1]);
      return;
    }

    const sfxMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/sfx$/);
    if (req.method === "POST" && sfxMatch) {
      await handleCreatePresetSfx(req, res, sfxMatch[1]);
      return;
    }


    const deletePartFileMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/part-files\/([^/]+)\/([^/]+)$/);
    if (req.method === "DELETE" && deletePartFileMatch) {
      await handleDeletePartFile(req, res, deletePartFileMatch[1], deletePartFileMatch[2], deletePartFileMatch[3]);
      return;
    }
    const pullPartFilesMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/part-files\/pull-local$/);
    if (req.method === "POST" && pullPartFilesMatch) {
      await handlePullPartFilesLocal(req, res, pullPartFilesMatch[1]);
      return;
    }

    const directAssetUploadMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/assets\/direct-upload$/);
    if (req.method === "POST" && directAssetUploadMatch) {
      await handleCreateDirectAssetUpload(req, res, directAssetUploadMatch[1]);
      return;
    }

    const confirmAssetUploadMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/assets\/confirm-upload$/);
    if (req.method === "POST" && confirmAssetUploadMatch) {
      await handleConfirmDirectAssetUpload(req, res, confirmAssetUploadMatch[1]);
      return;
    }

    const assetsMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/assets$/);
    if (req.method === "GET" && assetsMatch) {
      const user = requireUser(req, res);
      if (!user) return;
      const project = getUserProject(user.email, assetsMatch[1]);
      if (!project) {
        sendJson(res, 404, { error: "Project not found" });
        return;
      }
      sendJson(res, 200, { assets: listAssets(project.id) });
      return;
    }

    if (req.method === "POST" && assetsMatch) {
      await handleUploadAsset(req, res, assetsMatch[1]);
      return;
    }

    // Files of every project of the user, for the picker of the Edit screen.
    if (req.method === "GET" && url.pathname === "/api/my-media") {
      const user = requireUser(req, res);
      if (!user) return;
      const titles = new Map<string, string | null>();
      const items = [];
      for (const asset of listAssetsForOwner(user.email)) {
        if (asset.trashed_at || !["video", "image", "audio"].includes(asset.type)) continue;
        if (!titles.has(asset.project_id)) titles.set(asset.project_id, getUserProject(user.email, asset.project_id)?.title ?? null);
        const title = titles.get(asset.project_id);
        if (title === null || title === undefined) continue;
        if (libraryFile(asset.file_path) || (!isR2Path(asset.file_path) && !existsSync(asset.file_path))) continue;
        items.push({ ...asset, project_title: title });
        if (items.length >= 400) break;
      }
      sendJson(res, 200, { assets: items });
      return;
    }

    // A file of another project gets its own copy here, so deleting either
    // project leaves the other one whole.
    const fromProjectMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/assets\/from-project$/);
    if (req.method === "POST" && fromProjectMatch) {
      const user = requireUser(req, res);
      if (!user) return;
      const projectId = fromProjectMatch[1];
      const body = (await readJsonBody(req).catch(() => ({}))) as { assetId?: unknown };
      const from = getAsset(String(body.assetId ?? ""));
      if (!getUserProject(user.email, projectId) || !from || !getUserProject(user.email, from.project_id)) {
        sendJson(res, 404, { error: "Không tìm thấy file hoặc dự án." });
        return;
      }
      let fetched = "";
      try {
        let path = from.local_path && existsSync(from.local_path) ? from.local_path : "";
        if (!path) {
          path = await localFileForRender(user.email, projectId, from.file_path, from.file_name);
          if (isR2Path(from.file_path)) fetched = path;
        }
        let stored = "";
        if (isR2Configured()) stored = await uploadFileToR2(path, r2Key(user.email, projectId, "source", from.file_name), from.mime_type);
        else {
          const dir = resolve(STORAGE_DIR, projectId, "source");
          await mkdir(dir, { recursive: true });
          stored = join(dir, `${Date.now()}-${sanitizeFileName(from.file_name)}`);
          await copyFile(path, stored);
        }
        sendJson(res, 201, { asset: createAsset({ projectId, type: from.type, fileName: from.file_name, mimeType: from.mime_type, filePath: stored, fileSize: from.file_size, duration: from.duration, category: "source" }) });
      } catch (error) {
        sendJson(res, 502, { error: `Không lấy được file: ${error instanceof Error ? error.message : "lỗi không rõ"}` });
      } finally {
        if (fetched) await rm(fetched).catch(() => {});
      }
      return;
    }

    const fromLibraryMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/assets\/from-library$/);
    if (req.method === "POST" && fromLibraryMatch) {
      await handleAddLibraryAsset(req, res, fromLibraryMatch[1]);
      return;
    }

    const videoGenStartMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/video-gen$/);
    if (req.method === "POST" && videoGenStartMatch) {
      await handleStartVideoGen(req, res, videoGenStartMatch[1]);
      return;
    }

    const videoGenPollMatch = url.pathname.match(/^\/api\/video-gen\/([^/]+)$/);
    if (req.method === "GET" && videoGenPollMatch) {
      await handlePollVideoGen(req, res, videoGenPollMatch[1]);
      return;
    }

    const captionsMatch = url.pathname.match(/^\/api\/assets\/([^/]+)\/captions$/);
    if (req.method === "POST" && captionsMatch) {
      const user = requireUser(req, res);
      if (!user) return;
      const asset = getAsset(captionsMatch[1]);
      if (!asset || !getUserProject(user.email, asset.project_id)) {
        sendJson(res, 404, { error: "Asset not found" });
        return;
      }
      const body = (await readJsonBody(req).catch(() => ({}))) as { scriptOnly?: unknown };
      let copy = "";
      try {
        const open = async () => {
          if (asset.local_path && existsSync(asset.local_path)) return asset.local_path;
          const path = await localFileForRender(user.email, asset.project_id, asset.file_path, asset.file_name);
          if (isR2Path(asset.file_path)) copy = path;
          return path;
        };
        sendJson(res, 200, await captionsForAsset(asset, user.email, open, body.scriptOnly === true));
      } catch (error) {
        sendJson(res, 502, { error: error instanceof Error ? error.message : "Không lấy được lời của file này." });
      } finally {
        if (copy) await rm(copy).catch(() => {});
      }
      return;
    }

    const assetMatch = url.pathname.match(/^\/api\/assets\/([^/]+)$/);
    if (req.method === "DELETE" && assetMatch) {
      const user = requireUser(req, res);
      if (!user) return;
      const asset = getAsset(assetMatch[1]);
      if (!asset) {
        sendJson(res, 404, { error: "Asset not found" });
        return;
      }
      if (!getUserProject(user.email, asset.project_id)) {
        sendJson(res, 403, { error: "Asset does not belong to the current user" });
        return;
      }
      const deleted = deleteAsset(asset.id);
      if (deleted?.file_path.startsWith("r2://")) {
        try {
          await deleteR2Object(deleted.file_path);
        } catch (error) {
          console.warn(`Failed to delete R2 object for asset ${deleted.id}:`, error);
        }
      }
      sendJson(res, 200, { ok: true, asset: deleted });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/render-jobs") {
      const user = requireUser(req, res);
      if (!user) return;
      sendJson(res, 200, { jobs: listRenderJobsForOwner(user.email) });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/drive/status") {
      const user = requireUser(req, res);
      if (!user) return;
      sendJson(res, 200, { connected: Boolean(await getGoogleRefreshTokenLive(user.email)) });
      return;
    }

    const driveUploadMatch = url.pathname.match(/^\/api\/render-jobs\/([^/]+)\/drive-upload$/);
    if (req.method === "POST" && driveUploadMatch) {
      const user = requireUser(req, res);
      if (!user) return;
      const job = getRenderJob(driveUploadMatch[1]);
      if (!job) {
        sendJson(res, 404, { error: "Render job not found" });
        return;
      }
      if (!getUserProject(user.email, job.project_id)) {
        sendJson(res, 403, { error: "Render job does not belong to the current user" });
        return;
      }
      if (job.drive_link) {
        sendJson(res, 200, { ok: true, alreadyUploaded: true, driveLink: job.drive_link, job: getRenderJob(job.id) });
        return;
      }
      if (!job.video_path) {
        sendJson(res, 400, { error: "Video này chưa có file xuất." });
        return;
      }
      if (isR2Path(job.video_path)) {
        sendJson(res, 400, { error: "Video này đã lưu trên cloud R2 rồi, không cần đẩy lên Drive." });
        return;
      }
      if (!existsSync(job.video_path)) {
        sendJson(res, 400, { error: "File video không nằm trên server này — video được render và lưu ở app PC. Hãy bấm Đẩy lên Drive ngay tại máy đang chứa file (app PC sau khi build lại bản exe có tính năng Drive)." });
        return;
      }
      const refreshToken = await getGoogleRefreshTokenLive(user.email);
      if (!refreshToken) {
        sendJson(res, 401, { error: "Chưa kết nối Google Drive. Vào Cài đặt → Kết nối Google Drive trước.", code: "DRIVE_NOT_CONNECTED" });
        return;
      }
      try {
        const accessToken = await getDriveAccessToken(refreshToken);
        const folderId = await ensureDriveFolder(accessToken, user.email);
        const project = getProject(job.project_id);
        const baseName = job.video_path.split(/[\\/]/).pop() || "video.mp4";
        const displayName = project?.title ? `${project.title} - ${baseName}` : baseName;
        const uploaded = await uploadFileToDrive(accessToken, folderId, job.video_path, displayName);
        updateRenderJob(job.id, { drive_file_id: uploaded.id, drive_link: uploaded.webViewLink });
        sendJson(res, 200, { ok: true, driveLink: uploaded.webViewLink, job: getRenderJob(job.id) });
      } catch (error) {
        sendJson(res, 502, { error: `Đẩy lên Google Drive thất bại: ${error instanceof Error ? error.message : String(error)}` });
      }
      return;
    }

    const jobMatch = url.pathname.match(/^\/api\/render-jobs\/([^/]+)$/);
    if (req.method === "GET" && jobMatch) {
      const user = requireUser(req, res);
      if (!user) return;
      const job = getRenderJob(jobMatch[1]);
      if (!job) {
        sendJson(res, 404, { error: "Render job not found" });
        return;
      }
      if (!getUserProject(user.email, job.project_id)) {
        sendJson(res, 403, { error: "Render job does not belong to the current user" });
        return;
      }
      sendJson(res, 200, jobResponse(job.project_id, job.id));
      return;
    }

    if (req.method === "DELETE" && jobMatch) {
      const user = requireUser(req, res);
      if (!user) return;
      const job = getRenderJob(jobMatch[1]);
      if (!job) {
        sendJson(res, 404, { error: "Render job not found" });
        return;
      }
      if (!getUserProject(user.email, job.project_id)) {
        sendJson(res, 403, { error: "Render job does not belong to the current user" });
        return;
      }
      // Deletes just the exported video file to free storage — deliberately
      // leaves output_dir (scene clips, per-scene voice mp3s, subtitles)
      // alone so a later re-render can still reuse that cache instead of
      // re-spending TTS/Pexels/Gemini calls redoing work that already
      // succeeded. The job row itself stays too (keeps render history).
      if (job.video_path) {
        try {
          if (isR2Path(job.video_path)) {
            await deleteR2Object(job.video_path);
          } else {
            await rm(job.video_path, { force: true });
          }
        } catch (error) {
          console.warn(`Failed to delete video for render job ${job.id}:`, error);
        }
      }
      updateRenderJob(job.id, { video_path: null });
      sendJson(res, 200, { ok: true, job: getRenderJob(job.id) });
      return;
    }

    const cancelMatch = url.pathname.match(/^\/api\/render-jobs\/([^/]+)\/cancel$/);
    if (req.method === "POST" && cancelMatch) {
      const user = requireUser(req, res);
      if (!user) return;
      const job = getRenderJob(cancelMatch[1]);
      if (!job) {
        sendJson(res, 404, { error: "Render job not found" });
        return;
      }
      if (!getUserProject(user.email, job.project_id)) {
        sendJson(res, 403, { error: "Render job does not belong to the current user" });
        return;
      }
      if (job.status === "completed" || job.status === "failed" || job.status === "cancelled") {
        sendJson(res, 409, { error: "Job is not cancellable", job });
        return;
      }
      updateRenderJob(job.id, {
        status: "cancelled",
        current_step: "Cancelled",
        finished_at: new Date().toISOString(),
      });
      updateProject(job.project_id, {
        status: "failed",
        error_message: "Render cancelled",
      });
      settleStuckParts(job.project_id);
      sendJson(res, 200, jobResponse(job.project_id, job.id));
      return;
    }

    // hukiai258.com is a separate public landing page for the Shopee affiliate
    // links (TikTok bio doesn't support Destination Links on this account yet)
    // — same backend/DB, different static page based on which domain the
    // request came in on. Everything else (the main app) is unaffected.
    const host = (req.headers.host ?? "").toLowerCase().replace(/:\d+$/, "");
    const isLandingDomain = host === "hukiai258.com" || host === "www.hukiai258.com";
    if (req.method === "GET" && isLandingDomain && !url.pathname.startsWith("/api/")) {
      await sendStatic(res, "/shop.html");
      return;
    }

    if (req.method === "GET" && !url.pathname.startsWith("/api/")) {
      await sendStatic(res, url.pathname);
      return;
    }

    if (req.method === "POST" && (url.pathname === "/create-video" || url.pathname === "/generate-script")) {
      if (url.pathname === "/generate-script") {
        const body = await readJsonBody(req);
        const prompt = body.prompt?.trim();
        if (!prompt) {
          sendJson(res, 400, { error: 'Missing "prompt" in JSON body' });
          return;
        }
        const selectedVoice = findVoiceOption(body.voiceId ?? body.voiceName);
        if (selectedVoice.status !== "ready") {
          sendJson(res, 400, {
            error: "Voice preset is not ready",
            voice: selectedVoice,
            nextStep: "Enable an OmniVoice / voice-clone API before using this preset.",
          });
          return;
        }
        const generated = await generateScriptFromPrompt(prompt, {
          voiceProvider: selectedVoice.provider,
          voiceName: selectedVoice.runtimeVoiceName,
          voiceSpeed: body.voiceSpeed,
        });
        sendJson(res, 200, {
          ok: true,
          rendered: false,
          title: generated.script.metadata.title,
          paths: { outputDir: resolve(generated.outputDir), scriptJson: resolve(generated.scriptPath) },
          scenes: generated.script.scenes.length,
        });
        return;
      }

      await handleCreateVideo(req, res);
      return;
    }

    sendJson(res, 404, { error: "Not found" });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    sendJson(res, 500, { error: message });
  }
}

const DEFAULT_VOICE_PREVIEW_TEXT = "Xin chào, chào mừng bạn đến với AI Video Studio.";

/** Pre-generates the default demo-phrase preview for every ready voice at
 *  startup, so the very first "nghe thử giọng" click a user makes is
 *  already served from cache instead of waiting on a live TTS call. */
async function warmVoicePreviewCache() {
  const previewDir = resolve("storage", "voice-previews");
  await mkdir(previewDir, { recursive: true });
  const textHash = createHash("sha1").update(DEFAULT_VOICE_PREVIEW_TEXT).digest("hex").slice(0, 16);
  for (const voice of getEffectiveVoiceOptions()) {
    if (voice.status !== "ready") continue;
    const previewPath = join(previewDir, `${voice.id}-1-${textHash}.mp3`);
    if (existsSync(previewPath)) continue;
    try {
      const client = createTtsClient(loadConfig(), { provider: voice.provider, voiceName: voice.runtimeVoiceName, speed: 1 });
      await client.generate(DEFAULT_VOICE_PREVIEW_TEXT, previewPath);
      console.log(`Warmed voice preview cache: ${voice.label}`);
    } catch (error) {
      console.log(`Voice preview warmup skipped for ${voice.label}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}

// --- Standalone voice generation jobs (real progress) -------------------
// The synchronous generate-adhoc endpoint gives the UI no progress signal,
// so the job variant below splits the text into sentence chunks and
// synthesizes them one by one: progress = finished chunks / total chunks.
// Chunks are kept small (~200 chars, 1-2 sentences) so even a short text
// has several progress steps instead of jumping straight to 100%.
// Jobs are in-memory only (a server restart drops them; the finished MP3
// still lands at the shared generate-adhoc cache path, so a retry after a
// restart is served from that cache instead of re-synthesizing).
type AdhocVoiceJob = {
  id: string;
  status: "running" | "done" | "error" | "cancelled";
  progress: number;
  error?: string;
  outPath: string;
  createdAt: number;
};
const adhocVoiceJobs = new Map<string, AdhocVoiceJob>();

function splitTextForProgress(text: string): string[] {
  const sentences = text.match(/[^.!?…\n]+[.!?…]*["”']?\s*/g)?.map((s) => s.trim()).filter(Boolean) ?? [];
  const chunks: string[] = [];
  let current = "";
  for (const sentence of sentences) {
    if (current && current.length + sentence.length + 1 > 200) {
      chunks.push(current);
      current = sentence;
    } else {
      current = current ? `${current} ${sentence}` : sentence;
    }
  }
  if (current) chunks.push(current);
  return chunks.length ? chunks : [text];
}

createServer((req, res) => {
  void handleRequest(req, res);
}).listen(PORT, () => {
  console.log(`AI video API listening on http://127.0.0.1:${PORT}`);
  console.log("POST /create-video with JSON body: { \"prompt\": \"...\" }");
  void warmVoicePreviewCache();
  // Batch 2026-12-08: clear voice/render jobs left "running" by a
  // previous process so they stop blocking retries with 409.
  try {
    const cleaned = cleanupStaleRenderJobs();
    if (cleaned) console.log(`[jobs] cleaned ${cleaned} stale queued/running job(s) on boot`);
  } catch (error) {
    console.error("[jobs] stale cleanup failed:", error instanceof Error ? error.message : String(error));
  }
  // Desktop instances only (no-op on production): hold the push line to
  // the web backend so Muse's results flow back in on their own.
  if (IS_PRODUCTION) {
    setInterval(() => void serverTrafficTick(), 60_000).unref();
    process.once("SIGTERM", () => { void serverTrafficTick(true).finally(() => process.exit(0)); });
  }
  if (isSupabaseConfigured()) void gate.probe().then(() => gate.start(GATE_FAST_MS, GATE_SLOW_MS), () => {});
  setInterval(() => void supabaseTrafficTick(), 60 * 60_000).unref();
  startDesktopEventsConsumer();
  startChannelAutoFetchScheduler();
  // Desktop instances only (no-op on production / when the file is
  // already here): pull the owner's minan_admin clone reference from
  // the server copy so a fresh machine can synthesize with it.
  void ensureMinanVoiceLocalOnBoot();
});
