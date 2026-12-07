import { GROVE_MOBS, mobByKind } from "./bestiary.js";
import { MAPS } from "./maps.js";
import { floorAhead, stepBody } from "../public/js/physics.js";
import {
  activeSkill,
  derive,
  ensureBody,
  markSwing,
  monsterDamage,
  playerDamage,
  rewardKill,
  sufferHit,
} from "./sim.js";
import { ZONE_BY_ID } from "./content.js";

const worlds = new Map();
const leftover = new Map();
let huntMemory = new WeakMap();
let swingFace = new WeakMap();

function makeMob(zoneId, kind, x, feet, eliteForce = false) {
  const stats = mobByKind(zoneId, kind);
  const elite = !!(stats.elite || eliteForce);
  const h = elite ? 52 : stats.role === "fly" ? 32 : 34;
  const w = elite ? 46 : 32;
  return {
    id: `${zoneId}-${kind}-${x}`,
    kind: stats.kind,
    name: stats.name,
    role: stats.role,
    elite,
    hp: stats.hp,
    maxHp: stats.hp,
    atk: stats.atk,
    def: stats.def,
    xp: stats.xp,
    gold: stats.gold,
    interval: stats.interval,
    alive: true,
    respawn: 0,
    homeX: x,
    homeFeet: feet,
    cool: 400 + Math.random() * 600,
    hop: 0,
    x,
    y: feet - h,
    w,
    h,
    vx: 0,
    vy: 0,
    facing: 1,
    onGround: true,
    onLadder: false,
    dropUntil: 0,
    phase: Math.random() * 6,
  };
}

function createWorld(zoneId) {
  const map = MAPS[zoneId];
  const mobs = map.spawns.map((spawn) => makeMob(zoneId, spawn.kind, spawn.x, spawn.feet));
  return { zoneId, map, mobs, bossIn: 7000, time: 0 };
}

function worldFor(zoneId) {
  let world = worlds.get(zoneId);
  if (!world) {
    world = createWorld(zoneId);
    worlds.set(zoneId, world);
  }
  return world;
}

function blankInput() {
  return { left: false, right: false, up: false, down: false, jump: false, attack: false, skill: false };
}

function huntOf(player) {
  let mem = huntMemory.get(player);
  if (!mem) {
    mem = { cursor: 0, route: null, avoid: [], step: 0, stuck: 0, fight: 0, fightingId: null, x: 0, y: 0, dropped: 0 };
    huntMemory.set(player, mem);
  }
  return mem;
}

function centerX(body) {
  return body.x + (body.w || 26) / 2;
}

function feetY(body) {
  return body.y + (body.h || 40);
}

function gapAhead(map, body, dir) {
  const x = centerX(body) + dir * 24;
  const feet = feetY(body);
  return !map.platforms.some((platform) => (
    x >= platform.x && x <= platform.x + platform.w && platform.y >= feet - 8 && platform.y <= feet + 20
  ));
}

function landingAcross(map, body, dir) {
  const x = centerX(body) + dir * 140;
  const feet = feetY(body);
  return map.platforms.some((platform) => (
    x >= platform.x && x <= platform.x + platform.w && Math.abs(platform.y - feet) < 36
  ));
}

function steer(map, body, targetX) {
  const input = blankInput();
  const dx = targetX - centerX(body);
  if (Math.abs(dx) <= 10) return input;
  const dir = dx > 0 ? 1 : -1;
  input.right = dir > 0;
  input.left = dir < 0;
  if (!body.onGround || !gapAhead(map, body, dir)) return input;
  if (landingAcross(map, body, dir)) input.jump = true;
  else {
    input.left = false;
    input.right = false;
  }
  return input;
}

function ladderMid(ladder) {
  return ladder.x + ladder.w / 2;
}

function avoided(mem, mob) {
  return mem.avoid.some((spot) => (
    mem.step < spot.until
    && Math.abs(spot.x - mob.homeX) < 40
    && Math.abs(spot.feet - mob.homeFeet) < 28
  ));
}

function nearElite(mob, elite) {
  if (!elite) return false;
  return Math.abs((mob.x + mob.w / 2) - (elite.x + elite.w / 2)) < 170
    && Math.abs((mob.y + mob.h / 2) - (elite.y + elite.h / 2)) < 100;
}

