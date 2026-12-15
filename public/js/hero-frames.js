// Painted hero frames. One atlas set per class, played at the manifest's 30 fps.
// Feet land on (0, 0). Facing right; the caller mirrors. If a sheet is missing, paintFrames
// returns false and the paper doll draws instead.

import { assetUrl } from "./asset-url.js";
import { bodyPackUrl, cleanBodyId, drawWeaponLayer, handAnchorFor } from "./body-layers.js";

const CLASS_IDS = { warrior: "warrior", mage: "mage", archer: "archer", thief: "thief" };
const GOD_IDS = new Set(["god-scythe", "god-staff", "heavenly-bow", "god-daggers"]);
const TRAINING_CLIPS = { idle: "training/idle", attack: "training/attack", hurt: "training/hurt" };
const PX = 50 / 420;

const packs = {};
const tintCache = new Map();
const TINT_MAX = 8;

// Weaponless body packs for permanent bodies (BODY_LAYERS). Loaded from /heroes/bodies/<bodyId>/, never from
// the current /heroes/<class>/ packs, which stay untouched. Missing folders simply stay "failed".
const bodyPacks = {};

function preloadBodyPack(bodyId) {
  const id = cleanBodyId(bodyId);
  if (!id) return Promise.resolve(false);
  if (bodyPacks[id] && (bodyPacks[id].status === "ready" || bodyPacks[id].status === "loading")) return bodyPacks[id].promise;
  if (typeof document === "undefined") return Promise.resolve(false);
  const pack = { status: "loading", promise: null };
  bodyPacks[id] = pack;
  const packFile = (file) => assetUrl(bodyPackUrl(id) + "/" + file);
  pack.promise = fetch(packFile("manifest.json"))
    .then((res) => { if (!res.ok) throw new Error("manifest"); return res.json(); })
    .then(async (manifest) => {
      const [body, mask, mask2, hair] = await Promise.all([
        loadImage(packFile("body.webp")),
        loadImage(packFile("mask.webp")),
        loadImage(packFile("mask2.webp")),
        loadImage(packFile("hair.webp")),
      ]);
      pack.manifest = manifest;
      pack.body = body;
      pack.mask = mask;
      pack.mask2 = mask2;
      pack.hair = hair;
      pack.layeredBody = true;
      pack.status = "ready";
      return true;
    })
    .catch(() => { pack.status = "failed"; return false; });
  return pack.promise;
}

export function bodyPackReady(bodyId) {
  const id = cleanBodyId(bodyId);
  return !!(id && bodyPacks[id] && bodyPacks[id].status === "ready");
}

export function classIdOf(cls) {
  const key = String(cls || "").toLowerCase();
  return CLASS_IDS[key] || null;
}

export function usesTraining(weapon) {
  if (!weapon) return true;
  const id = String(weapon.id || weapon.templateId || weapon.itemId || "").toLowerCase();
  if (GOD_IDS.has(id)) return false;
  if (weapon.tier === "god" || weapon.tierName === "god" || weapon.tierIndex === 4) return false;
  if (weapon.tier === 5 || weapon.tier === "5") return false;
  return true;
}

const REPLACED_CLIPS = { jump: "jump17", walk_v15: "walk", jump17_v17: "jump17" };

/** A newer clip with the same job wins, including when a caller names the old clip. */
export function currentClip(manifest, name) {
  const next = REPLACED_CLIPS[name];
  if (next && manifest && manifest.animations && manifest.animations[next]) return next;
  return name;
}

/** Which manifest clip plays for this game state. Training clips exist for idle, attack and hurt only. */
export function clipFor(poseName, opts = {}) {
  const air = !!opts.air;
  const speed = Math.abs(Number(opts.speed) || 0);
  let name = "idle";
  if (poseName === "attack") name = "attack";
  else if (poseName === "skill") name = "skill";
  else if (poseName === "hit" || poseName === "hurt") name = "hurt";
  else if (poseName === "down" || poseName === "death") name = "death";
  else if (air) name = "jump";
  else if (speed > 25) name = "walk";
  if (opts.training && TRAINING_CLIPS[name]) return TRAINING_CLIPS[name];
  return name;
}

