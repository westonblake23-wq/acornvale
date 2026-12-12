// Painted platforms and plants. Collision stays on the server slabs; this only draws.

import { assetUrl } from "./asset-url.js";

const ZONE_ART = {
  clover: "clover",
  orchard: "orchard",
  hollow: "hollow",
  glass: "glass",
  spire: "spire",
  guild: "guild",
  house: "guild",
};

const PIECE_H = 56;
const SURFACE = 10;
const CAP_U = 28;
const TAU = Math.PI * 2;

const kits = new Map();

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function hash32(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Shelf tiling in authoring pixels. sx stays near 1 so a run fills the width. */
export function midRun(widthUnits) {
  const widthPx = widthUnits * 2;
  const cap = 56;
  const Lm = widthPx - 2 * cap;
  if (Lm < 64) return null;
  const Lq = Math.max(64, Math.round(Lm / 64) * 64);
  const sx = Lm / Lq;
  const q = Lq % 256;
  return {
    Lm,
    Lq,
    sx,
    q,
    nfull: Math.floor(Lq / 256),
    capName: q === 0 ? "right_cap" : `right_cap_p${q}`,
  };
}

export function plantCount(density, widthUnits) {
  return Math.max(0, Math.round(density * (widthUnits - 35) / 100));
}

export function isGround(platform, map) {
  return platform.x <= 1 && platform.w >= (map?.w || platform.w) - 8;
}

function rollSize(rng, layer) {
  const roll = rng();
  if (layer === "front") {
    if (roll < 0.55) return "s";
    if (roll < 0.95) return "m";
    return "l";
  }
  if (roll < 0.35) return "s";
  if (roll < 0.8) return "m";
  return "l";
}

export function layoutPlants(kinds, platform, seedKey, ground) {
  const rng = mulberry32(hash32(`${seedKey}:${platform.x}:${platform.y}:${platform.w}`));
  const inset = 28;
  const span = platform.w - inset * 2;
  const plants = [];
  if (span < 8) return plants;
  for (const kind of kinds || []) {
    const hanging = kind.anchor_type === "top";
    if (hanging && ground) continue;
    const count = plantCount(kind.density_per_100u, platform.w);
    for (let n = 0; n < count; n += 1) {
      const size = rollSize(rng, kind.layer === "front" ? "front" : "back");
      const spec = kind.sizes?.[size];
      if (!spec) continue;
      plants.push({
        kind: kind.kind,
        size,
        file: spec.file,
        w: spec.w_px / 2,
        h: spec.h_px / 2,
        ax: spec.anchor_px[0] / 2,
        ay: spec.anchor_px[1] / 2,
        srcW: spec.w_px,
        srcH: spec.h_px,
        layer: hanging ? "under" : (kind.layer === "front" ? "front" : "back"),
        hanging,
        x: platform.x + inset + rng() * span,
        amp: kind.sway_amp_u || 0,
        hz: kind.sway_speed_hz || 0,
        flutter: !!kind.flutter_only,
        glow: !!kind.glow,
        sparkle: !!kind.sparkle,
        ph: rng() * TAU,
        flutterSign: rng() < 0.5 ? -1 : 1,
        sparkU: rng(),
        n: plants.length,
      });
    }
  }
  return plants;
}

function windAt(t, xUnits, hz, ph) {
  const x = xUnits * 2;
  const gust = Math.max(0, Math.sin(TAU * t / 3.6 - x * 0.006)) ** 3;
  const base = 0.65 * Math.sin(TAU * hz * 0.55 * t + ph) + 0.25 * Math.sin(TAU * hz * 1.3 * t + ph * 1.7);
  return { wind: base * (0.7 + 0.5 * gust) + 1.2 * gust, gust };
}

function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawFlat(ctx, map, zone) {
  for (const ladder of map.ladders || []) {
    ctx.strokeStyle = "#8a5a3a";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(ladder.x + 2, ladder.y);
    ctx.lineTo(ladder.x + 2, ladder.y + ladder.h);
    ctx.moveTo(ladder.x + ladder.w - 2, ladder.y);
    ctx.lineTo(ladder.x + ladder.w - 2, ladder.y + ladder.h);
    ctx.stroke();
    ctx.strokeStyle = "#f2d2a8";
    for (let y = ladder.y + 8; y < ladder.y + ladder.h; y += 10) {
      ctx.beginPath();
      ctx.moveTo(ladder.x + 2, y);
      ctx.lineTo(ladder.x + ladder.w - 2, y);
      ctx.stroke();
    }
  }
  for (const platform of map.platforms || []) {
    roundRect(ctx, platform.x, platform.y, platform.w, 22, 8);
    ctx.fillStyle = zone?.ground || "#3d9a45";
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = "#241824";
    ctx.lineJoin = "round";
    ctx.stroke();
    ctx.fillStyle = zone?.accent || "#d8ef9a";
    roundRect(ctx, platform.x, platform.y, platform.w, 8, 6);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,.45)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(platform.x + 8, platform.y + 4);
    ctx.lineTo(platform.x + platform.w - 10, platform.y + 4);
    ctx.stroke();
  }
}

