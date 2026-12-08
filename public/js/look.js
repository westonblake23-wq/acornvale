/** Character look data and renderer (v2). Shared by the browser and the server. */
const OUTFITS_BY_BODY = { male: ['tunic', 'vest', 'cloak'], female: ['dress', 'robe', 'blouse'] };
const LOOK_OPTIONS = {
  body: ['male', 'female'],
  // 12 tones, very light -> very deep (original 6 kept so old saves stay valid)
  skin: ['#fdeee2', '#ffe0c4', '#f5c9a0', '#eab88f', '#e0a878', '#d09466', '#c68652', '#a96e42', '#8d5a3b', '#744a30', '#5e3a26', '#3f2619'],
  hair: ['#2b1d16', '#5a3a22', '#a0642d', '#e3b04b', '#f2e6c9', '#c0392b', '#7b4bb3', '#3a7bd5', '#3aa57a', '#f08fb5'],
  hairStyle: ['short', 'spiky', 'long', 'ponytail', 'bob', 'mohawk', 'buns', 'bald'],
  eyes: ['#2b1d16', '#4a7bd0', '#3aa57a', '#9b59b6', '#d4a017', '#c0392b'],
  outfit: OUTFITS_BY_BODY.male.concat(OUTFITS_BY_BODY.female),
  outfitColor: ['#c0392b', '#e67e22', '#f1c40f', '#27ae60', '#2980b9', '#8e44ad', '#7f8c8d', '#6d4c35']
};
const DEFAULT_LOOK = { body: 'male', skin: '#f5c9a0', hair: '#5a3a22', hairStyle: 'short', eyes: '#2b1d16', outfit: 'tunic', outfitColor: '#2980b9' };
const INK = '#2a1f1a';

function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const c = (v) => Math.max(0, Math.min(255, Math.round(v + 255 * amt)));
  const r = c(n >> 16), g = c((n >> 8) & 255), b = c(n & 255);
  return '#' + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);
}
function outfitsFor(body) { return OUTFITS_BY_BODY[body] || OUTFITS_BY_BODY.male; }
// Coerce anything (old saves, bad input) into a valid look. Outfit must match body.
function sanitizeLook(look) {
  const out = {};
  const bodyGiven = !!(look && LOOK_OPTIONS.body.includes(look.body));
  for (const k of Object.keys(DEFAULT_LOOK)) {
    const v = look && look[k];
    out[k] = LOOK_OPTIONS[k].includes(v) ? v : DEFAULT_LOOK[k];
  }
  if (!bodyGiven && OUTFITS_BY_BODY.female.includes(out.outfit)) out.body = 'female'; // v1 saves had 'robe'
  const ok = outfitsFor(out.body);
  if (!ok.includes(out.outfit)) out.outfit = ok[0];
  return out;
}
function randomLook() {
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const out = {};
  for (const k of Object.keys(LOOK_OPTIONS)) out[k] = pick(LOOK_OPTIONS[k]);
  out.outfit = pick(outfitsFor(out.body));
  return out;
}

function ell(c, x, y, rx, ry) { c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); }
function blob(ctx, fill, path) { ctx.beginPath(); path(ctx); ctx.fillStyle = fill; ctx.fill(); ctx.stroke(); }
// Cel-shaded blob: base fill, hard-edged shadow clipped inside, then ink outline.
function cel(ctx, fill, shadow, path, shadeFn) {
  ctx.beginPath(); path(ctx); ctx.fillStyle = fill; ctx.fill();
  ctx.save(); ctx.clip(); ctx.beginPath(); shadeFn(ctx); ctx.fillStyle = shadow; ctx.fill(); ctx.restore();
  ctx.beginPath(); path(ctx); ctx.stroke();
}
const rightShade = (x0) => (c) => c.rect(x0, -80, 40, 90);

