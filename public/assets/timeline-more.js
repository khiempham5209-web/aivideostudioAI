/* Edit screen: the built-in library (stickers, sounds, music, title groups) with
 * its search boxes, points of movement (keyframes), the speed curve and the beat
 * of the music. Loaded after the main page script and before timeline-panels.js.
 * What the settings mean is in timeline-fx.js, shared with the exported video. */
(function () {
  "use strict";
  const Fx = globalThis.TimelineFx;
  const $one = (sel, from = document) => from.querySelector(sel);
  const $all = (sel, from = document) => [...from.querySelectorAll(sel)];
  const r3 = (v) => Math.round(v * 1000) / 1000, r2 = (v) => Math.round(v * 100) / 100;
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
  const kindOf = (clip) => trackOfClip(clip)?.track_type || "";
  const fresh = (id) => (state.timelineClips || []).find((c) => c.id === id);
  /** fx_json of a clip with some keys changed; undefined takes a key away. */
  const withKeys = (clip, part) => { const x = { ...structuredClone(Fx.extra(clip)), ...part }; for (const k in x) if (x[k] === undefined) delete x[k]; return Object.keys(x).length ? JSON.stringify(x) : ""; };

  // ---------- the library: [group, [[file, name], ...]] ----------
  const STICKERS = [
    ["Động: kêu gọi", [["g-tap.gif", "Ngón tay bấm"], ["g-arrow-down.gif", "Mũi tên xuống"], ["g-arrow-right.gif", "Mũi tên phải"], ["g-arrows-run.gif", "Mũi tên chạy"], ["g-swipe-up.gif", "Vuốt lên"], ["g-follow.gif", "Nút Theo dõi"], ["g-buy.gif", "Nút Mua ngay"], ["g-cart.gif", "Nút Xem giỏ hàng"], ["g-like.gif", "Ngón cái thích"], ["g-bell.gif", "Chuông rung"], ["g-play.gif", "Nút phát"], ["g-live.gif", "LIVE"], ["arrow_bounce.gif", "Mũi tên nảy"]]],
    ["Động: bán hàng", [["g-sale.gif", "SALE"], ["g-hot.gif", "HOT"], ["g-new.gif", "MỚI"], ["g-freeship.gif", "FREESHIP"], ["g-soc.gif", "GIÁ SỐC"], ["g-deal.gif", "DEAL HỜI"], ["g-last.gif", "SẮP HẾT"], ["g-coins.gif", "Tiền rơi"], ["sale_tag.gif", "Thẻ SALE"]]],
    ["Động: cảm xúc", [["g-hearts.gif", "Tim bay"], ["g-heart-burst.gif", "Tim đập"], ["g-fire.gif", "Lửa cháy"], ["g-sparkles.gif", "Lấp lánh"], ["g-confetti.gif", "Pháo giấy"], ["g-star-spin.gif", "Sao xoay"], ["g-flower.gif", "Hoa xoay"], ["g-bolt.gif", "Tia chớp"], ["g-excl.gif", "Chấm than"], ["g-question.gif", "Dấu hỏi"], ["heart_beat.gif", "Tim nhỏ"], ["star_twinkle.gif", "Sao nhấp nháy"]]],
    ["Động: đánh dấu", [["g-circle-draw.gif", "Vẽ vòng khoanh"], ["g-underline-draw.gif", "Vẽ gạch chân"], ["g-check-draw.gif", "Vẽ dấu đúng"], ["g-cross-shake.gif", "Dấu sai lắc"], ["g-focus.gif", "Khung ngắm"], ["g-radar.gif", "Sóng lan"], ["g-count321.gif", "Đếm 3-2-1"], ["g-clock.gif", "Đồng hồ chạy"], ["g-sound.gif", "Sóng âm"], ["g-loading.gif", "Đang tải"]]],
    ["Nhãn bán hàng", [["label-new.png", "MỚI"], ["label-hot.png", "HOT"], ["label-off30.png", "Giảm 30%"], ["label-off50.png", "Giảm 50%"], ["label-top1.png", "TOP 1"], ["label-freeship.png", "FREESHIP"], ["label-gia.png", "GIÁ TỐT"], ["label-tang.png", "MUA 1 TẶNG 1"], ["label-real.png", "CHÍNH HÃNG"], ["label-best.png", "BÁN CHẠY"], ["label-okbuy.png", "NÊN MUA"], ["label-notbuy.png", "ĐỪNG MUA"]]],
    ["Nhãn nội dung", [["label-before.png", "TRƯỚC"], ["label-after.png", "SAU"], ["label-review.png", "REVIEW"], ["label-unbox.png", "ĐẬP HỘP"], ["label-tip.png", "MẸO HAY"], ["label-note.png", "LƯU Ý"], ["num-1.png", "Số 1"], ["num-2.png", "Số 2"], ["num-3.png", "Số 3"], ["num-4.png", "Số 4"], ["num-5.png", "Số 5"], ["draw-boom.png", "BÙM!"], ["draw-wow.png", "WOW!"]]],
    ["Hình vẽ", [["draw-crown.png", "Vương miện"], ["draw-bolt.png", "Tia sét"], ["draw-fire.png", "Ngọn lửa"], ["draw-drop.png", "Giọt nước"], ["draw-sun.png", "Mặt trời"], ["draw-cloud.png", "Đám mây"], ["draw-flower.png", "Bông hoa"], ["draw-leaf.png", "Chiếc lá"], ["draw-phone.png", "Điện thoại"], ["draw-marker.png", "Bút dạ quang"], ["draw-tape.png", "Băng dính"], ["draw-splash.png", "Vệt sơn"]]],
    ["Hình khối", [["shape-arrow-right.png", "Mũi tên phải"], ["shape-arrow-down.png", "Mũi tên xuống"], ["shape-arrow-curve.png", "Mũi tên cong"], ["shape-circle.png", "Khoanh tròn"], ["shape-rect.png", "Khung chữ nhật"], ["shape-solid.png", "Nền bo góc"], ["shape-underline.png", "Gạch chân"], ["shape-burst.png", "Sao nổ"], ["shape-star.png", "Ngôi sao"], ["shape-heart.png", "Trái tim"], ["shape-bubble.png", "Bong bóng thoại"], ["shape-check.png", "Dấu đúng"], ["shape-cross.png", "Dấu sai"], ["shape-ribbon.png", "Dải băng"], ["shape-focus.png", "Khung ngắm"], ["shape-sparkle.png", "Lấp lánh"]]],
    ["Biểu tượng", [["fire.png", "Lửa"], ["laugh.png", "Cười"], ["wow.png", "Bất ngờ"], ["eyes.png", "Nhìn"], ["heart.png", "Tim"], ["thumbsup.png", "Thích"], ["check.png", "Đúng"], ["cross.png", "Sai"], ["party.png", "Ăn mừng"], ["money.png", "Tiền"], ["cart.png", "Giỏ hàng"], ["star.png", "Sao"], ["pin.png", "Ghim"], ["love_eyes.png", "Mê"], ["clap.png", "Vỗ tay"], ["point_right.png", "Trỏ"], ["warning.png", "Cảnh báo"], ["100.png", "100 điểm"], ["thinking.png", "Suy nghĩ"], ["cry.png", "Khóc"]]],
  ];
  const SFX = [
    ["Chuyển cảnh", [["whoosh-2", "Vút nhanh"], ["swoosh", "Lướt"], ["whoosh-long", "Vút dài"], ["whoosh-low", "Vút trầm"], ["zip", "Kéo khóa"], ["tear", "Xé giấy"], ["page", "Lật trang"], ["glass", "Vỡ kính"], ["rewind", "Tua ngược"], ["tape-stop", "Băng dừng"], ["glitch", "Nhiễu sóng"], ["laser", "Tia laser"]]],
    ["Nhấn mạnh", [["boom", "Bùm"], ["impact", "Va đập"], ["braam", "Kèn phim"], ["riser", "Dồn lên"], ["suction", "Hút vào"], ["punch", "Đấm"], ["drum", "Trống chốt"], ["drumroll", "Trống dồn"], ["gong", "Cồng"], ["heartbeat", "Nhịp tim"], ["suspense", "Hồi hộp"], ["shutter", "Chụp ảnh"]]],
    ["Thông báo", [["ding-2", "Ding"], ["pop-2", "Pop"], ["click-2", "Click"], ["success-2", "Hoàn thành"], ["error-2", "Báo lỗi"], ["notify", "Thông báo"], ["message", "Tin nhắn"], ["beep", "Bíp"], ["bell-shop", "Chuông cửa hàng"], ["countdown", "Tích tắc"]]],
    ["Vui và thưởng", [["tada", "Ta-da"], ["win", "Thắng"], ["fail", "Thua"], ["sparkle", "Lấp lánh"], ["coin", "Tiền xu"], ["cash", "Máy tính tiền"], ["arcade", "Trò chơi"], ["powerup", "Tăng sức"], ["boing", "Lò xo"], ["bubble", "Bong bóng"], ["quack", "Vịt kêu"], ["slide-up", "Trượt lên"], ["slide-down", "Trượt xuống"], ["applause", "Vỗ tay nhiều người"], ["clap", "Vỗ tay một cái"]]],
    ["Đời thường", [["typing", "Gõ phím"], ["knock", "Gõ cửa"], ["door", "Đóng cửa"], ["footsteps", "Bước chân"], ["water", "Nước nhỏ giọt"], ["rain", "Mưa"], ["wind", "Gió"], ["fire", "Lửa tí tách"], ["birds", "Chim hót"]]],
  ];
  const MUSIC = [
    ["Vui, bán hàng", [["vui-tuoi", "Vui tươi", 118], ["ban-hang", "Bán hàng", 110], ["le-hoi", "Lễ hội", 124], ["game-8bit", "Trò chơi 8-bit", 132]]],
    ["Mạnh, nhanh", [["nang-dong", "Năng động", 126], ["trap-dam", "Trap đậm", 140], ["cong-nghe", "Công nghệ", 120], ["hung-trang", "Hùng tráng", 96]]],
    ["Nhẹ, kể chuyện", [["lofi-chieu", "Lofi chiều", 78], ["cam-dong", "Cảm động", 72], ["hoi-hop", "Hồi hộp", 88], ["thu-gian", "Thư giãn", 66]]],
  ];
  // Title groups: several lines put on the timeline together.
  const UI = "Segoe UI, Arial, sans-serif", BLACK = "'Segoe UI Black', 'Segoe UI', sans-serif", SERIF = "Constantia, 'Times New Roman', serif";
  const line = (text, size, color, posY, fx = {}, more = {}) => ({ text, size, color, posY, font: UI, stroke: 0, strokeColor: "#000000", fx, ...more });
  const COMBOS = [
    { name: "Tiêu đề bản tin", duration: 4, rows: [line("TIN NÓNG", 18, "#ffffff", 24, { txt: { shape: "slant", sc: "#dc2626", sh: 0 }, in: { id: "left", d: 0.4 } }), line("Nội dung chính ở đây", 24, "#111111", 32, { txt: { shape: "slant", sc: "#ffffff", sh: 0 }, in: { id: "left", d: 0.6 } })] },
    { name: "Giá sốc", duration: 3, rows: [line("GIÁ GỐC 299K", 18, "#e5e7eb", -21, { in: { id: "down", d: 0.4 } }), line("CHỈ 99K", 44, "#ffd60a", -6, { txt: { shape: "burst", sc: "#e11d1d" }, in: { id: "pop", d: 0.5 }, combo: { id: "heart" } }, { font: BLACK }), line("Số lượng có hạn", 18, "#ffffff", 11, { txt: { shape: "pill", sc: "#111827", sh: 0 }, in: { id: "up", d: 0.5 } })] },
    { name: "Hỏi và đáp", duration: 4, rows: [line("Có nên mua không?", 24, "#111111", -18, { txt: { shape: "bubble", sc: "#ffffff", sh: 0 }, in: { id: "pop", d: 0.5 } }), line("Nên, và đây là lý do", 24, "#ffffff", -2, { txt: { shape: "bubble", sc: "#2563eb", sh: 0 }, in: { id: "pop", d: 0.9 } })] },
    { name: "Top xếp hạng", duration: 3, rows: [line("TOP", 22, "#ffffff", -22, { txt: { shape: "ribbon", sc: "#b45309", sh: 0 }, in: { id: "down", d: 0.4 } }), line("1", 78, "#ffd60a", -4, { txt: { gr: "#fff6c9,#f0a500" }, in: { id: "zoomout", d: 0.5 } }, { font: BLACK, stroke: 3, strokeColor: "#5b3a00" }), line("Đáng mua nhất", 24, "#ffffff", 14, { in: { id: "lup", d: 0.9 } }, { stroke: 2 })] },
    { name: "Trước và sau", duration: 4, rows: [line("TRƯỚC", 24, "#ffffff", -34, { txt: { shape: "pill", sc: "#475569", sh: 0 }, in: { id: "left", d: 0.5 } }), line("SAU", 24, "#ffffff", 4, { txt: { shape: "pill", sc: "#16a34a", sh: 0 }, in: { id: "right", d: 0.8 } })] },
    { name: "Tên phim", duration: 4, rows: [line("MỘT CÂU CHUYỆN VỀ", 15, "#e5e7eb", -7, { txt: { sp: 4 }, in: { id: "fade", d: 0.8 }, out: { id: "fade", d: 0.5 } }), line("Chiếc lá cuối cùng", 38, "#fff6c9", 2, { txt: { gr: "#ffffff,#f0c27a" }, in: { id: "lfade", d: 1.4 }, out: { id: "fade", d: 0.5 } }, { font: SERIF })] },
    { name: "Vòng cong", duration: 3, rows: [line("SIÊU ƯU ĐÃI", 26, "#ffffff", -14, { txt: { cv: 45 }, in: { id: "lpop", d: 0.8 } }, { stroke: 2.5, strokeColor: "#be123c" }), line("50%", 60, "#ffffff", 0, { txt: { gr: "#ffe45c,#ff3d00" }, in: { id: "pop", d: 0.5 }, combo: { id: "pulse" } }, { font: BLACK, stroke: 3, strokeColor: "#3b0a00" })] },
    { name: "Hai màu", duration: 3, rows: [line("ĐỪNG MUA", 36, "#ffffff", -8, { txt: { shape: "brush", sc: "#dc2626", sh: 0 }, in: { id: "left", d: 0.4 } }, { font: BLACK }), line("trước khi xem cái này", 24, "#ffd60a", 4, { in: { id: "lup", d: 0.9 } }, { stroke: 2.5 })] },
    { name: "Địa điểm, ngày", duration: 4, rows: [line("HÀ NỘI", 34, "#ffffff", 26, { txt: { shape: "under", sc: "#ffd60a", sp: 2 }, in: { id: "left", d: 0.6 } }, { font: BLACK }), line("Sáng mùa thu", 17, "#f1f5f9", 35, { in: { id: "fade", d: 1 } })] },
    { name: "Các bước", duration: 4, rows: [line("BƯỚC 1", 20, "#111111", -35, { txt: { shape: "tag", sc: "#ffd60a", sh: 0 }, in: { id: "left", d: 0.5 } }), line("Làm sạch bề mặt", 26, "#ffffff", -26, { in: { id: "lup", d: 0.8 } }, { stroke: 2.5 })] },
    { name: "Neon đêm", duration: 4, rows: [line("ĐÊM NAY", 40, "#ffe3f3", -6, { txt: { glow: "#ff2d9b" }, in: { id: "lfade", d: 1 } }, { font: BLACK }), line("20:00 lên sóng", 22, "#e6fbff", 5, { txt: { glow: "#12c2ff", shape: "frame", sc: "#12c2ff" }, in: { id: "blur", d: 0.8 } })] },
    { name: "Kết video", duration: 4, rows: [line("Cảm ơn bạn đã xem!", 30, "#ffffff", -8, { txt: { cs: "#ff5fa2,#ffb703,#4cc9f0" }, in: { id: "lpop", d: 1 } }, { stroke: 2.5, strokeColor: "#ffffff" }), line("+ Theo dõi", 24, "#ffffff", 6, { txt: { shape: "pill", sc: "#fe2c55", sh: 0 }, in: { id: "pop", d: 0.6 }, combo: { id: "pulse" } })] },
  ];

  // ---------- search: finds names without their accents ----------
  const bare = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase();
  /** A box above `host`; every [data-name] in it is kept or hidden, and a
   *  heading goes with the last of its items. */
  function addSearch(host, what) {
    if (!host || host.previousElementSibling?.classList.contains("lib-find")) return;
    const input = el("input", "lib-find"), none = el("p", "tiny lib-none", "Không tìm thấy. Thử từ ngắn hơn.");
    input.type = "search"; input.placeholder = `🔍 Tìm ${what}`; input.setAttribute("aria-label", `Tìm ${what}`); none.hidden = true;
    host.before(input); host.after(none);
    input.addEventListener("input", () => {
      const words = bare(input.value).split(/\s+/).filter(Boolean);
      let any = false;
      for (const grid of $all(".fx-grid, .sound-list", host)) {
        const head = grid.previousElementSibling, title = bare(head?.textContent || "");
        let some = false;
        for (const item of grid.children) { const name = `${title} ${bare(item.dataset.name || item.title || "")}`, on = words.every((w) => name.includes(w)); item.hidden = !on; some ||= on; }
        grid.hidden = !some; if (head) head.hidden = !some;
        any ||= some;
      }
      none.hidden = any;
    });
  }
  const groupHead = (text) => el("p", "tiny fx-head", text);

  function buildStickers(host) {
    for (const [group, list] of STICKERS) {
      const grid = el("div", "fx-grid sticker");
      for (const [file, name] of list) {
        const b = el("button", "fx-tile"), pic = el("span", "fx-pic"), img = new Image();
        b.type = "button"; b.title = `${name}: bấm để chèn tại vạch phát`; b.dataset.name = name; b.dataset.insertSticker = file;
        img.loading = "lazy"; img.alt = ""; img.src = `assets/stickers/${file}`; pic.append(img); b.append(pic, el("span", "fx-cap", name)); grid.append(b);
      }
      host.append(groupHead(group), grid);
    }
    host.addEventListener("click", (e) => { const b = e.target.closest("[data-insert-sticker]"); if (b) asOne(insertLibrary(`assets/stickers/${b.dataset.insertSticker}`, "overlay", b)); });
  }
  // One player for the whole list, so a new sound stops the one before.
  let player = null, playing = null;
  function listen(button, url) {
    const same = playing === button;
    player?.pause(); if (playing) { playing.textContent = "▶"; playing = null; }
    if (same) return;
    player ||= new Audio();
    player.src = url; player.volume = typeof previewLoudness === "function" ? previewLoudness() : 1;
    player.onended = () => { if (playing) playing.textContent = "▶"; playing = null; };
    playing = button; button.textContent = "⏸"; player.play().catch(() => { button.textContent = "▶"; playing = null; toast("Không phát được tiếng này."); });
  }
  function buildSounds(host, lists, folder, track) {
    for (const [group, list] of lists) {
      const box = el("div", "sound-list");
      for (const [file, name, note] of list) {
        const row = el("div", "sound-row"), play = el("button", "btn sound-play", "▶"), add = el("button", "btn", "➕");
        row.dataset.name = name; play.type = add.type = "button"; play.title = "Nghe thử"; play.setAttribute("aria-label", `Nghe thử ${name}`); add.title = "Chèn tại vạch phát"; add.setAttribute("aria-label", `Chèn ${name}`);
        play.dataset.hear = `assets/${folder}/${file}.mp3`; add.dataset.insertSound = `assets/${folder}/${file}.mp3`;
        const cap = el("span", "sound-name", name); if (note) cap.append(el("em", "", `${note} nhịp mỗi phút`));
        row.append(play, cap, add); box.append(row);
      }
      host.append(groupHead(group), box);
    }
    host.addEventListener("click", (e) => {
      const hear = e.target.closest("[data-hear]"), add = e.target.closest("[data-insert-sound]");
      if (hear) listen(hear, hear.dataset.hear);
      if (add) asOne(insertLibrary(add.dataset.insertSound, track, add));
    });
  }
  /** Puts a file of the library on the timeline at the playhead. */
  async function insertLibrary(libraryPath, trackType, button) {
    if (!state.activeProjectId && !(await ensureActiveProject())) return;
    if (button.disabled) return;
    button.disabled = true;
    try {
      await flushInspectorDraft();
      const { asset } = await api(`/api/projects/${state.activeProjectId}/assets/from-library`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ libraryPath }) });
      await loadAssets(state.activeProjectId);
      pushUndoSnapshot();
      const overlay = trackType === "overlay", track = await findOrCreateTrack(trackType, { overlay: "Overlay", sfx: "SFX", music: "Music" }[trackType]);
      const at = r2(state.timelinePlayhead || 0);
      let duration = overlay ? 3 : asset.duration || 1;
      // Music from here to the end of the pictures, not past it.
      if (trackType === "music") { const end = Math.max(0, ...state.timelineClips.filter((c) => ["video", "overlay", "voice"].includes(kindOf(c))).map((c) => c.start_time + c.duration)); if (end - at > 2) duration = Math.min(duration, end - at); }
      const made = await api(`/api/projects/${state.activeProjectId}/timeline/clips`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ trackId: track.id, label: button.closest("[data-name]").dataset.name, startTime: at, duration: r2(duration), sourceAssetId: asset.id }) });
      const set = overlay ? { scale: /label-|draw-marker|draw-tape|shape-(solid|ribbon)/.test(libraryPath) ? 45 : /confetti|coins/.test(libraryPath) ? 70 : 30 } : trackType === "music" ? { volume: 35, duck: 1, fadeOut: Math.min(1.5, r2(duration / 4)) } : null;
      if (set) await api(`/api/timeline-clips/${made.clip.id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(set) });
      await loadTimeline(state.activeProjectId);
      selectClip(made.clip.id);
      toast(trackType === "music" ? "Đã chèn nhạc nền ở mức 35%, tự nhỏ khi có giọng đọc." : `Đã chèn vào track ${overlay ? "Overlay" : "SFX"}.`);
    } catch (error) { showError(error); } finally { button.disabled = false; }
  }

  // ---------- title groups ----------
  /** A text track with nothing in it during these seconds, so lines that show
   *  together do not cover one another on the timeline. */
  async function freeTextTrack(start, duration, taken) {
    for (const t of state.timelineTracks.filter((v) => v.track_type === "text" && !v.locked)) {
      if (!taken.has(t.id) && !state.timelineClips.some((c) => c.track_id === t.id && c.start_time < start + duration - 0.01 && c.start_time + c.duration > start + 0.01)) return t;
    }
    const n = state.timelineTracks.filter((v) => v.track_type === "text").length;
    const { track } = await api(`/api/projects/${state.activeProjectId}/timeline/tracks`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "text", label: n ? `Text ${n + 1}` : "Text" }) });
    state.timelineTracks.push(track);
    return track;
  }
  /** Undo waits for the whole insert, not only for its first half. */
  const asOne = (work) => { clipSaves.add(work); work.finally(() => clipSaves.delete(work)); return work; };
  async function insertCombo(combo) {
    if (!state.activeProjectId && !(await ensureActiveProject())) return;
    const at = r2(state.timelinePlayhead || 0), taken = new Set(), ids = [];
    try {
      await flushInspectorDraft();
      pushUndoSnapshot();
      for (const row of combo.rows) {
        const track = await freeTextTrack(at, combo.duration, taken); taken.add(track.id);
        const { clip } = await api(`/api/projects/${state.activeProjectId}/timeline/clips`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ trackId: track.id, label: row.text.slice(0, 24), textContent: row.text, startTime: at, duration: combo.duration }) });
        ids.push(clip.id);
        await api(`/api/timeline-clips/${clip.id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ animation: "none", subFontSize: row.size, subColor: row.color, subFontFamily: row.font, posY: row.posY, subStrokeWidth: row.stroke, subStrokeColor: row.strokeColor, fxJson: JSON.stringify(row.fx) }) });
      }
      await loadTimeline(state.activeProjectId, { keepSelection: true });
      selectClip(ids[0]);
      toast(`Đã chèn "${combo.name}" (${ids.length} dòng). Bấm vào từng dòng trên khung xem để sửa chữ.`);
    } catch (error) { showError(error); }
  }
  let svgNo = 0;
  /** A text look as a small picture: shape, colours, bend and all. */
  function textPicture(rows, W = 120, H = 90, max = W * 0.86) {
    const NS = "http://www.w3.org/2000/svg", svg = document.createElementNS(NS, "svg"), make = (tag, at, into = svg) => { const n = document.createElementNS(NS, tag); for (const k in at) n.setAttribute(k, at[k]); into.appendChild(n); return n; };
    svg.setAttribute("viewBox", `${-W / 2} ${-H / 2} ${W} ${H}`); svg.setAttribute("aria-hidden", "true");
    const pen = textPicture.pen ||= document.createElement("canvas").getContext("2d");
    for (const s of rows) {
      const st = Fx.textStyle({ text_content: s.text, sub_font_family: s.font || UI, sub_font_size: 10, sub_color: s.color, sub_stroke_width: s.stroke, sub_stroke_color: s.strokeColor, fx_json: JSON.stringify({ txt: s.txt || {} }) });
      pen.font = `${st.italic ? "italic " : ""}${st.bold ? 700 : 400} 100px ${st.font.css}`;
      const L = Fx.layoutText(st, s.px, 0, max, (ch) => pen.measureText(ch).width / 100), g = make("g", { transform: `translate(0 ${s.y || 0})` });
      if (st.glow) g.style.filter = `drop-shadow(0 0 2px ${st.glow}) drop-shadow(0 0 4px ${st.glow})`;
      if (st.shape) make("path", { d: Fx.svgPath(Fx.shapePath(st.shape, L.w, L.h, L.lh)), fill: st.shapeC, "fill-opacity": st.shapeA }, g);
      else if (st.bg) make("rect", { x: -L.w / 2 - 4, y: -L.h / 2, width: L.w + 8, height: L.h, rx: 2, fill: st.bg, "fill-opacity": st.bgA }, g);
      let fill = "";
      if (st.grad) { const id = `tg${++svgNo}`, d = make("linearGradient", { id, x1: 0, y1: 0, x2: 0, y2: 1 }, make("defs", {}, g)); make("stop", { "stop-color": st.grad[0], offset: 0.2 }, d); make("stop", { "stop-color": st.grad[1], offset: 0.85 }, d); fill = `url(#${id})`; }
      for (const q of L.letters) {
        const t = make("text", { transform: `translate(${q.x} ${q.y}) rotate(${q.r})`, "text-anchor": "middle", "dominant-baseline": "central", "font-size": L.size, "font-family": st.font.css, "font-weight": st.bold ? 700 : 400, fill: fill || Fx.colorOf(st, q.i, L.letters.length) }, g);
        if (st.italic) t.setAttribute("font-style", "italic");
        if (st.strokeW) { t.setAttribute("stroke", st.strokeC); t.setAttribute("stroke-width", (st.strokeW * L.size) / 12); t.setAttribute("paint-order", "stroke"); t.setAttribute("stroke-linejoin", "round"); }
        t.textContent = q.ch;
      }
    }
    return svg;
  }
  function buildCombos(host) {
    const grid = el("div", "fx-grid combo");
    COMBOS.forEach((c, i) => {
      const b = el("button", "fx-tile text"), pic = el("span", "fx-pic"), // A frame is 660 units high in text sizes: the tile is the group as it
        // will be, cut close around it.
        top = Math.min(...c.rows.map((r) => r.posY * 6.6 - r.size)), low = Math.max(...c.rows.map((r) => r.posY * 6.6 + r.size)), H = Math.max(240, low - top + 24);
      b.type = "button"; b.title = `${c.name}: bấm để chèn ${c.rows.length} dòng tại vạch phát`; b.dataset.name = c.name; b.dataset.combo = i;
      pic.append(textPicture(c.rows.map((r) => ({ ...r, txt: r.fx.txt, px: r.size, y: r.posY * 6.6 - (top + low) / 2 })), (H * 4) / 3, H, 319));
      b.append(pic, el("span", "fx-cap", c.name)); grid.append(b);
    });
    host.append(grid);
    host.addEventListener("click", (e) => { const b = e.target.closest("[data-combo]"); if (b) asOne(insertCombo(COMBOS[Number(b.dataset.combo)])); });
  }

  // ---------- points of movement ----------
  const NEAR = 0.06;
  const place = (clip) => Fx.clamp((state.timelinePlayhead || 0) - clip.start_time, 0, clip.duration);
  const inside = (clip) => { const t = state.timelinePlayhead || 0; return t >= clip.start_time - 0.02 && t <= clip.start_time + clip.duration + 0.02; };
  const tidy = (k) => { const o = { t: r3(k.t) }; for (const [key, none] of [["x", 0], ["y", 0], ["s", 100], ["r", 0], ["o", 100]]) if (Math.abs(k[key] - none) > 1e-6) o[key] = Math.round(k[key] * 100) / 100; if (k.e && k.e !== "io") o.e = k.e; return o; };
  const pointAt = (keys, t) => keys.findIndex((k) => Math.abs(k.t - t) <= NEAR);
  // One change at a time: each reads what the one before it has saved, so quick
  // clicks on a slow line lose nothing.
  let turn = Promise.resolve();
  const inTurn = (work) => (turn = turn.then(work, work).catch(showError));
  async function savePoints(clip, change) {
    await flushInspectorDraft();
    const now = fresh(clip.id);
    if (!now) return;
    const keys = change(Fx.keyframes(now));
    if (!keys) return;
    await updateClipRemote(clip.id, { fxJson: withKeys(now, { kf: keys.length ? keys.sort((a, b) => a.t - b.t).map(tidy) : undefined }) });
    drawPoints();
  }
  /** Changes the point under the playhead, or makes one there first. */
  function setPoint(clip, change) {
    if (!inside(clip)) return toast("Đưa vạch phát vào trong clip này trước.");
    const t = place(clip);
    return inTurn(() => savePoints(clip, (keys) => {
      const i = pointAt(keys, t), was = i >= 0 ? keys[i] : { ...Fx.keyAt(keys, t), t, e: "io" }, next = { ...was, ...change(was) };
      if (i >= 0) keys[i] = next; else keys.push(next);
      if (keys.length > 60) return void toast("Một clip tối đa 60 điểm.");
      return keys;
    }));
  }
  /** A drag on the preview of a clip that has points: the move goes into the
   *  point under the playhead instead of the place of the whole clip. */
  function moveToPoint(clip, next, before) {
    if (!Fx.keyframes(clip).length) return false;
    const d = (k) => (next[k] === undefined ? 0 : next[k] - before[k]);
    Object.assign(clip, before);
    if (state.inspDraft?.clipId === clip.id) Object.assign(state.inspDraft.fields, before);
    showPlaceFields(before);
    void setPoint(clip, (k) => ({ x: k.x + d("pos_x"), y: k.y + d("pos_y"), s: next.scale === undefined ? k.s : Fx.clamp((k.s * next.scale) / Math.max(1, before.scale), 1, 1000), r: k.r + d("rotation") }));
    return true;
  }
  const FIELDS = [["x", "Dời ngang", 1], ["y", "Dời dọc", 1], ["s", "Cỡ %", 1], ["r", "Xoay °", 1], ["o", "Rõ %", 1]];
  function drawPoints() {
    const box = $one("#clipPointGroup"), clip = selectedClip();
    if (!box || !clip || !["video", "overlay", "text"].includes(kindOf(clip))) return;
    const keys = Fx.keyframes(clip), t = place(clip), i = inside(clip) ? pointAt(keys, t) : -1, now = i >= 0 ? keys[i] : Fx.keyAt(keys, t), list = $one(".kf-list", box);
    list.replaceChildren(...keys.map((k, n) => { const b = el("button", `kf-chip${n === i ? " on" : ""}`, `◆ ${k.t.toFixed(1)}s`); b.type = "button"; b.dataset.kf = n; b.title = `Điểm ${n + 1}: bấm để tới`; return b; }));
    if (!keys.length) list.append(el("span", "tiny", "Chưa có điểm nào."));
    for (const [key] of FIELDS) { const f = $one(`[data-kf-field="${key}"]`, box); if (document.activeElement !== f) f.value = Math.round(now[key] * 10) / 10; }
    $one("[data-kf-ease]", box).value = i >= 0 ? now.e : "io";
    $one("[data-kf-ease]", box).disabled = i < 0 || i === keys.length - 1;
    $one('[data-kf-act="add"]', box).textContent = i >= 0 ? "◆ Đang ở điểm này" : "◇ Thêm điểm tại vạch phát";
    $one('[data-kf-act="add"]', box).disabled = i >= 0;
    $one('[data-kf-act="del"]', box).disabled = i < 0;
    $one('[data-kf-act="clear"]', box).disabled = !keys.length;
  }
  function goTo(t) {
    stopPreviewPlayback();
    state.timelinePlayhead = Math.max(0, t);
    setRangeValue($one("#timelinePlayheadSlider"), state.timelinePlayhead);
    syncPlayheadUi(); renderProgramPreviewAtPlayhead(); drawPoints();
  }
  function step(clip, dir) {
    const keys = Fx.keyframes(clip), t = (state.timelinePlayhead || 0) - clip.start_time, to = dir > 0 ? keys.find((k) => k.t > t + NEAR) : [...keys].reverse().find((k) => k.t < t - NEAR);
    if (to) goTo(clip.start_time + to.t); else toast(dir > 0 ? "Không còn điểm nào phía sau." : "Không còn điểm nào phía trước.");
  }
  const opts = (list) => list.map(([id, name]) => `<option value="${id}">${name}</option>`).join("");
  const POINTS = `<div class="kf-row"><button type="button" class="btn" data-kf-act="prev" title="Về điểm trước" aria-label="Về điểm trước">◀</button><button type="button" class="btn primary" data-kf-act="add">◇ Thêm điểm tại vạch phát</button><button type="button" class="btn" data-kf-act="next" title="Tới điểm sau" aria-label="Tới điểm sau">▶</button></div>
    <div class="kf-list"></div>
    <div class="kf-fields">${FIELDS.map(([k, name, s]) => `<label>${name}<input type="number" step="${s}" data-kf-field="${k}"></label>`).join("")}<label>Đi tiếp<select data-kf-ease>${opts(Fx.EASES)}</select></label></div>
    <div class="kf-row"><button type="button" class="btn" data-kf-act="del">Xóa điểm này</button><button type="button" class="btn" data-kf-act="clear">Xóa hết điểm</button></div>
    <p class="tiny" style="margin:0;">Đưa vạch phát tới chỗ cần, sửa số hoặc kéo hình trên khung xem: app tự thêm điểm và chạy mượt giữa các điểm. Lưu luôn.</p>`;
  function bindPoints(box) {
    // These save by themselves, so they must not mark the inspector as unsaved.
    for (const type of ["input", "change"]) box.addEventListener(type, (e) => e.stopPropagation());
    box.addEventListener("click", async (e) => {
      const clip = selectedClip(), act = e.target.closest("[data-kf-act]")?.dataset.kfAct, chip = e.target.closest("[data-kf]");
      if (!clip) return;
      const keys = Fx.keyframes(clip);
      if (chip) goTo(clip.start_time + keys[Number(chip.dataset.kf)].t);
      else if (act === "prev" || act === "next") step(clip, act === "next" ? 1 : -1);
      else if (act === "add") await setPoint(clip, () => ({}));
      else if (act === "del") { const t = place(clip); await inTurn(() => savePoints(clip, (list) => list.filter((_, n) => n !== pointAt(list, t)))); }
      else if (act === "clear") await inTurn(() => savePoints(clip, () => []));
    });
    const lim = { x: [-5000, 5000], y: [-5000, 5000], s: [1, 1000], r: [-3600, 3600], o: [0, 100] };
    $all("[data-kf-field]", box).forEach((f) => f.addEventListener("change", () => { const clip = selectedClip(), k = f.dataset.kfField, v = Number(f.value); if (clip && f.value !== "" && Number.isFinite(v)) void setPoint(clip, () => ({ [k]: Fx.clamp(v, ...lim[k]) })); else drawPoints(); }));
    $one("[data-kf-ease]", box).addEventListener("change", (e) => { const clip = selectedClip(); if (clip) void setPoint(clip, () => ({ e: e.target.value })); });
  }

  // ---------- cutting a clip shorter or longer keeps points, flashes and curve in place ----------
  /** The fields of a clip when only the part before or after `at` seconds stays. */
  function cutFields(clip, at, keep) {
    const d = Number(clip.duration), speed = Number(clip.speed) || 1, span = d * speed, x = Fx.extra(clip), h = Fx.splitExtra(clip, at);
    const side = JSON.parse((keep === "before" ? h.left : h.right) || "{}");
    for (const k of ["in", "out"]) if (x[k]) side[k] = x[k];
    const fx = { fxJson: Object.keys(side).length ? JSON.stringify(side) : "" };
    if (keep === "before") return { ...fx, duration: r2(at), trimOut: Math.max(0, r3((Number(clip.trim_out) || 0) + span * (1 - h.share))), ...(h.curved ? { speed: r3(Fx.clamp(speed * h.leftSpeed, 0.25, 4)) } : {}) };
    return { ...fx, startTime: r2(clip.start_time + at), duration: r2(d - at), trimIn: Math.max(0, r3((Number(clip.trim_in) || 0) + span * h.share)), ...(h.curved ? { speed: r3(Fx.clamp(speed * h.rightSpeed, 0.25, 4)) } : {}) };
  }
  /** Points and flashes moved (clip now starts earlier) or stretched with it. */
  function shiftKeys(clip, by, times = 1) {
    const x = Fx.extra(clip);
    if (!Array.isArray(x.kf) && !Array.isArray(x.flash)) return null;
    const move = (t) => r3(t * times + by);
    return withKeys(clip, { kf: Array.isArray(x.kf) ? x.kf.map((k) => ({ ...k, t: move(Number(k.t)) })) : undefined, flash: Array.isArray(x.flash) ? x.flash.map(move) : undefined });
  }
  /** Fields for an edge dragged to a new place. */
  function resizeFields(clip, edge, start, duration) {
    const d = Number(clip.duration), speed = Number(clip.speed) || 1;
    if (edge === "left") {
      const by = start - clip.start_time;
      if (by > 0.01 && by < d - 0.01) return { ...cutFields(clip, by, "after"), startTime: r2(start), duration: r2(duration) };
      const fxJson = shiftKeys(clip, -by);
      return { startTime: r2(start), duration: r2(duration), trimIn: Math.max(0, (Number(clip.trim_in) || 0) + by * speed), ...(fxJson === null ? {} : { fxJson }) };
    }
    if (duration < d - 0.01) return { ...cutFields(clip, duration, "before"), duration: r2(duration) };
    return { duration: r2(duration), trimOut: Math.max(0, (Number(clip.trim_out) || 0) - (duration - d) * speed) };
  }

  // ---------- speed curve ----------
  const GW = 280, GH = 120, TOP = 8, LOW = 0.1;
  const gy = (v) => GH * (1 - Math.log(Fx.clamp(v, LOW, TOP) / LOW) / Math.log(TOP / LOW)), gv = (y) => LOW * (TOP / LOW) ** (1 - Fx.clamp(y, 0, GH) / GH);
  function curveLine(p, w, h) {
    const out = [];
    for (let i = 0; i <= 60; i++) { const v = i / 60, n = p.findIndex((q) => q[0] > v), a = p[n - 1], b = p[n], u = a && b ? (v - a[0]) / Math.max(1e-6, b[0] - a[0]) : 0, s = n === 0 ? p[0][1] : n < 0 ? p[p.length - 1][1] : a[1] + (b[1] - a[1]) * (u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2); out.push(`${i ? "L" : "M"}${r2(v * w)} ${r2((gy(s) / GH) * h)}`); }
    return out.join("");
  }
  const curveOf = (clip) => { const c = Fx.extra(clip).curve; return Array.isArray(c) && c.length > 1 ? c.map((p) => [Number(p[0]), Number(p[1])]) : null; };
  const saveCurve = (clip, points) => inTurn(async () => {
    await flushInspectorDraft();
    const now = fresh(clip.id) || clip, old = Number(now.speed) || 1, span = now.duration * old, curve = points && points.sort((a, b) => a[0] - b[0]).map((p) => [r3(p[0]), r2(p[1])]);
    const speed = r3(Fx.clamp(curve ? Fx.speedMap({ fx_json: JSON.stringify({ curve }) }).mean : 1, 0.25, 4)), duration = r2(span / speed);
    const moved = shiftKeys(now, 0, duration / now.duration);
    await updateClipRemote(clip.id, { fxJson: withKeys(moved === null ? now : { ...now, fx_json: moved }, { curve: curve || undefined }), speed, duration, speedMode: "constant" });
    drawCurve();
  });
  let held = null;
  function drawCurve() {
    const box = $one("#clipCurveGroup"), clip = selectedClip();
    if (!box || !clip || !["video", "overlay"].includes(kindOf(clip))) return;
    const p = held || curveOf(clip), id = p ? Fx.CURVES.find((c) => JSON.stringify(c.p) === JSON.stringify(p))?.id : "";
    $all("[data-curve]", box).forEach((b) => b.classList.toggle("active", p ? b.dataset.curve === (id || "own") : b.dataset.curve === ""));
    const graph = $one(".curve-graph", box), note = $one(".curve-note", box);
    graph.style.display = p ? "" : "none";
    if ($one("#clipSpeedMode")) { $one("#clipSpeedMode").disabled = !!p; $one("#clipSpeedMode").title = p ? "Đang dùng Đường cong tốc độ bên dưới" : ""; }
    note.textContent = p ? `Kéo chấm để đổi: lên là nhanh, xuống là chậm. Bấm đúp chỗ trống để thêm chấm, bấm đúp vào chấm để xóa. Trung bình ${Fx.speedMap({ fx_json: JSON.stringify({ curve: p }) }).mean.toFixed(2)}x.` : "Chọn một kiểu để clip lúc nhanh lúc chậm.";
    if (!p) return;
    $one(".curve-line", graph).setAttribute("d", curveLine(p, GW, GH));
    const dots = $one(".curve-dots", graph);
    dots.innerHTML = p.map((q, i) => `<g data-dot="${i}"><circle cx="${q[0] * GW}" cy="${gy(q[1])}" r="13" fill="transparent"/><circle cx="${q[0] * GW}" cy="${gy(q[1])}" r="5.5" class="dot"/></g>`).join("");
  }
  const CURVE = `<div class="fx-grid curve-grid">${[{ id: "", name: "Đều", p: [[0, 1], [1, 1]] }, ...Fx.CURVES, { id: "own", name: "Tự vẽ", p: [[0, 1], [0.3, 2], [0.7, 0.5], [1, 1]] }].map((c) => `<button type="button" class="fx-tile" data-curve="${c.id}" title="${c.name}"><span class="fx-pic"><svg viewBox="-4 -4 88 68"><path d="${curveLine(c.p, 80, 60)}"/></svg></span><span class="fx-cap">${c.name}</span></button>`).join("")}</div>
    <svg class="curve-graph" viewBox="-10 -10 ${GW + 20} ${GH + 20}">${[4, 2, 1, 0.5].map((v) => `<line x1="0" x2="${GW}" y1="${gy(v)}" y2="${gy(v)}" class="${v === 1 ? "mid" : ""}"/><text x="3" y="${gy(v) - 3}">${v}x</text>`).join("")}<path class="curve-line"/><g class="curve-dots"></g></svg><p class="tiny curve-note" style="margin:0;"></p>`;
  function bindCurve(box) {
    const graph = $one(".curve-graph", box), at = (e) => { const r = graph.getBoundingClientRect(); return [Fx.clamp(((e.clientX - r.left) / r.width) * (GW + 20) - 10, 0, GW) / GW, gv(((e.clientY - r.top) / r.height) * (GH + 20) - 10)]; };
    box.addEventListener("click", (e) => {
      const b = e.target.closest("[data-curve]"), clip = selectedClip();
      if (!b || !clip) return;
      if (clip.freeze) return toast("Clip đang đóng băng khung đầu nên không đổi tốc độ được.");
      const c = Fx.CURVES.find((v) => v.id === b.dataset.curve);
      void saveCurve(clip, b.dataset.curve === "own" ? curveOf(clip) || [[0, 1], [0.3, 2], [0.7, 0.5], [1, 1]] : c ? structuredClone(c.p) : null);
    });
    graph.addEventListener("pointerdown", (e) => {
      const i = e.target.closest("[data-dot]")?.dataset.dot, clip = selectedClip();
      if (i === undefined || !clip || e.button) return;
      e.preventDefault();
      const n = Number(i), p = curveOf(clip);
      let moved = false;
      const move = (ev) => { const [v, s] = at(ev); moved = true; held = p; p[n][1] = s; if (n && n < p.length - 1) p[n][0] = Fx.clamp(v, p[n - 1][0] + 0.02, p[n + 1][0] - 0.02); drawCurve(); };
      const stop = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", stop); removeEventListener("pointercancel", stop); held = null; if (moved) void saveCurve(clip, p); };
      addEventListener("pointermove", move); addEventListener("pointerup", stop); addEventListener("pointercancel", stop);
    });
    graph.addEventListener("dblclick", (e) => {
      const clip = selectedClip(), p = clip && curveOf(clip), dot = e.target.closest("[data-dot]");
      if (!p) return;
      if (dot) { const n = Number(dot.dataset.dot); if (n === 0 || n === p.length - 1) return toast("Chấm đầu và chấm cuối không xóa được."); p.splice(n, 1); }
      else if (p.length >= 14) return toast("Tối đa 14 chấm."); else p.push(at(e));
      void saveCurve(clip, p);
    });
  }

  // ---------- the beat of the music ----------
  /** Beats of a sound, in seconds of the file: loudness jumps, the tempo that
   *  explains them best, then the steady line of beats through them. */
  function findBeats(audio) {
    const sr = audio.sampleRate, hop = Math.round(sr / 100), N = Math.floor(audio.length / hop), a = audio.getChannelData(0), b = audio.numberOfChannels > 1 ? audio.getChannelData(1) : a;
    if (N < 200) return { beats: [], bpm: 0 };
    const low = new Float32Array(N), high = new Float32Array(N), k = Math.exp((-2 * Math.PI * 160) / sr);
    let z = 0;
    for (let i = 0; i < N; i++) { let l = 0, h = 0; for (let j = i * hop; j < (i + 1) * hop; j++) { const v = (a[j] + b[j]) / 2; z = v + (z - v) * k; l += z * z; h += (v - z) * (v - z); } low[i] = Math.log(1e-5 + l / hop); high[i] = Math.log(1e-5 + h / hop); }
    const on = new Float32Array(N);
    for (let i = 2; i < N; i++) on[i] = Math.max(0, low[i] - low[i - 2]) * 1.4 + Math.max(0, high[i] - high[i - 2]);
    // Against the level around, so loud and quiet parts count alike.
    const env = new Float32Array(N), sum = new Float64Array(N + 1);
    for (let i = 0; i < N; i++) sum[i + 1] = sum[i] + on[i];
    let sq = 0;
    for (let i = 0; i < N; i++) { const p = Math.max(0, i - 50), q = Math.min(N, i + 50); env[i] = Math.max(0, on[i] - (sum[q] - sum[p]) / (q - p)); sq += env[i] * env[i]; }
    const dev = Math.sqrt(sq / N);
    if (dev < 1e-4) return { beats: [], bpm: 0 };
    for (let i = 0; i < N; i++) env[i] /= dev;
    // Likely tempos from how well the jumps repeat, each then tried as a steady
    // line of beats through the whole piece, at every place it can start.
    const like = (L) => { const a = Math.floor(L), f = L - a; let s = 0; for (let i = a + 1; i < N; i++) s += env[i] * (env[i - a] * (1 - f) + env[i - a - 1] * f); return s / N; };
    const prior = (L) => Math.exp(-0.5 * (Math.log2(L / 50) / 0.9) ** 2), top = [];
    for (let L = 30; L <= 110; L++) top.push([L, (like(L) + 0.5 * like(2 * L) + 0.35 * like(4 * L)) * prior(L)]);
    const tries = new Set();
    for (const [L] of top.sort((x, y) => y[1] - x[1]).slice(0, 8)) for (const m of [1, 0.5, 2, 0.75, 4 / 3, 2 / 3, 1.5]) if (L * m >= 30 && L * m <= 110) tries.add(Math.round(L * m));
    const peak = new Float32Array(N);
    for (let i = 0; i < N; i++) peak[i] = Math.min(6, Math.max(env[i], 0.8 * (env[i - 1] || 0), 0.8 * (env[i + 1] || 0)));
    let best = -1, period = 50, start = 0, level = 0;
    for (const L of tries) {
      // Most music repeats every four beats: a tempo whose bar does not is wrong.
      let bar = 0;
      for (let q = 4 * L - 3; q <= 4 * L + 3; q++) bar = Math.max(bar, like(q), like(2 * q));
      bar = Math.max(0.01, bar);
      const gap = Math.max(0.01, (1.5 * L) / N);
      for (let P = L - 0.7; P <= L + 0.7; P += gap) for (let s0 = 0; s0 < P; s0++) {
        let s = 0, n = 0;
        for (let x = s0; x < N - 1; x += P) { s += peak[Math.round(x)]; n++; }
        const v = (s / Math.sqrt(n)) * prior(P) * bar;
        if (v > best) { best = v; period = P; start = s0; level = s / n; }
      }
    }
    const score = new Float32Array(N), back = new Int32Array(N).fill(-1);
    for (let i = 0; i < N; i++) {
      let m = 0, w = -1;
      for (let j = Math.max(0, i - Math.round(period * 1.6)); j <= i - Math.round(period * 0.6); j++) { const s = score[j] - 60 * Math.log((i - j) / period) ** 2; if (s > m) { m = s; w = j; } }
      score[i] = env[i] + m; back[i] = w;
    }
    let at = N - 1;
    for (let i = Math.max(0, N - Math.round(period * 1.5)); i < N; i++) if (score[i] > score[at]) at = i;
    const beats = [];
    let sum2 = 0;
    while (at >= 0) { beats.unshift(r2((at * hop) / sr)); sum2 += peak[at]; at = back[at]; }
    // Music made to a fixed tempo: the steady line fits nearly as well as one
    // that may bend, and does not stumble over offbeat drums.
    if (level > 0.62 * (sum2 / beats.length)) { beats.length = 0; for (let x = start; x < N; x += period) beats.push(r2((x * hop) / sr)); }
    const gaps = beats.slice(1).map((v, i) => v - beats[i]).sort((x, y) => x - y);
    return { beats, bpm: gaps.length ? Math.round(60 / (gaps.reduce((s, v) => s + v, 0) / gaps.length)) : 0 };
  }
  const beatList = (clip) => { const b = Fx.extra(clip).beats; return Array.isArray(b) ? b.map(Number).filter(Number.isFinite) : []; };
  /** Beats of a clip as seconds of the timeline. */
  function beatTimes(clip) {
    const list = beatList(clip);
    if (!list.length) return [];
    const trim = Number(clip.trim_in) || 0, span = clip.duration * (Number(clip.speed) || 1), map = Fx.speedMap(clip);
    return list.map((s) => {
      let v = (s - trim) / span;
      if (v < -0.0005 || v > 1.0005) return -1;
      if (map) { const n = map.table.findIndex((q) => q >= v), i = Math.max(1, n); v = (i - 1 + (v - map.table[i - 1]) / Math.max(1e-9, map.table[i] - map.table[i - 1])) / (map.table.length - 1); }
      return r3(clip.start_time + (clip.reverse ? 1 - v : v) * clip.duration);
    }).filter((t) => t >= 0).sort((x, y) => x - y);
  }
  const allBeats = () => [...new Set((state.timelineClips || []).filter((c) => ["music", "voice", "sfx"].includes(kindOf(c))).flatMap(beatTimes))].sort((a, b) => a - b);
  const saveBeats = (clip, change) => inTurn(async () => {
    await flushInspectorDraft();
    const now = fresh(clip.id) || clip, beats = change(beatList(now)), from = Number(now.trim_in) || 0, to = from + now.duration * (Number(now.speed) || 1);
    // fx_json has a limit: the part in use comes first.
    const keep = beats.length > 900 ? beats.filter((s) => s >= from - 1 && s <= to + 1).slice(0, 900) : beats;
    await updateClipRemote(clip.id, { fxJson: withKeys(now, { beats: keep.length ? keep : undefined }) });
    drawBeats();
  });
  function drawBeats() {
    const box = $one("#clipBeatGroup"), clip = selectedClip();
    if (!box || !clip || !["music", "voice", "sfx"].includes(kindOf(clip))) return;
    const n = beatList(clip).length;
    $one(".beat-note", box).textContent = n ? `Đang có ${n} dấu nhịp. Chấm vàng trên clip là nhịp; kéo clip tới gần sẽ tự hít vào.` : "Chưa có dấu nhịp.";
    $all("[data-beat-act]", box).forEach((b) => { if (["clear", "flash", "cut", "half"].includes(b.dataset.beatAct)) b.disabled = !n; });
  }
  async function detect(clip, button) {
    const asset = state.assets.find((a) => a.id === clip.source_asset_id);
    if (!asset) return toast("Không thấy file tiếng của clip này.");
    const name = button.textContent; button.disabled = true; button.textContent = "Đang nghe nhạc…";
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    try {
      const reply = await fetch(fileUrl(asset.file_path));
      if (!reply.ok) throw new Error("Không tải được file nhạc.");
      const audio = await ctx.decodeAudioData(await reply.arrayBuffer()), own = MUSIC.flatMap((g) => g[1]).find((m) => asset.file_name === `${m[0]}.mp3`);
      // The app's own music starts on a beat and keeps its tempo.
      const { beats, bpm } = own ? { bpm: own[2], beats: Array.from({ length: Math.floor((audio.duration - 1) / (60 / own[2])) + 1 }, (_, i) => r2((i * 60) / own[2])) } : findBeats(audio);
      if (beats.length < 4) return void toast("Đoạn này không có nhịp rõ. Bạn có thể đánh dấu tay khi nghe.");
      await saveBeats(clip, () => beats);
      toast(`Đã tìm ${beats.length} nhịp, khoảng ${bpm} nhịp mỗi phút.`);
    } catch (error) { showError(error instanceof DOMException ? new Error("Không đọc được file tiếng này.") : error); } finally { ctx.close(); button.disabled = false; button.textContent = name; }
  }
  const everyNth = (times) => { const n = Number($one("#beatEvery")?.value) || 1; return times.filter((_, i) => i % n === 0); };
  const pictures = () => (state.timelineClips || []).filter((c) => kindOf(c) === "video" && c.source_asset_id && !trackOfClip(c).locked).sort((a, b) => a.start_time - b.start_time);
  async function flashOnBeat(clip, on) {
    const beats = on ? everyNth(beatTimes(clip)) : [], list = pictures();
    if (!list.length) return toast("Chưa có clip hình nào ở track Video.");
    await flushInspectorDraft();
    pushUndoSnapshot();
    let n = 0;
    for (const c of list) {
      const own = beats.filter((t) => t >= c.start_time && t < c.start_time + c.duration - 0.03).map((t) => r2(t - c.start_time)).slice(0, 200);
      if (!own.length && !Fx.extra(c).flash) continue;
      n += own.length;
      await updateClipRemote(c.id, { fxJson: withKeys(fresh(c.id) || c, { flash: own.length ? own : undefined }) }, { step: false });
    }
    toast(on ? `Đã đặt ${n} lần chớp sáng theo nhịp.` : "Đã bỏ chớp theo nhịp.");
  }
  /** Lays the clips of the first picture track end to end so that every cut
   *  falls on a beat. Clips only get shorter or longer within their file. */
  async function cutOnBeat(clip) {
    const beats = everyNth(beatTimes(clip)), track = trackOfClip(pictures()[0] || {}), list = pictures().filter((c) => c.track_id === track?.id);
    if (list.length < 2) return toast("Cần ít nhất 2 clip hình trên cùng một track Video.");
    if (beats.length < 2) return toast("Ít nhịp quá. Chọn Mỗi nhịp hoặc tìm nhịp lại.");
    await flushInspectorDraft();
    const plan = [], old = list.map((c) => c.start_time);
    let at = list[0].start_time;
    for (const c of list) {
      const speed = Number(c.speed) || 1, asset = state.assets.find((a) => a.id === c.source_asset_id), endless = asset?.type !== "video" || c.freeze, most = endless ? 1e9 : asset.duration ? Math.max(c.duration, (asset.duration - (Number(c.trim_in) || 0)) / speed) : c.duration;
      const free = beats.filter((t) => t - at >= 0.35 && t - at <= most + 0.02), want = at + c.duration, end = free.length ? free.reduce((m, t) => (Math.abs(t - want) < Math.abs(m - want) ? t : m)) : want;
      plan.push([c, r2(at), r2(Math.min(most, end - at))]); at = plan[plan.length - 1][1] + plan[plan.length - 1][2];
    }
    pushUndoSnapshot();
    try {
      for (const [c, start, duration] of plan) if (Math.abs(start - c.start_time) > 0.004 || Math.abs(duration - c.duration) > 0.004) await updateClipRemote(c.id, { ...resizeFields(c, "right", c.start_time, duration), startTime: start }, { step: false });
      // Transitions stay on the cut they were put on.
      for (const v of state.timelineClips.filter((c) => kindOf(c) === "transition")) {
        const mid = v.start_time + v.duration / 2, i = old.findIndex((t, n) => n && Math.abs(t - mid) <= Math.max(0.12, v.duration / 2));
        if (i > 0) await updateClipRemote(v.id, { startTime: Math.max(0, r2(plan[i][1] - v.duration / 2)) }, { step: false });
      }
      toast(`Đã xếp ${list.length} clip hình theo nhịp. Bấm Ctrl+Z để trở lại.`);
    } catch (error) { showError(error); }
  }
  const BEAT = `<div class="kf-row"><button type="button" class="btn primary" data-beat-act="find">🥁 Tìm nhịp</button><button type="button" class="btn" data-beat-act="mark">＋ Đánh dấu tại vạch phát</button><button type="button" class="btn" data-beat-act="half">↔ Lệch nửa nhịp</button><button type="button" class="btn" data-beat-act="clear">Xóa dấu nhịp</button></div><p class="tiny beat-note" style="margin:0;"></p>
    <div class="kf-row"><label style="margin:0;">Dùng</label><select id="beatEvery" style="width:auto;"><option value="1">Mỗi nhịp</option><option value="2">Cách 1 nhịp</option><option value="4" selected>Mỗi 4 nhịp</option><option value="8">Mỗi 8 nhịp</option></select></div>
    <div class="kf-row"><button type="button" class="btn" data-beat-act="cut">✂ Xếp clip hình theo nhịp</button><button type="button" class="btn" data-beat-act="flash">⚡ Chớp theo nhịp</button><button type="button" class="btn" data-beat-act="noflash">Bỏ chớp</button></div>`;
  function bindBeats(box) {
    for (const type of ["input", "change"]) box.addEventListener(type, (e) => e.stopPropagation());
    box.addEventListener("click", async (e) => {
      const b = e.target.closest("[data-beat-act]"), clip = selectedClip(), act = b?.dataset.beatAct;
      if (!act || !clip) return;
      if (act === "find") return detect(clip, b);
      if (act === "half") return saveBeats(clip, (list) => list.slice(0, -1).map((v, i) => r2((v + list[i + 1]) / 2)));
      if (act === "clear") return saveBeats(clip, () => []);
      if (act === "flash" || act === "noflash") return flashOnBeat(clip, act === "flash");
      if (act === "cut") return cutOnBeat(clip);
      if (!inside(clip)) return toast("Đưa vạch phát vào trong clip nhạc này trước.");
      // The same button takes away a mark that is already there.
      const speed = Number(clip.speed) || 1, rel = place(clip), map = Fx.speedMap(clip), v = rel / clip.duration, u = clip.reverse ? 1 - v : v, s = (Number(clip.trim_in) || 0) + (map ? map.q(u) : u) * clip.duration * speed;
      let hit = -1;
      await saveBeats(clip, (list) => { hit = list.findIndex((x) => Math.abs(x - s) < 0.08); if (hit >= 0) list.splice(hit, 1); else list.push(r2(s)); return list.sort((x, y) => x - y); });
      toast(hit >= 0 ? "Đã bỏ dấu nhịp ở đây." : "Đã đánh dấu nhịp ở đây.");
    });
  }

  /** Marks drawn on a clip of the timeline: its points and its beats. */
  function clipMarks(clip, pxPerSec) {
    const keys = Fx.keyframes(clip).filter((k) => k.t <= clip.duration + 0.01), beats = beatTimes(clip);
    // Too close together to tell apart: show every second, fourth... beat.
    let n = 1; while (beats.length > 1 && ((beats[beats.length - 1] - beats[0]) / (beats.length - 1)) * pxPerSec * n < 5) n *= 2;
    return keys.map((k) => `<i class="kf-dot" data-kf-time="${r3(clip.start_time + k.t)}" title="Điểm chuyển động, bấm để tới" style="left:${r2(k.t * pxPerSec)}px"></i>`).join("") + beats.filter((_, i) => i % n === 0).map((t) => `<i class="beat-dot" style="left:${r2((t - clip.start_time) * pxPerSec)}px"></i>`).join("");
  }
  // Before the clip's own handler, which would start a drag.
  document.addEventListener("pointerdown", (e) => {
    const dot = e.target.closest?.(".kf-dot");
    if (!dot || e.button) return;
    e.preventDefault(); e.stopPropagation();
    const time = Number(dot.dataset.kfTime);
    selectClip(dot.closest("[data-clip-id]").dataset.clipId);
    goTo(time);
  }, true);

  /** Adds its groups to the inspector; called while that is being built. */
  // ---------- steadying a shaky video ----------
  // The app makes a steadied copy of the file; the preview then plays that copy.
  const STAB = `<select data-fx="stab" data-def="" aria-label="Mức chống rung"><option value="">Không</option><option value="1">Nhẹ</option><option value="2">Vừa</option><option value="3">Mạnh</option></select><p class="tiny" id="clipStabNote" style="margin:0;"></p>`;
  const steady = new Map();
  const steadyKey = (clip) => { const level = Number(Fx.extra(clip).stab) || 0; return level && clip.source_asset_id ? `${clip.source_asset_id}-${level}` : ""; };
  async function makeSteady(key, projectId) {
    const rec = { status: "doing", progress: 0 }, cut = key.lastIndexOf("-"), ask = { assetId: key.slice(0, cut), level: Number(key.slice(cut + 1)) };
    steady.set(key, rec);
    for (let start = true, lost = 0; rec.status === "doing"; start = false) {
      try {
        Object.assign(rec, await api(`/api/projects/${projectId}/stabilize`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...ask, start }) }));
        lost = 0;
      } catch (error) { if (++lost > 4) Object.assign(rec, { status: "error", note: error?.message || "Không hỏi được app." }); }
      stabNote();
      if (rec.status === "doing") await new Promise((r) => setTimeout(r, 1000));
    }
    if (rec.status === "done") renderProgramPreviewAtPlayhead();
  }
  /** Address of the steadied copy for the preview; "" while there is none. */
  function steadyUrl(clip) {
    const key = steadyKey(clip), rec = steady.get(key);
    if (!key) return "";
    if (rec) return rec.status === "done" ? fileUrl(rec.path) : "";
    // A level that is only being tried in the panel starts once it is applied.
    const saved = fresh(clip.id);
    if (saved && steadyKey(saved) === key) void makeSteady(key, saved.project_id || state.activeProjectId);
    return "";
  }
  /** Pictures do not shake: the group is for videos only. */
  function hideForStill() {
    const clip = selectedClip(), group = $one("#clipStabGroup");
    if (clip && group && state.assets.find((a) => a.id === clip.source_asset_id)?.type !== "video") group.style.display = "none";
  }
  function stabNote() {
    const note = $one("#clipStabNote"), clip = selectedClip(), pick = $one('[data-fx="stab"]')?.value;
    if (!note || !clip) return;
    const rec = pick ? steady.get(`${clip.source_asset_id}-${pick}`) : null;
    note.textContent = !pick ? "Dùng cho video quay tay bị rung. Hình được phóng nhẹ để che viền."
      : !rec ? "Bấm Áp dụng để app bắt đầu chống rung."
      : rec.status === "doing" ? `⏳ Đang chống rung ${rec.progress || 0}%. Bạn cứ làm việc khác.`
      : rec.status === "done" ? "✅ Đã chống rung, khung xem đang phát bản này." : `⚠️ ${rec.note}`;
  }
  function bindStab(group) {
    $one("select", group).addEventListener("change", (e) => {
      const clip = selectedClip(), key = clip && `${clip.source_asset_id}-${e.target.value}`;
      if (key && steady.get(key)?.status === "error") steady.delete(key);
      stabNote();
    });
  }
  function groups(box) {
    return box("🎥 Chống rung", STAB, "clipStabGroup", "video overlay") + box("◆ Điểm chuyển động (keyframe)", POINTS, "clipPointGroup", "video overlay text") + box("〰 Đường cong tốc độ", CURVE, "clipCurveGroup", "video overlay") + box("🥁 Nhịp nhạc", BEAT, "clipBeatGroup", "music voice sfx");
  }
  function bind() { bindStab($one("#clipStabGroup")); bindPoints($one("#clipPointGroup")); bindCurve($one("#clipCurveGroup")); bindBeats($one("#clipBeatGroup")); }
  const refresh = () => {
    drawPoints(); drawCurve(); drawBeats(); stabNote();
  };
  function buildLibrary() {
    const stickers = $one("#builtinStickerGrid"), sounds = $one("#builtinSfxList"), music = $one("#builtinMusicList"), combos = $one("#libTextCombos");
    if (stickers) { buildStickers(stickers); addSearch(stickers, "sticker"); }
    if (sounds) { buildSounds(sounds, SFX, "sfx", "sfx"); addSearch(sounds, "tiếng"); }
    if (music) { buildSounds(music, MUSIC, "music", "music"); addSearch(music, "nhạc"); }
    if (combos) buildCombos(combos);
    addSearch($one("#libTransitions"), "chuyển cảnh"); addSearch($one("#libEffects"), "hiệu ứng"); addSearch($one("#libFilters"), "bộ lọc");
  }
  globalThis.EditMore = { steadyUrl, hideForStill, groups, bind, refresh, drawPoints, buildLibrary, textPicture, clipMarks, moveToPoint, cutFields, resizeFields, shiftKeys, allBeats, beatTimes, findBeats, STICKERS, SFX, MUSIC, COMBOS };
})();
