/** Pure filtering for the dev give-item list. No DOM. */

export const CLASS_ORDER = ["warrior", "mage", "archer", "thief"];
export const CLASS_LABEL = {
  warrior: "Warrior",
  mage: "Mage",
  archer: "Archer",
  thief: "Thief",
};
export const GRADE_ORDER = ["starter", "mid", "rare", "epic", "god", "common", "fine"];
export const GEAR_RARITIES = ["common", "fine", "rare"];

const CLASS_RANK = Object.fromEntries(CLASS_ORDER.map((id, index) => [id, index]));
const GRADE_RANK = Object.fromEntries(GRADE_ORDER.map((id, index) => [id, index]));

export function classLabel(classId) {
  return CLASS_LABEL[classId] || "Any";
}

/** One row per weapon tier, and one row per gear rarity, so grade filters have something to match. */
export function devRows(items) {
  const rows = [];
  for (const item of items || []) {
    if (!item?.id || !item.slot) continue;
    if (item.slot === "weapon") {
      rows.push({
        id: item.id,
        name: item.name,
        slot: item.slot,
        classId: item.classId || null,
        grade: item.tier || "starter",
      });
      continue;
    }
    for (const rarity of GEAR_RARITIES) {
      rows.push({
        id: item.id,
        name: item.name,
        slot: item.slot,
        classId: item.classId || null,
        grade: rarity,
      });
    }
  }
  rows.sort(compareDevRows);
  return rows;
}

export function compareDevRows(a, b) {
  const classDelta = (CLASS_RANK[a.classId] ?? CLASS_ORDER.length) - (CLASS_RANK[b.classId] ?? CLASS_ORDER.length);
  if (classDelta) return classDelta;
  const gradeDelta = (GRADE_RANK[a.grade] ?? 99) - (GRADE_RANK[b.grade] ?? 99);
  if (gradeDelta) return gradeDelta;
  return String(a.name).localeCompare(String(b.name));
}

export function filterDevRows(rows, filters = {}) {
  const query = String(filters.query || "").trim().toLowerCase();
  const classId = filters.classId || "all";
  const grade = filters.grade || "all";
  const slot = filters.slot || "all";
  return rows.filter((row) => {
    if (classId === "none" && row.classId) return false;
    if (classId !== "all" && classId !== "none" && row.classId !== classId) return false;
    if (grade !== "all" && row.grade !== grade) return false;
    if (slot !== "all" && row.slot !== slot) return false;
    if (!query) return true;
    const hay = [row.name, row.id, row.slot, row.grade, classLabel(row.classId)].join(" ").toLowerCase();
    return hay.includes(query);
  });
}
