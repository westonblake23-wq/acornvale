/*!
 * Acornvale furniture FX (furniture-fx.js) v1.1.0
 * Juice for the player-house furniture system. No dependencies. Classic <script> or ES module;
 * attaches window.AcornFurnFX.
 *
 *   Placement (window "acorn:furniture-placed" { id, x, y }, house-map px on the 720x560 room):
 *     soft dust + sparkle poof, a few sakura petals / leaves, a gold glint ring on the floor,
 *     and a squash-bounce hint for the sprite. Drawn on the game canvas in WORLD space.
 *   Purchase (window "acorn:furniture-bought" { id, price }):
 *     gold-coin pop near the shop card / #gold (same coin look as ui-polish v1.3.0),
 *     "−price gold" and a "New furniture!" toast. DOM overlay, pointer-events: none.
 *
 * API
 *   AcornFurnFX.draw(ctx, nowMs?, opts?)   call inside the house world transform (after the world
 *                                          translate(-camX, -camY + drop)); draws live placement FX.
 *   AcornFurnFX.bounce(id, piece?)         { sx, sy, px, py, active, age } squash scale for a placed piece.
 *   AcornFurnFX.applyBounce(ctx, id, piece?)  wraps ctx in the bounce transform (call between save/restore).
 *   AcornFurnFX.place(detail) / .bought(detail)   manual triggers (same as the events).
 *   AcornFurnFX.wire() / .unwire() / .isWired()   event wiring (auto-wired on load, idempotent).
 *   AcornFurnFX.configure(opts)           anchor, catalog, low, shop selectors...
 *   AcornFurnFX.worldToScreen(x, y, cam?) / .screenToWorld(sx, sy, cam?)
 *   AcornFurnFX.clear()                   drop all live FX and DOM nodes.
 */
