import * as WorldBG from "./world-bg.js";

const VERSION = "v33";
const bg = new Image();
const logo = new Image();
let bgReady = false;
let logoReady = false;
bg.onload = () => { bgReady = bg.naturalWidth > 0; };
bg.onerror = () => { bgReady = false; };
logo.onload = () => { logoReady = logo.naturalWidth > 0; };
logo.onerror = () => { logoReady = false; };
bg.src = "/img/title-bg.png";
logo.src = "/img/title-logo.png";

function acorn(ctx, x, y, s) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = "#6b3a22";
  ctx.beginPath();
  ctx.ellipse(0, 4, s * 0.7, s, 0.3, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#c47a3a";
  ctx.beginPath();
  ctx.ellipse(-s * 0.15, 2, s * 0.28, s * 0.7, -0.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#3d6b3a";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, -s * 0.7);
  ctx.quadraticCurveTo(s * 0.5, -s * 1.3, s * 0.15, -s * 1.6);
  ctx.stroke();
  ctx.restore();
}

export function startTitle(canvas, { reduce = false } = {}) {
  const ctx = canvas.getContext("2d");
  let running = true;
  const zone = { id: "clover", sky: ["#7ecbff", "#d9f7c4"], hill: "#67b86d", ground: "#3d9a45" };
  const map = { h: 560, platforms: [{ y: 486 }] };
  function frame(now) {
    if (!running) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(rect.width * dpr));
    const h = Math.max(1, Math.round(rect.height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const view = { w: Math.max(1, rect.width), h: Math.max(1, rect.height) };
    ctx.setTransform(canvas.width / view.w, 0, 0, canvas.height / view.h, 0, 0);
    const shot = { x: reduce ? 0 : (now * 0.02) % 1280, y: 0 };
    if (bgReady) {
      const scale = Math.max(view.w / bg.naturalWidth, view.h / bg.naturalHeight);
      const dw = bg.naturalWidth * scale;
      const dh = bg.naturalHeight * scale;
      ctx.drawImage(bg, (view.w - dw) / 2, (view.h - dh) / 2, dw, dh);
    } else {
      WorldBG.drawBack(ctx, zone, map, view, shot, 0, now, { low: reduce });
      WorldBG.drawFront(ctx, zone, view, shot, now, { low: reduce, reduce });
    }
    ctx.fillStyle = "rgba(20, 16, 28, 0.28)";
    ctx.fillRect(0, view.h * 0.42, view.w, view.h * 0.58);
    const markY = view.h * (view.w > view.h ? 0.58 : 0.62);
    if (logoReady) {
      const lw = Math.min(view.w * 0.72, 640);
      const lh = lw * (logo.naturalHeight / logo.naturalWidth);
      ctx.drawImage(logo, (view.w - lw) / 2, markY - lh - 8, lw, lh);
    } else {
      acorn(ctx, view.w / 2, markY - 36, Math.min(36, view.w * 0.06));
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  return () => { running = false; };
}

export const TITLE_VERSION = VERSION;
