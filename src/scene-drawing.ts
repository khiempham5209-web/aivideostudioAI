/* Tranh cảnh do máy này vẽ (chủ chốt 2026-12-27): dàn nhân vật trước, chủ duyệt,
 * rồi vẽ mọi cảnh từ đúng ảnh mẫu đó bằng scripts/scene-drawing.py (ComfyUI +
 * FLUX.2 Klein trong AI-tao-hinh). Chữ trong tranh do app in, không để máy vẽ.
 * File này chỉ đọc kịch bản thành lệnh vẽ và chạy bộ vẽ; lưu kết quả ở api.ts. */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { checkLocalMaker, findMakerRoot } from "./local-maker.js";
import { IMAGE_STYLES } from "./image-styles.js";
import type { SceneActing } from "./scene-acting.js";
import { thirds, clipZones } from "./story-visuals.js";

export interface CastPerson { name: string; look: string }

const TITLES = "Ông|Bà|Thầy|Cô|Chú|Bác|Anh|Chị|Em|Cụ|Dì|Cậu|Bé";
const word = (name: string) => `(?<![\\p{L}])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}])`;
/** "Thầy Quang" → "Quang": lời tả có lúc gọi kèm danh xưng, có lúc không. */
export const bareName = (name: string) => name.trim().replace(new RegExp(`^(?:${TITLES})\\s+(?=\\p{Lu})`, "iu"), "");

/** Nhân vật ghi sẵn trong mô tả hình ("KHÓA NHÂN VẬT: Nam 18 tuổi, … Bảo 18 tuổi, …"). */
export function readCast(visuals: string[]): CastPerson[] {
  const text = visuals.find((v) => /KHÓA NHÂN VẬT/i.test(v)) ?? "";
  const block = (text.split(/KHÓA NHÂN VẬT\s*[^:.]{0,40}:/i)[1] ?? "").split(/MÔ TẢ CẢNH|Nhân vật phụ|Chỉ thay đổi|\n\s*\n/)[0];
  const out: CastPerson[] = [];
  for (const line of block.split(/(?<=[.;])\s+(?=\p{Lu})|\n+/u)) {
    const m = new RegExp(`^[\\s\\-•*]*((?:(?:${TITLES})\\s+)?\\p{Lu}\\p{L}*(?:\\s+\\p{Lu}\\p{L}*){0,3})\\s*[:,(–—-]?\\s*((?:khoảng|tầm|chừng|ngoài|gần)?\\s*\\d{1,2}\\s*tuổi.*)$`, "u").exec(line.trim());
    if (m && !out.some((p) => p.name === m[1])) out.push({ name: m[1], look: m[2].trim().replace(/[.;]+$/, "") });
    else if (!m && out.length && line.trim()) out[out.length - 1].look += `. ${line.trim().replace(/[.;]+$/, "")}`;
  }
  return out;
}

/** Phần riêng của một cảnh, bỏ đoạn khóa nét và khóa nhân vật lặp ở mọi cảnh. */
export function sceneText(visual: string): string {
  // Chữ hoa thật: phần khóa nét cũng nhắc "mô tả cảnh" giữa câu.
  const at = [...visual.matchAll(/MÔ TẢ CẢNH\s*\d*\s*[—–:.-]+\s*/g)].at(-1);
  return (at ? visual.slice(at.index + at[0].length) : visual).trim();
}

