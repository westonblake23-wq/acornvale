/*!
 * Acornvale title screen  -  window.AcornTitle   (title-screen.js v1.5.0)
 * Pairs with title-screen.css. Classic script, no dependencies, no external images.
 *
 *   AcornTitle.show({ onStart, version, ...art/behaviour options })   -> handle { hide, ready, element }
 *   AcornTitle.hide({ instant })                                     -> Promise (resolves when removed)
 *   AcornTitle.isShown() / setVersion(v) / flash(classOrIndex) / preload(opts) / state()
 *
 * Art is swappable (the hero, effects and particle layers never depend on it):
 *   logoSrc        URL of a logo image (PNG/SVG/WebP, transparent). Default: /img/title-logo.png if that file exists,
 *                  otherwise the drawn CSS/SVG ACORNVALE logo.
 *   backgroundSrc  URL (or { portrait, landscape }) of a backdrop. Default: /img/title-bg.png if it exists, otherwise the
 *                  live game's anime world backdrop (world-bg.js, `world`, default "orchard"), otherwise a drawn sunset scene.
 *   autoArt:false / artBase  turn the /img/ probing off or point it elsewhere.
 *   backgroundHorizon  0..1 fraction of the height where the heroes stand (default .745 portrait / .80 landscape)
 *
 * See README.md for every option.
 */
