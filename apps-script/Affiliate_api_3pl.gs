// Dán đoạn này vào: Google Sheet -> Extensions -> Apps Script -> xóa hết code cũ -> dán vào đây
// Deploy: Deploy > Manage deployments > bút chì > Version: "New version" > Deploy
// (Link Web App giữ nguyên như cũ, không cần copy lại)
//
// BẢN TRONG REPO (cập nhật 05/12/2026, Plan Project VIP — Giai đoạn nền):
// chuỗi bí mật đã thay bằng placeholder.
// Điền lại chuỗi thật (trùng PRODUCT_SHEET_SECRET trong .env.local của app) trước khi deploy.
// LƯU Ý khi deploy bản này: cột R của tab Kho_san_pham là "niche" (Ngách) —
// thêm tiêu đề "Ngách" vào ô R1 trong Sheet (dữ liệu cũ không bị ảnh hưởng,
// các cột A–Q giữ nguyên vị trí).

const SECRET_KEY = "DOI_CHUOI_BI_MAT_CUA_BAN_VAO_DAY"; // tự đặt 1 chuỗi riêng, dài, khó đoán

const HEADERS = [
  "item_id", "product_name", "shop_name", "original_url", "affiliate_url",
  "variation", "price_reference", "commission_type", "key_points",
  "status", "video_file", "tiktok_post_url", "views_clicks_orders", "commission", "image_url",
  "category", // cột P - danh mục sản phẩm, ví dụ: Đồ Gia Dụng, Thời Trang Nữ,...
  "script_text", // cột Q - dán kịch bản bạn tự chat/viết cho sản phẩm này (app sẽ lấy vào thay vì gọi AI)
  "niche", // cột R - ngách sản phẩm, ví dụ: Nhà sạch – Bếp gọn (thêm 05/12/2026, Plan Project VIP mục 2)
];

// Tab riêng cho hàng đợi kịch bản AI Content (KichBanYTB) — cột A-I:
// A=Mã, B=Đề tài, C=Độ dài, D=Phong cách, E=(dự phòng), F=Trạng thái,
// G=Kịch bản, H=Dự án ID, I=Link video
const CONTENT_QUEUE_SHEET = "KichBanYTB";

function doGet(e) {
  if (e.parameter.key !== SECRET_KEY) {
    return jsonResponse({ ok: false, error: "Sai mã bí mật" });
  }
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
  const data = sheet.getDataRange().getValues();
  const rows = data
    .slice(1)
    .map((row, i) => {
      const obj = { _row: i + 2 };
      HEADERS.forEach((h, idx) => (obj[h] = row[idx] ?? ""));
      return obj;
    })
    .filter((r) => r.item_id);
  return jsonResponse({ ok: true, products: rows });
}

