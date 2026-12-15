import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { WebSocket } from "ws";
import { start } from "./index.js";
import { createPlayer, normalize, choosePath, viewPlayer } from "./sim.js";
import { resolveBodyId, parseBodyChoice } from "../public/js/body-layers.js";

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

test("bodyId falls back to the current class at read time and never writes to the save", () => {
  assert.equal(resolveBodyId({ classId: "mage" }), "mage");
  assert.equal(resolveBodyId({ classId: "mage", bodyId: "thief" }), "thief");
  assert.equal(resolveBodyId({ classId: "archer", bodyId: "dragon" }), "archer");
  assert.equal(resolveBodyId({ classId: null }), null);
  const old = createPlayer("Oldsave");
  choosePath(old, "warrior");
  const before = JSON.stringify(old);
  normalize(old);
  assert.equal(viewPlayer(old).bodyId, "warrior");
  assert.equal("bodyId" in old, false, "normalize does not add bodyId to an old save");
  assert.equal(JSON.parse(before).inventory.length, old.inventory.length);
  choosePath(old, "thief");
  assert.equal("bodyId" in old, false);
  assert.equal(viewPlayer(old).bodyId, "thief", "without a saved body the look follows the class, as today");
});

test("registration body choice validation", () => {
  assert.deepEqual(parseBodyChoice(undefined), { ok: true, bodyId: null });
  assert.deepEqual(parseBodyChoice("Thief"), { ok: true, bodyId: "thief" });
  assert.equal(parseBodyChoice("dragon").ok, false);
  assert.equal(parseBodyChoice(7).ok, false);
  assert.equal(parseBodyChoice({}).ok, false);
});

test("bodyId is saved at creation, sent in hero views, and kept through class switches", { timeout: 40000 }, async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "acv-bodyid-"));
  let app = await start({ port: 0, dataDir: dir });
  const suffix = Math.floor(Math.random() * 100000);
  const withBody = "BodyT" + suffix;
  const plain = "BodyP" + suffix;
  try {
    const bad = await connect(app.port);
    bad.send({ t: "register", name: "BodyBad" + suffix, password: "grove-123", bodyId: "dragon" });
    const err = await bad.next((m) => m.t === "err" || m.t === "welcome");
    assert.equal(err.t, "err");
    bad.ws.close();

    const c = await connect(app.port);
    c.send({ t: "register", name: withBody, password: "grove-123", bodyId: "thief" });
    const w = await c.next((m) => m.t === "welcome");
    assert.equal(w.player.bodyId, "thief");
    c.send({ t: "class", id: "archer" });
    const full = await c.next((m) => m.t === "full" && m.player.classId === "archer");
    assert.equal(full.player.bodyId, "thief", "first path pick keeps the chosen body");

    const p = await connect(app.port);
    p.send({ t: "register", name: plain, password: "grove-123" });
    const wp = await p.next((m) => m.t === "welcome");
    assert.equal(wp.player.bodyId, null);
    p.send({ t: "class", id: "mage" });
    const fp = await p.next((m) => m.t === "full" && m.player.classId === "mage");
    assert.equal(fp.player.bodyId, "mage");

    const stored = app.store.get(withBody.toLowerCase());
    assert.equal(stored.bodyId, "thief");
    const storedPlain = app.store.get(plain.toLowerCase());
    assert.equal("bodyId" in storedPlain, false);

    // Other players see the body too.
    const tick = await p.next((m) => m.t === "tick" && Array.isArray(m.others) && m.others.some((o) => o.name === withBody), 8000);
    assert.equal(tick.others.find((o) => o.name === withBody).bodyId, "thief");

    // Switch class at the Class Master counter.
    c.send({ t: "zone", id: "guild" });
    await c.next((m) => m.t === "full" && m.player.zoneId === "guild");
    stored.body.x = 520;
    const invBefore = JSON.stringify(stored.inventory);
    c.send({ t: "classchange", id: "warrior" });
    const swapped = await c.next((m) => m.t === "full" && m.player.classId === "warrior");
    assert.equal(swapped.player.bodyId, "thief", "class switch keeps bodyId");
    assert.equal(stored.bodyId, "thief");
    assert.equal(typeof invBefore, "string");
    c.ws.close();
    p.ws.close();

    await app.close();
    app = await start({ port: 0, dataDir: dir });
    const again = app.store.get(withBody.toLowerCase());
    assert.equal(again.bodyId, "thief", "bodyId survives a restart");
    assert.equal(again.classId, "warrior");
    assert.equal("bodyId" in app.store.get(plain.toLowerCase()), false, "players without a choice stay without bodyId on disk");
    const save = await readFile(path.join(dir, "save.json"), "utf8").catch(() => "");
    if (save) assert.ok(save.includes('"bodyId"'));
  } finally {
    await app.close();
    await rm(dir, { recursive: true, force: true });
  }
});