function loadImage(url) {
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img.naturalWidth > 0 ? img : null);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function loadKit(kit) {
  const art = kit.art;
  fetch(assetUrl(`/platforms/${art}/manifest.json`))
    .then((res) => (res.ok ? res.json() : Promise.reject(new Error("manifest"))))
    .then(async (manifest) => {
      kit.manifest = manifest;
      const jobs = [];
      for (const [name, piece] of Object.entries(manifest.pieces || {})) {
        jobs.push(loadImage(assetUrl(`/platforms/${art}/${piece.file}`)).then((img) => {
          if (!img) kit.broken = true;
          else kit.images[name] = img;
        }));
      }
      for (const kind of manifest.foliage?.kinds || []) {
        for (const size of Object.values(kind.sizes || {})) {
          jobs.push(loadImage(assetUrl(`/platforms/${art}/${size.file}`)).then((img) => {
            if (img) kit.images[size.file] = img;
          }));
        }
      }
      await Promise.all(jobs);
      kit.status = kit.broken ? "failed" : "ready";
    })
    .catch(() => {
      kit.status = "failed";
    });
}

export function platformArtState(zoneId) {
  const art = ZONE_ART[zoneId];
  if (!art) return "none";
  return kits.get(art)?.status || "idle";
}

function kitFor(zoneId) {
  const art = ZONE_ART[zoneId];
  if (!art || typeof Image !== "function") return null;
  let kit = kits.get(art);
  if (!kit) {
    kit = { art, status: "loading", broken: false, images: {}, manifest: null, bakes: new Map(), plants: new Map() };
    kits.set(art, kit);
    loadKit(kit);
  }
  return kit;
}

function pickDifferent(rng, prev, names) {
  let index = Math.floor(rng() * names.length);
  if (names.length > 1 && index === prev) index = (index + 1) % names.length;
  return index;
}

function bakePlatform(kit, platform, ground, key) {
  const cached = kit.bakes.get(key);
  if (cached) return cached;
  if (typeof document === "undefined") return null;
  const images = kit.images;
  const widthPx = Math.max(1, Math.round(platform.w * 2));
  const canvas = document.createElement("canvas");
  canvas.width = widthPx;
  canvas.height = 112;
  const g = canvas.getContext("2d");
  if (!g) return null;
  g.imageSmoothingEnabled = true;
  const rng = mulberry32(hash32(`bake:${key}`));
  if (ground) {
    const tiles = ["ground", "ground_b", "ground_c"].filter((name) => images[name]);
    if (!tiles.length || !images.ground_base) return null;
    let x = 0;
    let prev = -1;
    while (x < widthPx - 0.5) {
      const left = widthPx - x;
      if (left >= 256) {
        prev = pickDifferent(rng, prev, tiles);
        g.drawImage(images[tiles[prev]], x, 0, 256, 112);
        x += 256;
      } else {
        g.drawImage(images.ground_base, 0, 0, left, 112, x, 0, left, 112);
        break;
      }
    }
  } else {
    const run = midRun(platform.w);
    if (!run || !images.left_cap || !images[run.capName] || !images.mid || !images.mid_base) return null;
    const mids = ["mid", "mid_b", "mid_c"].filter((name) => images[name]);
    g.drawImage(images.left_cap, 0, 0, 56, 112);
    let x = 56;
    let prev = -1;
    for (let i = 0; i < run.nfull; i += 1) {
      prev = pickDifferent(rng, prev, mids);
      const tileW = 256 * run.sx;
      g.drawImage(images[mids[prev]], x, 0, tileW, 112);
      x += tileW;
    }
    if (run.q) {
      const tileW = run.q * run.sx;
      g.drawImage(images.mid_base, 0, 0, run.q, 112, x, 0, tileW, 112);
      x += tileW;
    }
    const capX = widthPx - 56;
    if (x < capX - 0.5) g.drawImage(images.mid_base, 0, 0, 16, 112, x - 1, 0, capX - x + 1, 112);
    g.drawImage(images[run.capName], capX, 0, 56, 112);
  }
  kit.bakes.set(key, canvas);
  return canvas;
}

function plantsFor(kit, platform, ground, key) {
  const cached = kit.plants.get(key);
  if (cached) return cached;
  const list = layoutPlants(kit.manifest?.foliage?.kinds || [], platform, key, ground);
  kit.plants.set(key, list);
  return list;
}

function drawSprite(ctx, img, plant, left, top, frozen, t) {
  const dw = plant.w;
  const dh = plant.h;
  if (frozen || plant.amp <= 0 || plant.flutter) {
    ctx.drawImage(img, left, top, dw, dh);
    return;
  }
  const strips = 7;
  const slice = plant.srcH / strips;
  for (let i = 0; i < strips; i += 1) {
    const sy = i * slice;
    const mid = sy + slice * 0.5;
    let k;
    if (plant.hanging) {
      const denom = plant.srcH - plant.ay * 2;
      k = denom <= 1 ? 1 : clamp((mid - plant.ay * 2) / denom, 0, 1) ** 1.3;
    } else {
      const anchor = plant.ay * 2;
      k = anchor <= 1 ? 0 : clamp((anchor - mid) / anchor, 0, 1) ** 1.5;
    }
    const { wind } = windAt(t, plant.x, plant.hz, plant.ph);
    const shift = plant.amp * k * wind;
    ctx.drawImage(img, 0, sy, plant.srcW, slice + 0.75, left + shift, top + (dh / strips) * i, dw, dh / strips + 0.4);
  }
}