(function (root) {
  "use strict";

  var doc = root.document;
  var TAU = Math.PI * 2;

  /* ------------------------------------------------------------ config */
  var cfg = {
    // What (x, y) in the placed event means for the piece:
    //   "top-left"      live furniture.js: piece drawn at (x, y) with size w x h
    //   "bottom-center" Art's house-furniture.js: (x, y) = bottom-centre anchor
    anchor: "top-left",
    catalog: null,          // array | () => array of { id, w, h, place|type|mount }
    low: null,              // null = auto-detect the game's Effects Low; true/false forces
    maxPoofs: 6,            // simultaneous placement poofs (oldest dropped)
    maxParticles: 110,      // hard cap on canvas particles alive at once
    poofMs: 1300,
    bounceMs: 560,
    floorY: 486,            // house ground line (house-layout.json groundY)
    mapW: 720,
    mapH: 560,
    shopSelectors: ['#panel-house [data-furniture-id="%ID%"]', '#panel-house'],
    goldSelector: "#gold",
    purchaseCoins: 7,
    toast: true,            // show the "−price gold" / "New furniture!" toast
  };

  // Live placeholder ids (public/js/furniture.js) + Art's house-furniture ids. Used only to find the
  // piece's footprint/base when the game catalog isn't available. Overridden by cfg.catalog.
  var BUILTIN = {
    // live placeholder furniture.js (top-left origin, sizes are the catalog's w/h when known)
    "tatami-rug": { w: 120, h: 40, place: "floor" },
    futon: { w: 140, h: 30, place: "floor" },
    kotatsu: { w: 100, h: 62, place: "floor" },
    hearth: { w: 90, h: 100, place: "floor" },
    bookshelf: { w: 72, h: 126, place: "floor" },
    "pine-plant": { w: 46, h: 76, place: "floor" },
    "floor-lantern": { w: 38, h: 76, place: "floor" },
    "low-table": { w: 90, h: 40, place: "floor" },
    zabuton: { w: 46, h: 16, place: "floor" },
    bench: { w: 100, h: 44, place: "floor" },
    "hanging-scroll": { w: 44, h: 112, place: "wall" },
    noren: { w: 80, h: 90, place: "wall" },
    "wall-lantern": { w: 30, h: 40, place: "wall" },
    curtains: { w: 120, h: 110, place: "wall" },
    "wall-plant": { w: 40, h: 50, place: "wall" },
    // Art's house-furniture.js (bottom-centre origin)
    chest: { w: 96, h: 78, place: "floor" },
    rug: { w: 134, h: 12, place: "floor" },
    irori: { w: 108, h: 110, place: "floor" },
    tansu: { w: 86, h: 102, place: "floor" },
    plant_leaf: { w: 46, h: 76, place: "floor" },
    plant_bamboo: { w: 50, h: 108, place: "floor" },
    andon: { w: 38, h: 76, place: "floor" },
    chochin: { w: 50, h: 90, place: "wall" },
    lamp_wall: { w: 30, h: 36, place: "wall" },
    cushion: { w: 46, h: 16, place: "floor" },
    sofa: { w: 134, h: 62, place: "floor" },
    scroll: { w: 44, h: 112, place: "wall" },
    painting_fuji: { w: 76, h: 56, place: "wall" },
    painting_koi: { w: 58, h: 76, place: "wall" },
    bonsai: { w: 50, h: 76, place: "floor" },
    shelf_jars: { w: 94, h: 56, place: "wall" },
    catbed: { w: 62, h: 38, place: "floor" },
  };

  function nowMs() { return root.performance && performance.now ? performance.now() : Date.now(); }

  function reducedMotion() {
    try { return !!(root.matchMedia && root.matchMedia("(prefers-reduced-motion: reduce)").matches); }
    catch (e) { return false; }
  }

  // The game's Effects setting: localStorage "acornEffects" === "low" (app.js EFFECTS_KEY), or the
  // Menu tile #btn-effects reading "Low" (covers the automatic low mode on slow frames).
  function effectsLow() {
    if (cfg.low === true || cfg.low === false) return cfg.low;
    try { if (root.localStorage && root.localStorage.getItem("acornEffects") === "low") return true; }
    catch (e) { /* private mode */ }
    if (doc) {
      var b = doc.getElementById("btn-effects");
      if (b && /low/i.test(b.getAttribute("aria-label") || b.textContent || "")) return true;
    }
    return false;
  }

  function catalogList() {
    var c = typeof cfg.catalog === "function" ? cfg.catalog() : cfg.catalog;
    return Array.isArray(c) ? c : null;
  }

  function specOf(id, detail) {
    var out = { w: 0, h: 0, place: "" };
    var list = catalogList();
    if (list) {
      for (var i = 0; i < list.length; i++) {
        if (list[i] && list[i].id === id) {
          out.w = Number(list[i].w) || 0;
          out.h = Number(list[i].h) || 0;
          out.place = list[i].place || list[i].type || list[i].mount || "";
          break;
        }
      }
    }
    var b = BUILTIN[id];
    if (b) {
      if (!out.w) out.w = b.w;
      if (!out.h) out.h = b.h;
      if (!out.place) out.place = b.place;
    }
    if (detail) {
      if (Number(detail.w) > 0) out.w = Number(detail.w);
      if (Number(detail.h) > 0) out.h = Number(detail.h);
      if (detail.place || detail.mount) out.place = detail.place || detail.mount;
    }
    if (!out.w) out.w = 64;
    if (!out.h) out.h = 64;
    if (out.place === "ceiling") out.place = "wall";
    if (!out.place) out.place = "floor";
    return out;
  }

  /**
   * Work out the piece box + effect points from the event coordinate.
   * Returns { left, top, w, h, cx, baseY, place } in house-map px.
   */
  function pieceBox(detail) {
    var x = Number(detail.x) || 0;
    var y = Number(detail.y) || 0;
    var spec = specOf(detail.id, detail);
    var anchor = detail.anchor || cfg.anchor;
    var left, top;
    if (anchor === "bottom-center" || anchor === "bottomcenter") { left = x - spec.w / 2; top = y - spec.h; }
    else if (anchor === "center") { left = x - spec.w / 2; top = y - spec.h / 2; }
    else { left = x; top = y; }
    return {
      left: left, top: top, w: spec.w, h: spec.h,
      cx: left + spec.w / 2, baseY: top + spec.h,
      place: spec.place,
    };
  }

  /* ------------------------------------------------------------ placement FX state */
  var poofs = [];      // { id, box, start, parts: [], ring }
  var bounces = [];    // { id, cx, baseY, start }

  function rnd(a, b) { return a + Math.random() * (b - a); }

  function particleCount() {
    var n = 0;
    for (var i = 0; i < poofs.length; i++) n += poofs[i].parts.length;
    return n;
  }

  function makeParts(box, low) {
    var parts = [];
    var wall = box.place === "wall";
    var baseY = wall ? box.top + box.h * 0.55 : box.baseY;   // wall pieces: poof around the middle
    var spread = Math.max(18, Math.min(70, box.w * 0.55));
    var nDust = low ? 3 : 7;
    var nSpark = low ? 3 : 12;
    var nPetal = low ? 2 : 6;
    var nMote = low ? 0 : 12;     // v1.1: fine dust motes
    var nStreak = low ? 0 : 6;    // v1.1: thin glint streaks
    var room = cfg.maxParticles - particleCount();
    var i, a;
    for (i = 0; i < nDust && room-- > 0; i++) {
      a = rnd(-Math.PI, 0);
      parts.push({
        kind: "dust",
        x: box.cx + rnd(-spread, spread) * 0.8, y: baseY - rnd(0, 4),
        vx: Math.cos(a) * rnd(40, 80) * (Math.random() < 0.5 ? -1 : 1),
        vy: -rnd(10, 34),
        r0: rnd(4, 7), r1: rnd(12, 20),
        delay: rnd(0, 60), life: rnd(520, 760),
        tone: Math.random() < 0.5 ? "warm" : "cream", lowDraw: !!low,
      });
    }
    for (i = 0; i < nSpark && room-- > 0; i++) {
      a = -Math.PI / 2 + rnd(-1.25, 1.25);
      var sp = rnd(60, 150);
      parts.push({
        kind: "spark",
        x: box.cx + rnd(-spread, spread) * 0.5, y: baseY - rnd(2, 14),
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        size: rnd(2.6, 6), rot: rnd(0, TAU), vr: rnd(-6, 6),
        delay: rnd(0, 120), life: rnd(520, 900),
        tone: Math.random() < 0.35 ? "pink" : "gold",
      });
    }
    for (i = 0; i < nPetal && room-- > 0; i++) {
      var leaf = Math.random() < 0.35;
      parts.push({
        kind: leaf ? "leaf" : "petal",
        x: box.cx + rnd(-spread, spread) * 0.6, y: baseY - rnd(10, 40),
        vx: rnd(-40, 40), vy: -rnd(70, 130),
        size: rnd(6, 9.5), rot: rnd(0, TAU), vr: rnd(-5, 5),
        sway: rnd(1.6, 3.2), phase: rnd(0, TAU),
        delay: rnd(40, 200), life: rnd(900, 1250),
      });
    }
    for (i = 0; i < nMote && room-- > 0; i++) {
      parts.push({
        kind: "mote",
        x: box.cx + rnd(-spread, spread), y: baseY - rnd(0, 10),
        vx: rnd(-26, 26), vy: -rnd(22, 70),
        size: rnd(1, 2.2), delay: rnd(0, 160), life: rnd(700, 1100), phase: rnd(0, TAU),
      });
    }
    for (i = 0; i < nStreak && room-- > 0; i++) {
      a = -Math.PI / 2 + rnd(-1.1, 1.1);
      var spd = rnd(140, 230);
      parts.push({
        kind: "streak",
        x: box.cx + rnd(-spread, spread) * 0.3, y: baseY - rnd(4, 16),
        vx: Math.cos(a) * spd, vy: Math.sin(a) * spd,
        size: rnd(9, 15), delay: rnd(0, 60), life: rnd(260, 380),
      });
    }
    return { parts: parts, baseY: baseY, spread: spread };
  }

  /**
   * Trigger a placement poof. detail: { id, x, y, w?, h?, place?, anchor? }.
   * Reduced motion: a soft static glow that fades (no moving particles, no bounce).
   */
  function place(detail) {
    detail = detail || {};
    var box = pieceBox(detail);
    var t = nowMs();
    var low = effectsLow();
    var reduced = reducedMotion();
    var made = reduced ? { parts: [], baseY: box.place === "wall" ? box.top + box.h * 0.55 : box.baseY, spread: Math.max(18, Math.min(70, box.w * 0.55)) } : makeParts(box, low);
    var poof = {
      id: detail.id,
      box: box,
      start: t,
      dur: reduced ? 600 : cfg.poofMs,
      parts: made.parts,
      baseY: made.baseY,
      spread: made.spread,
      reduced: reduced,
      low: low,
    };
    poofs.push(poof);
    while (poofs.length > cfg.maxPoofs) poofs.shift();
    if (!reduced) {
      bounces.push({ id: detail.id, cx: box.cx, baseY: box.baseY, top: box.top, left: box.left, w: box.w, h: box.h, start: t });
      while (bounces.length > cfg.maxPoofs) bounces.shift();
    }
    return poof;
  }

  /* ------------------------------------------------------------ drawing (world space) */
  function easeOut(u) { return 1 - Math.pow(1 - u, 3); }
  function clamp01(u) { return u < 0 ? 0 : u > 1 ? 1 : u; }

  function drawRing(ctx, p, age) {
    var wall = p.box.place === "wall";
    var u = clamp01(age / (p.reduced ? 600 : 700));
    if (u >= 1) return;
    var e = easeOut(u);
    var rx = p.spread * (0.45 + 1.25 * e) + 8;
    var ry = wall ? rx : rx * 0.3;          // floor: flat ellipse lying on the floor
    var alpha = (1 - u) * (p.low ? 0.7 : 0.95);
    ctx.save();
    ctx.translate(p.box.cx, p.baseY);
    ctx.globalCompositeOperation = "lighter";
    // soft glow disc
    var g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
    g.addColorStop(0, "rgba(255, 226, 140," + (0.32 * alpha).toFixed(3) + ")");
    g.addColorStop(1, "rgba(255, 200, 80, 0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, TAU);
    ctx.fill();
    // v1.1: ink under-ring + thin crimson inner ring (style sheet: ink line, crimson + gold)
    ctx.globalCompositeOperation = "source-over";
    ctx.lineWidth = 7 - 3.4 * u;
    ctx.strokeStyle = "rgba(7, 4, 5," + (0.55 * alpha).toFixed(3) + ")";
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, TAU);
    ctx.stroke();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = "rgba(216, 40, 63," + (0.85 * alpha).toFixed(3) + ")";
    ctx.beginPath();
    ctx.ellipse(0, 0, rx * 0.86, ry * 0.86, 0, 0, TAU);
    ctx.stroke();
    ctx.globalCompositeOperation = "lighter";
    // gold ring
    ctx.lineWidth = 5 - 2.6 * u;
    ctx.strokeStyle = "rgba(255, 214, 106," + (0.95 * alpha).toFixed(3) + ")";
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, TAU);
    ctx.stroke();
    // white-hot glint arc sweeping around the ring
    if (!p.low && !p.reduced) {
      var a0 = age / 160;
      ctx.lineWidth = 3.4;
      ctx.strokeStyle = "rgba(255, 252, 230," + (0.95 * alpha).toFixed(3) + ")";
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, a0, a0 + 0.7);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawFlash(ctx, p, age) {
    var u = clamp01(age / 260);
    if (u >= 1) return;
    var r = (p.low ? 34 : 56) * (0.5 + 0.8 * easeOut(u));
    var y = p.box.place === "wall" ? p.baseY : p.baseY - Math.min(30, p.box.h * 0.35);
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    var g = ctx.createRadialGradient(p.box.cx, y, 0, p.box.cx, y, r);
    g.addColorStop(0, "rgba(255, 250, 225," + (0.85 * (1 - u)).toFixed(3) + ")");
    g.addColorStop(0.5, "rgba(255, 214, 120," + (0.35 * (1 - u)).toFixed(3) + ")");
    g.addColorStop(1, "rgba(255, 200, 90, 0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(p.box.cx, y, r, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  function starPath(ctx, r) {
    ctx.beginPath();
    for (var i = 0; i < 8; i++) {
      var a = (i * Math.PI) / 4 - Math.PI / 2;
      var rr = i % 2 ? r * 0.38 : r;
      ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    ctx.closePath();
  }

  function drawPart(ctx, q, age) {
    var t = age - q.delay;
    if (t < 0) return;
    var u = t / q.life;
    if (u >= 1) return;
    var s = t / 1000;
    var x, y, alpha;
    if (q.kind === "dust") {
      x = q.x + q.vx * s * (1 - 0.5 * u);
      y = q.y + q.vy * s + 8 * s * s;
      var r = q.r0 + (q.r1 - q.r0) * easeOut(u);
      alpha = (u < 0.12 ? u / 0.12 : 1 - (u - 0.12) / 0.88) * 0.8;
      // v1.1 cel puff: flat light body, hard shadow crescent, thin ink rim, tiny highlight
      ctx.save();
      var light = q.tone === "warm" ? "#efd9b8" : "#fbf1dc", shade = q.tone === "warm" ? "#c9a47a" : "#dcc7a4";
      ctx.globalAlpha = alpha * 0.62;
      ctx.fillStyle = light;
      ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
      ctx.save(); ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.clip();
      ctx.fillStyle = shade; ctx.beginPath(); ctx.arc(x + r * 0.28, y + r * 0.42, r * 0.92, 0, TAU); ctx.fill();
      ctx.restore();
      if (!q.lowDraw) {
        ctx.globalAlpha = alpha * 0.4;
        ctx.lineWidth = 1.2; ctx.strokeStyle = "#3a1d10";
        ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke();
        ctx.globalAlpha = alpha * 0.8; ctx.fillStyle = "#fffaf0";
        ctx.beginPath(); ctx.ellipse(x - r * 0.38, y - r * 0.42, r * 0.22, r * 0.12, -0.5, 0, TAU); ctx.fill();
      }
      ctx.restore();
      return;
    }
    if (q.kind === "spark") {
      x = q.x + q.vx * s;
      y = q.y + q.vy * s + 120 * s * s;      // light gravity
      alpha = u < 0.1 ? u / 0.1 : 1 - (u - 0.1) / 0.9;
      var tw = 0.7 + 0.3 * Math.sin(t / 45 + q.rot);
      var sz = q.size * (1 - 0.45 * u) * tw;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(q.rot + q.vr * s);
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = alpha;
      ctx.fillStyle = q.tone === "pink" ? "#ffd1e6" : "#ffe9a0";
      starPath(ctx, sz * 1.9);
      ctx.fill();
      ctx.fillStyle = "#fffdf2";
      starPath(ctx, sz);
      ctx.fill();
      ctx.restore();
      return;
    }
    if (q.kind === "mote") {
      x = q.x + q.vx * s + Math.sin(t / 220 + q.phase) * 4;
      y = q.y + q.vy * s + 20 * s * s;
      alpha = (u < 0.15 ? u / 0.15 : 1 - (u - 0.15) / 0.85) * 0.9;
      ctx.save(); ctx.globalAlpha = alpha; ctx.fillStyle = "#fff3d0";
      ctx.fillRect(x - q.size / 2, y - q.size / 2, q.size, q.size);
      ctx.restore();
      return;
    }
    if (q.kind === "streak") {
      x = q.x + q.vx * s; y = q.y + q.vy * s;
      alpha = 1 - u;
      var len = q.size * (1 - 0.5 * u), sp2 = Math.sqrt(q.vx * q.vx + q.vy * q.vy) || 1;
      ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = alpha;
      ctx.strokeStyle = "#ffe9a0"; ctx.lineWidth = 1.6; ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - q.vx / sp2 * len, y - q.vy / sp2 * len); ctx.stroke();
      ctx.restore();
      return;
    }
    // petal / leaf: pops up, then flutters down
    x = q.x + q.vx * s + Math.sin(t / 1000 * q.sway * TAU * 0.5 + q.phase) * 9;
    y = q.y + q.vy * s + 95 * s * s;
    alpha = u < 0.08 ? u / 0.08 : u > 0.75 ? 1 - (u - 0.75) / 0.25 : 1;
    var flip = Math.cos(t / 130 + q.phase);   // tumbling
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(q.rot + q.vr * s * 0.6);
    ctx.scale(1, Math.max(0.25, Math.abs(flip)));
    ctx.globalAlpha = alpha;
    if (q.kind === "petal") {
      // v1.1: sakura petal with the notch, hard shadow half, ink outline
      var z = q.size;
      var petalPath = function () {
        ctx.beginPath();
        ctx.moveTo(0, z);
        ctx.bezierCurveTo(-z * 0.95, z * 0.35, -z * 0.8, -z * 0.75, -z * 0.28, -z);
        ctx.lineTo(0, -z * 0.72);
        ctx.lineTo(z * 0.28, -z);
        ctx.bezierCurveTo(z * 0.8, -z * 0.75, z * 0.95, z * 0.35, 0, z);
        ctx.closePath();
      };
      ctx.fillStyle = "#ffc4d6"; petalPath(); ctx.fill();
      ctx.save(); petalPath(); ctx.clip(); ctx.fillStyle = "#ef8aa8"; ctx.fillRect(0, -z, z, z * 2); ctx.restore();
      ctx.lineWidth = 1.1; ctx.strokeStyle = "#5a1426"; ctx.lineJoin = "round"; petalPath(); ctx.stroke();
    } else {
      ctx.fillStyle = "#8ccf5a";
      ctx.beginPath();
      ctx.ellipse(0, 0, q.size * 0.55, q.size * 1.05, 0.5, 0, TAU);
      ctx.fill();
      ctx.save(); ctx.clip(); ctx.fillStyle = "#4f9a3a"; ctx.fillRect(0, -q.size * 1.2, q.size, q.size * 2.4); ctx.restore();
      ctx.lineWidth = 1.1; ctx.strokeStyle = "#1f3a12";
      ctx.beginPath(); ctx.ellipse(0, 0, q.size * 0.55, q.size * 1.05, 0.5, 0, TAU); ctx.stroke();
      ctx.strokeStyle = "#3f7d2c";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(-q.size * 0.35, q.size * 0.7);
      ctx.lineTo(q.size * 0.35, -q.size * 0.7);
      ctx.stroke();
    }
    ctx.restore();
  }

  /**
   * Draw live placement FX. Call inside the house world transform, i.e. after
   * ctx.translate(-shot.x, -shot.y + drop), right after the furniture pieces are drawn.
   * opts (optional):
   *   { screen: true, camX, camY, drop }  if you call it OUTSIDE the world transform (screen space).
   *                                      camX/camY/drop default to the exported renderState if you pass it as opts.cam.
   *   { zone: "house" }                  if given and not "house", nothing is drawn.
   */
  function draw(ctx, now, opts) {
    if (!ctx || !poofs.length) return 0;
    opts = opts || {};
    if (opts.zone && opts.zone !== "house") return 0;
    var t = typeof now === "number" ? now : nowMs();
    var drawn = 0;
    ctx.save();
    if (opts.screen) {
      var cam = opts.cam || opts;
      ctx.translate(-(Number(cam.camX) || 0), -(Number(cam.camY) || 0) + (Number(cam.drop) || 0));
    }
    for (var i = poofs.length - 1; i >= 0; i--) {
      var p = poofs[i];
      var age = t - p.start;
      if (age >= p.dur) { poofs.splice(i, 1); continue; }
      if (age < 0) continue;
      if (p.reduced) {
        // reduced motion: one soft glow at the base, fading, no movement
        var u = age / p.dur;
        ctx.save();
        ctx.globalAlpha = (1 - u) * 0.8;
        var rr = p.spread + 14;
        var g = ctx.createRadialGradient(p.box.cx, p.baseY, 0, p.box.cx, p.baseY, rr);
        g.addColorStop(0, "rgba(255, 232, 160, .7)");
        g.addColorStop(1, "rgba(255, 214, 106, 0)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(p.box.cx, p.baseY, rr, p.box.place === "wall" ? rr : rr * 0.45, 0, 0, TAU);
        ctx.fill();
        ctx.restore();
        drawn++;
        continue;
      }
      drawRing(ctx, p, age);
      drawFlash(ctx, p, age);
      for (var k = 0; k < p.parts.length; k++) drawPart(ctx, p.parts[k], age);
      drawn++;
    }
    ctx.restore();
    return drawn;
  }

  /* ------------------------------------------------------------ squash bounce */
  // Keyframes [u, sx, sy]: squash on landing, stretch up, small settle.
  var BOUNCE_KEYS = [
    [0.00, 1.00, 1.00],
    [0.16, 1.20, 0.70],
    [0.40, 0.90, 1.16],
    [0.64, 1.06, 0.94],
    [0.84, 0.98, 1.03],
    [1.00, 1.00, 1.00],
  ];

  function bounceCurve(u) {
    for (var i = 1; i < BOUNCE_KEYS.length; i++) {
      var a = BOUNCE_KEYS[i - 1], b = BOUNCE_KEYS[i];
      if (u <= b[0]) {
        var k = (u - a[0]) / (b[0] - a[0]);
        k = k * k * (3 - 2 * k);        // smoothstep between keys
        return { sx: a[1] + (b[1] - a[1]) * k, sy: a[2] + (b[2] - a[2]) * k };
      }
    }
    return { sx: 1, sy: 1 };
  }

  function overlaps(b, piece) {
    // piece may be top-left or bottom-centre based; accept if its point is inside the box (with slack)
    var x = Number(piece.x), y = Number(piece.y);
    if (!isFinite(x) || !isFinite(y)) return true;
    var slack = 6;
    var inTopLeft = x >= b.left - slack && x <= b.left + b.w + slack && y >= b.top - slack && y <= b.baseY + slack;
    var inBottom = Math.abs(x - b.cx) <= b.w / 2 + slack && Math.abs(y - b.baseY) <= slack + 2;
    return inTopLeft || inBottom;
  }

  /**
   * Squash-bounce hint for a placed piece sprite.
   * bounce(id)            latest placement of that furniture id
   * bounce(id, piece)     the placement whose box contains piece.{x,y} (use when two of the same id exist)
   * bounce(id, piece, now)
   * Returns { sx, sy, px, py, active, age }: scale about pivot (px, py) = bottom-centre of the piece.
   */
  function bounce(id, piece, now) {
    var none = { sx: 1, sy: 1, px: 0, py: 0, active: false, age: -1 };
    if (piece && typeof piece === "number") { now = piece; piece = null; }
    var t = typeof now === "number" ? now : nowMs();
    for (var i = bounces.length - 1; i >= 0; i--) {
      var b = bounces[i];
      var age = t - b.start;
      if (age > cfg.bounceMs + 50) { bounces.splice(i, 1); continue; }
      if (id != null && b.id !== id) continue;
      if (piece && !overlaps(b, piece)) continue;
      if (age < 0 || age > cfg.bounceMs) continue;
      var s = bounceCurve(age / cfg.bounceMs);
      return { sx: s.sx, sy: s.sy, px: b.cx, py: b.baseY, active: true, age: age };
    }
    return none;
  }

  /**
   * Apply the bounce transform to ctx (between the caller's save()/restore()).
   * Works for both sprite origins because the pivot is the piece's bottom-centre in world px.
   * Returns true if a bounce is active.
   */
  function applyBounce(ctx, id, piece, now) {
    var b = bounce(id, piece, now);
    if (!b.active || !ctx) return false;
    ctx.translate(b.px, b.py);
    ctx.scale(b.sx, b.sy);
    ctx.translate(-b.px, -b.py);
    return true;
  }

  /* ------------------------------------------------------------ purchase FX (DOM) */
  var buy = { live: 0, nodes: [], timers: [] };
  var BUY_COIN_MAX = 14;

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

  function domLayer() {
    var layer = doc.querySelector("body > .affx-layer");
    if (!layer) {
      layer = doc.createElement("div");
      layer.className = "affx-layer";
      layer.setAttribute("aria-hidden", "true");
      doc.body.appendChild(layer);
    }
    var lr = layer.getBoundingClientRect();
    layer.__ox = lr.left;
    layer.__oy = lr.top;
    return layer;
  }

  function later(fn, ms) {
    var id = root.setTimeout(function () {
      buy.timers = buy.timers.filter(function (x) { return x !== id; });
      fn();
    }, ms);
    buy.timers.push(id);
    return id;
  }

  function drop(node) {
    if (node && node.parentNode) node.parentNode.removeChild(node);
    buy.nodes = buy.nodes.filter(function (n) { return n !== node; });
  }

  function track(node) { buy.nodes.push(node); return node; }

  function shopRect(detail) {
    var r;
    if (detail && detail.from) {
      var f = typeof detail.from === "string" ? doc.querySelector(detail.from) : detail.from;
      r = visibleRect(f);
      if (r) return { rect: r, el: f };
    }
    var id = detail && detail.id != null ? String(detail.id).replace(/["\\]/g, "") : "";
    for (var i = 0; i < cfg.shopSelectors.length; i++) {
      var sel = cfg.shopSelectors[i].replace("%ID%", id);
      if (sel.indexOf("%ID%") >= 0) continue;
      var el;
      try { el = doc.querySelector(sel); } catch (e) { el = null; }
      r = visibleRect(el);
      if (!r) continue;
      // a whole panel can be tall: use the card for this item if we can find it by its Buy button
      if (el.id === "panel-house" && id) {
        var card = findCardById(el, id);
        var cr = visibleRect(card);
        if (cr) return { rect: cr, el: card };
      }
      return { rect: r, el: el };
    }
    return null;
  }

  // The live shop card has no data attribute; match a card whose buttons call buy with this id is not
  // possible from the DOM, so fall back to the card whose name matches detail.name when provided.
  function findCardById(panel, id) {
    var byData = panel.querySelector('[data-id="' + id + '"], [data-furniture="' + id + '"]');
    if (byData) return byData.closest(".card") || byData;
    return null;
  }

  function findCardByName(panel, name) {
    if (!name) return null;
    var cards = panel.querySelectorAll(".card");
    for (var i = 0; i < cards.length; i++) {
      var b = cards[i].querySelector("b");
      if (b && b.textContent.trim() === String(name).trim()) return cards[i];
    }
    return null;
  }

  function spawnBuyCoins(layer, sx, sy, tx, ty, n) {
    n = Math.max(0, Math.min(n, BUY_COIN_MAX - buy.live));
    for (var i = 0; i < n; i++) {
      var c = doc.createElement("span");
      c.className = "affx-coin aui-coin";
      // pop up/out from the origin, then arc toward the target (gold display or shop)
      var ang = -Math.PI / 2 + rnd(-1.1, 1.1);
      var spread = rnd(26, 64);
      var px = Math.cos(ang) * spread;
      var py = Math.sin(ang) * spread - 8;
      var qx = px + (tx - sx - px) * 0.3 + rnd(-30, 30);
      var qy = py + (ty - sy - py) * 0.3 - 20;
      var dur = rnd(760, 1000);
      var dly = i * 45 + rnd(0, 30);
      c.style.cssText = "left:" + (sx - layer.__ox) + "px;top:" + (sy - layer.__oy) + "px;" +
        "--px:" + px.toFixed(1) + "px;--py:" + py.toFixed(1) + "px;" +
        "--qx:" + qx.toFixed(1) + "px;--qy:" + qy.toFixed(1) + "px;" +
        "--tx:" + (tx - sx).toFixed(1) + "px;--ty:" + (ty - sy).toFixed(1) + "px;" +
        "--dur:" + Math.round(dur) + "ms;--dly:" + Math.round(dly) + "ms;" +
        "--spin:" + Math.round(rnd(500, 900)) + "ms;";
      c.appendChild(doc.createElement("i"));
      layer.appendChild(c);
      track(c);
      buy.live++;
      (function (node, total) {
        var done = false;
        var finish = function () {
          if (done) return;
          done = true;
          drop(node);
          buy.live = Math.max(0, buy.live - 1);
        };
        node.addEventListener("animationend", function (ev) { if (ev.target === node) finish(); });
        later(finish, total + 400);
      })(c, dur + dly);
    }
    return n;
  }

  /**
   * Purchase pop. detail: { id, price, name?, from?: element|selector }.
   * Coins pop from the shop card (if the House panel is open) toward #gold, or pop around #gold
   * when the shop isn't visible. Toast "−price gold" + "New furniture!" sits under #gold.
   * Reduced motion: toast only (fade, no coins). Effects Low: 3 coins.
   */
  function bought(detail) {
    detail = detail || {};
    if (!doc) return false;
    var price = Math.max(0, Number(detail.price) || 0);
    var layer = domLayer();
    var reduced = reducedMotion();
    var low = effectsLow();
    var vw = root.innerWidth || doc.documentElement.clientWidth || 390;

    var goldEl = doc.querySelector(cfg.goldSelector);
    var gr = visibleRect(goldEl);
    var gx = gr ? (gr.left + gr.right) / 2 : vw - 36;
    var gy = gr ? (gr.top + gr.bottom) / 2 : 32;

    var shop = shopRect(detail);
    if (shop && detail.name && shop.el && shop.el.id === "panel-house") {
      var card = findCardByName(shop.el, detail.name);
      var cr = visibleRect(card);
      if (cr) shop = { rect: cr, el: card };
    }

    if (!reduced) {
      var n = low ? 3 : cfg.purchaseCoins;
      if (shop) {
        var sr = shop.rect;
        var sx = sr.left + sr.width / 2;
        var sy = sr.top + Math.min(sr.height / 2, 60);
        // keep the origin on screen (sheet can be partly scrolled)
        var vh = root.innerHeight || 844;
        sy = Math.max(20, Math.min(vh - 20, sy));
        spawnBuyCoins(layer, sx, sy, gx, gy, n);
      } else {
        // pop around the gold display: coins jump out and fall back into it
        spawnBuyCoins(layer, gx, gy + 10, gx, gy, n);
      }
      if (goldEl && gr) {
        later(function () {
          goldEl.classList.remove("affx-gold-spend");
          void goldEl.offsetWidth;
          goldEl.classList.add("affx-gold-spend");
          later(function () { goldEl.classList.remove("affx-gold-spend"); }, 420);
        }, shop ? 760 : 300);
      }
    }

    if (cfg.toast) {
      var toast = doc.createElement("div");
      toast.className = "affx-buy-toast" + (reduced ? " fade" : "");
      var amount = doc.createElement("b");
      amount.className = "affx-buy-amount";
      amount.textContent = "\u2212" + fmtNum(price) + " gold";
      var label = doc.createElement("span");
      label.className = "affx-buy-label";
      label.textContent = "New furniture!";
      toast.appendChild(amount);
      toast.appendChild(label);
      layer.appendChild(toast);
      track(toast);
      var top = gr ? gr.bottom + 6 : 44;
      var anchorRight = gr ? Math.min(vw - 8, gr.right) : vw - 12;
      anchorRight = Math.max(anchorRight, 90);
      toast.style.right = ((layer.__ox + layer.getBoundingClientRect().width) - anchorRight) + "px";
      toast.style.top = (top - layer.__oy) + "px";
      later(function () { drop(toast); }, 2100);
    }
    return true;
  }

  /* ------------------------------------------------------------ wiring */
  var wiring = { wired: false, onPlaced: null, onBought: null };

  function onPlacedEvent(ev) { place((ev && ev.detail) || {}); }
  function onBoughtEvent(ev) { bought((ev && ev.detail) || {}); }

  function wire() {
    if (wiring.wired) return false;
    wiring.wired = true;
    wiring.onPlaced = onPlacedEvent;
    wiring.onBought = onBoughtEvent;
    root.addEventListener("acorn:furniture-placed", wiring.onPlaced);
    root.addEventListener("acorn:furniture-bought", wiring.onBought);
    return true;
  }

  function unwire() {
    if (!wiring.wired) return false;
    wiring.wired = false;
    if (wiring.onPlaced) root.removeEventListener("acorn:furniture-placed", wiring.onPlaced);
    if (wiring.onBought) root.removeEventListener("acorn:furniture-bought", wiring.onBought);
    wiring.onPlaced = wiring.onBought = null;
    return true;
  }

  function configure(opts) {
    opts = opts || {};
    for (var k in opts) if (Object.prototype.hasOwnProperty.call(opts, k) && k in cfg) cfg[k] = opts[k];
    return api;
  }

  function clear() {
    poofs.length = 0;
    bounces.length = 0;
    for (var i = 0; i < buy.timers.length; i++) root.clearTimeout(buy.timers[i]);
    buy.timers = [];
    buy.nodes.slice().forEach(drop);
    buy.live = 0;
  }

  /* ------------------------------------------------------------ camera helpers */
  // Same mapping as app.js pointerdown on #stage:
  //   worldX = screenX + camX ;  worldY = screenY + camY - drop
  function camOf(cam) {
    cam = cam || {};
    return { camX: Number(cam.camX) || 0, camY: Number(cam.camY) || 0, drop: Number(cam.drop) || 0 };
  }
  function worldToScreen(x, y, cam) {
    var c = camOf(cam);
    return { x: x - c.camX, y: y - c.camY + c.drop };
  }
  function screenToWorld(sx, sy, cam) {
    var c = camOf(cam);
    return { x: sx + c.camX, y: sy + c.camY - c.drop };
  }

  var api = {
    version: "1.1.0",
    draw: draw,
    bounce: bounce,
    applyBounce: applyBounce,
    place: place,
    bought: bought,
    wire: wire,
    unwire: unwire,
    isWired: function () { return wiring.wired; },
    configure: configure,
    config: cfg,
    clear: clear,
    worldToScreen: worldToScreen,
    screenToWorld: screenToWorld,
    pieceBox: pieceBox,
    reducedMotion: reducedMotion,
    effectsLow: effectsLow,
    activePoofs: function () { return poofs.length; },
  };
  // If the file is included twice, keep the first instance (and its listeners) instead of doubling events.
  if (root.AcornFurnFX && root.AcornFurnFX.draw) return;
  root.AcornFurnFX = api;
  if (typeof module === "object" && module.exports) module.exports = api;
  wire();   // auto-wire on load (idempotent)
})(typeof window !== "undefined" ? window : globalThis);
