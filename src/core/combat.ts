import { ChampionEntity, CombatStats, DamageType, StatusEffects } from './types';
import { CHAMPIONS_BY_ID } from './champions';
import { ITEMS_BY_ID } from './items';
import { clamp } from './math';

export const MAX_LEVEL = 18;

/** XP required to go from `level` to `level + 1` */
export function xpToNextLevel(level: number): number {
  if (level >= MAX_LEVEL) return 999999;
  return 240 + (level - 1) * 95;
}

export function createDefaultEffects(): StatusEffects {
  return {
    stunTimer: 0,
    rootTimer: 0,
    silenceTimer: 0,
    charmTimer: 0,
    charmTargetId: null,
    knockupTimer: 0,
    slowTimer: 0,
    slowAmount: 0,
    speedBoostTimer: 0,
    speedBoostAmount: 0,
    asBoostTimer: 0,
    asBoostAmount: 0,
    shield: 0,
    shieldTimer: 0,
    damageReduction: 0,
    damageReductionTimer: 0,
    garenQBuffTimer: 0,
    garenETimer: 0,
    amumuWActive: false,
    bleedStacks: 0,
    bleedTimer: 0,
    bleedSourceId: null,
    igniteTimer: 0,
    igniteSourceId: null,
    luxPassiveTimer: 0,
    ezrealWMarkTimer: 0,
    ezrealPassiveStacks: 0,
    ezrealPassiveTimer: 0,
    leeQMarkTimer: 0,
    leeQTargetId: null,
    ahriRCharges: 0,
    ahriRWindowTimer: 0,
    yasuoQStacks: 0,
    yasuoQTimer: 0,
    yasuoFlow: 0,
    zedShadowPos: null,
    zedShadowTimer: 0,
    zedMarkTimer: 0,
    zedMarkSourceId: null,
    zedMarkStoredDamage: 0,
    jinxRocketMode: false,
    vayneQBuffTimer: 0,
    vayneRTimer: 0,
    vayneStealthTimer: 0,
    vayneWTargetId: null,
    vayneWStacks: 0,
    threshQMarkTimer: 0,
    threshQTargetId: null,
    threshSouls: 0,
    malphiteWTimer: 0,
    baronBuffTimer: 0,
    dragonStacks: 0,
    blueBuffTimer: 0,
    redBuffTimer: 0,
    gaCooldown: 0,
  };
}

/** Authentic LOL damage mitigation formula: 100 / (100 + resist) */
export function calculateMitigatedDamage(
  rawDamage: number,
  damageType: DamageType,
  armor: number,
  mr: number,
  damageReduction = 0,
): number {
  if (rawDamage <= 0) return 0;
  if (damageType === 'true') return rawDamage;
  const resist = damageType === 'physical' ? armor : mr;
  const mult = resist >= 0 ? 100 / (100 + resist) : 2 - 100 / (100 - resist);
  const afterResist = rawDamage * mult;
  return afterResist * (1 - clamp(damageReduction, 0, 0.75));
}

