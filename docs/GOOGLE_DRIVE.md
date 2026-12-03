# Google Drive — kho lưu online cho video đã xuất

> Ghi chú cho lần build lại bản exe: tính năng này đã có đầy đủ trong code
> dùng chung (web + desktop). **Không cần code thêm gì khi build exe** —
> chỉ cần build lại từ `main` mới nhất là app PC tự có nút “Đẩy lên Drive”.
> Xem mục “Dành cho bản exe” ở cuối file.

## Tính năng này làm gì

- Video đã xuất (tab **Video đã xuất**) có thêm nút **☁️ Đẩy lên Drive**:
  file video local được tải lên thư mục **“AI Video Studio”** trong Google
  Drive của chính người dùng.
- Sau khi đẩy, thẻ video trên bản web hiển thị link Drive — mở web ở bất kỳ
  máy/điện thoại nào cũng xem và tải được thành quả, dù file gốc nằm ở PC.
- **Render không bị ảnh hưởng**: render vẫn đọc/ghi local như cũ; Drive chỉ
  là bước tải lên *sau khi* video đã xuất xong, khi người dùng bấm nút.

## Cách hoạt động (kỹ thuật)

- OAuth: đăng nhập Google xin thêm scope `https://www.googleapis.com/auth/drive.file`
  (quyền hẹp nhất — app chỉ thấy/quản lý file do chính app tạo ra, không đụng
  tới file cá nhân khác trong Drive).
- Refresh token được lưu ở cột `users.google_refresh_token` (SQLite +
  Postgres mirror) khi callback OAuth nhận được token mới.
- `src/storage/drive.ts`: đổi refresh token → access token, tìm/tạo thư mục
  “AI Video Studio”, upload dạng resumable (stream, không nạp cả file vào RAM).
- Endpoint:
  - `GET /api/drive/status` → `{ connected }`
  - `POST /api/render-jobs/:id/drive-upload` → đẩy file của job lên Drive,
    lưu `render_jobs.drive_file_id` + `render_jobs.drive_link`.
- Cột mới: `users.google_refresh_token`, `render_jobs.drive_file_id`,
  `render_jobs.drive_link` (đã có migration cả SQLite lẫn Postgres).

## Việc cần làm 1 lần (chủ tài khoản)

1. Vào Google Cloud Console (đúng project chứa OAuth Client đang dùng cho
   `GOOGLE_CLIENT_ID`): **APIs & Services → Library → bật “Google Drive API”**.
2. Đăng xuất app rồi đăng nhập lại Google, hoặc vào **Cài đặt → Kết nối
   Google Drive** và đồng ý màn hình cấp quyền mới (có dòng Google Drive).
3. Từ đó vào tab Video đã xuất, bấm **Đẩy lên Drive** cho từng video.

## Giới hạn & lưu ý

- Drive miễn phí của mỗi tài khoản Google: 15GB dùng chung với Gmail/Photos.
- File chỉ đẩy được từ máy/server **đang chứa file video local** (thông
  thường là app PC nơi render). Bấm nút này trên bản web với video render ở
  PC sẽ báo rõ: file không nằm trên server này.
- Video đã lưu R2 (`r2://`) thì không cần và không đẩy Drive.
- Xóa video ở tab Video đã xuất chỉ xóa file local/R2 như trước; bản sao
  trên Drive vẫn giữ nguyên (vào Drive xóa tay nếu cần).

## Dành cho bản exe (khi build lại)

- Build từ `main` mới nhất — code Drive nằm trong `src/api.ts`,
  `src/storage/db.ts`, `src/storage/drive.ts`, `public/index.html`, dùng
  chung cho web và desktop, không có nhánh riêng.
- Trong bản exe, người dùng bấm **Cài đặt → Kết nối Google Drive**: luồng
  OAuth chạy qua server local của exe, cần `GOOGLE_REDIRECT_URI` của môi
  trường local đã được khai trong Google Cloud Console (cùng redirect URI
  dùng cho đăng nhập Google của bản desktop).
- Refresh token lưu vào DB của server đang xử lý callback — tức DB local của
  exe khác với DB của backend web; mỗi môi trường kết nối Drive một lần riêng.

## Web voices (Piper) + Drive

The web build can synthesize speech with exactly two light Piper voices —
`PRODUCTION_PIPER_VOICES` in `scripts/install-edge-tts.mjs` (`ngochuyen` =
Piper - Ngoc Huyen, female; `adam1` = Piper - Adam, male) — installed
fail-soft during the Render build (venv + piper-tts + just those two
models; a failure never breaks the deploy). VieNeu/Supertonic stay
desktop-only. Standalone voices (Voices page → "Tạo Voice từ Text ngoài
kịch bản", `POST /api/voices/generate-adhoc`, 8,000-char cap ≈ ~10 min of
speech) are temporary by design: download the MP3, or use the "Đẩy lên
Drive" button (`POST /api/voices/adhoc-drive-upload`) to push it into the
same "AI Video Studio" Drive folder — the local temp copy is deleted
after a successful upload and leftover temp files are swept after 24h.
The desktop build path of the install script is untouched by all of this.
