/*!
 * Acornvale UI polish - window.AcornUI
 * No dependencies. Classic script or module; attaches window.AcornUI.
 * Pairs with ui-polish.css. Every helper is a safe no-op if its element is missing.
 * v1.5.0: lacquer skin (black lacquer, ink borders, crimson + gold cel trim) lives in ui-polish.css
 *         section 10. JS API and events unchanged; only the version string moved.
 *
 *   AcornUI.onSheetOpen(tab)        call at the end of activate(tab)
 *   AcornUI.onSheetClose(done?)     call INSTEAD of hiding in closeSheet(); hides after the slide-down
 *   AcornUI.sparkleItem(el)         acorn/leaf/star burst on an inventory tile
 *   AcornUI.popInItems(container?)  staggered pop-in of .item-tile children
 *   AcornUI.skillSlotFlash(el)      gold flash + ring on a .effect-pick slot
 *   AcornUI.pulseChatPeek()         pulse + glow the collapsed #chat-peek bubble
 *   AcornUI.animateChatLine(el, {mine})  slide in a new .chat-line
 *   AcornUI.skillReadyPop(slotOrButton)  one-shot ready pop on a skill-bar button (0-2, "#btn-skill-1" or the element)
 *   AcornUI.wireSkillReadyGlow(opts?)    auto-wire ready pop to acorn:skill-ready + .ready class (called on load)
 *   AcornUI.unwireSkillReadyGlow()       undo the auto-wire
 *   AcornUI.coinBurst({count, gold, source, from})  coin burst + "+gold" pop for auto-sell ("auto" | "button")
 *   AcornUI.wireCoinBurst()             auto-wire coin burst to window "acorn:auto-sold" (called on load)
 *   AcornUI.unwireCoinBurst()           undo the auto-wire
 *   AcornUI.isCoinBurstWired()          true while the coin burst listens for "acorn:auto-sold"
 *   AcornUI.wireSkillIcons(opts?)       (v1.4) frame + load /img/skills/<id>.png for each #btn-skill-N (called on load)
 *   AcornUI.refreshSkillIcons({retry?}) re-read the slots now; retry:true re-probes PNGs that 404'd
 *   AcornUI.unwireSkillIcons()          undo it
 *   AcornUI.SKILL_GLOW / SKILL_RIM      skillId -> '#hex' glow / rim color tables (editable);  skillGlow(id), skillIconUrl(id)
 */
