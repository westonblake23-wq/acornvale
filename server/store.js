import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { normalize } from "./sim.js";
import { postgresSsl } from "./accounts.js";

export const SAVE_NAME = "players.json";

function blank() {
  return { accounts: new Map(), players: {}, sessions: new Map(), chat: [] };
}

function playerSnapshot(player) {
  const { _dirty, _chatAt, passSalt, passHash, pinSalt, pinHash, ...rest } = player;
  return rest;
}

function rememberAccount(state, row) {
  state.accounts.set(row.usernameKey, {
    username: row.username,
    passSalt: row.passSalt,
    passHash: row.passHash,
    createdAt: row.createdAt,
  });
  state.players[row.usernameKey] = row.player;
  normalize(state.players[row.usernameKey]);
}

function rememberSession(state, row) {
  if (!row?.hash || row.expiresAt <= Date.now()) return;
  state.sessions.set(row.hash, { usernameKey: row.usernameKey, expiresAt: row.expiresAt });
}

function bindApi(state, persist, close = async () => {}) {
  let writing = Promise.resolve();
  let timer = null;

  function flush() {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    const snapshot = {
      accounts: [...state.accounts.entries()].map(([usernameKey, account]) => ({
        usernameKey,
        ...account,
        player: playerSnapshot(state.players[usernameKey]),
      })),
      sessions: [...state.sessions.entries()]
        .filter(([, rec]) => rec.expiresAt > Date.now())
        .map(([hash, rec]) => ({ hash, usernameKey: rec.usernameKey, expiresAt: rec.expiresAt })),
      chat: state.chat.slice(-40),
    };
    writing = writing.then(() => persist(snapshot)).catch((error) => {
      console.error("Failed to save Acornvale data:", error.message);
    });
    return writing;
  }

  function markDirty() {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      void flush();
    }, 2000);
    timer.unref?.();
  }

  return {
    get(key) {
      return state.players[key] || null;
    },
    upsert(player) {
      state.players[player.nameKey] = player;
    },
    all() {
      return Object.values(state.players);
    },
    count() {
      return state.accounts.size;
    },
    getAccount(key) {
      return state.accounts.get(key) || null;
    },
    putAccount(account, player) {
      state.accounts.set(player.nameKey, {
        username: account.username,
        passSalt: account.passSalt,
        passHash: account.passHash,
        createdAt: account.createdAt,
      });
      state.players[player.nameKey] = player;
      markDirty();
    },
    session(hash) {
      const rec = state.sessions.get(hash);
      if (!rec) return null;
      if (rec.expiresAt <= Date.now()) {
        state.sessions.delete(hash);
        markDirty();
        return null;
      }
      return rec;
    },
    putSession(hash, usernameKey, expiresAt) {
      state.sessions.set(hash, { usernameKey, expiresAt });
      markDirty();
    },
    deleteSession(hash) {
      if (!state.sessions.delete(hash)) return;
      markDirty();
    },
    deleteUserSessions(usernameKey) {
      let changed = false;
      for (const [hash, rec] of state.sessions) {
        if (rec.usernameKey !== usernameKey) continue;
        state.sessions.delete(hash);
        changed = true;
      }
      if (changed) markDirty();
    },
    chat() {
      return state.chat.slice(-40);
    },
    addChat(message) {
      state.chat.push(message);
      if (state.chat.length > 40) state.chat.splice(0, state.chat.length - 40);
      markDirty();
    },
    markDirty,
    flush,
    close,
  };
}

async function createFileStore(dataDir) {
  await mkdir(dataDir, { recursive: true });
  const file = path.join(dataDir, SAVE_NAME);
  const state = blank();
  try {
    const raw = await readFile(file, "utf8");
    const parsed = JSON.parse(raw);
    const accounts = Array.isArray(parsed.accounts) ? parsed.accounts : [];
    for (const row of accounts) {
      if (!row?.usernameKey || !row.player) continue;
      rememberAccount(state, row);
    }
    const sessions = Array.isArray(parsed.sessions) ? parsed.sessions : [];
    for (const row of sessions) rememberSession(state, row);
    if (Array.isArray(parsed.chat)) state.chat = parsed.chat.slice(-40);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }

  return bindApi(state, async (snapshot) => {
    const tmp = `${file}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify({
      accounts: snapshot.accounts,
      sessions: snapshot.sessions,
      chat: snapshot.chat,
    }));
    await rename(tmp, file);
  });
}

async function createPgStore(connectionString) {
  const pg = await import("pg");
  const Pool = pg.default?.Pool ?? pg.Pool;
  const pool = new Pool({
    connectionString,
    ssl: postgresSsl(connectionString),
    max: 3,
  });
  await pool.query(`
    CREATE TABLE IF NOT EXISTS accounts (
      username_key TEXT PRIMARY KEY,
      username TEXT NOT NULL,
      pass_salt TEXT NOT NULL,
      pass_hash TEXT NOT NULL,
      created_at BIGINT NOT NULL,
      player JSONB NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      username_key TEXT NOT NULL,
      expires_at BIGINT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS chat_log (
      id INT PRIMARY KEY,
      messages JSONB NOT NULL
    );
  `);
  const state = blank();
  const accounts = await pool.query("SELECT username_key, username, pass_salt, pass_hash, created_at, player FROM accounts");
  for (const row of accounts.rows) {
    rememberAccount(state, {
      usernameKey: row.username_key,
      username: row.username,
      passSalt: row.pass_salt,
      passHash: row.pass_hash,
      createdAt: Number(row.created_at),
      player: row.player,
    });
  }
  const sessions = await pool.query("SELECT token_hash, username_key, expires_at FROM sessions WHERE expires_at > $1", [Date.now()]);
  for (const row of sessions.rows) {
    rememberSession(state, {
      hash: row.token_hash,
      usernameKey: row.username_key,
      expiresAt: Number(row.expires_at),
    });
  }
  const chat = await pool.query("SELECT messages FROM chat_log WHERE id = 1");
  if (Array.isArray(chat.rows[0]?.messages)) state.chat = chat.rows[0].messages.slice(-40);

  return bindApi(state, async (snapshot) => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      for (const row of snapshot.accounts) {
        await client.query(
          `INSERT INTO accounts (username_key, username, pass_salt, pass_hash, created_at, player)
           VALUES ($1, $2, $3, $4, $5, $6::jsonb)
           ON CONFLICT (username_key) DO UPDATE SET
             username = EXCLUDED.username,
             pass_salt = EXCLUDED.pass_salt,
             pass_hash = EXCLUDED.pass_hash,
             player = EXCLUDED.player`,
          [row.usernameKey, row.username, row.passSalt, row.passHash, row.createdAt, JSON.stringify(row.player)],
        );
      }
      await client.query("DELETE FROM sessions");
      for (const row of snapshot.sessions) {
        await client.query(
          "INSERT INTO sessions (token_hash, username_key, expires_at) VALUES ($1, $2, $3)",
          [row.hash, row.usernameKey, row.expiresAt],
        );
      }
      await client.query(
        `INSERT INTO chat_log (id, messages) VALUES (1, $1::jsonb)
         ON CONFLICT (id) DO UPDATE SET messages = EXCLUDED.messages`,
        [JSON.stringify(snapshot.chat)],
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }, async () => {
    await pool.end();
  });
}

export async function createStore(dataDir, databaseUrl = process.env.DATABASE_URL) {
  if (databaseUrl) return createPgStore(databaseUrl);
  return createFileStore(dataDir);
}
