import assert from "node:assert/strict";
import test from "node:test";
import { FURNITURE, FURNITURE_BY_ID } from "./content.js";
import {
  addGuest,
  blankHouse,
  buyFurniture,
  depositItem,
  enterHouse,
  moveFurniture,
  pickupFurniture,
  placeFurniture,
  removeGuest,
  withdrawItem,
} from "./house.js";
import { furnitureSpot } from "../public/js/house-place.js";
import { HOUSE_LAYOUT } from "./maps.js";
import { choosePath, createPlayer, makeItem, travel } from "./sim.js";
import { ITEM_BY_ID } from "./content.js";

function hero(name) {
  const player = createPlayer(name);
  assert.equal(choosePath(player, "warrior").ok, true);
  return player;
}

function button(player) {
  const made = makeItem(ITEM_BY_ID.get("lucky-button"), "common", () => 0.2);
  made.uid = `${player.nameKey}-btn-${player.inventory.length}`;
  player.inventory.push(made);
  return made;
}

test("a house stays closed unless you own it or you are a guest", () => {
  const owner = hero("Lakai");
  const guest = hero("Pip");
  const stranger = hero("Moth");
  const house = blankHouse();
  assert.equal(enterHouse(stranger, owner.nameKey, { isOwner: false, isGuest: false }).ok, false);
  assert.equal(stranger.zoneId, "clover");
  assert.equal(addGuest(house, guest).ok, true);
  assert.equal(addGuest(house, guest).ok, false);
  assert.equal(enterHouse(guest, owner.nameKey, { isOwner: false, isGuest: true }).ok, true);
  assert.equal(guest.zoneId, "house");
  assert.equal(guest.houseOwner, "lakai");
  assert.equal(enterHouse(owner, owner.nameKey, { isOwner: true, isGuest: false }).ok, true);
  assert.equal(owner.houseOwner, "lakai");
  assert.equal(removeGuest(house, "pip").ok, true);
  assert.equal(travel(owner, "house").ok, false);
  assert.equal(travel(owner, "clover").ok, true);
  assert.equal(owner.houseOwner, null);
});

test("chest moves are owner-only and cannot duplicate a stack", () => {
  const owner = hero("Lakai");
  enterHouse(owner, owner.nameKey, { isOwner: true });
  const house = blankHouse();
  const first = button(owner);
  const second = button(owner);
  assert.equal(depositItem(owner, house, first.uid).ok, true);
  assert.equal(depositItem(owner, house, second.uid).ok, true);
  assert.equal(owner.inventory.length, 0);
  assert.equal(house.storage.length, 1);
  assert.equal(house.storage[0].qty, 2);
  const guest = hero("Pip");
  enterHouse(guest, owner.nameKey, { isOwner: false, isGuest: true });
  assert.equal(withdrawItem(guest, house, 0, 1).ok, false);
  assert.equal(house.storage[0].qty, 2);
  owner.inventory = Array.from({ length: 24 }, (_, index) => ({ uid: `full-${index}`, templateId: "x", name: "x", slot: "charm" }));
  assert.equal(withdrawItem(owner, house, 0, 1).ok, false);
  assert.equal(house.storage[0].qty, 2);
  owner.inventory = [];
  assert.equal(withdrawItem(owner, house, 0, 2).ok, true);
  assert.equal(house.storage.length, 0);
  assert.equal(owner.inventory.length, 2);
  assert.equal(owner.inventory[0].templateId, "lucky-button");
  const filler = [];
  for (let i = 0; i < HOUSE_LAYOUT.storageSlots; i += 1) {
    const item = makeItem(ITEM_BY_ID.get("clover-cap"), i % 2 ? "fine" : "common", () => 0.1 + i / 1000);
    item.uid = `cap-${i}`;
    item.templateId = `cap-${i}`;
    owner.inventory = [item];
    filler.push(depositItem(owner, house, item.uid).ok);
  }
  assert.equal(filler.every(Boolean), true);
  const extra = button(owner);
  assert.equal(depositItem(owner, house, extra.uid).ok, false);
  assert.equal(owner.inventory.some((item) => item.uid === extra.uid), true);
  assert.equal(house.storage.length, HOUSE_LAYOUT.storageSlots);
});

