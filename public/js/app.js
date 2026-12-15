import "./element-fx.js";
import { FRAME_POSE_MS, SKILL_FX_MS, SKILLS } from "./hero-anim.js";
import { skillIconEl } from "./skill-icons.js";
import { skillReadyEvent } from "./skill-ready.js";
import { frameDefaults, framesReady, preload as preloadFrames } from "./hero-frames.js";
import { DEFAULT_LOOK, LOOK_OPTIONS, drawChibiLook, outfitsFor, randomLook, sanitizeLook } from "./look.js";
import { classLabel, devRows, filterDevRows } from "./dev-list.js";
import { createStage, noteClassSwap, noteLevelUp, renderState, stagePixelRatio } from "./render.js";
import * as WorldBG from "./world-bg.js";
import { furnitureSpot } from "./house-place.js";
import { stepBody } from "./physics.js";
import { BODY_IDS, BODY_LAYERS } from "./body-layers.js";

const TOKEN_KEY = "acornvale-token";
const LOOK_KEY = "acornLook";
const EFFECTS_KEY = "acornEffects";
const S = {
  catalog: null,
  me: null,
  monster: null,
  others: [],
  here: 1,
  online: 1,
  poses: new Map(),
  floaters: [],
  lines: ["The grove is waking up."],
  levelFx: null,
  shakeAt: 0,
  popAt: 0,
  hadMonster: false,
  weaponRarity: null,
  skill: null,
  unread: 0,
  reduce: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  mobs: [],
  map: null,
  bans: [],
  lookup: null,
  spawnId: null,
  spawnGrade: null,
  spawnFilters: { classId: "all", grade: "all", slot: "all" },
  houseEdit: false,
  placeId: null,
  placeFlip: false,
  placeGhost: null,
  furnOwnedOnly: localStorage.getItem("acornFurnOwned") !== "all",
  confirmFriend: "",
  body: null,
  auto: true,
  bursts: [],
  cutin: null,
  speedUntil: 0,
  inputAt: 0,
  lookOpen: false,
};

const lookUi = { look: null, tab: null, frame: 0 };

const FRAME_COLORS = ["outfitPrimary", "outfitSecondary", "outfitAccent"];
const LOOK_ORDER = ["skin", "hair", "eyes", ...FRAME_COLORS];
const LOOK_LABELS = {
  skin: "Skin",
  hair: "Hair",
  eyes: "Eyes",
  outfitPrimary: "Primary",
  outfitSecondary: "Second",
  outfitAccent: "Accent",
};
const CUSTOM_COLOR = new Set(["skin", "hair", "eyes", ...FRAME_COLORS]);

function lookKeys() {
  return LOOK_ORDER.slice();
}

