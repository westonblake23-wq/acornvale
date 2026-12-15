/** Wide side-view groves. Combat maps are 3600px; the Guild Hall stays 720. */

function plat(x, y, w) {
  return { x, y, w, h: 18 };
}

function rope(x, y, h) {
  return { x, y, w: 16, h };
}

export const COMBAT_WORLD_W = 3600;

/** Upper platforms are about twice as long as the old 210–300px shelves. */
const SHELVES = [
  plat(120, 372, 640),
  plat(360, 230, 480),
  plat(980, 332, 640),
  plat(1720, 360, 540),
  plat(1680, 188, 620),
  plat(2396, 176, 520),
  plat(2500, 286, 640),
  plat(3220, 340, 320),
];

const LADDERS = [
  rope(280, 372, 114),
  rope(520, 230, 142),
  rope(1200, 332, 154),
  rope(1900, 188, 172),
  rope(2700, 286, 200),
  rope(3340, 340, 146),
];

// Live fights use these points. Offline progress still fights one grove monster
// at a time in sim.js, so more spawns do not multiply idle gold or XP.
const SPAWN_POINTS = [
  { x: 200, feet: 486 },
  { x: 700, feet: 486 },
  { x: 1200, feet: 486 },
  { x: 1600, feet: 486 },
  { x: 250, feet: 372 },
  { x: 450, feet: 372 },
  { x: 680, feet: 372 },
  { x: 450, feet: 230 },
  { x: 720, feet: 230 },
  { x: 1100, feet: 332 },
  { x: 1280, feet: 332 },
  { x: 1450, feet: 332 },
  { x: 1580, feet: 332 },
  { x: 1850, feet: 360 },
  { x: 2050, feet: 360 },
  { x: 1780, feet: 188 },
  { x: 2000, feet: 188 },
  { x: 2200, feet: 188 },
  { x: 2500, feet: 176 },
  { x: 2750, feet: 176 },
  { x: 2620, feet: 286 },
  { x: 2900, feet: 286 },
  { x: 3320, feet: 340 },
  { x: 3460, feet: 340 },
];

function shifted(x, shift, span) {
  return Math.max(16, Math.min(COMBAT_WORLD_W - span - 16, x + shift));
}

function grove({ shift = 0, bossFeet, bossX, kinds, portals = [] }) {
  const platforms = [
    plat(0, 486, COMBAT_WORLD_W),
    ...SHELVES.map((platform) => plat(shifted(platform.x, shift, platform.w), platform.y, platform.w)),
  ];
  const ladders = LADDERS.map((ladder) => ({ ...ladder, x: shifted(ladder.x, shift, ladder.w) }));
  const spawns = SPAWN_POINTS.map((point, index) => ({
    kind: kinds[index % kinds.length],
    x: shifted(point.x, shift, 28),
    feet: point.feet,
  }));
  return {
    w: COMBAT_WORLD_W,
    h: 560,
    platforms,
    ladders,
    spawn: { x: 36 + shift, y: 446 },
    boss: { x: shifted(bossX, shift, 40), feet: bossFeet },
    spawns,
    portals,
  };
}

function hall() {
  return {
    w: 720,
    h: 560,
    platforms: [plat(0, 486, 720)],
    ladders: [],
    spawn: { x: 86, y: 446 },
    spawns: [],
    portals: [{ id: "out", x: 16, y: 392, w: 58, h: 94, to: "clover", label: "Way out" }],
    npcs: [
      // The Stylist stands on the left side of the Class Master, in front of the round window bay.
      // Its right edge (332) stays clear of the shoji door painted on the wall (about x 339-461),
      // and its left edge stays clear of the quest board and the way-out door.
      { id: "stylist", name: "Stylist", x: 156, y: 360, w: 176, h: 126 },
      { id: "class-master", name: "Class Master", x: 448, y: 360, w: 176, h: 126 },
    ],
  };
}

/** Bare player house. Same footprint as the Guild Hall. The client paints the room. */
export const HOUSE_LAYOUT = {
  w: 720,
  h: 560,
  grid: 8,
  storageSlots: 48,
  floor: { x0: 24, y0: 300, x1: 696, y1: 478 },
  wall: { x0: 104, y0: 88, x1: 640, y1: 268 },
  chest: { x: 248, y: 406, w: 84, h: 72 },
  door: { x: 16, y: 392, w: 64, h: 94 },
};

export function houseMap() {
  const box = HOUSE_LAYOUT;
  return {
    w: box.w,
    h: box.h,
    platforms: [plat(0, 486, box.w)],
    ladders: [],
    spawn: { x: 120, y: 446 },
    spawns: [],
    portals: [{ id: "out", x: box.door.x, y: box.door.y, w: box.door.w, h: box.door.h, to: "clover", label: "Way out" }],
    npcs: [],
    chest: { id: "storage", ...box.chest },
  };
}

