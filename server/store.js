import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { normalize } from "./sim.js";
import { PLAYER_NUMBER_START, assignMissingPlayerNumbers, readPlayerNumber } from "./numbers.js";
import { BOOT_DB_TIMEOUT_MS, isDbTimeout, logDbTimeout, openPool } from "./pg-config.js";

export const SAVE_NAME = "players.json";

function blank() {
  return {
    accounts: new Map(),
    players: {},
    sessions: new Map(),
    chat: [],
    bans: new Map(),
    audit: [],
    houses: new Map(),
    nextPlayerNumber: PLAYER_NUMBER_START,
  };
}

function blankHouse() {
  return { guests: [], storage: [], bag: {}, placed: [] };
}

function houseRow(state, ownerKey) {
  let row = state.houses.get(ownerKey);
  if (!row) {
    row = blankHouse();
    state.houses.set(ownerKey, row);
  }
  return row;
}

function packHouses(state) {
  return [...state.houses.entries()].map(([ownerKey, house]) => ({
    ownerKey,
    guests: house.guests,
    storage: house.storage,
    bag: house.bag,
    placed: house.placed,
  }));
}

function unpackHouses(state, rows) {
  if (!Array.isArray(rows)) return;
  for (const row of rows) {
    if (!row?.ownerKey) continue;
    state.houses.set(row.ownerKey, {
      guests: Array.isArray(row.guests) ? row.guests : [],
      storage: Array.isArray(row.storage) ? row.storage : [],
      bag: row.bag && typeof row.bag === "object" ? row.bag : {},
      placed: Array.isArray(row.placed) ? row.placed : [],
    });
  }
}

function playerSnapshot(player) {
  const { _dirty, _chatAt, passSalt, passHash, pinSalt, pinHash, ...rest } = player;
  return rest;
}

function rememberAccount(state, row) {
  const minted = !(typeof row.id === "string" && row.id);
  state.accounts.set(row.usernameKey, {
    id: minted ? randomUUID() : row.id,
    role: row.role === "dev" ? "dev" : "",
    username: row.username,
    passSalt: row.passSalt,
    passHash: row.passHash,
    createdAt: row.createdAt,
    playerNumber: readPlayerNumber(row.playerNumber),
    usernameKey: row.usernameKey,
  });
  state.players[row.usernameKey] = row.player;
  normalize(state.players[row.usernameKey]);
  return minted;
}