function nearestHex(options, hex) {
  const n = parseInt(String(hex).slice(1), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  let best = options[0], score = Infinity;
  for (const option of options) {
    const v = parseInt(option.slice(1), 16);
    const dr = r - ((v >> 16) & 255), dg = g - ((v >> 8) & 255), db = b - (v & 255);
    const dist = dr * dr + dg * dg + db * db;
    if (dist < score) { score = dist; best = option; }
  }
  return best;
}

function channelColor(look, key) {
  if (look?.[key] && /^#[0-9a-fA-F]{6}$/.test(look[key])) return look[key].toLowerCase();
  const painted = frameDefaults(S.me?.classId);
  if (key === "outfitPrimary") return (look?.outfitColor || painted?.primary || "#c0392b").toLowerCase();
  if (painted) {
    if (key === "outfitSecondary") return painted.secondary;
    if (key === "outfitAccent") return painted.accent;
    if (key === "hair") return painted.hair;
    if (key === "skin") return nearestHex(LOOK_OPTIONS.skin, painted.skin);
    if (key === "eyes") return painted.eye;
  }
  if (key === "outfitSecondary") return "#f4efe4";
  if (key === "outfitAccent") return "#e8b44a";
  return "#888888";
}

function lookChoices(key, look) {
  if (FRAME_COLORS.includes(key)) return LOOK_OPTIONS.outfitColor;
  if (key === "outfit") return outfitsFor(look?.body);
  const spec = LOOK_OPTIONS[key];
  if (Array.isArray(spec)) return spec;
  if (spec && typeof spec === "object") {
    const body = look?.body && Array.isArray(spec[look.body]) ? look.body : "male";
    if (Array.isArray(spec[body])) return spec[body];
    const first = Object.values(spec).find((value) => Array.isArray(value));
    return first || [];
  }
  return [];
}

function lookLabel(key) {
  return LOOK_LABELS[key] || String(key).replace(/([A-Z])/g, " $1").replace(/^./, (letter) => letter.toUpperCase());
}

function readCachedLook() {
  try {
    return JSON.parse(localStorage.getItem(LOOK_KEY) || "null");
  } catch {
    return null;
  }
}

function renderLookUi() {
  const keys = lookKeys();
  if (!keys.includes(lookUi.tab)) lookUi.tab = keys[0];
  lookUi.look = sanitizeLook(lookUi.look);
  fill($("look-tabs"), keys.map((key) => el("button", {
    type: "button",
    class: key === lookUi.tab ? "on" : "",
    "data-look-key": key,
    text: lookLabel(key),
  })));
  const options = lookChoices(lookUi.tab, lookUi.look);
  const picked = (FRAME_COLORS.includes(lookUi.tab) ? channelColor(lookUi.look, lookUi.tab) : lookUi.look[lookUi.tab] || "").toLowerCase();
  const swatches = options.map((value) => {
    const swatch = typeof value === "string" && value.startsWith("#");
    return el("button", {
      type: "button",
      class: picked === String(value).toLowerCase() ? "look-opt on" : "look-opt",
      "data-look-value": value,
      style: swatch ? `background:${value}` : "",
      "aria-label": String(value),
      text: swatch ? "" : String(value),
    });
  });
  if (CUSTOM_COLOR.has(lookUi.tab)) {
    const current = channelColor(lookUi.look, lookUi.tab);
    const custom = !options.map((value) => String(value).toLowerCase()).includes(current);
    const picker = el("input", { type: "color", value: /^#[0-9a-fA-F]{6}$/.test(current) ? current : "#000000" });
    picker.addEventListener("input", (event) => {
      const patch = { [lookUi.tab]: event.target.value };
      if (lookUi.tab === "outfitPrimary") patch.outfitColor = event.target.value;
      if (lookUi.tab === "skin") patch.skin = nearestHex(LOOK_OPTIONS.skin, event.target.value);
      lookUi.look = sanitizeLook({ ...lookUi.look, ...patch });
      localStorage.setItem(LOOK_KEY, JSON.stringify(lookUi.look));
    });
    picker.addEventListener("change", () => renderLookUi());
    swatches.push(el("label", {
      class: custom ? "look-opt custom on" : "look-opt custom",
      style: custom ? `background:${current}` : "",
      text: "Custom",
    }, picker));
  }
  const opts = $("look-opts");
  opts.classList.toggle("three", options.length === 5);
  fill(opts, swatches);
  localStorage.setItem(LOOK_KEY, JSON.stringify(lookUi.look));
}

function startLookLoop() {
  const canvas = $("look-stage");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cssW = 220;
  const cssH = 240;
  canvas.style.width = `${cssW}px`;
  canvas.style.height = `${cssH}px`;
  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);
  cancelAnimationFrame(lookUi.frame);
  const loop = (ts) => {
    if (!S.lookOpen) return;
    lookUi.frame = requestAnimationFrame(loop);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);
    ctx.fillStyle = "#31445c";
    ctx.beginPath();
    ctx.ellipse(110, 208, 64, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    const shown = classShowcase(S.me?.classId) || { cls: "Warrior", weapon: { id: "training-blade", tier: "starter" } };
    drawChibiLook(ctx, 110, 214, lookUi.look, 1.55, ts / 1000, {
      ...shown, worn: { hat: false, top: false, shoes: false }, poseName: "idle", ground: true,
    });
  };
  lookUi.frame = requestAnimationFrame(loop);
}

function openLook() {
  const cached = readCachedLook();
  const starting = S.me?.lookChosen ? S.me.look : (cached || S.me?.look || DEFAULT_LOOK);
  lookUi.look = sanitizeLook(starting);
  lookUi.tab = lookKeys()[0] || null;
  preloadFrames(S.me?.classId || "warrior").then(() => { if (S.lookOpen) renderLookUi(); });
  show("look");
  renderLookUi();
}

const $ = (id) => document.getElementById(id);
const loginBtn = $("login-btn");
const loginStatus = $("login-status");

let ws = null;
let retry = 400;
let reconnectTimer = null;
let pending = null;

function el(tag, attrs = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value == null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = value;
    else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? "" : String(value));
  }
  for (const kid of kids) {
    if (kid == null || kid === false) continue;
    node.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return node;
}

function fill(node, kids) {
  node.replaceChildren();
  for (const kid of kids) if (kid) node.append(kid);
}

function fmt(n) {
  return Math.floor(Number(n) || 0).toLocaleString("en-US");
}

function classOf(id) {
  return S.catalog?.classes.find((row) => row.id === id) || null;
}

function zoneOf(id) {
  if (id === "house") {
    const mine = !S.me?.houseOwner || S.me.houseOwner === S.me.id;
    return {
      id: "house",
      name: mine ? "My House" : `${S.me?.houseHostName || "A friend"}'s House`,
      safe: true,
      sky: ["#3a2418", "#6a4632"],
      hill: "#4a3024",
      ground: "#6b4228",
      accent: "#e7c48a",
    };
  }
  return S.catalog?.zones.find((row) => row.id === id) || null;
}

function mapFor(zoneId) {
  if (zoneId === "house") return S.catalog?.maps?.house || null;
  return S.catalog?.maps?.[zoneId] || null;
}

let backdropKey = "";
let backdropPending = "";
function showWorldRetry(zoneId, error) {
  const box = $("world-retry");
  if (!box) return;
  const id = zoneId || "";
  if (!box.classList.contains("hidden") && box.dataset.zone === id) return;
  console.error("Acornvale world failed", id, error || "");
  box.dataset.zone = id;
  box.classList.remove("hidden");
}

function takeMap(zoneId) {
  const map = mapFor(zoneId);
  if (zoneId && !map) {
    showWorldRetry(zoneId, new Error("This grove has no map."));
    return null;
  }
  const box = $("world-retry");
  if (map && box && box.dataset.zone === zoneId) box.classList.add("hidden");
  return map;
}

function warmBackdrop(zoneId) {
  if (!zoneId) return;
  const low = effectsMode() === "low";
  const stage = $("stage");
  const viewH = Math.round(stage?.getBoundingClientRect().height || 480);
  const scale = stagePixelRatio();
  const key = `${zoneId}|${viewH}|${scale}`;
  if (key === backdropKey || key === backdropPending) return;
  const changing = backdropKey && !backdropKey.startsWith(`${zoneId}|`);
  if (changing) S.warpUntil = Math.max(S.warpUntil || 0, performance.now() + 700);
  const start = () => {
    if (backdropKey === key) {
      backdropPending = "";
      return;
    }
    backdropKey = key;
    backdropPending = "";
    try {
      WorldBG.prewarm(zoneOf(zoneId) || { id: zoneId }, low, scale, viewH);
    } catch (error) {
      backdropKey = "";
      showWorldRetry(zoneId, error);
    }
  };
  // The ink pass costs a frame or two. Paint the travel fade first, then build.
  if (changing || (S.warpUntil || 0) > performance.now()) {
    backdropPending = key;
    requestAnimationFrame(() => requestAnimationFrame(start));
    return;
  }
  start();
}

let autoSoldBatch = null;

function noteAutoSold(count, gold, source) {
  const n = Math.max(0, Math.floor(Number(count) || 0));
  const paid = Math.max(0, Math.floor(Number(gold) || 0));
  if (!n || paid < 0) return;
  window.dispatchEvent(new CustomEvent("acorn:auto-sold", {
    detail: { count: n, gold: paid, source: source === "button" ? "button" : "auto" },
  }));
}

function queueAutoSold(gold) {
  if (!autoSoldBatch) autoSoldBatch = { count: 0, gold: 0, timer: null };
  autoSoldBatch.count += 1;
  autoSoldBatch.gold += Math.max(0, Math.floor(Number(gold) || 0));
  clearTimeout(autoSoldBatch.timer);
  autoSoldBatch.timer = setTimeout(() => {
    const batch = autoSoldBatch;
    autoSoldBatch = null;
    noteAutoSold(batch.count, batch.gold, "auto");
  }, 500);
}

function toast(message) {
  if (!message) return;
  const node = el("div", { class: "toast", text: message });
  $("toasts").append(node);
  setTimeout(() => node.remove(), 3200);
}

function show(name) {
  $("screen-login").classList.toggle("hidden", name !== "login");
  $("screen-job").classList.toggle("hidden", name !== "job");
  $("screen-look").classList.toggle("hidden", name !== "look");
  $("screen-game").classList.toggle("hidden", name !== "game");
  document.body.classList.toggle("grove", name === "game");
  S.lookOpen = name === "look";
  if (name === "look") startLookLoop();
  if (name === "game") maybeIosHint();
}

function setConn(live) {
  const node = $("conn");
  node.textContent = live ? "Live" : "Reconnecting…";
  node.classList.toggle("live", live);
}

function send(obj) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
  else {
    // Held-key input packets go out every ~70 ms. Letting one replace a real tap (class switch,
    // equip, buy) while the socket is down drops the tap, so only deliberate messages wait.
    if (obj.t !== "input") pending = obj;
    connect();
  }
}

function connect() {
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
  const proto = location.protocol === "https:" ? "wss" : "ws";
  ws = new WebSocket(`${proto}://${location.host}/ws`);
  ws.addEventListener("open", () => {
    retry = 400;
    setConn(true);
    // A dropped socket comes back unsigned. Resume the saved session first, then send the
    // waiting tap, so the server knows who is asking. Sign-in messages carry their own auth.
    const token = localStorage.getItem(TOKEN_KEY);
    const selfAuth = pending && (pending.t === "login" || pending.t === "register" || pending.t === "resume" || pending.t === "logout");
    if (token && !selfAuth) ws.send(JSON.stringify({ t: "resume", token }));
    if (pending) {
      ws.send(JSON.stringify(pending));
      pending = null;
    }
  });
  ws.addEventListener("message", (event) => {
    let msg;
    try {
      msg = JSON.parse(event.data);
    } catch {
      return;
    }
    onMessage(msg);
  });
  ws.addEventListener("close", () => {
    setConn(false);
    ws = null;
    if (!$("screen-login").classList.contains("hidden")) loginBtn.disabled = false;
    clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(connect, retry);
    retry = Math.min(6000, Math.round(retry * 1.6));
  });
}

function notePose(name, pose) {
  if (!name || !pose) return;
  const prev = S.poses.get(name);
  if (!prev || prev.seq !== pose.seq) {
    S.poses.set(name, {
      seq: pose.seq,
      kind: pose.kind,
      at: performance.now(),
      skillId: pose.skillId || null,
      skillName: pose.skillName || null,
    });
  }
}

function poseInfo(name, hp, classId) {
  const pose = S.poses.get(name);
  if (hp <= 0) return { name: "down", age: pose ? performance.now() - pose.at : 0, skillId: null, skillName: null };
  if (!pose) return { name: "idle", age: 0, skillId: null, skillName: null };
  const age = performance.now() - pose.at;
  let poseName = "idle";
  // Brush skills run for SKILL_FX_MS. Painted attacks use the frame length; the paper doll still cuts attack at 280.
  const swingMs = pose.kind === "skill" ? SKILL_FX_MS : (framesReady(classId) && FRAME_POSE_MS[pose.kind] ? FRAME_POSE_MS[pose.kind] : 280);
  if (pose.kind === "down") poseName = age < 800 ? "down" : "idle";
  else if ((pose.kind === "attack" || pose.kind === "skill") && age < swingMs) poseName = pose.kind;
  else if (pose.kind === "hit" && age < 180) poseName = "hit";
  return { name: poseName, age, skillId: pose.skillId, skillName: pose.skillName };
}

function pushLine(text) {
  S.lines.unshift(text);
  if (S.lines.length > 3) S.lines.length = 3;
  $("combat-log").textContent = S.lines.join("\n");
}

function pushFloater(event) {
  S.bursts.push({ x: event.x || S.body?.x || 80, y: (event.y || S.body?.y || 80) + 10, until: performance.now() + 280 });
  const spread = event.spread || 0;
  S.floaters.push({
    x: (event.x || S.body?.x || 80) + spread * 22 - 6,
    y: (event.y || S.body?.y || 80) - 10 - spread * 16,
    text: event.crit ? `${event.amount}!` : String(event.amount),
    color: event.crit ? "#ffe08a" : event.echo ? "#ffe7c2" : "#fff8f2",
    crit: event.crit,
    born: performance.now(),
  });
}

function pushEvent(event) {
  if (event.echo && event.type === "hit" && event.who === "foe") {
    pushFloater(event);
    return;
  }
  if (event.type === "hit" && event.who === "foe") {
    const text = event.skill
      ? `${event.skill} ${event.crit ? "crits" : "hits"} ${event.name} for ${event.amount}`
      : `${event.crit ? "Critical! " : ""}You hit ${event.name} for ${event.amount}`;
    pushLine(text);
    pushFloater(event);
  } else if (event.type === "hit" && event.who === "you") {
    pushLine(`${event.name} hits you for ${event.amount}`);
    S.floaters.push({
      x: event.x || S.body?.x || 80,
      y: (event.y || S.body?.y || 80) - 10 - 36, // clear the 1.8x hero; combat boxes stay put
      text: String(event.amount),
      color: "#ff8fb3",
      crit: false,
      born: performance.now(),
    });
  } else if (event.type === "kill") {
    pushLine(`${event.name} drops. +${event.xp} XP, +${event.gold} gleams`);
    S.floaters.push({
      x: 150,
      y: 168,
      text: `+${event.gold}`,
      color: "#ffd56a",
      crit: false,
      born: performance.now(),
    });
  } else if (event.type === "loot") {
    pushLine(`Found ${event.name}`);
  } else if (event.type === "autosell") {
    queueAutoSold(event.gold || 0);
  } else if (event.type === "overflow") {
    pushLine(`${event.name} sold for ${event.gold} gleams`);
  } else if (event.type === "level") {
    const who = event.id || event.name || S.me?.id || S.me?.name;
    noteLevelUp(who, `${event.className || "Hero"} ${event.level}`);
    if (!event.echo) {
      pushLine(event.className ? `${event.className} ${event.level}!` : `Level ${event.level}!`);
      if (!S.reduce && navigator.vibrate) navigator.vibrate(30);
    }
  } else if (event.type === "down") {
    pushLine("You stumble and get back up.");
  }
}

function updateHud() {
  const me = S.me;
  if (!me) return;
  const hpPct = me.maxHp ? Math.max(0, Math.min(100, (me.hp / me.maxHp) * 100)) : 0;
  const xpPct = me.xpNext ? Math.max(0, Math.min(100, (me.xp / me.xpNext) * 100)) : 0;
  $("hp-bar").style.width = `${hpPct}%`;
  $("hp-label").textContent = `${fmt(me.hp)} / ${fmt(me.maxHp)} HP`;
  const classLevel = me.classLevel || me.level;
  const className = me.className || classOf(me.classId)?.name || "Hero";
  $("xp-label").textContent = me.maxed ? "MAX" : `${fmt(me.xp)} / ${fmt(me.xpNext)} XP`;
  $("xp-bar").style.width = me.maxed ? "100%" : `${xpPct}%`;
  $("level").textContent = `Lv ${me.level} · ${className} ${classLevel}`;
  $("gold").textContent = fmt(me.gold);
  const zone = zoneOf(me.zoneId);
  $("zone-name").textContent = zone?.name || "Acornvale";
  const hereCount = $("here-count");
  if (hereCount) hereCount.textContent = `${S.here || 1} here`;
  const boss = (S.mobs || []).find((mob) => mob.elite);
  $("stage-wrap").dataset.monster = (S.mobs && S.mobs[0]?.name) || "";
  $("stage-wrap").dataset.mobs = String((S.mobs || []).length);
  $("stage-wrap").dataset.boss = boss?.name || "";
  $("stage-wrap").dataset.auto = S.auto ? "1" : "";
  $("stage-wrap").dataset.here = String(S.here || 1);
  const autoBtn = $("btn-auto");
  if (autoBtn) {
    autoBtn.classList.toggle("on", !!S.auto && !zone?.safe);
    autoBtn.textContent = zone?.safe ? "Rest" : "Auto";
  }
  const job = classOf(me.classId);
  $("who").textContent = `${me.name}${job ? ` · ${job.name}` : ""}`;
  const playerId = $("player-id");
  if (playerId) {
    playerId.textContent = me.playerNumber ? `Player #${me.playerNumber}` : "Player";
    playerId.dataset.number = me.playerNumber ? `#${me.playerNumber}` : "";
  }
  renderClassPanel();
  $("skill-wrap").classList.add("hidden");
  paintSkillButtons();
  for (const button of document.querySelectorAll("[data-price]")) {
    button.disabled = me.gold < Number(button.dataset.price);
  }
  updateDots();
}

function updateDots() {
  $("dot-hero").classList.toggle("hidden", !(S.me?.stats?.points > 0));
  $("dot-skills").classList.toggle("hidden", !(S.me?.skillPoints > 0));
  $("dot-town").classList.toggle("hidden", S.unread <= 0);
  $("dot-town").textContent = S.unread > 0 ? String(Math.min(9, S.unread)) : "";
  const incoming = S.me?.social?.incoming?.length || 0;
  $("dot-friends")?.classList.toggle("hidden", incoming < 1);
  if ($("dot-friends")) $("dot-friends").textContent = incoming > 0 ? String(Math.min(9, incoming)) : "";
  const alert = ["dot-hero", "dot-skills", "dot-town", "dot-friends"].some((id) => {
    const dot = $(id);
    return dot && !dot.classList.contains("hidden");
  });
  $("dot-menu")?.classList.toggle("hidden", !alert);
}

function updatePresence() {
  const names = S.others.map((hero) => hero.name).filter(Boolean);
  $("presence").textContent = names.join(", ");
}

function mood(zone) {
  if (!S.me) return "";
  if (zone.safe) return "Quiet";
  if (gateLevel(S.me) < zone.minLevel) return "Locked";
  const power = S.me.derived?.power || 0;
  if (power >= zone.threat * 1.25) return "Comfortable";
  if (power >= zone.threat * 0.8) return "Fair fight";
  return "Harsh";
}

function statLine(item) {
  const bits = [];
  const add = (key, label) => {
    if (item[key]) bits.push(`${label} +${item[key]}`);
  };
  add("atk", "ATK");
  add("matk", "MAG");
  add("def", "DEF");
  add("hp", "HP");
  add("str", "STR");
  add("dex", "DEX");
  add("int", "INT");
  add("luk", "LUK");
  if (item.crit) bits.push(`CRIT +${Math.round(item.crit * 100)}%`);
  if (item.aspd) bits.push(`SPD +${Math.round(item.aspd * 100)}%`);
  if (item.goldFind) bits.push(`GLEAM +${Math.round(item.goldFind * 100)}%`);
  return bits.join(" · ");
}

function sellPrice(item) {
  const mult = item.rarity === "rare" ? 1.9 : item.rarity === "fine" ? 1.4 : 1;
  return Math.max(1, Math.round(item.price * mult * 0.4));
}

function renderHero() {
  const me = S.me;
  if (!me?.classId) return;
  const d = me.derived;
  const stats = [
    ["str", "STR"],
    ["dex", "DEX"],
    ["int", "INT"],
    ["luk", "LUK"],
  ];
  const root = $("hero-body");
  fill(root, [
    me.playerNumber
      ? el("button", {
        type: "button",
        class: "sheet-id",
        text: `Player #${me.playerNumber}`,
        onclick: () => copyPlayerNumber(me.playerNumber),
      })
      : null,
    el("div", { class: "summary" },
      el("div", {}, el("b", { text: classOf(me.classId)?.title || "" }), el("div", { class: "fine", text: me.tip || "" })),
      el("div", { class: "power" }, el("div", { class: "fine", text: "Power" }), el("b", { text: fmt(d?.power || 0) })),
    ),
    el("div", { class: "derived" },
      el("span", { text: `ATK ${fmt(d?.atk || 0)}` }),
      el("span", { text: `MAG ${fmt(d?.matk || 0)}` }),
      el("span", { text: `DEF ${fmt(d?.def || 0)}` }),
      el("span", { text: `CRIT ${d?.crit ?? 0}%` }),
      el("span", { text: `SPD ${(d?.interval / 1000).toFixed(2)}s` }),
      el("span", { text: `GLEAM +${d?.goldFind || 0}%` }),
    ),
    el("div", { class: "points" },
      el("b", { text: `${me.stats.points} stat points` }),
      me.stats.points > 1
        ? el("button", { type: "button", class: "tiny", text: "All into main", onclick: () => send({ t: "stat", stat: me.mainStat, n: me.stats.points }) })
        : null,
    ),
    ...stats.map(([key, label]) => el("div", { class: `stat-row${me.mainStat === key ? " main" : ""}` },
      el("span", { class: "stat-name", text: label }),
      el("b", { text: String(me.stats[key]) }),
      el("button", {
        type: "button",
        class: "plus",
        text: "+",
        disabled: me.stats.points <= 0,
        onclick: () => send({ t: "stat", stat: key, n: 1 }),
      }),
    )),
    el("div", { class: "row-actions" },
      el("button", { type: "button", class: "ghost", text: "Edit look", onclick: () => openLook() }),
      el("button", {
        type: "button",
        class: "ghost",
        text: `Retrain · ${fmt(me.retrainCost)}`,
        onclick: () => {
          if (confirm(`Retrain for ${fmt(me.retrainCost)} gleams? Stat points come back.`)) send({ t: "retrain" });
        },
      }),
      el("button", { type: "button", class: "ghost", text: "Log out", onclick: signOut }),
    ),
    el("div", { class: "fine", text: `${fmt(me.lifetimeKills)} foes downed` }),
  ]);
}

function animClass(classId) {
  return { warrior: "Warrior", mage: "Mage", archer: "Archer", thief: "Thief" }[classId] || "Warrior";
}

function rankPips(rank, max) {
  const n = Math.max(1, Number(max) || 1);
  const filled = Math.max(0, Number(rank) || 0);
  return el("span", { class: "rank-pips", "aria-label": `${filled} of ${n}` },
    ...Array.from({ length: n }, (_, i) => el("i", { class: i < filled ? "rank-pip on" : "rank-pip" })),
  );
}

function renderSkills() {
  const me = S.me;
  const root = $("skill-list");
  if (!me) return;
  const flourishes = SKILLS[animClass(me.classId)] || [];
  const equipped = new Map((me.loadout || []).filter((row) => row?.id).map((row) => [row.id, row.slot]));
  fill(root, [
    el("div", { class: "points" }, el("b", { text: `${me.skillPoints} skill points` })),
    ...(me.skills || []).map((skill) => el("article", { class: "card" },
      el("div", { class: "card-top" },
        el("b", { text: skill.name }),
        rankPips(skill.rank, skill.max),
      ),
      el("div", { class: "fine", text: skill.desc }),
      el("div", { text: skill.summary }),
      skill.next ? el("div", { class: "fine", text: `Next: ${skill.next}` }) : null,
      el("button", {
        type: "button",
        class: "primary",
        text: skill.rank === 0 ? "Learn" : "Upgrade",
        disabled: me.skillPoints < 1 || skill.rank >= skill.max,
        onclick: () => send({ t: "skill", id: skill.id }),
      }),
    )),
    el("h3", { text: "Equipped skills" }),
    el("p", { class: "fine", text: "Three slots. Tap a flourish to fill the next empty one, or tap it again to take it off." }),
    el("div", { class: "slot-row" },
      ...[1, 2, 3].map((slot) => {
        const row = (me.loadout || []).find((item) => item.slot === slot && item.id);
        return el("div", { class: "slot-chip" },
          row?.id ? skillIconEl(row.id) : el("span", { class: "skill-icon skill-icon-empty", "aria-hidden": "true" }),
          el("span", { class: "slot-chip-copy" },
            el("b", { text: String(slot) }),
            el("span", { text: row?.name || "Empty" }),
          ),
        );
      }),
    ),
    el("div", { class: "effect-grid" },
      ...flourishes.map((flourish) => el("button", {
        type: "button",
        class: equipped.has(flourish.id) ? "effect-pick on" : "effect-pick",
        onclick: (event) => {
          send({ t: "effect", id: flourish.id });
          window.AcornUI?.skillSlotFlash(event.currentTarget);
        },
      },
      el("span", { class: "effect-ico-row" }, skillIconEl(flourish.id), el("b", { text: flourish.name })),
      equipped.has(flourish.id) ? el("span", { class: "slot-no", text: String(equipped.get(flourish.id)) }) : null,
      el("span", { class: "fine", text: flourish.desc }),
      )),
    ),
  ]);
}

const skillWasReady = [null, null, null];

function paintSkillButtons() {
  const rows = S.me?.loadout || [];
  for (let i = 0; i < 3; i += 1) {
    const button = $(`btn-skill-${i}`);
    if (!button) continue;
    const skill = rows[i] && rows[i].slot === i + 1 ? rows[i] : rows.find((row) => row.slot === i + 1);
    const glyph = button.querySelector(".skill-glyph");
    const sweep = button.querySelector(".skill-sweep");
    const ready = !!(skill?.id && skill.ready);
    const readyEvent = skillReadyEvent(skillWasReady[i], ready, i, skill?.id, button);
    if (readyEvent) window.dispatchEvent(readyEvent);
    skillWasReady[i] = ready;
    button.disabled = !skill?.id;
    button.dataset.skillId = skill?.id || "";
    button.classList.toggle("ready", ready);
    if (glyph && glyph.dataset.skill !== (skill?.id || "")) {
      glyph.dataset.skill = skill?.id || "";
      glyph.replaceChildren(skill?.id ? skillIconEl(skill.id) : document.createTextNode("·"));
    }
    if (sweep) sweep.style.setProperty("--charge", String(skill?.id ? skill.charge ?? 1 : 1));
    button.setAttribute("aria-label", skill?.name ? `${skill.name}, slot ${i + 1}` : `Skill slot ${i + 1} empty`);
  }
}

function clientWeapon(item) {
  if (!item?.templateId || !item.tier) return null;
  const weapon = { id: item.templateId, tier: item.tier, element: item.element || "none" };
  if (item.weaponElement && item.weaponElement !== "none") weapon.weaponElement = item.weaponElement;
  return weapon;
}

let bagFocus = null;

const GRADE_TIER = ["starter", "mid", "rare", "epic", "god"];
const GRADE_RARITY = ["common", "fine", "rare"];

function clientLowerGrade(item, equipped) {
  if (!item || !equipped || item.locked) return false;
  if (!item.slot || item.slot !== equipped.slot) return false;
  const tiered = (piece) => piece.tier && GRADE_TIER.includes(piece.tier);
  if (tiered(item) !== tiered(equipped)) return false;
  const rank = (piece) => (tiered(piece) ? GRADE_TIER.indexOf(piece.tier) : Math.max(0, GRADE_RARITY.indexOf(piece.rarity || "common")));
  return rank(item) < rank(equipped);
}

function previewSellLower(me) {
  let count = 0;
  let gold = 0;
  for (const item of me.inventory || []) {
    const equipped = me.equipment?.[item.slot];
    if (!clientLowerGrade(item, equipped)) continue;
    count += 1;
    gold += sellPrice(item);
  }
  return { count, gold };
}

function paintElementIcons(root) {
  const fx = window.ElementFX;
  if (!fx || !root) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  for (const canvas of root.querySelectorAll("canvas.element-icon")) {
    const size = canvas.classList.contains("element-badge") ? 22 : 36;
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    canvas.style.width = `${size}px`;
    canvas.style.height = `${size}px`;
    const ctx = canvas.getContext("2d");
    fx.drawElementIcon(ctx, canvas.dataset.id, canvas.width / 2, canvas.height / 2, size * dpr, {
      selected: canvas.dataset.selected === "1",
    });
  }
}

function elementBadge(item) {
  const id = item?.weaponElement;
  if (!id || id === "none" || !window.ElementFX) return null;
  return el("canvas", {
    class: "element-icon element-badge",
    "data-id": id,
    "data-selected": "1",
    "aria-hidden": "true",
  });
}

function elementPicker(item) {
  const fx = window.ElementFX;
  if (!fx?.ELEMENTS) return null;
  const current = fx.resolveElement(item?.weaponElement);
  return el("div", { class: "element-block" },
    el("h3", { text: "Element" }),
    el("p", { class: "fine", text: "Slotted on the weapon you have out. Swapping is free." }),
    el("div", { class: "element-picker", role: "group", "aria-label": "Weapon element" },
      ...fx.ELEMENTS.map((entry) => {
        const cost = Math.max(0, Number(entry.cost) || 0);
        const on = entry.id === current;
        return el("button", {
          type: "button",
          class: `element-pick${on ? " on" : ""}`,
          title: entry.desc,
          "aria-label": cost > 0 ? `${entry.title}, ${cost} gleams` : entry.title,
          "aria-pressed": on ? "true" : "false",
          onclick: () => send({ t: "element", id: entry.id }),
        },
        el("canvas", {
          class: "element-icon",
          "data-id": entry.id,
          "data-selected": on ? "1" : "0",
        }),
        el("span", { text: cost > 0 ? `${entry.name} · ${cost}` : entry.name }),
        );
      }),
    ),
  );
}

function itemTile(item, slotLabel, onTap) {
  return el("button", {
    type: "button",
    class: `item-tile${item ? ` rarity-${item.rarity}` : ""}${item?.tier ? ` tier-${item.tier}` : ""}${item?.locked ? " locked" : ""}`,
    onclick: onTap,
  },
  elementBadge(item),
  el("b", { class: item ? `rarity-${item.rarity}` : "", text: item ? `${item.locked ? "🔒 " : ""}${item.name}` : "Empty" }),
  item?.tier ? el("span", { class: `tier-label tier-${item.tier}`, text: item.tier }) : null,
  el("span", { text: slotLabel }),
  );
}

function renderBag() {
  const me = S.me;
  if (!me) return;
  const labels = S.catalog?.slotLabels || {};
  const gear = $("bag-gear");
  const shop = $("bag-shop");
  const detail = $("bag-detail");
  const packed = [...me.inventory].sort((a, b) => a.slot.localeCompare(b.slot) || a.name.localeCompare(b.name));
  const focused = bagFocus?.uid
    ? packed.find((item) => item.uid === bagFocus.uid)
    : bagFocus?.slot
      ? me.equipment?.[bagFocus.slot]
      : null;
  if (bagFocus && !focused) bagFocus = null;
  const shopOpen = shop && !shop.classList.contains("hidden");
  if (focused && !shopOpen) {
    gear.classList.add("hidden");
    detail.classList.remove("hidden");
    const line = statLine(focused);
    fill(detail, [
      el("button", {
        type: "button",
        class: "ghost",
        text: "Back",
        onclick: () => { bagFocus = null; renderBag(); },
      }),
      el("article", { class: "card item-detail" },
        el("b", { class: `rarity-${focused.rarity}`, text: focused.name }),
        el("div", { class: "fine", text: `${labels[focused.slot] || focused.slot} · ${focused.rarity}${focused.tier ? ` · ${focused.tier}` : ""}` }),
        el("div", { text: line || "No bonus stats" }),
        focused.slot === "weapon" && !bagFocus.uid ? elementPicker(focused) : null,
        el("div", { class: "row-actions" },
          bagFocus.uid
            ? el("button", {
              type: "button",
              class: "primary",
              text: "Equip",
              onclick: () => { const uid = focused.uid; bagFocus = null; send({ t: "equip", uid }); },
            })
            : el("button", {
              type: "button",
              class: "primary",
              text: "Unequip",
              onclick: () => { const slot = focused.slot; bagFocus = null; send({ t: "unequip", slot }); },
            }),
          el("button", {
            type: "button",
            class: "ghost",
            text: focused.locked ? "Unlock" : "Lock",
            onclick: () => send({ t: "lock", uid: focused.uid }),
          }),
          bagFocus?.uid && !focused.locked
            ? el("button", {
              type: "button",
              class: "ghost",
              text: `Sell ${sellPrice(focused)}`,
              onclick: () => { const uid = focused.uid; bagFocus = null; send({ t: "sell", uid }); },
            })
            : null,
        ),
      ),
    ]);
  } else {
    detail.classList.add("hidden");
    if (!shopOpen) gear.classList.remove("hidden");
  }
  const lower = previewSellLower(me);
  fill(gear, [
    el("div", { class: "sell-bar" },
      el("button", {
        type: "button",
        class: `ghost slim autosell-toggle${me.autoSellLower ? " on" : ""}`,
        text: me.autoSellLower ? "Auto-sell lower grade: On" : "Auto-sell lower grade: Off",
        onclick: () => send({ t: "autosell", on: !me.autoSellLower }),
      }),
      el("button", {
        type: "button",
        class: "ghost slim",
        text: lower.count ? `Sell lower grade · ${lower.count}` : "Sell lower grade",
        onclick: () => {
          const preview = previewSellLower(S.me || me);
          if (!preview.count) {
            toast("Nothing lower grade to sell.");
            return;
          }
          const noun = preview.count === 1 ? "item" : "items";
          if (!confirm(`Sell ${preview.count} lower-grade ${noun} for ${preview.gold} gold?`)) return;
          send({ t: "sell-lower" });
        },
      }),
    ),
    el("h3", { text: "Equipped" }),
    el("div", { class: "item-grid" },
      ...(S.catalog?.slots || []).map((slot) => {
        const item = me.equipment?.[slot];
        return itemTile(item, labels[slot] || slot, item ? () => { bagFocus = { slot }; renderBag(); } : undefined);
      }),
    ),
    el("h3", { text: `Pack ${me.inventory.length}/${S.catalog?.maxInv || 24}` }),
    me.inventory.length
      ? null
      : el("p", { class: "fine", text: "Nothing in the pack yet. Win a fight or visit the shop." }),
    packed.length
      ? el("div", { class: "item-grid" },
        ...packed.map((item) => itemTile(item, labels[item.slot] || item.slot, () => { bagFocus = { uid: item.uid }; renderBag(); })),
      )
      : null,
  ]);
  const zone = zoneOf(me.zoneId);
  fill(shop, [
    el("h3", { text: zone ? `${zone.name} shop` : "Shop" }),
    el("p", { class: "fine", text: "Gear sold here matches this grove. You can walk back later." }),
    ...(me.shop || []).map((item) => el("article", { class: "card" },
      el("div", { class: "card-top" }, el("b", { text: item.name }), el("span", { text: labels[item.slot] || item.slot })),
      el("div", { class: "fine", text: item.blurb }),
      el("button", {
        type: "button",
        class: "primary",
        "data-price": item.price,
        text: `Buy · ${fmt(item.price)}`,
        disabled: me.gold < item.price,
        onclick: () => send({ t: "buy", id: item.id }),
      }),
    )),
  ]);
  paintElementIcons(detail);
  paintElementIcons(gear);
  window.AcornUI?.onBagRender();
}

function ownHouse(me = S.me) {
  return me?.zoneId === "house" && (!me.houseOwner || me.houseOwner === me.id);
}

function houseDecor(me) {
  if (!S.houseEdit || !ownHouse(me)) return null;
  return {
    editing: true,
    layout: S.catalog?.house || null,
    pieceId: S.placeId || "",
    flip: !!S.placeFlip,
    ghost: S.placeGhost,
  };
}

function furnitureById() {
  return new Map((S.catalog?.furniture || []).map((item) => [item.id, item]));
}

function aimGhost(spec, x, y) {
  const layout = S.catalog?.house;
  if (!spec || !layout) return null;
  const spot = furnitureSpot(spec, x, y, S.me?.house?.placed || [], layout, {
    specFor: (id) => furnitureById().get(id),
  });
  return { x: spot.x, y: spot.y, ok: spot.ok, error: spot.error };
}

function selectFurniture(id) {
  const spec = furnitureById().get(id);
  const qty = S.me?.house?.bag?.[id] || 0;
  if (!spec || qty < 1) {
    const price = spec?.price;
    toast(spec ? `Buy ${spec.name} in the furniture shop for ${fmt(price)} gleams.` : "That piece isn't in the shop.");
    return;
  }
  S.placeId = id;
  const layout = S.catalog?.house;
  const zone = spec.place === "wall" ? layout?.wall : layout?.floor;
  const seed = aimGhost(spec, zone ? (zone.x0 + zone.x1) / 2 : 0, zone ? (zone.y0 + zone.y1) / 2 : 0);
  S.placeGhost = seed;
  syncPlaceBar();
  renderHouse();
}

function syncPlaceBar() {
  const bar = $("place-bar");
  if (!bar) return;
  const show = !!(S.houseEdit && S.placeId && ownHouse());
  bar.classList.toggle("hidden", !show);
  const name = furnitureById().get(S.placeId)?.name || "Piece";
  const label = $("place-label");
  if (label) {
    label.textContent = S.placeGhost?.ok ? `${name} fits here` : `${name} doesn't fit there`;
  }
  const ok = $("place-ok");
  if (ok) ok.disabled = !S.placeGhost?.ok;
}

function worldFromStage(event) {
  const rect = $("stage").getBoundingClientRect();
  return {
    x: ((event.clientX - rect.left) / rect.width) * (renderState.viewW || rect.width) + (renderState.camX || 0),
    y: ((event.clientY - rect.top) / rect.height) * (renderState.viewH || rect.height) + (renderState.camY || 0) - (renderState.drop || 0),
  };
}

function renderHouse() {
  const node = $("house-body");
  const me = S.me;
  if (!node || !me) return;
  const house = me.house || { guests: [], visits: [], bag: {}, placed: [] };
  const own = me.zoneId !== "house" || !me.houseOwner || me.houseOwner === me.id;
  const furniture = S.catalog?.furniture || [];
  const byId = new Map(furniture.map((item) => [item.id, item]));
  fill(node, [
    el("div", { class: "house-row" },
      el("button", { type: "button", class: "primary", text: "Enter my house", onclick: () => send({ t: "house", op: "enter" }) }),
      own && me.zoneId === "house"
        ? el("button", { type: "button", class: S.houseEdit ? "primary" : "ghost", text: S.houseEdit ? "Done editing" : "Edit room", onclick: () => {
          S.houseEdit = !S.houseEdit;
          if (!S.houseEdit) {
            S.placeId = null;
            S.placeGhost = null;
          }
          syncPlaceBar();
          renderHouse();
        } })
        : null,
    ),
    el("h3", { text: "Guests" }),
    el("form", { id: "guest-form", class: "friend-form" },
      el("input", { id: "guest-name", maxlength: "16", placeholder: "Character name", autocomplete: "off" }),
      el("button", { type: "submit", text: "Add" }),
    ),
    ...(house.guests || []).map((guest) => el("article", { class: "card" },
      el("div", { class: "card-top" },
        el("b", { text: guest.name }),
        el("button", { type: "button", class: "ghost slim", text: "Remove", onclick: () => send({ t: "house", op: "guest-remove", name: guest.name }) }),
      ),
    )),
    (house.guests || []).length ? null : el("p", { class: "fine", text: "No guests yet. Only you can come in." }),
    el("h3", { text: "Friends' houses" }),
    ...(house.visits || []).map((visit) => el("article", { class: "card" },
      el("div", { class: "card-top" },
        el("b", { text: `${visit.name}'s House` }),
        el("button", { type: "button", class: "primary slim", text: "Visit", onclick: () => send({ t: "house", op: "visit", name: visit.name }) }),
      ),
    )),
    (house.visits || []).length ? null : el("p", { class: "fine", text: "Houses that have added you show up here." }),
    el("h3", { text: "Furniture shop" }),
    ...furniture.map((item) => el("article", { class: "card", "data-furniture-id": item.id },
      el("div", { class: "card-top" },
        el("b", { text: item.name }),
        el("span", { text: item.place === "wall" ? "Wall" : "Floor" }),
      ),
      el("div", { class: "fine", text: `${item.w}×${item.h} · ${house.bag?.[item.id] || 0} owned` }),
      el("button", {
        type: "button",
        class: "primary slim",
        text: `Buy · ${fmt(item.price)}`,
        disabled: me.gold < item.price,
        onclick: () => send({ t: "house", op: "buy", id: item.id }),
      }),
    )),
    ...furniturePicker(house, byId),
    S.houseEdit ? el("h3", { text: "In the room" }) : null,
    ...(S.houseEdit ? (house.placed || []).map((piece) => el("article", { class: "card" },
      el("b", { text: byId.get(piece.id)?.name || piece.id }),
      el("div", { class: "house-row" },
        el("button", { type: "button", class: "ghost slim", text: "Flip", onclick: () => send({ t: "house", op: "move", pieceId: piece.pieceId, x: piece.x, y: piece.y, flip: !piece.flip }) }),
        el("button", { type: "button", class: "ghost slim", text: "Nudge", onclick: () => send({ t: "house", op: "move", pieceId: piece.pieceId, x: piece.x + 8, y: piece.y, flip: !!piece.flip }) }),
        el("button", { type: "button", class: "ghost slim", text: "Pick up", onclick: () => send({ t: "house", op: "pickup", pieceId: piece.pieceId }) }),
      ),
    )) : []),
  ]);
  syncPlaceBar();
  $("guest-form")?.addEventListener("submit", (event) => {
    event.preventDefault();
    const name = $("guest-name")?.value || "";
    if (!name.trim()) return;
    send({ t: "house", op: "guest-add", name });
    $("guest-name").value = "";
  });
}

function furniturePicker(house, byId) {
  if (!S.houseEdit) return [];
  const rows = [...byId.values()].map((item) => ({ item, qty: house.bag?.[item.id] || 0 }));
  rows.sort((a, b) => {
    const owned = (row) => (row.qty > 0 ? 0 : 1);
    if (owned(a) !== owned(b)) return owned(a) - owned(b);
    if (b.qty !== a.qty) return b.qty - a.qty;
    return a.item.name.localeCompare(b.item.name);
  });
  const shown = S.furnOwnedOnly ? rows.filter((row) => row.qty > 0) : rows;
  const empty = !shown.length
    ? el("p", { class: "fine", text: "Nothing to place yet. Buy a piece in the furniture shop, then pick it from this list." })
    : null;
  return [
    el("h3", { text: "Place furniture" }),
    el("label", { class: "furn-toggle" },
      el("input", {
        type: "checkbox",
        checked: S.furnOwnedOnly ? "checked" : null,
        onchange: (event) => {
          S.furnOwnedOnly = event.target.checked;
          localStorage.setItem("acornFurnOwned", S.furnOwnedOnly ? "owned" : "all");
          renderHouse();
        },
      }),
      "Owned only",
    ),
    empty,
    ...shown.map(({ item, qty }) => el("button", {
      type: "button",
      class: `furn-pick${qty < 1 ? " locked" : ""}${S.placeId === item.id ? " on" : ""}`,
      onclick: () => selectFurniture(item.id),
    },
      el("span", { class: "furn-name", text: item.name }),
      el("span", { class: "furn-meta", text: item.place === "wall" ? "Wall" : "Floor" }),
      el("span", { class: qty > 0 ? "furn-badge" : "furn-badge empty", text: qty > 0 ? `x${qty}` : "0" }),
    )),
    S.placeId
      ? el("p", { class: "fine", text: "Drag on the floor or wall. Green fits, red does not. Place confirms it." })
      : el("p", { class: "fine", text: "The floor and wall light up while you edit. Pick a piece you own." }),
  ];
}

function renderStorage() {
  const node = $("storage-body");
  const me = S.me;
  if (!node || !me) return;
  const storage = me.house?.storage;
  if (!storage) {
    fill(node, [el("p", { text: "Only the owner can open this chest." })]);
    return;
  }
  fill(node, [
    el("p", { class: "fine", text: `${storage.length} / 48 stacks. Matching items pile up.` }),
    el("div", { class: "storage-grid" },
      el("div", { class: "storage-col" },
        el("h3", { text: "Bag" }),
        ...me.inventory.map((item) => el("button", {
          type: "button",
          text: `Store ${item.name}`,
          onclick: () => send({ t: "house", op: "deposit", uid: item.uid }),
        })),
      ),
      el("div", { class: "storage-col" },
        el("h3", { text: "Chest" }),
        ...storage.map((stack, index) => el("button", {
          type: "button",
          text: `Take ${stack.name} ×${stack.qty || 1}`,
          onclick: () => send({ t: "house", op: "withdraw", index, qty: 1 }),
        })),
      ),
    ),
  ]);
}

function renderWorld() {
  const me = S.me;
  if (!me || !S.catalog) return;
  const backId = me.returnZone && me.returnZone !== "guild" ? me.returnZone : "clover";
  const backName = zoneOf(backId)?.name || "Clover Crossing";
  const cardFor = (zone, featured) => {
    const here = zone.id === me.zoneId;
    const hall = zone.id === "guild";
    const locked = !hall && gateLevel(me) < zone.minLevel;
    const leave = hall && here;
    const label = leave ? `Leave · ${backName}` : here ? "You are here" : locked ? `Locked · Lv ${zone.minLevel}` : hall ? "Enter" : "Travel";
    return el("article", { class: `card zone-card${here ? " here" : ""}${featured ? " hall" : ""}` },
      el("div", { class: "card-top" },
        el("b", {},
          featured ? el("span", { class: "hall-mark", "aria-hidden": "true" }) : null,
          el("span", { text: zone.name }),
        ),
        el("span", { text: hall ? "Safe" : mood(zone) }),
      ),
      el("div", { text: zone.blurb }),
      el("div", { class: "fine", text: hall ? "No fighting · one tap from the menu" : `Lv ${zone.minLevel}+ · ${zone.monster}` }),
      el("button", {
        type: "button",
        class: "primary slim",
        text: label,
        disabled: (here && !leave) || locked,
        onclick: () => send({ t: "zone", id: leave ? backId : zone.id }),
      }),
    );
  };
  const hall = S.catalog.zones.find((zone) => zone.id === "guild");
  const groves = S.catalog.zones.filter((zone) => zone.id !== "guild");
  const visits = me.house?.visits || [];
  fill($("zone-list"), [
    el("h3", { text: "My House" }),
    el("button", { type: "button", class: "primary", text: me.zoneId === "house" && me.houseOwner === me.id ? "You are home" : "Enter my house", onclick: () => send({ t: "house", op: "enter" }) }),
    el("h3", { text: "Friends' houses" }),
    ...visits.map((visit) => el("button", {
      type: "button",
      class: "ghost",
      text: `Visit ${visit.name}'s House`,
      onclick: () => send({ t: "house", op: "visit", name: visit.name }),
    })),
    visits.length ? null : el("p", { class: "fine", text: "No one has added you as a guest." }),
    hall ? cardFor(hall, true) : null,
    ...groves.map((zone) => cardFor(zone, false)),
  ]);
}

function friendLabel(row) {
  return row?.playerNumber ? `${row.name} · #${row.playerNumber}` : (row?.name || "Hero");
}

function renderFriends() {
  const root = $("friend-list");
  if (!root || !$("panel-friends")?.classList.contains("active")) return;
  const social = S.me?.social || { incoming: [], outgoing: [], friends: [] };
  const incoming = social.incoming || [];
  const outgoing = social.outgoing || [];
  const friends = social.friends || [];
  const blocks = [
    el("h3", { text: "Incoming" }),
    ...incoming.map((ask) => el("article", { class: "card friend-card" },
      el("div", { class: "card-top" },
        el("b", { text: friendLabel(ask) }),
        el("span", { text: "Request" }),
      ),
      el("div", { class: "row-actions" },
        el("button", { type: "button", class: "primary slim", text: "Accept", onclick: () => send({ t: "friend-answer", name: ask.name, accept: true }) }),
        el("button", { type: "button", class: "ghost slim", text: "Decline", onclick: () => send({ t: "friend-answer", name: ask.name, accept: false }) }),
      ),
    )),
    incoming.length ? null : el("p", { class: "fine", text: "No requests waiting." }),
    el("h3", { text: "Outgoing" }),
    ...outgoing.map((ask) => el("article", { class: "card friend-card" },
      el("div", { class: "card-top" },
        el("b", { text: friendLabel(ask) }),
        el("span", { text: "Waiting" }),
      ),
      el("div", { class: "row-actions" },
        el("button", { type: "button", class: "ghost slim", text: "Cancel", onclick: () => send({ t: "friend-cancel", name: ask.name }) }),
      ),
    )),
    outgoing.length ? null : el("p", { class: "fine", text: "No requests sent." }),
    el("h3", { text: "Friends" }),
    ...friends.map((friend) => {
      const confirming = S.confirmFriend === friend.nameKey;
      return el("article", { class: "card friend-card" },
        el("div", { class: "card-top" },
          el("b", { text: friendLabel(friend) }),
          el("span", { text: friend.online ? "Online" : "Offline" }),
        ),
        el("div", { text: `Lv ${friend.level}` }),
        el("div", { class: "fine", text: friend.online ? (friend.zoneName || "Online") : "Offline" }),
        el("div", { class: "row-actions" },
          friend.online
            ? el("button", { type: "button", class: "primary slim", text: "Teleport", onclick: () => send({ t: "friend-warp", name: friend.name }) })
            : null,
          el("button", {
            type: "button",
            class: "ghost slim",
            text: confirming ? "Confirm remove" : "Remove",
            onclick: () => {
              if (!confirming) {
                S.confirmFriend = friend.nameKey;
                renderFriends();
                return;
              }
              S.confirmFriend = "";
              send({ t: "friend-remove", name: friend.name });
            },
          }),
        ),
      );
    }),
    friends.length ? null : el("p", { class: "fine", text: "No friends yet. Add a hero by name or player number." }),
  ];
  fill(root, blocks);
}

function renderBoard(board) {
  if (!board) return;
  const list = $("board-list");
  const rows = board.top || [];
  fill(list, rows.length
    ? rows.map((row) => el("li", { class: row.name === S.me?.name ? "me" : "" },
      el("span", { class: "rank", text: String(row.rank) }),
      el("span", { class: `pip${row.online ? " on" : ""}` }),
      el("span", { class: "board-name", text: row.name }),
      el("span", { class: "board-job", text: classOf(row.classId)?.name || "" }),
      el("b", { text: row.classLevel ? `Lv ${row.level} · ${classOf(row.classId)?.name || ""} ${row.classLevel}` : `Lv ${row.level}` }),
    ))
    : [el("li", { class: "fine", text: "No ranked heroes yet." })]);
  $("board-you").textContent = board.you ? `You are #${board.you.rank}` : "";
}

function paintPeek(msg) {
  const peek = $("chat-peek-text");
  if (!msg) {
    peek.textContent = "Say hello to the grove";
    return;
  }
  peek.replaceChildren(
    el("b", { text: msg.from, style: `color:${classOf(msg.classId)?.color || "#ffd98a"}` }),
    document.createTextNode(` ${msg.text}`),
  );
}

function addChat(msg, historical) {
  const log = $("chat-log");
  const row = el("div", { class: "chat-line" },
    el("b", { text: msg.from, style: `color:${classOf(msg.classId)?.color || "#ffd98a"}` }),
    el("span", { text: ` ${msg.text}` }),
  );
  log.append(row);
  while (log.children.length > 40) log.firstChild.remove();
  paintPeek(msg);
  const townOpen = $("panel-social").classList.contains("active") && !$("sheet").classList.contains("hidden") && !$("sub-chat").classList.contains("hidden");
  if (!historical) {
    window.AcornUI?.animateChatLine(row, { mine: msg.from === S.me?.name });
    if (!townOpen) window.AcornUI?.pulseChatPeek();
  }
  if (!historical && !townOpen) {
    S.unread += 1;
    updateDots();
  }
  log.scrollTop = log.scrollHeight;
}

function renderChatHistory(rows) {
  $("chat-log").replaceChildren();
  for (const row of rows || []) addChat(row, true);
}

function showAway(off) {
  const bits = [
    el("p", { class: "away-time", text: formatAway(off.ms) }),
    el("p", { text: `+${fmt(off.xp)} XP` }),
    el("p", { text: `+${fmt(off.gold)} gleams` }),
    el("p", { text: `${fmt(off.kills)} foes` }),
  ];
  if (off.levels > 0) bits.push(el("p", { text: `Level ${off.startLevel} → ${off.endLevel}` }));
  const found = (off.items || []).slice(0, 6);
  const total = off.itemCount || (off.items || []).length;
  if (found.length) {
    const extra = total - found.length;
    bits.push(el("p", { class: "fine", text: `Found ${found.map((item) => item.name).join(", ")}${extra > 0 ? ` and ${extra} more` : ""}` }));
  }
  if (off.capped) bits.push(el("p", { class: "fine", text: "Only the last 12 hours are counted." }));
  fill($("away-body"), bits);
  $("modal").classList.remove("hidden");
}

function formatAway(ms) {
  const mins = Math.max(1, Math.round(ms / 60000));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h <= 0) return `${m} min`;
  return `${h}h ${m}m`;
}

