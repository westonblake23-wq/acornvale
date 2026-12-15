import assert from "node:assert/strict";
import test from "node:test";
import { walkFacing } from "./render.js";
import { choosePath, createPlayer } from "../../server/sim.js";
import { resetWorlds, stepZones, testingSetMobs } from "../../server/world.js";

test("a hero faces the way it walks even when the server facing is stale", () => {
  const hero = { id: "stale-walker", facing: 1, vx: 188, onGround: true, onLadder: false };
  assert.equal(walkFacing(hero, "idle"), 1);
  hero.vx = -188;
  assert.equal(walkFacing(hero, "idle"), -1, "walking left faces left");
  hero.vx = 0;
  assert.equal(walkFacing(hero, "idle"), -1, "idle holds the last walk direction while facing is stale");
  hero.vx = 188;
  assert.equal(walkFacing(hero, "idle"), 1, "walking right faces right again");
});

test("a stale facing is held through jumps, climbs and attacks, then follows the server once it agrees", () => {
  const hero = { id: "stale-hold", facing: 1, vx: -188, onGround: true, onLadder: false };
  assert.equal(walkFacing(hero, "idle"), -1);
  hero.vx = 120; hero.onGround = false;
  assert.equal(walkFacing(hero, "idle"), -1, "jump keeps the last direction");
  hero.onGround = true; hero.onLadder = true; hero.vx = 60;
  assert.equal(walkFacing(hero, "idle"), -1, "climb keeps the last direction");
  hero.onLadder = false; hero.vx = 188;
  assert.equal(walkFacing(hero, "attack"), 1, "walking right while attacking faces right");
  assert.equal(walkFacing(hero, "idle"), 1, "walking right turns right");
  hero.vx = 0; hero.facing = -1;
  assert.equal(walkFacing(hero, "idle"), -1, "server facing is trusted again once it matched movement");
});

test("a correct server facing is left alone while idle or attacking", () => {
  const hero = { id: "fresh", facing: -1, vx: -188, onGround: true, onLadder: false };
  assert.equal(walkFacing(hero, "idle"), -1);
  hero.vx = 0; hero.facing = -1;
  assert.equal(walkFacing(hero, "idle"), -1);
  hero.facing = 1;
  assert.equal(walkFacing(hero, "attack"), 1, "attack aim from the server is kept");
});

test("the server faces a walking hero the way it moves in the Guild Hall", () => {
  resetWorlds();
  const player = createPlayer("facer" + Math.floor(Math.random() * 10000), "Facer");
  player.classId = "mage";
  player.zoneId = "guild";
  player.autoHunt = true;
  player.body = null;
  const grouped = new Map([["guild", [player]]]);
  const step = (input, n) => {
    for (let i = 0; i < n; i += 1) {
      player.input = { ...input };
      stepZones(grouped, 32, () => {});
    }
  };
  step({ right: true }, 12);
  assert.equal(player.body.facing, 1);
  step({ left: true }, 12);
  assert.ok(player.body.vx < 0);
  assert.equal(player.body.facing, -1, "walking left faces left");
  step({}, 4);
  assert.equal(player.body.facing, -1, "standing still keeps facing left");
  step({ right: true }, 12);
  assert.equal(player.body.facing, 1, "walking right faces right");
});

test("the client turns a hero from its position change even when the server vx and facing are stale", () => {
  const hero = { id: "drift", facing: 1, vx: 0, x: 400, onGround: true, onLadder: false };
  let t = 1000;
  assert.equal(walkFacing(hero, "idle", t), 1);
  for (let i = 0; i < 6; i += 1) { t += 16; hero.x -= 3; walkFacing(hero, "idle", t); }
  assert.equal(walkFacing(hero, "idle", (t += 16)), -1, "moving left on screen faces left");
  for (let i = 0; i < 6; i += 1) { t += 16; walkFacing(hero, "idle", t); }
  assert.equal(walkFacing(hero, "idle", t + 16), -1, "standing still holds it");
  for (let i = 0; i < 6; i += 1) { t += 16; hero.x += 3; walkFacing(hero, "idle", t); }
  assert.equal(walkFacing(hero, "idle", (t += 16)), 1, "moving right faces right");
  hero.x += 300; // a warp is not a walk
  assert.equal(walkFacing(hero, "idle", (t += 16)), 1);
});