export function frameIndex(anim, timeMs) {
  const frames = anim && anim.frames;
  const n = frames ? frames.length : 0;
  if (!n) return 0;
  const ms = anim.frame_ms || (anim.duration_ms && anim.duration_ms / n) || 1000 / 30;
  const t = Math.max(0, Number(timeMs) || 0);
  if (anim.loop) return Math.floor(t / ms) % n;
  return Math.min(n - 1, Math.floor(t / ms));
}

function hexOf(rgb) {
  const n = (c) => Math.max(0, Math.min(255, Math.round(c)));
  return "#" + [n(rgb[0]), n(rgb[1]), n(rgb[2])].map((v) => v.toString(16).padStart(2, "0")).join("");
}
function rgbOf(hex) {
  const n = parseInt(String(hex).slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const HEX6 = /^#[0-9a-fA-F]{6}$/;

/** Old saves keep hair, skin, eyes and outfitColor. outfitColor tints primary until a channel is chosen. Hairstyle is ignored. */
export function colorsFor(look, defaults) {
  const d = defaults || {};
  const hex = (value, fallback) => (typeof value === "string" && HEX6.test(value) ? value.toLowerCase() : fallback);
  const base = {
    primary: hexOf(d.primary || [128, 128, 128]),
    secondary: hexOf(d.secondary || [128, 128, 128]),
    accent: hexOf(d.accent || [180, 140, 60]),
    hair: hexOf(d.hair || [90, 50, 30]),
    skin: hexOf(d.skin || [245, 200, 160]),
    eye: hexOf(d.eye || [40, 40, 40]),
  };
  const L = look || {};
  return {
    primary: hex(L.outfitPrimary, hex(L.outfitColor, base.primary)),
    secondary: hex(L.outfitSecondary, base.secondary),
    accent: hex(L.outfitAccent, base.accent),
    hair: hex(L.hair, base.hair),
    skin: hex(L.skin, base.skin),
    eye: hex(L.eyes, base.eye),
  };
}

export function framesReady(cls) {
  const id = classIdOf(cls);
  return !!(id && packs[id] && packs[id].status === "ready");
}

export function framesStatus(cls) {
  const id = classIdOf(cls);
  if (!id) return "missing";
  return (packs[id] && packs[id].status) || "missing";
}

export function frameDefaults(cls) {
  const id = classIdOf(cls);
  const pack = id && packs[id];
  if (!pack || !pack.manifest) return null;
  const d = pack.manifest.customization.defaults;
  return colorsFor({}, d);
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(url));
    img.src = url;
  });
}

export function preload(cls) {
  const id = classIdOf(cls);
  if (!id) return Promise.resolve(false);
  if (packs[id] && (packs[id].status === "ready" || packs[id].status === "loading")) return packs[id].promise;
  if (typeof document === "undefined") return Promise.resolve(false);
  const pack = { status: "loading", promise: null };
  packs[id] = pack;
  const root = `/heroes/${id}`;
  const packFile = (file) => assetUrl(`${root}/${file}`);
  pack.promise = fetch(packFile("manifest.json"))
    .then((res) => { if (!res.ok) throw new Error("manifest"); return res.json(); })
    .then(async (manifest) => {
      const [body, mask, mask2, hair] = await Promise.all([
        loadImage(packFile("body.webp")),
        loadImage(packFile("mask.webp")),
        loadImage(packFile("mask2.webp")),
        loadImage(packFile("hair.webp")),
      ]);
      pack.manifest = manifest;
      pack.body = body;
      pack.mask = mask;
      pack.mask2 = mask2;
      pack.hair = hair;
      pack.status = "ready";
      return true;
    })
    .catch(() => { pack.status = "failed"; return false; });
  return pack.promise;
}

