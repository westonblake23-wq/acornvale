import assert from "node:assert/strict";
import test from "node:test";
import {
  MIGRATION_ID,
  accountChecksum,
  isReadOnlySql,
  migrateToNewDatabase,
  publicDbError,
  sameDatabase,
  sequenceValue,
} from "./db-migrate.js";

function createMemDb(seed = {}) {
  const committed = {
    tables: structuredClone(seed),
    seq: 1000,
  };
  let tx = null;
  const state = () => tx || committed;
  const db = {
    writes: [],
    async query(sql, params = []) {
      const text = String(sql).trim().toLowerCase();
      if (!isReadOnlySql(sql)) db.writes.push(text.slice(0, 40));
      if (text.startsWith("set local")) return { rows: [] };
      if (text.startsWith("begin")) {
        tx = structuredClone(committed);
        return { rows: [] };
      }
      if (text.startsWith("commit")) {
        committed.tables = tx.tables;
        committed.seq = tx.seq;
        tx = null;
        return { rows: [] };
      }
      if (text.startsWith("rollback")) {
        tx = null;
        return { rows: [] };
      }
      if (text.includes("to_regclass")) {
        return { rows: [{ name: state().tables._migrations ? "_migrations" : null }] };
      }
      if (text.includes("from _migrations")) {
        const row = (state().tables._migrations || []).find((item) => item.id === params[0]);
        return { rows: row ? [row] : [] };
      }
      if (text.startsWith("create") || text.startsWith("alter")) {
        for (const name of ["accounts", "sessions", "chat_log", "bans", "audit_log", "_migrations"]) {
          if (text.includes(name) && !state().tables[name]) state().tables[name] = [];
        }
        return { rows: [] };
      }
      if (text.startsWith("select setval")) {
        state().seq = params[0];
        return { rows: [{ setval: params[0] }] };
      }
      if (text.startsWith("select count")) {
        const table = text.match(/from (\w+)/)[1];
        return { rows: [{ n: (state().tables[table] || []).length }] };
      }
      if (text.startsWith("select username_key, id, player_number")) {
        return { rows: [...(state().tables.accounts || [])] };
      }
      if (text.startsWith("select")) {
        const table = text.match(/from (\w+)/)[1];
        return { rows: [...(state().tables[table] || [])] };
      }
      if (text.startsWith("insert into")) {
        const table = text.match(/insert into (\w+)/)[1];
        state().tables[table].push(Object.fromEntries(params.map((value, index) => [index, value])));
        state().tables[table].at(-1).params = params;
        if (table === "accounts") {
          const [username_key, username, pass_salt, pass_hash, created_at, player, id, role, player_number] = params;
          Object.assign(state().tables[table].at(-1), { username_key, username, pass_salt, pass_hash, created_at, player, id, role, player_number });
        }
        if (table === "_migrations") {
          const [id, source_label, counts, checksum, finished_at] = params;
          Object.assign(state().tables[table].at(-1), { id, source_label, counts, checksum, finished_at });
        }
        return { rows: [] };
      }
      throw new Error(`unsupported sql ${text.slice(0, 80)}`);
    },
    async close() {},
    committed,
  };
  return db;
}

const sourceUrl = "postgres://acorn:old-secret@dpg-old.oregon-postgres.render.com/acorn";
const targetUrl = "postgres://acorn:new-secret@ep-example-pooler.us-east-1.aws.neon.tech/acorn?sslmode=require";

function sampleSource() {
  return createMemDb({
    accounts: [
      { username_key: "pip", username: "Pip", pass_salt: "s", pass_hash: "h", created_at: 2, player: { gold: 5 }, id: "id-pip", role: "", player_number: 1002 },
      { username_key: "lakai", username: "Lakai", pass_salt: "s", pass_hash: "h", created_at: 1, player: { gold: 9 }, id: "id-lakai", role: "dev", player_number: 1001 },
    ],
    sessions: [{ token_hash: "abc", username_key: "lakai", expires_at: 9 }],
    chat_log: [{ id: 1, messages: [{ text: "hi" }] }],
    bans: [],
    audit_log: [{ id: 1, entries: [] }],
  });
}