function doPost(e) {
  const body = JSON.parse(e.postData.contents);
  if (body.key !== SECRET_KEY) {
    return jsonResponse({ ok: false, error: "Sai mã bí mật" });
  }

  if (body.action === "logClick") return logClick_(body);
  if (body.action === "listContentQueue") return listContentQueue_();
  if (body.action === "listContentQueueAll") return listContentQueueAll_();
  if (body.action === "addContentQueueRow") return addContentQueueRow_(body);
  if (body.action === "writeContentResult") return writeContentResult_(body);
  if (body.action === "listApprovedContent") return listApprovedContent_();
  if (body.action === "markContentDone") return markContentDone_(body);
  if (body.action === "getContentQueueRow") return getContentQueueRow_(body);
  if (body.action === "listRowsMissingItemId") return listRowsMissingItemId_();
  if (body.action === "fillRowFields") return fillRowFields_(body);
  if (body.action === "logDailyVisit") return logDailyVisit_();
  if (body.action === "deleteProductRows") return deleteProductRows_(body);
  if (body.action === "clearContentQueueRow") return clearContentQueueRow_(body);
  if (body.action === "restoreContentQueueRow") return restoreContentQueueRow_(body);

  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
  const data = sheet.getDataRange().getValues();
  const itemIdCol = HEADERS.indexOf("item_id");
  // Mọi trường trong HEADERS đều ghi được (item_id là khóa khớp dòng, không ghi
  // đè lên chính nó). Bản cũ chỉ ghi 8 trường trạng thái và BỎ QUA update nào
  // chưa có dòng trên Sheet — nên sản phẩm duyệt từ app không bao giờ sang
  // được Sheet. Nay: có dòng -> ghi mọi trường được gửi; chưa có dòng ->
  // APPEND dòng mới với mọi trường được gửi.
  const writableFields = HEADERS.filter((h) => h !== "item_id");
  const updates = body.updates || [];

  let updated = 0;
  let appended = 0;
  updates.forEach((update) => {
    if (update.item_id === undefined || update.item_id === "") return;
    const rowIndex = data.findIndex((row, i) => i > 0 && String(row[itemIdCol]) === String(update.item_id));
    if (rowIndex === -1) {
      const newRow = HEADERS.map((h) => (update[h] !== undefined ? update[h] : ""));
      sheet.appendRow(newRow);
      // Đẩy vào `data` để một update trùng item_id khác trong cùng request
      // ghi tiếp vào đúng dòng vừa thêm thay vì append thêm dòng nữa.
      data.push(newRow);
      appended++;
      updated++;
      return;
    }
    const sheetRow = rowIndex + 1;
    writableFields.forEach((field) => {
      if (update[field] !== undefined) {
        const col = HEADERS.indexOf(field) + 1;
        sheet.getRange(sheetRow, col).setValue(update[field]);
      }
    });
    updated++;
  });

  return jsonResponse({ ok: true, updated, appended });
}

function logClick_(body) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName("BaoCaoClick");
  if (!sheet) {
    sheet = ss.insertSheet("BaoCaoClick");
    sheet.appendRow(["Thời gian", "Mã sản phẩm", "Tên sản phẩm"]);
  }
  sheet.appendRow([new Date(), body.item_id || "", body.product_name || ""]);
  return jsonResponse({ ok: true });
}

function logDailyVisit_() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    let sheet = ss.getSheetByName("BaoCaoTruyCap");
    if (!sheet) {
      sheet = ss.insertSheet("BaoCaoTruyCap");
      sheet.appendRow(["Ngày", "Số lượt truy cập"]);
    }
    const today = Utilities.formatDate(new Date(), "GMT+7", "dd/MM/yyyy");
    const asDateText = (v) => (v instanceof Date ? Utilities.formatDate(v, "GMT+7", "dd/MM/yyyy") : String(v));
    const lastRow = sheet.getLastRow();
    let targetRow = -1;
    if (lastRow >= 2) {
      const dateCol = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
      for (let i = 0; i < dateCol.length; i++) {
        if (asDateText(dateCol[i][0]) === today) {
          targetRow = i + 2;
          break;
        }
      }
    }
    if (targetRow === -1) {
      sheet.appendRow([today, 1]);
    } else {
      const countCell = sheet.getRange(targetRow, 2);
      countCell.setValue((Number(countCell.getValue()) || 0) + 1);
    }
    return jsonResponse({ ok: true });
  } finally {
    lock.releaseLock();
  }
}

function listContentQueue_() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(CONTENT_QUEUE_SHEET);
  if (!sheet) return jsonResponse({ ok: false, error: "Không tìm thấy tab " + CONTENT_QUEUE_SHEET });
  const data = sheet.getDataRange().getValues();
  const items = [];
  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    const maSp = row[0], deTai = row[1], doDai = row[2], phongCach = row[3], trangThai = row[5];
    if (!deTai) continue;
    if (trangThai && trangThai !== "Chờ viết") continue;
    items.push({ row: i + 1, ma: maSp, deTai: deTai, doDai: doDai, phongCach: phongCach });
  }
  return jsonResponse({ ok: true, items: items });
}

