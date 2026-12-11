import assert from "node:assert/strict";
import test from "node:test";
import { CLASSES, ITEM_BY_ID, MAX_LEVEL, TIER_DROP_RATES, rollWeaponTier, xpToNext } from "./content.js";
import { MAPS } from "./maps.js";
import {
  allocate,
  applyOffline,
  buy,
  chooseEffect,
  migrateLoadout,
  toggleLoadout,
  choosePath,
  createPlayer,
  freshCombat,
  grantXp,
  requestFriend,
  finishAnswer,
  cancelRequest,
  removeFriend,
  friendTeleport,
  heldWeapon,
  makeItem,
  markSwing,
  normalize,
  overallLevel,
  derive,
  equip,
  unequip,
  retrain,
  rewardKill,
  retargetDrop,
  classWeaponForTier,
  itemFitsClass,
  isLowerGrade,
  sellLowerGrade,
  setAutoSell,
  toggleLock,
  sell,
  tick,
  travel,
  upgradeSkill,
  viewCombatant,
  viewPlayer,
} from "./sim.js";

function mulberry32(seed) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hero(classId, name = "Nova") {
  const player = createPlayer(name);
  const result = choosePath(player, classId);
  assert.equal(result.ok, true);
  return player;
}

test("each path clears the first grove without falling over", () => {
  for (const classId of Object.keys(CLASSES)) {
    const player = hero(classId);
    const rng = mulberry32(7);
    let ms = 0;
    while (player.lifetime.kills < 1 && ms < 30000) {
      tick(player, 100, rng);
      ms += 100;
    }
    assert.ok(player.lifetime.kills >= 1, `${classId} should land a kill, hp ${player.hp}`);
    assert.ok(player.hp > 0, `${classId} should still be standing`);
    assert.ok(player.xp > 0, `${classId} should earn xp`);
    assert.ok(player.gold > 15, `${classId} should earn gleams`);
    assert.ok(ms < 15000, `${classId} kill took ${ms}ms`);
  }
});

test("higher groves stay locked until the level says so", () => {
  const player = hero("warrior");
  const blocked = travel(player, "orchard");
  assert.equal(blocked.ok, false);
  player.level = 8;
  assert.equal(travel(player, "orchard").ok, true);
  assert.equal(player.zoneId, "orchard");
});

test("a new hero is handed their class training weapon once", () => {
  const ids = { warrior: "training-blade", mage: "petal-wand", archer: "twig-bow", thief: "pocket-pin" };
  for (const [classId, templateId] of Object.entries(ids)) {
    const player = createPlayer(classId);
    assert.equal(player.equipment.weapon, null);
    assert.equal(choosePath(player, classId).ok, true);
    assert.equal(player.equipment.weapon.templateId, templateId);
    assert.equal(player.equipment.weapon.tier, "starter");
    assert.equal(heldWeapon(player).id, templateId);
    assert.equal(heldWeapon(player).tier, "starter");
  }
  const fresh = createPlayer("Switch");
  choosePath(fresh, "warrior");
  const uid = fresh.equipment.weapon.uid;
  assert.equal(choosePath(fresh, "mage").ok, true);
  assert.equal(fresh.equipment.weapon, null);
  assert.equal(fresh.inventory.some((item) => item.uid === uid), true);
  const veteran = createPlayer("Vet");
  veteran.inventory.push({ uid: "old", slot: "weapon", templateId: "briar-saber", classId: "warrior", tier: "mid" });
  choosePath(veteran, "warrior");
  assert.equal(veteran.equipment.weapon, null);
  assert.equal(veteran.inventory.some((item) => item.uid === "old"), true);
});

