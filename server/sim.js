import { randomBytes } from "node:crypto";
import { LOOK_OPTIONS, sanitizeLook } from "../public/js/look.js";
import { resolveBodyId } from "../public/js/body-layers.js";
import { SKILLS } from "../public/js/hero-anim.js";
import { ELEMENT_IDS, ELEMENTS } from "../public/js/element-fx.js";
import {
  CLASSES,
  CLASS_SKILLS,
  ITEM_BY_ID,
  ITEMS,
  MAX_INV,
  MAX_LEVEL,
  OFFLINE_CAP_MS,
  RARITY,
  SLOTS,
  TIER_STAT_SCALE,
  WEAPON_TIERS,
  GOD_WEAPONS,
  WEAPON_ELEMENT,
  ZONE_WEAPON_TIER,
  rollWeaponTier,
  ZONE_BY_ID,
  ZONES,
  catalog,
  statLine,
  xpToNext,
} from "./content.js";
import { houseMap, MAPS } from "./maps.js";

const ACTIVE = { warrior: "cleave", mage: "arc", archer: "volley", thief: "stab" };
const STAT_KEYS = ["str", "dex", "int", "luk"];
const CLASS_IDS = ["warrior", "mage", "archer", "thief"];

function freshPath(classId) {
  const cls = CLASSES[classId];
  return {
    level: 1,
    xp: 0,
    stats: { ...cls.base, points: 0 },
    skills: {},
    skillPoints: 1,
    loadout: null,
    effectId: null,
  };
}

function ensurePaths(player) {
  const first = player.pathsSeeded !== true || !player.paths || typeof player.paths !== "object" || Array.isArray(player.paths);
  if (!player.paths || typeof player.paths !== "object" || Array.isArray(player.paths)) player.paths = {};
  for (const id of CLASS_IDS) {
    const cur = player.paths[id];
    if (!cur || typeof cur !== "object" || Array.isArray(cur)) {
      player.paths[id] = freshPath(id);
      continue;
    }
    cur.level = Math.max(1, Math.floor(cur.level || 1));
    cur.xp = Math.max(0, Math.floor(cur.xp || 0));
    cur.stats = { ...CLASSES[id].base, points: 0, ...(cur.stats || {}) };
    cur.skills = { ...(cur.skills || {}) };
    cur.skillPoints = Math.max(0, Math.floor(cur.skillPoints || 0));
    if (!Array.isArray(cur.loadout)) cur.loadout = null;
  }
  if (first && player.classId && CLASSES[player.classId]) {
    const live = player.paths[player.classId];
    live.level = Math.max(1, Math.floor(player.level || 1));
    live.xp = Math.max(0, Math.floor(player.xp || 0));
    live.stats = { ...(player.stats || live.stats) };
    live.skills = { ...(player.skills || {}) };
    live.skillPoints = Math.max(0, Math.floor(player.skillPoints || 0));
    live.loadout = Array.isArray(player.loadout) ? player.loadout.slice() : null;
    live.effectId = player.effectId || null;
  }
  player.pathsSeeded = true;
}

function saveActive(player) {
  if (!player?.classId || !CLASSES[player.classId]) return;
  ensurePaths(player);
  player.paths[player.classId] = {
    level: Math.max(1, Math.floor(player.level || 1)),
    xp: Math.max(0, Math.floor(player.xp || 0)),
    stats: { ...(player.stats || {}) },
    skills: { ...(player.skills || {}) },
    skillPoints: Math.max(0, Math.floor(player.skillPoints || 0)),
    loadout: Array.isArray(player.loadout) ? player.loadout.slice() : null,
    effectId: player.effectId || null,
  };
}

export function overallLevel(player) {
  if (!player?.paths) return Math.max(1, Math.floor(player?.level || 1));
  let sum = 0;
  for (const id of CLASS_IDS) {
    const stored = Math.max(1, Math.floor(player.paths[id]?.level || 1));
    if (id === player.classId) sum += Math.max(1, Math.floor(player.level || stored));
    else sum += stored;
  }
  return sum || 1;
}

function classView(player) {
  ensurePaths(player);
  const active = player.classId;
  return CLASS_IDS.map((id) => {
    const path = player.paths[id];
    const level = id === active
      ? Math.max(1, Math.floor(player.level || path?.level || 1))
      : Math.max(1, Math.floor(path?.level || 1));
    const maxed = level >= MAX_LEVEL;
    const xp = maxed ? 0 : Math.max(0, Math.floor((id === active ? player.xp : path?.xp) || 0));
    return {
      id,
      name: CLASSES[id].name,
      level,
      xp,
      xpNext: maxed ? 0 : xpToNext(level),
      maxed,
      active: id === active,
    };
  });
}

const ok = (extra = {}) => ({ ok: true, ...extra });
const fail = (error) => ({ ok: false, error });
const elementPicks = new Map();
const LEGACY_ELEMENTS = new Set(["flower", "nature", "blossom", "sakura", "petal", "petals"]);

export function freshCombat() {
  return {
    monster: null,
    attackAcc: 0,
    skillAcc: 0,
    monsterAcc: 0,
    respawn: 250,
    down: 0,
  };
}

export function createPlayer(displayName) {
  return {
    name: displayName,
    nameKey: displayName.toLowerCase(),
    createdAt: Date.now(),
    lastSimAt: Date.now(),
    classId: null,
    level: 1,
    xp: 0,
    gold: 15,
    stats: { str: 4, dex: 4, int: 4, luk: 4, points: 0 },
    skills: {},
    skillPoints: 1,
    equipment: { weapon: null, hat: null, top: null, shoes: null, charm: null },
    inventory: [],
    zoneId: "clover",
    hp: 1,
    combat: freshCombat(),
    lifetime: { kills: 0 },
    pose: { kind: "idle", seq: 0, at: Date.now() },
    bubble: null,
    autoHunt: true,
    input: {},
    cool: { swing: 0, skill: 0 },
  };
}

function spawnShift(nameKey) {
  let n = 0;
  const key = nameKey || "";
  for (let i = 0; i < key.length; i += 1) n = (n + key.charCodeAt(i) * (i + 1)) % 5;
  return n * 28;
}

export function ensureBody(player) {
  const map = player.zoneId === "house" ? houseMap() : (MAPS[player.zoneId] || MAPS.clover);
  if (!player.body || player.body.zoneId !== player.zoneId) {
    player.body = {
      zoneId: player.zoneId,
      x: map.spawn.x + spawnShift(player.nameKey),
      y: map.spawn.y,
      vx: 0,
      vy: 0,
      w: 26,
      h: 40,
      facing: 1,
      onGround: true,
      onLadder: false,
      dropUntil: 0,
    };
  }
  player.cool ||= { swing: 0, skill: 0 };
  player.cool.slots ||= {};
  player.input ||= {};
  if (player.autoHunt == null) player.autoHunt = true;
}

