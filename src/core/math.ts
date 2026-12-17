import { Vec2 } from './types';

export function distSq(a: Vec2, b: Vec2): number {
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  return dx * dx + dz * dz;
}

export function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

export function normalize(v: Vec2): Vec2 {
  const len = Math.hypot(v.x, v.z);
  if (len < 1e-6) return { x: 1, z: 0 };
  return { x: v.x / len, z: v.z / len };
}

export function dirBetween(from: Vec2, to: Vec2): Vec2 {
  return normalize({ x: to.x - from.x, z: to.z - from.z });
}

export function add(a: Vec2, b: Vec2): Vec2 {
  return { x: a.x + b.x, z: a.z + b.z };
}

export function scale(v: Vec2, s: number): Vec2 {
  return { x: v.x * s, z: v.z * s };
}

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp(t, 0, 1);
}

export function lerpVec2(a: Vec2, b: Vec2, t: number): Vec2 {
  const ct = clamp(t, 0, 1);
  return { x: a.x + (b.x - a.x) * ct, z: a.z + (b.z - a.z) * ct };
}

export function angleBetween(from: Vec2, to: Vec2): number {
  return Math.atan2(to.x - from.x, to.z - from.z);
}

export function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  return a + diff * clamp(t, 0, 1);
}

/** Distance from point P to line segment AB */
export function pointToSegmentDist(p: Vec2, a: Vec2, b: Vec2): number {
  const vx = b.x - a.x;
  const vz = b.z - a.z;
  const wx = p.x - a.x;
  const wz = p.z - a.z;
  const lenSq = vx * vx + vz * vz;
  if (lenSq < 1e-6) return Math.hypot(wx, wz);
  const t = clamp((wx * vx + wz * vz) / lenSq, 0, 1);
  const projX = a.x + t * vx;
  const projZ = a.z + t * vz;
  return Math.hypot(p.x - projX, p.z - projZ);
}

export function isInCone(
  origin: Vec2,
  dir: Vec2,
  target: Vec2,
  range: number,
  halfAngleRad: number,
): boolean {
  const dx = target.x - origin.x;
  const dz = target.z - origin.z;
  const d = Math.hypot(dx, dz);
  if (d > range || d < 1e-5) return d <= range;
  const dot = (dx * dir.x + dz * dir.z) / d;
  return dot >= Math.cos(halfAngleRad);
}