// Toàn bộ hàng đợi KichBanYTB (mọi trạng thái) — phục vụ Thống kê vận hành
// của app (mục Story / kịch bản YTB). Chỉ đọc, không lọc như listContentQueue_.
function listContentQueueAll_() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(CONTENT_QUEUE_SHEET);
  if (!sheet) return jsonResponse({ ok: false, error: "Không tìm thấy tab " + CONTENT_QUEUE_SHEET });
  const data = sheet.getDataRange().getValues();
  const items = [];
  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    // A=Mã, B=Đề tài, C=Độ dài, D=Phong cách, F=Trạng thái, G=Kịch bản, H=Dự án ID, I=Link video
    items.push({
      row: i + 1,
      ma: row[0] ?? "",
      deTai: row[1] ?? "",
      doDai: row[2] ?? "",
      phongCach: row[3] ?? "",
      trangThai: row[5] ?? "",
      hasScript: !!(row[6] && String(row[6]).trim()),
      projectId: row[7] ?? "",
      videoLink: row[8] ?? "",
    });
  }
  return jsonResponse({ ok: true, items: items });
}

// Thêm MỘT dòng mới vào cuối tab KichBanYTB — chiều Muse → Sheet của mục
// Story 2 chiều: Muse tự tìm đề tài + viết kịch bản rồi điền thẳng vào
// hàng đợi (trạng thái "Đã viết"), chung luồng Chờ viết → Đã viết → Chờ
// duyệt → Đã duyệt → Đã xong với các đề tài chủ app tự dán tay.
function addContentQueueRow_(body) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(CONTENT_QUEUE_SHEET);
  if (!sheet) return jsonResponse({ ok: false, error: "Không tìm thấy tab " + CONTENT_QUEUE_SHEET });
  const topic = String(body.topic || "").trim();
  const script = String(body.script || "");
  if (!topic || !script.trim()) return jsonResponse({ ok: false, error: "Thiếu topic hoặc script" });
  const ma = String(body.ma || "").trim() || ("CLAUDE-" + sheet.getLastRow());
  // A Mã, B Đề tài, C Độ dài, D Phong cách, E (trống), F Trạng thái, G Kịch bản, H/I (trống)
  sheet.appendRow([ma, topic, String(body.length || ""), String(body.style || ""), "", "Đã viết", script, "", ""]);
  return jsonResponse({ ok: true, row: sheet.getLastRow() });
}

function writeContentResult_(body) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(CONTENT_QUEUE_SHEET);
  if (!sheet) return jsonResponse({ ok: false, error: "Không tìm thấy tab " + CONTENT_QUEUE_SHEET });
  const row = Number(body.row);
  if (!row) return jsonResponse({ ok: false, error: "Thiếu row" });
  sheet.getRange(row, 6).setValue("Đã viết - Chờ duyệt"); // cột F
  sheet.getRange(row, 7).setValue(body.kichBan || "");    // cột G
  sheet.getRange(row, 8).setValue(body.projectId || "");  // cột H
  return jsonResponse({ ok: true });
}

function listApprovedContent_() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(CONTENT_QUEUE_SHEET);
  if (!sheet) return jsonResponse({ ok: false, error: "Không tìm thấy tab " + CONTENT_QUEUE_SHEET });
  const data = sheet.getDataRange().getValues();
  const items = [];
  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    const trangThai = row[5], projectId = row[7];
    if (trangThai === "Đã duyệt" && projectId) {
      items.push({ row: i + 1, projectId: projectId });
    }
  }
  return jsonResponse({ ok: true, items: items });
}

function markContentDone_(body) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(CONTENT_QUEUE_SHEET);
  if (!sheet) return jsonResponse({ ok: false, error: "Không tìm thấy tab " + CONTENT_QUEUE_SHEET });
  const row = Number(body.row);
  if (!row) return jsonResponse({ ok: false, error: "Thiếu row" });
  sheet.getRange(row, 6).setValue("Đã xong"); // cột F
  if (body.videoLink) sheet.getRange(row, 9).setValue(body.videoLink); // cột I
  return jsonResponse({ ok: true });
}

function getContentQueueRow_(body) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(CONTENT_QUEUE_SHEET);
  if (!sheet) return jsonResponse({ ok: false, error: "Không tìm thấy tab " + CONTENT_QUEUE_SHEET });
  const row = Number(body.row);
  if (!row) return jsonResponse({ ok: false, error: "Thiếu row" });
  const trangThai = sheet.getRange(row, 6).getValue(); // cột F
  const kichBan = sheet.getRange(row, 7).getValue();   // cột G
  return jsonResponse({
    ok: true,
    item: { kichBan: String(kichBan || ""), trangThai: String(trangThai || "") },
  });
}

