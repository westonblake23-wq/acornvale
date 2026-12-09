import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { ZONES } from "./content.js";
import { COMBAT_WORLD_W, MAPS, WORLD_NAMES, mapLinks, worldLayouts } from "./maps.js";

const OLD_WIDTH = 2400;
const OLD_UPPER = [250, 300, 230, 280, 240, 210, 250, 230];
const OLD_MOBS = 8;

test("combat groves are longer, fully linked, and hold three times the monsters", () => {
  assert.equal(MAPS.guild.w, 720);
  assert.equal(MAPS.guild.platforms.length, 1);
  assert.equal(MAPS.guild.spawns.length, 0);
  for (const id of ["clover", "orchard", "hollow", "glass", "spire"]) {
    const map = MAPS[id];
    assert.equal(map.w, COMBAT_WORLD_W);
    assert.ok(map.w > OLD_WIDTH);
    assert.equal(map.h, 560);
    assert.equal(map.platforms[0].w, COMBAT_WORLD_W);
    const upper = map.platforms.slice(1);
    assert.equal(upper.length, OLD_UPPER.length);
    upper.forEach((platform, index) => {
      assert.ok(platform.w > OLD_UPPER[index], `${id} shelf ${index} is ${platform.w}`);
      assert.ok(platform.x >= 0 && platform.x + platform.w <= map.w);
    });
    assert.equal(map.spawns.length, OLD_MOBS * 3);
    const links = mapLinks(map);
    assert.equal(links.ladders.every((link) => link.top >= 0 && link.bottom >= 0 && link.top !== link.bottom), true);
    assert.equal(links.reachable, map.platforms.length, `${id} has an island`);
    assert.equal(links.spawnsOnGround, true);
    assert.equal(links.bossOnGround, true);
  }
});

test("layout names match the grove catalog", () => {
  for (const zone of ZONES) assert.equal(WORLD_NAMES[zone.id], zone.name);
});

test("the artist layout file matches the maps", async () => {
  const raw = await readFile(new URL("../docs/world-layouts.json", import.meta.url), "utf8");
  assert.equal(raw, `${JSON.stringify(worldLayouts(), null, 2)}\n`);
});
