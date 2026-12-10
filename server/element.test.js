import assert from "node:assert/strict";
import test from "node:test";
import { ELEMENTS } from "../public/js/element-fx.js";
import { choosePath, createPlayer, heldWeapon, makeItem, setWeaponElement, viewCombatant } from "./sim.js";
import { ITEM_BY_ID } from "./content.js";

function armed(name) {
  const player = createPlayer(name);
  assert.equal(choosePath(player, "warrior").ok, true);
  assert.equal("weaponElement" in player.equipment.weapon, false);
  return player;
}

test("a slotted element is optional, free, and only one of the eight ids", () => {
  const player = armed("Ash");
  const before = player.gold;
  const flameCost = ELEMENTS.find((row) => row.id === "flame").cost;
  const set = setWeaponElement(player, "flame");
  assert.equal(set.ok, true);
  assert.equal(set.cost, flameCost);
  assert.equal(player.equipment.weapon.weaponElement, "flame");
  assert.equal(player.gold, before - flameCost);
  assert.equal(heldWeapon(player).weaponElement, "flame");
  assert.equal(viewCombatant(player).weapon.weaponElement, "flame");
  assert.equal(JSON.parse(JSON.stringify(player.equipment.weapon)).weaponElement, "flame");

  const cleared = setWeaponElement(player, "none");
  assert.equal(cleared.ok, false);
  player.equipment.weapon.weaponElement = "flame";
  const later = Date.now() + 1000;
  const realNow = Date.now;
  Date.now = () => later;
  try {
    assert.equal(setWeaponElement(player, "none").ok, true);
  } finally {
    Date.now = realNow;
  }
  assert.equal("weaponElement" in player.equipment.weapon, false);
  assert.equal(heldWeapon(player).weaponElement, undefined);

  const stranger = armed("Briar");
  assert.equal(setWeaponElement(stranger, "flower").ok, true);
  assert.equal("weaponElement" in stranger.equipment.weapon, false);
  assert.equal(setWeaponElement(stranger, "fire").ok, false);
  assert.equal(setWeaponElement(stranger, "nope").ok, false);
  assert.equal("weaponElement" in stranger.equipment.weapon, false);

  const bare = createPlayer("Bare");
  choosePath(bare, "warrior");
  bare.equipment.weapon = null;
  assert.equal(setWeaponElement(bare, "thunder").ok, false);
  bare.equipment.weapon = makeItem(ITEM_BY_ID.get("petal-wand"), "common", Math.random, "starter");
  assert.equal(setWeaponElement(bare, "thunder").ok, false);
  assert.equal(bare.equipment.weapon.weaponElement, undefined);
});

test("element picks are lightly rate limited and do not rewrite an old save", () => {
  const player = armed("Cedar");
  assert.equal(setWeaponElement(player, "thunder").ok, true);
  const rushed = setWeaponElement(player, "shadow");
  assert.equal(rushed.ok, false);
  assert.equal(player.equipment.weapon.weaponElement, "thunder");
  const saved = JSON.parse(JSON.stringify(player));
  assert.equal(saved.equipment.weapon.weaponElement, "thunder");
  delete saved.equipment.weapon.weaponElement;
  assert.equal(heldWeapon(saved).element, "none");
  assert.equal(heldWeapon(saved).weaponElement, undefined);
});
