/** Original Acornvale bestiary, groves, and gear. No borrowed names. */

import { HOUSE_LAYOUT, publicMaps } from "./maps.js";

export const CLASS_MAX_LEVEL = 126;
export const MAX_LEVEL = CLASS_MAX_LEVEL;
export const MAX_INV = 24;
export const OFFLINE_CAP_MS = 12 * 60 * 60 * 1000;
export const SLOTS = ["weapon", "hat", "top", "shoes", "charm"];

export const RARITY = {
  common: { label: "Common", mult: 1 },
  fine: { label: "Fine", mult: 1.4 },
  rare: { label: "Rare", mult: 1.9 },
};

export const WEAPON_TIERS = ["starter", "mid", "rare", "epic", "god"];

// One place for every weapon-tier drop rate. Checked best-first on a single rng() roll.
// god is 0.0000001% (p = 1e-9). Raise it here if scythes should show up more often.
export const TIER_DROP_RATES = {
  god: 1e-9,
  epic: 0.012,
  rare: 0.07,
  mid: 0.2,
};

export const TIER_STAT_SCALE = {
  starter: 1,
  mid: 1.22,
  rare: 1.5,
  epic: 1.9,
  god: 2.85,
};

export const ZONE_WEAPON_TIER = {
  clover: "starter",
  orchard: "mid",
  hollow: "rare",
  glass: "epic",
  spire: "epic",
};

export const GOD_WEAPONS = {
  warrior: { id: "god-scythe", name: "God Scythe" },
  thief: { id: "god-daggers", name: "Twin Blood Daggers" },
  mage: { id: "god-staff", name: "God Staff" },
  archer: { id: "heavenly-bow", name: "Heavenly Bow" },
};

// Flavour when an item does not set its own element. Anything else is none.
export const WEAPON_ELEMENT = {
  "briar-saber": "nature",
  "orchard-staff": "nature",
  "pip-bow": "nature",
  "orchard-knife": "nature",
  "cinder-fang": "fire",
  "ember-rod": "fire",
  "frost-brand": "ice",
  "glass-spire": "ice",
  "ice-recurve": "ice",
  "glass-stiletto": "ice",
  "shade-dagger": "shadow",
  "night-star": "shadow",
  "moon-bow": "shadow",
};

export function rollWeaponTier(rng = Math.random) {
  const roll = rng();
  if (!(roll >= 0) || roll >= 1) return "starter";
  let cursor = 0;
  for (const tier of ["god", "epic", "rare", "mid"]) {
    const rate = TIER_DROP_RATES[tier];
    if (typeof rate !== "number" || !(rate > 0)) continue;
    cursor += rate;
    if (roll < cursor) return tier;
  }
  return "starter";
}

export const CLASSES = {
  warrior: {
    id: "warrior",
    name: "Warrior",
    title: "Bladebrand",
    blurb: "Big swings, a thick tunic, and the last one standing.",
    tip: "Strength fattens your hits and your health.",
    color: "#e25b45",
    hair: "#4a3428",
    skin: "#ffe1c4",
    main: "str",
    base: { str: 14, dex: 5, int: 4, luk: 4 },
    baseInterval: 980,
  },
  mage: {
    id: "mage",
    name: "Mage",
    title: "Sparkweaver",
    blurb: "Turns pocket lint and starlight into loud magic.",
    tip: "Intelligence feeds your spells.",
    color: "#5b7cfa",
    hair: "#6a4c93",
    skin: "#ffe1c4",
    main: "int",
    base: { str: 4, dex: 5, int: 14, luk: 5 },
    baseInterval: 1040,
  },
  archer: {
    id: "archer",
    name: "Archer",
    title: "Bowstring",
    blurb: "Quick hands, quiet feet, and a very full quiver.",
    tip: "Dexterity speeds the bow and sharpens each shot.",
    color: "#3aaa6a",
    hair: "#8a4b2f",
    skin: "#ffe1c4",
    main: "dex",
    base: { str: 5, dex: 14, int: 4, luk: 4 },
    baseInterval: 840,
  },
  thief: {
    id: "thief",
    name: "Thief",
    title: "Nightpocket",
    blurb: "Finds the soft spot, and the coin purse, every time.",
    tip: "Luck brings crits and extra gleams. Dexterity helps the blade.",
    color: "#9b59d0",
    hair: "#2c2430",
    skin: "#ffe1c4",
    main: "luk",
    base: { str: 5, dex: 8, int: 4, luk: 12 },
    baseInterval: 860,
  },
};

