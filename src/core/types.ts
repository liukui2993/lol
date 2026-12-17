export type Team = 'blue' | 'red';
export type Lane = 'top' | 'mid' | 'bot';
export type Role = 'top' | 'jungle' | 'mid' | 'adc' | 'support';
export type AbilitySlot = 'Q' | 'W' | 'E' | 'R';
export type SummonerSpellId = 'flash' | 'ignite' | 'heal';
export type DamageType = 'physical' | 'magic' | 'true';

export interface Vec2 {
  x: number;
  z: number;
}

export interface CombatStats {
  maxHp: number;
  hpRegen: number;
  maxMana: number;
  manaRegen: number;
  ad: number;
  ap: number;
  armor: number;
  mr: number;
  attackSpeed: number; // attacks per second
  attackRange: number;
  moveSpeed: number; // world units per second
  critChance: number; // 0..1
  lifesteal: number; // 0..1
  abilityHaste: number;
}

export interface AbilitySpec {
  slot: AbilitySlot;
  name: string;
  cnName: string;
  description: string;
  cooldown: number[]; // per rank (5 ranks for Q/W/E, 3 ranks for R)
  manaCost: number[];
  range: number;
  radius?: number;
  damageType: DamageType;
  targeting: 'self' | 'skillshot' | 'point' | 'unit_enemy' | 'unit_ally' | 'cone';
  color: string;
  icon: string;
}

export interface ChampionDefinition {
  id: string;
  name: string;
  cnName: string;
  title: string;
  role: Role;
  archetype: 'fighter' | 'tank' | 'assassin' | 'mage' | 'marksman' | 'support';
  attackType: 'melee' | 'ranged';
  projectileSpeed: number;
  projectileColor: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  weaponType: 'greatsword' | 'axe' | 'fists' | 'bandages' | 'orb' | 'staff' | 'gauntlet' | 'bow' | 'steamfist' | 'crescent';
  passiveName: string;
  passiveDesc: string;
  baseStats: CombatStats;
  perLevel: {
    maxHp: number;
    hpRegen: number;
    maxMana: number;
    manaRegen: number;
    ad: number;
    armor: number;
    mr: number;
    attackSpeed: number;
  };
  abilities: Record<AbilitySlot, AbilitySpec>;
  recommendedBuild: string[];
}

export interface ItemDefinition {
  id: string;
  name: string;
  cnName: string;
  cost: number;
  tier: 'starter' | 'boots' | 'basic' | 'legendary';
  category: 'ad' | 'ap' | 'tank' | 'as' | 'support' | 'boots';
  icon: string;
  color: string;
  description: string;
  stats: Partial<CombatStats>;
  passive?: 'spellblade' | 'sunfire' | 'ie_crit' | 'rabadon' | 'botrk' | 'ga' | 'grievous';
}

export interface StatusEffects {
  stunTimer: number;
  rootTimer: number;
  silenceTimer: number;
  charmTimer: number;
  charmTargetId: string | null;
  knockupTimer: number;
  slowTimer: number;
  slowAmount: number; // 0..0.85
  speedBoostTimer: number;
  speedBoostAmount: number; // 0..1.0
  asBoostTimer: number;
  asBoostAmount: number;
  shield: number;
  shieldTimer: number;
  damageReduction: number; // 0..0.5
  damageReductionTimer: number;
  garenQBuffTimer: number;
  garenETimer: number;
  amumuWActive: boolean;
  bleedStacks: number;
  bleedTimer: number;
  bleedSourceId: string | null;
  igniteTimer: number;
  igniteSourceId: string | null;
  luxPassiveTimer: number;
  ezrealWMarkTimer: number;
  ezrealPassiveStacks: number;
  ezrealPassiveTimer: number;
  leeQMarkTimer: number;
  leeQTargetId: string | null;
  ahriRCharges: number;
  ahriRWindowTimer: number;
  baronBuffTimer: number;
  dragonStacks: number;
  blueBuffTimer: number;
  redBuffTimer: number;
  gaCooldown: number;
}

export interface MoveCommand {
  type: 'move' | 'attack_move' | 'attack_target' | 'idle';
  targetPos?: Vec2;
  targetId?: string;
}

export interface ChampionEntity {
  kind: 'champion';
  id: string;
  defId: string;
  name: string;
  cnName: string;
  team: Team;
  role: Role;
  isPlayer: boolean;
  pos: Vec2;
  facing: number; // radians
  radius: number;
  alive: boolean;
  respawnTimer: number;
  level: number;
  xp: number;
  skillPoints: number;
  abilityRanks: Record<AbilitySlot, number>;
  abilityCooldowns: Record<AbilitySlot, number>;
  summonerSpells: [SummonerSpellId, SummonerSpellId];
  summonerCooldowns: [number, number];
  wardCharges: number;
  wardRechargeTimer: number;
  hp: number;
  mana: number;
  stats: CombatStats;
  gold: number;
  items: string[];
  kills: number;
  deaths: number;
  assists: number;
  cs: number;
  killStreak: number;
  multiKillCount: number;
  multiKillTimer: number;
  damageContributors: Record<string, number>; // attackerId -> lastHitTime
  lastCombatTime: number;
  attackCooldown: number;
  attackAnimTimer: number;
  castAnimTimer: number;
  walkCycle: number;
  dashState: {
    startPos: Vec2;
    endPos: Vec2;
    elapsed: number;
    duration: number;
    onArrive?: string;
    targetId?: string;
  } | null;
  recallTimer: number; // >0 while channeling recall
  command: MoveCommand;
  effects: StatusEffects;
  aiState: string;
  aiFocusTargetId: string | null;
  aiDecisionTimer: number;
}