function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0, s = 0;
  const d = max - min;
  if (d > 1e-5) {
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h /= 6;
  }
  return [h, s, l];
}
function hslToRgb(h, s, l) {
  let r, g, b;
  if (s <= 0) r = g = b = l;
  else {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    const hue = (t) => {
      t = (t % 1 + 1) % 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    r = hue(h + 1 / 3); g = hue(h); b = hue(h - 1 / 3);
  }
  return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
}
function channelShift(targetHex, defaultHex) {
  const t = rgbToHsl(...rgbOf(targetHex));
  const d = rgbToHsl(...rgbOf(defaultHex));
  const scale = t[1] / Math.max(0.12, d[1]);
  return { h: t[0], scale };
}


/**
 * Mage walk_s1..s4 and jump_* drawings: the hair layer also holds a copy of the face, and mask2
 * marks the face under it as hair (R) instead of skin (G). The whole hair layer is tinted with the
 * hair color, so with purple hair the walking mage's face turned purple/blue. Fix at tint time:
 * tint the face pixels underneath with the skin color, and drop the hair layer's copy of the face
 * (its skin pixels and the dark eyes/mouth inside the face) so the real face shows through.
 * Other drawings keep the hair layer as painted, since there it only covers hair.
 */
const MAGE_FACE_IN_HAIR = /^(walk_s[1-4]|jump_(crouch|rise|apex|fall|land))$/;

function isSkinPixel(src, i) {
  const r = src[i], g = src[i + 1], b = src[i + 2];
  return src[i + 3] > 128 && r > 190 && g > 140 && b > 80 && r > g + 12 && g > b + 15;
}

function restoreMageFace(pack, w, h, src, hairSrc, data, hd, shifts, apply) {
  const keys = pack.manifest.keys || {};
  for (const [name, key] of Object.entries(keys)) {
    if (!MAGE_FACE_IN_HAIR.test(name) || !key.rect) continue;
    const [rx, ry, rw, rh] = key.rect;
    const x0 = Math.max(0, rx), y0 = Math.max(0, ry);
    const x1 = Math.min(w, rx + rw), y1 = Math.min(h, ry + rh);
    const idx = (x, y) => (y * w + x) * 4;
    const covered = (x, y) => hairSrc[idx(x, y) + 3] >= 32;
    // Face = body skin pixels hidden under the hair layer.
    const face = new Set();
    for (let y = y0; y < y1; y += 1) for (let x = x0; x < x1; x += 1) {
      const i = idx(x, y);
      if (covered(x, y) && isSkinPixel(src, i)) face.add(y * w + x);
    }
    for (const p of face) {
      const i = p * 4;
      const rgb = apply(src[i], src[i + 1], src[i + 2], shifts[4]);
      data[i] = rgb[0]; data[i + 1] = rgb[1]; data[i + 2] = rgb[2];
      hd[i + 3] = 0;
    }
    // Eyes, mouth and outline inside the face: dark hair-layer pixels within 2 px of the face.
    for (let y = y0; y < y1; y += 1) for (let x = x0; x < x1; x += 1) {
      const p = y * w + x, i = p * 4;
      if (face.has(p) || !covered(x, y)) continue;
      if (hairSrc[i] + hairSrc[i + 1] + hairSrc[i + 2] >= 300) continue;
      let near = false;
      for (let dy = -2; dy <= 2 && !near; dy += 1) for (let dx = -2; dx <= 2; dx += 1) {
        if (face.has((y + dy) * w + (x + dx))) { near = true; break; }
      }
      if (near) hd[i + 3] = 0;
    }
  }
}

function paintAtlas(pack, colors) {
  const w = pack.body.naturalWidth || pack.body.width;
  const h = pack.body.naturalHeight || pack.body.height;
  const body = document.createElement("canvas");
  body.width = w; body.height = h;
  const hair = document.createElement("canvas");
  hair.width = w; hair.height = h;
  const bg = body.getContext("2d", { willReadFrequently: true });
  const hg = hair.getContext("2d", { willReadFrequently: true });
  bg.drawImage(pack.body, 0, 0);
  const scratch = document.createElement("canvas");
  scratch.width = w; scratch.height = h;
  const sg = scratch.getContext("2d", { willReadFrequently: true });
  const read = (img) => { sg.clearRect(0, 0, w, h); sg.drawImage(img, 0, 0); return sg.getImageData(0, 0, w, h).data; };
  const pix = bg.getImageData(0, 0, w, h);
  const data = pix.data;
  const srcBody = new Uint8ClampedArray(data);
  const mask = read(pack.mask);
  const mask2 = read(pack.mask2);
  const hairPx = read(pack.hair);
  const defs = pack.manifest.customization.defaults;
  const shifts = [
    channelShift(colors.primary, hexOf(defs.primary)),
    channelShift(colors.secondary, hexOf(defs.secondary)),
    channelShift(colors.accent, hexOf(defs.accent)),
    channelShift(colors.hair, hexOf(defs.hair)),
    channelShift(colors.skin, hexOf(defs.skin)),
    channelShift(colors.eye, hexOf(defs.eye)),
  ];
  const apply = (r, g, b, shift) => {
    const hsl = rgbToHsl(r, g, b);
    const s = Math.max(0, Math.min(1, hsl[1] * shift.scale));
    const rgb = hslToRgb(shift.h, s, hsl[2]);
    return rgb;
  };
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 8) continue;
    const weights = [mask[i], mask[i + 1], mask[i + 2], mask2[i], mask2[i + 1], mask2[i + 2]];
    let best = 16, bi = -1;
    for (let k = 0; k < 6; k += 1) if (weights[k] > best) { best = weights[k]; bi = k; }
    if (bi < 0) continue;
    const rgb = apply(data[i], data[i + 1], data[i + 2], shifts[bi]);
    data[i] = rgb[0]; data[i + 1] = rgb[1]; data[i + 2] = rgb[2];
  }
  const fixMageFace = pack.manifest.character === "mage";
  if (!fixMageFace) bg.putImageData(pix, 0, 0);
  const hairImg = hg.getImageData(0, 0, w, h);
  const hd = hairImg.data;
  const hairShift = shifts[3];
  for (let i = 0; i < hd.length; i += 4) {
    const a = hairPx[i + 3];
    if (a < 8) continue;
    const rgb = apply(hairPx[i], hairPx[i + 1], hairPx[i + 2], hairShift);
    hd[i] = rgb[0]; hd[i + 1] = rgb[1]; hd[i + 2] = rgb[2]; hd[i + 3] = a;
  }
  if (fixMageFace) {
    restoreMageFace(pack, w, h, srcBody, hairPx, data, hd, shifts, apply);
    bg.putImageData(pix, 0, 0);
  }
  hg.putImageData(hairImg, 0, 0);
  return { body, hair };
}

