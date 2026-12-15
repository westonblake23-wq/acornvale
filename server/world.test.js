import assert from "node:assert/strict";
import test from "node:test";
import { stepBody } from "../public/js/physics.js";
import { ZONE_BY_ID } from "./content.js";
import { MAPS } from "./maps.js";
import { choosePath, createPlayer, derive, travel, upgradeSkill, viewCombatant } from "./sim.js";
import { attackTargets, resetWorlds, stepZones, testingSetMobs } from "./world.js";

test("nothing can fall off the map", () => {
  const map = MAPS.clover;
  const body = {
    x: 480, y: 200, vx: 0, vy: 900, w: 26, h: 40, facing: 1,
    onGround: false, onLadder: false, dropUntil: 0,
  };
  for (let i = 0; i < 80; i += 1) stepBody(body, map, 32, {});
  assert.equal(body.onGround, true);
  assert.ok(body.y + body.h <= map.h);
  assert.ok(body.x >= 0 && body.x + body.w <= map.w);
  body.x = -40;
  body.y = 10;
  stepBody(body, map, 32, { left: true });
  assert.ok(body.x >= 0);
  body.x = map.w + 50;
  stepBody(body, map, 32, { right: true });
  assert.ok(body.x + body.w <= map.w);
  body.y = Number.NaN;
  body.x = Number.NaN;
  stepBody(body, map, 32, {});
  assert.equal(Number.isFinite(body.x), true);
  assert.equal(Number.isFinite(body.y), true);
  assert.ok(body.y + body.h <= map.h);
});

test("a hero lands on the grove and can jump", () => {
  const map = MAPS.clover;
  const body = {
    x: 48, y: 200, vx: 0, vy: 0, w: 26, h: 40, facing: 1,
    onGround: false, onLadder: false, dropUntil: 0,
  };
  for (let i = 0; i < 80; i += 1) stepBody(body, map, 32, {});
  assert.equal(body.onGround, true);
  const landed = body.y;
  stepBody(body, map, 32, { jump: true, right: true });
  assert.ok(body.vy < 0);
  assert.ok(body.y <= landed);
});

test("climbing a rope leaves the hero standing on the platform above", () => {
  const map = MAPS.clover;
  const body = {
    x: 276, y: 446, vx: 0, vy: 0, w: 26, h: 40, facing: 1,
    onGround: true, onLadder: false, dropUntil: 0,
  };
  let stood = false;
  for (let i = 0; i < 90; i += 1) {
    stepBody(body, map, 32, { up: true });
    if (body.onGround && body.y < 400) stood = true;
  }
  assert.equal(stood, true);
  assert.ok(body.onGround);
  assert.ok(body.y < 400);
  assert.equal(body.onLadder, false);
});

test("auto-hunt moves through the grove and can hit a monster", () => {
  resetWorlds();
  const player = createPlayer("Hana");
  choosePath(player, "warrior");
  player.autoHunt = true;
  const start = player.body.x;
  let hits = 0;
  const grouped = new Map([["clover", [player]]]);
  for (let i = 0; i < 180; i += 1) {
    stepZones(grouped, 32, (who, event) => {
      if (who === player && event.type === "hit" && event.who === "foe") hits += 1;
    });
  }
  assert.ok(Math.abs(player.body.x - start) > 15 || hits > 0);
  assert.ok(player.hp > 0);
});

