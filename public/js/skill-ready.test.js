import assert from "node:assert/strict";
import test from "node:test";
import { skillReadyEvent } from "./skill-ready.js";

test("a skill ready event fires only on the false to true transition", () => {
  const button = { id: "btn-skill-1" };
  assert.equal(skillReadyEvent(null, true, 1, "whirlwind", button), null);
  assert.equal(skillReadyEvent(null, false, 1, "whirlwind", button), null);
  assert.equal(skillReadyEvent(false, false, 1, "whirlwind", button), null);
  assert.equal(skillReadyEvent(true, true, 1, "whirlwind", button), null);
  assert.equal(skillReadyEvent(true, false, 1, "whirlwind", button), null);
  assert.equal(skillReadyEvent(false, true, 1, "", button), null);

  const event = skillReadyEvent(false, true, 1, "whirlwind", button);
  assert.equal(event.type, "acorn:skill-ready");
  assert.deepEqual(event.detail, { slot: 1, skillId: "whirlwind", button });
});
