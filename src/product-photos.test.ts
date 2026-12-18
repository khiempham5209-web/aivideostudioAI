import { describe, expect, it } from "vitest";
import { productPhotoOrder, setPhotoRole, warehousePhotos, type ProductPhoto } from "./product-photos.js";

const photo = (assetId: string, role: string): ProductPhoto => ({ assetId, role, fileName: `${assetId}.png`, mimeType: "image/png", filePath: `r2://${assetId}`, addedAt: "" });
const product = { image_url: "https://x/bia.jpg", media_urls: '["https://x/2.jpg","https://x/v.mp4","https://x/bia.jpg"]' };

describe("product photos", () => {
  it("keeps exactly one main photo", () => {
    const next = setPhotoRole([photo("a", "main"), photo("b", "detail")], "b", "main");
    expect(next.map((p) => p.role)).toEqual(["angle", "main"]);
    expect(setPhotoRole(next, "", "main").some((p) => p.role === "main")).toBe(false);
  });
  it("skips videos and repeats in the warehouse gallery", () => {
    expect(warehousePhotos(product)).toEqual(["https://x/bia.jpg", "https://x/2.jpg"]);
  });
  it("uses the owner's main photo, then the warehouse cover, then the first upload", () => {
    const order = (photos: ProductPhoto[], p?: typeof product) => productPhotoOrder("p1", { productPhotos: photos }, p)?.photos;
    expect(order([photo("a", "main"), photo("b", "use")], product)).toMatchObject({ anhChuan: { assetId: "a" }, anhThem: [{ assetId: "b", loai: "Đang dùng" }, { url: "https://x/bia.jpg" }, { url: "https://x/2.jpg" }] });
    expect(order([photo("b", "use")], product)).toMatchObject({ anhChuan: { url: "https://x/bia.jpg" }, anhThem: [{ assetId: "b" }, { url: "https://x/2.jpg" }] });
    expect(order([photo("b", "use")])).toMatchObject({ anhChuan: { assetId: "b", loai: "Ảnh chuẩn" }, anhThem: [] });
    expect(order([])).toBeUndefined();
  });
});