const CLASS_SHOW = {
  warrior: { cls: "Warrior", weapon: { id: "training-blade", tier: "starter", element: "none" } },
  mage: { cls: "Mage", weapon: { id: "petal-wand", tier: "starter", element: "none" } },
  archer: { cls: "Archer", weapon: { id: "twig-bow", tier: "starter", element: "none" } },
  thief: { cls: "Thief", weapon: { id: "pocket-pin", tier: "starter", element: "none" } },
};
const CLASS_SHOW_LOOK = {
  warrior: { body: "male", skin: "#f5c9a0", hair: "#c0392b", hairStyle: "spiky", eyes: "#c0392b", eyeStyle: "fierce", outfit: "tunic", outfitColor: "#c0392b" },
  mage: { body: "female", skin: "#ffe0c4", hair: "#f2e6c9", hairStyle: "long", eyes: "#4a7bd0", eyeStyle: "gentle", outfit: "robe", outfitColor: "#7b4bb3" },
  archer: { body: "male", skin: "#f5c9a0", hair: "#3aa57a", hairStyle: "spiky", eyes: "#3aa57a", eyeStyle: "sharp", outfit: "vest", outfitColor: "#27ae60" },
  thief: { body: "male", skin: "#e0a878", hair: "#1a1418", hairStyle: "spiky", eyes: "#c0392b", eyeStyle: "fierce", outfit: "cloak", outfitColor: "#c0392b" },
};