export const CLASS_SKILLS = {
  warrior: [
    { id: "cleave", name: "Cleave", kind: "active", desc: "A heavy swing that fires on its own." },
    { id: "fortitude", name: "Fortitude", kind: "passive", desc: "More health and a sturdier stance." },
  ],
  mage: [
    { id: "arc", name: "Arc Burst", kind: "active", desc: "A crack of light that jumps ahead of your staff." },
    { id: "flow", name: "Starflow", kind: "passive", desc: "A steadier current of magic." },
  ],
  archer: [
    { id: "volley", name: "Volley", kind: "active", desc: "Three arrows, one breath." },
    { id: "keen", name: "Keen Eye", kind: "passive", desc: "Sharper crits and a quicker draw." },
  ],
  thief: [
    { id: "stab", name: "Shadow Stab", kind: "active", desc: "A mean little poke with lucky aim." },
    { id: "pocket", name: "Deep Pockets", kind: "passive", desc: "More gleams, and a knack for crits." },
  ],
};

export const ZONES = [
  {
    id: "guild",
    name: "The Guild Hall",
    minLevel: 1,
    threat: 0,
    safe: true,
    blurb: "A low-beamed hall. The hearth is loud and nobody is here to fight.",
    sky: ["#24160f", "#5c3424"],
    hill: "#3a2418",
    ground: "#6a4128",
    accent: "#ffb15a",
    monster: {
      kind: "none",
      name: "None",
      hp: 1,
      atk: 0,
      def: 0,
      xp: 0,
      gold: 0,
      interval: 99999,
    },
  },
  {
    id: "clover",
    name: "Clover Crossing",
    minLevel: 1,
    threat: 48,
    blurb: "A sunny path where the grass is taller than your boots.",
    sky: ["#7ecbff", "#d9f7c4"],
    hill: "#67b86d",
    ground: "#3d9a45",
    accent: "#f2d56b",
    monster: {
      kind: "puffhopper",
      name: "Puffhopper",
      hp: 78,
      atk: 6,
      def: 1,
      xp: 18,
      gold: 7,
      interval: 1700,
    },
  },
  {
    id: "orchard",
    name: "Lantern Orchard",
    minLevel: 8,
    threat: 140,
    blurb: "Lanterns in the branches, and fruit that learned to kick.",
    sky: ["#f2b85a", "#ffe6b0"],
    hill: "#d4893a",
    ground: "#c46a32",
    accent: "#ffe08a",
    monster: {
      kind: "pipkin",
      name: "Pipkin",
      hp: 300,
      atk: 22,
      def: 12,
      xp: 58,
      gold: 24,
      interval: 1600,
    },
  },
  {
    id: "hollow",
    name: "Ember Hollow",
    minLevel: 18,
    threat: 300,
    blurb: "A warm cave that hums, and rocks with opinions.",
    sky: ["#3a2a44", "#6b3a38"],
    hill: "#4a342c",
    ground: "#2c221c",
    accent: "#ff7a3c",
    monster: {
      kind: "coalgrin",
      name: "Coalgrin",
      hp: 1050,
      atk: 52,
      def: 32,
      xp: 155,
      gold: 62,
      interval: 1550,
    },
  },
  {
    id: "glass",
    name: "Glassmarsh",
    minLevel: 30,
    threat: 580,
    blurb: "Frozen reeds, bright ice, and creatures that chime when they hop.",
    sky: ["#c5ecff", "#f4fbff"],
    hill: "#9fd0e8",
    ground: "#d7f1fb",
    accent: "#7ec8ff",
    monster: {
      kind: "shardpip",
      name: "Shardpip",
      hp: 2900,
      atk: 105,
      def: 64,
      xp: 370,
      gold: 145,
      interval: 1500,
    },
  },
  {
    id: "spire",
    name: "Moonspire",
    minLevel: 42,
    threat: 1020,
    blurb: "A night stair of floating stones under a huge, friendly moon.",
    sky: ["#141033", "#3a2d78"],
    hill: "#2a2158",
    ground: "#3a2a6a",
    accent: "#f0d78c",
    monster: {
      kind: "glimwraith",
      name: "Glimwraith",
      hp: 7600,
      atk: 198,
      def: 125,
      xp: 820,
      gold: 310,
      interval: 1450,
    },
  },
];

function weapon(id, name, classId, zone, price, stats) {
  return {
    id,
    name,
    slot: "weapon",
    classId,
    zone,
    tier: ZONE_WEAPON_TIER[zone] || "starter",
    price,
    atk: 0,
    matk: 0,
    def: 0,
    hp: 0,
    ...stats,
  };
}

function gear(id, name, slot, zone, price, stats) {
  return {
    id,
    name,
    slot,
    classId: null,
    zone,
    price,
    atk: 0,
    matk: 0,
    def: 0,
    hp: 0,
    ...stats,
  };
}

