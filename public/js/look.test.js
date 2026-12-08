import assert from "node:assert/strict";
import test from "node:test";
import * as HeroAnim from "./hero-anim.js";
import { BODY_METRICS, DEFAULT_LOOK, outfitsFor, sanitizeLook, weaponMetrics } from "./look.js";

test("sanitizeLook validates v2 bodies and outfits and keeps v1 saves", () => {
  const clean = sanitizeLook({
    body: "male",
    skin: "#3f2619",
    hair: "nope",
    hairStyle: "buns",
    eyes: "#4a7bd0",
    outfit: "vest",
    outfitColor: "#27ae60",
    extra: "drop me",
  });
  assert.equal(clean.body, "male");
  assert.equal(clean.skin, "#3f2619");
  assert.equal(clean.hair, DEFAULT_LOOK.hair);
  assert.equal(clean.hairStyle, "buns");
  assert.equal(clean.outfit, "vest");
  assert.equal(clean.outfitColor, "#27ae60");
  assert.equal(clean.extra, undefined);

  assert.equal(sanitizeLook(null).body, "male");
  assert.equal(sanitizeLook(null).outfit, "tunic");
  assert.equal(sanitizeLook({ body: "nope" }).body, "male");

  const v1Tunic = sanitizeLook({ skin: "#ffe0c4", hair: "#5a3a22", hairStyle: "short", eyes: "#2b1d16", outfit: "tunic", outfitColor: "#2980b9" });
  assert.equal(v1Tunic.body, "male");
  assert.equal(v1Tunic.outfit, "tunic");
  assert.equal(v1Tunic.skin, "#ffe0c4");

  const v1Robe = sanitizeLook({ outfit: "robe", skin: "#e0a878", hairStyle: "long" });
  assert.equal(v1Robe.body, "female");
  assert.equal(v1Robe.outfit, "robe");
  assert.equal(v1Robe.skin, "#e0a878");

  assert.equal(sanitizeLook({ body: "male", outfit: "dress" }).outfit, "tunic");
  assert.equal(sanitizeLook({ body: "male", outfit: "blouse" }).outfit, "tunic");
  assert.equal(sanitizeLook({ body: "female", outfit: "tunic" }).outfit, "dress");
  assert.equal(sanitizeLook({ body: "female", outfit: "cloak" }).outfit, "dress");
  assert.equal(sanitizeLook({ body: "female", outfit: "blouse" }).outfit, "blouse");
  assert.equal(sanitizeLook({ hairStyle: "short" }).eyeStyle, "round");
  assert.equal(sanitizeLook({ eyeStyle: "fierce" }).eyeStyle, "fierce");
  assert.equal(sanitizeLook({ eyeStyle: "nope" }).eyeStyle, "round");
  assert.equal(sanitizeLook({ hairStyle: "topknot" }).hairStyle, "topknot");
  assert.equal(sanitizeLook({ hair: "#B79BE0" }).hair, "#b79be0");
  assert.equal(sanitizeLook({ eyes: "#E86FA0" }).eyes, "#e86fa0");
  assert.equal(sanitizeLook({ outfitColor: "#112233" }).outfitColor, "#112233");
  assert.equal(sanitizeLook({ hair: "auburn" }).hair, DEFAULT_LOOK.hair);
  assert.equal(sanitizeLook({ skin: "#112233" }).skin, DEFAULT_LOOK.skin);
  assert.deepEqual(outfitsFor("male"), ["tunic", "vest", "cloak"]);
  assert.deepEqual(outfitsFor("female"), ["dress", "robe", "blouse"]);
  assert.deepEqual(outfitsFor("nope"), ["tunic", "vest", "cloak"]);
});

test("hero animations use the look module body metrics", () => {
  assert.equal(globalThis.AcornLook.BODY_METRICS, BODY_METRICS);
  const metrics = HeroAnim.resolveBodyMetrics({ drawBody() {} });
  assert.equal(metrics.twist, true);
  assert.equal(metrics.upperBob, true);
  assert.equal(metrics.tip.Thief, 12);
  assert.equal(metrics.lie, 11);
});

test("god weapon metrics match each class and leave the body anchors alone", () => {
  const cases = [
    [{ id: "GOD-STAFF", tier: "god", element: "shadow" }, "Mage", { kind: "staff", tipLen: 44, glow: "#c01030", orb: [0, 44] }],
    [{ id: "heavenly-bow" }, "Archer", { kind: "bow", tipLen: 0, glow: "#ffe9a8" }],
    [{ id: "god-daggers", element: "fire" }, "Thief", { kind: "daggers", tipLen: 14.5, glow: "#e0153a" }],
    [{ id: "god-scythe" }, "Warrior", { kind: "scythe", tipLen: 31, glow: "#c01030", blade: [-11, 28], reach: 34 }],
  ];
  for (const [weapon, cls, expect] of cases) {
    const metrics = weaponMetrics(weapon, cls);
    assert.equal(metrics.kind, expect.kind);
    assert.equal(metrics.tipLen, expect.tipLen);
    assert.deepEqual(metrics.tip, [0, expect.tipLen]);
    assert.equal(metrics.glow, expect.glow);
    assert.equal(metrics.element, "none");
    assert.equal(metrics.known, true);
    if (expect.orb) assert.deepEqual(metrics.orb, expect.orb);
    if (expect.blade) assert.deepEqual(metrics.blade, expect.blade);
    if (expect.reach) assert.equal(metrics.reach, expect.reach);
  }
  assert.equal(weaponMetrics({ id: "god-scythe" }, "Thief").kind, "daggers");
  const bare = weaponMetrics(undefined, "Warrior");
  assert.equal(bare.known, false);
  assert.equal(bare.glow, null);
  assert.equal(bare.tipLen, 24);
  assert.equal(bare.kind, undefined);

  const mage = HeroAnim.resolveBodyMetrics({
    class: "Mage",
    drawBody() {},
    weapon: { id: "god-staff", tier: "god", element: "shadow" },
  });
  assert.equal(mage.tip.Mage, 44);
  assert.equal(typeof mage.orb, "number");
  assert.equal(HeroAnim.resolveBodyMetrics({ class: "Mage", drawBody() {} }).tip.Mage, 22);
});
