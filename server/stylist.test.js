import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { WebSocket } from "ws";
import { start } from "./index.js";
import { MAPS } from "./maps.js";

function connect(port) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket("ws://127.0.0.1:" + port + "/ws");
    const messages = [];
    let waiter = null;
    ws.on("message", (buf) => {
      messages.push(JSON.parse(buf.toString()));
      if (waiter) { const wake = waiter; waiter = null; wake(); }
    });
    ws.on("error", reject);
    ws.on("open", () => resolve({
      ws,
      send: (obj) => ws.send(JSON.stringify(obj)),
      next(pred, timeout = 6000) {
        return new Promise((res, rej) => {
          const timer = setTimeout(() => rej(new Error("timeout")), timeout);
          const pump = () => {
            const i = messages.findIndex(pred);
            if (i >= 0) { clearTimeout(timer); res(messages.splice(i, 1)[0]); return; }
            waiter = pump;
          };
          pump();
        });
      },
    }));
  });
}

test("the Stylist counter stands beside the Class Master in the Guild Hall", () => {
  const npcs = MAPS.guild.npcs;
  const master = npcs.find((n) => n.id === "class-master");
  const stylist = npcs.find((n) => n.id === "stylist");
  assert.deepEqual({ x: master.x, y: master.y, w: master.w, h: master.h }, { x: 448, y: 360, w: 176, h: 126 });
  assert.equal(stylist.name, "Stylist");
  assert.equal(stylist.y, master.y);
  assert.ok(stylist.x + stylist.w <= master.x, "stylist is left of the class master, no overlap");
  assert.ok(stylist.x + stylist.w < master.x, "stylist stays on the left side of the class master");
  // The shoji door painted on the guild wall spans about x 339-461: the counter must not overlap it.
  assert.ok(stylist.x + stylist.w <= 339, "stylist does not overlap the shoji door on the wall");
  // The way-out door (x 16-74) and the quest board above it (ends about x 150) stay clear.
  const out = MAPS.guild.portals.find((d) => d.id === "out");
  assert.ok(stylist.x >= out.x + out.w + 40 && stylist.x >= 150, "stylist is clear of the exit door and quest board");
  assert.equal(stylist.x, 156);
});

test("saving a look at the Stylist: valid, invalid, and class/items unchanged", { timeout: 40000 }, async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "acv-stylist-"));
  let app = await start({ port: 0, dataDir: dir });
  const name = "StyTest" + Math.floor(Math.random() * 100000);
  const key = name.toLowerCase();
  try {
    const c = await connect(app.port);
    c.send({ t: "register", name, password: "grove-123" });
    await c.next((m) => m.t === "welcome");
    c.send({ t: "class", id: "thief" });
    await c.next((m) => m.t === "full" && m.player.classId === "thief");
    const player = app.store.get(key);
    const snap = () => JSON.stringify({
      classId: player.classId, inventory: player.inventory, equipment: player.equipment,
      gold: player.gold, level: player.level, stats: player.stats, paths: player.paths, skills: player.skills,
    });
    const before = snap();

    // Valid look.
    c.send({ t: "look", look: { ...(player.look || {}), hair: "#3aa57a", skin: "#8d5a3b", outfitPrimary: "#7b4bb3" } });
    const saved = await c.next((m) => (m.t === "full" && m.player.look?.hair === "#3aa57a") || m.t === "err");
    assert.equal(saved.t, "full");
    assert.equal(saved.player.look.skin, "#8d5a3b");
    assert.equal(saved.player.look.outfitPrimary, "#7b4bb3");
    assert.equal(snap(), before, "class, items, gold and stats unchanged");

    // Invalid values are cleaned the same way creation cleans them.
    c.send({ t: "look", look: { hair: "not-a-color", skin: "#123456", eyes: "#4a7bd0", bogus: 1 } });
    const cleaned = await c.next((m) => (m.t === "full" && m.player.look?.eyes === "#4a7bd0") || m.t === "err");
    assert.equal(cleaned.t, "full");
    assert.match(cleaned.player.look.hair, /^#[0-9a-f]{6}$/);
    assert.notEqual(cleaned.player.look.skin, "#123456", "skin stays on the whitelist");
    assert.equal("bogus" in cleaned.player.look, false);

    // Missing look is refused and leaves the saved look alone.
    const keep = JSON.stringify(player.look);
    c.send({ t: "look" });
    const refused = await c.next((m) => m.t === "err" || m.t === "full");
    assert.equal(refused.t, "err");
    assert.equal(JSON.stringify(player.look), keep);
    c.send({ t: "look", look: "blue" });
    assert.equal((await c.next((m) => m.t === "err" || m.t === "full")).t, "err");

    // Bad body choice refused; look untouched.
    c.send({ t: "look", look: { hair: "#c0392b" }, bodyId: "dragon" });
    assert.equal((await c.next((m) => m.t === "err" || m.t === "full")).t, "err");
    assert.equal(JSON.stringify(player.look), keep);
    assert.equal(snap(), before);
    c.ws.close();

    await app.close();
    app = await start({ port: 0, dataDir: dir });
    const again = app.store.get(key);
    assert.equal(JSON.stringify(again.look), keep, "look persisted across restart");
    assert.equal(again.classId, "thief");
  } finally {
    await app.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("class switching still works at the Class Master counter", { timeout: 40000 }, async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "acv-stylist-cm-"));
  const app = await start({ port: 0, dataDir: dir });
  try {
    const c = await connect(app.port);
    c.send({ t: "register", name: "StyCm" + Math.floor(Math.random() * 100000), password: "grove-123" });
    const w = await c.next((m) => m.t === "welcome");
    c.send({ t: "class", id: "warrior" });
    await c.next((m) => m.t === "full" && m.player.classId === "warrior");
    const player = app.store.get(w.player.id);
    c.send({ t: "classchange", id: "mage" });
    assert.equal((await c.next((m) => m.t === "err" || (m.t === "full" && m.player.classId === "mage"))).t, "err");
    c.send({ t: "zone", id: "guild" });
    await c.next((m) => m.t === "full" && m.player.zoneId === "guild");
    player.body.x = 520;
    c.send({ t: "classchange", id: "mage" });
    const ok = await c.next((m) => m.t === "err" || (m.t === "full" && m.player.classId === "mage"));
    assert.equal(ok.t, "full");
    c.ws.close();
  } finally {
    await app.close();
    await rm(dir, { recursive: true, force: true });
  }
});
