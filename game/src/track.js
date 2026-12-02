// track.js — Ember Ridge Circuit: its centreline, its geometry and its paint.
// One job: turn the control points from config.js into a sampled loop the
// cars can drive on, and draw the road, curbs, start line and boost pads.

import {
  TRACK_CONTROL_POINTS, TRACK_SAMPLES_PER_SEGMENT, ROAD_HALF_WIDTH,
  BOOST_PADS, COLORS, WORLD_WIDTH, WORLD_HEIGHT,
} from './config.js';

/**
 * A closed Catmull-Rom spline through `points`, sampled into a dense loop.
 * Each sample carries its position, tangent angle, distance along the loop
 * and signed curvature (1 / turning radius, + for left turns).
 */
function sampleClosedSpline(points, perSegment) {
  const raw = [];
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const p0 = points[(i - 1 + n) % n];
    const p1 = points[i];
    const p2 = points[(i + 1) % n];
    const p3 = points[(i + 2) % n];
    for (let s = 0; s < perSegment; s++) {
      const t = s / perSegment;
      const t2 = t * t;
      const t3 = t2 * t;
      raw.push({
        x: 0.5 * ((2 * p1.x) + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
        y: 0.5 * ((2 * p1.y) + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
      });
    }
  }
  // Distance along the loop, tangent angle and curvature per sample.
  let dist = 0;
  for (let i = 0; i < raw.length; i++) {
    const prev = raw[(i - 1 + raw.length) % raw.length];
    const next = raw[(i + 1) % raw.length];
    const seg = Math.hypot(raw[i].x - prev.x, raw[i].y - prev.y);
    raw[i].dist = dist;
    dist += seg;
    raw[i].angle = Math.atan2(next.y - prev.y, next.x - prev.x);
  }
  const length = dist;
  const ahead = Math.max(4, Math.floor(raw.length / 90));
  for (let i = 0; i < raw.length; i++) {
    const a0 = raw[(i - ahead + raw.length) % raw.length].angle;
    const a1 = raw[(i + ahead) % raw.length].angle;
    let dAngle = a1 - a0;
    while (dAngle > Math.PI) dAngle -= 2 * Math.PI;
    while (dAngle < -Math.PI) dAngle += 2 * Math.PI;
    const arc = raw[(i + ahead) % raw.length].dist - raw[(i - ahead + raw.length) % raw.length].dist;
    const arcLen = arc < 0 ? arc + length : arc;
    raw[i].curvature = arcLen > 0 ? dAngle / arcLen : 0;
  }
  return { samples: raw, length };
}

const baked = sampleClosedSpline(TRACK_CONTROL_POINTS, TRACK_SAMPLES_PER_SEGMENT);

export const TRACK = {
  samples: baked.samples,
  length: baked.length,
  count: baked.samples.length,
  roadHalfWidth: ROAD_HALF_WIDTH,
};

/** Wrap a distance into [0, length). */
export function wrapDistance(d) {
  const l = TRACK.length;
  return ((d % l) + l) % l;
}

/** Sample at a distance along the loop (interpolated between neighbours). */
export function sampleAt(distance) {
  const d = wrapDistance(distance);
  const s = TRACK.samples;
  // Binary search on the monotone dist field.
  let lo = 0;
  let hi = s.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (s[mid].dist <= d) lo = mid; else hi = mid - 1;
  }
  const a = s[lo];
  const b = s[(lo + 1) % s.length];
  const span = (b.dist - a.dist + TRACK.length) % TRACK.length || 1;
  const t = Math.min(1, Math.max(0, (d - a.dist + TRACK.length) % TRACK.length / span));
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    angle: a.angle + shortestAngleDelta(a.angle, b.angle) * t,
    curvature: a.curvature + (b.curvature - a.curvature) * t,
    dist: d,
    index: lo,
  };
}

export function shortestAngleDelta(from, to) {
  let d = to - from;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d;
}

/**
 * Closest centreline sample to (x, y). `hint` is the index found last time;
 * the search walks a window around it and falls back to a full scan when the
 * best sample sits on the window's edge (teleports, race start, first call).
 * Returns { index, dist, lateral, along } where lateral is signed: positive
 * is to the left of the direction of travel, along is the sample's distance.
 */
