# Apps Script — Affiliate_api_3pl

`Affiliate_api_3pl.gs` là đoạn Google Apps Script gắn trên Sheet **Affiliate_api_3pl**
(kho sản phẩm + hàng đợi kịch bản KichBanYTB). App VideoStudioAI nói chuyện với
Sheet qua script này (`src/cloud/product-sheet-sync.ts` ở phía app): đọc kho sản
phẩm, ghi ngược trạng thái/link kết quả, hàng đợi nội dung, báo cáo click/truy cập.

Trước đây file .gs này chỉ nằm trên Sheet và được giao riêng ngoài repo — từ
05/12/2026 (Plan Project VIP, giai đoạn nền) bản gốc được lưu tại đây để repo
tự khôi phục được toàn hệ thống.

## ⚠️ Chuỗi bí mật

Trong file, `SECRET_KEY` là **placeholder** `DOI_CHUOI_BI_MAT_CUA_BAN_VAO_DAY`.
**Không bao giờ commit chuỗi thật vào GitHub.** Khi deploy phải điền chuỗi thật —
chuỗi này phải trùng với `PRODUCT_SHEET_SECRET` trong `.env.local` / biến môi
trường của app.

## Cách deploy lại (làm tay trên Sheet)

1. Mở Sheet Affiliate_api_3pl → Extensions → Apps Script → xóa hết code cũ →
   dán toàn bộ `Affiliate_api_3pl.gs` vào.
2. Điền lại `SECRET_KEY` thật (xem trên).
3. Thêm tiêu đề **"Ngách"** vào ô **R1** của tab Kho_san_pham (cột R = `niche`,
   thêm từ bản 05/12/2026; các cột A–Q giữ nguyên, dữ liệu cũ không bị ảnh hưởng).
4. Deploy → Manage deployments → bút chì (Edit) → Version: **New version** → Deploy.
   (Link Web App giữ nguyên, không cần copy lại, không cần đổi cấu hình phía app.)
5. Bản 05/12/2026 (đợt Thống kê vận hành) có thêm action `listContentQueueAll` —
   **cần deploy lại bản này trên Sheet** thì trang Thống kê của app mới đọc đủ
   toàn bộ hàng đợi kịch bản YTB (tab KichBanYTB, mọi trạng thái).
6. Bản 05/12/2026 (đợt vá "Duyệt sản phẩm sang Sheet"): nhánh POST mặc định
   (đẩy sản phẩm từ app) nay ghi được **mọi trường** theo HEADERS và **tự thêm
   dòng mới** khi item_id chưa có trên Sheet (trước đây chỉ ghi 8 trường trạng
   thái và bỏ qua sản phẩm chưa có dòng — sản phẩm duyệt từ app không sang
   Sheet được). **Cần deploy lại bản này trên Sheet** thì việc duyệt sản phẩm
   trong app mới ghi sang Sheet được.
7. Bản 05/12/2026 (đợt khép kín Story Muse → Sheet): thêm action
   `addContentQueueRow` — Muse ghi thẳng 1 dòng mới (đề tài + kịch bản,
   trạng thái "Đã viết") vào tab KichBanYTB qua endpoint
   `POST /api/bridge/story-rows` của app. **Cần deploy lại bản này trên
   Sheet** thì việc giao key Story cho Muse mới ghi được vào hàng đợi;
   trước khi deploy, endpoint đó sẽ báo lỗi ghi Sheet.

## Cấu trúc Sheet mà script này phục vụ

- Tab đầu (Kho_san_pham): cột A–R theo `HEADERS` trong file .gs
  (A item_id … P category, Q script_text, R niche).
- Tab `KichBanYTB`: hàng đợi kịch bản (A Mã, B Đề tài, C Độ dài, D Phong cách,
  E dự phòng, F Trạng thái, G Kịch bản, H Dự án ID, I Link video).
- Tab `BaoCaoClick`, `BaoCaoTruyCap`: script tự tạo nếu chưa có.
