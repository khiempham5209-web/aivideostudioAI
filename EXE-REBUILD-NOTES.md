# Ghi chú build lại EXE — mọi cập nhật kể từ lần build exe gần nhất

> **Mục đích:** Bản exe Windows hiện tại CHƯA được build lại, trong khi app (web + code trên `main`) đã thay đổi nhiều. File này liệt kê đầy đủ các thay đổi đó để lần build exe tiếp theo không thiếu sót. Khi build xong một bản exe mới, hãy cập nhật/xóa phần đã build trong file này.
>
> - Ngày ghi: **2026-12-05**
> - Repo: `khiempham5209-web/aivideostudioAI`, nhánh `main`
> - `desktop/version.json` hiện tại ghi version **1.1.16** (tham chiếu — các mục dưới đây là những gì đã lên `main` sau lần build exe gần nhất).

---

## 1. Hệ thống phân loại & dọn dẹp dung lượng R2 (backend + schema)

**Commit trên GitHub:** `bf7ac3e`, `7721b92`, `3f4297e`, `bb2aee2`, `d38ae93`
(tương ứng các commit local `cb2b8b2`, `99d9c13`, `1378327`, `3f4ecee`, `4687b2c`)

**Có gì mới:**

- **5 lớp lưu trữ (storage class)** — luật chơi nằm ở `src/cloud/storage-classes.ts`:
  - `project_asset` — tài sản gốc của dự án (file upload, stock tải về…): giữ, không có hạn.
  - `final_output` — video render hoàn chỉnh: giữ vĩnh viễn, **không bao giờ tự xóa**; chỉ dọn được khi người dùng đã xác nhận có bản sao lưu ở máy (local).
  - `proxy` — file xem trước: tạm, hạn 7 ngày.
  - `exchange_tmp` — file trao đổi tạm giữa desktop/web: hạn 72 giờ.
  - `draft` — sản phẩm của render job đã đóng mà không thành final: hạn 7 ngày kể từ khi job đóng.
  - File không rõ nguồn gốc mặc định rơi vào `project_asset` (lớp an toàn nhất, không bị dọn nhầm).
- **3 API mới** trong `src/api.ts`:
  - `GET /api/storage/usage` — quét toàn bộ bucket R2, báo dung lượng theo từng lớp/dự án, file mồ côi, final chưa lưu về máy.
  - `POST /api/storage/sweep` — dọn dẹp theo luật trên. **Mặc định là dry-run** (chỉ xem kế hoạch, không xóa gì — `dryRun !== false` mới chạy thật). Xóa theo 2 giai đoạn: cho vào thùng rác trước (cột `trashed_at`), sau thời gian ân hạn mới xóa hẳn.
  - `POST /api/storage/mark-saved` — đánh dấu một final_output là “đã lưu về PC”, từ đó nó mới đủ điều kiện dọn.
- **Thay đổi schema DB** trong `src/storage/db.ts` (cả SQLite lẫn Postgres):
  - Bảng `assets` thêm cột: `storage_class`, `expires_at`, `trashed_at`, `local_saved`.
  - Bảng `render_jobs` thêm cột: `trashed_at`, `local_saved`.

**Lưu ý khi build exe:** DB SQLite local của exe **tự nâng cấp ở lần chạy đầu tiên** (code có sẵn migration `ALTER TABLE … ADD COLUMN` cho DB cũ và `ADD COLUMN IF NOT EXISTS` cho Postgres) — không cần làm gì thêm, không mất dữ liệu cũ.

## 2. Giao diện quản lý dung lượng chuyển vào Công cụ nâng cao

**Commit trên GitHub:** `67a49d1` (local `5224b81`)

- Phần “Dung lượng đám mây (R2)” được chuyển **ra khỏi Cài đặt**, nay nằm ở **Công cụ nâng cao ▸ tab “Quản lý dung lượng”** (page `storage-manager` trong `public/index.html`, mục menu thêm vào sau Thống kê).
- Mở tab là app tự quét dung lượng luôn. Trong Cài đặt chỉ còn một dòng link nhỏ trỏ sang tab này.
- Chức năng không đổi: xem dung lượng, xem kế hoạch dọn (dry-run), xác nhận file đã lưu về PC.

## 3. Danh sách dọn dẹp hiển thị dạng bảng dễ đọc

**Commit trên GitHub:** `66cdcd7` (local `ccc13dc` + `4e8389e`)