export const MAPS = {
  guild: hall(),
  clover: grove({
    bossX: 1200,
    bossFeet: 332,
    portals: [],
    kinds: ["puffhopper", "shrinepup", "petalbit", "blossombee"],
  }),
  orchard: grove({
    shift: 20,
    bossX: 1900,
    bossFeet: 188,
    kinds: ["pipkin", "twigling", "bounceapple", "lanternwisp"],
  }),
  hollow: grove({
    shift: -10,
    bossX: 2700,
    bossFeet: 286,
    kinds: ["coalgrin", "ashmite", "hopcinder", "emberbat"],
  }),
  glass: grove({
    shift: 30,
    bossX: 1800,
    bossFeet: 188,
    kinds: ["shardpip", "bellmarsh", "skipflake", "frostmoth"],
  }),
  spire: grove({
    bossX: 2600,
    bossFeet: 176,
    kinds: ["moonmite", "nightbell", "starhopper", "glimwraith"],
  }),
};

export const WORLD_NAMES = {
  guild: "The Guild Hall",
  clover: "Clover Crossing",
  orchard: "Lantern Orchard",
  hollow: "Ember Hollow",
  glass: "Glassmarsh",
  spire: "Moonspire",
};

const PARALLAX = [
  { id: "sky", space: "viewport", factor: 0, note: "Vertical gradient locked to the screen." },
  { id: "clouds", space: "viewport", factor: 0, note: "A few clouds drawn in screen space. The Guild Hall has none." },
  { id: "petals", space: "viewport", factor: 0, note: "Weather bits in screen space. The Guild Hall has none." },
  { id: "scenery", space: "world", factor: 1, note: "Trees, the gate, and lanterns scroll one to one with the ground." },
  { id: "platforms", space: "world", factor: 1, note: "The slabs the hero stands on." },
];

export function worldLayouts() {
  return Object.entries(MAPS).map(([id, map]) => ({
    id,
    name: WORLD_NAMES[id] || id,
    width: map.w,
    height: map.h,
    groundY: 486,
    groundHeight: 18,
    camera: {
      viewportWidth: 390,
      viewportHeight: 480,
      anchorX: 0.46,
      anchorY: 0.58,
      note: "Phone playfield. The camera keeps the hero near 46% across and 58% down the view.",
    },
    platforms: map.platforms.map((platform) => ({
      x: platform.x,
      y: platform.y,
      width: platform.w,
      height: platform.h,
    })),
    ladders: map.ladders.map((ladder) => ({
      x: ladder.x,
      y: ladder.y,
      width: ladder.w,
      height: ladder.h,
    })),
    portals: (map.portals || []).map((portal) => ({
      id: portal.id,
      x: portal.x,
      y: portal.y,
      width: portal.w,
      height: portal.h,
      to: portal.to,
      label: portal.label,
    })),
    spawns: (map.spawns || []).map((spawn) => ({ kind: spawn.kind, x: spawn.x, feet: spawn.feet })),
    parallax: PARALLAX,
  }));
}

function platformCovers(platform, x, feet) {
  return x >= platform.x - 8 && x <= platform.x + platform.w + 8 && Math.abs(platform.y - feet) <= 8;
}

export function mapLinks(map) {
  const ladders = map.ladders.map((ladder) => {
    const x = ladder.x + ladder.w / 2;
    const top = map.platforms.findIndex((platform) => platformCovers(platform, x, ladder.y));
    const bottom = map.platforms.findIndex((platform) => platformCovers(platform, x, ladder.y + ladder.h));
    return { top, bottom };
  });
  const seen = new Set([0]);
  const pending = [0];
  while (pending.length) {
    const index = pending.pop();
    for (const link of ladders) {
      const next = link.bottom === index ? link.top : link.top === index ? link.bottom : -1;
      if (next >= 0 && !seen.has(next)) {
        seen.add(next);
        pending.push(next);
      }
    }
    for (let other = 0; other < map.platforms.length; other += 1) {
      if (seen.has(other)) continue;
      const a = map.platforms[index];
      const b = map.platforms[other];
      if (Math.abs(a.y - b.y) > 30) continue;
      const gap = a.x + a.w < b.x ? b.x - (a.x + a.w) : b.x + b.w < a.x ? a.x - (b.x + b.w) : 0;
      if (gap >= 0 && gap < 120) {
        seen.add(other);
        pending.push(other);
      }
    }
  }
  const spawnsOnGround = (map.spawns || []).every((spawn) => map.platforms.some((platform) => platformCovers(platform, spawn.x, spawn.feet)));
  const bossOnGround = !map.boss || map.platforms.some((platform) => platformCovers(platform, map.boss.x, map.boss.feet));
  return {
    ladders,
    reachable: seen.size,
    platforms: map.platforms.length,
    spawnsOnGround,
    bossOnGround,
  };
}

export function publicMaps() {
  const out = {};
  for (const [id, map] of Object.entries(MAPS)) {
    out[id] = {
      w: map.w,
      h: map.h,
      platforms: map.platforms,
      ladders: map.ladders,
      spawn: map.spawn,
      portals: map.portals || [],
      npcs: map.npcs || [],
    };
  }
  const home = houseMap();
  out.house = {
    w: home.w,
    h: home.h,
    platforms: home.platforms,
    ladders: home.ladders,
    spawn: home.spawn,
    portals: home.portals,
    npcs: [],
    chest: home.chest,
  };
  return out;
}