test("stat points, skills, gear, and selling change the hero", () => {
  const player = hero("warrior");
  player.stats.points = 5;
  const before = player.stats.str;
  assert.equal(allocate(player, "str", 5).ok, true);
  assert.equal(player.stats.str, before + 5);
  assert.equal(player.stats.points, 0);
  assert.equal(allocate(player, "str", 1).ok, false);

  assert.equal(upgradeSkill(player, "cleave").ok, true);
  assert.equal(player.skills.cleave, 1);
  assert.equal(player.skillPoints, 0);
  assert.equal(upgradeSkill(player, "cleave").ok, false);

  const starter = player.equipment.weapon;
  assert.equal(starter?.templateId, "training-blade");
  assert.equal(starter?.tier, "starter");
  const armed = derive(player).atk;
  assert.equal(unequip(player, "weapon").ok, true);
  const bare = derive(player).atk;
  assert.ok(armed > bare, "the training blade should raise attack");
  assert.equal(equip(player, starter.uid).ok, true);
  assert.ok(derive(player).atk > bare);
  player.gold = 500;
  assert.equal(buy(player, "training-blade").ok, true);
  const item = player.inventory[0];
  assert.equal(equip(player, item.uid).ok, true);
  assert.equal(sell(player, item.uid).ok, false);
  assert.equal(player.gold < 500, true);

  const goldBefore = player.gold;
  assert.equal(retrain(player).ok, true);
  assert.equal(player.stats.str, CLASSES.warrior.base.str);
  assert.equal(player.stats.points, 0);
  assert.ok(player.gold < goldBefore);

  const view = JSON.stringify(viewPlayer(player));
  assert.equal(view.includes("pinHash"), false);
  assert.equal(view.includes("pinSalt"), false);
});

test("offline progress is capped, repeatable, and worth coming back for", () => {
  const run = (awayMs, seed) => {
    const player = hero("mage", "Wisp");
    const now = 1_700_000_000_000;
    player.lastSimAt = now - awayMs;
    const summary = applyOffline(player, now, mulberry32(seed));
    return { player, summary };
  };
  const hour = run(60 * 60 * 1000, 4);
  assert.ok(hour.summary);
  assert.ok(hour.summary.kills > 20);
  assert.ok(hour.summary.xp > 200);
  assert.ok(hour.summary.gold > 50);
  assert.equal(hour.summary.capped, false);
  assert.ok(hour.player.level > hour.summary.startLevel || hour.player.xp > 0);

  const again = run(60 * 60 * 1000, 4);
  assert.equal(again.summary.xp, hour.summary.xp);
  assert.equal(again.summary.gold, hour.summary.gold);
  assert.equal(again.summary.kills, hour.summary.kills);
  assert.equal(again.player.level, hour.player.level);
  assert.deepEqual(
    again.player.inventory.map((item) => item.templateId),
    hour.player.inventory.map((item) => item.templateId),
  );

  const cap = run(12 * 60 * 60 * 1000, 9);
  const over = run(1000 * 60 * 60 * 1000, 9);
  assert.equal(cap.summary.capped, false);
  assert.equal(over.summary.capped, true);
  assert.equal(over.summary.ms, cap.summary.ms);
  assert.equal(over.summary.xp, cap.summary.xp);
  assert.equal(over.player.level, cap.player.level);
});

test("old flourishes migrate into three slots and only class skills stay", () => {
  const player = hero("mage", "Wisp");
  player.loadout = null;
  player.effectId = "meteor";
  migrateLoadout(player);
  assert.deepEqual(player.loadout, ["meteor", "spirits", "frost"]);
  assert.equal(player.effectId, "meteor");

  assert.equal(toggleLoadout(player, "crescent").ok, false);
  assert.equal(toggleLoadout(player, "meteor").ok, true);
  assert.deepEqual(player.loadout, [null, "spirits", "frost"]);
  assert.equal(toggleLoadout(player, "meteor").ok, true);
  assert.deepEqual(player.loadout, ["meteor", "spirits", "frost"]);
  assert.equal(toggleLoadout(player, "vortex").ok, true);
  assert.deepEqual(player.loadout, ["meteor", "spirits", "vortex"]);
  assert.equal(player.loadout.length, 3);

  player.loadout = ["meteor", "meteor", "bloom", "nope", "spirits"];
  migrateLoadout(player);
  assert.deepEqual(player.loadout, ["meteor", "bloom", "spirits"]);
});

