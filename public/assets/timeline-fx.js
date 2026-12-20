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
    { id: "kaleido", name: "Kính vạn hoa", group: "Sôi động" },
    { id: "strobe", name: "Chớp sáng liên tục", group: "Sôi động" },
    { id: "snow", name: "Tuyết rơi", group: "Thời tiết" },
    { id: "rain", name: "Mưa rơi", group: "Thời tiết" },
    { id: "fog", name: "Sương mờ", group: "Thời tiết" },
    { id: "leaves", name: "Lá rơi", group: "Thời tiết" },
    { id: "petals", name: "Cánh hoa rơi", group: "Thời tiết" },
    { id: "bokeh", name: "Đốm sáng", group: "Ánh sáng" },
    { id: "sparkle", name: "Lấp lánh", group: "Ánh sáng" },
    { id: "rays", name: "Tia nắng", group: "Ánh sáng" },
    { id: "leak", name: "Ánh sáng lọt", group: "Ánh sáng" },
    { id: "dust", name: "Bụi vàng", group: "Ánh sáng" },
    { id: "embers", name: "Tàn lửa bay", group: "Ánh sáng" },
    { id: "meteor", name: "Sao băng", group: "Ánh sáng" },
    { id: "confetti", name: "Pháo giấy", group: "Vui vẻ" },
    { id: "hearts", name: "Tim bay", group: "Vui vẻ" },
    { id: "bubbles", name: "Bong bóng", group: "Vui vẻ" },
    { id: "money", name: "Tiền rơi", group: "Vui vẻ" },
    { id: "stars", name: "Sao rơi", group: "Vui vẻ" },
    { id: "negative", name: "Âm bản", group: "Màu lạ" },
    { id: "duotim", name: "Hai màu tím cam", group: "Màu lạ" },
    { id: "duoxanh", name: "Hai màu xanh hồng", group: "Màu lạ" },
    { id: "duovang", name: "Vàng đen", group: "Màu lạ" },
    { id: "night", name: "Nhìn đêm", group: "Màu lạ" },
    { id: "comic", name: "Truyện tranh", group: "Màu lạ" },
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
    else if (id === "kaleido") out.mirror = "hv";
    else if (id === "negative") add(mixParams({ inv: 1 }, 0.5 + a * 0.5));
    else if (id === "duotim") add(mixParams({ s: 0, c: 1.15, l: [0.2, 0.04, 0.36], g: [1, 0.72, 0.38] }, 0.4 + a * 0.6));
    else if (id === "duoxanh") add(mixParams({ s: 0, c: 1.15, l: [0.02, 0.14, 0.42], g: [1, 0.56, 0.78] }, 0.4 + a * 0.6));
    else if (id === "duovang") add(mixParams({ s: 0, c: 1.3, l: [0.05, 0.04, 0.02], g: [1, 0.84, 0.22] }, 0.4 + a * 0.6));
    else if (id === "night") { add(mixParams({ s: 0, c: 1.1, b: 1.25, l: [0, 0.07, 0], g: [0.28, 1, 0.34] }, 0.5 + a * 0.5)); out.grain = Math.round(10 + a * 22); out.scan = 0.08 + a * 0.2; out.vig = 0.5 + a * 0.5; }
    else if (id === "comic") { add(mixParams({ c: 1.5, s: 1.7, b: 1.06 }, 0.4 + a * 0.6)); out.sharp = 0.8 + a * 2; }
    else if (id === "fog") add(mixParams({ c: 0.82, s: 0.85, l: [0.12, 0.13, 0.15] }, 0.4 + a * 0.6));
    if (num(adj.vig, 0) > 0) out.vig = Math.max(out.vig, 0.15 + amount(adj.vig) * 0.95);
    if (num(adj.sharp, 0) > 0) out.sharp = Math.max(out.sharp, amount(adj.sharp) * 2.2);
    if (num(adj.grain, 0) > 0) out.grain = Math.max(out.grain, Math.round(4 + amount(adj.grain) * 34));
    return out;
  }

  // ---------- drawn shapes ----------
  // A path is a list of ["m",x,y], ["l",x,y], ["b",x1,y1,x2,y2,x,y]; the
  // preview turns it into an svg path, the exporter into an ASS drawing.
  const ring = (rx, ry, cx = 0, cy = 0, back = false) => {
    const k = 0.5523, y = back ? -1 : 1;
    const q = (a, c, d, e, f, g) => ["b", cx + a * rx, cy + c * ry * y, cx + d * rx, cy + e * ry * y, cx + f * rx, cy + g * ry * y];
    return [["m", cx + rx, cy], q(1, k, k, 1, 0, 1), q(-k, 1, -1, k, -1, 0), q(-1, -k, -k, -1, 0, -1), q(k, -1, 1, -k, 1, 0)];
  };
  const polygon = (pts) => pts.map((p, i) => [i ? "l" : "m", p[0], p[1]]);
  const starPts = (n, inner, rx = 1, ry = rx, turn = -Math.PI / 2) => Array.from({ length: n * 2 }, (_, i) => { const k = i % 2 ? inner : 1, a = turn + (i * Math.PI) / n; return [rx * k * Math.cos(a), ry * k * Math.sin(a)]; });
  const roundRect = (w, h, radius, back) => {
    const x = w / 2, y = h / 2, r = Math.min(radius, x, y), k = r * 0.4477;
    const p = [["m", -x + r, -y], ["l", x - r, -y], ["b", x - k, -y, x, -y + k, x, -y + r], ["l", x, y - r], ["b", x, y - k, x - k, y, x - r, y], ["l", -x + r, y], ["b", -x + k, y, -x, y - k, -x, y - r], ["l", -x, -y + r], ["b", -x, -y + k, -x + k, -y, -x + r, -y]];
    return back ? p.map((c) => c.map((v, i) => (i % 2 ? -v : v))) : p;
  };
  const SPRITES = {
    dot: ring(1, 1),
    ring: [...ring(1, 1), ...ring(0.84, 0.84, 0, 0, true), ...ring(0.16, 0.1, -0.42, -0.46)],
    box: polygon([[-1, -1], [1, -1], [1, 1], [-1, 1]]),
    paper: polygon([[-1, -0.55], [1, -0.55], [1, 0.55], [-1, 0.55]]),
    bill: [...polygon([[-1, -0.5], [1, -0.5], [1, 0.5], [-1, 0.5]]), ...ring(0.26, 0.3, 0, 0, true)],
    line: polygon([[-1, -0.012], [1, -0.012], [1, 0.012], [-1, 0.012]]),
    tail: polygon([[-1, 0], [0.96, -0.035], [1, 0], [0.96, 0.035]]),
    beam: polygon([[-0.1, -1], [0.1, -1], [0.55, 1], [-0.55, 1]]),
    star: polygon(starPts(5, 0.45)),
    twinkle: polygon(starPts(4, 0.16)),
    flake: polygon(starPts(6, 0.4)),
    heart: [["m", 0, 0.92], ["b", -1.25, 0.05, -1.05, -0.9, -0.5, -0.9], ["b", -0.2, -0.9, 0, -0.65, 0, -0.45], ["b", 0, -0.65, 0.2, -0.9, 0.5, -0.9], ["b", 1.05, -0.9, 1.25, 0.05, 0, 0.92]],
    petal: [["m", -1, 0], ["b", -0.5, -0.85, 0.6, -0.7, 1, 0], ["b", 0.5, 0.5, -0.5, 0.6, -1, 0]],
    leaf: [["m", -1, 0], ["b", -0.4, -0.75, 0.4, -0.65, 1, 0], ["b", 0.4, 0.65, -0.4, 0.75, -1, 0]],
  };
  const rand = (n) => { let v = (n + 1) * 0x9e3779b1; v = Math.imul(v ^ (v >>> 15), v | 1); v ^= v + Math.imul(v ^ (v >>> 7), v | 61); return ((v ^ (v >>> 14)) >>> 0) / 4294967296; };
  const pickOf = (list, v) => list[Math.min(list.length - 1, Math.floor(v * list.length))];
  /** Things flying over the picture. Each moves in a straight line for its
   *  whole life: p shape, x/y from-to (share of the frame), s width px, s2
   *  size at the end, r from-to degrees, c colour, o opacity, fi/fo fade
   *  seconds, bl blur px. q.v(k) is the k-th random number of this one. */
  const FLY = {
    snow: (q) => ({ n: 46 + 90 * q.a, life: 4.5 + 4 * q.v(1), p: q.v(2) < 0.25 ? "flake" : "dot", x: [q.v(3), q.v(3) + (q.v(4) - 0.4) * 0.3], y: [-0.04, 1.04], s: 7 + 17 * q.v(5) ** 2, r: [0, 180 * (q.v(6) - 0.5)], c: "#ffffff", o: 0.55 + 0.45 * q.v(7), bl: q.v(5) > 0.75 ? 3 : 0 }),
    rain: (q) => ({ n: 60 + 120 * q.a, life: 0.5 + 0.35 * q.v(1), p: "line", x: [q.v(3) * 1.2, q.v(3) * 1.2 - 0.16], y: [-0.12, 1.12], s: 110 + 90 * q.v(5), aim: true, c: "#dbeafe", o: 0.25 + 0.4 * q.v(7) }),
    leaves: (q) => ({ n: 8 + 20 * q.a, life: 4 + 3 * q.v(1), p: "leaf", x: [q.v(3), q.v(3) + (q.v(4) - 0.5) * 0.7], y: [-0.06, 1.06], s: 34 + 34 * q.v(5), r: [360 * q.v(6), 360 * q.v(6) + 500 * (q.v(8) - 0.5)], c: pickOf(["#d97706", "#b45309", "#eab308", "#dc2626", "#84a53b"], q.v(7)), o: 0.95, bl: q.v(5) > 0.8 ? 4 : 0 }),
    petals: (q) => ({ n: 12 + 30 * q.a, life: 4.5 + 3 * q.v(1), p: "petal", x: [q.v(3), q.v(3) + (q.v(4) - 0.35) * 0.6], y: [-0.05, 1.05], s: 22 + 24 * q.v(5), r: [360 * q.v(6), 360 * q.v(6) + 420 * (q.v(8) - 0.5)], c: pickOf(["#ffc2d8", "#ff9dc0", "#ffe1ec", "#f9a8d4"], q.v(7)), o: 0.92, bl: q.v(5) > 0.8 ? 4 : 0 }),
    bokeh: (q) => ({ n: 10 + 18 * q.a, life: 3 + 3 * q.v(1), p: "dot", x: [q.v(3), q.v(3) + (q.v(4) - 0.5) * 0.12], y: [q.v(2), q.v(2) - 0.06], s: 70 + 170 * q.v(5), c: pickOf(["#ffd38a", "#ffb36b", "#ffe9c4", "#ff9fb0", "#9fd0ff"], q.v(7)), o: 0.16 + 0.3 * q.v(8), fi: 1, fo: 1, bl: 9 }),
    sparkle: (q) => ({ n: 12 + 34 * q.a, life: 0.7 + 0.9 * q.v(1), p: "twinkle", x: [q.v(3), q.v(3)], y: [q.v(2), q.v(2)], s: 26 + 60 * q.v(5), s2: 0.45, r: [0, 40], c: pickOf(["#ffffff", "#fff3c4", "#ffe08a"], q.v(7)), o: 1, fi: 0.3, fo: 0.35, bl: 1 }),
    dust: (q) => ({ n: 40 + 80 * q.a, life: 3 + 3 * q.v(1), p: "dot", x: [q.v(3), q.v(3) + (q.v(4) - 0.5) * 0.2], y: [q.v(2) + 0.06, q.v(2) - 0.1], s: 8 + 14 * q.v(5), c: pickOf(["#ffd76a", "#ffe9a8", "#f7b731"], q.v(7)), o: 0.5 + 0.5 * q.v(8), fi: 0.7, fo: 0.8, bl: 1.5 }),
    embers: (q) => ({ n: 30 + 70 * q.a, life: 1.6 + 2 * q.v(1), p: "dot", x: [q.v(3), q.v(3) + (q.v(4) - 0.5) * 0.35], y: [1.04, 0.25 + 0.5 * q.v(2)], s: 9 + 18 * q.v(5), s2: 0.35, c: pickOf(["#ff7a1a", "#ffb347", "#ff4d1a", "#ffd166"], q.v(7)), o: 0.95, fo: 0.7, bl: 2 }),
    meteor: (q) => ({ n: 3 + 8 * q.a, life: 0.7 + 0.6 * q.v(1), gap: 1.6 + 2 * q.v(9), p: "tail", x: [q.v(3) * 1.2 + 0.1, q.v(3) * 1.2 - 0.5], y: [-0.08 + 0.35 * q.v(2), 0.22 + 0.35 * q.v(2)], s: 190 + 130 * q.v(5), aim: true, c: "#ffffff", o: 0.95, fi: 0.1, fo: 0.35, bl: 1.5 }),
    confetti: (q) => ({ n: 36 + 80 * q.a, life: 2.6 + 2 * q.v(1), p: q.v(2) < 0.7 ? "paper" : "dot", x: [q.v(3), q.v(3) + (q.v(4) - 0.5) * 0.4], y: [-0.05, 1.05], s: 14 + 18 * q.v(5), r: [360 * q.v(6), 360 * q.v(6) + 1100 * (q.v(8) - 0.5)], c: pickOf(["#ef4444", "#f59e0b", "#22c55e", "#3b82f6", "#ec4899", "#a855f7", "#fde047"], q.v(7)), o: 1 }),
    hearts: (q) => ({ n: 10 + 26 * q.a, life: 3 + 2.5 * q.v(1), p: "heart", x: [q.v(3), q.v(3) + (q.v(4) - 0.5) * 0.25], y: [1.06, -0.08], s: 30 + 52 * q.v(5), r: [30 * (q.v(6) - 0.5), 30 * (q.v(8) - 0.5)], c: pickOf(["#ff4d6d", "#ff758f", "#ff2d87", "#ffb3c1"], q.v(7)), o: 0.92, fo: 0.8 }),
    bubbles: (q) => ({ n: 12 + 26 * q.a, life: 3.5 + 3 * q.v(1), p: "ring", x: [q.v(3), q.v(3) + (q.v(4) - 0.5) * 0.25], y: [1.08, -0.1], s: 36 + 90 * q.v(5), c: "#e0f7ff", o: 0.55 + 0.3 * q.v(7), bl: 1 }),
    money: (q) => ({ n: 12 + 26 * q.a, life: 2.8 + 2 * q.v(1), p: "bill", x: [q.v(3), q.v(3) + (q.v(4) - 0.5) * 0.4], y: [-0.08, 1.08], s: 74 + 46 * q.v(5), r: [360 * q.v(6), 360 * q.v(6) + 560 * (q.v(8) - 0.5)], c: pickOf(["#4ade80", "#22c55e", "#86efac", "#facc15"], q.v(7)), o: 0.96 }),
    stars: (q) => ({ n: 14 + 30 * q.a, life: 3 + 2.5 * q.v(1), p: "star", x: [q.v(3), q.v(3) + (q.v(4) - 0.5) * 0.25], y: [-0.06, 1.06], s: 24 + 38 * q.v(5), r: [0, 360 * (q.v(8) - 0.5)], c: pickOf(["#fde047", "#facc15", "#fff3b0"], q.v(7)), o: 0.95 }),
    rays: (q, i) => ({ n: 5 + 3 * q.a, life: 5 + 2 * q.v(1), p: "beam", x: [0.02 + 0.17 * i, 0.1 + 0.17 * i], y: [0.36, 0.36], s: 260 + 240 * q.v(5), ar: 4.6, r: [-28, -22], c: "#fff1c9", o: 0.1 + 0.18 * q.a, fi: 1.6, fo: 1.6, bl: 26 }),
    leak: (q, i) => ({ n: 4, life: 3.2 + 1.6 * q.v(1), p: "dot", x: [i % 2 ? 1.05 : -0.05, i % 2 ? 0.86 : 0.14], y: [0.15 + 0.7 * q.v(2), 0.2 + 0.6 * q.v(4)], s: 620 + 420 * q.v(5), c: pickOf(["#ff7a3d", "#ffb05c", "#ff4f7b", "#ffd28a"], q.v(7)), o: 0.22 + 0.36 * q.a, fi: 1.2, fo: 1.2, bl: 80 }),
    fog: (q) => ({ n: 7, life: 8 + 4 * q.v(1), p: "dot", x: [-0.3 + 1.3 * q.v(3), 0.1 + 1.3 * q.v(3)], y: [0.25 + 0.8 * q.v(2), 0.25 + 0.8 * q.v(2)], s: 900 + 500 * q.v(5), c: "#eef2f7", o: 0.1 + 0.2 * q.a, fi: 2, fo: 2, bl: 90 }),
  };
  /** What flies over the frame while this clip plays, in output px. */
  function sprites(clip, end, W, H) {
    const x = extra(clip), id = clip.fx_effect || "none", st = clip.start_time, en = end || st + clip.duration, unit = Math.min(W, H) / 1080, out = [], a = amount(x.fxAmt);
    const flash = (t, d, o) => { if (t < en - 0.01 && t >= st - 0.01) out.push({ p: "box", a: t, b: Math.min(en, t + d), x0: W / 2, x1: W / 2, y0: H / 2, y1: H / 2, s0: W * 1.1, s1: W * 1.1, ar: (H / W) * 1.02, r0: 0, r1: 0, c: "#ffffff", o, fi: 0, fo: d * 0.8, bl: 0 }); };
    if (id === "strobe") for (let t = st; t < en; t += 0.34) flash(t, 0.16, 0.35 + 0.6 * a);
    for (const t of Array.isArray(x.flash) ? x.flash : []) flash(st + num(t, 0), 0.22, 0.75);
    const make = FLY[id];
    if (!make) return out;
    const count = Math.round(make({ a, v: () => 0.5 }, 0).n);
    for (let i = 0; i < count; i++) {
      const f = make({ a, v: (k) => rand(i * 97 + k * 13) }, i), cycle = f.life + (f.gap || 0);
      for (let n = 0, t0 = st - cycle * rand(i * 31 + 7); t0 < en && n < 400; t0 += cycle, n++) {
        const t1 = t0 + f.life, from = Math.max(t0, st), to = Math.min(t1, en);
        if (to - from < 0.03) continue;
        // Cut to the clip's own time, keeping the place it has at that moment.
        const at = (pair, t) => pair[0] + (pair[1] - pair[0]) * ((t - t0) / f.life), r = f.aim ? [0, 0] : f.r || [0, 0];
        const turn = f.aim ? (Math.atan2((f.y[1] - f.y[0]) * H, (f.x[1] - f.x[0]) * W) * 180) / Math.PI : 0, size = [f.s * unit, f.s * unit * (f.s2 || 1)];
        out.push({ p: f.p, a: from, b: to, x0: at(f.x, from) * W, x1: at(f.x, to) * W, y0: at(f.y, from) * H, y1: at(f.y, to) * H, s0: at(size, from), s1: at(size, to), ar: f.ar || 1, r0: turn + at(r, from), r1: turn + at(r, to), c: f.c, o: f.o, fi: from === t0 ? f.fi || 0 : 0, fo: to === t1 ? f.fo || 0 : 0, bl: (f.bl || 0) * unit });
      }
    }
    return out;
  }
  /** Where one of them is at time t, or null when it is not there. */
  function spriteAt(p, t) {
    if (t < p.a || t >= p.b) return null;
    const u = (t - p.a) / (p.b - p.a), mix = (a, b) => a + (b - a) * u, half = (p.b - p.a) / 2;
    const o = p.o * (p.fi ? Math.min(1, (t - p.a) / Math.min(p.fi, half)) : 1) * (p.fo ? Math.min(1, (p.b - t) / Math.min(p.fo, p.fi ? half : p.b - p.a)) : 1);
    return { x: mix(p.x0, p.x1), y: mix(p.y0, p.y1), s: mix(p.s0, p.s1), r: mix(p.r0, p.r1), o };
  }

  // ---------- animations ----------
  // State: x/y fraction of the frame, s scale x, r degrees, o opacity,
  // b blur (px, short side 1080), c share of letters shown, k share of words lit.
  const ANIM_IN = [
    ["fade", "Hiện dần"], ["up", "Trượt lên"], ["down", "Trượt xuống"], ["left", "Trượt sang trái"], ["right", "Trượt sang phải"],
    ["zoom", "Phóng to dần"], ["zoomout", "Thu nhỏ vào"], ["pop", "Bật nảy"], ["bounce", "Rơi nảy"], ["spin", "Xoay vào"], ["blur", "Mờ rồi rõ"], ["swing", "Lắc lư vào"],
  ];
  // Ids that start with l move letter by letter, with w word by word.
  const ANIM_IN_TEXT = [
    ["type", "Gõ từng chữ"], ["lup", "Từng chữ trồi lên"], ["ldrop", "Từng chữ rơi xuống"], ["lpop", "Từng chữ bật ra"], ["lspin", "Từng chữ xoay vào"],
    ["lfade", "Từng chữ hiện dần"], ["lzoom", "Từng chữ thu về"], ["lfly", "Chữ bay về chỗ"], ["wpop", "Từng từ bật ra"], ["wup", "Từng từ trồi lên"],
  ];
  const ANIM_OUT = [
    ["fade", "Mờ dần"], ["up", "Trượt lên"], ["down", "Trượt xuống"], ["left", "Trượt sang trái"], ["right", "Trượt sang phải"],
    ["zoom", "Thu nhỏ biến mất"], ["zoomout", "Phóng to biến mất"], ["pop", "Co lại"], ["spin", "Xoay ra"], ["blur", "Nhòe dần"],
  ];
  const ANIM_OUT_TEXT = [["lup", "Từng chữ chìm xuống"], ["ldrop", "Từng chữ bay lên"], ["lpop", "Từng chữ co lại"], ["lfade", "Từng chữ mờ đi"], ["lfly", "Chữ bay tản ra"], ["wpop", "Từng từ co lại"]];
  const ANIM_COMBO = [
    ["pulse", "Phập phồng"], ["heart", "Nhịp tim"], ["shake", "Rung"], ["swing", "Đung đưa"], ["float", "Bồng bềnh"], ["breathe", "Phóng thu chậm"], ["spin", "Xoay tròn"], ["flash", "Nhấp nháy"],
  ];
  const ANIM_COMBO_TEXT = [
    ["karaoke", "Sáng từng từ"], ["karabox", "Khung chạy theo từ"], ["karapop", "Từ đang đọc phóng to"],
    ["lwave", "Chữ gợn sóng"], ["ljump", "Chữ nhún lần lượt"], ["lswing", "Chữ lắc lư"], ["lshake", "Chữ run"], ["lcolor", "Đổi màu cầu vồng"],
  ];
  const LETTER_LOOP = { lwave: 1.6, ljump: 1.8, lswing: 1.4, lshake: 0.8, lcolor: 2.4 };
  const APART = ["lup", "ldrop", "lpop", "lspin", "lfade", "lzoom", "lfly", "wpop", "wup"];
  const apart = (v) => !!v && APART.includes(v.id);
  /** One letter while it comes in: x/y in letter heights. */
  function letterIn(id, u, i) {
    const e = outCubic(u), o = Math.min(1, u * 2.5);
    switch (id) {
      case "lup": case "wup": return { y: 0.9 * (1 - e), o };
      case "ldrop": return { y: -1.4 * (1 - outBounce(u)), o };
      case "lpop": case "wpop": return { s: Math.max(0.02, outBack(u)), o: Math.min(1, u * 4) };
      case "lspin": return { r: -180 * (1 - e), s: 0.2 + 0.8 * e, o };
      case "lfade": return { o: u };
      case "lzoom": return { s: 3 - 2 * e, o: u };
      case "lfly": return { x: (rand(i * 3) - 0.5) * 12 * (1 - e), y: (rand(i * 3 + 1) - 0.5) * 12 * (1 - e), r: (rand(i * 3 + 2) - 0.5) * 360 * (1 - e), o };
      default: return {};
    }
  }
  const hue = (h) => { const f = (n) => { const k = (n + h * 12) % 12; return Math.round(255 * (0.6 - 0.4 * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, "0"); }; return `#${f(0)}${f(8)}${f(4)}`; };
  /** How letter i of n (word w of wn) stands apart from its clip at time t. */
  function letterAt(clip, t, i, n, w, wn) {
    const x = extra(clip), st = clip.start_time, d = Math.max(0.01, clip.duration), out = { x: 0, y: 0, s: 1, r: 0, o: 1, c: "", on: false };
    const put = (v) => { out.x += v.x || 0; out.y += v.y || 0; out.s *= v.s === undefined ? 1 : v.s; out.r += v.r || 0; out.o *= v.o === undefined ? 1 : v.o; };
    const stagger = (id, len, at) => { const word = id[0] === "w", k = word ? w : i, m = word ? wn : n, own = m > 1 ? 0.5 * len : len; return clamp((at - (m > 1 ? ((len - own) * k) / (m - 1) : 0)) / own, 0, 1); };
    if (apart(x.in)) put(letterIn(x.in.id, stagger(x.in.id, clamp(num(x.in.d, 0.5), 0.1, d), t - st), i));
    if (apart(x.out)) { const len = clamp(num(x.out.d, 0.5), 0.1, d); put(letterIn(x.out.id, 1 - stagger(x.out.id, len, t - (st + d - len)), i)); }
    const id = x.combo && x.combo.id, sec = LETTER_LOOP[id];
    if (sec) {
      const p = ((t - st) / sec) % 1;
      if (id === "lwave") put({ y: 0.16 * Math.sin(TAU * (p - i / 9)) });
      else if (id === "ljump") { const q = (p * 1.25 - i / Math.max(8, n)) * 4; put({ y: q > 0 && q < 1 ? -0.42 * Math.sin(q * Math.PI) : 0 }); }
      else if (id === "lswing") put({ r: 12 * Math.sin(TAU * (p + i * 0.17)) });
      else if (id === "lshake") put({ x: 0.04 * Math.sin(TAU * (p * 6 + i * 0.37)), y: 0.05 * Math.cos(TAU * (p * 5 + i * 0.61)), r: 4 * Math.sin(TAU * (p * 4 + i * 0.23)) });
      else if (id === "lcolor") out.c = hue((((i / 14 - p) % 1) + 1) % 1);
    }
    if (id === "karabox" || id === "karapop") { out.on = w === Math.min(wn - 1, Math.max(0, Math.floor(((t - st) / d) * wn))); if (id === "karapop" && out.on) out.s *= 1.18; }
    return out;
  }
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
    // m: px inside the edge of the part already showing the next picture, at
    // p.x, p.y of a p.W x p.H frame (p.R half the diagonal, p.c from the middle).
    { id: "diag", name: "Quét chéo", group: "Quét", m: (e, p) => (e * 1.04 - (p.x / p.W + p.y / p.H) / 2) * p.W },
    { id: "diagr", name: "Quét chéo ngược", group: "Quét", m: (e, p) => (e * 1.04 - (1 - p.x / p.W + p.y / p.H) / 2) * p.W },
    { id: "wave", name: "Sóng", group: "Quét", m: (e, p) => e * (p.W * 1.16) - p.W * 0.08 - p.x + p.W * 0.06 * Math.sin((p.y / p.H) * TAU * 3 + e * 6) },
    { id: "zigzag", name: "Răng cưa", group: "Quét", m: (e, p) => e * (p.W * 1.16) - p.W * 0.08 - p.x + p.W * 0.28 * (Math.abs((((p.y / p.H) * 8) % 1) - 0.5) - 0.25) },
    { id: "circle", name: "Vòng tròn mở", group: "Theo hình", m: (e, p) => e * p.R * 1.03 - p.c },
    { id: "circlein", name: "Vòng tròn khép", group: "Theo hình", m: (e, p) => p.c - (1 - e) * p.R * 1.03 },
    { id: "heart", name: "Trái tim", group: "Theo hình", m: (e, p) => (e < 0.005 ? -9 : -maskEdge("heart", e * e * 5.4, p.x, p.y, p.W, p.H)) },
    { id: "starr", name: "Ngôi sao", group: "Theo hình", m: (e, p) => (e < 0.005 ? -9 : -maskEdge("star", e * e * 6.5, p.x, p.y, p.W, p.H)) },
    { id: "clock", name: "Kim đồng hồ", group: "Theo hình", m: (e, p) => (e * 1.01 - ((Math.atan2(p.x - p.W / 2, p.H / 2 - p.y) / TAU + 1) % 1)) * TAU * Math.max(p.c, 2) },
    { id: "drops", name: "Giọt loang", group: "Theo hình", m: (e, p) => { let best = -1e9; for (let i = 0; i < 12; i++) best = Math.max(best, clamp(e * 1.5 - rand(i * 5) * 0.5, 0, 1) * p.R * 0.62 - Math.hypot(p.x - (((i % 3) + 0.2 + 0.6 * rand(i * 5 + 1)) * p.W) / 3, p.y - ((Math.floor(i / 3) + 0.2 + 0.6 * rand(i * 5 + 2)) * p.H) / 4) - 1.5); return best; } },
    { id: "doorh", name: "Mở cửa ngang", group: "Mở cửa", m: (e, p) => e * p.W * 0.51 - Math.abs(p.x - p.W / 2) },
    { id: "doorv", name: "Mở cửa dọc", group: "Mở cửa", m: (e, p) => e * p.H * 0.51 - Math.abs(p.y - p.H / 2) },
    { id: "doorin", name: "Khép từ hai bên", group: "Mở cửa", m: (e, p) => Math.abs(p.x - p.W / 2) - (1 - e) * p.W * 0.51 },
    { id: "blinds", name: "Rèm dọc", group: "Mở cửa", m: (e, p) => (e * 1.05 - (((p.x / p.W) * 7) % 1)) * (p.W / 7) },
    { id: "blindsh", name: "Rèm ngang", group: "Mở cửa", m: (e, p) => (e * 1.05 - (((p.y / p.H) * 10) % 1)) * (p.H / 10) },
    { id: "checker", name: "Ô bàn cờ", group: "Mở cửa", m: (e, p) => { const z = p.W / 5, i = Math.floor(p.x / z), j = Math.floor(p.y / z), k = clamp(e * 1.6 - ((i + j) % 2) * 0.55, 0, 1); return (k * 1.04 - Math.max(Math.abs(p.x / z - i - 0.5), Math.abs(p.y / z - j - 0.5)) * 2) * (z / 2); } },
    { id: "tear", name: "Xé giấy dọc", group: "Đặc biệt", m: (e, p) => e * p.W * 1.5 - p.W * 0.22 - p.x + (p.y / p.H - 0.5) * p.W * 0.2 + rough(p.y / p.W, 1) * p.W * 0.05, rim: (d, p) => paper(d, p, p.y / p.W) },
    { id: "tearh", name: "Xé giấy ngang", group: "Đặc biệt", m: (e, p) => e * p.H * 1.3 - p.H * 0.14 - p.y + (p.x / p.W - 0.5) * p.W * 0.14 + rough(p.x / p.W, 2) * p.W * 0.05, rim: (d, p) => paper(d, p, p.x / p.W) },
    { id: "page", name: "Lật trang", group: "Đặc biệt", m: (e, p) => p.x - p.W * 1.36 + e * p.W * 1.75 + (p.y / p.H - 0.5) * p.W * 0.18, rim: (d, p) => { const q = -d / (p.W * 0.16); return q < 0 ? [235, 0] : q < 1 ? [Math.round(176 + 76 * Math.sin(q * Math.PI * 0.85)), 1] : [0, 0.42 * Math.max(0, 1 - (q - 1) * 1.6)]; } },
    { id: "shatter", name: "Vỡ kính", group: "Đặc biệt", m: (e, p) => { const s = shard(p); return clamp(e * 1.5 - s[1] * 0.5, 0, 1) * p.W * 0.24 - s[0] - 1; }, rim: (d, p, e) => [255, shard(p)[0] < p.W * 0.006 ? Math.min(1, e * 8) * 0.9 : d > -p.W * 0.012 && d < 0 ? 0.75 : 0] },
    { id: "dissolve", name: "Tan thành hạt", group: "Đặc biệt", m: (e, p) => { const z = p.W / 48; return (e * 1.04 - 0.02 - rand(Math.floor(p.x / z) * 131 + Math.floor(p.y / z) * 7 + 3)) * p.W * 0.2; } },
    { id: "fliph", name: "Lật ngang", group: "Đặc biệt", a: (u) => ({ sx: Math.max(0.01, Math.cos(u * Math.PI)), o: u < 0.5 ? 1 : 0 }), b: (u) => ({ sx: Math.max(0.01, -Math.cos(u * Math.PI)), o: u < 0.5 ? 0 : 1 }) },
    { id: "flipv", name: "Lật dọc", group: "Đặc biệt", a: (u) => ({ sy: Math.max(0.01, Math.cos(u * Math.PI)), o: u < 0.5 ? 1 : 0 }), b: (u) => ({ sy: Math.max(0.01, -Math.cos(u * Math.PI)), o: u < 0.5 ? 0 : 1 }) },
    { id: "squeeze", name: "Ép ngang", group: "Đặc biệt", a: (u) => ({ sx: Math.max(0.01, 1 - inOut(u)), x: -inOut(u) / 2 }), b: (u) => ({ sx: Math.max(0.01, inOut(u)), x: (1 - inOut(u)) / 2 }) },
    { id: "spiral", name: "Xoắn ốc", group: "Máy quay", a: (u) => ({ r: 220 * inOut(u), s: 1 - 0.75 * inOut(u) }), b: (u) => ({ r: -220 * (1 - inOut(u)), s: 0.25 + 0.75 * inOut(u), o: late(u) }) },
    { id: "zoomblur", name: "Phóng nhòe", group: "Máy quay", a: (u) => ({ s: 1 + 1.4 * inOut(u), b: 24 * Math.sin(u * Math.PI) }), b: (u) => ({ s: 2.2 - 1.2 * inOut(u), b: 24 * Math.sin(u * Math.PI), o: late(u) }) },
    { id: "bounce", name: "Rơi nảy", group: "Máy quay", b: (u) => ({ y: -(1 - outBounce(u)) }) },
    { id: "jitter", name: "Giật nhiễu", group: "Ánh sáng", a: (u) => ({ x: 0.05 * Math.sin(u * TAU * 7), y: 0.02 * Math.cos(u * TAU * 5) }), b: (u) => ({ o: u > 0.8 || Math.floor(u * 10) % 2 ? 1 : 0, x: 0.05 * Math.sin(u * TAU * 6) * (1 - u) }) },
    { id: "burn", name: "Cháy phim", group: "Ánh sáng", cover: "#ff9a3c", a: (u) => ({ b: 14 * Math.min(1, u * 2) }), b: (u) => ({ o: u < 0.5 ? 0 : 1, b: 14 * Math.min(1, 2 - 2 * u) }) },
    { id: "pink", name: "Chớp hồng", group: "Ánh sáng", cover: "#ff5fa2", b: (u) => ({ o: u < 0.5 ? 0 : 1 }) },
    { id: "streak", name: "Vệt sáng", group: "Ánh sáng", light: true, m: (e, p) => e * p.W * 1.5 - p.W * 0.25 - p.x },
  ];
  // Uneven edge of torn paper, and the cracks of broken glass.
  function rough(v, seed) {
    let sum = 0;
    for (const [f, a] of [[5, 0.55], [17, 0.28], [53, 0.17]]) { const q = v * f, i = Math.floor(q), k = q - i, s = k * k * (3 - 2 * k), h = (n) => rand(n * 11 + seed * 1009 + f) - 0.5; sum += a * (h(i) + (h(i + 1) - h(i)) * s); }
    return sum * 2;
  }
  function paper(d, p, v) {
    const band = p.W * (0.028 + 0.02 * rough(v * 1.7, 5));
    return d >= 0 ? [246, 0] : d > -band ? [246, 1] : [0, 0.38 * Math.max(0, 1 - (-d - band) / (p.W * 0.05))];
  }
  let shards = null;
  /** Distance to the nearest crack and a random number of the piece, kept for
   *  the whole transition as it does not change. */
  function shard(p) {
    if (!shards || shards.W !== p.W || shards.H !== p.H) shards = { W: p.W, H: p.H, at: new Array(p.W * p.H) };
    const i = Math.floor(p.y) * p.W + Math.floor(p.x);
    return (shards.at[i] ||= shardAt(p));
  }
  function shardAt(p) {
    let a = 1e9, b = 1e9, who = 0;
    const gx = p.W / 4, gy = p.H / 6, i0 = Math.floor(p.x / gx), j0 = Math.floor(p.y / gy);
    for (let j = j0 - 1; j <= j0 + 1; j++) for (let i = i0 - 1; i <= i0 + 1; i++) {
      const n = (i + 3) * 37 + (j + 3) * 101, q = Math.hypot(p.x - (i + rand(n)) * gx, p.y - (j + rand(n + 1)) * gy);
      if (q < a) { b = a; a = q; who = n; } else if (q < b) b = q;
    }
    return [(b - a) / 2, rand(who + 2)];
  }
  /** The part of the incoming picture that shows, as W x H bytes; grey and
   *  alpha are what is drawn along its edge (paper, shadow, cracks). */
  function wipePixels(type, u, W, H) {
    const n = W * H, mask = new Uint8Array(n), e = inOut(clamp(u, 0, 1)), p = { W, H, R: Math.hypot(W, H) / 2, x: 0, y: 0, c: 0 };
    const grey = type.rim ? new Uint8Array(n) : null, alpha = type.rim ? new Uint8Array(n) : null;
    if (u >= 1) mask.fill(255);
    if (u <= 0 || u >= 1) return { mask, grey, alpha };
    for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) {
      p.x = x + 0.5; p.y = y + 0.5; p.c = Math.hypot(p.x - W / 2, p.y - H / 2);
      const d = type.m(e, p);
      mask[i] = clamp(0.5 + d / 1.5, 0, 1) * 255;
      if (grey) { const v = type.rim(d, p, e); grey[i] = v[0]; alpha[i] = v[1] * 255; }
    }
    return { mask, grey, alpha };
  }
  /** Beams that cross the picture during a "light" transition. */
  function lightSprites(list, W, H) {
    const out = [], unit = Math.min(W, H) / 1080;
    for (const t of list) {
      if (!t.type.light || !t.b) continue;
      // Follows the eased edge of the wipe in short straight pieces.
      const N = 8, x = (u) => inOut(u) * W * 1.5 - W * 0.25;
      for (const [w, o, bl] of [[300, 0.8, 40], [80, 1, 12]]) for (let i = 0; i < N; i++) out.push({ p: "box", a: t.at + (t.d * i) / N, b: t.at + (t.d * (i + 1)) / N, x0: x(i / N), x1: x((i + 1) / N), y0: H / 2, y1: H / 2, s0: w * unit, s1: w * unit, ar: (H * 1.3) / (w * unit), r0: 0, r1: 0, c: "#ffffff", o, fi: 0, fo: 0, bl: bl * unit });
    }
    return out;
  }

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
    const keys = keyframes(clip);
    if (keys.length) {
      const px = text ? 100 : W, py = text ? 100 : H, mark = (v) => ({ x: v.x / px, y: v.y / py, s: Math.max(0.01, v.s / 100), r: v.r, o: clamp(v.o / 100, 0, 1) });
      // One part per stretch between two points, so each can have its own ease.
      if (keys.length === 1) win(st, en, () => mark(keys[0]), true);
      else list.push({ kind: "win", a: st, b: en, lin: false, knots: keyKnots(keys, d), f: (u) => mark(keyAt(keys, u * d)) });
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
    // Letters move on their own (letterAt); these only mark the time it takes.
    if (apart(x.in)) win(st, st + clamp(num(x.in.d, 0.5), 0.1, d), () => ({}));
    if (apart(x.out)) win(en - clamp(num(x.out.d, 0.5), 0.1, d), en, () => ({}));
    if (x.combo && LETTER_LOOP[x.combo.id]) list.push({ kind: "loop", a: st, sec: LETTER_LOOP[x.combo.id], f: () => ({}) });
    if (x.in && x.in.id && !apart(x.in)) win(st, st + clamp(num(x.in.d, 0.5), 0.1, d), (u) => enter(x.in.id, u, text));
    if (x.out && x.out.id && !apart(x.out)) win(en - clamp(num(x.out.d, 0.5), 0.1, d), en, (u) => leave(x.out.id, u, text));
    if (x.combo && /^kara/.test(x.combo.id || "")) win(st, en, (u) => ({ k: u }), true);
    else if (x.combo) rep(x.combo.id);
    for (const t of (opts && opts.transitions) || []) {
      if (t.b && t.b.id === clip.id) { if (t.type.b) win(t.at, t.at + t.d, t.type.b); }
      else if (t.a && t.a.id === clip.id) {
        if (t.b) { if (t.type.a) win(t.at, t.at + t.d, t.type.a); }
        else win(t.at - t.d, t.at, (u) => ({ o: 1 - u }), true);
      }
    }
    return list;
  }
  // ---------- keyframes: fx_json.kf = [{ t, x, y, s, r, o, e }] ----------
  // t seconds from the clip's start; the rest is what the point adds to the
  // clip's own place (px, or % for text), size %, turn and opacity %. e is how
  // it moves on to the next point.
  const EASES = [["io", "Êm hai đầu"], ["lin", "Đều"], ["in", "Chậm rồi nhanh"], ["out", "Nhanh rồi chậm"], ["back", "Vượt nhẹ"], ["hold", "Giữ rồi nhảy"]];
  const ease = (id, u) => (id === "io" ? inOut(u) : id === "in" ? u * u * u : id === "out" ? outCubic(u) : id === "back" ? outBack(u) : id === "hold" ? 0 : u);
  function keyframes(clip) {
    const list = extra(clip).kf;
    return Array.isArray(list) ? list.filter((k) => k && Number.isFinite(Number(k.t))).map((k) => ({ t: Number(k.t), x: num(k.x, 0), y: num(k.y, 0), s: num(k.s, 100), r: num(k.r, 0), o: num(k.o, 100), e: k.e || "io" })).sort((a, b) => a.t - b.t) : [];
  }
  function keyAt(keys, t) {
    if (!keys.length) return { x: 0, y: 0, s: 100, r: 0, o: 100 };
    const i = keys.findIndex((k) => k.t > t);
    if (i === 0) return keys[0];
    if (i < 0) return keys[keys.length - 1];
    const a = keys[i - 1], b = keys[i], u = ease(a.e, (t - a.t) / Math.max(0.001, b.t - a.t)), out = {};
    for (const k of ["x", "y", "s", "r", "o"]) out[k] = a[k] + (b[k] - a[k]) * u;
    return out;
  }
  /** Places (0..1 of the clip) between which the movement is close to straight. */
  function keyKnots(keys, d) {
    const us = new Set([0, 1]);
    keys.forEach((k, i) => {
      const u0 = clamp(k.t / d, 0, 1), next = keys[i + 1];
      us.add(u0);
      if (!next) return;
      const u1 = clamp(next.t / d, 0, 1);
      if (k.e === "hold") us.add(Math.max(u0, u1 - 0.001));
      else if (k.e !== "lin") for (let n = 1; n < 8; n++) us.add(u0 + ((u1 - u0) * n) / 8);
    });
    return [...us].sort((a, b) => a - b);
  }

  // ---------- speed curve: fx_json.curve = [[place 0..1, speed x], ...] ----------
  const CURVES = [
    { id: "montage", name: "Dồn nhịp", p: [[0, 1], [0.2, 2.6], [0.4, 0.5], [0.6, 2.6], [0.8, 0.5], [1, 1]] },
    { id: "hero", name: "Anh hùng", p: [[0, 2.4], [0.35, 2.4], [0.45, 0.4], [0.6, 0.4], [0.7, 2.4], [1, 2.4]] },
    { id: "bullet", name: "Đạn bay", p: [[0, 3.2], [0.4, 3.2], [0.46, 0.25], [0.58, 0.25], [0.64, 3.2], [1, 3.2]] },
    { id: "jump", name: "Nhảy nhịp", p: [[0, 0.7], [0.42, 0.7], [0.48, 4], [0.54, 4], [0.6, 0.7], [1, 0.7]] },
    { id: "fastin", name: "Nhanh rồi chậm", p: [[0, 3.4], [0.35, 3], [0.6, 0.8], [1, 0.6]] },
    { id: "fastout", name: "Chậm rồi nhanh", p: [[0, 0.6], [0.4, 0.8], [0.65, 3], [1, 3.4]] },
  ];
  const curveCache = new Map();
  /** For a clip with a speed curve or ramp: q(v) share of the source played
   *  after share v of the clip, g(v) speed there against the average. */
  function speedMap(clip) {
    const raw = extra(clip).curve, K = 1.1, mode = clip.speed_mode;
    const pts = Array.isArray(raw) && raw.length > 1 ? raw.map((p) => [clamp(num(p[0], 0), 0, 1), clamp(num(p[1], 1), 0.1, 8)]).sort((a, b) => a[0] - b[0]) : null;
    if (!pts && mode !== "ramp-up" && mode !== "ramp-down") return null;
    const key = pts ? JSON.stringify(pts) : mode;
    if (curveCache.has(key)) return curveCache.get(key);
    const speed = (v) => {
      const i = pts.findIndex((p) => p[0] > v);
      if (i <= 0) return i === 0 ? pts[0][1] : pts[pts.length - 1][1];
      const a = pts[i - 1], b = pts[i];
      return a[1] + (b[1] - a[1]) * inOut((v - a[0]) / Math.max(1e-6, b[0] - a[0]));
    };
    const N = 48, sum = [0];
    if (pts) for (let i = 0; i < N; i++) { let s = 0; for (let k = 0; k < 4; k++) s += speed((i + (k + 0.5) / 4) / N); sum.push(sum[i] + s / 4 / N); }
    // The two ramps keep the exponential curve they always had.
    else for (let i = 1; i <= N; i++) { const v = i / N; sum.push(mode === "ramp-up" ? -Math.log(1 - v * (1 - Math.exp(-K))) / K : Math.log(1 + v * (Math.exp(K) - 1)) / K); }
    const mean = sum[N], table = sum.map((v) => v / mean);
    const q = (v) => { const z = clamp(v, 0, 1) * N, i = Math.min(N - 1, Math.floor(z)); return table[i] + (table[i + 1] - table[i]) * (z - i); };
    const g = (v) => { const i = Math.min(N - 1, Math.floor(clamp(v, 0, 1) * N)); return (table[i + 1] - table[i]) * N; };
    const map = { q, g, table, mean };
    if (curveCache.size > 100) curveCache.clear();
    curveCache.set(key, map);
    return map;
  }
  /** The settings of both halves when a clip is cut `at` seconds after its
   *  start, and how much of its source the first half plays. */
  function splitExtra(clip, at) {
    const { in: enter, out: leave, kf, flash, curve, ...rest } = structuredClone(extra(clip)), d = Math.max(0.01, clip.duration), left = { ...rest }, right = structuredClone(rest);
    if (enter) left.in = enter;
    if (leave) right.out = leave;
    const keys = keyframes(clip), r3 = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === "number" ? Math.round(v * 1000) / 1000 : v]));
    if (keys.length) {
      const mid = r3(keyAt(keys, at)), i = keys.findIndex((k) => k.t > at), a = keys[i - 1], b = keys[i];
      left.kf = keys.filter((k) => k.t < at - 0.01).map(r3); right.kf = keys.filter((k) => k.t > at + 0.01).map((k) => r3({ ...k, t: k.t - at }));
      // An eased stretch that is cut is kept by a few straight points of its own.
      const bits = a && b && a.e !== "lin" && a.e !== "hold" ? 6 : 0, point = (t) => ({ ...r3(keyAt(keys, t)), e: "lin" });
      if (bits) { left.kf[left.kf.length - 1].e = "lin"; for (let n = 1; n < bits; n++) { const l = a.t + ((at - a.t) * n) / bits, q = at + ((b.t - at) * n) / bits; left.kf.push({ ...point(l), t: Math.round(l * 1000) / 1000 }); right.kf.splice(n - 1, 0, { ...point(q), t: Math.round((q - at) * 1000) / 1000 }); } }
      left.kf.push({ ...mid, t: Math.round(at * 1000) / 1000, e: "lin" });
      right.kf.unshift({ ...mid, t: 0, e: a && b && a.e === "hold" ? "hold" : "lin" });
    }
    if (Array.isArray(flash)) { left.flash = flash.filter((t) => t < at); right.flash = flash.filter((t) => t >= at).map((t) => Math.round((t - at) * 1000) / 1000); }
    const map = speedMap(clip), v = at / d, share = map ? map.q(v) : v, out = { share, curved: !!(map && curve), leftSpeed: 1, rightSpeed: 1 };
    if (out.curved) {
      const piece = (a, b) => Array.from({ length: 13 }, (_, i) => [Math.round((i / 12) * 1000) / 1000, Math.round(map.g(Math.min(0.9999, a + ((b - a) * i) / 12)) * map.mean * 1000) / 1000]);
      left.curve = piece(0, v); right.curve = piece(v, 1);
      out.leftSpeed = share / v; out.rightSpeed = (1 - share) / (1 - v);
    }
    const text = (o) => (Object.keys(o).length ? JSON.stringify(o) : "");
    return { ...out, left: text(left), right: text(right) };
  }

  const NEUTRAL = { x: 0, y: 0, s: 1, sx: 1, sy: 1, r: 0, o: 1, b: 0, c: 1, k: -1, wx: 0, wy: 0 };
  const partAt = (p, t) => (p.kind === "loop" ? p.f((((t - p.a) / p.sec) % 1 + 1) % 1) : p.f(clamp((t - p.a) / (p.b - p.a), 0, 1)));
  function stateAt(list, t) {
    const out = { ...NEUTRAL };
    for (const p of list) {
      const v = partAt(p, t);
      for (const k of Object.keys(v)) {
        if (k === "s" || k === "o" || k === "sx" || k === "sy") out[k] *= v[k];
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
    { name: "Segoe UI Black", ratio: 1.33, css: "'Segoe UI Black', 'Segoe UI', sans-serif" },
    { name: "Segoe UI Light", ratio: 1.33, css: "'Segoe UI Light', 'Segoe UI', sans-serif" },
    { name: "Corbel", ratio: 1.221, css: "Corbel, Calibri, sans-serif" },
    { name: "Cambria", ratio: 1.172, css: "Cambria, 'Times New Roman', serif" },
    { name: "Consolas", ratio: 1.171, css: "Consolas, 'Courier New', monospace" },
  ];
  // Georgia has no Vietnamese letters, so it is drawn with Constantia.
  function fontOf(family) {
    const name = String(family || "").split(",")[0].replace(/["']/g, "").trim().toLowerCase();
    return FONTS.find((f) => f.name.toLowerCase() === (name === "georgia" ? "constantia" : name)) || FONTS[0];
  }
  const mixHex = (a, b, u) => { const p = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)), x = p(a), y = p(b); return `#${x.map((v, i) => Math.round(v + (y[i] - v) * u).toString(16).padStart(2, "0")).join("")}`; };
  /** Rows of words no wider than `max`, evened out the way libass does it. */
  function breakRows(words, wide, max) {
    const rows = [[]];
    for (const word of words) {
      const row = rows[rows.length - 1];
      if (row.length && wide([...row, word]) > max) rows.push([word]); else row.push(word);
    }
    for (let again = true, left = 200; again && left > 0; left--) {
      again = false;
      for (let i = 0; i + 1 < rows.length; i++) {
        const a = rows[i], b = rows[i + 1];
        if (a.length < 2) continue;
        const a2 = a.slice(0, -1), b2 = [a[a.length - 1], ...b];
        if (Math.abs(wide(a2) - wide(b2)) < Math.abs(wide(a) - wide(b))) { rows[i] = a2; rows[i + 1] = b2; again = true; }
      }
    }
    return rows;
  }
  /** Whether the letters of this text are placed one by one. */
  function byLetter(clip) {
    const x = extra(clip), t = x.txt || {}, c = x.combo && x.combo.id;
    return !!(t.cs || t.gr || num(t.cv, 0) || t.shape || apart(x.in) || apart(x.out) || LETTER_LOOP[c] || c === "karabox" || c === "karapop");
  }
  /** Places every letter, around the middle of the text. `widthOf` gives the
   *  width of a letter at size 1; size, spacing and max are in px. */
  function layoutText(st, size, spacing, max, widthOf) {
    const w1 = (ch) => widthOf(ch) * size + spacing, wide = (words) => [...words.join(" ")].reduce((s, ch) => s + w1(ch), 0);
    const rows = st.text.split("\n").flatMap((part) => breakRows(part.trim().split(/[ \t]+/), wide, max)), lh = size * st.font.ratio;
    const widths = rows.map((row) => Math.max(0, wide(row) - spacing)), w = Math.max(1, ...widths), h = rows.length * lh, letters = [], words = [];
    const angle = (st.curve / 100) * Math.PI * 1.7, R = angle ? w / angle : 0;
    rows.forEach((row, j) => {
      let x = -widths[j] / 2;
      const y = -h / 2 + lh * (j + 0.5);
      row.forEach((word, k) => {
        if (k) x += w1(" ");
        if (!word) return;
        const from = x;
        for (const ch of word) {
          const cw = w1(ch) - spacing, g = { ch, w: cw, x: x + cw / 2, y, r: 0, i: letters.length, word: words.length };
          // Bent text: the row lies on a circle, upwards for a positive bend.
          if (R) { const a = g.x / R, q = R - y; g.r = (a * 180) / Math.PI; g.x = q * Math.sin(a); g.y = R - q * Math.cos(a); }
          letters.push(g); x += cw + spacing;
        }
        words.push({ x: (from + x - spacing) / 2, y, w: x - spacing - from, h: lh });
      });
    });
    let W = w, H = h;
    if (R && letters.length) {
      const span = (k) => { const v = letters.map((g) => g[k]); return [Math.min(...v), Math.max(...v)]; }, [x0, x1] = span("x"), [y0, y1] = span("y");
      for (const g of letters) g.y -= (y0 + y1) / 2;
      words.forEach((q, n) => { const own = letters.filter((g) => g.word === n), m = own[own.length >> 1]; q.x = m.x; q.y = m.y; q.r = m.r; });
      W = x1 - x0 + size * 0.7; H = y1 - y0 + lh;
    }
    return { letters, words, w: W, h: H, lh, size };
  }
  /** The letters of a laid out text at time t, in px around its middle, with
   *  the word boxes lit up then; `s` is the state of the whole text. */
  function lettersAt(clip, st, L, t, s) {
    const n = L.letters.length, wn = L.words.length, combo = (extra(clip).combo || {}).id, shown = s.c < 1 ? Math.round(n * s.c) : n;
    const lit = combo === "karaoke" ? Math.min(wn - 1, Math.floor(s.k * wn)) : -1, boxes = new Set();
    const letters = L.letters.map((g) => {
      const a = letterAt(clip, t, g.i, n, g.word, wn), q = L.words[g.word], on = g.word === lit;
      if (a.on && combo === "karabox") boxes.add(q);
      return {
        ch: g.ch, w: g.w, x: g.x + a.x * L.size + (a.on && combo === "karapop" ? (g.x - q.x) * 0.18 : 0), y: g.y + a.y * L.size, r: g.r + a.r, s: a.s, o: g.i < shown ? a.o : 0,
        c: a.c || (a.on && combo === "karabox" ? "#111111" : on || a.on ? st.lit : colorOf(st, g.i, n)), grad: st.grad && !a.c && !a.on && !on ? st.grad : null,
      };
    });
    return { letters, boxes: [...boxes].map((q) => ({ x: q.x, y: q.y, r: q.r || 0, w: q.w + L.lh * 0.3, h: q.h * 0.96 })) };
  }
  const colorOf = (st, i, n) => {
    const c = st.colors;
    if (!c.length) return st.color;
    if (c.length === 1 || n < 2) return c[0];
    const z = (i / (n - 1)) * (c.length - 1), k = Math.min(c.length - 2, Math.floor(z));
    return mixHex(c[k], c[k + 1], z - k);
  };
  // ---------- what can stand behind a text ----------
  const SHAPES = [
    ["round", "Khung bo góc"], ["pill", "Viên thuốc"], ["bubble", "Bong bóng thoại"], ["cloud", "Bong bóng mây"], ["burst", "Sao nổ"], ["tag", "Nhãn giá"],
    ["ribbon", "Dải ruy băng"], ["slant", "Khung chéo"], ["brush", "Vệt cọ"], ["under", "Gạch chân"], ["frame", "Viền khung"], ["oval", "Khoanh tròn"],
  ];
  /** The path of a shape that fits a text of w x h px, centred on it. */
  function shapePath(id, w, h, lh) {
    const p = lh * 0.28, W = w + p * 2.6, H = h + p * 1.2, x = W / 2, y = H / 2;
    switch (id) {
      case "pill": return roundRect(W + p, H, H / 2);
      case "bubble": return [...roundRect(W, H, Math.min(lh * 0.45, H / 2)), ...polygon([[-x * 0.1, y - 2], [-x * 0.6, y + lh * 0.5], [-x * 0.45, y - 2]])];
      case "cloud": {
        // Puffs of one size all round, joined into one outline.
        const a = W * 0.56, c = H * 0.66, n = Math.max(9, Math.round((Math.PI * Math.sqrt(2 * (a * a + c * c))) / (lh * 0.85))), out = [...ring(a, c)];
        for (let i = 0; i < n; i++) { const t = (i / n) * TAU; out.push(...ring(lh * 0.5, lh * 0.5, a * 0.95 * Math.cos(t), c * 0.93 * Math.sin(t))); }
        return [...out, ...ring(lh * 0.2, lh * 0.2, -a * 0.8, c + lh * 0.75), ...ring(lh * 0.11, lh * 0.11, -a * 0.98, c + lh * 1.1)];
      }
      case "burst": return polygon(starPts(16, 0.84, W * 0.74 + lh * 0.2, H * 0.8 + lh * 0.35));
      case "tag": { const k = H * 0.42; return [...polygon([[-x, -y], [x, -y], [x, y], [-x, y], [-x - k, 0]]), ...ring(lh * 0.1, lh * 0.1, -x - k * 0.35, 0, true)]; }
      case "ribbon": { const k = H * 0.32, z = x + p; return polygon([[-z - k, -y], [z + k, -y], [z, 0], [z + k, y], [-z - k, y], [-z, 0]]); }
      case "slant": { const k = Math.min(H * 0.3, lh * 0.5); return polygon([[-x + k * 0.3, -y], [x + k, -y], [x - k * 0.3, y], [-x - k, y]]); }
      case "brush": { const z = x + p, top = [], low = []; for (let i = 0; i <= 14; i++) { const t = i / 14; top.push([-z + 2 * z * t + (i % 2 ? p * 0.3 : 0), -y * (0.86 + 0.2 * rand(i * 3 + 1))]); low.unshift([-z + 2 * z * t - (i % 2 ? p * 0.5 : 0), y * (0.84 + 0.22 * rand(i * 3 + 2))]); } return polygon([...top, [z + p * 1.1, -y * 0.3], [z + p * 0.3, y * 0.2], ...low, [-z - p * 0.9, y * 0.3], [-z - p * 0.1, -y * 0.2]]); }
      case "under": { const z = w / 2 + p * 0.6, q = h / 2 + lh * 0.02, k = lh * 0.11; return [["m", -z, q + k * 0.4], ["b", -z * 0.3, q - k, z * 0.4, q - k * 0.4, z, q], ["l", z * 0.98, q + k], ["b", z * 0.3, q + k * 0.8, -z * 0.4, q + k * 0.4, -z, q + k * 1.5]]; }
      case "frame": { const k = lh * 0.09; return [...roundRect(W, H, lh * 0.2), ...roundRect(W - k * 2, H - k * 2, lh * 0.14, true)]; }
      case "oval": { const k = lh * 0.09, a = W * 0.6, c = H * 0.72; return [...ring(a, c), ...ring(a - k, c - k, k * 0.2, -k * 0.2, true)]; }
      default: return roundRect(W, H, lh * 0.22);
    }
  }
  function pathBox(path) {
    let l = Infinity, t = Infinity, rr = -Infinity, bb = -Infinity;
    for (const c of path) for (let i = 1; i < c.length; i += 2) { l = Math.min(l, c[i]); rr = Math.max(rr, c[i]); t = Math.min(t, c[i + 1]); bb = Math.max(bb, c[i + 1]); }
    return { l, t, r: rr, b: bb };
  }
  const svgPath = (path) => `${path.map((c, i) => `${c[0] === "m" ? `${i ? "Z" : ""}M` : c[0] === "l" ? "L" : "C"}${c.slice(1).map((v) => Math.round(v * 1000) / 1000).join(" ")}`).join("")}Z`;

  function textStyle(clip) {
    const t = extra(clip).txt || {}, font = fontOf(clip.sub_font_family);
    let text = String(clip.text_content || clip.label || "").replace(/\r/g, "");
    if (t.up) text = text.toLocaleUpperCase("vi");
    return {
      text, font, size: Math.max(6, num(clip.sub_font_size, 18)), color: clip.sub_color || "#ffffff", bold: t.b !== 0, italic: !!t.i,
      strokeW: Math.max(0, num(clip.sub_stroke_width, 0)), strokeC: clip.sub_stroke_color || "#000000", spacing: num(t.sp, 0),
      bg: t.bg || "", bgA: amount(t.ba, 80), pad: 6, glow: t.glow || "", shadow: t.sh !== 0, lit: t.lit || "#ffd60a", width: 90,
      colors: String(t.cs || "").split(",").filter((c) => /^#[0-9a-f]{6}$/i.test(c)), grad: /^#[0-9a-f]{6},#[0-9a-f]{6}$/i.test(t.gr || "") ? t.gr.split(",") : null,
      curve: clamp(num(t.cv, 0), -100, 100), shape: SHAPES.some((s) => s[0] === t.shape) ? t.shape : "", shapeC: t.sc || "#ef233c", shapeA: amount(t.sa, 100),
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
    { name: "Vàng ánh kim", color: "#ffe08a", stroke: 1.5, strokeColor: "#5b3a00", txt: { gr: "#fff6c9,#f0a500" } },
    { name: "Bạc", color: "#e5e7eb", stroke: 1.5, strokeColor: "#111827", txt: { gr: "#ffffff,#9ca3af" } },
    { name: "Lửa", color: "#ff7a1a", stroke: 2, strokeColor: "#3b0a00", txt: { gr: "#ffe45c,#ff3d00" } },
    { name: "Băng", color: "#9be7ff", stroke: 2, strokeColor: "#0b2a5b", txt: { gr: "#ffffff,#38bdf8" } },
    { name: "Hồng tím", color: "#ff7ac6", stroke: 2, strokeColor: "#ffffff", txt: { gr: "#ff5fa2,#8b5cf6" } },
    { name: "Xanh lá tươi", color: "#4ade80", stroke: 2, strokeColor: "#ffffff", txt: { gr: "#a3e635,#059669" } },
    { name: "Cầu vồng", color: "#ffffff", stroke: 2, strokeColor: "#ffffff", txt: { cs: "#ff3b3b,#ff9f1c,#ffd60a,#22c55e,#3b82f6,#a855f7" } },
    { name: "Kẹo ngọt", color: "#ffffff", stroke: 2.5, strokeColor: "#ffffff", txt: { cs: "#ff5fa2,#ffb703,#4cc9f0,#ff5fa2" } },
    { name: "Hoàng hôn", color: "#ffffff", stroke: 1.5, strokeColor: "#1f1147", txt: { cs: "#ffd166,#ff6b6b,#c77dff" } },
    { name: "Biển", color: "#ffffff", stroke: 1.5, strokeColor: "#04213f", txt: { cs: "#67e8f9,#3b82f6,#67e8f9" } },
    { name: "Bong bóng trắng", color: "#111111", stroke: 0, strokeColor: "#000000", txt: { shape: "bubble", sc: "#ffffff", sh: 0 } },
    { name: "Bong bóng mây", color: "#1e3a8a", stroke: 0, strokeColor: "#000000", txt: { shape: "cloud", sc: "#ffffff", sh: 0 } },
    { name: "Sao nổ đỏ", color: "#ffffff", stroke: 0, strokeColor: "#000000", txt: { shape: "burst", sc: "#e11d1d", sh: 0 } },
    { name: "Sao nổ vàng", color: "#b91c1c", stroke: 0, strokeColor: "#000000", txt: { shape: "burst", sc: "#ffd60a", sh: 0 } },
    { name: "Nhãn giá", color: "#ffffff", stroke: 0, strokeColor: "#000000", txt: { shape: "tag", sc: "#f97316", sh: 0 } },
    { name: "Ruy băng", color: "#ffffff", stroke: 0, strokeColor: "#000000", txt: { shape: "ribbon", sc: "#be123c", sh: 0 } },
    { name: "Khung chéo", color: "#111111", stroke: 0, strokeColor: "#000000", txt: { shape: "slant", sc: "#ffd60a", sh: 0, up: 1 } },
    { name: "Vệt cọ", color: "#ffffff", stroke: 0, strokeColor: "#000000", txt: { shape: "brush", sc: "#7c3aed", sh: 0 } },
    { name: "Viên thuốc", color: "#ffffff", stroke: 0, strokeColor: "#000000", txt: { shape: "pill", sc: "#2563eb", sh: 0 } },
    { name: "Gạch chân", color: "#ffffff", stroke: 1, strokeColor: "#000000", txt: { shape: "under", sc: "#ffd60a" } },
    { name: "Khoanh tròn", color: "#ffffff", stroke: 1, strokeColor: "#000000", txt: { shape: "oval", sc: "#ef233c" } },
    { name: "Viền khung", color: "#ffffff", stroke: 0, strokeColor: "#000000", txt: { shape: "frame", sc: "#ffffff" } },
    { name: "Cong lên", color: "#ffd60a", stroke: 2.5, strokeColor: "#000000", txt: { cv: 45 } },
    { name: "Cong xuống", color: "#ffffff", stroke: 2.5, strokeColor: "#ff2d87", txt: { cv: -45 } },
  ];

  root.TimelineFx = {
    clamp, num, extra, look, stage, applyColor, FILTERS, EFFECTS, TRANSITIONS, ANIM_IN, ANIM_IN_TEXT, ANIM_OUT, ANIM_OUT_TEXT, ANIM_COMBO, ANIM_COMBO_TEXT,
    SPRITES, sprites, spriteAt, lightSprites, wipePixels, letterAt, layoutText, lettersAt, byLetter, breakRows, colorOf, mixHex, SHAPES, shapePath, pathBox, svgPath,
    EASES, keyframes, keyAt, CURVES, speedMap, splitExtra,
    pairTransitions, parts, partAt, stateAt, heldFor, NEUTRAL, FONTS, fontOf, textStyle, TEXT_STYLES, soundOn, MASKS, maskPixels, keyOf, applyKey,
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