/** Chữ phải hiện trong tranh: đoạn trong “ ” đi sau hiện / ghi / với / dòng… */
export function sceneWords(text: string): { labels: string[]; rest: string } {
  const labels: string[] = [];
  let rest = text.replace(/(?:(?:cạnh|phía trên|phía dưới|bên cạnh)[^,.;“"]{0,12} )?(?:hiện|ghi|viết|với|dòng|chữ|số|nhãn|tiêu đề|in)[^.;:“"]{0,60}[:]?\s*[“"][^”"]+[”"](?:(?:,| và| hoặc)[^.;“"]{0,40}[“"][^”"]+[”"])*/giu, (hit) => {
    for (const q of hit.matchAll(/[“"]([^”"]+)[”"]/g)) { const t = q[1].trim(); if (t && !labels.includes(t)) labels.push(t); }
    return "để trống trơn, chưa có chữ";
  });
  rest = rest.replace(/[“"][^”"]*[”"]/g, "").replace(/(?:,? ?ngoài ra )?(?:không|Không) (?:chữ|kèm chữ|ghi|có chữ|có số|thêm|số liệu|chữ số)[^,.;:]*/g, "");
  return { labels: labels.slice(0, 3), rest: rest.replace(/\s+([,.;:])/g, "$1").replace(/ {2,}/g, " ").trim() };
}

const PLACES = "phòng|nhà|mẹ|bố|cha|tin nhắn|trường|balo|bàn|điện thoại|máy tính";
/** Ai có mặt trong cảnh, theo thứ tự được nhắc. "Phòng của Nam" không phải là Nam có mặt. */
export function whoIsIn(text: string, cast: CastPerson[]): CastPerson[] {
  const names = cast.map((p) => bareName(p.name));
  const clean = text.replace(/lan can/gi, "tay vịn")
    .replace(new RegExp(`(?<![\\p{L}])(?:${PLACES})(?: \\p{L}+){0,2} (?:của |nhà )?(?:(?:${TITLES}) )?(?:${names.join("|") || "\\0"})(?![\\p{L}])`, "giu"), "")
    .replace(/(?<![\p{L}])[^,.;]*(?:không xuất hiện|không có mặt|vắng mặt)[^,.;]*/gu, "");
  const here = cast.map((p, i) => ({ p, at: clean.search(new RegExp(word(names[i]), "u")) })).filter((x) => x.at >= 0).sort((a, b) => a.at - b.at).slice(0, 4).map((x) => x.p);
  if (here.length || !/(?<![\p{L}])(?:cậu|cô|ông|bà|anh)(?![\p{L}])/u.test(clean)) return here;
  // "Phòng Nam buổi tối, cậu ngồi ở bàn": người đó chính là chủ căn phòng.
  return cast.map((p, i) => ({ p, at: text.search(new RegExp(word(names[i]), "u")) })).filter((x) => x.at >= 0).sort((a, b) => a.at - b.at).slice(0, 1).map((x) => x.p);
}

const FACE = /mặt|mắt|miệng|môi|vẻ |cúi đầu|ngẩng|quay (?:lại|đầu)|nhìn/i;
const EXTRAS = /đám đông|học sinh|bạn học|phụ huynh|cán bộ|người (?:nghe|khác|bạn|phụ|qua|lớn|mẹ|bố)|hai người|ba người|nhóm|giám thị|(?:bố|mẹ) (?:cô|cậu|em)/i;
/** Cận cảnh điện thoại, tờ giấy: chỉ có bàn tay, đưa ảnh mẫu vào là máy tự vẽ thêm người. */
export const isObjectShot = (text: string) => /^(?:siêu )?(?:cận cảnh|cận|đặc tả|macro|chi tiết)\s+(?:cực gần\s+)?(?:(?:chiếc|cái|một|tờ|trang|cuốn)\s+)?(?:màn hình|điện thoại|giấy|tờ|trang|sổ|bảng điểm|bàn phím|laptop|thông báo)/iu.test(text.trim());
/** Bỏ các vế tả người ở phía sau: trong cảnh đồ vật họ chỉ làm máy vẽ thêm khuôn mặt. */
const withoutFaces = (text: string) => text.split(/(?<=[.;])\s+/).map((s) => s.split(/,\s*/).filter((c) => !/mặt|mắt|miệng|môi|vẻ |mờ ở (?:hậu|tiền) cảnh|sững/i.test(c)).join(", ")).filter((s) => s.length > 3).join(" ");

export interface DrawStyle { prompt: string; coloured: boolean }
const HOUSE_STYLE = "Black and white comic ink illustration: clean thin outlines, solid black hair, very light flat grey shading, lots of white, airy bright look, detailed background drawn in thinner lighter grey lines. Everything is strictly greyscale except one single small red object.";
/** Kiểu hình của dự án; "Mặc định gốc" = nét mực đen của Bộ quy tắc Story. */
export function drawStyle(imageStyle: unknown): DrawStyle {
  const s = IMAGE_STYLES.find((x) => x.id === imageStyle);
  return s ? { prompt: s.prompt, coloured: s.coloured === true } : { prompt: HOUSE_STYLE, coloured: false };
}
const NO_WORDS = "No text, no letters, no numbers, no speech bubbles, no watermark.";

export function castPrompt(person: CastPerson, style: DrawStyle): string {
  const age = Number(/\d{1,2}/.exec(person.look)?.[0]) || 0;
  const old = age >= 60 ? " Clearly an elderly person: deep wrinkles, grey or white hair." : age >= 46 ? " Clearly middle-aged, not young: wrinkles beside the mouth and eyes, fuller face, some grey hair." : age >= 36 ? " A mature adult around that age, not young and not old, faint lines beside the mouth." : "";
  return `Character sheet of exactly one Vietnamese person: ${person.look}.${old} Left side: full body standing, front view, arms relaxed, calm neutral face, mouth closed. `
    + `Right side: large close-up portrait of the very same person, front view, same hair and same clothes, calm, mouth closed. Natural adult proportions, realistic face. `
    + `${style.prompt.replace(/ Everything is strictly greyscale except[^.]*\./, " Strictly greyscale.")} Plain pure white background, no furniture, no props. ${NO_WORDS}`;
}

export interface ScenePlan { text: string; /** Cách viết khác của cùng cảnh, dùng khi vẽ ra sai số người. */ others: string[]; people: CastPerson[]; labels: string[]; alone: boolean; /** Số người phải có trong tranh, 0 = không đếm (có học sinh, đám đông ở nền). */ count: number }
/** Lệnh vẽ một cảnh. */
export function scenePlan(visual: string, cast: CastPerson[], style: DrawStyle): ScenePlan {
  const { labels, rest } = sceneWords(sceneText(visual));
  const object = isObjectShot(rest), people = object ? [] : whoIsIn(rest, cast);
  let text = (object ? withoutFaces(rest) : rest).replace(/lan can/gi, "tay vịn");
  // Tên chỉ đứng ở "phòng Nam, cậu…": gọi thẳng tên cho máy biết là ai.
  if (people.length === 1) text = text.replace(/(?<![\p{L}])(?:cậu|cô|ông|bà|anh)(?![\p{L}])(?=\s+(?:ngồi|đứng|nằm|đi|bước|cúi|ngả|dựa))/u, bareName(people[0].name));
  if (object) for (const p of cast) text = text.replace(new RegExp(`(?:(?:${TITLES}) )?${word(bareName(p.name))}`, "giu"), "nhân vật");
  people.forEach((p, i) => { text = text.replace(new RegExp(`(?<!(?:phòng|nhà|của) )(?:(?:${TITLES}|${TITLES.toLowerCase()}) )?${word(bareName(p.name))}`, "u"), `\u0001${i}\u0002`); });
  // Điền lời tả sau cùng: lời tả của người này có thể nhắc tên người kia.
  text = text.replace(/\u0001(\d)\u0002/g, (_, i) => `${bareName(people[Number(i)].name)} (người trong ảnh ${Number(i) + 1}: ${people[Number(i)].look})`);
  const keep = people.length ? "Mỗi nhân vật giữ y hệt ảnh mẫu của mình: đúng mặt, tóc, tuổi, vóc dáng, quần áo; không trộn người này với người kia, mỗi người chỉ xuất hiện đúng một lần. "
    : object ? "Only a hand and the object, no face, no whole person. " : "";
  const said = /(hai|ba|bốn) (?:người|mẹ con|bố con|cha con)/iu.exec(rest)?.[1].toLowerCase(), crowd = EXTRAS.test(rest.replace(/(hai|ba|bốn) người/giu, "")) || (said !== undefined && { hai: 2, ba: 3 }[said] !== people.length) || /qua vai|ảnh (?:chụp|gia đình)|khung ảnh/i.test(rest), count = crowd ? 0 : people.length;
  // Bộ vẽ hay vẽ một người hai lần. Không cách viết nào đúng ở mọi cảnh, nên mỗi lần vẽ lại đổi sang cách khác.
  const tail = `${style.prompt} One single full-frame picture. ${people.length ? "Same drawing style as the reference images. " : ""}`, tidy = (t: string) => t.replace(/\s+/g, " ").trim();
  return {
    text: tidy(`${keep}${text} ${tail}${NO_WORDS}`),
    others: count < 2 ? [] : [tidy(`Cả tranh chỉ có đúng ${count} người. ${keep}${text} ${tail}${NO_WORDS} There are exactly ${count} people in the whole picture: no other person, nobody appears twice.`)],
    people, labels, count, alone: people.length === 1 && !EXTRAS.test(rest) && !/qua vai|mờ ở (?:hậu|tiền) cảnh/i.test(rest),
  };
}

/** Cảnh nào cử động: chỉ cảnh một người, thấy mặt; chia đều đầu, giữa, cuối. */
export function pickActing(scenes: Array<{ visual: string; voice: string }>, plans: ScenePlan[], target: number): Map<number, SceneActing> {
  const out = new Map<number, SceneActing>();
  const fits = scenes.map((s, i) => plans[i].alone && FACE.test(sceneText(s.visual)) && !/quay lưng|từ phía sau|sau lưng|toàn cảnh|che mặt/i.test(sceneText(s.visual)));
  const quota = thirds(Math.min(target, scenes.length));
  clipZones(scenes.length).forEach(([from, to], z) => {
    const open = scenes.map((_, i) => i + 1).filter((n) => n >= from && n <= to && fits[n - 1]), want = Math.min(quota[z], open.length);
    const picked = new Set(Array.from({ length: want }, (_, k) => open[Math.floor((k * open.length) / want)]));
    for (const n of picked) {
      const mood = /(?:vẻ mặt|gương mặt|khuôn mặt|nét mặt|ánh mắt|mắt|vẻ)\s[^,.;]{3,80}/i.exec(sceneText(scenes[n - 1].visual))?.[0] ?? "calm, thoughtful";
      out.set(n, { people: [{ who: "the only person in the picture", mood, speaks: /^\s*[“"][^”"]+[”"][.!?…]*\s*$/.test(scenes[n - 1].voice) }] });
    }
  });
  return out;
}

/** Cỡ vẽ và cỡ nộp theo tỉ lệ video. */
export function drawSize(aspect: string): { width: number; height: number; size: [number, number] } {
  if (aspect === "9:16") return { width: 768, height: 1344, size: [1080, 1920] };
  if (aspect === "1:1") return { width: 1024, height: 1024, size: [1080, 1080] };
  return { width: 1344, height: 768, size: [1920, 1080] };
}

export interface DrawItem { id: string; text: string; refs: string[]; width: number; height: number; size: [number, number]; seed: number; out: string; labels?: string[]; mark?: boolean; people?: number; others?: string[] }

/** Chạy bộ vẽ; onItem chạy lần lượt theo từng tranh. Trả về lý do nếu bộ vẽ không chạy được. */
export async function runDrawing(items: DrawItem[], coloured: boolean, dir: string, onItem: (id: string, ok: boolean, why: string, heads?: number) => Promise<void>, stopped: () => boolean): Promise<string> {
  const root = findMakerRoot(process.cwd(), "drawing"), state = (await checkLocalMaker()).drawing;
  if (!root || !state.ok) return state.text;
  const comfy = join(root, "AI-tao-hinh", "ComfyUI"), file = join(dir, "drawing-job.json");
  await writeFile(file, JSON.stringify({ comfy, coloured, items }));
  let tail = "", ended = 0, chain = Promise.resolve();
  await new Promise<void>((done) => {
    const proc = spawn(join(comfy, "python_embeded", "python.exe"), ["-X", "utf8", resolve("scripts", "scene-drawing.py"), file], { windowsHide: true });
    const watch = setInterval(() => { if (stopped()) proc.kill(); }, 1500);
    let rest = "";
    proc.stdout.on("data", (d: Buffer) => {
      rest += d.toString("utf8");
      const lines = rest.split("\n");
      rest = lines.pop() ?? "";
      for (const line of lines) {
        let m: { id?: string; ok?: boolean; why?: string; heads?: number };
        try { m = JSON.parse(line) as typeof m; } catch { continue; }
        if (!m.id || m.ok === undefined) continue;
        ended += 1;
        const { id, ok, why, heads } = m;
        const made = items.find((i) => i.id === id);
        chain = chain.then(() => onItem(id, ok && !!made && existsSync(made.out), why ?? "", heads)).catch((e) => { tail = e instanceof Error ? e.message : String(e); proc.kill(); });
      }
    });
    proc.stderr.on("data", (d: Buffer) => { tail = (tail + d.toString("utf8")).slice(-600); });
    const end = () => { clearInterval(watch); done(); };
    proc.on("error", (e) => { tail = e.message; end(); });
    proc.on("close", end);
  });
  await chain;
  await rm(file, { force: true });
  return ended >= items.length || stopped() ? "" : tail.trim().split("\n").pop() || "Bộ vẽ dừng giữa chừng";
}
