import assert from "node:assert/strict";
import test from "node:test";
import { stepBody } from "../public/js/physics.js";
import { MAPS } from "./maps.js";
import { choosePath, createPlayer } from "./sim.js";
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
