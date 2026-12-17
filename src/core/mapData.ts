import {
  BrushZone,
  InhibitorEntity,
  Lane,
  MonsterEntity,
  NexusEntity,
  Team,
  TurretEntity,
  Vec2,
  WallObstacle,
} from './types';
import { clamp, dist } from './math';

export const MAP_SIZE = 140;

export const FOUNTAINS: Record<Team, { pos: Vec2; radius: number }> = {
  blue: { pos: { x: 8, z: 132 }, radius: 9.5 },
  red: { pos: { x: 132, z: 8 }, radius: 9.5 },
};

export const NEXUS_POS: Record<Team, Vec2> = {
  blue: { x: 17, z: 123 },
  red: { x: 123, z: 17 },
};

/**
 * Lane waypoints ordered from Blue Nexus -> Red Nexus.
 * Red minions traverse these in reverse.
 */
export const LANE_WAYPOINTS: Record<Lane, Vec2[]> = {
  top: [
    { x: 17, z: 118 },
    { x: 13, z: 96 },
    { x: 13, z: 66 },
    { x: 13, z: 36 },
    { x: 15, z: 16 },
    { x: 36, z: 13 },
    { x: 66, z: 13 },
    { x: 96, z: 13 },
    { x: 118, z: 17 },
  ],
  mid: [
    { x: 22, z: 118 },
    { x: 36, z: 104 },
    { x: 52, z: 88 },
    { x: 70, z: 70 },
    { x: 88, z: 52 },
    { x: 104, z: 36 },
    { x: 118, z: 22 },
  ],
  bot: [
    { x: 22, z: 123 },
    { x: 44, z: 127 },
    { x: 74, z: 127 },
    { x: 104, z: 127 },
    { x: 124, z: 124 },
    { x: 127, z: 104 },
    { x: 127, z: 74 },
    { x: 127, z: 44 },
    { x: 123, z: 22 },
  ],
};

/** Jungle walls placed carefully off all lane & river corridors so units glide around cleanly */
export const WALL_OBSTACLES: WallObstacle[] = [
  // Blue Top-side jungle rocks
  { id: 'w_bt1', x: 32, z: 68, radius: 5.5, height: 3.6 },
  { id: 'w_bt2', x: 43, z: 76, radius: 4.5, height: 3.4 },
  { id: 'w_bt3', x: 27, z: 47, radius: 5.0, height: 3.8 },
  { id: 'w_bt4', x: 48, z: 30, radius: 5.2, height: 3.5 },
  // Blue Bot-side jungle rocks
  { id: 'w_bb1', x: 64, z: 103, radius: 5.5, height: 3.6 },
  { id: 'w_bb2', x: 78, z: 110, radius: 4.8, height: 3.4 },
  { id: 'w_bb3', x: 52, z: 113, radius: 4.4, height: 3.3 },
  // Red Top-side jungle rocks (mirror across x+z=140)
  { id: 'w_rt1', x: 76, z: 37, radius: 5.5, height: 3.6 },
  { id: 'w_rt2', x: 62, z: 30, radius: 4.8, height: 3.4 },
  { id: 'w_rt3', x: 88, z: 27, radius: 4.4, height: 3.3 },
  // Red Bot-side jungle rocks
  { id: 'w_rb1', x: 108, z: 72, radius: 5.5, height: 3.6 },
  { id: 'w_rb2', x: 97, z: 64, radius: 4.5, height: 3.4 },
  { id: 'w_rb3', x: 113, z: 93, radius: 5.0, height: 3.8 },
  { id: 'w_rb4', x: 92, z: 110, radius: 5.2, height: 3.5 },
  // Baron pit back wall
  { id: 'w_baron1', x: 41, z: 39, radius: 3.5, height: 4.0 },
  { id: 'w_baron2', x: 46, z: 36, radius: 3.2, height: 4.0 },
  // Dragon pit back wall
  { id: 'w_drag1', x: 99, z: 101, radius: 3.5, height: 4.0 },
  { id: 'w_drag2', x: 94, z: 104, radius: 3.2, height: 4.0 },
];