test("auto-hunt roams, jumps a gap, and climbs instead of camping the first monster", () => {
  resetWorlds();
  const player = createPlayer("Lakai");
  choosePath(player, "warrior");
  player.autoHunt = true;
  const watcher = createPlayer("Pip");
  choosePath(watcher, "archer");
  watcher.autoHunt = false;
  watcher.input = {};
  const grouped = new Map([["clover", [player, watcher]]]);
  const startX = player.body.x;
  let maxX = startX;
  let climbed = false;
  let highGround = false;
  let crossed = false;
  let farFromWatcher = 0;

  for (let i = 0; i < 1600; i += 1) {
    stepZones(grouped, 32, () => {});
    const body = player.body;
    maxX = Math.max(maxX, body.x);
    if (body.onLadder) climbed = true;
    if (body.onGround && body.y < 400) highGround = true;
    if (body.onGround && body.y > 420 && body.x > 600) crossed = true;
    const broadcast = viewCombatant(player);
    assert.ok(Math.abs(broadcast.x - body.x) < 0.001);
    assert.ok(Math.abs(broadcast.y - body.y) < 0.001);
    farFromWatcher = Math.max(farFromWatcher, Math.abs(broadcast.x - viewCombatant(watcher).x));
  }

  assert.ok(maxX - startX > 500, `expected to leave the spawn stretch, max x ${maxX.toFixed(0)}`);
  assert.ok(crossed, "expected to land past the first gap");
  assert.ok(climbed, "expected to climb a rope");
  assert.ok(highGround, "expected to stand on a higher platform");
  assert.ok(farFromWatcher > 450, `watchers should see the hero elsewhere, separation ${farFromWatcher.toFixed(0)}`);
  assert.ok(player.hp > 0);
});

function dummyMob(partial) {
  return {
    id: partial.name,
    name: partial.name,
    kind: "puffhopper",
    role: "walk",
    elite: false,
    hp: 500,
    maxHp: 500,
    atk: 1,
    def: 0,
    xp: 1,
    gold: 1,
    interval: 99999,
    alive: true,
    respawn: 0,
    homeX: partial.x,
    homeFeet: partial.y + 34,
    cool: 99999,
    hop: 99999,
    x: partial.x,
    y: partial.y,
    w: 32,
    h: 34,
    vx: 0,
    vy: 0,
    facing: -1,
    onGround: true,
    onLadder: false,
    dropUntil: 0,
    phase: 0,
  };
}

test("each class attack hits every mob in its area and misses the one outside", () => {
  const body = { x: 100, y: 400, w: 26, h: 40, facing: 1 };
  const ahead = dummyMob({ name: "Ahead", x: 150, y: 400 });
  const beside = dummyMob({ name: "Beside", x: 148, y: 420 });
  const behind = dummyMob({ name: "Behind", x: 40, y: 400 });
  const mid = dummyMob({ name: "Mid", x: 190, y: 400 });
  const far = dummyMob({ name: "Far", x: 250, y: 400 });
  const high = dummyMob({ name: "High", x: 170, y: 300 });
  const mobs = [ahead, beside, behind, mid, far, high];

  const warrior = attackTargets(body, "warrior", mobs, false).map((mob) => mob.name);
  assert.ok(warrior.includes("Ahead") && warrior.includes("Beside"));
  assert.equal(warrior.includes("Behind"), false);
  assert.equal(warrior.includes("Mid"), false);
  const warriorSkill = attackTargets(body, "warrior", mobs, true).map((mob) => mob.name);
  assert.ok(warriorSkill.includes("Ahead") && warriorSkill.includes("Mid"));

  const mage = attackTargets(body, "mage", mobs, false).map((mob) => mob.name);
  assert.ok(mage.includes("Ahead"));
  assert.equal(mage.includes("Behind"), false);
  const mageSkill = attackTargets(body, "mage", mobs, true);
  assert.ok(mageSkill.length >= mage.length);

  const line = attackTargets(body, "archer", mobs, false).map((mob) => mob.name);
  assert.ok(line.includes("Ahead") && line.includes("Beside"));
  assert.equal(line.includes("High"), false);
  assert.equal(line.includes("Behind"), false);
  const longLine = attackTargets(body, "archer", mobs, true).map((mob) => mob.name);
  assert.ok(longLine.includes("Far"));

  const thief = attackTargets(body, "thief", mobs, false).map((mob) => mob.name);
  assert.ok(thief.includes("Ahead"));
  assert.equal(thief.includes("Far"), false);
  const thiefSkill = attackTargets(body, "thief", mobs, true).map((mob) => mob.name);
  assert.ok(thiefSkill.length >= thief.length);
});