function tinted(pack, colors) {
  const id = (pack.layeredBody ? "body:" : "") + pack.manifest.character;
  const key = [id, colors.primary, colors.secondary, colors.accent, colors.hair, colors.skin, colors.eye].join("|");
  if (tintCache.has(key)) return tintCache.get(key);
  const made = paintAtlas(pack, colors);
  tintCache.set(key, made);
  if (tintCache.size > TINT_MAX) tintCache.delete(tintCache.keys().next().value);
  return made;
}

function drawKey(ctx, atlas, key, frame, foot, scale, keepStride = false) {
  if (!key) return;
  let [a, b, tx, c, d, ty] = frame.affine || [1, 0, 0, 0, 1, 0];
  // Under an outer horizontal flip the manifest's stride shift (tx) would be flipped too and the feet would glide. keepStride
  // pre-negates it so the shift still runs the way the ground moves on screen.
  if (keepStride) { b = -b; c = -c; tx = -tx; }
  const [rx, ry, rw, rh] = key.rect;
  const [trimX, trimY] = key.trim;
  const destW = rw / scale, destH = rh / scale;
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  // tx/ty are absolute canvas px. Fold them about the foot so squash and rotate stay planted.
  ctx.translate((a * foot[0] + b * foot[1] + tx - foot[0]) * PX, (c * foot[0] + d * foot[1] + ty - foot[1]) * PX);
  ctx.transform(a, c, b, d, 0, 0);
  ctx.scale(PX, PX);
  ctx.translate(-foot[0], -foot[1]);
  ctx.drawImage(atlas, rx, ry, rw, rh, trimX, trimY, destW, destH);
  ctx.restore();
}