test("a swing made in another zone never freezes the facing in the Guild Hall", () => {
  resetWorlds();
  const player = createPlayer("lockface" + Math.floor(Math.random() * 10000), "Lockface");
  player.classId = "warrior";
  player.zoneId = "clover";
  player.autoHunt = true;
  player.body = null;
  const mob = {
    id: "dummy", name: "Dummy", kind: "puffhopper", role: "walk", elite: false, hp: 1e9, maxHp: 1e9, atk: 0, def: 0, xp: 1, gold: 1,
    interval: 99999, alive: true, respawn: 0, homeX: 0, homeFeet: 0, cool: 99999, hop: 99999, x: 0, y: 0, w: 32, h: 34,
    vx: 0, vy: 0, facing: 1, onGround: true, onLadder: false, dropUntil: 0, phase: 0,
  };
  const clover = new Map([["clover", [player]]]);
  stepZones(clover, 32, () => {});
  Object.assign(player.body, { x: 90, y: 400, vx: 0, vy: 0, facing: 1, onGround: true });
  Object.assign(mob, { x: 150, y: 400, homeX: 150, homeFeet: 434 });
  player.cool = { swing: 0, skill: 0 };
  testingSetMobs("clover", [mob]);
  let swung = 0;
  for (let i = 0; i < 160; i += 1) {
    player.input = {};
    Object.assign(player.body, { x: 90, y: 400, vx: 0, vy: 0, onGround: true });   // keep it in reach so it swings to the very end
    stepZones(clover, 32, (who, event) => { if (event.type === "hit" && event.who === "foe") swung += 1; });
  }
  assert.ok(swung > 0, "the hero swung in clover");
  // Walk into the Guild Hall, whose world clock is far behind clover's.
  player.zoneId = "guild";
  player.body = null;
  const guild = new Map([["guild", [player]]]);
  const step = (input, n) => {
    for (let i = 0; i < n; i += 1) { player.input = { ...input }; stepZones(guild, 32, () => {}); }
  };
  step({ right: true }, 8);
  assert.equal(player.body.facing, 1);
  step({ left: true }, 8);
  assert.ok(player.body.vx < 0);
  assert.equal(player.body.facing, -1, "walking left in the guild faces left");
  step({ right: true }, 8);
  assert.equal(player.body.facing, 1, "walking right faces right");
});

test("while an attack or skill is drawn the hero faces the attack, even while walking the other way", () => {
  // Lakai: "if the attack goes right your model looks right". The attack direction wins over walk facing.
  const hero = { id: "auto-hunt", facing: -1, vx: 188, onGround: true, onLadder: false };
  assert.equal(walkFacing(hero, "attack"), -1, "attack aimed left keeps facing left while moving right");
  hero.vx = -188; hero.facing = 1;
  assert.equal(walkFacing(hero, "skill"), 1, "skill aimed right keeps facing right while moving left");
  hero.vx = 0; hero.facing = 1;
  assert.equal(walkFacing(hero, "attack"), 1, "standing still keeps the attack aim");
  hero.facing = -1;
  assert.equal(walkFacing(hero, "attack"), -1, "standing still keeps the attack aim to the left");
});

test("a swing keeps its attack facing for the whole animation while the hero walks the other way", () => {
  for (const cls of ["mage", "warrior", "archer", "thief"]) {
    for (const dir of [-1, 1]) {
      resetWorlds();
      const player = createPlayer("swingface" + Math.floor(Math.random() * 1e6));
      choosePath(player, cls);
      player.zoneId = "guild";
      player.body = null;
      const grouped = new Map([["guild", [player]]]);
      // Walk in the guild so the body exists, then put the hero in clover to swing.
      stepZones(grouped, 32, () => {});
      player.autoHunt = false;   // no auto swing before the test swing, which would leave its own facing lock
      player.zoneId = "clover";
      player.body = null;
      const clover = new Map([["clover", [player]]]);
      stepZones(clover, 32, () => {});
      player.autoHunt = false;
      player.cool = { swing: 0, skill: 0 };
      const mob = {
        id: "dummy", name: "Dummy", kind: "puffhopper", role: "walk", elite: false, hp: 1e9, maxHp: 1e9, atk: 0, def: 0, xp: 1, gold: 1,
        interval: 99999, alive: true, respawn: 0, homeX: 0, homeFeet: 0, cool: 99999, hop: 99999, x: 0, y: 0, w: 32, h: 34,
        vx: 0, vy: 0, facing: 1, onGround: true, onLadder: false, dropUntil: 0, phase: 0,
      };
      const cx = player.body.x + 13;
      Object.assign(mob, { x: cx + dir * 60 - 16, y: player.body.y + 6, homeX: cx + dir * 60 - 16 });
      testingSetMobs("clover", [mob]);
      Object.assign(player.body, { facing: dir, vx: 0 });
      // Manual attack aimed at the mob's side, while walking the opposite way.
      const away = dir < 0 ? { right: true } : { left: true };
      player.input = { attack: true };
      stepZones(clover, 32, () => {});
      assert.equal(player.pose.kind, "attack", cls + " swung");
      assert.equal(player.body.facing, dir, cls + " faces its attack at the start");
      for (let t = 32; t < 600; t += 32) {
        player.input = { ...away };
        stepZones(clover, 32, () => {});
        assert.equal(player.body.facing, dir, cls + " still faces its attack " + t + "ms in while walking away");
      }
    }
  }
});

test("the drawn hero faces the attack direction for every class, and the mage is not double-flipped", async () => {
  const { artMirror } = await import("./hero-frames.js");
  for (const key of ["attack_1", "skill_1", "idle_1"]) assert.equal(artMirror("mage", key), 1, key);
});
