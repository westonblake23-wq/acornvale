import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_LOOK, LOOK_OPTIONS, choicesFor, sanitizeLook } from "./look.js";

test("sanitizeLook keeps allowed values and defaults a missing body to male", () => {
  const clean = sanitizeLook({
    skin: "#ffe0c4",
    hair: "nope",
    hairStyle: "buns",
    eyes: "#4a7bd0",
    outfit: "robe",
    outfitColor: "#27ae60",
    extra: "drop me",
  });
  assert.equal(clean.body, "male");
  assert.equal(clean.skin, "#ffe0c4");
  assert.equal(clean.hair, DEFAULT_LOOK.hair);
  assert.equal(clean.hairStyle, "buns");
  assert.equal(clean.eyes, "#4a7bd0");
  assert.equal(clean.outfit, "robe");
  assert.equal(clean.outfitColor, "#27ae60");
  assert.equal(clean.extra, undefined);

  assert.equal(sanitizeLook(null).body, "male");
  assert.equal(sanitizeLook(undefined).skin, DEFAULT_LOOK.skin);
  assert.equal(sanitizeLook({ body: "nope" }).body, "male");
  assert.equal(sanitizeLook({ body: "female", outfit: "cloak" }).body, "female");
  assert.equal(sanitizeLook({ body: "female", outfit: "cloak" }).outfit, "cloak");
  assert.equal(sanitizeLook({ body: "female", outfit: "not-an-outfit" }).outfit, DEFAULT_LOOK.outfit);

  const femaleChoices = choicesFor("outfit", { body: "female" });
  assert.ok(Array.isArray(femaleChoices));
  assert.ok(femaleChoices.includes("cloak"));
  assert.deepEqual(femaleChoices, LOOK_OPTIONS.outfit.female);
  assert.ok(choicesFor("skin", { body: "female" }).includes("#5e3a26"));
});
