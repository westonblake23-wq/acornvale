/**
 * Skill slot icons. Each flourish and class skill tries public/img/skills/<id>.png
 * (128×128 transparent PNG from Art) and draws a class-colored fallback until that file exists.
 */
import { assetUrl } from "./asset-url.js";
import { SKILLS } from "./hero-anim.js";

const PAL = {
  Warrior: { rim: "#e25b45", paper: "#2a140e", mark: "#ffd56a", hot: "#ff8a3a", ink: "#fff6e4" },
  Mage: { rim: "#5b7cfa", paper: "#141432", mark: "#d9c6ff", hot: "#7ecbff", ink: "#f4f0ff" },
  Archer: { rim: "#3aaa6a", paper: "#102418", mark: "#e7ffb0", hot: "#7dffb0", ink: "#f3fff4" },
  Thief: { rim: "#9b59d0", paper: "#1c0c28", mark: "#ffd0ea", hot: "#ff6ab0", ink: "#fff0f6" },
};

const CLASS_BY_ID = {};
for (const [cls, list] of Object.entries(SKILLS)) {
  for (const skill of list) CLASS_BY_ID[skill.id] = cls;
}

export function skillClass(id) {
  return CLASS_BY_ID[id] || "Warrior";
}

function roundBox(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function blade(ctx, pal, x0, y0, x1, y1, width) {
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = width + 3;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
  ctx.strokeStyle = pal.mark;
  ctx.lineWidth = width;
  ctx.stroke();
}

const GLYPH = {
  crescent(ctx, pal) {
    ctx.strokeStyle = pal.ink;
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(4, 6, 18, Math.PI * 0.95, Math.PI * 1.75);
    ctx.stroke();
    ctx.strokeStyle = pal.mark;
    ctx.lineWidth = 6;
    ctx.stroke();
    ctx.strokeStyle = pal.hot;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(4, 6, 18, Math.PI * 1.05, Math.PI * 1.65);
    ctx.stroke();
  },
  whirlwind(ctx, pal) {
    ctx.strokeStyle = pal.hot;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(0, 0, 16, 0.4, Math.PI * 1.7);
    ctx.stroke();
    ctx.strokeStyle = pal.mark;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 2, 8, Math.PI * 0.8, Math.PI * 2.4);
    ctx.stroke();
  },
  quake(ctx, pal) {
    ctx.fillStyle = pal.hot;
    ctx.beginPath();
    ctx.moveTo(-16, 10);
    ctx.lineTo(-6, 10);
    ctx.lineTo(-2, -8);
    ctx.lineTo(4, 8);
    ctx.lineTo(10, -2);
    ctx.lineTo(16, 10);
    ctx.lineTo(-16, 10);
    ctx.fill();
    ctx.fillStyle = pal.mark;
    ctx.beginPath();
    ctx.ellipse(0, -14, 6, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = pal.paper;
    ctx.fillRect(-1, -18, 2, 6);
  },
  uppercut(ctx, pal) {
    blade(ctx, pal, -8, 16, 2, -18, 6);
    ctx.fillStyle = pal.hot;
    ctx.beginPath();
    ctx.moveTo(2, -20);
    ctx.lineTo(12, -6);
    ctx.lineTo(-6, -6);
    ctx.closePath();
    ctx.fill();
  },
  aegis(ctx, pal) {
    ctx.fillStyle = pal.mark;
    ctx.strokeStyle = pal.hot;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, -20);
    ctx.lineTo(16, -10);
    ctx.lineTo(16, 6);
    ctx.lineTo(0, 20);
    ctx.lineTo(-16, 6);
    ctx.lineTo(-16, -10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = pal.paper;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -12);
    ctx.lineTo(0, 12);
    ctx.moveTo(-8, 0);
    ctx.lineTo(8, 0);
    ctx.stroke();
  },
  bloom(ctx, pal) {
    ctx.strokeStyle = pal.mark;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 8, 14, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = pal.hot;
    ctx.fillRect(-3, -18, 6, 26);
    ctx.fillStyle = pal.mark;
    ctx.beginPath();
    ctx.arc(0, -16, 6, 0, Math.PI * 2);
    ctx.fill();
  },
  meteor(ctx, pal) {
    ctx.strokeStyle = pal.hot;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-14, -18);
    ctx.lineTo(2, 2);
    ctx.stroke();
    ctx.fillStyle = pal.mark;
    ctx.beginPath();
    ctx.arc(8, 8, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = pal.hot;
    ctx.beginPath();
    ctx.arc(8, 8, 5, 0, Math.PI * 2);
    ctx.fill();
  },
  spirits(ctx, pal) {
    const spots = [[-12, -8], [10, -10], [0, 10]];
    spots.forEach(([x, y], i) => {
      ctx.fillStyle = i === 1 ? pal.hot : pal.mark;
      ctx.beginPath();
      ctx.ellipse(x, y, 7, 4, i, 0, Math.PI * 2);
      ctx.fill();
    });
  },
  frost(ctx, pal) {
    ctx.strokeStyle = pal.hot;
    ctx.lineWidth = 3;
    for (let a = 0; a < 3; a += 1) {
      const ang = (a * Math.PI) / 3;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ang) * 18, Math.sin(ang) * 18);
      ctx.lineTo(-Math.cos(ang) * 18, -Math.sin(ang) * 18);
      ctx.stroke();
    }
    ctx.fillStyle = pal.mark;
    ctx.beginPath();
    ctx.arc(0, 0, 4, 0, Math.PI * 2);
    ctx.fill();
  },
  vortex(ctx, pal) {
    ctx.strokeStyle = pal.mark;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, 16, 0.2, Math.PI * 1.8);
    ctx.stroke();
    ctx.strokeStyle = pal.hot;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, 8, 1, Math.PI * 2.2);
    ctx.stroke();
    ctx.fillStyle = pal.paper;
    ctx.beginPath();
    ctx.arc(0, 0, 3, 0, Math.PI * 2);
    ctx.fill();
  },
  gale(ctx, pal) {
    [-10, 0, 10].forEach((y, i) => {
      blade(ctx, pal, -16, y + 6, 14 - i * 2, y - 8, 3);
      ctx.fillStyle = pal.hot;
      ctx.beginPath();
      ctx.moveTo(14 - i * 2, y - 8);
      ctx.lineTo(8, y - 2);
      ctx.lineTo(6, y - 10);
      ctx.fill();
    });
  },
  rain(ctx, pal) {
    [-12, 0, 12].forEach((x) => {
      blade(ctx, pal, x, -16, x - 2, 8, 3);
      ctx.fillStyle = pal.hot;
      ctx.beginPath();
      ctx.moveTo(x - 2, 8);
      ctx.lineTo(x - 7, 2);
      ctx.lineTo(x + 3, 2);
      ctx.fill();
    });
  },
  pierce(ctx, pal) {
    ctx.fillStyle = pal.hot;
    ctx.beginPath();
    ctx.moveTo(-18, -5);
    ctx.lineTo(16, 0);
    ctx.lineTo(-18, 5);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = pal.mark;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(-4, 0, 8, 0, Math.PI * 2);
    ctx.stroke();
  },
  ricochet(ctx, pal) {
    ctx.strokeStyle = pal.mark;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-16, 12);
    ctx.lineTo(-4, -8);
    ctx.lineTo(6, 8);
    ctx.lineTo(16, -14);
    ctx.stroke();
    ctx.fillStyle = pal.hot;
    ctx.beginPath();
    ctx.moveTo(16, -14);
    ctx.lineTo(8, -8);
    ctx.lineTo(10, -4);
    ctx.fill();
  },
  thornvines(ctx, pal) {
    ctx.strokeStyle = pal.hot;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 2, 14, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = pal.mark;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-12, 10);
    ctx.quadraticCurveTo(0, -16, 12, 8);
    ctx.stroke();
  },
  flurry(ctx, pal) {
    blade(ctx, pal, -14, -14, 12, 12, 5);
    blade(ctx, pal, 14, -14, -12, 12, 5);
  },
  shadowstep(ctx, pal) {
    ctx.globalAlpha = 0.45;
    ctx.fillStyle = pal.mark;
    ctx.fillRect(-16, -8, 10, 18);
    ctx.globalAlpha = 1;
    ctx.fillStyle = pal.hot;
    ctx.fillRect(2, -10, 12, 20);
    ctx.fillStyle = pal.mark;
    ctx.beginPath();
    ctx.moveTo(16, 0);
    ctx.lineTo(6, -7);
    ctx.lineTo(6, 7);
    ctx.fill();
  },
  kunai(ctx, pal) {
    [-12, 0, 12].forEach((rot) => {
      ctx.save();
      ctx.rotate((rot * Math.PI) / 180);
      blade(ctx, pal, 0, 14, 0, -12, 3);
      ctx.fillStyle = pal.hot;
      ctx.beginPath();
      ctx.moveTo(0, -14);
      ctx.lineTo(-5, -6);
      ctx.lineTo(5, -6);
      ctx.fill();
      ctx.restore();
    });
  },
  smokebomb(ctx, pal) {
    ctx.fillStyle = pal.hot;
    ctx.beginPath();
    ctx.arc(0, 6, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = pal.mark;
    ctx.globalAlpha = 0.9;
    ctx.beginPath();
    ctx.arc(-8, -8, 7, 0, Math.PI * 2);
    ctx.arc(7, -10, 8, 0, Math.PI * 2);
    ctx.arc(0, -2, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  },
  chaindash(ctx, pal) {
    [[-14, 8], [0, -2], [14, -12]].forEach(([x, y], i) => {
      ctx.fillStyle = i === 2 ? pal.hot : pal.mark;
      ctx.beginPath();
      ctx.arc(x, y, 5, 0, Math.PI * 2);
      ctx.fill();
      if (i < 2) {
        ctx.strokeStyle = pal.ink;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(x + 4, y - 3);
        ctx.lineTo(x + 10, y - 7);
        ctx.stroke();
      }
    });
  },
};

export function drawSkillIcon(ctx, id, size) {
  const S = size || 64;
  const pal = PAL[skillClass(id)] || PAL.Warrior;
  const draw = GLYPH[id];
  ctx.clearRect(0, 0, S, S);
  const pad = S * 0.04;
  roundBox(ctx, pad, pad, S - pad * 2, S - pad * 2, S * 0.22);
  ctx.fillStyle = pal.paper;
  ctx.fill();
  ctx.lineWidth = Math.max(2, S * 0.07);
  ctx.strokeStyle = pal.rim;
  ctx.stroke();
  ctx.save();
  ctx.translate(S / 2, S / 2);
  ctx.scale(S / 64, S / 64);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  if (draw) draw(ctx, pal);
  else {
    ctx.fillStyle = pal.ink;
    ctx.font = "700 28px Fredoka, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(id || "?").slice(0, 1).toUpperCase(), 0, 1);
  }
  ctx.restore();
}

export function skillIconUrl(id) {
  return assetUrl(`/img/skills/${encodeURIComponent(id)}.png`);
}

function listedSkillArt(id) {
  const list = globalThis.AcornUIConfig?.skillIcons?.available;
  return Array.isArray(list) && list.includes(id);
}

/** Icon element: the code-drawn mark. A PNG replaces it only when that id is listed as shipped art. */
export function skillIconEl(id) {
  const wrap = document.createElement("span");
  wrap.className = "skill-icon";
  wrap.dataset.skill = id || "";
  const canvas = document.createElement("canvas");
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const size = 64;
  canvas.width = Math.round(size * dpr);
  canvas.height = Math.round(size * dpr);
  canvas.setAttribute("aria-hidden", "true");
  const g = canvas.getContext("2d");
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawSkillIcon(g, id, size);
  wrap.appendChild(canvas);
  if (!id || !listedSkillArt(id)) return wrap;
  const img = new Image();
  img.alt = "";
  img.draggable = false;
  img.className = "skill-icon-img";
  img.decoding = "async";
  img.onload = () => {
    if (img.naturalWidth > 0 && canvas.parentNode === wrap) canvas.replaceWith(img);
  };
  img.onerror = () => {};
  img.src = skillIconUrl(id);
  return wrap;
}
