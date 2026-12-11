/** Shared furniture placement rules. The server is the authority; the phone uses the same math for the ghost. */

export function snapPoint(x, y, grid = 8) {
  const g = Math.max(1, Math.floor(Number(grid) || 8));
  const n = (value) => Math.round(Number(value) / g) * g;
  const sx = n(x);
  const sy = n(y);
  return {
    x: Number.isFinite(sx) ? sx : 0,
    y: Number.isFinite(sy) ? sy : 0,
  };
}

function overlaps(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function zoneFor(piece, layout) {
  return piece?.place === "wall" ? layout?.wall : layout?.floor;
}

export function furnitureSpot(piece, x, y, placed, layout, options = {}) {
  if (!piece || !layout) return { ok: false, x: 0, y: 0, error: "Unknown furniture." };
  const spot = snapPoint(x, y, layout.grid || 8);
  const box = { x: spot.x, y: spot.y, w: piece.w, h: piece.h };
  const zone = zoneFor(piece, layout);
  if (!zone || box.x < zone.x0 || box.y < zone.y0 || box.x + box.w > zone.x1 || box.y + box.h > zone.y1) {
    return {
      ok: false,
      x: box.x,
      y: box.y,
      error: piece.place === "wall" ? "That has to sit on the wall." : "That has to sit on the floor.",
    };
  }
  const specFor = options.specFor || (() => null);
  for (const reserved of [layout.door, layout.chest]) {
    if (reserved && overlaps(box, reserved)) return { ok: false, x: box.x, y: box.y, error: "Something is already there." };
  }
  for (const other of placed || []) {
    if (options.ignoreId && other.pieceId === options.ignoreId) continue;
    const spec = specFor(other.id) || other;
    const w = spec.w;
    const h = spec.h;
    if (!w || !h) continue;
    if (overlaps(box, { x: other.x, y: other.y, w, h })) {
      return { ok: false, x: box.x, y: box.y, error: "Something is already there." };
    }
  }
  return { ok: true, x: box.x, y: box.y, error: "" };
}

export function validOrigins(piece, placed, layout, options = {}) {
  const zone = zoneFor(piece, layout);
  if (!piece || !zone) return [];
  const grid = layout.grid || 8;
  const spots = [];
  const x0 = Math.ceil(zone.x0 / grid) * grid;
  const y0 = Math.ceil(zone.y0 / grid) * grid;
  for (let y = y0; y + piece.h <= zone.y1; y += grid) {
    for (let x = x0; x + piece.w <= zone.x1; x += grid) {
      const spot = furnitureSpot(piece, x, y, placed, layout, options);
      if (spot.ok && spot.x === x && spot.y === y) spots.push({ x, y });
    }
  }
  return spots;
}

/** Draw the placement area, grid, blocked boxes, and valid snap dots. Call once per cache. */
export function paintPlacementGuide(ctx, layout, piece, placed, options = {}) {
  if (!layout) return;
  const grid = layout.grid || 8;
  const areas = [
    { box: layout.floor, fill: "rgba(90, 190, 120, 0.16)", stroke: "rgba(150, 235, 170, 0.85)" },
    { box: layout.wall, fill: "rgba(120, 170, 230, 0.14)", stroke: "rgba(170, 205, 255, 0.8)" },
  ];
  for (const area of areas) {
    const box = area.box;
    if (!box) continue;
    const w = box.x1 - box.x0;
    const h = box.y1 - box.y0;
    ctx.fillStyle = area.fill;
    ctx.fillRect(box.x0, box.y0, w, h);
    ctx.strokeStyle = "rgba(255,255,255,0.14)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = Math.ceil(box.x0 / grid) * grid; x <= box.x1; x += grid) {
      ctx.moveTo(x + 0.5, box.y0);
      ctx.lineTo(x + 0.5, box.y1);
    }
    for (let y = Math.ceil(box.y0 / grid) * grid; y <= box.y1; y += grid) {
      ctx.moveTo(box.x0, y + 0.5);
      ctx.lineTo(box.x1, y + 0.5);
    }
    ctx.stroke();
    ctx.strokeStyle = area.stroke;
    ctx.lineWidth = 2;
    ctx.strokeRect(box.x0 + 1, box.y0 + 1, w - 2, h - 2);
  }
  ctx.fillStyle = "rgba(180, 60, 55, 0.38)";
  for (const reserved of [layout.door, layout.chest]) {
    if (reserved) ctx.fillRect(reserved.x, reserved.y, reserved.w, reserved.h);
  }
  const specFor = options.specFor || (() => null);
  for (const other of placed || []) {
    const spec = specFor(other.id);
    if (!spec) continue;
    ctx.fillStyle = "rgba(180, 50, 50, 0.28)";
    ctx.fillRect(other.x, other.y, spec.w, spec.h);
    ctx.strokeStyle = "rgba(255, 120, 110, 0.9)";
    ctx.lineWidth = 2;
    ctx.strokeRect(other.x + 1, other.y + 1, spec.w - 2, spec.h - 2);
  }
  if (!piece) return;
  ctx.fillStyle = "rgba(120, 230, 150, 0.95)";
  for (const spot of validOrigins(piece, placed, layout, options)) {
    ctx.fillRect(spot.x + 1, spot.y + 1, 6, 6);
  }
}