export function normalize(player) {
  player.stats ||= { str: 4, dex: 4, int: 4, luk: 4, points: 0 };
  player.skills ||= {};
  player.equipment ||= { weapon: null, hat: null, top: null, shoes: null, charm: null };
  for (const slot of SLOTS) {
    if (!(slot in player.equipment)) player.equipment[slot] = null;
  }
  player.inventory ||= [];
  player.combat ||= freshCombat();
  player.lifetime ||= { kills: 0 };
  player.pose ||= { kind: "idle", seq: 0, at: Date.now() };
  player.gold = Math.max(0, Math.floor(player.gold || 0));
  player.level = Math.max(1, Math.floor(player.level || 1));
  player.xp = Math.max(0, Math.floor(player.xp || 0));
  player.skillPoints = Math.max(0, Math.floor(player.skillPoints || 0));
  if (player.hp == null) player.hp = 1;
  if (player.zoneId === "house") {
    if (typeof player.houseOwner !== "string" || !player.houseOwner) player.houseOwner = player.nameKey;
  } else {
    player.houseOwner = null;
    if (!player.zoneId || !ZONE_BY_ID.has(player.zoneId)) player.zoneId = "clover";
  }
  if (!player.returnZone || player.returnZone === "guild" || player.returnZone === "house" || !ZONE_BY_ID.has(player.returnZone)) player.returnZone = "clover";
  player.input ||= {};
  player.cool ||= { swing: 0, skill: 0 };
  player.cool.slots ||= {};
  if (player.autoHunt == null) player.autoHunt = true;
  player.autoSellLower = player.autoSellLower === true;
  ensureSocial(player);
  if (player.look) player.look = sanitizeLook(player.look);
  stampWeapons(player);
  ensurePaths(player);
  if (player.classId) {
    migrateLoadout(player);
    saveActive(player);
    ensureBody(player);
  }
  return player;
}