function routeFor(map) {
  const floorY = Math.max(...map.platforms.map((platform) => platform.y));
  const floors = map.platforms.filter((platform) => Math.abs(platform.y - floorY) < 4).sort((a, b) => a.x - b.x);
  const points = [];
  const seen = new Set();
  function push(x, feet) {
    const prev = points[points.length - 1];
    if (prev && Math.abs(prev.x - x) < 12 && Math.abs(prev.feet - feet) < 8) return;
    points.push({ x, feet });
  }
  function visit(platform) {
    const id = `${platform.x}:${platform.y}`;
    if (seen.has(id)) return;
    seen.add(id);
    push(Math.min(platform.x + 48, platform.x + platform.w - 30), platform.y);
    const ups = map.ladders.filter((ladder) => (
      Math.abs(ladder.y + ladder.h - platform.y) < 12
      && ladderMid(ladder) >= platform.x - 4
      && ladderMid(ladder) <= platform.x + platform.w + 4
    )).sort((a, b) => a.x - b.x);
    for (const ladder of ups) {
      const top = map.platforms.find((next) => (
        next !== platform
        && Math.abs(next.y - ladder.y) < 12
        && ladderMid(ladder) >= next.x - 4
        && ladderMid(ladder) <= next.x + next.w + 4
      ));
      push(ladderMid(ladder), ladder.y);
      if (top) visit(top);
      push(ladderMid(ladder), platform.y);
    }
    push(platform.x + platform.w - 30, platform.y);
  }
  for (const floor of floors) visit(floor);
  return points;
}

function autoInput(player, mobs, map, zone) {
  const body = player.body;
  const mem = huntOf(player);
  mem.step += 1;
  mem.avoid = mem.avoid.filter((spot) => spot.until > mem.step);
  const underleveled = player.level < (zone?.minLevel || 1) + 5;
  const elite = mobs.find((mob) => mob.elite && mob.alive);
  const input = blankInput();
  const feet = feetY(body);
  const cx = centerX(body);

  if (mem.fightingId) {
    const previous = mobs.find((mob) => mob.id === mem.fightingId);
    if (!previous || !previous.alive) {
      if (previous && !previous.alive) {
        mem.avoid.push({ x: previous.homeX, feet: previous.homeFeet, until: mem.step + 320 });
      }
      mem.fightingId = null;
    }
  }

  if (!mem.route) mem.route = routeFor(map);
  const route = mem.route;
  if (!route.length) return input;
  let guard = 0;
  while (guard < route.length) {
    const point = route[mem.cursor % route.length];
    const crowded = underleveled && elite && Math.abs(point.x - (elite.x + elite.w / 2)) < 160
      && Math.abs(point.feet - (elite.y + elite.h)) < 80;
    const arrived = body.onGround && Math.abs(cx - point.x) < 30 && Math.abs(feet - point.feet) < 28;
    if (!crowded && !arrived) break;
    mem.cursor += 1;
    mem.stuck = 0;
    guard += 1;
  }
  const point = route[mem.cursor % route.length];
  const goalX = point.x;
  const goalFeet = point.feet;

  if (body.onLadder) {
    if (goalFeet + 12 < feet) input.up = true;
    else if (goalFeet - 12 > feet) input.down = true;
  } else if (!body.onGround) {
    Object.assign(input, steer(map, body, goalX));
  } else if (Math.abs(goalFeet - feet) > 24) {
    const goingUp = goalFeet < feet;
    const ladders = map.ladders.filter((ladder) => (
      goingUp
        ? Math.abs(ladder.y + ladder.h - feet) < 28 && ladder.y < feet - 20
        : Math.abs(ladder.y - feet) < 28 && ladder.y + ladder.h > feet + 20
    ));
    const ladder = ladders.slice().sort((a, b) => Math.abs(ladderMid(a) - goalX) - Math.abs(ladderMid(b) - goalX))[0];
    const dest = ladder ? ladderMid(ladder) : goalX;
    if (ladder && Math.abs(cx - dest) <= 14) {
      if (goingUp) input.up = true;
      else if (mem.dropped < mem.step) {
        input.down = true;
        input.jump = true;
        mem.dropped = mem.step + 8;
      } else input.down = true;
    } else Object.assign(input, steer(map, body, dest));
  } else {
    Object.assign(input, steer(map, body, goalX));
  }

  const moved = Math.abs(body.x - mem.x) + Math.abs(body.y - mem.y);
  mem.stuck = moved < 2 ? mem.stuck + 1 : 0;
  if (mem.stuck > 28) {
    mem.stuck = 0;
    mem.cursor += 1;
    const dir = goalX >= cx ? 1 : -1;
    if (body.onGround && !input.up && !input.down && landingAcross(map, body, dir)) input.jump = true;
  }
  mem.x = body.x;
  mem.y = body.y;
  return input;
}

