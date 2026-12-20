import type { TimelineClipRecord, TimelineTrackRecord } from "../storage/db.js";
import type { ClipState, Flyer, PathStep, TextLook, TimelineFxApi } from "./timeline-fx.js";
import { letterWidth } from "./font-metrics.js";

/** Text and subtitle clips as one .ass file. libass finds the real Windows
 *  fonts (drawtext had none, so Vietnamese letters came out as boxes) and can
 *  move, scale and rotate text. Sizes in the editor are pixels of a 660 px
 *  high frame; PlayRes is the output size, so everything scales by height/660. */
/** \blur of libass against the standard deviation of a css blur. */
const BLUR = 1;
export function buildTimelineAss(
  fx: TimelineFxApi,
  textClips: TimelineClipRecord[],
  subtitleClips: TimelineClipRecord[],
  subtitleTrack: TimelineTrackRecord | undefined,
  width: number,
  height: number,
  fps: number,
  flyers: Flyer[] = [],
): string {
  const k = height / 660;
  const events: string[] = [];
  const two = (n: number) => String(n).padStart(2, "0");
  const time = (sec: number) => {
    const cs = Math.max(0, Math.round(sec * 100));
    return `${Math.floor(cs / 360000)}:${two(Math.floor(cs / 6000) % 60)}:${two(Math.floor(cs / 100) % 60)}.${two(cs % 100)}`;
  };
  const hex = (color: string, fallback = "ffffff") => {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(color || "").trim());
    const v = (m ? m[1] : fallback).toUpperCase();
    return `&H${v.slice(4, 6)}${v.slice(2, 4)}${v.slice(0, 2)}&`;
  };
  const alpha = (opacity: number) => `&H${Math.round((1 - Math.min(1, Math.max(0, opacity))) * 255).toString(16).padStart(2, "0").toUpperCase()}&`;
  // "{" opens an override block and "\" a code in ASS; neither can be escaped.
  const lines = (text: string) => text.replace(/\\/g, "⧵").replace(/\{/g, "(").replace(/\}/g, ")").replace(/\n/g, "\\N");
  const r1 = (n: number) => Math.round(n * 10) / 10;

  type Look = Omit<TextLook, "text" | "shape" | "shapeC" | "shapeA">;
  const emit = (layer: number, from: number, to: number, look: Look, text: string, cx: number, cy: number, st: ClipState, opacity: number) => {
    const o = opacity * st.o;
    if (o <= 0.003 || to - from < 0.005) return;
    const size = look.size * look.font.ratio * k * st.s;
    const wrap = (width * look.width * st.s) / 100;
    // An event margin of 0 means "use the style's", so keep it off zero.
    const margin = Math.round((width - wrap) / 2) || 1;
    let body: string;
    if (st.c < 1) {
      const chars = [...text];
      const n = Math.round(chars.length * st.c);
      body = `${lines(chars.slice(0, n).join(""))}{\\alpha&HFF&}${lines(chars.slice(n).join(""))}`;
    } else if (st.k >= 0) {
      const words = text.split(/(\s+)/);
      const total = words.filter((w) => w.trim()).length;
      const lit = Math.min(total - 1, Math.floor(st.k * total));
      let i = 0;
      body = words.map((w) => (w.trim() && i++ === lit ? `{\\1c${hex(look.lit)}}${lines(w)}{\\1c${hex(look.color)}}` : lines(w))).join("");
    } else body = lines(text);
    const common = `\\an5\\pos(${r1(cx + st.x * width)},${r1(cy + st.y * height)})\\fn${look.font.name}\\fs${r1(size)}\\b${look.bold ? 1 : 0}\\i${look.italic ? 1 : 0}`
      + `\\fsp${r1(look.spacing * k * st.s)}\\frz${r1(-st.r)}\\1c${hex(look.color)}`;
    const add = (lay: number, style: string, tags: string) => events.push(`Dialogue: ${lay},${time(from)},${time(to)},${style},,${margin},${margin},0,,{${common}${tags}}${body}`);
    const blur = st.b > 0.2 ? `\\blur${r1((st.b * Math.min(width, height)) / 1080 / 2)}` : "";
    const stroke = r1(look.strokeW * k * st.s);
    if (look.bg && look.bgA > 0.01) {
      add(layer, "Box", `\\3c${hex(look.strokeC, "000000")}\\4c${hex(look.bg, "000000")}\\1a&HFF&\\3a&HFF&\\4a${alpha(look.bgA * o)}\\bord0\\shad${r1(look.pad * k * st.s)}`);
    }
    if (look.glow) {
      const g = 2.2 * k * st.s;
      for (const f of [2.4, 1]) add(layer + 1, "Plain", `\\3c${hex(look.glow)}\\1a&HFF&\\3a${alpha(o * 0.85)}\\4a&HFF&\\bord${r1(g * f)}\\shad0\\blur${r1(g * f * 1.2)}`);
    }
    const shade = look.shadow ? r1(1.5 * k * st.s) : 0;
    add(layer + 2, "Plain", `\\3c${hex(look.strokeC, "000000")}\\4c&H000000&\\1a${alpha(o)}\\3a${alpha(o)}\\4a${alpha(shade ? o * 0.55 : 0)}\\bord${stroke}\\shad${shade}${blur}`);
  };

  // ---------- drawings: \p4 takes eighths of a pixel ----------
  // Placed by its box, which libass takes to start at 0,0.
  const drawing = (path: PathStep[], size = 1) => {
    const box = fx.pathBox(path);
    return path.map((c) => `${c[0]} ${c.slice(1).map((v, i) => Math.round((Number(v) - (i % 2 ? box.t : box.l)) * size * 8)).join(" ")}`).join(" ");
  };
  const plot = (layer: number, from: number, to: number, path: PathStep[], color: string, o: number, x: number, y: number, r: number, scale: number, tags = "") => {
    if (o > 0.003 && to - from >= 0.005) events.push(`Dialogue: ${layer},${time(from)},${time(to)},Plain,,0,0,0,,{\\an5\\pos(${r1(x)},${r1(y)})\\frz${r1(-r)}\\fscx${r1(scale * 100)}\\fscy${r1(scale * 100)}\\bord0\\shad0\\1c${hex(color)}\\1a${alpha(o)}${tags}\\p4}${drawing(path)}`);
  };
  // Things that fly over the picture (snow, hearts...): one event each, moved
  // by the subtitle renderer itself.
  for (const f of flyers) {
    const ms = (s: number) => Math.round(s * 1000), half = (f.b - f.a) / 2, pct = (v: number, r = 1) => r1(((v * r) / 200) * 100);
    const fade = f.fi || f.fo ? `\\fad(${ms(Math.min(f.fi, half))},${ms(Math.min(f.fo, f.fi ? half : half * 2))})` : "";
    const change = f.s0 !== f.s1 || f.r0 !== f.r1 ? `\\t(\\fscx${pct(f.s1)}\\fscy${pct(f.s1, f.ar)}\\frz${r1(-f.r1)})` : "";
    events.push(`Dialogue: 1,${time(f.a)},${time(f.b)},Plain,,0,0,0,,{\\an5\\move(${r1(f.x0)},${r1(f.y0)},${r1(f.x1)},${r1(f.y1)})\\fscx${pct(f.s0)}\\fscy${pct(f.s0, f.ar)}\\frz${r1(-f.r0)}\\bord0\\shad0\\1c${hex(f.c)}\\1a${alpha(f.o)}${f.bl ? `\\blur${r1(f.bl / BLUR)}` : ""}${fade}${change}\\p4}${drawing(fx.SPRITES[f.p], 100)}`);
  }

  /** A text whose letters are placed one by one (bent, many colours, letters
   *  that move): one event per letter, at the place the preview gives it. */
  const emitLetters = (layer: number, from: number, to: number, clip: TimelineClipRecord, look: TextLook, layout: ReturnType<typeof fx.layoutText>, cx: number, cy: number, at: number, st: ClipState, opacity: number) => {
    const o = opacity * st.o, S = st.s, turn = (st.r * Math.PI) / 180, cos = Math.cos(turn), sin = Math.sin(turn);
    if (o <= 0.003 || to - from < 0.005) return;
    const ox = cx + st.x * width, oy = cy + st.y * height, put = (x: number, y: number): [number, number] => [ox + (x * cos - y * sin) * S, oy + (x * sin + y * cos) * S];
    const blur = st.b > 0.2 ? `\\blur${r1((st.b * Math.min(width, height)) / 1080 / 2)}` : "";
    const back = (lay: number, path: PathStep[], color: string, a: number, x = 0, y = 0, r = 0) => {
      const box = fx.pathBox(path), mx = (box.l + box.r) / 2, my = (box.t + box.b) / 2, q = (r * Math.PI) / 180;
      const [px, py] = put(x + mx * Math.cos(q) - my * Math.sin(q), y + mx * Math.sin(q) + my * Math.cos(q));
      plot(lay, from, to, path, color, a * o, px, py, st.r + r, S, blur);
    };
    const rect = (w: number, h: number): PathStep[] => [["m", -w / 2, -h / 2], ["l", w / 2, -h / 2], ["l", w / 2, h / 2], ["l", -w / 2, h / 2]];
    if (look.shape) back(layer, fx.shapePath(look.shape, layout.w, layout.h, layout.lh), look.shapeC, look.shapeA);
    else if (look.bg && look.bgA > 0.01) back(layer, rect(layout.w + look.pad * 2 * k, layout.h + look.pad * 2 * k), look.bg, look.bgA);
    const { letters, boxes } = fx.lettersAt(clip, look, layout, at, st);
    for (const q of boxes) back(layer + 1, fx.shapePath("round", q.w - q.h * 0.55, q.h * 0.7, q.h * 0.8), look.lit, 1, q.x, q.y, q.r);
    const stroke = look.strokeW * k * S, shade = look.shadow ? 1.5 * k * S : 0;
    for (const pass of [0, 1, 2]) for (const g of letters) {
      const a = o * g.o;
      if (a <= 0.003 || (pass === 0 && !look.glow) || (pass === 1 && !stroke && !shade)) continue;
      const [x, y] = put(g.x, g.y), rot = st.r + g.r, size = look.size * look.font.ratio * k * S * g.s;
      const tags = `\\an5\\pos(${r1(x)},${r1(y)})\\fn${look.font.name}\\fs${r1(size)}\\b${look.bold ? 1 : 0}\\i${look.italic ? 1 : 0}\\frz${r1(-rot)}`;
      const add = (lay: number, more: string) => events.push(`Dialogue: ${lay},${time(from)},${time(to)},Plain,,1,1,0,,{${tags}${more}}${lines(g.ch)}`);
      if (pass === 0) {
        const w = 2.2 * k * S * g.s;
        for (const f of [2.4, 1]) add(layer + 1, `\\3c${hex(look.glow)}\\1a&HFF&\\3a${alpha(a * 0.85)}\\4a&HFF&\\bord${r1(w * f)}\\shad0\\blur${r1(w * f * 1.2)}`);
      } else if (pass === 1) {
        add(layer + 2, `\\3c${hex(look.strokeC, "000000")}\\4c&H000000&\\1c${hex(stroke ? look.strokeC : "#000000", "000000")}\\1a${stroke ? alpha(a) : "&HFF&"}\\3a${alpha(a)}\\4a${alpha(shade ? a * 0.55 : 0)}\\bord${r1(stroke * g.s)}\\shad${r1(shade)}${blur}`);
      } else {
        const fill = (color: string, clipTag = "") => add(layer + 3, `\\bord0\\shad0\\1c${hex(color)}\\1a${alpha(a)}${blur}${clipTag}`);
        if (!g.grad) { fill(g.c); continue; }
        // Top to bottom in bands, each cut out along the letter's own slant.
        const bands = 8, q = (rot * Math.PI) / 180, far = size * 2, top = -0.28 * size, step = (0.56 * size) / bands, solid = a > 0.99;
        for (let i = 0; i < bands; i++) {
          const y0 = i ? top + step * i : -far, y1 = solid || i === bands - 1 ? far : top + step * (i + 1);
          const pts = [[-far, y0], [far, y0], [far, y1], [-far, y1]].map(([u, v]) => `${Math.round(x + u * Math.cos(q) - v * Math.sin(q))} ${Math.round(y + u * Math.sin(q) + v * Math.cos(q))}`);
          fill(fx.mixHex(g.grad[0], g.grad[1], (i + 0.5) / bands), `\\clip(m ${pts[0]} l ${pts.slice(1).join(" ")})`);
        }
      }
    }
  };

  textClips.forEach((clip, index) => {
    const look = fx.textStyle(clip);
    if (!look.text.trim()) return;
    const parts = fx.parts(clip, { text: true, W: width, H: height });
    const end = clip.start_time + clip.duration;
    const cx = width * (0.5 + (Number(clip.pos_x) || 0) / 100);
    const cy = height * (0.5 + (Number(clip.pos_y) || 0) / 100);
    const scale = Math.max(5, Number(clip.scale) || 100) / 100;
    const rotation = Number(clip.rotation) || 0;
    const opacity = Math.min(1, Math.max(0, Number(clip.opacity ?? 100) / 100));
    // One event per frame while something moves, one event for the still parts.
    const moving = (t: number) => parts.some((p) => p.kind === "loop" || (t >= p.a - 1 / fps && t <= p.b + 1 / fps));
    const layer = 10 + index * 4;
    const layout = fx.byLetter(clip) ? fx.layoutText(look, look.size * k, look.spacing * k, (width * look.width) / 100, (ch) => letterWidth(look.font.name, look.bold, look.italic, ch)) : null;
    let t = clip.start_time;
    let frame = Math.floor(clip.start_time * fps + 1e-6);
    while (t < end - 0.005) {
      const shown = frame / fps;
      let next = Math.min(end, (frame + 0.5) / fps);
      if (next <= t) { frame++; continue; }
      if (!moving(t)) {
        while (next < end && !moving(next)) { frame++; next = Math.min(end, (frame + 0.5) / fps); }
      }
      const now = Math.min(end, Math.max(clip.start_time, moving(t) ? shown : t)), s = fx.stateAt(parts, now);
      if (layout) emitLetters(layer, t, next, clip, look, layout, cx, cy, now, { ...s, s: s.s * scale, r: s.r + rotation }, opacity);
      else emit(layer, t, next, look, look.text, cx, cy, { ...s, s: s.s * scale, r: s.r + rotation }, opacity);
      t = next;
      frame++;
    }
  });

  if (subtitleTrack) {
    const bg = parseCssColor(subtitleTrack.sub_bg_color);
    const look: Look = {
      font: fx.fontOf(subtitleTrack.sub_font_family), size: subtitleTrack.sub_font_size || 16, color: subtitleTrack.sub_color || "#ffffff", bold: false, italic: false,
      strokeW: Number(subtitleTrack.sub_stroke_width ?? 2), strokeC: subtitleTrack.sub_stroke_color || "#000000", spacing: 0, bg: bg.hex, bgA: bg.a, pad: 6, glow: "", shadow: false, lit: "",
      width: Math.min(92, Math.max(20, Number(subtitleTrack.sub_width_pct) || 70)),
    };
    const cx = width / 2 + (Number(subtitleTrack.sub_pos_x) || 0) * k;
    const cy = height * 0.88 + (Number(subtitleTrack.sub_pos_y) || 0) * k;
    for (const clip of subtitleClips) {
      const text = (clip.text_content || clip.label || "").replace(/[ \t]+/g, " ").trim();
      if (text) emit(9000, clip.start_time, clip.start_time + clip.duration, look, text, cx, cy, fx.NEUTRAL, 1);
    }
  }

  const style = (name: string, border: number) => `Style: ${name},Arial,40,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,${border},0,0,5,0,0,0,1`;
  return [
    "[Script Info]", "ScriptType: v4.00+", `PlayResX: ${width}`, `PlayResY: ${height}`, "WrapStyle: 0", "ScaledBorderAndShadow: yes", "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    style("Plain", 1), style("Box", 4), "",
    "[Events]", "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text", ...events, "",
  ].join("\n");
}

function parseCssColor(value: string | undefined): { hex: string; a: number } {
  const s = String(value || "").trim();
  if (/^#[0-9a-f]{6}$/i.test(s)) return { hex: s, a: 1 };
  const m = /^rgba?\(([^)]+)\)$/i.exec(s);
  if (!m) return { hex: "#000000", a: 0.55 };
  const p = m[1].split(",").map((v) => Number(v.trim()));
  return { hex: `#${p.slice(0, 3).map((v) => Math.round(v || 0).toString(16).padStart(2, "0")).join("")}`, a: p.length > 3 ? p[3] : 1 };
}