test("a verified copy is marked once and a later boot does not copy again", async () => {
  const source = sampleSource();
  const target = createMemDb();
  const logs = [];
  const openDatabase = async (url) => (url === sourceUrl ? source : target);
  const first = await migrateToNewDatabase({ sourceUrl, targetUrl, openDatabase, log: (line) => logs.push(line) });
  assert.equal(first.migrated, true);
  assert.equal(first.url, targetUrl);
  assert.match(logs.at(-1), /\[db-migrate\] ok: accounts=2 saves=2 sessions=1 chat=1 bans=0 audit=1 -> neon/);
  assert.equal(target.committed.tables.accounts.length, 2);
  assert.equal(target.committed.tables._migrations[0].id, MIGRATION_ID);
  assert.equal(target.committed.seq, 1002);
  assert.equal(source.writes.length, 0);
  assert.equal(accountChecksum(target.committed.tables.accounts), accountChecksum(source.committed.tables.accounts));

  const second = await migrateToNewDatabase({ sourceUrl, targetUrl, openDatabase, log: (line) => logs.push(line) });
  assert.equal(second.skipped, true);
  assert.equal(second.url, targetUrl);
  assert.match(logs.at(-1), /marker present/);
  assert.equal(target.committed.tables.accounts.length, 2);
});

test("a mismatch rolls back and the server keeps the old database", async () => {
  const source = sampleSource();
  const target = createMemDb();
  const real = target.query.bind(target);
  target.query = async (sql, params) => {
    if (String(sql).toLowerCase().includes("select count") && String(sql).toLowerCase().includes("accounts")) {
      return { rows: [{ n: 0 }] };
    }
    return real(sql, params);
  };
  const logs = [];
  const result = await migrateToNewDatabase({
    sourceUrl,
    targetUrl,
    openDatabase: async (url) => (url === sourceUrl ? source : target),
    log: (line) => logs.push(line),
  });
  assert.equal(result.failed, true);
  assert.equal(result.url, sourceUrl);
  assert.match(logs.at(-1), /\[db-migrate\] FAILED:/);
  assert.equal(logs.at(-1).includes("old-secret"), false);
  assert.equal(logs.at(-1).includes("new-secret"), false);
  assert.equal(target.committed.tables.accounts, undefined);
  assert.equal(source.writes.length, 0);
});

test("the same database does not open a connection", async () => {
  let opened = 0;
  const logs = [];
  const result = await migrateToNewDatabase({
    sourceUrl: targetUrl,
    targetUrl,
    openDatabase: async () => {
      opened += 1;
      throw new Error("should not connect");
    },
    log: (line) => logs.push(line),
  });
  assert.equal(opened, 0);
  assert.equal(result.skipped, true);
  assert.equal(result.url, targetUrl);
  assert.match(logs[0], /same database/);
});

test("errors and pooled urls stay out of the decision", () => {
  const leaked = publicDbError(new Error(`connect failed ${sourceUrl}`));
  assert.equal(leaked.includes("old-secret"), false);
  assert.equal(leaked.includes("render.com"), false);
  assert.equal(isReadOnlySql("INSERT INTO accounts VALUES (1)"), false);
  assert.equal(isReadOnlySql("BEGIN READ ONLY"), true);
  assert.equal(sameDatabase(
    "postgres://u:pw@ep-abc.us-east-1.aws.neon.tech/app",
    "postgres://u:other@ep-abc-pooler.us-east-1.aws.neon.tech/app?sslmode=require",
  ), true);
  assert.equal(sameDatabase(
    "postgres://u:pw@ep-abc-pooler.us-east-1.aws.neon.tech/app?sslmode=require",
    "postgres://u:pw@ep-abc-pooler.us-east-1.aws.neon.tech:5432/app?sslmode=require",
  ), true);
  assert.equal(sameDatabase(targetUrl, `  ${targetUrl}  `), true);
  assert.equal(sameDatabase(sourceUrl, targetUrl), false);
  assert.equal(sequenceValue([null, "1004", 1001]), 1004);
  assert.equal(sequenceValue([]), 1000);
});
