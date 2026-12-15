import assert from "node:assert/strict";
import test from "node:test";
import { choosePath, createPlayer, upgradeSkill } from "./sim.js";
import { attackTargets, resetWorlds, stepZones, testingSetMobs } from "./world.js";

// Hero at x=100, y=400 (centre 113, 420), facing right unless said otherwise.
const body = (facing = 1) => ({ x: 100, y: 400, w: 26, h: 40, facing });

function mob(name, cx, cy = 420, extra = {}) {
  return {
    id: name, name, kind: "puffhopper", role: "walk", elite: false, hp: 1e9, maxHp: 1e9, atk: 0, def: 0, xp: 1, gold: 1,
    interval: 99999, alive: true, respawn: 0, homeX: cx - 16, homeFeet: cy + 17, cool: 99999, hop: 99999,
    x: cx - 16, y: cy - 17, w: 32, h: 34, vx: 0, vy: 0, facing: -1, onGround: true, onLadder: false, dropUntil: 0, phase: 0, ...extra,
  };
}
const names = (list) => list.map((m) => m.name).sort();

function hero(cls, { god = false, loadout = null } = {}) {
  resetWorlds();
  const p = createPlayer("hb" + Math.floor(Math.random() * 1e6));
  choosePath(p, cls);
  const active = { warrior: "cleave", mage: "arc", archer: "volley", thief: "stab" }[cls];
  upgradeSkill(p, active);
  if (god) p.equipment.weapon = { ...p.equipment.weapon, tier: "god", classId: cls };
  if (loadout) p.loadout = loadout;
  p.autoHunt = false;
  p.input = {};
  return p;
}

test("the Mage's God Staff beam damages every enemy it passes through, once each, both ways", () => {
  for (const facing of [1, -1]) {
    const line = [80, 200, 400, 700, 1000, 1200].map((d, i) => mob("m" + i, 113 + facing * d));
    const past = mob("past", 113 + facing * 1320);
    const behindFar = mob("behindFar", 113 - facing * 260);
    const hit = names(attackTargets(body(facing), "mage", [...line, past, behindFar], false, { god: true }));
    assert.deepEqual(hit, ["m0", "m1", "m2", "m3", "m4", "m5"], "facing " + facing + ": " + hit.join(","));
    // Without the god staff the basic blast stays short.
    const plain = names(attackTargets(body(facing), "mage", line, false));
    assert.ok(!plain.includes("m2"), "plain mage blast should not reach 400px");
  }
});

test("the Mage's God Staff beam hits each enemy in the line once per shot in a real swing", () => {
  const p = hero("mage", { god: true });
  p.cool = { swing: 0, skill: 99999 };
  Object.assign(p.body, { x: 300, y: 446, facing: 1, onGround: true });
  const line = [420, 560, 720, 900].map((cx, i) => mob("L" + i, cx, 469));
  testingSetMobs("clover", line);
  const hits = {};
  p.input = { attack: true };
  stepZones(new Map([["clover", [p]]]), 32, (who, ev) => {
    if (who === p && ev.type === "hit" && ev.who === "foe") hits[ev.name] = (hits[ev.name] || 0) + 1;
  });
  for (const m of line) assert.equal(hits[m.name], 1, m.name + " hit " + (hits[m.name] || 0) + " times");
});

test("other classes' god-weapon basic attacks also reach everything their effect passes through", () => {
  const far = [150, 300, 400].map((d, i) => mob("f" + i, 113 + d));
  assert.deepEqual(names(attackTargets(body(), "archer", far, false, { god: true })), ["f0", "f1", "f2"]);
  assert.deepEqual(names(attackTargets(body(), "thief", [...far, mob("f3", 113 + 540)], false, { god: true })), ["f0", "f1", "f2", "f3"]);
  // God Scythe circle reaches behind the warrior too.
  assert.deepEqual(names(attackTargets(body(), "warrior", [mob("back", 113 - 150), mob("front", 113 + 200)], false, { god: true })), ["back", "front"]);
  // ...and not past the drawn effect.
  assert.deepEqual(names(attackTargets(body(), "archer", [mob("tooFar", 113 + 520)], false, { god: true })), []);
});

