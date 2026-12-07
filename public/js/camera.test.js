import assert from "node:assert/strict";
import test from "node:test";
import { followCamera } from "./render.js";

const map = { w: 2400, h: 560 };
const view = { w: 390, h: 480 };

test("facing flips and small hops do not shake the camera", () => {
  const cam = {};
  const right = followCamera(cam, { x: 400, y: 200, facing: 1 }, map, view, "clover", 16);
  const left = followCamera(cam, { x: 400, y: 200, facing: -1 }, map, view, "clover", 16);
  assert.equal(left.x, right.x);
  assert.equal(left.y, right.y);
  const hop = followCamera(cam, { x: 408, y: 150, facing: -1 }, map, view, "clover", 16);
  assert.equal(hop.x, right.x);
  assert.equal(hop.y, right.y);
});

test("a long walk eases the camera without oscillating, and stays inside the map", () => {
  const cam = {};
  const start = followCamera(cam, { x: 80, y: 420, facing: 1 }, map, view, "clover", 16);
  let prev = start.x;
  let last = start;
  for (let i = 0; i < 50; i += 1) {
    last = followCamera(cam, { x: 900, y: 300, facing: i % 2 ? -1 : 1 }, map, view, "clover", 16);
    assert.ok(last.x >= prev);
    prev = last.x;
    assert.equal(last.x, Math.round(last.x));
    assert.equal(last.y, Math.round(last.y));
    assert.ok(last.x >= 0 && last.x <= map.w - view.w);
    assert.ok(last.y >= 0 && last.y <= map.h - view.h);
  }
  assert.ok(last.x > start.x);
});

test("changing groves snaps the camera instead of sliding across the old map", () => {
  const cam = {};
  followCamera(cam, { x: 1800, y: 400, facing: 1 }, map, view, "clover", 16);
  const next = followCamera(cam, { x: 40, y: 400, facing: 1 }, map, view, "orchard", 16);
  assert.ok(next.x < 200);
});