export function nearestOnTrack(x, y, hint = 0) {
  const s = TRACK.samples;
  const n = s.length;
  const window = 48;
  let best = -1;
  let bestD2 = Infinity;
  const scan = (from, to) => {
    for (let k = from; k <= to; k++) {
      const i = ((k % n) + n) % n;
      const dx = s[i].x - x;
      const dy = s[i].y - y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD2) { bestD2 = d2; best = i; }
    }
  };
  scan(hint - window, hint + window);
  // If the best sample is at the window edge, the car may have jumped; scan all.
  const atEdge = best === (((hint - window) % n + n) % n) || best === (((hint + window) % n + n) % n);
  if (atEdge) { best = -1; bestD2 = Infinity; scan(0, n - 1); }
  const p = s[best];
  const dx = x - p.x;
  const dy = y - p.y;
  const nx = -Math.sin(p.angle);
  const ny = Math.cos(p.angle);
  return {
    index: best,
    dist: Math.sqrt(bestD2),
    lateral: dx * nx + dy * ny,
    along: p.dist,
  };
}

/** True while `distance` sits on a boost pad; returns the pad or null. */
export function boostPadAt(distance) {
  const d = wrapDistance(distance);
  for (const pad of BOOST_PADS) {
    const rel = (d - pad.dist + TRACK.length) % TRACK.length;
    if (rel < pad.length) return pad;
  }
  return null;
}

/** Curvature a given distance ahead of `distance` (used by the AI to brake). */
export function curvatureAhead(distance, lookAhead) {
  return sampleAt(distance + lookAhead).curvature;
}

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------