function startLoginHero() {
  const canvas = $("login-hero");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cssW = 84;
  const cssH = 112;
  canvas.style.width = `${cssW}px`;
  canvas.style.height = `${cssH}px`;
  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);
  const look = CLASS_SHOW_LOOK.warrior;
  const pose = { cls: "Warrior", weapon: { id: "god-scythe", tier: "god", element: "none" }, poseName: "idle" };
  let raf = 0;
  const loop = (ts) => {
    raf = 0;
    const screen = $("screen-login");
    if (!screen || screen.classList.contains("hidden")) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);
    drawChibiLook(ctx, cssW * 0.5, cssH - 6, look, cssH / 78, ts / 1000, pose);
    raf = requestAnimationFrame(loop);
  };
  const kick = () => {
    const screen = $("screen-login");
    if (screen && !screen.classList.contains("hidden") && !raf) raf = requestAnimationFrame(loop);
  };
  if (typeof MutationObserver === "function") {
    const screen = $("screen-login");
    if (screen) new MutationObserver(kick).observe(screen, { attributes: true, attributeFilter: ["class"] });
  }
  kick();
}

function classShowcase(classId) {
  return CLASS_SHOW[classId] || null;
}

function paintClassCanvas(canvas, classId, ts) {
  const spec = classShowcase(classId);
  const look = CLASS_SHOW_LOOK[classId];
  if (!canvas || !spec || !look) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cssW = canvas.clientWidth || 140;
  const cssH = canvas.clientHeight || 108;
  if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
  }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);
  drawChibiLook(ctx, cssW * 0.5, cssH - 8, look, Math.min(cssW, cssH) / 78, (ts || 0) / 1000, spec);
}

