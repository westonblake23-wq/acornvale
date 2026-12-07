import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { WebSocket } from "ws";
import { SAVE_NAME } from "./store.js";
import { start } from "./index.js";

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
              rejectNext(new Error(`timeout; saw ${messages.map((m) => m.t).join(",")}`));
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
    lakai.send({ t: "auth", name: "Lakai", pin: "1234" });
    const welcome = await lakai.next((m) => m.t === "welcome");
    assert.equal(welcome.player.name, "Lakai");
    assert.equal(welcome.player.classId, null);
    assert.equal(JSON.stringify(welcome).includes("pinHash"), false);
    lakai.send({ t: "class", id: "warrior" });
    const full = await lakai.next((m) => m.t === "full" && m.player.classId === "warrior");
    assert.equal(full.player.stats.str, 14);

    pip.send({ t: "auth", name: "Pip", pin: "5678" });
    await pip.next((m) => m.t === "welcome");
    pip.send({ t: "class", id: "archer" });
    await pip.next((m) => m.t === "full" && m.player.classId === "archer");

    const tick = await lakai.next((m) => m.t === "tick" && m.others.some((o) => o.name === "Pip"));
    assert.equal(tick.others.find((o) => o.name === "Pip").classId, "archer");
    assert.equal(tick.here, 2);

    pip.send({ t: "chat", text: "  hi from the orchard  " });
    const chat = await lakai.next((m) => m.t === "chat");
    assert.equal(chat.msg.from, "Pip");
    assert.equal(chat.msg.text, "hi from the orchard");

    const intruder = await connect(app.port);
    intruder.send({ t: "auth", name: "Lakai", pin: "0000" });
    const err = await intruder.next((m) => m.t === "err");
    assert.match(err.message, /PIN/);
    intruder.ws.close();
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
  hero.send({ t: "auth", name: "Moth", pin: "2468" });
  await hero.next((m) => m.t === "welcome");
  hero.send({ t: "class", id: "mage" });
  await hero.next((m) => m.t === "full");
  hero.ws.close();
  await app.close();

  const file = path.join(dir, SAVE_NAME);
  const saved = JSON.parse(await readFile(file, "utf8"));
  const key = Object.keys(saved.players)[0];
  const beforeLevel = saved.players[key].level;
  const beforeXp = saved.players[key].xp;
  saved.players[key].lastSimAt = Date.now() - 60 * 60 * 1000;
  await writeFile(file, JSON.stringify(saved));

  const restarted = await start({ port: 0, dataDir: dir });
  try {
    const back = await connect(restarted.port);
    back.send({ t: "auth", name: "Moth", pin: "2468" });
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
    maker.send({ t: "auth", name: "Proxy", pin: "1111" });
    await maker.next((m) => m.t === "welcome");
    maker.ws.close();

    async function wrongPin(ip) {
      const headers = { "x-forwarded-proto": "https" };
      if (ip) headers["x-forwarded-for"] = ip;
      const client = await connect(app.port, headers);
      client.send({ t: "auth", name: "Proxy", pin: "0000" });
      const err = await client.next((m) => m.t === "err");
      client.ws.close();
      return err.message;
    }

    for (let i = 0; i < 12; i += 1) {
      assert.match(await wrongPin("203.0.113.10"), /Wrong PIN/);
    }
    assert.match(await wrongPin("198.51.100.8"), /Too many tries/);

    process.env.TRUST_PROXY = "1";
    for (let i = 0; i < 12; i += 1) {
      assert.match(await wrongPin("203.0.113.10, 10.0.0.4"), /Wrong PIN/);
    }
    assert.match(await wrongPin("203.0.113.10"), /Too many tries/);
    assert.match(await wrongPin("198.51.100.8"), /Wrong PIN/);
  } finally {
    restore();
    await app.close();
    await rm(dir, { recursive: true, force: true });
  }
});
