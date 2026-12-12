/** Placeholder furniture. A sprite at /img/furniture/<id>.png wins; otherwise draw(ctx, x, y, flip). */

import { assetUrl } from "./asset-url.js";

const images = new Map();

function sprite(id) {
  let row = images.get(id);
  if (row) return row.ready ? row.image : null;
  row = { image: new Image(), ready: false };
  row.image.onload = () => { row.ready = row.image.naturalWidth > 0; };
  row.image.onerror = () => { row.ready = false; };
  row.image.src = assetUrl(`/img/furniture/${id}.png`);
  images.set(id, row);
  return null;
}

function flip(ctx, x, w, mirrored) {
  if (!mirrored) return;
  ctx.translate(x + w, 0);
  ctx.scale(-1, 1);
  ctx.translate(-x, 0);
}

const DRAW = {
  "tatami-rug"(ctx, x, y, w, h) {
    ctx.fillStyle = "#c4a574";
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = "#8b6844";
    ctx.strokeRect(x + 4, y + 4, w - 8, h - 8);
  },
  futon(ctx, x, y, w, h) {
    ctx.fillStyle = "#f2d6c9";
    ctx.fillRect(x, y + 10, w, h - 10);
    ctx.fillStyle = "#efe6d6";
    ctx.fillRect(x + 8, y, 36, 22);
  },
  kotatsu(ctx, x, y, w, h) {
    ctx.fillStyle = "#6b3a2a";
    ctx.fillRect(x, y, w, 14);
    ctx.fillStyle = "#c4563a";
    ctx.fillRect(x + 6, y + 14, w - 12, h - 14);
  },
  hearth(ctx, x, y, w, h) {
    ctx.fillStyle = "#5c4034";
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = "#2a1c14";
    ctx.fillRect(x + 10, y + 18, w - 20, h - 28);
    ctx.fillStyle = "#ffb15a";
    ctx.beginPath();
    ctx.arc(x + w / 2, y + h - 22, 10, 0, Math.PI * 2);
    ctx.fill();
  },
  bookshelf(ctx, x, y, w, h) {
    ctx.fillStyle = "#6b442c";
    ctx.fillRect(x, y, w, h);
    for (let row = 0; row < 4; row += 1) {
      ctx.fillStyle = row % 2 ? "#d24b4b" : "#3d6b4f";
      ctx.fillRect(x + 6, y + 8 + row * 22, w - 12, 16);
    }
  },
  "pine-plant"(ctx, x, y, w, h) {
    ctx.fillStyle = "#6b442c";
    ctx.fillRect(x + w / 2 - 8, y + h - 18, 16, 18);
    ctx.fillStyle = "#2f6b3a";
    ctx.beginPath();
    ctx.arc(x + w / 2, y + 18, 16, 0, Math.PI * 2);
    ctx.fill();
  },
  "floor-lantern"(ctx, x, y, w, h) {
    ctx.fillStyle = "#3a2a22";
    ctx.fillRect(x + w / 2 - 2, y, 4, h);
    ctx.fillStyle = "#ffb15a";
    ctx.fillRect(x + 4, y + 16, w - 8, 22);
  },
  "low-table"(ctx, x, y, w, h) {
    ctx.fillStyle = "#8a5a32";
    ctx.fillRect(x, y, w, 12);
    ctx.fillRect(x + 8, y + 12, 6, h - 12);
    ctx.fillRect(x + w - 14, y + 12, 6, h - 12);
  },
  zabuton(ctx, x, y, w, h) {
    ctx.fillStyle = "#c4473a";
    ctx.beginPath();
    ctx.roundRect?.(x, y, w, h, 8);
    if (!ctx.roundRect) ctx.fillRect(x, y, w, h);
    else ctx.fill();
  },
  bench(ctx, x, y, w, h) {
    ctx.fillStyle = "#6b442c";
    ctx.fillRect(x, y, w, 14);
    ctx.fillRect(x + 8, y + 14, 8, h - 14);
    ctx.fillRect(x + w - 16, y + 14, 8, h - 14);
  },
  "hanging-scroll"(ctx, x, y, w, h) {
    ctx.fillStyle = "#2a2118";
    ctx.fillRect(x, y, w, 8);
    ctx.fillStyle = "#f3e6c8";
    ctx.fillRect(x + 6, y + 8, w - 12, h - 16);
    ctx.fillStyle = "#2a2118";
    ctx.fillRect(x, y + h - 8, w, 8);
  },
  noren(ctx, x, y, w, h) {
    ctx.fillStyle = "#1f3a5f";
    ctx.fillRect(x, y, w / 2 - 2, h);
    ctx.fillRect(x + w / 2 + 2, y, w / 2 - 2, h);
    ctx.fillStyle = "#f2d56b";
    ctx.fillRect(x + 8, y + 16, 10, 10);
  },
  "wall-lantern"(ctx, x, y, w, h) {
    ctx.strokeStyle = "#3a2a22";
    ctx.beginPath();
    ctx.moveTo(x + w / 2, y);
    ctx.lineTo(x + w / 2, y + 10);
    ctx.stroke();
    ctx.fillStyle = "#ffb15a";
    ctx.beginPath();
    ctx.arc(x + w / 2, y + 24, 10, 0, Math.PI * 2);
    ctx.fill();
  },
  curtains(ctx, x, y, w, h) {
    ctx.fillStyle = "#8d3d4f";
    ctx.fillRect(x, y, w * 0.46, h);
    ctx.fillRect(x + w * 0.54, y, w * 0.46, h);
    ctx.fillStyle = "#f4e2bf";
    ctx.fillRect(x + w * 0.46, y + 10, w * 0.08, h - 20);
  },
  "wall-plant"(ctx, x, y, w, h) {
    ctx.fillStyle = "#6b442c";
    ctx.fillRect(x + 4, y + h - 16, w - 8, 16);
    ctx.fillStyle = "#3d8f4a";
    ctx.beginPath();
    ctx.arc(x + w / 2, y + 16, 14, 0, Math.PI * 2);
    ctx.fill();
  },
};

export function drawFurniture(ctx, piece) {
  const image = sprite(piece.id);
  ctx.save();
  flip(ctx, piece.x, piece.w, piece.flip);
  if (image) ctx.drawImage(image, piece.x, piece.y, piece.w, piece.h);
  else {
    const paint = DRAW[piece.id];
    if (paint) paint(ctx, piece.x, piece.y, piece.w, piece.h);
    else {
      ctx.fillStyle = "#8a5a32";
      ctx.fillRect(piece.x, piece.y, piece.w, piece.h);
    }
  }
  ctx.restore();
}