function lookChoices(key, look) {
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

function nearestHex(options, hex) {
  const colors = options.filter((value) => typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value));
  if (!colors.length || typeof hex !== "string" || !/^#[0-9a-fA-F]{6}$/.test(hex)) return null;
  const parse = (value) => [parseInt(value.slice(1, 3), 16), parseInt(value.slice(3, 5), 16), parseInt(value.slice(5, 7), 16)];
  const target = parse(hex);
  let best = colors[0];
  let score = Infinity;
  for (const color of colors) {
    const rgb = parse(color);
    const dist = (rgb[0] - target[0]) ** 2 + (rgb[1] - target[1]) ** 2 + (rgb[2] - target[2]) ** 2;
    if (dist < score) {
      score = dist;
      best = color;
    }
  }
  return best;
}

/** A saved look, or a class-colored default. Field names come from LOOK_OPTIONS. */
export function resolveLook(player) {
  if (player?.look) return sanitizeLook(player.look);
  const cls = CLASSES[player?.classId] || {};
  const hints = { skin: cls.skin, hair: cls.hair, outfitColor: cls.color };
  const draft = {};
  const keys = Object.keys(LOOK_OPTIONS);
  const ordered = keys.includes("body") ? ["body", ...keys.filter((key) => key !== "body")] : keys;
  for (const key of ordered) {
    const options = lookChoices(key, draft);
    const hint = hints[key];
    if (typeof hint === "string" && options.includes(hint)) draft[key] = hint;
    else if (typeof hint === "string" && hint.startsWith("#")) {
      const near = nearestHex(options, hint);
      if (near) draft[key] = near;
    }
  }
  return sanitizeLook(draft);
}

const ANIM_CLASS = { warrior: "Warrior", mage: "Mage", archer: "Archer", thief: "Thief" };

export function effectChoices(classId) {
  return SKILLS[ANIM_CLASS[classId]] || [];
}

export function resolveEffect(player) {
  const list = effectChoices(player?.classId);
  return list.find((skill) => skill.id === player?.effectId) || list.find((skill) => player.loadout?.includes(skill.id)) || list[0] || null;
}

export function migrateLoadout(player) {
  if (!player.classId) {
    player.loadout = [null, null, null];
    return player.loadout;
  }
  const list = effectChoices(player.classId).map((skill) => skill.id);
  const known = (id) => typeof id === "string" && list.includes(id);
  const unset = !Array.isArray(player.loadout) || player.loadout.length === 0;
  let next;
  if (unset) {
    const first = known(player.effectId) ? player.effectId : list[0];
    const start = Math.max(0, list.indexOf(first));
    next = [];
    for (let i = 0; i < list.length && next.length < 3; i += 1) next.push(list[(start + i) % list.length]);
  } else {
    const seen = new Set();
    next = [];
    for (const id of player.loadout) {
      if (id == null) {
        next.push(null);
        continue;
      }
      if (!known(id) || seen.has(id)) continue;
      seen.add(id);
      next.push(id);
    }
    while (next.length < 3) next.push(null);
    next = next.slice(0, 3);
  }
  player.loadout = next;
  if (!known(player.effectId) || !next.includes(player.effectId)) player.effectId = next.find(Boolean) || null;
  saveActive(player);
  return player.loadout;
}

export function chooseEffect(player, effectId) {
  if (!player.classId) return fail("Pick a path first.");
  const found = effectChoices(player.classId).find((skill) => skill.id === effectId);
  if (!found) return fail("That flourish isn't for your path.");
  migrateLoadout(player);
  if (!player.loadout.includes(found.id)) {
    const hole = player.loadout.findIndex((id) => !id);
    if (hole >= 0) player.loadout[hole] = found.id;
    else player.loadout[2] = found.id;
  }
  player.effectId = found.id;
  saveActive(player);
  return ok(found);
}

export function toggleLoadout(player, effectId) {
  if (!player.classId) return fail("Pick a path first.");
  const found = effectChoices(player.classId).find((skill) => skill.id === effectId);
  if (!found) return fail("That flourish isn't for your path.");
  migrateLoadout(player);
  const slots = player.loadout;
  const at = slots.indexOf(found.id);
  if (at >= 0) slots[at] = null;
  else {
    const hole = slots.findIndex((id) => !id);
    if (hole >= 0) slots[hole] = found.id;
    else slots[2] = found.id;
  }
  if (!slots.includes(player.effectId)) player.effectId = slots.find(Boolean) || null;
  saveActive(player);
  return ok({ loadout: slots.slice() });
}

function setPose(player, kind, skillId) {
  const current = player.pose;
  const age = current?.at ? Date.now() - current.at : Infinity;
  const swinging = current && (current.kind === "skill" || current.kind === "attack") && age < 280;
  if (kind === "hit" && swinging) return;
  const list = effectChoices(player?.classId);
  const effect = kind === "skill" ? (list.find((skill) => skill.id === skillId) || resolveEffect(player)) : null;
  player.pose = {
    kind,
    seq: (player.pose?.seq || 0) + 1,
    at: Date.now(),
    skillId: effect?.id || null,
    skillName: effect?.name || null,
  };
}

export function markSwing(player, skillName, skillId) {
  setPose(player, skillName ? "skill" : "attack", skillId);
}

function equipBonuses(player) {
  const bonus = {
    atk: 0, matk: 0, def: 0, hp: 0,
    str: 0, dex: 0, int: 0, luk: 0,
    crit: 0, aspd: 0, goldFind: 0,
  };
  for (const slot of SLOTS) {
    const item = player.equipment[slot];
    if (!item) continue;
    for (const key of Object.keys(bonus)) bonus[key] += item[key] || 0;
  }
  return bonus;
}

export function derive(player) {
  const cls = CLASSES[player.classId];
  if (!cls) {
    return {
      maxHp: 1, atk: 1, matk: 1, def: 0, crit: 0, interval: 1000,
      goldFind: 0, power: 1, str: 0, dex: 0, int: 0, luk: 0,
    };
  }
  const eq = equipBonuses(player);
  const skills = player.skills || {};
  const str = player.stats.str + eq.str;
  const dex = player.stats.dex + eq.dex;
  const intel = player.stats.int + eq.int;
  const luk = player.stats.luk + eq.luk;
  const level = player.level;
  const fort = skills.fortitude || 0;
  const flow = skills.flow || 0;
  const keen = skills.keen || 0;
  const pocket = skills.pocket || 0;

  let maxHp;
  let atk;
  let matk;
  let def;
  let crit;
  let speed;
  if (cls.id === "warrior") {
    maxHp = (120 + level * 16 + str * 6 + eq.hp) * (1 + 0.035 * fort);
    atk = 8 + str * 1.2 + dex * 0.2 + eq.atk;
    matk = 3 + intel * 0.25 + eq.matk;
    def = 3 + str * 0.32 + eq.def + fort;
    crit = 0.04 + luk * 0.002 + eq.crit;
    speed = 1 + dex * 0.003 + eq.aspd;
  } else if (cls.id === "mage") {
    maxHp = 90 + level * 10 + str * 3 + eq.hp;
    atk = 4 + str * 0.4 + eq.atk;
    matk = 8 + intel * 1.35 + luk * 0.1 + eq.matk + flow * 3;
    def = 1 + str * 0.2 + eq.def;
    crit = 0.05 + luk * 0.0025 + eq.crit;
    speed = 1 + dex * 0.003 + eq.aspd;
  } else if (cls.id === "archer") {
    maxHp = 100 + level * 12 + str * 4 + eq.hp;
    atk = 7 + dex * 1.15 + str * 0.25 + eq.atk;
    matk = 3 + intel * 0.3 + eq.matk;
    def = 2 + dex * 0.12 + str * 0.15 + eq.def;
    crit = 0.06 + luk * 0.002 + keen * 0.012 + eq.crit;
    speed = 1 + dex * 0.004 + keen * 0.02 + eq.aspd;
  } else {
    maxHp = 95 + level * 11 + str * 4 + eq.hp;
    atk = 7 + dex * 0.7 + luk * 0.55 + str * 0.25 + eq.atk;
    matk = 3 + intel * 0.3 + eq.matk;
    def = 2 + dex * 0.14 + str * 0.16 + eq.def;
    crit = 0.1 + luk * 0.004 + pocket * 0.01 + eq.crit;
    speed = 1 + dex * 0.004 + eq.aspd;
  }
  const goldFind = Math.max(0, eq.goldFind + (cls.id === "thief" ? pocket * 0.05 : 0));
  crit = Math.max(0, Math.min(0.7, crit));
  const interval = Math.max(300, Math.min(1600, cls.baseInterval / Math.max(0.4, speed)));
  const offense = cls.id === "mage" ? matk : atk;
  const power = Math.round(offense * (1 + crit) + def * 1.4 + maxHp / 12);
  return {
    maxHp: Math.max(1, Math.round(maxHp)),
    atk,
    matk,
    def,
    crit,
    interval,
    goldFind,
    power,
    str,
    dex,
    int: intel,
    luk,
  };
}

function skillStats(id, rank) {
  if (id === "cleave") {
    return { cd: Math.max(1200, 4300 - rank * 130), hits: [{ mult: 1.45 + rank * 0.12 }] };
  }
  if (id === "arc") {
    return { cd: Math.max(1200, 4800 - rank * 110), hits: [{ mult: 1.7 + rank * 0.13 }] };
  }
  if (id === "volley") {
    const mult = 0.5 + rank * 0.045;
    return { cd: Math.max(1200, 4500 - rank * 90), hits: [{ mult }, { mult }, { mult }] };
  }
  if (id === "stab") {
    return {
      cd: Math.max(1200, 3700 - rank * 80),
      hits: [{ mult: 1.4 + rank * 0.11, critBonus: 0.18 }],
    };
  }
  return null;
}

function skillBlurb(id, rank) {
  if (rank <= 0) return "Not learned yet.";
  if (id === "fortitude") return `+${Math.round(rank * 3.5)}% max HP and +${rank} defense.`;
  if (id === "flow") return `+${rank * 3} magic power.`;
  if (id === "keen") return `+${(rank * 1.2).toFixed(1)}% crit and +${rank * 2}% attack speed.`;
  if (id === "pocket") return `+${rank * 5}% gleams and +${rank}% crit.`;
  const stats = skillStats(id, rank);
  const cd = (stats.cd / 1000).toFixed(1);
  if (id === "cleave") return `Auto swing for ${Math.round(stats.hits[0].mult * 100)}% damage every ${cd}s.`;
  if (id === "arc") return `A burst for ${Math.round(stats.hits[0].mult * 100)}% magic every ${cd}s.`;
  if (id === "volley") {
    return `Three arrows for ${Math.round(stats.hits[0].mult * 100)}% each, every ${cd}s.`;
  }
  return `A sly strike for ${Math.round(stats.hits[0].mult * 100)}% with bonus crit, every ${cd}s.`;
}

export function activeSkill(player) {
  const id = ACTIVE[player.classId];
  if (!id) return null;
  const rank = player.skills[id] || 0;
  if (rank <= 0) return null;
  const meta = (CLASS_SKILLS[player.classId] || []).find((skill) => skill.id === id);
  return { id, name: meta?.name || id, ...skillStats(id, rank) };
}

export function skillCards(player) {
  return (CLASS_SKILLS[player.classId] || []).map((skill) => {
    const rank = player.skills[skill.id] || 0;
    return {
      id: skill.id,
      name: skill.name,
      kind: skill.kind,
      desc: skill.desc,
      rank,
      max: 10,
      summary: skillBlurb(skill.id, rank),
      next: rank < 10 ? skillBlurb(skill.id, rank + 1) : null,
    };
  });
}

function makeUid(rng) {
  if (!rng) return randomBytes(6).toString("hex");
  let out = "";
  for (let i = 0; i < 12; i += 1) out += Math.floor(rng() * 16).toString(16);
  return out;
}

function weaponIdentity(template, tier) {
  if (template.slot !== "weapon") return null;
  const native = WEAPON_TIERS.includes(template.tier) ? template.tier : (ZONE_WEAPON_TIER[template.zone] || "starter");
  const chosen = WEAPON_TIERS.includes(tier) ? tier : native;
  const statScale = (TIER_STAT_SCALE[chosen] || 1) / (TIER_STAT_SCALE[native] || 1);
  const god = chosen === "god" ? GOD_WEAPONS[template.classId] : null;
  const element = god ? "none" : (WEAPON_ELEMENT[template.id] || "none");
  return { tier: chosen, statScale, element, templateId: god?.id || null, name: god?.name || null };
}

function stampWeapon(item) {
  if (!item || item.slot !== "weapon") return;
  const template = ITEM_BY_ID.get(item.templateId);
  const native = WEAPON_TIERS.includes(item.tier) ? item.tier : (template?.tier || ZONE_WEAPON_TIER[template?.zone] || "starter");
  if (!WEAPON_TIERS.includes(item.tier)) item.tier = native;
  if (item.tier === "god") {
    const god = GOD_WEAPONS[item.classId || template?.classId];
    if (god) {
      item.templateId = god.id;
      item.name = god.name;
    }
    item.element = "none";
    return;
  }
  if (item.element == null || item.element === "") item.element = WEAPON_ELEMENT[item.templateId] || "none";
}

function stampWeapons(player) {
  for (const item of player.inventory || []) stampWeapon(item);
  for (const item of Object.values(player.equipment || {})) stampWeapon(item);
}

function weaponOwned(player, item) {
  stampWeapon(item);
  if (!WEAPON_TIERS.includes(item.tier)) return false;
  if (item.tier === "god") {
    const god = GOD_WEAPONS[player.classId];
    return !!god && item.templateId === god.id && item.classId === player.classId && item.element === "none";
  }
  const template = ITEM_BY_ID.get(item.templateId);
  if (!template || template.slot !== "weapon") return false;
  if (template.classId && template.classId !== player.classId) return false;
  return true;
}

export function heldWeapon(player) {
  const item = player.equipment?.weapon;
  if (!item?.templateId || !WEAPON_TIERS.includes(item.tier)) return null;
  const god = item.tier === "god";
  const slotted = typeof item.weaponElement === "string" ? item.weaponElement : "";
  const weapon = {
    id: god ? (GOD_WEAPONS[item.classId]?.id || item.templateId) : item.templateId,
    tier: item.tier,
    element: god ? "none" : (item.element || "none"),
  };
  if (slotted && slotted !== "flower" && ELEMENT_IDS.includes(slotted)) weapon.weaponElement = slotted;
  return weapon;
}

/** Slot a breath onto the equipped weapon. Missing or none stays off the item. */
export function setWeaponElement(player, rawId) {
  const weapon = player.equipment?.weapon;
  if (!weapon?.templateId || !weaponOwned(player, weapon)) return fail("Equip a weapon you own first.");
  const raw = typeof rawId === "string" ? rawId.trim().toLowerCase() : "";
  let id = null;
  if (LEGACY_ELEMENTS.has(raw)) id = "none";
  else if (ELEMENT_IDS.includes(raw)) id = raw;
  if (!id) return fail("That element isn't known.");
  const now = Date.now();
  const last = elementPicks.get(player.nameKey) || 0;
  if (now - last < 250) return fail("Give the weapon a moment.");
  const spec = ELEMENTS.find((row) => row.id === id);
  const cost = Math.max(0, Number(spec?.cost) || 0);
  if (cost > 0 && (player.gold || 0) < cost) return fail("Not enough gleams.");
  if (cost > 0) player.gold -= cost;
  if (id === "none") delete weapon.weaponElement;
  else weapon.weaponElement = id;
  elementPicks.set(player.nameKey, now);
  return ok({ element: id, cost });
}

export function makeItem(template, rarity, rng, tier) {
  const info = RARITY[rarity] || RARITY.common;
  const weapon = weaponIdentity(template, tier);
  const tierScale = weapon?.statScale || 1;
  const scale = (value) => (value ? Math.max(1, Math.round(value * info.mult * tierScale)) : 0);
  const crit = (template.crit || 0) * (rarity === "rare" ? 1.25 : rarity === "fine" ? 1.1 : 1);
  const god = weapon?.tier === "god";
  return {
    uid: makeUid(rng),
    templateId: god && weapon.templateId ? weapon.templateId : template.id,
    name: god && weapon.name ? weapon.name : (rarity === "common" ? template.name : `${info.label} ${template.name}`),
    slot: template.slot,
    classId: template.classId,
    rarity,
    ...(weapon ? { tier: weapon.tier, element: weapon.element } : {}),
    atk: scale(template.atk),
    matk: scale(template.matk),
    def: scale(template.def),
    hp: scale(template.hp),
    str: template.str || 0,
    dex: template.dex || 0,
    int: template.int || 0,
    luk: template.luk || 0,
    crit: Math.round(crit * 1000) / 1000,
    aspd: template.aspd || 0,
    goldFind: template.goldFind || 0,
    price: Math.max(1, Math.round((template.price || 1) * tierScale)),
  };
}

export function sellValue(item) {
  const mult = RARITY[item.rarity]?.mult || 1;
  return Math.max(1, Math.round((item.price || 1) * mult * 0.4));
}

function preserveHp(player, fn) {
  const before = player.classId ? derive(player).maxHp : player.hp || 1;
  const ratio = before > 0 ? player.hp / before : 1;
  const result = fn();
  if (player.classId) {
    const after = derive(player).maxHp;
    player.hp = Math.max(1, Math.min(after, Math.round(ratio * after)));
  }
  return result;
}

export function grantXp(player, amount, emit) {
  if (amount <= 0 || player.level >= MAX_LEVEL) {
    if (player.level >= MAX_LEVEL) player.xp = 0;
    saveActive(player);
    return 0;
  }
  player.xp += amount;
  let gained = 0;
  while (player.level < MAX_LEVEL && player.xp >= xpToNext(player.level)) {
    player.xp -= xpToNext(player.level);
    player.level += 1;
    player.stats.points += 5;
    player.skillPoints += 1;
    gained += 1;
    emit?.({
      type: "level",
      level: player.level,
      classId: player.classId,
      className: CLASSES[player.classId]?.name || "",
      overall: overallLevel(player),
      name: player.name,
      id: player.nameKey,
    });
  }
  if (player.level >= MAX_LEVEL) player.xp = 0;
  if (gained > 0) player.hp = derive(player).maxHp;
  saveActive(player);
  return gained;
}

function spawnMonster(player) {
  const zone = ZONE_BY_ID.get(player.zoneId) || ZONES[0];
  const source = zone.monster;
  player.combat.monster = {
    kind: source.kind,
    name: source.name,
    hp: source.hp,
    maxHp: source.hp,
    atk: source.atk,
    def: source.def,
    xp: source.xp,
    gold: source.gold,
    interval: source.interval,
  };
  player.combat.monsterAcc = 0;
  player.combat.attackAcc = 0;
}

function rollDamage(player, derived, monster, hit, rng) {
  const offense = player.classId === "mage" ? derived.matk : derived.atk;
  const raw = offense * hit.mult * (0.94 + rng() * 0.12);
  const mitigated = raw - monster.def * 0.35;
  const chance = Math.min(0.7, derived.crit + (hit.critBonus || 0));
  const crit = rng() < chance;
  return { amount: Math.max(1, Math.round(mitigated * (crit ? 1.8 : 1))), crit };
}

const DROP_TIERS = ["god", "epic", "rare", "mid", "starter"];

/** Shared gear, potions, materials, and quest items have no class. */
export function itemFitsClass(item, classId) {
  return !item?.classId || item.classId === classId;
}

/**
 * A class-locked drop is re-picked for the killer's class.
 * Same slot in the zone first, then any classless item in the zone.
 * Null means the zone had nothing usable; the caller steps the weapon tier down.
 */
export function retargetDrop(template, table, classId, rng) {
  if (!template) return null;
  if (itemFitsClass(template, classId)) return template;
  const sameSlot = table.filter((item) => item.slot === template.slot && itemFitsClass(item, classId));
  if (sameSlot.length === 1) return sameSlot[0];
  if (sameSlot.length) return sameSlot[Math.floor(rng() * sameSlot.length)];
  const open = table.filter((item) => !item.classId);
  if (open.length === 1) return open[0];
  if (open.length) return open[Math.floor(rng() * open.length)];
  return null;
}

const RARITY_RANK = ["common", "fine", "rare"];

/** Weapons compare tier. Other gear compares rarity. Same rank is not lower. */
export function gradeRank(item) {
  if (!item) return null;
  if (item.tier && WEAPON_TIERS.includes(item.tier)) return WEAPON_TIERS.indexOf(item.tier);
  const rarity = RARITY_RANK.indexOf(item.rarity || "common");
  return rarity < 0 ? 0 : rarity;
}

/** True only when the bag item is gear, unlocked, and strictly below the equipped piece in that slot. */
export function isLowerGrade(item, equipped) {
  if (!item || !equipped || item.locked) return false;
  if (!SLOTS.includes(item.slot) || item.slot !== equipped.slot) return false;
  const next = gradeRank(item);
  const have = gradeRank(equipped);
  if (next == null || have == null) return false;
  const itemTier = !!(item.tier && WEAPON_TIERS.includes(item.tier));
  const equippedTier = !!(equipped.tier && WEAPON_TIERS.includes(equipped.tier));
  if (itemTier !== equippedTier) return false;
  return next < have;
}

/** Next lower native tier that has this class's weapon. God uses any of their weapons. */
export function classWeaponForTier(classId, tier) {
  const start = Math.max(0, DROP_TIERS.indexOf(tier));
  for (let i = start; i < DROP_TIERS.length; i += 1) {
    const step = DROP_TIERS[i];
    if (step === "god") {
      const any = ITEMS.find((item) => item.slot === "weapon" && item.classId === classId);
      if (any) return { template: any, tier: "god" };
      continue;
    }
    const match = ITEMS.find((item) => item.slot === "weapon" && item.classId === classId && item.tier === step);
    if (match) return { template: match, tier: step };
  }
  return null;
}

function giveDrop(player, derived, rng, emit, bonus = 0) {
  const zone = ZONE_BY_ID.get(player.zoneId);
  const table = [];
  for (const item of ITEM_BY_ID.values()) {
    if (item.zone === zone?.id) table.push(item);
  }
  if (!table.length) return;
  const chance = Math.min(0.72, 0.16 + bonus + derived.goldFind * 0.35 + derived.luk * 0.001);
  if (rng() > chance) return;
  let template = retargetDrop(table[Math.floor(rng() * table.length)], table, player.classId, rng);
  let forcedTier;
  if (!template) {
    const fallen = classWeaponForTier(player.classId, rollWeaponTier(rng));
    if (!fallen) return;
    template = fallen.template;
    forcedTier = fallen.tier;
  }
  const roll = rng();
  const rareChance = 0.045 + derived.luk * 0.0008;
  const fineChance = 0.18;
  let rarity = "common";
  if (roll < rareChance) rarity = "rare";
  else if (roll < rareChance + fineChance) rarity = "fine";
  const tier = template.slot === "weapon" ? (forcedTier || rollWeaponTier(rng)) : undefined;
  const item = makeItem(template, rarity, rng, tier);
  const equipped = player.equipment?.[item.slot];
  if (player.autoSellLower && isLowerGrade(item, equipped)) {
    const gold = sellValue(item);
    player.gold += gold;
    emit?.({ type: "autosell", name: item.name, gold, slot: item.slot });
    return;
  }
  if (item.tier === "god") {
    emit?.({ type: "god", name: item.name, tier: item.tier, weaponId: item.weaponId, who: player.name });
  }
  if (player.inventory.length >= MAX_INV) {
    const gold = sellValue(item);
    player.gold += gold;
    emit?.({ type: "overflow", name: item.name, rarity: item.rarity, gold, tier: item.tier || null });
  } else {
    player.inventory.push(item);
    emit?.({ type: "loot", name: item.name, rarity: item.rarity, tier: item.tier || null });
  }
}

export function rewardKill(player, source, rng, emit) {
  const derived = derive(player);
  const gold = Math.max(1, Math.round(source.gold * (1 + derived.goldFind)));
  const xp = source.xp;
  player.lifetime.kills += 1;
  player.gold += gold;
  grantXp(player, xp, emit);
  const after = derive(player);
  player.hp = Math.min(after.maxHp, player.hp + Math.round(after.maxHp * 0.08));
  emit?.({
    type: "kill",
    name: source.name,
    xp,
    gold,
    level: player.level,
    x: source.x,
    y: source.y,
    elite: !!source.elite,
  });
  giveDrop(player, after, rng, emit, source.elite ? 0.28 : 0);
}

export function playerDamage(player, mob, spec, rng) {
  return rollDamage(player, derive(player), mob, spec, rng);
}

export function monsterDamage(player, mob, rng) {
  const derived = derive(player);
  return Math.max(1, Math.round((mob.atk - derived.def * 0.42) * (0.92 + rng() * 0.16)));
}

export function sufferHit(player, amount, name, emit) {
  player.hp -= amount;
  setPose(player, "hit");
  emit?.({ type: "hit", who: "you", amount, crit: false, name, skill: null, x: player.body?.x, y: player.body?.y });
  if (player.hp <= 0) {
    player.hp = 0;
    player.combat.down = 2400;
    player.combat.monster = null;
    setPose(player, "down");
    emit?.({ type: "down" });
    return true;
  }
  return false;
}

function defeatMonster(player, derived, rng, emit) {
  const monster = player.combat.monster;
  player.combat.monster = null;
  player.combat.respawn = 900;
  player.combat.attackAcc = 0;
  player.combat.monsterAcc = 0;
  rewardKill(player, monster, rng, emit);
  void derived;
}

function strike(player, derived, hit, rng, emit, skillName) {
  const monster = player.combat.monster;
  if (!monster || monster.hp <= 0) return;
  const damage = rollDamage(player, derived, monster, hit, rng);
  monster.hp -= damage.amount;
  setPose(player, skillName ? "skill" : "attack");
  emit?.({
    type: "hit",
    who: "foe",
    amount: damage.amount,
    crit: damage.crit,
    name: monster.name,
    skill: skillName,
  });
  if (monster.hp <= 0) defeatMonster(player, derived, rng, emit);
}

function monsterStrike(player, derived, rng, emit) {
  const monster = player.combat.monster;
  if (!monster) return;
  const amount = monsterDamage(player, monster, rng);
  sufferHit(player, amount, monster.name, emit);
  void derived;
}

export function tick(player, dt, rng = Math.random, emit = null) {
  if (!player.classId) return;
  if (player.zoneId === "house" || ZONE_BY_ID.get(player.zoneId)?.safe) return;
  const combat = player.combat;
  if (combat.down > 0) {
    combat.down -= dt;
    if (combat.down <= 0) {
      combat.down = 0;
      player.hp = derive(player).maxHp;
      combat.monster = null;
      combat.respawn = 700;
      setPose(player, "idle");
    }
    return;
  }

  const derived = derive(player);
  if (player.hp > derived.maxHp) player.hp = derived.maxHp;
  player.hp = Math.min(derived.maxHp, player.hp + derived.maxHp * 0.012 * (dt / 1000));

  if (!combat.monster) {
    combat.respawn -= dt;
    if (combat.respawn <= 0) {
      spawnMonster(player);
      emit?.({ type: "spawn", name: combat.monster.name });
    }
    return;
  }

  combat.attackAcc += dt;
  while (combat.monster && combat.attackAcc >= derived.interval) {
    combat.attackAcc -= derived.interval;
    strike(player, derived, { mult: 1 }, rng, emit, null);
  }

  const skill = activeSkill(player);
  const loadout = player.classId ? migrateLoadout(player).filter(Boolean) : [];
  if (skill && combat.monster && loadout.length && (player.cool?.skill || 0) <= 0) {
    combat.skillCds ||= {};
    for (const id of loadout) combat.skillCds[id] = Math.max(0, (combat.skillCds[id] || 0) - dt);
    for (const id of loadout) {
      if (!combat.monster || (combat.skillCds[id] || 0) > 0) continue;
      combat.skillCds[id] = skill.cd;
      for (const hit of skill.hits) {
        if (!combat.monster) break;
        strike(player, derived, hit, rng, emit, skill.name);
      }
      setPose(player, "skill", id);
      break;
    }
  } else if (!skill) {
    combat.skillAcc = 0;
  }

  if (!combat.monster) return;
  combat.monsterAcc += dt;
  const interval = combat.monster.interval;
  while (combat.monster && player.hp > 0 && combat.monsterAcc >= interval) {
    combat.monsterAcc -= interval;
    monsterStrike(player, derived, rng, emit);
  }
}

export function advance(player, ms, rng, emit, step = 200) {
  let left = Math.max(0, ms);
  let guard = 0;
  while (left > 0 && guard < 250000) {
    const dt = Math.min(step, left);
    tick(player, dt, rng, emit);
    left -= dt;
    guard += 1;
  }
}

export function applyOffline(player, now, rng = Math.random) {
  const elapsed = Math.max(0, now - (player.lastSimAt || now));
  player.lastSimAt = now;
  if (!player.classId || elapsed < 8000) return null;
  const span = Math.min(elapsed, OFFLINE_CAP_MS);
  const summary = {
    ms: span,
    capped: elapsed > OFFLINE_CAP_MS,
    xp: 0,
    gold: 0,
    kills: 0,
    levels: 0,
    items: [],
    itemCount: 0,
    startLevel: player.level,
    endLevel: player.level,
  };
  const killsBefore = player.lifetime.kills || 0;
  advance(player, span, rng, (event) => {
    if (event.type === "kill") {
      summary.xp += event.xp;
      summary.gold += event.gold;
    } else if (event.type === "god") {
      summary.gods = summary.gods || [];
      summary.gods.push(event.name);
    } else if (event.type === "autosell") {
      summary.autoSold = summary.autoSold || { count: 0, gold: 0 };
      summary.autoSold.count += 1;
      summary.autoSold.gold += event.gold;
    } else if (event.type === "overflow" || event.type === "loot") {
      if (event.type === "overflow") summary.gold += event.gold;
      summary.itemCount += 1;
      if (summary.items.length < 8) {
        summary.items.push({
          name: event.type === "overflow" ? `${event.name} (sold)` : event.name,
          rarity: event.rarity,
        });
      }
    }
  }, 200);
  summary.kills = (player.lifetime.kills || 0) - killsBefore;
  summary.endLevel = player.level;
  summary.levels = player.level - summary.startLevel;
  if (summary.kills <= 0 && summary.xp <= 0 && summary.items.length === 0) return null;
  return summary;
}

function grantTrainingWeapon(player) {
  if (player.equipment?.weapon) return;
  if ((player.inventory || []).some((item) => item && item.slot === "weapon")) return;
  const found = classWeaponForTier(player.classId, "starter");
  if (!found?.template) return;
  player.equipment.weapon = makeItem(found.template, "common", Math.random, "starter");
}

function parkWeapon(player) {
  const weapon = player.equipment.weapon;
  if (weapon?.classId && weapon.classId !== player.classId) {
    player.inventory.push(weapon);
    player.equipment.weapon = null;
  }
}

export function choosePath(player, classId) {
  const cls = CLASSES[classId];
  if (!cls) return fail("Unknown path.");
  ensurePaths(player);
  if (player.classId === classId) return fail("You already walk that path.");
  const previous = player.classId || null;
  if (player.classId) saveActive(player);
  const path = player.paths[classId] || freshPath(classId);
  player.classId = classId;
  player.level = Math.max(1, Math.floor(path.level || 1));
  player.xp = player.level >= MAX_LEVEL ? 0 : Math.max(0, Math.floor(path.xp || 0));
  player.stats = { ...cls.base, points: 0, ...(path.stats || {}) };
  player.skills = { ...(path.skills || {}) };
  player.skillPoints = Math.max(0, Math.floor(path.skillPoints ?? 1));
  player.loadout = Array.isArray(path.loadout) ? path.loadout.slice() : null;
  player.effectId = path.effectId || null;
  parkWeapon(player);
  if (!previous) grantTrainingWeapon(player);
  player.hp = derive(player).maxHp;
  player.combat = freshCombat();
  migrateLoadout(player);
  if (player.autoHunt == null) player.autoHunt = true;
  ensureBody(player);
  setPose(player, "idle");
  saveActive(player);
  return ok({ from: previous, to: classId });
}

export function allocate(player, stat, amount) {
  if (!player.classId) return fail("Pick a path first.");
  if (!STAT_KEYS.includes(stat)) return fail("Unknown stat.");
  const n = Math.floor(amount);
  if (!(n > 0)) return fail("Add at least one point.");
  const spend = Math.min(n, player.stats.points);
  if (spend <= 0) return fail("No stat points.");
  return preserveHp(player, () => {
    player.stats[stat] += spend;
    player.stats.points -= spend;
    saveActive(player);
    return ok();
  });
}

export function upgradeSkill(player, skillId) {
  if (!player.classId) return fail("Pick a path first.");
  const known = (CLASS_SKILLS[player.classId] || []).some((skill) => skill.id === skillId);
  if (!known) return fail("That skill isn't on your path.");
  const rank = player.skills[skillId] || 0;
  if (rank >= 10) return fail("That skill is maxed.");
  if (player.skillPoints < 1) return fail("No skill points.");
  return preserveHp(player, () => {
    player.skills[skillId] = rank + 1;
    player.skillPoints -= 1;
    saveActive(player);
    return ok();
  });
}

export function retrain(player) {
  if (!player.classId) return fail("Pick a path first.");
  const cost = 50 * player.level;
  if (player.gold < cost) return fail(`Need ${cost} gleams to retrain.`);
  const cls = CLASSES[player.classId];
  player.gold -= cost;
  const earned = (player.level - 1) * 5;
  player.stats = { ...cls.base, points: earned };
  player.hp = derive(player).maxHp;
  saveActive(player);
  return ok();
}

const FRIEND_CAP = 100;
const PENDING_CAP = 50;
const REQUEST_GAP_MS = 8000;
const TELEPORT_COOLDOWN_MS = 30000;

function socialList(rows, cap = FRIEND_CAP) {
  if (!Array.isArray(rows)) return [];
  const seen = new Set();
  const out = [];
  for (const row of rows) {
    if (!row || typeof row.nameKey !== "string" || seen.has(row.nameKey)) continue;
    seen.add(row.nameKey);
    out.push({
      nameKey: row.nameKey,
      name: typeof row.name === "string" && row.name ? row.name : row.nameKey,
      at: Math.max(0, Math.floor(row.at || row.since || 0)),
      since: Math.max(0, Math.floor(row.since || row.at || 0)),
    });
    if (out.length >= cap) break;
  }
  return out;
}

function ensureSocial(player) {
  const social = player.social && typeof player.social === "object" ? player.social : {};
  player.social = {
    friends: socialList(social.friends, FRIEND_CAP),
    incoming: socialList(social.incoming, PENDING_CAP),
    outgoing: socialList(social.outgoing, PENDING_CAP),
    lastRequestAt: Math.max(0, Math.floor(social.lastRequestAt || 0)),
    teleportAt: Math.max(0, Math.floor(social.teleportAt || 0)),
  };
}

function dropLink(list, nameKey) {
  return list.filter((row) => row.nameKey !== nameKey);
}

function linkFriends(a, b) {
  const now = Date.now();
  a.social.incoming = dropLink(a.social.incoming, b.nameKey);
  a.social.outgoing = dropLink(a.social.outgoing, b.nameKey);
  b.social.incoming = dropLink(b.social.incoming, a.nameKey);
  b.social.outgoing = dropLink(b.social.outgoing, a.nameKey);
  if (!a.social.friends.some((row) => row.nameKey === b.nameKey)) {
    a.social.friends.push({ nameKey: b.nameKey, name: b.name, since: now });
  }
  if (!b.social.friends.some((row) => row.nameKey === a.nameKey)) {
    b.social.friends.push({ nameKey: a.nameKey, name: a.name, since: now });
  }
}

export function requestFriend(player, target) {
  ensureSocial(player);
  if (!target?.nameKey) return fail("No hero by that name.");
  if (target.nameKey === player.nameKey) return fail("You can't add yourself.");
  if (!target.classId) return fail("That hero hasn't chosen a path yet.");
  ensureSocial(target);
  if (player.social.friends.some((row) => row.nameKey === target.nameKey)) return fail("You're already friends.");
  if (player.social.incoming.some((row) => row.nameKey === target.nameKey)) {
    if (player.social.friends.length >= FRIEND_CAP || target.social.friends.length >= FRIEND_CAP) {
      return fail("A friend list is full.");
    }
    linkFriends(player, target);
    return ok({ accepted: true, name: target.name, nameKey: target.nameKey });
  }
  const now = Date.now();
  if (now - player.social.lastRequestAt < REQUEST_GAP_MS) return fail("Wait a moment before another request.");
  if (player.social.outgoing.some((row) => row.nameKey === target.nameKey)) return fail("That request is already out.");
  if (player.social.friends.length >= FRIEND_CAP) return fail("Your friend list is full.");
  if (player.social.outgoing.length >= PENDING_CAP) return fail("Too many requests are waiting.");
  if (target.social.friends.length >= FRIEND_CAP || target.social.incoming.length >= PENDING_CAP) {
    return fail("Their friend list is full.");
  }
  player.social.lastRequestAt = now;
  player.social.outgoing.push({ nameKey: target.nameKey, name: target.name, at: now });
  target.social.incoming.push({ nameKey: player.nameKey, name: player.name, at: now });
  return ok({ requested: true, name: target.name, nameKey: target.nameKey });
}

export function finishAnswer(player, target, accept) {
  ensureSocial(player);
  ensureSocial(target);
  if (!player.social.incoming.some((row) => row.nameKey === target.nameKey)) return fail("That request isn't waiting.");
  if (!accept) {
    player.social.incoming = dropLink(player.social.incoming, target.nameKey);
    target.social.outgoing = dropLink(target.social.outgoing, player.nameKey);
    return ok({ declined: true, name: target.name, nameKey: target.nameKey });
  }
  if (player.social.friends.length >= FRIEND_CAP || target.social.friends.length >= FRIEND_CAP) {
    return fail("A friend list is full.");
  }
  linkFriends(player, target);
  return ok({ accepted: true, name: target.name, nameKey: target.nameKey });
}

export function cancelRequest(player, target) {
  ensureSocial(player);
  if (!target?.nameKey) return fail("No hero by that name.");
  ensureSocial(target);
  if (!player.social.outgoing.some((row) => row.nameKey === target.nameKey)) return fail("That request isn't out.");
  player.social.outgoing = dropLink(player.social.outgoing, target.nameKey);
  target.social.incoming = dropLink(target.social.incoming, player.nameKey);
  return ok({ cancelled: true, name: target.name, nameKey: target.nameKey });
}

export function removeFriend(player, target) {
  ensureSocial(player);
  if (!target?.nameKey) return fail("No hero by that name.");
  if (!player.social.friends.some((row) => row.nameKey === target.nameKey)) return fail("They aren't on your list.");
  player.social.friends = dropLink(player.social.friends, target.nameKey);
  ensureSocial(target);
  target.social.friends = dropLink(target.social.friends, player.nameKey);
  return ok({ removed: true, name: target.name, nameKey: target.nameKey });
}

export function friendTeleport(player, target, online) {
  ensureSocial(player);
  if (!target?.nameKey) return fail("No hero by that name.");
  if (!player.social.friends.some((row) => row.nameKey === target.nameKey)) return fail("They aren't on your list.");
  if (!online) return fail("They're offline right now.");
  const zone = ZONE_BY_ID.get(target.zoneId);
  if (!zone) return fail("That grove isn't on the map.");
  if (player.level < zone.minLevel) return fail(`Reach level ${zone.minLevel} before visiting ${zone.name}.`);
  const now = Date.now();
  const wait = TELEPORT_COOLDOWN_MS - (now - (player.social.teleportAt || 0));
  if (wait > 0) return fail(`Teleport is resting. Try again in ${Math.ceil(wait / 1000)}s.`);
  const moved = travel(player, zone.id);
  if (!moved.ok) return moved;
  if (player.body && target.body) {
    player.body.x = Math.max(8, (target.body.x || 40) - 40);
    player.body.y = target.body.y;
    player.body.vx = 0;
    player.body.vy = 0;
  }
  player.social.teleportAt = now;
  return ok({ zoneId: zone.id, zoneName: zone.name });
}

export function socialView(player, presence = null) {
  ensureSocial(player);
  const get = presence?.get || (() => null);
  const online = presence?.online || (() => false);
  const rowFor = (entry) => {
    const other = get(entry.nameKey);
    const zone = other ? ZONE_BY_ID.get(other.zoneId) : null;
    return {
      name: other?.name || entry.name,
      nameKey: entry.nameKey,
      playerNumber: typeof presence?.number === "function" ? presence.number(entry.nameKey) : null,
      online: online(entry.nameKey),
      level: other ? overallLevel(other) : 1,
      classLevel: other?.level || 1,
      className: other?.classId ? (CLASSES[other.classId]?.name || "") : "",
      zoneName: zone?.name || "Away",
    };
  };
  return {
    incoming: player.social.incoming.map((entry) => ({
      name: entry.name,
      nameKey: entry.nameKey,
      playerNumber: typeof presence?.number === "function" ? presence.number(entry.nameKey) : null,
    })),
    outgoing: player.social.outgoing.map((entry) => ({
      name: entry.name,
      nameKey: entry.nameKey,
      playerNumber: typeof presence?.number === "function" ? presence.number(entry.nameKey) : null,
    })),
    friends: player.social.friends.map(rowFor),
  };
}

export function travel(player, zoneId) {
  const zone = ZONE_BY_ID.get(zoneId);
  if (!zone) return fail("Unknown grove.");
  if (player.level < zone.minLevel) return fail(`Reach level ${zone.minLevel} first.`);
  if (player.zoneId === zoneId) return ok();
  if (zoneId === "guild" && player.zoneId !== "guild") player.returnZone = player.zoneId;
  player.zoneId = zoneId;
  player.houseOwner = null;
  player.combat.monster = null;
  player.combat.respawn = 500;
  player.combat.attackAcc = 0;
  player.combat.monsterAcc = 0;
  player.hp = derive(player).maxHp;
  player.body = null;
  ensureBody(player);
  setPose(player, "idle");
  return ok();
}

export function buy(player, templateId, rng = Math.random) {
  const template = ITEM_BY_ID.get(templateId);
  if (!template) return fail("That isn't in the shop.");
  if (template.zone !== player.zoneId) return fail("That isn't sold in this grove.");
  if (template.classId && template.classId !== player.classId) return fail("That weapon doesn't fit your path.");
  if (player.inventory.length >= MAX_INV) return fail("Hands full — sell something first.");
  if (player.gold < template.price) return fail("Not enough gleams.");
  player.gold -= template.price;
  const item = makeItem(template, "common", rng);
  player.inventory.push(item);
  return ok({ item });
}

export function equip(player, uid) {
  const index = player.inventory.findIndex((item) => item.uid === uid);
  if (index < 0) return fail("You don't have that.");
  const item = player.inventory[index];
  if (!SLOTS.includes(item.slot)) return fail("That doesn't fit anywhere.");
  if (item.classId && item.classId !== player.classId) return fail("That doesn't fit your path.");
  if (item.slot === "weapon" && !weaponOwned(player, item)) return fail("That weapon isn't yours to wield.");
  return preserveHp(player, () => {
    player.inventory.splice(index, 1);
    const previous = player.equipment[item.slot];
    if (previous) player.inventory.push(previous);
    player.equipment[item.slot] = item;
    return ok();
  });
}

export function unequip(player, slot) {
  if (!SLOTS.includes(slot)) return fail("Unknown slot.");
  const item = player.equipment[slot];
  if (!item) return fail("Nothing there.");
  if (player.inventory.length >= MAX_INV) return fail("Hands full — sell something first.");
  return preserveHp(player, () => {
    player.equipment[slot] = null;
    player.inventory.push(item);
    return ok();
  });
}

export function sell(player, uid) {
  for (const slot of SLOTS) {
    if (player.equipment[slot]?.uid === uid) return fail("Unequip it before selling.");
  }
  const index = player.inventory.findIndex((item) => item.uid === uid);
  if (index < 0) return fail("You don't have that.");
  if (player.inventory[index].locked) return fail("That item is locked.");
  const [item] = player.inventory.splice(index, 1);
  const gold = sellValue(item);
  player.gold += gold;
  return ok({ gold });
}

export function setAutoSell(player, on) {
  player.autoSellLower = on === true;
  return ok();
}

export function toggleLock(player, uid) {
  const worn = SLOTS.map((slot) => player.equipment[slot]).find((item) => item?.uid === uid);
  const carried = player.inventory.find((item) => item.uid === uid);
  const item = worn || carried;
  if (!item) return fail("You don't have that.");
  item.locked = !item.locked;
  return ok({ locked: !!item.locked });
}

export function sellLowerGrade(player) {
  const keep = [];
  let count = 0;
  let gold = 0;
  for (const item of player.inventory) {
    const equipped = SLOTS.includes(item?.slot) ? player.equipment[item.slot] : null;
    if (isLowerGrade(item, equipped)) {
      gold += sellValue(item);
      count += 1;
    } else {
      keep.push(item);
    }
  }
  if (!count) return fail("Nothing lower grade to sell.");
  player.inventory = keep;
  player.gold += gold;
  return ok({ sold: { count, gold, source: "button" } });
}

function shopFor(player) {
  const rows = [];
  for (const item of ITEM_BY_ID.values()) {
    if (item.zone !== player.zoneId) continue;
    if (item.classId && item.classId !== player.classId) continue;
    rows.push({
      id: item.id,
      name: item.name,
      slot: item.slot,
      price: item.price,
      classId: item.classId,
      blurb: statLine(item),
    });
  }
  return rows;
}

export function viewPlayer(player, presence = null) {
  const derived = player.classId ? derive(player) : null;
  return {
    name: player.name,
    id: player.nameKey,
    classId: player.classId,
    bodyId: resolveBodyId(player),
    level: overallLevel(player),
    classLevel: player.level,
    className: player.classId ? CLASSES[player.classId].name : "",
    maxed: player.level >= MAX_LEVEL,
    paths: player.classId ? classView(player) : [],
    xp: player.level >= MAX_LEVEL ? 0 : player.xp,
    xpNext: player.level >= MAX_LEVEL ? 0 : xpToNext(player.level),
    gold: player.gold,
    zoneId: player.zoneId,
    houseOwner: player.zoneId === "house" ? (player.houseOwner || player.nameKey) : null,
    returnZone: player.returnZone || "clover",
    hp: Math.max(0, Math.round(player.hp)),
    maxHp: derived ? derived.maxHp : 1,
    stats: { ...player.stats },
    derived: derived
      ? {
          atk: Math.round(derived.atk),
          matk: Math.round(derived.matk),
          def: Math.round(derived.def),
          crit: Math.round(derived.crit * 1000) / 10,
          interval: Math.round(derived.interval),
          goldFind: Math.round(derived.goldFind * 100),
          power: derived.power,
        }
      : null,
    skillPoints: player.skillPoints,
    skills: player.classId ? skillCards(player) : [],
    equipment: player.equipment,
    inventory: player.inventory,
    lifetimeKills: player.lifetime.kills || 0,
    shop: player.classId ? shopFor(player) : [],
    mainStat: player.classId ? CLASSES[player.classId].main : null,
    switchCost: 0,
    retrainCost: player.classId ? 50 * player.level : 0,
    tip: player.classId ? CLASSES[player.classId].tip : "",
    autoHunt: player.autoHunt !== false,
    autoSellLower: player.autoSellLower === true,
    look: player.classId ? resolveLook(player) : null,
    lookChosen: !!player.look,
    social: socialView(player, presence),
    effectId: resolveEffect(player)?.id || null,
    loadout: player.classId ? loadoutView(player) : [],
  };
}

function loadoutView(player, withCool) {
  const list = effectChoices(player.classId);
  const slots = migrateLoadout(player);
  const stats = activeSkill(player);
  const cd = stats?.cd || 1;
  return slots.map((id, index) => {
    const skill = list.find((row) => row.id === id);
    const left = id ? Math.max(0, player.cool?.slots?.[id] || 0) : 0;
    return {
      slot: index + 1,
      id: id || null,
      name: skill?.name || "",
      cd,
      left: withCool ? left : 0,
      charge: id ? Math.max(0, Math.min(1, 1 - left / cd)) : 1,
      ready: !!id && left <= 0 && !!stats,
    };
  });
}

export function viewCombatant(player) {
  const derived = derive(player);
  const monster = player.combat?.monster;
  const skill = activeSkill(player);
  if (player.classId) ensureBody(player);
  const body = player.body;
  const skillLeft = player.cool?.skill || 0;
  const swingLeft = player.cool?.swing || 0;
  const loadout = player.classId ? loadoutView(player, true) : [];
  const shown = loadout.find((row) => row.id) || null;
  return {
    id: player.nameKey,
    name: player.name,
    level: overallLevel(player),
    classLevel: player.level,
    className: CLASSES[player.classId]?.name || "",
    maxed: player.level >= MAX_LEVEL,
    classId: player.classId,
    bodyId: resolveBodyId(player),
    zoneId: player.zoneId,
    houseOwner: player.zoneId === "house" ? (player.houseOwner || player.nameKey) : null,
    hp: Math.max(0, Math.round(player.hp)),
    maxHp: derived.maxHp,
    gold: player.gold,
    xp: player.level >= MAX_LEVEL ? 0 : player.xp,
    xpNext: player.level >= MAX_LEVEL ? 0 : xpToNext(player.level),
    pose: player.pose,
    weaponRarity: player.equipment.weapon?.rarity || null,
    weapon: heldWeapon(player),
    bubble: player.bubble && player.bubble.until > Date.now() ? player.bubble.text : null,
    x: body?.x ?? 40,
    y: body?.y ?? 400,
    vx: body?.vx ?? 0,
    vy: body?.vy ?? 0,
    facing: body?.facing ?? 1,
    onGround: !!body?.onGround,
    onLadder: !!body?.onLadder,
    look: resolveLook(player),
    worn: {
      hat: !!player.equipment?.hat,
      top: !!player.equipment?.top,
      shoes: !!player.equipment?.shoes,
    },
    auto: player.autoHunt !== false,
    loadout,
    skill: skill && shown
      ? {
          name: shown.name,
          charge: (player.cool?.skill || 0) > 0 ? Math.max(0, Math.min(1, 1 - skillLeft / skill.cd)) : shown.charge,
          ready: shown.ready && skillLeft <= 0,
        }
      : null,
    swinging: swingLeft > Math.max(0, (skill ? 0 : derived.interval) - 180),
    monster: monster
      ? {
          name: monster.name,
          kind: monster.kind,
          hp: Math.max(0, Math.round(monster.hp)),
          maxHp: monster.maxHp,
        }
      : null,
  };
}

export function leaderboard(players, onlineKeys, youKey) {
  const rows = [];
  for (const player of players) {
    if (!player.classId) continue;
    rows.push({
      name: player.name,
      nameKey: player.nameKey,
      level: overallLevel(player),
      classLevel: player.level,
      xp: player.xp,
      classId: player.classId,
      online: onlineKeys.has(player.nameKey),
    });
  }
  rows.sort((a, b) => b.level - a.level || b.classLevel - a.classLevel || b.xp - a.xp || a.name.localeCompare(b.name));
  const top = rows.slice(0, 20).map((row, index) => ({ ...row, rank: index + 1 }));
  const youIndex = rows.findIndex((row) => row.nameKey === youKey);
  const you = youIndex >= 0 ? { rank: youIndex + 1, level: rows[youIndex].level, classLevel: rows[youIndex].classLevel, xp: rows[youIndex].xp } : null;
  return {
    top: top.map(({ nameKey, ...rest }) => rest),
    you,
  };
}

export { catalog, xpToNext };