function separate(players) {
  for (let i = 0; i < players.length; i += 1) {
    for (let j = i + 1; j < players.length; j += 1) {
      const a = players[i].body;
      const b = players[j].body;
      const dx = b.x - a.x;
      if (Math.abs(dx) < 20 && Math.abs(a.y - b.y) < 36) {
        const push = dx === 0 ? 1 : Math.sign(dx);
        a.x -= push * 3;
        b.x += push * 3;
      }
    }
  }
}

function overlaps(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function attackShape(classId, skill) {
  const big = !!skill;
  if (classId === "mage") return { kind: "circle", offset: big ? 62 : 50, radius: big ? 64 : 42 };
  if (classId === "archer") return { kind: "line", length: big ? 176 : 124, width: big ? 36 : 22 };
  if (classId === "thief") return { kind: "arc", reach: big ? 84 : 60, arc: big ? 1.55 : 1.15 };
  return { kind: "arc", reach: big ? 108 : 78, arc: big ? 2.9 : 2.5 };
}

function containsShape(body, mob, shape) {
  const hx = body.x + (body.w || 26) / 2;
  const hy = body.y + (body.h || 40) / 2;
  const mx = mob.x + (mob.w || 32) / 2;
  const my = mob.y + (mob.h || 34) / 2;
  const facing = body.facing >= 0 ? 1 : -1;
  if (shape.kind === "circle") {
    const dx = mx - (hx + facing * shape.offset);
    const dy = my - hy;
    return dx * dx + dy * dy <= shape.radius * shape.radius;
  }
  const dx = (mx - hx) * facing;
  const dy = my - hy;
  if (shape.kind === "line") {
    return dx >= -8 && dx <= shape.length && Math.abs(dy) <= shape.width / 2 + 10;
  }
  if (dx < -16) return false;
  const dist = Math.hypot(Math.max(0, dx), dy);
  if (dist > shape.reach) return false;
  return Math.atan2(Math.abs(dy), Math.max(8, dx)) <= shape.arc / 2;
}

export function attackTargets(body, classId, mobs, skill = false) {
  const shape = attackShape(classId, skill);
  return mobs.filter((mob) => mob?.alive && containsShape(body, mob, shape));
}

function aimAt(body, mobs, shape) {
  let best = null;
  let score = Infinity;
  const saved = body.facing;
  for (const mob of mobs) {
    if (!mob?.alive) continue;
    body.facing = mob.x + (mob.w || 32) / 2 >= body.x + (body.w || 26) / 2 ? 1 : -1;
    if (!containsShape(body, mob, shape)) continue;
    const dx = mob.x - body.x;
    const dy = mob.y - body.y;
    const dist = dx * dx + dy * dy;
    if (dist < score) {
      score = dist;
      best = body.facing;
    }
  }
  body.facing = best == null ? saved : best;
  return best != null;
}

function swing(player, mobs, shape, spec, rng, emit, skillName) {
  const mem = huntOf(player);
  for (const mob of mobs) {
    if (!mob.alive || !containsShape(player.body, mob, shape)) continue;
    const damage = playerDamage(player, mob, spec, rng);
    mob.hp -= damage.amount;
    mem.fightingId = mob.id;
    emit(player, {
      type: "hit",
      who: "foe",
      amount: damage.amount,
      crit: damage.crit,
      name: mob.name,
      skill: skillName,
      x: mob.x + mob.w / 2,
      y: mob.y,
      elite: mob.elite,
    });
    if (mob.hp <= 0) {
      mob.alive = false;
      mob.respawn = mob.elite ? 0 : 2400;
      rewardKill(player, mob, rng, emitFor(emit, player));
    }
  }
}

function chooseAttack(player, mobs, manual) {
  const skill = activeSkill(player);
  if (manual.skill && skill && player.cool.skill <= 0) return "skill";
  if (manual.attack && player.cool.swing <= 0) return "basic";
  if (player.autoHunt === false) return null;
  if (skill && player.cool.skill <= 0 && aimAt(player.body, mobs, attackShape(player.classId, true))) return "skill";
  if (player.cool.swing <= 0 && aimAt(player.body, mobs, attackShape(player.classId, false))) return "basic";
  return null;
}

function emitFor(emit, player) {
  return (event) => emit(player, event);
}

function stepMob(mob, players, map, dt, zoneId) {
  if (!mob.alive) {
    mob.respawn -= dt;
    if (mob.respawn <= 0 && !mob.elite) {
      const fresh = makeMob(zoneId, mob.kind, mob.homeX, mob.homeFeet);
      Object.assign(mob, fresh, { id: mob.id });
    }
    return;
  }
  mob.cool -= dt;
  mob.hop -= dt;
  const target = nearestPlayer(mob, players);
  if (mob.role === "fly") {
    const goalX = target ? target.body.x : mob.homeX;
    mob.facing = goalX < mob.x ? -1 : 1;
    mob.x += Math.max(-70, Math.min(70, (goalX - mob.x) * 0.04));
    mob.y = mob.homeFeet - mob.h + Math.sin(mob.phase + performanceNow(dt)) * 16;
    mob.phase += dt / 280;
    return;
  }
  const input = { left: false, right: false, jump: false };
  if (target) {
    const dx = target.body.x - mob.x;
    if (Math.abs(dx) > 18) {
      input.left = dx < 0;
      input.right = dx > 0;
      mob.facing = dx < 0 ? -1 : 1;
    }
    if (mob.role === "jump" && mob.onGround && (target.body.y + 30 < mob.y || mob.hop <= 0)) {
      input.jump = true;
      mob.hop = 900;
    }
  } else {
    const left = mob.x < mob.homeX - 40;
    const right = mob.x > mob.homeX + 40;
    input.left = right;
    input.right = left || !right;
  }
  if (mob.onGround && !floorAhead(map, mob)) {
    input.left = mob.facing > 0;
    input.right = mob.facing < 0;
    input.jump = false;
  }
  stepBody(mob, map, dt, input);
}

let clock = 0;
function performanceNow(dt) {
  clock += dt;
  return clock / 200;
}

function nearestPlayer(mob, players) {
  let best = null;
  let score = mob.elite ? 900 : 340;
  for (const player of players) {
    if (player.combat?.down > 0 || player.hp <= 0) continue;
    const dx = player.body.x - mob.x;
    const dy = player.body.y - mob.y;
    const dist = Math.abs(dx) + Math.abs(dy);
    if (dist < score) {
      score = dist;
      best = player;
    }
  }
  return best;
}

function stepWorld(world, players, dt, emit) {
  const { map, zoneId } = world;
  const zone = ZONE_BY_ID.get(zoneId);
  world.time += dt;
  world.bossIn -= dt;
  const eliteAlive = world.mobs.some((mob) => mob.elite && mob.alive);
  if (!eliteAlive && world.bossIn <= 0) {
    const stats = (GROVE_MOBS[zoneId] || []).find((mob) => mob.elite);
    if (stats) {
      world.mobs.push(makeMob(zoneId, stats.kind, map.boss.x, map.boss.feet, true));
      world.bossIn = 52000;
    }
  }

  for (const player of players) {
    ensureBody(player);
    if (player.hp > derive(player).maxHp) player.hp = derive(player).maxHp;
    player.cool ||= { swing: 0, skill: 0 };
    player.cool.swing = Math.max(0, player.cool.swing - dt);
    player.cool.skill = Math.max(0, player.cool.skill - dt);
    if (player.combat?.down > 0) {
      player.combat.down -= dt;
      if (player.combat.down <= 0) {
        player.combat.down = 0;
        player.hp = derive(player).maxHp;
        player.body = null;
        ensureBody(player);
        emit(player, { type: "rise" });
      }
      continue;
    }
    const manual = player.input || {};
    const input = player.autoHunt === false ? manual : autoInput(player, world.mobs, map, zone);
    if (player.autoHunt !== false && (manual.left || manual.right || manual.jump || manual.attack)) {
      input.left = manual.left || input.left;
      input.right = manual.right || input.right;
      input.jump = manual.jump || input.jump;
      input.attack = manual.attack || input.attack;
      input.up = manual.up || input.up;
    }
    stepBody(player.body, map, dt, input);
    const locked = swingFace.get(player);
    if (locked && world.time < locked.until) player.body.facing = locked.facing;
    if (player.body.fell) {
      const derived = derive(player);
      sufferHit(player, Math.max(1, Math.round(derived.maxHp * 0.06)), "a long drop", emitFor(emit, player));
      player.body.fell = false;
    }
    const derived = derive(player);
    const kind = player.hp > 0 ? chooseAttack(player, world.mobs, manual) : null;
    if (kind === "skill") {
      const skill = activeSkill(player);
      const shape = attackShape(player.classId, true);
      if (player.autoHunt !== false && !manual.skill) aimAt(player.body, world.mobs, shape);
      player.cool.skill = skill.cd;
      swingFace.set(player, { facing: player.body.facing, until: world.time + 240 });
      markSwing(player, skill.name);
      for (const hit of skill.hits) swing(player, world.mobs, shape, hit, Math.random, emit, skill.name);
    } else if (kind === "basic") {
      const shape = attackShape(player.classId, false);
      if (player.autoHunt !== false && !manual.attack) aimAt(player.body, world.mobs, shape);
      player.cool.swing = player.classId === "thief" ? Math.max(220, derived.interval * 0.72) : derived.interval;
      swingFace.set(player, { facing: player.body.facing, until: world.time + 240 });
      markSwing(player, null);
      const specs = player.classId === "thief" ? [{ mult: 0.62 }, { mult: 0.62 }] : [{ mult: 1 }];
      for (const spec of specs) swing(player, world.mobs, shape, spec, Math.random, emit, null);
    }
    manual.jump = false;
    manual.skill = false;
  }
  separate(players);

  for (const mob of world.mobs) stepMob(mob, players, map, dt, zoneId);
  world.mobs = world.mobs.filter((mob) => mob.alive || !mob.elite);
  for (const mob of world.mobs) {
    if (!mob.alive || mob.cool > 0) continue;
    for (const player of players) {
      if (player.combat?.down > 0 || player.hp <= 0) continue;
      const pad = mob.elite ? 18 : 8;
      const box = { x: mob.x - pad, y: mob.y - 4, w: mob.w + pad * 2, h: mob.h + 8 };
      if (!overlaps(box, player.body)) continue;
      mob.cool = mob.interval;
      const amount = monsterDamage(player, mob, Math.random);
      sufferHit(player, amount, mob.name, emitFor(emit, player));
      break;
    }
  }
}

export function stepZones(grouped, dtMs, emit) {
  const views = new Map();
  const dt = Math.max(16, Math.min(80, dtMs));
  for (const [zoneId, players] of grouped) {
    const world = worldFor(zoneId);
    let bank = (leftover.get(zoneId) || 0) + dt;
    let guard = 0;
    while (bank >= 32 && guard < 3) {
      stepWorld(world, players, 32, emit);
      bank -= 32;
      guard += 1;
    }
    leftover.set(zoneId, bank);
    views.set(zoneId, world.mobs.filter((mob) => mob.alive).map((mob) => ({
      id: mob.id,
      kind: mob.kind,
      name: mob.name,
      x: Math.round(mob.x),
      y: Math.round(mob.y),
      w: mob.w,
      h: mob.h,
      hp: Math.max(0, Math.round(mob.hp)),
      maxHp: mob.maxHp,
      facing: mob.facing,
      elite: mob.elite,
      role: mob.role,
    })));
  }
  return views;
}

export function resetWorlds() {
  worlds.clear();
  leftover.clear();
  huntMemory = new WeakMap();
  swingFace = new WeakMap();
}

export function testingSetMobs(zoneId, mobs) {
  worldFor(zoneId).mobs = mobs;
}
