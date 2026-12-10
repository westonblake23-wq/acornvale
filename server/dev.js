import { godWeaponRecord, ITEM_BY_ID, ITEMS, MAX_INV, RARITY, TIER_STAT_SCALE, WEAPON_TIERS } from "./content.js";
import { makeItem } from "./sim.js";

const ok = (extra = {}) => ({ ok: true, ...extra });
const fail = (error) => ({ ok: false, error });

export const BAN_MAX_MINUTES = 30 * 24 * 60;

export function devAccountIds(raw = process.env.DEV_ACCOUNT_IDS || "") {
  if (typeof raw !== "string" || !raw.trim()) return [];
  return raw.split(",").map((part) => part.trim()).filter(Boolean);
}

function devToken(token) {
  const numbered = /^#?(\d+)$/.exec(token);
  if (numbered) return { kind: "number", value: Number(numbered[1]) };
  return { kind: "id", value: token };
}

/** Role comes from the stored account id or player number, never from a display name or a client flag. */
export function isDevAccount(account, ids = devAccountIds()) {
  if (!account || typeof account.id !== "string" || !account.id) return false;
  if (account.role === "dev") return true;
  const list = Array.isArray(ids) ? ids : [...ids];
  for (const token of list) {
    const parsed = devToken(String(token).trim());
    if (parsed.kind === "number") {
      if (account.playerNumber === parsed.value) return true;
      continue;
    }
    if (parsed.value === account.id) return true;
  }
  return false;
}

export const RESET_WINDOW_MS = 60 * 1000;
export const RESET_MAX = 10;

/** Ten password resets per minute for one account. `hits` is that account's recent timestamps. */
export function takeResetSlot(hits, now = Date.now(), windowMs = RESET_WINDOW_MS, max = RESET_MAX) {
  const recent = (Array.isArray(hits) ? hits : []).filter((at) => now - at < windowMs);
  if (recent.length >= max) return { ok: false, hits: recent };
  recent.push(now);
  return { ok: true, hits: recent };
}

export function cleanReason(raw) {
  if (typeof raw !== "string") return "";
  return raw.replace(/[\u0000-\u001F]/g, " ").replace(/\s+/g, " ").trim().slice(0, 140);
}

export function parseDuration(minutes, now) {
  if (minutes == null || minutes === "") return ok({ until: null });
  const n = typeof minutes === "number" ? minutes : Number(String(minutes).trim());
  if (!Number.isFinite(n)) return fail("Duration needs to be minutes, or empty for permanent.");
  if (n <= 0) return ok({ until: null });
  const capped = Math.min(BAN_MAX_MINUTES, Math.floor(n));
  return ok({ until: now + capped * 60 * 1000 });
}

export function liveBan(ban, now = Date.now()) {
  if (!ban) return null;
  if (ban.until && ban.until <= now) return null;
  return ban;
}

export function banText(ban, now = Date.now()) {
  const live = liveBan(ban, now);
  if (!live) return "";
  const why = live.reason ? ` Reason: ${live.reason}` : "";
  if (!live.until) return `You are banned from Acornvale.${why}`;
  const mins = Math.max(1, Math.ceil((live.until - now) / 60000));
  const unit = mins === 1 ? "minute" : "minutes";
  return `You are banned from Acornvale for ${mins} more ${unit}.${why}`;
}

export function spawnItem(player, templateId, tier, qty, rarity = "common") {
  const god = godWeaponRecord(templateId);
  let template = god
    ? ITEMS.find((item) => item.slot === "weapon" && item.classId === god.classId && item.tier === "epic")
      || ITEMS.find((item) => item.slot === "weapon" && item.classId === god.classId)
    : ITEM_BY_ID.get(templateId);
  const useTier = god ? "god" : tier;
  if (!template) return fail("That item isn't in the codex.");
  if (!WEAPON_TIERS.includes(useTier)) return fail("Unknown tier.");
  const useRarity = template.slot === "weapon" ? "common" : (RARITY[rarity] ? rarity : "common");
  const n = Math.floor(Number(qty));
  if (!Number.isFinite(n) || n < 1 || n > MAX_INV) return fail(`Quantity needs to be between 1 and ${MAX_INV}.`);
  if (player.inventory.length + n > MAX_INV) return fail("Not enough room in the bag.");
  const scale = TIER_STAT_SCALE[useTier] || 1;
  const made = [];
  for (let i = 0; i < n; i += 1) {
    const item = makeItem(template, useRarity, Math.random, template.slot === "weapon" ? useTier : undefined);
    if (item.slot !== "weapon" && scale !== 1) {
      item.tier = tier;
      for (const key of ["atk", "matk", "def", "hp", "str", "dex", "int", "luk"]) {
        if (item[key]) item[key] = Math.max(1, Math.round(item[key] * scale));
      }
    }
    made.push(item);
  }
  player.inventory.push(...made);
  return ok({ items: made });
}