/** Classic LOL stealth bushes */
export const BRUSH_ZONES: BrushZone[] = [
  // Top lane bushes
  { id: 'b_top1', x: 9, z: 30, rx: 2.8, rz: 4.2 },
  { id: 'b_top2', x: 19, z: 11, rx: 4.2, rz: 2.8 },
  { id: 'b_top3', x: 31, z: 9, rx: 4.0, rz: 2.6 },
  // Bot lane bushes
  { id: 'b_bot1', x: 110, z: 131, rx: 4.2, rz: 2.8 },
  { id: 'b_bot2', x: 121, z: 129, rx: 4.2, rz: 2.8 },
  { id: 'b_bot3', x: 131, z: 110, rx: 2.8, rz: 4.2 },
  // Mid lane river bushes
  { id: 'b_mid_n', x: 61, z: 61, rx: 3.6, rz: 2.6 },
  { id: 'b_mid_s', x: 79, z: 79, rx: 3.6, rz: 2.6 },
  // River pixel bushes
  { id: 'b_riv_t', x: 54, z: 53, rx: 2.5, rz: 2.5 },
  { id: 'b_riv_b', x: 86, z: 87, rx: 2.5, rz: 2.5 },
  // Tri-bushes
  { id: 'b_tri_t', x: 25, z: 27, rx: 3.2, rz: 3.2 },
  { id: 'b_tri_b', x: 115, z: 113, rx: 3.2, rz: 3.2 },
  // Jungle buff bushes
  { id: 'b_j_b1', x: 35, z: 77, rx: 3.0, rz: 2.6 },
  { id: 'b_j_b2', x: 70, z: 97, rx: 3.0, rz: 2.6 },
  { id: 'b_j_r1', x: 105, z: 63, rx: 3.0, rz: 2.6 },
  { id: 'b_j_r2', x: 70, z: 43, rx: 3.0, rz: 2.6 },
];

export function getBrushAt(pos: Vec2): BrushZone | null {
  for (const b of BRUSH_ZONES) {
    const dx = (pos.x - b.x) / b.rx;
    const dz = (pos.z - b.z) / b.rz;
    if (dx * dx + dz * dz <= 1) return b;
  }
  return null;
}

export function isInRiver(pos: Vec2): boolean {
  // River runs along x ≈ z between (22,22) and (118,118)
  const diagDist = Math.abs(pos.x - pos.z) / Math.SQRT2;
  const along = (pos.x + pos.z) * 0.5;
  return diagDist < 7.2 && along > 26 && along < 114;
}

export function isInFountain(pos: Vec2, team: Team): boolean {
  const f = FOUNTAINS[team];
  return dist(pos, f.pos) <= f.radius;
}

/** Keep a position inside map bounds and push out of circular wall obstacles */
export function resolveMapCollision(pos: Vec2, entityRadius: number): Vec2 {
  let x = clamp(pos.x, entityRadius + 1.5, MAP_SIZE - entityRadius - 1.5);
  let z = clamp(pos.z, entityRadius + 1.5, MAP_SIZE - entityRadius - 1.5);

  for (let pass = 0; pass < 2; pass++) {
    for (const w of WALL_OBSTACLES) {
      const dx = x - w.x;
      const dz = z - w.z;
      const minDist = w.radius + entityRadius;
      const dSq = dx * dx + dz * dz;
      if (dSq < minDist * minDist) {
        const d = Math.sqrt(dSq) || 0.001;
        const push = minDist - d;
        x += (dx / d) * push;
        z += (dz / d) * push;
      }
    }
  }
  return {
    x: clamp(x, entityRadius + 1.5, MAP_SIZE - entityRadius - 1.5),
    z: clamp(z, entityRadius + 1.5, MAP_SIZE - entityRadius - 1.5),
  };
}

/** Steering vector around nearby walls so units don't slide-stick on rocks */
export function steerAroundWalls(from: Vec2, to: Vec2, radius: number): Vec2 {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const d = Math.hypot(dx, dz);
  if (d < 1e-4) return { x: 0, z: 0 };
  let dirX = dx / d;
  let dirZ = dz / d;

  for (const w of WALL_OBSTACLES) {
    const wx = w.x - from.x;
    const wz = w.z - from.z;
    const wd = Math.hypot(wx, wz);
    const avoidDist = w.radius + radius + 2.6;
    if (wd < avoidDist && wd < d) {
      // Dot with travel direction: only steer if wall is ahead
      const forward = wx * dirX + wz * dirZ;
      if (forward > 0) {
        const cross = dirX * wz - dirZ * wx;
        const side = cross >= 0 ? -1 : 1; // tangent direction
        const perpX = -dirZ * side;
        const perpZ = dirX * side;
        const weight = clamp((avoidDist - wd) / avoidDist, 0, 1) * 1.6;
        dirX += perpX * weight;
        dirZ += perpZ * weight;
      }
    }
  }

  const len = Math.hypot(dirX, dirZ) || 1;
  return { x: dirX / len, z: dirZ / len };
}