/**
 * The mage walk drawings are mirrored about the foot anchor (see artMirror). The manifest's walk clip also carries a per-slot
 * stride shift (affine tx) that keeps the planted boot fixed on the ground. That shift is authored in screen space, so it must
 * NOT be flipped with the drawing: flipped, it drags the planted boot along with the hero (skating), and every drawing sits at
 * a different spot (boots jump 4-12 px at key changes). These per-key nudges (canvas px, applied after the flip) put the planted boot of
 * each mirrored drawing back where the stride shift expects it (boot world x within about 0.5 px across s4/s1/s2/s3) and
 * centre the walk on the hero. Measured at 100 and 188 px/s.
 */
export const MAGE_WALK_NUDGE = { walk_s1: -21.3, walk_s2: 27.0, walk_s3: 5.7, walk_s4: 39.4 };

/** Canvas px nudge for a mirrored mage walk drawing, or null when the frame is not part of the mage walk clip (jump frames that reuse walk_s1 stay fully mirrored). */
export function walkMirrorNudge(id, clip, key) {
  if (id !== "mage" || (clip !== "walk" && clip !== "walk_v15")) return null;
  const n = MAGE_WALK_NUDGE[String(key || "")];
  return Number.isFinite(n) ? n : null;
}

/** -1 when a painted drawing faces left although its clip is meant to face right, else 1. Only the mage walk drawings. */
export function artMirror(id, key) {
  return id === "mage" && /^walk_s\d/.test(String(key || "")) ? -1 : 1;
}

/**
 * Draw-time size for a clip's drawings. The warrior walk drawings (walk_s1..s4) are painted
 * about 9% shorter (head to feet) than the warrior idle, so the warrior shrank when he turned
 * to walk. 1.10 brings the tallest walk pose back to the idle head height. Feet stay planted
 * because the frame origin is the feet.
 */
export function artScale(id, clip, key) {
  return id === "warrior" && clip === "walk" && /^walk_s\d/.test(String(key || "")) ? 1.10 : 1;
}

/**
 * Standing-pose drop, in the hero's draw units (the render scales them by 0.9 * 1.8).
 * In every class's idle drawings one boot is planted on the ground line and the back boot is drawn
 * about 4 canvas px higher, which reads as floating. Lakai chose to nudge the standing pose down a
 * little even if the planted boot sinks slightly: first 2 canvas px, then "almost, do it once more",
 * so now 4 canvas px (2 CSS px at the 2x stage), the full raised-boot gap. Applied as a plain translate before the frame is drawn, so the idle bob (folded about
 * the feet) is unchanged. Walk, attack and jump clips are untouched.
 */
// 4 canvas px -> CSS px (/2) -> draw units (/ hero scale 0.9 * 1.8).
export const IDLE_FOOT_DROP = 4 / 2 / (0.9 * 1.8);

export function idleFootDrop(clip) {
  return clip === "idle" || clip === "training/idle" ? IDLE_FOOT_DROP : 0;
}

