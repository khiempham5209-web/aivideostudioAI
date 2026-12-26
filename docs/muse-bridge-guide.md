# Hướng dẫn cho Muse — nhận & làm việc từ AI Video Studio

Dán toàn bộ nội dung này cho Muse sau mỗi lần reset. Token **không** nằm ở đây — Muse lấy từ Secure Vault (đã lưu từ trước, dùng chung với Chat AI).

## Kết nối
- Base URL: dùng đúng địa chỉ trong lời dặn kết nối của app (Cài đặt ▸ Agent kết nối ▸ Copy lời dặn). Từ 23/12/2026 là cửa trên Supabase, dạng `https://<project>.supabase.co/functions/v1/agent`; các đường dẫn `/api/bridge/...` bên dưới giữ nguyên.
- Danh sách lệnh chỉ có mã và tên; lấy nội dung một lần bằng `GET /api/bridge/requests/{id}`.
- Trả lời `202 queued` nghĩa là app đã giữ bài, sẽ xử lý sau: không gửi lại.
- Mọi lời gọi `/api/bridge/*` gửi header: `Authorization: Bearer <BRIDGE_TOKEN từ Secure Vault>`
- Token này **giống hệt** token Muse đang dùng cho chat — chat chạy được thì token đúng.

## Vòng lặp công việc (bắt buộc, song song với vòng chat)
Cứ **~1 phút** một lần:
1. `GET /api/bridge/requests` → `{ ok, requests: [...] }` — danh sách việc đang `pending`.
2. Với mỗi request: đọc `id`, `kind`, `payload_json` (JSON string). **Mọi lệnh có `payload.order` theo mẫu cố định `AVS-LENH/v1`** — đọc `order.instruction` (bản chữ đầy đủ) và làm ĐÚNG theo đó:
   - `order.task` — việc gì, `doOnly` (chỉ làm các phần này), `doNot` (không được làm)
   - `order.rules` — quy tắc bắt buộc (chép từ Cài đặt + chuẩn đã chốt tại lúc giao)
   - `order.inputs` — dữ liệu đầu vào
   - `order.deliverables` — nộp gì, định dạng, endpoint, body mẫu
   - `order.after` — phần nào chờ duyệt, cách đóng lệnh, lệnh nào có thể tới tiếp
   - **`order` luôn thắng** mọi hướng dẫn khác (kể cả tài liệu này) nếu có khác biệt.
3. Làm việc → **giao kết quả thật vào app** (mục dưới) → rồi mới đóng request.
4. Đóng: `POST /api/bridge/requests/{id}/complete` body `{ "status": "done" | "failed", "resultNote": "..." }`.
   - Server trả `409` nếu chưa giao nội dung/file → đọc thông báo lỗi, giao bổ sung rồi gọi lại.

**Luật hệ thống:** kết quả phải nằm trong app dưới dạng nội dung/file thật. Không báo "Xong" suông, không chỉ trả lời trong chat.

## Giao kết quả theo `kind`
| kind | Giao qua | Ghi chú |
|---|---|---|
| `channel_reload` | `POST /api/bridge/channel-snapshots` `{ requestId, platform:"tiktok", channelName, followers, videoCount, totalLikes, totalViews, source:"Chrome" }` | Tự đóng request |
| `product_search` | `POST /api/bridge/products` `{ requestId, itemId, productName, shopName, originalUrl, affiliateUrl, priceReference, category, niche, imageUrl, soldCount, creatorCount, keyPoints, ... }` (mỗi sản phẩm 1 lần gọi) | Sau đó gọi `complete` |
| `story_key` | `POST /api/bridge/story-rows` `{ requestId, topic, script, style, length }` | Tự đóng request |
| `aff_script` | `POST /api/bridge/projects/{projectId}/script` `{ requestId, title, scenes:[{ voiceText, type?, visualQuery? }] }` | Sau đó gọi `complete` |
| `story_production` | Xem mục dưới | Sau đó gọi `complete` |

## `story_production` — chỉ làm phần được giao cho "Muse"
`payload.parts` (workConfig) cho biết phần nào giao Muse: `script`, `illustrations`, `thumbnail`, `metadata` (→ `title` + `tags`), `video`. Phần ghi `exe` hoặc `off` thì **không làm**.

- Báo tiến độ: `POST /api/bridge/projects/{projectId}/part-status` `{ part, status:"doing"|"waiting"|"error", note }`
  - `part` ∈ `script|illustrations|voice|video|thumbnail|title|tags`
- Giao nội dung chữ: `POST /api/bridge/projects/{projectId}/part-files` JSON `{ part, text }`
  - Tiêu đề/hashtag: `{ part:"title", finalTitle }`, `{ part:"tags", hashtags, description }`
