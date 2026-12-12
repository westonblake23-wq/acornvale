import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { WebSocket } from "ws";
import { start } from "./index.js";

function connect(port) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket("ws://127.0.0.1:" + port + "/ws");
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
    ws.on("open", () => resolve({
      ws,
      send: (obj) => ws.send(JSON.stringify(obj)),
      next(pred, timeout = 6000) {
        return new Promise((res, rej) => {
          const timer = setTimeout(() => rej(new Error("timeout")), timeout);
          const pump = () => {
            const i = messages.findIndex(pred);
            if (i >= 0) {
              clearTimeout(timer);
              res(messages.splice(i, 1)[0]);
              return;
            }
            waiter = pump;
          };
          pump();
        });
      },
    }));
  });
}

test("class changes are only accepted at the Class Master counter", { timeout: 30000 }, async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "acv-classmaster-"));
  const app = await start({ port: 0, dataDir: dir });
  try {
    const c = await connect(app.port);
    c.send({ t: "register", name: "Counter" + Math.floor(Math.random() * 10000), password: "grove-123" });
    const welcome = await c.next((m) => m.t === "welcome");
    const key = welcome.player.id;
    // First pick on the job screen still works away from the counter.
    c.send({ t: "class", id: "warrior" });
    await c.next((m) => m.t === "full" && m.player.classId === "warrior");
    const player = app.store.get(key) || [...(app.store.all?.() || [])].find((p) => p.nameKey === key);
    assert.ok(player, "player in store");

    // Far away (starting grove): rejected, class unchanged.
    c.send({ t: "classchange", id: "mage" });
    const denied = await c.next((m) => m.t === "err" || (m.t === "full" && m.player.classId === "mage"));
    assert.equal(denied.t, "err");
    assert.equal(denied.message, "Visit the Class Master to change class");
    assert.equal(player.classId, "warrior");

    // In the Guild Hall but across the room from the counter: rejected.
    c.send({ t: "zone", id: "guild" });
    await c.next((m) => m.t === "full" && m.player.zoneId === "guild");
    player.body.x = 20;
    c.send({ t: "classchange", id: "mage" });
    const denied2 = await c.next((m) => m.t === "err" || (m.t === "full" && m.player.classId === "mage"));
    assert.equal(denied2.t, "err");
    assert.equal(player.classId, "warrior");

    // At the counter: accepted.
    player.body.x = 520;
    c.send({ t: "classchange", id: "mage" });
    const ok = await c.next((m) => m.t === "err" || (m.t === "full" && m.player.classId === "mage"));
    assert.equal(ok.t, "full");
    assert.equal(player.classId, "mage");
    c.ws.close();
  } finally {
    await app.close();
    await rm(dir, { recursive: true, force: true });
  }
});
