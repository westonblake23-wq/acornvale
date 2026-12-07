/** Character look data and chibi renderer. Shared by the browser and the server. */

export const LOOK_OPTIONS = {
  body: ["male", "female"],
  skin: ["#ffe0c4", "#f5c9a0", "#e0a878", "#c68652", "#8d5a3b", "#5e3a26"],
  hair: ["#2b1d16", "#5a3a22", "#a0642d", "#e3b04b", "#f2e6c9", "#c0392b", "#7b4bb3", "#3a7bd5", "#3aa57a", "#f08fb5"],
  hairStyle: ["short", "spiky", "long", "ponytail", "bob", "mohawk", "buns", "bald"],
  eyes: ["#2b1d16", "#4a7bd0", "#3aa57a", "#9b59b6", "#d4a017", "#c0392b"],
  outfit: {
    male: ["tunic", "robe", "vest", "cloak"],
    female: ["tunic", "robe", "vest", "cloak"],
  },
  outfitColor: ["#c0392b", "#e67e22", "#f1c40f", "#27ae60", "#2980b9", "#8e44ad", "#7f8c8d", "#6d4c35"],
};

export const DEFAULT_LOOK = {
  body: "male",
  skin: "#f5c9a0",
  hair: "#5a3a22",
  hairStyle: "short",
  eyes: "#2b1d16",
  outfit: "tunic",
  outfitColor: "#2980b9",
};

const INK = "#2a1f1a";

function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const c = (v) => Math.max(0, Math.min(255, Math.round(v + 255 * amt)));
  const r = c(n >> 16);
  const g = c((n >> 8) & 255);
  const b = c(n & 255);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

/** Options for one field. A list, or a map of lists keyed by body. */
export function choicesFor(key, look) {
  const spec = LOOK_OPTIONS[key];
  if (Array.isArray(spec)) return spec;
  if (spec && typeof spec === "object") {
    const body = look?.body && Array.isArray(spec[look.body]) ? look.body : "male";
    if (Array.isArray(spec[body])) return spec[body];
    const first = Object.values(spec).find((value) => Array.isArray(value));
    return first || [];
  }
  return [];
}

/** Coerce anything (old saves, bad input) into a valid look. Missing body is male. */
export function sanitizeLook(look) {
  const out = {};
  const keys = Object.keys(LOOK_OPTIONS);
  const ordered = keys.includes("body") ? ["body", ...keys.filter((key) => key !== "body")] : keys;
  for (const key of ordered) {
    const options = choicesFor(key, out);
    const value = look && look[key];
    const fallback = options.includes(DEFAULT_LOOK[key]) ? DEFAULT_LOOK[key] : options[0];
    out[key] = options.includes(value) ? value : fallback;
  }
  if (Object.prototype.hasOwnProperty.call(LOOK_OPTIONS, "body") && !out.body) out.body = "male";
  return out;
}

export function randomLook() {
  const out = {};
  for (const key of Object.keys(LOOK_OPTIONS)) {
    const options = choicesFor(key, out);
    if (options.length) out[key] = options[Math.floor(Math.random() * options.length)];
  }
  return sanitizeLook(out);
}

function blob(ctx, fill, path) {
  ctx.beginPath();
  path(ctx);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.stroke();
}

function ell(ctx, x, y, rx, ry) {
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
}

