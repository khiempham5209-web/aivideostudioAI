/* Kiểu hình của Story (chủ chốt 2026-12-26): chọn mặc định ở Cài đặt ▸ Video
 * (user_settings.image_style), đổi riêng từng dự án ở Cài đặt giao việc
 * (parts_json.imageStyle). Trống = làm theo Bộ quy tắc Story như trước.
 * Hình xem trước: public/assets/styles/<id>.webp. */

/** coloured = người hoặc cả tranh có màu, nên vật điểm nhấn của truyện phải nổi hơn. */
export type ImageStyle = { id: string; name: string; note: string; prompt: string; coloured?: true };

const BW = "Strictly monochrome greyscale; the story's one accent object is the only colour. ";

export const IMAGE_STYLES: ImageStyle[] = [
  { id: "dien-anh", coloured: true, name: "Điện ảnh", note: "Như cảnh phim thật, có màu, giàu cảm xúc",
    prompt: "Candid cinematic film still from a quiet emotional drama, photographed on 35mm film, natural skin texture, unposed, soft film grain, shallow depth of field, moody natural light." },
  { id: "muc-pha-mau", coloured: true, name: "Mực pha màu", note: "Người và đồ vật có màu nhạt, nền trắng xám",
    prompt: "Elegant graphic novel illustration, thin precise black ink linework, open white space. Only the people and the objects they hold carry soft muted natural colour; the whole background, sky and landscape stay in pale grey wash and white paper. Bright, airy, gentle human mood." },
  { id: "chi-pha-mau", coloured: true, name: "Chì pha màu", note: "Tranh chì, chỉ người và đồ vật cầm tay lên màu nhạt",
    prompt: "Highly detailed graphite pencil drawing on white paper, fine cross-hatching, crisp contours, richly detailed surroundings. Only the people and the objects they hold carry soft transparent watercolour tints: natural warm skin, black hair, muted clothes. The whole background, sky and landscape stay pure grey pencil. Matte paper, gentle human mood." },
  { id: "mau-nuoc", coloured: true, name: "Màu nước", note: "Tô màu cả tranh, ấm và tươi",
    prompt: "Clean black ink linework with transparent watercolor washes in soft muted natural colours: warm skin tones, brown, olive green, straw yellow and pale blue-grey, on white paper. Professional storybook illustration, bright and airy, gentle human mood, every area lightly tinted." },
  { id: "chi-chi-tiet", name: "Chì chi tiết", note: "Nét rõ, nhiều chi tiết, nền sáng",
    prompt: BW + "Hand-drawn graphite pencil illustration on white paper, precise confident linework with many small details, crisp contours, delicate cross-hatching in the shadows, clear foreground and background. Bright balanced light, bare paper highlights, smooth clean skin, dark pencil only in hair and thin accents, matte and dry, nothing shiny." },
  { id: "chi-dam", name: "Chì đậm", note: "Chì tả kỹ, mảng xám sâu, tương phản mạnh",
    prompt: BW + "Masterful highly detailed graphite pencil drawing, crisp sharp lines, dense fine cross-hatching that follows the forms, full tonal range of greys, individually drawn strands of hair, woven fabric texture, folds and stitches, richly detailed surroundings, matte paper, gentle human mood, no large solid black areas." },
  { id: "chi-mem", name: "Chì mềm", note: "Nhẹ, thoáng, ít chi tiết",
    prompt: BW + "Hand-drawn graphite pencil illustration on textured white paper, visible pencil strokes, soft smudged shading, fine art storybook quality. High-key, bright and airy, mostly white paper and light greys, gentle and warm mood." },
  { id: "muc-sach", name: "Mực sạch", note: "Nét mảnh, gọn, nhiều khoảng sáng",
    prompt: BW + "Elegant European graphic novel illustration, thin precise ink linework, open white space, one flat layer of pale grey wash, restrained professional composition. High-key, bright and airy." },
  { id: "muc-loang", name: "Mực loang", note: "Màu nước xám, mềm và thơ",
    prompt: BW + "Loose ink wash and watercolor illustration in diluted greys on cold-press paper, soft bleeding edges, light brush lines, poetic. High-key, bright and airy." },
  { id: "muc-dam", name: "Mực đậm", note: "Tối, nhiều mảng đen, hợp truyện hồi hộp",
    prompt: BW + "Seinen manga illustration, detailed expressive pen and ink with varied line weight, fine hatching and cross-hatching, rich solid blacks, soft grey ink wash, delicate realistic faces full of emotion, detailed background with depth." },
];

export function cleanImageStyle(value: unknown): string | null {
  return IMAGE_STYLES.find((s) => s.id === value)?.id ?? null;
}

/** Một dòng quy tắc cho lệnh có vẽ hình; null = dự án làm theo Bộ quy tắc Story. */
export function imageStyleRule(value: unknown): { source: string; text: string } | null {
  const style = IMAGE_STYLES.find((s) => s.id === value);
  if (!style) return null;
  return {
    source: "Kiểu hình của dự án",
    text: `Vẽ MỌI hình của dự án theo kiểu "${style.name}" (${style.note}). Chép nguyên văn đoạn này vào đầu mọi prompt hình và clip: "${style.prompt}" `
      + "Quy tắc khác nói khác về nét vẽ, màu hay chất liệu thì theo kiểu này; các phần còn lại của quy tắc đó vẫn giữ. "
      + (style.coloured ? "Vật màu điểm nhấn của truyện vẫn phải có và là màu đậm, rực nhất trong tranh; mọi màu khác nhạt hơn nó. Chữ K ở góc lấy đúng màu của vật đó. " : "")
      + "Không để khoảng trời hay mảng nền trống trơn: trời có mây, có thể thêm vài cánh chim ở xa.",
  };
}