// Deterministic decoration: trees and tyre stacks placed once, kept off the
// road by checking their distance to the centreline.
function mulberry32(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const decoration = (() => {
  const rand = mulberry32(20261202);
  const trees = [];
  const stacks = [];
  for (let i = 0; i < 260; i++) {
    const x = rand() * WORLD_WIDTH;
    const y = rand() * WORLD_HEIGHT;
    const near = nearestOnTrack(x, y, 0);
    if (near.dist < ROAD_HALF_WIDTH + 90) continue;
    if (rand() < 0.78) trees.push({ x, y, r: 13 + rand() * 16, shade: rand() });
    else stacks.push({ x, y, r: 10 + rand() * 6 });
  }
  return { trees, stacks };
})();

function edgePoint(sample, side) {
  const nx = -Math.sin(sample.angle) * side;
  const ny = Math.cos(sample.angle) * side;
  return { x: sample.x + nx, y: sample.y + ny };
}

function traceEdges(ctx, side, closePath) {
  const s = TRACK.samples;
  ctx.beginPath();
  for (let i = 0; i <= s.length; i++) {
    const p = edgePoint(s[i % s.length], side);
    if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
  }
  if (closePath) ctx.closePath();
}

/** Draw the whole track: grass, road, curbs, centre line, start line, pads. */
export function drawTrack(ctx, view) {
  const s = TRACK.samples;
  // Grass: two-tone checker mow stripes, cheap and readable from above.
  const stripe = 220;
  for (let gy = 0; gy < WORLD_HEIGHT; gy += stripe) {
    for (let gx = 0; gx < WORLD_WIDTH; gx += stripe) {
      ctx.fillStyle = ((gx / stripe + gy / stripe) % 2 === 0) ? COLORS.grassLight : COLORS.grassDark;
      ctx.fillRect(gx, gy, stripe, stripe);
    }
  }
  // Sand run-off outside the hairpin (bottom-left corner of the loop).
  ctx.fillStyle = COLORS.sand;
  ctx.beginPath();
  ctx.ellipse(640, 1010, 150, 110, -0.5, 0, Math.PI * 2);
  ctx.fill();

  // Road body: polygon from the left edge out and the right edge back.
  ctx.beginPath();
  for (let i = 0; i <= s.length; i++) {
    const p = edgePoint(s[i % s.length], ROAD_HALF_WIDTH);
    if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
  }
  for (let i = s.length; i >= 0; i--) {
    const p = edgePoint(s[i % s.length], -ROAD_HALF_WIDTH);
    ctx.lineTo(p.x, p.y);
  }
  ctx.closePath();
  ctx.fillStyle = COLORS.asphalt;
  ctx.fill();

  // White edge lines.
  ctx.lineJoin = 'round';
  traceEdges(ctx, ROAD_HALF_WIDTH - 3, true);
  ctx.strokeStyle = COLORS.lineWhite;
  ctx.lineWidth = 4;
  ctx.stroke();
  traceEdges(ctx, -ROAD_HALF_WIDTH + 3, true);
  ctx.stroke();

  // Red/white curbs on the sharp corners only: a dashed edge stroke where
  // the curvature is high, red dashes alternating with the white edge.
  ctx.lineWidth = 9;
  ctx.setLineDash([26, 26]);
  for (const side of [1, -1]) {
    ctx.beginPath();
    let penDown = false;
    for (let i = 0; i <= s.length; i++) {
      const smp = s[i % s.length];
      const hot = Math.abs(smp.curvature) > 0.0016;
      const p = edgePoint(smp, side * (ROAD_HALF_WIDTH - 1));
      if (hot && !penDown) { ctx.moveTo(p.x, p.y); penDown = true; }
      else if (hot) ctx.lineTo(p.x, p.y);
      else if (penDown) { ctx.moveTo(p.x, p.y); penDown = false; }
    }
    ctx.strokeStyle = COLORS.curbRed;
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Centre dashed line.
  ctx.beginPath();
  for (let i = 0; i <= s.length; i++) {
    const p = s[i % s.length];
    if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
  }
  ctx.closePath();
  ctx.setLineDash([30, 34]);
  ctx.strokeStyle = 'rgba(232, 230, 218, 0.55)';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.setLineDash([]);

  drawBoostPads(ctx);
  drawStartLine(ctx);

  // Decoration, drawn after the road so trees sit on the grass.
  for (const t of decoration.trees) {
    ctx.fillStyle = t.shade < 0.5 ? COLORS.treeDark : COLORS.treeLight;
    ctx.beginPath();
    ctx.arc(t.x, t.y, t.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.beginPath();
    ctx.arc(t.x - t.r * 0.25, t.y - t.r * 0.25, t.r * 0.55, 0, Math.PI * 2);
    ctx.fill();
  }
  for (const st of decoration.stacks) {
    ctx.fillStyle = '#22242a';
    ctx.beginPath();
    ctx.arc(st.x, st.y, st.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#3a3d46';
    ctx.beginPath();
    ctx.arc(st.x, st.y, st.r * 0.55, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** The chequered start/finish line across the road at distance 0. */
export function drawStartLine(ctx) {
  const c = sampleAt(0);
  const cols = 8;
  const rows = 2;
  const cellW = (ROAD_HALF_WIDTH * 2) / cols;
  const cellH = 16;
  ctx.save();
  ctx.translate(c.x, c.y);
  ctx.rotate(c.angle);
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      ctx.fillStyle = (r + col) % 2 === 0 ? '#111111' : '#f5f2e8';
      ctx.fillRect(-ROAD_HALF_WIDTH + col * cellW, -cellH + r * cellH, cellW, cellH);
    }
  }
  ctx.restore();
}

/** Cyan chevron boost pads on the straights. */
function drawBoostPads(ctx) {
  for (const pad of BOOST_PADS) {
    const mid = sampleAt(pad.dist + pad.length / 2);
    ctx.save();
    ctx.translate(mid.x, mid.y);
    ctx.rotate(mid.angle);
    ctx.fillStyle = COLORS.boostCyanDark;
    ctx.fillRect(-pad.length / 2, -ROAD_HALF_WIDTH + 6, pad.length, ROAD_HALF_WIDTH * 2 - 12);
    ctx.fillStyle = COLORS.boostCyan;
    for (let k = -1; k <= 1; k++) {
      const cx = k * 48;
      ctx.beginPath();
      ctx.moveTo(cx - 16, -30);
      ctx.lineTo(cx + 12, 0);
      ctx.lineTo(cx - 16, 30);
      ctx.lineTo(cx - 2, 30);
      ctx.lineTo(cx + 26, 0);
      ctx.lineTo(cx - 2, -30);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }
}

/** Minimap: track outline plus one dot per car, drawn in screen space. */
export function drawMinimap(ctx, x, y, w, h, cars) {
  const s = TRACK.samples;
  const scale = Math.min(w / WORLD_WIDTH, h / WORLD_HEIGHT);
  const ox = x + (w - WORLD_WIDTH * scale) / 2;
  const oy = y + (h - WORLD_HEIGHT * scale) / 2;
  ctx.save();
  ctx.fillStyle = 'rgba(10, 14, 18, 0.55)';
  ctx.beginPath();
  ctx.roundRect(x - 6, y - 6, w + 12, h + 12, 10);
  ctx.fill();
  ctx.beginPath();
  for (let i = 0; i <= s.length; i += 2) {
    const p = s[i % s.length];
    const px = ox + p.x * scale;
    const py = oy + p.y * scale;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.strokeStyle = '#d8d5c8';
  ctx.lineWidth = 3;
  ctx.stroke();
  for (const car of cars) {
    ctx.fillStyle = car.color;
    ctx.beginPath();
    ctx.arc(ox + car.x * scale, oy + car.y * scale, car.isPlayer ? 5 : 3.5, 0, Math.PI * 2);
    ctx.fill();
    if (car.isPlayer) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }
  ctx.restore();
}