test("the guild hall is saved and leaving returns to the grove you came from", () => {
  const player = hero("warrior", "Host");
  assert.equal(MAPS.clover.portals.some((door) => door.to === "guild" || door.id === "guild"), false);
  assert.ok(MAPS.guild.portals.some((door) => door.id === "out"));
  assert.equal(travel(player, "guild").ok, true);
  assert.equal(player.zoneId, "guild");
  assert.equal(player.returnZone, "clover");
  const saved = JSON.parse(JSON.stringify(player));
  normalize(saved);
  assert.equal(saved.zoneId, "guild");
  assert.equal(saved.body.zoneId, "guild");
  assert.equal(saved.returnZone, "clover");
  assert.equal(travel(saved, saved.returnZone).ok, true);
  assert.equal(saved.zoneId, "clover");

  saved.level = 8;
  assert.equal(travel(saved, "orchard").ok, true);
  assert.equal(travel(saved, "guild").ok, true);
  assert.equal(saved.returnZone, "orchard");
  assert.equal(travel(saved, saved.returnZone).ok, true);
  assert.equal(saved.zoneId, "orchard");

  const older = hero("mage", "Wisp");
  delete older.returnZone;
  normalize(older);
  assert.equal(older.returnZone, "clover");
});

test("the skill flourish is saved on the pose and does not change the path", () => {
  const player = hero("mage", "Wisp");
  const before = derive(player).matk;
  assert.equal(chooseEffect(player, "meteor").ok, true);
  assert.equal(chooseEffect(player, "crescent").ok, false);
  assert.equal(player.effectId, "meteor");
  markSwing(player, "Arc Burst");
  assert.equal(player.pose.kind, "skill");
  assert.equal(player.pose.skillId, "meteor");
  assert.equal(player.pose.skillName, "Acorn Meteor");
  assert.equal(derive(player).matk, before);
  assert.equal(viewPlayer(player).effectId, "meteor");
});

test("weapon tiers roll from one config and only an owned weapon equips", () => {
  assert.equal(TIER_DROP_RATES.god, 1e-9);
  assert.ok(TIER_DROP_RATES.epic > TIER_DROP_RATES.god);
  assert.equal(rollWeaponTier(() => 0), "god");
  assert.equal(rollWeaponTier(() => 5e-10), "god");
  assert.notEqual(rollWeaponTier(() => 1e-9), "god");
  assert.equal(rollWeaponTier(() => 0.5), "starter");

  const player = hero("warrior", "Smith");
  const events = [];
  const scripted = [0, 0, 0.5, 0];
  let cursor = 0;
  rewardKill(player, { name: "Puff", xp: 1, gold: 1 }, () => scripted[cursor++] ?? 0.99, (event) => events.push(event));
  const dropped = player.inventory.find((item) => item.tier === "god");
  assert.ok(dropped);
  assert.equal(dropped.templateId, "god-scythe");
  assert.equal(dropped.name, "God Scythe");
  assert.equal(dropped.element, "none");
  const mageGod = makeItem(ITEM_BY_ID.get("petal-wand"), "common", Math.random, "god");
  assert.equal(mageGod.templateId, "god-staff");
  assert.equal(mageGod.name, "God Staff");
  assert.equal(mageGod.element, "none");
  const archerGod = makeItem(ITEM_BY_ID.get("twig-bow"), "common", Math.random, "god");
  assert.equal(archerGod.templateId, "heavenly-bow");
  assert.equal(archerGod.name, "Heavenly Bow");
  assert.equal(archerGod.element, "none");
  const thiefGod = makeItem(ITEM_BY_ID.get("pocket-pin"), "common", Math.random, "god");
  assert.equal(thiefGod.templateId, "god-daggers");
  assert.equal(thiefGod.name, "Twin Blood Daggers");
  assert.equal(thiefGod.element, "none");
  const oldThief = hero("thief", "Shade");
  oldThief.inventory.push({
    uid: "old-god",
    templateId: "god-scythe",
    name: "God Scythe",
    slot: "weapon",
    classId: "thief",
    tier: "god",
    element: "shadow",
    atk: 20,
    price: 1,
  });
  normalize(oldThief);
  assert.equal(oldThief.inventory[0].templateId, "god-daggers");
  assert.equal(oldThief.inventory[0].name, "Twin Blood Daggers");
  assert.equal(oldThief.inventory[0].element, "none");
  assert.ok(dropped.atk > 8);
  assert.equal(events.some((event) => event.type === "god"), true);

  const shop = makeItem(ITEM_BY_ID.get("frost-brand"), "common", Math.random);
  assert.equal(shop.tier, "epic");
  assert.equal(shop.element, "ice");
  const god = makeItem(ITEM_BY_ID.get("frost-brand"), "common", Math.random, "god");
  assert.ok(god.atk > shop.atk);
  player.inventory.push(shop);
  assert.equal(equip(player, "missing").ok, false);
  assert.equal(equip(player, shop.uid).ok, true);
  assert.deepEqual(heldWeapon(player), { id: "frost-brand", tier: "epic", element: "ice" });
  assert.deepEqual(viewCombatant(player).weapon, { id: "frost-brand", tier: "epic", element: "ice" });
  const saved = JSON.parse(JSON.stringify(player.equipment.weapon));
  assert.equal(saved.templateId, "frost-brand");
  assert.equal(saved.tier, "epic");
  assert.equal(saved.element, "ice");

  const foreign = makeItem(ITEM_BY_ID.get("petal-wand"), "common", Math.random);
  player.inventory.push(foreign);
  assert.equal(equip(player, foreign.uid).ok, false);
});

