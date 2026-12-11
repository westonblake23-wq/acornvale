import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { WebSocket } from "ws";
import { createStore, SAVE_NAME } from "./store.js";
import { persistStamp, start } from "./index.js";

function connect(port, headers) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, headers ? { headers } : undefined);
    const messages = [];
    let waiter = null;
    ws.on("message", (buf) => {
      messages.push(JSON.parse(buf.toString()));
      if (waiter) {
        const wake = waiter;
        waiter = null;
        wake();
      }
    });
    ws.on("error", reject);
    ws.on("open", () => {
      resolve({
        ws,
        send(obj) {
          ws.send(JSON.stringify(obj));
        },
        next(pred, timeout = 6000) {
          return new Promise((resolveNext, rejectNext) => {
            let settled = false;
            const timer = setTimeout(() => {
              if (settled) return;
              settled = true;
              waiter = null;
              rejectNext(new Error(`timeout; saw ${messages.map((m) => `${m.t}${m.message ? ":" + m.message : ""}`).join(",")}`));
            }, timeout);
            const pump = () => {
              if (settled) return;
              const index = messages.findIndex(pred);
              if (index >= 0) {
                settled = true;
                clearTimeout(timer);
                waiter = null;
                resolveNext(messages.splice(index, 1)[0]);
                return;
              }
              waiter = pump;
            };
            pump();
          });
        },
      });
    });
  });
}

async function tempDir() {
  return mkdtemp(path.join(tmpdir(), "acornvale-"));
}

