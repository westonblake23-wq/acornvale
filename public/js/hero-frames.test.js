import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { clipFor, colorsFor, currentClip, frameIndex, usesTraining } from "./hero-frames.js";
import { sanitizeLook } from "./look.js";

const CLASSES = ["warrior", "mage", "archer", "thief"];

test("each class manifest plays at 30 fps and names its clips", () => {
  for (const id of CLASSES) {
    const raw = fs.readFileSync(new URL(`../heroes/${id}/manifest.json`, import.meta.url), "utf8");
    const manifest = JSON.parse(raw);
    assert.equal(manifest.character, id);
    assert.equal(manifest.fps, 30);
    assert.deepEqual(manifest.foot_anchor, [256, 492]);
    assert.equal(manifest.scale, 0.5);
    for (const name of ["idle", "walk", "attack", "skill", "hurt", "death", "jump", "training/idle", "training/attack", "training/hurt"]) {
      const clip = manifest.animations[name];
      assert.ok(clip, `${id} ${name}`);
      assert.equal(clip.frames.length, clip.frame_count);
      assert.ok(clip.frames.every((frame) => manifest.keys[frame.key] && frame.affine.length === 6));
    }
    assert.match(manifest.weapon_variants.training.fallback, /walk \/ skill \/ death \/ jump/);
    for (const file of ["body.webp", "hair.webp", "mask.webp", "mask2.webp"]) {
      assert.ok(fs.existsSync(new URL(`../heroes/${id}/${file}`, import.meta.url)));
    }
  }
});

test("old saves keep their colors and hairstyle, and outfitColor tints primary", () => {
  const old = {
    body: "male",
    skin: "#f5c9a0",
    hair: "#c0392b",
    hairStyle: "spiky",
    eyes: "#4a7bd0",
    eyeStyle: "fierce",
    outfit: "tunic",
    outfitColor: "#c0392b",
    uniform: "gakuran",
  };
  const clean = sanitizeLook(old);
  assert.equal(clean.hairStyle, "spiky");
  assert.equal(clean.hair, "#c0392b");
  assert.equal(clean.skin, "#f5c9a0");
  assert.equal(clean.eyes, "#4a7bd0");
  assert.equal(clean.outfit, "tunic");
  assert.equal(clean.outfitColor, "#c0392b");
  assert.equal(clean.outfitPrimary, undefined);
  assert.equal(clean.extra, undefined);

  const defaults = { primary: [26, 18, 16], secondary: [26, 18, 16], accent: [197, 126, 48], hair: [121, 11, 5], skin: [251, 192, 127], eye: [100, 22, 10] };
  const colors = colorsFor(clean, defaults);
  assert.equal(colors.primary, "#c0392b");
  assert.equal(colors.hair, "#c0392b");
  assert.equal(colors.skin, "#f5c9a0");
  assert.equal(colors.eye, "#4a7bd0");
  assert.equal(colors.secondary, "#1a1210");
  assert.equal(colors.accent, "#c57e30");

  const chosen = sanitizeLook({ ...old, outfitPrimary: "#112233", outfitSecondary: "#ABCDEF", outfitAccent: "nope" });
  assert.equal(chosen.outfitPrimary, "#112233");
  assert.equal(chosen.outfitSecondary, "#abcdef");
  assert.equal(chosen.outfitAccent, undefined);
  assert.equal(chosen.hairStyle, "spiky");
  assert.equal(colorsFor(chosen, defaults).primary, "#112233");
  assert.equal(colorsFor(chosen, defaults).secondary, "#abcdef");
  assert.equal(colorsFor(chosen, defaults).accent, "#c57e30");
});

test("training frames are used until a god weapon is equipped", () => {
  assert.equal(usesTraining({ id: "training-blade", tier: "starter" }), true);
  assert.equal(usesTraining({ id: "briar-saber", tier: "mid" }), true);
  assert.equal(usesTraining({ id: "god-scythe", tier: "god" }), false);
  assert.equal(usesTraining({ id: "heavenly-bow" }), false);
  assert.equal(usesTraining(null), true);

  assert.equal(clipFor("idle", { training: true, speed: 0 }), "training/idle");
  assert.equal(clipFor("attack", { training: true }), "training/attack");
  assert.equal(clipFor("hit", { training: true }), "training/hurt");
  assert.equal(clipFor("walk", { training: true, speed: 80 }), "walk");
  assert.equal(clipFor("idle", { training: true, speed: 80 }), "walk");
  assert.equal(clipFor("skill", { training: true }), "skill");
  assert.equal(clipFor("down", { training: true }), "death");
  assert.equal(clipFor("idle", { training: true, air: true }), "jump");
  assert.equal(currentClip({ animations: { jump: {}, jump17: {}, walk: {}, walk_v15: {}, jump17_v17: {} } }, "jump"), "jump17");
  assert.equal(currentClip({ animations: { jump: {}, jump17: {}, walk: {}, walk_v15: {}, jump17_v17: {} } }, "walk_v15"), "walk");
  assert.equal(currentClip({ animations: { jump: {}, jump17: {}, walk: {}, walk_v15: {}, jump17_v17: {} } }, "jump17_v17"), "jump17");
  assert.equal(currentClip({ animations: { walk: {} } }, "walk"), "walk");
  assert.equal(clipFor("idle", { training: false }), "idle");
  assert.equal(clipFor("attack", { training: false }), "attack");
});

