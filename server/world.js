import { GROVE_MOBS, mobByKind } from "./bestiary.js";
import { houseMap, MAPS } from "./maps.js";
import { floorAhead, stepBody } from "../public/js/physics.js";
import {
  activeSkill,
  derive,
  effectChoices,
  ensureBody,
  markSwing,
  migrateLoadout,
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
// A swing keeps the facing it was aimed with for as long as its animation is drawn (painted attack 500 ms,
// skill effect 600 ms), so walking the other way mid-swing never turns the hero away from the attack.
const SWING_FACE_MS = 600;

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
  const house = typeof zoneId === "string" && zoneId.startsWith("house:");
  const map = house ? houseMap() : MAPS[zoneId];
  if (!map) return null;
  const mobs = house ? [] : (map.spawns || []).map((spawn) => makeMob(zoneId, spawn.kind, spawn.x, spawn.feet));
  return { zoneId, map, mobs, bossIn: 7000, time: 0, house };
}

function worldFor(zoneId) {
  let world = worlds.get(zoneId);
  if (!world) {
    world = createWorld(zoneId);
    if (!world) return null;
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

const NO_KILL_STEPS = Math.round(8000 / 32);
const GOAL_STEPS = Math.round(15000 / 32);
const LADDER_COOL_STEPS = Math.round(20000 / 32);

function ladderCooling(mem, ladder) {
  const ban = mem.ladderBans?.get(ladder);
  if (!ban) return false;
  if ((ban.others || 0) >= 2) return false;
  if (mem.step >= ban.until) return false;
  return true;
}

function edgeCost(mem, edge) {
  if (edge.kind === "ladder" && ladderCooling(mem, edge.ladder)) return 48;
  return 1;
}

function cheapestPath(adj, from, to, mem) {
  if (from < 0 || to < 0 || !adj) return null;
  if (from === to) return [];
  const cost = new Map([[from, 0]]);
  const prev = new Map([[from, null]]);
  const used = new Set();
  while (used.size < adj.length) {
    let current = -1;
    let currentCost = Infinity;
    for (const [node, weight] of cost) {
      if (used.has(node) || weight >= currentCost) continue;
      current = node;
      currentCost = weight;
    }
    if (current < 0) break;
    used.add(current);
    if (current === to) break;
    for (const edge of adj[current]) {
      const next = currentCost + edgeCost(mem, edge);
      if (next < (cost.get(edge.to) ?? Infinity)) {
        cost.set(edge.to, next);
        prev.set(edge.to, { from: current, edge });
      }
    }
  }
  if (!prev.has(to)) return null;
  const path = [];
  let node = to;
  while (prev.get(node)) {
    path.push(prev.get(node).edge);
    node = prev.get(node).from;
  }
  return path.reverse();
}

function homePlatform(map, mob) {
  return platformAt(map, mob.homeX, mob.homeFeet);
}

function liveHomes(map, mobs, index, skipElite) {
  return mobs.filter((mob) => mob.alive && !(skipElite && mob.elite) && homePlatform(map, mob) === index);
}

// A mob belongs to the platform it calls home, but a hopping mob can drop off that platform and land on a
// lower one. Auto used to keep chasing it by its home: it measured only horizontal distance, so a mob that
// fell straight down looked "right here", and the hero stood still above it, unable to reach it, for up to
// 15s while mobs on its own platform went unfought. Only mobs that are on the hero's platform right now
// (standing on it, or hopping above it) can be walked to.
function mobOnPlatform(map, mob, index) {
  if (index < 0) return false;
  const platform = map.platforms[index];
  const cx = mob.x + (mob.w || 32) / 2;
  if (cx < platform.x - 30 || cx > platform.x + platform.w + 30) return false;
  const feet = mob.y + (mob.h || 34);
  if (mob.role === "fly") return feet >= platform.y - 90 && feet <= platform.y + 60;
  if (feet > platform.y + 30) return false;
  if (feet >= platform.y - 40) return true;
  // Hopping high above: it belongs to the platform directly beneath it, i.e. the highest platform
  // that is below its feet and spans its x. (platformAt only sees platforms within 48px, so a mob at
  // the top of a hop looked like it had nothing under it and was counted for the ground far below.)
  let below = -1;
  map.platforms.forEach((other, otherIndex) => {
    if (cx < other.x - 10 || cx > other.x + other.w + 10) return;
    if (other.y < feet - 8) return;
    if (below < 0 || other.y < map.platforms[below].y) below = otherIndex;
  });
  return below === index;
}

function noteStand(mem, here) {
  if (here < 0 || here === mem.stood) return;
  if (mem.stood >= 0) mem.cameFrom = mem.stood;
  mem.stood = here;
  mem.lastVisit.set(here, mem.step);
  for (const ban of mem.ladderBans.values()) {
    if (here !== ban.to) ban.others += 1;
  }
}

function arriveGoal(mem, map, mobs, here, skipElite) {
  return {
    platform: here,
    path: [],
    chosenAt: mem.step,
    arrivedAt: mem.step,
    quota: new Set(liveHomes(map, mobs, here, skipElite).map((mob) => mob.id)),
    cleared: new Set(),
  };
}

function pickGoal(mem, map, mobs, here, skipElite, blocked = -1, heroX = 0) {
  const pool = [];
  for (let index = 0; index < map.platforms.length; index += 1) {
    if (index === here || index === blocked) continue;
    const path = cheapestPath(mem.graph, here, index, mem);
    if (!path?.length) continue;
    pool.push({ index, path });
  }
  const elsewhere = pool.filter((item) => item.index !== mem.cameFrom);
  const choices = elsewhere.length ? elsewhere : pool;
  let best = null;
  let bestScore = -Infinity;
  for (const item of choices) {
    const seen = mem.lastVisit.has(item.index);
    const since = seen ? mem.step - mem.lastVisit.get(item.index) : 8000;
    const mobsThere = liveHomes(map, mobs, item.index, skipElite).length;
    const hot = item.path.some((edge) => edge.kind === "ladder" && ladderCooling(mem, edge.ladder));
    const approach = item.path[0]?.x ?? (map.platforms[item.index].x + map.platforms[item.index].w / 2);
    const score = (seen ? Math.min(since, 2500) : 8000) + mobsThere * 2000 - (hot ? 12000 : 0) - item.path.length * 25 - Math.abs(approach - heroX) * 4;
    if (score > bestScore || (score === bestScore && item.index < best.index)) {
      best = item;
      bestScore = score;
    }
  }
  if (!best) return null;
  return {
    platform: best.index,
    path: best.path,
    chosenAt: mem.step,
    arrivedAt: 0,
    quota: new Set(),
    cleared: new Set(),
  };
}

function huntFinished(mem, mobs, map) {
  const goal = mem.goal;
  if (!goal?.arrivedAt) return false;
  const pending = [...goal.quota].some((id) => !goal.cleared.has(id) && mobs.some((mob) => mob.id === id && mob.alive && mobOnPlatform(map, mob, goal.platform)));
  if (!pending) return true;
  const quiet = mem.lastKill && mem.lastKill >= goal.arrivedAt ? mem.step - mem.lastKill : mem.step - goal.arrivedAt;
  if (quiet > NO_KILL_STEPS && mem.step - goal.arrivedAt > NO_KILL_STEPS) return true;
  return mem.step - goal.arrivedAt > GOAL_STEPS;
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
        mem.lastKill = mem.step;
        if (mem.goal?.quota?.has(previous.id)) mem.goal.cleared.add(previous.id);
      }
      mem.fightingId = null;
    }
  }

  if (mem.graphMap !== map) {
    mem.graph = buildGraph(map);
    mem.graphMap = map;
    mem.ladderBans = new Map();
    mem.lastVisit = new Map();
    mem.goal = null;
    mem.path = null;
    mem.climb = null;
    mem.cameFrom = -1;
    mem.stood = -1;
    mem.bootstrapped = false;
  }

  if (mem.climb) {
    const moved = Math.abs(body.x - mem.x) + Math.abs(body.y - mem.y);
    mem.climb.still = moved < 1.5 ? mem.climb.still + 1 : 0;
    const finished = body.onGround && Math.abs(feet - mem.climb.feet) < 20 && mem.step > mem.climb.started + 2;
    const expired = mem.step > mem.climb.expire || mem.climb.still > 60;
    if (finished || expired) {
      if (expired) {
        mem.path = null;
        mem.goal = null;
      }
      mem.climb = null;
      mem.stuck = 0;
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
  noteStand(mem, here);
  const eliteHome = elite ? homePlatform(map, elite) : -1;
  const skipElite = underleveled && eliteHome >= 0;

  const travelTooLong = mem.goal && !mem.goal.arrivedAt && mem.step - mem.goal.chosenAt > GOAL_STEPS;
  const bossHere = skipElite && mem.goal && (here === eliteHome || mem.goal.platform === eliteHome) && mem.goal.arrivedAt;
  if (travelTooLong || bossHere || (mem.goal?.arrivedAt && here === mem.goal.platform && huntFinished(mem, mobs, map))) {
    mem.lastVisit.set(mem.goal.platform, mem.step);
    mem.goal = null;
    mem.path = null;
  }

  if (!mem.goal && here >= 0) {
    if (!mem.bootstrapped) {
      mem.bootstrapped = true;
      mem.goal = arriveGoal(mem, map, mobs, here, skipElite);
    } else {
      mem.goal = pickGoal(mem, map, mobs, here, skipElite, skipElite ? eliteHome : -1, cx) || arriveGoal(mem, map, mobs, here, skipElite);
    }
    mem.path = mem.goal.path ? mem.goal.path.slice() : [];
  }

  if (mem.goal && !mem.goal.arrivedAt && here === mem.goal.platform) {
    mem.goal.arrivedAt = mem.step;
    mem.goal.quota = new Set(liveHomes(map, mobs, here, skipElite).map((mob) => mob.id));
    mem.goal.cleared = new Set();
    mem.path = [];
  }

  const hunting = mem.goal?.arrivedAt && here === mem.goal.platform && !huntFinished(mem, mobs, map);
  let goalX = cx < map.w / 2 ? map.w - 80 : 80;
  if (hunting) {
    let target = null;
    let best = Infinity;
    // Go for the closest mob that is on this platform right now, whether or not it spawned here.
    for (const mob of mobs) {
      if (!mob.alive || (skipElite && mob.elite)) continue;
      if (!mobOnPlatform(map, mob, here)) continue;
      const dx = Math.abs(mob.x + mob.w / 2 - cx);
      if (dx < best) {
        best = dx;
        target = mob;
      }
    }
    if (target && best > 40) goalX = target.x + target.w / 2;
    else goalX = cx;
  } else {
    const edge = mem.path?.[0];
    if (edge?.kind === "ladder") {
      const blocked = here === mem.goal?.platform && mem.goal.arrivedAt && !huntFinished(mem, mobs, map);
      goalX = edge.x;
      if (!blocked && Math.abs(cx - edge.x) <= 12 && (body.onGround || body.onLadder)) {
        if (edge.dir === "down" && body.onGround) body.y += 12;
        mem.ladderBans.set(edge.ladder, {
          until: mem.step + LADDER_COOL_STEPS,
          others: 0,
          to: edge.to,
        });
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
    } else if (edge) {
      const dest = map.platforms[edge.to];
      goalX = dest.x + Math.min(dest.w - 24, Math.max(24, cx - dest.x));
      if (here === edge.to) mem.path.shift();
    } else if (mem.goal && here >= 0 && here !== mem.goal.platform) {
      const path = cheapestPath(mem.graph, here, mem.goal.platform, mem);
      mem.path = path ? path.slice() : [];
    }
  }

  Object.assign(input, steer(map, body, goalX));

  const moved = Math.abs(body.x - mem.x) + Math.abs(body.y - mem.y);
  mem.stuck = moved < 2 ? mem.stuck + 1 : 0;
  if (mem.stuck > 62 && !hunting && here >= 0 && mem.goal && here !== mem.goal.platform) {
    mem.stuck = 0;
    const path = cheapestPath(mem.graph, here, mem.goal.platform, mem);
    if (path?.length) mem.path = path.slice();
    else mem.goal = null;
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

// Hit boxes fitted to what each attack draws on screen (world px from the hero's centre, facing right).
// Measured by rendering every basic attack, god-weapon basic attack and skill effect over its whole animation
// (hero scale 1.62, desktop and phone viewports, skill name banner hidden) and taking the drawn extents.
// back / front: horizontal reach behind / ahead of the centre; up / down: vertical reach above / below it.
// A box is joined with the class's old shape, so nothing that used to be hit stops being hit.
const box = (back, front, up, down) => ({ kind: "box", back, front, up, down });
const GOD_BASIC_BOX = {
  // God Staff: the charge orb around her, then the beam that flies ~1220px ahead, widening as it goes.
  mage: box(160, 1230, 190, 90),
  // Heavenly Bow: the sigil around him and the fan of light arrows flying ~430px ahead.
  archer: box(60, 445, 235, 160),
  // Twin Blood Daggers: slash waves that fly ~550px ahead.
  thief: box(105, 565, 175, 110),
  // God Scythe: the reaping circle drawn all around him.
  warrior: box(185, 230, 230, 165),
};
const BASIC_BOX = {
  // Mage blast: drawn from just behind her to ~98px ahead.
  mage: box(45, 105, 85, 48),
  // Archer arrow: the shot reaches ~166px ahead.
  archer: box(26, 175, 66, 26),
  // Thief slash: ~70px ahead, a little past the old arc.
  thief: box(30, 78, 74, 26),
};
const SKILL_BOX = {
  warrior: {
    crescent: box(82, 132, 126, 98),
    whirlwind: box(142, 148, 122, 58),
    quake: box(126, 160, 194, 94),
    uppercut: box(70, 112, 274, 54),
    aegis: box(54, 156, 118, 106),
  },
  mage: {
    bloom: box(114, 148, 254, 50),
    meteor: box(118, 160, 314, 86),
    spirits: box(98, 148, 154, 38),
    frost: box(98, 160, 142, 86),
    vortex: box(122, 152, 182, 106),
  },
  archer: {
    gale: box(50, 176, 142, 46),
    rain: box(50, 176, 350, 54),
    pierce: box(46, 176, 142, 58),
    ricochet: box(38, 176, 146, 46),
    thornvines: box(58, 176, 150, 58),
  },
  thief: {
    flurry: box(50, 128, 134, 62),
    shadowstep: box(114, 120, 110, 70),
    kunai: box(30, 148, 110, 58),
    smokebomb: box(66, 148, 114, 58),
    chaindash: box(98, 148, 126, 86),
  },
};

function holdsGodWeapon(player) {
  return player?.equipment?.weapon?.tier === "god";
}

/** The hit shape of one attack: class, basic or skill, which skill effect is drawn, and whether a god weapon is held. */
function attackShapeFor(player, skill, skillId = null) {
  const classId = player?.classId;
  const base = attackShape(classId, skill);
  let fit = null;
  if (skill) {
    const table = SKILL_BOX[classId] || SKILL_BOX.warrior;
    fit = (skillId && table[skillId]) || null;
    if (!fit) {
      // Unknown effect: cover every skill of the class.
      const all = Object.values(table);
      fit = box(Math.max(...all.map((b) => b.back)), Math.max(...all.map((b) => b.front)), Math.max(...all.map((b) => b.up)), Math.max(...all.map((b) => b.down)));
    }
  } else if (holdsGodWeapon(player)) {
    fit = GOD_BASIC_BOX[classId] || GOD_BASIC_BOX.warrior;
  } else {
    fit = BASIC_BOX[classId] || null;
  }
  return fit ? { ...fit, base } : base;
}

function containsShape(body, mob, shape) {
  const hx = body.x + (body.w || 26) / 2;
  const hy = body.y + (body.h || 40) / 2;
  const mx = mob.x + (mob.w || 32) / 2;
  const my = mob.y + (mob.h || 34) / 2;
  const facing = body.facing >= 0 ? 1 : -1;
  if (shape.kind === "box") {
    const dx = (mx - hx) * facing;
    const dy = my - hy;
    if (dx >= -shape.back && dx <= shape.front && dy >= -shape.up && dy <= shape.down) return true;
    return !!shape.base && containsShape(body, mob, shape.base);
  }
  if (shape.kind === "circle") {
    const dx = mx - (hx + facing * shape.offset);
    const dy = my - hy;
    if (dx * dx + dy * dy <= shape.radius * shape.radius) return true;
    // The blast is centred out in front of the hero, so on its own it has a blind spot right at the hero's
    // feet: a flier hovering overhead or a mob that walked up onto the hero sat outside it and could never
    // be hit, and Auto stood still beside it. Anything touching the caster counts as in range.
    const gap = Math.max(0, shape.offset - shape.radius);
    const nx = mx - hx;
    const ny = my - hy;
    return gap > 0 && nx * nx + ny * ny <= (gap + 18) * (gap + 18);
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

export function attackTargets(body, classId, mobs, skill = false, opts = null) {
  const shape = opts ? attackShapeFor({ classId, equipment: opts.god ? { weapon: { tier: "god" } } : null }, skill, opts.skillId || null) : attackShape(classId, skill);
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

function pickFlourish(player, slot) {
  const skill = activeSkill(player);
  if (!skill || (player.cool?.skill || 0) > 0) return null;
  const loadout = migrateLoadout(player);
  player.cool.slots ||= {};
  const ids = slot == null ? loadout.filter(Boolean) : [loadout[slot]].filter(Boolean);
  for (const id of ids) {
    if ((player.cool.slots[id] || 0) <= 0) return { gameplay: skill, id };
  }
  return null;
}

function chooseAttack(player, mobs, manual) {
  const pressed = manual.skillSlot != null || manual.skill === true;
  const slot = manual.skillSlot != null ? manual.skillSlot : (manual.skill === true ? 0 : null);
  if (player.body?.onLadder && player.autoHunt !== false && !pressed && !manual.attack) return null;
  if (slot != null) {
    const cast = pickFlourish(player, slot);
    if (cast) {
      player._cast = cast;
      return "skill";
    }
  }
  if (manual.attack && player.cool.swing <= 0) return "basic";
  if (player.autoHunt === false) return null;
  const cast = pickFlourish(player, null);
  if (cast && aimAt(player.body, mobs, attackShapeFor(player, true, cast.id))) {
    player._cast = cast;
    return "skill";
  }
  if (player.cool.swing <= 0 && aimAt(player.body, mobs, attackShapeFor(player, false))) return "basic";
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
  const safe = world.house || !!zone?.safe;
  world.bossIn -= dt;
  const eliteAlive = world.mobs.some((mob) => mob.elite && mob.alive);
  if (!world.house && !safe && !eliteAlive && world.bossIn <= 0 && map.boss) {
    const stats = (GROVE_MOBS[zoneId] || []).find((mob) => mob.elite);
    if (stats) {
      world.mobs.push(makeMob(zoneId, stats.kind, map.boss.x, map.boss.feet, true));
      world.bossIn = 52000;
    }
  }

  for (const player of players) {
    ensureBody(player);
    if (player.hp > derive(player).maxHp) player.hp = derive(player).maxHp;
    player.cool ||= { swing: 0, skill: 0, slots: {} };
    player.cool.slots ||= {};
    player.cool.swing = Math.max(0, player.cool.swing - dt);
    player.cool.skill = Math.max(0, player.cool.skill - dt);
    for (const id of Object.keys(player.cool.slots)) {
      player.cool.slots[id] = Math.max(0, player.cool.slots[id] - dt);
    }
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
    const input = player.autoHunt === false || safe ? manual : autoInput(player, world.mobs, map, zone);
    if (player.autoHunt !== false && (manual.left || manual.right || manual.jump || manual.attack)) {
      input.left = manual.left || input.left;
      input.right = manual.right || input.right;
      input.jump = manual.jump || input.jump;
      input.attack = manual.attack || input.attack;
      input.up = manual.up || input.up;
    }
    stepBody(player.body, map, dt, input);
    // A swing holds its facing for 240 ms of THIS world's clock. world.time is per zone, so a lock made in
    // another zone (or an older world) must never apply here: on a long-running server it outlasted the swing
    // by hours and froze the facing, so heroes never turned around.
    const locked = swingFace.get(player);
    if (locked && locked.world === world && world.time >= locked.at && world.time < locked.until) player.body.facing = locked.facing;
    // Walking on the ground faces the way the hero moves. stepBody already does this; this keeps
    // facing in step with movement if anything left it stale, and leaves a swing's facing lock alone.
    else if (player.body.onGround && !player.body.onLadder && Math.abs(player.body.vx) > 8) {
      player.body.facing = player.body.vx < 0 ? -1 : 1;
    }
    if (player.body.fell) {
      const derived = derive(player);
      sufferHit(player, Math.max(1, Math.round(derived.maxHp * 0.06)), "a long drop", emitFor(emit, player));
      player.body.fell = false;
    }
    const derived = derive(player);
    const kind = !safe && player.hp > 0 ? chooseAttack(player, world.mobs, manual) : null;
    if (kind === "skill") {
      const cast = player._cast || pickFlourish(player, null);
      player._cast = null;
      const skill = cast?.gameplay;
      const flourish = effectChoices(player.classId).find((row) => row.id === cast?.id);
      if (skill && flourish) {
        const shape = attackShapeFor(player, true, flourish.id);
        if (player.autoHunt !== false && manual.skillSlot == null && manual.skill !== true) aimAt(player.body, world.mobs, shape);
        player.cool.slots ||= {};
        player.cool.slots[flourish.id] = skill.cd;
        swingFace.set(player, { facing: player.body.facing, world, at: world.time, until: world.time + SWING_FACE_MS });
        markSwing(player, skill.name, flourish.id);
        for (const hit of skill.hits) swing(player, world.mobs, shape, hit, Math.random, emit, skill.name);
      }
    } else if (kind === "basic") {
      const shape = attackShapeFor(player, false);
      if (player.autoHunt !== false && !manual.attack) aimAt(player.body, world.mobs, shape);
      player.cool.swing = player.classId === "thief" ? Math.max(220, derived.interval * 0.72) : derived.interval;
      swingFace.set(player, { facing: player.body.facing, world, at: world.time, until: world.time + SWING_FACE_MS });
      markSwing(player, null);
      const specs = player.classId === "thief" ? [{ mult: 0.62 }, { mult: 0.62 }] : [{ mult: 1 }];
      for (const spec of specs) swing(player, world.mobs, shape, spec, Math.random, emit, null);
    }
    manual.jump = false;
    manual.skill = false;
    manual.skillSlot = null;
  }
  separate(players);

  if (!world.house) for (const mob of world.mobs) stepMob(mob, players, map, dt, zoneId);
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
    if (!world) continue;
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