test("kills drop only the active class's weapons, and shared gear still drops", () => {
  const mage = hero("mage", "Wisp");
  const events = [];
  const wrongClass = [0, 0, 0.5, 0.5];
  let cursor = 0;
  rewardKill(mage, { name: "Puff", xp: 1, gold: 1 }, () => wrongClass[cursor++] ?? 0.99, (event) => events.push(event));
  const wand = mage.inventory.at(-1);
  assert.equal(wand.templateId, "petal-wand");
  assert.equal(wand.classId, "mage");
  assert.equal(wand.tier, "starter");

  const thief = hero("thief", "Shade");
  const godRoll = [0, 0, 0.5, 0];
  cursor = 0;
  rewardKill(thief, { name: "Puff", xp: 1, gold: 1 }, () => godRoll[cursor++] ?? 0.99, (event) => events.push(event));
  const daggers = thief.inventory.at(-1);
  assert.equal(daggers.templateId, "god-daggers");
  assert.equal(daggers.classId, "thief");
  assert.equal(daggers.tier, "god");

  const warrior = hero("warrior", "Smith");
  const gearRoll = [0, 0.5, 0.5];
  cursor = 0;
  rewardKill(warrior, { name: "Puff", xp: 1, gold: 1 }, () => gearRoll[cursor++] ?? 0.99, (event) => events.push(event));
  const cap = warrior.inventory.at(-1);
  assert.equal(cap.templateId, "clover-cap");
  assert.equal(cap.classId, null);
  assert.equal(itemFitsClass(cap, "warrior"), true);

  const before = JSON.parse(JSON.stringify(warrior.inventory));
  for (const heroClass of ["warrior", "mage", "archer", "thief"]) {
    const killer = hero(heroClass, `Drop-${heroClass}`);
    for (let index = 0; index < 8; index += 1) {
      const scripted = [0, index / 8, 0.5, 0.5];
      let cursor = 0;
      rewardKill(killer, { name: "Puff", xp: 1, gold: 1 }, () => scripted[cursor++] ?? 0.99, () => {});
    }
    assert.equal(killer.inventory.length, 8);
    for (const item of killer.inventory) {
      if (item.slot === "weapon") assert.equal(item.classId, heroClass);
      else assert.equal(item.classId, null);
    }
  }
  assert.deepEqual(warrior.inventory, before);

  const foreignOnly = [{ id: "petal-wand", slot: "weapon", classId: "mage", zone: "clover" }];
  const withCap = [...foreignOnly, { id: "clover-cap", slot: "hat", classId: null, zone: "clover" }];
  assert.equal(retargetDrop(foreignOnly[0], withCap, "archer", () => 0).id, "clover-cap");
  assert.equal(retargetDrop(foreignOnly[0], foreignOnly, "archer", () => 0), null);
  assert.equal(classWeaponForTier("archer", "epic").template.id, "ice-recurve");
  assert.equal(classWeaponForTier("archer", "epic").tier, "epic");
  assert.equal(classWeaponForTier("archer", "god").tier, "god");
  assert.equal(classWeaponForTier("archer", "god").template.classId, "archer");
  assert.equal(classWeaponForTier("nope", "starter"), null);
});