function listRowsMissingItemId_() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
  const data = sheet.getDataRange().getValues();
  const itemIdCol = HEADERS.indexOf("item_id");
  const originalUrlCol = HEADERS.indexOf("original_url");
  const productNameCol = HEADERS.indexOf("product_name");
  const shopNameCol = HEADERS.indexOf("shop_name");
  const rows = [];
  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    if (!row[itemIdCol] && (row[originalUrlCol] || row[productNameCol])) {
      rows.push({
        row: i + 1,
        product_name: row[productNameCol] || "",
        original_url: row[originalUrlCol] || "",
        shop_name: row[shopNameCol] || "",
      });
    }
  }
  return jsonResponse({ ok: true, rows: rows });
}

function fillRowFields_(body) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
  const updates = body.updates || [];
  const fillableFields = ["item_id", "image_url", "product_name", "price_reference", "shop_name", "category", "script_text", "niche"];
  let updated = 0;
  updates.forEach((u) => {
    const row = Number(u.row);
    if (!row) return;
    fillableFields.forEach((field) => {
      if (u[field] !== undefined) sheet.getRange(row, HEADERS.indexOf(field) + 1).setValue(u[field]);
    });
    updated++;
  });
  return jsonResponse({ ok: true, updated: updated });
}

// Xóa sản phẩm từ app: xóa hẳn dòng theo item_id, trả lại giá trị cũ để app
// khôi phục được trong 7 ngày. Không có dòng nào thì trả null.
function deleteProductRows_(body) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
    const data = sheet.getDataRange().getValues();
    const itemIdCol = HEADERS.indexOf("item_id");
    const deleted = {};
    const wanted = (body.item_ids || []).map((x) => String(x).trim()).filter((x) => x);
    wanted.forEach((x) => (deleted[x] = null));
    // Từ dưới lên để số dòng phía trên không bị lệch.
    for (let i = data.length - 1; i > 0; i--) {
      const itemId = String(data[i][itemIdCol]).trim();
      if (!itemId || wanted.indexOf(itemId) === -1) continue;
      const values = {};
      HEADERS.forEach((h, idx) => (values[h] = data[i][idx] ?? ""));
      deleted[itemId] = values;
      sheet.deleteRow(i + 1);
    }
    return jsonResponse({ ok: true, deleted: deleted });
  } finally {
    lock.releaseLock();
  }
}

// Xóa nội dung từ app: chỉ làm TRỐNG dòng, không xóa dòng, vì các dự án
// khác đang trỏ theo số dòng.
function clearContentQueueRow_(body) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(CONTENT_QUEUE_SHEET);
  if (!sheet) return jsonResponse({ ok: false, error: "Không tìm thấy tab " + CONTENT_QUEUE_SHEET });
  const row = Number(body.row);
  if (!row || row < 2) return jsonResponse({ ok: false, error: "Thiếu row" });
  const range = sheet.getRange(row, 1, 1, 9);
  const values = range.getValues()[0];
  const topic = String(values[1] || "").trim();
  if (topic && topic !== String(body.topic || "").trim()) return jsonResponse({ ok: false, error: "Dòng " + row + " trên Sheet đã là nội dung khác nên không xóa" });
  range.clearContent();
  return jsonResponse({ ok: true, cleared: values });
}

function restoreContentQueueRow_(body) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(CONTENT_QUEUE_SHEET);
  if (!sheet) return jsonResponse({ ok: false, error: "Không tìm thấy tab " + CONTENT_QUEUE_SHEET });
  const values = (body.values || []).slice(0, 9);
  while (values.length < 9) values.push("");
  let row = Number(body.row);
  const empty = row >= 2 && sheet.getRange(row, 1, 1, 9).getValues()[0].every((v) => v === "");
  if (!empty) row = sheet.getLastRow() + 1; // dòng cũ đã có nội dung khác
  sheet.getRange(row, 1, 1, 9).setValues([values]);
  return jsonResponse({ ok: true, row: row });
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