export function createInitialTurrets(): TurretEntity[] {
  const make = (
    id: string,
    team: Team,
    lane: Lane | 'base',
    tier: TurretEntity['tier'],
    x: number,
    z: number,
    requiresDestroyed: string[],
  ): TurretEntity => {
    const hpMap = { outer: 3200, inner: 3600, inhibitor: 3800, nexus: 3400 };
    const adMap = { outer: 155, inner: 175, inhibitor: 190, nexus: 185 };
    const goldMap = { outer: 300, inner: 350, inhibitor: 350, nexus: 200 };
    return {
      kind: 'turret',
      id,
      team,
      lane,
      tier,
      pos: { x, z },
      radius: 2.3,
      hp: hpMap[tier],
      maxHp: hpMap[tier],
      ad: adMap[tier],
      armor: 45,
      attackRange: 13.5,
      attackCooldown: 0,
      targetId: null,
      consecutiveHits: 0,
      requiresDestroyed,
      alive: true,
      goldReward: goldMap[tier],
    };
  };

  return [
    // BLUE TURRETS
    make('blue_top_outer', 'blue', 'top', 'outer', 13, 46, []),
    make('blue_top_inner', 'blue', 'top', 'inner', 13, 78, ['blue_top_outer']),
    make('blue_top_inhib', 'blue', 'top', 'inhibitor', 14, 102, ['blue_top_inner']),

    make('blue_mid_outer', 'blue', 'mid', 'outer', 54, 86, []),
    make('blue_mid_inner', 'blue', 'mid', 'inner', 40, 100, ['blue_mid_outer']),
    make('blue_mid_inhib', 'blue', 'mid', 'inhibitor', 30, 110, ['blue_mid_inner']),

    make('blue_bot_outer', 'blue', 'bot', 'outer', 94, 127, []),
    make('blue_bot_inner', 'blue', 'bot', 'inner', 62, 127, ['blue_bot_outer']),
    make('blue_bot_inhib', 'blue', 'bot', 'inhibitor', 38, 126, ['blue_bot_inner']),

    make('blue_nexus_1', 'blue', 'base', 'nexus', 20, 117, []),
    make('blue_nexus_2', 'blue', 'base', 'nexus', 23, 120, []),

    // RED TURRETS (exact symmetry)
    make('red_top_outer', 'red', 'top', 'outer', 46, 13, []),
    make('red_top_inner', 'red', 'top', 'inner', 78, 13, ['red_top_outer']),
    make('red_top_inhib', 'red', 'top', 'inhibitor', 102, 14, ['red_top_inner']),

    make('red_mid_outer', 'red', 'mid', 'outer', 86, 54, []),
    make('red_mid_inner', 'red', 'mid', 'inner', 100, 40, ['red_mid_outer']),
    make('red_mid_inhib', 'red', 'mid', 'inhibitor', 110, 30, ['red_mid_inner']),

    make('red_bot_outer', 'red', 'bot', 'outer', 127, 94, []),
    make('red_bot_inner', 'red', 'bot', 'inner', 127, 62, ['red_bot_outer']),
    make('red_bot_inhib', 'red', 'bot', 'inhibitor', 126, 38, ['red_bot_inner']),

    make('red_nexus_1', 'red', 'base', 'nexus', 120, 23, []),
    make('red_nexus_2', 'red', 'base', 'nexus', 117, 20, []),
  ];
}

