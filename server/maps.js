/** Wide side-view groves: layered platforms, ladders, gaps. */

function plat(x, y, w) {
  return { x, y, w, h: 18 };
}

function rope(x, y, h) {
  return { x, y, w: 16, h };
}

function grove({ shift = 0, spawnFeet, bossFeet, bossX, spawns }) {
  const platforms = [
    plat(0, 486, 440),
    plat(550, 486, 520),
    plat(1180, 486, 500),
    plat(1780, 486, 620),
    plat(160, 372, 250),
    plat(690, 332, 300),
    plat(1140, 360, 230),
    plat(1540, 286, 280),
    plat(1960, 340, 240),
    plat(360, 230, 210),
    plat(920, 188, 250),
    plat(1480, 176, 230),
  ].map((platform) => ({ ...platform, x: platform.x + shift }));
  const ladders = [
    rope(250, 372, 114),
    rope(780, 332, 154),
    rope(1040, 188, 172),
    rope(1620, 286, 200),
    rope(430, 230, 142),
  ].map((ladder) => ({ ...ladder, x: ladder.x + shift }));
  return {
    w: 2400,
    h: 560,
    platforms,
    ladders,
    spawn: { x: 36 + shift, y: spawnFeet - 40 },
    boss: { x: bossX + shift, feet: bossFeet },
    spawns: spawns.map((spawn) => ({ ...spawn, x: spawn.x + shift })),
  };
}

export const MAPS = {
  clover: grove({
    spawnFeet: 486,
    bossX: 760,
    bossFeet: 332,
    spawns: [
      { kind: "puffhopper", x: 120, feet: 486 },
      { kind: "shrinepup", x: 280, feet: 486 },
      { kind: "petalbit", x: 220, feet: 372 },
      { kind: "blossombee", x: 430, feet: 230 },
      { kind: "puffhopper", x: 760, feet: 332 },
      { kind: "petalbit", x: 980, feet: 486 },
      { kind: "blossombee", x: 1280, feet: 360 },
      { kind: "shrinepup", x: 1900, feet: 486 },
    ],
  }),
  orchard: grove({
    shift: 20,
    spawnFeet: 486,
    bossX: 980,
    bossFeet: 188,
    spawns: [
      { kind: "pipkin", x: 140, feet: 486 },
      { kind: "twigling", x: 320, feet: 486 },
      { kind: "bounceapple", x: 240, feet: 372 },
      { kind: "lanternwisp", x: 480, feet: 230 },
      { kind: "pipkin", x: 820, feet: 332 },
      { kind: "lanternwisp", x: 1100, feet: 360 },
      { kind: "bounceapple", x: 1500, feet: 486 },
      { kind: "twigling", x: 2000, feet: 340 },
    ],
  }),
  hollow: grove({
    shift: -10,
    spawnFeet: 486,
    bossX: 1600,
    bossFeet: 286,
    spawns: [
      { kind: "coalgrin", x: 150, feet: 486 },
      { kind: "ashmite", x: 340, feet: 486 },
      { kind: "hopcinder", x: 210, feet: 372 },
      { kind: "emberbat", x: 450, feet: 230 },
      { kind: "coalgrin", x: 860, feet: 332 },
      { kind: "emberbat", x: 1240, feet: 360 },
      { kind: "hopcinder", x: 1500, feet: 486 },
      { kind: "ashmite", x: 2050, feet: 486 },
    ],
  }),
  glass: grove({
    shift: 30,
    spawnFeet: 486,
    bossX: 1000,
    bossFeet: 188,
    spawns: [
      { kind: "shardpip", x: 130, feet: 486 },
      { kind: "bellmarsh", x: 300, feet: 486 },
      { kind: "skipflake", x: 230, feet: 372 },
      { kind: "frostmoth", x: 460, feet: 230 },
      { kind: "shardpip", x: 800, feet: 332 },
      { kind: "frostmoth", x: 1220, feet: 360 },
      { kind: "skipflake", x: 1680, feet: 286 },
      { kind: "bellmarsh", x: 1980, feet: 486 },
    ],
  }),
  spire: grove({
    shift: 0,
    spawnFeet: 486,
    bossX: 1560,
    bossFeet: 176,
    spawns: [
      { kind: "moonmite", x: 160, feet: 486 },
      { kind: "nightbell", x: 330, feet: 486 },
      { kind: "starhopper", x: 240, feet: 372 },
      { kind: "glimwraith", x: 470, feet: 230 },
      { kind: "moonmite", x: 840, feet: 332 },
      { kind: "glimwraith", x: 1200, feet: 360 },
      { kind: "starhopper", x: 1700, feet: 286 },
      { kind: "nightbell", x: 2050, feet: 486 },
    ],
  }),
};

export function publicMaps() {
  const out = {};
  for (const [id, map] of Object.entries(MAPS)) {
    out[id] = {
      w: map.w,
      h: map.h,
      platforms: map.platforms,
      ladders: map.ladders,
      spawn: map.spawn,
    };
  }
  return out;
}
