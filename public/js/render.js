const VW = 400;
const VH = 250;
const FONT = "Fredoka, Inter, sans-serif";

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

function paint(ctx, fill, draw) {
  draw();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = "#1d2733";
  ctx.lineJoin = "round";
  ctx.stroke();
}

function bladeColor(rarity) {
  if (rarity === "rare") return "#d7b0ff";
  if (rarity === "fine") return "#9fd4ff";
  return "#e7eef6";
}

function drawWeapon(ctx, hero) {
  const metal = bladeColor(hero.weaponRarity);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (hero.classId === "mage") {
    ctx.strokeStyle = "#6b442c";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(16, -18);
    ctx.lineTo(28, -62);
    ctx.stroke();
    ctx.fillStyle = hero.pose === "skill" ? "#fff4c4" : "#9eb6ff";
    ctx.beginPath();
    ctx.arc(28, -66, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#1d2733";
    ctx.lineWidth = 2;
    ctx.stroke();
    return;
  }
  if (hero.classId === "archer") {
    ctx.strokeStyle = "#6b442c";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(18, -36, 14, -1.2, 1.2);
    ctx.stroke();
    ctx.strokeStyle = "#f2d56b";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(18, -50);
    ctx.lineTo(18, -22);
    ctx.stroke();
    return;
  }
  if (hero.classId === "thief") {
    paint(ctx, metal, () => {
      ctx.beginPath();
      ctx.moveTo(14, -28);
      ctx.lineTo(30, -48);
      ctx.lineTo(33, -44);
      ctx.lineTo(18, -24);
      ctx.closePath();
    });
    ctx.fillStyle = "#6b442c";
    ctx.fillRect(12, -26, 8, 4);
    return;
  }
  paint(ctx, metal, () => {
    ctx.beginPath();
    ctx.moveTo(12, -30);
    ctx.lineTo(18, -58);
    ctx.lineTo(24, -54);
    ctx.lineTo(18, -26);
    ctx.closePath();
  });
  ctx.fillStyle = "#f2d56b";
  ctx.fillRect(10, -30, 12, 4);
}

function drawHero(ctx, x, y, hero, now) {
  const bob = hero.pose === "down" ? 8 : Math.sin(now / 220 + x) * 2.2;
  const lunge = hero.pose === "attack" || hero.pose === "skill" ? 13 : 0;
  ctx.save();
  ctx.translate(x + lunge, y + bob);
  ctx.scale(hero.scale || 1, hero.scale || 1);
  ctx.fillStyle = "rgba(16,24,32,.25)";
  ctx.beginPath();
  ctx.ellipse(0, 3, 16, 5, 0, 0, Math.PI * 2);
  ctx.fill();
  if (hero.pose === "down") ctx.rotate(-1.05);

  ctx.strokeStyle = "#1d2733";
  ctx.lineWidth = 4;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(-5, -10);
  ctx.lineTo(-8, 0);
  ctx.moveTo(5, -10);
  ctx.lineTo(8, 0);
  ctx.stroke();
  ctx.fillStyle = "#2d3a4a";
  ctx.beginPath();
  ctx.arc(-8, 1, 3.2, 0, Math.PI * 2);
  ctx.arc(8, 1, 3.2, 0, Math.PI * 2);
  ctx.fill();

  paint(ctx, hero.color, () => roundRect(ctx, -12, -40, 24, 28, 8));
  ctx.fillStyle = "#f2d56b";
  ctx.fillRect(-12, -22, 24, 4);

  paint(ctx, "#ffe1c4", () => {
    ctx.beginPath();
    ctx.arc(0, -52, 12, 0, Math.PI * 2);
  });

  if (hero.classId === "mage") {
    paint(ctx, hero.color, () => {
      ctx.beginPath();
      ctx.moveTo(-12, -56);
      ctx.lineTo(0, -78);
      ctx.lineTo(12, -56);
      ctx.closePath();
    });
  } else if (hero.classId === "thief") {
    paint(ctx, hero.color, () => roundRect(ctx, -13, -64, 26, 14, 7));
  } else {
    ctx.fillStyle = hero.hair;
    ctx.beginPath();
    ctx.arc(0, -56, 12, Math.PI * 1.02, Math.PI * 1.98);
    ctx.fill();
    ctx.strokeStyle = "#1d2733";
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  if (hero.classId === "archer") {
    ctx.fillStyle = "#e25b45";
    ctx.beginPath();
    ctx.moveTo(8, -66);
    ctx.lineTo(16, -74);
    ctx.lineTo(10, -60);
    ctx.fill();
  }

  const blink = Math.sin(now / 1700 + x) > 0.97;
  ctx.fillStyle = "#1d2733";
  if (blink || hero.pose === "down") {
    ctx.fillRect(-6.5, -53, 4, 1.4);
    ctx.fillRect(2.5, -53, 4, 1.4);
  } else {
    ctx.beginPath();
    ctx.arc(-4.2, -52, 1.5, 0, Math.PI * 2);
    ctx.arc(4.2, -52, 1.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = "rgba(226,91,69,.4)";
  ctx.beginPath();
  ctx.ellipse(-7, -47, 2.2, 1.2, 0, 0, Math.PI * 2);
  ctx.ellipse(7, -47, 2.2, 1.2, 0, 0, Math.PI * 2);
  ctx.fill();

  drawWeapon(ctx, hero);
  if (hero.pose === "hit") {
    ctx.fillStyle = "rgba(255,255,255,.4)";
    ctx.beginPath();
    ctx.arc(0, -36, 24, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawMonster(ctx, x, y, monster, now, shake) {
  const bob = Math.sin(now / 260 + 2) * 2;
  const ox = shake ? Math.sin(now / 18) * 4 : 0;
  ctx.save();
  ctx.translate(x + ox, y + bob);
  ctx.fillStyle = "rgba(16,24,32,.25)";
  ctx.beginPath();
  ctx.ellipse(0, 2, 20, 5, 0, 0, Math.PI * 2);
  ctx.fill();
  if (monster.kind === "pipkin") drawPipkin(ctx);
  else if (monster.kind === "coalgrin") drawCoalgrin(ctx, now);
  else if (monster.kind === "shardpip") drawShardpip(ctx);
  else if (monster.kind === "glimwraith") drawWraith(ctx, now);
  else drawPuffhopper(ctx);
  if (shake) {
    ctx.fillStyle = "rgba(255,255,255,.45)";
    ctx.beginPath();
    ctx.ellipse(0, -24, 22, 18, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function eye(ctx, x, y) {
  ctx.fillStyle = "#1d2733";
  ctx.beginPath();
  ctx.arc(x, y, 2.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.arc(x - 0.6, y - 0.7, 0.7, 0, Math.PI * 2);
  ctx.fill();
}

function drawPuffhopper(ctx) {
  paint(ctx, "#7dcc6a", () => {
    ctx.beginPath();
    ctx.ellipse(0, -22, 20, 16, 0, 0, Math.PI * 2);
  });
  ctx.fillStyle = "#e9f8c9";
  ctx.beginPath();
  ctx.ellipse(0, -16, 11, 8, 0, 0, Math.PI * 2);
  ctx.fill();
  paint(ctx, "#8ed67a", () => {
    ctx.beginPath();
    ctx.ellipse(-10, -40, 5, 12, -0.3, 0, Math.PI * 2);
    ctx.ellipse(10, -40, 5, 12, 0.3, 0, Math.PI * 2);
  });
  eye(ctx, -7, -24);
  eye(ctx, 6, -24);
  ctx.fillStyle = "rgba(226,91,69,.45)";
  ctx.beginPath();
  ctx.ellipse(-12, -18, 2.4, 1.4, 0, 0, Math.PI * 2);
  ctx.ellipse(12, -18, 2.4, 1.4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#1d2733";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, -16, 3, 0.2, Math.PI - 0.2);
  ctx.stroke();
}

function drawPipkin(ctx) {
  paint(ctx, "#e25b4c", () => {
    ctx.beginPath();
    ctx.arc(0, -24, 18, 0, Math.PI * 2);
  });
  ctx.fillStyle = "rgba(255,255,255,.28)";
  ctx.beginPath();
  ctx.ellipse(-6, -30, 5, 3, -0.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#2f6b34";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, -40);
  ctx.lineTo(2, -50);
  ctx.stroke();
  ctx.fillStyle = "#3d9a45";
  ctx.beginPath();
  ctx.ellipse(8, -48, 8, 4, -0.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#1d2733";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-8, -6);
  ctx.lineTo(-10, 2);
  ctx.moveTo(8, -6);
  ctx.lineTo(10, 2);
  ctx.stroke();
  eye(ctx, -6, -26);
  eye(ctx, 6, -26);
  ctx.strokeStyle = "#1d2733";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(-1, -20, 4, 0.15, Math.PI - 0.15);
  ctx.stroke();
}

function drawCoalgrin(ctx, now) {
  paint(ctx, "#3a4048", () => {
    ctx.beginPath();
    ctx.moveTo(-20, -8);
    ctx.lineTo(-16, -36);
    ctx.lineTo(-4, -44);
    ctx.lineTo(10, -38);
    ctx.lineTo(20, -18);
    ctx.lineTo(14, -6);
    ctx.closePath();
  });
  ctx.strokeStyle = `rgba(255, 122, 60, ${0.7 + Math.sin(now / 180) * 0.3})`;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-8, -30);
  ctx.lineTo(0, -18);
  ctx.lineTo(6, -26);
  ctx.stroke();
  ctx.fillStyle = "#ffb15a";
  ctx.beginPath();
  ctx.arc(-6, -28, 2.4, 0, Math.PI * 2);
  ctx.arc(7, -26, 2.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#1d2733";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, -16, 5, 0.2, Math.PI - 0.2);
  ctx.stroke();
}

function drawShardpip(ctx) {
  paint(ctx, "#d7f4ff", () => {
    ctx.beginPath();
    ctx.moveTo(0, -50);
    ctx.lineTo(18, -24);
    ctx.lineTo(10, -6);
    ctx.lineTo(-10, -6);
    ctx.lineTo(-18, -24);
    ctx.closePath();
  });
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.moveTo(0, -44);
  ctx.lineTo(6, -28);
  ctx.lineTo(0, -22);
  ctx.lineTo(-6, -28);
  ctx.closePath();
  ctx.fill();
  eye(ctx, -5, -28);
  eye(ctx, 5, -28);
  ctx.fillStyle = "rgba(126, 200, 255, .8)";
  ctx.beginPath();
  ctx.moveTo(-16, -30);
  ctx.lineTo(-24, -40);
  ctx.lineTo(-12, -34);
  ctx.fill();
}

function drawWraith(ctx, now) {
  const glow = ctx.createRadialGradient(0, -28, 4, 0, -28, 28);
  glow.addColorStop(0, "rgba(255,244,196,.95)");
  glow.addColorStop(1, "rgba(155,89,208,.15)");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.ellipse(0, -28, 26, 30, 0, 0, Math.PI * 2);
  ctx.fill();
  paint(ctx, "rgba(196, 170, 255, .92)", () => {
    ctx.beginPath();
    ctx.moveTo(-16, -10);
    ctx.quadraticCurveTo(-18, -48, 0, -54);
    ctx.quadraticCurveTo(18, -48, 16, -10);
    ctx.quadraticCurveTo(10, -4 + Math.sin(now / 200) * 2, 4, -12);
    ctx.quadraticCurveTo(0, -2, -4, -12);
    ctx.quadraticCurveTo(-10, -4, -16, -10);
    ctx.closePath();
  });
  ctx.fillStyle = "#f2d56b";
  ctx.beginPath();
  ctx.moveTo(-8, -52);
  ctx.lineTo(-4, -62);
  ctx.lineTo(0, -52);
  ctx.lineTo(4, -62);
  ctx.lineTo(8, -52);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = "#1d2733";
  ctx.lineWidth = 2;
  ctx.stroke();
  eye(ctx, -6, -32);
  eye(ctx, 6, -32);
  ctx.fillStyle = "#fff8ea";
  ctx.beginPath();
  ctx.arc(0, -18, 3, 0, Math.PI * 2);
  ctx.fill();
}

function bar(ctx, x, y, w, pct, color) {
  const p = Math.max(0, Math.min(1, pct));
  roundRect(ctx, x, y, w, 8, 4);
  ctx.fillStyle = "#1d2733";
  ctx.fill();
  if (p > 0) {
    roundRect(ctx, x, y, Math.max(8, w * p), 8, 4);
    ctx.fillStyle = color;
    ctx.fill();
  }
}

function nameplate(ctx, x, y, name, level) {
  ctx.save();
  ctx.font = `700 12px ${FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const w = Math.min(148, ctx.measureText(name).width + 16);
  roundRect(ctx, x - w / 2, y, w, 28, 8);
  ctx.fillStyle = "rgba(20,28,38,.82)";
  ctx.fill();
  ctx.fillStyle = "#fff8ea";
  ctx.fillText(name, x, y + 10);
  ctx.font = `700 10px ${FONT}`;
  ctx.fillStyle = "#ffd98a";
  ctx.fillText(`Lv ${level}`, x, y + 21);
  ctx.restore();
}

function bubble(ctx, x, y, text) {
  const shown = text.length > 26 ? `${text.slice(0, 24)}…` : text;
  ctx.save();
  ctx.font = `700 11px ${FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const w = Math.min(160, ctx.measureText(shown).width + 16);
  roundRect(ctx, x - w / 2, y, w, 22, 8);
  ctx.fillStyle = "#fff8ea";
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = "#1d2733";
  ctx.stroke();
  ctx.fillStyle = "#1d2733";
  ctx.fillText(shown, x, y + 11);
  ctx.restore();
}

function drawBackdrop(ctx, zone, now) {
  const sky = ctx.createLinearGradient(0, 0, 0, VH);
  sky.addColorStop(0, zone?.sky?.[0] || "#8fd0ff");
  sky.addColorStop(1, zone?.sky?.[1] || "#d7f6c8");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, VW, VH);
  const id = zone?.id;
  if (id === "spire") {
    for (let i = 0; i < 18; i += 1) {
      const x = (i * 47 + now / 80) % 420;
      const y = 16 + (i * 29) % 90;
      ctx.fillStyle = "rgba(255,248,234,.8)";
      ctx.fillRect(x, y, i % 3 === 0 ? 2.4 : 1.4, i % 3 === 0 ? 2.4 : 1.4);
    }
    ctx.fillStyle = "#f4e2a8";
    ctx.beginPath();
    ctx.arc(330, 46, 16, 0, Math.PI * 2);
    ctx.fill();
  } else if (id === "hollow") {
    ctx.fillStyle = "rgba(255,122,60,.18)";
    ctx.fillRect(0, 150, VW, 20);
    for (let i = 0; i < 6; i += 1) {
      ctx.fillStyle = "#2a2030";
      ctx.beginPath();
      ctx.moveTo(20 + i * 64, 0);
      ctx.lineTo(36 + i * 64, 0);
      ctx.lineTo(28 + i * 64, 28 + (i % 2) * 10);
      ctx.fill();
    }
  } else if (id === "glass") {
    ctx.fillStyle = "rgba(255,255,255,.45)";
    for (let i = 0; i < 16; i += 1) {
      const x = (i * 31 + now / 40) % 420;
      const y = (i * 53 + now / 30) % 160;
      ctx.fillRect(x, y, 2, 2);
    }
  } else {
    ctx.fillStyle = "rgba(255,255,255,.72)";
    for (let i = 0; i < 3; i += 1) {
      const x = ((i * 150 + now / 50) % 480) - 40;
      ctx.beginPath();
      ctx.ellipse(x, 36 + i * 8, 26, 10, 0, 0, Math.PI * 2);
      ctx.ellipse(x + 22, 38 + i * 8, 18, 8, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.fillStyle = zone?.hill || "#67b86d";
  ctx.beginPath();
  ctx.moveTo(0, 150);
  ctx.quadraticCurveTo(80, 118, 170, 146);
  ctx.quadraticCurveTo(260, 172, 400, 132);
  ctx.lineTo(400, 180);
  ctx.lineTo(0, 180);
  ctx.fill();

  if (id === "orchard") {
    for (const treeX of [46, 300]) {
      ctx.fillStyle = "#6b442c";
      ctx.fillRect(treeX, 96, 8, 48);
      ctx.fillStyle = "#3d9a45";
      ctx.beginPath();
      ctx.arc(treeX + 4, 90, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#e25b4c";
      ctx.beginPath();
      ctx.arc(treeX - 4, 84, 3, 0, Math.PI * 2);
      ctx.arc(treeX + 10, 96, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  if (id === "spire") {
    ctx.fillStyle = "#241a4a";
    ctx.fillRect(300, 70, 28, 70);
    ctx.beginPath();
    ctx.moveTo(292, 74);
    ctx.lineTo(314, 40);
    ctx.lineTo(336, 74);
    ctx.fill();
  }
}

function drawPlatform(ctx, y, color, accent, width = 400) {
  roundRect(ctx, 8, y, width - 16, 36, 12);
  ctx.fillStyle = color || "#3d9a45";
  ctx.fill();
  ctx.fillStyle = accent || "#8ed67a";
  roundRect(ctx, 8, y, width - 16, 10, 8);
  ctx.fill();
}

function drawFloaters(ctx, floaters, now) {
  ctx.textAlign = "center";
  ctx.lineJoin = "round";
  for (let i = floaters.length - 1; i >= 0; i -= 1) {
    const floater = floaters[i];
    const age = now - floater.born;
    if (age > 900) {
      floaters.splice(i, 1);
      continue;
    }
    ctx.globalAlpha = Math.max(0, 1 - age / 900);
    ctx.font = `${floater.crit ? 800 : 700} ${floater.crit ? 18 : 15}px ${FONT}`;
    ctx.lineWidth = 4;
    ctx.strokeStyle = "#1d2733";
    const py = floater.y - age * 0.045;
    ctx.strokeText(floater.text, floater.x, py);
    ctx.fillStyle = floater.color;
    ctx.fillText(floater.text, floater.x, py);
    ctx.globalAlpha = 1;
  }
}

function draw(ctx, snap, now) {
  const zone = snap.zone;
  drawBackdrop(ctx, zone, now);
  drawPlatform(ctx, 132, zone?.hill || "#5eaa68", zone?.accent || "#d8ef9a", 400);
  const others = snap.others || [];
  others.slice(0, 4).forEach((hero, index) => {
    const x = 70 + index * 86;
    drawHero(ctx, x, 132, { ...hero, scale: 0.72 }, now);
    if (hero.bubble) bubble(ctx, x, 4, hero.bubble);
    nameplate(ctx, x, 28, hero.name, hero.level);
  });

  drawPlatform(ctx, 196, zone?.ground || "#3d9a45", zone?.accent || "#b6e38a");
  if (!zone || zone.id === "clover") {
    for (let i = 0; i < 6; i += 1) {
      const x = 36 + i * 60;
      ctx.fillStyle = i % 2 ? "#ff8fab" : "#ffe08a";
      ctx.beginPath();
      ctx.arc(x, 194 + Math.sin(now / 400 + i), 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  if (snap.self) {
    drawHero(ctx, 118, 196, { ...snap.self, scale: 1.05 }, now);
    nameplate(ctx, 118, 92, snap.self.name, snap.self.level);
    bar(ctx, 92, 186, 52, snap.self.maxHp ? snap.self.hp / snap.self.maxHp : 0, "#ff5d6c");
  }

  if (snap.monster) {
    const shake = now - (snap.shakeAt || 0) < 140;
    const age = now - (snap.popAt || 0);
    const pop = !snap.reduce && age >= 0 && age < 260 ? 0.55 + 0.45 * (age / 260) : 1;
    ctx.save();
    ctx.translate(300, 196);
    ctx.scale(pop, pop);
    ctx.translate(-300, -196);
    drawMonster(ctx, 300, 196, snap.monster, now, shake);
    ctx.restore();
    ctx.font = `700 12px ${FONT}`;
    ctx.textAlign = "center";
    ctx.fillStyle = "#1d2733";
    ctx.fillText(snap.monster.name, 300, 108);
    bar(ctx, 266, 116, 68, snap.monster.maxHp ? snap.monster.hp / snap.monster.maxHp : 0, "#ffcf70");
  } else if (snap.self) {
    ctx.font = `700 13px ${FONT}`;
    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(29,39,51,.75)";
    ctx.fillText("rustle rustle…", 292, 170);
  }

  drawFloaters(ctx, snap.floaters || [], now);

  if (snap.levelFx && now < snap.levelFx.until) {
    const life = (snap.levelFx.until - now) / 1500;
    if (!snap.reduce) {
      ctx.fillStyle = `rgba(255, 236, 180, ${Math.min(0.55, life)})`;
      ctx.fillRect(0, 0, VW, VH);
      for (let i = 0; i < 10; i += 1) {
        const a = now / 300 + i;
        ctx.fillStyle = i % 2 ? "#fff" : "#f0b429";
        ctx.fillRect(200 + Math.cos(a) * (40 + i * 6), 90 + Math.sin(a) * 24, 4, 4);
      }
    }
    ctx.textAlign = "center";
    ctx.font = `800 28px ${FONT}`;
    ctx.lineWidth = 6;
    ctx.strokeStyle = "#1d2733";
    ctx.strokeText("LEVEL UP", 200, 78);
    ctx.fillStyle = "#fff8ea";
    ctx.fillText("LEVEL UP", 200, 78);
    ctx.font = `800 16px ${FONT}`;
    ctx.strokeText(`Level ${snap.levelFx.level}`, 200, 102);
    ctx.fillStyle = "#ffd98a";
    ctx.fillText(`Level ${snap.levelFx.level}`, 200, 102);
  }
}

export function createStage(canvas, getSnapshot) {
  const ctx = canvas.getContext("2d");
  let running = true;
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
    ctx.setTransform(canvas.width / VW, 0, 0, canvas.height / VH, 0, 0);
    draw(ctx, getSnapshot() || {}, now);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  return () => {
    running = false;
  };
}
