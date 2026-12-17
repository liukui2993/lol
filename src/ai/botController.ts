import { AbilitySlot, ChampionEntity, Lane, MinionEntity, MonsterEntity, TurretEntity, Vec2 } from '../core/types';
import { GameEngine } from '../core/gameEngine';
import { CHAMPIONS_BY_ID } from '../core/champions';
import { ITEMS_BY_ID } from '../core/items';
import { canLevelAbility, isHardCCed } from '../core/combat';
import { FOUNTAINS, isInFountain, LANE_WAYPOINTS, NEXUS_POS } from '../core/mapData';
import { dirBetween, dist } from '../core/math';

const ROLE_TO_LANE: Record<string, Lane> = {
  top: 'top',
  mid: 'mid',
  adc: 'bot',
  support: 'bot',
};

export function updateBots(engine: GameEngine, dt: number): void {
  for (const bot of engine.champions) {
    if (bot.isPlayer || !bot.alive) continue;

    // 1. Spend skill points immediately
    autoLevelSkills(engine, bot);

    // 2. Shop whenever in fountain
    if (isInFountain(bot.pos, bot.team)) {
      autoBuyItems(engine, bot);
      // Wait briefly in fountain until mostly healed
      if (bot.hp < bot.stats.maxHp * 0.9 || (bot.stats.maxMana > 0 && bot.mana < bot.stats.maxMana * 0.75)) {
        bot.aiState = 'healing';
        bot.command = { type: 'idle' };
        continue;
      }
    }

    // Throttle full AI re-evaluation to ~5 Hz per bot (smooth + fast)
    bot.aiDecisionTimer -= dt;
    if (bot.aiDecisionTimer > 0) continue;
    bot.aiDecisionTimer = engine.config.botDifficulty === 'hard' ? 0.16 : 0.24;

    if (isHardCCed(bot.effects) || bot.dashState) continue;

    // Don't interrupt safe recall unless enemies get close
    if (bot.recallTimer > 0) {
      const threat = findNearestVisibleEnemyChamp(engine, bot, 15);
      if (!threat) continue;
      bot.recallTimer = 0;
    }

    decideBotAction(engine, bot);
  }
}

function autoLevelSkills(engine: GameEngine, bot: ChampionEntity): void {
  if (bot.skillPoints <= 0) return;
  const order: AbilitySlot[] =
    bot.defId === 'soraka'
      ? ['R', 'W', 'Q', 'E']
      : bot.defId === 'ashe'
        ? ['R', 'W', 'Q', 'E']
        : ['R', 'Q', 'E', 'W'];

  let safety = 6;
  while (bot.skillPoints > 0 && safety-- > 0) {
    // Unlock one point in W and E by level 3
    if (bot.level >= 2 && bot.abilityRanks.W === 0 && canLevelAbility(bot, 'W')) {
      engine.levelUpAbility(bot, 'W');
      continue;
    }
    if (bot.level >= 3 && bot.abilityRanks.E === 0 && canLevelAbility(bot, 'E')) {
      engine.levelUpAbility(bot, 'E');
      continue;
    }
    let leveled = false;
    for (const slot of order) {
      if (canLevelAbility(bot, slot)) {
        engine.levelUpAbility(bot, slot);
        leveled = true;
        break;
      }
    }
    if (!leveled) break;
  }
}

function autoBuyItems(engine: GameEngine, bot: ChampionEntity): void {
  const def = CHAMPIONS_BY_ID[bot.defId];
  for (const itemId of def.recommendedBuild) {
    if (bot.items.includes(itemId)) continue;
    const item = ITEMS_BY_ID[itemId];
    if (!item) continue;
    if (bot.items.length >= 6) {
      // Sell starter item to make room for legendary
      const starterIdx = bot.items.findIndex((id) => ITEMS_BY_ID[id]?.tier === 'starter');
      if (starterIdx >= 0 && item.tier === 'legendary' && bot.gold + 300 >= item.cost) {
        engine.sellItem(bot, starterIdx);
      }
    }
    if (bot.gold >= item.cost && bot.items.length < 6) {
      engine.buyItem(bot, itemId);
    }
  }
}

