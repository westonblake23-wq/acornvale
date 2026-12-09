import assert from "node:assert/strict";
import test from "node:test";
import { drawChibiLook, heroBody } from "./look.js";
import * as HeroAnim from "./hero-anim.js";
import { CLASS_SWAP_AT_MS, CLASSES, DURATIONS, SKILLS, drawHeroAnim, drawHeroFx, godAttackFitScale, playClassSwap, playLevelUp } from "./hero-anim.js";

function stubContext() {
  const grad = { addColorStop() {} };
  return new Proxy({}, {
    get(_target, prop) {
      if (prop === "createRadialGradient" || prop === "createLinearGradient") return () => grad;
      if (prop === "measureText") return () => ({ width: 48 });
      if (prop === "width" || prop === "height") return 32;
      if (typeof prop === "symbol") return undefined;
      return () => {};
    },
    set() {
      return true;
    },
  });
}

test("drawHeroAnim runs for every class, pose, and skill", () => {
  const ctx = stubContext();
  const look = { skin: "#f5c9a0", hair: "#5a3a22", hairStyle: "short", eyes: "#2b1d16", outfit: "tunic", outfitColor: "#2980b9", body: "male" };
  const poses = ["idle", "attack", "skill", "hit", "down"];
  assert.deepEqual(DURATIONS, { idle: 0, attack: 280, skill: 280, hit: 180, down: 800 });
  for (const cls of CLASSES) {
    const skills = SKILLS[cls];
    assert.equal(skills.length, 5, `${cls} should have 5 skill effects`);
    for (const pose of poses) {
      const ids = pose === "skill" ? skills.map((skill) => skill.id) : [skills[0].id];
      for (const skillId of ids) {
        for (const age of [0, 90, 200, 400]) {
          for (const effects of ["high", "low"]) {
            drawHeroAnim(ctx, {
              x: 40,
              feetY: 80,
              facing: age % 2 ? -1 : 1,
              class: cls,
              scale: 1,
              time: 1000,
              id: `${cls}-${skillId}`,
              skillId,
              skillName: skills.find((skill) => skill.id === skillId).name,
              effects,
              drawBody(c, x, y, bodyLook, scale, tSec) {
                drawChibiLook(c, x, y, bodyLook, scale, tSec);
              },
            }, pose, age, look);
          }
        }
      }
    }
  }
});

test("god weapons draw and a hero with no weapon still draws", () => {
  const ctx = stubContext();
  const look = { skin: "#f5c9a0", hair: "#5a3a22", hairStyle: "short", eyes: "#2b1d16", outfit: "tunic", outfitColor: "#2980b9", body: "male" };
  const gods = [
    ["Warrior", { id: "god-scythe", tier: "god", element: "none" }],
    ["Mage", { id: "god-staff", tier: "god", element: "shadow" }],
    ["Archer", { id: "heavenly-bow", tier: "god" }],
    ["Thief", { id: "god-daggers", tier: "god", element: "fire" }],
  ];
  for (const [cls, weapon] of gods) {
    for (const pose of ["idle", "attack", "skill"]) {
      const hero = { x: 40, feetY: 80, facing: 1, class: cls, scale: 1, time: 1000, id: cls, weapon, effects: "high" };
      hero.drawBody = heroBody(HeroAnim, cls, pose, 120, hero);
      drawHeroAnim(ctx, hero, pose, 120, look);
    }
  }
  const bare = { x: 40, feetY: 80, facing: 1, class: "Warrior", scale: 1, time: 1000, id: "bare", effects: "low" };
  bare.drawBody = heroBody(HeroAnim, "Warrior", "idle", 0, bare);
  drawHeroAnim(ctx, bare, "idle", 0, look);
});

test("god attacks keep the mage beam and archer volley off the forward edge only", () => {
  const phone = { viewportW: 390, viewportH: 480, heroScreenX: 390 * 0.46, heroScreenY: 480 * 0.58, scale: 1, facing: 1 };
  assert.equal(godAttackFitScale(3, "staff", phone), 3);
  const bowRight = godAttackFitScale(3, "bow", phone);
  assert.ok(bowRight > 2.9 && bowRight <= 3, `bow facing right ${bowRight}`);
  assert.equal(godAttackFitScale(3, "bow", { ...phone, facing: -1 }), 3);
  assert.ok(godAttackFitScale(3, "scythe", phone) < 2);
  assert.ok(godAttackFitScale(3, "daggers", phone) < 2);
  assert.equal(godAttackFitScale(3, "staff", {}), 3);
  drawHeroAnim(stubContext(), {
    x: 180,
    feetY: 278,
    facing: 1,
    class: "Mage",
    scale: 1,
    time: 1000,
    id: "mage-beam",
    weapon: { id: "god-staff", tier: "god", element: "none" },
    viewportW: 390,
    viewportH: 480,
    heroScreenX: 180,
    heroScreenY: 278,
    effects: "high",
  }, "attack", 140, { skin: "#f5c9a0", hair: "#5a3a22", hairStyle: "short", eyes: "#2b1d16", outfit: "tunic", outfitColor: "#2980b9", body: "male" }, {
    viewportW: 390,
    viewportH: 480,
    heroScreenX: 180,
    heroScreenY: 278,
  });
});

test("level-up and class-swap effects queue, draw, and expire", () => {
  const ctx = stubContext();
  const look = { skin: "#f5c9a0", hair: "#5a3a22", hairStyle: "short", eyes: "#2b1d16", outfit: "tunic", outfitColor: "#2980b9", body: "male" };
  const hero = { class: "Warrior", x: 40, feetY: 80, facing: 1, scale: 1, time: 1000, id: "ash", effects: "high" };
  assert.equal(playLevelUp(hero, { level: "Warrior 12", now: 1000 }), 1200);
  assert.equal(CLASS_SWAP_AT_MS, 700);
  assert.equal(playClassSwap(hero, "Warrior", "Mage", { now: 1000 }), 1400);
  assert.equal(hero._fx.length, 2);
  hero.drawBody = heroBody(HeroAnim, "Warrior", "idle", 0, hero);
  drawHeroAnim(ctx, hero, "idle", 0, look);
  assert.equal(drawHeroFx(ctx, hero, 1000, "front") > 0, true);
  hero.time = 1000 + 500;
  drawHeroAnim(ctx, hero, "idle", 0, look);
  hero.time = 4000;
  drawHeroAnim(ctx, hero, "idle", 0, look);
  assert.equal(hero._fx.length, 0);
  assert.equal(playLevelUp(null, { now: 1 }), 1200);
  assert.equal(playClassSwap(null, "nope", "also-nope"), 1400);
});