test("furniture is bought into a bag, then placed without overlaps", () => {
  const owner = hero("Lakai");
  enterHouse(owner, owner.nameKey, { isOwner: true });
  const house = blankHouse();
  owner.gold = 500;
  const rug = FURNITURE_BY_ID.get("tatami-rug");
  assert.equal(buyFurniture(owner, house, "tatami-rug").ok, true);
  assert.equal(owner.gold, 500 - rug.price);
  assert.equal(house.bag["tatami-rug"], 1);
  const placed = placeFurniture(owner, house, "tatami-rug", 400, 360, false);
  assert.equal(placed.ok, true);
  assert.equal(house.bag["tatami-rug"], undefined);
  assert.equal(house.placed.length, 1);
  assert.equal(buyFurniture(owner, house, "tatami-rug").ok, true);
  assert.equal(placeFurniture(owner, house, "tatami-rug", placed.placed.x, placed.placed.y, false).ok, false);
  assert.equal(house.bag["tatami-rug"], 1);
  const guest = hero("Pip");
  enterHouse(guest, owner.nameKey, { isOwner: false, isGuest: true });
  assert.equal(placeFurniture(guest, house, "tatami-rug", 400, 360, false).ok, false);
  assert.equal(moveFurniture(owner, house, house.placed[0].pieceId, 480, 360, true).ok, true);
  assert.equal(house.placed[0].flip, true);
  assert.equal(pickupFurniture(owner, house, house.placed[0].pieceId).ok, true);
  assert.equal(house.placed.length, 0);
  assert.equal(house.bag["tatami-rug"], 2);
  assert.equal(FURNITURE.length >= 12, true);
});

test("owned count drops only for a valid place and comes back on pickup", () => {
  const owner = hero("Lakai");
  enterHouse(owner, owner.nameKey, { isOwner: true });
  const house = blankHouse();
  owner.gold = 500;
  assert.equal(buyFurniture(owner, house, "pine-plant").ok, true);
  assert.equal(buyFurniture(owner, house, "pine-plant").ok, true);
  assert.equal(house.bag["pine-plant"], 2);
  const spec = FURNITURE_BY_ID.get("pine-plant");
  const badSpot = furnitureSpot(spec, 0, 0, house.placed, HOUSE_LAYOUT, { specFor: (id) => FURNITURE_BY_ID.get(id) });
  assert.equal(badSpot.ok, false);
  assert.equal(placeFurniture(owner, house, "pine-plant", 0, 0, false).ok, false);
  assert.equal(house.bag["pine-plant"], 2);
  assert.equal(house.placed.length, 0);
  const guest = hero("Pip");
  enterHouse(guest, owner.nameKey, { isOwner: false, isGuest: true });
  assert.equal(placeFurniture(guest, house, "pine-plant", 200, 360, false).ok, false);
  assert.equal(house.bag["pine-plant"], 2);
  const placed = placeFurniture(owner, house, "pine-plant", 200, 360, false);
  assert.equal(placed.ok, true);
  assert.equal(house.bag["pine-plant"], 1);
  assert.equal(placeFurniture(owner, house, "hearth", 280, 360, false).error, "You haven't bought that yet.");
  assert.equal(house.placed.length, 1);
  assert.equal(pickupFurniture(owner, house, house.placed[0].pieceId).ok, true);
  assert.equal(house.placed.length, 0);
  assert.equal(house.bag["pine-plant"], 2);
  const overlap = placeFurniture(owner, house, "pine-plant", placed.placed.x, placed.placed.y, false);
  assert.equal(overlap.ok, true);
  assert.equal(placeFurniture(owner, house, "pine-plant", placed.placed.x, placed.placed.y, false).ok, false);
  assert.equal(house.bag["pine-plant"], 1);
});