(function (root) {
  "use strict";
  var doc = root.document;
  var VERSION = "1.5.0";
  var TAU = Math.PI * 2;

  var DEFAULTS = {
    onStart: null,            // () => void, called once on tap / click / any key
    version: "",              // small label under the prompt, e.g. "v32"
    tagline: "A tiny idle realm. Your hero keeps fighting while you live your day.",
    prompt: "",               // "" = "Tap to Start" on touch, "Click to Start" (+ "or press any key") with a mouse
    logoSrc: "",              // custom logo image URL. "" = auto: /img/title-logo.png if it exists, else the drawn logo
    emblem: "auto",           // small acorn crest above the logo: "auto" (only with the drawn logo) | true | false
    autoArt: true,            // false = never probe artBase for title-logo.png / title-bg.png
    artBase: "/img/",         // where Art's drop-in files live (title-logo.png, title-bg.png)
    logoAlt: "Acornvale",
    backgroundSrc: { portrait: "/img/title-bg-portrait-v9.jpg", landscape: "/img/title-bg-wide-v9.jpg" },
    backgroundVideo: { portrait: "/img/title-bg-v9-web.mp4", landscape: "/img/title-bg-wide-v9-web.mp4" },
    backgroundHorizon: 0,     // 0 = auto
    scene: "auto",            // "auto" (image > world-bg > drawn) | "drawn" (always the built-in drawn sunset scene)
    world: "orchard",         // world-bg id: clover | orchard | hollow | glass | spire | guild
    worlds: null,             // optional array of world ids to dip-cycle through (default: just `world`)
    worldHoldMs: 14000,
    heroes: true,             // false = no heroes (and no skill flashes)
    heroEffects: true,        // false = heroes idle only, no skill / god-attack flashes
    classes: null,            // subset / order of ["Warrior","Mage","Archer","Thief"]
    particles: true,          // leaves, acorns, sparkles
    rays: true,               // soft light rays
    effects: "high",          // "high" | "low" (fewer particles, 1x canvas)
    adaptive: true,           // drop to "low" by itself if frames stay slow (> ~34 ms average)
    reducedMotion: "auto",    // "auto" (prefers-reduced-motion) | true | false
    transition: "fade",       // "fade" | "wipe" when leaving
    hideOnStart: true,        // false = you call AcornTitle.hide() yourself
    anyKey: true,
    parent: null,             // element to render in (default: <body>, fixed full-screen)
    zIndex: 50,
    modules: "/js/",          // base URL of world-bg.js / look.js / hero-anim.js, or { WorldBG, AcornLook, HeroAnim } objects/URLs
    onReady: null             // () => void, once the backdrop is painted and the intro starts
  };

  var HERO_DEFS = [
    { cls: "Warrior", weapon: { id: "god-scythe", tier: "god", element: "none" }, face: 1, row: 0, dx: -1.5, off: 0,
      look: { body: "male", skin: "#f5c9a0", hair: "#c0392b", hairStyle: "spiky", eyes: "#4a7bd0", eyeStyle: "fierce", outfit: "tunic", outfitColor: "#c0392b" } },
    { cls: "Mage", weapon: { id: "god-staff", tier: "god", element: "none" }, face: 1, row: 1, dx: -0.5, off: 700,
      look: { body: "female", skin: "#ffe0c4", hair: "#7b4bb3", hairStyle: "long", eyes: "#9b59b6", eyeStyle: "gentle", outfit: "robe", outfitColor: "#2980b9" } },
    { cls: "Archer", weapon: { id: "heavenly-bow", tier: "god", element: "none" }, face: -1, row: 1, dx: 0.5, off: 1500,
      look: { body: "female", skin: "#eab88f", hair: "#3aa57a", hairStyle: "ponytail", eyes: "#3aa57a", eyeStyle: "sharp", outfit: "blouse", outfitColor: "#27ae60" } },
    { cls: "Thief", weapon: { id: "god-daggers", tier: "god", element: "none" }, face: -1, row: 0, dx: 1.5, off: 2300,
      look: { body: "male", skin: "#e0a878", hair: "#1f2a5a", hairStyle: "short", eyes: "#e86fa0", eyeStyle: "sharp", outfit: "cloak", outfitColor: "#8e44ad" } }
  ];
  // skills the flash rotates through (the first entry per class is that class's default skill)
  var FLASH_SKILLS = { Warrior: ["crescent", "whirlwind"], Mage: ["bloom", "spirits"], Archer: ["gale", "rain"], Thief: ["flurry", "kunai"] };

  var RAY_ORIGIN = { orchard: [0.28, 0.5], clover: [0.8, 0.12], hollow: [0.5, 0.4], glass: [0.2, 0.1], spire: [0.65, 0.12], guild: [0.45, 0.45] };

  var S = null;            // the one live title screen (or null)
  var modCache = {};       // key -> Promise<{WorldBG, AcornLook, HeroAnim}>

  /* ------------------------------------------------------------------ small helpers */
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function easeOutBack(t) { var c1 = 1.9, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); }
  function rng(seed) { var s = seed >>> 0 || 1; return function () { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
  function el(tag, cls, html) { var n = doc.createElement(tag); if (cls) n.className = cls; if (html != null) n.innerHTML = html; return n; }
  function makeCanvas(w, h) { var c = doc.createElement("canvas"); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; }
  function warn(msg, e) { try { console.warn("[AcornTitle] " + msg, e || ""); } catch (_) { /* ignore */ } }
  function assign(a, b) { for (var k in b) if (Object.prototype.hasOwnProperty.call(b, k) && b[k] !== undefined) a[k] = b[k]; return a; }

  function prefersReduced(opt) {
    if (opt === true || opt === false) return opt;
    try { return !!(root.matchMedia && root.matchMedia("(prefers-reduced-motion: reduce)").matches); } catch (e) { return false; }
  }
  function hasMouse() {
    try { return !!(root.matchMedia && root.matchMedia("(hover: hover) and (pointer: fine)").matches); } catch (e) { return false; }
  }

  /* ------------------------------------------------------------------ optional game modules */
  function loadOne(spec, base, file) {
    if (spec && typeof spec === "object") return Promise.resolve(spec);
    var url = typeof spec === "string" && spec ? spec : base + file;
    try { url = new URL(url, doc.baseURI).href; } catch (e) { /* keep */ }
    return import(url).catch(function (e) { warn("could not load " + url + " (continuing without it)", e); return null; });
  }
  function loadModules(opts) {
    var m = opts.modules, base = "/js/", spec = {};
    if (typeof m === "string") base = m.replace(/\/?$/, "/"); else if (m && typeof m === "object") spec = m;
    var key = JSON.stringify([base, typeof spec.WorldBG === "string" ? spec.WorldBG : !!spec.WorldBG, typeof spec.AcornLook === "string" ? spec.AcornLook : !!spec.AcornLook, typeof spec.HeroAnim === "string" ? spec.HeroAnim : !!spec.HeroAnim]);
    var hasObj = (spec.WorldBG && typeof spec.WorldBG === "object") || (spec.AcornLook && typeof spec.AcornLook === "object") || (spec.HeroAnim && typeof spec.HeroAnim === "object");
    if (!hasObj && modCache[key]) return modCache[key];
    // look.js first: hero-anim reads globalThis.AcornLook for weapon metrics
    var p = loadOne(spec.AcornLook, base, "look.js").then(function (look) {
      return Promise.all([loadOne(spec.HeroAnim, base, "hero-anim.js"), (opts.backgroundSrc || opts.scene === "drawn") ? null : loadOne(spec.WorldBG, base, "world-bg.js")]).then(function (r) {
        return {
          AcornLook: (look && (look.default || look)) || root.AcornLook || null,
          HeroAnim: (r[0] && (r[0].drawHeroAnim ? r[0] : r[0].default)) || root.HeroAnim || null,
          WorldBG: (opts.backgroundSrc || opts.scene === "drawn") ? null : ((r[1] && (r[1].drawBack ? r[1] : r[1].default)) || root.AcornWorldBG || null)
        };
      });
    });
    if (!hasObj) modCache[key] = p;
    return p;
  }

  /* ------------------------------------------------------------------ sprites (drawn once) */
  var sprites = null;
  function buildSprites() {
    if (sprites) return sprites;
    var out = { leaves: [], acorn: null, spark: null, glow: null };
    var leafCols = [["#ff9a3c", "#c85a1c"], ["#e0553a", "#8f2a1c"], ["#ffd56a", "#c9902a"], ["#9fd05a", "#4f8f3a"], ["#ffb25a", "#b8641c"]];
    leafCols.forEach(function (c) {
      var cv = makeCanvas(40, 40), g = cv.getContext("2d"); g.scale(2, 2);
      // v1.5 cel shading: flat base + hard shadow band, bold ink outline
      var leafPath = function () { g.beginPath(); g.moveTo(2, 10); g.quadraticCurveTo(10, -1, 18, 10); g.quadraticCurveTo(10, 21, 2, 10); g.closePath(); };
      g.fillStyle = c[0]; leafPath(); g.fill();
      g.save(); leafPath(); g.clip(); g.fillStyle = c[1]; g.fillRect(0, 10.6, 20, 12); g.fillStyle = "rgba(255,255,255,.35)"; g.fillRect(5, 4.2, 6, 1.4); g.restore();
      g.strokeStyle = "#2a0d06"; g.lineWidth = 1.4; g.lineJoin = "round"; leafPath(); g.stroke();
      g.strokeStyle = "rgba(60,25,8,.55)"; g.lineWidth = 0.9; g.beginPath(); g.moveTo(3, 10); g.lineTo(17, 10); g.moveTo(9, 10); g.lineTo(12, 5.5); g.moveTo(9, 10); g.lineTo(12, 14.5); g.stroke();
      out.leaves.push(cv);
    });
    var a = makeCanvas(40, 48), ag = a.getContext("2d"); ag.scale(2, 2);
    ag.lineJoin = "round"; ag.strokeStyle = "#3a1d08"; ag.lineWidth = 1.6;
    ag.fillStyle = "#6d3b17"; ag.fillRect(9.2, 1, 1.8, 4);
    var ng = ag.createLinearGradient(3, 10, 17, 22); ng.addColorStop(0, "#ffdc8c"); ng.addColorStop(0.55, "#e9a043"); ng.addColorStop(1, "#b3641e");
    ag.fillStyle = ng; ag.beginPath(); ag.moveTo(3.6, 11); ag.bezierCurveTo(3.6, 18, 7, 22.5, 10, 23.4); ag.bezierCurveTo(13, 22.5, 16.4, 18, 16.4, 11); ag.closePath(); ag.fill(); ag.stroke();
    var cg = ag.createLinearGradient(0, 4, 0, 12); cg.addColorStop(0, "#b9743a"); cg.addColorStop(1, "#6d3b17");
    ag.fillStyle = cg; ag.beginPath(); ag.moveTo(2, 11.4); ag.bezierCurveTo(1.4, 6, 5, 3.6, 10, 3.6); ag.bezierCurveTo(15, 3.6, 18.6, 6, 18, 11.4); ag.bezierCurveTo(14, 13, 6, 13, 2, 11.4); ag.fill(); ag.stroke();
    ag.fillStyle = "rgba(255,255,255,.4)"; ag.beginPath(); ag.ellipse(7, 16, 1.2, 3.2, 0.2, 0, TAU); ag.fill();
    out.acorn = a;
    var s = makeCanvas(48, 48), sg = s.getContext("2d"); sg.scale(2, 2);
    var rg = sg.createRadialGradient(12, 12, 0, 12, 12, 12); rg.addColorStop(0, "rgba(255,244,190,.9)"); rg.addColorStop(0.35, "rgba(255,214,110,.35)"); rg.addColorStop(1, "rgba(255,200,80,0)");
    sg.fillStyle = rg; sg.fillRect(0, 0, 24, 24);
    sg.fillStyle = "#fffbe8"; sg.beginPath();
    sg.moveTo(12, 1); sg.quadraticCurveTo(12.8, 11.2, 23, 12); sg.quadraticCurveTo(12.8, 12.8, 12, 23); sg.quadraticCurveTo(11.2, 12.8, 1, 12); sg.quadraticCurveTo(11.2, 11.2, 12, 1); sg.fill();
    out.spark = s;
    // v1.5: fine 4-point glint (crisp core + hairline cross), used for the extra fine sparkles
    var f = makeCanvas(32, 32), fg = f.getContext("2d"); fg.scale(2, 2);
    fg.strokeStyle = "rgba(255,246,214,.75)"; fg.lineWidth = 0.6; fg.beginPath(); fg.moveTo(8, 0.5); fg.lineTo(8, 15.5); fg.moveTo(0.5, 8); fg.lineTo(15.5, 8); fg.stroke();
    fg.fillStyle = "#fffdf2"; fg.beginPath(); fg.moveTo(8, 3); fg.quadraticCurveTo(8.5, 7.5, 13, 8); fg.quadraticCurveTo(8.5, 8.5, 8, 13); fg.quadraticCurveTo(7.5, 8.5, 3, 8); fg.quadraticCurveTo(7.5, 7.5, 8, 3); fg.fill();
    out.fine = f;
    // v1.5: sakura petals, cel-shaded (base + hard shadow band), ink outline
    out.petals = [["#ffc4d2", "#ef8aa5"], ["#ffd8e2", "#f39ab2"], ["#ff9fb6", "#d9567a"]].map(function (c) {
      var cv = makeCanvas(36, 36), g = cv.getContext("2d"); g.scale(2, 2);
      var path = function () { g.beginPath(); g.moveTo(9, 16.5); g.bezierCurveTo(2.5, 12, 2.5, 4.5, 6.5, 2); g.lineTo(9, 4.2); g.lineTo(11.5, 2); g.bezierCurveTo(15.5, 4.5, 15.5, 12, 9, 16.5); g.closePath(); };
      g.fillStyle = c[0]; path(); g.fill();
      g.save(); path(); g.clip(); g.fillStyle = c[1]; g.beginPath(); g.moveTo(9, 4); g.lineTo(18, 6); g.lineTo(18, 18); g.lineTo(9, 18); g.closePath(); g.fill();
      g.fillStyle = "rgba(255,255,255,.6)"; g.fillRect(5.2, 5.5, 1.3, 4); g.restore();
      g.strokeStyle = "#5a1426"; g.lineWidth = 1.2; g.lineJoin = "round"; path(); g.stroke();
      return cv;
    });
    // v1.5: out-of-focus foreground bokeh (soft disc + faint rim), drawn big and faint near the edges
    var b = makeCanvas(96, 96), bg = b.getContext("2d");
    var bgr = bg.createRadialGradient(48, 48, 0, 48, 48, 46); bgr.addColorStop(0, "rgba(255,190,205,.55)"); bgr.addColorStop(0.72, "rgba(255,170,190,.42)"); bgr.addColorStop(0.9, "rgba(255,226,236,.6)"); bgr.addColorStop(1, "rgba(255,200,215,0)");
    bg.fillStyle = bgr; bg.beginPath(); bg.arc(48, 48, 46, 0, TAU); bg.fill();
    out.bokeh = b;
    sprites = out;
    return out;
  }

  /* ------------------------------------------------------------------ drawn fallback scene */
  function buildFallbackScene(W, H, horizonY, dpr) {
    var cv = makeCanvas(W * dpr, H * dpr), g = cv.getContext("2d"); g.scale(dpr, dpr);
    var r = rng(77);
    var sky = g.createLinearGradient(0, 0, 0, horizonY);
    sky.addColorStop(0, "#3b2a6b"); sky.addColorStop(0.35, "#b5679a"); sky.addColorStop(0.7, "#f39a68"); sky.addColorStop(1, "#ffd9a0");
    g.fillStyle = sky; g.fillRect(0, 0, W, H);
    var sx = W * 0.3, sy = horizonY * 0.78;
    var sun = g.createRadialGradient(sx, sy, 0, sx, sy, Math.max(W, H) * 0.45);
    sun.addColorStop(0, "rgba(255,248,210,.95)"); sun.addColorStop(0.08, "rgba(255,236,170,.8)"); sun.addColorStop(0.4, "rgba(255,190,110,.25)"); sun.addColorStop(1, "rgba(255,170,90,0)");
    g.fillStyle = sun; g.fillRect(0, 0, W, H);
    g.fillStyle = "#fffbe8"; g.beginPath(); g.arc(sx, sy, Math.min(W, H) * 0.05, 0, TAU); g.fill();
    function hills(base, amp, col, seed) {
      var q = rng(seed); var ph = [q() * 6, q() * 6, q() * 6];
      g.fillStyle = col; g.beginPath(); g.moveTo(0, H);
      for (var x = 0; x <= W; x += 6) g.lineTo(x, base - amp * (0.5 + 0.3 * Math.sin(x / W * 5 + ph[0]) + 0.2 * Math.sin(x / W * 11 + ph[1]) + 0.1 * Math.sin(x / W * 23 + ph[2])));
      g.lineTo(W, H); g.closePath(); g.fill();
    }
    hills(horizonY - 8, H * 0.14, "#8a5aa0", 3);
    hills(horizonY + 2, H * 0.09, "#6a7a4c", 4);
    hills(horizonY + 8, H * 0.05, "#4f8f45", 5);
    // acorn trees framing both sides
    function tree(x, base, s, flip) {
      g.save(); g.translate(x, base); g.scale(flip ? -s : s, s);
      g.fillStyle = "#4a2c18"; g.beginPath(); g.moveTo(-12, 0); g.quadraticCurveTo(-8, -90, -20, -170); g.lineTo(26, -170); g.quadraticCurveTo(10, -90, 18, 0); g.closePath(); g.fill();
      var cols = ["#2f6b34", "#3f8a42", "#58a24f", "#7cbc5c"];
      for (var i = 0; i < 24; i++) { var a = r() * TAU, d = 20 + r() * 78; g.fillStyle = cols[i % 4]; g.beginPath(); g.arc(Math.cos(a) * d * 1.2 + 4, -190 + Math.sin(a) * d * 0.8, 34 + r() * 24, 0, TAU); g.fill(); }
      for (var j = 0; j < 9; j++) { var ax = (r() - 0.5) * 190, ay = -190 + (r() - 0.4) * 110; g.fillStyle = "#e9a043"; g.strokeStyle = "#3a1d08"; g.lineWidth = 1.5; g.beginPath(); g.ellipse(ax, ay, 6, 8, 0, 0, TAU); g.fill(); g.stroke(); g.fillStyle = "#6d3b17"; g.beginPath(); g.ellipse(ax, ay - 5, 7, 4, 0, Math.PI, TAU); g.fill(); g.stroke(); }
      g.restore();
    }
    var k = clamp(H / 760, 0.7, 1.6);
    tree(W * 0.02, horizonY + 14, 1.5 * k, false);
    tree(W * 0.99, horizonY + 18, 1.3 * k, true);
    var gr = g.createLinearGradient(0, horizonY, 0, H);
    gr.addColorStop(0, "#5aa84e"); gr.addColorStop(0.04, "#3f8a42"); gr.addColorStop(0.12, "#6a4a2a"); gr.addColorStop(1, "#2a160c");
    g.fillStyle = gr; g.fillRect(0, horizonY + 4, W, H);
    g.fillStyle = "#8fd070"; g.fillRect(0, horizonY + 2, W, 3);
    for (var t = 0; t < W; t += 9) { var hh = 5 + r() * 9; g.fillStyle = r() < 0.5 ? "#7cc46e" : "#a6dc8a"; g.beginPath(); g.moveTo(t, horizonY + 4); g.lineTo(t + 2, horizonY + 4 - hh); g.lineTo(t + 5, horizonY + 4); g.fill(); }
    return cv;
  }

  /* ------------------------------------------------------------------ logo + emblem markup */
  function logoSVG() {
    var F = 60, GAP = 3, adv = [0.711, 0.631, 0.721, 0.604, 0.67, 0.728, 0.711, 0.569, 0.603], word = "ACORNVALE";
    var total = adv.reduce(function (a, b) { return a + b; }, 0) * F + GAP * 8, x = (400 - total) / 2, Y = 90;
    var fam = "Fredoka, 'Fredoka One', 'Trebuchet MS', sans-serif";
    function letters(cls, extra) {
      var xx = x, s = "";
      for (var i = 0; i < word.length; i++) { var w = adv[i] * F; s += '<text x="' + (xx + w / 2).toFixed(1) + '" y="' + Y + '" class="' + cls + '"' + (extra || "") + ">" + word[i] + "</text>"; xx += w + GAP; }
      return s;
    }
    var common = ' font-family="' + fam + '" font-weight="800" font-size="' + F + '" text-anchor="middle" stroke-linejoin="round" stroke-linecap="round"';
    var xx = x, groups = "";
    for (var i = 0; i < word.length; i++) {
      var w = adv[i] * F, cx = (xx + w / 2).toFixed(1), ch = word[i];
      groups += '<g class="at-l" style="--i:' + i + '">' +
        '<text x="' + cx + '" y="' + (Y + 7) + '"' + common + ' fill="#070405" stroke="#070405" stroke-width="16">' + ch + "</text>" +
        '<text x="' + cx + '" y="' + Y + '"' + common + ' fill="#070405" stroke="#070405" stroke-width="15">' + ch + "</text>" +
        '<text x="' + cx + '" y="' + Y + '"' + common + ' fill="#a3142a" stroke="#a3142a" stroke-width="11.5">' + ch + "</text>" +
        '<text x="' + cx + '" y="' + Y + '"' + common + ' fill="#070405" stroke="#070405" stroke-width="7.5">' + ch + "</text>" +
        '<text x="' + cx + '" y="' + Y + '"' + common + ' fill="#e8b54a" stroke="#e8b54a" stroke-width="4.5">' + ch + "</text>" +
        '<text x="' + cx + '" y="' + Y + '"' + common + ' fill="url(#at-g-fill)">' + ch + "</text>" +
        '<text x="' + (+cx - 0.8) + '" y="' + (Y - 0.8) + '"' + common + ' fill="none" stroke="rgba(255,255,255,.55)" stroke-width="1.3">' + ch + "</text>" +
        "</g>";
      xx += w + GAP;
    }
    var maskText = "";
    xx = x;
    for (var j = 0; j < word.length; j++) { var w2 = adv[j] * F; maskText += '<text x="' + (xx + w2 / 2).toFixed(1) + '" y="' + Y + '"' + common + ' fill="#fff">' + word[j] + "</text>"; xx += w2 + GAP; }
    return '<svg viewBox="0 0 400 130" role="img" aria-label="Acornvale" focusable="false">' +
      "<defs>" +
      '<linearGradient id="at-g-fill" gradientUnits="userSpaceOnUse" x1="0" y1="46" x2="0" y2="92"><stop offset="0" stop-color="#fff6d0"/><stop offset=".4" stop-color="#fff6d0"/><stop offset=".4" stop-color="#ffd15a"/><stop offset=".72" stop-color="#ffd15a"/><stop offset=".72" stop-color="#f0a22a"/><stop offset="1" stop-color="#e08a1a"/></linearGradient>' +
      '<linearGradient id="at-g-shine" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".95"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>' +
      '<mask id="at-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="400" height="130">' + maskText + "</mask>" +
      "</defs>" + groups +
      '<g mask="url(#at-mask)"><rect class="at-shine-rect" x="0" y="30" width="46" height="80" fill="url(#at-g-shine)"/></g>' +
      "</svg>";
  }
  function emblemSVG() {
    return '<svg viewBox="0 0 64 72" aria-hidden="true" focusable="false"><defs>' +
      '<linearGradient id="at-e-nut" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffdc8c"/><stop offset=".45" stop-color="#ffdc8c"/><stop offset=".45" stop-color="#e9a043"/><stop offset=".8" stop-color="#e9a043"/><stop offset=".8" stop-color="#b3641e"/></linearGradient>' +
      '<linearGradient id="at-e-cap" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b9743a"/><stop offset=".55" stop-color="#b9743a"/><stop offset=".55" stop-color="#6d3b17"/></linearGradient></defs>' +
      '<g stroke="#070405" stroke-width="3.2" stroke-linejoin="round">' +
      '<path d="M33 8 C36 1 46 0 52 3 C50 11 41 14 33 8Z" fill="#5bb24f"/>' +
      '<rect x="29.5" y="5" width="5" height="12" rx="2.5" fill="#6d3b17"/>' +
      '<path d="M13 35 C13 53 22 66 32 69.5 C42 66 51 53 51 35Z" fill="url(#at-e-nut)"/>' +
      '<path d="M6 36 C3 20 16 12 32 12 C48 12 61 20 58 36 C45 41 19 41 6 36Z" fill="url(#at-e-cap)"/></g>' +
      '<g fill="#8a4c1c" opacity=".7"><circle cx="16" cy="28" r="1.8"/><circle cx="26" cy="24" r="1.8"/><circle cx="38" cy="24" r="1.8"/><circle cx="48" cy="28" r="1.8"/><circle cx="21" cy="33" r="1.8"/><circle cx="32" cy="30" r="1.8"/><circle cx="43" cy="33" r="1.8"/></g>' +
      '<path d="M12 28 C14 20 22 16 30 16" fill="none" stroke="rgba(255,236,170,.65)" stroke-width="2.4" stroke-linecap="round"/>' +
      '<ellipse cx="22" cy="50" rx="3" ry="8" transform="rotate(14 22 50)" fill="#fff" opacity=".4"/></svg>';
  }

  /* ------------------------------------------------------------------ DOM */
  function makeLogoNode(o) {
    if (o.logoSrc) {
      var wrap = el("div", "at-logo-wrap");
      var iw = el("div", "at-logo-img-wrap");
      var img = el("img", "at-logo-img"); img.alt = o.logoAlt || "Acornvale"; img.decoding = "async"; img.draggable = false; img.src = o.logoSrc;
      var shine = el("div", "at-logo-shine");
      var u = 'url("' + String(o.logoSrc).replace(/"/g, "%22") + '")';
      shine.style.setProperty("-webkit-mask-image", u); shine.style.setProperty("mask-image", u);
      iw.appendChild(img); iw.appendChild(shine); wrap.appendChild(iw);
      return wrap;
    }
    return el("div", "at-logo-wrap", logoSVG());
  }
  function probeImage(url) {
    return new Promise(function (resolve) {
      var img = new root.Image(), done = false;
      function fin(v) { if (!done) { done = true; resolve(v); } }
      img.onload = function () { fin(img.naturalWidth > 0 ? url : null); };
      img.onerror = function () { fin(null); };
      root.setTimeout(function () { fin(null); }, 5000);
      img.src = url;
    });
  }
  function probeArt(o) {
    var base = String(o.artBase || "/img/").replace(/\/?$/, "/");
    return Promise.all([
      o.logoSrc || o.autoArt === false ? null : probeImage(base + "title-logo.png"),
      o.backgroundSrc || o.autoArt === false ? null : probeImage(base + "title-bg.png")
    ]).then(function (r) { return { logo: r[0], bg: r[1] }; });
  }

  function buildDOM(o, reduced) {
    var parent = o.parent || doc.body;
    var rootEl = el("div", "at-root" + (o.parent ? " at-inline" : "") + (reduced ? " at-reduced" : ""));
    rootEl.id = "title-screen";
    rootEl.setAttribute("role", "button");
    rootEl.setAttribute("tabindex", "0");
    rootEl.style.zIndex = String(o.zIndex);
    var mouse = hasMouse();
    var promptText = o.prompt || (mouse ? "Click to Start" : "Tap to Start");
    rootEl.setAttribute("aria-label", "Acornvale. " + promptText);
    var canvas = el("canvas", "at-canvas");
    canvas.setAttribute("aria-hidden", "true");
    var bg = el("div", "at-bg");
    bg.setAttribute("aria-hidden", "true");
    var bleed = el("img", "at-bg-bleed");
    bleed.alt = "";
    bleed.decoding = "async";
    var still = el("img", "at-bg-still");
    still.alt = "";
    still.decoding = "async";
    var vid = el("video", "at-bg-vid");
    vid.autoplay = true;
    vid.muted = true;
    vid.loop = true;
    vid.playsInline = true;
    vid.preload = "auto";
    vid.setAttribute("muted", "");
    vid.setAttribute("playsinline", "");
    vid.setAttribute("webkit-playsinline", "");
    vid.setAttribute("autoplay", "");
    vid.setAttribute("loop", "");
    bg.appendChild(bleed);
    bg.appendChild(still);
    bg.appendChild(vid);
    var vig = el("div", "at-vignette");
    var ui = el("div", "at-ui");
    var top = el("div", "at-top");
    var glow = el("div", "at-glow");
    var emblem = el("div", "at-emblem", emblemSVG());
    var logo = el("div", "at-logo");
    logo.appendChild(makeLogoNode(o));
    if (o.logoSrc && o.emblem !== true || o.emblem === false) rootEl.classList.add("at-custom-logo");
    top.appendChild(emblem); top.appendChild(logo);
    var tag = el("p", "at-tag"); tag.textContent = o.tagline || ""; if (!o.tagline) tag.style.display = "none";
    top.appendChild(tag);
    var bottom = el("div", "at-bottom");
    var prompt = el("div", "at-prompt"); prompt.textContent = promptText;
    if (!o.prompt && mouse) { var sm = el("small"); sm.textContent = "or press any key"; prompt.appendChild(sm); }
    var ver = el("div", "at-version"); ver.textContent = o.version || "";
    bottom.appendChild(prompt); bottom.appendChild(ver);
    ui.appendChild(glow); ui.appendChild(top); ui.appendChild(bottom);
    var flash = el("div", "at-flash");
    rootEl.appendChild(bg); rootEl.appendChild(canvas); rootEl.appendChild(vig); rootEl.appendChild(ui); rootEl.appendChild(flash);
    parent.appendChild(rootEl);
    return { root: rootEl, canvas: canvas, version: ver, prompt: prompt, parent: parent, bg: bg, bleed: bleed, still: still, vid: vid };
  }

  /* ------------------------------------------------------------------ layout */
  function layout() {
    var r = S.root.getBoundingClientRect();
    var W = Math.max(1, Math.round(r.width)), H = Math.max(1, Math.round(r.height));
    var dprMax = S.low ? 1.5 : 2;
    var dpr = Math.min(root.devicePixelRatio || 1, dprMax, Math.sqrt(2.4e6 / (W * H)));
    dpr = Math.max(1, Math.round(dpr * 100) / 100);
    S.W = W; S.H = H; S.dpr = dpr;
    S.canvas.width = Math.round(W * dpr); S.canvas.height = Math.round(H * dpr);
    var portrait = H >= W * 0.95, tall = H < 520;
    var keyArt = !!(S.opts.backgroundSrc && typeof S.opts.backgroundSrc === "object" && S.opts.backgroundSrc.portrait && S.opts.backgroundSrc.landscape);
    if (S.root) S.root.classList.toggle("at-keyart", keyArt);
    var hor = S.opts.backgroundHorizon || (keyArt ? (portrait ? 0.805 : 0.785) : (tall ? 0.8 : portrait ? 0.745 : 0.8));
    S.horizon = hor; S.horizonY = Math.round(H * hor);
    var u = clamp(Math.min(W / 390, H / 700), 0.5, 2.4);
    S.u = u;
    placeHeroes();
    initStars();
    // static layers
    S.fallback = null; S.bgImg = pickBackgroundImage();
    syncKeyArt();
    S.rays = S.opts.rays ? buildRays() : null;
    S.dirty = true;
    if (S.reducedStatic) renderOnce();
  }

  // All four classes stay on screen, including a 390-wide phone. Back row is smaller and higher.
  function placeHeroes() {
    var list = S.heroes;
    if (!list.length) return;
    var W = S.W, H = S.H;
    var portrait = H >= W * 0.95;
    var narrow = W < 860;
    var keyArt = !!(S.opts.backgroundSrc && typeof S.opts.backgroundSrc === "object");
    var logoClear = keyArt ? H * (portrait ? 0.66 : 0.64) : H * (portrait ? 0.33 : 0.38);
    var room = Math.max(64, S.horizonY - logoClear);
    var kWant = narrow ? clamp(W / 430, 0.78, 1.2) : clamp(Math.min(W / 980, H / 560), 1.15, 1.95);
    var k = Math.max(0.7, Math.min(kWant, room / 92));
    var backLift = narrow ? 26 : 34;
    var frontDrop = narrow ? 10 : 18;
    var byClass = {};
    list.forEach(function (h) { byClass[h.cls] = h; });
    var party = byClass.Warrior && byClass.Mage && byClass.Archer && byClass.Thief && list.length === 4;
    if (party) {
      var span = Math.min(W * 0.34, 460);
      var wide = { Warrior: -0.5, Mage: -0.16, Archer: 0.16, Thief: 0.5 };
      var phone = { Warrior: 0.20, Mage: 0.37, Archer: 0.64, Thief: 0.81 };
      var face = { Warrior: -1, Mage: 1, Archer: -1, Thief: 1 };
      list.forEach(function (h) {
        var back = h.cls === "Warrior" || h.cls === "Thief";
        h.k = k * (back ? 0.88 : 1);
        h.x = narrow ? W * phone[h.cls] : W / 2 + wide[h.cls] * span;
        h.y = S.horizonY + (back ? -backLift : frontDrop);
        h.face = face[h.cls];
      });
      return;
    }
    var n = list.length;
    list.forEach(function (h, i) {
      var t = n === 1 ? 0.5 : i / (n - 1);
      var back = i % 2 === 0;
      var inset = narrow ? 0.16 : 0.28;
      h.x = W * (inset + t * (1 - inset * 2));
      h.y = S.horizonY + (back ? -backLift : frontDrop);
      h.k = k * (back ? 0.88 : 1);
      h.face = n === 1 ? 1 : (h.x < W / 2 ? -1 : 1);
    });
  }

  function buildRays() {
    var W = S.W, H = S.H, dpr = S.dpr, o = RAY_ORIGIN[S.world] || [0.5, 0.3];
    if (S.bgImgSpec) o = [0.5, 0.28];
    var ox = W * o[0], oy = H * o[1] * (S.bgImgSpec ? 1 : 1);
    var cv = makeCanvas(W * dpr, H * dpr), g = cv.getContext("2d"); g.scale(dpr, dpr);
    var r = rng(11), n = 9, len = Math.hypot(W, H) * 1.1;
    for (var i = 0; i < n; i++) {
      var a = -Math.PI * 0.95 + (i + r() * 0.6) * (Math.PI * 0.95 / n) * 1.9 + 0.25, wdt = 0.05 + r() * 0.1;
      var gr = g.createRadialGradient(ox, oy, 10, ox, oy, len);
      gr.addColorStop(0, "rgba(255,238,185," + (0.2 + r() * 0.12).toFixed(3) + ")"); gr.addColorStop(0.55, "rgba(255,225,160,.07)"); gr.addColorStop(1, "rgba(255,225,160,0)");
      g.fillStyle = gr; g.beginPath(); g.moveTo(ox, oy); g.lineTo(ox + Math.cos(a - wdt) * len, oy + Math.sin(a - wdt) * len); g.lineTo(ox + Math.cos(a + wdt) * len, oy + Math.sin(a + wdt) * len); g.closePath(); g.fill();
    }
    cv.__ox = ox; cv.__oy = oy;
    return cv;
  }

  function pickBackgroundImage() {
    var spec = S.opts.backgroundSrc, src = "";
    S.bgImgSpec = !!spec;
    if (!spec) return null;
    if (typeof spec === "string") src = spec;
    else src = (S.W >= S.H ? (spec.landscape || spec.portrait) : (spec.portrait || spec.landscape)) || "";
    if (!src) return null;
    if (S.bgImgCache && S.bgImgCache.src === src) return S.bgImgCache.img;
    var img = new root.Image(); img.decoding = "async"; img.onload = function () { S.dirty = true; if (S.reducedStatic) renderOnce(); }; img.onerror = function () { warn("backgroundSrc failed to load: " + src); S.bgImgFailed = true; S.dirty = true; };
    img.src = src;
    S.bgImgCache = { src: src, img: img };
    return img;
  }

  /* ------------------------------------------------------------------ particles */
  function initParticles() {
    var low = S.low || S.reduced;
    var nLeaf = low ? 8 : 15, nAcorn = low ? 2 : 5, nSpark = low ? 10 : 24;
    var r = rng(2026), P = { leaves: [], acorns: [], sparks: [], petals: [], fine: [], bokeh: [] };
    var nPetal = low ? 6 : 16, nFine = low ? 8 : 30, nBokeh = low ? 0 : 2;
    for (var pi = 0; pi < nPetal; pi++) P.petals.push({ x: r(), y: r(), vy: 34 + r() * 34, vx: 26 + r() * 30, sway: 0.8 + r() * 1.2, ph: r() * TAU, rot: r() * TAU, vr: (r() - 0.5) * 3.2, size: 8 + r() * 8, spr: pi % 3, far: pi % 3 === 0 });
    for (var fi = 0; fi < nFine; fi++) P.fine.push({ x: r(), y: r() * 0.95, f: 1.2 + r() * 2.2, ph: r() * TAU, size: 3 + r() * 5 });
    for (var bi = 0; bi < nBokeh; bi++) P.bokeh.push({ x: [0.04, 0.97][bi], y: [0.93, 0.88][bi], ph: r() * TAU, size: 80 + r() * 40 });
    for (var i = 0; i < nLeaf; i++) P.leaves.push({ x: r(), y: r(), vy: 22 + r() * 30, vx: 12 + r() * 22, sway: 0.7 + r() * 1.1, ph: r() * TAU, rot: r() * TAU, vr: (r() - 0.5) * 2.4, size: 11 + r() * 12, spr: i % 5, far: i % 3 === 0 });
    for (var j = 0; j < nAcorn; j++) P.acorns.push({ x: r(), y: r(), vy: 38 + r() * 26, vx: 4 + r() * 8, ph: r() * TAU, rot: r() * TAU, vr: (r() - 0.5) * 3, size: 15 + r() * 7 });
    for (var k = 0; k < nSpark; k++) P.sparks.push({ x: r(), y: r() * 0.9, f: 0.9 + r() * 1.6, ph: r() * TAU, size: 6 + r() * 11 });
    S.P = P;
  }
  function stepParticles(dt) {
    var P = S.P, W = S.W, H = S.H, t = S.t / 1000;
    for (var i = 0; i < P.leaves.length; i++) {
      var l = P.leaves[i];
      l.y += l.vy * dt / H; l.x += (l.vx + Math.sin(t * l.sway + l.ph) * 18) * dt / W; l.rot += l.vr * dt;
      if (l.y > 1.06) { l.y = -0.06; l.x = Math.random(); }
      if (l.x > 1.06) l.x = -0.06;
    }
    for (var pi = 0; pi < P.petals.length; pi++) {
      var p = P.petals[pi];
      p.dx = (p.vx + Math.sin(t * p.sway + p.ph) * 26); p.dy = p.vy + Math.cos(t * p.sway * 0.7 + p.ph) * 10;
      p.y += p.dy * dt / H; p.x += p.dx * dt / W; p.rot += p.vr * dt;
      if (p.y > 1.06) { p.y = -0.06; p.x = Math.random() * 0.9 - 0.1; }
      if (p.x > 1.08) p.x = -0.08;
    }
    for (var j = 0; j < P.acorns.length; j++) {
      var a = P.acorns[j];
      a.y += a.vy * dt / H; a.x += (a.vx + Math.sin(t * 0.9 + a.ph) * 8) * dt / W; a.rot += a.vr * dt;
      if (a.y > 1.06) { a.y = -0.08; a.x = Math.random(); }
      if (a.x > 1.06) a.x = -0.06;
    }
  }
  function drawLeaves(ctx, far) {
    var P = S.P, W = S.W, H = S.H, sp = sprites, t = S.t / 1000;
    for (var i = 0; i < P.leaves.length; i++) {
      var l = P.leaves[i]; if (l.far !== far) continue;
      var sz = l.size * S.u * (far ? 0.7 : 1), flip = 0.45 + 0.55 * Math.abs(Math.sin(t * 1.3 + l.ph));
      ctx.save(); ctx.translate(l.x * W, l.y * H); ctx.rotate(l.rot); ctx.scale(1, flip); ctx.globalAlpha = far ? 0.6 : 0.95;
      ctx.drawImage(sp.leaves[l.spr], -sz / 2, -sz / 2, sz, sz); ctx.restore();
    }
  }
  function drawAcorns(ctx) {
    var P = S.P, W = S.W, H = S.H, sp = sprites;
    for (var j = 0; j < P.acorns.length; j++) {
      var a = P.acorns[j], sz = a.size * S.u;
      ctx.save(); ctx.translate(a.x * W, a.y * H); ctx.rotate(Math.sin(a.rot) * 0.6); ctx.drawImage(sp.acorn, -sz * 0.42, -sz * 0.5, sz * 0.84, sz); ctx.restore();
    }
  }
  // v1.5: petals with a cheap motion blur (2 fading ghost copies behind the velocity); far ones smaller + dimmer
  function drawPetals(ctx, far) {
    var P = S.P, W = S.W, H = S.H, sp = sprites, t = S.t / 1000, still = S.reduced, ghosts = (S.low || still) ? 0 : 2;
    if (!P.petals) return;
    for (var i = 0; i < P.petals.length; i++) {
      var p = P.petals[i]; if (p.far !== far) continue;
      var sz = p.size * S.u * (far ? 0.7 : 1.1), flip = 0.35 + 0.65 * Math.abs(Math.sin(t * 1.7 + p.ph)), img = sp.petals[p.spr];
      var x = p.x * W, y = p.y * H, vx = (p.dx || 30) * 0.045, vy = (p.dy || 40) * 0.045;
      for (var g = ghosts; g >= 0; g--) {
        ctx.save(); ctx.translate(x - vx * g, y - vy * g); ctx.rotate(p.rot - g * 0.08); ctx.scale(1, flip);
        ctx.globalAlpha = (far ? 0.55 : 0.95) * (g === 0 ? 1 : 0.22 / g);
        ctx.drawImage(img, -sz / 2, -sz / 2, sz, sz); ctx.restore();
      }
    }
    ctx.globalAlpha = 1;
  }
  function drawFine(ctx) {
    var P = S.P, W = S.W, H = S.H, sp = sprites, t = S.t / 1000, still = S.reduced;
    if (!P.fine) return;
    for (var k = 0; k < P.fine.length; k++) {
      var s = P.fine[k], v = still ? 0.5 : Math.pow(Math.max(0, Math.sin(t * s.f + s.ph)), 4);
      if (v < 0.04) continue;
      var sz = s.size * S.u * (0.6 + 0.6 * v);
      ctx.globalAlpha = v; ctx.drawImage(sp.fine, s.x * W - sz / 2, s.y * H - sz / 2, sz, sz);
    }
    ctx.globalAlpha = 1;
  }
  function drawBokeh(ctx) {
    var P = S.P, W = S.W, H = S.H, sp = sprites, t = S.t / 1000;
    if (!P.bokeh || !P.bokeh.length || S.reduced) return;
    for (var i = 0; i < P.bokeh.length; i++) {
      var b = P.bokeh[i], sz = b.size * S.u, x = b.x * W + Math.sin(t * 0.21 + b.ph) * 10 * S.u, y = b.y * H + Math.cos(t * 0.17 + b.ph) * 8 * S.u;
      ctx.globalAlpha = 0.16 + 0.06 * Math.sin(t * 0.4 + b.ph); ctx.drawImage(sp.bokeh, x - sz / 2, y - sz / 2, sz, sz);
    }
    ctx.globalAlpha = 1;
  }
  // v1.5: soft light rays over the key art (screen blend, built once per size)
  function buildKeyRays() {
    var W = S.W, H = S.H, cv = makeCanvas(Math.max(1, Math.round(W)), Math.max(1, Math.round(H))), g = cv.getContext("2d");
    var ox = W * 1.04, oy = -H * 0.1, len = H * 1.3;
    var spokes = [[1.98, 0.035], [2.1, 0.022], [2.22, 0.04], [2.36, 0.025]];
    for (var i = 0; i < spokes.length; i++) {
      var ang = spokes[i][0], wd = spokes[i][1];
      var gr = g.createLinearGradient(ox, oy, ox + Math.cos(ang) * len, oy + Math.sin(ang) * len);
      gr.addColorStop(0, "rgba(255,226,170,.42)"); gr.addColorStop(0.5, "rgba(255,190,130,.1)"); gr.addColorStop(1, "rgba(255,170,120,0)");
      g.fillStyle = gr; g.beginPath(); g.moveTo(ox, oy);
      g.lineTo(ox + Math.cos(ang - wd) * len, oy + Math.sin(ang - wd) * len); g.lineTo(ox + Math.cos(ang + wd) * len, oy + Math.sin(ang + wd) * len); g.closePath(); g.fill();
    }
    cv.__w = W; cv.__h = H;
    return cv;
  }
  function drawKeyRays(ctx, t) {
    if (S.low || !S.opts.rays) return;
    if (!S.keyRays || S.keyRays.__w !== S.W || S.keyRays.__h !== S.H) S.keyRays = buildKeyRays();
    ctx.save(); ctx.globalCompositeOperation = "screen";
    ctx.globalAlpha = S.reduced ? 0.35 : 0.3 + 0.12 * Math.sin(t / 2600);
    ctx.drawImage(S.keyRays, 0, 0, S.W, S.H); ctx.restore();
  }
  function drawSparks(ctx) {
    var P = S.P, W = S.W, H = S.H, sp = sprites, t = S.t / 1000, still = S.reduced;
    for (var k = 0; k < P.sparks.length; k++) {
      var s = P.sparks[k], v = still ? 0.55 : Math.pow(Math.max(0, Math.sin(t * s.f + s.ph)), 3);
      if (v < 0.03) continue;
      var sz = s.size * S.u * (0.55 + 0.5 * v);
      ctx.globalAlpha = v; ctx.save(); ctx.translate(s.x * W, s.y * H * 0.92); if (!still) ctx.rotate(t * 0.3 + s.ph); ctx.drawImage(sp.spark, -sz / 2, -sz / 2, sz, sz); ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  function setupHeroes() {
    var M = S.mods, list = [];
    if (!S.opts.heroes || !M.HeroAnim || !M.AcornLook || !M.HeroAnim.drawHeroAnim) { S.heroes = []; return; }
    var want = S.opts.classes && S.opts.classes.length ? S.opts.classes : null;
    HERO_DEFS.forEach(function (d) {
      if (want && want.indexOf(d.cls) < 0) return;
      var look = d.look;
      try { if (M.AcornLook.sanitizeLook) look = M.AcornLook.sanitizeLook(d.look); } catch (e) { look = d.look; }
      list.push({ cls: d.cls, weapon: d.weapon, face: d.face, row: d.row, dx: d.dx, off: d.off, look: look, k: 1.9, x: 0, y: 0, born: 0, n: 0, i: list.length });
    });
    if (want) {   // re-space a subset evenly
      var m = list.length;
      list.sort(function (a, b) { return want.indexOf(a.cls) - want.indexOf(b.cls); });
      list.forEach(function (h, i) { h.i = i; h.dx = i - (m - 1) / 2; h.face = h.dx < 0 ? 1 : -1; if (m === 1) h.face = 1; });
    }
    S.heroes = list;
  }

  function applyWeaponMetrics(M, a) {
    var api = M.AcornLook;
    if (!a.weapon || !api || typeof api.weaponMetrics !== "function") return;
    var extra = null;
    try { extra = api.weaponMetrics(a.weapon, a.class); } catch (e) { return; }
    if (!extra || extra.tip == null) return;
    var existing = M.HeroAnim.resolveBodyMetrics(a), len = Array.isArray(extra.tip) ? extra.tip[1] : extra.tip;
    a.bodyMetrics = Object.assign({}, existing, { tip: typeof len === "number" ? Object.assign({}, existing.tip, (function () { var o = {}; o[a.class] = len; return o; })()) : extra.tip });
  }

  function paintHero(ctx, h, t) {
    var M = S.mods, HA = M.HeroAnim, since = S.reduced ? 900 : (t - S.goT - 380 - (h.i || 0) * 130);
    if (since < 0) return;
    var pop = S.reduced ? 1 : easeOutBack(clamp(since / 520, 0, 1));
    if (pop <= 0.01) return;
    var pose = "idle", age = 0, skillId;
    var fx = S.fx;
    if (fx.active && fx.active.h === h) {
      var el = t - fx.active.t0;
      if (el >= fx.active.dur) { fx.active = null; }
      else { pose = fx.active.kind; age = el * 280 / fx.active.dur; skillId = fx.active.skillId; }
    }
    var a = {
      x: h.x, feetY: h.y, facing: h.face, class: h.cls, scale: h.k * pop, time: S.reduced ? 4000 + h.off : t + h.off, id: "title-" + h.cls,
      effects: S.low ? "low" : "high", shadow: true, cutIn: false,
      skillId: pose === "skill" ? skillId : undefined,
      skillFxScale: S.W < 860 ? 0.62 : 1.05, godAttackFxScale: S.W < 860 ? 0.55 : 0.9,
      weapon: h.weapon, viewportW: S.W, viewportH: S.H, heroScreenX: h.x, heroScreenY: h.y
    };
    applyWeaponMetrics(M, a);
    try {
      a.frameBody = !!(M.AcornLook.framesReady && M.AcornLook.framesReady(h.cls));
      a.drawBody = M.AcornLook.heroBody(HA, h.cls, pose, age, a);
      HA.drawHeroAnim(ctx, a, pose, age, h.look);
    } catch (e) {
      if (!S.heroErr) { S.heroErr = true; warn("hero draw failed; hiding heroes", e); }
      S.heroes = [];
    }
  }

  function scheduleFx(t) {
    var fx = S.fx;
    if (S.reduced || !S.opts.heroEffects || !S.heroes.length || S.heroErr) return;
    if (fx.active || t < fx.next) return;
    var h = S.heroes[fx.idx % S.heroes.length];
    var kind = fx.n % 2 === 0 ? "skill" : "attack";
    var list = FLASH_SKILLS[h.cls] || [], skillId = list[Math.floor(fx.n / 2) % (list.length || 1)];
    fx.active = { h: h, kind: kind, t0: t, dur: kind === "skill" ? 1050 : 800, skillId: skillId };
    fx.idx++; fx.n++; fx.next = t + 2900;
  }

  /* ------------------------------------------------------------------ key-art sky + looping video */
  function initStars() {
    var rnd = rng(91);
    var sparks = (S.low || S.reduced) ? 7 : 14;
    var dots = (S.low || S.reduced) ? 12 : 26;
    S.stars = [];
    for (var i = 0; i < sparks + dots; i++) {
      S.stars.push({
        x: rnd(),
        y: Math.pow(rnd(), 0.72) * 0.4,
        spark: i < sparks,
        r: i < sparks ? 1.7 + rnd() * 2.1 : 0.45 + rnd() * 0.85,
        ph: rnd() * TAU,
        sp: 0.4 + rnd() * 1.7
      });
    }
    if (!S.shoot) S.shoot = { next: 8000 + rnd() * 4000, active: null };
  }
  function drawStars(ctx, t) {
    if (!S.stars) return;
    var W = S.W, H = S.H, i, s, tw, fade, x, y, r;
    for (i = 0; i < S.stars.length; i++) {
      s = S.stars[i];
      tw = S.reduced ? 0.7 : (0.28 + 0.72 * Math.pow(0.5 + 0.5 * Math.sin(t / 1000 * s.sp + s.ph), 2));
      fade = 1 - clamp(s.y / 0.46, 0, 1);
      fade *= fade;
      if (fade < 0.02 || tw < 0.04) continue;
      x = s.x * W; y = s.y * H; r = s.r * Math.max(0.85, S.u);
      ctx.globalAlpha = tw * fade;
      if (s.spark) {
        ctx.fillStyle = "rgba(220, 206, 255, 0.45)";
        ctx.beginPath(); ctx.arc(x, y, r * 3.4, 0, TAU); ctx.fill();
        ctx.fillStyle = "#fff8ec";
        ctx.beginPath();
        ctx.moveTo(x, y - r * 3.3);
        ctx.quadraticCurveTo(x, y, x + r * 1.15, y);
        ctx.quadraticCurveTo(x, y, x, y + r * 3.3);
        ctx.quadraticCurveTo(x, y, x - r * 1.15, y);
        ctx.quadraticCurveTo(x, y, x, y - r * 3.3);
        ctx.fill();
      } else {
        ctx.fillStyle = "#fff4dc";
        ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
      }
    }
    if (!S.reduced && !S.low && S.shoot) {
      if (!S.shoot.active && t > S.shoot.next) {
        S.shoot.active = { t0: t, x: 0.04 + Math.random() * 0.25, y: 0.02 + Math.random() * 0.12, life: 880 };
        S.shoot.next = t + 8000 + Math.random() * 4000;
      }
      if (S.shoot.active) {
        var a = S.shoot.active, u = (t - a.t0) / a.life;
        if (u >= 1) S.shoot.active = null;
        else {
          var xh = (a.x + u * 0.55) * W, yh = (a.y + u * 0.16) * H;
          ctx.globalAlpha = Math.sin(u * Math.PI) * 0.85;
          ctx.strokeStyle = "#fff6e2";
          ctx.lineWidth = 2;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(xh - 48, yh - 14);
          ctx.lineTo(xh, yh);
          ctx.stroke();
          ctx.fillStyle = "#fff";
          ctx.beginPath(); ctx.arc(xh, yh, 2.2, 0, TAU); ctx.fill();
        }
      }
    }
    ctx.globalAlpha = 1;
  }
  function keyArtUrls() {
    var spec = S.opts.backgroundSrc;
    if (!spec || typeof spec !== "object" || !spec.portrait) return null;
    var wide = S.W >= S.H;
    var still = wide ? (spec.landscape || spec.portrait) : (spec.portrait || spec.landscape);
    if (!still) return null;
    var videos = S.opts.backgroundVideo;
    var video = videos && typeof videos === "object"
      ? (wide ? (videos.landscape || videos.portrait) : (videos.portrait || videos.landscape))
      : null;
    if (!video) video = String(still).replace(/\.jpe?g(\?.*)?$/i, ".mp4");
    return { still: still, video: video };
  }
  function armVideoAttrs(vid) {
    vid.muted = true;
    vid.defaultMuted = true;
    vid.loop = true;
    vid.autoplay = true;
    vid.playsInline = true;
    vid.preload = "auto";
    vid.setAttribute("muted", "");
    vid.setAttribute("loop", "");
    vid.setAttribute("autoplay", "");
    vid.setAttribute("playsinline", "");
    vid.setAttribute("webkit-playsinline", "");
    vid.setAttribute("preload", "auto");
  }
  function stopKeyVideo() {
    var v = S.bgEls && S.bgEls.vid;
    S.videoOn = false;
    S.videoArmed = false;
    if (!v) return;
    v.onerror = null;
    v.onplaying = null;
    try { v.pause(); } catch (e) { /* ignore */ }
    while (v.firstChild) v.removeChild(v.firstChild);
    v.removeAttribute("src");
    try { v.load(); } catch (e2) { /* ignore */ }
    v.classList.remove("at-on");
    if (S.bgEls.still) S.bgEls.still.classList.remove("at-off");
  }
  function placeKeyArtBox() {
    if (!S.bgEls) return;
    var still = S.bgEls.still;
    var wide = S.W >= S.H;
    var iw = still.naturalWidth || (wide ? 1280 : 720);
    var ih = still.naturalHeight || (wide ? 720 : 1280);
    if (!iw || !ih) return;
    var cover = Math.max(S.W / iw, S.H / ih);
    var dw = iw * cover, dh = ih * cover;
    if (dh - S.H > dh * 0.16) { dw = iw * (S.H / ih); dh = S.H; }
    var left = (S.W - dw) / 2, top = Math.min(0, S.H - dh);
    [still, S.bgEls.vid].forEach(function (node) {
      node.style.width = dw + "px";
      node.style.height = dh + "px";
      node.style.left = left + "px";
      node.style.top = top + "px";
    });
  }
  function breatheKeyArt() {
    if (!S.bgEls || S.reduced || S.low) return;
    var z = 1 + 0.016 * (0.5 + 0.5 * Math.sin(S.t / 7000));
    var drift = Math.sin(S.t / 9000) * 7;
    var transform = "translateX(" + drift.toFixed(1) + "px) scale(" + z.toFixed(4) + ")";
    S.bgEls.still.style.transform = transform;
    S.bgEls.vid.style.transform = transform;
  }
  function syncKeyArt() {
    if (!S.bgEls) return;
    var urls = keyArtUrls();
    if (!urls) {
      S.bgEls.wrap.hidden = true;
      stopKeyVideo();
      return;
    }
    S.bgEls.wrap.hidden = false;
    if (S.bgEls.still.getAttribute("src") !== urls.still) {
      S.bgEls.still.onload = function () { if (S) placeKeyArtBox(); };
      S.bgEls.still.src = urls.still;
      S.bgEls.bleed.src = urls.still;
    }
    if (!S.videoOn) S.bgEls.still.classList.remove("at-off");
    placeKeyArtBox();
    if (S.reduced || S.low) { stopKeyVideo(); return; }
    if (S.videoSrc === urls.video && (S.videoOn || S.videoArmed)) return;
    stopKeyVideo();
    S.videoSrc = urls.video;
    S.videoArmed = true;
    var v = S.bgEls.vid;
    armVideoAttrs(v);
    v.poster = urls.still;
    v.onerror = function () { if (S) stopKeyVideo(); };
    v.onplaying = function () {
      if (!S || !S.bgEls) return;
      S.videoOn = true;
      v.classList.add("at-on");
      S.bgEls.still.classList.add("at-off");
    };
    var source = doc.createElement("source");
    source.type = "video/mp4";
    source.src = urls.video;
    v.appendChild(source);
    v.load();
    var play = v.play();
    if (play && play.catch) play.catch(function () { if (S) stopKeyVideo(); });
  }

  /* ------------------------------------------------------------------ backdrop */
  function drawImageCover(ctx, img, t) {
    var W = S.W, H = S.H, iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
    if (!iw || !ih) return false;
    var zoom = 1.03 + (S.reduced ? 0 : 0.018 * (0.5 + 0.5 * Math.sin(t / 7000)));
    var cover = Math.max(W / iw, H / ih);
    var sc = cover * zoom;
    var dw = iw * sc, dh = ih * sc;
    // A tall crop would cut the dragon's head. Fit the height instead and
    // let a soft cover fill the side gaps so the grass still runs edge to edge.
    if (dh - H > dh * 0.16) {
      sc = (H / ih) * zoom;
      dw = iw * sc;
      dh = ih * sc;
    }
    var drift = S.reduced ? 0 : Math.sin(t / 9000) * Math.min(14, Math.max(0, dw - W) * 0.18);
    var x = (W - dw) / 2 + drift;
    var y = Math.min(0, H - dh);
    if (x > 1) {
      var bleed = keyArtBleed(img);
      if (bleed) ctx.drawImage(bleed, 0, 0, W, H);
    }
    ctx.drawImage(img, x, y, dw, dh);
    return true;
  }
  function keyArtBleed(img) {
    var key = S.W + "x" + S.H + "@" + S.dpr + (img.src || "");
    if (S.bgBleed && S.bgBleed.key === key) return S.bgBleed.canvas;
    var iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
    var cv = makeCanvas(Math.max(1, S.W * S.dpr), Math.max(1, S.H * S.dpr));
    var g = cv.getContext("2d");
    g.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
    var sc = Math.max(S.W / iw, S.H / ih);
    var dw = iw * sc, dh = ih * sc;
    g.filter = "blur(16px)";
    g.drawImage(img, (S.W - dw) / 2 - 24, Math.min(0, S.H - dh), dw + 48, dh);
    g.filter = "none";
    S.bgBleed = { key: key, canvas: cv };
    return cv;
  }
  function drawBackdrop(ctx, t) {
    var M = S.mods;
    if (S.bgImg && !S.bgImgFailed) {
      var im = S.bgImg;
      if (im.complete && drawImageCover(ctx, im, t)) return;
      if (!im.complete) { ctx.fillStyle = "#2a160c"; ctx.fillRect(0, 0, S.W, S.H); return; }
    }
    if (M.WorldBG && !S.bgErr && (!S.opts.backgroundSrc || S.bgImgFailed) && S.opts.scene !== "drawn") {
      try {
        M.WorldBG.drawBack(ctx, { id: S.world }, { groundY: S.horizonY }, { w: S.W, h: S.H }, { x: S.reduced ? 160 : t * 0.014, y: 0 }, 0, t, { low: S.low });
        return;
      } catch (e) { S.bgErr = true; warn("world-bg failed; using the drawn scene", e); }
    }
    if (!S.fallback) S.fallback = buildFallbackScene(S.W, S.H, S.horizonY, S.dpr);
    ctx.drawImage(S.fallback, 0, 0, S.W, S.H);
    if (!S.reduced) {   // two slow clouds
      var cw = S.W * 0.34;
      for (var i = 0; i < 2; i++) {
        var x = ((t / 1000 * (6 + i * 4) + i * S.W * 0.6) % (S.W + cw * 2)) - cw, y = S.H * (0.16 + i * 0.12);
        ctx.fillStyle = "rgba(255,236,220,.55)";
        for (var c = 0; c < 4; c++) { ctx.beginPath(); ctx.ellipse(x + c * cw * 0.22, y + (c % 2) * -6, cw * 0.2, cw * 0.09, 0, 0, TAU); ctx.fill(); }
      }
    }
  }

  /* ------------------------------------------------------------------ frame */
  function render(t, dt) {
    var ctx = S.ctx, dpr = S.dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
    var keyArt = S.root && S.root.classList.contains("at-keyart") && S.bgEls && !S.bgEls.wrap.hidden;
    if (keyArt) {
      ctx.clearRect(0, 0, S.W, S.H);
      drawStars(ctx, t);
      drawKeyRays(ctx, t);
    } else drawBackdrop(ctx, t);
    // world dip-cycle
    if (S.dip) renderDip(ctx, t);
    if (!keyArt && S.rays && !(S.bgImg && !S.bgImgFailed)) {
      var sw = S.reduced ? 0 : Math.sin(t / 5200) * 0.035, a = S.reduced ? 0.75 : 0.62 + 0.25 * Math.sin(t / 3100);
      ctx.save(); ctx.globalAlpha = a; ctx.translate(S.rays.__ox, S.rays.__oy); ctx.rotate(sw); ctx.translate(-S.rays.__ox, -S.rays.__oy);
      ctx.drawImage(S.rays, 0, 0, S.W, S.H); ctx.restore();
    }
    if (S.opts.particles) { drawLeaves(ctx, true); drawPetals(ctx, true); }
    var titleHeroes = keyArt && root.TitleHeroes && root.TitleHeroes.isReady && root.TitleHeroes.isReady();
    if (titleHeroes) {
      var plate = (S.videoOn && S.bgEls.vid) ? S.bgEls.vid : S.bgEls.still;
      root.TitleHeroes.draw(ctx, plate, S.root.getBoundingClientRect(), t, {
        reduced: !!(S.reduced || S.low),
        fireTint: !(S.reduced || S.low)
      });
    } else if (S.heroes.length) {
      scheduleFx(t);
      var order = S.heroes.slice().sort(function (a, b) { return a.y - b.y; });
      for (var i = 0; i < order.length; i++) { ctx.save(); paintHero(ctx, order[i], t); ctx.restore(); }
    }
    if (S.opts.particles) { drawLeaves(ctx, false); drawPetals(ctx, false); drawAcorns(ctx); drawSparks(ctx); drawFine(ctx); drawBokeh(ctx); }
  }

  function renderDip(ctx, t) {
    var d = S.dip, el = t - d.t0, a = 0;
    if (el < 650) a = el / 650;
    else { if (!d.swapped) { d.swapped = true; swapWorld(d.to); } a = Math.max(0, 1 - (el - 650) / 800); if (el > 1450) { S.dip = null; return; } }
    ctx.fillStyle = "rgba(255,236,190," + (a * 0.95).toFixed(3) + ")"; ctx.fillRect(0, 0, S.W, S.H);
  }
  function swapWorld(id) {
    S.world = id;
    if (S.mods.WorldBG && S.mods.WorldBG.prewarm) { try { S.mods.WorldBG.prewarm({ id: id }, S.low, S.dpr, S.H); } catch (e) { /* drawBack builds progressively */ } }
    if (S.opts.rays) S.rays = buildRays();
  }
  function maybeCycleWorld(t) {
    var ws = S.opts.worlds;
    if (!ws || ws.length < 2 || S.dip || S.bgImgSpec || !S.mods.WorldBG || S.reduced) return;
    if (t - S.goT < S.opts.worldHoldMs + (S.worldAt || 0)) return;
    S.worldAt = (t - S.goT);
    S.worldIdx = ((S.worldIdx || 0) + 1) % ws.length;
    S.dip = { t0: t, to: ws[S.worldIdx], swapped: false };
  }

  function frame(now) {
    if (!S || !S.running) return;
    S.raf = root.requestAnimationFrame(frame);
    var dt = Math.min(50, now - S.last); S.last = now;
    S.t += dt;
    var tt0 = root.performance.now();
    stepParticles(dt / 1000);
    breatheKeyArt();
    maybeCycleWorld(S.t);
    render(S.t, dt);
    // adaptive quality: drop to the cheap mode if the frame cost stays high
    S.ema = S.ema ? S.ema * 0.95 + dt * 0.05 : dt;
    S.cost = S.cost ? S.cost * 0.9 + (root.performance.now() - tt0) * 0.1 : root.performance.now() - tt0;
    S.frames++;
    if (!S.low && S.opts.adaptive && S.frames > 150 && S.t > 4000 && S.ema > 34) { S.low = true; initParticles(); layout(); }
  }
  function renderOnce() {
    if (!S || !S.ctx) return;
    S.t = S.t || 2600; render(2600, 0);
  }
  function startLoop() {
    if (!S || S.running || S.reduced || (doc && doc.hidden)) return;
    S.running = true; S.last = root.performance.now(); S.raf = root.requestAnimationFrame(frame);
  }
  function stopLoop() { if (!S) return; S.running = false; if (S.raf) root.cancelAnimationFrame(S.raf); S.raf = 0; }
  function onVisibility() { if (!S) return; if (doc.hidden) stopLoop(); else startLoop(); }

  /* ------------------------------------------------------------------ input / start / hide */
  var MOD_KEYS = { Shift: 1, Control: 1, Alt: 1, Meta: 1, CapsLock: 1, NumLock: 1, ScrollLock: 1, OS: 1, AltGraph: 1, Fn: 1, Dead: 1, Unidentified: 1 };
  function onKey(e) {
    if (!S || !S.opts.anyKey || MOD_KEYS[e.key]) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;      // let browser shortcuts through
    e.preventDefault(); e.stopPropagation();
    if (!e.repeat) start("key");
  }
  function onClick(e) { if (!S) return; e.preventDefault(); start("tap"); }
  function start(how) {
    if (!S || S.started) return;
    if (root.performance.now() - S.shownAt < 450) return;      // ignore the tap that was already in flight
    S.started = true;
    var cb = S.opts.onStart;
    if (typeof cb === "function") { try { cb({ how: how }); } catch (err) { warn("onStart threw", err); } }
    if (S && S.opts.hideOnStart) hide();
  }

  function hide(o) {
    if (!S) return Promise.resolve();
    if (S.hiding) return S.hiding;
    var cur = S, instant = !!(o && o.instant);
    S.started = true;
    S.hiding = new Promise(function (resolve) {
      function done() {
        if (S !== cur) { resolve(); return; }
        stopLoop();
        root.removeEventListener("keydown", onKey, true);
        doc.removeEventListener("visibilitychange", onVisibility);
        root.removeEventListener("resize", onResize);
        if (cur.ro) cur.ro.disconnect();
        if (cur.root.parentNode) cur.root.parentNode.removeChild(cur.root);
        S = null; resolve();
      }
      if (instant) { done(); return; }
      cur.root.classList.add("at-out"); if (cur.opts.transition === "wipe") cur.root.classList.add("at-wipe");
      root.setTimeout(done, cur.reduced ? 300 : 800);
    });
    return S.hiding;
  }

  var resizeT = 0;
  function onResize() { if (!S) return; root.clearTimeout(resizeT); resizeT = root.setTimeout(function () { if (S) layout(); }, 80); }

  /* ------------------------------------------------------------------ show */
  function show(userOpts) {
    if (!doc) return null;
    var o = assign(assign({}, DEFAULTS), userOpts || {});
    if (S) {      // idempotent: refresh the label/callback and keep going
      if (userOpts && userOpts.onStart) S.opts.onStart = userOpts.onStart;
      if (userOpts && userOpts.version != null) setVersion(userOpts.version);
      return S.handle;
    }
    var reduced = prefersReduced(o.reducedMotion);
    var parts = buildDOM(o, reduced);
    var ready; var readyP = new Promise(function (r) { ready = r; });
    S = {
      opts: o, root: parts.root, canvas: parts.canvas, ctx: parts.canvas.getContext("2d", { alpha: true }), versionEl: parts.version,
      bgEls: { wrap: parts.bg, bleed: parts.bleed, still: parts.still, vid: parts.vid },
      mods: { WorldBG: null, HeroAnim: null, AcornLook: null }, heroes: [], reduced: reduced, reducedStatic: reduced,
      low: o.effects === "low", world: (o.worlds && o.worlds[0]) || o.world, t: 0, goT: 0, last: 0, frames: 0, started: false, running: false,
      fx: { active: null, next: 0, idx: 0, n: 0 }, shownAt: root.performance.now(), hiding: null, dirty: true
    };
    S.handle = { element: parts.root, ready: readyP, hide: hide };
    buildSprites();
    initParticles();
    layout();
    parts.root.addEventListener("click", onClick);
    root.addEventListener("keydown", onKey, true);
    doc.addEventListener("visibilitychange", onVisibility);
    root.addEventListener("resize", onResize);
    if (root.ResizeObserver) { S.ro = new root.ResizeObserver(onResize); S.ro.observe(parts.root); }
    try { parts.root.focus({ preventScroll: true }); } catch (e) { /* ignore */ }

    var cur = S;
    if (root.TitleHeroes && root.TitleHeroes.load) {
      root.TitleHeroes.load({ base: "/img/title-heroes/" }).then(function () { if (S === cur) S.dirty = true; });
    }
    try { if (doc.fonts && doc.fonts.load) doc.fonts.load("800 60px Fredoka"); } catch (e) { /* ignore */ }
    Promise.all([loadModules(o), probeArt(o)]).then(function (res) {
      if (S !== cur) return;
      var mods = res[0], art = res[1];
      if (art.logo) {      // Art's drop-in logo exists: use it instead of the drawn one
        o.logoSrc = art.logo;
        S.root.querySelector(".at-logo").replaceChildren(makeLogoNode(o));
        if (o.emblem !== true) S.root.classList.add("at-custom-logo");
      }
      if (art.bg) o.backgroundSrc = art.bg;
      S.art = { logo: art.logo || (userOpts && userOpts.logoSrc) || null, bg: art.bg || (userOpts && userOpts.backgroundSrc) || null };
      S.mods = mods; setupHeroes(); layout();
      // let the overlay paint first, then build the backdrop (world-bg can take a moment), then start the intro
      root.requestAnimationFrame(function () { root.requestAnimationFrame(function () {
        if (S !== cur) return;
        try {
          if (!o.backgroundSrc && o.scene !== "drawn" && mods.WorldBG && mods.WorldBG.prewarm) mods.WorldBG.prewarm({ id: S.world }, S.low, S.dpr, S.H);
        } catch (e) { warn("world-bg prewarm failed", e); S.bgErr = true; }
        S.goT = 0; S.t = 0; S.fx.next = 2600;
        S.root.classList.add("at-ready", "at-go");
        if (S.reduced) renderOnce(); else { render(0, 0); startLoop(); }
        if (typeof o.onReady === "function") { try { o.onReady(); } catch (e2) { warn("onReady threw", e2); } }
        ready(S.handle);
      }); });
    });
    return S.handle;
  }

  function setVersion(v) { if (S && S.versionEl) S.versionEl.textContent = v == null ? "" : String(v); if (S) S.opts.version = v; }

  function flash(which) {
    if (!S || S.reduced || !S.heroes.length || S.fx.active) return false;
    var h = typeof which === "number" ? S.heroes[which] : S.heroes.filter(function (x) { return x.cls === which; })[0];
    if (!h) return false;
    var kind = S.fx.n % 2 === 0 ? "skill" : "attack", list = FLASH_SKILLS[h.cls] || [];
    S.fx.active = { h: h, kind: kind, t0: S.t, dur: kind === "skill" ? 1050 : 800, skillId: list[Math.floor(S.fx.n / 2) % (list.length || 1)] };
    S.fx.n++; S.fx.next = S.t + 2900;
    return true;
  }

  function preload(o) { return loadModules(assign(assign({}, DEFAULTS), o || {})); }
  function state() {
    if (!S) return null;
    return { shown: true, reduced: S.reduced, low: S.low, w: S.W, h: S.H, dpr: S.dpr, world: S.world, heroes: S.heroes.length, bg: S.bgImgSpec && !S.bgImgFailed ? "image" : (S.mods.WorldBG && !S.bgErr && S.opts.scene !== "drawn" ? "world-bg" : "drawn"),
      logo: S.opts.logoSrc ? "image" : "drawn", bgSrc: S.opts.backgroundSrc ? "image" : null, particles: S.P ? S.P.leaves.length + S.P.acorns.length + S.P.sparks.length : 0, frameMs: S.ema || 0, drawMs: S.cost || 0, running: S.running };
  }

  var api = {
    version: VERSION,
    show: show,
    hide: hide,
    isShown: function () { return !!S && !S.hiding; },
    setVersion: setVersion,
    flash: flash,
    preload: preload,
    state: state
  };
  root.AcornTitle = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
