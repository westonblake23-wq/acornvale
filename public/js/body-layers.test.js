import assert from "node:assert/strict";
import test from "node:test";
import { BODY_LAYERS, bodyPackUrl, handAnchorFor, layerChoice, drawWeaponLayer } from "./body-layers.js";

test("body layers are off, so the drawn body is always the class body", () => {
  assert.equal(BODY_LAYERS, false);
  for (const classId of ["warrior", "mage", "archer", "thief"]) {
    assert.deepEqual(layerChoice({ classId, bodyId: "thief" }), { bodyId: classId, weaponClassId: classId, layered: false });
  }
});

test("with body layers on, the body comes from bodyId and the weapon from classId", () => {
  assert.deepEqual(layerChoice({ classId: "archer", bodyId: "thief" }, true), { bodyId: "thief", weaponClassId: "archer", layered: true });
  assert.deepEqual(layerChoice({ classId: "archer" }, true), { bodyId: "archer", weaponClassId: "archer", layered: true });
  assert.deepEqual(layerChoice({ classId: "mage", bodyId: "nope" }, true), { bodyId: "mage", weaponClassId: "mage", layered: true });
});

test("hand anchor format and weapon layer stub", () => {
  const manifest = {
    hands: {
      idle_1: { front: { x: 300, y: 330, angle: 0.4 } },
      walk_s2: { front: { x: 1, y: 2, behind: true }, back: { x: 3, y: 4 } },
    },
    animations: { idle: { frames: [{ key: "idle_1" }] } },
  };
  assert.deepEqual(handAnchorFor(manifest, "idle_1", "idle"), { front: { x: 300, y: 330, angle: 0.4, behind: false }, back: null });
  assert.equal(handAnchorFor(manifest, "walk_s2").front.behind, true);
  assert.equal(handAnchorFor(manifest, "walk_s2").back.x, 3);
  assert.equal(handAnchorFor(manifest, "missing", "idle").front.x, 300);
  assert.equal(handAnchorFor({}, "idle_1"), null);
  assert.equal(handAnchorFor(manifest, "missing", "walk"), null);
  assert.equal(bodyPackUrl("thief"), "/heroes/bodies/thief");
  assert.equal(drawWeaponLayer(null, { weaponClassId: "archer", anchor: { front: { x: 1, y: 2 } } }), false);
});