function decideBotAction(engine: GameEngine, bot: ChampionEntity): void {
  const def = CHAMPIONS_BY_ID[bot.defId];
  const hpRatio = bot.hp / bot.stats.maxHp;
  const home = FOUNTAINS[bot.team].pos;
  const enemyNexus = NEXUS_POS[bot.team === 'blue' ? 'red' : 'blue'];

  // 0. Global Soraka R check!
  if (bot.defId === 'soraka' && bot.abilityRanks.R > 0 && bot.abilityCooldowns.R <= 0) {
    const dyingAllies = engine.champions.filter((a) => a.alive && a.team === bot.team && a.hp / a.stats.maxHp < 0.35);
    if (dyingAllies.length >= 1) {
      engine.castAbility(bot, 'R', bot.pos);
    }
  }

  // 1. TURRET DANGER CHECK — Never tank enemy turret unnecessarily!
  const dangerousTurret = findDangerousEnemyTurret(engine, bot);
  if (dangerousTurret) {
    bot.aiState = 'dodge_turret';
    const awayDir = dirBetween(dangerousTurret.pos, bot.pos);
    const retreatPos = {
      x: dangerousTurret.pos.x + awayDir.x * (dangerousTurret.attackRange + 4.5),
      z: dangerousTurret.pos.z + awayDir.z * (dangerousTurret.attackRange + 4.5),
    };
    engine.issueMove(bot, retreatPos);
    return;
  }

  const nearbyEnemies = engine.champions.filter(
    (c) => c.alive && c.team !== bot.team && dist(bot.pos, c.pos) <= 18 && engine.fog.isVisibleTo(c.pos, bot.team),
  );
  const nearbyAllies = engine.champions.filter(
    (c) => c.alive && c.team === bot.team && c.id !== bot.id && dist(bot.pos, c.pos) <= 18,
  );

  // 2. LOW HP RETREAT & RECALL
  const retreatThreshold = nearbyEnemies.length > nearbyAllies.length + 1 ? 0.42 : 0.27;
  if (hpRatio < retreatThreshold) {
    bot.aiState = 'retreat';
    // Use Heal / shield / Flash in emergency
    if (hpRatio < 0.24) {
      const healIdx = bot.summonerSpells.indexOf('heal');
      if (healIdx === 0 || healIdx === 1) engine.castSummoner(bot, healIdx, bot.pos);
      if (bot.defId === 'garen' || bot.defId === 'lux') engine.castAbility(bot, 'W', bot.pos);
      if (nearbyEnemies.length > 0 && hpRatio < 0.16) {
        const flashIdx = bot.summonerSpells.indexOf('flash');
        if (flashIdx === 0 || flashIdx === 1) {
          const fleeDir = dirBetween(nearbyEnemies[0].pos, home);
          engine.castSummoner(bot, flashIdx, { x: bot.pos.x + fleeDir.x * 8, z: bot.pos.z + fleeDir.z * 8 });
        }
      }
    }

    if (nearbyEnemies.length === 0 && dist(bot.pos, home) > 22) {
      engine.startRecall(bot);
      return;
    }
    const safeTurret = findNearestAlliedTurret(engine, bot);
    const dest = safeTurret && dist(bot.pos, safeTurret.pos) < dist(bot.pos, home) ? safeTurret.pos : home;
    engine.issueMove(bot, dest);
    return;
  }

  // 3. RECALL TO SPEND BIG GOLD when safe
  if (bot.gold >= 1600 && bot.items.length < 6 && nearbyEnemies.length === 0 && dist(bot.pos, home) > 35) {
    const nearbyEnemyMinions = engine.minions.some((m) => m.alive && m.team !== bot.team && dist(bot.pos, m.pos) < 12);
    if (!nearbyEnemyMinions) {
      bot.aiState = 'recall_shop';
      engine.startRecall(bot);
      return;
    }
  }

  // 4. SUPPORT HEALING ALLY (Soraka W / Lux W)
  if (bot.defId === 'soraka' && bot.abilityCooldowns.W <= 0 && bot.abilityRanks.W > 0) {
    const hurtAlly = nearbyAllies.find((a) => a.hp / a.stats.maxHp < 0.68 && dist(bot.pos, a.pos) <= 11);
    if (hurtAlly) {
      engine.castAbility(bot, 'W', hurtAlly.pos, hurtAlly.id);
    }
  }

  // 5. COMBAT / SKIRMISH / TEAMFIGHT against nearby enemy champions
  if (nearbyEnemies.length > 0) {
    // Pick best target (lowest HP or squishy carry)
    nearbyEnemies.sort((a, b) => {
      const scoreA = a.hp * (a.role === 'adc' || a.role === 'mid' ? 0.8 : 1.0) + dist(bot.pos, a.pos) * 20;
      const scoreB = b.hp * (b.role === 'adc' || b.role === 'mid' ? 0.8 : 1.0) + dist(bot.pos, b.pos) * 20;
      return scoreA - scoreB;
    });
    const target = nearbyEnemies[0];
    const d = dist(bot.pos, target.pos);
    const shouldFight =
      nearbyAllies.length + 1 >= nearbyEnemies.length ||
      target.hp / target.stats.maxHp < 0.35 ||
      hpRatio > 0.6;

    if (shouldFight && !isPositionUnderEnemyTurretWithoutMinions(engine, bot, target.pos)) {
      bot.aiState = 'combat';
      castBotCombatAbilities(engine, bot, target);

      // Ranged kiting: if melee enemy is right on top of a ranged champion while AA is on cooldown, step back!
      if (def.attackType === 'ranged' && d < 5.0 && bot.attackCooldown > 0.2) {
        const kiteDir = dirBetween(target.pos, bot.pos);
        engine.issueMove(bot, { x: bot.pos.x + kiteDir.x * 4.5, z: bot.pos.z + kiteDir.z * 4.5 });
      } else {
        engine.issueAttackTarget(bot, target.id);
      }
      return;
    }
  }

  // 6. JUNGLER MACRO (Clear jungle camps, gank lanes, take Dragon)
  if (bot.role === 'jungle' && engine.time < 480) {
    const gankTarget = findGankOpportunity(engine, bot);
    if (gankTarget) {
      bot.aiState = 'ganking';
      engine.issueAttackTarget(bot, gankTarget.id);
      return;
    }

    const camp = findBestJungleCamp(engine, bot);
    if (camp) {
      bot.aiState = 'jungling';
      if (dist(bot.pos, camp.pos) <= 9.5) {
        castBotFarmAbilities(engine, bot, camp.pos, camp.id);
      }
      engine.issueAttackTarget(bot, camp.id);
      return;
    }
  }

  // 7. OBJECTIVE PUSHING (Attack vulnerable enemy turrets/inhibitors/Nexus when minions are present!)
  const pushStructure = findPushableStructure(engine, bot, 18);
  if (pushStructure) {
    bot.aiState = 'pushing_tower';
    engine.issueAttackTarget(bot, pushStructure.id);
    return;
  }

  // 8. LANE MINION FARMING & LAST-HITTING
  const nearbyMinions = engine.minions
    .filter((m) => m.alive && m.team !== bot.team && dist(bot.pos, m.pos) <= 15)
    .sort((a, b) => a.hp - b.hp);

  if (nearbyMinions.length > 0) {
    const lowMinion = nearbyMinions[0];
    // Support avoids stealing farm unless alone
    const isSupportWithAdc =
      bot.role === 'support' && nearbyAllies.some((a) => a.role === 'adc' && dist(bot.pos, a.pos) < 12);
    if (!isSupportWithAdc) {
      bot.aiState = 'farming';
      if (nearbyMinions.length >= 3 && bot.mana > bot.stats.maxMana * 0.45) {
        castBotFarmAbilities(engine, bot, lowMinion.pos, lowMinion.id);
      }
      engine.issueAttackTarget(bot, lowMinion.id);
      return;
    }
  }

  // 9. MACRO NAVIGATION: Support follows ADC; early game go to assigned lane; mid/late game group & push!
  if (bot.role === 'support') {
    const allyAdc = engine.champions.find((c) => c.alive && c.team === bot.team && c.role === 'adc');
    if (allyAdc && !isInFountain(allyAdc.pos, bot.team)) {
      bot.aiState = 'follow_adc';
      const offset = bot.team === 'blue' ? { x: -2.2, z: 2.2 } : { x: 2.2, z: -2.2 };
      engine.issueAttackMove(bot, { x: allyAdc.pos.x + offset.x, z: allyAdc.pos.z + offset.z });
      return;
    }
  }

  // Determine target lane: after 7 minutes, start grouping mid or pushing lane with downed inhibitor
  let targetLane: Lane = ROLE_TO_LANE[bot.role] ?? 'mid';
  if (engine.time > 420 || bot.role === 'jungle') {
    const enemyInhibDown = engine.inhibitors.find((i) => i.team !== bot.team && !i.alive);
    targetLane = enemyInhibDown ? enemyInhibDown.lane : 'mid';
  }

  const rallyPoint = computeLaneFrontline(engine, bot.team, targetLane);
  bot.aiState = 'marching';

  // If very close to enemy Nexus and it's vulnerable, finish the game!
  const enemyNexusEntity = engine.nexuses.find((n) => n.team !== bot.team);
  if (enemyNexusEntity && engine.isStructureVulnerable(enemyNexusEntity) && dist(bot.pos, enemyNexus) < 35) {
    engine.issueAttackTarget(bot, enemyNexusEntity.id);
    return;
  }

  engine.issueAttackMove(bot, rallyPoint);
}