function drawPlant(ctx, kit, plant, platform, now, still) {
  const img = kit.images[plant.file];
  if (!img) return;
  const t = now / 1000;
  const anchorY = plant.hanging ? platform.y + 18 : platform.y + 1.5;
  let flutter = 0;
  if (!still && plant.flutter) {
    const { gust } = windAt(t, plant.x, 0.8, plant.ph);
    if (gust > 0.6) flutter = plant.flutterSign * 0.5;
  }
  const left = plant.x - plant.ax + flutter;
  const top = anchorY - plant.ay;
  const glow = !still && plant.glow;
  if (glow) {
    ctx.save();
    const pulse = 1 + 0.1 * Math.sin(TAU * 0.8 * t + plant.ph);
    ctx.filter = `brightness(${pulse})`;
    drawSprite(ctx, img, plant, left, top, still, t);
    ctx.restore();
  } else {
    drawSprite(ctx, img, plant, left, top, still, t);
  }
  if (!still && plant.sparkle) {
    const alpha = Math.max(0, Math.sin(TAU * 0.7 * t + plant.ph)) ** 6;
    if (alpha > 0.04) {
      const sx = left + plant.w * (0.25 + plant.sparkU * 0.5);
      const sy = top + plant.h * 0.18;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = "#fff";
      ctx.translate(sx, sy);
      ctx.beginPath();
      ctx.moveTo(0, -1.6);
      ctx.lineTo(0.45, -0.45);
      ctx.lineTo(1.6, 0);
      ctx.lineTo(0.45, 0.45);
      ctx.lineTo(0, 1.6);
      ctx.lineTo(-0.45, 0.45);
      ctx.lineTo(-1.6, 0);
      ctx.lineTo(-0.45, -0.45);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }
}

function drawLadders(ctx, map, kit, viewX, viewW) {
  const img = kit.images.ladder;
  if (!img) return false;
  for (const ladder of map.ladders || []) {
    if (ladder.x > viewX + viewW + 24 || ladder.x + 20 < viewX - 24) continue;
    const x = ladder.x + ladder.w / 2 - 10;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, ladder.y - 2, 20, ladder.h + 2);
    ctx.clip();
    for (let y = ladder.y - 2; y < ladder.y + ladder.h; y += 20) {
      ctx.drawImage(img, x, y, 20, 20);
    }
    ctx.restore();
  }
  return true;
}

/**
 * layer "world" is ladders, slabs, hanging plants, and back plants.
 * layer "front" is the short plants drawn after the heroes.
 */
export function drawPlatformLayer(ctx, map, zone, now, opts = {}) {
  const layer = opts.layer || "world";
  const kit = kitFor(zone?.id);
  if (!kit || kit.status !== "ready") {
    if (layer === "world") drawFlat(ctx, map, zone);
    return;
  }
  const viewX = opts.viewX || 0;
  const viewW = opts.viewW || 480;
  const still = !!(opts.low || opts.reduce);
  const half = !!opts.low;
  if (layer === "world") {
    const bakes = [];
    let ready = !!kit.images.ladder || !(map.ladders || []).length;
    for (let index = 0; ready && index < (map.platforms || []).length; index += 1) {
      const platform = map.platforms[index];
      const ground = isGround(platform, map);
      const key = `${kit.art}:${index}:${platform.x}:${platform.y}:${platform.w}`;
      const bake = bakePlatform(kit, platform, ground, key);
      if (!bake) ready = false;
      else bakes.push({ platform, bake });
    }
    if (!ready) {
      drawFlat(ctx, map, zone);
      return;
    }
    drawLadders(ctx, map, kit, viewX, viewW);
    for (const item of bakes) {
      ctx.drawImage(item.bake, item.platform.x, item.platform.y - SURFACE, item.platform.w, PIECE_H);
    }
  }
  for (let index = 0; index < (map.platforms || []).length; index += 1) {
    const platform = map.platforms[index];
    if (platform.x > viewX + viewW + 40 || platform.x + platform.w < viewX - 40) continue;
    const ground = isGround(platform, map);
    const key = `${kit.art}:${index}:${platform.x}:${platform.y}:${platform.w}`;
    const plants = plantsFor(kit, platform, ground, key);
    for (const plant of plants) {
      if (half && plant.n % 2 === 1) continue;
      if (plant.x < viewX - 36 || plant.x > viewX + viewW + 36) continue;
      if (layer === "front" ? plant.layer !== "front" : plant.layer === "front") continue;
      drawPlant(ctx, kit, plant, platform, now, still);
    }
  }
}
