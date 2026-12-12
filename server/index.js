import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";
import { createStore } from "./store.js";
import { migrateToNewDatabase } from "./db-migrate.js";
import { logDbUsing } from "./pg-config.js";
import { cleanChat, cleanId, cleanName } from "./validate.js";
import { cleanPassword, generateTempPassword, hashPassword, hashToken, SESSION_MS, verifyPassword } from "./accounts.js";
import { banText, cleanReason, isDevAccount, parseDuration, spawnItem, takeResetSlot } from "./dev.js";
import {
  allocate,
  applyOffline,
  buy,
  catalog,
  toggleLoadout,
  choosePath,
  createPlayer,
  equip,
  leaderboard,
  retrain,
  sell,
  sellLowerGrade,
  setAutoSell,
  setWeaponElement,
  toggleLock,
  travel,
  unequip,
  upgradeSkill,
  viewCombatant,
  viewPlayer,
  overallLevel,
  socialView,
  requestFriend,
  finishAnswer,
  cancelRequest,
  removeFriend,
  friendTeleport,
} from "./sim.js";
import { sanitizeLook } from "../public/js/look.js";
import { stepZones } from "./world.js";
import {
  addGuest,
  buyFurniture,
  depositItem,
  enterHouse,
  moveFurniture,
  pickupFurniture,
  placeFurniture,
  removeGuest,
  withdrawItem,
} from "./house.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PUBLIC_DIR = path.join(ROOT, "public");
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".mp4": "video/mp4",
  ".json": "application/json; charset=utf-8",
  ".woff2": "font/woff2",
};

const LIMITS = { players: 500, sockets: 200, fails: 12, lockMs: 10 * 60 * 1000 };

function clientIp(req) {
  if (process.env.TRUST_PROXY === "1") {
    const forwarded = req.headers["x-forwarded-for"];
    if (typeof forwarded === "string" && forwarded.length) return forwarded.split(",")[0].trim();
  }
  return req.socket.remoteAddress || "local";
}

function resolvePublic(urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath.split("?")[0]);
  } catch {
    return null;
  }
  const rel = decoded === "/" ? "/index.html" : decoded;
  const full = path.resolve(PUBLIC_DIR, `.${rel}`);
  if (full !== PUBLIC_DIR && !full.startsWith(PUBLIC_DIR + path.sep)) return null;
  return full;
}

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(payload);
}

async function serveStatic(req, res) {
  if (req.url === "/health") return sendJson(res, 200, { ok: true });
  const file = resolvePublic(req.url || "/");
  if (!file) {
    res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Bad path");
    return;
  }
  let info;
  try {
    info = await stat(file);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found");
    return;
  }
  if (!info.isFile()) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found");
    return;
  }
  const ext = path.extname(file);
  const urlPath = (req.url || "/").split("?")[0];
  // Hero packs change in place. A day-long cache kept yesterday's manifest and atlas
  // after hero-anim.js (no-cache) had already moved on, so the new walk never appeared.
  const revalidate = ext === ".html" || ext === ".js" || ext === ".css" || urlPath.startsWith("/heroes/");
  const cache = revalidate ? "no-cache" : "public, max-age=86400";
  res.writeHead(200, {
    "Content-Type": TYPES[ext] || "application/octet-stream",
    "Cache-Control": cache,
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy":
      "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'sha256-zZzBH/Sv6gUu+tmgUWBdBES5ucRStAPO3StcetSpNLQ='; connect-src 'self' ws: wss:; img-src 'self' data:; font-src 'self'; manifest-src 'self'; media-src 'self'",
  });
  createReadStream(file).pipe(res);
}

function send(ws, message) {
  if (ws.readyState === 1) ws.send(JSON.stringify(message));
}

/** Fields a crash would be sad to lose. The 50 ms tick clock and combat timers are not among them. */
export function persistStamp(player) {
  if (!player || typeof player !== "object") return "";
  const skip = new Set(["lastSimAt", "input", "cool", "combat", "pose", "bubble", "body"]);
  const out = {};
  for (const key of Object.keys(player)) {
    if (skip.has(key) || key.startsWith("_")) continue;
    out[key] = key === "hp" ? Math.round(Number(player.hp) || 0) : player[key];
  }
  const body = player.body;
  out.body = body ? [Math.round(body.x || 0), Math.round(body.y || 0), body.facing || 1] : null;
  return JSON.stringify(out);
}