export type MinionType = 'melee' | 'caster' | 'cannon' | 'super';

export interface MinionEntity {
  kind: 'minion';
  id: string;
  team: Team;
  lane: Lane;
  minionType: MinionType;
  pos: Vec2;
  facing: number;
  radius: number;
  hp: number;
  maxHp: number;
  ad: number;
  armor: number;
  attackRange: number;
  attackSpeed: number;
  moveSpeed: number;
  goldReward: number;
  xpReward: number;
  waypointIndex: number;
  attackCooldown: number;
  attackAnimTimer: number;
  targetId: string | null;
  alive: boolean;
}

export type TurretTier = 'outer' | 'inner' | 'inhibitor' | 'nexus';

export interface TurretEntity {
  kind: 'turret';
  id: string;
  team: Team;
  lane: Lane | 'base';
  tier: TurretTier;
  pos: Vec2;
  radius: number;
  hp: number;
  maxHp: number;
  ad: number;
  armor: number;
  attackRange: number;
  attackCooldown: number;
  targetId: string | null;
  consecutiveHits: number; // authentic ramping damage vs champions
  requiresDestroyed: string[];
  alive: boolean;
  goldReward: number;
}

export interface InhibitorEntity {
  kind: 'inhibitor';
  id: string;
  team: Team;
  lane: Lane;
  pos: Vec2;
  radius: number;
  hp: number;
  maxHp: number;
  requiresDestroyed: string[];
  alive: boolean;
  respawnTimer: number;
}

export interface NexusEntity {
  kind: 'nexus';
  id: string;
  team: Team;
  pos: Vec2;
  radius: number;
  hp: number;
  maxHp: number;
  requiresDestroyed: string[];
  alive: boolean;
}

export type MonsterType = 'blue_buff' | 'red_buff' | 'wolves' | 'raptors' | 'dragon' | 'baron';

export interface MonsterEntity {
  kind: 'monster';
  id: string;
  monsterType: MonsterType;
  name: string;
  cnName: string;
  homePos: Vec2;
  pos: Vec2;
  facing: number;
  radius: number;
  hp: number;
  maxHp: number;
  ad: number;
  armor: number;
  attackRange: number;
  moveSpeed: number;
  goldReward: number;
  xpReward: number;
  respawnDuration: number;
  respawnTimer: number;
  attackCooldown: number;
  aggroTargetId: string | null;
  alive: boolean;
}

export interface WardEntity {
  id: string;
  team: Team;
  ownerId: string;
  pos: Vec2;
  visionRange: number;
  remainingTime: number;
}

export interface ProjectileEntity {
  id: string;
  sourceId: string;
  sourceKind: 'champion' | 'minion' | 'turret';
  team: Team;
  pos: Vec2;
  startPos: Vec2;
  dir: Vec2;
  speed: number;
  maxRange: number;
  traveled: number;
  radius: number;
  color: string;
  homingTargetId?: string;
  damage: number;
  damageType: DamageType;
  pierceCount: number; // 0 = stops on first hit, >0 = pierces up to N targets, -1 = infinite
  hitIds: string[];
  isAutoAttack: boolean;
  isCrit?: boolean;
  abilityTag?: string;
  returning?: boolean;
  alive: boolean;
}

export interface GroundZoneEntity {
  id: string;
  sourceId: string;
  team: Team;
  pos: Vec2;
  radius: number;
  remaining: number;
  duration: number;
  tickInterval: number;
  tickAccum: number;
  color: string;
  tag: 'lux_e' | 'soraka_q' | 'soraka_e' | 'garen_r' | 'lux_r' | 'amumu_r' | 'blitz_r' | 'darius_q' | 'recall';
  dir?: Vec2;
  length?: number;
  damage: number;
  damageType: DamageType;
  triggered: boolean;
}

export interface VfxEvent {
  id: number;
  type:
    | 'hit_spark'
    | 'level_up'
    | 'gold_pop'
    | 'damage_number'
    | 'heal_ring'
    | 'ring_burst'
    | 'laser_beam'
    | 'sword_drop'
    | 'flash_blink'
    | 'hook_chain'
    | 'death_burst'
    | 'recall_complete'
    | 'click_marker';
  pos: Vec2;
  endPos?: Vec2;
  color: string;
  radius?: number;
  text?: string;
  ttl: number;
  maxTtl: number;
}

export interface AudioEvent {
  type:
    | 'auto_melee'
    | 'auto_ranged'
    | 'ability_cast'
    | 'ultimate'
    | 'hit_impact'
    | 'turret_shot'
    | 'turret_alert'
    | 'gold'
    | 'level_up'
    | 'kill'
    | 'turret_destroyed'
    | 'recall'
    | 'flash'
    | 'victory'
    | 'defeat';
  pos?: Vec2;
  volume?: number;
}

export interface Announcement {
  id: number;
  text: string;
  subtext?: string;
  color: string;
  ttl: number;
}

export interface KillFeedEntry {
  id: number;
  killerName: string;
  killerTeam: Team;
  victimName: string;
  victimTeam: Team;
  time: number;
}

export type CombatEntity =
  | ChampionEntity
  | MinionEntity
  | TurretEntity
  | InhibitorEntity
  | NexusEntity
  | MonsterEntity;

export interface WallObstacle {
  id: string;
  x: number;
  z: number;
  radius: number;
  height: number;
}

export interface BrushZone {
  id: string;
  x: number;
  z: number;
  rx: number;
  rz: number;
}

export interface MatchConfig {
  playerChampionId: string;
  playerRole: Role;
  playerTeam: Team;
  summonerSpells: [SummonerSpellId, SummonerSpellId];
  botDifficulty: 'normal' | 'hard';
}
