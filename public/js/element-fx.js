/*!
 * element-fx.js v1.0.1 - Acornvale weapon element attacks (window.ElementFX)
 * Breathing-technique style basic attacks for a weapon with an element slotted in: flowing painted brush ribbons
 * that follow the swing, thick tapered strokes with a bold ink outline, 3 cel bands, dry-brush streaks, ink splatter,
 * element motifs, an impact burst on the hit frame and a short lingering residue.
 * 4 deliveries x 8 elements (+ none):
 *   sword / scythe (Warrior)  arc trail along the measured tip path
 *   staff (Mage)              orb charges, then a shaped element projectile flies forward (not a beam)
 *   bow / heavenly bow        the arrow is wrapped in a spiralling element helix with a trail
 *   daggers (Thief)           two quick crossing ribbons
 * Everything is a pure function of the pose age (no state, no Math.random): smooth at any frame rate.
 * No dependencies, no DOM writes, no per-frame allocation (scratch typed arrays), ctx state always restored.
 */
// ES module build of element-fx.js (same code). import ElementFX from './element-fx.esm.js'
const root = typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : undefined;
const ElementFX = (function (root) {
  'use strict';
  var VERSION = '1.0.2';
  // v1.0.2: Heavenly Bow arrow styles. cfg.heavenlyBowStyle / hero.heavenlyBowStyle / info.heavenlyBowStyle = 'A' | 'B' | 'C' draws a small slim arrow (HBV2) on the heavenly bow shot. '' = unchanged.
  // v1.0.1: Flower removed (Lakai). A saved 'flower' (or its aliases) is treated as no element: draws nothing, and no crash.
  var TAU = Math.PI * 2, PI = Math.PI, HALF = Math.PI / 2;
  var INK = '#14060c', GOLD = '#ffc94a', GOLD_HI = '#fff0b8', GOLD_D = '#b8740f', RED = '#c0142e', RED_HI = '#ff4d5e', WHITE = '#ffffff';
  var FRAME_PX = 50 / 420;              // hero units per 512-canvas px (HeroAnim.FRAME_SCALE)
  var ATTACK_MS = 500, HIT_MS = 167;    // painted attack clip: 15 frames @ 30 fps, contact on frame 5

  // ---------------------------------------------------------------- elements (picker data)
  // cost: price to slot the element. 0 = free (Lakai's call: free to swap for now; a cost may come in a future update).
  var ELEMENTS = [
    { id: 'none', name: 'None', title: 'Unslotted', desc: 'No element. The weapon swings plain.', cost: 0,
      colors: { deep: '#3a3440', mid: '#8a8494', light: '#d8d2dc', core: '#ffffff', accent: '#ffc94a' } },
    { id: 'flame', name: 'Flame', title: 'Flame Breath', desc: 'Scrolling fire tongues ride the swing and scatter embers.', cost: 0,
      colors: { deep: '#9e1208', mid: '#ff4a12', light: '#ffb02e', core: '#fff1b0', accent: '#ffd84a' } },
    { id: 'water', name: 'Water', title: 'Water Breath', desc: 'A flowing wave ribbon with curling crests and foam spray.', cost: 0,
      colors: { deep: '#0b3f8c', mid: '#1f86e8', light: '#7fd4ff', core: '#eafcff', accent: '#ffffff' } },
    { id: 'thunder', name: 'Thunder', title: 'Thunder Breath', desc: 'A crackling gold streak with branching zigzag bolts.', cost: 0,
      colors: { deep: '#8a4e00', mid: '#ffbf1a', light: '#fff06a', core: '#ffffff', accent: '#8fe6ff' } },
    { id: 'wind', name: 'Wind', title: 'Wind Breath', desc: 'Sharp gust curls and whirling leaves cut through the air.', cost: 0,
      colors: { deep: '#17694a', mid: '#3fd08a', light: '#bdf7cf', core: '#f4fff6', accent: '#9bd84a' } },
    { id: 'frost', name: 'Frost', title: 'Frost Breath', desc: 'Ice crystal shards grow off the strike and leave falling snow.', cost: 0,
      colors: { deep: '#2a5fa8', mid: '#79c4ff', light: '#d6f4ff', core: '#ffffff', accent: '#a8e8ff' } },
    { id: 'shadow', name: 'Shadow', title: 'Shadow Breath', desc: 'Ink smoke with blood-red edges that lingers after the cut.', cost: 0,
      colors: { deep: '#0b0710', mid: '#2e1a3c', light: '#7a4d92', core: '#ff3048', accent: '#c0142e' } },
    { id: 'moon', name: 'Moon', title: 'Moon Breath', desc: 'Pale crescent blades and gold stars trail every strike.', cost: 0,
      colors: { deep: '#27236e', mid: '#7670e0', light: '#d8d4ff', core: '#fff6d0', accent: '#ffd84a' } }
  ];
  var EL = {}, ELEMENT_IDS = [], i0;
  for (i0 = 0; i0 < ELEMENTS.length; i0++) { EL[ELEMENTS[i0].id] = ELEMENTS[i0]; ELEMENT_IDS.push(ELEMENTS[i0].id); ELEMENTS[i0].index = i0; }
  var REMOVED = { flower: 1, nature: 1, blossom: 1, sakura: 1, petal: 1, petals: 1 };   // removed elements -> none
  var ALIAS = { fire: 'flame', ember: 'flame', blaze: 'flame', ice: 'frost', snow: 'frost', cold: 'frost', lightning: 'thunder', electric: 'thunder',
    bolt: 'thunder', storm: 'thunder', air: 'wind', gale: 'wind', gust: 'wind', dark: 'shadow', ink: 'shadow', void: 'shadow', lunar: 'moon', star: 'moon', stars: 'moon', aqua: 'water', tide: 'water', off: 'none', '': 'none' };
  function resolveElement(v) {
    if (v && typeof v === 'object') v = v.id != null ? v.id : v.element;
    if (typeof v !== 'string') return 'none';
    if (EL[v] && v !== 'index') return v;   // fast path, no string allocation
    var s = v.trim().toLowerCase();
    if (REMOVED[s] === 1) return 'none';
    if (EL[s]) return s;
    if (Object.prototype.hasOwnProperty.call(ALIAS, s)) return ALIAS[s];
    return 'none';
  }

  // ---------------------------------------------------------------- config
  var cfg = {
    low: null,              // true / false forces Effects Low; null = per hero (hero.lowFx / effectsLow / effects:'low' / info.lowFx)
    reduce: null,           // true / false forces reduced motion; null = prefers-reduced-motion
    maxParticles: 36,       // per draw, full
    maxParticlesLow: 14,    // per draw, Effects Low
    frameBudget: 240,       // particles across every hero drawn in the same frame (crowded maps degrade, never stall)
    scale: 1.35,            // global size multiplier (1.35 = phone-fit default at the live hero scale 1.62)
    enabled: true,
    heavenlyBowStyle: ''     // '' (original) | 'A' Gold Feather | 'B' Celestial Streak | 'C' Brushstroke Arrow; only the Heavenly Bow shot is affected
  };
  function config(o) { if (o && typeof o === 'object') for (var k in o) if (Object.prototype.hasOwnProperty.call(cfg, k)) cfg[k] = o[k]; rmAt = -1e9; return cfg; }
  function nowMs() { return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now(); }
  var rmAt = -1e9, rmVal = false;
  function reducedMotion() {
    if (cfg.reduce === true || cfg.reduce === false) return cfg.reduce;
    var t = nowMs(); if (t - rmAt < 1000) return rmVal; rmAt = t;
    try { rmVal = !!(root && root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { rmVal = false; }
    return rmVal;
  }

  // ---------------------------------------------------------------- math
  function clamp01(t) { return t < 0 ? 0 : t > 1 ? 1 : t; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function sstep(a, b, x) { var t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); }
  function num(v) { var t = typeof v; if (t === 'number') return v; if (t === 'string' || t === 'boolean') return +v; return NaN; }   // never coerces objects / symbols
  function fin(v, d) { v = num(v); return isFinite(v) ? v : d; }
  function hh(i, s) { // integer hash -> [0,1)
    var x = Math.imul((i | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ (s | 0);
    x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35); x ^= x >>> 16; return (x >>> 0) / 4294967296;
  }
  function env(t, a, b, fin_, fout) { // 0 before a, fades in over fin_, out over fout before b
    if (t <= a || t >= b) return 0; return Math.min(1, (t - a) / Math.max(1, fin_), (b - t) / Math.max(1, fout));
  }
  function hermite(p0, p1, m0, m1, t) { var t2 = t * t, t3 = t2 * t; return (2 * t3 - 3 * t2 + 1) * p0 + (t3 - 2 * t2 + t) * m0 + (-2 * t3 + 3 * t2) * p1 + (t3 - t2) * m1; }
  function hashStr(s) { var h = 2166136261; s = String(s); for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

  // ---------------------------------------------------------------- measured points (embedded fallback; HeroAnim.pointsFor wins)
  // [class][god|training] = 15 frames x [hand x,y, tip x,y, hand2 x,y, tip2 x,y, chest x,y] canvas px rel. foot, facing right
  var FALLBACK_POINTS = {"Warrior":{"god":[[11,-254,10,-414,-50,-217,-50,-217,3,-211],[10,-253,8,-412,-51,-216,-51,-216,2,-210],[8,-251,5,-409,-53,-214,-53,-214,0,-208],[7,-250,3,-408,-54,-213,-54,-213,-1,-208],[80,-208,145,-251,64,-202,64,-202,34,-192],[84,-206,149,-248,68,-200,68,-200,38,-191],[86,-205,151,-246,70,-199,70,-199,39,-190],[44,-175,-57,-90,-1,-209,-1,-209,21,-169],[43,-175,-58,-90,-2,-209,-2,-209,20,-169],[41,-176,-60,-89,-5,-209,-5,-209,18,-169],[39,-176,-61,-89,-7,-209,-7,-209,16,-170],[38,-176,-62,-89,-8,-209,-8,-209,15,-170],[-73,-227,-120,-167,-74,-216,-74,-216,4,-229],[-73,-227,-120,-167,-74,-216,-74,-216,4,-229],[-74,-227,-121,-167,-75,-216,-75,-216,3,-229]],"training":[[-54,-299,-157,-274,-25,-243,-25,-243,34,-224],[-55,-298,-159,-272,-26,-242,-26,-242,33,-224],[-58,-295,-162,-269,-28,-240,-28,-240,31,-222],[-60,-294,-163,-268,-30,-239,-30,-239,30,-221],[92,-271,84,-184,64,-254,64,-254,14,-221],[97,-269,87,-183,68,-252,68,-252,18,-219],[99,-267,89,-181,70,-251,70,-251,20,-218],[8,-145,69,-143,25,-240,25,-240,-9,-214],[7,-145,68,-143,24,-240,24,-240,-10,-214],[5,-145,66,-143,22,-240,22,-240,-12,-214],[3,-145,64,-144,19,-240,19,-240,-15,-214],[2,-145,63,-144,18,-240,18,-240,-16,-214],[-73,-230,-180,-277,-74,-243,-74,-243,8,-236],[-73,-230,-180,-277,-74,-243,-74,-243,7,-236],[-74,-230,-181,-277,-75,-243,-75,-243,7,-236]]},"Mage":{"god":[[-85,-252,-108,-397,-85,-252,-108,-397,7,-242],[-86,-251,-110,-395,-86,-251,-110,-395,5,-241],[-89,-248,-114,-391,-89,-248,-114,-391,3,-240],[-90,-247,-116,-389,-90,-247,-116,-389,2,-239],[46,-236,145,-318,46,-236,145,-318,6,-243],[50,-235,149,-316,50,-235,149,-316,10,-242],[52,-233,152,-313,52,-233,152,-313,12,-240],[-77,-238,-90,-392,-77,-238,-90,-392,14,-247],[-78,-238,-91,-392,-78,-238,-91,-392,13,-247],[-80,-238,-95,-392,-80,-238,-95,-392,11,-247],[-83,-237,-98,-391,-83,-237,-98,-391,8,-247],[-84,-237,-100,-391,-84,-237,-100,-391,7,-247],[-88,-234,-104,-385,-88,-234,-104,-385,7,-247],[-88,-234,-105,-385,-88,-234,-105,-385,7,-247],[-89,-234,-105,-385,-89,-234,-105,-385,6,-247]],"training":[[-63,-374,-86,-475,-33,-244,-33,-244,15,-247],[-65,-372,-88,-472,-34,-243,-34,-243,13,-246],[-68,-369,-93,-468,-36,-241,-36,-241,11,-245],[-70,-367,-95,-466,-38,-240,-38,-240,10,-244],[-58,-305,-88,-396,-33,-250,-33,-250,17,-246],[-53,-304,-83,-395,-29,-249,-29,-249,21,-244],[-51,-303,-80,-393,-27,-248,-27,-248,23,-243],[-61,-301,-85,-409,-36,-237,-36,-237,7,-240],[-62,-301,-86,-409,-37,-237,-37,-237,6,-240],[-65,-301,-90,-409,-39,-236,-39,-236,4,-240],[-68,-300,-93,-408,-42,-236,-42,-236,1,-240],[-69,-300,-95,-408,-43,-236,-43,-236,0,-240],[-73,-242,-87,-363,-73,-242,-87,-363,7,-249],[-73,-242,-88,-363,-73,-242,-88,-363,6,-249],[-74,-242,-88,-363,-74,-242,-88,-363,6,-249]]},"Archer":{"god":[[77,-187,118,-153,22,-212,22,-212,2,-228],[76,-187,118,-153,21,-211,21,-211,1,-228],[75,-186,117,-152,19,-210,19,-210,-1,-226],[74,-185,116,-152,18,-209,18,-209,-2,-225],[131,-268,177,-285,21,-285,21,-285,16,-236],[136,-266,182,-282,26,-283,26,-283,20,-234],[138,-264,184,-280,28,-282,28,-282,22,-233],[160,-251,174,-253,-39,-290,-39,-290,31,-208],[159,-252,173,-253,-40,-290,-40,-290,30,-208],[157,-253,171,-254,-43,-289,-43,-289,27,-209],[154,-254,168,-256,-46,-289,-46,-289,25,-209],[153,-254,167,-256,-47,-289,-47,-289,24,-209],[75,-192,93,-200,75,-192,93,-200,0,-238],[75,-192,93,-200,75,-192,93,-200,0,-238],[74,-192,92,-200,74,-192,92,-200,-1,-238]],"training":[[137,-274,178,-291,2,-286,2,-286,22,-229],[136,-273,177,-290,1,-285,1,-285,21,-228],[134,-272,176,-290,-2,-283,-2,-283,19,-226],[134,-272,175,-289,-3,-282,-3,-282,18,-226],[124,-269,162,-284,1,-283,1,-283,19,-230],[129,-267,167,-281,6,-281,6,-281,23,-229],[131,-265,169,-279,8,-280,8,-280,25,-228],[163,-261,173,-261,-68,-313,-68,-313,29,-221],[162,-262,172,-261,-70,-313,-70,-313,28,-221],[159,-263,169,-263,-73,-313,-73,-313,26,-221],[156,-264,166,-264,-76,-312,-76,-312,24,-221],[155,-264,165,-264,-77,-312,-77,-312,23,-221],[75,-192,87,-198,75,-192,87,-198,0,-236],[75,-192,87,-198,75,-192,87,-198,0,-236],[74,-192,86,-198,74,-192,86,-198,-1,-236]]},"Thief":{"god":[[32,-207,129,-277,44,-196,93,-234,42,-248],[31,-206,128,-276,43,-195,92,-233,41,-248],[29,-205,126,-275,42,-194,91,-232,39,-246],[29,-204,126,-275,41,-194,90,-232,38,-245],[126,-244,224,-320,96,-185,96,-185,55,-245],[130,-242,229,-317,99,-184,99,-184,59,-243],[132,-240,232,-314,101,-182,101,-182,61,-241],[-47,-290,-134,-245,-70,-215,-70,-215,39,-236],[-48,-290,-135,-245,-71,-215,-71,-215,38,-236],[-51,-289,-137,-244,-74,-215,-74,-215,35,-236],[-54,-289,-140,-243,-76,-214,-76,-214,33,-236],[-55,-289,-141,-243,-77,-214,-77,-214,32,-236],[67,-162,138,-85,-75,-162,-19,-54,22,-239],[67,-162,138,-85,-75,-162,-19,-54,21,-239],[66,-162,137,-85,-76,-162,-20,-54,21,-239]],"training":[[42,-214,113,-277,17,-224,-25,-304,8,-237],[41,-213,112,-276,16,-223,-26,-303,6,-236],[39,-212,110,-275,14,-222,-29,-300,4,-234],[39,-211,109,-274,13,-221,-30,-299,3,-233],[81,-232,149,-294,81,-232,81,-232,0,-239],[85,-230,154,-291,85,-230,85,-230,5,-238],[87,-229,156,-289,87,-229,87,-229,7,-237],[95,-238,163,-305,89,-182,89,-182,7,-237],[94,-239,162,-306,88,-183,88,-183,6,-237],[92,-239,159,-307,86,-183,86,-183,3,-237],[89,-240,156,-308,84,-184,84,-184,0,-237],[88,-240,155,-308,83,-184,83,-184,-1,-237],[67,-137,114,-103,-72,-157,-34,-69,-4,-244],[67,-137,114,-103,-72,-157,-34,-69,-5,-244],[66,-137,113,-103,-73,-157,-35,-69,-5,-244]]}};
  var CLASSES = ['Warrior', 'Mage', 'Archer', 'Thief'];
  function normClass(c) {
    if (c === 'Warrior' || c === 'Mage' || c === 'Archer' || c === 'Thief') return c;
    var s = String(c == null ? '' : c).toLowerCase();
    if (s === 'mage' || s === 'wizard') return 'Mage'; if (s === 'archer' || s === 'bowman' || s === 'ranger') return 'Archer';
    if (s === 'thief' || s === 'rogue' || s === 'assassin') return 'Thief'; return 'Warrior';
  }
  var TIER_WORDS = { starter: 1, training: 1, common: 1, basic: 1, mid: 2, uncommon: 2, rare: 3, epic: 4, god: 5, legendary: 5, divine: 5, mythic: 5 };
  var GOD_IDS = { 'god-scythe': 1, 'god-staff': 1, 'heavenly-bow': 1, 'god-daggers': 1 };
  function tierOf(v) {
    if (v && typeof v === 'object') { if (GOD_IDS[v.id]) return 5; v = v.tier != null ? v.tier : v.tierName; }
    if (typeof v === 'string') { if (TIER_WORDS[v]) return TIER_WORDS[v]; var w = v.trim().toLowerCase(); if (TIER_WORDS[w]) return TIER_WORDS[w]; }
    v = num(v); if (!isFinite(v)) return 1; return Math.max(1, Math.min(5, Math.round(v)));
  }
  var KINDS = { Warrior: ['sword', 'scythe'], Mage: ['staff', 'staff'], Archer: ['bow', 'heavenbow'], Thief: ['daggers', 'daggers'] };
  var KIND_OK = { sword: 1, scythe: 1, staff: 1, bow: 1, heavenbow: 1, daggers: 1 };
  function weaponKind(cls, tier) { var k = KINDS[normClass(cls)]; return tierOf(tier) >= 5 ? k[1] : k[0]; }

  // geometry cache: one object per (class, clip, points source); built once, reused every frame
  var GEO = [], CLASS_I = { Warrior: 0, Mage: 1, Archer: 2, Thief: 3 }, KIND_I = { sword: 0, scythe: 1, staff: 2, bow: 3, heavenbow: 4, daggers: 5 };
  function P2(a) { return a && a.length >= 2 && isFinite(num(a[0])) && isFinite(num(a[1])) ? a : null; }
  var FB = new Float64Array(15 * 10);
  function readFrames(cls, god, src) {   // fills FB (hero units). returns true when every frame has hand + tip
    var i, p, rows, k = FRAME_PX;
    if (typeof src === 'function') {
      for (i = 0; i < 15; i++) {
        try { p = src(cls, god ? 'attack' : 'training/attack', i); } catch (e) { p = null; }
        if (!p || !P2(p.hand) || !P2(p.tip)) return false;
        putFrame(i, p.hand, p.tip, P2(p.hand2) || p.hand, P2(p.tip2) || P2(p.hand2) || p.tip, P2(p.chest), 1);
      }
      return autoUnits();
    }
    if (Array.isArray(src) && src.length >= 9) {
      for (i = 0; i < 15; i++) {
        p = src[Math.min(i, src.length - 1)];
        if (!p || !P2(p.hand) || !P2(p.tip)) return false;
        putFrame(i, p.hand, p.tip, P2(p.hand2) || p.hand, P2(p.tip2) || P2(p.hand2) || p.tip, P2(p.chest), 1);
      }
      return autoUnits();
    }
    rows = FALLBACK_POINTS[cls] && FALLBACK_POINTS[cls][god ? 'god' : 'training'];
    if (!rows) return false;
    for (i = 0; i < 15; i++) { p = rows[i]; for (var j = 0; j < 10; j++) FB[i * 10 + j] = p[j] * k; }
    return true;
  }
  function putFrame(i, h, t, h2, t2, c, k) {
    var o = i * 10; FB[o] = +h[0] * k; FB[o + 1] = +h[1] * k; FB[o + 2] = +t[0] * k; FB[o + 3] = +t[1] * k;
    FB[o + 4] = +h2[0] * k; FB[o + 5] = +h2[1] * k; FB[o + 6] = +t2[0] * k; FB[o + 7] = +t2[1] * k;
    FB[o + 8] = c ? +c[0] * k : NaN; FB[o + 9] = c ? +c[1] * k : NaN;
  }
  function autoUnits() {   // points given in canvas px (|y| > 120) -> hero units; fill a missing chest
    var big = 0, i;
    for (i = 0; i < 15; i++) if (Math.abs(FB[i * 10 + 3]) > 120 || Math.abs(FB[i * 10 + 1]) > 120) big++;
    for (i = 0; i < 150; i++) { if (big > 7) FB[i] *= FRAME_PX; }
    for (i = 0; i < 15; i++) if (!isFinite(FB[i * 10 + 8]) || !isFinite(FB[i * 10 + 9])) { FB[i * 10 + 8] = 1.5; FB[i * 10 + 9] = -28; }
    return true;
  }
  function wrapUp(a, ref) { while (a <= ref) a += TAU; while (a > ref + TAU) a -= TAU; return a; }
  function geometry(cls, kind, god, src, hitF) {
    var key = ((CLASS_I[cls] * 8 + (KIND_I[kind] || 0)) * 2 + (god ? 1 : 0)) * 16 + (hitF & 15);   // integer key: no string building per frame
    var cached = GEO[key];
    if (cached && cached.src === src) return cached;
    var g = cached || { src: null, ok: false };
    g.src = src;
    var ok = readFrames(cls, god, src) || readFrames(cls, god, null);
    var hf = Math.max(1, Math.min(12, hitF | 0)), wf = Math.max(0, hf - 3), ef = Math.min(14, hf + 3), o;
    // pivot = chest at the hit frame (the swing centre); tip keys in polar coordinates about it
    o = hf * 10;
    var px = ok ? FB[o + 8] : 1.5, py = ok ? FB[o + 9] : -28;
    if (!isFinite(px) || !isFinite(py) || Math.abs(px) > 40 || py > -8 || py < -60) { px = 1.5; py = -28; }
    g.px = px; g.py = py;
    function tipA(f) { var q = f * 10; return Math.atan2(FB[q + 3] - py, FB[q + 2] - px); }
    function tipR(f) { var q = f * 10, dx = FB[q + 2] - px, dy = FB[q + 3] - py; return Math.sqrt(dx * dx + dy * dy); }
    var a0 = -2.3, aH = 0.15, aE = 1.5, R = 17;
    if (ok) {
      a0 = tipA(wf); aH = wrapUp(tipA(hf), a0); aE = wrapUp(tipA(ef), aH);
      var sweep = aE - a0;
      if (!(sweep > 2.1 && sweep < 4.9) || aH - a0 < 0.6) { a0 = aH - 2.0; aE = aH + 1.35; }   // odd measurement: canonical overhead -> forward -> down
      R = Math.max(tipR(wf), tipR(hf), tipR(ef));
    }
    if (kind === 'sword' || kind === 'scythe') {
      if (aE - aH > 2.0) aE = aH + 2.0;            // keep the follow-through in front of the body
      if (aH - a0 > 2.6) a0 = aH - 2.6;
    }
    g.a0 = a0; g.aH = aH; g.aE = aE; g.R = Math.max(15, Math.min(26, R * 1.25));
    // muzzle (staff orb / bow nock / dagger tips) at the hit frame, and the per-frame tip track for the charge glow
    g.mx = ok ? FB[o + 2] : 16; g.my = ok ? FB[o + 3] : -34;
    g.t2x = ok ? FB[o + 6] : 12; g.t2y = ok ? FB[o + 7] : -24;
    g.track = g.track || new Float32Array(30);
    for (var f = 0; f < 15; f++) { g.track[f * 2] = ok ? FB[f * 10 + 2] : g.mx; g.track[f * 2 + 1] = ok ? FB[f * 10 + 3] : g.my; }
    if (!(Math.abs(g.mx) < 60 && g.my < 5 && g.my > -70)) { g.mx = 16; g.my = -34; }
    g.ok = ok;
    GEO[key] = g;
    return g;
  }

  // ---------------------------------------------------------------- scratch buffers (no per-frame allocation)
  var NMAX = 40;
  var CX = new Float32Array(NMAX), CY = new Float32Array(NMAX), NX = new Float32Array(NMAX), NY = new Float32Array(NMAX),
    TX = new Float32Array(NMAX), TY = new Float32Array(NMAX), WW = new Float32Array(NMAX),
    OX = new Float32Array(NMAX), OY = new Float32Array(NMAX), IX = new Float32Array(NMAX), IY = new Float32Array(NMAX);
  var PT = new Float32Array(2);
  var DASH_A = [5, 2.2, 1.4, 3], DASH_B = [2.5, 1.6, 7, 2.4], DASH_C = [1.2, 2.4], NODASH = [];

  // ---------------------------------------------------------------- per-draw state (one object, reused)
  var S = {
    ctx: null, C: null, el: 'none', cls: 'Warrior', kind: 'sword', tier: 1, god: false, low: false, rm: false,
    age: 0, H: HIT_MS, P: ATTACK_MS, k: 1, seed: 0, A: 1, g: null, ts: 1,
    tS: 0, tE: 0, fHit: 0.5, slope: 0, a0: 0, a1: 0, R: 18,          // swing
    mode: 0, sx0: 0, sy0: 0, sx1: 0, sy1: 0, sxc: 0, syc: 0, tf0: 0, tf1: 0,   // path segments (projectile / dagger)
    tx: 0, ty: 0, tI: 0, ix: 0, iy: 0, flight: 0,                      // target, impact
    parts: 0, side: 1, taper: 1.4, sharp: false
  };
  var BUDGET = { left: 240, at: -1e9 };
  var STATS = { draws: 0, drawn: 0, skipped: 0, errors: 0, particles: 0, lastMs: 0 };
  function takeParticles(n) {
    var cap = S.low ? cfg.maxParticlesLow : cfg.maxParticles;
    n = Math.min(n | 0, cap - S.parts, BUDGET.left); if (n <= 0) return 0;
    S.parts += n; BUDGET.left -= n; STATS.particles += n; return n;
  }

  // ---------------------------------------------------------------- the swing / flight paths (pure functions of time)
  // mode 0: melee arc about the pivot. 1: projectile (staff / bow). 2: dagger slash A. 3: dagger slash B.
  function swingF(t) {   // eased swing fraction: anticipation pull-back, accelerate into the hit frame, decelerate through
    var tS = S.tS, H = S.H, tE = S.tE, f0 = -0.06, fh = S.fHit, m = S.slope;
    if (t <= tS) return f0 * sstep(0, tS, t);
    if (t <= H) return hermite(f0, fh, 0, m * (H - tS), (t - tS) / (H - tS));
    if (t <= tE) return hermite(fh, 1, m * (tE - H), 0, (t - H) / (tE - H));
    return 1 + 0.035 * (1 - Math.exp(-(t - tE) / 90));
  }
  function pathAt(mode, t, out) {
    if (mode === 0) {
      var f = swingF(t), a = lerp(S.a0, S.a1, f), r = S.R * (0.9 + 0.14 * clamp01(f));
      out[0] = S.g.px + Math.cos(a) * r; out[1] = S.g.py + Math.sin(a) * r; return f;
    }
    if (mode === 1) {
      var u = clamp01((t - S.tf0) / (S.tf1 - S.tf0)), e = u < 1 ? 1 - Math.pow(1 - u, 1.35) : 1;
      out[0] = lerp(S.sx0, S.sx1, e); out[1] = lerp(S.sy0, S.sy1, e) - Math.sin(PI * e) * S.flight; return u;
    }
    // dagger slashes: quadratic bezier through a bulging control point
    var b = mode === 2 ? 0 : 1, t0 = S.tf0 + b * 34 * S.ts, t1 = t0 + 74 * S.ts;
    var v = clamp01((t - t0) / (t1 - t0)); v = 1 - Math.pow(1 - v, 2.2);
    var w = S.k * 16, cx = S.ix, cy = S.iy, sx, sy, ex, ey, qx, qy;
    if (b === 0) { sx = cx - w * 0.85; sy = cy - w * 1.15; ex = cx + w * 0.95; ey = cy + w * 0.95; qx = cx + w * 0.65; qy = cy - w * 0.55; }
    else { sx = cx + w * 1.0; sy = cy - w * 1.05; ex = cx - w * 0.9; ey = cy + w * 1.0; qx = cx + w * 0.75; qy = cy + w * 0.55; }
    var iv = 1 - v; out[0] = iv * iv * sx + 2 * iv * v * qx + v * v * ex; out[1] = iv * iv * sy + 2 * iv * v * qy + v * v * ey; return v;
  }

  // ---------------------------------------------------------------- brush ribbon
  // Fills CX/CY with n samples of a path between times tTail..tHead (tail -> head), builds normals, widths, edges.
  function samplePath(mode, tTail, tHead, n) {
    for (var i = 0; i < n; i++) { pathAt(mode, lerp(tTail, tHead, i / (n - 1)), PT); CX[i] = PT[0]; CY[i] = PT[1]; }
  }
  // oF: share of the width on the outer side (arcs 0.38 = crescent swoosh, trails 0.5). side: +1/-1 which normal is "outer".
  function buildEdges(n, W, oF, jag) {
    var i, dx, dy, l, sgn = S.side;
    for (i = 0; i < n; i++) {
      var a = i > 0 ? i - 1 : 0, b = i < n - 1 ? i + 1 : n - 1;
      dx = CX[b] - CX[a]; dy = CY[b] - CY[a]; l = Math.sqrt(dx * dx + dy * dy) || 1;
      TX[i] = dx / l; TY[i] = dy / l; NX[i] = -TY[i] * sgn; NY[i] = TX[i] * sgn;
      var u = i / (n - 1);
      // tapered brush: hair-thin tail, swells toward the head, blunt rounded head
      var w = S.sharp ? W * Math.pow(u, S.taper) * Math.pow(Math.max(0, 1 - u * u * u), 0.85) * 1.5 : W * Math.pow(u, S.taper) * Math.sqrt(Math.max(0, 1 - Math.pow(u, 9)));
      if (jag) w *= 0.8 + 0.4 * hh(i, jag);
      WW[i] = w;
      OX[i] = CX[i] + NX[i] * w * oF; OY[i] = CY[i] + NY[i] * w * oF;
      IX[i] = CX[i] - NX[i] * w * (1 - oF); IY[i] = CY[i] - NY[i] * w * (1 - oF);
    }
  }
  function pathLen(n) { var L = 0; for (var i = 1; i < n; i++) { var dx = CX[i] - CX[i - 1], dy = CY[i] - CY[i - 1]; L += Math.sqrt(dx * dx + dy * dy); } return L; }
  // band between fractions f0..f1 of the width (0 = inner edge, 1 = outer edge), smoothed with midpoint quadratics
  function bandPath(ctx, n, f0, f1, i0, i1) {
    var i, x, y, px, py;
    i0 = i0 || 0; i1 = i1 == null ? n - 1 : i1;
    ctx.beginPath();
    px = lerp(IX[i0], OX[i0], f1); py = lerp(IY[i0], OY[i0], f1); ctx.moveTo(px, py);
    for (i = i0 + 1; i <= i1; i++) { x = lerp(IX[i], OX[i], f1); y = lerp(IY[i], OY[i], f1); ctx.quadraticCurveTo(px, py, (px + x) / 2, (py + y) / 2); px = x; py = y; }
    ctx.lineTo(px, py);
    // rounded head cap
    x = lerp(IX[i1], OX[i1], f0); y = lerp(IY[i1], OY[i1], f0);
    ctx.quadraticCurveTo(CX[i1] + TX[i1] * WW[i1] * 0.55 * (f1 - f0), CY[i1] + TY[i1] * WW[i1] * 0.55 * (f1 - f0), x, y);
    px = x; py = y;
    for (i = i1 - 1; i >= i0; i--) { x = lerp(IX[i], OX[i], f0); y = lerp(IY[i], OY[i], f0); ctx.quadraticCurveTo(px, py, (px + x) / 2, (py + y) / 2); px = x; py = y; }
    ctx.closePath();
  }
  function linePath(ctx, n, f, i0, i1) {   // a line along the ribbon at width fraction f
    var i, x, y, px, py; i0 = i0 || 0; i1 = i1 == null ? n - 1 : i1;
    ctx.beginPath(); px = lerp(IX[i0], OX[i0], f); py = lerp(IY[i0], OY[i0], f); ctx.moveTo(px, py);
    for (i = i0 + 1; i <= i1; i++) { x = lerp(IX[i], OX[i], f); y = lerp(IY[i], OY[i], f); ctx.quadraticCurveTo(px, py, (px + x) / 2, (py + y) / 2); px = x; py = y; }
    ctx.lineTo(px, py);
  }
  // a line along the ribbon whose width fraction swirls (flowing water / flame / wind lines inside the stroke)
  function wavePath(ctx, n, f0, amp, fr, ph, i0, i1) {
    var i, x, y, px, py, f; i0 = i0 || 0; i1 = i1 == null ? n - 1 : i1;
    ctx.beginPath(); f = f0 + amp * Math.sin(i0 * fr + ph); px = lerp(IX[i0], OX[i0], f); py = lerp(IY[i0], OY[i0], f); ctx.moveTo(px, py);
    for (i = i0 + 1; i <= i1; i++) { f = f0 + amp * Math.sin(i * fr + ph); x = lerp(IX[i], OX[i], f); y = lerp(IY[i], OY[i], f); ctx.quadraticCurveTo(px, py, (px + x) / 2, (py + y) / 2); px = x; py = y; }
    ctx.lineTo(px, py);
  }
  var FLOW = { // per element: flow line colour key, count, swirl amplitude, frequency, speed
    flame: ['core', 2, 0.22, 0.7, 0.03], water: ['core', 3, 0.26, 0.45, 0.022], thunder: ['core', 1, 0.08, 1.4, 0.05], wind: ['core', 3, 0.1, 0.3, 0.03],
    frost: ['core', 2, 0.06, 0.25, 0.01], shadow: ['light', 2, 0.2, 0.55, 0.02], moon: ['core', 2, 0.12, 0.35, 0.015]
  };
  // the painted ribbon: ink rim, 3 cel bands + core, swirling flow lines, dry-brush bristles, gold rim, splatter
  function drawRibbon(ctx, n, a, thin) {
    var C = S.C, k = S.k, inkW = (thin ? 0.85 : 1.2) * k, i, j;
    if (a <= 0.01 || n < 3) return;
    var A = a * S.A, wind = S.el === 'wind';
    ctx.globalAlpha = A; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    bandPath(ctx, n, 0, 1); ctx.strokeStyle = INK; ctx.lineWidth = inkW * 2; ctx.stroke();
    ctx.fillStyle = C.deep; ctx.fill();
    if (wind) ctx.globalAlpha = A * 0.85;
    bandPath(ctx, n, 0.13, 0.91); ctx.fillStyle = C.mid; ctx.fill();
    if (!S.low || !thin) { bandPath(ctx, n, 0.5, 0.87, Math.floor(n * 0.12)); ctx.fillStyle = C.light; ctx.fill(); }
    ctx.globalAlpha = A;
    if (S.low) return;
    bandPath(ctx, n, 0.66, 0.79, Math.floor(n * 0.42)); ctx.fillStyle = S.rm && S.el !== 'shadow' ? C.light : C.core; ctx.fill();
    // swirling flow lines inside the stroke
    if (thin) { ctx.globalAlpha = 1; return; }   // echo / helix strands: bands + core only
    var fl = FLOW[S.el] || FLOW.moon, cnt = fl[1];
    ctx.strokeStyle = C[fl[0]];
    for (j = 0; j < cnt; j++) {
      ctx.lineWidth = (0.62 - j * 0.12) * k; ctx.globalAlpha = A * (0.95 - j * 0.15);
      wavePath(ctx, n, 0.34 + j * 0.2, fl[2], fl[3], j * 2.2 - S.age * fl[4], Math.floor(n * (0.2 + j * 0.1)), n - 2); ctx.stroke();
    }
    // dry-brush bristles: broken dark strokes that fray past the tail
    ctx.globalAlpha = A * 0.9; ctx.strokeStyle = C.deep; ctx.lineWidth = 0.38 * k;
    ctx.setLineDash(DASH_A); ctx.lineDashOffset = -S.age * 0.02;
    linePath(ctx, n, 0.22, 0, Math.floor(n * 0.75)); ctx.stroke();
    ctx.setLineDash(DASH_B); linePath(ctx, n, 0.58, 0, Math.floor(n * 0.55)); ctx.stroke();
    ctx.setLineDash(NODASH);
    ctx.strokeStyle = INK; ctx.lineWidth = 0.3 * k; ctx.globalAlpha = A * 0.7;
    for (j = 0; j < 3; j++) {   // loose bristle hairs trailing off the tail
      var f = 0.2 + j * 0.3, e = Math.floor(n * (0.25 + 0.1 * j)), sx = lerp(IX[e], OX[e], f), sy = lerp(IY[e], OY[e], f);
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.quadraticCurveTo(CX[1] + NX[1] * (f - 0.5) * 3 * k, CY[1] + NY[1] * (f - 0.5) * 3 * k, CX[0] - TX[0] * (2 + j * 1.5) * k + NX[0] * (f - 0.5) * 4 * k, CY[0] - TY[0] * (2 + j * 1.5) * k + NY[0] * (f - 0.5) * 4 * k); ctx.stroke();
    }
    // epic / god: gold rim on the outer edge
    if (S.tier >= 4) { ctx.globalAlpha = A; ctx.strokeStyle = S.god ? GOLD : C.accent; ctx.lineWidth = (S.god ? 0.7 : 0.5) * k; linePath(ctx, n, 0.985, Math.floor(n * 0.3), n - 1); ctx.stroke(); }
    // ink splatter flicked off the stroke
    ctx.fillStyle = INK;
    var sp = thin ? 3 : 5 + S.tier;
    for (i = 0; i < sp; i++) {
      var q = 1 + Math.floor(hh(i, S.seed + 31) * (n - 3)), off = hh(i, S.seed + 7) < 0.5 ? -0.25 - hh(i, 5) * 0.5 : 1.2 + hh(i, 6) * 0.5, r = (0.22 + hh(i, S.seed + 9) * 0.5) * k;
      ctx.globalAlpha = A * 0.85; ctx.beginPath(); ctx.arc(lerp(IX[q], OX[q], off) - TX[q] * 1.5 * k * hh(i, 3), lerp(IY[q], OY[q], off) - TY[q] * 1.5 * k * hh(i, 3), r, 0, TAU); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // ---------------------------------------------------------------- motif shapes (local coords, ink outlined, cel filled)
  function inkStroke(ctx, w) { ctx.strokeStyle = INK; ctx.lineWidth = w; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke(); }
  function tearPath(ctx, x, y, len, wid, rot, bend) {
    var c = Math.cos(rot), s = Math.sin(rot), b = bend || 0;
    var tx = x + c * len - s * len * b, ty = y + s * len + c * len * b;
    ctx.beginPath(); ctx.moveTo(tx, ty);
    ctx.quadraticCurveTo(x + c * len * 0.4 - s * wid * 1.2 - s * len * b * 0.3, y + s * len * 0.4 + c * wid * 1.2 + c * len * b * 0.3, x - s * wid, y + c * wid);
    ctx.arc(x, y, wid, rot + HALF, rot + PI * 1.5, false);
    ctx.quadraticCurveTo(x + c * len * 0.4 + s * wid * 1.2 - s * len * b * 0.3, y + s * len * 0.4 - c * wid * 1.2 + c * len * b * 0.3, tx, ty);
    ctx.closePath();
  }
  function flameTongue(ctx, x, y, len, wid, rot, bend, C, a) {
    if (len < 0.4) return;
    ctx.globalAlpha = a; tearPath(ctx, x, y, len, wid, rot, bend); ctx.fillStyle = C.mid; ctx.fill(); inkStroke(ctx, 0.7 * S.k);
    tearPath(ctx, x + Math.cos(rot) * wid * 0.2, y + Math.sin(rot) * wid * 0.2, len * 0.62, wid * 0.55, rot, bend * 1.3); ctx.fillStyle = C.light; ctx.fill();
    if (!S.low) { tearPath(ctx, x + Math.cos(rot) * wid * 0.3, y + Math.sin(rot) * wid * 0.3, len * 0.3, wid * 0.28, rot, bend); ctx.fillStyle = C.core; ctx.fill(); }
  }
  // shared local frame for the motif shapes (a module-level helper instead of a per-call closure)
  var PF = new Float64Array(6);
  function setP(x, y, s, c, sn, fy) { PF[0] = x; PF[1] = y; PF[2] = s; PF[3] = c; PF[4] = sn; PF[5] = fy; }
  function P(ux, uy) { uy *= PF[5]; PT[0] = PF[0] + (ux * PF[3] - uy * PF[4]) * PF[2]; PT[1] = PF[1] + (ux * PF[4] + uy * PF[3]) * PF[2]; }
  var SPX = new Float32Array(48), SPY = new Float32Array(48);
  // ukiyo-e crest: a tapered body that rises and curls forward into a spiral, cel banded, with white foam claws on the lip
  function waveCurl(ctx, x, y, s, rot, flip, C, a) {
    if (s < 0.4) return;
    var c = Math.cos(rot), sn = Math.sin(rot), fy = flip < 0 ? -1 : 1, i, N = S.low ? 10 : 16;
    setP(x, y, s, c, sn, fy);
    // centre line: from the trough behind (-1.2, 0.3) up the face and round the spiral (centre 0.25,-0.45)
    for (i = 0; i < N; i++) {
      var u = i / (N - 1), cx, cy, hw;
      if (u < 0.35) { var v = u / 0.35; cx = -1.2 + v * 1.05; cy = 0.3 - v * v * 0.95; }
      else { var th = PI * 1.15 + (u - 0.35) / 0.65 * PI * 1.45, r = 0.5 * (1 - (u - 0.35) / 0.65 * 0.72); cx = 0.25 + Math.cos(th) * r; cy = -0.42 + Math.sin(th) * r; }
      hw = 0.3 * Math.sin(PI * Math.min(1, u * 1.15)) * (1 - u * 0.55) + 0.02;
      // normal from neighbours is computed after; store centre + half width
      SPX[i] = cx; SPY[i] = cy; SPX[24 + i] = hw;
    }
    ctx.globalAlpha = a;
    for (var band = 0; band < 3; band++) {
      var k0 = band === 0 ? 1 : band === 1 ? 0.62 : 0.25, off = band === 0 ? 0 : band === 1 ? -0.12 : 0.35;
      ctx.beginPath();
      for (var side = 0; side < 2; side++) {
        for (var q = 0; q < N; q++) {
          i = side ? N - 1 - q : q;
          var a0 = i > 0 ? i - 1 : 0, b0 = i < N - 1 ? i + 1 : N - 1, dx = SPX[b0] - SPX[a0], dy = SPY[b0] - SPY[a0], l = Math.sqrt(dx * dx + dy * dy) || 1;
          var hw2 = SPX[24 + i] * k0, sh = SPX[24 + i] * off, sg = side ? -1 : 1;
          P(SPX[i] - dy / l * (sh + sg * hw2), SPY[i] + dx / l * (sh + sg * hw2));
          if (q === 0 && side === 0) ctx.moveTo(PT[0], PT[1]); else ctx.lineTo(PT[0], PT[1]);
        }
      }
      ctx.closePath();
      if (band === 0) { ctx.fillStyle = C.mid; ctx.fill(); inkStroke(ctx, 0.6 * S.k); }
      else { ctx.fillStyle = band === 1 ? C.deep : C.light; ctx.globalAlpha = a * (band === 1 ? 0.55 : 1); ctx.fill(); ctx.globalAlpha = a; }
    }
    // foam claws reaching forward off the lip
    var claws = S.low ? 2 : 4;
    for (i = 0; i < claws; i++) {
      var ang = -0.9 + i * 0.42, bx = 0.25 + Math.cos(PI * 1.5 + ang * 0.5) * 0.52, by = -0.42 + Math.sin(PI * 1.5 + ang * 0.5) * 0.52;
      P(bx, by); var x0 = PT[0], y0 = PT[1];
      P(bx + 0.32 + i * 0.03, by - 0.1 + i * 0.12); var x1 = PT[0], y1 = PT[1];
      P(bx + 0.05, by + 0.1); var x2 = PT[0], y2 = PT[1];
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo((x0 + x1) / 2 + (y1 - y0) * 0.25 * fy, (y0 + y1) / 2 - (x1 - x0) * 0.25 * fy, x1, y1); ctx.quadraticCurveTo((x1 + x2) / 2, (y1 + y2) / 2, x2, y2); ctx.closePath();
      ctx.fillStyle = WHITE; ctx.fill(); inkStroke(ctx, 0.4 * S.k);
    }
    if (!S.low) { P(-0.55, 0.05); dot(ctx, PT[0], PT[1], s * 0.07, WHITE, a); P(-0.3, -0.25); dot(ctx, PT[0], PT[1], s * 0.05, WHITE, a); }
  }
  function boltPath(ctx, x0, y0, x1, y1, segs, amp, seed) {
    var dx = x1 - x0, dy = y1 - y0, L = Math.sqrt(dx * dx + dy * dy) || 1, nx = -dy / L, ny = dx / L;
    ctx.beginPath(); ctx.moveTo(x0, y0);
    for (var i = 1; i < segs; i++) { var u = i / segs, o = (i & 1 ? 1 : -1) * amp * (0.45 + hh(i, seed) * 0.75); ctx.lineTo(x0 + dx * u + nx * o, y0 + dy * u + ny * o); }
    ctx.lineTo(x1, y1);
  }
  function bolt(ctx, x0, y0, x1, y1, w, seed, C, a, branch) {
    var segs = S.low ? 4 : 6, L = Math.sqrt((x1 - x0) * (x1 - x0) + (y1 - y0) * (y1 - y0)), amp = L * 0.16;
    ctx.globalAlpha = a; ctx.lineCap = 'round'; ctx.lineJoin = 'miter';
    boltPath(ctx, x0, y0, x1, y1, segs, amp, seed); ctx.strokeStyle = INK; ctx.lineWidth = w + 1.3 * S.k; ctx.stroke();
    ctx.strokeStyle = C.mid; ctx.lineWidth = w; ctx.stroke();
    ctx.strokeStyle = S.rm ? C.light : C.core; ctx.lineWidth = w * 0.4; ctx.stroke();
    if (branch && !S.low) {
      var u = 0.45 + hh(seed, 5) * 0.2, bx = lerp(x0, x1, u), by = lerp(y0, y1, u), ang = Math.atan2(y1 - y0, x1 - x0) + (hh(seed, 6) < 0.5 ? 0.7 : -0.7);
      bolt(ctx, bx, by, bx + Math.cos(ang) * L * 0.45, by + Math.sin(ang) * L * 0.45, w * 0.6, seed + 17, C, a, false);
    }
    ctx.lineJoin = 'round';
  }
  function gustCurl(ctx, x, y, r, rot, C, a, w) {   // open spiral hook with a straight gust tail
    if (r < 0.4) return;
    var c = Math.cos(rot), s = Math.sin(rot), i, th, rr;
    ctx.globalAlpha = a;
    for (var pass = 0; pass < 2; pass++) {
      ctx.beginPath(); ctx.moveTo(x - c * r * 2.4, y - s * r * 2.4);
      for (i = 0; i <= 10; i++) { th = -HALF + i * 0.5; rr = r * (1 - i / 16); var ux = Math.cos(th) * rr, uy = Math.sin(th) * rr + r; ctx.lineTo(x + ux * c - uy * s, y + ux * s + uy * c); }
      ctx.strokeStyle = pass ? C.light : INK; ctx.lineWidth = pass ? w : w + 1.2 * S.k; ctx.lineCap = 'round'; ctx.stroke();
    }
  }
  function leaf(ctx, x, y, s, rot, col, a) {
    var c = Math.cos(rot), sn = Math.sin(rot);
    ctx.globalAlpha = a; ctx.beginPath(); ctx.moveTo(x - c * s, y - sn * s);
    ctx.quadraticCurveTo(x - sn * s * 0.7, y + c * s * 0.7, x + c * s, y + sn * s);
    ctx.quadraticCurveTo(x + sn * s * 0.7, y - c * s * 0.7, x - c * s, y - sn * s);
    ctx.fillStyle = col; ctx.fill(); inkStroke(ctx, 0.5 * S.k);
    ctx.beginPath(); ctx.moveTo(x - c * s * 0.8, y - sn * s * 0.8); ctx.lineTo(x + c * s * 0.8, y + sn * s * 0.8); ctx.lineWidth = 0.3 * S.k; ctx.stroke();
  }
  function shard(ctx, x, y, s, rot, C, a) {   // ice crystal: light face + shadow face + ink rim + glint
    if (s < 0.3) return;
    var c = Math.cos(rot), sn = Math.sin(rot), w = s * 0.3;
    ctx.globalAlpha = a;
    ctx.beginPath(); ctx.moveTo(x + c * s, y + sn * s); ctx.lineTo(x - sn * w, y + c * w); ctx.lineTo(x - c * s * 0.45, y - sn * s * 0.45); ctx.lineTo(x + sn * w, y - c * w); ctx.closePath();
    ctx.fillStyle = C.mid; ctx.fill(); inkStroke(ctx, 0.55 * S.k);
    ctx.beginPath(); ctx.moveTo(x + c * s, y + sn * s); ctx.lineTo(x + sn * w, y - c * w); ctx.lineTo(x - c * s * 0.45, y - sn * s * 0.45); ctx.closePath();
    ctx.fillStyle = C.light; ctx.fill();
    ctx.beginPath(); ctx.moveTo(x + c * s * 0.75 + sn * w * 0.15, y + sn * s * 0.75 - c * w * 0.15); ctx.lineTo(x + sn * w * 0.55, y - c * w * 0.55);
    ctx.strokeStyle = WHITE; ctx.lineWidth = 0.35 * S.k; ctx.stroke();
  }
  function flake(ctx, x, y, r, a) {
    ctx.globalAlpha = a; ctx.strokeStyle = WHITE; ctx.lineWidth = 0.35 * S.k; ctx.beginPath();
    for (var i = 0; i < 3; i++) { var an = i * PI / 3 + 0.3; ctx.moveTo(x - Math.cos(an) * r, y - Math.sin(an) * r); ctx.lineTo(x + Math.cos(an) * r, y + Math.sin(an) * r); }
    ctx.stroke();
  }
  function smokePuff(ctx, x, y, r, C, a) {
    ctx.globalAlpha = a;
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.arc(x + r * 0.8, y - r * 0.35, r * 0.72, 0, TAU); ctx.arc(x - r * 0.7, y - r * 0.25, r * 0.62, 0, TAU);
    ctx.fillStyle = C.deep; ctx.fill();
    ctx.beginPath(); ctx.arc(x - r * 0.15, y - r * 0.3, r * 0.55, 0, TAU); ctx.fillStyle = C.mid; ctx.fill();
    ctx.beginPath(); ctx.arc(x + r * 0.1, y + r * 0.05, r * 0.98, 0.15, 1.5); ctx.strokeStyle = C.core; ctx.lineWidth = 0.5 * S.k; ctx.stroke();
  }
  function crescentPath(ctx, x, y, r, rot, thick) {
    var h = 0.62, c1x = x + Math.cos(rot) * r * thick, c1y = y + Math.sin(rot) * r * thick;
    var hx1 = x + Math.cos(rot + h) * r, hy1 = y + Math.sin(rot + h) * r;
    var r2 = Math.sqrt((hx1 - c1x) * (hx1 - c1x) + (hy1 - c1y) * (hy1 - c1y));
    var b1 = Math.atan2(hy1 - c1y, hx1 - c1x), b2 = Math.atan2(y + Math.sin(rot - h) * r - c1y, x + Math.cos(rot - h) * r - c1x);
    ctx.beginPath(); ctx.arc(x, y, r, rot + h, rot + TAU - h, false); ctx.arc(c1x, c1y, r2, b2, b1, true); ctx.closePath();
  }
  function crescent(ctx, x, y, r, rot, C, a) {
    if (r < 0.3) return;
    ctx.globalAlpha = a; crescentPath(ctx, x, y, r, rot, 0.32); ctx.fillStyle = C.light; ctx.fill(); inkStroke(ctx, 0.55 * S.k);
    crescentPath(ctx, x - Math.cos(rot) * r * 0.06, y - Math.sin(rot) * r * 0.06, r * 0.9, rot, 0.42); ctx.fillStyle = C.core; ctx.fill();
  }
  function star4(ctx, x, y, r, rot, col, a) {
    if (r < 0.2) return;
    ctx.globalAlpha = a; ctx.beginPath();
    for (var i = 0; i < 8; i++) { var an = rot + i * PI / 4, rr = i & 1 ? r * 0.28 : r; if (i) ctx.lineTo(x + Math.cos(an) * rr, y + Math.sin(an) * rr); else ctx.moveTo(x + Math.cos(an) * rr, y + Math.sin(an) * rr); }
    ctx.closePath(); ctx.fillStyle = col; ctx.fill(); inkStroke(ctx, 0.4 * S.k);
  }
  function dot(ctx, x, y, r, col, a) { if (r <= 0.05) return; ctx.globalAlpha = a; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fillStyle = col; ctx.fill(); }
  function inkDot(ctx, x, y, r, col, a) { if (r <= 0.05) return; ctx.globalAlpha = a; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fillStyle = col; ctx.fill(); inkStroke(ctx, 0.4 * S.k); }
  function burstStar(ctx, x, y, r, rays, rot, C, a, inner) {
    ctx.globalAlpha = a; ctx.beginPath();
    for (var i = 0; i < rays * 2; i++) {
      var an = rot + i * PI / rays + (i & 1 ? 0 : (hh(i, S.seed + 2) - 0.5) * 0.35), rr = i & 1 ? r * (inner || 0.3) : r * (0.5 + 0.8 * hh(i, S.seed + rays));
      if (i) ctx.lineTo(x + Math.cos(an) * rr, y + Math.sin(an) * rr); else ctx.moveTo(x + Math.cos(an) * rr, y + Math.sin(an) * rr);
    }
    ctx.closePath();
  }
  function ringStroke(ctx, x, y, r, w, col, a, sq) {
    if (r <= 0.1 || a <= 0.01) return;
    ctx.globalAlpha = a; ctx.beginPath(); ctx.ellipse(x, y, r, r * (sq || 1), 0, 0, TAU);
    ctx.strokeStyle = INK; ctx.lineWidth = w + 1.1 * S.k; ctx.stroke(); ctx.strokeStyle = col; ctx.lineWidth = w; ctx.stroke();
  }
  function halo(ctx, x, y, r, col, a) {   // soft glow from flat cel discs (no gradients)
    if (r <= 0.1 || a <= 0.01) return;
    var op = ctx.globalCompositeOperation; ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = col;
    ctx.globalAlpha = a * 0.16; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
    ctx.globalAlpha = a * 0.2; ctx.beginPath(); ctx.arc(x, y, r * 0.62, 0, TAU); ctx.fill();
    ctx.globalAlpha = a * 0.28; ctx.beginPath(); ctx.arc(x, y, r * 0.32, 0, TAU); ctx.fill();
    ctx.globalCompositeOperation = op;
  }

  // ---------------------------------------------------------------- element motifs riding a ribbon
  // pass 0 = under the ribbon (grows out from behind its edge), pass 1 = over it
  function ribbonMotifs(ctx, n, a, pass) {
    var C = S.C, el = S.el, k = S.k, i, j, step = S.low ? 2 : 1, t = S.age, w, g;
    if (a <= 0.02 || n < 4) return;
    a *= S.A;
    if (el === 'flame') {
      if (pass === 0) {   // big scrolling flame tongues licking back off the outer edge, small ones off the inner edge
        for (j = 0, i = Math.floor(n * 0.14); i < n - 1; i += step, j++) {
          w = WW[i]; if (w < 0.5) continue; g = i / n;
          var fl = 0.75 + 0.35 * Math.sin(t * 0.05 + j * 1.7), big = (j % 3 === 1) ? 1.35 : 0.85;
          var rot = Math.atan2(NY[i] * 0.75 - TY[i] * 1.0, NX[i] * 0.75 - TX[i] * 1.0);
          flameTongue(ctx, lerp(CX[i], OX[i], 0.55), lerp(CY[i], OY[i], 0.55), w * (1.0 + 1.1 * g) * fl * big, w * 0.42, rot, 0.5 * Math.sin(t * 0.035 + j * 1.3) + 0.15, C, a);
          if (!S.low && (j % 3 === 0)) flameTongue(ctx, lerp(CX[i], IX[i], 0.6), lerp(CY[i], IY[i], 0.6), w * 0.8 * fl, w * 0.24, Math.atan2(-NY[i] * 0.7 - TY[i], -NX[i] * 0.7 - TX[i]), -0.25, C, a * 0.9);
        }
      } else if (!S.low) {
        for (j = 0; j < 3; j++) { i = Math.floor(n * (0.5 + j * 0.15)); w = WW[i]; if (w < 1) continue; gustCurlCol(ctx, lerp(IX[i], OX[i], 0.55), lerp(IY[i], OY[i], 0.55), w * 0.22, Math.atan2(TY[i], TX[i]) + PI, C.core, C.light, a * 0.9, 0.4 * k); }
      }
    } else if (el === 'water') {
      if (pass === 1) {
        var spots = S.low ? 2 : 4;
        for (j = 0; j < spots; j++) {
          i = Math.floor(n * (0.3 + j * (0.62 / spots))); if (i >= n) continue; w = WW[i]; if (w < 0.8) continue;
          waveCurl(ctx, lerp(CX[i], OX[i], 0.55), lerp(CY[i], OY[i], 0.55), w * (1.15 + 0.35 * (j & 1)), Math.atan2(TY[i], TX[i]), S.side, C, a);
        }
        if (!S.low) {   // spray droplets thrown off the crest
          for (j = 0; j < 6; j++) {
            i = Math.floor(n * (0.45 + 0.5 * hh(j, S.seed + 1))); w = WW[i]; var d = (0.9 + hh(j, 2) * 1.2) * w;
            inkDot(ctx, OX[i] + NX[i] * d - TX[i] * d * 0.5, OY[i] + NY[i] * d - TY[i] * d * 0.5, (0.45 + hh(j, 3) * 0.5) * k, j & 1 ? WHITE : C.light, a);
          }
        }
      }
    } else if (el === 'thunder') {
      if (pass === 1) {
        var tick = S.rm ? 0 : Math.floor(t / 45), nb = S.low ? 2 : 4 + (S.tier >= 4 ? 1 : 0);
        for (j = 0; j < nb; j++) {
          i = Math.floor(n * (0.3 + 0.65 * hh(j + tick * 7, S.seed + 3))); if (i >= n) i = n - 1; w = WW[i]; if (w < 0.7) continue;
          var sgn = hh(j, tick + 11) < 0.65 ? 1 : -1, ln = w * (1.8 + hh(j, tick) * 1.4) + 2 * k;
          var bx = sgn > 0 ? OX[i] : IX[i], by = sgn > 0 ? OY[i] : IY[i];
          bolt(ctx, bx, by, bx + (NX[i] * sgn - TX[i] * 0.6) * ln, by + (NY[i] * sgn - TY[i] * 0.6) * ln, 0.9 * k, j * 13 + tick, C, a, true);
        }
      }
    } else if (el === 'wind') {
      if (pass === 0) {
        ctx.globalAlpha = a * 0.9; ctx.lineCap = 'round';
        for (j = 0; j < (S.low ? 1 : 4); j++) {   // slicing speed streaks running alongside
          ctx.strokeStyle = INK; ctx.lineWidth = (0.9 + 0.3 * (j & 1)) * k; var ff = j < 2 ? 1.3 + j * 0.35 : -0.35 - (j - 2) * 0.35;
          linePath(ctx, n, ff, Math.floor(n * (0.2 + j * 0.1)), n - 2 - j); ctx.stroke();
          ctx.strokeStyle = j & 1 ? C.mid : C.light; ctx.lineWidth = (0.45 + 0.2 * (j & 1)) * k; ctx.stroke();
        }
      } else {
        for (j = 0; j < (S.low ? 1 : 3); j++) {
          i = Math.floor(n * (0.38 + j * 0.22)); if (i >= n) continue; w = WW[i]; if (w < 0.8) continue;
          gustCurl(ctx, OX[i] + NX[i] * w * 0.35, OY[i] + NY[i] * w * 0.35, w * 0.55, Math.atan2(TY[i], TX[i]) + PI, C, a, 0.6 * k);
        }
        for (j = 0; j < (S.low ? 1 : 3); j++) { i = Math.floor(n * (0.4 + j * 0.2)); w = WW[i]; leaf(ctx, OX[i] + NX[i] * w * (0.9 + j * 0.3), OY[i] + NY[i] * w * (0.9 + j * 0.3), 1.4 * k, t * 0.02 + j * 2, j & 1 ? C.accent : C.mid, a); }
      }
    } else if (el === 'frost') {
      if (pass === 0) {
        for (j = 0, i = Math.floor(n * 0.22); i < n - 1; i += 2 * step, j++) {
          w = WW[i]; if (w < 0.6) continue;
          var grow = sstep(0, 0.45, i / n);
          shard(ctx, lerp(CX[i], OX[i], 0.6), lerp(CY[i], OY[i], 0.6), w * (1.25 + 0.8 * hh(j, S.seed)) * grow, Math.atan2(NY[i] - TY[i] * 0.45, NX[i] - TX[i] * 0.45) + (hh(j, 4) - 0.5) * 0.6, C, a);
          if (!S.low && (j % 2 === 0)) shard(ctx, lerp(CX[i], IX[i], 0.7), lerp(CY[i], IY[i], 0.7), w * 0.6 * grow, Math.atan2(-NY[i] - TY[i] * 0.3, -NX[i] - TX[i] * 0.3), C, a * 0.9);
        }
      } else if (!S.low) {
        for (j = 0; j < 5; j++) { i = 1 + Math.floor(hh(j, S.seed + 5) * (n - 2)); w = WW[i]; flake(ctx, OX[i] + NX[i] * w * 0.8, OY[i] + NY[i] * w * 0.8 + j * 0.6 * k, (0.9 + w * 0.12) * k, a); }
      }
    } else if (el === 'shadow') {
      if (pass === 0) {
        for (j = 0, i = 1; i < n * 0.75; i += 2 * step, j++) {
          w = WW[i] + 1.4 * k; smokePuff(ctx, CX[i] - TX[i] * w * 0.5 + NX[i] * (hh(j, 2) - 0.5) * w, CY[i] - TY[i] * w * 0.5 + NY[i] * (hh(j, 2) - 0.5) * w - 0.5 * j * k, w * (0.5 + 0.2 * hh(j, 9)), C, a * 0.9);
        }
      } else {
        ctx.globalAlpha = a; ctx.strokeStyle = INK; ctx.lineWidth = 1.5 * k; linePath(ctx, n, 1.0, Math.floor(n * 0.15)); ctx.stroke();
        ctx.strokeStyle = RED_HI; ctx.lineWidth = 0.75 * k; ctx.stroke();
        ctx.strokeStyle = RED; ctx.lineWidth = 0.5 * k; linePath(ctx, n, 0.04, Math.floor(n * 0.4)); ctx.stroke();
        if (!S.low) for (j = 0; j < 4; j++) {   // ink drips
          i = Math.floor(n * (0.3 + 0.6 * hh(j, S.seed + 13))); var dl = (1.5 + 2.5 * hh(j, 3)) * k * sstep(0, 1, i / n);
          ctx.beginPath(); ctx.moveTo(IX[i], IY[i]); ctx.lineTo(IX[i], IY[i] + dl); ctx.strokeStyle = INK; ctx.lineWidth = 0.8 * k; ctx.stroke(); dot(ctx, IX[i], IY[i] + dl, 0.65 * k, INK, a);
        }
      }
    } else if (el === 'moon') {
      if (pass === 1) {
        for (j = 0; j < (S.low ? 1 : 3); j++) {
          i = Math.floor(n * (0.32 + j * 0.24)); if (i >= n) continue; w = WW[i]; if (w < 0.8) continue;
          crescent(ctx, OX[i] + NX[i] * w * 0.65, OY[i] + NY[i] * w * 0.65, w * 0.6, Math.atan2(-NY[i], -NX[i]) + 0.6 + t * 0.004, C, a);
        }
        for (j = 0; j < (S.low ? 2 : 6); j++) {
          i = 1 + Math.floor(hh(j, S.seed + 21) * (n - 2)); w = WW[i];
          var tw = 0.55 + 0.45 * Math.sin(t * 0.03 + j * 2.1);
          star4(ctx, OX[i] + NX[i] * w * (0.6 + hh(j, 8)), OY[i] + NY[i] * w * (0.6 + hh(j, 8)), (1 + w * 0.2) * tw, t * 0.004, j % 3 ? C.accent : C.core, a);
        }
        ctx.globalAlpha = a; ctx.strokeStyle = GOLD; ctx.lineWidth = 0.5 * k; linePath(ctx, n, 1.0, Math.floor(n * 0.3)); ctx.stroke();
      }
    }
  }
  function gustCurlCol(ctx, x, y, r, rot, c1, c2, a, w) {   // small swirl in the flame body
    var c = Math.cos(rot), s = Math.sin(rot), i, th, rr; ctx.globalAlpha = a; ctx.beginPath();
    for (i = 0; i <= 9; i++) { th = -HALF + i * 0.55; rr = r * (1 - i / 14); var ux = Math.cos(th) * rr - r * 1.2 * (1 - i / 9), uy = Math.sin(th) * rr + r; if (i) ctx.lineTo(x + ux * c - uy * s, y + ux * s + uy * c); else ctx.moveTo(x + ux * c - uy * s, y + ux * s + uy * c); }
    ctx.strokeStyle = c2; ctx.lineWidth = w * 1.8; ctx.lineCap = 'round'; ctx.stroke(); ctx.strokeStyle = c1; ctx.lineWidth = w; ctx.stroke();
  }

  // ---------------------------------------------------------------- particles (stateless: position is a function of age)
  // emitted along the path between t0..t1 (or from a point), drift by element, fade in and out
  function particle(ctx, kind, x, y, s, rot, a) {
    var C = S.C;
    switch (kind) {
      case 'flame': if (S.low || rot < 2) dot(ctx, x, y, s * 0.42, rot < 1 ? C.core : C.light, a); else flameTongue(ctx, x, y, s * 1.6, s * 0.42, -HALF + Math.sin(rot) * 0.4, 0.2, C, a); break;
      case 'water': inkDot(ctx, x, y, s * 0.55, (rot > 3 ? WHITE : C.light), a); break;
      case 'thunder': star4(ctx, x, y, s, rot, C.light, a); break;
      case 'wind': leaf(ctx, x, y, s * 0.9, rot, rot > 3 ? C.accent : C.mid, a); break;
      case 'frost': if (rot > 3.5) shard(ctx, x, y, s * 1.1, rot, C, a); else flake(ctx, x, y, s * 0.8, a); break;
      case 'shadow': if (rot > 4) { ctx.globalAlpha = a; ctx.beginPath(); ctx.moveTo(x - s, y); ctx.lineTo(x + s, y - s * 0.3); ctx.lineWidth = 0.6 * S.k; ctx.strokeStyle = RED_HI; ctx.stroke(); } else smokePuff(ctx, x, y, s * 0.7, C, a * 0.8); break;
      case 'moon': star4(ctx, x, y, s * 0.9, rot, rot > 3 ? C.accent : C.core, a); break;
    }
  }
  // drift: vx, vy initial (units/ms), gravity by element
  var GRAV = { flame: -0.00009, water: 0.00032, thunder: 0.00005, wind: -0.00002, frost: 0.00006, shadow: -0.00006, moon: -0.00001 };
  var DRAG = { flame: 0.9, water: 1, thunder: 0.7, wind: 0.8, frost: 0.85, shadow: 0.75, moon: 0.6 };
  function emitAlong(ctx, mode, count, t0, t1, life, spd, salt) {
    var n = takeParticles(count), el = S.el, g = GRAV[el] || 0, dr = DRAG[el] || 1;
    for (var i = 0; i < n; i++) {
      var tb = lerp(t0, t1, hh(i, S.seed + salt)), age = S.age - tb, L = life * (0.6 + 0.6 * hh(i, salt + 3));
      if (age <= 0 || age >= L) continue;
      var m = mode;
      if (mode === 2 && (i & 1)) m = 3;
      pathAt(m, tb, PT);
      var an = hh(i, salt + 5) * TAU, v = spd * (0.4 + hh(i, salt + 7)), x = PT[0], y = PT[1];
      var tt = age * Math.pow(dr, age / 100);
      x += Math.cos(an) * v * tt; y += Math.sin(an) * v * tt + g * age * age * 0.5;
      if (el === 'wind') x += Math.sin(age * 0.012 + i) * 1.2 * S.k;
      var a = env(age, 0, L, 40, L * 0.55) * S.A, s = (1.1 + hh(i, salt + 9) * 0.9) * S.k;
      particle(ctx, el, x, y, s, hh(i, salt + 11) * 6.28 + age * 0.006 * (i & 1 ? 1 : -1), a);
    }
  }
  function emitBurst(ctx, x, y, count, t0, life, spd, salt, spread, dir) {
    var n = takeParticles(count), el = S.el, g = GRAV[el] || 0, dr = DRAG[el] || 1;
    for (var i = 0; i < n; i++) {
      var tb = t0 + hh(i, salt + 1) * 40, age = S.age - tb, L = life * (0.55 + 0.6 * hh(i, salt + 3));
      if (age <= 0 || age >= L) continue;
      var an = (dir == null ? hh(i, salt + 5) * TAU : dir + (hh(i, salt + 5) - 0.5) * spread), v = spd * (0.35 + hh(i, salt + 7));
      var tt = age * Math.pow(dr, age / 100), r0 = (2 + 3 * hh(i, salt + 13)) * S.k, px = x + Math.cos(an) * (r0 + v * tt), py = y + Math.sin(an) * (r0 + v * tt) + g * age * age * 0.5;
      if (el === 'wind') px += Math.sin(age * 0.012 + i) * 1.4 * S.k;
      var a = env(age, 0, L, 30, L * 0.6) * S.A, s = (1.1 + hh(i, salt + 9) * 1.0) * S.k;
      particle(ctx, el, px, py, s, hh(i, salt + 11) * 6.28 + age * 0.008 * (i & 1 ? 1 : -1), a);
    }
  }

  // ---------------------------------------------------------------- impact burst + residue at the hit point
  function impact(ctx, x, y, tI, size) {
    var C = S.C, el = S.el, k = S.k, R = size * k, age = S.age - tI;
    if (age < -10) return;
    var dur = 210 * S.ts, u = clamp01(age / dur), a = S.A, i, an, rr;
    if (u < 1) {
      var pop = 1 - Math.pow(1 - clamp01(age / 70), 3), fade = 1 - sstep(0.35, 1, u);
      // shock ring
      var ru = clamp01((age - 25) / (dur * 0.7)); if (ru > 0 && ru < 1) { ctx.globalAlpha = a * (1 - ru) * 0.9; ctx.beginPath(); ctx.ellipse(x, y, R * (1.0 + 0.9 * ru), R * (1.0 + 0.9 * ru) * (el === 'water' ? 0.55 : 1), 0, 0, TAU); ctx.strokeStyle = C.light; ctx.lineWidth = 1.3 * k * (1 - ru); ctx.stroke(); }
      // spiky ink burst with cel bands
      if (fade > 0.02) {
        var rot = S.seed * 0.7 + age * 0.0015, rays = S.low ? 8 : 11;
        burstStar(ctx, x, y, R * 0.95 * pop, rays, rot, C, a * fade); ctx.fillStyle = el === 'shadow' ? C.deep : C.mid; ctx.fill(); inkStroke(ctx, 0.9 * k);
        burstStar(ctx, x, y, R * 0.7 * pop, rays, rot, C, a * fade); ctx.fillStyle = el === 'shadow' ? C.mid : C.light; ctx.fill();
        burstStar(ctx, x, y, R * 0.42 * pop, rays, rot + 0.2, C, a * fade, 0.5); ctx.fillStyle = el === 'shadow' ? C.light : C.core; ctx.fill();
        if (!S.rm) { burstStar(ctx, x, y, R * 0.24 * pop * (1 - u), 5, rot, C, a * fade, 0.55); ctx.fillStyle = el === 'shadow' ? C.core : WHITE; ctx.fill(); }
        else if (el === 'shadow') { burstStar(ctx, x, y, R * 0.22 * pop, 5, rot, C, a * fade * 0.8, 0.55); ctx.fillStyle = C.core; ctx.fill(); }
      }
      // element signature
      var eA = a * (1 - sstep(0.55, 1, u)), grow = sstep(0, 0.45, u);
      if (el === 'flame') {
        for (i = 0; i < (S.low ? 4 : 7); i++) { an = i * TAU / 7 + S.seed; rr = R * (0.35 + 0.55 * grow); flameTongue(ctx, x + Math.cos(an) * rr * 0.4, y + Math.sin(an) * rr * 0.4, rr * (0.9 + 0.3 * Math.sin(age * 0.05 + i)), rr * 0.2, an - 0.35, 0.15, C, eA); }
      } else if (el === 'water') {
        waveCurl(ctx, x - R * 0.35, y + R * 0.1, R * 0.55 * (0.5 + grow * 0.6), -0.25, 1, C, eA);
        if (!S.low) waveCurl(ctx, x + R * 0.35, y + R * 0.1, R * 0.5 * (0.5 + grow * 0.6), PI + 0.25, -1, C, eA);
        for (i = 0; i < (S.low ? 4 : 8); i++) {   // splash crown droplets on ballistic arcs
          an = -PI * (0.12 + 0.76 * i / 7); var sp = R * 0.06 * (0.7 + hh(i, 4) * 0.6), ta = Math.max(0, age);
          inkDot(ctx, x + Math.cos(an) * sp * ta * 0.12, y + Math.sin(an) * sp * ta * 0.12 + 0.0009 * ta * ta, (0.9 + hh(i, 2) * 0.7) * k * (1 - u * 0.6), i & 1 ? WHITE : C.light, eA);
        }
      } else if (el === 'thunder') {
        var tick = S.rm ? 0 : Math.floor(age / 40);
        for (i = 0; i < (S.low ? 3 : 5); i++) { an = i * TAU / 5 + hh(i, tick + 2) * 0.8; rr = R * (0.8 + 0.6 * grow); bolt(ctx, x, y, x + Math.cos(an) * rr, y + Math.sin(an) * rr, 1.1 * k, i * 7 + tick, C, eA, true); }
      } else if (el === 'wind') {
        for (i = 0; i < (S.low ? 2 : 4); i++) { an = i * TAU / 4 + age * 0.006; gustCurl(ctx, x + Math.cos(an) * R * 0.6 * grow, y + Math.sin(an) * R * 0.6 * grow, R * 0.22, an + HALF, C, eA, 0.6 * k); }
      } else if (el === 'frost') {
        for (i = 0; i < (S.low ? 5 : 8); i++) { an = -HALF + (i - 3.5) * 0.42 + hh(i, 5) * 0.2; shard(ctx, x, y, R * (0.55 + 0.5 * hh(i, 3)) * grow * (1 - sstep(0.75, 1, u) * 0.5), an, C, eA); }
      } else if (el === 'shadow') {
        smokePuff(ctx, x, y, R * 0.5 * (0.6 + grow), C, eA * 0.9);
        ctx.globalAlpha = eA; ctx.lineCap = 'round';
        for (i = 0; i < 2; i++) {   // red cross slash
          var sa = i ? -0.75 : 0.75, L = R * 1.1 * sstep(0, 0.25, u);
          ctx.beginPath(); ctx.moveTo(x - Math.cos(sa) * L, y - Math.sin(sa) * L); ctx.lineTo(x + Math.cos(sa) * L, y + Math.sin(sa) * L);
          ctx.strokeStyle = INK; ctx.lineWidth = 2.4 * k; ctx.stroke(); ctx.strokeStyle = RED; ctx.lineWidth = 1.3 * k; ctx.stroke(); ctx.strokeStyle = RED_HI; ctx.lineWidth = 0.45 * k; ctx.stroke();
        }
      } else if (el === 'moon') {
        crescent(ctx, x - R * 0.2, y, R * 0.55 * (0.5 + 0.5 * grow), -0.5 + age * 0.006, C, eA);
        if (!S.low) crescent(ctx, x + R * 0.2, y, R * 0.45 * (0.5 + 0.5 * grow), PI - 0.5 - age * 0.006, C, eA * 0.9);
        ringStroke(ctx, x, y, R * 1.15 * grow, 0.5 * k, GOLD, eA * 0.7);
      }
    }
    // residue: element particles flung from the hit point, lingering to the end of the clip
    var life = Math.max(120, S.P - tI + 40);
    emitBurst(ctx, x, y, S.low ? 5 : 10 + S.tier * 2, tI, life, 0.05 * k * (el === 'thunder' ? 1.6 : 1), 71, el === 'flame' || el === 'shadow' ? 2.2 : TAU, el === 'flame' || el === 'shadow' ? -HALF : null);
    // ground marks when the hit is near the ground line
    if (!S.low && y > -40 && age > 0) {
      var ga = a * env(age, 0, life, 60, life * 0.5), gx = x, gy = 0;
      if (el === 'frost') { for (i = 0; i < 4; i++) shard(ctx, gx + (i - 1.5) * 3 * k, gy, (2 + hh(i, 9) * 2.5) * k * sstep(0, 120, age), -HALF + (i - 1.5) * 0.35, C, ga); }
      else if (el === 'water') ringStroke(ctx, gx, gy, R * (0.4 + 0.8 * clamp01(age / life)), 0.5 * k, C.light, ga * 0.8, 0.22);
    }
  }

  // ---------------------------------------------------------------- weapon tip glow during the wind-up ("breath" gathering)
  function gather(ctx, x, y, t0, t1, r) {
    var a = env(S.age, t0, t1 + 60, 40, 80) * S.A; if (a <= 0.01) return;
    var C = S.C, k = S.k, n = S.low ? 3 : 6, i;
    halo(ctx, x, y, r * 1.2, C.mid, a * 0.8);
    for (i = 0; i < n; i++) {   // motes spiralling in
      var ph = ((S.age - t0) / 160 + i / n) % 1, an = i * TAU / n + ph * 2.2 + S.seed, rr = r * 1.9 * (1 - ph);
      particle(ctx, S.el, x + Math.cos(an) * rr, y + Math.sin(an) * rr, (0.7 + 0.5 * ph) * k, an, a * sstep(0, 0.3, ph) * (1 - sstep(0.85, 1, ph)));
    }
    star4(ctx, x, y, r * 0.55 * (0.7 + 0.3 * Math.sin(S.age * 0.04)), S.age * 0.006, S.rm ? C.light : C.core, a);
  }

  // ---------------------------------------------------------------- deliveries
  function ribbonPass(ctx, n, W, oF, jagSalt, life, thin) {
    buildEdges(n, W, oF, S.el === 'thunder' ? jagSalt + (S.rm ? 0 : Math.floor(S.age / 45)) : 0);
    if (!thin) ribbonMotifs(ctx, n, life, 0);
    drawRibbon(ctx, n, life, thin);
    if (!thin) ribbonMotifs(ctx, n, life, 1);
  }
  function deliverMelee(ctx) {   // sword / scythe: the arc trail along the swing
    var g = S.g, scy = S.kind === 'scythe', ts = S.ts, k = S.k;
    S.side = -1;   // the swing turns clockwise on screen: outward = -(perp of the tangent)
    var lag = (scy ? 150 : 125) * ts, tHead = Math.min(S.age, S.tE + 40 * ts), tTail = Math.max(0, S.age - lag);
    var n = S.low ? 14 : (scy ? 32 : 28);
    pathAt(0, Math.min(S.age, S.tS), PT); gather(ctx, PT[0], PT[1], 0, S.tS + 30 * ts, 3.4 * k);   // wind-up: the breath gathers on the blade
    if (tHead - tTail > 4 && S.age > S.tS) {
      var life = env(S.age, S.tS, S.P, 30, S.P - S.tE - 40 * ts), W = (scy ? 12 : 10) * k;
      S.taper = 1.5;
      if (S.tier >= 3 && !S.low && !scy) {   // tier 3-4: a thinner echo stroke inside, a beat behind
        var sR = S.R; S.R = sR * 0.72; samplePath(0, Math.max(0, tTail - 15 * ts), Math.max(0, tHead - 28 * ts), n); S.R = sR;
        ribbonPass(ctx, n, W * 0.5, 0.4, 7, life * 0.8, true);
      }
      if (scy && !S.low) {   // god scythe: a second reaping crescent outside the first
        var sR2 = S.R; S.R = sR2 * 1.22; samplePath(0, Math.max(0, tTail + 20 * ts), Math.max(0, tHead - 10 * ts), n); S.R = sR2;
        ribbonPass(ctx, n, W * 0.42, 0.5, 9, life * 0.75, true);
      }
      samplePath(0, tTail, tHead, n);
      if (S.el === 'water' || S.el === 'wind') wobble(n, 0.7 * k, 0.02);
      ribbonPass(ctx, n, W, 0.4, 1, life, false);
    }
    emitAlong(ctx, 0, S.low ? 4 : 10 + S.tier * 2, S.tS, S.tE, 300 * ts, 0.018 * k, 13);
    pathAt(0, S.H, PT);
    impact(ctx, PT[0] + (PT[0] - g.px) * 0.15, PT[1] + (PT[1] - g.py) * 0.15, S.H, scy ? 13 : 11);
  }
  function wobble(n, amp, fr) {   // flowing undulation along the ribbon (water / wind)
    for (var i = 1; i < n - 1; i++) {
      var dx = CX[i + 1] - CX[i - 1], dy = CY[i + 1] - CY[i - 1], l = Math.sqrt(dx * dx + dy * dy) || 1, o = Math.sin(i * 0.9 - S.age * fr) * amp * (i / n);
      CX[i] += -dy / l * o; CY[i] += dx / l * o;
    }
  }
  function projectileHead(ctx, x, y, dir, u) {   // staff: shaped element projectile (not a beam)
    var C = S.C, k = S.k * (S.god ? 1.2 : 1), el = S.el, t = S.age, c = Math.cos(dir), s = Math.sin(dir), a = S.A, i, r = 5.2 * k;
    halo(ctx, x, y, r * 1.7, C.mid, a * 0.8);
    if (el === 'flame') {   // fireball with streaming tongues
      for (i = 0; i < 5; i++) flameTongue(ctx, x + c * r * 0.2, y + s * r * 0.2, r * (2.8 - Math.abs(i - 2) * 0.5) * (0.85 + 0.2 * Math.sin(t * 0.05 + i)), r * 0.5, dir + PI + (i - 2) * 0.32, 0.2 * Math.sin(t * 0.03 + i), C, a);
      inkDot(ctx, x, y, r, C.mid, a); dot(ctx, x + c * r * 0.18, y + s * r * 0.18, r * 0.66, C.light, a); dot(ctx, x + c * r * 0.32 - s * r * 0.1, y + s * r * 0.32 + c * r * 0.1, r * 0.32, S.rm ? C.light : C.core, a);
    } else if (el === 'water') {   // a travelling wave crest riding a water orb
      inkDot(ctx, x, y, r * 0.8, C.mid, a); dot(ctx, x - r * 0.15, y - r * 0.2, r * 0.45, C.light, a);
      waveCurl(ctx, x - c * r * 0.2 - s * r * 0.3, y - s * r * 0.2 + c * r * 0.3, r * 1.45, dir, 1, C, a);
      waveCurl(ctx, x - c * r * 0.9 + s * r * 0.5, y - s * r * 0.9 - c * r * 0.5, r * 0.9, dir, -1, C, a * 0.9);
    } else if (el === 'thunder') {   // ball lightning throwing arcs
      var tick = S.rm ? 0 : Math.floor(t / 40);
      for (i = 0; i < (S.low ? 3 : 6); i++) { var an = i * TAU / 6 + tick * 0.9 + hh(i, tick) * 0.5; bolt(ctx, x, y, x + Math.cos(an) * r * (1.8 + hh(i, tick + 3)), y + Math.sin(an) * r * (1.8 + hh(i, tick + 3)), 0.8 * S.k, tick * 5 + i, C, a, !S.low); }
      inkDot(ctx, x, y, r * 0.85, C.mid, a); dot(ctx, x, y, r * 0.55, C.light, a); dot(ctx, x, y, r * 0.28, S.rm ? C.light : C.core, a);
    } else if (el === 'wind') {   // spinning gust cyclone with leaves
      for (i = 0; i < 3; i++) gustCurl(ctx, x + Math.cos(t * 0.03 + i * 2.1) * r * 0.45, y + Math.sin(t * 0.03 + i * 2.1) * r * 0.45, r * 0.8, t * 0.03 + i * 2.1, C, a, 0.65 * S.k);
      for (i = 0; i < (S.low ? 1 : 4); i++) leaf(ctx, x + Math.cos(t * 0.025 + i * 1.6) * r * 1.6, y + Math.sin(t * 0.025 + i * 1.6) * r * 1.6, 1.5 * S.k, t * 0.02 + i, i & 1 ? C.accent : C.mid, a);
    } else if (el === 'frost') {   // ice lance with a crown of shards
      for (i = 0; i < (S.low ? 2 : 5); i++) shard(ctx, x - c * r * 0.6, y - s * r * 0.6, r * (1.0 + 0.2 * (i & 1)), dir + PI + (i - 2) * 0.42, C, a * 0.9);
      shard(ctx, x - c * r * 0.9, y - s * r * 0.9, r * 3.0, dir, C, a);
      flake(ctx, x - c * r * 1.6, y - s * r * 1.6, r * 0.5, a);
    } else if (el === 'shadow') {   // ink skull-orb: smoke, red rim, a slit eye
      smokePuff(ctx, x - c * r * 0.7, y - s * r * 0.7, r * 0.85, C, a);
      inkDot(ctx, x, y, r, C.deep, a);
      ctx.globalAlpha = a; ctx.beginPath(); ctx.arc(x, y, r, dir - 1.3, dir + 1.3); ctx.strokeStyle = C.core; ctx.lineWidth = 0.9 * S.k; ctx.stroke();
      ctx.beginPath(); ctx.ellipse(x + c * r * 0.3, y + s * r * 0.3, r * 0.42, r * 0.13, dir, 0, TAU); ctx.fillStyle = RED_HI; ctx.fill();
    } else if (el === 'moon') {   // a spinning crescent blade with a star core
      crescent(ctx, x, y, r * 1.6, dir + PI + t * 0.025, C, a);
      if (!S.low) crescent(ctx, x - c * r * 0.4, y - s * r * 0.4, r * 1.1, dir + t * 0.025, C, a * 0.8);
      star4(ctx, x, y, r * 0.6, t * 0.01, C.accent, a);
    }
  }
  function setFlight(x0, y0, x1, y1, t0, dur, arcH) { S.sx0 = x0; S.sy0 = y0; S.sx1 = x1; S.sy1 = y1; S.tf0 = t0; S.tf1 = t0 + dur; S.flight = arcH; }
  function deliverStaff(ctx) {
    var g = S.g, ts = S.ts, k = S.k, H = S.H, C = S.C;
    // the orb follows the painted tip (eased between the held key frames)
    var fi = Math.min(14, S.age / (S.P / 15)), f0 = Math.floor(fi), f1 = Math.min(14, f0 + 1), fr = sstep(0, 1, fi - f0);
    var ox = lerp(g.track[f0 * 2], g.track[f1 * 2], fr), oy = lerp(g.track[f0 * 2 + 1], g.track[f1 * 2 + 1], fr);
    var charge = sstep(0, H, S.age), relA = 1 - sstep(H, H + 90 * ts, S.age);
    if (S.age < H + 90 * ts) {
      var a = relA * S.A, r = (2.6 + 2.6 * charge) * k;
      halo(ctx, ox, oy, r * 1.6, C.mid, a);
      if (!S.low) {   // rotating sigil ring around the orb
        ctx.globalAlpha = a * charge; ctx.beginPath(); ctx.arc(ox, oy, r * 1.75, 0, TAU); ctx.strokeStyle = INK; ctx.lineWidth = 1.2 * k; ctx.stroke(); ctx.strokeStyle = S.god ? GOLD : C.light; ctx.lineWidth = 0.5 * k; ctx.stroke();
        for (var i = 0; i < 6; i++) { var an = i * TAU / 6 + S.age * 0.006; shardTick(ctx, ox + Math.cos(an) * r * 1.75, oy + Math.sin(an) * r * 1.75, an, a * charge); }
      }
      gather(ctx, ox, oy, 0, H, r);
      inkDot(ctx, ox, oy, r * 0.75, C.mid, a); dot(ctx, ox - r * 0.15, oy - r * 0.15, r * 0.45, C.light, a);
      if (S.age >= H) { var ru = clamp01((S.age - H) / (90 * ts)); ringStroke(ctx, ox, oy, r * (1.2 + 1.6 * ru), 0.9 * k * (1 - ru), C.light, S.A * (1 - ru)); }
    }
    // the shot: a shaped head with a short painted wake that swirls behind it
    var flight = 125 * ts;
    setFlight(g.mx, g.my, S.tx, S.ty, H, flight, 6 * k);
    if (S.age > H) {
      var tHead = Math.min(S.age, H + flight), tTail = Math.max(H, S.age - 70 * ts), n = S.low ? 12 : 22;
      S.side = 1; S.taper = 1.25;
      if (tHead - tTail > 3) {
        var life = env(S.age, H, S.P, 20, S.P - H - flight - 20 * ts);
        samplePath(1, tTail, tHead, n);
        wobble(n, (S.el === 'water' || S.el === 'wind' ? 2.2 : 1.0) * k, 0.03);
        ribbonPass(ctx, n, 7.5 * k * (S.god ? 1.2 : 1), 0.5, 1, life * 0.95, false);
      }
      if (S.age < H + flight) {
        var u = pathAt(1, S.age, PT), hx = PT[0], hy = PT[1]; pathAt(1, S.age - 12, PT);
        projectileHead(ctx, hx, hy, Math.atan2(hy - PT[1], hx - PT[0]), u);
      }
      emitAlong(ctx, 1, S.low ? 4 : 9 + S.tier * 2, H, H + flight, 260 * ts, 0.012 * k, 17);
    }
    impact(ctx, S.tx, S.ty, H + flight, S.god ? 14 : 12);
  }
  function shardTick(ctx, x, y, an, a) { var k = S.k; ctx.globalAlpha = a; ctx.beginPath(); ctx.moveTo(x + Math.cos(an) * 1.1 * k, y + Math.sin(an) * 1.1 * k); ctx.lineTo(x - Math.sin(an) * 0.6 * k, y + Math.cos(an) * 0.6 * k); ctx.lineTo(x - Math.cos(an) * 1.1 * k, y - Math.sin(an) * 1.1 * k); ctx.lineTo(x + Math.sin(an) * 0.6 * k, y - Math.cos(an) * 0.6 * k); ctx.closePath(); ctx.fillStyle = S.god ? GOLD : S.C.light; ctx.fill(); inkStroke(ctx, 0.35 * k); }
/*HBV2-START*/
  // ---------------------------------------------------------------- Heavenly Bow arrows v2 (3 selectable styles, shared by hero-anim.js and element-fx.js)
  // 'A' Gold Feather: slim gold arrow, red ink ribbon trail with a soft falloff and gold embers, gold star-burst and feather flecks.
  // 'B' Celestial Streak: white-gold needle arrow, hairline streak, 3 fading after-images, twinkling motes, ring pop with starlets.
  // 'C' Brushstroke Arrow: ink-black arrow outlined in gold, tapering calligraphy brush trail with a wash and ink drips, ink splash with droplets.
  // One shot is a pure function of (fl: flight 0..1, ik: impact 0..1): no state, no Math.random, no per-frame allocation, flat colours (no additive glow).
  // Drawn in a local frame (x along the shot, origin at the muzzle, 1 unit = the caller's ctx unit x o.m).
  var HBV2 = (function () {
    var PI = Math.PI, TAU = PI * 2, NOD = [];
    var K_INK = '#14060c', K_GOLD = '#ffc94a', K_GOLDHI = '#fff0b8', K_GOLDD = '#b8740f', K_RED = '#c0142e', K_REDHI = '#ff4d5e', K_REDD = '#7a0a1c', K_WHITE = '#ffffff', K_CREAM = '#fff6dc', K_CREAMD = '#e6d3b0', K_PALE = '#cdd5ee';
    var NP = 20, PX = new Float32Array(NP), PY = new Float32Array(NP), WJ = new Float32Array(NP),
      AX = new Float32Array(NP), AY = new Float32Array(NP), BX = new Float32Array(NP), BY = new Float32Array(NP);
    var ctx = null, GX = 0, GY = 1;
    function cl(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
    function ss(a, b, x) { var t = cl((x - a) / (b - a)); return t * t * (3 - 2 * t); }
    function eo(t) { t = 1 - cl(t); return 1 - t * t * t; }
    function hs(i, s) { var v = Math.sin(i * 127.1 + s * 311.7) * 43758.5453; return v - Math.floor(v); }
    function norm(s) { if (typeof s !== 'string') return ''; s = s.trim().toUpperCase(); return s === 'A' || s === 'B' || s === 'C' || s === 'B1' || s === 'B2' || s === 'B3' || s === 'B4' ? s : ''; }
    function base(s) { return s === 'B1' || s === 'B2' || s === 'B3' || s === 'B4' ? 'B' : s; }   // B1..B4 = Celestial Streak + small white feathers

    // ---- small shapes
    function star(x, y, R, r0, rot, fill, edge, ew, pts) {
      var i, rr, an, k = pts * 2;
      ctx.beginPath();
      for (i = 0; i < k; i++) { rr = i & 1 ? r0 : (i % 4 === 0 ? R : R * 0.6); an = rot + i * PI / pts; ctx.lineTo(x + Math.cos(an) * rr, y + Math.sin(an) * rr); }
      ctx.closePath(); ctx.fillStyle = fill; ctx.fill(); if (ew > 0) { ctx.strokeStyle = edge; ctx.lineWidth = ew; ctx.stroke(); }
    }
    function twinkle(x, y, r, rot, fill, edge) {   // 4-point sparkle with a hair cross
      ctx.beginPath(); ctx.moveTo(x - Math.cos(rot) * r * 1.9, y - Math.sin(rot) * r * 1.9); ctx.lineTo(x + Math.cos(rot) * r * 1.9, y + Math.sin(rot) * r * 1.9);
      ctx.moveTo(x + Math.sin(rot) * r * 1.9, y - Math.cos(rot) * r * 1.9); ctx.lineTo(x - Math.sin(rot) * r * 1.9, y + Math.cos(rot) * r * 1.9); ctx.strokeStyle = fill; ctx.lineWidth = 0.14; ctx.stroke();
      star(x, y, r, r * 0.22, rot, fill, edge, edge ? 0.2 : 0, 2);
    }
    function leaf(x, y, len, rot, fill, edge) {   // tiny feather fleck / leaf with a centre line
      var c = Math.cos(rot), s = Math.sin(rot), w = len * 0.34;
      ctx.beginPath(); ctx.moveTo(x + c * len, y + s * len); ctx.quadraticCurveTo(x - s * w, y + c * w, x - c * len * 0.8, y - s * len * 0.8); ctx.quadraticCurveTo(x + s * w, y - c * w, x + c * len, y + s * len); ctx.closePath();
      ctx.fillStyle = fill; ctx.fill(); ctx.strokeStyle = edge; ctx.lineWidth = 0.2; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x + c * len * 0.8, y + s * len * 0.8); ctx.lineTo(x - c * len * 0.6, y - s * len * 0.6); ctx.strokeStyle = edge; ctx.lineWidth = 0.1; ctx.stroke();
    }
    function drop(x, y, r, rot, stretch, fill, rim) {   // ink droplet, stretched along its travel
      ctx.beginPath(); ctx.ellipse(x, y, r * stretch, r, rot, 0, TAU); ctx.fillStyle = fill; ctx.fill(); if (rim) { ctx.strokeStyle = rim; ctx.lineWidth = 0.2; ctx.stroke(); }
    }


    // ---- small white feather (heavenly bow B1..B4). Local frame: centre at (0,0), tip toward +x, length len.
    // Layers: ink outline, white fill, cel shade on the lower vane, curved rachis + bare quill, barb strokes, soft notched tip, flutter (tumble = seen edge-on).
    function feather(x, y, len, rot, tumble, alpha, variant) {
      if (!(alpha > 0.02) || len < 0.4) return;
      var fl = Math.cos(tumble), aw = Math.abs(fl), s = fl < 0 ? -1 : 1, w = len * 0.3 * Math.max(0.16, aw), L2 = len / 2, i, px, py;
      var a0 = ctx.globalAlpha;
      ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.globalAlpha = a0 * alpha;
      // outline of the two vanes (asymmetric: the trailing edge is a little wider), with a couple of notches near the tip
      ctx.beginPath();
      ctx.moveTo(-L2 - len * 0.16, 0);
      ctx.quadraticCurveTo(-L2 * 0.5, -w * 0.62, -L2 * 0.05, -w * 0.98);
      ctx.lineTo(L2 * 0.12, -w * 0.9); ctx.lineTo(L2 * 0.2, -w * 0.62); ctx.lineTo(L2 * 0.34, -w * 0.66);      // notch
      ctx.quadraticCurveTo(L2 * 0.78, -w * 0.5, L2, -w * 0.05 * s);
      ctx.quadraticCurveTo(L2 * 0.8, w * 1.15 * 0.55, L2 * 0.3, w * 1.15);
      ctx.lineTo(L2 * 0.2, w * 0.95); ctx.lineTo(L2 * 0.08, w * 1.18);
      ctx.quadraticCurveTo(-L2 * 0.5, w * 1.12, -L2, w * 0.3);
      ctx.closePath();
      ctx.fillStyle = K_WHITE; ctx.fill(); ctx.strokeStyle = K_INK; ctx.lineWidth = 0.3; ctx.stroke();
      // cel shade: lower vane slightly cooler / darker
      ctx.save(); ctx.clip(); ctx.beginPath(); ctx.moveTo(-L2 - len * 0.2, 0.06); ctx.lineTo(L2 + 0.3, 0.02);
      ctx.quadraticCurveTo(L2 * 0.5, w * 1.4, -L2 * 0.4, w * 1.5); ctx.closePath(); ctx.fillStyle = '#d5dbee'; ctx.globalAlpha = a0 * alpha * (0.35 + 0.65 * aw); ctx.fill(); ctx.restore();
      // gold-tinted edge on the upper vane highlight
      ctx.beginPath(); ctx.moveTo(-L2 * 0.5, -w * 0.5); ctx.quadraticCurveTo(L2 * 0.1, -w * 0.82, L2 * 0.7, -w * 0.4); ctx.strokeStyle = '#fffdf4'; ctx.lineWidth = 0.18; ctx.stroke();
      // rachis: curved, dark gold, with the bare quill sticking out at the base
      ctx.beginPath(); ctx.moveTo(-L2 - len * 0.2, s * 0.02); ctx.quadraticCurveTo(-L2 * 0.2, s * 0.06, L2 * 0.94, -w * 0.02 * s); ctx.strokeStyle = K_GOLDD; ctx.lineWidth = 0.16; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-L2 - len * 0.2, s * 0.02); ctx.lineTo(-L2 * 0.92, s * 0.02); ctx.strokeStyle = K_GOLD; ctx.lineWidth = 0.24; ctx.stroke();
      if (!LOW && w > 0.45) {   // barbs: short strokes from the rachis toward the vane edge, angled forward
        ctx.beginPath();
        for (i = 0; i < 4; i++) { px = -L2 * 0.6 + i * L2 * 0.34; ctx.moveTo(px, 0); ctx.lineTo(px + len * 0.12, -w * 0.78); ctx.moveTo(px, 0); ctx.lineTo(px + len * 0.12, w * 0.86); }
        ctx.strokeStyle = '#b7bdd4'; ctx.lineWidth = 0.1; ctx.globalAlpha = a0 * alpha * 0.9; ctx.stroke();
      }
      ctx.restore(); ctx.globalAlpha = a0;
    }
    // ---- arrow art. palettes: shaft / shade / hi, head / headShade / headHi, vane / vaneShade / vaneEdge / band / barb, outline
    var PAL_A = { sh: K_GOLD, shD: K_GOLDD, shH: K_GOLDHI, hd: K_GOLD, hdD: K_GOLDD, hdH: K_GOLDHI, vn: K_WHITE, vnD: K_CREAMD, vnE: K_INK, band: K_RED, barb: '#d8bf94', bind: K_RED, outline: K_INK, ow: 0 },
      PAL_B = { sh: K_WHITE, shD: K_PALE, shH: K_WHITE, hd: K_WHITE, hdD: K_GOLD, hdH: K_WHITE, vn: K_CREAM, vnD: K_GOLDHI, vnE: K_INK, band: K_GOLD, barb: K_GOLD, bind: K_GOLD, outline: K_INK, ow: 0 },
      PAL_B2 = { sh: K_WHITE, shD: K_PALE, shH: K_WHITE, hd: K_WHITE, hdD: K_GOLD, hdH: K_WHITE, vn: K_WHITE, vnD: '#dfe3f0', vnE: K_INK, band: K_GOLD, barb: '#a9b0c8', bind: K_GOLD, outline: K_INK, ow: 0 },
      PAL_C = { sh: K_INK, shD: '#000000', shH: K_GOLD, hd: K_INK, hdD: '#000000', hdH: K_GOLD, vn: K_INK, vnD: '#2a0f19', vnE: K_GOLD, band: K_RED, barb: K_GOLD, bind: K_RED, outline: K_GOLD, ow: 1 };
    var TT = 0;     // clock (ms) of the shot being drawn
    var RM = false; // reduced motion of the shot being drawn
    var BI = 0;    // B rendition index 1..4 (0 = plain B or other styles)
    var VP = '';   // rendition being drawn (B2 gets an extra feather detail pass)
    function vane(fx, vl, h, P, a, shadeK) {   // one feather vane: swept polygon, cel shade near the quill, barb strokes, ink / gold edge
      var ah = Math.abs(h); if (ah < 0.08) return;
      var s = h < 0 ? -1 : 1;
      ctx.beginPath(); ctx.moveTo(fx + vl, s * 0.15); ctx.quadraticCurveTo(fx + vl * 0.5, h * 0.95, fx - 1.5, h); ctx.quadraticCurveTo(fx - 0.1, h * 0.3, fx + 0.5, 0); ctx.closePath();
      ctx.fillStyle = shadeK ? P.vnD : P.vn; ctx.fill();
      if (!shadeK) {   // cel band along the quill
        ctx.beginPath(); ctx.moveTo(fx + vl, s * 0.15); ctx.quadraticCurveTo(fx + vl * 0.55, h * 0.42, fx - 1.2, h * 0.46); ctx.quadraticCurveTo(fx - 0.1, h * 0.14, fx + 0.5, 0); ctx.closePath(); ctx.fillStyle = P.vnD; ctx.fill();
      }
      ctx.strokeStyle = P.vnE; ctx.lineWidth = 0.42;
      ctx.beginPath(); ctx.moveTo(fx + vl, s * 0.15); ctx.quadraticCurveTo(fx + vl * 0.5, h * 0.95, fx - 1.5, h); ctx.quadraticCurveTo(fx - 0.1, h * 0.3, fx + 0.5, 0); ctx.closePath(); ctx.stroke();
      if (!LOW && ah > 0.7) {   // feather barbs
        ctx.strokeStyle = P.barb; ctx.lineWidth = 0.15; ctx.globalAlpha *= 0.85; ctx.beginPath();
        for (var b = 0; b < 3; b++) { var bx = fx + vl * (0.78 - b * 0.24); ctx.moveTo(bx, s * 0.12); ctx.lineTo(bx - 0.9 - b * 0.1, h * (0.78 - b * 0.06)); }
        ctx.stroke(); ctx.globalAlpha /= 0.85;
      }
      ctx.beginPath(); ctx.moveTo(fx + vl * 0.78, s * 0.2); ctx.quadraticCurveTo(fx + vl * 0.38, h * 0.62, fx - 0.5, h * 0.84); ctx.strokeStyle = P.band; ctx.lineWidth = 0.4; ctx.stroke();   // colour stripe
      if (VP === 'B2' && !LOW && ah > 0.6) {   // quill + extra barbs on the pronounced white fletching
        ctx.beginPath(); ctx.moveTo(fx + vl * 1.02, s * 0.15); ctx.lineTo(fx - 1.4, h * 0.9); ctx.strokeStyle = K_GOLDD; ctx.lineWidth = 0.14; ctx.stroke();
        ctx.beginPath(); for (var b2 = 0; b2 < 3; b2++) { var qx = fx + vl * (0.66 - b2 * 0.22); ctx.moveTo(qx, h * 0.08); ctx.lineTo(qx - 0.4, h * (0.5 - b2 * 0.04)); }
        ctx.strokeStyle = '#a9b0c8'; ctx.lineWidth = 0.1; ctx.stroke();
      }
    }
    var LOW = false;
    function arrowBody(st, L, roll, t, V) {
      V = V || ''; var isB = st === 'B' || st.charAt(0) === 'B';
      VP = V;
      var P = st === 'A' ? PAL_A : V === 'B2' ? PAL_B2 : isB ? PAL_B : PAL_C, k, th, h, hl = st === 'B' ? 5.3 : st === 'C' ? 3.8 : 4.8, hw = st === 'B' ? 1.55 : st === 'C' ? 2.05 : 1.95, vw = st === 'B' ? 2.5 : 2.7, i, nv = LOW ? 2 : 3;
      // fletching: 3 vanes around the shaft (back ones first, darker); their height follows the roll, so the feathers visibly spin
      for (k = 0; k < 2; k++) {
        var fx = -L + 0.5 + k * 3.4, vl = k ? 3.1 : 4.4, vh = k ? vw * 0.76 : vw;
        if (V === 'B2') { vl *= 1.5; vh *= 1.6; }
        for (i = 0; i < nv; i++) { th = roll + (k ? 0.5 : 0) + i * TAU / nv; if (Math.cos(th) < 0) vane(fx, vl, vh * Math.sin(th), P, 1, true); }
        for (i = 0; i < nv; i++) { th = roll + (k ? 0.5 : 0) + i * TAU / nv; if (Math.cos(th) >= 0) vane(fx, vl, vh * Math.sin(th), P, 1, false); }
      }
      // shaft: outline, base, cel shade underside, top highlight, spiral ticks that scroll with the roll, binding wraps, nock
      var sx0 = -L + 1, sx1 = -hl + 0.9;
      ctx.beginPath(); ctx.moveTo(sx0, 0); ctx.lineTo(sx1, 0);
      if (P.ow) { ctx.strokeStyle = P.outline; ctx.lineWidth = 1.7; ctx.stroke(); ctx.strokeStyle = K_INK; ctx.lineWidth = 0.92; ctx.stroke(); }
      else { ctx.strokeStyle = P.outline; ctx.lineWidth = st === 'B' ? 1.4 : 1.6; ctx.stroke(); ctx.strokeStyle = P.sh; ctx.lineWidth = st === 'B' ? 0.62 : 0.86; ctx.stroke(); ctx.beginPath(); ctx.moveTo(sx0, 0.2); ctx.lineTo(sx1, 0.2); ctx.strokeStyle = P.shD; ctx.lineWidth = 0.34; ctx.stroke(); }
      ctx.beginPath(); ctx.moveTo(sx0 + 1, -0.2); ctx.lineTo(sx1 - 0.3, -0.2); ctx.strokeStyle = P.shH; ctx.lineWidth = P.ow ? 0.16 : 0.2; ctx.stroke();
      if (!LOW) {
        ctx.beginPath(); for (i = 0; i < 4; i++) { var tx = -L + 8.5 + ((i * 2.2 + roll * 1.4) % 8.8); if (tx < sx1 - 0.4 && tx > sx0 + 4) { ctx.moveTo(tx, -0.35); ctx.lineTo(tx - 0.5, 0.35); } }
        ctx.strokeStyle = P.ow ? K_GOLD : P.outline; ctx.lineWidth = 0.12; ctx.globalAlpha *= 0.7; ctx.stroke(); ctx.globalAlpha /= 0.7;
      }
      for (i = 0; i < 2; i++) { var bx = -hl - 1.4 - i * 1.5; ctx.beginPath(); ctx.moveTo(bx, -0.95); ctx.lineTo(bx, 0.95); ctx.strokeStyle = K_INK; ctx.lineWidth = 0.8; ctx.stroke(); ctx.strokeStyle = P.bind; ctx.lineWidth = 0.42; ctx.stroke(); }
      ctx.beginPath(); ctx.arc(-L + 0.6, 0, 0.62, 0, TAU); ctx.fillStyle = P.ow ? K_RED : K_GOLD; ctx.fill(); ctx.strokeStyle = K_INK; ctx.lineWidth = 0.28; ctx.stroke();
      // head
      if (st === 'B') {   // needle: slim diamond, white upper half, gold lower half, ridge line, highlight
        ctx.beginPath(); ctx.moveTo(0.9, 0); ctx.lineTo(-2.5, -hw); ctx.lineTo(-hl, 0); ctx.lineTo(-2.5, hw); ctx.closePath();
        ctx.fillStyle = P.hd; ctx.fill(); ctx.save(); ctx.clip(); ctx.fillStyle = P.hdD; ctx.fillRect(-hl - 1, 0.04, hl + 3, 3); ctx.restore();
        ctx.strokeStyle = K_INK; ctx.lineWidth = 0.52; ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0.4, -0.12); ctx.lineTo(-2.3, -hw * 0.72); ctx.strokeStyle = K_WHITE; ctx.lineWidth = 0.26; ctx.stroke();
        ctx.beginPath(); ctx.moveTo(-0.6, 0); ctx.lineTo(-hl + 0.6, 0); ctx.strokeStyle = K_GOLDD; ctx.lineWidth = 0.14; ctx.stroke();
      } else if (st === 'C') {   // broad barbed head with a notched back, gold outline over ink
        ctx.beginPath(); ctx.moveTo(0.8, 0); ctx.lineTo(-hl + 0.2, -hw); ctx.quadraticCurveTo(-hl * 0.62, 0, -hl + 0.2, hw); ctx.closePath();
        ctx.fillStyle = K_INK; ctx.fill(); ctx.strokeStyle = K_GOLD; ctx.lineWidth = 0.62; ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0.1, -0.1); ctx.lineTo(-hl * 0.7, -hw * 0.62); ctx.strokeStyle = K_GOLDHI; ctx.lineWidth = 0.2; ctx.stroke();
        ctx.beginPath(); ctx.moveTo(-0.3, 0.05); ctx.lineTo(-2.4, 0.05); ctx.strokeStyle = K_RED; ctx.lineWidth = 0.38; ctx.stroke();
      } else {   // gold leaf head: cel shade lower half, highlight edge, ridge
        ctx.beginPath(); ctx.moveTo(0.7, 0); ctx.quadraticCurveTo(-hl * 0.42, -hw * 1.2, -hl, -hw * 0.72); ctx.lineTo(-hl * 0.74, 0); ctx.lineTo(-hl, hw * 0.72); ctx.quadraticCurveTo(-hl * 0.42, hw * 1.2, 0.7, 0); ctx.closePath();
        ctx.fillStyle = P.hd; ctx.fill(); ctx.save(); ctx.clip(); ctx.fillStyle = P.hdD; ctx.fillRect(-hl - 1, 0.04, hl + 3, 3); ctx.restore();
        ctx.strokeStyle = K_INK; ctx.lineWidth = 0.56; ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0.1, -0.2); ctx.quadraticCurveTo(-hl * 0.4, -hw * 0.8, -hl * 0.82, -hw * 0.52); ctx.strokeStyle = P.hdH; ctx.lineWidth = 0.3; ctx.stroke();
        ctx.beginPath(); ctx.moveTo(-0.4, 0); ctx.lineTo(-hl * 0.7, 0); ctx.strokeStyle = K_GOLDD; ctx.lineWidth = 0.15; ctx.stroke();
      }
    }

    // ---- ribbon helpers: PX / PY hold the centre line (tail of the arrow first), WJ the half width at each sample
    function edges(n, wm, jag, seed) {
      var i, a, b, dx, dy, l, nx, ny, w;
      for (i = 0; i < n; i++) {
        a = i > 0 ? i - 1 : 0; b = i < n - 1 ? i + 1 : n - 1; dx = PX[b] - PX[a]; dy = PY[b] - PY[a]; l = Math.sqrt(dx * dx + dy * dy) || 1; nx = -dy / l; ny = dx / l;
        w = WJ[i] * wm; AX[i] = PX[i] + nx * w * (jag ? 0.72 + 0.56 * hs(i, seed) : 1); AY[i] = PY[i] + ny * w * (jag ? 0.72 + 0.56 * hs(i + 40, seed) : 1);
        BX[i] = PX[i] - nx * w * (jag ? 0.72 + 0.56 * hs(i + 80, seed) : 1); BY[i] = PY[i] - ny * w * (jag ? 0.72 + 0.56 * hs(i + 120, seed) : 1);
      }
    }
    function ribbonPath(n) {
      var i, px = AX[0], py = AY[0], x, y;
      ctx.beginPath(); ctx.moveTo(px, py);
      for (i = 1; i < n; i++) { x = AX[i]; y = AY[i]; ctx.quadraticCurveTo(px, py, (px + x) / 2, (py + y) / 2); px = x; py = y; }
      ctx.lineTo(px, py); px = BX[n - 1]; py = BY[n - 1]; ctx.lineTo(px, py);
      for (i = n - 2; i >= 0; i--) { x = BX[i]; y = BY[i]; ctx.quadraticCurveTo(px, py, (px + x) / 2, (py + y) / 2); px = x; py = y; }
      ctx.closePath();
    }
    function centreLine(n, from, to, off, wm) {
      var i, x, y, px = 0, py = 0, a, b, dx, dy, l;
      ctx.beginPath();
      for (i = from; i <= to; i++) {
        a = i > 0 ? i - 1 : 0; b = i < n - 1 ? i + 1 : n - 1; dx = PX[b] - PX[a]; dy = PY[b] - PY[a]; l = Math.sqrt(dx * dx + dy * dy) || 1;
        x = PX[i] - dy / l * WJ[i] * wm * off; y = PY[i] + dx / l * WJ[i] * wm * off;
        if (i === from) { ctx.moveTo(x, y); px = x; py = y; } else { ctx.quadraticCurveTo(px, py, (px + x) / 2, (py + y) / 2); px = x; py = y; }
      }
      ctx.lineTo(px, py);
    }
    // path samples from the arrow's tail backwards (index 0 = tail end next to the arrow, n-1 = far end of the trail)
    function trailPts(n, e, span, len, arc, rip, ph, ripF, off) {
      var j, u, ej, tl = len / span, e0 = e - off / span;
      for (j = 0; j < n; j++) {
        u = j / (n - 1); ej = e0 - u * tl; if (ej < 0) ej = 0;
        PX[j] = 2 + span * ej; PY[j] = -arc * Math.sin(PI * ej) + Math.sin(u * ripF - ph) * rip * u * (0.4 + 0.6 * u);
      }
    }

    // ---- one shot. o: { x, y, ang, m, D, fl, ik, sc, a, low, rm, seed, t (ms), pal? }
    function drawShot(c, st, o) {
      var fl = o.fl, ik = o.ik, a = o.a, i, j, n, span, e, sc = o.sc || 1, L, m = o.m, low = !!o.low, rm = !!o.rm, t = rm ? 0 : o.t || 0, seed = o.seed | 0; RM = rm; TT = t;
      if (!(a > 0.01) || !(fl > 0) || !(m > 0)) return;
      var pal = o.pal || null, vr = hs(7, seed), V = st, stb = base(st); BI = V === 'B1' ? 1 : V === 'B2' ? 2 : V === 'B3' ? 3 : V === 'B4' ? 4 : 0;
      st = stb;
      ctx = c; LOW = low;
      c.save(); c.translate(o.x, o.y); c.rotate(o.ang); c.scale(m, m); c.lineCap = 'round'; c.lineJoin = 'round'; c.setLineDash(NOD);
      GX = Math.sin(o.ang); GY = Math.cos(o.ang);   // world "down" in the local frame (droplets / embers fall)
      L = (st === 'B' ? 18 : st === 'C' ? 16 : 17) * sc * (0.96 + 0.08 * vr);
      var arc = 1.0 + 0.9 * vr;   // each shot lobs a little differently
      span = o.D - 2; e = fl < 1 ? 1 - Math.pow(1 - fl, 1.55 + 0.3 * hs(3, seed)) : 1;
      var born = ss(0, 0.1, fl), tf = 1 - ss(0.8, 1, fl), roll = rm ? 0.6 : seed * 1.7 + t * 0.016 * (0.8 + 0.4 * vr);
      var clock = fl < 1 ? fl : 1 + ik * 0.55;
      var tg = Math.atan2(-arc * PI * Math.cos(PI * e), span) + (rm ? 0 : 0.045 * Math.sin(t * 0.045 + seed) * (1 - fl));   // slight flutter that settles
      var hx0 = 2 + span * e, hy0 = -arc * Math.sin(PI * e);
      if (fl < 1) {
        // ---------------- anticipation: a tiny mark appears at the landing point and tightens as the arrow arrives
        var an = ss(0.72, 1, fl);
        if (an > 0.02) anticipation(st, o.D, 0, an, a, low, pal);
        // ---------------- layered trail
        if (st === 'A') {   // red ink ribbon: soft wash, core, bright centre, gold hairline
          n = low ? 9 : 16; trailPts(n, e, span, 21 * sc * born * tf, arc, 0.85, t * 0.02, 5.2, L * 0.86);
          for (j = 0; j < n; j++) WJ[j] = 0.95 * Math.pow(1 - j / (n - 1), 1.25) * (0.55 + 0.45 * Math.min(1, j / 2));
          if (!low) { c.globalAlpha = a * 0.22; edges(n, 2.3, false, 0); ribbonPath(n); c.fillStyle = pal ? pal.mid : K_RED; c.fill(); }
          c.globalAlpha = a; edges(n, 1, false, 0); ribbonPath(n); c.strokeStyle = K_INK; c.lineWidth = 0.7; c.stroke(); c.fillStyle = pal ? pal.mid : K_RED; c.fill();
          edges(n, 0.55, false, 0); ribbonPath(n); c.fillStyle = pal ? pal.light : K_REDHI; c.fill();
          centreLine(n, 0, Math.floor(n * 0.7), 0, 1); c.strokeStyle = K_GOLD; c.lineWidth = 0.22; c.globalAlpha = a * 0.9; c.stroke();
          motes(st, n, clock, fl, e, span, arc, a, low, seed, L, pal);
        } else if (st === 'B') {   // hairline + soft falloff + after-images + twinkling motes
          n = low ? 6 : 10; trailPts(n, e, span, 24 * sc * born * tf, arc, 0, 0, 0, L * 0.9);
          for (j = 0; j < n; j++) WJ[j] = 0.36 * Math.pow(1 - j / (n - 1), 1.1);
          var wd = pal ? pal.light : K_WHITE;
          if (!low) { c.globalAlpha = a * 0.13; edges(n, 3.2, false, 0); ribbonPath(n); c.fillStyle = pal ? pal.mid : K_GOLDHI; c.fill(); c.globalAlpha = a * 0.2; edges(n, 1.9, false, 0); ribbonPath(n); c.fill(); }
          c.globalAlpha = a * 0.5; edges(n, 1, false, 0); ribbonPath(n); c.fillStyle = wd; c.fill();
          var nc = low ? 2 : 3;
          for (i = nc; i >= 1; i--) {
            var gE = Math.max(0, e - i * 7.5 * born * tf / span), gx = 2 + span * gE, gy = -arc * Math.sin(PI * gE), ga = a * (0.5 - i * 0.12) * Math.min(1, born * 1.5);
            if (ga <= 0.02) continue;
            c.save(); c.translate(gx, gy); c.rotate(tg); c.globalAlpha = ga;
            c.beginPath(); c.moveTo(-4.4, 0); c.lineTo(-L * 0.8, 0); c.strokeStyle = wd; c.lineWidth = 0.6 - i * 0.1; c.stroke();
            c.beginPath(); c.moveTo(0.8, 0); c.lineTo(-2.4, -1.4); c.lineTo(-5, 0); c.lineTo(-2.4, 1.4); c.closePath(); c.strokeStyle = K_GOLD; c.lineWidth = 0.42; c.stroke();
            c.restore();
            if (BI === 4 && !low) {   // B4: small white feather echoes riding each after-image (they fade with it)
              for (var fi = 0; fi < 2; fi++) { var sgn = fi ? 1 : -1, fxp = gx - L * (0.62 + 0.16 * fi), fyp = gy + sgn * (1.9 + 0.5 * Math.sin(t * 0.02 + i + fi * 2 + seed));
                feather(fxp, fyp, 3.0 - i * 0.4, tg + sgn * (0.5 + 0.3 * Math.sin(t * 0.017 + fi + i)) + PI, t * 0.012 + fi * 1.9 + i, Math.min(1, ga * 2.2), 0); }
            }
          }
          motes(st, n, clock, fl, e, span, arc, a, low, seed, L, pal);
        } else {   // calligraphy brush: wash, ragged ink core, gold rim, red edge, dry-brush gaps, ink drips
          n = low ? 10 : 18; trailPts(n, e, span, 25 * sc * born * tf, arc, 1.2, t * 0.012, 3.4, L * 0.84);
          for (j = 0; j < n; j++) { var u = j / (n - 1); WJ[j] = 1.3 * Math.pow(1 - u, 0.8) * (0.5 + 0.5 * ss(0, 0.16, u)) * (0.9 + 0.1 * Math.sin(u * 18)); }
          if (!low) { c.globalAlpha = a * 0.2; edges(n, 2.2, true, seed + 5); ribbonPath(n); c.fillStyle = K_INK; c.fill(); }
          c.globalAlpha = a; edges(n, 1, !low, seed); ribbonPath(n); c.fillStyle = K_INK; c.fill();
          c.strokeStyle = K_GOLD; c.lineWidth = 0.28; c.globalAlpha = a * 0.85; centreLine(n, 0, Math.floor(n * 0.55), 0.95, 1); c.stroke();
          if (!low) {
            c.globalAlpha = a * 0.8; c.strokeStyle = pal ? pal.light : K_REDHI; c.lineWidth = 0.22; centreLine(n, 1, Math.floor(n * 0.75), -0.72, 1); c.stroke();
            c.strokeStyle = K_GOLDHI; c.lineWidth = 0.2; c.setLineDash([1.6, 1.1, 0.5, 1.4]); c.lineDashOffset = -t * 0.01; centreLine(n, 2, n - 3, 0.1, 1); c.stroke(); c.setLineDash(NOD);
          }
          motes(st, n, clock, fl, e, span, arc, a, low, seed, L, pal);
        }
        // ---------------- the arrow
        c.save(); c.translate(hx0, hy0); c.rotate(tg); c.globalAlpha = a * Math.min(1, born * 2.2); if (V === 'B3') orbit(0, 0, 0, 0, L * (0.62 + 0.38 * born), roll, t, a * Math.min(1, born * 2.2), low, rm, -1, 1, seed);
        arrowBody(st, L * (0.62 + 0.38 * born), roll, t, V);
        if (V === 'B3') orbit(0, 0, 0, 0, L * (0.62 + 0.38 * born), roll, t, a * Math.min(1, born * 2.2), low, rm, 1, 1, seed);
        c.restore();
      }
      // ---------------- landing: stuck arrow quivers while the multi-stage impact plays; leftovers of the trail keep living
      if (fl >= 1 && ik < 1) {
        var tgE = Math.atan2(arc * PI, span), q = ik;
        n = low ? 9 : 16; trailPts(n, 1, span, 1, arc, 0, 0, 0, 0);
        motes(st, n, clock, 1, 1, span, arc, a, low, seed, L, pal);
        var sa = a * (1 - ss(0.4, 0.68, q));
        if (sa > 0.02) { c.save(); c.translate(o.D, 0); c.rotate(tgE + (rm ? 0 : 0.2 * Math.exp(-q * 9) * Math.sin(q * 46))); c.globalAlpha = sa; c.translate(-1.8, 0); if (V === 'B3') orbit(0, 0, 0, 0, L * 0.8, roll, t, sa, low, rm, -1, 1 - ss(0.3, 0.6, q), seed);
        arrowBody(st, L * 0.8, roll, t, V);
        if (V === 'B3') orbit(0, 0, 0, 0, L * 0.8, roll, t, sa, low, rm, 1, 1 - ss(0.3, 0.6, q), seed);
        c.restore(); }
        impact(st, o.D, 0, ik, sc, a, low, rm, seed, pal, t, tgE);
      }
      c.setLineDash(NOD); c.globalAlpha = 1; c.restore();
    }
    // particles shed along the path, each a pure function of the flight clock: born at a fixed point, drifts and fades
    function motes(st, n, clock, fl, e, span, arc, a, low, seed, L, pal) {
      var np = low ? 4 : 10, p, tb, age, life, q, ee, x, y, r, d, rot;
      if (st === 'B' && BI) { fMotes(BI, clock, fl, span, arc, a, low, seed, L, RM, TT); return; }
      for (p = 0; p < np; p++) {
        tb = (p + 0.2 + 0.6 * hs(p, seed)) / np * Math.min(1, clock);
        life = (st === 'C' ? 0.36 : 0.3) * (0.7 + 0.6 * hs(p + 11, seed)); age = clock - tb; if (age <= 0 || age >= life) continue;
        q = age / life; ee = 1 - Math.pow(1 - Math.min(tb, 1), 1.55 + 0.3 * hs(3, seed));
        x = 2 + span * ee - L * 0.8 - 1; y = -arc * Math.sin(PI * ee);
        d = (hs(p + 3, seed) - 0.5) * 5 * eo(q);
        x += -GY * 0 + 0; y += d + 3.2 * q * q * (st === 'C' ? 1.2 : 0.8) * GY; x += 3.2 * q * q * GX * (st === 'C' ? 1.2 : 0.8);
        r = (0.5 + 0.35 * hs(p + 6, seed)) * (1 - q * 0.7); a = a || 1;
        ctx.globalAlpha = a * (1 - ss(0.55, 1, q));
        if (st === 'A') { rot = hs(p, seed) * TAU + q * 4; if (p % 3 === 0) leaf(x, y, r * 2.1, rot, K_WHITE, K_INK); else { ctx.beginPath(); ctx.moveTo(x, y - r * 1.3); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r * 1.3); ctx.lineTo(x - r, y); ctx.closePath(); ctx.fillStyle = p & 1 ? K_GOLD : K_GOLDHI; ctx.fill(); ctx.strokeStyle = K_INK; ctx.lineWidth = 0.18; ctx.stroke(); } }
        else if (st === 'B') { twinkle(x, y, r * 1.5 * (0.6 + 0.4 * Math.abs(Math.sin(q * 9 + p))), q * 2 + p, p & 1 ? K_WHITE : K_GOLDHI, 0); }
        else { drop(x, y, r * 1.1, 0.3 + q, 1 + 0.9 * (1 - q), K_INK, K_GOLD); }
      }
      ctx.globalAlpha = 1;
    }
    function anticipation(st, x, y, k, a, low, pal) {
      ctx.globalAlpha = a * k;
      if (st === 'A') { twinkle(x, y, 1.1 + 1.2 * k, 0.4, K_GOLDHI, K_INK); }
      else if (st === 'B') { ctx.beginPath(); ctx.arc(x, y, 1.5 + 5.5 * (1 - k), 0, TAU); ctx.strokeStyle = K_INK; ctx.lineWidth = 0.8; ctx.stroke(); ctx.strokeStyle = K_WHITE; ctx.lineWidth = 0.38; ctx.stroke(); }
      else { ctx.beginPath(); ctx.ellipse(x, y, 0.9 + 1.5 * k, 0.7 + 1.1 * k, 0.4, 0, TAU); ctx.fillStyle = K_INK; ctx.fill(); ctx.strokeStyle = K_GOLD; ctx.lineWidth = 0.3; ctx.stroke(); }
      ctx.globalAlpha = 1;
    }
    // multi-stage impact: hit spark (0..0.2) -> style burst + debris (0.04..0.7) -> fade / settle (0.55..1)
    function impact(st, x, y, q, sc, a, low, rm, seed, pal, t, dirA) {
      var i, an, d, r, e = eo(q * 2.6), fade = 1 - ss(0.5, 1, q), qs = cl(q / 0.22), spark = qs < 1 ? Math.sin(qs * PI * 0.5 + 0.2) * (1 - ss(0.55, 1, qs)) : 0;
      ctx.globalAlpha = a;
      // stage 1: crisp hit spark, shock spokes
      if (spark > 0.03) {
        var sr = (4.2 + 2.6 * qs) * sc;
        star(x, y, sr * spark + 0.4, sr * 0.14, 0.6, K_WHITE, st === 'C' ? K_GOLD : K_INK, 0.38, 4);
        ctx.beginPath(); var ns = low ? 4 : 8;
        for (i = 0; i < ns; i++) { an = i * TAU / ns + 0.3 + 0.2 * hs(i, seed); ctx.moveTo(x + Math.cos(an) * sr * (0.9 + 0.3 * qs), y + Math.sin(an) * sr * (0.9 + 0.3 * qs)); ctx.lineTo(x + Math.cos(an) * sr * (1.5 + 1.4 * qs), y + Math.sin(an) * sr * (1.5 + 1.4 * qs)); }
        ctx.strokeStyle = st === 'A' ? K_GOLD : st === 'B' ? K_WHITE : K_GOLD; ctx.lineWidth = 0.34 * (1 - qs * 0.6); ctx.globalAlpha = a * (1 - qs); ctx.stroke(); ctx.globalAlpha = a;
      }
      var qb = cl((q - 0.04) / 0.6);
      if (BI) fImpact(BI, x, y, q, sc, a, low, rm, seed, t);
      if (st === 'A') {   // gold star-burst + red ring + feather flecks and gold specks
        r = 5.2 * sc * eo(qb * 2.4) * fade;
        if (r > 0.3) { star(x, y, r, r * 0.2, 0.2 + q * 0.5, K_GOLD, K_INK, 0.5, 4); ctx.save(); ctx.beginPath(); ctx.rect(x - r * 2, y, r * 4, r * 2); ctx.clip(); star(x, y, r, r * 0.2, 0.2 + q * 0.5, K_GOLDD, K_GOLDD, 0, 4); ctx.restore(); star(x, y, r * 0.55, r * 0.12, 0.2 + q * 0.5 + 0.39, K_GOLDHI, K_INK, 0.3, 4); star(x, y, r, r * 0.2, 0.2 + q * 0.5, 'rgba(0,0,0,0)', K_INK, 0.5, 4); }
        ctx.beginPath(); ctx.arc(x, y, 1.3 + 5.2 * eo(q * 1.4), 0, TAU); ctx.globalAlpha = a * Math.pow(1 - q, 1.6); ctx.strokeStyle = pal ? pal.mid : K_RED; ctx.lineWidth = 0.55 * (1 - q * 0.6); ctx.stroke();
        var nf = low ? 3 : 7;
        for (i = 0; i < nf; i++) {
          an = i * TAU / nf + 0.5 + hs(i, seed) * 0.6; d = (2.5 + 6.5 * hs(i + 9, seed)) * eo(q * 1.5); r = 1 - ss(0.45, 1, q);
          var fy = d * Math.sin(an) + 3.5 * q * q * (GY) * 2, fxp = d * Math.cos(an) + 3.5 * q * q * GX * 2;
          ctx.globalAlpha = a * r; if (r > 0.05) { if (i % 3 === 0) { ctx.beginPath(); ctx.arc(x + fxp, y + fy, 0.5 * r + 0.15, 0, TAU); ctx.fillStyle = K_GOLD; ctx.fill(); } else leaf(x + fxp, y + fy, 1.5 * (0.7 + 0.3 * hs(i, seed)), an + q * 6 * (i & 1 ? 1 : -1), i & 1 ? K_WHITE : K_GOLDHI, K_INK); }
        }
      } else if (st === 'B') {   // ring pop (double ring), 4-point flare, starlets
        var rr = 1 + 6.2 * eo(q * 1.8), ra = Math.pow(1 - cl(q * 1.2), 1.4);
        if (ra > 0.02) { ctx.beginPath(); ctx.arc(x, y, rr, 0, TAU); ctx.globalAlpha = a * ra; ctx.strokeStyle = K_INK; ctx.lineWidth = 1.05; ctx.stroke(); ctx.strokeStyle = pal ? pal.light : K_WHITE; ctx.lineWidth = 0.55; ctx.stroke();
          if (!low) { ctx.beginPath(); ctx.arc(x, y, rr * 0.6, 0, TAU); ctx.strokeStyle = K_GOLD; ctx.lineWidth = 0.4; ctx.globalAlpha = a * ra * 0.85; ctx.stroke(); } }
        r = 3.8 * sc * eo(qb * 3) * (1 - ss(0.2, 0.6, qb)); ctx.globalAlpha = a;
        if (r > 0.3) { star(x, y, r, r * 0.16, 0, K_WHITE, K_INK, 0.3, 2); star(x, y, r * 0.7, r * 0.12, PI / 2, K_GOLDHI, K_INK, 0.25, 2); }
        for (i = 0; i < (low ? 3 : 6); i++) {
          an = i * TAU / 6 + 0.4 + hs(i, seed) * 0.5; d = (2.5 + 7 * hs(i + 4, seed)) * eo(q * 1.6); r = (0.6 + 0.4 * hs(i + 1, seed)) * (1 - ss(0.25, 0.95, q)) * (0.55 + 0.45 * Math.abs(Math.sin(q * 14 + i)));
          if (r > 0.08) { ctx.globalAlpha = a; twinkle(x + Math.cos(an) * d, y + Math.sin(an) * d, r * 1.4, an + q * 3, i & 1 ? K_GOLD : K_WHITE, K_INK); }
        }
      } else {   // ink splash: ragged blot with splat spikes, gold rim, flung droplets that fall
        var R = 3.7 * sc * (0.4 + 0.6 * eo(qb * 3)) * (1 - 0.55 * ss(0.5, 1, q)), nb = low ? 9 : 14;
        ctx.globalAlpha = a;
        if (R > 0.3) {
          ctx.beginPath();
          for (i = 0; i < nb; i++) { an = i * TAU / nb; r = R * (i & 1 ? 0.5 + 0.2 * hs(i, seed) : (low ? 1 : 1.0 + 0.5 * hs(i + 7, seed) * (1 - ss(0.2, 0.7, q)))); ctx.lineTo(x + Math.cos(an) * r, y + Math.sin(an) * r * 0.9); }
          ctx.closePath(); ctx.fillStyle = K_INK; ctx.fill(); ctx.strokeStyle = K_GOLD; ctx.lineWidth = 0.5; ctx.stroke();
          ctx.beginPath(); ctx.arc(x - R * 0.22, y - R * 0.28, R * 0.2, 0, TAU); ctx.fillStyle = pal ? pal.mid : K_RED; ctx.fill();
          ctx.beginPath(); ctx.arc(x + R * 0.18, y - R * 0.34, R * 0.1, 0, TAU); ctx.fillStyle = K_GOLDHI; ctx.fill();
        }
        var nd = low ? 4 : 9;
        for (i = 0; i < nd; i++) {
          an = dirA + PI + (hs(i, seed) - 0.5) * 3.4; var v = 4 + 9 * hs(i + 5, seed); d = v * eo(q * 1.4 + 0.05);
          var dx = Math.cos(an) * d + 5 * q * q * GX * (1 + hs(i, seed)), dy = Math.sin(an) * d + 5 * q * q * GY * (1 + hs(i, seed));
          r = (0.45 + 0.65 * hs(i + 2, seed)) * (1 - ss(0.35, 1, q));
          if (r > 0.1) { ctx.globalAlpha = a; ctx.beginPath(); ctx.moveTo(x + dx, y + dy); ctx.lineTo(x + dx - Math.cos(an) * r * 2.4 * (1 - q), y + dy - Math.sin(an) * r * 2.4 * (1 - q)); ctx.strokeStyle = K_INK; ctx.lineWidth = r * 1.1; ctx.stroke(); drop(x + dx, y + dy, r, an, 1.15, i === 3 ? K_RED : K_INK, K_GOLD); }
        }
      }
      ctx.globalAlpha = 1;
    }

    // ================================================================ B1..B4: small white feathers on top of the Celestial Streak (B) base
    // feather motes shed along the path (B1) or drifting down behind the arrow (B4 tail). Pure function of the flight clock.
    function fMotes(BI, clock, fl, span, arc, a, low, seed, L, RM, TT) {
      var np = BI === 1 ? (low ? 4 : 8) : BI === 4 ? (low ? 2 : 4) : BI === 3 ? (low ? 2 : 4) : (low ? 2 : 5), p, tb, age, life, q, ee, x, y, rot, len;
      var keep = BI !== 1 && BI !== 4 ? 0.5 : 1;   // B2 / B3 keep a few of B's twinkles
      for (p = 0; p < np; p++) {
        tb = (p + 0.2 + 0.6 * hs(p, seed)) / np * Math.min(1, clock);
        life = (BI === 1 ? 0.42 : BI === 4 ? 0.4 : 0.3) * (0.75 + 0.5 * hs(p + 11, seed)); age = clock - tb; if (age <= 0 || age >= life) continue;
        q = age / life; ee = 1 - Math.pow(1 - Math.min(tb, 1), 1.55 + 0.3 * hs(3, seed));
        x = 2 + span * ee - L * 0.85; y = -arc * Math.sin(PI * ee);
        var sway = RM ? 0 : Math.sin(q * 7 + p * 1.7 + seed) * 1.1 * q;
        if (BI === 1) {          // B1: shed feathers drift sideways, sway and slowly sink, tumbling as they go
          x += -(1.5 + 3.5 * hs(p + 5, seed)) * q + (hs(p + 3, seed) - 0.5) * 2 * q; y += (hs(p + 3, seed) - 0.5) * 4 * q + sway + 4.5 * q * q * GY; x += 4.5 * q * q * GX;
        } else if (BI === 4) {   // B4: a few feathers left behind float down
          x += -2 * q; y += sway * 0.6 + 5 * q * GY; x += 5 * q * GX;
        } else {                 // B2 / B3: some twinkles stay
          x += 3.2 * q * q * GX; y += (hs(p + 3, seed) - 0.5) * 5 * eo(q) + 3.2 * q * q * GY;
          ctx.globalAlpha = a * (1 - ss(0.55, 1, q)) * 0.8; twinkle(x, y, 0.9 * (1 - q * 0.6), q * 2 + p, p & 1 ? K_WHITE : K_GOLDHI, 0); continue;
        }
        len = (BI === 1 ? 3.1 : 2.7) * (0.85 + 0.3 * hs(p + 6, seed)) * (1 - 0.25 * q);
        rot = hs(p, seed) * TAU + (RM ? 0 : q * (4 + 3 * hs(p + 2, seed)) * (p & 1 ? 1 : -1)) + (BI === 4 ? PI * 0.5 : 0);
        ctx.globalAlpha = a;
        feather(x, y, len, rot, RM ? 0.3 : q * 9 + p * 1.3, (1 - ss(0.5, 1, q)) * Math.min(1, q * 8 + 0.25), 0);
      }
      ctx.globalAlpha = a;
    }
    // B3: tiny feathers orbiting the shaft along a helix. side -1 draws the ones behind the arrow, +1 the ones in front of it.
    function orbit(zz, hx, hy, tg, L, roll, TT, alpha, low, RM, side, fade, seed) {
      if (!(alpha > 0.02) || !(fade > 0.02)) return;
      var n = low ? 3 : 5, i, ph, along, off, depth, len, behind;
      ctx.save(); ctx.translate(hx, hy); ctx.rotate(tg);
      for (i = 0; i < n; i++) {
        ph = i * TAU / n + roll * 1.15 + seed * 0.3; depth = Math.cos(ph); behind = depth < 0 ? -1 : 1;
        if (behind !== side) continue;
        along = -L * 0.18 - L * 0.62 * (i / (n - 1)) - 0.6 * Math.sin(ph * 2); off = Math.sin(ph) * 2.9;
        len = 2.5 * (0.8 + 0.25 * depth) * (i & 1 ? 0.9 : 1);
        // the feather points along its orbit: tangent of the helix
        var rot = Math.atan2(Math.cos(ph) * 2.9, -L * 0.05) * 0.35 + PI + (RM ? 0 : 0.25 * Math.sin(TT * 0.02 + i));
        feather(along, off, len, rot, RM ? 0.2 : ph * 0.5 + TT * 0.004, alpha * fade * (depth < 0 ? 0.72 : 1), 0);
      }
      ctx.restore();
    }
    // impact feathers for B1..B4 (all keep B's double ring pop and starlets)
    function fImpact(BI, x, y, q, sc, a, low, RM, seed, TT) {
      var i, n, an, d, len, fade, rot, sgn;
      if (BI === 1) {          // a few feathers drift up and away from the hit, then fall
        n = low ? 2 : 4;
        for (i = 0; i < n; i++) { an = -PI / 2 + (hs(i, seed) - 0.5) * 2.6; d = (3 + 5 * hs(i + 3, seed)) * eo(q * 1.6);
          fade = 1 - ss(0.4, 1, q); if (fade <= 0.03) continue;
          feather(x + Math.cos(an) * d + 2 * q * q * GX * 3, y + Math.sin(an) * d + 4 * q * q * GY * 3, 2.8, an + (RM ? 0 : q * 5) + PI * 0.5, RM ? 0.2 : q * 8 + i, fade, 0); }
      } else if (BI === 2) {   // feathers burst out of the hit and tumble down
        n = low ? 3 : 6;
        for (i = 0; i < n; i++) { an = i * TAU / n + 0.35 + hs(i, seed) * 0.5; d = (2 + 7.5 * hs(i + 2, seed)) * eo(q * 1.9);
          fade = 1 - ss(0.42, 1, q); if (fade <= 0.03) continue;
          var bx = x + Math.cos(an) * d + 3 * q * q * GX * 2.2, by = y + Math.sin(an) * d + 3 * q * q * GY * 2.2;
          feather(bx, by, 3.2 * (0.85 + 0.3 * hs(i + 8, seed)) * (1 - 0.2 * q), an + (RM ? 0 : q * 6 * (i & 1 ? 1 : -1)), RM ? 0.3 : q * 10 + i * 1.1, fade, 0); }
      } else if (BI === 3) {   // the orbiting feathers are flung outward in a spiral
        n = low ? 3 : 5;
        for (i = 0; i < n; i++) { an = i * TAU / n + 0.2 + q * 2.2; d = 2 + (4 + 3 * hs(i + 4, seed)) * eo(q * 1.7);
          fade = 1 - ss(0.4, 1, q); if (fade <= 0.03) continue;
          feather(x + Math.cos(an) * d, y + Math.sin(an) * d * 0.9, 2.5, an + PI / 2 + (RM ? 0 : q * 4), RM ? 0.2 : q * 8 + i, fade, 0); }
      } else {                 // B4: a feather-puff ring: feathers fly out in a ring, spin, then drift down
        n = low ? 5 : 8;
        var R = 1.5 + 7 * eo(q * 1.7);
        for (i = 0; i < n; i++) { an = i * TAU / n + 0.2 + q * 0.9;
          fade = 1 - ss(0.45, 1, q); if (fade <= 0.03) continue;
          var px = x + Math.cos(an) * R + 2.5 * q * q * GX * 2, py = y + Math.sin(an) * R * 0.92 + 2.5 * q * q * GY * 2;
          feather(px, py, 2.9 * (1 - 0.15 * q), an + PI / 2 + (RM ? 0 : Math.sin(q * 6 + i) * 0.5), RM ? 0.3 : q * 7 + i * 0.8, fade, 0); }
      }
      ctx.globalAlpha = a;
    }
    return { drawShot: drawShot, norm: norm, STYLES: ['A', 'B', 'C', 'B1', 'B2', 'B3', 'B4'], NAMES: { A: 'Gold Feather', B: 'Celestial Streak', C: 'Brushstroke Arrow', B1: 'Celestial Streak + shed feathers', B2: 'Celestial Streak + white fletching', B3: 'Celestial Streak + orbiting feathers', B4: 'Celestial Streak + feather echoes' }, RANGE: 70, FLIGHT_MS: 160, IMPACT_MS: 110 };
  })();
  /*HBV2-END*/
  function deliverBowV2(ctx) {   // Heavenly Bow with a v2 style: element-tinted trail, element sparks, small crisp hit
    var g = S.g, ts = S.ts, k = S.k, H = S.H, C = S.C, x0 = g.mx, y0 = g.my, m = 0.46 * k, flight = HBV2.FLIGHT_MS * ts;
    setFlight(x0, y0, S.tx, S.ty, H, flight, 2 * k);
    gather(ctx, x0, y0, 0, H, 3.4 * k);
    if (S.age >= H && S.age < H + 110 * ts) { var ru = clamp01((S.age - H) / (110 * ts)); ringStroke(ctx, x0 + 2 * k * ru, y0, (2 + 6 * ru) * k * 0.45, 0.8 * k * (1 - ru), C.light, S.A * (1 - ru), 2.2); }
    if (S.age > H) {
      var dx = S.tx - x0, dy = S.ty - y0, dist = Math.sqrt(dx * dx + dy * dy) || 60;
      HBV2.drawShot(ctx, S.hbs, { x: x0, y: y0, ang: Math.atan2(dy, dx), m: m, D: dist / m, fl: clamp01((S.age - H) / flight), ik: clamp01((S.age - H - flight) / (HBV2.IMPACT_MS * ts)), sc: 1, a: S.A, low: S.low, rm: S.rm, seed: S.seed, t: S.age, pal: { mid: C.mid, light: C.light } });
      emitAlong(ctx, 1, S.low ? 2 : 5, H, H + flight, 240 * ts, 0.012 * k, 19);
    }
  }
  function deliverBow(ctx) {
    var g = S.g, ts = S.ts, k = S.k, H = S.H, C = S.C, heaven = S.kind === 'heavenbow';
    if (S.hbs) { deliverBowV2(ctx); return; }
    var flight = 100 * ts, x0 = g.mx, y0 = g.my;
    setFlight(x0, y0, S.tx, S.ty, H, flight, 2 * k);
    gather(ctx, x0, y0, 0, H, (heaven ? 4.2 : 3.4) * k);   // the element gathers on the nocked arrow
    if (S.age >= H && S.age < H + 110 * ts) {   // release rings
      var ru = clamp01((S.age - H) / (110 * ts));
      ringStroke(ctx, x0 + 2 * k * ru, y0, (2 + 7 * ru) * k * 0.45, 0.9 * k * (1 - ru), heaven ? GOLD : C.light, S.A * (1 - ru), 2.2);
      if (!S.low) ringStroke(ctx, x0 + 7 * k * ru, y0, (1.5 + 5 * ru) * k * 0.4, 0.6 * k * (1 - ru), C.light, S.A * (1 - ru), 2.2);
    }
    if (S.age > H) {
      var tHead = Math.min(S.age, H + flight), tTail = Math.max(H, S.age - 115 * ts), n = S.low ? 12 : 26, life = env(S.age, H, S.P, 20, S.P - H - flight - 20 * ts);
      S.side = 1;
      if (tHead - tTail > 3) {
        // a faint wake first, then the element strands spiralling around the flight line
        samplePath(1, tTail, tHead, n); S.taper = 1.1; buildEdges(n, 4.4 * k, 0.5, 0);
        ctx.globalAlpha = life * S.A * 0.45; bandPath(ctx, n, 0.2, 0.8); ctx.fillStyle = C.mid; ctx.fill();
        var strands = S.low ? 1 : heaven ? 3 : 2;
        S.taper = 0.9;
        for (var sI = 0; sI < strands; sI++) {
          samplePath(1, tTail, tHead, n);
          helix(n, (4.4 + (heaven ? 1.2 : 0)) * k, sI * TAU / strands);
          ribbonPass(ctx, n, (heaven ? 3.2 : 2.8) * k, 0.5, 3 + sI, life * (sI === 0 ? 0.85 : 1), true);
        }
        if (!S.low) { samplePath(1, tTail, tHead, n); S.taper = 1.2; buildEdges(n, 5 * k, 0.5, 0); ribbonMotifs(ctx, n, life * 0.85, 1); }
      }
      if (S.age < H + flight) {
        pathAt(1, S.age, PT); var hx = PT[0], hy = PT[1]; pathAt(1, S.age - 10, PT);
        arrow(ctx, hx, hy, Math.atan2(hy - PT[1], hx - PT[0]), heaven);
      }
      emitAlong(ctx, 1, S.low ? 4 : 8 + S.tier * 2, H, H + flight, 240 * ts, 0.012 * k, 19);
    }
    impact(ctx, S.tx, S.ty, H + flight, heaven ? 13 : 11);
  }
  function helix(n, amp, ph) {
    for (var i = 0; i < n; i++) {
      var a = i > 0 ? i - 1 : 0, b = i < n - 1 ? i + 1 : n - 1, dx = CX[b] - CX[a], dy = CY[b] - CY[a], l = Math.sqrt(dx * dx + dy * dy) || 1;
      var u = i / (n - 1), o = Math.sin(u * 11 + ph - S.age * 0.045) * amp * (0.25 + 0.75 * u) * (1 - Math.pow(u, 6) * 0.7);
      CX[i] += -dy / l * o; CY[i] += dx / l * o;
    }
  }
  function arrow(ctx, x, y, dir, heaven) {
    var k = S.k * (heaven ? 1.25 : 1.05), c = Math.cos(dir), s = Math.sin(dir), L = 13 * k, C = S.C, a = S.A;
    halo(ctx, x, y, 6 * k, C.mid, a);
    ctx.globalAlpha = a; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x - c * L, y - s * L); ctx.lineTo(x, y); ctx.strokeStyle = INK; ctx.lineWidth = 1.9 * k; ctx.stroke();
    ctx.strokeStyle = heaven ? GOLD_HI : C.light; ctx.lineWidth = 0.85 * k; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x + c * 3.6 * k, y + s * 3.6 * k); ctx.lineTo(x - s * 1.7 * k, y + c * 1.7 * k); ctx.lineTo(x + c * 0.4 * k, y + s * 0.4 * k); ctx.lineTo(x + s * 1.7 * k, y - c * 1.7 * k); ctx.closePath();
    ctx.fillStyle = heaven ? GOLD : C.light; ctx.fill(); inkStroke(ctx, 0.6 * k);
    ctx.beginPath(); ctx.moveTo(x + c * 2.6 * k, y + s * 2.6 * k); ctx.lineTo(x + c * 0.8 * k - s * 0.7 * k, y + s * 0.8 * k + c * 0.7 * k); ctx.strokeStyle = WHITE; ctx.lineWidth = 0.35 * k; ctx.stroke();
    for (var i = -1; i <= 1; i += 2) {
      ctx.beginPath(); ctx.moveTo(x - c * L * 0.68, y - s * L * 0.68); ctx.lineTo(x - c * L * 1.05 - s * i * 2 * k, y - s * L * 1.05 + c * i * 2 * k); ctx.lineTo(x - c * L, y - s * L); ctx.closePath();
      ctx.fillStyle = heaven ? WHITE : C.mid; ctx.fill(); inkStroke(ctx, 0.45 * k);
    }
  }
  function deliverDaggers(ctx) {
    var ts = S.ts, H = S.H, n = S.low ? 10 : 20, m, life;
    S.tf0 = H - 62 * ts;
    gather(ctx, S.g.mx, S.g.my, 0, S.tf0 + 10, 2.8 * S.k);   // twin tips gather a breath before the cross
    S.taper = 1.3;
    for (m = 2; m <= 3; m++) {
      var t0 = S.tf0 + (m - 2) * 34 * ts, t1 = t0 + 74 * ts;
      var tHead = Math.min(S.age, t1), tTail = Math.max(t0, S.age - 80 * ts);
      if (tHead - tTail < 3) continue;
      life = env(S.age, t0, S.P, 15, S.P - t1 - 40 * ts);
      samplePath(m, tTail, tHead, n);
      S.side = m === 2 ? -1 : 1;
      S.sharp = true; ribbonPass(ctx, n, 5.6 * S.k, 0.42, 5 + m, life, false); S.sharp = false;
    }
    emitAlong(ctx, 2, S.low ? 4 : 8 + S.tier * 2, S.tf0, S.tf0 + 108 * ts, 240 * ts, 0.016 * S.k, 23);
    var tx0 = S.tf0 + 70 * ts, xa = env(S.age, tx0, tx0 + 140 * ts, 20, 100) * S.A;   // the X glint where the two ribbons cross
    if (xa > 0.01) star4(ctx, S.ix, S.iy, 7 * S.k * (0.6 + 0.4 * sstep(tx0, tx0 + 60, S.age)), 0.785, S.rm ? S.C.light : WHITE, xa);
    impact(ctx, S.ix + 3 * S.k, S.iy, H + 20 * ts, S.tier >= 5 ? 11 : 10);
  }

  // ---------------------------------------------------------------- public: drawAttack
  // ctx: canvas 2d. hero: { x, feetY, scale, facing, class, weapon, weaponElement, lowFx/effectsLow/effects, id/name/seed }.
  // pose: only 'attack' draws. ageMs: pose age. info (optional): { cls, tier, kind, element, facing, scale, pointsFor, points,
  //   hitMs, poseMs, lowFx, reduce, space: 'world' (default, uses hero.x / feetY / scale / facing) | 'local' (ctx already at the feet,
  //   scaled, mirrored: hero units facing right), weaponElement, targetDx / targetDy (hero units, local), fxScale, alpha }
  // returns 1 when something was drawn, else 0. Never throws.
  function drawAttack(ctx, hero, pose, ageMs, info) {
    STATS.draws++;
    if (!cfg.enabled || !ctx || typeof ctx.save !== 'function') { STATS.skipped++; return 0; }
    var t0 = STATS.timing ? nowMs() : 0, saved = false;
    try {
      hero = hero && typeof hero === 'object' ? hero : {};
      info = info && typeof info === 'object' ? info : {};
      if (pose !== 'attack' && pose !== 'attack1' && info.force !== true) { STATS.skipped++; return 0; }
      var wpn = hero.weapon && typeof hero.weapon === 'object' ? hero.weapon : null;
      var el = resolveElement(info.element != null ? info.element : info.weaponElement != null ? info.weaponElement : hero.weaponElement != null ? hero.weaponElement : wpn && wpn.weaponElement);
      if (el === 'none') { STATS.skipped++; return 0; }   // also any removed / unknown element (e.g. legacy 'flower')
      var P = fin(info.poseMs, ATTACK_MS); if (!(P >= 200 && P <= 2000)) P = ATTACK_MS;
      var age = fin(ageMs, -1); if (age < 0 || age > P + 30) { STATS.skipped++; return 0; }
      var H = fin(info.hitMs, P * HIT_MS / ATTACK_MS); if (!(H > 40 && H < P - 100)) H = P * HIT_MS / ATTACK_MS;
      var cls = normClass(info.cls != null ? info.cls : hero.class != null ? hero.class : hero.cls);
      var tier = tierOf(info.tier != null ? info.tier : info.weaponTier != null ? info.weaponTier : wpn ? wpn : hero.weapon);
      var kind = KIND_OK[info.kind] ? info.kind : weaponKind(cls, tier);
      var low = cfg.low === true || (cfg.low !== false && (info.lowFx === true || info.low === true || hero.lowFx === true || hero.effectsLow === true || (hero.effects === 'low' || hero.effects === 'Low' || hero.effects === 'LOW')));
      var rm = info.reduce === true || info.reducedMotion === true || (info.reduce !== false && reducedMotion());
      var fxK = fin(info.fxScale != null ? info.fxScale : hero.elementFxScale, 1); if (!(fxK > 0.3 && fxK <= 2.5)) fxK = 1;
      var seed = isFinite(num(hero.seed)) ? (num(hero.seed) | 0) : hashStr(typeof hero.id === 'string' || typeof hero.id === 'number' ? hero.id : typeof hero.name === 'string' ? hero.name : cls) % 997;
      // budget: one pool for every hero drawn in the same frame
      var tn = nowMs(); if (tn - BUDGET.at > 8) { BUDGET.left = cfg.frameBudget; BUDGET.at = tn; }
      // geometry from the measured frame points
      var src = typeof info.pointsFor === 'function' ? function0(info.pointsFor) : Array.isArray(info.points) ? info.points : (root && root.HeroAnim && typeof root.HeroAnim.pointsFor === 'function') ? root.HeroAnim.pointsFor : null;
      var hitF = Math.round(H / (P / 15));
      var g = geometry(cls, kind, tier >= 5, src, hitF);
      // state
      S.ctx = ctx; S.taper = 1.4; S.sharp = false; S.el = el; S.C = EL[el].colors; S.cls = cls; S.kind = kind; S.tier = tier; S.god = tier >= 5; S.low = low; S.rm = rm;
      S.age = age; S.H = H; S.P = P; S.ts = P / ATTACK_MS; S.seed = seed; S.parts = 0; S.g = g;
      S.k = (0.86 + 0.07 * (tier - 1)) * fxK * fin(cfg.scale, 1);
      S.hbs = kind === 'heavenbow' ? HBV2.norm(info.heavenlyBowStyle != null ? info.heavenlyBowStyle : hero.heavenlyBowStyle != null ? hero.heavenlyBowStyle : cfg.heavenlyBowStyle) : '';
      S.A = clamp01(fin(info.alpha, 1)) * (1 - sstep(P * 0.86, P + 25, age));
      S.tS = H * 0.5; S.tE = H + 105 * S.ts; S.a0 = g.a0; S.a1 = g.aE; S.R = g.R * (kind === 'scythe' ? 1.2 : 1) * (0.55 + 0.45 * S.k);
      S.fHit = clamp01((g.aH - g.a0) / (g.aE - g.a0)); if (S.fHit < 0.3) S.fHit = 0.3; if (S.fHit > 0.75) S.fHit = 0.75;
      S.slope = Math.min(3 * (S.fHit + 0.06) / (H - S.tS), 3 * (1 - S.fHit) / (S.tE - H)) * 0.92;
      var tdx = fin(info.targetDx, kind === 'bow' || kind === 'heavenbow' ? 74 : 66), tdy = fin(info.targetDy, -24);
      if (!(tdx > 10 && tdx < 160)) tdx = 66; if (!(tdy > -80 && tdy < 10)) tdy = -24;
      S.tx = tdx * Math.min(1.25, 0.9 + 0.1 * fxK); S.ty = tdy;
      S.ix = Math.max(g.mx, g.t2x, 12) + 12 * S.k; S.iy = Math.max(-40, Math.min(-18, (g.my + g.t2y) / 2));
      // transform
      ctx.save(); saved = true;
      if (info.space !== 'local' && info.local !== true) {
        var s = fin(info.scale != null ? info.scale : hero.scale, 1); if (!(s > 0 && s < 50)) s = 1;
        var fsrc = info.facing != null ? info.facing : hero.facing, f = num(fsrc) < 0 || fsrc === 'left' ? -1 : 1;
        ctx.translate(fin(hero.x, 0), fin(hero.feetY != null ? hero.feetY : hero.y, 0)); ctx.scale(s * f, s);
      }
      ctx.globalCompositeOperation = 'source-over'; ctx.setLineDash(NODASH);
      if (kind === 'sword' || kind === 'scythe') deliverMelee(ctx);
      else if (kind === 'staff') deliverStaff(ctx);
      else if (kind === 'bow' || kind === 'heavenbow') deliverBow(ctx);
      else deliverDaggers(ctx);
      STATS.drawn++;
      return 1;
    } catch (e) {
      STATS.errors++; STATS.lastError = String(e && e.message || e);
      return 0;
    } finally {
      if (saved) { try { ctx.setLineDash(NODASH); } catch (e2) { } ctx.restore(); }
      if (STATS.timing) STATS.lastMs = nowMs() - t0;
    }
  }
  // HeroAnim.pointsFor-style function: cache key is the function itself, so the geometry is built once
  function function0(fn) { return fn; }

  // ---------------------------------------------------------------- public: element badge icons for the picker / slot UI
  // (x, y) = centre, size = diameter in px. opts: { selected, locked, ring: false (no gold rim) }
  function drawElementIcon(ctx, element, x, y, size, opts) {
    if (!ctx || typeof ctx.save !== 'function') return 0;
    var id = resolveElement(element), C = EL[id].colors, r = fin(size, 32) / 2; x = fin(x, 0); y = fin(y, 0); opts = opts || {};
    if (!(r > 0.5 && r < 2000)) return 0;
    var sk = S.k, slow = S.low, srm = S.rm, sseed = S.seed;
    ctx.save();
    try {
      ctx.translate(x, y); ctx.scale(r / 16, r / 16);   // draw on a 32-unit badge
      S.k = 1.6; S.low = false; S.rm = true; S.seed = 3;
      ctx.setLineDash(NODASH); ctx.globalCompositeOperation = 'source-over'; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      if (opts.selected) halo(ctx, 0, 0, 22, GOLD, 1);
      // ink disc, gold rim, element disc with cel bands
      ctx.globalAlpha = 1; ctx.beginPath(); ctx.arc(0, 0, 15.6, 0, TAU); ctx.fillStyle = INK; ctx.fill();
      ctx.beginPath(); ctx.arc(0, 0, 14, 0, TAU); ctx.fillStyle = opts.ring === false ? C.deep : (id === 'none' ? '#8a7a5a' : GOLD_D); ctx.fill();
      if (opts.ring !== false) { ctx.beginPath(); ctx.arc(0, 0, 14, PI * 1.05, PI * 1.85); ctx.strokeStyle = GOLD_HI; ctx.lineWidth = 1; ctx.stroke(); }
      ctx.beginPath(); ctx.arc(0, 0, 12, 0, TAU); ctx.fillStyle = C.deep; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.beginPath(); ctx.arc(-1.2, -1.2, 10.2, 0, TAU); ctx.fillStyle = C.mid; ctx.fill();
      ctx.beginPath(); ctx.arc(-3.2, -3.4, 6.4, 0, TAU); ctx.fillStyle = C.light; ctx.globalAlpha = id === 'shadow' ? 0.5 : 0.55; ctx.fill(); ctx.globalAlpha = 1;
      glyph(ctx, id, C);
      ctx.globalAlpha = 0.5; ctx.beginPath(); ctx.arc(0, 0, 11, PI * 1.1, PI * 1.45); ctx.strokeStyle = WHITE; ctx.lineWidth = 1.2; ctx.stroke(); ctx.globalAlpha = 1;
      if (opts.locked) { ctx.beginPath(); ctx.arc(0, 0, 14, 0, TAU); ctx.fillStyle = 'rgba(10,6,12,0.55)'; ctx.fill(); }
    } catch (e) { STATS.errors++; }
    S.k = sk; S.low = slow; S.rm = srm; S.seed = sseed;
    ctx.restore();
    return 1;
  }
  function glyph(ctx, id, C) {
    var i;
    if (id === 'none') {
      ctx.globalAlpha = 1; ctx.setLineDash(DASH_C); ctx.beginPath(); ctx.arc(0, 0, 6.5, 0, TAU); ctx.strokeStyle = '#efe8f0'; ctx.lineWidth = 1.2; ctx.stroke(); ctx.setLineDash(NODASH);
      ctx.beginPath(); ctx.moveTo(-4.5, 4.5); ctx.lineTo(4.5, -4.5); ctx.strokeStyle = INK; ctx.lineWidth = 2.4; ctx.stroke(); ctx.strokeStyle = '#efe8f0'; ctx.lineWidth = 1.1; ctx.stroke();
    } else if (id === 'flame') {
      flameTongue(ctx, 0, 5, 15, 5.4, -HALF, 0.12, C, 1); flameTongue(ctx, -4.2, 6, 7, 2.6, -HALF - 0.5, -0.1, C, 1); flameTongue(ctx, 4.4, 6, 7.5, 2.6, -HALF + 0.45, 0.1, C, 1);
    } else if (id === 'water') {
      waveCurl(ctx, -0.5, 2.5, 8.5, 0, 1, C, 1);
      ctx.globalAlpha = 1; ctx.beginPath(); ctx.moveTo(-9, 7); ctx.quadraticCurveTo(-4, 4.5, 0, 7); ctx.quadraticCurveTo(4, 9.5, 9, 7); ctx.strokeStyle = WHITE; ctx.lineWidth = 1.1; ctx.stroke();
    } else if (id === 'thunder') {
      ctx.globalAlpha = 1; ctx.beginPath(); ctx.moveTo(2.5, -10.5); ctx.lineTo(-5.5, 1); ctx.lineTo(-0.5, 1); ctx.lineTo(-3, 10.5); ctx.lineTo(6, -2.5); ctx.lineTo(1, -2.5); ctx.lineTo(4.5, -10.5); ctx.closePath();
      ctx.fillStyle = C.light; ctx.fill(); inkStroke(ctx, 1.3);
      ctx.beginPath(); ctx.moveTo(2.8, -8.5); ctx.lineTo(-2.8, -0.2); ctx.strokeStyle = WHITE; ctx.lineWidth = 0.9; ctx.stroke();
    } else if (id === 'wind') {
      gustCurl(ctx, -1, -4.5, 4.2, 0, C, 1, 1.4); gustCurl(ctx, 1.5, 3, 3.4, 0, C, 1, 1.2); leaf(ctx, 6.5, 6.5, 2.4, -0.6, C.accent, 1);
    } else if (id === 'frost') {
      for (i = 0; i < 6; i++) shard(ctx, 0, 0, 9.2, -HALF + i * PI / 3, C, 1);
      ctx.globalAlpha = 1; ctx.beginPath(); ctx.arc(0, 0, 2, 0, TAU); ctx.fillStyle = WHITE; ctx.fill(); inkStroke(ctx, 0.8);
    } else if (id === 'shadow') {
      smokePuff(ctx, -1.5, 2.5, 5.6, C, 1);
      ctx.globalAlpha = 1; ctx.beginPath(); ctx.moveTo(-8, 6); ctx.lineTo(8, -6.5); ctx.strokeStyle = INK; ctx.lineWidth = 3.2; ctx.stroke(); ctx.strokeStyle = RED; ctx.lineWidth = 1.8; ctx.stroke(); ctx.strokeStyle = RED_HI; ctx.lineWidth = 0.6; ctx.stroke();
    } else if (id === 'moon') {
      crescent(ctx, -1, 0.5, 8.8, 0.35, C, 1); star4(ctx, 5.5, -5.5, 3.8, 0, C.accent, 1); star4(ctx, 6.6, 4.4, 1.8, 0.3, C.core, 1);
    }
    ctx.globalAlpha = 1;
  }

  // optional: call once per rendered frame to refill the shared particle budget (otherwise it refills automatically every 8 ms)
  function beginFrame() { BUDGET.left = cfg.frameBudget; BUDGET.at = nowMs(); }
  function stats() { return { version: VERSION, draws: STATS.draws, drawn: STATS.drawn, skipped: STATS.skipped, errors: STATS.errors, particles: STATS.particles, lastError: STATS.lastError || null, budgetLeft: BUDGET.left }; }
  function resetStats() { STATS.draws = STATS.drawn = STATS.skipped = STATS.errors = STATS.particles = 0; STATS.lastError = null; }

  return {
    VERSION: VERSION, ELEMENTS: ELEMENTS, ELEMENT_IDS: ELEMENT_IDS, ATTACK_MS: ATTACK_MS, HIT_MS: HIT_MS,
    KINDS: KINDS, HEAVENLY_BOW_STYLES: HBV2.NAMES, drawAttack: drawAttack, drawElementIcon: drawElementIcon, resolveElement: resolveElement,
    element: function (id) { return EL[resolveElement(id)]; }, weaponKind: weaponKind, tierOf: tierOf,
    config: config, beginFrame: beginFrame, stats: stats, resetStats: resetStats, reducedMotion: reducedMotion,
    _timing: function (on) { STATS.timing = !!on; }
  };
})(root);
if (root && !root.ElementFX) root.ElementFX = ElementFX;
export default ElementFX;
export const { VERSION, ELEMENTS, ELEMENT_IDS, ATTACK_MS, HIT_MS, KINDS, drawAttack, drawElementIcon, resolveElement, element, weaponKind, tierOf, config, beginFrame, stats, resetStats, reducedMotion } = ElementFX;
