import { createHash } from "node:crypto";
import { PLAYER_NUMBER_START } from "./numbers.js";
import { BOOT_DB_TIMEOUT_MS, openPool } from "./pg-config.js";
import { PG_SCHEMA_STATEMENTS } from "./store.js";

export const MIGRATION_ID = "neon-copy";

const MIGRATION_TABLE = `CREATE TABLE IF NOT EXISTS _migrations (
  id TEXT PRIMARY KEY,
  source_label TEXT NOT NULL,
  counts JSONB NOT NULL,
  checksum TEXT NOT NULL,
  finished_at BIGINT NOT NULL
)`;

const TABLE_READS = {
  accounts: "SELECT username_key, username, pass_salt, pass_hash, created_at, player, id, role, player_number FROM accounts ORDER BY username_key",
  sessions: "SELECT token_hash, username_key, expires_at FROM sessions ORDER BY token_hash",
  chat_log: "SELECT id, messages FROM chat_log ORDER BY id",
  bans: "SELECT name_key, name, reason, until_at, by_id, by_name, at FROM bans ORDER BY name_key",
  audit_log: "SELECT id, entries FROM audit_log ORDER BY id",
};

const COUNT_SQL = {
  accounts: "SELECT count(*)::int AS n FROM accounts",
  sessions: "SELECT count(*)::int AS n FROM sessions",
  chat_log: "SELECT count(*)::int AS n FROM chat_log",
  bans: "SELECT count(*)::int AS n FROM bans",
  audit_log: "SELECT count(*)::int AS n FROM audit_log",
};

function jsonValue(value) {
  if (value == null) return null;
  return typeof value === "string" ? value : JSON.stringify(value);
}

export function publicDbError(error) {
  return String(error?.message || error)
    .replace(/postgres(?:ql)?:\/\/\S+/gi, "[redacted-url]")
    .replace(/[^\s]*password[^\s]*/gi, "[redacted]")
    .replace(/[^\s]*(?:neon\.tech|render\.com|onrender\.com)[^\s]*/gi, "[redacted-host]")
    .slice(0, 300);
}

export function sameDatabase(left, right) {
  if (!left || !right) return false;
  if (String(left).trim() === String(right).trim()) return true;
  const identity = (value) => {
    const url = new URL(String(value).trim());
    const host = url.hostname.toLowerCase().replace(/-pooler(?=\.)/, "");
    const port = url.port || "5432";
    return `${host}|${port}|${url.pathname}|${decodeURIComponent(url.username || "")}`;
  };
  try {
    return identity(left) === identity(right);
  } catch {
    return false;
  }
}

export function accountChecksum(rows) {
  const lines = rows.map((row) => [
    row.username_key ?? "",
    row.id ?? "",
    row.player_number ?? "",
  ].join("\t"));
  lines.sort();
  return createHash("sha256").update(lines.join("\n")).digest("hex");
}

export function sequenceValue(playerNumbers) {
  const nums = playerNumbers.map((value) => Number(value)).filter((value) => Number.isInteger(value) && value >= 1);
  if (!nums.length) return PLAYER_NUMBER_START - 1;
  return Math.max(...nums);
}

function countsFrom(rows) {
  return {
    accounts: rows.accounts.length,
    saves: rows.accounts.length,
    sessions: rows.sessions.length,
    chat_log: rows.chat_log.length,
    bans: rows.bans.length,
    audit_log: rows.audit_log.length,
  };
}

export function verifySnapshot(sourceRows, targetCounts, targetAccounts) {
  const expected = countsFrom(sourceRows);
  const names = ["accounts", "sessions", "chat_log", "bans", "audit_log"];
  for (const name of names) {
    if (Number(targetCounts[name]) !== expected[name]) {
      return { ok: false, reason: `${name} count ${targetCounts[name]} != ${expected[name]}` };
    }
  }
  const checksum = accountChecksum(targetAccounts);
  if (checksum !== accountChecksum(sourceRows.accounts)) {
    return { ok: false, reason: "account id checksum mismatch" };
  }
  return { ok: true, counts: expected, checksum };
}

export function isReadOnlySql(sql) {
  const text = String(sql).trim().toLowerCase();
  return text.startsWith("select") || text.startsWith("begin") || text.startsWith("commit") || text.startsWith("rollback");
}

function assertReadOnly(sql) {
  if (!isReadOnlySql(sql)) throw new Error("refusing to write to the source database");
}

function guard(client, readOnly) {
  return {
    query(sql, params) {
      if (readOnly) assertReadOnly(sql);
      return client.query(sql, params);
    },
    close: () => client.close?.(),
  };
}

async function openPg(connectionString, { readOnly = false } = {}) {
  const opened = await openPool(connectionString, { max: 1, timeoutMs: BOOT_DB_TIMEOUT_MS });
  return {
    async query(sql, params) {
      if (readOnly) assertReadOnly(sql);
      return opened.query(sql, params);
    },
    async close() {
      await opened.pool.end();
    },
  };
}

async function readMarker(target) {
  const found = await target.query("SELECT to_regclass('public._migrations') AS name");
  if (!found.rows[0]?.name) return null;
  const marker = await target.query("SELECT id, counts, checksum, finished_at FROM _migrations WHERE id = $1", [MIGRATION_ID]);
  return marker.rows[0] || null;
}