test("class levels migrate once, xp stays on the active path, and a bad weapon is set aside", () => {
  assert.equal(MAX_LEVEL, 126);
  assert.ok(xpToNext(1) < 80);
  assert.ok(xpToNext(100) > xpToNext(40) * 3);

  const old = {
    name: "Oak",
    nameKey: "oak",
    classId: "warrior",
    level: 20,
    xp: 40,
    gold: 80,
    stats: { str: 30, dex: 5, int: 4, luk: 4, points: 3 },
    skills: { cleave: 2 },
    skillPoints: 4,
    equipment: { weapon: null, hat: null, top: null, shoes: null, charm: null },
    inventory: [],
    zoneId: "clover",
    hp: 200,
    combat: freshCombat(),
    lifetime: { kills: 2 },
  };
  normalize(old);
  assert.equal(old.paths.warrior.level, 20);
  assert.equal(old.paths.warrior.xp, 40);
  assert.equal(old.paths.warrior.stats.str, 30);
  assert.equal(old.paths.warrior.skills.cleave, 2);
  assert.equal(old.paths.mage.level, 1);
  assert.equal(old.paths.archer.level, 1);
  assert.equal(old.paths.thief.level, 1);
  assert.equal(overallLevel(old), 23);
  const again = JSON.parse(JSON.stringify(old));
  normalize(again);
  normalize(again);
  assert.equal(again.paths.warrior.level, 20);
  assert.equal(again.paths.mage.level, 1);
  assert.equal(again.stats.str, 30);
  assert.equal(again.gold, 80);

  const before = old.paths.warrior.level;
  assert.ok(grantXp(old, 5000) >= 1);
  assert.ok(old.level > before);
  assert.equal(old.paths.warrior.level, old.level);
  assert.equal(old.paths.mage.level, 1);
  assert.equal(old.paths.mage.xp, 0);

  old.level = 126;
  old.xp = 15;
  assert.equal(grantXp(old, 50000), 0);
  assert.equal(old.level, 126);
  assert.equal(old.xp, 0);
  assert.equal(old.paths.warrior.level, 126);
  const seen = viewCombatant(old);
  assert.equal(seen.classLevel, 126);
  assert.equal(seen.className, "Warrior");
  assert.equal(seen.level, overallLevel(old));
  assert.equal(seen.maxed, true);
  assert.equal(viewPlayer(old).paths.find((path) => path.id === "mage").level, 1);

  old.equipment.weapon = {
    uid: "w1",
    templateId: "training-blade",
    classId: "warrior",
    slot: "weapon",
    tier: "starter",
    name: "Training Blade",
  };
  assert.equal(choosePath(old, "nope").ok, false);
  assert.equal(choosePath(old, "mage").ok, true);
  assert.equal(old.classId, "mage");
  assert.equal(old.level, 1);
  assert.equal(old.equipment.weapon, null);
  assert.equal(old.inventory.some((item) => item.uid === "w1"), true);
  assert.equal(old.paths.warrior.level, 126);
  assert.equal(old.gold, 80);
  assert.equal(choosePath(old, "warrior").ok, true);
  assert.equal(old.level, 126);
  assert.equal(old.stats.str, 30);
  assert.equal(old.skills.cleave, 2);
  assert.equal(travel(old, "orchard").ok, true);

  old.level = 3;
  assert.equal(travel(old, "hollow").ok, false);
  assert.equal(old.zoneId, "orchard");
});