test("auto-hunt fires the skill, then basic attacks, and both splash every mob in range", () => {
  resetWorlds();
  const player = createPlayer("Lakai");
  choosePath(player, "warrior");
  assert.equal(upgradeSkill(player, "cleave").ok, true);
  player.autoHunt = true;
  player.input = {};
  player.cool = { swing: 0, skill: 0 };
  const ahead = dummyMob({ name: "Ahead", x: 150, y: 400 });
  const beside = dummyMob({ name: "Beside", x: 146, y: 418 });
  // Crescent Slash is drawn in an arc that reaches behind the warrior too, so "behind" sits well past that arc.
  const behind = dummyMob({ name: "Behind", x: -60, y: 400 });
  testingSetMobs("clover", [ahead, beside, behind]);
  player.body.x = 90;
  player.body.y = 400;
  player.body.facing = 1;
  player.body.onGround = true;
  const grouped = new Map([["clover", [player]]]);
  const first = [];
  stepZones(grouped, 32, (who, event) => {
    if (who === player && event.type === "hit" && event.who === "foe") first.push(event);
  });
  assert.ok(first.length >= 2, `skill swing hit ${first.map((event) => event.name).join(",")}`);
  assert.ok(first.every((event) => event.skill === "Cleave"));
  assert.equal(first.some((event) => event.name === "Behind"), false);
  assert.equal(behind.hp, behind.maxHp);
  assert.equal(player.pose.kind, "skill");
  assert.ok(player.input.attack !== true && player.input.skill !== true);

  player.cool.skill = 99999;
  player.cool.swing = 0;
  player.body.x = 90;
  player.body.y = 400;
  player.body.facing = 1;
  ahead.hp = 500;
  beside.hp = 500;
  const second = [];
  stepZones(grouped, 32, (who, event) => {
    if (who === player && event.type === "hit" && event.who === "foe") second.push(event);
  });
  assert.ok(second.length >= 2, `basic swing hit ${second.map((event) => event.name).join(",")}`);
  assert.ok(second.every((event) => !event.skill));
  assert.equal(player.pose.kind, "attack");

  player.autoHunt = false;
  player.input = { attack: true };
  player.cool.swing = 0;
  player.body.x = 90;
  player.body.y = 400;
  player.body.facing = 1;
  ahead.hp = 500;
  beside.hp = 500;
  const manual = [];
  stepZones(grouped, 32, (who, event) => {
    if (who === player && event.type === "hit" && event.who === "foe") manual.push(event);
  });
  assert.ok(manual.length >= 2);
  assert.equal(player.pose.kind, "attack");
});

test("each equipped skill has its own cooldown and the others still fire", () => {
  resetWorlds();
  const player = createPlayer("Lakai");
  choosePath(player, "warrior");
  assert.equal(upgradeSkill(player, "cleave").ok, true);
  player.autoHunt = false;
  player.loadout = ["crescent", "whirlwind", "quake"];
  player.cool = { swing: 0, skill: 0, slots: {} };
  player.body.x = 90;
  player.body.y = 400;
  player.body.facing = 1;
  player.body.onGround = true;
  const ahead = dummyMob({ name: "Ahead", x: 150, y: 400 });
  testingSetMobs("clover", [ahead]);
  const grouped = new Map([["clover", [player]]]);
  const fire = (slot) => {
    ahead.hp = 500;
    player.input = { skillSlot: slot };
    const hits = [];
    stepZones(grouped, 32, (who, event) => {
      if (who === player && event.type === "hit" && event.who === "foe") hits.push(event);
    });
    return hits;
  };
  const first = fire(0);
  assert.ok(first.length >= 1, "slot 1 should land");
  assert.equal(player.pose.skillId, "crescent");
  assert.ok(player.cool.slots.crescent > 0);
  const second = fire(1);
  assert.ok(second.length >= 1, "slot 2 should land while slot 1 is cooling");
  assert.equal(player.pose.skillId, "whirlwind");
  assert.ok(player.cool.slots.whirlwind > 0);
  const blocked = fire(0);
  assert.equal(blocked.length, 0);
  assert.equal(player.pose.skillId, "whirlwind");
  const third = fire(2);
  assert.ok(third.length >= 1, "slot 3 should land");
  assert.equal(player.pose.skillId, "quake");
  assert.ok(first.every((event) => event.skill === "Cleave"));
});