async function readAll(client) {
  const out = {};
  for (const [table, sql] of Object.entries(TABLE_READS)) {
    const result = await client.query(sql);
    out[table] = result.rows;
  }
  return out;
}

async function insertAll(target, rows) {
  for (const row of rows.accounts) {
    await target.query(
      `INSERT INTO accounts (username_key, username, pass_salt, pass_hash, created_at, player, id, role, player_number)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9)`,
      [row.username_key, row.username, row.pass_salt, row.pass_hash, row.created_at, jsonValue(row.player), row.id, row.role || "", row.player_number],
    );
  }
  for (const row of rows.sessions) {
    await target.query(
      "INSERT INTO sessions (token_hash, username_key, expires_at) VALUES ($1, $2, $3)",
      [row.token_hash, row.username_key, row.expires_at],
    );
  }
  for (const row of rows.chat_log) {
    await target.query(
      "INSERT INTO chat_log (id, messages) VALUES ($1, $2::jsonb)",
      [row.id, jsonValue(row.messages)],
    );
  }
  for (const row of rows.bans) {
    await target.query(
      `INSERT INTO bans (name_key, name, reason, until_at, by_id, by_name, at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [row.name_key, row.name, row.reason || "", row.until_at, row.by_id || "", row.by_name || "", row.at],
    );
  }
  for (const row of rows.audit_log) {
    await target.query(
      "INSERT INTO audit_log (id, entries) VALUES ($1, $2::jsonb)",
      [row.id, jsonValue(row.entries)],
    );
  }
}

function summaryLine(counts) {
  return `accounts=${counts.accounts} saves=${counts.saves} sessions=${counts.sessions} chat=${counts.chat_log} bans=${counts.bans} audit=${counts.audit_log}`;
}

/**
 * Copy DATABASE_URL into NEW_DATABASE_URL once, before the game listens.
 * The source is only read. Returns the URL this process should use.
 */
export async function migrateToNewDatabase({
  sourceUrl = "",
  targetUrl = "",
  openDatabase = openPg,
  log = console.log,
} = {}) {
  if (!targetUrl) return { url: sourceUrl || "", migrated: false, skipped: true };
  if (sourceUrl && sameDatabase(sourceUrl, targetUrl)) {
    log("[db-migrate] ok: source and target are the same database");
    return { url: sourceUrl, migrated: false, skipped: true };
  }
  let source = null;
  let target = null;
  try {
    if (!sourceUrl) {
      target = guard(await openDatabase(targetUrl, { readOnly: false }), false);
      const marker = await readMarker(target);
      if (marker) {
        log("[db-migrate] ok: marker present -> neon");
        return { url: targetUrl, migrated: false, skipped: true };
      }
      throw new Error("NEW_DATABASE_URL is set but DATABASE_URL is empty");
    }
    source = guard(await openDatabase(sourceUrl, { readOnly: true }), true);
    target = guard(await openDatabase(targetUrl, { readOnly: false }), false);
    const marker = await readMarker(target);
    if (marker) {
      log("[db-migrate] ok: marker present -> neon");
      return { url: targetUrl, migrated: false, skipped: true };
    }
    await source.query("BEGIN READ ONLY");
    let snapshot;
    try {
      snapshot = await readAll(source);
      await source.query("COMMIT");
    } catch (error) {
      try { await source.query("ROLLBACK"); } catch { /* already closed */ }
      throw error;
    }
    await target.query("BEGIN");
    await target.query(`SET LOCAL statement_timeout = ${BOOT_DB_TIMEOUT_MS}`);
    await target.query(`SET LOCAL lock_timeout = ${BOOT_DB_TIMEOUT_MS}`);
    try {
      for (const statement of PG_SCHEMA_STATEMENTS) await target.query(statement);
      await target.query(MIGRATION_TABLE);
      await insertAll(target, snapshot);
      await target.query("SELECT setval('player_number_seq', $1, true)", [sequenceValue(snapshot.accounts.map((row) => row.player_number))]);
      const targetCounts = {};
      for (const [table, sql] of Object.entries(COUNT_SQL)) {
        const result = await target.query(sql);
        targetCounts[table] = Number(result.rows[0].n);
      }
      const targetAccounts = await target.query("SELECT username_key, id, player_number FROM accounts ORDER BY username_key");
      const check = verifySnapshot(snapshot, targetCounts, targetAccounts.rows);
      if (!check.ok) throw new Error(check.reason);
      await target.query(
        "INSERT INTO _migrations (id, source_label, counts, checksum, finished_at) VALUES ($1, $2, $3::jsonb, $4, $5)",
        [MIGRATION_ID, "database_url", JSON.stringify(check.counts), check.checksum, Date.now()],
      );
      await target.query("COMMIT");
      log(`[db-migrate] ok: ${summaryLine(check.counts)} -> neon`);
      return { url: targetUrl, migrated: true };
    } catch (error) {
      try { await target.query("ROLLBACK"); } catch { /* the transaction may already be closed */ }
      throw error;
    }
  } catch (error) {
    log(`[db-migrate] FAILED: ${publicDbError(error)}`);
    return { url: sourceUrl || "", migrated: false, failed: true };
  } finally {
    await source?.close?.();
    await target?.close?.();
  }
}
