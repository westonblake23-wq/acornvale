import assert from "node:assert/strict";
import test from "node:test";
import { stepBody } from "../public/js/physics.js";
import { MAPS } from "./maps.js";
import { choosePath, createPlayer, viewCombatant } from "./sim.js";
import { resetWorlds, stepZones } from "./world.js";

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
    x: 242, y: 446, vx: 0, vy: 0, w: 26, h: 40, facing: 1,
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
