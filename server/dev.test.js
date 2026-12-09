import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { hashPassword } from "./accounts.js";
import { banText, isDevAccount, liveBan, parseDuration, spawnItem } from "./dev.js";
import { choosePath, createPlayer } from "./sim.js";
import { createStore } from "./store.js";

test("dev is an account id or a stored role, never a display name", () => {
  assert.equal(isDevAccount({ id: "id-1", username: "Lakai", role: "" }, new Set()), false);
  assert.equal(isDevAccount({ id: "id-1", username: "Pip", role: "dev" }, new Set()), true);
  assert.equal(isDevAccount({ id: "id-1", username: "Pip", role: "" }, new Set(["id-1"])), true);
  assert.equal(isDevAccount({ id: "id-2", username: "Lakai", role: "" }, new Set(["id-1"])), false);
  assert.equal(isDevAccount({ username: "Lakai", role: "dev" }, new Set(["Lakai"])), false);
});

test("DEV_ACCOUNT_IDS matches ids and ignores names", () => {
  const previous = process.env.DEV_ACCOUNT_IDS;
  process.env.DEV_ACCOUNT_IDS = " id-1, id-2 ";
  try {
    assert.equal(isDevAccount({ id: "id-1", username: "Lakai", role: "" }), true);
    assert.equal(isDevAccount({ id: "other", username: "Lakai", role: "" }), false);
  } finally {
    if (previous === undefined) delete process.env.DEV_ACCOUNT_IDS;
    else process.env.DEV_ACCOUNT_IDS = previous;
  }
});

test("ban text describes a permanent ban and a timed one", () => {
  const now = 1_700_000_000_000;
  assert.match(banText({ reason: "camping", until: null }, now), /banned from Acornvale\. Reason: camping/);
  assert.equal(liveBan({ until: now - 1 }, now), null);
  const timed = banText({ reason: "", until: now + 90_000 }, now);
  assert.match(timed, /2 more minutes/);
  assert.equal(parseDuration("", now).until, null);
  assert.equal(parseDuration(15, now).until, now + 15 * 60 * 1000);
  assert.equal(parseDuration("nope", now).ok, false);
});

test("spawn puts a god weapon in the dev bag and leaves the rest of the save", () => {
  const player = createPlayer("Nova");
  assert.equal(choosePath(player, "warrior").ok, true);
  player.gold = 44;
  player.level = 9;
  const result = spawnItem(player, "training-blade", "god", 2);
  assert.equal(result.ok, true);
  assert.equal(result.items.length, 2);
  assert.equal(result.items[0].templateId, "god-scythe");
  assert.equal(result.items[0].tier, "god");
  assert.equal(player.inventory.length, 2);
  assert.equal(player.gold, 44);
  assert.equal(player.level, 9);
  assert.equal(spawnItem(player, "missing-item", "god", 1).ok, false);
  assert.equal(spawnItem(player, "training-blade", "mythic", 1).ok, false);
  assert.equal(player.inventory.length, 2);
});

test("a ban is a flag and an account id stays put", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "acornvale-dev-"));
  const store = await createStore(dir, "");
  try {
    const player = createPlayer("Pip");
    store.putAccount({ username: "Pip", createdAt: 5, ...hashPassword("secret1") }, player);
    player.gold = 40;
    player.inventory.push({ uid: "keep-me" });
    const id = store.getAccount("pip").id;
    assert.equal(store.getAccount("pip").role, "");
    assert.equal(isDevAccount(store.getAccount("pip"), new Set()), false);
    store.getAccount("pip").role = "dev";
    store.setBan({
      nameKey: "pip",
      name: "Pip",
      reason: "test",
      until: Date.now() - 1000,
      byId: "dev-id",
      byName: "Dev",
      at: 1,
    });
    assert.equal(store.getBan("pip"), null);
    assert.equal(store.get("pip").gold, 40);
    assert.equal(store.get("pip").inventory[0].uid, "keep-me");
    store.setBan({
      nameKey: "pip",
      name: "Pip",
      reason: "still here",
      until: null,
      byId: "dev-id",
      byName: "Dev",
      at: 2,
    });
    await store.flush();
    await store.close();

    const again = await createStore(dir, "");
    try {
      assert.equal(again.getAccount("pip").id, id);
      assert.equal(again.getAccount("pip").role, "dev");
      assert.equal(again.getBan("pip").reason, "still here");
      assert.equal(again.get("pip").gold, 40);
      assert.equal(again.get("pip").inventory[0].uid, "keep-me");
    } finally {
      await again.close();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