export const ITEMS = [
  weapon("training-blade", "Training Blade", "warrior", "clover", 70, { atk: 8 }),
  weapon("briar-saber", "Briar Saber", "warrior", "orchard", 320, { atk: 20 }),
  weapon("cinder-fang", "Cinder Fang", "warrior", "hollow", 980, { atk: 40 }),
  weapon("frost-brand", "Frost Brand", "warrior", "glass", 2900, { atk: 66 }),
  weapon("star-cleaver", "Star Cleaver", "warrior", "spire", 8400, { atk: 100 }),

  weapon("petal-wand", "Petal Wand", "mage", "clover", 70, { matk: 10 }),
  weapon("orchard-staff", "Orchard Staff", "mage", "orchard", 320, { matk: 24 }),
  weapon("ember-rod", "Ember Rod", "mage", "hollow", 980, { matk: 46 }),
  weapon("glass-spire", "Glass Spire", "mage", "glass", 2900, { matk: 74 }),
  weapon("comet-baton", "Comet Baton", "mage", "spire", 8400, { matk: 112 }),

  weapon("twig-bow", "Twig Bow", "archer", "clover", 70, { atk: 7 }),
  weapon("pip-bow", "Pip Bow", "archer", "orchard", 320, { atk: 18 }),
  weapon("hollow-longbow", "Hollow Longbow", "archer", "hollow", 980, { atk: 38 }),
  weapon("ice-recurve", "Ice Recurve", "archer", "glass", 2900, { atk: 62 }),
  weapon("moon-bow", "Moon Bow", "archer", "spire", 8400, { atk: 96 }),

  weapon("pocket-pin", "Pocket Pin", "thief", "clover", 70, { atk: 7, crit: 0.02 }),
  weapon("orchard-knife", "Orchard Knife", "thief", "orchard", 320, { atk: 17, crit: 0.03 }),
  weapon("shade-dagger", "Shade Dagger", "thief", "hollow", 980, { atk: 34, crit: 0.04 }),
  weapon("glass-stiletto", "Glass Stiletto", "thief", "glass", 2900, { atk: 58, crit: 0.05 }),
  weapon("night-star", "Night Star", "thief", "spire", 8400, { atk: 90, crit: 0.06 }),

  gear("clover-cap", "Clover Cap", "hat", "clover", 55, { hp: 24, def: 1 }),
  gear("lantern-hat", "Lantern Hat", "hat", "orchard", 260, { hp: 60, def: 4 }),
  gear("coal-helm", "Coal Helm", "hat", "hollow", 860, { hp: 120, def: 10 }),
  gear("frost-hood", "Frost Hood", "hat", "glass", 2500, { hp: 220, def: 18 }),
  gear("star-circlet", "Star Circlet", "hat", "spire", 7200, { hp: 360, def: 28, matk: 10 }),

  gear("travel-tunic", "Travel Tunic", "top", "clover", 80, { hp: 36, def: 2 }),
  gear("orchard-coat", "Orchard Coat", "top", "orchard", 340, { hp: 80, def: 7 }),
  gear("ember-mail", "Ember Mail", "top", "hollow", 1100, { hp: 160, def: 15 }),
  gear("glass-wrap", "Glass Wrap", "top", "glass", 3000, { hp: 260, def: 26 }),
  gear("spire-robe", "Spire Robe", "top", "spire", 8600, { hp: 420, def: 38 }),

  gear("soft-shoes", "Soft Shoes", "shoes", "clover", 45, { dex: 1, def: 1 }),
  gear("orchard-boots", "Orchard Boots", "shoes", "orchard", 220, { dex: 3, def: 3 }),
  gear("ember-treads", "Ember Treads", "shoes", "hollow", 760, { dex: 5, def: 6, aspd: 0.03 }),
  gear("glass-steps", "Glass Steps", "shoes", "glass", 2200, { dex: 8, def: 9, aspd: 0.04 }),
  gear("comet-boots", "Comet Boots", "shoes", "spire", 6400, { dex: 12, def: 12, aspd: 0.06 }),

  gear("lucky-button", "Lucky Button", "charm", "clover", 90, { luk: 2 }),
  gear("pip-charm", "Pip Charm", "charm", "orchard", 300, { luk: 4, goldFind: 0.05 }),
  gear("coal-heart", "Coal Heart", "charm", "hollow", 940, { str: 4, int: 4 }),
  gear("frost-bead", "Frost Bead", "charm", "glass", 2700, { luk: 8, crit: 0.03 }),
  gear("star-locket", "Star Locket", "charm", "spire", 7900, { luk: 12, goldFind: 0.12, crit: 0.04 }),
];

export const ITEM_BY_ID = new Map(ITEMS.map((item) => [item.id, item]));