function castBotCombatAbilities(engine: GameEngine, bot: ChampionEntity, target: ChampionEntity): void {
  const d = dist(bot.pos, target.pos);
  const targetHpRatio = target.hp / target.stats.maxHp;

  // Summoner Ignite when enemy is below 45% HP
  if (targetHpRatio < 0.48 && d <= 9.0) {
    const ignIdx = bot.summonerSpells.indexOf('ignite');
    if (ignIdx === 0 || ignIdx === 1) engine.castSummoner(bot, ignIdx, target.pos, target.id);
  }

  // Champion-specific combos
  switch (bot.defId) {
    case 'garen':
      if (d <= 9.5) engine.castAbility(bot, 'Q', target.pos, target.id);
      if (d <= 5.5 && bot.hp / bot.stats.maxHp < 0.75) engine.castAbility(bot, 'W', bot.pos);
      if (d <= 4.3 && bot.effects.garenQBuffTimer <= 0) engine.castAbility(bot, 'E', bot.pos);
      if (d <= 6.8 && targetHpRatio < 0.36) engine.castAbility(bot, 'R', target.pos, target.id);
      break;
    case 'darius':
      if (d <= 6.5 && d >= 2.8) engine.castAbility(bot, 'E', target.pos);
      if (d <= 5.1) engine.castAbility(bot, 'Q', target.pos);
      if (d <= 3.6) engine.castAbility(bot, 'W', target.pos, target.id);
      if (d <= 6.2 && (targetHpRatio < 0.34 || target.effects.bleedStacks >= 4)) {
        engine.castAbility(bot, 'R', target.pos, target.id);
      }
      break;
    case 'leesin':
      if (d <= 12) engine.castAbility(bot, 'Q', target.pos);
      if (d <= 4.6) engine.castAbility(bot, 'E', bot.pos);
      if (d <= 4.5 && targetHpRatio < 0.42) engine.castAbility(bot, 'R', target.pos, target.id);
      if (d <= 7.5 && bot.hp / bot.stats.maxHp < 0.55) engine.castAbility(bot, 'W', bot.pos);
      break;
    case 'amumu':
      if (d <= 11.5 && d > 3.5) engine.castAbility(bot, 'Q', target.pos);
      if (d <= 4.5 && !bot.effects.amumuWActive) engine.castAbility(bot, 'W', bot.pos);
      if (d <= 4.3) engine.castAbility(bot, 'E', bot.pos);
      if (d <= 6.8) engine.castAbility(bot, 'R', bot.pos);
      break;
    case 'ahri':
      if (d <= 11.5) engine.castAbility(bot, 'E', target.pos);
      if (d <= 11.5) engine.castAbility(bot, 'Q', target.pos);
      if (d <= 8.0) engine.castAbility(bot, 'W', bot.pos);
      if (d <= 10.0 && targetHpRatio < 0.55) engine.castAbility(bot, 'R', target.pos);
      break;
    case 'lux':
      if (d <= 13.0) engine.castAbility(bot, 'Q', target.pos);
      if (d <= 12.5) engine.castAbility(bot, 'E', target.pos);
      if (bot.hp / bot.stats.maxHp < 0.72) engine.castAbility(bot, 'W', bot.pos);
      if (d <= 24.0 && (targetHpRatio < 0.48 || target.effects.rootTimer > 0)) {
        engine.castAbility(bot, 'R', target.pos);
      }
      break;
    case 'ezreal':
      if (d <= 12.5) engine.castAbility(bot, 'W', target.pos);
      if (d <= 13.5) engine.castAbility(bot, 'Q', target.pos);
      if (d < 4.5) {
        const back = dirBetween(target.pos, bot.pos);
        engine.castAbility(bot, 'E', { x: bot.pos.x + back.x * 6.5, z: bot.pos.z + back.z * 6.5 });
      }
      if (d <= 28 && targetHpRatio < 0.45) engine.castAbility(bot, 'R', target.pos);
      break;
    case 'ashe':
      if (d <= 12.8) engine.castAbility(bot, 'W', target.pos);
      if (d <= 10.4) engine.castAbility(bot, 'Q', bot.pos);
      if (d <= 22 && d >= 5.0) engine.castAbility(bot, 'R', target.pos);
      break;
    case 'blitzcrank':
      if (d <= 13.0 && d >= 4.0) engine.castAbility(bot, 'Q', target.pos);
      if (d <= 3.8) engine.castAbility(bot, 'E', target.pos, target.id);
      if (d <= 6.0) engine.castAbility(bot, 'R', bot.pos);
      if (d <= 9.0 && d > 3.5) engine.castAbility(bot, 'W', bot.pos);
      break;
    case 'soraka':
      if (d <= 11.0) engine.castAbility(bot, 'Q', target.pos);
      if (d <= 11.0) engine.castAbility(bot, 'E', target.pos);
      break;
    case 'yasuo':
      if (d <= 7.2 && d > 3.2) engine.castAbility(bot, 'E', target.pos, target.id);
      if (d <= 7.4 || (bot.effects.yasuoQStacks >= 2 && d <= 13.5)) engine.castAbility(bot, 'Q', target.pos);
      if (d <= 9.0 && bot.hp / bot.stats.maxHp < 0.7) engine.castAbility(bot, 'W', target.pos);
      if (d <= 15.0 && (target.effects.knockupTimer > 0 || (d <= 8.0 && targetHpRatio < 0.45))) {
        engine.castAbility(bot, 'R', target.pos, target.id);
      }
      break;
    case 'zed':
      if (d <= 10.0 && bot.effects.zedShadowTimer <= 0) engine.castAbility(bot, 'W', target.pos);
      if (d <= 12.5) engine.castAbility(bot, 'Q', target.pos);
      if (d <= 4.4) engine.castAbility(bot, 'E', bot.pos);
      if (d <= 10.0 && targetHpRatio < 0.65) engine.castAbility(bot, 'R', target.pos, target.id);
      break;
    case 'jinx': {
      // Switch to rockets at longer range, minigun up close
      const wantRocket = d > 9.2;
      if (wantRocket !== bot.effects.jinxRocketMode) engine.castAbility(bot, 'Q', bot.pos);
      if (d <= 15.0 && d > 5.0) engine.castAbility(bot, 'W', target.pos);
      if (d <= 10.5) engine.castAbility(bot, 'E', target.pos);
      if (d <= 32.0 && targetHpRatio < 0.38) engine.castAbility(bot, 'R', target.pos);
      break;
    }
    case 'vayne':
      if (d <= 10.5 && bot.hp / bot.stats.maxHp < 0.85) engine.castAbility(bot, 'R', bot.pos);
      if (d <= 9.5) engine.castAbility(bot, 'W', bot.pos);
      if (d <= 9.5) {
        const side = dirBetween(target.pos, bot.pos);
        engine.castAbility(bot, 'Q', { x: bot.pos.x + side.z * 4.5, z: bot.pos.z - side.x * 4.5 });
      }
      if (d <= 5.0) engine.castAbility(bot, 'E', target.pos, target.id);
      break;
    case 'thresh':
      if (d <= 13.0 && d >= 3.5) engine.castAbility(bot, 'Q', target.pos);
      if (d <= 5.5) engine.castAbility(bot, 'E', bot.pos);
      if (d <= 5.2 && targetHpRatio < 0.7) engine.castAbility(bot, 'R', bot.pos);
      if (bot.hp / bot.stats.maxHp < 0.72) engine.castAbility(bot, 'W', bot.pos);
      break;
    case 'malphite':
      if (d <= 14.0 && d >= 4.0) engine.castAbility(bot, 'R', target.pos);
      if (d <= 10.2) engine.castAbility(bot, 'Q', target.pos, target.id);
      if (d <= 4.2) engine.castAbility(bot, 'W', bot.pos);
      if (d <= 5.0) engine.castAbility(bot, 'E', bot.pos);
      break;
  }
}