test("a class level-up and a class swap are named for the other players", () => {
  const player = hero("warrior", "Ash");
  const events = [];
  player.xp = xpToNext(player.level) - 1;
  assert.equal(grantXp(player, 5, (event) => events.push(event)), 1);
  const level = events.find((event) => event.type === "level");
  assert.equal(level.className, "Warrior");
  assert.equal(level.level, 2);
  assert.equal(level.id, "ash");
  const swapped = choosePath(player, "mage");
  assert.equal(swapped.ok, true);
  assert.equal(swapped.from, "warrior");
  assert.equal(swapped.to, "mage");
  assert.equal(choosePath(player, "mage").ok, false);
});

test("friends can be requested, accepted, and visited when the grove allows it", () => {
  const ash = hero("warrior", "Ash");
  const briar = hero("mage", "Briar");
  const cedar = hero("archer", "Cedar");
  assert.equal(requestFriend(ash, ash).ok, false);
  assert.equal(requestFriend(ash, briar).requested, true);
  assert.equal(briar.social.incoming[0].name, "Ash");
  assert.equal(requestFriend(ash, briar).ok, false);
  assert.equal(requestFriend(ash, cedar).ok, false);
  const accepted = finishAnswer(briar, ash, true);
  assert.equal(accepted.accepted, true);
  assert.equal(ash.social.friends.some((row) => row.nameKey === "briar"), true);
  assert.equal(briar.social.friends.some((row) => row.nameKey === "ash"), true);
  assert.equal(requestFriend(ash, briar).ok, false);

  briar.zoneId = "orchard";
  assert.equal(friendTeleport(ash, briar, false).ok, false);
  const locked = friendTeleport(ash, briar, true);
  assert.equal(locked.ok, false);
  assert.match(locked.error, /level 8/i);
  ash.level = 8;
  const hop = friendTeleport(ash, briar, true);
  assert.equal(hop.ok, true);
  assert.equal(ash.zoneId, "orchard");
  assert.ok(Math.abs(ash.body.x - (briar.body.x - 40)) < 2);
  assert.match(friendTeleport(ash, briar, true).error, /resting/i);

  const saved = JSON.parse(JSON.stringify(ash));
  normalize(saved);
  assert.equal(saved.social.friends.some((row) => row.nameKey === "briar"), true);
  assert.equal(removeFriend(saved, briar).removed, true);
  assert.equal(briar.social.friends.some((row) => row.nameKey === "ash"), false);

  const declined = requestFriend(cedar, briar);
  assert.equal(declined.requested, true);
  assert.equal(finishAnswer(briar, cedar, false).declined, true);
  assert.equal(briar.social.incoming.length, 0);
  assert.equal(cedar.social.outgoing.length, 0);
});

test("mutual requests accept, a sent request can be cancelled, and pending stops at 50", () => {
  const ash = hero("warrior", "Ash");
  const briar = hero("mage", "Briar");
  assert.equal(requestFriend(ash, briar).requested, true);
  const mutual = requestFriend(briar, ash);
  assert.equal(mutual.accepted, true);
  assert.equal(ash.social.outgoing.length, 0);
  assert.equal(briar.social.incoming.length, 0);
  assert.equal(ash.social.friends.some((row) => row.nameKey === "briar"), true);
  assert.equal(requestFriend(ash, ash).ok, false);

  const cedar = hero("archer", "Cedar");
  assert.equal(requestFriend(cedar, ash).requested, true);
  cedar.social.lastRequestAt = 0;
  assert.match(requestFriend(cedar, ash).error, /already out/);
  assert.equal(cancelRequest(cedar, ash).cancelled, true);
  assert.equal(ash.social.incoming.length, 0);
  assert.equal(cedar.social.outgoing.length, 0);
  assert.equal(cancelRequest(cedar, ash).ok, false);

  for (let i = 0; i < 50; i += 1) {
    cedar.social.outgoing.push({ nameKey: `n${i}`, name: `N${i}`, at: 1 });
  }
  cedar.social.lastRequestAt = 0;
  const pip = hero("thief", "Pip");
  assert.equal(requestFriend(cedar, pip).ok, false);
  assert.match(requestFriend(cedar, pip).error, /Too many requests/);
});

