import type { TimelineClipRecord, TimelineTrackRecord } from "../storage/db.js";
import type { ClipState, TimelineFxApi } from "./timeline-fx.js";

/** Text and subtitle clips as one .ass file. libass finds the real Windows
 *  fonts (drawtext had none, so Vietnamese letters came out as boxes) and can
 *  move, scale and rotate text. Sizes in the editor are pixels of a 660 px
 *  high frame; PlayRes is the output size, so everything scales by height/660. */
export function buildTimelineAss(
  fx: TimelineFxApi,
  textClips: TimelineClipRecord[],
  subtitleClips: TimelineClipRecord[],
  subtitleTrack: TimelineTrackRecord | undefined,
  width: number,
  height: number,
  fps: number,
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

  type Look = {
    font: { name: string; ratio: number }; size: number; color: string; bold: boolean; italic: boolean; strokeW: number; strokeC: string;
    spacing: number; bg: string; bgA: number; pad: number; glow: string; shadow: boolean; lit: string; width: number;
  };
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

  textClips.forEach((clip, index) => {
    const look = fx.textStyle(clip) as Look & { text: string };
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
    let t = clip.start_time;
    let frame = Math.floor(clip.start_time * fps + 1e-6);
    while (t < end - 0.005) {
      const shown = frame / fps;
      let next = Math.min(end, (frame + 0.5) / fps);
      if (next <= t) { frame++; continue; }
      if (!moving(t)) {
        while (next < end && !moving(next)) { frame++; next = Math.min(end, (frame + 0.5) / fps); }
      }
      const s = fx.stateAt(parts, Math.min(end, Math.max(clip.start_time, moving(t) ? shown : t)));
      emit(layer, t, next, look, look.text, cx, cy, { ...s, s: s.s * scale, r: s.r + rotation }, opacity);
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