function castBotFarmAbilities(engine: GameEngine, bot: ChampionEntity, targetPos: Vec2, targetId: string): void {
  if (bot.defId === 'garen') engine.castAbility(bot, 'E', bot.pos);
  else if (bot.defId === 'darius') engine.castAbility(bot, 'Q', bot.pos);
  else if (bot.defId === 'amumu') {
    if (!bot.effects.amumuWActive) engine.castAbility(bot, 'W', bot.pos);
    engine.castAbility(bot, 'E', bot.pos);
  } else if (bot.defId === 'leesin') {
    engine.castAbility(bot, 'E', bot.pos);
    engine.castAbility(bot, 'Q', targetPos);
  } else if (bot.defId === 'ahri' || bot.defId === 'ezreal' || bot.defId === 'yasuo' || bot.defId === 'zed') {
    engine.castAbility(bot, 'Q', targetPos, targetId);
  } else if (bot.defId === 'lux') {
    engine.castAbility(bot, 'E', targetPos);
  } else if (bot.defId === 'ashe') {
    engine.castAbility(bot, 'W', targetPos);
  } else if (bot.defId === 'malphite') {
    engine.castAbility(bot, 'E', bot.pos);
  }
}

function findDangerousEnemyTurret(engine: GameEngine, bot: ChampionEntity): TurretEntity | null {
  for (const t of engine.turrets) {
    if (!t.alive || t.team === bot.team) continue;
    const d = dist(bot.pos, t.pos);
    if (d <= t.attackRange + 1.8) {
      // If turret is targeting us directly, retreat!
      if (t.targetId === bot.id) return t;
      // If no friendly minions are inside turret range to tank, retreat!
      const friendlyMinionTanking = engine.minions.some(
        (m) => m.alive && m.team === bot.team && dist(m.pos, t.pos) <= t.attackRange - 0.5,
      );
      if (!friendlyMinionTanking) return t;
    }
  }
  return null;
}