let jobPreviewFrame = 0;
function paintJobPreviews(ts) {
  if ($("screen-job").classList.contains("hidden")) return;
  jobPreviewFrame = requestAnimationFrame(paintJobPreviews);
  for (const canvas of document.querySelectorAll("#job-grid canvas.job-hero")) paintClassCanvas(canvas, canvas.dataset.class, ts);
}

function fillJobs() {
  fill($("job-grid"), (S.catalog?.classes || []).map((job) => el("button", {
    type: "button",
    class: "job",
    onclick: () => {
      for (const button of $("job-grid").querySelectorAll("button")) button.disabled = true;
      send({ t: "class", id: job.id });
    },
  },
    el("canvas", { class: "job-hero", "data-class": job.id, width: "160", height: "120" }),
    el("i", { class: "swatch", style: `background:${job.color}` }),
    el("b", { text: job.name }),
    el("span", { text: job.title }),
    el("small", { text: job.blurb }),
  )));
  cancelAnimationFrame(jobPreviewFrame);
  jobPreviewFrame = requestAnimationFrame(paintJobPreviews);
}

function signOut() {
  localStorage.removeItem(TOKEN_KEY);
  pending = null;
  send({ t: "logout" });
  S.me = null;
  show("login");
  loginBtn.disabled = false;
}

function classRowText(path) {
  return path.maxed ? `Lv ${path.level} · MAX` : `Lv ${path.level} · ${fmt(path.xp)} / ${fmt(path.xpNext)} XP`;
}

function classRowPct(path) {
  return path.maxed ? 100 : path.xpNext ? Math.max(0, Math.min(100, (path.xp / path.xpNext) * 100)) : 0;
}

// The hud refreshes on every server tick (~10 per second). Rebuilding the buttons each time
// swapped them out from under a finger mid-tap, so the click never landed and "Switch" did
// nothing. Only rebuild when the set of rows or which one is active changes; otherwise just
// update the numbers in place and leave the buttons alone.
function renderClassPanel() {
  const panel = $("class-panel");
  const list = $("class-list");
  if (!panel || !list || panel.classList.contains("hidden")) return;
  const rows = S.me?.paths || [];
  const shape = rows.map((path) => `${path.id}:${path.active ? 1 : 0}`).join("|");
  if (list.dataset.shape === shape && list.children.length === rows.length) {
    rows.forEach((path, index) => {
      const row = list.children[index];
      const label = row.querySelector("[data-class-xp-text]");
      const bar = row.querySelector(".class-xp > span");
      if (label) label.textContent = classRowText(path);
      if (bar) bar.style.width = `${classRowPct(path)}%`;
    });
    return;
  }
  list.dataset.shape = shape;
  fill(list, rows.map((path) => {
    return el("div", { class: `class-row${path.active ? " on" : ""}` },
      el("div", {},
        el("b", { text: path.name }),
        el("div", { class: "fine", "data-class-xp-text": "1", text: classRowText(path) }),
        el("div", { class: "class-xp" }, el("span", { style: `width:${classRowPct(path)}%` })),
      ),
      path.active
        ? el("button", { type: "button", class: "ghost", disabled: true, text: "Active" })
        : el("button", { type: "button", class: "primary", text: "Switch", onclick: () => send({ t: "classchange", id: path.id }) }),
    );
  }));
}

function openClassPanel() {
  const panel = $("class-panel");
  if (!panel) return;
  const sheet = $("sheet");
  if (sheet && !sheet.classList.contains("hidden")) closeSheet();
  panel.classList.remove("hidden");
  renderClassPanel();
}

function closeClassPanel() {
  $("class-panel")?.classList.add("hidden");
}

// Stylist: a counter beside the Class Master where the hero changes its look (free).
const stylistUi = { look: null, tab: null, bodyId: null, frame: 0, open: false, saving: false };

function stylistOpen() {
  return !!$("stylist-panel") && !$("stylist-panel").classList.contains("hidden");
}

function stylistKeys() {
  return lookKeys();
}

