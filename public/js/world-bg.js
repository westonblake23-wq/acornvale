/*
 * Acornvale anime world backgrounds (world-bg.js)
 * Painted, layered backdrops for every world, drawn on the same 2D canvas as the game.
 *
 *   import * as WorldBG from "./world-bg.js";
 *   WorldBG.drawBack(ctx, zone, map, view, shot, drop, now, opts);   // replaces drawSky + drawScenery
 *   WorldBG.drawFront(ctx, zone, view, shot, now, opts);              // replaces petals()
 *
 * Layout-agnostic: every layer is a seamless tile that repeats forever horizontally, and is anchored
 * to the world's ground line (read from map.platforms / map.groundY at runtime). No platform
 * positions are baked in, so wider worlds or moved platforms need no changes here.
 *
 * Cost: each world's layers are painted once into offscreen canvases (spread over a few frames),
 * then each frame is ~6-10 drawImage calls plus a handful of particles. Only one world is cached.
 */

const TILE = 1280; // CSS px; every layer repeats with this period
const TAU = Math.PI * 2;

// ---------------------------------------------------------------- utils
function rng(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}
function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function hex(c) {
  const v = c.replace("#", "");
  const n = parseInt(v.length === 3 ? v.split("").map((x) => x + x).join("") : v, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function mix(a, b, t) {
  const A = hex(a), B = hex(b);
  const r = A.map((v, i) => Math.round(v + (B[i] - v) * Math.max(0, Math.min(1, t))));
  return `#${r.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}
function rgba(c, a) { const [r, g, b] = hex(c); return `rgba(${r},${g},${b},${a})`; }
function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

/** Periodic 1-D noise: sum of sines with integer frequencies over TILE, so it tiles seamlessly. */
function pnoise(seed, freqs, falloff = 0.85) {
  const r = rng(seed);
  const terms = freqs.map((f) => ({ f, a: Math.pow(f, -falloff) * (0.6 + r() * 0.8), p: r() * TAU }));
  const norm = terms.reduce((s, t) => s + t.a, 0);
  return (x) => terms.reduce((s, t) => s + t.a * Math.sin((TAU * t.f * x) / TILE + t.p), 0) / norm;
}

/** Call fn at x and at its wrapped copies so shapes crossing the tile edge stay seamless. */
let curR = rng(1); // the active layer's rng, set by buildStep. Never Math.random: a rebuild must not re-roll.
function rep(x, half, fn) {
  // Callbacks that take a second arg get the same private rng for every copy,
  // so randomized shapes are identical on both sides of the seam.
  const seed = fn.length >= 2 ? Math.floor(curR() * 4294967296) : 0;
  const call = (xx, r) => (fn.length >= 2 ? fn(xx, rng(seed)) : fn(xx));
  const m = half * 1.6 + 24;
  call(x);
  if (x - m < 0) call(x + TILE);
  if (x + m > TILE) call(x - TILE);
}

function makeCanvas(w, h, scale) {
  const c = typeof OffscreenCanvas !== "undefined" && !globalThis.document
    ? new OffscreenCanvas(Math.ceil(w * scale), Math.ceil(h * scale))
    : Object.assign(document.createElement("canvas"), { width: Math.ceil(w * scale), height: Math.ceil(h * scale) });
  const g = c.getContext("2d");
  g.setTransform(scale, 0, 0, scale, 0, 0);
  return { c, g, w, h };
}

// ---------------------------------------------------------------- painting primitives

/** Anime cumulus: flat lavender belly, bright sunlit crown, crisp puff edges. */
function cloud(g, x, y, w, h, pal, r) {
  const puffs = [];
  const n = Math.max(5, Math.round(w / (h * 0.42)));
  for (let i = 0; i < n; i += 1) {
    const u = i / (n - 1);
    const bump = Math.sin(u * Math.PI);
    const rad = h * (0.28 + bump * 0.42) * (0.75 + r() * 0.5);
    puffs.push({ x: x - w / 2 + u * w, y: y - bump * h * 0.45 - rad * 0.3 + r() * h * 0.1, r: rad });
  }
  for (let i = 0; i < Math.round(n / 2); i += 1) {
    const p = puffs[1 + Math.floor(r() * (n - 2))];
    puffs.push({ x: p.x + (r() - 0.5) * h * 0.6, y: p.y - p.r * (0.5 + r() * 0.4), r: p.r * (0.55 + r() * 0.3) });
  }
  const shape = () => {
    g.beginPath();
    for (const p of puffs) { g.moveTo(p.x + p.r, p.y); g.arc(p.x, p.y, p.r, 0, TAU); }
    g.rect(x - w / 2, y - h * 0.2, w, h * 0.2);
  };
  g.save();
  shape();
  g.clip();
  const top = y - h * 1.3;
  const grad = g.createLinearGradient(0, top, 0, y);
  grad.addColorStop(0, pal.light);
  grad.addColorStop(0.55, pal.base);
  grad.addColorStop(1, pal.shade);
  if (pal.rim) {
    g.fillStyle = pal.rim;
    g.fillRect(x - w, top - h, w * 2, h * 3);
    g.save(); g.translate(1.5, 2.2); shape(); g.restore();
    g.fillStyle = grad; g.fill();
  } else {
    g.fillStyle = grad;
    g.fillRect(x - w, top - h, w * 2, h * 3);
  }
  // inner puff shadows give the cauliflower volume
  g.fillStyle = rgba(pal.shade, 0.3);
  const meanY = puffs.reduce((a, p) => a + p.y, 0) / puffs.length;
  for (const p of puffs) {
    if (p.y > meanY - h * 0.1 && r() < 0.7) { g.beginPath(); g.arc(p.x + p.r * 0.2, p.y + p.r * 0.6, p.r * 0.75, 0, TAU); g.fill(); }
  }
  if (pal.rim) { g.translate(1.5, 2.2); shape(); g.clip(); g.translate(-1.5, -2.2); }
  // sunlit crowns on the upper puffs only
  g.fillStyle = rgba(pal.light, 0.9);
  for (const p of puffs) {
    if (p.y > meanY + h * 0.05) continue;
    g.beginPath();
    g.arc(p.x - p.r * pal.lx, p.y - p.r * 0.3, p.r * 0.66, 0, TAU);
    g.fill();
  }
  g.restore();
}

/** Column-painted mountain range with lit/shadow faces, snowcaps, rim light and atmospheric haze. */
function range(g, o) {
  const n1 = pnoise(o.seed, o.freqs || [2, 3, 5, 8, 13, 21], o.falloff ?? 0.9);
  const n2 = pnoise(o.seed + 7, [17, 29, 41, 53], 0.6);
  const peak = (x) => {
    let v = n1(x) * o.amp + n2(x) * o.amp * (o.rough ?? 0.12);
    if (o.cone) {
      for (const c of o.cone) {
        let d = Math.abs(x - c.x); d = Math.min(d, TILE - d);
        v += Math.max(0, 1 - d / c.w) ** 1.6 * c.h;
      }
    }
    return o.base - o.amp * 0.3 - v;
  };
  const ys = new Float32Array(TILE + 4);
  for (let x = -2; x < TILE + 2; x += 1) ys[x + 2] = peak((x + TILE) % TILE);
  const bottom = o.bottom;
  for (let x = 0; x < TILE; x += 1) {
    const y = ys[x + 2];
    const slope = (ys[x + 4] - ys[x]) / 4 + n2(x * 3.1) * 0.35;
    const lit = clamp(-slope * 1.6, 0, 1);
    const dark = clamp(slope * 1.6, 0, 1);
    let col = mix(o.mid, o.lit, lit);
    col = mix(col, o.shadow, dark);
    const grad = g.createLinearGradient(0, y, 0, bottom);
    grad.addColorStop(0, col);
    grad.addColorStop(1, o.foot || col);
    g.fillStyle = grad;
    g.fillRect(x, y, 1.15, bottom - y);
    if (o.snow) {
      const line = o.snow + n2(x * 2.3) * 14 + Math.abs(n1(x * 5)) * 10;
      if (y < line) {
        g.fillStyle = mix(o.snowMid || "#eef4ff", lit > dark ? (o.snowLit || "#ffffff") : (o.snowShadow || "#b9c8ea"), Math.max(lit, dark));
        g.fillRect(x, y, 1.15, line - y);
      }
    }
    if (o.rim && lit > 0.15) {
      g.fillStyle = rgba(o.rim, 0.35 + lit * 0.5);
      g.fillRect(x, y, 1.15, 1.6);
    }
  }
  if (o.haze) {
    g.save();
    g.globalCompositeOperation = "source-atop";
    const top = o.base - o.amp * 1.4 - (o.cone ? Math.max(...o.cone.map((c) => c.h)) : 0);
    const hz = g.createLinearGradient(0, top, 0, bottom);
    hz.addColorStop(0, rgba(o.haze, o.hazeTop ?? 0.05));
    hz.addColorStop(1, rgba(o.haze, o.hazeBottom ?? 0.75));
    g.fillStyle = hz;
    g.fillRect(0, top - 50, TILE, bottom - top + 60);
    g.restore();
  }
  return ys;
}

/** Cel-shaded foliage clump: dark mass, mid tone up-left, light tone on top, scalloped edge. */
function clump(g, x, y, rad, pal, r, opts = {}) {
  const blobs = [];
  const n = opts.n || 7;
  for (let i = 0; i < n; i += 1) {
    const a = (i / n) * TAU + r() * 0.5;
    const d = rad * (0.35 + r() * 0.35);
    blobs.push({ x: x + Math.cos(a) * d * 1.25, y: y + Math.sin(a) * d * 0.75, r: rad * (0.42 + r() * 0.25) });
  }
  blobs.push({ x, y, r: rad * 0.7 });
  const fill = (color, dx, dy, k) => {
    g.fillStyle = color;
    g.beginPath();
    for (const b of blobs) { g.moveTo(b.x + dx + b.r * k, b.y + dy); g.arc(b.x + dx, b.y + dy, b.r * k, 0, TAU); }
    g.fill();
  };
  fill(pal.dark, 0, 0, 1);
  fill(pal.mid, -rad * 0.1, -rad * 0.12, 0.82);
  fill(pal.light, -rad * 0.22, -rad * 0.3, 0.5);
  if (pal.spark) {
    g.fillStyle = pal.spark;
    for (let i = 0; i < 3; i += 1) {
      const b = blobs[Math.floor(r() * blobs.length)];
      g.beginPath(); g.arc(b.x - b.r * 0.35, b.y - b.r * 0.45, b.r * 0.18, 0, TAU); g.fill();
    }
  }
  if (opts.line !== false) {
    g.strokeStyle = opts.ink || pal.line || mix(pal.dark, "#000000", 0.5);
    g.lineWidth = opts.inkW || Math.max(0.9, rad * 0.075); g.lineCap = "round";
    for (const b of blobs) { g.beginPath(); g.arc(b.x, b.y, b.r, Math.PI * 0.12, Math.PI * 0.88); g.stroke(); }
    // a few inner leaf-cluster ticks under the light mass
    g.strokeStyle = rgba(pal.line || mix(pal.dark, "#000000", 0.5), 0.55); g.lineWidth = Math.max(0.7, rad * 0.05);
    for (let i = 0; i < 3; i += 1) { const b = blobs[Math.floor(r() * blobs.length)]; g.beginPath(); g.arc(b.x + b.r * 0.1, b.y + b.r * 0.15, b.r * 0.55, Math.PI * 0.2, Math.PI * 0.8); g.stroke(); }
  }
}

function trunk(g, x, baseY, h, w, col, shade, r, branches = 3) {
  g.fillStyle = col;
  g.beginPath();
  g.moveTo(x - w * 0.7, baseY);
  g.quadraticCurveTo(x - w * 0.4, baseY - h * 0.5, x - w * 0.3, baseY - h);
  g.lineTo(x + w * 0.3, baseY - h);
  g.quadraticCurveTo(x + w * 0.5, baseY - h * 0.5, x + w * 0.8, baseY);
  g.closePath();
  g.fill();
  g.fillStyle = shade;
  g.fillRect(x + w * 0.05, baseY - h, w * 0.35, h);
  g.strokeStyle = col; g.lineCap = "round";
  for (let i = 0; i < branches; i += 1) {
    const side = i % 2 ? 1 : -1;
    const by = baseY - h * (0.55 + r() * 0.4);
    g.lineWidth = w * (0.35 + r() * 0.2);
    g.beginPath(); g.moveTo(x, by);
    g.quadraticCurveTo(x + side * h * 0.2, by - h * 0.1, x + side * h * (0.3 + r() * 0.2), by - h * (0.2 + r() * 0.2));
    g.stroke();
  }
}

/** Generic round tree / sakura / fruit tree with cel-shaded canopy. */
function tree(g, x, baseY, s, pal, r, extra) {
  const h = 70 * s;
  trunk(g, x, baseY, h, 9 * s, pal.trunk, pal.trunkShade, r);
  const crowns = [
    [0, -h - 8 * s, 34 * s], [-26 * s, -h + 6 * s, 26 * s], [26 * s, -h + 4 * s, 27 * s],
    [-12 * s, -h - 26 * s, 24 * s], [14 * s, -h - 22 * s, 24 * s],
  ];
  for (const [dx, dy, rad] of crowns) clump(g, x + dx, baseY + dy, rad, pal, r, { n: 6 });
  if (extra) extra(crowns.map(([dx, dy, rad]) => ({ x: x + dx, y: baseY + dy, r: rad })));
}

function pine(g, x, baseY, s, pal, snow) {
  const h = 90 * s;
  g.fillStyle = pal.trunk; g.fillRect(x - 3 * s, baseY - 14 * s, 6 * s, 14 * s);
  for (let i = 0; i < 4; i += 1) {
    const ty = baseY - 10 * s - i * h * 0.2;
    const tw = (34 - i * 7) * s;
    g.fillStyle = pal.dark;
    g.beginPath(); g.moveTo(x - tw, ty); g.lineTo(x, ty - h * 0.36); g.lineTo(x + tw, ty);
    g.quadraticCurveTo(x, ty - 6 * s, x - tw, ty); g.fill();
    g.fillStyle = pal.mid;
    g.beginPath(); g.moveTo(x - tw * 0.85, ty - 2 * s); g.lineTo(x, ty - h * 0.36); g.lineTo(x - tw * 0.1, ty - 4 * s); g.fill();
    if (snow) {
      g.fillStyle = snow;
      g.beginPath(); g.moveTo(x - tw * 0.55, ty - h * 0.12); g.lineTo(x, ty - h * 0.36); g.lineTo(x + tw * 0.6, ty - h * 0.11);
      g.quadraticCurveTo(x + tw * 0.2, ty - h * 0.17, x, ty - h * 0.15); g.quadraticCurveTo(x - tw * 0.2, ty - h * 0.1, x - tw * 0.55, ty - h * 0.12); g.fill();
    }
  }
}

function torii(g, x, baseY, s, pal) {
  const w = 86 * s, h = 92 * s, p = 7 * s;
  g.fillStyle = pal.post;
  g.beginPath(); g.moveTo(x - w * 0.36 - p / 2, baseY); g.lineTo(x - w * 0.33 - p / 2, baseY - h); g.lineTo(x - w * 0.33 + p / 2, baseY - h); g.lineTo(x - w * 0.36 + p / 2 + 1, baseY); g.fill();
  g.beginPath(); g.moveTo(x + w * 0.36 + p / 2, baseY); g.lineTo(x + w * 0.33 + p / 2, baseY - h); g.lineTo(x + w * 0.33 - p / 2, baseY - h); g.lineTo(x + w * 0.36 - p / 2 - 1, baseY); g.fill();
  g.fillStyle = pal.shade;
  g.fillRect(x - w * 0.33 + p * 0.1, baseY - h, p * 0.35, h);
  g.fillRect(x + w * 0.33 + p * 0.1, baseY - h, p * 0.35, h);
  // nuki (lower beam) + gakuzuka
  g.fillStyle = pal.post; g.fillRect(x - w * 0.45, baseY - h * 0.74, w * 0.9, 6 * s);
  g.fillRect(x - 3 * s, baseY - h * 0.92, 6 * s, h * 0.2);
  // kasagi (curved top)
  g.fillStyle = pal.top;
  g.beginPath();
  g.moveTo(x - w * 0.62, baseY - h * 1.02);
  g.quadraticCurveTo(x, baseY - h * 0.9, x + w * 0.62, baseY - h * 1.02);
  g.lineTo(x + w * 0.56, baseY - h * 0.92);
  g.quadraticCurveTo(x, baseY - h * 0.84, x - w * 0.56, baseY - h * 0.92);
  g.closePath(); g.fill();
  g.fillStyle = pal.post;
  g.beginPath();
  g.moveTo(x - w * 0.54, baseY - h * 0.92);
  g.quadraticCurveTo(x, baseY - h * 0.84, x + w * 0.54, baseY - h * 0.92);
  g.lineTo(x + w * 0.5, baseY - h * 0.84);
  g.quadraticCurveTo(x, baseY - h * 0.78, x - w * 0.5, baseY - h * 0.84);
  g.closePath(); g.fill();
  const lac = pal.light || mix(pal.post, "#ffffff", 0.4);
  g.strokeStyle = lac; g.lineWidth = Math.max(1, 1.5 * s);
  g.beginPath(); g.moveTo(x - w * 0.6, baseY - h * 1.015); g.quadraticCurveTo(x, baseY - h * 0.905, x + w * 0.6, baseY - h * 1.015); g.stroke();
  g.beginPath(); g.moveTo(x - w * 0.33 - p / 2 + 1, baseY - h * 0.7); g.lineTo(x - w * 0.355 - p / 2 + 1, baseY - 2); g.stroke();
  g.beginPath(); g.moveTo(x + w * 0.33 - p / 2 + 1, baseY - h * 0.7); g.lineTo(x + w * 0.355 - p / 2 + 1, baseY - 2); g.stroke();
  // gold: kasagi end caps, nuki clamps, post-top bands, black plinths with a gold ring
  const gold = pal.gold || GOLDC;
  g.fillStyle = gold;
  for (const sd of [-1, 1]) {
    g.fillRect(x + sd * w * 0.62 - (sd > 0 ? 0 : 3 * s), baseY - h * 1.04, 3 * s, 7 * s);
    g.fillRect(x + sd * w * 0.33 - p / 2 - 1, baseY - h * 0.74 - 1.5 * s, p + 2, 3 * s);
    g.fillRect(x + sd * w * 0.345 - p / 2 - 1, baseY - h * 0.97, p + 2, 2.5 * s);
    g.fillStyle = "#14090c"; g.fillRect(x + sd * w * 0.355 - p * 0.8, baseY - 5 * s, p * 1.6, 5 * s);
    g.fillStyle = gold; g.fillRect(x + sd * w * 0.355 - p * 0.8, baseY - 5 * s, p * 1.6, 1.3 * s);
  }
  g.fillRect(x - 2 * s, baseY - h * 0.9, 4 * s, 4 * s);
}

function stoneLantern(g, x, baseY, s, pal, lit) {
  const st = pal.stone, sh = pal.stoneShade;
  const box = (cx, y, w, h, c) => { g.fillStyle = c; g.fillRect(cx - w / 2, y, w, h); };
  box(x, baseY - 6 * s, 22 * s, 6 * s, sh);
  box(x, baseY - 26 * s, 7 * s, 20 * s, st);
  box(x, baseY - 30 * s, 18 * s, 4 * s, sh);
  box(x, baseY - 44 * s, 14 * s, 14 * s, st);
  g.fillStyle = lit ? pal.glow : sh; g.fillRect(x - 4 * s, baseY - 41 * s, 8 * s, 8 * s);
  g.fillStyle = st;
  g.beginPath(); g.moveTo(x - 16 * s, baseY - 44 * s); g.quadraticCurveTo(x, baseY - 50 * s, x + 16 * s, baseY - 44 * s); g.lineTo(x + 6 * s, baseY - 54 * s); g.lineTo(x - 6 * s, baseY - 54 * s); g.closePath(); g.fill();
  g.fillStyle = sh; g.beginPath(); g.arc(x, baseY - 56 * s, 3.5 * s, 0, TAU); g.fill();
  g.fillStyle = rgba("#ffffff", 0.25); g.fillRect(x - 7 * s, baseY - 44 * s, 3 * s, 14 * s); g.fillRect(x - 3.5 * s, baseY - 26 * s, 2 * s, 20 * s);
  if (lit) {
    const gl = g.createRadialGradient(x, baseY - 37 * s, 1, x, baseY - 37 * s, 34 * s);
    gl.addColorStop(0, rgba(pal.glow, 0.55)); gl.addColorStop(1, rgba(pal.glow, 0));
    g.fillStyle = gl; g.fillRect(x - 40 * s, baseY - 75 * s, 80 * s, 80 * s);
  }
  if (pal.snowCap) { g.fillStyle = pal.snowCap; g.beginPath(); g.ellipse(x, baseY - 52 * s, 13 * s, 4 * s, 0, Math.PI, TAU); g.fill(); }
}

/** Japanese house / shrine with curved tiled roof. */
const GOLDC = "#e8b44a";
function house(g, x, baseY, w, h, pal, r, opts = {}) {
  g.fillStyle = pal.wall; g.fillRect(x - w / 2, baseY - h, w, h);
  g.fillStyle = pal.wallShade; g.fillRect(x + w * 0.18, baseY - h, w * 0.32, h);
  // timber frame + shoji
  g.fillStyle = pal.wood;
  for (let i = 0; i <= 3; i += 1) g.fillRect(x - w / 2 + (w * i) / 3 - 1.5, baseY - h, 3, h);
  g.fillRect(x - w / 2, baseY - h * 0.55, w, 2.5);
  if (opts.lit) {
    g.fillStyle = pal.window;
    g.fillRect(x - w / 2 + 6, baseY - h * 0.5, w / 3 - 12, h * 0.36);
    g.fillRect(x + w / 6 + 6, baseY - h * 0.5, w / 3 - 12, h * 0.36);
  }
  // roof
  const rw = w * 0.72, rh = h * 0.75;
  g.fillStyle = pal.roof;
  g.beginPath();
  g.moveTo(x - rw - 8, baseY - h + 4);
  g.quadraticCurveTo(x - rw * 0.6, baseY - h - 2, x - rw * 0.45, baseY - h - rh * 0.7);
  g.lineTo(x + rw * 0.45, baseY - h - rh * 0.7);
  g.quadraticCurveTo(x + rw * 0.6, baseY - h - 2, x + rw + 8, baseY - h + 4);
  g.closePath(); g.fill();
  g.fillStyle = pal.roofLight;
  g.beginPath();
  g.moveTo(x - rw - 8, baseY - h + 4);
  g.quadraticCurveTo(x - rw * 0.6, baseY - h - 2, x - rw * 0.45, baseY - h - rh * 0.7);
  g.lineTo(x - rw * 0.1, baseY - h - rh * 0.7);
  g.quadraticCurveTo(x - rw * 0.35, baseY - h, x - rw * 0.3, baseY - h + 3);
  g.closePath(); g.fill();
  g.strokeStyle = rgba(pal.roofShade || "#000000", 0.35); g.lineWidth = 1;
  for (let i = 1; i < 7; i += 1) {
    const yy = baseY - h - rh * 0.7 + (rh * 0.7 * i) / 7;
    g.beginPath(); g.moveTo(x - rw * (0.45 + 0.5 * i / 7), yy); g.lineTo(x + rw * (0.45 + 0.5 * i / 7), yy); g.stroke();
  }
  g.fillStyle = pal.ridge || pal.roofShade; g.fillRect(x - rw * 0.5, baseY - h - rh * 0.74, rw, 4);
  g.strokeStyle = pal.trim || GOLDC; g.lineWidth = 1.7; g.lineCap = "round";
  g.beginPath(); g.moveTo(x - rw - 8, baseY - h + 4.5); g.quadraticCurveTo(x - rw * 0.6, baseY - h - 1, x - rw * 0.45, baseY - h - rh * 0.7); g.stroke();
  g.beginPath(); g.moveTo(x + rw + 8, baseY - h + 4.5); g.quadraticCurveTo(x + rw * 0.6, baseY - h - 1, x + rw * 0.45, baseY - h - rh * 0.7); g.stroke();
  g.fillStyle = pal.trim || GOLDC; g.fillRect(x - rw * 0.5 - 2, baseY - h - rh * 0.74 - 3, 5, 7); g.fillRect(x + rw * 0.5 - 3, baseY - h - rh * 0.74 - 3, 5, 7);
  g.fillStyle = pal.wood; g.fillRect(x - w / 2 - 1, baseY - h - 1, w + 2, 3);
  if (opts.snow) { g.fillStyle = opts.snow; g.beginPath(); g.moveTo(x - rw * 0.5, baseY - h - rh * 0.72); g.lineTo(x + rw * 0.5, baseY - h - rh * 0.72); g.lineTo(x + rw * 0.7, baseY - h - rh * 0.35); g.quadraticCurveTo(x, baseY - h - rh * 0.5, x - rw * 0.75, baseY - h - rh * 0.3); g.fill(); }
}

function pagoda(g, x, baseY, s, pal, tiers = 5, opts = {}) {
  let y = baseY;
  for (let i = 0; i < tiers; i += 1) {
    const w = (40 - i * 5) * s, h = 18 * s;
    g.fillStyle = pal.wall; g.fillRect(x - w * 0.55, y - h, w * 1.1, h);
    g.fillStyle = pal.wallShade; g.fillRect(x + w * 0.1, y - h, w * 0.45, h);
    if (opts.lit) { g.fillStyle = pal.window; g.fillRect(x - w * 0.3, y - h * 0.75, w * 0.6, h * 0.4); }
    y -= h;
    g.fillStyle = pal.roof;
    g.beginPath();
    g.moveTo(x - w * 1.25, y + 3 * s);
    g.quadraticCurveTo(x - w * 0.8, y, x - w * 0.6, y - 9 * s);
    g.lineTo(x + w * 0.6, y - 9 * s);
    g.quadraticCurveTo(x + w * 0.8, y, x + w * 1.25, y + 3 * s);
    g.quadraticCurveTo(x, y - 1 * s, x - w * 1.25, y + 3 * s);
    g.fill();
    if (pal.roofLight) { g.fillStyle = pal.roofLight; g.fillRect(x - w * 0.6, y - 9 * s, w * 0.5, 2 * s); }
    g.strokeStyle = GOLDC; g.lineWidth = Math.max(1, 1.2 * s); g.beginPath(); g.moveTo(x - w * 1.25, y + 3 * s); g.quadraticCurveTo(x - w * 0.8, y, x - w * 0.6, y - 9 * s); g.moveTo(x + w * 1.25, y + 3 * s); g.quadraticCurveTo(x + w * 0.8, y, x + w * 0.6, y - 9 * s); g.stroke();
    g.fillStyle = GOLDC; g.fillRect(x - w * 1.28, y + 1 * s, 3 * s, 3 * s); g.fillRect(x + w * 1.28 - 3 * s, y + 1 * s, 3 * s, 3 * s);
    if (opts.snow) { g.fillStyle = opts.snow; g.beginPath(); g.moveTo(x - w * 0.6, y - 9 * s); g.lineTo(x + w * 0.6, y - 9 * s); g.lineTo(x + w * 0.9, y - 3 * s); g.lineTo(x - w * 0.95, y - 2 * s); g.fill(); }
    y -= 9 * s;
  }
  g.fillStyle = GOLDC; g.fillRect(x - 1.5 * s, y - 26 * s, 3 * s, 26 * s);
  for (let i = 0; i < 5; i += 1) { g.beginPath(); g.ellipse(x, y - 6 * s - i * 4 * s, 4 * s, 1.3 * s, 0, 0, TAU); g.fill(); }
  g.beginPath(); g.arc(x, y - 28 * s, 2.4 * s, 0, TAU); g.fill();
}

function lanternString(g, x0, x1, y, sag, n, colors, r, glow) {
  g.strokeStyle = "#3a2a2a"; g.lineWidth = 1.2;
  g.beginPath(); g.moveTo(x0, y); g.quadraticCurveTo((x0 + x1) / 2, y + sag * 2, x1, y); g.stroke();
  for (let i = 1; i < n; i += 1) {
    const u = i / n;
    const lx = x0 + (x1 - x0) * u;
    const ly = y + sag * 4 * u * (1 - u) + 3;
    const c = colors[Math.floor(r() * colors.length)];
    if (glow) {
      const gl = g.createRadialGradient(lx, ly + 7, 1, lx, ly + 7, 22);
      gl.addColorStop(0, rgba(glow, 0.5)); gl.addColorStop(1, rgba(glow, 0));
      g.fillStyle = gl; g.fillRect(lx - 24, ly - 16, 48, 48);
    }
    g.fillStyle = c; g.beginPath(); g.ellipse(lx, ly + 7.5, 6.4, 7, 0, 0, TAU); g.fill();
    g.strokeStyle = "#1a0c10"; g.lineWidth = 1.3; g.stroke();
    g.fillStyle = GOLDC; g.fillRect(lx - 3.5, ly - 0.5, 7, 2.4); g.fillRect(lx - 3.5, ly + 13, 7, 2.4);
    g.strokeStyle = GOLDC; g.lineWidth = 1; g.beginPath(); g.moveTo(lx, ly + 15.4); g.lineTo(lx, ly + 20); g.moveTo(lx - 2, ly + 20); g.lineTo(lx + 2, ly + 20); g.stroke();
    g.fillStyle = rgba("#ffffff", 0.45); g.beginPath(); g.ellipse(lx - 2, ly + 6, 1.8, 4, 0, 0, TAU); g.fill();
    g.strokeStyle = rgba("#000000", 0.25); g.lineWidth = 0.8;
    g.beginPath(); g.moveTo(lx - 6, ly + 7.5); g.lineTo(lx + 6, ly + 7.5); g.stroke();
  }
}

function grassTufts(g, y0, y1, n, cols, r, hMax = 10) {
  for (let i = 0; i < n; i += 1) {
    const x = r() * TILE, y = y0 + r() * (y1 - y0);
    g.strokeStyle = cols[Math.floor(r() * cols.length)];
    g.lineWidth = 1.4; g.lineCap = "round";
    const hh = hMax * (0.5 + r() * 0.7);
    rep(x, 8, (xx, r) => {
      g.beginPath();
      for (let k = -1; k <= 1; k += 1) { g.moveTo(xx + k * 2, y); g.quadraticCurveTo(xx + k * 3, y - hh * 0.6, xx + k * 5 + 2, y - hh); }
      g.stroke();
    });
  }
}

function glowDot(g, x, y, rad, col, a = 0.6) {
  const gl = g.createRadialGradient(x, y, 0, x, y, rad);
  gl.addColorStop(0, rgba(col, a)); gl.addColorStop(0.35, rgba(col, a * 0.4)); gl.addColorStop(1, rgba(col, 0));
  g.fillStyle = gl; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
}

// ---------------------------------------------------------------- themes
// Each layer: { h, p (horizontal parallax: 0 = screen-locked, 1 = world-locked), dy (bottom edge
// relative to the ground line, + = below), paint(g, w, h, r), drift (px/s for clouds) }.
// Ground line = map.groundY (or the lowest platform top).

const SAKURA = { dark: "#e57fa6", mid: "#f6a9c4", light: "#ffd9e6", spark: "#fff3f7" };
const THEMES = {};

THEMES.clover = {
  sky: [[0, "#2f7fe0"], [0.45, "#79b8f2"], [0.8, "#cfe8fb"], [1, "#f4f1e6"]],
  sun: { x: 0.82, y: 0.12, r: 140, col: "#fffbe8", a: 0.85 },
  shafts: { col: "#fff6d8", a: 0.10, from: 0.85 },
  particles: { kind: "petal", n: 26, low: 8, cols: ["#ffc2d6", "#ff9fbf", "#fff0f5"] },
  layers: [
    { id: "clouds", h: 420, p: 0.02, dy: -200, drift: 4, paint(g, w, h, r) {
      const pal = { light: "#ffffff", base: "#f3f6ff", shade: "#b4bfe6", lx: 0.25 };
      for (let i = 0; i < 6; i += 1) {
        const x = (i + r() * 0.6) * (TILE / 6), cw = 160 + r() * 200, ch = 50 + r() * 50;
        const y = h - 60 - r() * 260;
        rep(x, cw, (xx, r) => cloud(g, xx, y, cw, ch, pal, rng(i * 31 + 5)));
      }
      // one big towering cumulonimbus
      rep(TILE * 0.55, 300, (xx, r) => { cloud(g, xx, h - 40, 420, 110, pal, rng(9)); cloud(g, xx + 20, h - 130, 260, 120, pal, rng(10)); cloud(g, xx - 10, h - 230, 150, 90, pal, rng(11)); });
    } },
    { id: "far", h: 300, p: 0.06, dy: -48, paint(g, w, h) {
      range(g, { seed: 11, base: h - 60, amp: 70, bottom: h, mid: "#86a4d6", lit: "#b5cdf0", shadow: "#6b84bd", foot: "#a9c3ea",
        cone: [{ x: TILE * 0.3, w: 260, h: 150 }], snow: h - 175, snowMid: "#eef4ff", snowShadow: "#bccbeb", rim: "#ffffff", haze: "#d8ebfb", hazeBottom: 0.85 });
    } },
    { id: "mid", h: 230, p: 0.2, dy: -18, paint(g, w, h, r) {
      const ys = range(g, { seed: 23, freqs: [3, 4, 7, 11], base: h - 50, amp: 46, bottom: h, mid: "#79b86a", lit: "#a8d98a", shadow: "#4f8f5c", foot: "#8cc77a", rough: 0.05, haze: "#cfe6f2", hazeBottom: 0.45, hazeTop: 0.35 });
      const pal = { dark: "#4f8f5c", mid: "#6aab66", light: "#9fd283" };
      for (let i = 0; i < 70; i += 1) { const x = r() * TILE; const y = ys[Math.floor(x) + 2] + 6 + r() * 30; rep(x, 20, (xx, r) => clump(g, xx, y, 8 + r() * 8, pal, r, { n: 5 })); }
      // rice terraces
      g.strokeStyle = rgba("#e6f5d0", 0.5); g.lineWidth = 1;
      for (let k = 0; k < 6; k += 1) { g.beginPath(); for (let x = 0; x <= TILE; x += 8) { const y = h - 8 - k * 7 + Math.sin(x / 90 + k) * 3; if (x === 0) g.moveTo(x, y); else g.lineTo(x, y); } g.stroke(); }
      // village + pagoda
      const hp = { wall: "#f3ead8", wallShade: "#d6cbb8", wood: "#7a5a44", roof: "#4d5d82", roofLight: "#7486b0", roofShade: "#2e3956", window: "#ffe9b0" };
      for (const vx of [140, 190, 238, 760, 812]) house(g, vx, h - 22 - (vx % 3) * 4, 34, 16, hp, r);
      pagoda(g, 1010, h - 26, 0.75, { wall: "#e9dcc6", wallShade: "#c7b9a2", roof: "#3f4c70", roofLight: "#6d7fae" });
      g.save(); g.globalCompositeOperation = "source-atop"; g.fillStyle = rgba("#d8ebfb", 0.25); g.fillRect(0, 0, TILE, h); g.restore();
    } },
    { id: "near", h: 300, p: 0.55, dy: 0, paint(g, w, h, r) {
      const base = h - 4;
      // soft hedge band
      const hedge = { dark: "#3f8a55", mid: "#58a865", light: "#8fd07f", spark: "#c8f0a8" };
      for (let x = 0; x < TILE; x += 22) rep(x, 30, (xx, r) => clump(g, xx, base - 10 - r() * 8, 18 + r() * 8, hedge, r, { n: 5 }));
      const posts = { post: "#d8433a", shade: "#9e2a2a", top: "#2b2023", light: "#ff8f7a" };
      const stone = { stone: "#b8b6ad", stoneShade: "#86847e", glow: "#ffe6a0" };
      const trees = [70, 330, 640, 1150];
      trees.forEach((tx, i) => rep(tx, 90, (xx, r) => tree(g, xx, base - 4, 1.05 + (i % 2) * 0.3, { ...SAKURA, trunk: "#6b4a44", trunkShade: "#4a302e" }, rng(40 + i))));
      rep(470, 60, (xx, r) => torii(g, xx, base, 1.25, posts));
      for (const lx of [400, 545, 1030]) rep(lx, 20, (xx, r) => stoneLantern(g, xx, base, 0.9, stone, false));
      grassTufts(g, base - 6, base, 140, ["#4f9a5a", "#7cc46e", "#a6dc8a"], r, 12);
      g.save(); g.globalCompositeOperation = "source-atop"; g.fillStyle = rgba("#cfe6f5", 0.18); g.fillRect(0, 0, TILE, h); g.restore();
    } },
    { id: "ground", h: 160, p: 1, dy: 160, under: true, fill: "#2f6f8f", paint(g, w, h, r) {
      // soil lip under the slab, a cel-shaded grassy bank, then a clear stream that mirrors the sky
      g.fillStyle = "#3a5a34"; g.fillRect(0, 0, TILE, 46);
      const bank = { dark: "#3f7f45", mid: "#5aa058", light: "#86c470" };
      for (let x = 0; x < TILE; x += 16) rep(x, 20, (xx, r) => clump(g, xx, 30 + r() * 6, 11 + r() * 5, bank, r, { n: 4 }));
      const wg = g.createLinearGradient(0, 40, 0, h);
      wg.addColorStop(0, "#8cc9ec"); wg.addColorStop(0.4, "#4f9bd0"); wg.addColorStop(1, "#2f6f8f");
      g.fillStyle = wg; g.fillRect(0, 44, TILE, h - 44);
      for (let i = 0; i < 70; i += 1) { const x = r() * TILE; g.fillStyle = r() < 0.5 ? "#8a8f86" : "#a8aca0"; g.beginPath(); g.ellipse(x, 46 + r() * 4, 4 + r() * 6, 2.5 + r() * 2, 0, 0, TAU); g.fill(); }
      for (let i = 0; i < 90; i += 1) { const x = r() * TILE, y = 52 + r() * (h - 60); g.fillStyle = rgba("#ffffff", 0.25 + r() * 0.5); g.fillRect(x, y, 8 + r() * 30, 1.5); }
      for (let i = 0; i < 60; i += 1) { const x = r() * TILE; g.fillStyle = r() < 0.5 ? "#ffffff" : "#ffd6e4"; g.beginPath(); g.arc(x, 24 + r() * 16, 1.6, 0, TAU); g.fill(); }
    } },
  ],
};

THEMES.orchard = {
  sky: [[0, "#4b3f8f"], [0.35, "#b5679a"], [0.65, "#f39a68"], [0.88, "#ffd08a"], [1, "#fff0c4"]],
  sun: { x: 0.28, y: 0.62, r: 210, col: "#fff2b8", a: 0.95, disc: 34 },
  shafts: { col: "#ffd9a0", a: 0.12, from: 0.28 },
  particles: { kind: "leaf", n: 16, low: 6, cols: ["#ff9a3c", "#e8642c", "#ffc35a"], fireflies: 14 },
  layers: [
    { id: "clouds", h: 420, p: 0.02, dy: -200, drift: 3, paint(g, w, h, r) {
      const pal = { light: "#ffe2a6", base: "#f4a38a", shade: "#8a5d9e", lx: -0.3, rim: "#fff1c8" };
      for (let i = 0; i < 7; i += 1) {
        const x = (i + r() * 0.5) * (TILE / 7), cw = 150 + r() * 220, ch = 34 + r() * 40;
        const y = h - 40 - r() * 300;
        rep(x, cw, (xx) => cloud(g, xx, y, cw, ch, pal, rng(i * 17 + 3)));
      }
    } },
    { id: "far", h: 260, p: 0.06, dy: -40, paint(g, w, h, r) {
      range(g, { seed: 41, freqs: [2, 3, 4, 7], base: h - 50, amp: 60, bottom: h, mid: "#b07aa0", lit: "#e8a89a", shadow: "#8a6292", foot: "#e6a89a", rim: "#ffd9a0", haze: "#f6c096", hazeBottom: 0.8, rough: 0.05 });
      pagoda(g, 820, h - 46, 0.9, { wall: "#8a5f88", wallShade: "#7a5280", roof: "#5e3f6e" });
    } },
    { id: "mid", h: 220, p: 0.22, dy: -16, paint(g, w, h, r) {
      const ys = range(g, { seed: 52, freqs: [3, 5, 8], base: h - 40, amp: 34, bottom: h, mid: "#b8813f", lit: "#e8b860", shadow: "#8a5a3a", foot: "#c99050", rough: 0.04, haze: "#f6c096", hazeBottom: 0.35, hazeTop: 0.3 });
      const pal = { dark: "#8a6a2c", mid: "#b98f3a", light: "#e8c060" };
      for (let row = 0; row < 3; row += 1) {
        for (let x = (row * 23) % 40; x < TILE; x += 40) {
          const y = ys[Math.floor(x) + 2] + 18 + row * 14;
          rep(x, 20, (xx, r) => { clump(g, xx, y, 11 - row, pal, r, { n: 5 }); g.fillStyle = "#ff8a3c"; for (let k = 0; k < 3; k += 1) { g.beginPath(); g.arc(xx + (r() - 0.5) * 14, y + (r() - 0.5) * 8, 1.6, 0, TAU); g.fill(); } });
        }
      }
      const hp = { wall: "#e8cf9e", wallShade: "#c9a77a", wood: "#6a4430", roof: "#5a3c3a", roofLight: "#8a5e4a", roofShade: "#3a2420", window: "#ffd56a" };
      for (const vx of [300, 350, 990]) house(g, vx, h - 18, 40, 18, hp, r, { lit: true });
    } },
    { id: "near", h: 320, p: 0.55, dy: 0, paint(g, w, h, r) {
      const base = h - 4;
      const fruit = { dark: "#c2561c", mid: "#f0a424", light: "#ffdc5a", spark: "#fff3b0", line: "#4a1a10" };
      const trees = [90, 380, 700, 1000];
      const lanterns = [];
      trees.forEach((tx, i) => rep(tx, 100, (xx, r) => tree(g, xx, base - 4, 1.5 + (i % 2) * 0.2, { ...fruit, trunk: "#5a3a2a", trunkShade: "#3a2418" }, rng(70 + i), (crowns) => {
        const rr = rng(80 + i); leafTex(g, crowns, ["#ffd84a", "#f0a020", "#c8601c"], "#4a1a10", rr, 7, 5);
        g.fillStyle = "#e8402a";
        for (const c of crowns) for (let k = 0; k < 5; k += 1) { const a = rr() * TAU, d = rr() * c.r * 0.8; g.beginPath(); g.arc(c.x + Math.cos(a) * d, c.y + Math.sin(a) * d * 0.7, 3.2, 0, TAU); g.fill(); g.fillStyle = "#ffc06a"; g.fillRect(c.x + Math.cos(a) * d - 1.5, c.y + Math.sin(a) * d * 0.7 - 2, 1.5, 1.5); g.fillStyle = "#e8402a"; }
        lanterns.push(crowns[1], crowns[2]);
      })));
      // lantern strings between trees
      for (let i = 0; i < trees.length; i += 1) {
        const a = trees[i] + 40, b = (trees[(i + 1) % trees.length] - 40 + (i === trees.length - 1 ? TILE : 0));
        lanternString(g, a, b, base - 118, 18, 6, ["#ff5a3c", "#ffb03a", "#ff3a4a"], rng(90 + i), "#ffb050");
        if (b > TILE) lanternString(g, a - TILE, b - TILE, base - 118, 18, 6, ["#ff5a3c", "#ffb03a", "#ff3a4a"], rng(90 + i), "#ffb050");
      }
      // fence + stone lanterns
      g.fillStyle = "#6a4430";
      for (let x = 0; x < TILE; x += 26) g.fillRect(x, base - 26, 4, 26);
      g.fillRect(0, base - 22, TILE, 3); g.fillRect(0, base - 12, TILE, 3);
      const stone = { stone: "#c9a98a", stoneShade: "#8a6a5a", glow: "#ffcf70" };
      for (const lx of [250, 560, 860, 1180]) rep(lx, 25, (xx, r) => stoneLantern(g, xx, base, 1, stone, true));
      grassTufts(g, base - 6, base, 140, ["#b8873a", "#e0b050", "#8a6a2c"], r, 12);
      g.save(); g.globalCompositeOperation = "source-atop"; g.fillStyle = rgba("#ffb070", 0.12); g.fillRect(0, 0, TILE, h); g.restore();
    } },
    { id: "ground", h: 160, p: 1, dy: 160, under: true, fill: "#5a3420", paint(g, w, h, r) {
      const gg = g.createLinearGradient(0, 0, 0, h); gg.addColorStop(0, "#c98a3a"); gg.addColorStop(0.3, "#9a5a2c"); gg.addColorStop(1, "#5a3420");
      g.fillStyle = gg; g.fillRect(0, 0, TILE, h);
      for (let i = 0; i < 160; i += 1) { const x = r() * TILE, y = r() * h; g.fillStyle = ["#e8642c", "#ff9a3c", "#ffc35a", "#8a4a24"][Math.floor(r() * 4)]; g.save(); g.translate(x, y); g.rotate(r() * TAU); g.beginPath(); g.ellipse(0, 0, 4, 1.8, 0, 0, TAU); g.fill(); g.restore(); }
      for (let i = 0; i < 12; i += 1) { const x = r() * TILE; g.fillStyle = "#ff7a2c"; g.beginPath(); g.arc(x, 20 + r() * 30, 4, 0, TAU); g.fill(); g.fillStyle = "#ffd08a"; g.fillRect(x - 2, 18 + r() * 30, 2, 2); }
    } },
  ],
};

THEMES.hollow = {
  sky: [[0, "#120a1c"], [0.4, "#2e1428"], [0.75, "#6a2230"], [1, "#d8582c"]],
  sun: { x: 0.6, y: 0.9, r: 260, col: "#ff6a2c", a: 0.55 },
  ceiling: { col: "#1a0f16", rim: "#ff7a3c" },
  particles: { kind: "ember", n: 30, low: 10, cols: ["#ffb15a", "#ff6a2c", "#ffe08a"] },
  layers: [
    { id: "clouds", h: 420, p: 0.02, dy: -200, drift: 2, paint(g, w, h, r) {
      const pal = { light: "#7a3a44", base: "#4a2434", shade: "#ff7a3c", lx: 0, rim: "#ff9a5a" };
      for (let i = 0; i < 6; i += 1) {
        const x = (i + r() * 0.6) * (TILE / 6), cw = 200 + r() * 220, ch = 40 + r() * 40;
        const y = h - 120 - r() * 220;
        rep(x, cw, (xx) => cloud(g, xx, y, cw, ch, pal, rng(i * 13 + 1)));
      }
    } },
    { id: "far", h: 330, p: 0.06, dy: -44, paint(g, w, h, r) {
      range(g, { seed: 61, base: h - 60, amp: 70, bottom: h, mid: "#3a2236", lit: "#6a3040", shadow: "#24141f", foot: "#7a2c2c",
        cone: [{ x: TILE * 0.62, w: 280, h: 190 }], rim: "#ff7a3c", haze: "#a8382c", hazeBottom: 0.7, hazeTop: 0.0 });
      // crater glow + lava streams
      const cx = TILE * 0.62, top = h - 60 - 70 * 0.3 - 190 - 10;
      glowDot(g, cx, top + 20, 90, "#ff7a3c", 0.8);
      g.strokeStyle = "#ff8a3c"; g.lineWidth = 2.5; g.lineCap = "round";
      for (const dx of [-30, -8, 18, 40]) { g.beginPath(); g.moveTo(cx + dx * 0.3, top + 22); g.bezierCurveTo(cx + dx * 0.8, top + 70, cx + dx * 1.5, top + 120, cx + dx * 2.6, h - 40); g.stroke(); }
      g.strokeStyle = rgba("#ffe08a", 0.8); g.lineWidth = 1;
      for (const dx of [-8, 18]) { g.beginPath(); g.moveTo(cx + dx * 0.3, top + 22); g.bezierCurveTo(cx + dx * 0.8, top + 70, cx + dx * 1.5, top + 120, cx + dx * 2.6, h - 40); g.stroke(); }
      // smoke plume
      const pal = { light: "#5a3a44", base: "#3a2430", shade: "#c24a2c", lx: 0 };
      cloud(g, cx + 30, top - 10, 120, 50, pal, rng(5)); cloud(g, cx + 80, top - 70, 160, 50, pal, rng(6));
    } },
    { id: "mid", h: 260, p: 0.22, dy: -16, paint(g, w, h, r) {
      // basalt columns and a cliff shrine
      const n = pnoise(71, [3, 5, 9]);
      for (let x = 0; x < TILE; x += 14) {
        const top = h - 70 - n(x) * 50 - r() * 20;
        g.fillStyle = r() < 0.5 ? "#2c1a26" : "#341f2c"; g.fillRect(x, top, 14, h - top);
        g.fillStyle = "#4a2a34"; g.fillRect(x, top, 4, h - top);
        g.fillStyle = rgba("#ff7a3c", 0.55); g.fillRect(x, top, 14, 2);
      }
      const sp = { wall: "#3a1a20", wallShade: "#2a1018", wood: "#1a0c10", roof: "#1c1418", roofLight: "#5a2a2a", roofShade: "#000000", window: "#ffb04a" };
      house(g, 360, h - 120, 46, 22, sp, r, { lit: true });
      // lava falls
      for (const lx of [880, 1120]) {
        const lg = g.createLinearGradient(lx, 0, lx + 16, 0); lg.addColorStop(0, "#ff5a1c"); lg.addColorStop(0.5, "#ffd06a"); lg.addColorStop(1, "#ff5a1c");
        g.fillStyle = lg; g.fillRect(lx, h - 170, 16, 170); glowDot(g, lx + 8, h - 10, 60, "#ff6a2c", 0.7);
      }
      g.save(); g.globalCompositeOperation = "source-atop"; const hz = g.createLinearGradient(0, 0, 0, h); hz.addColorStop(0, rgba("#5a1c24", 0.1)); hz.addColorStop(1, rgba("#c2442c", 0.45)); g.fillStyle = hz; g.fillRect(0, 0, TILE, h); g.restore();
    } },
    { id: "near", h: 320, p: 0.55, dy: 0, paint(g, w, h, r) {
      const base = h - 4;
      // jagged rock spires with orange rim light
      for (let i = 0; i < 9; i += 1) {
        const x = (i + 0.3 + r() * 0.4) * (TILE / 9), sw = 40 + r() * 50, sh = 90 + r() * 140;
        rep(x, sw, (xx, r) => {
          g.fillStyle = "#1e1218"; g.beginPath(); g.moveTo(xx - sw / 2, base); g.lineTo(xx - sw * 0.2, base - sh * 0.7); g.lineTo(xx - sw * 0.05, base - sh); g.lineTo(xx + sw * 0.15, base - sh * 0.65); g.lineTo(xx + sw / 2, base); g.fill();
          g.fillStyle = "#3a2028"; g.beginPath(); g.moveTo(xx - sw / 2, base); g.lineTo(xx - sw * 0.2, base - sh * 0.7); g.lineTo(xx - sw * 0.05, base - sh); g.lineTo(xx - sw * 0.1, base); g.fill();
          g.strokeStyle = "#ff8a4a"; g.lineWidth = 2; g.beginPath(); g.moveTo(xx - sw / 2 + 1, base); g.lineTo(xx - sw * 0.2, base - sh * 0.7); g.lineTo(xx - sw * 0.05, base - sh); g.stroke();
        });
      }
      const posts = { post: "#2a1418", shade: "#140a0c", top: "#100808", light: "#ff7a3c" };
      rep(640, 60, (xx, r) => torii(g, xx, base, 1.3, posts));
      // shimenawa rope
      g.strokeStyle = "#d8b878"; g.lineWidth = 4; g.beginPath(); g.moveTo(590, base - 82); g.quadraticCurveTo(640, base - 66, 690, base - 82); g.stroke();
      g.fillStyle = "#f4f0e6"; for (const sx of [610, 640, 670]) { g.fillRect(sx - 2, base - 76 + (sx === 640 ? 4 : 0), 4, 12); }
      const stone = { stone: "#4a3a3c", stoneShade: "#2a1e20", glow: "#ffa040" };
      for (const lx of [200, 540, 740, 1060]) rep(lx, 25, (xx, r) => stoneLantern(g, xx, base, 1, stone, true));
      g.fillStyle = "#2a1a1c"; for (let x = 0; x < TILE; x += 9) g.fillRect(x, base - 4 - r() * 6, 10, 10);
    } },
    { id: "ground", h: 160, p: 1, dy: 160, under: true, fill: "#140a0e", paint(g, w, h, r) {
      g.fillStyle = "#24141a"; g.fillRect(0, 0, TILE, h);
      // lava river
      const lg = g.createLinearGradient(0, 50, 0, 120); lg.addColorStop(0, "#ff5a1c"); lg.addColorStop(0.5, "#ffc04a"); lg.addColorStop(1, "#c2301c");
      g.fillStyle = lg; g.beginPath(); g.moveTo(0, 60); for (let x = 0; x <= TILE; x += 16) g.lineTo(x, 60 + Math.sin((x / TILE) * TAU * 6) * 6); for (let x = TILE; x >= 0; x -= 16) g.lineTo(x, 112 + Math.sin((x / TILE) * TAU * 5) * 5); g.fill();
      g.strokeStyle = rgba("#fff0b0", 0.7); g.lineWidth = 1.2;
      for (let i = 0; i < 50; i += 1) { const x = r() * TILE, y = 70 + r() * 36; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 10, y - 3, x + 22, y); g.stroke(); }
      g.fillStyle = rgba("#2a1214", 0.85); for (let i = 0; i < 26; i += 1) { const x = r() * TILE; g.beginPath(); g.ellipse(x, 78 + r() * 24, 5 + r() * 8, 1.6 + r() * 1.6, 0, 0, TAU); g.fill(); }
      g.strokeStyle = "#ff6a2c"; g.lineWidth = 1;
      for (let i = 0; i < 30; i += 1) { let x = r() * TILE, y = 8 + r() * 30; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 4; k += 1) { x += 4 + r() * 6; y += (r() - 0.5) * 6; g.lineTo(x, y); } g.stroke(); }
    } },
  ],
};

THEMES.glass = {
  sky: [[0, "#6fa8e0"], [0.45, "#b8dcf6"], [0.8, "#eaf4fc"], [1, "#fde9ec"]],
  sun: { x: 0.18, y: 0.18, r: 160, col: "#ffffff", a: 0.8 },
  shafts: { col: "#ffffff", a: 0.09, from: 0.18 },
  particles: { kind: "snow", n: 34, low: 10, cols: ["#ffffff", "#e6f4ff"], glints: 10 },
  layers: [
    { id: "clouds", h: 420, p: 0.02, dy: -200, drift: 3, paint(g, w, h, r) {
      const pal = { light: "#ffffff", base: "#eef6ff", shade: "#b8cce8", lx: -0.25 };
      for (let i = 0; i < 7; i += 1) {
        const x = (i + r() * 0.5) * (TILE / 7), cw = 180 + r() * 200, ch = 28 + r() * 30;
        const y = h - 60 - r() * 300;
        rep(x, cw, (xx) => cloud(g, xx, y, cw, ch, pal, rng(i * 7 + 2)));
      }
    } },
    { id: "far", h: 320, p: 0.06, dy: -52, paint(g, w, h) {
      range(g, { seed: 81, freqs: [3, 4, 6, 9, 15], base: h - 60, amp: 110, bottom: h, mid: "#8eaedb", lit: "#e6f2ff", shadow: "#6482b8", foot: "#c4daf2",
        snow: h - 120, snowMid: "#f4f9ff", snowLit: "#ffffff", snowShadow: "#a8bde6", rim: "#ffffff", haze: "#eef6fd", hazeBottom: 0.65, rough: 0.2 });
    } },
    { id: "mid", h: 240, p: 0.2, dy: -14, paint(g, w, h, r) {
      // frozen lake reflecting the sky, snowy pine forest + shrine island
      const lake = g.createLinearGradient(0, h - 60, 0, h); lake.addColorStop(0, "#cfe6f8"); lake.addColorStop(1, "#9ec6e8");
      g.fillStyle = lake; g.fillRect(0, h - 58, TILE, 58);
      g.strokeStyle = rgba("#ffffff", 0.7); g.lineWidth = 1; for (let i = 0; i < 60; i += 1) { const x = r() * TILE, y = h - 54 + r() * 50; g.beginPath(); g.moveTo(x, y); g.lineTo(x + 14 + r() * 40, y); g.stroke(); }
      const pal = { dark: "#3e6a7e", mid: "#5a8aa0", trunk: "#3a3030" };
      for (let x = 0; x < TILE; x += 11) { if (x > 520 && x < 760) continue; const s = 0.35 + r() * 0.25; rep(x, 20, (xx, r) => pine(g, xx, h - 58 - r() * 6, s, pal, "#f4f9ff")); }
      // island shrine with red accent (shrinefox)
      g.fillStyle = "#e8f2fb"; g.beginPath(); g.ellipse(640, h - 50, 110, 12, 0, 0, TAU); g.fill();
      house(g, 640, h - 52, 54, 22, { wall: "#f6f0e8", wallShade: "#d8d0c8", wood: "#c2343a", roof: "#5a3a4a", roofLight: "#8a6a7a", roofShade: "#2a1a24", window: "#ffe6b0" }, r, { snow: "#ffffff" });
      torii(g, 560, h - 50, 0.4, { post: "#d8433a", shade: "#a02a2a", top: "#2b2023" });
      // reflection
      g.save(); g.globalAlpha = 0.25; g.translate(0, (h - 50) * 2); g.scale(1, -1);
      house(g, 640, h - 52, 54, 22, { wall: "#f6f0e8", wallShade: "#d8d0c8", wood: "#c2343a", roof: "#5a3a4a", roofLight: "#8a6a7a", roofShade: "#2a1a24" }, r);
      g.restore();
      g.save(); g.globalCompositeOperation = "source-atop"; g.fillStyle = rgba("#eaf4fc", 0.15); g.fillRect(0, 0, TILE, h); g.restore();
    } },
    { id: "near", h: 300, p: 0.55, dy: 0, paint(g, w, h, r) {
      const base = h - 4;
      const pal = { dark: "#2f5a6e", mid: "#46788e", trunk: "#3a2e2e" };
      for (const [x, s] of [[60, 1.5], [150, 1.1], [520, 1.7], [610, 1.2], [960, 1.4], [1210, 1.6]]) rep(x, 60, (xx, r) => pine(g, xx, base, s, pal, "#ffffff"));
      // frosted reeds
      for (let i = 0; i < 160; i += 1) {
        const x = r() * TILE, hh = 20 + r() * 40;
        rep(x, 6, (xx, r) => { g.strokeStyle = r() < 0.5 ? "#a8c8d8" : "#d8ecf6"; g.lineWidth = 1.5; g.beginPath(); g.moveTo(xx, base); g.quadraticCurveTo(xx + 3, base - hh * 0.6, xx + 6 * (r() - 0.3), base - hh); g.stroke(); });
      }
      const stone = { stone: "#c6d2dc", stoneShade: "#8a9cae", glow: "#ffe8b0", snowCap: "#ffffff" };
      for (const lx of [300, 820, 1100]) rep(lx, 25, (xx, r) => stoneLantern(g, xx, base, 1, stone, true));
      // fox statues on plinths
      for (const fx of [380, 760]) rep(fx, 20, (xx, r) => {
        g.fillStyle = "#9aa8b6"; g.fillRect(xx - 12, base - 16, 24, 16);
        g.fillStyle = "#f4f6fa"; g.beginPath(); g.ellipse(xx, base - 28, 8, 12, 0, 0, TAU); g.fill();
        g.beginPath(); g.arc(xx, base - 44, 6.5, 0, TAU); g.fill();
        g.beginPath(); g.moveTo(xx - 6, base - 46); g.lineTo(xx - 4, base - 56); g.lineTo(xx - 1, base - 48); g.fill();
        g.beginPath(); g.moveTo(xx + 6, base - 46); g.lineTo(xx + 4, base - 56); g.lineTo(xx + 1, base - 48); g.fill();
        g.fillStyle = "#d8433a"; g.fillRect(xx - 6, base - 38, 12, 3);
        g.fillStyle = "#c8d4e0"; g.beginPath(); g.ellipse(xx + 10, base - 22, 4, 10, 0.5, 0, TAU); g.fill();
      });
      g.fillStyle = "#ffffff"; for (let x = 0; x < TILE; x += 12) { g.beginPath(); g.ellipse(x, base - 2, 14, 5 + r() * 3, 0, Math.PI, TAU); g.fill(); }
      g.save(); g.globalCompositeOperation = "source-atop"; g.fillStyle = rgba("#e6f2fc", 0.2); g.fillRect(0, 0, TILE, h); g.restore();
    } },
    { id: "ground", h: 160, p: 1, dy: 160, under: true, fill: "#7aa8cc", paint(g, w, h, r) {
      const ig = g.createLinearGradient(0, 0, 0, h); ig.addColorStop(0, "#e8f6ff"); ig.addColorStop(0.35, "#b8daf2"); ig.addColorStop(1, "#7aa8cc");
      g.fillStyle = ig; g.fillRect(0, 0, TILE, h);
      g.fillStyle = "#ffffff"; for (let x = 0; x < TILE; x += 10) { g.beginPath(); g.ellipse(x, 6, 12, 6 + Math.sin(x) * 2, 0, 0, TAU); g.fill(); }
      g.strokeStyle = rgba("#ffffff", 0.85); g.lineWidth = 1;
      for (let i = 0; i < 26; i += 1) { let x = r() * TILE, y = 30 + r() * (h - 40); g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 4; k += 1) { x += 8 + r() * 14; y += (r() - 0.5) * 10; g.lineTo(x, y); } g.stroke(); }
      for (let i = 0; i < 70; i += 1) { g.fillStyle = rgba("#ffffff", 0.3 + r() * 0.5); g.fillRect(r() * TILE, 24 + r() * (h - 30), 10 + r() * 40, 1.2); }
    } },
  ],
};

THEMES.spire = {
  sky: [[0, "#070620"], [0.45, "#1c1852"], [0.8, "#3f3488"], [1, "#7a64c0"]],
  moon: { x: 0.72, y: 0.2, r: 62 },
  stars: 140,
  particles: { kind: "firefly", n: 0, low: 0, fireflies: 22, cols: ["#ffe9a0", "#a8e0ff"], shooting: true },
  layers: [
    { id: "clouds", h: 420, p: 0.02, dy: -200, drift: 2, paint(g, w, h, r) {
      const pal = { light: "#8a86c8", base: "#4a4490", shade: "#2a2460", lx: -0.3, rim: "#e8e6ff" };
      for (let i = 0; i < 6; i += 1) {
        const x = (i + r() * 0.5) * (TILE / 6), cw = 160 + r() * 200, ch = 26 + r() * 30;
        const y = h - 30 - r() * 260;
        rep(x, cw, (xx) => cloud(g, xx, y, cw, ch, pal, rng(i * 23 + 9)));
      }
    } },
    { id: "far", h: 360, p: 0.06, dy: -40, paint(g, w, h, r) {
      range(g, { seed: 91, freqs: [2, 3, 5, 8], base: h - 40, amp: 50, bottom: h, mid: "#2a2462", lit: "#4a44a0", shadow: "#1a1648", foot: "#4a3c8a", rim: "#c8c4ff", haze: "#5a4aa0", hazeBottom: 0.7, rough: 0.08 });
      // the Moonspire: a tall slender tower with floating stones
      const sx = 880;
      g.fillStyle = "#3a3478"; g.beginPath(); g.moveTo(sx - 26, h - 60); g.lineTo(sx - 10, 30); g.lineTo(sx, 8); g.lineTo(sx + 10, 30); g.lineTo(sx + 26, h - 60); g.fill();
      g.fillStyle = "#5a54a8"; g.beginPath(); g.moveTo(sx - 26, h - 60); g.lineTo(sx - 10, 30); g.lineTo(sx, 8); g.lineTo(sx - 4, h - 60); g.fill();
      for (let k = 0; k < 7; k += 1) { g.fillStyle = "#ffe9a0"; g.fillRect(sx - 3, 60 + k * 36, 6, 8); glowDot(g, sx, 64 + k * 36, 16, "#ffe9a0", 0.5); }
      glowDot(g, sx, 12, 40, "#e8e0ff", 0.7);
      for (let k = 0; k < 8; k += 1) {
        const a = k / 8 * TAU, fx = sx + Math.cos(a) * (60 + k * 6), fy = 80 + k * 22 + Math.sin(a) * 10;
        g.fillStyle = "#4a4490"; g.beginPath(); g.moveTo(fx - 9, fy); g.lineTo(fx + 9, fy); g.lineTo(fx + 3, fy + 10); g.lineTo(fx - 4, fy + 8); g.fill();
        g.fillStyle = "#9a94e0"; g.fillRect(fx - 9, fy - 1, 18, 2);
      }
    } },
    { id: "mid", h: 300, p: 0.22, dy: -10, paint(g, w, h, r) {
      // floating islands with tiny shrines
      const isl = (x, y, s, o) => {
        moonIsle(g, x, y, s, o);
        clump(g, x - 30 * s, y - 14 * s, 14 * s, { dark: "#24406a", mid: "#2f5a8a", light: "#5a8ac0" }, r, { n: 5 });
        torii(g, x + 18 * s, y, 0.38 * s, { post: "#c84a5a", shade: "#8a2a3a", top: "#1a1430" });
        glowDot(g, x + 40 * s, y - 10 * s, 14, "#ffe9a0", 0.7);
      };
      isl(200, h - 170, 1, { haze: 0.3 }); isl(520, h - 110, 0.7, { haze: 0.45 }); isl(1040, h - 200, 1.2, { haze: 0.2 });
      const ys = range(g, { seed: 97, freqs: [3, 5, 7], base: h - 20, amp: 30, bottom: h, mid: "#241e58", lit: "#3a3482", shadow: "#16123e", foot: "#2a2262", rim: "#b8b4ff", rough: 0.1 });
      void ys;
      g.save(); g.globalCompositeOperation = "source-atop"; g.fillStyle = rgba("#4a3c90", 0.25); g.fillRect(0, 0, TILE, h); g.restore();
    } },
    { id: "near", h: 300, p: 0.55, dy: 0, paint(g, w, h, r) {
      const base = h - 4;
      // moonlit rocks, stone stairs, glowing flowers
      for (let i = 0; i < 12; i += 1) {
        const x = r() * TILE, rw = 30 + r() * 50, rh = 20 + r() * 40;
        rep(x, rw, (xx, r) => {
          g.fillStyle = "#1c1844"; g.beginPath(); g.moveTo(xx - rw / 2, base); g.lineTo(xx - rw * 0.35, base - rh); g.lineTo(xx + rw * 0.2, base - rh * 1.1); g.lineTo(xx + rw / 2, base); g.fill();
          g.strokeStyle = "#d8d4ff"; g.lineWidth = 1.6; g.beginPath(); g.moveTo(xx - rw * 0.35, base - rh); g.lineTo(xx + rw * 0.2, base - rh * 1.1); g.stroke();
        });
      }
      const blue = { dark: "#1a2f5a", mid: "#24467a", light: "#3a6aa8", spark: "#9ad0ff" };
      for (const x of [120, 700, 1100]) rep(x, 80, (xx, r) => tree(g, xx, base, 1.3, { ...blue, trunk: "#2a2040", trunkShade: "#1a1430" }, rng(x)));
      const stone = { stone: "#5a5a8a", stoneShade: "#3a3a64", glow: "#ffe9a0" };
      for (const lx of [330, 560, 920]) rep(lx, 25, (xx, r) => stoneLantern(g, xx, base, 1.05, stone, true));
      for (let i = 0; i < 70; i += 1) { const x = r() * TILE; rep(x, 6, (xx, r) => { glowDot(g, xx, base - 4 - r() * 8, 7, i % 2 ? "#8ad0ff" : "#c8a0ff", 0.8); g.fillStyle = "#e8f6ff"; g.fillRect(xx - 1, base - 6 - r() * 6, 2, 2); }); }
      grassTufts(g, base - 4, base, 100, ["#2a3a6a", "#3a5a8a"], r, 10);
    } },
    { id: "ground", h: 160, p: 1, dy: 160, under: true, fill: "#0e0c2a", paint(g, w, h, r) {
      const ag = g.createLinearGradient(0, 0, 0, h); ag.addColorStop(0, "#3a3080"); ag.addColorStop(0.5, "#1e1a50"); ag.addColorStop(1, "#0e0c2a");
      g.fillStyle = ag; g.fillRect(0, 0, TILE, h);
      const pal = { light: "#b8b0f0", base: "#6a60b8", shade: "#2a2460", lx: 0 };
      for (let i = 0; i < 10; i += 1) {
        const x = (i + r()) * (TILE / 10), y = 60 + r() * 50, cw = 200 + r() * 100;
        rep(x, cw, (xx) => cloud(g, xx, y, cw, 26, pal, rng(i + 200)));
      }
      for (let i = 0; i < 60; i += 1) { g.fillStyle = rgba("#ffffff", 0.4 + r() * 0.6); g.fillRect(r() * TILE, 90 + r() * 70, 1.5, 1.5); }
    } },
  ],
};

THEMES.guild = {
  interior: true,
  sky: [[0, "#1a100c"], [1, "#2a1a12"]],
  particles: { kind: "dust", n: 18, low: 6, cols: ["#ffd9a0"] },
  layers: [
    { id: "window", h: 560, p: 0.25, dy: -40, paint(g, w, h, r) {
      // what the round windows look onto: a dusk village (seen through openings in the wall layer)
      const sg = g.createLinearGradient(0, 0, 0, h); sg.addColorStop(0, "#2a2460"); sg.addColorStop(0.5, "#b5679a"); sg.addColorStop(0.8, "#ffb07a"); sg.addColorStop(1, "#ffd8a0");
      g.fillStyle = sg; g.fillRect(0, 0, TILE, h);
      range(g, { seed: 5, freqs: [2, 3, 5], base: h - 110, amp: 50, bottom: h, mid: "#8a5f88", lit: "#c88a98", shadow: "#6a4a78", haze: "#f6b090", hazeBottom: 0.6 });
      const hp = { wall: "#3a2a3a", wallShade: "#2a1e2c", wood: "#1a1018", roof: "#2a1e2c", roofLight: "#4a3448", roofShade: "#000000", window: "#ffd56a" };
      for (let x = 20; x < TILE; x += 70) house(g, x, h - 60 - r() * 20, 40, 18, hp, r, { lit: true });
    } },
    { id: "wall", h: 760, p: 1, dy: 0, paint(g, w, h, r) {
      const base = h;
      // plaster + timber wall
      const wg = g.createLinearGradient(0, 0, 0, h); wg.addColorStop(0, "#5a3a2a"); wg.addColorStop(0.5, "#8a6040"); wg.addColorStop(1, "#6a4630");
      g.fillStyle = wg; g.fillRect(0, 0, TILE, h);
      const bay = 160;
      for (let bx = 0; bx < TILE; bx += bay) {
        const k = (bx / bay) % 4;
        // shoji panel glowing warm, or a round window, or a scroll alcove
        if (k === 0 || k === 2) {
          const sx = bx + 22, sw = bay - 44, sy = base - 300, sh = 220;
          const sg = g.createLinearGradient(0, sy, 0, sy + sh); sg.addColorStop(0, "#ffe9c0"); sg.addColorStop(1, "#ffc98a");
          g.fillStyle = sg; g.fillRect(sx, sy, sw, sh);
          g.fillStyle = "#4a2e1e";
          for (let i = 0; i <= 4; i += 1) g.fillRect(sx + (sw * i) / 4 - 1.5, sy, 3, sh);
          for (let j = 0; j <= 6; j += 1) g.fillRect(sx, sy + (sh * j) / 6 - 1.5, sw, 3);
          g.strokeStyle = "#3a2216"; g.lineWidth = 5; g.strokeRect(sx, sy, sw, sh);
        } else if (k === 1) {
          // marumado (round window) - punched out so the dusk layer shows through
          g.save(); g.globalCompositeOperation = "destination-out"; g.beginPath(); g.arc(bx + bay / 2, base - 210, 52, 0, TAU); g.fill(); g.restore();
          g.strokeStyle = "#3a2216"; g.lineWidth = 7; g.beginPath(); g.arc(bx + bay / 2, base - 210, 52, 0, TAU); g.stroke();
          g.strokeStyle = "#2a1810"; g.lineWidth = 2; for (const dx of [-17, 0, 17]) { g.beginPath(); g.moveTo(bx + bay / 2 + dx, base - 262); g.lineTo(bx + bay / 2 + dx, base - 158); g.stroke(); }
        } else {
          // hanging scroll + shelf with sake bottles
          g.fillStyle = "#e8dcc0"; g.fillRect(bx + bay / 2 - 22, base - 330, 44, 130);
          g.fillStyle = "#2a1c14"; g.fillRect(bx + bay / 2 - 26, base - 334, 52, 6); g.fillRect(bx + bay / 2 - 26, base - 202, 52, 6);
          g.strokeStyle = "#2a1c14"; g.lineWidth = 3; g.lineCap = "round";
          g.beginPath(); g.moveTo(bx + bay / 2 - 4, base - 310); g.quadraticCurveTo(bx + bay / 2 + 8, base - 290, bx + bay / 2 - 2, base - 270); g.moveTo(bx + bay / 2 - 10, base - 260); g.lineTo(bx + bay / 2 + 10, base - 245); g.stroke();
          g.fillStyle = "#c2343a"; g.fillRect(bx + bay / 2 + 6, base - 232, 8, 8);
          g.fillStyle = "#5a3a24"; g.fillRect(bx + 14, base - 150, bay - 28, 6);
          for (let i = 0; i < 5; i += 1) { const cx = bx + 26 + i * 24; g.fillStyle = ["#e8e0d0", "#4a6a5a", "#a8442c", "#e8e0d0", "#2a3a5a"][i]; g.beginPath(); g.ellipse(cx, base - 166, 8, 11, 0, 0, TAU); g.fill(); g.fillRect(cx - 3, base - 184, 6, 8); g.fillStyle = rgba("#ffffff", 0.4); g.fillRect(cx - 5, base - 172, 2, 8); }
        }
        // timber posts
        g.fillStyle = "#6a1418"; g.fillRect(bx - 7, 0, 14, h);
        g.fillStyle = "#d8403a"; g.fillRect(bx - 7, 0, 4, h);
        g.fillStyle = "#3a080c"; g.fillRect(bx + 3, 0, 4, h);
        g.fillStyle = "#e8b44a"; g.fillRect(bx - 8, base - 412, 16, 5); g.fillRect(bx - 8, base - 92, 16, 4); g.fillRect(bx - 8, base - 6, 16, 3);
      }
      // ceiling beams + wainscot
      g.fillStyle = "#2a1810"; g.fillRect(0, base - 410, TILE, 18); g.fillRect(0, base - 90, TILE, 8);
      g.fillStyle = "#e8b44a"; g.fillRect(0, base - 392, TILE, 2.5); g.fillRect(0, base - 411, TILE, 1.6); g.fillStyle = "#14080a"; g.fillRect(0, base - 90, TILE, 2);
      g.fillStyle = "#e8b44a"; g.fillRect(0, base - 82, TILE, 1.6);
      g.fillStyle = "#4a2e1e"; g.fillRect(0, base - 82, TILE, 82);
      for (let x = 0; x < TILE; x += 40) { g.fillStyle = "#3a2216"; g.fillRect(x, base - 82, 3, 82); }
      g.fillStyle = "#1a0e08"; g.fillRect(0, 0, TILE, base - 410);
      for (let x = 30; x < TILE; x += 120) { g.fillStyle = "#2e1a10"; g.fillRect(x, 0, 18, base - 400); }
      // noren curtain over every 4th bay
      for (let bx = 0; bx < TILE; bx += bay * 4) {
        for (let i = 0; i < 4; i += 1) { g.fillStyle = i % 2 ? "#2a3a6a" : "#24335e"; g.fillRect(bx + bay * 3 + 20 + i * 30, base - 392, 28, 70); }
        g.fillStyle = "#e8b44a"; g.beginPath(); g.arc(bx + bay * 3 + 80, base - 360, 14, 0, TAU); g.fill();
        g.fillStyle = "#2a3a6a"; g.beginPath(); g.arc(bx + bay * 3 + 80, base - 360, 8, 0, TAU); g.fill();
      }
      // hanging paper lanterns (glow added live in front pass)
      for (const lx of [400, 720, 880, 1040, 1180]) {
        g.strokeStyle = "#1a0e08"; g.lineWidth = 2; g.beginPath(); g.moveTo(lx, base - 392); g.lineTo(lx, base - 350); g.stroke();
        glowDot(g, lx, base - 330, 70, "#ffb050", 0.45);
        g.fillStyle = "#e84a3a"; g.beginPath(); g.ellipse(lx, base - 330, 14, 19, 0, 0, TAU); g.fill();
        g.fillStyle = "#ffb06a"; g.beginPath(); g.ellipse(lx - 3, base - 332, 6, 14, 0, 0, TAU); g.fill();
        g.fillStyle = "#e8b44a"; g.fillRect(lx - 8, base - 350, 16, 3.5); g.fillRect(lx - 8, base - 312, 16, 3.5); g.strokeStyle = "#e8b44a"; g.lineWidth = 1.4; g.beginPath(); g.moveTo(lx, base - 308); g.lineTo(lx, base - 296); g.stroke(); g.strokeStyle = "#1a0c10"; g.lineWidth = 1.5; g.beginPath(); g.ellipse(lx, base - 330, 14, 19, 0, 0, TAU); g.stroke();
      }
      // floor shading line
      g.fillStyle = rgba("#000000", 0.35); g.fillRect(0, base - 6, TILE, 6);
    } },
    { id: "ground", h: 160, p: 1, dy: 160, under: true, fill: "#2a1a10", paint(g, w, h) {
      for (let y = 0; y < h; y += 16) { g.fillStyle = y % 32 ? "#6a4428" : "#5a3a22"; g.fillRect(0, y, TILE, 15); g.fillStyle = "#3a2414"; g.fillRect(0, y + 15, TILE, 1); }
      for (let x = 0; x < TILE; x += 90) for (let y = 0; y < h; y += 16) { g.fillStyle = "#3a2414"; g.fillRect(x + ((y / 16) % 2) * 45, y, 1, 15); }
      const sh = g.createLinearGradient(0, 0, 0, h); sh.addColorStop(0, rgba("#ffc070", 0.15)); sh.addColorStop(1, rgba("#000000", 0.4)); g.fillStyle = sh; g.fillRect(0, 0, TILE, h);
    } },
  ],
};


// ================================================================ extra detail pass
// Landmarks, mid-distance set pieces, foreground props and top-edge "fringe" framing per world.

function hazeOver(g, h, col, top = 0.15, bottom = 0.4) {
  g.save(); g.globalCompositeOperation = "source-atop";
  const hz = g.createLinearGradient(0, 0, 0, h); hz.addColorStop(0, rgba(col, top)); hz.addColorStop(1, rgba(col, bottom));
  g.fillStyle = hz; g.fillRect(0, 0, TILE, h); g.restore();
}

function cirrus(g, x, y, w, col, a, r) {
  g.strokeStyle = rgba(col, a); g.lineCap = "round";
  for (let i = 0; i < 7; i += 1) {
    const yy = y + (r() - 0.5) * 14, ww = w * (0.4 + r() * 0.6), xx = x + (r() - 0.5) * w * 0.4;
    g.lineWidth = 1.5 + r() * 3.5;
    g.beginPath(); g.moveTo(xx - ww / 2, yy + 4); g.quadraticCurveTo(xx, yy - 6, xx + ww / 2, yy - 2); g.stroke();
  }
}

function bamboo(g, x, baseY, h, pal, r) {
  const n = 5 + Math.floor(r() * 4);
  for (let i = 0; i < n; i += 1) {
    const bx = x + (r() - 0.5) * 40, bh = h * (0.7 + r() * 0.4), lean = (r() - 0.5) * 10;
    g.strokeStyle = i % 2 ? pal.stalk : pal.stalkDark; g.lineWidth = 3 + r() * 2; g.lineCap = "butt";
    g.beginPath(); g.moveTo(bx, baseY); g.quadraticCurveTo(bx + lean * 0.3, baseY - bh * 0.5, bx + lean, baseY - bh); g.stroke();
    g.fillStyle = pal.node;
    for (let k = 1; k < 7; k += 1) { const u = k / 7; g.fillRect(bx + lean * u * u - 2.5, baseY - bh * u, 5, 1.5); }
    g.fillStyle = r() < 0.5 ? pal.leaf : pal.leafLight;
    for (let k = 0; k < 9; k += 1) {
      const u = 0.45 + r() * 0.55, lx = bx + lean * u * u, ly = baseY - bh * u, dir = r() < 0.5 ? -1 : 1;
      g.save(); g.translate(lx, ly); g.rotate(dir * (0.3 + r() * 0.6));
      g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(dir * 7, -2.5, dir * 16, 0); g.quadraticCurveTo(dir * 7, 2.5, 0, 0); g.fill(); g.restore();
    }
  }
}

function taikoBridge(g, x, y, w, pal) {
  const h = w * 0.28;
  g.strokeStyle = pal.rail; g.lineWidth = 5; g.beginPath(); g.moveTo(x - w / 2, y); g.quadraticCurveTo(x, y - h * 2, x + w / 2, y); g.stroke();
  g.strokeStyle = pal.deck; g.lineWidth = 3; g.beginPath(); g.moveTo(x - w / 2, y - 12); g.quadraticCurveTo(x, y - 12 - h * 2, x + w / 2, y - 12); g.stroke();
  g.fillStyle = pal.rail;
  for (let i = 0; i <= 8; i += 1) { const u = i / 8, px = x - w / 2 + w * u, py = y - h * 4 * u * (1 - u); g.fillRect(px - 1.5, py - 13, 3, 13); if (i === 0 || i === 8 || i === 4) { g.fillStyle = pal.cap; g.beginPath(); g.arc(px, py - 15, 2.6, 0, TAU); g.fill(); g.fillStyle = pal.rail; } }
  g.strokeStyle = rgba(pal.rail, 0.35); g.lineWidth = 4; g.beginPath(); g.moveTo(x - w / 2, y + 6); g.quadraticCurveTo(x, y + 6 + h * 1.6, x + w / 2, y + 6); g.stroke();
}

function nobori(g, x, baseY, h, col, r) {
  g.fillStyle = "#3a2a22"; g.fillRect(x - 1, baseY - h, 2, h);
  g.fillStyle = col; g.fillRect(x + 1, baseY - h + 3, h * 0.22, h * 0.62);
  g.fillStyle = rgba("#ffffff", 0.8); for (let k = 0; k < 3; k += 1) g.fillRect(x + 4, baseY - h + 10 + k * h * 0.16, h * 0.12, 2);
  g.fillStyle = rgba("#000000", 0.15); g.fillRect(x + 1 + h * 0.15, baseY - h + 3, h * 0.07, h * 0.62);
  void r;
}

function minka(g, x, baseY, w, h, pal, opts = {}) {
  // farmhouse with a deep thatched roof
  g.fillStyle = pal.wall; g.fillRect(x - w / 2, baseY - h, w, h);
  g.fillStyle = pal.wallShade; g.fillRect(x + w * 0.1, baseY - h, w * 0.4, h);
  g.fillStyle = pal.wood; for (let i = 0; i <= 4; i += 1) g.fillRect(x - w / 2 + (w * i) / 4 - 1.5, baseY - h, 3, h); g.fillRect(x - w / 2, baseY - h, w, 3);
  if (opts.lit) { g.fillStyle = pal.window; g.fillRect(x - w * 0.4, baseY - h * 0.7, w * 0.25, h * 0.45); g.fillRect(x + w * 0.15, baseY - h * 0.7, w * 0.25, h * 0.45); glowDot(g, x, baseY - h * 0.5, w * 0.7, pal.window, 0.25); }
  const th = h * 1.5;
  g.fillStyle = pal.thatch;
  g.beginPath(); g.moveTo(x - w * 0.7, baseY - h + 6); g.lineTo(x - w * 0.22, baseY - h - th); g.lineTo(x + w * 0.22, baseY - h - th); g.lineTo(x + w * 0.7, baseY - h + 6); g.closePath(); g.fill();
  g.fillStyle = pal.thatchLight;
  g.beginPath(); g.moveTo(x - w * 0.7, baseY - h + 6); g.lineTo(x - w * 0.22, baseY - h - th); g.lineTo(x - w * 0.05, baseY - h - th); g.lineTo(x - w * 0.4, baseY - h + 6); g.closePath(); g.fill();
  g.strokeStyle = rgba(pal.thatchDark, 0.6); g.lineWidth = 1;
  for (let k = 0; k < 14; k += 1) { const u = k / 14; g.beginPath(); g.moveTo(x - w * 0.7 + w * 1.4 * u, baseY - h + 6); g.lineTo(x - w * 0.22 + w * 0.44 * u, baseY - h - th + 4); g.stroke(); }
  g.fillStyle = pal.thatchDark; g.fillRect(x - w * 0.24, baseY - h - th - 4, w * 0.48, 6);
  g.fillStyle = pal.thatchDark; g.fillRect(x - w * 0.7, baseY - h + 3, w * 1.4, 4);
  if (opts.hoshigaki) {
    for (let s = 0; s < 4; s += 1) {
      const sx = x - w * 0.35 + s * w * 0.23;
      g.strokeStyle = "#5a3a22"; g.lineWidth = 0.8; g.beginPath(); g.moveTo(sx, baseY - h + 6); g.lineTo(sx, baseY - h + 30); g.stroke();
      g.fillStyle = "#e8642c"; for (let k = 0; k < 5; k += 1) { g.beginPath(); g.ellipse(sx, baseY - h + 10 + k * 4.4, 2.2, 2.5, 0, 0, TAU); g.fill(); }
    }
  }
  if (opts.snow) { g.fillStyle = opts.snow; g.beginPath(); g.moveTo(x - w * 0.22, baseY - h - th); g.lineTo(x + w * 0.22, baseY - h - th); g.lineTo(x + w * 0.5, baseY - h - th * 0.35); g.quadraticCurveTo(x, baseY - h - th * 0.55, x - w * 0.55, baseY - h - th * 0.3); g.fill(); }
}

function waterWheel(g, x, y, R, pal, r) {
  g.strokeStyle = pal.wood; g.lineWidth = 4; g.beginPath(); g.arc(x, y, R, 0, TAU); g.stroke();
  g.lineWidth = 2; g.beginPath(); g.arc(x, y, R * 0.55, 0, TAU); g.stroke();
  for (let i = 0; i < 12; i += 1) { const a = (i / 12) * TAU; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * R, y + Math.sin(a) * R); g.stroke(); g.fillStyle = pal.wood; g.fillRect(x + Math.cos(a) * R - 4, y + Math.sin(a) * R - 4, 8, 8); }
  g.fillStyle = pal.dark; g.beginPath(); g.arc(x, y, 5, 0, TAU); g.fill();
  g.fillStyle = rgba("#bfe6ff", 0.7); for (let i = 0; i < 10; i += 1) g.fillRect(x - R - 4 + r() * 10, y - R * 0.4 + i * R * 0.14, 2, 6);
  void r;
}

function jizo(g, x, baseY, s, pal) {
  g.fillStyle = pal.stoneShade; g.fillRect(x - 9 * s, baseY - 5 * s, 18 * s, 5 * s);
  g.fillStyle = pal.stone; g.beginPath(); g.ellipse(x, baseY - 15 * s, 7 * s, 11 * s, 0, 0, TAU); g.fill();
  g.beginPath(); g.arc(x, baseY - 29 * s, 6 * s, 0, TAU); g.fill();
  g.fillStyle = "#d8433a"; g.beginPath(); g.moveTo(x - 7 * s, baseY - 23 * s); g.lineTo(x + 7 * s, baseY - 23 * s); g.lineTo(x, baseY - 13 * s); g.fill();
  g.fillStyle = pal.stoneShade; g.fillRect(x - 2 * s, baseY - 30 * s, 1.2 * s, 1 * s); g.fillRect(x + 1 * s, baseY - 30 * s, 1.2 * s, 1 * s);
  g.fillStyle = rgba("#ffffff", 0.3); g.fillRect(x - 5 * s, baseY - 22 * s, 2 * s, 12 * s);
  if (pal.snow) { g.fillStyle = pal.snow; g.beginPath(); g.ellipse(x, baseY - 34 * s, 6.5 * s, 2.6 * s, 0, Math.PI, TAU); g.fill(); g.fillRect(x - 6 * s, baseY - 34.5 * s, 12 * s, 1.5 * s); }
}

function crystal(g, x, baseY, s, col, light) {
  for (const [dx, hh, w, tilt] of [[0, 30, 7, 0], [-8, 20, 5, -0.35], [8, 18, 5, 0.4], [-3, 12, 4, -0.1]]) {
    g.save(); g.translate(x + dx * s, baseY); g.rotate(tilt);
    g.fillStyle = col; g.beginPath(); g.moveTo(-w * s, 0); g.lineTo(-w * s, -hh * s * 0.75); g.lineTo(0, -hh * s); g.lineTo(w * s, -hh * s * 0.75); g.lineTo(w * s, 0); g.fill();
    g.fillStyle = light; g.beginPath(); g.moveTo(-w * s, 0); g.lineTo(-w * s, -hh * s * 0.75); g.lineTo(0, -hh * s); g.lineTo(0, 0); g.fill();
    g.restore();
  }
  glowDot(g, x, baseY - 14 * s, 30 * s, col, 0.45);
}

function steam(g, x, y, w, col, r) {
  for (let i = 0; i < 6; i += 1) {
    const sx = x + (r() - 0.5) * w, sy = y - i * 9 - r() * 6, rad = 6 + i * 3;
    g.fillStyle = rgba(col, 0.16 - i * 0.02); g.beginPath(); g.arc(sx, sy, rad, 0, TAU); g.fill();
  }
}

function stairs(g, x0, y0, x1, y1, steps, pal) {
  for (let i = 0; i < steps; i += 1) {
    const u = i / steps, v = (i + 1) / steps;
    const ax = x0 + (x1 - x0) * u, ay = y0 + (y1 - y0) * u, bx = x0 + (x1 - x0) * v, by = y0 + (y1 - y0) * v;
    g.fillStyle = pal.riser; g.fillRect(Math.min(ax, bx), by, Math.abs(bx - ax) + 18, ay - by);
    g.fillStyle = pal.tread; g.fillRect(Math.min(ax, bx), by, Math.abs(bx - ax) + 18, 2);
  }
}

function skyLantern(g, x, y, s) {
  glowDot(g, x, y, 18 * s, "#ffc070", 0.55);
  g.fillStyle = "#ffcf80"; g.beginPath(); g.moveTo(x - 5 * s, y - 7 * s); g.lineTo(x + 5 * s, y - 7 * s); g.lineTo(x + 4 * s, y + 6 * s); g.lineTo(x - 4 * s, y + 6 * s); g.fill();
  g.fillStyle = "#fff2c8"; g.fillRect(x - 2 * s, y - 2 * s, 4 * s, 6 * s);
}

function komodaru(g, x, baseY, s, label) {
  g.fillStyle = "#e8dcc0"; g.beginPath(); g.ellipse(x, baseY - 15 * s, 14 * s, 15 * s, 0, 0, TAU); g.fill();
  g.fillStyle = "#cbbd9e"; g.fillRect(x + 3 * s, baseY - 29 * s, 10 * s, 28 * s);
  g.strokeStyle = "#7a5a3a"; g.lineWidth = 1.5 * s;
  for (const yy of [-26, -15, -4]) { g.beginPath(); g.moveTo(x - 13 * s, baseY + yy * s); g.lineTo(x + 13 * s, baseY + yy * s); g.stroke(); }
  g.fillStyle = label; g.fillRect(x - 7 * s, baseY - 23 * s, 14 * s, 14 * s);
  g.fillStyle = "#f4ecd8"; g.fillRect(x - 1.5 * s, baseY - 21 * s, 3 * s, 10 * s); g.fillRect(x - 5 * s, baseY - 17 * s, 10 * s, 2 * s);
}

function fringeBranch(g, x, len, dir, pal, r, flowers) {
  // a branch reaching in from the top edge with cel-shaded blossom/leaf clumps
  g.strokeStyle = pal.trunk; g.lineCap = "round";
  g.lineWidth = 7; g.beginPath(); g.moveTo(x, -4); g.quadraticCurveTo(x + dir * len * 0.4, 30, x + dir * len, 22 + r() * 14); g.stroke();
  g.lineWidth = 3;
  for (let k = 0; k < 3; k += 1) { const u = 0.3 + k * 0.22, bx = x + dir * len * u, by = 16 + u * 18; g.beginPath(); g.moveTo(bx, by); g.quadraticCurveTo(bx + dir * 14, by + 12, bx + dir * (18 + r() * 14), by + 22 + r() * 12); g.stroke(); }
  for (let k = 0; k < 18; k += 1) { const u = 0.08 + r() * 0.95; clump(g, x + dir * len * u + (r() - 0.5) * 26, 12 + u * 24 + r() * 30, 11 + r() * 10, pal, r, { n: 6 }); }
  if (flowers) flowers(r);
}

// ---------------------------------------------------------------- per-world additions
const EXTRA = {};

EXTRA.clover = {
  sky: { id: "high", h: 380, p: 0.01, dy: -260, drift: 1.5, paint(g, w, h, r) {
    for (let i = 0; i < 9; i += 1) { const x = r() * TILE, y = 40 + r() * (h - 120); rep(x, 160, (xx, rr) => cirrus(g, xx, y, 200 + rr() * 160, "#ffffff", 0.35, rr)); }
    const pal = { light: "#ffffff", base: "#eef2ff", shade: "#c2cbee", lx: 0.25 };
    for (let i = 0; i < 8; i += 1) { const x = r() * TILE, y = h - 30 - r() * 120, cw = 60 + r() * 70; rep(x, cw, (xx, rr) => cloud(g, xx, y, cw, cw * 0.3, pal, rr)); }
  } },
  mid2: { id: "mid2", h: 300, p: 0.34, dy: -6, paint(g, w, h, r) {
    // landmark: a hill shrine reached by a tunnel of vermilion torii, with a giant sacred camphor
    const n = pnoise(301, [1, 2, 3, 5]);
    g.fillStyle = "#6aa860"; g.beginPath(); g.moveTo(0, h);
    for (let x = 0; x <= TILE; x += 8) g.lineTo(x, h - 60 - Math.max(0, Math.sin((x / TILE) * TAU - 0.6)) * 120 - n(x) * 18);
    g.lineTo(TILE, h); g.fill();
    const tree2 = { dark: "#3f7f50", mid: "#56995c", light: "#86c072", spark: "#bfe6a0" };
    for (let i = 0; i < 90; i += 1) { const x = r() * TILE, top = h - 60 - Math.max(0, Math.sin((x / TILE) * TAU - 0.6)) * 120 - n(x) * 18; rep(x, 26, (xx, rr) => clump(g, xx, top + 8 + rr() * 26, 10 + rr() * 9, tree2, rr, { n: 5 })); }
    // senbon torii climbing the hill
    for (let i = 0; i < 14; i += 1) { const u = i / 13, tx = 200 + u * 140, ty = h - 40 - u * 120; torii(g, tx, ty, 0.24 + (1 - u) * 0.08, { post: "#e0483a", shade: "#a8302a", top: "#2b2023" }); }
    house(g, 360, h - 168, 52, 20, { wall: "#f4ead8", wallShade: "#d8ccb8", wood: "#c2343a", roof: "#3e4a6a", roofLight: "#6a7aa4", roofShade: "#202840", window: "#ffe9b0" }, r);
    // sacred tree with shimenawa
    rep(470, 80, (xx, rr) => { tree(g, xx, h - 150, 1.0, { dark: "#2f6f45", mid: "#45905a", light: "#7cbc6e", spark: "#c8f0a8", trunk: "#5a3e30", trunkShade: "#3e2a20" }, rr); g.strokeStyle = "#e8d6a0"; g.lineWidth = 3; g.beginPath(); g.moveTo(xx - 9, h - 182); g.quadraticCurveTo(xx, h - 176, xx + 9, h - 182); g.stroke(); g.fillStyle = "#ffffff"; g.fillRect(xx - 3, h - 180, 2, 6); g.fillRect(xx + 2, h - 180, 2, 6); });
    // bamboo groves, red bridge over a stream, nobori flags
    const bpal = { stalk: "#7fb86a", stalkDark: "#5e9a56", node: "#3f7a44", leaf: "#4f9a5a", leafLight: "#8fcf7a" };
    for (const bx of [640, 700, 1180]) rep(bx, 40, (xx, rr) => bamboo(g, xx, h - 30, 120, bpal, rr));
    g.fillStyle = "#8cc9ec"; g.fillRect(760, h - 26, 200, 26);
    g.fillStyle = rgba("#ffffff", 0.6); for (let i = 0; i < 12; i += 1) g.fillRect(770 + r() * 170, h - 22 + r() * 18, 14, 1);
    taikoBridge(g, 860, h - 24, 130, { rail: "#d8433a", deck: "#8a4a34", cap: "#e8c060" });
    for (const fx of [1000, 1020, 1040]) nobori(g, fx, h - 30, 46, fx === 1020 ? "#3a6ab0" : "#e0483a", r);
    const hp = { wall: "#f3ead8", wallShade: "#d6cbb8", wood: "#7a5a44", roof: "#4d5d82", roofLight: "#7486b0", roofShade: "#2e3956", window: "#ffe9b0" };
    for (const vx of [1090, 1140]) house(g, vx, h - 30, 42, 20, hp, r);
    hazeOver(g, h, "#d4eaf8", 0.32, 0.18);
  } },
  near(g, w, h, r) {
    const base = h - 4;
    // ema rack, rope fence with shide, paper lantern posts, flower beds
    rep(760, 30, () => { g.fillStyle = "#6a4a34"; g.fillRect(735, base - 40, 4, 40); g.fillRect(781, base - 40, 4, 40); g.fillRect(730, base - 42, 60, 4); g.fillStyle = "#e8cfa0"; for (let i = 0; i < 6; i += 1) { g.beginPath(); g.moveTo(740 + i * 8, base - 36); g.lineTo(746 + i * 8, base - 36); g.lineTo(748 + i * 8, base - 30); g.lineTo(746 + i * 8, base - 24); g.lineTo(740 + i * 8, base - 24); g.fill(); } });
    g.strokeStyle = "#d8c48a"; g.lineWidth = 2.5; g.beginPath(); for (let x = 860; x < 1110; x += 50) { g.moveTo(x, base - 30); g.quadraticCurveTo(x + 25, base - 22, x + 50, base - 30); } g.stroke();
    g.fillStyle = "#5a3a2a"; for (let x = 860; x <= 1110; x += 50) g.fillRect(x - 2, base - 34, 4, 34);
    g.fillStyle = "#ffffff"; for (let x = 885; x < 1110; x += 50) { g.beginPath(); g.moveTo(x - 2, base - 25); g.lineTo(x + 2, base - 25); g.lineTo(x + 4, base - 19); g.lineTo(x, base - 17); g.lineTo(x + 2, base - 12); g.lineTo(x - 2, base - 12); g.fill(); }
    for (const px of [210, 1220]) rep(px, 20, () => { g.fillStyle = "#4a3428"; g.fillRect(px - 2, base - 70, 4, 70); g.fillRect(px - 10, base - 72, 20, 3); glowDot(g, px, base - 60, 26, "#ffd08a", 0.35); g.fillStyle = "#fff4e0"; g.beginPath(); g.ellipse(px, base - 58, 8, 11, 0, 0, TAU); g.fill(); g.fillStyle = "#e0483a"; g.fillRect(px - 8, base - 59, 16, 2); g.fillStyle = "#2b2023"; g.fillRect(px - 5, base - 70, 10, 2); g.fillRect(px - 5, base - 47, 10, 2); });
    for (let i = 0; i < 90; i += 1) { const x = r() * TILE, y = base - 2 - r() * 10; g.fillStyle = ["#ffffff", "#ffe066", "#ff9fbf", "#b8a0ff"][i % 4]; g.beginPath(); g.arc(x, y, 1.8, 0, TAU); g.fill(); }
    g.fillStyle = "#ffc2d6"; for (let i = 0; i < 120; i += 1) { const x = r() * TILE; g.beginPath(); g.ellipse(x, base - 1 - r() * 3, 2.2, 1.2, r() * 3, 0, TAU); g.fill(); }
    hazeOver(g, h, "#cfe6f5", 0.05, 0.0);
  },
  ground(g, w, h, r) {
    for (let i = 0; i < 14; i += 1) { const x = r() * TILE, y = 70 + r() * 70; rep(x, 30, (xx, rr) => { g.fillStyle = "#3f8a5a"; g.beginPath(); g.ellipse(xx, y, 9, 4, 0, 0.3, TAU); g.fill(); if (rr() < 0.4) { g.fillStyle = "#ffb8d0"; g.beginPath(); g.arc(xx + 3, y - 2, 2.5, 0, TAU); g.fill(); } }); }
    for (let i = 0; i < 9; i += 1) { const x = r() * TILE, y = 75 + r() * 70, c = r() < 0.5 ? "#ff8a3c" : "#ffffff"; g.fillStyle = rgba(c, 0.85); g.beginPath(); g.ellipse(x, y, 7, 2.6, 0, 0, TAU); g.fill(); g.beginPath(); g.moveTo(x - 6, y); g.lineTo(x - 11, y - 3); g.lineTo(x - 11, y + 3); g.fill(); if (c === "#ffffff") { g.fillStyle = "#ff5a3c"; g.fillRect(x - 1, y - 1.5, 3, 2); } }
  },
  fringe: { id: "fringe", h: 110, p: 1.25, front: true, paint(g, w, h, r) {
    const pal = { ...SAKURA, trunk: "#5a3e3a" };
    for (const [x, dir, len] of [[60, 1, 170], [700, -1, 150], [980, 1, 130]]) rep(x, len, (xx, rr) => fringeBranch(g, xx, len, dir, pal, rr));
  } },
};

EXTRA.orchard = {
  sky: { id: "high", h: 380, p: 0.01, dy: -260, drift: 1, paint(g, w, h, r) {
    for (let i = 0; i < 10; i += 1) { const x = r() * TILE, y = 30 + r() * (h - 80); rep(x, 160, (xx, rr) => cirrus(g, xx, y, 220 + rr() * 160, i % 2 ? "#ffd8a0" : "#ffb0a0", 0.45, rr)); }
  } },
  mid2: { id: "mid2", h: 300, p: 0.34, dy: -6, paint(g, w, h, r) {
    // terraced orchard, a festival yagura strung with lanterns, farmhouses with drying persimmons, a water mill
    for (let k = 0; k < 4; k += 1) {
      const yy = h - 40 - k * 26;
      g.fillStyle = mix("#c9903e", "#e8b070", k / 4); g.fillRect(0, yy, TILE, 30);
      g.fillStyle = "#8a5a2c"; g.fillRect(0, yy, TILE, 2);
      for (let x = (k * 17) % 34; x < TILE; x += 34) rep(x, 14, (xx, rr) => { clump(g, xx, yy - 2, 9 - k, { dark: "#7a7a2c", mid: "#a8a03a", light: "#d8c860" }, rr, { n: 4 }); g.fillStyle = "#ff7a2c"; g.fillRect(xx - 3 + rr() * 6, yy - 4, 2.4, 2.4); });
    }
    // yagura tower
    rep(250, 60, (xx) => {
      g.fillStyle = "#6a4430"; g.fillRect(xx - 30, h - 190, 4, 160); g.fillRect(xx + 26, h - 190, 4, 160);
      g.strokeStyle = "#6a4430"; g.lineWidth = 2; g.beginPath(); g.moveTo(xx - 28, h - 40); g.lineTo(xx + 28, h - 120); g.moveTo(xx + 28, h - 40); g.lineTo(xx - 28, h - 120); g.stroke();
      g.fillStyle = "#c2343a"; g.fillRect(xx - 36, h - 130, 72, 14); g.fillStyle = "#f4ecd8"; for (let k = 0; k < 6; k += 1) g.fillRect(xx - 32 + k * 12, h - 128, 6, 10);
      g.fillStyle = "#5a3c3a"; g.beginPath(); g.moveTo(xx - 44, h - 186); g.lineTo(xx, h - 214); g.lineTo(xx + 44, h - 186); g.fill();
      for (const side of [-1, 1]) lanternString(g, xx, xx + side * 220, h - 200, 40, 9, ["#ff5a3c", "#ffb03a", "#fff0c8"], rng(300 + side), "#ffb050");
    });
    const mp = { wall: "#e8cf9e", wallShade: "#c9a77a", wood: "#5a3a22", thatch: "#b8894a", thatchLight: "#e0b46a", thatchDark: "#7a5a2c", window: "#ffd56a" };
    minka(g, 560, h - 34, 70, 30, mp, { lit: true, hoshigaki: true });
    minka(g, 1100, h - 40, 60, 26, mp, { lit: true, hoshigaki: true });
    // water mill by a stream
    g.fillStyle = "#7ab0d0"; g.fillRect(700, h - 24, 260, 24);
    g.fillStyle = rgba("#ffe0a0", 0.7); for (let i = 0; i < 14; i += 1) g.fillRect(710 + r() * 240, h - 20 + r() * 16, 12, 1);
    minka(g, 780, h - 30, 56, 28, mp, { lit: true });
    waterWheel(g, 830, h - 46, 30, { wood: "#5a3a22", dark: "#2a1a10" }, r);
    // rice-straw stacks + scarecrow
    for (const sx of [960, 1000, 1030]) { g.fillStyle = "#d8a850"; g.beginPath(); g.moveTo(sx - 10, h - 30); g.lineTo(sx, h - 62); g.lineTo(sx + 10, h - 30); g.fill(); g.fillStyle = "#b8873a"; g.fillRect(sx - 9, h - 44, 18, 3); }
    rep(1220, 20, (xx) => { g.fillStyle = "#5a3a22"; g.fillRect(xx - 1.5, h - 70, 3, 40); g.fillRect(xx - 16, h - 60, 32, 3); g.fillStyle = "#c2343a"; g.fillRect(xx - 9, h - 60, 18, 16); g.fillStyle = "#e8c070"; g.beginPath(); g.ellipse(xx, h - 72, 15, 4, 0, 0, TAU); g.fill(); g.beginPath(); g.arc(xx, h - 72, 6, Math.PI, TAU); g.fill(); g.fillStyle = "#f4ecd8"; g.beginPath(); g.arc(xx, h - 66, 5, 0, TAU); g.fill(); });
    hazeOver(g, h, "#f6c096", 0.3, 0.12);
  } },
  near(g, w, h, r) {
    const base = h - 4;
    // fruit baskets, crates, a ladder resting on a tree, cosmos flowers
    for (const bx of [170, 470, 930]) rep(bx, 24, (xx, rr) => { g.fillStyle = "#a8743a"; g.beginPath(); g.moveTo(xx - 14, base - 18); g.lineTo(xx + 14, base - 18); g.lineTo(xx + 10, base); g.lineTo(xx - 10, base); g.fill(); g.strokeStyle = "#7a4e24"; g.lineWidth = 1; for (let k = 0; k < 4; k += 1) { g.beginPath(); g.moveTo(xx - 13, base - 15 + k * 4); g.lineTo(xx + 13, base - 15 + k * 4); g.stroke(); } for (let k = 0; k < 7; k += 1) { g.fillStyle = k % 2 ? "#ff7a2c" : "#ff9a3c"; g.beginPath(); g.arc(xx - 10 + k * 3.4, base - 20 - (k % 3) * 2, 3.6, 0, TAU); g.fill(); } g.fillStyle = "#ffd08a"; g.fillRect(xx - 6, base - 25, 2, 2); void rr; });
    for (const cx of [520, 1240]) rep(cx, 20, () => { g.fillStyle = "#8a6038"; g.fillRect(cx - 14, base - 22, 28, 22); g.strokeStyle = "#5a3a22"; g.lineWidth = 1.5; g.strokeRect(cx - 14, base - 22, 28, 22); g.beginPath(); g.moveTo(cx - 14, base - 11); g.lineTo(cx + 14, base - 11); g.stroke(); });
    rep(410, 20, () => { g.strokeStyle = "#6a4430"; g.lineWidth = 3; g.beginPath(); g.moveTo(400, base); g.lineTo(420, base - 100); g.moveTo(414, base); g.lineTo(434, base - 100); g.stroke(); g.lineWidth = 2; for (let k = 1; k < 8; k += 1) { g.beginPath(); g.moveTo(400 + k * 2.6, base - k * 12.5); g.lineTo(414 + k * 2.6, base - k * 12.5); g.stroke(); } });
    for (let i = 0; i < 70; i += 1) { const x = r() * TILE, y = base - 8 - r() * 16; g.strokeStyle = "#6a8a3a"; g.lineWidth = 1; g.beginPath(); g.moveTo(x, base); g.lineTo(x, y); g.stroke(); g.fillStyle = ["#ff8ab8", "#ffffff", "#e85a9a"][i % 3]; for (let k = 0; k < 6; k += 1) { g.beginPath(); g.ellipse(x + Math.cos(k) * 2.6, y + Math.sin(k) * 2.6, 2, 1.2, k, 0, TAU); g.fill(); } g.fillStyle = "#ffd040"; g.beginPath(); g.arc(x, y, 1.2, 0, TAU); g.fill(); }
  },
  fringe: { id: "fringe", h: 110, p: 1.25, front: true, paint(g, w, h, r) {
    const pal = { dark: "#c2421c", mid: "#e8642c", light: "#ffa040", spark: "#ffd27a", trunk: "#4a2e1e" };
    for (const [x, dir, len] of [[80, 1, 160], [640, -1, 140], [1000, 1, 150]]) rep(x, len, (xx, rr) => fringeBranch(g, xx, len, dir, pal, rr, () => lanternString(g, xx + dir * 20, xx + dir * (len - 10), 30, 14, 4, ["#ff5a3c", "#ffb03a"], rng(Math.floor(x)), "#ffb050")));
  } },
};

EXTRA.hollow = {
  sky: { id: "ceiling", h: 150, p: 0.3, anchor: "top", paint(g, w, h, r) {
    // cave mouth rock overhang with stalactites, crystals and orange underglow
    const n = pnoise(401, [3, 5, 8, 13]);
    g.fillStyle = "#1a0f16"; g.beginPath(); g.moveTo(0, 0);
    for (let x = 0; x <= TILE; x += 6) g.lineTo(x, 40 + n(x) * 26 + Math.max(0, Math.sin((x / TILE) * TAU * 2)) * 30);
    g.lineTo(TILE, 0); g.fill();
    for (let i = 0; i < 40; i += 1) {
      const x = r() * TILE, top = 40 + n(x) * 26 + Math.max(0, Math.sin((x / TILE) * TAU * 2)) * 30 - 4, len = 18 + r() * 60, wd = 5 + r() * 9;
      rep(x, wd, (xx) => { g.fillStyle = "#1a0f16"; g.beginPath(); g.moveTo(xx - wd, top); g.lineTo(xx, top + len); g.lineTo(xx + wd, top); g.fill(); g.strokeStyle = rgba("#ff7a3c", 0.7); g.lineWidth = 1.3; g.beginPath(); g.moveTo(xx - wd, top); g.lineTo(xx, top + len); g.stroke(); });
    }
    for (let i = 0; i < 14; i += 1) { const x = r() * TILE; rep(x, 10, (xx) => { const y = 44 + n(xx) * 26 + Math.max(0, Math.sin((xx / TILE) * TAU * 2)) * 30; glowDot(g, xx, y + 6, 16, "#ff9a5a", 0.6); g.fillStyle = "#ffd0a0"; g.beginPath(); g.arc(xx, y + 8, 2, 0, TAU); g.fill(); }); }
  } },
  mid2: { id: "mid2", h: 300, p: 0.34, dy: -6, paint(g, w, h, r) {
    // cliff shrine reached by lantern-lined stairs, steaming onsen pools, crystal clusters
    g.fillStyle = "#2a1820"; g.beginPath(); g.moveTo(80, h); g.lineTo(140, h - 190); g.lineTo(380, h - 205); g.lineTo(440, h); g.fill();
    g.fillStyle = "#3a2028"; g.beginPath(); g.moveTo(80, h); g.lineTo(140, h - 190); g.lineTo(200, h - 192); g.lineTo(170, h); g.fill();
    g.strokeStyle = "#ff7a3c"; g.lineWidth = 1.5; g.beginPath(); g.moveTo(140, h - 190); g.lineTo(380, h - 205); g.stroke();
    stairs(g, 420, h - 4, 300, h - 196, 22, { riser: "#3a2430", tread: "#ff9a5a" });
    for (let i = 0; i < 6; i += 1) { const u = i / 5; stoneLantern(g, 450 - u * 120, h - u * 192, 0.42, { stone: "#4a3a3c", stoneShade: "#2a1e20", glow: "#ffa040" }, true); }
    pagoda(g, 260, h - 205, 0.7, { wall: "#3a1a20", wallShade: "#2a1018", roof: "#1c1418", roofLight: "#ff6a3c", window: "#ffb04a" }, 3, { lit: true });
    // onsen
    for (const [ox, ow] of [[640, 130], [860, 100]]) {
      g.fillStyle = "#3a2a2c"; g.beginPath(); g.ellipse(ox, h - 22, ow / 2 + 10, 14, 0, 0, TAU); g.fill();
      const pg = g.createLinearGradient(0, h - 32, 0, h - 12); pg.addColorStop(0, "#ff9a6a"); pg.addColorStop(1, "#c25a4a");
      g.fillStyle = pg; g.beginPath(); g.ellipse(ox, h - 22, ow / 2, 9, 0, 0, TAU); g.fill();
      for (let k = 0; k < 9; k += 1) { g.fillStyle = "#4a3638"; g.beginPath(); g.ellipse(ox - ow / 2 + k * (ow / 8), h - 14 + Math.sin(k) * 3, 8, 5, 0, 0, TAU); g.fill(); }
      for (let k = 0; k < 4; k += 1) rep(ox - ow / 3 + k * ow / 4.5, 20, (xx, rr) => steam(g, xx, h - 34, 20, "#ffe0d0", rr));
    }
    // bath house with noren
    house(g, 760, h - 40, 60, 26, { wall: "#4a2a26", wallShade: "#3a1e1c", wood: "#1a0c10", roof: "#24161a", roofLight: "#5a2a2a", roofShade: "#000000", window: "#ffb04a" }, r, { lit: true });
    g.fillStyle = "#c2343a"; for (let k = 0; k < 3; k += 1) g.fillRect(742 + k * 13, h - 66, 11, 14);
    for (const cx of [560, 1000, 1180]) rep(cx, 30, () => crystal(g, cx, h - 20, 1, "#ff8a4a", "#ffd0a0"));
    hazeOver(g, h, "#8a2c2c", 0.25, 0.1);
  } },
  near(g, w, h, r) {
    const base = h - 4;
    // ofuda charms on a rope, iron braziers, glowing crystals, rock rubble
    g.strokeStyle = "#c8a870"; g.lineWidth = 2; g.beginPath(); g.moveTo(860, base - 70); g.quadraticCurveTo(940, base - 50, 1020, base - 70); g.stroke();
    for (let k = 0; k < 6; k += 1) { const x = 875 + k * 26, y = base - 66 + Math.sin((k / 5) * Math.PI) * 14; g.fillStyle = "#f0e6c8"; g.fillRect(x - 3, y, 6, 15); g.fillStyle = "#c2343a"; g.fillRect(x - 1, y + 3, 2, 9); }
    for (const bx of [120, 460, 1180]) rep(bx, 16, (xx, rr) => { g.fillStyle = "#2a1e20"; g.fillRect(xx - 2, base - 34, 4, 34); g.fillRect(xx - 10, base - 3, 20, 3); g.beginPath(); g.moveTo(xx - 12, base - 40); g.lineTo(xx + 12, base - 40); g.lineTo(xx + 7, base - 32); g.lineTo(xx - 7, base - 32); g.fill(); glowDot(g, xx, base - 46, 34, "#ff8a3c", 0.55); g.fillStyle = "#ffb04a"; g.beginPath(); g.moveTo(xx - 8, base - 40); g.quadraticCurveTo(xx - 4, base - 54, xx, base - 60); g.quadraticCurveTo(xx + 3, base - 50, xx + 8, base - 40); g.fill(); g.fillStyle = "#ffe08a"; g.beginPath(); g.moveTo(xx - 4, base - 40); g.quadraticCurveTo(xx, base - 50, xx + 4, base - 40); g.fill(); void rr; });
    for (const cx of [330, 820, 1120]) rep(cx, 20, () => crystal(g, cx, base, 0.8, "#ff7a3c", "#ffc890"));
  },
  fringe: null,
};

EXTRA.glass = {
  sky: { id: "high", h: 380, p: 0.01, dy: -260, drift: 1, paint(g, w, h, r) {
    for (let i = 0; i < 10; i += 1) { const x = r() * TILE, y = 30 + r() * (h - 80); rep(x, 160, (xx, rr) => cirrus(g, xx, y, 220 + rr() * 160, "#ffffff", 0.5, rr)); }
    // faint pastel aurora veil
    for (let i = 0; i < 3; i += 1) { const ag = g.createLinearGradient(0, 40 + i * 30, 0, 160 + i * 30); ag.addColorStop(0, rgba(i % 2 ? "#c8b0ff" : "#a8f0e0", 0)); ag.addColorStop(0.5, rgba(i % 2 ? "#c8b0ff" : "#a8f0e0", 0.18)); ag.addColorStop(1, rgba("#ffffff", 0)); g.fillStyle = ag; g.beginPath(); g.moveTo(0, 60 + i * 30); for (let x = 0; x <= TILE; x += 20) g.lineTo(x, 60 + i * 30 + Math.sin((x / TILE) * TAU * (2 + i)) * 26); g.lineTo(TILE, 200 + i * 30); g.lineTo(0, 200 + i * 30); g.fill(); }
  } },
  mid2: { id: "mid2", h: 300, p: 0.34, dy: -6, paint(g, w, h, r) {
    // landmark: a frozen waterfall from a snowy cliff; a lantern boardwalk across the marsh; a snowed-in hut with smoke
    g.fillStyle = "#7a96b4"; g.beginPath(); g.moveTo(120, h); g.lineTo(150, h - 220); g.lineTo(420, h - 230); g.lineTo(460, h); g.fill();
    g.fillStyle = "#9ab4cc"; g.beginPath(); g.moveTo(120, h); g.lineTo(150, h - 220); g.lineTo(220, h - 222); g.lineTo(190, h); g.fill();
    g.fillStyle = "#ffffff"; g.beginPath(); g.moveTo(140, h - 214); g.quadraticCurveTo(280, h - 250, 430, h - 226); g.lineTo(424, h - 214); g.quadraticCurveTo(280, h - 232, 146, h - 204); g.fill();
    const fg = g.createLinearGradient(260, 0, 330, 0); fg.addColorStop(0, "#c8e8fb"); fg.addColorStop(0.5, "#ffffff"); fg.addColorStop(1, "#a8d0ee");
    g.fillStyle = fg; g.beginPath(); g.moveTo(255, h - 226); g.lineTo(335, h - 226); g.quadraticCurveTo(350, h - 100, 360, h - 10); g.lineTo(235, h - 10); g.quadraticCurveTo(245, h - 100, 255, h - 226); g.fill();
    g.strokeStyle = rgba("#7ab0d8", 0.6); g.lineWidth = 1.2; for (let k = 0; k < 10; k += 1) { const x = 262 + k * 8; g.beginPath(); g.moveTo(x, h - 222); g.quadraticCurveTo(x + 2, h - 120, x - 6 + k * 1.5, h - 12); g.stroke(); }
    g.fillStyle = "#ffffff"; for (let k = 0; k < 16; k += 1) { const x = 150 + k * 17; g.beginPath(); g.moveTo(x - 4, h - 216); g.lineTo(x, h - 196 - (k % 3) * 8); g.lineTo(x + 4, h - 216); g.fill(); }
    // boardwalk with lanterns
    g.fillStyle = "#6a5048"; g.fillRect(500, h - 30, 520, 6);
    for (let x = 500; x <= 1020; x += 40) { g.fillRect(x, h - 30, 4, 30); g.fillRect(x, h - 48, 3, 18); }
    g.fillRect(500, h - 48, 520, 3); g.fillStyle = "#ffffff"; g.fillRect(500, h - 50, 520, 2); g.fillRect(500, h - 32, 520, 2);
    for (let x = 540; x < 1020; x += 120) { g.fillStyle = "#3a2a2a"; g.fillRect(x - 1, h - 70, 2, 22); glowDot(g, x, h - 72, 22, "#ffd08a", 0.6); g.fillStyle = "#fff0d0"; g.beginPath(); g.ellipse(x, h - 74, 5, 7, 0, 0, TAU); g.fill(); }
    // snowy minka with chimney smoke
    const mp = { wall: "#e8e0d8", wallShade: "#c8c0b8", wood: "#4a3830", thatch: "#8a7a6a", thatchLight: "#a89888", thatchDark: "#5a4a40", window: "#ffd890" };
    minka(g, 1130, h - 26, 64, 28, mp, { lit: true, snow: "#ffffff" });
    steam(g, 1150, h - 90, 16, "#ffffff", r); steam(g, 1156, h - 130, 22, "#ffffff", r);
    const bp = { stalk: "#7aa8a0", stalkDark: "#5a8a84", node: "#3a6a64", leaf: "#e8f4fa", leafLight: "#ffffff" };
    rep(1230, 40, (xx, rr) => bamboo(g, xx, h - 24, 110, bp, rr));
    hazeOver(g, h, "#eaf4fc", 0.35, 0.15);
  } },
  near(g, w, h, r) {
    const base = h - 4;
    // a row of jizo in red bibs, cattails, snow rabbits, icicles
    for (let i = 0; i < 4; i += 1) rep(450 + i * 18, 12, () => jizo(g, 450 + i * 18, base, 0.9, { stone: "#a8b0b8", stoneShade: "#7a8490", snow: "#ffffff" }));
    for (let i = 0; i < 40; i += 1) { const x = r() * TILE, hh = 30 + r() * 30; g.strokeStyle = "#8a9a7a"; g.lineWidth = 1.4; g.beginPath(); g.moveTo(x, base); g.lineTo(x + 2, base - hh); g.stroke(); g.fillStyle = "#6a4a3a"; g.beginPath(); g.ellipse(x + 2, base - hh + 6, 2.4, 7, 0, 0, TAU); g.fill(); g.fillStyle = "#ffffff"; g.fillRect(x, base - hh - 1, 4, 2); }
    for (const bx of [700, 1060]) rep(bx, 12, () => { g.fillStyle = "#ffffff"; g.beginPath(); g.ellipse(bx, base - 6, 9, 6, 0, 0, TAU); g.fill(); g.fillStyle = "#d8433a"; g.beginPath(); g.arc(bx - 4, base - 8, 1.4, 0, TAU); g.fill(); g.fillStyle = "#4a8a3a"; g.beginPath(); g.ellipse(bx - 1, base - 13, 2, 5, -0.3, 0, TAU); g.fill(); g.beginPath(); g.ellipse(bx + 3, base - 13, 2, 5, 0.3, 0, TAU); g.fill(); });
    for (let i = 0; i < 50; i += 1) { const x = r() * TILE, y = base - 6 - r() * 50; g.fillStyle = rgba("#ffffff", 0.9); g.fillRect(x - 0.6, y - 3, 1.2, 6); g.fillRect(x - 3, y - 0.6, 6, 1.2); }
  },
  ground(g, w, h, r) {
    // pine reflections and frozen bubbles under the ice
    g.save(); g.globalAlpha = 0.1; for (let x = 20; x < TILE; x += 70 + r() * 80) { g.save(); g.translate(0, 30); g.scale(1, -1); pine(g, x, 0, 0.5 + r() * 0.7, { dark: "#3e6a7e", mid: "#5a8aa0", trunk: "#3a3030" }); g.restore(); } g.restore();
    for (let i = 0; i < 80; i += 1) { g.strokeStyle = rgba("#ffffff", 0.5 + r() * 0.4); g.lineWidth = 0.8; g.beginPath(); g.arc(r() * TILE, 60 + r() * 90, 1 + r() * 2.5, 0, TAU); g.stroke(); }
  },
  fringe: { id: "fringe", h: 110, p: 1.25, front: true, paint(g, w, h, r) {
    const pal = { dark: "#2f5a6e", mid: "#46788e", light: "#ffffff", spark: "#ffffff", trunk: "#3a2e2e" };
    for (const [x, dir, len] of [[40, 1, 170], [760, -1, 160], [1050, 1, 120]]) rep(x, len, (xx, rr) => fringeBranch(g, xx, len, dir, pal, rr, (r2) => { g.fillStyle = rgba("#e6f6ff", 0.95); for (let k = 0; k < 10; k += 1) { const ix = xx + dir * len * (0.1 + r2() * 0.85), iy = 34 + r2() * 30, il = 6 + r2() * 14; g.beginPath(); g.moveTo(ix - 2, iy); g.lineTo(ix, iy + il); g.lineTo(ix + 2, iy); g.fill(); } }));
  } },
};

EXTRA.spire = {
  sky: { id: "high", h: 380, p: 0.01, dy: -260, drift: 0.8, paint(g, w, h, r) {
    for (let i = 0; i < 9; i += 1) { const x = r() * TILE, y = 30 + r() * (h - 80); rep(x, 160, (xx, rr) => cirrus(g, xx, y, 220 + rr() * 160, "#b8b0ff", 0.25, rr)); }
  } },
  mid2: { id: "mid2", h: 320, p: 0.34, dy: -6, paint(g, w, h, r) {
    // a floating stone stair winding up into the sky, a row of floating torii, chained islands, rising sky lanterns
    for (let i = 0; i < 26; i += 1) { const u = i / 25, sx = 120 + u * 420, sy = h - 30 - u * 230 - Math.sin(u * 6) * 14; g.fillStyle = "#3a3478"; g.beginPath(); g.moveTo(sx - 12, sy); g.lineTo(sx + 12, sy); g.lineTo(sx + 6, sy + 12); g.lineTo(sx - 5, sy + 10); g.fill(); g.fillStyle = "#c8c4ff"; g.fillRect(sx - 12, sy - 1, 24, 2); if (i % 5 === 0) glowDot(g, sx, sy - 6, 14, "#ffe9a0", 0.6); }
    // (removed) a row of six red torii that hovered in empty sky with no base
    // solid chain slung between the two linked islands
    chainLine(g, 980, h - 144, 1110, h - 164, 34, 1);
    moonIsle(g, 980, h - 150, 0.7, { haze: 0.2 }); moonIsle(g, 1110, h - 170, 0.9, { haze: 0.12 });
    house(g, 1110, h - 172, 40, 16, { wall: "#3a3478", wallShade: "#2a2460", wood: "#1a1430", roof: "#1a1430", roofLight: "#4a44a0", roofShade: "#000000", window: "#ffe9a0" }, r, { lit: true });
    for (let i = 0; i < 16; i += 1) skyLantern(g, r() * TILE, 20 + r() * (h - 120), 0.6 + r() * 0.5);
    hazeOver(g, h, "#3a3080", 0.25, 0.15);
  } },
  near(g, w, h, r) {
    const base = h - 4;
    // moon-rabbit statues pounding mochi, glowing blue spider lilies, ofuda posts
    for (const rx of [460, 1000]) rep(rx, 24, () => {
      g.fillStyle = "#4a4a7a"; g.fillRect(rx - 16, base - 10, 32, 10);
      g.fillStyle = "#e8e6ff"; g.beginPath(); g.ellipse(rx - 6, base - 22, 8, 10, 0, 0, TAU); g.fill(); g.beginPath(); g.arc(rx - 7, base - 34, 6, 0, TAU); g.fill();
      g.beginPath(); g.ellipse(rx - 10, base - 46, 2, 7, -0.2, 0, TAU); g.fill(); g.beginPath(); g.ellipse(rx - 5, base - 46, 2, 7, 0.2, 0, TAU); g.fill();
      g.fillStyle = "#8a6a4a"; g.beginPath(); g.ellipse(rx + 9, base - 14, 7, 4, 0, 0, TAU); g.fill(); g.fillStyle = "#ffffff"; g.beginPath(); g.ellipse(rx + 9, base - 17, 5, 2.4, 0, 0, TAU); g.fill();
      g.strokeStyle = "#8a6a4a"; g.lineWidth = 2; g.beginPath(); g.moveTo(rx, base - 26); g.lineTo(rx + 10, base - 34); g.stroke();
      g.fillStyle = "#d84a6a"; g.beginPath(); g.arc(rx - 9, base - 35, 1, 0, TAU); g.fill();
      glowDot(g, rx, base - 26, 30, "#c8c4ff", 0.3);
    });
    for (let i = 0; i < 30; i += 1) { const x = r() * TILE, y = base - 10 - r() * 10; g.strokeStyle = "#2a5a6a"; g.lineWidth = 1; g.beginPath(); g.moveTo(x, base); g.lineTo(x, y); g.stroke(); glowDot(g, x, y, 10, "#6ad0ff", 0.6); g.strokeStyle = "#a8ecff"; g.lineWidth = 1; for (let k = 0; k < 6; k += 1) { const a = -Math.PI / 2 + (k - 2.5) * 0.45; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * 5, y + Math.sin(a) * 5 - 2, x + Math.cos(a) * 8, y + Math.sin(a) * 8 + 2); g.stroke(); } }
  },
  fringe: { id: "fringe", h: 120, p: 1.25, front: true, paint(g, w, h, r) {
    // glowing wisteria hanging from the top
    for (const [x, dir, len] of [[50, 1, 160], [720, -1, 150], [1010, 1, 130]]) rep(x, len, (xx, rr) => {
      g.strokeStyle = "#2a2040"; g.lineWidth = 5; g.lineCap = "round"; g.beginPath(); g.moveTo(xx, -4); g.quadraticCurveTo(xx + dir * len * 0.5, 26, xx + dir * len, 14); g.stroke();
      for (let k = 0; k < 9; k += 1) { const u = 0.1 + k / 9 * 0.9, bx = xx + dir * len * u, by = 10 + Math.sin(u * Math.PI) * 14, L = 26 + rr() * 40; for (let j = 0; j < 9; j += 1) { const t = j / 9; g.fillStyle = mix("#e0c8ff", "#8a6ad8", t); g.beginPath(); g.ellipse(bx + Math.sin(j * 1.3) * 3, by + t * L, 4.2 * (1 - t * 0.6), 3, 0, 0, TAU); g.fill(); } glowDot(g, bx, by + L * 0.6, 14, "#c8a0ff", 0.35); }
      for (let k = 0; k < 5; k += 1) clump(g, xx + dir * len * (0.2 + rr() * 0.7), 10 + rr() * 8, 8, { dark: "#1a2f5a", mid: "#24467a", light: "#3a6aa8" }, rr, { n: 4 });
    });
  } },
};

EXTRA.guild = {
  props: { id: "props", h: 140, p: 1, dy: 0, paint(g, w, h, r) {
    const base = h;
    // stacked komodaru sake barrels, a low table with tea set and cushions, katana rack, bonsai, quest board.
    // (The Class Master desk is drawn by the game at x≈400-580 in a 720-wide hall; props leave that span clear.)
    komodaru(g, 120, base, 1, "#c2343a"); komodaru(g, 150, base, 1, "#2a3a6a"); komodaru(g, 135, base - 30, 1, "#2a6a4a");
    g.fillStyle = "#5a3a24"; g.fillRect(230, base - 18, 110, 6); g.fillRect(238, base - 12, 6, 12); g.fillRect(326, base - 12, 6, 12);
    for (const cx of [252, 300]) { g.fillStyle = "#e8e0d0"; g.beginPath(); g.ellipse(cx, base - 22, 6, 4, 0, 0, TAU); g.fill(); g.fillStyle = "#4a6a5a"; g.fillRect(cx - 5, base - 23, 10, 2); }
    g.fillStyle = "#3a4a3a"; g.beginPath(); g.ellipse(278, base - 26, 9, 7, 0, 0, TAU); g.fill(); g.fillRect(286, base - 30, 6, 2);
    for (const cx of [220, 350]) { g.fillStyle = "#8a3a3a"; g.beginPath(); g.ellipse(cx, base - 4, 16, 5, 0, 0, TAU); g.fill(); g.fillStyle = "#a84a4a"; g.beginPath(); g.ellipse(cx, base - 6, 14, 3.5, 0, 0, TAU); g.fill(); }
    // katana rack
    g.fillStyle = "#2a1810"; g.fillRect(612, base - 46, 4, 46); g.fillRect(668, base - 46, 4, 46); g.fillRect(606, base - 4, 72, 4);
    for (let k = 0; k < 3; k += 1) { const y = base - 42 + k * 12; g.strokeStyle = "#1a1010"; g.lineWidth = 4; g.beginPath(); g.moveTo(602, y + 2); g.quadraticCurveTo(640, y - 3, 682, y); g.stroke(); g.strokeStyle = "#c8a050"; g.lineWidth = 2; g.beginPath(); g.moveTo(620, y + 1); g.lineTo(624, y + 1); g.stroke(); }
    // bonsai on a stand
    g.fillStyle = "#3a2216"; g.fillRect(694, base - 30, 30, 4); g.fillRect(698, base - 26, 4, 26); g.fillRect(716, base - 26, 4, 26);
    g.fillStyle = "#4a5a7a"; g.fillRect(698, base - 38, 22, 8);
    g.strokeStyle = "#4a3022"; g.lineWidth = 3; g.beginPath(); g.moveTo(709, base - 38); g.quadraticCurveTo(700, base - 50, 712, base - 60); g.stroke();
    clump(g, 700, base - 60, 9, { dark: "#2f5a3a", mid: "#46784a", light: "#78a868" }, r, { n: 4 }); clump(g, 718, base - 66, 8, { dark: "#2f5a3a", mid: "#46784a", light: "#78a868" }, r, { n: 4 });
  } },
  wallExtra(g, w, h, r) {
    const base = h;
    // kamidana shrine shelf, quest board with paper notices, lantern light pools on the wall
    const KX = -650; g.fillStyle = "#4a2e1e"; g.fillRect(890 + KX, base - 380, 120, 8);
    g.fillStyle = "#e8d8b0"; g.fillRect(920 + KX, base - 410, 60, 30); g.fillStyle = "#5a3a24"; g.beginPath(); g.moveTo(912 + KX, base - 410); g.lineTo(950 + KX, base - 428); g.lineTo(988 + KX, base - 410); g.fill();
    g.strokeStyle = "#f4ecd8"; g.lineWidth = 2; g.beginPath(); g.moveTo(895 + KX, base - 372); g.quadraticCurveTo(950 + KX, base - 362, 1005 + KX, base - 372); g.stroke();
    g.fillStyle = "#ffffff"; for (const sx of [915, 950, 985]) g.fillRect(sx + KX - 2, base - 370, 4, 10);
    // quest board (bay 0, painted over that bay's shoji)
    const QX = -1090; g.save(); g.translate(QX, 0);
    g.fillStyle = "#8a6040"; g.fillRect(1094, base - 330, 152, 240);
    g.fillStyle = "#6a4428"; g.fillRect(1100, base - 300, 140, 110); g.strokeStyle = "#3a2216"; g.lineWidth = 5; g.strokeRect(1100, base - 300, 140, 110);
    for (let k = 0; k < 7; k += 1) { const nx = 1110 + (k % 4) * 32, ny = base - 292 + Math.floor(k / 4) * 50; g.fillStyle = k % 3 ? "#f4ecd8" : "#ffe8c0"; g.save(); g.translate(nx + 12, ny + 18); g.rotate((r() - 0.5) * 0.15); g.fillRect(-12, -18, 24, 36); g.fillStyle = "#2a1c14"; for (let j = 0; j < 4; j += 1) g.fillRect(-7, -12 + j * 7, 14 - (j % 2) * 4, 1.5); g.fillStyle = "#c2343a"; g.beginPath(); g.arc(0, -16, 2, 0, TAU); g.fill(); g.restore(); }
    g.fillStyle = "#2a1810"; g.fillRect(1094, base - 318, 152, 14); g.fillStyle = "#f4ecd8"; g.font = "700 10px sans-serif"; g.textAlign = "center"; g.fillText("QUESTS", 1170, base - 307);
    g.fillStyle = "#3a2216"; g.fillRect(1102, base - 180, 136, 6); for (let k = 0; k < 4; k += 1) { g.fillStyle = ["#c2343a", "#e8e0d0", "#2a3a5a", "#4a6a5a"][k]; g.fillRect(1110 + k * 32, base - 196, 14, 16); g.fillStyle = "#f4ecd8"; g.fillRect(1113 + k * 32, base - 192, 8, 4); }
    g.restore();
  },
  fringe: null,
};

(function enrich() {
  for (const [id, ex] of Object.entries(EXTRA)) {
    const t = THEMES[id];
    if (!t) continue;
    const L = t.layers;
    const idx = (name) => L.findIndex((l) => l.id === name);
    if (ex.sky) L.splice(ex.sky.anchor === "top" ? idx("near") : 0, 0, ex.sky);
    if (ex.mid2) L.splice(idx("near"), 0, ex.mid2);
    const wrapPaint = (name, extra) => {
      const i = idx(name); if (i < 0 || !extra) return;
      const orig = L[i].paint;
      L[i] = { ...L[i], paint(g, w, h, r) { orig.call(this, g, w, h, r); extra(g, w, h, r); } };
    };
    wrapPaint("near", ex.near);
    wrapPaint("ground", ex.ground);
    wrapPaint("wall", ex.wallExtra);
    if (ex.props) L.splice(idx("ground"), 0, ex.props);
    if (ex.fringe) L.push(ex.fringe);
  }
})();


/** Moonspire floating island: jagged rocky underside with facets, moonlit rim, grass cap, hanging roots and a soft under-glow. */
function moonIsle(g, x, y, s, o = {}) {
  const haze = o.haze || 0, w = 60 * s, d = 92 * s;
  const mix2 = (c) => (haze ? mix(c, "#4a3c90", haze) : c);
  const rock = mix2(o.rock || "#2a2258"), rockLit = mix2(o.rockLit || "#4a4290"), rockDark = mix2(o.rockDark || "#16103a"), cap = mix2(o.cap || "#3a6a8a"), capLit = mix2(o.capLit || "#6a9ab8"), rim = mix2(o.rim || "#c8d0ff");
  const tipX = x + 6 * s, tipY = y + d;
  const outline = () => { g.beginPath(); g.moveTo(x - w, y);
    g.lineTo(x - w * 0.78, y + d * 0.22); g.lineTo(x - w * 0.62, y + d * 0.18); g.lineTo(x - w * 0.5, y + d * 0.5);
    g.lineTo(x - w * 0.34, y + d * 0.46); g.lineTo(x - w * 0.14, y + d * 0.82);
    g.lineTo(tipX, tipY);
    g.lineTo(x + w * 0.3, y + d * 0.62); g.lineTo(x + w * 0.44, y + d * 0.66); g.lineTo(x + w * 0.62, y + d * 0.3);
    g.lineTo(x + w * 0.8, y + d * 0.26); g.lineTo(x + w, y); g.closePath(); };
  // soft under-glow
  if (!o.noGlow) { g.save(); g.globalCompositeOperation = "lighter"; const gr = g.createRadialGradient(x, y + d * 0.55, 0, x, y + d * 0.55, w * 1.5); gr.addColorStop(0, rgba("#8a7ae0", 0.28 * (1 - haze))); gr.addColorStop(1, rgba("#8a7ae0", 0)); g.fillStyle = gr; g.fillRect(x - w * 1.6, y - d * 0.2, w * 3.2, d * 1.6); g.restore(); }
  // hanging vines: thin straight strands continuing the taper, with a few small leaves
  g.lineCap = "round";
  for (const [u, len, lean] of [[-0.5, 0.3, -0.1], [-0.15, 0.5, 0.05], [0.22, 0.4, -0.05], [0.52, 0.25, 0.1]]) {
    const rx = x + u * w, ry = y + d * (0.97 - Math.abs(u) * 0.8), ex = rx + lean * d * len, ey = ry + len * d * 0.55;
    g.strokeStyle = mix2("#0a0620"); g.lineWidth = Math.max(0.6, 2.2 * s); g.beginPath(); g.moveTo(rx, ry); g.lineTo(ex, ey); g.stroke();
    g.strokeStyle = mix2("#3f6a62"); g.lineWidth = Math.max(0.5, 1.0 * s); g.beginPath(); g.moveTo(rx, ry); g.lineTo(ex, ey); g.stroke();
    g.fillStyle = mix2("#4f8a72");
    for (const t of [0.4, 0.75]) { const lx = rx + (ex - rx) * t, ly = ry + (ey - ry) * t, sd = t < 0.5 ? 1 : -1; g.beginPath(); g.ellipse(lx + sd * 3 * s, ly, 3 * s, 1.3 * s, sd * 0.8, 0, TAU); g.fill(); }
  }
  // rock body
  g.fillStyle = rock; outline(); g.fill();
  g.save(); outline(); g.clip();
  // moonlit left facet + dark right facet (consistent lighting: moon upper right -> rim on top edge, left flank lit)
  g.fillStyle = rockLit; g.beginPath(); g.moveTo(x - w, y); g.lineTo(x - w * 0.2, y); g.lineTo(tipX - 4 * s, tipY); g.lineTo(x - w * 0.5, y + d * 0.5); g.closePath(); g.fill();
  g.fillStyle = rockDark; g.beginPath(); g.moveTo(x + w * 0.25, y); g.lineTo(x + w, y); g.lineTo(x + w * 0.6, y + d * 0.32); g.lineTo(tipX + 2 * s, tipY); g.closePath(); g.fill();
  // cracks
  g.strokeStyle = rgba("#0a0828", 0.7); g.lineWidth = Math.max(0.6, 1.1 * s);
  g.beginPath(); g.moveTo(x - w * 0.3, y + d * 0.1); g.lineTo(x - w * 0.22, y + d * 0.34); g.lineTo(x - w * 0.34, y + d * 0.5); g.stroke();
  g.beginPath(); g.moveTo(x + w * 0.35, y + d * 0.06); g.lineTo(x + w * 0.26, y + d * 0.3); g.stroke();
  g.restore();
  // ink outline on the underside
  g.strokeStyle = mix2("#0a0620"); g.lineWidth = Math.max(0.8, 1.8 * s); g.lineJoin = "round"; outline(); g.stroke();
  // grass / moss cap
  g.fillStyle = cap; g.beginPath(); g.ellipse(x, y, w * 1.02, 8 * s, 0, 0, TAU); g.fill();
  g.fillStyle = capLit; g.beginPath(); g.ellipse(x - w * 0.15, y - 1.5 * s, w * 0.7, 4.5 * s, 0, Math.PI, TAU); g.fill();
  g.strokeStyle = mix2("#0a0620"); g.lineWidth = Math.max(0.7, 1.4 * s); g.beginPath(); g.ellipse(x, y, w * 1.02, 8 * s, 0, 0, TAU); g.stroke();
  g.strokeStyle = rim; g.lineWidth = Math.max(0.6, 1.2 * s); g.beginPath(); g.ellipse(x, y - 0.5 * s, w * 0.96, 7 * s, 0, Math.PI * 1.05, Math.PI * 1.95); g.stroke();
}
/** Solid iron chain sagging between two points (no dashes). */
function chainLine(g, x0, y0, x1, y1, sag, s = 1, col = "#8a84c8") {
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2 + sag;
  g.strokeStyle = "#0a0620"; g.lineWidth = 3.2 * s; g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo(cx, cy, x1, y1); g.stroke();
  const n = Math.max(6, Math.round(Math.hypot(x1 - x0, y1 - y0) / (9 * s)));
  for (let i = 0; i <= n; i += 1) { const t = i / n, px = (1 - t) * (1 - t) * x0 + 2 * (1 - t) * t * cx + t * t * x1, py = (1 - t) * (1 - t) * y0 + 2 * (1 - t) * t * cy + t * t * y1; g.strokeStyle = i % 2 ? col : "#5a54a0"; g.lineWidth = 1.4 * s; g.beginPath(); g.ellipse(px, py, 3.2 * s, 1.9 * s, 0, 0, TAU); g.stroke(); }
}

// ================================================================ v2 style pass
// Art direction (hero sheet + dragon title art): bold dark ink lineart, cel shading, swirling kumo
// clouds, lacquer red + gold trim + black, glowing lanterns, leaf-textured foliage with outlines.

function curl(g, x, y, R, dir, col, lw) {
  g.strokeStyle = col; g.lineWidth = lw; g.lineCap = "round"; g.beginPath();
  for (let a = 0; a <= Math.PI * 3.3; a += 0.22) {
    const rr = R * (1 - a / (Math.PI * 3.7));
    const px = x + dir * Math.cos(a) * rr, py = y + Math.sin(a) * rr;
    if (a === 0) g.moveTo(px, py); else g.lineTo(px, py);
  }
  g.stroke();
}

/** Japanese scroll cloud (kumo): puffy body plus spiral curls, like the clouds on the dragon art. */
function kumo(g, x, y, w, h, pal, r) {
  cloud(g, x, y, w, h, pal, r);
  const n = 2 + Math.round(w / 170);
  for (let i = 0; i < n; i += 1) {
    const cx = x - w / 2 + ((i + 0.5) / n) * w + (r() - 0.5) * 20, cy = y - h * (0.3 + r() * 0.35), R = h * (0.26 + r() * 0.16);
    g.fillStyle = rgba(pal.light, 0.9); g.beginPath(); g.arc(cx, cy, R, 0, TAU); g.fill();
    g.strokeStyle = pal.line; g.lineWidth = 1.6; g.beginPath(); g.arc(cx, cy, R, 0, TAU); g.stroke();
    curl(g, cx + R * 0.08, cy, R * 0.72, i % 2 ? 1 : -1, pal.line, 1.5);
    g.fillStyle = rgba("#ffffff", 0.7); g.beginPath(); g.arc(cx - R * 0.45, cy - R * 0.45, R * 0.14, 0, TAU); g.fill();
  }
  const hh = h * 0.5;
  g.fillStyle = rgba(pal.light, 0.9);
  for (const sd of [-1, 1]) { g.beginPath(); g.arc(x + sd * w * 0.5, y - hh * 0.3, hh * 0.42, 0, TAU); g.fill(); curl(g, x + sd * w * 0.5, y - hh * 0.3, hh * 0.34, sd, pal.line, 1.5); }
}

function chochin(g, x, y, s, col, glow) {
  // big hanging red paper lantern: gold caps, black ribs, kanji-ish gold band, tassel
  if (glow) glowDot(g, x, y + 14 * s, 36 * s, glow, 0.55);
  g.strokeStyle = "#1a0c10"; g.lineWidth = 1.4; g.beginPath(); g.moveTo(x, y - 14 * s); g.lineTo(x, y); g.stroke();
  g.fillStyle = col; g.beginPath(); g.ellipse(x, y + 14 * s, 11 * s, 14 * s, 0, 0, TAU); g.fill();
  g.fillStyle = rgba("#ffffff", 0.35); g.beginPath(); g.ellipse(x - 4 * s, y + 11 * s, 2.6 * s, 8 * s, 0, 0, TAU); g.fill();
  g.strokeStyle = "#2a0c10"; g.lineWidth = 1; for (let i = -2; i <= 2; i += 1) { g.beginPath(); g.ellipse(x, y + 14 * s, 11 * s, Math.abs(i) * 2.8 * s + 0.1, 0, 0, TAU); g.stroke(); }
  g.fillStyle = "#e8b44a"; g.fillRect(x - 12 * s * 0.55, y + 12 * s, 12 * s * 1.1, 3 * s);
  g.strokeStyle = "#1a0c10"; g.lineWidth = 1.4; g.beginPath(); g.ellipse(x, y + 14 * s, 11 * s, 14 * s, 0, 0, TAU); g.stroke();
  g.fillStyle = "#1a0c10"; g.fillRect(x - 6 * s, y - 1 * s, 12 * s, 3.5 * s); g.fillRect(x - 6 * s, y + 25.5 * s, 12 * s, 3.5 * s);
  g.fillStyle = "#e8b44a"; g.fillRect(x - 6 * s, y + 0.2 * s, 12 * s, 1.2 * s); g.fillRect(x - 6 * s, y + 26.7 * s, 12 * s, 1.2 * s);
  g.strokeStyle = "#e8b44a"; g.lineWidth = 1.4; g.beginPath(); g.moveTo(x, y + 29 * s); g.lineTo(x, y + 36 * s); g.stroke();
  g.beginPath(); g.moveTo(x - 3 * s, y + 36 * s); g.lineTo(x + 3 * s, y + 36 * s); g.stroke();
}

/** Shrine hall (haiden): red lacquer pillars, white walls, gold-trimmed black tiled roof, glowing doors. */
function shrineHall(g, x, baseY, w, h, pal) {
  const L = x - w / 2;
  g.fillStyle = pal.wall || "#f4ead8"; g.fillRect(L, baseY - h, w, h);
  g.fillStyle = rgba("#000000", 0.14); g.fillRect(x + w * 0.2, baseY - h, w * 0.3, h);
  g.fillStyle = pal.door || "#ffd890"; g.fillRect(x - w * 0.22, baseY - h * 0.85, w * 0.44, h * 0.85);
  g.strokeStyle = "#5a1414"; g.lineWidth = 1.3; for (let i = 1; i < 6; i += 1) { g.beginPath(); g.moveTo(x - w * 0.22 + (w * 0.44 * i) / 6, baseY - h * 0.85); g.lineTo(x - w * 0.22 + (w * 0.44 * i) / 6, baseY); g.stroke(); }
  g.beginPath(); g.moveTo(x - w * 0.22, baseY - h * 0.45); g.lineTo(x + w * 0.22, baseY - h * 0.45); g.stroke();
  glowDot(g, x, baseY - h * 0.4, w * 0.5, pal.door || "#ffd890", 0.3);
  for (let i = 0; i < 5; i += 1) {
    const px = L + 2 + (i * (w - 8)) / 4;
    g.fillStyle = "#b8242a"; g.fillRect(px - 3, baseY - h, 6, h);
    g.fillStyle = "#e0584a"; g.fillRect(px - 3, baseY - h, 2, h);
    g.fillStyle = GOLDC; g.fillRect(px - 4, baseY - h, 8, 3); g.fillRect(px - 4, baseY - 5, 8, 2);
  }
  g.fillStyle = "#b8242a"; g.fillRect(L - 2, baseY - h * 0.8, w + 4, 4);
  const rw = w * 0.66, rh = h * 0.8;
  g.fillStyle = pal.roof || "#1c1820";
  g.beginPath(); g.moveTo(x - rw - 12, baseY - h + 6); g.quadraticCurveTo(x - rw * 0.7, baseY - h - 2, x - rw * 0.4, baseY - h - rh); g.lineTo(x + rw * 0.4, baseY - h - rh); g.quadraticCurveTo(x + rw * 0.7, baseY - h - 2, x + rw + 12, baseY - h + 6); g.closePath(); g.fill();
  g.fillStyle = pal.roofLight || "#4a4a6a"; g.beginPath(); g.moveTo(x - rw - 12, baseY - h + 6); g.quadraticCurveTo(x - rw * 0.7, baseY - h - 2, x - rw * 0.4, baseY - h - rh); g.lineTo(x - rw * 0.1, baseY - h - rh); g.quadraticCurveTo(x - rw * 0.4, baseY - h - 4, x - rw * 0.36, baseY - h + 4); g.closePath(); g.fill();
  g.strokeStyle = "rgba(0,0,0,.4)"; g.lineWidth = 1; for (let i = 1; i < 8; i += 1) { const yy = baseY - h - rh + (rh * i) / 8; const k = 0.4 + 0.6 * (i / 8); g.beginPath(); g.moveTo(x - rw * k - 8 * (i / 8), yy); g.lineTo(x + rw * k + 8 * (i / 8), yy); g.stroke(); }
  g.strokeStyle = GOLDC; g.lineWidth = 2; g.beginPath(); g.moveTo(x - rw - 12, baseY - h + 7); g.quadraticCurveTo(x - rw * 0.7, baseY - h - 1, x - rw * 0.4, baseY - h - rh); g.moveTo(x + rw + 12, baseY - h + 7); g.quadraticCurveTo(x + rw * 0.7, baseY - h - 1, x + rw * 0.4, baseY - h - rh); g.stroke();
  g.fillStyle = GOLDC; g.fillRect(x - rw * 0.42, baseY - h - rh - 4, rw * 0.84, 4);
  for (const sd of [-1, 1]) { g.beginPath(); g.moveTo(x + sd * rw * 0.42, baseY - h - rh - 4); g.lineTo(x + sd * (rw * 0.42 + 8), baseY - h - rh - 14); g.lineTo(x + sd * (rw * 0.42 + 2), baseY - h - rh - 3); g.fill(); }
  // gold crest on the gable
  g.fillStyle = GOLDC; g.beginPath(); g.arc(x, baseY - h - rh * 0.45, 6, 0, TAU); g.fill(); g.fillStyle = "#b8242a"; g.beginPath(); g.arc(x, baseY - h - rh * 0.45, 3, 0, TAU); g.fill();
}

/** Leaf-textured canopy: outlined pointed leaves scattered over the clump edges (ginkgo/maple feel). */
function leafTex(g, blobs, cols, line, r, n = 6, size = 5) {
  for (const b of blobs) for (let i = 0; i < n; i += 1) {
    const a = r() * TAU, d = b.r * (0.55 + r() * 0.5), lx = b.x + Math.cos(a) * d, ly = b.y + Math.sin(a) * d * 0.8;
    g.save(); g.translate(lx, ly); g.rotate(a + 0.6);
    g.fillStyle = cols[Math.floor(r() * cols.length)];
    g.beginPath(); g.moveTo(-size, 0); g.quadraticCurveTo(0, -size * 0.8, size, 0); g.quadraticCurveTo(0, size * 0.8, -size, 0); g.fill();
    g.strokeStyle = line; g.lineWidth = 0.9; g.stroke(); g.restore();
  }
}

/** Bottom-edge foreground silhouette: ink-dark blades with a lit edge, plus per-world accents. */
function foreStrip(g, h, o, r) {
  const base = h;
  g.lineCap = "round";
  for (let layer = 0; layer < 2; layer += 1) {
    const n = layer ? 120 : 90;
    for (let i = 0; i < n; i += 1) {
      const x = r() * TILE, hh = (layer ? 20 : 34) + r() * (layer ? 24 : 40), lean = (r() - 0.5) * 22;
      rep(x, 20, () => {
        g.fillStyle = layer ? o.dark : o.mid;
        g.beginPath(); g.moveTo(x - 4, base); g.quadraticCurveTo(x - 1 + lean * 0.3, base - hh * 0.6, x + lean, base - hh); g.quadraticCurveTo(x + 3 + lean * 0.3, base - hh * 0.5, x + 4, base); g.fill();
        if (!layer) { g.strokeStyle = o.rim; g.lineWidth = 1; g.beginPath(); g.moveTo(x - 3.5, base - 2); g.quadraticCurveTo(x - 1 + lean * 0.3, base - hh * 0.6, x + lean, base - hh); g.stroke(); }
      });
    }
  }
  g.fillStyle = o.dark; g.fillRect(0, base - 6, TILE, 8);
  if (o.accent) o.accent(g, base, r);
}

const GOLDL = "#ffe08a";

const V2 = {};
const RED = ["#d8302a", "#e8402a", "#c42a30"];

V2.clover = {
  ink: { clouds: { w: 1.7, col: "#7a68ae" }, mid: { w: 1.1, col: "#6a88a8" }, mid2: { w: 1.6, col: "#34466a" }, near: { w: 2.4, col: "#241226", rim: "#fff2c8" }, fringe: { w: 2, col: "#2a1424" } },
  clouds(g, w, h, r) {
    const pal = { light: "#ffffff", base: "#f6f1ff", shade: "#b8b0e8", line: "#6a5aa0", lx: 0.25, rim: "#fff6d8" };
    for (const [x, y, cw] of [[180, h - 70, 300], [720, h - 150, 360], [1100, h - 40, 260]]) rep(x, cw, (xx, rr) => kumo(g, xx, y, cw, 70, pal, rr));
  },
  mid2(g, w, h, r) {
    shrineHall(g, 590, h - 32, 88, 38, { roof: "#2a3250", roofLight: "#5a6aa0" });
    for (const [x, s] of [[520, 0.5], [660, 0.5]]) torii(g, x, h - 30, s, { post: "#d8302a", shade: "#9a1c20", top: "#14090c" });
  },
  near(g, w, h, r) {
    const base = h - 4;
    lanternString(g, 60, 400, base - 150, 26, 7, RED, rng(11), "#ffb050");
    lanternString(g, 960, 1260, base - 140, 22, 6, RED, rng(12), "#ffb050");
    rep(1000, 80, (xx, rr) => tree(g, xx, base - 4, 1.1, { dark: "#9a1c28", mid: "#d8402e", light: "#ff8a3c", spark: "#ffd27a", trunk: "#5a3e3a", trunkShade: "#3a2420" }, rr, (cr) => leafTex(g, cr, ["#ff6a3a", "#ffa040", "#d8302a"], "#4a1218", rr, 6, 4.5)));
    for (const px of [300, 560]) rep(px, 20, () => { g.fillStyle = "#b8242a"; g.fillRect(px - 2, base - 58, 4, 58); g.fillStyle = "#e8b44a"; g.fillRect(px - 3, base - 58, 6, 3); });
  },
  ground(g, w, h, r) {
    for (let i = 0; i < 12; i += 1) { const x = r() * TILE, y = 96 + r() * 44; rep(x, 30, () => { g.fillStyle = "#4a9a60"; g.beginPath(); g.ellipse(x, y, 11, 4.5, 0, 0, TAU); g.fill(); g.strokeStyle = "#1c3a2a"; g.lineWidth = 1.2; g.stroke(); g.fillStyle = "#ffb0cc"; g.beginPath(); g.ellipse(x + 2, y - 3, 3.4, 2.4, 0.3, 0, TAU); g.fill(); g.strokeStyle = "#a04a6a"; g.lineWidth = 0.8; g.stroke(); }); }
    for (let i = 0; i < 16; i += 1) { const x = r() * TILE, y = 50 + r() * 100; g.strokeStyle = rgba("#ffd86a", 0.7); g.lineWidth = 1; g.beginPath(); g.ellipse(x, y, 7, 2.6, 0, 0, TAU); g.stroke(); }
  },
  fore: { dark: "#14281c", mid: "#24523a", rim: "#7fd08a", accent(g, base, r) { for (let i = 0; i < 40; i += 1) { const x = r() * TILE, y = base - 6 - r() * 22; g.fillStyle = ["#ff8ab8", "#ffffff", "#ffd0e0"][i % 3]; for (let k = 0; k < 5; k += 1) { g.beginPath(); g.ellipse(x + Math.cos(k * 1.26) * 3.4, y + Math.sin(k * 1.26) * 3.4, 2.6, 1.7, k * 1.26, 0, TAU); g.fill(); } g.fillStyle = "#ffd040"; g.beginPath(); g.arc(x, y, 1.5, 0, TAU); g.fill(); } } },
};

V2.orchard = {
  ink: { clouds: { w: 1.7, col: "#4a2a6e" }, mid: { w: 1.1, col: "#8a5a6a" }, mid2: { w: 1.7, col: "#3a1a28" }, near: { w: 2.5, col: "#2a1020", rim: "#ffd25a" }, fringe: { w: 2, col: "#2a1020" } },
  clouds(g, w, h, r) {
    const pal = { light: "#f0daf6", base: "#b69ad8", shade: "#6a4a9a", line: "#3e2468", lx: -0.2, rim: "#ffe9b0" };
    for (const [x, y, cw] of [[160, h - 60, 320], [640, h - 150, 380], [1060, h - 30, 280], [380, h - 240, 220]]) rep(x, cw, (xx, rr) => kumo(g, xx, y, cw, 78, pal, rr));
  },
  mid2(g, w, h, r) {
    torii(g, 410, h - 32, 0.6, { post: "#c42a30", shade: "#7a1218", top: "#14090c" });
    shrineHall(g, 1010, h - 30, 78, 34, { wall: "#f0dcc0", roof: "#2a1a22", roofLight: "#7a4a4a", door: "#ffc870" });
    for (const lx of [480, 900]) chochin(g, lx, h - 150, 0.7, "#d8302a", "#ffb050");
  },
  near(g, w, h, r) {
    const base = h - 4;
    rep(850, 70, () => torii(g, 850, base, 1.25, { post: "#c42a30", shade: "#7a1218", top: "#14090c", light: "#ff7a5a" }));
    for (const [cx, cy] of [[792, base - 82], [908, base - 82]]) chochin(g, cx, cy, 0.8, "#d8302a", "#ffb050");
  },
  fore: { dark: "#2a1018", mid: "#5a2a22", rim: "#e0a040", accent(g, base, r) {
    for (let i = 0; i < 34; i += 1) { const x = r() * TILE, y = base - 5 - r() * 26; g.save(); g.translate(x, y); g.rotate(r() * TAU); g.fillStyle = ["#ffd84a", "#f0a020", "#e0602a"][i % 3]; g.beginPath(); g.moveTo(-6, 0); g.quadraticCurveTo(0, -5, 6, 0); g.quadraticCurveTo(0, 5, -6, 0); g.fill(); g.strokeStyle = "#3a1410"; g.lineWidth = 1; g.stroke(); g.restore(); }
    for (const lx of [200, 700, 1100]) { glowDot(g, lx, base - 16, 34, "#ffb050", 0.6); g.fillStyle = "#c42a30"; g.beginPath(); g.ellipse(lx, base - 14, 7, 9, 0, 0, TAU); g.fill(); g.strokeStyle = "#14090c"; g.lineWidth = 1.3; g.stroke(); g.fillStyle = GOLDC; g.fillRect(lx - 4, base - 24, 8, 2.4); g.fillRect(lx - 4, base - 5, 8, 2.4); }
  } },
};

V2.hollow = {
  ink: { clouds: { w: 1.6, col: "#ff8a3c" }, mid: { w: 1.1, col: "#5a1c24" }, mid2: { w: 1.7, col: "#0c0408" }, near: { w: 2.6, col: "#06020a", rim: "#ff9a4a" } },
  clouds(g, w, h, r) {
    const pal = { light: "#8a4a54", base: "#5a2a3a", shade: "#2a1020", line: "#ff9a4a", lx: 0, rim: "#ffb070" };
    for (const [x, y, cw] of [[260, h - 120, 340], [900, h - 200, 380]]) rep(x, cw, (xx, rr) => kumo(g, xx, y, cw, 74, pal, rr));
  },
  mid2(g, w, h, r) {
    shrineHall(g, 1010, h - 26, 76, 32, { wall: "#3a1a22", door: "#ff9a4a", roof: "#12080c", roofLight: "#5a2a2a" });
    for (let i = 0; i < 6; i += 1) torii(g, 1130 + i * 26, h - 24, 0.34, { post: "#8a1820", shade: "#4a0c10", top: "#08040a" });
    for (const lx of [940, 1080]) chochin(g, lx, h - 120, 0.6, "#c42a30", "#ff8a3c");
  },
  near(g, w, h, r) {
    const base = h - 4;
    for (const cx of [586, 694]) chochin(g, cx, base - 120, 0.85, "#d8302a", "#ff8a3c");
    lanternString(g, 120, 560, base - 170, 26, 8, RED, rng(21), "#ff8a3c");
    for (let i = 0; i < 26; i += 1) { const x = r() * TILE, y = base - 12 - r() * 40; glowDot(g, x, y, 5, "#ffb04a", 0.9); }
    for (let i = 0; i < 18; i += 1) { const x = r() * TILE; g.strokeStyle = rgba("#ff7a3c", 0.85); g.lineWidth = 1.2; g.beginPath(); g.moveTo(x, base); g.lineTo(x + 6, base - 10); g.lineTo(x + 2, base - 18); g.stroke(); }
  },
  fore: { dark: "#08030a", mid: "#1c0c14", rim: "#ff8a3c", accent(g, base, r) {
    for (let i = 0; i < 20; i += 1) { const x = r() * TILE, y = base - 8 - r() * 28; g.strokeStyle = "#ff6a2c"; g.lineWidth = 1.4; g.beginPath(); g.moveTo(x, y); g.lineTo(x + 8 + r() * 10, y - 4 + r() * 8); g.lineTo(x + 18 + r() * 10, y); g.stroke(); glowDot(g, x, y, 8, "#ff8a3c", 0.7); }
  } },
};

V2.glass = {
  ink: { clouds: { w: 1.6, col: "#7a96c8" }, mid: { w: 1.1, col: "#7a98b8" }, mid2: { w: 1.6, col: "#2a3a5a" }, near: { w: 2.4, col: "#1c2a4a", rim: "#ffffff" }, fringe: { w: 2, col: "#1c2a4a" } },
  clouds(g, w, h, r) {
    const pal = { light: "#ffffff", base: "#eef6ff", shade: "#a8bce8", line: "#6a86c0", lx: -0.25, rim: "#ffffff" };
    for (const [x, y, cw] of [[220, h - 90, 320], [800, h - 190, 340], [1120, h - 40, 240]]) rep(x, cw, (xx, rr) => kumo(g, xx, y, cw, 66, pal, rr));
  },
  mid2(g, w, h, r) {
    torii(g, 470, h - 28, 0.55, { post: "#d8302a", shade: "#9a1c20", top: "#14090c" });
    shrineHall(g, 1010, h - 30, 70, 30, { wall: "#f4f2ee", roof: "#2a2a44", roofLight: "#6a6a9a", door: "#ffd890" });
    taikoBridge(g, 300, h - 20, 120, { rail: "#c42a30", deck: "#7a3a30", cap: "#e8b44a" });
  },
  near(g, w, h, r) {
    const base = h - 4;
    lanternString(g, 280, 840, base - 140, 24, 8, RED, rng(31), "#ffd090");
    for (const cx of [160, 1000, 1220]) rep(cx, 40, (xx, rr) => { clump(g, xx, base - 12, 22, { dark: "#2f6a4a", mid: "#4a8a5a", light: "#7ab87a", line: "#12281c" }, rr, { n: 6 }); g.fillStyle = "#ff5a7a"; for (let k = 0; k < 7; k += 1) { g.beginPath(); g.arc(xx - 18 + k * 6 + rr() * 3, base - 18 - rr() * 14, 3.4, 0, TAU); g.fill(); g.strokeStyle = "#5a1426"; g.lineWidth = 0.9; g.stroke(); g.fillStyle = "#ffd86a"; g.fillRect(xx - 18 + k * 6 + 1, base - 19, 1.6, 1.6); g.fillStyle = "#ff5a7a"; } g.fillStyle = "#ffffff"; g.beginPath(); g.ellipse(xx, base - 36, 18, 5, 0, Math.PI, TAU); g.fill(); });
  },
  fore: { dark: "#14224a", mid: "#2a4a7a", rim: "#d8ecff", accent(g, base, r) {
    for (let i = 0; i < 30; i += 1) { const x = r() * TILE, y = base - 6 - r() * 26; g.fillStyle = "#ffffff"; g.beginPath(); g.ellipse(x, y, 3, 1.4, 0, 0, TAU); g.fill(); }
    for (let i = 0; i < 12; i += 1) { const x = r() * TILE, y = base - 10 - r() * 18; g.fillStyle = "#ff5a7a"; g.beginPath(); g.arc(x, y, 3.2, 0, TAU); g.fill(); g.strokeStyle = "#5a1426"; g.lineWidth = 0.9; g.stroke(); }
  } },
};

V2.spire = {
  ink: { clouds: { w: 1.6, col: "#1a1048" }, mid: { w: 1.1, col: "#1a1448" }, mid2: { w: 1.7, col: "#0a0828" }, near: { w: 2.5, col: "#05031a", rim: "#cfc8ff" }, fringe: { w: 2, col: "#0c0828" } },
  clouds(g, w, h, r) {
    const pal = { light: "#a8a0e8", base: "#6a5ac0", shade: "#2a2068", line: "#120a3a", lx: -0.3, rim: "#ffe9a0" };
    for (const [x, y, cw] of [[240, h - 80, 340], [820, h - 190, 380], [1120, h - 30, 240]]) rep(x, cw, (xx, rr) => kumo(g, xx, y, cw, 74, pal, rr));
  },
  mid2(g, w, h, r) {
    const ix = 330, iy = h - 100;
    moonIsle(g, ix, iy, 1.0, { haze: 0.12 });
    shrineHall(g, ix, iy, 64, 28, { wall: "#cfc8f0", roof: "#12082a", roofLight: "#4a3a8a", door: "#ffe9a0" });
    glowDot(g, ix, iy - 14, 70, "#ffe9a0", 0.35);
    for (const lx of [260, 400]) chochin(g, lx, iy - 60, 0.5, "#c42a50", "#ffd890");
  },
  near(g, w, h, r) {
    const base = h - 4;
    rep(820, 70, () => torii(g, 820, base, 1.35, { post: "#14101e", shade: "#0a0812", top: "#05040c", light: "#6a5a9a", gold: "#ffd86a" }));
    for (const cx of [764, 876]) chochin(g, cx, base - 96, 0.8, "#c42a50", "#ffd890");
    lanternString(g, 60, 360, base - 130, 22, 6, ["#c42a50", "#6a4ae0", "#ffd86a"], rng(41), "#ffd890");
  },
  fore: { dark: "#0a0830", mid: "#1c2a5a", rim: "#6ad0ff", accent(g, base, r) {
    for (let i = 0; i < 34; i += 1) { const x = r() * TILE, y = base - 8 - r() * 28; glowDot(g, x, y, 11, i % 2 ? "#6ad0ff" : "#c8a0ff", 0.8); g.fillStyle = "#f0fbff"; g.beginPath(); g.arc(x, y, 1.8, 0, TAU); g.fill(); }
  } },
};

V2.guild = {
  ink: { props: { w: 2, col: "#120804" } },
  props(g, w, h, r) {
    const base = h;
    // red wagasa umbrella in a stand, gold-capped
    g.fillStyle = "#3a2216"; g.fillRect(588, base - 8, 26, 8); g.fillRect(598, base - 26, 6, 18);
    g.fillStyle = "#c42a30"; g.beginPath(); g.moveTo(560, base - 40); g.quadraticCurveTo(601, base - 80, 642, base - 40); g.quadraticCurveTo(601, base - 46, 560, base - 40); g.fill();
    g.strokeStyle = "#7a1218"; g.lineWidth = 1.2; for (let k = -2; k <= 2; k += 1) { g.beginPath(); g.moveTo(601, base - 66); g.lineTo(601 + k * 17, base - 42); g.stroke(); }
    g.fillStyle = "#e8b44a"; g.fillRect(599, base - 70, 4, 6); g.fillRect(559, base - 41, 84, 2);
    // gold fittings on the katana rack posts
    g.fillStyle = "#e8b44a"; for (const rx of [612, 668]) { g.fillRect(rx - 1, base - 48, 6, 3); g.fillRect(rx - 1, base - 6, 6, 2); }
  },
};

(function enrich2() {
  for (const [id, ex] of Object.entries(V2)) {
    const t = THEMES[id]; if (!t) continue;
    const L = t.layers;
    for (const l of L) if (ex.ink?.[l.id]) l.ink = ex.ink[l.id];
    const wrap = (name, fn) => { if (!fn) return; const i = L.findIndex((l) => l.id === name); if (i < 0) return; const orig = L[i].paint; L[i] = { ...L[i], paint(g, w, h, r) { orig.call(this, g, w, h, r); fn(g, w, h, r); } }; };
    wrap("clouds", ex.clouds); wrap("props", ex.props); wrap("mid2", ex.mid2); wrap("near", ex.near); wrap("ground", ex.ground);
    if (ex.fore) L.push({ id: "fore", h: 90, p: 1.35, front: true, edge: "bottom", paint(g, w, h, r) { foreStrip(g, h, ex.fore, r); } });
  }
  // orchard: ginkgo gold canopy with red persimmons and textured leaves
  const o = THEMES.orchard.layers.find((l) => l.id === "near");
  const src = o.paint.toString();
  void src;
})();

/** Unknown/future worlds: build a pleasant anime meadow from the zone's own colors. */
function genericTheme(zone) {
  const sky = zone?.sky || ["#7ecbff", "#d9f7c4"];
  const hill = zone?.hill || "#67b86d";
  const groundC = zone?.ground || "#3d9a45";
  const t = { ...THEMES.clover };
  t.sky = [[0, mix(sky[0], "#000033", 0.15)], [0.5, sky[0]], [0.85, sky[1]], [1, mix(sky[1], "#ffffff", 0.4)]];
  t.layers = THEMES.clover.layers.map((L) => {
    if (L.id === "near") return { ...L, paint(g, w, h, r) {
      const base = h - 4;
      const pal = { dark: mix(hill, "#000000", 0.35), mid: hill, light: mix(hill, "#ffffff", 0.35) };
      for (let x = 0; x < TILE; x += 22) rep(x, 30, (xx, r) => clump(g, xx, base - 10 - r() * 8, 18 + r() * 8, pal, r, { n: 5 }));
      for (const tx of [120, 520, 900]) rep(tx, 90, (xx, r) => tree(g, xx, base - 4, 1.4, { ...pal, trunk: "#5a3a2a", trunkShade: "#3a2418" }, rng(tx)));
      for (const lx of [330, 720, 1150]) rep(lx, 20, (xx, r) => stoneLantern(g, xx, base, 0.9, { stone: "#b8b6ad", stoneShade: "#86847e", glow: "#ffe6a0" }, false));
    } };
    if (L.id === "ground") return { ...L, fill: mix(groundC, "#000000", 0.4) };
    return L;
  });
  return t;
}

// ---------------------------------------------------------------- runtime

let scene = null; // { key, theme, layers: [{ spec, canvas, ready }], queue, starCanvas }
// Painted tiles stay for the life of the page. A resize must not roll a new cloud field.
const bakedLayers = new Map();
const sprites = {};

function themeFor(zone) {
  return THEMES[zone?.id] || genericTheme(zone);
}

function groundLine(map) {
  if (!map) return 486;
  if (typeof map.groundY === "number") return map.groundY;
  const plats = map.platforms || [];
  if (!plats.length) return (map.h || map.height || 560) - 74;
  return plats.reduce((m, p) => Math.max(m, p.y), -Infinity);
}

// Layers are painted at exactly the scale they are shown at (device px per CSS px, times the
// backdrop scale), so each frame is a 1:1 blit with no resampling. That matters on phones
// where canvas falls back to the CPU.
function ensureScene(zone, out = Math.min(2, globalThis.devicePixelRatio || 1), k = 1) {
  const o = Math.round(out * 100) / 100, kk = Math.round(k * 100) / 100;
  const key = `${zone?.id || "?"}|${o}|${kk}`;
  if (scene && scene.key === key) return scene;
  const theme = themeFor(zone);
  const seed = hash(zone?.id || "x");
  const layers = theme.layers
    .map((spec) => ({ spec, seed: seed + theme.layers.indexOf(spec) * 101, canvas: null, failed: false, scale: spec.p >= 1 ? o : o * kk }));
  scene = { key, zoneId: zone?.id || "x", theme, out: o, k: kk, layers };
  return scene;
}

/** Paint pending layers until the time budget is spent (keeps zone changes hitch-free). Returns true if all ready. */
/** Bold lineart + rim light for a freshly painted layer: thresholded silhouette dilated into ink, plus a lit edge. */
function inkPass(c, g, L) {
  const { w, col, rim, rimA = 0.85, rimW = 1.6 } = L.spec.ink;
  const W = c.width, H = c.height;
  const px = Math.max(1, Math.round(w * L.scale));
  const m = makeCanvas(W, H, 1);
  m.g.setTransform(1, 0, 0, 1, 0, 0);
  m.g.drawImage(c, 0, 0);
  const id = m.g.getImageData(0, 0, W, H), d = id.data;
  const [ir, ig, ib] = hex(col);
  for (let i = 0; i < d.length; i += 4) { if (d[i + 3] >= 150) { d[i] = ir; d[i + 1] = ig; d[i + 2] = ib; d[i + 3] = 255; } else d[i + 3] = 0; }
  m.g.putImageData(id, 0, 0);
  g.save(); g.setTransform(1, 0, 0, 1, 0, 0);
  if (rim) {
    const dd = Math.max(1, Math.round(rimW * L.scale));
    const t = makeCanvas(W, H, 1); t.g.setTransform(1, 0, 0, 1, 0, 0);
    t.g.drawImage(m.c, 0, 0);
    t.g.globalCompositeOperation = "destination-out"; t.g.drawImage(m.c, dd, dd); t.g.drawImage(m.c, dd, 0);
    t.g.globalCompositeOperation = "source-in"; t.g.fillStyle = rim; t.g.fillRect(0, 0, W, H);
    g.globalAlpha = rimA; g.drawImage(t.c, 0, 0); g.globalAlpha = 1;
  }
  g.globalCompositeOperation = "destination-over";
  const seen = new Set();
  const n = px >= 2 ? 12 : 8;
  for (let i = 0; i < n; i += 1) {
    const a = (i / n) * TAU, dx = Math.round(Math.cos(a) * px), dy = Math.round(Math.sin(a) * px);
    if (seen.has(dx + "," + dy)) continue; seen.add(dx + "," + dy);
    g.drawImage(m.c, dx, dy);
    if (dx) g.drawImage(m.c, dx > 0 ? dx - W : dx + W, dy);
  }
  g.restore();
}

function layerSkipped(spec, low) {
  // Drifting cloud layers are part of the picture. Skipping them and painting
  // them later makes a new cloud field pop in over the grove.
  if (spec.drift) return false;
  return !!(low && spec.front);
}

function buildStep(sc, budgetMs = 12, low = false) {
  const t0 = performance.now();
  for (const L of sc.layers) {
    if (L.canvas || L.failed) continue;
    if (layerSkipped(L.spec, low)) continue;
    const bakeId = `${sc.zoneId}|${L.spec.id}|${L.seed}|${L.scale}`;
    const kept = bakedLayers.get(bakeId);
    if (kept) {
      L.canvas = kept.canvas;
      L.top = kept.top;
      continue;
    }
    try {
      const { c, g } = makeCanvas(TILE, L.spec.h, L.scale);
      curR = rng(L.seed);
      L.spec.paint(g, TILE, L.spec.h, curR);
      if (L.spec.ink) { try { inkPass(c, g, L); } catch { /* pixel readback unavailable: skip lineart */ } }
      // Crop fully transparent rows: less memory, fewer pixels blended per frame.
      let top = 0, bot = c.height - 1;
      try {
        const a = g.getImageData(0, 0, c.width, c.height).data, W4 = c.width * 4;
        const rowEmpty = (y) => { for (let i = y * W4 + 3; i < (y + 1) * W4; i += 16) if (a[i]) return false; return true; };
        while (top < bot && rowEmpty(top)) top += 1;
        while (bot > top && rowEmpty(bot)) bot -= 1;
      } catch { /* unsupported: keep the whole tile */ }
      if (top > 0 || bot < c.height - 1) {
        const cut = makeCanvas(c.width, bot - top + 1, 1);
        cut.g.setTransform(1, 0, 0, 1, 0, 0);
        cut.g.drawImage(c, 0, top, c.width, bot - top + 1, 0, 0, c.width, bot - top + 1);
        L.canvas = cut.c;
      } else L.canvas = c;
      L.top = top; // device rows cropped off the top
      bakedLayers.set(bakeId, { canvas: L.canvas, top: L.top });
    } catch (error) {
      L.failed = true;
      console.error("Acornvale world layer failed", sc.key, L.spec?.id || "", error);
    }
    if (performance.now() - t0 > budgetMs) return false;
  }
  return sc.layers.every((L) => L.canvas || L.failed || layerSkipped(L.spec, low));
}

/** Paint every layer of a world now (e.g. behind a loading screen). */
export function prewarm(zone, low = false, out, viewH = 480) {
  let sc;
  try {
    sc = ensureScene(zone, out, viewScale({ h: viewH }));
    while (!buildStep(sc, 1e9, low));
  } catch (error) {
    console.error("Acornvale world failed to build", zone?.id || "", error);
    throw error;
  }
  const attempted = sc.layers.filter((L) => !layerSkipped(L.spec, low));
  if (attempted.length && attempted.every((L) => L.failed)) {
    const error = new Error(`Could not build ${zone?.id || "this grove"}`);
    console.error("Acornvale world failed to build", error);
    throw error;
  }
}

function sprite(key, size, paint) {
  if (sprites[key]) return sprites[key];
  const { c, g } = makeCanvas(size, size, 2);
  paint(g, size);
  sprites[key] = c;
  return c;
}
function glowSprite(col) {
  return sprite(`glow${col}`, 64, (g, s) => glowDot(g, s / 2, s / 2, s / 2, col, 1));
}

function drawSkyGradient(ctx, theme, view, horizon) {
  // gradient stops are spread from the top of the screen to the ground line
  const g = ctx.createLinearGradient(0, Math.min(0, horizon - 700), 0, horizon);
  for (const [s, c] of theme.sky) g.addColorStop(s, c);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, view.w, view.h);
}

function viewScale(view) {
  // short phone views get a slightly smaller backdrop so mountains still clear the platforms
  return clamp(view.h / 640, 0.72, 1.15);
}

function drawLayer(ctx, sc, L, view, shot, drop, horizonY, low = false) {
  const spec = L.spec;
  if (!L.canvas) return;
  const now = performance.now();
  const k = spec.p >= 1 ? 1 : sc.k;
  const S = L.scale;                       // device px per CSS px of this tile
  const tw = TILE * k, th = spec.h * k;    // CSS size of one tile copy
  // Drift stays on in low mode. Turning it off snapped the field back to
  // the start of the tile, which reads as a brand new cloud layout.
  const drift = spec.drift ? (now / 1000) * spec.drift : 0;
  let bottom = horizonY + spec.dy * k + shot.y * (1 - spec.p);
  if (spec.anchor === "top") bottom = th - shot.y * spec.p * 0.2;
  if (spec.front) bottom = th;
  if (spec.edge === "bottom") bottom = view.h + 2;
  const top = Math.round((bottom - th) * sc.out) / sc.out + L.top / sc.out; // snap to device pixels
  const h = L.canvas.height / sc.out;
  if (top > view.h || top + h < 0) return;
  let ox = -((shot.x * spec.p + drift) % tw);
  if (ox > 0) ox -= tw;
  ox = Math.round(ox * sc.out) / sc.out;
  const cw = L.canvas.width;
  for (let x = ox; x < view.w; x += tw) {
    const vx0 = Math.max(x, 0), vx1 = Math.min(x + tw, view.w);
    if (vx1 <= vx0) continue;
    const sx = Math.round((vx0 - x) * sc.out), sw = Math.min(cw - sx, Math.round((vx1 - vx0) * sc.out));
    if (sw <= 0) continue;
    ctx.drawImage(L.canvas, sx, 0, sw, L.canvas.height, vx0, top, sw / sc.out, h);
  }
  void S;
  if (spec.under && top + h < view.h) { ctx.fillStyle = spec.fill || "#000"; ctx.fillRect(0, top + h - 1, view.w, view.h - top - h + 1); }
  if (spec.id === "wall" && top > 0) { ctx.fillStyle = "#1a0e08"; ctx.fillRect(0, 0, view.w, top + 1); }
}

function drawCelestial(ctx, theme, view, horizonY, now, low) {
  if (theme.stars) {
    const st = sprite("stars", 512, (g, s) => {
      const r = rng(77);
      for (let i = 0; i < 260; i += 1) { g.fillStyle = rgba(r() < 0.2 ? "#ffe9c0" : "#ffffff", 0.3 + r() * 0.7); const z = r() < 0.1 ? 1.6 : 0.9; g.fillRect(r() * s, r() * s, z, z); }
    });
    const top = Math.max(0, horizonY - 700);
    ctx.save(); ctx.translate(view.w * 0.45, horizonY * 0.45); ctx.rotate(-0.42);
    const mw = ctx.createLinearGradient(0, -70, 0, 70); mw.addColorStop(0, rgba("#a090ff", 0)); mw.addColorStop(0.5, rgba("#c8b8ff", 0.16)); mw.addColorStop(1, rgba("#a090ff", 0));
    ctx.fillStyle = mw; ctx.fillRect(-view.w * 1.5, -70, view.w * 3, 140); ctx.restore();
    for (let x = 0; x < view.w; x += 512) for (let y = 0; y < horizonY - 60; y += 512) ctx.drawImage(st, x, y, 512, 512);
    if (!low) {
      const r = rng(5);
      for (let i = 0; i < 18; i += 1) {
        const x = r() * view.w, y = r() * (horizonY * 0.75), tw = 0.5 + 0.5 * Math.sin(now / (400 + i * 37) + i * 2);
        ctx.fillStyle = rgba("#ffffff", tw); ctx.fillRect(x - 0.75, y - 3, 1.5, 6); ctx.fillRect(x - 3, y - 0.75, 6, 1.5);
      }
    }
    void top;
  }
  if (theme.sun) {
    const s = theme.sun, x = view.w * s.x, y = Math.min(view.h, horizonY) * s.y + (s.y > 0.5 ? 0 : 0);
    const gs = glowSprite(s.col);
    ctx.globalAlpha = s.a; ctx.drawImage(gs, x - s.r * 2, y - s.r * 2, s.r * 4, s.r * 4); ctx.globalAlpha = 1;
    if (s.disc) { ctx.fillStyle = "#fffbe8"; ctx.beginPath(); ctx.arc(x, y, s.disc, 0, TAU); ctx.fill(); }
  }
  if (theme.moon) {
    const m = theme.moon, x = view.w * m.x, y = Math.max(m.r + 20, horizonY * m.y);
    const moon = sprite("moon", 256, (g, s) => {
      const c = s / 2, R = s * 0.24;
      glowDot(g, c, c, s / 2, "#d8d0ff", 0.6);
      const mg = g.createRadialGradient(c - R * 0.3, c - R * 0.3, R * 0.1, c, c, R);
      mg.addColorStop(0, "#fffdf0"); mg.addColorStop(0.7, "#f4ecd0"); mg.addColorStop(1, "#d8cca8");
      g.fillStyle = mg; g.beginPath(); g.arc(c, c, R, 0, TAU); g.fill();
      g.fillStyle = rgba("#c8b890", 0.45);
      for (const [dx, dy, rr] of [[-0.3, -0.2, 0.18], [0.25, 0.1, 0.22], [-0.05, 0.4, 0.12], [0.35, -0.35, 0.1], [-0.45, 0.25, 0.08]]) { g.beginPath(); g.arc(c + dx * R, c + dy * R, rr * R, 0, TAU); g.fill(); }
    });
    const size = m.r / 0.24 * 2 * (view.w < 500 ? 0.75 : 1);
    ctx.drawImage(moon, x - size / 2, y - size / 2, size, size);
  }
}

function drawShafts(ctx, theme, view, horizonY, now, low) {
  const s = theme.shafts;
  if (!s || low) return;
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  const ox = view.w * s.from;
  for (let i = 0; i < 4; i += 1) {
    const a = s.a * (low ? 0.8 : 0.7 + 0.3 * Math.sin(now / 2600 + i * 1.7));
    const x0 = ox + (i - 1.5) * 70, spread = 90 + i * 40;
    const g = ctx.createLinearGradient(0, 0, 0, horizonY);
    g.addColorStop(0, rgba(s.col, a)); g.addColorStop(1, rgba(s.col, 0));
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(x0 - 14, 0); ctx.lineTo(x0 + 14, 0); ctx.lineTo(x0 - spread * 1.6 + 40, horizonY); ctx.lineTo(x0 - spread * 1.6 - 20, horizonY); ctx.fill();
  }
  ctx.restore();
}

/**
 * Draw everything behind the platforms. Call in screen space (before ctx.translate(-shot.x, ...)).
 * @param zone  snap.zone ({ id, sky, hill, ground, ... })
 * @param map   snap.map (needs platforms or groundY; any width)
 * @param view  { w, h } in CSS px
 * @param shot  camera { x, y } returned by followCamera
 * @param drop  the extra downward offset render.js adds on tall screens
 * @param opts  { low }  low = Effects Low / auto-low: no drift, no twinkle, 1x layer resolution
 */
let staticPlate = null;
let staticHold = "";

function staticLayer(spec, low) {
  if (spec.front || layerSkipped(spec, low)) return false;
  if (spec.drift) return false;
  return true;
}

function staticReady(sc, low) {
  return sc.layers.every((L) => !staticLayer(L.spec, low) || L.canvas || L.failed);
}

function composeStaticPlate(sc, view, shot, drop, horizonY, low) {
  const made = makeCanvas(view.w, view.h, sc.out || 1);
  for (const L of sc.layers) {
    if (!staticLayer(L.spec, low)) continue;
    drawLayer(made.g, sc, L, view, shot, drop, horizonY, low);
  }
  return made.c;
}

export function drawBack(ctx, zone, map, view, shot, drop, now, opts = {}) {
  const low = !!opts.low;
  const out = Math.abs(ctx.getTransform ? ctx.getTransform().a : 1) || 1;
  const sc = ensureScene(zone, Math.min(3, out), viewScale(view));
  buildStep(sc, 12, low);
  const theme = sc.theme;
  const horizonY = groundLine(map) - shot.y + drop; // screen y of the ground line
  const plateKey = `${sc.key}|${Math.round(view.w)}x${Math.round(view.h)}|${Math.round(shot.x)}|${Math.round(shot.y)}|${Math.round(drop)}|${Math.round(horizonY)}|${low ? 1 : 0}`;
  const cached = staticPlate && staticPlate.key === plateKey ? staticPlate.canvas : null;
  drawSkyGradient(ctx, theme, view, horizonY);
  drawCelestial(ctx, theme, view, horizonY, now, low);
  let blitted = false;
  for (const L of sc.layers) {
    if (L.spec.front || (low && L.spec.id === "high")) continue;
    if (L.spec.drift) {
      drawLayer(ctx, sc, L, view, shot, drop, horizonY, low);
      continue;
    }
    if (L.spec.id === "far") drawShafts(ctx, theme, view, horizonY, now, low);
    if (cached) {
      if (!blitted) {
        ctx.drawImage(cached, 0, 0, view.w, view.h);
        blitted = true;
      }
      continue;
    }
    drawLayer(ctx, sc, L, view, shot, drop, horizonY, low);
  }
  if (cached) return;
  if (staticHold === plateKey && staticReady(sc, low)) {
    staticPlate = { key: plateKey, canvas: composeStaticPlate(sc, view, shot, drop, horizonY, low) };
  } else if (staticHold !== plateKey) {
    staticHold = plateKey;
    staticPlate = null;
  }
}

// ---------------------------------------------------------------- front particles

function drawPetal(ctx, x, y, s, rot, col) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.scale(1, 0.55 + 0.45 * Math.sin(rot * 2));
  ctx.fillStyle = col;
  ctx.beginPath(); ctx.moveTo(0, -s); ctx.quadraticCurveTo(s, -s * 0.2, 0, s); ctx.quadraticCurveTo(-s, -s * 0.2, 0, -s); ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,.55)"; ctx.beginPath(); ctx.ellipse(-s * 0.15, -s * 0.2, s * 0.2, s * 0.45, 0, 0, TAU); ctx.fill();
  ctx.restore();
}

/**
 * Draw weather/ambient particles on top of the world (screen space, after ctx.restore()).
 * Replaces petals(). Particles drift with a little parallax against the camera so they feel near.
 */
export function drawFront(ctx, zone, view, shot, now, opts = {}) {
  const theme = scene?.theme || themeFor(zone);
  if (scene && !opts.noFringe && !opts.low) for (const L of scene.layers) if (L.spec.front) drawLayer(ctx, scene, L, view, shot, 0, 0, false);
  const P = theme.particles;
  if (!P) return;
  const low = !!opts.low;
  const reduce = !!opts.reduce;
  const t = reduce ? 0 : now;
  const camX = (shot?.x || 0) * 1.15;
  const W = view.w + 40, H = view.h + 40;
  const n = low ? P.low : P.n;
  for (let i = 0; i < n; i += 1) {
    const r = rng(i * 7919 + 13);
    const sx = r(), sy = r(), sp = 0.6 + r() * 0.8, s = 2.6 + r() * 2.4;
    const col = P.cols[i % P.cols.length];
    let x, y;
    if (P.kind === "ember") {
      x = ((sx * W - camX * 0.6 + Math.sin(t / 700 + i) * 14) % W + W) % W - 20;
      y = H - ((sy * H + t * 0.03 * sp) % H) - 20;
      ctx.globalAlpha = 0.5 + 0.5 * Math.sin(t / 180 + i);
      ctx.fillStyle = col; ctx.fillRect(x, y, s * 0.6, s * 0.6);
      if (!low) { ctx.globalAlpha *= 0.5; ctx.drawImage(glowSprite("#ff8a3c"), x - 7, y - 7, 15, 15); }
      ctx.globalAlpha = 1;
      continue;
    }
    if (P.kind === "dust") {
      x = ((sx * W + Math.sin(t / 2200 + i) * 30 - camX * 0.3) % W + W) % W - 20;
      y = (sy * H + Math.cos(t / 2600 + i) * 20) % H;
      ctx.globalAlpha = 0.35 + 0.3 * Math.sin(t / 900 + i);
      ctx.fillStyle = col; ctx.fillRect(x, y, 1.6, 1.6); ctx.globalAlpha = 1;
      continue;
    }
    const fall = P.kind === "snow" ? 0.028 : 0.04;
    const wind = P.kind === "snow" ? 0.01 : 0.03;
    x = ((sx * W + t * wind * sp - camX + Math.sin(t / 900 + i * 3) * 18) % W + W) % W - 20;
    y = ((sy * H + t * fall * sp) % H) - 20;
    if (P.kind === "petal") drawPetal(ctx, x, y, s, t / 500 * sp + i, col);
    else if (P.kind === "leaf") {
      ctx.save(); ctx.translate(x, y); ctx.rotate(t / 600 * sp + i); ctx.scale(1, 0.5 + 0.5 * Math.sin(t / 300 + i));
      ctx.fillStyle = col; ctx.beginPath(); ctx.ellipse(0, 0, s * 1.3, s * 0.6, 0, 0, TAU); ctx.fill();
      ctx.strokeStyle = "rgba(90,40,10,.5)"; ctx.lineWidth = 0.8; ctx.beginPath(); ctx.moveTo(-s, 0); ctx.lineTo(s, 0); ctx.stroke(); ctx.restore();
    } else if (P.kind === "snow") {
      ctx.fillStyle = col; ctx.globalAlpha = 0.9; ctx.beginPath(); ctx.arc(x, y, s * 0.55, 0, TAU); ctx.fill(); ctx.globalAlpha = 1;
    }
  }
  if (P.fireflies) {
    const k = low ? Math.ceil(P.fireflies / 3) : P.fireflies;
    for (let i = 0; i < k; i += 1) {
      const r = rng(i * 104729 + 7);
      const bx = r() * W, by = view.h * (0.35 + r() * 0.55);
      const x = ((bx + Math.sin(t / (1300 + i * 40) + i) * 30 - camX * 0.8) % W + W) % W - 20;
      const y = by + Math.cos(t / (1100 + i * 30) + i) * 20;
      const a = low ? 0.7 : 0.35 + 0.65 * Math.max(0, Math.sin(t / 600 + i * 1.3));
      const col = P.cols[i % P.cols.length];
      ctx.globalAlpha = a; ctx.drawImage(glowSprite(col), x - 9, y - 9, 18, 18);
      ctx.fillStyle = "#fffbe8"; ctx.fillRect(x - 1, y - 1, 2, 2); ctx.globalAlpha = 1;
    }
  }
  if (P.glints && !low) {
    for (let i = 0; i < P.glints; i += 1) {
      const r = rng(i * 31 + 999);
      const x = r() * view.w, y = view.h * (0.3 + r() * 0.6), a = Math.max(0, Math.sin(t / 500 + i * 2.1)) ** 6;
      if (a < 0.05) continue;
      ctx.fillStyle = rgba("#ffffff", a); ctx.fillRect(x - 0.75, y - 5, 1.5, 10); ctx.fillRect(x - 5, y - 0.75, 10, 1.5);
    }
  }
  if (P.shooting && !low && !reduce) {
    const cyc = (now % 9000) / 9000;
    if (cyc < 0.08) {
      const u = cyc / 0.08, x = view.w * (0.9 - u * 0.6), y = view.h * (0.08 + u * 0.2);
      const g = ctx.createLinearGradient(x, y, x + 70, y - 24); g.addColorStop(0, rgba("#ffffff", 1 - u)); g.addColorStop(1, rgba("#ffffff", 0));
      ctx.strokeStyle = g; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 70, y - 24); ctx.stroke();
    }
  }
}

/** Debug: pixel memory held by the current world's prerendered layers. */
export function stats() {
  if (!scene) return null;
  const px = scene.layers.reduce((a, L) => a + (L.canvas ? L.canvas.width * L.canvas.height : 0), 0);
  return { world: scene.key, layers: scene.layers.length, megapixels: +(px / 1e6).toFixed(2), approxMB: +((px * 4) / 1048576).toFixed(1) };
}

export const WORLD_IDS = Object.keys(THEMES);
export const TILE_WIDTH = TILE;
const api = { drawBack, drawFront, prewarm, stats, WORLD_IDS, TILE_WIDTH };
globalThis.AcornWorldBG = api;
export default api;