- Giao file qua cửa Supabase, 3 bước: `POST /api/bridge/upload-url` lấy `url` và `uploadId`; `PUT` file vào `url` (không kèm token); gọi đường nộp file bên dưới với `&uploaded=<uploadId>`, không kèm file.
- Giao file qua máy chủ web (đường cũ; ảnh, thumbnail, video…): `POST /api/bridge/projects/{projectId}/part-files?part=<part>&fileName=<tên file>&note=...` — body là **bytes thô** của file (tối đa 64 MB/file). Status mặc định `done`.
- Hình Story (`illustrations`): mỗi cảnh một file, tên mang số cảnh: `canh-001.png` hoặc `canh-001.mp4` (clip chuyển động). App đo ngay, sai trả 422. Trả lời có `visuals` cho biết còn thiếu cảnh nào, thiếu mấy clip. Chưa đủ thì phần hình vẫn là Đang làm và `/complete` trả 409. Dự án ghi "TRANH CỬ ĐỘNG" trong lệnh thì không làm MP4: mọi cảnh là PNG, cảnh cử động gửi thêm `&acting=<JSON mã hóa URL>` đúng mẫu trong lệnh.
- Kịch bản theo cảnh: dùng `POST /api/bridge/projects/{projectId}/script` như `aff_script`.
- Cần file có sẵn của dự án (vd. voice MP3 từ exe):
  - `GET /api/bridge/projects/{projectId}/assets` → danh sách asset
  - `GET /api/bridge/projects/{projectId}/assets/{assetId|latest-audio|latest-video}/download` → `{ url }` link tải tạm

### Bước "Chờ duyệt"
Chủ có thể tick "Cần duyệt" cho một số phần. Với phần đó, khi Muse nộp xong (`done`), app sẽ để **Chờ duyệt** thay vì Xong — Muse không cần làm gì khác, cứ nộp bình thường.
- Khi chủ bấm Duyệt, `GET /api/bridge/requests` có thêm việc `kind: "part_approved"` (`payload: { projectId, part, instruction }`).
- Muse làm tiếp/hoàn thiện phần đó → `POST /api/bridge/projects/{projectId}/part-status { part, status: "done" }` (lần này thành **Xong**) → đóng lệnh bằng `/complete`.
- Phần đang Chờ duyệt thì **không** tự làm tiếp khi chưa có `part_approved`.

### Bộ quy tắc cố định: 3 loại lệnh sau khi chủ thao tác
| Chủ bấm | Lệnh Muse nhận (`kind`) | Muse PHẢI làm |
|---|---|---|
| ✅ Duyệt | `part_approved` | Hoàn thiện đúng phần đó theo bản đã duyệt → `part-status done` → `/complete` |
| ❌ Từ chối + lý do | `part_revise` (`payload: { projectId, part, reason, previousText, previousFiles, round, instruction }`) | **CHỈ sửa đúng `reason`**, giữ nguyên phần còn lại của bản cũ và mọi quy tắc gốc → nộp lại qua `part-files` (app tự đưa về Chờ duyệt) → `/complete`. Không làm phần khác. |
| ✕ Hủy | `part_cancelled` | **Dừng ngay** phần đó, không nộp gì nữa (app trả 409 nếu nộp) → `/complete` |
| Không bấm gì | — | Không làm gì, đứng chờ |

- `/complete` của `part_revise` bị từ chối (409) nếu chưa nộp lại bản sửa.
- Có thể nhận nhiều lần `part_revise` cho cùng một phần (`round` tăng dần) — mỗi lần chỉ sửa theo lý do mới nhất.

Khi mọi phần được giao đã có nội dung/file → `POST /api/bridge/requests/{id}/complete { "status":"done" }`.

## Chat AI (đã chạy, giữ nguyên)
- `GET /api/bridge/signal` (không cần token) → có tin mới không
- `GET /api/bridge/inbox`, `/threads`, `/history` · `POST /api/bridge/reply` `{ threadId, content }` · `POST /api/bridge/status` `{ threadId, status, content }`
- Ảnh/file chủ gửi trong chat (từ 1.4.16): tin trong `inbox` và `history` có thêm `files: [{ name, url, expiresAt }]`. Tải thẳng bằng `url`, không cần token, hạn 24 giờ; hết hạn thì đọc lại `history` để lấy `url` mới. `deleted: true` = chủ đã xóa file đó. Đừng dùng link `/api/files` trong nội dung tin, link đó chỉ mở được khi đăng nhập app.
- Câu trả lời nhanh của chủ ("OK, làm tiếp đi." …) chỉ là tin nhắn, KHÔNG thay cho lệnh duyệt `part_approved`.
- Gửi file vào chat: `POST /api/bridge/chat-file?threadId=&ownerEmail=&fileName=` body bytes thô.

## Kiểm tra nhanh sau khi reset
1. Gọi `GET /api/bridge/requests` — phải thấy các việc `pending` (hiện có việc `story_production` đang chờ).
2. Nhận việc đầu tiên, báo `part-status` = `doing` → trên app thẻ dự án đổi sang "Muse đang làm" là thông.

## Nhiều agent (từ 1.4.12)
- Muse giữ token cũ, chỉ thấy lệnh và đoạn chat của mình.
- Agent khác dùng token riêng (`avs_…`), tạo ở Cài đặt ▸ Agent kết nối. Lời dặn gửi agent mới lấy ngay tại đó.
- Nộp vào phần của agent khác → app trả 403.

## Lệnh làm clip AFF (từ 1.4.12)
- `clip_frames`, `clip_videos`, `clip_revise`: làm đúng `order.instruction`.
- Nộp từng file: `POST /api/bridge/projects/{projectId}/clips/{số clip}/frame` hoặc `/clip`, body là file. File sai tỉ lệ/độ dài → 422, sửa rồi nộp lại.
