import { GROVE_MOBS, mobByKind } from "./bestiary.js";
import { MAPS } from "./maps.js";
import { floorAhead, nearestLadder, stepBody } from "../public/js/physics.js";
import {
  activeSkill,
  derive,
  ensureBody,
  monsterDamage,
  playerDamage,
  rewardKill,
  sufferHit,
} from "./sim.js";
import { ZONE_BY_ID } from "./content.js";

const worlds = new Map();
const leftover = new Map();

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

function autoInput(player, mobs, map, zone) {
  const body = player.body;
  const living = mobs.filter((mob) => mob.alive && !(mob.elite && player.level < zone.minLevel + 5));
  let target = null;
  let best = Infinity;
  for (const mob of living) {
    const dx = mob.x - body.x;
    const dy = mob.y - body.y;
    const score = Math.abs(dx) + Math.abs(dy) * 1.35;
    if (score < best) {
      best = score;
      target = mob;
    }
  }
  const input = { left: false, right: false, up: false, down: false, jump: false, attack: false, skill: false };
  if (!target) {
    input.right = body.x < map.w - 200;
    input.left = !input.right;
    if (body.onGround && !floorAhead(map, body)) input.jump = true;
    return input;
  }
  const dx = target.x + target.w / 2 - (body.x + body.w / 2);
  const dy = target.y - body.y;
  if (Math.abs(dx) < 46 && Math.abs(dy) < 48) {
    input.attack = true;
    input.skill = true;
    if (dx < -4) input.left = true;
    if (dx > 4) input.right = true;
    return input;
  }
  const ladder = nearestLadder(map, body);
  if (dy < -48 && ladder && Math.abs(ladder.x - body.x) < 40) {
    input.up = true;
    if (body.x > ladder.x + 6) input.left = true;
    if (body.x < ladder.x - 2) input.right = true;
    return input;
  }
  input.left = dx < -8;
  input.right = dx > 8;
  if (body.onGround && dy < -28) input.jump = true;
  if (body.onGround && !floorAhead(map, body)) input.jump = true;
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

function reachBox(body, reach) {
  const x = body.facing >= 0 ? body.x + body.w - 4 : body.x - reach;
  return { x, y: body.y + 4, w: reach, h: body.h - 6 };
}

function swing(player, mobs, reach, spec, rng, emit, skillName) {
  const box = reachBox(player.body, reach);
  for (const mob of mobs) {
    if (!mob.alive) continue;
    if (!overlaps(box, mob)) continue;
    const damage = playerDamage(player, mob, spec, rng);
    mob.hp -= damage.amount;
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
    if (player.body.fell) {
      const derived = derive(player);
      sufferHit(player, Math.max(1, Math.round(derived.maxHp * 0.06)), "a long drop", emitFor(emit, player));
      player.body.fell = false;
    }
    const derived = derive(player);
    if (input.attack && player.cool.swing <= 0 && player.hp > 0) {
      player.cool.swing = derived.interval;
      swing(player, world.mobs, player.classId === "archer" || player.classId === "mage" ? 78 : 52, { mult: 1 }, Math.random, emit, null);
    }
    const skill = activeSkill(player);
    if (input.skill && skill && player.cool.skill <= 0 && player.hp > 0) {
      player.cool.skill = skill.cd;
      const reach = player.classId === "mage" ? 96 : 70;
      for (const hit of skill.hits) {
        swing(player, world.mobs, reach, hit, Math.random, emit, skill.name);
      }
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
}