- Hai danh sách trong tab Quản lý dung lượng (danh sách chờ duyệt xóa + danh sách final chưa lưu về PC) hiển thị dạng **bảng** thay vì text thuần:
  - Header tiếng Anh: `DATE | TIME | TYPE | FILE NAME | PROJECT | SIZE | NOTE | ACTION`.
  - Nội dung tiếng Việt; cột NOTE rút thành **nhãn ngắn dạng viên thuốc** (badge) — ví dụ “Ngưng >30 ngày”, “File mồ côi”, “Chưa lưu về PC” — lý do đầy đủ hiện khi rê chuột (title).
  - Tỷ lệ bề rộng cột cố định; tên file dài tự cắt “…” và xem đầy đủ khi rê chuột.
  - Nút thao tác từng dòng: **Cho vào thùng rác / Xóa ngay** (hành vi và ref giữ nguyên như trước).

## 4. Header bảng căn giữa, đậm, 14px

**Commit trên GitHub:** `d35178f` (local `4d49455`)

- Header của cả 2 bảng dung lượng: **căn giữa, chữ đậm (700), cỡ 14px**, viết hoa.
- Riêng header cột SIZE cũng căn giữa; số liệu ở thân bảng SIZE vẫn căn phải như cũ cho dễ đọc số.

## 5. Nhãn NOTE có màu theo mức độ nghiêm trọng

**Commit trên GitHub:** `c8cb0f2` (local `9d903c0`)

- Nhãn ở cột NOTE của cả 2 bảng dung lượng được **tô màu theo mức độ** để quét mắt nhanh:
  - **“Chưa lưu về PC”** → **vàng** (warn — cảnh báo).
  - **“File mồ côi” / “File mồ côi (lớn)”** → **đỏ** (danger).
  - **“Đã lưu PC — dọn được”** → **xanh lá** (ok — an toàn).
  - **“Ngưng >30 ngày”** → **cam** (caution).
  - Các nhãn nhẹ — proxy hết hạn, file tạm hết hạn, bản nháp hết hạn, chưa phân loại → **xám** (neutral).
- Màu tự thích ứng với giao diện tối/sáng của app (nền nhạt + chữ đậm cùng tông, đọc rõ trên cả hai nền).

## 6. Vỏ giao diện Chat AI — CHỈ GIAO DIỆN, cầu nối CHƯA nối

**Commit trên GitHub:** `5130843` (local `1ce527d` + `7431d66`)

- **Nút “Chat AI” ghim trên thanh trên cùng** của app (icon bong bóng chat 3 chấm + chữ “Chat AI”, id `chatAiTopButton`) — luôn hiển thị, kể cả trên mobile; bấm vào mở trang Chat AI (page `chat-ai`).
- **Trang Chat AI (bản xem trước):** header có ô “Đang chat với: …” để đổi nguồn xử lý cho riêng đoạn chat; thân trang hiển thị trạng thái trung thực theo nguồn đang chọn.
- **Mục “Nguồn xử lý” trong Cài đặt:** 3 thanh gạt **Muse / Gemini / Claude** — bật cái này thì các cái khác tự tắt (chỉ một nguồn active), lưu mặc định ngay khi gạt, không cần nút Lưu. Mặc định là **Muse**. Lựa chọn lưu ở localStorage, key `avs_processing_source`. Thanh gạt Claude đang bị mờ/khóa vì app chưa có API key Anthropic.

> ⚠️ **Quan trọng:** Đây mới là **vỏ giao diện để xem trước**. Cầu nối Muse **CHƯA được xây** — ô nhập chat đang bị khóa (`disabled`), nút Gửi cũng khóa, placeholder ghi “Chat sẽ mở khi cầu nối hoàn thành…”. **Trong app chưa có bất kỳ code Supabase nào** (đã kiểm tra: không có chuỗi `supabase` trong `public/index.html`, `src/api.ts`, `src/storage/db.ts`). Sau khi build exe, trang Chat AI sẽ hiển thị trạng thái “cầu nối chưa được kích hoạt” — đó là đúng thiết kế, không phải lỗi.

## 7. Supabase — chuẩn bị bên ngoài, KHÔNG phải code, KHÔNG có thay đổi git

Phần này không nằm trong repo, ghi lại để lần build/nối cầu không phải tìm lại:

