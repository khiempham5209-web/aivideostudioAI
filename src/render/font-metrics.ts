import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** Letter widths read straight from the font files, so the exporter can put
 *  each letter of a curved or letter-by-letter animated text where the preview
 *  (which measures with the browser) puts it. */
interface Face { family: string; bold: boolean; italic: boolean; width(code: number): number; has(code: number): boolean; ratio: number }

function readFace(file: string): Face | null {
  const b = readFileSync(file);
  const base = b.toString("latin1", 0, 4) === "ttcf" ? b.readUInt32BE(12) : 0;
  const tables = new Map<string, number>();
  const count = b.readUInt16BE(base + 4);
  for (let i = 0; i < count; i++) {
    const at = base + 12 + i * 16;
    tables.set(b.toString("latin1", at, at + 4), b.readUInt32BE(at + 8));
  }
  const head = tables.get("head"), hhea = tables.get("hhea"), hmtx = tables.get("hmtx"), cmap = tables.get("cmap"), name = tables.get("name"), os2 = tables.get("OS/2");
  if (head === undefined || hhea === undefined || hmtx === undefined || cmap === undefined || name === undefined || os2 === undefined) return null;
  const em = b.readUInt16BE(head + 18), metrics = b.readUInt16BE(hhea + 34), selection = b.readUInt16BE(os2 + 62);
  let family = "";
  const names = b.readUInt16BE(name + 2), strings = name + b.readUInt16BE(name + 4);
  for (let i = 0; i < names && !family; i++) {
    const at = name + 6 + i * 12;
    if (b.readUInt16BE(at) !== 3 || b.readUInt16BE(at + 6) !== 1 || b.readUInt16BE(at + 4) !== 0x409) continue;
    const from = strings + b.readUInt16BE(at + 10);
    family = Buffer.from(b.subarray(from, from + b.readUInt16BE(at + 8))).swap16().toString("utf16le");
  }
  let table = 0, wide = false;
  const subs = b.readUInt16BE(cmap + 2);
  for (let i = 0; i < subs; i++) {
    const at = cmap + 4 + i * 8, sub = cmap + b.readUInt32BE(at + 4), format = b.readUInt16BE(sub);
    if (format === 12) { table = sub; wide = true; break; }
    if (format === 4 && b.readUInt16BE(at) !== 1) table = sub;
  }
  if (!family || !table) return null;
  const glyph = (code: number): number => {
    if (wide) {
      const groups = b.readUInt32BE(table + 12);
      let lo = 0, hi = groups - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1, at = table + 16 + mid * 12;
        if (code < b.readUInt32BE(at)) hi = mid - 1;
        else if (code > b.readUInt32BE(at + 4)) lo = mid + 1;
        else return b.readUInt32BE(at + 8) + code - b.readUInt32BE(at);
      }
      return 0;
    }
    if (code > 0xffff) return 0;
    const segs = b.readUInt16BE(table + 6), ends = table + 14, starts = ends + segs + 2, deltas = starts + segs, offsets = deltas + segs;
    for (let i = 0; i < segs; i += 2) {
      if (code > b.readUInt16BE(ends + i)) continue;
      const start = b.readUInt16BE(starts + i);
      if (code < start) return 0;
      const offset = b.readUInt16BE(offsets + i), delta = b.readUInt16BE(deltas + i);
      if (!offset) return (code + delta) & 0xffff;
      const g = b.readUInt16BE(offsets + i + offset + (code - start) * 2);
      return g ? (g + delta) & 0xffff : 0;
    }
    return 0;
  };
  return {
    family, bold: (selection & 32) !== 0, italic: (selection & 1) !== 0,
    ratio: (b.readUInt16BE(os2 + 74) + b.readUInt16BE(os2 + 76)) / em,
    has: (code) => glyph(code) !== 0,
    width: (code) => b.readUInt16BE(hmtx + Math.min(glyph(code), metrics - 1) * 4) / em,
  };
}

let faces: Map<string, Face[]> | undefined;
export function fontFaces(): Map<string, Face[]> {
  if (faces) return faces;
  faces = new Map();
  for (const dir of [join(process.env.WINDIR ?? "C:/Windows", "Fonts")]) {
    let files: string[] = [];
    try { files = readdirSync(dir); } catch { /* not on Windows */ }
    for (const file of files) {
      if (!/\.(ttf|otf|ttc)$/i.test(file)) continue;
      try {
        const face = readFace(join(dir, file));
        if (!face) continue;
        const key = face.family.toLowerCase();
        faces.set(key, [...(faces.get(key) ?? []), face]);
      } catch { /* a font this reader does not understand is measured as Arial */ }
    }
  }
  return faces;
}

/** Width of one letter at size 1. */
export function letterWidth(family: string, bold: boolean, italic: boolean, letter: string): number {
  const list = fontFaces().get(family.toLowerCase()) ?? fontFaces().get("arial") ?? [];
  const face = list.find((f) => f.bold === bold && f.italic === italic) ?? list.find((f) => f.bold === bold) ?? list[0];
  return face ? face.width(letter.codePointAt(0) ?? 32) : 0.55;
}
