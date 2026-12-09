import assert from "node:assert/strict";
import net from "node:net";
import test from "node:test";
import { createStore } from "./store.js";
import {
  BOOT_DB_TIMEOUT_MS,
  connectionStringForPool,
  isDbTimeout,
  openPool,
  pgPoolConfig,
  redactedDbHost,
} from "./pg-config.js";

function packet(type, body = Buffer.alloc(0)) {
  const head = Buffer.alloc(5);
  head[0] = type;
  head.writeInt32BE(4 + body.length, 1);
  return Buffer.concat([head, body]);
}

function textPacket(type, text) {
  return packet(type, Buffer.from(`${text}\0`));
}

function startFakePooler() {
  const sockets = new Set();
  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    let buf = Buffer.alloc(0);
    let ready = false;
    const startupHas = (needle) => buf.subarray(0, buf.readInt32BE(0)).includes(Buffer.from(needle));
    socket.on("data", (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      if (!ready) {
        if (buf.length < 4) return;
        const length = buf.readInt32BE(0);
        if (buf.length < length) return;
        if (startupHas("statement_timeout") || startupHas("lock_timeout") || startupHas("channel_binding")) return;
        buf = buf.subarray(length);
        const param = packet(0x53, Buffer.from("client_encoding\0UTF8\0"));
        const auth = packet(0x52, Buffer.from([0, 0, 0, 0]));
        const readyForQuery = packet(0x5a, Buffer.from("I"));
        socket.write(Buffer.concat([auth, param, readyForQuery]));
        ready = true;
      }
      while (ready && buf.length >= 5) {
        const type = buf[0];
        const length = buf.readInt32BE(1);
        if (buf.length < 1 + length) return;
        buf = buf.subarray(1 + length);
        if (type === 0x51) {
          socket.write(Buffer.concat([textPacket(0x43, "SELECT 0"), packet(0x5a, Buffer.from("I"))]));
        } else if (type === 0x50) {
          socket.write(packet(0x31, Buffer.alloc(0)));
        } else if (type === 0x42) {
          socket.write(packet(0x32, Buffer.alloc(0)));
        } else if (type === 0x44) {
          socket.write(packet(0x6e, Buffer.alloc(0)));
        } else if (type === 0x45) {
          socket.write(textPacket(0x43, "SELECT 0"));
        } else if (type === 0x53) {
          socket.write(packet(0x5a, Buffer.from("I")));
        } else if (type === 0x58) {
          socket.end();
        } else if (type === 0x48 || type === 0x43) {
          if (type === 0x43) socket.write(packet(0x33, Buffer.alloc(0)));
        }
      }
    });
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({
        server,
        sockets,
        url: `postgres://acorn:secret@127.0.0.1:${port}/acorn?sslmode=require&channel_binding=require`,
      });
    });
  });
}

function stopFake(fake) {
  for (const socket of fake.sockets) socket.destroy();
  return new Promise((resolve) => fake.server.close(resolve));
}

test("pool config keeps tls and timeouts off the pooler startup packet", () => {
  const raw = "postgresql://owner:s3cret@ep-example-pooler.us-east-1.aws.neon.tech/acorn?sslmode=require&channel_binding=require";
  const config = pgPoolConfig(raw);
  assert.equal(config.statement_timeout, undefined);
  assert.equal(config.lock_timeout, undefined);
  assert.equal(config.connectionTimeoutMillis, BOOT_DB_TIMEOUT_MS);
  assert.equal(config.query_timeout, BOOT_DB_TIMEOUT_MS);
  assert.deepEqual(config.ssl, { rejectUnauthorized: false });
  assert.equal(config.connectionString.includes("sslmode"), false);
  assert.equal(config.connectionString.includes("channel_binding"), false);
  assert.equal(config.connectionString.includes("s3cret"), true);
  assert.equal(connectionStringForPool(raw).includes("sslmode"), false);
  assert.equal(redactedDbHost(raw), "ep-example-pooler.us-east-1.aws.neon.tech");
  assert.equal(redactedDbHost(raw).includes("s3cret"), false);
});

test("a pooler-like server boots the store when startup parameters stay quiet", async () => {
  const fake = await startFakePooler();
  const logs = [];
  const realLog = console.log;
  console.log = (line) => logs.push(String(line));
  try {
    const store = await createStore("/tmp/unused-acornvale", fake.url);
    assert.equal(store.count(), 0);
    assert.match(logs.join("\n"), /\[db\] using 127\.0\.0\.1:\d+/);
    await store.close();
  } finally {
    console.log = realLog;
    await stopFake(fake);
  }
});

test("a pooler that ignores statement_timeout startup times out instead of hanging", async () => {
  const fake = await startFakePooler();
  const logs = [];
  const opened = await openPool(fake.url, { max: 1, timeoutMs: 300, log: () => {} });
  opened.pool.options.statement_timeout = 5000;
  const original = console.error;
  console.error = (line) => logs.push(String(line));
  const started = Date.now();
  try {
    await assert.rejects(opened.query("SELECT 1"));
    const elapsed = Date.now() - started;
    assert.ok(elapsed < 2000, `waited ${elapsed}ms`);
    assert.equal(logs.some((line) => line.includes("[db] timeout:") && line.includes("127.0.0.1")), true);
    assert.equal(isDbTimeout({ message: "Query read timeout" }), true);
  } finally {
    console.error = original;
    await Promise.race([
      opened.pool.end().catch(() => {}),
      new Promise((resolve) => setTimeout(resolve, 400)),
    ]);
    await stopFake(fake);
  }
});
