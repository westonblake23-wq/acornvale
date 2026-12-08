/*!
 * Acornvale UI polish - window.AcornUI
 * No dependencies. Classic script or module; attaches window.AcornUI.
 * Pairs with ui-polish.css. Every helper is a safe no-op if its element is missing.
 *
 *   AcornUI.onSheetOpen(tab)        call at the end of activate(tab)
 *   AcornUI.onSheetClose(done?)     call INSTEAD of hiding in closeSheet(); hides after the slide-down
 *   AcornUI.sparkleItem(el)         acorn/leaf/star burst on an inventory tile
 *   AcornUI.popInItems(container?)  staggered pop-in of .item-tile children
 *   AcornUI.skillSlotFlash(el)      gold flash + ring on a .effect-pick slot
 *   AcornUI.pulseChatPeek()         pulse + glow the collapsed #chat-peek bubble
 *   AcornUI.animateChatLine(el, {mine})  slide in a new .chat-line
 */
(function (root) {
  "use strict";

  var doc = root.document;
  var TAB_ORDER = ["hero", "skills", "bag", "world", "social"];
  var CLOSE_FALLBACK_MS = 240; // matches --aui-close-ms

  var state = {
    sheetOpen: false,   // our view of open/closing (sheet has no .hidden while open or closing)
    closing: false,
    closeTimer: 0,
    closeWaiters: [],
    lastTab: null,
    bagTiles: [],       // tiles seen in the last bag render (to sparkle only new ones)
    bagSeeded: false,
    bagVisible: false,
  };

  function $(id) { return doc ? doc.getElementById(id) : null; }

  function reducedMotion() {
    try { return !!(root.matchMedia && root.matchMedia("(prefers-reduced-motion: reduce)").matches); }
    catch (e) { return false; }
  }

  function toEl(el, fallbackId) {
    if (typeof el === "string") return $(el.replace(/^#/, ""));
    if (el && el.nodeType === 1) return el;
    return fallbackId ? $(fallbackId) : null;
  }

  // Restart a CSS animation class on an element (remove, reflow, add).
  function restartClass(node, cls, done) {
    if (!node) return;
    node.classList.remove(cls);
    void node.offsetWidth;
    node.classList.add(cls);
    var finished = false;
    var finish = function (ev) {
      if (ev && ev.target !== node) return;
      if (finished) return;
      finished = true;
      node.classList.remove(cls);
      node.removeEventListener("animationend", finish);
      if (done) done();
    };
    node.addEventListener("animationend", finish);
    // safety net if animationend never fires (display:none, reduced motion)
    root.setTimeout(finish, 1500);
  }

  function cssMs(varName, fallback) {
    try {
      var v = root.getComputedStyle(doc.documentElement).getPropertyValue(varName).trim();
      if (!v) return fallback;
      if (/ms$/.test(v)) return parseFloat(v);
      if (/s$/.test(v)) return parseFloat(v) * 1000;
    } catch (e) {}
    return fallback;
  }

  /* ---------------------------------------------------------------- sheet */

  function dragOffset(card) {
    // app.js writes card.style.transform = `translateY(${dy}px)` while dragging
    var m = /translateY\(\s*(-?[\d.]+)px\s*\)/.exec((card && card.style.transform) || "");
    return m ? Math.max(0, parseFloat(m[1]) || 0) : 0;
  }

  function navTab() {
    var b = doc.querySelector("nav button.active");
    return b ? b.dataset.tab : null;
  }

  function setPanelDirection(tab, fromClosed) {
    var panels = $("panels");
    if (!panels) return;
    var dir = "up";
    if (!fromClosed && state.lastTab && tab && state.lastTab !== tab) {
      var a = TAB_ORDER.indexOf(state.lastTab);
      var b = TAB_ORDER.indexOf(tab);
      if (a >= 0 && b >= 0) dir = b > a ? "right" : "left";
    }
    panels.setAttribute("data-aui-dir", dir);
  }

  function popTitle() {
    var title = $("sheet-title");
    if (!title) return;
    var text = title.textContent;
    if (title.__auiText !== undefined && title.__auiText !== text) restartClass(title, "aui-title-pop");
    title.__auiText = text;
  }

  function finishClose() {
    var sheet = $("sheet");
    state.closing = false;
    state.sheetOpen = false;
    state.bagVisible = false;
    if (state.closeTimer) { root.clearTimeout(state.closeTimer); state.closeTimer = 0; }
    if (sheet) {
      sheet.classList.add("hidden");
      sheet.classList.remove("aui-closing");
      // clear the "continue from drag offset" state after it is hidden
      root.setTimeout(function () {
        if (sheet.classList.contains("hidden")) {
          sheet.classList.remove("aui-from-drag");
          sheet.style.removeProperty("--aui-drag-y");
        }
      }, 50);
    }
    for (var b of doc.querySelectorAll("nav button.active")) b.classList.remove("active");
    var waiters = state.closeWaiters.splice(0);
    for (var i = 0; i < waiters.length; i++) { try { waiters[i](); } catch (e) {} }
  }

  /**
   * Call at the end of activate(tab), after app.js has removed .hidden from #sheet.
   * - if a close animation was running, cancels it and the card slides back up from there
   * - sets the panel slide direction (left/right by tab order, up when opening)
   * - pops the title if it changed
   * - bag: pops in item tiles and arms sparkles for newly added items
   */
  function onSheetOpen(tab) {
    var sheet = $("sheet");
    if (!sheet) return;
    if (!tab) tab = navTab();
    var fromClosed = !state.sheetOpen || state.closing;

    if (state.closing) {
      // cancel the pending hide; the card reverses from wherever it is mid-slide
      state.closing = false;
      if (state.closeTimer) { root.clearTimeout(state.closeTimer); state.closeTimer = 0; }
      state.closeWaiters.length = 0;
    }
    sheet.classList.remove("hidden", "aui-from-drag", "aui-closing");
    sheet.style.removeProperty("--aui-drag-y");
    state.sheetOpen = true;

    setPanelDirection(tab, fromClosed);
    popTitle();

    var btn = tab ? doc.querySelector('nav button[data-tab="' + tab + '"]') : null;
    if (btn) restartClass(btn, "aui-bounce");

    if (tab === "bag") {
      state.bagVisible = true;
      popInItems($("bag-gear"));
      seedBag();
    } else {
      state.bagVisible = false;
    }
    state.lastTab = tab || state.lastTab;
  }

  /**
   * Close the sheet with its slide-down animation.
   * Replaces the body of closeSheet():  onSheetClose() hides #sheet itself once the
   * animation ends (transitionend, with a timeout fallback), clears the card's inline
   * transform and clears nav .active.
   * Pass a callback to run after it is hidden: onSheetClose(function () {...}).
   * Returns a Promise that resolves when hidden.
   */
  function onSheetClose(done) {
    var sheet = $("sheet");
    var card = $("sheet-card");
    return new Promise(function (resolve) {
      var settle = function () { if (typeof done === "function") { try { done(); } catch (e) {} } resolve(); };
      if (!sheet) { settle(); return; }
      if (sheet.classList.contains("hidden") && !state.closing) { state.sheetOpen = false; settle(); return; }
      if (state.closing) { state.closeWaiters.push(settle); return; }

      // Swipe release: app.js clears the inline transform right before calling closeSheet,
      // but if a drag offset is still inline, continue down from there.
      var dy = dragOffset(card);
      if (dy > 0) {
        sheet.style.setProperty("--aui-drag-y", dy + "px");
        sheet.classList.add("aui-from-drag");
      }

      if (reducedMotion()) {
        state.closing = true;
        finishClose();
        settle();
        return;
      }

      state.closing = true;
      state.closeWaiters.push(settle);
      sheet.classList.add("hidden");   // CSS slides the card down and fades the backdrop
      sheet.classList.add("aui-closing"); // keeps the backdrop catching taps until it's gone

      var ms = cssMs("--aui-close-ms", CLOSE_FALLBACK_MS);
      var ended = false;
      var onEnd = function (ev) {
        if (ev.target !== card || ev.propertyName !== "transform") return;
        if (ended) return;
        if (!state.closing) {   // re-opened mid-close: this end belongs to the slide back up
          ended = true;
          card.removeEventListener("transitionend", onEnd);
          return;
        }
        ended = true;
        card.removeEventListener("transitionend", onEnd);
        finishClose();
      };
      if (card) card.addEventListener("transitionend", onEnd);
      state.closeTimer = root.setTimeout(function () {
        if (ended || !state.closing) return;
        ended = true;
        if (card) card.removeEventListener("transitionend", onEnd);
        finishClose();
      }, ms + 80);
    });
  }

  /* ------------------------------------------------------------ inventory */

  function bagTiles(container) {
    var root_ = container || $("bag-gear");
    if (!root_) return [];
    return Array.prototype.slice.call(root_.querySelectorAll(".item-tile"));
  }

  function tileKey(tile) {
    return (tile.textContent || "").replace(/\s+/g, " ").trim();
  }

  function seedBag() {
    state.bagTiles = bagTiles().map(tileKey);
    state.bagSeeded = true;
  }

  /** Staggered pop-in for the .item-tile children of container (default #bag-gear). */
  function popInItems(container) {
    var box = toEl(container, "bag-gear");
    if (!box) return;
    if (reducedMotion()) return;
    var tiles = bagTiles(box);
    tiles.forEach(function (tile, i) { tile.style.setProperty("--aui-i", String(Math.min(i, 14))); });
    box.classList.remove("aui-pop");
    void box.offsetWidth;
    box.classList.add("aui-pop");
    var total = 380 + Math.min(tiles.length, 14) * 35 + 60;
    root.clearTimeout(box.__auiPopTimer);
    box.__auiPopTimer = root.setTimeout(function () {
      box.classList.remove("aui-pop");
      tiles.forEach(function (tile) { tile.style.removeProperty("--aui-i"); });
    }, total);
  }

  /**
   * Call at the END of renderBag(). renderBag rebuilds #bag-gear, so this compares
   * tile labels with the previous render and sparkles tiles that are new.
   * Only while the Inventory sheet is open (no bursts behind a closed sheet).
   * opts.force = true sparkles even if the bag is closed.
   */
  function onBagRender(opts) {
    var tiles = bagTiles();
    var keys = tiles.map(tileKey);
    var sparkled = [];
    var sheet = $("sheet");
    var bagPanel = $("panel-bag");
    var visible = state.sheetOpen && sheet && !sheet.classList.contains("hidden") && !state.closing
      && bagPanel && bagPanel.classList.contains("active");
    if (state.bagSeeded && (visible || (opts && opts.force))) {
      var before = state.bagTiles.slice();
      for (var i = 0; i < keys.length; i++) {
        var at = before.indexOf(keys[i]);
        if (at >= 0) before.splice(at, 1);        // matched an existing tile
        else if (keys[i] && !/^Empty\b/.test(keys[i])) { sparkleItem(tiles[i]); sparkled.push(tiles[i]); }
      }
    }
    state.bagTiles = keys;
    state.bagSeeded = true;
    return sparkled;
  }

  /* -------------------------------------------------------------- sparkle */



  function sparkleLayer() {
    var layer = doc.querySelector("body > .aui-sparkle-layer");
    if (!layer) {
      layer = doc.createElement("div");
      layer.className = "aui-sparkle-layer";
      layer.setAttribute("aria-hidden", "true");
      doc.body.appendChild(layer);
    }
    return layer;
  }

  /**
   * Acorn / leaf / star sparkle burst centred on el (an .item-tile or any element).
   * The burst is drawn on one small fixed <canvas> per burst on <body>, so the
   * sheet's scroll clipping never cuts it off and there are no per-particle DOM nodes.
   * opts: { count = 12, radius = ~0.95 x tile size, scale = 1 }
   */
  function sparkleItem(el, opts) {
    el = toEl(el);
    if (!el || !doc || reducedMotion()) return;
    opts = opts || {};
    var r = el.getBoundingClientRect();
    if (!r.width && !r.height) return;
    var cx = r.left + r.width / 2;
    var cy = r.top + r.height / 2;
    var count = Math.max(4, Math.min(18, opts.count || 12));
    var radius = opts.radius || Math.max(48, Math.min(r.width, r.height) * 0.95);
    var scale = opts.scale || 1;
    var dpr = Math.min(2, root.devicePixelRatio || 1);
    var pad = radius + 40 * scale;
    var size = Math.ceil(pad * 2);

    var cv = doc.createElement("canvas");
    cv.className = "aui-sparkle-canvas";
    cv.width = size * dpr;
    cv.height = size * dpr;
    cv.style.cssText = "position:absolute;left:" + (cx - pad) + "px;top:" + (cy - pad) + "px;width:" + size + "px;height:" + size + "px;pointer-events:none;";
    sparkleLayer().appendChild(cv);
    var ctx = cv.getContext("2d");
    ctx.scale(dpr, dpr);

    var parts = [];
    var base = Math.random() * Math.PI * 2;
    for (var i = 0; i < count; i++) {
      var ang = base + (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.45;
      parts.push({
        kind: i % 4,                                   // 0 star, 1 leaf, 2 acorn, 3 leaf red
        ang: ang,
        dist: radius * (0.7 + Math.random() * 0.45),
        size: (15 + Math.random() * 8) * scale,
        spin: (Math.random() < 0.5 ? -1 : 1) * (2.5 + Math.random() * 4),
        rot0: Math.random() * Math.PI * 2,
        delay: Math.random() * 60,
        dur: 620 + Math.random() * 260,
      });
    }
    var t0 = performance.now();
    var maxT = 0;
    parts.forEach(function (p) { maxT = Math.max(maxT, p.delay + p.dur); });

    function easeOut(t) { return 1 - Math.pow(1 - t, 3); }

    function frame(now) {
      var t = now - t0;
      ctx.clearRect(0, 0, size, size);
      // centre flash: 4-point star burst that pops and fades
      var ft = Math.min(1, t / 380);
      if (ft < 1) {
        var fs = (0.3 + 1.1 * easeOut(Math.min(1, ft / 0.3))) * (1 - 0.35 * Math.max(0, (ft - 0.3) / 0.7));
        ctx.save();
        ctx.globalAlpha = ft < 0.25 ? ft / 0.25 : 1 - (ft - 0.25) / 0.75;
        ctx.translate(pad, pad);
        ctx.scale(fs * scale, fs * scale);
        ctx.rotate(ft * 0.4);
        drawStar(ctx, 26, "#fff6d6", "#ffd56a");
        ctx.restore();
      }
      // expanding ring
      var rt = Math.min(1, t / 460);
      if (rt < 1) {
        ctx.save();
        ctx.globalAlpha = (1 - rt) * 0.8;
        ctx.strokeStyle = "#ffd56a";
        ctx.lineWidth = 3 * (1 - rt) + 0.5;
        ctx.beginPath();
        ctx.arc(pad, pad, (10 + radius * 0.75 * easeOut(rt)) * scale, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      for (var k = 0; k < parts.length; k++) {
        var p = parts[k];
        var u = (t - p.delay) / p.dur;
        if (u <= 0 || u >= 1) continue;
        var e = easeOut(u);
        var x = pad + Math.cos(p.ang) * p.dist * e;
        var y = pad + Math.sin(p.ang) * p.dist * e + 22 * u * u;   // slight gravity
        var sc = u < 0.25 ? 0.3 + (u / 0.25) * 0.9 : 1.2 - ((u - 0.25) / 0.75) * 0.75;
        var alpha = u < 0.15 ? u / 0.15 : u > 0.65 ? 1 - (u - 0.65) / 0.35 : 1;
        ctx.save();
        ctx.globalAlpha = Math.max(0, alpha);
        ctx.translate(x, y);
        ctx.rotate(p.rot0 + p.spin * u);
        ctx.scale((p.size / 20) * sc, (p.size / 20) * sc);
        if (p.kind === 0) drawStar(ctx, 10, "#fff6d6", "#e2a325");
        else if (p.kind === 1) drawLeaf(ctx, "#e8913a", "#7a2e14");
        else if (p.kind === 2) drawAcorn(ctx);
        else drawLeaf(ctx, "#d4482f", "#6e1d12");
        ctx.restore();
      }
      if (t < maxT + 40) root.requestAnimationFrame(frame);
      else cv.remove();
    }
    root.requestAnimationFrame(frame);
    root.setTimeout(function () { if (cv.parentNode) cv.remove(); }, maxT + 600);

    restartClass(el, "aui-sparkled");
  }

  // Tiny vector doodles with dark ink outlines, centred on (0,0), ~20px box.
  function ink(ctx) { ctx.strokeStyle = "#121820"; ctx.lineWidth = 1.6; ctx.lineJoin = "round"; ctx.lineCap = "round"; }
  function drawStar(ctx, R, fill, stroke) {
    ctx.beginPath();
    for (var i = 0; i < 8; i++) {
      var a = -Math.PI / 2 + (i * Math.PI) / 4;
      var rr = i % 2 === 0 ? R : R * 0.36;
      ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fillStyle = fill; ctx.fill();
    ctx.strokeStyle = stroke; ctx.lineWidth = 1.4; ctx.lineJoin = "round"; ctx.stroke();
  }
  function drawLeaf(ctx, fill, vein) {
    ctx.beginPath();
    ctx.moveTo(0, 10);
    ctx.bezierCurveTo(-2, 4, -9, 3, -8, -4);
    ctx.bezierCurveTo(-7, -9, -3, -10, 0, -10);
    ctx.bezierCurveTo(3, -10, 7, -9, 8, -4);
    ctx.bezierCurveTo(9, 3, 2, 4, 0, 10);
    ctx.closePath();
    ctx.fillStyle = fill; ctx.fill();
    ink(ctx); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, 9); ctx.lineTo(0, -8);
    ctx.moveTo(0, -2); ctx.lineTo(-4, -5);
    ctx.moveTo(0, 1); ctx.lineTo(4, -3);
    ctx.strokeStyle = vein; ctx.lineWidth = 1.1; ctx.stroke();
  }
  function drawAcorn(ctx) {
    ctx.beginPath();
    ctx.moveTo(-6, -2);
    ctx.bezierCurveTo(-6, 6, -2, 9, 0, 10);
    ctx.bezierCurveTo(2, 9, 6, 6, 6, -2);
    ctx.closePath();
    ctx.fillStyle = "#c98a4b"; ctx.fill();
    ink(ctx); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-7.5, -2);
    ctx.bezierCurveTo(-7.5, -8, 7.5, -8, 7.5, -2);
    ctx.bezierCurveTo(4, -3.8, -4, -3.8, -7.5, -2);
    ctx.closePath();
    ctx.fillStyle = "#6b4226"; ctx.fill();
    ink(ctx); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, -7.5); ctx.lineTo(0, -10.5);
    ctx.lineWidth = 1.8; ctx.stroke();
  }

  /* --------------------------------------------------------------- skills */

  /** Gold flash + expanding ring on a skill slot (.effect-pick) or any element. */
  function skillSlotFlash(el) {
    el = toEl(el);
    if (!el) return;
    restartClass(el, "aui-slot-flash");
  }

  /* ----------------------------------------------------------------- chat */

  /** Pulse + glow the collapsed #chat-peek bubble (call when a new chat message arrives). */
  function pulseChatPeek(el) {
    var peek = toEl(el, "chat-peek");
    if (!peek) return;
    restartClass(peek, "aui-peek-pulse");
  }

  /**
   * Slide in a new .chat-line. opts.mine = true slides from the right (your own message).
   * Don't call it for chat history rows.
   */
  function animateChatLine(el, opts) {
    el = toEl(el);
    if (!el) return;
    if (opts && opts.mine) el.classList.add("aui-mine");
    restartClass(el, "aui-chat-in", function () { el.classList.remove("aui-mine"); });
  }

  var api = {
    version: "1.0.0",
    onSheetOpen: onSheetOpen,
    onSheetClose: onSheetClose,
    sparkleItem: sparkleItem,
    popInItems: popInItems,
    onBagRender: onBagRender,
    skillSlotFlash: skillSlotFlash,
    pulseChatPeek: pulseChatPeek,
    animateChatLine: animateChatLine,
    isClosing: function () { return state.closing; },
    reducedMotion: reducedMotion,
  };
  root.AcornUI = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
