import { randomBytes } from "node:crypto";
import { FURNITURE_BY_ID, MAX_INV, ZONE_BY_ID } from "./content.js";
import { furnitureSpot } from "../public/js/house-place.js";
import { HOUSE_LAYOUT } from "./maps.js";
import { ensureBody } from "./sim.js";

const fail = (error) => ({ ok: false, error });
const ok = (extra = {}) => ({ ok: true, ...extra });

export function blankHouse() {
  return { guests: [], storage: [], bag: {}, placed: [] };
}

function uid() {
  return randomBytes(6).toString("hex");
}

function signature(item) {
  return [
    item.templateId || "",
    item.rarity || "common",
    item.tier || "",
    item.element || "none",
    item.classId || "",
  ].join("\0");
}

function stackFrom(item) {
  const copy = { ...item, qty: 1 };
  delete copy.uid;
  delete copy.locked;
  return copy;
}

function itemFromStack(stack) {
  const copy = { ...stack };
  delete copy.qty;
  copy.uid = uid();
  return copy;
}

export function isOwnHouse(player) {
  return player?.zoneId === "house" && (player.houseOwner || player.nameKey) === player.nameKey;
}

export function enterHouse(player, ownerKey, { isOwner, isGuest } = {}) {
  if (!ownerKey) return fail("That house isn't on the lane.");
  if (!isOwner && !isGuest) return fail("That house is closed to you.");
  if (player.zoneId === "house" && player.houseOwner === ownerKey) return ok({ same: true });
  if (player.zoneId !== "house" && player.zoneId !== "guild" && ZONE_BY_ID.has(player.zoneId)) {
    player.returnZone = player.zoneId;
  }
  player.zoneId = "house";
  player.houseOwner = ownerKey;
  player.combat.monster = null;
  player.combat.respawn = 500;
  player.body = null;
  ensureBody(player);
  player.pose = { kind: "idle", seq: (player.pose?.seq || 0) + 1, at: Date.now(), skillId: null, skillName: null };
  return ok();
}

export function addGuest(house, guest) {
  if (!guest?.nameKey || !guest.name) return fail("No hero by that name.");
  if (house.guests.some((row) => row.nameKey === guest.nameKey)) return fail("They're already on the guest list.");
  if (house.guests.length >= 20) return fail("The guest list is full.");
  house.guests.push({ nameKey: guest.nameKey, name: guest.name, at: Date.now() });
  return ok();
}

export function removeGuest(house, nameKey) {
  const before = house.guests.length;
  house.guests = house.guests.filter((row) => row.nameKey !== nameKey);
  if (house.guests.length === before) return fail("They aren't on the guest list.");
  return ok();
}

export function depositItem(player, house, itemUid) {
  if (!isOwnHouse(player)) return fail("Only the owner can open this chest.");
  const index = player.inventory.findIndex((item) => item?.uid === itemUid);
  if (index < 0) return fail("That item isn't in your bag.");
  const item = player.inventory[index];
  const key = signature(item);
  const stack = house.storage.find((row) => signature(row) === key);
  if (!stack && house.storage.length >= HOUSE_LAYOUT.storageSlots) return fail("The chest is full.");
  player.inventory.splice(index, 1);
  if (stack) stack.qty += 1;
  else house.storage.push(stackFrom(item));
  return ok();
}

export function withdrawItem(player, house, index, qty = 1) {
  if (!isOwnHouse(player)) return fail("Only the owner can open this chest.");
  const stack = house.storage[index];
  if (!stack) return fail("That slot is empty.");
  const n = Math.floor(Number(qty));
  if (!Number.isFinite(n) || n < 1 || n > stack.qty) return fail("Not that many in the chest.");
  if (player.inventory.length + n > MAX_INV) return fail("Not enough room in the bag.");
  stack.qty -= n;
  for (let i = 0; i < n; i += 1) player.inventory.push(itemFromStack(stack));
  if (stack.qty <= 0) house.storage.splice(index, 1);
  return ok();
}

export function buyFurniture(player, house, id) {
  const piece = FURNITURE_BY_ID.get(id);
  if (!piece) return fail("That furniture isn't in the shop.");
  if (player.gold < piece.price) return fail("Not enough gleams.");
  player.gold -= piece.price;
  house.bag[id] = (house.bag[id] || 0) + 1;
  return ok({ bought: { id, price: piece.price } });
}

function specFor(id) {
  return FURNITURE_BY_ID.get(id) || null;
}

export function placeFurniture(player, house, id, x, y, flip) {
  if (!isOwnHouse(player)) return fail("Only the owner can furnish this house.");
  const piece = specFor(id);
  if (!piece) return fail("Unknown furniture.");
  if (!house.bag[id]) return fail("You haven't bought that yet.");
  const spot = furnitureSpot(piece, x, y, house.placed, HOUSE_LAYOUT, { specFor });
  if (!spot.ok) return fail(spot.error);
  house.bag[id] -= 1;
  if (house.bag[id] <= 0) delete house.bag[id];
  const placed = { pieceId: uid(), id, x: spot.x, y: spot.y, flip: !!flip };
  house.placed.push(placed);
  return ok({ placed: { id, x: placed.x, y: placed.y } });
}

export function moveFurniture(player, house, pieceId, x, y, flip) {
  if (!isOwnHouse(player)) return fail("Only the owner can furnish this house.");
  const current = house.placed.find((piece) => piece.pieceId === pieceId);
  if (!current) return fail("That piece isn't in the room.");
  const spec = specFor(current.id);
  if (!spec) return fail("Unknown furniture.");
  const spot = furnitureSpot(spec, x, y, house.placed, HOUSE_LAYOUT, { ignoreId: pieceId, specFor });
  if (!spot.ok) return fail(spot.error);
  current.x = spot.x;
  current.y = spot.y;
  current.flip = !!flip;
  return ok({ placed: { id: current.id, x: current.x, y: current.y } });
}

export function pickupFurniture(player, house, pieceId) {
  if (!isOwnHouse(player)) return fail("Only the owner can furnish this house.");
  const index = house.placed.findIndex((piece) => piece.pieceId === pieceId);
  if (index < 0) return fail("That piece isn't in the room.");
  const [piece] = house.placed.splice(index, 1);
  house.bag[piece.id] = (house.bag[piece.id] || 0) + 1;
  return ok();
}
