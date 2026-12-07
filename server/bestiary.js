/** Original grove monsters. The first entry of each grove is the offline-hunt staple. */

export const GROVE_MOBS = {
  clover: [
    { kind: "puffhopper", name: "Puffhopper", role: "walk", hp: 78, atk: 6, def: 1, xp: 18, gold: 7, interval: 1700 },
    { kind: "petalbit", name: "Petalbit", role: "jump", hp: 54, atk: 5, def: 0, xp: 14, gold: 6, interval: 1500 },
    { kind: "blossombee", name: "Blossombee", role: "fly", hp: 46, atk: 7, def: 0, xp: 16, gold: 8, interval: 1400 },
    { kind: "shrinepup", name: "Shrinepup", role: "walk", hp: 110, atk: 8, def: 3, xp: 22, gold: 9, interval: 1800 },
    { kind: "bloomkeeper", name: "Bloom Keeper", role: "jump", elite: true, hp: 340, atk: 12, def: 5, xp: 110, gold: 48, interval: 1300 },
  ],
  orchard: [
    { kind: "pipkin", name: "Pipkin", role: "walk", hp: 300, atk: 22, def: 12, xp: 58, gold: 24, interval: 1600 },
    { kind: "lanternwisp", name: "Lanternwisp", role: "fly", hp: 180, atk: 20, def: 6, xp: 48, gold: 22, interval: 1400 },
    { kind: "bounceapple", name: "Bounceapple", role: "jump", hp: 240, atk: 24, def: 8, xp: 52, gold: 20, interval: 1500 },
    { kind: "twigling", name: "Twigling", role: "walk", hp: 360, atk: 18, def: 14, xp: 60, gold: 26, interval: 1700 },
    { kind: "grovelantern", name: "Grove Lantern", role: "fly", elite: true, hp: 980, atk: 36, def: 16, xp: 240, gold: 90, interval: 1200 },
  ],
  hollow: [
    { kind: "coalgrin", name: "Coalgrin", role: "walk", hp: 1050, atk: 52, def: 32, xp: 155, gold: 62, interval: 1550 },
    { kind: "emberbat", name: "Emberbat", role: "fly", hp: 720, atk: 48, def: 18, xp: 130, gold: 54, interval: 1300 },
    { kind: "hopcinder", name: "Hopcinder", role: "jump", hp: 880, atk: 56, def: 24, xp: 145, gold: 58, interval: 1450 },
    { kind: "ashmite", name: "Ashmite", role: "walk", hp: 1280, atk: 44, def: 36, xp: 160, gold: 66, interval: 1700 },
    { kind: "magmamiko", name: "Magma Miko", role: "walk", elite: true, hp: 3200, atk: 78, def: 40, xp: 520, gold: 180, interval: 1200 },
  ],
  glass: [
    { kind: "shardpip", name: "Shardpip", role: "walk", hp: 2900, atk: 105, def: 64, xp: 370, gold: 145, interval: 1500 },
    { kind: "frostmoth", name: "Frostmoth", role: "fly", hp: 2100, atk: 96, def: 40, xp: 320, gold: 130, interval: 1300 },
    { kind: "skipflake", name: "Skipflake", role: "jump", hp: 2400, atk: 110, def: 48, xp: 340, gold: 136, interval: 1400 },
    { kind: "bellmarsh", name: "Bellmarsh", role: "walk", hp: 3400, atk: 92, def: 70, xp: 390, gold: 150, interval: 1650 },
    { kind: "shrinefox", name: "Shrine Fox", role: "jump", elite: true, hp: 8200, atk: 150, def: 78, xp: 1100, gold: 420, interval: 1200 },
  ],
  spire: [
    { kind: "moonmite", name: "Moonmite", role: "walk", hp: 7600, atk: 198, def: 125, xp: 820, gold: 310, interval: 1450 },
    { kind: "glimwraith", name: "Glimwraith", role: "fly", hp: 5400, atk: 180, def: 80, xp: 700, gold: 280, interval: 1250 },
    { kind: "starhopper", name: "Starhopper", role: "jump", hp: 6200, atk: 190, def: 96, xp: 760, gold: 290, interval: 1350 },
    { kind: "nightbell", name: "Nightbell", role: "walk", hp: 8800, atk: 170, def: 130, xp: 860, gold: 330, interval: 1600 },
    { kind: "mooncrown", name: "Moon Crown", role: "fly", elite: true, hp: 18000, atk: 260, def: 140, xp: 2400, gold: 900, interval: 1100 },
  ],
};

export function mobByKind(zoneId, kind) {
  const list = GROVE_MOBS[zoneId] || GROVE_MOBS.clover;
  return list.find((mob) => mob.kind === kind) || list[0];
}
