// Layered illustrated hero. Front view authored to the class lineup sheet.
// Layers (back to front): cape, hair back, far leg, far arm, torso, near leg, near arm,
// weapons, face, eyes, hair front, headgear. Skin / hair / eyes / cloth are tint masks.
// Each look is baked to offscreen canvases once and blitted with the pose transforms.
// The other facing is the mirror hero-anim applies before this paint.

const INK = '#140c10';
const BAKE = 4;
const CACHE = new Map();
const CACHE_MAX = 36;

function hex2rgb(hex) {
  const n = parseInt(String(hex).slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function rgb2hex(r, g, b) {
  return '#' + ((1 << 24) | (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b)).toString(16).slice(1);
}
function shade(hex, amt) {
  const [r, g, b] = hex2rgb(hex);
  if (amt < 0) { const f = Math.max(0, 1 + amt * 1.5); return rgb2hex(r * f, g * f, b * f); }
  const k = Math.min(1, amt * 1.6);
  return rgb2hex(r + (255 - r) * k, g + (255 - g) * k, b + (255 - b) * k);
}
function mix(a, b, t) {
  const A = hex2rgb(a), B = hex2rgb(b);
  return rgb2hex(A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t);
}
function makeCanvas(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(Math.max(1, w), Math.max(1, h));
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = Math.max(1, w); c.height = Math.max(1, h);
    return c;
  }
  return null;
}
function palette(look) {
  const oc = look.outfitColor || '#c0392b';
  const skin = look.skin || '#f5c9a0';
  const hair = look.hair || '#5a3a22';
  return {
    skin, skinD: shade(mix(skin, '#c46a3a', 0.35), -0.12), skinL: shade(skin, 0.42),
    hair, hairD: shade(hair, -0.38), hairL: shade(hair, 0.45),
    cloth: oc, clothD: shade(oc, -0.34), clothL: shade(oc, 0.32),
    metal: mix('#2a2630', oc, 0.1), metalD: mix('#121014', oc, 0.06), metalL: mix('#6a6280', oc, 0.18),
    gold: '#f2c14e', goldD: '#a87420', goldL: '#ffe9a8',
    white: '#f7f4ef', whiteD: '#d9d0c4', whiteL: '#ffffff',
    boot: '#5c4030', bootD: '#3a2618', bootL: '#a87858',
    ink: INK, blush: mix(skin, '#e07070', 0.45),
  };
}

function trace(ctx, d) {
  ctx.beginPath();
  for (let i = 0; i < d.length;) {
    const op = d[i++];
    if (op === 'M') ctx.moveTo(d[i++], d[i++]);
    else if (op === 'L') ctx.lineTo(d[i++], d[i++]);
    else if (op === 'Q') ctx.quadraticCurveTo(d[i++], d[i++], d[i++], d[i++]);
    else if (op === 'C') ctx.bezierCurveTo(d[i++], d[i++], d[i++], d[i++], d[i++], d[i++]);
    else if (op === 'E') ctx.ellipse(d[i++], d[i++], Math.abs(d[i++]), Math.abs(d[i++]), 0, 0, Math.PI * 2);
    else if (op === 'Z') ctx.closePath();
  }
}
function bbox(d) {
  let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
  const put = (x, y) => { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; };
  for (let i = 0; i < d.length;) {
    const op = d[i++];
    if (op === 'Z') continue;
    if (op === 'E') { const cx = d[i++], cy = d[i++], rx = d[i++], ry = d[i++]; put(cx - rx, cy - ry); put(cx + rx, cy + ry); continue; }
    const n = op === 'C' ? 6 : op === 'Q' ? 4 : 2;
    for (let k = 0; k < n; k += 2) put(d[i + k], d[i + k + 1]);
    i += n;
  }
  if (minX > maxX) return { minX: 0, minY: 0, maxX: 1, maxY: 1 };
  return { minX, minY, maxX, maxY };
}
function ell(cx, cy, rx, ry) { return ['E', cx, cy, rx, ry]; }

const CEL = { skin: 1, hair: 1, cloth: 1, metal: 1, white: 1, boot: 1, gold: 1 };
function paintShapes(ctx, shapes, pal) {
  for (const sh of shapes) {
    const role = sh.role;
    const col = pal[role] || role;
    const dark = pal[role + 'D'] || shade(col, -0.28);
    const lite = pal[role + 'L'] || shade(col, 0.4);
    trace(ctx, sh.d);
    if (sh.fill !== 0) {
      ctx.fillStyle = col;
      ctx.fill();
      if (CEL[role] && sh.cel !== 0) {
        const b = bbox(sh.d);
        const bw = b.maxX - b.minX, bh = b.maxY - b.minY;
        ctx.save();
        trace(ctx, sh.d); ctx.clip();
        ctx.fillStyle = dark;
        ctx.fillRect(b.minX + bw * 0.52, b.minY + bh * 0.18, bw * 0.55, bh * 0.9);
        ctx.globalAlpha = 0.55;
        ctx.fillStyle = lite;
        ctx.fillRect(b.minX - 1, b.minY - 1, bw * 0.42, bh * 0.48);
        ctx.restore();
      }
    }
    const w = sh.w || 0;
    if (w) {
      ctx.lineWidth = w;
      ctx.strokeStyle = sh.stroke || (sh.fill === 0 ? col : pal.ink);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      trace(ctx, sh.d);
      ctx.stroke();
    }
  }
}

function bake(shapes, pal, box) {
  if (!shapes || !shapes.length) return null;
  const c = makeCanvas(Math.ceil(box.w * BAKE) + 2, Math.ceil(box.h * BAKE) + 2);
  if (!c) return { live: shapes, pal, x: box.x, y: box.y, w: box.w, h: box.h };
  const g = c.getContext('2d');
  g.setTransform(BAKE, 0, 0, BAKE, -box.x * BAKE + 1, -box.y * BAKE + 1);
  g.lineJoin = 'round';
  g.lineCap = 'round';
  paintShapes(g, shapes, pal);
  return { c, x: box.x, y: box.y, w: box.w, h: box.h };
}
function blit(ctx, layer) {
  if (!layer) return;
  if (layer.live) { paintShapes(ctx, layer.live, layer.pal); return; }
  ctx.drawImage(layer.c, layer.x, layer.y, layer.w, layer.h);
}

function stadium(x0, y0, x1, y1, w) {
  const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy) || 1;
  const nx = -dy / L * w, ny = dx / L * w;
  const ux = dx / L * w, uy = dy / L * w;
  return ['M', x0 + nx, y0 + ny, 'L', x1 + nx, y1 + ny,
    'Q', x1 + ux + nx * 0.2, y1 + uy + ny * 0.2, x1 - nx, y1 - ny,
    'L', x0 - nx, y0 - ny, 'Q', x0 - ux, y0 - uy, x0 + nx, y0 + ny, 'Z'];
}