function isPositionUnderEnemyTurretWithoutMinions(engine: GameEngine, bot: ChampionEntity, pos: Vec2): boolean {
  for (const t of engine.turrets) {
    if (!t.alive || t.team === bot.team) continue;
    if (dist(pos, t.pos) <= t.attackRange + 0.5) {
      const hasMinion = engine.minions.some(
        (m) => m.alive && m.team === bot.team && dist(m.pos, t.pos) <= t.attackRange - 0.5,
      );
      if (!hasMinion) return true;
    }
  }
  return false;
}

function findNearestAlliedTurret(engine: GameEngine, bot: ChampionEntity): TurretEntity | null {
  const turrets = engine.turrets.filter((t) => t.alive && t.team === bot.team);
  if (turrets.length === 0) return null;
  turrets.sort((a, b) => dist(bot.pos, a.pos) - dist(bot.pos, b.pos));
  return turrets[0];
}

function findNearestVisibleEnemyChamp(engine: GameEngine, bot: ChampionEntity, maxDist: number): ChampionEntity | null {
  let best: ChampionEntity | null = null;
  let bestD = maxDist;
  for (const c of engine.champions) {
    if (!c.alive || c.team === bot.team) continue;
    const d = dist(bot.pos, c.pos);
    if (d < bestD && engine.fog.isVisibleTo(c.pos, bot.team)) {
      bestD = d;
      best = c;
    }
  }
  return best;
}