test("auto-battle rests inside the guild hall", () => {
  resetWorlds();
  const player = createPlayer("Host");
  choosePath(player, "warrior");
  assert.equal(upgradeSkill(player, "cleave").ok, true);
  assert.equal(travel(player, "guild").ok, true);
  player.autoHunt = true;
  player.input = { attack: true, skill: true, skillSlot: 0 };
  const x = player.body.x;
  const events = [];
  stepZones(new Map([["guild", [player]]]), 200, (_who, event) => events.push(event));
  assert.equal(events.some((event) => event.type === "hit"), false);
  assert.equal(player.body.x, x);
  assert.equal(player.zoneId, "guild");
});

test("auto-hunt climbs every grove without leaving the map or sticking", () => {
  const zones = ["clover", "orchard", "hollow", "glass", "spire"];
  const classes = ["warrior", "mage", "archer", "thief"];
  for (const zoneId of zones) {
    for (const classId of classes) {
      resetWorlds();
      const player = createPlayer(`${classId}-${zoneId}`);
      choosePath(player, classId);
      player.level = ZONE_BY_ID.get(zoneId).minLevel;
      const points = (player.level - 1) * 5;
      const stat = classId === "mage" ? "int" : classId === "warrior" ? "str" : classId === "archer" ? "dex" : "luk";
      player.stats[stat] += points;
      player.stats.str += 2500;
      player.stats.points = 0;
      player.hp = derive(player).maxHp;
      player.zoneId = zoneId;
      player.body = null;
      player.autoHunt = true;
      const grouped = new Map([[zoneId, [player]]]);
      const map = MAPS[zoneId];
      let stuck = 0;
      let maxStuck = 0;
      let grabs = 0;
      let finished = 0;
      let climbing = false;
      let climbStart = 0;
      let previous = null;
      const steps = Math.round(20000 / 32);
      for (let i = 0; i < steps; i += 1) {
        const views = stepZones(grouped, 32, () => {});
        const body = player.body;
        const entities = [body, ...(views.get(zoneId) || [])];
        for (const entity of entities) {
          assert.equal(Number.isFinite(entity.x) && Number.isFinite(entity.y), true, `${zoneId} ${classId} left the numbers`);
          assert.ok(entity.x >= -1, `${zoneId} ${classId} past the left edge`);
          assert.ok(!entity.w || entity.x + entity.w <= map.w + 1, `${zoneId} ${classId} past the right edge`);
          assert.ok(entity.y <= map.h + 2, `${zoneId} ${classId} fell through the floor`);
        }
        const moved = previous ? Math.abs(body.x - previous.x) + Math.abs(body.y - previous.y) : 5;
        const nearMob = (views.get(zoneId) || []).some((mob) => Math.abs(mob.x - body.x) < 96 && Math.abs(mob.y - body.y) < 80);
        if (player.combat?.down > 0 || moved >= 1.5 || nearMob) stuck = 0;
        else stuck += 1;
        maxStuck = Math.max(maxStuck, stuck);
        if (body.onLadder && !climbing) {
          grabs += 1;
          climbStart = body.y;
        }
        if (!body.onLadder && climbing && body.onGround && Math.abs(body.y - climbStart) > 36) finished += 1;
        climbing = body.onLadder;
        previous = { x: body.x, y: body.y };
      }
    assert.ok(maxStuck * 32 < 3000, `${zoneId} ${classId} stuck for ${maxStuck * 32}ms`);
    assert.ok(finished >= 1, `${zoneId} ${classId} never finished a ladder climb`);
    assert.ok(finished * 2 >= grabs, `${zoneId} ${classId} grabbed ${grabs} ladders but finished ${finished}`);
  }
}
});