test("pages and health respond", async () => {
  const dir = await tempDir();
  const app = await start({ port: 0, dataDir: dir });
  try {
    const health = await fetch(`http://127.0.0.1:${app.port}/health`);
    assert.equal((await health.json()).ok, true);
    const page = await fetch(`http://127.0.0.1:${app.port}/`);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Acornvale/);
    const sneak = await fetch(`http://127.0.0.1:${app.port}/..%2fpackage.json`);
    assert.notEqual(sneak.status, 200);
  } finally {
    await app.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("two heroes share a grove and a chat", async () => {
  const dir = await tempDir();
  const app = await start({ port: 0, dataDir: dir });
  try {
    const lakai = await connect(app.port);
    const pip = await connect(app.port);
    lakai.send({ t: "register", name: "Lakai", password: "grove-123" });
    const welcome = await lakai.next((m) => m.t === "welcome");
    assert.equal(welcome.player.name, "Lakai");
    assert.equal(welcome.player.classId, null);
    assert.equal(JSON.stringify(welcome).includes("passHash"), false);
    lakai.send({ t: "class", id: "warrior" });
    const full = await lakai.next((m) => m.t === "full" && m.player.classId === "warrior");
    assert.equal(full.player.stats.str, 14);

    pip.send({ t: "register", name: "Pip", password: "orchard1" });
    await pip.next((m) => m.t === "welcome");
    pip.send({ t: "class", id: "archer" });
    await pip.next((m) => m.t === "full" && m.player.classId === "archer");

    const tick = await lakai.next((m) => m.t === "tick" && m.others.some((o) => o.name === "Pip"));
    assert.equal(tick.others.find((o) => o.name === "Pip").classId, "archer");
    assert.equal(tick.here, 2);

    const blade = app.store.get("lakai");
    blade.inventory.push({
      uid: "epic-blade",
      templateId: "frost-brand",
      name: "Frost Brand",
      slot: "weapon",
      classId: "warrior",
      rarity: "common",
      tier: "epic",
      element: "ice",
      atk: 66,
      matk: 0,
      def: 0,
      hp: 0,
      price: 2900,
    });
    lakai.send({ t: "equip", uid: "epic-blade" });
    const armed = await lakai.next((m) => m.t === "full" && m.player.equipment?.weapon?.templateId === "frost-brand");
    assert.equal(armed.player.equipment.weapon.tier, "epic");
    const seen = await pip.next((m) => m.t === "tick" && m.others.some((o) => o.weapon?.id === "frost-brand"));
    assert.deepEqual(seen.others.find((o) => o.name === "Lakai").weapon, { id: "frost-brand", tier: "epic", element: "ice" });

    pip.send({ t: "chat", text: "  hi from the orchard  " });
    const chat = await lakai.next((m) => m.t === "chat");
    assert.equal(chat.msg.from, "Pip");
    assert.equal(chat.msg.text, "hi from the orchard");

    const intruder = await connect(app.port);
    intruder.send({ t: "login", name: "Lakai", password: "not-the-one" });
    const err = await intruder.next((m) => m.t === "err");
    assert.match(err.message, /password/i);
    intruder.ws.close();
    lakai.ws.close();
    pip.ws.close();
  } finally {
    await app.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("grove presence shows everyone there and hides other groves", async () => {
  const dir = await tempDir();
  const app = await start({ port: 0, dataDir: dir });
  try {
    const lakai = await connect(app.port);
    const pip = await connect(app.port);
    const moth = await connect(app.port);
    lakai.send({ t: "register", name: "Lakai", password: "grove-123" });
    pip.send({ t: "register", name: "Pip", password: "orchard1" });
    moth.send({ t: "register", name: "Moth", password: "moth-2468" });
    await lakai.next((m) => m.t === "welcome");
    await pip.next((m) => m.t === "welcome");
    await moth.next((m) => m.t === "welcome");
    lakai.send({ t: "class", id: "warrior" });
    pip.send({ t: "class", id: "archer" });
    moth.send({ t: "class", id: "mage" });
    await lakai.next((m) => m.t === "full" && m.player.classId === "warrior");
    await pip.next((m) => m.t === "full" && m.player.classId === "archer");
    await moth.next((m) => m.t === "full" && m.player.classId === "mage");

    const together = await lakai.next((m) => (
      m.t === "tick"
      && m.others.some((o) => o.id === "pip")
      && m.others.some((o) => o.id === "moth")
    ));
    assert.equal(together.here, 3);
    assert.equal(together.others.some((o) => o.id === "lakai"), false);
    assert.equal(typeof together.self.x, "number");
    for (const other of together.others) {
      assert.equal(other.zoneId, "clover");
      assert.equal(typeof other.x, "number");
      assert.equal(typeof other.y, "number");
      assert.equal(typeof other.facing, "number");
      assert.equal(typeof other.onGround, "boolean");
      assert.equal(typeof other.onLadder, "boolean");
      assert.equal(typeof other.vy, "number");
      assert.ok(other.classId);
      assert.ok(other.pose && other.pose.kind);
      assert.equal(other.id, other.name.toLowerCase());
    }
    assert.equal(together.others.find((o) => o.id === "pip").classId, "archer");

    app.store.get("pip").level = 8;
    pip.send({ t: "zone", id: "orchard" });
    await pip.next((m) => m.t === "full" && m.player.zoneId === "orchard");
    const clover = await lakai.next((m) => (
      m.t === "tick" && m.here === 2 && !m.others.some((o) => o.id === "pip") && m.others.some((o) => o.id === "moth")
    ));
    assert.ok(clover.others.every((o) => o.zoneId === "clover"));
    const alone = await pip.next((m) => m.t === "tick" && m.self.zoneId === "orchard" && m.here === 1);
    assert.equal(alone.others.length, 0);

    moth.ws.close();
    const left = await lakai.next((m) => m.t === "tick" && m.here === 1 && !m.others.some((o) => o.id === "moth"));
    assert.equal(left.others.length, 0);
    lakai.ws.close();
    pip.ws.close();
  } finally {
    await app.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("coming back applies offline progress", async () => {
  const dir = await tempDir();
  const app = await start({ port: 0, dataDir: dir });
  const hero = await connect(app.port);
  hero.send({ t: "register", name: "Moth", password: "moth-2468" });
  await hero.next((m) => m.t === "welcome");
  hero.send({ t: "class", id: "mage" });
  await hero.next((m) => m.t === "full");
  hero.ws.close();
  await app.close();

  const file = path.join(dir, SAVE_NAME);
  const saved = JSON.parse(await readFile(file, "utf8"));
  const row = saved.accounts[0];
  const beforeLevel = row.player.level;
  const beforeXp = row.player.xp;
  row.player.lastSimAt = Date.now() - 60 * 60 * 1000;
  await writeFile(file, JSON.stringify(saved));

  const restarted = await start({ port: 0, dataDir: dir });
  try {
    const back = await connect(restarted.port);
    back.send({ t: "login", name: "Moth", password: "moth-2468" });
    const welcome = await back.next((m) => m.t === "welcome", 15000);
    assert.ok(welcome.offline, "expected an away summary");
    assert.ok(welcome.offline.kills > 0);
    assert.ok(welcome.offline.xp > 0);
    assert.ok(welcome.player.xp !== beforeXp || welcome.player.level > beforeLevel);
    assert.ok(welcome.player.level >= beforeLevel);
    back.ws.close();
  } finally {
    await restarted.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("register, login, wrong password, token resume, and a save round-trip", async () => {
  const dir = await tempDir();
  const app = await start({ port: 0, dataDir: dir });
  let token = "";
  try {
    const fresh = await connect(app.port);
    fresh.send({ t: "register", name: "Lakai", password: "no" });
    const short = await fresh.next((m) => m.t === "err");
    assert.match(short.message, /6/);

    fresh.send({ t: "register", name: "Lakai", password: "grove-123" });
    const welcome = await fresh.next((m) => m.t === "welcome");
    token = welcome.token;
    assert.equal(welcome.player.name, "Lakai");
    assert.equal(JSON.stringify(welcome).includes("passHash"), false);
    fresh.send({ t: "class", id: "warrior" });
    const full = await fresh.next((m) => m.t === "full" && m.player.classId === "warrior");
    assert.equal(full.player.gold, 15);
    fresh.send({ t: "register", name: "Lakai", password: "grove-123" });
    const taken = await fresh.next((m) => m.t === "err");
    assert.match(taken.message, /taken/);
    fresh.ws.close();
  } finally {
    await app.close();
  }

  const saved = JSON.parse(await readFile(path.join(dir, SAVE_NAME), "utf8"));
  const hash = createHash("sha256").update(token).digest("hex");
  assert.equal(saved.sessions.some((row) => row.hash === hash), true);
  assert.equal(saved.sessions.some((row) => row.hash === token), false);
  assert.notEqual(saved.accounts[0].passHash, "grove-123");
  saved.accounts[0].player.gold = 77;
  saved.accounts[0].player.body = { ...(saved.accounts[0].player.body || {}), x: 320, y: 200, zoneId: "clover" };
  await writeFile(path.join(dir, SAVE_NAME), JSON.stringify(saved));
  const reloaded = await createStore(dir, "");
  assert.equal(reloaded.get("lakai").gold, 77);
  assert.equal(reloaded.get("lakai").body.x, 320);
  assert.equal(reloaded.get("lakai").classId, "warrior");
  await reloaded.close?.();

  const restarted = await start({ port: 0, dataDir: dir });
  try {
    const resumed = await connect(restarted.port);
    resumed.send({ t: "resume", token });
    const back = await resumed.next((m) => m.t === "welcome");
    assert.equal(back.player.classId, "warrior");
    assert.equal(back.player.gold, 77);
    assert.equal(back.player.name, "Lakai");

    const wrong = await connect(restarted.port);
    wrong.send({ t: "login", name: "Lakai", password: "nope-nope" });
    const err = await wrong.next((m) => m.t === "err");
    assert.match(err.message, /Wrong password/);
    wrong.ws.close();

    const again = await connect(restarted.port);
    again.send({ t: "login", name: "Lakai", password: "grove-123" });
    const logged = await again.next((m) => m.t === "welcome");
    assert.equal(logged.player.classId, "warrior");
    assert.equal(logged.player.gold, 77);
    again.send({ t: "logout" });
    const bye = await again.next((m) => m.t === "bye");
    assert.equal(bye.t, "bye");
    resumed.ws.close();
    again.ws.close();
  } finally {
    await restarted.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("a hero look is checked, saved, and shown in the grove", async () => {
  const dir = await tempDir();
  const app = await start({ port: 0, dataDir: dir });
  try {
    const lakai = await connect(app.port);
    const pip = await connect(app.port);
    lakai.send({ t: "register", name: "Lakai", password: "grove-123" });
    await lakai.next((m) => m.t === "welcome");
    pip.send({ t: "register", name: "Pip", password: "grove-123" });
    await pip.next((m) => m.t === "welcome");
    lakai.send({ t: "class", id: "warrior" });
    const picked = await lakai.next((m) => m.t === "full" && m.player.classId === "warrior");
    assert.equal(picked.player.lookChosen, false);
    assert.equal(picked.player.look.body, "male");
    assert.equal(typeof picked.player.look.outfitColor, "string");
    pip.send({ t: "class", id: "mage" });
    await pip.next((m) => m.t === "full" && m.player.classId === "mage");
    lakai.send({
      t: "look",
      look: {
        body: "female",
        skin: "#8d5a3b",
        hair: "not-a-color",
        hairStyle: "buns",
        eyes: "#4a7bd0",
        outfit: "blouse",
        outfitColor: "#8e44ad",
        extra: "nope",
      },
    });
    const saved = await lakai.next((m) => m.t === "full" && m.player.lookChosen);
    assert.equal(saved.player.look.body, "female");
    assert.equal(saved.player.look.skin, "#8d5a3b");
    assert.equal(saved.player.look.hairStyle, "buns");
    assert.equal(saved.player.look.outfit, "blouse");
    assert.equal(saved.player.look.outfitColor, "#8e44ad");
    assert.notEqual(saved.player.look.hair, "not-a-color");
    assert.equal(saved.player.look.extra, undefined);
    const seen = await pip.next((m) => m.t === "tick" && m.others?.some((hero) => hero.look?.outfit === "blouse" && hero.look?.body === "female"));
    const other = seen.others.find((hero) => hero.name === "Lakai");
    assert.equal(other.look.skin, "#8d5a3b");
    assert.equal(other.look.hairStyle, "buns");
    lakai.ws.close();
    pip.ws.close();
  } finally {
    await app.close();
  }

  const restarted = await start({ port: 0, dataDir: dir });
  try {
    const back = await connect(restarted.port);
    back.send({ t: "login", name: "Lakai", password: "grove-123" });
    const welcome = await back.next((m) => m.t === "welcome");
    assert.equal(welcome.player.lookChosen, true);
    assert.equal(welcome.player.look.body, "female");
    assert.equal(welcome.player.look.outfit, "blouse");
    assert.equal(welcome.player.look.skin, "#8d5a3b");
    back.ws.close();
  } finally {
    await restarted.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("websocket upgrade honors TRUST_PROXY for the visitor address", async () => {
  const previous = process.env.TRUST_PROXY;
  const restore = () => {
    if (previous === undefined) delete process.env.TRUST_PROXY;
    else process.env.TRUST_PROXY = previous;
  };
  delete process.env.TRUST_PROXY;
  const dir = await tempDir();
  const app = await start({ port: 0, dataDir: dir });
  try {
    const maker = await connect(app.port);
    maker.send({ t: "register", name: "Proxy", password: "right-pass" });
    await maker.next((m) => m.t === "welcome");
    maker.ws.close();

    async function wrongPassword(ip) {
      const headers = { "x-forwarded-proto": "https" };
      if (ip) headers["x-forwarded-for"] = ip;
      const client = await connect(app.port, headers);
      client.send({ t: "login", name: "Proxy", password: "wrong-pass" });
      const err = await client.next((m) => m.t === "err");
      client.ws.close();
      return err.message;
    }

    for (let i = 0; i < 12; i += 1) {
      assert.match(await wrongPassword("203.0.113.10"), /Wrong password/);
    }
    assert.match(await wrongPassword("198.51.100.8"), /Too many tries/);

    process.env.TRUST_PROXY = "1";
    for (let i = 0; i < 12; i += 1) {
      assert.match(await wrongPassword("203.0.113.10, 10.0.0.4"), /Wrong password/);
    }
    assert.match(await wrongPassword("203.0.113.10"), /Too many tries/);
    assert.match(await wrongPassword("198.51.100.8"), /Wrong password/);
  } finally {
    restore();
    await app.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("dev tools reject a non-dev, ban without wiping a save, and spawn for a real dev", async () => {
  const dir = await tempDir();
  const app = await start({ port: 0, dataDir: dir });
  let pipToken = "";
  try {
    const lakai = await connect(app.port);
    const pip = await connect(app.port);
    lakai.send({ t: "register", name: "Lakai", password: "grove-123" });
    const named = await lakai.next((m) => m.t === "welcome");
    assert.equal(named.player.dev, false);
    lakai.send({ t: "class", id: "warrior" });
    await lakai.next((m) => m.t === "full" && m.player.classId === "warrior");

    pip.send({ t: "register", name: "Pip", password: "orchard1" });
    const pipWelcome = await pip.next((m) => m.t === "welcome");
    pipToken = pipWelcome.token;
    assert.equal(pipWelcome.player.dev, false);
    pip.send({ t: "class", id: "thief" });
    await pip.next((m) => m.t === "full" && m.player.classId === "thief");

    pip.send({ t: "dev-ban", name: "Lakai", reason: "nope", dev: true });
    const deniedBan = await pip.next((m) => m.t === "err");
    assert.match(deniedBan.message, /isn't available/);
    pip.send({ t: "dev-spawn", id: "training-blade", tier: "god", qty: 1, dev: true });
    const deniedSpawn = await pip.next((m) => m.t === "err");
    assert.match(deniedSpawn.message, /isn't available/);

    pip.send({ t: "zone", id: "guild" });
    const resting = await pip.next((m) => m.t === "full" && m.player.zoneId === "guild");
    assert.equal(resting.player.inventory.some((item) => item.tier === "god"), false);
    lakai.ws.close();
    pip.ws.close();
  } finally {
    await app.close();
  }

  const saved = JSON.parse(await readFile(path.join(dir, SAVE_NAME), "utf8"));
  const lakaiRow = saved.accounts.find((row) => row.username === "Lakai");
  const pipRow = saved.accounts.find((row) => row.username === "Pip");
  assert.equal(lakaiRow.role, "");
  assert.ok(lakaiRow.id);
  const pipGold = pipRow.player.gold;
  const pipLevel = pipRow.player.level;
  const pipInv = JSON.stringify(pipRow.player.inventory);
  const pipClass = pipRow.player.classId;
  lakaiRow.role = "dev";
  await writeFile(path.join(dir, SAVE_NAME), JSON.stringify(saved));

  const restarted = await start({ port: 0, dataDir: dir });
  try {
    const lakai = await connect(restarted.port);
    const pip = await connect(restarted.port);
    lakai.send({ t: "login", name: "Lakai", password: "grove-123" });
    const welcome = await lakai.next((m) => m.t === "welcome");
    assert.equal(welcome.player.dev, true);
    assert.equal(welcome.player.name, "Lakai");
    pip.send({ t: "login", name: "Pip", password: "orchard1" });
    const pipBack = await pip.next((m) => m.t === "welcome");
    pipToken = pipBack.token;

    lakai.send({ t: "dev-ban", name: "Lakai", minutes: "" });
    const selfBan = await lakai.next((m) => m.t === "err");
    assert.match(selfBan.message, /Dev accounts can't be banned/);

    lakai.send({ t: "dev-ban", name: "Pip", reason: "camping", minutes: 15 });
    const kicked = await pip.next((m) => m.t === "kicked");
    assert.match(kicked.message, /banned/i);
    assert.match(kicked.message, /camping/);
    const listed = await lakai.next((m) => m.t === "dev");
    assert.equal(listed.bans.some((ban) => ban.name === "Pip" && ban.reason === "camping"), true);

    const blocked = await connect(restarted.port);
    blocked.send({ t: "login", name: "Pip", password: "orchard1" });
    const loginBan = await blocked.next((m) => m.t === "err");
    assert.match(loginBan.message, /banned/i);
    blocked.ws.close();

    const resumed = await connect(restarted.port);
    resumed.send({ t: "resume", token: pipToken });
    const resumeBan = await resumed.next((m) => m.t === "err");
    assert.match(resumeBan.message, /banned/i);
    resumed.ws.close();

    lakai.send({ t: "dev-spawn", id: "training-blade", tier: "god", qty: 1 });
    const spawned = await lakai.next((m) => m.t === "full" && m.player.inventory.some((item) => item.templateId === "god-scythe"));
    assert.equal(spawned.player.inventory.filter((item) => item.templateId === "god-scythe").length, 1);
    lakai.ws.close();
  } finally {
    await restarted.close();
  }

  const after = JSON.parse(await readFile(path.join(dir, SAVE_NAME), "utf8"));
  const pipAfter = after.accounts.find((row) => row.username === "Pip");
  assert.equal(pipAfter.player.gold, pipGold);
  assert.equal(pipAfter.player.level, pipLevel);
  assert.equal(pipAfter.player.classId, pipClass);
  assert.equal(JSON.stringify(pipAfter.player.inventory), pipInv);
  assert.equal(after.bans.some((ban) => ban.nameKey === "pip"), true);
  assert.equal(after.audit.some((entry) => entry.action === "ban" && entry.target.includes("Pip") && entry.accountId === lakaiRow.id && entry.at > 0), true);
  assert.equal(after.audit.some((entry) => entry.action === "spawn" && entry.name === "Lakai"), true);

  const restored = await start({ port: 0, dataDir: dir });
  try {
    const lakai = await connect(restored.port);
    lakai.send({ t: "login", name: "Lakai", password: "grove-123" });
    await lakai.next((m) => m.t === "welcome" && m.player.dev === true);
    lakai.send({ t: "dev-unban", name: "Pip" });
    const open = await lakai.next((m) => m.t === "dev");
    assert.equal(open.bans.some((ban) => ban.name === "Pip"), false);

    const pip = await connect(restored.port);
    pip.send({ t: "login", name: "Pip", password: "orchard1" });
    const back = await pip.next((m) => m.t === "welcome");
    assert.equal(back.player.name, "Pip");
    assert.equal(back.player.classId, pipClass);
    pip.ws.close();

    for (let i = 0; i < 7; i += 1) {
      lakai.send({ t: "dev-bans" });
      await lakai.next((m) => m.t === "dev");
    }
    lakai.send({ t: "dev-bans" });
    const slow = await lakai.next((m) => m.t === "err");
    assert.match(slow.message, /Slow down/);
    lakai.ws.close();
  } finally {
    await restored.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("dev lookup, ban, and spawn target a player number, and a name is not a dev grant", async () => {
  const previous = process.env.DEV_ACCOUNT_IDS;
  delete process.env.DEV_ACCOUNT_IDS;
  const dir = await tempDir();
  const app = await start({ port: 0, dataDir: dir });
  let pipNumber = 0;
  let lakaiNumber = 0;
  try {
    const lakai = await connect(app.port);
    const pip = await connect(app.port);
    lakai.send({ t: "register", name: "Lakai", password: "grove-123" });
    const named = await lakai.next((m) => m.t === "welcome");
    lakaiNumber = named.player.playerNumber;
    assert.equal(named.player.dev, false);
    assert.ok(lakaiNumber >= 1001);
    lakai.send({ t: "class", id: "warrior" });
    await lakai.next((m) => m.t === "full" && m.player.playerNumber === lakaiNumber);

    pip.send({ t: "register", name: "Pip", password: "orchard1" });
    const pipWelcome = await pip.next((m) => m.t === "welcome");
    pipNumber = pipWelcome.player.playerNumber;
    assert.equal(pipNumber, lakaiNumber + 1);
    pip.send({ t: "class", id: "thief" });
    await pip.next((m) => m.t === "full");
    pip.send({ t: "dev-lookup", query: `#${lakaiNumber}`, dev: true });
    const denied = await pip.next((m) => m.t === "err");
    assert.match(denied.message, /isn't available/);
    lakai.ws.close();
    pip.ws.close();
  } finally {
    await app.close();
  }

  const saved = JSON.parse(await readFile(path.join(dir, SAVE_NAME), "utf8"));
  const lakaiRow = saved.accounts.find((row) => row.username === "Lakai");
  const pipRow = saved.accounts.find((row) => row.username === "Pip");
  const pipGold = pipRow.player.gold;
  const pipLevel = pipRow.player.level;
  const pipCount = pipRow.player.inventory.length;
  lakaiRow.role = "dev";
  await writeFile(path.join(dir, SAVE_NAME), JSON.stringify(saved));

  const restarted = await start({ port: 0, dataDir: dir });
  try {
    const lakai = await connect(restarted.port);
    lakai.send({ t: "login", name: "Lakai", password: "grove-123" });
    const welcome = await lakai.next((m) => m.t === "welcome");
    assert.equal(welcome.player.dev, true);
    assert.equal(welcome.player.playerNumber, lakaiNumber);

    lakai.send({ t: "dev-lookup", query: `#${pipNumber}` });
    const byNumber = await lakai.next((m) => m.t === "dev" && m.lookup);
    assert.equal(byNumber.lookup.name, "Pip");
    assert.equal(byNumber.lookup.playerNumber, pipNumber);
    assert.equal(byNumber.lookup.banned, false);
    assert.equal(typeof byNumber.lookup.level, "number");

    lakai.send({ t: "dev-lookup", query: "Pip" });
    const byName = await lakai.next((m) => m.t === "dev" && m.lookup?.playerNumber === pipNumber);
    assert.equal(byName.lookup.name, "Pip");

    lakai.send({ t: "dev-ban", number: pipNumber, reason: "camping", minutes: 10 });
    const banned = await lakai.next((m) => m.t === "dev" && m.lookup?.banned);
    assert.match(banned.lookup.banText, /banned/i);

    lakai.send({ t: "dev-spawn", number: pipNumber, id: "training-blade", tier: "god", qty: 1 });
    await lakai.next((m) => m.t === "dev" && m.lookup?.playerNumber === pipNumber);

    lakai.send({ t: "dev-unban", number: pipNumber });
    const open = await lakai.next((m) => m.t === "dev" && m.lookup && m.lookup.banned === false);
    assert.equal(open.lookup.playerNumber, pipNumber);
    lakai.ws.close();
  } finally {
    await restarted.close();
  }

  const after = JSON.parse(await readFile(path.join(dir, SAVE_NAME), "utf8"));
  const pipAfter = after.accounts.find((row) => row.username === "Pip");
  const lakaiAfter = after.accounts.find((row) => row.username === "Lakai");
  assert.equal(pipAfter.playerNumber, pipNumber);
  assert.equal(lakaiAfter.playerNumber, lakaiNumber);
  assert.equal(pipAfter.player.gold, pipGold);
  assert.equal(pipAfter.player.level, pipLevel);
  assert.equal(pipAfter.player.inventory.filter((item) => item.templateId === "god-scythe").length, 1);
  assert.equal(pipAfter.player.inventory.length, pipCount + 1);
  assert.equal(lakaiAfter.player.inventory.some((item) => item.tier === "god"), false);
  lakaiAfter.role = "";
  await writeFile(path.join(dir, SAVE_NAME), JSON.stringify(after));

  process.env.DEV_ACCOUNT_IDS = "Lakai";
  const named = await start({ port: 0, dataDir: dir });
  try {
    const lakai = await connect(named.port);
    lakai.send({ t: "login", name: "Lakai", password: "grove-123" });
    const welcome = await lakai.next((m) => m.t === "welcome");
    assert.equal(welcome.player.dev, false);
    lakai.ws.close();
  } finally {
    await named.close();
  }

  process.env.DEV_ACCOUNT_IDS = `#${lakaiNumber}`;
  const numbered = await start({ port: 0, dataDir: dir });
  try {
    const lakai = await connect(numbered.port);
    lakai.send({ t: "login", name: "Lakai", password: "grove-123" });
    const welcome = await lakai.next((m) => m.t === "welcome");
    assert.equal(welcome.player.dev, true);
    assert.equal(welcome.player.playerNumber, lakaiNumber);
    lakai.ws.close();
  } finally {
    if (previous === undefined) delete process.env.DEV_ACCOUNT_IDS;
    else process.env.DEV_ACCOUNT_IDS = previous;
    await numbered.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("only player 1001 can reset a password, and the new secret replaces the old one", async () => {
  const dir = await tempDir();
  const app = await start({ port: 0, dataDir: dir });
  let pipNumber = 0;
  let pipGold = 0;
  let pipLevel = 0;
  let pipClass = "";
  let pipInv = "";
  let pipToken = "";
  try {
    const lakai = await connect(app.port);
    const pip = await connect(app.port);
    lakai.send({ t: "register", name: "Lakai", password: "grove-123" });
    const named = await lakai.next((m) => m.t === "welcome");
    assert.equal(named.player.playerNumber, 1001);
    assert.equal(named.player.dev, false);
    lakai.send({ t: "class", id: "warrior" });
    await lakai.next((m) => m.t === "full" && m.player.classId === "warrior");
    lakai.send({ t: "zone", id: "guild" });
    await lakai.next((m) => m.t === "full" && m.player.zoneId === "guild");

    pip.send({ t: "register", name: "Pip", password: "orchard1" });
    const pipWelcome = await pip.next((m) => m.t === "welcome");
    pipNumber = pipWelcome.player.playerNumber;
    pipToken = pipWelcome.token;
    assert.equal(pipNumber, 1002);
    pip.send({ t: "class", id: "thief" });
    await pip.next((m) => m.t === "full" && m.player.classId === "thief");
    pip.send({ t: "zone", id: "guild" });
    const resting = await pip.next((m) => m.t === "full" && m.player.zoneId === "guild");
    pipGold = resting.player.gold;
    pipLevel = resting.player.classLevel;
    pipClass = resting.player.classId;
    pipInv = JSON.stringify(resting.player.inventory);

    pip.send({ t: "dev-resetpw", name: "Lakai", password: "stolen-1" });
    const denied = await pip.next((m) => m.t === "err");
    assert.match(denied.message, /isn't available/);
    assert.equal(JSON.stringify(denied).includes("stolen-1"), false);

    lakai.send({ t: "dev-resetpw", query: "Pip" });
    const alsoDenied = await lakai.next((m) => m.t === "err");
    assert.match(alsoDenied.message, /isn't available/);
    lakai.ws.close();
    pip.ws.close();
  } finally {
    await app.close();
  }

  const saved = JSON.parse(await readFile(path.join(dir, SAVE_NAME), "utf8"));
  const lakaiRow = saved.accounts.find((row) => row.username === "Lakai");
  const pipRow = saved.accounts.find((row) => row.username === "Pip");
  const pipHash = pipRow.passHash;
  const pipSalt = pipRow.passSalt;
  const lakaiHash = lakaiRow.passHash;
  const lakaiSalt = lakaiRow.passSalt;
  assert.equal(pipRow.player.gold, pipGold);
  assert.equal(pipRow.player.level, pipLevel);
  assert.equal(JSON.stringify(pipRow.player.inventory), pipInv);
  lakaiRow.role = "dev";
  pipRow.role = "dev";
  await writeFile(path.join(dir, SAVE_NAME), JSON.stringify(saved));

  let restarted;
  let tempPassword = "";
  try {
    restarted = await start({ port: 0, dataDir: dir });
    const lakai = await connect(restarted.port);
    const pip = await connect(restarted.port);
    lakai.send({ t: "login", name: "Lakai", password: "grove-123" });
    const welcome = await lakai.next((m) => m.t === "welcome");
    assert.equal(welcome.player.dev, true);
    assert.equal(welcome.player.playerNumber, 1001);

    pip.send({ t: "login", name: "Pip", password: "orchard1" });
    const pipBack = await pip.next((m) => m.t === "welcome");
    pipToken = pipBack.token;
    assert.equal(pipBack.player.dev, true);
    assert.equal(pipBack.player.playerNumber, 1002);
    assert.equal(pipBack.player.gold, pipGold);
    assert.equal(JSON.stringify(pipBack.player.inventory), pipInv);

    pip.send({ t: "dev-resetpw", number: 1001, password: "not-the-one" });
    const deniedDev = await pip.next((m) => m.t === "err");
    assert.match(deniedDev.message, /isn't available/);
    assert.equal(JSON.stringify(deniedDev).includes("not-the-one"), false);

    lakai.send({ t: "dev-resetpw", query: "Nobody" });
    const missing = await lakai.next((m) => m.t === "err");
    assert.match(missing.message, /No hero/);

    lakai.send({ t: "dev-resetpw", name: "Pip", password: "short" });
    const tooShort = await lakai.next((m) => m.t === "err");
    assert.match(tooShort.message, /6/);
    assert.equal(tooShort.message.includes("short"), false);

    lakai.send({ t: "dev-resetpw", number: pipNumber });
    const reset = await lakai.next((m) => m.t === "dev" && m.resetpw);
    tempPassword = reset.resetpw.tempPassword;
    assert.equal(reset.resetpw.name, "Pip");
    assert.equal(reset.resetpw.playerNumber, pipNumber);
    assert.equal(tempPassword.length, 12);
    assert.match(tempPassword, /^[23456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz]{12}$/);
    assert.equal(JSON.stringify(reset.bans || "").includes(tempPassword), false);

    const kicked = await pip.next((m) => m.t === "kicked");
    assert.match(kicked.message, /password was reset/i);
    assert.equal(kicked.message.includes(tempPassword), false);

    const resumed = await connect(restarted.port);
    resumed.send({ t: "resume", token: pipToken });
    const faded = await resumed.next((m) => m.t === "err");
    assert.match(faded.message, /session faded/i);
    resumed.ws.close();

    const oldLogin = await connect(restarted.port);
    oldLogin.send({ t: "login", name: "Pip", password: "orchard1" });
    const wrong = await oldLogin.next((m) => m.t === "err");
    assert.match(wrong.message, /Wrong password/);
    oldLogin.ws.close();

    const fresh = await connect(restarted.port);
    fresh.send({ t: "login", name: "Pip", password: tempPassword });
    const back = await fresh.next((m) => m.t === "welcome");
    assert.equal(back.player.name, "Pip");
    assert.equal(back.player.classId, pipClass);
    assert.equal(back.player.classLevel, pipLevel);
    assert.equal(back.player.gold, pipGold);
    assert.equal(JSON.stringify(back.player.inventory), pipInv);
    fresh.ws.close();

    lakai.send({ t: "dev-resetpw", query: "Pip", password: "vale-999" });
    const custom = await lakai.next((m) => m.t === "dev" && m.resetpw?.tempPassword === "vale-999");
    assert.equal(custom.resetpw.name, "Pip");
    assert.equal(custom.resetpw.playerNumber, pipNumber);

    const stale = await connect(restarted.port);
    stale.send({ t: "login", name: "Pip", password: tempPassword });
    const staleErr = await stale.next((m) => m.t === "err");
    assert.match(staleErr.message, /Wrong password/);
    stale.ws.close();

    const customLogin = await connect(restarted.port);
    customLogin.send({ t: "login", name: "Pip", password: "vale-999" });
    const customWelcome = await customLogin.next((m) => m.t === "welcome");
    assert.equal(customWelcome.player.gold, pipGold);
    assert.equal(customWelcome.player.classLevel, pipLevel);
    assert.equal(JSON.stringify(customWelcome.player.inventory), pipInv);
    customLogin.ws.close();

    let slowed = false;
    for (let i = 0; i < 12 && !slowed; i += 1) {
      lakai.send({ t: "dev-resetpw", name: "Pip", password: "vale-999" });
      const msg = await lakai.next((m) => m.t === "dev" || m.t === "err");
      if (msg.t === "err") {
        assert.match(msg.message, /Slow down/);
        assert.equal(msg.message.includes("vale-999"), false);
        slowed = true;
      } else {
        assert.equal(msg.resetpw.tempPassword, "vale-999");
      }
    }
    assert.equal(slowed, true);
    lakai.ws.close();
  } finally {
    await restarted?.close();
  }

  try {
  const after = JSON.parse(await readFile(path.join(dir, SAVE_NAME), "utf8"));
  const pipAfter = after.accounts.find((row) => row.username === "Pip");
  const lakaiAfter = after.accounts.find((row) => row.username === "Lakai");
  assert.notEqual(pipAfter.passHash, pipHash);
  assert.notEqual(pipAfter.passSalt, pipSalt);
  assert.equal(lakaiAfter.passHash, lakaiHash);
  assert.equal(lakaiAfter.passSalt, lakaiSalt);
  assert.equal(pipAfter.player.gold, pipGold);
  assert.equal(pipAfter.player.level, pipLevel);
  assert.equal(pipAfter.player.classId, pipClass);
  assert.equal(JSON.stringify(pipAfter.player.inventory), pipInv);
  assert.equal(pipAfter.playerNumber, pipNumber);
  assert.equal(pipAfter.id, pipRow.id);
  assert.equal(pipAfter.role, "dev");
  assert.equal(lakaiAfter.playerNumber, 1001);
  assert.equal(lakaiAfter.role, "dev");
  const blob = JSON.stringify(after);
  assert.equal(blob.includes("vale-999"), false);
  assert.equal(blob.includes("orchard1"), false);
  assert.equal(blob.includes(tempPassword), false);
  assert.equal(blob.includes("stolen-1"), false);
  const audits = after.audit.filter((entry) => entry.action === "resetpw");
  assert.ok(audits.length >= 1);
  for (const entry of audits) {
    assert.equal(entry.detail, "");
    assert.equal(entry.name, "Lakai");
    assert.equal(entry.target, "#1002 Pip");
    assert.equal(entry.accountId, lakaiRow.id);
    assert.equal(JSON.stringify(entry).includes("vale-999"), false);
    assert.equal(JSON.stringify(entry).includes(tempPassword), false);
  }
  assert.equal(after.sessions.some((row) => row.hash === createHash("sha256").update(pipToken).digest("hex")), false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("a friend request by player number survives a restart", async () => {
  const dir = await tempDir();
  const app = await start({ port: 0, dataDir: dir });
  let pipNumber = 0;
  try {
    const lakai = await connect(app.port);
    const pip = await connect(app.port);
    lakai.send({ t: "register", name: "Lakai", password: "grove-123" });
    const welcomed = await lakai.next((m) => m.t === "welcome" || m.t === "err");
    if (welcomed.t === "err") throw new Error(`register ${welcomed.message}`);
    lakai.send({ t: "class", id: "warrior" });
    const lakaiClass = await lakai.next((m) => m.t === "err" || (m.t === "full" && m.player.classId === "warrior"));
    if (lakaiClass.t === "err") throw new Error(`lakai class ${lakaiClass.message}`);
    pip.send({ t: "register", name: "Pip", password: "orchard1" });
    const named = await pip.next((m) => m.t === "welcome");
    pipNumber = named.player.playerNumber;
    pip.send({ t: "class", id: "thief" });
    const pipClass = await pip.next((m) => m.t === "err" || (m.t === "full" && m.player.classId === "thief"));
    if (pipClass.t === "err") throw new Error(`class ${pipClass.message}`);
    lakai.send({ t: "friend-ask", name: `#${pipNumber}` });
    const asked = await lakai.next((m) => m.t === "err" || (m.t === "full" && m.player.social?.outgoing?.length));
    if (asked.t === "err") throw new Error(asked.message);
    assert.equal(asked.player.social.outgoing[0].name, "Pip");
    const note = await pip.next((m) => m.t === "notice" || m.t === "err");
    if (note.t === "err") throw new Error(`pip ${note.message}`);
    assert.match(note.message, /friend request/);
    assert.equal(note.social.incoming[0].name, "Lakai");
    lakai.send({ t: "friend-ask", name: "Pip" });
    const duplicate = await lakai.next((m) => m.t === "err");
    assert.match(duplicate.message, /already|Wait/);
    lakai.send({ t: "friend-ask", name: "Lakai" });
    const self = await lakai.next((m) => m.t === "err");
    assert.match(self.message, /yourself/);
    lakai.ws.close();
    pip.ws.close();
  } finally {
    await app.close();
  }

  const restarted = await start({ port: 0, dataDir: dir });
  try {
    const pip = await connect(restarted.port);
    pip.send({ t: "login", name: "Pip", password: "orchard1" });
    const back = await pip.next((m) => m.t === "welcome");
    assert.equal(back.player.social.incoming.some((row) => row.name === "Lakai"), true);
    pip.send({ t: "friend-answer", name: "Lakai", accept: true });
    const accepted = await pip.next((m) => m.t === "full" && m.player.social.friends.length);
    assert.equal(accepted.player.social.friends[0].name, "Lakai");
    assert.equal(accepted.player.social.incoming.length, 0);
    pip.ws.close();
  } finally {
    await restarted.close();
  }

  const again = await start({ port: 0, dataDir: dir });
  try {
    const lakai = await connect(again.port);
    lakai.send({ t: "login", name: "Lakai", password: "grove-123" });
    const back = await lakai.next((m) => m.t === "welcome");
    assert.equal(back.player.social.friends.some((row) => row.name === "Pip"), true);
    lakai.send({ t: "friend-remove", name: `#${pipNumber}` });
    const removed = await lakai.next((m) => m.t === "full");
    assert.equal(removed.player.social.friends.length, 0);
    lakai.ws.close();
  } finally {
    await again.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("persistStamp ignores the tick clock and keeps real progress", () => {
  const player = {
    gold: 3,
    xp: 10,
    level: 2,
    classId: "warrior",
    zoneId: "guild",
    hp: 20.2,
    lastSimAt: 1,
    cool: { swing: 9 },
    input: { left: true },
    body: { x: 10.2, y: 40.4, vx: 3, facing: 1 },
    inventory: [{ id: "a" }],
  };
  const first = persistStamp(player);
  player.lastSimAt = 50;
  player.cool.swing = 0;
  player.input = {};
  player.body.vx = 0;
  player.body.x = 10.4;
  assert.equal(persistStamp(player), first);
  player.gold = 4;
  assert.notEqual(persistStamp(player), first);
  player.gold = 3;
  player.body.x = 11.1;
  assert.notEqual(persistStamp(player), first);
});

test("an idle hero does not rewrite the save, and a real change does", async () => {
  const dir = await tempDir();
  const app = await start({ port: 0, dataDir: dir });
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const savePath = path.join(dir, SAVE_NAME);
  try {
    const hero = await connect(app.port);
    hero.send({ t: "register", name: "Lakai", password: "grove-123" });
    await hero.next((m) => m.t === "welcome");
    hero.send({ t: "class", id: "warrior" });
    await hero.next((m) => m.t === "full" && m.player.classId === "warrior");
    hero.send({ t: "zone", id: "guild" });
    await hero.next((m) => m.t === "full" && m.player.zoneId === "guild");
    await wait(2600);
    const settled = await readFile(savePath, "utf8");
    assert.match(settled, /"zoneId":"guild"/);
    await wait(3000);
    assert.equal(await readFile(savePath, "utf8"), settled);
    hero.send({ t: "chat", text: "hello grove" });
    await wait(2600);
    const changed = await readFile(savePath, "utf8");
    assert.notEqual(changed, settled);
    assert.match(changed, /hello grove/);
    const row = JSON.parse(changed).accounts.find((entry) => entry.username === "Lakai");
    assert.equal(row.player.classId, "warrior");
    assert.equal(row.player.zoneId, "guild");
    assert.equal(typeof row.player.gold, "number");
    hero.ws.close();
  } finally {
    await app.close();
    await rm(dir, { recursive: true, force: true });
  }
});