function findBestJungleCamp(engine: GameEngine, bot: ChampionEntity): MonsterEntity | null {
  const prefix = bot.team === 'blue' ? 'm_blue_' : 'm_red_';
  const camps = engine.monsters.filter((m) => {
    if (!m.alive) return false;
    if (m.monsterType === 'baron') return engine.time > 420 && bot.level >= 10;
    if (m.monsterType === 'dragon') return engine.time > 180 && bot.level >= 5;
    return m.id.startsWith(prefix);
  });
  if (camps.length === 0) return null;
  camps.sort((a, b) => dist(bot.pos, a.pos) - dist(bot.pos, b.pos));
  return camps[0];
}

function findGankOpportunity(engine: GameEngine, bot: ChampionEntity): ChampionEntity | null {
  if (bot.hp / bot.stats.maxHp < 0.65) return null;
  const candidates = engine.champions.filter((c) => {
    if (!c.alive || c.team === bot.team) return false;
    if (!engine.fog.isVisibleTo(c.pos, bot.team)) return false;
    const d = dist(bot.pos, c.pos);
    if (d > 34) return false;
    // Prefer low HP enemies or enemies pushed past mid-river into our half
    const onOurSide = bot.team === 'blue' ? c.pos.x + c.pos.z > 135 : c.pos.x + c.pos.z < 145;
    return c.hp / c.stats.maxHp < 0.65 || onOurSide;
  });
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => dist(bot.pos, a.pos) - dist(bot.pos, b.pos));
  return candidates[0];
}

