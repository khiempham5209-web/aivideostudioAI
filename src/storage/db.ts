import { SUBTITLE_LANGS, subtitleKey } from "../subtitle-langs.js";
import { voiceStore } from "../voice-langs.js";
import { withWorkLog } from "../work-log.js";
import { addTraffic, putBackTraffic, takeTraffic, trafficDay } from "../server-traffic.js";
import { mkdirSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import os from "node:os";
import { Pool } from "pg";
import { mergeClientPrefs } from "../client-prefs.js";
import { friendlyJobError, noticeBody, noticeTitle, orderNotice } from "../notice-text.js";
import { classifyStorage, computeExpiresAt, type StorageClass } from "../cloud/storage-classes.js";

const require = createRequire(import.meta.url);
const { DatabaseSync } = require("node:sqlite") as {
  DatabaseSync: new (path: string) => {
    exec(sql: string): void;
    prepare(sql: string): {
      all(...params: unknown[]): unknown[];
      get(...params: unknown[]): unknown;
      run(...params: unknown[]): { lastInsertRowid?: number | bigint; changes?: number };
    };
  };
};

export type ProjectStatus = "draft" | "generating_script" | "rendering" | "completed" | "failed";
export type RenderJobStatus = "queued" | "running" | "completed" | "failed" | "cancelled";

export interface ProjectRecord {
  id: string;
  owner_email: string;
  title: string;
  topic: string;
  status: ProjectStatus;
  voice_id: string;
  voice_name: string;
  voice_speed: number;
  /** -12 to +12 semitones, 0 = no change. Only actually audible via
   *  applyVoiceAdjustments' ffmpeg post-processing — no TTS engine this app
   *  uses has native pitch control. */
  voice_pitch: number;
  /** 0-150 (percent), 100 = no change. Same post-processing caveat as pitch. */
  voice_volume: number;
  /** Cover-art thumbnail image (r2:// URI when R2 is configured, else a local
   *  disk path) — generated on demand by rendering a HyperFrames title-card
   *  template and extracting its last frame. Null until first generated. */
  thumbnail_path: string | null;
  /** Second voice for dialogue/Q&A-style scripts (see template-script-schema.ts's
   *  `voice2`/scene `speaker`). Null means single-voice mode — the default. */
  voice_2_id: string | null;
  voice_2_name: string | null;
  aspect_ratio: string;
  target_duration_sec: number;
  /** "auto" means target_duration_sec is just a generous token-budget
   *  headroom number, not a real target — the script prompt tells the AI to
   *  pick a length that actually fits the topic's natural depth instead of
   *  padding/trimming to hit a fixed number. Only meaningful for "content"
   *  mode; affiliate videos always use a fixed 60/90/120s target. */
  duration_mode: "fixed" | "auto";
  output_path: string | null;
  error_message: string | null;
  /** Product (from Kho sản phẩm) this project was generated from, if any. */
  product_id: string | null;
  /** Row number in the "KichBanYTB" Sheet tab this project was created
   *  from, if any — lets script generation write the result back to the
   *  right row, and lets the Voice page know to show the "Duyệt kịch bản"
   *  action that starts voice generation + marks that row done. */
  content_queue_row: number | null;
  /** Business mode chosen at creation — drives which script/CTA rules the
   *  AI must follow (see buildPrompt in prompt-to-script.ts). Not editable
   *  after creation: switching a project's business mode mid-flight would
   *  leave already-written scenes following the wrong rule set. */
  mode: "affiliate" | "content";
  /** Where an affiliate video will be posted — each platform gets a
   *  different CTA wording (see buildPrompt's platformCta). "generic" is the
   *  default for AI Content mode and for affiliate projects created before
   *  this field existed. */
  platform: "tiktok_shop" | "shopee_aff" | "generic";
  /** Review Center gate (plan A10): a project can render to "completed" and
   *  still not be postable — a human must look at the MP4 + script + any
   *  flagged claims and mark it "approved" (or "needs_fix") before it's
   *  "Ready to Post". Orthogonal to `status` on purpose: extending the
   *  render-pipeline status enum instead would touch every place that
   *  already branches on "completed" across the app for a concept only
   *  affiliate mode needs. */
  review_status: "pending" | "approved" | "needs_fix";
  /** Per-part production state for the step-divided production screens
   *  (Plan Project VIP mục 3 + 4): JSON of
   *  { voice|video|thumbnail|title|tags: { status, note?, updatedAt? },
   *    finalTitle?, hashtags?, description?, postedUrl? }.
   *  Statuses: todo | doing | waiting | done | error. Null until the
   *  production screen first saves a part state. */
  parts_json: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProductRecord {
  id: string;
  owner_email: string;
  item_id: string;
  product_name: string;
  shop_name: string | null;
  original_url: string | null;
  affiliate_url: string | null;
  variation: string | null;
  price_reference: string | null;
  commission_type: string | null;
  key_points: string | null;
  /** Sales evidence (Plan Project VIP mục 2): how much the marketplace
   *  shows as sold — free text as displayed ("10,2k", "324"), with the
   *  source + retrieval date kept separately in sold_source so a number
   *  is never shown without provenance. creator_count is how many
   *  creators already promote the same product (win criterion: under
   *  ~6,000); evidence_label flags weak evidence, e.g. "chưa đủ bằng
   *  chứng". All null until Muse actually found the data — the UI
   *  hides the evidence line entirely when these are empty. */
  sold_count: string | null;
  sold_source: string | null;
  creator_count: number | null;
  evidence_label: string | null;
  image_url: string | null;
  category: string | null;
  /** Ngách of the product (Sheet column R, Plan Project VIP mục 2) — free
   *  text like category, e.g. "Nhà sạch – Bếp gọn". Null until classified. */
  niche: string | null;
  status: string;
  video_file: string | null;
  tiktok_post_url: string | null;
  /** TikTok Shop Catalog product ID/link — used to tag this product natively
   *  when posting to TikTok (TikTok Shop videos don't route through the
   *  website like Shopee does, so original_url/affiliate_url aren't needed
   *  for a TikTok-only product). Independent of tiktok_post_url, which is
   *  the URL of one already-posted video, not the catalog entry. */
  tiktok_product_id: string | null;
  views_clicks_orders: string | null;
  commission: string | null;
  landing_clicks: number;
  /** Media Pack: extra product photos/videos beyond the single cover image_url,
   *  stored as a JSON array of URL strings (e.g. '["https://...","https://..."]'). */
  media_urls: string | null;
  /** AI-generated {features, targetAudience, usage, uncertainClaims} JSON —
   *  see generateProductFactSheet in prompt-to-script.ts. Null until the user
   *  runs "Tạo Fact Sheet bằng AI" at least once. */
  fact_sheet_json: string | null;
  /** Human Approval gate (plan section A3): 0 until a person has reviewed the
   *  AI-generated fact sheet, 1 once approved. Scripts can still be generated
   *  from an unapproved sheet — this is a soft compliance flag, not a hard
   *  block, since most existing products predate this field. */
  fact_sheet_approved: number;
  /** True once the owner has pinned this product to the top of the public
   *  storefront (no visible "pinned" label — just reorders it). pinned_at
   *  drives ordering among multiple pinned products (most recent first). */
  pinned: number;
  pinned_at: string | null;
  /** Plan Project VIP mục 2: 'main' = in the real warehouse (shown on the
   *  public hukiai258.com storefront), 'pending' = waiting in the approval
   *  area — only rows with complete name/price/image may move to 'main'. */
  approval_state: "main" | "pending";
  created_at: string;
  updated_at: string;
}

export interface UserRecord {
  email: string;
  name: string;
  picture: string | null;
  provider: string;
  google_refresh_token: string | null;
  created_at: string;
  updated_at: string;
}

export interface SessionRecord {
  id: string;
  email: string;
  expires_at: string;
  created_at: string;
  /** Device-registry row this session was bound to at register time
   *  (remote logout). NULL = not bound yet (fresh login, or a session
   *  from before device binding existed). */
  device_id: string | null;
  updated_at: string;
  must_change_password?: number;
}

export interface UserSettingsRecord {
  email: string;
  storage_quota_bytes: number;
  credits: number;
  default_language: string;
  default_ratio: string;
  default_quality: string;
  theme: string;
  ui_scale: number;
  storage_mode: string;
  save_root: string | null;
  nav_config: string | null;
  /** Số tab hiện ở thanh bên (5–15) — synced per-account like nav_config.
   *  Null = the client has never saved it (frontend keeps its
   *  localStorage/default 9). */
  nav_visible_count: number | null;
  /** Epoch ms of the client's most recent settings save (F1c newest-wins):
   *  loadSettings compares it against the browser's local timestamp and,
   *  when the local copy is newer, re-PUTs local state to heal the server
   *  instead of letting a stale server row clobber newer local edits.
   *  Null = never stamped. */
  client_saved_at: number | null;
  speech_normalize: number;
  /** Tiếng "ding" khi có thông báo mới / Muse trả lời Chat AI (1 = bật,
   *  mặc định). Cài đặt CHUNG theo tài khoản, đồng bộ mọi máy — khác tỉ lệ
   *  hiển thị vốn riêng từng máy. */
  notif_sound: number;
  /** Tự lấy số liệu kênh TikTok mỗi ngày (1 = bật) + giờ Asia/Saigon
   *  "HH:MM" + ngày chạy gần nhất "YYYY-MM-DD" để chạy đúng 1 lần/ngày. */
  channel_auto_fetch: number;
  channel_auto_time: string;
  channel_auto_last_run: string | null;
  /** Cấu hình tự lấy số liệu 2 nguồn JSON:
   *  {api:{enabled,times[]},bot:{enabled,times[]}} — null = chưa set,
   *  suy từ channel_auto_fetch/time cũ (API). */
  channel_auto_config: string | null;
  /** Link kênh, nền tảng thêm và thứ tự tag: { links, extra, order }. */
  channel_links: string | null;
  voice_default: string | null;
  /** JSON {langs, worker, auto, savedAt}: see subtitle-langs.ts. */
  subtitle_plan: string | null;
  agent_hours: string | null;
  /** Kiểu nền: classic | flat | glass | n-line … n-accent; trống = classic. */
  ui_look: string | null;
  /** Kiểu hình mặc định cho Story mới (src/image-styles.ts); null = theo Bộ quy tắc Story. */
  image_style: string | null;
  /** "acting" | "clip"; null = acting when this machine can make it. */
  scene_motion: string | null;
  /** Map "api:HH:MM"|"bot:HH:MM" -> "YYYY-MM-DD" đã chạy, chống trùng
   *  theo từng khung giờ trong ngày. */
  channel_auto_runs: string | null;
  /** Bộ quy tắc video sản phẩm (Plan Project VIP mục 4, Việc 2) — free text
   *  the owner edits in Cài đặt tài khoản. Null = use DEFAULT_PRODUCT_RULES. */
  product_rules: string | null;
  /** Bộ quy tắc Story the owner edits in Cài đặt. Null = DEFAULT_STORY_RULES. */
  story_rules: string | null;
  /** Theme colors JSON (custom UI colors: accent/bg/text/line/panel/tag +
   *  saved custom palette colors) set from Cài đặt → Giao diện. Null = the
   *  client has never saved custom colors (built-in defaults apply). */
  theme_colors: string | null;
  /** Client prefs JSON: mọi setting giao diện/lựa chọn trước đây chỉ nằm
   *  localStorage (nguồn xử lý, cỡ trang, mặc định form tạo, AI Prompt,
   *  mẫu clip, tùy chọn Edit...) — đồng bộ theo tài khoản để đổi domain/
   *  máy vẫn nguyên setting. Ngoại lệ duy nhất: tỉ lệ hiển thị riêng
   *  từng máy (avs_display_scale) KHÔNG vào đây. */
  client_prefs: string | null;
  /** Per-field edit stamps JSON {field: ISO} — fixed schedule config
   *  (channel_auto_*) only changes when edited directly; unrelated
   *  settings saves must never overwrite it (2026-12-09). */
  field_stamps_json?: string | null;
  created_at: string;
  updated_at: string;
}

/** Default Bộ quy tắc video sản phẩm (Plan Project VIP mục 4) — Khieme's
 *  locked production rules for affiliate product videos. Stored per-user in
 *  user_settings.product_rules once he edits them; until then this default
 *  is what script generation uses. Keep in sync with the rules Muse applies
 *  in chat / the "Video bán hàng sản phẩm" tool. */
export const DEFAULT_PRODUCT_RULES = [
  "QUY TẮC SẢN XUẤT VIDEO SẢN PHẨM (bắt buộc, áp dụng cho mọi kịch bản sản phẩm):",
  "1. NHÂN VẬT: chỉ dùng nhân vật Ômaichi — danh tính cố định từ ảnh tham chiếu (khuôn mặt, tóc dài nâu có mái, vóc dáng). Trang phục THAY ĐỔI theo từng video/brief cho phù hợp sản phẩm và bối cảnh, không mặc định một bộ cho mọi video; brief ghi rõ trang phục nào thì làm đúng brief đó.",
  "2. SẢN PHẨM: bám sát đúng ngoại hình sản phẩm từ ảnh sản phẩm gốc (màu, hình dáng, bao bì, logo) ở MỌI cảnh — không tự biến thể, không đổi màu/đổi kiểu giữa các cảnh.",
  "3. HÌNH ẢNH THỰC: phong cách quay bằng điện thoại, ánh sáng tự nhiên, da thật có texture, môi trường đời thường — tuyệt đối không phong cách 3D/render/nhựa/virtual.",
  "4. GIỌNG ĐỌC MẶC ĐỊNH: giọng clone của chủ kênh (minan, chạy VieNeu trên máy PC) — kịch bản viết để đọc bằng giọng này.",
  "5. LỜI THOẠI: lời thoại đã được chốt/duyệt thì giữ NGUYÊN VĂN khi đưa vào sản xuất, không paraphrase, không tự thêm bớt câu.",
  "6. CẤU TRÚC: product-first (sản phẩm và vấn đề của khách xuất hiện ngay từ hook), tổng độ dài canh 35–120 giây, không bịa trải nghiệm cá nhân (không nói kiểu 'mình đã dùng thử') — chỉ nói đúng thông tin sản phẩm thật được cung cấp.",
].join("\n");

export interface RenderJobRecord {
  id: string;
  project_id: string;
  status: RenderJobStatus;
  progress: number;
  current_step: string;
  output_dir: string | null;
  script_path: string | null;
  video_path: string | null;
  audio_path: string | null;
  drive_file_id: string | null;
  drive_link: string | null;
  /** 1 once the user confirms the finished video is saved on their PC —
   *  the storage sweeper must never auto-delete a final before this is set. */
  local_saved: number;
  /** Two-stage trash for the final video (see AssetRecord.trashed_at). */
  trashed_at: string | null;
  error_message: string | null;
  started_at: string | null;
  finished_at: string | null;
  created_at: string;
  updated_at: string;
}

export type VideoGenJobStatus = "pending" | "running" | "completed" | "failed";

/** A Veo3 (Gemini API generateVideos) generation job — tracks the async
 *  operation name returned by Google so a later poll can pick it back up
 *  from a fresh HTTP request (the SDK's own Operation object isn't
 *  something we can keep in memory between requests). */
export interface VideoGenJobRecord {
  id: string;
  project_id: string;
  scene_id: string | null;
  clip_id: string | null;
  prompt: string;
  status: VideoGenJobStatus;
  operation_name: string | null;
  asset_id: string | null;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

export interface AssetRecord {
  id: string;
  project_id: string;
  type: "video" | "audio" | "image" | "other";
  file_name: string;
  mime_type: string;
  file_path: string;
  local_path: string | null;
  proxy_path: string | null;
  /** R2 retention class (see src/cloud/storage-classes.ts). Legacy rows
   *  default to "project_asset" — the class that is never auto-deleted. */
  storage_class: StorageClass;
  /** When a temp class (proxy/exchange_tmp/draft) becomes deletable. */
  expires_at: string | null;
  /** Two-stage trash: set when the user approves cleanup; the object is
   *  only permanently deleted after the 7-day grace (or immediate confirm). */
  trashed_at: string | null;
  /** 1 once the user confirms a local (PC) copy exists. */
  local_saved: number;
  file_size: number;
  duration: number | null;
  created_at: string;
  updated_at?: string | null;
}

export interface SceneRecord {
  id: string;
  project_id: string;
  scene_key: string;
  scene_order: number;
  scene_type: string;
  voice_text: string;
  template_id: string;
  source_asset_id: string | null;
  source_start: number | null;
  source_end: number | null;
  /** Actual TTS-measured duration in seconds, filled in after "Tạo MP3" — lets
   *  subtitle timing anchor to real audio instead of a word-count guess. */
  voice_duration_sec: number | null;
  /** AI-generated stock search keywords (2-4 English words) for this scene,
   *  from script generation — reused at render time for real Pexels matches. */
  visual_query: string | null;
  /** Which of the project's up to 2 voices narrates this scene ("A" or "B") —
   *  see ProjectRecord.voice_2_id. Null/"A" behaves the same as single-voice. */
  speaker: string | null;
  created_at: string;
  updated_at: string;
}

export type TimelineTrackType = "video" | "overlay" | "text" | "subtitle" | "voice" | "music" | "sfx" | "transition" | "effect" | "marker";

export interface TimelineTrackRecord {
  id: string;
  project_id: string;
  track_type: TimelineTrackType;
  label: string;
  track_order: number;
  muted: number;
  locked: number;
  sub_pos_x: number;
  sub_pos_y: number;
  sub_width_pct: number;
  sub_font_size: number;
  sub_color: string;
  sub_bg_color: string;
  sub_font_family: string;
  sub_stroke_width: number;
  sub_stroke_color: string;
  created_at: string;
  updated_at: string;
}

export interface TimelineClipRecord {
  id: string;
  track_id: string;
  project_id: string;
  scene_id: string | null;
  source_asset_id: string | null;
  label: string;
  text_content: string | null;
  start_time: number;
  duration: number;
  trim_in: number;
  trim_out: number;
  pos_x: number;
  pos_y: number;
  scale: number;
  rotation: number;
  opacity: number;
  volume: number;
  speed: number;
  animation: string;
  sub_font_size: number;
  sub_color: string;
  sub_font_family: string;
  brightness: number;
  contrast: number;
  saturation: number;
  temperature: number;
  fade_in: number;
  fade_out: number;
  reverse: number;
  bg_blur: number;
  normalize: number;
  denoise: number;
  flip: string;
  kf_scale_from: number | null;
  kf_scale_to: number | null;
  kf_x_from: number | null;
  kf_x_to: number | null;
  kf_y_from: number | null;
  kf_y_to: number | null;
  fx_effect: string;
  speed_mode: string;
  voice_fx: string;
  eq_preset: string;
  freeze: number;
  duck: number;
  volume_from: number;
  volume_to: number;
  blend_mode: string;
  sub_stroke_width: number;
  sub_stroke_color: string;
  /** JSON of the newer look settings (filter, adjust, animations, crop, text
   *  style...). Shape and meaning live in public/assets/timeline-fx.js. */
  fx_json: string;
  created_at: string;
  updated_at: string;
}

export const DEFAULT_TIMELINE_TRACKS: Array<{ type: TimelineTrackType; label: string }> = [
  { type: "video", label: "Video 1" },
  { type: "overlay", label: "Video 2 / Overlay" },
  { type: "text", label: "Text" },
  { type: "subtitle", label: "Subtitle" },
  { type: "voice", label: "Voice" },
  { type: "music", label: "Music" },
  { type: "sfx", label: "SFX" },
  { type: "transition", label: "Transition" },
  { type: "effect", label: "Color / Effect" },
  { type: "marker", label: "AI Marker" },
];

const DB_PATH = resolve("data", "app.db");
mkdirSync(dirname(DB_PATH), { recursive: true });

const db = new DatabaseSync(DB_PATH);
// Another program reading the file for a moment must not fail a long job.
db.exec("PRAGMA busy_timeout = 8000");
// node:sqlite turns foreign-key enforcement ON by default (Node 26 in the
// desktop base pack). The whole data layer assumes it is OFF: the startup
// Postgres restore replaces tables parent-first (DELETE FROM users/projects
// while sessions/scenes/tracks still point at them) and the bridge merge
// upserts child rows whose parent may not be local yet. With enforcement on,
// those replaces failed with "FOREIGN KEY constraint failed" on every boot of
// any machine with existing data, leaving users/user_settings/projects/
// timeline_tracks/sessions stale. Child cleanup is done explicitly
// (deleteProject etc.), so referential integrity doesn't rely on SQLite.
db.exec("PRAGMA foreign_keys = OFF");

db.exec(`
  CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    owner_email TEXT NOT NULL DEFAULT 'local@device',
    title TEXT NOT NULL,
    topic TEXT NOT NULL,
    status TEXT NOT NULL,
    voice_id TEXT NOT NULL,
    voice_name TEXT NOT NULL,
    voice_speed REAL NOT NULL,
    voice_pitch REAL NOT NULL DEFAULT 0,
    voice_volume REAL NOT NULL DEFAULT 100,
    thumbnail_path TEXT,
    voice_2_id TEXT,
    voice_2_name TEXT,
    aspect_ratio TEXT NOT NULL DEFAULT '9:16',
    target_duration_sec INTEGER NOT NULL DEFAULT 120,
    duration_mode TEXT NOT NULL DEFAULT 'fixed',
    output_path TEXT,
    error_message TEXT,
    product_id TEXT,
    content_queue_row INTEGER,
    mode TEXT NOT NULL DEFAULT 'content',
    platform TEXT NOT NULL DEFAULT 'generic',
    review_status TEXT NOT NULL DEFAULT 'pending',
    parts_json TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS users (
    email TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    picture TEXT,
    provider TEXT NOT NULL,
    google_refresh_token TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    device_id TEXT,
    updated_at TEXT,
    FOREIGN KEY(email) REFERENCES users(email)
  );

  -- Local login (self-set password and/or TOTP authenticator secret) — a
  -- faster stand-in for real Google OAuth on the desktop app, since typing
  -- a real Google password every time is slow and this app never actually
  -- needs Google's identity, just a per-device gate. password_hash is
  -- "scrypt:<salt-hex>:<hash-hex>", never the plain password.
  CREATE TABLE IF NOT EXISTS local_auth (
    email TEXT PRIMARY KEY,
    display_name TEXT NOT NULL,
    password_hash TEXT,
    totp_secret TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY(email) REFERENCES users(email)
  );

  -- Email login codes (Resend): hashed 6-digit code, 10-min expiry.
  -- Mirrored to Neon: a redeploy between send and verify must not
  -- report a fresh code as expired.
  CREATE TABLE IF NOT EXISTS login_email_codes (
    email TEXT PRIMARY KEY,
    code_hash TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    last_sent_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT
  );

  -- Long-lived, not a session: lets an already-connected desktop install
  -- silently re-sync its own config (new secrets, updated keys) on every
  -- launch, without repeating the interactive browser handshake each time.
  CREATE TABLE IF NOT EXISTS device_tokens (
    token TEXT PRIMARY KEY,
    email TEXT NOT NULL,
    device_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT,
    FOREIGN KEY(email) REFERENCES users(email)
  );

  CREATE TABLE IF NOT EXISTS user_settings (
    email TEXT PRIMARY KEY,
    storage_quota_bytes INTEGER NOT NULL,
    credits INTEGER NOT NULL,
    default_language TEXT NOT NULL,
    default_ratio TEXT NOT NULL,
    default_quality TEXT NOT NULL,
    theme TEXT NOT NULL DEFAULT 'dark',
    ui_scale REAL NOT NULL DEFAULT 1,
    storage_mode TEXT NOT NULL DEFAULT 'server',
    save_root TEXT,
    nav_config TEXT,
    nav_visible_count INTEGER,
    client_saved_at INTEGER,
    speech_normalize INTEGER NOT NULL DEFAULT 1,
    notif_sound INTEGER NOT NULL DEFAULT 1,
    channel_auto_fetch INTEGER NOT NULL DEFAULT 0,
    channel_auto_time TEXT NOT NULL DEFAULT '07:00',
    channel_auto_last_run TEXT,
    channel_auto_config TEXT,
    channel_links TEXT,
    voice_default TEXT,
    subtitle_plan TEXT,
    agent_hours TEXT,
    ui_look TEXT,
    image_style TEXT,
    scene_motion TEXT,
    channel_auto_runs TEXT,
    product_rules TEXT,
    story_rules TEXT,
    theme_colors TEXT,
    client_prefs TEXT,
    field_stamps_json TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY(email) REFERENCES users(email)
  );

  CREATE TABLE IF NOT EXISTS render_jobs (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    status TEXT NOT NULL,
    progress INTEGER NOT NULL,
    current_step TEXT NOT NULL,
    output_dir TEXT,
    script_path TEXT,
    video_path TEXT,
    audio_path TEXT,
    drive_file_id TEXT,
    drive_link TEXT,
    local_saved INTEGER NOT NULL DEFAULT 0,
    trashed_at TEXT,
    error_message TEXT,
    started_at TEXT,
    finished_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY(project_id) REFERENCES projects(id)
  );

  CREATE TABLE IF NOT EXISTS video_gen_jobs (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    scene_id TEXT,
    clip_id TEXT,
    prompt TEXT NOT NULL,
    status TEXT NOT NULL,
    operation_name TEXT,
    asset_id TEXT,
    error_message TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY(project_id) REFERENCES projects(id)
  );

  CREATE TABLE IF NOT EXISTS assets (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    type TEXT NOT NULL,
    file_name TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    file_path TEXT NOT NULL,
    local_path TEXT,
    proxy_path TEXT,
    storage_class TEXT NOT NULL DEFAULT 'project_asset',
    expires_at TEXT,
    trashed_at TEXT,
    local_saved INTEGER NOT NULL DEFAULT 0,
    file_size INTEGER NOT NULL,
    duration REAL,
    created_at TEXT NOT NULL,
    FOREIGN KEY(project_id) REFERENCES projects(id)
  );

  CREATE TABLE IF NOT EXISTS scenes (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    scene_key TEXT NOT NULL,
    scene_order INTEGER NOT NULL,
    scene_type TEXT NOT NULL,
    voice_text TEXT NOT NULL,
    template_id TEXT NOT NULL,
    source_asset_id TEXT,
    source_start REAL,
    source_end REAL,
    voice_duration_sec REAL,
    visual_query TEXT,
    speaker TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY(project_id) REFERENCES projects(id)
  );

  CREATE TABLE IF NOT EXISTS timeline_tracks (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    track_type TEXT NOT NULL,
    label TEXT NOT NULL,
    track_order INTEGER NOT NULL,
    muted INTEGER NOT NULL DEFAULT 0,
    locked INTEGER NOT NULL DEFAULT 0,
    sub_pos_x REAL NOT NULL DEFAULT 0,
    sub_pos_y REAL NOT NULL DEFAULT 0,
    sub_width_pct REAL NOT NULL DEFAULT 70,
    sub_font_size REAL NOT NULL DEFAULT 16,
    sub_color TEXT NOT NULL DEFAULT '#ffffff',
    sub_bg_color TEXT NOT NULL DEFAULT 'rgba(0,0,0,0.55)',
    sub_font_family TEXT NOT NULL DEFAULT 'Segoe UI, Arial, sans-serif',
    sub_stroke_width REAL NOT NULL DEFAULT 2,
    sub_stroke_color TEXT NOT NULL DEFAULT '#000000',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY(project_id) REFERENCES projects(id)
  );

  CREATE TABLE IF NOT EXISTS products (
    id TEXT PRIMARY KEY,
    owner_email TEXT NOT NULL,
    item_id TEXT NOT NULL,
    product_name TEXT NOT NULL,
    shop_name TEXT,
    original_url TEXT,
    affiliate_url TEXT,
    variation TEXT,
    price_reference TEXT,
    commission_type TEXT,
    key_points TEXT,
    image_url TEXT,
    category TEXT,
    niche TEXT,
    rating TEXT,
    sold_count TEXT,
    sold_source TEXT,
    creator_count INTEGER,
    evidence_label TEXT,
    status TEXT NOT NULL DEFAULT 'Chưa tạo',
    video_file TEXT,
    tiktok_post_url TEXT,
    tiktok_product_id TEXT,
    views_clicks_orders TEXT,
    commission TEXT,
    landing_clicks INTEGER NOT NULL DEFAULT 0,
    media_urls TEXT,
    fact_sheet_json TEXT,
    fact_sheet_approved INTEGER NOT NULL DEFAULT 0,
    pinned INTEGER NOT NULL DEFAULT 0,
    pinned_at TEXT,
    approval_state TEXT NOT NULL DEFAULT 'main',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  -- Plan Project VIP mục 1: channel metric snapshots (totals only, each row
  -- is one reading with its source flagged: Chrome | API | Nhập tay).
  CREATE TABLE IF NOT EXISTS channel_snapshots (
    id TEXT PRIMARY KEY,
    owner_email TEXT NOT NULL,
    platform TEXT NOT NULL,
    channel_name TEXT,
    followers INTEGER,
    video_count INTEGER,
    total_likes INTEGER,
    total_views INTEGER,
    source TEXT NOT NULL DEFAULT 'Nhập tay',
    created_at TEXT NOT NULL
  );

  -- Plan Project VIP: work handed to Muse through the app (same idea as
  -- the KichBanYTB content queue, generalized). kind:
  -- channel_reload | product_search | story_key | aff_script. Muse picks
  -- pending rows up through the bridge endpoints and completes them there.
  CREATE TABLE IF NOT EXISTS claude_requests (
    id TEXT PRIMARY KEY,
    owner_email TEXT NOT NULL,
    kind TEXT NOT NULL,
    payload_json TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'pending',
    result_note TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  -- Plan Project VIP mục 5: precomputed /api/ops-stats results, one row per
  -- (owner, range). The stats page must open instantly from stored numbers
  -- and only recompute in the background / on explicit refresh — never make
  -- the user wait for a full recompute on every page open.
  CREATE TABLE IF NOT EXISTS stats_cache (
    owner_email TEXT NOT NULL,
    range_key TEXT NOT NULL,
    payload TEXT NOT NULL,
    computed_at TEXT NOT NULL,
    PRIMARY KEY (owner_email, range_key)
  );

  -- Device registry (2026-12-07): the server knows which machines the
  -- account runs on and each machine's declared display scale (PC 27"
  -- 100%, laptop 14" smaller). Scale itself applies locally per machine
  -- (localStorage avs_display_scale); this table is visibility only.
  -- It is light metadata, so it merges/restores like the other metadata
  -- tables — unlike auth tables (users/local_auth/device_tokens/
  -- sessions), which stay unmerged on purpose. No secrets here.
  CREATE TABLE IF NOT EXISTS devices (
    id TEXT PRIMARY KEY,
    owner_email TEXT NOT NULL,
    name TEXT,
    platform TEXT,
    display_scale INTEGER NOT NULL DEFAULT 100,
    local_ip TEXT,
    app_version TEXT,
    last_seen_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    revoked_at TEXT
  );

  -- Unified notifications (2026-12-07): ONE bell for every event —
  -- Muse results (claude_requests done/failed), render terminal
  -- states, desktop update available, sync errors. Read state is
  -- server-side per account (read_at NULL = unread) so reading on
  -- the laptop clears the badge on the home PC. Light metadata:
  -- restores/merges/mirrors like devices; no secrets. dedupe_key
  -- makes the same event create exactly one row even when two
  -- machines observe it (id is derived from owner+dedupe_key).
  CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY,
    owner_email TEXT NOT NULL,
    kind TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT,
    link_page TEXT,
    link_id TEXT,
    dedupe_key TEXT,
    read_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  -- Chat AI read markers (2026-12-07): per account+thread "read up
  -- to" timestamp for the Chat AI unread badge. Muse (assistant)
  -- messages newer than the marker count as unread; opening Chat AI
  -- advances the marker. Synced like notifications so the badge
  -- clears on every machine.
  CREATE TABLE IF NOT EXISTS chat_read_markers (
    owner_email TEXT NOT NULL,
    thread_id TEXT NOT NULL,
    last_read_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (owner_email, thread_id)
  );

  -- TikTok API connection (2026-12-07): OAuth tokens for the owner's
  -- own TikTok account (Login Kit scopes user.info.basic,
  -- user.info.stats, video.list) so Quản lý kênh can read channel
  -- totals through the official API instead of Chrome. TOKENS ARE
  -- SECRETS: server-side only, never sent to the frontend, never
  -- logged. Mirrored/restored/merged like notifications so the
  -- connection survives Render redeploys and every owner machine
  -- sees the same connected state; the client SECRET stays in
  -- Render env only and is never stored here or synced to the exe.
  -- Agents the owner connected besides Muse (2026-12-18). Only a hash of
  -- each token is kept; removed agents stay so old work keeps its name.
  CREATE TABLE IF NOT EXISTS agents (
    id TEXT PRIMARY KEY,
    owner_email TEXT NOT NULL,
    name TEXT NOT NULL,
    token_hash TEXT NOT NULL,
    token_hint TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    last_seen_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS tiktok_connections (
    owner_email TEXT PRIMARY KEY,
    open_id TEXT,
    display_name TEXT,
    avatar_url TEXT,
    access_token TEXT NOT NULL,
    refresh_token TEXT,
    scope TEXT,
    access_expires_at TEXT,
    refresh_expires_at TEXT,
    connected_at TEXT NOT NULL,
    last_sync_at TEXT,
    last_error TEXT,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS page_views (
    id TEXT PRIMARY KEY,
    path TEXT NOT NULL,
    visited_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS site_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS timeline_clips (
    id TEXT PRIMARY KEY,
    track_id TEXT NOT NULL,
    project_id TEXT NOT NULL,
    scene_id TEXT,
    source_asset_id TEXT,
    label TEXT NOT NULL,
    text_content TEXT,
    start_time REAL NOT NULL,
    duration REAL NOT NULL,
    trim_in REAL NOT NULL DEFAULT 0,
    trim_out REAL NOT NULL DEFAULT 0,
    pos_x REAL NOT NULL DEFAULT 0,
    pos_y REAL NOT NULL DEFAULT 0,
    scale REAL NOT NULL DEFAULT 100,
    rotation REAL NOT NULL DEFAULT 0,
    opacity REAL NOT NULL DEFAULT 100,
    volume REAL NOT NULL DEFAULT 100,
    speed REAL NOT NULL DEFAULT 1,
    animation TEXT NOT NULL DEFAULT 'none',
    sub_font_size REAL NOT NULL DEFAULT 16,
    sub_color TEXT NOT NULL DEFAULT '#ffffff',
    sub_font_family TEXT NOT NULL DEFAULT 'Segoe UI, Arial, sans-serif',
    brightness REAL NOT NULL DEFAULT 100,
    contrast REAL NOT NULL DEFAULT 100,
    saturation REAL NOT NULL DEFAULT 100,
    temperature REAL NOT NULL DEFAULT 0,
    fade_in REAL NOT NULL DEFAULT 0,
    fade_out REAL NOT NULL DEFAULT 0,
    reverse INTEGER NOT NULL DEFAULT 0,
    bg_blur INTEGER NOT NULL DEFAULT 0,
    normalize INTEGER NOT NULL DEFAULT 0,
    denoise INTEGER NOT NULL DEFAULT 0,
    flip TEXT NOT NULL DEFAULT 'none',
    kf_scale_from REAL,
    kf_scale_to REAL,
    kf_x_from REAL,
    kf_x_to REAL,
    kf_y_from REAL,
    kf_y_to REAL,
    fx_effect TEXT NOT NULL DEFAULT 'none',
    speed_mode TEXT NOT NULL DEFAULT 'constant',
    voice_fx TEXT NOT NULL DEFAULT 'none',
    eq_preset TEXT NOT NULL DEFAULT 'none',
    freeze INTEGER NOT NULL DEFAULT 0,
    duck INTEGER NOT NULL DEFAULT 0,
    volume_from REAL NOT NULL DEFAULT -1,
    volume_to REAL NOT NULL DEFAULT -1,
    blend_mode TEXT NOT NULL DEFAULT 'normal',
    sub_stroke_width REAL NOT NULL DEFAULT 0,
    sub_stroke_color TEXT NOT NULL DEFAULT '#000000',
    fx_json TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY(track_id) REFERENCES timeline_tracks(id),
    FOREIGN KEY(project_id) REFERENCES projects(id)
  );
`);

for (const statement of [
  "ALTER TABLE projects ADD COLUMN owner_email TEXT NOT NULL DEFAULT 'local@device'",
  "ALTER TABLE projects ADD COLUMN aspect_ratio TEXT NOT NULL DEFAULT '9:16'",
  "ALTER TABLE projects ADD COLUMN target_duration_sec INTEGER NOT NULL DEFAULT 120",
  "ALTER TABLE user_settings ADD COLUMN theme TEXT NOT NULL DEFAULT 'dark'",
  "ALTER TABLE user_settings ADD COLUMN ui_scale REAL NOT NULL DEFAULT 1",
  "ALTER TABLE user_settings ADD COLUMN storage_mode TEXT NOT NULL DEFAULT 'server'",
  "ALTER TABLE user_settings ADD COLUMN save_root TEXT",
  "ALTER TABLE user_settings ADD COLUMN nav_config TEXT",
  "ALTER TABLE user_settings ADD COLUMN nav_visible_count INTEGER",
  "ALTER TABLE user_settings ADD COLUMN client_saved_at INTEGER",
  "ALTER TABLE user_settings ADD COLUMN theme_colors TEXT",
  "ALTER TABLE user_settings ADD COLUMN speech_normalize INTEGER NOT NULL DEFAULT 1",
  "ALTER TABLE users ADD COLUMN google_refresh_token TEXT",
  "ALTER TABLE login_email_codes ADD COLUMN updated_at TEXT",
  "ALTER TABLE sessions ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE login_email_codes ADD COLUMN purpose TEXT NOT NULL DEFAULT 'login'",
  "ALTER TABLE device_tokens ADD COLUMN device_id TEXT",
  "ALTER TABLE device_tokens ADD COLUMN updated_at TEXT",
  "ALTER TABLE render_jobs ADD COLUMN drive_file_id TEXT",
  "ALTER TABLE render_jobs ADD COLUMN drive_link TEXT",
  "ALTER TABLE timeline_clips ADD COLUMN sub_font_size REAL NOT NULL DEFAULT 16",
  "ALTER TABLE timeline_clips ADD COLUMN sub_color TEXT NOT NULL DEFAULT '#ffffff'",
  "ALTER TABLE timeline_clips ADD COLUMN sub_font_family TEXT NOT NULL DEFAULT 'Segoe UI, Arial, sans-serif'",
  "ALTER TABLE timeline_clips ADD COLUMN brightness REAL NOT NULL DEFAULT 100",
  "ALTER TABLE timeline_clips ADD COLUMN contrast REAL NOT NULL DEFAULT 100",
  "ALTER TABLE timeline_clips ADD COLUMN saturation REAL NOT NULL DEFAULT 100",
  "ALTER TABLE timeline_clips ADD COLUMN temperature REAL NOT NULL DEFAULT 0",
  "ALTER TABLE timeline_clips ADD COLUMN fade_in REAL NOT NULL DEFAULT 0",
  "ALTER TABLE timeline_clips ADD COLUMN fade_out REAL NOT NULL DEFAULT 0",
  "ALTER TABLE timeline_clips ADD COLUMN reverse INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE timeline_clips ADD COLUMN bg_blur INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE timeline_clips ADD COLUMN normalize INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE timeline_clips ADD COLUMN denoise INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE timeline_clips ADD COLUMN flip TEXT NOT NULL DEFAULT 'none'",
  "ALTER TABLE timeline_clips ADD COLUMN kf_scale_from REAL",
  "ALTER TABLE timeline_clips ADD COLUMN kf_scale_to REAL",
  "ALTER TABLE timeline_clips ADD COLUMN kf_x_from REAL",
  "ALTER TABLE timeline_clips ADD COLUMN kf_x_to REAL",
  "ALTER TABLE timeline_clips ADD COLUMN kf_y_from REAL",
  "ALTER TABLE timeline_clips ADD COLUMN kf_y_to REAL",
  "ALTER TABLE timeline_clips ADD COLUMN fx_effect TEXT NOT NULL DEFAULT 'none'",
  "ALTER TABLE timeline_clips ADD COLUMN speed_mode TEXT NOT NULL DEFAULT 'constant'",
  "ALTER TABLE timeline_clips ADD COLUMN voice_fx TEXT NOT NULL DEFAULT 'none'",
  "ALTER TABLE timeline_clips ADD COLUMN eq_preset TEXT NOT NULL DEFAULT 'none'",
  "ALTER TABLE timeline_clips ADD COLUMN freeze INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE timeline_clips ADD COLUMN duck INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE timeline_clips ADD COLUMN volume_from REAL NOT NULL DEFAULT -1",
  "ALTER TABLE timeline_clips ADD COLUMN volume_to REAL NOT NULL DEFAULT -1",
  "ALTER TABLE timeline_clips ADD COLUMN blend_mode TEXT NOT NULL DEFAULT 'normal'",
  "ALTER TABLE timeline_clips ADD COLUMN sub_stroke_width REAL NOT NULL DEFAULT 0",
  "ALTER TABLE timeline_clips ADD COLUMN sub_stroke_color TEXT NOT NULL DEFAULT '#000000'",
  "ALTER TABLE timeline_clips ADD COLUMN fx_json TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE timeline_tracks ADD COLUMN sub_pos_x REAL NOT NULL DEFAULT 0",
  "ALTER TABLE timeline_tracks ADD COLUMN sub_pos_y REAL NOT NULL DEFAULT 0",
  "ALTER TABLE timeline_tracks ADD COLUMN sub_width_pct REAL NOT NULL DEFAULT 70",
  "ALTER TABLE timeline_tracks ADD COLUMN sub_font_size REAL NOT NULL DEFAULT 16",
  "ALTER TABLE timeline_tracks ADD COLUMN sub_color TEXT NOT NULL DEFAULT '#ffffff'",
  "ALTER TABLE timeline_tracks ADD COLUMN sub_bg_color TEXT NOT NULL DEFAULT 'rgba(0,0,0,0.55)'",
  "ALTER TABLE timeline_tracks ADD COLUMN sub_font_family TEXT NOT NULL DEFAULT 'Segoe UI, Arial, sans-serif'",
  "ALTER TABLE timeline_tracks ADD COLUMN sub_stroke_width REAL NOT NULL DEFAULT 2",
  "ALTER TABLE timeline_tracks ADD COLUMN sub_stroke_color TEXT NOT NULL DEFAULT '#000000'",
  "ALTER TABLE scenes ADD COLUMN voice_duration_sec REAL",
  "ALTER TABLE assets ADD COLUMN local_path TEXT",
  "ALTER TABLE assets ADD COLUMN proxy_path TEXT",
  "ALTER TABLE products ADD COLUMN image_url TEXT",
  "ALTER TABLE products ADD COLUMN category TEXT",
  "ALTER TABLE products ADD COLUMN rating TEXT",
  "ALTER TABLE products ADD COLUMN sold_count TEXT",
  "ALTER TABLE products ADD COLUMN sold_source TEXT",
  "ALTER TABLE products ADD COLUMN creator_count INTEGER",
  "ALTER TABLE products ADD COLUMN evidence_label TEXT",
  "ALTER TABLE projects ADD COLUMN product_id TEXT",
  "ALTER TABLE projects ADD COLUMN mode TEXT NOT NULL DEFAULT 'content'",
  "ALTER TABLE projects ADD COLUMN platform TEXT NOT NULL DEFAULT 'generic'",
  "ALTER TABLE projects ADD COLUMN review_status TEXT NOT NULL DEFAULT 'pending'",
  "ALTER TABLE projects ADD COLUMN duration_mode TEXT NOT NULL DEFAULT 'fixed'",
  "ALTER TABLE projects ADD COLUMN content_queue_row INTEGER",
  "ALTER TABLE projects ADD COLUMN parts_json TEXT",
  "ALTER TABLE products ADD COLUMN tiktok_product_id TEXT",
  "ALTER TABLE products ADD COLUMN media_urls TEXT",
  "ALTER TABLE products ADD COLUMN fact_sheet_json TEXT",
  "ALTER TABLE products ADD COLUMN fact_sheet_approved INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE products ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE products ADD COLUMN pinned_at TEXT",
  "ALTER TABLE products ADD COLUMN niche TEXT",
  "ALTER TABLE products ADD COLUMN approval_state TEXT NOT NULL DEFAULT 'main'",
  "ALTER TABLE user_settings ADD COLUMN product_rules TEXT",
  "ALTER TABLE user_settings ADD COLUMN story_rules TEXT",
  "ALTER TABLE scenes ADD COLUMN visual_query TEXT",
  "ALTER TABLE projects ADD COLUMN voice_2_id TEXT",
  "ALTER TABLE projects ADD COLUMN voice_2_name TEXT",
  "ALTER TABLE scenes ADD COLUMN speaker TEXT",
  "ALTER TABLE projects ADD COLUMN voice_pitch REAL NOT NULL DEFAULT 0",
  "ALTER TABLE projects ADD COLUMN voice_volume REAL NOT NULL DEFAULT 100",
  "ALTER TABLE projects ADD COLUMN thumbnail_path TEXT",
  "ALTER TABLE assets ADD COLUMN storage_class TEXT NOT NULL DEFAULT 'project_asset'",
  "ALTER TABLE assets ADD COLUMN expires_at TEXT",
  "ALTER TABLE assets ADD COLUMN trashed_at TEXT",
  "ALTER TABLE assets ADD COLUMN local_saved INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE render_jobs ADD COLUMN local_saved INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE render_jobs ADD COLUMN trashed_at TEXT",
  "ALTER TABLE devices ADD COLUMN local_ip TEXT",
  "ALTER TABLE devices ADD COLUMN revoked_at TEXT",
  "ALTER TABLE sessions ADD COLUMN device_id TEXT",
  "ALTER TABLE sessions ADD COLUMN updated_at TEXT",
  "ALTER TABLE user_settings ADD COLUMN notif_sound INTEGER NOT NULL DEFAULT 1",
  "ALTER TABLE user_settings ADD COLUMN client_prefs TEXT",
  "ALTER TABLE user_settings ADD COLUMN channel_auto_fetch INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE user_settings ADD COLUMN channel_auto_time TEXT NOT NULL DEFAULT '07:00'",
  "ALTER TABLE user_settings ADD COLUMN channel_auto_last_run TEXT",
  "ALTER TABLE user_settings ADD COLUMN channel_auto_config TEXT",
  "ALTER TABLE user_settings ADD COLUMN channel_links TEXT",
  "ALTER TABLE user_settings ADD COLUMN voice_default TEXT",
  "ALTER TABLE user_settings ADD COLUMN subtitle_plan TEXT",
  "ALTER TABLE user_settings ADD COLUMN agent_hours TEXT",
  "ALTER TABLE user_settings ADD COLUMN ui_look TEXT",
  "ALTER TABLE user_settings ADD COLUMN image_style TEXT",
  "ALTER TABLE user_settings ADD COLUMN scene_motion TEXT",
  "ALTER TABLE user_settings ADD COLUMN channel_auto_runs TEXT",
]) {
  try {
    db.exec(statement);
  } catch {
    // Column already exists on upgraded databases.
  }
}

db.exec(`
  -- Incremental Neon sync state (2026-12-09): per-table watermark =
  -- newest updated_at/created_at already pulled from Postgres, so a
  -- merge only transfers rows changed since then instead of all 15
  -- tables (~0.6-1MB) on every screen change, which burned the Neon
  -- free-tier 5GB/month transfer quota. Local only, never mirrored.
  CREATE TABLE IF NOT EXISTS sync_watermarks (
    table_name TEXT PRIMARY KEY,
    watermark TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  -- Sync transfer log (2026-12-09): one row per Neon merge pull so the
  -- owner can SEE what sync actually transfers (time, tables, rows,
  -- approx bytes) in Quản lý dung lượng instead of guessing why the
  -- Neon quota burned. Local only, never mirrored, pruned to 30 days.
  CREATE TABLE IF NOT EXISTS sync_transfer_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at TEXT NOT NULL,
    tables_json TEXT NOT NULL,
    total_rows INTEGER NOT NULL,
    approx_bytes INTEGER NOT NULL,
    ok INTEGER NOT NULL,
    device_id TEXT,
    device_label TEXT,
    account_email TEXT,
    warning TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_sync_transfer_log_at ON sync_transfer_log(at);
  -- Account-level daily sync summary (2026-12-09): one tiny row per
  -- machine per day, mirrored to Neon so any machine can show
  -- PC + Laptop + Server totals. Detail log stays per-machine.
  CREATE TABLE IF NOT EXISTS sync_daily_summary (
    day TEXT NOT NULL,
    device_id TEXT NOT NULL,
    device_label TEXT NOT NULL,
    account_email TEXT NOT NULL DEFAULT '',
    merges INTEGER NOT NULL DEFAULT 0,
    total_rows INTEGER NOT NULL DEFAULT 0,
    approx_bytes INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    PRIMARY KEY(day, device_id, account_email)
  );
  -- Real bytes on the Postgres wire per machine per day (2026-12-10):
  -- every query, empty polls included — what Neon actually sends out.
  CREATE TABLE IF NOT EXISTS sync_wire_daily (
    day TEXT NOT NULL,
    device_id TEXT NOT NULL,
    device_label TEXT NOT NULL,
    rx_bytes INTEGER NOT NULL DEFAULT 0,
    tx_bytes INTEGER NOT NULL DEFAULT 0,
    connections INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    PRIMARY KEY(day, device_id)
  );
  -- Machine-local secrets (never mirrored to Postgres): Neon API key.
  CREATE TABLE IF NOT EXISTS local_secrets (
    name TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`);
try { db.exec("ALTER TABLE assets ADD COLUMN updated_at TEXT"); } catch { /* exists */ }
for (const col of ["device_id TEXT","device_label TEXT","account_email TEXT","warning TEXT"]) { try { db.exec(`ALTER TABLE sync_transfer_log ADD COLUMN ${col}`); } catch { /* exists */ } }
try { db.exec("ALTER TABLE user_settings ADD COLUMN field_stamps_json TEXT"); } catch { /* exists */ }
db.exec("UPDATE assets SET updated_at = created_at WHERE updated_at IS NULL");
try { db.exec("ALTER TABLE device_tokens ADD COLUMN device_id TEXT"); } catch { /* exists */ }
try { db.exec("ALTER TABLE device_tokens ADD COLUMN updated_at TEXT"); } catch { /* exists */ }
db.exec("UPDATE device_tokens SET updated_at = created_at WHERE updated_at IS NULL");
try {
  // One fixed token per (account, machine). Legacy rows have device_id
  // NULL and stay outside the index until that machine re-provisions
  // and adopts its current token (see getOrCreateDeviceToken).
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_device_tokens_email_device ON device_tokens(email, device_id) WHERE device_id IS NOT NULL");
} catch (error) {
  console.error("device_tokens unique index failed (duplicate bound tokens?):", error instanceof Error ? error.message : String(error));
}

db.exec(`
  CREATE INDEX IF NOT EXISTS idx_timeline_tracks_project_id_order ON timeline_tracks(project_id, track_order);
  CREATE INDEX IF NOT EXISTS idx_timeline_clips_track_id ON timeline_clips(track_id);
  CREATE INDEX IF NOT EXISTS idx_timeline_clips_project_id ON timeline_clips(project_id);
  CREATE INDEX IF NOT EXISTS idx_products_owner_email ON products(owner_email);
  CREATE INDEX IF NOT EXISTS idx_products_item_id ON products(item_id);
  CREATE INDEX IF NOT EXISTS idx_notifications_owner ON notifications(owner_email, read_at, created_at);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_dedupe ON notifications(owner_email, dedupe_key) WHERE dedupe_key IS NOT NULL;
`);

type DbRow = Record<string, string | number | null>;

const DATABASE_URL = process.env.DATABASE_URL;
let pgPool = DATABASE_URL
  ? new Pool({
      connectionString: DATABASE_URL,
      ssl: DATABASE_URL.includes("localhost") ? false : { rejectUnauthorized: false },
      // Timeouts are load-bearing, not tuning: Neon suspends idle
      // connections, and without these a query issued on a dead connection
      // can hang forever instead of erroring — stalling the serialized
      // mirror-write queue (pgExec) so exe commands silently never reach
      // Postgres, with a clean log. Every wait must be bounded.
      connectionTimeoutMillis: 10_000,
      query_timeout: 30_000,
      idleTimeoutMillis: 30_000,
      max: 5,
    })
  : null;
// node-postgres emits "error" on an idle client that gets dropped by the
// server (Neon suspends idle connections aggressively) — without a
// listener, that's an unhandled event that Node logs as a crash-looking
// stack trace with no indication it's actually harmless (the pool discards
// that client and reconnects fine on the next query). Logging it plainly
// here at least makes a real, persistent connection problem show up in
// Render's logs instead of every query just silently falling back to the
// stale on-disk mirror with no visible cause.
pgPool?.on("error", (error) => {
  console.error("Postgres pool idle client error:", error instanceof Error ? error.message : error);
});
let pgWriteQueue: Promise<void> = Promise.resolve();

// ===== Wire meter (2026-12-10): real bytes Neon sends this process =====
// Counts every byte read off each pooled connection's socket (all
// queries: empty polls, writes' replies, dashboard reads), plus TLS
// record framing and a fixed per-connection cost for the TLS handshake
// (certificate chain) + SCRAM auth that happen before "connect" fires.
const WIRE_CONNECT_RX = 6 * 1024, WIRE_CONNECT_TX = 2 * 1024, WIRE_TLS_RECORD = 16 * 1024, WIRE_TLS_OVERHEAD = 29;
const wireMem = { day: "", rx: 0, tx: 0, conns: 0 };
function wireAdd(rx: number, tx: number, conns = 0) {
  const day = localDayKey();
  if (wireMem.day && wireMem.day !== day) wireFlushLocal();
  addTraffic("neon", tx, conns);
  wireMem.day = day; wireMem.rx += rx; wireMem.tx += tx; wireMem.conns += conns;
}
pgPool?.on("connect", (client) => {
  try {
    wireAdd(WIRE_CONNECT_RX, WIRE_CONNECT_TX, 1);
    const stream = (client as unknown as { connection?: { stream?: NodeJS.ReadWriteStream & { write: (...a: unknown[]) => boolean } } }).connection?.stream;
    if (!stream) return;
    const tls = (n: number) => n + Math.ceil(n / WIRE_TLS_RECORD) * WIRE_TLS_OVERHEAD;
    stream.on("data", (b: Buffer) => wireAdd(tls(b.length), 0));
    const write = stream.write.bind(stream);
    stream.write = (chunk: unknown, ...rest: unknown[]) => { const n = Buffer.isBuffer(chunk) ? chunk.length : typeof chunk === "string" ? Buffer.byteLength(chunk) : 0; wireAdd(0, tls(n)); return write(chunk, ...rest); };
  } catch { /* metering must never break the pool */ }
});
let wireLastMirrorAt = 0;
/** Neon bills compute time and sleeps after 5 idle minutes. Bookkeeping
 *  (meters, "last seen") is only sent while real work has it awake anyway. */
let neonWorkAt = 0;
const neonIsAwake = () => Date.now() - neonWorkAt < 4 * 60_000;
function wireFlushLocal() {
  if (!wireMem.day || (!wireMem.rx && !wireMem.tx && !wireMem.conns)) return;
  try {
    const { deviceId, deviceLabel } = syncDeviceIdentity();
    db.prepare(`INSERT INTO sync_wire_daily (day, device_id, device_label, rx_bytes, tx_bytes, connections, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(day, device_id) DO UPDATE SET device_label = excluded.device_label, rx_bytes = rx_bytes + excluded.rx_bytes,
        tx_bytes = tx_bytes + excluded.tx_bytes, connections = connections + excluded.connections, updated_at = excluded.updated_at`)
      .run(wireMem.day, deviceId, deviceLabel, wireMem.rx, wireMem.tx, wireMem.conns, new Date().toISOString());
    db.prepare("DELETE FROM sync_wire_daily WHERE day < ?").run(localDayKey(new Date(Date.now() - 70 * 86400_000)));
  } catch (e) { console.warn("wire meter flush failed:", e instanceof Error ? e.message : String(e)); }
  wireMem.rx = 0; wireMem.tx = 0; wireMem.conns = 0;
}
/** Mirror this machine's wire totals up (GREATEST, like the daily summary),
 *  at most every 15 min — each mirror write is itself a few hundred bytes. */
function wireMirrorUp(force = false) {
  wireFlushLocal();
  if (!pgPool || (!force && (!neonIsAwake() || Date.now() - wireLastMirrorAt < 15 * 60_000))) return;
  wireLastMirrorAt = Date.now();
  try {
    const { deviceId } = syncDeviceIdentity();
    const rows = db.prepare("SELECT * FROM sync_wire_daily WHERE device_id = ? AND day >= ?").all(deviceId, localDayKey(new Date(Date.now() - 2 * 86400_000))) as Array<Record<string, unknown>>;
    for (const r of rows) void pgExec(
      `INSERT INTO sync_wire_daily (day, device_id, device_label, rx_bytes, tx_bytes, connections, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (day, device_id) DO UPDATE SET device_label = EXCLUDED.device_label, rx_bytes = GREATEST(sync_wire_daily.rx_bytes, EXCLUDED.rx_bytes),
         tx_bytes = GREATEST(sync_wire_daily.tx_bytes, EXCLUDED.tx_bytes), connections = GREATEST(sync_wire_daily.connections, EXCLUDED.connections), updated_at = EXCLUDED.updated_at`,
      [r.day, r.device_id, r.device_label, Number(r.rx_bytes), Number(r.tx_bytes), Number(r.connections), r.updated_at]);
  } catch (e) { console.warn("wire meter mirror failed:", e instanceof Error ? e.message : String(e)); }
}
if (pgPool) {
  setInterval(() => wireFlushLocal(), 60_000).unref();
  setInterval(() => wireMirrorUp(), 2 * 60_000).unref();
}
// A machine whose local disk was wiped (Server web on every Render
// redeploy) restarts its counters at 0 while Neon keeps the day's
// earlier total under GREATEST — the restart would silently drop it.
// Once per process per day, if Neon is ahead of local, add Neon's
// total in so counting resumes from where the previous process was.
const counterSeeded = new Set<string>();
async function seedCountersFromNeon(day: string) {
  const pool = pgPool; if (!pool || counterSeeded.has(day)) return;
  counterSeeded.add(day);
  try {
    const { deviceId } = syncDeviceIdentity();
    const email = syncAccountEmail();
    const s = (await pool.query("SELECT merges, total_rows, approx_bytes FROM sync_daily_summary WHERE day = $1 AND device_id = $2 AND account_email = $3", [day, deviceId, email])).rows[0] as { merges: string; total_rows: string; approx_bytes: string } | undefined;
    const loc = db.prepare("SELECT merges, total_rows, approx_bytes FROM sync_daily_summary WHERE day = ? AND device_id = ? AND account_email = ?").get(day, deviceId, email) as { merges: number; total_rows: number; approx_bytes: number } | undefined;
    if (s && Number(s.approx_bytes) > Number(loc?.approx_bytes ?? 0)) {
      db.prepare(`INSERT INTO sync_daily_summary (day, device_id, device_label, account_email, merges, total_rows, approx_bytes, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(day, device_id, account_email) DO UPDATE SET merges = merges + excluded.merges, total_rows = total_rows + excluded.total_rows, approx_bytes = approx_bytes + excluded.approx_bytes`)
        .run(day, deviceId, syncDeviceIdentity().deviceLabel, email, Number(s.merges), Number(s.total_rows), Number(s.approx_bytes), new Date().toISOString());
    }
    const w = (await pool.query("SELECT rx_bytes, tx_bytes, connections FROM sync_wire_daily WHERE day = $1 AND device_id = $2", [day, deviceId])).rows[0] as { rx_bytes: string; tx_bytes: string; connections: string } | undefined;
    wireFlushLocal();
    const wl = db.prepare("SELECT rx_bytes FROM sync_wire_daily WHERE day = ? AND device_id = ?").get(day, deviceId) as { rx_bytes: number } | undefined;
    if (w && Number(w.rx_bytes) > Number(wl?.rx_bytes ?? 0)) {
      db.prepare(`INSERT INTO sync_wire_daily (day, device_id, device_label, rx_bytes, tx_bytes, connections, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(day, device_id) DO UPDATE SET rx_bytes = rx_bytes + excluded.rx_bytes, tx_bytes = tx_bytes + excluded.tx_bytes, connections = connections + excluded.connections`)
        .run(day, deviceId, syncDeviceIdentity().deviceLabel, Number(w.rx_bytes), Number(w.tx_bytes), Number(w.connections), new Date().toISOString());
    }
  } catch (e) { counterSeeded.delete(day); console.warn("counter seed from Neon failed:", e instanceof Error ? e.message : String(e)); }
}

// This app's own tables (dropped AND recreated fresh by the steps below).
const LEGACY_MIRROR_TABLES = [
  "timeline_clips",
  "timeline_tracks",
  "scenes",
  "assets",
  "render_jobs",
  "sessions",
  "user_settings",
  "users",
  "projects",
];
// Turned out this Neon database had an entirely different app's schema
// pasted into it (UUID-keyed users/projects, plus tables this app never
// uses at all) — these three aren't managed by this app, but their leftover
// foreign keys pointing at users/projects silently blocked the DROP above
// on the first reset attempt. Dropped outright (not recreated).
const UNRELATED_LEGACY_TABLES = ["templates", "timelines", "edit_history"];

/**
 * Runs once, ever: this Postgres database had tables left over from a
 * different app's schema entirely (confirmed live: missing base columns
 * like projects.title, user_settings.email, users.picture — different
 * column names/types altogether), and patching one missing column at a
 * time just kept surfacing the next one on a different table. Since this
 * is a MIRROR of local SQLite (the source of truth), not the primary
 * store, dropping and letting the normal CREATE TABLE steps rebuild
 * everything fresh is safe and final. Gated by a marker row so it can
 * never run again (and never touches SQLite). CASCADE matters here: the
 * unrelated legacy tables still reference users/projects, which silently
 * blocked a plain DROP TABLE without it.
 */
async function resetLegacyMirrorTablesOnce(pool: Pool) {
  await pool.query(`CREATE TABLE IF NOT EXISTS _schema_reset_markers (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)`);
  const existing = await pool.query(`SELECT 1 FROM _schema_reset_markers WHERE name = $1`, ["drop_legacy_tables_v2"]);
  if ((existing.rowCount ?? 0) > 0) return;
  for (const table of [...LEGACY_MIRROR_TABLES, ...UNRELATED_LEGACY_TABLES]) {
    try {
      await pool.query(`DROP TABLE IF EXISTS ${table} CASCADE`);
    } catch (error) {
      console.warn(`Legacy mirror table reset: failed to drop "${table}": ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  await pool.query(`INSERT INTO _schema_reset_markers (name, applied_at) VALUES ($1, $2) ON CONFLICT (name) DO NOTHING`, [
    "drop_legacy_tables_v2",
    new Date().toISOString(),
  ]);
  console.log("Legacy mirror tables dropped (v2, with CASCADE) — will be recreated fresh from the current schema.");
}

async function initPostgresMirror() {
  const pool = pgPool;
  if (!pool) return;

  await resetLegacyMirrorTablesOnce(pool).catch((error) => {
    console.warn(`Legacy mirror table reset failed: ${error instanceof Error ? error.message : String(error)}`);
  });

  // Each statement runs (and fails) independently: a legacy/incompatible
  // table left over from an older deploy must not roll back — and take
  // down Postgres persistence for — every other unrelated table.
  const steps: { label: string; sql: string }[] = [
    {
      label: "projects",
      sql: `CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        owner_email TEXT NOT NULL DEFAULT 'local@device',
        title TEXT NOT NULL,
        topic TEXT NOT NULL,
        status TEXT NOT NULL,
        voice_id TEXT NOT NULL,
        voice_name TEXT NOT NULL,
        voice_speed DOUBLE PRECISION NOT NULL,
        voice_2_id TEXT,
        voice_2_name TEXT,
        aspect_ratio TEXT NOT NULL DEFAULT '9:16',
        target_duration_sec INTEGER NOT NULL DEFAULT 120,
        duration_mode TEXT NOT NULL DEFAULT 'fixed',
        output_path TEXT,
        error_message TEXT,
        product_id TEXT,
        content_queue_row INTEGER,
        mode TEXT NOT NULL DEFAULT 'content',
        platform TEXT NOT NULL DEFAULT 'generic',
        review_status TEXT NOT NULL DEFAULT 'pending',
        parts_json TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
    },
    {
      label: "users",
      sql: `CREATE TABLE IF NOT EXISTS users (
        email TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        picture TEXT,
        provider TEXT NOT NULL,
        google_refresh_token TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
    },
    {
      label: "sessions",
      sql: `CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        device_id TEXT,
        updated_at TEXT
      )`,
    },
    {
      label: "local_auth",
      sql: `CREATE TABLE IF NOT EXISTS local_auth (
        email TEXT PRIMARY KEY,
        display_name TEXT NOT NULL,
        password_hash TEXT,
        totp_secret TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
    },
    {
      label: "login_email_codes",
      sql: `CREATE TABLE IF NOT EXISTS login_email_codes (
        email TEXT PRIMARY KEY,
        code_hash TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        last_sent_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT
      )`,
    },
    { label: "login_email_codes.updated_at", sql: `ALTER TABLE login_email_codes ADD COLUMN IF NOT EXISTS updated_at TEXT` },
    { label: "sessions.must_change_password", sql: `ALTER TABLE sessions ADD COLUMN IF NOT EXISTS must_change_password INTEGER NOT NULL DEFAULT 0` },
    { label: "login_email_codes.purpose", sql: `ALTER TABLE login_email_codes ADD COLUMN IF NOT EXISTS purpose TEXT NOT NULL DEFAULT 'login'` },
    { label: "device_tokens.device_id", sql: `ALTER TABLE device_tokens ADD COLUMN IF NOT EXISTS device_id TEXT` },
    { label: "device_tokens.updated_at", sql: `ALTER TABLE device_tokens ADD COLUMN IF NOT EXISTS updated_at TEXT` },
    { label: "device_tokens.updated_at.backfill", sql: `UPDATE device_tokens SET updated_at = created_at WHERE updated_at IS NULL` },
    { label: "idx_device_tokens_email_device", sql: `CREATE UNIQUE INDEX IF NOT EXISTS idx_device_tokens_email_device ON device_tokens(email, device_id) WHERE device_id IS NOT NULL` },
    { label: "idx_device_tokens_updated_at", sql: `CREATE INDEX IF NOT EXISTS idx_device_tokens_updated_at ON device_tokens(updated_at)` },
    {
      label: "device_tokens",
      sql: `CREATE TABLE IF NOT EXISTS device_tokens (
        token TEXT PRIMARY KEY,
        email TEXT NOT NULL,
        device_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT
      )`,
    },
    {
      label: "user_settings",
      sql: `CREATE TABLE IF NOT EXISTS user_settings (
        email TEXT PRIMARY KEY,
        storage_quota_bytes BIGINT NOT NULL,
        credits INTEGER NOT NULL,
        default_language TEXT NOT NULL,
        default_ratio TEXT NOT NULL,
        default_quality TEXT NOT NULL,
        theme TEXT NOT NULL DEFAULT 'dark',
        ui_scale DOUBLE PRECISION NOT NULL DEFAULT 1,
        storage_mode TEXT NOT NULL DEFAULT 'server',
        save_root TEXT,
        nav_config TEXT,
        nav_visible_count INTEGER,
        client_saved_at BIGINT,
        speech_normalize INTEGER NOT NULL DEFAULT 1,
        notif_sound INTEGER NOT NULL DEFAULT 1,
        channel_auto_fetch INTEGER NOT NULL DEFAULT 0,
        channel_auto_time TEXT NOT NULL DEFAULT '07:00',
        channel_auto_last_run TEXT,
        channel_auto_config TEXT,
        channel_links TEXT,
    voice_default TEXT,
    subtitle_plan TEXT,
    agent_hours TEXT,
    ui_look TEXT,
    image_style TEXT,
    scene_motion TEXT,
        channel_auto_runs TEXT,
        product_rules TEXT,
        story_rules TEXT,
        theme_colors TEXT,
        client_prefs TEXT,
        field_stamps_json TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
    },
    {
      label: "render_jobs",
      sql: `CREATE TABLE IF NOT EXISTS render_jobs (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        status TEXT NOT NULL,
        progress INTEGER NOT NULL,
        current_step TEXT NOT NULL,
        output_dir TEXT,
        script_path TEXT,
        video_path TEXT,
        audio_path TEXT,
        drive_file_id TEXT,
        drive_link TEXT,
        local_saved INTEGER NOT NULL DEFAULT 0,
        trashed_at TEXT,
        error_message TEXT,
        started_at TEXT,
        finished_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
    },
    {
      label: "video_gen_jobs",
      sql: `CREATE TABLE IF NOT EXISTS video_gen_jobs (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        scene_id TEXT,
        clip_id TEXT,
        prompt TEXT NOT NULL,
        status TEXT NOT NULL,
        operation_name TEXT,
        asset_id TEXT,
        error_message TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
    },
    {
      label: "assets",
      sql: `CREATE TABLE IF NOT EXISTS assets (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        type TEXT NOT NULL,
        file_name TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        file_path TEXT NOT NULL,
        local_path TEXT,
        proxy_path TEXT,
        storage_class TEXT NOT NULL DEFAULT 'project_asset',
        expires_at TEXT,
        trashed_at TEXT,
        local_saved INTEGER NOT NULL DEFAULT 0,
        file_size BIGINT NOT NULL,
        duration DOUBLE PRECISION,
        created_at TEXT NOT NULL
      )`,
    },
    {
      label: "scenes",
      sql: `CREATE TABLE IF NOT EXISTS scenes (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        scene_key TEXT NOT NULL,
        scene_order INTEGER NOT NULL,
        scene_type TEXT NOT NULL,
        voice_text TEXT NOT NULL,
        template_id TEXT NOT NULL,
        source_asset_id TEXT,
        source_start DOUBLE PRECISION,
        source_end DOUBLE PRECISION,
        voice_duration_sec DOUBLE PRECISION,
        visual_query TEXT,
        speaker TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
    },
    {
      label: "timeline_tracks",
      // No REFERENCES/FK here on purpose: on at least one deployed Neon DB, the
      // pre-existing `projects` table's `id` column is incompatible in a way
      // Postgres reports as "foreign key constraint cannot be implemented" —
      // that permanently blocked CREATE TABLE for this table (every write then
      // failed with "relation timeline_tracks does not exist"). App code already
      // deletes clips before deleting a track/project, so the DB-level cascade
      // was belt-and-suspenders, not load-bearing.
      sql: `CREATE TABLE IF NOT EXISTS timeline_tracks (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        track_type TEXT NOT NULL,
        label TEXT NOT NULL,
        track_order INTEGER NOT NULL,
        muted INTEGER NOT NULL DEFAULT 0,
        locked INTEGER NOT NULL DEFAULT 0,
        sub_pos_x DOUBLE PRECISION NOT NULL DEFAULT 0,
        sub_pos_y DOUBLE PRECISION NOT NULL DEFAULT 0,
        sub_width_pct DOUBLE PRECISION NOT NULL DEFAULT 70,
        sub_font_size DOUBLE PRECISION NOT NULL DEFAULT 16,
        sub_color TEXT NOT NULL DEFAULT '#ffffff',
        sub_bg_color TEXT NOT NULL DEFAULT 'rgba(0,0,0,0.55)',
        sub_font_family TEXT NOT NULL DEFAULT 'Segoe UI, Arial, sans-serif',
        sub_stroke_width DOUBLE PRECISION NOT NULL DEFAULT 2,
        sub_stroke_color TEXT NOT NULL DEFAULT '#000000',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
    },
    {
      label: "timeline_clips",
      // Same reasoning as timeline_tracks above — no FK, app code handles cleanup.
      sql: `CREATE TABLE IF NOT EXISTS timeline_clips (
        id TEXT PRIMARY KEY,
        track_id TEXT NOT NULL,
        project_id TEXT NOT NULL,
        scene_id TEXT,
        source_asset_id TEXT,
        label TEXT NOT NULL,
        text_content TEXT,
        start_time DOUBLE PRECISION NOT NULL,
        duration DOUBLE PRECISION NOT NULL,
        trim_in DOUBLE PRECISION NOT NULL DEFAULT 0,
        trim_out DOUBLE PRECISION NOT NULL DEFAULT 0,
        pos_x DOUBLE PRECISION NOT NULL DEFAULT 0,
        pos_y DOUBLE PRECISION NOT NULL DEFAULT 0,
        scale DOUBLE PRECISION NOT NULL DEFAULT 100,
        rotation DOUBLE PRECISION NOT NULL DEFAULT 0,
        opacity DOUBLE PRECISION NOT NULL DEFAULT 100,
        volume DOUBLE PRECISION NOT NULL DEFAULT 100,
        speed DOUBLE PRECISION NOT NULL DEFAULT 1,
        animation TEXT NOT NULL DEFAULT 'none',
        sub_font_size DOUBLE PRECISION NOT NULL DEFAULT 16,
        sub_color TEXT NOT NULL DEFAULT '#ffffff',
        sub_font_family TEXT NOT NULL DEFAULT 'Segoe UI, Arial, sans-serif',
        brightness DOUBLE PRECISION NOT NULL DEFAULT 100,
        contrast DOUBLE PRECISION NOT NULL DEFAULT 100,
        saturation DOUBLE PRECISION NOT NULL DEFAULT 100,
        temperature DOUBLE PRECISION NOT NULL DEFAULT 0,
        fade_in DOUBLE PRECISION NOT NULL DEFAULT 0,
        fade_out DOUBLE PRECISION NOT NULL DEFAULT 0,
        reverse INTEGER NOT NULL DEFAULT 0,
        bg_blur INTEGER NOT NULL DEFAULT 0,
        normalize INTEGER NOT NULL DEFAULT 0,
        denoise INTEGER NOT NULL DEFAULT 0,
        flip TEXT NOT NULL DEFAULT 'none',
        kf_scale_from DOUBLE PRECISION,
        kf_scale_to DOUBLE PRECISION,
        kf_x_from DOUBLE PRECISION,
        kf_x_to DOUBLE PRECISION,
        kf_y_from DOUBLE PRECISION,
        kf_y_to DOUBLE PRECISION,
        fx_effect TEXT NOT NULL DEFAULT 'none',
        speed_mode TEXT NOT NULL DEFAULT 'constant',
        voice_fx TEXT NOT NULL DEFAULT 'none',
        eq_preset TEXT NOT NULL DEFAULT 'none',
        "freeze" INTEGER NOT NULL DEFAULT 0,
        duck INTEGER NOT NULL DEFAULT 0,
        volume_from DOUBLE PRECISION NOT NULL DEFAULT -1,
        volume_to DOUBLE PRECISION NOT NULL DEFAULT -1,
        blend_mode TEXT NOT NULL DEFAULT 'normal',
        sub_stroke_width DOUBLE PRECISION NOT NULL DEFAULT 0,
        sub_stroke_color TEXT NOT NULL DEFAULT '#000000',
        fx_json TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
    },
    {
      label: "products",
      sql: `CREATE TABLE IF NOT EXISTS products (
        id TEXT PRIMARY KEY,
        owner_email TEXT NOT NULL,
        item_id TEXT NOT NULL,
        product_name TEXT NOT NULL,
        shop_name TEXT,
        original_url TEXT,
        affiliate_url TEXT,
        variation TEXT,
        price_reference TEXT,
        commission_type TEXT,
        key_points TEXT,
        image_url TEXT,
        category TEXT,
        niche TEXT,
        rating TEXT,
        sold_count TEXT,
        sold_source TEXT,
        creator_count INTEGER,
        evidence_label TEXT,
        status TEXT NOT NULL DEFAULT 'Chưa tạo',
        video_file TEXT,
        tiktok_post_url TEXT,
        tiktok_product_id TEXT,
        views_clicks_orders TEXT,
        commission TEXT,
        landing_clicks INTEGER NOT NULL DEFAULT 0,
        media_urls TEXT,
        fact_sheet_json TEXT,
        fact_sheet_approved INTEGER NOT NULL DEFAULT 0,
        pinned INTEGER NOT NULL DEFAULT 0,
        pinned_at TEXT,
        approval_state TEXT NOT NULL DEFAULT 'main',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
    },
    {
      label: "channel_snapshots",
      sql: `CREATE TABLE IF NOT EXISTS channel_snapshots (
        id TEXT PRIMARY KEY,
        owner_email TEXT NOT NULL,
        platform TEXT NOT NULL,
        channel_name TEXT,
        followers INTEGER,
        video_count INTEGER,
        total_likes INTEGER,
        total_views INTEGER,
        source TEXT NOT NULL DEFAULT 'Nhập tay',
        created_at TEXT NOT NULL
      )`,
    },
    {
      label: "claude_requests",
      sql: `CREATE TABLE IF NOT EXISTS claude_requests (
        id TEXT PRIMARY KEY,
        owner_email TEXT NOT NULL,
        kind TEXT NOT NULL,
        payload_json TEXT NOT NULL DEFAULT '{}',
        status TEXT NOT NULL DEFAULT 'pending',
        result_note TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
    },
    {
      label: "stats_cache",
      sql: `CREATE TABLE IF NOT EXISTS stats_cache (
        owner_email TEXT NOT NULL,
        range_key TEXT NOT NULL,
        payload TEXT NOT NULL,
        computed_at TEXT NOT NULL,
        PRIMARY KEY (owner_email, range_key)
      )`,
    },
    {
      // Device registry: light metadata (machine name + declared display
      // scale), merged/restored on purpose — not auth material.
      label: "devices",
      sql: `CREATE TABLE IF NOT EXISTS devices (
        id TEXT PRIMARY KEY,
        owner_email TEXT NOT NULL,
        name TEXT,
        platform TEXT,
        display_scale INTEGER NOT NULL DEFAULT 100,
        local_ip TEXT,
        app_version TEXT,
        last_seen_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        revoked_at TEXT
      )`,
    },
    { label: "devices.local_ip", sql: `ALTER TABLE devices ADD COLUMN IF NOT EXISTS local_ip TEXT` },
    { label: "devices.revoked_at", sql: `ALTER TABLE devices ADD COLUMN IF NOT EXISTS revoked_at TEXT` },
    { label: "sessions.device_id", sql: `ALTER TABLE sessions ADD COLUMN IF NOT EXISTS device_id TEXT` },
    { label: "sessions.updated_at", sql: `ALTER TABLE sessions ADD COLUMN IF NOT EXISTS updated_at TEXT` },
    {
      // Unified notifications: light metadata, merged/restored on
      // purpose so read state follows the account across machines.
      label: "notifications",
      sql: `CREATE TABLE IF NOT EXISTS notifications (
        id TEXT PRIMARY KEY,
        owner_email TEXT NOT NULL,
        kind TEXT NOT NULL,
        title TEXT NOT NULL,
        body TEXT,
        link_page TEXT,
        link_id TEXT,
        dedupe_key TEXT,
        read_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
    },
    { label: "idx_notifications_owner", sql: `CREATE INDEX IF NOT EXISTS idx_notifications_owner ON notifications(owner_email, read_at, created_at)` },
    { label: "idx_notifications_dedupe", sql: `CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_dedupe ON notifications(owner_email, dedupe_key) WHERE dedupe_key IS NOT NULL` },
    {
      label: "chat_read_markers",
      sql: `CREATE TABLE IF NOT EXISTS chat_read_markers (
        owner_email TEXT NOT NULL,
        thread_id TEXT NOT NULL,
        last_read_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (owner_email, thread_id)
      )`,
    },
    {
      // TikTok OAuth tokens (secrets, server-side only) — mirrored so
      // the connection survives redeploys; never sent to frontend.
      label: "agents",
      sql: `CREATE TABLE IF NOT EXISTS agents (
        id TEXT PRIMARY KEY,
        owner_email TEXT NOT NULL,
        name TEXT NOT NULL,
        token_hash TEXT NOT NULL,
        token_hint TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'active',
        last_seen_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
    },
    {
      label: "tiktok_connections",
      sql: `CREATE TABLE IF NOT EXISTS tiktok_connections (
        owner_email TEXT PRIMARY KEY,
        open_id TEXT,
        display_name TEXT,
        avatar_url TEXT,
        access_token TEXT NOT NULL,
        refresh_token TEXT,
        scope TEXT,
        access_expires_at TEXT,
        refresh_expires_at TEXT,
        connected_at TEXT NOT NULL,
        last_sync_at TEXT,
        last_error TEXT,
        updated_at TEXT NOT NULL
      )`,
    },
    {
      label: "page_views",
      sql: `CREATE TABLE IF NOT EXISTS page_views (
        id TEXT PRIMARY KEY,
        path TEXT NOT NULL,
        visited_at TEXT NOT NULL
      )`,
    },
    {
      label: "site_settings",
      sql: `CREATE TABLE IF NOT EXISTS site_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
    },
    { label: "products.image_url", sql: `ALTER TABLE products ADD COLUMN IF NOT EXISTS image_url TEXT` },
    { label: "products.category", sql: `ALTER TABLE products ADD COLUMN IF NOT EXISTS category TEXT` },
    { label: "products.rating", sql: `ALTER TABLE products ADD COLUMN IF NOT EXISTS rating TEXT` },
    { label: "products.sold_count", sql: `ALTER TABLE products ADD COLUMN IF NOT EXISTS sold_count TEXT` },
    { label: "products.sold_source", sql: `ALTER TABLE products ADD COLUMN IF NOT EXISTS sold_source TEXT` },
    { label: "products.creator_count", sql: `ALTER TABLE products ADD COLUMN IF NOT EXISTS creator_count INTEGER` },
    { label: "products.evidence_label", sql: `ALTER TABLE products ADD COLUMN IF NOT EXISTS evidence_label TEXT` },
    { label: "projects.owner_email", sql: `ALTER TABLE projects ADD COLUMN IF NOT EXISTS owner_email TEXT NOT NULL DEFAULT 'local@device'` },
    // This deployment's Neon "projects" table predates most of this schema (it
    // was missing "title" entirely, confirmed via a live write-health error) —
    // add every "base" column defensively, not just the ones added this session.
    { label: "projects.title", sql: `ALTER TABLE projects ADD COLUMN IF NOT EXISTS title TEXT NOT NULL DEFAULT 'Untitled video'` },
    { label: "projects.topic", sql: `ALTER TABLE projects ADD COLUMN IF NOT EXISTS topic TEXT NOT NULL DEFAULT ''` },
    { label: "projects.status", sql: `ALTER TABLE projects ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'draft'` },
    { label: "projects.created_at", sql: `ALTER TABLE projects ADD COLUMN IF NOT EXISTS created_at TEXT NOT NULL DEFAULT ''` },
    { label: "projects.updated_at", sql: `ALTER TABLE projects ADD COLUMN IF NOT EXISTS updated_at TEXT NOT NULL DEFAULT ''` },
    { label: "projects.aspect_ratio", sql: `ALTER TABLE projects ADD COLUMN IF NOT EXISTS aspect_ratio TEXT NOT NULL DEFAULT '9:16'` },
    { label: "projects.target_duration_sec", sql: `ALTER TABLE projects ADD COLUMN IF NOT EXISTS target_duration_sec INTEGER NOT NULL DEFAULT 120` },
    { label: "projects.voice_id", sql: `ALTER TABLE projects ADD COLUMN IF NOT EXISTS voice_id TEXT NOT NULL DEFAULT 'vi-VN-HoaiMyNeural'` },
    { label: "projects.voice_name", sql: `ALTER TABLE projects ADD COLUMN IF NOT EXISTS voice_name TEXT NOT NULL DEFAULT 'Hoai My'` },
    { label: "projects.voice_speed", sql: `ALTER TABLE projects ADD COLUMN IF NOT EXISTS voice_speed DOUBLE PRECISION NOT NULL DEFAULT 1` },
    { label: "projects.voice_pitch", sql: `ALTER TABLE projects ADD COLUMN IF NOT EXISTS voice_pitch DOUBLE PRECISION NOT NULL DEFAULT 0` },
    { label: "projects.voice_volume", sql: `ALTER TABLE projects ADD COLUMN IF NOT EXISTS voice_volume DOUBLE PRECISION NOT NULL DEFAULT 100` },
    { label: "projects.thumbnail_path", sql: `ALTER TABLE projects ADD COLUMN IF NOT EXISTS thumbnail_path TEXT` },
    { label: "projects.output_path", sql: `ALTER TABLE projects ADD COLUMN IF NOT EXISTS output_path TEXT` },
    { label: "projects.error_message", sql: `ALTER TABLE projects ADD COLUMN IF NOT EXISTS error_message TEXT` },
    { label: "projects.product_id", sql: `ALTER TABLE projects ADD COLUMN IF NOT EXISTS product_id TEXT` },
    { label: "projects.mode", sql: `ALTER TABLE projects ADD COLUMN IF NOT EXISTS mode TEXT NOT NULL DEFAULT 'content'` },
    { label: "projects.platform", sql: `ALTER TABLE projects ADD COLUMN IF NOT EXISTS platform TEXT NOT NULL DEFAULT 'generic'` },
    { label: "projects.review_status", sql: `ALTER TABLE projects ADD COLUMN IF NOT EXISTS review_status TEXT NOT NULL DEFAULT 'pending'` },
    { label: "projects.duration_mode", sql: `ALTER TABLE projects ADD COLUMN IF NOT EXISTS duration_mode TEXT NOT NULL DEFAULT 'fixed'` },
    { label: "projects.content_queue_row", sql: `ALTER TABLE projects ADD COLUMN IF NOT EXISTS content_queue_row INTEGER` },
    { label: "projects.parts_json", sql: `ALTER TABLE projects ADD COLUMN IF NOT EXISTS parts_json TEXT` },
    { label: "projects.voice_2_id", sql: `ALTER TABLE projects ADD COLUMN IF NOT EXISTS voice_2_id TEXT` },
    { label: "projects.voice_2_name", sql: `ALTER TABLE projects ADD COLUMN IF NOT EXISTS voice_2_name TEXT` },
    { label: "scenes.speaker", sql: `ALTER TABLE scenes ADD COLUMN IF NOT EXISTS speaker TEXT` },
    { label: "products.tiktok_product_id", sql: `ALTER TABLE products ADD COLUMN IF NOT EXISTS tiktok_product_id TEXT` },
    { label: "products.media_urls", sql: `ALTER TABLE products ADD COLUMN IF NOT EXISTS media_urls TEXT` },
    { label: "products.fact_sheet_json", sql: `ALTER TABLE products ADD COLUMN IF NOT EXISTS fact_sheet_json TEXT` },
    { label: "products.fact_sheet_approved", sql: `ALTER TABLE products ADD COLUMN IF NOT EXISTS fact_sheet_approved INTEGER NOT NULL DEFAULT 0` },
    { label: "products.pinned", sql: `ALTER TABLE products ADD COLUMN IF NOT EXISTS pinned INTEGER NOT NULL DEFAULT 0` },
    { label: "products.pinned_at", sql: `ALTER TABLE products ADD COLUMN IF NOT EXISTS pinned_at TEXT` },
    { label: "products.niche", sql: `ALTER TABLE products ADD COLUMN IF NOT EXISTS niche TEXT` },
    { label: "products.approval_state", sql: `ALTER TABLE products ADD COLUMN IF NOT EXISTS approval_state TEXT NOT NULL DEFAULT 'main'` },
    { label: "user_settings.product_rules", sql: `ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS product_rules TEXT` },
    { label: "user_settings.story_rules", sql: `ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS story_rules TEXT` },
    { label: "user_settings.theme", sql: `ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS theme TEXT NOT NULL DEFAULT 'dark'` },
    { label: "user_settings.ui_scale", sql: `ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS ui_scale DOUBLE PRECISION NOT NULL DEFAULT 1` },
    { label: "user_settings.storage_mode", sql: `ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS storage_mode TEXT NOT NULL DEFAULT 'server'` },
    { label: "user_settings.save_root", sql: `ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS save_root TEXT` },
    { label: "user_settings.nav_config", sql: `ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS nav_config TEXT` },
    { label: "user_settings.nav_visible_count", sql: `ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS nav_visible_count INTEGER` },
    { label: "user_settings.client_saved_at", sql: `ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS client_saved_at BIGINT` },
    { label: "user_settings.theme_colors", sql: `ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS theme_colors TEXT` },
    { label: "render_jobs.script_path", sql: `ALTER TABLE render_jobs ADD COLUMN IF NOT EXISTS script_path TEXT` },
    { label: "render_jobs.video_path", sql: `ALTER TABLE render_jobs ADD COLUMN IF NOT EXISTS video_path TEXT` },
    { label: "render_jobs.audio_path", sql: `ALTER TABLE render_jobs ADD COLUMN IF NOT EXISTS audio_path TEXT` },
    { label: "users.google_refresh_token", sql: `ALTER TABLE users ADD COLUMN IF NOT EXISTS google_refresh_token TEXT` },
    { label: "user_settings.speech_normalize", sql: `ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS speech_normalize INTEGER NOT NULL DEFAULT 1` },
    { label: "user_settings.notif_sound", sql: `ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS notif_sound INTEGER NOT NULL DEFAULT 1` },
    { label: "user_settings.client_prefs", sql: `ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS client_prefs TEXT` },
    { label: "user_settings.channel_auto_fetch", sql: `ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS channel_auto_fetch INTEGER NOT NULL DEFAULT 0` },
    { label: "user_settings.channel_auto_time", sql: `ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS channel_auto_time TEXT NOT NULL DEFAULT '07:00'` },
    { label: "user_settings.channel_auto_last_run", sql: `ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS channel_auto_last_run TEXT` },
    { label: "user_settings.channel_auto_config", sql: `ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS channel_auto_config TEXT` },
    { label: "user_settings.channel_links", sql: `ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS channel_links TEXT` },
    { label: "user_settings.voice_default", sql: `ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS voice_default TEXT` },
    { label: "user_settings.subtitle_plan", sql: `ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS subtitle_plan TEXT` },
    { label: "user_settings.agent_hours", sql: `ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS agent_hours TEXT` },
    { label: "user_settings.ui_look", sql: `ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS ui_look TEXT` },
    { label: "user_settings.image_style", sql: `ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS image_style TEXT` },
    { label: "user_settings.scene_motion", sql: `ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS scene_motion TEXT` },
    { label: "user_settings.channel_auto_runs", sql: `ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS channel_auto_runs TEXT` },
    { label: "user_settings.field_stamps_json", sql: `ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS field_stamps_json TEXT` },
    { label: "sync_watermarks_remote", sql: `CREATE TABLE IF NOT EXISTS sync_watermarks_remote (device_id TEXT NOT NULL, table_name TEXT NOT NULL, watermark TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY(device_id, table_name))` },
    { label: "sync_log_detail", sql: `CREATE TABLE IF NOT EXISTS sync_log_detail (at TEXT NOT NULL, device_id TEXT NOT NULL, device_label TEXT NOT NULL, account_email TEXT NOT NULL DEFAULT '', tables_json TEXT NOT NULL, total_rows BIGINT NOT NULL DEFAULT 0, approx_bytes BIGINT NOT NULL DEFAULT 0, ok INTEGER NOT NULL DEFAULT 1, warning TEXT, PRIMARY KEY(at, device_id))` },
    { label: "sync_daily_summary", sql: `CREATE TABLE IF NOT EXISTS sync_daily_summary (day TEXT NOT NULL, device_id TEXT NOT NULL, device_label TEXT NOT NULL, account_email TEXT NOT NULL DEFAULT '', merges INTEGER NOT NULL DEFAULT 0, total_rows BIGINT NOT NULL DEFAULT 0, approx_bytes BIGINT NOT NULL DEFAULT 0, updated_at TEXT NOT NULL, PRIMARY KEY(day, device_id, account_email))` },
    { label: "sync_wire_daily", sql: `CREATE TABLE IF NOT EXISTS sync_wire_daily (day TEXT NOT NULL, device_id TEXT NOT NULL, device_label TEXT NOT NULL, rx_bytes BIGINT NOT NULL DEFAULT 0, tx_bytes BIGINT NOT NULL DEFAULT 0, connections INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL, PRIMARY KEY(day, device_id))` },
    { label: "server_traffic_daily", sql: `CREATE TABLE IF NOT EXISTS server_traffic_daily (day TEXT NOT NULL, kind TEXT NOT NULL, bytes BIGINT NOT NULL DEFAULT 0, hits BIGINT NOT NULL DEFAULT 0, updated_at TEXT NOT NULL, PRIMARY KEY(day, kind))` },
    { label: "neon_usage_snapshot", sql: `CREATE TABLE IF NOT EXISTS neon_usage_snapshot (id TEXT PRIMARY KEY, data_transfer_bytes BIGINT NOT NULL DEFAULT 0, written_data_bytes BIGINT NOT NULL DEFAULT 0, period_start TEXT, period_end TEXT, fetched_at TEXT NOT NULL, device_label TEXT NOT NULL DEFAULT '')` },
    { label: "render_jobs.drive_file_id", sql: `ALTER TABLE render_jobs ADD COLUMN IF NOT EXISTS drive_file_id TEXT` },
    { label: "render_jobs.drive_link", sql: `ALTER TABLE render_jobs ADD COLUMN IF NOT EXISTS drive_link TEXT` },
    { label: "assets.storage_class", sql: `ALTER TABLE assets ADD COLUMN IF NOT EXISTS storage_class TEXT NOT NULL DEFAULT 'project_asset'` },
    { label: "assets.expires_at", sql: `ALTER TABLE assets ADD COLUMN IF NOT EXISTS expires_at TEXT` },
    { label: "assets.trashed_at", sql: `ALTER TABLE assets ADD COLUMN IF NOT EXISTS trashed_at TEXT` },
    { label: "assets.local_saved", sql: `ALTER TABLE assets ADD COLUMN IF NOT EXISTS local_saved INTEGER NOT NULL DEFAULT 0` },
    { label: "render_jobs.local_saved", sql: `ALTER TABLE render_jobs ADD COLUMN IF NOT EXISTS local_saved INTEGER NOT NULL DEFAULT 0` },
    { label: "render_jobs.trashed_at", sql: `ALTER TABLE render_jobs ADD COLUMN IF NOT EXISTS trashed_at TEXT` },
    { label: "assets.duration", sql: `ALTER TABLE assets ADD COLUMN IF NOT EXISTS duration DOUBLE PRECISION` },
    { label: "assets.local_path", sql: `ALTER TABLE assets ADD COLUMN IF NOT EXISTS local_path TEXT` },
    { label: "assets.proxy_path", sql: `ALTER TABLE assets ADD COLUMN IF NOT EXISTS proxy_path TEXT` },
    { label: "scenes.source_asset_id", sql: `ALTER TABLE scenes ADD COLUMN IF NOT EXISTS source_asset_id TEXT` },
    { label: "scenes.source_start", sql: `ALTER TABLE scenes ADD COLUMN IF NOT EXISTS source_start DOUBLE PRECISION` },
    { label: "scenes.source_end", sql: `ALTER TABLE scenes ADD COLUMN IF NOT EXISTS source_end DOUBLE PRECISION` },
    { label: "scenes.voice_duration_sec", sql: `ALTER TABLE scenes ADD COLUMN IF NOT EXISTS voice_duration_sec DOUBLE PRECISION` },
    { label: "scenes.visual_query", sql: `ALTER TABLE scenes ADD COLUMN IF NOT EXISTS visual_query TEXT` },
    { label: "timeline_clips.sub_font_size", sql: `ALTER TABLE timeline_clips ADD COLUMN IF NOT EXISTS sub_font_size DOUBLE PRECISION NOT NULL DEFAULT 16` },
    { label: "timeline_clips.sub_color", sql: `ALTER TABLE timeline_clips ADD COLUMN IF NOT EXISTS sub_color TEXT NOT NULL DEFAULT '#ffffff'` },
    { label: "timeline_clips.sub_font_family", sql: `ALTER TABLE timeline_clips ADD COLUMN IF NOT EXISTS sub_font_family TEXT NOT NULL DEFAULT 'Segoe UI, Arial, sans-serif'` },
    { label: "timeline_clips.brightness", sql: `ALTER TABLE timeline_clips ADD COLUMN IF NOT EXISTS brightness DOUBLE PRECISION NOT NULL DEFAULT 100` },
    { label: "timeline_clips.contrast", sql: `ALTER TABLE timeline_clips ADD COLUMN IF NOT EXISTS contrast DOUBLE PRECISION NOT NULL DEFAULT 100` },
    { label: "timeline_clips.saturation", sql: `ALTER TABLE timeline_clips ADD COLUMN IF NOT EXISTS saturation DOUBLE PRECISION NOT NULL DEFAULT 100` },
    { label: "timeline_clips.temperature", sql: `ALTER TABLE timeline_clips ADD COLUMN IF NOT EXISTS temperature DOUBLE PRECISION NOT NULL DEFAULT 0` },
    { label: "timeline_clips.fade_in", sql: `ALTER TABLE timeline_clips ADD COLUMN IF NOT EXISTS fade_in DOUBLE PRECISION NOT NULL DEFAULT 0` },
    { label: "timeline_clips.fade_out", sql: `ALTER TABLE timeline_clips ADD COLUMN IF NOT EXISTS fade_out DOUBLE PRECISION NOT NULL DEFAULT 0` },
    { label: "timeline_clips.reverse", sql: `ALTER TABLE timeline_clips ADD COLUMN IF NOT EXISTS reverse INTEGER NOT NULL DEFAULT 0` },
    { label: "timeline_clips.bg_blur", sql: `ALTER TABLE timeline_clips ADD COLUMN IF NOT EXISTS bg_blur INTEGER NOT NULL DEFAULT 0` },
    { label: "timeline_clips.normalize", sql: `ALTER TABLE timeline_clips ADD COLUMN IF NOT EXISTS normalize INTEGER NOT NULL DEFAULT 0` },
    { label: "timeline_clips.denoise", sql: `ALTER TABLE timeline_clips ADD COLUMN IF NOT EXISTS denoise INTEGER NOT NULL DEFAULT 0` },
    { label: "timeline_clips.flip", sql: `ALTER TABLE timeline_clips ADD COLUMN IF NOT EXISTS flip TEXT NOT NULL DEFAULT 'none'` },
    { label: "timeline_clips.kf_scale_from", sql: `ALTER TABLE timeline_clips ADD COLUMN IF NOT EXISTS kf_scale_from DOUBLE PRECISION` },
    { label: "timeline_clips.kf_scale_to", sql: `ALTER TABLE timeline_clips ADD COLUMN IF NOT EXISTS kf_scale_to DOUBLE PRECISION` },
    { label: "timeline_clips.kf_x_from", sql: `ALTER TABLE timeline_clips ADD COLUMN IF NOT EXISTS kf_x_from DOUBLE PRECISION` },
    { label: "timeline_clips.kf_x_to", sql: `ALTER TABLE timeline_clips ADD COLUMN IF NOT EXISTS kf_x_to DOUBLE PRECISION` },
    { label: "timeline_clips.kf_y_from", sql: `ALTER TABLE timeline_clips ADD COLUMN IF NOT EXISTS kf_y_from DOUBLE PRECISION` },
    { label: "timeline_clips.kf_y_to", sql: `ALTER TABLE timeline_clips ADD COLUMN IF NOT EXISTS kf_y_to DOUBLE PRECISION` },
    { label: "timeline_clips.fx_effect", sql: `ALTER TABLE timeline_clips ADD COLUMN IF NOT EXISTS fx_effect TEXT NOT NULL DEFAULT 'none'` },
    { label: "timeline_clips.speed_mode", sql: `ALTER TABLE timeline_clips ADD COLUMN IF NOT EXISTS speed_mode TEXT NOT NULL DEFAULT 'constant'` },
    { label: "timeline_clips.voice_fx", sql: `ALTER TABLE timeline_clips ADD COLUMN IF NOT EXISTS voice_fx TEXT NOT NULL DEFAULT 'none'` },
    { label: "timeline_clips.eq_preset", sql: `ALTER TABLE timeline_clips ADD COLUMN IF NOT EXISTS eq_preset TEXT NOT NULL DEFAULT 'none'` },
    { label: "timeline_clips.freeze", sql: `ALTER TABLE timeline_clips ADD COLUMN IF NOT EXISTS "freeze" INTEGER NOT NULL DEFAULT 0` },
    { label: "timeline_clips.duck", sql: `ALTER TABLE timeline_clips ADD COLUMN IF NOT EXISTS duck INTEGER NOT NULL DEFAULT 0` },
    { label: "timeline_clips.volume_from", sql: `ALTER TABLE timeline_clips ADD COLUMN IF NOT EXISTS volume_from DOUBLE PRECISION NOT NULL DEFAULT -1` },
    { label: "timeline_clips.volume_to", sql: `ALTER TABLE timeline_clips ADD COLUMN IF NOT EXISTS volume_to DOUBLE PRECISION NOT NULL DEFAULT -1` },
    { label: "timeline_clips.blend_mode", sql: `ALTER TABLE timeline_clips ADD COLUMN IF NOT EXISTS blend_mode TEXT NOT NULL DEFAULT 'normal'` },
    { label: "timeline_clips.sub_stroke_width", sql: `ALTER TABLE timeline_clips ADD COLUMN IF NOT EXISTS sub_stroke_width DOUBLE PRECISION NOT NULL DEFAULT 0` },
    { label: "timeline_clips.sub_stroke_color", sql: `ALTER TABLE timeline_clips ADD COLUMN IF NOT EXISTS sub_stroke_color TEXT NOT NULL DEFAULT '#000000'` },
    { label: "timeline_clips.fx_json", sql: `ALTER TABLE timeline_clips ADD COLUMN IF NOT EXISTS fx_json TEXT NOT NULL DEFAULT ''` },
    { label: "timeline_tracks.sub_pos_x", sql: `ALTER TABLE timeline_tracks ADD COLUMN IF NOT EXISTS sub_pos_x DOUBLE PRECISION NOT NULL DEFAULT 0` },
    { label: "timeline_tracks.sub_pos_y", sql: `ALTER TABLE timeline_tracks ADD COLUMN IF NOT EXISTS sub_pos_y DOUBLE PRECISION NOT NULL DEFAULT 0` },
    { label: "timeline_tracks.sub_width_pct", sql: `ALTER TABLE timeline_tracks ADD COLUMN IF NOT EXISTS sub_width_pct DOUBLE PRECISION NOT NULL DEFAULT 70` },
    { label: "timeline_tracks.sub_font_size", sql: `ALTER TABLE timeline_tracks ADD COLUMN IF NOT EXISTS sub_font_size DOUBLE PRECISION NOT NULL DEFAULT 16` },
    { label: "timeline_tracks.sub_color", sql: `ALTER TABLE timeline_tracks ADD COLUMN IF NOT EXISTS sub_color TEXT NOT NULL DEFAULT '#ffffff'` },
    { label: "timeline_tracks.sub_bg_color", sql: `ALTER TABLE timeline_tracks ADD COLUMN IF NOT EXISTS sub_bg_color TEXT NOT NULL DEFAULT 'rgba(0,0,0,0.55)'` },
    { label: "timeline_tracks.sub_font_family", sql: `ALTER TABLE timeline_tracks ADD COLUMN IF NOT EXISTS sub_font_family TEXT NOT NULL DEFAULT 'Segoe UI, Arial, sans-serif'` },
    { label: "timeline_tracks.sub_stroke_width", sql: `ALTER TABLE timeline_tracks ADD COLUMN IF NOT EXISTS sub_stroke_width DOUBLE PRECISION NOT NULL DEFAULT 2` },
    { label: "timeline_tracks.sub_stroke_color", sql: `ALTER TABLE timeline_tracks ADD COLUMN IF NOT EXISTS sub_stroke_color TEXT NOT NULL DEFAULT '#000000'` },
    { label: "assets.updated_at", sql: `ALTER TABLE assets ADD COLUMN IF NOT EXISTS updated_at TEXT` },
    {
      // Deletion tombstones (2026-12-09): incremental merge can no
      // longer infer deletes from a full-table pull, so every delete
      // of a merged row leaves a small tombstone other machines apply
      // on their next merge. key_json is a predicate ({"id":...} or
      // {"project_id":...}); rows recreated after deleted_at survive.
      label: "sync_tombstones",
      sql: `CREATE TABLE IF NOT EXISTS sync_tombstones (
        id TEXT PRIMARY KEY,
        table_name TEXT NOT NULL,
        key_json TEXT NOT NULL,
        deleted_at TEXT NOT NULL
      )`,
    },
    { label: "idx_sync_tombstones_deleted", sql: `CREATE INDEX IF NOT EXISTS idx_sync_tombstones_deleted ON sync_tombstones(deleted_at)` },
    { label: "idx_projects_owner_email", sql: `CREATE INDEX IF NOT EXISTS idx_projects_owner_email ON projects(owner_email)` },
    { label: "idx_render_jobs_project_id", sql: `CREATE INDEX IF NOT EXISTS idx_render_jobs_project_id ON render_jobs(project_id)` },
    { label: "idx_assets_project_id", sql: `CREATE INDEX IF NOT EXISTS idx_assets_project_id ON assets(project_id)` },
    { label: "idx_scenes_project_id_order", sql: `CREATE INDEX IF NOT EXISTS idx_scenes_project_id_order ON scenes(project_id, scene_order)` },
    { label: "idx_timeline_tracks_project_id_order", sql: `CREATE INDEX IF NOT EXISTS idx_timeline_tracks_project_id_order ON timeline_tracks(project_id, track_order)` },
    { label: "idx_timeline_clips_track_id", sql: `CREATE INDEX IF NOT EXISTS idx_timeline_clips_track_id ON timeline_clips(track_id)` },
    { label: "idx_timeline_clips_project_id", sql: `CREATE INDEX IF NOT EXISTS idx_timeline_clips_project_id ON timeline_clips(project_id)` },
    ...["claude_requests","projects","products","scenes","timeline_tracks","timeline_clips","render_jobs","video_gen_jobs","user_settings","devices","notifications","chat_read_markers","tiktok_connections","agents","assets"].map((t) => ({
      label: `idx_${t}_updated_at`,
      sql: `CREATE INDEX IF NOT EXISTS idx_${t}_updated_at ON ${t}(updated_at)`,
    })),
    { label: "idx_channel_snapshots_created_at", sql: `CREATE INDEX IF NOT EXISTS idx_channel_snapshots_created_at ON channel_snapshots(created_at)` },
  ];

  pgSchemaStepFailures = [];
  for (const step of steps) {
    try {
      await pool.query(step.sql);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      pgSchemaStepFailures.push({ label: step.label, error: message, at: new Date().toISOString() });
      console.warn(
        `Postgres schema step "${step.label}" failed — skipping, other tables are unaffected. ` +
          `Cause: ${message}`,
      );
    }
  }
}

let pgWriteFailureCount = 0;
let pgWriteSuccessCount = 0;
let pgLastWriteError: string | null = null;
let pgLastWriteErrorAt: string | null = null;
let pgSchemaStepFailures: { label: string; error: string; at: string }[] = [];
// Mirror writes attempted while no pool is configured (DATABASE_URL
// missing) used to vanish with zero trace — "everything looks fine,
// nothing syncs". Count them and log at most once a minute.
let pgSkippedNoPoolCount = 0;
let pgLastNoPoolLogAt = 0;
// Bridge-merge health, surfaced via /health so a stuck sync is visible
// state, not something discovered by missing commands.
let lastMergeAt: string | null = null;
let lastMergeOkAt: string | null = null;
let lastMergeError: string | null = null;
let lastMergeErrorAt: string | null = null;

export function getBridgeMergeHealth() {
  return { lastMergeAt, lastMergeOkAt, lastMergeError, lastMergeErrorAt };
}

/** Deletes specific product rows directly from Postgres by id, bypassing
 *  the normal delete path (deleteProduct only mirrors a delete to Postgres
 *  when the LOCAL row existed and was actually removed — a row that only
 *  exists in Postgres, e.g. because an earlier delete's fire-and-forget
 *  pgExec mirror call failed silently while the local SQLite delete still
 *  succeeded, can never be reached through it). Awaited (not the usual
 *  fire-and-forget pgExec) since callers need to know it actually ran.
 *  Returns how many rows were actually deleted. */
export async function deletePostgresProductsById(ids: string[]): Promise<number> {
  const pool = pgPool;
  if (!pool || ids.length === 0) return 0;
  const placeholders = ids.map((_, i) => `$${i + 1}`).join(",");
  const result = await pool.query(`DELETE FROM products WHERE id IN (${placeholders})`, ids);
  mirrorDeleteIds("products", ids);
  return result.rowCount ?? 0;
}

export function getPgWriteHealth() {
  return {
    configured: pgPool !== null,
    successCount: pgWriteSuccessCount,
    failureCount: pgWriteFailureCount,
    skippedNoPoolCount: pgSkippedNoPoolCount,
    lastError: pgLastWriteError,
    lastErrorAt: pgLastWriteErrorAt,
    schemaStepFailures: pgSchemaStepFailures,
    merge: getBridgeMergeHealth(),
  };
}

const PG_WRITE_TIMEOUT_MS = 30_000;

let sharedWriteListener: (() => void) | null = null;
/** Called after a row other machines care about has reached Postgres. */
export function onSharedWrite(listener: () => void) { sharedWriteListener = listener; }
const MUSE_SEEN_SQL = "INSERT INTO site_settings (key, value, updated_at) VALUES ($1, $2, $3) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at /* last seen */";
function isSharedWrite(sql: string): boolean {
  if (sql.startsWith("UPDATE agents SET last_seen_at") || sql === MUSE_SEEN_SQL) return false; // must not keep itself awake
  const table = /^\s*(?:INSERT INTO|DELETE FROM|UPDATE)\s+"?(\w+)/i.exec(sql)?.[1] ?? "";
  return table in MERGE_TABLE_STAMPS || table === "sync_tombstones" || table === "site_settings";
}

async function pgExec(sql: string, params: unknown[] = []): Promise<boolean> {
  const pool = pgPool;
  if (!pool) {
    pgSkippedNoPoolCount++;
    const now = Date.now();
    if (now - pgLastNoPoolLogAt > 60_000) {
      pgLastNoPoolLogAt = now;
      console.warn(
        `Postgres mirror write SKIPPED: no DATABASE_URL configured (${pgSkippedNoPoolCount} write(s) skipped so far). ` +
          "Data is only in local SQLite and will NOT reach the server/other machines until this is fixed.",
      );
    }
    return false;
  }
  let succeeded = false;
  pgWriteQueue = pgWriteQueue
    .then(async () => {
      // Retry transient failures before giving up: Neon cold starts and
      // dropped connections are routine on the free tier, and a single-shot
      // mirror write that fails is lost forever — for user_settings that
      // silently reverted the owner's saved nav/theme customization on
      // the next boot restore (Postgres is the only durable store; the
      // Render disk is ephemeral). 3 attempts total, ~800ms then ~1600ms
      // backoff, still serialized through the same write queue; only a
      // write that exhausts its retries counts as a failure.
      const backoffsMs = [800, 1600];
      let lastError: unknown = null;
      for (let attempt = 0; attempt <= backoffsMs.length; attempt++) {
        try {
          // Per-attempt timeout on top of the pool's query_timeout: the
          // queue is serialized, so one hung query must never block every
          // later mirror write (commands, projects, settings) forever.
          // A timed-out attempt counts as a failure and the queue moves on.
          await Promise.race([
            pool.query(sql, params),
            new Promise((_, reject) =>
              setTimeout(() => reject(new Error(`Postgres mirror write timed out after ${PG_WRITE_TIMEOUT_MS}ms`)), PG_WRITE_TIMEOUT_MS),
            ),
          ]);
          pgWriteSuccessCount++;
          succeeded = true;
          return;
        } catch (error) {
          lastError = error;
          if (attempt < backoffsMs.length) {
            await new Promise((resolve) => setTimeout(resolve, backoffsMs[attempt]));
          }
        }
      }
      throw lastError;
    })
    .catch((error) => {
      pgWriteFailureCount++;
      pgLastWriteError = error instanceof Error ? error.message : String(error);
      pgLastWriteErrorAt = new Date().toISOString();
      console.warn("Postgres mirror write failed:", pgLastWriteError);
    });
  await pgWriteQueue;
  if (succeeded && isSharedWrite(sql)) {
    neonWorkAt = Date.now();
    sharedWriteListener?.();
  }
  return succeeded;
}

function mirrorUpsert(table: string, row: DbRow, conflictKey: string) { mirrorUpsertMany(table, [row], conflictKey); }
/** Rows that belong together go in ONE statement, so another machine that
 *  syncs meanwhile sees all of them or none (2026-12-21: a PC read 27 of 150
 *  scenes and made a one-minute voice). All rows have the same columns. */
function mirrorUpsertMany(table: string, rows: DbRow[], conflictKey: string) {
  if (!rows.length) return;
  const cols = Object.keys(rows[0]);
  const params = rows.flatMap((row) => cols.map((col) => row[col]));
  const values = rows.map((_, r) => `(${cols.map((_, i) => `$${r * cols.length + i + 1}`).join(", ")})`).join(", ");
  // Quote every identifier: column names like timeline_clips.freeze are
  // reserved words in Postgres and fail unquoted.
  const q = (name: string) => `"${name.replace(/"/g, '""')}"`;
  const conflictCols = conflictKey.split(",").map((c) => q(c.trim())).join(", ");
  const updates = cols.filter((col) => col !== conflictKey).map((col) => `${q(col)} = EXCLUDED.${q(col)}`).join(", ");
  void pgExec(
    `INSERT INTO ${table} (${cols.map(q).join(", ")}) VALUES ${values} ON CONFLICT (${conflictCols}) DO UPDATE SET ${updates}`,
    params,
  );
}


/** Tables merged incrementally from Postgres, with the timestamp column
 *  used as the pull watermark. channel_snapshots is append-only, so
 *  created_at is its change stamp; every other table carries updated_at
 *  (assets gained one 2026-12-09 for exactly this). */
const MERGE_TABLE_STAMPS: Record<string, string> = {
  claude_requests: "updated_at",
  projects: "updated_at",
  products: "updated_at",
  scenes: "updated_at",
  channel_snapshots: "created_at",
  assets: "updated_at",
  timeline_tracks: "updated_at",
  timeline_clips: "updated_at",
  render_jobs: "updated_at",
  video_gen_jobs: "updated_at",
  user_settings: "updated_at",
  devices: "updated_at",
  notifications: "updated_at",
  chat_read_markers: "updated_at",
  tiktok_connections: "updated_at",
  agents: "updated_at",
  // Sessions merge too (2026-12-09): a redeploy/reboot must not log
  // everyone out — the cookie survives in the browser, so the session
  // row must be pullable from Neon incrementally, not only via the
  // full boot restore. Deletes travel as tombstones (deleteSession /
  // revokeDevice), and the revoked-device guard in getSession stays.
  sessions: "updated_at",
  // Auth identity merges too (2026-12-09): local_auth was boot-restore
  // only, so a Render redeploy with Neon quota exhausted lost the row
  // locally, has_totp flipped false and the QR/Authenticator tab vanished
  // though TOTP was enrolled. Incremental merge keeps it present.
  users: "updated_at",
  local_auth: "updated_at",
  login_email_codes: "updated_at",
  // Device tokens merge too (2026-12-09): one fixed token per machine
  // must be findable after a Render redeploy (reuse, not re-mint) and
  // a per-machine revoke/delete must reach every backend. Rows are
  // tiny; incremental pull only moves changed tokens.
  device_tokens: "updated_at",
};
export type MergeTable = keyof typeof MERGE_TABLE_STAMPS;

/** Overlap re-pulled behind each watermark: covers rows whose mirror-up
 *  landed late and small clock skew between machines. Re-merged rows are
 *  idempotent and the local-newer check protects in-flight local writes.
 *  CRITICAL (2026-12-09 live bug): the overlap window must SEAL once
 *  wall-clock time passes watermark+overlap. Anchoring the floor at
 *  watermark-overlap forever re-pulled every row stamped inside that
 *  window on EVERY merge — auto-import created 2,106 scenes within a
 *  few minutes, so each merge re-transferred all 2,106 (~951KB) and
 *  the watermark never advanced past the burst. After sealing, only
 *  rows stamped strictly after the watermark are pulled; a late row
 *  from an offline machine still lands because its stamp is newer
 *  than the watermark it missed. */
const MERGE_OVERLAP_MS = 5 * 60 * 1000;
/** Tables written many rows at a time, where a pull can land in the middle. */
const OVERLAP_TABLES = new Set(["scenes", "timeline_tracks", "timeline_clips", "assets", "products"]);

/** Normalize any stamp shape (ISO text, PG timestamp Date, local-offset
 *  text) to canonical ISO so string comparison is chronological. */
function normalizeStamp(value: unknown): string {
  if (value == null) return "";
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? "" : value.toISOString();
  const s = String(value);
  const t = Date.parse(s);
  return Number.isNaN(t) ? s : new Date(t).toISOString();
}

function getWatermark(table: string): string | null {
  const row = db.prepare("SELECT watermark FROM sync_watermarks WHERE table_name = ?").get(table) as { watermark: string } | undefined;
  const wm = row?.watermark ? normalizeStamp(row.watermark) : "";
  return wm || null;
}
/** Many small writes as one disk sync. One sync per write froze the server
 *  for 1–4 seconds after a merge on slow disks. Synchronous work only. */
function inOneWrite(work: () => void) {
  db.exec("BEGIN");
  try {
    work();
    db.exec("COMMIT");
  } catch (error) {
    try { db.exec("ROLLBACK"); } catch { /* nothing to roll back */ }
    throw error;
  }
}
function setWatermark(table: string, watermark: string) {
  const next = normalizeStamp(watermark);
  if (!next) return;
  const current = getWatermark(table);
  if (current && current >= next) return;
  db.prepare(
    "INSERT INTO sync_watermarks (table_name, watermark, updated_at) VALUES (?, ?, ?) ON CONFLICT(table_name) DO UPDATE SET watermark = excluded.watermark, updated_at = excluded.updated_at",
  ).run(table, next, new Date().toISOString());
  // Durable per-device watermark on Neon: survives Render redeploys so
  // the server never re-pulls everything after a restart. Forward-only.
  try {
    const { deviceId } = syncDeviceIdentity();
    void pgExec(
      `INSERT INTO sync_watermarks_remote (device_id, table_name, watermark, updated_at) VALUES ($1,$2,$3,$4)
       ON CONFLICT (device_id, table_name) DO UPDATE SET watermark = GREATEST(sync_watermarks_remote.watermark, EXCLUDED.watermark), updated_at = EXCLUDED.updated_at`,
      [deviceId, table, next, new Date().toISOString()],
    );
  } catch { /* mirror is best-effort; local watermark still works */ }
}
/** WHERE clause + param for an incremental pull. Inside the overlap
 *  window (watermark stamp is recent): >= watermark-overlap, catching
 *  late mirror-ups. Sealed (watermark stamp older than overlap):
 *  strictly > watermark, so a historical burst is never re-pulled. */
function watermarkWhere(stampExpr: string, watermark: string): { sql: string; param: string } {
  const t = Date.parse(watermark);
  if (Number.isNaN(t)) return { sql: `${stampExpr} >= $1`, param: watermark };
  if (Date.now() - t > MERGE_OVERLAP_MS) return { sql: `${stampExpr} > $1`, param: watermark };
  return { sql: `${stampExpr} >= $1`, param: new Date(t - MERGE_OVERLAP_MS).toISOString() };
}

/** Mirror a delete to Postgres AND leave a tombstone so other machines
 *  delete their local copy on the next incremental merge (a full pull
 *  used to imply deletes by absence; an incremental pull cannot).
 *  key is a predicate object, e.g. { id } or { project_id }. Rows
 *  recreated after the delete stamp survive tombstone application. */
function mirrorDelete(table: string, key: Record<string, string>, deletedAt = new Date().toISOString()) {
  const cols = Object.keys(key);
  const where = cols.map((c, i) => `"${c}" = $${i + 1}`).join(" AND ");
  void pgExec(`DELETE FROM ${table} WHERE ${where}`, cols.map((c) => key[c]));
  if (!(table in MERGE_TABLE_STAMPS)) return;
  void pgExec(
    "INSERT INTO sync_tombstones (id, table_name, key_json, deleted_at) VALUES ($1, $2, $3, $4) ON CONFLICT (id) DO NOTHING",
    [`tomb_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`, table, JSON.stringify(key), deletedAt],
  );
}
function mirrorDeleteIds(table: string, ids: string[]) {
  for (const idValue of ids) mirrorDelete(table, { id: idValue });
}

export async function loadPostgresIntoSqlite() {
  const pool = pgPool;
  if (!pool) return;
  await initPostgresMirror();
  // Full restore (20 tables, ~1MB+) only when local data is empty (fresh
  // install / wiped Render disk) or stale (>25 days since last sync,
  // beyond tombstone retention). A machine with current local data only
  // needs the incremental merge — Render waking from sleep used to
  // re-pull everything on every wake, a major Neon transfer burn.
  const localProjects = (db.prepare("SELECT COUNT(*) AS n FROM projects").get() as { n: number }).n;
  const localUsers = (db.prepare("SELECT COUNT(*) AS n FROM users").get() as { n: number }).n;
  const lastSync = getWatermark("__last_sync__");
  const staleMs = 25 * 24 * 60 * 60 * 1000;
  const isStale = !lastSync || Date.now() - Date.parse(lastSync) > staleMs;
  if ((localProjects > 0 || localUsers > 0) && !isStale && getWatermark("projects")) {
    console.log("Postgres boot: local data current — incremental merge instead of full restore.");
    await mergeBridgeTablesFromPostgres({ force: true });
    return;
  }
  const tables = ["users", "local_auth", "device_tokens", "user_settings", "projects", "render_jobs", "video_gen_jobs", "assets", "scenes", "timeline_tracks", "timeline_clips", "sessions", "products", "channel_snapshots", "claude_requests", "stats_cache", "devices", "notifications", "chat_read_markers", "tiktok_connections", "agents"] as const;
  // Per-table restore results. A table is only replaced locally when its
  // Postgres SELECT actually SUCCEEDED: a failed SELECT (e.g. Neon cold
  // start right after a redeploy) must keep the local rows untouched —
  // treating the failure as "empty table" and still running DELETE is what
  // wiped channel_snapshots (visible at 17:14, gone by 17:32 on 2026-12-05)
  // and could wipe any other mirrored table the same way.
  const fetched = Object.fromEntries(
    await Promise.all(
      tables.map(async (table) => {
        try {
          return [table, { ok: true, rows: (await pool.query(`SELECT * FROM ${table}`)).rows as DbRow[] }];
        } catch (error) {
          console.warn(
            `Postgres table "${table}" unavailable — KEEPING local rows for this table (not treating it as empty). ` +
              `Cause: ${error instanceof Error ? error.message : String(error)}`,
          );
          return [table, { ok: false, rows: [] as DbRow[] }];
        }
      }),
    ),
  ) as Record<(typeof tables)[number], { ok: boolean; rows: DbRow[] }>;
  // Replace each table atomically: DELETE + INSERT inside a per-table
  // SAVEPOINT, all within one transaction. The previous shape deleted ALL
  // tables first and inserted afterwards with no transaction — one bad
  // row (e.g. a Postgres column the local schema lacks, inserted
  // verbatim) threw mid-restore after earlier tables were already
  // deleted, leaving the local mirror gutted; the boot retry then
  // re-deleted identically 10 times. Now: columns are filtered to the
  // local schema, and a table whose replace fails rolls back to its
  // previous local rows — a table is never left deleted-but-not-
  // reinserted, and one bad table never takes the others down.
  // (PRAGMA foreign_keys is never enabled in this app, so per-table
  // replace order cannot cascade; parents-first order kept anyway.)
  const insertOrder = ["users", "local_auth", "device_tokens", "user_settings", "projects", "render_jobs", "video_gen_jobs", "assets", "scenes", "timeline_tracks", "timeline_clips", "sessions", "products", "channel_snapshots", "claude_requests", "stats_cache", "devices", "notifications", "chat_read_markers", "tiktok_connections", "agents"] as const;
  const failedTables: string[] = [];
  db.exec("BEGIN");
  try {
    for (const table of insertOrder) {
      if (!fetched[table].ok) continue;
      db.exec(`SAVEPOINT restore_${table}`);
      try {
        const localCols = new Set(
          (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map((c) => c.name),
        );
        db.exec(`DELETE FROM ${table};`);
        for (const row of fetched[table].rows) {
          const cols = Object.keys(row).filter((col) => localCols.has(col));
          if (!cols.length) continue;
          const placeholders = cols.map(() => "?").join(", ");
          db.prepare(`INSERT OR REPLACE INTO ${table} (${cols.join(", ")}) VALUES (${placeholders})`).run(
            ...cols.map((col) => row[col]),
          );
        }
        db.exec(`RELEASE restore_${table}`);
      } catch (error) {
        try {
          db.exec(`ROLLBACK TO restore_${table}`);
          db.exec(`RELEASE restore_${table}`);
        } catch {
          // Savepoint already gone — the loud log below is what matters.
        }
        failedTables.push(table);
        console.error(
          `Postgres mirror restore: table "${table}" FAILED — previous local rows kept, other tables unaffected. ` +
            `Cause: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    db.exec("COMMIT");
  } catch (error) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // Nothing to roll back (e.g. BEGIN itself failed).
    }
    throw error;
  }
  const skipped = tables.filter((table) => !fetched[table].ok);
  if (skipped.length) {
    console.warn(`Postgres mirror restore kept local data for ${skipped.length} table(s) whose SELECT failed: ${skipped.join(", ")}`);
  }
  if (failedTables.length) {
    console.error(`Postgres mirror restore kept local data for ${failedTables.length} table(s) whose replace failed: ${failedTables.join(", ")}`);
  }
  inOneWrite(() => {
    for (const [table, stamp] of Object.entries(MERGE_TABLE_STAMPS)) {
      const entry = (fetched as Record<string, { ok: boolean; rows: DbRow[] }>)[table];
      if (!entry?.ok) continue;
      let max = "";
      for (const row of entry.rows) {
        const v = normalizeStamp(row[stamp]);
        if (v > max) max = v;
      }
      if (max) setWatermark(table, max);
    }
    setWatermark("__last_sync__", new Date().toISOString());
  });
  console.log(`Postgres metadata mirror enabled (${fetched.projects.ok ? fetched.projects.rows.length : 0} projects loaded).`);
}

/**
 * Bridge-facing refresh: merge the shared light-metadata tables from the
 * Postgres mirror into local SQLite. Unlike the boot restore this never
 * deletes: rows merge by primary key, and a local row is only
 * overwritten when the Postgres row is at least as new (updated_at,
 * where the table has one), so a local write whose own mirror-up is
 * still in flight is never clobbered by its stale copy. This is what
 * lets requests filed from the DESKTOP exe (whose backend mirrors them
 * up to Postgres) become visible to the web backend's /api/bridge/*
 * handlers immediately — previously the bridge only saw whatever the
 * last boot restore had loaded, so exe-filed requests sat invisible in
 * Postgres until the web backend happened to restart.
 *
 * Scope: metadata/status only. Heavy files (video/voice/image bytes)
 * never travel through Postgres — the exe holds the full local copy,
 * the server is the light cloud that says what exists and how far each
 * job got, so the same account on two PCs sees the same projects,
 * timeline, render/voice job status and settings. device_tokens/users/local_auth/sessions merge
 * incrementally (2026-12-09) so logins and the QR/Authenticator tab
 * survive redeploys/reboots.
 */
export interface SyncTransferEntry { id: number; at: string; deviceId: string | null; deviceLabel: string | null; accountEmail: string | null; warning: string | null; tables: Array<{ table: string; rows: number; approxBytes: number }>; totalRows: number; approxBytes: number; ok: boolean }

/** Identity of THIS backend for sync-log tagging: Server web on Render,
 *  otherwise the machine name (DEVICE_NAME env from exe provisioning,
 *  else hostname — e.g. his PC vs laptop). */
export function syncDeviceIdentity(): { deviceId: string; deviceLabel: string } {
  if (process.env.RENDER || process.env.APP_ENV === "production") return { deviceId: "server-web", deviceLabel: "Server web" };
  const label = (process.env.DEVICE_NAME || os.hostname() || "Máy này").trim();
  const deviceId = "exe-" + createHash("sha256").update(label).digest("hex").slice(0, 16);
  return { deviceId, deviceLabel: label };
}
function syncAccountEmail(): string {
  try {
    const row = db.prepare("SELECT email FROM user_settings ORDER BY updated_at DESC LIMIT 1").get() as { email: string } | undefined;
    return row?.email ?? "";
  } catch { return ""; }
}
function localDayKey(d = new Date()): string {
  // Account day is Asia/Saigon on every surface (web server runs UTC).
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

function recordSyncTransfer(fetched: Array<{ table: string; rows: DbRow[] }>, tombstoneCount: number, ok: boolean, warning?: string | null) {
  try {
    const tables = fetched.map((f) => ({ table: f.table, rows: f.rows.length, approxBytes: f.rows.reduce((sum, r) => sum + Buffer.byteLength(JSON.stringify(r), "utf8"), 0) }));
    if (tombstoneCount) tables.push({ table: "sync_tombstones", rows: tombstoneCount, approxBytes: tombstoneCount * 120 });
    const totalRows = tables.reduce((a, t) => a + t.rows, 0);
    const approxBytes = tables.reduce((a, t) => a + t.approxBytes, 0);
    const { deviceId, deviceLabel } = syncDeviceIdentity();
    const accountEmail = syncAccountEmail();
    const at = new Date().toISOString();
    db.prepare("INSERT INTO sync_transfer_log (at, tables_json, total_rows, approx_bytes, ok, device_id, device_label, account_email, warning) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").run(at, JSON.stringify(tables), totalRows, approxBytes, ok ? 1 : 0, deviceId, deviceLabel, accountEmail, warning ?? null);
    db.prepare("DELETE FROM sync_transfer_log WHERE at < ?").run(new Date(Date.now() - 30 * 86400_000).toISOString());
    // Daily summary: local accumulate + tiny mirror-up to Neon (one row
    // per machine/day) so every machine sees account-wide totals and
    // the server's summary survives Render redeploys.
    const day = localDayKey();
    if (!counterSeeded.has(day)) void seedCountersFromNeon(day);
    wireMirrorUp();
    db.prepare(`INSERT INTO sync_daily_summary (day, device_id, device_label, account_email, merges, total_rows, approx_bytes, updated_at)
      VALUES (?, ?, ?, ?, 1, ?, ?, ?)
      ON CONFLICT(day, device_id, account_email) DO UPDATE SET device_label = excluded.device_label,
        merges = merges + 1, total_rows = total_rows + excluded.total_rows,
        approx_bytes = approx_bytes + excluded.approx_bytes, updated_at = excluded.updated_at`)
      .run(day, deviceId, deviceLabel, accountEmail, totalRows, approxBytes, at);
    db.prepare("DELETE FROM sync_daily_summary WHERE day < ?").run(localDayKey(new Date(Date.now() - 35 * 86400_000)));
    const sum = db.prepare("SELECT merges, total_rows, approx_bytes FROM sync_daily_summary WHERE day = ? AND device_id = ? AND account_email = ?").get(day, deviceId, accountEmail) as { merges: number; total_rows: number; approx_bytes: number } | undefined;
    if (totalRows > 0 || !ok) {
      void pgExec(
        `INSERT INTO sync_log_detail (at, device_id, device_label, account_email, tables_json, total_rows, approx_bytes, ok, warning)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (at, device_id) DO NOTHING`,
        [at, deviceId, deviceLabel, accountEmail, JSON.stringify(tables), totalRows, approxBytes, ok ? 1 : 0, warning ?? null],
      );
    }
    if (sum) {
      void pgExec(
        `INSERT INTO sync_daily_summary (day, device_id, device_label, account_email, merges, total_rows, approx_bytes, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (day, device_id, account_email) DO UPDATE SET device_label = EXCLUDED.device_label,
           merges = GREATEST(sync_daily_summary.merges, EXCLUDED.merges),
           total_rows = GREATEST(sync_daily_summary.total_rows, EXCLUDED.total_rows),
           approx_bytes = GREATEST(sync_daily_summary.approx_bytes, EXCLUDED.approx_bytes),
           updated_at = EXCLUDED.updated_at`,
        [day, deviceId, deviceLabel, accountEmail, sum.merges, sum.total_rows, sum.approx_bytes, at],
      );
    }
  } catch (e) { console.warn("sync transfer log failed:", e instanceof Error ? e.message : String(e)); }
}
function mapSyncLogRow(r: Record<string, unknown>): SyncTransferEntry {
  return { id: Number(r.id), at: String(r.at), deviceId: (r.device_id as string) ?? null, deviceLabel: (r.device_label as string) ?? null, accountEmail: (r.account_email as string) ?? null, warning: (r.warning as string) ?? null, tables: JSON.parse(String(r.tables_json || "[]")), totalRows: Number(r.total_rows), approxBytes: Number(r.approx_bytes), ok: Number(r.ok) === 1 };
}
export function listSyncTransferLog(limit = 100): SyncTransferEntry[] {
  const rows = db.prepare("SELECT * FROM sync_transfer_log ORDER BY id DESC LIMIT ?").all(Math.min(500, Math.max(1, limit))) as Array<Record<string, unknown>>;
  return rows.map(mapSyncLogRow);
}
export function syncTransferSummary() {
  const now = new Date(); const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
  const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
  const last30Start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29).toISOString();
  const q = (from: string) => db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(total_rows),0) AS rows, COALESCE(SUM(approx_bytes),0) AS bytes FROM sync_transfer_log WHERE at >= ?").get(from) as { n: number; rows: number; bytes: number };
  const m = q(monthStart), d = q(dayStart), l30 = q(last30Start);
  return { month: { merges: m.n, rows: m.rows, approxBytes: m.bytes, since: monthStart }, today: { merges: d.n, rows: d.rows, approxBytes: d.bytes, since: dayStart }, last30: { merges: l30.n, rows: l30.rows, approxBytes: l30.bytes, since: last30Start } };
}

/** Hạn mức truyền dữ liệu Neon theo tháng (giờ VN): 5 GB tới hết 12/2026, từ 01/2027 còn 500 MB. */
let trafficSavedAt = Date.now();
/** Web server only. Goes along while Neon is awake anyway, else twice an hour. */
export async function saveServerTraffic(force = false): Promise<boolean> {
  if (!pgPool || (!force && Date.now() - trafficSavedAt < (neonIsAwake() ? 5 : 30) * 60_000)) return false;
  const rows = takeTraffic();
  if (!rows.length) return false;
  trafficSavedAt = Date.now();
  try {
    await pgPool.query(`INSERT INTO server_traffic_daily (day, kind, bytes, hits, updated_at) SELECT day, kind, bytes, hits, $5::text FROM unnest($1::text[], $2::text[], $3::bigint[], $4::bigint[]) AS t(day, kind, bytes, hits)
      ON CONFLICT (day, kind) DO UPDATE SET bytes = server_traffic_daily.bytes + EXCLUDED.bytes, hits = server_traffic_daily.hits + EXCLUDED.hits, updated_at = EXCLUDED.updated_at`,
      [rows.map((r) => r.day), rows.map((r) => r.kind), rows.map((r) => r.bytes), rows.map((r) => r.hits), new Date().toISOString()]);
    return true;
  } catch (error) {
    putBackTraffic(rows);
    console.warn("server traffic not saved:", error instanceof Error ? error.message : String(error));
    return false;
  }
}
/** This month's bytes per kind, straight from Neon: works while the web server is stopped. */
export async function readServerTraffic(): Promise<{ since: string | null; bytes: number; kinds: Record<string, number> } | null> {
  if (!pgPool) return null;
  try {
    const month = trafficDay().slice(0, 7);
    const rows = (await pgPool.query("SELECT kind, SUM(bytes) AS bytes, MIN(day) AS since FROM server_traffic_daily WHERE day >= $1 GROUP BY kind", [`${month}-01`])).rows as Array<{ kind: string; bytes: string; since: string }>;
    const kinds = Object.fromEntries(rows.map((r) => [r.kind, Number(r.bytes)]));
    return { since: rows.map((r) => r.since).sort()[0] ?? null, bytes: Object.values(kinds).reduce((a, b) => a + b, 0), kinds };
  } catch { return null; }
}
export function neonTransferLimitBytes(day: string): number { return day >= "2027-01-01" ? 500 * 1024 ** 2 : 5 * 1024 ** 3; }
// ===== Neon API (official project usage), key kept on this machine only =====
type NeonApiConfig = { apiKey: string; projectId: string; source: "env" | "local" };
function getLocalSecret(name: string): string { try { return (db.prepare("SELECT value FROM local_secrets WHERE name = ?").get(name) as { value: string } | undefined)?.value ?? ""; } catch { return ""; } }
function setLocalSecret(name: string, value: string) {
  if (value) db.prepare("INSERT INTO local_secrets (name, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(name) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at").run(name, value, new Date().toISOString());
  else db.prepare("DELETE FROM local_secrets WHERE name = ?").run(name);
}
/** An agent's token as made on this machine, so its owner can look at it again.
 *  Stays in local_secrets: the shared database only ever holds the hash. */
export function saveAgentToken(agentId: string, token: string): void { setLocalSecret(`agent_token:${agentId}`, token); }
export function readAgentToken(agentId: string): string { return getLocalSecret(`agent_token:${agentId}`); }
function neonApiConfig(): NeonApiConfig | null {
  if (process.env.NEON_API_KEY) return { apiKey: process.env.NEON_API_KEY, projectId: process.env.NEON_PROJECT_ID || "", source: "env" };
  const apiKey = getLocalSecret("neon_api_key");
  return apiKey ? { apiKey, projectId: getLocalSecret("neon_project_id"), source: "local" } : null;
}
export type NeonUsageSnapshot = { dataTransferBytes: number; writtenDataBytes: number; periodStart: string | null; periodEnd: string | null; fetchedAt: string; deviceLabel: string; projectId?: string; projectName?: string };
let neonUsageCache: NeonUsageSnapshot | null = null;
let neonUsageError: string | null = null;
let neonUsageInflight: Promise<NeonUsageSnapshot | null> | null = null;
async function neonApiGet(path: string, apiKey: string): Promise<Record<string, unknown>> {
  const res = await fetch("https://console.neon.tech/api/v2" + path, { headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" }, signal: AbortSignal.timeout(10_000) });
  if (res.status === 401) throw new Error("API key không hợp lệ hoặc đã bị xoá (401).");
  if (res.status === 403) throw new Error("API key không có quyền xem project này (403).");
  if (res.status === 404) throw new Error("Không tìm thấy project — kiểm tra lại Project ID (404).");
  if (!res.ok) throw new Error(`Neon API lỗi ${res.status}.`);
  return (await res.json()) as Record<string, unknown>;
}
/** Read the project's usage counters from the Neon API (console.neon.tech —
 *  not the database, so this costs no Neon data transfer). */
export async function fetchNeonUsage(force = false): Promise<NeonUsageSnapshot | null> {
  const cfg = neonApiConfig(); if (!cfg) return null;
  if (!force && neonUsageCache && Date.now() - Date.parse(neonUsageCache.fetchedAt) < 10 * 60_000) return neonUsageCache;
  if (neonUsageInflight) return neonUsageInflight;
  neonUsageInflight = (async () => {
    try {
      let projectId = cfg.projectId;
      if (!projectId) {
        const list = ((await neonApiGet("/projects?limit=100", cfg.apiKey)).projects as Array<{ id: string }> | undefined) ?? [];
        if (list.length !== 1) throw new Error(list.length ? `Tài khoản có ${list.length} project — hãy nhập Project ID.` : "Không thấy project nào với key này.");
        projectId = list[0].id;
      }
      const p = (await neonApiGet(`/projects/${encodeURIComponent(projectId)}`, cfg.apiKey)).project as Record<string, unknown> | undefined;
      if (!p) throw new Error("Neon API không trả về thông tin project.");
      if (p.data_transfer_bytes === undefined) throw new Error("Neon API không trả về số truyền dữ liệu (data_transfer_bytes) cho gói này.");
      const snap: NeonUsageSnapshot = { dataTransferBytes: Number(p.data_transfer_bytes) || 0, writtenDataBytes: Number(p.written_data_bytes) || 0, periodStart: (p.consumption_period_start as string) ?? null, periodEnd: (p.consumption_period_end as string) ?? null, fetchedAt: new Date().toISOString(), deviceLabel: syncDeviceIdentity().deviceLabel, projectId, projectName: String(p.name ?? "") };
      neonUsageCache = snap; neonUsageError = null; invalidateSyncLogReportCache();
      if (force && !neonIsAwake()) return snap; // background refresh: do not wake it for this
      void pgExec(`INSERT INTO neon_usage_snapshot (id, data_transfer_bytes, written_data_bytes, period_start, period_end, fetched_at, device_label) VALUES ('project',$1,$2,$3,$4,$5,$6)
        ON CONFLICT (id) DO UPDATE SET data_transfer_bytes = EXCLUDED.data_transfer_bytes, written_data_bytes = EXCLUDED.written_data_bytes, period_start = EXCLUDED.period_start, period_end = EXCLUDED.period_end, fetched_at = EXCLUDED.fetched_at, device_label = EXCLUDED.device_label`,
        [snap.dataTransferBytes, snap.writtenDataBytes, snap.periodStart, snap.periodEnd, snap.fetchedAt, snap.deviceLabel]);
      return snap;
    } catch (e) { neonUsageError = e instanceof Error ? e.message : String(e); return null; }
    finally { neonUsageInflight = null; }
  })();
  return neonUsageInflight;
}
// Any machine that has a key (Render via NEON_API_KEY, or a PC where it was
// entered) refreshes the official number on its own every 30 min and
// writes it to Neon, so every other machine's Dashboard stays current
// without anyone opening the web one. The call goes to console.neon.tech,
// not the database: it costs no Neon data transfer.
if (pgPool) {
  const tick = () => { if (neonApiConfig()) void fetchNeonUsage(true); };
  setTimeout(tick, 30_000).unref();
  setInterval(tick, 30 * 60_000).unref();
}
export function getNeonApiStatus() {
  const cfg = neonApiConfig();
  return { configured: !!cfg, source: cfg?.source ?? null, keyHint: cfg ? cfg.apiKey.slice(0, 5) + "…" + cfg.apiKey.slice(-4) : null, projectId: cfg?.projectId || neonUsageCache?.projectId || null, lastError: neonUsageError, snapshot: neonUsageCache };
}
export async function saveNeonApiConfig(apiKey: string, projectId: string) {
  const key = apiKey.trim(), pid = projectId.trim();
  if (key && !/^napi_[A-Za-z0-9]{20,}$/.test(key)) throw new Error("API key Neon phải bắt đầu bằng napi_.");
  if (pid && !/^[a-z0-9-]{6,64}$/.test(pid)) throw new Error("Project ID không đúng dạng (vd: aged-wildflower-123456).");
  setLocalSecret("neon_api_key", key); setLocalSecret("neon_project_id", key ? pid : "");
  neonUsageCache = null; neonUsageError = null;
  return key ? fetchNeonUsage(true) : null;
}

export interface SyncLogFilters { device?: string; from?: string; to?: string; table?: string; minBytes?: number; onlyErrors?: boolean; page?: number; pageSize?: number; dashFrom?: string }
/** Full sync-log report: account-wide summary (today + last 30 days,
 *  per machine, from Neon daily summaries merged with local) plus
 *  filtered/paginated detail from this machine's 30-day log. */
// Dashboard/log reads cost Neon data transfer, so a repeat view within a
// minute (refresh clicks, re-opening the popup) reuses the last result.
const syncReportCache = new Map<string, { at: number; value: Awaited<ReturnType<typeof computeSyncLogReport>> }>();
export function invalidateSyncLogReportCache() { syncReportCache.clear(); }
export async function getSyncLogReport(filters: SyncLogFilters = {}) {
  if (!pgPool) return computeSyncLogReport(filters);
  const key = JSON.stringify(filters), hit = syncReportCache.get(key);
  if (hit && Date.now() - hit.at < 60_000) return hit.value;
  const value = await computeSyncLogReport(filters);
  for (const [k, v] of syncReportCache) if (Date.now() - v.at >= 60_000) syncReportCache.delete(k);
  syncReportCache.set(key, { at: Date.now(), value });
  return value;
}
async function computeSyncLogReport(filters: SyncLogFilters = {}) {
  const pageSize = [50, 100, 200, 300, 400, 500].includes(Number(filters.pageSize)) ? Number(filters.pageSize) : 50;
  const page = Math.max(1, Number(filters.page) || 1);
  const today = localDayKey();
  const from30 = localDayKey(new Date(Date.now() - 29 * 86400_000));
  // Daily summaries: Neon (all machines) merged with local (this machine,
  // in case its mirror-up has not landed yet) — take max per key.
  type SumRow = { day: string; device_id: string; device_label: string; account_email: string; merges: number; total_rows: number; approx_bytes: number };
  const byKey = new Map<string, SumRow>();
  const absorb = (rows: SumRow[]) => {
    for (const r of rows) {
      const key = `${r.day}|${r.device_id}|${r.account_email}`;
      const cur = byKey.get(key);
      if (!cur || Number(r.approx_bytes) > Number(cur.approx_bytes)) byKey.set(key, { ...r, merges: Number(r.merges), total_rows: Number(r.total_rows), approx_bytes: Number(r.approx_bytes) });
    }
  };
  try { absorb(db.prepare("SELECT * FROM sync_daily_summary WHERE day >= ?").all(from30) as SumRow[]); } catch { /* table may not exist on very old local DB */ }
  // One Neon read of the daily summaries, from the start of the previous
  // month (the chart needs that far back), reused below for the chart.
  const [ty0, tm0] = today.split("-").map(Number);
  const pgSumFrom = `${tm0 === 1 ? ty0 - 1 : ty0}-${String(tm0 === 1 ? 12 : tm0 - 1).padStart(2, "0")}-01` < from30 ? `${tm0 === 1 ? ty0 - 1 : ty0}-${String(tm0 === 1 ? 12 : tm0 - 1).padStart(2, "0")}-01` : from30;
  let pgSumRows: SumRow[] | null = null;
  if (pgPool) {
    try {
      pgSumRows = (await pgPool.query("SELECT day, device_id, device_label, account_email, merges, total_rows, approx_bytes FROM sync_daily_summary WHERE day >= $1", [pgSumFrom])).rows as SumRow[];
      absorb(pgSumRows.filter((r) => r.day >= from30));
    } catch (e) { console.warn("sync daily summary Neon read failed:", e instanceof Error ? e.message : String(e)); }
  }
  // Per-pass detail (Neon mirror of every machine), aggregated ON Neon so
  // only small result tables cross the wire — never the raw 30-day rows:
  //  · per VN day × machine: passes, rows, bytes, abnormal (>100 KB) bytes
  //  · today per VN hour × machine: normal / abnormal bytes
  //  · the 10 latest abnormal passes (with their table lists)
  // Local log is the fallback (no Neon cost) when Neon has none / fails.
  type DetAgg = SumRow & { abnormal_bytes: number };
  let detAgg: DetAgg[] = [];
  let hourRows: Array<{ hour: number; device_id: string; merges: number; normal: number; abnormal: number }> = [];
  let abnormalRaw: Array<Record<string, unknown>> = [];
  const todayStartIso = new Date(`${today}T00:00:00+07:00`).toISOString();
  let detFromNeon = false;
  if (pgPool) {
    try {
      const vnTs = "(at::timestamptz AT TIME ZONE 'Asia/Ho_Chi_Minh')";
      const [a, h, ab] = await Promise.all([
        pgPool.query(`SELECT to_char(${vnTs}, 'YYYY-MM-DD') AS day, device_id, MAX(device_label) AS device_label, account_email, COUNT(*) AS merges, COALESCE(SUM(total_rows),0) AS total_rows, COALESCE(SUM(approx_bytes),0) AS approx_bytes, COALESCE(SUM(CASE WHEN approx_bytes > 102400 THEN approx_bytes ELSE 0 END),0) AS abnormal_bytes FROM sync_log_detail WHERE at >= $1 GROUP BY 1, device_id, account_email`, [`${from30}T00:00:00`]),
        pgPool.query(`SELECT EXTRACT(HOUR FROM ${vnTs})::int AS hour, device_id, COUNT(*) AS merges, COALESCE(SUM(CASE WHEN approx_bytes <= 102400 THEN approx_bytes ELSE 0 END),0) AS normal, COALESCE(SUM(CASE WHEN approx_bytes > 102400 THEN approx_bytes ELSE 0 END),0) AS abnormal FROM sync_log_detail WHERE at >= $1 GROUP BY 1, 2`, [todayStartIso]),
        pgPool.query("SELECT at, device_id, device_label, account_email, tables_json, total_rows, approx_bytes, ok, warning FROM sync_log_detail WHERE at >= $1 AND approx_bytes > 102400 ORDER BY at DESC LIMIT 10", [`${from30}T00:00:00`]),
      ]);
      detAgg = (a.rows as Array<Record<string, unknown>>).map((r) => ({ day: String(r.day), device_id: String(r.device_id ?? "unknown"), device_label: String(r.device_label ?? r.device_id ?? "—"), account_email: String(r.account_email ?? ""), merges: Number(r.merges), total_rows: Number(r.total_rows), approx_bytes: Number(r.approx_bytes), abnormal_bytes: Number(r.abnormal_bytes) }));
      hourRows = (h.rows as Array<Record<string, unknown>>).map((r) => ({ hour: Number(r.hour), device_id: String(r.device_id ?? "unknown"), merges: Number(r.merges), normal: Number(r.normal), abnormal: Number(r.abnormal) }));
      abnormalRaw = ab.rows as Array<Record<string, unknown>>;
      detFromNeon = detAgg.length > 0;
    } catch (e) { console.warn("sync log detail aggregate (Neon) failed:", e instanceof Error ? e.message : String(e)); }
  }
  if (!detFromNeon) {
    try {
      const local = db.prepare("SELECT * FROM sync_transfer_log WHERE at >= ? ORDER BY id DESC LIMIT 5000").all(`${from30}T00:00:00`) as Array<Record<string, unknown>>;
      const vn = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hour12: false });
      const agg = new Map<string, DetAgg>(), hrs = new Map<string, { hour: number; device_id: string; merges: number; normal: number; abnormal: number }>();
      for (const r of local) {
        const parts = Object.fromEntries(vn.formatToParts(new Date(String(r.at))).map((x) => [x.type, x.value]));
        const day = `${parts.year}-${parts.month}-${parts.day}`, bytes = Number(r.approx_bytes) || 0, dev = String(r.device_id ?? "unknown"), ab = bytes > 102400 ? bytes : 0;
        const k = `${day}|${dev}|${r.account_email ?? ""}`;
        const d = agg.get(k) ?? { day, device_id: dev, device_label: String(r.device_label ?? dev), account_email: String(r.account_email ?? ""), merges: 0, total_rows: 0, approx_bytes: 0, abnormal_bytes: 0 };
        d.merges++; d.total_rows += Number(r.total_rows) || 0; d.approx_bytes += bytes; d.abnormal_bytes += ab; agg.set(k, d);
        if (day === today) { const hour = Number(parts.hour) % 24, hk = `${hour}|${dev}`; const x = hrs.get(hk) ?? { hour, device_id: dev, merges: 0, normal: 0, abnormal: 0 }; x.merges++; if (ab) x.abnormal += ab; else x.normal += bytes; hrs.set(hk, x); }
      }
      detAgg = [...agg.values()]; hourRows = [...hrs.values()];
      abnormalRaw = local.filter((r) => Number(r.approx_bytes) > 102400).slice(0, 10);
    } catch { /* old local DB */ }
  }
  // Reconcile: a machine whose counter restarted (Server web after a Render
  // redeploy) under-reports in its summary; the detail is every pass, so
  // per machine/day take the larger. Zero-row passes have 0 bytes.
  for (const d of detAgg) {
    const key = `${d.day}|${d.device_id}|${d.account_email}`;
    const cur = byKey.get(key);
    const row: SumRow = { day: d.day, device_id: d.device_id, device_label: d.device_label, account_email: d.account_email, merges: d.merges, total_rows: d.total_rows, approx_bytes: d.approx_bytes };
    if (!cur) byKey.set(key, row);
    else if (d.approx_bytes > cur.approx_bytes) byKey.set(key, { ...cur, approx_bytes: d.approx_bytes, total_rows: Math.max(cur.total_rows, d.total_rows), merges: Math.max(cur.merges, d.merges) });
  }
  const sums = [...byKey.values()];
  const allMachines = new Map<string, string>();
  for (const r of sums) allMachines.set(r.device_id, r.device_label);
  const bucket = (rows: SumRow[]) => {
    const per = new Map<string, { deviceId: string; deviceLabel: string; merges: number; rows: number; approxBytes: number }>();
    for (const r of rows) {
      const e = per.get(r.device_id) ?? { deviceId: r.device_id, deviceLabel: r.device_label, merges: 0, rows: 0, approxBytes: 0 };
      e.merges += r.merges; e.rows += r.total_rows; e.approxBytes += r.approx_bytes;
      per.set(r.device_id, e);
    }
    for (const [id, label] of allMachines) if (!per.has(id)) per.set(id, { deviceId: id, deviceLabel: label, merges: 0, rows: 0, approxBytes: 0 });
    const machines = [...per.values()].sort((a, b) => b.approxBytes - a.approxBytes);
    return { machines, total: { merges: machines.reduce((a, m) => a + m.merges, 0), rows: machines.reduce((a, m) => a + m.rows, 0), approxBytes: machines.reduce((a, m) => a + m.approxBytes, 0) } };
  };
  // Detail (this machine's log, tagged rows; legacy rows untagged).
  const where: string[] = []; const params: unknown[] = [];
  if (filters.device && filters.device !== "all") { where.push("(device_id = ? OR device_label = ?)"); params.push(filters.device, filters.device); }
  if (filters.from) { where.push("at >= ?"); params.push(`${filters.from}T00:00:00`); }
  if (filters.to) { where.push("at <= ?"); params.push(`${filters.to}T23:59:59.999`); }
  if (filters.table && filters.table !== "all") { where.push("tables_json LIKE ?"); params.push(`%"table":"${filters.table.replace(/[^a-z_]/g, "")}"%`); }
  if (filters.minBytes != null && filters.minBytes >= 0) { where.push("approx_bytes > ?"); params.push(filters.minBytes); }
  if (filters.onlyErrors) where.push("ok = 0");
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  let agg = db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(total_rows),0) AS rows, COALESCE(SUM(approx_bytes),0) AS bytes FROM sync_transfer_log ${whereSql}`).get(...params) as { n: number; rows: number; bytes: number };
  let rows = db.prepare(`SELECT * FROM sync_transfer_log ${whereSql} ORDER BY id DESC LIMIT ? OFFSET ?`).all(...params, pageSize, (page - 1) * pageSize) as Array<Record<string, unknown>>;
  // Account-wide detail: Neon mirror holds every machine's entries.
  if (pgPool) {
    try {
      const pgWhere: string[] = []; const pgParams: unknown[] = []; let i = 1;
      if (filters.device && filters.device !== "all") { pgWhere.push(`(device_id = $${i} OR device_label = $${i})`); pgParams.push(filters.device); i++; }
      if (filters.from) { pgWhere.push(`at >= $${i++}`); pgParams.push(`${filters.from}T00:00:00`); }
      if (filters.to) { pgWhere.push(`at <= $${i++}`); pgParams.push(`${filters.to}T23:59:59.999`); }
      if (filters.table && filters.table !== "all") { pgWhere.push(`tables_json LIKE $${i++}`); pgParams.push(`%"table":"${filters.table.replace(/[^a-z_]/g, "")}"%`); }
      if (filters.minBytes != null && filters.minBytes >= 0) { pgWhere.push(`approx_bytes > $${i++}`); pgParams.push(filters.minBytes); }
      if (filters.onlyErrors) pgWhere.push("ok = 0");
      const pgWhereSql = pgWhere.length ? `WHERE ${pgWhere.join(" AND ")}` : "";
      const aggRes = await pgPool.query(`SELECT COUNT(*) AS n, COALESCE(SUM(total_rows),0) AS rows, COALESCE(SUM(approx_bytes),0) AS bytes FROM sync_log_detail ${pgWhereSql}`, pgParams);
      const pgAgg = aggRes.rows[0] as { n: string; rows: string; bytes: string };
      if (Number(pgAgg.n) > 0) {
        const res = await pgPool.query(`SELECT at, device_id, device_label, account_email, tables_json, total_rows, approx_bytes, ok, warning FROM sync_log_detail ${pgWhereSql} ORDER BY at DESC LIMIT $${i} OFFSET $${i + 1}`, [...pgParams, pageSize, (page - 1) * pageSize]);
        agg = { n: Number(pgAgg.n), rows: Number(pgAgg.rows), bytes: Number(pgAgg.bytes) };
        rows = res.rows.map((r: Record<string, unknown>, idx: number) => ({ id: idx, ...r }));
      }
    } catch (e) { console.warn("sync log detail Neon read failed:", e instanceof Error ? e.message : String(e)); }
  }
  const tableNames = Object.keys(MERGE_TABLE_STAMPS);
  // Dashboard aggregates from the detail aggregates above.
  const hourly = Array.from({ length: 24 }, (_, h) => ({ hour: h, merges: 0, approxBytes: 0, abnormalBytes: 0, devices: {} as Record<string, number> }));
  const dailyMap = new Map<string, { day: string; merges: number; approxBytes: number; abnormalBytes: number }>();
  for (const d of detAgg) { const x = dailyMap.get(d.day) ?? { day: d.day, merges: 0, approxBytes: 0, abnormalBytes: 0 }; x.merges += d.merges; x.approxBytes += d.approx_bytes; x.abnormalBytes += d.abnormal_bytes; dailyMap.set(d.day, x); }
  for (const r of hourRows) { const h = hourly[r.hour % 24]; h.merges += r.merges; h.approxBytes += r.normal + r.abnormal; h.abnormalBytes += r.abnormal; if (r.normal) h.devices[r.device_id] = (h.devices[r.device_id] || 0) + r.normal; }
  const abnormalRecent = abnormalRaw.map((r, idx) => mapSyncLogRow({ id: idx, ...r }));
  // Dashboard day series for a calendar-month view: per-day account totals
  // from the daily summaries (every machine, every merge) over
  // [dashFrom | first day of previous month, today]; abnormal bytes per
  // day come from the detail rows above (last 30 days).
  const [ty, tm] = today.split("-").map(Number);
  const prevMonthStart = `${tm === 1 ? ty - 1 : ty}-${String(tm === 1 ? 12 : tm - 1).padStart(2, "0")}-01`;
  const dashFrom = /^\d{4}-\d{2}-\d{2}$/.test(filters.dashFrom || "") && (filters.dashFrom as string) < prevMonthStart ? (filters.dashFrom as string) : prevMonthStart;
  const daySum = new Map<string, SumRow>();
  const absorbDay = (rows: SumRow[]) => {
    for (const r of rows) {
      const key = `${r.day}|${r.device_id}|${r.account_email}`;
      const cur = daySum.get(key);
      if (!cur || Number(r.approx_bytes) > Number(cur.approx_bytes)) daySum.set(key, { ...r, merges: Number(r.merges), total_rows: Number(r.total_rows), approx_bytes: Number(r.approx_bytes) });
    }
  };
  try { absorbDay(db.prepare("SELECT * FROM sync_daily_summary WHERE day >= ?").all(dashFrom) as SumRow[]); } catch { /* old local DB */ }
  if (pgPool) {
    try { absorbDay(pgSumRows && dashFrom >= pgSumFrom ? pgSumRows.filter((r) => r.day >= dashFrom) : (await pgPool.query("SELECT day, device_id, device_label, account_email, merges, total_rows, approx_bytes FROM sync_daily_summary WHERE day >= $1", [dashFrom])).rows as SumRow[]); }
    catch (e) { console.warn("sync dashboard daily read failed:", e instanceof Error ? e.message : String(e)); }
  }
  const days = new Map<string, { day: string; merges: number; approxBytes: number; abnormalBytes: number }>();
  for (const r of daySum.values()) {
    const d = days.get(r.day) ?? { day: r.day, merges: 0, approxBytes: 0, abnormalBytes: dailyMap.get(r.day)?.abnormalBytes ?? 0 };
    d.merges += r.merges; d.approxBytes += r.approx_bytes; days.set(r.day, d);
  }
  for (const d of dailyMap.values()) if (!days.has(d.day)) days.set(d.day, { ...d });
  // Same per-machine reconciliation for the chart's last-30-day part.
  {
    const recon = new Map<string, number>();
    for (const r of sums) recon.set(r.day, (recon.get(r.day) ?? 0) + r.approx_bytes);
    for (const [day, bytes] of recon) { const d = days.get(day); if (d && bytes > d.approxBytes) d.approxBytes = bytes; }
  }
  // Wire meter (real bytes on the Postgres connection, every machine) and
  // the official Neon API number (if a key is set up on some machine).
  wireFlushLocal();
  const wireKey = new Map<string, { day: string; device_id: string; device_label: string; rx: number; tx: number; conns: number }>();
  const absorbWire = (rows: Array<Record<string, unknown>>) => { for (const r of rows) { const k = `${r.day}|${r.device_id}`; const rx = Number(r.rx_bytes) || 0; const cur = wireKey.get(k); if (!cur || rx > cur.rx) wireKey.set(k, { day: String(r.day), device_id: String(r.device_id), device_label: String(r.device_label), rx, tx: Number(r.tx_bytes) || 0, conns: Number(r.connections) || 0 }); } };
  try { absorbWire(db.prepare("SELECT * FROM sync_wire_daily WHERE day >= ?").all(dashFrom) as Array<Record<string, unknown>>); } catch { /* old local DB */ }
  // This process's not-yet-flushed bytes are already in local after wireFlushLocal().
  let official: NeonUsageSnapshot | null = null;
  if (pgPool) {
    try { absorbWire((await pgPool.query("SELECT day, device_id, device_label, rx_bytes, tx_bytes, connections FROM sync_wire_daily WHERE day >= $1", [dashFrom])).rows); } catch (e) { console.warn("wire daily read failed:", e instanceof Error ? e.message : String(e)); }
    try { const o = (await pgPool.query("SELECT * FROM neon_usage_snapshot WHERE id = 'project'")).rows[0] as Record<string, unknown> | undefined;
      if (o) official = { dataTransferBytes: Number(o.data_transfer_bytes), writtenDataBytes: Number(o.written_data_bytes), periodStart: (o.period_start as string) ?? null, periodEnd: (o.period_end as string) ?? null, fetchedAt: String(o.fetched_at), deviceLabel: String(o.device_label || "") }; } catch { /* table not created yet */ }
  }
  const mine = await fetchNeonUsage().catch(() => null);
  if (mine && (!official || mine.fetchedAt >= official.fetchedAt)) official = mine;
  const wireDays = new Map<string, { day: string; rxBytes: number; txBytes: number; connections: number; devices: Record<string, number> }>();
  for (const w of wireKey.values()) { const d = wireDays.get(w.day) ?? { day: w.day, rxBytes: 0, txBytes: 0, connections: 0, devices: {} }; d.rxBytes += w.rx; d.txBytes += w.tx; d.connections += w.conns; d.devices[w.device_id] = (d.devices[w.device_id] ?? 0) + w.rx; wireDays.set(w.day, d); }
  const wireLabels: Record<string, string> = {}; for (const w of wireKey.values()) wireLabels[w.device_id] = w.device_label;
  return {
    wire: { daily: [...wireDays.values()].sort((a, b) => a.day.localeCompare(b.day)), labels: wireLabels, since: [...wireDays.keys()].sort()[0] ?? null },
    neonOfficial: official,
    neonApi: getNeonApiStatus(),
    dashboard: { hourly, daily: [...days.values()].filter((d) => d.day >= dashFrom).sort((a, b) => a.day.localeCompare(b.day)), dailyFrom: dashFrom, abnormalRecent },
    today: { day: today, ...bucket(sums.filter((r) => r.day === today)) },
    last30: { from: from30, to: today, ...bucket(sums) },
    transferLimitBytes: neonTransferLimitBytes(today),
    filtered: { merges: agg.n, rows: agg.rows, approxBytes: agg.bytes },
    entries: rows.map(mapSyncLogRow),
    page, pageSize, totalPages: Math.max(1, Math.ceil(agg.n / pageSize)),
    tables: tableNames,
    thisDevice: syncDeviceIdentity(),
  };
}

/** Anti-repeat guard (2026-12-09 scenes loop): a table re-pulling
 *  near-its-entire row set with an unchanged max stamp two merges in a
 *  row is a watermark loop, not real change — warn in the sync log and
 *  back that table off for a while. Real changes (newer max stamp)
 *  reset the counter and sync normally; nothing is dropped, the next
 *  pull after backoff fetches everything newer than the watermark. */
const repeatGuard = new Map<string, { lastMaxStamp: string; consecutive: number; backoffUntil: number }>();
const REPEAT_BACKOFF_MS = 10 * 60 * 1000;
function repeatGuardCheck(table: string, pulledRows: number, maxStamp: string): string | null {
  if (pulledRows < 50) { const g = repeatGuard.get(table); if (g) g.consecutive = 0; return null; }
  let localCount = 0;
  try { localCount = (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n; } catch { return null; }
  if (!localCount || pulledRows < localCount * 0.9) { const g = repeatGuard.get(table); if (g) g.consecutive = 0; return null; }
  const g = repeatGuard.get(table) ?? { lastMaxStamp: "", consecutive: 0, backoffUntil: 0 };
  if (maxStamp && maxStamp === g.lastMaxStamp) g.consecutive += 1; else g.consecutive = 1;
  g.lastMaxStamp = maxStamp;
  repeatGuard.set(table, g);
  if (g.consecutive >= 2) {
    g.backoffUntil = Date.now() + REPEAT_BACKOFF_MS;
    g.consecutive = 0;
    return `⚠️ Chốt chống lặp: bảng ${table} kéo lại ${pulledRows} dòng không đổi 2 lượt liên tiếp — tạm giãn nhịp bảng này 10 phút (dữ liệu mới vẫn đồng bộ ở lượt sau).`;
  }
  return null;
}
function repeatGuardBackedOff(table: string): boolean {
  const g = repeatGuard.get(table);
  return Boolean(g && g.backoffUntil > Date.now());
}

let mergeInFlight: Promise<void> | null = null;
let lastMergeStartedAt = 0;
let trailingMergeTimer: ReturnType<typeof setTimeout> | null = null;
/** Anti-repeat window for ordinary endpoint-triggered merges. Push
 *  events (desktop data-changed / notifications-changed) pass force and
 *  merge immediately, so realtime behavior is unchanged; a throttled
 *  call schedules one trailing merge so nothing is ever dropped. */
const MERGE_MIN_INTERVAL_MS = 12_000;
let emptyMergeStreak = 0;
function mergeMinIntervalMs(): number {
  // Idle backoff: consecutive empty merges stretch the polling gap so
  // an untouched app stops paying per-query overhead all night. Any
  // real change (or a forced merge) resets to the fast interval.
  if (emptyMergeStreak >= 10) return 180_000;
  if (emptyMergeStreak >= 4) return 60_000;
  return MERGE_MIN_INTERVAL_MS;
}

/** While the other side reports its writes, a page polling this server does
 *  not need to look in Postgres: nothing there has changed. The hourly pass
 *  covers a report that got lost. */
const QUIET_MERGE_MAX_AGE_MS = 60 * 60_000;
let remoteChanged = true;
let remoteReportsLive: () => boolean = () => false;
export function setRemoteReportsLive(check: () => boolean) { remoteReportsLive = check; }
export function noteRemoteChange() { remoteChanged = true; }

export function mergeBridgeTablesFromPostgres(options?: { force?: boolean; tables?: MergeTable[] }): Promise<void> {
  if (!pgPool) return Promise.resolve();
  // Coalesce: overlapping triggers share ONE running merge; a trigger
  // arriving mid-merge schedules a trailing pass so rows written during
  // the merge are still picked up promptly.
  if (mergeInFlight) {
    scheduleTrailingMerge(options);
    return mergeInFlight;
  }
  const sinceLast = Date.now() - lastMergeStartedAt;
  if (!options?.force && !remoteChanged && sinceLast < QUIET_MERGE_MAX_AGE_MS && remoteReportsLive()) return Promise.resolve();
  if (!options?.force && sinceLast < mergeMinIntervalMs()) {
    scheduleTrailingMerge(options);
    return Promise.resolve();
  }
  lastMergeStartedAt = Date.now();
  if (!options?.tables?.length) remoteChanged = false;
  mergeInFlight = doMergeBridgeTablesFromPostgres(options?.tables).finally(() => {
    mergeInFlight = null;
    if (lastMergeError) remoteChanged = true;
  });
  return mergeInFlight;
}

function scheduleTrailingMerge(options?: { force?: boolean; tables?: MergeTable[] }) {
  if (trailingMergeTimer) return;
  const delay = options?.force ? 250 : Math.max(250, mergeMinIntervalMs() - (Date.now() - lastMergeStartedAt));
  trailingMergeTimer = setTimeout(() => {
    trailingMergeTimer = null;
    void mergeBridgeTablesFromPostgres({ force: true, tables: options?.tables }).catch((error) =>
      console.error("Bridge trailing merge failed:", error instanceof Error ? error.message : String(error)),
    );
  }, delay);
  trailingMergeTimer.unref?.();
}

/** True when a merged table must be pulled in full after a restart: it is
 *  empty locally (boot restore of it failed). user_settings is always
 *  pulled (a few rows, once per boot): a request arriving before the
 *  restore finishes creates a blank row that only looks like data. */
function missingLocalRows(table: string): boolean {
  if (!(table in MERGE_TABLE_STAMPS)) return false;
  if (table === "user_settings") return true;
  return !db.prepare(`SELECT 1 FROM ${table} LIMIT 1`).get();
}

const SCENES_REPAIR_KEY = "__scenes_repair_20261221__";

async function doMergeBridgeTablesFromPostgres(onlyTables?: MergeTable[]): Promise<void> {
  const pool = pgPool;
  if (!pool) return;
  neonWorkAt = Date.now();
  lastMergeAt = new Date().toISOString();
  // devices: machine registry metadata. device_tokens merge so the
  // one fixed token per machine survives redeploys and revoke deletes
  // propagate. notifications + chat read
  // markers: read state follows the account. tiktok_connections: OAuth
  // token row merged so every owner machine sees the same state.
  const tables = (onlyTables?.length ? onlyTables : (Object.keys(MERGE_TABLE_STAMPS) as MergeTable[])).filter(
    (t) => t in MERGE_TABLE_STAMPS,
  );
  // First merge after a restart/redeploy: local watermarks may be gone
  // (ephemeral disk) — restore this device's durable watermarks from
  // Neon instead of full-pulling every table. A genuinely new machine
  // has no remote rows and still full-pulls once, then seeds.
  // One-time repair per machine: scenes wrongly deleted by late delete
  // markers, or skipped while a script was still being written (both fixed in
  // replaceProjectScenes), are still on Neon, so pull that table once in full. The marker is set only after a clean merge.
  const repairScenes = tables.includes("scenes") && !getWatermark(SCENES_REPAIR_KEY);
  if (repairScenes) db.prepare("DELETE FROM sync_watermarks WHERE table_name = 'scenes'").run();
  if (tables.some((t) => !getWatermark(t))) {
    try {
      const { deviceId } = syncDeviceIdentity();
      const res = await pool.query("SELECT table_name, watermark FROM sync_watermarks_remote WHERE device_id = $1", [deviceId]);
      for (const r of res.rows as Array<{ table_name: string; watermark: string }>) {
        if (repairScenes && r.table_name === "scenes") continue;
        // The bookmark only holds if the rows it covers are here. An empty
        // table (boot restore of it failed) must be pulled again.
        if (!getWatermark(r.table_name) && !missingLocalRows(r.table_name)) setWatermark(r.table_name, r.watermark);
      }
    } catch (e) { console.warn("remote watermark restore failed:", e instanceof Error ? e.message : String(e)); }
  }
  const fetched: Array<{ table: string; rows: DbRow[]; maxStamp: string }> = [];
  // Layer 3: one combined freshness query instead of ~20 per-table
  // queries when nothing changed. Tables whose newest stamp is not
  // past our watermark are skipped without a fetch query. Not while the
  // watermark is still inside the overlap window: rows with the same or an
  // older stamp may have landed after the last pull.
  const freshTables = new Set<string>(tables);
  try {
    const parts = tables.map((t) => {
      const stamp = MERGE_TABLE_STAMPS[t];
      const expr = t === "assets" || t === "sessions" || t === "login_email_codes" || t === "device_tokens" ? "COALESCE(updated_at, created_at)" : `"${stamp}"`;
      return `SELECT '${t}' AS t, MAX(${expr}) AS m FROM ${t}`;
    });
    const res = await pool.query(parts.join(" UNION ALL "));
    for (const r of res.rows as Array<{ t: string; m: string | null }>) {
      const wm = getWatermark(r.t);
      const settled = !wm || !OVERLAP_TABLES.has(r.t) || Date.now() - Date.parse(wm) > MERGE_OVERLAP_MS;
      if (wm && r.m && settled && normalizeStamp(r.m) <= wm) freshTables.delete(r.t);
    }
  } catch (e) { console.warn("merge freshness pre-check failed, fetching all:", e instanceof Error ? e.message : String(e)); }
  const fetchFailures: string[] = [];
  const guardWarnings: string[] = [];
  for (const table of tables) {
    if (!freshTables.has(table)) { fetched.push({ table, rows: [], maxStamp: getWatermark(table) ?? "" }); continue; }
    if (repeatGuardBackedOff(table)) continue; // anti-repeat backoff; watermark untouched, next pull catches up
    const stamp = MERGE_TABLE_STAMPS[table];
    const watermark = getWatermark(table);
    try {
      // Incremental pull: only rows changed since the watermark (minus
      // overlap). No watermark yet (first merge after upgrade) = one
      // full pull, then the watermark is seeded. Legacy assets rows may
      // have NULL updated_at — COALESCE to created_at so they are not
      // invisible forever.
      const stampExpr = table === "assets" || table === "sessions" || table === "login_email_codes" || table === "device_tokens" ? `COALESCE(updated_at, created_at)` : `"${stamp}"`;
      const heartbeatTable = table === "devices" || table === "sessions" || table === "user_settings";
      const where = watermark ? (heartbeatTable ? { sql: `${stampExpr} > $1`, param: watermark } : watermarkWhere(stampExpr, watermark)) : null;
      const rows = where
        ? ((await pool.query(`SELECT * FROM ${table} WHERE ${where.sql}`, [where.param])).rows as DbRow[])
        : ((await pool.query(`SELECT * FROM ${table}`)).rows as DbRow[]);
      let maxStamp = watermark ?? "";
      for (const row of rows) {
        const v = normalizeStamp(row[stamp] ?? row.created_at);
        if (v > maxStamp) maxStamp = v;
      }
      fetched.push({ table, rows, maxStamp });
      const guardWarning = repeatGuardCheck(table, rows.length, maxStamp);
      if (guardWarning) { guardWarnings.push(guardWarning); console.warn(guardWarning); }
    } catch (error) {
      fetchFailures.push(table);
      console.warn(
        `Bridge merge: Postgres table "${table}" unavailable — keeping local rows. ` +
          `Cause: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  // Deletion tombstones since their own watermark.
  let tombstones: Array<{ table_name: string; key_json: string; deleted_at: string }> = [];
  let tombstoneMax = getWatermark("__tombstones__") ?? "";
  try {
    const wm = getWatermark("__tombstones__");
    const tombWhere = wm ? watermarkWhere("deleted_at", wm) : null;
    tombstones = tombWhere
      ? ((await pool.query(`SELECT table_name, key_json, deleted_at FROM sync_tombstones WHERE ${tombWhere.sql} ORDER BY deleted_at ASC`, [tombWhere.param])).rows as typeof tombstones)
      : ((await pool.query(`SELECT table_name, key_json, deleted_at FROM sync_tombstones ORDER BY deleted_at ASC`)).rows as typeof tombstones);
    for (const t of tombstones) { const v = normalizeStamp(t.deleted_at); if (v > tombstoneMax) tombstoneMax = v; }
  } catch (error) {
    // Table may not exist yet on an old Neon schema before init ran —
    // loud, but never block the row merge.
    console.warn(`Bridge merge: tombstones unavailable — deletes may lag. Cause: ${error instanceof Error ? error.message : String(error)}`);
  }
  // ALL writes in ONE transaction. The SQLite driver is synchronous, so
  // the previous row-by-row writes outside a transaction froze the event
  // loop for 10–20 seconds per merge on the desktop (thousands of
  // individually-synced disk writes): the whole local server stopped
  // answering — chat status, history, settings all hung and it looked
  // exactly like a lost Supabase connection. One transaction = one disk
  // sync at commit; the merge drops to tens of milliseconds.
  const mergeFailures: string[] = [];
  db.exec("BEGIN");
  try {
    for (const { table, rows } of fetched) {
      if (!rows.length) continue;
      // Per-table SAVEPOINT: one table's failure must never roll back the
      // others. Root cause of the 2026-12-07 outage: channel_snapshots has
      // no updated_at column, so preparing the timestamp check below threw,
      // the single transaction rolled back ALL five tables, and exe-filed
      // claude_requests sitting in Postgres never reached the web backend —
      // silently, because call sites swallow merge errors.
      db.exec(`SAVEPOINT merge_${table}`);
      try {
      const tableInfo = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string; pk: number }>;
      const localCols = new Set(tableInfo.map((c) => c.name));
      // Merge key = the table's real primary key (id for most tables,
      // email for user_settings), never an assumed column name.
      const pkCols = tableInfo.filter((c) => c.pk > 0).sort((a, b) => a.pk - b.pk).map((c) => c.name);
      const keyCols = pkCols.length ? pkCols : localCols.has("id") ? ["id"] : [];
      if (!keyCols.length) throw new Error(`no primary key found for local table "${table}"`);
      // Filter Postgres columns to the local schema: a legacy/extra PG
      // column must not make every merge of this table throw forever.
      const cols = Object.keys(rows[0]).filter((col) => localCols.has(col));
      if (!keyCols.every((col) => cols.includes(col))) {
        throw new Error(`Postgres rows for "${table}" are missing primary-key column(s): ${keyCols.join(", ")}`);
      }
      const hasUpdatedAt = localCols.has("updated_at") && cols.includes("updated_at");
      const selectLocal = hasUpdatedAt
        ? db.prepare(`SELECT updated_at FROM ${table} WHERE ${keyCols.map((c) => `${c} = ?`).join(" AND ")}`)
        : null;
      const upsert = db.prepare(
        `INSERT OR REPLACE INTO ${table} (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`,
      );
      for (const row of rows) {
        if (keyCols.some((col) => row[col] === undefined || row[col] === null)) continue;
        if (table === "user_settings") {
          // Per-field merge (2026-12-09): fixed schedule config
          // (channel_auto_*) only changes when edited directly. Each
          // field follows its own stamp in field_stamps_json; a whole-row
          // overwrite from a machine that saved unrelated settings must
          // never wipe fields it did not touch.
          const localRow = db.prepare("SELECT * FROM user_settings WHERE email = ?").get(row.email) as Record<string, unknown> | undefined;
          if (!localRow) {
            const rc = Object.keys(row).filter((c) => localCols.has(c));
            db.prepare(`INSERT OR REPLACE INTO user_settings (${rc.join(", ")}) VALUES (${rc.map(() => "?").join(", ")})`).run(...rc.map((c) => row[c]));
            continue;
          }
          const merged = mergeUserSettingsFields(localRow, row);
          const mc = Object.keys(merged).filter((c) => localCols.has(c));
          db.prepare(`INSERT OR REPLACE INTO user_settings (${mc.join(", ")}) VALUES (${mc.map(() => "?").join(", ")})`).run(...mc.map((c) => merged[c]));
          continue;
        }
        const local = selectLocal
          ? (selectLocal.get(...keyCols.map((col) => row[col])) as { updated_at?: unknown } | undefined)
          : undefined;
        if (local && row.updated_at != null && local.updated_at != null && normalizeStamp(local.updated_at) > normalizeStamp(row.updated_at)) continue;
        const rowCols = Object.keys(row).filter((col) => localCols.has(col));
        if (rowCols.length === cols.length && rowCols.every((col, i) => col === cols[i])) {
          upsert.run(...cols.map((col) => row[col]));
        } else {
          db.prepare(
            `INSERT OR REPLACE INTO ${table} (${rowCols.join(", ")}) VALUES (${rowCols.map(() => "?").join(", ")})`,
          ).run(...rowCols.map((col) => row[col]));
        }
      }
      db.exec(`RELEASE merge_${table}`);
      } catch (error) {
        try {
          db.exec(`ROLLBACK TO merge_${table}`);
          db.exec(`RELEASE merge_${table}`);
        } catch {
          // Savepoint already gone — the loud log below is what matters.
        }
        mergeFailures.push(table);
        console.error(
          `Bridge merge: table "${table}" FAILED and was rolled back (other tables still merged). ` +
            `Cause: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    db.exec("COMMIT");
  } catch (error) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // Nothing to roll back (e.g. BEGIN itself failed) — surface the
      // original error either way.
    }
    lastMergeError = error instanceof Error ? error.message : String(error);
    lastMergeErrorAt = new Date().toISOString();
    throw error;
  }
  // Apply tombstones AFTER row upserts, and only to rows not recreated
  // after the delete stamp. A real delete removes the Neon row before
  // leaving its marker, so Neon is asked which doomed rows still exist
  // there and those are kept: a marker stamped slightly late used to wipe
  // freshly written scenes on every machine (2026-12-10). Neon is queried
  // only when a marker would actually delete something.
  let tombstonesApplied = true;
  if (tombstones.length) {
    try {
      for (const t of tombstones) {
        if (!(t.table_name in MERGE_TABLE_STAMPS)) continue;
        let key: Record<string, unknown>;
        try { key = JSON.parse(t.key_json) as Record<string, unknown>; } catch { continue; }
        const cols = Object.keys(key).filter((c) => /^[a-z_]+$/.test(c));
        if (!cols.length) continue;
        const localCols = new Set((db.prepare(`PRAGMA table_info(${t.table_name})`).all() as Array<{ name: string }>).map((c) => c.name));
        if (!cols.every((c) => localCols.has(c))) continue;
        const stampCol = MERGE_TABLE_STAMPS[t.table_name];
        const guard = localCols.has(stampCol)
          ? localCols.has("created_at")
            ? ` AND COALESCE(${stampCol}, created_at, '') <= ?`
            : ` AND COALESCE(${stampCol}, '') <= ?`
          : "";
        const where = `${cols.map((c) => `${c} = ?`).join(" AND ")}${guard}`;
        const params = [...cols.map((c) => key[c]), ...(guard ? [String(t.deleted_at)] : [])] as DbRow[string][];
        if (!localCols.has("id")) {
          db.prepare(`DELETE FROM ${t.table_name} WHERE ${where}`).run(...params);
          continue;
        }
        const doomed = db.prepare(`SELECT id FROM ${t.table_name} WHERE ${where}`).all(...params) as Array<{ id: string }>;
        if (!doomed.length) continue;
        const res = await pool.query(
          `SELECT id FROM ${t.table_name} WHERE ${cols.map((c, i) => `"${c}" = $${i + 1}`).join(" AND ")}`,
          cols.map((c) => key[c]),
        );
        const alive = new Set((res.rows as Array<{ id: string }>).map((r) => r.id));
        // Same condition again: a row edited while Neon answered must stay.
        const del = db.prepare(`DELETE FROM ${t.table_name} WHERE id = ? AND ${where}`);
        db.exec("BEGIN");
        try {
          for (const row of doomed) if (!alive.has(row.id)) del.run(row.id, ...params);
          db.exec("COMMIT");
        } catch (error) {
          try { db.exec("ROLLBACK"); } catch { /* nothing to roll back */ }
          throw error;
        }
      }
    } catch (error) {
      tombstonesApplied = false; // watermark stays put, next merge retries
      console.error(`Bridge merge: tombstone apply FAILED. Cause: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  const failed = [...fetchFailures, ...mergeFailures];
  inOneWrite(() => {
    // Prune expired sessions locally so merged-in dead rows do not pile up.
    try { db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(new Date().toISOString()); } catch { /* table shape guard */ }
    // Advance watermarks only for tables that fetched AND merged cleanly.
    for (const { table, maxStamp } of fetched) {
      if (maxStamp && !mergeFailures.includes(table)) setWatermark(table, maxStamp);
    }
    if (tombstoneMax && tombstonesApplied) setWatermark("__tombstones__", tombstoneMax);
    setWatermark("__last_sync__", new Date().toISOString());
    if (repairScenes && !failed.includes("scenes")) setWatermark(SCENES_REPAIR_KEY, new Date().toISOString());
    emptyMergeStreak = fetched.some((f) => f.rows.length > 0) || tombstones.length ? 0 : emptyMergeStreak + 1;
    recordSyncTransfer(fetched, tombstones.length, failed.length === 0, guardWarnings.length ? guardWarnings.join(" ") : null);
  });
  if (failed.length) {
    lastMergeError = `tables failed to merge: ${failed.join(", ")}`;
    lastMergeErrorAt = new Date().toISOString();
  } else {
    lastMergeOkAt = new Date().toISOString();
    lastMergeError = null;
    lastMergeErrorAt = null;
  }
}

// Neon/Render free-tier databases can "cold start" — the very first connection
// attempt right after a period of inactivity can fail even though the DB is
// fine a moment later. Confirmed live on this exact deployment: Render's own
// free-tier instance ALSO spins down after inactivity and takes up to ~50s
// to wake, so a boot that follows a real idle period can face both delays
// stacked — the previous ~9s total retry budget gave up long before either
// side was actually ready, which silently fell back to an empty local
// mirror and made the public storefront show zero products despite the real
// data being untouched in Postgres the whole time. Runs in the background
// (not awaited at module scope) specifically so this generous retry budget
// never delays the HTTP server's own startup/health-check.
const PG_BOOT_RETRIES = 10;
async function connectPostgresWithRetry() {
  for (let attempt = 1; attempt <= PG_BOOT_RETRIES; attempt++) {
    try {
      await loadPostgresIntoSqlite();
      return;
    } catch (error) {
      const cause = error instanceof Error ? error.message : String(error);
      if (attempt < PG_BOOT_RETRIES) {
        const delayMs = Math.min(attempt * 3000, 15000);
        console.warn(`Postgres mirror load failed (attempt ${attempt}/${PG_BOOT_RETRIES}), retrying in ${delayMs}ms. Cause: ${cause}`);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      } else {
        // Do NOT null the pool here: that silently disabled ALL mirroring
        // (every pgExec became a no-op) until process restart, with the
        // app looking healthy. Keep the pool — mirror writes and bridge
        // merges keep trying, their failures are counted/logged/surfaced
        // via /health — and schedule one more restore attempt later, by
        // which time a cold Neon/Render stack has usually woken up.
        console.error(
          "Postgres mirror failed to initialize after retries — continuing on local SQLite, " +
            "mirror writes/merges will keep retrying and another restore is scheduled in 5 minutes. " +
            `Cause: ${cause}`,
        );
        const timer = setTimeout(() => void connectPostgresWithRetry(), 5 * 60 * 1000);
        timer.unref?.();
      }
    }
  }
}
void connectPostgresWithRetry();

function nowIso() {
  return new Date().toISOString();
}

function id(prefix: string) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function createProject(data: {
  ownerEmail: string;
  topic: string;
  voiceId: string;
  voiceName: string;
  voiceSpeed: number;
  voicePitch?: number;
  voiceVolume?: number;
  voice2Id?: string | null;
  voice2Name?: string | null;
  aspectRatio?: string;
  targetDurationSec?: number;
  durationMode?: "fixed" | "auto";
  productId?: string | null;
  contentQueueRow?: number | null;
  mode?: "affiliate" | "content";
  platform?: "tiktok_shop" | "shopee_aff" | "generic";
  imageStyle?: string | null;
  /** Story: "acting" = the exe makes the pictures act, no MP4 clips from the agent. */
  motionMode?: string | null;
}): ProjectRecord {
  const created = nowIso();
  const newMode = data.mode ?? (data.productId ? "affiliate" : "content");
  const project: ProjectRecord = {
    id: id("proj"),
    owner_email: data.ownerEmail,
    title: "Untitled video",
    topic: data.topic,
    status: "draft",
    voice_id: data.voiceId,
    voice_name: data.voiceName,
    voice_speed: data.voiceSpeed,
    voice_pitch: data.voicePitch ?? 0,
    voice_volume: data.voiceVolume ?? 100,
    voice_2_id: data.voice2Id ?? null,
    voice_2_name: data.voice2Name ?? null,
    aspect_ratio: data.aspectRatio && ["16:9", "9:16", "1:1"].includes(data.aspectRatio) ? data.aspectRatio : "9:16",
    target_duration_sec: data.targetDurationSec && data.targetDurationSec > 0 ? Math.round(data.targetDurationSec) : 120,
    duration_mode: data.durationMode === "auto" ? "auto" : "fixed",
    output_path: null,
    error_message: null,
    thumbnail_path: null,
    product_id: data.productId ?? null,
    content_queue_row: data.contentQueueRow ?? null,
    // Explicit mode wins; otherwise infer from whether a product was attached
    // (kept for backward compatibility with projects created before "mode" existed).
    mode: data.mode ?? (data.productId ? "affiliate" : "content"),
    platform: data.platform ?? "generic",
    review_status: "pending",
    // Dự án mới: video sản phẩm "Tự phối", Story "Mờ dần" (chủ không muốn hình trượt).
    parts_json: JSON.stringify({ sceneTransition: newMode === "affiliate" ? "mix" : "fade", ...(newMode === "content" && data.imageStyle ? { imageStyle: data.imageStyle } : {}), ...(newMode === "content" && data.motionMode === "acting" ? { motionMode: "acting" } : {}) }),
    created_at: created,
    updated_at: created,
  };
  db.prepare(`
    INSERT INTO projects
    (id, owner_email, title, topic, status, voice_id, voice_name, voice_speed, voice_pitch, voice_volume, voice_2_id, voice_2_name, aspect_ratio, target_duration_sec, duration_mode, output_path, error_message, product_id, content_queue_row, mode, platform, review_status, parts_json, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    project.id,
    project.owner_email,
    project.title,
    project.topic,
    project.status,
    project.voice_id,
    project.voice_name,
    project.voice_speed,
    project.voice_pitch,
    project.voice_volume,
    project.voice_2_id,
    project.voice_2_name,
    project.aspect_ratio,
    project.target_duration_sec,
    project.duration_mode,
    project.output_path,
    project.error_message,
    project.product_id,
    project.content_queue_row,
    project.mode,
    project.platform,
    project.review_status,
    project.parts_json,
    project.created_at,
    project.updated_at,
  );
  mirrorUpsert("projects", project as unknown as DbRow, "id");
  return project;
}

/** Review Center gate (plan A10) — orthogonal to updateProject's render-
 *  pipeline fields on purpose, see the field's doc comment on ProjectRecord. */
export function setProjectReviewStatus(projectId: string, reviewStatus: "pending" | "approved" | "needs_fix"): ProjectRecord | undefined {
  const current = getProject(projectId);
  if (!current) return undefined;
  db.prepare("UPDATE projects SET review_status = ?, updated_at = ? WHERE id = ?").run(reviewStatus, nowIso(), projectId);
  const updated = getProject(projectId);
  if (updated) mirrorUpsert("projects", updated as unknown as DbRow, "id");
  return updated;
}

export function listProducts(ownerEmail: string): ProductRecord[] {
  return db.prepare("SELECT * FROM products WHERE owner_email = ? ORDER BY created_at DESC").all(ownerEmail) as ProductRecord[];
}

export function getProduct(ownerEmail: string, id: string): ProductRecord | undefined {
  return db.prepare("SELECT * FROM products WHERE owner_email = ? AND id = ?").get(ownerEmail, id) as ProductRecord | undefined;
}

/** Lookup by the marketplace item_id instead of the app id — the bridge
 *  patch endpoint only knows the item_id Muse originally found the
 *  product under. Newest row wins if duplicates ever slipped in. */
export function getProductByItemId(itemId: string): ProductRecord | undefined {
  return db.prepare("SELECT * FROM products WHERE item_id = ? ORDER BY created_at DESC LIMIT 1").get(itemId) as ProductRecord | undefined;
}

export function listPublicProducts(): ProductRecord[] {
  // Single-tenant landing page — no auth, so no owner filter. Only products
  // with a real affiliate link are worth showing (no dead "Xem trên Shopee" buttons).
  return db.prepare("SELECT * FROM products WHERE affiliate_url IS NOT NULL AND affiliate_url != '' AND approval_state = 'main' ORDER BY pinned DESC, pinned_at DESC, created_at DESC").all() as ProductRecord[];
}

/** Same query as listPublicProducts(), but straight against Postgres instead
 *  of this process's local SQLite mirror. The desktop app and the deployed
 *  web server are separate processes that each only pull Postgres -> local
 *  SQLite once at boot, so a product added on one side wouldn't show up on
 *  the other's public landing page until it restarts. The public shop page
 *  is what real customers hit, so it prefers this live read; returns null
 *  (caller falls back to the local mirror) if Postgres isn't configured or
 *  the query fails. */
export async function listPublicProductsLive(): Promise<ProductRecord[] | null> {
  const pool = pgPool;
  if (!pool) return null;
  try {
    const result = await pool.query(
      "SELECT * FROM products WHERE affiliate_url IS NOT NULL AND affiliate_url != '' AND approval_state = 'main' ORDER BY pinned DESC, pinned_at DESC, created_at DESC",
    );
    return result.rows as ProductRecord[];
  } catch (error) {
    console.warn("Live Postgres product read failed, falling back to local mirror:", error instanceof Error ? error.message : String(error));
    return null;
  }
}

export function incrementProductClicks(id: string): void {
  db.prepare("UPDATE products SET landing_clicks = landing_clicks + 1, updated_at = ? WHERE id = ?").run(nowIso(), id);
  const row = db.prepare("SELECT landing_clicks, updated_at FROM products WHERE id = ?").get(id) as { landing_clicks: number; updated_at: string } | undefined;
  if (row) void pgExec("UPDATE products SET landing_clicks = $1, updated_at = $2 WHERE id = $3", [row.landing_clicks, row.updated_at, id]);
}

/** Logs one page visit (called from the public shop page on load — see
 *  handlePublicPageView in api.ts). One row per visit rather than a single
 *  running counter so the count can later be broken down by date/path
 *  without a schema change. */
export function logPageView(path: string): void {
  const viewId = id("view");
  const visitedAt = nowIso();
  db.prepare("INSERT INTO page_views (id, path, visited_at) VALUES (?, ?, ?)").run(viewId, path, visitedAt);
  void pgExec("INSERT INTO page_views (id, path, visited_at) VALUES ($1, $2, $3)", [viewId, path, visitedAt]);
}

/** Total page-view count. Prefers a live Postgres read (same reasoning as
 *  listPublicProductsLive above: the process answering this request may not
 *  be the same one that logged every visit, so its local mirror can lag) —
 *  falls back to the local count if Postgres isn't configured or the query
 *  fails. */
export async function getPageViewCount(): Promise<number> {
  const pool = pgPool;
  if (pool) {
    try {
      const result = await pool.query("SELECT COUNT(*)::int AS count FROM page_views");
      return result.rows[0]?.count ?? 0;
    } catch (error) {
      console.warn("Live Postgres page-view count failed, falling back to local mirror:", error instanceof Error ? error.message : String(error));
    }
  }
  const row = db.prepare("SELECT COUNT(*) AS count FROM page_views").get() as { count: number };
  return row.count;
}

/** Global (not per-user) settings for the public storefront, e.g. which
 *  layout hukiai258.com shows ("catalog" vs the link-in-bio "bio" view).
 *  Same live-Postgres-first read as listPublicProductsLive: the process that
 *  answers the public request may not be the one the owner toggled it on. */
export async function getSiteSetting(key: string): Promise<string | null> {
  const pool = pgPool;
  if (pool) {
    try {
      const result = await pool.query("SELECT value FROM site_settings WHERE key = $1", [key]);
      if (result.rows[0]) return String(result.rows[0].value);
    } catch (error) {
      console.warn("Live Postgres site-setting read failed, falling back to local mirror:", error instanceof Error ? error.message : String(error));
    }
  }
  const row = db.prepare("SELECT value FROM site_settings WHERE key = ?").get(key) as { value: string } | undefined;
  return row?.value ?? null;
}

/** Mọi mục có tên bắt đầu bằng prefix; hỏi máy chủ dữ liệu trước, mất mạng thì đọc bản trên máy. */
export async function listSiteSettings(prefix: string): Promise<Array<{ key: string; value: string }>> {
  const own = (rows: Array<{ key: string; value: string }>) => rows.filter((r) => r.key.startsWith(prefix));
  if (pgPool) {
    try { return own((await pgPool.query("SELECT key, value FROM site_settings WHERE key LIKE $1", [`${prefix}%`])).rows as Array<{ key: string; value: string }>); }
    catch (error) { console.warn("Live Postgres settings list failed, using the local copy:", error instanceof Error ? error.message : String(error)); }
  }
  return own(db.prepare("SELECT key, value FROM site_settings WHERE key LIKE ?").all(`${prefix}%`) as Array<{ key: string; value: string }>);
}

export async function setSiteSetting(key: string, value: string): Promise<boolean> {
  const updatedAt = nowIso();
  db.prepare(
    "INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
  ).run(key, value, updatedAt);
  // Awaited (unlike most mirror writes) so the static-site rebuild that the
  // caller triggers right after reads the new value, not the old one.
  return pgExec(
    "INSERT INTO site_settings (key, value, updated_at) VALUES ($1, $2, $3) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at",
    [key, value, updatedAt],
  );
}

export function createProduct(data: {
  ownerEmail: string;
  itemId: string;
  productName: string;
  shopName?: string | null;
  originalUrl?: string | null;
  affiliateUrl?: string | null;
  variation?: string | null;
  priceReference?: string | null;
  commissionType?: string | null;
  keyPoints?: string | null;
  soldCount?: string | null;
  soldSource?: string | null;
  creatorCount?: number | null;
  evidenceLabel?: string | null;
  imageUrl?: string | null;
  category?: string | null;
  niche?: string | null;
  mediaUrls?: string | null;
  tiktokProductId?: string | null;
  approvalState?: "main" | "pending";
}): ProductRecord {
  const created = nowIso();
  const product: ProductRecord = {
    id: id("prod"),
    owner_email: data.ownerEmail,
    item_id: data.itemId,
    product_name: data.productName,
    shop_name: data.shopName ?? null,
    original_url: data.originalUrl ?? null,
    affiliate_url: data.affiliateUrl ?? null,
    variation: data.variation ?? null,
    price_reference: data.priceReference ?? null,
    commission_type: data.commissionType ?? null,
    key_points: data.keyPoints ?? null,
    sold_count: data.soldCount ?? null,
    sold_source: data.soldSource ?? null,
    creator_count: data.creatorCount ?? null,
    evidence_label: data.evidenceLabel ?? null,
    image_url: data.imageUrl ?? null,
    category: data.category ?? null,
    niche: data.niche ?? null,
    status: "Chưa tạo",
    video_file: null,
    tiktok_post_url: null,
    tiktok_product_id: data.tiktokProductId ?? null,
    views_clicks_orders: null,
    commission: null,
    landing_clicks: 0,
    media_urls: data.mediaUrls ?? null,
    fact_sheet_json: null,
    fact_sheet_approved: 0,
    pinned: 0,
    pinned_at: null,
    approval_state: data.approvalState ?? "main",
    created_at: created,
    updated_at: created,
  };
  db.prepare(`
    INSERT INTO products
    (id, owner_email, item_id, product_name, shop_name, original_url, affiliate_url, variation, price_reference, commission_type, key_points, sold_count, sold_source, creator_count, evidence_label, image_url, category, niche, status, video_file, tiktok_post_url, tiktok_product_id, views_clicks_orders, commission, landing_clicks, media_urls, fact_sheet_json, fact_sheet_approved, pinned, pinned_at, approval_state, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    product.id, product.owner_email, product.item_id, product.product_name, product.shop_name,
    product.original_url, product.affiliate_url, product.variation, product.price_reference,
    product.commission_type, product.key_points, product.sold_count, product.sold_source, product.creator_count, product.evidence_label, product.image_url, product.category, product.niche,
    product.status, product.video_file,
    product.tiktok_post_url, product.tiktok_product_id, product.views_clicks_orders, product.commission, product.landing_clicks,
    product.media_urls, product.fact_sheet_json, product.fact_sheet_approved, product.pinned, product.pinned_at, product.approval_state,
    product.created_at, product.updated_at,
  );
  mirrorUpsert("products", product as unknown as DbRow, "id");
  return product;
}

export function updateProduct(id: string, updates: Partial<Omit<ProductRecord, "id" | "owner_email" | "created_at">>): ProductRecord | undefined {
  const existing = db.prepare("SELECT * FROM products WHERE id = ?").get(id) as ProductRecord | undefined;
  if (!existing) return undefined;
  const merged: ProductRecord = { ...existing, ...updates, updated_at: nowIso() };
  db.prepare(`
    UPDATE products SET product_name=?, shop_name=?, original_url=?, affiliate_url=?, variation=?, price_reference=?,
    commission_type=?, key_points=?, sold_count=?, sold_source=?, creator_count=?, evidence_label=?, image_url=?, category=?, niche=?, status=?, video_file=?, tiktok_post_url=?, tiktok_product_id=?, views_clicks_orders=?, commission=?,
    media_urls=?, fact_sheet_json=?, fact_sheet_approved=?, pinned=?, pinned_at=?, approval_state=?, updated_at=?
    WHERE id=?
  `).run(
    merged.product_name, merged.shop_name, merged.original_url, merged.affiliate_url, merged.variation,
    merged.price_reference, merged.commission_type, merged.key_points, merged.sold_count, merged.sold_source, merged.creator_count, merged.evidence_label, merged.image_url, merged.category, merged.niche,
    merged.status, merged.video_file,
    merged.tiktok_post_url, merged.tiktok_product_id, merged.views_clicks_orders, merged.commission,
    merged.media_urls, merged.fact_sheet_json, merged.fact_sheet_approved, merged.pinned, merged.pinned_at, merged.approval_state, merged.updated_at, id,
  );
  mirrorUpsert("products", merged as unknown as DbRow, "id");
  return merged;
}

export function deleteProduct(ownerEmail: string, id: string): boolean {
  const result = db.prepare("DELETE FROM products WHERE id = ? AND owner_email = ?").run(id, ownerEmail);
  if ((result.changes ?? 0) > 0) mirrorDelete("products", { id });
  return (result.changes ?? 0) > 0;
}

/** Copies the app-owned progress fields (render status, video file, TikTok
 *  post/catalog links, view/commission stats, click count, fact sheet) from
 *  one product record onto another, but only into fields the target record
 *  hasn't already set — used right before deleting a stale duplicate (e.g.
 *  an old "Sp1"-style placeholder-id record whose real product now also
 *  exists under a proper Shopee item_id in a different local row) so a
 *  product that was already rendered/posted doesn't silently revert to
 *  "Chưa tạo" with its video and click history gone the moment the old row
 *  is pruned. */
export function transferProductProgress(ownerEmail: string, fromId: string, toId: string): void {
  const from = db.prepare("SELECT * FROM products WHERE id = ? AND owner_email = ?").get(fromId, ownerEmail) as ProductRecord | undefined;
  const to = db.prepare("SELECT * FROM products WHERE id = ? AND owner_email = ?").get(toId, ownerEmail) as ProductRecord | undefined;
  if (!from || !to) return;
  const merged: ProductRecord = {
    ...to,
    status: to.status === "Chưa tạo" ? from.status : to.status,
    video_file: to.video_file ?? from.video_file,
    tiktok_post_url: to.tiktok_post_url ?? from.tiktok_post_url,
    tiktok_product_id: to.tiktok_product_id ?? from.tiktok_product_id,
    views_clicks_orders: to.views_clicks_orders ?? from.views_clicks_orders,
    commission: to.commission ?? from.commission,
    landing_clicks: to.landing_clicks || from.landing_clicks,
    media_urls: to.media_urls ?? from.media_urls,
    fact_sheet_json: to.fact_sheet_json ?? from.fact_sheet_json,
    fact_sheet_approved: to.fact_sheet_approved || from.fact_sheet_approved,
    updated_at: nowIso(),
  };
  db.prepare(`
    UPDATE products SET status=?, video_file=?, tiktok_post_url=?, tiktok_product_id=?, views_clicks_orders=?,
    commission=?, landing_clicks=?, media_urls=?, fact_sheet_json=?, fact_sheet_approved=?, updated_at=?
    WHERE id=?
  `).run(
    merged.status, merged.video_file, merged.tiktok_post_url, merged.tiktok_product_id, merged.views_clicks_orders,
    merged.commission, merged.landing_clicks, merged.media_urls, merged.fact_sheet_json, merged.fact_sheet_approved,
    merged.updated_at, toId,
  );
  mirrorUpsert("products", merged as unknown as DbRow, "id");
  // Dự án của bản cũ theo sang bản mới, nếu không video đã làm xong sẽ
  // trỏ vào một sản phẩm không còn tồn tại.
  for (const row of db.prepare("SELECT id FROM projects WHERE owner_email = ? AND product_id = ?").all(ownerEmail, fromId) as Array<{ id: string }>) {
    linkProjectToProduct(row.id, toId);
  }
}

/** Gắn dự án vào một sản phẩm khác trong kho. */
export function linkProjectToProduct(projectId: string, productId: string): ProjectRecord | undefined {
  db.prepare("UPDATE projects SET product_id = ?, updated_at = ? WHERE id = ?").run(productId, nowIso(), projectId);
  const updated = getProject(projectId);
  if (updated) mirrorUpsert("projects", updated as unknown as DbRow, "id");
  return updated;
}

/** Bulk local-only delete by id — caller is responsible for the Postgres
 *  mirror cleanup (via the awaited deletePostgresProductsById) since the
 *  normal per-row deleteProduct's fire-and-forget mirror delete is exactly
 *  what produced the 32 "ghost" Postgres rows earlier. */
export function deleteProductsByIds(ownerEmail: string, ids: string[]): number {
  if (!ids.length) return 0;
  const placeholders = ids.map(() => "?").join(",");
  const result = db
    .prepare(`DELETE FROM products WHERE owner_email = ? AND id IN (${placeholders})`)
    .run(ownerEmail, ...ids);
  return result.changes ?? 0;
}

/** Upsert products pulled from the Google Sheet sync — only touches the
 *  input fields the Sheet owns (link/name/etc). Never overwrites
 *  status/video_file/tiktok_post_url/commission — those are app-owned and
 *  pushed the other direction, so a sync-in can never clobber render progress.
 *
 *  image_url, price_reference, shop_name, and category get the same
 *  "app-owned" protection for a blank sheet cell specifically (unlike the
 *  other Sheet-owned fields below, which a blank cell legitimately clears):
 *  these can be auto-fetched/auto-classified by the app itself (Shopee
 *  scrape, AI category pick) before the Sheet's own cell has that value
 *  yet. A sync always pulls before it pushes
 *  in the same request (see handleSyncProducts) — with a plain `?? null`
 *  here, that pull would silently wipe a same-request-pending push's data
 *  before it ever reached the Sheet, discovered when a sync right after an
 *  image backfill deleted the images it had just fetched. Falling back to
 *  the existing local value instead of null means a blank cell is read as
 *  "Sheet has nothing new to say about this field" rather than "clear it". */
export function upsertProductFromSheet(ownerEmail: string, sheet: {
  item_id: string;
  product_name?: string;
  shop_name?: string;
  original_url?: string;
  affiliate_url?: string;
  variation?: string;
  price_reference?: string;
  commission_type?: string;
  key_points?: string;
  image_url?: string;
  category?: string;
  niche?: string;
}): ProductRecord {
  const existing = db.prepare("SELECT * FROM products WHERE owner_email = ? AND item_id = ?").get(ownerEmail, sheet.item_id) as ProductRecord | undefined;
  if (existing) {
    const updated = nowIso();
    const merged: ProductRecord = {
      ...existing,
      // Treated the same as shop_name/price_reference/image_url/category
      // below: a blank Sheet cell must NOT blow away a name the app already
      // fetched from Shopee (product_name is fillable/enrichable, same as
      // those — see SheetRowFill's own product_name comment in
      // product-sheet-sync.ts). Confirmed as a real bug via a live test: an
      // auto-fetched name got silently wiped back to "" on the very next
      // sync because this line used to overwrite unconditionally instead of
      // falling back to the existing value like every other field here does.
      product_name: sheet.product_name ?? existing.product_name,
      shop_name: sheet.shop_name ?? existing.shop_name,
      original_url: sheet.original_url ?? null,
      affiliate_url: sheet.affiliate_url ?? null,
      variation: sheet.variation ?? null,
      price_reference: sheet.price_reference ?? existing.price_reference,
      commission_type: sheet.commission_type ?? null,
      key_points: sheet.key_points ?? null,
      image_url: sheet.image_url ?? existing.image_url,
      category: sheet.category ?? existing.category,
      niche: sheet.niche ?? existing.niche,
      updated_at: updated,
    };
    db.prepare(`
      UPDATE products SET product_name=?, shop_name=?, original_url=?, affiliate_url=?, variation=?, price_reference=?, commission_type=?, key_points=?, image_url=?, category=?, niche=?, updated_at=?
      WHERE id=?
    `).run(merged.product_name, merged.shop_name, merged.original_url, merged.affiliate_url, merged.variation, merged.price_reference, merged.commission_type, merged.key_points, merged.image_url, merged.category, merged.niche, merged.updated_at, existing.id);
    mirrorUpsert("products", merged as unknown as DbRow, "id");
    return merged;
  }
  return createProduct({
    ownerEmail,
    itemId: sheet.item_id,
    // No "existing" row to fall back to here — a brand-new row with no
    // name yet on the Sheet just starts blank, same as before.
    productName: sheet.product_name ?? "",
    shopName: sheet.shop_name,
    originalUrl: sheet.original_url,
    affiliateUrl: sheet.affiliate_url,
    variation: sheet.variation,
    priceReference: sheet.price_reference,
    commissionType: sheet.commission_type,
    keyPoints: sheet.key_points,
    imageUrl: sheet.image_url,
    category: sheet.category,
    niche: sheet.niche,
  });
}

export interface ChannelSnapshotRecord {
  id: string;
  owner_email: string;
  platform: string;
  channel_name: string | null;
  followers: number | null;
  video_count: number | null;
  total_likes: number | null;
  total_views: number | null;
  /** Nguồn số liệu: "Chrome" | "API" | "Nhập tay" — never unlabeled. */
  source: string;
  created_at: string;
}

export function createChannelSnapshot(data: {
  ownerEmail: string;
  platform: string;
  channelName?: string | null;
  followers?: number | null;
  videoCount?: number | null;
  totalLikes?: number | null;
  totalViews?: number | null;
  source: string;
}): ChannelSnapshotRecord {
  const snapshot: ChannelSnapshotRecord = {
    id: id("snap"),
    owner_email: data.ownerEmail,
    platform: data.platform,
    channel_name: data.channelName ?? null,
    followers: data.followers ?? null,
    video_count: data.videoCount ?? null,
    total_likes: data.totalLikes ?? null,
    total_views: data.totalViews ?? null,
    source: data.source,
    created_at: nowIso(),
  };
  db.prepare(`
    INSERT INTO channel_snapshots (id, owner_email, platform, channel_name, followers, video_count, total_likes, total_views, source, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(snapshot.id, snapshot.owner_email, snapshot.platform, snapshot.channel_name, snapshot.followers, snapshot.video_count, snapshot.total_likes, snapshot.total_views, snapshot.source, snapshot.created_at);
  mirrorUpsert("channel_snapshots", snapshot as unknown as DbRow, "id");
  return snapshot;
}

export function listChannelSnapshots(ownerEmail: string, platform?: string): ChannelSnapshotRecord[] {
  if (platform) {
    return db.prepare("SELECT * FROM channel_snapshots WHERE owner_email = ? AND platform = ? ORDER BY created_at DESC").all(ownerEmail, platform) as ChannelSnapshotRecord[];
  }
  return db.prepare("SELECT * FROM channel_snapshots WHERE owner_email = ? ORDER BY created_at DESC").all(ownerEmail) as ChannelSnapshotRecord[];
}

// ---- TikTok API connection (OAuth tokens, server-side secrets) ----

export interface TikTokConnectionRecord {
  owner_email: string;
  open_id: string | null;
  display_name: string | null;
  avatar_url: string | null;
  access_token: string;
  refresh_token: string | null;
  scope: string | null;
  access_expires_at: string | null;
  refresh_expires_at: string | null;
  connected_at: string;
  last_sync_at: string | null;
  last_error: string | null;
  updated_at: string;
}

export function getTikTokConnection(ownerEmail: string): TikTokConnectionRecord | undefined {
  return db.prepare("SELECT * FROM tiktok_connections WHERE owner_email = ?").get(ownerEmail) as TikTokConnectionRecord | undefined;
}

/** Kết nối của tag chính (đúng email) và của các tài khoản TikTok gắn thêm ("email#mã-tag"). */
export function listTikTokConnections(ownerEmail: string): TikTokConnectionRecord[] {
  const prefix = `${ownerEmail}#`;
  return db.prepare("SELECT * FROM tiktok_connections WHERE owner_email = ? OR substr(owner_email, 1, ?) = ?").all(ownerEmail, prefix.length, prefix) as TikTokConnectionRecord[];
}

export function upsertTikTokConnection(record: TikTokConnectionRecord): TikTokConnectionRecord {
  const row = { ...record, updated_at: nowIso() };
  db.prepare(`
    INSERT INTO tiktok_connections (owner_email, open_id, display_name, avatar_url, access_token, refresh_token, scope, access_expires_at, refresh_expires_at, connected_at, last_sync_at, last_error, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(owner_email) DO UPDATE SET
      open_id = excluded.open_id,
      display_name = excluded.display_name,
      avatar_url = excluded.avatar_url,
      access_token = excluded.access_token,
      refresh_token = excluded.refresh_token,
      scope = excluded.scope,
      access_expires_at = excluded.access_expires_at,
      refresh_expires_at = excluded.refresh_expires_at,
      connected_at = excluded.connected_at,
      last_sync_at = excluded.last_sync_at,
      last_error = excluded.last_error,
      updated_at = excluded.updated_at
  `).run(row.owner_email, row.open_id, row.display_name, row.avatar_url, row.access_token, row.refresh_token, row.scope, row.access_expires_at, row.refresh_expires_at, row.connected_at, row.last_sync_at, row.last_error, row.updated_at);
  mirrorUpsert("tiktok_connections", row as unknown as DbRow, "owner_email");
  return row;
}

/** Patch sync bookkeeping (last_sync_at / last_error / display name)
 *  without touching tokens. */
export function patchTikTokConnection(ownerEmail: string, patch: Partial<Pick<TikTokConnectionRecord, "display_name" | "avatar_url" | "open_id" | "last_sync_at" | "last_error">>): TikTokConnectionRecord | undefined {
  const current = getTikTokConnection(ownerEmail);
  if (!current) return undefined;
  return upsertTikTokConnection({ ...current, ...patch });
}

export function deleteTikTokConnection(ownerEmail: string): boolean {
  const result = db.prepare("DELETE FROM tiktok_connections WHERE owner_email = ?").run(ownerEmail);
  if (result.changes) {
    mirrorDelete("tiktok_connections", { owner_email: ownerEmail });
  }
  return Boolean(result.changes);
}

/** Same text ignoring case and spacing: how two project names are compared. */
export function sameProjectName(a: string | null | undefined, b: string | null | undefined): boolean {
  const norm = (v: string | null | undefined) => (v ?? "").normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
  return norm(a) !== "" && norm(a) === norm(b);
}

const SHEET_IMPORT_CLAIM_MS = 2 * 60_000;
const sheetImportKey = (ownerEmail: string, row: number) => `sheet-import:${ownerEmail}:${row}`;

/** Asks the shared database before a Sheet row becomes a project. The PC and
 *  the web server can import the same row in the same second, and a server
 *  that just booted does not have the existing projects yet, so the local
 *  list alone cannot answer. Throws when the shared database is unreachable. */
export async function claimSheetImport(ownerEmail: string, row: number, topic: string): Promise<{ status: "ok" | "busy" } | { status: "exists"; projectId: string }> {
  const pool = pgPool;
  if (!pool) return { status: "ok" };
  const now = nowIso();
  const claim = await pool.query(
    "INSERT INTO site_settings (key, value, updated_at) VALUES ($1, $2, $3) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at WHERE site_settings.updated_at < $4 RETURNING key",
    [sheetImportKey(ownerEmail, row), "claimed", now, new Date(Date.now() - SHEET_IMPORT_CLAIM_MS).toISOString()],
  );
  const found = (await pool.query("SELECT id, title, topic, content_queue_row FROM projects WHERE owner_email = $1 AND content_queue_row IS NOT NULL AND COALESCE(parts_json, '') NOT LIKE '%\"trash\":{\"id\"%' ORDER BY created_at", [ownerEmail])).rows as Array<{ id: string; title: string; topic: string; content_queue_row: number }>;
  const match = found.find((p) => Number(p.content_queue_row) === row || sameProjectName(p.topic, topic) || sameProjectName(p.title, topic));
  if (match) return { status: "exists", projectId: match.id };
  return { status: claim.rows.length ? "ok" : "busy" };
}

export async function deleteSiteSetting(key: string): Promise<void> {
  db.prepare("DELETE FROM site_settings WHERE key = ?").run(key);
  await pgExec("DELETE FROM site_settings WHERE key = $1", [key]);
}

export interface DeviceRecord {
  id: string;
  owner_email: string;
  name: string | null;
  platform: string | null;
  display_scale: number;
  local_ip: string | null;
  app_version: string | null;
  last_seen_at: string;
  created_at: string;
  updated_at: string;
  /** Remote logout stamp. The row is MARKED, never deleted: the
   *  bridge merge never deletes, so a deleted row would resurrect
   *  from Postgres; the mark merges to every machine instead and
   *  invalidates sessions bound to this device. A fresh login on
   *  the machine (session created after this stamp) reactivates it. */
  revoked_at: string | null;
}

/**
 * Register/refresh one machine in the device registry. The frontend
 * generates a stable device id per machine/browser (localStorage
 * avs_device_id) and reports its declared display scale on boot and on
 * scale change; the scale still applies locally, this row only makes
 * "which machine, what scale, last seen when" visible everywhere.
 * Owner is part of the row: a device id re-registered under a
 * different account moves to that account (same physical machine,
 * account switch) instead of leaking the previous owner's list.
 */
/** Canonical id of the single web row per account. Web localStorage
 *  is per-origin, so every domain (www / iota / onrender) used to mint
 *  a fresh avs_device_id and spawn another "machine" in the registry
 *  on each login. The registry exists mainly for exe machines; web
 *  collapses to ONE row per account regardless of origin/browser. */
function canonicalWebDeviceId(ownerEmail: string): string {
  return `web-${createHash("sha256").update(`${ownerEmail.toLowerCase()}\nweb`).digest("hex").slice(0, 32)}`;
}

/** Delete device rows locally and mirror the delete to Postgres.
 *  Fire-and-forget like mirrorUpsert; if the mirror delete is lost,
 *  the next register/list cleanup removes the resurrected row again. */
function deleteDeviceRows(ids: string[]): void {
  if (!ids.length) return;
  const placeholders = ids.map(() => "?").join(", ");
  db.prepare(`DELETE FROM devices WHERE id IN (${placeholders})`).run(...ids);
  mirrorDeleteIds("devices", ids);
}

export function upsertDevice(data: {
  deviceId: string;
  ownerEmail: string;
  name?: string | null;
  platform?: string | null;
  displayScale: number;
  localIp?: string | null;
  appVersion?: string | null;
  /** Web only: "Chrome — Windows"-style label used when no custom
   *  name was ever set; never spawns a separate row. */
  browserIdentity?: string | null;
  /** Fresh login on a remotely-logged-out machine: clear the revoke
   *  mark. Only set by the register handler after it verified the
   *  session was created AFTER the revoke stamp. */
  reactivate?: boolean;
}): DeviceRecord {
  const now = nowIso();
  const isWeb = data.platform === "web";
  // Web: ignore the per-origin client id entirely and always write
  // the account's single canonical web row. Exe machines keep their
  // own stable machine id, one row per physical machine.
  const deviceId = isWeb ? canonicalWebDeviceId(data.ownerEmail) : data.deviceId;
  let existing = db.prepare("SELECT * FROM devices WHERE id = ?").get(deviceId) as DeviceRecord | undefined;
  if (isWeb) {
    // Merge/clean legacy duplicate web rows (one per origin from
    // before this fix): keep the earliest created_at for continuity,
    // inherit the newest row's name when this register omits one,
    // delete every other web row of the account.
    const webRows = db.prepare(
      "SELECT * FROM devices WHERE owner_email = ? AND platform = 'web' ORDER BY last_seen_at DESC",
    ).all(data.ownerEmail) as DeviceRecord[];
    if (webRows.length) {
      const newest = webRows[0];
      const earliestCreated = webRows.reduce((min, r) => (r.created_at < min ? r.created_at : min), webRows[0].created_at);
      existing = {
        ...(existing ?? newest),
        name: existing?.name ?? newest.name,
        created_at: earliestCreated,
      };
      deleteDeviceRows(webRows.filter((r) => r.id !== deviceId).map((r) => r.id));
    }
  }
  if (!isWeb && deviceId.startsWith("exe-") && data.name) {
    const dupes = db.prepare("SELECT id FROM devices WHERE owner_email = ? AND platform = 'exe' AND name = ? AND id != ?").all(data.ownerEmail, data.name, deviceId) as Array<{id:string}>;
    deleteDeviceRows(dupes.map((r)=>r.id));
  }
  const record: DeviceRecord = {
    id: deviceId,
    owner_email: data.ownerEmail,
    // Keep a previously declared name when a refresh omits it, so a
    // boot-time register never blanks the label the owner set. Web
    // falls back to the browser identity label, then plain "Web".
    name: data.name ?? existing?.name ?? (isWeb ? data.browserIdentity ?? "Web" : null),
    platform: data.platform ?? existing?.platform ?? null,
    display_scale: data.displayScale,
    // Keep last known LAN IP when a refresh can't determine one
    // (e.g. registered via web) instead of blanking it.
    local_ip: data.localIp ?? existing?.local_ip ?? null,
    app_version: data.appVersion ?? existing?.app_version ?? null,
    last_seen_at: now,
    created_at: existing?.created_at ?? now,
    updated_at: now,
    revoked_at: data.reactivate ? null : existing?.revoked_at ?? null,
  };
  db.prepare(`
    INSERT INTO devices (id, owner_email, name, platform, display_scale, local_ip, app_version, last_seen_at, created_at, updated_at, revoked_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET owner_email=excluded.owner_email, name=excluded.name, platform=excluded.platform,
      display_scale=excluded.display_scale, local_ip=excluded.local_ip, app_version=excluded.app_version, last_seen_at=excluded.last_seen_at,
      updated_at=excluded.updated_at, revoked_at=excluded.revoked_at
  `).run(record.id, record.owner_email, record.name, record.platform, record.display_scale, record.local_ip, record.app_version, record.last_seen_at, record.created_at, record.updated_at, record.revoked_at);
  mirrorUpsert("devices", record as unknown as DbRow, "id");
  return record;
}

export function listDevices(ownerEmail: string): DeviceRecord[] {
  const rows = db.prepare("SELECT * FROM devices WHERE owner_email = ? ORDER BY last_seen_at DESC").all(ownerEmail) as DeviceRecord[];
  // Self-heal legacy duplicate web rows even when the list is viewed
  // from the exe (no web register to trigger the merge): keep the
  // canonical row when present, else the newest web row, delete the
  // rest. Exe rows are never touched.
  const exeByName = new Map<string, DeviceRecord[]>();
  for (const r of rows.filter((x)=>x.platform==="exe" && x.name)) {
    const arr = exeByName.get(r.name!) ?? []; arr.push(r); exeByName.set(r.name!, arr);
  }
  const exeDrop: string[] = [];
  for (const arr of exeByName.values()) {
    if (arr.length <= 1) continue;
    const keep = arr.find((r)=>r.id.startsWith("exe-")) ?? arr[0];
    exeDrop.push(...arr.filter((r)=>r.id!==keep.id).map((r)=>r.id));
  }
  if (exeDrop.length) deleteDeviceRows(exeDrop);
  const rows2 = rows.filter((r)=>!exeDrop.includes(r.id));
  const webRows = rows2.filter((r) => r.platform === "web");
  if (webRows.length <= 1) return rows2;
  const canonicalId = canonicalWebDeviceId(ownerEmail);
  const keep = webRows.find((r) => r.id === canonicalId) ?? webRows[0];
  const dropIds = webRows.filter((r) => r.id !== keep.id).map((r) => r.id);
  deleteDeviceRows(dropIds);
  return rows2.filter((r) => !dropIds.includes(r.id));
}

export function getDevice(ownerEmail: string, deviceId: string): DeviceRecord | undefined {
  return db.prepare("SELECT * FROM devices WHERE id = ? AND owner_email = ?").get(deviceId, ownerEmail) as DeviceRecord | undefined;
}

/** Canonical registry id for a register call (web collapses to one
 *  row per account) — exported so the register handler can check the
 *  revoke mark BEFORE upserting. */
export function canonicalDeviceId(ownerEmail: string, deviceId: string, platform: string | null): string {
  return platform === "web" ? canonicalWebDeviceId(ownerEmail) : deviceId;
}

/**
 * Remote logout: mark the device revoked and delete every session
 * bound to it (local + Postgres). The mark travels to the exe via
 * the devices bridge merge, where getSession() then rejects its
 * bound session on the next request — even before the session
 * tombstone merge deletes the row there.
 * Data/settings/projects are untouched. Returns null when the
 * device does not belong to this account.
 */
export function revokeDevice(ownerEmail: string, deviceId: string): { device: DeviceRecord; sessionsDeleted: number; tokensDeleted: number } | null {
  const existing = getDevice(ownerEmail, deviceId);
  if (!existing) return null;
  const now = nowIso();
  const device: DeviceRecord = { ...existing, revoked_at: existing.revoked_at ?? now, updated_at: now };
  db.prepare("UPDATE devices SET revoked_at = ?, updated_at = ? WHERE id = ? AND owner_email = ?")
    .run(device.revoked_at, now, deviceId, ownerEmail);
  mirrorUpsert("devices", device as unknown as DbRow, "id");
  const result = db.prepare("DELETE FROM sessions WHERE email = ? AND device_id = ?").run(ownerEmail, deviceId);
  mirrorDelete("sessions", { email: ownerEmail, device_id: deviceId });
  // Cut this machine's fixed device token too: config sync, the push
  // channel and provider-usage proxy all authenticate with it, so a
  // remote logout that left it alive would not cut the machine off.
  // Other machines' tokens are untouched. Reconnecting that machine
  // (authenticated handshake) mints its one replacement token.
  const tokenResult = db.prepare("DELETE FROM device_tokens WHERE email = ? AND device_id = ?").run(ownerEmail, deviceId);
  mirrorDelete("device_tokens", { email: ownerEmail, device_id: deviceId });
  return { device, sessionsDeleted: Number(result.changes ?? 0), tokensDeleted: Number(tokenResult.changes ?? 0) };
}

/** Bind the caller's session to the device it just registered from,
 *  so a later remote logout of that device kills exactly this
 *  session. Mirrored to Postgres like the session row itself. */
export function bindSessionToDevice(sessionId: string, deviceId: string) {
  const stamp = nowIso();
  db.prepare("UPDATE sessions SET device_id = ?, updated_at = ? WHERE id = ?").run(deviceId, stamp, sessionId);
  void pgExec("UPDATE sessions SET device_id = $1, updated_at = $2 WHERE id = $3", [deviceId, stamp, sessionId]);
}

export interface NotificationRecord {
  id: string;
  owner_email: string;
  kind: string;
  title: string;
  body: string | null;
  link_page: string | null;
  link_id: string | null;
  dedupe_key: string | null;
  read_at: string | null;
  created_at: string;
  updated_at: string;
}

const NOTIFICATION_HISTORY_CAP = 100;

/**
 * Create one notification (unread unless readAt is given — seeding
 * historical events passes readAt so they land as read history, never
 * as a surprise badge). Dedupe: when dedupeKey is set the row id is
 * derived from owner+dedupeKey, so the same event observed on two
 * machines (or re-seeded) produces the SAME row — INSERT OR IGNORE
 * locally, mirror upsert by id in Postgres. Returns the row, or null
 * when it already existed.
 */
export function createNotification(data: {
  ownerEmail: string;
  kind: string;
  title: string;
  body?: string | null;
  linkPage?: string | null;
  linkId?: string | null;
  dedupeKey?: string | null;
  readAt?: string | null;
  createdAt?: string;
}): NotificationRecord | null {
  const created = data.createdAt ?? nowIso();
  const dedupeKey = data.dedupeKey?.trim() ? data.dedupeKey.trim().slice(0, 200) : null;
  const record: NotificationRecord = {
    id: dedupeKey
      ? `notif_${createHash("sha256").update(`${data.ownerEmail}\n${dedupeKey}`).digest("hex").slice(0, 32)}`
      : id("notif"),
    owner_email: data.ownerEmail,
    kind: data.kind.slice(0, 60),
    title: data.title.slice(0, 300),
    body: data.body ? data.body.slice(0, 1000) : null,
    link_page: data.linkPage ?? null,
    link_id: data.linkId ?? null,
    dedupe_key: dedupeKey,
    read_at: data.readAt ?? null,
    created_at: created,
    updated_at: created,
  };
  const result = db.prepare(`
    INSERT OR IGNORE INTO notifications (id, owner_email, kind, title, body, link_page, link_id, dedupe_key, read_at, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(record.id, record.owner_email, record.kind, record.title, record.body, record.link_page, record.link_id, record.dedupe_key, record.read_at, record.created_at, record.updated_at);
  if (!result.changes) return null;
  mirrorUpsert("notifications", record as unknown as DbRow, "id");
  pruneNotifications(data.ownerEmail);
  return record;
}

/** History cap: keep the newest 100 read rows per account; unread
 *  rows are never pruned (a badge must not silently lose its items).
 *  Deletes mirror to Postgres so a redeploy can't resurrect them. */
function pruneNotifications(ownerEmail: string) {
  const stale = db.prepare(`
    SELECT id FROM notifications
    WHERE owner_email = ? AND read_at IS NOT NULL
    ORDER BY created_at DESC
    LIMIT -1 OFFSET ?
  `).all(ownerEmail, NOTIFICATION_HISTORY_CAP) as Array<{ id: string }>;
  if (!stale.length) return;
  const del = db.prepare("DELETE FROM notifications WHERE id = ?");
  for (const row of stale) {
    del.run(row.id);
    mirrorDelete("notifications", { id: row.id });
  }
}

/** Voice and video share one job table; a voice job leaves a "voice-started"
 *  entry when it begins, which tells the two apart. */
function renderNoticeTitle(jobId: string, status: string) {
  const voice = db.prepare("SELECT 1 FROM notifications WHERE dedupe_key = ?").get(`voice-started:${jobId}`);
  return noticeTitle("Exe", voice ? "Tạo voice" : "Xuất video", status === "completed" ? "Xong" : status === "failed" ? "Bị lỗi" : "Đã hủy");
}

/** Unread first, then read; newest first inside each group. */
export function listNotifications(ownerEmail: string, limit = NOTIFICATION_HISTORY_CAP): NotificationRecord[] {
  return db.prepare(`
    SELECT * FROM notifications WHERE owner_email = ?
    ORDER BY (read_at IS NULL) DESC, created_at DESC
    LIMIT ?
  `).all(ownerEmail, limit) as NotificationRecord[];
}

export function countUnreadNotifications(ownerEmail: string): number {
  const row = db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE owner_email = ? AND read_at IS NULL").get(ownerEmail) as { n: number };
  return Number(row.n) || 0;
}

export function markNotificationRead(ownerEmail: string, notificationId: string): NotificationRecord | undefined {
  const current = db.prepare("SELECT * FROM notifications WHERE id = ? AND owner_email = ?").get(notificationId, ownerEmail) as NotificationRecord | undefined;
  if (!current) return undefined;
  if (current.read_at) return current;
  const now = nowIso();
  db.prepare("UPDATE notifications SET read_at = ?, updated_at = ? WHERE id = ?").run(now, now, notificationId);
  const updated = { ...current, read_at: now, updated_at: now };
  mirrorUpsert("notifications", updated as unknown as DbRow, "id");
  return updated;
}

export function markAllNotificationsRead(ownerEmail: string): number {
  const unread = db.prepare("SELECT * FROM notifications WHERE owner_email = ? AND read_at IS NULL").all(ownerEmail) as NotificationRecord[];
  if (!unread.length) return 0;
  const now = nowIso();
  db.prepare("UPDATE notifications SET read_at = ?, updated_at = ? WHERE owner_email = ? AND read_at IS NULL").run(now, now, ownerEmail);
  for (const row of unread) {
    mirrorUpsert("notifications", { ...row, read_at: now, updated_at: now } as unknown as DbRow, "id");
  }
  return unread.length;
}

/**
 * One-time migration into the unified bell: recent terminal render
 * jobs and finished Muse requests become READ history (the old bell
 * showed render jobs only, with a localStorage last-seen badge of
 * e.g. 28 — those must not reappear as unread). Idempotent via
 * dedupe keys; safe to call on every list.
 */
export function seedNotificationHistory(ownerEmail: string) {
  // Seed once per account (flag row in site_settings): without this,
  // pruned seed rows would be re-inserted on every list call.
  const flagKey = `notif_seeded:${ownerEmail}`;
  const flag = db.prepare("SELECT value FROM site_settings WHERE key = ?").get(flagKey) as { value: string } | undefined;
  if (flag) return;
  db.prepare("INSERT OR REPLACE INTO site_settings (key, value, updated_at) VALUES (?, ?, ?)").run(flagKey, nowIso(), nowIso());
  const jobs = db.prepare(`
    SELECT render_jobs.id, render_jobs.project_id, render_jobs.status, render_jobs.error_message,
           render_jobs.finished_at, render_jobs.updated_at, projects.title AS project_title
    FROM render_jobs JOIN projects ON projects.id = render_jobs.project_id
    WHERE projects.owner_email = ? AND render_jobs.status IN ('completed', 'failed', 'cancelled')
    ORDER BY render_jobs.updated_at DESC LIMIT 50
  `).all(ownerEmail) as Array<{ id: string; project_id: string; status: string; error_message: string | null; finished_at: string | null; updated_at: string; project_title: string }>;
  for (const job of jobs) {
    const at = job.finished_at || job.updated_at;
    createNotification({
      ownerEmail,
      kind: `render_${job.status}`,
      title: renderNoticeTitle(job.id, job.status),
      body: noticeBody(job.project_title, job.status === "failed" ? friendlyJobError(job.error_message) : null),
      linkPage: "project",
      linkId: job.project_id,
      dedupeKey: `render:${job.id}:${job.status}`,
      readAt: at,
      createdAt: at,
    });
  }
  const requests = db.prepare(`
    SELECT * FROM claude_requests
    WHERE owner_email = ? AND status IN ('done', 'failed')
    ORDER BY updated_at DESC LIMIT 50
  `).all(ownerEmail) as ClaudeRequestRecord[];
  for (const request of requests) {
    const meta = claudeRequestNotificationMeta(request);
    if (meta.title) createNotification({
      ownerEmail,
      kind: `claude_${request.kind}`,
      title: meta.title,
      body: noticeBody(meta.project, request.result_note),
      linkPage: meta.linkPage,
      linkId: meta.linkId,
      dedupeKey: `claude:${request.id}:${request.status}`,
      readAt: request.updated_at,
      createdAt: request.updated_at,
    });
  }
}

/** Bell entry + click target of a finished order; title null = nothing to
 *  report (its parts already were, or the owner closed it). */
function claudeRequestNotificationMeta(request: ClaudeRequestRecord): { title: string | null; project: string | null; linkPage: string; linkId: string | null } {
  let payload: Record<string, unknown> = {};
  try { payload = JSON.parse(request.payload_json) as Record<string, unknown>; } catch { /* payload lỗi: vẫn báo, chỉ không gắn dự án */ }
  const projectId = typeof payload.projectId === "string" && payload.projectId ? payload.projectId : null;
  const project = projectId ? getProject(projectId) : undefined;
  const page: Record<string, string> = { channel_reload: "channels", product_search: "products", story_key: "products" };
  return {
    title: orderNotice(request.kind, request.status === "failed", payload, request.result_note)?.title ?? null,
    project: project ? project.title || project.topic || "Dự án" : null,
    linkPage: page[request.kind] ?? (projectId ? "project" : "dashboard"),
    linkId: projectId,
  };
}

/** The owner approved, rejected or redid this part: its "chờ duyệt" bell
 *  entries no longer need attention. part "clip" = frames and clips. */
export function clearPartNotices(ownerEmail: string, projectId: string, part: string) {
  const rows = db.prepare("SELECT id, kind, dedupe_key FROM notifications WHERE owner_email = ? AND link_id = ? AND read_at IS NULL").all(ownerEmail, projectId) as Array<{ id: string; kind: string; dedupe_key: string | null }>;
  for (const row of rows) {
    const key = row.dedupe_key ?? "";
    const about = part === "clip" ? /^claude_clip_(frames|videos|revise)$/.test(row.kind)
      : key.startsWith(`claude-part-file:${projectId}:${part}:`) || key.startsWith(`claude-part:${projectId}:${part}:`)
        || (part === "script" && row.kind === "claude_part_script") || (part === "video" && row.kind === "claude_clip_final");
    if (about) markNotificationRead(ownerEmail, row.id);
  }
}

export interface ChatReadMarkerRecord {
  owner_email: string;
  thread_id: string;
  last_read_at: string;
  updated_at: string;
}

export function listChatReadMarkers(ownerEmail: string): ChatReadMarkerRecord[] {
  return db.prepare("SELECT * FROM chat_read_markers WHERE owner_email = ?").all(ownerEmail) as ChatReadMarkerRecord[];
}

export function setChatReadMarker(ownerEmail: string, threadId: string, lastReadAt: string): ChatReadMarkerRecord {
  const existing = db.prepare("SELECT * FROM chat_read_markers WHERE owner_email = ? AND thread_id = ?").get(ownerEmail, threadId) as ChatReadMarkerRecord | undefined;
  // Markers only move forward — a stale machine must not resurrect
  // already-read messages as unread.
  if (existing && existing.last_read_at >= lastReadAt) return existing;
  const record: ChatReadMarkerRecord = {
    owner_email: ownerEmail,
    thread_id: threadId,
    last_read_at: lastReadAt,
    updated_at: nowIso(),
  };
  db.prepare(`
    INSERT INTO chat_read_markers (owner_email, thread_id, last_read_at, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(owner_email, thread_id) DO UPDATE SET last_read_at = excluded.last_read_at, updated_at = excluded.updated_at
  `).run(record.owner_email, record.thread_id, record.last_read_at, record.updated_at);
  mirrorUpsert("chat_read_markers", record as unknown as DbRow, "owner_email, thread_id");
  return record;
}


export interface StatsCacheRecord {
  owner_email: string;
  range_key: string;
  payload: string;
  computed_at: string;
}

export function getStatsCache(ownerEmail: string, rangeKey: string): StatsCacheRecord | undefined {
  return db
    .prepare("SELECT * FROM stats_cache WHERE owner_email = ? AND range_key = ?")
    .get(ownerEmail, rangeKey) as StatsCacheRecord | undefined;
}

export function setStatsCache(ownerEmail: string, rangeKey: string, payload: string): StatsCacheRecord {
  const record: StatsCacheRecord = {
    owner_email: ownerEmail,
    range_key: rangeKey,
    payload,
    computed_at: nowIso(),
  };
  db.prepare(`
    INSERT INTO stats_cache (owner_email, range_key, payload, computed_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT (owner_email, range_key) DO UPDATE SET payload = EXCLUDED.payload, computed_at = EXCLUDED.computed_at
  `).run(record.owner_email, record.range_key, record.payload, record.computed_at);
  mirrorUpsert("stats_cache", record as unknown as DbRow, "owner_email, range_key");
  return record;
}

/** Drop every cached range for an owner (called after any write that feeds
 *  the stats: products, channel snapshots, content queue). Deletes in both
 *  SQLite and the Postgres mirror so a redeploy can't resurrect stale stats. */
export function invalidateStatsCache(ownerEmail: string) {
  db.prepare("DELETE FROM stats_cache WHERE owner_email = ?").run(ownerEmail);
  void pgExec("DELETE FROM stats_cache WHERE owner_email = $1", [ownerEmail]);
}

export interface AgentRecord {
  id: string;
  owner_email: string;
  name: string;
  token_hash: string;
  token_hint: string;
  status: "active" | "removed";
  last_seen_at: string | null;
  created_at: string;
  updated_at: string;
}

export function listAgents(ownerEmail: string): AgentRecord[] {
  return db.prepare("SELECT * FROM agents WHERE owner_email = ? ORDER BY created_at").all(ownerEmail) as AgentRecord[];
}

/** Accounts used on this machine. */
export function knownOwnerEmails(): string[] {
  return (db.prepare("SELECT email FROM user_settings ORDER BY updated_at DESC").all() as Array<{ email: string }>).map((r) => r.email);
}
export function storedAgentHours(): string | null {
  const row = db.prepare("SELECT agent_hours FROM user_settings WHERE agent_hours IS NOT NULL ORDER BY updated_at DESC LIMIT 1").get() as { agent_hours: string } | undefined;
  return row?.agent_hours ?? null;
}
export function listAllAgents(): AgentRecord[] {
  return db.prepare("SELECT * FROM agents ORDER BY created_at").all() as unknown as AgentRecord[];
}

export function getAgent(agentId: string): AgentRecord | undefined {
  return db.prepare("SELECT * FROM agents WHERE id = ?").get(agentId) as AgentRecord | undefined;
}

export function getActiveAgentByTokenHash(tokenHash: string): AgentRecord | undefined {
  return db.prepare("SELECT * FROM agents WHERE token_hash = ? AND status = 'active'").get(tokenHash) as AgentRecord | undefined;
}

export function saveAgent(data: { id?: string; owner_email: string; name: string; token_hash: string; token_hint: string; status: "active" | "removed" }): AgentRecord {
  const current = data.id ? getAgent(data.id) : undefined;
  const now = nowIso();
  const agent: AgentRecord = {
    id: current?.id ?? id("agt"), owner_email: data.owner_email, name: data.name,
    token_hash: data.token_hash, token_hint: data.token_hint, status: data.status,
    last_seen_at: current?.token_hash === data.token_hash ? current.last_seen_at : null,
    created_at: current?.created_at ?? now, updated_at: now,
  };
  db.prepare(`
    INSERT OR REPLACE INTO agents (id, owner_email, name, token_hash, token_hint, status, last_seen_at, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(agent.id, agent.owner_email, agent.name, agent.token_hash, agent.token_hint, agent.status, agent.last_seen_at, agent.created_at, agent.updated_at);
  mirrorUpsert("agents", agent as unknown as DbRow, "id");
  return agent;
}

/** Stamps "last seen". Other machines ask the web server for the live value;
 *  Postgres gets it only on the first call or while it is awake anyway, and
 *  only that column (the whole row could bring back a replaced token). */
export function touchAgent(agent: AgentRecord) {
  const now = nowIso();
  if (agent.last_seen_at && Date.parse(now) - Date.parse(agent.last_seen_at) < 60_000) return;
  db.prepare("UPDATE agents SET last_seen_at = ? WHERE id = ?").run(now, agent.id);
  if (!agent.last_seen_at || neonIsAwake()) void pgExec("UPDATE agents SET last_seen_at = $1, updated_at = $1 WHERE id = $2", [now, agent.id]);
}

/** Same rule as touchAgent, for Muse. A restart reads the mark back from
 *  Postgres; hourly polls wake it, so the mark is at most an hour old. */
export function saveMuseSeen(at: string, first: boolean) {
  db.prepare("INSERT INTO site_settings (key, value, updated_at) VALUES ('muse_last_seen', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at").run(at, at);
  if (first || neonIsAwake()) void pgExec(MUSE_SEEN_SQL, ["muse_last_seen", at, at]);
}

/** True when this agent was ever given work on the project. */
export function agentHasProject(agentValue: string, ownerEmail: string, projectId: string): boolean {
  return Boolean(db.prepare("SELECT 1 FROM claude_requests WHERE owner_email = ? AND instr(payload_json, ?) > 0 AND instr(payload_json, ?) > 0 LIMIT 1")
    .get(ownerEmail, `"projectId":${JSON.stringify(projectId)}`, `"agentId":${JSON.stringify(agentValue)}`));
}

export type ClaudeRequestKind = "channel_reload" | "product_search" | "story_key" | "aff_script" | "story_production" | "part_approved" | "part_revise" | "part_cancelled" | "clip_frames" | "clip_videos" | "clip_revise" | "subtitle_translate";
export type ClaudeRequestStatus = "pending" | "done" | "failed";

export interface ClaudeRequestRecord {
  id: string;
  owner_email: string;
  kind: ClaudeRequestKind;
  payload_json: string;
  status: ClaudeRequestStatus;
  result_note: string | null;
  created_at: string;
  updated_at: string;
}

export function createClaudeRequest(data: { ownerEmail: string; kind: ClaudeRequestKind; payload: unknown }): ClaudeRequestRecord {
  const created = nowIso();
  const request: ClaudeRequestRecord = {
    id: id("creq"),
    owner_email: data.ownerEmail,
    kind: data.kind,
    payload_json: JSON.stringify(data.payload ?? {}),
    status: "pending",
    result_note: null,
    created_at: created,
    updated_at: created,
  };
  db.prepare(`
    INSERT INTO claude_requests (id, owner_email, kind, payload_json, status, result_note, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(request.id, request.owner_email, request.kind, request.payload_json, request.status, request.result_note, request.created_at, request.updated_at);
  mirrorUpsert("claude_requests", request as unknown as DbRow, "id");
  return request;
}

export function listClaudeRequests(ownerEmail: string, kind?: ClaudeRequestKind): ClaudeRequestRecord[] {
  if (kind) {
    return db.prepare("SELECT * FROM claude_requests WHERE owner_email = ? AND kind = ? ORDER BY created_at DESC LIMIT 100").all(ownerEmail, kind) as ClaudeRequestRecord[];
  }
  return db.prepare("SELECT * FROM claude_requests WHERE owner_email = ? ORDER BY created_at DESC LIMIT 100").all(ownerEmail) as ClaudeRequestRecord[];
}

/** Bridge-side pickup: every still-pending request, oldest first (FIFO so
 *  Muse works the queue in the order Khieme handed it over). */
export function listPendingClaudeRequests(): ClaudeRequestRecord[] {
  return db.prepare("SELECT * FROM claude_requests WHERE status = 'pending' ORDER BY created_at ASC LIMIT 100").all() as ClaudeRequestRecord[];
}

export function getClaudeRequest(requestId: string): ClaudeRequestRecord | undefined {
  return db.prepare("SELECT * FROM claude_requests WHERE id = ?").get(requestId) as ClaudeRequestRecord | undefined;
}

/** silent: chủ tự dừng lệnh thì không báo chuông "Bị lỗi". */
export function updateClaudeRequest(requestId: string, data: { status?: ClaudeRequestStatus; result_note?: string | null }, silent = false): ClaudeRequestRecord | undefined {
  const current = getClaudeRequest(requestId);
  if (!current) return undefined;
  const updated: ClaudeRequestRecord = {
    ...current,
    status: data.status ?? current.status,
    result_note: data.result_note === undefined ? current.result_note : data.result_note,
    updated_at: nowIso(),
  };
  db.prepare("UPDATE claude_requests SET status = ?, result_note = ?, updated_at = ? WHERE id = ?")
    .run(updated.status, updated.result_note, updated.updated_at, requestId);
  mirrorUpsert("claude_requests", updated as unknown as DbRow, "id");
  // Unified bell: a request reaching done/failed notifies the owner
  // exactly once (dedupe key), whichever path completed it — bridge
  // complete, channel snapshot, story row, script delivery.
  if (!silent && current.status === "pending" && (updated.status === "done" || updated.status === "failed")) {
    try {
      const meta = claudeRequestNotificationMeta(updated);
      if (meta.title) createNotification({
        ownerEmail: updated.owner_email,
        kind: `claude_${updated.kind}`,
        title: meta.title,
        body: noticeBody(meta.project, updated.result_note),
        linkPage: meta.linkPage,
        linkId: meta.linkId,
        dedupeKey: `claude:${updated.id}:${updated.status}`,
      });
    } catch (error) {
      console.error("Notification create failed (claude request):", error instanceof Error ? error.message : String(error));
    }
  }
  return updated;
}

/** New content for a waiting order (picked up, or given to another agent). */
export function updateClaudeRequestPayload(requestId: string, payload: unknown): ClaudeRequestRecord | undefined {
  db.prepare("UPDATE claude_requests SET payload_json = ?, updated_at = ? WHERE id = ? AND status = 'pending'").run(JSON.stringify(payload), nowIso(), requestId);
  const updated = getClaudeRequest(requestId);
  if (updated?.status === "pending") mirrorUpsert("claude_requests", updated as unknown as DbRow, "id");
  return updated;
}

/** Bell: nobody has taken this order. One per order and agent. */
export function notifyOrderUnpicked(request: ClaudeRequestRecord, worker: string, title: string, body: string) {
  const meta = claudeRequestNotificationMeta(request);
  return createNotification({ ownerEmail: request.owner_email, kind: "order_unpicked", title, body, linkPage: meta.linkPage, linkId: meta.linkId, dedupeKey: `order-unpicked:${request.id}:${worker}` });
}
const unpickedNoticeId = (ownerEmail: string, requestId: string, worker: string) =>
  `notif_${createHash("sha256").update(`${ownerEmail}\n${`order-unpicked:${requestId}:${worker}`.slice(0, 200)}`).digest("hex").slice(0, 32)}`;
export function orderUnpickedNotified(ownerEmail: string, requestId: string, worker: string): boolean {
  return Boolean(db.prepare("SELECT 1 FROM notifications WHERE id = ?").get(unpickedNoticeId(ownerEmail, requestId, worker)));
}
/** The order was taken or moved: its bell entry no longer needs attention. */
export function clearOrderUnpicked(ownerEmail: string, requestId: string, worker: string) {
  if (orderUnpickedNotified(ownerEmail, requestId, worker)) markNotificationRead(ownerEmail, unpickedNoticeId(ownerEmail, requestId, worker));
}

/** Ai viết các cảnh hiện có (parts_json.scriptBy): giao lại phần kịch bản
 *  sẽ đổi script.provider sang người mới trước khi cảnh mới về, nên giữ
 *  riêng tên người đã nộp để nhãn trên cảnh không đổi sớm. */
function keepScriptAuthor(projectId: string, partsJson: string): string {
  type Script = { status?: string; provider?: string; updatedAt?: string };
  type Parts = { script?: Script; scriptBy?: { who: string; at?: string } };
  const landed = (s?: Script) => s?.status === "done" || s?.status === "review";
  try {
    const before = JSON.parse(getProject(projectId)?.parts_json || "{}") as Parts;
    const after = JSON.parse(partsJson) as Parts;
    if (landed(before.script) && before.script?.provider && !landed(after.script) && (before.script.updatedAt ?? "") >= (after.scriptBy?.at ?? "")) {
      after.scriptBy = { who: before.script.provider, at: before.script.updatedAt };
      return JSON.stringify(after);
    }
  } catch { /* dữ liệu cũ hỏng: ghi nguyên như cũ */ }
  return partsJson;
}

export function updateProjectParts(projectId: string, partsJson: string): ProjectRecord | undefined {
  partsJson = keepScriptAuthor(projectId, partsJson);
  // Việc đang chạy dở ghi đè bằng bản cũ: dự án đã xóa vẫn ở thùng rác.
  const trash = projectTrashOf(getProject(projectId));
  if (trash && !partsJson.includes('"trash":{"id"')) partsJson = JSON.stringify({ ...(JSON.parse(partsJson || "{}") as object), trash });
  partsJson = withWorkLog(getProject(projectId)?.parts_json, partsJson, nowIso());
  db.prepare("UPDATE projects SET parts_json = ?, updated_at = ? WHERE id = ?").run(partsJson, nowIso(), projectId);
  const updated = getProject(projectId);
  if (updated) mirrorUpsert("projects", updated as unknown as DbRow, "id");
  return updated;
}
/** Agent vừa nhận lệnh: đồng hồ của agent tính từ đây. */
export function logOrderPicked(projectId: string, who: string) {
  const project = getProject(projectId);
  if (!project?.parts_json) return;
  try {
    const parts = JSON.parse(project.parts_json) as { log?: unknown[] };
    const parts_json = JSON.stringify({ ...parts, log: [...(Array.isArray(parts.log) ? parts.log : []), { at: nowIso(), ev: "pick", who }] });
    db.prepare("UPDATE projects SET parts_json = ?, updated_at = ? WHERE id = ?").run(parts_json, nowIso(), projectId);
    mirrorUpsert("projects", getProject(projectId) as unknown as DbRow, "id");
  } catch { /* parts hỏng: bỏ qua */ }
}

export function createRenderJob(projectId: string): RenderJobRecord {
  const created = nowIso();
  const job: RenderJobRecord = {
    id: id("job"),
    project_id: projectId,
    status: "queued",
    progress: 0,
    current_step: "Queued",
    output_dir: null,
    script_path: null,
    video_path: null,
    audio_path: null,
    drive_file_id: null,
    drive_link: null,
    local_saved: 0,
    trashed_at: null,
    error_message: null,
    started_at: null,
    finished_at: null,
    created_at: created,
    updated_at: created,
  };
  db.prepare(`
    INSERT INTO render_jobs
    (id, project_id, status, progress, current_step, output_dir, script_path, video_path, audio_path, drive_file_id, drive_link, local_saved, trashed_at, error_message, started_at, finished_at, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    job.id,
    job.project_id,
    job.status,
    job.progress,
    job.current_step,
    job.output_dir,
    job.script_path,
    job.video_path,
    job.audio_path,
    job.drive_file_id,
    job.drive_link,
    job.local_saved,
    job.trashed_at,
    job.error_message,
    job.started_at,
    job.finished_at,
    job.created_at,
    job.updated_at,
  );
  mirrorUpsert("render_jobs", job as unknown as DbRow, "id");
  return job;
}

/** Dự án trong thùng rác mang dấu "trash" ở gốc parts_json. */
const NOT_TRASHED = `COALESCE(projects.parts_json, '') NOT LIKE '%"trash":{"id"%'`;

export function listProjects(ownerEmail: string, withTrash = false): ProjectRecord[] {
  return db.prepare(`SELECT * FROM projects WHERE owner_email = ? ${withTrash ? "" : `AND ${NOT_TRASHED}`} ORDER BY created_at DESC LIMIT 500`).all(ownerEmail) as ProjectRecord[];
}

export function projectTrashOf(project: Pick<ProjectRecord, "parts_json"> | undefined): { id: string; at: string } | null {
  if (!project?.parts_json?.includes('"trash":{"id"')) return null;
  try { return (JSON.parse(project.parts_json) as { trash?: { id: string; at: string } }).trash ?? null; } catch { return null; }
}

/** Đưa vào / lấy khỏi thùng rác. Lấy ra thì phần đang chạy dở được mở lại:
 *  lệnh của nó đã hủy lúc xóa nên không còn ai làm tiếp. */
export function setProjectTrash(projectId: string, mark: { id: string; at: string } | null): void {
  const project = getProject(projectId);
  if (!project) return;
  let parts: Record<string, unknown> = {};
  try { parts = JSON.parse(project.parts_json || "{}") as Record<string, unknown>; } catch { parts = {}; }
  if (mark) parts.trash = mark;
  else {
    delete parts.trash;
    for (const key of ["script", "illustrations", "voice", "video", "thumbnail", "title", "tags"]) {
      const part = parts[key] as Record<string, unknown> | undefined;
      if (!part || !["doing", "waiting"].includes(String(part.status))) continue;
      const has = Boolean(part.text) || (Array.isArray(part.files) && part.files.length > 0);
      parts[key] = { ...part, status: has ? "review" : "todo", note: "Đã dừng khi xóa dự án", progress: null };
    }
    const plan = parts.clipPlan as { items?: Array<Record<string, unknown>> } | undefined;
    for (const item of plan?.items ?? []) for (const slot of ["frame", "clip"]) {
      const unit = item[slot] as { status?: string } | undefined;
      if (unit?.status === "doing") item[slot] = { ...unit, status: "error", note: "Đã dừng khi xóa dự án, bấm làm lại" };
    }
  }
  db.prepare("UPDATE projects SET parts_json = ?, updated_at = ? WHERE id = ?").run(JSON.stringify(parts), nowIso(), projectId);
  mirrorUpsert("projects", getProject(projectId) as unknown as DbRow, "id");
}

export function setProjectQueueRow(projectId: string, row: number | null): void {
  db.prepare("UPDATE projects SET content_queue_row = ?, updated_at = ? WHERE id = ?").run(row, nowIso(), projectId);
  const updated = getProject(projectId);
  if (updated) mirrorUpsert("projects", updated as unknown as DbRow, "id");
}

/** Lệnh còn mở của các dự án / sản phẩm sắp xóa. note = null: chỉ đếm. */
export function closeProjectOrders(ownerEmail: string, target: { projectIds: string[]; productId?: string }, note: string | null) {
  const out: Array<{ id: string; agentId: string; worker: string; projectId: string; title: string; picked: boolean }> = [];
  for (const request of listPendingClaudeRequests()) {
    if (request.owner_email !== ownerEmail) continue;
    let payload: Record<string, unknown> = {};
    try { payload = JSON.parse(request.payload_json) as Record<string, unknown>; } catch { continue; }
    const projectId = typeof payload.projectId === "string" ? payload.projectId : "";
    if (!(projectId ? target.projectIds.includes(projectId) : target.productId && payload.productId === target.productId)) continue;
    const agentId = typeof payload.agentId === "string" ? payload.agentId : "Muse";
    const worker = agentId === "Muse" ? "Muse" : typeof payload.agentName === "string" && payload.agentName ? payload.agentName : getAgent(agentId.replace(/^agent:/, ""))?.name ?? "Agent";
    const project = projectId ? getProject(projectId) : undefined;
    out.push({ id: request.id, agentId, worker, projectId, title: project?.title || project?.topic || "", picked: Boolean(payload.pickedAt) });
    if (note) updateClaudeRequest(request.id, { status: "failed", result_note: note });
  }
  return out;
}

export function deleteProjectNotifications(ownerEmail: string, projectIds: string[]): void {
  for (const projectId of projectIds) {
    db.prepare("DELETE FROM notifications WHERE owner_email = ? AND link_id = ?").run(ownerEmail, projectId);
    mirrorDelete("notifications", { owner_email: ownerEmail, link_id: projectId });
  }
}

/** Chủ xóa thông báo ở chuông: mất trên mọi máy. */
export function deleteNotifications(ownerEmail: string, ids: string[]): number {
  let removed = 0;
  for (const noticeId of ids) {
    if (!db.prepare("DELETE FROM notifications WHERE id = ? AND owner_email = ?").run(noticeId, ownerEmail).changes) continue;
    mirrorDelete("notifications", { id: noticeId });
    removed += 1;
  }
  return removed;
}

/** Lệnh đã đóng của dự án đã xóa hẳn. Lệnh dừng còn chờ agent lấy thì giữ. */
export function deleteProjectHistory(ownerEmail: string, projectId: string): void {
  const rows = db.prepare("SELECT id, payload_json FROM claude_requests WHERE owner_email = ? AND status != 'pending' AND instr(payload_json, ?) > 0").all(ownerEmail, projectId) as Array<{ id: string; payload_json: string }>;
  for (const row of rows) {
    try { if ((JSON.parse(row.payload_json) as { projectId?: string }).projectId !== projectId) continue; } catch { continue; }
    db.prepare("DELETE FROM claude_requests WHERE id = ?").run(row.id);
    mirrorDelete("claude_requests", { id: row.id });
  }
}

export function listRenderJobsOfProject(projectId: string): RenderJobRecord[] {
  return db.prepare("SELECT * FROM render_jobs WHERE project_id = ?").all(projectId) as RenderJobRecord[];
}

/** Trả nguyên bản ghi sản phẩm (cùng id) về kho; updated_at mới để thắng dấu xóa. */
export function restoreProductRow(product: ProductRecord): void {
  const columns = (db.prepare("PRAGMA table_info(products)").all() as Array<{ name: string }>).map((c) => c.name);
  const row = { ...product, updated_at: nowIso() } as unknown as DbRow;
  const used = columns.filter((c) => row[c] !== undefined);
  db.prepare(`INSERT OR REPLACE INTO products (${used.join(", ")}) VALUES (${used.map(() => "?").join(", ")})`).run(...used.map((c) => row[c]));
  mirrorUpsert("products", row, "id");
}

/** Chủ tài khoản có trên máy này, để dọn thùng rác định kỳ. */
export function listTrashOwners(): string[] {
  return (db.prepare("SELECT email FROM users").all() as Array<{ email: string }>).map((r) => r.email);
}

/** Dự án AFF có hàng Video mà sản phẩm trong kho vẫn ghi "Chưa tạo". */
export function listProjectsOfUnmadeProducts(): ProjectRecord[] {
  return db.prepare(`SELECT projects.* FROM projects JOIN products ON products.id = projects.product_id
    WHERE ${NOT_TRASHED} AND COALESCE(TRIM(products.status), '') IN ('', 'Chưa tạo') AND projects.parts_json LIKE '%"video":{%'`).all() as ProjectRecord[];
}

/** Dự án còn phần nào đó mang trạng thái "Đang xử lý" — để dò phần bị treo. */
export function listProjectsWithPartsDoing(): ProjectRecord[] {
  return db.prepare(`SELECT * FROM projects WHERE ${NOT_TRASHED} AND parts_json LIKE '%"status":"doing"%'`).all() as ProjectRecord[];
}

/** Story projects whose video the exe joins. */
export function listStoriesForExeVideo(): ProjectRecord[] {
  return db.prepare(`SELECT * FROM projects WHERE ${NOT_TRASHED} AND mode <> 'affiliate' AND parts_json LIKE '%"video":"exe"%' AND parts_json LIKE '%"illustrations":{%'`).all() as ProjectRecord[];
}

/** Story projects that also want videos in other languages. */
export function listStoriesWithVoiceLangs(): ProjectRecord[] {
  return db.prepare(`SELECT * FROM projects WHERE ${NOT_TRASHED} AND mode <> 'affiliate' AND parts_json LIKE '%"voiceLangs":{"langs":["%'`).all() as ProjectRecord[];
}

export function hasActiveRenderJob(): boolean {
  return Boolean(db.prepare("SELECT 1 FROM render_jobs WHERE status IN ('queued','running') LIMIT 1").get());
}

export function getProject(projectId: string): ProjectRecord | undefined {
  return db.prepare("SELECT * FROM projects WHERE id = ?").get(projectId) as ProjectRecord | undefined;
}

export function getUserProject(ownerEmail: string, projectId: string): ProjectRecord | undefined {
  return db.prepare(`SELECT * FROM projects WHERE id = ? AND owner_email = ? AND ${NOT_TRASHED}`).get(projectId, ownerEmail) as ProjectRecord | undefined;
}

export function getLatestJobForProject(projectId: string): RenderJobRecord | undefined {
  return db
    .prepare("SELECT * FROM render_jobs WHERE project_id = ? ORDER BY created_at DESC LIMIT 1")
    .get(projectId) as RenderJobRecord | undefined;
}

/** The newest finished video, even when a later run was cancelled or failed. */
export function getLatestVideoOfProject(projectId: string): { path: string; at: string } | null {
  const row = db
    .prepare("SELECT video_path AS path, COALESCE(finished_at, created_at) AS at FROM render_jobs WHERE project_id = ? AND status = 'completed' AND video_path <> '' ORDER BY created_at DESC LIMIT 1")
    .get(projectId) as { path: string; at: string } | undefined;
  return row ? { path: row.path, at: row.at } : null;
}

/** Batch 2026-12-08: a job left queued/running by a previous process
 * (app closed / End task mid-voice) must not block the project forever
 * with 409s. Mark stale ones failed so the owner can simply retry.
 * Age-guarded so a job genuinely running on another instance (exe vs
 * web sharing the mirror) is never touched while it still reports. */
export function cleanupStaleRenderJobs(maxAgeMs = 10 * 60 * 1000, alive?: ReadonlySet<string>): number {
  const stale = staleRenderJobIds(maxAgeMs, alive);
  for (const id of stale) {
    updateRenderJob(id, {
      status: "failed",
      current_step: "Failed",
      error_message: "Job bị treo từ phiên trước (app đóng giữa chừng) — đã tự dọn, bấm tạo lại.",
      finished_at: nowIso(),
    });
  }
  return stale.length;
}

/** Jobs not heard from for `maxAgeMs`, except those in `alive`. */
export function staleRenderJobIds(maxAgeMs: number, alive?: ReadonlySet<string>): string[] {
  const cutoff = new Date(Date.now() - maxAgeMs).toISOString();
  const rows = db.prepare("SELECT id FROM render_jobs WHERE status IN ('queued','running') AND updated_at < ?").all(cutoff) as Array<{ id: string }>;
  return rows.map((row) => row.id).filter((id) => !alive?.has(id));
}

export function getRenderJob(jobId: string): RenderJobRecord | undefined {
  return db.prepare("SELECT * FROM render_jobs WHERE id = ?").get(jobId) as RenderJobRecord | undefined;
}

export function listRenderJobsForOwner(ownerEmail: string, limit = 50): Array<RenderJobRecord & { project_title: string; project_topic: string; project_mode: string; project_product_id: string | null; project_review_status: string; project_platform: string }> {
  return db.prepare(`
    SELECT render_jobs.*, projects.title AS project_title, projects.topic AS project_topic,
      projects.mode AS project_mode, projects.product_id AS project_product_id, projects.review_status AS project_review_status,
      projects.platform AS project_platform
    FROM render_jobs
    JOIN projects ON projects.id = render_jobs.project_id
    WHERE projects.owner_email = ?
    ORDER BY render_jobs.created_at DESC
    LIMIT ?
  `).all(ownerEmail, limit) as Array<RenderJobRecord & { project_title: string; project_topic: string; project_mode: string; project_product_id: string | null; project_review_status: string; project_platform: string }>;
}

export function createAsset(data: {
  projectId: string;
  type: AssetRecord["type"];
  fileName: string;
  mimeType: string;
  filePath: string;
  localPath?: string | null;
  fileSize: number;
  duration?: number | null;
  /** R2 key category the file was stored under (see r2Key in api.ts) —
   *  used to derive the retention class. Omit and the class is derived
   *  from type/file name, defaulting to the safe project_asset class. */
  category?: string | null;
  /** Explicit override when the caller knows the class (e.g. proxies). */
  storageClass?: StorageClass;
}): AssetRecord {
  const createdAt = nowIso();
  const storageClass = data.storageClass ?? classifyStorage({ category: data.category, assetType: data.type, fileName: data.fileName });
  const asset: AssetRecord = {
    id: id("asset"),
    project_id: data.projectId,
    type: data.type,
    file_name: data.fileName,
    mime_type: data.mimeType,
    file_path: data.filePath,
    local_path: data.localPath ?? null,
    proxy_path: null,
    storage_class: storageClass,
    expires_at: computeExpiresAt(storageClass, new Date(createdAt)),
    trashed_at: null,
    local_saved: 0,
    file_size: data.fileSize,
    duration: data.duration ?? null,
    created_at: createdAt,
    updated_at: createdAt,
  };
  db.prepare(`
    INSERT INTO assets
    (id, project_id, type, file_name, mime_type, file_path, local_path, proxy_path, storage_class, expires_at, trashed_at, local_saved, file_size, duration, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    asset.id,
    asset.project_id,
    asset.type,
    asset.file_name,
    asset.mime_type,
    asset.file_path,
    asset.local_path,
    asset.proxy_path,
    asset.storage_class,
    asset.expires_at,
    asset.trashed_at,
    asset.local_saved,
    asset.file_size,
    asset.duration,
    asset.created_at,
    asset.updated_at,
  );
  mirrorUpsert("assets", asset as unknown as DbRow, "id");
  return asset;
}

/** Partial update for the storage-management fields only (classification,
 *  expiry, trash state, local-save confirmation). Returns the fresh row. */
export function updateAssetStorage(
  assetId: string,
  data: Partial<Pick<AssetRecord, "storage_class" | "expires_at" | "trashed_at" | "local_saved">>,
): AssetRecord | undefined {
  const current = getAsset(assetId);
  if (!current) return undefined;
  db.prepare(`
    UPDATE assets
    SET storage_class = ?, expires_at = ?, trashed_at = ?, local_saved = ?, updated_at = ?
    WHERE id = ?
  `).run(
    data.storage_class ?? current.storage_class,
    data.expires_at !== undefined ? data.expires_at : current.expires_at,
    data.trashed_at !== undefined ? data.trashed_at : current.trashed_at,
    data.local_saved ?? current.local_saved,
    nowIso(),
    assetId,
  );
  const updated = getAsset(assetId);
  if (updated) mirrorUpsert("assets", updated as unknown as DbRow, "id");
  return updated;
}

/** Every asset belonging to a user's projects — the sweeper/usage scan
 *  works per-owner, not per-project. */
export function listAssetsForOwner(ownerEmail: string): AssetRecord[] {
  return db.prepare(`
    SELECT assets.* FROM assets
    JOIN projects ON projects.id = assets.project_id
    WHERE projects.owner_email = ?
    ORDER BY assets.created_at DESC
  `).all(ownerEmail) as AssetRecord[];
}

export function listAssets(projectId: string): AssetRecord[] {
  return db.prepare("SELECT * FROM assets WHERE project_id = ? ORDER BY created_at DESC").all(projectId) as AssetRecord[];
}

export function getAsset(assetId: string): AssetRecord | undefined {
  return db.prepare("SELECT * FROM assets WHERE id = ?").get(assetId) as AssetRecord | undefined;
}

/** Looks up an asset by its stored (possibly r2://) file_path — used to find
 *  a still-on-disk local copy to serve directly instead of redirecting
 *  playback out to R2 over the network. */
export function getAssetByFilePath(filePath: string): AssetRecord | undefined {
  return db.prepare("SELECT * FROM assets WHERE file_path = ? ORDER BY created_at DESC LIMIT 1").get(filePath) as AssetRecord | undefined;
}

export function deleteAsset(assetId: string): AssetRecord | undefined {
  const asset = getAsset(assetId);
  if (!asset) return undefined;
  db.prepare("DELETE FROM assets WHERE id = ?").run(assetId);
  db.prepare("UPDATE scenes SET source_asset_id = NULL, updated_at = ? WHERE source_asset_id = ?").run(nowIso(), assetId);
  mirrorDelete("assets", { id: assetId });
  void pgExec("UPDATE scenes SET source_asset_id = NULL, updated_at = $1 WHERE source_asset_id = $2", [nowIso(), assetId]);
  deleteClipsForAsset(assetId);
  return asset;
}

export function replaceProjectScenes(
  projectId: string,
  scenes: Array<{ id: string; type: string; voiceText: string; templateId: string; visualQuery?: string; speaker?: string }>,
): SceneRecord[] {
  const created = nowIso();
  db.prepare("DELETE FROM scenes WHERE project_id = ?").run(projectId);
  // The delete marker must be older than the new rows: stamped later (or
  // equal), every machine deletes the new scenes too on its next sync.
  mirrorDelete("scenes", { project_id: projectId }, new Date(Date.parse(created) - 1).toISOString());
  const insert = db.prepare(`
    INSERT INTO scenes
    (id, project_id, scene_key, scene_order, scene_type, voice_text, template_id, source_asset_id, source_start, source_end, visual_query, speaker, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const rows = scenes.map((scene, index) => {
    const row: SceneRecord = {
      id: id("scene"),
      project_id: projectId,
      scene_key: scene.id,
      scene_order: index,
      scene_type: scene.type,
      voice_text: scene.voiceText,
      template_id: scene.templateId,
      source_asset_id: null,
      source_start: null,
      source_end: null,
      voice_duration_sec: null,
      visual_query: scene.visualQuery ?? null,
      speaker: scene.speaker ?? "A",
      created_at: created,
      updated_at: created,
    };
    insert.run(
      row.id,
      row.project_id,
      row.scene_key,
      row.scene_order,
      row.scene_type,
      row.voice_text,
      row.template_id,
      row.source_asset_id,
      row.source_start,
      row.source_end,
      row.visual_query,
      row.speaker,
      row.created_at,
      row.updated_at,
    );
    return row;
  });
  mirrorUpsertMany("scenes", rows as unknown as DbRow[], "id");
  return rows;
}

/** Before a voice or video is made: every scene of the project the shared
 *  store has. Offline keeps what is here. */
export async function pullProjectScenes(projectId: string): Promise<void> {
  const pool = pgPool;
  if (!pool) return;
  try {
    await pgWriteQueue; // edits and deletes made here come first
    const { rows } = await pool.query('SELECT * FROM scenes WHERE "project_id" = $1', [projectId]);
    const localCols = new Set((db.prepare("PRAGMA table_info(scenes)").all() as Array<{ name: string }>).map((c) => c.name));
    inOneWrite(() => {
      for (const row of rows as DbRow[]) {
        const local = db.prepare("SELECT updated_at FROM scenes WHERE id = ?").get(row.id) as { updated_at: string } | undefined;
        if (local && normalizeStamp(local.updated_at) >= normalizeStamp(row.updated_at)) continue;
        const cols = Object.keys(row).filter((c) => localCols.has(c));
        db.prepare(`INSERT OR REPLACE INTO scenes (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`).run(...cols.map((c) => row[c]));
      }
    });
  } catch (error) {
    console.warn("Pulling the project's scenes failed, using the local ones:", error instanceof Error ? error.message : String(error));
  }
}

export function addProjectScene(projectId: string, data: { voiceText: string; sceneType?: string; templateId?: string }): SceneRecord {
  const created = nowIso();
  const orderRow = db.prepare("SELECT COALESCE(MAX(scene_order), -1) + 1 AS next_order FROM scenes WHERE project_id = ?").get(projectId) as { next_order: number };
  const row: SceneRecord = {
    id: id("scene"),
    project_id: projectId,
    scene_key: id("manual"),
    scene_order: orderRow.next_order,
    scene_type: data.sceneType ?? "manual",
    voice_text: data.voiceText,
    template_id: data.templateId ?? "manual_scene",
    source_asset_id: null,
    source_start: null,
    source_end: null,
    voice_duration_sec: null,
    visual_query: null,
    speaker: "A",
    created_at: created,
    updated_at: created,
  };
  db.prepare(`
    INSERT INTO scenes
    (id, project_id, scene_key, scene_order, scene_type, voice_text, template_id, source_asset_id, source_start, source_end, speaker, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    row.id,
    row.project_id,
    row.scene_key,
    row.scene_order,
    row.scene_type,
    row.voice_text,
    row.template_id,
    row.source_asset_id,
    row.source_start,
    row.source_end,
    row.speaker,
    row.created_at,
    row.updated_at,
  );
  mirrorUpsert("scenes", row as unknown as DbRow, "id");
  return row;
}

export function listScenes(projectId: string): SceneRecord[] {
  return db.prepare("SELECT * FROM scenes WHERE project_id = ? ORDER BY scene_order ASC").all(projectId) as SceneRecord[];
}

export function getScene(sceneId: string): SceneRecord | undefined {
  return db.prepare("SELECT * FROM scenes WHERE id = ?").get(sceneId) as SceneRecord | undefined;
}

export function updateScene(sceneId: string, data: Partial<Pick<SceneRecord, "voice_text" | "source_asset_id" | "source_start" | "source_end" | "voice_duration_sec">>): SceneRecord | undefined {
  const current = getScene(sceneId);
  if (!current) return undefined;
  db.prepare(`
    UPDATE scenes
    SET voice_text = ?, source_asset_id = ?, source_start = ?, source_end = ?, voice_duration_sec = ?, updated_at = ?
    WHERE id = ?
  `).run(
    data.voice_text ?? current.voice_text,
    data.source_asset_id ?? current.source_asset_id,
    data.source_start ?? current.source_start,
    data.source_end ?? current.source_end,
    data.voice_duration_sec ?? current.voice_duration_sec,
    nowIso(),
    sceneId,
  );
  const updated = db.prepare("SELECT * FROM scenes WHERE id = ?").get(sceneId) as SceneRecord | undefined;
  if (updated) mirrorUpsert("scenes", updated as unknown as DbRow, "id");
  return updated;
}

export function deleteScene(sceneId: string): SceneRecord | undefined {
  const current = db.prepare("SELECT * FROM scenes WHERE id = ?").get(sceneId) as SceneRecord | undefined;
  if (!current) return undefined;
  db.prepare("DELETE FROM scenes WHERE id = ?").run(sceneId);
  mirrorDelete("scenes", { id: sceneId });
  const rows = db.prepare("SELECT id FROM scenes WHERE project_id = ? ORDER BY scene_order ASC").all(current.project_id) as Array<{ id: string }>;
  rows.forEach((row, index) => {
    db.prepare("UPDATE scenes SET scene_order = ?, updated_at = ? WHERE id = ?").run(index, nowIso(), row.id);
    const updated = getScene(row.id);
    if (updated) mirrorUpsert("scenes", updated as unknown as DbRow, "id");
  });
  return current;
}

export function moveScene(sceneId: string, direction: "up" | "down"): SceneRecord | undefined {
  const current = getScene(sceneId);
  if (!current) return undefined;
  const target = db.prepare(`
    SELECT * FROM scenes
    WHERE project_id = ? AND scene_order ${direction === "up" ? "<" : ">"} ?
    ORDER BY scene_order ${direction === "up" ? "DESC" : "ASC"}
    LIMIT 1
  `).get(current.project_id, current.scene_order) as SceneRecord | undefined;
  if (!target) return current;
  const updated = nowIso();
  db.prepare("UPDATE scenes SET scene_order = ?, updated_at = ? WHERE id = ?").run(target.scene_order, updated, current.id);
  db.prepare("UPDATE scenes SET scene_order = ?, updated_at = ? WHERE id = ?").run(current.scene_order, updated, target.id);
  const currentUpdated = getScene(current.id);
  const targetUpdated = getScene(target.id);
  if (currentUpdated) mirrorUpsert("scenes", currentUpdated as unknown as DbRow, "id");
  if (targetUpdated) mirrorUpsert("scenes", targetUpdated as unknown as DbRow, "id");
  return currentUpdated;
}

function insertTrack(projectId: string, order: number, type: TimelineTrackType, label: string): TimelineTrackRecord {
  const created = nowIso();
  const row: TimelineTrackRecord = {
    id: id("track"),
    project_id: projectId,
    track_type: type,
    label,
    track_order: order,
    muted: 0,
    locked: 0,
    sub_pos_x: 0,
    sub_pos_y: 0,
    sub_width_pct: 70,
    sub_font_size: 16,
    sub_color: "#ffffff",
    sub_bg_color: "rgba(0,0,0,0.55)",
    sub_font_family: "Segoe UI, Arial, sans-serif",
    sub_stroke_width: 2,
    sub_stroke_color: "#000000",
    created_at: created,
    updated_at: created,
  };
  db.prepare(`
    INSERT INTO timeline_tracks
    (id, project_id, track_type, label, track_order, muted, locked, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(row.id, row.project_id, row.track_type, row.label, row.track_order, row.muted, row.locked, row.created_at, row.updated_at);
  mirrorUpsert("timeline_tracks", row as unknown as DbRow, "id");
  return row;
}

export function ensureDefaultTracks(projectId: string): TimelineTrackRecord[] {
  const existing = db.prepare("SELECT * FROM timeline_tracks WHERE project_id = ? ORDER BY track_order ASC").all(projectId) as TimelineTrackRecord[];
  if (existing.length > 0) return existing;
  return DEFAULT_TIMELINE_TRACKS.map((track, index) => insertTrack(projectId, index, track.type, track.label));
}

export function listTracks(projectId: string): TimelineTrackRecord[] {
  return ensureDefaultTracks(projectId);
}

export function getTrack(trackId: string): TimelineTrackRecord | undefined {
  return db.prepare("SELECT * FROM timeline_tracks WHERE id = ?").get(trackId) as TimelineTrackRecord | undefined;
}

export function addTrack(projectId: string, type: TimelineTrackType, label: string): TimelineTrackRecord {
  const orderRow = db.prepare("SELECT COALESCE(MAX(track_order), -1) + 1 AS next_order FROM timeline_tracks WHERE project_id = ?").get(projectId) as { next_order: number };
  return insertTrack(projectId, orderRow.next_order, type, label);
}

export function updateTrack(
  trackId: string,
  data: Partial<
    Pick<
      TimelineTrackRecord,
      | "label"
      | "muted"
      | "locked"
      | "sub_pos_x"
      | "sub_pos_y"
      | "sub_width_pct"
      | "sub_font_size"
      | "sub_color"
      | "sub_bg_color"
      | "sub_font_family"
      | "sub_stroke_width"
      | "sub_stroke_color"
    >
  >,
): TimelineTrackRecord | undefined {
  const current = getTrack(trackId);
  if (!current) return undefined;
  db.prepare(`
    UPDATE timeline_tracks
    SET label = ?, muted = ?, locked = ?, sub_pos_x = ?, sub_pos_y = ?, sub_width_pct = ?,
        sub_font_size = ?, sub_color = ?, sub_bg_color = ?, sub_font_family = ?, sub_stroke_width = ?, sub_stroke_color = ?, updated_at = ?
    WHERE id = ?
  `).run(
    data.label ?? current.label,
    data.muted ?? current.muted,
    data.locked ?? current.locked,
    data.sub_pos_x ?? current.sub_pos_x,
    data.sub_pos_y ?? current.sub_pos_y,
    data.sub_width_pct ?? current.sub_width_pct,
    data.sub_font_size ?? current.sub_font_size,
    data.sub_color ?? current.sub_color,
    data.sub_bg_color ?? current.sub_bg_color,
    data.sub_font_family ?? current.sub_font_family,
    data.sub_stroke_width ?? current.sub_stroke_width,
    data.sub_stroke_color ?? current.sub_stroke_color,
    nowIso(),
    trackId,
  );
  const updated = getTrack(trackId);
  if (updated) mirrorUpsert("timeline_tracks", updated as unknown as DbRow, "id");
  return updated;
}

export function setAssetProxyPath(assetId: string, proxyPath: string): void {
  db.prepare("UPDATE assets SET proxy_path = ?, updated_at = ? WHERE id = ?").run(proxyPath, nowIso(), assetId);
  const row = db.prepare("SELECT * FROM assets WHERE id = ?").get(assetId) as AssetRecord | undefined;
  if (row) mirrorUpsert("assets", row as unknown as DbRow, "id");
}

/** Records where the exe pulled an R2 asset down to this PC (Claude part
 *  files delivered through the bridge). /api/files then serves the local
 *  copy on desktop instead of redirecting to R2. */
export function setAssetLocalPath(assetId: string, localPath: string): void {
  db.prepare("UPDATE assets SET local_path = ?, local_saved = 1, updated_at = ? WHERE id = ?").run(localPath, nowIso(), assetId);
  const row = db.prepare("SELECT * FROM assets WHERE id = ?").get(assetId) as AssetRecord | undefined;
  if (row) mirrorUpsert("assets", row as unknown as DbRow, "id");
}

export function deleteTrack(trackId: string): TimelineTrackRecord | undefined {
  const current = getTrack(trackId);
  if (!current) return undefined;
  db.prepare("DELETE FROM timeline_clips WHERE track_id = ?").run(trackId);
  db.prepare("DELETE FROM timeline_tracks WHERE id = ?").run(trackId);
  mirrorDelete("timeline_clips", { track_id: trackId });
  mirrorDelete("timeline_tracks", { id: trackId });
  return current;
}

export function listClips(projectId: string): TimelineClipRecord[] {
  return db.prepare("SELECT * FROM timeline_clips WHERE project_id = ? ORDER BY start_time ASC").all(projectId) as TimelineClipRecord[];
}

export function getClip(clipId: string): TimelineClipRecord | undefined {
  return db.prepare("SELECT * FROM timeline_clips WHERE id = ?").get(clipId) as TimelineClipRecord | undefined;
}

export interface NewClip {
  projectId: string;
  trackId: string;
  sceneId?: string | null;
  sourceAssetId?: string | null;
  label: string;
  textContent?: string | null;
  startTime: number;
  duration: number;
  trimIn?: number;
  trimOut?: number;
}

export function createClip(data: NewClip): TimelineClipRecord {
  const row = insertClip(data);
  mirrorUpsert("timeline_clips", row as unknown as DbRow, "id");
  return row;
}

/** Empties the project's timeline and lays these clips on it in one go; sent
 *  to the shared database in groups instead of row by row. */
export function replaceTimelineClips(projectId: string, clips: Array<NewClip & { more?: Partial<TimelineClipRecord> }>): number {
  const rows: TimelineClipRecord[] = [];
  const hadClips = listClips(projectId).length > 0;
  db.exec("BEGIN");
  try {
    db.prepare("DELETE FROM timeline_clips WHERE project_id = ?").run(projectId);
    for (const clip of clips) rows.push(insertClip(clip, clip.more));
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  if (hadClips) mirrorDelete("timeline_clips", { project_id: projectId }, new Date(Date.parse(rows[0]?.created_at ?? nowIso()) - 1).toISOString());
  for (let i = 0; i < rows.length; i += 200) mirrorUpsertMany("timeline_clips", rows.slice(i, i + 200) as unknown as DbRow[], "id");
  return rows.length;
}

function insertClip(data: NewClip, more: Partial<TimelineClipRecord> = {}): TimelineClipRecord {
  const created = nowIso();
  const row: TimelineClipRecord = {
    id: id("clip"),
    track_id: data.trackId,
    project_id: data.projectId,
    scene_id: data.sceneId ?? null,
    source_asset_id: data.sourceAssetId ?? null,
    label: data.label,
    text_content: data.textContent ?? null,
    start_time: data.startTime,
    duration: data.duration,
    trim_in: data.trimIn ?? 0,
    trim_out: data.trimOut ?? 0,
    pos_x: 0,
    pos_y: 0,
    scale: 100,
    rotation: 0,
    opacity: 100,
    volume: 100,
    speed: 1,
    animation: "none",
    sub_font_size: 16,
    sub_color: "#ffffff",
    sub_font_family: "Segoe UI, Arial, sans-serif",
    brightness: 100,
    contrast: 100,
    saturation: 100,
    temperature: 0,
    fade_in: 0,
    fade_out: 0,
    reverse: 0,
    bg_blur: 0,
    normalize: 0,
    denoise: 0,
    flip: "none",
    kf_scale_from: null,
    kf_scale_to: null,
    kf_x_from: null,
    kf_x_to: null,
    kf_y_from: null,
    kf_y_to: null,
    fx_effect: "none",
    speed_mode: "constant",
    voice_fx: "none",
    eq_preset: "none",
    freeze: 0,
    duck: 0,
    volume_from: -1,
    volume_to: -1,
    blend_mode: "normal",
    sub_stroke_width: 0,
    sub_stroke_color: "#000000",
    fx_json: "",
    ...more,
    created_at: created,
    updated_at: created,
  };
  db.prepare(`
    INSERT INTO timeline_clips
    (id, track_id, project_id, scene_id, source_asset_id, label, text_content, start_time, duration, trim_in, trim_out,
     pos_x, pos_y, scale, rotation, opacity, volume, speed, animation, sub_font_size, sub_color, sub_font_family,
     brightness, contrast, saturation, temperature, fade_in, fade_out, reverse, bg_blur, normalize, denoise, flip,
     kf_scale_from, kf_scale_to, kf_x_from, kf_x_to, kf_y_from, kf_y_to, fx_effect, speed_mode, voice_fx, eq_preset, freeze,
     duck, volume_from, volume_to, blend_mode, sub_stroke_width, sub_stroke_color, fx_json, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    row.id, row.track_id, row.project_id, row.scene_id, row.source_asset_id, row.label, row.text_content,
    row.start_time, row.duration, row.trim_in, row.trim_out,
    row.pos_x, row.pos_y, row.scale, row.rotation, row.opacity, row.volume, row.speed, row.animation,
    row.sub_font_size, row.sub_color, row.sub_font_family,
    row.brightness, row.contrast, row.saturation, row.temperature, row.fade_in, row.fade_out,
    row.reverse, row.bg_blur, row.normalize, row.denoise, row.flip,
    row.kf_scale_from, row.kf_scale_to, row.kf_x_from, row.kf_x_to, row.kf_y_from, row.kf_y_to,
    row.fx_effect, row.speed_mode, row.voice_fx, row.eq_preset, row.freeze,
    row.duck, row.volume_from, row.volume_to, row.blend_mode, row.sub_stroke_width, row.sub_stroke_color, row.fx_json,
    row.created_at, row.updated_at,
  );
  return row;
}

export function updateClip(
  clipId: string,
  data: Partial<
    Pick<
      TimelineClipRecord,
      | "track_id"
      | "label"
      | "text_content"
      | "start_time"
      | "duration"
      | "trim_in"
      | "trim_out"
      | "pos_x"
      | "pos_y"
      | "scale"
      | "rotation"
      | "opacity"
      | "volume"
      | "speed"
      | "animation"
      | "source_asset_id"
      | "sub_font_size"
      | "sub_color"
      | "sub_font_family"
      | "brightness"
      | "contrast"
      | "saturation"
      | "temperature"
      | "fade_in"
      | "fade_out"
      | "reverse"
      | "bg_blur"
      | "normalize"
      | "denoise"
      | "flip"
      | "kf_scale_from"
      | "kf_scale_to"
      | "kf_x_from"
      | "kf_x_to"
      | "kf_y_from"
      | "kf_y_to"
      | "fx_effect"
      | "speed_mode"
      | "voice_fx"
      | "eq_preset"
      | "freeze"
      | "duck"
      | "volume_from"
      | "volume_to"
      | "blend_mode"
      | "sub_stroke_width"
      | "sub_stroke_color"
      | "fx_json"
    >
  >,
): TimelineClipRecord | undefined {
  const current = getClip(clipId);
  if (!current) return undefined;
  const definedData = Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined));
  const next: TimelineClipRecord = { ...current, ...definedData, updated_at: nowIso() };
  db.prepare(`
    UPDATE timeline_clips
    SET track_id = ?, label = ?, text_content = ?, source_asset_id = ?, start_time = ?, duration = ?, trim_in = ?, trim_out = ?,
        pos_x = ?, pos_y = ?, scale = ?, rotation = ?, opacity = ?, volume = ?, speed = ?, animation = ?,
        sub_font_size = ?, sub_color = ?, sub_font_family = ?,
        brightness = ?, contrast = ?, saturation = ?, temperature = ?, fade_in = ?, fade_out = ?,
        reverse = ?, bg_blur = ?, normalize = ?, denoise = ?, flip = ?,
        kf_scale_from = ?, kf_scale_to = ?, kf_x_from = ?, kf_x_to = ?, kf_y_from = ?, kf_y_to = ?, fx_effect = ?, speed_mode = ?, voice_fx = ?, eq_preset = ?, freeze = ?,
        duck = ?, volume_from = ?, volume_to = ?, blend_mode = ?, sub_stroke_width = ?, sub_stroke_color = ?, fx_json = ?, updated_at = ?
    WHERE id = ?
  `).run(
    next.track_id, next.label, next.text_content, next.source_asset_id, next.start_time, next.duration, next.trim_in, next.trim_out,
    next.pos_x, next.pos_y, next.scale, next.rotation, next.opacity, next.volume, next.speed, next.animation,
    next.sub_font_size, next.sub_color, next.sub_font_family,
    next.brightness, next.contrast, next.saturation, next.temperature, next.fade_in, next.fade_out,
    next.reverse, next.bg_blur, next.normalize, next.denoise, next.flip,
    next.kf_scale_from, next.kf_scale_to, next.kf_x_from, next.kf_x_to, next.kf_y_from, next.kf_y_to,
    next.fx_effect, next.speed_mode, next.voice_fx, next.eq_preset, next.freeze,
    next.duck, next.volume_from, next.volume_to, next.blend_mode, next.sub_stroke_width, next.sub_stroke_color, next.fx_json ?? "", next.updated_at,
    clipId,
  );
  mirrorUpsert("timeline_clips", next as unknown as DbRow, "id");
  return next;
}

/** `halves` comes from splitExtra in timeline-fx.js: the fx_json of each half
 *  and the share of the source that the first one plays. */
export interface ClipHalves { left: string; right: string; share: number; curved: boolean; leftSpeed: number; rightSpeed: number }
export function splitClip(clipId: string, atTime: number, halves?: ClipHalves): { left: TimelineClipRecord; right: TimelineClipRecord } | undefined {
  const current = getClip(clipId);
  if (!current) return undefined;
  const offset = atTime - current.start_time;
  if (offset <= 0 || offset >= current.duration) return undefined;
  // Keyframes are re-mapped, not dropped: each kf pair is linear over the
  // original duration, so the value at the cut point becomes the left clip's
  // "to" and the right clip's "from".
  const kfAt = (from: number | null, to: number | null): number | null =>
    from == null || to == null ? null : Math.round((from + (to - from) * (offset / current.duration)) * 100) / 100;
  const kfMid = {
    scale: kfAt(current.kf_scale_from, current.kf_scale_to),
    x: kfAt(current.kf_x_from, current.kf_x_to),
    y: kfAt(current.kf_y_from, current.kf_y_to),
  };
  const share = halves?.share ?? offset / current.duration, source = current.duration * (current.speed || 1);
  const speedOf = (part: number) => (halves?.curved ? Math.round((current.speed || 1) * part * 1000) / 1000 : current.speed);
  const left = updateClip(clipId, {
    fx_json: halves?.left ?? current.fx_json,
    speed: speedOf(halves?.leftSpeed ?? 1),
    fade_out: 0,
    ...(current.animation === "fade-out" ? { animation: "none" } : {}),
    duration: offset,
    trim_out: current.trim_out + source * (1 - share),
    ...(kfMid.scale != null ? { kf_scale_to: kfMid.scale } : {}),
    ...(kfMid.x != null ? { kf_x_to: kfMid.x } : {}),
    ...(kfMid.y != null ? { kf_y_to: kfMid.y } : {}),
  })!;
  const right = createClip({
    projectId: current.project_id,
    trackId: current.track_id,
    sceneId: current.scene_id,
    sourceAssetId: current.source_asset_id,
    label: current.label,
    textContent: current.text_content,
    startTime: atTime,
    duration: current.duration - offset,
    trimIn: current.trim_in + source * share,
    trimOut: current.trim_out,
  });
  // The right half inherits the look/sound settings of the original clip
  // (createClip starts from defaults), with keyframes re-mapped above.
  const rightUpdated = updateClip(right.id, {
    pos_x: current.pos_x, pos_y: current.pos_y, scale: current.scale, rotation: current.rotation,
    opacity: current.opacity, volume: current.volume, speed: speedOf(halves?.rightSpeed ?? 1),
    animation: ["fade-in", "slide-up", "slide-down", "slide-left", "slide-right"].includes(current.animation) ? "none" : current.animation,
    fade_out: current.fade_out, fx_json: halves?.right ?? current.fx_json,
    sub_font_size: current.sub_font_size, sub_color: current.sub_color, sub_font_family: current.sub_font_family,
    brightness: current.brightness, contrast: current.contrast, saturation: current.saturation,
    temperature: current.temperature, reverse: current.reverse, bg_blur: current.bg_blur,
    normalize: current.normalize, denoise: current.denoise, flip: current.flip,
    fx_effect: current.fx_effect, speed_mode: current.speed_mode, voice_fx: current.voice_fx,
    eq_preset: current.eq_preset, freeze: current.freeze,
    duck: current.duck, volume_from: current.volume_from, volume_to: current.volume_to,
    blend_mode: current.blend_mode, sub_stroke_width: current.sub_stroke_width, sub_stroke_color: current.sub_stroke_color,
    ...(kfMid.scale != null ? { kf_scale_from: kfMid.scale, kf_scale_to: current.kf_scale_to } : {}),
    ...(kfMid.x != null ? { kf_x_from: kfMid.x, kf_x_to: current.kf_x_to } : {}),
    ...(kfMid.y != null ? { kf_y_from: kfMid.y, kf_y_to: current.kf_y_to } : {}),
  });
  return { left, right: rightUpdated ?? right };
}

export function deleteClip(clipId: string): TimelineClipRecord | undefined {
  const current = getClip(clipId);
  if (!current) return undefined;
  db.prepare("DELETE FROM timeline_clips WHERE id = ?").run(clipId);
  mirrorDelete("timeline_clips", { id: clipId });
  return current;
}

export function deleteClipsForAsset(assetId: string) {
  db.prepare("DELETE FROM timeline_clips WHERE source_asset_id = ?").run(assetId);
  mirrorDelete("timeline_clips", { source_asset_id: assetId });
}

export function updateProject(projectId: string, data: Partial<Pick<ProjectRecord, "title" | "topic" | "status" | "voice_id" | "voice_name" | "voice_speed" | "voice_pitch" | "voice_volume" | "voice_2_id" | "voice_2_name" | "aspect_ratio" | "target_duration_sec" | "output_path" | "error_message" | "thumbnail_path">>) {
  const current = getProject(projectId);
  if (!current) return;
  // voice_2_id/voice_2_name use "key present in data" rather than "??" so a
  // caller can explicitly pass null to clear them (switching a project back
  // to single-voice mode) — "??" would treat an explicit null the same as
  // "not provided" and silently keep the old value instead of clearing it.
  const voice2Id = "voice_2_id" in data ? data.voice_2_id ?? null : current.voice_2_id;
  const voice2Name = "voice_2_name" in data ? data.voice_2_name ?? null : current.voice_2_name;
  db.prepare(`
    UPDATE projects
    SET title = ?, topic = ?, status = ?, voice_id = ?, voice_name = ?, voice_speed = ?, voice_pitch = ?, voice_volume = ?, voice_2_id = ?, voice_2_name = ?, aspect_ratio = ?, target_duration_sec = ?, output_path = ?, error_message = ?, thumbnail_path = ?, updated_at = ?
    WHERE id = ?
  `).run(
    data.title ?? current.title,
    data.topic ?? current.topic,
    data.status ?? current.status,
    data.voice_id ?? current.voice_id,
    data.voice_name ?? current.voice_name,
    data.voice_speed ?? current.voice_speed,
    data.voice_pitch ?? current.voice_pitch,
    data.voice_volume ?? current.voice_volume,
    voice2Id,
    voice2Name,
    data.aspect_ratio ?? current.aspect_ratio,
    data.target_duration_sec ?? current.target_duration_sec,
    data.output_path ?? current.output_path,
    data.error_message ?? current.error_message,
    data.thumbnail_path ?? current.thumbnail_path,
    nowIso(),
    projectId,
  );
  const updated = getProject(projectId);
  if (updated) mirrorUpsert("projects", updated as unknown as DbRow, "id");
}

/** Deletes a project and every row that references it. Returns the assets
 *  that existed (so the caller can best-effort clean up their physical
 *  files — R2 objects and/or local disk — same as deleteAsset does for a
 *  single asset, just for the whole project's worth at once). SQLite here
 *  never runs with PRAGMA foreign_keys on, so child-table order doesn't
 *  matter for correctness, but deleting children first keeps the mirror
 *  writes tidy or an error mid-way. */
export function deleteProject(projectId: string): AssetRecord[] {
  const assets = listAssets(projectId);
  db.prepare("DELETE FROM timeline_clips WHERE project_id = ?").run(projectId);
  db.prepare("DELETE FROM timeline_tracks WHERE project_id = ?").run(projectId);
  db.prepare("DELETE FROM scenes WHERE project_id = ?").run(projectId);
  db.prepare("DELETE FROM assets WHERE project_id = ?").run(projectId);
  db.prepare("DELETE FROM render_jobs WHERE project_id = ?").run(projectId);
  db.prepare("DELETE FROM projects WHERE id = ?").run(projectId);
  mirrorDelete("timeline_clips", { project_id: projectId });
  mirrorDelete("timeline_tracks", { project_id: projectId });
  mirrorDelete("scenes", { project_id: projectId });
  mirrorDelete("assets", { project_id: projectId });
  mirrorDelete("render_jobs", { project_id: projectId });
  mirrorDelete("projects", { id: projectId });
  for (const lang of Object.keys(SUBTITLE_LANGS)) for (const store of [projectId, voiceStore(projectId)]) void deleteSiteSetting(subtitleKey(store, lang)).catch(() => {});
  return assets;
}

export function updateRenderJob(jobId: string, data: Partial<Omit<RenderJobRecord, "id" | "project_id" | "created_at" | "updated_at">>) {
  const current = getRenderJob(jobId);
  if (!current) return;
  // video_path uses "key present in data" rather than "??" so a caller can
  // explicitly pass null to clear it (deleting just the exported video to
  // free storage while keeping the render job's history/cache intact) —
  // "??" would treat an explicit null the same as "not provided" and
  // silently keep the old path instead of clearing it.
  const videoPath = "video_path" in data ? data.video_path ?? null : current.video_path;
  db.prepare(`
    UPDATE render_jobs
    SET status = ?, progress = ?, current_step = ?, output_dir = ?, script_path = ?, video_path = ?, audio_path = ?,
        drive_file_id = ?, drive_link = ?, local_saved = ?, trashed_at = ?, error_message = ?, started_at = ?, finished_at = ?, updated_at = ?
    WHERE id = ?
  `).run(
    data.status ?? current.status,
    data.progress ?? current.progress,
    data.current_step ?? current.current_step,
    data.output_dir ?? current.output_dir,
    data.script_path ?? current.script_path,
    videoPath,
    data.audio_path ?? current.audio_path,
    data.drive_file_id ?? current.drive_file_id,
    data.drive_link ?? current.drive_link,
    data.local_saved ?? current.local_saved,
    "trashed_at" in data ? data.trashed_at ?? null : current.trashed_at,
    data.error_message ?? current.error_message,
    data.started_at ?? current.started_at,
    data.finished_at ?? current.finished_at,
    nowIso(),
    jobId,
  );
  const updated = getRenderJob(jobId);
  if (updated) mirrorUpsert("render_jobs", updated as unknown as DbRow, "id");
  // Unified bell: render reaching a terminal state notifies once.
  // Transition-only, so progress updates / trash / local_saved writes
  // on an already-finished job never re-notify.
  const terminal = ["completed", "failed", "cancelled"];
  if (updated && terminal.includes(updated.status) && !terminal.includes(current.status)) {
    try {
      const project = db.prepare("SELECT owner_email, title FROM projects WHERE id = ?").get(updated.project_id) as { owner_email: string; title: string } | undefined;
      if (project?.owner_email) {
        createNotification({
          ownerEmail: project.owner_email,
          kind: `render_${updated.status}`,
          title: renderNoticeTitle(updated.id, updated.status),
          body: noticeBody(project.title, updated.status === "failed" ? friendlyJobError(updated.error_message) : null),
          linkPage: "project",
          linkId: updated.project_id,
          dedupeKey: `render:${updated.id}:${updated.status}`,
        });
      }
    } catch (error) {
      console.error("Notification create failed (render job):", error instanceof Error ? error.message : String(error));
    }
  }
}

export function createVideoGenJob(data: { projectId: string; sceneId?: string | null; clipId?: string | null; prompt: string }): VideoGenJobRecord {
  const created = nowIso();
  const job: VideoGenJobRecord = {
    id: id("veojob"),
    project_id: data.projectId,
    scene_id: data.sceneId ?? null,
    clip_id: data.clipId ?? null,
    prompt: data.prompt,
    status: "pending",
    operation_name: null,
    asset_id: null,
    error_message: null,
    created_at: created,
    updated_at: created,
  };
  db.prepare(`
    INSERT INTO video_gen_jobs
    (id, project_id, scene_id, clip_id, prompt, status, operation_name, asset_id, error_message, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    job.id, job.project_id, job.scene_id, job.clip_id, job.prompt, job.status,
    job.operation_name, job.asset_id, job.error_message, job.created_at, job.updated_at,
  );
  mirrorUpsert("video_gen_jobs", job as unknown as DbRow, "id");
  return job;
}

export function getVideoGenJob(jobId: string): VideoGenJobRecord | undefined {
  return db.prepare("SELECT * FROM video_gen_jobs WHERE id = ?").get(jobId) as VideoGenJobRecord | undefined;
}

export function updateVideoGenJob(jobId: string, data: Partial<Omit<VideoGenJobRecord, "id" | "project_id" | "created_at" | "updated_at">>): VideoGenJobRecord | undefined {
  const current = getVideoGenJob(jobId);
  if (!current) return undefined;
  db.prepare(`
    UPDATE video_gen_jobs
    SET scene_id = ?, clip_id = ?, prompt = ?, status = ?, operation_name = ?, asset_id = ?, error_message = ?, updated_at = ?
    WHERE id = ?
  `).run(
    data.scene_id ?? current.scene_id,
    data.clip_id ?? current.clip_id,
    data.prompt ?? current.prompt,
    data.status ?? current.status,
    "operation_name" in data ? data.operation_name ?? null : current.operation_name,
    "asset_id" in data ? data.asset_id ?? null : current.asset_id,
    "error_message" in data ? data.error_message ?? null : current.error_message,
    nowIso(),
    jobId,
  );
  const updated = getVideoGenJob(jobId);
  if (updated) mirrorUpsert("video_gen_jobs", updated as unknown as DbRow, "id");
  return updated;
}

export function getUser(email: string): UserRecord | undefined {
  return db.prepare("SELECT * FROM users WHERE email = ?").get(email) as UserRecord | undefined;
}

export function upsertUser(data: { email: string; name: string; picture?: string | null; provider: string }): UserRecord {
  const existing = db.prepare("SELECT * FROM users WHERE email = ?").get(data.email) as UserRecord | undefined;
  const timestamp = nowIso();
  if (existing) {
    db.prepare("UPDATE users SET name = ?, picture = ?, provider = ?, updated_at = ? WHERE email = ?").run(
      data.name,
      // Never overwrite a real avatar with empty/null (local logins
      // carry no picture; the Google avatar must survive them).
      data.picture || existing.picture || null,
      data.provider,
      timestamp,
      data.email,
    );
  } else {
    db.prepare("INSERT INTO users (email, name, picture, provider, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)").run(
      data.email,
      data.name,
      data.picture ?? null,
      data.provider,
      timestamp,
      timestamp,
    );
  }
  const user = db.prepare("SELECT * FROM users WHERE email = ?").get(data.email) as UserRecord;
  mirrorUpsert("users", user as unknown as DbRow, "email");
  return user;
}

/** Stores the Google OAuth refresh token captured at login — used only for
 *  the Drive storage feature (scope drive.file). Kept on the user row so it
 *  follows the same SQLite<->Postgres mirror as the rest of the account. */
export function setGoogleRefreshToken(email: string, refreshToken: string): void {
  db.prepare("UPDATE users SET google_refresh_token = ?, updated_at = ? WHERE email = ?").run(refreshToken, nowIso(), email);
  const user = db.prepare("SELECT * FROM users WHERE email = ?").get(email) as UserRecord | undefined;
  if (user) mirrorUpsert("users", user as unknown as DbRow, "email");
}

export function getGoogleRefreshToken(email: string): string | null {
  const row = db.prepare("SELECT google_refresh_token FROM users WHERE email = ?").get(email) as { google_refresh_token?: string | null } | undefined;
  return row?.google_refresh_token ?? null;
}

/** Live variant of getGoogleRefreshToken. The local SQLite copy is only a
 * mirror: on a fresh server process it is refilled from Postgres by a boot
 * pull that deliberately does NOT block HTTP startup, and a mirror write
 * can also have failed silently — in both windows a Drive action would
 * wrongly report "not connected" for an account that did connect. On a
 * local miss this reads the token straight from Postgres and restores the
 * local copy, so the Drive feature self-heals across redeploys. */
export async function getGoogleRefreshTokenLive(email: string): Promise<string | null> {
  const local = getGoogleRefreshToken(email);
  if (local) return local;
  const pool = pgPool;
  if (!pool) return null;
  try {
    const result = await pool.query("SELECT google_refresh_token FROM users WHERE email = $1", [email]);
    const token = (result.rows[0]?.google_refresh_token as string | null | undefined) ?? null;
    if (token) {
      db.prepare("UPDATE users SET google_refresh_token = ? WHERE email = ?").run(token, email);
    }
    return token;
  } catch {
    return null;
  }
}

export function createSession(email: string, ttlDays = 30, mustChangePassword = false): SessionRecord {
  const created = nowIso();
  const expires = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000).toISOString();
  const session: SessionRecord = {
    id: id("sess"),
    email,
    expires_at: expires,
    created_at: created,
    device_id: null,
    updated_at: created,
    must_change_password: mustChangePassword ? 1 : 0,
  };
  db.prepare("INSERT INTO sessions (id, email, expires_at, created_at, device_id, updated_at, must_change_password) VALUES (?, ?, ?, ?, ?, ?, ?)").run(
    session.id,
    session.email,
    session.expires_at,
    session.created_at,
    session.device_id,
    session.updated_at,
    session.must_change_password,
  );
  mirrorUpsert("sessions", session as unknown as DbRow, "id");
  return session;
}

export function clearMustChangePassword(sessionId: string) {
  const expires = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
  db.prepare("UPDATE sessions SET must_change_password = 0, expires_at = ?, updated_at = ? WHERE id = ?").run(expires, nowIso(), sessionId);
  const row = db.prepare("SELECT * FROM sessions WHERE id = ?").get(sessionId) as SessionRecord | undefined;
  if (row) mirrorUpsert("sessions", row as unknown as DbRow, "id");
}

export interface LocalAuthRecord {
  email: string;
  display_name: string;
  password_hash: string | null;
  totp_secret: string | null;
  created_at: string;
  updated_at: string;
}

export function getLocalAuth(email: string): LocalAuthRecord | undefined {
  return db.prepare("SELECT * FROM local_auth WHERE email = ?").get(email) as LocalAuthRecord | undefined;
}

/** Account-picker metadata for SPECIFIC emails only — the ones this
 *  device/browser remembers having logged in (frontend localStorage
 *  `avs_known_accounts`). Never enumerate every user in the DB to the
 *  unauthenticated login screen: the picker must show only accounts
 *  that have logged in on THIS device, persisting across logout.
 *  Returns login-method flags + display info, minus the actual secrets. */
export function listLocalAuthAccounts(emails: string[]): Array<{ email: string; display_name: string; has_password: boolean; has_totp: boolean; picture: string | null }> {
  const wanted = [...new Set(emails.map((e) => e.trim().toLowerCase()).filter(Boolean))].slice(0, 10);
  if (!wanted.length) return [];
  const placeholders = wanted.map(() => "?").join(", ");
  const rows = db.prepare(`
    SELECT COALESCE(local_auth.email, users.email) AS email,
           COALESCE(local_auth.display_name, users.name) AS display_name,
           local_auth.password_hash, local_auth.totp_secret, users.picture
    FROM users
    LEFT JOIN local_auth ON local_auth.email = users.email
    WHERE users.email IN (${placeholders})
    UNION
    SELECT local_auth.email, local_auth.display_name,
           local_auth.password_hash, local_auth.totp_secret, NULL
    FROM local_auth
    LEFT JOIN users ON users.email = local_auth.email
    WHERE users.email IS NULL AND local_auth.email IN (${placeholders})
  `).all(...wanted, ...wanted) as Array<{ email: string; display_name: string; password_hash: string | null; totp_secret: string | null; picture: string | null }>;
  const byEmail = new Map(rows.map((r) => [r.email.toLowerCase(), r]));
  // Preserve the device's remembered order (most recent first).
  return wanted.flatMap((email) => {
    const r = byEmail.get(email);
    return r ? [{
      email: r.email,
      display_name: r.display_name,
      has_password: Boolean(r.password_hash),
      has_totp: Boolean(r.totp_secret),
      picture: r.picture,
    }] : [];
  });
}

function upsertLocalAuth(email: string, displayName: string, patch: { password_hash?: string | null; totp_secret?: string | null }): LocalAuthRecord {
  const existing = getLocalAuth(email);
  const timestamp = nowIso();
  if (existing) {
    db.prepare(`
      UPDATE local_auth
      SET display_name = ?, password_hash = COALESCE(?, password_hash), totp_secret = COALESCE(?, totp_secret), updated_at = ?
      WHERE email = ?
    `).run(displayName, patch.password_hash ?? null, patch.totp_secret ?? null, timestamp, email);
  } else {
    db.prepare(`
      INSERT INTO local_auth (email, display_name, password_hash, totp_secret, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(email, displayName, patch.password_hash ?? null, patch.totp_secret ?? null, timestamp, timestamp);
  }
  const record = getLocalAuth(email)!;
  mirrorUpsert("local_auth", record as unknown as DbRow, "email");
  return record;
}

export function setLocalAuthPassword(email: string, displayName: string, passwordHash: string): LocalAuthRecord {
  return upsertLocalAuth(email, displayName, { password_hash: passwordHash });
}

export function setLocalAuthTotp(email: string, displayName: string, totpSecret: string): LocalAuthRecord {
  return upsertLocalAuth(email, displayName, { totp_secret: totpSecret });
}

/** Removes a login entry from the account picker — only the password/TOTP
 *  credential row, not the user's actual projects/products (those stay
 *  under `users`/`projects` etc., untouched, matched by owner_email; the
 *  account can be re-added later with a fresh password or QR code and will
 *  see the same data again). */
export function deleteLocalAuth(email: string): boolean {
  const result = db.prepare("DELETE FROM local_auth WHERE email = ?").run(email);
  if ((result.changes ?? 0) > 0) mirrorDelete("local_auth", { email });
  return (result.changes ?? 0) > 0;
}

export interface LoginEmailCodeRecord { email: string; code_hash: string; expires_at: string; attempts: number; last_sent_at: string; created_at: string; updated_at: string | null; purpose?: string; }
export function getLoginEmailCode(email: string): LoginEmailCodeRecord | undefined {
  return db.prepare("SELECT * FROM login_email_codes WHERE email = ?").get(email) as LoginEmailCodeRecord | undefined;
}
export function saveLoginEmailCode(email: string, codeHash: string, expiresAt: string, purpose = "login") {
  const ts = nowIso();
  db.prepare(`INSERT INTO login_email_codes (email, code_hash, expires_at, attempts, last_sent_at, created_at, updated_at, purpose) VALUES (?, ?, ?, 0, ?, ?, ?, ?)
    ON CONFLICT(email) DO UPDATE SET code_hash=excluded.code_hash, expires_at=excluded.expires_at, attempts=0, last_sent_at=excluded.last_sent_at, updated_at=excluded.updated_at, purpose=excluded.purpose`).run(email, codeHash, expiresAt, ts, ts, ts, purpose);
  const record = getLoginEmailCode(email);
  if (record) mirrorUpsert("login_email_codes", record as unknown as DbRow, "email");
}
export function bumpLoginEmailCodeAttempts(email: string) {
  db.prepare("UPDATE login_email_codes SET attempts = attempts + 1, updated_at = ? WHERE email = ?").run(nowIso(), email);
  const record = getLoginEmailCode(email);
  if (record) mirrorUpsert("login_email_codes", record as unknown as DbRow, "email");
}
export function deleteLoginEmailCode(email: string) {
  const result = db.prepare("DELETE FROM login_email_codes WHERE email = ?").run(email);
  if ((result.changes ?? 0) > 0) mirrorDelete("login_email_codes", { email });
}

export function getSession(sessionId: string): (SessionRecord & { name: string; picture: string | null }) | undefined {
  const session = db.prepare(`
    SELECT sessions.*, users.name, users.picture
    FROM sessions
    JOIN users ON users.email = sessions.email
    WHERE sessions.id = ? AND sessions.expires_at > ?
  `).get(sessionId, nowIso()) as (SessionRecord & { name: string; picture: string | null }) | undefined;
  if (!session) return undefined;
  // Remote logout: a session bound to a revoked device dies here.
  // The revoked_at mark merges into this backend via the devices
  // bridge merge, so an exe that never saw the session deletion
  // still logs out on its next request after reconnecting. A
  // session created AFTER the revoke stamp is a fresh login on
  // that machine and stays valid (register reactivates the row).
  if (session.device_id) {
    const device = db.prepare("SELECT revoked_at FROM devices WHERE id = ? AND owner_email = ?")
      .get(session.device_id, session.email) as { revoked_at: string | null } | undefined;
    if (device?.revoked_at && session.created_at <= device.revoked_at) {
      deleteSession(session.id);
      return undefined;
    }
  }
  return session;
}

export function deleteSession(sessionId: string) {
  db.prepare("DELETE FROM sessions WHERE id = ?").run(sessionId);
  // Tombstone so the incremental merge cannot resurrect a logged-out
  // session on another backend from its Neon copy.
  mirrorDelete("sessions", { id: sessionId });
}

interface DeviceTokenRow { token: string; email: string; device_id: string | null; created_at: string; updated_at: string | null }

function deleteDeviceTokenRows(tokens: string[]): void {
  for (const token of tokens) {
    db.prepare("DELETE FROM device_tokens WHERE token = ?").run(token);
    mirrorDelete("device_tokens", { token });
  }
}

/**
 * ONE fixed device token per (account, machine), reused on every
 * re-provision/handshake instead of minting a new row each time (the
 * table used to grow by one row per connect, forever, on Neon).
 *
 * - deviceId is the exe's stable machine id (exe-<hash>); the unique
 *   index on (email, device_id) enforces one row per machine.
 * - currentTokenFingerprint is sha256 of the token the exe already
 *   holds in .env.local (never the token itself): a legacy row minted
 *   before device_id existed is ADOPTED (bound to this machine, same
 *   token value) instead of orphaned. Legacy rows belonging to other
 *   machines are left alone until those machines re-provision and
 *   adopt theirs — deleting them blind would cut off a machine that
 *   is still using its token for config sync / push.
 * - Duplicate bound rows (should not exist; index + this cleanup) are
 *   pruned keeping the newest.
 * - A token issued at/before the machine's remote-logout stamp is
 *   dead: it is deleted and replaced once, here, during the
 *   authenticated handshake. Revoke itself also deletes the row.
 */
export function getOrCreateDeviceToken(email: string, deviceId?: string | null, currentTokenFingerprint?: string | null): string {
  const cleanDeviceId = typeof deviceId === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(deviceId.trim()) ? deviceId.trim() : null;
  const fingerprint = typeof currentTokenFingerprint === "string" && /^[a-f0-9]{64}$/i.test(currentTokenFingerprint.trim())
    ? currentTokenFingerprint.trim().toLowerCase() : null;
  const revokedAt = cleanDeviceId ? getDevice(email, cleanDeviceId)?.revoked_at ?? null : null;
  const now = nowIso();

  if (cleanDeviceId) {
    const bound = db.prepare(
      "SELECT * FROM device_tokens WHERE email = ? AND device_id = ? ORDER BY created_at DESC",
    ).all(email, cleanDeviceId) as DeviceTokenRow[];
    if (bound.length) {
      const [keep, ...dupes] = bound;
      if (dupes.length) deleteDeviceTokenRows(dupes.map((r) => r.token));
      if (!revokedAt || keep.created_at > revokedAt) {
        db.prepare("UPDATE device_tokens SET updated_at = ? WHERE token = ?").run(now, keep.token);
        mirrorUpsert("device_tokens", { ...keep, updated_at: now } as unknown as DbRow, "token");
        return keep.token;
      }
      deleteDeviceTokenRows([keep.token]);
    }
  }

  if (fingerprint) {
    const legacy = db.prepare(
      "SELECT * FROM device_tokens WHERE email = ? AND device_id IS NULL ORDER BY created_at DESC",
    ).all(email) as DeviceTokenRow[];
    const match = legacy.find((r) => createHash("sha256").update(r.token).digest("hex") === fingerprint);
    if (match) {
      if (revokedAt && match.created_at <= revokedAt) {
        deleteDeviceTokenRows([match.token]);
      } else if (cleanDeviceId) {
        db.prepare("UPDATE device_tokens SET device_id = ?, updated_at = ? WHERE token = ?").run(cleanDeviceId, now, match.token);
        mirrorUpsert("device_tokens", { ...match, device_id: cleanDeviceId, updated_at: now } as unknown as DbRow, "token");
        return match.token;
      } else {
        return match.token;
      }
    }
  }

  // Grants full config/secret access on presentation alone (no session/
  // password check) — needs real cryptographic strength, unlike the
  // Date.now()+Math.random() id() helper used for ordinary record ids.
  const token = randomBytes(32).toString("hex");
  db.prepare("INSERT INTO device_tokens (token, email, device_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)")
    .run(token, email, cleanDeviceId, now, now);
  mirrorUpsert("device_tokens", { token, email, device_id: cleanDeviceId, created_at: now, updated_at: now } as unknown as DbRow, "token");
  return token;
}

export function getDeviceTokenEmail(token: string): string | undefined {
  const row = db.prepare("SELECT * FROM device_tokens WHERE token = ?").get(token) as DeviceTokenRow | undefined;
  if (!row) return undefined;
  // Belt-and-braces with revokeDevice's delete: a token bound to a
  // machine that was remotely logged out after it was issued is dead
  // even if the delete has not merged to this backend yet. A token
  // minted after the stamp (fresh authenticated handshake) is valid.
  if (row.device_id) {
    const revokedAt = getDevice(row.email, row.device_id)?.revoked_at ?? null;
    if (revokedAt && row.created_at <= revokedAt) return undefined;
  }
  return row.email;
}

export function getStats(ownerEmail: string) {
  const projectRows = db.prepare(`
    SELECT
      COUNT(*) AS total,
      SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed,
      SUM(CASE WHEN status IN ('generating_script', 'rendering') THEN 1 ELSE 0 END) AS rendering
    FROM projects
    WHERE ${NOT_TRASHED} AND owner_email = ?
  `).get(ownerEmail) as { total: number; completed: number | null; rendering: number | null };
  const exportRows = db.prepare(`
    SELECT COUNT(*) AS exports
    FROM render_jobs
    JOIN projects ON projects.id = render_jobs.project_id
    WHERE ${NOT_TRASHED} AND projects.owner_email = ? AND render_jobs.status = 'completed'
  `).get(ownerEmail) as { exports: number };
  const assetRows = db.prepare(`
    SELECT COALESCE(SUM(file_size), 0) AS asset_bytes
    FROM assets
    JOIN projects ON projects.id = assets.project_id
    WHERE ${NOT_TRASHED} AND projects.owner_email = ?
  `).get(ownerEmail) as { asset_bytes: number };

  const now = Date.now();
  const oneDayMs = 24 * 60 * 60 * 1000;
  // Calendar weeks, Monday 00:00 Vietnam time (UTC+7, no daylight saving).
  const vnOffsetMs = 7 * 60 * 60 * 1000;
  const vnDay = Math.floor((now + vnOffsetMs) / oneDayMs);
  const mondayMs = (vnDay - ((vnDay + 3) % 7)) * oneDayMs - vnOffsetMs;
  const thisMonday = new Date(mondayMs).toISOString();
  const lastMonday = new Date(mondayMs - 7 * oneDayMs).toISOString();
  const trendRows = db.prepare(`
    SELECT
      SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS this_week,
      SUM(CASE WHEN created_at >= ? AND created_at < ? THEN 1 ELSE 0 END) AS last_week
    FROM projects
    WHERE ${NOT_TRASHED} AND owner_email = ?
  `).get(thisMonday, lastMonday, thisMonday, ownerEmail) as { this_week: number | null; last_week: number | null };
  const thisWeek = trendRows.this_week ?? 0;
  const lastWeek = trendRows.last_week ?? 0;
  const weeklyTrendPercent = lastWeek > 0
    ? Math.round(((thisWeek - lastWeek) / lastWeek) * 1000) / 10
    : thisWeek > 0
      ? 100
      : 0;

  const jobOutcomeRows = db.prepare(`
    SELECT
      SUM(CASE WHEN render_jobs.status = 'completed' THEN 1 ELSE 0 END) AS completed,
      SUM(CASE WHEN render_jobs.status IN ('completed', 'failed', 'cancelled') THEN 1 ELSE 0 END) AS finished
    FROM render_jobs
    JOIN projects ON projects.id = render_jobs.project_id
    WHERE ${NOT_TRASHED} AND projects.owner_email = ?
  `).get(ownerEmail) as { completed: number | null; finished: number | null };
  const finishedJobs = jobOutcomeRows.finished ?? 0;
  const completionRate = finishedJobs > 0 ? Math.round(((jobOutcomeRows.completed ?? 0) / finishedJobs) * 1000) / 10 : null;

  // Ngày theo giờ Việt Nam, đếm mọi dự án theo ngày tạo (xong hay dở đều tính).
  const vnKey = (offset: number) => new Date((vnDay - offset) * oneDayMs).toISOString().slice(0, 10);
  const dailyRows = db.prepare(`
    SELECT date(created_at, '+7 hours') AS day, COUNT(*) AS count
    FROM projects
    WHERE ${NOT_TRASHED} AND owner_email = ? AND created_at >= ?
    GROUP BY day
  `).all(ownerEmail, new Date((vnDay - 6) * oneDayMs - vnOffsetMs).toISOString()) as Array<{ day: string; count: number }>;
  const dailyMap = new Map(dailyRows.map((row) => [row.day, row.count]));
  const dailyProjectCounts = Array.from({ length: 7 }, (_, i) => {
    const key = vnKey(6 - i);
    return { day: key, count: dailyMap.get(key) ?? 0 };
  });

  return {
    totalVideos: projectRows.total ?? 0,
    completedVideos: projectRows.completed ?? 0,
    renderingVideos: projectRows.rendering ?? 0,
    exports: exportRows.exports ?? 0,
    assetBytes: assetRows.asset_bytes ?? 0,
    weeklyTrend: { thisWeek, lastWeek, percent: weeklyTrendPercent },
    completionRate,
    dailyProjectCounts,
  };
}

export function isUserFile(ownerEmail: string, filePath: string): boolean {
  // Muse chat attachments live under the owner's own prefix
  // (R2: <owner-seg>/chat/...; local: storage/chat/<owner-seg>/...).
  const ownerSeg = ownerEmail.replace("@", "_at_").replace(/[/\\?%*:|"<>]/g, "-").replace(/\s+/g, "-");
  if (filePath.startsWith("r2://") && filePath.split("/")[3] === ownerSeg) return true;
  if (filePath.replace(/\\/g, "/").includes(`/chat/${ownerSeg}/`)) return true;
  const asset = db.prepare(`
    SELECT assets.id
    FROM assets
    JOIN projects ON projects.id = assets.project_id
    WHERE projects.owner_email = ? AND assets.file_path = ?
    LIMIT 1
  `).get(ownerEmail, filePath);
  if (asset) return true;

  const job = db.prepare(`
    SELECT render_jobs.id
    FROM render_jobs
    JOIN projects ON projects.id = render_jobs.project_id
    WHERE projects.owner_email = ?
      AND (
        render_jobs.video_path = ?
        OR render_jobs.audio_path = ?
        OR render_jobs.script_path = ?
        OR (? LIKE render_jobs.output_dir || '%')
      )
    LIMIT 1
  `).get(ownerEmail, filePath, filePath, filePath, filePath);
  if (job) return true;

  const project = db.prepare(`
    SELECT id FROM projects WHERE owner_email = ? AND (output_path = ? OR thumbnail_path = ?)
    LIMIT 1
  `).get(ownerEmail, filePath, filePath);
  return Boolean(project);
}

export function listUserStoragePaths(ownerEmail: string): string[] {
  const assetRows = db.prepare(`
    SELECT assets.file_path AS path
    FROM assets
    JOIN projects ON projects.id = assets.project_id
    WHERE projects.owner_email = ?
  `).all(ownerEmail) as Array<{ path: string }>;
  const jobRows = db.prepare(`
    SELECT render_jobs.output_dir AS path
    FROM render_jobs
    JOIN projects ON projects.id = render_jobs.project_id
    WHERE projects.owner_email = ? AND render_jobs.output_dir IS NOT NULL
  `).all(ownerEmail) as Array<{ path: string }>;
  return [...assetRows, ...jobRows].map((row) => row.path).filter(Boolean);
}

/** Settings fields merged per-field (2026-12-09). Principle chốt by
 *  Khieme: config cố định theo lịch (channel_auto_*) only changes when
 *  edited directly in its own section — saving theme/sound/etc. on any
 *  machine must never affect it. Every field carries its own stamp in
 *  field_stamps_json; merge (up and down) picks the newer stamp per
 *  field. Legacy rows without stamps fall back to row updated_at. */
/** Fixed-config registry (chốt Khieme 2026-12-09): every settings field
 *  is declared in exactly one group so future commits never guess.
 *  - "fixed-schedule": lịch trình cố định — only changes when edited
 *    directly in its own section (đổi giờ / thêm / xóa / bật-tắt).
 *  - "fixed-account": config cố định theo tài khoản — only changes when
 *    the owner edits it; unrelated saves must never wipe it.
 *  - "transient": trạng thái tạm — may be overwritten freely by sync.
 *  Every group merges per-field by edit stamp (mergeUserSettingsFields);
 *  the newer row never wins as a whole. */
const SETTINGS_FIELD_GROUPS = {
  fixedSchedule: ["channel_auto_fetch", "channel_auto_time", "channel_auto_config"],
  fixedAccount: [
    "storage_quota_bytes", "credits", "default_language", "default_ratio", "default_quality",
    "theme", "ui_scale", "storage_mode", "save_root", "nav_config", "nav_visible_count",
    "speech_normalize", "notif_sound", "product_rules", "story_rules", "theme_colors", "client_prefs", "channel_links", "voice_default", "subtitle_plan", "agent_hours", "ui_look", "image_style", "scene_motion",
  ],
  transient: ["client_saved_at", "channel_auto_last_run", "channel_auto_runs"],
} as const;
const USER_SETTINGS_FIELDS = [
  ...SETTINGS_FIELD_GROUPS.fixedSchedule,
  ...SETTINGS_FIELD_GROUPS.fixedAccount,
  ...SETTINGS_FIELD_GROUPS.transient,
] as const;
function parseFieldStamps(row: Record<string, unknown>): Record<string, string> {
  try {
    const raw = row.field_stamps_json;
    if (typeof raw === "string" && raw) { const o = JSON.parse(raw) as Record<string, unknown>; const out: Record<string, string> = {}; for (const [k, v] of Object.entries(o)) if (typeof v === "string") out[k] = v; return out; }
  } catch { /* corrupted stamps -> legacy fallback */ }
  return {};
}
/** Per-field rule, same for every group: a field only changes through a
 *  direct edit, and every direct edit stamps that field
 *  (updateUserSettings). So: newer stamp wins; a stamped value always
 *  beats an unstamped one; with no stamp on either side Neon (the shared
 *  copy) wins. The row's updated_at never decides a field: a blank row
 *  created after a server restart is "newer" than everything and used to
 *  wipe the saved 07:00/22:00 schedule that way (2026-12-15). */
function mergeUserSettingsFields(local: Record<string, unknown>, neon: Record<string, unknown>): Record<string, unknown> {
  const localStamps = parseFieldStamps(local);
  const neonStamps = parseFieldStamps(neon);
  const merged: Record<string, unknown> = { ...local };
  const stamps: Record<string, string> = { ...localStamps };
  for (const field of USER_SETTINGS_FIELDS) {
    if (!(field in neon)) continue;
    const ls = localStamps[field] ?? "";
    const ns = neonStamps[field] ?? "";
    if (field === "client_prefs") { // gói nhiều mục: gộp từng mục, không bên nào thay cả gói
      merged[field] = mergeClientPrefs(local[field] as string | null, neon[field] as string | null);
      if (ns > ls) stamps[field] = ns;
      continue;
    }
    if (ls > ns) continue;
    merged[field] = neon[field];
    if (ns) stamps[field] = ns;
  }
  merged.field_stamps_json = JSON.stringify(stamps);
  merged.updated_at = normalizeStamp(neon.updated_at) > normalizeStamp(local.updated_at) ? neon.updated_at : local.updated_at;
  merged.created_at = neon.created_at ?? local.created_at;
  merged.email = local.email ?? neon.email;
  return merged;
}
/** Mirror user_settings up per-field: read the current Neon row and
 *  merge, so a stale local row can never clobber fields another machine
 *  edited directly (the lost TikTok 07:00/22:00 schedule). */
const settingsMirrorRetry = new Map<string, NodeJS.Timeout>();
function mirrorUserSettings(updated: UserSettingsRecord) {
  const row = updated as unknown as DbRow;
  if (!pgPool) return;
  void (async () => {
    try {
      const res = await pgPool.query("SELECT * FROM user_settings WHERE email = $1", [updated.email]);
      const remote = res.rows[0] as Record<string, unknown> | undefined;
      const merged = remote ? mergeUserSettingsFields(row as Record<string, unknown>, remote) : row;
      mirrorUpsert("user_settings", merged as DbRow, "email");
    } catch (e) {
      // Never push the whole row blind: that would overwrite fields other
      // machines edited. Keep the local edit and retry with the then-current row.
      console.warn("user_settings mirror failed, retrying in 60s:", e instanceof Error ? e.message : String(e));
      if (!settingsMirrorRetry.has(updated.email)) {
        const timer = setTimeout(() => {
          settingsMirrorRetry.delete(updated.email);
          mirrorUserSettings(getUserSettings(updated.email));
        }, 60_000);
        timer.unref?.();
        settingsMirrorRetry.set(updated.email, timer);
      }
    }
  })();
}

export function getUserSettings(email: string): UserSettingsRecord {
  const existing = db.prepare("SELECT * FROM user_settings WHERE email = ?").get(email) as UserSettingsRecord | undefined;
  if (existing) return existing;
  const created = nowIso();
  db.prepare(`
    INSERT INTO user_settings
    (email, storage_quota_bytes, credits, default_language, default_ratio, default_quality, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(email, 50 * 1024 * 1024 * 1024, 0, "Tiếng Việt", "9:16", "1080p", created, created);
  const settings = db.prepare("SELECT * FROM user_settings WHERE email = ?").get(email) as UserSettingsRecord;
  // Do NOT mirror a freshly-created default row: on a new exe install
  // local defaults (dark theme, no colors) would clobber the account's
  // real settings in Postgres before the first merge pulls them down.
  return settings;
}

export function updateUserSettings(
  email: string,
  data: Partial<Pick<UserSettingsRecord, "storage_quota_bytes" | "credits" | "default_language" | "default_ratio" | "default_quality" | "theme" | "ui_scale" | "storage_mode" | "save_root" | "nav_config" | "nav_visible_count" | "client_saved_at" | "speech_normalize" | "notif_sound" | "channel_auto_fetch" | "channel_auto_time" | "channel_auto_last_run" | "channel_auto_config" | "channel_auto_runs" | "product_rules" | "story_rules" | "theme_colors" | "client_prefs" | "channel_links" | "voice_default" | "subtitle_plan" | "agent_hours" | "ui_look" | "image_style" | "scene_motion">>,
): UserSettingsRecord {
  const current = getUserSettings(email);
  const stamps = parseFieldStamps(current as unknown as Record<string, unknown>);
  const stampNow = nowIso();
  for (const field of USER_SETTINGS_FIELDS) {
    if (field in data && (data as Record<string, unknown>)[field] !== undefined &&
        String((data as Record<string, unknown>)[field] ?? "") !== String((current as unknown as Record<string, unknown>)[field] ?? "")) {
      stamps[field] = stampNow;
    }
  }
  db.prepare(`
    UPDATE user_settings
    SET storage_quota_bytes = ?, credits = ?, default_language = ?, default_ratio = ?, default_quality = ?, theme = ?, ui_scale = ?, storage_mode = ?, save_root = ?, nav_config = ?, nav_visible_count = ?, client_saved_at = ?, speech_normalize = ?, notif_sound = ?, channel_auto_fetch = ?, channel_auto_time = ?, channel_auto_last_run = ?, channel_auto_config = ?, channel_auto_runs = ?, product_rules = ?, story_rules = ?, theme_colors = ?, client_prefs = ?, channel_links = ?, voice_default = ?, subtitle_plan = ?, agent_hours = ?, ui_look = ?, image_style = ?, scene_motion = ?, field_stamps_json = ?, updated_at = ?
    WHERE email = ?
  `).run(
    data.storage_quota_bytes ?? current.storage_quota_bytes,
    data.credits ?? current.credits,
    data.default_language ?? current.default_language,
    data.default_ratio ?? current.default_ratio,
    data.default_quality ?? current.default_quality,
    data.theme ?? current.theme,
    data.ui_scale ?? current.ui_scale,
    data.storage_mode ?? current.storage_mode,
    data.save_root === undefined ? current.save_root : data.save_root,
    data.nav_config === undefined ? current.nav_config : data.nav_config,
    data.nav_visible_count === undefined ? (current.nav_visible_count ?? null) : data.nav_visible_count,
    data.client_saved_at === undefined ? (current.client_saved_at ?? null) : data.client_saved_at,
    data.speech_normalize ?? current.speech_normalize ?? 1,
    data.notif_sound ?? current.notif_sound ?? 1,
    data.channel_auto_fetch ?? current.channel_auto_fetch ?? 0,
    data.channel_auto_time ?? current.channel_auto_time ?? "07:00",
    data.channel_auto_last_run === undefined ? (current.channel_auto_last_run ?? null) : data.channel_auto_last_run,
    data.channel_auto_config === undefined ? (current.channel_auto_config ?? null) : data.channel_auto_config,
    data.channel_auto_runs === undefined ? (current.channel_auto_runs ?? null) : data.channel_auto_runs,
    data.product_rules === undefined ? current.product_rules : data.product_rules,
    data.story_rules === undefined ? (current.story_rules ?? null) : data.story_rules,
    data.theme_colors === undefined ? (current.theme_colors ?? null) : data.theme_colors,
    data.client_prefs === undefined ? (current.client_prefs ?? null) : data.client_prefs,
    data.channel_links === undefined ? (current.channel_links ?? null) : data.channel_links,
    data.voice_default === undefined ? (current.voice_default ?? null) : data.voice_default,
    data.subtitle_plan === undefined ? (current.subtitle_plan ?? null) : data.subtitle_plan,
    data.agent_hours === undefined ? (current.agent_hours ?? null) : data.agent_hours,
    data.ui_look ?? current.ui_look ?? null,
    data.image_style === undefined ? (current.image_style ?? null) : data.image_style,
    data.scene_motion === undefined ? (current.scene_motion ?? null) : data.scene_motion,
    JSON.stringify(stamps),
    nowIso(),
    email,
  );
  const updated = getUserSettings(email);
  mirrorUserSettings(updated);
  return updated;
}

/** Accounts with daily channel auto-fetch enabled (server scheduler). */
export function listChannelAutoFetchSettings(): UserSettingsRecord[] {
  return db.prepare("SELECT * FROM user_settings WHERE channel_auto_fetch = 1 OR channel_auto_config IS NOT NULL").all() as UserSettingsRecord[];
}

export { DB_PATH };
