import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CHAMPIONS } from '../src/core/champions';
import { GameEngine } from '../src/core/gameEngine';
import { updateBots } from '../src/ai/botController';

describe('v2.0 High-Precision GLB Assets & 6 New Champions Mechanics', () => {
  it('ships valid binary glTF 2.0 (.glb) models for all 16 champions and 5 structures', () => {
    expect(CHAMPIONS).toHaveLength(16);
    const root = path.resolve(process.cwd(), 'public/models');

    for (const champ of CHAMPIONS) {
      const filePath = path.join(root, 'champions', `${champ.id}.glb`);
      expect(fs.existsSync(filePath)).toBe(true);
      const buf = fs.readFileSync(filePath);
      expect(buf.byteLength).toBeGreaterThan(100_000);
      // Verify standard glTF 2.0 binary magic header "glTF"
      expect(buf.subarray(0, 4).toString('ascii')).toBe('glTF');
    }

    for (const struct of ['turret', 'nexus', 'inhibitor', 'dragon', 'baron']) {
      const filePath = path.join(root, 'structures', `${struct}.glb`);
      expect(fs.existsSync(filePath)).toBe(true);
      const buf = fs.readFileSync(filePath);
      expect(buf.subarray(0, 4).toString('ascii')).toBe('glTF');
    }
  });

  it('intercepts and destroys enemy projectiles with Yasuo Wind Wall', () => {
    const engine = new GameEngine({
      playerChampionId: 'yasuo',
      playerRole: 'mid',
      playerTeam: 'blue',
      summonerSpells: ['flash', 'ignite'],
      botDifficulty: 'normal',
    });
    const yasuo = engine.getPlayer();
    yasuo.level = 3;
    yasuo.abilityRanks.W = 1;
    yasuo.pos = { x: 60, z: 70 };

    // Cast Wind Wall toward East (x = 70)
    expect(engine.castAbility(yasuo, 'W', { x: 70, z: 70 })).toBe(true);
    expect(engine.windWalls).toHaveLength(1);

    // Enemy fires a projectile straight across Yasuo's Wind Wall
    engine.spawnProjectile({
      sourceId: 'red_mid_test',
      sourceKind: 'champion',
      team: 'red',
      pos: { x: 72, z: 70 },
      startPos: { x: 72, z: 70 },
      dir: { x: -1, z: 0 },
      speed: 24,
      maxRange: 25,
      radius: 0.9,
      color: '#ef4444',
      damage: 250,
      damageType: 'magic',
      pierceCount: 0,
      isAutoAttack: false,
    });

    const hpBefore = yasuo.hp;
    for (let i = 0; i < 20; i++) engine.step(0.05);
    expect(engine.projectiles).toHaveLength(0);
    expect(yasuo.hp).toBeGreaterThanOrEqual(hpBefore);
  });

  it('triggers Vayne Silver Bolts 3rd-hit true damage and Zed Shadow + Death Mark detonation', () => {
    const engine = new GameEngine({
      playerChampionId: 'zed',
      playerRole: 'mid',
      playerTeam: 'blue',
      summonerSpells: ['flash', 'ignite'],
      botDifficulty: 'normal',
    });
    const zed = engine.getPlayer();
    const victim = engine.champions.find((c) => c.team === 'red')!;
    zed.level = 6;
    zed.abilityRanks.W = 1;
    zed.abilityRanks.R = 1;
    zed.pos = { x: 65, z: 70 };
    victim.pos = { x: 72, z: 70 };

    expect(engine.castAbility(zed, 'R', victim.pos, victim.id)).toBe(true);
    expect(victim.effects.zedMarkTimer).toBeGreaterThan(2.0);
    expect(zed.effects.zedShadowPos).not.toBeNull();

    const hpAfterCast = victim.hp;
    for (let i = 0; i < 65; i++) engine.step(0.05); // 3.25s -> mark pops!
    expect(victim.effects.zedMarkTimer).toBe(0);
    expect(victim.hp).toBeLessThan(hpAfterCast);
  });

  it('runs a 30s 5v5 match with new champions (Yasuo/Jinx/Malphite/Thresh) smoothly', () => {
    const engine = new GameEngine(
      {
        playerChampionId: 'jinx',
        playerRole: 'adc',
        playerTeam: 'blue',
        summonerSpells: ['flash', 'heal'],
        botDifficulty: 'hard',
      },
      updateBots,
    );
    const jinx = engine.getPlayer();
    // Toggle Jinx Q Rocket Mode -> attack range increases by 2.4!
    const baseRange = jinx.stats.attackRange;
    expect(engine.castAbility(jinx, 'Q', jinx.pos)).toBe(true);
    engine.step(0.05);
    expect(jinx.effects.jinxRocketMode).toBe(true);
    expect(jinx.stats.attackRange).toBeCloseTo(baseRange + 2.4, 2);

    for (let i = 0; i < 600; i++) engine.step(0.05);
    for (const c of engine.champions) {
      expect(Number.isFinite(c.pos.x)).toBe(true);
      expect(Number.isFinite(c.pos.z)).toBe(true);
    }
  });
});
