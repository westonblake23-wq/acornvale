import assert from "node:assert/strict";
import test from "node:test";
import { CLASSES } from "./content.js";
import {
  allocate,
  applyOffline,
  buy,
  chooseEffect,
  migrateLoadout,
  toggleLoadout,
  choosePath,
  createPlayer,
  markSwing,
  derive,
  equip,
  retrain,
  sell,
  tick,
  travel,
  upgradeSkill,
  viewPlayer,
} from "./sim.js";

function mulberry32(seed) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hero(classId, name = "Nova") {
  const player = createPlayer(name);
  const result = choosePath(player, classId);
  assert.equal(result.ok, true);
  return player;
}

test("each path clears the first grove without falling over", () => {
  for (const classId of Object.keys(CLASSES)) {
    const player = hero(classId);
    const rng = mulberry32(7);
    let ms = 0;
    while (player.lifetime.kills < 1 && ms < 30000) {
      tick(player, 100, rng);
      ms += 100;
    }
    assert.ok(player.lifetime.kills >= 1, `${classId} should land a kill, hp ${player.hp}`);
    assert.ok(player.hp > 0, `${classId} should still be standing`);
    assert.ok(player.xp > 0, `${classId} should earn xp`);
    assert.ok(player.gold > 15, `${classId} should earn gleams`);
    assert.ok(ms < 15000, `${classId} kill took ${ms}ms`);
  }
});

test("higher groves stay locked until the level says so", () => {
  const player = hero("warrior");
  const blocked = travel(player, "orchard");
  assert.equal(blocked.ok, false);
  player.level = 8;
  assert.equal(travel(player, "orchard").ok, true);
  assert.equal(player.zoneId, "orchard");
});

test("stat points, skills, gear, and selling change the hero", () => {
  const player = hero("warrior");
  player.stats.points = 5;
  const before = player.stats.str;
  assert.equal(allocate(player, "str", 5).ok, true);
  assert.equal(player.stats.str, before + 5);
  assert.equal(player.stats.points, 0);
  assert.equal(allocate(player, "str", 1).ok, false);

  assert.equal(upgradeSkill(player, "cleave").ok, true);
  assert.equal(player.skills.cleave, 1);
  assert.equal(player.skillPoints, 0);
  assert.equal(upgradeSkill(player, "cleave").ok, false);

  const bare = derive(player).atk;
  player.gold = 500;
  assert.equal(buy(player, "training-blade").ok, true);
  const item = player.inventory[0];
  assert.equal(equip(player, item.uid).ok, true);
  assert.ok(derive(player).atk > bare);
  assert.equal(sell(player, item.uid).ok, false);
  assert.equal(player.gold < 500, true);

  const goldBefore = player.gold;
  assert.equal(retrain(player).ok, true);
  assert.equal(player.stats.str, CLASSES.warrior.base.str);
  assert.equal(player.stats.points, 0);
  assert.ok(player.gold < goldBefore);

  const view = JSON.stringify(viewPlayer(player));
  assert.equal(view.includes("pinHash"), false);
  assert.equal(view.includes("pinSalt"), false);
});

test("offline progress is capped, repeatable, and worth coming back for", () => {
  const run = (awayMs, seed) => {
    const player = hero("mage", "Wisp");
    const now = 1_700_000_000_000;
    player.lastSimAt = now - awayMs;
    const summary = applyOffline(player, now, mulberry32(seed));
    return { player, summary };
  };
  const hour = run(60 * 60 * 1000, 4);
  assert.ok(hour.summary);
  assert.ok(hour.summary.kills > 20);
  assert.ok(hour.summary.xp > 200);
  assert.ok(hour.summary.gold > 50);
  assert.equal(hour.summary.capped, false);
  assert.ok(hour.player.level > hour.summary.startLevel || hour.player.xp > 0);

  const again = run(60 * 60 * 1000, 4);
  assert.equal(again.summary.xp, hour.summary.xp);
  assert.equal(again.summary.gold, hour.summary.gold);
  assert.equal(again.summary.kills, hour.summary.kills);
  assert.equal(again.player.level, hour.player.level);
  assert.deepEqual(
    again.player.inventory.map((item) => item.templateId),
    hour.player.inventory.map((item) => item.templateId),
  );

  const cap = run(12 * 60 * 60 * 1000, 9);
  const over = run(1000 * 60 * 60 * 1000, 9);
  assert.equal(cap.summary.capped, false);
  assert.equal(over.summary.capped, true);
  assert.equal(over.summary.ms, cap.summary.ms);
  assert.equal(over.summary.xp, cap.summary.xp);
  assert.equal(over.player.level, cap.player.level);
});

test("old flourishes migrate into three slots and only class skills stay", () => {
  const player = hero("mage", "Wisp");
  player.loadout = null;
  player.effectId = "meteor";
  migrateLoadout(player);
  assert.deepEqual(player.loadout, ["meteor", "spirits", "frost"]);
  assert.equal(player.effectId, "meteor");

  assert.equal(toggleLoadout(player, "crescent").ok, false);
  assert.equal(toggleLoadout(player, "meteor").ok, true);
  assert.deepEqual(player.loadout, [null, "spirits", "frost"]);
  assert.equal(toggleLoadout(player, "meteor").ok, true);
  assert.deepEqual(player.loadout, ["meteor", "spirits", "frost"]);
  assert.equal(toggleLoadout(player, "vortex").ok, true);
  assert.deepEqual(player.loadout, ["meteor", "spirits", "vortex"]);
  assert.equal(player.loadout.length, 3);

  player.loadout = ["meteor", "meteor", "bloom", "nope", "spirits"];
  migrateLoadout(player);
  assert.deepEqual(player.loadout, ["meteor", "bloom", "spirits"]);
});

test("the skill flourish is saved on the pose and does not change the path", () => {
  const player = hero("mage", "Wisp");
  const before = derive(player).matk;
  assert.equal(chooseEffect(player, "meteor").ok, true);
  assert.equal(chooseEffect(player, "crescent").ok, false);
  assert.equal(player.effectId, "meteor");
  markSwing(player, "Arc Burst");
  assert.equal(player.pose.kind, "skill");
  assert.equal(player.pose.skillId, "meteor");
  assert.equal(player.pose.skillName, "Acorn Meteor");
  assert.equal(derive(player).matk, before);
  assert.equal(viewPlayer(player).effectId, "meteor");
});
