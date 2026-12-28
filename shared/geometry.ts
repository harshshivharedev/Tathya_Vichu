import { GAME_CONFIG } from './constants.js';
import type { Rect, Vec2 } from './types.js';

export interface Segment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/**
 * Convert an array of rectangles into line segments for fast 2D raycasting.
 */
export function rectsToSegments(rects: Rect[]): Segment[] {
  const segments: Segment[] = [];
  for (const r of rects) {
    const x2 = r.x + r.w;
    const y2 = r.y + r.h;
    segments.push({ x1: r.x, y1: r.y, x2, y2: r.y }); // top
    segments.push({ x1: x2, y1: r.y, x2, y2 }); // right
    segments.push({ x1: x2, y1: y2, x2: r.x, y2 }); // bottom
    segments.push({ x1: r.x, y1: y2, x2: r.x, y2: r.y }); // left
  }
  return segments;
}

/**
 * Push a circle out of a single axis-aligned rectangle if overlapping.
 */
export function resolveCircleRect(pos: Vec2, radius: number, rect: Rect): void {
  const closestX = Math.max(rect.x, Math.min(pos.x, rect.x + rect.w));
  const closestY = Math.max(rect.y, Math.min(pos.y, rect.y + rect.h));

  const dx = pos.x - closestX;
  const dy = pos.y - closestY;
  const distSq = dx * dx + dy * dy;

  if (distSq >= radius * radius) return;

  if (distSq > 0.0001) {
    const dist = Math.sqrt(distSq);
    const overlap = radius - dist;
    pos.x += (dx / dist) * overlap;
    pos.y += (dy / dist) * overlap;
    return;
  }

  // Center is inside rect — push out along shallowest axis
  const left = pos.x - rect.x;
  const right = rect.x + rect.w - pos.x;
  const top = pos.y - rect.y;
  const bottom = rect.y + rect.h - pos.y;
  const minPen = Math.min(left, right, top, bottom);

  if (minPen === left) pos.x = rect.x - radius;
  else if (minPen === right) pos.x = rect.x + rect.w + radius;
  else if (minPen === top) pos.y = rect.y - radius;
  else pos.y = rect.y + rect.h + radius;
}

/**
 * Resolve circle collision against all colliders and map bounds (2 passes for corners).
 */
export function resolvePlayerCollisions(
  x: number,
  y: number,
  radius: number,
  colliders: Rect[]
): Vec2 {
  const pos: Vec2 = { x, y };

  for (let pass = 0; pass < 2; pass++) {
    for (const rect of colliders) {
      resolveCircleRect(pos, radius, rect);
    }
    pos.x = Math.max(radius, Math.min(GAME_CONFIG.MAP_WIDTH - radius, pos.x));
    pos.y = Math.max(radius, Math.min(GAME_CONFIG.MAP_HEIGHT - radius, pos.y));
  }

  return pos;
}

/**
 * Ray-vs-segment intersection distance (returns null if no hit within maxDist).
 */
export function raySegmentDist(
  ox: number,
  oy: number,
  dirX: number,
  dirY: number,
  maxDist: number,
  seg: Segment
): number | null {
  const sx = seg.x2 - seg.x1;
  const sy = seg.y2 - seg.y1;

  const denom = dirX * sy - dirY * sx;
  if (Math.abs(denom) < 1e-8) return null;

  const qpx = seg.x1 - ox;
  const qpy = seg.y1 - oy;

  const t = (qpx * sy - qpy * sx) / denom;
  if (t < 0 || t > maxDist) return null;

  const u = (qpx * dirY - qpy * dirX) / denom;
  if (u < 0 || u > 1) return null;

  return t;
}

/**
 * Cast a single ray against all wall segments and return the closest hit point.
 */
export function castRay(
  origin: Vec2,
  angle: number,
  maxDist: number,
  segments: Segment[]
): Vec2 {
  const dirX = Math.cos(angle);
  const dirY = Math.sin(angle);
  let closest = maxDist;

  for (const seg of segments) {
    const d = raySegmentDist(origin.x, origin.y, dirX, dirY, closest, seg);
    if (d !== null && d < closest) {
      closest = d;
    }
  }

  return {
    x: origin.x + dirX * closest,
    y: origin.y + dirY * closest,
  };
}

/**
 * Build a 2D visibility polygon (fan of rays clipped by wall segments).
 */
export function buildLightPolygon(
  origin: Vec2,
  startAngle: number,
  endAngle: number,
  maxDist: number,
  segments: Segment[],
  rayCount: number
): Vec2[] {
  const points: Vec2[] = [];
  const step = (endAngle - startAngle) / rayCount;

  for (let i = 0; i <= rayCount; i++) {
    points.push(castRay(origin, startAngle + step * i, maxDist, segments));
  }

  return points;
}

/**
 * Check unobstructed line-of-sight between two points (used by server torch stun).
 */
export function hasLineOfSight(a: Vec2, b: Vec2, segments: Segment[]): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-4) return true;

  const dirX = dx / dist;
  const dirY = dy / dist;

  for (const seg of segments) {
    const hit = raySegmentDist(a.x, a.y, dirX, dirY, dist - 1, seg);
    if (hit !== null) return false;
  }
  return true;
}
