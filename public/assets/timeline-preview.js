/* Draws the Edit screen's program preview. What a clip looks like at a moment
 * comes from timeline-fx.js, the file the exporter uses too; this file only
 * turns it into DOM. Media elements are kept per clip, so moving from one clip
 * to the next does not reload anything. */
(function () {
  "use strict";
  const Fx = globalThis.TimelineFx;
  const { clamp, num } = Fx;
  const layers = new Map();
  const texts = new Map();
  let fly = null;
  let root = null, stage = null, words = null, ui = null, defs = null, last = null, dragging = null, noise = "", queued = 0;
  const el = (cls, parent, tag = "div") => { const e = document.createElement(tag); if (cls) e.className = cls; parent?.appendChild(e); return e; };
  const css = (e, o) => { for (const k in o) { const v = String(o[k]); if (e.__s?.[k] === v) continue; (e.__s ??= {})[k] = v; if (k.startsWith("-")) e.style.setProperty(k, v); else e.style[k] = v; } };
  const again = () => { if (!queued) queued = requestAnimationFrame(() => { queued = 0; if (last && root?.isConnected) render(last.frame, last); }); };
  const BLEND = { screen: "screen", multiply: "multiply", overlay: "overlay", softlight: "soft-light", hardlight: "hard-light", darken: "darken", lighten: "lighten", difference: "difference", addition: "plus-lighter" };

  // Window resized or full screen: lay the picture out again.
  const watcher = new ResizeObserver(() => again());

  function build(frame) {
    frame.innerHTML = "";
    layers.clear(); texts.clear();
    root = el("pv-root", frame);
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("width", "0"); svg.setAttribute("height", "0"); svg.style.position = "absolute";
    root.appendChild(svg); defs = svg;
    stage = el("pv-stage", root); fly = el("pv-fly", root, "canvas"); words = el("pv-words", root); ui = el("pv-ui", root);
    root.addEventListener("pointerdown", onDown); watcher.disconnect(); watcher.observe(frame);
  }

  /** Seconds into the source file at `rel` seconds after the clip's start. */
  function sourceTime(clip, rel) {
    const speed = clamp(num(clip.speed, 1) || 1, 0.25, 4), span = clip.duration * speed, trim = num(clip.trim_in, 0), map = Fx.speedMap(clip);
    if (clip.freeze) return { at: trim, rate: 0 };
    const v = rel / Math.max(0.01, clip.duration), used = map && v < 1 ? map.q(v) * span : rel * speed;
    if (clip.reverse && span <= 60) return { at: trim + Math.max(0, span - used), rate: 0 };
    if (map) return { at: trim + used, rate: map.g(v) * speed };
    return { at: trim + rel * speed, rate: speed };
  }

  function codecNote(frame, on) {
    let note = frame.querySelector(".codec-note");
    if (!on) { note?.remove(); return; }
    if (note) return;
    note = el("codec-note", root);
    note.textContent = "⚠️ Trình duyệt không đọc được hình của video này (thường là HEVC quay bằng iPhone) nên khung xem bị đen. Video xuất ra vẫn có hình.";
  }

  function syncVideo(L, clip, t, ctx, shown) {
    const v = L.media;
    if (v.readyState < 1) return;
    const src = sourceTime(clip, Math.max(0, t - clip.start_time));
    const want = clamp(src.at, 0, Math.max(0, (v.duration || 1e9) - 0.04));
    const sound = shown && ctx.playing && Fx.soundOn(clip, ctx.hasVoice);
    v.muted = !sound;
    if (sound) v.volume = clamp(num(clip.volume, 100) / 100, 0, 1) * (globalThis.previewLoudness?.() ?? 1);
    const go = ctx.playing && shown && src.rate > 0 && src.at < v.duration - 0.06;
    if (go) {
      const rate = clamp(src.rate * (ctx.rate || 1), 0.1, 8);
      if (Math.abs(v.playbackRate - rate) > 0.02) v.playbackRate = rate;
      if (!v.seeking && Math.abs(v.currentTime - want) > (v.paused ? 0.08 : 0.35)) v.currentTime = want;
      if (v.paused) v.play().catch(() => {});
    } else {
      if (!v.paused) v.pause();
      if (!v.seeking && Math.abs(v.currentTime - want) > 0.025) v.currentTime = want;
    }
  }

  function makeLayer(clip, asset, url) {
    const box = el("pv-layer", stage), L = { el: box, assetId: asset.id, url, kind: asset.type };
    L.bg = el("pv-bg", box, "canvas");
    L.box = el("pv-box", box); L.box.dataset.pvClip = clip.id;
    L.media = el("pv-media", L.box, asset.type === "video" ? "video" : "img");
    L.canvas = el("pv-media pv-canvas", L.box, "canvas");
    L.over = el("pv-over", L.box);
    if (asset.type === "video") {
      const v = L.media;
      v.muted = true; v.playsInline = true; v.preload = "auto";
      v.addEventListener("loadedmetadata", again); v.addEventListener("seeked", again);
      v.addEventListener("loadeddata", () => { if (!v.videoWidth) L.blind = true; again(); });
      v.addEventListener("error", () => { L.blind = true; again(); });
    } else L.media.addEventListener("load", again);
    L.media.draggable = false;
    L.media.src = url;
    return L;
  }

  function filterMarkup(look, ku) {
    const out = [];
    for (const s of look.stages) {
      const m = s.m;
      out.push(`<feColorMatrix type="matrix" values="${m.slice(0, 3).join(" ")} 0 ${m[3]} ${m.slice(4, 7).join(" ")} 0 ${m[7]} ${m.slice(8, 11).join(" ")} 0 ${m[11]} 0 0 0 1 0"/>`);
      out.push(`<feComponentTransfer>${["R", "G", "B"].map((c, i) => `<feFunc${c} type="table" tableValues="${s.tables[i].join(" ")}"/>`).join("")}</feComponentTransfer>`);
    }
    if (look.blur) out.push(`<feGaussianBlur stdDeviation="${(look.blur * ku).toFixed(2)}"/>`);
    if (look.sharp) { const a = (look.sharp * 0.35).toFixed(3); out.push(`<feConvolveMatrix order="3" preserveAlpha="true" edgeMode="duplicate" kernelMatrix="0 -${a} 0 -${a} ${(1 + 4 * a).toFixed(3)} -${a} 0 -${a} 0"/>`); }
    if (look.glow) out.push(`<feOffset dx="0" dy="0" result="base"/><feGaussianBlur stdDeviation="${(16 * ku).toFixed(2)}"/><feComponentTransfer><feFuncA type="linear" slope="${look.glow.toFixed(3)}"/></feComponentTransfer><feBlend mode="screen" in2="base"/>`);
    if (look.split) {
      const d = (look.split * ku).toFixed(2), only = (r, g, b) => `values="${r} 0 0 0 0 0 ${g} 0 0 0 0 0 ${b} 0 0 0 0 0 1 0"`;
      out.push(`<feOffset dx="0" dy="0" result="all"/><feColorMatrix in="all" type="matrix" ${only(1, 0, 0)}/><feOffset dx="${d}" result="r"/><feColorMatrix in="all" type="matrix" ${only(0, 1, 0)} result="g"/><feColorMatrix in="all" type="matrix" ${only(0, 0, 1)}/><feOffset dx="-${d}" result="b"/><feBlend mode="screen" in="r" in2="g" result="rg"/><feBlend mode="screen" in="rg" in2="b"/>`);
    }
    return out.join("");
  }
  /** Registers the svg filter of one look and returns its css value. */
  function useFilter(id, look, ku) {
    const body = filterMarkup(look, ku);
    let node = defs.querySelector(`[id="${id}"]`);
    if (!body) { node?.remove(); return "none"; }
    if (!node) {
      node = document.createElementNS("http://www.w3.org/2000/svg", "filter");
      node.id = id;
      for (const [k, v] of [["x", "0"], ["y", "0"], ["width", "100%"], ["height", "100%"], ["color-interpolation-filters", "sRGB"]]) node.setAttribute(k, v);
      defs.appendChild(node);
    }
    if (node.__body !== body) { node.__body = body; node.innerHTML = body; }
    return `url(#${id})`;
  }

  function noiseUrl() {
    if (noise) return noise;
    const c = document.createElement("canvas"); c.width = c.height = 160;
    const g = c.getContext("2d"), d = g.createImageData(160, 160);
    for (let i = 0; i < d.data.length; i += 4) { const v = Math.random() * 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; }
    g.putImageData(d, 0, 0);
    return (noise = c.toDataURL());
  }

  function drawOver(L, look, ku, w, h) {
    const sig = [look.vig, look.grain, look.scan, look.bars, Math.round(w), Math.round(h)].join();
    if (L.overSig !== sig) {
      L.overSig = sig;
      let html = "";
      if (look.scan) { const real = 6 * ku, gap = Math.max(3, Math.round(real)), a = look.scan * (gap > real ? 0.5 : 1), line = Math.max(1, Math.round(gap / 3)); html += `<i style="background:repeating-linear-gradient(0deg,rgba(0,0,0,${a}) 0 ${line}px,transparent ${line}px ${gap}px)"></i>`; }
      if (look.grain) html += `<i class="pv-grain" style="background-image:url(${noiseUrl()});background-size:${Math.max(64, 240 * ku)}px;opacity:${Math.min(0.4, look.grain / 110).toFixed(2)};mix-blend-mode:overlay"></i>`;
      if (look.bars) html += `<i style="background:#000;bottom:auto;height:${look.bars * 100}%"></i><i style="background:#000;top:auto;height:${look.bars * 100}%"></i>`;
      if (look.vig) html += `<i style="background:radial-gradient(circle farthest-corner at center,${Array.from({ length: 11 }, (_, i) => `rgba(0,0,0,${(1 - Math.pow(Math.cos(look.vig * i / 10), 4)).toFixed(3)}) ${i * 10}%`).join(",")})"></i>`;
      L.over.innerHTML = html;
    }
    if (look.grain) { const g = L.over.querySelector(".pv-grain"); if (g && last?.playing) g.style.backgroundPosition = `${Math.floor(Math.random() * 160)}px ${Math.floor(Math.random() * 160)}px`; }
  }

  const masks = new Map();
  function maskUrl(mask, w, h) {
    if (!mask?.id) return "none";
    const k = 360 / Math.max(w, h), W = Math.max(2, Math.round(w * k)), H = Math.max(2, Math.round(h * k)), id = [mask.id, mask.s, mask.f, mask.inv, W, H].join();
    if (!masks.has(id)) {
      const a = Fx.maskPixels(mask, W, H);
      if (!a) return "none";
      const c = document.createElement("canvas"), g = c.getContext("2d"), pic = g.createImageData((c.width = W), (c.height = H));
      for (let i = 0; i < a.length; i++) pic.data[i * 4 + 3] = a[i];
      g.putImageData(pic, 0, 0);
      if (masks.size > 60) masks.clear();
      masks.set(id, `url(${c.toDataURL()})`);
    }
    return masks.get(id);
  }

  // ---------- wipes with a shape: every step drawn once into one long strip ----------
  const strips = new Map(), STEPS = 30;
  function wipeStrip(type, ratio) {
    const id = `${type.id}|${ratio.toFixed(3)}`;
    if (strips.has(id)) return strips.get(id);
    const w = ratio > 1 ? 192 : 108, h = Math.round(w / ratio), pad = 2, cell = w + pad * 2, make = () => { const c = document.createElement("canvas"); c.width = cell * (STEPS + 1); c.height = h; return c; };
    const mask = make(), rim = type.rim ? make() : null;
    for (let f = 0; f <= STEPS; f++) {
      const film = Fx.wipePixels(type, f / STEPS, w, h);
      // The edge columns are repeated so scaling does not mix two steps.
      const paint = (canvas, put) => { const g = canvas.getContext("2d"), pic = g.createImageData(cell, h); for (let y = 0; y < h; y++) for (let x = 0; x < cell; x++) put(pic.data, (y * cell + x) * 4, y * w + clamp(x - pad, 0, w - 1)); g.putImageData(pic, f * cell, 0); };
      paint(mask, (d, o, i) => { d[o + 3] = film.mask[i]; });
      if (rim) paint(rim, (d, o, i) => { d[o] = d[o + 1] = d[o + 2] = film.grey[i]; d[o + 3] = film.alpha[i]; });
    }
    const out = { mask: `url(${mask.toDataURL()})`, rim: rim ? `url(${rim.toDataURL()})` : "", w, cell, pad };
    if (strips.size > 24) strips.clear();
    strips.set(id, out);
    return out;
  }
  function shapeWipe(L, clip, t, m, transitions, order) {
    const v = transitions.find((q) => q.b?.id === clip.id && q.type.m && t < q.at + q.d);
    if (!v) { if (L.wiped) { L.wiped = false; css(L.el, { maskImage: "none" }); L.rim?.remove(); L.rim = null; } return; }
    L.wiped = true;
    const S = wipeStrip(v.type, m.W / m.H), f = Math.round(clamp((t - v.at) / v.d, 0, 1) * STEPS), z = m.fw / S.w, size = `${S.cell * (STEPS + 1) * z}px 100%`, place = `${-(f * S.cell + S.pad) * z}px 0`;
    css(L.el, { maskImage: S.mask, maskSize: size, maskPosition: place, maskRepeat: "no-repeat" });
    if (!S.rim) return;
    if (!L.rim) L.rim = el("pv-layer", stage);
    css(L.rim, { zIndex: order * 2 + 1, backgroundImage: S.rim, backgroundSize: size, backgroundPosition: place, backgroundRepeat: "no-repeat" });
  }

  // ---------- things that fly over the picture ----------
  const flyPaths = new Map(), flyPics = new Map(), flyLists = new Map();
  function flyPath(id) {
    if (!flyPaths.has(id)) { const path = Fx.SPRITES[id], q = Fx.pathBox(path), c = new Path2D(); c.addPath(new Path2D(Fx.svgPath(path)), new DOMMatrix().translate(-(q.l + q.r) / 2, -(q.t + q.b) / 2)); flyPaths.set(id, c); }
    return flyPaths.get(id);
  }
  /** A blurred one is kept as a picture: blurring each anew is too slow. */
  function flyPic(p, w, h, bl) {
    const step = Math.max(4, w * 0.12), key = [p.p, p.c, Math.round(w / step), Math.round(step * 2), Math.round(h / w * 10), Math.round(bl * 2)].join();
    if (!flyPics.has(key)) {
      const edge = Math.ceil(bl * 3) + 1, c = document.createElement("canvas"), g = c.getContext("2d");
      c.width = Math.ceil(w) + edge * 2; c.height = Math.ceil(h) + edge * 2;
      if (bl > 0.2) g.filter = `blur(${bl}px)`;
      g.translate(c.width / 2, c.height / 2); g.scale(w / 2, h / 2); g.fillStyle = p.c; g.fill(flyPath(p.p));
      if (flyPics.size > 500) flyPics.clear();
      flyPics.set(key, { c, w });
    }
    return flyPics.get(key);
  }
  function paintFlyers(g, list, t, q) {
    for (const p of list) {
      const a = Fx.spriteAt(p, t);
      if (!a || a.o <= 0.003) continue;
      const w = a.s * q, h = w * p.ar, turn = (a.r * Math.PI) / 180, cos = Math.cos(turn), sin = Math.sin(turn);
      g.globalAlpha = a.o;
      if (p.bl) { const pic = flyPic(p, w, h, p.bl * q), k = w / pic.w; g.setTransform(cos * k, sin * k, -sin * k, cos * k, a.x * q, a.y * q); g.drawImage(pic.c, -pic.c.width / 2, -pic.c.height / 2); }
      else { g.setTransform((cos * w) / 2, (sin * w) / 2, (-sin * h) / 2, (cos * h) / 2, a.x * q, a.y * q); g.fillStyle = p.c; g.fill(flyPath(p.p)); }
    }
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1;
  }
  function flyersOf(clip, m) {
    const key = [clip.start_time, clip.duration, clip.fx_effect, clip.fx_json, m.W, m.H].join("|"), known = flyLists.get(clip.id);
    if (known?.key === key) return known.list;
    const list = Fx.sprites(clip, 0, m.W, m.H);
    if (flyLists.size > 200) flyLists.clear();
    flyLists.set(clip.id, { key, list });
    return list;
  }
  function drawFly(clips, trans, t, m) {
    const list = [...clips.flatMap((c) => flyersOf(c, m)), ...Fx.lightSprites(trans, m.W, m.H)].filter((p) => t >= p.a && t < p.b);
    if (!list.length) { css(fly, { display: "none" }); return; }
    css(fly, { display: "block" });
    const dpr = Math.min(2, globalThis.devicePixelRatio || 1), W = Math.round(m.fw * dpr), H = Math.round(m.fh * dpr), g = fly.getContext("2d");
    if (fly.width !== W || fly.height !== H) { fly.width = W; fly.height = H; } else g.clearRect(0, 0, W, H);
    paintFlyers(g, list, t, W / m.W);
  }

  function drawLayer(L, clip, t, ctx, m, parts, order, overlay) {
    const x = Fx.extra(clip), look = Fx.look(clip), s = Fx.stateAt(parts, t);
    const nw = L.media.naturalWidth || L.media.videoWidth || 0, nh = L.media.naturalHeight || L.media.videoHeight || 0;
    css(L.el, { display: nw ? "block" : "none", zIndex: order * 2, opacity: (clamp(num(clip.opacity, 100), 0, 100) / 100) * s.o, mixBlendMode: overlay && clip.blend_mode !== "normal" ? BLEND[clip.blend_mode] || "normal" : "normal" });
    if (!nw) return;
    css(L.el, { clipPath: s.wx || s.wy ? `inset(${Math.max(0, s.wy) * 100}% ${Math.max(0, -s.wx) * 100}% ${Math.max(0, -s.wy) * 100}% ${Math.max(0, s.wx) * 100}%)` : "none" });
    const c = x.crop || {}, f = (v) => clamp(num(v, 0), 0, 90) / 100, l = f(c.l), tp = f(c.t);
    const cw = nw * Math.max(0.05, 1 - l - f(c.r)), ch = nh * Math.max(0.05, 1 - tp - f(c.b));
    const cover = x.fitCover === 1 || ctx.fit === "cover";
    const z = (cover ? Math.max : Math.min)(m.fw / cw, m.fh / ch);
    const w = cover ? m.fw : cw * z, h = cover ? m.fh : ch * z;
    const flip = `${/h/.test(clip.flip || "") ? " scaleX(-1)" : ""}${/v/.test(clip.flip || "") ? " scaleY(-1)" : ""}`;
    const scale = (Math.max(5, num(clip.scale, 100)) / 100) * s.s;
    css(L.box, {
      width: `${w}px`, height: `${h}px`, marginLeft: `${-w / 2}px`, marginTop: `${-h / 2}px`,
      transform: `translate(${num(clip.pos_x, 0) * m.kc + s.x * m.fw}px,${num(clip.pos_y, 0) * m.kc + s.y * m.fh}px) scale(${scale * s.sx},${scale * s.sy}) rotate(${num(clip.rotation, 0) + s.r}deg)${flip}`,
      filter: s.b > 0.2 ? `blur(${(s.b * m.ku).toFixed(2)}px)` : "none",
    });
    const filter = useFilter(`pvf-${clip.id}`, look, m.ku), key = Fx.keyOf(x), viaCanvas = look.pixel || look.mirror || key;
    const place = { width: `${nw * z}px`, height: `${nh * z}px`, left: `${-l * nw * z - (cw * z - w) / 2}px`, top: `${-tp * nh * z - (ch * z - h) / 2}px`, filter };
    css(L.media, { ...place, visibility: viaCanvas ? "hidden" : "visible" });
    css(L.canvas, { display: viaCanvas ? "block" : "none", left: "0", top: "0", width: "100%", height: "100%", filter });
    if (viaCanvas) {
      const px = look.pixel ? look.pixel * m.ku : 1, W = Math.max(2, Math.round(w / px)), H = Math.max(2, Math.round(h / px));
      if (L.canvas.width !== W || L.canvas.height !== H) { L.canvas.width = W; L.canvas.height = H; }
      css(L.canvas, { imageRendering: look.pixel ? "pixelated" : "auto" });
      const g = L.canvas.getContext("2d", { willReadFrequently: !!key }), sw = w / z, sh = h / z, sx = l * nw + (cw - sw) / 2, sy = tp * nh + (ch - sh) / 2;
      try {
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.clearRect(0, 0, W, H);
        if (look.mirror === "hv") for (const [a, d, e, f] of [[1, 1, 0, 0], [-1, 1, W, 0], [1, -1, 0, H], [-1, -1, W, H]]) { g.setTransform(a, 0, 0, d, e, f); g.drawImage(L.media, sx, sy, sw / 2, sh / 2, 0, 0, W / 2, H / 2); }
        else if (look.mirror === "h") { g.drawImage(L.media, sx, sy, sw / 2, sh, 0, 0, W / 2, H); g.setTransform(-1, 0, 0, 1, W, 0); g.drawImage(L.media, sx, sy, sw / 2, sh, 0, 0, W / 2, H); }
        else if (look.mirror === "v") { g.drawImage(L.media, sx, sy, sw, sh / 2, 0, 0, W, H / 2); g.setTransform(1, 0, 0, -1, 0, H); g.drawImage(L.media, sx, sy, sw, sh / 2, 0, 0, W, H / 2); }
        else g.drawImage(L.media, sx, sy, sw, sh, 0, 0, W, H);
        if (key) { const pic = g.getImageData(0, 0, W, H); Fx.applyKey(pic.data, key); g.putImageData(pic, 0, 0); }
      } catch { /* not decoded yet: drawn on the next pass */ }
    }
    drawOver(L, look, m.ku, w, h);
    css(L.box, { maskImage: maskUrl(x.mask, w, h), maskSize: "100% 100%" });
    shapeWipe(L, clip, t, m, ctx.transitions, order);
    css(L.bg, { display: clip.bg_blur ? "block" : "none" });
    if (clip.bg_blur) {
      const W = 72, H = Math.round((72 * m.fh) / m.fw), q = Math.max(W / nw, H / nh);
      if (L.bg.width !== W || L.bg.height !== H) { L.bg.width = W; L.bg.height = H; }
      css(L.bg, { filter: `blur(${(32 * m.ku).toFixed(1)}px)` });
      try { L.bg.getContext("2d").drawImage(L.media, (W - nw * q) / 2, (H - nh * q) / 2, nw * q, nh * q); } catch { /* same */ }
    }
  }

  /** A box around wrapped text stays as wide as the space it had; the export's
   *  box hugs the lines. Measure the lines and set that width. */
  function hug(node, sig) {
    if (node.__hug === sig) return;
    node.__hug = sig;
    const keep = node.style.transform;
    node.style.width = ""; node.style.transform = "none";
    const range = document.createRange(); range.selectNodeContents(node);
    const rects = [...range.getClientRects()], q = words.clientWidth / (words.getBoundingClientRect().width || 1);
    if (rects.length) node.style.width = `${Math.ceil((Math.max(...rects.map((r) => r.right)) - Math.min(...rects.map((r) => r.left))) * q) + 1}px`;
    node.style.transform = keep;
  }
  // ---------- line breaks, the way the exporter (libass) makes them ----------
  const brokenLines = new Map();
  let ruler = null;
  /** The text with a newline in place of each space where a line must end. */
  function breakLines(text, look, max) {
    const key = [text, look.size, look.spacing, look.bold, look.italic, look.css, max].join("|");
    if (brokenLines.has(key)) return brokenLines.get(key);
    ruler ||= document.createElement("canvas").getContext("2d");
    ruler.font = `${look.italic ? "italic " : ""}${look.bold ? 700 : 400} ${look.size}px ${look.css}`;
    ruler.letterSpacing = `${look.spacing || 0}px`;
    const wide = (words) => ruler.measureText(words.join(" ")).width;
    const out = text.split("\n").map((part) => Fx.breakRows(part.split(" "), wide, max).map((row) => row.join(" ")).join("\n")).join("\n");
    if (brokenLines.size > 400) brokenLines.clear();
    brokenLines.set(key, out);
    return out;
  }
  document.fonts?.addEventListener?.("loadingdone", () => { brokenLines.clear(); widths.clear(); again(); });
  const rgba = (hex, a) => { const n = parseInt(String(hex).replace("#", ""), 16) || 0; return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };
  // ---------- text whose letters are placed one by one ----------
  const widths = new Map();
  function letterWidths(st) {
    const font = `${st.italic ? "italic " : ""}${st.bold ? 700 : 400} 200px ${st.font.css}`;
    return (ch) => {
      const id = `${font}|${ch}`;
      if (!widths.has(id)) { ruler ||= document.createElement("canvas").getContext("2d"); ruler.font = font; ruler.letterSpacing = "0px"; widths.set(id, ruler.measureText(ch).width / 200); }
      return widths.get(id);
    };
  }
  const px2 = (v) => Math.round(v * 100) / 100;
  function drawLetters(T, clip, t, m, order, st, s) {
    const k = m.k6, size = st.size * k, key = [st.text, size, st.spacing, st.bold, st.italic, st.font.css, st.curve, st.shape, m.fw].join("|");
    if (T.sig !== key) {
      T.sig = key; T.el.textContent = ""; T.el.__s = {}; T.el.removeAttribute("style"); T.el.__hug = "";
      T.layout = Fx.layoutText(st, size, st.spacing * k, (m.fw * st.width) / 100, letterWidths(st));
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("class", "pv-back"); T.el.appendChild(svg); T.back = svg; T.backSig = "";
      T.rows = [0, 1].map(() => T.layout.letters.map((g) => { const e = el("pv-letter", T.el, "span"); e.textContent = g.ch; return e; }));
    }
    const L = T.layout, scale = (Math.max(5, num(clip.scale, 100)) / 100) * s.s, { letters, boxes } = Fx.lettersAt(clip, st, L, t, s);
    css(T.el, {
      zIndex: order, left: `${50 + num(clip.pos_x, 0)}%`, top: `${50 + num(clip.pos_y, 0)}%`, width: `${L.w}px`, height: `${L.h}px`,
      transform: `translate(-50%,-50%) translate(${s.x * m.fw}px,${s.y * m.fh}px) rotate(${num(clip.rotation, 0) + s.r}deg) scale(${scale})`,
      opacity: (clamp(num(clip.opacity, 100), 0, 100) / 100) * s.o, fontFamily: st.font.css, fontSize: `${size}px`, lineHeight: st.font.ratio, fontWeight: st.bold ? 700 : 400, fontStyle: st.italic ? "italic" : "normal",
      filter: s.b > 0.2 ? `blur(${(s.b * m.ku).toFixed(2)}px)` : "none",
    });
    let back = "";
    if (st.shape) back = `<path d="${Fx.svgPath(Fx.shapePath(st.shape, L.w, L.h, L.lh))}" fill="${st.shapeC}" fill-opacity="${st.shapeA}"/>`;
    else if (st.bg && st.bgA) { const w = L.w + st.pad * 2 * k, h = L.h + st.pad * 2 * k; back = `<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" fill="${st.bg}" fill-opacity="${st.bgA}"/>`; }
    for (const q of boxes) back += `<path transform="translate(${q.x} ${q.y}) rotate(${q.r})" d="${Fx.svgPath(Fx.shapePath("round", q.w - q.h * 0.55, q.h * 0.7, q.h * 0.8))}" fill="${st.lit}"/>`;
    if (T.backSig !== back) { T.backSig = back; T.back.innerHTML = back; }
    const shadows = [];
    if (st.shadow) shadows.push(`${1.5 * k}px ${1.5 * k}px 0 rgba(0,0,0,.55)`);
    if (st.glow) for (const r of [3, 7, 12]) shadows.push(`0 0 ${r * k}px ${st.glow}`);
    const edge = { "-webkit-text-stroke": st.strokeW > 0 ? `${st.strokeW * 2 * k}px ${st.strokeC}` : "0px transparent", textShadow: shadows.join(",") || "none", color: st.strokeW > 0 ? st.strokeC : "transparent" };
    letters.forEach((g, i) => {
      const place = { transform: `translate(-50%,-50%) translate(${px2(g.x)}px,${px2(g.y)}px) rotate(${px2(g.r)}deg) scale(${g.s})`, opacity: g.o };
      css(T.rows[0][i], { ...place, ...edge });
      css(T.rows[1][i], { ...place, color: g.grad ? "transparent" : g.c, backgroundImage: g.grad ? `linear-gradient(${g.grad[0]} 22%,${g.grad[1]} 78%)` : "none" });
    });
  }
  function drawText(clip, t, m, order) {
    let T = texts.get(clip.id);
    const apart = Fx.byLetter(clip);
    if (T && T.apart !== apart) { T.el.remove(); texts.delete(clip.id); T = null; }
    if (!T) { T = { el: el(apart ? "pv-text apart" : "pv-text", words), apart }; T.el.dataset.pvClip = clip.id; texts.set(clip.id, T); }
    const k = m.k6, st = Fx.textStyle(clip), s = Fx.stateAt(Fx.parts(clip, { text: true, W: m.W, H: m.H }), t);
    if (apart) { drawLetters(T, clip, t, m, order, st, s); return; }
    st.text = breakLines(st.text, { size: st.size * k, spacing: st.spacing * k, bold: st.bold, italic: st.italic, css: st.font.css }, (m.fw * st.width) / 100);
    const chars = [...st.text], shown = s.c < 1 ? Math.round(chars.length * s.c) : -1;
    const list = st.text.split(/(\s+)/), total = list.filter((w) => w.trim()).length, lit = s.k >= 0 ? Math.min(total - 1, Math.floor(s.k * total)) : -1;
    const sig = `${st.text}|${shown}|${lit}|${st.lit}`;
    if (T.sig !== sig) {
      T.sig = sig; T.el.textContent = "";
      if (shown >= 0) { T.el.append(chars.slice(0, shown).join("")); const rest = el("", T.el, "span"); rest.style.opacity = "0"; rest.textContent = chars.slice(shown).join(""); }
      else if (lit >= 0) { let i = 0; for (const w of list) { if (w.trim() && i++ === lit) { const b = el("", T.el, "span"); b.style.color = st.lit; b.textContent = w; } else T.el.append(w); } }
      else T.el.textContent = st.text;
    }
    const shadows = [];
    if (st.shadow) shadows.push(`${1.5 * k}px ${1.5 * k}px 0 rgba(0,0,0,.55)`);
    if (st.glow) for (const r of [3, 7, 12]) shadows.push(`0 0 ${r * k}px ${st.glow}`);
    css(T.el, {
      zIndex: order, left: `${50 + num(clip.pos_x, 0)}%`, top: `${50 + num(clip.pos_y, 0)}%`, maxWidth: "none",
      transform: `translate(-50%,-50%) translate(${s.x * m.fw}px,${s.y * m.fh}px) rotate(${num(clip.rotation, 0) + s.r}deg) scale(${(Math.max(5, num(clip.scale, 100)) / 100) * s.s})`,
      opacity: (clamp(num(clip.opacity, 100), 0, 100) / 100) * s.o, color: st.color, fontFamily: st.font.css, fontSize: `${st.size * k}px`, lineHeight: st.font.ratio,
      fontWeight: st.bold ? 700 : 400, fontStyle: st.italic ? "italic" : "normal", letterSpacing: `${st.spacing * k}px`,
      "-webkit-text-stroke": st.strokeW > 0 ? `${st.strokeW * 2 * k}px ${st.strokeC}` : "0px transparent",
      textShadow: shadows.join(",") || "none", background: st.bg && st.bgA ? rgba(st.bg, st.bgA) : "transparent", boxShadow: st.bg && st.bgA ? `0 0 0 ${st.pad * k}px ${rgba(st.bg, st.bgA)}` : "none",
      filter: s.b > 0.2 ? `blur(${(s.b * m.ku).toFixed(2)}px)` : "none",
    });
    if (st.bg) hug(T.el, [st.text, st.size, st.spacing, st.bold, st.italic, st.width, st.font.css, m.fw].join("|"));
    else if (T.el.__hug) { T.el.__hug = ""; T.el.style.width = ""; }
  }

  // ---------- subtitle ----------
  let sub = null;
  function drawSubtitle(clip, track, ctx, m) {
    if (!clip || !track) { sub?.remove(); sub = null; return; }
    if (!sub || !sub.isConnected) {
      sub = el("pv-sub", words); sub.id = "programSubtitleBox";
      el("pv-sub-text", sub, "span");
      for (const side of ["w", "e"]) el(`pv-sub-grip ${side}`, sub).dataset.subGrip = side;
    }
    const k = m.k6, inner = sub.firstChild, font = Fx.fontOf(track.sub_font_family), room = clamp(num(track.sub_width_pct, 70), 20, 92);
    const text = breakLines((clip.text_content || clip.label || "").replace(/\r/g, "").replace(/[ \t]+/g, " ").trim(), { size: num(track.sub_font_size, 16) * k, css: font.css }, (m.fw * room) / 100);
    if (inner.textContent !== text) inner.textContent = text;
    const bg = track.sub_bg_color || "rgba(0,0,0,.55)", stroke = num(track.sub_stroke_width, 2);
    css(sub, { zIndex: 900, width: `${clamp(num(track.sub_width_pct, 70), 20, 92)}%`, left: `calc(50% + ${num(track.sub_pos_x, 0) * k}px)`, top: `calc(88% + ${num(track.sub_pos_y, 0) * k}px)` });
    css(inner, { margin: `${6 * k}px`, background: bg, boxShadow: `0 0 0 ${6 * k}px ${bg}`, color: track.sub_color || "#ffffff", fontSize: `${num(track.sub_font_size, 16) * k}px`, lineHeight: font.ratio, fontFamily: font.css, "-webkit-text-stroke": stroke > 0 ? `${stroke * 2 * k}px ${track.sub_stroke_color || "#000000"}` : "0px transparent" });
    hug(inner, [text, track.sub_font_size, track.sub_font_family, track.sub_width_pct, m.fw].join("|"));
    sub.classList.toggle("idle", !ctx.playing);
  }

  // ---------- select, move, resize, rotate with the mouse ----------
  const isText = (clip) => last.trackOf(clip)?.track_type === "text";
  const drawn = (id) => texts.get(id)?.el || layers.get(id)?.box;
  function drawHandles(ctx) {
    const target = !ctx.playing && ctx.selectedId && drawn(ctx.selectedId);
    if (!target || !target.isConnected || !target.getClientRects().length || getComputedStyle(target.closest(".pv-layer") || target).display === "none") { ui.textContent = ""; return; }
    let sel = ui.querySelector(".pv-sel");
    if (!sel) {
      sel = el("pv-sel", ui);
      for (const c of ["nw", "ne", "sw", "se"]) el(`pv-grip ${c}`, sel).dataset.grip = "scale";
      const r = el("pv-grip turn", sel); r.dataset.grip = "turn"; r.title = "Kéo để xoay";
    }
    const a = target.getBoundingClientRect(), b = root.getBoundingClientRect(), q = root.clientWidth / (b.width || 1);
    css(sel, { left: `${(a.left - b.left) * q}px`, top: `${(a.top - b.top) * q}px`, width: `${a.width * q}px`, height: `${a.height * q}px` });
    // No room above the picture: the turning dot goes inside it.
    sel.classList.toggle("top", (a.top - b.top) * q < 22);
  }
  function guides(x, y) {
    ui.querySelectorAll(".pv-guide").forEach((g) => g.remove());
    if (x) el("pv-guide x", ui);
    if (y) el("pv-guide y", ui);
  }
  function onDown(ev) {
    if (!last || ev.button) return;
    const ctx = last, grip = ev.target.closest("[data-grip]"), subGrip = ev.target.closest("[data-sub-grip]"), subBox = ev.target.closest(".pv-sub"), hit = ev.target.closest("[data-pv-clip]");
    const m = metrics(root, ctx);
    let move = null, done = null;
    if (subBox && ctx.subtitleTrack) {
      const tr = ctx.subtitleTrack, x0 = num(tr.sub_pos_x, 0), y0 = num(tr.sub_pos_y, 0), w0 = num(tr.sub_width_pct, 70);
      const side = subGrip?.dataset.subGrip;
      let next = null;
      move = (dx, dy) => {
        if (side) { const d = ((side === "e" ? dx : -dx) / m.fw) * 100, w = clamp(w0 + d, 20, 92); next = { sub_width_pct: w, sub_pos_x: x0 + ((side === "e" ? 1 : -1) * ((w - w0) / 100) * m.fw) / 2 / m.k6 }; }
        else next = { sub_pos_x: Math.abs(x0 + dx / m.k6) < 6 ? 0 : x0 + dx / m.k6, sub_pos_y: y0 + dy / m.k6 };
        Object.assign(tr, next); again();
      };
      done = () => next && ctx.onSubtitle(tr.id, next);
    } else {
      const id = grip ? ctx.selectedId : hit?.dataset.pvClip, clip = id && ctx.clips.find((c) => c.id === id);
      if (!clip || ctx.trackOf(clip)?.locked) return;
      const was = ctx.selectedId === id, text = isText(clip), main = ctx.trackOf(clip)?.track_type === "video";
      if (!was) ctx.onSelect(id);
      if (main && !was) return;
      const r = drawn(id).getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const x0 = num(clip.pos_x, 0), y0 = num(clip.pos_y, 0), s0 = num(clip.scale, 100), r0 = num(clip.rotation, 0), d0 = Math.hypot(ev.clientX - cx, ev.clientY - cy) || 1;
      const ux = text ? 100 / m.fw : 1 / m.kc, uy = text ? 100 / m.fh : 1 / m.kc;
      let next = null;
      const round = (v) => Math.round(v * 10) / 10;
      move = (dx, dy, e) => {
        if (grip?.dataset.grip === "scale") next = { scale: Math.round(clamp((s0 * Math.hypot(e.clientX - cx, e.clientY - cy)) / d0, 10, 400)) };
        else if (grip) { let a = Math.round((Math.atan2(e.clientY - cy, e.clientX - cx) * 180) / Math.PI + 90); a = ((a + 540) % 360) - 180; next = { rotation: Math.abs(a) < 4 ? 0 : a }; }
        else {
          let x = x0 + dx * ux, y = y0 + dy * uy;
          const sx = Math.abs(x / ux) < 6, sy = Math.abs(y / uy) < 6;
          if (sx) x = 0;
          if (sy) y = 0;
          guides(sx, sy);
          next = { pos_x: round(x), pos_y: round(y) };
        }
        Object.assign(clip, next); ctx.onDrag?.(id, next); again();
      };
      const before = { pos_x: x0, pos_y: y0, scale: s0, rotation: r0 };
      done = () => { guides(); if (next) ctx.onMove(id, next, before); };
    }
    ev.preventDefault();
    const x = ev.clientX, y = ev.clientY, q = root.clientWidth / (root.getBoundingClientRect().width || 1);
    let on = false;
    const go = (e) => { if (!on && Math.hypot(e.clientX - x, e.clientY - y) < 3) return; on = true; dragging = true; move((e.clientX - x) * q, (e.clientY - y) * q, e); };
    const stop = () => { removeEventListener("pointermove", go); removeEventListener("pointerup", stop); removeEventListener("pointercancel", stop); dragging = null; if (on) done(); };
    addEventListener("pointermove", go); addEventListener("pointerup", stop); addEventListener("pointercancel", stop);
  }

  function metrics(frame, ctx) {
    // The picture keeps the canvas proportions even where the frame cannot
    // (wide canvas in a tall panel, full screen): the rest stays black.
    const [W, H] = ctx.size, cw = frame.clientWidth || 1, ch = frame.clientHeight || 1, k = Math.min(cw / W, ch / H);
    const near = Math.abs(cw / ch / (W / H) - 1) < 0.01, fw = near ? cw : W * k, fh = near ? ch : H * k, kc = fh / H;
    css(root, { inset: "auto", left: `${(cw - fw) / 2}px`, top: `${(ch - fh) / 2}px`, width: `${fw}px`, height: `${fh}px` });
    return { W, H, fw, fh, kc, k6: fh / 660, ku: (kc * Math.min(W, H)) / 1080 };
  }

  function render(frame, ctx) {
    if (!root || root.parentNode !== frame) build(frame);
    last = ctx; ctx.frame = frame;
    const t = ctx.t, m = metrics(frame, ctx), order = new Map(ctx.tracks.map((v, i) => [v.id, i]));
    const of = (type) => { const ids = new Set(ctx.tracks.filter((v) => v.track_type === type && !v.muted).map((v) => v.id)); return ctx.clips.filter((c) => ids.has(c.track_id)); };
    ctx.hasVoice = of("voice").length > 0;
    const live = (c) => t >= c.start_time && t < c.start_time + c.duration;
    const sorted = (type) => of(type).filter((c) => c.source_asset_id).sort((a, b) => order.get(a.track_id) - order.get(b.track_id) || a.start_time - b.start_time);
    const overlays = sorted("overlay"), over = new Set(overlays.map((c) => c.id)), visual = [...sorted("video"), ...overlays];
    const trans = Fx.pairTransitions(visual, of("transition"));
    ctx.transitions = trans;
    const keep = new Set();
    let main = null, blind = false;
    visual.forEach((clip, i) => {
      const end = clip.start_time + clip.duration + Fx.heldFor(clip, trans), shown = t >= clip.start_time && t < end, soon = !shown && clip.start_time > t && clip.start_time - t < 1.5;
      if (!shown && !soon) return;
      const asset = ctx.assetOf(clip);
      if (!asset || (asset.type !== "video" && asset.type !== "image")) return;
      keep.add(clip.id);
      const url = ctx.urlOf(asset, clip);
      let L = layers.get(clip.id);
      if (L && L.url !== url) { drop(clip.id); L = null; }
      if (!L) { L = makeLayer(clip, asset, url); layers.set(clip.id, L); }
      if (asset.type === "video") syncVideo(L, clip, shown ? t : clip.start_time, ctx, shown);
      if (!shown) { css(L.el, { display: "none" }); L.rim?.remove(); L.rim = null; return; }
      const parts = Fx.parts(clip, { W: m.W, H: m.H, transitions: trans });
      drawLayer(L, clip, t, ctx, m, parts, i + 1, over.has(clip.id));
      if (!over.has(clip.id) && live(clip)) { main = clip; blind ||= !!L.blind; }
    });
    for (const id of [...layers.keys()]) if (!keep.has(id)) drop(id);
    let shade = "transparent";
    for (const v of trans) if (v.type.cover && v.a && v.b && t >= v.at && t < v.at + v.d) { const u = (t - v.at) / v.d, o = u < 0.5 ? u * 2 : 2 - u * 2; shade = rgba({ white: "#ffffff", black: "#000000" }[v.type.cover] || v.type.cover, o); }
    drawFly(visual.filter((c) => live(c) && layers.has(c.id)), trans, t, m);
    // Words are laid out at the size of the exported picture and the whole layer
    // is then scaled down, so lines break alike however small the frame is.
    const full = { ...m, fw: m.W, fh: m.H, kc: 1, k6: m.H / 660, ku: Math.min(m.W, m.H) / 1080 };
    css(words, { background: shade, inset: "auto", left: "0", top: "0", width: `${m.W}px`, height: `${m.H}px`, transformOrigin: "0 0", transform: `scale(${m.fw / m.W},${m.fh / m.H})` });
    words.style.setProperty("--px", `${m.W / m.fw}px`);
    const textClips = of("text").filter(live).sort((a, b) => a.start_time - b.start_time);
    textClips.forEach((c, i) => drawText(c, t, full, i + 1));
    for (const [id, T] of texts) if (!textClips.some((c) => c.id === id)) { T.el.remove(); texts.delete(id); }
    drawSubtitle(of("subtitle").find(live), ctx.subtitleTrack, ctx, full);
    codecNote(root, blind);
    root.classList.toggle("grid", !!ctx.grid); root.classList.toggle("safe", !!ctx.safe);
    if (!dragging) drawHandles(ctx); else if (ui.querySelector(".pv-sel")) drawHandles(ctx);
    return main;
  }
  function drop(id) {
    const L = layers.get(id);
    if (!L) return;
    if (L.kind === "video") { L.media.pause(); L.media.removeAttribute("src"); L.media.load(); }
    L.el.remove(); L.rim?.remove(); layers.delete(id);
    defs.querySelector(`[id="pvf-${id}"]`)?.remove();
  }
  function pause() { for (const L of layers.values()) if (L.kind === "video" && !L.media.paused) L.media.pause(); if (last) { last.playing = false; again(); } }

  /** Where a clip is drawn now, as fractions of the frame. */
  function boxOf(id) {
    const node = drawn(id);
    if (!node?.isConnected || !node.getClientRects().length) return null;
    const a = node.getBoundingClientRect(), b = root.getBoundingClientRect();
    return { l: (a.left - b.left) / b.width, t: (a.top - b.top) / b.height, w: a.width / b.width, h: a.height / b.height };
  }
  /** One sample picture with a look applied, for the library tiles. */
  let tileDefs = null, tileNo = 0;
  function paintTile(host, look, img, effect) {
    if (!tileDefs) { tileDefs = document.createElementNS("http://www.w3.org/2000/svg", "svg"); tileDefs.setAttribute("width", "0"); tileDefs.setAttribute("height", "0"); tileDefs.style.position = "absolute"; document.body.appendChild(tileDefs); }
    const c = document.createElement("canvas"), k = look.pixel ? 7 : 1, W = (c.width = Math.round(160 / k)), H = (c.height = Math.round(120 / k)), g = c.getContext("2d"), m = look.mirror;
    const part = () => (m === "hv" ? g.drawImage(img, 0, 0, 80, 60, 0, 0, W / 2, H / 2) : m === "h" ? g.drawImage(img, 0, 0, 80, 120, 0, 0, W / 2, H) : m === "v" ? g.drawImage(img, 0, 0, 160, 60, 0, 0, W, H / 2) : g.drawImage(img, 0, 0, W, H));
    part();
    if (m === "hv") for (const v of [[-1, 0, 0, 1, W, 0], [1, 0, 0, -1, 0, H], [-1, 0, 0, -1, W, H]]) { g.setTransform(...v); part(); }
    else if (m === "h") { g.setTransform(-1, 0, 0, 1, W, 0); part(); } else if (m === "v") { g.setTransform(1, 0, 0, -1, 0, H); part(); }
    const keep = defs; defs = tileDefs;
    c.style.filter = useFilter(`pvt-${++tileNo}`, look, 0.16); defs = keep;
    if (look.pixel) c.style.imageRendering = "pixelated";
    const over = document.createElement("span"); over.className = "pv-over";
    host.append(c, over);
    drawOver({ over }, look, 0.4, 80, 60);
    // Flying things: a still picture, moving while the mouse rests on it.
    const list = effect ? Fx.sprites({ start_time: 0, duration: 8, fx_effect: effect, fx_json: '{"fxAmt":45}' }, 0, 640, 480).map((p) => ({ ...p, s0: p.s0 * 1.5, s1: p.s1 * 1.5 })) : [];
    if (!list.length) return;
    const top = document.createElement("canvas"); top.width = 160; top.height = 120; top.className = "fx-fly"; host.append(top);
    const pen = top.getContext("2d"), draw = (t) => { pen.clearRect(0, 0, 160, 120); paintFlyers(pen, list, t, 0.25); };
    draw(effect === "strobe" ? 3.45 : 3);
    let raf = 0; const tile = host.parentElement || host;
    tile.addEventListener("pointerenter", () => { const t0 = performance.now(); cancelAnimationFrame(raf); const go = (now) => { draw((3 + (now - t0) / 1000) % 8); raf = requestAnimationFrame(go); }; raf = requestAnimationFrame(go); });
    tile.addEventListener("pointerleave", () => cancelAnimationFrame(raf));
  }

  globalThis.TimelinePreview = { render, boxOf, paintTile, pause };
})();