// ---- hair, authored around the head centre (0, -36.4) ----
function hairFront(style) {
  const y = -36.4;
  if (style === 'bald') return [{ d: ['M', -6, y - 6, 'Q', -2, y - 10, 2, y - 8], role: 'white', fill: 0, w: 0.7, stroke: '#ffffff' }];
  if (style === 'mohawk') {
    return [
      { d: ['M', -3.2, y - 4, 'C', -4.2, y - 16, -1, y - 22, 1.2, y - 20, 'C', 3.4, y - 16, 4, y - 8, 3.2, y - 4, 'Z'], role: 'hair', w: 1.15 },
      { d: ['M', -1.2, y - 8, 'Q', 0.2, y - 16, 0.6, y - 18], role: 'hairL', fill: 0, w: 0.7, stroke: null },
    ];
  }
  if (style === 'buns') {
    return [
      { d: ell(-10.2, y - 10, 4.4, 4.2), role: 'hair', w: 1.15 },
      { d: ell(10.2, y - 10, 4.4, 4.2), role: 'hair', w: 1.15 },
      { d: ['M', -12, y - 2, 'Q', -13, y - 12, 0, y - 14.5, 'Q', 13, y - 12, 12, y - 2, 'L', 8, y - 4, 'Q', 0, y - 11, -8, y - 4, 'Z'], role: 'hair', w: 1.2 },
    ];
  }
  if (style === 'topknot') {
    return [
      { d: ell(0, y - 16.5, 4.2, 4.4), role: 'hair', w: 1.15 },
      { d: ['M', -3.2, y - 13, 'L', 3.2, y - 13, 'L', 2.6, y - 11.2, 'L', -2.6, y - 11.2, 'Z'], role: 'cloth', w: 0.6 },
      { d: ['M', -12, y - 2, 'Q', 0, y - 15, 12, y - 2, 'L', 8, y - 5, 'Q', 0, y - 11, -8, y - 5, 'Z'], role: 'hair', w: 1.2 },
    ];
  }
  const spikes = style === 'spiky';
  const long = style === 'long' || style === 'ponytail';
  const bob = style === 'bob';
  const side = bob ? 8 : long ? 6 : spikes ? 3 : 4;
  const shapes = [
    { d: ['M', -13.2, y - 1, 'C', -14.4, y - 12, -8, y - 18, 0, y - 17.2, 'C', 8, y - 18, 14.4, y - 12, 13.2, y - 1,
      'L', 10.4, y + side * 0.15, 'Q', 8, y - 2, 6.4, y - 6,
      'Q', 3.2, y - 8.6, 0.6, y - 9.2, 'L', 0, y - 7.6, 'L', -0.6, y - 9.2,
      'Q', -3.2, y - 8.6, -6.4, y - 6, 'Q', -8, y - 2, -10.4, y + side * 0.15, 'Z'], role: 'hair', w: 1.35 },
  ];
  if (spikes) {
    const tips = [[-14, -8, -11, -2], [-12, -16, -7, -8], [-6, -20, -2, -10], [0, -21.5, 0, -11], [6, -20, 2, -10], [12, -16, 7, -8], [14, -8, 11, -2]];
    for (const [tx, ty, bx, by] of tips) {
      shapes.push({ d: ['M', bx - 2.2, y + by, 'L', tx, y + ty, 'L', bx + 2.2, y + by, 'Z'], role: 'hair', w: 1.05 });
    }
    shapes.push({ d: ['M', -4, y - 14, 'Q', 0, y - 18, 3, y - 13], role: 'hairL', fill: 0, w: 0.8 });
    shapes.push({ d: ['M', -5.4, y - 9.2, 'Q', -3.6, y - 5.4, -4.8, y - 3.2, 'Q', -2.4, y - 5.2, -1.8, y - 8.6, 'Z'], role: 'hair', w: 0.8 });
    shapes.push({ d: ['M', 5, y - 9.4, 'Q', 3.4, y - 5.6, 4.6, y - 3.4, 'Q', 2.2, y - 5.4, 1.5, y - 8.8, 'Z'], role: 'hair', w: 0.8 });
    shapes.push({ d: ['M', -1.4, y - 10, 'Q', 0, y - 6.2, 0.15, y - 3.6, 'Q', 1.5, y - 6, 1.7, y - 9.4, 'Z'], role: 'hair', w: 0.7 });
  } else {
    shapes.push(
      { d: ['M', -8, y - 12, 'Q', -3, y - 16, 0, y - 13], role: 'hairL', fill: 0, w: 0.75 },
      { d: ['M', 1, y - 13, 'Q', 5, y - 16.5, 8, y - 11], role: 'hairL', fill: 0, w: 0.7 },
      { d: ['M', -5, y - 4, 'Q', -2, y - 8, 1, y - 5], role: 'hairD', fill: 0, w: 0.65 },
    );
  }
  if (bob) {
    shapes.push({ d: ['M', -12.4, y + 1, 'Q', -13.5, y + 8, -8, y + 9, 'Q', 0, y + 10, 8, y + 9, 'Q', 13.5, y + 8, 12.4, y + 1, 'L', 9, y - 1, 'Q', 0, y + 4, -9, y - 1, 'Z'], role: 'hair', w: 1.2 });
  }
  return shapes;
}
function hairBack(style) {
  const y = -36.4;
  if (style === 'long') {
    return [{ d: ['M', -12, y - 2, 'Q', -14, y + 18, -10, y + 28, 'L', 10, y + 28, 'Q', 14, y + 18, 12, y - 2, 'Z'], role: 'hair', w: 1.25, cel: 1 }];
  }
  if (style === 'ponytail') {
    return [
      { d: ['M', 2, y - 8, 'C', 4, y - 18, 14, y - 20, 18, y - 14, 'C', 22, y - 8, 16, y - 2, 12, y - 4, 'C', 8, y - 2, 4, y - 4, 2, y - 8, 'Z'], role: 'hair', w: 1.2 },
      { d: ell(6.2, y - 12.5, 2.2, 1.3), role: 'cloth', w: 0.55 },
    ];
  }
  if (style === 'bob') {
    return [{ d: ['M', -12, y - 2, 'Q', -14, y + 8, 0, y + 10, 'Q', 14, y + 8, 12, y - 2, 'Z'], role: 'hair', w: 1.15 }];
  }
  return [];
}

function faceShapes(fem) {
  const chin = fem ? -25.2 : -25.6;
  const cheek = fem ? 11.6 : 11.2;
  return [
    { d: ['M', -3.2, -26.2, 'L', 3.2, -26.2, 'L', 2.4, -23.4, 'L', -2.4, -23.4, 'Z'], role: 'skin', w: 0.8 },
    { d: ['M', 0, chin,
      'C', 4.4, chin - 0.2, 7.6, -28.4, cheek, -32.6,
      'C', cheek + 1.6, -37.2, cheek - 0.4, -43.2, 5.4, -46.2,
      'C', 2.4, -47.6, -2.4, -47.6, -5.4, -46.2,
      'C', -cheek + 0.4, -43.2, -cheek - 1.6, -37.2, -cheek, -32.6,
      'C', -7.6, -28.4, -4.4, chin - 0.2, 0, chin, 'Z'], role: 'skin', w: 1.35 },
    { d: ell(-cheek - 0.2, -34.6, 1.9, 2.4), role: 'skin', w: 0.7 },
    { d: ell(cheek + 0.2, -34.6, 1.9, 2.4), role: 'skin', w: 0.7 },
  ];
}