- Đã tạo ngày **2026-12-05** qua Chrome của người dùng, trạng thái **Healthy**.
- Tổ chức (organization): **Khieme**
- Project: **videostudioai-bridge** — gói **Free**, region **Singapore (ap-southeast-1)**
- Project ref: `jcupbbeiysvekzpydcjy`
- **Mật khẩu database:** lúc tạo đã dùng tính năng tự sinh và **cố ý không ghi lại** — khi xây cầu nối, vào Supabase dashboard đặt lại mật khẩu mới rồi mới dùng.
- **Chưa** lấy API key, **chưa** tạo bảng nào. API key + các bảng tin nhắn/trạng thái sẽ làm ở bước xây cầu nối. **Không có API key nào của Supabase tồn tại trong repo này.**
- **Biến môi trường cho cầu nối chat (chỉ ghi TÊN biến, không ghi giá trị):** backend web (Render) phải có **`SUPABASE_URL`** và **`SUPABASE_SERVICE_ROLE_KEY`** thì chat mới kết nối được — backend là phía duy nhất giữ service key và nói chuyện với Supabase (frontend không bao giờ thấy key, không gọi Supabase trực tiếp). **Bản exe dùng chung backend web cho tính năng chat** (exe không tự giữ key riêng): mở exe → trang Chat AI gọi `/api/chat/*` của backend web → backend đọc/ghi Supabase. Thiếu 2 biến này thì `/api/chat/status` trả `connected: false` và trang Chat AI giữ nguyên trạng thái “cầu nối chưa được kích hoạt”.
- **Endpoint cầu nối cho Muse (`/api/bridge/*`):** ngoài `/api/chat/*` (cho chính giao diện app), backend còn có nhóm `/api/bridge/*` (`inbox`, `threads`, `history`, `reply`, `status`) để Muse listener đọc tin nhắn `user` mới và trả lời (`assistant`/`status`) vào Supabase thông qua backend — Muse không giữ Supabase key. Nhóm này **không dùng session đăng nhập** mà dùng **bridge token do server tự sinh** (32 byte hex qua `crypto.randomBytes`, lưu trong `site_settings` khóa `bridge_token` của chính backend đó; mỗi bản cài một token riêng, token **không** hard-code trong code hay repo, không ghi ra log). Chủ app xem/tạo lại token tại **Cài đặt ▸ Token cầu nối Muse** (nút “Hiện token” / “Tạo lại” — tạo lại làm token cũ hết hiệu lực ngay) rồi dán một lần vào khung bảo mật (Secure Vault) của Muse; Muse gửi token qua header `Authorization: Bearer` hoặc `x-bridge-token` khi gọi `/api/bridge/*`. Chưa có token trong settings thì nhóm này trả `503 bridge token not configured`. Ghi chú exe giữ nguyên như mục trên: chat vẫn đi qua backend web, bản exe không giữ Supabase key hay bridge token riêng.
- **Cố định token bằng `BRIDGE_TOKEN` (cách bền vững — NÊN dùng):** vì `site_settings` nằm trong SQLite local của backend, **mỗi lần redeploy trên Render, token trong settings bị xóa và server sinh token mới**, làm token Muse đã lưu trong Secure Vault hết hiệu lực (`401 Invalid bridge token`) sau mỗi lần deploy. Khắc phục triệt để: đặt biến môi trường **`BRIDGE_TOKEN`** trên Render **một lần duy nhất**, giá trị **bằng đúng token đang hiện** ở Cài đặt ▸ Token cầu nối Muse. Khi `BRIDGE_TOKEN` có giá trị, backend **ưu tiên dùng nó trên mọi settings** (hàm `resolveBridgeToken`), biến môi trường thì sống qua mọi lần redeploy nên token **không bao giờ tự đổi nữa** và bản sao trong Secure Vault của Muse **không bao giờ phải dán lại**. Ở trạng thái này, `GET /api/chat/bridge-token` trả thêm `source: "env"` (chưa cố định thì là `source: "settings"`), giao diện Cài đặt hiện dòng ghi chú “Token đang được cố định bằng cấu hình server…” và **khóa nút “Tạo lại”**; gọi thẳng `POST /api/chat/bridge-token/regenerate` cũng bị từ chối `400` kèm giải thích — muốn đổi token thì sửa chính biến `BRIDGE_TOKEN` trên Render rồi dán giá trị mới vào Secure Vault của Muse. Bản exe không liên quan: token chỉ nằm ở backend web + Secure Vault của Muse.

## 8. Chat AI: đổi tên đoạn chat, tiêu đề tự động, giờ tin nhắn, nhập nhiều dòng, chấm hiện diện, tín hiệu tin mới

