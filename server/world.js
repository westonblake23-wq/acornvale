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

function platformAt(map, x, feet) {
  let best = -1;
  let score = 48;
  map.platforms.forEach((platform, index) => {
    if (x < platform.x - 10 || x > platform.x + platform.w + 10) return;
    const dy = Math.abs(platform.y - feet);
    if (dy < score) {
      score = dy;
      best = index;
    }
  });
  return best;
}

function buildGraph(map) {
  const count = map.platforms.length;
  const adj = Array.from({ length: count }, () => []);
  for (let i = 0; i < count; i += 1) {
    for (let j = i + 1; j < count; j += 1) {
      const a = map.platforms[i];
      const b = map.platforms[j];
      if (Math.abs(a.y - b.y) > 30) continue;
      const gap = a.x + a.w < b.x ? b.x - (a.x + a.w) : b.x + b.w < a.x ? a.x - (b.x + b.w) : 0;
      if (gap > 6 && gap < 140) {
        adj[i].push({ to: j, kind: "jump", dir: b.x >= a.x ? 1 : -1 });
        adj[j].push({ to: i, kind: "jump", dir: a.x >= b.x ? 1 : -1 });
      }
    }
  }
  map.ladders.forEach((ladder, index) => {
    const x = ladderMid(ladder);
    const top = platformAt(map, x, ladder.y);
    const bottom = platformAt(map, x, ladder.y + ladder.h);
    if (top < 0 || bottom < 0 || top === bottom) return;
    adj[bottom].push({ to: top, kind: "ladder", dir: "up", ladder: index, x, feet: ladder.y });
    adj[top].push({ to: bottom, kind: "ladder", dir: "down", ladder: index, x, feet: ladder.y + ladder.h });
  });
  return adj;
}

function findPath(adj, from, to) {
  if (from < 0 || to < 0) return null;
  if (from === to) return [];
  const prev = new Map([[from, null]]);
  const queue = [from];
  while (queue.length) {
    const current = queue.shift();
    for (const edge of adj[current]) {
      if (prev.has(edge.to)) continue;
      prev.set(edge.to, { from: current, edge });
      if (edge.to === to) {
        const path = [];
        let node = to;
        while (prev.get(node)) {
          path.push(prev.get(node).edge);
          node = prev.get(node).from;
        }
        return path.reverse();
      }
      queue.push(edge.to);
    }
  }
  return null;
}

function standingOn(map, body) {
  if (!body.onGround) return -1;
  return platformAt(map, centerX(body), feetY(body));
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

  if (mem.graphMap !== map) {
    mem.graph = buildGraph(map);
    mem.graphMap = map;
    mem.order = map.platforms.map((_, index) => index);
    mem.cursor = 0;
    mem.path = null;
    mem.climb = null;
  }

  if (mem.climb) {
    const moved = Math.abs(body.x - mem.x) + Math.abs(body.y - mem.y);
    mem.climb.still = moved < 1.5 ? mem.climb.still + 1 : 0;
    const finished = body.onGround && Math.abs(feet - mem.climb.feet) < 20 && mem.step > mem.climb.started + 2;
    const expired = mem.step > mem.climb.expire || mem.climb.still > 60;
    if (finished || expired) {
      mem.banLadder = mem.climb.ladder;
      mem.banUntil = mem.step + (finished ? 48 : 70);
      mem.climb = null;
      mem.path = null;
      mem.stuck = 0;
      if (expired) mem.cursor += 1;
    } else {
      if (mem.climb.dir === "down" && !body.onLadder && body.onGround) body.y += 12;
      input.up = mem.climb.dir === "up";
      input.down = mem.climb.dir === "down";
      mem.x = body.x;
      mem.y = body.y;
      return input;
    }
  }

  const here = standingOn(map, body);
  if (!mem.path || !mem.path.length || mem.pathTo == null) {
    let guard = 0;
    while (guard < mem.order.length) {
      const goal = mem.order[mem.cursor % mem.order.length];
      const platform = map.platforms[goal];
      const crowded = underleveled && elite && Math.abs((platform.x + platform.w / 2) - (elite.x + elite.w / 2)) < 150
        && Math.abs(platform.y - (elite.y + elite.h)) < 70;
      if (!crowded && goal !== here) {
        const path = here < 0 ? null : findPath(mem.graph, here, goal);
        const banned = path && path[0]?.kind === "ladder" && path[0].ladder === mem.banLadder && mem.step < mem.banUntil;
        if (path && !banned) {
          mem.path = path;
          mem.pathTo = goal;
          break;
        }
      }
      mem.cursor += 1;
      guard += 1;
    }
  }

  const edge = mem.path?.[0];
  let goalX = cx < map.w / 2 ? map.w - 80 : 80;
  if (edge?.kind === "ladder") {
    goalX = edge.x;
    if (Math.abs(cx - edge.x) <= 12 && (body.onGround || body.onLadder)) {
      if (edge.dir === "down" && body.onGround) body.y += 12;
      mem.climb = {
        dir: edge.dir,
        ladder: edge.ladder,
        feet: edge.feet,
        started: mem.step,
        expire: mem.step + 90,
        still: 0,
      };
      input.up = edge.dir === "up";
      input.down = edge.dir === "down";
      mem.path.shift();
      mem.x = body.x;
      mem.y = body.y;
      return input;
    }
  } else if (edge?.kind === "jump") {
    const dest = map.platforms[edge.to];
    goalX = edge.dir > 0 ? dest.x + 28 : dest.x + dest.w - 28;
    if (here === edge.to) mem.path.shift();
  } else if (mem.pathTo != null && here === mem.pathTo) {
    const dest = map.platforms[mem.pathTo];
    goalX = dest.x + dest.w / 2;
    if (Math.abs(cx - goalX) < 36) {
      mem.cursor += 1;
      mem.path = null;
      mem.pathTo = null;
    }
  } else if (edge) {
    const dest = map.platforms[edge.to];
    goalX = dest.x + Math.min(dest.w - 24, Math.max(24, cx - dest.x));
    if (here === edge.to) mem.path.shift();
  }

  if (!body.onGround) Object.assign(input, steer(map, body, goalX));
  else Object.assign(input, steer(map, body, goalX));

  const moved = Math.abs(body.x - mem.x) + Math.abs(body.y - mem.y);
  mem.stuck = moved < 2 ? mem.stuck + 1 : 0;
  if (mem.stuck > 62) {
    mem.stuck = 0;
    mem.cursor += 1;
    mem.path = null;
    mem.pathTo = null;
    mem.climb = null;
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
  if (player.body?.onLadder && player.autoHunt !== false && !manual.skill && !manual.attack) return null;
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
    mob.x = Math.max(0, Math.min(map.w - mob.w, mob.x));
    mob.y = mob.homeFeet - mob.h + Math.sin(mob.phase + performanceNow(dt)) * 16;
    if (!Number.isFinite(mob.y) || mob.y > map.h - mob.h || mob.y < -80) mob.y = mob.homeFeet - mob.h;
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
