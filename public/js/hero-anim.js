/*!
 * hero-anim.js  -  Acornvale code-drawn hero animations (idle / attack / skill / hit / down)
 * Dependency free. Works in the browser (window.HeroAnim) and in Node (module.exports).
 *
 * Main entry:
 *   drawHeroAnim(ctx, hero, poseName, poseAgeMs, look, opts)
 *
 * v13: painted hero frames (hero-frames.js). With hero.frameBody === true every effect anchor (blade / dagger tip, staff orb, bow muzzle,
 *   hand, swing pivot) comes from points measured on the approved set-3 frames (embedded; HeroAnim.pointsFor / setFramePoints), and the
 *   attack / skill effects hit on the manifest contact frame (attack hit_frame 5, skill cast_frame 7). Extra hero fields (all optional):
 *   frameBody (true = painted frames are drawn), vx / onGround / onLadder (clip choice, as hero-frames.js), frameScale (hero units per
 *   canvas px, default 50/420), frameAffine ('offset' = hero-frames.js v45 drawKey reading of the affine), frameClip + frameIndex
 *   (the frame the renderer drew), framePoints ({ hand, tip, hand2, tip2, blade, chest } hero units, overrides everything; also opts.framePoints).
 *   Without frameBody / framePoints / frameIndex the output is exactly v12 (paper doll).
 *
 *   hero = {
 *     x, feetY,            // feet position in canvas px (REQUIRED)
 *     facing,              // 1 = right (default), -1 = left
 *     class,               // 'Warrior' | 'Mage' | 'Archer' | 'Thief'   (also accepts hero.cls)
 *     scale,               // default 1  (body box is ~26 x 70 px at scale 1, feet at (x, feetY))
 *     time,                // optional ms clock for the idle loop; default performance.now()
 *     seed | id | name,    // optional, de-syncs idle/blink between heroes
 *     skillId,             // optional string, which skill the 'skill' pose plays (see SKILLS). Missing/unknown = the class default
 *     skillName,           // optional text for the skill cut-in (default = the skill's registry name)
 *     shadow,              // optional bool, draws a soft ground shadow (default false)
 *     drawBody,            // optional (ctx, x, feetY, look, scale, tSec, pose) => void  e.g. drawChibiLook; pose carries per-part values only (bob/lean/squash/flash are applied by this module, so they arrive neutral)
 *                          //   extras for the body (optional, may be ignored): torso, eye ('normal'|'hurt'|'dizzy'), mouth, hairSway, hairFly, capeSway, capeFly;
 *                          //   bob is only a (<=0) upper-body breathing lift when the body metrics say upperBob
 *     bodyMetrics,         // optional 'builtin' | 'samurai' | partial BODY_METRICS object: positions every effect anchor (default: builtin without drawBody;
 *                          //   window.AcornLook.BODY_METRICS or 'samurai' with drawBody). See README "Body metrics".
 *     weapon,              // optional { id, tier, element, glow, accent, trail, tip|tipLen }: the equipped weapon. tier 1..5 or starter|mid|rare|epic|god (common = starter, uncommon = mid);
 *                          //   element 'fire'|'ice'|'nature'|'shadow'|'none'. Tints / adds flair to attack + skill effects, moves the effect anchors to the weapon tip,
 *                          //   draws the built-in body's weapon variants (tier 5 = one god weapon per kind: scythe / staff / bow / daggers;
 *                          //   god basic attack = signature effect scaled by hero.godAttackFxScale, default skillFxScale; lowFx skips afterimages / aura shimmer) and is passed on to the body as pose.weapon. No weapon = exactly the old output. README "Weapons".
 *     skillFxScale,        // optional number, size of the SKILL pose effects (default SKILL_FX_SCALE = 3; 1 = the old v4 look; capped at 8; bad values fall back to the default).
 *                          //   Only the 'skill' pose is affected; the body, attack, hit, down and idle are unchanged. Each effect grows outward from its own anchor.
 *     skillCutScale,       // optional number, size of the skill name banner (default 1 + (skillFxScale-1)*0.25, i.e. 1.5 at x3)
 *     cutIn,               // optional bool, false hides the skill name banner (default true)
 *     makeCanvas,          // optional (w,h) => canvas, only needed for the hit-flash layer in
 *                          //   environments without OffscreenCanvas/document (e.g. node-canvas)
 *   }
 *   poseName    'idle' | 'attack' | 'skill' | 'hit' | 'down'
 *   poseAgeMs   ms since the pose started (ignored for idle). Once age >= DURATIONS[pose]
 *               the hero is drawn as idle, so the client can just keep passing the age.
 *   look        { skin, hair, hairStyle, eyes, outfit, outfitColor } - used by the built-in body only.
 *
 * Pose logic is separate:  getPose(poseName, ageMs, {cls, timeMs, seed}) -> per-part values
 * (see PART KEYS below). applyBodyTransform(ctx, parts) applies the whole-body transform so you can
 * wrap an existing drawChibi / drawChibiLook.
 */
const HeroAnimApi = (function () {
  'use strict';

  var DURATIONS = { idle: 0, attack: 280, skill: 280, hit: 180, down: 800 };
  var CLASSES = ['Warrior', 'Mage', 'Archer', 'Thief'];
  var SKILL_NAMES = { Warrior: 'Crescent Slash', Mage: 'Arcane Bloom', Archer: 'Piercing Gale', Thief: 'Shadow Flurry' };
  // Skill registry. The FIRST entry per class is the default skill (used when hero.skillId is missing/unknown).
  var SKILLS = {
    Warrior: [
      { id: 'crescent', name: 'Crescent Slash', desc: 'Overhead leaf-blade arc with a glowing crescent, sparks and falling leaves.' },
      { id: 'whirlwind', name: 'Autumn Whirlwind', desc: 'Spinning double slash: the blade circles the hero in fiery rings with a swirl of autumn leaves.' },
      { id: 'quake', name: 'Acorn Quake', desc: 'Leaping ground slam: shockwave rings, cracks, rising earth spikes and a spray of rocks and acorns.' }
    ],
    Mage: [
      { id: 'bloom', name: 'Arcane Bloom', desc: 'Runic circle blooms on the ground and erupts in a pillar of light.' },
      { id: 'meteor', name: 'Acorn Meteor', desc: 'A giant flaming acorn falls from the sky onto a marked circle and bursts into a fire column.' },
      { id: 'spirits', name: 'Leaf Spirit Barrage', desc: 'Five leaf-winged spirits orbit the mage, then curve out in homing arcs and burst on the targets.' }
    ],
    Archer: [
      { id: 'gale', name: 'Piercing Gale', desc: 'Three-arrow fan of glowing streaks with wind rings.' },
      { id: 'rain', name: 'Autumn Arrow Rain', desc: 'A skyward shot, then 16 glowing arrows rain onto a marked circle and stick in the ground.' },
      { id: 'pierce', name: 'Spirit Piercer', desc: 'Charges an orb with converging sparks, then fires a huge piercing beam with spiral rings.' }
    ],
    Thief: [
      { id: 'flurry', name: 'Shadow Flurry', desc: 'Dash with a multi-slash flurry ending in a glowing X.' },
      { id: 'shadowstep', name: 'Shadow Step', desc: 'Teleport dash with purple afterimages, a dark flash X-strike, then vanishes in smoke and reappears.' },
      { id: 'kunai', name: 'Whirling Kunai', desc: 'Throws a 7-blade fan of spinning glowing kunai that stick into the ground.' }
    ]
  };
  var DEFAULT_SKILL = { Warrior: 'crescent', Mage: 'bloom', Archer: 'gale', Thief: 'flurry' };
  function resolveSkill(cls, id) {
    var list = SKILLS[cls] || SKILLS.Warrior;
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return list[0];
  }
  var INK = '#2b1d33';
  var ARM = 10;               // arm length (px at scale 1)
  var SHOULDER_F = [4, -33];  // front shoulder (body-local coords, feet at 0,0, +x forward, -y up)
  var SHOULDER_B = [-3.5, -33];
  var HIP = [0, -14];

  var PAL = {
    Warrior: { core: '#fff6d6', mid: '#ffc04d', outer: '#ff5a1f', spark: '#ffd66b' },
    Mage:    { core: '#f6eaff', mid: '#b98cff', outer: '#3fc8ff', spark: '#d9b8ff' },
    Archer:  { core: '#effff5', mid: '#6df0a4', outer: '#14b8ff', spark: '#a8ffd0' },
    Thief:   { core: '#ffffff', mid: '#ff5fa8', outer: '#7a5cff', spark: '#ff9fd0' }
  };
  var DEFAULT_LOOK = {
    Warrior: { hair: '#c8571e', eyes: '#2f7bff', outfit: '#d9453f' },
    Mage:    { hair: '#6b4bd6', eyes: '#b04bff', outfit: '#4a62e0' },
    Archer:  { hair: '#3f9a4e', eyes: '#18a05a', outfit: '#3f9a58' },
    Thief:   { hair: '#2c2540', eyes: '#ff4f8f', outfit: '#6b3fa0' }
  };

  // ---------------------------------------------------------------- math helpers
  function clamp01(t) { return t < 0 ? 0 : t > 1 ? 1 : t; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function seg(u, a, b) { return clamp01((u - a) / (b - a)); }
  var EASE = {
    lin: function (t) { return t; },
    out: function (t) { return 1 - Math.pow(1 - t, 3); },
    in: function (t) { return t * t * t; },
    io: function (t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
  };
  function rng(seed) { // mulberry32
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a; t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hashStr(s) { var h = 2166136261; s = String(s); for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function nowMs() { return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now(); }

  function parseHex(c) {
    var m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c || '');
    if (!m) return null;
    var h = m[1]; if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    return [parseInt(h.substr(0, 2), 16), parseInt(h.substr(2, 2), 16), parseInt(h.substr(4, 2), 16)];
  }
  function shade(c, amt) { // amt -1..1 : darken / lighten
    var rgb = parseHex(c); if (!rgb) return c;
    var t = amt < 0 ? 0 : 255, k = Math.abs(amt);
    return 'rgb(' + rgb.map(function (v) { return Math.round(lerp(v, t, k)); }).join(',') + ')';
  }
  function alpha(c, a) {
    var rgb = parseHex(c); if (!rgb) return c;
    return 'rgba(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ',' + a + ')';
  }
  function colorOr(v, d) { return (typeof v === 'string' && /^(#|rgb|hsl)/i.test(v)) ? v : d; }
  function resolveLook(look, cls) {
    look = look || {}; var D = DEFAULT_LOOK[cls];
    return {
      skin: colorOr(look.skin, '#ffdcc0'),
      hair: colorOr(look.hair, D.hair),
      eyes: colorOr(look.eyes, D.eyes),
      outfit: colorOr(look.outfitColor, colorOr(look.outfit, D.outfit))
    };
  }
  function normClass(c) {
    if (!c) return 'Warrior';
    c = String(c).toLowerCase();
    for (var i = 0; i < CLASSES.length; i++) if (CLASSES[i].toLowerCase() === c) return CLASSES[i];
    return 'Warrior';
  }

  // ---------------------------------------------------------------- POSE LOGIC
  // PART KEYS (all numbers; angles in radians):
  //   dx, dy        whole-body offset (px, +x forward, -y up)
  //   lean          whole body rotation about the feet (+ = forward / clockwise facing right)
  //   upDx, upDy    upper body offset (breathing / crouch)      torso   upper body twist about hips
  //   head          head tilt about the neck                    headDy  head bob
  //   armF, armB    arm angles from "hanging down", + toward forward, PI = straight up
  //   wA, wB        weapon direction (same convention) for front / back hand
  //   legF, legB    foot x-offsets                              pull/arrow  archer string pull / nocked arrow
  //   mouth         0..1 open                                   capeFly/hairFly  0..1 streaming backward
  //   capeSway, hairSway  -1..1 idle sway                       blink 0..1 (1 = closed)
  //   flash         0..1 white hit-flash                        eye  'normal' | 'hurt' | 'dizzy'
  var REST = {
    Warrior: { armF: 0.3, armB: -0.25, wA: 2.55, wB: -2.4, legF: 2.5, legB: -2.5, upDy: 0 },
    Mage:    { armF: 0.35, armB: -0.2, wA: 3.0, wB: -2.4, legF: 2, legB: -2, upDy: 0 },
    Archer:  { armF: 0.55, armB: -0.2, wA: 0.1, wB: -2.4, legF: 3, legB: -3, upDy: 0 },
    Thief:   { armF: 0.7, armB: -0.5, wA: 2.1, wB: -2.3, legF: 3.5, legB: -3.5, upDy: 1.5 }
  };
  var DEF = { dx: 0, dy: 0, lean: 0, upDx: 0, upDy: 0, torso: 0, head: 0, headDy: 0, armF: 0.28, armB: -0.22, wA: 2.5, wB: -2.4,
    legF: 2.5, legB: -2.5, pull: 0, arrow: 0, mouth: 0, capeFly: 0, hairFly: 0, flash: 0, alpha: 1 };
  var KEYS = Object.keys(DEF);

  function mk(cls, vals) { var o = {}, r = REST[cls], k; for (k in DEF) o[k] = DEF[k]; for (k in r) o[k] = r[k]; for (k in vals) o[k] = vals[k]; return o; }
  function K(u, e, v) { return { u: u, e: e, v: v }; }

  var TRACKS = {};
  function track(cls, pose, sid) {
    var id = cls + ':' + pose + ':' + (sid || ''); if (TRACKS[id]) return TRACKS[id];
    var R = mk(cls, {}), t, w = R.wA;
    function M(v) { return mk(cls, v); }
    if (pose === 'skill' && sid && sid !== DEFAULT_SKILL[cls]) {
      t = skillTrack(cls, sid, R, M);
    } else if (pose === 'attack' || pose === 'skill') {
      if (cls === 'Warrior') t = [
        K(0, 'io', R),
        K(0.22, 'out', M({ dx: -2.5, lean: -0.12, torso: -0.15, upDy: 1.5, armF: 3.7, wA: 4.0, armB: 0.7, legF: 3.5, legB: -4, capeFly: -0.2, hairFly: -0.3 })),
        K(0.40, 'out', M({ dx: 5.5, lean: 0.22, torso: 0.28, armF: 1.2, wA: 1.1, armB: -1.1, legF: 7, legB: -5, capeFly: 1, hairFly: 0.7, mouth: 1 })),
        K(0.64, 'out', M({ dx: 6, lean: 0.2, torso: 0.2, armF: 1.0, wA: 0.9, armB: -0.9, legF: 7, legB: -5, capeFly: 0.6, hairFly: 0.4, mouth: 1 })),
        K(1, 'io', R)];
      else if (cls === 'Mage') t = [
        K(0, 'io', R),
        K(0.24, 'out', M({ dx: -1, lean: -0.1, torso: -0.1, upDy: 1, armF: 2.7, wA: 3.1, armB: -0.9, legF: 2, legB: -3.5, capeFly: -0.2, hairFly: -0.4 })),
        K(0.38, 'out', M({ dx: 3, lean: 0.12, torso: 0.18, armF: 1.45, wA: 1.5, armB: -1.3, legF: 5, legB: -3, hairFly: 0.7, mouth: 1 })),
        K(0.66, 'out', M({ dx: 3.5, lean: 0.12, torso: 0.15, armF: 1.4, wA: 1.45, armB: -1.0, legF: 5, legB: -3, hairFly: 0.4, mouth: 1 })),
        K(1, 'io', R)];
      else if (cls === 'Archer') t = [
        K(0, 'io', R),
        K(0.14, 'out', M({ armF: 1.4, wA: 0.05, armB: -0.9, arrow: 1, lean: -0.03, legF: 3.5, legB: -3.5 })),
        K(0.34, 'io', M({ armF: 1.5, wA: 0.05, armB: -1.45, pull: 1, arrow: 1, lean: -0.08, torso: -0.05, legF: 4.5, legB: -4.5, hairFly: -0.2 })),
        K(0.38, 'out', M({ dx: -1.5, armF: 1.5, wA: 0.05, armB: -1.75, pull: 0, arrow: 0, lean: -0.03, legF: 4.5, legB: -4.5, hairFly: 0.8, capeFly: 0.6, mouth: 1 })),
        K(0.62, 'out', M({ dx: -0.5, armF: 1.45, wA: 0.05, armB: -1.2, lean: 0, legF: 4, legB: -4, hairFly: 0.3 })),
        K(1, 'io', R)];
      else t = [
        K(0, 'io', R),
        K(0.10, 'out', M({ dx: -1.5, upDy: 2.5, lean: 0.1, torso: 0.1, armF: 0.4, armB: -0.6, wA: 2.4, legF: 5, legB: -4, capeFly: -0.2, hairFly: -0.3 })),
        K(0.20, 'out', M({ dx: 3, upDy: 2, lean: 0.2, torso: 0.3, armF: 1.45, wA: 1.5, armB: -0.5, legF: 6, legB: -5, capeFly: 0.7, hairFly: 0.5, mouth: 1 })),
        K(0.30, 'out', M({ dx: 4.5, upDy: 2, lean: 0.15, torso: -0.15, armF: 0.5, wA: 2.2, armB: 1.5, wB: 1.45, legF: 6.5, legB: -5, capeFly: 0.9, hairFly: 0.7, mouth: 1 })),
        K(0.42, 'out', M({ dx: 6, upDy: 2, lean: 0.25, torso: 0.3, armF: 1.6, wA: 1.6, armB: 0.3, wB: 2.4, legF: 7, legB: -5.5, capeFly: 1, hairFly: 0.8, mouth: 1 })),
        K(0.54, 'out', M({ dx: 8, upDy: 2, lean: 0.2, torso: 0.1, armF: 1.0, wA: 0.7, armB: 1.0, wB: 0.8, legF: 7.5, legB: -5.5, capeFly: 0.8, hairFly: 0.6, mouth: 1 })),
        K(0.72, 'out', M({ dx: 8, upDy: 2, lean: 0.15, armF: 1.0, wA: 0.8, armB: 0.9, wB: 0.9, legF: 7.5, legB: -5.5, capeFly: 0.4 })),
        K(1, 'io', R)];
    } else if (pose === 'hit') {
      t = [
        K(0, 'io', R),
        K(0.18, 'out', M({ dx: -4.5, lean: -0.25, torso: -0.2, upDy: 1, head: -0.25, armF: 1.1, armB: 0.7, wA: w + 0.6, mouth: 1, capeFly: 0.8, hairFly: 0.8, legF: 4, legB: -1.5, flash: 1 })),
        K(0.55, 'io', M({ dx: -3, lean: -0.17, torso: -0.12, upDy: 0.5, head: -0.15, armF: 0.8, armB: 0.2, wA: w + 0.3, mouth: 1, capeFly: 0.4, hairFly: 0.4, legF: 3.5, legB: -2 })),
        K(1, 'io', R)];
    } else if (pose === 'down') {
      var fl = { armF: 2.2, armB: 2.0, wA: w + 1.0, wB: 0.5, legF: 4, legB: -3 };
      function D(v) { var o = {}, k; for (k in fl) o[k] = fl[k]; for (k in v) o[k] = v[k]; return M(o); }
      t = [
        K(0, 'io', M({ flash: 1 })),
        K(0.10, 'out', D({ dx: -5, dy: -3, lean: -0.3, torso: -0.2, mouth: 1, capeFly: 1, hairFly: 1, flash: 0.6 })),
        K(0.30, 'out', D({ dx: -11, dy: -14, lean: -0.9, torso: -0.1, mouth: 1, capeFly: 1, hairFly: 1, armF: 2.6, armB: 2.4 })),
        K(0.44, 'in', D({ dx: -8, dy: -6.5, lean: -1.52, capeFly: 0.5, hairFly: 0.4, armF: 1.9, armB: 1.7 })),
        K(0.52, 'out', D({ dx: -9, dy: -9.5, lean: -1.43, capeFly: 0.3, armF: 2.0, armB: 1.8 })),
        K(0.60, 'in', D({ dx: -9, dy: -6.5, lean: -1.52, armF: 1.8, armB: 1.6 })),
        K(0.72, 'lin', D({ dx: -9, dy: -6.5, lean: -1.52, armF: 1.8, armB: 1.6 })),
        K(0.86, 'io', M({ dx: -4, dy: -1, lean: -0.5, upDy: 3, torso: 0.2, head: 0.1, armF: 0.8, armB: 0.2 })),
        K(1, 'io', R)];
    }
    TRACKS[id] = t; return t;
  }
  function sampleTrack(keys, u) {
    var out = {}, k, i;
    if (u <= keys[0].u) { for (k in keys[0].v) out[k] = keys[0].v[k]; return out; }
    for (i = 1; i < keys.length; i++) {
      if (u <= keys[i].u) {
        var a = keys[i - 1], b = keys[i], e = EASE[b.e || 'io'](seg(u, a.u, b.u));
        for (k in a.v) out[k] = lerp(a.v[k], b.v[k], e);
        return out;
      }
    }
    var last = keys[keys.length - 1].v; for (k in last) out[k] = last[k]; return out;
  }

  // Re-tune pose amplitudes for a different body size (M.dyK hop heights, M.leanK lean, M.lie lying height in the down pose).
  function applyAmp(p, M, pose) {
    if (!M) return;
    M = M._full ? M : buildMetrics(M);
    var ly = pose === 'down' ? clamp01(-p.lean / 1.4) : 0, B = BODY_METRICS.builtin;
    if (M.dyK !== 1 && p.dy) p.dy *= 1 + (M.dyK - 1) * (1 - ly);
    if (ly > 0 && M.lie !== B.lie) p.dy -= (M.lie - B.lie) * ly;
    if (M.leanK !== 1 && p.lean) p.lean *= 1 + (M.leanK - 1) * clamp01(1 - Math.abs(p.lean));
  }

  /**
   * getPose(poseName, ageMs, opts) -> parts object (see PART KEYS) plus
   *   { pose, u (0..1 progress), cls, eye, skill:boolean, K (effect size multiplier) }
   * opts: { cls, timeMs, seed }
   */
  function getPose(poseName, ageMs, opts) {
    opts = opts || {};
    var cls = normClass(opts.cls), pose = DURATIONS[poseName] !== undefined ? poseName : 'idle', sk = resolveSkill(cls, opts.skillId);
    var age = Math.max(0, +ageMs || 0), dur = DURATIONS[pose];
    if (pose !== 'idle' && age >= dur) pose = 'idle';
    var u = pose === 'idle' ? 0 : clamp01(age / DURATIONS[pose]);
    var p;
    if (pose === 'idle') p = mk(cls, {}); else p = sampleTrack(track(cls, pose, pose === 'skill' ? sk.id : ''), u);
    if (opts.metrics) applyAmp(p, opts.metrics, pose);   // optional: re-tuned amplitudes for another body size
    // time-driven ambient motion (runs in every pose so hair/cape never freeze)
    var seed = (opts.seed | 0), ts = (opts.timeMs != null ? opts.timeMs : nowMs()) / 1000 + seed * 0.37;
    var TAU = Math.PI * 2, breath = Math.sin(ts * TAU / 1.7), amb = pose === 'idle' ? 1 : 0.35;
    if (pose === 'idle') {
      var bob = breath * 0.5 + 0.5;
      p.upDy += -bob * 0.9; p.headDy = -bob * 0.5;
      p.armF += breath * 0.04; p.armB -= breath * 0.04;
      p.wA += breath * 0.03;
      p.torso = breath * 0.012;
    }
    p.capeSway = Math.sin(ts * TAU / 1.9 + 0.6) * 0.5 * amb + 0.15;
    p.hairSway = Math.sin(ts * TAU / 1.3 + 1.0) * 0.5 * amb;
    var bt = (ts % 3.4); p.blink = bt < 0.14 ? Math.sin(bt / 0.14 * Math.PI) : 0;
    var bt2 = ((ts + 1.1) % 5.9); if (bt2 < 0.12) p.blink = Math.max(p.blink, Math.sin(bt2 / 0.12 * Math.PI));
    // whole-pose overrides
    var skill = pose === 'skill';
    if (skill && sk.id === DEFAULT_SKILL[cls]) { p.dx *= 1.35; p.lean *= 1.15; p.legF *= 1.1; }
    if (pose === 'hit') { p.flash = Math.max(p.flash, clamp01(1 - u / 0.55)); }
    if (pose === 'down') { p.flash = Math.max(p.flash, clamp01(1 - u / 0.22)); }
    p.eye = pose === 'hit' ? 'hurt' : pose === 'down' ? (u < 0.36 ? 'hurt' : u < 0.74 ? 'dizzy' : 'normal') : 'normal';
    if (p.eye !== 'normal') p.blink = 0;
    p.pose = pose; p.u = u; p.cls = cls; p.skill = skill; p.sid = sk.id; p.skillName = sk.name; p.ghosts = (skill && cls === 'Thief') ? (sk.id === 'shadowstep' ? 5 : sk.id === 'chaindash' ? 4 : 0) : 0; p.K = skill ? 1.55 : 1; p.ts = ts;
    return p;
  }

  /**
   * getHeroPose(poseName, poseAgeMs, heroClass, timeMs) -> EXACTLY these 9 numbers (safe to pass to drawChibiLook):
   *   bob        px, vertical body offset, + = DOWN (canvas convention), - = up (jump / inhale)
   *   lean       radians about the feet, + = forward (toward facing), - = backward
   *   headTilt   radians, + = chin forward / nod toward facing
   *   armFront   radians, weapon arm, 0 = hanging down, + = swings forward, PI = straight up
   *   armBack    radians, off-hand arm, same convention
   *   legSpread  0..1, how far apart the feet are (0 = together, 1 = wide lunge)
   *   squash     y-scale about the feet, 1 = none (<1 = crouch / landing)
   *   blink      0..1, 1 = eyes closed (already 0 while hurt / dizzy)
   *   flash      0..1, white tint strength for the hit flash
   */
  function toHeroPose(p) {
    var crouch = Math.max(0, p.upDy), lift = Math.min(0, p.upDy);
    return {
      bob: p.dy + lift,
      lean: p.lean,
      headTilt: p.head,
      armFront: p.armF,
      armBack: p.armB,
      legSpread: clamp01((p.legF - p.legB) / 12),
      squash: 1 - crouch * 0.02,
      blink: clamp01(p.blink),
      flash: clamp01(p.flash)
    };
  }
  function getHeroPose(poseName, poseAgeMs, heroClass, timeMs, skillId, metrics) {
    return toHeroPose(getPose(poseName, poseAgeMs, { cls: heroClass, timeMs: timeMs, skillId: skillId, metrics: metrics }));
  }
  // Fallback-body parameters = the full internal pose with the 9 public values written back from `hp`.
  function fallbackParams(p, hp, M) {
    var f = {}, k; for (k in p) f[k] = p[k];
    M = M || BODY_METRICS.builtin;
    f.M = M._full ? M : buildMetrics(M);
    f.dy = hp.bob; f.upDy = 0;
    if (f.M.upperBob) { var lift = Math.min(0, p.upDy); f.dy = hp.bob - lift; f.upDy = lift; }   // breathing moves only the upper body
    if (!f.M.twist) { f.torsoRaw = p.torso; f.torso = 0; f.upDx = 0; }                              // body ignores torso twist -> effects too f.lean = hp.lean; f.head = hp.headTilt; f.armF = hp.armFront; f.armB = hp.armBack;
    f.legF = hp.legSpread * 6; f.legB = -hp.legSpread * 6; f.squash = hp.squash; f.blink = hp.blink; f.flash = hp.flash;
    return f;
  }

  function applyBodyTransform(ctx, p) {
    ctx.translate(p.dx, p.dy);
    if (p.lean) ctx.rotate(p.lean);
    if (p.squash != null && p.squash !== 1) ctx.scale(1, p.squash);
  }
  // ---------------------------------------------------------------- BODY METRICS
  // ONE table that positions every effect anchor on the body (shoulder, hand, weapon tip, muzzle, chest, head, ...).
  // Coordinates are hero-local at scale 1: feet = (0,0), +x forward, -y up.  Arm convention (angle a, 0 = down, + = forward):
  //   hand = shoulder + arm * (sin(a + off), cos(a + off))   (off = the resting outward hand offset of that arm)
  // `builtin` matches the code-drawn fallback body; `samurai` matches AcornLook v3 (chibi samurai, ~48 px tall + hair).
  // Pick one with hero.bodyMetrics = 'samurai' | 'builtin' | { ...partial overrides }, or let it be implied
  // (hero.drawBody present -> window.AcornLook.BODY_METRICS if the look module exports one, else 'samurai'; no drawBody -> 'builtin').
  var BODY_METRICS = {
    builtin: {
      vs: 1,                                   // vertical scale of the body relative to the builtin one (derives defaults below)
      shF: [4, -33], shB: [-3.5, -33], arm: 10, offF: 0, offB: 0,
      hip: [0, -14], twist: true, upperBob: false,
      tip: { Warrior: 26, Mage: 25, Archer: 0, Thief: 9 },   // weapon length from the hand along the weapon angle
      muz: 3, thr: 4,                          // bow muzzle / throw origin: forward offset from the hand
      mid: -30, hit: -34, orb: -34, orbitR: 22, // chest centre (whirl/flash), hit-burst centre, spirit-orbit centre + radius
      auraY: -22, auraR: 28,                   // aura centre (before its 1.55 y-stretch) + radius
      stars: -64,                              // dizzy-star circle centre (above the head top)
      slashX: 18, slashY: -30, xX: 26, xY: -22, // thief slash-cluster centre, finisher X centre
      shield: [24, -32], dashY: -28,           // aegis shield centre, chain-dash / shadow-step body height
      slashR: 31,                              // warrior crescent radius around the front shoulder
      whirlOut: 1.42,                          // whirlwind outer-arc radius factor
      followTip: false,                        // warrior crescent head follows the real blade tip (true when tip lengths are exact)
      cutY: 90,                                // skill cut-in banner height above the feet
      lie: 6.5, len: 1,                        // down pose: body-centre lift while lying, body-length factor (dust / shadow)
      dyK: 1, leanK: 1,                        // pose amplitude: hop heights, lean (1 = unchanged)
      ghostMs: 9,                              // afterimage spacing (ms of pose time)
      shadowW: 11
    },
    samurai: {
      vs: 0.7,
      shF: [6.2, -23.2], shB: [-6.2, -23.2], arm: 7.62, offF: 0.405, offB: -0.405,   // pivot (sw-1.4, T+1.2), hand (sw+1.6, T+8.2)
      hip: [0, -12], twist: false, upperBob: true,
      tip: { Warrior: 24, Mage: 22, Archer: 0, Thief: 11 },
      muz: 7, thr: 3,
      mid: -21, hit: -22, orb: -27, orbitR: 19,
      auraY: -15.5, auraR: 21,
      stars: -63,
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
    }
  };
  var DERIVED_Y = ['mid', 'hit', 'orb', 'auraY', 'stars', 'slashY', 'xY', 'dashY'];
  var lastMIn = null, lastMOut = null;
  // Fill a (partial) metrics object up to a full one. Missing vertical anchors are derived from `vs` (relative to builtin).
  function buildMetrics(m) {
    if (m === lastMIn && lastMOut) return lastMOut;
    var B = BODY_METRICS.builtin, out = {}, k, vs = (m && isFinite(m.vs) && m.vs > 0) ? +m.vs : 1;
    for (k in B) out[k] = B[k];
    out.vs = vs;
    for (var i = 0; i < DERIVED_Y.length; i++) out[DERIVED_Y[i]] = B[DERIVED_Y[i]] * vs;
    out.shield = [B.shield[0], B.shield[1] * vs];
    for (k in m) if (m[k] != null && k !== 'vs') {
      if (k === 'tip') { out.tip = {}; for (var c in B.tip) out.tip[c] = (m.tip && isFinite(m.tip[c])) ? +m.tip[c] : B.tip[c]; }
      else if (Array.isArray(B[k])) { if (Array.isArray(m[k]) && isFinite(m[k][0]) && isFinite(m[k][1])) out[k] = [+m[k][0], +m[k][1]]; }
      else if (typeof B[k] === 'number') { if (isFinite(m[k])) out[k] = +m[k]; }
      else if (typeof B[k] === 'boolean') out[k] = !!m[k];
    }
    out._full = true; lastMIn = m; lastMOut = out;
    return out;
  }
  var CUR = buildMetrics(BODY_METRICS.builtin);   // metrics of the hero being drawn (set per drawHeroAnim / drawEffects call)
  function lookMetrics() { var g = (typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : null); return g && g.AcornLook && g.AcornLook.BODY_METRICS; }
  function legacyMetrics(hero) {
    var m = hero.bodyMetrics;
    if (typeof m === 'string') return buildMetrics(BODY_METRICS[m] || BODY_METRICS.builtin);
    if (m && typeof m === 'object') return buildMetrics(m);
    if (hero.drawBody || hero.bodyRenderer) return buildMetrics(lookMetrics() || BODY_METRICS.samurai);
    return buildMetrics(BODY_METRICS.builtin);
  }
  // Metrics of one hero draw. Without hero.weapon and without a PARTIAL hero.bodyMetrics object (one with no `vs`) this is exactly the
  // old behaviour. A partial object (e.g. { tip: 30 } or { tip: { Warrior: 30 } }) is merged over the hero's default base (the look
  // module's metrics when a body is drawn, else builtin). Tip priority: hero.bodyMetrics.tip > weaponMetrics() / hero.weapon.tip > base.
  function resolveMetricsW(hero, W, cls) {
    var m = hero.bodyMetrics, isObj = !!m && typeof m === 'object', partial = isObj && !Object.prototype.hasOwnProperty.call(m, 'vs');
    if (!W && !partial) return legacyMetrics(hero);
    var base, k, c;
    if (typeof m === 'string') base = Object.prototype.hasOwnProperty.call(BODY_METRICS, m) ? BODY_METRICS[m] : BODY_METRICS.builtin;
    else if (isObj && !partial) base = m;
    else if (hero.drawBody || hero.bodyRenderer) base = lookMetrics() || BODY_METRICS.samurai;
    else base = BODY_METRICS.builtin;
    var raw = {}, bt = {}, explicitSlash = false;
    for (k in base) raw[k] = base[k];
    if (base.tip) for (c in base.tip) bt[c] = base.tip[c];
    var ref = isFinite(bt[cls]) ? +bt[cls] : BODY_METRICS.builtin.tip[cls];
    raw.tip = bt;
    if (W) {
      for (k in W.mx) { raw[k] = W.mx[k]; if (k === 'slashR') explicitSlash = true; }
      var wt = W.tipLen != null ? W.tipLen : (W.god && W.gkind === 'scythe' ? Math.max(ref, GOD_TIP) : null);   // the long-scythe default is only for scythes
      if (wt != null) bt[cls] = wt;
    }
    if (isObj) for (k in m) {
      if (m[k] == null) continue;
      if (k === 'tip') { var t = m.tip; if (typeof t === 'object' && !Array.isArray(t)) { for (c in t) if (isFinite(t[c])) bt[c] = +t[c]; } else { var tn = tipNum(t, cls); if (tn != null) bt[cls] = tn; } }
      else if (partial) { raw[k] = m[k]; if (k === 'slashR') explicitSlash = true; }
    }
    var out = buildMetrics(raw);
    // the Warrior crescent radius follows the blade length so slashes start at the (new) tip
    if (cls === 'Warrior' && !explicitSlash && isFinite(out.tip.Warrior) && Math.abs(out.tip.Warrior - ref) > 0.01) out.slashR = out.slashR * (out.arm + out.tip.Warrior) / (out.arm + ref);
    return out;
  }
  function resolveBodyMetrics(hero) {
    hero = hero || {}; var cls = normClass(hero.class || hero.cls);
    return resolveMetricsW(hero, resolveWeapon(hero, cls), cls);
  }

  // body-local point -> hero-local point (feet origin), mirrors the transforms used when drawing
  function bodyPoint(p, x, y, upper) {
    var c, s, hp = CUR.hip;
    if (upper) {
      x -= hp[0]; y -= hp[1];
      c = Math.cos(p.torso); s = Math.sin(p.torso);
      var nx = x * c - y * s, ny = x * s + y * c;
      x = nx + hp[0] + p.upDx; y = ny + hp[1] + p.upDy;
    }
    if (p.squash != null) y *= p.squash;
    c = Math.cos(p.lean); s = Math.sin(p.lean);
    return [x * c - y * s + p.dx, x * s + y * c + p.dy];
  }
  function handPos(p, back) {
    var sh = back ? CUR.shB : CUR.shF, a = (back ? p.armB : p.armF) + (back ? CUR.offB : CUR.offF);
    return [sh[0] + CUR.arm * Math.sin(a), sh[1] + CUR.arm * Math.cos(a)];
  }
  function tipPos(p, cls) {
    if (p && p.fp) return [p.fp.tip[0], p.fp.tip[1]];   // v13 painted frame
    var h = handPos(p, false), L = CUR.tip[cls];
    return bodyPoint(p, h[0] + L * Math.sin(p.wA), h[1] + L * Math.cos(p.wA), true);
  }


  // ---------------------------------------------------------------- PAINTED FRAME POINTS (v13)
  // The approved set-3 painted heroes (hero-frames.js) carry their own weapon. Every effect anchor (hand, blade / dagger tip, staff orb,
  // bow muzzle, swing pivot) comes from points measured on those frames (hero-points/<class>.json, built by hero-points/work/build.py)
  // instead of the procedural arm. Frame mode is on when hero.frameBody === true (render.js sets it when framesReady(class)),
  // or the caller passes hero.framePoints / opts.framePoints (explicit points for the frame drawn now), or hero.frameIndex (+ hero.frameClip).
  // Paper doll (frameBody false / sheet failed to load): nothing in this block runs, output is exactly v12.
  // generated by hero-points/work/build.py from the approved set-3 frames (do not edit by hand)
  var HERO_FRAME_DATA = {"warrior":{"idle":[1000,-1,1,[-74.0,-227.0,-121.0,-167.0,-75.0,-216.0,null,null,-144.0,-282.0,3.4,-229.3,0,0.0,0.0],[-73.9,-227.6,-120.9,-167.4,-74.9,-216.5,null,null,-143.9,-282.7,3.4,-229.9,0,0.21,-1.23],[-73.9,-228.1,-120.8,-167.8,-74.9,-217.1,null,null,-143.8,-283.4,3.4,-230.4,0,0.42,-2.4],[-73.8,-228.6,-120.7,-168.2,-74.8,-217.5,null,null,-143.7,-284.0,3.4,-230.9,0,0.6,-3.47],[-73.8,-229.0,-120.6,-168.5,-74.8,-217.9,null,null,-143.6,-284.5,3.4,-231.3,0,0.76,-4.39],[-73.7,-229.4,-120.6,-168.7,-74.7,-218.2,null,null,-143.5,-284.9,3.4,-231.7,0,0.89,-5.11],[-73.7,-229.6,-120.5,-168.9,-74.7,-218.5,null,null,-143.5,-285.2,3.4,-231.9,0,0.97,-5.61],[-73.7,-229.7,-120.5,-169.0,-74.7,-218.6,null,null,-143.4,-285.4,3.4,-232.0,0,1.02,-5.87],[-73.7,-229.7,-120.5,-169.0,-74.7,-218.6,null,null,-143.4,-285.4,3.4,-232.0,0,1.02,-5.87],[-73.7,-229.6,-120.5,-168.9,-74.7,-218.5,null,null,-143.5,-285.2,3.4,-231.9,0,0.97,-5.61],[-73.7,-229.4,-120.6,-168.7,-74.7,-218.2,null,null,-143.5,-284.9,3.4,-231.7,0,0.89,-5.11],[-73.8,-229.0,-120.6,-168.5,-74.8,-217.9,null,null,-143.6,-284.5,3.4,-231.3,0,0.76,-4.39],[-73.8,-229.6,-121.7,-170.2,-74.8,-218.5,null,null,-143.7,-285.0,3.2,-232.0,0,0.6,-3.47],[-73.9,-230.1,-122.8,-171.8,-74.9,-219.1,null,null,-143.8,-286.4,2.8,-232.7,0,0.42,-2.4],[-73.9,-221.6,-119.9,-162.4,-74.9,-210.5,null,null,-142.9,-276.7,3.8,-224.3,0,0.21,-1.23],[-74.0,-222.0,-120.0,-163.0,-75.0,-211.0,null,null,-143.0,-277.0,3.8,-224.6,0,0.0,0.0],[-74.1,-221.4,-120.1,-162.6,-75.1,-210.5,null,null,-143.1,-276.3,3.8,-224.0,0,-0.21,1.23],[-74.1,-220.9,-120.2,-162.2,-75.1,-210.0,null,null,-143.2,-275.6,3.8,-223.5,0,-0.42,2.4],[-74.2,-220.4,-120.3,-161.8,-75.2,-209.5,null,null,-143.3,-275.0,3.8,-223.0,0,-0.6,3.47],[-74.2,-220.0,-120.4,-161.5,-75.2,-209.1,null,null,-143.4,-274.5,3.8,-222.6,0,-0.76,4.39],[-74.3,-219.7,-120.4,-161.3,-75.3,-208.8,null,null,-143.5,-274.1,3.8,-222.3,0,-0.89,5.11],[-74.3,-219.5,-120.5,-161.1,-75.3,-208.6,null,null,-143.5,-273.8,3.8,-222.0,0,-0.97,5.61],[-74.3,-219.3,-120.5,-161.1,-75.3,-208.5,null,null,-143.6,-273.7,3.8,-221.9,0,-1.02,5.87],[-74.3,-219.3,-120.5,-161.1,-75.3,-208.5,null,null,-143.6,-273.7,3.8,-221.9,0,-1.02,5.87],[-74.3,-219.5,-120.5,-161.1,-75.3,-208.6,null,null,-143.5,-273.8,3.8,-222.0,0,-0.97,5.61],[-74.3,-219.7,-120.4,-161.3,-75.3,-208.8,null,null,-143.5,-274.1,3.8,-222.3,0,-0.89,5.11],[-74.2,-220.0,-120.4,-161.5,-75.2,-209.1,null,null,-143.4,-274.5,3.8,-222.6,0,-0.76,4.39],[-74.2,-219.4,-120.3,-160.9,-75.2,-208.5,null,null,-143.3,-274.1,3.8,-222.1,0,-0.6,3.47],[-74.1,-227.9,-123.2,-170.2,-75.1,-216.9,null,null,-144.2,-283.6,2.8,-230.5,0,-0.42,2.4],[-74.1,-227.4,-122.1,-168.6,-75.1,-216.5,null,null,-144.1,-282.3,3.2,-229.8,0,-0.21,1.23]],"walk":[800.0,-1,1,[-37.1,-279.0,-104.1,-231.0,-36.1,-263.0,null,null,-92.1,-309.0,12.5,-171.4,0,0.0,0.0],[-47.9,-279.0,-114.9,-231.0,-46.9,-263.0,null,null,-102.9,-309.0,1.7,-171.4,0,0.0,0.0],[-20.2,-262.0,-88.2,-211.0,-19.2,-245.0,null,null,-77.2,-289.0,25.4,-153.4,0,0.0,0.0],[-30.9,-262.0,-99.0,-211.0,-29.9,-245.0,null,null,-88.0,-289.0,14.6,-153.4,0,0.0,0.0],[-41.7,-262.0,-109.7,-211.0,-40.7,-245.0,null,null,-98.7,-289.0,3.9,-153.4,0,0.0,0.0],[-52.4,-262.0,-120.4,-211.0,-51.4,-245.0,null,null,-109.4,-289.0,-6.8,-153.4,0,0.0,0.0],[-19.2,-306.0,-88.2,-257.0,-18.2,-289.0,null,null,-77.2,-336.0,30.4,-194.4,0,0.0,0.0],[-30.0,-306.0,-99.0,-257.0,-29.0,-289.0,null,null,-88.0,-336.0,19.6,-194.4,0,0.0,0.0],[-40.7,-306.0,-109.7,-257.0,-39.7,-289.0,null,null,-98.7,-336.0,8.9,-194.4,0,0.0,0.0],[-51.4,-306.0,-120.4,-257.0,-50.4,-289.0,null,null,-109.4,-336.0,-1.8,-194.4,0,0.0,0.0],[-33.1,-308.0,-102.1,-259.0,-32.1,-292.0,null,null,-91.1,-337.0,16.5,-197.4,0,0.0,0.0],[-43.9,-308.0,-112.9,-259.0,-42.9,-292.0,null,null,-101.9,-337.0,5.7,-197.4,0,0.0,0.0],[-37.1,-279.0,-104.1,-231.0,-36.1,-263.0,null,null,-92.1,-309.0,12.5,-171.4,0,0.0,0.0],[-47.9,-279.0,-114.9,-231.0,-46.9,-263.0,null,null,-102.9,-309.0,1.7,-171.4,0,0.0,0.0],[-20.2,-262.0,-88.2,-211.0,-19.2,-245.0,null,null,-77.2,-289.0,25.4,-153.4,0,0.0,0.0],[-30.9,-262.0,-99.0,-211.0,-29.9,-245.0,null,null,-88.0,-289.0,14.6,-153.4,0,0.0,0.0],[-41.7,-262.0,-109.7,-211.0,-40.7,-245.0,null,null,-98.7,-289.0,3.9,-153.4,0,0.0,0.0],[-52.4,-262.0,-120.4,-211.0,-51.4,-245.0,null,null,-109.4,-289.0,-6.8,-153.4,0,0.0,0.0],[-19.2,-306.0,-88.2,-257.0,-18.2,-289.0,null,null,-77.2,-336.0,30.4,-194.4,0,0.0,0.0],[-30.0,-306.0,-99.0,-257.0,-29.0,-289.0,null,null,-88.0,-336.0,19.6,-194.4,0,0.0,0.0],[-40.7,-306.0,-109.7,-257.0,-39.7,-289.0,null,null,-98.7,-336.0,8.9,-194.4,0,0.0,0.0],[-51.4,-306.0,-120.4,-257.0,-50.4,-289.0,null,null,-109.4,-336.0,-1.8,-194.4,0,0.0,0.0],[-33.1,-308.0,-102.1,-259.0,-32.1,-292.0,null,null,-91.1,-337.0,16.5,-197.4,0,0.0,0.0],[-43.9,-308.0,-112.9,-259.0,-42.9,-292.0,null,null,-101.9,-337.0,5.7,-197.4,0,0.0,0.0]],"attack":[500,5,0,[11.0,-254.0,10.0,-414.0,-50.0,-217.0,null,null,74.0,-404.0,2.5,-210.8,0,0.0,0.0],[9.9,-253.1,8.3,-412.5,-51.1,-216.0,null,null,72.5,-402.7,1.5,-210.0,0,-2.35,2.75],[7.7,-251.2,5.0,-409.4,-53.4,-214.0,null,null,69.6,-400.2,-0.4,-208.4,0,-7.0,8.26],[6.6,-250.3,3.4,-407.9,-54.5,-213.0,null,null,68.2,-398.9,-1.4,-207.7,0,-9.3,11.04],[79.9,-207.7,145.1,-250.9,63.9,-201.7,null,null,173.9,-201.2,33.9,-192.5,0,2.17,-6.03],[83.7,-206.0,149.3,-248.4,67.6,-200.2,null,null,177.6,-198.7,37.6,-191.2,0,6.5,-5.77],[85.6,-204.6,151.3,-246.5,69.5,-198.9,null,null,179.5,-197.0,39.4,-190.1,0,8.62,-4.39],[44.1,-175.3,-57.4,-90.1,-1.3,-209.1,null,null,39.5,-87.4,20.8,-169.3,0,8.62,-4.39],[43.2,-175.4,-58.1,-89.9,-2.3,-209.1,null,null,38.9,-87.5,19.9,-169.4,0,7.36,-3.76],[41.0,-175.7,-59.7,-89.5,-4.7,-209.1,null,null,37.3,-87.7,17.8,-169.5,0,4.31,-2.22],[38.9,-175.9,-61.3,-89.2,-7.0,-209.0,null,null,35.7,-87.9,15.7,-169.6,0,1.26,-0.66],[38.0,-176.0,-62.0,-89.0,-8.0,-209.0,null,null,35.0,-88.0,14.8,-169.6,0,0.0,0.0],[-73.0,-227.0,-120.0,-167.0,-74.0,-216.0,null,null,-143.0,-282.0,4.4,-229.3,0,0.0,0.0],[-73.5,-227.0,-120.5,-167.0,-74.5,-216.0,null,null,-143.5,-282.0,3.9,-229.3,0,0.0,0.0],[-74.0,-227.0,-121.0,-167.0,-75.0,-216.0,null,null,-144.0,-282.0,3.4,-229.3,0,0.0,0.0]],"skill":[600,7,0,[11.0,-254.0,10.0,-414.0,-50.0,-217.0,null,null,74.0,-404.0,2.5,-210.8,0,0.0,0.0],[11.0,-253.3,10.0,-412.8,-50.1,-216.4,null,null,74.1,-402.8,2.5,-210.2,0,-0.37,1.44],[11.1,-251.5,10.1,-409.9,-50.3,-214.8,null,null,74.4,-400.0,2.5,-208.7,0,-1.28,4.92],[11.1,-249.7,10.1,-406.9,-50.4,-213.3,null,null,74.6,-397.1,2.5,-207.2,0,-2.19,8.4],[11.1,-248.9,10.1,-405.7,-50.5,-212.7,null,null,74.7,-395.9,2.5,-206.6,0,-2.56,9.84],[65.0,-178.0,155.0,-204.0,40.0,-189.0,null,null,132.0,-170.0,20.3,-165.5,0,0.0,0.0],[65.6,-180.2,156.3,-206.4,40.3,-191.3,null,null,133.1,-172.1,20.5,-167.6,0,-2.19,-4.21],[66.0,-182.1,157.5,-208.6,40.6,-193.3,null,null,134.1,-174.0,20.6,-169.4,0,-4.11,-7.91],[66.4,-183.6,158.4,-210.1,40.9,-194.8,null,null,134.9,-175.4,20.7,-170.8,0,-5.54,-10.65],[66.6,-184.4,158.8,-211.0,41.0,-195.6,null,null,135.2,-176.2,20.8,-171.5,0,-6.3,-12.11],[66.6,-184.4,158.8,-211.0,41.0,-195.6,null,null,135.2,-176.2,20.8,-171.5,0,-6.3,-12.11],[66.4,-183.6,158.4,-210.1,40.9,-194.8,null,null,134.9,-175.4,20.7,-170.8,0,-5.54,-10.65],[66.0,-182.1,157.5,-208.6,40.6,-193.3,null,null,134.1,-174.0,20.6,-169.4,0,-4.11,-7.91],[65.6,-180.2,156.3,-206.4,40.3,-191.3,null,null,133.1,-172.1,20.5,-167.6,0,-2.19,-4.21],[65.0,-178.0,155.0,-204.0,40.0,-189.0,null,null,132.0,-170.0,20.3,-165.5,0,0.0,0.0],[-74.0,-227.0,-121.0,-167.0,-75.0,-216.0,null,null,-144.0,-282.0,3.4,-229.3,0,0.0,0.0],[-74.0,-227.0,-121.0,-167.0,-75.0,-216.0,null,null,-144.0,-282.0,3.4,-229.3,0,0.0,0.0],[-74.0,-227.0,-121.0,-167.0,-75.0,-216.0,null,null,-144.0,-282.0,3.4,-229.3,0,0.0,0.0]],"jump":[500,-1,0,[-77.0,-215.6,-125.8,-158.6,-78.0,-205.2,null,null,-149.8,-267.9,3.5,-217.8,0,-10.24,24.6],[-75.5,-220.2,-123.4,-162.0,-76.5,-209.5,null,null,-146.9,-273.5,3.5,-222.4,0,-5.12,14.76],[39.0,-268.2,-20.0,-386.2,8.0,-243.2,null,null,44.0,-377.2,-14.7,-193.8,0,0.0,0.0],[39.0,-290.8,-20.0,-408.8,8.0,-265.8,null,null,44.0,-399.8,-14.7,-216.4,0,0.0,0.0],[39.0,-308.4,-20.0,-426.4,8.0,-283.4,null,null,44.0,-417.4,-14.7,-234.0,0,0.0,0.0],[39.0,-321.0,-20.0,-439.0,8.0,-296.0,null,null,44.0,-430.0,-14.7,-246.6,0,0.0,0.0],[39.0,-328.5,-20.0,-446.5,8.0,-303.5,null,null,44.0,-437.5,-14.7,-254.1,0,0.0,0.0],[39.0,-331.0,-20.0,-449.0,8.0,-306.0,null,null,44.0,-440.0,-14.7,-256.6,0,0.0,0.0],[39.0,-328.5,-20.0,-446.5,8.0,-303.5,null,null,44.0,-437.5,-14.7,-254.1,0,0.0,0.0],[39.0,-321.0,-20.0,-439.0,8.0,-296.0,null,null,44.0,-430.0,-14.7,-246.6,0,0.0,0.0],[39.0,-308.4,-20.0,-426.4,8.0,-283.4,null,null,44.0,-417.4,-14.7,-234.0,0,0.0,0.0],[39.0,-290.8,-20.0,-408.8,8.0,-265.8,null,null,44.0,-399.8,-14.7,-216.4,0,0.0,0.0],[39.0,-268.2,-20.0,-386.2,8.0,-243.2,null,null,44.0,-377.2,-14.7,-193.8,0,0.0,0.0],[-77.7,-213.4,-127.1,-157.0,-78.8,-203.0,null,null,-151.2,-265.1,3.6,-215.5,0,-12.8,29.52],[-75.5,-222.5,-123.4,-163.7,-76.5,-211.7,null,null,-146.9,-276.4,3.5,-224.7,0,-5.12,9.84]],"training/idle":[1000,-1,1,[-74.0,-230.0,-181.0,-277.0,-75.0,-243.0,null,null,-146.0,-332.0,6.8,-236.4,0,0.0,0.0],[-73.9,-230.6,-180.8,-277.7,-74.9,-243.6,null,null,-145.9,-332.8,6.8,-237.0,0,0.21,-1.23],[-73.9,-231.1,-180.7,-278.4,-74.9,-244.2,null,null,-145.8,-333.6,6.8,-237.6,0,0.42,-2.4],[-73.8,-231.6,-180.6,-279.0,-74.8,-244.7,null,null,-145.7,-334.3,6.8,-238.1,0,0.6,-3.47],[-73.8,-232.1,-180.5,-279.5,-74.8,-245.2,null,null,-145.6,-335.0,6.8,-238.5,0,0.76,-4.39],[-73.7,-232.4,-180.4,-279.9,-74.7,-245.5,null,null,-145.5,-335.5,6.8,-238.9,0,0.89,-5.11],[-73.7,-232.6,-180.3,-280.2,-74.7,-245.8,null,null,-145.4,-335.8,6.8,-239.1,0,0.97,-5.61],[-73.7,-232.7,-180.3,-280.3,-74.7,-245.9,null,null,-145.4,-336.0,6.8,-239.2,0,1.02,-5.87],[-73.7,-232.7,-180.3,-280.3,-74.7,-245.9,null,null,-145.4,-336.0,6.8,-239.2,0,1.02,-5.87],[-73.7,-232.6,-180.3,-280.2,-74.7,-245.8,null,null,-145.4,-335.8,6.8,-239.1,0,0.97,-5.61],[-73.7,-232.4,-180.4,-279.9,-74.7,-245.5,null,null,-145.5,-335.5,6.8,-238.9,0,0.89,-5.11],[-73.8,-232.1,-180.5,-279.5,-74.8,-245.2,null,null,-145.6,-335.0,6.8,-238.5,0,0.76,-4.39],[-72.8,-232.6,-180.6,-282.0,-73.8,-246.7,null,null,-144.7,-337.4,7.2,-239.1,0,0.6,-3.47],[-71.9,-234.1,-179.7,-285.4,-72.9,-247.2,null,null,-143.8,-338.6,7.7,-239.1,0,0.42,-2.4],[-78.9,-222.6,-182.8,-259.6,-80.9,-235.6,null,null,-148.9,-321.8,3.7,-234.0,0,0.21,-1.23],[-78.0,-224.0,-182.0,-263.0,-80.0,-237.0,null,null,-149.0,-322.0,4.3,-234.0,0,0.0,0.0],[-78.1,-223.4,-182.2,-262.3,-80.1,-236.4,null,null,-149.1,-321.2,4.3,-233.4,0,-0.21,1.23],[-78.1,-222.9,-182.3,-261.7,-80.1,-235.8,null,null,-149.2,-320.4,4.3,-232.9,0,-0.42,2.4],[-78.2,-222.4,-182.4,-261.1,-80.2,-235.3,null,null,-149.4,-319.7,4.3,-232.3,0,-0.6,3.47],[-78.2,-222.0,-182.5,-260.7,-80.2,-234.9,null,null,-149.4,-319.1,4.3,-231.9,0,-0.76,4.39],[-78.3,-221.7,-182.6,-260.3,-80.3,-234.5,null,null,-149.5,-318.7,4.3,-231.6,0,-0.89,5.11],[-78.3,-221.4,-182.7,-260.0,-80.3,-234.3,null,null,-149.6,-318.3,4.3,-231.3,0,-0.97,5.61],[-78.3,-221.3,-182.7,-259.9,-80.3,-234.2,null,null,-149.6,-318.2,4.3,-231.2,0,-1.02,5.87],[-78.3,-221.3,-182.7,-259.9,-80.3,-234.2,null,null,-149.6,-318.2,4.3,-231.2,0,-1.02,5.87],[-78.3,-221.4,-182.7,-260.0,-80.3,-234.3,null,null,-149.6,-318.3,4.3,-231.3,0,-0.97,5.61],[-78.3,-221.7,-182.6,-260.3,-80.3,-234.5,null,null,-149.5,-318.7,4.3,-231.6,0,-0.89,5.11],[-78.2,-222.0,-182.5,-260.7,-80.2,-234.9,null,null,-149.4,-319.1,4.3,-231.9,0,-0.76,4.39],[-79.2,-220.4,-183.4,-257.2,-81.2,-233.3,null,null,-149.4,-318.7,3.7,-231.8,0,-0.6,3.47],[-72.1,-231.9,-180.3,-282.6,-73.1,-244.8,null,null,-144.2,-335.4,7.7,-236.7,0,-0.42,2.4],[-73.1,-230.4,-181.2,-279.3,-74.1,-244.4,null,null,-145.1,-334.2,7.2,-236.8,0,-0.21,1.23]],"training/attack":[500,5,0,[-54.0,-299.0,-157.0,-274.0,-25.0,-243.0,null,null,-126.0,-370.0,33.6,-224.3,0,0.0,0.0],[-55.4,-297.7,-158.6,-272.4,-26.2,-242.0,null,null,-127.9,-368.2,32.7,-223.6,0,-2.35,2.75],[-58.2,-295.0,-161.8,-269.2,-28.5,-240.0,null,null,-131.5,-364.5,30.8,-222.1,0,-7.0,8.26],[-59.6,-293.7,-163.3,-267.7,-29.6,-239.0,null,null,-133.3,-362.6,29.8,-221.4,0,-9.3,11.04],[92.2,-271.3,83.8,-184.5,64.1,-254.2,null,null,146.0,-228.6,13.9,-220.6,0,2.17,-6.03],[96.5,-269.1,87.4,-182.8,68.3,-252.4,null,null,150.0,-226.2,17.8,-219.4,0,6.5,-5.77],[98.7,-267.4,89.2,-181.5,70.4,-250.9,null,null,151.9,-224.5,19.7,-218.3,0,8.62,-4.39],[7.5,-145.0,68.5,-142.9,25.2,-239.7,null,null,12.8,-158.9,-8.9,-214.2,0,8.62,-4.39],[6.7,-145.0,67.7,-143.1,24.1,-239.7,null,null,11.9,-158.9,-9.9,-214.1,0,7.36,-3.76],[4.8,-145.0,65.8,-143.5,21.6,-239.8,null,null,9.9,-158.9,-12.2,-214.0,0,4.31,-2.22],[2.8,-145.0,63.8,-143.8,19.1,-240.0,null,null,7.8,-159.0,-14.6,-213.9,0,1.26,-0.66],[2.0,-145.0,63.0,-144.0,18.0,-240.0,null,null,7.0,-159.0,-15.6,-213.9,0,0.0,0.0],[-73.0,-230.0,-180.0,-277.0,-74.0,-243.0,null,null,-145.0,-332.0,7.8,-236.4,0,0.0,0.0],[-73.5,-230.0,-180.5,-277.0,-74.5,-243.0,null,null,-145.5,-332.0,7.3,-236.4,0,0.0,0.0],[-74.0,-230.0,-181.0,-277.0,-75.0,-243.0,null,null,-146.0,-332.0,6.8,-236.4,0,0.0,0.0]],"jump17":[200.0,-1,1,[40.9,-174,-100.1,-233,40.9,-162,null,null,-48.1,-365,6.3,-135.9,0,0.0,0.0],[-77.4,-227.0,-124.4,-167.0,-78.4,-216.0,null,null,-147.4,-282.0,-0.0,-229.3,0,0.0,0.0],[58.9,-340,-97.1,-300,58.9,-328,null,null,-45.1,-432,11.7,-218.8,0,0.0,0.0],[58.9,-340,-97.1,-300,58.9,-328,null,null,-45.1,-432,11.7,-218.8,0,0.0,0.0],[42.9,-212,-103.1,-248,42.9,-200,null,null,-47.1,-372,9.0,-163.8,0,0.0,0.0],[-37.1,-279.0,-104.1,-231.0,-36.1,-263.0,null,null,-92.1,-309.0,12.5,-171.4,0,0.0,0.0]]},"mage":{"idle":[1000,-1,1,[-89.0,-234.0,-105.5,-384.7,null,null,null,null,null,null,6.2,-247.1,0,0.0,0.0],[-88.9,-234.6,-105.4,-385.7,null,null,null,null,null,null,6.2,-247.7,0,0.21,-1.23],[-88.9,-235.1,-105.3,-386.6,null,null,null,null,null,null,6.2,-248.3,0,0.42,-2.4],[-88.8,-235.7,-105.3,-387.4,null,null,null,null,null,null,6.2,-248.8,0,0.6,-3.47],[-88.7,-236.1,-105.2,-388.1,null,null,null,null,null,null,6.2,-249.3,0,0.76,-4.39],[-88.7,-236.4,-105.1,-388.7,null,null,null,null,null,null,6.2,-249.7,0,0.89,-5.11],[-88.7,-236.7,-105.1,-389.1,null,null,null,null,null,null,6.2,-249.9,0,0.97,-5.61],[-88.6,-236.8,-105.1,-389.3,null,null,null,null,null,null,6.2,-250.1,0,1.02,-5.87],[-88.6,-236.8,-105.1,-389.3,null,null,null,null,null,null,6.2,-250.1,0,1.02,-5.87],[-88.7,-236.7,-105.1,-389.1,null,null,null,null,null,null,6.2,-249.9,0,0.97,-5.61],[-88.7,-236.4,-105.1,-388.7,null,null,null,null,null,null,6.2,-249.7,0,0.89,-5.11],[-88.7,-236.1,-105.2,-388.1,null,null,null,null,null,null,6.2,-249.3,0,0.76,-4.39],[-88.8,-233.6,-106.2,-387.4,null,null,null,null,null,null,7.0,-249.8,0,0.6,-3.47],[-88.9,-231.1,-107.3,-385.6,null,null,null,null,null,null,7.9,-250.2,0,0.42,-2.4],[-88.9,-245.6,-99.4,-386.7,null,null,null,null,null,null,1.5,-243.0,0,0.21,-1.23],[-89.0,-243.0,-100.5,-385.7,null,null,null,null,null,null,2.5,-243.4,0,0.0,0.0],[-89.1,-242.4,-100.6,-384.7,null,null,null,null,null,null,2.5,-242.8,0,-0.21,1.23],[-89.1,-241.8,-100.7,-383.8,null,null,null,null,null,null,2.5,-242.2,0,-0.42,2.4],[-89.2,-241.3,-100.7,-383.0,null,null,null,null,null,null,2.5,-241.7,0,-0.6,3.47],[-89.3,-240.8,-100.8,-382.3,null,null,null,null,null,null,2.5,-241.2,0,-0.76,4.39],[-89.3,-240.5,-100.8,-381.7,null,null,null,null,null,null,2.5,-240.9,0,-0.89,5.11],[-89.3,-240.2,-100.9,-381.3,null,null,null,null,null,null,2.5,-240.6,0,-0.97,5.61],[-89.4,-240.1,-100.9,-381.1,null,null,null,null,null,null,2.5,-240.5,0,-1.02,5.87],[-89.4,-240.1,-100.9,-381.1,null,null,null,null,null,null,2.5,-240.5,0,-1.02,5.87],[-89.3,-240.2,-100.9,-381.3,null,null,null,null,null,null,2.5,-240.6,0,-0.97,5.61],[-89.3,-240.5,-100.8,-381.7,null,null,null,null,null,null,2.5,-240.9,0,-0.89,5.11],[-89.3,-240.8,-100.8,-382.3,null,null,null,null,null,null,2.5,-241.2,0,-0.76,4.39],[-89.2,-243.3,-99.7,-383.0,null,null,null,null,null,null,1.5,-240.7,0,-0.6,3.47],[-89.1,-228.9,-107.7,-381.8,null,null,null,null,null,null,7.9,-247.8,0,-0.42,2.4],[-89.1,-231.4,-106.6,-383.7,null,null,null,null,null,null,7.0,-247.4,0,-0.21,1.23]],"walk":[800.0,-1,1,[-70.6,-210.4,-103.1,-351.7,null,null,null,null,null,null,1.6,-233.5,0,0.0,0.0],[-80.2,-186.8,-116.7,-326.6,null,null,null,null,null,null,-15.0,-214.6,0,0.0,0.0],[-95.6,-186.8,-132.1,-326.6,null,null,null,null,null,null,-30.4,-214.6,0,0.0,0.0],[-110.9,-186.8,-147.4,-326.6,null,null,null,null,null,null,-45.7,-214.6,0,0.0,0.0],[-38.0,-238.4,-61.5,-376.9,null,null,null,null,null,null,27.1,-263.6,0,0.0,0.0],[-53.4,-238.4,-76.9,-376.9,null,null,null,null,null,null,11.8,-263.6,0,0.0,0.0],[-68.8,-238.4,-92.2,-376.9,null,null,null,null,null,null,-3.6,-263.6,0,0.0,0.0],[-84.1,-238.4,-107.6,-376.9,null,null,null,null,null,null,-18.9,-263.6,0,0.0,0.0],[-99.5,-238.4,-123.0,-376.9,null,null,null,null,null,null,-34.3,-263.6,0,0.0,0.0],[-51.7,-222.6,-81.2,-357.6,null,null,null,null,null,null,12.5,-257.6,0,0.0,0.0],[-67.0,-222.6,-96.5,-357.6,null,null,null,null,null,null,-2.8,-257.6,0,0.0,0.0],[-82.4,-222.6,-111.9,-357.6,null,null,null,null,null,null,-18.2,-257.6,0,0.0,0.0],[-70.6,-210.4,-103.1,-351.7,null,null,null,null,null,null,1.6,-233.5,0,0.0,0.0],[-80.2,-186.8,-116.7,-326.6,null,null,null,null,null,null,-15.0,-214.6,0,0.0,0.0],[-95.6,-186.8,-132.1,-326.6,null,null,null,null,null,null,-30.4,-214.6,0,0.0,0.0],[-110.9,-186.8,-147.4,-326.6,null,null,null,null,null,null,-45.7,-214.6,0,0.0,0.0],[-38.0,-238.4,-61.5,-376.9,null,null,null,null,null,null,27.1,-263.6,0,0.0,0.0],[-53.4,-238.4,-76.9,-376.9,null,null,null,null,null,null,11.8,-263.6,0,0.0,0.0],[-68.8,-238.4,-92.2,-376.9,null,null,null,null,null,null,-3.6,-263.6,0,0.0,0.0],[-84.1,-238.4,-107.6,-376.9,null,null,null,null,null,null,-18.9,-263.6,0,0.0,0.0],[-99.5,-238.4,-123.0,-376.9,null,null,null,null,null,null,-34.3,-263.6,0,0.0,0.0],[-51.7,-222.6,-81.2,-357.6,null,null,null,null,null,null,12.5,-257.6,0,0.0,0.0],[-67.0,-222.6,-96.5,-357.6,null,null,null,null,null,null,-2.8,-257.6,0,0.0,0.0],[-82.4,-222.6,-111.9,-357.6,null,null,null,null,null,null,-18.2,-257.6,0,0.0,0.0]],"attack":[500,5,0,[-85.0,-252.0,-108.1,-397.0,null,null,null,null,null,null,6.5,-242.4,0,0.0,0.0],[-86.3,-250.8,-110.0,-395.1,null,null,null,null,null,null,5.4,-241.5,0,-2.35,2.75],[-89.0,-248.3,-113.8,-391.4,null,null,null,null,null,null,3.3,-239.7,0,-7.0,8.26],[-90.3,-247.0,-115.6,-389.5,null,null,null,null,null,null,2.2,-238.8,0,-9.3,11.04],[46.0,-236.1,144.6,-318.5,null,null,null,null,null,null,6.1,-242.9,0,2.17,-6.03],[50.1,-234.6,149.3,-315.7,null,null,null,null,null,null,10.2,-241.6,0,6.5,-5.77],[52.1,-233.2,151.7,-313.5,null,null,null,null,null,null,12.2,-240.4,0,8.62,-4.39],[-76.8,-238.4,-90.0,-392.4,null,null,null,null,null,null,14.2,-246.9,0,8.62,-4.39],[-77.9,-238.2,-91.4,-392.2,null,null,null,null,null,null,13.1,-246.9,0,7.36,-3.76],[-80.4,-237.7,-94.9,-391.6,null,null,null,null,null,null,10.6,-246.9,0,4.31,-2.22],[-83.0,-237.2,-98.4,-391.0,null,null,null,null,null,null,8.0,-247.0,0,1.26,-0.66],[-84.0,-237.0,-99.8,-390.7,null,null,null,null,null,null,6.9,-247.0,0,0.0,0.0],[-88.0,-234.0,-104.5,-384.7,null,null,null,null,null,null,7.2,-247.1,0,0.0,0.0],[-88.5,-234.0,-105.0,-384.7,null,null,null,null,null,null,6.7,-247.1,0,0.0,0.0],[-89.0,-234.0,-105.5,-384.7,null,null,null,null,null,null,6.2,-247.1,0,0.0,0.0]],"skill":[600,7,0,[-85.0,-252.0,-108.1,-397.0,null,null,null,null,null,null,6.5,-242.4,0,0.0,0.0],[-85.1,-251.3,-108.3,-395.8,null,null,null,null,null,null,6.5,-241.7,0,-0.37,1.44],[-85.4,-249.5,-108.6,-393.0,null,null,null,null,null,null,6.5,-240.0,0,-1.28,4.92],[-85.7,-247.7,-109.0,-390.2,null,null,null,null,null,null,6.6,-238.3,0,-2.19,8.4],[-85.8,-247.0,-109.2,-389.1,null,null,null,null,null,null,6.6,-237.6,0,-2.56,9.84],[-56.0,-340.0,-79.8,-465.2,-31.0,-244.0,null,null,null,null,15.8,-240.3,0,0.0,0.0],[-56.5,-343.6,-80.5,-469.9,-31.3,-246.8,null,null,null,null,15.9,-243.0,0,-2.19,-4.21],[-56.9,-346.7,-81.1,-474.0,-31.5,-249.2,null,null,null,null,16.1,-245.4,0,-4.11,-7.91],[-57.2,-349.1,-81.5,-477.0,-31.7,-251.0,null,null,null,null,16.1,-247.2,0,-5.54,-10.65],[-57.4,-350.3,-81.8,-478.6,-31.8,-252.0,null,null,null,null,16.2,-248.2,0,-6.3,-12.11],[-57.4,-350.3,-81.8,-478.6,-31.8,-252.0,null,null,null,null,16.2,-248.2,0,-6.3,-12.11],[-57.2,-349.1,-81.5,-477.0,-31.7,-251.0,null,null,null,null,16.1,-247.2,0,-5.54,-10.65],[-56.9,-346.7,-81.1,-474.0,-31.5,-249.2,null,null,null,null,16.1,-245.4,0,-4.11,-7.91],[-56.5,-343.6,-80.5,-469.9,-31.3,-246.8,null,null,null,null,15.9,-243.0,0,-2.19,-4.21],[-56.0,-340.0,-79.8,-465.2,-31.0,-244.0,null,null,null,null,15.8,-240.3,0,0.0,0.0],[-89.0,-234.0,-105.5,-384.7,null,null,null,null,null,null,6.2,-247.1,0,0.0,0.0],[-89.0,-234.0,-105.5,-384.7,null,null,null,null,null,null,6.2,-247.1,0,0.0,0.0],[-89.0,-234.0,-105.5,-384.7,null,null,null,null,null,null,6.2,-247.1,0,0.0,0.0]],"jump":[500,-1,0,[-92.6,-222.3,-109.7,-365.5,null,null,null,null,null,null,6.4,-234.7,0,-10.24,24.6],[-90.8,-227.0,-107.6,-373.2,null,null,null,null,null,null,6.3,-239.7,0,-5.12,14.76],[47.0,-244.2,112.1,-344.0,null,null,null,null,null,null,-6.9,-224.2,0,0.0,0.0],[47.0,-266.8,112.1,-366.6,null,null,null,null,null,null,-6.9,-246.8,0,0.0,0.0],[47.0,-284.4,112.1,-384.2,null,null,null,null,null,null,-6.9,-264.4,0,0.0,0.0],[47.0,-297.0,112.1,-396.8,null,null,null,null,null,null,-6.9,-277.0,0,0.0,0.0],[47.0,-304.5,112.1,-404.3,null,null,null,null,null,null,-6.9,-284.5,0,0.0,0.0],[47.0,-307.0,112.1,-406.8,null,null,null,null,null,null,-6.9,-287.0,0,0.0,0.0],[47.0,-304.5,112.1,-404.3,null,null,null,null,null,null,-6.9,-284.5,0,0.0,0.0],[47.0,-297.0,112.1,-396.8,null,null,null,null,null,null,-6.9,-277.0,0,0.0,0.0],[47.0,-284.4,112.1,-384.2,null,null,null,null,null,null,-6.9,-264.4,0,0.0,0.0],[47.0,-266.8,112.1,-366.6,null,null,null,null,null,null,-6.9,-246.8,0,0.0,0.0],[47.0,-244.2,112.1,-344.0,null,null,null,null,null,null,-6.9,-224.2,0,0.0,0.0],[-93.5,-220.0,-110.8,-361.6,null,null,null,null,null,null,6.5,-232.3,0,-12.8,29.52],[-90.8,-229.3,-107.6,-377.0,null,null,null,null,null,null,6.3,-242.2,0,-5.12,9.84]],"training/idle":[1000,-1,1,[-74.0,-242.0,-88.4,-363.1,null,null,null,null,null,null,5.6,-249.4,0,0.0,0.0],[-73.9,-242.6,-88.3,-364.0,null,null,null,null,null,null,5.6,-250.0,0,0.21,-1.23],[-73.9,-243.2,-88.3,-364.9,null,null,null,null,null,null,5.6,-250.6,0,0.42,-2.4],[-73.8,-243.7,-88.2,-365.7,null,null,null,null,null,null,5.6,-251.2,0,0.6,-3.47],[-73.8,-244.2,-88.1,-366.3,null,null,null,null,null,null,5.6,-251.6,0,0.76,-4.39],[-73.7,-244.5,-88.1,-366.9,null,null,null,null,null,null,5.6,-252.0,0,0.89,-5.11],[-73.7,-244.8,-88.1,-367.2,null,null,null,null,null,null,5.6,-252.2,0,0.97,-5.61],[-73.7,-244.9,-88.0,-367.4,null,null,null,null,null,null,5.6,-252.4,0,1.02,-5.87],[-73.7,-244.9,-88.0,-367.4,null,null,null,null,null,null,5.6,-252.4,0,1.02,-5.87],[-73.7,-244.8,-88.1,-367.2,null,null,null,null,null,null,5.6,-252.2,0,0.97,-5.61],[-73.7,-244.5,-88.1,-366.9,null,null,null,null,null,null,5.6,-252.0,0,0.89,-5.11],[-73.8,-244.2,-88.1,-366.3,null,null,null,null,null,null,5.6,-251.6,0,0.76,-4.39],[-74.8,-243.7,-89.2,-363.6,null,null,null,null,null,null,8.5,-251.6,0,0.6,-3.47],[-74.9,-243.2,-89.3,-361.9,null,null,null,null,null,null,10.2,-250.6,0,0.42,-2.4],[-70.9,-242.6,-85.3,-373.0,null,null,null,null,null,null,-1.4,-248.6,0,0.21,-1.23],[-72.0,-242.0,-85.4,-370.1,null,null,null,null,null,null,-1.2,-248.5,0,0.0,0.0],[-72.1,-241.4,-85.5,-369.2,null,null,null,null,null,null,-1.2,-247.9,0,-0.21,1.23],[-72.1,-240.8,-85.5,-368.3,null,null,null,null,null,null,-1.2,-247.3,0,-0.42,2.4],[-72.2,-240.3,-85.6,-367.5,null,null,null,null,null,null,-1.2,-246.7,0,-0.6,3.47],[-72.2,-239.8,-85.7,-366.8,null,null,null,null,null,null,-1.2,-246.3,0,-0.76,4.39],[-72.3,-239.5,-85.7,-366.3,null,null,null,null,null,null,-1.2,-245.9,0,-0.89,5.11],[-72.3,-239.2,-85.7,-365.9,null,null,null,null,null,null,-1.2,-245.7,0,-0.97,5.61],[-72.3,-239.1,-85.7,-365.7,null,null,null,null,null,null,-1.2,-245.5,0,-1.02,5.87],[-72.3,-239.1,-85.7,-365.7,null,null,null,null,null,null,-1.2,-245.5,0,-1.02,5.87],[-72.3,-239.2,-85.7,-365.9,null,null,null,null,null,null,-1.2,-245.7,0,-0.97,5.61],[-72.3,-239.5,-85.7,-366.3,null,null,null,null,null,null,-1.2,-245.9,0,-0.89,5.11],[-72.2,-239.8,-85.7,-366.8,null,null,null,null,null,null,-1.2,-246.3,0,-0.76,4.39],[-71.2,-240.3,-85.6,-369.5,null,null,null,null,null,null,-1.4,-246.2,0,-0.6,3.47],[-75.1,-240.8,-89.5,-358.3,null,null,null,null,null,null,10.2,-248.2,0,-0.42,2.4],[-75.1,-241.4,-89.5,-360.2,null,null,null,null,null,null,8.5,-249.2,0,-0.21,1.23]],"training/attack":[500,5,0,[-63.0,-374.0,-86.4,-474.6,-33.0,-244.0,null,null,null,null,14.5,-247.3,0,0.0,0.0],[-64.7,-372.4,-88.5,-472.5,-34.2,-243.0,null,null,null,null,13.4,-246.4,0,-2.35,2.75],[-68.1,-369.1,-92.7,-468.3,-36.5,-240.9,null,null,null,null,11.3,-244.7,0,-7.0,8.26],[-69.8,-367.5,-94.8,-466.2,-37.7,-239.9,null,null,null,null,10.2,-243.8,0,-9.3,11.04],[-57.7,-305.3,-88.1,-396.0,-32.9,-249.6,null,null,null,null,17.0,-245.6,0,2.17,-6.03],[-53.0,-304.3,-82.6,-394.8,-28.7,-248.7,null,null,null,null,21.1,-244.2,0,6.5,-5.77],[-50.7,-303.0,-79.9,-393.2,-26.7,-247.6,null,null,null,null,23.1,-242.9,0,8.62,-4.39],[-60.8,-301.2,-84.6,-409.4,-35.9,-236.7,null,null,null,null,7.4,-239.9,0,8.62,-4.39],[-62.0,-301.0,-86.1,-409.2,-36.9,-236.6,null,null,null,null,6.3,-239.9,0,7.36,-3.76],[-64.9,-300.6,-89.6,-408.6,-39.4,-236.4,null,null,null,null,3.8,-239.9,0,4.31,-2.22],[-67.8,-300.2,-93.2,-408.0,-42.0,-236.1,null,null,null,null,1.3,-239.9,0,1.26,-0.66],[-69.0,-300.0,-94.7,-407.8,-43.0,-236.0,null,null,null,null,0.2,-239.9,0,0.0,0.0],[-73.0,-242.0,-87.4,-363.1,null,null,null,null,null,null,6.6,-249.4,0,0.0,0.0],[-73.5,-242.0,-87.9,-363.1,null,null,null,null,null,null,6.1,-249.4,0,0.0,0.0],[-74.0,-242.0,-88.4,-363.1,null,null,null,null,null,null,5.6,-249.4,0,0.0,0.0]],"jump17":[200.0,-1,1,[-67.6,-212.0,-103.6,-355.0,null,null,null,null,null,null,-6.2,-256.6,0,0.0,0.0],[-58.8,-234.0,-75.2,-384.7,null,null,null,null,null,null,36.5,-247.1,0,0.0,0.0],[-94.6,-359.0,-122.6,-483.0,null,null,null,null,null,null,-5.4,-291.3,0,0.0,0.0],[-94.6,-359.0,-122.6,-483.0,null,null,null,null,null,null,-5.4,-291.3,0,0.0,0.0],[-62.6,-210.0,-96.6,-353.0,null,null,null,null,null,null,-1.9,-236.9,0,0.0,0.0],[-70.6,-208.0,-103.1,-347.7,null,null,null,null,null,null,1.6,-230.8,0,0.0,0.0]]},"archer":{"idle":[1000,-1,1,[74.0,-192.0,92.0,-200.0,null,null,null,null,null,null,-1.0,-238.1,0,0.0,0.0],[73.9,-192.5,91.9,-200.5,null,null,null,null,null,null,-1.0,-238.7,0,0.21,-1.23],[73.9,-192.9,91.8,-201.0,null,null,null,null,null,null,-1.0,-239.3,0,0.42,-2.4],[73.8,-193.4,91.8,-201.4,null,null,null,null,null,null,-1.0,-239.8,0,0.6,-3.47],[73.8,-193.7,91.7,-201.8,null,null,null,null,null,null,-1.0,-240.2,0,0.76,-4.39],[73.7,-194.0,91.7,-202.1,null,null,null,null,null,null,-1.0,-240.6,0,0.89,-5.11],[73.7,-194.2,91.7,-202.3,null,null,null,null,null,null,-1.0,-240.8,0,0.97,-5.61],[73.7,-194.3,91.6,-202.4,null,null,null,null,null,null,-1.0,-240.9,0,1.02,-5.87],[73.7,-194.3,91.6,-202.4,null,null,null,null,null,null,-1.0,-240.9,0,1.02,-5.87],[73.7,-194.2,91.7,-202.3,null,null,null,null,null,null,-1.0,-240.8,0,0.97,-5.61],[73.7,-194.0,91.7,-202.1,null,null,null,null,null,null,-1.0,-240.6,0,0.89,-5.11],[73.8,-193.7,91.7,-201.8,null,null,null,null,null,null,-1.0,-240.2,0,0.76,-4.39],[73.8,-193.4,91.8,-201.4,null,null,null,null,null,null,-1.1,-239.8,0,0.6,-3.47],[73.9,-192.9,91.8,-201.0,null,null,null,null,null,null,-1.1,-239.3,0,0.42,-2.4],[73.9,-192.5,91.9,-200.5,null,null,null,null,null,null,-2.5,-234.6,0,0.21,-1.23],[74.0,-192.0,92.0,-200.0,null,null,null,null,null,null,-2.5,-234.0,0,0.0,0.0],[74.1,-191.5,92.1,-199.5,null,null,null,null,null,null,-2.5,-233.4,0,-0.21,1.23],[74.1,-191.1,92.2,-199.0,null,null,null,null,null,null,-2.5,-232.9,0,-0.42,2.4],[74.2,-190.6,92.2,-198.6,null,null,null,null,null,null,-2.5,-232.3,0,-0.6,3.47],[74.2,-190.3,92.3,-198.2,null,null,null,null,null,null,-2.5,-231.9,0,-0.76,4.39],[74.3,-190.0,92.3,-197.9,null,null,null,null,null,null,-2.5,-231.6,0,-0.89,5.11],[74.3,-189.8,92.3,-197.7,null,null,null,null,null,null,-2.5,-231.3,0,-0.97,5.61],[74.3,-189.7,92.4,-197.6,null,null,null,null,null,null,-2.5,-231.2,0,-1.02,5.87],[74.3,-189.7,92.4,-197.6,null,null,null,null,null,null,-2.5,-231.2,0,-1.02,5.87],[74.3,-189.8,92.3,-197.7,null,null,null,null,null,null,-2.5,-231.3,0,-0.97,5.61],[74.3,-190.0,92.3,-197.9,null,null,null,null,null,null,-2.5,-231.6,0,-0.89,5.11],[74.2,-190.3,92.3,-198.2,null,null,null,null,null,null,-2.5,-231.9,0,-0.76,4.39],[74.2,-190.6,92.2,-198.6,null,null,null,null,null,null,-2.5,-232.3,0,-0.6,3.47],[74.1,-191.1,92.2,-199.0,null,null,null,null,null,null,-1.1,-236.9,0,-0.42,2.4],[74.1,-191.5,92.1,-199.5,null,null,null,null,null,null,-1.1,-237.5,0,-0.21,1.23]],"walk":[800.0,-1,1,[94.8,-177.1,111.8,-185.1,null,null,null,null,null,null,32.6,-226.0,0,0.0,0.0],[80.3,-177.1,97.3,-185.1,null,null,null,null,null,null,18.1,-226.0,0,0.0,0.0],[113.2,-140.1,132.2,-147.7,null,null,null,null,null,null,46.0,-203.3,0,0.0,0.0],[98.8,-140.1,117.8,-147.7,null,null,null,null,null,null,31.6,-203.3,0,0.0,0.0],[84.3,-140.1,103.3,-147.7,null,null,null,null,null,null,17.1,-203.3,0,0.0,0.0],[69.9,-140.1,88.9,-147.7,null,null,null,null,null,null,2.7,-203.3,0,0.0,0.0],[97.7,-194.8,114.7,-202.5,null,null,null,null,null,null,35.5,-240.5,0,0.0,0.0],[83.3,-194.8,100.3,-202.5,null,null,null,null,null,null,21.1,-240.5,0,0.0,0.0],[68.8,-194.8,85.8,-202.5,null,null,null,null,null,null,6.6,-240.5,0,0.0,0.0],[110.1,-187.6,127.1,-195.4,null,null,null,null,null,null,44.9,-233.9,0,0.0,0.0],[95.7,-187.6,112.7,-195.4,null,null,null,null,null,null,30.5,-233.9,0,0.0,0.0],[81.2,-187.6,98.2,-195.4,null,null,null,null,null,null,16.0,-233.9,0,0.0,0.0],[94.8,-177.1,111.8,-185.1,null,null,null,null,null,null,32.6,-226.0,0,0.0,0.0],[80.3,-177.1,97.3,-185.1,null,null,null,null,null,null,18.1,-226.0,0,0.0,0.0],[113.2,-140.1,132.2,-147.7,null,null,null,null,null,null,46.0,-203.3,0,0.0,0.0],[98.8,-140.1,117.8,-147.7,null,null,null,null,null,null,31.6,-203.3,0,0.0,0.0],[84.3,-140.1,103.3,-147.7,null,null,null,null,null,null,17.1,-203.3,0,0.0,0.0],[69.9,-140.1,88.9,-147.7,null,null,null,null,null,null,2.7,-203.3,0,0.0,0.0],[97.7,-194.8,114.7,-202.5,null,null,null,null,null,null,35.5,-240.5,0,0.0,0.0],[83.3,-194.8,100.3,-202.5,null,null,null,null,null,null,21.1,-240.5,0,0.0,0.0],[68.8,-194.8,85.8,-202.5,null,null,null,null,null,null,6.6,-240.5,0,0.0,0.0],[110.1,-187.6,127.1,-195.4,null,null,null,null,null,null,44.9,-233.9,0,0.0,0.0],[95.7,-187.6,112.7,-195.4,null,null,null,null,null,null,30.5,-233.9,0,0.0,0.0],[81.2,-187.6,98.2,-195.4,null,null,null,null,null,null,16.0,-233.9,0,0.0,0.0]],"attack":[500,5,0,[77.0,-187.0,118.0,-153.0,22.0,-212.0,null,null,null,null,2.1,-228.4,1,0.0,0.0],[76.3,-186.6,117.5,-152.8,21.1,-211.3,null,null,null,null,1.1,-227.6,1,-2.35,2.75],[74.9,-185.7,116.5,-152.5,19.2,-209.8,null,null,null,null,-1.0,-225.8,1,-7.0,8.26],[74.2,-185.3,116.1,-152.4,18.3,-209.1,null,null,null,null,-2.0,-225.0,1,-9.3,11.04],[131.2,-268.1,177.2,-285.1,21.2,-284.7,null,null,null,null,15.7,-235.6,1,2.17,-6.03],[135.5,-265.6,181.7,-282.1,25.7,-283.1,null,null,null,null,19.8,-234.3,1,6.5,-5.77],[137.6,-263.7,183.9,-279.9,27.9,-281.6,null,null,null,null,21.8,-233.0,1,8.62,-4.39],[160.4,-251.3,174.4,-253.1,-38.9,-289.8,null,null,null,null,30.6,-208.4,0,8.62,-4.39],[159.3,-251.7,173.4,-253.5,-40.1,-289.7,null,null,null,null,29.7,-208.4,0,7.36,-3.76],[156.7,-252.7,170.7,-254.5,-43.0,-289.4,null,null,null,null,27.3,-208.6,0,4.31,-2.22],[154.1,-253.6,168.1,-255.6,-45.8,-289.1,null,null,null,null,25.0,-208.7,0,1.26,-0.66],[153.0,-254.0,167.0,-256.0,-47.0,-289.0,null,null,null,null,24.0,-208.8,0,0.0,0.0],[75.0,-192.0,93.0,-200.0,null,null,null,null,null,null,0.0,-238.1,0,0.0,0.0],[74.5,-192.0,92.5,-200.0,null,null,null,null,null,null,-0.5,-238.1,0,0.0,0.0],[74.0,-192.0,92.0,-200.0,null,null,null,null,null,null,-1.0,-238.1,0,0.0,0.0]],"skill":[600,7,0,[77.0,-187.0,118.0,-153.0,22.0,-212.0,null,null,null,null,2.1,-228.4,1,0.0,0.0],[77.1,-186.5,118.2,-152.6,22.0,-211.4,null,null,null,null,2.1,-227.7,1,-0.37,1.44],[77.4,-185.1,118.6,-151.5,22.1,-209.9,null,null,null,null,2.1,-226.1,1,-1.28,4.92],[77.7,-183.8,119.0,-150.4,22.2,-208.4,null,null,null,null,2.1,-224.5,1,-2.19,8.4],[77.8,-183.3,119.2,-149.9,22.2,-207.8,null,null,null,null,2.1,-223.8,1,-2.56,9.84],[142.0,-257.0,188.0,-272.0,34.0,-272.0,null,null,null,null,19.2,-218.9,1,0.0,0.0],[143.2,-259.9,189.6,-275.0,34.3,-275.0,null,null,null,null,19.4,-221.5,1,-2.19,-4.21],[144.3,-262.4,191.0,-277.7,34.5,-277.7,null,null,null,null,19.5,-223.7,1,-4.11,-7.91],[145.1,-264.3,192.1,-279.6,34.7,-279.6,null,null,null,null,19.6,-225.4,1,-5.54,-10.65],[145.5,-265.3,192.6,-280.7,34.8,-280.7,null,null,null,null,19.7,-226.3,1,-6.3,-12.11],[145.5,-265.3,192.6,-280.7,34.8,-280.7,null,null,null,null,19.7,-226.3,1,-6.3,-12.11],[145.1,-264.3,192.1,-279.6,34.7,-279.6,null,null,null,null,19.6,-225.4,1,-5.54,-10.65],[144.3,-262.4,191.0,-277.7,34.5,-277.7,null,null,null,null,19.5,-223.7,1,-4.11,-7.91],[143.2,-259.9,189.6,-275.0,34.3,-275.0,null,null,null,null,19.4,-221.5,1,-2.19,-4.21],[142.0,-257.0,188.0,-272.0,34.0,-272.0,null,null,null,null,19.2,-218.9,1,0.0,0.0],[74.0,-192.0,92.0,-200.0,null,null,null,null,null,null,-1.0,-238.1,0,0.0,0.0],[74.0,-192.0,92.0,-200.0,null,null,null,null,null,null,-1.0,-238.1,0,0.0,0.0],[74.0,-192.0,92.0,-200.0,null,null,null,null,null,null,-1.0,-238.1,0,0.0,0.0]],"jump":[500,-1,0,[77.0,-182.4,95.7,-190.0,null,null,null,null,null,null,-1.0,-226.2,0,-10.24,24.6],[75.5,-186.2,93.8,-194.0,null,null,null,null,null,null,-1.0,-231.0,0,-5.12,14.76],[100.0,-274.2,142.0,-289.2,2.0,-289.2,null,null,null,null,-12.1,-242.7,1,0.0,0.0],[100.0,-296.8,142.0,-311.8,2.0,-311.8,null,null,null,null,-12.1,-265.3,1,0.0,0.0],[100.0,-314.4,142.0,-329.4,2.0,-329.4,null,null,null,null,-12.1,-282.9,1,0.0,0.0],[100.0,-327.0,142.0,-342.0,2.0,-342.0,null,null,null,null,-12.1,-295.5,1,0.0,0.0],[100.0,-334.5,142.0,-349.5,2.0,-349.5,null,null,null,null,-12.1,-303.0,1,0.0,0.0],[100.0,-337.0,142.0,-352.0,2.0,-352.0,null,null,null,null,-12.1,-305.5,1,0.0,0.0],[100.0,-334.5,142.0,-349.5,2.0,-349.5,null,null,null,null,-12.1,-303.0,1,0.0,0.0],[100.0,-327.0,142.0,-342.0,2.0,-342.0,null,null,null,null,-12.1,-295.5,1,0.0,0.0],[100.0,-314.4,142.0,-329.4,2.0,-329.4,null,null,null,null,-12.1,-282.9,1,0.0,0.0],[100.0,-296.8,142.0,-311.8,2.0,-311.8,null,null,null,null,-12.1,-265.3,1,0.0,0.0],[100.0,-274.2,142.0,-289.2,2.0,-289.2,null,null,null,null,-12.1,-242.7,1,0.0,0.0],[77.7,-180.5,96.6,-188.0,null,null,null,null,null,null,-1.1,-223.8,0,-12.8,29.52],[75.5,-188.2,93.8,-196.0,null,null,null,null,null,null,-1.0,-233.3,0,-5.12,9.84]],"training/idle":[1000,-1,1,[74.0,-192.0,86.0,-198.0,null,null,null,null,null,null,-0.9,-236.4,0,0.0,0.0],[73.9,-192.5,85.9,-198.5,null,null,null,null,null,null,-0.9,-237.0,0,0.21,-1.23],[73.9,-192.9,85.9,-199.0,null,null,null,null,null,null,-0.9,-237.6,0,0.42,-2.4],[73.8,-193.4,85.8,-199.4,null,null,null,null,null,null,-0.9,-238.1,0,0.6,-3.47],[73.8,-193.7,85.7,-199.8,null,null,null,null,null,null,-0.9,-238.5,0,0.76,-4.39],[73.7,-194.0,85.7,-200.1,null,null,null,null,null,null,-0.9,-238.9,0,0.89,-5.11],[73.7,-194.2,85.7,-200.3,null,null,null,null,null,null,-0.9,-239.1,0,0.97,-5.61],[73.7,-194.3,85.7,-200.4,null,null,null,null,null,null,-0.9,-239.2,0,1.02,-5.87],[73.7,-194.3,85.7,-200.4,null,null,null,null,null,null,-0.9,-239.2,0,1.02,-5.87],[73.7,-194.2,85.7,-200.3,null,null,null,null,null,null,-0.9,-239.1,0,0.97,-5.61],[73.7,-194.0,85.7,-200.1,null,null,null,null,null,null,-0.9,-238.9,0,0.89,-5.11],[73.8,-193.7,85.7,-199.8,null,null,null,null,null,null,-0.9,-238.5,0,0.76,-4.39],[71.8,-191.3,83.8,-197.4,null,null,null,null,null,null,-0.5,-237.3,0,0.6,-3.47],[69.9,-189.9,81.9,-196.0,null,null,null,null,null,null,-0.3,-236.0,0,0.42,-2.4],[83.9,-200.5,95.9,-206.5,null,null,null,null,null,null,-4.9,-237.4,0,0.21,-1.23],[82.0,-198.0,94.0,-204.0,null,null,null,null,null,null,-4.7,-236.0,0,0.0,0.0],[82.1,-197.5,94.1,-203.5,null,null,null,null,null,null,-4.7,-235.4,0,-0.21,1.23],[82.1,-197.0,94.2,-203.0,null,null,null,null,null,null,-4.7,-234.8,0,-0.42,2.4],[82.2,-196.6,94.2,-202.6,null,null,null,null,null,null,-4.7,-234.3,0,-0.6,3.47],[82.2,-196.2,94.3,-202.2,null,null,null,null,null,null,-4.7,-233.9,0,-0.76,4.39],[82.3,-195.9,94.3,-201.9,null,null,null,null,null,null,-4.7,-233.5,0,-0.89,5.11],[82.3,-195.7,94.4,-201.7,null,null,null,null,null,null,-4.7,-233.3,0,-0.97,5.61],[82.3,-195.6,94.4,-201.6,null,null,null,null,null,null,-4.7,-233.2,0,-1.02,5.87],[82.3,-195.6,94.4,-201.6,null,null,null,null,null,null,-4.7,-233.2,0,-1.02,5.87],[82.3,-195.7,94.4,-201.7,null,null,null,null,null,null,-4.7,-233.3,0,-0.97,5.61],[82.3,-195.9,94.3,-201.9,null,null,null,null,null,null,-4.7,-233.5,0,-0.89,5.11],[82.2,-196.2,94.3,-202.2,null,null,null,null,null,null,-4.7,-233.9,0,-0.76,4.39],[84.2,-198.6,96.2,-204.5,null,null,null,null,null,null,-4.9,-235.1,0,-0.6,3.47],[70.1,-188.1,82.1,-194.0,null,null,null,null,null,null,-0.3,-233.8,0,-0.42,2.4],[72.1,-189.5,84.1,-195.5,null,null,null,null,null,null,-0.5,-235.0,0,-0.21,1.23]],"training/attack":[500,5,0,[137.0,-274.0,178.0,-291.0,2.0,-286.0,null,null,null,null,22.1,-228.9,1,0.0,0.0],[136.1,-273.5,177.2,-290.5,0.8,-284.9,null,null,null,null,21.1,-228.1,1,-2.35,2.75],[134.4,-272.3,175.6,-289.6,-1.7,-282.8,null,null,null,null,19.1,-226.5,1,-7.0,8.26],[133.6,-271.8,174.8,-289.1,-2.9,-281.7,null,null,null,null,18.2,-225.8,1,-9.3,11.04],[124.2,-269.1,162.2,-284.1,1.2,-282.8,null,null,null,null,18.6,-230.1,1,2.17,-6.03],[128.5,-266.7,166.7,-281.3,5.7,-281.4,null,null,null,null,22.6,-228.8,1,6.5,-5.77],[130.6,-264.8,168.9,-279.2,7.9,-280.0,null,null,null,null,24.6,-227.6,1,8.62,-4.39],[162.6,-261.3,172.6,-261.1,-68.5,-313.3,null,null,null,null,29.4,-220.7,0,8.62,-4.39],[161.5,-261.7,171.5,-261.5,-69.8,-313.1,null,null,null,null,28.4,-220.8,0,7.36,-3.76],[158.8,-262.6,168.8,-262.6,-72.8,-312.7,null,null,null,null,25.9,-220.9,0,4.31,-2.22],[156.1,-263.6,166.1,-263.6,-75.8,-312.2,null,null,null,null,23.5,-221.0,0,1.26,-0.66],[155.0,-264.0,165.0,-264.0,-77.0,-312.0,null,null,null,null,22.5,-221.1,0,0.0,0.0],[75.0,-192.0,87.0,-198.0,null,null,null,null,null,null,0.1,-236.4,0,0.0,0.0],[74.5,-192.0,86.5,-198.0,null,null,null,null,null,null,-0.4,-236.4,0,0.0,0.0],[74.0,-192.0,86.0,-198.0,null,null,null,null,null,null,-0.9,-236.4,0,0.0,0.0]],"jump17":[200.0,-1,1,[106.8,-161.0,123.8,-169.0,null,null,null,null,null,null,13.8,-263.3,0,0.0,0.0],[87.1,-192.0,105.1,-200.0,null,null,null,null,null,null,12.1,-238.1,0,0.0,0.0],[100.8,-234.0,116.8,-245.0,null,null,null,null,null,null,12.0,-260.0,0,0.0,0.0],[100.8,-234.0,116.8,-245.0,null,null,null,null,null,null,12.0,-260.0,0,0.0,0.0],[108.8,-148,126.8,-155,null,null,null,null,null,null,-12.5,-249.1,0,0.0,0.0],[94.8,-176.0,111.8,-184.0,null,null,null,null,null,null,32.6,-224.6,0,0.0,0.0]]},"thief":{"idle":[1000,-1,1,[66.0,-162.0,137.0,-85.0,-76.0,-162.0,-20.0,-54.0,null,null,20.6,-239.0,0,0.0,0.0],[65.9,-162.4,136.9,-85.2,-75.9,-162.4,-20.0,-54.1,null,null,20.6,-239.6,0,0.21,-1.23],[65.9,-162.8,136.8,-85.4,-75.9,-162.8,-20.0,-54.3,null,null,20.6,-240.2,0,0.42,-2.4],[65.8,-163.1,136.7,-85.6,-75.8,-163.1,-20.0,-54.4,null,null,20.6,-240.7,0,0.6,-3.47],[65.8,-163.4,136.6,-85.8,-75.8,-163.4,-19.9,-54.5,null,null,20.5,-241.1,0,0.76,-4.39],[65.8,-163.7,136.5,-85.9,-75.7,-163.7,-19.9,-54.6,null,null,20.5,-241.5,0,0.89,-5.11],[65.8,-163.8,136.5,-86.0,-75.7,-163.8,-19.9,-54.6,null,null,20.5,-241.7,0,0.97,-5.61],[65.7,-163.9,136.5,-86.0,-75.7,-163.9,-19.9,-54.6,null,null,20.5,-241.9,0,1.02,-5.87],[65.7,-163.9,136.5,-86.0,-75.7,-163.9,-19.9,-54.6,null,null,20.5,-241.9,0,1.02,-5.87],[65.8,-163.8,136.5,-86.0,-75.7,-163.8,-19.9,-54.6,null,null,20.5,-241.7,0,0.97,-5.61],[65.8,-163.7,136.5,-85.9,-75.7,-163.7,-19.9,-54.6,null,null,20.5,-241.5,0,0.89,-5.11],[65.8,-163.4,136.6,-85.8,-75.8,-163.4,-19.9,-54.5,null,null,20.5,-241.1,0,0.76,-4.39],[64.8,-164.2,135.7,-86.6,-75.8,-163.1,-21.0,-53.4,null,null,20.7,-241.5,0,0.6,-3.47],[63.9,-163.8,135.8,-86.4,-75.9,-162.8,-22.0,-53.3,null,null,20.7,-241.5,0,0.42,-2.4],[70.9,-160.4,138.9,-84.2,-75.9,-162.4,-14.0,-56.1,null,null,11.4,-254.8,0,0.21,-1.23],[70.0,-160.0,139.0,-83.0,-76.0,-161.0,-15.0,-55.0,null,null,11.5,-255.2,0,0.0,0.0],[70.1,-159.6,139.1,-82.8,-76.1,-160.6,-15.0,-54.9,null,null,11.5,-254.6,0,-0.21,1.23],[70.1,-159.2,139.2,-82.6,-76.1,-160.2,-15.0,-54.7,null,null,11.5,-254.0,0,-0.42,2.4],[70.2,-158.9,139.3,-82.4,-76.2,-159.9,-15.0,-54.6,null,null,11.5,-253.4,0,-0.6,3.47],[70.2,-158.6,139.4,-82.3,-76.2,-159.6,-15.0,-54.5,null,null,11.5,-252.9,0,-0.76,4.39],[70.2,-158.3,139.5,-82.1,-76.3,-159.3,-15.1,-54.4,null,null,11.5,-252.5,0,-0.89,5.11],[70.3,-158.2,139.5,-82.1,-76.3,-159.2,-15.1,-54.4,null,null,11.5,-252.3,0,-0.97,5.61],[70.3,-158.1,139.6,-82.0,-76.3,-159.1,-15.1,-54.3,null,null,11.5,-252.2,0,-1.02,5.87],[70.3,-158.1,139.6,-82.0,-76.3,-159.1,-15.1,-54.3,null,null,11.5,-252.2,0,-1.02,5.87],[70.3,-158.2,139.5,-82.1,-76.3,-159.2,-15.1,-54.4,null,null,11.5,-252.3,0,-0.97,5.61],[70.2,-158.3,139.5,-82.1,-76.3,-159.3,-15.1,-54.4,null,null,11.5,-252.5,0,-0.89,5.11],[70.2,-158.6,139.4,-82.3,-76.2,-159.6,-15.0,-54.5,null,null,11.5,-252.9,0,-0.76,4.39],[71.2,-158.9,139.3,-83.4,-76.2,-160.9,-14.0,-55.6,null,null,11.4,-252.4,0,-0.6,3.47],[64.1,-162.2,136.2,-85.6,-76.1,-161.2,-22.0,-52.7,null,null,20.7,-239.1,0,-0.42,2.4],[65.1,-162.6,136.1,-85.8,-76.1,-161.6,-21.0,-52.9,null,null,20.7,-239.2,0,-0.21,1.23]],"walk":[800.0,-1,1,[69.0,-155.2,145.0,-87.7,-50.0,-147.2,-83.0,-2.0,null,null,1.3,-215.6,0,0.0,0.0],[53.4,-155.2,129.4,-87.7,-65.6,-147.2,-98.6,-2.0,null,null,-14.3,-215.6,0,0.0,0.0],[37.7,-155.2,113.7,-87.7,-81.3,-147.2,-114.3,-2.0,null,null,-30.0,-215.6,0,0.0,0.0],[76.9,-138.8,152.9,-69.9,-99.1,-246.3,-70.1,-4.2,null,null,9.2,-192.9,0,0.0,0.0],[61.3,-138.8,137.3,-69.9,-114.7,-246.3,-85.7,-4.2,null,null,-6.4,-192.9,0,0.0,0.0],[45.7,-138.8,121.7,-69.9,-130.3,-246.3,-101.3,-4.2,null,null,-22.0,-192.9,0,0.0,0.0],[94.3,-154.3,158.3,-108.4,-29.7,-163.1,8.3,-6.8,null,null,15.6,-237.2,0,0.0,0.0],[78.7,-154.3,142.7,-108.4,-45.3,-163.1,-7.3,-6.8,null,null,-0.0,-237.2,0,0.0,0.0],[63.1,-154.3,127.1,-108.4,-60.9,-163.1,-22.9,-6.8,null,null,-15.6,-237.2,0,0.0,0.0],[47.4,-154.3,111.4,-108.4,-76.6,-163.1,-38.6,-6.8,null,null,-31.3,-237.2,0,0.0,0.0],[64.6,-179.3,137.6,-112.7,-47.4,-159.7,-51.4,-2.0,null,null,-8.1,-234.1,0,0.0,0.0],[49.0,-179.3,122.0,-112.7,-63.0,-159.7,-67.0,-2.0,null,null,-23.7,-234.1,0,0.0,0.0],[69.0,-155.2,145.0,-87.7,-50.0,-147.2,-83.0,-2.0,null,null,1.3,-215.6,0,0.0,0.0],[53.4,-155.2,129.4,-87.7,-65.6,-147.2,-98.6,-2.0,null,null,-14.3,-215.6,0,0.0,0.0],[37.7,-155.2,113.7,-87.7,-81.3,-147.2,-114.3,-2.0,null,null,-30.0,-215.6,0,0.0,0.0],[76.9,-138.8,152.9,-69.9,-99.1,-246.3,-70.1,-4.2,null,null,9.2,-192.9,0,0.0,0.0],[61.3,-138.8,137.3,-69.9,-114.7,-246.3,-85.7,-4.2,null,null,-6.4,-192.9,0,0.0,0.0],[45.7,-138.8,121.7,-69.9,-130.3,-246.3,-101.3,-4.2,null,null,-22.0,-192.9,0,0.0,0.0],[94.3,-154.3,158.3,-108.4,-29.7,-163.1,8.3,-6.8,null,null,15.6,-237.2,0,0.0,0.0],[78.7,-154.3,142.7,-108.4,-45.3,-163.1,-7.3,-6.8,null,null,-0.0,-237.2,0,0.0,0.0],[63.1,-154.3,127.1,-108.4,-60.9,-163.1,-22.9,-6.8,null,null,-15.6,-237.2,0,0.0,0.0],[47.4,-154.3,111.4,-108.4,-76.6,-163.1,-38.6,-6.8,null,null,-31.3,-237.2,0,0.0,0.0],[64.6,-179.3,137.6,-112.7,-47.4,-159.7,-51.4,-2.0,null,null,-8.1,-234.1,0,0.0,0.0],[49.0,-179.3,122.0,-112.7,-63.0,-159.7,-67.0,-2.0,null,null,-23.7,-234.1,0,0.0,0.0]],"attack":[500,5,0,[32.0,-207.0,129.0,-277.0,44.0,-196.0,93.0,-234.0,null,null,42.3,-248.4,0,0.0,0.0],[31.1,-206.3,128.1,-276.4,43.2,-195.4,92.2,-233.4,null,null,41.3,-247.6,0,-2.35,2.75],[29.3,-205.0,126.3,-275.2,41.5,-194.2,90.5,-232.3,null,null,39.3,-246.0,0,-7.0,8.26],[28.5,-204.3,125.5,-274.6,40.7,-193.7,89.7,-231.8,null,null,38.3,-245.2,0,-9.3,11.04],[126.1,-243.9,224.4,-320.2,95.8,-185.4,95.8,-185.4,null,null,55.2,-244.7,0,2.17,-6.03],[130.2,-241.6,229.2,-316.7,99.4,-183.7,99.4,-183.7,null,null,59.3,-243.0,0,6.5,-5.77],[132.2,-239.8,231.5,-314.1,101.2,-182.3,101.2,-182.3,null,null,61.3,-241.5,0,8.62,-4.39],[-46.9,-289.9,-133.7,-245.4,-70.3,-215.3,-70.3,-215.3,null,null,38.8,-235.6,0,8.62,-4.39],[-48.1,-289.8,-134.8,-245.1,-71.2,-215.1,-71.2,-215.1,null,null,37.8,-235.7,0,7.36,-3.76],[-51.0,-289.5,-137.4,-244.2,-73.6,-214.7,-73.6,-214.7,null,null,35.3,-235.9,0,4.31,-2.22],[-53.8,-289.1,-139.9,-243.4,-76.0,-214.2,-76.0,-214.2,null,null,32.7,-236.1,0,1.26,-0.66],[-55.0,-289.0,-141.0,-243.0,-77.0,-214.0,-77.0,-214.0,null,null,31.7,-236.2,0,0.0,0.0],[67.0,-162.0,138.0,-85.0,-75.0,-162.0,-19.0,-54.0,null,null,21.6,-239.0,0,0.0,0.0],[66.5,-162.0,137.5,-85.0,-75.5,-162.0,-19.5,-54.0,null,null,21.1,-239.0,0,0.0,0.0],[66.0,-162.0,137.0,-85.0,-76.0,-162.0,-20.0,-54.0,null,null,20.6,-239.0,0,0.0,0.0]],"skill":[600,7,0,[32.0,-207.0,129.0,-277.0,44.0,-196.0,93.0,-234.0,null,null,42.3,-248.4,0,0.0,0.0],[32.0,-206.4,129.2,-276.2,44.1,-195.4,93.1,-233.3,null,null,42.4,-247.7,0,-0.37,1.44],[32.2,-204.9,129.6,-274.2,44.2,-194.0,93.5,-231.7,null,null,42.5,-245.9,0,-1.28,4.92],[32.3,-203.5,130.1,-272.3,44.4,-192.7,93.8,-230.0,null,null,42.7,-244.2,0,-2.19,8.4],[32.3,-202.9,130.3,-271.5,44.4,-192.1,93.9,-229.3,null,null,42.7,-243.4,0,-2.56,9.84],[84.0,-207.0,166.0,-291.0,96.0,-197.0,169.0,-142.0,null,null,46.8,-222.9,0,0.0,0.0],[84.7,-209.5,167.4,-294.2,96.8,-199.4,170.4,-143.9,null,null,47.2,-225.5,0,-2.19,-4.21],[85.3,-211.6,168.7,-297.0,97.5,-201.5,171.7,-145.6,null,null,47.6,-227.8,0,-4.11,-7.91],[85.8,-213.2,169.6,-299.0,98.1,-203.0,172.7,-146.8,null,null,47.8,-229.5,0,-5.54,-10.65],[86.1,-214.1,170.1,-300.1,98.4,-203.8,173.2,-147.5,null,null,48.0,-230.4,0,-6.3,-12.11],[86.1,-214.1,170.1,-300.1,98.4,-203.8,173.2,-147.5,null,null,48.0,-230.4,0,-6.3,-12.11],[85.8,-213.2,169.6,-299.0,98.1,-203.0,172.7,-146.8,null,null,47.8,-229.5,0,-5.54,-10.65],[85.3,-211.6,168.7,-297.0,97.5,-201.5,171.7,-145.6,null,null,47.6,-227.8,0,-4.11,-7.91],[84.7,-209.5,167.4,-294.2,96.8,-199.4,170.4,-143.9,null,null,47.2,-225.5,0,-2.19,-4.21],[84.0,-207.0,166.0,-291.0,96.0,-197.0,169.0,-142.0,null,null,46.8,-222.9,0,0.0,0.0],[66.0,-162.0,137.0,-85.0,-76.0,-162.0,-20.0,-54.0,null,null,20.6,-239.0,0,0.0,0.0],[66.0,-162.0,137.0,-85.0,-76.0,-162.0,-20.0,-54.0,null,null,20.6,-239.0,0,0.0,0.0],[66.0,-162.0,137.0,-85.0,-76.0,-162.0,-20.0,-54.0,null,null,20.6,-239.0,0,0.0,0.0]],"jump":[500,-1,0,[68.6,-153.9,142.5,-80.8,-79.0,-153.9,-20.8,-51.3,null,null,21.4,-227.1,0,-10.24,24.6],[67.3,-157.1,139.7,-82.5,-77.5,-157.1,-20.4,-52.4,null,null,21.0,-231.8,0,-5.12,14.76],[100.0,-197.2,161.0,-133.2,-118.0,-194.2,-161.0,-118.2,null,null,13.6,-204.4,0,0.0,0.0],[100.0,-219.8,161.0,-155.8,-118.0,-216.8,-161.0,-140.8,null,null,13.6,-227.0,0,0.0,0.0],[100.0,-237.4,161.0,-173.4,-118.0,-234.4,-161.0,-158.4,null,null,13.6,-244.6,0,0.0,0.0],[100.0,-250.0,161.0,-186.0,-118.0,-247.0,-161.0,-171.0,null,null,13.6,-257.2,0,0.0,0.0],[100.0,-257.5,161.0,-193.5,-118.0,-254.5,-161.0,-178.5,null,null,13.6,-264.7,0,0.0,0.0],[100.0,-260.0,161.0,-196.0,-118.0,-257.0,-161.0,-181.0,null,null,13.6,-267.2,0,0.0,0.0],[100.0,-257.5,161.0,-193.5,-118.0,-254.5,-161.0,-178.5,null,null,13.6,-264.7,0,0.0,0.0],[100.0,-250.0,161.0,-186.0,-118.0,-247.0,-161.0,-171.0,null,null,13.6,-257.2,0,0.0,0.0],[100.0,-237.4,161.0,-173.4,-118.0,-234.4,-161.0,-158.4,null,null,13.6,-244.6,0,0.0,0.0],[100.0,-219.8,161.0,-155.8,-118.0,-216.8,-161.0,-140.8,null,null,13.6,-227.0,0,0.0,0.0],[100.0,-197.2,161.0,-133.2,-118.0,-194.2,-161.0,-118.2,null,null,13.6,-204.4,0,0.0,0.0],[69.3,-152.3,143.9,-79.9,-79.8,-152.3,-21.0,-50.8,null,null,21.6,-224.7,0,-12.8,29.52],[67.3,-158.8,139.7,-83.3,-77.5,-158.8,-20.4,-52.9,null,null,21.0,-234.2,0,-5.12,9.84]],"training/idle":[1000,-1,1,[66.0,-137.0,113.0,-103.0,-73.0,-157.0,-35.0,-69.0,null,null,-5.3,-243.9,0,0.0,0.0],[65.9,-137.3,112.9,-103.3,-72.9,-157.4,-35.0,-69.2,null,null,-5.3,-244.5,0,0.21,-1.23],[65.9,-137.7,112.8,-103.5,-72.9,-157.8,-34.9,-69.3,null,null,-5.3,-245.1,0,0.42,-2.4],[65.8,-138.0,112.7,-103.7,-72.8,-158.1,-34.9,-69.5,null,null,-5.3,-245.6,0,0.6,-3.47],[65.8,-138.2,112.7,-103.9,-72.8,-158.4,-34.9,-69.6,null,null,-5.3,-246.1,0,0.76,-4.39],[65.8,-138.4,112.6,-104.1,-72.7,-158.6,-34.9,-69.7,null,null,-5.3,-246.4,0,0.89,-5.11],[65.8,-138.6,112.6,-104.2,-72.7,-158.8,-34.9,-69.8,null,null,-5.3,-246.7,0,0.97,-5.61],[65.7,-138.6,112.5,-104.2,-72.7,-158.9,-34.9,-69.8,null,null,-5.3,-246.8,0,1.02,-5.87],[65.7,-138.6,112.5,-104.2,-72.7,-158.9,-34.9,-69.8,null,null,-5.3,-246.8,0,1.02,-5.87],[65.8,-138.6,112.6,-104.2,-72.7,-158.8,-34.9,-69.8,null,null,-5.3,-246.7,0,0.97,-5.61],[65.8,-138.4,112.6,-104.1,-72.7,-158.6,-34.9,-69.7,null,null,-5.3,-246.4,0,0.89,-5.11],[65.8,-138.2,112.7,-103.9,-72.8,-158.4,-34.9,-69.6,null,null,-5.3,-246.1,0,0.76,-4.39],[64.8,-138.0,112.7,-102.7,-73.8,-158.1,-34.9,-69.5,null,null,-5.3,-246.5,0,0.6,-3.47],[64.9,-137.7,111.8,-102.5,-73.9,-158.8,-34.9,-70.3,null,null,-5.2,-247.1,0,0.42,-2.4],[69.9,-136.3,114.9,-106.3,-69.9,-155.4,-35.0,-67.2,null,null,-29.3,-244.8,0,0.21,-1.23],[69.0,-137.0,114.0,-106.0,-70.0,-155.0,-35.0,-67.0,null,null,-29.1,-244.8,0,0.0,0.0],[69.1,-136.7,114.1,-105.7,-70.1,-154.6,-35.0,-66.8,null,null,-29.1,-244.2,0,-0.21,1.23],[69.1,-136.3,114.2,-105.5,-70.1,-154.2,-35.1,-66.7,null,null,-29.1,-243.6,0,-0.42,2.4],[69.2,-136.0,114.3,-105.3,-70.2,-153.9,-35.1,-66.5,null,null,-29.2,-243.1,0,-0.6,3.47],[69.2,-135.8,114.3,-105.1,-70.2,-153.6,-35.1,-66.4,null,null,-29.2,-242.6,0,-0.76,4.39],[69.2,-135.6,114.4,-104.9,-70.2,-153.4,-35.1,-66.3,null,null,-29.2,-242.3,0,-0.89,5.11],[69.3,-135.4,114.4,-104.8,-70.3,-153.2,-35.1,-66.2,null,null,-29.2,-242.0,0,-0.97,5.61],[69.3,-135.4,114.5,-104.7,-70.3,-153.1,-35.1,-66.2,null,null,-29.2,-241.9,0,-1.02,5.87],[69.3,-135.4,114.5,-104.7,-70.3,-153.1,-35.1,-66.2,null,null,-29.2,-241.9,0,-1.02,5.87],[69.3,-135.4,114.4,-104.8,-70.3,-153.2,-35.1,-66.2,null,null,-29.2,-242.0,0,-0.97,5.61],[69.2,-135.6,114.4,-104.9,-70.2,-153.4,-35.1,-66.3,null,null,-29.2,-242.3,0,-0.89,5.11],[69.2,-135.8,114.3,-105.1,-70.2,-153.6,-35.1,-66.4,null,null,-29.2,-242.6,0,-0.76,4.39],[70.2,-135.0,115.3,-105.3,-70.2,-153.9,-35.1,-66.5,null,null,-29.4,-242.5,0,-0.6,3.47],[65.1,-136.3,112.2,-101.5,-74.1,-157.2,-35.1,-69.7,null,null,-5.2,-244.7,0,-0.42,2.4],[65.1,-136.7,113.1,-101.7,-74.1,-156.6,-35.0,-68.8,null,null,-5.3,-244.2,0,-0.21,1.23]],"training/attack":[500,5,0,[42.0,-214.0,113.0,-277.0,17.0,-224.0,-25.0,-304.0,null,null,7.5,-237.0,0,0.0,0.0],[41.1,-213.3,112.1,-276.4,16.0,-223.2,-26.4,-302.8,null,null,6.4,-236.1,0,-2.35,2.75],[39.3,-212.0,110.2,-275.1,14.1,-221.6,-29.1,-300.3,null,null,4.3,-234.4,0,-7.0,8.26],[38.5,-211.4,109.3,-274.4,13.1,-220.9,-30.4,-299.1,null,null,3.3,-233.5,0,-9.3,11.04],[81.0,-232.0,149.3,-294.3,81.0,-232.0,81.0,-232.0,null,null,0.4,-239.3,0,2.17,-6.03],[85.0,-230.1,153.8,-291.5,85.0,-230.1,85.0,-230.1,null,null,4.5,-238.1,0,6.5,-5.77],[87.0,-228.6,156.1,-289.4,87.0,-228.6,87.0,-228.6,null,null,6.5,-236.9,0,8.62,-4.39],[95.2,-238.4,163.4,-305.3,89.2,-182.5,89.2,-182.5,null,null,6.5,-237.3,0,8.62,-4.39],[94.1,-238.7,162.1,-305.7,88.3,-182.8,88.3,-182.8,null,null,5.5,-237.3,0,7.36,-3.76],[91.6,-239.2,159.2,-306.6,86.1,-183.3,86.1,-183.3,null,null,3.0,-237.3,0,4.31,-2.22],[89.1,-239.8,156.2,-307.6,83.9,-183.8,83.9,-183.8,null,null,0.4,-237.3,0,1.26,-0.66],[88.0,-240.0,155.0,-308.0,83.0,-184.0,83.0,-184.0,null,null,-0.6,-237.3,0,0.0,0.0],[67.0,-137.0,114.0,-103.0,-72.0,-157.0,-34.0,-69.0,null,null,-4.3,-243.9,0,0.0,0.0],[66.5,-137.0,113.5,-103.0,-72.5,-157.0,-34.5,-69.0,null,null,-4.8,-243.9,0,0.0,0.0],[66.0,-137.0,113.0,-103.0,-73.0,-157.0,-35.0,-69.0,null,null,-5.3,-243.9,0,0.0,0.0]],"jump17":[200.0,-1,1,[69.6,-133.0,145.6,-67.0,-106.4,-236.0,-77.4,-4.0,null,null,1.9,-184.9,0,0.0,0.0],[80.3,-162.0,151.3,-85.0,-61.7,-162.0,-5.7,-54.0,null,null,34.9,-239.0,0,0.0,0.0],[64.3,-183.0,137.3,-115.0,-47.7,-163.0,-51.7,-2.0,null,null,-8.4,-238.9,0,0.0,0.0],[71.1,-158.0,135.1,-111.0,-52.9,-167.0,-14.9,-7.0,null,null,-7.6,-242.9,0,0.0,0.0],[110.0,-230.0,171.0,-166.0,-108.0,-227.0,-151.0,-151.0,null,null,23.6,-237.2,0,0.0,0.0],[69.0,-154.0,145.0,-87.0,-50.0,-146.0,-83.0,-2.0,null,null,1.3,-213.9,0,0.0,0.0]]}};
  var FRAME_PX = 50 / 420;                 // hero units per 512-canvas px (= hero-frames.js PX). hero.frameScale overrides.
  var FRAME_CLASS = { Warrior: 'warrior', Mage: 'mage', Archer: 'archer', Thief: 'thief' };
  var FRAME_LOOPS = { idle: 1, walk: 1, 'training/idle': 1 };
  var FRAME_TRAINING = { idle: 'training/idle', attack: 'training/attack' };
  var FRAME_POSE_MS = { attack: 500, skill: 600 };   // painted clip lengths: keep the game pose this long when frames draw (app.js poseInfo)
  // effect progress u at which the effect is released / hits, lined up with the manifest contact frame (attack hit_frame 5, skill cast_frame 7)
  var FRAME_HIT_U = { Warrior: 0.40, Mage: 0.38, Archer: 0.38, Thief: 0.20, scythe: 0.36, staff: 0.32, bow: 0.30, daggers: 0.12 };
  var FRAME_SKILL_U = {
    'Warrior:crescent': 0.40, 'Warrior:whirlwind': 0.20, 'Warrior:quake': 0.40, 'Warrior:uppercut': 0.36, 'Warrior:aegis': 0.48,
    'Mage:bloom': 0.25, 'Mage:meteor': 0.50, 'Mage:spirits': 0.22, 'Mage:frost': 0.40, 'Mage:vortex': 0.36,
    'Archer:gale': 0.38, 'Archer:rain': 0.34, 'Archer:pierce': 0.46, 'Archer:ricochet': 0.34, 'Archer:thornvines': 0.30,
    'Thief:flurry': 0.20, 'Thief:shadowstep': 0.30, 'Thief:kunai': 0.30, 'Thief:smokebomb': 0.28, 'Thief:chaindash': 0.20
  };
  var FRAME_REC = 15;   // [hand 0,1  tip 2,3  hand2 4,5  tip2 6,7  blade 8,9  chest 10,11  arrow 12  corr 13,14]
  // clip: { dur, ms, mark, loop, n, f: Float64Array(n * FRAME_REC) } in canvas px relative to the foot anchor (pipeline affine convention)
  function frameClipFrom(arr) {
    if (!Array.isArray(arr) || arr.length < 4) return null;
    var n = arr.length - 3, f = new Float64Array(n * FRAME_REC), i, j, r, v;
    for (i = 0; i < n; i++) {
      r = arr[i + 3]; if (!Array.isArray(r)) return null;
      for (j = 0; j < FRAME_REC; j++) { v = r[j]; f[i * FRAME_REC + j] = (v == null || !isFinite(+v)) ? NaN : +v; }
      if (!isFinite(f[i * FRAME_REC]) || !isFinite(f[i * FRAME_REC + 2])) return null;   // hand + tip are required
    }
    var dur = +arr[0] > 0 ? +arr[0] : n * 1000 / 30;
    return { dur: dur, ms: dur / n, mark: (+arr[1] >= 0 && +arr[1] < n) ? +arr[1] | 0 : -1, loop: !!arr[2], n: n, f: f };
  }
  var FRAME_SETS = {};
  function frameInstall(cls, table) {
    var set = {}, k, c, ok = false;
    for (k in table) if (Object.prototype.hasOwnProperty.call(table, k)) { c = frameClipFrom(table[k]); if (c) { set[k] = c; ok = true; } }
    if (ok) FRAME_SETS[cls] = set;
    return ok;
  }
  (function () { for (var c in FRAME_CLASS) if (HERO_FRAME_DATA[FRAME_CLASS[c]]) frameInstall(c, HERO_FRAME_DATA[FRAME_CLASS[c]]); })();
  // HeroAnim.setFramePoints(cls, doc): replace a class's points with a re-measured hero-points/<class>.json (doc.anims) or the compact table.
  function setFramePoints(cls, doc) {
    var C = normClass(cls); if (!doc || typeof doc !== 'object') return false;
    if (!doc.anims) return frameInstall(C, doc);
    var t = {}, k, a, i, o, r, P = ['hand', 'tip', 'hand2', 'tip2', 'blade', 'chest'], j;
    for (k in doc.anims) {
      a = doc.anims[k]; if (!a || !Array.isArray(a.frames)) continue;
      var arr = [a.duration_ms, a.hit_frame != null ? a.hit_frame : a.cast_frame != null ? a.cast_frame : -1, a.loop ? 1 : 0];
      for (i = 0; i < a.frames.length; i++) {
        o = a.frames[i] || {}; r = [];
        for (j = 0; j < P.length; j++) { var q = o[P[j]]; r.push(Array.isArray(q) ? q[0] : null, Array.isArray(q) ? q[1] : null); }
        r.push(o.arrow ? 1 : 0, Array.isArray(o.corr) ? o.corr[0] : 0, Array.isArray(o.corr) ? o.corr[1] : 0); arr.push(r);
      }
      t[k] = arr;
    }
    return frameInstall(C, t);
  }
  // which clip hero-frames.js plays (clipFor): training clips when the weapon is not a god weapon
  function frameClipName(poseName, training, air, speed) {
    var name = 'idle';
    if (poseName === 'attack') name = 'attack';
    else if (poseName === 'skill') name = 'skill';
    else if (poseName === 'hit' || poseName === 'hurt') name = 'hurt';
    else if (poseName === 'down' || poseName === 'death') name = 'death';
    else if (air) name = 'jump';
    else if (Math.abs(+speed || 0) > 25) name = 'walk';
    if (training && FRAME_TRAINING[name]) return FRAME_TRAINING[name];
    return name;
  }
  function frameIdxAt(clip, tMs) {
    var t = Math.max(0, +tMs || 0), i = Math.floor(t / clip.ms);
    return clip.loop ? i % clip.n : Math.min(clip.n - 1, i);
  }
  function fpPt(f, o, k, off, j, fbj) {   // one point, hero units; NaN -> fallback slot fbj
    if (!isFinite(f[o + j])) j = fbj;
    return [(f[o + j] + (off ? f[o + 13] : 0)) * k, (f[o + j + 1] + (off ? f[o + 14] : 0)) * k];
  }
  // points of frame idx of a clip, hero units, facing right (drawHeroAnim mirrors). off: hero-frames.js v45 drawKey affine reading.
  function framePts(clip, idx, k, off) {
    var f = clip.f, o = (Math.max(0, Math.min(clip.n - 1, idx | 0))) * FRAME_REC;
    var r = { hand: fpPt(f, o, k, off, 0, 0), tip: fpPt(f, o, k, off, 2, 2), hand2: fpPt(f, o, k, off, 4, 0), tip2: fpPt(f, o, k, off, 6, 4), blade: null, chest: null, arrow: f[o + 12] > 0.5, angle: 0, frame: idx | 0 };
    if (!isFinite(f[o + 6])) r.tip2 = isFinite(f[o + 4]) ? r.hand2 : r.tip;
    r.blade = isFinite(f[o + 8]) ? fpPt(f, o, k, off, 8, 8) : [(r.hand[0] + r.tip[0]) / 2, (r.hand[1] + r.tip[1]) / 2];
    r.chest = isFinite(f[o + 10]) ? fpPt(f, o, k, off, 10, 10) : [12 * k, -232 * k];
    r.angle = Math.atan2(r.tip[1] - r.hand[1], r.tip[0] - r.hand[0]);
    return r;
  }
  // smoothed points at a time between frames (trails only): hand lerp, tip in polar about the hand (shortest angle)
  function framePtsSmooth(clip, tMs, k, off) {
    var t = Math.max(0, +tMs || 0), x = t / clip.ms, i0 = Math.floor(x), fr = x - i0, a = framePts(clip, clip.loop ? i0 % clip.n : Math.min(clip.n - 1, i0), k, off);
    var i1 = clip.loop ? (i0 + 1) % clip.n : Math.min(clip.n - 1, i0 + 1); if (i1 === a.frame || fr < 1e-3) return a;
    var b = framePts(clip, i1, k, off);
    function mix(p, q) { return [p[0] + (q[0] - p[0]) * fr, p[1] + (q[1] - p[1]) * fr]; }
    function polar(h0, t0, h1, t1, h) {
      var a0 = Math.atan2(t0[1] - h0[1], t0[0] - h0[0]), a1 = Math.atan2(t1[1] - h1[1], t1[0] - h1[0]), d = a1 - a0;
      while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
      var L0 = Math.sqrt((t0[0] - h0[0]) * (t0[0] - h0[0]) + (t0[1] - h0[1]) * (t0[1] - h0[1])), L1 = Math.sqrt((t1[0] - h1[0]) * (t1[0] - h1[0]) + (t1[1] - h1[1]) * (t1[1] - h1[1]));
      var an = a0 + d * fr, L = L0 + (L1 - L0) * fr; return [h[0] + Math.cos(an) * L, h[1] + Math.sin(an) * L];
    }
    var h = mix(a.hand, b.hand), h2 = mix(a.hand2, b.hand2);
    return { hand: h, tip: polar(a.hand, a.tip, b.hand, b.tip, h), hand2: h2, tip2: polar(a.hand2, a.tip2, b.hand2, b.tip2, h2), blade: polar(a.hand, a.blade, b.hand, b.blade, h),
      chest: mix(a.chest, b.chest), arrow: fr < 0.5 ? a.arrow : b.arrow, angle: 0, frame: a.frame };
  }
  function frameClipOf(cls, name) { var S = FRAME_SETS[cls]; if (!S) return null; return S[name] || (name.indexOf('training/') === 0 ? S[name.slice(9)] : null) || S.idle || null; }
  // HeroAnim.pointsFor(cls, clipOrPose, frameIdx, opts) -> { hand, tip, hand2, tip2, blade, chest, arrow, angle, frame } in hero units
  // (feet at 0,0, facing right, before hero.scale). clipOrPose: a manifest clip ('attack', 'skill', 'idle', 'walk', 'jump', 'training/attack',
  // 'training/idle') or a game pose; opts { training, scale (hero units per canvas px, default FRAME_SCALE), canvas: true (canvas px rel. foot),
  // affine: 'offset' (match hero-frames.js v45 drawKey) }. null when the class has no points.
  function pointsFor(cls, clip, frameIdx, opts) {
    var C = normClass(cls), o = opts || {}, nm = String(clip || 'idle');
    if (!FRAME_SETS[C]) return null;
    if (!(FRAME_SETS[C][nm])) nm = frameClipName(nm, !!o.training, false, 0);
    var c = frameClipOf(C, nm); if (!c) return null;
    var k = o.canvas ? 1 : (finNum(o.scale) > 0 ? finNum(o.scale) : FRAME_PX), r = framePts(c, finNum(frameIdx) || 0, k, o.affine === 'offset');
    r.clip = nm; r.mark = c.mark; return r;
  }
  function frameExplicit(v) {
    if (!v || typeof v !== 'object' || !Array.isArray(v.hand) || !Array.isArray(v.tip)) return null;
    function P(a) { return Array.isArray(a) && isFinite(+a[0]) && isFinite(+a[1]) ? [+a[0], +a[1]] : null; }
    var h = P(v.hand), t = P(v.tip); if (!h || !t) return null;
    var h2 = P(v.hand2) || h, r = { hand: h, tip: t, hand2: h2, tip2: P(v.tip2) || (P(v.hand2) ? h2 : t), blade: P(v.blade) || [(h[0] + t[0]) / 2, (h[1] + t[1]) / 2],
      chest: P(v.chest) || [12 * FRAME_PX, -232 * FRAME_PX], arrow: !!v.arrow, angle: 0, frame: -1 };
    r.angle = Math.atan2(t[1] - h[1], t[0] - h[0]); return r;
  }
  // frame context for drawHeroAnim / getWeaponTip, or null (paper doll). ts = the body clock in seconds (getPose().ts).
  function frameContext(hero, poseName, ageMs, opts, cls, W, ts, clipName) {
    var ex = frameExplicit(opts && opts.framePoints) || frameExplicit(hero.framePoints);
    var auto = hero.frameBody === true || hero.frameIndex != null;
    if (!ex && !auto) return null;
    var k = finNum(hero.frameScale) > 0 ? finNum(hero.frameScale) : FRAME_PX, off = hero.frameAffine === 'offset' || (opts && opts.frameAffine === 'offset');
    var training = !(W && W.god), air = hero.onGround === false && !hero.onLadder;
    var name = typeof hero.frameClip === 'string' ? hero.frameClip : (clipName && (clipName !== 'walk' || Math.abs(+hero.vx || 0) > 25)) ? (training && FRAME_TRAINING[clipName] ? FRAME_TRAINING[clipName] : clipName) : frameClipName(poseName, training, air, hero.vx);
    var clip = FRAME_SETS[cls] ? frameClipOf(cls, name) : null;
    if (!ex && !clip) return null;
    var age = Math.max(0, +ageMs || 0), t = clip ? (clip.loop ? (ts || 0) * 1000 : age) : 0;
    var idx = clip ? (hero.frameIndex != null && isFinite(+hero.frameIndex) ? Math.max(0, +hero.frameIndex | 0) % clip.n : frameIdxAt(clip, t)) : 0;
    var cur = ex || framePts(clip, idx, k, off);
    var markIdx = clip && clip.mark >= 0 ? clip.mark : -1, skillClip = FRAME_SETS[cls] ? frameClipOf(cls, 'skill') : null;
    return { cls: cls, clip: clip, name: name, idx: idx, t: t, k: k, off: off, explicit: !!ex, cur: cur,
      hit: markIdx >= 0 ? framePts(clip, markIdx, k, off) : cur,
      cast: skillClip && skillClip.mark >= 0 ? framePts(skillClip, skillClip.mark, k, off) : cur };
  }
  // effect clock: the impact u of the effect lands on the manifest contact frame; after it the effect runs at v12 speed
  function frameFxAge(FM, p0pose, cls, sid, W, ageMs) {
    var c = FM.clip, age = Math.max(0, +ageMs || 0);
    if (!c || c.mark < 0 || (p0pose !== 'attack' && p0pose !== 'skill')) return age;
    var D = DURATIONS[p0pose], hitMs = c.mark * c.ms;
    var uI = p0pose === 'skill' ? (FRAME_SKILL_U[cls + ':' + sid] || 0.36) : (W && W.god ? FRAME_HIT_U[W.gkind || 'scythe'] : FRAME_HIT_U[cls]) || 0.36;
    if (hitMs <= 0) return age;
    return age < hitMs ? age * (uI * D / hitMs) : uI * D + (age - hitMs);
  }
  function frameTrail(FM, W, n, step) {   // newest first, weaponPoints layout
    var out = [], i, c = FM.clip;
    for (i = 0; i < n; i++) {
      var a = FM.t - i * step; if (i && a < 0) break;
      var q = { fp: (i === 0 || !c) ? FM.cur : framePtsSmooth(c, a, FM.k, FM.off) };
      out.push(weaponPoints(q, FM.cls, W));
    }
    return out;
  }
  var FMX = null;   // frame context of the hero whose effects are being drawn (null = paper doll)
  // anchor helpers: frame points when present, else the v12 procedural geometry (identical output)
  function wMuz(q, add) { if (q && q.fp) return [q.fp.tip[0], q.fp.tip[1]]; var h = handPos(q); return bodyPoint(q, h[0] + add, h[1], true); }
  function wPivot(p) { return p.fp ? [p.fp.chest[0], p.fp.chest[1]] : [CUR.shF[0] + p.dx, CUR.shF[1] + p.dy + p.upDy * 0.5]; }
  function wLen(p) { var a = p.fp.hand, b = p.fp.tip; return Math.sqrt((b[0] - a[0]) * (b[0] - a[0]) + (b[1] - a[1]) * (b[1] - a[1])); }

  // ---------------------------------------------------------------- small drawing helpers
  function inkStyle(ctx, w) { ctx.strokeStyle = INK; ctx.lineWidth = w || 1.3; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; }
  function fillInk(ctx, fill, w) { ctx.fillStyle = fill; ctx.fill(); inkStyle(ctx, w); ctx.stroke(); }
  function ell(ctx, x, y, rx, ry, fill, w) { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); fillInk(ctx, fill, w); }
  function glow(ctx, fn) { ctx.save(); ctx.globalCompositeOperation = 'lighter'; fn(); ctx.restore(); }
  function star4(ctx, x, y, r, rot, color, a) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot || 0); ctx.globalAlpha = clamp01(a == null ? 1 : a); ctx.fillStyle = color;
    ctx.beginPath(); ctx.moveTo(0, -r);
    ctx.quadraticCurveTo(r * 0.14, -r * 0.14, r, 0); ctx.quadraticCurveTo(r * 0.14, r * 0.14, 0, r);
    ctx.quadraticCurveTo(-r * 0.14, r * 0.14, -r, 0); ctx.quadraticCurveTo(-r * 0.14, -r * 0.14, 0, -r);
    ctx.fill(); ctx.restore();
  }
  function leafShape(ctx, x, y, size, rot, color) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.fillStyle = color; ctx.strokeStyle = INK; ctx.lineWidth = 0.6;
    ctx.beginPath(); ctx.moveTo(0, -size); ctx.quadraticCurveTo(size * 0.9, -size * 0.1, 0, size); ctx.quadraticCurveTo(-size * 0.9, -size * 0.1, 0, -size);
    ctx.fill(); ctx.stroke(); ctx.restore();
  }
  function radial(ctx, x, y, r, color, a) {
    var g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, alpha(color, a)); g.addColorStop(1, alpha(color, 0));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  function ring(ctx, x, y, r, w, color, a, fy) {
    ctx.save(); ctx.translate(x, y); if (fy) ctx.scale(1, fy);
    ctx.globalAlpha = clamp01(a); ctx.strokeStyle = color; ctx.lineWidth = w;
    ctx.beginPath(); ctx.arc(0, 0, Math.max(0.01, r), 0, Math.PI * 2); ctx.stroke(); ctx.restore();
  }
  function burst(ctx, x, y, r, rays, rot, color, a) { // spiky impact star
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.globalAlpha = clamp01(a); ctx.fillStyle = color; ctx.beginPath();
    for (var i = 0; i < rays * 2; i++) {
      var rr = i % 2 ? r * 0.38 : r * (i % 4 === 0 ? 1 : 0.72), an = i / (rays * 2) * Math.PI * 2;
      var px = Math.cos(an) * rr, py = Math.sin(an) * rr; if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
    }
    ctx.closePath(); ctx.fill(); ctx.restore();
  }
  // tapered glowing crescent along an arc; angles use the pose convention (0 = down, + = forward, PI = up)
  function crescent(ctx, cx, cy, R, aHead, aTail, W, pal, a, fy) {
    var layers = [[2.1, pal.outer, 0.32], [1.25, pal.mid, 0.85], [0.55, pal.core, 1]], N = 20;
    if (DET.on && a > 0.02) detCrescentUnder(ctx, cx, cy, R, aHead, aTail, W, a, fy);
    glow(ctx, function () {
      for (var L = 0; L < layers.length; L++) {
        var lw = layers[L][0], col = layers[L][1], la = layers[L][2];
        ctx.globalAlpha = clamp01(a * la); ctx.fillStyle = col; ctx.beginPath();
        var i, t, an, w, pts = [];
        for (i = 0; i <= N; i++) { t = i / N; an = lerp(aHead, aTail, t); w = W * lw * Math.sin(Math.PI * Math.pow(t, 0.7)); pts.push([an, w]); }
        for (i = 0; i <= N; i++) {
          var r = R + pts[i][1] * 0.55, px = cx + Math.sin(pts[i][0]) * r, py = cy + Math.cos(pts[i][0]) * r * (fy || 1);
          if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
        }
        for (i = N; i >= 0; i--) {
          var r2 = R - pts[i][1] * 0.45; ctx.lineTo(cx + Math.sin(pts[i][0]) * r2, cy + Math.cos(pts[i][0]) * r2 * (fy || 1));
        }
        ctx.closePath(); ctx.fill();
      }
    });
    if (DET.on && a > 0.02) detCrescentOver(ctx, cx, cy, R, aHead, aTail, W, pal, a, fy);
  }
  function beam(ctx, x0, y0, x1, y1, w, pal, a) { // glowing straight streak (tapers at x0 tail)
    var dx = x1 - x0, dy = y1 - y0, len = Math.sqrt(dx * dx + dy * dy) || 1, nx = -dy / len, ny = dx / len;
    var layers = [[2.6, pal.outer, 0.3], [1.5, pal.mid, 0.85], [0.6, pal.core, 1]];
    glow(ctx, function () {
      for (var i = 0; i < layers.length; i++) {
        var hw = w * layers[i][0] / 2; ctx.globalAlpha = clamp01(a * layers[i][2]); ctx.fillStyle = layers[i][1];
        ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1 + nx * hw, y1 + ny * hw); ctx.lineTo(x1 + dx / len * hw * 1.6, y1 + dy / len * hw * 1.6);
        ctx.lineTo(x1 - nx * hw, y1 - ny * hw); ctx.closePath(); ctx.fill();
      }
    });
    if (DET.on && a > 0.02) detBeam(ctx, x0, y0, x1, y1, w, pal, a);
  }
  // deterministic spark shower. u0 = effect progress at which it spawns.
  function sparks(ctx, pal, ox, oy, u, u0, n, seed, o) {
    var tau = (u - u0) * 0.28; if (tau < 0) return;
    glow(ctx, function () {
      for (var i = 0; i < n; i++) {
        var r = rng(seed * 131 + i * 17 + 7), an = lerp(o.a0, o.a1, r()), sp = lerp(o.s0, o.s1, r()), life = o.life * (0.6 + r() * 0.5);
        if (tau > life) continue; var k = tau / life;
        var x = ox + Math.cos(an) * sp * tau, y = oy + Math.sin(an) * sp * tau + 0.5 * 320 * tau * tau;
        if (DET.on && DET.budget > 0) { DET.budget--; var vx = Math.cos(an) * sp, vy = Math.sin(an) * sp + 320 * tau; ctx.globalAlpha = clamp01((1 - k) * 0.7); ctx.strokeStyle = pal.spark; ctx.lineWidth = Math.max(0.5, o.size * 0.32); ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - vx * 0.035, y - vy * 0.035); ctx.stroke(); }
        star4(ctx, x, y, o.size * (1 - k * 0.7) * (0.6 + r() * 0.7), r() * 3 + tau * 8, i % 3 ? pal.spark : pal.core, 1 - k);
      }
    });
  }
  function leaves(ctx, ox, oy, u, u0, n, seed, spread) {
    var tau = (u - u0) * 0.28; if (tau < 0) return;
    for (var i = 0; i < n; i++) {
      var r = rng(seed * 977 + i * 31 + 3), an = lerp(spread[0], spread[1], r()), sp = 40 + r() * 70, life = 0.34;
      if (tau > life) continue; var k = tau / life;
      ctx.globalAlpha = 1 - k * k;
      leafShape(ctx, ox + Math.cos(an) * sp * tau, oy + Math.sin(an) * sp * tau + 0.5 * 160 * tau * tau, 1.9 * (1 - k * 0.3), tau * 14 + r() * 6, i % 2 ? '#ff9a3c' : '#7ed957');
      ctx.globalAlpha = 1;
    }
  }
  function impact(ctx, pal, x, y, u, u0, size, fy) {
    var k = seg(u, u0, u0 + 0.22); if (k <= 0 || k >= 1) return;
    var e = EASE.out(k), rmf = DET.rm ? 0.45 : 1;
    glow(ctx, function () {
      radial(ctx, x, y, size * (1.1 + e), pal.core, (1 - k) * 0.9 * rmf);
      burst(ctx, x, y, size * (0.5 + 1.1 * e), 8, 0.4, pal.mid, (1 - k) * 0.95);
      burst(ctx, x, y, size * (0.3 + 0.7 * e), 8, 0.0, pal.core, (1 - k));
      ring(ctx, x, y, size * (0.4 + 1.4 * e), 1.6 * (1 - k) + 0.3, pal.core, 1 - k, fy);
    });
    if (DET.on) detImpact(ctx, x, y, size, k, pal.mid, ((x * 31 + y * 17) | 0) + ((u0 * 100) | 0), fy);
  }

  // ---------------------------------------------------------------- DETAIL PASS (v12): anime cel-shaded layering on top of every effect
  // Style: matches the hero / dragon style sheet. Bold dark ink rims, hard-edged (cel) light bands, black / red / gold accents on cores and rims.
  // Adds: additive inner core + outer bloom, ink-rimmed slash smears with tapered ends and afterimage echoes, speed lines, 1-2 frame white impact
  // frames, shockwave rings, fine sparks / embers with gravity and motion streaks, element detail (fire embers + heat shimmer, ice shards,
  // petals / leaves, smoky wisps), soft ground light.
  // FULL mode only (DET.on). Low / fallback (hero.lowFx, effectsLow, effects:'low', skillFxScale <= 2) skips all of it, so it draws exactly
  // the v11 effects and stays cheap. prefers-reduced-motion (matchMedia, read at most once a second): no white frames / flashing.
  // Every extra particle draws from a per-layer budget (DET_BUDGET). Glow dots use cached unit radial gradients (one per colour per context).
  var DET = { on: false, rm: false, budget: 0 };
  var DET_BUDGET = 110;
  var DINK = '#14060c', DGOLD = '#ffc94a', DGOLD_HI = '#fff0b8', DRED = '#c0142e', DRED_HI = '#ff4d5e';
  var RMQ = { v: false, at: -1e9 };
  function reducedMotion() {
    var t = nowMs(); if (t >= RMQ.at && t - RMQ.at < 1000) return RMQ.v; RMQ.at = t;
    var g = typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : null;
    try { RMQ.v = !!(g && typeof g.matchMedia === 'function' && g.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (err) { RMQ.v = false; }
    return RMQ.v;
  }
  function detBegin(low, k) { DET.on = !low && !(k > 0 && k <= 2); DET.rm = reducedMotion(); DET.budget = DET_BUDGET; }
  function detTake(n) { if (DET.budget < n) return false; DET.budget -= n; return true; }
  var GCACHE = typeof WeakMap !== 'undefined' ? new WeakMap() : null, GFALL = { n: 0, m: {} };
  function gradFor(ctx, col) {
    var m; if (GCACHE) { m = GCACHE.get(ctx); if (!m) { m = { n: 0, m: {} }; try { GCACHE.set(ctx, m); } catch (err) { m = GFALL; } } } else m = GFALL;
    var g = m.m[col]; if (g) return g;
    if (m.n > 64) { m.m = {}; m.n = 0; }
    g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, alpha(col, 1)); g.addColorStop(0.28, alpha(col, 0.62)); g.addColorStop(0.6, alpha(col, 0.18)); g.addColorStop(1, alpha(col, 0));
    m.m[col] = g; m.n++; return g;
  }
  // soft glow dot from a cached unit gradient (no per-call gradient allocation)
  function softDot(ctx, x, y, r, col, a) {
    if (!(a > 0.004) || !(r > 0.05) || !isFinite(x) || !isFinite(y)) return;
    ctx.save(); ctx.translate(x, y); ctx.scale(r, r); ctx.globalAlpha = clamp01(a); ctx.fillStyle = gradFor(ctx, col);
    ctx.beginPath(); ctx.arc(0, 0, 1, 0, 6.2832); ctx.fill(); ctx.restore();
  }
  // soft additive light pool on the floor (flattened)
  function groundLight(ctx, x, y, r, col, a) {
    if (!(a > 0.01)) return;
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.translate(x, y); ctx.scale(1, 0.24);
    softDot(ctx, 0, 0, r, col, a * 0.75); softDot(ctx, 0, 0, r * 0.42, DGOLD_HI, a * 0.35); ctx.restore();
  }
  // anime speed lines: tapered wedges radiating from (cx, cy) between r0 and r1 inside the angle fan [rot - spread/2, rot + spread/2]
  function speedLines(ctx, cx, cy, r0, r1, n, rot, spread, col, a, seed, w) {
    if (!(a > 0.02) || !detTake(Math.ceil(n / 3))) return;
    var r = rng(seed * 7919 + 13), i;
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = clamp01(a); ctx.fillStyle = col; ctx.beginPath();
    for (i = 0; i < n; i++) {
      var an = spread >= 6.28 ? (i + r() * 0.7) / n * 6.2832 + rot : rot + (r() - 0.5) * spread, ca = Math.cos(an), sa = Math.sin(an);
      var a0 = r0 * (0.75 + r() * 0.5), a1 = r1 * (0.6 + r() * 0.55), hw = (w || 1.4) * (0.45 + r() * 0.8);
      ctx.moveTo(cx + ca * a0 - sa * hw, cy + sa * a0 + ca * hw); ctx.lineTo(cx + ca * a1, cy + sa * a1); ctx.lineTo(cx + ca * a0 + sa * hw, cy + sa * a0 - ca * hw); ctx.closePath();
    }
    ctx.fill(); ctx.restore();
  }
  // parallel speed streaks along a direction (dashes, beams, arrows): band of width `band` centred on (x, y), streaks length `len` pointing back
  function streaks(ctx, x, y, dx, dy, len, band, n, col, a, seed, w) {
    if (!(a > 0.02) || !detTake(Math.ceil(n / 3))) return;
    var L = Math.sqrt(dx * dx + dy * dy) || 1, ux = dx / L, uy = dy / L, nx = -uy, ny = ux, r = rng(seed * 6007 + 5), i;
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = clamp01(a); ctx.fillStyle = col; ctx.beginPath();
    for (i = 0; i < n; i++) {
      var o = (r() - 0.5) * band, sx = x + nx * o + ux * (r() - 0.5) * len * 0.6, sy = y + ny * o + uy * (r() - 0.5) * len * 0.6, l = len * (0.45 + r() * 0.7), hw = (w || 1) * (0.5 + r() * 0.7);
      ctx.moveTo(sx + nx * hw, sy + ny * hw); ctx.lineTo(sx - ux * l, sy - uy * l); ctx.lineTo(sx - nx * hw, sy - ny * hw); ctx.closePath();
    }
    ctx.fill(); ctx.restore();
  }
  // cel shockwave: dark ink ring + hard gold band + bright core hairline (flattened by fy)
  function shockRing(ctx, x, y, r, w, col, a, fy) {
    if (!(a > 0.02) || !(r > 0.3)) return;
    ctx.save(); ctx.translate(x, y); if (fy) ctx.scale(1, fy);
    ctx.lineWidth = w * 1.9; ctx.strokeStyle = DINK; ctx.globalAlpha = clamp01(a * 0.42); ctx.beginPath(); ctx.arc(0, 0, r, 0, 6.2832); ctx.stroke();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineWidth = w; ctx.strokeStyle = col; ctx.globalAlpha = clamp01(a * 0.9); ctx.stroke();
    ctx.lineWidth = Math.max(0.5, w * 0.35); ctx.strokeStyle = DGOLD_HI; ctx.globalAlpha = clamp01(a); ctx.stroke();
    ctx.lineWidth = Math.max(0.4, w * 0.45); ctx.strokeStyle = col; ctx.globalAlpha = clamp01(a * 0.45); ctx.beginPath(); ctx.arc(0, 0, r * 0.78, 0, 6.2832); ctx.stroke();
    ctx.restore();
  }
  // 1-2 frame white impact frame (skipped with reduced motion)
  function whiteFrame(ctx, x, y, r, k) {
    if (DET.rm || k >= 1) return;
    var a = (1 - k) * (1 - k);
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    softDot(ctx, x, y, r, '#ffffff', a * 0.9); ctx.globalAlpha = clamp01(a); ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(x, y, r * 0.22 * (1 - k * 0.5), 0, 6.2832); ctx.fill();
    ctx.restore();
  }
  // embers: tiny hot dots with motion streaks and gravity. cols: [hot, mid]. up < 0 = rise (fire), > 0 = fall
  function embers(ctx, x, y, R, u, n, seed, cols, a, g) {
    if (!(a > 0.02)) return; n = Math.min(n, DET.budget); if (n <= 0) return; DET.budget -= n;
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
    for (var i = 0; i < n; i++) {
      var r = rng(seed * 313 + i * 41 + 9), ph = (u * (1.2 + r() * 0.9) + r()) % 1, an = r() * 6.2832, sp = R * (0.5 + r() * 0.9);
      var px = x + Math.cos(an) * sp * ph, py = y + Math.sin(an) * sp * ph * 0.7 + g * R * ph * ph, vx = Math.cos(an) * sp, vy = Math.sin(an) * sp * 0.7 + 2 * g * R * ph;
      var aa = a * Math.sin(ph * Math.PI) * (0.6 + 0.4 * r()), sz = 0.6 + r() * 0.9;
      ctx.globalAlpha = clamp01(aa * 0.8); ctx.strokeStyle = cols[1]; ctx.lineWidth = sz; ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px - vx * 0.06, py - vy * 0.06); ctx.stroke();
      ctx.globalAlpha = clamp01(aa); ctx.fillStyle = cols[0]; ctx.beginPath(); ctx.arc(px, py, sz * 0.75, 0, 6.2832); ctx.fill();
    }
    ctx.restore();
  }
  function petalShape(ctx, x, y, s, rot, col, a) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.globalAlpha = clamp01(a); ctx.fillStyle = col; ctx.strokeStyle = DINK; ctx.lineWidth = 0.5;
    ctx.beginPath(); ctx.moveTo(0, -s); ctx.quadraticCurveTo(s * 0.9, -s * 0.2, s * 0.15, s); ctx.lineTo(0, s * 0.7); ctx.lineTo(-s * 0.15, s); ctx.quadraticCurveTo(-s * 0.9, -s * 0.2, 0, -s);
    ctx.fill(); ctx.stroke(); ctx.globalAlpha = clamp01(a * 0.7); ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.ellipse(-s * 0.2, -s * 0.35, s * 0.16, s * 0.32, 0.3, 0, 6.2832); ctx.fill(); ctx.restore();
  }
  function iceShard(ctx, x, y, s, rot, a) {   // cel: light face + shadow face + ink rim + white glint
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.globalAlpha = clamp01(a); ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(0, -s); ctx.lineTo(s * 0.42, 0); ctx.lineTo(0, s * 0.8); ctx.lineTo(-s * 0.42, 0); ctx.closePath();
    ctx.fillStyle = '#bfefff'; ctx.fill();
    ctx.beginPath(); ctx.moveTo(0, -s); ctx.lineTo(s * 0.42, 0); ctx.lineTo(0, s * 0.8); ctx.closePath(); ctx.fillStyle = '#5fb8e8'; ctx.fill();
    ctx.beginPath(); ctx.moveTo(0, -s); ctx.lineTo(s * 0.42, 0); ctx.lineTo(0, s * 0.8); ctx.lineTo(-s * 0.42, 0); ctx.closePath(); ctx.strokeStyle = DINK; ctx.lineWidth = 0.55; ctx.stroke();
    ctx.globalAlpha = clamp01(a * 0.9); ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.moveTo(-s * 0.08, -s * 0.7); ctx.lineTo(-s * 0.26, -s * 0.05); ctx.lineTo(-s * 0.12, -s * 0.05); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  // smoky wisp: a dark curling stroke with a coloured rim light
  function wisp(ctx, x, y, len, ph, col, a) {
    var i, pts = [];
    for (i = 0; i <= 6; i++) { var t = i / 6; pts.push([x + Math.sin(t * 4 + ph * 6.28) * len * 0.22 * t, y - t * len]); }
    ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (i = 1; i < pts.length; i += 2) softDot(ctx, pts[i][0], pts[i][1], len * (0.16 + i * 0.03), '#140a1c', a * 0.4);   // soft dark smoke
    ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); for (i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = clamp01(a * 0.55); ctx.strokeStyle = col; ctx.lineWidth = Math.max(0.5, len * 0.035); ctx.stroke();
    ctx.restore();
  }
  // element detail around (x, y) with radius R. env 0..1 = intensity. u drives the cycle (deterministic, no Math.random)
  function elemFx(ctx, el, x, y, R, u, env, seed, pal, n) {
    if (!(env > 0.02) || !el) return;
    var i, r, cnt = Math.min(n || 8, DET.budget); if (cnt <= 0) return; DET.budget -= cnt;
    if (el === 'fire' || el === 'blood') {
      var hot = el === 'blood' ? DRED_HI : '#ffd36b', mid = el === 'blood' ? DRED : '#ff6a1a';
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      for (i = 0; i < cnt; i++) {   // rising embers that flicker
        r = rng(seed * 211 + i * 37 + 1); var ph = (u * (1.4 + r()) + r()) % 1, ex = x + (r() - 0.5) * R * 1.6 + Math.sin(ph * 9 + i) * R * 0.08, ey = y + R * 0.3 - ph * R * 1.5;
        var fa = env * Math.sin(ph * Math.PI) * (0.55 + 0.45 * Math.abs(Math.sin(u * 50 + i * 2)));
        softDot(ctx, ex, ey, 1.6 + r() * 1.6, mid, fa * 0.8); ctx.globalAlpha = clamp01(fa); ctx.fillStyle = hot; ctx.beginPath(); ctx.arc(ex, ey, 0.55 + r() * 0.5, 0, 6.2832); ctx.fill();
      }
      ctx.globalAlpha = clamp01(env * 0.14); ctx.strokeStyle = '#fff4d6'; ctx.lineWidth = 0.9;   // heat shimmer
      for (i = 0; i < 3; i++) {
        ctx.beginPath(); for (var k = 0; k <= 8; k++) { var t = k / 8, sx = x + (i - 1) * R * 0.45 + Math.sin(t * 7 + u * 40 + i * 2) * R * 0.06, sy = y + R * 0.2 - t * R * 1.2; if (k) ctx.lineTo(sx, sy); else ctx.moveTo(sx, sy); }
        ctx.stroke();
      }
      ctx.restore();
    } else if (el === 'ice') {
      for (i = 0; i < cnt; i++) {   // shards thrown out and falling with gravity, white glints
        r = rng(seed * 223 + i * 43 + 3); var ph2 = (u * (1.1 + r() * 0.6) + r()) % 1, an = -0.3 - r() * 2.5, sp = R * (0.6 + r() * 0.8);
        var ix = x + Math.cos(an) * sp * ph2, iy = y + Math.sin(an) * sp * ph2 + R * 1.4 * ph2 * ph2, ia = env * Math.sin(ph2 * Math.PI);
        iceShard(ctx, ix, iy, 2 + r() * 2.2, an + ph2 * 5, ia);
        if (i % 3 === 0) glow(ctx, function () { star4(ctx, ix, iy, 2.4, u * 6, '#ffffff', ia * Math.abs(Math.sin(u * 30 + i))); });
      }
    } else if (el === 'nature') {
      for (i = 0; i < cnt; i++) {   // sakura petals and leaves drifting on a swirl, gentle gravity
        r = rng(seed * 227 + i * 47 + 5); var ph3 = (u * (0.8 + r() * 0.5) + r()) % 1, an3 = r() * 6.2832 + ph3 * 3;
        var lx = x + Math.cos(an3) * R * (0.4 + ph3 * 0.8), ly = y - R * 0.2 + Math.sin(an3) * R * 0.35 + ph3 * R * 0.6, la = env * Math.sin(ph3 * Math.PI);
        if (i % 3 === 2) { ctx.globalAlpha = clamp01(la); leafShape(ctx, lx, ly, 1.8 + r(), ph3 * 8 + i, i % 2 ? '#7ed957' : '#e8a33a'); ctx.globalAlpha = 1; }
        else petalShape(ctx, lx, ly, 2.3 + r() * 1.2, ph3 * 7 + i, i % 2 ? '#ffc3d2' : '#ff93b4', la);
      }
    } else if (el === 'shadow' || el === 'venom') {
      var rim = el === 'venom' ? '#9dff6a' : (pal && pal.mid) || '#a77bff';
      for (i = 0; i < Math.ceil(cnt / 2); i++) {   // smoky wisps curling up
        r = rng(seed * 229 + i * 53 + 7); var ph4 = (u * (0.9 + r() * 0.5) + r()) % 1;
        wisp(ctx, x + (r() - 0.5) * R * 1.4, y + R * 0.35 - ph4 * R * 0.5, R * (0.35 + r() * 0.35), ph4 + i, rim, env * Math.sin(ph4 * Math.PI));
      }
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      for (i = 0; i < Math.floor(cnt / 2); i++) {   // red / rim-coloured motes
        r = rng(seed * 233 + i * 59 + 11); var ph5 = (u * 1.3 + r()) % 1, mx = x + (r() - 0.5) * R * 1.5, my = y + R * 0.3 - ph5 * R;
        ctx.globalAlpha = clamp01(env * Math.sin(ph5 * Math.PI)); ctx.fillStyle = i % 2 ? DRED_HI : rim; ctx.beginPath(); ctx.arc(mx, my, 0.7 + r() * 0.5, 0, 6.2832); ctx.fill();
      }
      ctx.restore();
    } else if (el === 'earth') {
      for (i = 0; i < cnt; i++) {   // dust puffs + pebbles with gravity + gold embers
        r = rng(seed * 239 + i * 61 + 13); var ph6 = (u * 1.2 + r()) % 1, an6 = -0.4 - r() * 2.3, sp6 = R * (0.5 + r());
        var px = x + Math.cos(an6) * sp6 * ph6, py = y + Math.sin(an6) * sp6 * ph6 + R * 1.6 * ph6 * ph6, pa = env * (1 - ph6);
        if (i % 2) { ctx.save(); ctx.globalAlpha = clamp01(pa * 0.4); ctx.fillStyle = '#d8bf96'; ctx.beginPath(); ctx.arc(px, py, 2 + ph6 * 3, 0, 6.2832); ctx.fill(); ctx.restore(); }
        else { ctx.save(); ctx.translate(px, py); ctx.rotate(ph6 * 6 + i); ctx.globalAlpha = clamp01(pa); ctx.fillStyle = '#6b4a2b'; ctx.strokeStyle = DINK; ctx.lineWidth = 0.5; ctx.beginPath(); ctx.moveTo(-1.4, -1); ctx.lineTo(1.5, -0.8); ctx.lineTo(0.9, 1.3); ctx.lineTo(-1.2, 1); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore(); }
      }
      embers(ctx, x, y, R * 0.9, u, 5, seed + 17, [DGOLD_HI, DGOLD], env * 0.9, 0.9);
    } else if (el === 'wind') {
      ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
      for (i = 0; i < Math.ceil(cnt / 2); i++) {   // curved wind streaks
        r = rng(seed * 241 + i * 67 + 17); var ph7 = (u * 1.6 + r()) % 1, wy = y + (r() - 0.5) * R * 1.2, wx = x - R * 0.6 + ph7 * R * 1.6, wl = R * (0.35 + r() * 0.4);
        ctx.globalAlpha = clamp01(env * Math.sin(ph7 * Math.PI) * 0.7); ctx.strokeStyle = i % 2 ? '#ffffff' : (pal && pal.mid) || '#6df0a4'; ctx.lineWidth = 0.9;
        ctx.beginPath(); ctx.moveTo(wx, wy); ctx.quadraticCurveTo(wx - wl * 0.5, wy - wl * 0.18, wx - wl, wy + wl * 0.05); ctx.stroke();
      }
      ctx.restore();
      for (i = 0; i < Math.floor(cnt / 2); i++) { r = rng(seed * 251 + i * 71 + 19); var ph8 = (u * 1.3 + r()) % 1; ctx.globalAlpha = clamp01(env * Math.sin(ph8 * Math.PI)); leafShape(ctx, x - R * 0.5 + ph8 * R * 1.5, y + (r() - 0.5) * R + Math.sin(ph8 * 6) * 3, 1.7, ph8 * 9 + i, i % 2 ? '#7ed957' : '#e8a33a'); ctx.globalAlpha = 1; }
    } else {   // 'light' / 'arcane': gold motes rising + twinkles
      var c1 = el === 'arcane' ? ((pal && pal.spark) || '#d9b8ff') : DGOLD_HI, c2 = DGOLD;
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      for (i = 0; i < cnt; i++) {
        r = rng(seed * 257 + i * 73 + 23); var ph9 = (u * (1 + r() * 0.6) + r()) % 1, gx = x + (r() - 0.5) * R * 1.6, gy = y + R * 0.3 - ph9 * R * 1.3, ga = env * Math.sin(ph9 * Math.PI);
        if (i % 3 === 0) star4(ctx, gx, gy, 1.8 + r() * 1.6, u * 5 + i, i % 2 ? c1 : '#ffffff', ga * Math.abs(Math.sin(u * 24 + i)));
        else { softDot(ctx, gx, gy, 2 + r() * 1.5, c2, ga * 0.6); ctx.globalAlpha = clamp01(ga); ctx.fillStyle = c1; ctx.beginPath(); ctx.arc(gx, gy, 0.6, 0, 6.2832); ctx.fill(); }
      }
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }
  // full impact accent: white frame (1-2 frames), radial speed lines, cel shockwave, embers with gravity
  function detImpact(ctx, x, y, size, k, col, seed, fy, el) {
    if (k <= 0 || k >= 1 || !detTake(3)) return;
    var e = EASE.out(k);
    whiteFrame(ctx, x, y, size * 2.2, k / 0.3);
    ctx.save(); ctx.translate(x, y); if (fy) ctx.scale(1, Math.max(0.45, fy));   // ground impacts: flattened speed lines
    speedLines(ctx, 0, 0, size * (0.9 + 0.8 * e), size * (2.2 + 1.2 * e), 12, 0, 6.3, k < 0.4 ? '#ffffff' : DGOLD_HI, (1 - k) * 0.6, seed, size * 0.045 + 0.35);
    ctx.restore();
    shockRing(ctx, x, y, size * (0.5 + 2.0 * e), (2.4 * (1 - k) + 0.4) * Math.max(0.6, size / 12), col, 1 - k, fy);
    embers(ctx, x, y, size * 2.2, k * 0.55, 7, seed + 3, el === 'ice' ? ['#ffffff', '#8fe0ff'] : el === 'shadow' ? [DRED_HI, DRED] : [DGOLD_HI, '#ff7a1a'], 1 - k * 0.6, 0.8);
  }
  // crescent detail: drawn UNDER the glow bands (dark ink rim = cel outline; same footprint so effect extents do not grow)
  function detCrescentUnder(ctx, cx, cy, R, aHead, aTail, W, a, fy) {
    var N = 16, i, t, an, w;
    ctx.save(); ctx.globalAlpha = clamp01(a * 0.6); ctx.fillStyle = DINK; ctx.beginPath();
    for (i = 0; i <= N; i++) { t = i / N; an = lerp(aHead, aTail, t); w = W * 2.1 * Math.sin(Math.PI * Math.pow(t, 0.7)); var r = R + w * 0.55; if (i) ctx.lineTo(cx + Math.sin(an) * r, cy + Math.cos(an) * r * (fy || 1)); else ctx.moveTo(cx + Math.sin(an) * r, cy + Math.cos(an) * r * (fy || 1)); }
    for (i = N; i >= 0; i--) { t = i / N; an = lerp(aHead, aTail, t); w = W * 2.1 * Math.sin(Math.PI * Math.pow(t, 0.7)); var r2 = R - w * 0.45; ctx.lineTo(cx + Math.sin(an) * r2, cy + Math.cos(an) * r2 * (fy || 1)); }
    ctx.closePath(); ctx.fill(); ctx.restore();
  }
  // crescent detail OVER the bands: hard white core sliver, gold rim hairline, afterimage echoes (inside the arc), inner speed lines
  function detCrescentOver(ctx, cx, cy, R, aHead, aTail, W, pal, a, fy) {
    var N = 16, i, t, an, w, j, f = fy || 1;
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = clamp01(a); ctx.fillStyle = '#ffffff'; ctx.beginPath();   // hard cel core
    for (i = 0; i <= N; i++) { t = i / N; an = lerp(aHead, aTail, t * 0.8); w = W * 0.22 * Math.sin(Math.PI * Math.pow(t, 0.6)); var r = R + w * 0.5; if (i) ctx.lineTo(cx + Math.sin(an) * r, cy + Math.cos(an) * r * f); else ctx.moveTo(cx + Math.sin(an) * r, cy + Math.cos(an) * r * f); }
    for (i = N; i >= 0; i--) { t = i / N; an = lerp(aHead, aTail, t * 0.8); w = W * 0.22 * Math.sin(Math.PI * Math.pow(t, 0.6)); var r2 = R - w * 0.5; ctx.lineTo(cx + Math.sin(an) * r2, cy + Math.cos(an) * r2 * f); }
    ctx.closePath(); ctx.fill();
    ctx.globalAlpha = clamp01(a * 0.85); ctx.strokeStyle = DGOLD; ctx.lineWidth = Math.max(0.6, W * 0.09); ctx.lineCap = 'round'; ctx.beginPath();   // gold rim
    for (i = 0; i <= N; i++) { t = i / N; an = lerp(aHead, aTail, t * 0.9); w = W * 1.25 * Math.sin(Math.PI * Math.pow(t * 0.9, 0.7)); var r3 = R + w * 0.55; if (i) ctx.lineTo(cx + Math.sin(an) * r3, cy + Math.cos(an) * r3 * f); else ctx.moveTo(cx + Math.sin(an) * r3, cy + Math.cos(an) * r3 * f); }
    ctx.stroke();
    var dA = (aTail - aHead) * 0.14;   // afterimage echoes: earlier copies of the head, slightly inside the arc
    for (j = 1; j <= 2; j++) {
      ctx.globalAlpha = clamp01(a * (j === 1 ? 0.32 : 0.16)); ctx.fillStyle = pal.mid; ctx.beginPath();
      var Rj = R * (1 - 0.06 * j), h = aHead + dA * j;
      for (i = 0; i <= 10; i++) { t = i / 10; an = lerp(h, aTail, t); w = W * 0.9 * Math.sin(Math.PI * Math.pow(t, 0.7)); var r4 = Rj + w * 0.5; if (i) ctx.lineTo(cx + Math.sin(an) * r4, cy + Math.cos(an) * r4 * f); else ctx.moveTo(cx + Math.sin(an) * r4, cy + Math.cos(an) * r4 * f); }
      for (i = 10; i >= 0; i--) { t = i / 10; an = lerp(h, aTail, t); w = W * 0.9 * Math.sin(Math.PI * Math.pow(t, 0.7)); var r5 = Rj - w * 0.4; ctx.lineTo(cx + Math.sin(an) * r5, cy + Math.cos(an) * r5 * f); }
      ctx.closePath(); ctx.fill();
    }
    ctx.globalAlpha = clamp01(a * 0.7); ctx.strokeStyle = '#ffffff'; ctx.lineWidth = Math.max(0.5, W * 0.06);   // speed lines along the inside of the arc
    for (j = 0; j < 3; j++) {
      var rr = R - W * (0.55 + j * 0.28), s0 = 0.08 + j * 0.12, s1 = s0 + 0.32 - j * 0.06; ctx.beginPath();
      for (i = 0; i <= 6; i++) { an = lerp(aHead, aTail, lerp(s0, s1, i / 6)); var px = cx + Math.sin(an) * rr, py = cy + Math.cos(an) * rr * f; if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); }
      ctx.stroke();
    }
    ctx.restore();
  }
  // beam detail: ink edges, white-hot core line, gold rims, parallel speed streaks
  function detBeam(ctx, x0, y0, x1, y1, w, pal, a) {
    var dx = x1 - x0, dy = y1 - y0, len = Math.sqrt(dx * dx + dy * dy) || 1, nx = -dy / len, ny = dx / len, hw = w * 1.3;
    ctx.save(); ctx.lineCap = 'round';
    ctx.globalAlpha = clamp01(a * 0.5); ctx.strokeStyle = DINK; ctx.lineWidth = Math.max(0.6, w * 0.16);
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1 + nx * hw, y1 + ny * hw); ctx.moveTo(x0, y0); ctx.lineTo(x1 - nx * hw, y1 - ny * hw); ctx.stroke();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = clamp01(a * 0.8); ctx.strokeStyle = DGOLD; ctx.lineWidth = Math.max(0.5, w * 0.08);
    ctx.beginPath(); ctx.moveTo(x0 + (x1 - x0) * 0.2, y0 + (y1 - y0) * 0.2); ctx.lineTo(x1 + nx * hw * 0.75, y1 + ny * hw * 0.75); ctx.moveTo(x0 + (x1 - x0) * 0.2, y0 + (y1 - y0) * 0.2); ctx.lineTo(x1 - nx * hw * 0.75, y1 - ny * hw * 0.75); ctx.stroke();
    ctx.globalAlpha = clamp01(a); ctx.strokeStyle = '#ffffff'; ctx.lineWidth = Math.max(0.6, w * 0.22);
    ctx.beginPath(); ctx.moveTo(x0 + dx * 0.35, y0 + dy * 0.35); ctx.lineTo(x1, y1); ctx.stroke();
    ctx.restore();
    streaks(ctx, x1 - dx * 0.25, y1 - dy * 0.25, dx, dy, Math.min(len * 0.5, 40), w * 2.6, 6, pal.core || '#ffffff', a * 0.7, (x0 * 13 + y0 * 7) | 0, Math.max(0.5, w * 0.08));
  }
  // per-skill element / ground-light profile: el, [ox, oy] centre (K=1 units from the skill scale origin, + = up), R, envelope [u0, u1], hit u, dash
  var SKILL_DET = {
    'Warrior:crescent':  { el: 'fire',   c: [0, 30], R: 30, env: [0.2, 0.85] },
    'Warrior:whirlwind': { el: 'fire',   c: [0, 20], R: 30, env: [0.1, 0.95] },
    'Warrior:quake':     { el: 'earth',  c: [0, 6],  R: 34, env: [0.45, 1] },
    'Warrior:uppercut':  { el: 'fire',   c: [0, 30], R: 22, env: [0.3, 1] },
    'Warrior:aegis':     { el: 'light',  c: [0, 24], R: 24, env: [0.1, 1], hit: 0.48, hc: [0, 24] },
    'Mage:bloom':        { el: 'arcane', c: [0, 22], R: 26, env: [0.25, 1] },
    'Mage:meteor':       { el: 'fire',   c: [0, 14], R: 30, env: [0.5, 1] },
    'Mage:spirits':      { el: 'nature', c: [10, 30], R: 34, env: [0.1, 1] },
    'Mage:frost':        { el: 'ice',    c: [0, 20], R: 30, env: [0.3, 1], hit: 0.72, hc: [0, 14] },
    'Mage:vortex':       { el: 'shadow', c: [0, 20], R: 30, env: [0.15, 1], hit: 0.72, hc: [0, 18] },
    'Archer:gale':       { el: 'wind',   c: [24, 24], R: 30, env: [0.35, 0.8], dash: [1, 0] },
    'Archer:rain':       { el: 'nature', c: [0, 10], R: 30, env: [0.45, 1] },
    'Archer:pierce':     { el: 'light',  c: [16, 26], R: 28, env: [0.1, 0.95], dash: [1, 0] },
    'Archer:ricochet':   { el: 'light',  c: [20, 30], R: 30, env: [0.35, 0.9] },
    'Archer:thornvines': { el: 'nature', c: [0, 12], R: 30, env: [0.4, 1] },
    'Thief:flurry':      { el: 'shadow', c: [0, 22], R: 24, env: [0.1, 0.85], dash: [1, 0] },
    'Thief:shadowstep':  { el: 'shadow', c: [-14, 20], R: 30, env: [0.1, 1], dash: [1, 0] },
    'Thief:kunai':       { el: 'shadow', c: [16, 18], R: 26, env: [0.3, 0.85] },
    'Thief:smokebomb':   { el: 'venom',  c: [0, 14], R: 30, env: [0.5, 1], hit: 0.5, hc: [0, 8], flat: 0.4 },
    'Thief:chaindash':   { el: 'shadow', c: [0, 20], R: 34, env: [0.2, 0.95], dash: [1, 0] }
  };
  function skillDetail(ctx, layer, p, pal, u, seed) {
    var D = SKILL_DET[p.cls + ':' + p.sid]; if (!D) return;
    var ox = WO[0], env = seg(u, D.env[0], D.env[0] + 0.1) * (1 - seg(u, D.env[1] - 0.12, D.env[1]));
    var cx = ox + D.c[0], cy = GROUND - D.c[1];
    if (layer === 'back') { groundLight(ctx, ox, GROUND, D.R * 1.5, pal.mid, env * 0.55); return; }
    elemFx(ctx, D.el, cx, cy, D.R, u, env, seed + 101, pal, 10);
    if (D.dash && env > 0.05) streaks(ctx, cx - D.R * 0.3, cy, D.dash[0], D.dash[1], D.R * 0.9, D.R * 1.1, 7, '#ffffff', env * 0.45, seed + 7, 0.8);
    if (D.hit != null) {
      var k = seg(u, D.hit, D.hit + 0.2);
      if (k > 0 && k < 1) detImpact(ctx, ox + D.hc[0], GROUND - D.hc[1], 10, k, pal.mid, seed + 31, D.flat, D.el);
    }
  }
  // tier 1-4 basic attack: element detail at the weapon tip (tier >= 2), streaks on the swing (tier >= 3), faint ground light
  var TRAIL_EL = { flame: 'fire', frost: 'ice', leaf: 'nature', wisp: 'shadow' };
  function attackDetail(ctx, layer, p, pal, u, seed) {
    var W = p.W, lvl = W ? W.tier : 1, env = seg(u, 0.12, 0.3) * (1 - seg(u, 0.7, 0.95));
    if (env <= 0.02) return;
    if (layer === 'back') { groundLight(ctx, 6 + p.dx, GROUND, 18 + lvl * 3, pal.mid, env * (0.18 + 0.05 * lvl)); return; }
    var T = p.wfx && p.wfx[0], tx = T ? T[2] : p.fp ? p.fp.tip[0] : CUR.slashX + p.dx, ty = T ? T[3] : p.fp ? p.fp.tip[1] : CUR.mid;
    if (lvl >= 2) elemFx(ctx, (W && TRAIL_EL[W.trail]) || (W && W.element && W.element !== 'none' ? W.element : 'light'), tx, ty, 8 + lvl * 2, u, env * 0.9, seed + 41, pal, lvl * 2);
    if (lvl >= 3 && p.wfx && p.wfx.length > 2) { var b = p.wfx[Math.min(p.wfx.length - 1, 3)]; streaks(ctx, tx, ty, tx - b[2], ty - b[3], 14 + lvl * 2, 8, 3 + lvl, '#ffffff', env * 0.5, seed + 9, 0.6); }
  }
  // god signature basic attack accents, kept close to the hero / anchor so the measured phone-fit extents (GOD_FIT_EXT) still hold
  var GOD_DET = { scythe: { el: 'blood', hit: 0.36, col: DRED }, staff: { el: 'fire', hit: 0.32, col: DRED }, bow: { el: 'light', hit: 0.34, col: DGOLD }, daggers: { el: 'shadow', hit: 0.4, col: DRED } };
  function godDetail(ctx, layer, p, u, seed) {
    var W = p.W, gk = W.gkind || 'scythe', G = GOD_DET[gk] || GOD_DET.scythe, T = p.wfx && p.wfx[0]; if (!T) return;
    var env = seg(u, 0.1, 0.25) * (1 - seg(u, 0.72, 0.95)), kk = WK > 0 ? WK : 1;
    if (layer === 'back') { var Rs = 16 * Math.min(kk, 2), g0 = W2L([Rs * 0.9, GROUND]); groundLight(ctx, g0[0], g0[1], Rs / kk, G.col, env * 0.6); return; }
    var a = W2L([T[2], T[3]]);
    elemFx(ctx, G.el, a[0], a[1], 10, u, env, seed + 211, null, 9);
    if (gk === 'staff') {   // cel detail on the forward beam (forward extent is not fitted for the staff): ink edges, gold rims, white-hot core, streaks
      var fire = seg(u, 0.3, 0.4) * (1 - seg(u, 0.74, 1));
      if (fire > 0.02) { var len = 40 + 190 * EASE.out(seg(u, 0.3, 0.62)); detBeam(ctx, a[0], a[1], a[0] + len, a[1], 13, { core: DGOLD_HI }, fire); }
    }
    var k = seg(u, G.hit, G.hit + 0.18);
    if (k > 0 && k < 1) {
      var s = 7;
      whiteFrame(ctx, a[0], a[1], s * 2.4, k / 0.3);
      speedLines(ctx, a[0], a[1], s * 0.8, s * (2 + 1.2 * EASE.out(k)), 12, 0, 6.3, k < 0.5 ? '#ffffff' : DGOLD_HI, (1 - k) * 0.85, seed + 5, 0.9);
      shockRing(ctx, a[0], a[1], s * (0.5 + 1.6 * EASE.out(k)), 1.8 * (1 - k) + 0.4, G.col, 1 - k);
    }
  }
  // one-shot accents (level-up / class swap)
  function detLevelUp(ctx, layer, e, u, K) {
    var fade = 1 - seg(u, 0.72, 1), rise = EASE.out(seg(u, 0, 0.22));
    if (layer === 'back') { groundLight(ctx, 0, 0, 30 + 10 * K, DGOLD, rise * fade * 0.9); return; }
    var k0 = seg(u, 0.0, 0.16);
    if (k0 > 0 && k0 < 1) shockRing(ctx, 0, -1, (8 + (30 + 8 * K) * EASE.out(k0)), 2.6 * (1 - k0) + 0.5, DGOLD, 1 - k0, 0.3);
    var sl = seg(u, 0.03, 0.12) * (1 - seg(u, 0.5, 0.8));
    if (sl > 0) {   // vertical speed lines rushing up around the column
      var cw = 12 + 6 * K;
      streaks(ctx, -cw, -30 - 10 * K, 0, -1, 26 + 8 * K, 10, 4, DGOLD_HI, sl * 0.55, (e.seed | 0) + ((u * 20) | 0), 0.9);
      streaks(ctx, cw, -30 - 10 * K, 0, -1, 26 + 8 * K, 10, 4, '#ffffff', sl * 0.55, (e.seed | 0) + 7 + ((u * 20) | 0), 0.9);
    }
    if (u > 0.15) embers(ctx, 0, -50 - 10 * K, 26 + 8 * K, u, 12, (e.seed | 0) + 3, [DGOLD_HI, DGOLD], fade, 1.2);
    elemFx(ctx, 'light', 0, -30, 18 + 4 * K, u, rise * fade, (e.seed | 0) + 9, null, 8);
    if (u < 0.12) whiteFrame(ctx, 0, -26, 28 + 6 * K, u / 0.08);
  }
  var SWAP_EL = { Warrior: 'fire', Mage: 'arcane', Archer: 'nature', Thief: 'shadow' };
  function detClassSwap(ctx, layer, e, u, K) {
    var mid = CLASS_SWAP_AT, B = PAL[e.to] || PAL.Warrior, A = PAL[e.from] || PAL.Warrior;
    if (layer === 'back') { groundLight(ctx, 0, 0, 28 + 10 * K, u < mid ? A.mid : B.mid, seg(u, 0, 0.1) * (1 - seg(u, 0.85, 1)) * 0.8); return; }
    if (u < mid) speedLines(ctx, 0, -24, 8 + 4 * K, (30 + 10 * K) * (1 - 0.5 * seg(u, 0, mid)), 16, u * 3, 6.3, A.core, seg(u, 0.1, 0.25) * (1 - seg(u, mid - 0.06, mid)) * 0.5, (e.seed | 0) + ((u * 14) | 0), 0.8);
    var k = seg(u, mid, mid + 0.2);
    if (k > 0 && k < 1) {
      whiteFrame(ctx, 0, -26, 34 + 8 * K, k / 0.25);
      speedLines(ctx, 0, -26, 10 + 3 * K, (34 + 12 * K) * (0.6 + 0.6 * EASE.out(k)), 18, 0, 6.3, k < 0.5 ? '#ffffff' : DGOLD_HI, (1 - k) * 0.9, (e.seed | 0) + 21, 1.2);
      shockRing(ctx, 0, -2, 10 + (36 + 12 * K) * EASE.out(k), 3 * (1 - k) + 0.5, B.mid, 1 - k, 0.34);
    }
    if (u >= mid) { var bu = (u - mid) / (1 - mid); elemFx(ctx, SWAP_EL[e.to] || 'light', 0, -28, 20 + 5 * K, bu, (1 - seg(bu, 0.6, 1)), (e.seed | 0) + 13, B, 10); embers(ctx, 0, -26, 30 + 8 * K, bu * 0.7, 10, (e.seed | 0) + 5, [DGOLD_HI, B.mid], 1 - seg(bu, 0.5, 1), 1); }
  }

  // ---------------------------------------------------------------- EFFECTS
  // ---------------------------------------------------------------- WEAPONS (hero.weapon)
  // hero.weapon = { id, tier, element, glow, accent, trail, tip|tipLen }  (see README "Weapons"). No hero.weapon = nothing here runs.
  // tier 1..5 (canonical) or 'common'|'starter' (1), 'uncommon'|'mid' (2), 'rare' (3), 'epic' (4), 'god' (5), case-insensitive.
  var TIER_NAMES = ['', 'common', 'uncommon', 'rare', 'epic', 'god'];
  var TIER_ALIAS = { common: 1, starter: 1, uncommon: 2, mid: 2, rare: 3, epic: 4, god: 5 };
  function weaponTier(t) {
    if (typeof t === 'string') { var s = t.trim().toLowerCase(); if (Object.prototype.hasOwnProperty.call(TIER_ALIAS, s)) return TIER_ALIAS[s]; t = parseFloat(s); }
    t = Math.round(+t); return isFinite(t) ? Math.max(1, Math.min(5, t)) : 1;
  }
  var ELEMENTS = {   // element palettes (tint targets); 'none' / unknown = the class colors
    fire:   { core: '#fff0cc', mid: '#ff8a2a', outer: '#d92a12', spark: '#ffb347', trail: 'flame' },
    ice:    { core: '#f6fdff', mid: '#9bdcff', outer: '#4f8dff', spark: '#e4f7ff', trail: 'frost' },
    nature: { core: '#f4ffd8', mid: '#7fe66b', outer: '#2e9e55', spark: '#ffe07a', trail: 'leaf' },
    shadow: { core: '#efdcff', mid: '#a35cff', outer: '#2a0f4a', spark: '#c9a0ff', trail: 'wisp' }
  };
  var GOD_PAL = { core: '#ffd6dc', mid: '#e0213d', outer: '#2a0510', spark: '#ff6b7a', trail: 'reap' };   // tier 5: dark crimson + black
  var GOD_TIP = 34;                          // default tip length of a tier-5 scythe when nothing else is given
  var TINT = [0, 0.30, 0.40, 0.55, 0.70, 0.70];
  var WM_RESERVED = { tip: 1, tipLen: 1, glow: 1, accent: 1, trail: 1, element: 1, tier: 1, id: 1, kind: 1, orb: 1, blade: 1, reach: 1 };
  // ---- god weapons (tier 5) come in kinds. Priority: weaponMetrics.kind > id (god-scythe, god-staff, heavenly-bow, god-daggers) > class default
  // (Warrior scythe, Thief daggers, Mage staff, Archer bow). A Thief is always daggers, whatever the kind / id says.
  var GOD_KINDS = { scythe: 1, staff: 1, bow: 1, daggers: 1 };
  var GOD_ID_KIND = { 'god-scythe': 'scythe', 'god-staff': 'staff', 'heavenly-bow': 'bow', 'god-daggers': 'daggers' };
  var GOD_CLASS_KIND = { Warrior: 'scythe', Thief: 'daggers', Mage: 'staff', Archer: 'bow' };
  var GOD_STAFF_PAL = { core: '#ffe6a8', mid: '#e8203c', outer: '#140810', spark: '#ffcf5a', trail: 'spark' };    // gold / black / red, red orb, gold sparks
  var GOD_BOW_PAL = { core: '#ffffff', mid: '#ffe9a8', outer: '#f0c15a', spark: '#fffbe8', trail: 'light' };      // white + gold light
  var GOD_DAGGER_PAL = { core: '#ffd9de', mid: '#ff2b4d', outer: '#3a020c', spark: '#ff5d75', trail: 'spark' };   // black daggers, red glow
  function normGodKind(v) {
    if (typeof v !== 'string') return null; var k = v.trim().toLowerCase();
    if (k === 'dagger') k = 'daggers';
    return GOD_KINDS[k] ? k : null;
  }
  function godKindOf(wm, w, cls) {
    var k = normGodKind(wm && wm.kind);
    if (!k) { var ids = [w.id, w.templateId, w.itemId]; for (var i = 0; i < ids.length && !k; i++) if (typeof ids[i] === 'string') k = GOD_ID_KIND[ids[i].trim().toLowerCase()] || null; }
    if (!k) k = GOD_CLASS_KIND[cls] || 'scythe';
    if (cls === 'Thief') k = 'daggers';
    else if (cls === 'Archer' && k === 'scythe') k = 'bow';    // the Archer's god weapon is the heavenly bow; a stale kind 'scythe' from the look module is ignored
    else if (cls === 'Mage' && k === 'scythe') k = 'staff';
    return k;
  }
  function hexOrNull(v) { return (typeof v === 'string' && parseHex(v)) ? v : null; }
  function mixHex(a, b, t) {
    var A = parseHex(a), B = parseHex(b); if (!A || !B) return a; t = clamp01(t);
    return '#' + [0, 1, 2].map(function (i) { var v = Math.round(lerp(A[i], B[i], t)); return (v < 16 ? '0' : '') + v.toString(16); }).join('');
  }
  // class palette pulled toward a target palette; the core stays closest to the class colour so the class stays readable
  function blendPal(a, b, t) { return { core: mixHex(a.core, b.core, t * 0.55), mid: mixHex(a.mid, b.mid, t), outer: mixHex(a.outer, b.outer, Math.min(1, t * 0.95)), spark: mixHex(a.spark, b.spark, Math.min(1, t * 1.1)) }; }
  function tipNum(v, cls) {
    if (typeof v === 'number') return isFinite(v) ? v : null;
    if (Array.isArray(v)) return isFinite(v[1]) ? Math.abs(+v[1]) : null;       // [across, along] in the weapon frame -> the length along the weapon
    if (v && typeof v === 'object') return isFinite(v[cls]) ? +v[cls] : null;
    return null;
  }
  function globalRef() { return (typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : null); }
  function resolveWeapon(hero, cls) {
    var w = hero && hero.weapon; if (w == null || w === false || w === '') return null;
    if (typeof w !== 'object') w = { tier: w };
    var g = globalRef(), wm = null, k;
    if (g && g.AcornLook && typeof g.AcornLook.weaponMetrics === 'function') { try { wm = g.AcornLook.weaponMetrics(w, cls); } catch (e) { wm = null; } }
    if (!wm || typeof wm !== 'object') wm = null;
    if (wm && wm.known === false) return null;   // the look module does not know this weapon (draws its default weapon): no weapon effects either
    function pick(key) { return wm && wm[key] != null ? wm[key] : w[key]; }
    var tier = weaponTier(pick('tier')), elName = String(pick('element') || 'none').toLowerCase();
    var el = Object.prototype.hasOwnProperty.call(ELEMENTS, elName) ? ELEMENTS[elName] : null, accent = hexOrNull(pick('accent'));
    // glow: an explicit hero.weapon.glow wins over weaponMetrics().glow. A weaponMetrics glow that is only the tier's default colour
    // (no element, tier 1-3, e.g. silver) is used for the trail / tip glow but does not recolour the class effects.
    var xGlow = hexOrNull(w.glow), wGlow = hexOrNull(wm && wm.glow), glow = xGlow || wGlow;
    var tipLen = tipNum(pick('tipLen'), cls); if (tipLen == null) tipLen = tipNum(pick('tip'), cls);
    var W = { id: w.id, tier: tier, tierName: TIER_NAMES[tier], element: el ? elName : 'none', glow: glow, accent: accent, tipLen: tipLen, god: tier === 5, mx: {}, target: null, tint: 0, trail: 'spark', _c: null };
    if (wm) for (k in wm) if (!WM_RESERVED[k] && Object.prototype.hasOwnProperty.call(BODY_METRICS.builtin, k) && k !== 'tip' && wm[k] != null) W.mx[k] = wm[k];
    var tgt = null, ftgt = null;
    function fromGlow(g, tr) { return { core: mixHex(g, '#ffffff', 0.85), mid: g, outer: mixHex(g, '#000000', 0.45), spark: accent || mixHex(g, '#ffffff', 0.55), trail: tr || 'spark' }; }
    if (xGlow) tgt = fromGlow(xGlow, el && el.trail);
    else if (el) tgt = accent ? { core: el.core, mid: el.mid, outer: el.outer, spark: accent, trail: el.trail } : el;
    else if (wGlow) { ftgt = fromGlow(wGlow); if (tier >= 4) tgt = ftgt; }
    ftgt = tgt || ftgt;
    if (tier === 5) { tgt = GOD_PAL; ftgt = GOD_PAL; }   // god weapons ignore element (and glow tints): pure crimson scythe
    W.target = tgt; W.flair = ftgt; W.tint = tgt ? TINT[tier] : 0;
    if (wm && wm.blade && isFinite(wm.blade[0]) && isFinite(wm.blade[1])) W.blade = [+wm.blade[0], +wm.blade[1]];
    W.reach = wm && isFinite(wm.reach) ? +wm.reach : (W.god ? 34 : null);
    if (W.god) {
      W.gkind = godKindOf(wm, w, cls);
      var orbSrc = (wm && wm.orb != null) ? wm.orb : w.orb;
      if (Array.isArray(orbSrc) && isFinite(orbSrc[0]) && isFinite(orbSrc[1])) W.orb = [+orbSrc[0], +orbSrc[1]];
      if (W.gkind !== 'scythe') {   // non-scythe god: own palette (an element still blends in), no scythe blade data
        var gp = W.gkind === 'staff' ? GOD_STAFF_PAL : W.gkind === 'bow' ? GOD_BOW_PAL : GOD_DAGGER_PAL;
        W.target = gp; W.flair = gp; W.tint = 0.8; W.blade = null;   // god weapons ignore element
        if (W.gkind === 'bow') W.trail = 'light';
      }
    }
    var tr = W.god ? (w.trail != null ? w.trail : (W.flair && W.flair.trail)) : pick('trail');   // god: ignore look.js's trail; use the god kind's own trail (bow: light)
    W.trail = (typeof tr === 'string' && /^(flame|frost|leaf|wisp|reap|spark|light)$/.test(tr)) ? tr : (ftgt && ftgt.trail) || 'spark';
    W.pub = { id: w.id, tier: tier, tierName: TIER_NAMES[tier], element: W.element, glow: glow, accent: accent, trail: W.trail, tip: tipLen, godKind: W.gkind || null };
    return W;
  }
  function mixHex2(god, el) { var o = blendPal(god, el, 0.45); o.trail = el.trail || 'reap'; return o; }
  function tintPal(pal, W) {
    if (!W || !W.target || !pal) return pal;
    var c = W._c; if (c && c.src === pal) return c.out;
    var out = blendPal(pal, W.target, W.tint); W._c = { src: pal, out: out }; return out;
  }
  // weapon-frame point [across, along] from the front hand -> hero-local
  function framePt(q, h, across, along) {
    var sa = Math.sin(q.wA), ca = Math.cos(q.wA);
    return bodyPoint(q, h[0] + along * sa + across * ca, h[1] + along * ca - across * sa, true);
  }
  // hero-local [hand, tip] of the front weapon for a (fallbackParams-ed) pose q. CUR must be the hero's metrics.
  function weaponPoints(q, cls, W) {
    if (q && q.fp) {   // v13 painted frame: measured hand / tip (+ back dagger, + scythe blade centre)
      var F = q.fp, rf = [F.hand[0], F.hand[1], F.tip[0], F.tip[1]];
      if (W && W.god && W.gkind === 'daggers') rf.push(F.hand2[0], F.hand2[1], F.tip2[0], F.tip2[1]);
      else if (W && W.blade) rf.push(F.blade[0], F.blade[1]);
      return rf;
    }
    var h = handPos(q, false), hb = bodyPoint(q, h[0], h[1], true), t;
    var gk = W && W.god ? W.gkind : null;
    if (cls === 'Archer' && (!(W && W.god) || gk === 'bow')) t = wMuz(q, CUR.muz);   // bow: the muzzle (front of the bow), not the limb tip
    else if (gk === 'staff' && W.orb) t = framePt(q, h, W.orb[0], W.orb[1]);                                  // staff: the orb
    else t = tipPos(q, cls);
    var r = [hb[0], hb[1], t[0], t[1]];
    if (W && W.god && W.gkind === 'daggers') {   // twin daggers: the back-hand blade, [back hand, back tip]
      var hbk = handPos(q, true), L2 = CUR.tip[cls], hb2 = bodyPoint(q, hbk[0], hbk[1], true), tb2 = bodyPoint(q, hbk[0] + L2 * Math.sin(q.wB), hbk[1] + L2 * Math.cos(q.wB), true);
      r.push(hb2[0], hb2[1], tb2[0], tb2[1]);
    } else if (W && W.blade) {   // scythe: blade centre ([across, along] in the weapon frame) for the afterimages
      var al = W.blade[1], ac = W.blade[0], sa = Math.sin(q.wA), ca = Math.cos(q.wA), bp = bodyPoint(q, h[0] + al * sa + ac * ca, h[1] + al * ca - ac * sa, true);
      r.push(bp[0], bp[1]);
    }
    return r;
  }
  // recent weapon positions (newest first) for the trail / afterimages. Only built for tier >= 2 during attack / skill.
  function weaponTrail(poseName, age0, popts, M, cls, W, p) {
    var n = W.god ? 10 : W.tier >= 4 ? 9 : W.tier === 3 ? 6 : 4, step = 12, pts = [weaponPoints(p, cls, W)], k;
    for (k = 1; k < n; k++) {
      var a = age0 - k * step; if (a < 0) break;
      var q0 = getPose(poseName, a, popts), q = fallbackParams(q0, toHeroPose(q0), M); pts.push(weaponPoints(q, cls, W));
    }
    return pts;
  }
  function ang(x, y) { return Math.atan2(x, y); }   // hero angle convention: point = (sin a, cos a)
  // tier flair drawn in the unscaled hero frame at the weapon (so it stays on the weapon even when skill effects are x3)
  function weaponFlair(ctx, p, seed) {
    var W = p.W, pts = p.wfx, u = p.u, lvl = W.tier, n = pts.length; if (!n || lvl < 2) return;
    var act = seg(u, 0.06, 0.2) * (1 - seg(u, 0.78, 1)); if (act <= 0.02) return;
    var P = W.flair || PAL[p.cls], T = pts[0], tx = T[2], ty = T[3], i, k, r;
    // 1. coloured trail along the swing (thicker and brighter with tier). Full detail: dark ink rim under it (cel outline)
    if (n > 1 && DET.on) {
      ctx.save(); ctx.lineCap = 'round'; ctx.strokeStyle = DINK;
      for (k = 0; k < n - 1; k++) {
        var f0 = 1 - k / (n - 1), a0 = pts[k], b0 = pts[k + 1], q0 = k ? pts[k - 1] : a0;
        ctx.globalAlpha = clamp01(act * f0 * 0.32); ctx.lineWidth = (1.2 + lvl * 0.9) * f0 + 2.2;
        ctx.beginPath(); ctx.moveTo((q0[2] + a0[2]) / 2, (q0[3] + a0[3]) / 2); ctx.quadraticCurveTo(a0[2], a0[3], (a0[2] + b0[2]) / 2, (a0[3] + b0[3]) / 2); ctx.stroke();
      }
      ctx.restore();
    }
    if (n > 1) glow(ctx, function () {
      ctx.lineCap = 'round';
      for (k = 0; k < n - 1; k++) {
        var f = 1 - k / (n - 1), a = pts[k], b = pts[k + 1], pa = k ? pts[k - 1] : a;   // smooth: quadratic through the segment midpoints
        var m0x = (pa[2] + a[2]) / 2, m0y = (pa[3] + a[3]) / 2, m1x = (a[2] + b[2]) / 2, m1y = (a[3] + b[3]) / 2;
        ctx.globalAlpha = clamp01(act * f * (0.2 + 0.1 * lvl)); ctx.strokeStyle = P.mid; ctx.lineWidth = (1.2 + lvl * 0.9) * f + 0.6;
        ctx.beginPath(); ctx.moveTo(m0x, m0y); ctx.quadraticCurveTo(a[2], a[3], m1x, m1y); ctx.stroke();
        if (lvl >= 3) { ctx.globalAlpha = clamp01(act * f * 0.55); ctx.strokeStyle = P.core; ctx.lineWidth = f * (0.8 + lvl * 0.25); ctx.beginPath(); ctx.moveTo(m0x, m0y); ctx.quadraticCurveTo(a[2], a[3], m1x, m1y); ctx.stroke(); }
      }
    });
    // 2. glow on the weapon tip
    if (lvl >= 3) glow(ctx, function () { radial(ctx, tx, ty, 3 + lvl * 2.2, P.mid, act * (0.3 + 0.08 * lvl)); });
    // 3. particles that follow the trail; the look comes from the trail kind (element)
    var cnt = [0, 0, 3, 5, 7, 10][lvl], kind = W.trail;
    for (i = 0; i < cnt; i++) {
      var rr = rng(seed * 53 + i * 7 + 1), kk = Math.floor(rr() * n), life = n > 1 ? kk / (n - 1) : 0, pt = pts[kk], jx = (rr() - 0.5) * 8, jy = (rr() - 0.5) * 8;
      var px = pt[2] + jx * (0.4 + life), py = pt[3] + jy * (0.4 + life), al = act * (1 - life * 0.8);
      if (kind === 'flame') glow(ctx, function () { ctx.globalAlpha = clamp01(al); ctx.fillStyle = i % 2 ? P.spark : P.mid; ctx.beginPath(); ctx.arc(px, py - life * 9, 1.9 - life * 1.0, 0, 6.3); ctx.fill(); });
      else if (kind === 'leaf') { ctx.globalAlpha = clamp01(al); leafShape(ctx, px, py + life * 7, 1.6, life * 5 + i, i % 2 ? P.mid : P.spark); ctx.globalAlpha = 1; }
      else if (kind === 'wisp') { ctx.globalAlpha = clamp01(al * 0.6); ctx.fillStyle = P.outer; ctx.beginPath(); ctx.arc(px, py - life * 6, 2 + life * 2.4, 0, 6.3); ctx.fill(); ctx.globalAlpha = 1; glow(ctx, function () { ctx.globalAlpha = clamp01(al * 0.8); ctx.fillStyle = P.mid; ctx.beginPath(); ctx.arc(px, py - life * 6, 0.9, 0, 6.3); ctx.fill(); }); }
      else glow(ctx, function () { star4(ctx, px, py + (kind === 'frost' ? life * 5 : -life * 5), (kind === 'frost' ? 2.5 : 2) * (1 - life * 0.5), i * 1.3 + life * 4, i % 3 ? P.spark : P.core, al); });
    }
    // 4. shimmer at the tip (epic and up)
    if (lvl >= 4) glow(ctx, function () {
      for (i = 0; i < 3; i++) { var an = i * 2.1 + u * 9, rd = 5 + i * 2.2; star4(ctx, tx + Math.cos(an) * rd, ty + Math.sin(an) * rd * 0.8, 1.6 + (i % 2), an, P.core, act * Math.abs(Math.sin(u * 34 + i * 2))); }
    });
    // 5. GOD, by kind.  scythe: wide reaping crescents that follow the scythe arc (head anchored at the tip), afterimage blades, flash ring on the hit frame.
    //                  staff / bow / daggers: see godStaffFx / godBowFx / godDaggersFx (no reaping arcs).
    if (W.god && !(p.pose === 'attack')) {
      var gk = W.gkind || 'scythe', K = p.pose === 'skill' ? Math.max(1, p.fxK || 1) : 1;
      if (gk === 'staff') godStaffFx(ctx, p, pts, act, P, u, seed, K);
      else if (gk === 'bow') godBowFx(ctx, p, pts, act, P, u, seed, K);
      else if (gk === 'daggers') godDaggersFx(ctx, p, pts, act, P, u, seed, K);
      else {
      var pv = wPivot(p), cx = pv[0], cy = pv[1], R = Math.sqrt((tx - cx) * (tx - cx) + (ty - cy) * (ty - cy)) || 30;
      var aH = ang(tx - cx, ty - cy), O = pts[n - 1], d = ang(O[2] - cx, O[3] - cy) - aH;
      while (d > Math.PI) d -= 6.2832; while (d < -Math.PI) d += 6.2832;
      if (Math.abs(d) < 0.9) d = (d < 0 ? -1 : 1) * 0.9;
      var rk = Math.max(0.8, Math.min(1.6, (W.reach || 34) / 34)), wd = 10 * rk * (1 + (K - 1) * 0.4);   // crescent size follows the scythe reach
      crescentAt(ctx, [tx, ty], R, aH, aH + d * 1.35, wd, P, act * 0.9);
      crescentAt(ctx, [tx, ty], R * (1 + 0.45 * rk), aH, aH + d * 1.05, wd * 0.6, P, act * 0.55);
      if (!p.lowFx) glow(ctx, function () {   // afterimage blades: the shaft at earlier moments (skipped on Low)
        ctx.lineCap = 'round';
        for (k = 1; k < n; k += 2) { var g = pts[k], f2 = 1 - k / n; ctx.globalAlpha = clamp01(act * f2 * 0.6); ctx.strokeStyle = P.mid; ctx.lineWidth = 2.4 * f2 + 0.6; ctx.beginPath(); ctx.moveTo(g[0], g[1]); ctx.lineTo(g[2], g[3]); ctx.stroke(); radial(ctx, g.length > 5 ? g[4] : g[2], g.length > 5 ? g[5] : g[3], 4 + 4 * f2, P.spark, act * f2 * 0.5); }
      });
      var hu = seg(u, 0.38, 0.6);
      if (hu > 0 && hu < 1) { var e = EASE.out(hu), kr = 1 + (K - 1) * 0.25; glow(ctx, function () { radial(ctx, tx, ty, 22 * kr * (1 - hu * 0.4), P.mid, 0.5 * (1 - hu)); ring(ctx, tx, ty, (5 + 24 * e) * kr, 2.6 * (1 - hu) + 0.4, P.core, 1 - hu); ring(ctx, tx, ty, (3 + 14 * e) * kr, 1.5 * (1 - hu) + 0.3, P.spark, (1 - hu) * 0.8); }); }
      }
    }
  }
  // ---- GOD staff (Mage): gold / black / red. Everything comes from the orb: pulsing red orb glow, expanding red pulse rings, gold sparks. No reaping arcs.
  function godStaffFx(ctx, p, pts, act, P, u, seed, K) {
    var T = pts[0], ox = T[2], oy = T[3], kr = 1 + (K - 1) * 0.25, i, GOLD = '#ffcf5a', RED = '#ff2440';
    var pulse = 0.5 + 0.5 * Math.sin(u * 40 + (p.ts || 0) * 6);
    glow(ctx, function () {
      radial(ctx, ox, oy, (11 + 5 * pulse) * kr, RED, act * (0.55 + 0.3 * pulse));
      radial(ctx, ox, oy, (5 + 2 * pulse) * kr, '#ff8090', act * 0.8);
      for (i = 0; i < 2; i++) {   // pulse rings travelling outward from the orb
        var ph = (u * 2.6 + i * 0.5) % 1;
        ring(ctx, ox, oy, (5 + 30 * ph) * kr, 2.4 * (1 - ph) + 0.4, i ? GOLD : RED, act * (1 - ph) * 0.85);
      }
    });
    var n = p.lowFx ? 4 : 9;   // gold sparks flung out of the orb
    glow(ctx, function () {
      for (i = 0; i < n; i++) {
        var r = rng(seed * 71 + i * 13 + 5), an = r() * 6.283, ph2 = (u * 2.2 + r()) % 1, d = (4 + 34 * ph2) * kr;
        star4(ctx, ox + Math.cos(an) * d, oy + Math.sin(an) * d * 0.9, (2.6 - ph2 * 1.4) * (0.7 + r() * 0.6), an, i % 3 ? GOLD : '#fff1c4', act * (1 - ph2));
      }
    });
  }
  // ---- GOD bow (Archer): white + gold light. Radiant light arrows / streaks fired forward from the bow, a halo flash at the release, feather and light motes. No reaping arcs.
  function godBowFx(ctx, p, pts, act, P, u, seed, K) {
    var T = pts[0], mx = T[2], my = T[3], hx = T[0], hy = T[1], kr = 1 + (K - 1) * 0.3, i;
    var dx = mx - hx, dy = my - hy, dl = Math.sqrt(dx * dx + dy * dy); if (dl < 0.5) { dx = 1; dy = 0; } else { dx /= dl; dy /= dl; }
    var shot = seg(u, 0.34, 0.42) * (1 - seg(u, 0.8, 1)), nA = p.lowFx ? 2 : 3;
    if (shot > 0) glow(ctx, function () {
      for (i = 0; i < nA; i++) {
        var off = (i - (nA - 1) / 2) * 12 * kr, t0 = seg(u, 0.34 + i * 0.05, 1), head = 18 + 150 * EASE.out(t0) * kr, tail = Math.max(0, head - (34 + 40 * kr));
        var px = -dy, py = dx, x1 = mx + dx * head + px * off, y1 = my + dy * head + py * off, x0 = mx + dx * tail + px * off, y0 = my + dy * tail + py * off;
        var layers = [[7.5, '#e8b23c', 0.4], [4.2, '#ffe08a', 0.85], [1.8, '#ffffff', 1]];
        for (var L = 0; L < layers.length; L++) {
          ctx.globalAlpha = clamp01(shot * layers[L][2]); ctx.strokeStyle = layers[L][1]; ctx.lineWidth = layers[L][0]; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
        }
        ctx.globalAlpha = clamp01(shot); ctx.fillStyle = '#ffffff';   // arrowhead of light
        ctx.beginPath(); ctx.moveTo(x1 + dx * 7, y1 + dy * 7); ctx.lineTo(x1 - dy * 4.6 - dx * 3, y1 + dx * 4.6 - dy * 3); ctx.lineTo(x1 + dy * 4.6 - dx * 3, y1 - dx * 4.6 - dy * 3); ctx.closePath(); ctx.fill();
      }
    });
    var hf = seg(u, 0.34, 0.4) * (1 - seg(u, 0.42, 0.66));   // halo flash at the release
    if (hf > 0) glow(ctx, function () {
      radial(ctx, mx, my, 26 * kr, '#ffe9a8', hf * 0.55);
      ctx.save(); ctx.translate(mx, my); ctx.rotate(-0.35); ctx.scale(1, 0.42); ring(ctx, 0, 0, (12 + 26 * (1 - hf)) * kr, 2.6, '#fff6d0', hf); ring(ctx, 0, 0, (8 + 18 * (1 - hf)) * kr, 1.4, '#ffffff', hf * 0.9); ctx.restore();
      for (i = 0; i < 6; i++) { var an = i * 1.047 + 0.3; ctx.globalAlpha = clamp01(hf * 0.7); ctx.strokeStyle = '#fff6d0'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(mx + Math.cos(an) * 6, my + Math.sin(an) * 6); ctx.lineTo(mx + Math.cos(an) * (16 + 14 * (1 - hf)) * kr, my + Math.sin(an) * (16 + 14 * (1 - hf)) * kr); ctx.stroke(); }
    });
    var nm = p.lowFx ? 4 : 8;   // feather and light motes drifting up around the bow
    for (i = 0; i < nm; i++) {
      var r = rng(seed * 37 + i * 11 + 2), ph = (u * 1.6 + r()) % 1, x = mx + (r() - 0.5) * 34 * kr - 6, y = my + 8 - ph * 46 * kr;
      if (i % 2) { glow(ctx, function () { star4(ctx, x, y, 1.4 + r() * 1.4, ph * 4, '#fffbe8', act * Math.sin(ph * Math.PI)); }); }
      else { ctx.globalAlpha = clamp01(act * Math.sin(ph * Math.PI) * 0.9); feather(ctx, x, y, 4.5 + r() * 2, ph * 3 + i, '#fffdf2', '#f0c15a'); ctx.globalAlpha = 1; }
    }
  }
  function feather(ctx, x, y, len, rot, col, edge) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.fillStyle = col; ctx.strokeStyle = edge; ctx.lineWidth = 0.6;
    ctx.beginPath(); ctx.moveTo(0, -len); ctx.quadraticCurveTo(len * 0.55, -len * 0.2, 0, len); ctx.quadraticCurveTo(-len * 0.55, -len * 0.2, 0, -len); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, -len * 0.9); ctx.lineTo(0, len * 1.15); ctx.stroke(); ctx.restore();
  }
  // ---- GOD daggers (Thief): twin black daggers with red glow. Fast crossed red dagger slashes, dual-blade afterimages, red glints. No reaping arcs.
  function godDaggersFx(ctx, p, pts, act, P, u, seed, K) {
    var T = pts[0], kr = 1 + (K - 1) * 0.25, i, k, n = pts.length, RED = '#ff2b4d';
    var c = [(T[0] + T[2]) / 2 + 14, (T[1] + T[3]) / 2 + 2];   // slash cluster centre: in front of the blades
    var sw = seg(u, 0.12, 0.3) * (1 - seg(u, 0.62, 0.95));
    if (sw > 0) glow(ctx, function () {
      ctx.lineCap = 'round';
      for (i = 0; i < 2; i++) {   // two crossing slashes, the second a beat later
        var g = seg(u, 0.12 + i * 0.07, 0.3 + i * 0.07); if (g <= 0) continue;
        var a = i ? -0.85 : 0.85, L = (16 + 26 * EASE.out(g)) * kr, ux = Math.cos(a), uy = Math.sin(a);
        var x0 = c[0] - ux * L, y0 = c[1] - uy * L, x1 = c[0] + ux * L * EASE.out(g), y1 = c[1] + uy * L * EASE.out(g);
        var layers = [[6, '#5a0210', 0.35], [3.4, RED, 0.85], [1.4, '#ffe3e7', 1]];
        for (var q = 0; q < layers.length; q++) { ctx.globalAlpha = clamp01(sw * layers[q][2]); ctx.strokeStyle = layers[q][1]; ctx.lineWidth = layers[q][0]; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); }
      }
    });
    if (!p.lowFx) glow(ctx, function () {   // dual-blade afterimages: both daggers at earlier moments (skipped on Low)
      ctx.lineCap = 'round';
      for (k = 1; k < n; k += 2) {
        var gp = pts[k], f = 1 - k / n; ctx.globalAlpha = clamp01(act * f * 0.55); ctx.strokeStyle = RED; ctx.lineWidth = 2.6 * f + 0.6;
        ctx.beginPath(); ctx.moveTo(gp[0], gp[1]); ctx.lineTo(gp[2], gp[3]); ctx.stroke();
        if (gp.length > 7) { ctx.beginPath(); ctx.moveTo(gp[4], gp[5]); ctx.lineTo(gp[6], gp[7]); ctx.stroke(); }
      }
    });
    var ng = p.lowFx ? 3 : 7;   // red glints
    glow(ctx, function () {
      for (i = 0; i < ng; i++) {
        var r = rng(seed * 91 + i * 17 + 3), an = r() * 6.283, ph = (u * 3 + r()) % 1, d = (6 + 30 * ph) * kr;
        star4(ctx, c[0] + Math.cos(an) * d, c[1] + Math.sin(an) * d * 0.85, (2.4 - ph * 1.2) * (0.7 + r() * 0.6), an + ph * 3, i % 3 ? '#ff5d75' : '#ffe3e7', act * (1 - ph));
      }
    });
  }
  // tier 5 aura (back layer, also in idle): dark crimson / black glow with a faint shimmer. Cheap: 2 gradients + a few specks.
  function godAura(ctx, p) {
    var u = p.u, st = 0.35, t = p.ts || 0, i, P = p.W.target || GOD_PAL, gk = p.W.gkind || 'scythe';
    if (p.pose === 'attack' || p.pose === 'skill') st = 0.35 + 0.65 * seg(u, 0.04, 0.2) * (1 - seg(u, 0.8, 1));
    var pulse = 0.65 + 0.35 * Math.sin(t * 2.2), dark = gk === 'bow' ? '#3a2c08' : gk === 'staff' ? '#120a06' : '#14000a';
    ctx.save(); ctx.translate(p.dx * 0.6, 0); ctx.scale(1, 1.4); radial(ctx, 0, CUR.auraY * 0.7, CUR.auraR * 1.5, dark, (gk === 'bow' ? 0.16 : 0.34) * st); ctx.restore();
    glow(ctx, function () {
      ctx.save(); ctx.translate(p.dx * 0.6, 0); ctx.scale(1, 1.3); radial(ctx, 0, CUR.auraY * 0.75, CUR.auraR * 1.25, P.mid, 0.17 * st * pulse); ctx.restore();
      var nSp = p.lowFx ? 0 : st > 0.5 ? 7 : 4;   // aura shimmer specks: skipped on Low
      for (i = 0; i < nSp; i++) {
        var ph = (t * 0.45 + i / nSp) % 1, x = Math.sin(i * 2.4 + t * 0.8) * CUR.auraR * 0.8, y = CUR.auraY + 12 - ph * 40;
        ctx.globalAlpha = clamp01(Math.sin(ph * Math.PI) * 0.7 * st); ctx.fillStyle = i % 2 ? P.spark : P.mid; ctx.beginPath(); ctx.arc(p.dx * 0.6 + x, y, 0.9 + (i % 3) * 0.3, 0, 6.3); ctx.fill();
      }
    });
  }
  // hero-local weapon tip at a pose, for anything that needs to attach to it (hero.weapon aware)
  function getWeaponTip(hero, poseName, ageMs) {
    hero = hero || {}; var cls = normClass(hero.class || hero.cls), W = resolveWeapon(hero, cls), M = resolveMetricsW(hero, W, cls);
    var seed = hero.seed != null ? hero.seed | 0 : (hero.id != null || hero.name != null) ? hashStr(hero.id != null ? hero.id : hero.name) % 1000 : 0;
    var FM = frameContext(hero, poseName, ageMs, null, cls, W, (hero.time != null ? hero.time : nowMs()) / 1000 + seed * 0.37);
    if (FM) return [FM.cur.tip[0], FM.cur.tip[1]];   // v13 painted frame
    var q0 = getPose(poseName, ageMs, { cls: cls, timeMs: hero.time, seed: seed, skillId: hero.skillId, metrics: M }); CUR = M;
    var pw = weaponPoints(fallbackParams(q0, toHeroPose(q0), M), cls, W); return [pw[2], pw[3]];
  }

  // ---------------------------------------------------------------- GOD SIGNATURE BASIC ATTACK (pose 'attack' + god weapon)
  // Replaces the normal swing effect. Drawn inside the skill-scale transform with K = hero.godAttackFxScale (default hero.skillFxScale),
  // so it is as big as a skill and scales down on Effects Low exactly like the skills. Anchors (tip / orb / muzzle) go through W2L.
  function godAttackFx(ctx, layer, p, u, seed) {
    var W = p.W, gk = W.gkind || 'scythe', pts = p.wfx, T = pts && pts[0];
    if (!T) return;
    var P = W.flair || W.target || GOD_PAL, act = seg(u, 0.04, 0.16) * (1 - seg(u, 0.8, 1)), low = !!p.lowFx;
    if (gk === 'staff') return godAtkStaff(ctx, layer, p, T, P, u, seed, low);
    if (gk === 'bow') return godAtkBow(ctx, layer, p, T, P, u, seed, low);
    if (gk === 'daggers') return godAtkDaggers(ctx, layer, p, pts, P, u, seed, low);
    return godAtkScythe(ctx, layer, p, pts, P, u, seed, low);
  }
  // Warrior scythe: a huge crimson reaping arc whose head rides the scythe tip, an echo arc, afterimage blades, impact flash
  function godAtkScythe(ctx, layer, p, pts, P, u, seed, low) {
    var T = pts[0], tx = T[2], ty = T[3], n = pts.length, k;
    var pv = wPivot(p), cx = pv[0], cy = pv[1], R = Math.sqrt((tx - cx) * (tx - cx) + (ty - cy) * (ty - cy)) || 30;
    var aH = ang(tx - cx, ty - cy), O = pts[n - 1], d = ang(O[2] - cx, O[3] - cy) - aH;
    while (d > Math.PI) d -= 6.2832; while (d < -Math.PI) d += 6.2832;
    if (Math.abs(d) < 1.1) d = (d < 0 ? -1 : 1) * 1.1;
    var sw = seg(u, 0.16, 0.3) * (1 - seg(u, 0.72, 1));
    if (layer === 'front' && sw > 0) {
      var grow = EASE.out(seg(u, 0.16, 0.42));
      crescentAt(ctx, [tx, ty], R, aH, aH + d * 1.7 * grow + d * 0.3, 15, P, sw);
      crescentAt(ctx, [tx, ty], R * 1.5, aH - d * 0.1, aH + d * 1.35 * grow, 8, P, sw * 0.6);
      if (!low) glow(ctx, function () {   // afterimage blades
        ctx.lineCap = 'round';
        for (k = 1; k < n; k += 2) { var g = pts[k], f = 1 - k / n; ctx.globalAlpha = clamp01(sw * f * 0.6); ctx.strokeStyle = P.mid; ctx.lineWidth = 3 * f + 0.6; ctx.beginPath(); ctx.moveTo(g[0], g[1]); ctx.lineTo(g[2], g[3]); ctx.stroke(); }
      });
    }
    var hu = seg(u, 0.36, 0.62);
    if (layer === 'front' && hu > 0 && hu < 1) { var e = EASE.out(hu), c = W2L([tx, ty]); glow(ctx, function () { radial(ctx, c[0], c[1], 26 * (1 - hu * 0.4), P.mid, 0.55 * (1 - hu)); ring(ctx, c[0], c[1], 6 + 34 * e, 3 * (1 - hu) + 0.4, P.core, 1 - hu); }); }
    if (layer === 'front') sparks(ctx, P, W2L([tx, ty])[0], W2L([tx, ty])[1], u, 0.36, low ? 5 : 12, seed, { a0: -2.8, a1: -0.2, s0: 80, s1: 260, life: 0.24, size: 3 });
  }
  // Mage staff: a big red orb blast that charges at the orb and fires a thick red / gold beam forward, with gold sparks
  function godAtkStaff(ctx, layer, p, T, P, u, seed, low) {
    var o = W2L([T[2], T[3]]), ox = o[0], oy = o[1], i, RED = P.mid, GOLD = '#ffcf5a';
    var charge = seg(u, 0.02, 0.3) * (1 - seg(u, 0.34, 0.46)), fire = seg(u, 0.3, 0.4) * (1 - seg(u, 0.74, 1));
    if (layer === 'back') return;
    glow(ctx, function () {
      if (charge > 0) { radial(ctx, ox, oy, 10 + 22 * charge, RED, charge * 0.8); ring(ctx, ox, oy, 30 - 18 * charge, 2, GOLD, charge * 0.8); }
      if (fire > 0) {
        var len = 40 + 190 * EASE.out(seg(u, 0.3, 0.62)), layers = [[34, '#3a020c', 0.35], [22, RED, 0.6], [11, '#ff6b7a', 0.85], [4.5, '#ffe3e7', 1]];
        for (i = 0; i < layers.length; i++) {
          ctx.globalAlpha = clamp01(fire * layers[i][2]); ctx.fillStyle = layers[i][1];
          var hw = layers[i][0] / 2; ctx.beginPath(); ctx.moveTo(ox, oy - hw * 0.5); ctx.lineTo(ox + len, oy - hw); ctx.lineTo(ox + len + hw * 1.2, oy); ctx.lineTo(ox + len, oy + hw); ctx.lineTo(ox, oy + hw * 0.5); ctx.closePath(); ctx.fill();
        }
        radial(ctx, ox, oy, 26, RED, fire * 0.8); radial(ctx, ox + len, oy, 30 * fire, '#ff8090', fire * 0.7);
        ctx.globalAlpha = 1;
      }
    });
    if (fire > 0) { var n = low ? 5 : 12; glow(ctx, function () {
      for (i = 0; i < n; i++) { var r = rng(seed * 61 + i * 7 + 3), t = r(), yy = (r() - 0.5) * 40, xx = ox + 20 + t * 190 * EASE.out(seg(u, 0.3, 0.62));
        star4(ctx, xx, oy + yy, 2 + r() * 2.4, r() * 3, i % 3 ? GOLD : '#fff1c4', fire * (1 - t * 0.5)); }
    }); }
  }
  // Archer heavenly bow (REDESIGN): a holy sigil gate blooms behind the bow, a fan of crisp outlined light arrows (layered glow core + soft halo,
  // light-feather fletching) flies through it, soft god-rays, radiant starbursts where the arrows land, angelic white-gold feathers drifting down,
  // star twinkles. All additive alphas are capped so it never whites out. Low: 3 arrows, no ghost trails / runes / ticks, fewer motes.
  var HB = { white: '#fffaf0', pale: '#ffe9a8', gold: '#f4c14a', deep: '#c98a1c', ink: '#5a3a0c', sky: '#bfe3ff' };
  // rotating holy sigil seen as a disc in front of the bow (x-squashed): rings, ticks, runes, 8-point star, cardinal diamonds
  function hbSigil(ctx, cx, cy, R, rot, a, low) {
    var i, j;
    ctx.save(); ctx.translate(cx, cy); ctx.scale(0.6, 1);
    radial(ctx, 0, 0, R * 1.1, HB.pale, a * 0.3);
    radial(ctx, 0, 0, R * 0.4, HB.white, a * 0.3);
    ring(ctx, 0, 0, R, 0.9, HB.gold, a * 0.9);
    ring(ctx, 0, 0, R - 2.8, 0.45, HB.white, a * 0.75);
    ring(ctx, 0, 0, R * 1.09, 0.3, HB.sky, a * 0.45);
    ctx.save(); ctx.rotate(rot);
    ctx.lineCap = 'round';
    if (!low) {   // tick marks between the two outer rings, every third one longer
      ctx.strokeStyle = HB.pale; ctx.lineWidth = 0.4; ctx.globalAlpha = clamp01(a * 0.85); ctx.beginPath();
      for (i = 0; i < 36; i++) { var ta = i / 36 * 6.2832, l0 = R - 2.8, l1 = l0 + (i % 3 === 0 ? 2.5 : 1.3); ctx.moveTo(Math.cos(ta) * l0, Math.sin(ta) * l0); ctx.lineTo(Math.cos(ta) * l1, Math.sin(ta) * l1); }
      ctx.stroke();
    }
    ctx.restore();
    // dashed middle ring, counter-rotating
    ctx.save(); ctx.rotate(-rot * 1.4); ctx.setLineDash([3.2, 2]); ring(ctx, 0, 0, R * 0.7, 0.7, HB.sky, a * 0.7); ctx.setLineDash([]); ctx.restore();
    ring(ctx, 0, 0, R * 0.66, 0.35, HB.pale, a * 0.7);
    // rune band
    if (!low) {
      ctx.save(); ctx.rotate(rot * 0.6); ctx.strokeStyle = HB.white; ctx.lineWidth = 0.55; ctx.globalAlpha = clamp01(a * 0.95);
      for (i = 0; i < 8; i++) {
        ctx.save(); ctx.rotate(i / 8 * 6.2832); ctx.translate(R * 0.84, 0); var v = (i * 5 + 1) % 4; ctx.beginPath();
        ctx.moveTo(-2, 0); ctx.lineTo(2, 0);
        if (v === 0) { ctx.moveTo(0, -1.8); ctx.lineTo(0, 1.8); }
        else if (v === 1) { ctx.moveTo(-1.2, -1.8); ctx.lineTo(0.6, 0); ctx.lineTo(-1.2, 1.8); }
        else if (v === 2) { ctx.moveTo(-0.6, -1.8); ctx.lineTo(-0.6, 1.8); ctx.moveTo(1, -1.2); ctx.lineTo(1, 1.2); }
        else { ctx.moveTo(0, -1.8); ctx.lineTo(0, 0); ctx.moveTo(-1.4, 1.6); ctx.lineTo(1.4, 1.6); }
        ctx.stroke(); ctx.restore();
      }
      ctx.restore();
    }
    // inner 8-point star {8/3}
    ctx.save(); ctx.rotate(-rot * 0.8); ctx.strokeStyle = HB.sky; ctx.lineWidth = 0.5; ctx.globalAlpha = clamp01(a * 0.8); ctx.beginPath();
    for (i = 0; i < 8; i++) { j = (i * 3) % 8; var sa = j / 8 * 6.2832; if (i) ctx.lineTo(Math.cos(sa) * R * 0.6, Math.sin(sa) * R * 0.6); else ctx.moveTo(Math.cos(sa) * R * 0.6, Math.sin(sa) * R * 0.6); }
    ctx.closePath(); ctx.stroke(); ctx.restore();
    // cardinal diamonds on the outer ring
    ctx.fillStyle = HB.white; ctx.globalAlpha = clamp01(a);
    for (i = 0; i < 4; i++) { ctx.save(); ctx.rotate(i * 1.5708 + rot * 0.3); ctx.translate(R, 0); ctx.beginPath(); ctx.moveTo(2.4, 0); ctx.lineTo(0, 1.4); ctx.lineTo(-2.4, 0); ctx.lineTo(0, -1.4); ctx.closePath(); ctx.fill(); ctx.restore(); }
    ctx.restore();
  }
  // soft god-ray spokes: thin tapered wedges fading out along their length
  function hbRays(ctx, cx, cy, len, rot, a, low) {
    var n = low ? 6 : 10, i;
    ctx.save(); ctx.translate(cx, cy);
    for (i = 0; i < n; i++) {
      var an = rot + i / n * 6.2832, L = len * (i % 2 ? 0.62 : 1) * (0.9 + 0.2 * Math.sin(i * 2.3)), w = i % 2 ? 1.6 : 2.6;
      ctx.save(); ctx.rotate(an);
      var g = ctx.createLinearGradient(0, 0, L, 0); g.addColorStop(0, alpha(i % 3 === 2 ? HB.sky : HB.pale, a * 0.4)); g.addColorStop(1, alpha(HB.pale, 0));
      ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(5, -w * 0.5); ctx.lineTo(L, 0); ctx.lineTo(5, w * 0.5); ctx.closePath(); ctx.fill(); ctx.restore();
    }
    ctx.restore();
  }
  // radiant starburst: 4 long + 4 short tapered spikes, bright core, thin expanding ring
  function hbStarburst(ctx, x, y, r, rot, a) {
    var i;
    ctx.save(); ctx.translate(x, y);
    radial(ctx, 0, 0, r * 0.95, HB.pale, a * 0.4);
    ctx.rotate(rot); ctx.fillStyle = HB.pale; ctx.globalAlpha = clamp01(a * 0.8); ctx.beginPath();
    for (i = 0; i < 16; i++) { var rr = i % 2 ? r * 0.12 : (i % 4 === 0 ? r : r * 0.5), an = i / 16 * 6.2832; ctx.lineTo(Math.cos(an) * rr, Math.sin(an) * rr); }
    ctx.closePath(); ctx.fill();
    radial(ctx, 0, 0, r * 0.38, HB.white, a * 0.7);
    ctx.restore();
  }
  // outlined light arrow, head at (x,y) pointing along ang, visible length len, scale sc
  function hbArrow(ctx, x, y, ang, sc, len, a) {
    var L = len, s, j;
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang); ctx.scale(sc, sc); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    // additive halo + core glow under the body
    glow(ctx, function () {
      ctx.strokeStyle = HB.pale; ctx.globalAlpha = clamp01(a * 0.14); ctx.lineWidth = 7; ctx.beginPath(); ctx.moveTo(-L, 0); ctx.lineTo(-4, 0); ctx.stroke();
      ctx.strokeStyle = HB.gold; ctx.globalAlpha = clamp01(a * 0.3); ctx.lineWidth = 3.4; ctx.beginPath(); ctx.moveTo(-L, 0); ctx.lineTo(-6, 0); ctx.stroke();
      radial(ctx, -3, 0, 11, HB.pale, a * 0.4);
    });
    ctx.globalAlpha = clamp01(a);
    // shaft: dark outline, gradient fill
    ctx.strokeStyle = HB.ink; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(-L + 3, 0); ctx.lineTo(-7, 0); ctx.stroke();
    var g = ctx.createLinearGradient(-L, 0, -7, 0); g.addColorStop(0, HB.gold); g.addColorStop(1, HB.white);
    ctx.strokeStyle = g; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(-L + 3, 0); ctx.lineTo(-7, 0); ctx.stroke();
    // fletching: two rows of light-feather vanes, swept back, with barbs
    for (j = 0; j < 2; j++) {
      var fx = -L + 3 + j * 8, fs = j ? 0.62 : 0.8;
      for (s = -1; s <= 1; s += 2) {
        ctx.beginPath(); ctx.moveTo(fx + 9 * fs, s * 0.5); ctx.quadraticCurveTo(fx + 4 * fs, s * 5 * fs, fx - 3.5 * fs, s * 5.6 * fs); ctx.quadraticCurveTo(fx - 0.5 * fs, s * 2.2 * fs, fx + 1 * fs, s * 0.5); ctx.closePath();
        ctx.fillStyle = HB.white; ctx.fill(); ctx.strokeStyle = HB.deep; ctx.lineWidth = 0.55; ctx.stroke();
        ctx.strokeStyle = HB.pale; ctx.lineWidth = 0.3; ctx.beginPath();
        for (var b = 0; b < 3; b++) { ctx.moveTo(fx + (7 - b * 2.8) * fs, s * 0.6); ctx.lineTo(fx + (3.6 - b * 2.6) * fs, s * (4.2 - b * 0.1) * fs); }
        ctx.stroke();
      }
    }
    // nock + collar bands
    ctx.fillStyle = HB.gold; ctx.strokeStyle = HB.ink; ctx.lineWidth = 0.5; ctx.beginPath(); ctx.arc(-L + 1.6, 0, 1, 0, 6.3); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = HB.gold; ctx.lineWidth = 0.9; ctx.beginPath(); ctx.moveTo(-10.5, -1.6); ctx.lineTo(-10.5, 1.6); ctx.moveTo(-13, -1.3); ctx.lineTo(-13, 1.3); ctx.stroke();
    // leaf-shaped head
    ctx.beginPath(); ctx.moveTo(1.5, 0); ctx.quadraticCurveTo(-4, -4.4, -9, -3.4); ctx.lineTo(-7, 0); ctx.lineTo(-9, 3.4); ctx.quadraticCurveTo(-4, 4.4, 1.5, 0); ctx.closePath();
    var hg = ctx.createLinearGradient(-9, 0, 1.5, 0); hg.addColorStop(0, HB.pale); hg.addColorStop(1, HB.white);
    ctx.fillStyle = hg; ctx.fill(); ctx.strokeStyle = HB.ink; ctx.lineWidth = 0.9; ctx.stroke();
    ctx.strokeStyle = HB.gold; ctx.lineWidth = 0.45; ctx.beginPath(); ctx.moveTo(-6.5, 0); ctx.lineTo(0, 0); ctx.stroke();
    // hot core on top
    glow(ctx, function () {
      ctx.strokeStyle = HB.white; ctx.globalAlpha = clamp01(a * 0.8); ctx.lineWidth = 0.7; ctx.beginPath(); ctx.moveTo(-L * 0.7, 0); ctx.lineTo(-8, 0); ctx.stroke();
      radial(ctx, -1, 0, 4.5, HB.white, a * 0.6); radial(ctx, -L + 3, 0, 5, HB.pale, a * 0.25);
    });
    ctx.restore();
  }
  // angelic feather: curved quill, two vanes with barb lines, warm white fill, gold edge
  function hbFeather(ctx, x, y, len, rot, a, flip) {
    var s, b;
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.scale(flip ? -1 : 1, 1); ctx.globalAlpha = clamp01(a); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    for (s = -1; s <= 1; s += 2) {
      ctx.beginPath(); ctx.moveTo(0, -len);
      ctx.bezierCurveTo(s * len * 0.62, -len * 0.7, s * len * 0.5, len * 0.35, s * 0.4, len * 0.85);
      ctx.quadraticCurveTo(s * len * 0.12, len * 0.1, 0, -len); ctx.closePath();
      ctx.fillStyle = s < 0 ? '#fffaf0' : '#ffffff'; ctx.fill(); ctx.strokeStyle = '#f0c458'; ctx.lineWidth = 0.38; ctx.stroke();
      ctx.strokeStyle = '#f3dc9a'; ctx.lineWidth = 0.24; ctx.beginPath();
      for (b = 0; b < 5; b++) { var by = -len * 0.62 + b * len * 0.32; ctx.moveTo(s * 0.3, by + len * 0.12); ctx.lineTo(s * len * (0.5 - Math.abs(b - 1.6) * 0.07), by - len * 0.1); }
      ctx.stroke();
    }
    ctx.strokeStyle = '#e3b04a'; ctx.lineWidth = 0.45; ctx.beginPath(); ctx.moveTo(0, -len * 1.02); ctx.quadraticCurveTo(len * 0.08, 0, 0, len * 1.18); ctx.stroke();
    ctx.restore();
  }
  // twinkle: 4-point star + thin cross lens-flare
  function hbTwinkle(ctx, x, y, r, rot, col, a) {
    star4(ctx, x, y, r, rot, col, a);
    ctx.save(); ctx.globalAlpha = clamp01(a * 0.6); ctx.strokeStyle = col; ctx.lineWidth = 0.35; ctx.beginPath(); ctx.moveTo(x - r * 1.9, y); ctx.lineTo(x + r * 1.9, y); ctx.moveTo(x, y - r * 1.9); ctx.lineTo(x, y + r * 1.9); ctx.stroke(); ctx.restore();
  }
  var HB_STYLE = '';   // heavenly bow arrow style: '' = original, 'A' | 'B' | 'C' (hero.heavenlyBowStyle or HeroAnim.setHeavenlyBowStyle)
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
  function godAtkBow(ctx, layer, p, T, P, u, seed, low) {
    var m = W2L([T[2], T[3]]), mx = m[0], my = m[1], h = W2L([T[0], T[1]]), i, k;
    var dx = m[0] - h[0], dy = m[1] - h[1], dl = Math.sqrt(dx * dx + dy * dy); if (dl < 0.5) { dx = 1; dy = 0; } else { dx /= dl; dy /= dl; }
    var base = Math.max(-0.4, Math.min(0.4, Math.atan2(dy, dx)));
    var env = seg(u, 0.26, 0.4) * (1 - seg(u, 0.64, 0.88));             // sigil / rays bloom envelope
    var sx = mx + 7, sy = my;                                            // sigil gate centre: just behind the bow's front
    if (layer === 'back') {   // behind the hero: soft backdrop glow, god rays, the sigil gate
      if (env <= 0) return;
      var bl = EASE.out(seg(u, 0.26, 0.44));
      glow(ctx, function () {
        radial(ctx, sx, sy, 34, HB.pale, env * 0.14);
        hbRays(ctx, sx, sy, 50 * (0.5 + 0.5 * bl), -0.4 + u * 1.6, env * 0.55, low);
        hbSigil(ctx, sx, sy, 20 * (0.35 + 0.65 * bl), u * 4.2, env * 0.75, low);
      });
      return;
    }
    var nA = low ? 3 : 5, rel = 0.3, hbs = HBV2.norm(p.hbStyle != null && p.hbStyle !== '' ? p.hbStyle : HB_STYLE);
    if (hbs) nA = low ? 2 : 3;   // v2 arrows: a small fan of 3 (2 on Low)
    // wind-up: light motes gather into the bow
    var wu = seg(u, 0.04, 0.3) * (1 - seg(u, 0.3, 0.36));
    if (wu > 0) glow(ctx, function () {
      var nm = low ? 3 : 7;
      for (i = 0; i < nm; i++) { var r = rng(seed * 53 + i * 19 + 5), an = r() * 6.283, ph = clamp01(seg(u, 0.04 + r() * 0.1, 0.3)), d = 30 * (1 - EASE.out(ph)) + 2;
        hbTwinkle(ctx, mx - 3 + Math.cos(an) * d * 0.7, my + Math.sin(an) * d, 1.1 + r() * 0.9, an + ph * 3, i % 3 ? HB.pale : HB.white, wu * Math.sin(ph * Math.PI) * 0.9); }
      radial(ctx, mx, my, 5 + 9 * wu, HB.pale, wu * 0.4);
    });
    // release flash + expanding sun ring (a quick, thin lens streak, not a blob)
    var rf = seg(u, rel, rel + 0.04) * (1 - seg(u, rel + 0.04, rel + 0.2));
    if (hbs) rf *= 0.45;   // v2: a softer release flash
    if (rf > 0) glow(ctx, function () {
      radial(ctx, mx, my, 14, HB.white, rf * 0.3);
      ctx.save(); ctx.translate(mx, my); ctx.scale(1, 0.08); radial(ctx, 0, 0, 36, HB.pale, rf * 0.6); ctx.restore();
      ring(ctx, mx + 4, my, 3 + 20 * EASE.out(seg(u, rel, rel + 0.2)), 0.45, HB.gold, rf * 0.5, 1.5);
    });
    // arrows: a fan, centre arrow longest and biggest; each lands in a radiant starburst
    if (hbs) {   // v2 arrows (styles A / B / C): small, slim, readable. Size in base units: the god-attack transform still scales them x3 (x2 on Low).
      var rmx = reducedMotion(), ua = p.ageFx != null ? p.ageFx / 280 : u, fu = HBV2.FLIGHT_MS / 280, iu = HBV2.IMPACT_MS / 280;   // effect clock in u units, NOT clamped at 1: the shot lives on until the pose ends
      for (i = 0; i < nA; i++) {
        k = i - (nA - 1) / 2; var ak2 = Math.abs(k), ang2 = base + k * 0.1, ca2 = Math.cos(ang2), sa2 = Math.sin(ang2), t02 = rel + ak2 * 0.022 + (i & 1) * 0.006;
        HBV2.drawShot(ctx, hbs, { x: mx + ca2 * 4 - sa2 * k * 3.4, y: my + sa2 * 4 + ca2 * k * 3.4, ang: ang2, m: 1, D: HBV2.RANGE + (1 - ak2) * 5, fl: seg(ua, t02, t02 + fu),
          ik: seg(ua, t02 + fu, t02 + fu + iu), sc: ak2 === 0 ? 1 : 0.9, a: 1, low: low, rm: rmx, seed: seed * 7 + i, t: ua * 280 });
      }
    } else
    for (i = 0; i < nA; i++) {
      k = i - (nA - 1) / 2; var ak = Math.abs(k), ang = base + k * 0.075, sc = ak === 0 ? 1.25 : (ak === 1 ? 1 : 0.85);
      var D = 150 + (2 - ak) * 14, t0 = rel + ak * 0.022, fl = seg(u, t0, t0 + 0.27), f = 1 - Math.pow(1 - fl, 2.2);
      var ca = Math.cos(ang), sa = Math.sin(ang), px = -sa, py = ca;
      var ox = px * k * 4, oy = py * k * 4;
      var hd = 8 + (D - 8) * f, len = 40 * sc, shrink = 1 - seg(fl, 0.82, 1), vis = len * shrink, hx2 = mx + ca * hd + ox, hy2 = my + sa * hd + oy;
      var aa = seg(u, t0, t0 + 0.02);
      if (fl > 0 && fl < 1 && vis > 3) {
        // streak ribbon behind the arrow + ghost copies (ghosts skipped on Low)
        glow(ctx, function () {
          var tl = 54 * sc * (0.5 + 0.5 * f), gx = hx2 - ca * vis, gy = hy2 - sa * vis, g = ctx.createLinearGradient(gx, gy, gx - ca * tl, gy - sa * tl);
          g.addColorStop(0, alpha(HB.pale, 0.34 * aa)); g.addColorStop(0.5, alpha(HB.gold, 0.1 * aa)); g.addColorStop(1, alpha(HB.sky, 0));
          ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(gx + px * 2.4, gy + py * 2.4); ctx.lineTo(gx - ca * tl, gy - sa * tl); ctx.lineTo(gx - px * 2.4, gy - py * 2.4); ctx.closePath(); ctx.fill();
        });
        if (!low) for (var gi = 1; gi <= 2; gi++) { var gf = Math.max(0, f - gi * 0.09); if (gf <= 0) continue; var gh = 8 + (D - 8) * gf;
          glow(ctx, function () { ctx.globalAlpha = clamp01(aa * (0.2 - gi * 0.06)); ctx.strokeStyle = HB.pale; ctx.lineWidth = 1.2 * sc; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(mx + ca * (gh - vis * 0.8) + ox, my + sa * (gh - vis * 0.8) + oy); ctx.lineTo(mx + ca * gh + ox, my + sa * gh + oy); ctx.stroke(); }); }
        hbArrow(ctx, hx2, hy2, ang, sc, vis / sc, aa * (1 - seg(fl, 0.92, 1)));
        // light-feather motes shed along the path
        if (!low || i === 0) glow(ctx, function () {
          for (var q = 0; q < 3; q++) { var rq = rng(seed * 71 + i * 13 + q), back = 10 + rq() * 40 + q * 12, jit = (rq() - 0.5) * 10;
            star4(ctx, hx2 - ca * (vis * 0.6 + back) + px * jit, hy2 - sa * (vis * 0.6 + back) + py * jit, 0.9 + rq() * 0.8, rq() * 6, q % 2 ? HB.white : HB.pale, aa * (1 - back / 70) * 0.9); }
        });
      }
      // impact: radiant starburst + thin ring + a few sparks
      var ik = seg(fl, 0.9, 1) > 0 || fl >= 1 ? seg(u, t0 + 0.27 * 0.97, t0 + 0.27 * 0.97 + 0.2) : 0;
      if (ik > 0 && ik < 1) {
        var ex = mx + ca * D + ox, ey = my + sa * D + oy, ie = EASE.out(ik), ia = Math.pow(1 - ik, 2.4);
        glow(ctx, function () {
          hbStarburst(ctx, ex, ey, (6 + 10 * ie) * sc * (ak === 0 ? 1.2 : 1), 0.4 + ik * 0.8, ia);
          ring(ctx, ex, ey, 2 + 8 * ie * sc, 0.4, HB.gold, ia * 0.6);
          for (var q = 0; q < (low ? 2 : 5); q++) { var rq = rng(seed * 17 + i * 31 + q), an = rq() * 6.283 + ik, dd = (4 + 20 * rq()) * ie * sc;
            hbTwinkle(ctx, ex + Math.cos(an) * dd, ey + Math.sin(an) * dd, 0.8 + rq() * 0.6, an, q % 2 ? HB.white : HB.pale, ia); }
        });
      }
    }
    // twinkles around the gate
    var nt = low ? 3 : 8;
    glow(ctx, function () {
      for (i = 0; i < nt; i++) { var r = rng(seed * 29 + i * 7 + 9), an = r() * 6.283, d = 10 + r() * 30, tw = Math.abs(Math.sin(u * 22 + i * 1.7));
        hbTwinkle(ctx, sx + Math.cos(an) * d * 0.8 + 6, sy + Math.sin(an) * d, 1.2 + r() * 1.3, an * 0.5, i % 3 ? HB.white : HB.sky, env * tw * 0.9); }
    });
    // slender white-gold feathers drifting down
    var nf = low ? 4 : 8, fe = seg(u, 0.24, 0.34) * (1 - seg(u, 0.78, 1));
    for (i = 0; i < nf; i++) {
      var rf2 = rng(seed * 37 + i * 11 + 2), ph = clamp01((u - 0.26) / 0.62 * (0.75 + rf2() * 0.4) + rf2() * 0.12), fx0 = sx - 4 + (rf2() - 0.25) * 52, fy0 = sy - 34 + rf2() * 16;
      var sw2 = Math.sin(ph * 9 + i * 2) * 5, fxx = fx0 + sw2 + ph * 6, fyy = fy0 + ph * 66, rot = Math.sin(ph * 7 + i) * 0.7 + (i % 2 ? 0.5 : -0.5), fa = fe * Math.sin(ph * Math.PI) * 0.95;
      if (fa <= 0.02) continue;
      glow(ctx, function () { radial(ctx, fxx, fyy, 5, HB.pale, fa * 0.2); });
      hbFeather(ctx, fxx, fyy, 3.6 + rf2() * 1.8, rot, fa, i % 2);
    }
  }
  // Thief god daggers, basic attack (REDESIGN): each "X" is two crisp crescent slash arcs (thick to thin, tapered sharp ends, hot #ff5a6e core fading to deep #8a0018,
  // thin dark edge). Each arc is drawn on as a quick downward sweep at the daggers, then released as a traveling slash WAVE that flies forward (+x of the hero, so it
  // follows facing), growing a little, with afterimages, streaks and red sparks, ending in a small impact flash. Low: 2 volleys, 1 ghost, fewer sparks.
  var DG = { hot: '#ff5a6e', mid: '#d4102e', deep: '#8a0018', edge: '#2a0008', white: '#ffd9de' };
  // crescent slash: apex (leading edge) at (ax, ay), axis angle phi (direction the convex edge faces), arc radius R, half-span sp, thickness w; the visible part runs
  // from s0 to s1 (0 = upper end, 1 = lower end); a: alpha. Outer edge = leading edge, inner edge fades back; layers go from deep red to a hot thin core.
  function dgCrescent(ctx, ax, ay, phi, R, sp, w, s0, s1, a) {
    if (s1 - s0 < 0.02 || a <= 0.01) return;
    var cxx = ax - Math.cos(phi) * R, cyy = ay - Math.sin(phi) * R, N = 18, i, L, fcol = [[1, DG.deep, 0.9], [0.66, DG.mid, 0.9], [0.36, DG.hot, 1], [0.13, DG.white, 0.95]];
    function prof(s) { var t = Math.sin(Math.PI * s); t = Math.pow(Math.max(t, 0), 0.8); return t * Math.min(1, (s1 - s) / 0.16 + 0.15) * Math.min(1, (s - s0) / 0.16 + 0.15); }
    function path(f) {
      ctx.beginPath();
      for (i = 0; i <= N; i++) { var s = s0 + (s1 - s0) * i / N, an = phi + (s - 0.5) * 2 * sp, r = R, px = cxx + Math.cos(an) * r, py = cyy + Math.sin(an) * r; if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); }
      for (i = N; i >= 0; i--) { var s2 = s0 + (s1 - s0) * i / N, an2 = phi + (s2 - 0.5) * 2 * sp, r2 = R - w * prof(s2) * f; ctx.lineTo(cxx + Math.cos(an2) * r2, cyy + Math.sin(an2) * r2); }
      ctx.closePath();
    }
    ctx.save(); ctx.lineJoin = 'round';
    path(1.12); ctx.globalAlpha = clamp01(a * 0.9); ctx.strokeStyle = DG.edge; ctx.lineWidth = 0.9; ctx.stroke();   // thin dark edge
    for (L = 0; L < fcol.length; L++) { ctx.globalAlpha = clamp01(a * fcol[L][2]); ctx.fillStyle = fcol[L][1]; path(fcol[L][0]); ctx.fill(); }
    glow(ctx, function () { path(0.5); ctx.globalAlpha = clamp01(a * 0.35); ctx.fillStyle = DG.hot; ctx.fill(); });   // soft additive bloom on the hot part
    ctx.restore();
  }
  function godAtkDaggers(ctx, layer, p, pts, P, u, seed, low) {
    if (layer === 'back') return;
    var T = pts[0], n = pts.length, i, k, v, j;
    var tf = W2L([T[2], T[3]]), tb = T.length > 7 ? W2L([T[6], T[7]]) : tf;   // front / back dagger tips
    var NV = low ? 2 : 3, D = 96, LIFE = 0.36;
    // dagger glints at the launch points + faint dual-blade afterimages (skipped on Low)
    if (!low) glow(ctx, function () {
      ctx.lineCap = 'round';
      for (k = 1; k < n; k += 2) {
        var gp = pts[k], f = 1 - k / n, a1 = W2L([gp[0], gp[1]]), a2 = W2L([gp[2], gp[3]]);
        ctx.globalAlpha = clamp01(f * 0.4 * (1 - seg(u, 0.7, 1))); ctx.strokeStyle = DG.mid; ctx.lineWidth = 2.2 * f + 0.5;
        ctx.beginPath(); ctx.moveTo(a1[0], a1[1]); ctx.lineTo(a2[0], a2[1]); ctx.stroke();
        if (gp.length > 7) { var b1 = W2L([gp[4], gp[5]]), b2 = W2L([gp[6], gp[7]]); ctx.beginPath(); ctx.moveTo(b1[0], b1[1]); ctx.lineTo(b2[0], b2[1]); ctx.stroke(); }
      }
    });
    for (v = 0; v < NV; v++) {
      var t0 = 0.08 + v * 0.13, oy = (v - (NV - 1) / 2) * 4 + (v % 2 ? 2 : -2);
      for (j = 0; j < 2; j++) {   // j 0: "\" slash from the front dagger, j 1: "/" slash from the back dagger, a beat later
        var tj = t0 + j * 0.035, phi = j ? -0.85 : 0.85, o = [tf[0] + 2, (tf[1] + tb[1]) / 2];
        var lt = seg(u, tj, tj + LIFE); if (lt <= 0 || lt >= 1) continue;
        var sweep = seg(lt, 0, 0.16), s1 = EASE.out(sweep), s0 = 0;   // drawn on from the top end downward
        var fly = seg(lt, 0.1, 1), e = 1 - Math.pow(1 - fly, 1.9);                                          // waves launch fast, then ease out
        var sc = 0.7 + 0.55 * e, R = 42 * sc, sp = 0.56, w = 6 * sc * (1 - 0.35 * seg(lt, 0.6, 1));
        var ax = o[0] + 8 + D * e, ay = o[1] + oy + (j ? -1 : 1) * 3 * (1 - e), al = seg(lt, 0, 0.06) * (1 - seg(lt, 0.7, 1));
        // afterimages: the same wave a little earlier along its path
        var ng = low ? 1 : 2;
        for (k = ng; k >= 1; k--) {
          var fe2 = Math.max(0, e - k * 0.075); if (fly <= 0) break;
          dgCrescent(ctx, o[0] + 8 + D * fe2, ay, phi, R * (1 - k * 0.06), sp, w * (1 - k * 0.2), 0, s1, al * (0.3 - k * 0.1));
        }
        // speed streaks off both tips
        if (fly > 0) glow(ctx, function () {
          ctx.lineCap = 'round';
          for (var q = -1; q <= 1; q += 2) {
            var an = phi + q * sp, tipx = ax - Math.cos(phi) * R + Math.cos(an) * R, tipy = ay - Math.sin(phi) * R + Math.sin(an) * R, sl = (16 + 22 * e) * sc;
            var g = ctx.createLinearGradient(tipx, tipy, tipx - sl, tipy); g.addColorStop(0, alpha(DG.hot, 0.55 * al)); g.addColorStop(1, alpha(DG.deep, 0));
            ctx.strokeStyle = g; ctx.lineWidth = 0.9; ctx.beginPath(); ctx.moveTo(tipx, tipy); ctx.lineTo(tipx - sl, tipy); ctx.stroke();
          }
        });
        dgCrescent(ctx, ax, ay, phi, R, sp, w, s0, s1, al);
        // launch glint at the dagger
        if (lt < 0.2) glow(ctx, function () { radial(ctx, o[0] + 4, o[1] + oy, 7, DG.hot, (1 - lt / 0.2) * 0.45); star4(ctx, o[0] + 4, o[1] + oy, 3.4 * (1 - lt / 0.2) + 1.2, lt * 8, DG.white, (1 - lt / 0.2) * 0.8); });
        // sparks shed along the flight
        var ns = low ? 2 : 5;
        glow(ctx, function () {
          for (var q = 0; q < ns; q++) { var rq = rng(seed * 61 + v * 23 + j * 7 + q), age = clamp01((lt - 0.12 - rq() * 0.5) / 0.35); if (age <= 0 || age >= 1) continue;
            var sx = o[0] + 8 + D * (1 - Math.pow(1 - clamp01(fly - rq() * 0.3), 1.9)) - 4, sy = ay + (rq() - 0.5) * 30 * sc + age * 6 * (rq() - 0.3);
            star4(ctx, sx - age * 12, sy, (1.6 + rq() * 1.2) * (1 - age * 0.6), rq() * 6 + age * 4, q % 2 ? DG.hot : DG.white, (1 - age) * 0.9); }
        });
        // impact flash where the wave ends
        var ik = seg(lt, 0.78, 1);
        if (ik > 0) glow(ctx, function () {
          var ie = EASE.out(ik), ia = Math.pow(1 - ik, 1.6), ex = o[0] + 8 + D, ey = ay;
          radial(ctx, ex, ey, 12 + 8 * ie, DG.hot, ia * 0.5);
          ctx.save(); ctx.translate(ex, ey); ctx.rotate(phi * 0.5); ctx.globalAlpha = clamp01(ia * 0.9); ctx.fillStyle = DG.white; ctx.beginPath();
          for (var q = 0; q < 12; q++) { var rr = q % 2 ? 2 : (q % 4 === 0 ? 11 * (0.5 + ie) : 6 * (0.5 + ie)), an3 = q / 12 * 6.2832; ctx.lineTo(Math.cos(an3) * rr, Math.sin(an3) * rr); }
          ctx.closePath(); ctx.fill(); ctx.restore();
          ring(ctx, ex, ey, 3 + 10 * ie, 0.5, DG.hot, ia * 0.8, 1.3);
        });
      }
    }
  }
  // ---------------------------------------------------------------- SKILL EFFECT SCALE (skill pose only)
  // Skill effects are drawn inside a transform that scales by K about a per-skill origin O = (x, ground) (see fxOrigin).
  // Everything authored relative to that origin therefore grows K times (radius, length, particle spread, line widths, glow,
  // ground circles, beams, projectile reach, rain / meteor height) while the ground line stays put.
  // Anchors that must stay on the body or at the target (blade tip, hand, staff orb, bow muzzle, chest, impact points) go through
  // W2L(point): it returns the point in the scaled frame that appears at the SAME screen position, so the effect starts exactly
  // there and grows outward from it. Outside the skill pose K = 1 and W2L is the identity.
  var SKILL_FX_SCALE = 3, WK = 1, WO = [0, -1.5], GROUND = -1.5;
  function W2L(a) { return WK === 1 ? a : [WO[0] + (a[0] - WO[0]) / WK, WO[1] + (a[1] - WO[1]) / WK]; }
  // crescent whose head sits at world point A (head angle aH), radius R in the (scaled) frame
  function crescentAt(ctx, A, R, aH, aT, w, pal, fade, extra) { var c = W2L(A); crescent(ctx, c[0] - R * Math.sin(aH), c[1] - R * Math.cos(aH), R, aH, aT, w, pal, fade, extra); }
  function muzzleAt(cls, sid, u, add) { return wMuz(fz(cls, sid, u), add); }
  // scale origin of each skill: [x, y]; the y default is the ground. A moving origin is only used where the effect is authored relative to it.
  function fxOrigin(p) {
    var id = p.cls + ':' + p.sid, h, b;
    switch (id) {
      case 'Warrior:crescent': return [wPivot(p)[0] + (p.fp ? 0 : -p.upDy * 0) + Math.sin(0.95) * CUR.slashR * 1.3, GROUND];
      case 'Warrior:whirlwind': return [bodyPoint(p, 0, CUR.mid, true)[0], GROUND];
      case 'Warrior:quake': return [tipPos(fz('Warrior', 'quake', 0.4), 'Warrior')[0], GROUND];
      case 'Warrior:uppercut': return [26, GROUND];
      case 'Warrior:aegis': return [CUR.shield[0] + p.dx * 0.3, GROUND];
      case 'Mage:bloom': return [38 * 1.15, GROUND];
      case 'Mage:meteor': return [48, GROUND];
      case 'Mage:spirits': return [bodyPoint(p, 6, CUR.orb, true)[0], GROUND];
      case 'Mage:frost': return [62, GROUND];
      case 'Mage:vortex': return [58 + p.dx * 0.3, GROUND];
      case 'Archer:gale': h = handPos(p); return [wMuz(p, CUR.muz)[0], GROUND];
      case 'Archer:rain': return [60, GROUND];
      case 'Archer:pierce': return [muzzleAt('Archer', 'pierce', 0.46, CUR.muz)[0], GROUND];
      case 'Archer:ricochet': return [muzzleAt('Archer', 'ricochet', 0.34, CUR.muz)[0], GROUND];
      case 'Archer:thornvines': return [58, GROUND];
      case 'Thief:flurry': return [thiefCentre(p)[0], GROUND];
      case 'Thief:shadowstep': return [76, GROUND];
      case 'Thief:kunai': return [muzzleAt('Thief', 'kunai', 0.3, CUR.thr)[0], GROUND];
      case 'Thief:smokebomb': return [46, GROUND];
      case 'Thief:chaindash': return [40, GROUND];
    }
    return [p.fp ? thiefCentre(p)[0] : CUR.slashX + p.dx, GROUND];
  }
  // v13: thief slash centre = 60% along the front dagger on the contact frame (paper doll: the v12 metric point)
  function thiefCentre(p) { if (!p.fp) return [CUR.slashX + p.dx, CUR.slashY + p.dy]; var H = (p.fm && p.fm.hit) || p.fp; return [H.hand[0] + (H.tip[0] - H.hand[0]) * 0.6, H.hand[1] + (H.tip[1] - H.hand[1]) * 0.6]; }

  // layer: 'back' (drawn before the body) or 'front' (after).  ctx is in hero-local space.
  function drawEffects(ctx, layer, p, seed) {
    CUR = p.M || buildMetrics(BODY_METRICS.builtin);
    FMX = p.fp && p.fm ? p.fm : null;
    detBegin(!!p.lowFx, p.fxK);
    var cls = p.cls, pal = PAL[cls], u = p.u, Kk = p.K, pose = p.pose;
    var WPN = p.W || null, GODATK = pose === 'attack' && !!WPN && WPN.god;
    var FXK = pose === 'skill' ? (p.fxK > 0 ? p.fxK : SKILL_FX_SCALE) : GODATK ? (p.atkK > 0 ? p.atkK : p.fxK > 0 ? p.fxK : SKILL_FX_SCALE) : 1;
    if (GODATK && p.vp) FXK = godFitScale(FXK, WPN.gkind || 'scythe', p.vp, !!p.fp);
    ctx.save();
    if (layer === 'back' && WPN && WPN.tier === 5 && pose !== 'down') godAura(ctx, p);
    if (pose === 'attack' || pose === 'skill') {
      var fadeOut = 1 - seg(u, 0.72, 1), custom = pose === 'skill' && p.sid !== DEFAULT_SKILL[cls];
      if (custom) pal = skillPal(cls, p.sid);
      if (WPN) pal = tintPal(pal, WPN);   // weapon element / tier tint (class identity stays readable)
      if (layer === 'back' && p.skill && !p.sk14) { // aura (v14: each skill draws its own sigil / charge instead; aura14)
        var ga = seg(u, 0, 0.2) * (1 - seg(u, 0.75, 1)) * (0.75 + 0.25 * Math.sin(u * 40));
        var Ka = 1 + (FXK - 1) * 0.4;   // the hero aura grows less than the skill effect (it must not swallow the screen)
        glow(ctx, function () { ctx.save(); ctx.translate(p.dx * 0.6, 0); ctx.scale(Ka, 1.55 * Ka); radial(ctx, 0, CUR.auraY, CUR.auraR, pal.mid, ga * 0.6); ctx.restore(); });
        glow(ctx, function () { ring(ctx, p.dx * 0.6, -1, (10 + 24 * EASE.out(seg(u, 0, 0.5))) * Ka, 1.4, pal.core, ga, 0.28); });
      }
      if (FXK !== 1) { var org = fxOrigin(p); WK = FXK; WO = org; ctx.save(); ctx.translate(org[0], org[1]); ctx.scale(FXK, FXK); ctx.translate(-org[0], -org[1]); }
      if (pose === 'skill' && p.sk14) { /* v14: drawSkill14 draws the skill set piece (drawHeroAnim) */ }
      else if (GODATK) godAttackFx(ctx, layer, p, u, seed);   // god weapon: the signature basic attack replaces the normal swing effect
      else if (custom) fxCustom(ctx, layer, p, pal, u, seed);
      else if (cls === 'Warrior' && layer === 'front') warriorFx(ctx, p, pal, u, Kk, fadeOut, seed);
      else if (cls === 'Mage') mageFx(ctx, layer, p, pal, u, Kk, fadeOut, seed);
      else if (cls === 'Archer' && layer === 'front') archerFx(ctx, p, pal, u, Kk, fadeOut, seed);
      else if (cls === 'Thief' && layer === 'front') thiefFx(ctx, p, pal, u, Kk, fadeOut, seed);
      if (DET.on && !(pose === 'skill' && p.sk14)) { if (GODATK) godDetail(ctx, layer, p, u, seed); else if (pose === 'skill') skillDetail(ctx, layer, p, pal, u, seed); else attackDetail(ctx, layer, p, pal, u, seed); }
      if (FXK !== 1) { ctx.restore(); WK = 1; WO = [0, GROUND]; }
      if (layer === 'front' && WPN && p.wfx) weaponFlair(ctx, p, seed);
    } else if (pose === 'hit' && layer === 'front') {
      var c = bodyPoint(p, 1, CUR.hit, true);
      glow(ctx, function () {
        var e = EASE.out(u);
        burst(ctx, c[0] + 3, c[1] - 2, 5 + 11 * e, 8, 0.3, '#fff3b0', (1 - u) * 0.95);
        burst(ctx, c[0] + 3, c[1] - 2, 3 + 6 * e, 8, 0.0, '#ffffff', 1 - u);
        ring(ctx, c[0] + 3, c[1] - 2, 5 + 15 * e, 1.5, '#ffffff', (1 - u) * 0.8);
      });
      sparks(ctx, { spark: '#ffe27a', core: '#fff' }, c[0] + 3, c[1] - 2, u, 0, 7, seed + 3, { a0: -2.6, a1: -0.4, s0: 40, s1: 110, life: 0.18, size: 2.4 });
    } else if (pose === 'down') {
      if (layer === 'front') {
        if (u < 0.35) { var c2 = bodyPoint(p, 1, CUR.hit, true); var e2 = EASE.out(u / 0.35);
          glow(ctx, function () { burst(ctx, c2[0] + 3, c2[1], 4 + 12 * e2, 8, 0.3, '#fff3b0', (1 - u / 0.35)); ring(ctx, c2[0] + 3, c2[1], 4 + 18 * e2, 1.5, '#fff', 1 - u / 0.35); }); }
        // landing dust
        var du = seg(u, 0.42, 0.78);
        if (du > 0 && du < 1) {
          var xs = [-4, -22 * CUR.len, -42 * CUR.len, 8], de = EASE.out(du);
          for (var i = 0; i < xs.length; i++) {
            ctx.globalAlpha = (1 - du) * 0.55; ctx.fillStyle = '#e9d9bb';
            ctx.beginPath(); ctx.arc(xs[i] + (xs[i] < 0 ? -6 : 6) * de, -2 - 4 * de - i % 2 * 2, 2.5 + 4 * de, 0, Math.PI * 2); ctx.fill();
          }
          ctx.globalAlpha = 1;
        }
        // dizzy stars circling above head
        if (u > 0.4 && u < 0.78) {
          var hc = bodyPoint(p, 0, CUR.stars, true), sa = 1 - seg(u, 0.7, 0.78);
          for (var j = 0; j < 3; j++) {
            var an = u * 22 + j * 2.094;
            star4(ctx, hc[0] + Math.cos(an) * 11 + (Math.abs(p.lean) > 1 ? 0 : 0), hc[1] + Math.sin(an) * 3, 2.6, an, '#ffe66b', sa);
          }
        }
      }
    }
    ctx.restore();
    FMX = null;
  }

  function warriorFx(ctx, p, pal, u, Kk, fade, seed) {
    var pv = wPivot(p), cx = pv[0], cy = pv[1], R = (p.fp ? Math.max(CUR.slashR * 0.75, Math.min(CUR.slashR * 1.15, Math.sqrt((p.fp.tip[0] - cx) * (p.fp.tip[0] - cx) + (p.fp.tip[1] - cy) * (p.fp.tip[1] - cy)))) : CUR.slashR) * (Kk > 1 ? 1.3 : 1);
    var a0 = 3.9, a1 = 0.95;
    var aHead = lerp(a0, a1, EASE.out(seg(u, 0.22, 0.42)));
    var aTail = lerp(a0, a1, EASE.io(seg(u, 0.28, 0.80)));
    if (p.fp && u > 0.2 && u < 0.42) {   // v13: the crescent head rides the painted blade tip around the swing pivot
      var tf = ang(p.fp.tip[0] - cx, p.fp.tip[1] - cy); if (tf < 0) tf += Math.PI * 2;
      aHead = Math.max(a1, Math.min(a0, tf));
    } else if (CUR.followTip && u > 0.2 && u < 0.42) {   // crescent head rides the real blade tip (needs a body whose arm / blade geometry is in CUR)
      var hh = handPos(p, false), ex = hh[0] + CUR.tip.Warrior * Math.sin(p.wA) - CUR.shF[0], ey = hh[1] + CUR.tip.Warrior * Math.cos(p.wA) - CUR.shF[1], ta = Math.atan2(ex, ey);
      if (ta < 0) ta += Math.PI * 2;
      aHead = Math.max(a1, Math.min(a0, ta));
    }
    if (u > 0.22 && aTail - aHead > 0.02) crescentAt(ctx, [cx + Math.sin(aHead) * R, cy + Math.cos(aHead) * R], R, aHead, aTail, 9 * Kk, pal, fade);
    if (Kk > 1 && u > 0.3) { // skill: second, wider echo arc
      var h2 = lerp(a0 + 0.2, a1 - 0.1, EASE.out(seg(u, 0.3, 0.52))), t2 = lerp(a0 + 0.2, a1 - 0.1, EASE.io(seg(u, 0.35, 0.86)));
      if (t2 - h2 > 0.02) crescentAt(ctx, [cx + Math.sin(h2) * R * 1.28, cy + Math.cos(h2) * R * 1.28], R * 1.28, h2, t2, 6, pal, fade * 0.8);
    }
    var iw = W2L([cx + Math.sin(a1) * R, cy + Math.cos(a1) * R]), ix = iw[0], iy = iw[1];
    impact(ctx, pal, ix, iy, u, 0.40, 9 * Kk);
    sparks(ctx, pal, ix, iy, u, 0.40, 9 + (Kk > 1 ? 8 : 0), seed, { a0: -2.7, a1: -0.2, s0: 70, s1: 220, life: 0.22, size: 2.6 });
    leaves(ctx, ix, iy, u, 0.40, Kk > 1 ? 6 : 3, seed, [-2.6, -0.4]);
  }

  function mageFx(ctx, layer, p, pal, u, Kk, fade, seed) {
    var cxC = 38 * (Kk > 1 ? 1.15 : 1), r = 21 * Kk, fy = 0.3;
    if (layer === 'back') {
      var g = EASE.out(seg(u, 0.18, 0.5)); if (g <= 0) return;
      var rr = r * g, rot = u * 5, a = fade;
      glow(ctx, function () {
        ctx.save(); ctx.translate(cxC, -1); ctx.scale(1, fy);
        radial(ctx, 0, 0, rr * 1.15, pal.outer, 0.35 * a);
        ctx.globalAlpha = a; ctx.strokeStyle = pal.mid; ctx.lineWidth = 2.2 / fy * 0.6;
        ctx.beginPath(); ctx.arc(0, 0, rr, 0, 7); ctx.stroke();
        ctx.strokeStyle = pal.core; ctx.lineWidth = 0.9 / fy * 0.6;
        ctx.beginPath(); ctx.arc(0, 0, rr * 0.82, 0, 7); ctx.stroke();
        ctx.beginPath(); ctx.arc(0, 0, rr * 0.4, 0, 7); ctx.stroke();
        ctx.strokeStyle = pal.mid; ctx.lineWidth = 1 / fy * 0.6;
        for (var t = 0; t < 2; t++) { // hexagram
          ctx.beginPath();
          for (var i = 0; i < 3; i++) { var an = rot * (t ? -1 : 1) + t * Math.PI / 3 + i * 2.094; var px = Math.cos(an) * rr * 0.82, py = Math.sin(an) * rr * 0.82; if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); }
          ctx.closePath(); ctx.stroke();
        }
        ctx.fillStyle = pal.core;
        for (var k = 0; k < 12; k++) { var an2 = rot * 0.6 + k * Math.PI / 6; ctx.beginPath(); ctx.arc(Math.cos(an2) * rr * 0.91, Math.sin(an2) * rr * 0.91, 1.1 / fy * 0.5, 0, 7); ctx.fill(); }
        ctx.restore();
      });
    } else {
      var tip = W2L(tipPos(p, 'Mage'));
      var flare = seg(u, 0.18, 0.4) * (1 - seg(u, 0.4, 0.6));
      glow(ctx, function () { radial(ctx, tip[0], tip[1], 10 * Kk * (0.4 + flare), pal.mid, flare); star4(ctx, tip[0], tip[1], 9 * flare * Kk, u * 6, pal.core, flare); });
      var lt = seg(u, 0.3, 0.48); // bolt from staff to circle
      if (lt > 0 && lt < 1) {
        var e = EASE.in(lt), bx = lerp(tip[0], cxC, e), by = lerp(tip[1], -2, e) - Math.sin(lt * Math.PI) * 6;
        glow(ctx, function () {
          for (var i = 4; i >= 1; i--) { var te = EASE.in(Math.max(0, lt - i * 0.06)); radial(ctx, lerp(tip[0], cxC, te), lerp(tip[1], -2, te) - Math.sin(Math.max(0, lt - i * 0.06) * Math.PI) * 6, 4.5 - i * 0.7, pal.mid, 0.5); }
          radial(ctx, bx, by, 6 * Kk, pal.core, 1);
        });
      }
      var bu = seg(u, 0.46, 1);
      if (bu > 0) { // light pillar + rising orbs
        var h = 52 * Kk * EASE.out(Math.min(1, bu * 3)), w = r * (0.5 + 0.2 * Math.sin(bu * 9)) * (1 - bu * 0.5);
        var pa = 1 - EASE.in(bu);
        glow(ctx, function () {
          var gr = ctx.createLinearGradient(0, -2, 0, -2 - h);
          gr.addColorStop(0, alpha(pal.core, 0.9 * pa)); gr.addColorStop(0.5, alpha(pal.mid, 0.55 * pa)); gr.addColorStop(1, alpha(pal.outer, 0));
          ctx.fillStyle = gr; ctx.beginPath(); ctx.moveTo(cxC - w, -2); ctx.lineTo(cxC - w * 0.55, -2 - h); ctx.lineTo(cxC + w * 0.55, -2 - h); ctx.lineTo(cxC + w, -2); ctx.closePath(); ctx.fill();
          ring(ctx, cxC, -2, w * (1 + 1.4 * bu), 1.6, pal.core, pa, fy);
          for (var i = 0; i < 9 * Kk; i++) {
            var rg = rng(seed * 53 + i), ox = (rg() - 0.5) * r * 1.4, sp = 30 + rg() * 70, yy = -2 - sp * bu * 0.28 * 1.4 - rg() * 6;
            star4(ctx, cxC + ox, yy, 1.8 + rg() * 1.8, rg() * 3 + bu * 6, i % 2 ? pal.spark : pal.core, pa);
          }
        });
      }
      impact(ctx, pal, cxC, -3, u, 0.46, 10 * Kk, fy);
    }
  }

  function archerFx(ctx, p, pal, u, Kk, fade, seed) {
    var hp = handPos(p, false), B = W2L(wMuz(p, CUR.muz)), dist = (Kk > 1 ? 100 : 66);
    var n = Kk > 1 ? 3 : 1, spread = Kk > 1 ? 0.2 : 0;
    var relU = 0.36;
    if (u >= relU - 0.02) {
      var rel = seg(u, relU - 0.02, relU + 0.02);
      glow(ctx, function () { // release flash + ring at bow
        ring(ctx, B[0], B[1], 3 + 11 * EASE.out(seg(u, relU, 0.6)), 1.5, pal.core, (1 - seg(u, relU, 0.6)) * rel, 1.0);
        radial(ctx, B[0], B[1], 9 * Kk, pal.core, (1 - seg(u, relU, 0.5)) * rel);
      });
    }
    for (var i = 0; i < n; i++) {
      var ang = n === 1 ? 0 : (i - 1) * spread, ex = B[0] + Math.cos(ang) * dist, ey = B[1] + Math.sin(ang) * dist;
      var head = EASE.out(seg(u, relU, relU + 0.2)), tail = EASE.io(seg(u, relU + 0.04, 0.84));
      if (head <= 0) continue;
      var hx = lerp(B[0], ex, head), hy = lerp(B[1], ey, head), tx = lerp(B[0], ex, tail), ty = lerp(B[1], ey, tail);
      if (head > tail + 0.005) {
        beam(ctx, tx, ty, hx, hy, (Kk > 1 ? 2.6 : 3.0), pal, fade);
        glow(ctx, function () { radial(ctx, hx, hy, 6 * Kk, pal.core, fade * 0.9); star4(ctx, hx, hy, 6 * Kk, 0.8, pal.core, fade); });
        // anime wind rings along the shot
        glow(ctx, function () {
          for (var k = 0; k < (Kk > 1 ? 4 : 2); k++) {
            var tt = tail + (head - tail) * (0.25 + 0.22 * k); var rx = lerp(B[0], ex, tt), ry = lerp(B[1], ey, tt);
            ctx.save(); ctx.translate(rx, ry); ctx.rotate(ang); ctx.scale(0.35, 1); ctx.globalAlpha = fade * 0.7; ctx.strokeStyle = pal.mid; ctx.lineWidth = 1.2;
            ctx.beginPath(); ctx.arc(0, 0, (4 + k * 1.5) * Kk, 0, 7); ctx.stroke(); ctx.restore();
          }
        });
      }
      if (head >= 1) { // arrow lands: impact
        impact(ctx, pal, ex, ey, u, relU + 0.2, 7 * Kk);
        sparks(ctx, pal, ex, ey, u, relU + 0.2, 6 + (Kk > 1 ? 3 : 0), seed + i * 5, { a0: -2.8, a1: 0.2, s0: 50, s1: 150, life: 0.2, size: 2.2 });
        leaves(ctx, ex, ey, u, relU + 0.2, 2, seed + i, [-2.6, -0.5]);
      }
    }
  }

  var THIEF_SLASHES = [ // [u0, aHead, aTail, dyOffset, dxOffset, radius]
    [0.12, 2.5, 0.7, -2, 0, 15], [0.22, 0.4, 2.3, -6, 2, 15], [0.31, 2.9, 0.9, 3, -1, 16],
    [0.40, 0.5, 2.7, -4, 3, 17], [0.50, 3.1, 0.2, -1, 2, 21]
  ];
  var THIEF_SLASHES_SKILL = THIEF_SLASHES.concat([[0.16, 2.0, 0.2, 7, 6, 18], [0.27, 0.3, 2.8, -10, 4, 18], [0.36, 2.4, 0.5, 8, 8, 20]]);
  function thiefFx(ctx, p, pal, u, Kk, fade, seed) {
    var list = Kk > 1 ? THIEF_SLASHES_SKILL : THIEF_SLASHES, tc0 = thiefCentre(p), cx0 = tc0[0], cy0 = tc0[1], cc = W2L([cx0, cy0]), cx = cc[0], cy = cc[1], k;
    // speed lines behind the lunge
    var sl = seg(u, 0.08, 0.5) * (1 - seg(u, 0.5, 0.8));
    if (sl > 0) glow(ctx, function () {
      for (var i = 0; i < 6; i++) {
        var rg = rng(seed * 7 + i), y = (-8 - rg() * 44) * CUR.vs, len = 10 + rg() * 16, x0 = p.dx - 8 - rg() * 8 - seg(u, 0.08, 0.5) * 6;
        ctx.globalAlpha = sl * 0.7; ctx.strokeStyle = pal.mid; ctx.lineWidth = 0.9; ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x0 - len, y); ctx.stroke();
      }
    });
    for (k = 0; k < list.length; k++) {
      var s = list[k], t = seg(u, s[0], s[0] + 0.17); if (t <= 0 || t >= 1) continue;
      var big = Kk > 1 ? 1.3 : 1, aH = lerp(s[1], s[2], EASE.out(clamp01(t * 1.6))), aT = lerp(s[1], s[2], EASE.io(clamp01((t - 0.15) * 1.3)));
      crescent(ctx, cx + s[4], cy + s[3], s[5] * big, aH, aT, 5 * big, pal, (1 - t * 0.6) * fade, 1);
      if (t < 0.25) {
        var ex = cx + s[4] + Math.sin(s[2]) * s[5] * big, ey = cy + s[3] + Math.cos(s[2]) * s[5] * big;
        sparks(ctx, pal, ex, ey, u, s[0] + 0.06, 4, seed + k * 3, { a0: -2.8, a1: -0.3, s0: 50, s1: 140, life: 0.16, size: 1.9 });
      }
    }
    // final X finisher
    var ft = seg(u, 0.5, 0.78);
    if (ft > 0 && ft < 1) {
      var big2 = Kk > 1 ? 1.4 : 1, L = 22 * big2 * EASE.out(Math.min(1, ft * 3)), fa = 1 - ft;
      var fw = W2L(p.fp ? ((p.fm && p.fm.hit) || p.fp).tip : [CUR.xX + p.dx, CUR.xY]), fx = fw[0], fyy = fw[1];
      glow(ctx, function () {
        radial(ctx, fx, fyy, 16 * big2, pal.core, fa * 0.8);
        ctx.strokeStyle = pal.core; ctx.lineWidth = 2.2; ctx.globalAlpha = fa; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(fx - L * 0.7, fyy - L * 0.7); ctx.lineTo(fx + L * 0.7, fyy + L * 0.7); ctx.moveTo(fx + L * 0.7, fyy - L * 0.7); ctx.lineTo(fx - L * 0.7, fyy + L * 0.7); ctx.stroke();
        ctx.strokeStyle = pal.mid; ctx.lineWidth = 5; ctx.globalAlpha = fa * 0.35;
        ctx.beginPath(); ctx.moveTo(fx - L * 0.7, fyy - L * 0.7); ctx.lineTo(fx + L * 0.7, fyy + L * 0.7); ctx.moveTo(fx + L * 0.7, fyy - L * 0.7); ctx.lineTo(fx - L * 0.7, fyy + L * 0.7); ctx.stroke();
      });
      impact(ctx, pal, fx, fyy, u, 0.5, 9 * big2);
      sparks(ctx, pal, fx, fyy, u, 0.5, 10, seed + 99, { a0: -3, a1: 0.1, s0: 70, s1: 200, life: 0.22, size: 2.4 });
    }
  }

  // ================================================================ NEW SKILLS (hero.skillId)
  var SKILL_PAL = {
    'Warrior:whirlwind': { core: '#fff6d6', mid: '#ff9a3c', outer: '#c8401c', spark: '#ffd66b' },
    'Warrior:quake':     { core: '#fff3c4', mid: '#e8b05a', outer: '#9a4b1f', spark: '#ffd98a' },
    'Mage:meteor':       { core: '#fff3c4', mid: '#ff9a3c', outer: '#ff4a1f', spark: '#ffd27a' },
    'Mage:spirits':      { core: '#efffe0', mid: '#8dff7a', outer: '#1fc48a', spark: '#c9ff9a' },
    'Archer:rain':       { core: '#ffffff', mid: '#ffcf6b', outer: '#ff7a1f', spark: '#ffe6a0' },
    'Archer:pierce':     { core: '#ffffff', mid: '#4dffd2', outer: '#1a8cff', spark: '#b8fff0' },
    'Thief:shadowstep':  { core: '#f4eaff', mid: '#a77bff', outer: '#4a1fb0', spark: '#d6bcff' },
    'Thief:kunai':       { core: '#ffffff', mid: '#ff5fa8', outer: '#ff2f6a', spark: '#ffb0d6' }
  };
  function skillPal(cls, sid) { return SKILL_PAL[cls + ':' + sid] || PAL[cls]; }
  // pose (public 9 values + extras) frozen at progress u, for effects that need a stable anchor
  function fz(cls, sid, u) { var q = sampleTrack(track(cls, 'skill', sid), u); applyAmp(q, CUR, 'skill'); q = fallbackParams(q, toHeroPose(q), CUR); if (FMX) { q.fp = FMX.cast; q.dx = q.dy = q.upDy = q.lean = q.torso = 0; q.squash = 1; } return q; }

  function skillTrack(cls, sid, R, M) {
    var w = R.wA, TAU = Math.PI * 2, k = cls + ':' + sid;
    if (k === 'Warrior:whirlwind') return [
      K(0, 'io', R),
      K(0.14, 'out', M({ dx: -1.5, upDy: 2, lean: -0.08, torso: -0.2, armF: 1.45, wA: 1.57, armB: -1.45, legF: 6, legB: -6, capeFly: -0.2, hairFly: -0.3 })),
      K(0.50, 'lin', M({ dx: 2.5, dy: -5, lean: 0.1, torso: 0.3, armF: 1.45, wA: 1.57 + TAU, armB: -1.45, legF: 7, legB: -7, capeFly: 1, hairFly: 1, mouth: 1 })),
      K(0.80, 'out', M({ dx: 3, dy: -3, lean: 0.12, torso: -0.25, armF: 1.45, wA: 1.57 + TAU * 2, armB: -1.45, legF: 7, legB: -6, capeFly: 1, hairFly: 0.8, mouth: 1 })),
      K(1, 'io', M({ wA: w + TAU * 2 }))];
    if (k === 'Warrior:quake') return [
      K(0, 'io', R),
      K(0.25, 'out', M({ dx: -1.5, dy: -3, lean: -0.1, torso: -0.12, upDy: 1, armF: 3.5, wA: 3.3, armB: 2.8, legF: 3, legB: -4, capeFly: -0.3, hairFly: -0.4 })),
      K(0.40, 'in', M({ dx: 4, lean: 0.3, torso: 0.35, upDy: 2, armF: 0.9, wA: 0.35, armB: 0.8, legF: 6.5, legB: -5, capeFly: 1, hairFly: 0.9, mouth: 1 })),
      K(0.50, 'out', M({ dx: 4, dy: -1.5, lean: 0.26, torso: 0.3, upDy: 1.5, armF: 0.9, wA: 0.4, armB: 0.8, legF: 6.5, legB: -5, capeFly: 0.6, mouth: 1 })),
      K(0.70, 'out', M({ dx: 4, lean: 0.24, torso: 0.28, upDy: 2, armF: 0.9, wA: 0.4, armB: 0.8, legF: 6.5, legB: -5, capeFly: 0.3 })),
      K(1, 'io', R)];
    if (k === 'Mage:meteor') return [
      K(0, 'io', R),
      K(0.20, 'out', M({ lean: -0.05, torso: -0.05, upDy: 0.5, armF: 2.9, wA: 3.1, armB: -1.2, legF: 2, legB: -3, hairFly: -0.4 })),
      K(0.46, 'io', M({ lean: -0.12, torso: -0.1, upDy: 1, armF: 3.0, wA: 3.14, armB: -1.4, legF: 2, legB: -3.5, hairFly: -0.2, capeFly: 0.2 })),
      K(0.56, 'out', M({ dx: 2.5, lean: 0.14, torso: 0.16, armF: 1.5, wA: 1.4, armB: -1.0, legF: 5, legB: -3, hairFly: 0.8, mouth: 1 })),
      K(0.80, 'out', M({ dx: 3, lean: 0.12, torso: 0.14, armF: 1.45, wA: 1.4, armB: -0.9, legF: 5, legB: -3, hairFly: 0.4, mouth: 1 })),
      K(1, 'io', R)];
    if (k === 'Mage:spirits') return [
      K(0, 'io', R),
      K(0.16, 'out', M({ lean: -0.06, torso: -0.05, upDy: 0.5, armF: 2.3, wA: 2.7, armB: -1.0, legF: 2, legB: -3, hairFly: -0.3 })),
      K(0.30, 'io', M({ lean: -0.04, armF: 2.5, wA: 2.8, armB: -1.8, legF: 2.5, legB: -3, hairFly: 0.2 })),
      K(0.42, 'out', M({ dx: 2, lean: 0.1, torso: 0.12, armF: 1.6, wA: 1.5, armB: -1.2, legF: 5, legB: -3, hairFly: 0.7, mouth: 1 })),
      K(0.70, 'out', M({ dx: 2.5, lean: 0.08, torso: 0.1, armF: 1.5, wA: 1.45, armB: -1.0, legF: 5, legB: -3, hairFly: 0.4, mouth: 1 })),
      K(1, 'io', R)];
    if (k === 'Archer:rain') return [
      K(0, 'io', R),
      K(0.16, 'out', M({ armF: 1.9, wA: 0.9, armB: -1.2, pull: 1, arrow: 1, lean: -0.12, torso: -0.1, head: -0.3, legF: 4, legB: -4.5 })),
      K(0.30, 'lin', M({ armF: 1.95, wA: 0.9, armB: -1.25, pull: 1, arrow: 1, lean: -0.14, torso: -0.12, head: -0.32, legF: 4, legB: -4.5 })),
      K(0.34, 'out', M({ dx: -1, armF: 1.95, wA: 0.9, armB: -1.5, pull: 0, arrow: 0, lean: -0.17, torso: -0.12, head: -0.3, legF: 4, legB: -4.5, hairFly: 0.9, capeFly: 0.7, mouth: 1 })),
      K(0.62, 'out', M({ armF: 1.9, wA: 0.9, armB: -1.0, lean: -0.14, head: -0.3, legF: 4, legB: -4.5, hairFly: 0.3, mouth: 1 })),
      K(1, 'io', R)];
    if (k === 'Archer:pierce') return [
      K(0, 'io', R),
      K(0.18, 'out', M({ armF: 1.5, wA: 0.05, armB: -1.4, pull: 1, arrow: 1, lean: -0.08, torso: -0.05, legF: 5, legB: -5, hairFly: -0.3 })),
      K(0.44, 'lin', M({ armF: 1.52, wA: 0.05, armB: -1.5, pull: 1, arrow: 1, lean: -0.12, torso: -0.08, legF: 5.5, legB: -5.5, hairFly: -0.1 })),
      K(0.48, 'out', M({ dx: -3.5, armF: 1.52, wA: 0.05, armB: -1.85, pull: 0, arrow: 0, lean: -0.05, torso: -0.05, legF: 5.5, legB: -5.5, hairFly: 1, capeFly: 1, mouth: 1 })),
      K(0.76, 'out', M({ dx: -2.5, armF: 1.5, wA: 0.05, armB: -1.4, lean: -0.02, legF: 5, legB: -5, hairFly: 0.4, mouth: 1 })),
      K(1, 'io', R)];
    if (k === 'Thief:shadowstep') return [
      K(0, 'io', R),
      K(0.14, 'out', M({ dx: -2, upDy: 3, lean: 0.15, torso: 0.2, armF: 0.4, armB: -0.6, wA: 2.4, legF: 5, legB: -4, capeFly: -0.3, hairFly: -0.3 })),
      K(0.20, 'in', M({ dx: -2, upDy: 3, lean: 0.2, torso: 0.2, armF: 0.4, armB: -0.6, wA: 2.4, legF: 5, legB: -4 })),
      K(0.34, 'out', M({ dx: 56, upDy: 2, lean: 0.32, torso: 0.3, armF: 1.6, wA: 1.5, armB: 1.4, wB: 1.4, legF: 8, legB: -6, capeFly: 1, hairFly: 1, mouth: 1, alpha: 0.8 })),
      K(0.46, 'out', M({ dx: 58, upDy: 2, lean: 0.22, torso: -0.1, armF: 1.0, wA: 0.7, armB: 1.0, wB: 0.7, legF: 7.5, legB: -5.5, capeFly: 0.8, hairFly: 0.6, mouth: 1 })),
      K(0.62, 'lin', M({ dx: 58, upDy: 2, lean: 0.15, armF: 1.0, wA: 0.8, armB: 0.9, wB: 0.9, legF: 7.5, legB: -5.5, capeFly: 0.4 })),
      K(0.68, 'lin', M({ dx: 58, upDy: 2, lean: 0.15, armF: 1.0, wA: 0.8, armB: 0.9, wB: 0.9, legF: 7.5, legB: -5.5, alpha: 0 })),
      K(0.70, 'lin', M({ dx: 0, upDy: 2, lean: 0.1, armF: 0.5, alpha: 0 })),
      K(0.86, 'out', M({ dx: 0, upDy: 1.5, lean: 0.05, alpha: 1 })),
      K(1, 'io', R)];
    if (k === 'Thief:kunai') return [
      K(0, 'io', R),
      K(0.16, 'out', M({ dx: -1.5, upDy: 2.5, lean: -0.12, torso: -0.2, armF: -0.9, wA: -2.0, armB: -1.3, wB: -2.2, legF: 5, legB: -4, capeFly: -0.3, hairFly: -0.4 })),
      K(0.30, 'out', M({ dx: 3, upDy: 2, lean: 0.2, torso: 0.3, armF: 1.6, wA: 1.5, armB: 1.3, wB: 1.45, legF: 6.5, legB: -5, capeFly: 0.9, hairFly: 0.8, mouth: 1 })),
      K(0.56, 'out', M({ dx: 3.5, upDy: 2, lean: 0.18, torso: 0.25, armF: 1.5, wA: 1.4, armB: 1.2, wB: 1.4, legF: 6.5, legB: -5, capeFly: 0.4, mouth: 1 })),
      K(1, 'io', R)];
    return null;
  }

  // ---- small shapes
  function acornShape(ctx, x, y, s, rot, a) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.globalAlpha = clamp01(a == null ? 1 : a);
    ctx.beginPath(); ctx.ellipse(0, s * 0.25, s * 0.78, s * 0.95, 0, 0, Math.PI * 2); fillInk(ctx, '#d99a48', Math.max(0.6, s * 0.12));
    ctx.beginPath(); ctx.ellipse(0, -s * 0.3, s * 0.95, s * 0.55, 0, Math.PI, Math.PI * 2); fillInk(ctx, '#7a4a24', Math.max(0.6, s * 0.12));
    ctx.beginPath(); ctx.moveTo(0, -s * 0.8); ctx.lineTo(s * 0.12, -s * 1.2); inkStyle(ctx, Math.max(0.8, s * 0.18)); ctx.stroke(); ctx.restore();
  }
  function rockShape(ctx, x, y, s, rot, a) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.globalAlpha = clamp01(a == null ? 1 : a);
    ctx.beginPath(); ctx.moveTo(-s, -0.2 * s); ctx.lineTo(-0.3 * s, -s); ctx.lineTo(0.9 * s, -0.4 * s); ctx.lineTo(0.6 * s, 0.8 * s); ctx.lineTo(-0.6 * s, 0.7 * s); ctx.closePath(); fillInk(ctx, '#9a7a58', 0.8);
    ctx.beginPath(); ctx.moveTo(-0.3 * s, -s); ctx.lineTo(0.9 * s, -0.4 * s); ctx.lineTo(0, 0); ctx.closePath(); ctx.fillStyle = '#c9a574'; ctx.fill(); ctx.restore();
  }
  function kunaiShape(ctx, x, y, rot, s, a) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.globalAlpha = clamp01(a == null ? 1 : a);
    ctx.beginPath(); ctx.moveTo(s * 1.15, 0); ctx.lineTo(0, -s * 0.34); ctx.lineTo(-s * 0.5, 0); ctx.lineTo(0, s * 0.34); ctx.closePath(); fillInk(ctx, '#eef1ff', 0.8);
    ctx.beginPath(); ctx.arc(-s * 0.78, 0, s * 0.26, 0, Math.PI * 2); inkStyle(ctx, 0.9); ctx.strokeStyle = '#ff5fa8'; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-s * 0.5, 0); ctx.lineTo(-s * 0.55, 0); ctx.stroke(); ctx.restore();
  }
  function puff(ctx, x, y, u, u0, seed, pal) {
    var k = seg(u, u0, u0 + 0.2); if (k <= 0 || k >= 1) return; var e = EASE.out(k);
    for (var i = 0; i < 7; i++) {
      var r = rng(seed * 41 + i * 7), an = -Math.PI * (0.05 + 0.9 * (i / 6)) + (r() - 0.5) * 0.4;
      ctx.globalAlpha = (1 - k) * 0.6; ctx.fillStyle = i % 2 ? '#3b1f78' : '#5a35a8';
      ctx.beginPath(); ctx.arc(x + Math.cos(an) * 16 * e, y - 6 + Math.sin(an) * 12 * e, 3 + 6 * e * (0.6 + r() * 0.6), 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    glow(ctx, function () { ring(ctx, x, y, 4 + 20 * e, 1.5, pal.mid, (1 - k) * 0.9, 0.35); for (var j = 0; j < 4; j++) star4(ctx, x + (j - 1.5) * 8 * e, y - 10 - j % 2 * 8 * e, 2.2, j + k * 6, pal.core, 1 - k); });
  }
  function groundCircle(ctx, cx, cy, r, rot, pal, a, fy) { // magic-circle telegraph on the ground
    if (a <= 0 || r <= 0) return;
    glow(ctx, function () {
      ctx.save(); ctx.translate(cx, cy); ctx.scale(1, fy); radial(ctx, 0, 0, r * 1.1, pal.outer, 0.35 * a);
      ctx.globalAlpha = a; ctx.strokeStyle = pal.mid; ctx.lineWidth = 1.6 / fy * 0.55; ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.stroke();
      ctx.strokeStyle = pal.core; ctx.lineWidth = 0.8 / fy * 0.55; ctx.beginPath(); ctx.arc(0, 0, r * 0.78, 0, 7); ctx.stroke();
      for (var t = 0; t < 8; t++) { var an = rot + t * Math.PI / 4; ctx.beginPath(); ctx.moveTo(Math.cos(an) * r * 0.78, Math.sin(an) * r * 0.78); ctx.lineTo(Math.cos(an) * r, Math.sin(an) * r); ctx.stroke(); }
      ctx.restore();
    });
  }

  // ---- Warrior: Autumn Whirlwind
  function fxWhirlwind(ctx, layer, p, pal, u, seed) {
    var fade = seg(u, 0.12, 0.2) * (1 - seg(u, 0.84, 1)), head = p.fp ? ang(p.fp.tip[0] - p.fp.hand[0], p.fp.tip[1] - p.fp.hand[1]) : p.wA, bc = W2L(bodyPoint(p, 0, CUR.mid, true)), i;
    var hnd = handPos(p, false), c = p.fp ? [p.fp.hand[0], p.fp.hand[1]] : bodyPoint(p, hnd[0], hnd[1], true), R = (p.fp ? wLen(p) : CUR.tip.Warrior) + 1;
    function hd(r, a) { return [c[0] + Math.sin(a) * r, c[1] + Math.cos(a) * r]; }
    if (fade > 0) {
      if (layer === 'front') {
        crescentAt(ctx, hd(R, head), R, head, head - 3.6, 9, pal, fade);
        crescentAt(ctx, hd(R * CUR.whirlOut, head - 0.7), R * CUR.whirlOut, head - 0.7, head - 3.3, 5, pal, fade * 0.75);
        crescentAt(ctx, hd(R * 0.62, head - 1.4), R * 0.62, head - 1.4, head - 4.4, 4, pal, fade * 0.6);
      } else {
        glow(ctx, function () {
          for (var j = 0; j < 3; j++) {
            ctx.save(); ctx.translate(bc[0], W2L([0, (-10 - j * 17) * CUR.vs + p.dy])[1]); ctx.scale(1, 0.28); ctx.globalAlpha = fade * 0.55; ctx.strokeStyle = j === 1 ? pal.core : pal.mid; ctx.lineWidth = 3;
            ctx.beginPath(); ctx.arc(0, 0, 30 + j * 4, head * 0.8 + j, head * 0.8 + j + 2.4); ctx.stroke(); ctx.restore();
          }
        });
      }
      for (i = 0; i < 10; i++) {
        var an = head * 0.8 + i * 0.63, rad = 22 + (i * 37 % 11) + 12 * seg(u, 0.14, 0.8);
        var yy = bc[1] + Math.cos(an) * rad * 0.28 + ((i % 5) - 2) * 9 - 6 * seg(u, 0.2, 0.8);
        if ((layer === 'front') !== (Math.cos(an) > 0)) continue;
        ctx.globalAlpha = fade; leafShape(ctx, bc[0] + Math.sin(an) * rad, yy, 2.3, an + 1.2, i % 2 ? '#ff9a3c' : '#7ed957'); ctx.globalAlpha = 1;
      }
    }
    var fk = seg(u, 0.78, 1);
    if (fk > 0 && fk < 1) {
      if (layer === 'back') glow(ctx, function () { ring(ctx, bc[0], -1, 12 + 40 * EASE.out(fk), 2.2 * (1 - fk) + 0.4, pal.mid, 1 - fk, 0.3); });
      else sparks(ctx, pal, bc[0], -8, u, 0.78, 8, seed, { a0: -3, a1: 0, s0: 80, s1: 200, life: 0.2, size: 2.2 });
    }
  }

  // ---- Warrior: Acorn Quake
  function fxQuake(ctx, layer, p, pal, u, seed) {
    var sx = tipPos(fz('Warrior', 'quake', 0.4), 'Warrior')[0], t = seg(u, 0.4, 1), i, fadeAll = 1 - seg(u, 0.86, 1);
    if (layer === 'front' && u < 0.42) { // charge glow on the raised blade
      var tp = W2L(tipPos(p, 'Warrior')), cg = seg(u, 0.12, 0.36);
      glow(ctx, function () { radial(ctx, tp[0], tp[1], 6 + 12 * cg, pal.mid, cg * 0.9); star4(ctx, tp[0], tp[1], 10 * cg, u * 8, pal.core, cg);
        for (var q = 0; q < 6; q++) { var an = q * 1.05 + u * 9, rr = 22 * (1 - cg) + 4; star4(ctx, tp[0] + Math.cos(an) * rr, tp[1] + Math.sin(an) * rr, 1.8, an, pal.spark, cg); } });
    }
    if (t <= 0) return;
    var e1 = EASE.out(seg(t, 0, 0.45));
    if (layer === 'back') {
      // ground cracks
      for (i = 0; i < 9; i++) {
        var r = rng(seed * 61 + i * 5), an = i / 9 * Math.PI * 2 + r() * 0.5, L = (26 + r() * 36) * EASE.out(seg(t, 0, 0.3)), px = sx, py = -1, pts = [[px, py]];
        for (var s2 = 1; s2 <= 5; s2++) { var f = s2 / 5; pts.push([sx + Math.cos(an) * L * f + (r() - 0.5) * 5, -1 + Math.sin(an) * L * f * 0.3 + (r() - 0.5) * 2]); }
        ctx.save(); ctx.globalAlpha = fadeAll; ctx.strokeStyle = '#3a2415'; ctx.lineWidth = 2.2; ctx.lineJoin = 'round'; ctx.beginPath(); pts.forEach(function (q, j) { j ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); }); ctx.stroke();
        glow(ctx, function () { ctx.globalAlpha = (1 - seg(t, 0.2, 0.8)) * fadeAll; ctx.strokeStyle = pal.mid; ctx.lineWidth = 1; ctx.beginPath(); pts.forEach(function (q, j) { j ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); }); ctx.stroke(); });
        ctx.restore();
      }
      glow(ctx, function () {
        for (var w = 0; w < 2; w++) { var kk = seg(t, w * 0.08, 0.5 + w * 0.08); if (kk > 0 && kk < 1) ring(ctx, sx, -1, 4 + (w ? 52 : 74) * EASE.out(kk), (w ? 3 : 5) * (1 - kk) + 0.5, w ? pal.core : pal.mid, 1 - kk, 0.27); }
        radial(ctx, sx, -2, 26, pal.mid, (1 - seg(t, 0, 0.4)) * 0.7);
      });
      return;
    }
    // earth spikes
    for (i = 0; i < 5; i++) {
      var st = 0.42 + i * 0.025, hh = (32 - i * 4) * EASE.out(seg(u, st, st + 0.07)) * fadeAll; if (hh <= 0.5) continue;
      var bx = sx + 6 + i * 13, bw = 5.5;
      ctx.beginPath(); ctx.moveTo(bx - bw, -1); ctx.lineTo(bx - bw * 0.2, -1 - hh); ctx.lineTo(bx + bw * 0.5, -1 - hh * 0.55); ctx.lineTo(bx + bw, -1); ctx.closePath(); fillInk(ctx, '#8d6b49', 1.1);
      ctx.beginPath(); ctx.moveTo(bx - bw * 0.2, -1 - hh); ctx.lineTo(bx + bw * 0.5, -1 - hh * 0.55); ctx.lineTo(bx + bw * 0.1, -1); ctx.lineTo(bx - bw * 0.3, -1 - hh * 0.3); ctx.closePath(); ctx.fillStyle = '#d2ab78'; ctx.fill();
      glow(ctx, function () { ctx.globalAlpha = 0.5 * fadeAll; ctx.strokeStyle = pal.mid; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(bx - bw * 0.2, -1 - hh); ctx.lineTo(bx - bw, -1); ctx.stroke(); });
    }
    // debris (rocks + acorns)
    var tau = (u - 0.4) * 0.28 * 1.5;
    for (i = 0; i < 12; i++) {
      var rg = rng(seed * 83 + i * 11), vx = (rg() - 0.35) * 190, vy = -(200 + rg() * 180), x = sx + (rg() - 0.4) * 22 + vx * tau, y = -3 + vy * tau + 0.5 * 1100 * tau * tau;
      if (y > -1) y = -1;
      if (i % 3 === 0) acornShape(ctx, x, y, 2.6 + rg() * 1.4, tau * 14 + i, fadeAll); else rockShape(ctx, x, y, 1.7 + rg() * 1.8, tau * 12 + i, fadeAll);
    }
    impact(ctx, pal, sx, -6, u, 0.40, 14);
    var dk = seg(u, 0.4, 0.85);
    if (dk > 0 && dk < 1) for (i = 0; i < 5; i++) {
      var de = EASE.out(dk), dxs = [-14, 0, 14, 30, 48][i]; ctx.globalAlpha = (1 - dk) * 0.5; ctx.fillStyle = '#e9d9bb';
      ctx.beginPath(); ctx.arc(sx + dxs + (dxs - 12) * 0.4 * de, -2 - 5 * de - i % 2 * 2, 3 + 5 * de, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1;
    }
    sparks(ctx, pal, sx, -4, u, 0.40, 12, seed, { a0: -2.9, a1: -0.2, s0: 90, s1: 260, life: 0.22, size: 2.5 });
    leaves(ctx, sx, -4, u, 0.40, 5, seed, [-2.7, -0.4]);
  }

  // ---- Mage: Acorn Meteor
  function fxMeteor(ctx, layer, p, pal, u, seed) {
    var tx = 48, ty = -2, k = seg(u, 0.2, 0.56), fy = 0.3, i;
    var impactU = 0.56, ik = seg(u, impactU, 1), fadeAll = 1 - seg(u, 0.88, 1);
    function pos(kk) { var e = EASE.in(kk); return [lerp(tx - 40, tx, e), lerp(-175, ty, e)]; }
    if (layer === 'back') {
      groundCircle(ctx, tx, -1, 12 + 22 * EASE.out(seg(u, 0.16, 0.4)), u * 3, pal, seg(u, 0.16, 0.3) * (1 - seg(u, 0.56, 0.7)) * 0.9, fy);
      if (ik > 0) { // scorch + shock ring
        ctx.save(); ctx.globalAlpha = 0.5 * fadeAll; ctx.fillStyle = '#2a1208'; ctx.beginPath(); ctx.ellipse(tx, -1, 14 + 12 * EASE.out(Math.min(1, ik * 3)), 4.5, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
        glow(ctx, function () { var kk = seg(u, impactU, 0.9); ring(ctx, tx, -1, 6 + 58 * EASE.out(kk), 5 * (1 - kk) + 0.5, pal.mid, 1 - kk, fy); ring(ctx, tx, -1, 4 + 36 * EASE.out(seg(u, impactU, 0.8)), 2.5 * (1 - kk), pal.core, 1 - kk, fy); });
      }
      return;
    }
    var tp = W2L(tipPos(p, 'Mage')), cg = seg(u, 0.08, 0.42) * (1 - seg(u, 0.5, 0.62));
    if (cg > 0) glow(ctx, function () { radial(ctx, tp[0], tp[1], 5 + 9 * cg, pal.mid, cg); star4(ctx, tp[0], tp[1], 9 * cg, u * 6, pal.core, cg); });
    if (k > 0 && k < 1) {
      var c = pos(k);
      glow(ctx, function () {
        for (i = 10; i >= 1; i--) { var tk = Math.max(0, k - i * 0.035), q = pos(tk); radial(ctx, q[0] + i * 0.5, q[1] - i * 1.2, (10 - i) * 0.9 + 3, i % 2 ? pal.outer : pal.mid, 0.4 * (1 - i / 11)); }
        radial(ctx, c[0], c[1], 20, pal.outer, 0.55); radial(ctx, c[0], c[1], 12, pal.mid, 0.9);
      });
      acornShape(ctx, c[0], c[1], 9, 0.6 + k * 9, 1);
      glow(ctx, function () { radial(ctx, c[0], c[1], 8, pal.core, 0.6); });
    }
    if (ik > 0) {
      var e = EASE.out(Math.min(1, ik * 2.5)), fa = 1 - EASE.in(ik);
      glow(ctx, function () {
        var h = 62 * e, w = 15 * (1 - ik * 0.4), gr = ctx.createLinearGradient(0, ty, 0, ty - h);
        gr.addColorStop(0, alpha(pal.core, 0.9 * fa)); gr.addColorStop(0.45, alpha(pal.mid, 0.7 * fa)); gr.addColorStop(1, alpha(pal.outer, 0));
        ctx.fillStyle = gr; ctx.beginPath(); ctx.moveTo(tx - w, ty); ctx.quadraticCurveTo(tx - w * 0.7, ty - h * 0.6, tx, ty - h); ctx.quadraticCurveTo(tx + w * 0.7, ty - h * 0.6, tx + w, ty); ctx.closePath(); ctx.fill();
        radial(ctx, tx, ty - 6, 34 * (1 - ik * 0.5), pal.core, 0.7 * fa);
      });
      impact(ctx, pal, tx, -8, u, impactU, 18, 0.5);
      sparks(ctx, pal, tx, -6, u, impactU, 16, seed, { a0: -3.0, a1: -0.15, s0: 100, s1: 300, life: 0.22, size: 2.7 });
      leaves(ctx, tx, -6, u, impactU, 5, seed, [-2.8, -0.3]);
    }
  }

  // ---- Mage: Leaf Spirit Barrage
  var SPIRIT_T = [[58, -22], [82, -50], [70, -6], [98, -32], [88, -62]];
  function fxSpirits(ctx, layer, p, pal, u, seed) {
    if (layer === 'back') return;
    var bc = W2L(bodyPoint(p, 6, CUR.orb, true)), orbitR = CUR.orbitR * EASE.out(seg(u, 0.06, 0.22)), i, N = 5;
    function orbitPos(uu, ii) { var a = ii * Math.PI * 2 / N + uu * 9; return [bc[0] + Math.cos(a) * orbitR, bc[1] + Math.sin(a) * orbitR * 0.6 - 4]; }
    function spirit(x, y, ang, a, big) {
      glow(ctx, function () { radial(ctx, x, y, 9 * big, pal.outer, 0.5 * a); radial(ctx, x, y, 5.5 * big, pal.mid, 0.9 * a); radial(ctx, x, y, 2.6 * big, pal.core, a); });
      ctx.globalAlpha = a; var fl = Math.sin(u * 60 + x) * 0.3;
      leafShape(ctx, x + Math.cos(ang + 1.6) * 3.6, y + Math.sin(ang + 1.6) * 3.6, 2.6 * big, ang + 0.6 + fl, '#7ed957');
      leafShape(ctx, x + Math.cos(ang - 1.6) * 3.6, y + Math.sin(ang - 1.6) * 3.6, 2.6 * big, ang - 0.6 - fl, '#ff9a3c'); ctx.globalAlpha = 1;
    }
    var gather = seg(u, 0.06, 0.2);
    if (gather > 0) glow(ctx, function () { ring(ctx, bc[0], bc[1] - 4, orbitR, 1, pal.mid, (1 - seg(u, 0.3, 0.6)) * 0.5, 0.6); });
    for (i = 0; i < N; i++) {
      var u0 = 0.32 + i * 0.06, dur = 0.24, k = seg(u, u0, u0 + dur), T = SPIRIT_T[i];
      if (k <= 0) { if (gather > 0) { var op = orbitPos(u, i); spirit(op[0], op[1], u * 9 + i, gather, 1); } continue; }
      var S = orbitPos(u0, i), Cx = (S[0] + T[0]) / 2 - 8, Cy = (S[1] + T[1]) / 2 + (i % 2 ? 34 : -42);
      function bez(kk) { var e = kk * kk, a = 1 - e; return [a * a * S[0] + 2 * a * e * Cx + e * e * T[0], a * a * S[1] + 2 * a * e * Cy + e * e * T[1]]; }
      if (k < 1) {
        var c = bez(k), c2 = bez(Math.min(1, k + 0.03)), ang = Math.atan2(c2[1] - c[1], c2[0] - c[0]);
        glow(ctx, function () { for (var j = 8; j >= 1; j--) { var q = bez(Math.max(0, k - j * 0.045)); radial(ctx, q[0], q[1], 4.2 - j * 0.38, j % 2 ? pal.mid : pal.spark, 0.5 * (1 - j / 9)); } });
        for (var lj = 2; lj <= 6; lj += 2) { var ql = bez(Math.max(0, k - lj * 0.07)); ctx.globalAlpha = 0.8 * (1 - lj / 7); leafShape(ctx, ql[0], ql[1] + 2, 1.7, lj * 2 + u * 10, lj % 4 ? '#ff9a3c' : '#7ed957'); ctx.globalAlpha = 1; }
        spirit(c[0], c[1], ang, 1, 1.15);
      } else {
        impact(ctx, pal, T[0], T[1], u, u0 + dur, 8);
        sparks(ctx, pal, T[0], T[1], u, u0 + dur, 5, seed + i * 3, { a0: -3.1, a1: 0.1, s0: 50, s1: 160, life: 0.2, size: 2 });
        leaves(ctx, T[0], T[1], u, u0 + dur, 2, seed + i, [-3, -0.2]);
      }
    }
  }

  // ---- Archer: Autumn Arrow Rain
  function fxRain(ctx, layer, p, pal, u, seed) {
    var fzp = fz('Archer', 'rain', 0.34), hp = handPos(fzp), B = W2L(wMuz(fzp, CUR.muz)), th = -fzp.wA + fzp.lean, dir = [Math.cos(th), Math.sin(th)];
    var tx = 60, fadeAll = 1 - seg(u, 0.88, 1), i, N = 16;
    if (layer === 'back') {
      groundCircle(ctx, tx, -2, 14 + 24 * EASE.out(seg(u, 0.3, 0.5)), u * 2.4, pal, seg(u, 0.3, 0.42) * fadeAll * (0.8 + 0.2 * Math.sin(u * 40)), 0.3);
      return;
    }
    var rel = seg(u, 0.34, 0.6);
    if (rel > 0 && rel < 1) glow(ctx, function () { ring(ctx, B[0], B[1], 3 + 12 * EASE.out(rel), 1.5, pal.core, 1 - rel); radial(ctx, B[0], B[1], 9, pal.core, (1 - rel) * 0.9); });
    var shot = seg(u, 0.34, 0.5);
    if (shot > 0 && shot < 1) { // the launch arrow
      var h = EASE.out(shot) * 190, t2 = EASE.in(shot) * 190 * 0.6;
      beam(ctx, B[0] + dir[0] * t2, B[1] + dir[1] * t2, B[0] + dir[0] * h, B[1] + dir[1] * h, 3, pal, 1 - shot * 0.5);
      glow(ctx, function () { radial(ctx, B[0] + dir[0] * h, B[1] + dir[1] * h, 7, pal.core, 1 - shot); });
    }
    for (i = 0; i < N; i++) {
      var r = rng(seed * 29 + i * 13), ux = tx + (r() - 0.5) * 62, ly = -2 - r() * 11, t0 = 0.46 + i * 0.024, fall = 0.14, k = seg(u, t0, t0 + fall);
      if (k <= 0) continue;
      var sxp = ux - 15, syp = -135 - r() * 10;
      if (k < 1) {
        var e = Math.pow(k, 1.6), x = lerp(sxp, ux, e), y = lerp(syp, ly, e), dx2 = ux - sxp, dy2 = ly - syp, L = Math.sqrt(dx2 * dx2 + dy2 * dy2);
        beam(ctx, x - dx2 / L * 34, y - dy2 / L * 34, x, y, 2.4, pal, 1);
        glow(ctx, function () { radial(ctx, x, y, 4, pal.core, 0.9); });
      } else {
        var sa = fadeAll; ctx.save(); ctx.globalAlpha = sa; ctx.translate(ux, ly); ctx.rotate(-0.25);
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -13); inkStyle(ctx, 2.2); ctx.stroke(); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -13); ctx.strokeStyle = '#f4e6c8'; ctx.lineWidth = 1; ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, -13); ctx.lineTo(-1.8, -16); ctx.moveTo(0, -13); ctx.lineTo(1.8, -16); ctx.strokeStyle = i % 2 ? '#ff9a3c' : '#7ed957'; ctx.lineWidth = 1.2; ctx.stroke(); ctx.restore();
        impact(ctx, pal, ux, ly - 2, u, t0 + fall, 5, 0.4);
        glow(ctx, function () { ring(ctx, ux, ly, 3 + 11 * EASE.out(seg(u, t0 + fall, t0 + fall + 0.2)), 1.2, pal.mid, 1 - seg(u, t0 + fall, t0 + fall + 0.2), 0.3); });
        if (i % 3 === 0) { sparks(ctx, pal, ux, ly - 2, u, t0 + fall, 3, seed + i, { a0: -2.8, a1: -0.3, s0: 40, s1: 120, life: 0.18, size: 1.8 }); leaves(ctx, ux, ly - 2, u, t0 + fall, 1, seed + i, [-2.6, -0.5]); }
      }
    }
  }

  // ---- Archer: Spirit Piercer (charged beam)
  function fxPierce(ctx, layer, p, pal, u, seed) {
    if (layer === 'back') return;
    var fzp = fz('Archer', 'pierce', 0.46), hp = handPos(fzp), B = W2L(wMuz(fzp, CUR.muz)), i;
    var ch = seg(u, 0.08, 0.44), bx = B[0], by = B[1], LEN = 130;
    if (ch > 0 && u < 0.5) {
      var orbA = (1 - seg(u, 0.44, 0.5));
      glow(ctx, function () {
        radial(ctx, bx + 3, by, 5 + 12 * ch, pal.outer, 0.6 * orbA); radial(ctx, bx + 3, by, 3 + 7 * ch, pal.mid, 0.9 * orbA); radial(ctx, bx + 3, by, 1.5 + 4 * ch, pal.core, orbA);
        for (var j = 0; j < 3; j++) { var f = ((u * 4 + j / 3) % 1); ring(ctx, bx + 3, by, 30 * (1 - f) + 3, 1.2, pal.mid, ch * f * orbA); }
        ctx.globalAlpha = ch * 0.35 * orbA; ctx.strokeStyle = pal.core; ctx.lineWidth = 0.8; ctx.setLineDash([3, 4]); ctx.beginPath(); ctx.moveTo(bx + 6, by); ctx.lineTo(bx + 6 + LEN, by); ctx.stroke(); ctx.setLineDash([]);
        for (i = 0; i < 12; i++) { var r = rng(seed * 17 + i), an = r() * 6.28 + u * 4, f2 = 1 - ((ch * 1.4 + r()) % 1), rr = 8 + 30 * f2; star4(ctx, bx + 3 + Math.cos(an) * rr, by + Math.sin(an) * rr * 0.8, 1.5 + r(), an, pal.spark, ch * orbA * (1 - f2 * 0.5)); }
      });
    }
    var e = EASE.out(seg(u, 0.48, 0.54));
    if (e > 0) {
      var wv = 11 * (1 - EASE.in(seg(u, 0.74, 0.94))) * (0.88 + 0.12 * Math.sin(u * 90)), x0 = bx + 2, x1 = x0 + LEN * e;
      if (wv > 0.3) {
        glow(ctx, function () {
          var layers = [[2.6, pal.outer, 0.3], [1.55, pal.mid, 0.85], [0.6, pal.core, 1]];
          for (var l = 0; l < layers.length; l++) { var hw = wv * layers[l][0] / 2; ctx.globalAlpha = layers[l][2]; ctx.fillStyle = layers[l][1]; ctx.beginPath(); ctx.moveTo(x0, by - hw * 0.7); ctx.lineTo(x1, by - hw); ctx.quadraticCurveTo(x1 + hw * 1.8, by, x1, by + hw); ctx.lineTo(x0, by + hw * 0.7); ctx.closePath(); ctx.fill(); }
          radial(ctx, x0, by, 18 * (1 - seg(u, 0.5, 0.8)) + 3, pal.core, 0.9 * (1 - seg(u, 0.5, 0.8)));
          for (var j = 0; j < 5; j++) { var f = ((u * 5 + j * 0.2) % 1), rx = x0 + f * LEN * e; ctx.save(); ctx.translate(rx, by); ctx.scale(0.35, 1); ctx.globalAlpha = 0.8 * (1 - seg(u, 0.74, 0.94)); ctx.strokeStyle = pal.core; ctx.lineWidth = 1.3; ctx.beginPath(); ctx.arc(0, 0, wv * 0.75 + 3 * f, 0, 7); ctx.stroke(); ctx.restore(); }
        });
      }
      var rk = seg(u, 0.48, 0.7); if (rk > 0 && rk < 1) glow(ctx, function () { ring(ctx, x0, by, 4 + 22 * EASE.out(rk), 2 * (1 - rk) + 0.4, pal.core, 1 - rk, 1); });
      if (e >= 1) {
        impact(ctx, pal, x0 + LEN, by, u, 0.54, 14);
        sparks(ctx, pal, x0 + LEN, by, u, 0.54, 14, seed, { a0: -3.4, a1: 0.3, s0: 80, s1: 260, life: 0.22, size: 2.6 });
        leaves(ctx, x0 + LEN, by, u, 0.54, 3, seed, [-3, -0.3]);
      }
    }
  }

  // ---- Thief: Shadow Step (dash / afterimages / vanish)
  function fxShadowStep(ctx, layer, p, pal, u, seed) {
    var fadeA = 1 - seg(u, 0.5, 0.7), i, tx = 58 + 26, SC = W2L([tx - 8, CUR.dashY]), sx0 = SC[0], sy0 = SC[1];
    if (layer === 'back') {
      var ds = seg(u, 0.2, 0.34) * (1 - seg(u, 0.34, 0.52));
      if (ds > 0) for (i = 0; i < 6; i++) { var rg = rng(seed * 5 + i), y = (-6 - rg() * 46) * CUR.vs, x1 = Math.max(p.dx - 6, -6);
        var yw = W2L([0, y])[1], xa = W2L([-6 - rg() * 4, 0])[0], xb = W2L([x1, 0])[0]; beam(ctx, xa, yw, xb, yw, 1.8 + rg() * 1.4, pal, ds); }
      puff(ctx, W2L([-2, -2])[0], -2, u, 0.18, seed, pal); puff(ctx, W2L([58, -2])[0], -2, u, 0.66, seed + 1, pal); puff(ctx, W2L([0, -2])[0], -2, u, 0.82, seed + 2, pal);
      return;
    }
    var st = seg(u, 0.34, 0.74);
    if (st > 0 && st < 1) {
      var big = 1 - st;
      glow(ctx, function () { radial(ctx, sx0, sy0, 22 * (1 + st), pal.mid, 0.55 * big); });
      var hk = seg(u, 0.34, 0.45); // dark/white anime flash
      if (hk > 0 && hk < 1) { ctx.globalAlpha = (1 - hk) * 0.55; ctx.fillStyle = '#12052b'; ctx.beginPath(); ctx.arc(sx0, sy0, 8 + 22 * EASE.out(hk), 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1; }
      var list = [[0.36, 2.5, 0.6, -2, 0, 17], [0.41, 0.4, 2.5, -8, 3, 17], [0.45, 2.9, 0.8, 4, -2, 19]];
      list.forEach(function (s, j) {
        var t = seg(u, s[0], s[0] + 0.15); if (t <= 0 || t >= 1) return;
        crescent(ctx, sx0 + s[4], sy0 + (CUR.slashY - CUR.dashY) + s[3], s[5], lerp(s[1], s[2], EASE.out(clamp01(t * 1.6))), lerp(s[1], s[2], EASE.io(clamp01((t - 0.15) * 1.3))), 5.5, pal, 1 - t * 0.6, 1);
      });
      var ft = seg(u, 0.4, 0.72);
      if (ft > 0 && ft < 1) {
        var L = 24 * EASE.out(Math.min(1, ft * 3)), fa = 1 - ft, fx = sx0 + 2, fy2 = sy0 - CUR.dashY * 0.07;
        glow(ctx, function () {
          ctx.lineCap = 'round'; ctx.strokeStyle = pal.core; ctx.lineWidth = 2.4; ctx.globalAlpha = fa;
          ctx.beginPath(); ctx.moveTo(fx - L, fy2 - L * 0.5); ctx.lineTo(fx + L, fy2 + L * 0.5); ctx.moveTo(fx + L, fy2 - L * 0.5); ctx.lineTo(fx - L, fy2 + L * 0.5); ctx.moveTo(fx - L * 0.2, fy2 - L); ctx.lineTo(fx + L * 0.2, fy2 + L); ctx.stroke();
          ctx.strokeStyle = pal.mid; ctx.lineWidth = 6; ctx.globalAlpha = fa * 0.3;
          ctx.beginPath(); ctx.moveTo(fx - L, fy2 - L * 0.5); ctx.lineTo(fx + L, fy2 + L * 0.5); ctx.moveTo(fx + L, fy2 - L * 0.5); ctx.lineTo(fx - L, fy2 + L * 0.5); ctx.stroke();
        });
        impact(ctx, pal, fx, fy2, u, 0.42, 11);
        sparks(ctx, pal, fx, fy2, u, 0.42, 12, seed + 7, { a0: -3, a1: 0.1, s0: 70, s1: 220, life: 0.22, size: 2.4 });
        leaves(ctx, fx, fy2, u, 0.42, 3, seed, [-3, -0.3]);
      }
    }
  }

  // ---- Thief: Whirling Kunai (7-blade fan)
  function fxKunai(ctx, layer, p, pal, u, seed) {
    if (layer === 'back') return;
    var fzp = fz('Thief', 'kunai', 0.3), hp = handPos(fzp), O = W2L(wMuz(fzp, CUR.thr)), i, N = 7, fadeAll = 1 - seg(u, 0.88, 1);
    var sw = seg(u, 0.24, 0.42);
    if (sw > 0 && sw < 1) { crescent(ctx, O[0] - 4, O[1] + 1, 15, lerp(3.0, 0.4, EASE.out(sw)), lerp(3.0, 0.4, EASE.io(clamp01((sw - 0.2) * 1.25))), 5, pal, 1 - sw * 0.5, 1);
      crescent(ctx, O[0] - 8, O[1] + 7, 12, lerp(0.2, 2.8, EASE.out(sw)), lerp(0.2, 2.8, EASE.io(clamp01((sw - 0.2) * 1.25))), 4, pal, 1 - sw * 0.6, 1); }
    for (i = 0; i < N; i++) {
      var ang = (i - 3) * 0.19, t0 = 0.28 + i * 0.01, dur = 0.34, k = seg(u, t0, t0 + dur); if (k <= 0) continue;
      var dist = 108 - Math.abs(i - 3) * 6, dx = Math.cos(ang), dy = Math.sin(ang);
      function at(kk) { var e = 1 - Math.pow(1 - kk, 2.2); return [O[0] + dx * dist * e, O[1] + dy * dist * e + 16 * e * e]; }
      if (k < 1) {
        var c = at(k), tr = at(Math.max(0, k - 0.13));
        beam(ctx, tr[0], tr[1], c[0], c[1], 2.2, pal, 1);
        glow(ctx, function () { radial(ctx, c[0], c[1], 6, pal.mid, 0.6); });
        kunaiShape(ctx, c[0], c[1], k * 38 + i, 5, 1);
      } else {
        var c3 = at(1), tilt = Math.atan2(dy + 0.3, dx) + 0.5;
        kunaiShape(ctx, c3[0], c3[1], tilt, 5, fadeAll);
        impact(ctx, pal, c3[0], c3[1], u, t0 + dur, 5);
        if (i % 2 === 0) { sparks(ctx, pal, c3[0], c3[1], u, t0 + dur, 3, seed + i, { a0: -2.9, a1: -0.2, s0: 40, s1: 120, life: 0.18, size: 1.8 }); }
        if (i === 3) leaves(ctx, c3[0], c3[1], u, t0 + dur, 2, seed, [-2.8, -0.3]);
      }
    }
  }

  var CUSTOM_FX = {
    'Warrior:whirlwind': fxWhirlwind, 'Warrior:quake': fxQuake, 'Mage:meteor': fxMeteor, 'Mage:spirits': fxSpirits,
    'Archer:rain': fxRain, 'Archer:pierce': fxPierce, 'Thief:shadowstep': fxShadowStep, 'Thief:kunai': fxKunai
  };
  function fxCustom(ctx, layer, p, pal, u, seed) { var f = CUSTOM_FX[p.cls + ':' + p.sid]; if (f) f(ctx, layer, p, pal, u, seed); }

  // ================================================================ SKILLS, BATCH 2
  SKILLS.Warrior.push(
    { id: 'uppercut', name: 'Ember Uppercut', desc: 'Crouching rising slash that launches the hero skyward with a vertical flame pillar, embers and leaves.' },
    { id: 'aegis', name: 'Acorn Aegis', desc: 'Guard stance with a golden hex shield, then a counter that bursts it into a barrier dome and shards.' });
  SKILLS.Mage.push(
    { id: 'frost', name: 'Frostleaf Bloom', desc: 'Ice crystals sprout across the ground and bloom into a frost flower, then shatter into shards and snow.' },
    { id: 'vortex', name: 'Gravity Vortex', desc: 'A dark swirling singularity drags leaves and sparks inward, then explodes outward.' });
  SKILLS.Archer.push(
    { id: 'ricochet', name: 'Maple Ricochet', desc: 'One arrow zig-zags between four marked points with a bright light trail, flashing at each bounce.' },
    { id: 'thornvines', name: 'Thornbind Trap', desc: 'Arrow into the ground; thorny vines with leaves sprout around a rune circle and bloom into pink buds.' });
  SKILLS.Thief.push(
    { id: 'smokebomb', name: 'Venom Smoke Bomb', desc: 'Lobbed bomb bursts into poison-green clouds with sparkles and bubbles; the thief fades in the smoke.' },
    { id: 'chaindash', name: 'Chain Shadow Dash', desc: 'Hops through four points with slice lines and afterimages, then a long finishing slash line.' });

  SKILL_PAL['Warrior:uppercut'] = { core: '#fffbe0', mid: '#ffb02e', outer: '#ff4a1a', spark: '#ffe27a' };
  SKILL_PAL['Warrior:aegis'] = { core: '#fffbe8', mid: '#ffd35a', outer: '#c98a1e', spark: '#fff0a8' };
  SKILL_PAL['Mage:frost'] = { core: '#ffffff', mid: '#9fe8ff', outer: '#3a8bff', spark: '#d8f6ff' };
  SKILL_PAL['Mage:vortex'] = { core: '#fbe6ff', mid: '#d05bff', outer: '#5a1fb0', spark: '#ff9be8' };
  SKILL_PAL['Archer:ricochet'] = { core: '#fbffe0', mid: '#e8ff5a', outer: '#6ac91f', spark: '#f4ffb0' };
  SKILL_PAL['Archer:thornvines'] = { core: '#f0ffe0', mid: '#7ed957', outer: '#2a8a3a', spark: '#ffe27a' };
  SKILL_PAL['Thief:smokebomb'] = { core: '#f0ffd8', mid: '#8be04a', outer: '#2f8a2a', spark: '#d4ff7a' };
  SKILL_PAL['Thief:chaindash'] = { core: '#ffffff', mid: '#ff3d6e', outer: '#5a0f3a', spark: '#ffb0c8' };

  var skillTrack1 = skillTrack;
  skillTrack = function (cls, sid, R, M) {
    var t = skillTrack1(cls, sid, R, M); if (t) return t;
    var w = R.wA, k = cls + ':' + sid;
    if (k === 'Warrior:uppercut') return [
      K(0, 'io', R),
      K(0.18, 'out', M({ dx: -1.5, upDy: 3.5, lean: 0.15, torso: 0.18, armF: -0.6, wA: -0.5, armB: -0.9, legF: 6, legB: -6, capeFly: -0.3, hairFly: -0.3 })),
      K(0.36, 'in', M({ dx: 4, dy: -6, upDy: 0, lean: -0.12, torso: -0.2, armF: 3.0, wA: 3.1, armB: 2.2, legF: 3, legB: -2, capeFly: 1, hairFly: 1, mouth: 1 })),
      K(0.54, 'out', M({ dx: 5, dy: -17, upDy: 0, lean: -0.1, torso: -0.15, armF: 3.2, wA: 3.2, armB: 2.6, legF: 1, legB: -1.5, capeFly: 0.9, hairFly: 1, mouth: 1 })),
      K(0.78, 'in', M({ dx: 4, dy: 0, upDy: 2.5, lean: 0.08, torso: 0.1, armF: 2.4, wA: 2.8, armB: 1.2, legF: 5, legB: -5, capeFly: 0.2 })),
      K(1, 'io', R)];
    if (k === 'Warrior:aegis') return [
      K(0, 'io', R),
      K(0.14, 'out', M({ dx: -1, lean: -0.1, upDy: 2.5, torso: -0.1, armF: 1.45, wA: 3.14, armB: 1.0, legF: 5, legB: -5, capeFly: -0.2 })),
      K(0.40, 'lin', M({ dx: -1.5, lean: -0.14, upDy: 2.8, torso: -0.12, armF: 1.5, wA: 3.1, armB: 1.05, legF: 5.5, legB: -5.5 })),
      K(0.46, 'out', M({ dx: 4, lean: 0.22, torso: 0.3, upDy: 1, armF: 1.7, wA: 1.55, armB: 0.7, legF: 7, legB: -5, capeFly: 1, hairFly: 1, mouth: 1 })),
      K(0.72, 'out', M({ dx: 4, lean: 0.18, torso: 0.24, upDy: 1.5, armF: 1.6, wA: 1.5, armB: 0.8, legF: 6.5, legB: -5, capeFly: 0.4, mouth: 1 })),
      K(1, 'io', R)];
    if (k === 'Mage:frost') return [
      K(0, 'io', R),
      K(0.24, 'out', M({ lean: -0.08, torso: -0.06, upDy: 0.5, armF: 2.6, wA: 3.05, armB: -1.0, legF: 2, legB: -3, hairFly: -0.3 })),
      K(0.40, 'in', M({ dx: 2, lean: 0.16, torso: 0.22, upDy: 2.5, armF: 1.1, wA: 0.45, armB: -1.2, legF: 5, legB: -3, hairFly: 0.7, mouth: 1 })),
      K(0.68, 'out', M({ dx: 2.5, lean: 0.14, torso: 0.2, upDy: 2.5, armF: 1.1, wA: 0.5, armB: -1.0, legF: 5, legB: -3, hairFly: 0.3, mouth: 1 })),
      K(1, 'io', R)];
    if (k === 'Mage:vortex') return [
      K(0, 'io', R),
      K(0.18, 'out', M({ lean: -0.06, torso: -0.04, upDy: 0.5, armF: 2.0, wA: 2.4, armB: -0.8, legF: 2, legB: -3, hairFly: -0.3 })),
      K(0.36, 'out', M({ dx: 1.5, lean: 0.1, torso: 0.12, upDy: 1, armF: 1.55, wA: 1.5, armB: 1.2, legF: 5, legB: -3, hairFly: 0.7, mouth: 1 })),
      K(0.60, 'lin', M({ dx: 1.5, lean: 0.1, torso: 0.12, upDy: 1.2, armF: 1.55, wA: 1.5, armB: 1.25, legF: 5.5, legB: -3, hairFly: 0.9, capeFly: 0.5, mouth: 1 })),
      K(0.68, 'out', M({ dx: -2, lean: -0.1, torso: -0.1, armF: 1.95, wA: 2.0, armB: 0.2, legF: 4, legB: -4, hairFly: 1, capeFly: 1, mouth: 1 })),
      K(0.86, 'out', M({ dx: -1, lean: -0.04, armF: 1.2, wA: 1.8, armB: -0.2, legF: 3, legB: -3, hairFly: 0.4 })),
      K(1, 'io', R)];
    if (k === 'Archer:ricochet') return [
      K(0, 'io', R),
      K(0.12, 'out', M({ armF: 1.45, wA: 0.3, armB: -0.9, arrow: 1, lean: -0.04, legF: 3.5, legB: -3.5 })),
      K(0.30, 'io', M({ armF: 1.55, wA: 0.35, armB: -1.45, pull: 1, arrow: 1, lean: -0.1, torso: -0.05, legF: 4.5, legB: -4.5, hairFly: -0.2 })),
      K(0.34, 'out', M({ dx: -1.5, armF: 1.55, wA: 0.35, armB: -1.8, pull: 0, arrow: 0, lean: -0.04, legF: 4.5, legB: -4.5, hairFly: 0.8, capeFly: 0.6, mouth: 1 })),
      K(0.62, 'out', M({ dx: -0.5, armF: 1.5, wA: 0.3, armB: -1.2, legF: 4, legB: -4, hairFly: 0.3 })),
      K(1, 'io', R)];
    if (k === 'Archer:thornvines') return [
      K(0, 'io', R),
      K(0.14, 'out', M({ upDy: 3, lean: 0.1, torso: 0.1, armF: 1.0, wA: -0.7, armB: -0.9, pull: 1, arrow: 1, legF: 5, legB: -5, hairFly: -0.2 })),
      K(0.28, 'lin', M({ upDy: 3.2, lean: 0.12, torso: 0.12, armF: 1.0, wA: -0.7, armB: -1.0, pull: 1, arrow: 1, legF: 5, legB: -5 })),
      K(0.32, 'out', M({ dx: -1, upDy: 3, lean: 0.12, torso: 0.1, armF: 1.0, wA: -0.7, armB: -1.35, pull: 0, arrow: 0, legF: 5, legB: -5, hairFly: 0.8, mouth: 1 })),
      K(0.62, 'out', M({ dx: -0.5, upDy: 2.5, lean: 0.1, armF: 1.0, wA: -0.7, armB: -1.0, legF: 5, legB: -5, hairFly: 0.3, mouth: 1 })),
      K(1, 'io', R)];
    if (k === 'Thief:smokebomb') return [
      K(0, 'io', R),
      K(0.14, 'out', M({ dx: -1.5, upDy: 2, lean: -0.1, torso: -0.2, armF: -1.0, wA: -2.0, armB: -0.9, legF: 5, legB: -4, hairFly: -0.3 })),
      K(0.28, 'out', M({ dx: 1.5, upDy: 2, lean: 0.14, torso: 0.22, armF: 1.1, wA: 1.2, armB: -0.6, legF: 6, legB: -4.5, hairFly: 0.7, mouth: 1 })),
      K(0.42, 'out', M({ dx: -3, upDy: 3, lean: 0.05, armF: 0.6, wA: 1.0, armB: -0.6, legF: 5, legB: -4, capeFly: 0.5 })),
      K(0.50, 'out', M({ dx: -3, upDy: 3.5, lean: 0.08, armF: 0.6, wA: 2.0, armB: -0.6, legF: 5, legB: -4, alpha: 0.45 })),
      K(0.80, 'lin', M({ dx: -3, upDy: 3.5, lean: 0.08, armF: 0.6, wA: 2.0, armB: -0.6, legF: 5, legB: -4, alpha: 0.45 })),
      K(0.94, 'out', M({ dx: -1, upDy: 2, alpha: 1 })),
      K(1, 'io', R)];
    if (k === 'Thief:chaindash') return [
      K(0, 'io', R),
      K(0.12, 'out', M({ dx: -2, upDy: 3, lean: 0.15, torso: 0.2, armF: 0.4, armB: -0.6, wA: 2.4, legF: 5, legB: -4, capeFly: -0.3 })),
      K(0.20, 'in', M({ dx: -2, upDy: 3, lean: 0.2, torso: 0.2, armF: 0.4, armB: -0.6, wA: 2.4, legF: 5, legB: -4 })),
      K(0.26, 'out', M({ dx: 28, dy: -10, upDy: 1, lean: 0.3, torso: 0.3, armF: 1.6, wA: 1.5, armB: 1.4, wB: 1.4, legF: 7, legB: -6, capeFly: 1, hairFly: 1, mouth: 1, alpha: 0.85 })),
      K(0.36, 'out', M({ dx: 62, dy: 0, upDy: 2, lean: 0.25, torso: -0.2, armF: 0.7, wA: 0.6, armB: 1.5, wB: 1.5, legF: 7, legB: -6, capeFly: 1, hairFly: 1, mouth: 1, alpha: 0.85 })),
      K(0.46, 'out', M({ dx: 30, dy: -22, upDy: 0, lean: -0.1, torso: -0.3, armF: 1.7, wA: 1.7, armB: 0.4, wB: 0.5, legF: 3, legB: -3, capeFly: 0.8, hairFly: 0.8, mouth: 1, alpha: 0.85 })),
      K(0.56, 'out', M({ dx: 80, dy: -4, upDy: 2, lean: 0.3, torso: 0.3, armF: 1.0, wA: 0.8, armB: 1.2, wB: 0.9, legF: 8, legB: -6, capeFly: 1, hairFly: 1, mouth: 1, alpha: 0.9 })),
      K(0.68, 'out', M({ dx: 80, dy: 0, upDy: 2, lean: 0.15, armF: 0.9, wA: 0.7, armB: 1.0, wB: 0.8, legF: 7.5, legB: -5.5, capeFly: 0.4 })),
      K(0.72, 'lin', M({ dx: 80, dy: 0, upDy: 2, lean: 0.15, armF: 0.9, wA: 0.7, armB: 1.0, wB: 0.8, legF: 7.5, legB: -5.5, alpha: 0 })),
      K(0.74, 'lin', M({ dx: 0, upDy: 2, lean: 0.1, armF: 0.5, alpha: 0 })),
      K(0.88, 'out', M({ dx: 0, upDy: 1.5, lean: 0.05, alpha: 1 })),
      K(1, 'io', R)];
    return null;
  };

  // ---- shared bits
  function flame(ctx, x, y0, H, wB, ph, col, a) {
    ctx.globalAlpha = clamp01(a); ctx.fillStyle = col; ctx.beginPath(); var N = 14, i, t, w;
    for (i = 0; i <= N; i++) { t = i / N; w = wB * Math.pow(1 - t, 0.9) * (1 + 0.22 * Math.sin(t * 10 + ph)); var px = x - w + Math.sin(t * 6 + ph * 1.3) * 2 * t, py = y0 - H * t; if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); }
    for (i = N; i >= 0; i--) { t = i / N; w = wB * Math.pow(1 - t, 0.9) * (1 + 0.22 * Math.sin(t * 10 + ph)); ctx.lineTo(x + w + Math.sin(t * 6 + ph * 1.3) * 2 * t, y0 - H * t); }
    ctx.closePath(); ctx.fill();
  }
  function hexPath(ctx, cx, cy, rx, ry) {
    ctx.beginPath(); ctx.moveTo(cx, cy - ry); ctx.lineTo(cx + rx, cy - ry / 2); ctx.lineTo(cx + rx, cy + ry / 2); ctx.lineTo(cx, cy + ry); ctx.lineTo(cx - rx, cy + ry / 2); ctx.lineTo(cx - rx, cy - ry / 2); ctx.closePath();
  }
  function shardShape(ctx, x, y, s, rot, col, a) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.globalAlpha = clamp01(a); ctx.fillStyle = col; ctx.strokeStyle = INK; ctx.lineWidth = 0.6;
    ctx.beginPath(); ctx.moveTo(0, -s); ctx.lineTo(s * 0.55, s * 0.5); ctx.lineTo(-s * 0.45, s * 0.7); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
  }

  // ---- Warrior: Ember Uppercut
  function fxUppercut(ctx, layer, p, pal, u, seed) {
    var cx = 26, fadeAll = 1 - seg(u, 0.74, 1), i, e = EASE.out(seg(u, 0.36, 0.5));
    if (layer === 'back') {
      var rk = seg(u, 0.36, 0.8);
      if (rk > 0 && rk < 1) glow(ctx, function () { ring(ctx, cx, -1, 6 + 36 * EASE.out(rk), 4 * (1 - rk) + 0.5, pal.mid, 1 - rk, 0.28); radial(ctx, cx, -2, 24, pal.mid, (1 - rk) * 0.8); });
      return;
    }
    var sh = p.fp ? wPivot(p) : [CUR.shF[0] + p.dx, CUR.shF[1] + p.dy];
    var head = lerp(-0.4, 3.1, EASE.out(seg(u, 0.2, 0.4))), tail = lerp(-0.4, 3.1, EASE.io(seg(u, 0.26, 0.66)));
    if (head - tail > 0.02 && u > 0.2) crescentAt(ctx, [sh[0] + Math.sin(head) * CUR.slashR, sh[1] + 2 + Math.cos(head) * CUR.slashR], CUR.slashR, head, tail, 10, pal, 1 - seg(u, 0.64, 0.9));
    if (e > 0) {
      var H = 84 * e * (0.92 + 0.08 * Math.sin(u * 70)), ph = u * 40;
      glow(ctx, function () {
        flame(ctx, cx, -1, H, 10, ph, pal.outer, 0.5 * fadeAll); flame(ctx, cx, -1, H * 0.92, 7, ph + 1, pal.mid, 0.85 * fadeAll); flame(ctx, cx, -1, H * 0.75, 3.6, ph + 2, pal.core, fadeAll);
        radial(ctx, cx, -3, 18, pal.core, 0.7 * fadeAll);
        for (i = 0; i < 16; i++) { var r = rng(seed * 19 + i), f = ((u - 0.36) * 1.6 + r()) % 1; star4(ctx, cx + (r() - 0.5) * 20 + Math.sin(f * 7 + i) * 4, -4 - 95 * f, 1.4 + r() * 1.4, f * 5, i % 3 ? pal.spark : pal.core, (1 - f) * fadeAll); }
      });
      for (i = 0; i < 6; i++) { var f2 = ((u - 0.36) * 1.3 + i / 6) % 1, an = u * 14 + i * 1.05; ctx.globalAlpha = (1 - f2) * fadeAll; leafShape(ctx, cx + Math.cos(an) * 13, -6 - f2 * 72, 2.3, an, i % 2 ? '#ff9a3c' : '#7ed957'); ctx.globalAlpha = 1; }
      impact(ctx, pal, cx, -8, u, 0.36, 13);
    }
  }

  // ---- Warrior: Acorn Aegis
  function fxAegis(ctx, layer, p, pal, u, seed) {
    var S = W2L([CUR.shield[0] + p.dx * 0.3, CUR.shield[1]]), g = EASE.out(seg(u, 0.1, 0.26)), i, bk = seg(u, 0.46, 1), fadeAll = 1 - seg(u, 0.86, 1);
    if (layer === 'back') {
      if (bk > 0 && bk < 1) glow(ctx, function () { ring(ctx, S[0] - 4, -1, 6 + 52 * EASE.out(bk), 4 * (1 - bk) + 0.5, pal.mid, 1 - bk, 0.28); radial(ctx, S[0], -2, 30, pal.mid, (1 - bk) * 0.6); });
      return;
    }
    if (u < 0.46 && g > 0) {
      var pulse = 1 + 0.04 * Math.sin(u * 60), rx = 12 * g * pulse, ry = 28 * g * pulse, a = g * (1 - seg(u, 0.44, 0.46));
      glow(ctx, function () { radial(ctx, S[0], S[1], 30 * g, pal.mid, 0.4 * a); });
      ctx.save(); ctx.globalAlpha = a * 0.45; hexPath(ctx, S[0], S[1], rx, ry); ctx.fillStyle = pal.mid; ctx.fill(); ctx.restore();
      glow(ctx, function () {
        ctx.globalAlpha = a; ctx.strokeStyle = pal.core; ctx.lineWidth = 1.8; hexPath(ctx, S[0], S[1], rx, ry); ctx.stroke();
        ctx.strokeStyle = pal.mid; ctx.lineWidth = 0.9; hexPath(ctx, S[0], S[1], rx * 0.62, ry * 0.62); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(S[0], S[1] - ry); ctx.lineTo(S[0], S[1] + ry); ctx.moveTo(S[0] - rx, S[1] - ry / 2); ctx.lineTo(S[0] + rx, S[1] + ry / 2); ctx.moveTo(S[0] + rx, S[1] - ry / 2); ctx.lineTo(S[0] - rx, S[1] + ry / 2); ctx.globalAlpha = a * 0.5; ctx.stroke();
      });
      acornShape(ctx, S[0], S[1] + 1, 5 * g, 0, a);
    }
    if (bk > 0) {
      var e = EASE.out(Math.min(1, bk * 1.6)), fa = (1 - EASE.in(bk)) * fadeAll;
      glow(ctx, function () {
        radial(ctx, S[0], S[1], 18 + 30 * e, pal.core, (1 - seg(u, 0.46, 0.62)) * 0.8);
        for (var w = 0; w < 3; w++) { ctx.globalAlpha = fa * (1 - w * 0.25); ctx.strokeStyle = [pal.core, pal.mid, pal.outer][w]; ctx.lineWidth = [2.2, 5, 9][w] * (1 - bk * 0.6) * (w === 2 ? 0.7 : 1); ctx.beginPath(); ctx.arc(S[0] - 4, S[1], 8 + 42 * e, -1.35, 1.35); ctx.stroke(); }
        burst(ctx, S[0], S[1], 8 + 14 * e, 8, 0.2, pal.core, (1 - bk) * (1 - seg(u, 0.46, 0.7)));
      });
      for (i = 0; i < 9; i++) { var an = -1.5 + i * 0.36 + (i % 2) * 0.1, d = (10 + 52 * e) * (0.7 + (i % 3) * 0.2); shardShape(ctx, S[0] + Math.cos(an) * d, S[1] + Math.sin(an) * d * 1.05, 3.6, an + bk * 8, i % 2 ? pal.mid : pal.core, fa); }
      acornShape(ctx, S[0] + 6 * e, S[1] - 6 * e, 4 + 3 * e, bk * 4, fa * 0.7 * (1 - seg(u, 0.5, 0.75)));
      sparks(ctx, pal, S[0] + 4, S[1], u, 0.46, 12, seed, { a0: -2.2, a1: 2.2, s0: 90, s1: 250, life: 0.2, size: 2.4 });
      leaves(ctx, S[0] + 4, S[1], u, 0.46, 4, seed, [-2.3, 0.4]);
    }
  }

  // ---- Mage: Frostleaf Bloom
  function fxFrost(ctx, layer, p, pal, u, seed) {
    var HS = [20, 30, 24, 40, 28, 34, 18], WS = [4, 5, 4, 6, 5, 5, 3.5], i, shatter = seg(u, 0.64, 1), alive = 1 - seg(u, 0.64, 0.66), fadeAll = 1 - seg(u, 0.9, 1);
    if (layer === 'back') {
      var fk = seg(u, 0.24, 0.5);
      if (fk > 0) groundCircle(ctx, 62, -1, 10 + 34 * EASE.out(fk), u * 2, pal, fk * (1 - seg(u, 0.7, 1)), 0.3);
      glow(ctx, function () { ctx.save(); ctx.globalAlpha = fk * 0.4 * fadeAll; ctx.fillStyle = pal.core; ctx.beginPath(); ctx.ellipse(54, -1, 46 * EASE.out(fk), 4, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore(); });
      return;
    }
    var tip = W2L(tipPos(p, 'Mage')), cg = seg(u, 0.1, 0.4) * (1 - seg(u, 0.4, 0.55));
    if (cg > 0) glow(ctx, function () { radial(ctx, tip[0], tip[1], 5 + 9 * cg, pal.mid, cg); star4(ctx, tip[0], tip[1], 9 * cg, u * 5, pal.core, cg); });
    // snow
    glow(ctx, function () { for (i = 0; i < 16; i++) { var r = rng(seed * 11 + i), f = ((u * 1.4 + r()) % 1); star4(ctx, 10 + r() * 100 + Math.sin(f * 9 + i) * 3, -70 + f * 70, 1.1 + r() * 1.2, f * 6, pal.core, seg(u, 0.24, 0.4) * fadeAll * 0.9); } });
    // crystals
    if (alive > 0.5) for (i = 0; i < 7; i++) {
      var s0 = 0.28 + i * 0.025, g = EASE.out(seg(u, s0, s0 + 0.1)); if (g <= 0) continue;
      var x = 30 + i * 9 + (i % 2) * 2, h = HS[i] * g, w = WS[i] * (0.4 + 0.6 * g);
      ctx.save(); ctx.translate(x, -1); ctx.rotate((i - 3) * 0.07);
      ctx.beginPath(); ctx.moveTo(-w, 0); ctx.lineTo(-w * 0.6, -h * 0.78); ctx.lineTo(0, -h); ctx.lineTo(w * 0.6, -h * 0.78); ctx.lineTo(w, 0); ctx.closePath(); fillInk(ctx, '#bdeeff', 1);
      ctx.beginPath(); ctx.moveTo(0, -h); ctx.lineTo(w * 0.6, -h * 0.78); ctx.lineTo(w, 0); ctx.lineTo(w * 0.1, 0); ctx.closePath(); ctx.fillStyle = '#7fc8ff'; ctx.fill();
      ctx.beginPath(); ctx.moveTo(-w * 0.3, -h * 0.2); ctx.lineTo(-w * 0.1, -h * 0.7); ctx.strokeStyle = '#fff'; ctx.lineWidth = 0.9; ctx.stroke(); ctx.restore();
      glow(ctx, function () { radial(ctx, x, -1 - h * 0.5, h * 0.7, pal.mid, 0.25 * g); });
    }
    // frost flower
    var op = EASE.out(seg(u, 0.42, 0.58)), fl = op * alive;
    if (fl > 0.02) {
      var FC = W2L([64, -22]), fx0 = FC[0], fy0 = FC[1], glw = 7 + 8 * op;
      glow(ctx, function () { radial(ctx, fx0, fy0, 22 * op, pal.core, 0.5 * fl); });
      for (i = 0; i < 7; i++) {
        var an = -Math.PI + (i + 0.5) * Math.PI / 7 + (i === 0 || i === 6 ? 0 : 0), L = (10 + (i % 2) * 5) * op;
        ctx.save(); ctx.translate(fx0, fy0); ctx.rotate(an); ctx.beginPath(); ctx.moveTo(1, 0); ctx.quadraticCurveTo(L * 0.55, -L * 0.34, L, 0); ctx.quadraticCurveTo(L * 0.55, L * 0.34, 1, 0); ctx.closePath(); fillInk(ctx, i % 2 ? '#d4f6ff' : '#9fe8ff', 0.9);
        ctx.beginPath(); ctx.moveTo(2, 0); ctx.lineTo(L * 0.85, 0); ctx.strokeStyle = '#fff'; ctx.lineWidth = 0.7; ctx.stroke(); ctx.restore();
      }
      ctx.beginPath(); ctx.arc(fx0, fy0, 2.6 * op, 0, Math.PI * 2); fillInk(ctx, '#ffffff', 0.9);
      glow(ctx, function () { star4(ctx, fx0, fy0, glw * op, u * 3, pal.core, fl); });
    }
    if (shatter > 0) {
      var e = EASE.out(shatter), fa = (1 - shatter) * fadeAll;
      for (i = 0; i < 20; i++) {
        var r2 = rng(seed * 37 + i), bx = 28 + r2() * 56, by = -4 - r2() * 28, ang = -Math.PI * (0.1 + 0.8 * r2()) + (r2() - 0.5), sp = 30 + r2() * 70 + (bx - 28) * 0.2;
        shardShape(ctx, bx + Math.cos(ang) * sp * e * 0.6 + (bx - 62) * 0.3 * e, by + Math.sin(ang) * sp * e * 0.6 + 40 * e * e, 2.4 + r2() * 2.6, r2() * 6 + e * 9, i % 3 ? '#bdeeff' : '#ffffff', fa);
      }
      var SHC = W2L([62, -22]);
      glow(ctx, function () { radial(ctx, SHC[0], SHC[1], 20 + 26 * e, pal.core, (1 - shatter) * 0.55); ring(ctx, SHC[0], SHC[1], 6 + 40 * e, 2 * (1 - shatter) + 0.4, pal.core, 1 - shatter, 0.7); });
      sparks(ctx, pal, SHC[0], SHC[1], u, 0.64, 10, seed, { a0: -3.1, a1: 0.1, s0: 60, s1: 200, life: 0.2, size: 2.2 });
    }
  }

  // ---- Mage: Gravity Vortex
  function fxVortex(ctx, layer, p, pal, u, seed) {
    var V = W2L([58 + p.dx * 0.3, -34]), g = EASE.out(seg(u, 0.14, 0.46)), ex = seg(u, 0.64, 0.98), i, pre = 1 - seg(u, 0.64, 0.68);
    if (layer === 'back') {
      if (g > 0) glow(ctx, function () { radial(ctx, V[0], V[1], 34 * g * (1 + ex), pal.outer, 0.45 * (1 - ex)); });
      return;
    }
    var tip = W2L(tipPos(p, 'Mage')), cg = seg(u, 0.1, 0.36) * (1 - seg(u, 0.36, 0.5));
    if (cg > 0) glow(ctx, function () { radial(ctx, tip[0], tip[1], 6 + 8 * cg, pal.mid, cg); });
    if (g > 0 && pre > 0) {
      glow(ctx, function () {
        for (var a = 0; a < 3; a++) { ctx.globalAlpha = 0.7 * pre; ctx.strokeStyle = a ? pal.mid : pal.core; ctx.lineWidth = 2.2; ctx.beginPath();
          for (var s = 0; s <= 1.001; s += 0.05) { var rr = 3 + 28 * s * g, an = a * 2.094 - s * 5 + u * 16, px = V[0] + Math.cos(an) * rr, py = V[1] + Math.sin(an) * rr * 0.85; if (s) ctx.lineTo(px, py); else ctx.moveTo(px, py); }
          ctx.stroke(); }
        ctx.save(); ctx.translate(V[0], V[1]); ctx.rotate(-0.45); ctx.scale(1, 0.34); ctx.globalAlpha = pre; ctx.strokeStyle = pal.core; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, 0, 15 * g, 0, 7); ctx.stroke();
        ctx.strokeStyle = pal.mid; ctx.lineWidth = 6; ctx.globalAlpha = 0.45 * pre; ctx.beginPath(); ctx.arc(0, 0, 15 * g, 0, 7); ctx.stroke(); ctx.restore();
        for (var j = 0; j < 3; j++) { var f = (u * 3 + j / 3) % 1; ring(ctx, V[0], V[1], 44 * (1 - f) + 6, 1.2, pal.mid, g * f * 0.8 * pre, 0.85); }
      });
      ctx.globalAlpha = pre; ctx.beginPath(); ctx.arc(V[0], V[1], 6.2 * g * (1 + 0.06 * Math.sin(u * 50)), 0, Math.PI * 2); ctx.fillStyle = '#0a0214'; ctx.fill(); ctx.strokeStyle = pal.mid; ctx.lineWidth = 1.2; ctx.stroke(); ctx.globalAlpha = 1;
      for (i = 0; i < 14; i++) {
        var r = rng(seed * 23 + i), ph = 1 - ((u * 2.1 + i / 14 + r() * 0.1) % 1), rad = (6 + 44 * ph) * g, an2 = i * 0.9 + ph * 5 + u * 6, lx = V[0] + Math.cos(an2) * rad, ly = V[1] + Math.sin(an2) * rad * 0.85;
        if (i % 3 === 0) { glow(ctx, function () { star4(ctx, lx, ly, 1.6 + ph * 1.2, an2, pal.spark, pre * Math.min(1, ph * 3)); }); }
        else { ctx.globalAlpha = pre * Math.min(1, ph * 3); leafShape(ctx, lx, ly, 1.3 + ph * 1.2, an2 + 1.4, i % 2 ? '#ff9a3c' : '#7ed957'); ctx.globalAlpha = 1; }
      }
    }
    if (ex > 0) {
      var e = EASE.out(ex), fa = 1 - ex;
      glow(ctx, function () { radial(ctx, V[0], V[1], 18 + 36 * e, pal.core, 0.9 * (1 - seg(u, 0.64, 0.8))); ring(ctx, V[0], V[1], 6 + 54 * e, 5 * fa + 0.5, pal.mid, fa, 0.85); ring(ctx, V[0], V[1], 4 + 34 * e, 2 * fa, pal.core, fa, 0.85); burst(ctx, V[0], V[1], 10 + 22 * e, 8, 0.1, pal.mid, fa * 0.9); });
      for (i = 0; i < 12; i++) { var an3 = i / 12 * 6.283 + 0.3, d = (8 + 46 * e) * (0.75 + (i % 3) * 0.15); ctx.globalAlpha = fa; leafShape(ctx, V[0] + Math.cos(an3) * d, V[1] + Math.sin(an3) * d * 0.85, 2.2, an3 + e * 6, i % 2 ? '#ff9a3c' : '#7ed957'); ctx.globalAlpha = 1; }
      sparks(ctx, pal, V[0], V[1], u, 0.64, 12, seed, { a0: -3.1, a1: 3.1, s0: 60, s1: 200, life: 0.2, size: 2.2 });
    }
  }

  // ---- Archer: Maple Ricochet
  function fxRicochet(ctx, layer, p, pal, u, seed) {
    if (layer === 'back') return;
    var fzp = fz('Archer', 'ricochet', 0.34), hp = handPos(fzp), B = W2L(wMuz(fzp, CUR.muz)), i;
    var pts = [[B[0], B[1]], [B[0] + 56, -4], [B[0] + 26, -52], [B[0] + 90, -34], [B[0] + 62, -6]], cum = [0], total = 0;
    for (i = 1; i < pts.length; i++) { total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); cum.push(total); }
    function at(s) { s = Math.max(0, Math.min(total, s)); for (var k = 1; k < pts.length; k++) if (s <= cum[k] + 1e-6) { var f = (s - cum[k - 1]) / (cum[k] - cum[k - 1] || 1); return [lerp(pts[k - 1][0], pts[k][0], f), lerp(pts[k - 1][1], pts[k][1], f), Math.atan2(pts[k][1] - pts[k - 1][1], pts[k][0] - pts[k - 1][0])]; } return [pts[4][0], pts[4][1], 0]; }
    var t0 = 0.38, t1 = 0.80, prog = seg(u, t0, t1), sh = total * prog, LT = 70, st = prog < 1 ? Math.max(0, sh - LT) : lerp(Math.max(0, total - LT), total, seg(u, 0.8, 0.96));
    var rel = seg(u, 0.34, 0.6); if (rel > 0 && rel < 1) glow(ctx, function () { ring(ctx, B[0], B[1], 3 + 11 * EASE.out(rel), 1.5, pal.core, 1 - rel); radial(ctx, B[0], B[1], 8, pal.core, 1 - rel); });
    for (i = 1; i < pts.length; i++) { // target marks
      var tu = t0 + (t1 - t0) * cum[i] / total, ma = seg(u, 0.28, 0.4) * (1 - seg(u, tu, tu + 0.12));
      if (ma > 0) glow(ctx, function () { ring(ctx, pts[i][0], pts[i][1], 6 + 2 * Math.sin(u * 40 + i), 1.2, pal.mid, ma, 1); ctx.globalAlpha = ma * 0.8; ctx.strokeStyle = pal.core; ctx.lineWidth = 0.8; ctx.beginPath(); ctx.moveTo(pts[i][0] - 9, pts[i][1]); ctx.lineTo(pts[i][0] + 9, pts[i][1]); ctx.moveTo(pts[i][0], pts[i][1] - 9); ctx.lineTo(pts[i][0], pts[i][1] + 9); ctx.stroke(); });
    }
    if (prog > 0 && st < total) {
      var fadeT = 1 - seg(u, 0.86, 1);
      glow(ctx, function () {
        var layers = [[7, pal.outer, 0.3], [4, pal.mid, 0.8], [1.5, pal.core, 1]];
        for (var l = 0; l < layers.length; l++) { ctx.globalAlpha = layers[l][2] * fadeT; ctx.strokeStyle = layers[l][1]; ctx.lineWidth = layers[l][0]; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.beginPath();
          for (var s = st; s <= sh + 0.001 || (s - st < 1 && sh <= st); s += 2.5) { var q = at(s); if (s === st) ctx.moveTo(q[0], q[1]); else ctx.lineTo(q[0], q[1]); if (s > sh) break; }
          var qh = at(sh); ctx.lineTo(qh[0], qh[1]); ctx.stroke(); }
      });
      if (prog < 1) { var hq = at(sh); glow(ctx, function () { radial(ctx, hq[0], hq[1], 7, pal.core, 1); star4(ctx, hq[0], hq[1], 6, hq[2] + 0.8, pal.core, 1); }); }
    }
    for (i = 1; i < pts.length; i++) {
      var bu = t0 + (t1 - t0) * cum[i] / total;
      impact(ctx, pal, pts[i][0], pts[i][1], u, bu, 7);
      if (u > bu) { sparks(ctx, pal, pts[i][0], pts[i][1], u, bu, 5, seed + i * 9, { a0: -3.1, a1: 0.1, s0: 50, s1: 160, life: 0.18, size: 1.9 }); if (i % 2) leaves(ctx, pts[i][0], pts[i][1], u, bu, 1, seed + i, [-2.8, -0.3]); }
    }
  }

  // ---- Archer: Thornbind Trap
  function vineGeom(i, g, tx) {
    var pts = [], N = 20, bx = tx + (i - 2.5) * 8.5, H = 30 + (i * 13 % 17) + (i % 2) * 8, ph = i * 1.7, k, last = Math.max(1, Math.ceil(N * g));
    for (k = 0; k <= last; k++) { var t = Math.min(g, k / N); pts.push([bx + Math.sin(t * 6 + ph) * (4 + 3 * t) + (i - 2.5) * 2 * t, -2 - H * t, t]); }
    return pts;
  }
  function fxThorns(ctx, layer, p, pal, u, seed) {
    var tx = 58, i, fadeAll = 1 - seg(u, 0.88, 1), fzp = fz('Archer', 'thornvines', 0.3), hp = handPos(fzp), B = W2L(wMuz(fzp, CUR.muz));
    if (layer === 'back') groundCircle(ctx, tx, -1, 12 + 24 * EASE.out(seg(u, 0.3, 0.5)), -u * 2, pal, seg(u, 0.3, 0.42) * fadeAll, 0.3);
    if (layer === 'front') {
      var sh = seg(u, 0.32, 0.4);
      if (sh > 0 && sh < 1) beam(ctx, lerp(B[0], tx - 4, EASE.in(Math.max(0, sh - 0.4))), lerp(B[1], -2, EASE.in(Math.max(0, sh - 0.4))), lerp(B[0], tx - 4, sh), lerp(B[1], -2, sh), 2.6, pal, 1);
      impact(ctx, pal, tx - 4, -4, u, 0.40, 9, 0.5);
    }
    for (i = 0; i < 6; i++) {
      if ((i % 2 === 0) !== (layer === 'back')) continue;
      var g = EASE.out(seg(u, 0.4 + i * 0.03, 0.66 + i * 0.03)) * (1 - EASE.in(seg(u, 0.86, 1))); if (g <= 0.02) continue;
      var pts = vineGeom(i, g, tx), k;
      ctx.save(); ctx.globalAlpha = 1; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath(); pts.forEach(function (q, j) { j ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); }); ctx.strokeStyle = INK; ctx.lineWidth = 4.6; ctx.stroke();
      ctx.strokeStyle = '#3f9a3a'; ctx.lineWidth = 3; ctx.stroke(); ctx.strokeStyle = '#8ee26a'; ctx.lineWidth = 1; ctx.stroke();
      for (k = 2; k < pts.length - 1; k += 3) { // thorns
        var q = pts[k], q2 = pts[k + 1], an = Math.atan2(q2[1] - q[1], q2[0] - q[0]) + (k % 2 ? 1.2 : -1.2);
        ctx.beginPath(); ctx.moveTo(q[0] - Math.cos(an + 1.57) * 1.3, q[1] - Math.sin(an + 1.57) * 1.3); ctx.lineTo(q[0] + Math.cos(an) * 4, q[1] + Math.sin(an) * 4); ctx.lineTo(q[0] + Math.cos(an + 1.57) * 1.3, q[1] + Math.sin(an + 1.57) * 1.3); ctx.closePath(); fillInk(ctx, '#f1e9c4', 0.6);
      }
      [6, 13].forEach(function (kk, jj) { if (kk < pts.length) leafShape(ctx, pts[kk][0] + (jj ? 3 : -3), pts[kk][1], 2.6, jj ? 1 : -1, '#7ed957'); });
      var tip = pts[pts.length - 1];
      if (g > 0.85) { var bud = seg(g, 0.85, 1); for (k = 0; k < 5; k++) { var a5 = k * 1.2566 + i; ctx.beginPath(); ctx.ellipse(tip[0] + Math.cos(a5) * 2.6 * bud, tip[1] - 2 + Math.sin(a5) * 2.6 * bud, 2 * bud, 1.3 * bud, a5, 0, Math.PI * 2); fillInk(ctx, '#ff8fc0', 0.6); } ctx.beginPath(); ctx.arc(tip[0], tip[1] - 2, 1.3 * bud, 0, Math.PI * 2); ctx.fillStyle = '#ffe27a'; ctx.fill(); }
      ctx.restore();
    }
    if (layer === 'front') glow(ctx, function () { for (var j = 0; j < 12; j++) { var r = rng(seed * 13 + j), f = ((u - 0.45) * 1.5 + r()) % 1; star4(ctx, tx + (r() - 0.5) * 50, -6 - 60 * f, 1.3 + r() * 1.2, f * 5, j % 2 ? pal.spark : pal.core, seg(u, 0.45, 0.55) * (1 - f) * fadeAll); } });
  }

  // ---- Thief: Venom Smoke Bomb
  function fxSmoke(ctx, layer, p, pal, u, seed) {
    var fzp = fz('Thief', 'smokebomb', 0.28), hp = handPos(fzp), O = W2L(wMuz(fzp, CUR.thr - 1)), T = [46, -4], i, N = 16, fadeAll = 1 - seg(u, 0.82, 1);
    if (layer === 'front') {
      var k = seg(u, 0.26, 0.40);
      if (k > 0 && k < 1) { var bx = lerp(O[0], T[0], k), by = lerp(O[1], T[1], k) - 26 * Math.sin(Math.PI * k);
        glow(ctx, function () { for (var j = 5; j >= 1; j--) { var kk = Math.max(0, k - j * 0.04); radial(ctx, lerp(O[0], T[0], kk), lerp(O[1], T[1], kk) - 26 * Math.sin(Math.PI * kk), 3.4 - j * 0.4, pal.mid, 0.4); } });
        ctx.beginPath(); ctx.arc(bx, by, 3.2, 0, Math.PI * 2); fillInk(ctx, '#2a2438', 0.9); glow(ctx, function () { star4(ctx, bx + 1.5, by - 4, 3.4, u * 30, '#ffd66b', 1); }); }
      var bk = seg(u, 0.40, 0.56);
      if (bk > 0 && bk < 1) glow(ctx, function () { radial(ctx, T[0], T[1] - 8, 20 + 30 * bk, pal.core, (1 - bk) * 0.9); burst(ctx, T[0], T[1] - 8, 6 + 24 * EASE.out(bk), 8, 0.3, pal.mid, 1 - bk); ring(ctx, T[0], -2, 6 + 50 * EASE.out(bk), 2.5 * (1 - bk) + 0.4, pal.mid, 1 - bk, 0.3); });
    }
    for (i = 0; i < N; i++) {
      if ((i % 2 === 0) !== (layer === 'back')) continue;
      var r = rng(seed * 47 + i), st = 0.40 + r() * 0.06, g = EASE.out(seg(u, st, st + 0.3)); if (g <= 0) continue;
      var R = (9 + r() * 11) * g, x = T[0] + (r() - 0.5) * 66 * Math.min(1, g * 1.4) - 2, y = T[1] - 4 - r() * 12 - 12 * g * (0.5 + r()), a = 0.8 * fadeAll;
      var gr = ctx.createRadialGradient(x - R * 0.2, y - R * 0.25, 0, x, y, R);
      gr.addColorStop(0, 'rgba(176,246,120,' + a + ')'); gr.addColorStop(0.65, 'rgba(84,184,56,' + a * 0.9 + ')'); gr.addColorStop(1, 'rgba(46,128,44,' + a * 0.8 + ')');
      ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = a * 0.55; ctx.strokeStyle = '#1f5a22'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(x, y, R, 0.4, 3.0); ctx.stroke(); ctx.globalAlpha = 1;
    }
    if (layer === 'front' && u > 0.42) glow(ctx, function () {
      for (var j = 0; j < 14; j++) { var r2 = rng(seed * 59 + j), f = ((u - 0.42) * 1.5 + r2()) % 1, x2 = T[0] + (r2() - 0.5) * 60, y2 = -6 - 56 * f; star4(ctx, x2, y2, 1.4 + r2() * 1.6, f * 6, j % 2 ? pal.spark : pal.core, (1 - f) * fadeAll); }
      for (var b = 0; b < 6; b++) { var r3 = rng(seed * 71 + b), f3 = ((u - 0.42) * 1.2 + r3()) % 1; ring(ctx, T[0] + (r3() - 0.5) * 50, -8 - 50 * f3, 1.4 + r3() * 1.8, 0.8, pal.mid, (1 - f3) * fadeAll, 1); }
    });
  }

  // ---- Thief: Chain Shadow Dash
  var CHAIN_C = [[0, 0, 0.20], [28, -10, 0.26], [62, 0, 0.36], [30, -22, 0.46], [80, -4, 0.56]];
  function fxChain(ctx, layer, p, pal, u, seed) {
    var i, FL = 0.56, dc = W2L([0, CUR.dashY])[1];
    if (layer === 'back') {
      var vk = seg(u, 0.5, 0.56) * (1 - seg(u, 0.56, 0.7));
      if (vk > 0) { ctx.save(); var vg = ctx.createRadialGradient(50, -40, 20, 50, -40, WK > 1 ? 90 : 150); vg.addColorStop(0, 'rgba(10,2,32,' + 0.38 * vk + ')'); vg.addColorStop(1, 'rgba(10,2,32,0)'); ctx.fillStyle = vg; ctx.fillRect(-105, -195, 310, 310); ctx.restore(); }
      puff(ctx, W2L([-2, -2])[0], -2, u, 0.18, seed, pal); puff(ctx, W2L([80, -2])[0], -2, u, 0.7, seed + 1, pal); puff(ctx, W2L([0, -2])[0], -2, u, 0.84, seed + 2, pal);
      return;
    }
    for (i = 1; i < CHAIN_C.length; i++) {
      var a = CHAIN_C[i - 1], b = CHAIN_C[i], t = seg(u, b[2] - 0.07, b[2] + 0.02) * (1 - seg(u, b[2] + 0.02, b[2] + 0.2));
      if (t > 0) beam(ctx, a[0] + 8, dc + a[1], b[0] + 14, dc + b[1], 3.4, pal, t);
      var sx = b[0] + 14, sy = dc + b[1], k = seg(u, b[2], b[2] + 0.2);
      if (k > 0 && k < 1) { var L = 12 * EASE.out(Math.min(1, k * 3)); glow(ctx, function () { ctx.lineCap = 'round'; ctx.globalAlpha = 1 - k; ctx.strokeStyle = pal.core; ctx.lineWidth = 1.8; ctx.beginPath(); ctx.moveTo(sx - L, sy - L * 0.6); ctx.lineTo(sx + L, sy + L * 0.6); ctx.moveTo(sx + L, sy - L * 0.6); ctx.lineTo(sx - L, sy + L * 0.6); ctx.stroke(); }); impact(ctx, pal, sx, sy, u, b[2], 6); }
    }
    var fk = seg(u, FL - 0.02, FL + 0.03), hold = 1 - seg(u, FL + 0.04, 0.74);
    if (fk > 0 && hold > 0) {
      var x0 = -6, y0 = -86, x1 = x0 + 134 * EASE.out(fk), y1 = y0 + (WK === 1 ? 92 : 85) * EASE.out(fk), w = 7 * hold;
      glow(ctx, function () {
        var layers = [[3.2, pal.outer, 0.4], [1.7, pal.mid, 0.9], [0.55, pal.core, 1]];
        for (var l = 0; l < layers.length; l++) { var hw = w * layers[l][0] / 2, dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy), nx = -dy / L, ny = dx / L; ctx.globalAlpha = layers[l][2] * hold; ctx.fillStyle = layers[l][1];
          ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo((x0 + x1) / 2 + nx * hw, (y0 + y1) / 2 + ny * hw); ctx.lineTo(x1, y1); ctx.lineTo((x0 + x1) / 2 - nx * hw, (y0 + y1) / 2 - ny * hw); ctx.closePath(); ctx.fill(); }
        radial(ctx, x1, y1, 14, pal.core, hold * 0.8);
      });
      for (i = 0; i < 4; i++) { var f = 0.2 + i * 0.22; if (EASE.out(fk) > f) { var bx = x0 + (x1 - x0) * f / EASE.out(fk), by = y0 + (y1 - y0) * f / EASE.out(fk); impact(ctx, pal, bx, by, u, FL + 0.03 * i, 7); } }
      sparks(ctx, pal, 118, -6, u, FL + 0.03, 10, seed, { a0: -3.1, a1: 0.1, s0: 70, s1: 220, life: 0.22, size: 2.3 });
    }
  }
  CUSTOM_FX['Warrior:uppercut'] = fxUppercut; CUSTOM_FX['Warrior:aegis'] = fxAegis; CUSTOM_FX['Mage:frost'] = fxFrost; CUSTOM_FX['Mage:vortex'] = fxVortex;
  CUSTOM_FX['Archer:ricochet'] = fxRicochet; CUSTOM_FX['Archer:thornvines'] = fxThorns; CUSTOM_FX['Thief:smokebomb'] = fxSmoke; CUSTOM_FX['Thief:chaindash'] = fxChain;

  // skill cut-in banner (screen space; not mirrored by facing)
  function drawCutIn(ctx, hero, cls, u, s, palIn) {
    if (u < 0 || u > 1) return;
    var pal = palIn || PAL[cls], name = hero.skillName || SKILL_NAMES[cls], inE = EASE.out(seg(u, 0, 0.25)), a = inE * (1 - seg(u, 0.78, 1));
    var cs = hero.cutScale > 0 ? hero.cutScale : 1, fs = Math.max(9, 8 * s) * cs, h = fs * 1.55;
    ctx.save();
    ctx.font = '700 ' + fs + 'px Fredoka, "Fredoka One", "Trebuchet MS", sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    var tw = ctx.measureText(name).width, w = tw + fs * 1.8, sk = h * 0.3;
    var cx = hero.x + lerp(-26 * s * cs, 0, inE), cy = hero.feetY - ((hero.cutY || 90) + 7 * (cs - 1)) * s;
    ctx.globalAlpha = a;
    ctx.beginPath(); ctx.moveTo(cx - w / 2 + sk, cy - h / 2); ctx.lineTo(cx + w / 2 + sk, cy - h / 2); ctx.lineTo(cx + w / 2 - sk, cy + h / 2); ctx.lineTo(cx - w / 2 - sk, cy + h / 2); ctx.closePath();
    var gr = ctx.createLinearGradient(cx - w / 2, 0, cx + w / 2, 0); gr.addColorStop(0, '#1b1030'); gr.addColorStop(1, '#3a1f5e');
    ctx.fillStyle = gr; ctx.fill(); ctx.strokeStyle = pal.mid; ctx.lineWidth = Math.max(1.5, s * 0.8); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx - w / 2 - sk, cy + h / 2); ctx.lineTo(cx + w / 2 - sk, cy + h / 2); ctx.strokeStyle = pal.core; ctx.lineWidth = Math.max(1, s * 0.6); ctx.stroke();
    ctx.lineJoin = 'round'; ctx.strokeStyle = INK; ctx.lineWidth = fs * 0.28; ctx.strokeText(name, cx, cy + fs * 0.05);
    ctx.fillStyle = '#fff'; ctx.fillText(name, cx, cy + fs * 0.05);
    ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = a * 0.6;
    star4(ctx, cx + w / 2 + sk + fs * 0.3, cy - h / 2, fs * 0.8, u * 4, pal.core, a);
    ctx.restore();
  }

  // ---------------------------------------------------------------- BUILT-IN CHIBI BODY
  function drawLeg(ctx, hipx, off, color, boot) {
    ctx.beginPath(); ctx.moveTo(hipx, -15); ctx.lineTo(hipx + off, -3.5); inkStyle(ctx, 5.6); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(hipx, -15); ctx.lineTo(hipx + off, -3.5); ctx.strokeStyle = color; ctx.lineWidth = 3.8; ctx.stroke();
    ctx.beginPath(); ctx.ellipse(hipx + off + 1.4, -2.5, 4.3, 2.5, 0, 0, Math.PI * 2); fillInk(ctx, boot, 1.2);
  }
  function drawArm(ctx, sh, a, sleeve, skin) {
    var hx = sh[0] + ARM * Math.sin(a), hy = sh[1] + ARM * Math.cos(a);
    ctx.beginPath(); ctx.moveTo(sh[0], sh[1]); ctx.lineTo(hx, hy); inkStyle(ctx, 5.6); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(sh[0], sh[1]); ctx.lineTo(hx, hy); ctx.strokeStyle = sleeve; ctx.lineWidth = 3.8; ctx.stroke();
    ctx.beginPath(); ctx.arc(hx, hy, 2.4, 0, Math.PI * 2); fillInk(ctx, skin, 1.1);
    return [hx, hy];
  }
  // ---- built-in body: original weapon variants by tier (only when hero.weapon is set). Hand-local frame, +y along the weapon.
  function godStaff(ctx, W, ts) {   // tier 5 Mage (built-in body): long black shaft, gold bands and claw cradle, big glowing red orb (original design)
    var pulse = 0.75 + 0.25 * Math.sin(ts * 4), GOLD = '#f2c14e', GOLDD = '#b8862a', Oc = 30, i;
    ctx.beginPath(); ctx.rect(-1.3, -10, 2.6, Oc + 3); fillInk(ctx, '#1c1620', 1);
    for (i = 0; i < 3; i++) { ctx.beginPath(); ctx.rect(-1.9, 2 + i * 8, 3.8, 1.8); fillInk(ctx, GOLD, 0.8); }
    glow(ctx, function () { radial(ctx, 0, Oc, 16, '#e8203c', 0.55 * pulse); radial(ctx, 0, Oc, 8, '#ff6070', 0.5 * pulse); });
    for (i = -1; i <= 1; i += 2) { ctx.beginPath(); ctx.moveTo(i * 1.4, Oc - 7); ctx.quadraticCurveTo(i * 8, Oc - 5, i * 6.5, Oc + 4); ctx.quadraticCurveTo(i * 5.5, Oc + 1, i * 4.2, Oc - 1); ctx.closePath(); fillInk(ctx, GOLD, 0.9); }
    ctx.beginPath(); ctx.arc(0, Oc, 5, 0, 6.3); fillInk(ctx, '#c8142f', 1.1);
    ctx.beginPath(); ctx.arc(-1.6, Oc - 1.8, 1.5, 0, 6.3); ctx.fillStyle = '#ff8a98'; ctx.fill();
    ctx.beginPath(); ctx.moveTo(-3.4, Oc - 9); ctx.lineTo(3.4, Oc - 9); ctx.lineTo(2.2, Oc - 5); ctx.lineTo(-2.2, Oc - 5); ctx.closePath(); fillInk(ctx, GOLDD, 0.9);
  }
  function godBow(ctx, W, ts) {   // tier 5 Archer (built-in body): white-and-gold heavenly bow with wing-like limbs and a glowing string (original design)
    var pulse = 0.75 + 0.25 * Math.sin(ts * 4), GOLD = '#f0c15a', i;
    glow(ctx, function () { radial(ctx, 2, 0, 17, '#ffe9a8', 0.35 * pulse); });
    for (i = -1; i <= 1; i += 2) {   // limbs: white body, gold edge, swept wing feather
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(8, i * 7, 1, i * 17); inkStyle(ctx, 4.4); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(8, i * 7, 1, i * 17); ctx.strokeStyle = '#fbf8ee'; ctx.lineWidth = 2.8; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(8, i * 7, 1, i * 17); ctx.strokeStyle = GOLD; ctx.lineWidth = 0.8; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(1, i * 15); ctx.quadraticCurveTo(-5, i * 17, -7, i * 21); ctx.quadraticCurveTo(-2, i * 18.5, 1.6, i * 17.5); ctx.closePath(); fillInk(ctx, GOLD, 0.7);
    }
    ctx.beginPath(); ctx.moveTo(1, -17); ctx.lineTo(1, 17); glow(ctx, function () { ctx.strokeStyle = '#fffbe8'; ctx.lineWidth = 1; ctx.globalAlpha = 0.9; ctx.stroke(); });
    ctx.beginPath(); ctx.rect(-1.6, -3.2, 3.6, 6.4); fillInk(ctx, GOLD, 0.9);
    ctx.beginPath(); ctx.arc(0.2, 0, 1.3, 0, 6.3); fillInk(ctx, '#fff6d0', 0.6);
  }
  function godDagger(ctx, W, ts) {   // tier 5 Thief (built-in body): black dagger with a red glowing edge; drawn once per hand (original design)
    var pulse = 0.75 + 0.25 * Math.sin(ts * 5);
    glow(ctx, function () { ctx.globalAlpha = 0.55 * pulse; ctx.fillStyle = '#ff2b4d'; ctx.beginPath(); ctx.moveTo(-3.4, 2.5); ctx.quadraticCurveTo(-4.6, 10, 2.6, 17); ctx.quadraticCurveTo(4.6, 9, 3.4, 2.5); ctx.fill(); });
    ctx.beginPath(); ctx.rect(-1, -4, 2, 6); fillInk(ctx, '#17121c', 1);
    ctx.beginPath(); ctx.rect(-3.2, 1.6, 6.4, 1.8); fillInk(ctx, '#c9a24a', 0.9);
    ctx.beginPath(); ctx.moveTo(-2, 3.4); ctx.quadraticCurveTo(-2.8, 10, 1.6, 15.5); ctx.quadraticCurveTo(2.8, 9, 2, 3.4); ctx.closePath(); fillInk(ctx, '#221a2a', 1);
    ctx.beginPath(); ctx.moveTo(-0.4, 4.5); ctx.lineTo(0.9, 13.5); ctx.strokeStyle = '#ff5d75'; ctx.lineWidth = 0.8; ctx.stroke();
  }
  function godScythe(ctx, W, ts) {   // tier 5: tall dark shaft, big crimson crescent blade sweeping forward (original design)
    var pulse = 0.75 + 0.25 * Math.sin(ts * 4), T = W.target || GOD_PAL;
    ctx.beginPath(); ctx.rect(-1.3, -9, 2.6, 40); fillInk(ctx, '#2a1620', 1);
    ctx.beginPath(); ctx.rect(-1.8, -3, 3.6, 1.8); fillInk(ctx, '#d6a94a', 0.8);
    ctx.beginPath(); ctx.rect(-1.8, 7, 3.6, 1.8); fillInk(ctx, '#d6a94a', 0.8);
    glow(ctx, function () { radial(ctx, 11, 25, 18, T.mid, 0.5 * pulse); });
    ctx.beginPath(); ctx.moveTo(-1.4, 29); ctx.bezierCurveTo(7, 33, 20, 30, 26, 13); ctx.bezierCurveTo(21, 21, 10, 23, 1.4, 22); ctx.closePath(); fillInk(ctx, T.mid, 1.2);
    ctx.beginPath(); ctx.moveTo(1.4, 22.6); ctx.bezierCurveTo(10, 23.6, 21, 21.6, 25.2, 14.6); ctx.strokeStyle = T.outer; ctx.lineWidth = 1.6; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-0.6, 29.4); ctx.bezierCurveTo(7, 32.6, 19, 29.6, 24.8, 14.4); ctx.strokeStyle = T.core; ctx.lineWidth = 0.8; ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 25.5, 2.1, 0, Math.PI * 2); fillInk(ctx, T.spark, 0.8);
    glow(ctx, function () { radial(ctx, 0, 25.5, 6, T.core, 0.7 * pulse); });
  }
  function weaponVariant(ctx, cls, W, ts) {   // tier 2..4: tinted blade / orb / limbs, bigger guards, gems, extra glow
    var lv = W.tier, T = W.target, P = PAL[cls], col = T ? T.mid : P.mid, hi = T ? T.core : P.core, sp = T ? T.spark : P.spark, pulse = 0.75 + 0.25 * Math.sin(ts * 5), i;
    if (cls === 'Warrior') {
      ctx.save(); ctx.globalAlpha = 0.22 + 0.12 * lv; ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(-2.3, 4); ctx.quadraticCurveTo(-4, 13, 0, 28); ctx.quadraticCurveTo(4, 13, 2.3, 4); ctx.closePath(); ctx.fill(); ctx.restore();
      ctx.beginPath(); ctx.rect(-3.8 - lv * 0.6, 2, 7.6 + lv * 1.2, 2); fillInk(ctx, '#ffcf4a', 1);
      if (lv >= 3) { ctx.beginPath(); ctx.arc(0, 3, 1.5, 0, 6.3); fillInk(ctx, col, 0.7); glow(ctx, function () { radial(ctx, 0, 15, 10, col, 0.3 * pulse); }); }
      if (lv >= 4) { for (i = -1; i <= 1; i += 2) { ctx.beginPath(); ctx.moveTo(i * 5.6, 3); ctx.lineTo(i * 9.5, -1.5); ctx.lineTo(i * 3.4, 2); ctx.closePath(); fillInk(ctx, '#ffcf4a', 0.8); }
        ctx.beginPath(); ctx.moveTo(0, 6); ctx.lineTo(0, 25); ctx.strokeStyle = hi; ctx.lineWidth = 1; ctx.stroke(); }
    } else if (cls === 'Mage') {
      ctx.save(); ctx.globalAlpha = 0.8; ctx.fillStyle = col; ctx.beginPath(); ctx.arc(0, 26, 3.4, 0, 6.3); ctx.fill(); ctx.restore();
      ctx.beginPath(); ctx.arc(-0.9, 25.3, 1, 0, 6.3); ctx.fillStyle = '#fff'; ctx.fill();
      if (lv >= 3) { ctx.save(); ctx.globalAlpha = 0.85; ctx.strokeStyle = col; ctx.lineWidth = 0.9; ctx.beginPath(); ctx.arc(0, 26, 5.8, 0, 6.3); ctx.stroke(); ctx.restore(); glow(ctx, function () { radial(ctx, 0, 26, 11, col, 0.35 * pulse); }); }
      if (lv >= 4) { for (i = 0; i < 2; i++) { var a = ts * 3 + i * Math.PI; star4(ctx, Math.cos(a) * 8, 26 + Math.sin(a) * 2.6, 2, a, sp, 1); }
        ctx.strokeStyle = '#d6a94a'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(-3, 22); ctx.lineTo(-4.6, 28.5); ctx.moveTo(3, 22); ctx.lineTo(4.6, 28.5); ctx.stroke(); }
    } else if (cls === 'Thief') {
      ctx.save(); ctx.globalAlpha = 0.2 + 0.12 * lv; ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(-1.9, 3.4); ctx.quadraticCurveTo(-2.6, 9, 1.4, 13); ctx.quadraticCurveTo(2.6, 8, 1.9, 3.4); ctx.closePath(); ctx.fill(); ctx.restore();
      if (lv >= 3) { ctx.beginPath(); ctx.arc(0, 2.6, 1.2, 0, 6.3); fillInk(ctx, col, 0.6); glow(ctx, function () { radial(ctx, 0, 9, 8, col, 0.32 * pulse); }); }
      if (lv >= 4) { ctx.save(); ctx.translate(3.4, 2); ctx.rotate(-0.35); ctx.scale(0.7, 0.7); ctx.beginPath(); ctx.moveTo(-1.9, 3.4); ctx.quadraticCurveTo(-2.6, 9, 1.4, 13); ctx.quadraticCurveTo(2.6, 8, 1.9, 3.4); ctx.closePath(); fillInk(ctx, hi, 1); ctx.restore(); }
    } else if (cls === 'Archer') {
      ctx.beginPath(); ctx.moveTo(0, -12); ctx.quadraticCurveTo(7, 0, 0, 12); ctx.save(); ctx.globalAlpha = 0.45 + 0.1 * lv; ctx.strokeStyle = col; ctx.lineWidth = 1.2; ctx.stroke(); ctx.restore();
      if (lv >= 3) { for (i = -1; i <= 1; i += 2) { ctx.beginPath(); ctx.arc(0, i * 12, 1.5, 0, 6.3); fillInk(ctx, col, 0.6); } glow(ctx, function () { radial(ctx, 3, 0, 9, col, 0.25 * pulse); }); }
      if (lv >= 4) { for (i = -1; i <= 1; i += 2) leafShape(ctx, -1.5, i * 14.5, 2.2, i * 0.6, sp); glow(ctx, function () { ctx.globalAlpha = 0.5 * pulse; ctx.strokeStyle = hi; ctx.lineWidth = 0.7; ctx.beginPath(); ctx.moveTo(0, -12); ctx.lineTo(0, 12); ctx.stroke(); }); }
    }
  }
  function drawWeapon(ctx, cls, h, wA, p, which, ts) {
    ctx.save(); ctx.translate(h[0], h[1]); ctx.rotate(-wA);
    if (p.W && p.W.tier === 5) {
      var gk0 = p.W.gkind || 'scythe';
      if (gk0 === 'staff') godStaff(ctx, p.W, ts); else if (gk0 === 'bow') godBow(ctx, p.W, ts); else if (gk0 === 'daggers') godDagger(ctx, p.W, ts); else godScythe(ctx, p.W, ts);
      ctx.restore(); return;
    }
    if (cls === 'Warrior') { // leaf-bladed sword
      glow(ctx, function () { ctx.globalAlpha = 0.28; ctx.fillStyle = '#5dffb0'; ctx.beginPath(); ctx.moveTo(-4, 3); ctx.quadraticCurveTo(-7.5, 13, 0, 30); ctx.quadraticCurveTo(7.5, 13, 4, 3); ctx.fill(); });
      ctx.beginPath(); ctx.rect(-1.1, -4.5, 2.2, 7); fillInk(ctx, '#7a4a24', 1);
      ctx.beginPath(); ctx.rect(-3.8, 2, 7.6, 2); fillInk(ctx, '#ffcf4a', 1);
      ctx.beginPath(); ctx.moveTo(-2.3, 4); ctx.quadraticCurveTo(-4, 13, 0, 28); ctx.quadraticCurveTo(4, 13, 2.3, 4); ctx.closePath(); fillInk(ctx, '#78f0b4', 1.1);
      ctx.beginPath(); ctx.moveTo(0, 5); ctx.lineTo(0, 23); ctx.strokeStyle = '#eafff3'; ctx.lineWidth = 0.9; ctx.stroke();
    } else if (cls === 'Mage') { // acorn-capped staff
      ctx.beginPath(); ctx.rect(-1, -10, 2, 33); fillInk(ctx, '#8a5a2c', 1);
      var pulse = 0.75 + 0.25 * Math.sin(ts * 5);
      glow(ctx, function () { radial(ctx, 0, 26, 8, '#c6a0ff', 0.55 * pulse); });
      ctx.beginPath(); ctx.arc(0, 26, 3.4, 0, Math.PI * 2); fillInk(ctx, '#d3b3ff', 1.1);
      ctx.beginPath(); ctx.arc(-0.9, 25.3, 1, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
      ctx.beginPath(); ctx.ellipse(0, 22.6, 3.8, 1.9, 0, 0, Math.PI * 2); fillInk(ctx, '#7a4a24', 1);
    } else if (cls === 'Thief') { // curved dagger
      ctx.beginPath(); ctx.rect(-1, -3.5, 2, 5.5); fillInk(ctx, '#3a2a4a', 1);
      ctx.beginPath(); ctx.rect(-2.8, 1.8, 5.6, 1.6); fillInk(ctx, '#ff9fd0', 1);
      glow(ctx, function () { ctx.globalAlpha = 0.3; ctx.fillStyle = '#ff7ac0'; ctx.beginPath(); ctx.moveTo(-3, 3); ctx.quadraticCurveTo(-4, 9, 2.4, 15); ctx.quadraticCurveTo(4, 8, 3, 3); ctx.fill(); });
      ctx.beginPath(); ctx.moveTo(-1.9, 3.4); ctx.quadraticCurveTo(-2.6, 9, 1.4, 13); ctx.quadraticCurveTo(2.6, 8, 1.9, 3.4); ctx.closePath(); fillInk(ctx, '#f2f4ff', 1);
    } else if (cls === 'Archer') { // leaf bow
      var pu = 0, pv = 0, bh = handPos(p, true);
      // back-hand position expressed in the bow frame
      var dx = bh[0] - h[0], dy = bh[1] - h[1], c = Math.cos(wA), s = Math.sin(wA);
      pu = dx * c - dy * s; pv = dx * s + dy * c;
      var pulled = p.pull > 0.02;
      ctx.beginPath(); ctx.moveTo(0, -12); ctx.quadraticCurveTo(7, 0, 0, 12); inkStyle(ctx, 3.8); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, -12); ctx.quadraticCurveTo(7, 0, 0, 12); ctx.strokeStyle = '#d99a52'; ctx.lineWidth = 2.2; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, -12); ctx.quadraticCurveTo(7, 0, 0, 12); ctx.strokeStyle = '#7ed957'; ctx.lineWidth = 0.7; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, -12); if (pulled) ctx.lineTo(lerp(0, pu, p.pull), lerp(0, pv, p.pull)); ctx.lineTo(0, 12);
      ctx.strokeStyle = '#fff6e0'; ctx.lineWidth = 0.7; ctx.stroke();
      if (p.arrow > 0.5) {
        var tx = 9, ty = 0, ax = tx - pu, ay = ty - pv, al = Math.sqrt(ax * ax + ay * ay) || 1; ax /= al; ay /= al;
        var tailX = tx - ax * 22, tailY = ty - ay * 22;
        ctx.beginPath(); ctx.moveTo(tailX, tailY); ctx.lineTo(tx, ty); inkStyle(ctx, 2.6); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(tailX, tailY); ctx.lineTo(tx, ty); ctx.strokeStyle = '#f4e6c8'; ctx.lineWidth = 1.2; ctx.stroke();
        ctx.beginPath(); ctx.moveTo(tx + ax * 3, ty + ay * 3); ctx.lineTo(tx - ay * 1.8, ty + ax * 1.8); ctx.lineTo(tx + ay * 1.8, ty - ax * 1.8); ctx.closePath(); fillInk(ctx, '#bff7d6', 0.8);
        glow(ctx, function () { radial(ctx, tx, ty, 5, '#8dffc0', 0.8); });
        ctx.beginPath(); ctx.moveTo(tailX, tailY); ctx.lineTo(tailX - ax * 3 - ay * 2, tailY - ay * 3 + ax * 2); ctx.moveTo(tailX, tailY); ctx.lineTo(tailX - ax * 3 + ay * 2, tailY - ay * 3 - ax * 2); ctx.strokeStyle = '#7ed957'; ctx.lineWidth = 1.2; ctx.stroke();
      }
    }
    if (p.W && p.W.tier >= 2) weaponVariant(ctx, cls, p.W, ts);
    ctx.restore();
  }

  function drawBuiltinBody(ctx, look, cls, p) {
    var C = resolveLook(look, cls), out = C.outfit, dark = shade(out, -0.3), light = shade(out, 0.25), ts = p.ts;
    var hs = p.hairSway + p.hairFly * 1.2, cs = p.capeSway, fly = clamp01(Math.max(0, p.capeFly)), fwdFly = Math.min(0, p.capeFly);
    var hairDark = shade(C.hair, -0.28), hairLight = shade(C.hair, 0.3), fx = 1.3;
    var accent = cls === 'Warrior' ? '#ffcf4a' : cls === 'Mage' ? '#ffe7a0' : cls === 'Archer' ? '#ffe7a0' : '#ff7ab8';
    var capeCol = cls === 'Warrior' ? shade('#d9453f', -0.05) : cls === 'Archer' ? shade(out, -0.15) : '#ff5fa8';
    var pants = cls === 'Thief' ? '#352a4a' : cls === 'Mage' ? shade(out, -0.35) : '#5a4636';
    var boot = cls === 'Thief' ? '#241a33' : '#6b4527';
    function upper() { ctx.translate(p.upDx, p.upDy); ctx.translate(HIP[0], HIP[1]); ctx.rotate(p.torso); ctx.translate(-HIP[0], -HIP[1]); }
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';

    // ---- back layer: cape / scarf / long hair / quiver
    ctx.save(); upper();
    var sx = -3, sy = -35;
    if (cls === 'Warrior' || cls === 'Archer') {
      var len = cls === 'Warrior' ? 25 : 17, ff = fly + fwdFly * 0.5;
      var tipx = sx - 4 - len * (0.22 + 0.5 * ff) + cs * 3, tipy = sy + len * (1 - 0.5 * ff) + cs;
      ctx.beginPath(); ctx.moveTo(3, sy + 1); ctx.lineTo(sx - 3, sy - 0.5);
      ctx.quadraticCurveTo(sx - 6 - ff * 8 - len * 0.12, (sy + tipy) / 2, tipx - 4, tipy);
      ctx.quadraticCurveTo(tipx + 2, tipy + 3 + cs, tipx + 6 + len * 0.15, tipy - 1);
      ctx.quadraticCurveTo(tipx + 9, (sy + tipy) / 2 + 3, 3.5, sy + 15); ctx.closePath(); fillInk(ctx, capeCol, 1.2);
      ctx.beginPath(); ctx.moveTo(sx - 1, sy + 3); ctx.quadraticCurveTo(tipx + 2, (sy + tipy) / 2, tipx + 1, tipy - 2); ctx.strokeStyle = shade(capeCol, 0.3); ctx.lineWidth = 0.9; ctx.stroke();
    }
    if (cls === 'Archer') { // quiver
      ctx.save(); ctx.translate(-7, -28); ctx.rotate(-0.25);
      ctx.strokeStyle = '#7ed957'; ctx.lineWidth = 1.2; for (var q = 0; q < 3; q++) { ctx.beginPath(); ctx.moveTo(-2 + q * 2, -9); ctx.lineTo(-2 + q * 2 + (q - 1) * 0.8, -5); ctx.stroke(); }
      ctx.beginPath(); ctx.rect(-3.6, -6, 7.2, 14); fillInk(ctx, '#8a5a2c', 1.1); ctx.restore();
    }
    if (cls === 'Mage') { // long hair behind
      ctx.beginPath(); ctx.moveTo(-5, -56); ctx.quadraticCurveTo(-15 - hs * 2, -48, -12.5 - hs * 3.5, -29); ctx.quadraticCurveTo(-8, -31, -3, -34); ctx.closePath(); fillInk(ctx, C.hair, 1.2);
    }
    ctx.restore();

    // ---- legs
    drawLeg(ctx, -3.3, p.legB, shade(pants, -0.15), boot);
    drawLeg(ctx, 3.3, p.legF, pants, boot);

    // ---- upper body
    ctx.save(); upper();
    // back arm (+ off-hand dagger for thief)
    var hb = drawArm(ctx, SHOULDER_B, p.armB, shade(out, -0.2), C.skin);
    if (cls === 'Thief') drawWeapon(ctx, 'Thief', hb, p.wB, p, 'B', ts);
    // torso
    var flare = cls === 'Mage' ? 9.6 : 7, hem = cls === 'Mage' ? -6 : -13;
    ctx.beginPath(); ctx.moveTo(-5.8, -36); ctx.quadraticCurveTo(0, -38, 5.8, -36); ctx.lineTo(flare, hem);
    ctx.quadraticCurveTo(0, hem + 2, -flare, hem); ctx.closePath(); fillInk(ctx, out, 1.3);
    ctx.beginPath(); ctx.rect(-6.6, -22, 13.2, 2.6); ctx.fillStyle = cls === 'Thief' ? '#ff7ab8' : dark; ctx.fill(); inkStyle(ctx, 0.9); ctx.stroke();
    ctx.beginPath(); ctx.arc(0.5, -20.7, 1.5, 0, Math.PI * 2); fillInk(ctx, accent, 0.8);
    if (cls === 'Mage') { ctx.beginPath(); ctx.moveTo(-9, -7.2); ctx.quadraticCurveTo(0, -5.2, 9, -7.2); ctx.strokeStyle = accent; ctx.lineWidth = 1.2; ctx.stroke(); }
    if (cls === 'Warrior') { ctx.beginPath(); ctx.arc(SHOULDER_F[0] - 0.5, -34, 3.6, 0, Math.PI * 2); fillInk(ctx, '#ffcf4a', 1.1); ctx.beginPath(); ctx.arc(SHOULDER_F[0] - 0.5, -34, 1.4, 0, Math.PI * 2); ctx.fillStyle = '#ff7a3a'; ctx.fill(); }
    // acorn emblem
    ctx.beginPath(); ctx.ellipse(1.5, -28.8, 1.9, 2.3, 0, 0, Math.PI * 2); fillInk(ctx, '#e0a95e', 0.7);
    ctx.beginPath(); ctx.ellipse(1.5, -30.3, 2.3, 1.2, 0, Math.PI, Math.PI * 2); fillInk(ctx, '#7a4a24', 0.7);
    if (cls === 'Thief') { // scarf wrap + tails
      ctx.beginPath(); ctx.ellipse(0.5, -36.5, 6.2, 2.2, 0, 0, Math.PI * 2); fillInk(ctx, '#ff5fa8', 1.1);
      var st = Math.min(0, p.capeFly) * 0.5 + fly;
      for (var si = 0; si < 2; si++) {
        var sx0 = -4, sy0 = -36 + si * 1.6, tx = sx0 - 8 - st * 9 - si * 3 + cs * 2, ty = sy0 + 6 - st * 3 - si * 1 + cs * 1.5;
        ctx.beginPath(); ctx.moveTo(sx0, sy0 - 1.5); ctx.quadraticCurveTo(sx0 - 5, sy0 + 1, tx, ty); ctx.quadraticCurveTo(sx0 - 4, sy0 + 3.5, sx0 + 1, sy0 + 1.5); ctx.closePath(); fillInk(ctx, si ? '#d03a86' : '#ff5fa8', 1);
      }
    }
    // ---- head
    ctx.save(); ctx.translate(0, -38 + p.headDy); ctx.rotate(p.head); ctx.translate(0, 38);
    // back hair accessories
    if (cls === 'Warrior') {
      var sp = [[-7, -57, -15 - hs * 2.2, -64 + hs * 0.5], [-9, -52, -17 - hs * 2.5, -55 + hs], [-3, -61, -9 - hs * 2, -69]];
      sp.forEach(function (s) { ctx.beginPath(); ctx.moveTo(s[0], s[1] - 4); ctx.lineTo(s[2], s[3]); ctx.lineTo(s[0] + 1, s[1] + 4); ctx.closePath(); fillInk(ctx, C.hair, 1.1); });
    } else if (cls === 'Archer') { // ponytail
      var tx2 = -18 - hs * 3.5, ty2 = -42 + Math.max(0, -hs) * 2;
      ctx.beginPath(); ctx.moveTo(-8, -58); ctx.quadraticCurveTo(-18, -62 + hs * 2, tx2, ty2); ctx.quadraticCurveTo(-14, -49, -9, -52); ctx.closePath(); fillInk(ctx, C.hair, 1.1);
      ctx.beginPath(); ctx.arc(-9.6, -56, 1.9, 0, Math.PI * 2); fillInk(ctx, '#ffe7a0', 0.8);
    } else if (cls === 'Thief') {
      for (var ti = 0; ti < 2; ti++) {
        var tx3 = -20 - hs * 4 - ti * 3, ty3 = -53 + ti * 3 + hs * 1.5 * (ti ? -1 : 1);
        ctx.beginPath(); ctx.moveTo(-9, -55); ctx.quadraticCurveTo(-15, -55 + ti * 3, tx3, ty3); ctx.quadraticCurveTo(-14, -52 + ti * 3, -9, -52); ctx.closePath(); fillInk(ctx, ti ? '#d03a86' : '#ff5fa8', 1);
      }
    }
    // hair mass behind face
    ctx.beginPath(); ctx.arc(0, -49.5, 11.9, 0, Math.PI * 2); fillInk(ctx, hairDark, 1.3);
    // face
    ctx.beginPath(); ctx.ellipse(1, -47.7, 10.4, 9.8, 0, 0, Math.PI * 2); fillInk(ctx, C.skin, 1.3);
    // eyes
    var ey = -46.2, ex1 = -2.7 + fx, ex2 = 5.4 + fx, eyeCol = C.eyes;
    if (p.eye === 'hurt') {
      ctx.strokeStyle = INK; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(ex1 - 2.2, ey - 2.2); ctx.lineTo(ex1 + 1.6, ey); ctx.lineTo(ex1 - 2.2, ey + 2.2);
      ctx.moveTo(ex2 + 2.2, ey - 2.2); ctx.lineTo(ex2 - 1.6, ey); ctx.lineTo(ex2 + 2.2, ey + 2.2); ctx.stroke();
    } else if (p.eye === 'dizzy') {
      ctx.strokeStyle = INK; ctx.lineWidth = 1.3;
      [ex1, ex2].forEach(function (ex) { ctx.beginPath(); ctx.arc(ex, ey, 2.3, 0, Math.PI * 2); ctx.stroke(); ctx.beginPath(); ctx.arc(ex, ey, 1, 0, Math.PI * 2); ctx.stroke(); });
    } else if (p.blink > 0.6) {
      ctx.strokeStyle = INK; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(ex1 - 2.2, ey + 0.6); ctx.quadraticCurveTo(ex1, ey + 2, ex1 + 2.2, ey + 0.6); ctx.moveTo(ex2 - 2.2, ey + 0.6); ctx.quadraticCurveTo(ex2, ey + 2, ex2 + 2.2, ey + 0.6); ctx.stroke();
    } else {
      [ex1, ex2].forEach(function (ex) {
        var ry = 3.2 * (1 - p.blink * 0.8);
        ctx.beginPath(); ctx.ellipse(ex, ey, 2.2, ry, 0, 0, Math.PI * 2); fillInk(ctx, INK, 0.6);
        ctx.beginPath(); ctx.ellipse(ex, ey + ry * 0.2, 1.7, ry * 0.78, 0, 0, Math.PI * 2); ctx.fillStyle = eyeCol; ctx.fill();
        ctx.beginPath(); ctx.ellipse(ex, ey + ry * 0.55, 1.2, ry * 0.4, 0, 0, Math.PI * 2); ctx.fillStyle = shade(eyeCol, 0.4); ctx.fill();
        ctx.beginPath(); ctx.arc(ex - 0.7, ey - ry * 0.4, 0.8, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
        ctx.beginPath(); ctx.arc(ex + 0.7, ey + ry * 0.45, 0.4, 0, Math.PI * 2); ctx.fill();
      });
    }
    // blush + mouth
    ctx.globalAlpha = 0.5; ctx.fillStyle = '#ff8fa8';
    ctx.beginPath(); ctx.ellipse(ex1 - 2.8, -42.4, 2, 1.1, 0, 0, Math.PI * 2); ctx.fill(); ctx.beginPath(); ctx.ellipse(ex2 + 2.6, -42.4, 2, 1.1, 0, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1;
    if (p.mouth > 0.4) { ctx.beginPath(); ctx.ellipse(1 + fx, -41.3, 1.7, 1.9 * (0.6 + p.mouth * 0.4), 0, 0, Math.PI * 2); fillInk(ctx, '#d9445a', 0.8); }
    else { ctx.beginPath(); ctx.moveTo(-0.6 + fx, -41.6); ctx.quadraticCurveTo(1 + fx, -40.4, 2.6 + fx, -41.6); inkStyle(ctx, 0.9); ctx.stroke(); }
    // bangs
    var tw = hs * 0.9;
    ctx.beginPath(); ctx.moveTo(-11.1, -49); ctx.bezierCurveTo(-13, -63, 12.5, -66, 12, -50);
    ctx.lineTo(9, -53.5 + tw * 0.3); ctx.lineTo(7, -50.5); ctx.lineTo(4.2, -55.5); ctx.lineTo(1.2, -50.8); ctx.lineTo(-1.8, -55.5); ctx.lineTo(-5, -51); ctx.lineTo(-8, -55.5 - tw * 0.4); ctx.lineTo(-9.2, -50.5); ctx.closePath();
    fillInk(ctx, C.hair, 1.3);
    ctx.beginPath(); ctx.moveTo(-6, -59.5); ctx.quadraticCurveTo(0, -63.2, 7, -59.5); ctx.strokeStyle = hairLight; ctx.lineWidth = 1.5; ctx.stroke();
    if (cls === 'Warrior') { ctx.beginPath(); ctx.moveTo(-1, -61.5); ctx.lineTo(3 + tw * 0.4, -67.5); ctx.lineTo(6, -61); ctx.closePath(); fillInk(ctx, C.hair, 1.1); }
    if (cls === 'Thief') { ctx.beginPath(); ctx.rect(-10.4, -56.4, 21.6, 3); fillInk(ctx, '#ff5fa8', 1); ctx.beginPath(); ctx.arc(5.5, -54.9, 1.1, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill(); }
    if (cls === 'Archer') { leafShape(ctx, 7, -62.5, 2.6, 0.9, '#7ed957'); }
    if (cls === 'Mage') { // pointy hat with floppy tip
      var hb2 = -58.2, tipx2 = 2 - 10 - hs * 3, tipy2 = -68.5 + Math.max(0, hs) * 2;
      ctx.beginPath(); ctx.moveTo(-8.8, hb2); ctx.quadraticCurveTo(-5, -63, -2 - hs * 1.5, -66.5); ctx.quadraticCurveTo(tipx2 + 6, tipy2 - 2, tipx2, tipy2 + 3.5);
      ctx.quadraticCurveTo(tipx2 + 5, tipy2 + 2, 3, -65.5); ctx.quadraticCurveTo(7.5, -62, 9.2, hb2); ctx.closePath(); fillInk(ctx, out, 1.3);
      ctx.beginPath(); ctx.ellipse(0.2, hb2 + 0.6, 12.8, 3.1, -0.03, 0, Math.PI * 2); fillInk(ctx, shade(out, -0.12), 1.3);
      ctx.beginPath(); ctx.moveTo(-8.4, hb2 - 1.1); ctx.quadraticCurveTo(0.5, hb2 - 3.2, 9, hb2 - 1.2); ctx.strokeStyle = accent; ctx.lineWidth = 1.7; ctx.stroke();
      star4(ctx, 1, -62.4, 2.2, 0, '#fff7c0', 1);
    }
    ctx.restore(); // head

    // front arm + weapon
    var hf = drawArm(ctx, SHOULDER_F, p.armF, out, C.skin);
    drawWeapon(ctx, cls, hf, p.wA, p, 'F', ts);
    ctx.restore(); // upper
  }

  // ---------------------------------------------------------------- MAIN
  var _layer = null;
  function getLayer(hero, w, h) {
    if (_layer && _layer.w === w && _layer.h === h && _layer.owner === hero.makeCanvas) return _layer.c;
    var c = null;
    try {
      if (hero.makeCanvas) c = hero.makeCanvas(w, h);
      else if (typeof OffscreenCanvas !== 'undefined') c = new OffscreenCanvas(w, h);
      else if (typeof document !== 'undefined') { c = document.createElement('canvas'); c.width = w; c.height = h; }
    } catch (e) { c = null; }
    _layer = c ? { c: c, w: w, h: h, owner: hero.makeCanvas } : null;
    return c;
  }

  /** drawHeroAnim(ctx, hero, poseName, poseAgeMs, look)  -  see header for the `hero` fields. */
  // ================================================================ v14 SKILL SET PIECES: brush-and-ink toolkit
  // Every skill is a multi-stage scene: anticipation (charge at the measured weapon tip, sigils, wind-up lines), release (layered
  // brush ribbons in woodblock-print style: thick tapered strokes with calligraphic swells, 3-tone cel bands, ink rims and inner ink
  // lines), impact (hit-stop flash, debris, ground decals) and a lingering aftermath. Shapes are built from fixed scratch buffers and
  // module-level palettes: no closures, arrays or gradients are created per frame (glows reuse softDot's cached unit gradient).
  var SKILL14_MS = 600;           // skill effect length (ms of pose age); the cast lands on clip frame 7 (233 ms) in frame mode
  var S14N = 96;
  var SX = new Float32Array(S14N), SY = new Float32Array(S14N), SW = new Float32Array(S14N), SNX = new Float32Array(S14N), SNY = new Float32Array(S14N);
  var BRX = new Float32Array(8), BRY = new Float32Array(8);
  var SN = 0, S14 = { low: false, rm: false }, PT = { x: 0, y: 0, a: 0 };
  // woodblock palettes: ink rim, dark band, mid band, highlight, core, accent
  var EL = {
    flame:   { ink: '#1c0306', dark: '#b01a0c', mid: '#ff5e16', hi: '#ffc93e', core: '#fff3c8', acc: '#ffd84a' },
    flameD:  { ink: '#160204', dark: '#6e0a10', mid: '#d8261a', hi: '#ff8a2a', core: '#ffd27a', acc: '#ff4d5e' },
    thunder: { ink: '#1a0d00', dark: '#b07000', mid: '#ffc414', hi: '#fff27a', core: '#fffde6', acc: '#ffffff' },
    water:   { ink: '#061433', dark: '#1246a8', mid: '#2f8cff', hi: '#9fdcff', core: '#ffffff', acc: '#e8f8ff' },
    foam:    { ink: '#0a2a66', dark: '#9fd2ff', mid: '#e6f6ff', hi: '#ffffff', core: '#ffffff', acc: '#ffffff' },
    mist:    { ink: '#252b44', dark: '#7a86a8', mid: '#c3cde6', hi: '#f2f6ff', core: '#ffffff', acc: '#ffd36b' },
    moon:    { ink: '#16082a', dark: '#4a238c', mid: '#9a72ff', hi: '#e6d8ff', core: '#fffaf0', acc: '#ffd36b' },
    moonF:   { ink: '#12061f', dark: '#3d1a96', mid: '#7b54ff', hi: '#c9b6ff', core: '#f6f0ff', acc: '#7fe6ff' },
    lava:    { ink: '#1a0402', dark: '#8a1406', mid: '#ff5a10', hi: '#ffc23a', core: '#fff0b0', acc: '#ffd84a' },
    ice:     { ink: '#08223a', dark: '#2a7fc0', mid: '#86d8ff', hi: '#e2f8ff', core: '#ffffff', acc: '#ffffff' },
    wind:    { ink: '#05261a', dark: '#11875a', mid: '#4fe39a', hi: '#d6ffe9', core: '#ffffff', acc: '#ffe27a' },
    leaf:    { ink: '#0c2208', dark: '#2f7a1e', mid: '#6cc443', hi: '#d4f59a', core: '#ffffff', acc: '#ffe27a' },
    maple:   { ink: '#2a0a02', dark: '#b8320c', mid: '#ff7a1c', hi: '#ffd27a', core: '#fff3d0', acc: '#ffd84a' },
    flower:  { ink: '#2c0718', dark: '#c2346e', mid: '#ff8cbc', hi: '#ffe1ee', core: '#ffffff', acc: '#ffd36b' },
    vine:    { ink: '#0b1a06', dark: '#1f5a1a', mid: '#4aa53a', hi: '#b6f08a', core: '#eaffd0', acc: '#ff8cbc' },
    stone:   { ink: '#100c0a', dark: '#36302c', mid: '#6a625a', hi: '#b8ae9e', core: '#ffffff', acc: '#ffc414' },
    inkS:    { ink: '#000000', dark: '#08050e', mid: '#1c0f36', hi: '#4b2f99', core: '#f4eeff', acc: '#e0203c' },
    shadow:  { ink: '#040208', dark: '#241046', mid: '#6a4cf0', hi: '#cdbdff', core: '#f4eeff', acc: '#e0203c' },
    blood:   { ink: '#0c0204', dark: '#7a0618', mid: '#e0203c', hi: '#ff7a86', core: '#ffd0d4', acc: '#ffc94a' },
    insect:  { ink: '#1a0626', dark: '#6e2398', mid: '#d070ff', hi: '#fbe6ff', core: '#ffffff', acc: '#7ff0ff' },
    venom:   { ink: '#0a2210', dark: '#2a7a24', mid: '#86e04c', hi: '#e6ffc4', core: '#ffffff', acc: '#c070ff' },
    smokeV:  { ink: '#1a0a26', dark: '#4a2a6e', mid: '#8a64b4', hi: '#d6c2f0', core: '#ffffff', acc: '#86e04c' },
    rock:    { ink: '#1a0f08', dark: '#4a3020', mid: '#7a5636', hi: '#b48a5a', core: '#e0c08a', acc: '#ffc414' },
    dust:    { ink: '#2a1e14', dark: '#6e5a46', mid: '#a8927a', hi: '#e2d4bc', core: '#ffffff', acc: '#ffc414' },
    storm:   { ink: '#0a0a14', dark: '#262a40', mid: '#474e70', hi: '#8a94bc', core: '#ffffff', acc: '#ffc414' },
    smoke:   { ink: '#140c10', dark: '#3a2c30', mid: '#6a5a5c', hi: '#a8989a', core: '#ffffff', acc: '#ff8a2a' },
    steel:   { ink: '#0e1018', dark: '#5a6278', mid: '#b8c2d8', hi: '#f4f8ff', core: '#ffffff', acc: '#ffffff' },
    gold:    { ink: '#1e1000', dark: '#a8700e', mid: '#ffc94a', hi: '#fff0b8', core: '#ffffff', acc: '#e0203c' }
  };
  function hh(i, s) { var t = Math.imul((i | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((s | 0) + 0x632be5ab, 0xc2b2ae35); t ^= t >>> 15; t = Math.imul(t, 0x2c1b3c6d); t ^= t >>> 12; t = Math.imul(t, 0x297a2d39); t ^= t >>> 15; return (t >>> 0) / 4294967296; }
  function env14(t, a, b, c, d) { return seg(t, a, b) * (1 - seg(t, c, d)); }
  function lit(ctx) { ctx.globalCompositeOperation = 'lighter'; }
  function unlit(ctx) { ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1; }
  function ln14(ctx, x0, y0, x1, y1) { ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); }
  function ga(ctx, a) { ctx.globalAlpha = a < 0 ? 0 : a > 1 ? 1 : a; }

  // ---- path builders (fill SX / SY, SN points)
  function pArc(cx, cy, r0, r1, a0, a1, fy, n, wob, wf, ph) {
    n = n > S14N ? S14N : n < 2 ? 2 : n; for (var i = 0; i < n; i++) { var s = i / (n - 1), a = a0 + (a1 - a0) * s, r = r0 + (r1 - r0) * s + (wob ? wob * Math.sin(s * wf + ph) : 0); SX[i] = cx + Math.cos(a) * r; SY[i] = cy + Math.sin(a) * r * fy; } SN = n;
  }
  // straight run with a sine offset across it (a projected helix / gust); prof 1 = widen toward the middle, 2 = drill (narrow at both ends)
  function pLine(x0, y0, x1, y1, n, amp, freq, ph, prof, s0, s1) {
    n = n > S14N ? S14N : n < 2 ? 2 : n; if (s0 == null) { s0 = 0; s1 = 1; }
    var dx = x1 - x0, dy = y1 - y0, L = Math.sqrt(dx * dx + dy * dy) || 1, nx = -dy / L, ny = dx / L;
    for (var i = 0; i < n; i++) { var s = s0 + (s1 - s0) * i / (n - 1), m = prof === 1 ? Math.sin(Math.PI * s) : prof === 3 ? (s < 0.78 ? 0.25 + 0.75 * s / 0.78 : (1 - s) / 0.22) : prof === 2 ? 0.25 + 0.75 * Math.pow(Math.sin(Math.PI * Math.min(1, s * 1.08)), 0.7) : 1, o = amp ? amp * m * Math.sin(s * freq + ph) : 0; SX[i] = x0 + dx * s + nx * o; SY[i] = y0 + dy * s + ny * o; }
    SN = n;
  }
  function pQuad(x0, y0, cx, cy, x1, y1, n, k0, k1, wob, wf, ph) {
    n = n > S14N ? S14N : n < 2 ? 2 : n; if (k0 == null) { k0 = 0; k1 = 1; }
    for (var i = 0; i < n; i++) { var s = k0 + (k1 - k0) * i / (n - 1), m = 1 - s, x = m * m * x0 + 2 * m * s * cx + s * s * x1, y = m * m * y0 + 2 * m * s * cy + s * s * y1; if (wob) { x += wob * Math.sin(s * wf + ph); y += wob * 0.5 * Math.cos(s * wf * 0.8 + ph); } SX[i] = x; SY[i] = y; }
    SN = n;
  }
  function pBolt(x0, y0, x1, y1, n, jag, seed) {
    n = n > S14N ? S14N : n < 2 ? 2 : n; var dx = x1 - x0, dy = y1 - y0, L = Math.sqrt(dx * dx + dy * dy) || 1, nx = -dy / L, ny = dx / L;
    for (var i = 0; i < n; i++) { var s = i / (n - 1), o = (i === 0 || i === n - 1) ? 0 : jag * (0.35 + 0.65 * hh(i, seed)) * (i & 1 ? 1 : -1), q = (i === 0 || i === n - 1) ? 0 : (hh(i, seed + 9) - 0.5) * jag * 0.6; SX[i] = x0 + dx * s + nx * o + dx / L * q; SY[i] = y0 + dy * s + ny * o + dy / L * q; }
    SN = n;
  }
  function qpt(x0, y0, cx, cy, x1, y1, s) { var m = 1 - s; PT.x = m * m * x0 + 2 * m * s * cx + s * s * x1; PT.y = m * m * y0 + 2 * m * s * cy + s * s * y1; return PT; }

  // ---- the brush ribbon. W = max half-width, peak = where along the stroke it is widest, swell = calligraphic width wobble.
  // flags: 1 broken ink rim (dry-brush gaps), 2 lit side on the other edge, 4 blunt (no full taper), 8 glow underlay, 16 skip inner ink line
  function band14(ctx, i0, i1, kL, kR, e, col) {
    if (i1 - i0 < 1) return; var i, w;
    ctx.fillStyle = col; ctx.beginPath();
    for (i = i0; i <= i1; i++) { w = SW[i] * kL + e; if (i === i0) ctx.moveTo(SX[i] + SNX[i] * w, SY[i] + SNY[i] * w); else ctx.lineTo(SX[i] + SNX[i] * w, SY[i] + SNY[i] * w); }
    for (i = i1; i >= i0; i--) { w = SW[i] * kR - e; ctx.lineTo(SX[i] + SNX[i] * w, SY[i] + SNY[i] * w); }
    ctx.closePath(); ctx.fill();
  }
  function rib(ctx, W, peak, swell, C, a, fl) {
    var n = SN, i, s, tp; if (n < 2 || !(a > 0.01) || !(W > 0.03)) return;
    fl = fl | 0; var side = fl & 2 ? -1 : 1;
    for (i = 0; i < n; i++) {
      s = i / (n - 1);
      tp = s < peak ? Math.pow(s / peak, 0.55) : Math.pow((1 - s) / (1 - peak), 0.85);
      if (fl & 4) tp = 0.3 + 0.7 * tp;
      SW[i] = W * tp * (1 + swell * Math.sin(s * 9.42 + W * 3.1));
      var i0 = i > 0 ? i - 1 : 0, i1 = i < n - 1 ? i + 1 : n - 1, dx = SX[i1] - SX[i0], dy = SY[i1] - SY[i0], L = Math.sqrt(dx * dx + dy * dy) || 1;
      SNX[i] = -dy / L * side; SNY[i] = dx / L * side;
    }
    if ((fl & 8) && !S14.low) { lit(ctx); for (i = 1; i < n; i += 4) softDot(ctx, SX[i], SY[i], SW[i] * 2.6 + 1, C.mid, a * 0.32); unlit(ctx); }
    ga(ctx, a);
    var e = 0.5;
    if (fl & 1) { var g1 = (n * 0.34) | 0, g2 = (n * 0.67) | 0; band14(ctx, 0, g1 - 1, 1, -1, e, C.ink); band14(ctx, g1 + 1, g2 - 1, 1, -1, e, C.ink); band14(ctx, g2 + 1, n - 1, 1, -1, e, C.ink); }
    else band14(ctx, 0, n - 1, 1, -1, e, C.ink);
    band14(ctx, 0, n - 1, 1, -1, 0, C.dark);
    band14(ctx, 0, n - 1, 0.92, -0.22, 0, C.mid);
    if (!S14.low) {
      band14(ctx, (n * 0.08) | 0, (n * 0.86) | 0, 0.66, 0.2, 0, C.hi);
      if (!(fl & 16) && n > 6) {   // inner ink line in the shadow band
        ctx.strokeStyle = C.ink; ctx.lineWidth = 0.32; ctx.beginPath();
        var j0 = (n * 0.22) | 0, j1 = (n * 0.9) | 0;
        for (i = j0; i <= j1; i++) { var w2 = -SW[i] * 0.5; if (i === j0) ctx.moveTo(SX[i] + SNX[i] * w2, SY[i] + SNY[i] * w2); else ctx.lineTo(SX[i] + SNX[i] * w2, SY[i] + SNY[i] * w2); }
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }
  // spiral curl (the woodblock wave / flame / wind curl)
  function curl14(ctx, x, y, r, rot, turns, W, C, a, dir) {
    if (!(a > 0.02) || !(r > 0.3)) return;
    pArc(x, y, r, r * 0.12, rot, rot + (dir || 1) * turns * 6.2832, 1, S14.low ? 14 : 24, 0, 0, 0);
    rib(ctx, W, 0.18, 0.12, C, a, 16);
  }
  // flame tongue along +x: fat base, S-curled pointed tip (4 cel layers)
  function tshape(ctx, L, w, c, col) {
    ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(0, -w);
    ctx.bezierCurveTo(L * 0.35, -w * 1.15, L * 0.62, -w * 0.25 + c * w, L, c * w * 1.6);
    ctx.bezierCurveTo(L * 0.6, w * 0.45 + c * w, L * 0.3, w * 1.1, 0, w);
    ctx.quadraticCurveTo(-w * 0.95, 0, 0, -w); ctx.fill();
  }
  function tongue(ctx, x, y, ang, L, w, C, a, c) {
    if (!(a > 0.02) || !(L > 0.25)) return;
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang); ga(ctx, a);
    tshape(ctx, L * 1.1 + 0.6, w + 0.5, c, C.ink); tshape(ctx, L, w, c, C.dark); tshape(ctx, L * 0.8, w * 0.66, c, C.mid);
    if (!S14.low) { ctx.translate(-w * 0.15, 0); tshape(ctx, L * 0.52, w * 0.34, c, C.hi); }
    ctx.restore(); ctx.globalAlpha = 1;
  }
  // lightning: jagged ribbon with a hot core line and branches
  function bolt14(ctx, x0, y0, x1, y1, n, jag, W, seed, C, a, nb) {
    if (!(a > 0.02)) return; var b, k;
    pBolt(x0, y0, x1, y1, n, jag, seed);
    nb = S14.low ? Math.min(nb, 1) : Math.min(nb, 6);
    for (b = 0; b < nb; b++) { k = 1 + ((hh(b, seed + 3) * (SN - 3)) | 0); BRX[b] = SX[k]; BRY[b] = SY[k]; }
    if (!S14.low) { lit(ctx); for (k = 0; k < SN; k += 2) softDot(ctx, SX[k], SY[k], W * 4 + 2, C.mid, a * 0.3); unlit(ctx); }
    rib(ctx, W, 0.25, 0, C, a, 4 | 16);
    ctx.lineJoin = 'miter'; ctx.strokeStyle = S14.rm ? C.hi : C.core; ctx.lineWidth = W * 0.45; ga(ctx, a); ctx.beginPath(); ctx.moveTo(SX[0], SY[0]); for (k = 1; k < SN; k++) ctx.lineTo(SX[k], SY[k]); ctx.stroke();
    var dx = x1 - x0, dy = y1 - y0, L = Math.sqrt(dx * dx + dy * dy) || 1;
    for (b = 0; b < nb; b++) {
      var ang = Math.atan2(dy, dx) + (hh(b, seed + 5) - 0.5) * 1.8, bl = L * (0.18 + 0.22 * hh(b, seed + 6)), bx = BRX[b], by = BRY[b];
      pBolt(bx, by, bx + Math.cos(ang) * bl, by + Math.sin(ang) * bl, 5, jag * 0.5, seed + 11 * b);
      rib(ctx, W * 0.55, 0.1, 0, C, a * 0.9, 16);
    }
    ctx.globalAlpha = 1;
  }
  // rune circle (fy flattens it onto the ground)
  function sigil14(ctx, x, y, R, fy, rot, C, a, ng) {
    if (!(a > 0.02) || !(R > 0.3)) return; var g, j;
    ctx.save(); ctx.translate(x, y); ctx.scale(1, fy); ga(ctx, a);
    ctx.lineWidth = 1.2; ctx.strokeStyle = C.ink; ctx.beginPath(); ctx.arc(0, 0, R, 0, 6.2832); ctx.moveTo(R * 0.7, 0); ctx.arc(0, 0, R * 0.7, 0, 6.2832); ctx.stroke();
    ctx.lineWidth = 0.5; ctx.strokeStyle = C.mid; ctx.beginPath(); ctx.arc(0, 0, R, 0, 6.2832); ctx.stroke();
    ctx.strokeStyle = C.hi; ctx.beginPath(); ctx.arc(0, 0, R * 0.7, 0, 6.2832); ctx.stroke();
    ctx.lineCap = 'round';
    for (g = 0; g < ng; g++) {
      var an = rot + g * 6.2832 / ng, gx = Math.cos(an) * R * 0.85, gy = Math.sin(an) * R * 0.85, gl = R * 0.08;
      for (j = 0; j < 3; j++) {
        var b = hh(g * 3 + j, 77) * 3.1416 + an, ox = (j - 1) * gl * 0.9;
        var cx = gx + Math.cos(an) * ox, cy = gy + Math.sin(an) * ox;
        ctx.lineWidth = 0.9; ctx.strokeStyle = C.ink; ln14(ctx, cx - Math.cos(b) * gl, cy - Math.sin(b) * gl, cx + Math.cos(b) * gl, cy + Math.sin(b) * gl);
        ctx.lineWidth = 0.38; ctx.strokeStyle = C.hi; ln14(ctx, cx - Math.cos(b) * gl, cy - Math.sin(b) * gl, cx + Math.cos(b) * gl, cy + Math.sin(b) * gl);
      }
    }
    if (!S14.low && ng > 2) {
      ctx.lineWidth = 0.4; ctx.strokeStyle = C.mid; ctx.beginPath();
      for (g = 0; g <= ng; g++) { var a2 = -rot * 0.7 + g * 2 * 6.2832 / ng, px = Math.cos(a2) * R * 0.7, py = Math.sin(a2) * R * 0.7; if (!g) ctx.moveTo(px, py); else ctx.lineTo(px, py); }
      ctx.stroke();
    }
    ctx.restore(); ctx.globalAlpha = 1;
  }
  // tapered speed lines converging on (cx, cy)
  function speed14(ctx, cx, cy, r0, r1, n, rot, spread, col, a, seed, w) {
    if (!(a > 0.02)) return; var i; ga(ctx, a); ctx.fillStyle = col; ctx.beginPath();
    for (i = 0; i < n; i++) {
      var an = rot + (hh(i, seed) - 0.5) * spread, ra = r0 + (r1 - r0) * 0.35 * hh(i, seed + 1), rb = r1 * (0.7 + 0.3 * hh(i, seed + 2)), ww = w * (0.5 + hh(i, seed + 3));
      var c = Math.cos(an), s = Math.sin(an), x1 = cx + c * rb, y1 = cy + s * rb;
      ctx.moveTo(cx + c * ra, cy + s * ra); ctx.lineTo(x1 - s * ww, y1 + c * ww); ctx.lineTo(x1 + s * ww, y1 - c * ww); ctx.closePath();
    }
    ctx.fill(); ctx.globalAlpha = 1;
  }
  function spikes14(ctx, x, y, R, n, seed, col, a, rot) {
    if (!(a > 0.02) || !(R > 0.2)) return; ga(ctx, a); ctx.fillStyle = col; ctx.beginPath();
    for (var i = 0; i < n * 2; i++) { var an = (rot || 0) + i * Math.PI / n, rr = i & 1 ? R * 0.36 : R * (0.7 + 0.3 * hh(i, seed)); if (!i) ctx.moveTo(x + Math.cos(an) * rr, y + Math.sin(an) * rr); else ctx.lineTo(x + Math.cos(an) * rr, y + Math.sin(an) * rr); }
    ctx.closePath(); ctx.fill(); ctx.globalAlpha = 1;
  }
  // hit-stop flash: ink starburst with a hot centre. Reduced motion: no white, no bloom.
  function flash14(ctx, x, y, R, k, C, seed) {
    if (!(k > 0) || k >= 1) return; var e = 1 - k, g = EASE.out(Math.min(1, k * 2.2));
    spikes14(ctx, x, y, R * (0.7 + 0.5 * g), S14.low ? 7 : 11, seed, C.ink, e);
    spikes14(ctx, x, y, R * (0.55 + 0.45 * g), S14.low ? 7 : 11, seed, S14.rm ? C.mid : C.hi, e, 0.05);
    if (!S14.low) spikes14(ctx, x, y, R * (0.3 + 0.3 * g), 7, seed + 1, S14.rm ? C.hi : C.core, e, 0.3);
    lit(ctx); softDot(ctx, x, y, R * 1.5, S14.rm ? C.mid : C.core, (S14.rm ? 0.25 : 0.8) * e * e); unlit(ctx);
  }
  // cel cloud: dark base lobes, lit lobes offset up-left, highlight lobes (nb lobes)
  function cloud14(ctx, x, y, r, C, a, seed, nb) {
    if (!(a > 0.02) || !(r > 0.3)) return; var i, pass, ox, oy, lr;
    if (S14.low) nb = Math.min(nb, 4);
    ga(ctx, a);
    for (pass = 0; pass < 4; pass++) {
      if (pass === 3 && S14.low) break;
      ctx.fillStyle = pass === 0 ? C.ink : pass === 1 ? C.dark : pass === 2 ? C.mid : C.hi; ctx.beginPath();
      for (i = 0; i < nb; i++) {
        if (pass === 3 && (i & 1)) continue;
        ox = x + (hh(i, seed) - 0.5) * 1.8 * r; oy = y + (hh(i, seed + 1) - 0.6) * 0.8 * r; lr = r * (0.42 + 0.34 * hh(i, seed + 2));
        if (pass === 0) lr += 0.6; else if (pass === 2) { ox -= lr * 0.14; oy -= lr * 0.2; lr *= 0.8; } else if (pass === 3) { ox -= lr * 0.3; oy -= lr * 0.38; lr *= 0.38; }
        ctx.moveTo(ox + lr, oy); ctx.arc(ox, oy, lr, 0, 6.2832);
      }
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  // faceted crystal growing from (x, y) along ang
  function crystal14(ctx, x, y, h, w, ang, C, a) {
    if (!(a > 0.02) || !(h > 0.3)) return;
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang + Math.PI / 2); ga(ctx, a);
    ctx.fillStyle = C.ink; ctx.beginPath(); ctx.moveTo(-w - 0.6, 0.4); ctx.lineTo(-w * 0.82 - 0.6, -h * 0.68); ctx.lineTo(0, -h - 0.9); ctx.lineTo(w * 0.82 + 0.6, -h * 0.68); ctx.lineTo(w + 0.6, 0.4); ctx.closePath(); ctx.fill();
    ctx.fillStyle = C.mid; ctx.beginPath(); ctx.moveTo(-w, 0); ctx.lineTo(-w * 0.82, -h * 0.68); ctx.lineTo(0, -h); ctx.lineTo(w * 0.1, 0); ctx.closePath(); ctx.fill();
    ctx.fillStyle = C.dark; ctx.beginPath(); ctx.moveTo(w * 0.1, 0); ctx.lineTo(0, -h); ctx.lineTo(w * 0.82, -h * 0.68); ctx.lineTo(w, 0); ctx.closePath(); ctx.fill();
    if (!S14.low) {
      ctx.fillStyle = C.hi; ctx.beginPath(); ctx.moveTo(-w * 0.62, -h * 0.08); ctx.lineTo(-w * 0.56, -h * 0.6); ctx.lineTo(-w * 0.12, -h * 0.86); ctx.lineTo(-w * 0.3, -h * 0.5); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = C.ink; ctx.lineWidth = 0.3; ln14(ctx, w * 0.1, 0, 0, -h); ln14(ctx, -w * 0.82, -h * 0.68, w * 0.82, -h * 0.68);
    }
    ctx.restore(); ctx.globalAlpha = 1;
  }
  // cel rock chunk; glowCol draws glowing cracks across it
  function rock14(ctx, x, y, r, rot, seed, C, a, glowCol) {
    if (!(a > 0.02) || !(r > 0.15)) return; var i, an, rr;
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ga(ctx, a);
    for (var pass = 0; pass < 2; pass++) {
      ctx.fillStyle = pass ? C.dark : C.ink; ctx.beginPath(); var e = pass ? 0 : 0.55;
      for (i = 0; i < 7; i++) { an = i * 0.8976; rr = r * (0.72 + 0.28 * hh(i, seed)) + e; if (!i) ctx.moveTo(Math.cos(an) * rr, Math.sin(an) * rr); else ctx.lineTo(Math.cos(an) * rr, Math.sin(an) * rr); }
      ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = C.mid; ctx.beginPath(); ctx.moveTo(-r * 0.1, -r * 0.1);
    for (i = 3; i < 7; i++) { an = i * 0.8976; rr = r * (0.72 + 0.28 * hh(i, seed)) * 0.92; ctx.lineTo(Math.cos(an) * rr, Math.sin(an) * rr); }
    ctx.closePath(); ctx.fill();
    if (!S14.low) { ctx.fillStyle = C.hi; ctx.beginPath(); ctx.moveTo(-r * 0.15, -r * 0.62); ctx.lineTo(r * 0.25, -r * 0.6); ctx.lineTo(-r * 0.05, -r * 0.3); ctx.closePath(); ctx.fill(); }
    if (glowCol) {
      ctx.strokeStyle = C.ink; ctx.lineWidth = r * 0.22; ctx.beginPath(); ctx.moveTo(-r * 0.7, r * 0.1); ctx.lineTo(-r * 0.1, -r * 0.05); ctx.lineTo(r * 0.2, r * 0.45); ctx.moveTo(-r * 0.1, -r * 0.05); ctx.lineTo(r * 0.5, -r * 0.35); ctx.stroke();
      ctx.strokeStyle = glowCol; ctx.lineWidth = r * 0.1; ctx.stroke();
    }
    ctx.restore(); ctx.globalAlpha = 1;
  }
  // arrow with a head and two-vane fletching, tip at (x, y)
  function arrow14(ctx, x, y, ang, L, C, a, sc) {
    if (!(a > 0.02)) return;
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang); if (sc) { ctx.scale(sc, sc); L /= sc; } ga(ctx, a); ctx.lineCap = 'round';
    ctx.strokeStyle = C.ink; ctx.lineWidth = 1.1; ln14(ctx, -L, 0, -1.2, 0);
    ctx.strokeStyle = '#d9b27a'; ctx.lineWidth = 0.45; ln14(ctx, -L + 0.4, 0, -1.4, 0);
    ctx.fillStyle = C.ink; ctx.beginPath(); ctx.moveTo(0.9, 0); ctx.lineTo(-2.6, -1.5); ctx.lineTo(-2.0, 0); ctx.lineTo(-2.6, 1.5); ctx.closePath(); ctx.fill();
    ctx.fillStyle = C.hi; ctx.beginPath(); ctx.moveTo(0.1, 0); ctx.lineTo(-2.1, -0.85); ctx.lineTo(-1.8, 0); ctx.closePath(); ctx.fill();
    var fx = -L + 0.3;
    ctx.fillStyle = C.ink; ctx.beginPath(); ctx.moveTo(fx + 3.4, -0.3); ctx.lineTo(fx + 0.6, -2.1); ctx.lineTo(fx - 0.6, -2.0); ctx.lineTo(fx + 0.2, -0.3); ctx.closePath(); ctx.moveTo(fx + 3.4, 0.3); ctx.lineTo(fx + 0.6, 2.1); ctx.lineTo(fx - 0.6, 2.0); ctx.lineTo(fx + 0.2, 0.3); ctx.closePath(); ctx.fill();
    ctx.fillStyle = C.mid; ctx.beginPath(); ctx.moveTo(fx + 2.7, -0.4); ctx.lineTo(fx + 0.6, -1.6); ctx.lineTo(fx + 0.3, -0.4); ctx.closePath(); ctx.moveTo(fx + 2.7, 0.4); ctx.lineTo(fx + 0.6, 1.6); ctx.lineTo(fx + 0.3, 0.4); ctx.closePath(); ctx.fill();
    ctx.restore(); ctx.globalAlpha = 1;
  }
  function kunai14(ctx, x, y, rot, s, a) {
    if (!(a > 0.02)) return; var C = EL.steel;
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.scale(s, s); ga(ctx, a);
    ctx.fillStyle = C.ink; ctx.beginPath(); ctx.moveTo(3.9, 0); ctx.lineTo(0.6, -1.25); ctx.lineTo(-0.2, 0); ctx.lineTo(0.6, 1.25); ctx.closePath(); ctx.fill();
    ctx.fillStyle = C.mid; ctx.beginPath(); ctx.moveTo(3.3, 0); ctx.lineTo(0.75, -0.85); ctx.lineTo(0.2, 0); ctx.closePath(); ctx.fill();
    ctx.fillStyle = C.dark; ctx.beginPath(); ctx.moveTo(3.3, 0); ctx.lineTo(0.75, 0.85); ctx.lineTo(0.2, 0); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = C.ink; ctx.lineWidth = 0.75; ln14(ctx, 0, 0, -1.9, 0); ctx.strokeStyle = '#7a1022'; ctx.lineWidth = 0.35; ln14(ctx, -0.1, 0, -1.8, 0);
    ctx.strokeStyle = C.ink; ctx.lineWidth = 0.4; ctx.beginPath(); ctx.arc(-2.45, 0, 0.55, 0, 6.2832); ctx.stroke();
    ctx.restore(); ctx.globalAlpha = 1;
  }
  function link14(ctx, x, y, ang, s, flat, a) {
    if (!(a > 0.02)) return; var C = EL.steel;
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang); ga(ctx, a);
    ctx.beginPath(); if (flat) ctx.ellipse(0, 0, s, s * 0.56, 0, 0, 6.2832); else { ctx.moveTo(-s, 0); ctx.lineTo(s, 0); }
    ctx.strokeStyle = C.ink; ctx.lineWidth = s * 0.55; ctx.stroke(); ctx.strokeStyle = C.mid; ctx.lineWidth = s * 0.26; ctx.stroke();
    if (!S14.low) { ctx.strokeStyle = C.hi; ctx.lineWidth = s * 0.1; ctx.stroke(); }
    ctx.restore(); ctx.globalAlpha = 1;
  }
  function petal14(ctx, x, y, s, rot, C, a) {
    if (!(a > 0.02) || !(s > 0.1)) return;
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ga(ctx, a);
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.bezierCurveTo(s * 0.5, -s * 0.75, s * 1.3, -s * 0.5, s * 1.4, -s * 0.12); ctx.lineTo(s * 1.15, 0); ctx.lineTo(s * 1.4, s * 0.12); ctx.bezierCurveTo(s * 1.3, s * 0.5, s * 0.5, s * 0.75, 0, 0);
    ctx.fillStyle = C.mid; ctx.fill(); ctx.strokeStyle = C.ink; ctx.lineWidth = 0.32; ctx.stroke();
    if (!S14.low) { ctx.fillStyle = C.hi; ctx.beginPath(); ctx.moveTo(s * 0.2, -s * 0.08); ctx.bezierCurveTo(s * 0.5, -s * 0.5, s * 1.0, -s * 0.4, s * 1.1, -s * 0.12); ctx.closePath(); ctx.fill(); }
    ctx.restore(); ctx.globalAlpha = 1;
  }
  function leaf14(ctx, x, y, s, rot, C, a) {
    if (!(a > 0.02) || !(s > 0.1)) return;
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ga(ctx, a);
    ctx.beginPath(); ctx.moveTo(-s, 0); ctx.quadraticCurveTo(-s * 0.1, -s * 0.85, s, 0); ctx.quadraticCurveTo(-s * 0.1, s * 0.85, -s, 0);
    ctx.fillStyle = C.mid; ctx.fill(); ctx.strokeStyle = C.ink; ctx.lineWidth = 0.35; ctx.stroke();
    if (!S14.low) { ctx.fillStyle = C.dark; ctx.beginPath(); ctx.moveTo(-s, 0); ctx.quadraticCurveTo(-s * 0.1, s * 0.85, s, 0); ctx.closePath(); ctx.fill(); ctx.strokeStyle = C.hi; ctx.lineWidth = 0.22; ln14(ctx, -s * 0.9, 0, s * 0.8, 0); }
    ctx.restore(); ctx.globalAlpha = 1;
  }
  function bead14(ctx, x, y, r, C, a) {
    if (!(a > 0.02) || !(r > 0.08)) return; ga(ctx, a);
    ctx.fillStyle = C.ink; ctx.beginPath(); ctx.arc(x, y, r + 0.4, 0, 6.2832); ctx.fill();
    ctx.fillStyle = C.mid; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.2832); ctx.fill();
    ctx.fillStyle = C.core; ctx.beginPath(); ctx.arc(x - r * 0.35, y - r * 0.35, r * 0.32, 0, 6.2832); ctx.fill();
    ctx.globalAlpha = 1;
  }
  // crescent moon blade
  function moon14(ctx, x, y, r, rot, C, a) {
    if (!(a > 0.02) || !(r > 0.2)) return; ga(ctx, a);
    var ox = Math.cos(rot) * r * 0.42, oy = Math.sin(rot) * r * 0.42;
    for (var pass = 0; pass < 3; pass++) {
      if (pass === 2 && S14.low) break;
      var e = pass === 0 ? 0.5 : pass === 1 ? 0 : -r * 0.18;
      ctx.fillStyle = pass === 0 ? C.ink : pass === 1 ? C.mid : C.hi; ctx.beginPath();
      ctx.arc(x, y, r + e, rot - 2.0, rot + 2.0); ctx.arc(x + ox, y + oy, r * 0.8 + e * 0.5, rot + 1.75, rot - 1.75, true); ctx.closePath(); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  // moth / butterfly (flap -1..1)
  function moth14(ctx, x, y, s, rot, flap, C, a) {
    if (!(a > 0.02)) return; var f = 0.25 + 0.75 * Math.abs(flap);
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ga(ctx, a);
    for (var pass = 0; pass < 2; pass++) {
      ctx.fillStyle = pass ? C.mid : C.ink; var e = pass ? 0 : 0.45; ctx.beginPath();
      ctx.ellipse(-s * 0.2, -s * 0.55 * f, s * 0.75 + e, s * 0.55 * f + e, -0.5, 0, 6.2832); ctx.moveTo(s * 0.4, s * 0.4 * f);
      ctx.ellipse(-s * 0.3, s * 0.45 * f, s * 0.5 + e, s * 0.36 * f + e, 0.5, 0, 6.2832); ctx.fill();
    }
    if (!S14.low) { ctx.fillStyle = C.hi; ctx.beginPath(); ctx.arc(-s * 0.25, -s * 0.6 * f, s * 0.2, 0, 6.2832); ctx.fill(); ctx.fillStyle = C.acc; ctx.beginPath(); ctx.arc(-s * 0.35, s * 0.45 * f, s * 0.14, 0, 6.2832); ctx.fill(); }
    ctx.strokeStyle = C.ink; ctx.lineWidth = s * 0.28; ln14(ctx, -s * 0.6, 0, s * 0.6, 0);
    ctx.restore(); ctx.globalAlpha = 1;
  }
  // small spirit with a face, body trailing along -ang
  function wisp14(ctx, x, y, s, ang, C, a, squint) {
    if (!(a > 0.02)) return;
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang); ga(ctx, a);
    for (var pass = 0; pass < 3; pass++) {
      if (pass === 2 && S14.low) break;
      var k = pass === 0 ? 1.12 : pass === 1 ? 1 : 0.6, oy = pass === 2 ? -s * 0.3 : 0;
      ctx.fillStyle = pass === 0 ? C.ink : pass === 1 ? C.mid : C.hi; ctx.beginPath();
      ctx.moveTo(-s * 2.2 * k, oy); ctx.quadraticCurveTo(-s * 0.6, -s * 1.2 * k + oy, s * 0.5, -s * k + oy); ctx.arc(s * 0.4, oy, s * k, -1.4, 1.4); ctx.quadraticCurveTo(-s * 0.6, s * 1.1 * k + oy, -s * 2.2 * k, oy); ctx.fill();
    }
    ctx.rotate(-ang); var c = Math.cos(ang) * s * 0.45, d = Math.sin(ang) * s * 0.45;
    ctx.fillStyle = C.ink;
    if (squint) { ctx.strokeStyle = C.ink; ctx.lineWidth = s * 0.16; ln14(ctx, c - s * 0.5, d - s * 0.15, c - s * 0.15, d - s * 0.15); ln14(ctx, c + s * 0.15, d - s * 0.15, c + s * 0.5, d - s * 0.15); }
    else { ctx.beginPath(); ctx.ellipse(c - s * 0.32, d - s * 0.12, s * 0.13, s * 0.22, 0, 0, 6.2832); ctx.moveTo(c + s * 0.45, d - s * 0.12); ctx.ellipse(c + s * 0.32, d - s * 0.12, s * 0.13, s * 0.22, 0, 0, 6.2832); ctx.fill(); }
    ctx.strokeStyle = C.ink; ctx.lineWidth = s * 0.1; ctx.beginPath(); ctx.arc(c, d + s * 0.15, s * 0.16, 0.3, 2.84); ctx.stroke();
    ctx.restore(); ctx.globalAlpha = 1;
  }
  // torn space: a jagged lens of ink with a coloured rim
  function tear14(ctx, x, y, h, w, seed, C, a) {
    if (!(a > 0.02) || !(w > 0.1)) return; var i, n = 7;
    ga(ctx, a);
    for (var pass = 0; pass < 3; pass++) {
      var k = pass === 0 ? 1.25 : pass === 1 ? 1 : 0.35;
      ctx.fillStyle = pass === 0 ? C.mid : pass === 1 ? C.ink : C.hi; ctx.beginPath(); ctx.moveTo(x, y - h * (pass === 0 ? 1.06 : 1));
      for (i = 1; i < n; i++) { var s = i / n, yy = y - h + 2 * h * s, ww = w * k * Math.sin(Math.PI * s) * (0.6 + 0.4 * hh(i, seed)); ctx.lineTo(x + ww + (i & 1 ? 0.8 : -0.4) * k, yy); }
      ctx.lineTo(x, y + h * (pass === 0 ? 1.06 : 1));
      for (i = n - 1; i >= 1; i--) { var s2 = i / n, yy2 = y - h + 2 * h * s2, ww2 = w * k * Math.sin(Math.PI * s2) * (0.6 + 0.4 * hh(i, seed + 4)); ctx.lineTo(x - ww2 - (i & 1 ? 0.4 : -0.8) * k, yy2); }
      ctx.closePath(); ctx.fill();
      if (pass === 2 && S14.low) break;
    }
    ctx.globalAlpha = 1;
  }
  function splat14(ctx, x, y, r, seed, col, a) {
    if (!(a > 0.02) || !(r > 0.1)) return; var i; ga(ctx, a); ctx.fillStyle = col; ctx.beginPath();
    for (i = 0; i < 12; i++) { var an = i * 0.5236, rr = r * (i & 1 ? 0.55 + 0.2 * hh(i, seed) : 0.85 + 0.35 * hh(i, seed)); if (!i) ctx.moveTo(x + Math.cos(an) * rr, y + Math.sin(an) * rr * 0.6); else ctx.lineTo(x + Math.cos(an) * rr, y + Math.sin(an) * rr * 0.6); }
    ctx.closePath();
    for (i = 0; i < 5; i++) { var a2 = hh(i, seed + 3) * 6.2832, d = r * (1.4 + hh(i, seed + 4)), dr = r * (0.12 + 0.12 * hh(i, seed + 5)); ctx.moveTo(x + Math.cos(a2) * d + dr, y + Math.sin(a2) * d * 0.6); ctx.arc(x + Math.cos(a2) * d, y + Math.sin(a2) * d * 0.6, dr, 0, 6.2832); }
    ctx.fill(); ctx.globalAlpha = 1;
  }
  // ground cracks (flattened); glowA lights them from inside
  function cracks14(ctx, x, y, R, n, seed, C, a, glowA, fy) {
    if (!(a > 0.02) || !(R > 0.3)) return; var i, j;
    if (S14.low) n = Math.min(n, 5);
    ctx.save(); ctx.translate(x, y); ctx.scale(1, fy || 0.3); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    for (var pass = 0; pass < 2; pass++) {
      if (pass === 1 && !(glowA > 0.02)) break;
      ga(ctx, pass ? glowA : a); ctx.strokeStyle = pass ? C.hi : C.ink; ctx.lineWidth = pass ? 0.7 : 2.2; ctx.beginPath();
      for (i = 0; i < n; i++) {
        var an = i * 6.2832 / n + (hh(i, seed) - 0.5) * 0.6, px = 0, py = 0;
        ctx.moveTo(0, 0);
        for (j = 1; j <= 4; j++) { var rr = R * j / 4 * (0.75 + 0.25 * hh(i * 5 + j, seed)), aj = an + (hh(i * 7 + j, seed + 1) - 0.5) * 0.7; px = Math.cos(aj) * rr; py = Math.sin(aj) * rr; ctx.lineTo(px, py); if (j === 2) { var ab = aj + (hh(i, seed + 2) > 0.5 ? 0.7 : -0.7); ctx.lineTo(px + Math.cos(ab) * R * 0.25, py + Math.sin(ab) * R * 0.25); ctx.moveTo(px, py); } }
      }
      ctx.stroke();
    }
    ctx.restore(); ctx.globalAlpha = 1;
  }
  function decal14(ctx, x, y, rx, col, a, seed) {   // flat jagged stain on the ground
    if (!(a > 0.02)) return; ga(ctx, a); ctx.fillStyle = col; ctx.beginPath();
    for (var i = 0; i < 16; i++) { var an = i * 0.3927, rr = rx * (0.78 + 0.3 * hh(i, seed)); if (!i) ctx.moveTo(x + Math.cos(an) * rr, y + Math.sin(an) * rr * 0.26); else ctx.lineTo(x + Math.cos(an) * rr, y + Math.sin(an) * rr * 0.26); }
    ctx.closePath(); ctx.fill(); ctx.globalAlpha = 1;
  }
  function ringE(ctx, x, y, rx, ry, rot, w, col, a) {
    if (!(a > 0.02) || !(rx > 0.1) || !(ry > 0.05)) return; ga(ctx, a); ctx.strokeStyle = col; ctx.lineWidth = w; ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot, 0, 6.2832); ctx.stroke(); ctx.globalAlpha = 1;
  }
  function inkRing(ctx, x, y, rx, ry, rot, w, C, a) { w *= 0.6; ringE(ctx, x, y, rx, ry, rot, w + 0.7, C.ink, a); ringE(ctx, x, y, rx, ry, rot, w, C.mid, a); if (!S14.low) ringE(ctx, x, y, rx, ry, rot, w * 0.35, C.hi, a); }
  function star14(ctx, x, y, r, rot, col, a) {   // 4-point glint
    if (!(a > 0.02) || !(r > 0.1)) return; ga(ctx, a); ctx.fillStyle = col; ctx.beginPath();
    for (var i = 0; i < 8; i++) { var an = rot + i * 0.7854, rr = i & 1 ? r * 0.22 : r; if (!i) ctx.moveTo(x + Math.cos(an) * rr, y + Math.sin(an) * rr); else ctx.lineTo(x + Math.cos(an) * rr, y + Math.sin(an) * rr); }
    ctx.closePath(); ctx.fill(); ctx.globalAlpha = 1;
  }
  // embers / sparks: n diamonds rising from (x, y), batched into two fills (ink rim + colour)
  function embers14(ctx, x, y, n, age, life, seed, C, a, sx, rise, sz) {
    if (!(a > 0.02) || age < 0) return; var i, pass;
    if (S14.low) n = Math.ceil(n * 0.4);
    for (pass = 0; pass < 2; pass++) {
      ga(ctx, a); ctx.fillStyle = pass ? C.hi : C.ink; ctx.beginPath();
      for (i = 0; i < n; i++) {
        var d = hh(i, seed) * life * 0.45, ag = age - d; if (ag < 0 || ag > life) continue;
        var k = ag / life, px = x + (hh(i, seed + 1) - 0.5) * sx + Math.sin(ag * 0.008 + i) * 2.2 * k, py = y - rise * k * (0.5 + 0.7 * hh(i, seed + 2)), r = sz * (1 - k * 0.8) * (0.6 + 0.8 * hh(i, seed + 3)) + (pass ? 0 : 0.45);
        ctx.moveTo(px, py - r); ctx.lineTo(px + r * 0.6, py); ctx.lineTo(px, py + r); ctx.lineTo(px - r * 0.6, py); ctx.closePath();
      }
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  // flung debris: ballistic, shape 0 shard 1 bead 2 rock 3 petal 4 leaf 5 ink flake
  function fling14(ctx, x, y, n, age, life, seed, a0, a1, v0, v1, g, sz, C, a, shape) {
    if (!(a > 0.02) || age < 0) return; var i;
    if (S14.low) n = Math.ceil(n * 0.4);
    for (i = 0; i < n; i++) {
      var d = hh(i, seed + 7) * 40, ag = age - d; if (ag < 0 || ag > life) continue;
      var s = ag / 1000, an = a0 + (a1 - a0) * hh(i, seed), v = v0 + (v1 - v0) * hh(i, seed + 1), px = x + Math.cos(an) * v * s, py = y + Math.sin(an) * v * s + 0.5 * g * s * s;
      if (py > GROUND && g > 0) py = GROUND;
      var k = ag / life, r = sz * (0.6 + 0.8 * hh(i, seed + 2)), rot = hh(i, seed + 3) * 6.28 + ag * 0.012 * (i & 1 ? 1 : -1), fa = a * (1 - k * k);
      if (shape === 1) bead14(ctx, px, py, r * 0.5, C, fa);
      else if (shape === 2) rock14(ctx, px, py, r, rot, seed + i, C, fa, null);
      else if (shape === 3) petal14(ctx, px, py, r, rot, C, fa);
      else if (shape === 4) leaf14(ctx, px, py, r, rot, C, fa);
      else {
        ga(ctx, fa); ctx.fillStyle = C.ink; ctx.beginPath(); ctx.moveTo(px + Math.cos(rot) * r * 1.6, py + Math.sin(rot) * r * 1.6); ctx.lineTo(px + Math.cos(rot + 2.3) * r * 0.9, py + Math.sin(rot + 2.3) * r * 0.9); ctx.lineTo(px + Math.cos(rot + 3.9) * r * 0.8, py + Math.sin(rot + 3.9) * r * 0.8); ctx.closePath(); ctx.fill();
        if (shape === 0) { ctx.fillStyle = C.mid; ctx.beginPath(); ctx.moveTo(px + Math.cos(rot) * r * 1.1, py + Math.sin(rot) * r * 1.1); ctx.lineTo(px + Math.cos(rot + 2.4) * r * 0.5, py + Math.sin(rot + 2.4) * r * 0.5); ctx.lineTo(px + Math.cos(rot + 3.8) * r * 0.45, py + Math.sin(rot + 3.8) * r * 0.45); ctx.closePath(); ctx.fill(); }
      }
    }
    ctx.globalAlpha = 1;
  }
  // anticipation: motes spiralling into the weapon tip, a turning sigil, a hot core
  function charge14(ctx, x, y, A, C, seed, n, R) {
    if (!(A > 0.01)) return; var i, a = Math.min(1, A * 2.5); R = R || 12;
    if (S14.low) n = Math.ceil(n * 0.5);
    lit(ctx); softDot(ctx, x, y, 3 + 6 * A, C.mid, 0.7 * a); softDot(ctx, x, y, 1.4 + 2.4 * A, S14.rm ? C.hi : C.core, 0.9 * a); unlit(ctx);
    ctx.lineCap = 'round';
    for (var pass = 0; pass < 2; pass++) {
      ctx.strokeStyle = pass ? C.hi : C.ink; ctx.lineWidth = pass ? 0.45 : 1.1; ga(ctx, a * 0.9); ctx.beginPath();
      for (i = 0; i < n; i++) {
        var k = (A * 1.7 + hh(i, seed)) % 1, an = hh(i, seed + 1) * 6.2832 + k * 2.2, rr = R * (1 - EASE.out(k)) + 1.2, tl = 2 + 3 * (1 - k);
        ctx.moveTo(x + Math.cos(an) * rr, y + Math.sin(an) * rr); ctx.lineTo(x + Math.cos(an - 0.3) * (rr + tl), y + Math.sin(an - 0.3) * (rr + tl));
      }
      ctx.stroke();
    }
    sigil14(ctx, x, y, 4 + 3 * A, 1, A * 5 + seed, C, a * 0.85, 5);
    if (A > 0.7) star14(ctx, x, y, 3 + 7 * (A - 0.7), A * 3, S14.rm ? C.hi : C.core, (A - 0.7) * 3);
    ctx.globalAlpha = 1;
  }
  // release punch at the weapon on the cast frame: a ring snapping open along the shot, curls flung off it, back-blast lines
  function release14(ctx, x, y, r, C, seed, ang) {
    if (r < 0 || r > 160) return; var k = r / 160, e = EASE.out(k), i, fa = 1 - k;
    inkRing(ctx, x + Math.cos(ang) * 3 * e, y + Math.sin(ang) * 3 * e, 1 + 1.5 * e, 3 + 7 * e, ang, 1.4 * fa + 0.3, C, fa);
    if (!S14.low) inkRing(ctx, x + Math.cos(ang) * 7 * e, y + Math.sin(ang) * 7 * e, 0.8 + e, 2 + 4 * e, ang, 0.9 * fa + 0.2, C, fa * 0.8);
    for (i = 0; i < (S14.low ? 2 : 4); i++) { var a2 = ang + 3.14 + (i - 1.5) * 0.7, d = 3 + 9 * e; curl14(ctx, x + Math.cos(a2) * d, y + Math.sin(a2) * d, 1.6 * fa + 0.4, r * 0.03 + i, 1.1, 0.6, C, fa, i & 1 ? 1 : -1); }
    speed14(ctx, x, y, 2, 14, S14.low ? 4 : 8, ang + 3.14, 1.2, C.ink, 0.6 * fa, seed, 0.5);
    if (r < 90) flash14(ctx, x, y, 5, r / 90, C, seed);
  }
  // ---------------------------------------------------------------- v14 skills: WARRIOR (flame / thunder)
  var T14 = { t: 0, c: 1, r: 0, A: 0, fin: 1, ox: 0, oy: 0, tx: 0, ty: 0, cx: 0, cy: 0, hx: 0, hy: 0, chx: 0, chy: 0, bx0: 0, by0: 0, bx1: 0, by1: 0, seed: 0, K: 1 };
  // Crescent Slash (flame): an overhead fire scroll. Three overlapping brush crescents with a broken ink rim, flame tongues licking
  // off the outer edge, scroll curls at the head, a hit-stop starburst where it lands, scorch + glowing cracks and a fan of fire.
  function s14Crescent(ctx, L, T) {
    var r = T.r, C = EL.flame, D = EL.flameD, F = T.fin, low = S14.low, i;
    var px = T.chx, py = T.chy, R = 19, a0 = -2.55, a1 = 0.78;
    var hk = EASE.out(clamp01((r + 30) / 140)), aH = a0 + (a1 - a0) * hk;
    var tk = EASE.in(clamp01((r - 120) / 230)), aT = Math.max(a0, aH - 2.7) + (aH - Math.max(a0, aH - 2.7)) * tk;
    var ix = px + Math.cos(a1) * R, iy = Math.min(GROUND - 3, py + Math.sin(a1) * R), gx = ix + 3;
    if (L === 'back') {
      if (r > 90) { var dk = seg(r, 90, 160); decal14(ctx, gx, GROUND, 9 + 6 * dk, '#1a0a06', 0.55 * F, 3); cracks14(ctx, gx, GROUND, 14 * EASE.out(dk), 7, T.seed, C, 0.8 * F, 0.9 * F * (1 - seg(r, 160, 360))); }
      if (r > -30 && aH - aT > 0.05) { pArc(px, py, R * 1.2, R * 1.14, aT + 0.35, aH - 0.1, 1, 30, 0.6, 9, r * 0.02); rib(ctx, 1.5, 0.85, 0.2, D, 0.55 * F, 16); }   // motion smear
      if (r > 120 && !low) for (i = 0; i < 3; i++) cloud14(ctx, gx - 4 + i * 4, GROUND - 4 - seg(r, 120, 400) * 10 - i * 2, 3 + seg(r, 120, 400) * 3, EL.smoke, 0.7 * F * (1 - seg(r, 300, 560)), T.seed + i * 5, 4);
      return;
    }
    if (r < 0) { charge14(ctx, T.tx, T.ty, T.A, C, T.seed, 10, 12); speed14(ctx, T.tx, T.ty, 4, 20, low ? 4 : 8, -2.3, 1.4, C.ink, 0.5 * T.A, T.seed, 0.7); }
    if (r > -30 && aH - aT > 0.05) {
      pArc(px, py, R * 0.9, R, aT, aH, 1, low ? 22 : 40, 0.5, 7, 0); rib(ctx, 5.4, 0.82, 0.18, C, F, 1 | 8);
      pArc(px, py, R * 0.66, R * 0.8, aT + 0.3, aH - 0.14, 1, low ? 16 : 30, 0.4, 6, 1); rib(ctx, 3, 0.75, 0.25, D, 0.92 * F, 1);
      if (!low) { pArc(px, py, R * 1.08, R * 1.1, aT + 0.6, aH - 0.04, 1, 24, 0, 0, 0); rib(ctx, 1, 0.9, 0, C, 0.85 * F, 16); }
      // flame tongues along the outer edge, trailing against the motion
      var step = low ? 0.55 : 0.3;
      for (var an = aH - 0.15; an > aT + 0.2; an -= step) {
        var k = (an - aT) / (aH - aT), ex = px + Math.cos(an) * (R + 1.5), ey = py + Math.sin(an) * (R + 1.5), j = (an * 10) | 0;
        tongue(ctx, ex, ey, an - 1.9 + (hh(j, 4) - 0.5) * 0.5, (3 + 4 * hh(j, 5)) * k * (0.85 + 0.25 * Math.sin(T.t * 0.05 + j)), 1.2 * k + 0.3, C, F * (0.4 + 0.6 * k), (hh(j, 6) - 0.5) * 1.4);
      }
      var hx = px + Math.cos(aH) * R, hy = py + Math.sin(aH) * R;
      curl14(ctx, hx - Math.cos(aH - 1.6) * 2, hy - Math.sin(aH - 1.6) * 2, 3.2, aH + T.t * 0.012, 1.3, 1.25, C, F * (1 - tk), 1);
      if (!low) curl14(ctx, px + Math.cos(aH - 1.2) * (R + 4), py + Math.sin(aH - 1.2) * (R + 4), 2.4, aH, 1.2, 0.9, D, F * (1 - tk), -1);
      if (r < 150) speed14(ctx, hx, hy, 3, 18, low ? 5 : 10, aH - 1.9, 0.9, C.ink, 0.55 * (1 - seg(r, 60, 150)), T.seed + 9, 0.6);
    }
    embers14(ctx, px + 4, py - 4, 18, r, 460, T.seed + 2, C, F, R * 1.6, 26, 0.9);
    // impact: hit-stop flash, a fan of fire tongues erupting off the ground, flung embers
    if (r > 95) {
      flash14(ctx, ix, iy, 9, seg(r, 95, 190), C, T.seed);
      var fk = env14(r, 100, 150, 200, 330);
      for (i = 0; i < (low ? 3 : 6); i++) { var fa = -1.57 + (i / ((low ? 3 : 6) - 1) - 0.5) * 1.9; tongue(ctx, gx + (i - 2.5) * 2.2, GROUND, fa, (6 + 7 * hh(i, 8)) * fk, 0.9 * fk + 0.15, C, F * fk, (hh(i, 9) - 0.5) * 1.6); }
      fling14(ctx, ix, iy, 12, r - 95, 420, T.seed + 4, -2.9, -0.3, 30, 80, 90, 0.9, C, F, 0);
    }
  }
  // Autumn Whirlwind (flame): two fire rings spin round the hero (behind-half drawn behind the body, front-half in front), scroll
  // curls ride the rings, burning leaves orbit, then the rings burst outward into a ring of flame tongues and a scorched circle.
  function s14Whirlwind(ctx, L, T) {
    var r = T.r, C = EL.flame, D = EL.flameD, F = T.fin, low = S14.low, i, front = L === 'front';
    var cx = T.ox, cy = T.chy + 1, spin = EASE.out(clamp01((r + 60) / 330)) * 12.6 - 1.57, burst = seg(r, 230, 330);
    if (!front && r > 200) { decal14(ctx, cx, GROUND, 18 * EASE.out(seg(r, 200, 300)), '#1a0a06', 0.45 * F, 5); ringE(ctx, cx, GROUND, 20 * EASE.out(seg(r, 200, 300)), 5, 0, 1.6, C.ink, 0.6 * F); cracks14(ctx, cx, GROUND, 18, 9, T.seed, C, 0.5 * F, 0.7 * F * (1 - seg(r, 300, 500))); }
    if (r < 0 && front) { charge14(ctx, T.tx, T.ty, T.A, C, T.seed, 9, 10); }
    if (r < 0 && !front) sigil14(ctx, cx, GROUND, 8 + 10 * T.A, 0.3, T.A * 3, C, T.A * 0.9, 8);
    ctx.save(); ctx.beginPath(); if (front) ctx.rect(cx - 80, cy, 160, 80); else ctx.rect(cx - 80, cy - 80, 160, 80); ctx.clip();
    if (r > -60 && burst < 1) {
      var ra = 1 - burst, R1 = 15 + 10 * EASE.out(burst), R2 = 21 + 12 * EASE.out(burst);
      pArc(cx, cy, R1, R1, spin - 3.4, spin, 0.36, low ? 24 : 44, 0.6, 8, T.t * 0.02); rib(ctx, 3.6 * ra + 0.4, 0.86, 0.2, C, F * ra, 1 | 8);
      pArc(cx, cy + 4, R2, R2, spin + 3.14 - 3, spin + 3.14, 0.4, low ? 22 : 40, 0.5, 7, 1); rib(ctx, 2.6 * ra + 0.3, 0.86, 0.2, D, F * ra, 1);
      var nT = low ? 4 : 9;
      for (i = 0; i < nT; i++) { var an = spin - i * 0.36, k = 1 - i / nT; tongue(ctx, cx + Math.cos(an) * R1, cy + Math.sin(an) * R1 * 0.36, -1.57 + Math.sin(an) * 0.4 - 0.3, (4 + 3 * hh(i, 3)) * k, 1.1 * k + 0.3, C, F * ra * k, (hh(i, 4) - 0.5)); }
      if (!low) for (i = 0; i < 2; i++) { var ca = spin - 0.4 - i * 3.14; curl14(ctx, cx + Math.cos(ca) * R2, cy + 4 + Math.sin(ca) * R2 * 0.4, 2.6, T.t * 0.02 + i, 1.2, 0.9, C, F * ra, 1); }
    }
    // burning leaves orbiting
    for (i = 0; i < (low ? 4 : 9); i++) {
      var la = spin * (0.8 + 0.1 * hh(i, 1)) + i * 0.7, lr = 17 + 8 * hh(i, 2) + 22 * burst, ly = cy - 4 + (hh(i, 3) - 0.5) * 18 - burst * 10;
      leaf14(ctx, cx + Math.cos(la) * lr, ly + Math.sin(la) * lr * 0.36, 1.6, la * 2, i & 1 ? EL.maple : C, F * seg(r, -60, 0) * (1 - burst * 0.6));
    }
    ctx.restore();
    if (front && r > 220) {
      var bk = env14(r, 230, 290, 330, 480);
      for (i = 0; i < (low ? 5 : 10); i++) { var ba = i * 6.2832 / (low ? 5 : 10) + 0.3, bx = cx + Math.cos(ba) * 22 * EASE.out(seg(r, 230, 320)), by = GROUND + Math.sin(ba) * 5; if (Math.sin(ba) < -0.2) continue; tongue(ctx, bx, by, -1.57 + Math.cos(ba) * 0.5, (5 + 5 * hh(i, 7)) * bk, 1.4 * bk + 0.2, C, F * bk, Math.cos(ba)); }
      inkRing(ctx, cx, GROUND, 8 + 26 * EASE.out(seg(r, 230, 360)), 2.5 + 6 * EASE.out(seg(r, 230, 360)), 0, 1.6 * (1 - seg(r, 230, 360)) + 0.3, C, F * (1 - seg(r, 230, 380)));
      flash14(ctx, cx + 8, cy, 10, seg(r, 230, 320), C, T.seed);
      embers14(ctx, cx, cy, 20, r - 230, 380, T.seed + 3, C, F, 40, 34, 1);
    }
  }
  // Acorn Quake (thunder): a storm cloud gathers over the slam point, three branching bolts strike with the blade, the ground
  // splits (glowing cracks), jagged rock spikes erupt, rocks fly, dust clouds roll and arcs keep crawling over the cracks.
  function s14Quake(ctx, L, T) {
    var r = T.r, C = EL.thunder, F = T.fin, low = S14.low, i, ix = T.ox, front = L === 'front';
    var cyl = -44, ck = seg(T.t, 0, T.c) * (1 - seg(r, 200, 380));
    if (!front) {
      if (ck > 0.02) cloud14(ctx, ix - 2, cyl, 6 + 8 * EASE.out(ck), EL.storm, 0.9 * ck * F, T.seed, 7);
      if (r < 0) sigil14(ctx, ix, GROUND, 6 + 12 * T.A, 0.3, -T.A * 3, C, T.A, 6);
      if (r > 0) { decal14(ctx, ix, GROUND, 14 + 6 * seg(r, 0, 80), '#1a1206', 0.5 * F, 7); cracks14(ctx, ix, GROUND, 30 * EASE.out(seg(r, 0, 90)), 9, T.seed, C, 0.9 * F, F * (0.5 + 0.5 * Math.sin(r * 0.08)) * (1 - seg(r, 250, 500))); }
      if (r > 90) for (i = 0; i < (low ? 2 : 4); i++) cloud14(ctx, ix + (i - 1.5) * 9 + 4, GROUND - 2 - seg(r, 90, 450) * 6, 2 + 2.2 * seg(r, 90, 300), EL.dust, 0.6 * F * (1 - seg(r, 330, 580)), T.seed + i * 3, 5);
      return;
    }
    if (r < 0) {   // crackle crawling along the blade
      charge14(ctx, T.tx, T.ty, T.A, C, T.seed, 8, 10);
      if (T.A > 0.3) bolt14(ctx, T.hx, T.hy, T.tx, T.ty, 6, 1.4, 0.5, T.seed + ((T.t / 50) | 0), C, T.A, 1);
      if (!low && ck > 0.3) bolt14(ctx, ix - 6, cyl + 3, ix + 3, cyl + 9, 5, 1.5, 0.45, T.seed + ((T.t / 40) | 0), C, ck, 0);
    }
    if (r >= 0) {
      for (i = 0; i < 3; i++) { var b0 = i * 30, bk = env14(r, b0, b0 + 10, b0 + 70, b0 + 100); if (bk > 0.02) bolt14(ctx, ix - 8 + i * 7, cyl + 4, ix - 1 + i * 1.5, GROUND - 1, low ? 7 : 11, 3, 1.6 - i * 0.3, T.seed + i * 13 + ((r / 33) | 0), C, F * bk, 4); }
      flash14(ctx, ix, GROUND - 4, 15, seg(r, 0, 120), C, T.seed);
      if (r < 140) speed14(ctx, ix, GROUND - 4, 8, 40, low ? 8 : 18, -1.57, 3.4, C.ink, 0.6 * (1 - seg(r, 40, 140)), T.seed + 5, 1);
      var sk = EASE.out(seg(r, 0, 70)) * (1 - seg(r, 280, 420));   // earth spikes
      for (i = 0; i < (low ? 3 : 6); i++) { var sx = ix + (i - 2.5) * 5.2 + (hh(i, 3) - 0.5) * 2, sh = (6 + 9 * hh(i, 4)) * sk * (1 - Math.abs(i - 2.5) * 0.12); crystal14(ctx, sx, GROUND + 0.5, sh * 1.2, 1.1 + 0.7 * hh(i, 5), -1.57 + (sx - ix) * 0.05, EL.stone, F); }
      inkRing(ctx, ix, GROUND, 6 + 34 * EASE.out(seg(r, 0, 160)), 2 + 8 * EASE.out(seg(r, 0, 160)), 0, 2 * (1 - seg(r, 0, 160)) + 0.3, C, F * (1 - seg(r, 60, 200)));
      fling14(ctx, ix, GROUND - 2, 12, r, 520, T.seed + 2, -2.8, -0.35, 50, 120, 260, 1.4, EL.rock, F, 2);
      embers14(ctx, ix, GROUND - 2, 16, r, 400, T.seed + 8, C, F, 34, 24, 0.8);
      if (r > 110 && !low) for (i = 0; i < 3; i++) { var aa = i * 2.1 + 0.4, ak = env14(r, 110 + i * 40, 120 + i * 40, 160 + i * 40, 200 + i * 40); if (ak > 0.02) bolt14(ctx, ix + Math.cos(aa) * 6, GROUND + Math.sin(aa) * 2, ix + Math.cos(aa) * 22, GROUND + Math.sin(aa) * 5, 5, 1.2, 0.4, T.seed + i + ((r / 40) | 0), C, ak * F, 0); }
    }
  }
  // Ember Uppercut (flame): a rising crescent and a double helix of fire scrolls climb a pillar of curling tongues; it bursts at the
  // top in a starburst and rains embers, leaving a scorch and smoke curls.
  function s14Uppercut(ctx, L, T) {
    var r = T.r, C = EL.flame, D = EL.flameD, F = T.fin, low = S14.low, i, bx = Math.max(T.cx, T.bx1 + 5), front = L === 'front';
    var top = -56, grow = EASE.out(seg(r, -20, 150)), yTop = GROUND + (top - GROUND) * grow, dis = seg(r, 230, 420);
    var yBot = GROUND + (top - GROUND) * dis;
    if (!front) {
      if (r < 0) sigil14(ctx, bx, GROUND, 5 + 7 * T.A, 0.3, T.A * 4, C, T.A, 6);
      if (r > 0) { decal14(ctx, bx, GROUND, 9, '#1a0a06', 0.5 * F, 2); cracks14(ctx, bx, GROUND, 13, 6, T.seed, C, 0.7 * F, 0.8 * F * (1 - seg(r, 200, 400))); }
      if (r > -20 && grow > 0.05 && dis < 1) { pLine(bx, yBot, bx, yTop, low ? 18 : 34, 6.5, 13, T.t * 0.025 + 3.14, 1, 0, 1); rib(ctx, 2.4, 0.5, 0.2, D, F, 1); }
      if (r > 200 && !low) for (i = 0; i < 3; i++) curl14(ctx, bx + (i - 1) * 6, GROUND - 6 - seg(r, 200, 560) * 20 - i * 4, 2.5 + i * 0.5, T.t * 0.01 + i, 1.1, 0.8, EL.smoke, 0.8 * F * (1 - seg(r, 400, 590)), i & 1 ? 1 : -1);
      return;
    }
    if (r < 0) { charge14(ctx, T.tx, T.ty, T.A, C, T.seed, 10, 11); speed14(ctx, T.tx, T.ty, 3, 16, low ? 4 : 8, 1.57, 1.2, C.ink, 0.5 * T.A, T.seed, 0.6); }
    if (r > -20 && dis < 1) {
      pLine(bx, yBot, bx, yTop, low ? 18 : 34, 6.5, 13, T.t * 0.025, 1, 0, 1); rib(ctx, 3, 0.5, 0.2, C, F, 1 | 8);
      var hk = EASE.out(seg(r, -20, 110)), aH = 2.2 - 3.9 * hk;   // rising crescent
      pArc(bx - 7, -16, 17, 18, Math.min(2.2, aH + 2.4), aH, 1, low ? 18 : 30, 0.4, 6, 0); rib(ctx, 4.2, 0.85, 0.2, C, F * (1 - dis), 1);
      for (i = 0; i < (low ? 4 : 9); i++) { var yy = yBot + (yTop - yBot) * (i + 0.5) / (low ? 4 : 9), side = i & 1 ? 1 : -1; tongue(ctx, bx + side * 3, yy, -1.57 + side * 0.6, (4 + 3 * hh(i, 2)) * (0.8 + 0.3 * Math.sin(T.t * 0.04 + i)), 1.3, C, F * (1 - dis), side * 0.8); }
      if (!low) curl14(ctx, bx + 4, yTop + 4, 3.2, T.t * 0.02, 1.3, 1.1, C, F * (1 - dis), 1);
    }
    if (r > 120) {
      flash14(ctx, bx, top, 11, seg(r, 120, 230), C, T.seed);
      fling14(ctx, bx, top, 14, r - 120, 470, T.seed + 2, -2.8, -0.3, 30, 90, 140, 0.9, C, F, 0);
      embers14(ctx, bx, top + 20, 18, r - 120, 460, T.seed + 3, C, F, 26, -30, 0.9);
    }
  }
  // Acorn Aegis (thunder): a hex shield of gold plates assembles in front with crackling arcs between them; the counter blasts the
  // plates out as spinning shards, throws radial bolts and a barrier dome, and leaves gold cracks and floating sparks.
  var HEXO = [0, 0, 1, 0, 0.5, 0.866, -0.5, 0.866, -1, 0, -0.5, -0.866, 0.5, -0.866];
  function hex14(ctx, x, y, r, rot, C, a) {
    if (!(a > 0.02) || !(r > 0.2)) return; var i, pass;
    ga(ctx, a);
    for (pass = 0; pass < 4; pass++) {
      if (pass === 3 && S14.low) break;
      var k = pass === 0 ? r + 0.6 : pass === 1 ? r : pass === 2 ? r * 0.72 : r * 0.36;
      ctx.fillStyle = pass === 0 ? C.ink : pass === 1 ? C.dark : pass === 2 ? C.mid : C.hi; ctx.beginPath();
      for (i = 0; i < 6; i++) { var an = rot + i * 1.0472 + 0.5236, px = x + Math.cos(an) * k - (pass === 3 ? r * 0.2 : 0), py = y + Math.sin(an) * k - (pass === 3 ? r * 0.25 : 0); if (!i) ctx.moveTo(px, py); else ctx.lineTo(px, py); }
      ctx.closePath(); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  function s14Aegis(ctx, L, T) {
    var r = T.r, C = EL.thunder, G = EL.gold, F = T.fin, low = S14.low, i, front = L === 'front';
    var sx = Math.max(T.ox + 4, T.bx1 + 9), sy = T.chy - 3, hr = 4.4;
    if (!front) {
      if (r > 0) { cracks14(ctx, sx, GROUND, 24 * EASE.out(seg(r, 0, 90)), 8, T.seed, G, 0.8 * F, 0.9 * F * (1 - seg(r, 200, 450))); }
      if (r > 0) { var dk = EASE.out(seg(r, 0, 150)), da = F * (1 - seg(r, 150, 420)); pArc(sx - 2, GROUND, 30 * dk, 30 * dk, -3.1, -0.04, 0.95, low ? 20 : 36, 0, 0, 0); rib(ctx, 1.6, 0.5, 0.2, C, da, 1 | 4); }
      if (r < 0) sigil14(ctx, sx, GROUND, 6 + 8 * T.A, 0.3, T.A * 2, G, T.A, 6);
      return;
    }
    if (r < 0) charge14(ctx, T.tx, T.ty, T.A, C, T.seed, 8, 9);
    if (r < 40) {   // assemble
      var ak = 1 - seg(r, 0, 40);
      for (i = 0; i < 7; i++) {
        var gi = clamp01((T.A - i * 0.08) * 2.2), hx = sx + HEXO[i * 2] * hr * 1.55 * 0.62, hy = sy + HEXO[i * 2 + 1] * hr * 1.55;
        hex14(ctx, hx, hy, hr * EASE.out(gi), 0, G, ak * gi * F);
      }
      if (T.A > 0.4) for (i = 1; i < 7; i++) if (hh(i, (T.t / 45) | 0) > 0.5) bolt14(ctx, sx, sy, sx + HEXO[i * 2] * hr * 0.96, sy + HEXO[i * 2 + 1] * hr * 1.55, 4, 0.9, 0.35, T.seed + i + ((T.t / 45) | 0), C, ak * T.A, 0);
    }
    if (r >= 0) {
      var ek = EASE.out(seg(r, 0, 260));
      for (i = 0; i < 7; i++) {   // the plates blow out as spinning shards
        var dx = HEXO[i * 2], dy = HEXO[i * 2 + 1] - (i ? 0 : 0.3), dl = Math.sqrt(dx * dx + dy * dy) || 1, d = 34 * ek;
        hex14(ctx, sx + dx / dl * d + dx * hr * 0.96, sy + dy / dl * d * 0.8 + dy * hr * 1.55 + 40 * ek * ek * 0.3, hr * (1 - 0.6 * ek), r * 0.02 * (i & 1 ? 1 : -1), G, F * (1 - seg(r, 120, 300)));
      }
      for (i = 0; i < (low ? 4 : 8); i++) { var ba = i * 6.2832 / (low ? 4 : 8) + 0.2, bk = env14(r, 0, 15, 90, 150); if (bk > 0.02) bolt14(ctx, sx, sy, sx + Math.cos(ba) * 30, sy + Math.sin(ba) * 24, 7, 2, 1, T.seed + i * 7 + ((r / 35) | 0), C, F * bk, 2); }
      flash14(ctx, sx, sy, 14, seg(r, 0, 120), C, T.seed);
      inkRing(ctx, sx, sy, 6 + 30 * ek, 6 + 26 * ek, 0, 1.8 * (1 - ek) + 0.3, C, F * (1 - seg(r, 60, 240)));
      fling14(ctx, sx, sy, 14, r, 420, T.seed + 2, -3.14, 3.14, 40, 110, 120, 1, G, F, 0);
      embers14(ctx, sx, sy + 10, 16, r - 100, 460, T.seed + 3, G, F, 40, 30, 0.8);
    }
  }
  // ---------------------------------------------------------------- v14 skills: MAGE (water / mist / moon)
  // Arcane Bloom (water): a water sigil turns under the target, then a geyser of twisting wave ribbons erupts with a foam crest
  // while seven wave petals unfurl around it like a lotus, each ending in a foam curl; spray beads fly, ripples and mist linger.
  function s14Bloom(ctx, L, T) {
    var r = T.r, C = EL.water, W = EL.foam, F = T.fin, low = S14.low, i, bx = T.ox, front = L === 'front';
    var gk = EASE.out(seg(r, 0, 150)), fall = seg(r, 230, 420), top = GROUND - 56 * gk * (1 - fall * 0.85);
    if (!front) {
      sigil14(ctx, bx, GROUND, 8 + 12 * EASE.out(T.A), 0.3, T.t * 0.004, C, F * (r < 0 ? T.A : 1 - seg(r, 120, 320)), 8);
      if (r > 0) for (i = 0; i < 3; i++) { var rk = seg(r, i * 70, i * 70 + 300); inkRing(ctx, bx, GROUND, 6 + 30 * rk, 1.6 + 7 * rk, 0, 0.8, C, F * (1 - rk) * 0.9); }
      if (r > 0 && gk > 0.05) { pLine(bx, GROUND, bx, top, low ? 16 : 30, 3.6, 11, T.t * 0.03 + 2, 1, 0, 1); rib(ctx, 4.6, 0.3, 0.15, C, F, 4); }
      for (i = 0; i < 7; i += 2) wavePetal(ctx, bx, i, r, F, C, W, low);
      if (r > 200 && !low) for (i = 0; i < 4; i++) cloud14(ctx, bx + (i - 1.5) * 8, GROUND - 2 - seg(r, 200, 560) * 6, 3 + 2 * seg(r, 200, 400), EL.mist, 0.75 * F * (1 - seg(r, 400, 590)), T.seed + i * 7, 5);
      return;
    }
    if (r < 0) { charge14(ctx, T.tx, T.ty, T.A, C, T.seed, 10, 12); for (i = 0; i < (low ? 3 : 6); i++) { var oa = T.t * 0.01 + i * 1.047; bead14(ctx, T.tx + Math.cos(oa) * 6 * (1 - T.A * 0.5), T.ty + Math.sin(oa) * 3.5, 0.9, C, T.A); } }
    release14(ctx, T.cx, T.cy, r, C, T.seed + 1, 0.3);
    if (r > 0 && gk > 0.05) {
      pLine(bx, GROUND, bx, top, low ? 16 : 30, 3.6, 11, T.t * 0.03, 1, 0, 1); rib(ctx, 3.4, 0.35, 0.18, C, F, 1 | 8);
      if (!low) { pLine(bx + 1, GROUND, bx + 1, top + 3, 24, 2.4, 15, T.t * 0.03 + 1.5, 1, 0, 1); rib(ctx, 1.6, 0.4, 0.2, W, F, 16); }
      curl14(ctx, bx - 3, top + 1, 3.6, T.t * 0.015 + 3, 1.3, 1.3, W, F * (1 - fall), -1); curl14(ctx, bx + 3.5, top + 2, 3, T.t * 0.015, 1.3, 1.1, W, F * (1 - fall), 1);
      flash14(ctx, bx, top, 9, seg(r, 60, 170), C, T.seed);
    }
    for (i = 1; i < 7; i += 2) wavePetal(ctx, bx, i, r, F, C, W, low);
    if (r > 40) { fling14(ctx, bx, top, 16, r - 40, 520, T.seed + 1, -2.9, -0.25, 30, 90, 160, 1.6, C, F, 1); fling14(ctx, bx, GROUND - 4, 10, r - 60, 420, T.seed + 2, -2.8, -0.35, 25, 60, 140, 1.2, W, F, 1); }
  }
  function wavePetal(ctx, bx, i, r, F, C, W, low) {
    if (low && (i % 2)) return;
    var t0 = 20 + i * 18, k = EASE.out(seg(r, t0, t0 + 130)); if (k <= 0.02) return;
    var side = i & 1 ? 1 : -1, spr = 0.4 + (i >> 1) * 0.25, h = 18 + 6 * hh(i, 4), ex = bx + side * (8 + spr * 12), ey = GROUND - h * (1 - spr * 0.5);
    var dk = 1 - seg(r, 300, 470);
    pQuad(bx + side * 1.5, GROUND, bx + side * (2 + spr * 3), GROUND - h, ex, ey, low ? 14 : 24, 0, k, 0, 0, 0);
    rib(ctx, 2.6, 0.35, 0.2, C, F * dk, side < 0 ? 2 : 0);
    if (k > 0.8) { var q = qpt(bx + side * 1.5, GROUND, bx + side * (2 + spr * 3), GROUND - h, ex, ey, 1); curl14(ctx, q.x + side * 1.5, q.y + 1.5, 2.2, r * 0.01 + (side > 0 ? 3.14 : 0), 1.2, 0.9, W, F * dk * (k - 0.8) * 5, side); }
  }
  // Acorn Meteor (moon fire): a rune target, a cracked rock trailing violet fire scrolls and debris, then a crater with a lava glow,
  // a fire ring of tongues, flying rocks, shock rings and smoke.
  function s14Meteor(ctx, L, T) {
    var r = T.r, C = EL.moonF, Lv = EL.lava, F = T.fin, low = S14.low, i, tx = T.ox, front = L === 'front', fallMs = 160;
    var k = clamp01(r / fallMs), e = k * k, sx0 = tx - 28, sy0 = -72, mx = sx0 + (tx - sx0) * e, my = sy0 + (GROUND - 4 - sy0) * e, ia = r - fallMs;
    if (!front) {
      sigil14(ctx, tx, GROUND, 10 + 10 * EASE.out(seg(T.t, 0, T.c + 60)), 0.3, -T.t * 0.004, EL.moon, F * (1 - seg(ia, 0, 60)), 6);
      if (ia > 0) {
        var ck = EASE.out(seg(ia, 0, 60)), ca = F;
        decal14(ctx, tx, GROUND, 20 * ck, '#120608', 0.8 * ca, 11);
        lit(ctx); softDot(ctx, tx, GROUND, 13 * ck, Lv.mid, 0.6 * ca * (0.8 + 0.2 * Math.sin(T.t * 0.03))); unlit(ctx);
        ga(ctx, ca); ctx.fillStyle = Lv.dark; ctx.beginPath(); ctx.ellipse(tx, GROUND, 13 * ck, 3.2 * ck, 0, 0, 6.2832); ctx.fill();
        ctx.fillStyle = Lv.mid; ctx.beginPath(); ctx.ellipse(tx, GROUND - 0.3, 9 * ck, 2.1 * ck, 0, 0, 6.2832); ctx.fill();
        ctx.fillStyle = Lv.hi; ctx.beginPath(); ctx.ellipse(tx - 1, GROUND - 0.5, 4.5 * ck, 1 * ck, 0, 0, 6.2832); ctx.fill(); ctx.globalAlpha = 1;
        cracks14(ctx, tx, GROUND, 26 * ck, 9, T.seed, Lv, 0.8 * ca, 0.9 * ca);
        for (i = 0; i < (low ? 4 : 9); i++) { var ra = i * 0.698 + 0.2; if (Math.sin(ra) > 0) continue; rock14(ctx, tx + Math.cos(ra) * 15 * ck, GROUND + Math.sin(ra) * 3.6 * ck, 1.6 + hh(i, 3), i, T.seed + i, EL.rock, ca, null); }
        if (!low) for (i = 0; i < 4; i++) cloud14(ctx, tx + (i - 1.5) * 9, GROUND - 6 - seg(ia, 60, 400) * 14, 4 + 3 * seg(ia, 40, 300), EL.smoke, 0.8 * F * (1 - seg(ia, 250, 440)), T.seed + i * 3, 6);
      }
      return;
    }
    if (r < 0) { charge14(ctx, T.tx, T.ty, T.A, EL.moon, T.seed, 10, 12); lit(ctx); softDot(ctx, sx0, sy0, 10 * T.A, C.mid, 0.6 * T.A); unlit(ctx); }
    release14(ctx, T.cx, T.cy, r, EL.moon, T.seed + 1, -1.2);
    if (r >= 0 && k < 1) {
      var ang = Math.atan2(GROUND - 4 - sy0, tx - sx0), bx = -Math.cos(ang), by = -Math.sin(ang);
      for (i = 0; i < (low ? 2 : 3); i++) {   // fire-scroll tail
        var tl = 34 + i * 10;
        pLine(mx + bx * tl, my + by * tl, mx, my, low ? 14 : 26, 2.6 + i, 9 + i * 3, T.t * 0.03 + i * 2, 1, 0, 1); rib(ctx, 6 - i * 1.6, 0.85, 0.2, i === 1 ? EL.moon : C, F * (1 - i * 0.15), i === 0 ? 1 | 8 : 0);
      }
      for (i = 0; i < (low ? 3 : 7); i++) { var tt = 6 + i * 4.5; tongue(ctx, mx + bx * tt + (hh(i, 2) - 0.5) * 6, my + by * tt + (hh(i, 3) - 0.5) * 6, ang + 3.14 + (hh(i, 4) - 0.5) * 0.6, 5 + 3 * hh(i, 5), 1.3, C, F, (hh(i, 6) - 0.5) * 1.5); }
      for (i = 0; i < (low ? 3 : 8); i++) { var dd = 8 + 30 * hh(i, 7) + ((r * 0.05 + i * 3) % 6); rock14(ctx, mx + bx * dd + (hh(i, 8) - 0.5) * 9, my + by * dd + (hh(i, 9) - 0.5) * 9, 0.7 + 0.8 * hh(i, 10), r * 0.02 + i, T.seed + i, EL.rock, F, i & 1 ? Lv.hi : null); }
      speed14(ctx, mx, my, 10, 46, low ? 5 : 11, ang + 3.14, 0.5, C.ink, 0.5, T.seed + 3, 0.8);
      lit(ctx); softDot(ctx, mx, my, 14, C.mid, 0.55); unlit(ctx);
      rock14(ctx, mx, my, 7.5, r * 0.012, T.seed + 99, EL.rock, 1, Lv.hi);
      if (!low) { curl14(ctx, mx + bx * 6 - by * 6, my + by * 6 + bx * 6, 2.6, T.t * 0.02, 1.2, 1, C, F, 1); curl14(ctx, mx + bx * 8 + by * 6, my + by * 8 - bx * 6, 2.2, T.t * 0.02 + 2, 1.2, 0.9, EL.moon, F, -1); }
    }
    if (ia >= 0) {
      flash14(ctx, tx, GROUND - 5, 18, seg(ia, 0, 120), Lv, T.seed);
      if (ia < 120) speed14(ctx, tx, GROUND - 5, 10, 46, low ? 8 : 18, -1.57, 3.6, C.ink, 0.6 * (1 - seg(ia, 30, 120)), T.seed + 7, 1);
      var fk = env14(ia, 0, 40, 160, 300);
      for (i = 0; i < (low ? 4 : 8); i++) { var fa = -1.57 + (i / ((low ? 4 : 8) - 1) - 0.5) * 2; tongue(ctx, tx + (i - 3.5) * 2.6, GROUND, fa, (9 + 11 * hh(i, 12)) * fk, 1.15 * fk + 0.15, i & 1 ? Lv : C, F * fk, (hh(i, 13) - 0.5) * 1.6); }
      inkRing(ctx, tx, GROUND, 6 + 44 * EASE.out(seg(ia, 0, 170)), 2 + 10 * EASE.out(seg(ia, 0, 170)), 0, 2.2 * (1 - seg(ia, 0, 170)) + 0.3, Lv, F * (1 - seg(ia, 60, 200)));
      fling14(ctx, tx, GROUND - 3, 14, ia, 480, T.seed + 2, -2.8, -0.35, 50, 130, 280, 1.5, EL.rock, F, 2);
      embers14(ctx, tx, GROUND - 4, 22, ia, 420, T.seed + 4, Lv, F, 34, 34, 1);
    }
  }
  // Leaf Spirit Barrage (mist): five little mist spirits with faces gather round the staff, then dart out on curving paths, each
  // trailing a mist ribbon, and pop into cel mist puffs with spirit sparks; tiny wisps float up afterwards.
  var WP = { x: 0, y: 0, a: 0 };
  function wispAt(T, i, rr) {   // spirit i at release time rr (ms) -> WP
    var ox = T.cx - 3, oy = T.cy + 1, oa = i * 1.2566 + T.t * 0.009, orx = ox + Math.cos(oa) * 8, ory = oy + Math.sin(oa) * 5;
    var t0 = i * 24, k = clamp01((rr - t0) / 170);
    if (k <= 0) { WP.x = orx; WP.y = ory; WP.a = oa + 1.57; return 0; }
    var e = EASE.io(k), txx = T.ox + 4 + i * 6, tyy = GROUND - 4 - (i % 3) * 8, cxx = (orx + txx) * 0.5 + (i & 1 ? 6 : -2), cyy = Math.min(ory, tyy) - 18 - i * 3;
    var m = 1 - e; WP.x = m * m * orx + 2 * m * e * cxx + e * e * txx; WP.y = m * m * ory + 2 * m * e * cyy + e * e * tyy;
    WP.a = Math.atan2(2 * m * (cyy - ory) + 2 * e * (tyy - cyy), 2 * m * (cxx - orx) + 2 * e * (txx - cxx));
    return k;
  }
  function s14Spirits(ctx, L, T) {
    var r = T.r, C = EL.mist, F = T.fin, low = S14.low, i, j, front = L === 'front', n = low ? 3 : 5;
    if (!front) {
      if (r > 120) for (i = 0; i < n; i++) { var tx = T.ox + 4 + i * 6; decal14(ctx, tx, GROUND, 4, '#8a96b8', 0.35 * F * (1 - seg(r, 300, 560)), i); }
      return;
    }
    if (r < 0) charge14(ctx, T.tx, T.ty, T.A, EL.moon, T.seed, 8, 10);
    release14(ctx, T.cx, T.cy, r, C, T.seed + 1, -0.6);
    for (i = 0; i < n; i++) {
      var app = clamp01((T.A - i * 0.12) * 2.5), k = wispAt(T, i, r), hx = WP.x, hy = WP.y, ha = WP.a;
      if (k >= 1) {   // burst
        var bt = r - (i * 24 + 170), bk = seg(bt, 0, 220);
        if (bt < 0) continue;
        cloud14(ctx, hx, hy - bk * 4, 2.5 + 4 * EASE.out(bk), C, F * (1 - seg(bt, 120, 300)), T.seed + i * 9, 5);
        flash14(ctx, hx, hy, 6, seg(bt, 0, 110), EL.moon, T.seed + i);
        fling14(ctx, hx, hy, 8, bt, 360, T.seed + i * 5, -3.1, 0, 20, 60, 30, 0.8, EL.moon, F, 0);
        if (!low) for (j = 0; j < 2; j++) wisp14(ctx, hx + (j - 0.5) * 6 + Math.sin(bt * 0.01 + j) * 2, hy - 4 - bt * 0.04, 0.8, -1.57, C, F * (1 - seg(bt, 150, 380)) * seg(bt, 60, 120), false);
        continue;
      }
      // mist trail: the path a moment ago
      var tn = low ? 8 : 16;
      if (k > 0) {
        for (j = 0; j < tn; j++) { wispAt(T, i, r - (tn - 1 - j) * 9); SX[j] = WP.x; SY[j] = WP.y; } SN = tn;
        rib(ctx, 1.4, 0.85, 0.3, C, F, 8);
      } else if (app > 0.05) { pArc(T.cx - 3, T.cy + 1, 8, 8, i * 1.2566 + T.t * 0.009 - 1.4, i * 1.2566 + T.t * 0.009, 0.62, 12, 0, 0, 0); rib(ctx, 1.2, 0.9, 0.2, C, app * F, 16); }
      wispAt(T, i, r);
      wisp14(ctx, WP.x, WP.y, 2.3 * (k > 0 ? 1 : app), WP.a, C, F * (k > 0 ? 1 : app), k > 0.85);
    }
  }
  // Frostleaf Bloom (ice): a frost sigil and snowflake charge, then clusters of faceted crystals erupt along the ground in sequence,
  // a frost patch spreads under them, the last cluster flashes, then everything shatters into shards, snow and mist.
  function s14Frost(ctx, L, T) {
    var r = T.r, C = EL.ice, F = T.fin, low = S14.low, i, j, front = L === 'front', x0 = T.ox - 12, shat = seg(r, 250, 300);
    if (!front) {
      sigil14(ctx, T.ox, GROUND, 8 + 10 * T.A, 0.3, T.t * 0.003, C, F * (r < 0 ? T.A : 1 - seg(r, 80, 260)), 6);
      if (r > 0) { var pk = EASE.out(seg(r, 0, 160)); decal14(ctx, x0 + 18 * pk, GROUND, 4 + 20 * pk, '#d8f2ff', 0.6 * F, 9); decal14(ctx, x0 + 18 * pk, GROUND, 2 + 14 * pk, '#9fd6f5', 0.6 * F, 10); cracks14(ctx, x0 + 22, GROUND, 18 * pk, 6, T.seed, C, 0.5 * F, 0.8 * F); }
      if (r > 220 && !low) for (i = 0; i < 4; i++) cloud14(ctx, x0 + 6 + i * 9, GROUND - 4 - seg(r, 220, 560) * 6, 3 + 3 * seg(r, 220, 400), EL.mist, 0.7 * F * (1 - seg(r, 420, 590)), T.seed + i, 5);
      return;
    }
    if (r < 0) { charge14(ctx, T.tx, T.ty, T.A, C, T.seed, 10, 11); for (i = 0; i < 6; i++) { var sa = i * 1.047 + T.t * 0.004; ctx.strokeStyle = C.ink; ctx.lineWidth = 0.8; ga(ctx, T.A); ln14(ctx, T.tx, T.ty, T.tx + Math.cos(sa) * 5 * T.A, T.ty + Math.sin(sa) * 5 * T.A); ctx.strokeStyle = C.hi; ctx.lineWidth = 0.35; ln14(ctx, T.tx, T.ty, T.tx + Math.cos(sa) * 5 * T.A, T.ty + Math.sin(sa) * 5 * T.A); } ctx.globalAlpha = 1; }
    release14(ctx, T.cx, T.cy, r, C, T.seed + 1, 0.4);
    if (r >= 0 && shat < 1) {
      for (j = 0; j < 4; j++) {
        var t0 = j * 38, gk = EASE.out(seg(r, t0, t0 + 70)), cx = x0 + 6 + j * 8.5, nc = low ? 2 : 3 + (j >> 1), sz = 0.7 + j * 0.28;
        for (i = 0; i < nc; i++) { var ang = -1.57 + (i - (nc - 1) / 2) * 0.42 + (hh(i, j) - 0.5) * 0.3, h = (8 + 9 * hh(i + 4, j)) * sz * gk; crystal14(ctx, cx + (i - (nc - 1) / 2) * 2.2, GROUND + 0.5, h * (1 - shat), (1.8 + hh(i, j + 9)) * sz, ang, C, F * (1 - shat)); }
        if (gk > 0 && gk < 1 && !low) fling14(ctx, cx, GROUND - 2, 4, r - t0, 260, T.seed + j, -2.6, -0.5, 20, 50, 80, 0.6, C, F, 0);
      }
      var gl = seg(r, 160, 250); if (gl > 0 && !low) for (i = 0; i < 5; i++) star14(ctx, x0 + 8 + i * 6 + hh(i, 1) * 4, GROUND - 6 - hh(i, 2) * 12, 2.4 * (1 - Math.abs(gl * 5 - i) / 2.5), 0.4, C.core, F);
    }
    if (r > 140) flash14(ctx, x0 + 32, GROUND - 10, 11, seg(r, 140, 250), C, T.seed);
    if (r > 250) { flash14(ctx, x0 + 18, GROUND - 8, 9, seg(r, 250, 340), C, T.seed + 3); fling14(ctx, x0 + 20, GROUND - 8, 22, r - 250, 330, T.seed + 5, -3.0, -0.1, 40, 110, 150, 1.4, C, F, 0); }
    if (r > 0) embers14(ctx, x0 + 18, GROUND - 2, 16, r, 520, T.seed + 9, C, F, 40, -12, 0.6);
  }
  // Gravity Vortex (moon): an ink core with a violet rim and three spiral arms of moon brush strokes studded with little crescent
  // blades drag leaves and rocks inward, implode, then blow out a ring of spinning crescents.
  function s14Vortex(ctx, L, T) {
    var r = T.r, C = EL.moon, F = T.fin, low = S14.low, i, j, front = L === 'front', vx = T.ox, vy = -18, ex = seg(r, 185, 240), spinA = T.t * 0.012;
    var form = EASE.out(seg(r, -40, 120)), imp = seg(r, 150, 185);
    if (!front) {
      sigil14(ctx, vx, GROUND, 8 + 12 * T.A, 0.3, -T.t * 0.004, C, F * (r < 0 ? T.A : 1 - seg(r, 200, 320)), 7);
      if (r > 185) { decal14(ctx, vx, GROUND, 18, '#1a0a2a', 0.45 * F, 4); inkRing(ctx, vx, GROUND, 22 * EASE.out(ex), 5 * EASE.out(ex), 0, 1, C, F * (1 - seg(r, 260, 440))); }
      if (form > 0 && ex < 1) { lit(ctx); softDot(ctx, vx, vy, 26 * form, C.dark, 0.6 * (1 - ex)); unlit(ctx); }
      return;
    }
    if (r < 0) charge14(ctx, T.tx, T.ty, T.A, C, T.seed, 10, 12);
    release14(ctx, T.cx, T.cy, r, C, T.seed + 1, 0);
    if (form > 0 && ex < 1) {
      var sc = form * (1 - imp * 0.6) * (1 - ex);
      for (j = 0; j < 3; j++) {
        var a0 = spinA * -1 + j * 2.094;
        pArc(vx, vy, 27 * sc, 3 * sc, a0, a0 + 3.6, 0.72, low ? 18 : 32, 0, 0, 0); rib(ctx, 3.4 * sc + 0.3, 0.55, 0.22, C, F, (j === 0 ? 1 : 0) | 8);
        if (!low) for (i = 1; i < 4; i++) { var aa = a0 + i * 0.9, rr = 27 * sc * (1 - i * 0.22); moon14(ctx, vx + Math.cos(aa) * rr, vy + Math.sin(aa) * rr * 0.72, 1.6 * sc + 0.3, aa + 1.57, C, F); }
      }
      for (i = 0; i < (low ? 6 : 14); i++) {   // debris pulled in
        var k = (hh(i, 3) + r * 0.0035) % 1, pr = 34 * (1 - EASE.in(k)) * sc + 2, pa = hh(i, 4) * 6.28 - k * 5 - spinA, px = vx + Math.cos(pa) * pr, py = vy + Math.sin(pa) * pr * 0.72;
        if (i % 3 === 0) rock14(ctx, px, py, 0.9, pa, T.seed + i, EL.rock, F * (1 - k * 0.5), null); else leaf14(ctx, px, py, 1.4, pa + 1.57, i & 1 ? EL.leaf : EL.maple, F * (1 - k * 0.5));
      }
      var cr = (5 - 3 * imp) * form;
      ga(ctx, F); ctx.fillStyle = C.mid; ctx.beginPath(); ctx.arc(vx, vy, cr + 1.1, 0, 6.2832); ctx.fill(); ctx.fillStyle = C.ink; ctx.beginPath(); ctx.arc(vx, vy, cr, 0, 6.2832); ctx.fill();
      if (!low) { ctx.strokeStyle = C.hi; ctx.lineWidth = 0.4; ctx.beginPath(); ctx.arc(vx, vy, cr + 0.5, spinA, spinA + 2); ctx.stroke(); }
      ctx.globalAlpha = 1;
    }
    if (r > 180) {
      flash14(ctx, vx, vy, 14, seg(r, 180, 280), C, T.seed);
      var ok = EASE.out(seg(r, 185, 330));
      for (i = 0; i < (low ? 6 : 12); i++) { var ma = i * 6.2832 / (low ? 6 : 12) + 0.2, md = 6 + 26 * ok; moon14(ctx, vx + Math.cos(ma) * md, vy + Math.sin(ma) * md * 0.8, 2.6 * (1 - ok * 0.5), ma + r * 0.02, C, F * (1 - seg(r, 300, 440))); }
      inkRing(ctx, vx, vy, 4 + 34 * ok, 4 + 27 * ok, 0, 2 * (1 - ok) + 0.3, C, F * (1 - seg(r, 240, 380)));
      speed14(ctx, vx, vy, 6, 44, low ? 8 : 16, 0, 6.28, C.ink, 0.5 * (1 - seg(r, 190, 290)), T.seed + 4, 0.9);
      embers14(ctx, vx, vy + 8, 18, r - 190, 360, T.seed + 6, C, F, 50, 20, 0.8);
    }
  }
  // ---------------------------------------------------------------- v14 skills: ARCHER (wind / flower)
  // Piercing Gale (wind): no beam. Three arrows fan out, each wrapped in a spiralling wind drill of gust ribbons with ring pulses
  // along its path and leaves caught in the draft; at the end of the run the air tears open in a jagged crescent shockwave.
  function s14Gale(ctx, L, T) {
    var r = T.r, C = EL.wind, F = T.fin, low = S14.low, i, j, front = L === 'front', mx = T.cx, my = T.cy, D = 36;
    var fk = EASE.out(seg(r, 0, 130)), dis = seg(r, 200, 420);
    if (!front) {
      if (r > 0) for (j = 0; j < 3; j++) for (i = 1; i <= 3; i++) { var s = i / 4, pk = seg(r, s * 130, s * 130 + 200), an = (j - 1) * 0.12; if (pk > 0 && pk < 1) inkRing(ctx, mx + Math.cos(an) * D * s, my + Math.sin(an) * D * s, 1 + 1.5 * pk, 3.5 + 4 * pk, an, 0.6, C, F * (1 - pk) * (j === 1 ? 1 : 0.6)); }
      return;
    }
    if (r < 0) { charge14(ctx, T.tx, T.ty, T.A, C, T.seed, 10, 13); for (i = 0; i < (low ? 1 : 3); i++) curl14(ctx, T.tx - 5 + i * 2, T.ty - 4 + i * 4, 3 * (1 - T.A * 0.5), T.t * 0.02 + i * 2, 1.2, 0.8, C, T.A * 0.9, 1); }
    if (r >= 0) {
      release14(ctx, mx, my, r, C, T.seed + 1, 0);
      for (j = 0; j < 3; j++) {
        if (low && j !== 1) continue;
        var an = (j - 1) * 0.12, ex = mx + Math.cos(an) * D * fk, ey = my + Math.sin(an) * D * fk, s0 = dis;
        var sl = Math.max(s0, 1 - 20 / Math.max(20, D * fk));   // a short drill sleeve wrapped round the arrow, not a beam
        for (i = 0; i < (j === 1 ? 2 : 1); i++) {
          pLine(mx, my, ex, ey, low ? 12 : 22, 2.4 + (j === 1 ? 0.8 : 0), 30, T.t * 0.04 + i * 3.14 + j, 3, sl, 1);
          rib(ctx, j === 1 ? 1.25 : 0.95, 0.75, 0.25, i ? EL.leaf : C, F * (1 - dis), (i === 0 ? 8 : 0) | (i & 1 ? 2 : 0));
        }
        if (!low) for (i = 1; i <= 3; i++) { var cs = i * 0.22; if (cs < fk * 0.9) curl14(ctx, mx + Math.cos(an) * D * cs, my + Math.sin(an) * D * cs + (i & 1 ? -2.5 : 2.5), 1.6, T.t * 0.02 + i + j, 1.1, 0.55, C, F * (1 - dis) * (1 - seg(r, 60 + i * 30, 260 + i * 30)), i & 1 ? 1 : -1); }
        if (fk < 1) arrow14(ctx, ex, ey, an, 9, C, F, 1.5);
        else if (r < 250) arrow14(ctx, ex + (r - 130) * 0.02, ey, an, 9, C, F * (1 - seg(r, 130, 250)), 1.5);
      }
      for (i = 0; i < (low ? 3 : 7); i++) { var lk = clamp01(fk - hh(i, 2) * 0.3), la = T.t * 0.02 + i * 0.9, ld = D * lk; leaf14(ctx, mx + ld + Math.cos(la) * 3, my + Math.sin(la) * 3.2 + ld * 0.02, 1.5, la * 1.6, EL.leaf, F * (1 - dis) * lk); }
      if (r < 120) speed14(ctx, mx + D * fk, my, 3, 30, low ? 4 : 10, 3.14, 0.4, C.ink, 0.5, T.seed, 0.6);
    }
    if (r > 110) {   // the air tears
      var tx = mx + D + 2, tk = EASE.out(seg(r, 110, 200)), ta = F * (1 - seg(r, 230, 400));
      pArc(tx - 6, my, 9 + 4 * tk, 10 + 5 * tk, -1.2 * tk - 0.1, 1.2 * tk + 0.1, 1, low ? 12 : 22, 0.9, 13, 0); rib(ctx, 2.8, 0.5, 0.35, C, ta, 1 | 8);
      if (!low) { pArc(tx - 10, my, 9 + 8 * tk, 10 + 9 * tk, -1 * tk - 0.1, 1 * tk + 0.1, 1, 18, 0.7, 11, 2); rib(ctx, 1.4, 0.5, 0.35, EL.leaf, ta, 16); }
      flash14(ctx, tx, my, 10, seg(r, 110, 210), C, T.seed);
      speed14(ctx, tx, my, 4, 28, low ? 6 : 14, 0, 6.28, C.ink, 0.5 * (1 - seg(r, 120, 220)), T.seed + 2, 0.7);
      fling14(ctx, tx, my, 10, r - 110, 460, T.seed + 3, -2.4, 1.2, 20, 70, 40, 1.4, EL.leaf, F, 4);
      if (!low) for (i = 0; i < 3; i++) curl14(ctx, mx + 12 + i * 12, my - 5 + (i & 1) * 9, 2.4, T.t * 0.01 + i, 1.1, 0.8, C, F * env14(r, 150, 220, 300, 460), i & 1 ? 1 : -1);
    }
  }
  // Autumn Arrow Rain (flower): a skyward shot trailing petals, a flower mandala marks the zone, then dozens of fletched arrows fall
  // in waves; each one stabs the ground with an ink burst and pops petals, which drift down and settle.
  function s14Rain(ctx, L, T) {
    var r = T.r, C = EL.flower, F = T.fin, low = S14.low, i, front = L === 'front', X = T.ox, N = low ? 10 : 24;
    if (!front) {
      var mk = r < 0 ? T.A : 1 - seg(r, 220, 420);
      sigil14(ctx, X, GROUND, 8 + 12 * EASE.out(clamp01(T.t / (T.c + 80))), 0.3, T.t * 0.003, C, F * mk, 8);
      if (!low) for (i = 0; i < 8; i++) { var pa = i * 0.785 + T.t * 0.003; petal14(ctx, X + Math.cos(pa) * 14, GROUND + Math.sin(pa) * 4, 2.2, pa, C, F * mk * 0.8); }
      if (r > 60) for (i = 0; i < (low ? 4 : 10); i++) { var lt = 80 + 200 * hh(i, 5); if (r < lt) continue; petal14(ctx, X + (hh(i, 6) - 0.5) * 38, GROUND + (hh(i, 7) - 0.5) * 4, 1.1, hh(i, 8) * 6, C, F * 0.85); }
      return;
    }
    if (r < 0) charge14(ctx, T.tx, T.ty, T.A, C, T.seed, 9, 11);
    release14(ctx, T.cx, T.cy, r, C, T.seed + 1, -1.5);
    if (r < 90) {   // skyward shot
      var sk = clamp01((r + 40) / 110), ay = T.cy - 110 * EASE.in(sk), ax = T.cx + 8 * sk;
      if (sk > 0) { pLine(T.cx, T.cy, ax, ay, 18, 1.2, 14, T.t * 0.03, 1, 0, 1); rib(ctx, 1.2, 0.9, 0.2, C, F, 8); arrow14(ctx, ax, ay, -1.5, 8, C, F); }
      fling14(ctx, T.cx, T.cy - 6, 8, r + 40, 300, T.seed + 1, -2.0, -1.1, 20, 70, 60, 1.3, C, F, 3);
    }
    for (i = 0; i < N; i++) {
      var tl = 80 + 200 * hh(i, 5), lx = X + (hh(i, 6) - 0.5) * 38, ly = GROUND + (hh(i, 7) - 0.5) * 4, ft = r - (tl - 90);
      if (ft < 0) continue;
      var aa = 1.36 + (hh(i, 9) - 0.5) * 0.25;
      if (ft < 90) {
        var k = ft / 90, sx = lx - Math.cos(aa) * 95 * (1 - k), sy = ly - Math.sin(aa) * 95 * (1 - k);
        if (!low) { ga(ctx, 0.7 * F); ctx.strokeStyle = C.mid; ctx.lineWidth = 0.6; ln14(ctx, sx - Math.cos(aa) * 14, sy - Math.sin(aa) * 14, sx - Math.cos(aa) * 8, sy - Math.sin(aa) * 8); }
        arrow14(ctx, sx, sy, aa, 8, C, F, 1.25);
      } else {
        var st = ft - 90; arrow14(ctx, lx + Math.cos(aa) * 1.5, ly + Math.sin(aa) * 1.5, aa, 5.5, C, F * (1 - seg(r, 400, 560)));
        if (st < 90) { spikes14(ctx, lx, ly, 3.2 * (1 - st / 90) + 0.6, 6, i, C.ink, F * (1 - st / 90)); spikes14(ctx, lx, ly, 2.2 * (1 - st / 90) + 0.4, 6, i, C.mid, F * (1 - st / 90)); }
        if (i % (low ? 4 : 2) === 0) fling14(ctx, lx, ly, 2, st, 420, T.seed + i, -2.6, -0.5, 15, 40, 40, 1.1, C, F, 3);
      }
    }
    if (r > 120) embers14(ctx, X, -40, low ? 6 : 14, r - 120, 500, T.seed + 7, C, F, 44, -36, 0.9);
  }
  // Spirit Piercer (wind): converging wind curls charge an orb at the bow, then a tornado lance: four helix gust ribbons that widen
  // into a drill, stacked ring pulses running along it, leaves sucked in, a hard arrowhead of light and a tearing shockwave.
  function s14Pierce(ctx, L, T) {
    var r = T.r, C = EL.wind, F = T.fin, low = S14.low, i, front = L === 'front', mx = T.cx, my = T.cy, D = 48;
    var gk = EASE.out(seg(r, 0, 90)), s0 = seg(r, 190, 380), ex = mx + D * gk;
    if (!front) {
      if (r >= 0 && s0 < 1) { pLine(mx, my, ex, my, low ? 18 : 34, 5, 16, T.t * 0.03 + 1.6, 2, s0, 1); rib(ctx, 2, 0.6, 0.2, C, F * 0.8, 2); }
      if (r < 0) sigil14(ctx, T.tx + 1, T.ty, 6 + 4 * T.A, 2.2, T.t * 0.01, C, T.A * 0.9, 6);
      return;
    }
    if (r < 0) {
      charge14(ctx, T.tx, T.ty, T.A, C, T.seed, 12, 16);
      for (i = 0; i < (low ? 2 : 4); i++) { var ca = i * 1.57 + T.t * 0.012, cr = 10 * (1 - T.A) + 3; curl14(ctx, T.tx + Math.cos(ca) * cr, T.ty + Math.sin(ca) * cr, 2.2, ca + 3.14, 1.1, 0.8, C, T.A, 1); }
      lit(ctx); softDot(ctx, T.tx, T.ty, 4 + 6 * T.A, C.hi, 0.8 * T.A); unlit(ctx);
    }
    release14(ctx, mx, my, r, C, T.seed + 1, 0);
    if (r >= 0 && s0 < 1) {
      for (i = 0; i < (low ? 2 : 4); i++) { pLine(mx, my, ex, my, low ? 18 : 34, 6.5, 13, T.t * 0.03 + i * 1.57, 3, s0, 1); rib(ctx, 1.5, 0.7, 0.3, i & 1 ? EL.leaf : C, F, (i === 0 ? 1 | 8 : 0) | (i & 1 ? 2 : 0)); }
      if (!low) for (i = 0; i < 6; i++) { var gs = (hh(i, 9) + r * 0.005) % 1, gx = mx + D * gk * (s0 + (1 - s0) * gs), gy = my + (hh(i, 10) - 0.5) * 14 * gs; ga(ctx, F * (1 - gs)); ctx.strokeStyle = C.ink; ctx.lineWidth = 0.9; ln14(ctx, gx - 7, gy, gx, gy); ctx.strokeStyle = C.hi; ctx.lineWidth = 0.4; ln14(ctx, gx - 6.5, gy, gx, gy); ctx.globalAlpha = 1; }
      for (i = 0; i < (low ? 2 : 3); i++) { var rk = (r * 0.006 + i / 3) % 1, rs = s0 + (1 - s0) * rk, rx = mx + D * gk * rs, ry = 1 + 6.5 * (rs < 0.78 ? 0.25 + 0.75 * rs / 0.78 : (1 - rs) / 0.22); inkRing(ctx, rx, my, 1.2, ry, 0, 0.6, C, F * (1 - rk * 0.6)); }
      for (i = 0; i < (low ? 3 : 8); i++) { var lk = (hh(i, 1) + r * 0.004) % 1, la = T.t * 0.03 + i * 0.8, lr = 6 * (1 - lk) + 1.5; leaf14(ctx, mx + D * gk * (0.15 + 0.8 * lk), my + Math.sin(la) * lr, 1.5, la, EL.leaf, F * (1 - s0)); }
      if (gk < 1 || r < 220) { lit(ctx); softDot(ctx, ex, my, 7, C.mid, 0.7 * F); unlit(ctx); arrow14(ctx, ex + 2, my, 0, 5, C, F * (1 - s0), 1.8); spikes14(ctx, ex + 2, my, 4, 4, 3, C.hi, F * (1 - s0) * 0.9, 0); }
      speed14(ctx, ex, my, 6, 40, low ? 5 : 12, 3.14, 0.35, C.ink, 0.5 * (1 - s0), T.seed + 2, 0.7);
    }
    if (r > 85) {
      var tx = mx + D + 3, tk = EASE.out(seg(r, 85, 180)), ta = F * (1 - seg(r, 220, 420));
      for (i = 0; i < (low ? 1 : 2); i++) { pArc(tx - 8 - i * 5, my, 10 + 6 * tk + i * 4, 11 + 8 * tk + i * 4, -1.3 * tk - 0.1, 1.3 * tk + 0.1, 1, low ? 12 : 22, 1, 13, i * 2); rib(ctx, 3 - i, 0.5, 0.35, i ? EL.leaf : C, ta, 1 | 8); }
      flash14(ctx, tx, my, 13, seg(r, 85, 200), C, T.seed);
      fling14(ctx, tx, my, 14, r - 85, 480, T.seed + 3, -2.6, 1.4, 30, 90, 50, 1.5, EL.leaf, F, 4);
      fling14(ctx, tx, my, 10, r - 85, 360, T.seed + 4, -2.2, 2.2, 40, 100, 0, 0.8, C, F, 0);
      if (!low) for (i = 0; i < 4; i++) curl14(ctx, mx + 10 + i * 13, my + (i & 1 ? 7 : -7), 2.6, T.t * 0.01 + i, 1.2, 0.8, C, F * env14(r, 200, 260, 340, 500), i & 1 ? 1 : -1);
    }
  }
  // Maple Ricochet (wind / maple): target marks pop up, one arrow bounces between them leaving a lingering gust ribbon; every bounce
  // is an ink starburst with a ring and a burst of maple leaves, and the final exit tears the air.
  var RQ = [11, 1.5, 21, -19, 31, 0.5, 41, -16, 52, -11];
  function ricoAt(T, d) {   // position along the bounce path at distance d (0..5 legs) -> PT, PT.a = leg angle
    var leg = Math.min(4, Math.floor(d)), f = d - leg, x0 = leg ? T.cx + RQ[leg * 2 - 2] : T.cx, y0 = leg ? GROUND + RQ[leg * 2 - 1] - 2 : T.cy, x1 = T.cx + RQ[leg * 2], y1 = GROUND + RQ[leg * 2 + 1] - 2;
    if (leg === 0) { x0 = T.cx; y0 = T.cy; }
    PT.x = x0 + (x1 - x0) * f; PT.y = y0 + (y1 - y0) * f; PT.a = Math.atan2(y1 - y0, x1 - x0); return PT;
  }
  function s14Ricochet(ctx, L, T) {
    var r = T.r, C = EL.wind, M = EL.maple, F = T.fin, low = S14.low, i, front = L === 'front', LEG = 50, d = clamp01(r / (LEG * 5)) * 5;
    if (!front) {
      for (i = 0; i < 4; i++) { var mk = r < 0 ? clamp01(T.A * 4 - i) : 1 - seg(r, (i + 1) * LEG, (i + 1) * LEG + 80); sigil14(ctx, T.cx + RQ[i * 2], GROUND + RQ[i * 2 + 1] - 2, 3.6, 1, T.t * 0.01, M, F * mk, 4); }
      return;
    }
    if (r < 0) charge14(ctx, T.tx, T.ty, T.A, C, T.seed, 9, 11);
    release14(ctx, T.cx, T.cy, r, C, T.seed + 1, Math.atan2(GROUND + RQ[1] - 2 - T.cy, RQ[0]));
    if (r >= 0) {
      var d0 = Math.max(0, d - 1.6), n = low ? 16 : 34, j;
      for (j = 0; j < n; j++) { ricoAt(T, d0 + (d - d0) * j / (n - 1)); SX[j] = PT.x; SY[j] = PT.y; } SN = n;
      if (d - d0 > 0.02) { rib(ctx, 2, 0.9, 0.25, C, F, 1 | 8); if (!low) { for (j = 0; j < n; j++) { ricoAt(T, d0 + (d - d0) * j / (n - 1)); SX[j] = PT.x; SY[j] = PT.y + Math.sin(j * 0.9 + T.t * 0.03) * 1.2; } SN = n; rib(ctx, 0.8, 0.9, 0, M, F, 16); } }
      if (d < 5) { ricoAt(T, d); arrow14(ctx, PT.x, PT.y, PT.a, 9, C, F, 1.5); }
      for (i = 0; i < 4; i++) {
        var bt = r - (i + 1) * LEG, bx = T.cx + RQ[i * 2], by = GROUND + RQ[i * 2 + 1] - 2;
        if (bt < 0) continue;
        flash14(ctx, bx, by, 6, seg(bt, 0, 100), M, T.seed + i);
        inkRing(ctx, bx, by, 2 + 8 * seg(bt, 0, 140), 2 + 8 * seg(bt, 0, 140), 0, 0.7, C, F * (1 - seg(bt, 0, 160)));
        fling14(ctx, bx, by, 7, bt, 520, T.seed + i * 7, -3.1, 0.3, 15, 55, 40, 1.4, i & 1 ? EL.leaf : M, F, 4);
      }
      if (r > LEG * 4) { var ta = F * (1 - seg(r, LEG * 5, LEG * 5 + 160)), tk = EASE.out(seg(r, LEG * 4.6, LEG * 5.4)); var ex = T.cx + RQ[8], ey = GROUND + RQ[9] - 2; if (tk > 0) { pArc(ex - 4, ey, 6 + 4 * tk, 7 + 5 * tk, -1.1 * tk - 0.1, 1.1 * tk + 0.1, 1, 16, 0.8, 11, 0); rib(ctx, 2, 0.5, 0.3, C, ta, 1); } }
    }
  }
  // Thornbind Trap (flower): an arrow drives into the ground, a flower rune circle opens, thorny vines grow segment by segment with
  // paired leaves, buds swell at the tips and bloom into five-petal flowers; petals float and settle.
  function s14Thorns(ctx, L, T) {
    var r = T.r, C = EL.flower, V = EL.vine, F = T.fin, low = S14.low, i, front = L === 'front', X = T.ox, hit = 60, nv = low ? 4 : 7;
    var ck = EASE.out(seg(r, hit, hit + 80));
    if (!front) {
      if (r > hit) { sigil14(ctx, X, GROUND, 6 + 12 * ck, 0.3, T.t * 0.003, C, F * (1 - seg(r, 380, 560)), 8); decal14(ctx, X, GROUND, 14 * ck, '#2a1a10', 0.35 * F, 5); }
      for (i = 0; i < nv; i++) if (Math.sin(i * 6.2832 / nv + 0.4) < 0) vine14(ctx, X, i, nv, r - hit, F, C, V, low, T);
      if (r > 260) for (i = 0; i < (low ? 5 : 12); i++) petal14(ctx, X + (hh(i, 1) - 0.5) * 34, GROUND + (hh(i, 2) - 0.5) * 3, 1.4, hh(i, 3) * 6, C, F * seg(r, 260 + i * 15, 300 + i * 15));
      return;
    }
    if (r < 0) charge14(ctx, T.tx, T.ty, T.A, C, T.seed, 9, 11);
    release14(ctx, T.cx, T.cy, r + 30, C, T.seed + 1, Math.atan2(GROUND - T.cy, X - T.cx));
    if (r < hit + 20) { var k = clamp01((r + 30) / (hit + 30)); if (k > 0 && k < 1) { var ax = T.cx + (X - T.cx) * k, ay = T.cy + (GROUND - 1 - T.cy) * k - Math.sin(k * 3.14) * 6; arrow14(ctx, ax, ay, Math.atan2(GROUND - T.cy, X - T.cx) + (k - 0.5) * 0.6, 8, C, F); } }
    if (r >= hit) { arrow14(ctx, X + 1.5, GROUND - 1, 1.1, 5, C, F * (1 - seg(r, 300, 500))); flash14(ctx, X, GROUND - 2, 8, seg(r, hit, hit + 100), C, T.seed); }
    for (i = 0; i < nv; i++) if (Math.sin(i * 6.2832 / nv + 0.4) >= 0) vine14(ctx, X, i, nv, r - hit, F, C, V, low, T);
    if (r > 200) fling14(ctx, X, -30, low ? 6 : 14, r - 200, 600, T.seed + 3, -0.4, 3.5, 5, 20, 25, 1.4, C, F, 3);
  }
  function vine14(ctx, X, i, nv, rr, F, C, V, low, T) {
    if (rr < 0) return;
    var an = i * 6.2832 / nv + 0.4, R = 12, bx = X + Math.cos(an) * R, by = GROUND + Math.sin(an) * R * 0.3, lean = Math.cos(an) * 8 + (hh(i, 2) - 0.5) * 6, h = 16 + 12 * hh(i, 3);
    var tx = bx + lean, ty = by - h, cx = bx - lean * 0.6, cy = by - h * 0.6, g = EASE.out(clamp01(rr / 150)), dk = F * (1 - seg(rr, 380, 520)), j;
    if (g <= 0.02) return;
    pQuad(bx, by, cx, cy, tx, ty, low ? 12 : 24, 0, g, 1.8, 11, i);
    rib(ctx, 1.05, 0.06, 0.1, V, dk, 4 | 16);
    var ns = low ? 4 : 9;   // thorns and leaves on alternating sides
    for (j = 1; j <= ns; j++) {
      var s = j / (ns + 1); if (s > g) break;
      var q = qpt(bx, by, cx, cy, tx, ty, s), qx = q.x + 1.8 * Math.sin(s * 11 + i), qy = q.y + 0.9 * Math.cos(s * 8.8 + i), q2 = qpt(bx, by, cx, cy, tx, ty, s + 0.02), ta = Math.atan2(q2.y - q.y, q2.x - q.x), side = j & 1 ? 1 : -1, sz = 1.6 * (1 - s * 0.5);
      ga(ctx, dk); ctx.fillStyle = V.ink; ctx.beginPath(); ctx.moveTo(qx + Math.cos(ta) * sz * 0.7, qy + Math.sin(ta) * sz * 0.7); ctx.lineTo(qx + Math.cos(ta + side * 1.9) * sz * 1.7, qy + Math.sin(ta + side * 1.9) * sz * 1.7); ctx.lineTo(qx - Math.cos(ta) * sz * 0.7, qy - Math.sin(ta) * sz * 0.7); ctx.closePath(); ctx.fill();
      if (!low && j % 2 === 0) leaf14(ctx, qx + Math.cos(ta - side * 1.4) * 2.2, qy + Math.sin(ta - side * 1.4) * 2.2, 1.8 * seg(g, s, s + 0.2), ta - side * 0.9, EL.leaf, dk);
    }
    if (g > 0.95) {   // bud -> flower
      var bk = EASE.out(seg(rr, 160 + i * 12, 240 + i * 12)), fx = tx + 1.8 * Math.sin(11 + i), fy = ty + 0.9 * Math.cos(8.8 + i);
      if (bk < 0.3) { bead14(ctx, fx, fy, 1.2 + bk * 2, C, dk); return; }
      for (j = 0; j < 5; j++) petal14(ctx, fx, fy, 2.6 * bk, j * 1.2566 + i + rr * 0.001, C, dk);
      ga(ctx, dk); ctx.fillStyle = C.ink; ctx.beginPath(); ctx.arc(fx, fy, 1.1, 0, 6.2832); ctx.fill(); ctx.fillStyle = C.acc; ctx.beginPath(); ctx.arc(fx, fy, 0.75, 0, 6.2832); ctx.fill(); ctx.globalAlpha = 1;
    }
  }
  // ---------------------------------------------------------------- v14 skills: THIEF (shadow / insect / mist)
  function inkStroke(ctx, x, y, ang, len, bend, W, C, a, grow, fade, fl) {   // one brush slash through (x, y)
    if (!(a > 0.02) || grow <= 0) return;
    var c = Math.cos(ang), s = Math.sin(ang), x0 = x - c * len * 0.5, y0 = y - s * len * 0.5, x1 = x + c * len * 0.5, y1 = y + s * len * 0.5;
    pQuad(x0, y0, x - s * bend, y + c * bend, x1, y1, S14.low ? 12 : 22, fade, Math.max(fade + 0.01, grow), 0, 0, 0);
    rib(ctx, W, 0.2, 0.3, C, a, fl);
    if (!S14.low && W > 1.2 && grow > 0.6) {   // dry-brush bristle streaks split off the tail
      ga(ctx, a * 0.9); ctx.strokeStyle = C.ink; ctx.lineWidth = 0.28;
      for (var k = 0; k < 3; k++) { var o = (k - 1) * W * 0.55, t0 = 0.55 + k * 0.07, px = x0 + (x1 - x0) * t0 - s * o, py = y0 + (y1 - y0) * t0 + c * o, ex = x1 + c * len * 0.06 * (1 + k) - s * o * 1.6, ey = y1 + s * len * 0.06 * (1 + k) + c * o * 1.6; ln14(ctx, px, py, ex, ey); }
      ctx.globalAlpha = 1;
    }
  }
  // Shadow Flurry (shadow): seven ink brush slashes crack across the target one after another, each with a red edge and spattered
  // droplets, then a heavy X with a blood-red glow, converging speed lines and a starburst; the strokes crumble into ink flakes.
  function s14Flurry(ctx, L, T) {
    var r = T.r, C = EL.inkS, B = EL.blood, F = T.fin, low = S14.low, i, front = L === 'front', cx = Math.max(T.cx, T.bx1 + 8), cy = T.cy - 2, n = low ? 4 : 7;
    if (!front) {
      if (r > 40) { splat14(ctx, cx + 2, GROUND, 8 * EASE.out(seg(r, 40, 120)), T.seed, C.ink, 0.6 * F, 0); splat14(ctx, cx + 6, GROUND - 0.4, 3.5 * EASE.out(seg(r, 60, 140)), T.seed + 3, B.dark, 0.6 * F); }
      if (r < 0) sigil14(ctx, T.chx, GROUND, 6 + 6 * T.A, 0.3, T.t * 0.006, C, T.A, 5);
      return;
    }
    if (r < 0) { charge14(ctx, T.tx, T.ty, T.A, C, T.seed, 8, 10); star14(ctx, T.tx, T.ty, 3 * T.A, T.t * 0.02, B.hi, T.A); }
    for (i = 0; i < n; i++) {
      var t0 = -20 + i * 22, gr = EASE.out(seg(r, t0, t0 + 40)), fd = EASE.in(seg(r, t0 + 150, t0 + 300)); if (gr <= 0 || fd >= 1) continue;
      var an = (i & 1 ? 0.5 : -0.6) + (hh(i, 1) - 0.5) * 1.1 + (i % 3 === 2 ? 1.57 : 0), ox = (hh(i, 2) - 0.5) * 9, oy = (hh(i, 3) - 0.5) * 9;
      inkStroke(ctx, cx + ox, cy + oy, an, 22 + 6 * hh(i, 4), 3 * (hh(i, 5) - 0.5), 1.7, C, F, gr, fd, 16);
      if (!low) inkStroke(ctx, cx + ox - Math.sin(an) * 1.6, cy + oy + Math.cos(an) * 1.6, an, 18, 2, 0.7, B, F * 0.9, gr, fd, 16);
      if (gr >= 1 && !low) fling14(ctx, cx + ox + Math.cos(an) * 11, cy + oy + Math.sin(an) * 11, 4, r - t0 - 40, 260, T.seed + i * 3, an - 0.5, an + 0.5, 20, 60, 120, 0.7, C, F, 5);
    }
    if (r > 140) {   // the X
      var xg = EASE.out(seg(r, 140, 175)), xg2 = EASE.out(seg(r, 160, 195)), xf = EASE.in(seg(r, 300, 450));
      if (!low) { lit(ctx); softDot(ctx, cx, cy, 20 * xg, B.mid, 0.5 * F * (1 - xf)); unlit(ctx); }
      inkStroke(ctx, cx, cy, -0.8, 36, -3, 3, C, F, xg, xf, 1);
      inkStroke(ctx, cx, cy, 0.8, 36, 3, 3, C, F, xg2, xf, 1 | 2);
      if (!low) { inkStroke(ctx, cx + 1, cy - 1.5, -0.8, 30, -3, 1, B, F, xg, xf, 16); inkStroke(ctx, cx + 1, cy + 1.5, 0.8, 30, 3, 1, B, F, xg2, xf, 16); }
      flash14(ctx, cx, cy, 13, seg(r, 165, 280), B, T.seed);
      if (r < 260) speed14(ctx, cx, cy, 8, 40, low ? 8 : 18, 0, 6.28, C.ink, 0.6 * (1 - seg(r, 170, 260)), T.seed + 4, 0.9);
      fling14(ctx, cx, cy, 18, r - 170, 420, T.seed + 9, -3.1, 3.1, 20, 80, 60, 0.9, C, F, 5);
      embers14(ctx, cx, cy, 12, r - 200, 380, T.seed + 2, B, F, 30, 20, 0.6);
    }
  }
  // Shadow Step (shadow): space tears open behind the hero, body afterimages streak forward through ink smears, a dark X strikes
  // at the far point and the thief steps out of a second tear in a burst of ink smoke and torn-paper flakes.
  function s14ShadowStep(ctx, L, T) {
    var r = T.r, C = EL.shadow, B = EL.blood, F = T.fin, low = S14.low, i, front = L === 'front';
    var hx = (T.bx0 + T.bx1) * 0.5, hy = (T.by0 + T.by1) * 0.5, dx = T.ox + 2, dy = -9, bkx = hx - 10;
    if (!front) {
      var to = env14(T.t, 0, T.c * 0.6, T.c + 60, T.c + 160); tear14(ctx, bkx, hy, 11, 4.5 * to, T.seed, C, F * to);
      if (r > -40) for (i = 0; i < (low ? 2 : 4); i++) { var sy = hy - 6 + i * 4, sk = EASE.out(seg(r, -40 + i * 10, 60 + i * 10)), sf = seg(r, 120, 320); pLine(bkx + (dx - bkx) * sf, sy, bkx + (dx - bkx) * sk, sy + (dy - hy) * sk * 0.5, 16, 0.6, 6, i, 0, 0, 1); rib(ctx, 1.0 - i * 0.12, 0.85, 0.35, EL.inkS, F * 0.85, 16); }
      if (r > 0) splat14(ctx, dx, GROUND, 9 * EASE.out(seg(r, 0, 100)), T.seed, C.ink, 0.55 * F);
      if (r > 60) for (i = 0; i < (low ? 1 : 3); i++) cloud14(ctx, hx - 6 + i * 5, GROUND - 3 - seg(r, 60, 450) * 8, 2.5 + 3 * EASE.out(seg(r, 60, 250)), EL.smokeV, 0.85 * F * (1 - seg(r, 300, 560)), T.seed + i * 5, 5);
      return;
    }
    if (r < 0) charge14(ctx, T.tx, T.ty, T.A, C, T.seed, 8, 10);
    var t2 = env14(r, 20, 80, 220, 330); tear14(ctx, hx + 2, hy, 10, 4 * t2, T.seed + 5, C, F * t2 * 0.85);
    if (r > -20 && r < 150) speed14(ctx, dx, dy, 6, 40, low ? 6 : 14, 3.14, 0.6, C.ink, 0.55 * (1 - seg(r, 60, 150)), T.seed, 0.8);
    if (r > 30) {
      var xg = EASE.out(seg(r, 30, 70)), xg2 = EASE.out(seg(r, 50, 90)), xf = EASE.in(seg(r, 250, 400));
      if (!low) { lit(ctx); softDot(ctx, dx, dy, 16 * xg, C.mid, 0.5 * F * (1 - xf)); unlit(ctx); }
      inkStroke(ctx, dx, dy, -0.9, 30, -2, 3.6, EL.inkS, F, xg, xf, 1);
      inkStroke(ctx, dx, dy, 0.9, 30, 2, 3.6, EL.inkS, F, xg2, xf, 1 | 2);
      if (!low) { inkStroke(ctx, dx + 1, dy - 1.2, -0.9, 24, -2, 0.9, B, F, xg, xf, 16); inkStroke(ctx, dx + 1, dy + 1.2, 0.9, 24, 2, 0.9, B, F, xg2, xf, 16); }
      flash14(ctx, dx, dy, 11, seg(r, 50, 160), C, T.seed);
      for (i = 0; i < (low ? 1 : 2); i++) cloud14(ctx, dx + (i - 0.5) * 6, GROUND - 3 - seg(r, 60, 450) * 8, 2.5 + 3.5 * EASE.out(seg(r, 60, 250)), EL.smokeV, F * (1 - seg(r, 300, 560)), T.seed + i * 5, 5);
      fling14(ctx, dx, dy, 14, r - 50, 440, T.seed + 3, -3.1, 0.4, 20, 70, 30, 1, C, F, 5);
      embers14(ctx, hx, hy + 6, 12, r - 80, 420, T.seed + 4, C, F, 18, 22, 0.7);
    }
  }
  // Whirling Kunai (insect): blades fan at the hand, then seven spinning kunai fly out with glints and violet wing-trails, escorted by
  // moths; each one bites into the ground with an ink splat and a puff of moths, which flutter away.
  function kunaiAt(T, i, rr, n) {   // kunai i -> PT (x, y, a = flight angle); returns flight progress
    var lx = T.cx + 16 + i * 4.6, ly = GROUND - 0.5, k = clamp01((rr - i * 12) / 110), c1x = (T.cx + lx) * 0.5, c1y = Math.min(T.cy, ly) - 6 + i;
    var m = 1 - k; PT.x = m * m * T.cx + 2 * m * k * c1x + k * k * lx; PT.y = m * m * T.cy + 2 * m * k * c1y + k * k * ly;
    PT.a = Math.atan2(2 * m * (c1y - T.cy) + 2 * k * (ly - c1y), 2 * m * (c1x - T.cx) + 2 * k * (lx - c1x)); return k;
  }
  function s14Kunai(ctx, L, T) {
    var r = T.r, C = EL.insect, F = T.fin, low = S14.low, i, j, front = L === 'front', n = low ? 4 : 7;
    if (!front) {
      for (i = 0; i < n; i++) { var lt = r - i * 12 - 110; if (lt > 0) splat14(ctx, T.cx + 16 + i * 4.6, GROUND, 2.6 * EASE.out(seg(lt, 0, 60)), T.seed + i, C.ink, 0.6 * F); }
      if (r < 0) sigil14(ctx, T.tx, T.ty, 5 + 3 * T.A, 1, T.t * 0.01, C, T.A * 0.8, 5);
      return;
    }
    if (r < 0) { charge14(ctx, T.tx, T.ty, T.A, C, T.seed, 8, 9); for (i = 0; i < 3; i++) kunai14(ctx, T.tx, T.ty, -0.9 + i * 0.5 * T.A, 1.1, T.A); }
    release14(ctx, T.cx, T.cy, r, C, T.seed + 1, 0.3);
    if (r >= 0) for (i = 0; i < n; i++) {
      var k = kunaiAt(T, i, r, n), x = PT.x, y = PT.y, a = PT.a; if (k <= 0) continue;
      if (k < 1) {
        for (j = 0; j < 10; j++) { kunaiAt(T, i, r - (9 - j) * 7, n); SX[j] = PT.x; SY[j] = PT.y; } SN = 10;
        rib(ctx, 1.1, 0.9, 0.3, C, F, 8 | 16);
        kunai14(ctx, x, y, r * 0.07 + i, 1.6, F);
        if (((r / 40) | 0) % 2 === i % 2) star14(ctx, x, y - 1, 2.6, r * 0.02, C.core, F);
      } else {
        var lt2 = r - i * 12 - 110;
        kunai14(ctx, x - Math.cos(a) * 2, y - Math.sin(a) * 2, a, 1.6, F * (1 - seg(r, 420, 560)));
        if (lt2 < 80) { spikes14(ctx, x, y, 3 * (1 - lt2 / 80) + 0.5, 6, i, C.ink, F * (1 - lt2 / 80)); spikes14(ctx, x, y, 2 * (1 - lt2 / 80) + 0.3, 6, i, C.mid, F * (1 - lt2 / 80)); }
        if (!low && ((T.t / 70) | 0) % n === i) star14(ctx, x - 1.5, y - 2.5, 2, 0.3, C.core, F);
        if (!low || i % 2 === 0) for (j = 0; j < 2; j++) { var mt = lt2 - j * 30; if (mt > 0) moth14(ctx, x + (j - 0.5) * 6 + Math.sin(mt * 0.012 + j) * 3, y - 3 - mt * 0.05, 2.3, -0.3 + j * 0.6, Math.sin(mt * 0.06 + j), C, F * (1 - seg(mt, 150, 330))); }
      }
    }
    for (i = 0; i < (low ? 2 : 5); i++) {   // escort moths
      var ek = clamp01((r + 60 - i * 15) / 260); if (ek <= 0 || ek >= 1) continue;
      var exx = T.cx + 4 + ek * (30 + i * 4), eyy = T.cy - 4 - Math.sin(ek * 3.14) * (8 + i * 3) + i * 2;
      moth14(ctx, exx, eyy, 2.5, 0.2 * Math.sin(T.t * 0.01 + i), Math.sin(T.t * 0.05 + i * 2), C, F * Math.sin(ek * 3.14));
    }
  }
  // Venom Smoke Bomb (mist / venom): a sputtering bomb is lobbed, bursts with a starburst, and billows into puffy cel-shaded green and
  // violet clouds with bubbles that pop and sparkles; a poison stain is left as it drifts away.
  function s14Smoke(ctx, L, T) {
    var r = T.r, C = EL.venom, P = EL.smokeV, F = T.fin, low = S14.low, i, front = L === 'front', bx = T.ox, by = GROUND - 2, fl = 110, bt = r - fl;
    if (!front) {
      if (bt > 0) { decal14(ctx, bx, GROUND, 20 * EASE.out(seg(bt, 0, 150)), '#1e3a12', 0.5 * F, 3); decal14(ctx, bx + 3, GROUND, 9 * EASE.out(seg(bt, 0, 150)), '#4a8a2a', 0.45 * F, 4); }
      if (bt > 0) for (i = 0; i < (low ? 3 : 5); i++) { var ck = EASE.out(seg(bt, i * 15, i * 15 + 200)); cloud14(ctx, bx + 4 + (hh(i, 1) - 0.3) * 26 * ck, by - 4 - 12 * hh(i, 2) * ck - seg(bt, 150, 480) * 6, 3.5 + 4.5 * ck, i & 1 ? P : C, F * (1 - seg(bt, 300, 480)) * 0.95, T.seed + i * 7, 6); }
      return;
    }
    if (r < 0) charge14(ctx, T.tx, T.ty, T.A, C, T.seed, 8, 9);
    if (r >= -20 && bt < 0) {
      var k = clamp01((r + 20) / (fl + 20)), x = T.hx + (bx - T.hx) * k, y = T.hy + (by - T.hy) * k - Math.sin(k * 3.14) * 20;
      ga(ctx, F); ctx.fillStyle = P.ink; ctx.beginPath(); ctx.arc(x, y, 3.1, 0, 6.2832); ctx.fill(); ctx.fillStyle = P.dark; ctx.beginPath(); ctx.arc(x, y, 2.5, 0, 6.2832); ctx.fill();
      ctx.fillStyle = P.mid; ctx.beginPath(); ctx.arc(x - 0.6, y - 0.6, 1.5, 0, 6.2832); ctx.fill(); ctx.fillStyle = P.core; ctx.beginPath(); ctx.arc(x - 1.1, y - 1.1, 0.5, 0, 6.2832); ctx.fill();
      ctx.strokeStyle = P.ink; ctx.lineWidth = 0.6; ln14(ctx, x + 1.5, y - 2.2, x + 2.6, y - 3.8); ctx.globalAlpha = 1;
      star14(ctx, x + 2.8, y - 4, 1.8 + Math.sin(T.t * 0.08), T.t * 0.03, EL.flame.hi, F);
      fling14(ctx, x + 2.8, y - 4, 5, (T.t % 200), 200, T.seed + ((T.t / 200) | 0), -2.6, -0.5, 10, 30, 30, 0.5, EL.flame, F, 0);
    }
    if (bt >= 0) {
      flash14(ctx, bx, by - 3, 12, seg(bt, 0, 110), C, T.seed);
      for (i = 0; i < (low ? 4 : 9); i++) {
        var t0 = i * 12, ck2 = EASE.out(seg(bt, t0, t0 + 220)), cx = bx + 3 + (hh(i, 3) - 0.3) * 28 * ck2, cy = by - 3 - (6 + 14 * hh(i, 4)) * ck2 - seg(bt, 150, 480) * 8;
        cloud14(ctx, cx, cy, 2.6 + 4 * ck2 * (0.7 + 0.5 * hh(i, 5)), i % 3 === 1 ? P : C, F * (1 - seg(bt, 260 + i * 10, 470)), T.seed + i * 11, 6);
      }
      for (i = 0; i < (low ? 4 : 12); i++) {   // bubbles
        var b0 = hh(i, 6) * 200, ba = bt - b0; if (ba < 0 || ba > 260) continue;
        var bx2 = bx + (hh(i, 7) - 0.5) * 34 + Math.sin(ba * 0.02 + i) * 2, by2 = by - 4 - ba * 0.08 - hh(i, 8) * 10, br = 0.8 + hh(i, 9) * 1.2;
        if (ba < 220) { ringE(ctx, bx2, by2, br + 0.35, br + 0.35, 0, 0.8, C.ink, F); ringE(ctx, bx2, by2, br, br, 0, 0.45, C.hi, F); ga(ctx, F); ctx.fillStyle = C.core; ctx.beginPath(); ctx.arc(bx2 - br * 0.4, by2 - br * 0.4, br * 0.25, 0, 6.2832); ctx.fill(); ctx.globalAlpha = 1; }
        else spikes14(ctx, bx2, by2, br * 1.8, 5, i, C.hi, F * (1 - (ba - 220) / 40));
      }
      if (!low) for (i = 0; i < 6; i++) star14(ctx, bx + (hh(i, 10) - 0.5) * 30, by - 4 - hh(i, 11) * 18, 1.6 * Math.abs(Math.sin(bt * 0.02 + i)), 0.4, C.hi, F * seg(bt, 60, 120));
      fling14(ctx, bx, by, 10, bt, 380, T.seed + 2, -2.9, -0.3, 30, 80, 120, 1.1, C, F, 1);
    }
  }
  // Chain Shadow Dash (shadow / steel): the thief blinks through four points while a chain of links pays out behind, each stop
  // gets a crossed slice and sparks, then a long finishing brush slash runs the whole line and the chain snaps into falling links.
  var CQ = [-6, -7, 4, -22, 14, -8, 26, -17];
  function chainAt(T, d) {   // along the dash path, d in legs (0..4) -> PT
    var leg = Math.min(3, Math.floor(d)), f = d - leg, x0 = leg ? T.ox + CQ[leg * 2 - 2] : T.chx, y0 = leg ? CQ[leg * 2 - 1] : T.chy, x1 = T.ox + CQ[leg * 2], y1 = CQ[leg * 2 + 1];
    PT.x = x0 + (x1 - x0) * f; PT.y = y0 + (y1 - y0) * f; PT.a = Math.atan2(y1 - y0, x1 - x0); return PT;
  }
  function s14Chain(ctx, L, T) {
    var r = T.r, C = EL.shadow, B = EL.blood, F = T.fin, low = S14.low, i, front = L === 'front', LEG = 38, d = clamp01(r / (LEG * 4)) * 4, snap = seg(r, 210, 230);
    if (!front) {
      if (r > 0 && !low) { var d0 = Math.max(0, d - 1.2), n = 24, j; for (j = 0; j < n; j++) { chainAt(T, d0 + (d - d0) * j / (n - 1)); SX[j] = PT.x; SY[j] = PT.y; } SN = n; if (d - d0 > 0.02) rib(ctx, 1.8, 0.9, 0.3, C, F * (1 - snap) * 0.8, 16); }
      if (r > 180) splat14(ctx, T.ox + 10, GROUND, 10 * EASE.out(seg(r, 180, 260)), T.seed, C.ink, 0.5 * F);
      return;
    }
    if (r < 0) { charge14(ctx, T.tx, T.ty, T.A, C, T.seed, 8, 9); for (i = 0; i < 4; i++) sigil14(ctx, T.ox + CQ[i * 2], CQ[i * 2 + 1], 2.6, 1, T.t * 0.01, B, clamp01(T.A * 4 - i) * 0.8, 3); }
    if (r >= 0) {
      if (snap < 1) {   // chain links paid out along the path
        var total = d * 9, nl = Math.min(low ? 18 : 40, total | 0);
        for (i = 0; i < nl; i++) { chainAt(T, d - i / 9); link14(ctx, PT.x, PT.y, PT.a, 1.15, (i & 1) === 0, F * (1 - snap) * (1 - i / (nl + 4) * 0.5)); }
      } else {
        for (i = 0; i < (low ? 10 : 26); i++) {   // snapped links fall
          chainAt(T, 4 - i / 6.5); var st = (r - 230) / 1000, lx = PT.x + (hh(i, 1) - 0.5) * 40 * st, ly = PT.y + (hh(i, 2) - 0.8) * 30 * st + 0.5 * 220 * st * st;
          link14(ctx, lx, Math.min(GROUND - 0.5, ly), PT.a + r * 0.01 * (hh(i, 3) - 0.5), 1.15, i & 1, F * (1 - seg(r, 380, 560)));
        }
      }
      for (i = 0; i < 4; i++) {
        var at = r - (i + 1) * LEG, px = T.ox + CQ[i * 2], py = CQ[i * 2 + 1]; if (at < 0) continue;
        var g1 = EASE.out(seg(at, 0, 30)), fd = EASE.in(seg(at, 120, 260));
        inkStroke(ctx, px, py, -0.8 + i * 0.3, 12, 1, 1.6, EL.inkS, F, g1, fd, 16); inkStroke(ctx, px, py, 0.9 - i * 0.2, 12, -1, 1.6, EL.inkS, F, g1, fd, 2 | 16);
        if (!low) inkStroke(ctx, px + 0.6, py - 0.6, -0.8 + i * 0.3, 10, 1, 0.5, B, F, g1, fd, 16);
        flash14(ctx, px, py, 5, seg(at, 0, 80), B, T.seed + i);
        fling14(ctx, px, py, 5, at, 260, T.seed + i * 4, -3.1, 0, 30, 70, 120, 0.6, EL.steel, F, 0);
      }
      if (r > 175) {   // finishing slash
        var x0 = T.ox + CQ[0] - 8, y0 = CQ[1] + 4, x1 = T.ox + CQ[6] + 10, y1 = CQ[7] - 4, g = EASE.out(seg(r, 175, 215)), fd2 = EASE.in(seg(r, 300, 470));
        if (!low) { lit(ctx); softDot(ctx, (x0 + x1) * 0.5, (y0 + y1) * 0.5, 22 * g, B.mid, 0.4 * F * (1 - fd2)); unlit(ctx); }
        pQuad(x0, y0, (x0 + x1) * 0.5, (y0 + y1) * 0.5 + 5, x1, y1, low ? 14 : 30, fd2, Math.max(fd2 + 0.01, g), 0, 0, 0); rib(ctx, 3.6, 0.4, 0.2, EL.inkS, F, 1);
        if (!low) { pQuad(x0, y0 - 1.5, (x0 + x1) * 0.5, (y0 + y1) * 0.5 + 3.5, x1, y1 - 1.5, 24, fd2, Math.max(fd2 + 0.01, g), 0, 0, 0); rib(ctx, 0.9, 0.4, 0, B, F, 16); }
        flash14(ctx, (x0 + x1) * 0.5, (y0 + y1) * 0.5 + 2, 12, seg(r, 205, 310), B, T.seed);
        if (r < 300) speed14(ctx, (x0 + x1) * 0.5, (y0 + y1) * 0.5, 8, 40, low ? 6 : 14, 0, 6.28, C.ink, 0.55 * (1 - seg(r, 210, 300)), T.seed + 5, 0.8);
        fling14(ctx, (x0 + x1) * 0.5, (y0 + y1) * 0.5, 14, r - 210, 400, T.seed + 6, -3.1, 3.1, 20, 70, 60, 0.9, C, F, 5);
      }
    }
  }
  // ---------------------------------------------------------------- v14 skill dispatcher
  var SKILL14_FX = {
    'Warrior:crescent': s14Crescent, 'Warrior:whirlwind': s14Whirlwind, 'Warrior:quake': s14Quake, 'Warrior:uppercut': s14Uppercut, 'Warrior:aegis': s14Aegis,
    'Mage:bloom': s14Bloom, 'Mage:meteor': s14Meteor, 'Mage:spirits': s14Spirits, 'Mage:frost': s14Frost, 'Mage:vortex': s14Vortex,
    'Archer:gale': s14Gale, 'Archer:rain': s14Rain, 'Archer:pierce': s14Pierce, 'Archer:ricochet': s14Ricochet, 'Archer:thornvines': s14Thorns,
    'Thief:flurry': s14Flurry, 'Thief:shadowstep': s14ShadowStep, 'Thief:kunai': s14Kunai, 'Thief:smokebomb': s14Smoke, 'Thief:chaindash': s14Chain
  };
  var S14_ORG = [0, 0], S14_WO0 = [0, GROUND];
  // cast time (ms of pose age) of a skill: clip frame 7 when painted frames draw, else the v12 release point of the procedural pose
  function skill14CastMs(cls, sid, FM) {
    if (FM && FM.clip && FM.name === 'skill' && FM.clip.mark >= 0) return FM.clip.mark * FM.clip.ms;
    return (FRAME_SKILL_U[cls + ':' + sid] || 0.36) * DURATIONS.skill;
  }
  // draws one layer of the v14 skill set piece. ctx is hero-local (feet at 0,0, +x forward). age = real pose age in ms (0..SKILL14_MS).
  function drawSkill14(ctx, layer, p, cls, sid, seed, age, FM) {
    var f = SKILL14_FX[cls + ':' + sid]; if (!f || !(age >= 0) || age >= SKILL14_MS) return;
    var T = T14, U = FRAME_SKILL_U[cls + ':' + sid] || 0.36, c = Math.max(40, skill14CastMs(cls, sid, FM));
    T.t = age; T.c = c; T.r = age - c; T.A = clamp01(age / c); T.fin = 1 - seg(age, SKILL14_MS - 150, SKILL14_MS); T.seed = (seed | 0) + 17;
    var fmx0 = FMX; FMX = FM || null;
    var q = fz(cls, sid, U); q.cls = cls; q.sid = sid;
    var o = fxOrigin(q), K = p.fxK > 0 ? p.fxK : SKILL_FX_SCALE;
    var tn = FM ? FM.cur.tip : (cls === 'Archer' ? wMuz(p, CUR.muz) : tipPos(p, cls));
    var tc = cls === 'Archer' ? wMuz(q, CUR.muz) : cls === 'Thief' ? (sid === 'kunai' ? wMuz(q, CUR.thr) : thiefCentre(q)) : tipPos(q, cls);
    var hd = q.fp ? q.fp.hand : handPos(q); if (!q.fp) hd = bodyPoint(q, hd[0], hd[1], true);
    var ch = wPivot(q), hdx = FM ? 0 : (p.dx || 0);
    S14_ORG[0] = o[0]; S14_ORG[1] = o[1]; WK = K; WO = S14_ORG;
    var a = W2L(tn); T.tx = a[0]; T.ty = a[1]; a = W2L(tc); T.cx = a[0]; T.cy = a[1]; a = W2L(hd); T.hx = a[0]; T.hy = a[1]; a = W2L(ch); T.chx = a[0]; T.chy = a[1];
    a = W2L([hdx - 11, -58]); T.bx0 = a[0]; T.by0 = a[1]; a = W2L([hdx + 11, 0]); T.bx1 = a[0]; T.by1 = a[1];
    T.ox = o[0]; T.oy = o[1]; T.K = K;
    S14.low = !!p.lowFx; S14.rm = reducedMotion();
    ctx.save();
    if (K !== 1) { ctx.translate(o[0], o[1]); ctx.scale(K, K); ctx.translate(-o[0], -o[1]); }
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    try { f(ctx, layer, T); } finally {
      ctx.restore(); WK = 1; WO = S14_WO0; FMX = fmx0;
    }
  }

  // ================================================================ v15 SKILL PASS 2: breathing-technique brushwork
  // v15 keeps every v14 scene and adds, per skill: (1) a long painted element ribbon that follows the measured weapon swing (wind-up
  // tip -> cast tip around the measured grip, then a follow-through that ends in a crest curl), sampled from a smoothed spline every
  // frame (no corners, no popping), (2) brush texture on every ribbon (dry-brush streaks, an extra inner tone band, frayed bristle
  // tails), (3) element detail (wave crests, foam scallops, spray, koi-scale and highlight lines on water; layered flame-scroll tongues
  // and embers on fire; zigzag ribbons with branching crackle on thunder; sharp gust hooks on wind; dry ink with red edges on shadow),
  // (4) kanji-free brush sigils, speed-line backdrops on the big hits, (5) a lingering painted residue that holds until the end of the
  // 600 ms pose, and (6) a per-skill viewport fit so every skill stays inside a 390x844 phone at the live hero size.
  // Later function declarations in this block replace the v14 ones of the same name (rib / fling14 / embers14 / env14).
  var S15 = { on: false }, TPN = 48, DRY15 = 5;
  EL.flowerB = { ink: '#2c0718', dark: '#8a1c4a', mid: '#e0609a', hi: '#ffc2dc', core: '#ffffff', acc: '#ffd36b' };
  EL.foamW = { ink: '#0a2a66', dark: '#5fa8ee', mid: '#dff2ff', hi: '#ffffff', core: '#ffffff', acc: '#ffffff' };
  EL.ember = { ink: '#3a0800', dark: '#ff5e16', mid: '#ffb03a', hi: '#fff0b0', core: '#ffffff', acc: '#ffd84a' };
  var R15X = new Float32Array(S14N), R15Y = new Float32Array(S14N), R15W = new Float32Array(S14N), R15NX = new Float32Array(S14N), R15NY = new Float32Array(S14N), R15N = 0;
  var TP15 = { hx: 0, hy: 0, a0: 0, d: 1, rb: 7, ft: 1.4, sg: 0.55, grow: 1.1 };
  function ss15(t) { t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); }
  function sseg(u, a, b) { return ss15((u - a) / (b - a)); }
  function back15(t) { t = t < 0 ? 0 : t > 1 ? 1 : t; var c = 1.70158; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); }   // overshoot + settle
  function env14(t, a, b, c, d) { return sseg(t, a, b) * (1 - sseg(t, c, d)); }   // v15: smooth envelopes everywhere (was linear)
  // ---- the brush ribbon (v15 replaces v14's): ink rim, dark band, blended tone band, mid band, highlight, inner ink line, and
  // dry-brush texture: broken streaks running along the stroke in ink and highlight, plus frayed bristle tails at the start.
  // flags: 1 broken rim, 2 flip lit side, 4 blunt, 8 glow underlay, 16 no inner ink line, 32 no dry brush
  function rib(ctx, W, peak, swell, C, a, fl) {
    var n = SN, i, s, tp; if (n < 2 || !(a > 0.01) || !(W > 0.03)) return;
    fl = fl | 0; var side = fl & 2 ? -1 : 1;
    for (i = 0; i < n; i++) {
      s = i / (n - 1);
      tp = s < peak ? Math.pow(s / peak, 0.55) : Math.pow((1 - s) / (1 - peak), 0.85);
      if (fl & 4) tp = 0.3 + 0.7 * tp;
      SW[i] = W * tp * (1 + swell * Math.sin(s * 9.42 + W * 3.1));
      var i0 = i > 0 ? i - 1 : 0, i1 = i < n - 1 ? i + 1 : n - 1, dx = SX[i1] - SX[i0], dy = SY[i1] - SY[i0], L = Math.sqrt(dx * dx + dy * dy) || 1;
      SNX[i] = -dy / L * side; SNY[i] = dx / L * side;
    }
    if ((fl & 8) && !S14.low) { lit(ctx); for (i = 1; i < n; i += 4) softDot(ctx, SX[i], SY[i], SW[i] * 2.6 + 1, C.mid, a * 0.32); unlit(ctx); }
    ga(ctx, a);
    var e = 0.5;
    if (fl & 1) { var g1 = (n * 0.34) | 0, g2 = (n * 0.67) | 0; band14(ctx, 0, g1 - 1, 1, -1, e, C.ink); band14(ctx, g1 + 1, g2 - 1, 1, -1, e, C.ink); band14(ctx, g2 + 1, n - 1, 1, -1, e, C.ink); }
    else band14(ctx, 0, n - 1, 1, -1, e, C.ink);
    band14(ctx, 0, n - 1, 1, -1, 0, C.dark);
    if (!S14.low && W > 0.6) { ga(ctx, a * 0.5); band14(ctx, 0, n - 1, 0.97, -0.62, 0, C.mid); ga(ctx, a); }   // blended tone between dark and mid
    band14(ctx, 0, n - 1, 0.92, -0.22, 0, C.mid);
    if (!S14.low) {
      band14(ctx, (n * 0.08) | 0, (n * 0.86) | 0, 0.66, 0.2, 0, C.hi);
      if (!(fl & 16) && n > 6) {
        ctx.strokeStyle = C.ink; ctx.lineWidth = 0.32; ctx.beginPath();
        var j0 = (n * 0.22) | 0, j1 = (n * 0.9) | 0;
        for (i = j0; i <= j1; i++) { var w2 = -SW[i] * 0.5; if (i === j0) ctx.moveTo(SX[i] + SNX[i] * w2, SY[i] + SNY[i] * w2); else ctx.lineTo(SX[i] + SNX[i] * w2, SY[i] + SNY[i] * w2); }
        ctx.stroke();
      }
      if (!(fl & 32) && W > 0.75 && n > 7) dry15(ctx, W, C, a, fl);
    }
    ctx.globalAlpha = 1;
  }
  // dry-brush streaks along the current ribbon (SX/SY/SW/SNX/SNY): dashes whose gaps are hashed per stroke, so they stay put
  function dry15(ctx, W, C, a, fl) {
    var n = SN, k, i, nk = W > 2.6 ? 5 : W > 1.5 ? 4 : 3, seed = DRY15;
    ctx.lineCap = 'round';
    for (k = 0; k < nk; k++) {
      var f = -0.78 + 1.56 * (k + 0.5) / nk + (hh(k, seed) - 0.5) * 0.12, dark = (k & 1) === 0;
      ctx.strokeStyle = dark ? C.ink : C.hi; ctx.lineWidth = dark ? 0.26 + W * 0.05 : 0.2 + W * 0.035; ga(ctx, a * (dark ? 0.55 : 0.45));
      ctx.beginPath(); var on = false;
      for (i = 1; i < n - 1; i++) {
        var vis = hh((i / 3) | 0, seed + k * 7) > 0.3, w = SW[i] * f;
        if (vis) { var px = SX[i] + SNX[i] * w, py = SY[i] + SNY[i] * w; if (!on) { ctx.moveTo(px, py); on = true; } else ctx.lineTo(px, py); }
        else on = false;
      }
      ctx.stroke();
    }
    if (!(fl & 4) && n > 4) {   // frayed bristles off the tail (start) of the stroke
      var tx = SX[1] - SX[3], ty = SY[1] - SY[3], tl = Math.sqrt(tx * tx + ty * ty) || 1; tx /= tl; ty /= tl;
      ctx.strokeStyle = C.ink; ctx.lineWidth = 0.22; ga(ctx, a * 0.7); ctx.beginPath();
      for (k = 0; k < 3; k++) { var o = (k - 1) * Math.max(0.4, SW[3]) * 0.8, bx = SX[3] + SNX[3] * o, by = SY[3] + SNY[3] * o, bl = W * (1.2 + 0.8 * hh(k, seed + 3)); ctx.moveTo(bx, by); ctx.lineTo(bx + tx * bl + SNX[3] * o * 0.6, by + ty * bl + SNY[3] * o * 0.6); }
      ctx.stroke();
    }
    ga(ctx, a);
  }
  function save15() { for (var i = 0; i < SN; i++) { R15X[i] = SX[i]; R15Y[i] = SY[i]; R15W[i] = SW[i]; R15NX[i] = SNX[i]; R15NY[i] = SNY[i]; } R15N = SN; }
  // v15 flung debris / embers: fade in over the first 12% of life and drift on a curl (no pop-in), same signatures as v14
  function fling14(ctx, x, y, n, age, life, seed, a0, a1, v0, v1, g, sz, C, a, shape) {
    if (!(a > 0.02) || age < 0) return; var i;
    if (S14.low) n = Math.ceil(n * 0.5);
    for (i = 0; i < n; i++) {
      var d = hh(i, seed + 7) * 40, ag = age - d; if (ag < 0 || ag > life) continue;
      var s = ag / 1000, an = a0 + (a1 - a0) * hh(i, seed), v = v0 + (v1 - v0) * hh(i, seed + 1), drag = 1 - Math.exp(-s * 3.2), ds = drag / 3.2;
      var k = ag / life, cu = Math.sin(ag * 0.006 + i * 1.7) * 2.2 * k;
      var px = x + Math.cos(an) * v * ds - Math.sin(an) * cu, py = y + Math.sin(an) * v * ds + Math.cos(an) * cu + 0.5 * g * s * s;
      if (py > GROUND && g > 0) py = GROUND;
      var r = sz * (0.6 + 0.8 * hh(i, seed + 2)) * (1 - 0.35 * k), rot = hh(i, seed + 3) * 6.28 + ag * 0.012 * (i & 1 ? 1 : -1), fa = a * ss15(k / 0.12) * (1 - ss15((k - 0.55) / 0.45));
      if (shape === 1) bead14(ctx, px, py, r * 0.5, C, fa);
      else if (shape === 2) rock14(ctx, px, py, r, rot, seed + i, C, fa, null);
      else if (shape === 3) petalT15(ctx, px, py, r, rot, ag * 0.011 + i, C, fa);
      else if (shape === 4) leafT15(ctx, px, py, r, rot, ag * 0.009 + i, C, fa);
      else {
        ga(ctx, fa); ctx.fillStyle = C.ink; ctx.beginPath(); ctx.moveTo(px + Math.cos(rot) * r * 1.6, py + Math.sin(rot) * r * 1.6); ctx.lineTo(px + Math.cos(rot + 2.3) * r * 0.9, py + Math.sin(rot + 2.3) * r * 0.9); ctx.lineTo(px + Math.cos(rot + 3.9) * r * 0.8, py + Math.sin(rot + 3.9) * r * 0.8); ctx.closePath(); ctx.fill();
        if (shape === 0) { ctx.fillStyle = C.mid; ctx.beginPath(); ctx.moveTo(px + Math.cos(rot) * r * 1.1, py + Math.sin(rot) * r * 1.1); ctx.lineTo(px + Math.cos(rot + 2.4) * r * 0.5, py + Math.sin(rot + 2.4) * r * 0.5); ctx.lineTo(px + Math.cos(rot + 3.8) * r * 0.45, py + Math.sin(rot + 3.8) * r * 0.45); ctx.closePath(); ctx.fill(); }
      }
    }
    ctx.globalAlpha = 1;
  }
  function embers14(ctx, x, y, n, age, life, seed, C, a, sx, rise, sz) {
    if (!(a > 0.02) || age < 0) return; var i, pass;
    if (S14.low) n = Math.ceil(n * 0.4);
    for (pass = 0; pass < 2; pass++) {
      ctx.fillStyle = pass ? C.hi : C.ink;
      for (i = 0; i < n; i++) {
        var d = hh(i, seed) * life * 0.45, ag = age - d; if (ag < 0 || ag > life) continue;
        var k = ag / life, ek = EASE.out(k), px = x + (hh(i, seed + 1) - 0.5) * sx * (0.6 + 0.4 * ek) + Math.sin(ag * 0.008 + i) * 2.6 * k, py = y - rise * ek * (0.5 + 0.7 * hh(i, seed + 2)), r = sz * (1 - k * 0.7) * (0.6 + 0.8 * hh(i, seed + 3)) + (pass ? 0 : 0.45);
        ga(ctx, a * ss15(k / 0.15) * (1 - ss15((k - 0.6) / 0.4))); ctx.beginPath();
        ctx.moveTo(px, py - r); ctx.lineTo(px + r * 0.6, py); ctx.lineTo(px, py + r); ctx.lineTo(px - r * 0.6, py); ctx.closePath(); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }
  // tumbling petal / leaf: the flat shape turns in 3D (x squashed by |cos|), so it flips as it falls
  function petalT15(ctx, x, y, s, rot, tum, C, a) {
    if (!(a > 0.02) || !(s > 0.1)) return; var c = Math.cos(tum);
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.scale(1, 0.18 + 0.82 * Math.abs(c)); petal14(ctx, -s * 0.7, 0, s, 0, c < 0 && !S14.low ? EL.flowerB || C : C, a); ctx.restore();
  }
  function leafT15(ctx, x, y, s, rot, tum, C, a) {
    if (!(a > 0.02) || !(s > 0.1)) return; var c = Math.cos(tum);
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.scale(1, 0.18 + 0.82 * Math.abs(c)); leaf14(ctx, 0, 0, s, 0, C, a); ctx.restore();
  }
  // hard-edged ink splatter: an irregular blot, satellite drops and elongated flicks thrown along ang
  function splat15(ctx, x, y, r, ang, seed, col, a) {
    if (!(a > 0.02) || !(r > 0.15)) return; var i, n = 11;
    ga(ctx, a); ctx.fillStyle = col; ctx.beginPath();
    for (i = 0; i <= n; i++) { var an = i * 6.2832 / n, rr = r * (0.62 + 0.5 * hh(i % n, seed)) * (i & 1 ? 0.8 : 1.08); if (!i) ctx.moveTo(x + Math.cos(an) * rr, y + Math.sin(an) * rr); else ctx.lineTo(x + Math.cos(an) * rr, y + Math.sin(an) * rr); }
    ctx.closePath(); ctx.fill();
    for (i = 0; i < (S14.low ? 3 : 7); i++) {
      var da = ang + (hh(i, seed + 1) - 0.5) * 1.6, dd = r * (1.3 + 1.8 * hh(i, seed + 2)), dr = r * (0.12 + 0.2 * hh(i, seed + 3)), px = x + Math.cos(da) * dd, py = y + Math.sin(da) * dd, tl = dr * (2 + 3 * hh(i, seed + 4));
      ctx.beginPath(); ctx.arc(px, py, dr, 0, 6.2832); ctx.fill();
      ctx.beginPath(); ctx.moveTo(px - Math.sin(da) * dr * 0.8, py + Math.cos(da) * dr * 0.8); ctx.lineTo(px - Math.cos(da) * tl, py - Math.sin(da) * tl); ctx.lineTo(px + Math.sin(da) * dr * 0.8, py - Math.cos(da) * dr * 0.8); ctx.closePath(); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  // kanji-free brush sigil: an enso circle (one open, swelling brush stroke), four brush ticks and a dot ring. k = how far it is drawn.
  function enso15(ctx, x, y, R, fy, rot, k, C, a) {
    if (!(a > 0.02) || !(R > 0.4) || !(k > 0.01)) return; var i;
    pArc(x, y, R, R * 0.94, rot, rot + 5.7 * EASE.out(k), fy, S14.low ? 18 : 34, R * 0.03, 7, rot); rib(ctx, Math.max(0.5, R * 0.13), 0.22, 0.25, C, a, 1);
    if (S14.low) return;
    pArc(x, y, R * 0.7, R * 0.72, rot + 3.4, rot + 3.4 + 3.6 * EASE.out(seg(k, 0.25, 1)), fy, 20, 0, 0, 0); rib(ctx, Math.max(0.3, R * 0.06), 0.5, 0.3, C, a * 0.9, 16 | 32);
    ga(ctx, a * EASE.out(seg(k, 0.4, 1))); ctx.fillStyle = C.ink;
    for (i = 0; i < 4; i++) { var an = rot + 0.8 + i * 1.5708, cx = x + Math.cos(an) * R * 0.84, cy = y + Math.sin(an) * R * 0.84 * fy, l = R * 0.16, c = Math.cos(an + 0.7), s = Math.sin(an + 0.7) * fy;
      ctx.beginPath(); ctx.moveTo(cx - c * l, cy - s * l); ctx.quadraticCurveTo(cx + s * l * 0.3, cy - c * l * 0.3, cx + c * l, cy + s * l); ctx.lineTo(cx + c * l * 0.6, cy + s * l * 0.6 + l * 0.15); ctx.closePath(); ctx.fill(); }
    ctx.fillStyle = C.hi; ctx.beginPath();
    for (i = 0; i < 8; i++) { var b = -rot * 0.6 + i * 0.785; ctx.moveTo(x + Math.cos(b) * R * 0.5 + R * 0.04, y + Math.sin(b) * R * 0.5 * fy); ctx.arc(x + Math.cos(b) * R * 0.5, y + Math.sin(b) * R * 0.5 * fy, R * 0.04, 0, 6.2832); }
    ctx.fill(); ctx.globalAlpha = 1;
  }
  // concentrated speed-line backdrop behind a big hit: tapered wedges aimed at the focus, with a pale band so they read on dark maps
  function speedBack15(ctx, x, y, r0, r1, n, a, seed, C, rot, spread) {
    if (!(a > 0.02)) return; if (S14.low) n = Math.ceil(n * 0.5);
    speed14(ctx, x, y, r0, r1, n, rot, spread, C.ink, a * 0.75, seed, 0.9);
    if (!S14.low) speed14(ctx, x, y, r0 * 1.2, r1 * 0.9, (n * 0.6) | 0, rot, spread, C.hi, a * 0.45, seed + 31, 0.35);
  }
  // ground ripples: n broken brush ellipses expanding with ease-out, each fading as it grows
  function ripple15(ctx, x, y, t, life, rx, C, a, n, gap) {
    if (!(a > 0.02) || t < 0) return; var i;
    for (i = 0; i < n; i++) {
      var k = (t - i * gap) / life; if (k <= 0 || k >= 1) continue; var e = EASE.out(k), fa = a * ss15(k / 0.1) * (1 - ss15(k));
      pArc(x, y, rx * (0.15 + 0.85 * e), rx * (0.15 + 0.85 * e), -3.0 + i, 2.6 + i, 0.24, S14.low ? 14 : 26, 0, 0, 0); rib(ctx, 0.5 + 0.6 * (1 - e), 0.5, 0.35, C, fa, 1 | 4 | 16 | 32);
    }
  }
  // rising steam / smoke curls: short S ribbons drifting up and sideways, fading in and out
  function steam15(ctx, x, y, n, t, life, seed, C, a, spread, rise) {
    if (!(a > 0.02) || t < 0) return; var i; if (S14.low) n = Math.ceil(n * 0.5);
    for (i = 0; i < n; i++) {
      var d = hh(i, seed) * life * 0.4, ag = t - d; if (ag < 0 || ag > life) continue;
      var k = ag / life, e = EASE.out(k), sx = x + (hh(i, seed + 1) - 0.5) * spread + Math.sin(ag * 0.006 + i) * 2 * k, sy = y - rise * e * (0.6 + 0.5 * hh(i, seed + 2)), L = 5 + 4 * hh(i, seed + 3), ph = ag * 0.008 + i;
      pQuad(sx, sy + L * 0.5, sx + Math.sin(ph) * 3, sy, sx - Math.sin(ph) * 2, sy - L * 0.6, 12, 0, 1, 0, 0, 0);
      rib(ctx, 0.7 + 0.6 * e, 0.45, 0.3, C, a * ss15(k / 0.2) * (1 - ss15((k - 0.45) / 0.55)), 16 | 32);
    }
  }
  // drifting residue particles (kind 0 ember, 1 petal, 2 leaf, 3 snow bead, 4 ink flake, 5 spark), born evenly, faded in and out
  function drift15(ctx, kind, x, y, w, h, n, t, life, seed, C, a, vx, vy) {
    if (!(a > 0.02) || t < 0) return; var i; if (S14.low) n = Math.ceil(n * 0.45);
    for (i = 0; i < n; i++) {
      var d = hh(i, seed) * life * 0.5, ag = t - d; if (ag < 0 || ag > life) continue;
      var k = ag / life, s = ag / 1000, ph = hh(i, seed + 4) * 6.28, px = x + (hh(i, seed + 1) - 0.5) * w + vx * s + Math.sin(ag * 0.005 + ph) * 3 * k, py = y + (hh(i, seed + 2) - 0.5) * h + vy * s + Math.cos(ag * 0.004 + ph) * 1.5 * k;
      var fa = a * ss15(k / 0.15) * (1 - ss15((k - 0.6) / 0.4)), sz = 0.8 + 0.7 * hh(i, seed + 3), rot = ph + ag * 0.004;
      if (kind === 1) petalT15(ctx, px, py, 1.6 * sz, rot, ag * 0.01 + ph, C, fa);
      else if (kind === 2) leafT15(ctx, px, py, 1.5 * sz, rot, ag * 0.008 + ph, C, fa);
      else if (kind === 3) bead14(ctx, px, py, 0.45 * sz, C, fa);
      else if (kind === 4) { ga(ctx, fa); ctx.fillStyle = C.ink; ctx.beginPath(); ctx.moveTo(px + Math.cos(rot) * sz * 1.6, py + Math.sin(rot) * sz * 1.6); ctx.lineTo(px + Math.cos(rot + 2.2) * sz, py + Math.sin(rot + 2.2) * sz); ctx.lineTo(px + Math.cos(rot + 4) * sz * 0.7, py + Math.sin(rot + 4) * sz * 0.7); ctx.closePath(); ctx.fill(); }
      else if (kind === 5) star14(ctx, px, py, 1.4 * sz * (0.6 + 0.4 * Math.sin(ag * 0.03 + ph)), rot, S14.rm ? C.hi : C.core, fa);
      else { ga(ctx, fa); ctx.fillStyle = C.hi; ctx.beginPath(); ctx.moveTo(px, py - sz); ctx.lineTo(px + sz * 0.5, py); ctx.lineTo(px, py + sz); ctx.lineTo(px - sz * 0.5, py); ctx.closePath(); ctx.fill(); }
    }
    ctx.globalAlpha = 1;
  }
  // brush marks hanging in the air: a few short dry strokes that stay where a slash was and thin out
  function hang15(ctx, x, y, R, n, ang, t, life, seed, C, a) {
    if (!(a > 0.02) || t < 0) return; var i, k = clamp01(t / life);
    for (i = 0; i < n; i++) {
      var an = ang + (hh(i, seed) - 0.5) * 1.2, ox = x + (hh(i, seed + 1) - 0.5) * R, oy = y + (hh(i, seed + 2) - 0.5) * R * 0.6, L = R * (0.35 + 0.35 * hh(i, seed + 3)) * (1 - 0.3 * k), c = Math.cos(an), s = Math.sin(an);
      pQuad(ox - c * L, oy - s * L, ox - s * L * 0.15, oy + c * L * 0.15, ox + c * L, oy + s * L, 14, 0, 1, 0, 0, 0);
      rib(ctx, (0.9 + 0.6 * hh(i, seed + 4)) * (1 - 0.5 * k), 0.3, 0.3, C, a * (1 - ss15((k - 0.35) / 0.65)), 16);
    }
  }
  // ---------------------------------------------------------------- v15 signature: the element ribbon on the measured swing
  // The centreline is a smooth spiral around the measured grip (hand on the cast frame): it starts at the measured wind-up tip angle,
  // passes the measured cast tip angle at s = sg and carries on for a follow-through that tightens into a crest curl at the end.
  // Angle and radius are one smooth polynomial each, so the stroke has no corners; it is re-sampled every frame between frames.
  function tp15(s) {
    var P = TP15, sg = P.sg, D = Math.abs(P.d), sn = P.d < 0 ? -1 : 1;
    var be = (D - (D + P.ft) * sg) / (sg * sg - sg), al = D + P.ft - be;   // Theta(s) = al s + be s^2 : Theta(sg) = D, Theta(1) = D + ft
    var th = P.a0 + sn * (al * s + be * s * s + P.cu * Math.pow(s, 5)), rr = P.rb * (1 + P.grow * s * s) * (1 - P.tight * Math.pow(s, 6));
    PT.x = P.hx + Math.cos(th) * rr; PT.y = P.hy + Math.sin(th) * rr * P.fy; PT.a = th + sn * 1.5708; return PT;
  }
  function cyc15(t, per, i, seed) { var v = t / per + hh(i, seed); return v - Math.floor(v); }   // looping particle phase 0..1
  var TR15 = { kind: 'flame', C: null, W: 3, seed: 0 };
  // draws the ribbon segment k0..k1 of the path; dis = 0..1 dissolve into hanging dry-brush marks
  function trail15(ctx, kind, k0, k1, W, a, dis, T, fl) {
    if (!(a > 0.02) || !(k1 - k0 > 0.015)) return;
    var low = S14.low, n = kind === 'thunder' ? (low ? 12 : 17) : low ? 18 : 40, i, C = trailPal(kind), w = W * (1 - 0.45 * dis), fa = a * (1 - 0.8 * dis);
    DRY15 = T.seed * 3 + 11;
    for (i = 0; i < n; i++) { tp15(k0 + (k1 - k0) * i / (n - 1)); SX[i] = PT.x; SY[i] = PT.y; } SN = n;
    if (kind === 'thunder') zig15(n, W * 1.7, T.seed + ((T.t / 70) | 0));
    rib(ctx, w, 0.8, 0.18, C, fa, (fl == null ? 1 | 8 : fl)); save15();
    if (dis > 0.05) {   // brush echoes left hanging where the stroke was
      for (i = 0; i < n; i++) { SX[i] = R15X[i] + R15NX[i] * W * 0.7; SY[i] = R15Y[i] + R15NY[i] * W * 0.7; } SN = n;
      rib(ctx, W * 0.32, 0.55, 0.3, C, a * Math.sin(Math.PI * Math.min(1, dis * 1.1)) * 0.8, 16 | 4);
      for (i = 0; i < n; i++) { SX[i] = R15X[i] - R15NX[i] * W * 0.5; SY[i] = R15Y[i] - R15NY[i] * W * 0.5; } SN = n;
      rib(ctx, W * 0.22, 0.4, 0.3, C, a * Math.sin(Math.PI * Math.min(1, dis * 1.1)) * 0.6, 16 | 4 | 2);
    }
    var da = a * (1 - dis);
    if (da > 0.03) trailDeco(ctx, kind, C, W, da, T, k1);
  }
  function trailPal(kind) {
    return kind === 'flame' ? EL.flame : kind === 'thunder' ? EL.thunder : kind === 'water' ? EL.water : kind === 'ice' ? EL.ice : kind === 'wind' ? EL.wind :
      kind === 'shadow' ? EL.inkS : kind === 'mist' ? EL.mist : kind === 'moon' ? EL.moon : kind === 'flower' ? EL.flower : kind === 'insect' ? EL.insect : kind === 'venom' ? EL.venom : EL.flame;
  }
  // zigzag: alternate points thrown off the centreline (ends pinned)
  function zig15(n, J, seed) {
    for (var i = 1; i < n - 1; i += 2) {
      var dx = SX[i + 1] - SX[i - 1], dy = SY[i + 1] - SY[i - 1], L = Math.sqrt(dx * dx + dy * dy) || 1, o = J * (0.45 + 0.55 * hh(i, seed)) * ((i >> 1) & 1 ? 1 : -1) * Math.sin(Math.PI * i / (n - 1));
      SX[i] += -dy / L * o; SY[i] += dx / L * o;
    }
  }
  function edge15(i, f) { PT.x = R15X[i] + R15NX[i] * R15W[i] * f; PT.y = R15Y[i] + R15NY[i] * R15W[i] * f; PT.a = Math.atan2(R15NY[i], R15NX[i]); return PT; }
  function line15(ctx, f, i0, i1, col, lw, a) {
    ga(ctx, a); ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.beginPath();
    for (var i = i0; i <= i1; i++) { var x = R15X[i] + R15NX[i] * R15W[i] * f, y = R15Y[i] + R15NY[i] * R15W[i] * f; if (i === i0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
    ctx.stroke();
  }
  function trailDeco(ctx, kind, C, W, a, T, k1) {
    var n = R15N, low = S14.low, i, j, st = low ? 4 : 2, t = T.t, tx, ty, ang, tang;
    if (n < 6) return;
    var i0 = (n * 0.1) | 0, i1 = (n * 0.88) | 0;
    if (kind === 'water' || kind === 'ice') {
      var Fm = EL.foamW;
      if (!low) {
        line15(ctx, 0.42, i0, i1, C.core, 0.42, a * 0.9);   // white highlight line
        ctx.strokeStyle = C.hi; ctx.lineWidth = 0.26; ga(ctx, a * 0.6);   // koi-scale / wave pattern rows
        for (i = 3; i < n - 3; i += 3) { tang = Math.atan2(R15Y[i + 1] - R15Y[i - 1], R15X[i + 1] - R15X[i - 1]); for (j = 0; j < 2; j++) { edge15(i + j, j ? 0.12 : -0.3); var sr = R15W[i] * 0.3; if (sr < 0.25) continue; ctx.beginPath(); ctx.arc(PT.x, PT.y, sr, tang + 3.1416 - 1.3, tang + 3.1416 + 1.3); ctx.stroke(); } }
      }
      for (i = 2; i < n - 2; i += st) {   // foam scallops on the outer edge
        edge15(i, 0.92); var fr = R15W[i] * 0.34 * (0.75 + 0.35 * hh(i, 5)); if (fr < 0.2) continue;
        ga(ctx, a); ctx.fillStyle = Fm.ink; ctx.beginPath(); ctx.arc(PT.x, PT.y, fr + 0.35, PT.a - 1.75, PT.a + 1.75); ctx.fill();
        ctx.fillStyle = Fm.mid; ctx.beginPath(); ctx.arc(PT.x, PT.y, fr, PT.a - 1.6, PT.a + 1.6); ctx.fill();
      }
      for (j = 0; j < (low ? 2 : 4); j++) {   // crest curls rolling back off the edge
        i = Math.min(n - 2, ((0.3 + j * 0.22) * (n - 1)) | 0); edge15(i, 1.05); var cr = R15W[i] * (j === 3 ? 1.1 : 0.75); if (cr < 0.4) continue;
        curl14(ctx, PT.x + Math.cos(PT.a) * cr * 0.6, PT.y + Math.sin(PT.a) * cr * 0.6, cr, PT.a + 3.1416 + t * 0.004, 1.15, Math.max(0.35, cr * 0.3), Fm, a, -1);
      }
      for (j = 0; j < (low ? 5 : 12); j++) {   // spray droplets thrown off the crest, looping
        var k = cyc15(t, 420, j, T.seed + 3); i = 2 + ((hh(j, T.seed + 4) * (n - 4)) | 0); edge15(i, 1);
        var sd = W * (0.4 + 2.6 * EASE.out(k)), px = PT.x + Math.cos(PT.a) * sd, py = PT.y + Math.sin(PT.a) * sd + 6 * k * k;
        bead14(ctx, px, py, (0.35 + 0.4 * hh(j, 9)) * (1 - 0.5 * k), kind === 'ice' ? EL.ice : C, a * Math.sin(Math.PI * k));
      }
    } else if (kind === 'flame') {
      var D = EL.flameD;
      for (i = 2; i < n - 1; i += st) {   // layered flame-scroll tongues licking back off the outer edge
        edge15(i, 0.75); tang = Math.atan2(R15Y[i] - R15Y[i - 1], R15X[i] - R15X[i - 1]);
        var L = R15W[i] * (1.1 + 0.9 * hh(i, 3)) * (0.85 + 0.2 * Math.sin(t * 0.02 + i)); if (L < 0.4) continue;
        tongue(ctx, PT.x, PT.y, PT.a - Math.sign(Math.sin(PT.a - tang)) * 0.75, L, R15W[i] * 0.36 + 0.2, i & 2 ? C : EL.ember, a, (hh(i, 4) - 0.5) * 1.6);
      }
      if (!low) for (i = 4; i < n - 2; i += 4) { edge15(i, -0.7); tongue(ctx, PT.x, PT.y, PT.a, R15W[i] * 0.8, R15W[i] * 0.25 + 0.15, D, a * 0.9, (hh(i, 6) - 0.5)); }
      if (!low) line15(ctx, -0.05, i0, i1, C.core, 0.38, a * 0.85);
      for (j = 0; j < (low ? 1 : 3); j++) { i = Math.min(n - 2, ((0.35 + j * 0.3) * (n - 1)) | 0); edge15(i, 1); var fr2 = R15W[i] * (j === 2 ? 0.95 : 0.6); if (fr2 > 0.4) curl14(ctx, PT.x, PT.y, fr2, PT.a + t * 0.006, 1.2, Math.max(0.3, fr2 * 0.32), j & 1 ? D : C, a, 1); }
      for (j = 0; j < (low ? 4 : 10); j++) {   // ember flecks rising off the edge
        var ke = cyc15(t, 520, j, T.seed + 5); i = 2 + ((hh(j, T.seed + 6) * (n - 4)) | 0); edge15(i, 1.1);
        var ex = PT.x + Math.sin(t * 0.006 + j) * 2 * ke, ey = PT.y - 9 * EASE.out(ke), er = 0.55 * (1 - 0.6 * ke);
        ga(ctx, a * Math.sin(Math.PI * ke)); ctx.fillStyle = EL.ember.mid; ctx.beginPath(); ctx.moveTo(ex, ey - er * 1.6); ctx.lineTo(ex + er, ey); ctx.lineTo(ex, ey + er * 1.6); ctx.lineTo(ex - er, ey); ctx.closePath(); ctx.fill();
      }
    } else if (kind === 'thunder') {
      if (!low) line15(ctx, 0, i0, i1, S14.rm ? C.hi : C.core, 0.55, a);
      var q = (t / 70) | 0;
      for (j = 0; j < (low ? 2 : 5); j++) {   // branching crackle off the vertices
        i = 3 + ((hh(j, T.seed + q) * (n - 6)) | 0); edge15(i, hh(j, q + 3) > 0.5 ? 1 : -1); var bl = W * (1.8 + 2.2 * hh(j, q + 1)), ba = PT.a + (hh(j, q + 2) - 0.5) * 1.2;
        bolt14(ctx, PT.x, PT.y, PT.x + Math.cos(ba) * bl, PT.y + Math.sin(ba) * bl, 5, bl * 0.25, 0.45, T.seed + j + q * 7, C, a * (0.5 + 0.5 * Math.sin(t * 0.05 + j)), 1);
      }
      for (j = 0; j < (low ? 2 : 4); j++) { var kq = cyc15(t, 260, j, T.seed + 8); i = 2 + ((hh(j, T.seed + 9) * (n - 4)) | 0); edge15(i, 1.2); star14(ctx, PT.x, PT.y, 1.4 + W * 0.4 * Math.sin(Math.PI * kq), t * 0.01, S14.rm ? C.hi : C.core, a * Math.sin(Math.PI * kq)); }
    } else if (kind === 'wind') {
      for (j = 0; j < 2; j++) {   // companion gust lines
        if (low && j) break; var f = j ? -1.25 : 1.35;
        for (i = 0; i < n; i++) { SX[i] = R15X[i] + R15NX[i] * (R15W[i] * f + (j ? -0.6 : 0.6)); SY[i] = R15Y[i] + R15NY[i] * (R15W[i] * f + (j ? -0.6 : 0.6)); } SN = n;
        rib(ctx, W * 0.3, j ? 0.6 : 0.75, 0.2, j ? EL.leaf : C, a * 0.9, 16 | 32);
      }
      for (j = 0; j < (low ? 2 : 4); j++) {   // sharp gust hooks
        i = Math.min(n - 2, ((0.25 + j * 0.22) * (n - 1)) | 0); edge15(i, j & 1 ? -1.1 : 1.1); var hr = R15W[i] * 0.8 + 0.6;
        curl14(ctx, PT.x, PT.y, hr, PT.a + 3.1416, 0.85, Math.max(0.3, hr * 0.3), C, a, j & 1 ? 1 : -1);
        spikes14(ctx, PT.x + Math.cos(PT.a) * hr, PT.y + Math.sin(PT.a) * hr, hr * 0.8, 2, j, C.ink, a * 0.8, PT.a);
      }
      for (j = 0; j < (low ? 3 : 7); j++) { var kl = cyc15(t, 600, j, T.seed + 2); i = 2 + ((hh(j, T.seed + 1) * (n - 4)) | 0); edge15(i, 1.4 + 2 * kl); leafT15(ctx, PT.x, PT.y, 1.3, t * 0.01 + j, t * 0.012 + j * 2, j & 1 ? EL.leaf : EL.maple, a * Math.sin(Math.PI * kl)); }
    } else if (kind === 'shadow') {
      var B = EL.blood;
      if (!low) { line15(ctx, 0.9, i0, i1, B.mid, 0.5, a); line15(ctx, -0.35, i0 + 2, i1 - 4, C.hi, 0.25, a * 0.6); }
      edge15(n - 3, 0); splat15(ctx, PT.x, PT.y, W * 0.9, Math.atan2(R15Y[n - 1] - R15Y[n - 4], R15X[n - 1] - R15X[n - 4]), T.seed + 4, C.ink, a);
      if (!low) { edge15(3, 0); splat15(ctx, PT.x, PT.y, W * 0.55, Math.atan2(R15Y[0] - R15Y[4], R15X[0] - R15X[4]), T.seed + 9, C.ink, a * 0.85); }
      for (j = 0; j < (low ? 3 : 8); j++) { var kf = cyc15(t, 560, j, T.seed + 6); i = 2 + ((hh(j, T.seed + 7) * (n - 4)) | 0); edge15(i, 1.2 + 2.5 * kf); drift1(ctx, PT.x, PT.y + 3 * kf, 0.9, t * 0.01 + j, j & 2 ? B : C, a * Math.sin(Math.PI * kf)); }
    } else if (kind === 'mist' || kind === 'venom') {
      for (j = 0; j < (low ? 2 : 4); j++) { i = Math.min(n - 2, ((0.2 + j * 0.22) * (n - 1)) | 0); edge15(i, j & 1 ? -1 : 1); var mr = R15W[i] * 0.8 + 0.5; curl14(ctx, PT.x, PT.y, mr, PT.a + t * 0.004, 1.1, Math.max(0.3, mr * 0.3), C, a * 0.9, j & 1 ? 1 : -1); }
      for (j = 0; j < (low ? 3 : 8); j++) { var km = cyc15(t, 640, j, T.seed + 2); i = 2 + ((hh(j, T.seed + 3) * (n - 4)) | 0); edge15(i, 1 + 2 * km); if (kind === 'venom') bead14(ctx, PT.x, PT.y - 3 * km, 0.6 * (1 - 0.4 * km), EL.venom, a * Math.sin(Math.PI * km)); else leafT15(ctx, PT.x, PT.y - 2 * km, 1.1, t * 0.01 + j, t * 0.01 + j, EL.leaf, a * Math.sin(Math.PI * km) * 0.9); }
    } else if (kind === 'moon') {
      for (i = 3; i < n - 2; i += low ? 8 : 5) { edge15(i, 1.15); moon14(ctx, PT.x, PT.y, R15W[i] * 0.5 + 0.4, PT.a + 1.57, C, a); }
      for (j = 0; j < (low ? 2 : 5); j++) { var ks = cyc15(t, 380, j, T.seed + 5); i = 2 + ((hh(j, T.seed + 6) * (n - 4)) | 0); edge15(i, 1.5 + ks); star14(ctx, PT.x, PT.y, 1.6 * Math.sin(Math.PI * ks), t * 0.01, S14.rm ? C.hi : C.core, a * Math.sin(Math.PI * ks)); }
    } else if (kind === 'flower') {
      if (!low) line15(ctx, 0.4, i0, i1, C.core, 0.35, a * 0.7);
      for (j = 0; j < (low ? 4 : 11); j++) { var kp = cyc15(t, 700, j, T.seed + 2); i = 2 + ((hh(j, T.seed + 3) * (n - 4)) | 0); edge15(i, 1 + 3 * EASE.out(kp)); petalT15(ctx, PT.x, PT.y + 4 * kp * kp, 1.5, t * 0.004 + j, t * 0.012 + j * 1.7, j % 3 ? C : EL.flowerB, a * Math.sin(Math.PI * kp)); }
    } else if (kind === 'insect') {
      if (!low) line15(ctx, 0.5, i0, i1, C.acc, 0.3, a * 0.7);
      for (j = 0; j < (low ? 2 : 5); j++) { var ki = cyc15(t, 640, j, T.seed + 2); i = 2 + ((hh(j, T.seed + 3) * (n - 4)) | 0); edge15(i, 1.4 + 3 * ki); moth14(ctx, PT.x, PT.y - 3 * ki, 1.7, Math.sin(t * 0.01 + j) * 0.4, Math.sin(t * 0.05 + j * 2), C, a * Math.sin(Math.PI * ki)); }
    }
    ctx.globalAlpha = 1;
  }
  function drift1(ctx, x, y, sz, rot, C, a) { if (!(a > 0.02)) return; ga(ctx, a); ctx.fillStyle = C.ink; ctx.beginPath(); ctx.moveTo(x + Math.cos(rot) * sz * 1.6, y + Math.sin(rot) * sz * 1.6); ctx.lineTo(x + Math.cos(rot + 2.2) * sz, y + Math.sin(rot + 2.2) * sz); ctx.lineTo(x + Math.cos(rot + 4) * sz * 0.7, y + Math.sin(rot + 4) * sz * 0.7); ctx.closePath(); ctx.fill(); ctx.globalAlpha = 1; }
  // ---------------------------------------------------------------- v15 Mage Spirits: fox and crane spirits of mist and brush
  // (replaces v14's little ghosts) Five spirits, alternating fox and crane, gather round the staff, run / fly out on curving paths
  // trailing mist ribbons and leaves, and dissolve on arrival into a mist crest curl, a brush ring and a scatter of leaves.
  EL.spiritF = { ink: '#0b2a20', dark: '#2a8a66', mid: '#a6f0cf', hi: '#f0fff8', core: '#ffffff', acc: '#ffcf4a' };
  EL.spirit = { ink: '#121c3a', dark: '#4a68b0', mid: '#cfe0ff', hi: '#ffffff', core: '#ffffff', acc: '#ffcf4a' };
  function fox15(ctx, x, y, s, ang, t, C, a, i) {
    if (!(a > 0.02)) return; var low = S14.low, ph = t * 0.032 + i * 1.3, j;
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang); if (Math.cos(ang) < 0) ctx.scale(1, -1);
    // plume tail: a long swelling brush stroke that ends in a mist curl
    pQuad(-0.6 * s, 0.1 * s, -3.4 * s, -1.6 * s + Math.sin(ph) * 0.6 * s, -6.2 * s, 0.3 * s + Math.sin(ph + 1) * 0.5 * s, low ? 12 : 22, 0, 1, 0, 0, 0);
    rib(ctx, 1.15 * s, 0.55, 0.2, C, a, 1 | 2);
    if (!low) curl14(ctx, -6.2 * s, 0.3 * s + Math.sin(ph + 1) * 0.5 * s, 0.9 * s, ph, 1.2, 0.3 * s, C, a, -1);
    // body
    pQuad(-1.3 * s, 0.25 * s, 0, -0.75 * s, 1.35 * s, -0.15 * s, low ? 8 : 14, 0, 1, 0, 0, 0); rib(ctx, 0.62 * s, 0.45, 0.1, C, a, 4 | 32);
    // legs: four brush flicks in a gallop
    ga(ctx, a); ctx.strokeStyle = C.ink; ctx.lineCap = 'round';
    for (j = 0; j < (low ? 2 : 4); j++) { var lx = (j < 2 ? 0.9 : -0.9) * s + (j & 1) * 0.3 * s, sw = Math.sin(ph * 1.6 + j * 1.6) * 0.7; ctx.lineWidth = 0.26 * s; ln14(ctx, lx, 0.15 * s, lx - (0.5 + sw) * s, 0.9 * s); }
    // head: snout, two ears, cheek ruff
    for (var pass = 0; pass < 3; pass++) {
      if (pass === 2 && low) break; var e = pass === 0 ? 0.22 * s : 0, k = pass === 2 ? 0.7 : 1;
      ctx.fillStyle = pass === 0 ? C.ink : pass === 1 ? C.mid : C.hi; ctx.beginPath();
      ctx.moveTo(1.05 * s - e, -0.15 * s); ctx.lineTo(1.25 * s, (-1.15 - 0.15 * k) * s - e); ctx.lineTo(1.6 * s, -0.55 * s); ctx.lineTo(1.9 * s, (-1.1 - 0.1 * k) * s - e); ctx.lineTo(2.05 * s, -0.4 * s);
      ctx.lineTo(2.75 * s * (pass === 2 ? 0.92 : 1) + e, 0.05 * s); ctx.lineTo(1.75 * s, 0.5 * s + e); ctx.lineTo(1.2 * s, 0.45 * s + e); ctx.closePath(); ctx.fill();
    }
    ctx.strokeStyle = C.ink; ctx.lineWidth = 0.2 * s; ln14(ctx, 1.85 * s, -0.25 * s, 2.25 * s, -0.08 * s);   // eye slit
    if (!low) { ctx.fillStyle = C.acc; ctx.beginPath(); ctx.arc(2.05 * s, -0.17 * s, 0.11 * s, 0, 6.2832); ctx.fill(); ctx.strokeStyle = EL.blood.mid; ctx.lineWidth = 0.14 * s; ln14(ctx, 1.55 * s, 0.05 * s, 2.0 * s, 0.25 * s); }
    if (!low) leaf14(ctx, 1.55 * s, -0.55 * s, 0.4 * s, -0.6, EL.leaf, a);   // a leaf caught on the brow
    ctx.restore(); ctx.globalAlpha = 1;
  }
  function crane15(ctx, x, y, s, ang, t, C, a, i) {
    if (!(a > 0.02)) return; var low = S14.low, f = Math.sin(t * 0.04 + i * 2.1), j;
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang); if (Math.cos(ang) < 0) ctx.scale(1, -1);
    // tail streamers
    for (j = 0; j < (low ? 1 : 2); j++) { pQuad(-0.9 * s, 0, -2.8 * s, (j ? 0.9 : -0.5) * s + Math.sin(t * 0.02 + j) * 0.5 * s, -5 * s, (j ? 0.4 : -0.9) * s, low ? 10 : 18, 0, 1, 0.3 * s, 6, t * 0.01 + j); rib(ctx, 0.32 * s, 0.25, 0.3, C, a, 16 | 2); }
    // far wing, body, near wing (swept brush strokes with feather flicks at the tip)
    for (j = 0; j < 2; j++) {
      var wy = (j ? -2.3 : -1.7) * s * f, wx = (j ? -1.4 : -1.0) * s;
      pQuad(0.4 * s, -0.15 * s, -0.2 * s, wy * 0.6 - 0.3 * s, wx, wy, low ? 8 : 16, 0, 1, 0, 0, 0); rib(ctx, (j ? 0.85 : 0.6) * s, 0.35, 0.15, j ? C : EL.moon, a, j ? 1 : 16);
      if (j && !low) for (var q = 0; q < 3; q++) { var fx = wx + q * 0.35 * s, fy = wy + q * 0.25 * s * (f > 0 ? 1 : -1); ctx.strokeStyle = C.ink; ctx.lineWidth = 0.18 * s; ga(ctx, a); ln14(ctx, fx, fy, fx - 0.8 * s, fy + 0.2 * s * f); }
      if (j === 0) { ga(ctx, a); ctx.fillStyle = C.ink; ctx.beginPath(); ctx.ellipse(0, 0, 1.25 * s, 0.5 * s, 0, 0, 6.2832); ctx.fill(); ctx.fillStyle = C.mid; ctx.beginPath(); ctx.ellipse(0, 0, 1.05 * s, 0.36 * s, 0, 0, 6.2832); ctx.fill(); if (!low) { ctx.fillStyle = C.hi; ctx.beginPath(); ctx.ellipse(0.2 * s, -0.12 * s, 0.6 * s, 0.14 * s, 0, 0, 6.2832); ctx.fill(); } }
    }
    // neck, head, beak, crown mark
    ga(ctx, a); ctx.strokeStyle = C.ink; ctx.lineWidth = 0.42 * s; ctx.beginPath(); ctx.moveTo(0.9 * s, -0.1 * s); ctx.quadraticCurveTo(1.4 * s, -0.7 * s, 1.9 * s, -0.45 * s); ctx.stroke();
    ctx.strokeStyle = C.mid; ctx.lineWidth = 0.22 * s; ctx.stroke();
    ctx.fillStyle = C.ink; ctx.beginPath(); ctx.arc(1.95 * s, -0.45 * s, 0.32 * s, 0, 6.2832); ctx.fill(); ctx.fillStyle = C.hi; ctx.beginPath(); ctx.arc(1.95 * s, -0.48 * s, 0.2 * s, 0, 6.2832); ctx.fill();
    ctx.fillStyle = C.ink; ctx.beginPath(); ctx.moveTo(2.15 * s, -0.55 * s); ctx.lineTo(3.0 * s, -0.35 * s); ctx.lineTo(2.15 * s, -0.32 * s); ctx.closePath(); ctx.fill();
    if (!low) { ctx.fillStyle = EL.blood.mid; ctx.beginPath(); ctx.arc(1.9 * s, -0.68 * s, 0.12 * s, 0, 6.2832); ctx.fill(); ctx.fillStyle = C.acc; ctx.beginPath(); ctx.arc(2.02 * s, -0.48 * s, 0.07 * s, 0, 6.2832); ctx.fill(); }
    ctx.restore(); ctx.globalAlpha = 1;
  }
  function s15Spirits(ctx, L, T) {
    var r = T.r, C = EL.spirit, M = EL.mist, F = T.fin, low = S14.low, i, j, front = L === 'front', n = low ? 3 : 5;
    if (!front) {
      if (r > 120) for (i = 0; i < n; i++) { var tx = T.ox + 4 + i * 6; decal14(ctx, tx, GROUND, 4, '#8a96b8', 0.35 * F * (1 - seg(r, 300, 560)), i); }
      return;
    }
    if (r < 0) charge14(ctx, T.tx, T.ty, T.A, EL.moon, T.seed, 8, 10);
    release14(ctx, T.cx, T.cy, r, C, T.seed + 1, -0.6);
    for (i = 0; i < n; i++) {
      var app = ss15((T.A - i * 0.12) * 2.5), k = wispAt(T, i, r), sz = 1.9 + 0.2 * (i % 3);
      if (k >= 1) {   // dissolve: the spirit unravels into a mist crest curl, a brush ring and leaves
        var bt = r - (i * 24 + 170), bk = EASE.out(seg(bt, 0, 240)), hx = WP.x, hy = WP.y, fa = F * (1 - sseg(bt, 140, 360));
        if (bt < 0) continue;
        var ua = F * (1 - sseg(bt, 0, 120));   // the body thins out as it unravels
        if (ua > 0.03) { if (i & 1) crane15(ctx, hx, hy - bk * 3, sz * (1 + 0.3 * bk), WP.a, T.t, C, ua, i); else fox15(ctx, hx, hy - bk * 3, sz * (1 + 0.3 * bk), WP.a, T.t, EL.spiritF, ua, i); }
        curl14(ctx, hx, hy - 2 - bk * 5, 2 + 3 * bk, bt * 0.01 + i, 1.3, 0.8, C, fa, i & 1 ? 1 : -1);
        if (!low) inkRing(ctx, hx, hy, 2 + 9 * bk, 1.5 + 5 * bk, 0, 0.7 * (1 - bk) + 0.2, EL.moon, fa * 0.8);
        cloud14(ctx, hx, hy - bk * 4, 2 + 3.2 * bk, C, fa * 0.8, T.seed + i * 9, 5);
        flash14(ctx, hx, hy, 5, seg(bt, 0, 110), EL.moon, T.seed + i);
        fling14(ctx, hx, hy, low ? 4 : 8, bt, 520, T.seed + i * 5, -3.1, 0, 15, 50, 25, 1.3, EL.leaf, F, 4);
        continue;
      }
      var tn = low ? 8 : 16;
      if (k > 0) {   // mist ribbon: the path a moment ago
        for (j = 0; j < tn; j++) { wispAt(T, i, r - (tn - 1 - j) * 10); SX[j] = WP.x; SY[j] = WP.y; } SN = tn;
        rib(ctx, 0.75, 0.85, 0.3, M, F * 0.7, 8);
        if (!low) { wispAt(T, i, r - 70); leafT15(ctx, WP.x, WP.y + 2, 1.1, T.t * 0.01 + i, T.t * 0.015 + i, EL.leaf, F * 0.8); }
      } else if (app > 0.05) { pArc(T.cx - 3, T.cy + 1, 8, 8, i * 1.2566 + T.t * 0.009 - 1.4, i * 1.2566 + T.t * 0.009, 0.62, 12, 0, 0, 0); rib(ctx, 0.7, 0.9, 0.2, M, app * F * 0.7, 16); }
      wispAt(T, i, r);
      var g = k > 0 ? 1 : app;
      if (i & 1) crane15(ctx, WP.x, WP.y, sz * (0.5 + 0.5 * g), WP.a, T.t, C, F * g, i); else fox15(ctx, WP.x, WP.y, sz * (0.5 + 0.5 * g), WP.a, T.t, EL.spiritF, F * g, i);
    }
  }
  // ---------------------------------------------------------------- v15 compact geometry (generated by v15/geo.py from the v14 scenes)
  function s15Gale(ctx, L, T) {
    var r = T.r, C = EL.wind, F = T.fin, low = S14.low, i, j, front = L === 'front', mx = T.cx, my = T.cy, D = 16;
    var fk = EASE.out(seg(r, 0, 130)), dis = seg(r, 200, 420);
    if (!front) {
      if (r > 0) for (j = 0; j < 3; j++) for (i = 1; i <= 3; i++) { var s = i / 4, pk = seg(r, s * 130, s * 130 + 200), an = (j - 1) * 0.12; if (pk > 0 && pk < 1) inkRing(ctx, mx + Math.cos(an) * D * s, my + Math.sin(an) * D * s, 1 + 1.5 * pk, 3.5 + 4 * pk, an, 0.6, C, F * (1 - pk) * (j === 1 ? 1 : 0.6)); }
      return;
    }
    if (r < 0) { charge14(ctx, T.tx, T.ty, T.A, C, T.seed, 10, 13); for (i = 0; i < (low ? 1 : 3); i++) curl14(ctx, T.tx - 5 + i * 2, T.ty - 4 + i * 4, 3 * (1 - T.A * 0.5), T.t * 0.02 + i * 2, 1.2, 0.8, C, T.A * 0.9, 1); }
    if (r >= 0) {
      release14(ctx, mx, my, r, C, T.seed + 1, 0);
      for (j = 0; j < 3; j++) {
        if (low && j !== 1) continue;
        var an = (j - 1) * 0.12, ex = mx + Math.cos(an) * D * fk, ey = my + Math.sin(an) * D * fk, s0 = dis;
        var sl = Math.max(s0, 1 - 14 / Math.max(14, D * fk));   // a short drill sleeve wrapped round the arrow, not a beam
        for (i = 0; i < (j === 1 ? 2 : 1); i++) {
          pLine(mx, my, ex, ey, low ? 12 : 22, 2.4 + (j === 1 ? 0.8 : 0), 30, T.t * 0.04 + i * 3.14 + j, 3, sl, 1);
          rib(ctx, j === 1 ? 1.25 : 0.95, 0.75, 0.25, i ? EL.leaf : C, F * (1 - dis), (i === 0 ? 8 : 0) | (i & 1 ? 2 : 0));
        }
        if (!low) for (i = 1; i <= 3; i++) { var cs = i * 0.22; if (cs < fk * 0.9) curl14(ctx, mx + Math.cos(an) * D * cs, my + Math.sin(an) * D * cs + (i & 1 ? -2.5 : 2.5), 1.6, T.t * 0.02 + i + j, 1.1, 0.55, C, F * (1 - dis) * (1 - seg(r, 60 + i * 30, 260 + i * 30)), i & 1 ? 1 : -1); }
        if (fk < 1) arrow14(ctx, ex, ey, an, 9, C, F, 1.5);
        else if (r < 250) arrow14(ctx, ex + (r - 130) * 0.02, ey, an, 9, C, F * (1 - seg(r, 130, 250)), 1.5);
      }
      for (i = 0; i < (low ? 3 : 7); i++) { var lk = clamp01(fk - hh(i, 2) * 0.3), la = T.t * 0.02 + i * 0.9, ld = D * lk; leaf14(ctx, mx + ld + Math.cos(la) * 3, my + Math.sin(la) * 3.2 + ld * 0.02, 1.5, la * 1.6, EL.leaf, F * (1 - dis) * lk); }
      if (r < 120) speed14(ctx, mx + D * fk, my, 3, 20, low ? 4 : 10, 3.14, 0.4, C.ink, 0.5, T.seed, 0.6);
    }
    if (r > 110) {   // the air tears
      var tx = mx + D + 1, tk = EASE.out(seg(r, 110, 200)), ta = F * (1 - seg(r, 230, 400));
      pArc(tx - 5, my, 7 + 3 * tk, 8 + 4 * tk, -1.2 * tk - 0.1, 1.2 * tk + 0.1, 1, low ? 12 : 22, 0.9, 13, 0); rib(ctx, 2.8, 0.5, 0.35, C, ta, 1 | 8);
      if (!low) { pArc(tx - 8, my, 7 + 5 * tk, 8 + 6 * tk, -1 * tk - 0.1, 1 * tk + 0.1, 1, 18, 0.7, 11, 2); rib(ctx, 1.4, 0.5, 0.35, EL.leaf, ta, 16); }
      flash14(ctx, tx, my, 10, seg(r, 110, 210), C, T.seed);
      speed14(ctx, tx, my, 4, 18, low ? 6 : 14, 0, 6.28, C.ink, 0.5 * (1 - seg(r, 120, 220)), T.seed + 2, 0.7);
      fling14(ctx, tx, my, 10, r - 110, 460, T.seed + 3, -2.4, 1.2, 12, 38, 40, 1.4, EL.leaf, F, 4);
      if (!low) for (i = 0; i < 3; i++) curl14(ctx, mx + 7 + i * 7, my - 5 + (i & 1) * 9, 2.4, T.t * 0.01 + i, 1.1, 0.8, C, F * env14(r, 150, 220, 300, 460), i & 1 ? 1 : -1);
    }
  }
  function s15Pierce(ctx, L, T) {
    var r = T.r, C = EL.wind, F = T.fin, low = S14.low, i, front = L === 'front', mx = T.cx, my = T.cy, D = 18;
    var gk = EASE.out(seg(r, 0, 90)), s0 = seg(r, 190, 380), ex = mx + D * gk;
    if (!front) {
      if (r >= 0 && s0 < 1) { pLine(mx, my, ex, my, low ? 18 : 34, 5, 16, T.t * 0.03 + 1.6, 2, s0, 1); rib(ctx, 2, 0.6, 0.2, C, F * 0.8, 2); }
      if (r < 0) sigil14(ctx, T.tx + 1, T.ty, 6 + 4 * T.A, 2.2, T.t * 0.01, C, T.A * 0.9, 6);
      return;
    }
    if (r < 0) {
      charge14(ctx, T.tx, T.ty, T.A, C, T.seed, 12, 16);
      for (i = 0; i < (low ? 2 : 4); i++) { var ca = i * 1.57 + T.t * 0.012, cr = 10 * (1 - T.A) + 3; curl14(ctx, T.tx + Math.cos(ca) * cr, T.ty + Math.sin(ca) * cr, 2.2, ca + 3.14, 1.1, 0.8, C, T.A, 1); }
      lit(ctx); softDot(ctx, T.tx, T.ty, 4 + 6 * T.A, C.hi, 0.8 * T.A); unlit(ctx);
    }
    release14(ctx, mx, my, r, C, T.seed + 1, 0);
    if (r >= 0 && s0 < 1) {
      for (i = 0; i < (low ? 2 : 4); i++) { pLine(mx, my, ex, my, low ? 18 : 34, 6.5, 13, T.t * 0.03 + i * 1.57, 3, s0, 1); rib(ctx, 1.5, 0.7, 0.3, i & 1 ? EL.leaf : C, F, (i === 0 ? 1 | 8 : 0) | (i & 1 ? 2 : 0)); }
      if (!low) for (i = 0; i < 6; i++) { var gs = (hh(i, 9) + r * 0.005) % 1, gx = mx + D * gk * (s0 + (1 - s0) * gs), gy = my + (hh(i, 10) - 0.5) * 14 * gs; ga(ctx, F * (1 - gs)); ctx.strokeStyle = C.ink; ctx.lineWidth = 0.9; ln14(ctx, gx - 7, gy, gx, gy); ctx.strokeStyle = C.hi; ctx.lineWidth = 0.4; ln14(ctx, gx - 6.5, gy, gx, gy); ctx.globalAlpha = 1; }
      for (i = 0; i < (low ? 2 : 3); i++) { var rk = (r * 0.006 + i / 3) % 1, rs = s0 + (1 - s0) * rk, rx = mx + D * gk * rs, ry = 1 + 6.5 * (rs < 0.78 ? 0.25 + 0.75 * rs / 0.78 : (1 - rs) / 0.22); inkRing(ctx, rx, my, 1.2, ry, 0, 0.6, C, F * (1 - rk * 0.6)); }
      for (i = 0; i < (low ? 3 : 8); i++) { var lk = (hh(i, 1) + r * 0.004) % 1, la = T.t * 0.03 + i * 0.8, lr = 6 * (1 - lk) + 1.5; leaf14(ctx, mx + D * gk * (0.15 + 0.8 * lk), my + Math.sin(la) * lr, 1.5, la, EL.leaf, F * (1 - s0)); }
      if (gk < 1 || r < 220) { lit(ctx); softDot(ctx, ex, my, 7, C.mid, 0.7 * F); unlit(ctx); arrow14(ctx, ex + 2, my, 0, 5, C, F * (1 - s0), 1.8); spikes14(ctx, ex + 2, my, 4, 4, 3, C.hi, F * (1 - s0) * 0.9, 0); }
      speed14(ctx, ex, my, 6, 24, low ? 5 : 12, 3.14, 0.35, C.ink, 0.5 * (1 - s0), T.seed + 2, 0.7);
    }
    if (r > 85) {
      var tx = mx + D + 2, tk = EASE.out(seg(r, 85, 180)), ta = F * (1 - seg(r, 220, 420));
      for (i = 0; i < (low ? 1 : 2); i++) { pArc(tx - 6 - i * 3, my, 7 + 4 * tk + i * 3, 8 + 5 * tk + i * 3, -1.3 * tk - 0.1, 1.3 * tk + 0.1, 1, low ? 12 : 22, 1, 13, i * 2); rib(ctx, 3 - i, 0.5, 0.35, i ? EL.leaf : C, ta, 1 | 8); }
      flash14(ctx, tx, my, 13, seg(r, 85, 200), C, T.seed);
      fling14(ctx, tx, my, 14, r - 85, 480, T.seed + 3, -2.6, 1.4, 18, 48, 50, 1.5, EL.leaf, F, 4);
      fling14(ctx, tx, my, 10, r - 85, 360, T.seed + 4, -2.2, 2.2, 24, 56, 0, 0.8, C, F, 0);
      if (!low) for (i = 0; i < 4; i++) curl14(ctx, mx + 6 + i * 7, my + (i & 1 ? 7 : -7), 2.6, T.t * 0.01 + i, 1.2, 0.8, C, F * env14(r, 200, 260, 340, 500), i & 1 ? 1 : -1);
    }
  }
  var RQ15 = [7, 1.5, 13, -15, 19, 0.5, 25, -12, 31, -8];
  function ricoAt15(T, d) {   // position along the bounce path at distance d (0..5 legs) -> PT, PT.a = leg angle
    var leg = Math.min(4, Math.floor(d)), f = d - leg, x0 = leg ? T.cx + RQ15[leg * 2 - 2] : T.cx, y0 = leg ? GROUND + RQ15[leg * 2 - 1] - 2 : T.cy, x1 = T.cx + RQ15[leg * 2], y1 = GROUND + RQ15[leg * 2 + 1] - 2;
    if (leg === 0) { x0 = T.cx; y0 = T.cy; }
    PT.x = x0 + (x1 - x0) * f; PT.y = y0 + (y1 - y0) * f; PT.a = Math.atan2(y1 - y0, x1 - x0); return PT;
  }
  function s15Ricochet(ctx, L, T) {
    var r = T.r, C = EL.wind, M = EL.maple, F = T.fin, low = S14.low, i, front = L === 'front', LEG = 44, d = clamp01(r / (LEG * 5)) * 5;
    if (!front) {
      for (i = 0; i < 4; i++) { var mk = r < 0 ? clamp01(T.A * 4 - i) : 1 - seg(r, (i + 1) * LEG, (i + 1) * LEG + 80); sigil14(ctx, T.cx + RQ15[i * 2], GROUND + RQ15[i * 2 + 1] - 2, 3.6, 1, T.t * 0.01, M, F * mk, 4); }
      return;
    }
    if (r < 0) charge14(ctx, T.tx, T.ty, T.A, C, T.seed, 9, 11);
    release14(ctx, T.cx, T.cy, r, C, T.seed + 1, Math.atan2(GROUND + RQ15[1] - 2 - T.cy, RQ15[0]));
    if (r >= 0) {
      var d0 = Math.max(0, d - 1.6), n = low ? 16 : 34, j;
      for (j = 0; j < n; j++) { ricoAt15(T, d0 + (d - d0) * j / (n - 1)); SX[j] = PT.x; SY[j] = PT.y; } SN = n;
      if (d - d0 > 0.02) { rib(ctx, 2, 0.9, 0.25, C, F, 1 | 8); if (!low) { for (j = 0; j < n; j++) { ricoAt15(T, d0 + (d - d0) * j / (n - 1)); SX[j] = PT.x; SY[j] = PT.y + Math.sin(j * 0.9 + T.t * 0.03) * 1.2; } SN = n; rib(ctx, 0.8, 0.9, 0, M, F, 16); } }
      if (d < 5) { ricoAt15(T, d); arrow14(ctx, PT.x, PT.y, PT.a, 9, C, F, 1.5); }
      for (i = 0; i < 4; i++) {
        var bt = r - (i + 1) * LEG, bx = T.cx + RQ15[i * 2], by = GROUND + RQ15[i * 2 + 1] - 2;
        if (bt < 0) continue;
        flash14(ctx, bx, by, 6, seg(bt, 0, 100), M, T.seed + i);
        inkRing(ctx, bx, by, 2 + 8 * seg(bt, 0, 140), 2 + 8 * seg(bt, 0, 140), 0, 0.7, C, F * (1 - seg(bt, 0, 160)));
        fling14(ctx, bx, by, 7, bt, 520, T.seed + i * 7, -3.1, 0.3, 15, 55, 40, 1.4, i & 1 ? EL.leaf : M, F, 4);
      }
      if (r > LEG * 4) { var ta = F * (1 - seg(r, LEG * 5, LEG * 5 + 160)), tk = EASE.out(seg(r, LEG * 4.6, LEG * 5.4)); var ex = T.cx + RQ15[8], ey = GROUND + RQ15[9] - 2; if (tk > 0) { pArc(ex - 4, ey, 6 + 4 * tk, 7 + 5 * tk, -1.1 * tk - 0.1, 1.1 * tk + 0.1, 1, 16, 0.8, 11, 0); rib(ctx, 2, 0.5, 0.3, C, ta, 1); } }
    }
  }
  function kunaiAt15(T, i, rr, n) {   // kunai i -> PT (x, y, a = flight angle); returns flight progress
    var lx = T.cx + 9 + i * 2.9, ly = GROUND - 0.5, k = clamp01((rr - i * 12) / 95), c1x = (T.cx + lx) * 0.5, c1y = Math.min(T.cy, ly) - 6 + i;
    var m = 1 - k; PT.x = m * m * T.cx + 2 * m * k * c1x + k * k * lx; PT.y = m * m * T.cy + 2 * m * k * c1y + k * k * ly;
    PT.a = Math.atan2(2 * m * (c1y - T.cy) + 2 * k * (ly - c1y), 2 * m * (c1x - T.cx) + 2 * k * (lx - c1x)); return k;
  }
  function s15Kunai(ctx, L, T) {
    var r = T.r, C = EL.insect, F = T.fin, low = S14.low, i, j, front = L === 'front', n = low ? 4 : 7;
    if (!front) {
      for (i = 0; i < n; i++) { var lt = r - i * 12 - 95; if (lt > 0) splat14(ctx, T.cx + 9 + i * 2.9, GROUND, 2.6 * EASE.out(seg(lt, 0, 60)), T.seed + i, C.ink, 0.6 * F); }
      if (r < 0) sigil14(ctx, T.tx, T.ty, 5 + 3 * T.A, 1, T.t * 0.01, C, T.A * 0.8, 5);
      return;
    }
    if (r < 0) { charge14(ctx, T.tx, T.ty, T.A, C, T.seed, 8, 9); for (i = 0; i < 3; i++) kunai14(ctx, T.tx, T.ty, -0.9 + i * 0.5 * T.A, 1.1, T.A); }
    release14(ctx, T.cx, T.cy, r, C, T.seed + 1, 0.3);
    if (r >= 0) for (i = 0; i < n; i++) {
      var k = kunaiAt15(T, i, r, n), x = PT.x, y = PT.y, a = PT.a; if (k <= 0) continue;
      if (k < 1) {
        for (j = 0; j < 10; j++) { kunaiAt15(T, i, r - (9 - j) * 7, n); SX[j] = PT.x; SY[j] = PT.y; } SN = 10;
        rib(ctx, 1.1, 0.9, 0.3, C, F, 8 | 16);
        kunai14(ctx, x, y, r * 0.07 + i, 1.6, F);
        if (((r / 40) | 0) % 2 === i % 2) star14(ctx, x, y - 1, 2.6, r * 0.02, C.core, F);
      } else {
        var lt2 = r - i * 12 - 95;
        kunai14(ctx, x - Math.cos(a) * 2, y - Math.sin(a) * 2, a, 1.6, F * (1 - seg(r, 420, 560)));
        if (lt2 < 80) { spikes14(ctx, x, y, 3 * (1 - lt2 / 80) + 0.5, 6, i, C.ink, F * (1 - lt2 / 80)); spikes14(ctx, x, y, 2 * (1 - lt2 / 80) + 0.3, 6, i, C.mid, F * (1 - lt2 / 80)); }
        if (!low && ((T.t / 70) | 0) % n === i) star14(ctx, x - 1.5, y - 2.5, 2, 0.3, C.core, F);
        if (!low || i % 2 === 0) for (j = 0; j < 2; j++) { var mt = lt2 - j * 30; if (mt > 0) moth14(ctx, x + (j - 0.5) * 6 + Math.sin(mt * 0.012 + j) * 3, y - 3 - mt * 0.05, 2.3, -0.3 + j * 0.6, Math.sin(mt * 0.06 + j), C, F * (1 - seg(mt, 150, 330))); }
      }
    }
    for (i = 0; i < (low ? 2 : 5); i++) {   // escort moths
      var ek = clamp01((r + 60 - i * 15) / 260); if (ek <= 0 || ek >= 1) continue;
      var exx = T.cx + 4 + ek * (17 + i * 2.5), eyy = T.cy - 4 - Math.sin(ek * 3.14) * (8 + i * 3) + i * 2;
      moth14(ctx, exx, eyy, 2.5, 0.2 * Math.sin(T.t * 0.01 + i), Math.sin(T.t * 0.05 + i * 2), C, F * Math.sin(ek * 3.14));
    }
  }
  function s15Aegis(ctx, L, T) {
    var r = T.r, C = EL.thunder, G = EL.gold, F = T.fin, low = S14.low, i, front = L === 'front';
    var sx = Math.max(T.ox + 4, T.bx1 + 9), sy = T.chy - 3, hr = 4.4;
    if (!front) {
      if (r > 0) { cracks14(ctx, sx, GROUND, 24 * EASE.out(seg(r, 0, 90)), 8, T.seed, G, 0.8 * F, 0.9 * F * (1 - seg(r, 200, 450))); }
      if (r > 0) { var dk = EASE.out(seg(r, 0, 150)), da = F * (1 - seg(r, 150, 420)); pArc(sx - 2, GROUND, 20 * dk, 20 * dk, -3.1, -0.04, 0.95, low ? 20 : 36, 0, 0, 0); rib(ctx, 1.6, 0.5, 0.2, C, da, 1 | 4); }
      if (r < 0) sigil14(ctx, sx, GROUND, 6 + 8 * T.A, 0.3, T.A * 2, G, T.A, 6);
      return;
    }
    if (r < 0) charge14(ctx, T.tx, T.ty, T.A, C, T.seed, 8, 9);
    if (r < 40) {   // assemble
      var ak = 1 - seg(r, 0, 40);
      for (i = 0; i < 7; i++) {
        var gi = clamp01((T.A - i * 0.08) * 2.2), hx = sx + HEXO[i * 2] * hr * 1.55 * 0.62, hy = sy + HEXO[i * 2 + 1] * hr * 1.55;
        hex14(ctx, hx, hy, hr * EASE.out(gi), 0, G, ak * gi * F);
      }
      if (T.A > 0.4) for (i = 1; i < 7; i++) if (hh(i, (T.t / 45) | 0) > 0.5) bolt14(ctx, sx, sy, sx + HEXO[i * 2] * hr * 0.96, sy + HEXO[i * 2 + 1] * hr * 1.55, 4, 0.9, 0.35, T.seed + i + ((T.t / 45) | 0), C, ak * T.A, 0);
    }
    if (r >= 0) {
      var ek = EASE.out(seg(r, 0, 260));
      for (i = 0; i < 7; i++) {   // the plates blow out as spinning shards
        var dx = HEXO[i * 2], dy = HEXO[i * 2 + 1] - (i ? 0 : 0.3), dl = Math.sqrt(dx * dx + dy * dy) || 1, d = 20 * ek;
        hex14(ctx, sx + dx / dl * d + dx * hr * 0.96, sy + dy / dl * d * 0.8 + dy * hr * 1.55 + 40 * ek * ek * 0.3, hr * (1 - 0.6 * ek), r * 0.02 * (i & 1 ? 1 : -1), G, F * (1 - seg(r, 120, 300)));
      }
      for (i = 0; i < (low ? 4 : 8); i++) { var ba = i * 6.2832 / (low ? 4 : 8) + 0.2, bk = env14(r, 0, 15, 90, 150); if (bk > 0.02) bolt14(ctx, sx, sy, sx + Math.cos(ba) * 19, sy + Math.sin(ba) * 16, 7, 2, 1, T.seed + i * 7 + ((r / 35) | 0), C, F * bk, 2); }
      flash14(ctx, sx, sy, 14, seg(r, 0, 120), C, T.seed);
      inkRing(ctx, sx, sy, 6 + 17 * ek, 6 + 15 * ek, 0, 1.8 * (1 - ek) + 0.3, C, F * (1 - seg(r, 60, 240)));
      fling14(ctx, sx, sy, 14, r, 420, T.seed + 2, -3.14, 3.14, 30, 70, 120, 1, G, F, 0);
      embers14(ctx, sx, sy + 10, 16, r - 100, 460, T.seed + 3, G, F, 40, 30, 0.8);
    }
  }
  function s15Meteor(ctx, L, T) {
    var r = T.r, C = EL.moonF, Lv = EL.lava, F = T.fin, low = S14.low, i, tx = T.ox, front = L === 'front', fallMs = 160;
    var k = clamp01(r / fallMs), e = k * k, sx0 = tx - 22, sy0 = -60, mx = sx0 + (tx - sx0) * e, my = sy0 + (GROUND - 4 - sy0) * e, ia = r - fallMs;
    if (!front) {
      sigil14(ctx, tx, GROUND, 10 + 10 * EASE.out(seg(T.t, 0, T.c + 60)), 0.3, -T.t * 0.004, EL.moon, F * (1 - seg(ia, 0, 60)), 6);
      if (ia > 0) {
        var ck = EASE.out(seg(ia, 0, 60)), ca = F;
        decal14(ctx, tx, GROUND, 20 * ck, '#120608', 0.8 * ca, 11);
        lit(ctx); softDot(ctx, tx, GROUND, 13 * ck, Lv.mid, 0.6 * ca * (0.8 + 0.2 * Math.sin(T.t * 0.03))); unlit(ctx);
        ga(ctx, ca); ctx.fillStyle = Lv.dark; ctx.beginPath(); ctx.ellipse(tx, GROUND, 13 * ck, 3.2 * ck, 0, 0, 6.2832); ctx.fill();
        ctx.fillStyle = Lv.mid; ctx.beginPath(); ctx.ellipse(tx, GROUND - 0.3, 9 * ck, 2.1 * ck, 0, 0, 6.2832); ctx.fill();
        ctx.fillStyle = Lv.hi; ctx.beginPath(); ctx.ellipse(tx - 1, GROUND - 0.5, 4.5 * ck, 1 * ck, 0, 0, 6.2832); ctx.fill(); ctx.globalAlpha = 1;
        cracks14(ctx, tx, GROUND, 26 * ck, 9, T.seed, Lv, 0.8 * ca, 0.9 * ca);
        for (i = 0; i < (low ? 4 : 9); i++) { var ra = i * 0.698 + 0.2; if (Math.sin(ra) > 0) continue; rock14(ctx, tx + Math.cos(ra) * 15 * ck, GROUND + Math.sin(ra) * 3.6 * ck, 1.6 + hh(i, 3), i, T.seed + i, EL.rock, ca, null); }
        if (!low) for (i = 0; i < 4; i++) cloud14(ctx, tx + (i - 1.5) * 9, GROUND - 6 - seg(ia, 60, 400) * 14, 4 + 3 * seg(ia, 40, 300), EL.smoke, 0.8 * F * (1 - seg(ia, 250, 440)), T.seed + i * 3, 6);
      }
      return;
    }
    if (r < 0) { charge14(ctx, T.tx, T.ty, T.A, EL.moon, T.seed, 10, 12); lit(ctx); softDot(ctx, sx0, sy0, 10 * T.A, C.mid, 0.6 * T.A); unlit(ctx); }
    release14(ctx, T.cx, T.cy, r, EL.moon, T.seed + 1, -1.2);
    if (r >= 0 && k < 1) {
      var ang = Math.atan2(GROUND - 4 - sy0, tx - sx0), bx = -Math.cos(ang), by = -Math.sin(ang);
      for (i = 0; i < (low ? 2 : 3); i++) {   // fire-scroll tail
        var tl = 24 + i * 7;
        pLine(mx + bx * tl, my + by * tl, mx, my, low ? 14 : 26, 2.6 + i, 9 + i * 3, T.t * 0.03 + i * 2, 1, 0, 1); rib(ctx, 6 - i * 1.6, 0.85, 0.2, i === 1 ? EL.moon : C, F * (1 - i * 0.15), i === 0 ? 1 | 8 : 0);
      }
      for (i = 0; i < (low ? 3 : 7); i++) { var tt = 6 + i * 4.5; tongue(ctx, mx + bx * tt + (hh(i, 2) - 0.5) * 6, my + by * tt + (hh(i, 3) - 0.5) * 6, ang + 3.14 + (hh(i, 4) - 0.5) * 0.6, 5 + 3 * hh(i, 5), 1.3, C, F, (hh(i, 6) - 0.5) * 1.5); }
      for (i = 0; i < (low ? 3 : 8); i++) { var dd = 8 + 30 * hh(i, 7) + ((r * 0.05 + i * 3) % 6); rock14(ctx, mx + bx * dd + (hh(i, 8) - 0.5) * 9, my + by * dd + (hh(i, 9) - 0.5) * 9, 0.7 + 0.8 * hh(i, 10), r * 0.02 + i, T.seed + i, EL.rock, F, i & 1 ? Lv.hi : null); }
      speed14(ctx, mx, my, 10, 46, low ? 5 : 11, ang + 3.14, 0.5, C.ink, 0.5, T.seed + 3, 0.8);
      lit(ctx); softDot(ctx, mx, my, 14, C.mid, 0.55); unlit(ctx);
      rock14(ctx, mx, my, 7.5, r * 0.012, T.seed + 99, EL.rock, 1, Lv.hi);
      if (!low) { curl14(ctx, mx + bx * 6 - by * 6, my + by * 6 + bx * 6, 2.6, T.t * 0.02, 1.2, 1, C, F, 1); curl14(ctx, mx + bx * 8 + by * 6, my + by * 8 - bx * 6, 2.2, T.t * 0.02 + 2, 1.2, 0.9, EL.moon, F, -1); }
    }
    if (ia >= 0) {
      flash14(ctx, tx, GROUND - 5, 18, seg(ia, 0, 120), Lv, T.seed);
      if (ia < 120) speed14(ctx, tx, GROUND - 5, 10, 46, low ? 8 : 18, -1.57, 3.6, C.ink, 0.6 * (1 - seg(ia, 30, 120)), T.seed + 7, 1);
      var fk = env14(ia, 0, 40, 160, 300);
      for (i = 0; i < (low ? 4 : 8); i++) { var fa = -1.57 + (i / ((low ? 4 : 8) - 1) - 0.5) * 2; tongue(ctx, tx + (i - 3.5) * 2.6, GROUND, fa, (9 + 11 * hh(i, 12)) * fk, 1.15 * fk + 0.15, i & 1 ? Lv : C, F * fk, (hh(i, 13) - 0.5) * 1.6); }
      inkRing(ctx, tx, GROUND, 6 + 28 * EASE.out(seg(ia, 0, 170)), 2 + 10 * EASE.out(seg(ia, 0, 170)), 0, 2.2 * (1 - seg(ia, 0, 170)) + 0.3, Lv, F * (1 - seg(ia, 60, 200)));
      fling14(ctx, tx, GROUND - 3, 14, ia, 480, T.seed + 2, -2.8, -0.35, 50, 130, 280, 1.5, EL.rock, F, 2);
      embers14(ctx, tx, GROUND - 4, 22, ia, 420, T.seed + 4, Lv, F, 34, 34, 1);
    }
  }
  var CQ15 = [-5, -7, 3, -20, 10, -8, 18, -16];
  function chainAt15(T, d) {   // along the dash path, d in legs (0..4) -> PT
    var leg = Math.min(3, Math.floor(d)), f = d - leg, x0 = leg ? T.ox + CQ15[leg * 2 - 2] : T.chx, y0 = leg ? CQ15[leg * 2 - 1] : T.chy, x1 = T.ox + CQ15[leg * 2], y1 = CQ15[leg * 2 + 1];
    PT.x = x0 + (x1 - x0) * f; PT.y = y0 + (y1 - y0) * f; PT.a = Math.atan2(y1 - y0, x1 - x0); return PT;
  }
  function s15Chain(ctx, L, T) {
    var r = T.r, C = EL.shadow, B = EL.blood, F = T.fin, low = S14.low, i, front = L === 'front', LEG = 34, d = clamp01(r / (LEG * 4)) * 4, snap = seg(r, 210, 230);
    if (!front) {
      if (r > 0 && !low) { var d0 = Math.max(0, d - 1.2), n = 24, j; for (j = 0; j < n; j++) { chainAt15(T, d0 + (d - d0) * j / (n - 1)); SX[j] = PT.x; SY[j] = PT.y; } SN = n; if (d - d0 > 0.02) rib(ctx, 1.8, 0.9, 0.3, C, F * (1 - snap) * 0.8, 16); }
      if (r > 180) splat14(ctx, T.ox + 6, GROUND, 10 * EASE.out(seg(r, 180, 260)), T.seed, C.ink, 0.5 * F);
      return;
    }
    if (r < 0) { charge14(ctx, T.tx, T.ty, T.A, C, T.seed, 8, 9); for (i = 0; i < 4; i++) sigil14(ctx, T.ox + CQ15[i * 2], CQ15[i * 2 + 1], 2.6, 1, T.t * 0.01, B, clamp01(T.A * 4 - i) * 0.8, 3); }
    if (r >= 0) {
      if (snap < 1) {   // chain links paid out along the path
        var total = d * 9, nl = Math.min(low ? 18 : 40, total | 0);
        for (i = 0; i < nl; i++) { chainAt15(T, d - i / 9); link14(ctx, PT.x, PT.y, PT.a, 1.15, (i & 1) === 0, F * (1 - snap) * (1 - i / (nl + 4) * 0.5)); }
      } else {
        for (i = 0; i < (low ? 10 : 26); i++) {   // snapped links fall
          chainAt15(T, 4 - i / 6.5); var st = (r - 230) / 1000, lx = PT.x + (hh(i, 1) - 0.5) * 40 * st, ly = PT.y + (hh(i, 2) - 0.8) * 30 * st + 0.5 * 220 * st * st;
          link14(ctx, lx, Math.min(GROUND - 0.5, ly), PT.a + r * 0.01 * (hh(i, 3) - 0.5), 1.15, i & 1, F * (1 - seg(r, 380, 560)));
        }
      }
      for (i = 0; i < 4; i++) {
        var at = r - (i + 1) * LEG, px = T.ox + CQ15[i * 2], py = CQ15[i * 2 + 1]; if (at < 0) continue;
        var g1 = EASE.out(seg(at, 0, 30)), fd = EASE.in(seg(at, 120, 260));
        inkStroke(ctx, px, py, -0.8 + i * 0.3, 12, 1, 1.6, EL.inkS, F, g1, fd, 16); inkStroke(ctx, px, py, 0.9 - i * 0.2, 12, -1, 1.6, EL.inkS, F, g1, fd, 2 | 16);
        if (!low) inkStroke(ctx, px + 0.6, py - 0.6, -0.8 + i * 0.3, 10, 1, 0.5, B, F, g1, fd, 16);
        flash14(ctx, px, py, 5, seg(at, 0, 80), B, T.seed + i);
        fling14(ctx, px, py, 5, at, 260, T.seed + i * 4, -3.1, 0, 30, 70, 120, 0.6, EL.steel, F, 0);
      }
      if (r > 175) {   // finishing slash
        var x0 = T.ox + CQ15[0] - 8, y0 = CQ15[1] + 4, x1 = T.ox + CQ15[6] + 10, y1 = CQ15[7] - 4, g = EASE.out(seg(r, 175, 215)), fd2 = EASE.in(seg(r, 300, 470));
        if (!low) { lit(ctx); softDot(ctx, (x0 + x1) * 0.5, (y0 + y1) * 0.5, 22 * g, B.mid, 0.4 * F * (1 - fd2)); unlit(ctx); }
        pQuad(x0, y0, (x0 + x1) * 0.5, (y0 + y1) * 0.5 + 5, x1, y1, low ? 14 : 30, fd2, Math.max(fd2 + 0.01, g), 0, 0, 0); rib(ctx, 3.6, 0.4, 0.2, EL.inkS, F, 1);
        if (!low) { pQuad(x0, y0 - 1.5, (x0 + x1) * 0.5, (y0 + y1) * 0.5 + 3.5, x1, y1 - 1.5, 24, fd2, Math.max(fd2 + 0.01, g), 0, 0, 0); rib(ctx, 0.9, 0.4, 0, B, F, 16); }
        flash14(ctx, (x0 + x1) * 0.5, (y0 + y1) * 0.5 + 2, 12, seg(r, 205, 310), B, T.seed);
        if (r < 300) speed14(ctx, (x0 + x1) * 0.5, (y0 + y1) * 0.5, 8, 40, low ? 6 : 14, 0, 6.28, C.ink, 0.55 * (1 - seg(r, 210, 300)), T.seed + 5, 0.8);
        fling14(ctx, (x0 + x1) * 0.5, (y0 + y1) * 0.5, 14, r - 210, 400, T.seed + 6, -3.1, 3.1, 20, 70, 60, 0.9, C, F, 5);
      }
    }
  }
  function s15Rain(ctx, L, T) {
    var r = T.r, C = EL.flower, F = T.fin, low = S14.low, i, front = L === 'front', X = T.ox, N = low ? 10 : 24;
    if (!front) {
      var mk = r < 0 ? T.A : 1 - seg(r, 220, 420);
      sigil14(ctx, X, GROUND, 8 + 12 * EASE.out(clamp01(T.t / (T.c + 80))), 0.3, T.t * 0.003, C, F * mk, 8);
      if (!low) for (i = 0; i < 8; i++) { var pa = i * 0.785 + T.t * 0.003; petal14(ctx, X + Math.cos(pa) * 14, GROUND + Math.sin(pa) * 4, 2.2, pa, C, F * mk * 0.8); }
      if (r > 60) for (i = 0; i < (low ? 4 : 10); i++) { var lt = 80 + 200 * hh(i, 5); if (r < lt) continue; petal14(ctx, X + (hh(i, 6) - 0.5) * 38, GROUND + (hh(i, 7) - 0.5) * 4, 1.1, hh(i, 8) * 6, C, F * 0.85); }
      return;
    }
    if (r < 0) charge14(ctx, T.tx, T.ty, T.A, C, T.seed, 9, 11);
    release14(ctx, T.cx, T.cy, r, C, T.seed + 1, -1.5);
    if (r < 90) {   // skyward shot
      var sk = clamp01((r + 40) / 110), ay = T.cy - 70 * EASE.in(sk), ax = T.cx + 8 * sk;
      if (sk > 0) { pLine(T.cx, T.cy, ax, ay, 18, 1.2, 14, T.t * 0.03, 1, 0, 1); rib(ctx, 1.2, 0.9, 0.2, C, F, 8); arrow14(ctx, ax, ay, -1.5, 8, C, F); }
      fling14(ctx, T.cx, T.cy - 6, 8, r + 40, 300, T.seed + 1, -2.0, -1.1, 20, 70, 60, 1.3, C, F, 3);
    }
    for (i = 0; i < N; i++) {
      var tl = 80 + 200 * hh(i, 5), lx = X + (hh(i, 6) - 0.5) * 38, ly = GROUND + (hh(i, 7) - 0.5) * 4, ft = r - (tl - 90);
      if (ft < 0) continue;
      var aa = 1.36 + (hh(i, 9) - 0.5) * 0.25;
      if (ft < 90) {
        var k = ft / 90, sx = lx - Math.cos(aa) * 62 * (1 - k), sy = ly - Math.sin(aa) * 62 * (1 - k);
        if (!low) { ga(ctx, 0.7 * F); ctx.strokeStyle = C.mid; ctx.lineWidth = 0.6; ln14(ctx, sx - Math.cos(aa) * 14, sy - Math.sin(aa) * 14, sx - Math.cos(aa) * 8, sy - Math.sin(aa) * 8); }
        arrow14(ctx, sx, sy, aa, 8, C, F, 1.25);
      } else {
        var st = ft - 90; arrow14(ctx, lx + Math.cos(aa) * 1.5, ly + Math.sin(aa) * 1.5, aa, 5.5, C, F * (1 - seg(r, 400, 560)));
        if (st < 90) { spikes14(ctx, lx, ly, 3.2 * (1 - st / 90) + 0.6, 6, i, C.ink, F * (1 - st / 90)); spikes14(ctx, lx, ly, 2.2 * (1 - st / 90) + 0.4, 6, i, C.mid, F * (1 - st / 90)); }
        if (i % (low ? 4 : 2) === 0) fling14(ctx, lx, ly, 2, st, 420, T.seed + i, -2.6, -0.5, 15, 40, 40, 1.1, C, F, 3);
      }
    }
    if (r > 120) embers14(ctx, X, -30, low ? 6 : 14, r - 120, 500, T.seed + 7, C, F, 44, -36, 0.9);
  }
  function s15Flurry(ctx, L, T) {
    var r = T.r, C = EL.inkS, B = EL.blood, F = T.fin, low = S14.low, i, front = L === 'front', cx = Math.max(T.cx, T.bx1 + 8), cy = T.cy - 2, n = low ? 4 : 7;
    if (!front) {
      if (r > 40) { splat14(ctx, cx + 2, GROUND, 8 * EASE.out(seg(r, 40, 120)), T.seed, C.ink, 0.6 * F, 0); splat14(ctx, cx + 6, GROUND - 0.4, 3.5 * EASE.out(seg(r, 60, 140)), T.seed + 3, B.dark, 0.6 * F); }
      if (r < 0) sigil14(ctx, T.chx, GROUND, 6 + 6 * T.A, 0.3, T.t * 0.006, C, T.A, 5);
      return;
    }
    if (r < 0) { charge14(ctx, T.tx, T.ty, T.A, C, T.seed, 8, 10); star14(ctx, T.tx, T.ty, 3 * T.A, T.t * 0.02, B.hi, T.A); }
    for (i = 0; i < n; i++) {
      var t0 = -20 + i * 22, gr = EASE.out(seg(r, t0, t0 + 40)), fd = EASE.in(seg(r, t0 + 150, t0 + 300)); if (gr <= 0 || fd >= 1) continue;
      var an = (i & 1 ? 0.5 : -0.6) + (hh(i, 1) - 0.5) * 1.1 + (i % 3 === 2 ? 1.57 : 0), ox = (hh(i, 2) - 0.5) * 9, oy = (hh(i, 3) - 0.5) * 9;
      inkStroke(ctx, cx + ox, cy + oy, an, 18 + 5 * hh(i, 4), 3 * (hh(i, 5) - 0.5), 1.7, C, F, gr, fd, 16);
      if (!low) inkStroke(ctx, cx + ox - Math.sin(an) * 1.6, cy + oy + Math.cos(an) * 1.6, an, 18, 2, 0.7, B, F * 0.9, gr, fd, 16);
      if (gr >= 1 && !low) fling14(ctx, cx + ox + Math.cos(an) * 11, cy + oy + Math.sin(an) * 11, 4, r - t0 - 40, 260, T.seed + i * 3, an - 0.5, an + 0.5, 20, 60, 120, 0.7, C, F, 5);
    }
    if (r > 140) {   // the X
      var xg = EASE.out(seg(r, 140, 175)), xg2 = EASE.out(seg(r, 160, 195)), xf = EASE.in(seg(r, 300, 450));
      if (!low) { lit(ctx); softDot(ctx, cx, cy, 20 * xg, B.mid, 0.5 * F * (1 - xf)); unlit(ctx); }
      inkStroke(ctx, cx, cy, -0.8, 29, -3, 3, C, F, xg, xf, 1);
      inkStroke(ctx, cx, cy, 0.8, 29, 3, 3, C, F, xg2, xf, 1 | 2);
      if (!low) { inkStroke(ctx, cx + 1, cy - 1.5, -0.8, 30, -3, 1, B, F, xg, xf, 16); inkStroke(ctx, cx + 1, cy + 1.5, 0.8, 30, 3, 1, B, F, xg2, xf, 16); }
      flash14(ctx, cx, cy, 13, seg(r, 165, 280), B, T.seed);
      if (r < 260) speed14(ctx, cx, cy, 8, 30, low ? 8 : 18, 0, 6.28, C.ink, 0.6 * (1 - seg(r, 170, 260)), T.seed + 4, 0.9);
      fling14(ctx, cx, cy, 18, r - 170, 420, T.seed + 9, -3.1, 3.1, 20, 80, 60, 0.9, C, F, 5);
      embers14(ctx, cx, cy, 12, r - 200, 380, T.seed + 2, B, F, 30, 20, 0.6);
    }
  }
  // ---------------------------------------------------------------- v15 per-skill set-up, overlays and dispatcher
  // k ribbon element, rb min ribbon radius round the grip (fx frame units), sw min sweep (rad), ft follow-through (rad), W ribbon
  // half-width, cu end curl, ti end tightening, gr radius growth, dir sweep sign override, lay ribbon layer, res residue kind,
  // sb speed-line backdrop (0 = none), it impact time after the cast (ms), gs ground enso, ox / ks fit: scale origin x / size factor
  var CF15 = {
    'Warrior:crescent':  { k: 'flame',   rb: 8,  sw: 1.7, ft: 2.0, W: 3.0, cu: 0.8, ti: 0.35, gr: 0.9, res: 'flame',   sb: 1, it: 95 },
    'Warrior:whirlwind': { k: 'flame',   rb: 9,  sw: 2.4, ft: 3.2, W: 2.6, cu: 0.6, ti: 0.3,  gr: 0.5, res: 'flame',   sb: 0, it: 230, gs: 1 },
    'Warrior:quake':     { k: 'thunder', rb: 7,  sw: 1.6, ft: 1.3, W: 1.5, cu: 0.3, ti: 0.2,  gr: 0.7, res: 'thunder', sb: 1, it: 0, gs: 1 },
    'Warrior:uppercut':  { k: 'flame',   rb: 7,  sw: 1.5, ft: 2.2, W: 2.8, cu: 0.9, ti: 0.35, gr: 1.0, dir: -1, res: 'flame', sb: 1, it: 120 },
    'Warrior:aegis':     { k: 'thunder', rb: 7,  sw: 1.3, ft: 1.5, W: 1.4, cu: 0.4, ti: 0.25, gr: 0.6, res: 'thunder', sb: 1, it: 0 },
    'Mage:bloom':        { k: 'water',   rb: 7,  sw: 1.5, ft: 2.6, W: 3.0, cu: 1.0, ti: 0.4,  gr: 1.0, res: 'water',   sb: 1, it: 60, gs: 1 },
    'Mage:meteor':       { k: 'moon',    rb: 7,  sw: 1.4, ft: 2.0, W: 2.6, cu: 0.8, ti: 0.35, gr: 0.9, res: 'flame',   sb: 1, it: 160 },
    'Mage:spirits':      { k: 'mist',    rb: 7,  sw: 1.4, ft: 2.4, W: 1.0, cu: 1.0, ti: 0.4,  gr: 0.9, res: 'mist',    sb: 0, it: 200 },
    'Mage:frost':        { k: 'ice',     rb: 7,  sw: 1.4, ft: 2.2, W: 2.6, cu: 0.9, ti: 0.4,  gr: 0.9, res: 'ice',     sb: 1, it: 140, gs: 1 },
    'Mage:vortex':       { k: 'moon',    rb: 7,  sw: 1.6, ft: 2.8, W: 2.4, cu: 1.2, ti: 0.45, gr: 0.8, res: 'moon',    sb: 1, it: 180 },
    'Archer:gale':       { k: 'wind',    rb: 6,  sw: 1.4, ft: 1.8, W: 1.9, cu: 0.6, ti: 0.3,  gr: 1.1, res: 'wind',    sb: 0.7, it: 110 },
    'Archer:rain':       { k: 'flower',  rb: 6,  sw: 1.4, ft: 2.0, W: 2.0, cu: 0.8, ti: 0.35, gr: 1.0, dir: -1, res: 'flower', sb: 0, it: 120, gs: 1 },
    'Archer:pierce':     { k: 'wind',    rb: 6,  sw: 1.5, ft: 1.8, W: 2.2, cu: 0.6, ti: 0.3,  gr: 1.1, res: 'wind',    sb: 0.7, it: 85 },
    'Archer:ricochet':   { k: 'wind',    rb: 6,  sw: 1.4, ft: 1.8, W: 1.8, cu: 0.6, ti: 0.3,  gr: 1.0, res: 'wind',    sb: 0, it: 200 },
    'Archer:thornvines': { k: 'flower',  rb: 6,  sw: 1.4, ft: 2.0, W: 2.0, cu: 0.8, ti: 0.35, gr: 1.0, res: 'flower',  sb: 0, it: 60, gs: 1 },
    'Thief:flurry':      { k: 'shadow',  rb: 7,  sw: 1.8, ft: 2.4, W: 2.6, cu: 0.7, ti: 0.3,  gr: 0.8, res: 'shadow',  sb: 1, it: 160 },
    'Thief:shadowstep':  { k: 'shadow',  rb: 7,  sw: 1.6, ft: 2.0, W: 2.4, cu: 0.6, ti: 0.3,  gr: 0.8, res: 'shadow',  sb: 1, it: 40 },
    'Thief:kunai':       { k: 'insect',  rb: 6,  sw: 1.5, ft: 1.8, W: 2.0, cu: 0.6, ti: 0.3,  gr: 1.0, res: 'insect',  sb: 0, it: 120 },
    'Thief:smokebomb':   { k: 'venom',   rb: 6,  sw: 1.4, ft: 2.0, W: 2.0, cu: 0.8, ti: 0.35, gr: 1.0, res: 'venom',   sb: 0, it: 110 },
    'Thief:chaindash':   { k: 'shadow',  rb: 7,  sw: 1.6, ft: 2.0, W: 2.2, cu: 0.6, ti: 0.3,  gr: 0.9, res: 'shadow',  sb: 1, it: 160 }
  };
  var FIT15 = /*@FIT15@*/{"Warrior:crescent":{"ox":null,"ks":0.72},"Warrior:whirlwind":{"ox":null,"ks":0.72},"Warrior:quake":{"ox":10,"ks":0.72},"Warrior:uppercut":{"ox":null,"ks":0.92},"Mage:bloom":{"ox":10,"ks":0.85},"Warrior:aegis":{"ox":null,"ks":0.78},"Mage:spirits":{"ox":null,"ks":0.78},"Mage:meteor":{"ox":10,"ks":0.66},"Mage:frost":{"ox":10,"ks":0.78},"Mage:vortex":{"ox":10,"ks":0.72},"Archer:rain":{"ox":40,"ks":0.92},"Archer:gale":{"ox":null,"ks":0.72},"Archer:thornvines":{"ox":40,"ks":1},"Archer:pierce":{"ox":null,"ks":0.66},"Thief:flurry":{"ox":null,"ks":0.72},"Archer:ricochet":{"ox":null,"ks":0.6},"Thief:smokebomb":{"ox":10,"ks":0.85},"Thief:shadowstep":{"ox":24,"ks":0.6},"Thief:kunai":{"ox":null,"ks":0.66},"Thief:chaindash":{"ox":10,"ks":0.66}}/*@FIT15_END@*/;   // per-skill fit layout: { ox: scale origin x (hero units, null = v14), ks: size factor }
  var IP = { x: 0, y: 0 };
  function ip15(T, id) {   // impact / residue point of each scene (fx frame units)
    var x = T.ox, y = GROUND - 6;
    switch (id) {
      case 'Warrior:crescent': x = T.chx + 13.5; y = Math.min(GROUND - 3, T.chy + 13.4); break;
      case 'Warrior:whirlwind': y = T.chy; break;
      case 'Warrior:quake': y = GROUND - 4; break;
      case 'Warrior:uppercut': x = Math.max(T.cx, T.bx1 + 5); y = -40; break;
      case 'Warrior:aegis': x = Math.max(T.ox + 4, T.bx1 + 9); y = T.chy - 3; break;
      case 'Mage:bloom': y = GROUND - 22; break;
      case 'Mage:meteor': y = GROUND - 5; break;
      case 'Mage:spirits': x = T.ox + 16; y = GROUND - 10; break;
      case 'Mage:frost': x = T.ox + 8; y = GROUND - 8; break;
      case 'Mage:vortex': y = -18; break;
      case 'Archer:gale': x = T.cx + 17; y = T.cy; break;
      case 'Archer:pierce': x = T.cx + 20; y = T.cy; break;
      case 'Archer:ricochet': x = T.cx + 25; y = GROUND - 14; break;
      case 'Thief:flurry': x = Math.max(T.cx, T.bx1 + 8); y = T.cy - 2; break;
      case 'Thief:shadowstep': x = T.ox + 2; y = -9; break;
      case 'Thief:kunai': x = T.cx + 18; y = GROUND - 3; break;
      case 'Thief:chaindash': x = T.ox + 18; y = -16; break;
    }
    IP.x = x; IP.y = y;
  }
  function o15(ctx, L, T, cf, id) {
    var r = T.r, c = T.c, t = T.t, low = S14.low, F15 = 1 - sseg(t, 530, 600), front = L === 'front', P = trailPal(cf.k), s = T.seed;
    ip15(T, id); var ix = IP.x, iy = IP.y;
    if (r < 40) {   // anticipation: brush sigils draw themselves at the tip (and on the ground for the big ones)
      var ak = ss15(T.A * 1.3) * (1 - sseg(r, 0, 40));
      if (front) enso15(ctx, T.tx, T.ty, 3.4 + 2.6 * T.A, 1, t * 0.005, T.A, P, ak * 0.9);
      else if (cf.gs) enso15(ctx, ix, GROUND, 8 + 6 * T.A, 0.3, -t * 0.003, T.A, P, ak * 0.85);
    }
    if ((cf.lay === 'front') === front) {   // the signature ribbon on the measured swing
      var sg = TP15.sg, hd = sg * ss15(seg(t, c - 140, c + 5)) + (1 - sg) * EASE.out(seg(t, c, c + 210)), tl = 0.55 * EASE.io(seg(t, c + 70, c + 420));
      var dis = sseg(t, c + 190, 585), ta = ss15(seg(t, c - 175, c - 105)) * F15;
      trail15(ctx, cf.k, tl, Math.max(tl, hd), cf.W, ta, dis, T);
    }
    var it = r - cf.it;
    if (!front && cf.sb && it > -20) speedBack15(ctx, ix, iy, 5, 27 * cf.sb, 22, env14(it, -10, 40, 130, 280) * F15 * 0.85, s + 5, P, 0, 6.28);
    if (front && it > 0 && !low) {   // impact ring: snaps open with an overshoot and settles
      var ok = back15(seg(it, 0, 190)), ra = F15 * (1 - sseg(it, 90, 260)); if (ra > 0.03) { pArc(ix, iy, 3 + 10 * ok, 3 + 10 * ok, it * 0.004 - 2.6, it * 0.004 + 2.9, 0.75, 30, 0.5, 9, it * 0.01); rib(ctx, 1.3 * (1 - 0.6 * seg(it, 0, 260)) + 0.3, 0.3, 0.3, P, ra, 1); }
    }
    res15(ctx, front, T, cf, F15, ix, iy, it);
  }
  // lingering painted residue: it holds through the aftermath and only fades over the last 70 ms of the pose
  function res15(ctx, front, T, cf, F, ix, iy, it) {
    if (it < 0) return; var a = F * ss15(it / 140), s = T.seed + 40, life = 520, g = GROUND;
    switch (cf.res) {
      case 'water':
        if (!front) { ripple15(ctx, ix, g, it, 420, 20, EL.water, a, 3, 80); decal14(ctx, ix, g, 12 * ss15(it / 200), '#2a5a9a', 0.25 * a, s); }
        else { steam15(ctx, ix, g - 3, 6, it, 460, s, EL.mist, a * 0.8, 26, 14); drift15(ctx, 3, ix, iy, 24, 18, 14, it, 460, s, EL.water, a, 0, -6); }
        break;
      case 'ice':
        if (!front) ripple15(ctx, ix, g, it, 420, 18, EL.ice, a, 2, 110);
        else { drift15(ctx, 3, ix, iy - 6, 30, 20, 16, it, 480, s, EL.ice, a, 0, 10); steam15(ctx, ix, g - 2, 5, it, 460, s, EL.mist, a * 0.7, 24, 10); drift15(ctx, 5, ix, iy - 4, 22, 16, 5, it, 400, s + 3, EL.ice, a); }
        break;
      case 'flame':
        if (!front) steam15(ctx, ix, g - 3, 6, it, 480, s, EL.smoke, a * 0.85, 22, 18);
        else { drift15(ctx, 0, ix, iy, 24, 12, 16, it, 460, s, EL.ember, a, 3, -26); hang15(ctx, ix, iy - 4, 16, low15() ? 2 : 4, -0.5, it, 470, s + 2, EL.flameD, a * 0.9); }
        break;
      case 'thunder':
        if (!front) steam15(ctx, ix, g - 2, 5, it, 460, s, EL.dust, a * 0.7, 26, 10);
        else { drift15(ctx, 5, ix, iy - 6, 28, 18, 8, it, 420, s, EL.thunder, a, 0, -10); hang15(ctx, ix, iy - 6, 16, low15() ? 2 : 3, 0.3, it, 440, s + 4, EL.thunder, a * 0.8); }
        break;
      case 'wind':
        if (front) { drift15(ctx, 2, ix - 4, iy, 16, 14, 12, it, 520, s, EL.leaf, a, -10, 8); drift15(ctx, 2, ix - 4, iy, 14, 10, 6, it, 520, s + 9, EL.maple, a, -6, 10); hang15(ctx, ix - 4, iy, 16, low15() ? 2 : 3, 0, it, 460, s + 2, EL.wind, a * 0.8); }
        break;
      case 'shadow':
        if (!front) splat15(ctx, ix, g, 5 * ss15(it / 120), 0, s, EL.inkS.ink, 0.55 * a);
        else { drift15(ctx, 4, ix, iy, 26, 18, 14, it, 480, s, EL.inkS, a, 4, 10); drift15(ctx, 4, ix, iy, 18, 12, 5, it, 480, s + 5, EL.blood, a, 2, 8); hang15(ctx, ix, iy, 18, low15() ? 2 : 4, -0.6, it, 470, s + 2, EL.inkS, a * 0.9); }
        break;
      case 'mist':
        if (front) { steam15(ctx, ix, iy + 4, 7, it, 480, s, EL.mist, a * 0.85, 30, 12); drift15(ctx, 2, ix, iy, 30, 14, 10, it, 520, s, EL.leaf, a, 0, 6); drift15(ctx, 5, ix, iy - 4, 26, 16, 5, it, 400, s + 2, EL.moon, a * 0.8); }
        break;
      case 'moon':
        if (front) { drift15(ctx, 5, ix, iy, 30, 22, 9, it, 440, s, EL.moon, a); hang15(ctx, ix, iy, 18, low15() ? 2 : 3, 0.8, it, 450, s + 2, EL.moon, a * 0.85); } else steam15(ctx, ix, g - 2, 5, it, 460, s, EL.moonF, a * 0.6, 26, 10);
        break;
      case 'flower':
        if (front) { drift15(ctx, 1, ix, iy - 14, 34, 16, 16, it, 520, s, EL.flower, a, 2, 16); drift15(ctx, 1, ix, iy - 8, 26, 10, 6, it, 520, s + 7, EL.flowerB, a, -2, 12); }
        else ripple15(ctx, ix, g, it, 420, 16, EL.flower, a * 0.7, 2, 120);
        break;
      case 'insect':
        if (front) { for (var i = 0; i < (low15() ? 2 : 4); i++) { var k = clamp01((it - i * 40) / 420); if (k <= 0 || k >= 1) continue; moth14(ctx, ix + (i - 1.5) * 6 + Math.sin(it * 0.01 + i) * 4, iy - 4 - 22 * EASE.out(k), 2.1, Math.sin(it * 0.008 + i) * 0.4, Math.sin(it * 0.05 + i * 2), EL.insect, F * Math.sin(Math.PI * k)); } drift15(ctx, 4, ix, iy, 24, 10, 8, it, 460, s, EL.insect, a, 0, 6); }
        break;
      case 'venom':
        if (front) { drift15(ctx, 3, ix, iy - 6, 28, 16, 12, it, 460, s, EL.venom, a, 0, -10); steam15(ctx, ix, iy, 6, it, 500, s, EL.smokeV, a * 0.8, 30, 16); }
        break;
    }
  }
  function low15() { return S14.low; }
  var WUP = { clip: null, k: 0, off: false, x: 0, y: 0 };
  function windTip(FM, cls, sid) {   // measured wind-up tip (frame 2 of the skill clip; paper doll: u = 0.1), hero-local world units
    if (FM) {
      var cl = frameClipOf(cls, 'skill') || FM.clip;
      if (WUP.clip !== cl || WUP.k !== FM.k || WUP.off !== FM.off) { var fp = cl ? framePts(cl, Math.min(2, cl.n - 1), FM.k, FM.off) : FM.cast; WUP.clip = cl; WUP.k = FM.k; WUP.off = FM.off; WUP.x = fp.tip[0]; WUP.y = fp.tip[1]; }
      PT.x = WUP.x; PT.y = WUP.y; return PT;
    }
    var q = fz(cls, sid, 0.1), a = cls === 'Archer' ? wMuz(q, CUR.muz) : tipPos(q, cls); PT.x = a[0]; PT.y = a[1]; return PT;
  }
  // per-skill viewport fit (same model as the god basic attack fit): extents measured at fxK 1 and 3 (tools/v15_ext.js)
  var SKILL15_REACH = /*@REACH15@*/98/*@REACH15_END@*/;   // widest one-side reach of any v15 skill at fxK 3, hero scale 1 (hero units)
  var EXT15F = /*@EXT15F@*/{"Warrior:crescent":[18,30,64,8,56,86,96,46],"Warrior:quake":[22,40,62,14,80,98,128,44],"Warrior:whirlwind":[26,30,62,6,90,90,90,24],"Warrior:uppercut":[16,42,66,6,50,94,186,20],"Warrior:aegis":[8,46,62,4,32,94,90,52],"Mage:meteor":[30,40,72,12,84,98,206,38],"Mage:bloom":[32,36,70,6,76,94,170,18],"Mage:spirits":[28,34,72,0,62,92,110,4],"Mage:frost":[30,40,68,12,50,98,90,38],"Mage:vortex":[30,38,68,18,74,94,114,56],"Archer:gale":[0,48,48,0,24,98,74,22],"Archer:rain":[2,60,100,6,50,98,230,28],"Archer:pierce":[2,48,50,0,26,98,82,24],"Archer:ricochet":[-2,48,46,4,16,96,60,16],"Archer:thornvines":[4,60,52,6,34,98,106,32],"Thief:flurry":[6,36,54,6,30,84,94,30],"Thief:shadowstep":[12,40,46,8,42,74,64,30],"Thief:kunai":[4,44,50,6,10,88,76,16],"Thief:smokebomb":[8,38,48,4,40,96,84,18],"Thief:chaindash":[10,38,46,16,44,96,98,52]}/*@EXT15F_END@*/, EXT15P = /*@EXT15P@*/{"Warrior:crescent":[44,64,66,14,70,96,102,46],"Warrior:whirlwind":[34,44,62,6,96,90,108,20],"Warrior:quake":[22,62,68,20,80,98,128,44],"Warrior:uppercut":[44,48,78,20,58,98,186,50],"Warrior:aegis":[4,54,62,16,32,96,92,50],"Mage:meteor":[22,50,72,12,84,98,208,38],"Mage:bloom":[20,48,70,6,78,98,170,20],"Mage:spirits":[32,36,70,2,38,96,112,6],"Mage:frost":[16,60,68,20,36,98,92,44],"Mage:vortex":[20,48,58,18,76,94,114,56],"Archer:rain":[10,60,100,10,52,98,230,34],"Archer:gale":[2,44,44,0,22,94,72,12],"Archer:pierce":[4,40,46,0,32,90,76,18],"Archer:ricochet":[2,42,44,4,8,92,60,16],"Thief:flurry":[2,46,44,6,30,94,84,40],"Archer:thornvines":[-2,60,38,6,28,98,106,32],"Thief:shadowstep":[14,92,40,8,42,98,64,30],"Thief:kunai":[20,48,38,6,28,94,66,24],"Thief:smokebomb":[20,40,36,6,40,98,92,30],"Thief:chaindash":[10,78,36,16,44,96,98,52]}/*@EXT15P_END@*/, FIT15_PAD = 10;
  function fit15(id, vp, framed, req) {
    var E = (framed ? EXT15F : EXT15P)[id]; if (!E || !vp) return req;
    var lim0 = vp.sx - FIT15_PAD, lim1 = vp.vw - vp.sx - FIT15_PAD, room, fit = Infinity, i;
    for (i = 0; i < 4; i++) {
      room = i === 0 ? (vp.f < 0 ? lim1 : lim0) : i === 1 ? (vp.f < 0 ? lim0 : lim1) : i === 2 ? vp.sy - FIT15_PAD : vp.vh - vp.sy - FIT15_PAD;
      var b = (E[4 + i] - E[i]) / 2, a = E[i] - b; if (b <= 0) continue;
      var k = (room / vp.s - a) / b; if (k < fit) fit = k;
    }
    if (fit === Infinity) return req;
    var out = Math.min(req, Math.floor(fit * 20) / 20);
    return out > 0.35 ? out : Math.min(req, 0.35);
  }
  var SKILL15_FX = {};
  for (var sk15 in SKILL14_FX) SKILL15_FX[sk15] = SKILL14_FX[sk15];
  SKILL15_FX['Mage:spirits'] = s15Spirits; SKILL15_FX['Archer:gale'] = s15Gale; SKILL15_FX['Archer:pierce'] = s15Pierce; SKILL15_FX['Archer:ricochet'] = s15Ricochet; SKILL15_FX['Archer:rain'] = s15Rain;
  SKILL15_FX['Thief:kunai'] = s15Kunai; SKILL15_FX['Thief:chaindash'] = s15Chain; SKILL15_FX['Thief:flurry'] = s15Flurry; SKILL15_FX['Warrior:aegis'] = s15Aegis; SKILL15_FX['Mage:meteor'] = s15Meteor;
  var S15_ORG = [0, 0];
  function drawSkill15(ctx, layer, p, cls, sid, seed, age, FM) {
    var id = cls + ':' + sid, f = SKILL15_FX[id], cf = CF15[id]; if (!f || !cf || !(age >= 0) || age >= SKILL14_MS) return;
    var T = T14, U = FRAME_SKILL_U[id] || 0.36, c = Math.max(40, skill14CastMs(cls, sid, FM)), FT = FIT15[id];
    T.t = age; T.c = c; T.r = age - c; T.A = clamp01(age / c); T.fin = 1 - seg(age, SKILL14_MS - 150, SKILL14_MS); T.seed = (seed | 0) + 17;
    var fmx0 = FMX; FMX = FM || null;
    var q = fz(cls, sid, U); q.cls = cls; q.sid = sid;
    var o = fxOrigin(q), req = p.fxK > 0 ? p.fxK : SKILL_FX_SCALE;
    if (p.vp) req = fit15(id, p.vp, !!FM, req);
    var K = req * (FT && FT.ks > 0 ? FT.ks : 1);
    S15_ORG[0] = FT && FT.ox != null ? FT.ox : o[0]; S15_ORG[1] = o[1];
    var tn = FM ? FM.cur.tip : (cls === 'Archer' ? wMuz(p, CUR.muz) : tipPos(p, cls));
    var tc = cls === 'Archer' ? wMuz(q, CUR.muz) : cls === 'Thief' ? (sid === 'kunai' ? wMuz(q, CUR.thr) : thiefCentre(q)) : tipPos(q, cls);
    var tw = tc;
    var hd = q.fp ? q.fp.hand : handPos(q); if (!q.fp) hd = bodyPoint(q, hd[0], hd[1], true);
    var ch = wPivot(q), hdx = FM ? 0 : (p.dx || 0);
    WK = K; WO = S15_ORG;
    var a = W2L(tn); T.tx = a[0]; T.ty = a[1]; a = W2L(tc); T.cx = a[0]; T.cy = a[1]; a = W2L(hd); T.hx = a[0]; T.hy = a[1]; a = W2L(ch); T.chx = a[0]; T.chy = a[1];
    a = W2L([hdx - 11, -58]); T.bx0 = a[0]; T.by0 = a[1]; a = W2L([hdx + 11, 0]); T.bx1 = a[0]; T.by1 = a[1];
    T.ox = S15_ORG[0]; T.oy = S15_ORG[1]; T.K = K;
    // the ribbon path: measured wind-up tip -> measured cast tip around the measured grip
    var ct = W2L(tw), wt = windTip(FM, cls, sid), wx = S15_ORG[0] + (wt.x - S15_ORG[0]) / K, wy = S15_ORG[1] + (wt.y - S15_ORG[1]) / K;
    var P = TP15, a0 = Math.atan2(wy - T.hy, wx - T.hx), a1 = Math.atan2(ct[1] - T.hy, ct[0] - T.hx), d = a1 - a0;
    while (d > Math.PI) d -= 6.2832; while (d < -Math.PI) d += 6.2832;
    var sn = cf.dir || (d < 0 ? -1 : 1); if (cf.dir && (d < 0 ? -1 : 1) !== cf.dir) d = 0;
    if (Math.abs(d) < cf.sw) d = sn * cf.sw;
    var cl = Math.sqrt((ct[0] - T.hx) * (ct[0] - T.hx) + (ct[1] - T.hy) * (ct[1] - T.hy));
    P.hx = T.hx; P.hy = T.hy; P.a0 = a1 - d; P.d = d; P.rb = Math.max(cf.rb, cl * 1.1); P.ft = cf.ft; P.sg = 0.45; P.grow = cf.gr; P.cu = cf.cu; P.tight = cf.ti; P.fy = 1;
    S14.low = !!p.lowFx; S14.rm = reducedMotion();
    ctx.save();
    if (K !== 1) { ctx.translate(S15_ORG[0], S15_ORG[1]); ctx.scale(K, K); ctx.translate(-S15_ORG[0], -S15_ORG[1]); }
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    try { f(ctx, layer, T); o15(ctx, layer, T, cf, id); } finally {
      ctx.restore(); WK = 1; WO = S14_WO0; FMX = fmx0;
    }
  }
  // ---------------------------------------------------------------- weapon-element hook (sibling module element-fx)
  // During 'attack' poses drawHeroAnim calls window.ElementFX.drawAttack(ctx, hero, pose, ageMs, info) after the hero is drawn, in the
  // caller's (world) space. info is one reused object: element (opts.weaponElement, else hero.weaponElement, else the weapon's own
  // element, else null), cls, ageMs, hitMs (contact frame time), durationMs, facing, scale, x / feetY, tip / hand (world px, this frame),
  // trail (Float32Array of world x,y pairs of the tip, newest first) + trailN, lowFx, reduce (reduced motion), frameBody, weapon.
  // A missing or throwing ElementFX never affects the hero.
  var EFX = { space: 'world', element: null, cls: '', pose: 'attack', poseMs: 0, tier: 1, weaponTier: 1, ageMs: 0, hitMs: 0, durationMs: 0, facing: 1, scale: 1, x: 0, feetY: 0, tip: [0, 0], hand: [0, 0], trail: new Float32Array(24), trailN: 0, lowFx: false, reduce: false, frameBody: false, weapon: null };
  function efxEl15(hero, opts) { var v = opts && opts.weaponElement != null ? opts.weaponElement : hero && hero.weaponElement != null ? hero.weaponElement : null; return v == null || v === '' || v === 'none' ? null : v; }
  function efxOn15(hero, opts, poseName, age) {   // true when window.ElementFX will draw this attack (it returns 0 past 530 ms)
    if (poseName !== 'attack') return false;
    var G = typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null, E = G && G.ElementFX, el;
    if (!E || typeof E.drawAttack !== 'function' || !((+age || 0) < 530)) return false;
    try { el = efxEl15(hero, opts); if (el == null) return false; return typeof E.resolveElement === 'function' ? E.resolveElement(el) !== 'none' : true; } catch (e) { return false; }
  }
  function elementHook15(ctx, hero, opts, poseName, poseAgeMs, p, FM, cls, W, x, fy, s, f, popts, M) {
    if (poseName !== 'attack') return;
    var G = typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null, E = G && G.ElementFX;
    if (!E || typeof E.drawAttack !== 'function') return;
    var saved = false;
    try {
      var age = Math.max(0, +poseAgeMs || 0), tr = p.wfx || (FM ? frameTrail(FM, W, 12, 12) : weaponTrail(poseName, age, popts, M, cls, W, p)), i, n = 0;
      var el = efxEl15(hero, opts);   // only weaponElement turns element attacks on (hero.weapon.element stays a tint, as before)
      EFX.element = el; EFX.cls = cls; EFX.ageMs = age; EFX.facing = f; EFX.scale = s; EFX.x = x; EFX.feetY = fy;
      EFX.hitMs = FM && FM.clip && FM.clip.mark >= 0 ? FM.clip.mark * FM.clip.ms : (FRAME_HIT_U[cls] || 0.36) * DURATIONS.attack;
      EFX.durationMs = FM && FRAME_POSE_MS.attack ? FRAME_POSE_MS.attack : DURATIONS.attack;
      var w0 = tr && tr[0] ? tr[0] : weaponPoints(p, cls, W);
      EFX.hand[0] = x + f * s * w0[0]; EFX.hand[1] = fy + s * w0[1]; EFX.tip[0] = x + f * s * w0[2]; EFX.tip[1] = fy + s * w0[3];
      if (tr) for (i = 0; i < tr.length && n < 12; i++) { EFX.trail[n * 2] = x + f * s * tr[i][2]; EFX.trail[n * 2 + 1] = fy + s * tr[i][3]; n++; }
      EFX.poseMs = EFX.durationMs; EFX.tier = W ? W.tier : 1; EFX.weaponTier = EFX.tier;
      EFX.trailN = n; EFX.lowFx = !!p.lowFx; EFX.reduce = reducedMotion(); EFX.frameBody = !!FM; EFX.weapon = W ? W.pub : null;
      var t0 = ctx.getTransform ? ctx.getTransform() : null, ga = ctx.globalAlpha, gc = ctx.globalCompositeOperation;
      ctx.save(); saved = true; E.drawAttack(ctx, hero, poseName, age, EFX);
    } catch (e) { /* the sibling module must never break the hero */ }
    finally {
      if (saved) { try { ctx.restore(); if (t0) ctx.setTransform(t0.a, t0.b, t0.c, t0.d, t0.e, t0.f); ctx.globalAlpha = ga; ctx.globalCompositeOperation = gc; } catch (e2) {} }   // re-pin state even if the hook left unbalanced save()s
    }
  }

  // ================================================================ v16 LOCOMOTION: walk + climb (+ v17 jump)
  // The painted walk clip has 8 drawings held 3 frames each (10 drawings/s) on an 800 ms loop that runs on the wall clock, while the
  // hero crosses 188 px/s: the feet slide ~3.4x and walking starts / stops in one frame. Climbing has no clip at all: the idle drawing
  // slides up the ladder. v16 keeps a small per-hero state (keyed by hero.id / hero.name, capped) and:
  //  * walk: drives the walk drawing from the distance walked (stride-matched, clamped to a 380-820 ms cycle), eases in and out,
  //    bobs on the passing frames, leans into the run, settles a stop with a skid (lean back, overshoot, squash, skid dust), and
  //    drops cel dust (and zone-themed leaves / spores / glints) on the footfalls, plus faint anime speed lines;
  //  * climb: drives a hand-over-hand cycle from the climbing distance (holds a two-hand grip when the hero stops), sways on the
  //    rope, hitches up on each pull, turns to the ladder on mount (anime squash-turn), hops onto the platform on dismount, and
  //    draws small rope-creak ticks on each grab. It asks the body for the 'climb' clip (pose.frameClip / frameT, see README).
  // v17 jump: the same per-hero state also follows the air. Everything is driven by the physics state (onGround, onLadder, vy), never by a
  // fixed clock, so any jump height works: takeoff (a short visual-only crouch, then a stretch: no input delay), rise (vy < -VAPEX),
  // apex float / tuck (|vy| small), fall (vy > FALLV, stretches with speed), landing squash + dust + recovery. Walking off a ledge is a
  // fall without a takeoff. A jump off a ladder takes off from the back view. A landing while moving blends into the v16 walk (the
  // fall drawing is the walk's contact drawing, so there is no foot pop). Attack / skill / hit / down own the body (mid-air attacks keep
  // the attack pose). A damped spring on the squash / stretch gives the cape, hair and scarf of the painted body a lagging follow-through.
  // Velocity: hero.vx / hero.vy when given, else measured from x / feetY between draws. Low: no speed lines / leaves, 1 puff.
  // Reduced motion: half bob / lean / sway, no speed lines. Nothing here allocates per frame (fixed rings, reused objects).
  var L16 = {
    STEP: 13.6,            // fallback hero units per step (v15 walk_1 / walk_5 heel to heel, 115 canvas px x 50/420)
    // v16 rev 2 stride packs: planted-foot travel per step (manifest walk.stride_px x 50/420) and the contact foot offset, per class
    STEPC: {"Warrior": 16.13, "Mage": 21.93, "Archer": 21.73, "Thief": 23.49},
    CONTACT: {"Warrior": 8.0, "Mage": 11.0, "Archer": 10.8, "Thief": 11.8},
    CYC_MIN: 280, CYC_MAX: 820, START_MS: 150, SKID_MS: 280,
    CLIMB_CYC: 30,         // hero units climbed per hand-over-hand cycle (two grabs)
    MOUNT_MS: 190, HOP_MS: 240, DISMOUNT_LOCK_MS: 260, MAX: 96,
    // v17c walk / run: per class, per walk-clip slot (24 per cycle): translate dy (canvas px, + down) and scale sy about the feet, applied to the painted
    // drawing so the head path is flat (about a quarter of the v17b bob) and the planted foot stays on the ground. src/walk_table.py makes the table.
    WALKC: {"Warrior":{"dy":[-2.68,-2.31,-5.46,-5.24,-5.2,-5.35,4.77,4.4,4.06,3.84,4.5,4.65,-2.68,-2.31,-5.46,-5.24,-5.2,-5.35,4.77,4.4,4.06,3.84,4.5,4.65],"sy":[1.0225,1.0194,1.0485,1.0466,1.0462,1.0476,0.9636,0.9664,0.969,0.9707,0.966,0.9649,1.0225,1.0194,1.0485,1.0466,1.0462,1.0476,0.9636,0.9664,0.969,0.9707,0.966,0.9649]},"Mage":{"dy":[-11.52,-30.63,-30.03,-29.64,17.82,17.57,17.08,16.49,15.94,12.41,12.35,12.6,-11.52,-30.63,-30.03,-29.64,17.82,17.57,17.08,16.49,15.94,12.41,12.35,12.6],"sy":[1.0175,1.0367,1.0348,1.0337,0.9807,0.9815,0.9829,0.9846,0.9862,0.9919,0.992,0.9913,1.0175,1.0367,1.0348,1.0337,0.9807,0.9815,0.9829,0.9846,0.9862,0.9919,0.992,0.9913]},"Archer":{"dy":[-3.18,-2.56,-49.43,-49.02,-48.95,-49.23,27.76,27.17,26.63,18.59,18.52,18.77,-3.18,-2.56,-49.43,-49.02,-48.95,-49.23,27.76,27.17,26.63,18.59,18.52,18.77],"sy":[1.0005,0.9987,1.0311,1.03,1.0298,1.0306,0.977,0.9787,0.9802,0.9862,0.9864,0.9857,1.0005,0.9987,1.0311,1.03,1.0298,1.0306,0.977,0.9787,0.9802,0.9862,0.9864,0.9857]},"Thief":{"dy":[-6.4,-5.77,-5.2,-32.04,-31.97,-32.24,18.63,18.03,17.48,17.13,14.36,14.61,-6.4,-5.77,-5.2,-32.04,-31.97,-32.24,18.63,18.03,17.48,17.13,14.36,14.61],"sy":[1.0077,1.0058,1.004,1.0331,1.0329,1.0338,0.9786,0.9804,0.9821,0.9831,0.9865,0.9858,1.0077,1.0058,1.004,1.0331,1.0329,1.0338,0.9786,0.9804,0.9821,0.9831,0.9865,0.9858]}},
    // v17c rev 2: slot indexes where the painted walk drawing changes (from the manifests); the library dissolves across each change over BLEND_SLOTS slots
    WALKB: {"Warrior":[0,2,6,10,12,14,18,22],"Mage":[0,1,4,9,12,13,16,21],"Archer":[0,2,6,9,12,14,18,21],"Thief":[0,3,6,10,12,15,18,22]}, BLEND_SLOTS: 2, BLEND_MAX: 0, RUN_V: 188, LEAN_BASE: 0.05, PITCH: 0.007,
    JUMP_VY: 150,          // |vy| above which leaving the ground counts as a jump (physics.js jumps at -600), else it is a fall
    TAKE_MS: 50, STRETCH_MS: 70, LEDGE_MS: 90, VAPEX: 130, FALLV: 140, LAND_MS: 150, AIR_MIN_MS: 110, AIR_PEND_MS: 45
  };
  var LST = {}, LSTN = 0;                    // per-hero state
  function l16clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  var LC16 = { on: false, mode: 'idle', ts: null, clip: null, frameT: null, fmClip: null, bob: 0, lean: 0, skew: 0, sx: 1, sy: 1, dx: 0, rot: 0, rotY: 0,
    walk: 0, ph: 0, cph: 0, climb: 0, skid: 0, st: null, mx: 1, free: false, air: 0, vyA: 0, doll: false, low: false, rm: false, x: 0, fy: 0, s: 1, f: 1, now: 0, zone: '', nofx: false };
  var L16PAL = {
    clover:  { dust: '#efe3b8', rim: '#a99a6a', leaf: '#6fc25a', leafD: '#2f7a34', kind: 1 },
    orchard: { dust: '#ecd2a4', rim: '#a8835a', leaf: '#ef8f3a', leafD: '#b4482a', kind: 1 },
    hollow:  { dust: '#a596b8', rim: '#5e4f72', leaf: '#ffb45e', leafD: '#c2602a', kind: 2 },
    glass:   { dust: '#d8eeff', rim: '#7fa6c8', leaf: '#ffffff', leafD: '#9fd8ff', kind: 3 },
    spire:   { dust: '#d4cbef', rim: '#7d70a8', leaf: '#8ff0ff', leafD: '#4aa8d8', kind: 3 },
    guild:   { dust: '#e2cda8', rim: '#9a7a52', leaf: '#b98a52', leafD: '#6e4a2a', kind: 4 },
    def:     { dust: '#e8dcb8', rim: '#a3946a', leaf: '#7cc36a', leafD: '#357a3a', kind: 1 }
  };
  L16PAL.house = L16PAL.guild;
  function l16state(key, now) {
    var S = LST[key];
    if (!S) {
      if (LSTN >= L16.MAX) {   // evict the stalest hero
        var old = null, ot = Infinity, k; for (k in LST) if (LST[k].t < ot) { ot = LST[k].t; old = k; }
        if (old != null) { delete LST[old]; LSTN--; }
      }
      S = LST[key] = { t: now, x: NaN, y: NaN, vx: 0, vy: 0, walkOn: 0, was: false, ph: 0, cph: 0.25, startT: -1e9, stopT: -1e9, stopV: 0,
        lad: false, ladT: -1e9, ladF: 1, relT: -1e9, relFrom: 1, offT: -1e9, offGround: false, lastMode: 'idle', ev: new Float32Array(8 * 5), evi: 0, prevPh: 0, prevCph: 0.25, nstep: 0,
        rvy: 0, air: false, airT: -1e9, airPend: -1, takeVy: 0, jt: 0, vyMax: 0, landT: -1e9, landU: 0, landMv: false, q: 0, qv: 0, qt: 0, qT: 0 };
      LSTN++;
    }
    return S;
  }
  function l16event(S, kind, wx, wy, now, dir) {   // ring of 8 world-anchored puffs: kind, x, y, t, dir
    var o = (S.evi % 8) * 5; S.ev[o] = kind; S.ev[o + 1] = wx; S.ev[o + 2] = wy; S.ev[o + 3] = now; S.ev[o + 4] = dir; S.evi++;
  }
  function l16bob(ph) {   // painted walk: contact on drawings 1 / 5 (ph 0, .5), down just after, passing (high) on 3 / 7
    var u = ph * 2 - Math.floor(ph * 2);
    return 0.5 - 0.5 * Math.cos((u - 0.12) * 2 * Math.PI);   // 0 at the down pose, 1 at the passing pose
  }
  function loco16core(hero, poseName, poseAgeMs, opts, cls, s, f, ts0) {
    var L = LC16; L.on = false; L.mode = 'idle'; L.ts = null; L.clip = null; L.frameT = null; L.fmClip = null; L.bob = 0; L.bt = null; L.ba = 0; L.lean = 0; L.skew = 0; L.sx = 1; L.sy = 1; L.dx = 0; L.rot = 0; L.rotY = 0;
    L.walk = 0; L.climb = 0; L.skid = 0; L.st = null; L.mx = 1; L.free = false; L.air = 0; L.vyA = 0; L.doll = hero.frameBody !== true; L.x = hero.x || 0; L.fy = hero.feetY || 0; L.s = s; L.f = f;
    L.low = hero.lowFx === true || hero.effectsLow === true || (typeof hero.effects === 'string' && hero.effects.toLowerCase() === 'low') || !!(opts && (opts.lowFx === true || opts.effects === 'low'));
    L.rm = reducedMotion(); L.nofx = hero.locoFx === false || !!(opts && opts.locoFx === false); L.zone = String((opts && opts.zone) || hero.zone || hero.mapZone || '').toLowerCase();
    if (hero.locomotion === false || (opts && opts.locomotion === false)) return L;
    var free = poseName == null || poseName === 'idle' || poseName === 'walk' || poseName === 'climb';   // attack / skill / hit / down own the body
    L.free = free;
    var now = hero.time != null && isFinite(+hero.time) ? +hero.time : nowMs(); L.now = now;
    var key = hero.id != null ? hero.id : hero.name != null ? hero.name : null;
    var onL = !!hero.onLadder || poseName === 'climb', ground = hero.onGround !== false || onL;
    var x = L.x, y = L.fy, vxIn = +hero.vx, vyIn = +hero.vy, S = key != null ? l16state(key, now) : null, dt = 0;
    if (S) {
      dt = now - S.t; if (!(dt >= 0) || dt > 400) { dt = 0; S.x = x; S.y = y; }   // first draw, a pause or a clock jump: no impulse
      if (dt > 0) {
        var k = 1 - Math.exp(-dt / 60), mvx = (x - S.x) / dt * 1000, mvy = (y - S.y) / dt * 1000;
        if (!(Math.abs(mvx) < 2000)) mvx = 0; if (!(Math.abs(mvy) < 2000)) mvy = 0;
        S.vx += ((isFinite(vxIn) ? vxIn : mvx) - S.vx) * k; S.vy += ((isFinite(vyIn) ? vyIn : mvy) - S.vy) * k;
        S.rvy = isFinite(vyIn) ? vyIn : mvy;   // v17: the unsmoothed vertical speed (takeoff / landing detection)
      }
      S.t = now; S.x = x; S.y = y; L.st = S;
    }
    var vx = S ? S.vx : (isFinite(vxIn) ? vxIn : 0), vy = S ? S.vy : (isFinite(vyIn) ? vyIn : 0), sp = Math.abs(isFinite(vxIn) ? vxIn : vx);
    var walking = free && ground && !onL && sp > 25;
    var rmK = L.rm ? 0.5 : 1;
    // ---------------------------------------------------------------- v17 jump state (runs for every pose, so a landing is never missed)
    if (S) {
      S.qt = 0;
      if (onL) { S.air = false; S.airPend = -1; }   // grabbing a ladder in mid-air is not a landing
      else if (!ground) {
        if (!S.air) {
          if (S.airPend < 0) { S.airPend = now; S.takeVy = S.rvy; }
          if (S.rvy < -L16.JUMP_VY || now - S.airPend >= L16.AIR_PEND_MS) {   // a clear jump at once, or 45 ms of air (ledge: a fall); shorter flicker is ignored
            S.air = true; S.airT = S.airPend; S.vyMax = 0; S.airPend = -1; S.landT = -1e9;
            S.jt = (S.takeVy < -L16.JUMP_VY || S.rvy < -L16.JUMP_VY) ? 1 : 0;
            if (S.jt && free) l16event(S, 5, x, y, now, f);
          }
        }
        if (S.air && S.rvy > S.vyMax) S.vyMax = S.rvy;
      } else {
        S.airPend = -1;
        if (S.air) {
          S.air = false;
          if (now - S.airT >= L16.AIR_MIN_MS && free) { S.landT = now; S.landU = clamp01((S.vyMax - 120) / 640); l16event(S, S.landU > 0.45 ? 7 : 6, x, y, now, f); }
        }
      }
    }
    if (S && !S.air && S.airPend >= 0) { ground = true; walking = free && !onL && sp > 25; }   // the first 45 ms off the ground are not yet air: keep drawing the stride / stand (no one-frame idle at a ledge)
    // ---------------------------------------------------------------- climb
    if (onL && free) {
      L.on = true; L.mode = 'climb'; L.climb = 1; L.fmClip = 'climb';
      var cs = Math.abs(vy), cyc = L16.CLIMB_CYC * s;
      if (S) {
        if (!S.lad) { S.lad = true; S.ladT = now; S.ladF = f; S.cph = 0.25; S.prevCph = 0.25; }
        if (cs > 8) S.cph += cs / cyc * dt / 1000;
        else { var hold = Math.round(S.cph * 2 - 0.5) / 2 + 0.25, kk = 1 - Math.exp(-dt / 90); S.cph += (hold - S.cph) * kk; }   // ease to the two-hand grip
        if (Math.floor(S.cph * 2) !== Math.floor(S.prevCph * 2) && cs > 8) l16event(S, 3, x, y - 50 * s, now, Math.floor(S.cph * 2) % 2 ? 1 : -1);   // a grab: creak ticks
        S.prevCph = S.cph; L.cph = S.cph - Math.floor(S.cph);
      } else L.cph = cs > 8 ? (now / 1000 * cs / cyc) % 1 : 0.25;
      var moving = clamp01((cs - 6) / 60), cp = L.cph;
      L.frameT = (Math.floor(cp * 8) % 8 + 0.5) * (1000 / 30); L.clip = 'climb';
      var pull = 0.5 - 0.5 * Math.cos(cp * 4 * Math.PI);                    // 0 at each grab, 1 mid-pull
      L.bob = -1.6 * pull * moving * rmK;                                   // hitch up on each pull
      var sway = Math.sin(cp * 2 * Math.PI) * 0.035 * moving + Math.sin(now / 1000 * 1.7) * 0.018 * (1 - moving);
      L.rot = sway * rmK; L.rotY = -46;                                      // rope sway pivots near the hands
      L.dx = Math.sin(cp * 2 * Math.PI + 0.6) * 0.9 * moving * rmK;
      if (S) {
        var mu = (now - S.ladT) / L16.MOUNT_MS;
        if (mu < 1) {   // v16 rev 3 mount: a small crouch-and-hop onto the ladder, no horizontal squash (rev 2 narrowed the hero to 22%
          // width and swapped the drawing at the narrowest point, which read as a flip). The back view starts on the first mount frame.
          var cr = Math.sin(Math.PI * mu);
          L.sx = 1 + 0.04 * cr; L.sy = 1 - 0.07 * cr; L.bob += -3.0 * cr;
        }
      }
      if (S) { S.lastMode = 'climb'; if (f !== S.ladF) L.mx = -1; }   // v16 rev 3: the drawn orientation stays the one the hero mounted with
      return L;
    }
    if (S && S.lad) { S.lad = false; S.relT = now; S.relFrom = S.ladF; S.offT = now; S.offGround = ground; if (ground) l16event(S, 2, x, y, now, f); }
    // ---------------------------------------------------------------- v17 air: takeoff, rise, apex, fall (physics driven)
    if (S && S.air && free) {
      var ta = now - S.airT, vyA = S.vy, sl, qt = 0, mv = clamp01(Math.abs(vx) / 188), fallK = clamp01((vyA - L16.FALLV) / 520);
      L.on = true; L.mode = 'air'; L.fmClip = 'jump17'; L.clip = 'jump17'; L.air = 1; L.vyA = vyA;
      if (S.jt === 1 && ta < L16.TAKE_MS) { sl = 0; qt = -0.10; }                                    // visual-only crouch of the push-off (no input delay)
      else if (S.jt === 1 && ta < L16.TAKE_MS + L16.STRETCH_MS) { sl = 2; qt = 0.15; }                // takeoff stretch
      else if (S.jt === 0 && ta < L16.LEDGE_MS) { sl = 2; qt = 0; }                                  // stepping off a ledge: still the stride's push-off
      else if (vyA < -L16.VAPEX && S.jt === 1) { sl = 3; qt = 0.02 + 0.05 * clamp01(-vyA / 600); }   // rising
      else if (vyA <= L16.FALLV && S.jt === 1) { sl = 4; qt = -0.03; }                               // apex: tuck / float
      else { sl = 5; qt = 0.12 * fallK; }                                                            // falling (the walk's contact drawing)
      S.was = false; S.walkOn += (0 - S.walkOn) * (1 - Math.exp(-dt / 120));   // the walk restarts on a contact drawing at the landing
      S.qt = qt * rmK; L.ts = (sl + 0.5) / 30; L.frameT = L.ts * 1000;
      L.lean = (0.05 * mv + (vyA < -L16.VAPEX ? 0.02 : 0)) * rmK; L.skew = (0.04 * mv + 0.03 * fallK) * rmK;   // cape / hair trail the travel and the fall
      S.lastMode = 'air';
      return L;
    }
    // v17 landing: squash (spring), dust, recovery. Standing: the bent-knee drawing then the stand. Moving: the walk goes on (no pop).
    if (S && free && ground) {
      var lu = (now - S.landT) / (L16.LAND_MS * (0.8 + 0.6 * S.landU));
      if (lu >= 0 && lu < 1) {
        var amp = 0.07 + 0.13 * S.landU; S.qt = (lu < 0.45 ? -amp : 0) * rmK * (walking ? 0.6 : 1);
        if (!walking) {
          L.on = true; L.mode = 'land'; L.fmClip = 'jump17'; L.clip = 'jump17'; L.ts = ((lu < 0.55 ? 0 : 1) + 0.5) / 30; L.frameT = L.ts * 1000; L.air = 0;
          L.lean = 0.02 * (1 - lu) * rmK; S.lastMode = 'land';
          return L;
        }
      }
    }
    // ---------------------------------------------------------------- walk
    if (S) {
      if (walking && !S.was) { S.startT = now; S.ph = 0; S.prevPh = 0; if (!(now - S.landT < 160)) l16event(S, 1, x - f * 4 * s, y, now, f); }   // (a landing puff is already out)
      if (!walking && S.was && free && ground) { S.stopT = now; S.stopV = vx; l16event(S, 2, x + f * 8 * s, y, now, f); }
      S.was = walking;
      S.walkOn += ((walking ? 1 : 0) - S.walkOn) * (1 - Math.exp(-dt / (walking ? 80 : 120)));
    }
    var wOn = S ? S.walkOn : (walking ? 1 : 0);
    if (walking) {
      var step = L16.STEPC[cls] || L16.STEP, rate = l16clamp(sp / (2 * step * s), 1000 / L16.CYC_MAX, 1000 / L16.CYC_MIN), st = S ? clamp01((now - S.startT) / L16.START_MS) : 1;
      if (S) {
        S.ph += rate * (0.8 + 0.2 * EASE.out(st)) * dt / 1000;   // the hero is at full speed at once: only a short ease, or the feet slide
        var a0 = Math.floor(S.prevPh * 2), a1 = Math.floor(S.ph * 2);
        if (a1 !== a0) { S.nstep++; l16event(S, S.nstep % 3 === 0 && !L.low ? 4 : 0, x + f * (L16.CONTACT[cls] || 9) * s, y, now, f); }   // dust where the heel lands   // a footfall (every 3rd one drops a leaf)
        S.prevPh = S.ph; L.ph = S.ph - Math.floor(S.ph);
      } else L.ph = (now / 1000 * rate) % 1;
      L.on = true; L.mode = st < 1 ? 'start' : 'walk'; L.walk = wOn;
      L.ts = (Math.floor(L.ph * 24) % 24 + 0.5) / 30; L.frameT = L.ts * 1000; L.clip = 'walk'; L.fmClip = 'walk';
      L.bob = (L.doll ? -1.1 * l16bob(L.ph) : 0) * wOn * rmK;   // painted strides carry their own rise and fall (low on contact / down, high on passing)
      if (!L.doll && L16.WALKC[cls]) {   // v17c: flatten the painted bob (smooth in the walk weight, so the start / stop eases in and out)
        var wc = L16.WALKC[cls], wi = Math.floor(L.ph * 24) % 24, fpx = finNum(hero.frameScale) > 0 ? finNum(hero.frameScale) : FRAME_PX;
        L.bob += wc.dy[wi] * fpx * wOn; L.sy *= 1 + (wc.sy[wi] - 1) * wOn;
      }
      var kT = l16clamp(sp / L16.RUN_V, 0.3, 1.25), kS = kT;   // v17c rev 2: lean follows the speed (eased, so it never steps), a little more on the first steps
      if (S) { if (!(S.kS >= 0)) S.kS = 0; if (dt > 0) S.kS += (kT - S.kS) * (1 - Math.exp(-dt / 110)); kS = S.kS; }
      L.lean = (L16.LEAN_BASE * kS + 0.05 * (1 - EASE.out(st)) + L16.PITCH * Math.sin(L.ph * 4 * Math.PI - 1.1) * kS) * wOn * rmK;   // + a tiny pitch with every step
      if (!L.doll && hero.frameBody && L16.WALKB[cls]) {   // in-between: dissolve across the painted drawing changes
        var u = L.ph * 24, bl = L16.WALKB[cls], bi, bd = 99, bB = 0, dd;
        for (bi = 0; bi < bl.length; bi++) { dd = u - bl[bi]; dd -= 24 * Math.round(dd / 24); if (Math.abs(dd) < Math.abs(bd)) { bd = dd; bB = bl[bi]; } }
        var hw = L16.BLEND_SLOTS / 2;
        if (Math.abs(bd) < hw) {
          var q = bd < 0 ? (bd + hw) / hw : 1 - bd / hw, sm = q * q * (3 - 2 * q), osl = bd < 0 ? bB : (bB + 23) % 24;   // the other drawing: the next one before the change, the last one after it
          L.bt = (osl + 0.5) / 30 * 1000; L.ba = L16.BLEND_MAX * sm * wOn;
        }
      }
      L.skew = (-0.05 * (1 - EASE.out(st)) + 0.012 * Math.sin(L.ph * 4 * Math.PI)) * wOn * rmK;   // cape / hair drag on the start, stride sway
      return L;
    }
    if (S && free && ground) {
      var ku = (now - S.stopT) / L16.SKID_MS;
      if (ku >= 0 && ku < 1 && Math.abs(S.stopV) > 25) {   // stop skid: lean back, overshoot forward, settle
        L.on = true; L.mode = 'skid'; L.skid = 1 - ku;
        var e = Math.sin(Math.PI * Math.min(1, ku * 1.6)) * (1 - ku * 0.35), over = ku > 0.55 ? Math.sin((ku - 0.55) / 0.45 * Math.PI) : 0;
        L.lean = (-0.11 * e + 0.035 * over) * rmK; L.skew = (0.06 * e - 0.02 * over) * rmK;   // the cape / hair carry on forward
        L.sy = 1 - 0.05 * e * rmK; L.sx = 1 + 0.04 * e * rmK; L.bob = 0.6 * e * rmK;
        if (ku < 0.45) {
          var hs = cls === 'Mage' ? 1 : 3;   // v17d: the mage holds the first s2 slot (same drawing, stride shift -10 instead of -41), every other class keeps slot 3
          L.clip = 'walk'; L.frameT = (hs + 0.5) * (1000 / 30);   // DEV clip hook: hold the planted 'down' drawing briefly
          if (!L.doll && L16.WALKC[cls]) { var wk = L16.WALKC[cls], sw = S ? S.walkOn : 0, fpk = finNum(hero.frameScale) > 0 ? finNum(hero.frameScale) : FRAME_PX; L.bob += wk.dy[hs] * fpk * sw; L.sy *= 1 + (wk.sy[hs] - 1) * sw; }
        }
        return L;
      }
      var hu = (now - S.offT) / L16.HOP_MS;
      if (S.offGround && hu >= 0 && hu < 1) {   // dismount onto a platform: hop up and settle
        L.on = true; L.mode = 'hop';
        var hb = Math.sin(Math.PI * Math.min(1, hu * 1.8)), land = hu > 0.55 ? Math.sin((hu - 0.55) / 0.45 * Math.PI) : 0;
        L.bob = -3.2 * hb * rmK; L.sy = 1 + 0.05 * hb - 0.07 * land; L.sx = 1 - 0.03 * hb + 0.05 * land;
        return L;
      }
    }
    if (S && S.relFrom !== f && now - S.relT < L16.DISMOUNT_LOCK_MS && free) L.mx = S.relFrom * f;   // v16 rev 3 dismount: if left / right was pressed on the
    // ladder, the hero steps off facing the way it faced before climbing for DISMOUNT_LOCK_MS, then takes the game's facing
    if (S && wOn > 0.02) { L.on = true; L.walk = wOn; }
    return L;
  }
  // v17: damped spring on the squash / stretch (S.q follows S.qt). Under-damped, so takeoff, apex and landing overshoot a little and settle:
  // the painted cape, hair and scarf follow the body with a lag instead of snapping with it.
  function l16spring(S, L) {
    var dt = L.now - S.qT; S.qT = L.now;
    if (!(dt > 0)) { /* same clock (drawn twice): no step */ }
    else if (dt > 120) { S.q = 0; S.qv = 0; }
    else { var n = Math.ceil(dt / 16), h = dt / n / 1000, i; for (i = 0; i < n; i++) { S.qv += (420 * (S.qt - S.q) - 22 * S.qv) * h; S.q += S.qv * h; } }
    if (!(Math.abs(S.q) < 0.5)) { S.q = 0; S.qv = 0; }
    if (L.free && (Math.abs(S.q) > 0.004 || Math.abs(S.qv) > 0.05)) { L.on = true; L.sy *= 1 + S.q; L.sx *= 1 - 0.55 * S.q; }
  }
  function loco16(hero, poseName, poseAgeMs, opts, cls, s, f, ts0) {
    var L = loco16core(hero, poseName, poseAgeMs, opts, cls, s, f, ts0);
    if (L.st) l16spring(L.st, L);
    return L;
  }
  // body transform (inside renderBody; feet at 0,0 facing right): bob, lean about the feet, follow-through skew, squash, sway
  function loco16Xform(c, L) {
    if (L.dx || L.bob) c.translate(L.dx, L.bob);
    if (L.rot) { c.translate(0, L.rotY); c.rotate(L.rot); c.translate(0, -L.rotY); }
    if (L.lean) c.rotate(L.lean);
    if (L.skew) c.transform(1, 0, -L.skew, 1, 0, 0);   // top shifts back when skew > 0 (feet stay planted)
    if (L.sx !== 1 || L.sy !== 1) c.scale(L.sx, L.sy);
    if (L.mx === -1) c.scale(-1, 1);   // v16 rev 3: cancels a facing flip while climbing / just after dismounting
  }
  // paper doll: procedural stride / climb limbs through the pose fields the doll already reads; painted bodies get frameClip / frameT
  function loco16Pose(o, L) {
    if (L.clip) { o.frameClip = L.clip; o.frameT = L.frameT; }
    if (!L.on || !L.doll) return o;
    if (L.mode === 'walk' || L.mode === 'start') {
      var a = Math.sin(L.ph * 2 * Math.PI), w = L.walk;
      o.legSpread = 0.15 + 0.6 * Math.abs(a) * w; o.armFront = 0.55 * a * w; o.armBack = -0.55 * a * w;
      o.hairSway = -0.5 * w + 0.15 * Math.sin(L.ph * 4 * Math.PI - 0.8); o.capeSway = -0.8 * w + 0.2 * Math.sin(L.ph * 4 * Math.PI - 1.2); o.capeFly = 0.5 * w;
    } else if (L.mode === 'skid') {
      o.legSpread = 0.55 * L.skid; o.armFront = -0.4 * L.skid; o.armBack = 0.4 * L.skid; o.hairSway = 0.6 * L.skid; o.capeSway = 0.9 * L.skid;
    } else if (L.mode === 'air' || L.mode === 'land') {
      var up = L.mode === 'air' && L.vyA < -L16.VAPEX, fl = L.mode === 'air' ? clamp01((L.vyA - L16.FALLV) / 520) : 0;
      o.legSpread = L.mode === 'land' ? 0.6 : up ? 0.25 : 0.35 + 0.4 * fl; o.armFront = L.mode === 'land' ? 0.3 : up ? -1.3 : -0.6 - 0.9 * fl; o.armBack = L.mode === 'land' ? -0.3 : up ? -1.0 : -0.4 - 0.9 * fl;
      o.capeFly = 0.9 * fl; o.hairFly = 0.8 * fl; o.capeSway = up ? 0.3 : 0; o.hairSway = up ? 0.3 : 0;
    } else if (L.mode === 'climb') {
      var q = Math.sin(L.cph * 2 * Math.PI);
      o.armFront = -2.4 + 0.5 * q; o.armBack = -2.4 - 0.5 * q; o.legSpread = 0.3 + 0.3 * Math.abs(q); o.capeSway = 0.15 * q; o.hairSway = 0.1 * q;
    }
    return o;
  }
  // footfall dust, skid dust, leaves / spores / glints, creak ticks (world-anchored, drawn in the hero's local frame), speed lines
  function l16puff(ctx, px, py, r, a, pal) {
    ctx.globalAlpha = a; ctx.fillStyle = pal.dust; ctx.strokeStyle = pal.rim; ctx.lineWidth = Math.max(0.35, r * 0.18);
    ctx.beginPath(); ctx.arc(px, py, r, 0, 2 * Math.PI); ctx.arc(px + r * 0.9, py + r * 0.15, r * 0.7, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
    ctx.globalAlpha = a * 0.7; ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(px - r * 0.3, py - r * 0.35, r * 0.32, 0, 2 * Math.PI); ctx.fill();
  }
  function l16leaf(ctx, px, py, r, rot, a, pal) {
    ctx.save(); ctx.translate(px, py); ctx.rotate(rot); ctx.globalAlpha = a;
    if (pal.kind === 3) { ctx.fillStyle = pal.leaf; ctx.beginPath(); ctx.moveTo(0, -r * 1.3); ctx.lineTo(r * 0.35, 0); ctx.lineTo(0, r * 1.3); ctx.lineTo(-r * 0.35, 0); ctx.closePath(); ctx.fill(); ctx.fillStyle = pal.leafD; ctx.fillRect(-r * 0.9, -0.15, r * 1.8, 0.3); }
    else if (pal.kind === 2) { ctx.fillStyle = pal.leaf; ctx.beginPath(); ctx.arc(0, 0, r * 0.55, 0, 2 * Math.PI); ctx.fill(); ctx.globalAlpha = a * 0.35; ctx.beginPath(); ctx.arc(0, 0, r * 1.2, 0, 2 * Math.PI); ctx.fill(); }
    else { ctx.fillStyle = pal.leaf; ctx.strokeStyle = pal.leafD; ctx.lineWidth = r * 0.16; ctx.beginPath(); ctx.moveTo(-r, 0); ctx.quadraticCurveTo(0, -r * 0.75, r, 0); ctx.quadraticCurveTo(0, r * 0.75, -r, 0); ctx.fill(); ctx.stroke(); ctx.beginPath(); ctx.moveTo(-r, 0); ctx.lineTo(r * 0.7, 0); ctx.stroke(); }
    ctx.restore();
  }
  function loco16Fx(ctx, L, layer) {
    if (L.nofx) return;   // hero.locoFx === false: no dust / leaves / ticks / speed lines (menus, measuring)
    var S = L.st; if (!S && !(L.on && L.mode === 'walk')) return;
    var pal = L16PAL[L.zone] || L16PAL.def, now = L.now, s = L.s, f = L.f, i, x = L.x, fy = L.fy;
    ctx.save();
    if (layer === 'back' && S) {
      for (i = 0; i < 8; i++) {
        var o = i * 5, kind = S.ev[o], age = now - S.ev[o + 3]; if (!(age >= 0)) continue;
        var lx = (S.ev[o + 1] - x) / (s * f), ly = (S.ev[o + 2] - fy) / s, dir = S.ev[o + 4] * f;   // local: +x = facing direction
        if (kind === 0 || kind === 1 || kind === 4) {   // footfall / push-off dust (+ a leaf)
          var u = age / 420; if (u >= 1) continue;
          var n = L.low ? 1 : 3, j;
          for (j = 0; j < n; j++) {
            var sgn = j === 1 ? 1 : -1, sp = (0.6 + j * 0.35);
            l16puff(ctx, lx - dir * (2 + 7 * EASE.out(u) * sp) + sgn * j * 1.2, ly - 1 - 3.5 * EASE.out(u) * (0.6 + 0.2 * j), (1.1 + 1.6 * EASE.out(u)) * (1 - 0.25 * j), 0.55 * (1 - u) * (u < 0.12 ? u / 0.12 : 1), pal);
          }
          if (kind === 4) { var lu = age / 900; if (lu < 1) l16leaf(ctx, lx - dir * (4 + 12 * lu), ly - 2 - 9 * Math.sin(Math.PI * lu) + 3 * lu, 1.6, lu * 7 * dir, (1 - lu) * (lu < 0.1 ? lu / 0.1 : 1), pal); }
        } else if (kind === 5) {   // v17 takeoff: two small puffs either side of the feet
          var tu = age / 380; if (tu >= 1) continue;
          for (q = 0; q < (L.low ? 1 : 2); q++) l16puff(ctx, lx + (q ? 1 : -1) * (2 + 6 * EASE.out(tu)), ly - 1 - 2 * EASE.out(tu), 1.2 + 1.5 * EASE.out(tu), 0.55 * (1 - tu) * (tu < 0.12 ? tu / 0.12 : 1), pal);
        } else if (kind === 2 || kind === 6 || kind === 7) {   // skid / landing (6 soft, 7 hard, v17): a wider burst both ways + ground streaks
          var kz = kind === 7 ? 1.5 : kind === 6 ? 0.85 : 1, v = age / (kind === 7 ? 560 : 480); if (v >= 1) continue;
          var m = L.low ? 2 : kind === 7 ? 7 : 5, q;
          for (q = 0; q < m; q++) {
            var side = q % 2 ? 1 : -1, spread = 3 + q * 2.2;
            l16puff(ctx, lx + side * spread * kz * EASE.out(v) * (q < 2 ? 1.4 : 1), ly - 1 - 2.5 * kz * EASE.out(v) * (1 + q * 0.2), (1.3 + 1.4 * EASE.out(v)) * kz * (1 - q * 0.08), 0.6 * (1 - v) * (v < 0.1 ? v / 0.1 : 1), pal);
          }
          if (!L.low) { ctx.globalAlpha = 0.45 * (1 - v); ctx.strokeStyle = pal.rim; ctx.lineWidth = 0.6; ctx.lineCap = 'round'; ctx.beginPath(); for (q = 0; q < 3; q++) { var gy = ly - 0.4 - q * 0.9; ctx.moveTo(lx - dir * (2 + q * 2), gy); ctx.lineTo(lx - dir * (2 + q * 2 + 6 * (1 - v)), gy); } ctx.stroke(); }
        } else if (kind === 3) {   // climb grab: creak ticks either side of the leading hand + a fleck
          var w = age / 260; if (w >= 1) continue;
          var hx = lx + dir * 6, hy = ly; ctx.globalAlpha = 0.7 * (1 - w); ctx.strokeStyle = '#3a2a1a'; ctx.lineWidth = 0.55; ctx.lineCap = 'round'; ctx.beginPath();
          for (q = -1; q <= 1; q += 2) { ctx.moveTo(hx + q * (3 + 2 * w), hy - 1.5); ctx.lineTo(hx + q * (5 + 3 * w), hy - 2.8); ctx.moveTo(hx + q * (3.2 + 2 * w), hy + 0.5); ctx.lineTo(hx + q * (5.6 + 3 * w), hy + 0.8); }
          ctx.stroke(); if (!L.low) l16leaf(ctx, hx, hy + 4 + 12 * w, 0.9, w * 5, 0.8 * (1 - w), pal);
        }
      }
    }
    if (layer === 'back' && L.on && L.mode === 'air' && L.vyA > 380 && !L.low && !L.rm) {   // v17: faint vertical streaks above a fast fall
      ctx.globalAlpha = 1; ctx.strokeStyle = 'rgba(255,255,255,' + (0.18 * clamp01((L.vyA - 380) / 300)) + ')'; ctx.lineWidth = 0.7; ctx.lineCap = 'round'; ctx.beginPath();
      for (i = 0; i < 3; i++) { var sx0 = -5 + i * 5, sy0 = -62 - ((now / 60 + i * 7) % 12), sl0 = 9 + 4 * i; ctx.moveTo(sx0, sy0); ctx.lineTo(sx0, sy0 - sl0); }
      ctx.stroke();
    }
    if (layer === 'back' && L.on && (L.mode === 'walk' || L.mode === 'start') && !L.low && !L.rm) {   // faint speed lines behind the hero
      ctx.globalAlpha = 1; ctx.strokeStyle = 'rgba(255,255,255,' + (0.16 * L.walk) + ')'; ctx.lineWidth = 0.7; ctx.lineCap = 'round'; ctx.beginPath();
      for (i = 0; i < 3; i++) {
        var ph = (L.ph * 2 + i * 0.37) % 1, yy = -14 - i * 11 + Math.sin(i * 2.1) * 3, len = 9 + 7 * Math.sin(Math.PI * ph);
        ctx.moveTo(-10 - ph * 14, yy); ctx.lineTo(-10 - ph * 14 - len, yy);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawHeroAnim(ctx, hero, poseName, poseAgeMs, look, opts) {
    hero = hero || {};
    if (hero.time != null && !isFinite(+hero.time)) { var h0 = hero; hero = {}; for (var hk in h0) hero[hk] = h0[hk]; hero.time = undefined; }   // timeFix14: a non-finite clock fell into NaN gradient alphas (v13 threw)
    var cls = normClass(hero.class || hero.cls), s = hero.scale || 1, f = hero.facing < 0 ? -1 : 1;
    var seed = hero.seed != null ? hero.seed | 0 : (hero.id != null || hero.name != null) ? hashStr(hero.id != null ? hero.id : hero.name) % 1000 : 0;
    var W = resolveWeapon(hero, cls), M = resolveMetricsW(hero, W, cls), popts = { cls: cls, timeMs: hero.time, seed: seed, skillId: hero.skillId, metrics: M };
    CUR = M;
    var ts0 = (hero.time != null ? hero.time : nowMs()) / 1000 + seed * 0.37;   // = getPose().ts, the clock hero-frames.js loops on
    var LC = loco16(hero, poseName, poseAgeMs, opts, cls, s, f, ts0);   // v16 walk / climb state (body clock, clip, transform)
    var FM = frameContext(hero, poseName, poseAgeMs, opts, cls, W, LC.ts != null ? LC.ts : ts0, LC.fmClip);
    var ageFx = FM ? frameFxAge(FM, poseName, cls, resolveSkill(cls, hero.skillId).id, W, poseAgeMs) : poseAgeMs;
    var ageP = ageFx;   // v2 heavenly bow arrows: keep the attack pose (and its effect layer) alive past 280 ms so the shot can finish its flight and impact (the painted body is unaffected)
    if (poseName === 'attack' && ageFx >= DURATIONS.attack && poseAgeMs < 700 && W && W.god && W.gkind === 'bow' && HBV2.norm(hero.heavenlyBowStyle != null && hero.heavenlyBowStyle !== '' ? hero.heavenlyBowStyle : HB_STYLE)) ageP = DURATIONS.attack - 0.5;
    var p0 = getPose(poseName, ageP, popts);
    var hp = toHeroPose(p0), p = fallbackParams(p0, hp, M);
    p.W = LC.mode === 'climb' ? null : W;   // v16: the weapon is stowed while climbing (no tip glows on the ladder)
    if (FM) { p.fp = FM.cur; p.fm = FM; p.dx0 = p.dx; p.dx = p.dy = p.upDy = p.lean = p.torso = 0; p.squash = 1; }   // the painted frame has its own motion
    p.lowFx = hero.lowFx === true || hero.effectsLow === true || (typeof hero.effects === 'string' && hero.effects.toLowerCase() === 'low');   // skip afterimages and the aura shimmer
    var age14 = Math.max(0, +poseAgeMs || 0), sid14 = resolveSkill(cls, hero.skillId).id, sk14 = poseName === 'skill' && age14 < SKILL14_MS && hero.skillFxLegacy !== true;
    p.sk14 = hero.skillFxLegacy !== true;
    if (W && W.tier >= 2 && (p.pose === 'skill' || (p.pose === 'attack' && !efxOn15(hero, opts, poseName, poseAgeMs)))) p.wfx = FM ? frameTrail(FM, W, W.god ? 10 : W.tier >= 4 ? 9 : W.tier === 3 ? 6 : 4, 12) : weaponTrail(poseName, Math.max(0, +poseAgeMs || 0), popts, M, cls, W, p);
    var gk2 = +hero.godAttackFxScale; p.atkK = (hero.godAttackFxScale != null && isFinite(gk2) && gk2 > 0) ? Math.min(gk2, 8) : undefined;
    p.hbStyle = hero.heavenlyBowStyle; p.ageFx = ageFx;   // Heavenly Bow arrow style for this hero (see HB_STYLE)
    var fk = +hero.skillFxScale; p.fxK = (hero.skillFxScale != null && isFinite(fk) && fk > 0) ? Math.min(fk, 8) : SKILL_FX_SCALE;
    p.vp = readViewport(hero, opts);   // narrow-screen cap for the god signature basic attack (null = no cap, output unchanged)
    var ck = +hero.skillCutScale; p.cutK = (hero.skillCutScale != null && isFinite(ck) && ck > 0) ? Math.min(ck, 3) : 1 + (p.fxK - 1) * 0.25; // everything below is driven by the public pose object (+ weapon/cape extras)
    var x = hero.x || 0, fy = hero.feetY || 0;
    ctx.save();
    ctx.translate(x, fy); ctx.scale(s * f, s);
    if (hero.shadow) {
      var lift = clamp01(-p.dy / 20), sw = M.shadowW * (1 - lift * 0.3);
      ctx.fillStyle = 'rgba(0,0,0,' + (0.28 * (1 - lift * 0.4) * (p.alpha == null ? 1 : p.alpha)) + ')'; ctx.beginPath(); ctx.ellipse(p.dx * 0.5 - (p.pose === 'down' ? 16 * M.len * clamp01((-p.lean) / 1.5) : 0), 0.5, sw + (p.pose === 'down' ? 16 * M.len * clamp01((-p.lean) / 1.5) : 0), 3, 0, 0, Math.PI * 2); ctx.fill();
    }
    if (LC.st || LC.on) loco16Fx(ctx, LC, 'back');   // v16 footfall dust, skid, leaves, creak ticks, speed lines
    drawEffects(ctx, 'back', p, seed);
    if (sk14) (hero.skillFx14 === true ? drawSkill14 : drawSkill15)(ctx, 'back', p, cls, sid14, seed, age14, FM);   // v15 (hero.skillFx14 = v14 look)
    FX_TIP = FM ? FM.cur.tip : null;
    if (Array.isArray(hero._fx) && hero._fx.length) drawQueuedFx(ctx, hero, null, 'back', f);   // one-shot level-up / class-swap (behind the body)
    var tSec = LC.ts != null ? LC.ts : p.ts, bodyFn = hero.drawBody || hero.bodyRenderer || null;
    function weaponPose(o) { if (W) o.weapon = W.pub; return o; }   // the body drawer sees pose.weapon = { id, tier 1..5, tierName, element, glow, accent, trail, tip }
    function renderBody(c, pp) {
      c.save();
      // Painted frames carry their own motion. The procedural lunge would play it twice.
      if (!hero.frameBody) applyBodyTransform(c, pp);
      if (LC.on) loco16Xform(c, LC);
      var bpose = null;
      if (bodyFn) bodyFn(c, 0, 0, look, 1, tSec, bpose = loco16Pose(weaponPose({
        bob: M.upperBob ? Math.min(0, pp.upDy) : 0, lean: 0, squash: 1, flash: 0,           // lean / squash / flash / whole-body bob are applied by this module
        headTilt: hp.headTilt, armFront: hp.armFront, armBack: hp.armBack, legSpread: hp.legSpread, blink: hp.blink,
        // optional extras (a body may ignore them): torso twist about the hip, eye state, mouth, hair / cape swing
        torso: pp.torsoRaw != null ? pp.torsoRaw : pp.torso, eye: pp.eye, mouth: pp.mouth || 0,
        hairSway: pp.hairSway || 0, hairFly: pp.hairFly || 0, capeSway: pp.capeSway || 0, capeFly: pp.capeFly || 0
      }), LC), hero); else drawBuiltinBody(c, look, cls, pp);
      if (bodyFn && bpose && LC.on && LC.ba > 0.01 && LC.bt != null && bpose.frameClip === 'walk') {   // v17c rev 2: in-between = the neighbouring painted drawing at partial alpha
        var p2 = {}, kk; for (kk in bpose) p2[kk] = bpose[kk]; p2.frameT = LC.bt;
        c.save(); c.globalAlpha *= LC.ba; bodyFn(c, 0, 0, look, 1, tSec, p2, hero); c.restore();
      }
      c.restore();
    }
    var res = Math.max(2, s), LW = 270, LH = 125, OX = 130, OY = 100;
    // draw the body tinted through an offscreen layer (hit flash / afterimages). Returns false without a layer.
    function tinted(pp, rgb, tintA, drawA) {
      var layer = getLayer(hero, Math.ceil(LW * res), Math.ceil(LH * res)); if (!layer) return false;
      var lc = layer.getContext('2d'); lc.setTransform(1, 0, 0, 1, 0, 0); lc.clearRect(0, 0, layer.width, layer.height);
      lc.setTransform(res, 0, 0, res, OX * res, OY * res); renderBody(lc, pp);
      lc.globalCompositeOperation = 'source-atop'; lc.fillStyle = 'rgba(' + rgb + ',' + clamp01(tintA) + ')'; lc.fillRect(-OX, -OY, LW, LH); lc.globalCompositeOperation = 'source-over';
      ctx.save(); ctx.globalAlpha = clamp01(drawA); ctx.drawImage(layer, -OX, -OY, LW, LH); ctx.restore();
      return true;
    }
    // afterimages (Shadow Step): earlier poses of the same skill, tinted
    if (p.ghosts && !p.lowFx) {   // hero.lowFx skips the Shadow Step / Chain Dash body afterimages
      var age0 = Math.max(0, +ageFx || 0), gdx = FM ? p.dx0 : p.dx;
      for (var gk = p.ghosts; gk >= 1; gk--) {
        if (age0 - gk * M.ghostMs < 0) continue;
        var q0 = getPose(poseName, age0 - gk * M.ghostMs, popts), qp = fallbackParams(q0, toHeroPose(q0), M); qp.W = W;
        if (qp.alpha < 0.05 || Math.abs(qp.dx - gdx) < 2.5) continue;
        if (FM) { ctx.save(); ctx.translate(qp.dx - gdx, 0); }   // painted body: the afterimage trails behind by the procedural dash offset
        tinted(qp, '130,90,255', 0.85, 0.5 * (1 - gk / (p.ghosts + 1)) * qp.alpha);
        if (FM) ctx.restore();
      }
    }
    var bodyA = p.alpha == null ? 1 : p.alpha;
    if (bodyA > 0.02) {
      if (p.flash > 0.03) {
        if (!tinted(p, '255,255,255', p.flash * 0.85, bodyA)) {
          ctx.save(); ctx.globalAlpha = bodyA; renderBody(ctx, p); ctx.restore();
          glow(ctx, function () { radial(ctx, p.dx, M.hit, 30, '#ffffff', p.flash * 0.6); });
        }
      } else if (bodyA < 0.999) { ctx.save(); ctx.globalAlpha = bodyA; renderBody(ctx, p); ctx.restore(); }
      else renderBody(ctx, p);
    }
    drawEffects(ctx, 'front', p, seed);
    if (sk14) (hero.skillFx14 === true ? drawSkill14 : drawSkill15)(ctx, 'front', p, cls, sid14, seed, age14, FM);
    FX_TIP = FM ? FM.cur.tip : null;
    if (Array.isArray(hero._fx) && hero._fx.length) drawQueuedFx(ctx, hero, null, 'front', f);   // one-shot level-up / class-swap (in front of the body)
    FX_TIP = null;
    ctx.restore();
    elementHook15(ctx, hero, opts, poseName, poseAgeMs, p, FM, cls, W, x, fy, s, f, popts, M);   // window.ElementFX.drawAttack (weapon elements)
    if (p.pose === 'skill' && hero.cutIn !== false) drawCutIn(ctx, { x: x, feetY: fy, skillName: hero.skillName || p.skillName, cutY: M.cutY, cutScale: p.cutK }, cls, p.u, s, skillPal(cls, p.sid));
  }

  // ---------------------------------------------------------------- ONE-SHOT HERO FX: level-up burst + class-swap transform
  // HeroAnim.playLevelUp(hero, opts) / HeroAnim.playClassSwap(hero, fromClass, toClass, opts) queue a timed effect on hero._fx.
  // drawHeroAnim draws the queued effects by itself (column / vortex behind the body, particles and text in front) and drops expired ones.
  // Callers that draw heroes their own way call HeroAnim.drawHeroFx(ctx, hero, nowMs, layer) with layer 'back' (before the body) and 'front' (after it).
  var LEVEL_UP_MS = 1200, CLASS_SWAP_MS = 1400, CLASS_SWAP_AT = 0.5, FX_QUEUE_MAX = 6;
  var GOLD = { core: '#fffbe6', mid: '#ffd24a', outer: '#ff9a1f', spark: '#fff3b0' };
  var FX_FONT = '800 ', FX_FONT_TAIL = 'px Fredoka, "Fredoka One", "Trebuchet MS", sans-serif';
  function perfNow() { return (typeof performance !== 'undefined' && performance && typeof performance.now === 'function') ? performance.now() : Date.now(); }
  function finNum(v) { if (v == null || typeof v === 'boolean' || typeof v === 'object') return null; var n = +v; return isFinite(n) ? n : null; }
  // clock: opts.now > hero.time > performance.now(); the chosen source is remembered on the effect so drawing reads the same clock
  function fxClock(hero, opts) {
    var n = opts && typeof opts === 'object' ? finNum(opts.now) : null; if (n != null) return { t: n, src: 'now' };
    n = hero && typeof hero === 'object' ? finNum(hero.time) : null; if (n != null) return { t: n, src: 'time' };
    return { t: perfNow(), src: 'perf' };
  }
  function fxReadClock(hero, e, nowMs) {
    var n = finNum(nowMs); if (n != null) return n;
    if (e.src === 'now') { n = hero ? finNum(hero.time) : null; return n != null ? n : perfNow(); }   // explicit start: hero.time if the game keeps it on the same clock
    if (e.src === 'time') { n = hero ? finNum(hero.time) : null; return n != null ? n : perfNow(); }
    return perfNow();
  }
  function lowOf(hero, opts) {
    if (opts && typeof opts === 'object' && (opts.lowFx === true || opts.effectsLow === true || (typeof opts.effects === 'string' && opts.effects.toLowerCase() === 'low'))) return true;
    return !!hero && typeof hero === 'object' && (hero.lowFx === true || hero.effectsLow === true || (typeof hero.effects === 'string' && hero.effects.toLowerCase() === 'low'));
  }
  function fxScaleOf(hero, opts) {
    var k = opts && typeof opts === 'object' ? finNum(opts.fxScale) : null;
    if (k == null && hero && typeof hero === 'object') k = finNum(hero.skillFxScale);
    if (k == null || k <= 0) k = SKILL_FX_SCALE;
    return Math.min(k, 8);
  }
  function queueFx(hero, e) {
    if (!hero || typeof hero !== 'object') return false;
    var q = hero._fx; if (!Array.isArray(q)) { q = []; try { hero._fx = q; } catch (err) { return false; } }
    q.push(e);
    while (q.length > FX_QUEUE_MAX) q.shift();
    return true;
  }
  function optStr(v, max) { if (v == null || typeof v === 'object' || typeof v === 'function') return null; var s = String(v); return s.length > (max || 24) ? s.slice(0, max || 24) : s; }
  function playLevelUp(hero, opts) {
    opts = opts && typeof opts === 'object' ? opts : {};
    var c = fxClock(hero, opts), cls = normClass((hero && typeof hero === 'object' && (hero.class || hero.cls)) || opts.class);
    var e = { kind: 'levelup', start: c.t, src: c.src, dur: LEVEL_UP_MS, cls: cls, text: optStr(opts.text, 28), level: optStr(opts.level, 20), seed: (Math.random() * 1000) | 0 };
    queueFx(hero, e);
    return LEVEL_UP_MS;
  }
  function playClassSwap(hero, fromClass, toClass, opts) {
    opts = opts && typeof opts === 'object' ? opts : {};
    var c = fxClock(hero, opts);
    var to = normClass(toClass || (hero && typeof hero === 'object' && (hero.class || hero.cls)));
    var from = fromClass != null && typeof fromClass !== 'object' ? normClass(fromClass) : to;
    var e = { kind: 'swap', start: c.t, src: c.src, dur: CLASS_SWAP_MS, from: from, to: to, text: optStr(opts.text, 28), seed: (Math.random() * 1000) | 0 };
    queueFx(hero, e);
    return CLASS_SWAP_MS;
  }
  // drop expired, return the live list with progress u
  function liveFx(hero, nowMs) {
    var q = hero && typeof hero === 'object' ? hero._fx : null; if (!Array.isArray(q) || !q.length) return null;
    var live = [], keep = [], i, e, now, u;
    for (i = 0; i < q.length; i++) {
      e = q[i]; if (!e || typeof e !== 'object' || !(e.dur > 0)) continue;
      now = fxReadClock(hero, e, nowMs); u = (now - e.start) / e.dur;
      if (!isFinite(u)) continue;
      if (u >= 1) continue;                  // expired: dropped
      keep.push(e);
      if (u >= 0) live.push({ e: e, u: u });  // scheduled in the future (u < 0): kept, not drawn
    }
    if (keep.length !== q.length) { q.length = 0; for (i = 0; i < keep.length; i++) q.push(keep[i]); }   // in place: the game may hold the same array
    return live.length ? live : null;
  }
  function easeOutBack(t) { var c = 1.9, x = t - 1; return 1 + (c + 1) * x * x * x + c * x * x; }

  // anime text pop: thick ink outline, coloured outline, vertical gradient fill, overshoot scale
  function fxText(ctx, text, x, y, size, top, bot, edge, a, pop) {
    if (!text || a <= 0.01 || pop <= 0.01) return;
    ctx.save(); ctx.translate(x, y); ctx.scale(pop, pop);
    ctx.font = FX_FONT + size.toFixed(1) + FX_FONT_TAIL; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    ctx.globalAlpha = clamp01(a);
    ctx.strokeStyle = INK; ctx.lineWidth = size * 0.34; ctx.strokeText(text, 0, 0);
    ctx.strokeStyle = edge; ctx.lineWidth = size * 0.16; ctx.strokeText(text, 0, 0);
    var g = ctx.createLinearGradient(0, -size * 0.55, 0, size * 0.55); g.addColorStop(0, '#ffffff'); g.addColorStop(0.45, top); g.addColorStop(1, bot);
    ctx.fillStyle = g; ctx.fillText(text, 0, 0);
    ctx.restore();
  }
  function ellipseRing(ctx, x, y, r, w, col, a, flat) {
    ctx.save(); ctx.translate(x, y); ctx.scale(1, flat || 0.32); ctx.globalAlpha = clamp01(a); ctx.strokeStyle = col; ctx.lineWidth = w / (flat || 0.32);
    ctx.beginPath(); ctx.arc(0, 0, Math.max(0.01, r), 0, Math.PI * 2); ctx.stroke(); ctx.restore();
  }
  // vertical light column: soft horizontal falloff, fades toward the top
  function lightColumn(ctx, x, yBase, w, h, col, a) {
    if (a <= 0.01 || w <= 0 || h <= 0) return;
    ctx.save(); ctx.translate(x, yBase); ctx.scale(w / 2 / h, 1);   // unit circle -> tall column
    var g = ctx.createRadialGradient(0, 0, 0, 0, 0, h);
    g.addColorStop(0, alpha('#ffffff', a)); g.addColorStop(0.2, alpha(col, a * 0.95)); g.addColorStop(0.55, alpha(col, a * 0.55)); g.addColorStop(1, alpha(col, 0));
    ctx.fillStyle = g; ctx.fillRect(-h, -h, 2 * h, h);
    ctx.restore();
  }

  // ---- LEVEL UP (1200 ms). Back: golden column + ground glow. Front: rising rings, spiralling sparkles / stars, body flash, "LEVEL UP!" pop.
  function drawLevelUp(ctx, layer, e, u, K, low) {
    var P = PAL[e.cls] || PAL.Warrior, gold = mixHex(GOLD.mid, P.mid, 0.22), goldCore = mixHex(GOLD.core, P.core, 0.15), goldOut = mixHex(GOLD.outer, P.outer, 0.18);
    var i, r;
    var rise = EASE.out(seg(u, 0, 0.22)), fade = 1 - seg(u, 0.72, 1);
    if (layer === 'back') {
      var colA = rise * fade * 0.95, cw = (20 + 12 * K) * (0.6 + 0.4 * rise), ch = (80 + 36 * K) * rise;
      glow(ctx, function () {
        lightColumn(ctx, 0, 0, cw, ch, gold, colA);
        lightColumn(ctx, 0, 0, cw * 0.38, ch * 1.05, '#ffffff', colA * 0.8);
        ctx.save(); ctx.scale(1, 0.3); radial(ctx, 0, 0, cw * 1.6, gold, colA * 0.8); ctx.restore();
      });
      return;
    }
    // front
    // rising rings at the feet (3, 2 on Low)
    var nR = low ? 2 : 3;
    glow(ctx, function () {
      for (i = 0; i < nR; i++) {
        var ru = seg(u, 0.02 + i * 0.1, 0.62 + i * 0.1); if (ru <= 0 || ru >= 1) continue;
        var er = EASE.out(ru), rr = (6 + (22 + 9 * K) * er), yy = -er * (10 + 8 * K) * (0.5 + i * 0.25);
        ellipseRing(ctx, 0, yy, rr, (2.6 - 1.6 * ru) * (0.8 + 0.2 * K), i % 2 ? goldCore : gold, (1 - ru) * 0.95, 0.32);
      }
    });
    // sparkles and stars spiralling up around the body
    var nS = low ? 7 : 16, spin = 5.2;
    glow(ctx, function () {
      for (i = 0; i < nS; i++) {
        r = rng(e.seed * 131 + i * 17 + 7);
        var ph0 = r(), sp = 0.75 + r() * 0.5, su = seg(u, ph0 * 0.18, ph0 * 0.18 + 0.7 / sp); if (su <= 0) continue;
        var ang = ph0 * 6.283 + su * spin * (i % 2 ? 1 : -1) * 0.6 + i, rad = (11 + 5 * K) * (1 - su * 0.35) * (0.75 + r() * 0.4);
        var sx = Math.cos(ang) * rad, sy = 2 - su * (62 + 22 * K), depth = 0.55 + 0.45 * Math.sin(ang);
        var sa = Math.sin(su * Math.PI) * fade * depth;
        if (i % 3 === 0) star4(ctx, sx, sy, (4.2 + 0.8 * K) * (0.7 + r() * 0.5) * depth, ang, i % 2 ? goldCore : '#ffffff', sa);
        else star4(ctx, sx, sy, (2.6 + 0.5 * K) * depth, ang * 2, gold, sa);
        if (!low && su > 0.05 && su < 0.95) {   // short trail under each sparkle (skipped on Low)
          ctx.globalAlpha = clamp01(sa * 0.35); ctx.strokeStyle = gold; ctx.lineWidth = 0.9; ctx.beginPath(); ctx.moveTo(sx, sy + 2); ctx.lineTo(sx - Math.cos(ang) * 1.5, sy + 7 + 2 * K); ctx.stroke();
        }
      }
    });
    // quick body flash
    var bf = seg(u, 0.0, 0.05) * (1 - seg(u, 0.06, 0.3)) * (DET.rm ? 0.35 : 1);
    if (bf > 0) glow(ctx, function () { radial(ctx, 0, -26, 30 + 6 * K, '#ffffff', bf * 0.75); radial(ctx, 0, -26, 18, goldCore, bf * 0.6); });
    // "LEVEL UP!" pop above the head (+ optional level line, e.g. "Warrior 12")
    var tin = seg(u, 0.08, 0.3), tout = 1 - seg(u, 0.82, 1);
    if (tin > 0 && tout > 0) {
      var pop = easeOutBack(tin), ty = -(70 + 8 * K) - 6 * EASE.out(tin), size = 11 + 2.2 * K;
      var head = e.text != null ? e.text : 'LEVEL UP!';
      fxText(ctx, head, 0, ty, size, '#fff3a8', goldOut, '#b8650c', tout, pop);
      if (e.level != null) fxText(ctx, e.level, 0, ty + size * 1.15, size * 0.72, mixHex('#ffffff', P.core, 0.3), mixHex(gold, P.mid, 0.5), mixHex('#8a4a08', P.outer, 0.35), tout, pop);
      var tw = seg(u, 0.12, 0.5);
      if (tw > 0 && tw < 1) glow(ctx, function () { star4(ctx, -size * 3.1, ty - size * 0.5, size * 0.45 * Math.sin(tw * Math.PI), tw * 3, '#ffffff', tout); star4(ctx, size * 3.2, ty + size * 0.2, size * 0.35 * Math.sin(tw * Math.PI), -tw * 3, goldCore, tout); });
    }
  }

  // ---- CLASS SWAP (1400 ms). 0..0.5: old class colour swirls in as a vortex. 0.5: bright flash / silhouette burst (the game swaps the body here).
  // 0.5..1: new class colour bursts out with class-themed particles, new class name text.
  function vortex(ctx, col, core, t, u, K, low, inward) {
    var arms = low ? 2 : 4, i, k, R = 26 + 10 * K;
    var prog = inward ? EASE.in(seg(u, 0, CLASS_SWAP_AT)) : EASE.out(seg(u, CLASS_SWAP_AT, 1));
    var rad = inward ? R * (1 - prog * 0.85) : R * (0.15 + prog * 1.1);
    var a = inward ? seg(u, 0, 0.12) * (1 - seg(u, CLASS_SWAP_AT - 0.02, CLASS_SWAP_AT + 0.04)) : seg(u, CLASS_SWAP_AT, CLASS_SWAP_AT + 0.06) * (1 - seg(u, 0.8, 1));
    if (a <= 0.01) return;
    glow(ctx, function () {
      ctx.lineCap = 'round';
      for (i = 0; i < arms; i++) {
        var base = i / arms * 6.283 + t * (inward ? 7 : -6);
        ctx.beginPath();
        for (k = 0; k <= 14; k++) {
          var f = k / 14, rr = rad * (0.18 + 0.82 * f), an = base + f * 3.4 * (inward ? 1 : -1);
          var px = Math.cos(an) * rr, py = -24 + Math.sin(an) * rr * 0.55 - f * 6;
          if (k) ctx.lineTo(px, py); else ctx.moveTo(px, py);
        }
        ctx.globalAlpha = clamp01(a * (inward ? 0.35 : 0.6)); ctx.strokeStyle = col; ctx.lineWidth = (inward ? 5.5 : 8) * (0.7 + 0.3 * K / 3); ctx.stroke();
        ctx.globalAlpha = clamp01(a * 0.9); ctx.strokeStyle = core; ctx.lineWidth = 1.8; ctx.stroke();
      }
    });
  }
  function runeGlyph(ctx, x, y, s, rot, col, a) {   // original simple rune: a diamond with a stem and two strokes
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.globalAlpha = clamp01(a); ctx.strokeStyle = col; ctx.lineWidth = Math.max(0.8, s * 0.22); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, -s); ctx.lineTo(s * 0.6, 0); ctx.lineTo(0, s); ctx.lineTo(-s * 0.6, 0); ctx.closePath();
    ctx.moveTo(0, -s * 1.5); ctx.lineTo(0, s * 1.5); ctx.moveTo(-s * 0.5, -s * 0.9); ctx.lineTo(s * 0.7, -s * 1.3); ctx.stroke(); ctx.restore();
  }
  function drawClassSwap(ctx, layer, e, u, K, low) {
    var A = PAL[e.from] || PAL.Warrior, B = PAL[e.to] || PAL.Warrior, i, r, t = u * (CLASS_SWAP_MS / 1000);
    var mid = CLASS_SWAP_AT;
    if (layer === 'back') {
      vortex(ctx, A.mid, A.core, t, u, K, low, true);
      vortex(ctx, B.mid, B.core, t, u, K, low, false);
      // ground swirl ring
      var ga = seg(u, 0, 0.1) * (1 - seg(u, 0.85, 1));
      if (ga > 0) glow(ctx, function () {
        var col = u < mid ? A.mid : B.mid, rr = (18 + 8 * K) * (u < mid ? 1 - 0.5 * (u / mid) : 0.5 + 0.7 * ((u - mid) / (1 - mid)));
        ellipseRing(ctx, 0, 0, rr, 2.4, col, ga * 0.8, 0.3);
      });
      return;
    }
    // midpoint flash / silhouette burst
    var fl = seg(u, mid - 0.07, mid) * (1 - seg(u, mid, mid + 0.16)) * (DET.rm ? 0.35 : 1);
    if (fl > 0) glow(ctx, function () {
      radial(ctx, 0, -26, 26 + 7 * K, '#ffffff', fl * 0.95);
      burst(ctx, 0, -26, (20 + 7 * K) * (0.7 + 0.3 * fl), 12, u * 2, B.core, fl * 0.85);
      ring(ctx, 0, -26, (6 + 40 * seg(u, mid - 0.02, mid + 0.16)) * (0.7 + 0.1 * K), 3 * fl + 0.5, '#ffffff', fl);
    });
    // shockwave rings of the new colour racing out from the body after the flash
    var sw2 = seg(u, mid, mid + 0.32);
    if (sw2 > 0 && sw2 < 1) glow(ctx, function () {
      ellipseRing(ctx, 0, -2, (10 + (40 + 14 * K) * EASE.out(sw2)), 3.2 * (1 - sw2) + 0.6, B.mid, (1 - sw2) * 0.95, 0.34);
      ellipseRing(ctx, 0, -2, (6 + (28 + 10 * K) * EASE.out(sw2)), 1.8 * (1 - sw2) + 0.4, B.core, (1 - sw2) * 0.8, 0.34);
    });
    // old colour: particles sucked inward before the flash
    if (u < mid + 0.02) {
      var nIn = low ? 5 : 10, ain = seg(u, 0, 0.1) * (1 - seg(u, mid - 0.03, mid + 0.02));
      glow(ctx, function () {
        for (i = 0; i < nIn; i++) {
          r = rng(e.seed * 53 + i * 29 + 3); var ph = (u / mid + r()) % 1, an = r() * 6.283 + u * 9, d = (30 + 12 * K) * (1 - ph);
          star4(ctx, Math.cos(an) * d, -24 + Math.sin(an) * d * 0.6, 1.6 + r() * 1.6, an, i % 2 ? A.mid : A.core, ain * Math.sin(ph * Math.PI));
        }
      });
    }
    // new colour burst with class-themed particles
    if (u >= mid) {
      var bu = (u - mid) / (1 - mid), ea = EASE.out(seg(bu, 0, 0.7)), out = 1 - seg(bu, 0.6, 1), n = low ? 6 : 14;
      for (i = 0; i < n; i++) {
        r = rng(e.seed * 97 + i * 31 + 11);
        var an2 = (i / n) * 6.283 + r() * 0.6 - 1.57, d2 = (6 + (34 + 14 * K) * ea) * (0.7 + r() * 0.5);
        var px2 = Math.cos(an2) * d2, py2 = -26 + Math.sin(an2) * d2 * 0.8 - bu * 8, aa = out * (0.6 + 0.4 * r());
        if (e.to === 'Warrior') {          // sparks: short bright streaks flying outward
          glow(ctx, function () {
            var L = (4 + 5 * K * 0.4) * (1 - bu * 0.5), ux = Math.cos(an2), uy = Math.sin(an2);
            ctx.globalAlpha = clamp01(aa); ctx.strokeStyle = i % 2 ? B.spark : '#fff6d6'; ctx.lineWidth = 1.6; ctx.lineCap = 'round';
            ctx.beginPath(); ctx.moveTo(px2, py2); ctx.lineTo(px2 - ux * L, py2 - uy * L); ctx.stroke();
            star4(ctx, px2, py2, 1.6 + r() * 1.4, an2, B.core, aa);
          });
        } else if (e.to === 'Mage') {      // runes
          glow(ctx, function () { runeGlyph(ctx, px2, py2, 3 + 1.2 * K * 0.4, an2 * 0.3 + bu * 2, i % 2 ? B.mid : B.core, aa); });
        } else if (e.to === 'Archer') {    // leaves and feathers
          ctx.globalAlpha = clamp01(aa);
          if (i % 2) leafShape(ctx, px2, py2, 3 + K * 0.4, an2 + bu * 4, i % 4 === 1 ? B.mid : '#ffe07a');
          else feather(ctx, px2, py2, 4 + K * 0.5, an2 + 1.57 + Math.sin(bu * 6 + i) * 0.5, '#f4fff8', B.mid);
          ctx.globalAlpha = 1;
        } else {                           // Thief: smoke puffs
          var sr = (4 + 7 * bu) * (0.8 + 0.3 * K * 0.5);
          ctx.save(); ctx.globalAlpha = clamp01(aa * 0.55); ctx.fillStyle = '#1c1428'; ctx.beginPath(); ctx.arc(px2, py2, sr, 0, 6.283); ctx.fill(); ctx.restore();
          glow(ctx, function () { radial(ctx, px2, py2, sr * 1.1, B.mid, aa * 0.45); });
        }
      }
      // new class name text
      var tin = seg(bu, 0.04, 0.26), tout = 1 - seg(bu, 0.78, 1);
      if (tin > 0 && tout > 0) {
        var size = 11 + 2.2 * K, ty = -(70 + 8 * K) - 6 * EASE.out(tin);
        fxText(ctx, e.text != null ? e.text : e.to.toUpperCase() + '!', 0, ty, size, mixHex('#ffffff', B.core, 0.4), B.mid, mixHex(B.outer, '#000000', 0.2), tout, easeOutBack(tin));
      }
    }
  }

  // shared entry: draw all live queued effects for one layer. Never throws (a broken effect is dropped silently).
  // v13 painted frames: the level-up burst / class-swap transform leaves from the weapon tip (x already un-mirrored by the caller).
  // Reduced motion: no white star, softer glow. Low: fewer motes.
  var FX_TIP = null;
  function queuedWeaponFlare(ctx, layer, e, u, low, tx, ty) {
    var swap = e.kind === 'swap', P = swap ? (PAL[u < CLASS_SWAP_AT ? e.from : e.to] || PAL.Warrior) : GOLD;
    var u0 = swap ? CLASS_SWAP_AT - 0.1 : 0, k = seg(u, u0, u0 + 0.32);
    if (k <= 0 || k >= 1) return;
    var rm = DET.rm, e1 = EASE.out(k), a = 1 - k, i, n = low ? 4 : 8;
    if (layer === 'back') { glow(ctx, function () { radial(ctx, tx, ty, 9 + 10 * e1, P.mid, a * (rm ? 0.3 : 0.55)); }); return; }
    glow(ctx, function () {
      ring(ctx, tx, ty, 2.5 + 14 * e1, 1.6 * a + 0.4, P.core, a * 0.9);
      if (!rm) star4(ctx, tx, ty, 3 + 6 * (1 - k), k * 3, '#ffffff', a);
      else star4(ctx, tx, ty, 3.5, 0.4, P.spark, a * 0.8);
      ctx.lineCap = 'round';
      for (i = 0; i < n; i++) {   // motes fly off the weapon upward / into the swirl
        var an = -Math.PI / 2 + (i / Math.max(1, n - 1) - 0.5) * 2.2, d = 3 + 24 * e1, mx = tx + Math.cos(an) * d, my = ty + Math.sin(an) * d - 8 * e1;
        star4(ctx, mx, my, 1.3 + (i % 2), an + k * 2, i % 2 ? P.spark : P.core, a);
      }
    });
  }
  function drawQueuedFx(ctx, hero, nowMs, layer, facing) {
    var live; try { live = liveFx(hero, nowMs); } catch (err) { return 0; }
    if (!live) return 0;
    var low = lowOf(hero), K = fxScaleOf(hero), n = 0, d0 = DET.on, d1 = DET.rm, d2 = DET.budget;
    detBegin(low, K);
    for (var i = 0; i < live.length; i++) {
      var it = live[i];
      ctx.save();
      try {
        if (facing < 0) ctx.scale(-1, 1);    // inside drawHeroAnim's flipped frame: keep swirls / text un-mirrored
        if (it.e.kind === 'swap') drawClassSwap(ctx, layer, it.e, it.u, K, low); else drawLevelUp(ctx, layer, it.e, it.u, K, low);
        if (DET.on) { if (it.e.kind === 'swap') detClassSwap(ctx, layer, it.e, it.u, K); else detLevelUp(ctx, layer, it.e, it.u, K); }
        if (FX_TIP) queuedWeaponFlare(ctx, layer, it.e, it.u, low, FX_TIP[0] * (facing < 0 ? -1 : 1), FX_TIP[1]);
        n++;
      } catch (err) { /* skip this effect */ }
      ctx.restore();
    }
    DET.on = d0; DET.rm = d1; DET.budget = d2;
    return n;
  }
  // For callers that draw heroes their own way. ctx is the canvas context in screen space (no hero transform).
  // layer: 'back' | 'front' | undefined (= both). Applies hero.x / feetY / scale / facing itself.
  function drawHeroFx(ctx, hero, nowMs, layer) {
    if (!ctx || !hero || typeof hero !== 'object') return 0;
    var q = hero._fx; if (!Array.isArray(q) || !q.length) return 0;
    var s = finNum(hero.scale); if (s == null || s <= 0) s = 1;
    var f = hero.facing < 0 ? -1 : 1, n = 0;
    ctx.save();
    ctx.translate(finNum(hero.x) || 0, finNum(hero.feetY) || 0); ctx.scale(s * f, s);
    if (layer !== 'front') n += drawQueuedFx(ctx, hero, nowMs, 'back', f);
    if (layer !== 'back') n += drawQueuedFx(ctx, hero, nowMs, 'front', f);
    ctx.restore();
    return n;
  }

  // ---------------------------------------------------------------- NARROW-SCREEN CAP FOR GOD SIGNATURE BASIC ATTACKS
  // The game passes the playfield size (hero.viewportW / viewportH, or opts.viewportW / viewportH of drawHeroAnim) in CSS px.
  // With a viewport, the god basic attack's effect scale is min(requested, fit) where fit makes the attack's measured extents
  // (forward, behind, up, down) fit the visible area around the hero with GOD_FIT_PAD px padding. Never scales up. No 1.2 floor.
  // Projectile kinds (staff beam, bow light arrows) ignore the forward extent, so the shot stays big and may fly off-screen (Lakai's choice).
  // Without a viewport nothing changes.
  var GOD_FIT_PAD = 12, GOD_FIT_MIN_ABS = 0.25, GOD_FIT_HX = 0.46, GOD_FIT_HY = 0.58, GOD_FIT_ASPECT = 480 / 390;
  // Measured extents of the whole god basic attack (effect + body + weapon), hero units at hero.scale 1, facing right, from the feet:
  // [behind, forward, up, down] at effect scale K = 1 and K = 3 (linear in K). Measured on the real look.js body, alpha > 12.
  var GOD_FIT_EXT = {
    scythe:  { k1: [92, 90, 126, 52],  k3: [358, 205, 402, 191] },
    staff:   { k1: [30, 320, 100, 24], k3: [78, 835, 156, 80] },
    bow:     { k1: [30, 212, 64, 27],  k3: [170, 602, 145, 124] },
    daggers: { k1: [27, 160, 57, 22],  k3: [27, 404, 107, 75] }
  };
  // the same extents measured with the painted set-3 frames (frame mode; tools/fitext_frames.js)
  var GOD_FIT_EXT_FRAMES = /*@FITF@*/{
    scythe: { k1: [28, 58, 71, 23], k3: [118, 139, 151, 92] },
    staff: { k1: [43, 274, 78, 23], k3: [103, 785, 137, 53] },
    bow: { k1: [35, 213, 110, 17], k3: [146, 597, 262, 112] },
    daggers: { k1: [31, 140, 61, 23], k3: [82, 365, 121, 53] }
  }/*@FITF_END@*/;
  function vpNum(v) { if (v == null || typeof v === 'boolean' || typeof v === 'object') return null; var n = +v; return isFinite(n) ? n : null; }
  function readViewport(hero, opts) {
    var o = opts && typeof opts === 'object' ? opts : null, h = hero && typeof hero === 'object' ? hero : null;
    function pick(key) { var n = h ? vpNum(h[key]) : null; if (n == null && o) n = vpNum(o[key]); return n; }
    var vw = pick('viewportW'); if (vw == null || vw <= 0) return null;
    var vh = pick('viewportH'); if (vh == null || vh <= 0) vh = vw * GOD_FIT_ASPECT;
    var sx = pick('heroScreenX'); if (sx == null) sx = vw * GOD_FIT_HX;
    var sy = pick('heroScreenY'); if (sy == null) sy = vh * GOD_FIT_HY;
    var sc = h ? vpNum(h.scale) : null; if (sc == null || sc <= 0) sc = 1;
    return { vw: vw, vh: vh, sx: sx, sy: sy, s: sc, f: h && h.facing < 0 ? -1 : 1 };
  }
  function godFitScale(req, kind, vp, framed) {
    var E = (framed ? GOD_FIT_EXT_FRAMES : GOD_FIT_EXT)[kind] || GOD_FIT_EXT.scythe, pad = GOD_FIT_PAD, i, lim = [vp.sx - pad, vp.vw - vp.sx - pad, vp.sy - pad, vp.vh - vp.sy - pad];
    // lim: [screen-left room, screen-right room, up room, down room]. Facing left mirrors the horizontal extents.
    var room = vp.f < 0 ? [lim[1], lim[0], lim[2], lim[3]] : lim;   // [behind, forward, up, down]
    var fit = Infinity;
    var proj = kind === 'staff' || kind === 'bow';   // projectile kinds: the forward shot (beam / light arrows) may fly off-screen, Lakai's choice
    for (i = 0; i < 4; i++) {
      if (i === 1 && proj) continue;
      var b = (E.k3[i] - E.k1[i]) / 2, a = E.k1[i] - b, avail = room[i] / vp.s;   // extent(K) = a + b K  (hero units)
      if (b <= 0) continue;
      var k = (avail - a) / b;
      if (k < fit) fit = k;
    }
    // No 1.2 floor (absolute safety minimum GOD_FIT_MIN_ABS only if the computed scale is not positive). Staff/bow skip the forward (index 1) direction.
    var out = Math.min(req, fit);
    if (!(out > 0)) out = Math.min(req, GOD_FIT_MIN_ABS);
    return out;
  }

  return {
    drawHeroAnim: drawHeroAnim,
    godAttackFitScale: function (requested, godKind, viewport) { var vp = readViewport(viewport || {}, viewport || {}); if (!vp || !(requested > 0)) return requested; return godFitScale(requested, GOD_FIT_EXT[godKind] ? godKind : 'scythe', vp, !!(viewport && viewport.frameBody === true)); },
    playLevelUp: playLevelUp,
    playClassSwap: playClassSwap,
    drawHeroFx: drawHeroFx,
    LEVEL_UP_MS: LEVEL_UP_MS,
    CLASS_SWAP_MS: CLASS_SWAP_MS,
    CLASS_SWAP_AT_MS: Math.round(CLASS_SWAP_MS * CLASS_SWAP_AT),
    BODY_METRICS: BODY_METRICS,
    get SKILL_FX_SCALE() { return SKILL_FX_SCALE; },
    setHeavenlyBowStyle: function (s) { HB_STYLE = HBV2.norm(s); return HB_STYLE; },
    get heavenlyBowStyle() { return HB_STYLE; },
    HEAVENLY_BOW_STYLES: HBV2.NAMES,
    setSkillFxScale: function (k) { k = +k; if (isFinite(k) && k > 0) SKILL_FX_SCALE = Math.min(k, 8); return SKILL_FX_SCALE; },
    resolveBodyMetrics: resolveBodyMetrics,
    resolveWeapon: function (hero) { hero = hero || {}; var w = resolveWeapon(hero, normClass(hero.class || hero.cls)); return w && w.pub; },
    getWeaponTip: getWeaponTip,
    weaponTier: weaponTier,
    WEAPON_TIERS: TIER_NAMES.slice(1),
    WEAPON_ELEMENTS: Object.keys(ELEMENTS),
    getHeroPose: getHeroPose,
    getPose: getPose,
    applyBodyTransform: applyBodyTransform,
    drawEffects: drawEffects,
    drawBuiltinBody: drawBuiltinBody,
    DURATIONS: DURATIONS,
    ATTACK_MS: DURATIONS.attack,
    SKILL_MS: DURATIONS.skill,
    HIT_MS: DURATIONS.hit,
    DOWN_MS: DURATIONS.down,
    CLASSES: CLASSES,
    SKILL_NAMES: SKILL_NAMES,
    SKILLS: SKILLS,
    // v13 painted frames
    VERSION: 'v17d',
    LOCO: L16,
    locoState: function (hero) { var k = hero && (hero.id != null ? hero.id : hero.name); var S = k != null ? LST[k] : null; return S ? { vx: S.vx, vy: S.vy, walkOn: S.walkOn, phase: S.ph % 1, climbPhase: S.cph % 1, onLadder: S.lad } : null; },
    resetLoco: function () { for (var k in LST) delete LST[k]; LSTN = 0; },
    SKILL_FX_REACH: SKILL15_REACH,
    _FIT15: FIT15,
    skillFitScale: function (requested, cls, sid, viewport) { var vp = readViewport(viewport || {}, viewport || {}); requested = +requested; if (!(requested > 0)) requested = SKILL_FX_SCALE; if (!vp) return requested; cls = normClass(cls); sid = resolveSkill(cls, sid).id; return fit15(cls + ':' + sid, vp, !!(viewport && viewport.frameBody === true), requested); },
    FRAME_SCALE: FRAME_PX,
    FRAME_POSE_MS: FRAME_POSE_MS,
    poseMs: function (kind, framed) { return kind === 'skill' ? SKILL14_MS : framed && FRAME_POSE_MS[kind] ? FRAME_POSE_MS[kind] : DURATIONS[kind] || 0; },
    SKILL_FX_MS: SKILL14_MS,
    skillCastMs: function (cls, sid, framed) { cls = normClass(cls); sid = resolveSkill(cls, sid).id; return framed && FRAME_SETS[cls] ? 7 * 1000 / 30 : (FRAME_SKILL_U[cls + ':' + sid] || 0.36) * DURATIONS.skill; },
    pointsFor: pointsFor,
    framePointsAt: function (hero, poseName, ageMs, opts) {
      hero = hero || {}; var cls = normClass(hero.class || hero.cls), W = resolveWeapon(hero, cls);
      var seed = hero.seed != null ? hero.seed | 0 : (hero.id != null || hero.name != null) ? hashStr(hero.id != null ? hero.id : hero.name) % 1000 : 0;
      var h = hero.frameBody === true || hero.frameIndex != null || hero.framePoints ? hero : Object.assign({}, hero, { frameBody: true });
      var FM = frameContext(h, poseName, ageMs, opts, cls, W, (hero.time != null ? hero.time : nowMs()) / 1000 + seed * 0.37);
      if (!FM) return null; var r = FM.cur; r.clip = FM.name; r.frame = FM.idx; r.mark = FM.clip ? FM.clip.mark : -1; return r;
    },
    frameClipFor: function (poseName, o) { o = o || {}; return frameClipName(poseName, !!o.training, !!o.air, o.speed); },
    setFramePoints: setFramePoints,
    hasFramePoints: function (cls) { return !!FRAME_SETS[normClass(cls)]; }
  };
})();

const godAttackFitScale = HeroAnimApi.godAttackFitScale;
const CLASS_SWAP_AT_MS = HeroAnimApi.CLASS_SWAP_AT_MS;

function setSkillFxScale(k) {
  return HeroAnimApi.setSkillFxScale(k);
}
function setHeavenlyBowStyle(s) {
  return HeroAnimApi.setHeavenlyBowStyle(s);
}

globalThis.HeroAnim = HeroAnimApi;

const drawHeroAnim = HeroAnimApi.drawHeroAnim;
const playLevelUp = HeroAnimApi.playLevelUp;
const playClassSwap = HeroAnimApi.playClassSwap;
const drawHeroFx = HeroAnimApi.drawHeroFx;
const LEVEL_UP_MS = HeroAnimApi.LEVEL_UP_MS;
const CLASS_SWAP_MS = HeroAnimApi.CLASS_SWAP_MS;
const getHeroPose = HeroAnimApi.getHeroPose;
const getPose = HeroAnimApi.getPose;
const applyBodyTransform = HeroAnimApi.applyBodyTransform;
const drawEffects = HeroAnimApi.drawEffects;
const drawBuiltinBody = HeroAnimApi.drawBuiltinBody;
const DURATIONS = HeroAnimApi.DURATIONS;
const CLASSES = HeroAnimApi.CLASSES;
const SKILL_NAMES = HeroAnimApi.SKILL_NAMES;
const SKILLS = HeroAnimApi.SKILLS;
const BODY_METRICS = HeroAnimApi.BODY_METRICS;
const resolveBodyMetrics = HeroAnimApi.resolveBodyMetrics;
const SKILL_FX_SCALE = HeroAnimApi.SKILL_FX_SCALE;
const getWeaponTip = HeroAnimApi.getWeaponTip;
const pointsFor = HeroAnimApi.pointsFor;
const setFramePoints = HeroAnimApi.setFramePoints;

export {
  drawHeroAnim,
  godAttackFitScale,
  playLevelUp,
  playClassSwap,
  drawHeroFx,
  LEVEL_UP_MS,
  CLASS_SWAP_MS,
  CLASS_SWAP_AT_MS,
  getHeroPose,
  getPose,
  applyBodyTransform,
  drawEffects,
  drawBuiltinBody,
  DURATIONS,
  CLASSES,
  SKILL_NAMES,
  SKILLS,
  BODY_METRICS,
  resolveBodyMetrics,
  SKILL_FX_SCALE,
  setSkillFxScale,
  setHeavenlyBowStyle,
  getWeaponTip,
  pointsFor,
  setFramePoints,
};
const FRAME_SCALE = HeroAnimApi.FRAME_SCALE;
const FRAME_POSE_MS = HeroAnimApi.FRAME_POSE_MS;
const VERSION = 'v17d';
const LOCO = HeroAnimApi.LOCO;
const locoState = HeroAnimApi.locoState;
const resetLoco = HeroAnimApi.resetLoco;
const SKILL_FX_MS = HeroAnimApi.SKILL_FX_MS;
const SKILL_FX_REACH = HeroAnimApi.SKILL_FX_REACH;
const skillFitScale = HeroAnimApi.skillFitScale;
export { FRAME_SCALE, FRAME_POSE_MS, VERSION, SKILL_FX_MS, SKILL_FX_REACH, skillFitScale, LOCO, locoState, resetLoco };
export default HeroAnimApi;
