import assert from "node:assert/strict";
import test from "node:test";
import { walkFacing } from "./render.js";
import { createPlayer } from "../../server/sim.js";
import { resetWorlds, stepZones } from "../../server/world.js";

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
  assert.equal(walkFacing(hero, "attack"), -1, "attack keeps the last direction");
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
