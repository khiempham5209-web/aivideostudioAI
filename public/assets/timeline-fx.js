/* Shared by the Edit screen preview (browser) and the timeline renderer
 * (src/render/timeline-renderer.ts loads this same file). One definition of
 * every filter, effect, transition and animation, so what the preview shows
 * is what the exported video contains. Pure functions only: no DOM, no Node. */
(function (root) {
  "use strict";
  const TAU = Math.PI * 2;
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const num = (v, d) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? d : Number(v));
  const outCubic = (u) => 1 - Math.pow(1 - u, 3);
  const inOut = (u) => (u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2);
  const outBack = (u) => 1 + 2.70158 * Math.pow(u - 1, 3) + 1.70158 * Math.pow(u - 1, 2);
  const outBounce = (u) => {
    if (u < 1 / 2.75) return 7.5625 * u * u;
    if (u < 2 / 2.75) return 7.5625 * (u -= 1.5 / 2.75) * u + 0.75;
    if (u < 2.5 / 2.75) return 7.5625 * (u -= 2.25 / 2.75) * u + 0.9375;
    return 7.5625 * (u -= 2.625 / 2.75) * u + 0.984375;
  };

  // ---------- colour ----------
  // b brightness x, c contrast x, s saturation x, t temperature -100..100,
  // ti tint, h hue deg, l lift per channel, g gain per channel, y gamma,
  // sh / hl shadows and highlights -1..1, inv negative.
  const FILTERS = [
    { id: "tuoi", name: "Tươi sáng", group: "Nổi bật", p: { b: 1.06, c: 1.06, s: 1.18, sh: 0.15 } },
    { id: "trong", name: "Trong trẻo", group: "Nổi bật", p: { b: 1.07, c: 1.03, s: 1.06, t: -10, sh: 0.2 } },
    { id: "dahong", name: "Da hồng", group: "Nổi bật", p: { b: 1.05, c: 0.97, s: 1.05, t: 6, ti: 10, sh: 0.2 } },
    { id: "ruc", name: "Rực rỡ", group: "Nổi bật", p: { c: 1.14, s: 1.45 } },
    { id: "kem", name: "Kem sữa", group: "Nổi bật", p: { b: 1.05, c: 0.9, s: 0.88, t: 12, l: [0.06, 0.05, 0.04] } },
    { id: "amap", name: "Ấm áp", group: "Cuộc sống", p: { b: 1.03, c: 1.04, s: 1.1, t: 32 } },
    { id: "monngon", name: "Món ngon", group: "Cuộc sống", p: { b: 1.05, c: 1.1, s: 1.32, t: 18, hl: 0.12 } },
    { id: "caphe", name: "Cà phê", group: "Cuộc sống", p: { c: 1.04, s: 0.72, t: 34, l: [0.05, 0.03, 0.01] } },
    { id: "diu", name: "Dịu nhẹ", group: "Cuộc sống", p: { b: 1.04, c: 0.86, s: 0.84, sh: 0.25 } },
    { id: "troixanh", name: "Trời xanh", group: "Phong cảnh", p: { c: 1.08, s: 1.25, t: -24 } },
    { id: "rung", name: "Rừng xanh", group: "Phong cảnh", p: { c: 1.08, s: 1.15, t: -4, ti: -26 } },
    { id: "hoanghon", name: "Hoàng hôn", group: "Phong cảnh", p: { c: 1.06, s: 1.25, t: 46, ti: 12 } },
    { id: "bien", name: "Biển", group: "Phong cảnh", p: { b: 1.04, c: 1.02, s: 1.12, t: -34, ti: -8 } },
    { id: "camxanh", name: "Cam xanh", group: "Điện ảnh", p: { c: 1.12, s: 1.1, l: [0, 0.035, 0.085], g: [1.05, 0.99, 0.88] } },
    { id: "lanh", name: "Điện ảnh lạnh", group: "Điện ảnh", p: { c: 1.14, s: 0.78, t: -22, l: [0.01, 0.02, 0.05] } },
    { id: "dem", name: "Đêm xanh", group: "Điện ảnh", p: { b: 0.82, c: 1.1, s: 0.8, t: -50 } },
    { id: "hongkong", name: "Hồng Kông", group: "Điện ảnh", p: { c: 1.1, s: 1.12, l: [0.02, 0.06, 0.03], g: [1.04, 0.96, 0.82] } },
    { id: "phim35", name: "Phim 35mm", group: "Cổ điển", p: { c: 1.02, s: 0.9, t: 10, l: [0.07, 0.06, 0.07], g: [0.98, 0.96, 0.92] } },
    { id: "phimvang", name: "Phim vàng", group: "Cổ điển", p: { c: 1.06, s: 1.08, t: 26, l: [0.04, 0.03, 0], hl: 0.1 } },
    { id: "phai", name: "Phai màu", group: "Cổ điển", p: { c: 0.84, s: 0.62, l: [0.1, 0.1, 0.12], g: [0.95, 0.94, 0.92] } },
    { id: "nauco", name: "Nâu cổ", group: "Cổ điển", p: { s: 0, c: 1.02, l: [0.06, 0.03, 0], g: [1.02, 0.88, 0.68] } },
    { id: "dentrang", name: "Đen trắng", group: "Đơn sắc", p: { s: 0, c: 1.06 } },
    { id: "dentranggat", name: "Đen trắng gắt", group: "Đơn sắc", p: { s: 0, c: 1.45 } },
    { id: "bac", name: "Bạc", group: "Đơn sắc", p: { s: 0.12, c: 1.02, t: -12, l: [0.05, 0.05, 0.06] } },
    { id: "xanhdon", name: "Xanh đơn sắc", group: "Đơn sắc", p: { s: 0, c: 1.08, l: [0, 0.05, 0.16], g: [0.72, 0.9, 1.08] } },
    { id: "amban", name: "Âm bản", group: "Đơn sắc", p: { inv: 1 } },
  ];
  const IDENT = { b: 1, c: 1, s: 1, t: 0, ti: 0, h: 0, l: [0, 0, 0], g: [1, 1, 1], y: 1, sh: 0, hl: 0, inv: 0 };
  const mixParams = (p, k) => {
    const out = {};
    for (const key of Object.keys(IDENT)) {
      const from = IDENT[key];
      const to = p[key] === undefined ? from : p[key];
      out[key] = Array.isArray(from) ? from.map((v, i) => v + (to[i] - v) * k) : from + (to - from) * k;
    }
    return out;
  };
  const isIdent = (p) => Object.keys(IDENT).every((k) => (Array.isArray(IDENT[k]) ? IDENT[k].every((v, i) => Math.abs(v - p[k][i]) < 1e-4) : Math.abs(IDENT[k] - p[k]) < 1e-4));
  // 3x4 row-major matrices on 0..1 colour.
  const mul = (a, b) => {
    const o = [];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) o.push(a[r * 4] * b[c] + a[r * 4 + 1] * b[4 + c] + a[r * 4 + 2] * b[8 + c] + (c === 3 ? a[r * 4 + 3] : 0));
    return o;
  };
  const LR = 0.2126, LG = 0.7152, LB = 0.0722;
  function stage(p) {
    const s = p.s;
    let m = [LR + (1 - LR) * s, LG - LG * s, LB - LB * s, 0, LR - LR * s, LG + (1 - LG) * s, LB - LB * s, 0, LR - LR * s, LG - LG * s, LB + (1 - LB) * s, 0];
    if (p.h) {
      const c = Math.cos((p.h * Math.PI) / 180), n = Math.sin((p.h * Math.PI) / 180);
      m = mul([
        0.213 + c * 0.787 - n * 0.213, 0.715 - c * 0.715 - n * 0.715, 0.072 - c * 0.072 + n * 0.928, 0,
        0.213 - c * 0.213 + n * 0.143, 0.715 + c * 0.285 + n * 0.14, 0.072 - c * 0.072 - n * 0.283, 0,
        0.213 - c * 0.213 - n * 0.787, 0.715 - c * 0.715 + n * 0.715, 0.072 + c * 0.928 + n * 0.072, 0,
      ], m);
    }
    const t = p.t / 100, ti = p.ti / 100;
    const gr = p.b * (1 + 0.16 * t + 0.06 * ti), gg = p.b * (1 + 0.01 * t - 0.1 * ti), gb = p.b * (1 - 0.22 * t + 0.06 * ti);
    m = mul([gr, 0, 0, 0, 0, gg, 0, 0, 0, 0, gb, 0], m);
    const o = 0.5 - 0.5 * p.c;
    m = mul([p.c, 0, 0, o, 0, p.c, 0, o, 0, 0, p.c, o], m);
    if (p.inv) m = mul([1 - 2 * p.inv, 0, 0, p.inv, 0, 1 - 2 * p.inv, 0, p.inv, 0, 0, 1 - 2 * p.inv, p.inv], m);
    const tables = [0, 1, 2].map((ch) => Array.from({ length: 17 }, (_, i) => {
      const x = i / 16;
      let v = Math.pow(x, 1 / p.y);
      v = p.l[ch] + v * (p.g[ch] - p.l[ch]);
      v += p.sh * 0.22 * 9.48 * x * Math.pow(1 - x, 3) + p.hl * 0.22 * 9.48 * (1 - x) * Math.pow(x, 3);
      return clamp(v, 0, 1);
    }));
    return { m: m.map((v) => Math.round(v * 1e5) / 1e5), tables: tables.map((row) => row.map((v) => Math.round(v * 1e4) / 1e4)) };
  }
  function applyColor(stages, r, g, b) {
    for (const st of stages) {
      const m = st.m;
      const rgb = [0, 1, 2].map((i) => {
        const v = clamp(m[i * 4] * r + m[i * 4 + 1] * g + m[i * 4 + 2] * b + m[i * 4 + 3], 0, 1) * 16;
        const k = Math.min(15, Math.floor(v));
        return st.tables[i][k] + (st.tables[i][k + 1] - st.tables[i][k]) * (v - k);
      });
      r = rgb[0]; g = rgb[1]; b = rgb[2];
    }
    return [r, g, b];
  }

  // ---------- effects ----------
  const EFFECTS = [
    { id: "vignette", name: "Tối 4 góc", group: "Cơ bản" },
    { id: "blur", name: "Làm mờ", group: "Cơ bản" },
    { id: "sharpen", name: "Làm nét", group: "Cơ bản" },
    { id: "pixelize", name: "Che mờ ô vuông", group: "Cơ bản" },
    { id: "glow", name: "Phát sáng", group: "Không khí" },
    { id: "dream", name: "Mơ màng", group: "Không khí" },
    { id: "bars", name: "Viền đen rạp phim", group: "Không khí" },
    { id: "grain", name: "Nhiễu hạt phim", group: "Cổ điển" },
    { id: "oldfilm", name: "Phim cũ", group: "Cổ điển" },
    { id: "vhs", name: "Băng VHS", group: "Cổ điển" },
    { id: "scan", name: "Sọc tivi", group: "Cổ điển" },
    { id: "glitch", name: "Lệch màu", group: "Sôi động" },
    { id: "mirror", name: "Soi gương ngang", group: "Sôi động" },
    { id: "mirrorv", name: "Soi gương dọc", group: "Sôi động" },
  ];

  // ---------- extra settings kept in timeline_clips.fx_json ----------
  const cache = new Map();
  function extra(clip) {
    const raw = (clip && clip.fx_json) || "";
    if (!raw) return {};
    if (!cache.has(raw)) {
      if (cache.size > 400) cache.clear();
      let v = {};
      try { v = JSON.parse(raw) || {}; } catch { v = {}; }
      cache.set(raw, v && typeof v === "object" && !Array.isArray(v) ? v : {});
    }
    return cache.get(raw);
  }
  const amount = (v, d = 50) => clamp(num(v, d), 0, 100) / 100;

  /** Whether a video clip's own sound is heard. Unless the clip says so, it
   *  is heard while the timeline has no voice. */
  function soundOn(clip, hasVoice) {
    const v = extra(clip).sound;
    return !clip.freeze && (v === undefined || v === "" ? !hasVoice : Number(v) === 1);
  }
  const MASKS = [["circle", "Hình tròn"], ["rect", "Chữ nhật bo góc"], ["heart", "Trái tim"], ["star", "Ngôi sao"], ["band", "Dải ngang"], ["split", "Nửa trên"]];
  /** Signed distance in pixels from the mask's edge; negative is inside. */
  function maskEdge(id, size, X, Y, W, H) {
    const u = X - W / 2, v = Y - H / 2, R = (size * Math.min(W, H)) / 2;
    if (id === "band") return Math.abs(v) - (size * H) / 2;
    if (id === "split") return Y - size * H;
    if (id === "rect") {
      const r = 0.12 * R, dx = Math.abs(u) - (size * W) / 2 + r, dy = Math.abs(v) - (size * H) / 2 + r;
      return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r;
    }
    if (id === "heart") {
      const k = R * 1.7, x = Math.abs(u / k), y = -v / k + 0.55;
      if (x + y > 1) return (Math.hypot(x - 0.25, y - 0.75) - Math.SQRT2 / 4) * k;
      const m = 0.5 * Math.max(x + y, 0);
      return Math.min(Math.hypot(x, y - 1), Math.hypot(x - m, y - m)) * Math.sign(x - y) * k;
    }
    if (id === "star") {
      const kx = 0.809016994375, ky = -0.587785252292;
      let x = Math.abs(u / R), y = -v / R;
      let d = 2 * Math.max(kx * x + ky * y, 0); x -= d * kx; y -= d * ky;
      d = 2 * Math.max(-kx * x + ky * y, 0); x += d * kx; y -= d * ky;
      x = Math.abs(x); y -= 1;
      const bx = 0.45 * -ky, by = 0.45 * kx - 1, h = clamp((x * bx + y * by) / (bx * bx + by * by), 0, 1);
      return Math.hypot(x - bx * h, y - by * h) * Math.sign(y * bx - x * by) * R;
    }
    return Math.hypot(u, v) - R;
  }
  /** The mask of a clip as W x H bytes (255 = visible), or null. */
  function maskPixels(mask, W, H) {
    if (!mask || !MASKS.some((m) => m[0] === mask.id)) return null;
    const size = clamp(num(mask.s, 80), 5, 100) / 100, soft = Math.max(1.5, (clamp(num(mask.f, 0), 0, 100) / 100) * Math.min(W, H) * 0.5), out = new Uint8Array(W * H);
    for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) {
      const a = clamp(0.5 - maskEdge(mask.id, size, x + 0.5, y + 0.5, W, H) / soft, 0, 1);
      out[i] = Math.round((mask.inv ? 1 - a : a) * 255);
    }
    return out;
  }
  /** Green screen: which colour goes and how near to it, as the chromakey
   *  filter of ffmpeg takes them. */
  function keyOf(x) {
    const k = x.key;
    if (!k || !/^#[0-9a-f]{6}$/i.test(k.c || "")) return null;
    const n = parseInt(k.c.slice(1), 16), uv = (r, g, b) => [-0.148 * r - 0.291 * g + 0.439 * b, 0.439 * r - 0.368 * g - 0.071 * b];
    return { hex: k.c.slice(1), uv: uv(n >> 16, (n >> 8) & 255, n & 255), sim: 0.01 + (clamp(num(k.s, 40), 0, 100) / 100) * 0.3, soft: 0.001 + (clamp(num(k.b, 20), 0, 100) / 100) * 0.3 };
  }
  /** Same formula as ffmpeg's chromakey, on canvas pixels. */
  function applyKey(data, key) {
    const [ku, kv] = key.uv, full = 255 * Math.SQRT2;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i], g = data[i + 1], b = data[i + 2];
      const d = Math.hypot(-0.148 * r - 0.291 * g + 0.439 * b - ku, 0.439 * r - 0.368 * g - 0.071 * b - kv) / full;
      data[i + 3] *= clamp((d - key.sim) / key.soft, 0, 1);
    }
  }

  /** Everything that changes pixels, as primitives both sides draw. Sizes are
   *  in pixels of a frame whose short side is 1080. */
  function look(clip) {
    const x = extra(clip), adj = x.adj || {}, a = amount(x.fxAmt), id = clip.fx_effect || "none";
    const out = { stages: [], vig: 0, grain: 0, split: 0, pixel: 0, blur: 0, sharp: 0, glow: 0, scan: 0, bars: 0, mirror: "" };
    const add = (p) => { if (!isIdent(p)) out.stages.push(stage(p)); };
    const f = FILTERS.find((v) => v.id === x.filter);
    if (f) add(mixParams(f.p, amount(x.filterAmt, 100)));
    const fade = amount(adj.fade, 0) * 0.16;
    add({ ...IDENT, b: num(clip.brightness, 100) / 100, c: num(clip.contrast, 100) / 100, s: num(clip.saturation, 100) / 100, t: num(clip.temperature, 0), ti: num(adj.tint, 0), h: num(adj.hue, 0), sh: num(adj.sh, 0) / 100, hl: num(adj.hl, 0) / 100, l: [fade, fade, fade] });
    if (id === "vignette") out.vig = 0.25 + a * 0.9;
    else if (id === "blur") out.blur = 2 + a * 26;
    else if (id === "sharpen") out.sharp = 0.4 + a * 2;
    else if (id === "pixelize") out.pixel = Math.round(10 + a * 50);
    else if (id === "glow") out.glow = 0.2 + a * 0.7;
    else if (id === "dream") { out.glow = 0.25 + a * 0.5; add(mixParams({ b: 1.04, c: 0.88, s: 0.94, ti: 8, l: [0.06, 0.04, 0.07] }, 0.4 + a * 0.6)); }
    else if (id === "bars") out.bars = 0.05 + a * 0.12;
    else if (id === "grain") out.grain = Math.round(8 + a * 30);
    else if (id === "oldfilm") { out.grain = Math.round(12 + a * 26); out.vig = 0.4 + a * 0.6; add(mixParams({ s: 0.1, c: 1.06, l: [0.06, 0.04, 0.01], g: [1, 0.9, 0.72] }, 0.5 + a * 0.5)); }
    else if (id === "vhs") { out.split = Math.round(3 + a * 8); out.grain = Math.round(6 + a * 18); out.scan = 0.1 + a * 0.25; add(mixParams({ s: 0.82, c: 0.94, t: -8, l: [0.03, 0.03, 0.05] }, 1)); }
    else if (id === "scan") out.scan = 0.15 + a * 0.45;
    else if (id === "glitch") out.split = Math.round(4 + a * 16);
    else if (id === "mirror") out.mirror = "h";
    else if (id === "mirrorv") out.mirror = "v";
    if (num(adj.vig, 0) > 0) out.vig = Math.max(out.vig, 0.15 + amount(adj.vig) * 0.95);
    if (num(adj.sharp, 0) > 0) out.sharp = Math.max(out.sharp, amount(adj.sharp) * 2.2);
    if (num(adj.grain, 0) > 0) out.grain = Math.max(out.grain, Math.round(4 + amount(adj.grain) * 34));
    return out;
  }

  // ---------- animations ----------
  // State: x/y fraction of the frame, s scale x, r degrees, o opacity,
  // b blur (px, short side 1080), c share of letters shown, k share of words lit.
  const ANIM_IN = [
    ["fade", "Hiện dần"], ["up", "Trượt lên"], ["down", "Trượt xuống"], ["left", "Trượt sang trái"], ["right", "Trượt sang phải"],
    ["zoom", "Phóng to dần"], ["zoomout", "Thu nhỏ vào"], ["pop", "Bật nảy"], ["bounce", "Rơi nảy"], ["spin", "Xoay vào"], ["blur", "Mờ rồi rõ"], ["swing", "Lắc lư vào"],
  ];
  const ANIM_IN_TEXT = [["type", "Gõ từng chữ"]];
  const ANIM_OUT = [
    ["fade", "Mờ dần"], ["up", "Trượt lên"], ["down", "Trượt xuống"], ["left", "Trượt sang trái"], ["right", "Trượt sang phải"],
    ["zoom", "Thu nhỏ biến mất"], ["zoomout", "Phóng to biến mất"], ["pop", "Co lại"], ["spin", "Xoay ra"], ["blur", "Nhòe dần"],
  ];
  const ANIM_COMBO = [
    ["pulse", "Phập phồng"], ["heart", "Nhịp tim"], ["shake", "Rung"], ["swing", "Đung đưa"], ["float", "Bồng bềnh"], ["breathe", "Phóng thu chậm"], ["spin", "Xoay tròn"], ["flash", "Nhấp nháy"],
  ];
  const ANIM_COMBO_TEXT = [["karaoke", "Sáng từng từ"]];
  function enter(id, u, text) {
    const e = outCubic(u), d = text ? 0.1 : 0.45, o = Math.min(1, u * 2.2);
    switch (id) {
      case "fade": return { o: u };
      case "up": return { y: d * (1 - e), o };
      case "down": return { y: -d * (1 - e), o };
      case "left": return { x: d * 1.4 * (1 - e), o };
      case "right": return { x: -d * 1.4 * (1 - e), o };
      case "zoom": return { s: 0.4 + 0.6 * e, o };
      case "zoomout": return { s: 1.7 - 0.7 * e, o };
      case "pop": return { s: Math.max(0.02, outBack(u)), o: Math.min(1, u * 4) };
      case "bounce": return { y: -(text ? 0.18 : 0.6) * (1 - outBounce(u)), o: Math.min(1, u * 4) };
      case "spin": return { r: -200 * (1 - e), s: 0.3 + 0.7 * e, o };
      case "blur": return { b: 28 * (1 - u), o };
      case "swing": return { r: 22 * (1 - u) * Math.cos(u * Math.PI * 3), o: Math.min(1, u * 4) };
      case "type": return { c: u };
      default: return {};
    }
  }
  function leave(id, u, text) {
    const flip = { up: "down", down: "up", left: "right", right: "left" };
    return enter(flip[id] || id, 1 - u, text);
  }
  function loop(id, p) {
    const n = Math.sin(p * TAU);
    switch (id) {
      case "pulse": return { s: 1 + 0.05 * n };
      case "heart": return { s: 1 + 0.1 * Math.max(0, Math.sin(p * TAU * 2)) * (p < 0.5 ? 1 : 0) };
      case "shake": return { x: 0.0055 * Math.sin(p * TAU * 6) + 0.0037 * Math.sin(p * TAU * 4), y: 0.0026 * Math.cos(p * TAU * 5) };
      case "swing": return { r: 6 * n };
      case "float": return { y: 0.014 * n };
      case "breathe": return { s: 1 + 0.05 * (1 - Math.cos(p * TAU)) };
      case "spin": return { r: 360 * p };
      case "flash": return { o: p < 0.5 ? 1 : 0.2 };
      default: return {};
    }
  }
  const LOOP_SEC = { pulse: 0.9, heart: 1.2, shake: 1, swing: 2, float: 2.4, breathe: 4, spin: 4, flash: 0.7 };

  // ---------- transitions ----------
  const late = (u) => clamp((u - 0.3) / 0.4, 0, 1);
  const from = (ax, sign) => ({ b: (u) => ({ [ax]: sign * (1 - inOut(u)) }) });
  const push = (ax, sign) => ({ a: (u) => ({ [ax]: -sign * inOut(u) }), b: (u) => ({ [ax]: sign * (1 - inOut(u)) }) });
  const wipe = (ax, sign) => ({ b: (u) => ({ [ax === "x" ? "wx" : "wy"]: sign * (1 - inOut(u)) }) });
  const TRANSITIONS = [
    { id: "fade", name: "Hòa tan", group: "Cơ bản", b: (u) => ({ o: u }) },
    { id: "black", name: "Qua đen", group: "Cơ bản", cover: "black", b: (u) => ({ o: u < 0.5 ? 0 : 1 }) },
    { id: "flash", name: "Chớp trắng", group: "Cơ bản", cover: "white", b: (u) => ({ o: u < 0.5 ? 0 : 1 }) },
    { id: "blur", name: "Nhòe", group: "Cơ bản", a: (u) => ({ b: 30 * Math.min(1, u * 2) }), b: (u) => ({ b: 30 * Math.min(1, 2 - 2 * u), o: clamp((u - 0.35) / 0.3, 0, 1) }) },
    { id: "zoom", name: "Phóng vào", group: "Máy quay", a: (u) => ({ s: 1 + 0.7 * inOut(u) }), b: (u) => ({ s: 0.7 + 0.3 * inOut(u), o: late(u) }) },
    { id: "zoomout", name: "Lùi ra", group: "Máy quay", a: (u) => ({ s: 1 - 0.25 * inOut(u) }), b: (u) => ({ s: 1.6 - 0.6 * inOut(u), o: late(u) }) },
    { id: "spin", name: "Xoay", group: "Máy quay", a: (u) => ({ r: 30 * inOut(u), s: 1 + 0.4 * inOut(u) }), b: (u) => ({ r: -35 * (1 - outCubic(u)), s: 1.4 - 0.4 * outCubic(u), o: late(u) }) },
    { id: "whip", name: "Lia nhanh", group: "Máy quay", a: (u) => ({ x: -inOut(u), b: 22 * Math.sin(u * Math.PI) }), b: (u) => ({ x: 1 - inOut(u), b: 22 * Math.sin(u * Math.PI) }) },
    { id: "shake", name: "Rung mạnh", group: "Máy quay", b: (u) => ({ o: Math.min(1, u * 5), x: 0.035 * Math.sin(u * TAU * 4) * (1 - u), y: 0.02 * Math.cos(u * TAU * 5) * (1 - u), s: 1 + 0.08 * (1 - u) }) },
    { id: "pop", name: "Bật ra", group: "Máy quay", b: (u) => ({ s: Math.max(0.02, outBack(u)), o: Math.min(1, u * 4) }) },
    { id: "slide", name: "Trượt từ phải", group: "Trượt", ...from("x", 1) },
    { id: "slider", name: "Trượt từ trái", group: "Trượt", ...from("x", -1) },
    { id: "slideu", name: "Trượt từ dưới", group: "Trượt", ...from("y", 1) },
    { id: "slided", name: "Trượt từ trên", group: "Trượt", ...from("y", -1) },
    { id: "pushl", name: "Đẩy sang trái", group: "Đẩy", ...push("x", 1) },
    { id: "pushr", name: "Đẩy sang phải", group: "Đẩy", ...push("x", -1) },
    { id: "pushu", name: "Đẩy lên", group: "Đẩy", ...push("y", 1) },
    { id: "pushd", name: "Đẩy xuống", group: "Đẩy", ...push("y", -1) },
    { id: "wiper", name: "Quét sang phải", group: "Quét", ...wipe("x", -1) },
    { id: "wipel", name: "Quét sang trái", group: "Quét", ...wipe("x", 1) },
    { id: "wiped", name: "Quét xuống", group: "Quét", ...wipe("y", -1) },
    { id: "wipeu", name: "Quét lên", group: "Quét", ...wipe("y", 1) },
  ];

  /** Pairs every transition clip with the cut it sits on. The incoming clip
   *  starts at the cut and the outgoing one is held under it for `d` seconds. */
  function pairTransitions(visualClips, transitionClips) {
    const byTrack = new Map();
    for (const c of visualClips) (byTrack.get(c.track_id) || byTrack.set(c.track_id, []).get(c.track_id)).push(c);
    const spots = [];
    let order = 0;
    for (const list of byTrack.values()) {
      list.sort((p, q) => p.start_time - q.start_time);
      list.forEach((c, i) => {
        const prev = list[i - 1], next = list[i + 1], end = c.start_time + c.duration;
        const joined = prev && Math.abs(prev.start_time + prev.duration - c.start_time) <= 0.12;
        spots.push({ at: c.start_time, a: joined ? prev : null, b: c, order });
        if (!next || Math.abs(next.start_time - end) > 0.12) spots.push({ at: end, a: c, b: null, order });
      });
      order++;
    }
    const out = [], used = new Set();
    for (const t of [...transitionClips].sort((p, q) => p.start_time - q.start_time)) {
      const dur = Math.max(0, num(t.duration, 0.5)), mid = t.start_time + dur / 2;
      let best = null, score = Infinity;
      for (const s of spots) {
        if (used.has(s)) continue;
        const delta = Math.min(Math.abs(s.at - mid), Math.abs(s.at - t.start_time));
        if (delta > Math.max(0.6, dur / 2 + 0.1)) continue;
        const v = delta + s.order * 0.2 + (s.a && s.b ? 0 : 0.3);
        if (v < score) { score = v; best = s; }
      }
      if (!best) continue;
      used.add(best);
      const limit = Math.min(best.b ? best.b.duration : Infinity, best.a && !best.b ? best.a.duration : Infinity);
      const type = TRANSITIONS.find((v) => v.id === String(t.text_content || "").toLowerCase()) || TRANSITIONS[0];
      out.push({ id: t.id, type, at: best.at, a: best.a, b: best.b, d: Math.min(clamp(dur, 0.2, 2), limit) });
    }
    return out;
  }

  /** The moving parts of one clip. win: f(0..1) between a and b, held outside.
   *  loop: f(0..1) repeating every `sec` from a. */
  function parts(clip, opts) {
    const text = !!(opts && opts.text), list = [], x = extra(clip);
    const st = clip.start_time, d = Math.max(0.01, clip.duration), en = st + d;
    const win = (a, b, f, lin) => list.push({ kind: "win", a, b: Math.max(b, a + 0.001), f, lin: !!lin });
    const rep = (id) => LOOP_SEC[id] && list.push({ kind: "loop", a: st, sec: LOOP_SEC[id], f: (p) => loop(id, p) });
    const half = Math.min(0.5, d / 2);
    const W = (opts && opts.W) || 1080, H = (opts && opts.H) || 1920;
    const kf = ["scale", "x", "y"].map((k) => [num(clip[`kf_${k}_from`], null), num(clip[`kf_${k}_to`], null)]);
    const hasKf = kf.some((p) => p[0] !== null || p[1] !== null);
    if (hasKf) {
      const base = Math.max(5, num(clip.scale, 100)), px = num(clip.pos_x, 0), py = num(clip.pos_y, 0);
      const at = (p, dflt, u) => { const f0 = p[0] === null ? dflt : p[0], f1 = p[1] === null ? dflt : p[1]; return f0 + (f1 - f0) * u; };
      win(st, en, (u) => ({ s: Math.max(1, at(kf[0], base, u)) / base, x: (at(kf[1], px, u) - px) / W, y: (at(kf[2], py, u) - py) / H }), true);
    }
    switch (clip.animation) {
      case "fade-in": win(st, st + half, (u) => ({ o: u }), true); break;
      case "fade-out": win(en - half, en, (u) => ({ o: 1 - u }), true); break;
      case "zoom-in": if (text) win(st, st + half, (u) => enter("zoom", u, true)); else if (!hasKf) win(st, en, (u) => ({ s: 1 + 0.3 * u }), true); break;
      case "ken-burns": if (!hasKf) win(st, en, (u) => ({ s: 1 + 0.18 * u, x: (30 * u) / W }), true); break;
      case "pulse": rep("pulse"); break;
      case "shake": rep("shake"); break;
      case "slide-up": win(st, st + half, (u) => ({ y: (60 * (1 - u)) / H }), true); break;
      case "slide-down": win(st, st + half, (u) => ({ y: (-60 * (1 - u)) / H }), true); break;
      case "slide-left": win(st, st + half, (u) => ({ x: (60 * (1 - u)) / W }), true); break;
      case "slide-right": win(st, st + half, (u) => ({ x: (-60 * (1 - u)) / W }), true); break;
    }
    const fi = clamp(num(clip.fade_in, 0), 0, d / 2), fo = clamp(num(clip.fade_out, 0), 0, d / 2);
    if (fi > 0) win(st, st + fi, (u) => ({ o: u }), true);
    if (fo > 0) win(en - fo, en, (u) => ({ o: 1 - u }), true);
    if (x.in && x.in.id) win(st, st + clamp(num(x.in.d, 0.5), 0.1, d), (u) => enter(x.in.id, u, text));
    if (x.out && x.out.id) win(en - clamp(num(x.out.d, 0.5), 0.1, d), en, (u) => leave(x.out.id, u, text));
    if (x.combo && x.combo.id === "karaoke") win(st, en, (u) => ({ k: u }), true);
    else if (x.combo) rep(x.combo.id);
    for (const t of (opts && opts.transitions) || []) {
      if (t.b && t.b.id === clip.id) win(t.at, t.at + t.d, t.type.b);
      else if (t.a && t.a.id === clip.id) {
        if (t.b) { if (t.type.a) win(t.at, t.at + t.d, t.type.a); }
        else win(t.at - t.d, t.at, (u) => ({ o: 1 - u }), true);
      }
    }
    return list;
  }
  const NEUTRAL = { x: 0, y: 0, s: 1, r: 0, o: 1, b: 0, c: 1, k: -1, wx: 0, wy: 0 };
  const partAt = (p, t) => (p.kind === "loop" ? p.f((((t - p.a) / p.sec) % 1 + 1) % 1) : p.f(clamp((t - p.a) / (p.b - p.a), 0, 1)));
  function stateAt(list, t) {
    const out = { ...NEUTRAL };
    for (const p of list) {
      const v = partAt(p, t);
      for (const k of Object.keys(v)) {
        if (k === "s" || k === "o") out[k] *= v[k];
        else if (k === "c") out.c = Math.min(out.c, v.c);
        else if (k === "k") out.k = v.k;
        else out[k] += v[k];
      }
    }
    out.o = clamp(out.o, 0, 1);
    return out;
  }
  /** Seconds the clip stays on screen after its own end (held under the next). */
  const heldFor = (clip, transitions) => (transitions || []).reduce((m, t) => (t.a && t.b && t.a.id === clip.id ? Math.max(m, t.d) : m), 0);

  // ---------- text ----------
  // ratio = line height of the font (ascent + descent) over its size.
  const FONTS = [
    { name: "Segoe UI", ratio: 1.33, css: "'Segoe UI', Arial, sans-serif" },
    { name: "Arial", ratio: 1.117, css: "Arial, sans-serif" },
    { name: "Verdana", ratio: 1.215, css: "Verdana, sans-serif" },
    { name: "Tahoma", ratio: 1.207, css: "Tahoma, sans-serif" },
    { name: "Bahnschrift", ratio: 1.2, css: "Bahnschrift, Arial, sans-serif" },
    { name: "Calibri", ratio: 1.221, css: "Calibri, Arial, sans-serif" },
    { name: "Candara", ratio: 1.221, css: "Candara, Arial, sans-serif" },
    { name: "Times New Roman", ratio: 1.107, css: "'Times New Roman', serif" },
    { name: "Constantia", ratio: 1.221, css: "Constantia, 'Times New Roman', serif" },
    { name: "Palatino Linotype", ratio: 1.349, css: "'Palatino Linotype', 'Times New Roman', serif" },
    { name: "Courier New", ratio: 1.133, css: "'Courier New', monospace" },
  ];
  // Georgia has no Vietnamese letters, so it is drawn with Constantia.
  function fontOf(family) {
    const name = String(family || "").split(",")[0].replace(/["']/g, "").trim().toLowerCase();
    return FONTS.find((f) => f.name.toLowerCase() === (name === "georgia" ? "constantia" : name)) || FONTS[0];
  }
  function textStyle(clip) {
    const t = extra(clip).txt || {}, font = fontOf(clip.sub_font_family);
    let text = String(clip.text_content || clip.label || "").replace(/\r/g, "");
    if (t.up) text = text.toLocaleUpperCase("vi");
    return {
      text, font, size: Math.max(6, num(clip.sub_font_size, 18)), color: clip.sub_color || "#ffffff", bold: t.b !== 0, italic: !!t.i,
      strokeW: Math.max(0, num(clip.sub_stroke_width, 0)), strokeC: clip.sub_stroke_color || "#000000", spacing: num(t.sp, 0),
      bg: t.bg || "", bgA: amount(t.ba, 80), pad: 6, glow: t.glow || "", shadow: t.sh !== 0, lit: t.lit || "#ffd60a", width: 90,
    };
  }
  const TEXT_STYLES = [
    { name: "Trắng viền đen", color: "#ffffff", stroke: 2, strokeColor: "#000000", txt: {} },
    { name: "Vàng viền đen", color: "#ffd60a", stroke: 2.5, strokeColor: "#000000", txt: {} },
    { name: "Đỏ viền trắng", color: "#ef233c", stroke: 2.5, strokeColor: "#ffffff", txt: {} },
    { name: "Trắng viền hồng", color: "#ffffff", stroke: 2.5, strokeColor: "#ff2d87", txt: {} },
    { name: "Nền đen", color: "#ffffff", stroke: 0, strokeColor: "#000000", txt: { bg: "#000000", ba: 75, sh: 0 } },
    { name: "Nền trắng", color: "#111111", stroke: 0, strokeColor: "#000000", txt: { bg: "#ffffff", ba: 95, sh: 0 } },
    { name: "Nền vàng", color: "#111111", stroke: 0, strokeColor: "#000000", txt: { bg: "#ffd60a", ba: 100, sh: 0 } },
    { name: "Nền đỏ sale", color: "#ffffff", stroke: 0, strokeColor: "#000000", txt: { bg: "#dc2626", ba: 100, sh: 0 } },
    { name: "Neon hồng", color: "#ffe3f3", stroke: 0, strokeColor: "#000000", txt: { glow: "#ff2d9b" } },
    { name: "Neon xanh", color: "#e6fbff", stroke: 0, strokeColor: "#000000", txt: { glow: "#12c2ff" } },
    { name: "Neon lục", color: "#eaffee", stroke: 0, strokeColor: "#000000", txt: { glow: "#22e06b" } },
    { name: "Nghiêng nhẹ", color: "#ffffff", stroke: 0, strokeColor: "#000000", txt: { i: 1, sp: 0.6 } },
  ];

  root.TimelineFx = {
    clamp, num, extra, look, stage, applyColor, FILTERS, EFFECTS, TRANSITIONS, ANIM_IN, ANIM_IN_TEXT, ANIM_OUT, ANIM_COMBO, ANIM_COMBO_TEXT,
    pairTransitions, parts, partAt, stateAt, heldFor, NEUTRAL, FONTS, fontOf, textStyle, TEXT_STYLES, soundOn, MASKS, maskPixels, keyOf, applyKey,
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
