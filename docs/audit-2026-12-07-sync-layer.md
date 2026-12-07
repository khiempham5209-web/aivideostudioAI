# Audit đồng bộ/gộp dữ liệu — 2026-12-07

Bối cảnh: lệnh channel_reload bấm trong exe lên Postgres đầy đủ nhưng server web
không gộp được về (bảng channel_snapshots không có cột updated_at, bước gộp ném
lỗi và hủy ngược cả 5 bảng, lỗi bị nuốt im lặng). Đã sửa ở commit 6baddc7, live
trên Render 11:05 ngày 2026-12-07; 3 lệnh chờ đã hiện ra và được xử lý xong;
lỗi schema freeze biến mất khỏi log. Exe cần build lại để nhận 6baddc7 cho
chiều kéo xuống của chính nó.

## Lỗi còn lại (chờ Khieme chọn phạm vi sửa: cả gói hay 3 lỗi nặng nhất)

Nặng:
1. Bảng assets trên Postgres khai trùng cột proxy_path (db.ts ~1089). Bảng hiện
   tại vẫn chạy; tạo lại DB từ đầu thì bảng không tạo được, dữ liệu tài nguyên
   ngừng lưu im lặng.
2. Khôi phục lúc khởi động (loadPostgresIntoSqlite) xóa trước ghi sau, không
   giao dịch, không cách ly từng bảng. Một dòng lệch cột làm hỏng bản sao local,
   thử lại 10 lần, rồi tắt đồng bộ im lặng. Đã thấy thật trên Render 11:06
   (FOREIGN KEY constraint failed, tự hồi lúc 11:07:59, nạp 27 dự án). Nút làm
   mới dữ liệu trong exe cũng đi đường này.
3. Không giới hạn thời gian chờ Postgres ở bất cứ đâu (pool không
   connectionTimeoutMillis/query_timeout). Một truy vấn treo chặn hàng chờ đẩy
   dữ liệu nối tiếp mãi mãi, log sạch — cách thứ hai tái hiện "lệnh không lên
   server".

Trung bình:
4. video_gen_jobs ghi lên Postgres nhưng không nằm trong danh sách khôi phục/
   gộp — deploy lại là web mất dấu.
5. Gộp cầu nối chỉ gồm 5 bảng (claude_requests, projects, products, scenes,
   channel_snapshots); timeline/render/voice/settings không tự hiện chéo
   exe↔web cho tới khi khởi động lại hoặc làm mới dữ liệu.
6. autoSyncConfig có thể ghi đè .env.local của exe bằng chuỗi rỗng nếu server
   thiếu biến môi trường (đồng bộ tắt im lặng); PIXABAY_API_KEY có trong gói
   cấu hình nhưng launcher không bao giờ ghi vào exe; timeout 5s so với Render
   wake ~50s.

Nhẹ: nhiều .catch(()=>{}) quanh đồng bộ/gộp/cầu nối (api.ts 3431, 3472, 3963,
3972, 4079, 4177, 5218, 5232...); SSE desktop sai khóa thử lại im lặng mỗi 5s,
token nằm trong URL query; pgExec khi pool null bỏ qua không log.

Đã kiểm tra sạch: không còn từ khóa Postgres nào khác chưa ngoặc kép; không
bảng nào khác trong danh sách gộp thiếu cột updated_at/id; mirrorUpsert mọi
bảng đều có bảng Postgres tương ứng và khóa xung đột đúng.

Khác: nghe thử giọng trên web hỏng (Edge TTS ENOENT, gTTS thiếu thư viện,
VieNeu không có trên Render — đã biết). Exe đơ ~18s lúc khởi động (Claud ghi
nhận, nghi do khôi phục + chạy lại ~120 câu schema trên kết nối Neon nguội).
