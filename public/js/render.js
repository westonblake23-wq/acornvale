import * as HeroAnim from "./hero-anim.js";
import * as WorldBG from "./world-bg.js";
import { drawFurniture } from "./furniture.js";
import { paintPlacementGuide } from "./house-place.js";
import { drawPlatformLayer } from "./platforms.js";

export function stagePixelRatio() {
  const raw = typeof window !== "undefined" ? (window.devicePixelRatio || 1) : 1;
  let phone = false;
  try {
    phone = (navigator.maxTouchPoints || 0) > 0
      || (typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches);
  } catch {
    phone = false;
  }
  return Math.min(phone ? 1.5 : 2, raw);
}

const fxState = new Map();

function fxRow(key) {
  const id = String(key || "").toLowerCase();
  if (!id) return null;
  let row = fxState.get(id);
  if (!row) {
    row = { hero: { _fx: [] }, holdClass: null, holdUntil: 0 };
    fxState.set(id, row);
  }
  return row;
}

export function noteLevelUp(key, levelLabel) {
  const row = fxRow(key);
  if (!row) return;
  const now = performance.now();
  row.hero.time = now;
  HeroAnim.playLevelUp(row.hero, { level: levelLabel, now });
}

export function noteClassSwap(key, fromClass, toClass) {
  const row = fxRow(key);
  if (!row || !fromClass || !toClass || fromClass === toClass) return;
  const now = performance.now();
  row.hero.time = now;
  row.holdClass = fromClass;
  row.holdUntil = now + HeroAnim.CLASS_SWAP_AT_MS;
  HeroAnim.playClassSwap(row.hero, fromClass, toClass, { now });
}

function drawnClass(key, classId) {
  const row = fxState.get(String(key || "").toLowerCase());
  if (row?.holdClass && performance.now() < row.holdUntil) return row.holdClass;
  return classId;
}
import { framesReady } from "./hero-frames.js";
import { BODY_LAYERS } from "./body-layers.js";
import { heroBody } from "./look.js";

const FONT = "Fredoka, Inter, sans-serif";
const LOOK_SCALE = 0.9;
// In-world heroes only. Title, builder, monsters and NPCs keep their own sizes.
const HERO_DRAW = 1.8;
const WORLD_HERO_SCALE = LOOK_SCALE * HERO_DRAW;

const LOOK = {
  puffhopper: ["#7dcc6a", "#e7f8c8", "ears"],
  petalbit: ["#ff8fb8", "#ffe0ec", "hop"],
  blossombee: ["#ffe08a", "#fff6cf", "wings"],
  shrinepup: ["#f2c1a0", "#ffe8d6", "fluff"],
  bloomkeeper: ["#ff5d8f", "#ffd0e0", "elite"],
  pipkin: ["#ff6b57", "#ffd0c4", "fruit"],
  lanternwisp: ["#ffd56a", "#fff1c2", "wings"],
  bounceapple: ["#e23d4a", "#ffb0b6", "hop"],
  twigling: ["#8a5a32", "#e7c39a", "fluff"],
  grovelantern: ["#ffcf70", "#fff6d4", "elite"],
  coalgrin: ["#4a5160", "#ffb15a", "rock"],
  emberbat: ["#ff7a3c", "#ffd0a8", "wings"],
  hopcinder: ["#6a3a32", "#ff8a55", "hop"],
  ashmite: ["#2e343c", "#8d96a3", "rock"],
  magmamiko: ["#ff4d3a", "#ffd0a0", "elite"],
  shardpip: ["#d7f4ff", "#ffffff", "ice"],
  frostmoth: ["#bfe9ff", "#ffffff", "wings"],
  skipflake: ["#9fd0ea", "#f4fbff", "hop"],
  bellmarsh: ["#7ec8ff", "#e7f6ff", "fluff"],
  shrinefox: ["#f2f6ff", "#ffd0e4", "elite"],
  moonmite: ["#6a5ac8", "#d7d0ff", "fluff"],
  glimwraith: ["#c9b6ff", "#fff6d4", "wings"],
  starhopper: ["#8b7cff", "#ffe08a", "hop"],
  nightbell: ["#3a2d78", "#b9a6ff", "fluff"],
  mooncrown: ["#f0d78c", "#fff8ea", "elite"],
};

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function ink(ctx, width = 3) {
  ctx.lineWidth = width;
  ctx.strokeStyle = "#241824";
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.stroke();
}