test("frame timing follows the manifest clock", () => {
  const loop = { loop: true, frame_ms: 100, frames: [0, 1, 2, 3] };
  assert.equal(frameIndex(loop, 0), 0);
  assert.equal(frameIndex(loop, 250), 2);
  assert.equal(frameIndex(loop, 400), 0);
  const once = { loop: false, frame_ms: 50, frames: [0, 1, 2] };
  assert.equal(frameIndex(once, 0), 0);
  assert.equal(frameIndex(once, 120), 2);
  assert.equal(frameIndex(once, 5000), 2);
});

test("only the mage walk drawings are mirrored so the mage faces the way it walks", async () => {
  const { artMirror } = await import("./hero-frames.js");
  for (const k of ["walk_s1", "walk_s2", "walk_s3", "walk_s4"]) assert.equal(artMirror("mage", k), -1, k);
  for (const k of ["idle_1", "idle_2", "attack_1", "skill_1", "jump_rise", "jump_apex", "jump_land", "training/idle_1", "walk_1"]) assert.equal(artMirror("mage", k), 1, k);
  for (const c of ["warrior", "archer", "thief"]) assert.equal(artMirror(c, "walk_s1"), 1, c);
});

test("only the warrior walk clip is drawn larger so the walking warrior matches his idle height", async () => {
  const { artScale } = await import("./hero-frames.js");
  for (const k of ["walk_s1", "walk_s2", "walk_s3", "walk_s4"]) assert.equal(artScale("warrior", "walk", k), 1.10, k);
  assert.equal(artScale("warrior", "jump17", "walk_s1"), 1, "jump frames that reuse walk_s1 keep their size");
  for (const k of ["idle_1", "attack_1", "walk_1"]) assert.equal(artScale("warrior", "walk", k), 1, k);
  assert.equal(artScale("warrior", "idle", "idle_1"), 1);
  for (const c of ["mage", "archer", "thief"]) assert.equal(artScale(c, "walk", "walk_s1"), 1, c);
});

test("the standing pose is nudged down 4 canvas px for every class, idle clips only", async () => {
  const { idleFootDrop, IDLE_FOOT_DROP } = await import("./hero-frames.js");
  // 4 canvas px on the 2x stage = 2 CSS px = 2 / (0.9 * 1.8) draw units.
  assert.ok(Math.abs(IDLE_FOOT_DROP * 0.9 * 1.8 - 2) < 1e-9);
  for (const clip of ["idle", "training/idle"]) assert.equal(idleFootDrop(clip), IDLE_FOOT_DROP, clip);
  for (const clip of ["walk", "attack", "skill", "hurt", "death", "jump17", "training/attack", "training/hurt", undefined]) {
    assert.equal(idleFootDrop(clip), 0, String(clip));
  }
});

test("the mirrored mage walk keeps its stride shift and nudges each drawing; jump frames that reuse walk_s1 are untouched", async () => {
  const { walkMirrorNudge, MAGE_WALK_NUDGE } = await import("./hero-frames.js");
  for (const clip of ["walk", "walk_v15"]) {
    for (const k of ["walk_s1", "walk_s2", "walk_s3", "walk_s4"]) {
      assert.equal(walkMirrorNudge("mage", clip, k), MAGE_WALK_NUDGE[k], `${clip}/${k}`);
      assert.ok(Number.isFinite(walkMirrorNudge("mage", clip, k)), `${clip}/${k}`);
    }
  }
  for (const clip of ["jump17", "jump17_v17", "idle", "attack", "training/attack", undefined]) {
    assert.equal(walkMirrorNudge("mage", clip, "walk_s1"), null, String(clip));
  }
  for (const c of ["warrior", "archer", "thief"]) assert.equal(walkMirrorNudge(c, "walk", "walk_s1"), null, c);
  assert.equal(walkMirrorNudge("mage", "walk", "idle_1"), null);
});
