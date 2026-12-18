# Story comic production — design chốt 2026-12-07

Tài liệu này ghi lại toàn bộ ý tưởng + tiêu chuẩn đã chốt với Khieme trong đêm
2026-12-06 → 07, để Claud kéo về xử lý phần exe và để Muse triển khai phần
app/bridge. Mọi con số dưới đây là số đã thống nhất, không tự ý đổi.

## 1. Định dạng

- Truyện tranh kể chuyện: nét mực đen tối giản trên nền trắng, một tranh cho
  một tình huống/nhịp kể, không chữ trong tranh (phụ đề là lớp riêng),
  giọng clone minan của Khieme kể.
- Nhân vật/động vật/bối cảnh tạo riêng cho từng truyện, khóa nét trong truyện
  đó bằng mô tả gốc (prompt gốc) dùng nguyên văn mọi cảnh + ảnh mẫu dàn nhân
  vật. Chỉ hành động, tư thế, biểu cảm được đổi.
- Chữ ký kênh: một vật màu điểm nhấn duy nhất trong thế giới đen trắng +
  chữ "K" khoanh tròn nhỏ, mờ, ở góc mọi khung; màu K mặc định khớp màu
  điểm nhấn của truyện.
- Lớp chi tiết môi trường mặc định mọi cảnh (khói, mây, cỏ, hơi thở, bụi).
- Chuyển động chọn lọc: tranh tĩnh + zoom/pan chậm + hiệu ứng nhỏ mặc định;
  chuyển động AI thật chỉ cho mở đầu/cao trào (1–2 đoạn/video), hỏng thì
  quay về tranh tĩnh.

## 2. Tiêu chuẩn nhịp (CHỐT 2026-12-07)

- Một hoạt cảnh = một lần tình huống thay đổi trong lời kể (đổi người, nơi,
  hành động hoặc cảm xúc).
- Trung bình **5,5 giây/tranh**; **trần cứng 10 giây** cho bất kỳ tranh nào;
  mở đầu/cao trào nhịp 2–4 giây.
- Số tranh theo thời lượng: 5 phút ≈ 55 · 10 phút ≈ 110 · 15 phút ≈ 165 ·
  20 phút ≈ 220.
- Đã loại bỏ: cảnh dài 15–25 giây (hình không bám voice, thiếu/lặp hình) và
  mật độ 2–3 tranh/5 giây (tranh phải bịa hành động phụ, dễ lặp, chi phí
  gấp đôi).

## 3. Mô hình sản xuất (mục tiêu 4–5 video/ngày)

- Khoảng **60% tranh vẽ mới**; còn lại là nhịp cắt khung/lia máy từ tranh
  toàn cảnh (zoom vào chi tiết đang được kể) + **thư viện hình dùng lại**
  (tư thế/biểu cảm nhân vật, bối cảnh, đạo cụ vẽ một lần, ghép lớp bằng
  code — ghép tức thì). Thư viện giàu dần theo số video đã làm.
- Vẽ song song theo đợt; kiểm tra bằng bảng ảnh thu nhỏ; chỉ vẽ lại tranh
  hỏng. Khieme duyệt theo phần 3–5 phút, không duyệt từng tranh.
- Chất lượng: khung prompt chuẩn (khóa nhân vật + phong cách + lệnh chống
  sai) cho tỉ lệ đạt lần đầu ~85–92%; khâu kiểm tra + vẽ lại là bắt buộc —
  vẽ chay không kiểm tra không đạt chuẩn đăng kênh.
- Trung thực sản lượng: vẽ mới từng tranh từ đầu trần thực tế ~2 video
  dài/ngày (200+ tranh, vài giờ/video). 4–5 video/ngày chỉ khả thi với
  thư viện + cắt khung + vẽ song song.
- **Pilot trước khi chốt sản lượng:** một video 5 phút (~55 nhịp) để đo
  thật thời gian mỗi tranh, tỉ lệ tranh hỏng, chất lượng ghép lớp.

## 4. Setting trên app (khối "🎨 Sản xuất tranh" trong thẻ dự án Story)

- Thời lượng mục tiêu (phút) → app tự tính số nhịp/tranh ước tính.
- Mật độ nhịp (giây/tranh, mặc định 5,5; trần 10).
- Tỉ lệ khung: 16:9 video dài / 9:16 Shorts — chọn từ đầu, vẽ đúng tỉ lệ.
- Màu điểm nhấn + chữ K.
- Chuyển động: zoom/pan mặc định; bật/tắt chuyển động AI mở đầu/cao trào.
- Độ dài mỗi phần duyệt: 3 hoặc 5 phút.
- Tiến độ tranh "đã xong x/y" hiện trong phần Video của thẻ dự án; trạng
  thái các phần (Voice/Video/Thumbnail/Tiêu đề/Hashtag) giữ nguyên.