function findPushableStructure(engine: GameEngine, bot: ChampionEntity, range: number) {
  const structures = [...engine.turrets, ...engine.inhibitors, ...engine.nexuses].filter(
    (s) => s.alive && s.team !== bot.team && engine.isStructureVulnerable(s) && dist(bot.pos, s.pos) <= range,
  );
  if (structures.length === 0) return null;
  structures.sort((a, b) => dist(bot.pos, a.pos) - dist(bot.pos, b.pos));
  const best = structures[0];
  if (best.kind === 'turret') {
    const hasMinions = engine.minions.some(
      (m) => m.alive && m.team === bot.team && dist(m.pos, best.pos) <= best.attackRange - 0.5,
    );
    if (!hasMinions) return null;
  }
  return best;
}

function computeLaneFrontline(engine: GameEngine, team: 'blue' | 'red', lane: Lane): Vec2 {
  const wps = LANE_WAYPOINTS[lane];
  // Follow our furthest-forward alive minion in this lane!
  const laneMinions: MinionEntity[] = engine.minions.filter((m) => m.alive && m.team === team && m.lane === lane);
  if (laneMinions.length > 0) {
    const enemyNexus = NEXUS_POS[team === 'blue' ? 'red' : 'blue'];
    laneMinions.sort((a, b) => dist(a.pos, enemyNexus) - dist(b.pos, enemyNexus));
    const front = laneMinions[0];
    const backDir = dirBetween(enemyNexus, front.pos);
    return { x: front.pos.x + backDir.x * 3.5, z: front.pos.z + backDir.z * 3.5 };
  }
  // Otherwise head to middle of lane
  return wps[Math.floor(wps.length / 2)];
}