function sealPlayerNumbers(state, storedNext = 0) {
  const accounts = [...state.accounts.values()];
  const { next, changed } = assignMissingPlayerNumbers(accounts);
  const previous = readPlayerNumber(storedNext);
  const floor = Math.max(next, previous || 0);
  state.nextPlayerNumber = floor;
  return changed || floor > (previous || next);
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
        id: account.id,
        role: account.role === "dev" ? "dev" : "",
        username: account.username,
        passSalt: account.passSalt,
        passHash: account.passHash,
        createdAt: account.createdAt,
        playerNumber: account.playerNumber,
        player: playerSnapshot(state.players[usernameKey]),
      })),
      sessions: [...state.sessions.entries()]
        .filter(([, rec]) => rec.expiresAt > Date.now())
        .map(([hash, rec]) => ({ hash, usernameKey: rec.usernameKey, expiresAt: rec.expiresAt })),
      chat: state.chat.slice(-40),
      bans: [...state.bans.values()],
      audit: state.audit.slice(-400),
      houses: packHouses(state),
      nextPlayerNumber: state.nextPlayerNumber,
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
      const prev = state.accounts.get(player.nameKey);
      let playerNumber = readPlayerNumber(prev?.playerNumber);
      if (!playerNumber) {
        playerNumber = state.nextPlayerNumber;
        const taken = new Set([...state.accounts.values()].map((row) => row.playerNumber));
        while (taken.has(playerNumber)) playerNumber += 1;
        state.nextPlayerNumber = playerNumber + 1;
      }
      state.accounts.set(player.nameKey, {
        id: prev?.id || (typeof account.id === "string" && account.id ? account.id : randomUUID()),
        role: prev?.role === "dev" ? "dev" : "",
        username: account.username,
        passSalt: account.passSalt,
        passHash: account.passHash,
        createdAt: account.createdAt || prev?.createdAt || Date.now(),
        playerNumber,
        usernameKey: player.nameKey,
      });
      state.players[player.nameKey] = player;
      markDirty();
    },
    findByNumber(number) {
      const n = readPlayerNumber(number);
      if (!n) return null;
      for (const [usernameKey, account] of state.accounts) {
        if (account.playerNumber === n) return { usernameKey, account };
      }
      return null;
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
    getBan(nameKey) {
      const ban = state.bans.get(nameKey) || null;
      if (!ban) return null;
      if (ban.until && ban.until <= Date.now()) {
        state.bans.delete(nameKey);
        markDirty();
        return null;
      }
      return ban;
    },
    setBan(ban) {
      state.bans.set(ban.nameKey, ban);
      markDirty();
    },
    clearBan(nameKey) {
      const removed = state.bans.delete(nameKey);
      if (removed) markDirty();
      return removed;
    },
    listBans() {
      const now = Date.now();
      let dropped = false;
      for (const [key, ban] of state.bans) {
        if (ban.until && ban.until <= now) {
          state.bans.delete(key);
          dropped = true;
        }
      }
      if (dropped) markDirty();
      return [...state.bans.values()]
        .map((ban) => ({
          name: ban.name,
          playerNumber: readPlayerNumber(ban.playerNumber),
          reason: ban.reason || "",
          until: ban.until || null,
          at: ban.at,
        }))
        .sort((a, b) => b.at - a.at);
    },
    addAudit(entry) {
      state.audit.push(entry);
      if (state.audit.length > 400) state.audit.splice(0, state.audit.length - 400);
      markDirty();
    },
    house(ownerKey) {
      return houseRow(state, ownerKey);
    },
    visitsFor(nameKey) {
      const rows = [];
      for (const [ownerKey, house] of state.houses) {
        if (!house.guests.some((guest) => guest.nameKey === nameKey)) continue;
        rows.push({ ownerKey, name: state.players[ownerKey]?.name || ownerKey });
      }
      return rows.sort((a, b) => a.name.localeCompare(b.name));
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
    let minted = false;
    for (const row of accounts) {
      if (!row?.usernameKey || !row.player) continue;
      minted = rememberAccount(state, row) || minted;
    }
    const sessions = Array.isArray(parsed.sessions) ? parsed.sessions : [];
    for (const row of sessions) rememberSession(state, row);
    if (Array.isArray(parsed.chat)) state.chat = parsed.chat.slice(-40);
    if (Array.isArray(parsed.bans)) {
      for (const ban of parsed.bans) {
        if (!ban?.nameKey || typeof ban.name !== "string") continue;
        state.bans.set(ban.nameKey, {
          nameKey: ban.nameKey,
          name: ban.name,
          reason: typeof ban.reason === "string" ? ban.reason : "",
          until: ban.until || null,
          byId: typeof ban.byId === "string" ? ban.byId : "",
          byName: typeof ban.byName === "string" ? ban.byName : "",
          at: Math.max(0, Math.floor(ban.at || 0)),
        });
      }
    }
    if (Array.isArray(parsed.audit)) state.audit = parsed.audit.slice(-400);
    unpackHouses(state, parsed.houses);
    const numbered = sealPlayerNumbers(state, parsed.nextPlayerNumber);
    const api = bindApi(state, async (snapshot) => {
      const tmp = `${file}.${process.pid}.tmp`;
      await writeFile(tmp, JSON.stringify({
        accounts: snapshot.accounts,
        sessions: snapshot.sessions,
        chat: snapshot.chat,
        bans: snapshot.bans,
        audit: snapshot.audit,
        houses: snapshot.houses || [],
        nextPlayerNumber: snapshot.nextPlayerNumber,
      }));
      await rename(tmp, file);
    });
    if (minted || numbered) await api.flush();
    return api;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }

  return bindApi(state, async (snapshot) => {
    const tmp = `${file}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify({
      accounts: snapshot.accounts,
      sessions: snapshot.sessions,
      chat: snapshot.chat,
      bans: snapshot.bans,
      audit: snapshot.audit,
      houses: snapshot.houses || [],
      nextPlayerNumber: snapshot.nextPlayerNumber,
    }));
    await rename(tmp, file);
  });
}

/** One statement each so Neon's transaction pooler accepts them. */
export const PG_SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS accounts (
      username_key TEXT PRIMARY KEY,
      username TEXT NOT NULL,
      pass_salt TEXT NOT NULL,
      pass_hash TEXT NOT NULL,
      created_at BIGINT NOT NULL,
      player JSONB NOT NULL,
      id TEXT,
      role TEXT NOT NULL DEFAULT ''
    )`,
  "ALTER TABLE accounts ADD COLUMN IF NOT EXISTS id TEXT",
  "ALTER TABLE accounts ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE accounts ADD COLUMN IF NOT EXISTS player_number INTEGER",
  "CREATE UNIQUE INDEX IF NOT EXISTS accounts_player_number_key ON accounts (player_number)",
  "CREATE SEQUENCE IF NOT EXISTS player_number_seq START WITH 1001",
  `CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      username_key TEXT NOT NULL,
      expires_at BIGINT NOT NULL
    )`,
  `CREATE TABLE IF NOT EXISTS chat_log (
      id INT PRIMARY KEY,
      messages JSONB NOT NULL
    )`,
  `CREATE TABLE IF NOT EXISTS bans (
      name_key TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      until_at BIGINT,
      by_id TEXT NOT NULL,
      by_name TEXT NOT NULL,
      at BIGINT NOT NULL
    )`,
  `CREATE TABLE IF NOT EXISTS audit_log (
      id INT PRIMARY KEY,
      entries JSONB NOT NULL
    )`,
  `CREATE TABLE IF NOT EXISTS house_guests (
      owner_key TEXT NOT NULL,
      guest_key TEXT NOT NULL,
      guest_name TEXT NOT NULL,
      added_at BIGINT NOT NULL,
      PRIMARY KEY (owner_key, guest_key)
    )`,
  `CREATE TABLE IF NOT EXISTS house_storage (
      owner_key TEXT PRIMARY KEY,
      items JSONB NOT NULL
    )`,
  `CREATE TABLE IF NOT EXISTS house_furniture (
      owner_key TEXT PRIMARY KEY,
      bag JSONB NOT NULL,
      placed JSONB NOT NULL
    )`,
];

async function createPgStore(connectionString) {
  const { pool, query } = await openPool(connectionString, { max: 3 });
  let schema;
  try {
    schema = await pool.connect();
  } catch (error) {
    if (isDbTimeout(error)) logDbTimeout(error, connectionString, BOOT_DB_TIMEOUT_MS);
    await pool.end().catch(() => {});
    throw error;
  }
  try {
    await schema.query("BEGIN");
    await schema.query(`SET LOCAL statement_timeout = ${BOOT_DB_TIMEOUT_MS}`);
    await schema.query(`SET LOCAL lock_timeout = ${BOOT_DB_TIMEOUT_MS}`);
    for (const statement of PG_SCHEMA_STATEMENTS) await schema.query(statement);
    await schema.query("COMMIT");
  } catch (error) {
    try { await schema.query("ROLLBACK"); } catch { /* already closed */ }
    if (isDbTimeout(error)) logDbTimeout(error, connectionString, BOOT_DB_TIMEOUT_MS);
    schema.release();
    await pool.end().catch(() => {});
    throw error;
  }
  schema.release();
  const state = blank();
  const accounts = await query("SELECT username_key, username, pass_salt, pass_hash, created_at, player, id, role, player_number FROM accounts");
  let minted = false;
  for (const row of accounts.rows) {
    minted = rememberAccount(state, {
      usernameKey: row.username_key,
      username: row.username,
      passSalt: row.pass_salt,
      passHash: row.pass_hash,
      createdAt: Number(row.created_at),
      player: row.player,
      id: row.id,
      role: row.role,
      playerNumber: row.player_number,
    }) || minted;
  }
  const numbered = sealPlayerNumbers(state);
  const sessions = await query("SELECT token_hash, username_key, expires_at FROM sessions WHERE expires_at > $1", [Date.now()]);
  for (const row of sessions.rows) {
    rememberSession(state, {
      hash: row.token_hash,
      usernameKey: row.username_key,
      expiresAt: Number(row.expires_at),
    });
  }
  const chat = await query("SELECT messages FROM chat_log WHERE id = 1");
  if (Array.isArray(chat.rows[0]?.messages)) state.chat = chat.rows[0].messages.slice(-40);
  const bans = await query("SELECT name_key, name, reason, until_at, by_id, by_name, at FROM bans");
  for (const row of bans.rows) {
    state.bans.set(row.name_key, {
      nameKey: row.name_key,
      name: row.name,
      reason: row.reason || "",
      until: row.until_at == null ? null : Number(row.until_at),
      byId: row.by_id || "",
      byName: row.by_name || "",
      at: Number(row.at) || 0,
    });
  }
  const audit = await query("SELECT entries FROM audit_log WHERE id = 1");
  if (Array.isArray(audit.rows[0]?.entries)) state.audit = audit.rows[0].entries.slice(-400);
  const guestRows = await query("SELECT owner_key, guest_key, guest_name, added_at FROM house_guests");
  for (const row of guestRows.rows) {
    houseRow(state, row.owner_key).guests.push({
      nameKey: row.guest_key,
      name: row.guest_name,
      at: Number(row.added_at) || 0,
    });
  }
  const stored = await query("SELECT owner_key, items FROM house_storage");
  for (const row of stored.rows) {
    houseRow(state, row.owner_key).storage = Array.isArray(row.items) ? row.items : [];
  }
  const furnished = await query("SELECT owner_key, bag, placed FROM house_furniture");
  for (const row of furnished.rows) {
    const house = houseRow(state, row.owner_key);
    house.bag = row.bag && typeof row.bag === "object" ? row.bag : {};
    house.placed = Array.isArray(row.placed) ? row.placed : [];
  }

  const api = bindApi(state, async (snapshot) => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(`SET LOCAL statement_timeout = ${BOOT_DB_TIMEOUT_MS}`);
      await client.query(`SET LOCAL lock_timeout = ${BOOT_DB_TIMEOUT_MS}`);
      await client.query("SELECT pg_advisory_xact_lock(872341)");
      const current = await client.query("SELECT username_key, player_number FROM accounts");
      const saved = new Map(current.rows.map((row) => [row.username_key, readPlayerNumber(row.player_number)]));
      const taken = new Set([...saved.values()].filter((n) => n));
      for (const row of snapshot.accounts) {
        const existing = saved.get(row.usernameKey);
        if (existing) {
          row.playerNumber = existing;
          continue;
        }
        let n = readPlayerNumber(row.playerNumber);
        if (!n || taken.has(n)) {
          do {
            const seq = await client.query("SELECT nextval('player_number_seq') AS n");
            n = Number(seq.rows[0].n);
          } while (taken.has(n));
        }
        row.playerNumber = n;
        taken.add(n);
      }
      const maxNumber = taken.size ? Math.max(...taken) : PLAYER_NUMBER_START - 1;
      await client.query("SELECT setval('player_number_seq', $1, true)", [maxNumber]);
      for (const row of snapshot.accounts) {
        const account = state.accounts.get(row.usernameKey);
        if (!account) continue;
        if (account.playerNumber !== row.playerNumber) {
          account.playerNumber = row.playerNumber;
          const player = state.players[row.usernameKey];
          if (player) player._dirty = true;
        }
      }
      if (state.nextPlayerNumber <= maxNumber) state.nextPlayerNumber = maxNumber + 1;
      for (const row of snapshot.accounts) {
        await client.query(
          `INSERT INTO accounts (username_key, username, pass_salt, pass_hash, created_at, player, id, role, player_number)
           VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9)
           ON CONFLICT (username_key) DO UPDATE SET
             username = EXCLUDED.username,
             pass_salt = EXCLUDED.pass_salt,
             pass_hash = EXCLUDED.pass_hash,
             player = EXCLUDED.player,
             id = COALESCE(accounts.id, EXCLUDED.id),
             role = CASE WHEN accounts.role = 'dev' THEN accounts.role ELSE EXCLUDED.role END,
             player_number = COALESCE(accounts.player_number, EXCLUDED.player_number)`,
          [row.usernameKey, row.username, row.passSalt, row.passHash, row.createdAt, JSON.stringify(row.player), row.id, row.role || "", row.playerNumber],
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
      await client.query("DELETE FROM bans");
      for (const ban of snapshot.bans) {
        await client.query(
          `INSERT INTO bans (name_key, name, reason, until_at, by_id, by_name, at)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [ban.nameKey, ban.name, ban.reason || "", ban.until || null, ban.byId || "", ban.byName || "", ban.at || 0],
        );
      }
      await client.query(
        `INSERT INTO audit_log (id, entries) VALUES (1, $1::jsonb)
         ON CONFLICT (id) DO UPDATE SET entries = EXCLUDED.entries`,
        [JSON.stringify(snapshot.audit)],
      );
      await client.query("DELETE FROM house_guests");
      await client.query("DELETE FROM house_storage");
      await client.query("DELETE FROM house_furniture");
      for (const house of snapshot.houses || []) {
        for (const guest of house.guests || []) {
          await client.query(
            `INSERT INTO house_guests (owner_key, guest_key, guest_name, added_at) VALUES ($1, $2, $3, $4)`,
            [house.ownerKey, guest.nameKey, guest.name, guest.at || 0],
          );
        }
        if ((house.storage || []).length) {
          await client.query(
            `INSERT INTO house_storage (owner_key, items) VALUES ($1, $2::jsonb)`,
            [house.ownerKey, JSON.stringify(house.storage)],
          );
        }
        const bag = house.bag && typeof house.bag === "object" ? house.bag : {};
        const placed = Array.isArray(house.placed) ? house.placed : [];
        if (Object.keys(bag).length || placed.length) {
          await client.query(
            `INSERT INTO house_furniture (owner_key, bag, placed) VALUES ($1, $2::jsonb, $3::jsonb)`,
            [house.ownerKey, JSON.stringify(bag), JSON.stringify(placed)],
          );
        }
      }
      await client.query("COMMIT");
    } catch (error) {
      if (isDbTimeout(error)) logDbTimeout(error, connectionString, BOOT_DB_TIMEOUT_MS);
      try { await client.query("ROLLBACK"); } catch { /* the connection may already be dead */ }
      throw error;
    } finally {
      client.release();
    }
  }, async () => {
    await pool.end();
  });
  if (minted || numbered) await api.flush();
  return api;
}

export async function createStore(dataDir, databaseUrl = process.env.DATABASE_URL) {
  if (databaseUrl) return createPgStore(databaseUrl);
  return createFileStore(dataDir);
}
