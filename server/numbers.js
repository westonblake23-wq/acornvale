/** Visible player numbers start at 1001 and only move forward. */
export const PLAYER_NUMBER_START = 1001;

export function readPlayerNumber(value) {
  const n = typeof value === "number" ? value : (typeof value === "string" && /^\d+$/.test(value.trim()) ? Number(value.trim()) : NaN);
  if (!Number.isInteger(n) || n < 1) return null;
  return n;
}

/**
 * Fill in missing numbers in created order. An existing unique number is left
 * alone. A duplicate keeps the earliest account and the other is treated as missing.
 */
export function assignMissingPlayerNumbers(accounts) {
  const ordered = [...accounts].sort((a, b) => {
    const created = (a.createdAt || 0) - (b.createdAt || 0);
    if (created) return created;
    return String(a.usernameKey || "").localeCompare(String(b.usernameKey || ""));
  });
  const seen = new Set();
  const missing = [];
  let changed = false;
  for (const account of ordered) {
    const n = readPlayerNumber(account.playerNumber);
    if (n && !seen.has(n)) {
      if (account.playerNumber !== n) {
        account.playerNumber = n;
        changed = true;
      }
      seen.add(n);
      continue;
    }
    if (account.playerNumber != null) changed = true;
    account.playerNumber = null;
    missing.push(account);
  }
  let next = PLAYER_NUMBER_START;
  if (seen.size) next = Math.max(PLAYER_NUMBER_START, Math.max(...seen) + 1);
  for (const account of missing) {
    while (seen.has(next)) next += 1;
    account.playerNumber = next;
    seen.add(next);
    next += 1;
    changed = true;
  }
  while (seen.has(next)) next += 1;
  return { next, changed };
}
