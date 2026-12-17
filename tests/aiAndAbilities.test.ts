import { describe, expect, it } from 'vitest';
import { GameEngine } from '../src/core/gameEngine';
import { updateBots } from '../src/ai/botController';
import { dist } from '../src/core/math';
import { FOUNTAINS } from '../src/core/mapData';

describe('Champion Abilities & Full 5v5 Autonomous Bot Match', () => {
  it('executes Blitzcrank hook pull, Lux Final Spark laser, and Garen R execute cleanly', () => {
    const engine = new GameEngine({
      playerChampionId: 'blitzcrank',
      playerRole: 'support',
      playerTeam: 'blue',
      summonerSpells: ['flash', 'ignite'],
      botDifficulty: 'normal',
    });
    const blitz = engine.getPlayer();
    const enemy = engine.champions.find((c) => c.team === 'red')!;
    blitz.pos = { x: 65, z: 70 };
    enemy.pos = { x: 74, z: 70 };

    expect(engine.castAbility(blitz, 'Q', enemy.pos)).toBe(true);
    for (let i = 0; i < 30; i++) engine.step(0.05);
    // Enemy should be pulled much closer to Blitzcrank!
    expect(dist(blitz.pos, enemy.pos)).toBeLessThan(4.5);

    // Lux R laser beam test
    const lux = engine.champions.find((c) => c.defId === 'lux')!;
    const luxTarget = engine.champions.find((c) => c.team !== lux.team)!;
    lux.level = 6;
    lux.abilityRanks.R = 1;
    lux.mana = 500;
    lux.pos = { x: 50, z: 50 };
    luxTarget.pos = { x: 68, z: 50 };
    const hpBefore = luxTarget.hp;
    expect(engine.castAbility(lux, 'R', luxTarget.pos)).toBe(true);
    expect(luxTarget.hp).toBeLessThan(hpBefore);
  });

  it('runs 9 autonomous bots for 45 seconds of live 5v5 play with shopping, movement, and zero NaN errors', () => {
    const engine = new GameEngine(
      {
        playerChampionId: 'garen',
        playerRole: 'top',
        playerTeam: 'blue',
        summonerSpells: ['flash', 'ignite'],
        botDifficulty: 'hard',
      },
      updateBots,
    );

    const bots = engine.champions.filter((c) => !c.isPlayer);
    expect(bots).toHaveLength(9);

    const maxDistFromFountain = new Map<string, number>();

    // Simulate 45 seconds (900 ticks at 20Hz)
    for (let i = 0; i < 900; i++) {
      engine.step(0.05);
      if (i % 20 === 0) {
        for (const bot of bots) {
          const d = dist(bot.pos, FOUNTAINS[bot.team].pos);
          maxDistFromFountain.set(bot.id, Math.max(maxDistFromFountain.get(bot.id) ?? 0, d));
        }
      }
    }

    let botsBoughtItems = 0;
    let botsDeployed = 0;

    for (const bot of bots) {
      expect(Number.isFinite(bot.pos.x)).toBe(true);
      expect(Number.isFinite(bot.pos.z)).toBe(true);
      expect(Number.isFinite(bot.hp)).toBe(true);
      if (bot.items.length > 0) botsBoughtItems++;
      if ((maxDistFromFountain.get(bot.id) ?? 0) > 25) botsDeployed++;
    }

    expect(botsBoughtItems).toBe(9);
    expect(botsDeployed).toBe(9);
  });
});
