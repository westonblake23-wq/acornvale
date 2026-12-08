import assert from "node:assert/strict";
import test from "node:test";
import { drawChibiLook } from "./look.js";
import { CLASSES, DURATIONS, SKILLS, drawHeroAnim } from "./hero-anim.js";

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