/** Draws a chibi with feet at (x, y). Native size ~26x70 at scale 1. */
export function drawChibiLook(ctx, x, y, lookIn, scale = 1, t = 0) {
  const L = sanitizeLook(lookIn);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = INK;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  const bob = Math.sin(t * 3) * 0.8;
  const oc = L.outfitColor;
  const ocD = shade(oc, -0.15);
  const hairD = shade(L.hair, -0.15);

  ctx.save();
  ctx.globalAlpha = 0.18;
  ctx.fillStyle = "#000";
  ctx.beginPath();
  ell(ctx, 0, 0, 11, 3);
  ctx.fill();
  ctx.restore();

  if (L.outfit === "cloak") {
    blob(ctx, ocD, (c) => {
      c.moveTo(-10, -36 + bob);
      c.quadraticCurveTo(-14, -12, -11, -4);
      c.lineTo(11, -4);
      c.quadraticCurveTo(14, -12, 10, -36 + bob);
      c.closePath();
    });
  }
  if (L.hairStyle === "long") {
    blob(ctx, hairD, (c) => {
      c.moveTo(-11, -52 + bob);
      c.quadraticCurveTo(-14, -34, -9, -26 + bob);
      c.lineTo(9, -26 + bob);
      c.quadraticCurveTo(14, -34, 11, -52 + bob);
      c.closePath();
    });
  }
  if (L.hairStyle === "ponytail") {
    blob(ctx, hairD, (c) => {
      c.moveTo(8, -54 + bob);
      c.quadraticCurveTo(18, -48, 13, -32 + bob);
      c.quadraticCurveTo(10, -44, 6, -48 + bob);
      c.closePath();
    });
  }

  const legC = L.outfit === "robe" ? ocD : "#4b3a2f";
  blob(ctx, legC, (c) => { c.roundRect(-6, -14, 5, 12, 2); });
  blob(ctx, legC, (c) => { c.roundRect(1, -14, 5, 12, 2); });
  blob(ctx, "#3a2a20", (c) => { c.roundRect(-7, -4, 6, 4, 2); });
  blob(ctx, "#3a2a20", (c) => { c.roundRect(1, -4, 6, 4, 2); });

  blob(ctx, L.outfit === "vest" ? L.skin : oc, (c) => { c.roundRect(-12, -33 + bob, 5, 14, 2.5); });
  blob(ctx, L.outfit === "vest" ? L.skin : oc, (c) => { c.roundRect(7, -33 + bob, 5, 14, 2.5); });
  blob(ctx, L.skin, (c) => { ell(c, -9.5, -18 + bob, 2.6, 2.6); });
  blob(ctx, L.skin, (c) => { ell(c, 9.5, -18 + bob, 2.6, 2.6); });

  if (L.outfit === "robe") {
    blob(ctx, oc, (c) => {
      c.moveTo(-8, -35 + bob);
      c.lineTo(-10, -6);
      c.quadraticCurveTo(0, -3, 10, -6);
      c.lineTo(8, -35 + bob);
      c.closePath();
    });
    ctx.beginPath();
    ctx.moveTo(0, -34 + bob);
    ctx.lineTo(0, -6);
    ctx.strokeStyle = ocD;
    ctx.stroke();
    ctx.strokeStyle = INK;
    blob(ctx, "#f1d36b", (c) => { c.roundRect(-8, -22 + bob, 16, 3, 1); });
  } else {
    blob(ctx, L.outfit === "vest" ? "#efe6d2" : oc, (c) => { c.roundRect(-8, -35 + bob, 16, 23, 5); });
    if (L.outfit === "vest") {
      blob(ctx, oc, (c) => {
        c.moveTo(-8, -33 + bob);
        c.lineTo(-2, -33 + bob);
        c.lineTo(-3, -13);
        c.lineTo(-8, -13);
        c.closePath();
      });
      blob(ctx, oc, (c) => {
        c.moveTo(8, -33 + bob);
        c.lineTo(2, -33 + bob);
        c.lineTo(3, -13);
        c.lineTo(8, -13);
        c.closePath();
      });
    }
    blob(ctx, "#6d4c35", (c) => { c.roundRect(-8, -19 + bob, 16, 3, 1); });
    blob(ctx, "#e3b04b", (c) => { c.roundRect(-1.5, -19.5 + bob, 3, 4, 0.8); });
  }
  if (L.outfit === "cloak") {
    blob(ctx, oc, (c) => {
      c.moveTo(-9, -36 + bob);
      c.quadraticCurveTo(0, -30 + bob, 9, -36 + bob);
      c.lineTo(6, -31 + bob);
      c.quadraticCurveTo(0, -27 + bob, -6, -31 + bob);
      c.closePath();
    });
  }

  const hy = -48 + bob;
  blob(ctx, L.skin, (c) => { ell(c, 0, hy, 11, 11); });
  ctx.save();
  ctx.globalAlpha = 0.35;
  ctx.fillStyle = "#ff8a8a";
  ctx.beginPath();
  ell(ctx, -6.5, hy + 4, 2, 1.2);
  ctx.fill();
  ctx.beginPath();
  ell(ctx, 6.5, hy + 4, 2, 1.2);
  ctx.fill();
  ctx.restore();
  for (const ex of [-4, 4]) {
    ctx.beginPath();
    ell(ctx, ex, hy + 1, 1.8, 2.4);
    ctx.fillStyle = L.eyes;
    ctx.fill();
    ctx.lineWidth = 0.8;
    ctx.stroke();
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ell(ctx, ex + 0.6, hy, 0.6, 0.7);
    ctx.fillStyle = "#fff";
    ctx.fill();
  }
  ctx.beginPath();
  ctx.arc(0, hy + 4.5, 1.6, 0.15 * Math.PI, 0.85 * Math.PI);
  ctx.stroke();

  const H = L.hair;
  switch (L.hairStyle) {
    case "short":
      blob(ctx, H, (c) => {
        c.moveTo(-11.5, hy + 1);
        c.quadraticCurveTo(-12, hy - 13, 0, hy - 12.5);
        c.quadraticCurveTo(12, hy - 13, 11.5, hy + 1);
        c.quadraticCurveTo(6, hy - 6, -2, hy - 5);
        c.quadraticCurveTo(-8, hy - 5, -11.5, hy + 1);
      });
      break;
    case "spiky":
      blob(ctx, H, (c) => {
        c.moveTo(-11.5, hy + 1);
        c.lineTo(-13, hy - 8);
        c.lineTo(-7, hy - 10);
        c.lineTo(-6, hy - 16);
        c.lineTo(-1, hy - 12);
        c.lineTo(3, hy - 17);
        c.lineTo(5, hy - 11);
        c.lineTo(11, hy - 13);
        c.lineTo(10, hy - 7);
        c.lineTo(13, hy - 4);
        c.lineTo(11.5, hy + 1);
        c.lineTo(6, hy - 5);
        c.lineTo(0, hy - 4);
        c.lineTo(-5, hy - 6);
        c.closePath();
      });
      break;
    case "long":
    case "ponytail":
      blob(ctx, H, (c) => {
        c.moveTo(-12, hy + 6);
        c.quadraticCurveTo(-13, hy - 13, 0, hy - 12.5);
        c.quadraticCurveTo(13, hy - 13, 12, hy + 6);
        c.lineTo(9, hy + 2);
        c.quadraticCurveTo(7, hy - 6, 0, hy - 6);
        c.quadraticCurveTo(-7, hy - 6, -9, hy + 2);
        c.closePath();
      });
      break;
    case "bob":
      blob(ctx, H, (c) => {
        c.moveTo(-12.5, hy + 8);
        c.quadraticCurveTo(-14, hy - 13, 0, hy - 12.5);
        c.quadraticCurveTo(14, hy - 13, 12.5, hy + 8);
        c.lineTo(9, hy + 8);
        c.lineTo(9, hy - 4);
        c.lineTo(-9, hy - 4);
        c.lineTo(-9, hy + 8);
        c.closePath();
      });
      break;
    case "mohawk":
      blob(ctx, H, (c) => {
        c.moveTo(-3, hy - 9);
        c.quadraticCurveTo(-4, hy - 19, 0, hy - 20);
        c.quadraticCurveTo(4, hy - 19, 3, hy - 9);
        c.closePath();
      });
      break;
    case "buns":
      blob(ctx, H, (c) => { ell(c, -9, hy - 10, 4.5, 4.5); });
      blob(ctx, H, (c) => { ell(c, 9, hy - 10, 4.5, 4.5); });
      blob(ctx, H, (c) => {
        c.moveTo(-11.5, hy + 1);
        c.quadraticCurveTo(-12, hy - 13, 0, hy - 12.5);
        c.quadraticCurveTo(12, hy - 13, 11.5, hy + 1);
        c.quadraticCurveTo(4, hy - 7, -11.5, hy + 1);
      });
      break;
    case "bald":
      ctx.save();
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = "#fff";
      ctx.beginPath();
      ell(ctx, -4, hy - 7, 3, 1.5);
      ctx.fill();
      ctx.restore();
      break;
    default:
      break;
  }
  ctx.restore();
}
