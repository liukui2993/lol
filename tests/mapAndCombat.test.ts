import { describe, expect, it } from 'vitest';
import { calculateMitigatedDamage, grantXp, recomputeChampionStats } from '../src/core/combat';
import { BRUSH_ZONES, resolveMapCollision, WALL_OBSTACLES } from '../src/core/mapData';
import { FogOfWar } from '../src/core/fogOfWar';
import { GameEngine } from '../src/core/gameEngine';

describe('Map Geometry, Fog of War, and Combat Math', () => {
  it('pushes entities cleanly out of jungle walls and keeps them inside map bounds', () => {
    const wall = WALL_OBSTACLES[0];
    const resolved = resolveMapCollision({ x: wall.x + 0.2, z: wall.z }, 1.15);
    const d = Math.hypot(resolved.x - wall.x, resolved.z - wall.z);
    expect(d).toBeGreaterThanOrEqual(wall.radius + 1.14);

    const clamped = resolveMapCollision({ x: -50, z: 999 }, 1.0);
    expect(clamped.x).toBeGreaterThan(0);
    expect(clamped.z).toBeLessThan(140);
  });

  it('enforces brush stealth in Fog of War until observer enters the same brush', () => {
    const fog = new FogOfWar();
    const brush = BRUSH_ZONES[0];
    // Blue champion stands near the brush but NOT inside it
    fog.update([{ pos: { x: brush.x + brush.rx + 2, z: brush.z }, range: 20, team: 'blue', brushId: null }]);
    expect(fog.isVisibleTo({ x: brush.x, z: brush.z }, 'blue')).toBe(false);

    // Blue ward placed inside the brush reveals it
    fog.update([{ pos: { x: brush.x, z: brush.z }, range: 18, team: 'blue', brushId: brush.id }]);
    expect(fog.isVisibleTo({ x: brush.x, z: brush.z }, 'blue')).toBe(true);
  });

  it('computes authentic LOL armor/MR mitigation and true damage bypass', () => {
    expect(calculateMitigatedDamage(100, 'physical', 100, 0)).toBeCloseTo(50, 4);
    expect(calculateMitigatedDamage(100, 'magic', 200, 100)).toBeCloseTo(50, 4);
    expect(calculateMitigatedDamage(100, 'true', 500, 500, 0.5)).toBeCloseTo(100, 4);
  });

  it('applies item stats, Rabadon 30% AP multiplier, and level-up scaling', () => {
    const engine = new GameEngine({
      playerChampionId: 'ahri',
      playerRole: 'mid',
      playerTeam: 'blue',
      summonerSpells: ['flash', 'ignite'],
      botDifficulty: 'normal',
    });
    const ahri = engine.getPlayer();
    ahri.gold = 10000;
    expect(engine.buyItem(ahri, 'ludens_companion')).toBe(true);
    expect(engine.buyItem(ahri, 'rabadons_deathcap')).toBe(true);
    recomputeChampionStats(ahri);
    // (95 + 140) * 1.3 = 305.5 -> 306
    expect(ahri.stats.ap).toBe(Math.round((95 + 140) * 1.3));

    const prevHp = ahri.stats.maxHp;
    expect(grantXp(ahri, 1000)).toBe(true);
    expect(ahri.level).toBeGreaterThan(1);
    expect(ahri.stats.maxHp).toBeGreaterThan(prevHp);
  });
});