export function paintFrames(ctx, look, pose) {
  const P = pose || {};
  const id = classIdOf(P.cls);
  if (!id) return false;
  let pack = packs[id];
  let layered = null;
  if (P.bodyLayers === true) {
    // Permanent body: draw the weaponless body pack for bodyId, then the class weapon layer on its hand anchor.
    // Until those packs exist (or if one fails to load) fall back to today's class pack, so the hero looks as now.
    const bodyId = cleanBodyId(P.bodyId) || id;
    const bp = bodyPacks[bodyId];
    if (bp && bp.status === "ready") {
      pack = bp;
      layered = { bodyId, weaponClassId: cleanBodyId(P.weaponClassId) || id };
    } else if (!bp || (bp.status !== "loading" && bp.status !== "failed")) {
      preloadBodyPack(bodyId);
    }
  }
  if (!pack || pack.status !== "ready") {
    if (!pack || pack.status === "failed") preload(id);
    else if (pack.status !== "loading") preload(id);
    return false;
  }
  try {
    const training = usesTraining(P.weapon);
    let name = clipFor(P.poseName, { training, air: P.air, speed: P.speed });
    if (typeof P.clip === "string" && pack.manifest.animations[P.clip]) name = P.clip;
    name = currentClip(pack.manifest, name);
    const anim = pack.manifest.animations[name] || pack.manifest.animations.idle;
    if (!anim) return false;
    const asked = typeof P.clip === "string" ? P.clip : "";
    const timed = Number.isFinite(P.frameT) && asked && currentClip(pack.manifest, asked) === name
      ? P.frameT
      : anim.loop ? (Number(P.t) || 0) * 1000 : (Number(P.age) || 0);
    const frame = anim.frames[frameIndex(anim, timed)];
    const key = pack.manifest.keys[frame.key];
    if (!key) return false;
    const colors = colorsFor(look, pack.manifest.customization.defaults);
    const sheets = tinted(pack, colors);
    const foot = pack.manifest.foot_anchor;
    const scale = pack.manifest.scale || 0.5;
    // The mage walk drawings (walk_s1..s4) are painted facing left, unlike every other clip and class.
    // Mirror them about the feet so the mage faces the way it walks. Jump frames that reuse walk_s* count too.
    const mirror = artMirror(id, frame.key);
    const grow = artScale(id, name, frame.key);
    const nudge = mirror < 0 ? walkMirrorNudge(id, name, frame.key) : null;
    const scaled = mirror < 0 || grow !== 1;
    const drop = idleFootDrop(name);
    if (drop) { ctx.save(); ctx.translate(0, drop); }
    if (scaled) { ctx.save(); if (nudge !== null) ctx.translate(nudge * PX, 0); ctx.scale(mirror * grow, grow); }
    if (layered) {
      // TODO(effs): hand anchors are read in the key's canvas px; map them through the same affine / mirror /
      // scale drawKey applies before handing them to the weapon layer.
      const anchor = handAnchorFor(pack.manifest, frame.key, name);
      const behind = !!(anchor && ((anchor.front && anchor.front.behind) || (!anchor.front && anchor.back && anchor.back.behind)));
      const weaponSpec = { ...layered, anchor, key: frame.key, clip: name, weapon: P.weapon };
      if (behind) drawWeaponLayer(ctx, weaponSpec);
      drawKey(ctx, sheets.body, key, frame, foot, scale, nudge !== null);
      drawKey(ctx, sheets.hair, key, frame, foot, scale, nudge !== null);
      if (!behind) drawWeaponLayer(ctx, weaponSpec);
    } else {
      drawKey(ctx, sheets.body, key, frame, foot, scale, nudge !== null);
      drawKey(ctx, sheets.hair, key, frame, foot, scale, nudge !== null);
    }
    if (scaled) ctx.restore();
    if (drop) ctx.restore();
    return true;
  } catch {
    return false;
  }
}
