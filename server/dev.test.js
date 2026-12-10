import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { hashPassword } from "./accounts.js";
import { banText, isDevAccount, liveBan, parseDuration, spawnItem, takeResetSlot } from "./dev.js";
import { assignMissingPlayerNumbers } from "./numbers.js";
import { choosePath, createPlayer } from "./sim.js";
import { SAVE_NAME, createStore } from "./store.js";

test("password resets stop at 10 per minute and resume when the window moves", () => {
  let hits = [];
  const start = 1_700_000_000_000;
  for (let i = 0; i < 10; i += 1) {
    const slot = takeResetSlot(hits, start + i * 1000);
    assert.equal(slot.ok, true);
    hits = slot.hits;
  }
  const blocked = takeResetSlot(hits, start + 10_000);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.hits.length, 10);
  const later = takeResetSlot(blocked.hits, start + 60_999);
  assert.equal(later.ok, true);
  assert.equal(later.hits.length, 10);
});

test("dev is an account id or a stored role, never a display name", () => {
  assert.equal(isDevAccount({ id: "id-1", username: "Lakai", role: "" }, new Set()), false);
  assert.equal(isDevAccount({ id: "id-1", username: "Pip", role: "dev" }, new Set()), true);
  assert.equal(isDevAccount({ id: "id-1", username: "Pip", role: "" }, new Set(["id-1"])), true);
  assert.equal(isDevAccount({ id: "id-2", username: "Lakai", role: "" }, new Set(["id-1"])), false);
  assert.equal(isDevAccount({ username: "Lakai", role: "dev" }, new Set(["Lakai"])), false);
});

test("player numbers start at 1001, keep existing ones, and ignore display names", () => {
  const fresh = [
    { usernameKey: "late", username: "Late", createdAt: 50 },
    { usernameKey: "early", username: "Early", createdAt: 10 },
  ];
  const first = assignMissingPlayerNumbers(fresh);
  assert.equal(fresh.find((row) => row.usernameKey === "early").playerNumber, 1001);
  assert.equal(fresh.find((row) => row.usernameKey === "late").playerNumber, 1002);
  assert.equal(first.next, 1003);

  const kept = [
    { usernameKey: "c", username: "Cee", createdAt: 5, playerNumber: 1005, gold: 1 },
    { usernameKey: "a", username: "Aye", createdAt: 10, playerNumber: null, gold: 4 },
    { usernameKey: "b", username: "Bee", createdAt: 20, playerNumber: null, gold: 3 },
  ];
  const second = assignMissingPlayerNumbers(kept);
  assert.equal(kept.find((row) => row.usernameKey === "c").playerNumber, 1005);
  assert.equal(kept.find((row) => row.usernameKey === "a").playerNumber, 1006);
  assert.equal(kept.find((row) => row.usernameKey === "b").playerNumber, 1007);
  assert.equal(second.next, 1008);
  assert.equal(kept.find((row) => row.usernameKey === "a").gold, 4);

  const dupes = [
    { usernameKey: "early", createdAt: 1, playerNumber: 1001 },
    { usernameKey: "late", createdAt: 2, playerNumber: 1001 },
  ];
  assignMissingPlayerNumbers(dupes);
  assert.equal(dupes.find((row) => row.usernameKey === "early").playerNumber, 1001);
  assert.equal(dupes.find((row) => row.usernameKey === "late").playerNumber, 1002);
});

test("DEV_ACCOUNT_IDS accepts player numbers and still ignores names", () => {
  const account = { id: "id-9", username: "Lakai", role: "", playerNumber: 1042 };
  assert.equal(isDevAccount(account, ["#1042"]), true);
  assert.equal(isDevAccount(account, ["1042"]), true);
  assert.equal(isDevAccount(account, ["Lakai"]), false);
  assert.equal(isDevAccount(account, ["1043"]), false);
  assert.equal(isDevAccount({ id: "id-9", username: "1042", role: "", playerNumber: 1001 }, ["1042"]), false);
  const previous = process.env.DEV_ACCOUNT_IDS;
  process.env.DEV_ACCOUNT_IDS = " #1042, id-1 ";
  try {
    assert.equal(isDevAccount(account), true);
    assert.equal(isDevAccount({ id: "id-1", username: "Lakai", role: "", playerNumber: 1001 }), true);
    assert.equal(isDevAccount({ id: "other", username: "Lakai", role: "", playerNumber: 1003 }), false);
  } finally {
    if (previous === undefined) delete process.env.DEV_ACCOUNT_IDS;
    else process.env.DEV_ACCOUNT_IDS = previous;
  }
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
  const daggers = spawnItem(player, "god-daggers", "starter", 1);
  assert.equal(daggers.ok, true);
  assert.equal(daggers.items[0].templateId, "god-daggers");
  assert.equal(daggers.items[0].name, "Twin Blood Daggers");
  assert.equal(daggers.items[0].tier, "god");
  assert.equal(daggers.items[0].classId, "thief");
  const cap = spawnItem(player, "clover-cap", "starter", 1, "rare");
  assert.equal(cap.ok, true);
  assert.equal(cap.items[0].name, "Rare Clover Cap");
  assert.equal(cap.items[0].rarity, "rare");
  assert.equal(spawnItem(player, "training-blade", "mythic", 1).ok, false);
  assert.equal(player.inventory.length, 4);
  assert.equal(player.gold, 44);
  assert.equal(player.level, 9);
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

test("existing accounts are numbered in created order and their saves stay put", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "acornvale-numbers-"));
  const early = createPlayer("Early");
  early.gold = 41;
  early.inventory = [{ uid: "keep" }];
  const late = createPlayer("Late");
  late.gold = 7;
  const secret = hashPassword("secret1");
  await writeFile(path.join(dir, SAVE_NAME), JSON.stringify({
    accounts: [
      { usernameKey: "late", username: "Late", ...secret, createdAt: 50, id: "late-id", player: late },
      { usernameKey: "early", username: "Early", ...secret, createdAt: 10, id: "early-id", player: early },
    ],
    sessions: [],
    chat: [],
  }));
  const store = await createStore(dir, "");
  try {
    assert.equal(store.getAccount("early").playerNumber, 1001);
    assert.equal(store.getAccount("late").playerNumber, 1002);
    assert.equal(store.getAccount("early").id, "early-id");
    assert.equal(store.get("early").gold, 41);
    assert.equal(store.get("early").inventory[0].uid, "keep");
    assert.equal(store.get("late").gold, 7);
    const third = createPlayer("Next");
    third.gold = 2;
    store.putAccount({ username: "Next", createdAt: 1, ...secret }, third);
    assert.equal(store.getAccount("next").playerNumber, 1003);
    assert.equal(store.getAccount("early").playerNumber, 1001);
    assert.equal(store.get("next").gold, 2);
    await store.flush();
  } finally {
    await store.close();
  }
  const again = await createStore(dir, "");
  try {
    assert.equal(again.getAccount("early").playerNumber, 1001);
    assert.equal(again.getAccount("late").playerNumber, 1002);
    assert.equal(again.getAccount("next").playerNumber, 1003);
    assert.equal(again.get("early").gold, 41);
    assert.equal(again.get("early").inventory[0].uid, "keep");
    const saved = JSON.parse(await readFile(path.join(dir, SAVE_NAME), "utf8"));
    assert.equal(saved.nextPlayerNumber, 1004);
  } finally {
    await again.close();
    await rm(dir, { recursive: true, force: true });
  }
});