test("lower grade gear sells for its price and keeps the rest of the save", () => {
  const player = hero("warrior", "Smith");
  const steady = () => 0.2;
  const mid = makeItem(ITEM_BY_ID.get("training-blade"), "common", steady, "mid");
  const starter = makeItem(ITEM_BY_ID.get("training-blade"), "common", steady, "starter");
  const epic = makeItem(ITEM_BY_ID.get("training-blade"), "common", steady, "epic");
  const same = makeItem(ITEM_BY_ID.get("training-blade"), "common", steady, "mid");
  const cap = makeItem(ITEM_BY_ID.get("clover-cap"), "common", steady);
  const fineCap = makeItem(ITEM_BY_ID.get("clover-cap"), "fine", steady);
  mid.uid = "mid";
  starter.uid = "starter";
  epic.uid = "epic";
  same.uid = "same";
  cap.uid = "cap";
  fineCap.uid = "fine-cap";
  const tonic = { uid: "tonic", name: "Tonic", slot: "potion", rarity: "common", price: 10, locked: false };
  player.inventory.push(mid);
  assert.equal(equip(player, mid.uid).ok, true);
  player.inventory.push(starter, epic, same, cap, tonic);
  same.locked = false;
  const locked = makeItem(ITEM_BY_ID.get("training-blade"), "common", steady, "starter");
  locked.uid = "locked";
  locked.locked = true;
  player.inventory.push(locked);
  const keptIds = new Set([epic.uid, same.uid, cap.uid, tonic.uid, locked.uid]);
  const goldBefore = player.gold;
  const levelBefore = player.level;
  assert.equal(setAutoSell(player, false).ok, true);
  assert.equal(player.autoSellLower, false);
  const sold = sellLowerGrade(player);
  assert.equal(sold.ok, true);
  assert.equal(sold.sold.count, 2);
  assert.equal(sold.sold.source, "button");
  assert.ok(sold.sold.gold > 0);
  assert.equal(player.gold, goldBefore + sold.sold.gold);
  assert.equal(player.level, levelBefore);
  assert.equal(player.equipment.weapon.uid, mid.uid);
  assert.deepEqual(player.inventory.map((item) => item.uid).sort(), [...keptIds].sort());
  assert.equal(sell(player, locked.uid).ok, false);

  player.inventory.push(fineCap);
  assert.equal(equip(player, fineCap.uid).ok, true);
  const hats = sellLowerGrade(player);
  assert.equal(hats.ok, true);
  assert.equal(hats.sold.count, 1);
  assert.equal(player.inventory.some((item) => item.uid === cap.uid), false);
  assert.equal(player.equipment.hat.uid, fineCap.uid);
  assert.equal(isLowerGrade(cap, fineCap), true);
  assert.equal(isLowerGrade(fineCap, fineCap), false);
  assert.equal(isLowerGrade(cap, null), false);

  const again = sellLowerGrade(player);
  assert.equal(again.ok, false);
  assert.equal(player.gold >= goldBefore, true);

  const startGold = player.gold;
  const pack = player.inventory.length;
  player.autoSellLower = true;
  const scripted = [0, 0, 0.5, 0.5];
  let cursor = 0;
  rewardKill(player, { name: "Puff", xp: 1, gold: 1 }, () => scripted[cursor++] ?? 0.99, () => {});
  assert.equal(player.inventory.length, pack);
  assert.ok(player.gold > startGold);

  const saved = JSON.parse(JSON.stringify(player));
  delete saved.autoSellLower;
  normalize(saved);
  assert.equal(saved.autoSellLower, false);
  assert.equal(saved.inventory.length, player.inventory.length);
  assert.equal(saved.equipment.weapon.uid, mid.uid);
  assert.equal(toggleLock(player, locked.uid).ok, true);
  assert.equal(player.inventory.find((item) => item.uid === locked.uid).locked, false);
});