- **Đổi tên đoạn chat:** backend có thêm endpoint `POST /api/chat/threads/rename` (bắt buộc đăng nhập session như các `/api/chat/*` khác; body `{threadId, title}`, tiêu đề 1–120 ký tự). Trên trang Chat AI có nút **“Đổi tên”** cạnh ô chọn đoạn chat — bấm để nhập tên mới qua hộp thoại prompt, danh sách đoạn tự làm mới và giữ nguyên đoạn đang chọn.
- **Tiêu đề tự động:** đoạn chat còn mang tên mặc định **“Đoạn chat mới”** sẽ tự lấy **tin nhắn đầu tiên của người dùng** làm tiêu đề (gộp một dòng, tối đa 40 ký tự, thêm “…” nếu bị cắt). Việc này chạy best-effort phía backend khi gửi tin — lỗi đặt tiêu đề không bao giờ làm hỏng việc gửi tin. Gửi xong, trang chat tự tải lại danh sách đoạn để tiêu đề mới hiện ngay.
- **Giờ tin nhắn:** dưới mỗi bong bóng chat (cả người dùng lẫn Muse) hiện giờ gửi — **HH:MM** nếu là hôm nay, **DD/MM HH:MM** nếu khác ngày, theo giờ máy của người xem.
- **Nhập nhiều dòng:** ô nhập tin chuyển từ `<input>` sang **`<textarea>`** — **Enter = gửi**, **Shift+Enter hoặc Ctrl+Enter = xuống dòng**; tin nhiều dòng hiển thị giữ nguyên ngắt dòng (`white-space: pre-wrap`).
- **Dòng trạng thái là tạm (ephemeral):** các dòng trạng thái xử lý (“Đã nhận — đang chờ Muse xử lý”, “Muse đang xử lý…”, “Đã xử lý xong”) chỉ hiện khi đang là sự kiện mới nhất và chưa “done”; có trả lời/tin mới hơn là tự ẩn — lịch sử đoạn chat không còn chất đống dòng trạng thái. Đây là luật render phía frontend, dữ liệu backend không đổi.
- **Chấm hiện diện (presence):** cạnh tiêu đề “Đang chat với” có chấm trạng thái + nhãn ngắn, tính ngay trên trình duyệt từ các dòng tin của đoạn đang mở mỗi lần render/poll: đang `processing` → chấm xanh nhấp nháy “Muse đang xử lý”; đang `received` → chấm xám “Đã gửi — chờ Muse vào việc”; tin Muse trả lời gần nhất ≤5 phút → chấm xanh “Muse đang hoạt động”; còn lại → chấm xám “Muse kiểm tra tin mới mỗi ~1 phút”. Thuần giao diện, không gọi thêm API.
- **Tín hiệu tin mới công khai:** backend có thêm `GET /api/bridge/signal` — **không cần token/session**, chỉ trả `{latestUserMessageAt}` là `created_at` của tin `role='user'` mới nhất (hoặc `null`), không kèm nội dung/id gì khác. Endpoint này để một bộ theo dõi nhẹ phía Muse (không được giữ khóa bảo mật) poll thường xuyên và biết “có tin mới” rồi mới gọi các endpoint `/api/bridge/*` có token để đọc/trả lời. Supabase chưa cấu hình hoặc lỗi → vẫn trả 200 với `latestUserMessageAt: null`. Bản exe không phải cấu hình gì thêm cho cả hai ý này (chat vẫn đi qua backend web như mục 7).
- **Hiện diện “đang mở chat” (presence):** khi trang Chat AI đang mở, trang gửi nhịp tim `POST /api/chat/heartbeat` (cần session như các `/api/chat/*` khác, tối đa ~4s/lần, lỗi bị bỏ qua) và `GET /api/bridge/signal` trả thêm `chatOpen: true` trong 20s sau nhịp tim gần nhất (không thì `false`) — để bộ theo dõi của Muse phản ứng tin mới trong vài giây khi chat đang mở; quét 20s vẫn là phương án dự phòng khi chat đóng. Nhịp tim chỉ lưu trong bộ nhớ server, restart là mất (lại đọc là chat đóng) — không cần cấu hình gì thêm.

---

## Checklist khi build lại exe

1. **Pull `main` mới nhất** về máy build trước khi đóng gói.
2. Bản exe đóng gói kèm `public/index.html` + `src/` nên **toàn bộ thay đổi ở mục 1–8 tự đi theo** — không phải chép tay gì thêm.
3. Chạy exe lần đầu: DB SQLite local **tự migrate** thêm các cột storage (mục 1) — kiểm tra app mở bình thường, dữ liệu dự án cũ còn nguyên.
4. Tính năng dung lượng (mục 1–5) **không cần cấu hình thêm** gì ngoài các biến R2 sẵn có; nhớ thử ở tab Công cụ nâng cao ▸ Quản lý dung lượng: Quét + Xem kế hoạch (dry-run) trước, chưa xóa thật vội.
5. Trang Chat AI sau build sẽ ở trạng thái **“cầu nối chưa được kích hoạt”**, ô chat khóa — đúng như thiết kế (mục 6). Đừng coi là lỗi; cầu nối Muse + Supabase là việc riêng, làm sau.
6. Sau khi build và kiểm tra xong, cập nhật `desktop/version.json` (tăng version + ghi chú) và dọn file này: chỉ giữ lại các mục phát sinh sau bản exe vừa build.