function renderStylistUi() {
  const keys = stylistKeys();
  if (!keys.includes(stylistUi.tab)) stylistUi.tab = keys[0];
  stylistUi.look = sanitizeLook(stylistUi.look);
  fill($("stylist-tabs"), keys.map((key) => el("button", {
    type: "button",
    class: key === stylistUi.tab ? "on" : "",
    "data-stylist-key": key,
    text: lookLabel(key),
  })));
  const options = lookChoices(stylistUi.tab, stylistUi.look);
  const picked = (FRAME_COLORS.includes(stylistUi.tab) ? channelColor(stylistUi.look, stylistUi.tab) : stylistUi.look[stylistUi.tab] || "").toLowerCase();
  const swatches = options.map((value) => {
    const swatch = typeof value === "string" && value.startsWith("#");
    return el("button", {
      type: "button",
      class: picked === String(value).toLowerCase() ? "look-opt on" : "look-opt",
      "data-stylist-value": value,
      style: swatch ? "background:" + value : "",
      "aria-label": String(value),
      text: swatch ? "" : String(value),
    });
  });
  if (CUSTOM_COLOR.has(stylistUi.tab)) {
    const current = channelColor(stylistUi.look, stylistUi.tab);
    const custom = !options.map((value) => String(value).toLowerCase()).includes(current);
    const picker = el("input", { type: "color", value: /^#[0-9a-fA-F]{6}$/.test(current) ? current : "#000000" });
    picker.addEventListener("input", (event) => {
      const patch = { [stylistUi.tab]: event.target.value };
      if (stylistUi.tab === "outfitPrimary") patch.outfitColor = event.target.value;
      if (stylistUi.tab === "skin") patch.skin = nearestHex(LOOK_OPTIONS.skin, event.target.value);
      stylistUi.look = sanitizeLook({ ...stylistUi.look, ...patch });
    });
    picker.addEventListener("change", () => renderStylistUi());
    swatches.push(el("label", {
      class: custom ? "look-opt custom on" : "look-opt custom",
      style: custom ? "background:" + current : "",
      text: "Custom",
    }, picker));
  }
  const opts = $("stylist-opts");
  opts.classList.toggle("three", options.length === 5);
  fill(opts, swatches);
  const bodyPick = $("stylist-body-pick");
  if (bodyPick) {
    // Permanent body choice: only offered once body layers are switched on.
    bodyPick.classList.toggle("hidden", !BODY_LAYERS);
    if (BODY_LAYERS) {
      fill(bodyPick, BODY_IDS.map((id) => el("button", {
        type: "button",
        class: stylistUi.bodyId === id ? "on" : "",
        "data-stylist-body": id,
        text: id,
      })));
    }
  }
}

function startStylistLoop() {
  const canvas = $("stylist-stage");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  cancelAnimationFrame(stylistUi.frame);
  const loop = (ts) => {
    if (!stylistOpen()) { stylistUi.open = false; return; }
    stylistUi.frame = requestAnimationFrame(loop);
    // Same preview size and drawing as the creation look screen (220x240, scale 1.55).
    const cssW = 220;
    const cssH = 240;
    canvas.style.width = cssW + "px";
    canvas.style.height = cssH + "px";
    if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);
    ctx.fillStyle = "#31445c";
    ctx.beginPath();
    ctx.ellipse(110, 208, 64, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    const shown = classShowcase(S.me?.classId) || { cls: "Warrior", weapon: { id: "training-blade", tier: "starter" } };
    const weapon = S.me?.weapon?.id && S.me?.weapon?.tier ? { id: S.me.weapon.id, tier: S.me.weapon.tier } : shown.weapon;
    drawChibiLook(ctx, 110, 214, stylistUi.look, 1.55, ts / 1000, {
      ...shown, weapon, worn: S.me?.worn || { hat: false, top: false, shoes: false }, poseName: "idle", ground: true,
    });
  };
  stylistUi.frame = requestAnimationFrame(loop);
}

function openStylistPanel() {
  const panel = $("stylist-panel");
  if (!panel || !S.me?.classId) return;
  const sheet = $("sheet");
  if (sheet && !sheet.classList.contains("hidden")) closeSheet();
  closeClassPanel();
  stylistUi.look = sanitizeLook(S.me.look || DEFAULT_LOOK);
  stylistUi.tab = stylistKeys()[0] || null;
  stylistUi.bodyId = S.me.bodyId || S.me.classId;
  stylistUi.saving = false;
  panel.classList.remove("hidden");
  stylistUi.open = true;
  renderStylistUi();
  startStylistLoop();
  preloadFrames(S.me.classId).then(() => { if (stylistOpen()) renderStylistUi(); });
}

function closeStylistPanel() {
  $("stylist-panel")?.classList.add("hidden");
  stylistUi.open = false;
  stylistUi.saving = false;
  cancelAnimationFrame(stylistUi.frame);
}

function saveStylistLook() {
  if (!stylistOpen()) return;
  stylistUi.saving = true;
  const msg = { t: "look", look: sanitizeLook(stylistUi.look) };
  if (BODY_LAYERS && stylistUi.bodyId) msg.bodyId = stylistUi.bodyId;
  send(msg);
}

function placeNpc() {
  const button = $("btn-npc");
  const spot = renderState.npc;
  if (!button) return;
  if (!spot || !$("class-panel")?.classList.contains("hidden") || stylistOpen()) {
    button.classList.add("hidden");
    return;
  }
  button.classList.remove("hidden");
  button.textContent = spot.name || "Class Master";
  const stageW = $("stage")?.clientWidth || window.innerWidth;
  const half = Math.max(120, button.offsetWidth || 120) / 2;
  // spot.x is the button's left edge for a 120px button centred on the counter; keep it on screen.
  const left = Math.max(8 + half, Math.min(stageW - 8 - half, spot.x + 60));
  button.style.left = (left - half) + "px";
  button.style.top = spot.y + "px";
}

function placePortal() {
  const button = $("btn-portal");
  const spot = renderState.portal;
  if (!button) return;
  if (!spot) {
    button.classList.add("hidden");
    return;
  }
  let to = spot.to;
  let label = spot.label;
  if (S.me?.zoneId === "guild" || S.me?.zoneId === "house") {
    const back = S.me.returnZone && S.me.returnZone !== "guild" && S.me.returnZone !== "house" ? S.me.returnZone : "clover";
    to = back;
    label = zoneOf(back)?.name || "Way out";
  }
  button.classList.remove("hidden");
  button.textContent = label;
  button.dataset.to = to;
  button.style.left = `${Math.max(8, spot.x)}px`;
  button.style.top = `${spot.y}px`;
}

function placeChest() {
  const button = $("btn-chest");
  const spot = renderState.chest;
  if (!button) return;
  if (!spot?.own) {
    button.classList.add("hidden");
    return;
  }
  button.classList.remove("hidden");
  button.style.left = `${Math.max(8, spot.x)}px`;
  button.style.top = `${spot.y}px`;
}

function syncDev(player) {
  const button = $("menu-dev");
  if (!button) return;
  const dev = player?.dev === true;
  button.classList.toggle("hidden", !dev);
  const reset = $("resetpw-block");
  if (reset) {
    const allowed = dev && player?.playerNumber === 1001;
    reset.classList.toggle("hidden", !allowed);
    if (!allowed) $("resetpw-result")?.replaceChildren();
  }
  if (!dev && $("panel-dev")?.classList.contains("active")) closeSheet();
}

function banLine(ban) {
  const when = ban.until ? `until ${new Date(ban.until).toLocaleString()}` : "permanent";
  const why = ban.reason ? ` · ${ban.reason}` : "";
  const number = ban.playerNumber ? ` #${ban.playerNumber}` : "";
  return `${ban.name}${number} · ${when}${why}`;
}

function copyText(text, label) {
  const done = () => toast(label);
  const fallback = () => {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.left = "-9999px";
    document.body.append(area);
    area.select();
    try { document.execCommand("copy"); } catch { /* the password stays on screen */ }
    area.remove();
    done();
  };
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(text).then(done).catch(fallback);
    return;
  }
  fallback();
}

function copyPlayerNumber(number) {
  copyText(`#${number}`, `Copied #${number}`);
}

function showResetPassword(info) {
  const root = $("resetpw-result");
  if (!root || !info?.tempPassword) return;
  fill(root, [
    el("article", { class: "card lookup-card" },
      el("b", { text: `${info.name} · #${info.playerNumber}` }),
      el("div", { class: "fine", text: "New password — shown once" }),
      el("div", { class: "resetpw-secret", text: info.tempPassword }),
      el("button", {
        type: "button",
        class: "primary slim",
        text: "Copy",
        onclick: () => copyText(info.tempPassword, "Copied the new password"),
      }),
    ),
  ]);
}

function renderDev() {
  const card = $("lookup-card");
  const lookup = S.lookup;
  if (card) {
    fill(card, lookup
      ? [el("article", { class: "card lookup-card" },
        el("b", { text: `${lookup.name} · #${lookup.playerNumber}` }),
        el("div", { text: `Level ${lookup.level}` }),
        el("div", { class: "fine", text: lookup.banned ? (lookup.banText || "Banned") : "Not banned" }),
      )]
      : [el("p", { class: "fine", text: "Look up a name or a player number." })]);
  }
  const spawnTitle = $("spawn-title");
  if (spawnTitle) spawnTitle.textContent = lookup ? `Spawn into #${lookup.playerNumber}` : "Spawn into your bag";
  const list = $("ban-list");
  if (!list) return;
  const bans = S.bans || [];
  fill(list, bans.length
    ? bans.map((ban) => el("article", { class: "card" },
      el("div", { text: banLine(ban) }),
      el("button", {
        type: "button",
        class: "ghost slim",
        text: "Unban",
        onclick: () => send(ban.playerNumber ? { t: "dev-unban", number: ban.playerNumber } : { t: "dev-unban", name: ban.name }),
      }),
    ))
    : [el("p", { class: "fine", text: "No current bans." })]);
  renderSpawnList();
}

function setSpawnFilter(key, value) {
  S.spawnFilters[key] = value;
  renderDev();
}

function toggleGodWeapons() {
  const filters = S.spawnFilters;
  const on = filters.grade === "god" && filters.slot === "weapon";
  if (on) {
    filters.grade = "all";
    filters.slot = "all";
  } else {
    filters.classId = "all";
    filters.grade = "god";
    filters.slot = "weapon";
    const search = $("spawn-search");
    if (search) search.value = "";
  }
  renderDev();
}

function renderSpawnList() {
  const filters = $("spawn-filters");
  const picks = $("spawn-picks");
  if (!filters || !picks) return;
  const chosen = S.spawnFilters;
  const labels = S.catalog?.slotLabels || {};
  const godOn = chosen.grade === "god" && chosen.slot === "weapon";
  const chip = (id, text, on, pick) => el("button", {
    type: "button",
    class: on ? "on" : "",
    text,
    onclick: () => pick(id),
  });
  fill(filters, [
    el("button", {
      type: "button",
      class: `spawn-god${godOn ? " on" : ""}`,
      text: "God weapons",
      onclick: toggleGodWeapons,
    }),
    el("div", { class: "spawn-filter" },
      el("span", { class: "spawn-filter-label", text: "Class" }),
      el("div", { class: "spawn-chiprow" },
        chip("all", "All", chosen.classId === "all", (id) => setSpawnFilter("classId", id)),
        ...["warrior", "mage", "archer", "thief"].map((id) => chip(id, classLabel(id), chosen.classId === id, (next) => setSpawnFilter("classId", next))),
        chip("none", "Any", chosen.classId === "none", (id) => setSpawnFilter("classId", id)),
      ),
    ),
    el("div", { class: "spawn-filter" },
      el("span", { class: "spawn-filter-label", text: "Grade" }),
      el("div", { class: "spawn-chiprow" },
        chip("all", "All", chosen.grade === "all", (id) => setSpawnFilter("grade", id)),
        ...["starter", "mid", "rare", "epic", "god", "common", "fine"].map((id) => chip(
          id,
          id[0].toUpperCase() + id.slice(1),
          chosen.grade === id,
          (next) => setSpawnFilter("grade", next),
        )),
      ),
    ),
    el("div", { class: "spawn-filter" },
      el("span", { class: "spawn-filter-label", text: "Slot" }),
      el("div", { class: "spawn-chiprow" },
        chip("all", "All", chosen.slot === "all", (id) => setSpawnFilter("slot", id)),
        ...Object.entries(labels).map(([id, text]) => chip(id, text, chosen.slot === id, (next) => setSpawnFilter("slot", next))),
      ),
    ),
  ]);
  const rows = filterDevRows(devRows(S.catalog?.items || []), {
    query: $("spawn-search")?.value || "",
    classId: chosen.classId,
    grade: chosen.grade,
    slot: chosen.slot,
  });
  fill(picks, rows.length ? rows.map((row) => {
    const selected = S.spawnId === row.id && S.spawnGrade === row.grade;
    return el("button", {
      type: "button",
      class: selected ? "on" : "",
      onclick: () => {
        S.spawnId = row.id;
        S.spawnGrade = row.grade;
        const tier = $("spawn-tier");
        if (tier && row.slot === "weapon") tier.value = row.grade;
        renderDev();
      },
    },
    el("span", { class: "spawn-name", text: row.name }),
    el("span", { class: "spawn-meta" },
      el("span", { class: "spawn-class", text: classLabel(row.classId) }),
      el("span", { class: `tier-label tier-${row.grade}`, text: row.grade }),
    ));
  }) : [el("p", { class: "fine", text: "No items match." })]);
}

function applyFull(player) {
  S.me = player;
  if (S.placeId && !(player.house?.bag?.[S.placeId] > 0)) {
    S.placeId = null;
    S.placeGhost = null;
  }
  syncPlaceBar();
  warmBackdrop(player?.zoneId);
  syncDev(player);
  if (player?.zoneId) S.map = takeMap(player.zoneId);
  if ($("panel-house")?.classList.contains("active")) renderHouse();
  if ($("panel-storage")?.classList.contains("active")) renderStorage();
  S.weaponRarity = player.equipment?.weapon?.rarity || null;
  S.me.weapon = clientWeapon(player.equipment?.weapon);
  updateHud();
  renderHero();
  renderSkills();
  renderBag();
  renderWorld();
  renderFriends();
}

function applyTick(msg) {
  if (!S.me) return;
  const self = msg.self;
  S.me.hp = self.hp;
  S.me.maxHp = self.maxHp;
  S.me.gold = self.gold;
  S.me.xp = self.xp;
  S.me.xpNext = self.xpNext;
  S.me.level = self.level;
  if (self.classLevel != null) S.me.classLevel = self.classLevel;
  if (self.className) S.me.className = self.className;
  S.me.maxed = !!self.maxed;
  if (self.classId) S.me.classId = self.classId;
  if (Array.isArray(S.me.paths) && self.classId) {
    const row = S.me.paths.find((path) => path.id === self.classId);
    if (row) {
      row.level = self.classLevel ?? row.level;
      row.xp = self.xp;
      row.xpNext = self.xpNext;
      row.maxed = !!self.maxed;
    }
  }
  S.me.zoneId = self.zoneId;
  if (self.houseOwner) S.me.houseOwner = self.houseOwner;
  else if (self.zoneId !== "house") S.me.houseOwner = null;
  warmBackdrop(self.zoneId);
  S.monster = self.monster;
  S.weaponRarity = self.weaponRarity;
  if ("weapon" in self) S.me.weapon = self.weapon;
  S.skill = self.skill;
  if (self.loadout) S.me.loadout = self.loadout;
  S.others = msg.others || [];
  S.mobs = msg.mobs || [];
  if (self.zoneId) S.map = takeMap(self.zoneId);
  S.here = msg.here || 1;
  if (msg.social) {
    S.me.social = msg.social;
    renderFriends();
    updateDots();
  }
  S.online = msg.online || 1;
  S.auto = self.auto !== false;
  reconcile(self);
  notePose(self.name, self.pose);
  for (const hero of S.others) notePose(hero.name, hero.pose);
  if (self.monster && !S.hadMonster) S.popAt = performance.now();
  S.hadMonster = !!self.monster;
  let spread = 0;
  for (const event of msg.events || []) {
    if (event.type === "hit" && event.who === "foe") event.spread = spread++;
  }
  if (spread >= 2) $("stage-wrap").dataset.aoe = String(spread);
  for (const event of msg.events || []) pushEvent(event);
  updateHud();
  updatePresence();
}

function onWelcome(msg) {
  $("toasts").replaceChildren();
  localStorage.setItem(TOKEN_KEY, msg.token);
  S.catalog = msg.catalog;
  window.AcornFurnFX?.configure({ catalog: () => S.catalog?.furniture || [] });
  S.me = msg.player;
  loginBtn.disabled = false;
  loginStatus.textContent = "";
  fillJobs();
  renderChatHistory(msg.chat || []);
  renderBoard(msg.board);
  if (!msg.player.classId) {
    show("job");
    return;
  }
  show("game");
  warmBackdrop(msg.player.zoneId);
  S.auto = msg.player.autoHunt !== false;
  S.map = mapFor(msg.player.zoneId);
  applyFull(msg.player);
  pushLine("Your hero stretches, ready for the grove.");
  sendInput(true);
  if (msg.offline) showAway(msg.offline);
  if (msg.offline?.autoSold?.count) noteAutoSold(msg.offline.autoSold.count, msg.offline.autoSold.gold, "auto");
}

function onMessage(msg) {
  if (msg.t === "welcome") onWelcome(msg);
  else if (msg.t === "full") {
    const firstPath = !S.me?.classId && msg.player.classId && !msg.player.lookChosen;
    const editing = S.lookOpen;
    applyFull(msg.player);
    if (msg.sold?.count) noteAutoSold(msg.sold.count, msg.sold.gold, msg.sold.source || "button");
    if (msg.board) renderBoard(msg.board);
    for (const button of $("job-grid").querySelectorAll("button")) button.disabled = false;
    if (firstPath) {
      openLook();
      return;
    }
    if (editing) {
      show("game");
      return;
    }
    if (stylistUi.saving) {
      closeStylistPanel();
      toast("Your new look is saved.");
    }
    if (msg.player.classId) show("game");
  } else if (msg.t === "tick") applyTick(msg);
  else if (msg.t === "fx" && msg.kind === "swap") noteClassSwap(msg.id, msg.from, msg.to);
  else if (msg.t === "house-event") {
    if (msg.kind === "placed") {
      window.dispatchEvent(new CustomEvent("acorn:furniture-placed", { detail: { id: msg.id, x: msg.x, y: msg.y } }));
    } else if (msg.kind === "bought") {
      window.dispatchEvent(new CustomEvent("acorn:furniture-bought", { detail: { id: msg.id, price: msg.price } }));
    }
  } else if (msg.t === "fx" && msg.kind === "warp") {
    S.warpUntil = performance.now() + 700;
    warmBackdrop(S.me?.zoneId);
    if (msg.zoneName) toast(`You step into ${msg.zoneName}.`);
  } else if (msg.t === "dev") {
    if (Array.isArray(msg.bans)) S.bans = msg.bans;
    if (msg.lookup) S.lookup = msg.lookup;
    if (msg.player) applyFull(msg.player);
    renderDev();
    if (msg.resetpw && S.me?.playerNumber === 1001) {
      showResetPassword(msg.resetpw);
      toast(`Password reset for ${msg.resetpw.name}.`);
    }
  } else if (msg.t === "notice") {
    if (msg.message) toast(msg.message);
    S.friendPing = true;
    if (msg.social && S.me) S.me.social = msg.social;
    updateDots();
    renderFriends();
  }
  else if (msg.t === "chat") addChat(msg.msg, false);
  else if (msg.t === "board") renderBoard(msg.board);
  else if (msg.t === "err") {
    if (msg.code === "auth") {
      localStorage.removeItem(TOKEN_KEY);
      show("login");
    }
    loginBtn.disabled = false;
    for (const button of $("job-grid").querySelectorAll("button")) button.disabled = false;
    loginStatus.textContent = msg.message || "";
    toast(msg.message);
    stylistUi.saving = false;
  } else if (msg.t === "kicked" || msg.t === "bye") {
    if (msg.t === "kicked") {
      localStorage.removeItem(TOKEN_KEY);
      toast(msg.message || "Signed in somewhere else.");
    }
    show("login");
    loginBtn.disabled = false;
  }
}

const SHEET_TITLES = {
  menu: "Menu",
  hero: "Hero",
  skills: "Skills",
  bag: "Inventory",
  world: "World",
  house: "House",
  storage: "Storage",
  social: "World Chat",
  friends: "Friends",
  dev: "Dev",
};

function sheetButtons() {
  return document.querySelectorAll("nav button, .menu-grid button[data-tab]");
}

function closeSheet() {
  $("resetpw-result")?.replaceChildren();
  for (const button of sheetButtons()) button.classList.remove("active");
  if (window.AcornUI) {
    window.AcornUI.onSheetClose();
    return;
  }
  $("sheet").classList.add("hidden");
  $("sheet-card").style.transform = "";
}

function activate(tab) {
  const sheet = $("sheet");
  const current = document.querySelector("nav button.active")?.dataset.tab;
  if (!sheet.classList.contains("hidden") && current === tab) {
    closeSheet();
    return;
  }
  for (const button of sheetButtons()) {
    button.classList.toggle("active", button.dataset.tab === tab);
  }
  for (const panel of document.querySelectorAll("#panels .panel")) {
    panel.classList.toggle("active", panel.id === `panel-${tab}`);
  }
  $("sheet-title").textContent = SHEET_TITLES[tab] || tab;
  sheet.classList.remove("hidden");
  if (tab === "social") {
    S.unread = 0;
    updateDots();
    $("chat-log").scrollTop = $("chat-log").scrollHeight;
  }
  if (tab === "friends") {
    S.friendPing = false;
    updateDots();
    renderFriends();
  }
  if (tab === "dev") {
    renderDev();
    send({ t: "dev-bans" });
  }
  if (tab === "house") renderHouse();
  if (tab === "storage") renderStorage();
  window.AcornUI?.onSheetOpen(tab);
}

let lastFrame = performance.now();
const held = { left: false, right: false, up: false, attack: false };
let jumpQueued = false;
let skillQueued = null;

function currentInput() {
  return {
    left: held.left,
    right: held.right,
    up: held.up,
    down: false,
    jump: jumpQueued,
    attack: held.attack,
    skill: skillQueued,
    auto: S.auto,
  };
}

function sendInput(force) {
  const now = performance.now();
  if (!force && now - S.inputAt < 70) return;
  if (!$("screen-game") || $("screen-game").classList.contains("hidden")) return;
  S.inputAt = now;
  const packet = currentInput();
  jumpQueued = false;
  skillQueued = null;
  send({ t: "input", ...packet });
}

const ghosts = new Map();

function glide(key, x, y, dt, from) {
  let ghost = ghosts.get(key);
  if (!ghost) {
    ghost = { x: from?.x ?? x, y: from?.y ?? y };
    ghosts.set(key, ghost);
  }
  const dx = x - ghost.x;
  const dy = y - ghost.y;
  if (dx * dx + dy * dy > 180 * 180) {
    ghost.x = x;
    ghost.y = y;
    return ghost;
  }
  const t = 1 - Math.exp(-Math.min(50, Math.max(0, dt)) / 90);
  ghost.x += dx * t;
  ghost.y += dy * t;
  return ghost;
}

function reconcile(self) {
  const serverBody = {
    x: self.x, y: self.y, vx: self.vx, vy: self.vy, facing: self.facing,
    onGround: self.onGround, onLadder: self.onLadder, w: 26, h: 40, dropUntil: 0,
  };
  if (!S.body || S.mapId !== self.zoneId) {
    S.body = { ...serverBody };
    S.goal = { ...serverBody };
    S.mapId = self.zoneId;
    ghosts.clear();
    return;
  }
  S.goal = serverBody;
  S.body.vx = serverBody.vx;
  S.body.vy = serverBody.vy;
  S.body.facing = serverBody.facing;
  S.body.onGround = serverBody.onGround;
  S.body.onLadder = serverBody.onLadder;
  const dx = serverBody.x - S.body.x;
  const dy = serverBody.y - S.body.y;
  if (dx * dx + dy * dy > 200 * 200) {
    S.body.x = serverBody.x;
    S.body.y = serverBody.y;
    ghosts.delete("self");
  } else if (!S.auto) {
    S.body.x += dx * 0.2;
    S.body.y += dy * 0.2;
  }
}

function smoothed(key, x, y, dt, from) {
  const ghost = glide(key, x, y, dt, from);
  return { x: ghost.x, y: ghost.y };
}

function pruneGhosts(prefix, live) {
  for (const key of ghosts.keys()) {
    if (key.startsWith(prefix) && !live.has(key.slice(prefix.length))) ghosts.delete(key);
  }
}

function groveMates() {
  const zone = S.me?.zoneId;
  const mine = S.me?.name?.toLowerCase();
  return (S.others || []).filter((hero) => {
    if (hero.zoneId !== zone || hero.id === mine) return false;
    if (zone === "house" && hero.houseOwner !== S.me?.houseOwner) return false;
    return true;
  });
}

function gateLevel(me) {
  return me?.classLevel || me?.level || 1;
}

function heroView(hero, pose, pos) {
  const job = classOf(hero.classId);
  return {
    name: hero.name,
    id: hero.id || hero.name?.toLowerCase(),
    zoneId: hero.zoneId,
    houseOwner: hero.houseOwner || null,
    ownHouse: hero.zoneId === "house" && (!hero.houseOwner || hero.houseOwner === (hero.id || hero.name?.toLowerCase())),
    level: hero.level,
    classLevel: hero.classLevel,
    className: hero.className || job?.name || "",
    color: job?.color || "#ff8fb3",
    hair: job?.hair || "#3a2418",
    classId: hero.classId,
    // Permanent body (hero look). Older servers don't send it: fall back to the class, which is today's look.
    bodyId: hero.bodyId || hero.classId || null,
    pose: pose.name,
    poseAge: pose.age,
    skillId: pose.skillId,
    skillName: pose.skillName,
    weaponRarity: hero.weaponRarity,
    weapon: hero.weapon?.id && hero.weapon?.tier ? { id: hero.weapon.id, tier: hero.weapon.tier, weaponElement: hero.weapon.weaponElement } : null,
    weaponElement: hero.weaponElement || hero.weapon?.weaponElement || hero.equipment?.weapon?.weaponElement || null,
    hp: hero.hp,
    maxHp: hero.maxHp,
    x: pos?.x ?? hero.x ?? 40,
    y: pos?.y ?? hero.y ?? 400,
    facing: pos?.facing ?? hero.facing ?? 1,
    vx: pos?.vx ?? hero.vx ?? 0,
    vy: pos?.vy ?? hero.vy ?? 0,
    onGround: pos?.onGround ?? hero.onGround,
    onLadder: pos?.onLadder ?? hero.onLadder,
    look: hero.look || null,
    worn: hero.worn || {
      hat: !!hero.equipment?.hat,
      top: !!hero.equipment?.top,
      shoes: !!hero.equipment?.shoes,
    },
    bubble: hero.bubble,
  };
}

function effectsMode() {
  const pref = localStorage.getItem(EFFECTS_KEY) === "low" ? "low" : "high";
  const mode = pref === "low" || renderState.autoLow ? "low" : "high";
  const button = $("btn-effects");
  if (button) {
    const label = mode === "low" ? "Low" : "High";
    const text = $("effects-label") || button;
    if (text.textContent !== label) text.textContent = label;
    button.classList.toggle("on", mode === "high");
    button.setAttribute("aria-label", `Effects: ${label}`);
  }
  return mode;
}

function snapshot() {
  const now = performance.now();
  const dt = Math.min(34, now - lastFrame);
  lastFrame = now;
  if (S.body && S.map && !S.auto && !$("screen-game").classList.contains("hidden")) {
    stepBody(S.body, S.map, dt, currentInput());
  }
  if (S.auto && S.body && S.goal) {
    const ghost = smoothed("self", S.goal.x, S.goal.y, dt, S.body);
    S.body.x = ghost.x;
    S.body.y = ghost.y;
  }
  const me = S.me;
  const zone = zoneOf(me?.zoneId) || S.catalog?.zones?.[0] || null;
  const job = classOf(me?.classId);
  S.bursts = S.bursts.filter((hit) => hit.until > now);
  const mates = groveMates();
  const mobs = S.mobs || [];
  pruneGhosts("hero:", new Set(mates.map((hero) => hero.id || hero.name)));
  pruneGhosts("mob:", new Set(mobs.map((mob) => mob.id)));
  return {
    zone,
    map: S.map,
    house: {
      placed: me?.house?.placed || [],
      catalog: S.catalog?.furniture || [],
      decor: houseDecor(me),
    },
    self: me && job ? heroView(me, poseInfo(me.name, me.hp, me.classId), S.body) : null,
    mobs: mobs.map((mob) => {
      const ghost = smoothed(`mob:${mob.id}`, mob.x, mob.y, dt);
      return { ...mob, x: ghost.x, y: ghost.y };
    }),
    others: mates.map((hero) => {
      const ghost = smoothed(`hero:${hero.id || hero.name}`, hero.x, hero.y, dt);
      return heroView(hero, poseInfo(hero.name, hero.hp, hero.classId), { ...hero, x: ghost.x, y: ghost.y });
    }),
    floaters: S.floaters,
    bursts: S.bursts,
    cutin: S.cutin,
    effects: effectsMode(),
    speedUntil: S.speedUntil,
    levelFx: S.levelFx,
    warpUntil: S.warpUntil || 0,
    reduce: S.reduce,
  };
}

let authMode = "login";

function setAuthMode(mode) {
  authMode = mode;
  $("tab-login").classList.toggle("active", mode === "login");
  $("tab-register").classList.toggle("active", mode === "register");
  $("login-btn").textContent = mode === "register" ? "Create hero" : "Log in";
  $("password").autocomplete = mode === "register" ? "new-password" : "current-password";
  loginStatus.textContent = "";
}

$("tab-login").addEventListener("click", () => setAuthMode("login"));
$("tab-register").addEventListener("click", () => setAuthMode("register"));
$("job-logout").addEventListener("click", signOut);

$("look-tabs").addEventListener("click", (event) => {
  const key = event.target.dataset.lookKey;
  if (!key || !lookKeys().includes(key)) return;
  lookUi.tab = key;
  renderLookUi();
});
$("look-opts").addEventListener("click", (event) => {
  const value = event.target.closest("button")?.dataset.lookValue;
  if (!value || !lookUi.tab) return;
  const patch = { [lookUi.tab]: value };
  if (lookUi.tab === "outfitPrimary") patch.outfitColor = value;
  lookUi.look = sanitizeLook({ ...lookUi.look, ...patch });
  renderLookUi();
});
$("look-random").addEventListener("click", () => {
  lookUi.look = randomLook();
  renderLookUi();
});
$("look-done").addEventListener("click", () => {
  lookUi.look = sanitizeLook(lookUi.look);
  localStorage.setItem(LOOK_KEY, JSON.stringify(lookUi.look));
  window.dispatchEvent(new CustomEvent("acorn:lookDone", { detail: lookUi.look }));
  $("look-done").textContent = "Saved";
  setTimeout(() => { $("look-done").textContent = "Done"; }, 1200);
});
window.addEventListener("acorn:lookDone", (event) => {
  send({ t: "look", look: event.detail });
});

$("login-form").addEventListener("submit", (event) => {
  event.preventDefault();
  loginStatus.textContent = authMode === "register" ? "Creating your hero…" : "Opening the gate…";
  loginBtn.disabled = true;
  send({
    t: authMode === "register" ? "register" : "login",
    name: $("name").value.trim(),
    password: $("password").value,
  });
});

$("away-ok").addEventListener("click", () => $("modal").classList.add("hidden"));

for (const button of document.querySelectorAll("nav button")) {
  button.addEventListener("click", () => activate(button.dataset.tab));
}
$("panel-menu")?.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-tab]");
  if (button) activate(button.dataset.tab);
});