function platformUnder(map, body) {
  const x = body.x + (body.w || 26) / 2;
  const feet = body.y + (body.h || 40);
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

function ladderUnderBody(map, body) {
  const x = body.x + (body.w || 26) / 2;
  let best = -1;
  let score = 36;
  map.ladders.forEach((ladder, index) => {
    const dx = Math.abs(ladder.x + ladder.w / 2 - x);
    if (dx < score) {
      score = dx;
      best = index;
    }
  });
  return best;
}

function roamReport(zoneId, classId, ms) {
  resetWorlds();
  const player = createPlayer(`${classId}-${zoneId}`);
  choosePath(player, classId);
  const zone = ZONE_BY_ID.get(zoneId);
  player.level = zone.minLevel;
  const points = (player.level - 1) * 5;
  const stat = classId === "mage" ? "int" : classId === "warrior" ? "str" : classId === "archer" ? "dex" : "luk";
  player.stats[stat] += points;
  player.stats.str += 2500;
  player.stats.points = 0;
  player.hp = derive(player).maxHp;
  player.zoneId = zoneId;
  player.body = null;
  player.autoHunt = true;
  const grouped = new Map([[zoneId, [player]]]);
  const map = MAPS[zoneId];
  const platforms = new Set();
  const climbs = [];
  let climbing = false;
  let from = -1;
  let ladder = -1;
  let startY = 0;
  let startStep = 0;
  let lastPlatform = -1;
  const steps = Math.round(ms / 32);
  for (let step = 0; step < steps; step += 1) {
    stepZones(grouped, 32, () => {});
    const body = player.body;
    if (body.onGround) {
      const platform = platformUnder(map, body);
      if (platform >= 0) {
        platforms.add(platform);
        lastPlatform = platform;
      }
    }
    if (body.onLadder && !climbing) {
      climbing = true;
      ladder = ladderUnderBody(map, body);
      from = lastPlatform;
      startY = body.y;
      startStep = step;
    }
    if (!body.onLadder && climbing) {
      climbing = false;
      if (body.onGround && Math.abs(body.y - startY) > 36) {
        climbs.push({
          ladder,
          from,
          to: platformUnder(map, body),
          land: step,
          start: startStep,
        });
      }
    }
  }
  const counts = {};
  for (const climb of climbs) counts[climb.ladder] = (counts[climb.ladder] || 0) + 1;
  let streak = 0;
  let maxStreak = 0;
  for (let i = 1; i < climbs.length; i += 1) {
    const previousClimb = climbs[i - 1];
    const climb = climbs[i];
    const reversed = previousClimb.ladder === climb.ladder
      && previousClimb.from === climb.to
      && previousClimb.to === climb.from
      && previousClimb.from !== previousClimb.to;
    streak = reversed ? streak + 1 : 0;
    maxStreak = Math.max(maxStreak, streak);
  }
  const most = climbs.length ? Math.max(...Object.values(counts)) : 0;
  return {
    platforms,
    climbs,
    counts,
    share: climbs.length ? most / climbs.length : 1,
    maxStreak,
  };
}

test("auto-hunt roams the grove instead of looping one ladder", () => {
  const zones = ["clover", "orchard", "hollow", "glass", "spire"];
  const classes = ["warrior", "mage", "archer", "thief"];
  for (const zoneId of zones) {
    for (const classId of classes) {
      const report = roamReport(zoneId, classId, 120000);
      const where = `${zoneId} ${classId}`;
      assert.ok(report.platforms.size >= 3, `${where} visited ${[...report.platforms].join(",")}`);
      assert.ok(report.climbs.length >= 2, `${where} only climbed ${report.climbs.length} time(s)`);
      assert.ok(report.share <= 0.5, `${where} ladder share ${report.share.toFixed(2)} counts ${JSON.stringify(report.counts)}`);
      assert.ok(report.maxStreak <= 2, `${where} ping-ponged a ladder ${report.maxStreak} times in a row`);
    }
  }
});

test("the mage's basic blast also hits a mob right on top of the hero, not just out in front", () => {
  const body = { x: 100, y: 400, w: 26, h: 40, facing: 1 };
  // Hero centre is (113, 420). Each of these sat in the blind spot of a blast centred 50px ahead.
  const onTop = dummyMob({ name: "OnTop", x: 97, y: 403 });
  const overhead = dummyMob({ name: "Overhead", x: 99, y: 388 });
  const behindClose = dummyMob({ name: "BehindClose", x: 92, y: 403 });
  const farBehind = dummyMob({ name: "FarBehind", x: 40, y: 403 });
  const farAbove = dummyMob({ name: "FarAbove", x: 99, y: 300 });
  const hit = attackTargets(body, "mage", [onTop, overhead, behindClose, farBehind, farAbove], false).map((mob) => mob.name);
  assert.ok(hit.includes("OnTop") && hit.includes("Overhead") && hit.includes("BehindClose"), hit.join(","));
  assert.equal(hit.includes("FarBehind"), false);
  assert.equal(hit.includes("FarAbove"), false);
});

test("a mage on auto-hunt keeps attacking a mob that is hugging or hovering over her", () => {
  for (const spot of [{ x: 97, y: 403 }, { x: 99, y: 388 }, { x: 103, y: 412 }]) {
    resetWorlds();
    const player = createPlayer("Mira");
    choosePath(player, "mage");
    player.autoHunt = true;
    player.input = {};
    player.cool = { swing: 0, skill: 0 };
    const mob = dummyMob({ name: "Hugger", x: spot.x, y: spot.y });
    mob.hp = 500000;
    mob.maxHp = 500000;
    testingSetMobs("clover", [mob]);
    player.body.x = 100;
    player.body.y = 400;
    player.body.facing = 1;
    player.body.onGround = true;
    const grouped = new Map([["clover", [player]]]);
    let hits = 0;
    stepZones(grouped, 32, (who, event) => {
      if (who === player && event.type === "hit" && event.who === "foe") hits += 1;
    });
    assert.ok(hits >= 1, `mage did not attack a mob at ${spot.x},${spot.y}`);
  }
});

test("auto-hunt does not stand over a hopping mob that dropped to a lower platform; it goes for a mob on its own platform", () => {
  resetWorlds();
  const player = createPlayer("Mira");
  choosePath(player, "mage");
  player.autoHunt = true;
  player.input = {};
  player.cool = { swing: 0, skill: 0 };
  // Shelf at y=332 (x 980..1620). The hopper calls this shelf home but has dropped to the ground below it.
  const dropped = { ...dummyMob({ name: "Dropped", x: 1184, y: 452 }), role: "jump", homeX: 1200, homeFeet: 332, hp: 500000, maxHp: 500000 };
  const same = { ...dummyMob({ name: "Same", x: 1400, y: 298 }), hp: 500000, maxHp: 500000 };
  testingSetMobs("clover", [dropped, same]);
  Object.assign(player.body, { x: 1187, y: 292, facing: 1, onGround: true });
  const grouped = new Map([["clover", [player]]]);
  let furthest = player.body.x;
  for (let i = 0; i < 90; i += 1) {
    stepZones(grouped, 32, () => {});
    if (Math.abs(player.body.y - 292) < 4) furthest = Math.max(furthest, player.body.x);
  }
  assert.ok(furthest > 1230, "hero stayed at x=" + Math.round(furthest) + " above the dropped mob instead of walking to the mob on its shelf");
});

test("auto-hunt on the ground ignores a hopping mob that is high in the air over a shelf above", () => {
  resetWorlds();
  const player = createPlayer("Mira");
  choosePath(player, "mage");
  player.autoHunt = true;
  player.input = {};
  player.cool = { swing: 0, skill: 0 };
  const high = { ...dummyMob({ name: "HighHop", x: 1184, y: 190 }), role: "jump", homeX: 1200, homeFeet: 332, hp: 500000, maxHp: 500000 };
  const ground = { ...dummyMob({ name: "Ground", x: 1500, y: 452 }), hp: 500000, maxHp: 500000 };
  testingSetMobs("clover", [high, ground]);
  Object.assign(player.body, { x: 1187, y: 446, facing: 1, onGround: true });
  const grouped = new Map([["clover", [player]]]);
  let furthest = player.body.x;
  for (let i = 0; i < 60; i += 1) {
    // hold the hopper at the top of its hop above the shelf
    high.y = 190; high.vy = 0; high.x = 1184;
    stepZones(grouped, 32, () => {});
    furthest = Math.max(furthest, player.body.x);
  }
  assert.ok(furthest > 1260, "hero stayed at x=" + Math.round(furthest) + " under the hopping mob instead of walking to the ground mob");
});