// Detailed anime teen avatar (MapleStory 2-like rendering, original art).
// Feet at (x, y); ~70px tall at scale 1; head ~37% of height. Fine details only when scale >= 1.5.
function drawChibiLook(ctx, x, y, lookIn, scale = 1, t = 0, pose) {
  const L = sanitizeLook(lookIn);
  const fem = L.body === 'female';
  const HS = L.hairStyle, O = L.outfit;
  const hi = scale >= 1.5;
  ctx.save();
  ctx.translate(x, y); ctx.scale(scale, scale);
  const LW = hi ? 0.95 : 1.0, IW = 0.45;            // outer / inner line weights
  ctx.lineWidth = LW; ctx.strokeStyle = INK; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  // pose (optional 7th arg, for the animation module). Omitted -> idle bob from t.
  const P = pose || {};
  const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);
  const bob = pose ? num(P.bob, 0) : Math.sin(t * 3) * 0.5;   // + = upper body moves down (px at scale 1)
  const lean = num(P.lean, 0);                                  // whole-body rotation around the feet (rad, + clockwise)
  const headTilt = num(P.headTilt, 0);                          // head + hair rotation around the neck (rad)
  const armFront = num(P.armFront, 0), armBack = num(P.armBack, 0); // arm angles at the shoulder, 0 = down
  const legSpread = Math.max(0, Math.min(1, num(P.legSpread, 0)));
  const squash = Math.max(0.2, num(P.squash, 1));
  const blink = Math.max(0, Math.min(1, num(P.blink, 0)));
  const flash = Math.max(0, Math.min(1, num(P.flash, 0)));
  // flash: draw the figure on an offscreen canvas, tint it white there, then blit (keeps the background clean)
  let realCtx = null;
  if (flash > 0 && ctx.canvas) {
    const off = makeCanvas(ctx.canvas.width, ctx.canvas.height);
    if (off) {
      realCtx = ctx; ctx = off.getContext('2d');
      ctx.setTransform(realCtx.getTransform());
    }
  }
  const oc = L.outfitColor, ocD = shade(oc, -0.16), ocDD = shade(oc, -0.3), ocL = shade(oc, 0.28);
  const SK = L.skin, skD = shade(SK, -0.11), skL = shade(SK, 0.12);
  const H = L.hair, hD = shade(H, -0.17), hDD = shade(H, -0.3), hL = shade(H, 0.2);
  const sw = fem ? 6.0 : 7.6;           // half shoulder width
  const ww = fem ? 4.0 : 5.4;           // half waist width
  const hipW = fem ? 5.9 : 5.6;
  const T = -41 + bob;                  // shoulder line
  const WA = -31 + bob;                 // waist
  const HIP = -25;                      // hip / leg top
  const hy = -54.4 + bob;              // head centre (lowered toward the shoulders for a shorter neck)
  const ink = (w) => { ctx.lineWidth = w; ctx.strokeStyle = INK; };
  const line = (pts, w = IW, col = INK) => { ctx.lineWidth = w; ctx.strokeStyle = col; ctx.beginPath(); ctx.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]); ctx.stroke(); };
  const curve = (x1, y1, cx, cy, x2, y2, w = IW, col = INK) => { ctx.lineWidth = w; ctx.strokeStyle = col; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.quadraticCurveTo(cx, cy, x2, y2); ctx.stroke(); };
  // filled shape with gradient/flat fill, optional hard shade region, outer ink
  function shape(path, fill, shadeCol, shadeFn, w = LW) {
    ctx.beginPath(); path(ctx); ctx.fillStyle = fill; ctx.fill();
    if (shadeCol && shadeFn) { ctx.save(); ctx.clip(); ctx.beginPath(); shadeFn(ctx); ctx.fillStyle = shadeCol; ctx.fill(); ctx.restore(); }
    ink(w); ctx.beginPath(); path(ctx); ctx.stroke();
  }
  const vgrad = (y0, y1, stops) => { const g = ctx.createLinearGradient(0, y0, 0, y1); stops.forEach(([o, c]) => g.addColorStop(o, c)); return g; };
  const rightOf = (x0) => (c) => c.rect(x0, -90, 40, 100);

  // ground shadow
  ctx.save(); ctx.globalAlpha = 0.18; ctx.fillStyle = '#000'; ctx.beginPath(); ell(ctx, 0, 0, 10, 2.4); ctx.fill(); ctx.restore();

  // whole-body pose: squash (vertical around feet, width 1/squash) then lean (rotate around feet)
  ctx.save();
  if (squash !== 1) ctx.scale(1 / squash, squash);
  if (lean) ctx.rotate(lean);
  const neckPivot = T + 1.2;            // base of the neck, where headTilt pivots
  const headFrame = (fn) => {
    if (!headTilt) { fn(); return; }
    ctx.save(); ctx.translate(0, neckPivot); ctx.rotate(headTilt); ctx.translate(0, -neckPivot); fn(); ctx.restore();
  };

  // ================= HAIR SYSTEM =================
  const hairGrad = (y0, y1) => vgrad(y0, y1, [[0, hL], [0.45, H], [1, hD]]);
  // union of sub-paths: thick outer stroke, then fill (erases inner half), shading, gloss, strand lines
  function hairUnion(paths, o = {}) {
    const all = (c) => paths.forEach(p => p(c));
    const y0 = o.y0 != null ? o.y0 : hy - 16, y1 = o.y1 != null ? o.y1 : hy + 6;
    // union outline without winding issues: ink silhouette of each shape (fill + thick stroke), then repaint fills
    ink(LW * 2); ctx.fillStyle = INK;
    paths.forEach(p => { ctx.beginPath(); p(ctx); ctx.fill(); ctx.stroke(); });
    paths.forEach(p => { ctx.beginPath(); p(ctx); ctx.fillStyle = hairGrad(y0, y1); ctx.fill(); });
    ctx.save(); ctx.beginPath(); all(ctx); ctx.clip();
    // darker band along the lower edge (2nd/3rd tone)
    ctx.save(); ctx.translate(0, -2.2); ctx.beginPath(); all(ctx); ctx.fillStyle = hairGrad(y0 - 2.2, y1 - 2.2); ctx.fill(); ctx.restore();
    if (o.deep) { ctx.fillStyle = hDD; ctx.globalAlpha = 0.55; ctx.beginPath(); o.deep(ctx); ctx.fill(); ctx.globalAlpha = 1; }
    // glossy highlight band (zig-zag lower edge like anime hair shine)
    if (o.gloss) {
      const [gy, gw] = o.gloss;
      ctx.globalAlpha = 0.55; ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(-gw, gy - 1.2); ctx.quadraticCurveTo(0, gy - 3.2, gw, gy - 1.2);
      const n = 7;
      for (let i = n; i >= 0; i--) { const xx = -gw + (2 * gw * i) / n; ctx.lineTo(xx, gy + (i % 2 ? 0.2 : 1.5) + Math.abs(xx) * 0.08); }
      ctx.closePath(); ctx.fill();
      ctx.globalAlpha = 0.85; ctx.beginPath(); ell(ctx, -gw * 0.45, gy - 0.6, 1.3, 0.55); ctx.fill();
      ctx.globalAlpha = 1;
    }
    if (hi && o.strands) o.strands.forEach(([x1, y1, cx, cy, x2, y2]) => curve(x1, hy + y1, cx, hy + cy, x2, hy + y2, 0.4, hDD));
    ctx.restore();
    ink(LW);
  }
  // pointed lock: root at (rx, ry) with half-width w, tip at (tx, ty); bend pushes the curve sideways
  const lock = (rx, ry, w, tx, ty, bend = 0) => (c) => {
    c.moveTo(rx - w, hy + ry);
    c.quadraticCurveTo((rx - w + tx) / 2 + bend - 0.4, hy + (ry + ty) / 2, tx, hy + ty);
    c.quadraticCurveTo((rx + w + tx) / 2 + bend + 0.4, hy + (ry + ty) / 2, rx + w, hy + ry);
    c.closePath();
  };
  // crown cap that sits above the hairline
  const cap = (top = -14.6, side = -1) => (c) => {
    c.moveTo(-11.4, hy + side);
    c.bezierCurveTo(-12.8, hy - 8, -9, hy + top, 0, hy + top);
    c.bezierCurveTo(9, hy + top, 12.8, hy - 8, 11.4, hy + side);
    c.quadraticCurveTo(6, hy - 7.6, 0, hy - 7.8); c.quadraticCurveTo(-6, hy - 7.6, -11.4, hy + side);
    c.closePath();
  };
  // bangs: sleek side-swept anime fringe. One polygon per style whose lower edge alternates sharp tips and
  // notches; the edge rises toward the part and the locks sweep to one side. Tips stay above the lash line.
  const fringe = (pts, top = -12.6, inset = 1.6) => (c) => {
    const lx = pts[0][0], rx = pts[pts.length - 1][0];
    c.moveTo(lx, hy + pts[0][1] - 3);
    c.quadraticCurveTo(lx + 0.2, hy + top + 0.6, lx + inset + 1.2, hy + top);
    c.quadraticCurveTo(0, hy + top - 1.6, rx - inset - 1.2, hy + top);
    c.quadraticCurveTo(rx - 0.2, hy + top + 0.6, rx, hy + pts[pts.length - 1][1] - 3);
    for (let i = pts.length - 1; i >= 0; i--) c.lineTo(pts[i][0], hy + pts[i][1]);
    c.closePath();
  };
  const BANGS = {
    // male short: side part on the left, locks sweep down-right, varied lengths
    short:    [fringe([[-10.8, -3.6], [-9.6, -0.2], [-7.2, -5.6], [-3.4, -1.4], [-1.2, -6.4], [3.6, -3.0], [5.4, -6.6], [9.2, -1.6], [11.0, -4.4]])],
    spiky:    [fringe([[-10.8, -3.2], [-9.8, 0.6], [-7.0, -5.8], [-3.8, -2.2], [-1.6, -6.6], [3.0, -3.4], [5.0, -6.8], [9.0, -0.8], [11.0, -4.0]])],
    // long: centre part, two long curtain locks sweeping outward past the eyes' outer corners
    long:     [fringe([[-10.8, -1.0], [-9.0, 2.4], [-6.2, -4.8], [-3.0, -2.6], [-0.4, -7.0], [2.6, -2.8], [5.8, -5.0], [8.8, 2.2], [10.8, -1.4]])],
    ponytail: [fringe([[-10.8, -3.8], [-9.4, -0.4], [-6.8, -5.6], [-3.0, -1.8], [-0.8, -6.6], [3.8, -3.2], [5.6, -6.4], [9.4, -1.8], [11.0, -4.2]])],
    // bob: blunt fringe, slightly uneven sharp tips
    bob:      [fringe([[-10.8, -3.0], [-9.0, -1.6], [-6.4, -3.6], [-3.6, -2.2], [-0.6, -4.0], [2.4, -2.6], [5.2, -4.2], [8.2, -2.0], [10.8, -3.4]])],
    buns:     [fringe([[-10.8, -2.6], [-9.2, 0.8], [-6.4, -5.0], [-3.2, -2.4], [-0.2, -6.8], [2.8, -2.6], [6.0, -5.2], [9.0, 0.6], [10.8, -2.8]])]
  };
  // side locks framing the face: outer edge flows out of the cap curve (no flat root ledge), tip pointed below
  const sideLock = (sd, len, flare = 1) => (c) => {
    const X = (v) => sd * v;
    c.moveTo(X(8.6), hy - 11.5);
    c.bezierCurveTo(X(12.4), hy - 8.5, X(12.9 + flare * 0.4), hy - 1, X(11.9 + flare), hy + len);
    c.lineTo(X(10.4 + flare * 0.5), hy + len - 2.4);
    c.quadraticCurveTo(X(9.6), hy + len * 0.35, X(8.4), hy - 3);
    c.closePath();
  };
  const sideLocks = (len, flare = 1) => [sideLock(-1, len, flare), sideLock(1, len, flare)];
  const frontStrands = [[-6, -13, -7, -10, -7.8, -6], [-1.5, -14, -2, -10.5, -2.4, -7], [3, -13.8, 3.6, -10.5, 4, -7], [7, -12.6, 8, -9.6, 8.6, -6]];

  // ================= BACK LAYERS =================
  // back hair (behind body)
  headFrame(() => {
  if (HS === 'long') hairUnion([(c) => {
    c.moveTo(-11, hy - 8);
    c.bezierCurveTo(-15, hy + 4, -14.6, hy + 16, -12.6, hy + 27);
    c.lineTo(-10.4, hy + 23); c.lineTo(-8.6, hy + 29); c.lineTo(-6.4, hy + 24.5); c.lineTo(-3.8, hy + 30.5); c.lineTo(-1.6, hy + 25);
    c.lineTo(0.8, hy + 30.8); c.lineTo(3, hy + 25); c.lineTo(5.6, hy + 30.2); c.lineTo(7.6, hy + 24.2); c.lineTo(10, hy + 29); c.lineTo(11.4, hy + 23);
    c.lineTo(12.8, hy + 27); c.bezierCurveTo(14.8, hy + 16, 15, hy + 4, 11, hy - 8); c.closePath();
  }], { y0: hy - 10, y1: hy + 30, strands: [[-9, 4, -10, 14, -9.4, 24], [-4, 6, -4.6, 16, -4, 26], [4, 6, 4.8, 16, 4.4, 26], [9, 4, 10, 14, 9.6, 24]] });
  if (HS === 'bob') hairUnion([(c) => {
    c.moveTo(-11.2, hy - 7);
    c.bezierCurveTo(-14.2, hy, -13.8, hy + 6, -12.2, hy + 10.5); c.lineTo(-9.6, hy + 8.4); c.lineTo(-7.8, hy + 11); c.lineTo(-5, hy + 8.6);
    c.lineTo(5, hy + 8.6); c.lineTo(7.8, hy + 11); c.lineTo(9.6, hy + 8.4); c.lineTo(12.2, hy + 10.5);
    c.bezierCurveTo(13.8, hy + 6, 14.2, hy, 11.2, hy - 7); c.closePath();
  }], { y0: hy - 8, y1: hy + 11 });
  if (HS === 'ponytail') hairUnion([(c) => {
    c.moveTo(4, hy - 14);
    c.bezierCurveTo(12, hy - 20, 19, hy - 16, 18.2, hy - 6);
    c.bezierCurveTo(18, hy + 2, 15.4, hy + 8, 16.6, hy + 18);
    c.lineTo(14.2, hy + 13.4); c.lineTo(13.6, hy + 20); c.lineTo(11.6, hy + 12.6); c.lineTo(10.4, hy + 17);
    c.bezierCurveTo(10.4, hy + 6, 13, hy - 4, 9.6, hy - 9);
    c.quadraticCurveTo(7, hy - 12, 4, hy - 14); c.closePath();
  }], { y0: hy - 18, y1: hy + 18, strands: [[13, -12, 15.4, -4, 13.6, 8], [10.6, -10, 12, 0, 11.8, 10]] });
  if (HS === 'long' || HS === 'buns' || HS === 'short' || HS === 'spiky' || HS === 'ponytail') {
    // nape behind the head
    hairUnion([(c) => { c.moveTo(-11, hy - 6); c.bezierCurveTo(-12.6, hy + 2, -10.8, hy + 7, -8.6, hy + 8); c.lineTo(8.6, hy + 8); c.bezierCurveTo(10.8, hy + 7, 12.6, hy + 2, 11, hy - 6); c.closePath(); }], { y0: hy - 6, y1: hy + 8 });
  }

  });

  // cape (behind body)
  if (O === 'cloak') {
    shape(c => { c.moveTo(-sw, T + 0.5); c.bezierCurveTo(-12.5, T + 8, -12.8, -14, -12, -8); c.lineTo(-7, -9.6); c.lineTo(-2.4, -7.8); c.lineTo(2.4, -9.6); c.lineTo(7, -7.8); c.lineTo(12, -8.6); c.bezierCurveTo(12.8, -14, 12.5, T + 8, sw, T + 0.5); c.closePath(); },
      vgrad(T, -8, [[0, ocD], [1, ocDD]]), shade(oc, -0.38), c => c.rect(6, -90, 20, 100));
    if (hi) { curve(-6, T + 8, -7.2, -18, -7, -9.4, IW, ocDD); curve(5, T + 8, 6, -18, 7, -8.4, IW, ocDD); }
  }

  // ================= LEGS + FOOTWEAR =================
  const skirt = O === 'dress' || O === 'blouse';
  const pantsC = O === 'vest' ? '#4a5a78' : O === 'robe' ? ocDD : '#5a4636';
  const legC = skirt ? SK : pantsC, legD = skirt ? skD : shade(pantsC, -0.14);
  const legW = fem ? 3.2 : 3.6;
  for (const s of [-1, 1]) {
    const lx = s * (fem ? 2.3 : 2.6);
    ctx.save();
    if (legSpread) { ctx.translate(lx, HIP); ctx.rotate(-s * legSpread * 0.32); ctx.translate(-lx, -HIP); }
    shape(c => c.roundRect(lx - legW / 2, HIP - 1, legW, 21, 1.4), legC, legD, c => c.rect(lx + legW * 0.1, HIP - 2, 4, 24));
    if (hi && !skirt && O !== 'robe') { curve(lx - 0.8, -18, lx - 0.2, -16.5, lx + 0.8, -17.4, IW, legD); curve(lx - 0.6, -11.4, lx, -10.4, lx + 0.9, -11, IW, legD); }
    if (skirt && hi) { // knee socks
      shape(c => c.roundRect(lx - legW / 2, -12, legW, 6.5, 1), '#fffaf2', '#e8dccb', c => c.rect(lx + 0.4, -13, 4, 8), IW + 0.2);
      line([lx - legW / 2 + 0.2, -11, lx + legW / 2 - 0.2, -11], 0.35, '#d8c8b4');
    }
    const fx = s * (fem ? 2.4 : 2.7) + s * 0.6;
    const boot = !fem || O === 'robe';
    const up = boot ? (O === 'robe' ? '#6d4c35' : '#7a5236') : (O === 'dress' ? ocDD : '#f4f1ea');
    const upD = shade(up, -0.14);
    const top = boot ? -7.4 : -4.6;
  // shoes: built in a mirrored local frame (u>0 = outward toward the toe), so both feet are exact mirrors.
    // boot/sneaker outline: heel at u=-2.6, toe tip at u=+3.9, top at `top`
    const U = (u) => fx + s * u;
    shape(c => {
      c.moveTo(U(-2.4), top); c.lineTo(U(2.0), top);
      c.lineTo(U(2.2), -3.2);
      c.quadraticCurveTo(U(4.2), -3.0, U(3.9), -1.7);
      c.lineTo(U(3.9), -0.9); c.lineTo(U(-2.6), -0.9); c.lineTo(U(-2.6), -2.6); c.closePath();
    }, up, upD, c => c.rect(-20, -3.2, 40, 2.4));
    // sole
    shape(c => c.roundRect(Math.min(U(-3.0), U(4.3)), -1.3, 7.3, 1.4, 0.6), boot ? '#3a2a20' : '#ffffff', null, null, LW * 0.8);
    if (hi) {
      if (boot) { // simple horizontal lace bars (no X)
        for (let k = 0; k < 3; k++) { const yy = top + 1.3 + k * 1.6; line([U(-1.3), yy, U(1.3), yy], 0.4, '#f1e2c4'); }
        line([U(-2.4), top + 0.8, U(2.0), top + 0.8], 0.4, upD);
      } else {
        line([U(-0.4), -3.8, U(1.4), -3.8], 0.4, INK); line([U(-0.2), -3.0, U(1.6), -3.0], 0.4, INK);
        shape(c => ell(c, U(2.8), -2.2, 0.7, 0.45), oc, null, null, 0.3);
      }
    }
    ctx.restore();
  }


  // ================= ARMS =================
  const sleeveC = O === 'vest' ? '#f4efe4' : O === 'blouse' ? '#fff8ee' : O === 'dress' ? oc : oc;
  const sleeveD = O === 'vest' ? '#dcd2bf' : O === 'blouse' ? '#e8dccb' : ocD;
  const shortSleeve = O === 'dress' || O === 'vest';
  // one arm; pivots at the shoulder. s=-1 screen-left = back arm, s=+1 screen-right = front arm.
  const drawArm = (s, ang) => {
    const ax = s * (sw + 1.3);
    ctx.save();
    if (ang) { const px = s * (sw - 0.4), py = T + 1.6; ctx.translate(px, py); ctx.rotate(ang); ctx.translate(-px, -py); }
    if (O === 'robe') {
      shape(c => { c.moveTo(s * (sw - 1.2), T + 0.6); c.quadraticCurveTo(s * (sw + 3.4), T + 1, s * (sw + 4.6), T + 13.6); c.lineTo(s * (sw - 0.6), T + 14.6); c.closePath(); }, oc, ocD, c => c.rect(-30, T + 9, 60, 8));
      if (hi) shape(c => { c.moveTo(s * (sw + 4.6), T + 13.6); c.lineTo(s * (sw - 0.6), T + 14.6); c.lineTo(s * (sw - 0.5), T + 13.2); c.lineTo(s * (sw + 4.3), T + 12.2); c.closePath(); }, '#f1d36b', null, null, IW + 0.2);
      shape(c => ell(c, s * (sw + 1.8), T + 15.6, 1.6, 1.7), SK, null, null);
    } else {
    // forearm (skin) for short sleeves
    shape(c => c.roundRect(ax - 1.6, T + 1, 3.2, 15.4, 1.6), shortSleeve ? SK : sleeveC, shortSleeve ? skD : sleeveD, c => c.rect(s > 0 ? ax + 0.2 : ax - 2, -90, 1.8, 100));
    if (shortSleeve) shape(c => c.roundRect(ax - 2, T + 0.4, 4, O === 'vest' ? 7 : 5.4, 1.8), sleeveC, sleeveD, c => c.rect(-30, T + (O === 'vest' ? 5.2 : 4), 60, 4));
    if (O === 'blouse') shape(c => ell(c, ax, T + 2.8, 2.9, 3), sleeveC, sleeveD, c => c.rect(-30, T + 3.8, 60, 4));
    if (hi && !shortSleeve) { // cuff + fold
      shape(c => c.roundRect(ax - 1.9, T + 12.4, 3.8, 2.2, 0.8), O === 'blouse' ? '#fff8ee' : ocL, null, null, IW + 0.25);
      curve(ax - 0.9, T + 6.6, ax, T + 7.6, ax + 1, T + 6.8, IW, sleeveD);
    }
    if (hi && O === 'vest') line([ax - 2, T + 5.4, ax + 2, T + 5.4], 0.4, sleeveD);
    shape(c => ell(c, ax, T + 17.2, 1.7, 1.9), SK, skD, c => c.rect(s > 0 ? ax + 0.4 : ax - 2.2, -90, 1.8, 100));
    }
    ctx.restore();
  };
  drawArm(-1, armBack);   // back arm (behind the body)

  // ================= TORSO / OUTFITS =================
  const torso = (hemY, hemW) => (c) => {
    c.moveTo(-sw + 2, T); c.quadraticCurveTo(-sw, T, -sw, T + 2.4);
    c.quadraticCurveTo(-sw + 0.4, T + 6, -ww, WA);
    c.quadraticCurveTo(-hemW, (WA + hemY) / 2, -hemW, hemY);
    c.lineTo(hemW, hemY);
    c.quadraticCurveTo(hemW, (WA + hemY) / 2, ww, WA);
    c.quadraticCurveTo(sw - 0.4, T + 6, sw, T + 2.4); c.quadraticCurveTo(sw, T, sw - 2, T); c.closePath();
  };
  const beltAt = (yy, w, col = '#5e4030') => {
    shape(c => c.roundRect(-w, yy, w * 2, 2.2, 0.6), col, null, null, IW + 0.3);
    shape(c => c.roundRect(-1.4, yy - 0.3, 2.8, 2.8, 0.5), '#f1c40f', null, null, IW + 0.2);
    if (hi) { ctx.fillStyle = shade('#f1c40f', -0.3); ctx.fillRect(-0.6, yy + 0.4, 1.2, 1.4); }
  };
  const fold = (x1, y1, x2, y2, col) => hi && curve(x1, y1, (x1 + x2) / 2 + 0.6, (y1 + y2) / 2, x2, y2, IW, col);
  switch (O) {
    case 'tunic': {
      shape(torso(-18.5, hipW + 1.6), vgrad(T, -18, [[0, ocL], [0.25, oc], [1, ocD]]), ocD, rightOf(3));
      // collar trim (V)
      shape(c => { c.moveTo(-2.6, T); c.lineTo(0, T + 4.2); c.lineTo(2.6, T); c.lineTo(1.6, T); c.lineTo(0, T + 2.6); c.lineTo(-1.6, T); c.closePath(); }, '#f1d36b', null, null, IW + 0.2);
      if (hi) { line([-hipW - 1.4, -19.6, hipW + 1.4, -19.6], 0.5, ocL); fold(-3.2, -22, -3.8, -18.8, ocDD); fold(3.2, -22, 3.8, -18.8, ocDD); }
      beltAt(WA + 2.6, ww + 0.6);
      if (hi) shape(c => c.roundRect(2.4, WA + 5, 3, 3, 0.8), '#7a5236', null, null, IW + 0.2); // pouch
      break;
    }
    case 'vest': {
      shape(torso(-21, hipW + 0.4), vgrad(T, -21, [[0, '#ffffff'], [1, '#e7dfd0']]), '#dcd2bf', rightOf(3));
      if (hi) { shape(c => { c.moveTo(-2.4, T - 0.2); c.lineTo(0, T + 2.4); c.lineTo(-0.6, T + 3); c.lineTo(-3, T + 0.6); c.closePath(); }, '#ffffff', null, null, IW + 0.2); shape(c => { c.moveTo(2.4, T - 0.2); c.lineTo(0, T + 2.4); c.lineTo(0.6, T + 3); c.lineTo(3, T + 0.6); c.closePath(); }, '#ffffff', null, null, IW + 0.2); }
      for (const s of [-1, 1]) shape(c => { c.moveTo(s * (sw - 0.5), T + 0.6); c.lineTo(s * 2.4, T + 0.4); c.lineTo(s * 1.4, -21.4); c.lineTo(s * (hipW + 0.6), -21.4); c.quadraticCurveTo(s * (ww + 0.2), WA, s * sw, T + 2.6); c.closePath(); },
        vgrad(T, -21, [[0, ocL], [0.3, oc], [1, ocD]]), ocD, s > 0 ? rightOf(4) : (c) => c.rect(0, 0, 0, 0));
      if (hi) { for (let k = 0; k < 3; k++) shape(c => ell(c, -1.9, T + 4 + k * 3.2, 0.55, 0.55), '#f1d36b', null, null, 0.3); shape(c => c.roundRect(2.6, T + 4.2, 3, 2.2, 0.4), ocD, null, null, IW); line([2.6, T + 5, 5.6, T + 5], 0.35, ocDD); }
      beltAt(-23.6, hipW + 0.5);
      break;
    }
    case 'cloak': {
      shape(torso(-19, hipW + 1), vgrad(T, -19, [[0, '#f4efe4'], [1, '#d6cab0']]), '#cbbd9f', rightOf(3));
      beltAt(WA + 2.6, ww + 0.6, '#4a3528');
      if (hi) { line([0, WA + 5, 0, -19.4], IW, '#b8a88a'); }
      // mantle / collar
      shape(c => { c.moveTo(-sw - 1.6, T + 1.4); c.quadraticCurveTo(0, T - 2.4, sw + 1.6, T + 1.4); c.quadraticCurveTo(sw + 0.6, T + 6, 0, T + 7.2); c.quadraticCurveTo(-sw - 0.6, T + 6, -sw - 1.6, T + 1.4); c.closePath(); },
        vgrad(T - 2, T + 7, [[0, ocL], [1, oc]]), ocD, rightOf(3));
      if (hi) { curve(-sw - 1, T + 2.6, 0, T + 8.6, sw + 1, T + 2.6, 0.5, '#f1d36b'); }
      shape(c => ell(c, 0, T + 6.4, 1.5, 1.5), '#f1d36b', null, null, IW + 0.3);
      if (hi) { ctx.fillStyle = '#fff6c0'; ctx.beginPath(); ell(ctx, -0.4, T + 6, 0.5, 0.45); ctx.fill(); }
      break;
    }
    case 'dress': {
      shape(c => {
        c.moveTo(-sw + 2, T); c.quadraticCurveTo(-sw, T, -sw, T + 2.4); c.quadraticCurveTo(-sw + 0.6, T + 6, -ww, WA);
        c.bezierCurveTo(-7, WA + 4, -9.6, -16, -10.2, -13); c.quadraticCurveTo(-5, -11.6, 0, -12.2); c.quadraticCurveTo(5, -11.6, 10.2, -13);
        c.bezierCurveTo(9.6, -16, 7, WA + 4, ww, WA); c.quadraticCurveTo(sw - 0.6, T + 6, sw, T + 2.4); c.quadraticCurveTo(sw, T, sw - 2, T); c.closePath();
      }, vgrad(T, -12, [[0, ocL], [0.35, oc], [1, ocD]]), ocD, rightOf(2.5));
      if (hi) {
        for (const fx of [-5.6, -2, 2, 5.6]) fold(fx * 0.55, WA + 3, fx, -12.6, ocDD);
        curve(-10, -13.6, 0, -11.4, 10, -13.6, 0.6, '#fffaf2'); // hem trim
        shape(c => { c.moveTo(-3.2, T - 0.2); c.quadraticCurveTo(0, T + 4, 3.2, T - 0.2); c.quadraticCurveTo(0, T + 2.2, -3.2, T - 0.2); c.closePath(); }, '#fffaf2', null, null, IW + 0.2);
      }
      shape(c => c.roundRect(-ww - 0.4, WA - 1.2, (ww + 0.4) * 2, 2.4, 1), '#fffaf2', null, null, IW + 0.3);
      for (const s2 of [-1, 1]) shape(c => { c.moveTo(0, WA); c.quadraticCurveTo(s2 * 2, WA - 2.6, s2 * 3.4, WA - 1.6); c.quadraticCurveTo(s2 * 2.8, WA, s2 * 3.4, WA + 1.6); c.quadraticCurveTo(s2 * 2, WA + 2.6, 0, WA); c.closePath(); }, '#fffaf2', null, null, IW + 0.25);
      shape(c => ell(c, 0, WA, 0.9, 1.1), '#f4e6d2', null, null, IW);
      break;
    }
    case 'robe': {
      shape(c => {
        c.moveTo(-sw + 2, T); c.quadraticCurveTo(-sw, T, -sw, T + 2.4); c.quadraticCurveTo(-sw + 0.6, T + 6, -ww, WA);
        c.bezierCurveTo(-6.6, WA + 6, -8, -10, -8.4, -6); c.quadraticCurveTo(0, -4.8, 8.4, -6);
        c.bezierCurveTo(8, -10, 6.6, WA + 6, ww, WA); c.quadraticCurveTo(sw - 0.6, T + 6, sw, T + 2.4); c.quadraticCurveTo(sw, T, sw - 2, T); c.closePath();
      }, vgrad(T, -6, [[0, ocL], [0.3, oc], [1, ocD]]), ocD, rightOf(2.5));
      // wrap collar trims
      shape(c => { c.moveTo(-3, T - 0.2); c.lineTo(2.6, WA - 1); c.lineTo(1.4, WA - 1); c.lineTo(-4.2, T + 0.4); c.closePath(); }, '#fffaf2', null, null, IW + 0.2);
      shape(c => { c.moveTo(3, T - 0.2); c.lineTo(0.2, T + 5.6); c.lineTo(-0.8, T + 4.6); c.lineTo(1.8, T - 0.2); c.closePath(); }, '#fffaf2', null, null, IW + 0.2);
      if (hi) { fold(-2.2, WA + 3, -3.2, -6.6, ocDD); fold(2.6, WA + 3, 3.8, -6.4, ocDD); line([1.8, WA + 2, 1.2, -5.4], IW, ocDD); }
      shape(c => c.roundRect(-ww - 0.6, WA - 1.6, (ww + 0.6) * 2, 3.4, 0.8), vgrad(WA - 1.6, WA + 1.8, [[0, '#f8e08a'], [1, '#d4a83a']]), null, null, IW + 0.3);
      if (hi) { line([-ww - 0.4, WA, ww + 0.4, WA], 0.35, '#b38a2a'); shape(c => { c.moveTo(2, WA + 1.4); c.lineTo(3.4, WA + 5.4); c.lineTo(2, WA + 4.8); c.lineTo(1, WA + 5.6); c.closePath(); }, '#f1d36b', null, null, IW); }
      break;
    }
    case 'blouse': {
      // pleated skirt
      shape(c => { c.moveTo(-ww - 0.4, WA); c.lineTo(-9.4, -15); c.lineTo(9.4, -15); c.lineTo(ww + 0.4, WA); c.closePath(); }, vgrad(WA, -15, [[0, oc], [1, ocD]]), ocD, rightOf(3));
      if (hi) { for (const px of [-6.4, -3.2, 0, 3.2, 6.4]) line([px * 0.5, WA + 1, px, -15.2], IW, ocDD); line([-9.2, -16, 9.2, -16], 0.45, ocL); }
      shape(torso(WA + 1, ww + 0.2), vgrad(T, WA, [[0, '#ffffff'], [1, '#ece2d2']]), '#e2d6c2', rightOf(2.6));
      // sailor-ish collar + ribbon
      shape(c => { c.moveTo(-3.6, T - 0.2); c.lineTo(0, T + 3.4); c.lineTo(3.6, T - 0.2); c.lineTo(4.4, T + 2.4); c.lineTo(0, T + 5); c.lineTo(-4.4, T + 2.4); c.closePath(); }, ocL, null, null, IW + 0.2);
      for (const s2 of [-1, 1]) shape(c => { c.moveTo(0, T + 4.4); c.quadraticCurveTo(s2 * 1.8, T + 2.4, s2 * 3, T + 3.4); c.quadraticCurveTo(s2 * 2.4, T + 4.6, s2 * 3, T + 5.8); c.quadraticCurveTo(s2 * 1.8, T + 6.2, 0, T + 4.4); c.closePath(); }, oc, ocD, rightOf(1), IW + 0.25);
      shape(c => ell(c, 0, T + 4.4, 0.9, 1), ocD, null, null, IW);
      if (hi) for (let k = 0; k < 2; k++) shape(c => ell(c, 0, T + 7.8 + k * 2.4, 0.45, 0.45), '#d8cbb6', null, null, 0.25);
      break;
    }
  }

  drawArm(1, armFront);    // front arm (over the body)

  // ================= NECK + HEAD =================
  headFrame(() => {
  const nkW = fem ? 4.4 : 5.2;          // neck width (a touch thicker, esp. male)
  shape(c => c.roundRect(-nkW / 2, hy + 8, nkW, T - hy - 7, 1.2), SK, skD, c => c.rect(-30, hy + 8, 60, 60));
  // soft shadow under the chin
  ctx.save(); ctx.beginPath(); ctx.roundRect(-nkW / 2, hy + 8, nkW, T - hy - 7, 1.2); ctx.clip();
  ctx.fillStyle = skD; ctx.globalAlpha = 0.85; ctx.beginPath();
  ctx.moveTo(-nkW, hy + 9.6); ctx.quadraticCurveTo(0, hy + 14.2, nkW, hy + 9.6); ctx.lineTo(nkW, hy + 6); ctx.lineTo(-nkW, hy + 6); ctx.closePath(); ctx.fill();
  ctx.globalAlpha = 0.35; ctx.beginPath();
  ctx.moveTo(-nkW, hy + 10.4); ctx.quadraticCurveTo(0, hy + 15.6, nkW, hy + 10.4); ctx.lineTo(nkW, hy + 6); ctx.lineTo(-nkW, hy + 6); ctx.closePath(); ctx.fill();
  ctx.restore();
  // ears
  for (const s of [-1, 1]) { shape(c => ell(c, s * 9.6, hy + 2.2, 1.6, 2.4), SK, skD, c => ell(c, s * 9.8, hy + 2.4, 0.7, 1.4), LW * 0.8); }
  // face: narrower jaw, pointed chin
  const face = (c) => {
    c.moveTo(0, hy - 11);
    c.bezierCurveTo(6.2, hy - 11, 10, hy - 7.4, 10, hy - 1.2);
    c.bezierCurveTo(10, hy + 3.2, 8, hy + 6.6, 4.4, hy + 9.4);
    c.quadraticCurveTo(2, hy + 11, 0, hy + 11.6);
    c.quadraticCurveTo(-2, hy + 11, -4.4, hy + 9.4);
    c.bezierCurveTo(-8, hy + 6.6, -10, hy + 3.2, -10, hy - 1.2);
    c.bezierCurveTo(-10, hy - 7.4, -6.2, hy - 11, 0, hy - 11);
    c.closePath();
  };
  shape(face, vgrad(hy - 11, hy + 11.6, [[0, SK], [1, shade(SK, -0.03)]]), null, null, LW * 1.05);
  ctx.save(); ctx.beginPath(); face(ctx); ctx.clip();
  // hair shadow on forehead (follows bangs) + side shadow
  if (HS !== 'bald' && HS !== 'mohawk') {
    ctx.fillStyle = skD; ctx.save(); ctx.translate(0.6, 1.4); ctx.beginPath(); cap()(ctx); (BANGS[HS] || BANGS.short).forEach(p => p(ctx)); ctx.fill(); ctx.restore();
    ctx.beginPath(); ctx.rect(7.6, hy - 12, 4, 10); ctx.fill();
  }
  // cheek highlight + subtle blush with hatches
  if (hi) {
    ctx.globalAlpha = 0.35; ctx.fillStyle = '#ffffff'; ctx.beginPath(); ell(ctx, -6, hy + 3.4, 1.6, 0.9); ctx.fill();
    ctx.globalAlpha = fem ? 0.22 : 0.12; ctx.fillStyle = '#ff7f86';
    for (const s of [-1, 1]) { ctx.beginPath(); ell(ctx, s * 6.4, hy + 5, 2, 0.9); ctx.fill(); }
    ctx.globalAlpha = fem ? 0.45 : 0.25;
    for (const s of [-1, 1]) for (let k = 0; k < 3; k++) line([s * (5.4 + k * 0.9), hy + 5.5, s * (5.9 + k * 0.9), hy + 4.6], 0.3, '#d9606a');
    ctx.globalAlpha = 1;
  }
  ctx.restore();

  // ---------- eyes: almond, sharp angled upper lash line ----------
  const ey = hy + 2.2;
  for (const s of [-1, 1]) {
    const ex = s * 4.5;
    const X = (v) => ex + s * v;   // v>0 toward outer corner
    const ewI = 3.0, ewO = 3.2, eh = fem ? 1.95 : 1.6;   // wider, narrower almond (teen anime, not round chibi)
    // brow: thin, straight, angled (male lower & more serious)
    const bc = shade(H, -0.28);
    if (fem) curve(X(-2.4), ey - 4.6, X(0.4), ey - 5.6, X(3.2), ey - 5, 0.55, bc);
    else line([X(-2.6), ey - 3.8, X(3.4), ey - 4.9], 0.75, bc);
    if (blink >= 0.95) {   // closed: just the lash line
      ctx.beginPath(); ctx.moveTo(X(-ewI - 0.2), ey - 0.3);
      ctx.quadraticCurveTo(X(0.2), ey + 1.3, X(ewO + 0.2), ey - 0.5);
      ink(fem ? 0.75 : 0.85); ctx.stroke();
      if (fem) line([X(ewO - 0.2), ey - 0.3, X(ewO + 1.1), ey - 1.2], 0.5);
      continue;
    }
    ctx.save();
    if (blink > 0) { const k = 1 - blink; ctx.translate(0, ey - eh); ctx.scale(1, k); ctx.translate(0, -(ey - eh)); }
    const almond = (c) => {
      c.moveTo(X(-ewI), ey + 0.2);
      c.quadraticCurveTo(X(-1), ey - eh - 0.4, X(1.4), ey - eh);
      c.quadraticCurveTo(X(2.6), ey - eh + 0.6, X(ewO), ey - 0.6);
      c.quadraticCurveTo(X(1.6), ey + eh - 0.1, X(-0.2), ey + eh * 0.95);
      c.quadraticCurveTo(X(-2), ey + eh * 0.7, X(-ewI), ey + 0.2);
      c.closePath();
    };
    ctx.beginPath(); almond(ctx); ctx.fillStyle = '#fffaf4'; ctx.fill();
    ctx.save(); ctx.clip();
    const ix = X(0.2), iy = ey + 0.1, irx = 1.7, iry = fem ? 2.05 : 1.8;
    ctx.beginPath(); ell(ctx, ix, iy, irx, iry);
    ctx.fillStyle = vgrad(iy - iry, iy + iry, [[0, shade(L.eyes, -0.42)], [0.45, L.eyes], [1, shade(L.eyes, 0.42)]]); ctx.fill();
    ink(0.4); ctx.strokeStyle = shade(L.eyes, -0.55); ctx.stroke();
    if (hi) { ctx.beginPath(); ell(ctx, ix, iy + 0.25, irx * 0.68, iry * 0.68); ctx.lineWidth = 0.3; ctx.strokeStyle = shade(L.eyes, -0.28); ctx.stroke(); }
    ctx.beginPath(); ell(ctx, ix, iy - 0.1, 0.72, 1.15); ctx.fillStyle = shade(L.eyes, -0.6); ctx.fill();
    // shadow of the upper lid on the eye
    ctx.globalAlpha = 0.35; ctx.fillStyle = '#4a3a3a'; ctx.beginPath(); ctx.rect(ex - 4, ey - eh - 1, 8, 1.4); ctx.fill(); ctx.globalAlpha = 1;
    // crisp catchlights (1 big, 1 small)
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ell(ctx, ix - s * 0.65, iy - 0.95, 0.62, 0.68); ctx.fill();
    if (hi) { ctx.beginPath(); ell(ctx, ix + s * 0.75, iy + 1.2, 0.3, 0.3); ctx.fill(); }
    ctx.restore();
    // colored thin lower lid
    curve(X(-1.8), ey + eh * 0.85, X(0.8), ey + eh + 0.3, X(2.4), ey + 0.6, hi ? 0.4 : 0.35, shade(SK, -0.35));
    // thick, sharp angled upper lash line with outer flick
    ctx.fillStyle = INK; ctx.beginPath();
    if (fem) {
      ctx.moveTo(X(-ewI - 0.2), ey + 0.4);
      ctx.quadraticCurveTo(X(-1.2), ey - eh - 0.9, X(1.4), ey - eh - 0.6);
      ctx.lineTo(X(3.9), ey - eh - 1.2);                          // flick
      ctx.lineTo(X(3.1), ey - eh + 0.2);
      ctx.lineTo(X(ewO + 0.1), ey - 0.4);
      ctx.quadraticCurveTo(X(2.2), ey - eh + 0.1, X(1.2), ey - eh + 0.2);
      ctx.quadraticCurveTo(X(-1), ey - eh + 0.05, X(-ewI - 0.2), ey + 0.4);
    } else {
      ctx.moveTo(X(-ewI - 0.2), ey);
      ctx.lineTo(X(-1.4), ey - eh - 0.5);
      ctx.lineTo(X(1.6), ey - eh - 0.7);
      ctx.lineTo(X(3.9), ey - eh + 0.1);                          // sharp outer point
      ctx.lineTo(X(ewO), ey - 0.5);
      ctx.lineTo(X(1.8), ey - eh + 0.3);
      ctx.lineTo(X(-1), ey - eh + 0.35);
    }
    ctx.closePath(); ctx.fill();
    if (fem && hi) { line([X(3), ey - 0.9, X(3.9), ey - 1.4], 0.4); }
    ctx.restore();   // blink squash
  }
  // small straight nose line + small neutral mouth
  line([0.4, hy + 4.8, 0, hy + 6.3, 0.8, hy + 6.5], 0.4, shade(SK, -0.38));
  curve(-1.3, hy + 8.4, 0, hy + 8.7, 1.3, hy + 8.3, 0.45, shade(SK, -0.5));
  if (hi && fem) { ctx.globalAlpha = 0.3; curve(-0.8, hy + 9.3, 0, hy + 9.6, 0.8, hy + 9.3, 0.4, '#d9606a'); ctx.globalAlpha = 1; }

  // ================= FRONT HAIR =================
  const bangs = BANGS[HS] || BANGS.short;
  const flyaway = () => { if (!hi) return; curve(-2, hy - 14.4, -4.6, hy - 17.6, -7, hy - 16.4, 0.45, hD); curve(3, hy - 14.6, 5, hy - 17.2, 7.6, hy - 16.6, 0.45, hD); };
  switch (HS) {
    case 'short':
      hairUnion([cap(), ...bangs, ...sideLocks(4.6, 0.4)], { gloss: [hy - 9.6, 7.4], strands: frontStrands });
      flyaway(); break;
    case 'spiky':
      hairUnion([cap(-15),
        lock(-9, -12, 2.6, -15.4, -16.6, -1.2), lock(-5, -14, 2.6, -8, -21, -0.8), lock(0, -14.6, 2.8, -0.6, -22.6, 0), lock(5, -14, 2.6, 7.6, -21, 0.8), lock(9, -12, 2.6, 15.2, -16, 1.2),
        lock(-10.6, -8, 2, -15.6, -9, -1), lock(10.6, -8, 2, 15.6, -9.4, 1),
        ...bangs, ...sideLocks(4, 0.8)], { gloss: [hy - 10, 7.6], strands: frontStrands, y0: hy - 22 });
      break;
    case 'long':
      hairUnion([cap(), ...bangs, lock(-10.2, -6, 2.4, -12.6, 16, -1.6), lock(10.2, -6, 2.4, 12.6, 16, 1.6), lock(-8.8, -5, 1.4, -9.8, 9, -0.6), lock(8.8, -5, 1.4, 9.8, 9, 0.6)],
        { gloss: [hy - 9.6, 7.6], strands: frontStrands, y0: hy - 15, y1: hy + 14 });
      flyaway(); break;
    case 'ponytail':
      hairUnion([cap(), ...bangs, ...sideLocks(7, 0.6)], { gloss: [hy - 9.6, 7.4], strands: frontStrands });
      shape(c => c.roundRect(6.4, hy - 15.6, 3.2, 2.6, 0.8), oc, ocD, rightOf(8.4), IW + 0.4);
      if (hi) { ctx.fillStyle = ocL; ctx.fillRect(6.9, hy - 15.1, 0.8, 1.4); }
      flyaway(); break;
    case 'bob':
      hairUnion([cap(), ...bangs, sideLock(-1, 9.6, 0.2), sideLock(1, 9.6, 0.2)], { gloss: [hy - 9.6, 7.6], strands: frontStrands, y1: hy + 10 });
      // hair clip
      if (hi) { shape(c => c.roundRect(-9, hy - 6.4, 3.6, 1.2, 0.5), ocL, null, null, IW + 0.2); }
      break;
    case 'mohawk': {
      ctx.save(); ctx.beginPath(); face(ctx); ctx.clip(); ctx.globalAlpha = 0.45; ctx.fillStyle = hD;
      ctx.beginPath(); ctx.moveTo(-11, hy - 2); ctx.bezierCurveTo(-11, hy - 9, -7, hy - 11.4, 0, hy - 11.4); ctx.bezierCurveTo(7, hy - 11.4, 11, hy - 9, 11, hy - 2); ctx.quadraticCurveTo(0, hy - 8, -11, hy - 2); ctx.fill(); ctx.restore();
      hairUnion([(c) => { c.moveTo(-3.2, hy - 9.4); c.quadraticCurveTo(-3.8, hy - 13, -2.6, hy - 14.6); c.quadraticCurveTo(0, hy - 13.4, 3.2, hy - 9.4); c.closePath(); },
        lock(-1.4, -11, 2.2, -3.6, -21.6, -1), lock(0.6, -11.6, 2.2, 1.8, -23.4, 0.4), lock(2, -11, 2, 6.4, -20, 1.4), lock(2.6, -10, 1.6, 8.6, -15.4, 1.4)],
        { gloss: [hy - 15.6, 2.6], y0: hy - 23, y1: hy - 9, strands: [[0, -12, 0.6, -16, 1.2, -21], [1.8, -11, 3, -14, 5, -18]] });
      break;
    }
    case 'buns':
      for (const s of [-1, 1]) {
        hairUnion([(c) => ell(c, s * 8.6, hy - 13.4, 4.4, 4.2)], { y0: hy - 17.6, y1: hy - 9, gloss: [hy - 15, 2.4].map((v, i) => i === 0 ? v : v), strands: [[s * 6.4, -16, s * 8.6, -14, s * 10.8, -15], [s * 6.2, -13, s * 8.6, -11, s * 11, -12.4]] });
        shape(c => c.roundRect(s * 8.6 - 2.4, hy - 10.2, 4.8, 1.3, 0.6), oc, null, null, IW + 0.3);
      }
      hairUnion([cap(), ...bangs, ...sideLocks(7, 0.6)], { gloss: [hy - 9.6, 7.4], strands: frontStrands });
      break;
    case 'bald':
      ctx.save(); ctx.globalAlpha = 0.55; ctx.fillStyle = '#fff'; ctx.beginPath(); ell(ctx, -3.6, hy - 7.4, 3, 1.3); ctx.fill(); ctx.restore();
      break;
  }
  });   // headFrame
  ctx.restore();   // whole-body lean/squash
  ctx.restore();   // x, y, scale
  if (realCtx) {
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-atop'; ctx.globalAlpha = flash; ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.restore();
    realCtx.save(); realCtx.setTransform(1, 0, 0, 1, 0, 0);
    realCtx.drawImage(ctx.canvas, 0, 0);
    realCtx.restore();
    realCtx.restore();   // matches the ctx.save() made before switching to the offscreen layer
  }
}

function makeCanvas(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  if (typeof document !== 'undefined') { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  return null;
}

export {
  LOOK_OPTIONS,
  OUTFITS_BY_BODY,
  DEFAULT_LOOK,
  outfitsFor,
  sanitizeLook,
  randomLook,
  drawChibiLook,
};