// Eyes are painted live so blink / hurt can move them. Local to the unrotated head.
function paintEyes(ctx, look, pal, blink, eyeState, fem) {
  const style = look.eyeStyle || 'round';
  const y = -35.4;
  const specs = {
    round: { rx: 3.15, ry: 2.55, tilt: -0.08, lower: 0.55, brow: -0.35 },
    sharp: { rx: 3.35, ry: 1.85, tilt: -0.28, lower: 0.42, brow: -0.7 },
    fierce: { rx: 3.3, ry: 1.95, tilt: 0.22, lower: 0.4, brow: 0.55 },
    sleepy: { rx: 3.2, ry: 1.25, tilt: -0.06, lower: 0.28, brow: -0.15 },
    gentle: { rx: 3.05, ry: 2.7, tilt: -0.12, lower: 0.62, brow: -0.45 },
  };
  const sp = specs[style] || specs.round;
  const iris = pal.eye || look.eyes || '#4a7bd0';
  for (const s of [-1, 1]) {
    const ex = s * 4.35;
    ctx.save();
    ctx.translate(ex, y);
    ctx.rotate(s * sp.tilt);
    if (eyeState === 'hurt') {
      ctx.strokeStyle = INK; ctx.lineWidth = 1.2; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-2.8, -1.4); ctx.lineTo(0.4, 0.15); ctx.lineTo(-2.8, 1.7); ctx.stroke();
      ctx.restore(); continue;
    }
    if (eyeState === 'dizzy') {
      ctx.strokeStyle = INK; ctx.lineWidth = 0.9;
      ctx.beginPath(); ctx.ellipse(0, 0, 2.2, 2.2, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(0, 0, 0.85, 0.85, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.restore(); continue;
    }
    const open = Math.max(0.08, 1 - Math.max(0, Math.min(1, blink)));
    ctx.scale(1, open);
    ctx.beginPath();
    ctx.moveTo(-sp.rx, 0.15);
    ctx.quadraticCurveTo(-sp.rx * 0.15, -sp.ry, sp.rx * 0.95, -0.05);
    ctx.quadraticCurveTo(sp.rx * 0.2, sp.ry * sp.lower, -sp.rx, 0.15);
    ctx.closePath();
    ctx.fillStyle = '#fffdf8'; ctx.fill();
    ctx.lineWidth = 0.85; ctx.strokeStyle = INK; ctx.stroke();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = shade(iris, 0.22);
    ctx.beginPath(); ctx.ellipse(s * 0.15, 0.05, sp.rx * 0.48, sp.ry * 0.62, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = shade(iris, -0.42);
    ctx.beginPath(); ctx.ellipse(s * 0.2, sp.ry * 0.22, sp.rx * 0.4, sp.ry * 0.32, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#160c10';
    ctx.beginPath(); ctx.ellipse(s * 0.05, 0.18, sp.rx * 0.16, sp.ry * 0.28, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.ellipse(-sp.rx * 0.22, -sp.ry * 0.28, 0.55, 0.48, -0.4, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 0.95;
    ctx.beginPath(); ctx.ellipse(sp.rx * 0.16, sp.ry * 0.02, 0.26, 0.22, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    ctx.beginPath();
    ctx.moveTo(-sp.rx * 1.05, 0.05);
    ctx.quadraticCurveTo(-sp.rx * 0.1, -sp.ry * 1.35, sp.rx * 1.05, -0.35);
    ctx.lineWidth = style === 'sleepy' ? 1.35 : 1.55;
    ctx.strokeStyle = INK; ctx.lineCap = 'round'; ctx.stroke();
    if (fem || style === 'gentle') {
      ctx.beginPath();
      ctx.moveTo(sp.rx * 0.35, sp.ry * 0.05);
      ctx.quadraticCurveTo(sp.rx * 0.95, sp.ry * 0.85, sp.rx * 1.35, sp.ry * 0.15);
      ctx.lineWidth = 0.7; ctx.stroke();
    }
    ctx.restore();
    const browY = y - sp.ry - 1.55;
    const drop = sp.brow;
    ctx.beginPath();
    ctx.moveTo(ex - s * 2.5, browY + drop * 0.2);
    ctx.quadraticCurveTo(ex, browY - 0.7 + drop * 0.15, ex + s * 2.7, browY - drop);
    ctx.lineWidth = 1.15; ctx.strokeStyle = '#1a1014'; ctx.lineCap = 'round'; ctx.stroke();
  }
}
function paintFaceMarks(ctx, look, mouth, masked) {
  ctx.save();
  ctx.globalAlpha = 0.42;
  ctx.fillStyle = mix(look.skin || '#f5c9a0', '#e07070', 0.55);
  ctx.beginPath(); ctx.ellipse(-6.1, -32.4, 1.7, 0.85, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(6.1, -32.4, 1.7, 0.85, 0, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  if (masked) return;
  ctx.strokeStyle = shade(look.skin || '#f5c9a0', -0.35);
  ctx.lineWidth = 0.55; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(0.1, -33.2); ctx.quadraticCurveTo(0.7, -32.2, 0.15, -31.7); ctx.stroke();
  ctx.strokeStyle = INK; ctx.lineWidth = 0.75;
  if (mouth > 0.05) {
    const o = Math.min(1, mouth);
    ctx.beginPath(); ctx.ellipse(0.1, -29.5, 1.15 + o * 0.35, 0.45 + o * 1.2, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#8e2f3c'; ctx.fill(); ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.moveTo(-1.05, -29.55);
    ctx.quadraticCurveTo(0.15, -29.15, 1.35, -29.85);
    ctx.stroke();
  }
}

function warriorTorso(fem) {
  const k = fem ? 0.9 : 1;
  const X = (n) => +(n * k).toFixed(2);
  return [
    { d: ['M', X(-8), -15.2, 'L', X(8), -15.2, 'L', X(9.2), -7.4, 'Q', 0, -5.2, X(-9.2), -7.4, 'Z'], role: 'metal', w: 1.3 },
    { d: ['M', X(-8.6), -25.2, 'Q', X(-10), -19, X(-7.4), -14.4, 'L', X(7.4), -14.4, 'Q', X(10), -19, X(8.6), -25.2, 'Q', 0, -26.6, X(-8.6), -25.2, 'Z'], role: 'metal', w: 1.4 },
    { d: ['M', X(-3.4), -23.2, 'L', X(3.4), -23.2, 'L', X(4.6), -6.6, 'Q', 0, -4.8, X(-4.6), -6.6, 'Z'], role: 'cloth', w: 1.05 },
    { d: ['M', X(-1.2), -22, 'Q', X(-2.4), -14, X(-1.4), -7], role: 'clothD', fill: 0, w: 0.7 },
    { d: ['M', X(1.2), -22, 'Q', X(2.4), -14, X(1.4), -7], role: 'clothD', fill: 0, w: 0.7 },
    { d: ['M', X(-7.2), -24.4, 'Q', 0, -25.8, X(7.2), -24.4], role: 'gold', fill: 0, w: 0.95 },
    { d: ['M', X(-7), -14.6, 'L', X(7), -14.6], role: 'gold', fill: 0, w: 1.05 },
    { d: ['M', 0, -22.4, 'L', X(2.4), -19.2, 'L', 0, -16.2, 'L', X(-2.4), -19.2, 'Z'], role: 'gold', w: 0.7 },
    { d: ell(0, -19.2, 0.7, 0.7), role: 'cloth', w: 0.45 },
    { d: ell(0, -14.2, 1.55, 1.15), role: 'gold', w: 0.65 },
    { d: ['M', X(-6.4), -12, 'L', X(-2), -12.4, 'L', X(-1.2), -8.2, 'L', X(-6.8), -8.6, 'Z'], role: 'metal', w: 0.8 },
    { d: ['M', X(6.4), -12, 'L', X(2), -12.4, 'L', X(1.2), -8.2, 'L', X(6.8), -8.6, 'Z'], role: 'metal', w: 0.8 },
  ];
}
function warriorCape() {
  return [
    { d: ['M', -5, -24, 'Q', -16, -20, -22, -8, 'Q', -20, -1, -12, -3.2, 'Q', -14, -8, -8, -6, 'L', 7, -23.2, 'Z'], role: 'cloth', w: 1.35 },
    { d: ['M', -8, -20, 'Q', -14, -12, -15, -5], role: 'clothD', fill: 0, w: 0.8 },
    { d: ['M', -18.5, -4.2, 'Q', -12, -2.2, -7, -5.2], role: 'gold', fill: 0, w: 1 },
    { d: ['M', -14, -14, 'L', -12.2, -12, 'L', -13.4, -10.2, 'Z'], role: 'gold', w: 0.45 },
  ];
}
function horns() {
  return [
    { d: ['M', -11.2, -40.2, 'Q', 0, -47.2, 11.2, -40.2, 'L', 9.4, -36.6, 'Q', 0, -42.4, -9.4, -36.6, 'Z'], role: 'metal', w: 1.15 },
    { d: ['M', -8.4, -39.4, 'Q', 0, -44, 8.4, -39.4], role: 'gold', fill: 0, w: 0.8 },
    { d: ['M', -7.6, -43, 'Q', -13.5, -50, -5.2, -55.2, 'Q', -3.4, -49, -4.6, -43.4, 'Z'], role: 'gold', w: 0.95 },
    { d: ['M', 7.6, -43, 'Q', 13.5, -50, 5.2, -55.2, 'Q', 3.4, -49, 4.6, -43.4, 'Z'], role: 'gold', w: 0.95 },
    { d: ['M', -11.6, -38, 'L', -13.4, -31.6, 'L', -10.2, -30.8, 'L', -8.8, -36.6, 'Z'], role: 'metal', w: 0.8 },
    { d: ['M', 11.6, -38, 'L', 13.4, -31.6, 'L', 10.2, -30.8, 'L', 8.8, -36.6, 'Z'], role: 'metal', w: 0.8 },
    { d: ['M', -12.2, -33.4, 'L', -10.6, -32.6], role: 'gold', fill: 0, w: 0.55 },
    { d: ['M', 12.2, -33.4, 'L', 10.6, -32.6], role: 'gold', fill: 0, w: 0.55 },
  ];
}

function mageRobe() {
  return [
    { d: ['M', -8, -24.6, 'Q', -14, -8, -12.4, -1.2, 'L', 12.4, -1.2, 'Q', 14, -8, 8, -24.6, 'Q', 0, -26.4, -8, -24.6, 'Z'], role: 'cloth', w: 1.4 },
    { d: ['M', -6, -22, 'Q', -8, -10, -7, -2], role: 'clothD', fill: 0, w: 0.75 },
    { d: ['M', 5, -20, 'Q', 8, -8, 7, -2], role: 'clothD', fill: 0, w: 0.7 },
    { d: ['M', -10.6, -2.2, 'Q', 0, -4.4, 10.6, -2.2], role: 'gold', fill: 0, w: 1.15 },
    { d: ['M', -9.2, -4.6, 'Q', 0, -6.4, 9.2, -4.6], role: 'gold', fill: 0, w: 0.7 },
    { d: ['M', 0, -21.6, 'L', 1.5, -19.4, 'L', 0, -17.2, 'L', -1.5, -19.4, 'Z'], role: 'gold', w: 0.55 },
    { d: ell(0, -14.6, 1.3, 1.3), role: 'gold', w: 0.55 },
    { d: ['M', -4.2, -16, 'L', -2.8, -14.2, 'L', -4.2, -12.4, 'L', -5.6, -14.2, 'Z'], role: 'gold', w: 0.4 },
    { d: ['M', 3.4, -12, 'L', 4.6, -10.4, 'L', 3.4, -8.8, 'L', 2.2, -10.4, 'Z'], role: 'gold', w: 0.4 },
    { d: ['M', -2.2, -9, 'L', -1, -7.4, 'L', -2.2, -5.8, 'L', -3.4, -7.4, 'Z'], role: 'gold', w: 0.4 },
    { d: ['M', 1.2, -18.5, 'L', 2.2, -17.2, 'L', 1.2, -15.9, 'L', 0.2, -17.2, 'Z'], role: 'gold', w: 0.35 },
  ];
}
function mageHat() {
  return [
    { d: ['M', -12.4, -40, 'Q', -4, -44, 0, -40, 'L', 1.4, -42, 'Q', -2, -58, -7, -52, 'Q', -1, -56, 2, -46, 'Q', 8, -40, 12.4, -38.4, 'L', 11, -36.2, 'Q', 0, -40.6, -11, -36.6, 'Z'], role: 'cloth', w: 1.25 },
    { d: ell(0, -41.2, 13.4, 2.3), role: 'cloth', w: 1.05 },
    { d: ['M', -10, -41.2, 'Q', 0, -43.2, 10, -41.2], role: 'gold', fill: 0, w: 0.85 },
    { d: ell(8.4, -39.6, 1.3, 1.6), role: 'gold', w: 0.5 },
  ];
}
function mageCape() {
  return [
    { d: ['M', -7, -23, 'Q', -16, -16, -15, -2, 'L', 15, -2, 'Q', 16, -16, 7, -23, 'Z'], role: 'clothD', w: 1.2 },
    { d: ['M', -12, -3.2, 'Q', 0, -5.2, 12, -3.2], role: 'gold', fill: 0, w: 0.8 },
  ];
}

function archerTorso(fem) {
  const k = fem ? 0.92 : 1;
  const X = (n) => +(n * k).toFixed(2);
  return [
    { d: ['M', X(-5.2), -14, 'L', X(5.2), -14, 'L', X(4.4), -2.2, 'L', X(-4.4), -2.2, 'Z'], role: 'boot', w: 1 },
    { d: ['M', X(-7.6), -24.8, 'L', X(7.6), -24.8, 'L', X(6.4), -13.6, 'L', X(-6.4), -13.6, 'Z'], role: 'cloth', w: 1.3 },
    { d: ['M', X(-7.2), -24.2, 'Q', 0, -27.2, X(7.2), -24.2, 'L', X(8.4), -20.4, 'L', X(4), -21.6, 'L', 0, -19.2, 'L', X(-4), -21.6, 'L', X(-8.4), -20.4, 'Z'], role: 'white', w: 1.05 },
    { d: ['M', X(-6.6), -23.6, 'L', X(6.6), -23.6], role: 'gold', fill: 0, w: 0.9 },
    { d: ['M', X(-6.2), -14.2, 'L', X(6.2), -14.2], role: 'gold', fill: 0, w: 1 },
    { d: ell(0, -18.6, 1.35, 1.15), role: 'gold', w: 0.55 },
    { d: ['M', X(-3.4), -22, 'L', 0, -16.8, 'L', X(3.4), -22], role: 'gold', fill: 0, w: 0.55 },
    { d: ['M', -1.1, -22.4, 'L', 1.1, -22.4, 'L', 0.6, -15.2, 'L', -0.6, -15.2, 'Z'], role: 'clothD', w: 0.5 },
  ];
}
function archerCape() {
  return [
    { d: ['M', -4, -22, 'Q', -14, -16, -16, -4, 'L', 12, -4, 'Q', 14, -16, 6, -22, 'Z'], role: 'cloth', w: 1.2 },
    { d: ['M', -13, -5, 'Q', 0, -7, 10, -5], role: 'gold', fill: 0, w: 0.85 },
  ];
}
function archerGear() {
  return [
    { d: ['M', -8, -42.4, 'Q', 0, -46.2, 8, -42.4, 'L', 7, -40.6, 'Q', 0, -43.4, -7, -40.6, 'Z'], role: 'gold', w: 0.8 },
    { d: ['M', 6.2, -44, 'Q', 10, -52, 13.4, -46, 'Q', 10.2, -44, 7.4, -42.2, 'Z'], role: 'white', w: 0.7 },
    { d: ['M', 7.2, -45, 'Q', 9.4, -50, 11.6, -46], role: 'cloth', fill: 0, w: 0.55 },
  ];
}

function thiefTorso() {
  return [
    { d: ['M', -5, -13.6, 'L', 5, -13.6, 'L', 4.2, -1.6, 'L', -4.2, -1.6, 'Z'], role: 'metal', w: 1 },
    { d: ['M', -7.8, -24.6, 'L', 7.8, -24.6, 'L', 6.2, -13.4, 'L', -6.2, -13.4, 'Z'], role: 'metal', w: 1.3 },
    { d: ['M', -6.8, -23.6, 'L', 6.8, -23.6, 'L', 5.6, -14.4, 'L', -5.6, -14.4, 'Z'], role: 'metalD', w: 0.6 },
    { d: ['M', -6.4, -23.8, 'L', 6.4, -23.8], role: 'cloth', fill: 0, w: 0.9 },
    { d: ['M', -6, -14.2, 'L', 6, -14.2], role: 'gold', fill: 0, w: 0.85 },
    { d: ['M', 0, -21.6, 'L', 2.1, -18.8, 'L', 0, -16, 'L', -2.1, -18.8, 'Z'], role: 'cloth', w: 0.65 },
    { d: ell(0, -18.8, 0.55, 0.55), role: 'gold', w: 0.35 },
  ];
}
function thiefScarf() {
  return [
    { d: ['M', -4, -24, 'Q', -12, -20, -18, -12, 'Q', -20, -8, -14, -9, 'Q', -10, -14, -4, -16, 'Z'], role: 'cloth', w: 1.15 },
    { d: ['M', -2, -22.5, 'Q', 6, -20, 10, -16, 'L', 8, -14.4, 'Q', 4, -18, -2, -20.4, 'Z'], role: 'cloth', w: 0.9 },
    { d: ['M', -14, -11, 'Q', -16, -8, -12, -9.5], role: 'gold', fill: 0, w: 0.55 },
  ];
}
function thiefMask() {
  return [
    { d: ['M', -11.6, -32.6, 'Q', -13.2, -42, -5.5, -47.4, 'Q', 0, -49.2, 5.5, -47.4, 'Q', 13.2, -42, 11.6, -32.6, 'L', 8.6, -32.8, 'Q', 6, -44.6, 0, -45.8, 'Q', -6, -44.6, -8.6, -32.8, 'Z'], role: 'metal', w: 1.15 },
    { d: ['M', -12.2, -33.8, 'L', -7.4, -33.4, 'L', -6.6, -26.2, 'Q', -10.2, -24.6, -12.8, -28.4, 'Z'], role: 'metal', w: 0.9 },
    { d: ['M', 12.2, -33.8, 'L', 7.4, -33.4, 'L', 6.6, -26.2, 'Q', 10.2, -24.6, 12.8, -28.4, 'Z'], role: 'metal', w: 0.9 },
    { d: ['M', -7.2, -31.4, 'Q', 0, -32.8, 7.2, -31.4, 'L', 6.2, -25.4, 'Q', 0, -24.2, -6.2, -25.4, 'Z'], role: 'metalD', w: 1.05 },
    { d: ['M', -4.2, -30.6, 'Q', -3.1, -27.6, -4.6, -25.6], role: 'metalL', fill: 0, w: 0.45 },
    { d: ['M', 0.2, -31.6, 'Q', 1.2, -28, 0.15, -25.2], role: 'metalL', fill: 0, w: 0.4 },
    { d: ['M', 4.1, -30.4, 'Q', 3.1, -27.6, 4.5, -25.8], role: 'metalL', fill: 0, w: 0.4 },
    { d: ['M', -9.4, -39.6, 'Q', 0, -42.2, 9.4, -39.6, 'L', 9, -37.4, 'Q', 0, -39.6, -9, -37.4, 'Z'], role: 'cloth', w: 0.75 },
  ];
}

function plainTorso(outfit, fem) {
  const skirt = outfit === 'dress' || outfit === 'blouse' || outfit === 'robe' || fem && outfit !== 'vest';
  const shapes = [];
  if (skirt) {
    shapes.push({ d: ['M', -7, -14.6, 'L', 7, -14.6, 'L', 11, -2.2, 'L', -11, -2.2, 'Z'], role: 'cloth', w: 1.2 });
    for (const px of [-6, -2, 2, 6]) shapes.push({ d: ['M', px * 0.6, -14, 'L', px, -2.6], role: 'clothD', fill: 0, w: 0.55 });
  } else {
    shapes.push({ d: ['M', -6.2, -14.4, 'L', 6.2, -14.4, 'L', 5, -2, 'L', -5, -2, 'Z'], role: 'metal', w: 1.05 });
  }
  const shirt = outfit === 'tunic' || outfit === 'blouse' || outfit === 'robe';
  shapes.push({ d: ['M', -7.4, -24.6, 'L', 7.4, -24.6, 'L', 6.2, -14.2, 'L', -6.2, -14.2, 'Z'], role: shirt ? 'white' : 'cloth', w: 1.2 });
  shapes.push({ d: ['M', -6.6, -24, 'Q', 0, -26, 6.6, -24], role: 'gold', fill: 0, w: 0.75 });
  shapes.push({ d: ell(0, -14.4, 1.4, 1), role: 'gold', w: 0.5 });
  if (outfit === 'cloak' || outfit === 'robe') {
    shapes.push({ d: ['M', -6, -22, 'Q', -13, -12, -12, -2, 'L', 12, -2, 'Q', 13, -12, 6, -22, 'Z'], role: 'clothD', w: 1 });
  }
  return shapes;
}

function uniformTorso(uni, fem) {
  const skirt = uni === 'sailor' || (uni === 'blazer' && fem);
  const shapes = [];
  if (skirt) {
    shapes.push({ d: ['M', -7.2, -14.2, 'L', 7.2, -14.2, 'L', 11.6, -2.4, 'L', -11.6, -2.4, 'Z'], role: 'cloth', w: 1.2 });
    for (const px of [-7, -2.4, 2.4, 7]) shapes.push({ d: ['M', px * 0.55, -13.6, 'L', px, -2.8], role: 'clothD', fill: 0, w: 0.6 });
    shapes.push({ d: ['M', -9.4, -3.2, 'Q', 0, -4.6, 9.4, -3.2], role: 'gold', fill: 0, w: 0.65 });
  } else {
    shapes.push({ d: ['M', -5.6, -14.2, 'L', 5.6, -14.2, 'L', 4.6, -2, 'L', -4.6, -2, 'Z'], role: 'metal', w: 1.05 });
    shapes.push({ d: ['M', -1.6, -13.6, 'L', -1.6, -2.4], role: 'metalL', fill: 0, w: 0.5 });
    shapes.push({ d: ['M', 1.6, -13.6, 'L', 1.6, -2.4], role: 'metalL', fill: 0, w: 0.5 });
  }
  if (uni === 'gakuran') {
    shapes.push(
      { d: ['M', -7.6, -25.4, 'L', 7.6, -25.4, 'L', 6.6, -14, 'L', -6.6, -14, 'Z'], role: 'cloth', w: 1.3 },
      { d: ['M', -4.2, -26.6, 'L', 4.2, -26.6, 'L', 3.4, -23.2, 'L', -3.4, -23.2, 'Z'], role: 'clothD', w: 0.8 },
      { d: ell(0, -22.2, 0.45, 0.45), role: 'gold', w: 0.3 },
      { d: ell(0, -19.6, 0.45, 0.45), role: 'gold', w: 0.3 },
      { d: ell(0, -17, 0.45, 0.45), role: 'gold', w: 0.3 },
      { d: ['M', -6.8, -24.6, 'Q', 0, -23.2, 6.8, -24.6], role: 'gold', fill: 0, w: 0.7 },
    );
  } else if (uni === 'sailor') {
    shapes.push(
      { d: ['M', -7.2, -24.8, 'L', 7.2, -24.8, 'L', 6.2, -14.2, 'L', -6.2, -14.2, 'Z'], role: 'white', w: 1.15 },
      { d: ['M', -6.2, -24.2, 'L', 0, -22.2, 'L', 6.2, -24.2, 'L', 9.2, -17.2, 'L', 4.6, -16.2, 'L', 0, -20.4, 'L', -4.6, -16.2, 'L', -9.2, -17.2, 'Z'], role: 'cloth', w: 1.1 },
      { d: ['M', -6.4, -19.4, 'Q', -2, -21.2, 0, -20.2], role: 'white', fill: 0, w: 0.7 },
      { d: ['M', 6.4, -19.4, 'Q', 2, -21.2, 0, -20.2], role: 'white', fill: 0, w: 0.7 },
      { d: ['M', -2.3, -21.6, 'L', 2.3, -21.6, 'L', 1.2, -15.2, 'L', -1.2, -15.2, 'Z'], role: 'cloth', w: 0.75 },
      { d: ell(0, -21.4, 1.5, 1.15), role: 'clothL', w: 0.55 },
    );
  } else {
    shapes.push(
      { d: ['M', -6.8, -24.6, 'L', 6.8, -24.6, 'L', 5.8, -14.2, 'L', -5.8, -14.2, 'Z'], role: 'white', w: 1.1 },
      { d: ['M', -8, -24.8, 'L', -1.2, -23.6, 'L', -2.2, -14, 'L', -7.4, -14.4, 'Z'], role: 'cloth', w: 1.1 },
      { d: ['M', 8, -24.8, 'L', 1.2, -23.6, 'L', 2.2, -14, 'L', 7.4, -14.4, 'Z'], role: 'cloth', w: 1.1 },
      { d: ['M', -6.6, -24, 'Q', -3.2, -20, -2, -14.2], role: 'gold', fill: 0, w: 0.65 },
      { d: ['M', 6.6, -24, 'Q', 3.2, -20, 2, -14.2], role: 'gold', fill: 0, w: 0.65 },
      { d: ['M', -1.05, -22.6, 'L', 1.05, -22.6, 'L', 0.6, -15.4, 'L', -0.6, -15.4, 'Z'], role: 'clothD', w: 0.55 },
      { d: ell(-5.2, -20.4, 0.4, 0.4), role: 'gold', w: 0.3 },
      { d: ell(5.2, -20.4, 0.4, 0.4), role: 'gold', w: 0.3 },
    );
  }
  return shapes;
}

function legShapes(s, kind) {
  const hx = s * 3.5, hy = -12.4;
  const fx = s * 4.3, fy = -1.4;
  const boot = kind === 'boot';
  const shapes = [
    { d: stadium(hx, hy, fx, fy + 2, boot ? 2.5 : 2.15), role: boot ? 'metal' : 'white', w: 1 },
  ];
  if (boot) {
    shapes.push(
      { d: ['M', fx - s * 3.2, -4.2, 'L', fx + s * 3.4, -3.6, 'L', fx + s * 3.6, -0.4, 'Q', fx, 0.8, fx - s * 3.4, -0.6, 'Z'], role: 'metal', w: 1.05 },
      { d: ['M', fx - s * 2.2, -3.2, 'L', fx + s * 2.4, -2.8], role: 'gold', fill: 0, w: 0.7 },
    );
  } else {
    shapes.push(
      { d: ['M', fx - s * 2.2, -6.2, 'L', fx + s * 2.2, -6.2, 'L', fx + s * 2.3, -3.2, 'L', fx - s * 2.3, -3.2, 'Z'], role: 'white', w: 0.7 },
      { d: ['M', fx - s * 1.6, -4.2, 'L', fx + s * 1.6, -4.2], role: 'cloth', fill: 0, w: 0.55 },
      { d: ['M', fx - s * 3.2, -3.4, 'Q', fx - s * 3.6, -0.6, fx - s * 0.4, -0.2, 'L', fx + s * 4.2, -0.2, 'Q', fx + s * 4.6, -1.6, fx + s * 3.2, -3.2, 'Z'], role: 'boot', w: 0.9 },
      { d: ['M', fx - s * 1.4, -2.2, 'L', fx + s * 2.6, -2.4], role: 'gold', fill: 0, w: 0.55 },
    );
  }
  return shapes;
}

function armShapes(s, kind) {
  const px = s * 6.2, py = -23.2;
  const hx = s * 9.2, hy = -16.2;
  const plate = kind === 'plate';
  const shapes = [
    { d: stadium(px, py, hx, hy, plate ? 2.7 : 2.35), role: plate ? 'metal' : kind === 'cloth' ? 'cloth' : 'white', w: 1.15 },
  ];
  if (plate) {
    shapes.push(
      { d: ['M', px - s * 1.2, py - 2.4, 'Q', px + s * 4.2, py - 3.4, px + s * 4.8, py + 1.6, 'Q', px + s * 2.2, py + 3.2, px - s * 1.6, py + 1.4, 'Z'], role: 'metal', w: 1 },
      { d: ['M', px + s * 0.4, py - 1.6, 'Q', px + s * 3.2, py - 1.2, px + s * 3.4, py + 1.2], role: 'gold', fill: 0, w: 0.7 },
      { d: stadium(hx - s * 0.4, hy - 1.6, hx, hy + 0.4, 2.1), role: 'metalD', w: 0.8 },
      { d: ['M', hx - s * 1.6, hy - 0.4, 'L', hx + s * 1.4, hy - 0.8], role: 'gold', fill: 0, w: 0.55 },
    );
  }
  return shapes;
}

function swordShapes(wood) {
  const blade = wood ? 'bootL' : 'white';
  const grain = wood ? 'bootD' : 'gold';
  const grip = wood ? 'boot' : 'metal';
  return [
    { d: stadium(0, -5.2, 0, 2.4, 1.3), role: grip, w: 0.95 },
    { d: ['M', -1.7, -2.2, 'L', 1.7, -2.2, 'L', 1.7, 0.6, 'L', -1.7, 0.6, 'Z'], role: grain, w: 0.45 },
    { d: ['M', -3.8, 1.5, 'L', 3.8, 1.5, 'L', 2.9, 3.5, 'L', -2.9, 3.5, 'Z'], role: wood ? 'bootD' : 'gold', w: 0.8 },
    { d: ['M', -2.3, 3.2, 'L', 2.3, 3.2, 'L', 1.4, 18.2, 'L', 0, 22.8, 'L', -1.4, 18.2, 'Z'], role: blade, w: 1.2 },
    { d: ['M', -0.35, 5.2, 'Q', 0.55, 12, -0.15, 18.2], role: grain, fill: 0, w: 0.5 },
    { d: ['M', 0.7, 6, 'L', 0.85, 16], role: wood ? 'white' : 'goldL', fill: 0, w: 0.35 },
  ];
}
function woodStaffShapes() {
  return [
    { d: stadium(0, -7, 0, 34, 1.45), role: 'boot', w: 1.1 },
    { d: ['M', -0.45, -2, 'Q', 0.7, 12, -0.2, 28], role: 'bootD', fill: 0, w: 0.5 },
    { d: ['M', -2.3, -6.4, 'L', 2.3, -6.4, 'L', 1.6, -3.6, 'L', -1.6, -3.6, 'Z'], role: 'bootD', w: 0.75 },
    { d: ell(0, 35.2, 2.3, 2.3), role: 'boot', w: 0.85 },
    { d: ['M', -1.7, 1.2, 'L', 1.7, 1.2, 'L', 1.7, 5.4, 'L', -1.7, 5.4, 'Z'], role: 'bootD', w: 0.55 },
    { d: ['M', -1.5, 14, 'L', 1.5, 14, 'L', 1.5, 16.2, 'L', -1.5, 16.2, 'Z'], role: 'bootD', w: 0.45 },
  ];
}
function scytheShapes(god) {
  const main = god ? 'gold' : 'metal';
  const edge = god ? 'goldL' : 'white';
  return [
    { d: stadium(0, -6, 0, 30, 1.35), role: 'metal', w: 0.9 },
    { d: ['M', -1.8, -4, 'L', 1.8, -4, 'L', 1.8, -1.2, 'L', -1.8, -1.2, 'Z'], role: 'gold', w: 0.5 },
    { d: ['M', -1.8, 6, 'L', 1.8, 6, 'L', 1.8, 8, 'L', -1.8, 8, 'Z'], role: 'gold', w: 0.45 },
    { d: ['M', -1.8, 16, 'L', 1.8, 16, 'L', 1.8, 18, 'L', -1.8, 18, 'Z'], role: 'gold', w: 0.45 },
    { d: ['M', 3, 18, 'Q', -10, 14, -18, 28, 'Q', -20, 40, -2, 42, 'Q', -16, 36, -12, 28, 'Q', -4, 22, 4, 26, 'Z'], role: main, w: 1.2 },
    { d: ['M', 1, 24, 'Q', -8, 22, -14, 30, 'Q', -12, 36, -4, 37], role: edge, fill: 0, w: 0.7 },
    { d: ell(-6, 30, 1.5, 1.5), role: 'cloth', w: 0.55 },
    { d: ['M', -2, 20, 'L', 3.2, 23, 'L', 2.4, 26, 'L', -3, 23.2, 'Z'], role: 'gold', w: 0.6 },
  ];
}
function staffShapes(god) {
  return [
    { d: stadium(0, -8, 0, 38, 1.25), role: 'metal', w: 0.9 },
    { d: ['M', -2, -6, 'L', 2, -6, 'L', 2, -3.2, 'L', -2, -3.2, 'Z'], role: 'gold', w: 0.5 },
    { d: ['M', -1.8, 8, 'L', 1.8, 8, 'L', 1.8, 10.2, 'L', -1.8, 10.2, 'Z'], role: 'gold', w: 0.45 },
    { d: ['M', -1.8, 20, 'L', 1.8, 20, 'L', 1.8, 22.2, 'L', -1.8, 22.2, 'Z'], role: 'gold', w: 0.45 },
    { d: ['M', -1.6, 32, 'Q', -8, 34, -7.4, 42, 'Q', -6, 48, -2, 46, 'Q', -5, 40, -1.2, 36, 'Z'], role: 'gold', w: 0.8 },
    { d: ['M', 1.6, 32, 'Q', 8, 34, 7.4, 42, 'Q', 6, 48, 2, 46, 'Q', 5, 40, 1.2, 36, 'Z'], role: 'gold', w: 0.8 },
    { d: ell(0, 44, god ? 5.2 : 3.6, god ? 5.2 : 3.6), role: god ? 'cloth' : 'gold', w: 1 },
    { d: ell(-1.6, 42.2, 1.4, 1.4), role: 'white', w: 0, cel: 0 },
  ];
}
function bowShapes(god, wood) {
  const limb = god ? 'white' : (wood ? 'boot' : 'metal');
  const lite = god ? 'gold' : (wood ? 'bootL' : 'gold');
  const grip = god ? 'gold' : (wood ? 'bootD' : 'metalD');
  const shapes = [
    { d: ['M', -0.2, -4.6, 'Q', 7.4, -10, 1.4, -16.4, 'L', -0.2, -15.2, 'Q', 4.4, -9, 0.8, -3.4, 'Z'], role: limb, w: 1.1 },
    { d: ['M', -0.2, 4.6, 'Q', 7.4, 10, 1.4, 16.4, 'L', -0.2, 15.2, 'Q', 4.4, 9, 0.8, 3.4, 'Z'], role: limb, w: 1.1 },
    { d: ['M', 2.4, -9, 'Q', 5.6, -12.2, 2.2, -14.6], role: lite, fill: 0, w: 0.55 },
    { d: ['M', 2.4, 9, 'Q', 5.6, 12.2, 2.2, 14.6], role: lite, fill: 0, w: 0.55 },
    { d: ['M', -1.45, -5.4, 'L', 1.65, -4.6, 'L', 1.65, 4.6, 'L', -1.45, 5.4, 'Z'], role: grip, w: 0.95 },
    { d: ['M', -0.9, -1.5, 'L', 1.15, -1.5, 'L', 1.15, 1.5, 'L', -0.9, 1.5, 'Z'], role: god ? 'goldL' : (wood ? 'boot' : 'gold'), w: 0.4 },
  ];
  if (god) {
    for (const e of [-1, 1]) {
      shapes.push(
        { d: ['M', 2.2, e * 5.5, 'Q', 9, e * 9, 12.2, e * 11.5, 'Q', 7.4, e * 8, 2, e * 4.4, 'Z'], role: 'white', w: 0.55 },
        { d: ['M', 2.6, e * 10.5, 'Q', 8, e * 15, 10.4, e * 17.2, 'Q', 6, e * 13, 1.6, e * 9.4, 'Z'], role: 'white', w: 0.5 },
      );
    }
  }
  return shapes;
}
function daggerShapes(god, wood) {
  if (wood) {
    return [
      { d: ['M', -1.35, 2.2, 'Q', -1.9, 7, 0, 12.4, 'Q', 1.9, 7, 1.35, 2.2, 'Z'], role: 'bootL', w: 0.95 },
      { d: ['M', -0.25, 3.2, 'L', 0.2, 10.2], role: 'bootD', fill: 0, w: 0.4 },
      { d: ['M', -2.9, 1.1, 'L', 2.9, 1.1, 'L', 2.2, 2.9, 'L', -2.2, 2.9, 'Z'], role: 'boot', w: 0.7 },
      { d: stadium(0, -3.6, 0, 1.2, 1.05), role: 'bootD', w: 0.75 },
    ];
  }
  return [
    { d: ['M', -1.5, 2, 'Q', -2.2, 8, 0, god ? 15 : 11, 'Q', 2.2, 8, 1.5, 2, 'Z'], role: god ? 'cloth' : 'white', w: 0.85 },
    { d: ['M', -0.4, 3, 'L', 0.2, god ? 12 : 9], role: 'white', fill: 0, w: 0.45 },
    { d: ['M', -3.2, 1.2, 'L', 3.2, 1.2, 'L', 2.6, 3.2, 'L', -2.6, 3.2, 'Z'], role: 'gold', w: 0.6 },
    { d: stadium(0, -3.2, 0, 1.2, 1.15), role: 'metal', w: 0.7 },
    { d: ell(0, -3.6, 1.3, 1.1), role: 'gold', w: 0.45 },
  ];
}

const BOX = {
  cape: { x: -26, y: -32, w: 44, h: 34 },
  hairB: { x: -16, y: -58, w: 42, h: 52 },
  torso: { x: -18, y: -30, w: 36, h: 32 },
  legR: { x: 0, y: -16, w: 12, h: 18 },
  legL: { x: -12, y: -16, w: 12, h: 18 },
  armR: { x: 2, y: -30, w: 16, h: 18 },
  armL: { x: -18, y: -30, w: 16, h: 18 },
  face: { x: -16, y: -52, w: 32, h: 30 },
  hairF: { x: -18, y: -60, w: 36, h: 40 },
  gear: { x: -16, y: -62, w: 34, h: 42 },
  sword: { x: -8, y: -8, w: 16, h: 34 },
  scythe: { x: -24, y: -12, w: 34, h: 58 },
  staff: { x: -12, y: -12, w: 24, h: 64 },
  bow: { x: -6, y: -22, w: 24, h: 44 },
  dagger: { x: -6, y: -8, w: 12, h: 26 },
};

function handOf(s, ang, bob) {
  const px = s * 6.2, py = -23.2 + bob;
  const hx = s * 9.2, hy = -16.2 + bob;
  const c = Math.cos(-ang), sn = Math.sin(-ang);
  const dx = hx - px, dy = hy - py;
  return [px + dx * c - dy * sn, py + dx * sn + dy * c];
}

function paintWeaponLive(ctx, kind, god, pull, arrow, t) {
  if (kind === 'bow') {
    ctx.save();
    ctx.lineCap = 'round';
    const stringX = -6.2 - (pull > 0.02 ? 6.4 * pull : 0);
    const tipY = 15.8;
    ctx.strokeStyle = god ? '#fff6d0' : '#efe2c4';
    ctx.lineWidth = 0.75;
    ctx.beginPath(); ctx.moveTo(-0.4, -tipY); ctx.lineTo(stringX, 0); ctx.lineTo(-0.4, tipY); ctx.stroke();
    if (god) {
      ctx.strokeStyle = 'rgba(255,233,168,0.85)';
      ctx.lineWidth = 0.6;
      ctx.beginPath(); ctx.ellipse(1, 0, 5, 5, 0, 0, Math.PI * 2); ctx.stroke();
      const pulse = (t * 3) % (Math.PI * 2);
      for (let i = 0; i < 4; i++) {
        const a = pulse + i * 1.6;
        const x = 6 + Math.cos(a) * 4;
        const y = Math.sin(a * 1.3) * 8;
        ctx.fillStyle = 'rgba(255,244,200,0.9)';
        ctx.beginPath(); ctx.ellipse(x, y, 0.45, 0.45, 0, 0, Math.PI * 2); ctx.fill();
      }
    }
    if (arrow && pull > 0.02) {
      ctx.strokeStyle = god ? '#fff6c8' : '#e6d2a4';
      ctx.lineWidth = 0.8;
      ctx.beginPath(); ctx.moveTo(stringX, 0); ctx.lineTo(14, 0); ctx.stroke();
      ctx.fillStyle = '#f2c14e';
      ctx.beginPath(); ctx.moveTo(14, 0); ctx.lineTo(11.2, -1.3); ctx.lineTo(11.2, 1.3); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }
}

function drawHand(ctx, x, y, pal, plate) {
  ctx.beginPath();
  ctx.ellipse(x, y, plate ? 2.35 : 2.5, 2.15, 0, 0, Math.PI * 2);
  ctx.fillStyle = plate ? pal.metal : pal.skin;
  ctx.fill();
  ctx.lineWidth = 0.75;
  ctx.strokeStyle = pal.ink;
  ctx.stroke();
}

function lieOf(ctx) {
  try {
    const m = ctx.getTransform?.();
    if (!m || typeof m.a !== 'number') return { gx: 0, k: 0 };
    const det = m.a * m.d - m.b * m.c;
    if (!det) return { gx: 0, k: 0 };
    let gx = -m.c / det;
    const gl = Math.hypot(gx, m.a / det) || 1;
    gx /= gl;
    const side = Math.abs(gx);
    const k = side <= 0.45 ? 0 : Math.min(1, (side - 0.45) / 0.55);
    return { gx, k };
  } catch { return { gx: 0, k: 0 }; }
}

function buildSet(look, pose, pal) {
  const cls = pose.cls;
  const school = pose.school;
  const fem = look.body === 'female';
  const tier = pose.weapon ? pose.weapon.tierIndex : -1;
  const god = tier === 4;
  const wood = tier === 0;
  const uni = pose.uni || (fem ? 'sailor' : 'gakuran');
  let torso, cape = [], gear = [];
  let armKind = 'white';
  let legKind = school && !pose.worn.shoes ? 'loafer' : 'boot';
  if (school) {
    torso = uniformTorso(uni, fem);
    armKind = uni === 'gakuran' ? 'cloth' : 'white';
    if (pose.worn.hat) {
      gear = [
        { d: ['M', -11, -42, 'Q', 0, -50, 11, -42, 'L', 9, -39, 'Q', 0, -45, -9, -39, 'Z'], role: 'cloth', w: 1 },
        { d: ['M', -8, -40.4, 'Q', 0, -44, 8, -40.4], role: 'gold', fill: 0, w: 0.6 },
      ];
    }
  } else if (cls === 'Warrior') {
    torso = warriorTorso(fem);
    cape = warriorCape();
    gear = horns();
    armKind = 'plate';
  } else if (cls === 'Mage') {
    torso = mageRobe();
    cape = mageCape();
    gear = mageHat();
    armKind = 'cloth';
    legKind = 'boot';
  } else if (cls === 'Archer') {
    torso = archerTorso(fem);
    cape = archerCape();
    gear = archerGear();
    armKind = 'plate';
  } else if (cls === 'Thief') {
    torso = thiefTorso();
    cape = thiefScarf();
    gear = thiefMask();
    armKind = 'plate';
  } else {
    torso = plainTorso(look.outfit, fem);
    armKind = (look.outfit === 'tunic' || look.outfit === 'blouse' || look.outfit === 'robe') ? 'white' : 'cloth';
    if (look.outfit === 'cloak' || look.outfit === 'robe') cape = mageCape();
  }
  let kind = null;
  let wShapes = null;
  let wBox = null;
  if (pose.weapon && cls === 'Warrior') {
    kind = god ? 'scythe' : 'sword';
    wShapes = god ? scytheShapes(true) : swordShapes(wood);
    wBox = god ? BOX.scythe : BOX.sword;
  } else if (pose.weapon && cls === 'Mage') {
    kind = 'staff';
    wShapes = wood ? woodStaffShapes() : staffShapes(god);
    wBox = BOX.staff;
  } else if (pose.weapon && cls === 'Archer') {
    kind = 'bow';
    wShapes = bowShapes(god, wood);
    wBox = BOX.bow;
  } else if (pose.weapon && cls === 'Thief') {
    kind = 'dagger';
    wShapes = daggerShapes(god, wood);
    wBox = BOX.dagger;
  }
  return {
    cape: bake(cape, pal, BOX.cape),
    hairB: bake(hairBack(look.hairStyle), pal, BOX.hairB),
    torso: bake(torso, pal, BOX.torso),
    legL: bake(legShapes(-1, legKind), pal, BOX.legL),
    legR: bake(legShapes(1, legKind), pal, BOX.legR),
    armL: bake(armShapes(-1, armKind), pal, BOX.armL),
    armR: bake(armShapes(1, armKind), pal, BOX.armR),
    face: bake(faceShapes(fem), pal, BOX.face),
    hairF: bake(hairFront(look.hairStyle), pal, BOX.hairF),
    gear: bake(gear, pal, BOX.gear),
    weapon: wShapes ? bake(wShapes, pal, wBox) : null,
    kind, god, armKind,
  };
}

function cacheKey(look, pose) {
  const w = pose.weapon;
  return [
    look.body, look.skin, look.hair, look.hairStyle, look.eyes, look.eyeStyle,
    look.outfit, look.outfitColor, look.uniform || '',
    pose.cls || '', pose.school ? 1 : 0, pose.uni || '',
    pose.worn.hat ? 1 : 0, pose.worn.shoes ? 1 : 0,
    w ? w.tierIndex : '-', w ? w.id || '' : '',
  ].join('|');
}

export function paintDoll(ctx, look, pose) {
  const pal = palette(look);
  pal.eye = look.eyes;
  const bob = pose.bob || 0;
  const key = cacheKey(look, pose);
  let set = CACHE.get(key);
  if (!set) {
    set = buildSet(look, pose, pal);
    if (CACHE.size >= CACHE_MAX) CACHE.delete(CACHE.keys().next().value);
    CACHE.set(key, set);
  } else {
    CACHE.delete(key); CACHE.set(key, set);
  }
  ctx.save();
  const squash = pose.squash || 1;
  if (squash !== 1) ctx.scale(1 / squash, squash);
  if (pose.lean) ctx.rotate(pose.lean);
  const lie = lieOf(ctx);
  ctx.save();
  ctx.globalAlpha = 0.2;
  ctx.fillStyle = INK;
  ctx.beginPath(); ctx.ellipse(0, 0.4, 11, 2.1, 0, 0, Math.PI * 2); ctx.fill();
  ctx.restore();

  const idle = Math.sin((pose.t || 0) * 2.2) * 0.12;
  const capeRot = (pose.capeSway || 0) * 0.22 + (pose.capeFly || 0) * 0.35 + idle;
  const hairRot = (pose.hairSway || 0) * 0.2 + (pose.hairFly || 0) * 0.35;
  const neck = -27 + bob;
  const hip = -12;
  const spread = pose.legSpread || 0;

  const spin = (px, py, rot, fn) => {
    ctx.save();
    ctx.translate(px, py); ctx.rotate(rot); ctx.translate(-px, -py);
    fn();
    ctx.restore();
  };

  if (lie.k) ctx.translate(lie.gx * -4.2 * lie.k, 0);
  spin(-3.5, hip, spread * 0.42, () => blit(ctx, set.legL));
  spin(3.5, hip, -spread * 0.42, () => blit(ctx, set.legR));
  if (lie.k) ctx.translate(lie.gx * 4.2 * lie.k, 0);

  ctx.save();
  if (pose.torso) { ctx.translate(0, hip); ctx.rotate(pose.torso); ctx.translate(0, -hip); }
  if (lie.k) ctx.translate(lie.gx * 4 * lie.k, 0);
  ctx.translate(0, bob);
  spin(-2, -24, capeRot, () => blit(ctx, set.cape));
  spin(0, neck - bob, hairRot, () => blit(ctx, set.hairB));

  const armRot = (s, ang) => {
    const px = s * 6.2, py = -23.2;
    spin(px, py, -ang, () => blit(ctx, s < 0 ? set.armL : set.armR));
  };
  armRot(-1, pose.armBack || 0);
  const drawWpn = (s, ang, wAng) => {
    const holds = set.weapon && (set.kind === 'dagger' || s > 0);
    if (holds) {
      const [hx, hy] = handOf(s, ang, 0);
      ctx.save();
      ctx.translate(hx, hy);
      ctx.rotate((ang || 0) - (wAng || 0));
      blit(ctx, set.weapon);
      paintWeaponLive(ctx, set.kind, set.god, s > 0 ? pose.pull : 0, s > 0 && pose.arrow, pose.t || 0);
      ctx.restore();
    }
    const [hx2, hy2] = handOf(s, ang, 0);
    drawHand(ctx, hx2, hy2, pal, set.armKind === 'plate');
    if (holds && set.kind === 'bow') {
      ctx.save();
      ctx.translate(hx2, hy2);
      ctx.rotate((ang || 0) - (wAng || 0));
      ctx.fillStyle = set.god ? '#f2c14e' : '#6b442c';
      ctx.strokeStyle = pal.ink;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(-1.35, -6.8); ctx.lineTo(1.45, -6.2); ctx.lineTo(1.45, 6.2); ctx.lineTo(-1.35, 6.8); ctx.closePath();
      ctx.fill(); ctx.stroke();
      ctx.restore();
    }
  };
  drawWpn(-1, pose.armBack || 0, pose.wB);
  blit(ctx, set.torso);
  armRot(1, pose.armFront || 0);
  drawWpn(1, pose.armFront || 0, pose.wA);

  ctx.save();
  ctx.translate(0, neck - bob);
  ctx.rotate(pose.headTilt || 0);
  ctx.translate(0, -(neck - bob));
  const masked = pose.cls === 'Thief' && !pose.school;
  blit(ctx, set.face);
  paintEyes(ctx, look, pal, pose.blink || 0, pose.eyeState || 'normal', look.body === 'female');
  paintFaceMarks(ctx, look, pose.mouth || 0, masked);
  blit(ctx, set.hairF);
  blit(ctx, set.gear);
  if (masked) {
    const sway = Math.sin((pose.t || 0) * 2.4) * 0.18 + (pose.hairSway || 0) * 0.25;
    ctx.save();
    ctx.translate(-8.6, -38.4);
    ctx.rotate(-0.55 + sway);
    ctx.fillStyle = pal.cloth;
    ctx.strokeStyle = pal.ink;
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(0, -0.4); ctx.quadraticCurveTo(-3.2, 2.4, -6.4, 7.2); ctx.lineTo(-4.6, 7.6); ctx.quadraticCurveTo(-1.6, 2.6, 0.6, 0.6); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0.4, 0.2); ctx.quadraticCurveTo(-1.4, 3.6, -3.2, 8.4); ctx.lineTo(-1.6, 8.6); ctx.quadraticCurveTo(0.2, 3.4, 1.2, 0.8); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.restore();
  }
  if (pose.cls === 'Thief' && !pose.school) {
    ctx.fillStyle = pal.cloth;
    ctx.beginPath();
    ctx.moveTo(2.2, -48); ctx.quadraticCurveTo(6, -44, 4.2, -40); ctx.quadraticCurveTo(3, -44, 1.2, -46);
    ctx.fill();
  }
  ctx.restore();
  ctx.restore();
  ctx.restore();
}