/** God weapons are named drops, not shop rows. Look one up by its id. */
export function godWeaponRecord(id) {
  for (const [classId, god] of Object.entries(GOD_WEAPONS)) {
    if (god.id === id) return { id: god.id, name: god.name, classId, slot: "weapon", tier: "god" };
  }
  return null;
}
export const ZONE_BY_ID = new Map(ZONES.map((zone) => [zone.id, zone]));

export function xpToNext(level) {
  const n = Math.max(1, Math.floor(level) || 1);
  const base = Math.floor(36 + n * 24 + n * n * 3.2);
  if (n < 40) return base;
  // Past the early groves the curve steepens, so 126 stays a long chase.
  return Math.floor(base * (1 + (n - 40) * 0.045));
}

export function statLine(item) {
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
  return bits.join(" · ") || "A keepsake";
}

/** Placeholder cozy furniture. Art can drop a sprite at /img/furniture/<id>.png, or the client can draw(ctx, x, y, flip). */
export const FURNITURE = [
  { id: "tatami-rug", name: "Tatami Rug", price: 120, w: 160, h: 80, place: "floor" },
  { id: "futon", name: "Futon", price: 260, w: 120, h: 64, place: "floor" },
  { id: "kotatsu", name: "Kotatsu", price: 380, w: 96, h: 64, place: "floor" },
  { id: "hearth", name: "Hearth", price: 520, w: 80, h: 72, place: "floor" },
  { id: "bookshelf", name: "Bookshelf", price: 300, w: 56, h: 96, place: "floor" },
  { id: "pine-plant", name: "Potted Pine", price: 70, w: 40, h: 56, place: "floor" },
  { id: "floor-lantern", name: "Floor Lantern", price: 90, w: 32, h: 56, place: "floor" },
  { id: "low-table", name: "Low Table", price: 160, w: 88, h: 48, place: "floor" },
  { id: "zabuton", name: "Zabuton", price: 40, w: 40, h: 32, place: "floor" },
  { id: "bench", name: "Wooden Bench", price: 240, w: 112, h: 48, place: "floor" },
  { id: "hanging-scroll", name: "Hanging Scroll", price: 140, w: 48, h: 88, place: "wall" },
  { id: "noren", name: "Noren", price: 110, w: 80, h: 72, place: "wall" },
  { id: "wall-lantern", name: "Wall Lantern", price: 80, w: 28, h: 48, place: "wall" },
  { id: "curtains", name: "Window Curtains", price: 180, w: 112, h: 96, place: "wall" },
  { id: "wall-plant", name: "Wall Plant", price: 75, w: 36, h: 48, place: "wall" },
];

export const FURNITURE_BY_ID = new Map(FURNITURE.map((item) => [item.id, item]));

export function catalog() {
  return {
    classes: Object.values(CLASSES).map((c) => ({
      id: c.id,
      name: c.name,
      title: c.title,
      blurb: c.blurb,
      tip: c.tip,
      color: c.color,
      hair: c.hair,
      main: c.main,
    })),
    zones: ZONES.map((z) => ({
      id: z.id,
      name: z.name,
      minLevel: z.minLevel,
      blurb: z.blurb,
      monster: z.monster.name,
      kind: z.monster.kind,
      sky: z.sky,
      hill: z.hill,
      ground: z.ground,
      accent: z.accent,
      threat: z.threat,
      safe: !!z.safe,
    })),
    slots: SLOTS,
    slotLabels: {
      weapon: "Weapon",
      hat: "Hat",
      top: "Outfit",
      shoes: "Shoes",
      charm: "Charm",
    },
    maxInv: MAX_INV,
    items: [
      ...ITEMS.map((item) => ({
        id: item.id,
        name: item.name,
        slot: item.slot,
        classId: item.classId,
        tier: item.slot === "weapon" ? item.tier : null,
      })),
      ...Object.entries(GOD_WEAPONS).map(([classId, god]) => ({
        id: god.id,
        name: god.name,
        slot: "weapon",
        classId,
        tier: "god",
      })),
    ],
    rarities: Object.keys(RARITY),
    tiers: WEAPON_TIERS,
    maps: publicMaps(),
    furniture: FURNITURE.map((item) => ({ ...item })),
    house: {
      w: HOUSE_LAYOUT.w,
      h: HOUSE_LAYOUT.h,
      grid: HOUSE_LAYOUT.grid,
      storageSlots: HOUSE_LAYOUT.storageSlots,
      floor: HOUSE_LAYOUT.floor,
      wall: HOUSE_LAYOUT.wall,
      chest: HOUSE_LAYOUT.chest,
      door: HOUSE_LAYOUT.door,
    },
  };
}
