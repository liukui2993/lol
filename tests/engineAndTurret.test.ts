import { describe, expect, it } from 'vitest';
import { GameEngine } from '../src/core/gameEngine';

describe('5v5 Engine, Minion Waves, and Authentic Turret Aggro', () => {
  it('spawns 10 unique champions (5 blue, 5 red) covering all 5 roles with zero duplicates', () => {
    const engine = new GameEngine({
      playerChampionId: 'ezreal',
      playerRole: 'adc',
      playerTeam: 'blue',
      summonerSpells: ['flash', 'heal'],
      botDifficulty: 'normal',
    });

    expect(engine.champions).toHaveLength(10);
    const blue = engine.champions.filter((c) => c.team === 'blue');
    const red = engine.champions.filter((c) => c.team === 'red');
    expect(blue).toHaveLength(5);
    expect(red).toHaveLength(5);

    const uniqueDefs = new Set(engine.champions.map((c) => c.defId));
    expect(uniqueDefs.size).toBe(10);
    expect(engine.getPlayer().defId).toBe('ezreal');
  });

  it('spawns minion waves on all 3 lanes for both teams', () => {
    const engine = new GameEngine({
      playerChampionId: 'garen',
      playerRole: 'top',
      playerTeam: 'blue',
      summonerSpells: ['flash', 'ignite'],
      botDifficulty: 'normal',
    });
    expect(engine.minions.length).toBe(0);
    for (let i = 0; i < 200; i++) engine.step(0.05); // 10 seconds
    // 6 minions per lane * 3 lanes * 2 teams = 36 minions
    expect(engine.minions.length).toBeGreaterThanOrEqual(30);
  });

  it('switches turret aggro immediately to enemy champion when they damage an ally under turret', () => {
    const engine = new GameEngine({
      playerChampionId: 'garen',
      playerRole: 'top',
      playerTeam: 'blue',
      summonerSpells: ['flash', 'ignite'],
      botDifficulty: 'normal',
    });
    const redMidTurret = engine.turrets.find((t) => t.id === 'red_mid_outer')!;
    const blueGaren = engine.getPlayer();
    const redMid = engine.champions.find((c) => c.team === 'red' && c.role === 'mid')!;

    // Place a blue minion AND blue Garen AND red Mid under Red Mid Outer Turret
    engine.minions.push({
      kind: 'minion',
      id: 'test_tank_minion',
      team: 'blue',
      lane: 'mid',
      minionType: 'melee',
      pos: { x: redMidTurret.pos.x - 4, z: redMidTurret.pos.z + 4 },
      facing: 0,
      radius: 0.72,
      hp: 500,
      maxHp: 500,
      ad: 10,
      armor: 0,
      attackRange: 2,
      attackSpeed: 1,
      moveSpeed: 0,
      goldReward: 20,
      xpReward: 30,
      waypointIndex: 3,
      attackCooldown: 10,
      attackAnimTimer: 0,
      targetId: null,
      alive: true,
    });
    blueGaren.pos = { x: redMidTurret.pos.x - 5, z: redMidTurret.pos.z + 5 };
    redMid.pos = { x: redMidTurret.pos.x - 2, z: redMidTurret.pos.z + 2 };

    // First step: turret locks onto the blue minion (standard priority)
    engine.step(0.05);
    expect(redMidTurret.targetId).toBe('test_tank_minion');

    // Now Blue Garen damages Red Mid under Red's turret -> turret MUST switch aggro to Blue Garen!
    engine.applyDamage(blueGaren, redMid, 60, 'physical');
    expect(redMidTurret.targetId).toBe(blueGaren.id);
  });

  it('enforces sequential turret vulnerability and completes recall back to fountain', () => {
    const engine = new GameEngine({
      playerChampionId: 'lux',
      playerRole: 'mid',
      playerTeam: 'blue',
      summonerSpells: ['flash', 'ignite'],
      botDifficulty: 'normal',
    });
    const outer = engine.turrets.find((t) => t.id === 'red_mid_outer')!;
    const inner = engine.turrets.find((t) => t.id === 'red_mid_inner')!;
    expect(engine.isStructureVulnerable(outer)).toBe(true);
    expect(engine.isStructureVulnerable(inner)).toBe(false);

    outer.alive = false;
    expect(engine.isStructureVulnerable(inner)).toBe(true);

    // Recall test
    const lux = engine.getPlayer();
    lux.pos = { x: 70, z: 70 };
    expect(engine.startRecall(lux)).toBe(true);
    for (let i = 0; i < 85; i++) engine.step(0.05); // 4.25s
    expect(Math.hypot(lux.pos.x - 8, lux.pos.z - 132)).toBeLessThan(2);
  });
});