for (const button of document.querySelectorAll("[data-sub]")) {
  button.addEventListener("click", () => {
    const sub = button.dataset.sub;
    for (const tab of document.querySelectorAll("[data-sub]")) tab.classList.toggle("active", tab === button);
    $("sub-chat").classList.toggle("hidden", sub !== "chat");
    $("sub-board").classList.toggle("hidden", sub !== "board");
    if (sub === "chat") {
      S.unread = 0;
      updateDots();
    }
  });
}

for (const button of document.querySelectorAll("[data-bag]")) {
  button.addEventListener("click", () => {
    const bag = button.dataset.bag;
    bagFocus = null;
    $("bag-detail").classList.add("hidden");
    for (const tab of document.querySelectorAll("[data-bag]")) tab.classList.toggle("active", tab === button);
    $("bag-gear").classList.toggle("hidden", bag !== "gear");
    $("bag-shop").classList.toggle("hidden", bag !== "shop");
  });
}

$("sheet-backdrop").addEventListener("click", closeSheet);
$("sheet-close").addEventListener("click", closeSheet);
$("chat-peek").addEventListener("click", () => activate("social"));

{
  const card = $("sheet-card");
  let dragY = null;
  const start = (event) => {
    if (event.target.closest("button")) return;
    dragY = event.clientY;
    card.style.transition = "none";
  };
  const move = (event) => {
    if (dragY == null) return;
    card.style.transform = `translateY(${Math.max(0, event.clientY - dragY)}px)`;
  };
  const end = (event) => {
    if (dragY == null) return;
    const dy = event.clientY - dragY;
    dragY = null;
    card.style.transition = "";
    card.style.transform = "";
    if (dy > 72) closeSheet();
  };
  for (const node of [$("sheet-grab"), $("sheet-head")]) {
    if (!node) continue;
    node.addEventListener("pointerdown", start);
    node.addEventListener("pointermove", move);
    node.addEventListener("pointerup", end);
    node.addEventListener("pointercancel", end);
  }
}