function eye(ctx, x, y, iris, big = false) {
  const r = big ? 3.4 : 2.4;
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.ellipse(x, y, r + 1.1, r + 1.6, 0, 0, Math.PI * 2);
  ctx.fill();
  ink(ctx, 1.6);
  ctx.fillStyle = iris;
  ctx.beginPath();
  ctx.arc(x, y + 0.4, r * 0.72, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#1a1020";
  ctx.beginPath();
  ctx.arc(x, y + 0.6, r * 0.38, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.arc(x - r * 0.28, y - r * 0.15, r * 0.22, 0, Math.PI * 2);
  ctx.fill();
}

const ANIM_CLASS = { warrior: "Warrior", mage: "Mage", archer: "Archer", thief: "Thief" };

export const renderState = {
  autoLow: false,
  worldFault: false,
  onWorldFault: null,
  effects: "high",
  viewW: 390,
  viewH: 480,
  camX: 0,
  camY: 0,
  drop: 0,
  portal: null,
  npc: null,
  chest: null,
};

// v15 fits each skill to the viewport. Low stays at 2, High asks for the full 3.
function skillFxScale(effects) {
  return effects === "low" ? 2 : 3;
}

function heldDrawWeapon(hero) {
  const weapon = hero?.weapon;
  if (!weapon || typeof weapon.id !== "string" || typeof weapon.tier !== "string") return undefined;
  return { id: weapon.id, tier: weapon.tier, element: weapon.element || "none" };
}

function heldWeaponElement(hero) {
  const raw = hero?.weaponElement ?? hero?.weapon?.weaponElement;
  const fx = globalThis.ElementFX;
  if (fx && typeof fx.resolveElement === "function") return fx.resolveElement(raw);
  if (typeof raw !== "string" || raw === "flower") return "none";
  return raw || "none";
}

function applyWeaponMetrics(animHero) {
  const lookApi = globalThis.AcornLook;
  if (!animHero.weapon || !lookApi || typeof lookApi.weaponMetrics !== "function") return;
  let extra = null;
  try {
    extra = lookApi.weaponMetrics(animHero.weapon, animHero.class);
  } catch {
    return;
  }
  if (!extra || extra.tip == null) return;
  const existing = HeroAnim.resolveBodyMetrics(animHero);
  const length = Array.isArray(extra.tip) ? extra.tip[1] : extra.tip;
  const tip = typeof length === "number" ? { ...existing.tip, [animHero.class]: length } : extra.tip;
  animHero.bodyMetrics = { ...existing, tip };
}

// Facing fix: the server's facing (and pose) can be stale while a hero walks the other way, so the painted hero
// never turned. While a hero walks on the ground, face the way it moves: the server's vx when it is moving, or
// the hero's actual position change between frames (a stale vx / pose must not matter). If the server facing
// disagreed with the movement, keep the movement facing while idle, attacking, jumping or climbing; otherwise
// trust the server (attack aim, etc.).
const facingMemo = new Map();
export function walkFacing(hero, pose, now = performance.now()) {
  const server = hero.facing < 0 ? -1 : 1;
  const key = hero.id || hero.name || "hero";
  const memo = facingMemo.get(key) || { face: server, stale: false, seen: 0, x: hero.x, t: now };
  const dt = now - memo.t;
  let drift = 0;
  if (Number.isFinite(hero.x) && Number.isFinite(memo.x) && dt > 4 && dt < 400) {
    const dx = hero.x - memo.x;
    if (Math.abs(dx) < 120 && Math.abs(dx / dt) * 1000 > 60) drift = dx < 0 ? -1 : 1;
  }
  memo.x = hero.x;
  memo.t = now;
  memo.seen = now;
  const vx = hero.vx || 0;
  const dir = Math.abs(vx) > 8 ? (vx < 0 ? -1 : 1) : drift;
  const grounded = hero.onGround !== false && !hero.onLadder;
  const busy = pose === "attack" || pose === "skill" || pose === "down";
  if (pose === "attack" || pose === "skill") {
    // While an attack or skill is drawn, the hero faces the way the attack was aimed (the server holds that
    // facing for the whole swing), even if it is walking the other way or an older walk facing is remembered.
    memo.face = server;
    memo.stale = false;
    facingMemo.set(key, memo);
    return server;
  }
  if (dir && grounded && (!busy || pose === "attack" || pose === "skill")) {
    // Walking on the ground (auto-hunt walks while it swings): face the way it moves.
    // Standing still while attacking keeps the server's aim.
    memo.face = dir;
    memo.stale = server !== dir;
  } else if (!dir && grounded && (pose === "attack" || pose === "skill")) {
    memo.face = server;   // standing still while attacking: the server's aim
  } else if (!memo.stale) {
    memo.face = server;
  }
  facingMemo.set(key, memo);
  if (facingMemo.size > 200) {
    for (const [k, v] of facingMemo) if (now - v.seen > 60000) facingMemo.delete(k);
  }
  return memo.face;
}

function paintHero(ctx, hero, now, effects, space, zoneId) {
  const pose = hero.pose || "idle";
  const climbing = !!hero.onLadder && pose === "idle";
  const airborne = !hero.onGround && !hero.onLadder && pose === "idle";
  const feetX = hero.x + 13;
  const feetY = hero.y + 40;
  const fxKey = hero.id || hero.name;
  const animClass = ANIM_CLASS[drawnClass(fxKey, hero.classId)] || "Warrior";
  const framed = framesReady(animClass);
  ctx.save();
  if (climbing) ctx.translate(0, -4);
  if (airborne && !framed) {
    ctx.translate(feetX, feetY);
    ctx.rotate(hero.vy < -80 ? -0.15 : 0.08);
    ctx.translate(-feetX, -feetY);
  }
  const animHero = {
    x: feetX,
    feetY,
    facing: walkFacing(hero, pose, now),
    class: animClass,
    frameBody: framed,
    vx: hero.vx || 0,
    vy: hero.vy || 0,
    zone: zoneId || hero.zoneId || "",
    onGround: hero.onGround !== false,
    onLadder: !!hero.onLadder,
    scale: WORLD_HERO_SCALE,
    frameScale: 50 / 420,
    time: now,
    _fx: fxRow(fxKey)?.hero._fx,
    id: hero.name || hero.id,
    skillId: pose === "skill" ? hero.skillId : undefined,
    skillName: pose === "skill" ? hero.skillName : undefined,
    effects,
    skillFxScale: skillFxScale(effects),
    heavenlyBowStyle: "B4",
    weapon: heldDrawWeapon(hero),
    weaponElement: heldWeaponElement(hero),
    worn: hero.worn || null,
  };
  // Permanent body layers (flag off today): only then does the drawn body follow bodyId instead of the class.
  if (BODY_LAYERS) {
    animHero.bodyLayers = true;
    animHero.bodyId = hero.bodyId || hero.classId || null;
    animHero.weaponClassId = drawnClass(fxKey, hero.classId) || hero.classId || null;
  }
  if (space) {
    // CSS px of the playfield. The camera dead zone moves the hero off the 46%/58% default, so pass the real feet.
    animHero.viewportW = space.w;
    animHero.viewportH = space.h;
    animHero.heroScreenX = feetX - space.camX;
    animHero.heroScreenY = feetY - space.camY - (climbing ? 4 : 0);
  }
  applyWeaponMetrics(animHero);
  animHero.drawBody = heroBody(HeroAnim, animHero.class, pose, hero.poseAge || 0, animHero);
  const poseAge = hero.poseAge || 0;
  HeroAnim.drawHeroAnim(ctx, animHero, pose, poseAge, hero.look, { weaponElement: animHero.weaponElement });
  ctx.restore();
}

function drawMonster(ctx, mob, now) {
  const look = LOOK[mob.kind] || LOOK.puffhopper;
  const [color, belly, tag] = look;
  const elite = mob.elite || tag === "elite";
  const bob = tag === "wings" || mob.role === "fly"
    ? Math.sin(now / 220 + mob.x) * 4
    : Math.sin(now / 200 + mob.x) * 1.5;
  ctx.save();
  ctx.translate(mob.x + mob.w / 2, mob.y + mob.h + bob);
  ctx.scale((mob.facing || 1) < 0 ? -1 : 1, elite ? 1.15 : 1);
  ctx.fillStyle = "rgba(36,24,36,.2)";
  ctx.beginPath();
  ctx.ellipse(0, 0, elite ? 18 : 12, 4, 0, 0, Math.PI * 2);
  ctx.fill();

  if (tag === "wings" || mob.role === "fly") {
    ctx.fillStyle = "rgba(255,255,255,.82)";
    ctx.beginPath();
    ctx.ellipse(-14, -20, 10, 6, -0.6, 0, Math.PI * 2);
    ctx.ellipse(14, -20, 10, 6, 0.6, 0, Math.PI * 2);
    ctx.fill();
    ink(ctx, 2);
  }

  ctx.beginPath();
  ctx.ellipse(0, -18, elite ? 18 : 14, elite ? 16 : 12, 0, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ink(ctx, 2.5);
  ctx.fillStyle = "rgba(0,0,0,.12)";
  ctx.beginPath();
  ctx.ellipse(3, -12, 9, 6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = belly;
  ctx.beginPath();
  ctx.ellipse(0, -14, 7, 5, 0, 0, Math.PI * 2);
  ctx.fill();

  if (tag === "ears" || tag === "fluff" || tag === "elite") {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(-8, -32, 4, 8, -0.3, 0, Math.PI * 2);
    ctx.ellipse(8, -32, 4, 8, 0.3, 0, Math.PI * 2);
    ctx.fill();
    ink(ctx, 2);
  }
  if (tag === "fruit") {
    ctx.strokeStyle = "#2f6b34";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, -30);
    ctx.lineTo(2, -40);
    ctx.stroke();
    ctx.fillStyle = "#3d9a45";
    ctx.beginPath();
    ctx.ellipse(8, -36, 7, 3.5, -0.5, 0, Math.PI * 2);
    ctx.fill();
  }
  if (elite) {
    ctx.fillStyle = "#ffd56a";
    ctx.beginPath();
    ctx.moveTo(-8, -34);
    ctx.lineTo(-4, -44);
    ctx.lineTo(0, -34);
    ctx.lineTo(4, -44);
    ctx.lineTo(8, -34);
    ctx.closePath();
    ctx.fill();
    ink(ctx, 2);
  }
  eye(ctx, -5, -20, "#3a3058", elite);
  eye(ctx, 5, -20, "#3a3058", elite);
  ctx.fillStyle = "rgba(255,120,150,.4)";
  ctx.beginPath();
  ctx.ellipse(-9, -16, 2, 1, 0, 0, Math.PI * 2);
  ctx.ellipse(9, -16, 2, 1, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function bar(ctx, x, y, w, pct, color) {
  const p = Math.max(0, Math.min(1, pct));
  roundRect(ctx, x, y, w, 7, 3);
  ctx.fillStyle = "rgba(20,12,24,.8)";
  ctx.fill();
  if (p > 0) {
    roundRect(ctx, x, y, Math.max(7, w * p), 7, 3);
    ctx.fillStyle = color;
    ctx.fill();
  }
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "#fff";
  roundRect(ctx, x, y, w, 7, 3);
  ctx.stroke();
}

function heroTopY(hero) {
  return hero.y + 40 - 66 * WORLD_HERO_SCALE;
}

function heroTagY(hero) {
  return heroTopY(hero) - 36;
}

function rankLabel(hero) {
  if (hero?.className && hero.classLevel) return `${hero.level} · ${hero.className} ${hero.classLevel}`;
  return hero?.level ?? "";
}

function plateSize(ctx, name, level, elite) {
  ctx.save();
  ctx.font = `700 11px ${FONT}`;
  const nameW = ctx.measureText(name).width + 16;
  ctx.font = `700 9px ${FONT}`;
  const levelW = level === "" ? 0 : ctx.measureText(`Lv ${level}`).width + 16;
  ctx.restore();
  return { w: Math.min(176, Math.max(nameW, levelW)), h: elite ? 26 : 22 };
}

// Name tags that would overlap are slid sideways so each one can be read, and a
// monster tag that lands on the hero or the hero's own tag is moved off to the side.
// Tags keep their place when nothing overlaps, so a lone monster looks exactly as before.
function layoutPlates(ctx, plates, heroBox) {
  const gap = 4;
  for (const p of plates) Object.assign(p, plateSize(ctx, p.name, p.level, p.elite));
  const rect = (p) => ({ x: p.x - p.w / 2, y: p.y, w: p.w, h: p.h });
  const hits = (a, b) => a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;

  if (heroBox) {
    for (const p of plates) {
      if (p.kind === "self") continue;
      for (let guard = 0; guard < 6 && hits(rect(p), heroBox); guard += 1) {
        const left = heroBox.x - gap - p.w / 2;
        const right = heroBox.x + heroBox.w + gap + p.w / 2;
        p.x = Math.abs(p.x - left) <= Math.abs(right - p.x) ? left : right;
      }
    }
  }

  for (let pass = 0; pass < 16; pass += 1) {
    let moved = false;
    const order = [...plates].sort((a, b) => a.x - b.x || a.y - b.y);
    for (let i = 0; i < order.length; i += 1) {
      for (let j = i + 1; j < order.length; j += 1) {
        const a = order[i];
        const b = order[j];
        if (!hits(rect(a), rect(b))) continue;
        const need = (a.w + b.w) / 2 + gap - (b.x - a.x);
        const push = Math.max(need, 1);
        if (a.kind === "self") b.x += push;
        else if (b.kind === "self") a.x -= push;
        else {
          a.x -= push / 2;
          b.x += push / 2;
        }
        moved = true;
      }
    }
    // A sideways slide can land a monster tag back on the hero, so clear that again.
    if (heroBox) {
      for (const p of plates) {
        if (p.kind === "self") continue;
        if (!hits(rect(p), heroBox)) continue;
        const left = heroBox.x - gap - p.w / 2;
        const right = heroBox.x + heroBox.w + gap + p.w / 2;
        p.x = Math.abs(p.x - left) <= Math.abs(right - p.x) ? left : right;
        moved = true;
      }
    }
    if (!moved) break;
  }
}

function plate(ctx, x, y, name, level, elite) {
  ctx.save();
  ctx.font = `700 11px ${FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const nameW = ctx.measureText(name).width + 16;
  ctx.font = `700 9px ${FONT}`;
  const levelW = level === "" ? 0 : ctx.measureText(`Lv ${level}`).width + 16;
  ctx.font = `700 11px ${FONT}`;
  const w = Math.min(176, Math.max(nameW, levelW));
  roundRect(ctx, x - w / 2, y, w, elite ? 26 : 22, 8);
  ctx.fillStyle = "rgba(28,18,36,.82)";
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = elite ? "#ffd56a" : "#fff";
  ctx.stroke();
  ctx.fillStyle = "#fff8f2";
  ctx.fillText(name, x, y + (level === "" ? 11 : 8));
  if (level !== "") {
    ctx.font = `700 9px ${FONT}`;
    ctx.fillStyle = "#ffd56a";
    ctx.fillText(elite ? `Lv ${level}  ELITE` : `Lv ${level}`, x, y + 18);
  } else if (elite) {
    ctx.font = `700 9px ${FONT}`;
    ctx.fillStyle = "#ffd56a";
    ctx.fillText("ELITE", x, y + 18);
  }
  ctx.restore();
}

function drawDoor(ctx, portal, sign) {
  const x = portal.x;
  const y = portal.y;
  const w = portal.w;
  const h = portal.h;
  ctx.fillStyle = "#4a3428";
  roundRect(ctx, x - 6, y - 8, w + 12, h + 10, 8);
  ctx.fill();
  ink(ctx, 3);
  ctx.fillStyle = "#8a5a32";
  roundRect(ctx, x, y, w, h, w / 2);
  ctx.fill();
  ink(ctx, 3);
  ctx.fillStyle = "#c9854a";
  ctx.beginPath();
  ctx.arc(x + w * 0.72, y + h * 0.55, 4, 0, Math.PI * 2);
  ctx.fill();
  if (!sign) return;
  ctx.fillStyle = "#2a1c14";
  roundRect(ctx, x - 8, y - 36, w + 16, 26, 6);
  ctx.fill();
  ink(ctx, 2);
  ctx.fillStyle = "#f6e7c1";
  ctx.font = "700 11px Fredoka, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(sign, x + w / 2, y - 23);
}

/** The Stylist counter: the Class Master desk drawn in code with a plum sign, teal robe and a mirror. */
function drawStylistCounter(ctx, npc, now, low) {
  const x = npc.x;
  const deskY = 428;
  const bob = low ? 0 : Math.sin(now / 520 + 1.3) * 1;
  ctx.fillStyle = "#d9a6d0";
  roundRect(ctx, x + 36, 292, 104, 24, 6);
  ctx.fill();
  ink(ctx, 2);
  ctx.fillStyle = "#2a1426";
  ctx.font = "700 12px Fredoka, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("Stylist", x + 88, 304);
  ctx.strokeStyle = "#1a120e";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x + 88, 316);
  ctx.lineTo(x + 88, 338);
  ctx.stroke();
  const kx = x + 88;
  ctx.fillStyle = "#f4efe6";
  roundRect(ctx, kx - 16, 358 + bob, 32, 30, 8);
  ctx.fill();
  ink(ctx, 2);
  ctx.fillStyle = "#2f7f86";
  ctx.fillRect(kx - 16, 374 + bob, 32, 16);
  ctx.fillStyle = "#f0c9a0";
  ctx.beginPath();
  ctx.arc(kx, 346 + bob, 13, 0, Math.PI * 2);
  ctx.fill();
  ink(ctx, 2);
  ctx.fillStyle = "#6a3a5a";
  ctx.beginPath();
  ctx.arc(kx, 342 + bob, 13, Math.PI, Math.PI * 2);
  ctx.fill();
  ctx.fillRect(kx - 14, 340 + bob, 4, 12);
  ctx.fillStyle = "#1a1410";
  ctx.fillRect(kx - 5, 346 + bob, 2, 2);
  ctx.fillRect(kx + 3, 346 + bob, 2, 2);
  // standing mirror on the desk
  ctx.fillStyle = "#cfe6f2";
  ctx.beginPath();
  ctx.ellipse(x + 34, 404, 11, 17, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#d8b25a";
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = "#8a5a32";
  ctx.fillRect(x + 32, 418, 4, 10);
  ctx.fillStyle = "#6b3e24";
  roundRect(ctx, x + 10, deskY, npc.w - 20, 58, 8);
  ctx.fill();
  ink(ctx, 3);
  ctx.fillStyle = "#8a5a32";
  ctx.fillRect(x + 10, deskY, npc.w - 20, 8);
  // comb and scissors on the desk
  ctx.fillStyle = "#f6e7c1";
  ctx.fillRect(x + npc.w - 52, deskY - 5, 22, 5);
  ctx.strokeStyle = "#d0d6de";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x + npc.w - 70, deskY - 2);
  ctx.lineTo(x + npc.w - 58, deskY - 12);
  ctx.moveTo(x + npc.w - 70, deskY - 12);
  ctx.lineTo(x + npc.w - 58, deskY - 2);
  ctx.stroke();
}

function drawClassCounter(ctx, npc, now, low) {
  const x = npc.x;
  const deskY = 428;
  const bob = low ? 0 : Math.sin(now / 520) * 1;
  ctx.fillStyle = "#e7c48a";
  roundRect(ctx, x + 36, 292, 104, 24, 6);
  ctx.fill();
  ink(ctx, 2);
  ctx.fillStyle = "#2a1c14";
  ctx.font = "700 12px Fredoka, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("Classes", x + 88, 304);
  ctx.strokeStyle = "#1a120e";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x + 88, 316);
  ctx.lineTo(x + 88, 338);
  ctx.stroke();
  const kx = x + 88;
  ctx.fillStyle = "#f4efe6";
  roundRect(ctx, kx - 16, 358 + bob, 32, 30, 8);
  ctx.fill();
  ink(ctx, 2);
  ctx.fillStyle = "#8d4a3a";
  ctx.fillRect(kx - 16, 374 + bob, 32, 16);
  ctx.fillStyle = "#f0c9a0";
  ctx.beginPath();
  ctx.arc(kx, 346 + bob, 13, 0, Math.PI * 2);
  ctx.fill();
  ink(ctx, 2);
  ctx.fillStyle = "#4a3428";
  ctx.beginPath();
  ctx.arc(kx, 342 + bob, 13, Math.PI, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#1a1410";
  ctx.fillRect(kx - 5, 346 + bob, 2, 2);
  ctx.fillRect(kx + 3, 346 + bob, 2, 2);
  ctx.fillStyle = "#d7c39a";
  roundRect(ctx, kx - 11, 396, 22, 12, 2);
  ctx.fill();
  ink(ctx, 1.5);
  ctx.fillStyle = "#6b3e24";
  roundRect(ctx, x + 10, deskY, npc.w - 20, 58, 8);
  ctx.fill();
  ink(ctx, 3);
  ctx.fillStyle = "#8a5a32";
  ctx.fillRect(x + 10, deskY, npc.w - 20, 8);
  ctx.fillStyle = "#f6e7c1";
  ctx.fillRect(x + npc.w - 40, deskY - 16, 6, 16);
  ctx.fillStyle = "#ffb15a";
  ctx.beginPath();
  ctx.arc(x + npc.w - 37, deskY - 18 + (low ? 0 : Math.sin(now / 140)), 3, 0, Math.PI * 2);
  ctx.fill();
}

function drawBareHouse(ctx, map, now) {
  const wall = ctx.createLinearGradient(0, 0, 0, 486);
  wall.addColorStop(0, "#4a3028");
  wall.addColorStop(0.55, "#6b4636");
  wall.addColorStop(1, "#3a261c");
  ctx.fillStyle = wall;
  ctx.fillRect(0, 0, map.w, 486);
  ctx.fillStyle = "#2a1c16";
  ctx.fillRect(0, 0, map.w, 36);
  ctx.fillStyle = "#c4a574";
  for (let y = 0; y < 486; y += 28) ctx.fillRect(0, y, 18, 20);
  ctx.fillRect(map.w - 18, 0, 18, 486);
  ctx.fillStyle = "#8d6a45";
  for (let x = 0; x < map.w; x += 36) ctx.fillRect(x, 486, 34, 74);
  ctx.fillStyle = "#5c4030";
  ctx.fillRect(0, 470, map.w, 8);
  ctx.fillStyle = "#d7c4a2";
  ctx.fillRect(250, 120, 150, 110);
  ctx.fillStyle = "#8ec8f5";
  ctx.fillRect(262, 132, 126, 86);
  ctx.strokeStyle = "#6b442c";
  ctx.lineWidth = 4;
  ctx.strokeRect(250, 120, 150, 110);
  ctx.beginPath();
  ctx.moveTo(325, 132);
  ctx.lineTo(325, 218);
  ctx.moveTo(262, 175);
  ctx.lineTo(388, 175);
  ctx.stroke();
  const glow = ctx.createRadialGradient(360, 300, 10, 360, 340, 220);
  glow.addColorStop(0, "rgba(255, 196, 120, 0.35)");
  glow.addColorStop(1, "rgba(255, 180, 90, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(160, 140, 400, 340);
  const chest = map.chest || { x: 600, y: 406, w: 84, h: 72 };
  ctx.fillStyle = "#6b3a22";
  roundRect(ctx, chest.x, chest.y, chest.w, chest.h, 8);
  ctx.fill();
  ink(ctx, 3);
  ctx.fillStyle = "#e7c48a";
  ctx.fillRect(chest.x + 8, chest.y + chest.h / 2 - 3, chest.w - 16, 6);
  ctx.beginPath();
  ctx.arc(chest.x + chest.w / 2, chest.y + chest.h / 2 + 8, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#3a2418";
  roundRect(ctx, 16, 392, 64, 94, 6);
  ctx.fill();
  ctx.fillStyle = `rgba(255, 210, 140, ${0.35 + Math.sin(now / 280) * 0.08})`;
  ctx.beginPath();
  ctx.arc(360, 250, 18, 0, Math.PI * 2);
  ctx.fill();
}

function drawScenery(ctx, zone, map, now, low, layout) {
  // Trees, gates, lanterns, and the hall walls come from world-bg.js.
  // The Class Master desk and the way out stay, because they are the hall's controls.
  if (zone?.id === "guild") {
    for (const npc of map.npcs || []) (npc.id === "stylist" ? drawStylistCounter : drawClassCounter)(ctx, npc, now, low);
    for (const portal of map.portals || []) drawDoor(ctx, portal, "Way out");
  }
  if (zone?.id === "house") {
    drawBareHouse(ctx, map, now);
    const catalog = new Map((layout?.catalog || []).map((item) => [item.id, item]));
    drawHouseGuide(ctx, layout, catalog);
    for (const piece of layout?.placed || []) {
      const spec = catalog.get(piece.id);
      ctx.save();
      window.AcornFurnFX?.applyBounce(ctx, piece.id, piece);
      drawFurniture(ctx, {
        id: piece.id,
        x: piece.x,
        y: piece.y,
        w: spec?.w || 48,
        h: spec?.h || 48,
        flip: !!piece.flip,
      });
      ctx.restore();
    }
    drawHouseGhost(ctx, layout, catalog);
  }
}

const houseGuideCache = { key: "", canvas: null };

function drawHouseGuide(ctx, layout, catalog) {
  const decor = layout?.decor;
  const plan = decor?.layout;
  if (!decor?.editing || !plan || typeof document === "undefined") return;
  const placed = layout.placed || [];
  const key = `${decor.pieceId || ""}|${placed.map((piece) => `${piece.pieceId}:${piece.id}:${piece.x}:${piece.y}`).join(",")}`;
  if (houseGuideCache.key !== key || !houseGuideCache.canvas) {
    const canvas = document.createElement("canvas");
    canvas.width = plan.w || 720;
    canvas.height = plan.h || 560;
    const guide = canvas.getContext("2d");
    const piece = decor.pieceId ? catalog.get(decor.pieceId) : null;
    paintPlacementGuide(guide, plan, piece, placed, { specFor: (id) => catalog.get(id) });
    houseGuideCache.key = key;
    houseGuideCache.canvas = canvas;
  }
  ctx.drawImage(houseGuideCache.canvas, 0, 0);
}

function drawHouseGhost(ctx, layout, catalog) {
  const ghost = layout?.decor?.ghost;
  const piece = layout?.decor?.pieceId ? catalog.get(layout.decor.pieceId) : null;
  if (!ghost || !piece) return;
  ctx.save();
  ctx.globalAlpha = 0.5;
  drawFurniture(ctx, {
    id: piece.id,
    x: ghost.x,
    y: ghost.y,
    w: piece.w,
    h: piece.h,
    flip: !!layout.decor.flip,
  });
  ctx.globalAlpha = 1;
  ctx.strokeStyle = ghost.ok ? "#7dffb0" : "#ff6d6d";
  ctx.lineWidth = 3;
  ctx.strokeRect(ghost.x + 1.5, ghost.y + 1.5, piece.w - 3, piece.h - 3);
  ctx.restore();
}

function drawSky(ctx, zone, view) {
  const sky = ctx.createLinearGradient(0, 0, 0, view.h);
  const top = zone?.sky?.[0] || "#9fd6ff";
  const bottom = zone?.sky?.[1] || "#ffe4f0";
  sky.addColorStop(0, top);
  sky.addColorStop(0.55, bottom);
  sky.addColorStop(1, zone?.hill || "#b7e7a0");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, view.w, view.h);
  if (zone?.id === "guild" || zone?.safe) return;
  ctx.fillStyle = "rgba(255,255,255,.72)";
  for (let i = 0; i < 4; i += 1) {
    const x = (i * 140 + 30) % (view.w + 40) - 10;
    ctx.beginPath();
    ctx.ellipse(x, 36 + (i % 3) * 14, 28, 10, 0, 0, Math.PI * 2);
    ctx.ellipse(x + 22, 40 + (i % 3) * 14, 18, 8, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

function petals(ctx, zone, view, now) {
  const id = zone?.id;
  if (id === "guild") return;
  const color = id === "hollow" ? "rgba(255,140,70,.8)" : id === "glass" ? "rgba(255,255,255,.9)" : id === "spire" ? "rgba(255,240,190,.9)" : "rgba(255,170,196,.9)";
  ctx.fillStyle = color;
  for (let i = 0; i < 14; i += 1) {
    const x = (i * 67 + now / 18) % (view.w + 20) - 10;
    const y = (i * 41 + now / 28) % (view.h * 0.7);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(now / 400 + i);
    ctx.fillRect(-3, -1.5, 6, 3);
    ctx.restore();
  }
}

function drawFloaters(ctx, floaters, now) {
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let i = floaters.length - 1; i >= 0; i -= 1) {
    const floater = floaters[i];
    const age = now - floater.born;
    if (age > 800) {
      floaters.splice(i, 1);
      continue;
    }
    ctx.save();
    ctx.globalAlpha = Math.max(0, 1 - age / 800);
    ctx.translate(floater.x, floater.y - age * 0.05);
    ctx.rotate(floater.crit ? -0.18 : -0.05);
    ctx.font = `800 ${floater.crit ? 22 : 16}px ${FONT}`;
    ctx.lineWidth = 4;
    ctx.strokeStyle = "#241824";
    ctx.strokeText(floater.text, 0, 0);
    ctx.fillStyle = floater.color;
    ctx.fillText(floater.text, 0, 0);
    ctx.restore();
  }
}

function burst(ctx, x, y, life) {
  ctx.save();
  ctx.translate(x, y);
  ctx.globalAlpha = Math.max(0, life);
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 3;
  for (let i = 0; i < 8; i += 1) {
    const a = (Math.PI * 2 * i) / 8;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 6, Math.sin(a) * 6);
    ctx.lineTo(Math.cos(a) * 18, Math.sin(a) * 18);
    ctx.stroke();
  }
  ctx.fillStyle = "#ffe08a";
  ctx.beginPath();
  ctx.arc(0, 0, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function speedLines(ctx, view, now) {
  ctx.save();
  ctx.globalAlpha = 0.45;
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 2;
  for (let i = 0; i < 7; i += 1) {
    const y = 40 + i * (view.h / 8);
    const x = (now / 4 + i * 80) % (view.w + 60) - 30;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 28, y);
    ctx.stroke();
  }
  ctx.restore();
}

function cutIn(ctx, cut, view) {
  const life = (cut.until - performance.now()) / 700;
  if (life <= 0) return;
  ctx.save();
  ctx.globalAlpha = Math.min(1, life * 1.4);
  roundRect(ctx, 16, view.h * 0.28, Math.min(220, view.w - 32), 54, 12);
  ctx.fillStyle = cut.color || "#ff7aa2";
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = "#fff";
  ctx.stroke();
  eye(ctx, 42, view.h * 0.28 + 28, "#fff", true);
  ctx.fillStyle = "#fff";
  ctx.font = `800 18px ${FONT}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(cut.name || "Skill", 64, view.h * 0.28 + 28);
  ctx.restore();
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

/** Keep the hero in a still box. Facing, hops, and small corrections do not move the view. */
export function followCamera(cam, self, map, view, zoneId, dtMs) {
  const heroX = self.x + 13;
  const heroY = self.y + 22;
  const anchorX = view.w * 0.46;
  const anchorY = view.h * 0.58;
  const maxX = Math.max(0, map.w - view.w);
  const maxY = Math.max(0, map.h - view.h);
  if (!cam.ready || cam.zone !== zoneId) {
    cam.x = clamp(heroX - anchorX, 0, maxX);
    cam.y = clamp(heroY - anchorY, 0, maxY);
    cam.ready = true;
    cam.zone = zoneId;
    return { x: Math.round(cam.x), y: Math.round(cam.y) };
  }
  const centerX = cam.x + anchorX;
  const centerY = cam.y + anchorY;
  let targetX = cam.x;
  let targetY = cam.y;
  const deadX = 48;
  const deadY = 84;
  if (heroX > centerX + deadX) targetX = cam.x + (heroX - (centerX + deadX));
  else if (heroX < centerX - deadX) targetX = cam.x + (heroX - (centerX - deadX));
  if (heroY > centerY + deadY) targetY = cam.y + (heroY - (centerY + deadY));
  else if (heroY < centerY - deadY) targetY = cam.y + (heroY - (centerY - deadY));
  targetX = clamp(targetX, 0, maxX);
  targetY = clamp(targetY, 0, maxY);
  const t = 1 - Math.exp(-Math.min(50, Math.max(0, dtMs)) / 220);
  cam.x = clamp(cam.x + (targetX - cam.x) * t, 0, maxX);
  cam.y = clamp(cam.y + (targetY - cam.y) * t, 0, maxY);
  return { x: Math.round(cam.x), y: Math.round(cam.y) };
}

function draw(ctx, snap, now, view, cam, dt) {
  const zone = snap.zone;
  const map = snap.map;
  if (!map || !snap.self) {
    drawSky(ctx, zone, view);
    renderState.portal = null;
    renderState.npc = null;
    petals(ctx, zone, view, now);
    return;
  }
  const self = snap.self;
  const shot = followCamera(cam, self, map, view, zone?.id || "", dt);
  const floor = (map.platforms || []).reduce((max, platform) => Math.max(max, platform.y), map.h - 74);
  const drop = view.h > map.h ? Math.max(0, view.h - 168 - floor) : 0;
  renderState.camX = shot.x;
  renderState.camY = shot.y;
  renderState.drop = drop;
  const low = snap.effects === "low";
  if (zone?.id !== "house") WorldBG.drawBack(ctx, zone, map, view, shot, drop, now, { low });
  else {
    ctx.fillStyle = "#2a1c16";
    ctx.fillRect(0, 0, view.w, view.h);
  }

  ctx.save();
  ctx.translate(-shot.x, -shot.y + drop);
  drawScenery(ctx, zone, map, now, low, snap.house);
  if (zone?.id === "house") window.AcornFurnFX?.draw(ctx, now);
  const heroX = (self.x || 0) + 13;
  let portal = null;
  let npcSpot = null;
  for (const door of map.portals || []) {
    if (Math.abs(heroX - (door.x + door.w / 2)) > 170) continue;
    portal = {
      id: door.id,
      to: door.to,
      label: door.label,
      x: door.x - shot.x,
      y: Math.max(96, door.y - shot.y + drop - 52),
    };
  }
  renderState.portal = portal;
  let npcDist = Infinity;
  for (const npc of map.npcs || []) {
    const dist = Math.abs(heroX - (npc.x + npc.w / 2));
    // With two counters side by side, offer the nearer one. The Stylist now stands nearer the way-out
    // door, so its reach is shorter and its button never shows while using the exit.
    const reach = npc.id === "stylist" ? 120 : 190;
    if (dist > reach || dist >= npcDist) continue;
    npcDist = dist;
    npcSpot = {
      id: npc.id,
      name: npc.name,
      // Centred over the counter (button is at least 120 wide) and above its hanging sign (sign top is
      // world y 292), so the button never covers the character behind the desk.
      x: npc.x + npc.w / 2 - 60 - shot.x,
      y: Math.max(96, 292 - 52 - shot.y + drop),
      w: npc.w,
    };
  }
  renderState.npc = npcSpot;
  if (zone?.id === "house" && map.chest) {
    renderState.chest = {
      x: map.chest.x - shot.x,
      y: Math.max(72, map.chest.y - shot.y + drop - 28),
      own: !!snap.self?.ownHouse,
    };
  } else {
    renderState.chest = null;
  }
  const deck = {
    low,
    reduce: !!snap.reduce,
    viewX: shot.x,
    viewW: view.w,
  };
  drawPlatformLayer(ctx, map, zone, now, { ...deck, layer: "world" });
  globalThis.ElementFX?.beginFrame?.();
  const fitTag = (worldY, above = 0) => {
    const screen = worldY - above - shot.y + drop;
    return screen < 8 ? worldY + (8 - screen) : worldY;
  };
  const plates = [];
  for (const mob of snap.mobs || []) {
    plates.push({ kind: "mob", mob, x: mob.x + mob.w / 2, y: mob.y - 28, name: mob.name, level: mob.elite ? "!" : "", elite: !!mob.elite });
  }
  for (const hero of snap.others || []) {
    plates.push({ kind: "other", hero, x: hero.x + 13, y: fitTag(heroTagY(hero), hero.bubble ? 24 : 0), name: hero.name, level: rankLabel(hero), elite: false });
  }
  const selfPlate = { kind: "self", x: self.x + 13, y: fitTag(heroTagY(self), self.bubble ? 24 : 0), name: self.name, level: rankLabel(self), elite: false };
  plates.push(selfPlate);
  {
    const size = plateSize(ctx, selfPlate.name, selfPlate.level, false);
    // Keep monster tags off the hero's tag, health bar, and body.
    const boxTop = Math.min(selfPlate.y, heroTopY(self));
    const boxBottom = Math.max(selfPlate.y + size.h + 9, self.y + 40);
    const half = Math.max(size.w / 2, 34);
    layoutPlates(ctx, plates, { x: selfPlate.x - half, y: boxTop, w: half * 2, h: boxBottom - boxTop });
  }
  for (const mob of snap.mobs || []) {
    drawMonster(ctx, mob, now);
    bar(ctx, mob.x, mob.y - 8, mob.w, mob.maxHp ? mob.hp / mob.maxHp : 0, mob.elite ? "#ffd56a" : "#ff8fb3");
  }
  // Monster tags are drawn after every monster, so a nearby monster never covers a tag.
  for (const p of plates) if (p.kind === "mob") plate(ctx, p.x, p.y, p.name, p.level, p.elite);
  const space = { w: view.w, h: view.h, camX: shot.x, camY: shot.y - drop };
  for (const hero of snap.others || []) {
    paintHero(ctx, hero, now, snap.effects, space, snap.zone?.id);
    const tag = (plates.find((p) => p.kind === "other" && p.hero === hero) || {}).y ?? heroTagY(hero);
    const tagX = (plates.find((p) => p.kind === "other" && p.hero === hero) || {}).x ?? hero.x + 13;
    plate(ctx, tagX, tag, hero.name, rankLabel(hero), false);
    if (hero.bubble) {
      ctx.font = `700 11px ${FONT}`;
      ctx.textAlign = "center";
      const bubbleY = tag - 22;
      roundRect(ctx, hero.x - 20, bubbleY, 70, 18, 8);
      ctx.fillStyle = "#fff";
      ctx.fill();
      ink(ctx, 2);
      ctx.fillStyle = "#241824";
      ctx.fillText(hero.bubble.slice(0, 16), hero.x + 15, bubbleY + 9);
    }
  }
  paintHero(ctx, self, now, snap.effects, space, snap.zone?.id);
  if (snap.warpUntil > now) {
    const life = Math.max(0, (snap.warpUntil - now) / 700);
    ctx.save();
    ctx.translate((self.x || 0) + 13, (self.y || 0) + 40);
    ctx.strokeStyle = `rgba(196, 168, 255, ${life})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, -8, 16 + (1 - life) * 26, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
  const selfTag = selfPlate.y;
  drawPlatformLayer(ctx, map, zone, now, { ...deck, layer: "front" });
  plate(ctx, self.x + 13, selfTag, self.name, rankLabel(self), false);
  bar(ctx, self.x, selfTag + 24, 26, self.maxHp ? self.hp / self.maxHp : 0, "#ff5d7a");
  if (self.bubble) {
    ctx.font = `700 11px ${FONT}`;
    ctx.textAlign = "center";
    const bubbleY = selfTag - 22;
    roundRect(ctx, self.x - 20, bubbleY, 70, 18, 8);
    ctx.fillStyle = "#fff";
    ctx.fill();
    ink(ctx, 2);
    ctx.fillStyle = "#241824";
    ctx.fillText(self.bubble.slice(0, 16), self.x + 15, bubbleY + 9);
  }
  for (const hit of snap.bursts || []) burst(ctx, hit.x, hit.y, (hit.until - now) / 280);
  drawFloaters(ctx, snap.floaters || [], now);
  ctx.restore();

  if (zone?.id !== "house") WorldBG.drawFront(ctx, zone, view, shot, now, { low, reduce: snap.reduce });
  if (snap.speedUntil > now) speedLines(ctx, view, now);
  if (snap.cutin && snap.cutin.until > now) cutIn(ctx, snap.cutin, view);
  if (snap.levelFx && now < snap.levelFx.until) {
    const life = (snap.levelFx.until - now) / 1600;
    ctx.save();
    if (!snap.reduce) {
      ctx.fillStyle = `rgba(255, 236, 250, ${Math.min(0.45, life)})`;
      ctx.fillRect(0, 0, view.w, view.h);
      for (let i = 0; i < 16; i += 1) {
        const a = now / 280 + i;
        ctx.fillStyle = i % 2 ? "#fff" : "#ffd0e4";
        ctx.fillRect(view.w / 2 + Math.cos(a) * (20 + i * 8), view.h * 0.28 + Math.sin(a * 1.3) * 20, 4, 4);
      }
    }
    ctx.textAlign = "center";
    ctx.font = `800 28px ${FONT}`;
    ctx.lineWidth = 6;
    ctx.strokeStyle = "#241824";
    ctx.strokeText("LEVEL UP", view.w / 2, view.h * 0.24);
    ctx.fillStyle = "#fff";
    ctx.fillText("LEVEL UP", view.w / 2, view.h * 0.24);
    ctx.font = `800 16px ${FONT}`;
    ctx.fillStyle = "#ffd56a";
    ctx.fillText(`Level ${snap.levelFx.level}`, view.w / 2, view.h * 0.24 + 26);
    ctx.restore();
  }
}

export function createStage(canvas, getSnapshot) {
  const ctx = canvas.getContext("2d");
  let running = true;
  const view = { w: 390, h: 480 };
  const cam = { x: 0, y: 0, ready: false, zone: null, last: 0 };
  const samples = [];
  let goodSince = 0;
  function frame(now) {
    if (!running) return;
    requestAnimationFrame(frame);
    try {
    const dt = cam.last ? Math.min(80, now - cam.last) : 16;
    cam.last = now;
    samples.push(dt);
    if (samples.length > 40) samples.shift();
    if (samples.length >= 20) {
      const avg = samples.reduce((sum, value) => sum + value, 0) / samples.length;
      if (avg > 25) {
        renderState.autoLow = true;
        goodSince = 0;
      } else if (renderState.autoLow && avg < 20) {
        if (!goodSince) goodSince = now;
        if (now - goodSince >= 10000) {
          renderState.autoLow = false;
          goodSince = 0;
        }
      } else {
        goodSince = 0;
      }
    }
    const rect = canvas.getBoundingClientRect();
    const dpr = stagePixelRatio();
    const w = Math.max(1, Math.round(rect.width * dpr));
    const h = Math.max(1, Math.round(rect.height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const cssW = Math.max(1, rect.width);
    const cssH = Math.max(1, rect.height);
    // Resize and orientation both change the canvas box, so the god-attack fit sees the new size next frame.
    if (Math.abs(cssW - view.w) >= 2) view.w = cssW;
    if (Math.abs(cssH - view.h) >= 2) view.h = cssH;
    renderState.viewW = view.w;
    renderState.viewH = view.h;
    ctx.setTransform(canvas.width / view.w, 0, 0, canvas.height / view.h, 0, 0);
    draw(ctx, getSnapshot() || {}, now, view, cam, dt);
    } catch (error) {
      if (!renderState.worldFault) {
        renderState.worldFault = true;
        if (renderState.onWorldFault) renderState.onWorldFault(error);
        else console.error("Acornvale world failed to draw", error);
      }
    }
  }
  requestAnimationFrame(frame);
  return () => {
    running = false;
  };
}