export function createInitialInhibitors(): InhibitorEntity[] {
  const make = (
    id: string,
    team: Team,
    lane: Lane,
    x: number,
    z: number,
    reqTurret: string,
  ): InhibitorEntity => ({
    kind: 'inhibitor',
    id,
    team,
    lane,
    pos: { x, z },
    radius: 2.2,
    hp: 3000,
    maxHp: 3000,
    requiresDestroyed: [reqTurret],
    alive: true,
    respawnTimer: 0,
  });

  return [
    make('blue_inhib_top', 'blue', 'top', 15, 109, 'blue_top_inhib'),
    make('blue_inhib_mid', 'blue', 'mid', 26, 114, 'blue_mid_inhib'),
    make('blue_inhib_bot', 'blue', 'bot', 31, 125, 'blue_bot_inhib'),
    make('red_inhib_top', 'red', 'top', 109, 15, 'red_top_inhib'),
    make('red_inhib_mid', 'red', 'mid', 114, 26, 'red_mid_inhib'),
    make('red_inhib_bot', 'red', 'bot', 125, 31, 'red_bot_inhib'),
  ];
}

export function createInitialNexuses(): NexusEntity[] {
  return [
    {
      kind: 'nexus',
      id: 'blue_nexus',
      team: 'blue',
      pos: { ...NEXUS_POS.blue },
      radius: 3.3,
      hp: 4500,
      maxHp: 4500,
      requiresDestroyed: ['blue_nexus_1', 'blue_nexus_2'],
      alive: true,
    },
    {
      kind: 'nexus',
      id: 'red_nexus',
      team: 'red',
      pos: { ...NEXUS_POS.red },
      radius: 3.3,
      hp: 4500,
      maxHp: 4500,
      requiresDestroyed: ['red_nexus_1', 'red_nexus_2'],
      alive: true,
    },
  ];
}

export function createInitialMonsters(): MonsterEntity[] {
  const make = (
    id: string,
    monsterType: MonsterEntity['monsterType'],
    name: string,
    cnName: string,
    x: number,
    z: number,
    hp: number,
    ad: number,
    goldReward: number,
    xpReward: number,
    respawnDuration: number,
    radius: number,
  ): MonsterEntity => ({
    kind: 'monster',
    id,
    monsterType,
    name,
    cnName,
    homePos: { x, z },
    pos: { x, z },
    facing: 0,
    radius,
    hp,
    maxHp: hp,
    ad,
    armor: monsterType === 'baron' ? 60 : monsterType === 'dragon' ? 35 : 18,
    attackRange: monsterType === 'baron' ? 7.5 : monsterType === 'dragon' ? 6.0 : 3.2,
    moveSpeed: monsterType === 'baron' ? 0 : 6.0,
    goldReward,
    xpReward,
    respawnDuration,
    respawnTimer: 0,
    attackCooldown: 0,
    aggroTargetId: null,
    alive: true,
  });

  return [
    // Blue Jungle
    make('m_blue_blue', 'blue_buff', 'Blue Sentinel', '苍蓝雕纹魔像', 37, 81, 1450, 58, 120, 180, 95, 2.0),
    make('m_blue_wolves', 'wolves', 'Murk Wolves', '暗影狼群', 36, 94, 950, 42, 90, 130, 70, 1.6),
    make('m_blue_red', 'red_buff', 'Red Brambleback', '绯红印记树怪', 73, 102, 1450, 62, 120, 180, 95, 2.0),
    make('m_blue_raptors', 'raptors', 'Crimson Raptors', '锋喙鸟群', 62, 92, 900, 40, 85, 125, 70, 1.5),
    // Red Jungle
    make('m_red_blue', 'blue_buff', 'Blue Sentinel', '苍蓝雕纹魔像', 103, 59, 1450, 58, 120, 180, 95, 2.0),
    make('m_red_wolves', 'wolves', 'Murk Wolves', '暗影狼群', 104, 46, 950, 42, 90, 130, 70, 1.6),
    make('m_red_red', 'red_buff', 'Red Brambleback', '绯红印记树怪', 67, 38, 1450, 62, 120, 180, 95, 2.0),
    make('m_red_raptors', 'raptors', 'Crimson Raptors', '锋喙鸟群', 78, 48, 900, 40, 85, 125, 70, 1.5),
    // Epic Objectives
    make('m_dragon', 'dragon', 'Infernal Drake', '炼狱亚龙', 93, 94, 4200, 95, 250, 320, 150, 2.8),
    make('m_baron', 'baron', 'Baron Nashor', '纳什男爵', 47, 46, 8500, 160, 450, 550, 210, 3.4),
  ];
}
