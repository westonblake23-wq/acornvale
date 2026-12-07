/** Shared platform physics for the server and the phone client. */

export function stepBody(body, map, dtMs, input = {}) {
  const dt = Math.min(0.05, Math.max(0, dtMs) / 1000);
  if (!dt) return body;
  body.w = body.w || 26;
  body.h = body.h || 40;
  const flying = !!input.flying;

  if (input.left && !input.right) {
    body.vx = -188;
    body.facing = -1;
  } else if (input.right && !input.left) {
    body.vx = 188;
    body.facing = 1;
  } else if (!flying) {
    body.vx = 0;
  }

  const prevBottom = body.y + body.h;
  const ladder = ladderUnder(map, body);
  const climbing = ladder && (input.up || input.down) && !input.jump;
  if (climbing) {
    body.onLadder = true;
    if (input.up && !input.down) body.vy = -150;
    else if (input.down && !input.up) body.vy = 140;
    else body.vy = 0;
    body.vx *= 0.35;
  } else if (!flying) {
    body.onLadder = false;
    body.vy = Math.min(760, body.vy + 1650 * dt);
  }

  if (input.jump && (body.onGround || body.onLadder)) {
    body.vy = input.down ? 80 : -600;
    body.onGround = false;
    body.onLadder = false;
    if (input.down) body.dropUntil = 160;
  }
  if (body.dropUntil > 0) body.dropUntil -= dtMs;

  body.x += body.vx * dt;
  body.y += body.vy * dt;
  if (body.x < 0) body.x = 0;
  if (body.x + body.w > map.w) body.x = map.w - body.w;

  body.onGround = false;
  if (!flying && body.vy >= 0 && !(body.dropUntil > 0)) {
    const bottom = body.y + body.h;
    for (const platform of map.platforms) {
      const overlap = body.x + body.w - 6 > platform.x && body.x + 6 < platform.x + platform.w;
      if (!overlap) continue;
      if (prevBottom <= platform.y + 10 && bottom >= platform.y && bottom <= platform.y + 24) {
        body.y = platform.y - body.h;
        body.vy = 0;
        body.onGround = true;
        body.onLadder = false;
        break;
      }
    }
  }

  if (climbing && input.up && !body.onGround) {
    const bottom = body.y + body.h;
    for (const platform of map.platforms) {
      const overlap = body.x + body.w - 8 > platform.x && body.x + 8 < platform.x + platform.w;
      if (!overlap) continue;
      if (prevBottom > platform.y + 6 && bottom <= platform.y + 14) {
        body.y = platform.y - body.h;
        body.vy = 0;
        body.onGround = true;
        body.onLadder = false;
        break;
      }
    }
  }

  body.fell = false;
  if (body.y > map.h + 40) {
    body.x = map.spawn.x;
    body.y = map.spawn.y;
    body.vx = 0;
    body.vy = 0;
    body.fell = true;
  }
  return body;
}

export function ladderUnder(map, body) {
  const cx = body.x + body.w / 2;
  return map.ladders.find((ladder) => (
    cx > ladder.x - 6
    && cx < ladder.x + ladder.w + 6
    && body.y + body.h > ladder.y + 6
    && body.y < ladder.y + ladder.h - 4
  ));
}

export function floorAhead(map, body) {
  const dir = body.facing || 1;
  const x = body.x + body.w / 2 + dir * 24;
  const feet = body.y + body.h;
  return map.platforms.some((platform) => (
    x >= platform.x && x <= platform.x + platform.w && platform.y >= feet - 6 && platform.y <= feet + 26
  ));
}

export function nearestLadder(map, body) {
  let best = null;
  let score = 80;
  const cx = body.x + body.w / 2;
  for (const ladder of map.ladders) {
    const dx = Math.abs(ladder.x + ladder.w / 2 - cx);
    if (dx < score && body.y + body.h > ladder.y - 10 && body.y < ladder.y + ladder.h) {
      score = dx;
      best = ladder;
    }
  }
  return best;
}
