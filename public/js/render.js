const FONT = "Fredoka, Inter, sans-serif";

const LOOK = {
  puffhopper: ["#7dcc6a", "#e7f8c8", "ears"],
  petalbit: ["#ff8fb8", "#ffe0ec", "hop"],
  blossombee: ["#ffe08a", "#fff6cf", "wings"],
  shrinepup: ["#f2c1a0", "#ffe8d6", "fluff"],
  bloomkeeper: ["#ff5d8f", "#ffd0e0", "elite"],
  pipkin: ["#ff6b57", "#ffd0c4", "fruit"],
  lanternwisp: ["#ffd56a", "#fff1c2", "wings"],
  bounceapple: ["#e23d4a", "#ffb0b6", "hop"],
  twigling: ["#8a5a32", "#e7c39a", "fluff"],
  grovelantern: ["#ffcf70", "#fff6d4", "elite"],
  coalgrin: ["#4a5160", "#ffb15a", "rock"],
  emberbat: ["#ff7a3c", "#ffd0a8", "wings"],
  hopcinder: ["#6a3a32", "#ff8a55", "hop"],
  ashmite: ["#2e343c", "#8d96a3", "rock"],
  magmamiko: ["#ff4d3a", "#ffd0a0", "elite"],
  shardpip: ["#d7f4ff", "#ffffff", "ice"],
  frostmoth: ["#bfe9ff", "#ffffff", "wings"],
  skipflake: ["#9fd0ea", "#f4fbff", "hop"],
  bellmarsh: ["#7ec8ff", "#e7f6ff", "fluff"],
  shrinefox: ["#f2f6ff", "#ffd0e4", "elite"],
  moonmite: ["#6a5ac8", "#d7d0ff", "fluff"],
  glimwraith: ["#c9b6ff", "#fff6d4", "wings"],
  starhopper: ["#8b7cff", "#ffe08a", "hop"],
  nightbell: ["#3a2d78", "#b9a6ff", "fluff"],
  mooncrown: ["#f0d78c", "#fff8ea", "elite"],
};

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function ink(ctx, width = 3) {
  ctx.lineWidth = width;
  ctx.strokeStyle = "#241824";
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.stroke();
}