export async function start({ port = 0, dataDir, databaseUrl = process.env.DATABASE_URL } = {}) {
  const store = await createStore(dataDir, databaseUrl);
  const sockets = new Map();
  const fails = new Map();
  const events = new Map();
  const devHits = new Map();
  const resetHits = new Map();
  let lastTick = Date.now();

  const server = createServer((req, res) => {
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { Allow: "GET, HEAD" });
      res.end("Method not allowed");
      return;
    }
    void serveStatic(req, res);
  });
  const wss = new WebSocketServer({ server, path: "/ws", maxPayload: 4000 });

  function boardFor(extraKey) {
    const online = new Set(sockets.keys());
    if (extraKey) online.add(extraKey);
    return leaderboard(store.all(), online, extraKey || null);
  }

  function roomOf(player) {
    if (!player) return "";
    if (player.zoneId === "house") return `house:${player.houseOwner || player.nameKey}`;
    return player.zoneId || "";
  }

  function houseView(player) {
    const mine = store.house(player.nameKey);
    const ownerKey = player.zoneId === "house" ? (player.houseOwner || player.nameKey) : null;
    const here = ownerKey ? store.house(ownerKey) : null;
    const host = ownerKey ? store.get(ownerKey) : null;
    return {
      hostName: host?.name || "",
      own: ownerKey === player.nameKey,
      guests: mine.guests.map((guest) => ({ name: guest.name, nameKey: guest.nameKey })),
      visits: store.visitsFor(player.nameKey),
      bag: { ...mine.bag },
      placed: here ? here.placed.map((piece) => ({ ...piece })) : [],
      storage: ownerKey === player.nameKey && here ? here.storage.map((stack) => ({ ...stack })) : null,
    };
  }

  function present(player) {
    const view = viewPlayer(player, presence());
    const account = store.getAccount(player.nameKey);
    view.dev = isDevAccount(account);
    view.playerNumber = account?.playerNumber || null;
    view.houseHostName = player.zoneId === "house" ? (store.get(player.houseOwner || player.nameKey)?.name || "") : "";
    view.house = houseView(player);
    return view;
  }

  function broadcastHouse(ownerKey) {
    for (const [key, socket] of sockets) {
      const other = store.get(key);
      if (!other || other.zoneId !== "house") continue;
      if ((other.houseOwner || other.nameKey) !== ownerKey) continue;
      send(socket, { t: "full", player: present(other) });
    }
  }

  function onHouse(ws, msg) {
    const player = must(ws);
    if (!player) return send(ws, { t: "err", code: "auth", message: "Sign in again." });
    if (!player.classId) return send(ws, { t: "err", message: "Pick a path first." });
    const op = typeof msg.op === "string" ? msg.op : "";
    const mine = store.house(player.nameKey);
    let result;
    let ownerKey = player.nameKey;
    if (op === "enter") {
      result = enterHouse(player, player.nameKey, { isOwner: true, isGuest: false });
    } else if (op === "visit") {
      const name = cleanName(msg.name || "");
      if (!name) return send(ws, { t: "err", message: "Use a character name." });
      const host = store.get(name.toLowerCase());
      if (!host) return send(ws, { t: "err", message: "No hero by that name." });
      const house = store.house(host.nameKey);
      const isGuest = house.guests.some((guest) => guest.nameKey === player.nameKey);
      result = enterHouse(player, host.nameKey, { isOwner: false, isGuest });
      ownerKey = host.nameKey;
    } else if (op === "guest-add") {
      const name = cleanName(msg.name || "");
      if (!name) return send(ws, { t: "err", message: "Use a character name." });
      const guest = store.get(name.toLowerCase());
      if (!guest) return send(ws, { t: "err", message: "No hero by that name." });
      if (guest.nameKey === player.nameKey) return send(ws, { t: "err", message: "You already live here." });
      result = addGuest(mine, guest);
    } else if (op === "guest-remove") {
      const name = cleanName(msg.name || "");
      if (!name) return send(ws, { t: "err", message: "Use a character name." });
      result = removeGuest(mine, name.toLowerCase());
    } else if (op === "deposit") {
      result = depositItem(player, mine, typeof msg.uid === "string" ? msg.uid : "");
      ownerKey = player.nameKey;
    } else if (op === "withdraw") {
      result = withdrawItem(player, mine, Number(msg.index), msg.qty);
    } else if (op === "buy") {
      result = buyFurniture(player, mine, cleanId(msg.id) || "");
    } else if (op === "place") {
      result = placeFurniture(player, mine, cleanId(msg.id) || "", msg.x, msg.y, msg.flip === true);
    } else if (op === "move") {
      result = moveFurniture(player, mine, typeof msg.pieceId === "string" ? msg.pieceId : "", msg.x, msg.y, msg.flip === true);
    } else if (op === "pickup") {
      result = pickupFurniture(player, mine, typeof msg.pieceId === "string" ? msg.pieceId : "");
    } else {
      return send(ws, { t: "err", message: "Unknown house action." });
    }
    if (!result.ok) return send(ws, { t: "err", message: result.error });
    player._dirty = true;
    store.markDirty();
    if (result.bought) send(ws, { t: "house-event", kind: "bought", id: result.bought.id, price: result.bought.price });
    if (result.placed) send(ws, { t: "house-event", kind: "placed", id: result.placed.id, x: result.placed.x, y: result.placed.y });
    if (op === "enter" || op === "visit") {
      send(ws, { t: "fx", kind: "warp", zoneName: op === "enter" ? "My House" : `${store.get(ownerKey)?.name || "A friend"}'s House` });
    }
    send(ws, { t: "full", player: present(player) });
    broadcastHouse(player.zoneId === "house" ? (player.houseOwner || player.nameKey) : player.nameKey);
    void store.flush();
  }

  function blocked(nameKey) {
    const ban = store.getBan(nameKey);
    if (!ban) return "";
    return banText(ban);
  }

  function welcome(ws, player, token, offline) {
    send(ws, {
      t: "welcome",
      token,
      player: present(player),
      offline,
      chat: store.chat(),
      board: boardFor(player.nameKey),
      catalog: catalog(),
    });
  }

  function bind(ws, player, token) {
    if (ws.playerKey && ws.playerKey !== player.nameKey && sockets.get(ws.playerKey) === ws) {
      sockets.delete(ws.playerKey);
    }
    ws.playerKey = player.nameKey;
    ws.token = token;
    sockets.set(player.nameKey, ws);
  }

  function kick(nameKey, message) {
    const old = sockets.get(nameKey);
    if (!old) return;
    sockets.delete(nameKey);
    send(old, { t: "kicked", message });
    old.close();
  }

  function issueToken(nameKey) {
    store.deleteUserSessions(nameKey);
    const token = randomBytes(24).toString("hex");
    store.putSession(hashToken(token), nameKey, Date.now() + SESSION_MS);
    return token;
  }

  function locked(ip, nameKey) {
    const rec = fails.get(`${ip}|${nameKey}`);
    if (!rec) return false;
    if (Date.now() - rec.at > LIMITS.lockMs) {
      fails.delete(`${ip}|${nameKey}`);
      return false;
    }
    return rec.n >= LIMITS.fails;
  }

  function devLimited(accountId) {
    const now = Date.now();
    const hits = (devHits.get(accountId) || []).filter((at) => now - at < 10000);
    if (hits.length >= 8) {
      devHits.set(accountId, hits);
      return true;
    }
    hits.push(now);
    devHits.set(accountId, hits);
    return false;
  }

  function markFail(ip, nameKey) {
    const id = `${ip}|${nameKey}`;
    const rec = fails.get(id) || { n: 0, at: Date.now() };
    if (Date.now() - rec.at > LIMITS.lockMs) {
      rec.n = 0;
      rec.at = Date.now();
    }
    rec.n += 1;
    fails.set(id, rec);
  }

  function announceGod(player, name = "God Scythe") {
    const message = {
      from: "Acornvale",
      text: `${player.name} found a ${name}.`,
      at: Date.now(),
      zoneId: player.zoneId,
      classId: player.classId,
    };
    store.addChat(message);
    for (const socket of sockets.values()) send(socket, { t: "chat", msg: message });
  }

  function enter(ws, player) {
    kick(player.nameKey, "Signed in on another screen.");
    const offline = applyOffline(player, Date.now());
    const token = issueToken(player.nameKey);
    bind(ws, player, token);
    welcome(ws, player, token, offline);
    for (const name of offline?.gods || []) announceGod(player, name);
    void store.flush();
  }

  function register(ws, msg) {
    const name = cleanName(msg.name);
    const password = cleanPassword(msg.password);
    if (!name) return send(ws, { t: "err", message: "Use 2–16 letters, numbers, or underscores." });
    if (!password) return send(ws, { t: "err", message: "Password needs at least 6 characters." });
    const key = name.toLowerCase();
    if (store.getAccount(key)) return send(ws, { t: "err", message: "That name is already taken." });
    if (store.count() >= LIMITS.players) return send(ws, { t: "err", message: "The vale is full right now." });
    const player = createPlayer(name);
    store.putAccount({ username: name, createdAt: Date.now(), ...hashPassword(password) }, player);
    enter(ws, player);
  }

  function login(ws, msg) {
    const name = cleanName(msg.name);
    const password = cleanPassword(msg.password);
    if (!name) return send(ws, { t: "err", message: "Use 2–16 letters, numbers, or underscores." });
    if (!password) return send(ws, { t: "err", message: "Password needs at least 6 characters." });
    const key = name.toLowerCase();
    if (locked(ws.ip, key)) {
      return send(ws, { t: "err", message: "Too many tries from here. Wait a few minutes." });
    }
    const account = store.getAccount(key);
    const player = store.get(key);
    if (!account || !player) {
      markFail(ws.ip, key);
      return send(ws, { t: "err", message: "No account by that name. Register a new hero first." });
    }
    if (!verifyPassword(account, password)) {
      markFail(ws.ip, key);
      return send(ws, { t: "err", message: "Wrong password." });
    }
    const banned = blocked(key);
    if (banned) return send(ws, { t: "err", message: banned });
    fails.delete(`${ws.ip}|${key}`);
    enter(ws, player);
  }

  function resume(ws, token) {
    if (typeof token !== "string" || token.length < 16 || token.length > 128) {
      return send(ws, { t: "err", code: "auth", message: "That session faded. Sign in again." });
    }
    const rec = store.session(hashToken(token));
    const player = rec ? store.get(rec.usernameKey) : null;
    if (!player) return send(ws, { t: "err", code: "auth", message: "That session faded. Sign in again." });
    const banned = blocked(player.nameKey);
    if (banned) {
      store.deleteSession(hashToken(token));
      return send(ws, { t: "err", message: banned });
    }
    kick(rec.usernameKey, "Reconnected on another screen.");
    const offline = applyOffline(player, Date.now());
    bind(ws, player, token);
    welcome(ws, player, token, offline);
    for (const name of offline?.gods || []) announceGod(player, name);
    void store.flush();
  }

  function must(ws) {
    if (!ws.playerKey) return null;
    const player = store.get(ws.playerKey);
    if (!player || sockets.get(player.nameKey) !== ws) return null;
    return player;
  }

  function act(ws, fn) {
    const player = must(ws);
    if (!player) return send(ws, { t: "err", code: "auth", message: "Sign in again." });
    if (!player.classId) return send(ws, { t: "err", message: "Pick a path first." });
    const result = fn(player);
    if (!result.ok) return send(ws, { t: "err", message: result.error });
    player._dirty = true;
    const message = { t: "full", player: present(player), board: boardFor(player.nameKey) };
    if (result.sold) message.sold = result.sold;
    send(ws, message);
    store.markDirty();
  }

  function presence() {
    return {
      get: (key) => store.get(key),
      online: (key) => sockets.has(key),
      number: (key) => store.getAccount(key)?.playerNumber || null,
    };
  }

  function devCard(target, account) {
    const ban = store.getBan(target.nameKey);
    return {
      name: target.name,
      playerNumber: account.playerNumber,
      level: overallLevel(target),
      banned: !!ban,
      banText: ban ? banText(ban) : "",
    };
  }

  function resolveDevTarget(msg) {
    const raw = msg.number ?? msg.playerNumber ?? msg.query ?? msg.name;
    const text = raw == null ? "" : String(raw).trim();
    if (!text) return { error: "Look up a hero by name or player number." };
    if (/^#?\d+$/.test(text)) {
      const found = store.findByNumber(text.replace(/^#/, ""));
      if (!found) return { error: "No hero with that player number." };
      const player = store.get(found.usernameKey);
      if (!player) return { error: "No hero with that player number." };
      return { usernameKey: found.usernameKey, account: found.account, player };
    }
    const name = cleanName(text);
    if (!name) return { error: "Use a character name or a player number." };
    const key = name.toLowerCase();
    const player = store.get(key);
    const account = store.getAccount(key);
    if (!player || !account) return { error: "No hero by that name." };
    return { usernameKey: key, account, player };
  }

  function notify(nameKey, message) {
    const player = store.get(nameKey);
    const socket = sockets.get(nameKey);
    if (!player || !socket) return;
    player._dirty = true;
    send(socket, { t: "notice", message, social: socialView(player, presence()) });
  }

  function onChat(ws, text) {
    const player = must(ws);
    if (!player?.classId) return;
    const clean = cleanChat(text);
    if (!clean) return;
    const now = Date.now();
    if (now - (player._chatAt || 0) < 700) {
      return send(ws, { t: "err", message: "Easy — give the grove a second." });
    }
    player._chatAt = now;
    player.bubble = { text: clean, until: now + 5000 };
    const message = { from: player.name, text: clean, at: now, zoneId: player.zoneId, classId: player.classId };
    store.addChat(message);
    for (const socket of sockets.values()) send(socket, { t: "chat", msg: message });
  }

  function findHero(raw) {
    const text = raw == null ? "" : String(raw).trim();
    if (!text) return { error: "Use a name or a player number." };
    if (/^#?\d+$/.test(text)) {
      const found = store.findByNumber(text.replace(/^#/, ""));
      const player = found ? store.get(found.usernameKey) : null;
      if (!player) return { error: "No hero with that player number." };
      return { player };
    }
    const name = cleanName(text);
    if (!name) return { error: "Use a name or a player number." };
    const player = store.get(name.toLowerCase());
    if (!player) return { error: "No hero by that name." };
    return { player };
  }

  function onFriend(ws, msg) {
    const player = must(ws);
    if (!player) return send(ws, { t: "err", code: "auth", message: "Sign in again." });
    if (!player.classId) return send(ws, { t: "err", message: "Pick a path first." });
    const found = findHero(msg.query ?? msg.name ?? msg.number);
    if (found.error) return send(ws, { t: "err", message: found.error });
    const target = found.player;
    let result;
    if (msg.t === "friend-ask") result = requestFriend(player, target);
    else if (msg.t === "friend-answer") result = finishAnswer(player, target, msg.accept !== false);
    else if (msg.t === "friend-cancel") result = cancelRequest(player, target);
    else if (msg.t === "friend-remove") result = removeFriend(player, target);
    else result = friendTeleport(player, target, sockets.has(target.nameKey));
    if (!result.ok) return send(ws, { t: "err", message: result.error });
    player._dirty = true;
    if (target && target !== player) target._dirty = true;
    send(ws, { t: "full", player: present(player), board: boardFor(player.nameKey) });
    if (target && target !== player) {
      const note = result.requested
        ? `${player.name} sent a friend request.`
        : result.accepted
          ? `${player.name} accepted your friend request.`
          : "";
      notify(target.nameKey, note);
    }
    if (result.zoneName) send(ws, { t: "fx", kind: "warp", zoneName: result.zoneName });
    store.markDirty();
    void store.flush();
  }

  function audit(account, player, action, target, detail) {
    store.addAudit({
      at: Date.now(),
      accountId: account.id,
      name: player.name,
      action,
      target,
      detail: detail || "",
    });
  }

  function onDev(ws, msg) {
    const player = must(ws);
    if (!player) return send(ws, { t: "err", code: "auth", message: "Sign in again." });
    const account = store.getAccount(player.nameKey);
    if (!isDevAccount(account)) return send(ws, { t: "err", message: "That action isn't available." });
    if (msg.t === "dev-resetpw" && account.playerNumber !== 1001) {
      return send(ws, { t: "err", message: "That action isn't available." });
    }
    if (devLimited(account.id)) return send(ws, { t: "err", message: "Slow down a moment." });
    if (msg.t === "dev-bans") {
      return send(ws, { t: "dev", bans: store.listBans() });
    }
    if (msg.t === "dev-lookup") {
      const found = resolveDevTarget(msg);
      if (found.error) return send(ws, { t: "err", message: found.error });
      return send(ws, { t: "dev", bans: store.listBans(), lookup: devCard(found.player, found.account) });
    }
    if (msg.t === "dev-ban" || msg.t === "dev-unban") {
      const found = resolveDevTarget(msg);
      if (found.error) return send(ws, { t: "err", message: found.error });
      const key = found.usernameKey;
      const target = found.player;
      const targetAccount = found.account;
      const who = `#${targetAccount.playerNumber} ${target.name}`;
      if (msg.t === "dev-unban") {
        if (!store.clearBan(key)) return send(ws, { t: "err", message: "That hero isn't banned." });
        audit(account, player, "unban", who, "");
        send(ws, { t: "dev", bans: store.listBans(), lookup: devCard(target, targetAccount) });
        void store.flush();
        return;
      }
      if (isDevAccount(targetAccount)) return send(ws, { t: "err", message: "Dev accounts can't be banned." });
      const duration = parseDuration(msg.minutes, Date.now());
      if (!duration.ok) return send(ws, { t: "err", message: duration.error });
      const reason = cleanReason(msg.reason);
      const ban = {
        nameKey: key,
        name: target.name,
        playerNumber: targetAccount.playerNumber,
        reason,
        until: duration.until,
        byId: account.id,
        byName: player.name,
        at: Date.now(),
      };
      store.setBan(ban);
      audit(account, player, "ban", who, reason || (duration.until ? "temporary" : "permanent"));
      kick(key, banText(ban));
      send(ws, { t: "dev", bans: store.listBans(), lookup: devCard(target, targetAccount) });
      void store.flush();
      return;
    }
    if (msg.t === "dev-resetpw") {
      const slot = takeResetSlot(resetHits.get(account.id));
      resetHits.set(account.id, slot.hits);
      if (!slot.ok) return send(ws, { t: "err", message: "Slow down a moment." });
      const found = resolveDevTarget(msg);
      if (found.error) return send(ws, { t: "err", message: found.error });
      const target = found.player;
      const targetAccount = found.account;
      let tempPassword;
      if (msg.password == null || msg.password === "") {
        tempPassword = generateTempPassword();
      } else {
        tempPassword = cleanPassword(msg.password);
        if (!tempPassword) return send(ws, { t: "err", message: "Password needs 6–72 characters." });
      }
      store.putAccount({
        username: targetAccount.username,
        createdAt: targetAccount.createdAt,
        ...hashPassword(tempPassword),
      }, target);
      store.deleteUserSessions(target.nameKey);
      const who = `#${targetAccount.playerNumber} ${target.name}`;
      audit(account, player, "resetpw", who, "");
      send(ws, {
        t: "dev",
        resetpw: {
          name: target.name,
          playerNumber: targetAccount.playerNumber,
          tempPassword,
        },
      });
      const live = sockets.get(target.nameKey);
      if (live && live !== ws) kick(target.nameKey, "Your password was reset. Sign in again.");
      void store.flush();
      return;
    }
    let target = player;
    let targetAccount = account;
    const asked = (msg.number != null && msg.number !== "")
      || (typeof msg.query === "string" && msg.query.trim())
      || (typeof msg.name === "string" && msg.name.trim());
    if (asked) {
      const found = resolveDevTarget(msg);
      if (found.error) return send(ws, { t: "err", message: found.error });
      target = found.player;
      targetAccount = found.account;
    }
    const templateId = cleanId(typeof msg.id === "string" ? msg.id : "") || "";
    const tier = typeof msg.tier === "string" ? msg.tier : "";
    const rarity = typeof msg.rarity === "string" ? msg.rarity : "common";
    const result = spawnItem(target, templateId, tier, msg.qty, rarity);
    if (!result.ok) return send(ws, { t: "err", message: result.error });
    const names = result.items.map((item) => item.name).join(", ");
    audit(account, player, "spawn", `#${targetAccount.playerNumber} ${target.name}`, `${result.items.length} ${tier} ${templateId} ${names}`);
    target._dirty = true;
    if (sockets.get(target.nameKey)) send(sockets.get(target.nameKey), { t: "full", player: present(target) });
    send(ws, { t: "dev", bans: store.listBans(), lookup: devCard(target, targetAccount) });
    void store.flush();
  }

  function handle(ws, msg) {
    if (!msg || typeof msg !== "object" || typeof msg.t !== "string") return;
    if (msg.t === "register") return register(ws, msg);
    if (msg.t === "login") return login(ws, msg);
    if (msg.t === "resume") return resume(ws, msg.token);
    if (msg.t === "logout") {
      if (ws.token) store.deleteSession(hashToken(ws.token));
      if (ws.playerKey && sockets.get(ws.playerKey) === ws) {
        const player = store.get(ws.playerKey);
        if (player) player.lastSimAt = Date.now();
        sockets.delete(ws.playerKey);
      }
      ws.playerKey = null;
      ws.token = null;
      send(ws, { t: "bye" });
      void store.flush();
      return;
    }
    if (msg.t === "class" || msg.t === "classchange") {
      const player = must(ws);
      if (!player) return send(ws, { t: "err", code: "auth", message: "Sign in again." });
      const id = cleanId(msg.id);
      if (!id) return send(ws, { t: "err", message: "Unknown path." });
      const result = choosePath(player, id);
      if (!result.ok) return send(ws, { t: "err", message: result.error });
      if (result.from && result.from !== result.to) {
        const note = { t: "fx", kind: "swap", id: player.nameKey, from: result.from, to: result.to };
        for (const [key, socket] of sockets) {
          const other = store.get(key);
          if (!other || roomOf(other) !== roomOf(player)) continue;
          send(socket, note);
        }
      }
      send(ws, { t: "full", player: present(player), board: boardFor(player.nameKey) });
      void store.flush();
      return;
    }
    if (msg.t === "dev-ban" || msg.t === "dev-unban" || msg.t === "dev-bans" || msg.t === "dev-lookup" || msg.t === "dev-spawn" || msg.t === "dev-resetpw") {
      return onDev(ws, msg);
    }
    if (msg.t === "friend-ask" || msg.t === "friend-answer" || msg.t === "friend-cancel" || msg.t === "friend-remove" || msg.t === "friend-warp") {
      return onFriend(ws, msg);
    }
    if (msg.t === "stat") return act(ws, (player) => allocate(player, msg.stat, Number(msg.n)));
    if (msg.t === "skill") return act(ws, (player) => upgradeSkill(player, cleanId(msg.id) || ""));
    if (msg.t === "effect") return act(ws, (player) => toggleLoadout(player, cleanId(msg.id) || ""));
    if (msg.t === "buy") return act(ws, (player) => buy(player, cleanId(msg.id) || ""));
    if (msg.t === "sell") return act(ws, (player) => sell(player, cleanId(msg.uid) || ""));
    if (msg.t === "sell-lower") return act(ws, (player) => sellLowerGrade(player));
    if (msg.t === "autosell") return act(ws, (player) => setAutoSell(player, msg.on === true));
    if (msg.t === "lock") return act(ws, (player) => toggleLock(player, cleanId(msg.uid) || ""));
    if (msg.t === "equip") return act(ws, (player) => equip(player, cleanId(msg.uid) || ""));
    if (msg.t === "element") return act(ws, (player) => setWeaponElement(player, typeof msg.id === "string" ? msg.id : ""));
    if (msg.t === "unequip") return act(ws, (player) => unequip(player, typeof msg.slot === "string" ? msg.slot : ""));
    if (msg.t === "zone") return act(ws, (player) => travel(player, cleanId(msg.id) || ""));
    if (msg.t === "house") return onHouse(ws, msg);
    if (msg.t === "retrain") return act(ws, (player) => retrain(player));
    if (msg.t === "look") {
      const player = must(ws);
      if (!player?.classId) return send(ws, { t: "err", message: "Pick a path first." });
      player.look = sanitizeLook(msg.look);
      player._dirty = true;
      send(ws, { t: "full", player: present(player), board: boardFor(player.nameKey) });
      store.markDirty();
      void store.flush();
      return;
    }
    if (msg.t === "chat") return onChat(ws, msg.text);
    if (msg.t === "input") {
      const player = must(ws);
      if (!player?.classId) return;
      player.input = {
        left: !!msg.left,
        right: !!msg.right,
        up: !!msg.up,
        down: !!msg.down,
        jump: !!msg.jump,
        attack: !!msg.attack,
        skill: msg.skill === true || msg.skill === 0 || msg.skill === 1 || msg.skill === 2,
        skillSlot: msg.skill === true ? 0 : (msg.skill === 0 || msg.skill === 1 || msg.skill === 2 ? msg.skill : null),
      };
      if (typeof msg.auto === "boolean") player.autoHunt = msg.auto;
    }
  }

  wss.on("connection", (ws, req) => {
    if (sockets.size >= LIMITS.sockets) {
      ws.close(1013, "full");
      return;
    }
    ws.ip = clientIp(req);
    ws.on("message", (data, isBinary) => {
      if (isBinary || data.length > 4000) return;
      let msg;
      try {
        msg = JSON.parse(data.toString());
      } catch {
        return;
      }
      try {
        handle(ws, msg);
      } catch (error) {
        console.error(error);
        send(ws, { t: "err", message: "Something went sideways." });
      }
    });
    ws.on("close", () => {
      const key = ws.playerKey;
      if (!key || sockets.get(key) !== ws) return;
      sockets.delete(key);
      const player = store.get(key);
      if (player) player.lastSimAt = Date.now();
      void store.flush();
    });
  });

  const combatTimer = setInterval(() => {
    const now = Date.now();
    const dt = Math.max(16, Math.min(80, now - lastTick));
    lastTick = now;
    const byZone = new Map();
    const before = new Map();
    for (const key of sockets.keys()) {
      const player = store.get(key);
      if (!player?.classId) continue;
      const bucket = byZone.get(roomOf(player)) || [];
      bucket.push(player);
      byZone.set(roomOf(player), bucket);
      before.set(key, persistStamp(player));
      player.lastSimAt = now;
    }
    const echoed = [];
    const mobsByZone = stepZones(byZone, dt, (player, event) => {
      const bucketEvents = events.get(player.nameKey) || [];
      bucketEvents.push(event);
      if (bucketEvents.length > 16) bucketEvents.splice(0, bucketEvents.length - 16);
      events.set(player.nameKey, bucketEvents);
      if ((event.type === "hit" && event.who === "foe") || event.type === "level") {
        echoed.push({ room: roomOf(player), from: player.nameKey, event });
      }
      if (event.type === "level" || event.type === "loot" || event.type === "overflow" || event.type === "god") {
        player._dirty = true;
        void store.flush();
      }
      if (event.type === "god") announceGod(player, event.name);
    });
    for (const item of echoed) {
      for (const key of sockets.keys()) {
        if (key === item.from) continue;
        const other = store.get(key);
        if (!other || roomOf(other) !== item.room) continue;
        const bucketEvents = events.get(key) || [];
        bucketEvents.push({ ...item.event, echo: true });
        if (bucketEvents.length > 16) bucketEvents.splice(0, bucketEvents.length - 16);
        events.set(key, bucketEvents);
      }
    }
    for (const [key, socket] of sockets) {
      const player = store.get(key);
      if (!player?.classId) continue;
      const zonePlayers = byZone.get(roomOf(player)) || [];
      send(socket, {
        t: "tick",
        self: viewCombatant(player),
        others: zonePlayers.filter((other) => other.nameKey !== key).map(viewCombatant),
        mobs: mobsByZone.get(roomOf(player)) || [],
        events: events.get(key) || [],
        social: socialView(player, presence()),
        online: sockets.size,
        here: zonePlayers.length,
      });
      if (player._dirty) {
        player._dirty = false;
        send(socket, { t: "full", player: present(player) });
      }
    }
    events.clear();
    for (const [key, stamp] of before) {
      const player = store.get(key);
      if (!player || persistStamp(player) !== stamp) {
        store.markDirty();
        break;
      }
    }
  }, 50);

  const saveTimer = setInterval(() => {
    void store.flush();
  }, 30 * 1000);
  saveTimer.unref?.();

  const boardTimer = setInterval(() => {
    if (!sockets.size) return;
    for (const [key, socket] of sockets) {
      send(socket, { t: "board", board: boardFor(key) });
    }
  }, 2000);

  await new Promise((resolve) => server.listen(port, "0.0.0.0", resolve));
  const actualPort = server.address().port;

  async function close() {
    clearInterval(combatTimer);
    clearInterval(boardTimer);
    clearInterval(saveTimer);
    for (const socket of sockets.values()) socket.terminate();
    sockets.clear();
    wss.close();
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, 1000);
      server.close(() => {
        clearTimeout(timer);
        resolve();
      });
      server.closeAllConnections?.();
    });
    await store.flush();
    await store.close?.();
  }

  return { server, port: actualPort, close, store };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const dataDir = process.env.DATA_DIR || path.join(ROOT, "data");
  const port = Number(process.env.PORT) || 8787;
  const sourceUrl = process.env.DATABASE_URL || "";
  const targetUrl = process.env.NEW_DATABASE_URL || "";
  if (sourceUrl) logDbUsing(sourceUrl);
  else if (targetUrl) logDbUsing(targetUrl);
  const chosen = await migrateToNewDatabase({ sourceUrl, targetUrl });
  if (chosen.failed && !process.env.DATABASE_URL) {
    console.error("[db-migrate] FAILED: not starting without a database");
    process.exit(1);
  }
  const app = await start({ port, dataDir, databaseUrl: chosen.url || undefined });
  console.log("Acornvale is ready");
  console.log(`  Local:   http://localhost:${app.port}`);
  for (const list of Object.values(os.networkInterfaces())) {
    for (const net of list || []) {
      if (net.family === "IPv4" && !net.internal) console.log(`  Network: http://${net.address}:${app.port}`);
    }
  }
  const shutdown = () => {
    app.close().then(() => process.exit(0)).catch(() => process.exit(1));
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
