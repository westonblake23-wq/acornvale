import * as HeroAnim from "./hero-anim.js";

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
import { heroBody } from "./look.js";

const FONT = "Fredoka, Inter, sans-serif";
const LOOK_SCALE = 0.9;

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

export const renderState = { autoLow: false, effects: "high", viewW: 390, portal: null, npc: null };

// Spirit Piercer reaches 499px to one side at 3x and scale 1. On a narrow phone
// that beam is wider than the screen, so High is capped until it fits. Low stays at 2.
function skillFxScale(effects) {
  const side = 499 * LOOK_SCALE;
  const fit = ((renderState.viewW || 390) / side) * 3;
  if (effects === "low") return 2;
  return Math.min(3, Math.max(2, Math.round(fit * 100) / 100));
}

function heldDrawWeapon(hero) {
  const weapon = hero?.weapon;
  if (!weapon || typeof weapon.id !== "string" || typeof weapon.tier !== "string") return undefined;
  return { id: weapon.id, tier: weapon.tier, element: weapon.element || "none" };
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

function paintHero(ctx, hero, now, effects, space) {
  const pose = hero.pose || "idle";
  const climbing = !!hero.onLadder && pose === "idle";
  const airborne = !hero.onGround && !hero.onLadder && pose === "idle";
  const feetX = hero.x + 13;
  const feetY = hero.y + 40;
  const fxKey = hero.id || hero.name;
  ctx.save();
  if (climbing) ctx.translate(0, -4);
  if (airborne) {
    ctx.translate(feetX, feetY);
    ctx.rotate(hero.vy < -80 ? -0.15 : 0.08);
    ctx.translate(-feetX, -feetY);
  }
  const animHero = {
    x: feetX,
    feetY,
    facing: hero.facing < 0 ? -1 : 1,
    class: ANIM_CLASS[drawnClass(fxKey, hero.classId)] || "Warrior",
    scale: LOOK_SCALE,
    time: now,
    _fx: fxRow(fxKey)?.hero._fx,
    id: hero.name || hero.id,
    skillId: pose === "skill" ? hero.skillId : undefined,
    skillName: pose === "skill" ? hero.skillName : undefined,
    effects,
    skillFxScale: skillFxScale(effects),
    weapon: heldDrawWeapon(hero),
  };
  if (space) {
    // CSS px of the playfield. The camera dead zone moves the hero off the 46%/58% default, so pass the real feet.
    animHero.viewportW = space.w;
    animHero.viewportH = space.h;
    animHero.heroScreenX = feetX - space.camX;
    animHero.heroScreenY = feetY - space.camY - (climbing ? 4 : 0);
  }
  applyWeaponMetrics(animHero);
  animHero.drawBody = heroBody(HeroAnim, animHero.class, pose, hero.poseAge || 0, animHero);
  HeroAnim.drawHeroAnim(ctx, animHero, pose, hero.poseAge || 0, hero.look);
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
  return hero.y + 40 - 66 * LOOK_SCALE;
}

function heroTagY(hero) {
  return heroTopY(hero) - 36;
}

function rankLabel(hero) {
  if (hero?.className && hero.classLevel) return `${hero.level} · ${hero.className} ${hero.classLevel}`;
  return hero?.level ?? "";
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

function drawPlatforms(ctx, map, zone) {
  for (const ladder of map.ladders) {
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
  for (const platform of map.platforms) {
    roundRect(ctx, platform.x, platform.y, platform.w, 22, 8);
    ctx.fillStyle = zone?.ground || "#3d9a45";
    ctx.fill();
    ink(ctx, 2.5);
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

function drawHall(ctx, now, low, npcs) {
  ctx.fillStyle = "#3a2a24";
  ctx.fillRect(0, 168, 720, 318);
  ctx.fillStyle = "#6d5a4a";
  for (let x = 0; x < 720; x += 46) {
    ctx.fillRect(x, 210, 18, 276);
  }
  ctx.fillStyle = "#2a1c14";
  ctx.fillRect(0, 168, 720, 28);
  for (let x = 40; x < 720; x += 90) ctx.fillRect(x, 168, 14, 70);
  ctx.fillStyle = "#5c4030";
  for (let y = 486; y < 560; y += 14) ctx.fillRect(0, y, 720, 8);
  const flicker = low ? 0 : Math.sin(now / 140) * 3;
  ctx.fillStyle = "#4e463e";
  ctx.fillRect(248, 348, 140, 138);
  ctx.fillStyle = "#2c2824";
  ctx.fillRect(266, 378, 104, 108);
  ctx.fillStyle = low ? "#ff9a3a" : "#ffb15a";
  ctx.beginPath();
  ctx.moveTo(286, 470);
  ctx.quadraticCurveTo(304, 424 + flicker, 318, 468);
  ctx.quadraticCurveTo(334, 412 - flicker, 352, 470);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#ffe08a";
  ctx.beginPath();
  ctx.arc(318, 452 + flicker * 0.3, 8, 0, Math.PI * 2);
  ctx.fill();
  for (const lx of [120, 300, 560]) {
    ctx.strokeStyle = "#1a120e";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(lx + 10, 196);
    ctx.lineTo(lx + 10, 228);
    ctx.stroke();
    ctx.fillStyle = "#3a342c";
    roundRect(ctx, lx, 228, 22, 16, 4);
    ctx.fill();
    ink(ctx, 2);
    ctx.fillStyle = `rgba(255, 196, 96, ${low ? 0.35 : 0.45 + Math.sin(now / 180 + lx) * 0.12})`;
    ctx.beginPath();
    ctx.arc(lx + 11, 248, 16, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = "#6b442c";
  roundRect(ctx, 150, 430, 200, 56, 8);
  ctx.fill();
  ink(ctx, 3);
  ctx.fillStyle = "#8a5a32";
  ctx.fillRect(150, 424, 200, 10);
  for (let i = 0; i < 5; i += 1) {
    ctx.fillStyle = i % 2 ? "#c9854a" : "#d8c39a";
    roundRect(ctx, 168 + i * 28, 400, 16, 22, 3);
    ctx.fill();
    ink(ctx, 1.5);
  }
  for (const mx of [176, 220, 268]) {
    ctx.fillStyle = "#e8d7b0";
    ctx.beginPath();
    ctx.ellipse(mx, 448, 8, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    ink(ctx, 1.5);
  }
  for (const bx of [80, 108]) {
    ctx.fillStyle = "#7a4e2c";
    roundRect(ctx, bx, 446, 28, 40, 8);
    ctx.fill();
    ink(ctx, 2);
    ctx.strokeStyle = "#3a2418";
    ctx.beginPath();
    ctx.moveTo(bx + 2, 460);
    ctx.lineTo(bx + 26, 460);
    ctx.stroke();
  }
  ctx.fillStyle = "#6b442c";
  ctx.beginPath();
  ctx.ellipse(390, 456, 28, 10, 0, 0, Math.PI * 2);
  ctx.fill();
  ink(ctx, 2);
  for (const sx of [372, 408]) {
    ctx.fillStyle = "#5c4030";
    ctx.fillRect(sx, 460, 10, 26);
  }
  ctx.fillStyle = "#ffb15a";
  ctx.fillRect(386, 444, 8, 4);
  ctx.fillStyle = "#8d6a3a";
  roundRect(ctx, 250, 250, 46, 52, 6);
  ctx.fill();
  ink(ctx, 2);
  ctx.fillStyle = "#f2d56b";
  ctx.beginPath();
  ctx.moveTo(273, 262);
  ctx.lineTo(286, 286);
  ctx.lineTo(260, 286);
  ctx.closePath();
  ctx.fill();
  if (!low) {
    ctx.fillStyle = "rgba(255, 180, 80, .8)";
    for (let i = 0; i < 6; i += 1) {
      const y = 470 - ((now / 18 + i * 23) % 80);
      ctx.fillRect(280 + (i * 13) % 60, y, 2, 2);
    }
  }
  for (const npc of npcs || []) drawClassCounter(ctx, npc, now, low);
}

function drawScenery(ctx, zone, map, now, low) {
  const id = zone?.id;
  if (id === "guild") {
    drawHall(ctx, now, low, map.npcs);
    for (const portal of map.portals || []) drawDoor(ctx, portal, "Way out");
    return;
  }
  if (id === "clover" || id === "orchard") {
    const trees = [];
    for (let tree = 180; tree < map.w - 160; tree += 720) trees.push(tree);
    for (const tree of trees) {
      ctx.fillStyle = id === "orchard" ? "#6b442c" : "#8a5a4a";
      ctx.fillRect(tree, 430, 10, 56);
      ctx.fillStyle = id === "orchard" ? "#3f8f45" : "#ff9eb8";
      ctx.beginPath();
      ctx.arc(tree + 5, 420, 28, 0, Math.PI * 2);
      ctx.fill();
      ink(ctx, 2);
    }
  }
  const gateX = id === "hollow" ? 640 : 520;
  ctx.fillStyle = id === "spire" ? "#c9b6ff" : "#f6efe4";
  ctx.fillRect(gateX, 400, 8, 86);
  ctx.fillRect(gateX + 70, 400, 8, 86);
  roundRect(ctx, gateX - 6, 386, 90, 16, 6);
  ctx.fill();
  ink(ctx, 2);
  if (id === "orchard" || id === "spire" || id === "hollow") {
    const lanterns = [];
    for (let lx = 300; lx < map.w - 160; lx += 900) lanterns.push(lx);
    for (const lx of lanterns) {
      ctx.fillStyle = "#ffd56a";
      ctx.beginPath();
      ctx.arc(lx, 300, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(255,213,106,.35)";
      ctx.lineWidth = 8;
      ctx.stroke();
    }
  }
  void now;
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
  drawSky(ctx, zone, view);
  if (!map || !snap.self) {
    renderState.portal = null;
    renderState.npc = null;
    petals(ctx, zone, view, now);
    return;
  }
  const self = snap.self;
  const shot = followCamera(cam, self, map, view, zone?.id || "", dt);
  const floor = (map.platforms || []).reduce((max, platform) => Math.max(max, platform.y), map.h - 74);
  const drop = view.h > map.h ? Math.max(0, view.h - 168 - floor) : 0;

  ctx.save();
  ctx.translate(-shot.x, -shot.y + drop);
  const low = snap.effects === "low";
  drawScenery(ctx, zone, map, now, low);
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
  for (const npc of map.npcs || []) {
    if (Math.abs(heroX - (npc.x + npc.w / 2)) > 190) continue;
    npcSpot = {
      id: npc.id,
      name: npc.name,
      x: npc.x - shot.x,
      y: Math.max(96, npc.y - shot.y + drop - 36),
    };
  }
  renderState.npc = npcSpot;
  drawPlatforms(ctx, map, zone);
  for (const mob of snap.mobs || []) {
    drawMonster(ctx, mob, now);
    plate(ctx, mob.x + mob.w / 2, mob.y - 28, mob.name, mob.elite ? "!" : "", mob.elite);
    bar(ctx, mob.x, mob.y - 8, mob.w, mob.maxHp ? mob.hp / mob.maxHp : 0, mob.elite ? "#ffd56a" : "#ff8fb3");
  }
  const space = { w: view.w, h: view.h, camX: shot.x, camY: shot.y - drop };
  for (const hero of snap.others || []) {
    paintHero(ctx, hero, now, snap.effects, space);
    plate(ctx, hero.x + 13, heroTagY(hero), hero.name, rankLabel(hero), false);
    if (hero.bubble) {
      ctx.font = `700 11px ${FONT}`;
      ctx.textAlign = "center";
      const bubbleY = heroTagY(hero) - 22;
      roundRect(ctx, hero.x - 20, bubbleY, 70, 18, 8);
      ctx.fillStyle = "#fff";
      ctx.fill();
      ink(ctx, 2);
      ctx.fillStyle = "#241824";
      ctx.fillText(hero.bubble.slice(0, 16), hero.x + 15, bubbleY + 9);
    }
  }
  paintHero(ctx, self, now, snap.effects, space);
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
  plate(ctx, self.x + 13, heroTagY(self), self.name, rankLabel(self), false);
  bar(ctx, self.x, heroTagY(self) + 24, 26, self.maxHp ? self.hp / self.maxHp : 0, "#ff5d7a");
  for (const hit of snap.bursts || []) burst(ctx, hit.x, hit.y, (hit.until - now) / 280);
  drawFloaters(ctx, snap.floaters || [], now);
  ctx.restore();

  petals(ctx, zone, view, now);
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
  function frame(now) {
    if (!running) return;
    const dt = cam.last ? Math.min(80, now - cam.last) : 16;
    cam.last = now;
    samples.push(dt);
    if (samples.length > 40) samples.shift();
    if (samples.length >= 20) {
      const avg = samples.reduce((sum, value) => sum + value, 0) / samples.length;
      if (avg > 25) renderState.autoLow = true;
      else if (avg < 20) renderState.autoLow = false;
    }
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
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
    ctx.setTransform(canvas.width / view.w, 0, 0, canvas.height / view.h, 0, 0);
    draw(ctx, getSnapshot() || {}, now, view, cam, dt);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  return () => {
    running = false;
  };
}
