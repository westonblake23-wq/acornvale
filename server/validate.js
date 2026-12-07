export function cleanName(raw) {
  if (typeof raw !== "string") return null;
  const name = raw.trim();
  if (!/^[A-Za-z][A-Za-z0-9_]{1,15}$/.test(name)) return null;
  return name;
}

export function cleanPin(raw) {
  if (typeof raw !== "string" || !/^\d{4}$/.test(raw)) return null;
  return raw;
}

export function cleanChat(raw) {
  if (typeof raw !== "string") return "";
  return raw.replace(/[\u0000-\u001F]/g, " ").replace(/\s+/g, " ").trim().slice(0, 140);
}

export function cleanId(raw) {
  if (typeof raw !== "string" || raw.length > 40) return null;
  if (!/^[a-z0-9-]+$/.test(raw)) return null;
  return raw;
}
