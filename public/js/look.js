import { framesReady, framesStatus, paintFrames, preload as preloadFrames } from "./hero-frames.js";
// Acornvale character look: data + renderer. Plain JS, no deps.
// v5 look fields. The body is the painted atlas. A missing pack draws a loading shimmer, not a second character.
// look = { body, skin, hair, hairStyle, eyes, eyeStyle, outfit, outfitColor, uniform }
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
    outfitColor: ['#c0392b', '#e67e22', '#f1c40f', '#27ae60', '#2980b9', '#8e44ad', '#7f8c8d', '#6d4c35'],
    uniform: ['blazer', 'gakuran', 'sailor']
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
    out.uniform = LOOK_OPTIONS.uniform.includes(look && look.uniform) ? look.uniform : (out.body === 'female' ? 'sailor' : 'gakuran');
    // Additive. Old saves omit these; outfitColor still tints the painted primary until one is chosen.
    for (const key of ['outfitPrimary', 'outfitSecondary', 'outfitAccent']) {
      const v = look && look[key];
      if (typeof v === 'string' && HEX6.test(v)) out[key] = v.toLowerCase();
    }
    return out;
  }
  function randomLook() {
    const pick = (a) => a[Math.floor(Math.random() * a.length)];
    const out = {};
    for (const k of Object.keys(DEFAULT_LOOK)) out[k] = pick(LOOK_OPTIONS[k]);
    out.outfit = pick(outfitsFor(out.body));
    out.uniform = pick(LOOK_OPTIONS.uniform);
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

  function paintLoadingShimmer(ctx) {
    const now = typeof performance !== "undefined" ? performance.now() : 0;
    const pulse = 0.5 + 0.5 * Math.sin(now / 280);
    ctx.save();
    ctx.globalAlpha = 0.35 + 0.4 * pulse;
    ctx.strokeStyle = "#ffe08a";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, -36, 8 + pulse * 3, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Painted hero. Feet at (x, y). If the atlas is not ready yet, a shimmer stands in.
  function drawChibiLook(ctx, x, y, lookIn, scale = 1, t = 0, pose) {
    const L = sanitizeLook(lookIn);
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    const P = pose || {};
    const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);
    const bob = pose ? num(P.bob, 0) : Math.sin((t || 0) * 3) * 0.5;
    const flash = Math.max(0, Math.min(1, num(P.flash, 0)));
    let realCtx = null;
    if (flash > 0.02 && ctx.canvas && ctx.canvas.width > 0 && ctx.canvas.height > 0) {
      const off = makeCanvas(ctx.canvas.width, ctx.canvas.height);
      if (off) {
        realCtx = ctx;
        ctx = off.getContext('2d');
        try { ctx.setTransform(realCtx.getTransform()); } catch { /* a stub context has no matrix */ }
      }
    }
    const CLS = typeof P.cls === 'string' && GEAR_REST[P.cls] ? P.cls : null;
    const worn = { hat: !!(P.worn && P.worn.hat), top: !!(P.worn && P.worn.top), shoes: !!(P.worn && P.worn.shoes) };
    const gearKnown = !!(P.worn && typeof P.worn === 'object');
    const dollPose = {
      bob,
      lean: num(P.lean, 0),
      headTilt: num(P.headTilt, 0),
      armFront: num(P.armFront, 0),
      armBack: num(P.armBack, 0),
      legSpread: Math.max(0, Math.min(1, num(P.legSpread, 0))),
      squash: Math.max(0.2, num(P.squash, 1)),
      blink: Math.max(0, Math.min(1, num(P.blink, 0))),
      torso: num(P.torso, 0),
      eyeState: P.eye === 'hurt' || P.eye === 'dizzy' ? P.eye : 'normal',
      mouth: Math.max(0, Math.min(1, num(P.mouth, 0))),
      hairSway: num(P.hairSway, 0),
      hairFly: num(P.hairFly, 0),
      capeSway: num(P.capeSway, 0),
      capeFly: num(P.capeFly, 0),
      cls: CLS,
      wA: CLS ? num(P.wA, GEAR_REST[CLS][0]) : 0,
      wB: CLS ? num(P.wB, GEAR_REST[CLS][1]) : 0,
      pull: Math.max(0, Math.min(1, num(P.pull, 0))),
      arrow: num(P.arrow, 0) > 0.5,
      worn,
      school: gearKnown && !worn.top,
      uni: LOOK_OPTIONS.uniform.includes(L.uniform) ? L.uniform : (L.body === 'female' ? 'sailor' : 'gakuran'),
      t: t || 0,
      weapon: CLS && P.weapon != null ? weaponLookFor(P.weapon, CLS) : null,
      poseName: typeof P.poseName === 'string' ? P.poseName : 'idle',
      age: num(P.age, 0),
      speed: num(P.speed, 0),
      air: P.air === true,
      clip: typeof P.frameClip === 'string' ? P.frameClip : null,
      frameT: num(P.frameT, NaN),
    };
    if (P.bodyLayers === true) {
      dollPose.bodyLayers = true;
      dollPose.bodyId = typeof P.bodyId === 'string' ? P.bodyId : null;
      dollPose.weaponClassId = typeof P.weaponClassId === 'string' ? P.weaponClassId : null;
    }
    if (!paintFrames(ctx, L, dollPose)) {
      const status = framesStatus(dollPose.cls);
      if (status === "failed") preloadFrames(dollPose.cls);
      if (status !== "ready") paintLoadingShimmer(ctx);
    }
    ctx.restore();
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
      if (hero && hero.worn && !(pose && pose.worn)) ex.worn = hero.worn;
      // Permanent body layers (only set by render.js while BODY_LAYERS is on).
      if (hero && hero.bodyLayers === true) {
        ex.bodyLayers = true;
        ex.bodyId = hero.bodyId || null;
        ex.weaponClassId = hero.weaponClassId || C.toLowerCase();
      }
      ex.poseName = poseName || 'idle';
      ex.age = ageMs || 0;
      if (hero) {
        ex.speed = hero.vx || 0;
        ex.air = hero.onGround === false && !hero.onLadder;
      }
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
const api = { LOOK_OPTIONS, OUTFITS_BY_BODY, DEFAULT_LOOK, outfitsFor, sanitizeLook, randomLook, drawChibiLook, heroBody, CLASS_GEAR, BODY_METRICS, WEAPON_LOOKS, weaponLookFor, weaponMetrics, framesReady, preload: preloadFrames };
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
  framesReady,
  preloadFrames as preload,
};