/** Recompute champion's full stats from base + level scaling + items + active buffs */
export function recomputeChampionStats(champ: ChampionEntity): CombatStats {
  const def = CHAMPIONS_BY_ID[champ.defId];
  const lvlBonus = champ.level - 1;
  const s: CombatStats = {
    maxHp: def.baseStats.maxHp + def.perLevel.maxHp * lvlBonus,
    hpRegen: def.baseStats.hpRegen + def.perLevel.hpRegen * lvlBonus,
    maxMana: def.baseStats.maxMana + def.perLevel.maxMana * lvlBonus,
    manaRegen: def.baseStats.manaRegen + def.perLevel.manaRegen * lvlBonus,
    ad: def.baseStats.ad + def.perLevel.ad * lvlBonus,
    ap: def.baseStats.ap,
    armor: def.baseStats.armor + def.perLevel.armor * lvlBonus,
    mr: def.baseStats.mr + def.perLevel.mr * lvlBonus,
    attackSpeed: def.baseStats.attackSpeed + def.perLevel.attackSpeed * lvlBonus,
    attackRange: def.baseStats.attackRange,
    moveSpeed: def.baseStats.moveSpeed,
    critChance: def.baseStats.critChance,
    lifesteal: def.baseStats.lifesteal,
    abilityHaste: def.baseStats.abilityHaste,
  };

  let hasRabadon = false;
  for (const itemId of champ.items) {
    const item = ITEMS_BY_ID[itemId];
    if (!item) continue;
    if (item.passive === 'rabadon') hasRabadon = true;
    const st = item.stats;
    if (st.maxHp) s.maxHp += st.maxHp;
    if (st.hpRegen) s.hpRegen += st.hpRegen;
    if (st.maxMana) s.maxMana += st.maxMana;
    if (st.manaRegen) s.manaRegen += st.manaRegen;
    if (st.ad) s.ad += st.ad;
    if (st.ap) s.ap += st.ap;
    if (st.armor) s.armor += st.armor;
    if (st.mr) s.mr += st.mr;
    if (st.attackSpeed) s.attackSpeed += st.attackSpeed;
    if (st.moveSpeed) s.moveSpeed += st.moveSpeed;
    if (st.critChance) s.critChance += st.critChance;
    if (st.lifesteal) s.lifesteal += st.lifesteal;
    if (st.abilityHaste) s.abilityHaste += st.abilityHaste;
  }

  // Champion-specific stat passives & modes
  const e = champ.effects;
  if (champ.defId === 'yasuo') {
    s.critChance *= 2.0; // Way of the Wanderer doubles crit chance!
  }
  if (champ.defId === 'jinx') {
    if (e.jinxRocketMode) {
      s.attackRange += 2.4;
      s.attackSpeed *= 0.88;
    } else {
      s.attackSpeed *= 1.18;
    }
  }
  if (champ.defId === 'vayne' && e.vayneRTimer > 0) {
    s.ad += 30 + champ.abilityRanks.R * 15;
  }
  if (champ.defId === 'thresh' && e.threshSouls > 0) {
    s.armor += e.threshSouls * 2;
    s.ap += e.threshSouls * 2;
  }
  if (champ.defId === 'malphite' && e.malphiteWTimer > 0) {
    s.armor *= 1.3;
  }

  if (hasRabadon) {
    s.ap = Math.round(s.ap * 1.3);
  }

  // Buffs (Dragon / Baron / Blue / Red / Ability self-buffs)
  if (e.dragonStacks > 0) {
    const mult = 1 + 0.06 * e.dragonStacks;
    s.ad *= mult;
    s.ap *= mult;
    s.moveSpeed += 0.25 * e.dragonStacks;
  }
  if (e.baronBuffTimer > 0) {
    s.ad += 28;
    s.ap += 45;
  }
  if (e.blueBuffTimer > 0) {
    s.abilityHaste += 15;
    s.manaRegen += 8;
  }
  if (e.asBoostTimer > 0) {
    s.attackSpeed *= 1 + e.asBoostAmount;
  }
  if (e.ezrealPassiveTimer > 0 && e.ezrealPassiveStacks > 0) {
    s.attackSpeed *= 1 + 0.12 * e.ezrealPassiveStacks;
  }
  if (e.speedBoostTimer > 0) {
    s.moveSpeed *= 1 + e.speedBoostAmount;
  }
  if (e.slowTimer > 0) {
    s.moveSpeed *= 1 - clamp(e.slowAmount, 0, 0.8);
  }

  s.critChance = clamp(s.critChance, 0, 1);
  s.attackSpeed = clamp(s.attackSpeed, 0.4, 2.5);
  s.moveSpeed = clamp(s.moveSpeed, 2.5, 16);

  champ.stats = s;
  if (champ.hp > s.maxHp) champ.hp = s.maxHp;
  if (champ.mana > s.maxMana) champ.mana = s.maxMana;
  return s;
}

export function cooldownWithHaste(baseCooldown: number, abilityHaste: number): number {
  return baseCooldown * (100 / (100 + Math.max(0, abilityHaste)));
}

export function isHardCCed(effects: StatusEffects): boolean {
  return effects.stunTimer > 0 || effects.charmTimer > 0 || effects.knockupTimer > 0;
}

export function isImmobilized(effects: StatusEffects): boolean {
  return isHardCCed(effects) || effects.rootTimer > 0;
}

export function hasItemPassive(champ: ChampionEntity, passive: string): boolean {
  return champ.items.some((id) => ITEMS_BY_ID[id]?.passive === passive);
}

export function grantXp(champ: ChampionEntity, amount: number): boolean {
  if (champ.level >= MAX_LEVEL) return false;
  champ.xp += amount;
  let leveledUp = false;
  while (champ.level < MAX_LEVEL && champ.xp >= xpToNextLevel(champ.level)) {
    champ.xp -= xpToNextLevel(champ.level);
    champ.level += 1;
    champ.skillPoints += 1;
    const prevMaxHp = champ.stats.maxHp;
    const prevMaxMana = champ.stats.maxMana;
    recomputeChampionStats(champ);
    champ.hp = Math.min(champ.stats.maxHp, champ.hp + (champ.stats.maxHp - prevMaxHp) + 40);
    champ.mana = Math.min(champ.stats.maxMana, champ.mana + (champ.stats.maxMana - prevMaxMana) + 25);
    leveledUp = true;
  }
  return leveledUp;
}

export function canLevelAbility(champ: ChampionEntity, slot: 'Q' | 'W' | 'E' | 'R'): boolean {
  if (champ.skillPoints <= 0) return false;
  const rank = champ.abilityRanks[slot];
  if (slot === 'R') {
    const maxRankByLevel = champ.level >= 16 ? 3 : champ.level >= 11 ? 2 : champ.level >= 6 ? 1 : 0;
    return rank < maxRankByLevel;
  }
  const maxRankByLevel = Math.min(5, Math.ceil(champ.level / 2));
  return rank < maxRankByLevel;
}

export function getMultiKillText(count: number): string | null {
  switch (count) {
    case 2:
      return 'DOUBLE KILL! 双杀！';
    case 3:
      return 'TRIPLE KILL! 三杀！';
    case 4:
      return 'QUADRA KILL! 四杀！';
    case 5:
      return 'PENTAKILL! 五杀！';
    default:
      return count > 5 ? 'LEGENDARY KILL!' : null;
  }
}