test("every skill's hit box covers what its effect draws, in front and behind, facing both ways", () => {
  // [class, skill, points (dx, dy) that are inside the drawn effect]
  const cases = [
    ["warrior", "crescent", [[120, 0], [-60, 0], [40, -100], [60, 80]]],
    ["warrior", "whirlwind", [[135, 0], [-130, 0], [0, -100], [60, 45]]],
    ["warrior", "quake", [[150, 0], [-115, 20], [20, -170]]],
    ["warrior", "uppercut", [[100, 0], [-50, 0], [20, -250]]],
    ["warrior", "aegis", [[145, 0], [-40, 0], [80, 90]]],
    ["mage", "bloom", [[138, 0], [-105, 20], [0, -230]]],
    ["mage", "meteor", [[150, 0], [-108, 20], [-60, -240]]],
    ["mage", "spirits", [[138, 0], [-88, 0], [0, -130]]],
    ["mage", "frost", [[150, 0], [-80, 0], [60, 75]]],
    ["mage", "vortex", [[142, 0], [-112, 0], [20, 90]]],
    ["archer", "gale", [[150, 0], [-40, 0], [0, -120]]],
    ["archer", "rain", [[150, 0], [60, -300]]],
    ["archer", "pierce", [[150, 0], [100, -90]]],
    ["archer", "ricochet", [[150, 0], [80, -80]]],
    ["archer", "thornvines", [[150, 0], [-45, 0], [60, -130]]],
    ["thief", "flurry", [[115, 0], [-40, 0], [40, -110]]],
    ["thief", "shadowstep", [[100, 0], [-105, 0], [60, 60]]],
    ["thief", "kunai", [[138, 0], [80, -90]]],
    ["thief", "smokebomb", [[138, 0], [-55, 0], [20, -95]]],
    ["thief", "chaindash", [[138, 0], [-88, 0], [60, 75]]],
  ];
  for (const [cls, skill, pts] of cases) {
    for (const facing of [1, -1]) {
      const mobs = pts.map(([dx, dy], i) => mob(skill + i, 113 + facing * dx, 420 + dy));
      const hit = names(attackTargets(body(facing), cls, mobs, true, { skillId: skill }));
      assert.equal(hit.length, pts.length, cls + " " + skill + " facing " + facing + " hit " + hit.join(","));
    }
  }
});

test("skills still miss enemies well outside what they draw", () => {
  assert.deepEqual(names(attackTargets(body(), "thief", [mob("far", 113 + 260)], true, { skillId: "kunai" })), []);
  assert.deepEqual(names(attackTargets(body(), "mage", [mob("far", 113 - 260)], true, { skillId: "bloom" })), []);
  assert.deepEqual(names(attackTargets(body(), "warrior", [mob("high", 113, 420 - 380)], true, { skillId: "uppercut" })), []);
});

test("a skill swing in the world uses the box of the skill effect that is drawn", () => {
  const p = hero("thief", { loadout: ["shadowstep", null, null] });
  p.cool = { swing: 99999, skill: 0, slots: {} };
  Object.assign(p.body, { x: 400, y: 446, facing: 1, onGround: true });
  const back = mob("Back", 413 - 95, 463);
  testingSetMobs("clover", [back]);
  const hits = [];
  p.input = { skillSlot: 0 };
  stepZones(new Map([["clover", [p]]]), 32, (who, ev) => { if (who === p && ev.type === "hit" && ev.who === "foe") hits.push(ev.name); });
  assert.equal(p.pose.skillId, "shadowstep");
  assert.deepEqual(hits, ["Back"], "Shadow Step is drawn behind the thief too");
});
