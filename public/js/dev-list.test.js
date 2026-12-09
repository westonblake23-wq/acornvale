import assert from "node:assert/strict";
import test from "node:test";
import { GOD_WEAPONS, ITEMS, catalog } from "../../server/content.js";
import { devRows, filterDevRows } from "./dev-list.js";

test("every codex item and every god weapon can be filtered in the dev list", () => {
  const items = catalog().items;
  for (const item of ITEMS) assert.ok(items.some((row) => row.id === item.id), item.id);
  for (const god of Object.values(GOD_WEAPONS)) {
    const row = items.find((item) => item.id === god.id);
    assert.equal(row?.name, god.name);
    assert.equal(row?.tier, "god");
  }
  const rows = devRows(items);
  const gods = filterDevRows(rows, { classId: "all", grade: "god", slot: "weapon" });
  assert.deepEqual(gods.map((row) => row.name), [
    "God Scythe",
    "God Staff",
    "Heavenly Bow",
    "Twin Blood Daggers",
  ]);
  const thiefGod = filterDevRows(rows, { classId: "thief", grade: "god", slot: "all", query: "blood" });
  assert.deepEqual(thiefGod.map((row) => row.id), ["god-daggers"]);
  assert.equal(thiefGod[0].grade, "god");
  const hats = filterDevRows(rows, { classId: "none", grade: "rare", slot: "hat" });
  assert.ok(hats.length >= 5);
  assert.ok(hats.every((row) => row.grade === "rare" && !row.classId));
  const again = filterDevRows(rows, { classId: "thief", grade: "god" });
  assert.deepEqual(again, thiefGod);
});
