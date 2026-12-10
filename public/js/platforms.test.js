import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { MAPS } from "../../server/maps.js";
import { isGround, layoutPlants, midRun, plantCount } from "./platforms.js";

test("shelf runs stretch only a little and end on a cap phase", () => {
  for (const [id, map] of Object.entries(MAPS)) {
    for (const platform of map.platforms) {
      if (isGround(platform, map)) continue;
      const run = midRun(platform.w);
      assert.ok(run, `${id} shelf ${platform.w} has a mid run`);
      assert.ok(run.sx >= 0.9 && run.sx <= 1.1, `${id} ${platform.w} sx ${run.sx}`);
      assert.ok([0, 64, 128, 192].includes(run.q), `${id} phase ${run.q}`);
    }
  }
});

test("plant rows are stable and follow the density", () => {
  const manifest = JSON.parse(readFileSync(new URL("../platforms/clover/manifest.json", import.meta.url)));
  const platform = { x: 120, y: 372, w: 640 };
  const once = layoutPlants(manifest.foliage.kinds, platform, "clover:1", false);
  const twice = layoutPlants(manifest.foliage.kinds, platform, "clover:1", false);
  assert.deepEqual(once, twice);
  const tuft = manifest.foliage.kinds.find((kind) => kind.kind === "grass_tuft");
  const tufts = once.filter((plant) => plant.kind === "grass_tuft");
  assert.equal(tufts.length, plantCount(tuft.density_per_100u, platform.w));
  assert.ok(tufts.every((plant) => plant.x > platform.x + 20 && plant.x < platform.x + platform.w - 20));
  const ground = layoutPlants(manifest.foliage.kinds, { x: 0, y: 486, w: 3600 }, "clover:0", true);
  assert.equal(ground.some((plant) => plant.hanging), false);
  assert.ok(ground.some((plant) => plant.layer === "back"));
});
