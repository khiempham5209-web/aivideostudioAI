/* Content of the Edit screen's library tabs (transitions, effects, filters,
 * text styles, shapes, sounds) and the extra clip settings in the inspector.
 * Loaded after the main page script, whose functions it uses. The lists come
 * from timeline-fx.js, so a new filter or transition only needs adding there. */
(function () {
  "use strict";
  const Fx = globalThis.TimelineFx, Pv = globalThis.TimelinePreview, More = globalThis.EditMore;
  const $one = (sel, from = document) => from.querySelector(sel);
  const $all = (sel, from = document) => [...from.querySelectorAll(sel)];
  const groupsOf = (list) => [...new Set(list.map((v) => v.group))].map((name) => [name, list.filter((v) => v.group === name)]);
  const opt = (id, name) => `<option value="${id}">${name}</option>`;

  // ---------- extra settings of a clip: every [data-fx] input is one key of fx_json ----------
  const inputs = () => $all("#clipInspectorPanel [data-fx]");
  const shownValue = (input) => { if (input.type !== "range") return; const out = input.closest("div")?.querySelector("[data-fx-out]"); if (out) out.textContent = input.value; };
  // Settings of a part that is off (mask size with no mask...) are greyed out.
  function dimUnused() {
    const val = (k) => $one(`#clipInspectorPanel [data-fx="${k}"]`)?.value, key = !!$one('[data-fx-on="key.c"]')?.checked;
    const rows = [...["s", "f", "inv"].map((k) => [`mask.${k}`, !!val("mask.id")]), ["key.s", key], ["key.b", key], ["in.d", !!val("in.id")], ["out.d", !!val("out.id")], ["txt.sc", !!val("txt.shape")], ["txt.sa", !!val("txt.shape")]];
    for (const [k, on] of rows) { const e = $one(`#clipInspectorPanel [data-fx="${k}"]`); if (!e) continue; e.disabled = !on; (e.type === "number" ? e : e.parentElement).style.opacity = on ? "" : ".4"; }
  }
  function fillExtra(clip) {
    const x = Fx.extra(clip), type = $one("#clipTransitionType");
    if (type && trackOfClip(clip)?.track_type === "transition") { type.value = clip.text_content || "fade"; $one("#clipTransitionSeconds").value = clip.duration; }
    for (const input of inputs()) {
      const [a, b] = input.dataset.fx.split("."), v = b ? x[a]?.[b] : x[a];
      const on = input.dataset.on && $one(`[data-fx-on="${input.dataset.fx}"]`);
      if (input.type === "checkbox") input.checked = (v === undefined ? input.dataset.def : String(v)) === "1";
      else if (on) { on.checked = !!v; input.value = v || input.dataset.on; }
      else input.value = v === undefined ? input.dataset.def : v;
      shownValue(input);
    }
    if (typeof paintAllRanges === "function") paintAllRanges($one("#clipInspectorPanel"));
    showInk();
    dimUnused();
    More.refresh();
  }
  // Colour of the letters: one colour, a gradient (txt.gr) or several colours
  // across the letters (txt.cs). Both are lists in one hidden input each.
  const INK = { gr: ["#fff6c9", "#f0a500"], cs: ["#ff5fa2", "#ffb703", "#4cc9f0"] };
  const inkInput = (k) => $one(`#clipInspectorPanel [data-fx="txt.${k}"]`);
  function showInk() {
    const mode = $one("#clipInkMode");
    if (!mode) return;
    const kind = inkInput("cs").value ? "cs" : inkInput("gr").value ? "gr" : "", list = kind ? inkInput(kind).value.split(",") : [];
    mode.value = kind;
    $one("#clipInkColors").replaceChildren(...list.map((c, i) => { const n = document.createElement("input"); n.type = "color"; n.value = c; n.dataset.ink = i; n.setAttribute("aria-label", `Màu ${i + 1}`); return n; }),
      ...(kind === "cs" ? [["more", "＋", "Thêm một màu", list.length < 6], ["less", "−", "Bớt một màu", list.length > 2]].filter((v) => v[3]).map(([id, t, name]) => { const n = document.createElement("button"); n.type = "button"; n.className = "btn"; n.dataset.inkAct = id; n.textContent = t; n.title = name; n.setAttribute("aria-label", name); return n; }) : []));
  }
  function setInk(kind, list) {
    for (const k of ["gr", "cs"]) inkInput(k).value = k === kind ? list.join(",") : "";
    inkInput("gr").dispatchEvent(new Event("input", { bubbles: true }));
  }
  function readExtra(clip) {
    const x = structuredClone(Fx.extra(clip));
    for (const input of inputs()) {
      const [a, b] = input.dataset.fx.split("."), def = input.dataset.def;
      const on = input.dataset.on && $one(`[data-fx-on="${input.dataset.fx}"]`);
      let v = input.type === "checkbox" ? (input.checked ? "1" : "0") : String(input.value);
      const drop = on ? !on.checked : v === def || v === "";
      const value = input.type === "number" || input.type === "range" || input.type === "checkbox" ? Number(v) : v;
      if (b) { x[a] = { ...(x[a] || {}) }; if (drop) delete x[a][b]; else x[a][b] = value; if (!Object.keys(x[a]).length) delete x[a]; }
      else if (drop) delete x[a]; else x[a] = value;
    }
    for (const k of ["in", "out", "combo", "mask"]) if (x[k] && !x[k].id) delete x[k];
    if (x.key && !x.key.c) delete x.key;
    return Object.keys(x).length ? JSON.stringify(x) : "";
  }

  const range = (key, name, min, max, def = 0) => `<div><label>${name} <span data-fx-out>${def}</span></label><input type="range" min="${min}" max="${max}" value="${def}" data-fx="${key}" data-def="${def}"></div>`;
  const check = (key, name, def = 0) => `<label class="check-row"><input type="checkbox" data-fx="${key}" data-def="${def}"> ${name}</label>`;
  const color = (key, name, start) => `<div><label class="check-row"><input type="checkbox" data-fx-on="${key}"> ${name}</label><input type="color" value="${start}" data-fx="${key}" data-on="${start}" style="height:38px;padding:2px;"></div>`;
  const seconds = (key) => `<input type="number" min="0.1" max="5" step="0.1" value="0.5" data-fx="${key}" data-def="0.5" title="Số giây" aria-label="Số giây">`;
  const box = (title, body, id = "", kinds = "") => `<div class="insp-group" ${id ? `id="${id}"` : ""} data-kinds="${kinds}"><p class="tiny insp-group-title">${title}</p>${body}</div>`;

  function buildInspector() {
    const panel = $one("#clipInspectorPanel"), anim = $one("#clipAnimation")?.closest("div");
    if (!panel || !anim || $one("#clipPlaceGroup")) return;
    anim.querySelector("label").textContent = "Chuyển động có sẵn";
    anim.insertAdjacentHTML("afterend",
      box("📐 Vị trí", `<div class="grid" style="grid-template-columns:1fr 1fr;"><div><label>Ngang (X)</label><input id="clipPosX" type="number" step="1" value="0"></div><div><label>Dọc (Y)</label><input id="clipPosY" type="number" step="1" value="0"></div></div>
        <div class="align-row">${[["left", "⇤", "Sát trái"], ["centerx", "↔", "Giữa theo chiều ngang"], ["right", "⇥", "Sát phải"], ["top", "⤒", "Sát trên"], ["centery", "↕", "Giữa theo chiều dọc"], ["bottom", "⤓", "Sát dưới"]].map(([id, icon, name]) => `<button type="button" class="btn" data-align="${id}" title="${name}" aria-label="${name}">${icon}</button>`).join("")}<button type="button" class="btn" data-align="reset" title="Về giữa, cỡ 100%, không xoay">Đặt lại</button></div>
        <p class="tiny" style="margin:0;">Có thể kéo thẳng trên khung xem: kéo giữa để dời, kéo góc để phóng, kéo chấm tròn phía trên để xoay.</p>`, "clipPlaceGroup", "video overlay text")
      + box("🖼️ Khung hình", `${check("fitCover", "Lấp đầy khung (cắt phần thừa)")}<div class="grid" style="grid-template-columns:1fr 1fr;">${range("crop.l", "Cắt trái %", 0, 80)}${range("crop.r", "Cắt phải %", 0, 80)}${range("crop.t", "Cắt trên %", 0, 80)}${range("crop.b", "Cắt dưới %", 0, 80)}</div><div><label>Tiếng gốc của video</label><select data-fx="sound" data-def="">${opt("", "Tự động (có tiếng khi timeline chưa có voice)")}${opt("1", "Luôn giữ tiếng")}${opt("0", "Tắt tiếng")}</select></div>`, "clipFrameGroup", "video overlay")
      + box("🎭 Mặt nạ", `<select data-fx="mask.id" data-def="" aria-label="Mặt nạ">${opt("", "Không")}${Fx.MASKS.map(([id, name]) => opt(id, name)).join("")}</select>${range("mask.s", "Cỡ %", 5, 100, 80)}${range("mask.f", "Làm mềm viền", 0, 100)}${check("mask.inv", "Đảo ngược (giữ phần ngoài)")}`, "clipMaskGroup", "video overlay")
      + box("🟩 Xóa phông một màu", `${color("key.c", "Bật, chọn màu phông", "#00ff00")}${range("key.s", "Mức xóa", 0, 100, 40)}${range("key.b", "Mềm viền", 0, 100, 20)}<p class="tiny" style="margin:0;">Dùng cho video quay trước phông xanh hoặc nền một màu. Đặt clip ở track Overlay để thấy lớp dưới.</p>`, "clipKeyGroup", "video overlay")
      + box("🎬 Hoạt ảnh", `<div class="anim-grid"><label>Vào</label><select data-fx="in.id" data-def=""></select>${seconds("in.d")}<label>Ra</label><select data-fx="out.id" data-def=""></select>${seconds("out.d")}<label>Lặp lại</label><select data-fx="combo.id" data-def="" style="grid-column:span 2;"></select></div>`, "clipAnimGroup", "video overlay text")
      + box("🔀 Chuyển cảnh", `<label>Kiểu</label><select id="clipTransitionType">${groupsOf(Fx.TRANSITIONS).map(([g, list]) => `<optgroup label="${g}">${list.map((t) => opt(t.id, t.name)).join("")}</optgroup>`).join("")}</select><label>Dài (giây)</label><input id="clipTransitionSeconds" type="number" min="0.2" max="2" step="0.1"><p class="tiny" style="margin:0;">Đổi là lưu luôn. Chuyển cảnh luôn nằm giữa điểm nối.</p>`, "clipTransitionGroup", "transition") + More.groups(box));
    More.bind();
    // These save by themselves, so they must not mark the inspector as unsaved.
    for (const type of ["input", "change"]) $one("#clipTransitionGroup").addEventListener(type, (e) => e.stopPropagation());
    $one("#clipTransitionType").addEventListener("change", (e) => { const c = selectedClip(); if (c) updateClipRemote(c.id, { textContent: e.target.value, label: e.target.selectedOptions[0].textContent }); });
    $one("#clipTransitionSeconds").addEventListener("change", (e) => { const c = selectedClip(), d = Fx.clamp(Number(e.target.value) || 0.5, 0.2, 2); if (c) updateClipRemote(c.id, { duration: d, startTime: Math.max(0, Math.round((c.start_time + c.duration / 2 - d / 2) * 100) / 100) }); });
    $one("#clipColorPresets")?.insertAdjacentHTML("beforebegin",
      `${range("adj.hl", "Vùng sáng", -100, 100)}${range("adj.sh", "Vùng tối", -100, 100)}${range("adj.tint", "Ám màu (lục ↔ hồng)", -100, 100)}${range("adj.hue", "Xoay màu", -180, 180)}${range("adj.sharp", "Độ nét", 0, 100)}${range("adj.fade", "Phai", 0, 100)}${range("adj.vig", "Tối góc", 0, 100)}${range("adj.grain", "Hạt phim", 0, 100)}
       <div><label>Bộ lọc màu</label><select data-fx="filter" data-def="">${opt("", "Không")}${groupsOf(Fx.FILTERS).map(([g, list]) => `<optgroup label="${g}">${list.map((f) => opt(f.id, f.name)).join("")}</optgroup>`).join("")}</select></div>${range("filterAmt", "Độ đậm bộ lọc", 0, 100, 100)}`);
    const fx = $one("#clipFxEffect");
    if (fx) {
      fx.innerHTML = opt("none", "Không") + groupsOf(Fx.EFFECTS).map(([g, list]) => `<optgroup label="${g}">${list.map((f) => opt(f.id, f.name)).join("")}</optgroup>`).join("");
      fx.closest("div").querySelector("label").textContent = "Hiệu ứng hình ảnh";
      fx.closest("div").insertAdjacentHTML("afterend", range("fxAmt", "Độ mạnh hiệu ứng", 0, 100, 50));
    }
    const font = $one("#clipSubFontFamily");
    if (font) {
      font.innerHTML = Fx.FONTS.map((f) => opt(f.name === "Segoe UI" ? "Segoe UI, Arial, sans-serif" : f.css, f.name === "Segoe UI" ? "Segoe UI (mặc định)" : f.name)).join("");
      font.closest("div").insertAdjacentHTML("afterend", `<div id="clipTextMore" data-kinds="text" style="display:grid;gap:8px;margin-top:8px;"><div style="display:flex;gap:14px;flex-wrap:wrap;">${check("txt.b", "Đậm", 1)}${check("txt.i", "Nghiêng")}${check("txt.up", "IN HOA")}${check("txt.sh", "Đổ bóng", 1)}</div>${range("txt.sp", "Giãn chữ", -2, 12)}<div class="grid" style="grid-template-columns:1fr 1fr;">${color("txt.bg", "Nền chữ", "#000000")}${color("txt.glow", "Phát sáng", "#12c2ff")}</div>${range("txt.ba", "Độ đậm nền %", 0, 100, 80)}
        <div><label>Kiểu tô màu chữ</label><select id="clipInkMode">${opt("", "Một màu")}${opt("gr", "Chuyển màu trên xuống dưới")}${opt("cs", "Nhiều màu theo từng chữ")}</select><div class="ink-row" id="clipInkColors"></div><input type="hidden" data-fx="txt.gr" data-def=""><input type="hidden" data-fx="txt.cs" data-def=""></div>
        ${range("txt.cv", "Uốn cong chữ", -100, 100)}
        <div><label>Khung hình sau chữ</label><select data-fx="txt.shape" data-def="">${opt("", "Không")}${Fx.SHAPES.map(([id, name]) => opt(id, name)).join("")}</select></div>
        <div class="grid" style="grid-template-columns:1fr 1fr;"><div><label>Màu khung hình</label><input type="color" value="#ef233c" data-fx="txt.sc" data-def="#ef233c" style="height:38px;padding:2px;"></div>${range("txt.sa", "Độ đậm khung %", 0, 100, 100)}</div></div>`);
      $one("#clipInkMode").addEventListener("change", (e) => { const k = e.target.value; setInk(k, INK[k] || []); showInk(); });
      $one("#clipInkColors").addEventListener("input", (e) => { const k = $one("#clipInkMode").value; setInk(k, $all("[data-ink]").map((n) => n.value)); e.stopPropagation(); });
      $one("#clipInkColors").addEventListener("click", (e) => { const act = e.target.closest("[data-ink-act]")?.dataset.inkAct, list = inkInput("cs").value.split(","); if (!act) return; if (act === "more") list.push(["#a855f7", "#22c55e", "#ffd60a", "#ef4444"][list.length % 4]); else list.pop(); setInk("cs", list); showInk(); });
    }
    for (const r of $all('#clipScale')) r.max = "400";
    for (const type of ["input", "change"]) panel.addEventListener(type, () => setTimeout(dimUnused));
    panel.addEventListener("input", (e) => { if (e.target.dataset.fx) shownValue(e.target); const of = e.target.dataset.on && $one(`[data-fx-on="${e.target.dataset.fx}"]`); if (of) of.checked = true; });
    $all("[data-align]", panel).forEach((b) => b.addEventListener("click", () => align(b.dataset.align)));
  }
  // ---------- the inspector in tabs ----------
  const PARTS = [["main", ""], ["color", "🎨 Màu"], ["fx", "✨ Hiệu ứng"], ["motion", "🎬 Chuyển động"], ["speed", "⏱ Tốc độ & tiếng"]];
  let chosenPart = "main";
  /** Sorts the long list of settings into parts, one tab each. */
  function buildTabs() {
    const panel = $one("#clipInspectorPanel"), mainTab = $one("#sideTabInspector");
    if (!panel || !mainTab || $one(".insp-parts")) return;
    const wrap = (sel) => $one(sel)?.closest("div"), line = (sel) => $one(sel)?.closest("label");
    const parts = document.createElement("div"), foot = document.createElement("div");
    parts.className = "insp-parts"; foot.className = "insp-foot"; panel.append(parts, foot);
    const put = (part, ...nodes) => nodes.forEach((n) => { if (n) { n.dataset.part = part; parts.appendChild(n); } });
    const sound = wrap('[data-fx="sound"]');
    if (sound) sound.dataset.kinds = "video overlay";
    const fade = $one("#clipFadeIn")?.closest(".grid");
    if (fade) fade.id = "clipFadeRow";
    put("main", $one("#clipTextContentGroup"), $one("#clipSubStyleGroup"), wrap("#clipScale"), wrap("#clipRotation"), wrap("#clipOpacity"), $one("#clipPlaceGroup"), $one("#clipFrameGroup"), $one("#clipStabGroup"));
    put("color", $one("#clipGradeGroup"));
    put("fx", $one("#clipFxGroup"), $one("#clipMaskGroup"), $one("#clipKeyGroup"));
    put("motion", $one("#clipTransitionGroup"), $one("#clipAnimGroup"), wrap("#clipAnimation"), $one("#clipPointGroup"), $one("#clipKfEnable")?.closest(".insp-group"));
    put("speed", $one("#clipBeatGroup"), $one("#clipSpeedGroup")?.parentElement, wrap("#clipSpeedMode"), $one("#clipCurveGroup"), line("#clipReverse"), wrap("#clipVolume"), sound, line("#clipNormalize"), line("#clipDenoise"), $one("#clipTrimStart")?.closest(".grid"), $one("#clipAudioFxGroup"), fade);
    foot.append(...["#inspDirtyDot", "#applyClipInspectorButton", "#deleteClipInspectorButton"].map((id) => $one(id)).filter(Boolean));
    // Anything not named above stays reachable in the first tab.
    for (const node of [...panel.children]) if (node.tagName !== "AUDIO" && node !== parts && node !== foot) put("main", node);
    mainTab.addEventListener("click", () => { chosenPart = "main"; syncTabs(true); });
    let last = mainTab;
    for (const [id, name] of PARTS.slice(1)) {
      const b = document.createElement("button");
      b.type = "button"; b.className = mainTab.className.replace(/\bactive\b/, "").trim(); b.dataset.partTab = id; b.textContent = name;
      b.addEventListener("click", () => { chosenPart = id; switchSideTab("inspector"); syncTabs(true); });
      last.after(b); last = b;
    }
    syncTabs();
  }
  // ---------- what each setting is for, shown while the mouse rests on its name ----------
  const TIPS = {
    // tabs
    "#sideTabLibrary": "Kho để chèn vào video: file đã tải lên, chữ, chuyển cảnh, hiệu ứng, bộ lọc, sticker, tiếng động.",
    "#sideTabInspector": "Chỉnh clip đang chọn: cỡ, xoay, vị trí, cắt viền; với chữ thì sửa nội dung và kiểu chữ.",
    '[data-part-tab="color"]': "Chỉnh sáng tối, màu sắc và bộ lọc của clip. Dùng khi hình bị tối, nhạt hoặc lệch màu so với clip khác.",
    '[data-part-tab="fx"]': "Hiệu ứng hình, lật hình, mặt nạ và xóa phông một màu.",
    '[data-part-tab="motion"]': "Cách clip hiện ra, biến mất và di chuyển trong lúc phát.",
    '[data-part-tab="speed"]': "Nhanh chậm, âm lượng, cắt đầu cuối và xử lý tiếng.",
    // main
    "#clipScale": "Phóng to, thu nhỏ clip. 100% là vừa khung. Dùng để phóng vào sản phẩm hoặc thu nhỏ clip overlay.",
    "#clipRotation": "Xoay clip theo độ. Dùng khi video quay bị nghiêng hoặc muốn đặt ảnh chéo.",
    "#clipOpacity": "Độ rõ của clip. 100% là rõ hẳn, 0% là trong suốt. Dùng để đặt logo mờ hoặc chồng hai lớp hình.",
    "#clipPlaceGroup": "Chỗ đặt clip trong khung hình. Có thể kéo thẳng trên khung xem trước.",
    "#clipPosX": "Dời sang ngang. Số dương sang phải, số âm sang trái.",
    "#clipPosY": "Dời lên xuống. Số dương xuống dưới, số âm lên trên.",
    "#clipFrameGroup": "Chỉnh phần hình được giữ lại trong khung.",
    fitCover: "Phóng hình cho kín khung, phần thừa bị cắt. Dùng khi video ngang đặt vào khung dọc mà không muốn có viền đen.",
    "crop.l": "Bỏ bớt mép trái của hình. Dùng để cắt viền, chữ hoặc logo thừa.",
    "crop.r": "Bỏ bớt mép phải của hình. Dùng để cắt viền, chữ hoặc logo thừa.",
    "crop.t": "Bỏ bớt mép trên của hình. Dùng để cắt viền, chữ hoặc logo thừa.",
    "crop.b": "Bỏ bớt mép dưới của hình. Dùng để cắt viền, chữ hoặc logo thừa.",
    "#clipStabGroup": "Làm êm video quay tay bị rung. App tạo một bản đã chống rung rồi dùng bản đó khi xem và khi xuất, file gốc giữ nguyên.",
    stab: "Nhẹ: giữ khung gần như cũ. Vừa: hợp với đa số video cầm tay. Mạnh: êm nhất nhưng hình bị phóng nhiều hơn.",
    // color
    "#clipGradeGroup": "Chỉnh màu riêng cho clip này, không đụng tới clip khác.",
    "#clipBrightness": "Làm cả hình sáng lên hoặc tối đi. 100 là giữ nguyên.",
    "#clipContrast": "Khoảng cách giữa chỗ sáng và chỗ tối. Tăng thì hình nổi khối hơn, giảm thì hình dịu hơn. 100 là giữ nguyên.",
    "#clipSaturation": "Độ đậm của màu. Tăng cho màu tươi, về 0 là đen trắng. 100 là giữ nguyên.",
    "#clipTemperature": "Số dương ngả vàng ấm, số âm ngả xanh lạnh. Dùng để chỉnh ánh đèn bị vàng hoặc xanh quá.",
    "adj.hl": "Chỉ chỉnh phần sáng của hình. Giảm xuống khi trời hoặc đèn bị cháy trắng.",
    "adj.sh": "Chỉ chỉnh phần tối của hình. Tăng lên để thấy rõ chi tiết trong bóng tối.",
    "adj.tint": "Ngả màu về lục hoặc hồng. Dùng khi da người bị ám xanh hay ám hồng.",
    "adj.hue": "Đổi toàn bộ màu sang màu khác theo vòng màu. Dùng để tạo màu lạ, không nên dùng với mặt người.",
    "adj.sharp": "Làm nét các đường viền. Dùng khi video hơi mờ; tăng quá tay hình sẽ bị gắt.",
    "adj.fade": "Làm màu bạc đi như phim cũ.",
    "adj.vig": "Làm tối bốn góc để mắt người xem dồn vào giữa hình.",
    "adj.grain": "Thêm hạt nhiễu nhẹ cho giống phim nhựa.",
    filter: "Bộ màu phối sẵn, chọn một lần là đổi cả tông hình.",
    filterAmt: "Bộ lọc đậm hay nhạt. 100 là đủ màu, 0 là như không dùng.",
    // effects
    "#clipFxGroup": "Các hiệu ứng áp lên hình của clip này.",
    "#clipFxPreset": "Bộ hiệu ứng ghép sẵn theo mục đích. Chọn là điền nhanh các ô bên dưới, bạn vẫn sửa lại được.",
    "#clipFlip": "Lật hình như soi gương hoặc lộn ngược. Chú ý: chữ có trong video cũng bị lật theo.",
    "#clipBgBlur": "Khi clip không vừa khung, lấp phần trống bằng chính hình đó làm mờ, thay cho viền đen.",
    "#clipFxEffect": "Hiệu ứng phủ lên hình như nhiễu, lệch màu, pixel.",
    fxAmt: "Hiệu ứng hình ảnh mạnh hay nhẹ.",
    "#clipFreeze": "Giữ khung đầu tiên của clip đứng yên suốt clip, không có tiếng. Dùng để dừng hình nhấn vào sản phẩm.",
    "#clipBlendMode": "Cách trộn clip overlay với hình bên dưới. Screen hợp với ánh sáng trên nền đen, Multiply hợp với hình trên nền trắng.",
    "#clipMaskGroup": "Chỉ cho thấy phần hình nằm trong một khuôn (tròn, tim, sao…). Hợp với clip ở track Overlay.",
    "mask.s": "Khuôn mặt nạ to hay nhỏ.",
    "mask.f": "Làm nhòe mép mặt nạ cho hòa vào nền.",
    "mask.inv": "Đổi ngược lại: ẩn phần trong khuôn, giữ phần ngoài.",
    "#clipKeyGroup": "Xóa nền có đúng một màu, thường là phông xanh, để thấy lớp hình bên dưới.",
    "key.c": "Tích để bật, rồi chọn đúng màu phông cần xóa.",
    "key.s": "Xóa rộng hay hẹp quanh màu đã chọn. Phông còn sót thì tăng, người bị thủng thì giảm.",
    "key.b": "Làm mềm mép sau khi xóa phông, cho đỡ bị răng cưa.",
    // motion
    "#clipTransitionGroup": "Hiệu ứng nối giữa hai clip. Đổi là lưu luôn.",
    "#clipTransitionType": "Kiểu chuyển từ clip trước sang clip sau.",
    "#clipTransitionSeconds": "Chuyển cảnh kéo dài bao lâu. Thường 0,3 đến 0,8 giây là vừa.",
    "#clipAnimGroup": "Cách clip hiện ra, biến mất và động đậy khi đang phát. Ô số bên cạnh là số giây.",
    "in.id": "Kiểu clip hiện ra lúc bắt đầu.",
    "out.id": "Kiểu clip biến mất lúc kết thúc.",
    "combo.id": "Chuyển động lặp đi lặp lại suốt clip. Dùng cho sticker hoặc chữ cần gây chú ý.",
    "#clipAnimation": "Chuyển động nhẹ chạy suốt clip. Dùng để ảnh tĩnh trông sống động hơn.",
    "#clipKfEnable|group": "Tự di chuyển hoặc phóng hình từ điểm đầu tới điểm cuối clip. Ví dụ: scale đầu 100, scale cuối 130 thì máy từ từ tiến vào sản phẩm.",
    "#clipKfEnable": "Tích để mở các ô đầu và cuối. Điền số hai đầu, app tự chạy mượt ở giữa.",
    "#clipKfScaleFrom": "Cỡ hình lúc clip bắt đầu. Để trống là giữ cỡ hiện tại.",
    "#clipKfScaleTo": "Cỡ hình lúc clip kết thúc. Lớn hơn cỡ đầu thì hình tiến vào, nhỏ hơn thì lùi ra.",
    "#clipKfXFrom": "Vị trí ngang lúc bắt đầu. Số dương bên phải, số âm bên trái.",
    "#clipKfXTo": "Vị trí ngang lúc kết thúc. Khác điểm đầu thì hình trượt ngang.",
    "#clipKfYFrom": "Vị trí dọc lúc bắt đầu. Số dương bên dưới, số âm bên trên.",
    "#clipKfYTo": "Vị trí dọc lúc kết thúc. Khác điểm đầu thì hình trượt lên hoặc xuống.",
    "#clipFadeIn": "Số giây để clip từ từ hiện ra; clip tiếng thì to dần. 0 là vào luôn.",
    "#clipFadeOut": "Số giây để clip từ từ mờ đi ở cuối; clip tiếng thì nhỏ dần. 0 là dừng luôn.",
    "#clipPointGroup": "Cho clip di chuyển, phóng, xoay hoặc mờ đi qua nhiều điểm. Ví dụ: điểm đầu cỡ 100, giữa clip cỡ 140 dời sang trái, cuối clip về 100.",
    "[data-kf-field=\"x\"]": "Dời sang ngang so với chỗ đặt clip, tại điểm này. Số dương sang phải.",
    "[data-kf-field=\"y\"]": "Dời lên xuống so với chỗ đặt clip, tại điểm này. Số dương xuống dưới.",
    "[data-kf-field=\"s\"]": "Cỡ tại điểm này so với cỡ của clip. 100 là bằng cỡ clip, 150 là to gấp rưỡi.",
    "[data-kf-field=\"r\"]": "Xoay thêm bao nhiêu độ tại điểm này. 360 là quay đủ một vòng.",
    "[data-kf-field=\"o\"]": "Rõ hay mờ tại điểm này. 0 là không thấy, 100 là rõ hẳn.",
    "[data-kf-ease]": "Cách chạy từ điểm này tới điểm sau: êm, đều, nhanh dần, chậm dần, hoặc giữ yên rồi nhảy.",
    "#clipCurveGroup": "Cho clip lúc nhanh lúc chậm. Dùng để lướt nhanh đoạn phụ rồi chậm lại ở khoảnh khắc đẹp.",
    "#clipBeatGroup": "Tìm nhịp của bài nhạc để cắt hình và chớp sáng đúng nhịp.",
    '[data-beat-act="half"]': "Bấm khi chấm nhịp rơi vào giữa hai tiếng trống thay vì đúng tiếng trống.",
    "#beatEvery": "Dùng mọi nhịp hay bỏ bớt. Mỗi 4 nhịp hợp với cắt cảnh, Mỗi nhịp hợp với chớp nhanh.",
    '[data-beat-act="cut"]': "Xếp các clip ở track Video đầu tiên sát nhau, mỗi chỗ cắt rơi đúng vào một nhịp. Clip chỉ dài tối đa bằng file gốc.",
    '[data-beat-act="flash"]': "Làm hình lóe sáng ở mỗi nhịp đã chọn, trên các clip của track Video.",
    // speed and sound
    "#clipSpeedGroup": "Phát nhanh hay chậm. 0.5x là chậm một nửa, 2x là nhanh gấp đôi. Clip dài ngắn theo tốc độ.",
    "#clipSpeedMode": "Đều là giữ một tốc độ. Hai kiểu còn lại làm hình nhanh dần hoặc chậm dần trong clip.",
    "#clipReverse": "Phát clip từ cuối về đầu. Hình chỉ đảo được khi đoạn dùng dài tối đa 60 giây.",
    "#clipVolume": "Tiếng của clip to hay nhỏ. 0 là tắt, 100 là giữ nguyên.",
    sound: "Tự động: video có tiếng khi timeline chưa có voice, và tự tắt khi đã thêm voice. Chọn Luôn giữ để nghe cả hai.",
    "#clipNormalize": "Đưa tiếng về mức vừa nghe. Dùng khi các đoạn tiếng to nhỏ khác nhau.",
    "#clipDenoise": "Giảm tiếng ồn nền đều đều như quạt, máy lạnh.",
    "#clipTrimStart": "Cắt bỏ bao nhiêu giây ở đầu clip. Clip ngắn lại đúng bấy nhiêu.",
    "#clipTrimEnd": "Cắt bỏ bao nhiêu giây ở cuối clip. Giảm số này thì phần đã cắt hiện lại.",
    "#clipAudioFxGroup": "Xử lý riêng cho clip tiếng.",
    "#clipVoiceFx": "Đổi màu giọng: vang, trầm, giọng nhí hoặc như đài radio.",
    "#clipEqPreset": "Tăng phần trầm, phần cao hoặc làm giọng nói rõ hơn.",
    "#clipDuck": "Nhạc tự nhỏ xuống khi có voice, hết voice lại to lên. Nên bật cho nhạc nền.",
    "#clipVolumeFrom": "Âm lượng lúc clip bắt đầu. Điền cả hai ô đầu và cuối thì tiếng đổi dần đều.",
    "#clipVolumeTo": "Âm lượng lúc clip kết thúc.",
    // text
    "#clipTextContent": "Chữ hiện trên video. Sửa ở đây rồi bấm Áp dụng.",
    "#clipSubPreset": "Kiểu chữ phối sẵn. Chọn là điền nhanh các ô bên dưới, bạn vẫn sửa lại được.",
    "#clipSubFontSize": "Chữ to hay nhỏ.", "#clipSubColor": "Màu của chữ.", "#clipSubBgColor": "Màu khung nằm sau chữ, giúp chữ dễ đọc trên hình sáng.",
    "#clipSubBgOpacity": "Khung sau chữ đậm hay nhạt. 0 là không có khung.", "#clipSubStrokeColor": "Màu đường viền quanh chữ.", "#clipSubStrokeWidth": "Viền quanh chữ dày hay mỏng. 0 là không viền.",
    "#clipSubFontFamily": "Kiểu chữ. Các font ở đây đều có dấu tiếng Việt.",
    "txt.b": "Chữ nét đậm, dễ đọc trên điện thoại.", "txt.i": "Chữ nghiêng.", "txt.up": "Đổi hết thành chữ in hoa.", "txt.sh": "Bóng mờ sau chữ, giúp chữ nổi khỏi hình.",
    "txt.sp": "Khoảng cách giữa các chữ cái.", "txt.bg": "Tích để có khung màu sau chữ, rồi chọn màu.", "txt.glow": "Tích để chữ tỏa sáng như đèn neon, rồi chọn màu.", "txt.ba": "Khung màu sau chữ đậm hay nhạt.",
    "#clipInkMode": "Tô chữ một màu, chuyển hai màu từ trên xuống, hoặc mỗi chữ cái một màu.", "txt.cv": "Uốn dòng chữ thành vòng cung. Số dương cong lên, số âm cong xuống, 0 là thẳng.",
    "txt.shape": "Hình nằm sau chữ: bong bóng thoại, nhãn giá, ruy băng, sao nổ… Hình tự vừa với độ dài chữ.", "txt.sc": "Màu của hình sau chữ.", "txt.sa": "Hình sau chữ đậm hay nhạt.",
  };
  /** Puts data-tip on the name of each setting; one bubble serves them all. */
  function buildTips() {
    const nameOf = (node) => {
      if (node.matches("button")) return node;
      if (node.matches(".insp-group")) return $one(":scope > .insp-group-title", node);
      const line = node.closest("label");
      if (line) return line;
      if (node.previousElementSibling?.tagName === "LABEL") return node.previousElementSibling;
      const box = node.closest("div");
      return $one(":scope > label", box) || $one(":scope > label", box.parentElement);
    };
    for (const [key, text] of Object.entries(TIPS)) {
      const [sel, group] = key.split("|"), node = $one(/^[#[]/.test(sel) ? sel : `#clipInspectorPanel [data-fx="${sel}"]`);
      const name = node && (group ? $one(".insp-group-title", node.closest(".insp-group")) : nameOf(node));
      if (!name) continue;
      name.dataset.tip = text;
      if (node !== name && !group) node.setAttribute("aria-description", text);
    }
    const bubble = document.createElement("div");
    bubble.id = "tipBubble"; bubble.setAttribute("role", "tooltip"); bubble.hidden = true;
    document.body.appendChild(bubble);
    let timer, at = null;
    const scrolled = (e) => { if (!bubble.hidden && e.target.contains?.(at)) hide(); };
    const hide = () => { clearTimeout(timer); at = null; bubble.hidden = true; };
    const show = (name) => {
      bubble.textContent = name.dataset.tip; bubble.hidden = false;
      const r = name.getBoundingClientRect(), b = bubble.getBoundingClientRect(), gap = 8;
      bubble.style.left = `${Fx.clamp(r.left, gap, Math.max(gap, innerWidth - b.width - gap))}px`;
      bubble.style.top = `${r.top - b.height - gap > 0 ? r.top - b.height - gap : r.bottom + gap}px`;
    };
    document.addEventListener("pointerover", (e) => {
      const name = e.pointerType !== "touch" && e.target.closest?.("[data-tip]");
      if (name === at) return;
      hide();
      if (name) { at = name; timer = setTimeout(() => name.matches(":hover") && show(name), 350); }
    });
    for (const type of ["pointerdown", "wheel", "keydown"]) document.addEventListener(type, hide, { capture: true, passive: true });
    document.addEventListener("scroll", scrolled, true);
    document.documentElement.addEventListener("pointerleave", hide);
  }
  /** Shows the tabs that have something for the picked clip, and the open one. */
  function syncTabs(toTop) {
    const parts = $one(".insp-parts"), mainTab = $one("#sideTabInspector");
    if (!parts || !mainTab) return;
    const clip = selectedClip(), kind = clip && trackOfClip(clip)?.track_type;
    const fade = $one("#clipFadeRow");
    if (fade) { fade.dataset.part = ["voice", "music", "sfx"].includes(kind) ? "speed" : "motion"; fade.style.display = ["video", "overlay", "voice", "music", "sfx"].includes(kind) ? "" : "none"; }
    for (const id of ["#clipReverse", "#clipNormalize", "#clipDenoise"]) { const n = $one(id)?.closest("label"); if (n) n.style.display = ["video", "overlay", "voice", "music", "sfx"].includes(kind) ? "" : "none"; }
    const has = (id) => !!clip && [...parts.children].some((n) => n.dataset.part === id && n.style.display !== "none");
    const open = has(chosenPart) ? chosenPart : PARTS.map((p) => p[0]).find(has) || "main";
    if (parts.dataset.open !== open) { parts.dataset.open = open; toTop = true; }
    for (const n of parts.children) n.classList.toggle("part-off", n.dataset.part !== open);
    const shown = $one("#sidePageInspector")?.style.display !== "none";
    for (const [id] of PARTS) {
      const tab = id === "main" ? mainTab : $one(`[data-part-tab="${id}"]`);
      if (!tab) continue;
      tab.style.display = has(id) || (id === "main" && open === "main") ? "" : "none";
      tab.classList.toggle("active", shown && id === open);
    }
    if (toTop) $one("#sidePageInspector").scrollTop = 0;
  }

  /** Lists that depend on what is selected, and which groups show. */
  function showFor(kind) {
    const text = kind === "text", sel = (key) => $one(`#clipInspectorPanel [data-fx="${key}"]`);
    const fill = (node, list) => { const key = list.map((v) => v[0]).join(); if (node && node.dataset.list !== key) { const keep = node.value; node.dataset.list = key; node.innerHTML = opt("", "Không") + list.map(([id, name]) => opt(id, name)).join(""); node.value = list.some((v) => v[0] === keep) ? keep : ""; } };
    fill(sel("in.id"), [...Fx.ANIM_IN, ...(text ? Fx.ANIM_IN_TEXT : [])]);
    fill(sel("out.id"), [...Fx.ANIM_OUT, ...(text ? Fx.ANIM_OUT_TEXT : [])]);
    fill(sel("combo.id"), [...Fx.ANIM_COMBO, ...(text ? Fx.ANIM_COMBO_TEXT : [])]);
    $all("#clipInspectorPanel [data-kinds]").forEach((g) => { g.style.display = g.dataset.kinds.split(" ").includes(kind) ? "" : "none"; });
    More.hideForStill();
  }

  async function align(how) {
    const clip = selectedClip();
    if (!clip) return;
    if (how === "reset") return void updateClipRemote(clip.id, { posX: 0, posY: 0, scale: 100, rotation: 0 });
    const r = Pv.boxOf(clip.id);
    if (!r) return toast("Đưa vạch phát vào trong clip này trước.");
    const text = trackOfClip(clip)?.track_type === "text", [W, H] = canvasPixels();
    const dx = { left: -r.l, centerx: 0.5 - r.l - r.w / 2, right: 1 - r.l - r.w }[how], dy = { top: -r.t, centery: 0.5 - r.t - r.h / 2, bottom: 1 - r.t - r.h }[how];
    const next = {};
    if (dx !== undefined) next.posX = Math.round(((Number(clip.pos_x) || 0) + dx * (text ? 100 : W)) * 10) / 10;
    if (dy !== undefined) next.posY = Math.round(((Number(clip.pos_y) || 0) + dy * (text ? 100 : H)) * 10) / 10;
    await updateClipRemote(clip.id, next);
  }

  // ---------- library tiles ----------
  const SCENE = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="160" height="120"><defs><linearGradient id="a" x2="0" y2="1"><stop stop-color="#6fb4e8"/><stop offset="1" stop-color="#f7d9b4"/></linearGradient></defs><rect width="160" height="120" fill="url(#a)"/><circle cx="122" cy="34" r="13" fill="#fff2c4"/><path d="M0 78 40 44 74 76 104 54 160 92V120H0Z" fill="#4f7f63"/><path d="M0 96 Q50 78 160 100V120H0Z" fill="#8fae4e"/><circle cx="62" cy="66" r="15" fill="#e9b18f"/><path d="M47 63a15 15 0 0 1 30 0q-15-8-30 0Z" fill="#4a2f27"/><path d="M38 120q2-38 24-38t24 38Z" fill="#c8414b"/></svg>`)}`;
  const scene = new Image();
  scene.src = SCENE;
  function targetClip() {
    const sel = selectedClip(), kind = sel && trackOfClip(sel)?.track_type;
    if (kind === "video" || kind === "overlay") return sel;
    return activeClipsAtTime("video", state.timelinePlayhead || 0)[0] || null;
  }
  async function applyLook(label, change, everywhere) {
    const one = targetClip();
    const picked = pickedClips().filter((c) => c.source_asset_id && ["video", "overlay"].includes(trackOfClip(c)?.track_type));
    const list = !everywhere && picked.length > 1 ? picked : everywhere ? (state.timelineClips || []).filter((c) => trackOfClip(c)?.track_type === "video" && c.source_asset_id) : one ? [one] : [];
    if (!list.length) return toast("Hãy chọn 1 clip hình, hoặc đưa vạch phát vào clip cần áp.");
    await flushInspectorDraft();
    pushUndoSnapshot();
    for (const clip of list) await updateClipRemote(clip.id, change(state.timelineClips.find((c) => c.id === clip.id) || clip), { step: false });
    markActive();
    toast(list.length > 1 ? `Đã áp "${label}" cho ${list.length} clip.` : `Đã áp "${label}" cho clip ${one.label}.`);
  }
  const withExtra = (clip, part) => { const x = { ...structuredClone(Fx.extra(clip)), ...part }; for (const k in x) if (x[k] === undefined || x[k] === "") delete x[k]; return { fxJson: Object.keys(x).length ? JSON.stringify(x) : "" }; };

  function tile(look, name, attr, effect) {
    const b = document.createElement("button");
    b.type = "button"; b.className = "fx-tile"; b.title = name;
    for (const k in attr) b.dataset[k] = attr[k];
    const pic = document.createElement("span"); pic.className = "fx-pic"; b.appendChild(pic);
    const cap = document.createElement("span"); cap.className = "fx-cap"; cap.textContent = name; b.appendChild(cap);
    if (look) Pv.paintTile(pic, look, scene, effect);
    return b;
  }
  function section(host, title, tiles) {
    const h = document.createElement("p"); h.className = "tiny fx-head"; h.textContent = title; host.appendChild(h);
    const grid = document.createElement("div"); grid.className = "fx-grid"; grid.append(...tiles); host.appendChild(grid);
  }
  function buildLooks() {
    const filters = $one("#libFilters"), effects = $one("#libEffects");
    if (filters && !filters.childElementCount) {
      section(filters, "Gốc", [tile(Fx.look({}), "Không lọc", { filter: "" })]);
      for (const [g, list] of groupsOf(Fx.FILTERS)) section(filters, g, list.map((f) => tile(Fx.look({ fx_json: JSON.stringify({ filter: f.id }) }), f.name, { filter: f.id })));
      filters.addEventListener("click", (e) => {
        const b = e.target.closest("[data-filter]");
        if (b) applyLook(b.title, (c) => withExtra(c, { filter: b.dataset.filter, filterAmt: undefined }), $one("#libFilterAll")?.checked);
      });
    }
    if (effects && !effects.childElementCount) {
      section(effects, "Gốc", [tile(Fx.look({}), "Không hiệu ứng", { effect: "none" })]);
      for (const [g, list] of groupsOf(Fx.EFFECTS)) section(effects, g, list.map((f) => tile(Fx.look({ fx_effect: f.id, fx_json: '{"fxAmt":70}' }), f.name, { effect: f.id }, f.id)));
      effects.addEventListener("click", (e) => {
        const b = e.target.closest("[data-effect]");
        if (b) applyLook(b.title, () => ({ fxEffect: b.dataset.effect }), $one("#libEffectAll")?.checked);
      });
    }
  }
  function markActive() {
    const clip = targetClip(), x = clip ? Fx.extra(clip) : {};
    $all("#libFilters [data-filter]").forEach((b) => b.classList.toggle("active", !!clip && b.dataset.filter === (x.filter || "")));
    $all("#libEffects [data-effect]").forEach((b) => b.classList.toggle("active", !!clip && b.dataset.effect === (clip.fx_effect || "none")));
  }

  // ---------- transitions: the tile plays the real movement on hover ----------
  /** Wipes with a shape: both pictures painted on one canvas. */
  function paintShaped(pic, type, u) {
    let c = pic.querySelector("canvas");
    if (!c) { pic.textContent = ""; c = document.createElement("canvas"); c.width = 80; c.height = 60; pic.appendChild(c); }
    const g = c.getContext("2d"), W = 80, H = 60, film = Fx.wipePixels(type, u, W, H), d = g.createImageData(W, H);
    for (let i = 0; i < W * H; i++) {
      const k = film.mask[i] / 255, r = film.alpha ? film.alpha[i] / 255 : 0;
      [[37, 234], [99, 88], [235, 12]].forEach(([a, b], n) => { const v = a + (b - a) * k; d.data[i * 4 + n] = v + ((film.grey ? film.grey[i] : 0) - v) * r; });
      d.data[i * 4 + 3] = 255;
    }
    g.putImageData(d, 0, 0);
    if (type.light) { const x = (-0.25 + 1.5 * (u < 0.5 ? 2 * u * u : 1 - 2 * (1 - u) ** 2)) * W, q = g.createLinearGradient(x - 14, 0, x + 14, 0); q.addColorStop(0, "#fff0"); q.addColorStop(0.5, "#fff"); q.addColorStop(1, "#fff0"); g.fillStyle = q; g.fillRect(x - 14, 0, 28, H); }
  }
  function paintTransition(pic, type, u) {
    if (type.m) return paintShaped(pic, type, u);
    const [a, b, cover] = pic.children, put = (node, v) => {
      const s = { ...Fx.NEUTRAL, ...v };
      node.style.transform = `translate(${s.x * 100}%,${s.y * 100}%) scale(${s.s * s.sx},${s.s * s.sy}) rotate(${s.r}deg)`;
      node.style.opacity = s.o; node.style.filter = s.b ? `blur(${s.b / 9}px)` : "";
      node.style.clipPath = s.wx || s.wy ? `inset(${Math.max(0, s.wy) * 100}% ${Math.max(0, -s.wx) * 100}% ${Math.max(0, -s.wy) * 100}% ${Math.max(0, s.wx) * 100}%)` : "";
    };
    put(a, type.a ? type.a(u) : {}); put(b, type.b(u));
    cover.style.background = type.cover || "transparent"; cover.style.opacity = type.cover ? (u < 0.5 ? u * 2 : 2 - u * 2) : 0;
  }
  function transitionTile(type, attr) {
    const b = tile(null, type.name, attr), pic = b.firstChild;
    pic.innerHTML = "<i class='a'>A</i><i class='b'>B</i><i></i>";
    paintTransition(pic, type, 0.42);
    let raf = 0;
    b.addEventListener("pointerenter", () => { const t0 = performance.now(); const go = (now) => { paintTransition(pic, type, Math.min(1, ((now - t0) % 1300) / 800)); raf = requestAnimationFrame(go); }; cancelAnimationFrame(raf); raf = requestAnimationFrame(go); });
    b.addEventListener("pointerleave", () => { cancelAnimationFrame(raf); paintTransition(pic, type, 0.42); });
    return b;
  }
  function buildTransitions() {
    for (const host of [$one("#libTransitions"), $one("#pageTransitions")]) {
      if (!host || host.childElementCount) continue;
      for (const [g, list] of groupsOf(Fx.TRANSITIONS)) section(host, g, list.map((t) => transitionTile(t, { transition: t.id })));
      host.addEventListener("click", (e) => { const b = e.target.closest("[data-transition]"); if (b) insertTransition(b.dataset.transition); });
    }
    const all = $one("#transitionAllPreset");
    if (all) all.innerHTML = groupsOf(Fx.TRANSITIONS).map(([g, list]) => `<optgroup label="${g}">${list.map((t) => opt(t.id, t.name)).join("")}</optgroup>`).join("");
  }
  /** The cut nearest to the playhead, or the playhead itself. */
  async function insertTransition(id) {
    if (!state.activeProjectId && !(await ensureActiveProject())) return;
    const at = state.timelinePlayhead || 0, cuts = cutPoints();
    if (!cuts.length) return toast("Chưa có điểm nối nào. Cần ít nhất 2 clip hình đặt sát nhau.");
    const cut = cuts.reduce((m, v) => (Math.abs(v - at) < Math.abs(m - at) ? v : m));
    await createTransitionAt(cut, id, Number($one("#transitionSeconds")?.value) || 0.5);
  }

  // ---------- text styles ----------
  const styleFields = (s) => ({ subColor: s.color, subStrokeWidth: s.stroke, subStrokeColor: s.strokeColor });
  function buildTextStyles() {
    const host = $one("#libTextStyles");
    if (!host || host.childElementCount) return;
    Fx.TEXT_STYLES.forEach((s, i) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "fx-tile text"; b.title = s.name; b.dataset.textStyle = i;
      const t = document.createElement("span"); t.className = "fx-pic"; t.appendChild(More.textPicture([{ ...s, text: s.txt.cv || s.txt.cs ? "Chữ đẹp" : "Chữ", px: s.txt.cv || s.txt.cs ? 22 : 30 }])); b.appendChild(t);
      const c = document.createElement("span"); c.className = "fx-cap"; c.textContent = s.name; b.appendChild(c);
      host.appendChild(b);
    });
    host.addEventListener("click", async (e) => {
      const b = e.target.closest("[data-text-style]");
      if (!b) return;
      const s = Fx.TEXT_STYLES[Number(b.dataset.textStyle)], sel = selectedClip();
      if (sel && trackOfClip(sel)?.track_type === "text") {
        await flushInspectorDraft();
        const now = selectedClip();
        await updateClipRemote(now.id, { ...styleFields(s), ...withExtra(now, { txt: { ...s.txt } }) });
        return toast(`Đã đổi kiểu chữ sang "${s.name}".`);
      }
      if (!(await ensureActiveProject())) return;
      const text = await askText("Nội dung chữ:", "Nhập chữ của bạn");
      if (!text) return;
      try {
        pushUndoSnapshot();
        const clip = await insertStyledTextClip({ text, size: 26, color: s.color, stroke: s.stroke, strokeColor: s.strokeColor, fx: { txt: s.txt }, font: "Segoe UI, Arial, sans-serif", animation: "none", posY: -20, startTime: state.timelinePlayhead || 0, duration: 3 });
        await loadTimeline(state.activeProjectId, { keepSelection: true });
        selectClip(clip.id);
      } catch (error) { showError(error); }
    });
  }

  // ---------- record from the microphone ----------
  let recorder = null;
  async function record(button) {
    if (recorder) { recorder.stop(); return; }
    if (!state.activeProjectId && !(await ensureActiveProject())) return;
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { return toast("Không mở được micro. Kiểm tra micro đã cắm và đã cho phép app dùng micro."); }
    const startTime = Math.round((state.timelinePlayhead || 0) * 100) / 100, chunks = [], label = button.textContent;
    recorder = new MediaRecorder(stream);
    recorder.ondataavailable = (e) => chunks.push(e.data);
    recorder.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      recorder = null; button.textContent = label; button.classList.remove("primary");
      if (timelineIsPlaying) stopPreviewPlayback();
      const ctx = new AudioContext();
      try {
        const decoded = await ctx.decodeAudioData(await new Blob(chunks).arrayBuffer());
        const wav = await audioBufferToWavBlob(decoded), uploaded = await uploadOneFile(new File([wav], `thu-am-${Date.now()}.wav`, { type: "audio/wav" }));
        await loadAssets(state.activeProjectId);
        const asset = state.assets.find((a) => a.id === uploaded.asset.id) || uploaded.asset;
        const track = await findOrCreateTrack("voice", "Voice");
        await addAssetToTrackAtTime({ ...asset, duration: decoded.duration }, track.id, startTime);
      } catch (error) { showError(error); } finally { ctx.close(); }
    };
    recorder.start();
    button.textContent = "⏹ Đang thu, bấm để dừng"; button.classList.add("primary");
  }

  // ---------- media thumbnails ----------
  function mediaThumb(node, asset) {
    const pic = document.createElement("span"); pic.className = "media-pic";
    if (asset.type === "image") { const i = new Image(); i.loading = "lazy"; i.src = fileUrl(asset.file_path); i.alt = ""; pic.appendChild(i); }
    else if (asset.type === "video") { const v = document.createElement("video"); v.muted = true; v.preload = "none"; v.dataset.peek = ""; v.src = `${fileUrl(asset.proxy_path || asset.file_path)}#t=0.5`; pic.appendChild(v); peekVideos(pic); }
    else pic.textContent = asset.type === "audio" ? "🎵" : "📄";
    if (asset.duration) { const d = document.createElement("em"); d.textContent = formatTimecode(asset.duration).slice(0, 5); pic.appendChild(d); }
    node.prepend(pic);
  }

  function init() {
    buildInspector(); buildTabs(); buildTips(); buildTransitions(); buildTextStyles(); More.buildLibrary();
    const build = () => { buildLooks(); markActive(); };
    if (scene.complete) build(); else scene.addEventListener("load", build, { once: true });
    $one("#recordMicButton")?.addEventListener("click", (e) => record(e.currentTarget));
    $all(".lib-tab[data-lib-tab]").forEach((t) => t.addEventListener("click", markActive));
  }
  globalThis.EditPanels = { fillExtra, readExtra, showFor, syncTabs, markActive, mediaThumb, transitionTile, insertTransition };
  init();
})();
