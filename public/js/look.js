// Acornvale character look: data + renderer. Plain JS, no deps.
// v4: ornate anime chibi (bold varied outlines, 2-3 tone cel, glossy eye and hair highlights, gold trim). Same skeleton and look fields as v3.
// look = { body, skin, hair, hairStyle, eyes, eyeStyle, outfit, outfitColor }
  const OUTFITS_BY_BODY = { male: ['tunic', 'vest', 'cloak'], female: ['dress', 'robe', 'blouse'] };
  const LOOK_OPTIONS = {
    body: ['male', 'female'],
    // 12 tones, very light -> very deep (original 6 kept so old saves stay valid). Skin is a strict whitelist.
    skin: ['#fdeee2', '#ffe0c4', '#f5c9a0', '#eab88f', '#e0a878', '#d09466', '#c68652', '#a96e42', '#8d5a3b', '#744a30', '#5e3a26', '#3f2619'],
    // Palettes below are suggestions: sanitizeLook accepts any #rrggbb for hair / eyes / outfitColor.
    hair: ['#2b1d16', '#5a3a22', '#a0642d', '#e3b04b', '#f2e6c9', '#c0392b', '#7b4bb3', '#3a7bd5', '#3aa57a', '#f08fb5',
           '#8c3b2a', '#1f2a5a', '#b9bfcc', '#f7f7fb', '#27b3b0', '#b79be0'],
    hairStyle: ['short', 'spiky', 'long', 'ponytail', 'bob', 'mohawk', 'buns', 'bald', 'topknot'],
    eyes: ['#2b1d16', '#4a7bd0', '#3aa57a', '#9b59b6', '#d4a017', '#c0392b',
           '#8b4a22', '#e29a1f', '#8a93a0', '#c4cad6', '#e86fa0', '#2bb5b0'],
    eyeStyle: ['sharp', 'round', 'sleepy', 'fierce', 'gentle'],
    outfit: OUTFITS_BY_BODY.male.concat(OUTFITS_BY_BODY.female),
    outfitColor: ['#c0392b', '#e67e22', '#f1c40f', '#27ae60', '#2980b9', '#8e44ad', '#7f8c8d', '#6d4c35']
  };
  const FREE_HEX = { hair: 1, eyes: 1, outfitColor: 1 };
  const HEX6 = /^#[0-9a-fA-F]{6}$/;
  // key order here is the JSON key order
  const DEFAULT_LOOK = { body: 'male', skin: '#f5c9a0', hair: '#5a3a22', hairStyle: 'short', eyes: '#2b1d16', eyeStyle: 'round', outfit: 'tunic', outfitColor: '#2980b9' };
  const INK = '#140c10';   // bold near-black outline colour
  const GOLD = '#f2c14e';
  const GOLD_D = '#a87420';
  const HEAD_CACHE = new Map();
  // Down-pose lying correction (px, local x, + = toward the ground side). Scaled by how flat the body lies (0 upright).
  // up: upper body (gi, arms, head) toward the ground so the chest rests; head: extra for the head, away from the ground;
  // legs: legs + sandals, away from the ground.
  const LIE = { gate: 0.45, up: 4.0, lower: -7.7, head: -6.0, legs: -4.2 };
  const HIPX = 0;

  const hex2rgb = (hex) => { const n = parseInt(hex.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
  const rgb2hex = (r, g, b) => '#' + ((1 << 24) | (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b)).toString(16).slice(1);
  // Derive a tone from ANY #rrggbb: amt < 0 darkens multiplicatively (works on near-black), amt > 0 blends toward white.
  function shade(hex, amt) {
    const [r, g, b] = hex2rgb(hex);
    if (amt < 0) { const f = Math.max(0, 1 + amt * 1.5); return rgb2hex(r * f, g * f, b * f); }
    const k = Math.min(1, amt * 1.6);
    return rgb2hex(r + (255 - r) * k, g + (255 - g) * k, b + (255 - b) * k);
  }
  function mix(a, b, t) {
    const A = hex2rgb(a), B = hex2rgb(b);
    return rgb2hex(A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t);
  }
  function outfitsFor(body) { return OUTFITS_BY_BODY[body] || OUTFITS_BY_BODY.male; }
  // Coerce anything (old saves, bad input) into a valid look. Outfit must match body.
  // hair / eyes / outfitColor accept any #rrggbb (lower-cased); everything else is whitelisted; eyeStyle is optional in old saves.
  function sanitizeLook(look) {
    const out = {};
    const bodyGiven = !!(look && LOOK_OPTIONS.body.includes(look.body));
    for (const k of Object.keys(DEFAULT_LOOK)) {
      const v = look && look[k];
      if (FREE_HEX[k]) out[k] = (typeof v === 'string' && HEX6.test(v)) ? v.toLowerCase() : DEFAULT_LOOK[k];
      else out[k] = LOOK_OPTIONS[k].includes(v) ? v : DEFAULT_LOOK[k];
    }
    if (!bodyGiven && OUTFITS_BY_BODY.female.includes(out.outfit)) out.body = 'female'; // v1 saves had 'robe'
    const ok = outfitsFor(out.body);
    if (!ok.includes(out.outfit)) out.outfit = ok[0];
    return out;
  }
  function randomLook() {
    const pick = (a) => a[Math.floor(Math.random() * a.length)];
    const out = {};
    for (const k of Object.keys(DEFAULT_LOOK)) out[k] = pick(LOOK_OPTIONS[k]);
    out.outfit = pick(outfitsFor(out.body));
    return out;
  }

  function ell(c, x, y, rx, ry) { c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); }

  // class idle weapon angles [front, back] (hero-anim.js idle values), used when wA / wB are not given
  const GEAR_REST = { Warrior: [2.55, 0], Mage: [3.0, 0], Archer: [0.1, 0], Thief: [2.1, 2.1] };
  // Eye shapes (simple style): small solid black round eyes; the style lives in the brows, a lid cut and the mouth.
  // r eye radius; cut = lid line across the top of the eye [inner-end v, outer-end v] (null = none)
  // brow = [height above eye centre, inner-end drop (+ = angry slant toward the nose), thickness]; mouth = 'frown' | 'smile'
  const EYE_STYLES = {
    round:  { r: 1.5,  cut: null,          brow: [4.0, 1.2, 1.1], mouth: 'frown' },
    sharp:  { r: 1.4,  cut: [-0.4, -1.0],  brow: [3.9, 1.6, 1.05], mouth: 'frown' },
    sleepy: { r: 1.5,  cut: [0.0, 0.0],    brow: [3.8, 0.0, 0.9], mouth: 'frown' },
    fierce: { r: 1.55, cut: null,  brow: [3.9, 1.8, 1.25], mouth: 'frown' },
    gentle: { r: 1.5,  cut: null,          brow: [4.2, -1.0, 0.9], mouth: 'smile' }
  };

  // ======================= WEAPON LOOKS =======================
  // 5 tiers per class: starter, mid, rare, epic, god. God per class: Warrior gothic crimson-and-black scythe, Mage gold/black/red staff of the ancients, Archer white/gold heavenly bow, Thief twin black daggers with red edges. Pick with hero.weapon (see SPEC "Weapons").
  const WEAPON_TIERS = ['starter', 'mid', 'rare', 'epic', 'god'];
  const TIER_ALIASES = {   // lower-case; also numeric 1..5 (see tierOf)
    starter: 0, common: 0, basic: 0, wood: 0, t1: 0,
    mid: 1, uncommon: 1, iron: 1, t2: 1,
    rare: 2, steel: 2, t3: 2,
    epic: 3, crystal: 3, t4: 3,
    god: 4, godly: 4, scythe: 4, t5: 4
  };
  // the game's own weapon template ids (server/content.js): tier = grove (clover, orchard, hollow, glass, spire); element = flavour
  const WEAPON_ITEMS = {
    'training-blade': ['Warrior', 0, 'none'], 'briar-saber': ['Warrior', 1, 'nature'], 'cinder-fang': ['Warrior', 2, 'fire'], 'frost-brand': ['Warrior', 3, 'ice'], 'star-cleaver': ['Warrior', 3, 'none'],
    'petal-wand': ['Mage', 0, 'none'], 'orchard-staff': ['Mage', 1, 'nature'], 'ember-rod': ['Mage', 2, 'fire'], 'glass-spire': ['Mage', 3, 'ice'], 'comet-baton': ['Mage', 3, 'none'],
    'twig-bow': ['Archer', 0, 'none'], 'pip-bow': ['Archer', 1, 'nature'], 'hollow-longbow': ['Archer', 2, 'none'], 'ice-recurve': ['Archer', 3, 'ice'], 'moon-bow': ['Archer', 3, 'shadow'],
    'pocket-pin': ['Thief', 0, 'none'], 'orchard-knife': ['Thief', 1, 'nature'], 'shade-dagger': ['Thief', 2, 'shadow'], 'glass-stiletto': ['Thief', 3, 'ice'], 'night-star': ['Thief', 3, 'shadow']
  };
  // god-tier item ids from idEL rpg (element always none). A god id of another class still draws THIS class's god weapon.
  const GOD_ITEMS = { 'god-scythe': 'Warrior', 'god-staff': 'Mage', 'heavenly-bow': 'Archer', 'god-daggers': 'Thief' };
  const GOD_KIND = { Warrior: 'scythe', Mage: 'staff', Archer: 'bow', Thief: 'daggers' };
  const GOD_GLOW = { Warrior: '#c01030', Mage: '#c01030', Archer: '#ffe9a8', Thief: '#e0153a' };
  const WEAPON_ELEMENTS = { fire: '#ff7a2a', ice: '#7fd8ff', nature: '#5fd16a', shadow: '#9a5cff' };
  const KIND_CLASS = { sword: 'Warrior', blade: 'Warrior', katana: 'Warrior', staff: 'Mage', wand: 'Mage', rod: 'Mage', bow: 'Archer', dagger: 'Thief', daggers: 'Thief', knife: 'Thief', scythe: null };
  // reach along the weapon from the hand (BODY_METRICS.tip convention) and glow, per class + tier [starter, mid, rare, epic, god]
  const WEAPON_TIPS = { Warrior: [22, 23, 24, 26, 31], Mage: [20, 21, 22, 24, 44], Archer: [0, 0, 0, 0, 0], Thief: [10, 11, 12, 13.5, 14.5] };
  const WEAPON_HEAD = { Mage: [19, 20, 21, 23], Archer: [10, 10.5, 11, 12.5], Thief: [10, 11, 12, 13.5] };   // staff head centre / bow half-height / dagger length
  const TIER_GLOW = ['#e8c98a', '#d0d6de', '#cfe0ff', '#8fe0ff', '#c01030'];
  const TIER_GLOW_A = [0, 0, 0.14, 0.24, 0.32];   // alpha at the centre (rare: only when an element is set)
  const TIER_COL = [
    { main: '#d9a566', shade: '#b17f44', trim: '#8a5a2c', grip: '#5a3a22', gem: null },
    { main: '#aeb7c2', shade: '#8791a0', trim: '#4a4f5a', grip: '#3a3040', gem: null },
    { main: '#e4ebf3', shade: '#bac6d4', trim: '#5c7fb8', grip: '#2b2430', gem: '#7fb0ff' },
    { main: '#c4efff', shade: '#8fd0ee', trim: '#f2c14e', grip: '#7a1f2b', gem: '#ff4f6a' },
    { main: '#b01830', shade: '#7a0f22', trim: '#efe3c8', grip: '#2a2230', gem: '#ff4f6a' }
  ];
  const isHex = (v) => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v);
  const rgba = (hex, a) => { const [r, g, b] = hex2rgb(hex); return 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')'; };
  function tierOf(v) {
    if (typeof v === 'number' && isFinite(v) && Math.round(v) === v && v >= 1 && v <= 5) return v - 1;
    if (typeof v !== 'string') return -1;
    const s = v.trim().toLowerCase();
    if (/^[1-5]$/.test(s)) return +s - 1;
    return Object.prototype.hasOwnProperty.call(TIER_ALIASES, s) ? TIER_ALIASES[s] : -1;
  }
  const canonCls = (cls) => { const c = String(cls || '').toLowerCase(); return Object.keys(GEAR_REST).find(k => k.toLowerCase() === c) || null; };
  // item (id string | tier word | { id|templateId|itemId, tier, element, kind, color }) -> normalised look or null (= default weapon)
  function weaponLookFor(item, cls) {
    if (item == null) return null;
    const C = canonCls(cls);
    const o = typeof item === 'string' || typeof item === 'number' ? (typeof item === 'string' && (WEAPON_ITEMS[item.toLowerCase()] || GOD_ITEMS[item.toLowerCase()]) ? { id: item } : { tier: item }) : (typeof item === 'object' ? item : null);
    if (!o) return null;
    const id = ([o.id, o.templateId, o.itemId].find(v => typeof v === 'string' && v) || '').toLowerCase() || null;
    const gid = id && Object.prototype.hasOwnProperty.call(GOD_ITEMS, id);
    const rec = id && !gid ? WEAPON_ITEMS[id] : null;
    let ti = tierOf(o.tier);
    if (ti < 0 && gid) ti = 4;
    if (ti < 0 && rec) ti = rec[1];
    if (ti < 0) return null;
    if (rec && o.tier == null && C && rec[0] !== C) return null;                  // another class's weapon, no explicit tier
    if (!gid && ti < 4 && typeof o.kind === 'string') { const kc = KIND_CLASS[o.kind.toLowerCase()]; if (kc && C && kc !== C) return null; }
    let element = o.element != null ? String(o.element).toLowerCase() : (rec ? rec[2] : 'none');
    if (!WEAPON_ELEMENTS[element]) element = 'none';
    if (ti === 4) element = 'none';                                                 // god weapons are always element none
    return { tier: WEAPON_TIERS[ti], tierIndex: ti, id: id, element: element, color: isHex(o.color) ? o.color.toLowerCase() : null };
  }
  const DEFAULT_TIP = { Warrior: 24, Mage: 22, Archer: 0, Thief: 12 };
  // { tip: [x, y], glow: '#hex' | null (starter / unknown weapon: no tint), ... } in the weapon's hand-local frame at scale 1: y = distance from the hand along the weapon
  // (the number for BODY_METRICS.tip[cls]; 0 rad = pointing down), x = lateral offset (0 = on the axis).
  function weaponMetrics(weapon, cls) {
    const C = canonCls(cls) || 'Warrior', L = weaponLookFor(weapon, C);
    if (!L) return { tip: [0, DEFAULT_TIP[C]], tipLen: DEFAULT_TIP[C], glow: null, glowA: 0, tier: null, element: 'none', known: false };
    const ti = L.tierIndex, E = WEAPON_ELEMENTS[L.element] || null, len = WEAPON_TIPS[C][ti];
    if (ti === 4) {
      const gk = GOD_KIND[C], out = { tip: [0, len], tipLen: len, glow: GOD_GLOW[C], glowA: TIER_GLOW_A[4], tier: 'god', element: 'none', known: true, kind: gk };
      if (gk === 'staff') out.orb = [0, len];                  // staff of the ancients: orb centre = tip
      if (gk === 'scythe') { out.blade = [-14, 35]; out.reach = 39; }   // gothic scythe: blade centre and blade tip distance from the hand (was [-11, 28] / 34)
      return out;
    }
    return { tip: [0, len], tipLen: len, glow: ti === 0 ? null : (E ? E : TIER_GLOW[ti]), glowA: ti === 2 ? (E ? TIER_GLOW_A[2] : 0) : TIER_GLOW_A[ti], tier: L.tier, element: L.element, known: true };
  }
  const WEAPON_LOOKS = { tiers: WEAPON_TIERS, aliases: TIER_ALIASES, items: WEAPON_ITEMS, godItems: GOD_ITEMS, godKind: GOD_KIND, elements: WEAPON_ELEMENTS, classes: {} };
  Object.keys(GEAR_REST).forEach(C => { WEAPON_LOOKS.classes[C] = {}; WEAPON_TIERS.forEach((t, i) => { WEAPON_LOOKS.classes[C][t] = { tip: [0, WEAPON_TIPS[C][i]], glow: TIER_GLOW[i], glowA: TIER_GLOW_A[i], colors: TIER_COL[i] }; }); });

  // Simple flat chibi samurai. Feet at (x, y); no-hair head top ~ -48 at scale 1, head ~52% of height.
  // Fine details only when scale >= 1.5.
  function drawChibiLook(ctx, x, y, lookIn, scale = 1, t = 0, pose) {
    const L = sanitizeLook(lookIn);
    const fem = L.body === 'female';
    const HS = L.hairStyle, O = L.outfit;
    const hi = scale >= 1.5;
    ctx.save();
    ctx.translate(x, y); ctx.scale(scale, scale);
    const LW = hi ? 1.7 : 1.85, IW = hi ? 0.95 : 1.05;   // varied outline weights: outer thicker than detail
    ctx.lineWidth = LW; ctx.strokeStyle = INK; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // pose (optional 7th arg, for the animation module). Omitted -> idle bob from t.
    const P = pose || {};
    const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);
    const bob = pose ? num(P.bob, 0) : Math.sin(t * 3) * 0.5;   // + = upper body moves down (px at scale 1)
    const lean = num(P.lean, 0);                                  // whole-body rotation around the feet (rad, + clockwise)
    const headTilt = num(P.headTilt, 0);                          // head + hair rotation around the neck (rad)
    const armFront = num(P.armFront, 0), armBack = num(P.armBack, 0); // arm angles at the shoulder, 0 = down
    const legSpread = Math.max(0, Math.min(1, num(P.legSpread, 0)));
    const squash = Math.max(0.2, num(P.squash, 1));
    const blink = Math.max(0, Math.min(1, num(P.blink, 0)));
    const flash = Math.max(0, Math.min(1, num(P.flash, 0)));
    // optional v4 extras from hero-anim (all default to neutral, so a missing / neutral pose renders exactly as before)
    const torso = num(P.torso, 0);                                   // upper-body twist about the hip (rad, + = forward)
    const eyeState = P.eye === 'hurt' || P.eye === 'dizzy' ? P.eye : 'normal';
    const mouth = Math.max(0, Math.min(1, num(P.mouth, 0)));        // 0..1 open
    const hairSway = num(P.hairSway, 0), hairFly = num(P.hairFly, 0); // ponytail / long hair swing
    const capeSway = num(P.capeSway, 0), capeFly = num(P.capeFly, 0); // cape / scarf swing
    // optional class gear (see heroBody)
    const CLS = typeof P.cls === 'string' && GEAR_REST[P.cls] ? P.cls : null;
    const wA = CLS ? num(P.wA, GEAR_REST[CLS][0]) : 0, wB = CLS ? num(P.wB, GEAR_REST[CLS][1]) : 0;
    const pull = Math.max(0, Math.min(1, num(P.pull, 0))), arrowOn = num(P.arrow, 0) > 0.5;
    // flash: draw the figure on an offscreen canvas, tint it white there, then blit (keeps the background clean)
    let realCtx = null;
    if (flash > 0 && ctx.canvas) {
      const off = makeCanvas(ctx.canvas.width, ctx.canvas.height);
      if (off) {
        realCtx = ctx; ctx = off.getContext('2d');
        ctx.setTransform(realCtx.getTransform());
      }
    }
    // ---- palette: every tone derived from the base hex, so any custom colour works ----
    const oc = L.outfitColor, ocD = shade(oc, -0.28), ocM = shade(oc, -0.12), ocL = shade(oc, 0.28);
    const SK = L.skin, skD = shade(mix(SK, '#c46a3a', 0.4), -0.08), skL = shade(SK, 0.42);
    const H = L.hair, hD = shade(H, -0.38), hM = shade(H, -0.16), hL = shade(H, 0.42);
    const sw = 7.6;                       // half shoulder width
    const T = -24.4 + bob;                // shoulder line
    const WA = -14.6 + bob;               // belt line
    const HIP = -12;                      // leg pivot
    const hy = -35.6 + bob;               // head centre (round head, radius ~12.2 -> top -47.8)
    const HR = 12.2;
    const ink = (w = LW, col = INK) => { ctx.lineWidth = w; ctx.strokeStyle = col; };
    const line = (pts, w = IW, col = INK) => { ink(w, col); ctx.beginPath(); ctx.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]); ctx.stroke(); };
    const curve = (x1, y1, cx, cy, x2, y2, w = IW, col = INK) => { ink(w, col); ctx.beginPath(); ctx.moveTo(x1, y1); ctx.quadraticCurveTo(cx, cy, x2, y2); ctx.stroke(); };
    // flat filled shape + optional ONE hard-edged shade block (clipped inside) + thick outline
    function shape(path, fill, shadeCol, shadeFn, w = LW) {
      ctx.beginPath(); path(ctx); ctx.fillStyle = fill; ctx.fill();
      if (shadeCol && shadeFn) { ctx.save(); ctx.clip(); ctx.beginPath(); shadeFn(ctx); ctx.fillStyle = shadeCol; ctx.fill(); ctx.restore(); }
      if (hi && fill && w >= LW) {
        ctx.save(); ctx.beginPath(); path(ctx); ctx.clip();
        ctx.globalAlpha = 0.42; ctx.fillStyle = shade(fill, 0.5);
        ctx.fillRect(-48, -90, 14, 180);
        ctx.globalAlpha = 1; ctx.restore();
      }
      if (w) { ink(w); ctx.beginPath(); path(ctx); ctx.stroke(); }
    }
    const rightOf = (x0) => (c) => c.rect(x0, -100, 60, 120);
    const below = (y0) => (c) => c.rect(-60, y0, 120, 100);
    const rrect = (x0, y0, w, h, r) => (c) => c.roundRect(x0, y0, w, h, r);
    const dot = (cx, cy, r, col, a = 1) => { ctx.save(); ctx.globalAlpha = a; ctx.fillStyle = col; ctx.beginPath(); ell(ctx, cx, cy, r, r); ctx.fill(); ctx.restore(); };
    function union(paths, fill, shadeCol, shadeFn, w = LW) {
      ink(w * 2); ctx.fillStyle = INK;
      paths.forEach(p => { ctx.beginPath(); p(ctx); ctx.fill(); ctx.stroke(); });
      ctx.fillStyle = fill; paths.forEach(p => { ctx.beginPath(); p(ctx); ctx.fill(); });
      if (shadeCol && shadeFn) { ctx.save(); ctx.beginPath(); paths.forEach(p => p(ctx)); ctx.clip(); ctx.beginPath(); shadeFn(ctx); ctx.fillStyle = shadeCol; ctx.fill(); ctx.restore(); }
    }

    // ground shadow
    ctx.save(); ctx.globalAlpha = 0.16; ctx.fillStyle = INK; ctx.beginPath(); ell(ctx, 0, 0, 12.5, 2.0); ctx.fill(); ctx.restore();

    // whole-body pose: squash then lean around the feet
    ctx.save();
    if (squash !== 1) ctx.scale(1 / squash, squash);
    if (lean) ctx.rotate(lean);
    const neckPivot = T + 0.6;
    // ---- lying correction (down pose): hero-anim rotates the whole body outside this function. Detect that rotation
    // from the canvas transform: lieGX = local-x component of the device "down" direction (0 upright, ~-1 lying flat).
    let lieGX = 0, lieK = 0;
    try {
      const m = ctx.getTransform?.();
      const det = m ? m.a * m.d - m.b * m.c : 0;
      if (det) { let gx = -m.c / det, gy = m.a / det; const gl = Math.hypot(gx, gy) || 1; lieGX = gx / gl; }
      const side = Math.abs(lieGX);
      lieK = side <= LIE.gate ? 0 : Math.min(1, (side - LIE.gate) / (1 - LIE.gate));
    } catch { lieGX = 0; lieK = 0; }
    const lieOn = lieK > 0;
    const lieShift = (k) => { if (lieOn && k) ctx.translate(lieGX * k * lieK, 0); };
    // lower garments (hakama / skirt) counter part of the upper-body lying shift
    const lowerPart = (fn) => { if (!(lieOn && LIE.lower)) { fn(); return; } ctx.save(); lieShift(LIE.lower); fn(); ctx.restore(); };
    // cape / scarf swing about the shoulders (pose.capeSway -1..1 ambient, pose.capeFly 0..1 streaming back, < 0 forward)
    const idleCape = (capeSway === 0 && capeFly === 0) ? Math.sin((t || 0) * 2.2) * 0.45 : 0;
    const capeSw = (capeSway + idleCape) * 0.28 + (capeFly >= 0 ? capeFly : capeFly * 0.5) * 0.45;
    const capePart = (fn, px, py) => { if (!capeSw) { fn(); return; } ctx.save(); ctx.translate(px, py); ctx.rotate(capeSw); ctx.translate(-px, -py); fn(); ctx.restore(); };
    // upper body (everything above the hips) = torso twist about the hip + lying shift of the upper body
    let upperOpen = false;
    if (torso || lieOn) {
      ctx.save(); upperOpen = true;
      if (torso) { ctx.translate(HIPX, HIP); ctx.rotate(torso); ctx.translate(-HIPX, -HIP); }
      lieShift(LIE.up);
    }
    const headFrame = (fn) => {
      if (!headTilt && !(lieOn && LIE.head)) { fn(); return; }
      ctx.save(); lieShift(LIE.head); ctx.translate(0, neckPivot); ctx.rotate(headTilt); ctx.translate(0, -neckPivot); fn(); ctx.restore();
    };

    // ================= HAIR SHAPES =================
    // Chunky cap over the round head: straight-ish bang line with a shallow centre dip, blunt side locks down to hy+side.
    const cap = (side = 3.2, top = -13.8) => (c) => {
      const e = hy + side;
      c.moveTo(-13.1, hy - 2.4);
      c.bezierCurveTo(-13.9, hy - 10.6, -8.4, hy + top, 0, hy + top);
      c.bezierCurveTo(8.4, hy + top, 13.9, hy - 10.6, 13.1, hy - 2.4);
      // right side lock: hugging the head, rounded blunt end
      c.quadraticCurveTo(13.0, e - 1.0, 12.2, e);
      c.quadraticCurveTo(11.1, e + 0.6, 10.2, e - 0.6);
      c.quadraticCurveTo(9.7, e - 1.4, 9.8, hy - 4.6);
      // hairline right -> left: high and shallow, with a small centre notch
      c.quadraticCurveTo(7.6, hy - 9.4, 5.0, hy - 9.6);
      c.quadraticCurveTo(2.6, hy - 10.0, 0.8, hy - 10.4);
      c.lineTo(0.0, hy - 9.6);
      c.lineTo(-0.8, hy - 10.4);
      c.quadraticCurveTo(-2.6, hy - 10.0, -5.0, hy - 9.6);
      c.quadraticCurveTo(-7.6, hy - 9.4, -9.8, hy - 6.0);
      // left side lock
      c.quadraticCurveTo(-9.7, e - 1.4, -10.2, e - 0.6);
      c.quadraticCurveTo(-11.1, e + 0.6, -12.2, e);
      c.quadraticCurveTo(-13.0, e - 1.0, -13.1, hy - 2.4);
      c.closePath();
    };
    // two curved front locks hanging over the forehead (reference), separated from the side hair by a skin gap
    const bangLock = (m) => (c) => {
      const X = (u) => m * u;
      c.moveTo(X(7.2), hy - 10.6);
      c.bezierCurveTo(X(8.6), hy - 7.6, X(7.4), hy - 5.4, X(5.8), hy - 4.6);     // outer edge, curving down-inward
      c.quadraticCurveTo(X(4.7), hy - 4.0, X(4.6), hy - 5.0);                     // rounded tip
      c.bezierCurveTo(X(5.2), hy - 5.6, X(5.8), hy - 8.4, X(4.2), hy - 10.2);    // inner edge back up
      c.closePath();
    };
    const bangLocks = (capPath, sideLen) => {
      if (HS === 'bald' || HS === 'mohawk') return;
      shape(bangLock(-1), H, null, null, IW + 0.3);
      shape(bangLock(1), H, null, null, IW + 0.3);
      // hide the parts of the locks that lie on the hair cap, then restore the cap outline
      ctx.save(); ctx.beginPath(); capPath(sideLen)(ctx); ctx.clip(); ctx.fillStyle = H; ctx.fillRect(-40, hy - 40, 80, 80);
      if (hi) { ctx.beginPath(); hairShade(ctx); ctx.fillStyle = hD; ctx.fill(); }
      ctx.restore();
      ink(LW); ctx.beginPath(); capPath(sideLen)(ctx); ctx.stroke();
    };

    const hairShade = (c) => { c.moveTo(7.4, hy - 22); c.quadraticCurveTo(10.4, hy - 6, 9.2, hy + 30); c.lineTo(30, hy + 30); c.lineTo(30, hy - 22); c.closePath(); };
    const strands = () => {
      if (HS === 'bald') return;
      curve(-9.4, hy - 8.2, -5.2, hy - 13.2, -1.2, hy - 12.4, 1.15, hL);
      curve(1.4, hy - 11.6, 4.6, hy - 14.2, 8.2, hy - 9.2, 0.9, hL);
      curve(-6.2, hy - 4.4, -4.4, hy - 8.6, -1.6, hy - 6.8, 0.85, hM);
      curve(2.2, hy - 6.2, 5.4, hy - 9.4, 8.6, hy - 4.8, 0.8, hD);
    };

    // ---------- back hair (behind body) ----------
    headFrame(() => {
      switch (HS) {
        case 'long': {
          const hsL = hairSway + hairFly * 1.2;
          if (hsL) { ctx.save(); ctx.translate(0, hy - 4); ctx.rotate(hsL * 0.18); ctx.translate(0, -(hy - 4)); }
          union([(c) => { c.moveTo(-12.8, hy - 4); c.lineTo(-13.8, hy + 16); c.lineTo(13.8, hy + 16); c.lineTo(12.8, hy - 4); c.closePath(); }], hD, null, null);
          if (hsL) ctx.restore();
          break;
        }
        case 'bob':
          union([(c) => { c.moveTo(-12.8, hy - 4); c.lineTo(-14, hy + 8.5); c.quadraticCurveTo(0, hy + 10.5, 14, hy + 8.5); c.lineTo(12.8, hy - 4); c.closePath(); }], hD, null, null);
          break;
        case 'ponytail': {
          // swing: rotate the tail about its root at the tie; + hs streams it backward / up
          const hsP = hairSway + hairFly * 1.2;
          const swing = !!hsP;
          if (swing) { ctx.save(); ctx.translate(3.0, hy - 12.0); ctx.rotate(-hsP * 0.45); ctx.translate(-3.0, -(hy - 12.0)); }
          const tail = (c) => {
            c.moveTo(1.0, hy - 10.0);
            c.bezierCurveTo(1.4, hy - 17.6, 4.6, hy - 20.8, 9.0, hy - 20.4);
            c.bezierCurveTo(13.0, hy - 20.0, 16.0, hy - 17.6, 18.4, hy - 15.0);
            c.bezierCurveTo(20.0, hy - 13.2, 21.6, hy - 12.4, 23.4, hy - 12.0);     // flared tip, upper edge
            c.bezierCurveTo(21.6, hy - 9.6, 20.6, hy - 6.4, 18.6, hy - 4.6);        // tip lower edge
            c.bezierCurveTo(17.2, hy - 8.4, 15.2, hy - 11.2, 12.8, hy - 11.6);
            c.bezierCurveTo(10.4, hy - 12.0, 8.0, hy - 10.6, 6.0, hy - 8.0);
            c.closePath();
          };
          union([tail], H, hD, (c) => { c.moveTo(12.6, hy - 30); c.quadraticCurveTo(17.6, hy - 10, 16.4, hy + 8); c.lineTo(30, hy + 8); c.lineTo(30, hy - 30); c.closePath(); });
          if (hi) curve(8.4, hy - 17.6, 13, hy - 19.2, 16.2, hy - 15.4, 1.1, hL);
          if (swing) ctx.restore();
          // coloured tie
          ctx.save(); ctx.translate(5.0, hy - 16.4); ctx.rotate(-0.55);
          shape(rrect(-3.0, -1.5, 6.0, 3.0, 1.4), '#e0342b', '#b0241e', below(0.4));
          ctx.restore();
          break;
        }
        case 'buns':
          for (const s of [-1, 1]) shape((c) => ell(c, s * 9.6, hy - 12.2, 4.6, 4.4), H, hD, s > 0 ? rightOf(s * 9.6 + 1.4) : null);
          break;
        case 'topknot':
          shape(rrect(-3.4, hy - 20.6, 6.8, 6.8, 2.6), H, hD, rightOf(1.4));
          shape(rrect(-3.2, hy - 15.8, 6.4, 2.2, 0.9), '#e0342b', '#b0241e', below(hy - 14.7));
          break;
        case 'spiky': {
          const sp = (c) => {
            c.moveTo(-12.8, hy - 4); c.lineTo(-16, hy - 9.2); c.lineTo(-12.4, hy - 10.8); c.lineTo(-13.8, hy - 16.4); c.lineTo(-8.4, hy - 14.8);
            c.lineTo(-8.2, hy - 20.4); c.lineTo(-3.2, hy - 16.2); c.lineTo(0, hy - 21.8); c.lineTo(3.4, hy - 16.2); c.lineTo(8.4, hy - 20.2);
            c.lineTo(8.6, hy - 14.6); c.lineTo(14, hy - 16); c.lineTo(12.6, hy - 10.6); c.lineTo(16.2, hy - 8.8); c.lineTo(12.8, hy - 4); c.closePath();
          };
          union([sp], H, hD, hairShade);
          break;
        }
      }
    });

    // ---------- class gear: back layer ----------
    if (CLS === 'Warrior') lowerPart(() => capePart(() => {
      shape((c) => { c.moveTo(-sw + 1.5, T - 0.6); c.quadraticCurveTo(-sw - 8.5, T + 8, -sw - 9.2, -7.4); c.quadraticCurveTo(-sw - 4.2, -5.2, -sw - 1.2, -7.6); c.lineTo(sw - 2.4, T - 0.6); c.closePath(); }, '#9a1c28', '#6a1018', rightOf(-4));
      curve(-sw + 1.2, T - 0.4, -sw - 5.5, -1.2, -sw - 1.4, -7.2, 0.9, GOLD);
    }, -sw + 1.5, T - 0.6));
    if (CLS === 'Archer') lowerPart(() => {
      ctx.save(); ctx.translate(-7.2, T + 3.2); ctx.rotate(-0.35);
      for (let q = 0; q < 3; q++) shape((c) => { c.moveTo(-1.8 + q * 1.8, -5.4); c.lineTo(-2.8 + q * 1.8, -8.2); c.lineTo(-0.8 + q * 1.8, -8.2); c.closePath(); }, '#7ed957', null, null, IW);
      shape(rrect(-3.4, -6, 6.8, 12, 1.2), '#8a5a2c', '#6a4220', rightOf(1.2));
      ctx.restore();
    });
    if (CLS === 'Thief') lowerPart(() => capePart(() => { for (let k = 0; k < 2; k++) shape((c) => { c.moveTo(-3.6, T + 1 + k * 1.4); c.quadraticCurveTo(-9, T + 2 + k * 2, -13.4 - k * 2, T + 5.4 + k * 2.2); c.lineTo(-10.6 - k * 2, T + 6.4 + k * 2.2); c.quadraticCurveTo(-7, T + 4.4 + k * 2, -2.6, T + 3 + k * 1.4); c.closePath(); }, k ? '#d03a86' : '#ff5fa8', null, null); }, -3.6, T + 1.5));

    // ---------- cape (cloak outfit) ----------
    if (O === 'cloak' || O === 'robe') lowerPart(() => capePart(() => {
      shape((c) => { c.moveTo(-sw + 0.2, T + 0.4); c.quadraticCurveTo(-14, T + 6, -13.2, -5.6); c.lineTo(13.2, -5.6); c.quadraticCurveTo(14, T + 6, sw - 0.2, T + 0.4); c.closePath(); }, ocD, shade(oc, -0.42), rightOf(4));
      curve(-11.4, -4.6, 0, -6.2, 11.4, -4.6, 0.85, GOLD);
    }, 0, T + 0.6));

    if (upperOpen) { ctx.restore(); upperOpen = false; }
    ctx.save();
    lieShift(LIE.legs);
    // ================= LEGS + SANDALS (wide stance, exact mirrors) =================
    const hakama = O === 'tunic' || O === 'vest' || O === 'cloak' || O === 'robe';
    for (const s of [-1, 1]) {
      const lx = s * 6.6;
      const U = (u) => lx + s * u;               // mirrored local frame: u>0 = outward (toe side)
      ctx.save();
      if (legSpread) { ctx.translate(s * 3.0, HIP); ctx.rotate(-s * legSpread * 0.3); ctx.translate(-s * 3.0, -HIP); }
      // bare-ish leg + flat sandal (rounded top-down foot on a dark oval sole)
      // sole
      shape((c) => ell(c, U(0.9), -0.5, 4.0, 0.55), '#3b2e2a', '#2a201c', null, LW * 0.6);
      // skin: ankle + foot, one rounded shape
      shape((c) => {
        c.moveTo(U(-1.9), -6.4);
        c.lineTo(U(-2.1), -3.0);
        c.quadraticCurveTo(U(-2.6), -1.1, U(-1.2), -1.0);
        c.lineTo(U(3.4), -1.0);
        c.quadraticCurveTo(U(4.7), -1.1, U(4.4), -2.6);
        c.quadraticCurveTo(U(4.0), -4.0, U(2.0), -4.2);
        c.lineTo(U(1.9), -6.4);
        c.closePath();
      }, SK, skD, below(-2.6), LW * 0.75);
      // straps: band across the instep + thong running to the toes
      line([U(-1.6), -3.3, U(3.0), -3.5], IW + 0.15, '#2a201e');
      line([U(1.2), -3.4, U(2.4), -1.2], IW + 0.05, '#2a201e');
      ctx.restore();
    }

    ctx.restore();   // legs lying shift
    if (torso || lieOn) {
      ctx.save(); upperOpen = true;
      if (torso) { ctx.translate(HIPX, HIP); ctx.rotate(torso); ctx.translate(-HIPX, -HIP); }
      lieShift(LIE.up);
    }
    // ================= ARMS: short gi sleeve + big round hand =================
    const sleeveC = (O === 'tunic' || O === 'robe' || O === 'blouse') ? '#fbfcfe' : oc, sleeveD = shade(sleeveC, -0.12);
    const pivotOf = (s) => [s * (sw - 1.4), T + 1.2];
    const handLocal = (s) => [s * (sw + 1.6), T + 8.2];
    const handAbs = (s, ang) => { const [px, py] = pivotOf(s), [hx, hy2] = handLocal(s), c = Math.cos(-ang), sn = Math.sin(-ang);
      return [px + (hx - px) * c - (hy2 - py) * sn, py + (hx - px) * sn + (hy2 - py) * c]; };
    const drawArm = (s, ang, wpnAng) => {
      ctx.save();
      { const [px, py] = pivotOf(s); ctx.translate(px, py); ctx.rotate(-ang); ctx.translate(-px, -py); }
      const [hx, hy2] = handLocal(s);
      // short wide sleeve
      shape((c) => { c.moveTo(s * (sw - 2.8), T - 0.4); c.lineTo(s * (sw + 1.4), T - 0.2); c.lineTo(s * (sw + 4.4), T + 6.4); c.lineTo(s * (sw - 1.2), T + 7.2); c.closePath(); },
        sleeveC, sleeveD, (c) => c.rect(-40, T + 5.2, 80, 4));
      if (wpnAng != null) { ctx.save(); ctx.translate(hx, hy2); ctx.rotate(ang - wpnAng); drawWeapon(s); ctx.restore(); }
      // big round hand (over the grip)
      shape((c) => ell(c, hx, hy2, 2.9, 2.7), SK, skD, below(hy2 + 0.9));
      if (hi) curve(hx - s * 1.8, hy2 - 1.2, hx - s * 2.9, hy2 - 0.2, hx - s * 1.8, hy2 + 1.0, IW, INK);   // thumb
      ctx.restore();
    };
    // ---- equipped weapon looks (hero.weapon): only when a known weapon is given; otherwise the default weapon above is untouched
    const WPN = CLS && P.weapon != null ? weaponLookFor(P.weapon, CLS) : null;
    const drawWeaponLook = (s) => {
      const W = LW, ti = WPN.tierIndex, V = Object.assign({}, TIER_COL[ti]);
      const E = ti >= 1 ? (WEAPON_ELEMENTS[WPN.element] || null) : null;     // element accent (mid and up)
      if (WPN.color && ti < 4) { V.main = WPN.color; V.shade = shade(WPN.color, -0.2); }
      const gem = E || V.gem;
      const glowAt = (cy, r, col, a, sx) => { if (!(a > 0)) return; ctx.save(); ctx.translate(0, cy); ctx.scale(sx, 1);
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r); g.addColorStop(0, rgba(col, a)); g.addColorStop(1, rgba(col, 0));
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill(); ctx.restore(); };
      const gA = ti === 2 ? (E ? TIER_GLOW_A[2] : 0) : TIER_GLOW_A[ti];
      const gCol = ti === 4 ? TIER_GLOW[4] : (E ? E : TIER_GLOW[ti]);
      if (ti === 4 && CLS === 'Mage') {   // ===== god tier, Mage: staff of the ancients (long black shaft, gold fittings, gold claw cradle, big red orb) =====
        if (s < 0) return;
        const Oc = WEAPON_TIPS.Mage[4], pulse = 1 + 0.18 * Math.sin(t * 3);
        const GOLD = '#f2c14e', GOLDD = '#b8862a', GOLDH = '#ffe9a0', BLK = '#221c28', BLKD = '#120e17';
        const acc = null;   // god weapons are always element none
        glowAt(Oc, 17, '#c01030', gA * pulse, 1);
        glowAt(Oc, 8, '#ff3a55', gA * 0.8 * pulse, 1);
        // long black shaft with gold bands
        shape(rrect(-1.3, -11, 2.6, Oc + 4, 1), BLK, BLKD, rightOf(0.2), W);
        const band = (y, hgt) => shape(rrect(-1.9, y, 3.8, hgt, 0.6), GOLD, GOLDD, rightOf(0.4), 0.9);
        band(-8.2, 2.4);                                                   // gold butt cap
        [4.5, 12.5, 20.5].forEach(y => { band(y, 1.8); if (acc) dot(0, y + 0.9, 0.55, acc); });
        // gold claw cradle: three curved prongs rising from the collar and cupping the orb
        const clawO = (sx) => (c) => { c.moveTo(sx * 1.4, Oc - 6.5); c.quadraticCurveTo(sx * 7.6, Oc - 5.6, sx * 7.4, Oc + 0.4); c.quadraticCurveTo(sx * 7.0, Oc + 4.6, sx * 3.6, Oc + 6.2);
          c.quadraticCurveTo(sx * 5.6, Oc + 3.2, sx * 5.4, Oc + 0.2); c.quadraticCurveTo(sx * 5.2, Oc - 3.8, sx * 1.2, Oc - 4.2); c.closePath(); };
        [-1, 1].forEach(sx => shape(clawO(sx), GOLD, GOLDD, rightOf(sx * 4.6), W));
        // big glowing red orb
        shape((c) => ell(c, 0, Oc, 5.0, 5.0), '#c8142f', '#8a0b20', rightOf(0.6), W);
        dot(-1.6, Oc - 1.8, 1.5, '#ff7a8a');
        dot(-2.0, Oc - 2.2, 0.7, '#ffe0e4');
        // middle claw in front of the orb (lower cup) + ornate gold collar at the joint
        shape((c) => { c.moveTo(-2.2, Oc + 2.4); c.quadraticCurveTo(-0.6, Oc + 6.2, 2.2, Oc + 2.4); c.quadraticCurveTo(0.8, Oc + 4.2, -0.8, Oc + 4.4); c.closePath(); }, GOLD, GOLDD, rightOf(0), 0.9);
        shape((c) => { c.moveTo(-3.6, Oc - 9.2); c.lineTo(3.6, Oc - 9.2); c.lineTo(2.6, Oc - 6.0); c.lineTo(2.0, Oc - 4.4); c.lineTo(-2.0, Oc - 4.4); c.lineTo(-2.6, Oc - 6.0); c.closePath(); }, GOLD, GOLDD, rightOf(0.5), W);
        line([-3.0, Oc - 7.7, 3.0, Oc - 7.7], 0.6, GOLDH);
        shape((c) => { c.moveTo(0, Oc - 8.9); c.lineTo(1.1, Oc - 7.7); c.lineTo(0, Oc - 6.5); c.lineTo(-1.1, Oc - 7.7); c.closePath(); }, acc || '#c8142f', null, null, 0.7);
        // gold grip wraps where the hand sits
        shape(rrect(-1.9, -3.4, 3.8, 1.8, 0.7), GOLD, null, null, 0.9);
        shape(rrect(-1.9, 2.4, 3.8, 1.8, 0.7), GOLD, null, null, 0.9);
        return;
      }
      if (ti === 4 && CLS === 'Archer' && s > 0) {   // ===== god tier, Archer: heavenly bow (white + gold wing limbs, glowing string, light-beam arrow) =====
        const h = 20, pulse = 1 + 0.15 * Math.sin(t * 3);
        ctx.save();
        ctx.scale(1.22, 1.22);
        const GOLD = '#f2c14e', GOLDD = '#c9962f', GOLDH = '#ffe9a0', WHT = '#fbf8ef', WHTD = '#e3d8bf';
        glowAt(1.5, h + 5, '#ffe9a8', 0.26 * pulse, 0.7);
        let pu = 0, pv = 0;
        if (pull > 0.02) { const f = handAbs(1, armFront), b = handAbs(-1, armBack), dx = b[0] - f[0], dy = b[1] - f[1], c = Math.cos(wA), sn = Math.sin(wA); pu = (dx * c - dy * sn) / 1.22; pv = (dx * sn + dy * c) / 1.22; }
        // halo ring behind the grip
        ctx.save(); ink(0.8, rgba('#ffe9a8', 0.9)); ctx.beginPath(); ell(ctx, 1.0, 0, 5.6, 5.6); ctx.stroke(); ctx.restore();
        // angel-wing limbs: each limb is a fan of three rounded feathers (white, soft shade) on the outer (+x) side
        const wingFeather = (bx, by, tx, ty, wid) => {
          const dx = tx - bx, dy = ty - by, l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l;
          let nx = -uy, ny = ux; if (nx < 0) { nx = -nx; ny = -ny; }   // bulge toward +x
          const mx = (bx + tx) / 2, my = (by + ty) / 2;
          shape((c) => { c.moveTo(bx, by);
            c.bezierCurveTo(bx + ux * l * 0.25 + nx * wid * 1.15, by + uy * l * 0.25 + ny * wid * 1.15, mx + ux * l * 0.25 + nx * wid, my + uy * l * 0.25 + ny * wid, tx, ty);
            c.bezierCurveTo(mx - ux * l * 0.15 - nx * wid * 0.35, my - uy * l * 0.15 - ny * wid * 0.35, bx + ux * l * 0.2 - nx * wid * 0.3, by + uy * l * 0.2 - ny * wid * 0.3, bx, by);
            c.closePath(); }, WHT, WHTD, (c) => { c.rect(bx - 30, Math.min(by, ty) - 1, 60, Math.abs(ty - by) * 0.45 + 1); }, 0.9);
        };
        for (const e of [-1, 1]) {
          wingFeather(2.4, e * 12.8, 9.6, e * 19.4, 2.6);
          wingFeather(4.4, e * 8.6, 13.6, e * 13.0, 2.8);
          wingFeather(5.6, e * 4.0, 15.2, e * 6.4, 2.6);
        }
        // bow limbs: thick white limbs with a gold spine, recurved tips
        const bow = (c) => { c.moveTo(0.6, -h); c.quadraticCurveTo(10.5, 0, 0.6, h); };
        ink(5.2); ctx.beginPath(); bow(ctx); ctx.stroke();
        ink(3.6, GOLD); ctx.beginPath(); bow(ctx); ctx.stroke();
        ink(2.0, WHT); ctx.beginPath(); bow(ctx); ctx.stroke();
        // gold wing-tip flourishes curling back at the limb ends
        for (const e of [-1, 1]) shape((c) => { c.moveTo(0.2, e * (h - 1.6)); c.quadraticCurveTo(-3.4, e * (h + 0.4), -5.4, e * (h + 3.8)); c.quadraticCurveTo(-2.0, e * (h + 2.0), 1.6, e * (h + 0.6)); c.closePath(); }, GOLD, GOLDD, null, 0.9);
        // gold grip with a small sun gem
        shape(rrect(4.0, -3.8, 3.2, 7.6, 1.3), GOLD, GOLDD, rightOf(5.6), 0.9);
        dot(5.6, 0, 1.0, '#fff6cf');
        // glowing string
        const str = () => { ctx.beginPath(); ctx.moveTo(0.6, -h); if (pull > 0.02) ctx.lineTo(pu * pull, pv * pull); ctx.lineTo(0.6, h); };
        ctx.save(); ink(2.6, rgba('#fff1b8', 0.45)); str(); ctx.stroke(); ink(1.0, '#fffdf0'); str(); ctx.stroke(); ctx.restore();
        // sparkles drift around the limbs so the bow reads as divine even at phone size
        const sp = (x, y, r) => { ink(0.7, '#fff6cf'); ctx.beginPath(); ctx.moveTo(x - r, y); ctx.lineTo(x + r, y); ctx.moveTo(x, y - r); ctx.lineTo(x, y + r); ctx.stroke(); };
        [[-10, -7, 1.7], [12, 9, 1.35], [-11, 8, 1.2], [9, -11, 1.15], [-4, 14, 1.05]].forEach((m, i) => {
          sp(m[0] + Math.sin(t * 2.4 + i) * 1.5, m[1] + Math.cos(t * 1.8 + i) * 1.7, m[2]);
        });
        // nocked arrow = beam of light
        if (arrowOn) {
          const nx = pull > 0.02 ? pu * pull : 0, ny = pull > 0.02 ? pv * pull : 0;
          const tx = 12, ax = tx - nx, ay = -ny, al = Math.hypot(ax, ay) || 1, ux = ax / al, uy = ay / al, L = 28;
          const bx = tx - ux * L, by = -uy * L;
          ctx.save(); ctx.lineCap = 'round';
          ink(4.4, rgba('#ffe9a8', 0.35)); ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(tx, 0); ctx.stroke();
          ink(2.4, rgba('#fff6cf', 0.8)); ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(tx, 0); ctx.stroke();
          ink(1.0, '#ffffff'); ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(tx, 0); ctx.stroke();
          const px = -uy, py = ux;
          ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.moveTo(tx + ux * 2.4, uy * 2.4); ctx.lineTo(tx - ux * 2.6 + px * 2.2, -uy * 2.6 + py * 2.2); ctx.lineTo(tx - ux * 2.6 - px * 2.2, -uy * 2.6 - py * 2.2); ctx.closePath(); ctx.fill();
          ctx.restore();
        }
        ctx.restore();
        return;
      }
      if (ti === 4 && CLS === 'Thief') {   // ===== god tier, Thief: twin jet-black curved daggers, glowing red edge, red runes (both hands) =====
        const L = WEAPON_TIPS.Thief[4], pulse = 1 + 0.18 * Math.sin(t * 3);
        glowAt(L * 0.55, 11, '#e0153a', 0.26 * pulse, 0.7);
        // faint red trail streaks behind the blade (back side)
        ctx.save(); ctx.lineCap = 'round';
        ink(1.0, rgba('#ff2a4a', 0.32)); ctx.beginPath(); ctx.moveTo(-4.2, 4.0); ctx.quadraticCurveTo(-6.2, 9, -3.4, 14.0); ctx.stroke();
        ink(0.7, rgba('#ff2a4a', 0.22)); ctx.beginPath(); ctx.moveTo(-5.8, 5.5); ctx.quadraticCurveTo(-7.6, 10, -5.2, 14.6); ctx.stroke();
        ctx.restore();
        // wickedly curved, broad blade: spine on the back (-x), tip hooking forward
        const blade = (c) => { c.moveTo(-2.2, 2.6); c.quadraticCurveTo(-6.0, 8.6, -1.2, L); c.quadraticCurveTo(4.2, 9.6, 2.4, 2.6); c.closePath(); };
        shape(blade, '#15111a', '#0b0810', rightOf(-0.6), W);
        // glowing red edge along the front (concave) edge
        const edge = () => { ctx.beginPath(); ctx.moveTo(2.2, 3.6); ctx.quadraticCurveTo(3.6, 9.6, -1.1, L - 0.7); };
        ctx.save(); ctx.lineCap = 'round'; ink(2.6, rgba('#ff2a4a', 0.38)); edge(); ctx.stroke(); ink(1.0, '#ff5270'); edge(); ctx.stroke(); ctx.restore();
        // red runes / veins down the middle of the blade
        ctx.save(); ctx.lineCap = 'round'; ink(0.7, '#ff3a55');
        ctx.beginPath(); ctx.moveTo(-0.8, 4.6); ctx.lineTo(-1.8, 6.4); ctx.lineTo(-0.6, 7.8); ctx.lineTo(-1.6, 9.8); ctx.lineTo(-0.9, 11.2); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(-1.8, 6.4); ctx.lineTo(-3.2, 6.8); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(-0.6, 7.8); ctx.lineTo(1.0, 7.4); ctx.stroke();
        ctx.restore();
        // black grip, red-gem pommel, black guard with red inlay
        shape(rrect(-1.1, -3.8, 2.2, 5.6, 0.6), '#241d2a', null, null, W);
        shape((c) => { c.moveTo(-4.2, 2.5); c.lineTo(-3.0, 0.8); c.lineTo(3.0, 0.8); c.lineTo(4.2, 2.5); c.lineTo(0, 3.6); c.closePath(); }, '#241d2a', null, null, W);
        dot(0, 2.1, 0.85, '#ff2a4a');
        shape((c) => ell(c, 0, -4.2, 1.3, 1.3), '#241d2a', null, null, 0.9); dot(0, -4.2, 0.6, '#ff2a4a');
        return;
      }
      if (ti === 4 && CLS === 'Warrior') {   // ===== god tier, Warrior: gothic anime scythe, held in the front hand =====
        // v2: long wickedly hooked crimson-to-black blade with a serrated back, winged / gothic-cross head with a crimson gem,
        // deep purple shaft with pewter bands, wrapped grip, hanging chain + charm + tattered ribbon, spiked pommel, crimson wisps.
        if (s < 0) return;
        ctx.save();   // keep every canvas state change (caps, joins, alpha) inside the scythe
        const J = 30, pulse = 1 + 0.18 * Math.sin(t * 3), sway = Math.sin(t * 2.3);
        const BLK = '#1b1226', BLKD = '#0f0a17', PUR = '#3a2358', PEW = '#c3c8d6', PEWD = '#7d8499', PEWH = '#f1f3fa';
        const CR = '#c01030', CRD = '#6e0c20', CRN = '#2a0612', GM = '#ff3a55', GMH = '#ffd0d8', EDGE = '#ffe3e8';
        const bz = (a, b, c, d, u) => { const v = 1 - u; return [v * v * v * a[0] + 3 * v * v * u * b[0] + 3 * v * u * u * c[0] + u * u * u * d[0], v * v * v * a[1] + 3 * v * v * u * b[1] + 3 * v * u * u * c[1] + u * u * u * d[1]]; };
        const bzd = (a, b, c, d, u) => { const v = 1 - u; return [3 * v * v * (b[0] - a[0]) + 6 * v * u * (c[0] - b[0]) + 3 * u * u * (d[0] - c[0]), 3 * v * v * (b[1] - a[1]) + 6 * v * u * (c[1] - b[1]) + 3 * u * u * (d[1] - c[1])]; };
        // blade control points: spine (outer, +y side) root -> tip, edge (concave underside) tip -> root
        const SP = [[1.6, J + 6], [-8, J + 18.5], [-29, J + 15], [-33, J - 9.5]];
        const ED = [[-33, J - 9.5], [-28, J + 3.6], [-13, J + 5.0], [-3.4, J - 3.2]];
        const sp = (u) => bz(SP[0], SP[1], SP[2], SP[3], u);
        const nrm = (u) => { const d = bzd(SP[0], SP[1], SP[2], SP[3], u), dl = Math.hypot(d[0], d[1]) || 1; let nx = -d[1] / dl, ny = d[0] / dl; if (ny < 0) { nx = -nx; ny = -ny; } return [nx, ny]; };
        // serrated back: slanted saw teeth (long ramp, sharp drop), biggest near the belly, smaller toward the tip
        const TEETH = [[0.15, 0.29, 3.6], [0.29, 0.43, 4.2], [0.43, 0.57, 4.2], [0.57, 0.70, 3.6], [0.70, 0.82, 3.0], [0.82, 0.92, 2.2]];
        const spinePts = () => {
          const pts = [sp(0)];
          for (let u = 0.02; u < 0.14; u += 0.04) pts.push(sp(u));
          TEETH.forEach(([u0, u1, h]) => {
            pts.push(sp(u0));
            const um = u0 + (u1 - u0) * 0.92, n = nrm(um), q = sp(um);
            const mid = sp((u0 + um) / 2), nm = nrm((u0 + um) / 2);
            pts.push([mid[0] + nm[0] * h * 0.28, mid[1] + nm[1] * h * 0.28]);
            pts.push([q[0] + n[0] * h, q[1] + n[1] * h]);
          });
          for (let u = 0.89; u <= 1.0001; u += 0.037) pts.push(sp(Math.min(u, 1)));
          return pts;
        };
        const SPT = spinePts();
        const bladeP = (c) => { c.moveTo(SPT[0][0], SPT[0][1]); for (let i = 1; i < SPT.length; i++) c.lineTo(SPT[i][0], SPT[i][1]); c.bezierCurveTo(ED[1][0], ED[1][1], ED[2][0], ED[2][1], ED[3][0], ED[3][1]); c.closePath(); };
        // lines along the blade between spine (f = 0) and edge (f = 1)
        const AC = (u, f) => { const a = sp(u), e = bz(ED[3], ED[2], ED[1], ED[0], u); return [a[0] + (e[0] - a[0]) * f, a[1] + (e[1] - a[1]) * f]; };
        const above = (f) => (c) => { c.moveTo(SP[0][0] + 3, SP[0][1] + 6); for (let i = 0; i <= 30; i++) { const m = AC(i / 30 * 0.985, f); c.lineTo(m[0], m[1]); } c.lineTo(-44, J - 16); c.lineTo(-44, J + 44); c.lineTo(SP[0][0] + 3, J + 44); c.closePath(); };
        const lineAt = (f, u0, u1) => { ctx.beginPath(); for (let i = 0; i <= 24; i++) { const m = AC(u0 + (u1 - u0) * i / 24, f); if (i === 0) ctx.moveTo(m[0], m[1]); else ctx.lineTo(m[0], m[1]); } ctx.stroke(); };

        // ---- aura + wisps (faint, no outline)
        glowAt(J - 2, 24, CR, gA * pulse, 0.9);
        glowAt(J + 2, 10, GM, gA * 0.6 * pulse, 1.4);
        {
          const wisp = (u, f, len, ph, wd) => {   // tapered flame wisp rising off the blade along the spine normal
            const p = AC(u, f), n = nrm(Math.min(u, 0.96)), k = 0.5 + 0.5 * Math.sin(t * 2.4 + ph), L2 = len * (0.7 + 0.5 * k), a = (0.13 + 0.17 * k) * Math.min(1, gA / 0.3 + 0.25);
            const bx = -n[1], by = n[0], w = Math.sin(t * 3 + ph) * 1.4;
            ctx.save(); ctx.fillStyle = rgba('#ff2a4a', a); ctx.beginPath(); ctx.moveTo(p[0] - bx * wd, p[1] - by * wd);
            ctx.quadraticCurveTo(p[0] + n[0] * L2 * 0.5 + w + bx * 2.4, p[1] + n[1] * L2 * 0.5 + w * 0.4 + by * 2.4, p[0] + n[0] * L2 + w * 1.6, p[1] + n[1] * L2);
            ctx.quadraticCurveTo(p[0] + n[0] * L2 * 0.45 - w + bx * 0.6, p[1] + n[1] * L2 * 0.45 + by * 0.6, p[0] + bx * wd, p[1] + by * wd); ctx.closePath(); ctx.fill();
            ctx.fillStyle = rgba('#ffd0d8', a * 0.6); ctx.beginPath(); ctx.moveTo(p[0] - bx * wd * 0.4, p[1] - by * wd * 0.4);
            ctx.quadraticCurveTo(p[0] + n[0] * L2 * 0.35, p[1] + n[1] * L2 * 0.35, p[0] + n[0] * L2 * 0.6 + w, p[1] + n[1] * L2 * 0.6); ctx.quadraticCurveTo(p[0] + n[0] * L2 * 0.3, p[1] + n[1] * L2 * 0.3, p[0] + bx * wd * 0.4, p[1] + by * wd * 0.4); ctx.closePath(); ctx.fill(); ctx.restore(); };
          wisp(0.3, -0.35, 7.5, 0.0, 1.5); wisp(0.5, -0.35, 8.5, 1.7, 1.7); wisp(0.68, -0.3, 7.0, 3.1, 1.4); wisp(0.84, -0.2, 5.5, 4.4, 1.1); wisp(0.97, 0.0, 5.0, 5.2, 1.0);
        }

        // ---- hanging chain + skull charm (swings from the collar, away from the blade) and a tattered ribbon
        {
          ctx.save();
          const sx = (ph) => Math.sin(t * 2.6 + ph);
          // ribbon: two torn crimson tails streaming from the collar, jagged ends
          const tail = (x0, y0, ln, wd, ph) => (c) => { const a = sx(ph) * 1.8;
            c.moveTo(x0 - wd, y0); c.quadraticCurveTo(x0 + 3 + a, y0 - ln * 0.35, x0 + 6 + a * 1.5, y0 - ln * 0.62);
            c.lineTo(x0 + 7.4 + a * 1.6, y0 - ln * 0.7); c.lineTo(x0 + 5.6 + a * 1.7, y0 - ln * 0.79); c.lineTo(x0 + 6.4 + a * 1.7, y0 - ln * 0.9); c.lineTo(x0 + 4.4 + a * 1.8, y0 - ln);
            c.quadraticCurveTo(x0 + 1.2 + a * 0.6, y0 - ln * 0.55, x0 + wd * 0.4, y0 + 0.2); c.closePath(); };
          shape(tail(2.2, J - 3.8, 19, 1.6, 0), CR, CRD, (c) => c.rect(-60, -100, 60 + 5, 200), 0.9);
          shape(tail(1.8, J - 4.6, 12.5, 1.3, 1.9), '#8e1230', null, null, 0.8);
          // chain: 7 links, alternating flat / edge-on, hanging from the collar's lower corner
          const cp = []; for (let i = 0; i <= 7; i++) { const u = i / 7; cp.push([3.6 + 3.2 * Math.sin(u * 2.4) + sx(0.8) * u * 1.4, J - 5.4 - u * 15.5]); }
          for (let i = 0; i < cp.length; i++) {
            const p = cp[i], q = cp[Math.min(i + 1, cp.length - 1)], ang = Math.atan2(q[1] - p[1], q[0] - p[0]);
            ctx.save(); ctx.translate(p[0], p[1]); ctx.rotate(ang);
            const rx = i % 2 ? 0.8 : 1.5; ink(0.95, INK); ctx.beginPath(); ell(ctx, 0, 0, rx, 0.85); ctx.stroke();
            ink(0.55, PEW); ctx.beginPath(); ell(ctx, 0, 0, rx, 0.85); ctx.stroke();
            ctx.restore();
          }
          // charm: a little pewter skull with crimson eye-glow
          const e = cp[cp.length - 1], ex = e[0] + 0.4, ey = e[1] - 2.0;
          shape((c) => { c.moveTo(ex - 1.1, ey - 3.8); c.lineTo(ex + 1.1, ey - 3.8); c.lineTo(ex + 1.0, ey - 2.2); c.lineTo(ex + 2.5, ey - 1.8); c.quadraticCurveTo(ex + 3.0, ey + 1.6, ex + 0.8, ey + 2.6); c.lineTo(ex + 0.9, ey + 3.8); c.lineTo(ex - 0.9, ey + 3.8); c.lineTo(ex - 0.8, ey + 2.6); c.quadraticCurveTo(ex - 3.0, ey + 1.6, ex - 2.5, ey - 1.8); c.lineTo(ex - 1.0, ey - 2.2); c.closePath(); }, PEWH, PEW, (c) => c.rect(ex + 0.6, -100, 20, 200), 0.9);
          dot(ex - 1.0, ey - 0.2, 0.75, BLKD); dot(ex + 1.0, ey - 0.2, 0.75, BLKD); dot(ex - 1.0, ey - 0.2, 0.32, GM); dot(ex + 1.0, ey - 0.2, 0.32, GM);
          ctx.restore();
        }

        // ---- shaft: black / deep-purple, pewter bands, wrapped grip
        shape(rrect(-1.35, -9.5, 2.7, J + 11, 1.1), BLK, BLKD, rightOf(0.25), W);
        line([-0.55, -6, -0.55, J - 4], 0.5, PUR);
        // grip wrap (crimson cord, diagonal) around the hand
        ctx.save(); ctx.beginPath(); ctx.rect(-1.35, -4.4, 2.7, 9.2); ctx.clip();
        shape(rrect(-1.35, -4.4, 2.7, 9.2, 0.5), '#3a0f1c', null, null, 0);
        for (let y = -6.5; y < 5; y += 1.7) line([-2, y, 2, y + 1.9], 0.75, '#c01030');
        ctx.restore();
        ink(W); ctx.beginPath(); ctx.rect(-1.35, -4.4, 2.7, 9.2); ctx.stroke();
        // pewter bands (ring bands with a dark inlay line)
        const band = (y, h, wd) => { shape(rrect(-(wd || 2.1), y, (wd || 2.1) * 2, h, 0.6), PEW, PEWD, rightOf(0.3), 0.95); };
        band(5.6, 1.7); band(11.6, 1.2); band(17.4, 2.2, 2.3); band(J - 7.4, 1.4);
        line([-1.6, 18.5, 1.6, 18.5], 0.35, BLKD);
        // spiked pommel: pewter cap + a long down-pointing spike
        shape((c) => { c.moveTo(-2.1, -8.2); c.lineTo(2.1, -8.2); c.lineTo(1.6, -10.6); c.lineTo(0, -11.6); c.lineTo(-1.6, -10.6); c.closePath(); }, PEW, PEWD, rightOf(0.3), 0.95);
        shape((c) => { c.moveTo(-1.1, -10.9); c.lineTo(1.1, -10.9); c.lineTo(0, -17.2); c.closePath(); }, PEW, PEWD, rightOf(0.1), 0.95);
        shape((c) => { c.moveTo(-2.1, -8.6); c.lineTo(-4.6, -10.2); c.lineTo(-2.0, -10.0); c.closePath(); }, PEWD, null, null, 0.8);
        shape((c) => { c.moveTo(2.1, -8.6); c.lineTo(4.6, -10.2); c.lineTo(2.0, -10.0); c.closePath(); }, PEWD, null, null, 0.8);

        // ---- winged head, +x side (behind the collar): three fanned feather blades
        const feather = (x0, y0, c1x, c1y, tx, ty, c2x, c2y, fill, sh) => shape((c) => { c.moveTo(x0, y0); c.quadraticCurveTo(c1x, c1y, tx, ty); c.quadraticCurveTo(c2x, c2y, x0, y0 - 3.2); c.closePath(); }, fill, sh, rightOf(2.6), 0.95);
        feather(1.4, J + 2.4, 5.5, J + 9.5, 11.5, J + 12.6, 6.2, J + 5.2, PEW, PEWD);
        feather(1.4, J + 1.0, 7.5, J + 5.5, 14.2, J + 5.2, 8.2, J + 1.2, PEW, PEWD);
        feather(1.4, J - 0.2, 6.5, J + 0.4, 12.2, J - 3.4, 6.8, J - 2.4, PEWD, '#575d72');
        line([2.8, J + 3.8, 9.6, J + 10.6], 0.4, BLKD); line([3.4, J + 1.6, 11.6, J + 4.6], 0.4, BLKD);

        // ---- blade: crimson edge -> deeper crimson -> near-black spine (flat bands), then lit details
        shape(bladeP, CR, CRN, above(0.6), W);
        ctx.save(); ctx.beginPath(); bladeP(ctx); ctx.clip();
        ctx.beginPath(); above(0.30)(ctx); ctx.fillStyle = '#7e0c22'; ctx.fill();
        ctx.beginPath(); above(0.62)(ctx); ctx.fillStyle = CRN; ctx.fill();
        ctx.beginPath(); ctx.moveTo(-1, J + 9); ctx.lineTo(-10, J + 9); ctx.lineTo(-10, J - 7); ctx.lineTo(-1, J - 7); ctx.closePath(); ctx.fillStyle = rgba('#1a030a', 0.55); ctx.fill();   // deep root shade
        ink(0.5, rgba('#ff5a76', 0.85)); lineAt(0.36, 0.1, 0.9);                                  // lit fuller groove
        ink(0.4, rgba('#ff2a4a', 0.55)); lineAt(0.5, 0.08, 0.86);
        // spine-side rim light along the teeth
        ink(0.5, rgba('#b02040', 0.9)); ctx.beginPath(); SPT.forEach((p, i) => { if (i === 0) ctx.moveTo(p[0], p[1]); else ctx.lineTo(p[0], p[1]); }); ctx.stroke();
        ctx.restore();
        // gothic cross filigree: flared pewter cross on the belly + a pair of thin tendrils
        {
          const c0 = AC(0.34, 0.36), fx = c0[0], fy = c0[1];
          ctx.save(); ctx.lineCap = 'butt'; ctx.lineJoin = 'miter';
          const cross = (c) => { const a = 0.55, b = 1.55, e = 1.0; c.moveTo(-a, -b - 0.2); c.lineTo(a, -b - 0.2); c.lineTo(a, -a); c.lineTo(b, -a); c.lineTo(b + 0.2, -e - 0.2); c.lineTo(b + 0.2, e + 0.2); c.lineTo(b, a); c.lineTo(a, a); c.lineTo(a, b * 1.9); c.lineTo(-a, b * 1.9); c.lineTo(-a, a); c.lineTo(-b, a); c.lineTo(-b - 0.2, e + 0.2); c.lineTo(-b - 0.2, -e - 0.2); c.lineTo(-b, -a); c.lineTo(-a, -a); c.closePath(); };
          ctx.translate(fx, fy); ctx.rotate(0.12);
          ctx.beginPath(); cross(ctx); ctx.fillStyle = PEW; ctx.fill(); ink(0.35, INK); ctx.stroke();
          ctx.restore();
          ctx.save(); ctx.lineCap = 'round'; ink(0.4, rgba(PEW, 0.9));
          ctx.beginPath(); ctx.moveTo(fx + 2.8, fy + 0.4); ctx.bezierCurveTo(fx + 5.4, fy - 1.4, fx + 6.8, fy + 1.6, fx + 8.8, fy + 0.2); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(fx - 2.8, fy + 0.4); ctx.bezierCurveTo(fx - 5.4, fy + 2.2, fx - 7.0, fy - 0.6, fx - 9.2, fy + 0.8); ctx.stroke();
          ctx.restore();
        }
        // pewter blade mount hugging the root: scalloped plate with two rivets
        shape((c) => { c.moveTo(-1.6, J + 6.2); c.lineTo(-4.6, J + 6.8); c.quadraticCurveTo(-7.0, J + 3.2, -6.6, J + 0.2); c.quadraticCurveTo(-6.0, J - 3.0, -3.6, J - 5.0); c.lineTo(-1.6, J - 4.0); c.closePath(); }, PEW, PEWD, (c) => c.rect(-60, J + 2.4, 120, 60), 0.95);
        dot(-4.2, J + 1.2, 0.6, BLKD); line([-5.6, J + 4.6, -3.2, J + 5.4], 0.35, PEWD);
        // bright thin edge highlight along the concave cutting edge + a hot glint at the tip
        ink(0.8, EDGE); ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(ED[0][0] + 0.6, ED[0][1] + 2.0); ctx.bezierCurveTo(ED[1][0] + 0.3, ED[1][1] - 0.4, ED[2][0], ED[2][1] - 0.6, ED[3][0] + 1.2, ED[3][1] + 0.8); ctx.stroke();
        ink(0.4, '#ffffff'); ctx.beginPath(); ctx.moveTo(-20.6, J + 1.6); ctx.bezierCurveTo(-23.5, J + 1.6, -27, J - 0.4, -29.4, J - 5.2); ctx.stroke();
        { const g = 0.85 + 0.15 * Math.sin(t * 5); ctx.save(); ctx.globalAlpha = 0.9; ctx.fillStyle = '#fff'; ctx.beginPath();
          const gx = -30.8, gy = J - 7.4; ctx.moveTo(gx, gy - 1.8 * g); ctx.lineTo(gx + 0.5, gy - 0.5); ctx.lineTo(gx + 1.8 * g, gy); ctx.lineTo(gx + 0.5, gy + 0.5); ctx.lineTo(gx, gy + 1.8 * g); ctx.lineTo(gx - 0.5, gy + 0.5); ctx.lineTo(gx - 1.8 * g, gy); ctx.lineTo(gx - 0.5, gy - 0.5); ctx.closePath(); ctx.fill(); ctx.restore(); }
        // sheen on the spine side
        

        // ---- head: pewter collar with a lancet-arch gem window + gothic cross, spear finial, side spikes
        shape((c) => { c.moveTo(-1.0, J + 3.6); c.lineTo(1.0, J + 3.6); c.lineTo(0.5, J + 10.4); c.lineTo(0, J + 12.8); c.lineTo(-0.5, J + 10.4); c.closePath(); }, PEW, PEWD, rightOf(0), 0.95);   // finial
        shape((c) => { c.moveTo(-3.2, J - 4.2); c.lineTo(3.2, J - 4.2); c.lineTo(3.6, J + 0.6); c.lineTo(2.6, J + 3.8); c.lineTo(-2.6, J + 3.8); c.lineTo(-3.6, J + 0.6); c.closePath(); }, PEW, PEWD, (c) => c.rect(0.4, -100, 60, 200), W);
        shape((c) => { c.moveTo(-3.0, J - 4.0); c.lineTo(0, J - 8.4); c.lineTo(3.0, J - 4.0); c.closePath(); }, PEWD, null, null, 0.9);   // down-pointing prow
        shape((c) => { c.moveTo(-3.4, J + 1.4); c.lineTo(-6.4, J + 2.2); c.lineTo(-3.4, J + 3.4); c.closePath(); }, PEWD, null, null, 0.8);   // little thorn toward the blade
        // lancet-arch window with the gem
        shape((c) => { c.moveTo(-1.5, J - 2.8); c.lineTo(-1.5, J + 0.6); c.quadraticCurveTo(-1.4, J + 2.4, 0, J + 3.2); c.quadraticCurveTo(1.4, J + 2.4, 1.5, J + 0.6); c.lineTo(1.5, J - 2.8); c.closePath(); }, '#2a0a14', null, null, 0.8);
        glowAt(J + 0.2, 6, GM, 0.5 * pulse, 1);
        shape((c) => { c.moveTo(0, J - 2.4); c.lineTo(1.1, J - 0.4); c.lineTo(0, J + 2.2); c.lineTo(-1.1, J - 0.4); c.closePath(); }, GM, '#c01030', rightOf(0), 0.7);
        dot(-0.3, J - 0.6, 0.38, GMH);
        // gothic cross filigree above the window
        ink(0.55, INK); ctx.beginPath(); ctx.moveTo(0, J + 4.0); ctx.lineTo(0, J + 6.6); ctx.moveTo(-1.0, J + 5.6); ctx.lineTo(1.0, J + 5.6); ctx.stroke();
        // spikes on the collar flanks
        shape((c) => { c.moveTo(-3.2, J - 3.6); c.lineTo(-5.4, J - 7.4); c.lineTo(-1.8, J - 5.2); c.closePath(); }, PEWD, null, null, 0.8);
        shape((c) => { c.moveTo(3.2, J - 3.6); c.lineTo(5.4, J - 7.4); c.lineTo(1.8, J - 5.2); c.closePath(); }, PEWD, null, null, 0.8);
        ctx.restore();
        return;
      }
      if (CLS === 'Warrior' && s > 0) {
        const L = WEAPON_TIPS.Warrior[ti], m = (3 + L) / 2;
        glowAt(m, L / 2 + 3, gCol, gA, 0.55);
        if (ti === 0) shape(rrect(-1.8, 2.6, 3.6, L - 2.6, 1.8), V.main, V.shade, rightOf(0.2), W);
        else if (ti === 1) shape((c) => { c.moveTo(-1.8, 3); c.lineTo(-1.6, L - 3.2); c.lineTo(0.3, L); c.lineTo(1.7, L - 3.2); c.lineTo(1.8, 3); c.closePath(); }, V.main, V.shade, rightOf(0.2), W);
        else if (ti === 2) { shape((c) => { c.moveTo(-1.6, 3); c.quadraticCurveTo(-2.6, m, 1.2, L); c.quadraticCurveTo(2.6, m, 1.6, 3); c.closePath(); }, V.main, V.shade, rightOf(0.2), W);
          line([0.0, 5, 0.1, L - 6], 0.6, V.shade); }
        else shape((c) => { c.moveTo(-1.9, 3); c.lineTo(-2.8, L * 0.45); c.lineTo(-0.2, L); c.lineTo(2.8, L * 0.45); c.lineTo(1.9, 3); c.closePath(); }, E ? mix(V.main, E, 0.25) : V.main, E ? mix(V.shade, E, 0.3) : V.shade, rightOf(0.2), W);
        if (ti === 3) line([0, 4.5, 0, L - 3.5], 0.6, E ? mix(V.shade, E, 0.6) : V.shade);
        if (E && ti >= 1) { ink(0.8, E); ctx.beginPath(); if (ti === 2) { ctx.moveTo(1.3, 4); ctx.quadraticCurveTo(2.1, m, 1.0, L - 1.6); } else { ctx.moveTo(1.5, 4); ctx.lineTo(ti === 3 ? 2.4 : 1.5, L * (ti === 3 ? 0.45 : 0.8)); } ctx.stroke(); }
        shape(rrect(-1.1, -4.6, 2.2, 6.4, 0.6), V.grip, null, null, W);
        if (ti === 0) shape(rrect(-2.6, 1.0, 5.2, 2.0, 0.9), V.trim, null, null, W);
        else if (ti === 1) shape(rrect(-3.6, 1.0, 7.2, 2.2, 0.8), V.trim, null, null, W);
        else if (ti === 2) shape((c) => ell(c, 0, 2.2, 3.4, 1.3), V.trim, null, null, W);
        else { shape((c) => { c.moveTo(-4.4, 1.8); c.lineTo(0, 0.1); c.lineTo(4.4, 1.8); c.lineTo(0, 3.5); c.closePath(); }, V.trim, null, null, W); dot(0, 1.8, 0.9, gem, 1); }
        if (ti >= 2) shape((c) => ell(c, 0, -4.9, 1.3, 1.3), gem || V.trim, null, null, 0.9);
      } else if (CLS === 'Mage' && s > 0) {
        const Hc = WEAPON_HEAD.Mage[ti];
        glowAt(Hc, 12, gCol, gA, 0.8);
        const shaftC = ['#8a5a2c', '#6b5a4a', '#5a6a90', '#8a3a44'][ti], shaftD = ['#6a4220', '#4a3c30', '#3c4a6a', '#5e2630'][ti];
        shape(rrect(-1.1, -8, 2.2, Hc + 5, 1), shaftC, shaftD, rightOf(0.2), W);
        if (ti === 1) shape(rrect(-1.7, Hc - 7, 3.4, 2.2, 0.6), V.trim, null, null, 0.9);
        if (ti === 0) {
          shape((c) => ell(c, 0, Hc, 2.5, 3.1), '#7fcf6a', '#58a84a', rightOf(0.4), W);
          shape((c) => { c.moveTo(0.4, Hc - 1.4); c.quadraticCurveTo(5.4, Hc - 3.4, 4.6, Hc + 1.2); c.quadraticCurveTo(2.8, Hc, 0.4, Hc - 1.4); c.closePath(); }, '#a5e08a', null, null, 0.9);
          dot(-0.8, Hc + 0.4, 0.7, '#ffffff');
        } else if (ti === 1 || ti === 2) {
          shape((c) => { c.moveTo(-3.8, Hc + 2.0); c.quadraticCurveTo(0, Hc - 5.4, 3.8, Hc + 2.0); c.quadraticCurveTo(0, Hc - 2.2, -3.8, Hc + 2.0); c.closePath(); }, V.trim, null, null, W);
          const oc2 = ti === 1 ? '#9aa3b2' : (E ? mix('#bfd4ff', E, 0.7) : '#bfd4ff');
          shape((c) => ell(c, 0, Hc + 0.2, 2.9, 2.9), oc2, shade(oc2, -0.18), rightOf(0.8), W);
          dot(-0.9, Hc - 0.6, 0.8, '#ffffff');
        } else {
          shape((c) => { c.moveTo(0, Hc + 5.6); c.lineTo(3.4, Hc + 0.4); c.lineTo(0, Hc - 4.2); c.lineTo(-3.4, Hc + 0.4); c.closePath(); }, E ? mix(V.main, E, 0.35) : V.main, E ? mix(V.shade, E, 0.4) : V.shade, rightOf(0.2), W);
          line([0, Hc - 3.4, 0, Hc + 4.6], 0.5, V.shade);
          shape((c) => { c.moveTo(-4.4, Hc - 2.6); c.quadraticCurveTo(0, Hc - 5.8, 4.4, Hc - 2.6); c.lineTo(3.0, Hc - 4.6); c.quadraticCurveTo(0, Hc - 6.4, -3.0, Hc - 4.6); c.closePath(); }, V.trim, null, null, 0.9);
          dot(-1.0, Hc + 1.2, 0.7, '#ffffff');
        }
      } else if (CLS === 'Thief') {
        const L = WEAPON_HEAD.Thief[ti], m = (3 + L) / 2;
        glowAt(m, L / 2 + 3, gCol, gA, 0.6);
        if (ti === 0) shape(rrect(-1.6, 2.4, 3.2, L - 2.4, 1.6), V.main, V.shade, rightOf(0.2), W);
        else if (ti === 1) shape((c) => { c.moveTo(-1.8, 3); c.lineTo(-1.5, L - 2.6); c.lineTo(0.2, L); c.lineTo(1.7, L - 2.6); c.lineTo(1.8, 3); c.closePath(); }, V.main, V.shade, rightOf(0.2), W);
        else if (ti === 2) shape((c) => { c.moveTo(-1.8, 3); c.quadraticCurveTo(-2.6, m, 1.4, L); c.quadraticCurveTo(2.6, m - 1, 1.8, 3); c.closePath(); }, V.main, V.shade, rightOf(0.6), W);
        else shape((c) => { c.moveTo(-1.8, 3); c.lineTo(-2.6, L * 0.5); c.lineTo(1.2, L); c.lineTo(2.6, L * 0.5); c.lineTo(1.8, 3); c.closePath(); }, E ? mix(V.main, E, 0.25) : V.main, E ? mix(V.shade, E, 0.3) : V.shade, rightOf(0.4), W);
        if (E && ti >= 1) { ink(0.8, E); ctx.beginPath(); ctx.moveTo(1.5, 4); ctx.lineTo(1.7, L * (ti === 3 ? 0.5 : 0.7)); ctx.stroke(); }
        shape(rrect(-1.0, -3.2, 2.0, 5.0, 0.6), V.grip, null, null, W);
        if (ti === 3) { shape((c) => { c.moveTo(-3.6, 2.3); c.lineTo(0, 0.6); c.lineTo(3.6, 2.3); c.lineTo(0, 3.6); c.closePath(); }, V.trim, null, null, W); dot(0, 2.3, 0.8, gem, 1); }
        else shape(rrect(-2.8, 1.4, 5.6, 1.8, 0.8), ti === 2 ? V.trim : (ti === 1 ? V.trim : V.trim), null, null, W);
      } else if (CLS === 'Archer' && s > 0) {
        const h = WEAPON_HEAD.Archer[ti], k = [0.86, 0.93, 1, 1.12][ti];
        glowAt(0, h + 2, gCol, gA, 0.8);
        let pu = 0, pv = 0;
        if (pull > 0.02) { const f = handAbs(1, armFront), b = handAbs(-1, armBack), dx = b[0] - f[0], dy = b[1] - f[1], c = Math.cos(wA), sn = Math.sin(wA); pu = dx * c - dy * sn; pv = dx * sn + dy * c; }
        const limb = ['#b98a52', '#7d8794', '#5f7fa8', '#f2c14e'][ti];
        const bow = (c) => { c.moveTo(0, -h); c.quadraticCurveTo(7 * k, 0, 0, h); };
        ink(3.4); ctx.beginPath(); bow(ctx); ctx.stroke();
        ink(1.8, limb); ctx.beginPath(); bow(ctx); ctx.stroke();
        if (ti >= 1) for (const e of [-1, 1]) {   // recurve hooks at the limb tips
          ink(3.0); ctx.beginPath(); ctx.moveTo(0, e * h); ctx.lineTo(-1.6, e * (h + 1.4)); ctx.stroke();
          ink(1.4, ti === 3 ? '#8fe0ff' : (E || limb)); ctx.beginPath(); ctx.moveTo(0, e * h); ctx.lineTo(-1.6, e * (h + 1.4)); ctx.stroke();
        }
        if (ti === 0) { shape(rrect(2.3, -2.4, 2.2, 4.8, 0.6), V.grip, null, null, 0.9); }
        else if (ti === 1) shape(rrect(2.4, -2.6, 2.4, 5.2, 0.6), V.trim, null, null, 0.9);
        else if (ti === 2) { shape(rrect(2.2, -3.4, 2.8, 6.8, 1), '#e4ebf3', '#bac6d4', rightOf(3.6), 0.9); dot(3.6, 0, 0.8, gem, 1); }
        else { shape((c) => { c.moveTo(2.2, 0); c.lineTo(3.8, -3.4); c.lineTo(5.4, 0); c.lineTo(3.8, 3.4); c.closePath(); }, '#c4efff', '#8fd0ee', rightOf(3.8), 0.9); dot(3.8, 0, 0.8, gem, 1); }
        ink(0.7, '#fff6e0'); ctx.beginPath(); ctx.moveTo(0, -h); if (pull > 0.02) ctx.lineTo(pu * pull, pv * pull); ctx.lineTo(0, h); ctx.stroke();
        if (arrowOn) {
          const tx = 8, ax = tx - pu, ay = -pv, al = Math.hypot(ax, ay) || 1, ux = ax / al, uy = ay / al;
          ink(2.2); ctx.beginPath(); ctx.moveTo(tx - ux * 18, -uy * 18); ctx.lineTo(tx, 0); ctx.stroke();
          ink(0.9, '#f4e6c8'); ctx.beginPath(); ctx.moveTo(tx - ux * 18, -uy * 18); ctx.lineTo(tx, 0); ctx.stroke();
        }
      }
    };
    // class weapons in the flat style, hand-local frame: +y = along the weapon (0 rad = pointing down)
    const drawWeapon = (s) => {
      if (WPN) { drawWeaponLook(s); return; }
      const W = LW;
      if (CLS === 'Warrior' && s > 0) {   // katana
        shape((c) => { c.moveTo(-1.6, 3); c.quadraticCurveTo(-2.6, 13, 1.2, 24); c.quadraticCurveTo(2.6, 13, 1.6, 3); c.closePath(); }, '#dfe6ee', '#b9c3cf', rightOf(0.2), W);
        shape(rrect(-1.1, -4.6, 2.2, 6.4, 0.6), '#2b2430', null, null, W);
        shape((c) => ell(c, 0, 2.2, 3.2, 1.2), '#3a3040', null, null, W);
      } else if (CLS === 'Mage' && s > 0) {   // staff with orb
        shape(rrect(-1.1, -8, 2.2, 26, 1), '#8a5a2c', '#6a4220', rightOf(0.2), W);
        shape((c) => ell(c, 0, 21, 3.4, 3.4), '#d3b3ff', '#a98ae0', rightOf(1), W);
        dot(-1.0, 20, 0.9, '#ffffff');
      } else if (CLS === 'Thief') {   // curved dagger (both hands)
        shape((c) => { c.moveTo(-1.8, 3); c.quadraticCurveTo(-2.6, 8.4, 1.4, 12.4); c.quadraticCurveTo(2.6, 7.6, 1.8, 3); c.closePath(); }, '#f2f4ff', '#c9cce0', rightOf(0.6), W);
        shape(rrect(-1.0, -3.2, 2.0, 5.0, 0.6), '#3a2a4a', null, null, W);
        shape(rrect(-2.8, 1.4, 5.6, 1.8, 0.8), '#ff9fd0', null, null, W);
      } else if (CLS === 'Archer' && s > 0) {   // bow
        let pu = 0, pv = 0;
        if (pull > 0.02) { const f = handAbs(1, armFront), b = handAbs(-1, armBack), dx = b[0] - f[0], dy = b[1] - f[1], c = Math.cos(wA), sn = Math.sin(wA); pu = dx * c - dy * sn; pv = dx * sn + dy * c; }
        const bow = (c) => { c.moveTo(0, -11); c.quadraticCurveTo(7, 0, 0, 11); };
        ink(3.4); ctx.beginPath(); bow(ctx); ctx.stroke();
        ink(1.8, '#a86a36'); ctx.beginPath(); bow(ctx); ctx.stroke();
        ink(0.7, '#fff6e0'); ctx.beginPath(); ctx.moveTo(0, -11); if (pull > 0.02) ctx.lineTo(pu * pull, pv * pull); ctx.lineTo(0, 11); ctx.stroke();
        if (arrowOn) {
          const tx = 8, ax = tx - pu, ay = -pv, al = Math.hypot(ax, ay) || 1, ux = ax / al, uy = ay / al;
          ink(2.2); ctx.beginPath(); ctx.moveTo(tx - ux * 18, -uy * 18); ctx.lineTo(tx, 0); ctx.stroke();
          ink(0.9, '#f4e6c8'); ctx.beginPath(); ctx.moveTo(tx - ux * 18, -uy * 18); ctx.lineTo(tx, 0); ctx.stroke();
        }
      }
    };
    drawArm(-1, armBack, CLS === 'Thief' ? wB : null);   // back arm (behind the body)

    // ================= TORSO / OUTFITS =================
    const giC = (O === 'robe' || O === 'blouse') ? '#fbfcfe' : oc, giD = shade(giC, -0.13);
    const hakC = (O === 'robe') ? oc : (O === 'tunic' ? mix('#2e2e35', oc, 0.0) : mix('#34343c', oc, 0.35));
    const beltC = (O === 'tunic') ? '#e0342b' : ocD;
    // baggy hakama: wide, rounded bottom, small centre notch
    const hakamaShape = (col) => {
      shape((c) => {
        c.moveTo(-7.2, WA - 0.6); c.lineTo(7.2, WA - 0.6);
        c.bezierCurveTo(11.8, WA + 1.5, 13.6, -10.0, 12.8, -7.0);
        c.quadraticCurveTo(7, -5.8, 1.4, -6.4); c.lineTo(0, -8.6); c.lineTo(-1.4, -6.4);
        c.quadraticCurveTo(-7, -5.8, -12.8, -7.0);
        c.bezierCurveTo(-13.6, -10.0, -11.8, WA + 1.5, -7.2, WA - 0.6); c.closePath();
      }, col, shade(col, -0.25), rightOf(5));
      if (hi) { curve(-6.5, WA + 3, -8, -6.6, -8.6, -6.2, IW, shade(col, -0.45)); curve(6.5, WA + 3, 8, -6.6, 8.6, -6.2, IW, shade(col, -0.45)); }
    };
    const giTop = (fill, shd) => shape((c) => { c.moveTo(-sw, T); c.lineTo(sw, T); c.lineTo(sw - 0.4, WA + 0.6); c.lineTo(-sw + 0.4, WA + 0.6); c.closePath(); }, fill, shd, rightOf(4.6));
    // crossed gi collar: left lapel under, right lapel over, down to the belt
    const collar = (col) => {
      const cd = shade(col, -0.16);
      shape((c) => { c.moveTo(-5.2, T - 0.4); c.lineTo(-2.2, T - 0.4); c.lineTo(3.6, WA + 0.4); c.lineTo(1.0, WA + 0.4); c.closePath(); }, cd, null, null, IW + 0.15);
      shape((c) => { c.moveTo(5.2, T - 0.4); c.lineTo(2.2, T - 0.4); c.lineTo(-3.6, WA + 0.4); c.lineTo(-1.0, WA + 0.4); c.closePath(); }, col, null, null, IW + 0.15);
    };
    // bold belt with a bow knot (two loops) and two hanging ends
    const belt = (col) => {
      const bd = shade(col, -0.25);
      shape(rrect(-8.0, WA - 1.4, 16.0, 2.8, 0.9), col, bd, below(WA + 0.6));
      // hanging ends
      shape((c) => { c.moveTo(-1.4, WA + 1.0); c.quadraticCurveTo(-3.0, WA + 4.0, -4.4, WA + 7.2); c.lineTo(-1.8, WA + 6.8); c.quadraticCurveTo(-0.8, WA + 4.0, 0.0, WA + 1.2); c.closePath(); }, col, null, null, IW + 0.1);
      shape((c) => { c.moveTo(1.4, WA + 1.0); c.quadraticCurveTo(2.4, WA + 4.2, 4.2, WA + 6.8); c.lineTo(1.8, WA + 7.2); c.quadraticCurveTo(0.6, WA + 4.2, -0.2, WA + 1.2); c.closePath(); }, col, null, null, IW + 0.1);
      // bow loops
      shape((c) => { c.moveTo(-0.7, WA - 0.2); c.bezierCurveTo(-1.8, WA - 3.4, -4.8, WA - 3.2, -4.4, WA - 1.2); c.bezierCurveTo(-4.1, WA + 0.4, -2.0, WA + 0.6, -0.7, WA - 0.2); c.closePath(); }, col, bd, null, IW + 0.15);
      shape((c) => { c.moveTo(0.7, WA - 0.2); c.bezierCurveTo(1.8, WA - 3.4, 4.8, WA - 3.2, 4.4, WA - 1.2); c.bezierCurveTo(4.1, WA + 0.4, 2.0, WA + 0.6, 0.7, WA - 0.2); c.closePath(); }, col, bd, null, IW + 0.15);
      shape((c) => ell(c, 0, WA - 0.1, 1.3, 1.3), col, null, null, IW + 0.15);
    };
    switch (O) {
      case 'tunic':   // white gi, red belt, dark hakama
        lowerPart(() => hakamaShape(hakC)); giTop('#fbfcfe', '#e3e8ef'); collar('#fbfcfe'); belt('#e0342b'); break;
      case 'vest':    // coloured gi, darker belt, dark hakama
        lowerPart(() => hakamaShape(hakC)); giTop(oc, ocD); collar(ocL); belt(beltC); break;
      case 'cloak':   // coloured gi + cape behind
        lowerPart(() => hakamaShape(hakC)); giTop(oc, ocD); collar(ocL); belt(beltC); break;
      case 'robe':    // white gi, coloured hakama
        lowerPart(() => hakamaShape(hakC)); giTop('#fbfcfe', '#e3e8ef'); collar('#fbfcfe'); belt(oc); break;
      case 'dress':   // gi top + flared skirt
        lowerPart(() => shape((c) => { c.moveTo(-6.6, WA); c.lineTo(6.6, WA); c.bezierCurveTo(9.5, WA + 2, 10.8, -8, 10.2, -6.2); c.quadraticCurveTo(0, -4.8, -10.2, -6.2); c.bezierCurveTo(-10.8, -8, -9.5, WA + 2, -6.6, WA); c.closePath(); }, oc, ocD, rightOf(3.6)));
        if (hi) lowerPart(() => { curve(-3, WA + 2, -4.4, -6.4, -4.8, -5.8, IW, shade(oc, -0.4)); curve(3, WA + 2, 4.4, -6.4, 4.8, -5.8, IW, shade(oc, -0.4)); });
        giTop(ocL, oc); collar('#fbfcfe'); belt('#fbfcfe'); break;
      case 'blouse':  // white gi + coloured pleated skirt
        lowerPart(() => shape((c) => { c.moveTo(-6.8, WA); c.lineTo(6.8, WA); c.lineTo(9.8, -7.6); c.lineTo(-9.8, -7.6); c.closePath(); }, oc, ocD, rightOf(3.4)));
        if (hi) lowerPart(() => { for (const px of [-5.6, -1.9, 1.9, 5.6]) line([px * 0.7, WA + 1.6, px, -7.6], IW, shade(oc, -0.4)); });
        giTop('#fbfcfe', '#e3e8ef'); collar(oc); belt(oc); break;
    }
    // gold piping and a small clasp so every outfit keeps its own colour and gains the ornate trim
    curve(-sw + 1.4, T - 1.6, 0, T - 3.4, sw - 1.4, T - 1.6, 0.7, GOLD);
    curve(-6.2, WA + 0.2, 0, WA + 1.6, 6.2, WA + 0.2, 0.65, GOLD_D);
    shape((c) => ell(c, 0, WA - 0.2, 1.5, 1.15), GOLD, GOLD_D, below(WA + 0.2), IW);
    if (CLS === 'Warrior') {
      shape((c) => { c.moveTo(-3.2, T + 1.2); c.lineTo(0, T + 4.4); c.lineTo(3.2, T + 1.2); c.lineTo(0, WA - 1.2); c.closePath(); }, GOLD, GOLD_D, rightOf(0.4), IW);
    } else if (CLS === 'Mage') {
      for (const sx of [-3.2, 2.4]) dot(sx, T + 4.2, 0.7, GOLD);
    } else if (CLS === 'Archer') {
      curve(-5.4, WA - 0.4, 0, WA - 1.8, 5.4, WA - 0.4, 0.7, GOLD);
    }
    if (CLS === 'Thief') shape((c) => ell(c, 0, T + 0.6, 6.6, 2.0), '#ff5fa8', '#d03a86', below(T + 1.2));
    drawArm(1, armFront, CLS ? wA : null);    // front arm (over the body)
    if (CLS === 'Warrior') {   // small gold pauldron on the front shoulder
      ctx.save();
      { const [px, py] = pivotOf(1); ctx.translate(px, py); ctx.rotate(-armFront); ctx.translate(-px, -py); }
      shape((c) => { c.moveTo(sw - 2.6, T - 1.4); c.quadraticCurveTo(sw + 2.6, T - 2.2, (sw + 4.2), T + 2.2); c.quadraticCurveTo(sw + 1.2, T + 3.4, sw - 2.2, T + 2.6); c.closePath(); }, '#f2c14e', '#c9962f', below(T + 1.4));
      ctx.restore();
    }

    // ================= HEAD =================
    const paintHead = () => {
      // ears: small, with a simple inner curl (drawn before the face so only the outer part shows)
      for (const s of [-1, 1]) {
        shape((c) => ell(c, s * 11.9, hy + 2.2, 2.2, 2.6), SK, skD, s > 0 ? rightOf(12.6) : null);
        curve(s * 12.2, hy + 0.8, s * 13.2, hy + 1.8, s * 12.0, hy + 3.2, IW, INK);
      }
      // face: big round head
      const face = (c) => ell(c, 0, hy, HR, HR);
      shape(face, SK, skD, (c) => { c.moveTo(7.6, hy - 14); c.quadraticCurveTo(9.6, hy, 7.2, hy + 14); c.lineTo(20, hy + 14); c.lineTo(20, hy - 14); c.closePath(); });

      // ---- eyes: big anime irises, two shines, thick upper lid. Style changes the shape. ----
      const ES = EYE_STYLES[L.eyeStyle] || EYE_STYLES.round;
      const E = L.eyes;
      const ey = hy + 1.2, exo = 4.8;
      const eyeW = ES.r * 1.85, eyeH = ES.r * (L.eyeStyle === 'sleepy' ? 0.85 : L.eyeStyle === 'sharp' || L.eyeStyle === 'fierce' ? 1.15 : 1.45);
      for (const s of [-1, 1]) {
        const ex = s * exo;
        const X = (u) => ex + s * u;
        if (eyeState === 'hurt') {
          ink(LW * 0.95); ctx.beginPath();
          ctx.moveTo(X(-2.6), ey - 2.2); ctx.lineTo(X(1.8), ey); ctx.lineTo(X(-2.6), ey + 2.2);
          ctx.stroke();
          continue;
        }
        if (eyeState === 'dizzy') {
          ink(LW * 0.8); ctx.beginPath(); ell(ctx, ex, ey, 2.6, 2.6); ctx.stroke();
          ctx.beginPath(); ell(ctx, ex, ey, 1.1, 1.1); ctx.stroke();
          continue;
        }
        if (blink >= 0.95) {
          curve(X(-eyeW), ey + 0.2, ex, ey + 1.4, X(eyeW), ey + 0.2, LW * 1.05);
          continue;
        }
        ctx.save();
        if (blink > 0) { const k = 1 - blink, ty = ey + eyeH; ctx.translate(0, ty); ctx.scale(1, k); ctx.translate(0, -ty); }
        ctx.beginPath();
        ctx.moveTo(X(-eyeW), ey);
        ctx.quadraticCurveTo(ex, ey - eyeH, X(eyeW), ey);
        ctx.quadraticCurveTo(ex, ey + eyeH * 0.72, X(-eyeW), ey);
        ctx.closePath();
        ctx.fillStyle = '#fffaf6'; ctx.fill();
        ink(LW * 0.9); ctx.stroke();
        ctx.save(); ctx.beginPath(); ctx.moveTo(X(-eyeW), ey); ctx.quadraticCurveTo(ex, ey - eyeH, X(eyeW), ey); ctx.quadraticCurveTo(ex, ey + eyeH * 0.72, X(-eyeW), ey); ctx.clip();
        ctx.fillStyle = E; ctx.beginPath(); ell(ctx, ex + s * 0.15, ey + 0.25, eyeW * 0.52, eyeH * 0.58); ctx.fill();
        ctx.fillStyle = shade(E, -0.45); ctx.beginPath(); ell(ctx, ex + s * 0.15, ey + eyeH * 0.22, eyeW * 0.42, eyeH * 0.28); ctx.fill();
        ctx.fillStyle = '#1a1014'; ctx.beginPath(); ell(ctx, ex + s * 0.05, ey + 0.35, eyeW * 0.2, eyeH * 0.32); ctx.fill();
        dot(ex - s * 0.15 - 0.55, ey - eyeH * 0.22, 0.62, '#ffffff');
        dot(ex + s * 0.55, ey + eyeH * 0.08, 0.32, '#ffffff', 0.9);
        ctx.restore();
        curve(X(-eyeW * 0.9), ey - eyeH * 0.15, ex, ey - eyeH * 1.05, X(eyeW * 0.95), ey - eyeH * 0.05, LW * 0.85);
        ctx.restore();
      }
      // ---- mouth: tiny frown (gentle: smile); pose.mouth > 0 opens it (shouting) ----
      if (mouth > 0.05) {
        const mo = Math.min(1, mouth);
        shape((c) => ell(c, 0, hy + 6.1, 1.5 + 0.5 * mo, 0.7 + 1.5 * mo), '#8e2f3c', '#5e1d28', null, IW + 0.15);
      }
      else if (ES.mouth === 'smile') curve(-1.3, hy + 5.6, 0, hy + 6.8, 1.3, hy + 5.6, IW + 0.15);
      else curve(-1.4, hy + 6.6, 0, hy + 5.4, 1.4, hy + 6.6, IW + 0.15);

      // ---- front hair ----
      switch (HS) {
        case 'bald':
          ctx.save(); ctx.beginPath(); face(ctx); ctx.clip(); curve(-7.4, hy - 7.6, -4.6, hy - 10.6, -0.6, hy - 10.8, 1.3, '#ffffff'); ctx.restore();
          break;
        case 'mohawk': {
          const crest = (c) => { c.moveTo(-3.2, hy - 6.4); c.bezierCurveTo(-4.2, hy - 14, -2.4, hy - 20.6, 1.6, hy - 21.6); c.bezierCurveTo(1.0, hy - 18, 4.0, hy - 14.4, 3.2, hy - 6.4); c.quadraticCurveTo(0, hy - 7.4, -3.2, hy - 6.4); c.closePath(); };
          union([crest], H, hD, rightOf(1.2));
          break;
        }
        default: {
          const sideLen = { short: 2.2, spiky: 1.8, long: 7.6, ponytail: 5.6, bob: 8.4, buns: 3.6, topknot: 2.6 }[HS];
          union([cap(sideLen)], H, hD, hairShade);
          bangLocks(cap, sideLen);
          strands();
        }
      }
      // ---- short thick angled brows (inner end lower = scowl) ----
      const [bh, drop, th] = ES.brow;
      const browC = '#141012';
      for (const sd of [-1, 1]) {
        const xi = sd * (exo - 1.2), xo = sd * (exo + 2.1);
        const yi = ey - bh + drop * 0.5, yo = ey - bh - drop * 0.5;
        ctx.save(); ctx.lineCap = 'round';
        line([xi, yi, xo, yo], browC);
        ctx.restore();
      }
      // ---- class head gear ----
      if (CLS === 'Mage') {
        shape((c) => { c.moveTo(-9.6, hy - 10.4); c.quadraticCurveTo(-5, hy - 18, -1, hy - 22.6); c.quadraticCurveTo(-4.5, hy - 25, -8.8, hy - 21.8);
          c.quadraticCurveTo(-3.6, hy - 26.8, 1.6, hy - 24.4); c.quadraticCurveTo(6, hy - 18, 9.6, hy - 10.4); c.closePath(); }, oc, ocD, rightOf(3));
        shape((c) => ell(c, 0, hy - 10.6, 14, 2.6), ocD, null, null);
      } else if (CLS === 'Archer') {
        shape((c) => { c.moveTo(4.6, hy - 10.6); c.quadraticCurveTo(7.4, hy - 14.4, 10.6, hy - 12.4); c.quadraticCurveTo(7.8, hy - 9.2, 4.6, hy - 10.6); c.closePath(); }, '#7ed957', null, null, IW + 0.2);
      } else if (CLS === 'Thief') {
        shape(rrect(-12.8, hy - 8.6, 25.6, 2.6, 1), '#ff5fa8', '#d03a86', below(hy - 7.3));
      }
    };
    headFrame(() => {
      const neutral = blink < 0.02 && eyeState === 'normal' && mouth < 0.05 && flash < 0.02;
      const key = [L.body, L.skin, L.hair, L.hairStyle, L.eyes, L.eyeStyle, L.outfit, L.outfitColor, CLS || ''].join('|');
      if (neutral && !paintHead.plating) {
        let plate = HEAD_CACHE.get(key);
        if (!plate) {
          plate = makeCanvas(150, 160);
          if (plate) {
            const g = plate.getContext('2d');
            const saved = ctx;
            paintHead.plating = true;
            ctx = g;
            g.setTransform(3, 0, 0, 3, 75, 84 - hy * 3);
            paintHead();
            paintHead.plating = false;
            ctx = saved;
            if (HEAD_CACHE.size >= 24) HEAD_CACHE.delete(HEAD_CACHE.keys().next().value);
            HEAD_CACHE.set(key, plate);
          }
        }
        if (plate) { ctx.drawImage(plate, -25, hy - 28, 50, 53.4); return; }
      }
      paintHead();
    });   // headFrame
    if (upperOpen) ctx.restore();
    ctx.restore();   // whole-body lean/squash
    ctx.restore();   // x, y, scale
    if (realCtx) {
      ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'source-atop'; ctx.globalAlpha = flash; ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
      ctx.restore();
      realCtx.save(); realCtx.setTransform(1, 0, 0, 1, 0, 0);
      realCtx.drawImage(ctx.canvas, 0, 0);
      realCtx.restore();
      realCtx.restore();
    }
  }

  function makeCanvas(w, h) {
    if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
    if (typeof document !== 'undefined') { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
    return null;
  }

  // Wrap drawChibiLook as a hero-anim drawBody that also draws the class gear (weapon in hand, cape/quiver/scarf/hat).
  // HeroAnim = the hero-anim.js module; pass the same poseName / ageMs / hero you give drawHeroAnim so the weapon angle
  // follows hero-anim's own pose (getPose().wA / wB / pull / arrow). Without HeroAnim the weapon rests at the class idle angle.
  //   hero.drawBody = AcornLook.heroBody(HeroAnim, hero.class, poseName, ageMs, hero);
  function heroBody(HeroAnim, cls, poseName, ageMs, hero) {
    const c = (String(cls || '')).toLowerCase(), C = Object.keys(GEAR_REST).find(k => k.toLowerCase() === c) || 'Warrior';
    let extra = { cls: C };
    if (HeroAnim && HeroAnim.getPose) {
      const h = hero || {};
      const p = HeroAnim.getPose(poseName || 'idle', ageMs || 0, { cls: C, timeMs: h.time, seed: h.seed, skillId: h.skillId });
      extra = { cls: C, wA: p.wA, wB: p.wB, pull: p.pull, arrow: p.arrow };
    }
    // hero.weapon (item id string or { id, tier, element, ... }) is read at draw time; a weapon already on the pose (hero-anim) is kept
    return (ctx, x, y, look, scale, t, pose) => {
      const ex = Object.assign({}, extra), w = hero && hero.weapon;
      if (w != null && !(pose && pose.weapon != null)) ex.weapon = w;
      return drawChibiLook(ctx, x, y, look, scale, t, Object.assign({}, pose || { bob: 0 }, ex));
    };
  }

  // Body metrics for hero-anim's effect anchors (format: README "Body metrics", same fields as HeroAnim.BODY_METRICS).
  // Computed from this renderer's geometry (scale 1, bob 0):
  //   shoulder pivots pivotOf(s) = (s*(sw-1.4), T+1.2) = (+/-6.2, -23.2); hands handLocal(s) = (s*(sw+1.6), T+8.2) = (+/-9.2, -16.2)
  //   -> arm = |(3, 7)| = 7.62, resting outward offset atan2(3, 7) = 0.405 rad; hip (leg pivot) = (0, -12)
  //   weapon tips from the hand along the weapon: katana blade tip 24, staff orb centre 21 (+orb 3.4 -> 22 with outline ~25), dagger tip 12
  //   bald head top -48.5 vs builtin -69 -> vs 0.7; chest (gi) centre ~ -20, head centre -35.6
  //   this body applies pose.torso (upper-body twist about the hip) -> twist: true; breathing bob moves only the upper body -> upperBob: true
  const BODY_METRICS = {
    vs: 0.7,
    shF: [6.2, -23.2], shB: [-6.2, -23.2], arm: 7.62, offF: 0.405, offB: -0.405,
    hip: [0, -12], twist: true, upperBob: true,
    tip: { Warrior: 24, Mage: 22, Archer: 0, Thief: 12 },
    muz: 7, thr: 3,
    mid: -20, hit: -22, orb: -27, orbitR: 19,
    auraY: -15.5, auraR: 21,
    stars: -60,
    slashX: 15, slashY: -21, xX: 24, xY: -16,
    shield: [22, -24], dashY: -20,
    slashR: 31,
    whirlOut: 1.28,
    followTip: true,
    cutY: 86,
    lie: 11, len: 0.78,
    dyK: 0.85, leanK: 1.15,
    ghostMs: 7,
    shadowW: 12
  };

const CLASS_GEAR = Object.keys(GEAR_REST);
const api = { LOOK_OPTIONS, OUTFITS_BY_BODY, DEFAULT_LOOK, outfitsFor, sanitizeLook, randomLook, drawChibiLook, heroBody, CLASS_GEAR, BODY_METRICS, WEAPON_LOOKS, weaponLookFor, weaponMetrics };
globalThis.AcornLook = api;

export {
  LOOK_OPTIONS,
  OUTFITS_BY_BODY,
  DEFAULT_LOOK,
  outfitsFor,
  sanitizeLook,
  randomLook,
  drawChibiLook,
  heroBody,
  CLASS_GEAR,
  BODY_METRICS,
  WEAPON_LOOKS,
  weaponLookFor,
  weaponMetrics,
};
