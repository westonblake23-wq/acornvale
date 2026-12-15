// Permanent hero body per account + weapon layer per class.
//
// Every account can keep one body (bodyId: warrior | mage | archer | thief) chosen at character creation.
// Switching class at the Class Master only changes the class, so only the weapon and its attack moves change.
// A save without bodyId (every player before this field existed) reads as the hero's current class body,
// so nobody's look changes. bodyId is never written back for those players: the fallback happens at read time.
//
// BODY_LAYERS is the client feature flag. While it is false the renderer ignores bodyId completely and draws
// exactly as before (each class's painted pack, weapon painted into the frames).

export const BODY_IDS = Object.freeze(["warrior", "mage", "archer", "thief"]);

/** Off until Art's weaponless bodies + weapon layers and effs's hand anchors are in. */
export const BODY_LAYERS = false;

/** A valid body id (lower-case class-style id), or null. */
export function cleanBodyId(raw) {
  if (typeof raw !== "string") return null;
  const id = raw.trim().toLowerCase();
  return BODY_IDS.includes(id) ? id : null;
}

/**
 * The body a hero shows: its saved bodyId when valid, else its current class (the look it has today).
 * Read-only: never writes to the player.
 */
export function resolveBodyId(player) {
  const saved = cleanBodyId(player?.bodyId);
  if (saved) return saved;
  return cleanBodyId(player?.classId);
}

/**
 * Registration input. Missing / null / "" means "not chosen" (ok, nothing stored).
 * Anything else must be one of BODY_IDS.
 */
export function parseBodyChoice(raw) {
  if (raw === undefined || raw === null || raw === "") return { ok: true, bodyId: null };
  const id = cleanBodyId(raw);
  return id ? { ok: true, bodyId: id } : { ok: false, bodyId: null };
}

// ---------------------------------------------------------------------------------------------------
// Future art hooks (all inert while BODY_LAYERS is false).
//
// 1. Weaponless body packs (Art): same layout as today's /heroes/<class>/ pack, in a NEW folder so the
//    current atlases stay untouched:
//      /heroes/bodies/<bodyId>/manifest.json + body.webp, mask.webp, mask2.webp, hair.webp
//    manifest.json keeps today's fields (character, fps, canvas [512,512], foot_anchor [256,492], scale,
//    customization, keys { name: { rect: [x,y,w,h], trim: [x,y] } }, animations { clip: { frames: [{ key, affine }] } })
//    and adds the hand anchors below.
//
// 2. Hand anchors (effs): one entry per drawing key, in that key's own canvas px, facing right, before any
//    frame affine (the renderer applies the frame's affine, mirror and scale the same way it places the body):
//      manifest.hands = {
//        "<key name, e.g. walk_s2>": {
//          "front": { "x": 300, "y": 330, "angle": 0.4, "behind": false },   // main weapon hand
//          "back":  { "x": 212, "y": 336, "angle": 2.1, "behind": true }     // optional: off hand (thief daggers, bow grip)
//        }
//      }
//    x/y: canvas px. angle: radians, clockwise on screen, 0 = weapon pointing straight right. behind: draw the
//    weapon under the body. A key without an entry falls back to the clip's first key, then draws no weapon.
//
// 3. Weapon layers (Art): one sprite per weapon, drawn facing right with its grip at "grip":
//      /heroes/weapons/<classId>/<tier>.png      tier = starter | mid | rare | epic | god
//      /heroes/weapons/manifest.json = {
//        "<classId>": { "<tier>": { "file": "<classId>/<tier>.png", "grip": [x, y], "hand": "front",
//                                   "offhand": { "file": "...", "grip": [x, y], "hand": "back" } } }
//      }
//    grip is the sprite px that lands on the hand anchor. The layer is rotated by the anchor's angle.
// ---------------------------------------------------------------------------------------------------

export const BODY_PACK_ROOT = "/heroes/bodies";
export const WEAPON_LAYER_ROOT = "/heroes/weapons";

export function bodyPackUrl(bodyId) {
  const id = cleanBodyId(bodyId);
  return id ? BODY_PACK_ROOT + "/" + id : null;
}

/** Which body pack and which weapon a hero uses. With the flag off this is always today's pairing (body = class). */
export function layerChoice(hero, enabled = BODY_LAYERS) {
  const classId = cleanBodyId(hero?.classId);
  if (!enabled) return { bodyId: classId, weaponClassId: classId, layered: false };
  return { bodyId: cleanBodyId(hero?.bodyId) || classId, weaponClassId: classId, layered: true };
}

const finite = (v) => typeof v === "number" && Number.isFinite(v);

/** Validate one hand entry; returns a normalized { x, y, angle, behind } or null. */
export function readHand(entry) {
  if (!entry || typeof entry !== "object" || !finite(entry.x) || !finite(entry.y)) return null;
  return { x: entry.x, y: entry.y, angle: finite(entry.angle) ? entry.angle : 0, behind: entry.behind === true };
}

/** Hand anchors for a drawing key from a weaponless body manifest (see format above), or null when absent. */
export function handAnchorFor(manifest, key, clip) {
  const hands = manifest?.hands;
  if (!hands || typeof hands !== "object") return null;
  let row = hands[key];
  if (!row && clip) {
    const first = manifest.animations?.[clip]?.frames?.[0]?.key;
    if (first) row = hands[first];
  }
  if (!row) return null;
  const front = readHand(row.front || row);
  const back = readHand(row.back);
  if (!front && !back) return null;
  return { front, back };
}

const weaponPacks = {};

/** TODO(art): load /heroes/weapons/manifest.json + sprites once they exist. Until then resolves false. */
export function preloadWeaponLayers() {
  return Promise.resolve(false);
}

export function weaponLayerFor(weaponClassId, tier) {
  const cls = cleanBodyId(weaponClassId);
  const pack = cls && weaponPacks[cls];
  return (pack && pack[tier || "starter"]) || null;
}

/**
 * TODO(art + effs): draw the class weapon sprite at the body's hand anchor for this frame.
 * Stub: draws nothing and returns false until weapon layers and hand anchors exist.
 * ctx is already in the body's local frame (feet at 0,0, facing right), as paintFrames draws.
 */
export function drawWeaponLayer(ctx, spec = {}) {
  void ctx;
  const layer = weaponLayerFor(spec.weaponClassId, spec.tier);
  const anchor = spec.anchor;
  if (!layer || !anchor) return false;
  // TODO: translate to anchor.front (x, y), rotate by anchor.front.angle, draw layer image with -grip offset.
  return false;
}