const IOS_HINT_KEY = "acorn-ios-hint";

function iosBrowser() {
  const ua = navigator.userAgent || "";
  const iOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const standalone = window.navigator.standalone === true
    || window.matchMedia("(display-mode: standalone)").matches
    || window.matchMedia("(display-mode: fullscreen)").matches;
  return iOS && !standalone;
}

function maybeIosHint() {
  if (!iosBrowser() || localStorage.getItem(IOS_HINT_KEY)) return;
  $("ios-hint").classList.remove("hidden");
}

$("ios-hint-ok").addEventListener("click", () => {
  localStorage.setItem(IOS_HINT_KEY, "1");
  $("ios-hint").classList.add("hidden");
});

function fullscreenOn() {
  return !!(document.fullscreenElement || document.webkitFullscreenElement);
}

function syncFullscreen() {
  const button = $("btn-fullscreen");
  const label = fullscreenOn() ? "Exit" : "Full";
  const text = $("fs-label");
  if (text) text.textContent = label;
  else if (button) button.textContent = label;
  button?.setAttribute("aria-label", fullscreenOn() ? "Exit full screen" : "Full screen");
}

$("btn-fullscreen").addEventListener("click", async () => {
  const root = document.documentElement;
  const req = root.requestFullscreen || root.webkitRequestFullscreen;
  if (!req) {
    if (iosBrowser()) maybeIosHint();
    else toast("Full screen isn't available in this browser.");
    return;
  }
  try {
    if (fullscreenOn()) {
      const exit = document.exitFullscreen || document.webkitExitFullscreen;
      await exit.call(document);
    } else await req.call(root);
  } catch {
    if (iosBrowser()) maybeIosHint();
  }
  syncFullscreen();
});
document.addEventListener("fullscreenchange", syncFullscreen);
document.addEventListener("webkitfullscreenchange", syncFullscreen);

$("chat-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const text = $("chat-input").value;
  if (!text.trim()) return;
  send({ t: "chat", text });
  $("chat-input").value = "";
});

function hold(id, key) {
  const node = $(id);
  if (!node) return;
  const down = (event) => {
    event.preventDefault();
    held[key] = true;
    sendInput(true);
  };
  const up = (event) => {
    event.preventDefault();
    held[key] = false;
    sendInput(true);
  };
  node.addEventListener("pointerdown", down);
  node.addEventListener("pointerup", up);
  node.addEventListener("pointercancel", up);
  node.addEventListener("pointerleave", up);
  node.addEventListener("contextmenu", (event) => event.preventDefault());
}
hold("btn-left", "left");
hold("btn-right", "right");
hold("btn-up", "up");
hold("btn-attack", "attack");
$("btn-jump").addEventListener("pointerdown", (event) => {
  event.preventDefault();
  jumpQueued = true;
  sendInput(true);
});
for (let slot = 0; slot < 3; slot += 1) {
  $(`btn-skill-${slot}`).addEventListener("pointerdown", (event) => {
    event.preventDefault();
    if (event.currentTarget.disabled) return;
    skillQueued = slot;
    sendInput(true);
  });
}
$("btn-auto").addEventListener("click", () => {
  S.auto = !S.auto;
  $("btn-auto").classList.toggle("on", S.auto);
  sendInput(true);
});
$("btn-effects").addEventListener("click", () => {
  const next = localStorage.getItem(EFFECTS_KEY) === "low" ? "high" : "low";
  localStorage.setItem(EFFECTS_KEY, next);
  effectsMode();
  warmBackdrop(S.me?.zoneId);
});
setInterval(() => {
  placePortal();
  placeNpc();
  placeChest();
  sendInput(false);
}, 80);
$("player-id")?.addEventListener("click", () => {
  if (S.me?.playerNumber) copyPlayerNumber(S.me.playerNumber);
});
$("lookup-form")?.addEventListener("submit", (event) => {
  event.preventDefault();
  const query = $("lookup-query").value.trim();
  if (!query) return;
  send({ t: "dev-lookup", query });
});
$("ban-form")?.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!S.lookup?.playerNumber) {
    toast("Look up a hero first.");
    return;
  }
  const minutes = $("ban-minutes").value.trim();
  send({
    t: "dev-ban",
    number: S.lookup.playerNumber,
    reason: $("ban-reason").value,
    minutes: minutes === "" ? "" : Number(minutes),
  });
});
$("resetpw-form")?.addEventListener("submit", (event) => {
  event.preventDefault();
  if (S.me?.playerNumber !== 1001) return;
  const typed = $("resetpw-target").value.trim();
  const query = typed || (S.lookup?.playerNumber ? `#${S.lookup.playerNumber}` : "");
  if (!query) {
    toast("Enter a name or player number.");
    return;
  }
  const password = $("resetpw-password").value;
  const payload = { t: "dev-resetpw", query };
  if (password) payload.password = password;
  $("resetpw-password").value = "";
  send(payload);
});
$("ban-unban")?.addEventListener("click", () => {
  if (!S.lookup?.playerNumber) {
    toast("Look up a hero first.");
    return;
  }
  send({ t: "dev-unban", number: S.lookup.playerNumber });
});
$("spawn-search")?.addEventListener("input", () => renderDev());
$("spawn-form")?.addEventListener("submit", (event) => {
  event.preventDefault();
  const qty = Number($("spawn-qty").value);
  const weapon = ["starter", "mid", "rare", "epic", "god"].includes(S.spawnGrade);
  const payload = {
    t: "dev-spawn",
    id: S.spawnId || "",
    tier: weapon ? ($("spawn-tier").value || S.spawnGrade) : "starter",
    rarity: weapon ? "common" : (S.spawnGrade || "common"),
    qty: Number.isFinite(qty) ? qty : 0,
  };
  if (S.lookup?.playerNumber) payload.number = S.lookup.playerNumber;
  send(payload);
});
$("friend-form")?.addEventListener("submit", (event) => {
  event.preventDefault();
  const name = $("friend-name").value;
  if (!name.trim()) return;
  send({ t: "friend-ask", name });
  $("friend-name").value = "";
});
$("btn-npc").addEventListener("click", () => {
    if (renderState.npc?.id === "stylist") openStylistPanel();
    else openClassPanel();
  });
$("stylist-cancel")?.addEventListener("click", () => closeStylistPanel());
$("stylist-cancel-2")?.addEventListener("click", () => closeStylistPanel());
$("stylist-save")?.addEventListener("click", () => saveStylistLook());
$("stylist-random")?.addEventListener("click", () => {
  stylistUi.look = randomLook();
  renderStylistUi();
});
$("stylist-tabs")?.addEventListener("click", (event) => {
  const key = event.target.dataset.stylistKey;
  if (!key || !stylistKeys().includes(key)) return;
  stylistUi.tab = key;
  renderStylistUi();
});
$("stylist-opts")?.addEventListener("click", (event) => {
  const value = event.target.closest("button")?.dataset.stylistValue;
  if (!value || !stylistUi.tab) return;
  const patch = { [stylistUi.tab]: value };
  if (stylistUi.tab === "outfitPrimary") patch.outfitColor = value;
  stylistUi.look = sanitizeLook({ ...stylistUi.look, ...patch });
  renderStylistUi();
});
$("stylist-body-pick")?.addEventListener("click", (event) => {
  const id = event.target.closest("button")?.dataset.stylistBody;
  if (!BODY_LAYERS || !BODY_IDS.includes(id)) return;
  stylistUi.bodyId = id;
  renderStylistUi();
});
$("stylist-panel")?.addEventListener("click", (event) => {
  if (event.target.id === "stylist-panel") closeStylistPanel();
});
$("class-close").addEventListener("click", () => closeClassPanel());
$("class-panel").addEventListener("click", (event) => {
  if (event.target.id === "class-panel") closeClassPanel();
});
$("btn-portal").addEventListener("click", () => {
  const to = $("btn-portal").dataset.to;
  if (to) send({ t: "zone", id: to });
});

$("combat-log").textContent = S.lines.join("\n");
renderState.onWorldFault = (error) => showWorldRetry(S.me?.zoneId, error);
$("world-retry-btn")?.addEventListener("click", () => {
  const zoneId = $("world-retry")?.dataset.zone || S.me?.zoneId || "";
  $("world-retry")?.classList.add("hidden");
  renderState.worldFault = false;
  backdropKey = "";
  backdropPending = "";
  if (!zoneId) return;
  warmBackdrop(zoneId);
  send({ t: "zone", id: zoneId });
});
createStage($("stage"), snapshot);
$("btn-chest")?.addEventListener("click", () => activate("storage"));
function trackPlacement(event) {
  if (!S.houseEdit || !S.placeId || !ownHouse()) return;
  const spec = furnitureById().get(S.placeId);
  const point = worldFromStage(event);
  S.placeGhost = aimGhost(spec, point.x, point.y);
  syncPlaceBar();
}
$("stage")?.addEventListener("pointerdown", (event) => {
  if (!S.houseEdit || !S.placeId || !ownHouse()) return;
  trackPlacement(event);
});
$("stage")?.addEventListener("pointermove", (event) => {
  if (!S.houseEdit || !S.placeId || !ownHouse()) return;
  if (event.buttons === 0 && event.pointerType === "mouse") return;
  trackPlacement(event);
});
$("place-ok")?.addEventListener("click", () => {
  if (!S.placeId || !S.placeGhost?.ok) {
    toast(S.placeGhost?.error || "That spot doesn't fit.");
    return;
  }
  send({
    t: "house",
    op: "place",
    id: S.placeId,
    x: S.placeGhost.x,
    y: S.placeGhost.y,
    flip: !!S.placeFlip,
  });
});
$("place-flip")?.addEventListener("click", () => {
  S.placeFlip = !S.placeFlip;
});
$("place-cancel")?.addEventListener("click", () => {
  S.placeId = null;
  S.placeGhost = null;
  syncPlaceBar();
  renderHouse();
});
window.AcornFurnFX?.configure({ catalog: () => S.catalog?.furniture || [] });
connect();
for (const id of ["warrior", "mage", "archer", "thief"]) preloadFrames(id);
startLoginHero();

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }).catch(() => {});
}