(function (root) {
  "use strict";

  var doc = root.document;
  // Panel order for the left/right slide. v20 HUD: the dock is a single Menu button and the
  // sheet opens on the Menu grid (panel-menu); Friends is a new panel.
  var TAB_ORDER = ["menu", "hero", "skills", "bag", "world", "social", "friends"];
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
    var b = doc.querySelector("nav button.active") || doc.querySelector(".menu-grid button[data-tab].active");
    return b ? b.dataset.tab : null;
  }

  function tabSelector(tab) {
    var safe = String(tab).replace(/["\\]/g, "");
    return 'nav button[data-tab="' + safe + '"], .menu-grid button[data-tab="' + safe + '"]';
  }

  function isShown(el) {
    if (!el) return false;
    var r = el.getBoundingClientRect();
    if (!r.width || !r.height) return false;
    var p = el.closest("#sheet");
    if (p && p.classList.contains("hidden")) return false;
    return true;
  }

  /**
   * The tab button the player can actually see for `tab`: a Menu-grid tile inside the open
   * sheet wins over the dock. In the v20 HUD the dock's Menu button sits under the sheet
   * (sheet z-index 8 > nav 4), so bouncing it there would be invisible.
   */
  function visibleTabButton(tab) {
    if (!tab) return null;
    var list = doc.querySelectorAll(tabSelector(tab));
    var fallback = null;
    for (var i = 0; i < list.length; i++) {
      var el = list[i];
      if (!isShown(el)) continue;
      if (el.closest(".menu-grid")) return el;
      if (!fallback) fallback = el;
    }
    return fallback;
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
    for (var b of doc.querySelectorAll("nav button.active, .menu-grid button.active")) b.classList.remove("active");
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

    var btn = visibleTabButton(tab);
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


  /* ------------------------------------------------- skill bar ready-glow */

  var READY_DEDUPE_MS = 250;   // event + .ready class for the same moment -> one pop
  var readyGlow = { wired: false, observer: null, onEvent: null, lastPop: typeof WeakMap === "function" ? new WeakMap() : null };

  function skillButtonFor(slotOrButton) {
    if (slotOrButton == null) return null;
    if (typeof slotOrButton === "number") return $("btn-skill-" + slotOrButton);
    if (typeof slotOrButton === "string") {
      var t = slotOrButton.trim();
      if (/^[0-2]$/.test(t)) return $("btn-skill-" + t);
      if (t.charAt(0) === "#") return $(t.slice(1));
      try { return doc.querySelector(t); } catch (e) { return null; }
    }
    if (slotOrButton.nodeType === 1) return slotOrButton;
    return null;
  }

  function readyLayer() {
    var layer = doc.querySelector("body > .aui-ready-layer");
    if (!layer) {
      layer = doc.createElement("div");
      layer.className = "aui-ready-layer";
      layer.setAttribute("aria-hidden", "true");
      doc.body.appendChild(layer);
    }
    return layer;
  }

  /**
   * One-shot "ready pop" when a skill comes off cooldown: scale bounce on the button,
   * plus a ring flash and 4 sparkles on a small <body> overlay (so overflow:hidden on
   * .skill-btn / #controls never clips it). ~350ms bounce/ring, sparkles fade by ~600ms.
   * slotOrButton: 0-2, "0"-"2", "#btn-skill-N", a selector, or the button element.
   * Returns true if a pop played. Under reduced motion it plays nothing (static glow only).
   * Calling it twice within 250ms for the same button plays it once.
   */
  function skillReadyPop(slotOrButton, opts) {
    var btn = skillButtonFor(slotOrButton);
    if (!btn || !doc) return false;
    var now = (root.performance && performance.now) ? performance.now() : Date.now();
    var force = !!(opts && opts.force);
    if (!force && readyGlow.lastPop) {
      var last = readyGlow.lastPop.get(btn);
      if (last != null && now - last < READY_DEDUPE_MS) return false;
    }
    if (readyGlow.lastPop) readyGlow.lastPop.set(btn, now);
    if (reducedMotion()) return false;

    restartClass(btn, "aui-ready-pop");

    var r = btn.getBoundingClientRect();
    if (!r.width || !r.height) return true;
    // the overlay is position:fixed; if an ancestor ever became the fixed containing block
    // (transform/filter), offset by its rect. Normally this is 0,0.
    var layer = readyLayer();
    var lr = layer.getBoundingClientRect();
    var burst = doc.createElement("span");
    burst.className = "aui-ready-burst";
    burst.style.cssText = "left:" + (r.left - lr.left) + "px;top:" + (r.top - lr.top) + "px;width:" + r.width + "px;height:" + r.height + "px;";
    var reach = Math.max(r.width, r.height);
    var sparks = [
      { c: "s1", x: -0.62, y: -0.78, d: 0 },
      { c: "s2", x: 0.78, y: -0.55, d: 40 },
      { c: "s3", x: 0.66, y: 0.62, d: 80 },
      { c: "s4", x: -0.74, y: 0.5, d: 60 },
    ];
    var html = '<i class="aui-ready-flash"></i><i class="aui-ready-ring"></i>';
    for (var i = 0; i < sparks.length; i++) {
      var sp = sparks[i];
      html += '<i class="aui-ready-spark ' + sp.c + '" style="--sx:' + (sp.x * reach).toFixed(1) + 'px;--sy:' + (sp.y * reach).toFixed(1) + 'px;--sd:' + sp.d + 'ms"></i>';
    }
    burst.innerHTML = html;
    layer.appendChild(burst);
    root.setTimeout(function () { if (burst.parentNode) burst.parentNode.removeChild(burst); }, 800);
    return true;
  }

  function onSkillReadyEvent(ev) {
    var d = (ev && ev.detail) || {};
    var btn = d.button && d.button.nodeType === 1 ? d.button : null;
    if (!btn && d.slot != null) btn = $("btn-skill-" + d.slot);
    if (btn) skillReadyPop(btn);
  }

  /**
   * Auto-wire the ready pop. Idempotent: calling it again does nothing.
   *  - listens for window "acorn:skill-ready" ({ detail: { slot, skillId, button } })
   *  - MutationObserver fallback: pops when .ready is ADDED to a .skill-btn
   *    (buttons already .ready when wiring starts don't pop)
   *  - both firing for the same button within 250ms = one pop
   * opts: { observeRoot?: Element }  default: the buttons' parent (.skill-row) or <body>
   */
  function wireSkillReadyGlow(opts) {
    if (!doc || readyGlow.wired) return false;
    readyGlow.wired = true;
    opts = opts || {};
    readyGlow.onEvent = onSkillReadyEvent;
    root.addEventListener("acorn:skill-ready", readyGlow.onEvent);

    if (typeof root.MutationObserver === "function") {
      var first = doc.querySelector(".skill-btn");
      var target = opts.observeRoot || (first && first.parentNode && first.parentNode.nodeType === 1 ? first.parentNode : null) || doc.body || doc.documentElement;
      readyGlow.observer = new root.MutationObserver(function (records) {
        for (var i = 0; i < records.length; i++) {
          var rec = records[i];
          var el = rec.target;
          if (!el || el.nodeType !== 1 || !el.classList || !el.classList.contains("skill-btn")) continue;
          var had = /(^|\s)ready(\s|$)/.test(rec.oldValue || "");
          if (!had && el.classList.contains("ready")) skillReadyPop(el);
        }
      });
      readyGlow.observer.observe(target, { attributes: true, attributeFilter: ["class"], attributeOldValue: true, subtree: true });
    }
    return true;
  }

  function unwireSkillReadyGlow() {
    if (!readyGlow.wired) return false;
    readyGlow.wired = false;
    if (readyGlow.onEvent) root.removeEventListener("acorn:skill-ready", readyGlow.onEvent);
    if (readyGlow.observer) readyGlow.observer.disconnect();
    readyGlow.onEvent = null;
    readyGlow.observer = null;
    return true;
  }


  /* ------------------------------------------------------- coin burst */

  var COIN_MERGE_MS = 1500;     // auto sales within this window merge into one pop
  var COIN_MAX = 28;            // hard cap on coins alive at once (all bursts together)
  var COIN_BUTTON_MAX = 16;     // coins in one button burst
  var COIN_AUTO_MAX = 4;        // coins in one auto pop
  var GOLD_TARGET_SELECTORS = ["#gold"];
  var SELL_BUTTON_SELECTORS = [".sell-bar button:not(.autosell-toggle)", "#btn-sell-lower", "[data-sell-lower]"];
  var coinFx = {
    wired: false,
    onEvent: null,
    live: 0,               // coins currently in the DOM
    pending: null,         // merged auto batch waiting for its pop { count, gold, timer }
    lastAutoPop: -1e9,
    autoToast: null,       // visible auto toast { el, amount, count, gold, until }
  };

  function nowMs() { return (root.performance && performance.now) ? performance.now() : Date.now(); }

  function fmtNum(n) {
    n = Math.round(Number(n) || 0);
    try { return n.toLocaleString("en-US"); } catch (e) { return String(n); }
  }

  function visibleRect(el) {
    if (!el || el.nodeType !== 1) return null;
    if (el.closest && el.closest(".hidden")) return null;
    var r = el.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    var cs = root.getComputedStyle(el);
    if (cs.visibility === "hidden" || cs.display === "none") return null;
    return r;
  }

  function coinLayer() {
    var layer = doc.querySelector("body > .aui-coin-layer");
    if (!layer) {
      layer = doc.createElement("div");
      layer.className = "aui-coin-layer";
      layer.setAttribute("aria-hidden", "true");
      doc.body.appendChild(layer);
    }
    var lr = layer.getBoundingClientRect();
    layer.__ox = lr.left;
    layer.__oy = lr.top;
    return layer;
  }

  function goldTargetRect() {
    for (var i = 0; i < GOLD_TARGET_SELECTORS.length; i++) {
      var r = visibleRect(doc.querySelector(GOLD_TARGET_SELECTORS[i]));
      if (r) return r;
    }
    return null;   // caller falls back to the top-right of the screen
  }

  function resolveFrom(from) {
    if (!from) return null;
    if (typeof from === "string") { try { return doc.querySelector(from); } catch (e) { return null; } }
    return from.nodeType === 1 ? from : null;
  }

  function coinSourceRect(source, from) {
    var r = visibleRect(resolveFrom(from));
    if (r) return r;
    if (source === "button") {
      for (var i = 0; i < SELL_BUTTON_SELECTORS.length; i++) {
        r = visibleRect(doc.querySelector(SELL_BUTTON_SELECTORS[i]));
        if (r) return r;
      }
    }
    var bag = $("panel-bag");
    r = visibleRect(bag);
    if (r) return r;
    r = visibleRect($("bag-gear"));
    if (r) return r;
    return null;
  }

  function removeLater(node, ms) {
    root.setTimeout(function () { if (node.parentNode) node.parentNode.removeChild(node); }, ms);
  }

  function spawnCoins(layer, sx, sy, tx, ty, n, small) {
    n = Math.max(0, Math.min(n, COIN_MAX - coinFx.live));
    for (var i = 0; i < n; i++) {
      var c = doc.createElement("span");
      c.className = "aui-coin" + (small ? " sm" : "");
      var ang = -Math.PI / 2 + (Math.random() - 0.5) * (small ? 1.2 : 2.4);
      var spread = small ? 14 + Math.random() * 18 : 30 + Math.random() * 70;
      var px = Math.cos(ang) * spread;
      var py = Math.sin(ang) * spread - (small ? 6 : 10);
      // a slight sideways arc on the way up
      var qx = px + (tx - sx - px) * 0.25 + (Math.random() - 0.5) * (small ? 16 : 60);
      var qy = py + (ty - sy - py) * 0.3;
      var dur = small ? 650 + Math.random() * 150 : 800 + Math.random() * 300;
      var dly = i * (small ? 50 : 45) + Math.random() * 30;
      c.style.cssText = "left:" + (sx - layer.__ox) + "px;top:" + (sy - layer.__oy) + "px;" +
        "--px:" + px.toFixed(1) + "px;--py:" + py.toFixed(1) + "px;" +
        "--qx:" + qx.toFixed(1) + "px;--qy:" + qy.toFixed(1) + "px;" +
        "--tx:" + (tx - sx).toFixed(1) + "px;--ty:" + (ty - sy).toFixed(1) + "px;" +
        "--dur:" + Math.round(dur) + "ms;--dly:" + Math.round(dly) + "ms;" +
        "--spin:" + Math.round(500 + Math.random() * 400) + "ms;";
      c.appendChild(doc.createElement("i"));
      layer.appendChild(c);
      coinFx.live++;
      (function (node, total) {
        var done = false;
        var finish = function () {
          if (done) return;
          done = true;
          if (node.parentNode) node.parentNode.removeChild(node);
          coinFx.live = Math.max(0, coinFx.live - 1);
        };
        node.addEventListener("animationend", function (ev) { if (ev.target === node) finish(); });
        root.setTimeout(finish, total + 400);
      })(c, dur + dly);
    }
    return n;
  }

  function landRing(layer, tx, ty, delay) {
    root.setTimeout(function () {
      var ring = doc.createElement("span");
      ring.className = "aui-coin-land";
      ring.style.cssText = "left:" + (tx - layer.__ox) + "px;top:" + (ty - layer.__oy) + "px;";
      layer.appendChild(ring);
      removeLater(ring, 600);
      var gold = doc.querySelector(GOLD_TARGET_SELECTORS[0]);
      if (gold && visibleRect(gold)) restartClass(gold, "aui-gold-bump");
    }, delay);
  }

  function countUp(node, fromVal, toVal, ms, suffix) {
    if (reducedMotion() || !root.requestAnimationFrame || ms <= 0) {
      node.textContent = "+" + fmtNum(toVal) + suffix;
      return;
    }
    var t0 = nowMs();
    var step = function () {
      var u = Math.min(1, (nowMs() - t0) / ms);
      var e = 1 - Math.pow(1 - u, 3);
      node.textContent = "+" + fmtNum(fromVal + (toVal - fromVal) * e) + suffix;
      if (u < 1 && node.parentNode) root.requestAnimationFrame(step);
    };
    root.requestAnimationFrame(step);
  }

  function soldText(count) {
    return "Sold " + fmtNum(count) + (count === 1 ? " item" : " items");
  }

  function placeToast(toast, layer, gx, gy, gr) {
    // right-aligned just under the gold display (or top-right fallback). Anchored by `right`
    // so the count-up text can grow without running off the screen edge.
    var top = gr ? gr.bottom + 6 : 44;
    var vw = root.innerWidth || doc.documentElement.clientWidth || 390;
    var anchorRight = gr ? Math.min(vw - 8, gr.right) : vw - 12;
    anchorRight = Math.max(anchorRight, 80);
    toast.style.left = "auto";
    toast.style.right = ((layer.__ox + layer.getBoundingClientRect().width) - anchorRight) + "px";
    toast.style.top = (top - layer.__oy) + "px";
  }

  /**
   * Coin burst for auto-sell.
   * opts: { count, gold, source: "auto" | "button", from?: element | selector }
   *  - "button": bigger burst from `from` / the sell button / the Bag panel, coins fly to #gold,
   *              "+1,234 gold" count-up + "Sold N items".
   *  - "auto":   a few small coins + a small "+gold" toast near #gold. Auto calls within ~1.5s
   *              merge into one pop with summed count and gold.
   * Reduced motion: text toast only, no coins.
   * Returns true if a pop played now (false if an auto batch was queued to merge).
   */
  function coinBurst(opts) {
    opts = opts || {};
    if (!doc) return false;
    var source = opts.source === "auto" ? "auto" : "button";
    var count = Math.max(0, Math.round(Number(opts.count) || 0));
    var gold = Math.max(0, Number(opts.gold) || 0);
    if (!count && !gold) return false;

    if (source === "auto" && !opts.__merged) {
      var t = nowMs();
      if (coinFx.pending) {                       // already waiting: just add to the batch
        coinFx.pending.count += count;
        coinFx.pending.gold += gold;
        return false;
      }
      var since = t - coinFx.lastAutoPop;
      if (since < COIN_MERGE_MS) {                // inside the window: merge, pop when it ends
        coinFx.pending = { count: count, gold: gold, timer: 0 };
        coinFx.pending.timer = root.setTimeout(flushAutoCoins, COIN_MERGE_MS - since);
        return false;
      }
    }
    playCoinBurst(source, count, gold, opts.from);
    return true;
  }

  function flushAutoCoins() {
    var p = coinFx.pending;
    coinFx.pending = null;
    if (p) playCoinBurst("auto", p.count, p.gold);
  }

  function playCoinBurst(source, count, gold, from) {
    var layer = coinLayer();
    var gr = goldTargetRect();
    var vw = root.innerWidth || doc.documentElement.clientWidth || 390;
    var gx = gr ? (gr.left + gr.right) / 2 : vw - 36;
    var gy = gr ? (gr.top + gr.bottom) / 2 : 32;
    var reduced = reducedMotion();
    var isAuto = source === "auto";

    if (isAuto) coinFx.lastAutoPop = nowMs();

    // origin
    var sx, sy;
    if (isAuto) {
      sx = gx - 26; sy = gy + 34;                 // just under/left of the gold display
    } else {
      var sr = coinSourceRect(source, from);
      if (sr) {
        sx = (sr.left + sr.right) / 2;
        sy = sr.top + Math.min(sr.height / 2, 120);  // upper part of a tall bag panel
      } else {
        sx = vw / 2;
        sy = (root.innerHeight || 844) * 0.72;
      }
    }

    if (!reduced) {
      var n = isAuto ? Math.min(COIN_AUTO_MAX, Math.max(2, count || 2)) : Math.min(COIN_BUTTON_MAX, 8 + Math.max(0, count) * 2);
      var made = spawnCoins(layer, sx, sy, gx, gy, n, isAuto);
      if (made) landRing(layer, gx, gy, isAuto ? 620 : 820);
    }

    // toast (every auto pop is its own batch, so it gets its own fresh toast)
    var prevAuto = coinFx.autoToast;
    if (isAuto && prevAuto && prevAuto.el.parentNode) {
      prevAuto.el.parentNode.removeChild(prevAuto.el);
      coinFx.autoToast = null;
    }

    var toast = doc.createElement("div");
    toast.className = "aui-coin-toast " + (isAuto ? "auto" : "button");
    var amount = doc.createElement("b");
    amount.className = "aui-coin-amount";
    toast.appendChild(amount);
    var sold = null;
    if (!isAuto && count) {
      sold = doc.createElement("span");
      sold.className = "aui-coin-sold";
      sold.textContent = soldText(count);
      toast.appendChild(sold);
    }
    layer.appendChild(toast);
    placeToast(toast, layer, gx, gy, gr);
    countUp(amount, 0, gold, isAuto ? 400 : 800, " gold");

    if (isAuto) {
      coinFx.autoToast = { el: toast, amount: amount, count: count, gold: gold, until: nowMs() + 1700 };
    }
    scheduleToastRemoval(toast, isAuto, 1700);
  }

  function clearToastTimers(el) {
    if (el.__auiRemove) { root.clearTimeout(el.__auiRemove); el.__auiRemove = 0; }
  }

  // Remove a toast after `ms`. An auto toast that got merged re-schedules, so check its own deadline.
  function scheduleToastRemoval(el, isAuto, ms) {
    clearToastTimers(el);
    el.__auiRemove = root.setTimeout(function () {
      el.__auiRemove = 0;
      if (isAuto && coinFx.autoToast && coinFx.autoToast.el === el) {
        var left = coinFx.autoToast.until - nowMs();
        if (left > 30) { scheduleToastRemoval(el, true, left); return; }
        coinFx.autoToast = null;
      }
      if (el.parentNode) el.parentNode.removeChild(el);
    }, ms + 60);
  }

  function onAutoSoldEvent(ev) {
    var d = (ev && ev.detail) || {};
    coinBurst({ count: d.count, gold: d.gold, source: d.source, from: d.from });
  }

  /** Listen for window "acorn:auto-sold" ({ detail: { count, gold, source } }). Idempotent. */
  function wireCoinBurst() {
    if (coinFx.wired) return false;
    coinFx.wired = true;
    coinFx.onEvent = onAutoSoldEvent;
    root.addEventListener("acorn:auto-sold", coinFx.onEvent);
    return true;
  }

  function unwireCoinBurst() {
    if (!coinFx.wired) return false;
    coinFx.wired = false;
    if (coinFx.onEvent) root.removeEventListener("acorn:auto-sold", coinFx.onEvent);
    coinFx.onEvent = null;
    if (coinFx.pending) { root.clearTimeout(coinFx.pending.timer); coinFx.pending = null; }
    return true;
  }

  /* ------------------------------------------------------- skill icons: frame layer (v1.4.0)
   * The picture itself is Art's /img/skills/<skillId>.png (128x128, transparent). This layer only:
   *  - works out which skill is in each #btn-skill-N,
   *  - gives that button a class/element-colored glow + rim + dark backing (.ap-framed),
   *  - loads the PNG if it exists and shows it above the old glyph (.ap-has-art; the glyph is only hidden, never removed),
   *  - keeps the ready glow / shimmer / cooldown sweep layered above the picture.
   * No PNG (404) or unknown id = DEV's starter icon / glyph is left alone. */
  var SKILL_DEFS = [
    // id, name, class, glow (mid), rim (outer)   colors = hero-anim.js skill palettes
    ["crescent",   "Crescent Slash",      "Warrior", "#ffc04d", "#ff5a1f"],
    ["whirlwind",  "Autumn Whirlwind",    "Warrior", "#ff9a3c", "#c8401c"],
    ["quake",      "Acorn Quake",         "Warrior", "#e8b05a", "#9a4b1f"],
    ["uppercut",   "Ember Uppercut",      "Warrior", "#ffb02e", "#ff4a1a"],
    ["aegis",      "Acorn Aegis",         "Warrior", "#ffd35a", "#c98a1e"],
    ["bloom",      "Arcane Bloom",        "Mage",    "#b98cff", "#3fc8ff"],
    ["meteor",     "Acorn Meteor",        "Mage",    "#ff9a3c", "#ff4a1f"],
    ["spirits",    "Leaf Spirit Barrage", "Mage",    "#8dff7a", "#1fc48a"],
    ["frost",      "Frostleaf Bloom",     "Mage",    "#9fe8ff", "#3a8bff"],
    ["vortex",     "Gravity Vortex",      "Mage",    "#d05bff", "#5a1fb0"],
    ["gale",       "Piercing Gale",       "Archer",  "#6df0a4", "#14b8ff"],
    ["rain",       "Autumn Arrow Rain",   "Archer",  "#ffcf6b", "#ff7a1f"],
    ["pierce",     "Spirit Piercer",      "Archer",  "#4dffd2", "#1a8cff"],
    ["ricochet",   "Maple Ricochet",      "Archer",  "#e8ff5a", "#6ac91f"],
    ["thornvines", "Thornbind Trap",      "Archer",  "#7ed957", "#2a8a3a"],
    ["flurry",     "Shadow Flurry",       "Thief",   "#ff5fa8", "#7a5cff"],
    ["shadowstep", "Shadow Step",         "Thief",   "#a77bff", "#4a1fb0"],
    ["kunai",      "Whirling Kunai",      "Thief",   "#ff5fa8", "#ff2f6a"],
    ["smokebomb",  "Venom Smoke Bomb",    "Thief",   "#8be04a", "#2f8a2a"],
    ["chaindash",  "Chain Shadow Dash",   "Thief",   "#ff3d6e", "#5a0f3a"]
  ];
  var SKILL_GLOW = {};   // skillId -> '#hex' glow color (public, extend it for new skills)
  var SKILL_RIM = {};    // skillId -> '#hex' darker rim/edge color
  var SKILL_BY_NAME = {};
  (function () {
    for (var i = 0; i < SKILL_DEFS.length; i++) {
      var d = SKILL_DEFS[i];
      SKILL_GLOW[d[0]] = d[3]; SKILL_RIM[d[0]] = d[4]; SKILL_BY_NAME[d[1].toLowerCase()] = d[0];
    }
  })();
  var DEFAULT_GLOW = "#ffd56a", DEFAULT_RIM = "#b8791a";

  var skillIcons = {
    wired: false, observer: null, onEvent: null, fxObserver: null, scheduled: false,
    opts: { base: "/img/skills/", ext: ".png", version: "", art: "auto", available: [], low: "auto" },
    status: {},                 // id -> "ok" | "missing" | "pending"
    waiters: {},                // id -> [callbacks] while pending
    lastEv: [null, null, null]  // per slot: { id, label } from acorn:skill-ready
  };

  function hexRgb(hex) {
    var m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(hex || ""));
    if (!m) return "255,213,106";
    var h = m[1]; if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    return parseInt(h.slice(0, 2), 16) + "," + parseInt(h.slice(2, 4), 16) + "," + parseInt(h.slice(4, 6), 16);
  }
  function skillIconUrl(id) {
    var o = skillIcons.opts;
    var path = o.base + id + o.ext;
    if (typeof root.assetUrl === "function") return root.assetUrl(path);
    return path + (o.version ? "?v=" + encodeURIComponent(o.version) : "");
  }
  function skillGlow(id) { return SKILL_GLOW[id] || DEFAULT_GLOW; }

  function skillSlotButtons() {
    var out = [];
    for (var i = 0; i < 3; i++) { var b = $("btn-skill-" + i); if (b) out.push(b); }
    return out;
  }
  function slotIndex(btn) { var m = /btn-skill-(\d)/.exec(btn.id || ""); return m ? +m[1] : -1; }

  /** Which skill id is in this slot button? data-skill-id > aria-label name > last acorn:skill-ready for the same label. */
  function slotSkillId(btn) {
    var attr = btn.getAttribute("data-skill-id") || btn.getAttribute("data-skill");
    if (attr) return /^[A-Za-z0-9_-]+$/.test(attr) ? attr : null;
    var label = (btn.getAttribute("aria-label") || "").trim();
    var name = label.replace(/,\s*slot\s*\d+\s*$/i, "").trim().toLowerCase();
    if (SKILL_BY_NAME[name]) return SKILL_BY_NAME[name];
    var ev = skillIcons.lastEv[slotIndex(btn)];
    if (ev && ev.label === label && ev.id && /^[A-Za-z0-9_-]+$/.test(ev.id)) return ev.id;
    return null;
  }

  function effectsLow() {
    var low = skillIcons.opts.low;
    if (low === true || low === false) return low;
    var b = $("btn-effects");
    if (b && /low/i.test(b.getAttribute("aria-label") || "")) return true;
    var de = doc.documentElement;
    return !!(de && /low/i.test(de.getAttribute("data-effects") || ""));
  }

  function glyphHasOwnArt(btn) {
    var g = btn.querySelector(".skill-glyph");
    return !!(g && (g.querySelector(".skill-icon") || g.querySelector("img[src*='/skills/'], img[src*='/img/skills']")));
  }

  function ensureLayers(btn) {
    var rim = btn.querySelector(":scope > .ap-rim"), art = btn.querySelector(":scope > .ap-art");
    var sweep = btn.querySelector(":scope > .skill-sweep");
    if (!rim) { rim = doc.createElement("i"); rim.className = "ap-rim"; rim.setAttribute("aria-hidden", "true"); btn.insertBefore(rim, sweep || null); }
    if (!art) {
      art = doc.createElement("img"); art.className = "ap-art"; art.alt = ""; art.decoding = "async"; art.draggable = false;
      art.setAttribute("aria-hidden", "true");
      art.addEventListener("error", function () {
        var id = art.getAttribute("data-id");
        if (id) skillIcons.status[id] = "missing";
        var b = art.parentNode; if (b) b.classList.remove("ap-has-art");
        art.removeAttribute("src");
      });
      btn.insertBefore(art, sweep || null);
    }
    return art;
  }

  function probeSkillArt(id, cb) {
    var st = skillIcons.status[id];
    if (st === "ok" || st === "missing") { cb(st === "ok"); return; }
    var av = skillIcons.opts.available;
    if (av && av.indexOf(id) < 0) { skillIcons.status[id] = "missing"; cb(false); return; }
    if (st === "pending") { (skillIcons.waiters[id] = skillIcons.waiters[id] || []).push(cb); return; }
    skillIcons.status[id] = "pending";
    skillIcons.waiters[id] = [cb];
    var img = new root.Image();
    var done = function (ok) {
      skillIcons.status[id] = ok ? "ok" : "missing";
      var w = skillIcons.waiters[id] || []; skillIcons.waiters[id] = null;
      for (var i = 0; i < w.length; i++) { try { w[i](ok); } catch (e) { /* ignore */ } }
    };
    img.onload = function () { done(img.naturalWidth > 0); };
    img.onerror = function () { done(false); };
    img.src = skillIconUrl(id);
  }

  function clearSlot(btn) {
    btn.classList.remove("ap-framed", "ap-has-art");
    btn.style.removeProperty("--ap-glow"); btn.style.removeProperty("--ap-rim"); btn.style.removeProperty("--ap-glow-rgb");
    btn.removeAttribute("data-ap-skill");
    var art = btn.querySelector(":scope > .ap-art");
    if (art) { art.removeAttribute("src"); art.removeAttribute("data-id"); }
  }

  function applySlot(btn) {
    var id = slotSkillId(btn);
    if (!id) { clearSlot(btn); return null; }
    var glow = skillGlow(id), rim = SKILL_RIM[id] || DEFAULT_RIM;
    btn.classList.add("ap-framed");
    btn.style.setProperty("--ap-glow", glow);
    btn.style.setProperty("--ap-rim", rim);
    btn.style.setProperty("--ap-glow-rgb", hexRgb(glow));
    btn.setAttribute("data-ap-skill", id);
    var art = ensureLayers(btn);
    if (skillIcons.opts.art === "off" || glyphHasOwnArt(btn)) {   // frame only: DEV's own <img> (or art:"off") shows the picture
      btn.classList.remove("ap-has-art"); art.removeAttribute("src"); art.removeAttribute("data-id");
      return id;
    }
    if (art.getAttribute("data-id") === id && btn.classList.contains("ap-has-art")) return id;
    btn.classList.remove("ap-has-art");
    probeSkillArt(id, function (ok) {
      if (btn.getAttribute("data-ap-skill") !== id) return;         // slot changed while loading
      if (!ok) { art.removeAttribute("src"); art.removeAttribute("data-id"); return; }
      art.setAttribute("data-id", id);
      art.src = skillIconUrl(id);
      btn.classList.add("ap-has-art");
    });
    return id;
  }

  /** Re-read every slot and (re)apply frame + art. Safe to call as often as you like. opts.retry = re-probe PNGs that 404'd. */
  function refreshSkillIcons(opts) {
    if (!doc) return [];
    if (opts && opts.retry) { for (var k in skillIcons.status) if (skillIcons.status[k] === "missing") delete skillIcons.status[k]; }
    var de = doc.documentElement;
    if (de) de.classList.toggle("ap-fx-low", effectsLow());
    var btns = skillSlotButtons(), ids = [];
    for (var i = 0; i < btns.length; i++) ids.push(applySlot(btns[i]));
    return ids;
  }
  function scheduleRefresh() {
    if (skillIcons.scheduled) return;
    skillIcons.scheduled = true;
    var run = function () { skillIcons.scheduled = false; if (skillIcons.wired) refreshSkillIcons(); };
    if (root.Promise) root.Promise.resolve().then(run); else root.setTimeout(run, 0);
  }

  /**
   * Auto-wire the skill-slot frame + art. Idempotent; calling again with opts just updates the options and refreshes.
   * opts: { base: "/img/skills/", ext: ".png", version: "", art: "auto"|"off", available: [ids]|null, low: "auto"|true|false }
   *   available: list of ids whose PNG exists - skips the probe (and the 404) for the others.
   */
  function wireSkillIcons(opts) {
    if (!doc) return false;
    if (opts) {
      for (var k in opts) if (Object.prototype.hasOwnProperty.call(opts, k)) skillIcons.opts[k] = opts[k];
      if ("base" in opts || "ext" in opts || "version" in opts || "available" in opts) { skillIcons.status = {}; skillIcons.waiters = {}; }
    }
    if (skillIcons.wired) { refreshSkillIcons(); return true; }
    skillIcons.wired = true;
    skillIcons.onEvent = function (ev) {
      var d = (ev && ev.detail) || {};
      var btn = d.button && d.button.nodeType === 1 ? d.button : (d.slot != null ? $("btn-skill-" + d.slot) : null);
      if (btn && d.skillId) {
        var i = slotIndex(btn);
        if (i >= 0) skillIcons.lastEv[i] = { id: String(d.skillId), label: (btn.getAttribute("aria-label") || "").trim() };
      }
      scheduleRefresh();
    };
    root.addEventListener("acorn:skill-ready", skillIcons.onEvent);
    if (typeof root.MutationObserver === "function") {
      skillIcons.observer = new root.MutationObserver(scheduleRefresh);
      var btns = skillSlotButtons();
      for (var i = 0; i < btns.length; i++) {
        skillIcons.observer.observe(btns[i], { attributes: true, attributeFilter: ["aria-label", "data-skill-id", "data-skill", "disabled"] });
      }
      var fx = $("btn-effects");
      if (fx) { skillIcons.fxObserver = new root.MutationObserver(scheduleRefresh); skillIcons.fxObserver.observe(fx, { attributes: true, attributeFilter: ["aria-label", "class"] }); }
    }
    refreshSkillIcons();
    return true;
  }

  function unwireSkillIcons() {
    if (!skillIcons.wired) return false;
    skillIcons.wired = false;
    if (skillIcons.onEvent) root.removeEventListener("acorn:skill-ready", skillIcons.onEvent);
    if (skillIcons.observer) skillIcons.observer.disconnect();
    if (skillIcons.fxObserver) skillIcons.fxObserver.disconnect();
    skillIcons.onEvent = skillIcons.observer = skillIcons.fxObserver = null;
    var btns = skillSlotButtons();
    for (var i = 0; i < btns.length; i++) {
      clearSlot(btns[i]);
      var a = btns[i].querySelector(":scope > .ap-art"), r = btns[i].querySelector(":scope > .ap-rim");
      if (a && a.parentNode) a.parentNode.removeChild(a);
      if (r && r.parentNode) r.parentNode.removeChild(r);
    }
    if (doc.documentElement) doc.documentElement.classList.remove("ap-fx-low");
    return true;
  }


  var api = {
    version: "1.5.0",
    onSheetOpen: onSheetOpen,
    onSheetClose: onSheetClose,
    sparkleItem: sparkleItem,
    popInItems: popInItems,
    onBagRender: onBagRender,
    skillSlotFlash: skillSlotFlash,
    pulseChatPeek: pulseChatPeek,
    animateChatLine: animateChatLine,
    skillReadyPop: skillReadyPop,
    wireSkillReadyGlow: wireSkillReadyGlow,
    unwireSkillReadyGlow: unwireSkillReadyGlow,
    isSkillReadyGlowWired: function () { return readyGlow.wired; },
    coinBurst: coinBurst,
    wireCoinBurst: wireCoinBurst,
    unwireCoinBurst: unwireCoinBurst,
    isCoinBurstWired: function () { return coinFx.wired; },
    SKILL_GLOW: SKILL_GLOW,
    SKILL_RIM: SKILL_RIM,
    skillGlow: skillGlow,
    skillIconUrl: skillIconUrl,
    wireSkillIcons: wireSkillIcons,
    unwireSkillIcons: unwireSkillIcons,
    refreshSkillIcons: refreshSkillIcons,
    isSkillIconsWired: function () { return skillIcons.wired; },
    isClosing: function () { return state.closing; },
    reducedMotion: reducedMotion,
  };
  root.AcornUI = api;
  if (typeof module === "object" && module.exports) module.exports = api;
  // Auto-wire on load (idempotent). Buttons are static in index.html and this script
  // sits at the end of <body>; if it's ever moved to <head>, wait for the DOM.
  if (doc) {
    var autoWire = function () { wireSkillReadyGlow(); wireCoinBurst(); wireSkillIcons(root.AcornUIConfig && root.AcornUIConfig.skillIcons); };
    if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", autoWire);
    else autoWire();
  }
})(typeof window !== "undefined" ? window : globalThis);
