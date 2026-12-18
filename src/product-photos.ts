// Ảnh sản phẩm chủ thêm vào dự án AFF (chủ chốt 2026-12-18). Một ảnh là ẢNH
// CHUẨN: hình dáng, màu, logo theo đúng ảnh đó. Ảnh còn lại chỉ cho agent biết
// thêm góc, chi tiết, cách dùng để cảnh đa dạng mà sản phẩm không lệch.

export const PRODUCT_PHOTO_ROLES: Record<string, string> = {
  main: "Ảnh chuẩn", angle: "Góc khác", detail: "Chi tiết", use: "Đang dùng", size: "Kích thước",
};
export const MAX_PRODUCT_PHOTOS = 10;

export interface ProductPhoto { assetId: string; fileName: string; mimeType: string; filePath: string; role: string; addedAt: string }
type Dict = Record<string, unknown>;

export function productPhotosOf(parts: Dict): ProductPhoto[] {
  return (Array.isArray(parts.productPhotos) ? parts.productPhotos as ProductPhoto[] : []).filter((p) => p && typeof p.assetId === "string");
}

/** Đổi loại một ảnh. Chỉ có một ảnh chuẩn; assetId trống = dùng ảnh trong kho. */
export function setPhotoRole(photos: ProductPhoto[], assetId: string, role: string): ProductPhoto[] {
  return photos.map((p) => {
    if (p.assetId === assetId) return { ...p, role };
    return role === "main" && p.role === "main" ? { ...p, role: "angle" } : p;
  });
}

/** Ảnh sản phẩm trong kho (ảnh bìa trước, bỏ video). */
export function warehousePhotos(product: { image_url?: string | null; media_urls?: string | null } | undefined): string[] {
  const urls = [product?.image_url ?? "", ...String(product?.media_urls ?? "").split(/[\s,"[\]]+/)];
  return [...new Set(urls.filter((u) => /^https?:/.test(u) && !/\.(mp4|mov|webm|m3u8)(\?|$)/i.test(u)))].slice(0, 6);
}

/** Phần đưa vào lệnh giao agent; null khi dự án chưa có ảnh nào. */
export function productPhotoOrder(projectId: string, parts: Dict, product: Parameters<typeof warehousePhotos>[0]) {
  const own = productPhotosOf(parts);
  const stock = warehousePhotos(product);
  if (!own.length && !stock.length) return null;
  const ref = (p: ProductPhoto) => ({ loai: PRODUCT_PHOTO_ROLES[p.role] ?? PRODUCT_PHOTO_ROLES.angle, assetId: p.assetId, fileName: p.fileName });
  const main = own.find((p) => p.role === "main") ?? (stock.length ? undefined : own[0]);
  const photos = {
    anhChuan: main ? { ...ref(main), loai: PRODUCT_PHOTO_ROLES.main } : { loai: PRODUCT_PHOTO_ROLES.main, url: stock[0] },
    anhThem: [...own.filter((p) => p !== main).map(ref), ...stock.slice(main ? 0 : 1).map((url) => ({ loai: "Ảnh trong kho", url }))],
    cachTai: `Ảnh có assetId: GET /api/bridge/projects/${projectId}/assets/<assetId>/download → { url }. Ảnh có url: tải thẳng.`,
  };
  const rules = [
    "Sản phẩm trong MỌI khung hình, clip, thumbnail là cùng một món như productPhotos.anhChuan: đúng hình dáng, màu, họa tiết, logo, số bộ phận, tỉ lệ kích thước.",
    "productPhotos.anhThem là cùng sản phẩm đó, chỉ dùng để biết góc khác, chi tiết, cách dùng. Ảnh nào khác màu hoặc khác mẫu với ảnh chuẩn thì theo ảnh chuẩn.",
    "Mỗi lần tạo hình phải đưa ảnh chuẩn vào làm ảnh tham chiếu, kèm tối đa một ảnh thêm hợp với cảnh đó. Không tạo sản phẩm chỉ từ mô tả chữ, không trộn nhiều ảnh thành một sản phẩm mới.",
    "Đa dạng bằng góc máy, tay cầm, hành động, bố cục. Không đa dạng bằng cách đổi sản phẩm. Mặt nào không có trong ảnh thì tránh quay mặt đó, không tự bịa.",
    "Không lấy theo bối cảnh, chữ quảng cáo, khung viền, nhãn sàn bán hàng có trong ảnh sản phẩm.",
    "Trước khi nộp, đặt kết quả cạnh ảnh chuẩn để so. Lệch hình dáng, màu hoặc logo thì làm lại, không nộp bản lệch.",
  ].map((text) => ({ source: "Đúng sản phẩm", text }));
  return { photos, rules };
}