function eye(ctx, x, y, iris, big = false) {
  const r = big ? 3.4 : 2.4;
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.ellipse(x, y, r + 1.1, r + 1.6, 0, 0, Math.PI * 2);
  ctx.fill();
  ink(ctx, 1.6);
  ctx.fillStyle = iris;
  ctx.beginPath();
  ctx.arc(x, y + 0.4, r * 0.72, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#1a1020";
  ctx.beginPath();
  ctx.arc(x, y + 0.6, r * 0.38, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.arc(x - r * 0.28, y - r * 0.15, r * 0.22, 0, Math.PI * 2);
  ctx.fill();
}

function hairFor(classId, color) {
  return { warrior: "#3a2418", mage: "#7a4ec4", archer: "#c45a38", thief: "#2a2038" }[classId] || color || "#3a2418";
}

function irisFor(classId) {
  return { warrior: "#5a3a28", mage: "#6a4cff", archer: "#2f8a4a", thief: "#e0a020" }[classId] || "#3a3050";
}

function drawChibi(ctx, hero, now) {
  const { x, y, facing = 1, pose, classId, color, vx = 0, vy = 0, onLadder } = hero;
  const bob = pose === "down" ? 0 : Math.sin(now / 180 + x) * (Math.abs(vx) > 20 ? 1.6 : 0.8);
  ctx.save();
  ctx.translate(x + 13, y + 40 + bob);
  ctx.scale(facing < 0 ? -1 : 1, 1);
  if (pose === "down") ctx.rotate(-1.05);
  else if (vy < -80) ctx.rotate(-0.15);
  else if (!hero.onGround && !onLadder) ctx.rotate(0.08);

  ctx.fillStyle = "rgba(36,24,36,.22)";
  ctx.beginPath();
  ctx.ellipse(0, 2, 14, 4, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = "#241824";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-5, -12);
  ctx.lineTo(-7, 0);
  ctx.moveTo(5, -12);
  ctx.lineTo(7, 0);
  ctx.stroke();

  roundRect(ctx, -10, -28, 20, 18, 7);
  ctx.fillStyle = color || "#e25b45";
  ctx.fill();
  ink(ctx, 2.5);
  ctx.fillStyle = "rgba(255,255,255,.28)";
  roundRect(ctx, -7, -26, 8, 6, 3);
  ctx.fill();

  ctx.beginPath();
  ctx.arc(0, -40, 13, 0, Math.PI * 2);
  ctx.fillStyle = "#ffe1c8";
  ctx.fill();
  ink(ctx, 2.5);
  ctx.fillStyle = "rgba(214,150,120,.28)";
  ctx.beginPath();
  ctx.ellipse(0, -34, 8, 5, 0, 0, Math.PI);
  ctx.fill();

  const hair = hairFor(classId, hero.hair);
  ctx.fillStyle = hair;
  if (classId === "mage") {
    ctx.beginPath();
    ctx.arc(-4, -46, 10, Math.PI, 0);
    ctx.quadraticCurveTo(12, -36, 14, -18);
    ctx.quadraticCurveTo(6, -28, 0, -34);
    ctx.fill();
    ink(ctx, 2);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(-8, -48);
    ctx.lineTo(0, -64);
    ctx.lineTo(8, -48);
    ctx.closePath();
    ctx.fill();
    ink(ctx, 2);
  } else if (classId === "archer") {
    ctx.beginPath();
    ctx.arc(0, -46, 12, Math.PI * 0.9, Math.PI * 2.15);
    ctx.quadraticCurveTo(16, -30, 8, -22);
    ctx.quadraticCurveTo(0, -34, -12, -40);
    ctx.fill();
    ink(ctx, 2);
    ctx.fillStyle = "#ff6d8a";
    ctx.beginPath();
    ctx.moveTo(6, -56);
    ctx.lineTo(16, -66);
    ctx.lineTo(8, -50);
    ctx.fill();
  } else if (classId === "thief") {
    ctx.beginPath();
    ctx.moveTo(-12, -36);
    ctx.lineTo(-8, -56);
    ctx.lineTo(-2, -46);
    ctx.lineTo(2, -60);
    ctx.lineTo(8, -46);
    ctx.lineTo(12, -54);
    ctx.lineTo(12, -34);
    ctx.closePath();
    ctx.fill();
    ink(ctx, 2);
  } else {
    ctx.beginPath();
    ctx.moveTo(-12, -38);
    ctx.lineTo(-10, -58);
    ctx.lineTo(-2, -46);
    ctx.lineTo(2, -62);
    ctx.lineTo(8, -48);
    ctx.lineTo(14, -56);
    ctx.lineTo(12, -36);
    ctx.closePath();
    ctx.fill();
    ink(ctx, 2);
  }

  const iris = irisFor(classId);
  const blink = Math.sin(now / 1600 + x) > 0.96 || pose === "down";
  if (blink) {
    ctx.strokeStyle = "#241824";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-7, -40);
    ctx.lineTo(-2, -40);
    ctx.moveTo(3, -40);
    ctx.lineTo(8, -40);
    ctx.stroke();
  } else {
    eye(ctx, -4.5, -40, iris, true);
    eye(ctx, 4.6, -40, iris, true);
  }
  ctx.fillStyle = "rgba(255,120,150,.45)";
  ctx.beginPath();
  ctx.ellipse(-8, -35, 2.2, 1.2, 0, 0, Math.PI * 2);
  ctx.ellipse(8, -35, 2.2, 1.2, 0, 0, Math.PI * 2);
  ctx.fill();

  drawWeapon(ctx, hero);
  if (pose === "hit") {
    ctx.fillStyle = "rgba(255,255,255,.45)";
    ctx.beginPath();
    ctx.arc(0, -28, 20, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawWeapon(ctx, hero) {
  const swinging = hero.pose === "attack" || hero.pose === "skill";
  if (swinging) ctx.rotate(hero.pose === "skill" ? -1.05 : -0.7);
  const metal = hero.weaponRarity === "rare" ? "#e4c6ff" : hero.weaponRarity === "fine" ? "#b7e0ff" : "#f4f7fb";
  if (hero.classId === "mage") {
    ctx.strokeStyle = "#6b442c";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(12, -16);
    ctx.lineTo(22, -48);
    ctx.stroke();
    ctx.fillStyle = hero.pose === "skill" ? "#fff6c8" : "#9eb6ff";
    ctx.beginPath();
    ctx.arc(22, -52, 6, 0, Math.PI * 2);
    ctx.fill();
    ink(ctx, 2);
    return;
  }
  if (hero.classId === "archer") {
    ctx.strokeStyle = "#6b442c";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(16, -24, 12, -1.2, 1.2);
    ctx.stroke();
    ctx.strokeStyle = "#ffd0e0";
    ctx.beginPath();
    ctx.moveTo(16, -36);
    ctx.lineTo(16, -12);
    ctx.stroke();
    return;
  }
  if (hero.classId === "thief") {
    ctx.fillStyle = metal;
    ctx.beginPath();
    ctx.moveTo(10, -18);
    ctx.lineTo(26, -36);
    ctx.lineTo(29, -32);
    ctx.lineTo(14, -14);
    ctx.closePath();
    ctx.fill();
    ink(ctx, 2);
    return;
  }
  ctx.fillStyle = metal;
  ctx.beginPath();
  ctx.moveTo(8, -20);
  ctx.lineTo(14, -46);
  ctx.lineTo(20, -42);
  ctx.lineTo(14, -16);
  ctx.closePath();
  ctx.fill();
  ink(ctx, 2);
  ctx.fillStyle = "#ffd56a";
  ctx.fillRect(8, -20, 10, 4);
}

function drawMonster(ctx, mob, now) {
  const look = LOOK[mob.kind] || LOOK.puffhopper;
  const [color, belly, tag] = look;
  const elite = mob.elite || tag === "elite";
  const bob = tag === "wings" || mob.role === "fly"
    ? Math.sin(now / 220 + mob.x) * 4
    : Math.sin(now / 200 + mob.x) * 1.5;
  ctx.save();
  ctx.translate(mob.x + mob.w / 2, mob.y + mob.h + bob);
  ctx.scale((mob.facing || 1) < 0 ? -1 : 1, elite ? 1.15 : 1);
  ctx.fillStyle = "rgba(36,24,36,.2)";
  ctx.beginPath();
  ctx.ellipse(0, 0, elite ? 18 : 12, 4, 0, 0, Math.PI * 2);
  ctx.fill();

  if (tag === "wings" || mob.role === "fly") {
    ctx.fillStyle = "rgba(255,255,255,.82)";
    ctx.beginPath();
    ctx.ellipse(-14, -20, 10, 6, -0.6, 0, Math.PI * 2);
    ctx.ellipse(14, -20, 10, 6, 0.6, 0, Math.PI * 2);
    ctx.fill();
    ink(ctx, 2);
  }

  ctx.beginPath();
  ctx.ellipse(0, -18, elite ? 18 : 14, elite ? 16 : 12, 0, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ink(ctx, 2.5);
  ctx.fillStyle = "rgba(0,0,0,.12)";
  ctx.beginPath();
  ctx.ellipse(3, -12, 9, 6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = belly;
  ctx.beginPath();
  ctx.ellipse(0, -14, 7, 5, 0, 0, Math.PI * 2);
  ctx.fill();

  if (tag === "ears" || tag === "fluff" || tag === "elite") {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(-8, -32, 4, 8, -0.3, 0, Math.PI * 2);
    ctx.ellipse(8, -32, 4, 8, 0.3, 0, Math.PI * 2);
    ctx.fill();
    ink(ctx, 2);
  }
  if (tag === "fruit") {
    ctx.strokeStyle = "#2f6b34";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, -30);
    ctx.lineTo(2, -40);
    ctx.stroke();
    ctx.fillStyle = "#3d9a45";
    ctx.beginPath();
    ctx.ellipse(8, -36, 7, 3.5, -0.5, 0, Math.PI * 2);
    ctx.fill();
  }
  if (elite) {
    ctx.fillStyle = "#ffd56a";
    ctx.beginPath();
    ctx.moveTo(-8, -34);
    ctx.lineTo(-4, -44);
    ctx.lineTo(0, -34);
    ctx.lineTo(4, -44);
    ctx.lineTo(8, -34);
    ctx.closePath();
    ctx.fill();
    ink(ctx, 2);
  }
  eye(ctx, -5, -20, "#3a3058", elite);
  eye(ctx, 5, -20, "#3a3058", elite);
  ctx.fillStyle = "rgba(255,120,150,.4)";
  ctx.beginPath();
  ctx.ellipse(-9, -16, 2, 1, 0, 0, Math.PI * 2);
  ctx.ellipse(9, -16, 2, 1, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function bar(ctx, x, y, w, pct, color) {
  const p = Math.max(0, Math.min(1, pct));
  roundRect(ctx, x, y, w, 7, 3);
  ctx.fillStyle = "rgba(20,12,24,.8)";
  ctx.fill();
  if (p > 0) {
    roundRect(ctx, x, y, Math.max(7, w * p), 7, 3);
    ctx.fillStyle = color;
    ctx.fill();
  }
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "#fff";
  roundRect(ctx, x, y, w, 7, 3);
  ctx.stroke();
}

function plate(ctx, x, y, name, level, elite) {
  ctx.save();
  ctx.font = `700 11px ${FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const w = Math.min(132, ctx.measureText(name).width + 16);
  roundRect(ctx, x - w / 2, y, w, elite ? 26 : 22, 8);
  ctx.fillStyle = "rgba(28,18,36,.82)";
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = elite ? "#ffd56a" : "#fff";
  ctx.stroke();
  ctx.fillStyle = "#fff8f2";
  ctx.fillText(name, x, y + (level === "" ? 11 : 8));
  if (level !== "") {
    ctx.font = `700 9px ${FONT}`;
    ctx.fillStyle = "#ffd56a";
    ctx.fillText(elite ? `Lv ${level}  ELITE` : `Lv ${level}`, x, y + 18);
  } else if (elite) {
    ctx.font = `700 9px ${FONT}`;
    ctx.fillStyle = "#ffd56a";
    ctx.fillText("ELITE", x, y + 18);
  }
  ctx.restore();
}

function drawPlatforms(ctx, map, zone) {
  for (const ladder of map.ladders) {
    ctx.strokeStyle = "#8a5a3a";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(ladder.x + 2, ladder.y);
    ctx.lineTo(ladder.x + 2, ladder.y + ladder.h);
    ctx.moveTo(ladder.x + ladder.w - 2, ladder.y);
    ctx.lineTo(ladder.x + ladder.w - 2, ladder.y + ladder.h);
    ctx.stroke();
    ctx.strokeStyle = "#f2d2a8";
    for (let y = ladder.y + 8; y < ladder.y + ladder.h; y += 10) {
      ctx.beginPath();
      ctx.moveTo(ladder.x + 2, y);
      ctx.lineTo(ladder.x + ladder.w - 2, y);
      ctx.stroke();
    }
  }
  for (const platform of map.platforms) {
    roundRect(ctx, platform.x, platform.y, platform.w, 22, 8);
    ctx.fillStyle = zone?.ground || "#3d9a45";
    ctx.fill();
    ink(ctx, 2.5);
    ctx.fillStyle = zone?.accent || "#d8ef9a";
    roundRect(ctx, platform.x, platform.y, platform.w, 8, 6);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,.45)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(platform.x + 8, platform.y + 4);
    ctx.lineTo(platform.x + platform.w - 10, platform.y + 4);
    ctx.stroke();
  }
}

function drawScenery(ctx, zone, map, now) {
  const id = zone?.id;
  if (id === "clover" || id === "orchard") {
    for (const tree of [180, 860, 1500, 2100]) {
      ctx.fillStyle = id === "orchard" ? "#6b442c" : "#8a5a4a";
      ctx.fillRect(tree, 430, 10, 56);
      ctx.fillStyle = id === "orchard" ? "#3f8f45" : "#ff9eb8";
      ctx.beginPath();
      ctx.arc(tree + 5, 420, 28, 0, Math.PI * 2);
      ctx.fill();
      ink(ctx, 2);
    }
  }
  const gateX = id === "hollow" ? 640 : 520;
  ctx.fillStyle = id === "spire" ? "#c9b6ff" : "#f6efe4";
  ctx.fillRect(gateX, 400, 8, 86);
  ctx.fillRect(gateX + 70, 400, 8, 86);
  roundRect(ctx, gateX - 6, 386, 90, 16, 6);
  ctx.fill();
  ink(ctx, 2);
  if (id === "orchard" || id === "spire" || id === "hollow") {
    for (const lx of [300, 1100, 1900]) {
      ctx.fillStyle = "#ffd56a";
      ctx.beginPath();
      ctx.arc(lx, 300, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(255,213,106,.35)";
      ctx.lineWidth = 8;
      ctx.stroke();
    }
  }
  void map;
  void now;
}

function drawSky(ctx, zone, view) {
  const sky = ctx.createLinearGradient(0, 0, 0, view.h);
  const top = zone?.sky?.[0] || "#9fd6ff";
  const bottom = zone?.sky?.[1] || "#ffe4f0";
  sky.addColorStop(0, top);
  sky.addColorStop(0.55, bottom);
  sky.addColorStop(1, zone?.hill || "#b7e7a0");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, view.w, view.h);
  ctx.fillStyle = "rgba(255,255,255,.72)";
  for (let i = 0; i < 4; i += 1) {
    const x = (i * 140 + 30) % (view.w + 40) - 10;
    ctx.beginPath();
    ctx.ellipse(x, 36 + (i % 3) * 14, 28, 10, 0, 0, Math.PI * 2);
    ctx.ellipse(x + 22, 40 + (i % 3) * 14, 18, 8, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

function petals(ctx, zone, view, now) {
  const id = zone?.id;
  const color = id === "hollow" ? "rgba(255,140,70,.8)" : id === "glass" ? "rgba(255,255,255,.9)" : id === "spire" ? "rgba(255,240,190,.9)" : "rgba(255,170,196,.9)";
  ctx.fillStyle = color;
  for (let i = 0; i < 14; i += 1) {
    const x = (i * 67 + now / 18) % (view.w + 20) - 10;
    const y = (i * 41 + now / 28) % (view.h * 0.7);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(now / 400 + i);
    ctx.fillRect(-3, -1.5, 6, 3);
    ctx.restore();
  }
}

function drawSlash(ctx, hero) {
  const big = hero.pose === "skill";
  ctx.save();
  ctx.translate(hero.x + 13, hero.y + 18);
  ctx.scale(hero.facing < 0 ? -1 : 1, 1);
  ctx.globalAlpha = big ? 0.9 : 0.75;
  ctx.lineCap = "round";
  if (hero.classId === "mage") {
    ctx.fillStyle = "rgba(198, 214, 255, .35)";
    ctx.strokeStyle = "#fff6c8";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(big ? 62 : 50, 0, big ? 40 : 28, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (hero.classId === "archer") {
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = big ? 7 : 3;
    ctx.beginPath();
    ctx.moveTo(18, 0);
    ctx.lineTo(big ? 130 : 96, 0);
    ctx.stroke();
    ctx.fillStyle = "#ffe08a";
    ctx.beginPath();
    ctx.moveTo(big ? 130 : 96, 0);
    ctx.lineTo((big ? 130 : 96) - 10, -5);
    ctx.lineTo((big ? 130 : 96) - 10, 5);
    ctx.fill();
  } else if (hero.classId === "thief") {
    ctx.strokeStyle = "#e0a020";
    ctx.lineWidth = 3;
    for (const tilt of big ? [-0.5, 0, 0.45] : [-0.35, 0.3]) {
      ctx.beginPath();
      ctx.arc(16, 0, big ? 34 : 22, tilt - 0.45, tilt + 0.45);
      ctx.stroke();
    }
  } else {
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = big ? 6 : 4;
    ctx.beginPath();
    ctx.arc(8, 2, big ? 52 : 36, -1.25, 1.15);
    ctx.stroke();
  }
  ctx.restore();
}

function drawFloaters(ctx, floaters, now) {
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let i = floaters.length - 1; i >= 0; i -= 1) {
    const floater = floaters[i];
    const age = now - floater.born;
    if (age > 800) {
      floaters.splice(i, 1);
      continue;
    }
    ctx.save();
    ctx.globalAlpha = Math.max(0, 1 - age / 800);
    ctx.translate(floater.x, floater.y - age * 0.05);
    ctx.rotate(floater.crit ? -0.18 : -0.05);
    ctx.font = `800 ${floater.crit ? 22 : 16}px ${FONT}`;
    ctx.lineWidth = 4;
    ctx.strokeStyle = "#241824";
    ctx.strokeText(floater.text, 0, 0);
    ctx.fillStyle = floater.color;
    ctx.fillText(floater.text, 0, 0);
    ctx.restore();
  }
}

function burst(ctx, x, y, life) {
  ctx.save();
  ctx.translate(x, y);
  ctx.globalAlpha = Math.max(0, life);
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 3;
  for (let i = 0; i < 8; i += 1) {
    const a = (Math.PI * 2 * i) / 8;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 6, Math.sin(a) * 6);
    ctx.lineTo(Math.cos(a) * 18, Math.sin(a) * 18);
    ctx.stroke();
  }
  ctx.fillStyle = "#ffe08a";
  ctx.beginPath();
  ctx.arc(0, 0, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function speedLines(ctx, view, now) {
  ctx.save();
  ctx.globalAlpha = 0.45;
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 2;
  for (let i = 0; i < 7; i += 1) {
    const y = 40 + i * (view.h / 8);
    const x = (now / 4 + i * 80) % (view.w + 60) - 30;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 28, y);
    ctx.stroke();
  }
  ctx.restore();
}

function cutIn(ctx, cut, view) {
  const life = (cut.until - performance.now()) / 700;
  if (life <= 0) return;
  ctx.save();
  ctx.globalAlpha = Math.min(1, life * 1.4);
  roundRect(ctx, 16, view.h * 0.28, Math.min(220, view.w - 32), 54, 12);
  ctx.fillStyle = cut.color || "#ff7aa2";
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = "#fff";
  ctx.stroke();
  eye(ctx, 42, view.h * 0.28 + 28, "#fff", true);
  ctx.fillStyle = "#fff";
  ctx.font = `800 18px ${FONT}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(cut.name || "Skill", 64, view.h * 0.28 + 28);
  ctx.restore();
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

/** Keep the hero in a still box. Facing, hops, and small corrections do not move the view. */
export function followCamera(cam, self, map, view, zoneId, dtMs) {
  const heroX = self.x + 13;
  const heroY = self.y + 22;
  const anchorX = view.w * 0.46;
  const anchorY = view.h * 0.58;
  const maxX = Math.max(0, map.w - view.w);
  const maxY = Math.max(0, map.h - view.h);
  if (!cam.ready || cam.zone !== zoneId) {
    cam.x = clamp(heroX - anchorX, 0, maxX);
    cam.y = clamp(heroY - anchorY, 0, maxY);
    cam.ready = true;
    cam.zone = zoneId;
    return { x: Math.round(cam.x), y: Math.round(cam.y) };
  }
  const centerX = cam.x + anchorX;
  const centerY = cam.y + anchorY;
  let targetX = cam.x;
  let targetY = cam.y;
  const deadX = 48;
  const deadY = 84;
  if (heroX > centerX + deadX) targetX = cam.x + (heroX - (centerX + deadX));
  else if (heroX < centerX - deadX) targetX = cam.x + (heroX - (centerX - deadX));
  if (heroY > centerY + deadY) targetY = cam.y + (heroY - (centerY + deadY));
  else if (heroY < centerY - deadY) targetY = cam.y + (heroY - (centerY - deadY));
  targetX = clamp(targetX, 0, maxX);
  targetY = clamp(targetY, 0, maxY);
  const t = 1 - Math.exp(-Math.min(50, Math.max(0, dtMs)) / 220);
  cam.x = clamp(cam.x + (targetX - cam.x) * t, 0, maxX);
  cam.y = clamp(cam.y + (targetY - cam.y) * t, 0, maxY);
  return { x: Math.round(cam.x), y: Math.round(cam.y) };
}

function draw(ctx, snap, now, view, cam, dt) {
  const zone = snap.zone;
  const map = snap.map;
  drawSky(ctx, zone, view);
  if (!map || !snap.self) {
    petals(ctx, zone, view, now);
    return;
  }
  const self = snap.self;
  const shot = followCamera(cam, self, map, view, zone?.id || "", dt);

  ctx.save();
  ctx.translate(-shot.x, -shot.y);
  drawScenery(ctx, zone, map, now);
  drawPlatforms(ctx, map, zone);
  for (const mob of snap.mobs || []) {
    drawMonster(ctx, mob, now);
    plate(ctx, mob.x + mob.w / 2, mob.y - 28, mob.name, mob.elite ? "!" : "", mob.elite);
    bar(ctx, mob.x, mob.y - 8, mob.w, mob.maxHp ? mob.hp / mob.maxHp : 0, mob.elite ? "#ffd56a" : "#ff8fb3");
  }
  for (const hero of snap.others || []) {
    if (hero.pose === "attack" || hero.pose === "skill") drawSlash(ctx, hero);
    drawChibi(ctx, hero, now);
    plate(ctx, hero.x + 13, hero.y - 36, hero.name, hero.level, false);
    if (hero.bubble) {
      ctx.font = `700 11px ${FONT}`;
      ctx.textAlign = "center";
      roundRect(ctx, hero.x - 20, hero.y - 58, 70, 18, 8);
      ctx.fillStyle = "#fff";
      ctx.fill();
      ink(ctx, 2);
      ctx.fillStyle = "#241824";
      ctx.fillText(hero.bubble.slice(0, 16), hero.x + 15, hero.y - 49);
    }
  }
  if (self.pose === "attack" || self.pose === "skill") drawSlash(ctx, self);
  drawChibi(ctx, self, now);
  plate(ctx, self.x + 13, self.y - 36, self.name, self.level, false);
  bar(ctx, self.x, self.y - 8, 26, self.maxHp ? self.hp / self.maxHp : 0, "#ff5d7a");
  for (const hit of snap.bursts || []) burst(ctx, hit.x, hit.y, (hit.until - now) / 280);
  drawFloaters(ctx, snap.floaters || [], now);
  ctx.restore();

  petals(ctx, zone, view, now);
  if (snap.speedUntil > now) speedLines(ctx, view, now);
  if (snap.cutin && snap.cutin.until > now) cutIn(ctx, snap.cutin, view);
  if (snap.levelFx && now < snap.levelFx.until) {
    const life = (snap.levelFx.until - now) / 1600;
    ctx.save();
    if (!snap.reduce) {
      ctx.fillStyle = `rgba(255, 236, 250, ${Math.min(0.45, life)})`;
      ctx.fillRect(0, 0, view.w, view.h);
      for (let i = 0; i < 16; i += 1) {
        const a = now / 280 + i;
        ctx.fillStyle = i % 2 ? "#fff" : "#ffd0e4";
        ctx.fillRect(view.w / 2 + Math.cos(a) * (20 + i * 8), view.h * 0.28 + Math.sin(a * 1.3) * 20, 4, 4);
      }
    }
    ctx.textAlign = "center";
    ctx.font = `800 28px ${FONT}`;
    ctx.lineWidth = 6;
    ctx.strokeStyle = "#241824";
    ctx.strokeText("LEVEL UP", view.w / 2, view.h * 0.24);
    ctx.fillStyle = "#fff";
    ctx.fillText("LEVEL UP", view.w / 2, view.h * 0.24);
    ctx.font = `800 16px ${FONT}`;
    ctx.fillStyle = "#ffd56a";
    ctx.fillText(`Level ${snap.levelFx.level}`, view.w / 2, view.h * 0.24 + 26);
    ctx.restore();
  }
}

export function createStage(canvas, getSnapshot) {
  const ctx = canvas.getContext("2d");
  let running = true;
  const view = { w: 390, h: 480 };
  const cam = { x: 0, y: 0, ready: false, zone: null, last: 0 };
  function frame(now) {
    if (!running) return;
    const dt = cam.last ? Math.min(50, now - cam.last) : 16;
    cam.last = now;
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(rect.width * dpr));
    const h = Math.max(1, Math.round(rect.height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const nextH = Math.max(320, Math.round(390 * (rect.height / Math.max(1, rect.width))));
    if (Math.abs(nextH - view.h) >= 2) view.h = nextH;
    view.w = 390;
    ctx.setTransform(canvas.width / view.w, 0, 0, canvas.height / view.h, 0, 0);
    draw(ctx, getSnapshot() || {}, now, view, cam, dt);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  return () => {
    running = false;
  };
}