## 5. Các bước trong app — ai làm gì

1. **Khieme:** tạo dự án Story (từ hàng đợi Nội dung hoặc tạo mới), set
   thông số khối Sản xuất tranh, giao việc.
2. **Muse:** viết kịch bản chia nhịp — bảng nhịp (lời kể | mô tả tranh |
   nhân vật). Khieme duyệt bảng nhịp trước khi vẽ.
3. **Muse:** dàn nhân vật (ảnh mẫu khóa nét). Khieme duyệt một lần.
4. **Muse:** vẽ tranh theo từng phần, tự kiểm tra, vẽ lại tranh hỏng.
   Khieme duyệt bảng ảnh thu nhỏ của phần; tranh hỏng bấm vẽ lại đúng tranh.
5. **Exe:** tạo voice từng nhịp bằng giọng clone minan (nút 🎙️ Tạo voice
   trên thẻ dự án — đã có), kèm bản đồ thời gian từng nhịp.
6. **Exe/Edit:** ghép video — mỗi tranh khớp đúng đoạn lời của nhịp đó;
   thumbnail, tiêu đề, hashtag; đóng gói Final (final chính lưu ở máy,
   Drive chỉ khi Khieme bấm).

Nguyên tắc xuyên suốt: thao tác của Khieme phải ít và dễ hiểu (chọn thông
số → duyệt bảng nhịp → duyệt ảnh theo phần → bấm tạo voice → duyệt final);
phần nặng (viết, vẽ, kiểm tra, ghép) do Muse + exe gánh. App là chuyên mục
sâu: mọi trạng thái, tiến độ, lỗi đều hiện rõ trên thẻ dự án, không giấu.

## 6. Đã triển khai trong đêm 2026-12-07 (web live, exe chờ rebuild)

- Biểu đồ kênh Thống kê phương án E + lọc kỳ/tùy chọn ngày (b154e3a, 7ded2c9,
  738bfc0, c4d8f26, ac644ba, 66420e9).
- Nút 🎙️ Tạo voice trên thẻ dự án AFF/Story (209b794).
- Bộ ước tính thời lượng kịch bản + yêu cầu aff_script kèm tốc độ/số từ
  mục tiêu (471d174). Quy tắc: kịch bản viết theo cặp (độ dài × tốc độ),
  ví dụ 30s × 1,25 ≈ 94 từ (độ dài × 2,5 từ/giây × tốc độ).
- Ô chọn tốc độ đọc trong form tạo AFF, mặc định 1,25, gợi ý số từ trực
  tiếp (263d9dc).

## 7. Việc của ngày mai

- Claud kéo main mới nhất, build lại exe (gồm mọi commit trên + request
  lifecycle batch 10eafde/958bdc3/36166fe), bỏ patch merge local.
- Khieme test chất lượng AFF (tạo dự án 30s, tốc độ 1,25) và Story.
- Chốt truyện cho video pilot 5 phút, đo số thật rồi mới tính sản lượng.
- Còn treo: kênh TikTok chỉ hiện 2 video công khai (12 video/157.903 view
  ngày 05-12) — chờ Khieme xác nhận có ẩn/xóa video không; quyết định gói
  Render (Starter 7$/tháng để hết ngủ, hoặc giữ Free).

## 8. Chuẩn chuyển cảnh Story (chốt 2026-12-09)

Từ 10 video mẫu (mỗi mẫu 10 cảnh), Khieme chọn 3 loại: **Crossfade**,
**Circle Open**, **Fade Through Black**. Mix trong cùng một video theo
khối 10 cảnh luân phiên lặp lại (10 cảnh đầu Crossfade → 10 cảnh tiếp
Circle Open → 10 cảnh tiếp Fade Through Black → lặp lại). Tốc độ chuyển
cảnh nhanh hay chậm tùy nội dung từng đoạn. Không zoom ra/vào luân phiên
gây rung mỏi mắt. Quy tắc này được server gắn vào mọi payload giao việc
`story_production` (`transitionRule` trong `src/api.ts`) để Muse luôn
nhận được khi giao việc.

**Thay thế 2026-12-18:** bỏ chu kỳ 10 cảnh cố định (lặp khuôn). Quy tắc Story giờ sửa ở Cài đặt → "Bộ quy tắc Story"; bản mặc định trong `src/story-visuals.ts`.
