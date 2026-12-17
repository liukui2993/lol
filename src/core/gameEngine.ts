import {
  AbilitySlot,
  Announcement,
  AudioEvent,
  ChampionEntity,
  CombatEntity,
  DamageType,
  GroundZoneEntity,
  InhibitorEntity,
  KillFeedEntry,
  Lane,
  MatchConfig,
  MinionEntity,
  MinionType,
  MonsterEntity,
  NexusEntity,
  ProjectileEntity,
  Role,
  SummonerSpellId,
  Team,
  TrapEntity,
  TurretEntity,
  Vec2,
  VfxEvent,
  WardEntity,
  WindWallEntity,
} from './types';
import { CHAMPIONS_BY_ID, ROLE_PAIRS } from './champions';
import { ITEMS_BY_ID } from './items';
import {
  calculateMitigatedDamage,
  canLevelAbility,
  createDefaultEffects,
  getMultiKillText,
  grantXp,
  hasItemPassive,
  isHardCCed,
  isImmobilized,
  recomputeChampionStats,
} from './combat';
import {
  createInitialInhibitors,
  createInitialMonsters,
  createInitialNexuses,
  createInitialTurrets,
  FOUNTAINS,
  getBrushAt,
  isInFountain,
  LANE_WAYPOINTS,
  resolveMapCollision,
  steerAroundWalls,
} from './mapData';
import { FogOfWar, VisionSource } from './fogOfWar';
import { angleBetween, dirBetween, dist, lerpVec2, pointToSegmentDist } from './math';
import { AbilityContext, applyBleed, castChampionAbility, castSummonerSpell } from './abilities';

const ALL_ROLES: Role[] = ['top', 'jungle', 'mid', 'adc', 'support'];

export class GameEngine {
  config: MatchConfig;
  time = 0;
  winner: Team | null = null;
  firstBloodTaken = false;
  teamKills: Record<Team, number> = { blue: 0, red: 0 };
  teamDragons: Record<Team, number> = { blue: 0, red: 0 };
  teamTurretsDestroyed: Record<Team, number> = { blue: 0, red: 0 };

  champions: ChampionEntity[] = [];
  minions: MinionEntity[] = [];
  turrets: TurretEntity[] = [];
  inhibitors: InhibitorEntity[] = [];
  nexuses: NexusEntity[] = [];
  monsters: MonsterEntity[] = [];
  wards: WardEntity[] = [];
  windWalls: WindWallEntity[] = [];
  traps: TrapEntity[] = [];
  projectiles: ProjectileEntity[] = [];
  groundZones: GroundZoneEntity[] = [];

  fog = new FogOfWar();
  vfxEvents: VfxEvent[] = [];
  audioQueue: AudioEvent[] = [];
  announcements: Announcement[] = [];
  killFeed: KillFeedEntry[] = [];

  private nextId = 1;
  private waveCount = 0;
  private nextWaveTime = 8; // fast first wave so action starts promptly
  private passiveGoldAccum = 0;
  private sunfireTickAccum = 0;
  private fogUpdateAccum = 0;
  private botUpdater?: (engine: GameEngine, dt: number) => void;

  constructor(config: MatchConfig, botUpdater?: (engine: GameEngine, dt: number) => void) {
    this.config = config;
    this.botUpdater = botUpdater;
    this.turrets = createInitialTurrets();
    this.inhibitors = createInitialInhibitors();
    this.nexuses = createInitialNexuses();
    this.monsters = createInitialMonsters();
    this.spawnTenChampions();
    this.updateFog();
    this.pushAnnouncement('WELCOME TO SUMMONER\'S RIFT!', '欢迎来到召唤师峡谷 · 5v5 全自动单机对决', '#f59e0b', 4.5);
  }

  setBotUpdater(fn: (engine: GameEngine, dt: number) => void): void {
    this.botUpdater = fn;
  }

  getPlayer(): ChampionEntity {
    return this.champions.find((c) => c.isPlayer) ?? this.champions[0];
  }

  private spawnTenChampions(): void {
    const used = new Set<string>([this.config.playerChampionId]);

    const pickForRole = (role: Role): string => {
      const pair = ROLE_PAIRS[role];
      for (const id of pair) {
        if (!used.has(id)) {
          used.add(id);
          return id;
        }
      }
      // Fallback: any unused champion
      for (const id of Object.keys(CHAMPIONS_BY_ID)) {
        if (!used.has(id)) {
          used.add(id);
          return id;
        }
      }
      return pair[0];
    };

    const spawnOffsets: Vec2[] = [
      { x: -3.0, z: -2.0 },
      { x: -1.5, z: 2.5 },
      { x: 0, z: 0 },
      { x: 2.2, z: -1.8 },
      { x: 2.8, z: 2.2 },
    ];

    const teams: Team[] = ['blue', 'red'];
    for (const team of teams) {
      ALL_ROLES.forEach((role, idx) => {
        const isPlayer = team === this.config.playerTeam && role === this.config.playerRole;
        const defId = isPlayer ? this.config.playerChampionId : pickForRole(role);
        const def = CHAMPIONS_BY_ID[defId];
        const fountain = FOUNTAINS[team].pos;
        const offset = spawnOffsets[idx];
        const spawnPos = resolveMapCollision(
          { x: fountain.x + offset.x, z: fountain.z + offset.z },
          1.15,
        );

        const defaultBotSpells: [SummonerSpellId, SummonerSpellId] =
          role === 'adc' || role === 'support' ? ['flash', 'heal'] : ['flash', 'ignite'];

        const champ: ChampionEntity = {
          kind: 'champion',
          id: `${team}_${role}_${def.id}`,
          defId: def.id,
          name: def.name,
          cnName: def.cnName,
          team,
          role,
          isPlayer,
          pos: spawnPos,
          facing: team === 'blue' ? Math.PI * 0.25 : -Math.PI * 0.75,
          radius: 1.15,
          alive: true,
          respawnTimer: 0,
          level: 1,
          xp: 0,
          skillPoints: 1,
          abilityRanks: { Q: 0, W: 0, E: 0, R: 0 },
          abilityCooldowns: { Q: 0, W: 0, E: 0, R: 0 },
          summonerSpells: isPlayer ? [...this.config.summonerSpells] : defaultBotSpells,
          summonerCooldowns: [0, 0],
          wardCharges: 1,
          wardRechargeTimer: 0,
          hp: def.baseStats.maxHp,
          mana: def.baseStats.maxMana,
          stats: { ...def.baseStats },
          gold: 500,
          items: [],
          kills: 0,
          deaths: 0,
          assists: 0,
          cs: 0,
          killStreak: 0,
          multiKillCount: 0,
          multiKillTimer: 0,
          damageContributors: {},
          lastCombatTime: -20,
          attackCooldown: 0,
          attackAnimTimer: 0,
          castAnimTimer: 0,
          walkCycle: 0,
          dashState: null,
          recallTimer: 0,
          command: { type: 'idle' },
          effects: createDefaultEffects(),
          aiState: 'laning',
          aiFocusTargetId: null,
          aiDecisionTimer: 0,
        };

        // Give everyone their Q at level 1 automatically (player still has 0 points spent or starts with Q ready)
        champ.abilityRanks.Q = 1;
        champ.skillPoints = 0;

        recomputeChampionStats(champ);
        champ.hp = champ.stats.maxHp;
        champ.mana = champ.stats.maxMana;
        this.champions.push(champ);
      });
    }
  }

  // ==================== PLAYER & BOT ACTIONS ====================

  issueMove(champ: ChampionEntity, targetPos: Vec2, showMarker = false): void {
    if (!champ.alive) return;
    champ.recallTimer = 0;
    champ.command = { type: 'move', targetPos: { ...targetPos } };
    if (showMarker) {
      this.emitVfx('click_marker', targetPos, '#22c55e', { radius: 1.4, ttl: 0.45 });
    }
  }

  issueAttackMove(champ: ChampionEntity, targetPos: Vec2, showMarker = false): void {
    if (!champ.alive) return;
    champ.recallTimer = 0;
    champ.command = { type: 'attack_move', targetPos: { ...targetPos } };
    if (showMarker) {
      this.emitVfx('click_marker', targetPos, '#ef4444', { radius: 1.5, ttl: 0.45 });
    }
  }

  issueAttackTarget(champ: ChampionEntity, targetId: string, showMarker = false): void {
    if (!champ.alive) return;
    champ.recallTimer = 0;
    champ.command = { type: 'attack_target', targetId };
    const tgt = this.findEntityById(targetId);
    if (showMarker && tgt) {
      this.emitVfx('click_marker', tgt.pos, '#ef4444', { radius: 1.6, ttl: 0.4 });
    }
  }

  issueStop(champ: ChampionEntity): void {
    champ.command = { type: 'idle' };
  }

  startRecall(champ: ChampionEntity): boolean {
    if (!champ.alive || champ.recallTimer > 0 || isHardCCed(champ.effects)) return false;
    champ.command = { type: 'idle' };
    champ.recallTimer = 4.0;
    this.emitAudio('recall', champ.pos, 0.65);
    return true;
  }

  levelUpAbility(champ: ChampionEntity, slot: AbilitySlot): boolean {
    if (!canLevelAbility(champ, slot)) return false;
    champ.abilityRanks[slot] += 1;
    champ.skillPoints -= 1;
    return true;
  }

  buyItem(champ: ChampionEntity, itemId: string): boolean {
    const item = ITEMS_BY_ID[itemId];
    if (!item) return false;
    if (!isInFountain(champ.pos, champ.team) && champ.alive) return false;
    if (champ.gold < item.cost) return false;
    if (champ.items.length >= 6) return false;
    // Prevent duplicate boots
    if (item.tier === 'boots' && champ.items.some((id) => ITEMS_BY_ID[id]?.tier === 'boots')) {
      return false;
    }
    champ.gold -= item.cost;
    champ.items.push(item.id);
    const prevMaxHp = champ.stats.maxHp;
    recomputeChampionStats(champ);
    if (champ.stats.maxHp > prevMaxHp) {
      champ.hp += champ.stats.maxHp - prevMaxHp;
    }
    this.emitAudio('gold', champ.pos, 0.55);
    return true;
  }

  sellItem(champ: ChampionEntity, slotIndex: number): boolean {
    if (!isInFountain(champ.pos, champ.team) && champ.alive) return false;
    const itemId = champ.items[slotIndex];
    if (!itemId) return false;
    const item = ITEMS_BY_ID[itemId];
    champ.items.splice(slotIndex, 1);
    champ.gold += Math.round((item?.cost ?? 0) * 0.7);
    recomputeChampionStats(champ);
    this.emitAudio('gold', champ.pos, 0.5);
    return true;
  }

  castAbility(champ: ChampionEntity, slot: AbilitySlot, targetPos: Vec2, targetId?: string): boolean {
    return castChampionAbility(this.createAbilityContext(), champ, slot, targetPos, targetId);
  }

  castSummoner(champ: ChampionEntity, index: 0 | 1, targetPos: Vec2, targetId?: string): boolean {
    return castSummonerSpell(this.createAbilityContext(), champ, index, targetPos, targetId);
  }

  placeTrinketWard(champ: ChampionEntity, targetPos: Vec2): boolean {
    if (!champ.alive || champ.wardCharges <= 0) return false;
    const d = dist(champ.pos, targetPos);
    const dest = d <= 12 ? targetPos : {
      x: champ.pos.x + dirBetween(champ.pos, targetPos).x * 12,
      z: champ.pos.z + dirBetween(champ.pos, targetPos).z * 12,
    };
    champ.wardCharges -= 1;
    this.placeWard(champ, dest, 18, 75);
    return true;
  }

  placeWard(owner: ChampionEntity, pos: Vec2, range = 18, duration = 75): void {
    const cleanPos = resolveMapCollision(pos, 0.5);
    this.wards.push({
      id: `ward_${this.nextId++}`,
      team: owner.team,
      ownerId: owner.id,
      pos: cleanPos,
      visionRange: range,
      remainingTime: duration,
    });
    this.emitVfx('ring_burst', cleanPos, '#38bdf8', { radius: 2.0, ttl: 0.4 });
  }

  // ==================== MAIN SIMULATION STEP ====================

  step(dt: number): void {
    if (this.winner) {
      this.updateVfxAndAnnouncements(dt);
      return;
    }

    const clampedDt = Math.min(dt, 0.05);
    this.time += clampedDt;

    // 1. Passive gold (+2.4/s -> feels crisp for 15-20 min single-player matches)
    this.passiveGoldAccum += clampedDt;
    if (this.passiveGoldAccum >= 1.0) {
      this.passiveGoldAccum -= 1.0;
      for (const c of this.champions) {
        c.gold += 3;
      }
    }

    // 2. Minion waves every 30s
    if (this.time >= this.nextWaveTime) {
      this.spawnMinionWaves();
      this.nextWaveTime += 30;
    }

    // 3. Bot AI decisions
    if (this.botUpdater) {
      this.botUpdater(this, clampedDt);
    }

    // 4. Update all entities
    this.updateChampions(clampedDt);
    this.updateMinions(clampedDt);
    this.updateTurrets(clampedDt);
    this.updateInhibitors(clampedDt);
    this.updateMonsters(clampedDt);
    this.updateProjectiles(clampedDt);
    this.updateGroundZones(clampedDt);
    this.updateWindWallsAndTraps(clampedDt);
    this.updateWards(clampedDt);

    // 5. Periodic Fog of War refresh (10 Hz is super fast and responsive)
    this.fogUpdateAccum += clampedDt;
    if (this.fogUpdateAccum >= 0.1) {
      this.fogUpdateAccum = 0;
      this.updateFog();
    }

    // 6. VFX & announcements decay
    this.updateVfxAndAnnouncements(clampedDt);
  }

  private spawnMinionWaves(): void {
    this.waveCount += 1;
    const isCannonWave = this.waveCount % 3 === 0;
    const lanes: Lane[] = ['top', 'mid', 'bot'];
    const teams: Team[] = ['blue', 'red'];
    const minuteScale = 1 + Math.floor(this.time / 120) * 0.1;

    for (const team of teams) {
      const enemyTeam: Team = team === 'blue' ? 'red' : 'blue';
      for (const lane of lanes) {
        const enemyInhib = this.inhibitors.find((i) => i.team === enemyTeam && i.lane === lane);
        const spawnSuper = enemyInhib ? !enemyInhib.alive : false;

        const wps = LANE_WAYPOINTS[lane];
        const baseSpawn = team === 'blue' ? wps[0] : wps[wps.length - 1];
        const waveTypes: MinionType[] = ['melee', 'melee', 'melee', 'caster', 'caster', 'caster'];
        if (spawnSuper) {
          waveTypes.unshift('super');
        } else if (isCannonWave) {
          waveTypes.push('cannon');
        }

        waveTypes.forEach((mType, i) => {
          const angle = (i / waveTypes.length) * Math.PI * 2;
          const jitter = 1.4 + (i % 2) * 0.7;
          const pos = resolveMapCollision(
            { x: baseSpawn.x + Math.cos(angle) * jitter, z: baseSpawn.z + Math.sin(angle) * jitter },
            0.75,
          );
          const hpBase = mType === 'super' ? 1450 : mType === 'cannon' ? 760 : mType === 'melee' ? 430 : 285;
          const adBase = mType === 'super' ? 115 : mType === 'cannon' ? 42 : mType === 'melee' ? 16 : 24;
          const goldBase = mType === 'super' ? 75 : mType === 'cannon' ? 65 : mType === 'melee' ? 24 : 18;
          const xpBase = mType === 'super' ? 95 : mType === 'cannon' ? 85 : mType === 'melee' ? 58 : 34;

          this.minions.push({
            kind: 'minion',
            id: `min_${this.nextId++}`,
            team,
            lane,
            minionType: mType,
            pos,
            facing: team === 'blue' ? 0 : Math.PI,
            radius: mType === 'super' ? 1.15 : mType === 'cannon' ? 0.95 : 0.72,
            hp: Math.round(hpBase * minuteScale),
            maxHp: Math.round(hpBase * minuteScale),
            ad: Math.round(adBase * minuteScale),
            armor: mType === 'super' ? 45 : mType === 'cannon' ? 16 : 4,
            attackRange: mType === 'caster' ? 6.8 : mType === 'cannon' ? 5.6 : 2.1,
            attackSpeed: mType === 'caster' ? 0.8 : 0.95,
            moveSpeed: 5.5,
            goldReward: goldBase,
            xpReward: xpBase,
            waypointIndex: team === 'blue' ? 1 : wps.length - 2,
            attackCooldown: 0,
            attackAnimTimer: 0,
            targetId: null,
            alive: true,
          });
        });
      }
    }
  }

  private updateChampions(dt: number): void {
    this.sunfireTickAccum += dt;
    const runAuraTick = this.sunfireTickAccum >= 0.5;
    if (runAuraTick) this.sunfireTickAccum = 0;

    for (const c of this.champions) {
      // Respawn countdown
      if (!c.alive) {
        c.respawnTimer -= dt;
        if (c.respawnTimer <= 0) {
          c.alive = true;
          c.pos = { ...FOUNTAINS[c.team].pos };
          recomputeChampionStats(c);
          c.hp = c.stats.maxHp;
          c.mana = c.stats.maxMana;
          c.effects = createDefaultEffects();
          c.command = { type: 'idle' };
          c.dashState = null;
          c.recallTimer = 0;
          this.emitVfx('level_up', c.pos, '#38bdf8', { radius: 2.5, ttl: 0.6 });
        }
        continue;
      }

      // Tick timers & cooldowns
      for (const slot of ['Q', 'W', 'E', 'R'] as AbilitySlot[]) {
        if (c.abilityCooldowns[slot] > 0) c.abilityCooldowns[slot] = Math.max(0, c.abilityCooldowns[slot] - dt);
      }
      for (let i = 0; i < 2; i++) {
        if (c.summonerCooldowns[i] > 0) c.summonerCooldowns[i] = Math.max(0, c.summonerCooldowns[i] - dt);
      }
      if (c.attackCooldown > 0) c.attackCooldown = Math.max(0, c.attackCooldown - dt);
      if (c.attackAnimTimer > 0) c.attackAnimTimer = Math.max(0, c.attackAnimTimer - dt);
      if (c.castAnimTimer > 0) c.castAnimTimer = Math.max(0, c.castAnimTimer - dt);
      if (c.multiKillTimer > 0) {
        c.multiKillTimer -= dt;
        if (c.multiKillTimer <= 0) c.multiKillCount = 0;
      }
      if (c.wardCharges < 2) {
        c.wardRechargeTimer += dt;
        if (c.wardRechargeTimer >= 75) {
          c.wardRechargeTimer = 0;
          c.wardCharges += 1;
        }
      }

      // Tick status effects
      this.tickChampionEffects(c, dt, runAuraTick);

      // Recompute dynamic stats (slows, speed boosts, buffs)
      recomputeChampionStats(c);

      // Natural regen + Fountain fast heal
      if (isInFountain(c.pos, c.team)) {
        c.hp = Math.min(c.stats.maxHp, c.hp + c.stats.maxHp * 0.14 * dt);
        c.mana = Math.min(c.stats.maxMana, c.mana + c.stats.maxMana * 0.16 * dt);
      } else {
        let hpRegen = c.stats.hpRegen;
        // Garen passive: out of combat 6s -> massive HP regen
        if (c.defId === 'garen' && this.time - c.lastCombatTime >= 6.0) {
          hpRegen += c.stats.maxHp * 0.025;
        }
        c.hp = Math.min(c.stats.maxHp, c.hp + hpRegen * dt);
        c.mana = Math.min(c.stats.maxMana, c.mana + c.stats.manaRegen * dt);
      }

      // Enemy fountain defense laser!
      const enemyTeam: Team = c.team === 'blue' ? 'red' : 'blue';
      if (isInFountain(c.pos, enemyTeam)) {
        c.hp -= 500 * dt;
        if (c.hp <= 0) {
          this.handleChampionDeath(c, null);
          continue;
        }
      }

      // Active Dash movement
      if (c.dashState) {
        c.dashState.elapsed += dt;
        const t = c.dashState.elapsed / c.dashState.duration;
        c.pos = resolveMapCollision(lerpVec2(c.dashState.startPos, c.dashState.endPos, t), c.radius);
        if (t >= 1) {
          const onArrive = c.dashState.onArrive;
          const arrTargetId = c.dashState.targetId;
          c.dashState = null;
          if (onArrive === 'lee_q2' && arrTargetId) {
            const tgt = this.findEntityById(arrTargetId);
            if (tgt && tgt.alive) {
              const targetMaxHp = tgt.kind === 'champion' ? tgt.stats.maxHp : tgt.maxHp;
              const missing = Math.max(0, targetMaxHp - tgt.hp);
              this.applyDamage(c, tgt, 80 + c.abilityRanks.Q * 35 + c.stats.ad * 0.9 + missing * 0.1, 'physical');
              this.emitVfx('hit_spark', tgt.pos, '#38bdf8', { radius: 2.5, ttl: 0.35 });
            }
          } else if (onArrive === 'malphite_r') {
            const enemies = this.getHostileTargets(c.team, false);
            const r = 5.6;
            const dmg = 230 + c.abilityRanks.R * 125 + c.stats.ap * 0.9;
            for (const e of enemies) {
              if (dist(c.pos, e.pos) <= r + e.radius) {
                this.applyDamage(c, e, dmg, 'magic');
                if (e.kind === 'champion') {
                  e.effects.knockupTimer = Math.max(e.effects.knockupTimer, 1.5);
                }
              }
            }
            this.emitVfx('explosion', c.pos, '#f97316', { radius: r, ttl: 0.8 });
            this.emitAudio('explosion', c.pos, 0.95);
          }
        }
        continue;
      }

      // Recall channeling
      if (c.recallTimer > 0) {
        c.recallTimer -= dt;
        if (c.recallTimer <= 0) {
          c.pos = { ...FOUNTAINS[c.team].pos };
          this.emitVfx('recall_complete', c.pos, '#38bdf8', { radius: 3.2, ttl: 0.65 });
          c.command = { type: 'idle' };
        }
        continue;
      }

      // Charm forces walking slowly toward charmer
      if (c.effects.charmTimer > 0 && c.effects.charmTargetId) {
        const charmer = this.findEntityById(c.effects.charmTargetId);
        if (charmer && charmer.alive) {
          const d = dirBetween(c.pos, charmer.pos);
          c.pos = resolveMapCollision(
            { x: c.pos.x + d.x * c.stats.moveSpeed * 0.45 * dt, z: c.pos.z + d.z * c.stats.moveSpeed * 0.45 * dt },
            c.radius,
          );
          c.facing = angleBetween(c.pos, charmer.pos);
        }
        continue;
      }

      if (isHardCCed(c.effects)) continue;

      // Execute Move / Attack command
      this.processChampionCommand(c, dt);
    }
  }

  private tickChampionEffects(c: ChampionEntity, dt: number, runAuraTick: boolean): void {
    const e = c.effects;
    if (e.stunTimer > 0) e.stunTimer = Math.max(0, e.stunTimer - dt);
    if (e.rootTimer > 0) e.rootTimer = Math.max(0, e.rootTimer - dt);
    if (e.silenceTimer > 0) e.silenceTimer = Math.max(0, e.silenceTimer - dt);
    if (e.charmTimer > 0) {
      e.charmTimer = Math.max(0, e.charmTimer - dt);
      if (e.charmTimer <= 0) e.charmTargetId = null;
    }
    if (e.knockupTimer > 0) e.knockupTimer = Math.max(0, e.knockupTimer - dt);
    if (e.slowTimer > 0) {
      e.slowTimer = Math.max(0, e.slowTimer - dt);
      if (e.slowTimer <= 0) e.slowAmount = 0;
    }
    if (e.speedBoostTimer > 0) {
      e.speedBoostTimer = Math.max(0, e.speedBoostTimer - dt);
      if (e.speedBoostTimer <= 0) e.speedBoostAmount = 0;
    }
    if (e.asBoostTimer > 0) {
      e.asBoostTimer = Math.max(0, e.asBoostTimer - dt);
      if (e.asBoostTimer <= 0) e.asBoostAmount = 0;
    }
    if (e.shieldTimer > 0) {
      e.shieldTimer = Math.max(0, e.shieldTimer - dt);
      if (e.shieldTimer <= 0) e.shield = 0;
    }
    if (e.damageReductionTimer > 0) {
      e.damageReductionTimer = Math.max(0, e.damageReductionTimer - dt);
      if (e.damageReductionTimer <= 0) e.damageReduction = 0;
    }
    if (e.garenQBuffTimer > 0) e.garenQBuffTimer = Math.max(0, e.garenQBuffTimer - dt);
    if (e.luxPassiveTimer > 0) e.luxPassiveTimer = Math.max(0, e.luxPassiveTimer - dt);
    if (e.ezrealWMarkTimer > 0) e.ezrealWMarkTimer = Math.max(0, e.ezrealWMarkTimer - dt);
    if (e.ezrealPassiveTimer > 0) {
      e.ezrealPassiveTimer = Math.max(0, e.ezrealPassiveTimer - dt);
      if (e.ezrealPassiveTimer <= 0) e.ezrealPassiveStacks = 0;
    }
    if (e.leeQMarkTimer > 0) {
      e.leeQMarkTimer = Math.max(0, e.leeQMarkTimer - dt);
      if (e.leeQMarkTimer <= 0) e.leeQTargetId = null;
    }
    if (e.ahriRWindowTimer > 0) {
      e.ahriRWindowTimer = Math.max(0, e.ahriRWindowTimer - dt);
      if (e.ahriRWindowTimer <= 0) e.ahriRCharges = 0;
    }
    if (e.yasuoQTimer > 0) {
      e.yasuoQTimer = Math.max(0, e.yasuoQTimer - dt);
      if (e.yasuoQTimer <= 0) e.yasuoQStacks = 0;
    }
    if (e.zedShadowTimer > 0) {
      e.zedShadowTimer = Math.max(0, e.zedShadowTimer - dt);
      if (e.zedShadowTimer <= 0) e.zedShadowPos = null;
    }
    if (e.zedMarkTimer > 0) {
      e.zedMarkTimer = Math.max(0, e.zedMarkTimer - dt);
      if (e.zedMarkTimer <= 0 && e.zedMarkSourceId) {
        const zed = this.champions.find((ch) => ch.id === e.zedMarkSourceId);
        const stored = e.zedMarkStoredDamage;
        e.zedMarkSourceId = null;
        e.zedMarkStoredDamage = 0;
        if (zed && c.alive) {
          const popDmg = zed.stats.ad + stored * (0.35 + zed.abilityRanks.R * 0.1);
          this.applyDamage(zed, c, popDmg, 'physical');
          this.emitVfx('explosion', c.pos, '#dc2626', { radius: 3.0, ttl: 0.65 });
          this.emitAudio('explosion', c.pos, 0.85);
        }
      }
    }
    if (e.vayneQBuffTimer > 0) e.vayneQBuffTimer = Math.max(0, e.vayneQBuffTimer - dt);
    if (e.vayneRTimer > 0) e.vayneRTimer = Math.max(0, e.vayneRTimer - dt);
    if (e.vayneStealthTimer > 0) e.vayneStealthTimer = Math.max(0, e.vayneStealthTimer - dt);
    if (e.threshQMarkTimer > 0) {
      e.threshQMarkTimer = Math.max(0, e.threshQMarkTimer - dt);
      if (e.threshQMarkTimer <= 0) e.threshQTargetId = null;
    }
    if (e.malphiteWTimer > 0) e.malphiteWTimer = Math.max(0, e.malphiteWTimer - dt);
    if (e.baronBuffTimer > 0) e.baronBuffTimer = Math.max(0, e.baronBuffTimer - dt);
    if (e.blueBuffTimer > 0) e.blueBuffTimer = Math.max(0, e.blueBuffTimer - dt);
    if (e.redBuffTimer > 0) e.redBuffTimer = Math.max(0, e.redBuffTimer - dt);
    if (e.gaCooldown > 0) e.gaCooldown = Math.max(0, e.gaCooldown - dt);

    // Malphite Granite Shield passive: 12% max HP shield after 7s out of combat
    if (c.defId === 'malphite' && this.time - c.lastCombatTime >= 7.0 && e.shield < c.stats.maxHp * 0.12) {
      e.shield = c.stats.maxHp * 0.12;
      e.shieldTimer = 10.0;
    }

    // Vayne Night Hunter passive: bonus move speed near enemy champions
    if (c.defId === 'vayne') {
      const nearEnemy = this.champions.some(
        (en) => en.alive && en.team !== c.team && dist(c.pos, en.pos) <= 18,
      );
      if (nearEnemy) {
        e.speedBoostTimer = Math.max(e.speedBoostTimer, 0.25);
        e.speedBoostAmount = Math.max(e.speedBoostAmount, 0.18);
      }
    }

    // Soraka passive: speed boost when near low-HP ally
    if (c.defId === 'soraka') {
      const hurtAlly = this.champions.some(
        (a) => a.alive && a.team === c.team && a.id !== c.id && a.hp / a.stats.maxHp < 0.45 && dist(c.pos, a.pos) < 22,
      );
      if (hurtAlly) {
        e.speedBoostTimer = Math.max(e.speedBoostTimer, 0.25);
        e.speedBoostAmount = Math.max(e.speedBoostAmount, 0.25);
      }
    }

    // Bleed DoT
    if (e.bleedTimer > 0 && e.bleedStacks > 0) {
      e.bleedTimer = Math.max(0, e.bleedTimer - dt);
      if (runAuraTick && e.bleedSourceId) {
        const src = this.champions.find((ch) => ch.id === e.bleedSourceId);
        if (src) {
          this.applyDamage(src, c, (12 + src.level * 2.5) * e.bleedStacks * 0.5, 'physical');
        }
      }
      if (e.bleedTimer <= 0) e.bleedStacks = 0;
    }

    // Ignite DoT
    if (e.igniteTimer > 0) {
      e.igniteTimer = Math.max(0, e.igniteTimer - dt);
      if (runAuraTick && e.igniteSourceId) {
        const src = this.champions.find((ch) => ch.id === e.igniteSourceId);
        if (src) {
          this.applyDamage(src, c, (18 + src.level * 5) * 0.5, 'true');
        }
      }
    }

    // Garen E spin
    if (e.garenETimer > 0) {
      e.garenETimer = Math.max(0, e.garenETimer - dt);
      if (runAuraTick) {
        const enemies = this.getHostileTargets(c.team, false);
        const dmg = 22 + c.abilityRanks.E * 14 + c.stats.ad * 0.42;
        for (const t of enemies) {
          if (dist(c.pos, t.pos) <= 4.5 + t.radius) {
            this.applyDamage(c, t, dmg, 'physical');
          }
        }
      }
    }

    // Amumu W toggle aura
    if (e.amumuWActive) {
      c.mana -= 7 * dt;
      if (c.mana <= 0) {
        c.mana = 0;
        e.amumuWActive = false;
      } else if (runAuraTick) {
        const enemies = this.getHostileTargets(c.team, false);
        for (const t of enemies) {
          if (dist(c.pos, t.pos) <= 4.6 + t.radius) {
            const maxHp = t.kind === 'champion' ? t.stats.maxHp : t.maxHp;
            this.applyDamage(c, t, 14 + c.abilityRanks.W * 6 + maxHp * 0.012 + c.stats.ap * 0.08, 'magic');
          }
        }
      }
    }

    // Sunfire Aegis aura
    if (runAuraTick && hasItemPassive(c, 'sunfire')) {
      const enemies = this.getHostileTargets(c.team, false);
      for (const t of enemies) {
        if (dist(c.pos, t.pos) <= 4.4 + t.radius) {
          this.applyDamage(c, t, 14 + c.level * 1.6, 'magic');
        }
      }
    }
  }

  private processChampionCommand(c: ChampionEntity, dt: number): void {
    const cmd = c.command;

    if (cmd.type === 'attack_target' && cmd.targetId) {
      const tgt = this.findEntityById(cmd.targetId);
      if (!tgt || !tgt.alive || !this.isTargetAttackableBy(tgt, c.team)) {
        c.command = { type: 'idle' };
        return;
      }
      const d = dist(c.pos, tgt.pos);
      if (d <= c.stats.attackRange + tgt.radius) {
        c.facing = angleBetween(c.pos, tgt.pos);
        if (c.attackCooldown <= 0 && c.effects.garenETimer <= 0) {
          this.performChampionAutoAttack(c, tgt);
        }
      } else if (!isImmobilized(c.effects)) {
        this.moveChampionToward(c, tgt.pos, dt);
      }
      return;
    }

    if (cmd.type === 'attack_move' && cmd.targetPos) {
      // Find nearest visible enemy in attack range + scan radius
      const hostile = this.findNearestAttackableEnemy(c, c.stats.attackRange + 5.0);
      if (hostile) {
        const d = dist(c.pos, hostile.pos);
        if (d <= c.stats.attackRange + hostile.radius) {
          c.facing = angleBetween(c.pos, hostile.pos);
          if (c.attackCooldown <= 0 && c.effects.garenETimer <= 0) {
            this.performChampionAutoAttack(c, hostile);
          }
          return;
        }
        if (!isImmobilized(c.effects)) {
          this.moveChampionToward(c, hostile.pos, dt);
        }
        return;
      }
      if (dist(c.pos, cmd.targetPos) <= 0.65) {
        c.command = { type: 'idle' };
      } else if (!isImmobilized(c.effects)) {
        this.moveChampionToward(c, cmd.targetPos, dt);
      }
      return;
    }

    if (cmd.type === 'move' && cmd.targetPos) {
      if (dist(c.pos, cmd.targetPos) <= 0.6) {
        c.command = { type: 'idle' };
      } else if (!isImmobilized(c.effects)) {
        this.moveChampionToward(c, cmd.targetPos, dt);
      }
      return;
    }

    // Idle auto-acquire nearby enemies in attack range (classic LOL auto-attack enabled)
    if (cmd.type === 'idle' && c.attackCooldown <= 0 && c.effects.garenETimer <= 0) {
      const nearby = this.findNearestAttackableEnemy(c, c.stats.attackRange + 0.5);
      if (nearby && dist(c.pos, nearby.pos) <= c.stats.attackRange + nearby.radius) {
        c.facing = angleBetween(c.pos, nearby.pos);
        this.performChampionAutoAttack(c, nearby);
      }
    }
  }

  private moveChampionToward(c: ChampionEntity, targetPos: Vec2, dt: number): void {
    const dir = steerAroundWalls(c.pos, targetPos, c.radius);
    const stepLen = Math.min(dist(c.pos, targetPos), c.stats.moveSpeed * dt);
    const nextPos = resolveMapCollision(
      { x: c.pos.x + dir.x * stepLen, z: c.pos.z + dir.z * stepLen },
      c.radius,
    );
    c.pos = nextPos;
    c.facing = angleBetween({ x: 0, z: 0 }, dir);
    c.walkCycle += dt * c.stats.moveSpeed * 1.4;
  }

  private performChampionAutoAttack(attacker: ChampionEntity, target: CombatEntity): void {
    const def = CHAMPIONS_BY_ID[attacker.defId];
    attacker.attackCooldown = 1 / attacker.stats.attackSpeed;
    attacker.attackAnimTimer = 0.25;
    attacker.lastCombatTime = this.time;

    let dmg = attacker.stats.ad;
    const isCrit = Math.random() < attacker.stats.critChance;
    if (isCrit) {
      dmg *= hasItemPassive(attacker, 'ie_crit') ? 2.15 : 1.75;
    }

    // Garen Q empowered strike
    if (attacker.effects.garenQBuffTimer > 0) {
      attacker.effects.garenQBuffTimer = 0;
      dmg += 40 + attacker.abilityRanks.Q * 30 + attacker.stats.ad * 0.5;
      if (target.kind === 'champion') {
        target.effects.silenceTimer = Math.max(target.effects.silenceTimer, 1.5);
      }
      this.emitVfx('hit_spark', target.pos, '#fde047', { radius: 2.3, ttl: 0.35 });
    }

    // Ashe Q bonus & passive frost slow
    if (attacker.defId === 'ashe' && attacker.effects.asBoostTimer > 0) {
      dmg *= 1.2;
    }

    if (def.attackType === 'melee') {
      this.applyAutoAttackHitEffects(attacker, target, dmg, isCrit);
      this.emitAudio('auto_melee', attacker.pos, 0.45);
    } else {
      this.spawnProjectile({
        sourceId: attacker.id,
        sourceKind: 'champion',
        team: attacker.team,
        pos: { ...attacker.pos },
        startPos: { ...attacker.pos },
        dir: dirBetween(attacker.pos, target.pos),
        speed: def.projectileSpeed || 30,
        maxRange: attacker.stats.attackRange + 8,
        radius: 0.55,
        color: isCrit ? '#fbbf24' : def.projectileColor,
        homingTargetId: target.id,
        damage: dmg,
        damageType: 'physical',
        pierceCount: 0,
        isAutoAttack: true,
        isCrit,
      });
      this.emitAudio('auto_ranged', attacker.pos, 0.4);
    }
  }

  private applyAutoAttackHitEffects(
    attacker: ChampionEntity,
    target: CombatEntity,
    baseDamage: number,
    isCrit: boolean,
  ): void {
    let dmg = baseDamage;
    if (attacker.defId === 'ashe' && target.kind === 'champion' && target.effects.slowTimer > 0) {
      dmg *= 1.15;
    }
    if (attacker.defId === 'vayne' && attacker.effects.vayneQBuffTimer > 0) {
      attacker.effects.vayneQBuffTimer = 0;
      dmg *= 1.55 + attacker.abilityRanks.Q * 0.08;
    }
    if (attacker.defId === 'jinx' && attacker.effects.jinxRocketMode) {
      dmg *= 1.12;
    }

    const dealt = this.applyDamage(attacker, target, dmg, 'physical', true);

    // Jinx Fishbones rocket AoE splash!
    if (attacker.defId === 'jinx' && attacker.effects.jinxRocketMode) {
      const splashTargets = this.getHostileTargets(attacker.team, false);
      for (const st of splashTargets) {
        if (st.id !== target.id && dist(target.pos, st.pos) <= 3.6 + st.radius) {
          this.applyDamage(attacker, st, dmg * 0.8, 'physical', false);
        }
      }
      this.emitVfx('explosion', target.pos, '#f97316', { radius: 3.4, ttl: 0.35 });
    }

    // Malphite W molten cleave
    if (attacker.defId === 'malphite' && attacker.effects.malphiteWTimer > 0) {
      const cleaveTargets = this.getHostileTargets(attacker.team, false);
      for (const ct of cleaveTargets) {
        if (ct.id !== target.id && dist(target.pos, ct.pos) <= 3.8 + ct.radius) {
          this.applyDamage(attacker, ct, 30 + attacker.stats.armor * 0.28, 'physical', false);
        }
      }
      this.emitVfx('ring_burst', target.pos, '#fb923c', { radius: 3.2, ttl: 0.3 });
    }

    // Vayne W Silver Bolts 3-hit max-HP true damage!
    if (attacker.defId === 'vayne' && target.alive && (target.kind === 'champion' || target.kind === 'monster' || target.kind === 'minion')) {
      if (attacker.effects.vayneWTargetId === target.id) {
        attacker.effects.vayneWStacks += 1;
      } else {
        attacker.effects.vayneWTargetId = target.id;
        attacker.effects.vayneWStacks = 1;
      }
      if (attacker.effects.vayneWStacks >= 3) {
        attacker.effects.vayneWStacks = 0;
        const maxHp = target.kind === 'champion' ? target.stats.maxHp : target.maxHp;
        const pct = 0.065 + Math.max(1, attacker.abilityRanks.W) * 0.014;
        this.applyDamage(attacker, target, Math.max(55, maxHp * pct), 'true');
        this.emitVfx('ring_burst', target.pos, '#e2e8f0', { radius: 2.3, ttl: 0.38 });
      }
    }

    // Zed Contempt for the Weak passive (<50% HP)
    if (attacker.defId === 'zed' && target.alive && (target.kind === 'champion' || target.kind === 'monster')) {
      const maxHp = target.kind === 'champion' ? target.stats.maxHp : target.maxHp;
      if (target.hp / maxHp < 0.5) {
        this.applyDamage(attacker, target, maxHp * 0.08, 'magic');
        this.emitVfx('hit_spark', target.pos, '#ef4444', { radius: 2.0, ttl: 0.3 });
      }
    }

    // Lifesteal
    if (attacker.stats.lifesteal > 0 && dealt > 0) {
      this.healChampion(attacker, dealt * attacker.stats.lifesteal);
    }

    // Blade of the Ruined King passive
    if (hasItemPassive(attacker, 'botrk') && target.alive && target.kind !== 'turret' && target.kind !== 'inhibitor' && target.kind !== 'nexus') {
      this.applyDamage(attacker, target, Math.max(15, target.hp * 0.06), 'physical');
    }

    // Amumu passive true damage
    if (attacker.defId === 'amumu' && target.alive) {
      this.applyDamage(attacker, target, baseDamage * 0.12, 'true');
    }

    // Red Buff slow + burn
    if (attacker.effects.redBuffTimer > 0 && target.kind === 'champion') {
      target.effects.slowTimer = Math.max(target.effects.slowTimer, 1.5);
      target.effects.slowAmount = Math.max(target.effects.slowAmount, 0.22);
      this.applyDamage(attacker, target, 14 + attacker.level * 2, 'true');
    }

    // Champion passives & marks
    if (target.kind === 'champion' && target.alive) {
      if (attacker.defId === 'darius') applyBleed(target, attacker.id);
      if (attacker.defId === 'ashe') {
        target.effects.slowTimer = Math.max(target.effects.slowTimer, 1.8);
        target.effects.slowAmount = Math.max(target.effects.slowAmount, 0.24);
      }
      if (attacker.defId === 'lux' && target.effects.luxPassiveTimer > 0) {
        target.effects.luxPassiveTimer = 0;
        this.applyDamage(attacker, target, 35 + attacker.level * 12 + attacker.stats.ap * 0.25, 'magic');
        this.emitVfx('hit_spark', target.pos, '#fef08a', { radius: 2.0, ttl: 0.35 });
      }
      if (attacker.defId === 'ezreal' && target.effects.ezrealWMarkTimer > 0) {
        target.effects.ezrealWMarkTimer = 0;
        this.applyDamage(attacker, target, 90 + attacker.abilityRanks.W * 45 + attacker.stats.ap * 0.75 + attacker.stats.ad * 0.55, 'magic');
        this.emitVfx('ring_burst', target.pos, '#facc15', { radius: 2.5, ttl: 0.4 });
      }
    }

    if (isCrit) {
      this.emitVfx('hit_spark', target.pos, '#fbbf24', { radius: 1.6, ttl: 0.25 });
    }
  }

  private updateMinions(dt: number): void {
    for (let i = this.minions.length - 1; i >= 0; i--) {
      const m = this.minions[i];
      if (!m.alive) {
        this.minions.splice(i, 1);
        continue;
      }
      if (m.attackCooldown > 0) m.attackCooldown = Math.max(0, m.attackCooldown - dt);
      if (m.attackAnimTimer > 0) m.attackAnimTimer = Math.max(0, m.attackAnimTimer - dt);

      // Acquire enemy within aggro range (9.5 units)
      const target = this.findMinionTarget(m);
      if (target) {
        m.targetId = target.id;
        const d = dist(m.pos, target.pos);
        if (d <= m.attackRange + target.radius) {
          m.facing = angleBetween(m.pos, target.pos);
          if (m.attackCooldown <= 0) {
            m.attackCooldown = 1 / m.attackSpeed;
            m.attackAnimTimer = 0.22;
            if (m.attackRange > 3.0) {
              this.spawnProjectile({
                sourceId: m.id,
                sourceKind: 'minion',
                team: m.team,
                pos: { ...m.pos },
                startPos: { ...m.pos },
                dir: dirBetween(m.pos, target.pos),
                speed: 22,
                maxRange: m.attackRange + 5,
                radius: 0.4,
                color: m.team === 'blue' ? '#60a5fa' : '#f87171',
                homingTargetId: target.id,
                damage: m.ad,
                damageType: 'physical',
                pierceCount: 0,
                isAutoAttack: true,
              });
            } else {
              this.applyMinionOrTurretDamage(m, target, m.ad);
            }
          }
          continue;
        }
        // Chase target
        const dir = steerAroundWalls(m.pos, target.pos, m.radius);
        m.pos = resolveMapCollision(
          { x: m.pos.x + dir.x * m.moveSpeed * dt, z: m.pos.z + dir.z * m.moveSpeed * dt },
          m.radius,
        );
        m.facing = angleBetween({ x: 0, z: 0 }, dir);
        continue;
      }

      // March down lane waypoints
      const wps = LANE_WAYPOINTS[m.lane];
      const wp = wps[m.waypointIndex];
      if (!wp) continue;
      if (dist(m.pos, wp) < 3.0) {
        if (m.team === 'blue' && m.waypointIndex < wps.length - 1) m.waypointIndex += 1;
        else if (m.team === 'red' && m.waypointIndex > 0) m.waypointIndex -= 1;
      }
      const nextWp = wps[m.waypointIndex];
      const dir = steerAroundWalls(m.pos, nextWp, m.radius);
      m.pos = resolveMapCollision(
        { x: m.pos.x + dir.x * m.moveSpeed * dt, z: m.pos.z + dir.z * m.moveSpeed * dt },
        m.radius,
      );
      m.facing = angleBetween({ x: 0, z: 0 }, dir);
    }
  }

  private findMinionTarget(m: MinionEntity): CombatEntity | null {
    const aggroRange = 9.5;
    let best: CombatEntity | null = null;
    let bestScore = Infinity;

    // 1. Enemy minions
    for (const em of this.minions) {
      if (!em.alive || em.team === m.team) continue;
      const d = dist(m.pos, em.pos);
      if (d <= aggroRange && d < bestScore) {
        bestScore = d;
        best = em;
      }
    }
    if (best) return best;

    // 2. Attackable enemy structures (turrets / inhibitors / nexus)
    for (const s of [...this.turrets, ...this.inhibitors, ...this.nexuses]) {
      if (!s.alive || s.team === m.team || !this.isStructureVulnerable(s)) continue;
      const d = dist(m.pos, s.pos);
      if (d <= aggroRange + s.radius && d < bestScore) {
        bestScore = d;
        best = s;
      }
    }
    if (best) return best;

    // 3. Enemy champions
    for (const c of this.champions) {
      if (!c.alive || c.team === m.team) continue;
      const d = dist(m.pos, c.pos);
      if (d <= aggroRange && d < bestScore) {
        bestScore = d;
        best = c;
      }
    }
    return best;
  }

  /**
   * Authentic League of Legends Turret Aggro:
   * - Keep current target while alive and in range
   * - If an enemy champion damages an allied champion within turret range, immediately switch to that enemy champion!
   * - Otherwise prioritize Cannon/Super minions -> Melee -> Caster -> Enemy Champions
   */
  private triggerTurretChampionAggro(attacker: ChampionEntity, victim: ChampionEntity): void {
    for (const t of this.turrets) {
      if (!t.alive || t.team !== victim.team) continue;
      if (dist(t.pos, attacker.pos) <= t.attackRange + attacker.radius && dist(t.pos, victim.pos) <= t.attackRange + 3) {
        if (t.targetId !== attacker.id) {
          t.targetId = attacker.id;
          t.consecutiveHits = 0;
          if (attacker.isPlayer) {
            this.emitAudio('turret_alert', t.pos, 0.85);
          }
        }
      }
    }
  }

  private updateTurrets(dt: number): void {
    for (const t of this.turrets) {
      if (!t.alive) continue;
      if (t.attackCooldown > 0) t.attackCooldown = Math.max(0, t.attackCooldown - dt);

      // Validate current target
      let target: CombatEntity | null = t.targetId ? this.findEntityById(t.targetId) : null;
      if (!target || !target.alive || dist(t.pos, target.pos) > t.attackRange + target.radius) {
        t.targetId = null;
        t.consecutiveHits = 0;
        target = this.selectTurretTarget(t);
        if (target) {
          t.targetId = target.id;
          if (target.kind === 'champion' && target.isPlayer) {
            this.emitAudio('turret_alert', t.pos, 0.7);
          }
        }
      }

      if (target && t.attackCooldown <= 0) {
        t.attackCooldown = 1.15;
        let dmg = t.ad;
        if (target.kind === 'champion') {
          dmg *= 1 + Math.min(3, t.consecutiveHits) * 0.35; // authentic ramping turret damage!
          t.consecutiveHits += 1;
        }
        this.spawnProjectile({
          sourceId: t.id,
          sourceKind: 'turret',
          team: t.team,
          pos: { ...t.pos },
          startPos: { ...t.pos },
          dir: dirBetween(t.pos, target.pos),
          speed: 25,
          maxRange: t.attackRange + 10,
          radius: 0.75,
          color: t.team === 'blue' ? '#38bdf8' : '#ef4444',
          homingTargetId: target.id,
          damage: dmg,
          damageType: 'physical',
          pierceCount: 0,
          isAutoAttack: true,
        });
        this.emitAudio('turret_shot', t.pos, 0.55);
      }
    }
  }

  private selectTurretTarget(t: TurretEntity): CombatEntity | null {
    // Priority: Super/Cannon minion -> Melee/Caster minion -> Champion
    const minionsInRange = this.minions.filter(
      (m) => m.alive && m.team !== t.team && dist(t.pos, m.pos) <= t.attackRange + m.radius,
    );
    if (minionsInRange.length > 0) {
      const priority = (m: MinionEntity) =>
        m.minionType === 'super' ? 0 : m.minionType === 'cannon' ? 1 : m.minionType === 'melee' ? 2 : 3;
      minionsInRange.sort((a, b) => priority(a) - priority(b) || dist(t.pos, a.pos) - dist(t.pos, b.pos));
      return minionsInRange[0];
    }

    const champsInRange = this.champions.filter(
      (c) => c.alive && c.team !== t.team && dist(t.pos, c.pos) <= t.attackRange + c.radius,
    );
    if (champsInRange.length > 0) {
      champsInRange.sort((a, b) => dist(t.pos, a.pos) - dist(t.pos, b.pos));
      return champsInRange[0];
    }
    return null;
  }

  private updateInhibitors(dt: number): void {
    for (const inh of this.inhibitors) {
      if (!inh.alive) {
        inh.respawnTimer -= dt;
        if (inh.respawnTimer <= 0) {
          inh.alive = true;
          inh.hp = inh.maxHp;
          this.pushAnnouncement(
            `${inh.team === 'blue' ? '蓝方' : '红方'}高地水晶已重生！`,
            undefined,
            inh.team === 'blue' ? '#38bdf8' : '#f87171',
            3.5,
          );
        }
      } else if (inh.hp < inh.maxHp) {
        inh.hp = Math.min(inh.maxHp, inh.hp + 15 * dt);
      }
    }
  }

  private updateMonsters(dt: number): void {
    for (const m of this.monsters) {
      if (!m.alive) {
        m.respawnTimer -= dt;
        if (m.respawnTimer <= 0) {
          m.alive = true;
          m.hp = m.maxHp;
          m.pos = { ...m.homePos };
          m.aggroTargetId = null;
          if (m.monsterType === 'dragon' || m.monsterType === 'baron') {
            this.pushAnnouncement(`${m.cnName} 已刷新！`, '前往河道争夺战略资源', '#a855f7', 3.5);
          }
        }
        continue;
      }

      if (m.attackCooldown > 0) m.attackCooldown = Math.max(0, m.attackCooldown - dt);

      // Leash check: if too far from home or target gone, reset and heal
      const target = m.aggroTargetId ? this.champions.find((c) => c.id === m.aggroTargetId && c.alive) : null;
      if (!target || dist(m.pos, m.homePos) > 12 || dist(target.pos, m.homePos) > 14) {
        m.aggroTargetId = null;
        if (dist(m.pos, m.homePos) > 0.5 && m.moveSpeed > 0) {
          const d = dirBetween(m.pos, m.homePos);
          m.pos = { x: m.pos.x + d.x * m.moveSpeed * dt, z: m.pos.z + d.z * m.moveSpeed * dt };
        }
        if (m.hp < m.maxHp) {
          m.hp = Math.min(m.maxHp, m.hp + m.maxHp * 0.08 * dt);
        }
        continue;
      }

      const d = dist(m.pos, target.pos);
      m.facing = angleBetween(m.pos, target.pos);
      if (d <= m.attackRange + target.radius) {
        if (m.attackCooldown <= 0) {
          m.attackCooldown = m.monsterType === 'baron' ? 1.25 : 1.35;
          const dmg = calculateMitigatedDamage(m.ad, 'physical', target.stats.armor, target.stats.mr, target.effects.damageReduction);
          this.dealRawHpDamageToChampion(target, dmg, null);
          this.emitVfx('hit_spark', target.pos, m.monsterType === 'baron' ? '#a855f7' : '#f97316', { radius: 1.5, ttl: 0.25 });
        }
      } else if (m.moveSpeed > 0) {
        const dir = dirBetween(m.pos, target.pos);
        m.pos = resolveMapCollision({ x: m.pos.x + dir.x * m.moveSpeed * dt, z: m.pos.z + dir.z * m.moveSpeed * dt }, m.radius);
      }
    }
  }

  private updateProjectiles(dt: number): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      if (!p.alive) {
        this.projectiles.splice(i, 1);
        continue;
      }

      // Yasuo Wind Wall intercepts enemy non-turret projectiles!
      if (p.sourceKind !== 'turret') {
        let blocked = false;
        for (const wall of this.windWalls) {
          if (wall.team !== p.team && pointToSegmentDist(p.pos, wall.a, wall.b) <= p.radius + 1.0) {
            p.alive = false;
            this.emitVfx('hit_spark', p.pos, '#7dd3fc', { radius: 1.8, ttl: 0.3 });
            blocked = true;
            break;
          }
        }
        if (blocked) continue;
      }

      // Returning Ahri Q homes back to Ahri
      if (p.returning) {
        const owner = this.champions.find((c) => c.id === p.sourceId);
        if (!owner || !owner.alive) {
          p.alive = false;
          continue;
        }
        p.dir = dirBetween(p.pos, owner.pos);
        const step = p.speed * dt;
        p.pos = { x: p.pos.x + p.dir.x * step, z: p.pos.z + p.dir.z * step };
        this.checkSkillshotHits(p);
        if (dist(p.pos, owner.pos) <= 1.5) {
          p.alive = false;
        }
        continue;
      }

      // Homing projectile (auto-attacks, turret shots, Ahri W/R, Ezreal E, Malphite Q)
      if (p.homingTargetId) {
        const tgt = this.findEntityById(p.homingTargetId);
        if (!tgt || !tgt.alive) {
          p.alive = false;
          continue;
        }
        p.dir = dirBetween(p.pos, tgt.pos);
        const step = p.speed * dt;
        const d = dist(p.pos, tgt.pos);
        if (d <= step + tgt.radius) {
          this.resolveHomingHit(p, tgt);
          if (p.abilityTag === 'malphite_q' && tgt.kind === 'champion') {
            tgt.effects.slowTimer = Math.max(tgt.effects.slowTimer, 3.0);
            tgt.effects.slowAmount = Math.max(tgt.effects.slowAmount, 0.3);
          }
          p.alive = false;
        } else {
          p.pos = { x: p.pos.x + p.dir.x * step, z: p.pos.z + p.dir.z * step };
        }
        continue;
      }

      // Linear skillshot
      const step = p.speed * dt;
      p.pos = { x: p.pos.x + p.dir.x * step, z: p.pos.z + p.dir.z * step };
      p.traveled += step;
      this.checkSkillshotHits(p);

      if (p.traveled >= p.maxRange) {
        if (p.abilityTag === 'ahri_q_out') {
          // Turn around for True Damage return!
          p.returning = true;
          p.abilityTag = 'ahri_q_back';
          p.damageType = 'true';
          p.hitIds = [];
          p.color = '#7dd3fc';
        } else {
          p.alive = false;
        }
      }
    }
  }

  private resolveHomingHit(p: ProjectileEntity, tgt: CombatEntity): void {
    if (p.sourceKind === 'champion') {
      const attacker = this.champions.find((c) => c.id === p.sourceId);
      if (!attacker) return;
      if (p.isAutoAttack) {
        this.applyAutoAttackHitEffects(attacker, tgt, p.damage, Boolean(p.isCrit));
      } else {
        this.applyDamage(attacker, tgt, p.damage, p.damageType);
      }
    } else {
      const src = this.findEntityById(p.sourceId);
      this.applyMinionOrTurretDamage(src, tgt, p.damage);
    }
  }

  private checkSkillshotHits(p: ProjectileEntity): void {
    const attacker = this.champions.find((c) => c.id === p.sourceId);
    if (!attacker) return;

    const enemies = this.getHostileTargets(p.team, false);
    for (const e of enemies) {
      if (!e.alive || p.hitIds.includes(e.id)) continue;
      // Ezreal W, Ashe R & Jinx R only hit enemy champions
      if ((p.abilityTag === 'ezreal_w' || p.abilityTag === 'ashe_r' || p.abilityTag === 'jinx_r') && e.kind !== 'champion') continue;
      if (dist(p.pos, e.pos) <= p.radius + e.radius) {
        p.hitIds.push(e.id);
        this.applySkillshotEffect(attacker, p, e);
        if (p.pierceCount === 0 || (p.pierceCount > 0 && p.hitIds.length > p.pierceCount)) {
          p.alive = false;
          return;
        }
      }
    }
  }

  private applySkillshotEffect(attacker: ChampionEntity, p: ProjectileEntity, target: CombatEntity): void {
    // Ezreal passive stack on ability hit
    if (attacker.defId === 'ezreal') {
      attacker.effects.ezrealPassiveStacks = Math.min(5, attacker.effects.ezrealPassiveStacks + 1);
      attacker.effects.ezrealPassiveTimer = 6.0;
    }

    if (p.abilityTag === 'ezreal_w') {
      if (target.kind === 'champion') {
        target.effects.ezrealWMarkTimer = 4.5;
        this.emitVfx('ring_burst', target.pos, '#facc15', { radius: 1.8, ttl: 0.4 });
      }
      return;
    }

    this.applyDamage(attacker, target, p.damage, p.damageType);
    this.emitVfx('hit_spark', target.pos, p.color, { radius: 1.7, ttl: 0.3 });

    switch (p.abilityTag) {
      case 'ezreal_q': {
        for (const slot of ['Q', 'W', 'E', 'R'] as AbilitySlot[]) {
          attacker.abilityCooldowns[slot] = Math.max(0, attacker.abilityCooldowns[slot] - 1.5);
        }
        if (target.kind === 'champion' && target.effects.ezrealWMarkTimer > 0) {
          target.effects.ezrealWMarkTimer = 0;
          this.applyDamage(attacker, target, 90 + attacker.abilityRanks.W * 45 + attacker.stats.ap * 0.75, 'magic');
          this.emitVfx('ring_burst', target.pos, '#facc15', { radius: 2.5, ttl: 0.4 });
        }
        break;
      }
      case 'lux_q': {
        if (target.kind === 'champion') {
          target.effects.rootTimer = Math.max(target.effects.rootTimer, 1.6);
          target.effects.luxPassiveTimer = 5.0;
        }
        break;
      }
      case 'ahri_e': {
        if (target.kind === 'champion') {
          target.effects.charmTimer = Math.max(target.effects.charmTimer, 1.5);
          target.effects.charmTargetId = attacker.id;
        }
        break;
      }
      case 'lee_q1': {
        attacker.effects.leeQMarkTimer = 3.2;
        attacker.effects.leeQTargetId = target.id;
        break;
      }
      case 'amumu_q': {
        if (target.kind === 'champion') {
          target.effects.stunTimer = Math.max(target.effects.stunTimer, 1.25);
        }
        attacker.dashState = {
          startPos: { ...attacker.pos },
          endPos: { ...target.pos },
          elapsed: 0,
          duration: 0.22,
        };
        this.emitVfx('hook_chain', attacker.pos, '#86efac', { endPos: { ...target.pos }, ttl: 0.35 });
        break;
      }
      case 'blitz_q': {
        const pullDest = resolveMapCollision(
          {
            x: attacker.pos.x + dirBetween(attacker.pos, target.pos).x * 2.0,
            z: attacker.pos.z + dirBetween(attacker.pos, target.pos).z * 2.0,
          },
          target.radius,
        );
        if (target.kind === 'champion') {
          target.dashState = {
            startPos: { ...target.pos },
            endPos: pullDest,
            elapsed: 0,
            duration: 0.25,
          };
          target.effects.stunTimer = Math.max(target.effects.stunTimer, 0.85);
        } else {
          target.pos = pullDest;
        }
        this.emitVfx('hook_chain', attacker.pos, '#facc15', { endPos: { ...target.pos }, ttl: 0.45 });
        break;
      }
      case 'thresh_q': {
        attacker.effects.threshQMarkTimer = 2.5;
        attacker.effects.threshQTargetId = target.id;
        const tugDir = dirBetween(target.pos, attacker.pos);
        const tugDest = resolveMapCollision(
          { x: target.pos.x + tugDir.x * 3.5, z: target.pos.z + tugDir.z * 3.5 },
          target.radius,
        );
        if (target.kind === 'champion') {
          target.dashState = { startPos: { ...target.pos }, endPos: tugDest, elapsed: 0, duration: 0.3 };
          target.effects.stunTimer = Math.max(target.effects.stunTimer, 1.4);
        }
        this.emitVfx('hook_chain', attacker.pos, '#10b981', { endPos: { ...target.pos }, ttl: 0.55 });
        break;
      }
      case 'yasuo_q3': {
        if (target.kind === 'champion') {
          target.effects.knockupTimer = Math.max(target.effects.knockupTimer, 1.15);
          this.emitVfx('ring_burst', target.pos, '#7dd3fc', { radius: 2.6, ttl: 0.45 });
        }
        break;
      }
      case 'jinx_w': {
        if (target.kind === 'champion') {
          target.effects.slowTimer = Math.max(target.effects.slowTimer, 2.0);
          target.effects.slowAmount = Math.max(target.effects.slowAmount, 0.5);
        }
        break;
      }
      case 'jinx_r': {
        const blastR = 5.5;
        const nearby = this.getHostileTargets(attacker.team, false);
        for (const e of nearby) {
          if (e.id !== target.id && dist(target.pos, e.pos) <= blastR + e.radius) {
            this.applyDamage(attacker, e, p.damage * 0.75, 'physical');
          }
        }
        if (target.kind === 'champion') {
          const missing = Math.max(0, target.stats.maxHp - target.hp);
          this.applyDamage(attacker, target, missing * 0.25, 'physical');
        }
        this.emitVfx('explosion', target.pos, '#f43f5e', { radius: blastR, ttl: 0.75 });
        this.emitAudio('explosion', target.pos, 0.95);
        break;
      }
      case 'ashe_w': {
        if (target.kind === 'champion') {
          target.effects.slowTimer = Math.max(target.effects.slowTimer, 2.0);
          target.effects.slowAmount = Math.max(target.effects.slowAmount, 0.32);
        }
        break;
      }
      case 'ashe_r': {
        if (target.kind === 'champion') {
          target.effects.stunTimer = Math.max(target.effects.stunTimer, 2.2);
          this.emitVfx('ring_burst', target.pos, '#0ea5e9', { radius: 4.0, ttl: 0.65 });
        }
        break;
      }
    }
  }

  private updateWindWallsAndTraps(dt: number): void {
    for (let i = this.windWalls.length - 1; i >= 0; i--) {
      this.windWalls[i].remaining -= dt;
      if (this.windWalls[i].remaining <= 0) this.windWalls.splice(i, 1);
    }

    for (let i = this.traps.length - 1; i >= 0; i--) {
      const tr = this.traps[i];
      tr.remaining -= dt;
      if (tr.armDelay > 0) tr.armDelay = Math.max(0, tr.armDelay - dt);
      if (tr.remaining <= 0 || tr.triggered) {
        this.traps.splice(i, 1);
        continue;
      }
      if (tr.armDelay > 0) continue;

      const owner = this.champions.find((c) => c.id === tr.ownerId);
      for (const enemy of this.champions) {
        if (!enemy.alive || enemy.team === tr.team) continue;
        if (dist(tr.pos, enemy.pos) <= tr.radius + enemy.radius) {
          tr.triggered = true;
          if (owner) this.applyDamage(owner, enemy, tr.damage, 'magic');
          if (tr.tag === 'jinx_e') {
            enemy.effects.rootTimer = Math.max(enemy.effects.rootTimer, 1.5);
            this.emitVfx('explosion', tr.pos, '#facc15', { radius: 2.6, ttl: 0.45 });
            this.emitAudio('explosion', tr.pos, 0.7);
          } else if (tr.tag === 'thresh_r') {
            enemy.effects.slowTimer = Math.max(enemy.effects.slowTimer, 2.2);
            enemy.effects.slowAmount = Math.max(enemy.effects.slowAmount, 0.85);
            this.emitVfx('ring_burst', tr.pos, '#10b981', { radius: 3.0, ttl: 0.5 });
          }
          break;
        }
      }
    }
  }

  private updateGroundZones(dt: number): void {
    for (let i = this.groundZones.length - 1; i >= 0; i--) {
      const z = this.groundZones[i];
      z.remaining -= dt;
      z.tickAccum += dt;
      const caster = this.champions.find((c) => c.id === z.sourceId);

      if (z.tickAccum >= z.tickInterval) {
        z.tickAccum = 0;
        const enemies = this.getHostileTargets(z.team, false);
        if (z.tag === 'lux_e') {
          for (const e of enemies) {
            if (e.kind === 'champion' && dist(z.pos, e.pos) <= z.radius + e.radius) {
              e.effects.slowTimer = Math.max(e.effects.slowTimer, 0.6);
              e.effects.slowAmount = Math.max(e.effects.slowAmount, 0.35);
            }
          }
        } else if (z.tag === 'soraka_e') {
          for (const e of enemies) {
            if (e.kind === 'champion' && dist(z.pos, e.pos) <= z.radius + e.radius) {
              e.effects.silenceTimer = Math.max(e.effects.silenceTimer, 0.5);
            }
          }
        }
      }

      if (z.remaining <= 0) {
        if (caster) {
          const enemies = this.getHostileTargets(z.team, false);
          let hitChampion = false;
          for (const e of enemies) {
            if (dist(z.pos, e.pos) <= z.radius + e.radius) {
              this.applyDamage(caster, e, z.damage, z.damageType);
              if (e.kind === 'champion') {
                hitChampion = true;
                if (z.tag === 'lux_e') e.effects.luxPassiveTimer = 5.0;
                if (z.tag === 'soraka_q') {
                  e.effects.slowTimer = Math.max(e.effects.slowTimer, 1.8);
                  e.effects.slowAmount = Math.max(e.effects.slowAmount, 0.32);
                }
                if (z.tag === 'soraka_e') {
                  e.effects.rootTimer = Math.max(e.effects.rootTimer, 1.4);
                }
              }
            }
          }
          if (z.tag === 'soraka_q' && hitChampion) {
            this.healChampion(caster, 65 + caster.abilityRanks.Q * 25 + caster.stats.ap * 0.4);
            this.emitVfx('heal_ring', caster.pos, '#34d399', { radius: 2.2, ttl: 0.4 });
          }
          this.emitVfx('ring_burst', z.pos, z.color, { radius: z.radius, ttl: 0.45 });
        }
        this.groundZones.splice(i, 1);
      }
    }
  }

  private updateWards(dt: number): void {
    for (let i = this.wards.length - 1; i >= 0; i--) {
      this.wards[i].remainingTime -= dt;
      if (this.wards[i].remainingTime <= 0) this.wards.splice(i, 1);
    }
  }

  private updateFog(): void {
    const sources: VisionSource[] = [];
    for (const c of this.champions) {
      if (c.alive) {
        sources.push({ pos: c.pos, range: 21, team: c.team, brushId: getBrushAt(c.pos)?.id ?? null });
      }
    }
    for (const m of this.minions) {
      if (m.alive) {
        sources.push({ pos: m.pos, range: 13, team: m.team, brushId: getBrushAt(m.pos)?.id ?? null });
      }
    }
    for (const t of this.turrets) {
      if (t.alive) {
        sources.push({ pos: t.pos, range: 18, team: t.team, brushId: null });
      }
    }
    for (const n of this.nexuses) {
      if (n.alive) {
        sources.push({ pos: n.pos, range: 22, team: n.team, brushId: null });
      }
    }
    for (const w of this.wards) {
      sources.push({ pos: w.pos, range: w.visionRange, team: w.team, brushId: getBrushAt(w.pos)?.id ?? null });
    }
    this.fog.update(sources);
  }

  private updateVfxAndAnnouncements(dt: number): void {
    for (let i = this.vfxEvents.length - 1; i >= 0; i--) {
      this.vfxEvents[i].ttl -= dt;
      if (this.vfxEvents[i].ttl <= 0) this.vfxEvents.splice(i, 1);
    }
    for (let i = this.announcements.length - 1; i >= 0; i--) {
      this.announcements[i].ttl -= dt;
      if (this.announcements[i].ttl <= 0) this.announcements.splice(i, 1);
    }
  }

  // ==================== DAMAGE, KILLS, & OBJECTIVES ====================

  applyDamage(
    attacker: ChampionEntity,
    target: CombatEntity,
    rawDamage: number,
    damageType: DamageType,
    isAutoAttack = false,
  ): number {
    if (!target.alive || rawDamage <= 0) return 0;

    attacker.lastCombatTime = this.time;

    if (target.kind === 'champion') {
      // Trigger authentic turret aggro when damaging enemy champion!
      this.triggerTurretChampionAggro(attacker, target);
      target.lastCombatTime = this.time;
      target.recallTimer = 0;
      target.damageContributors[attacker.id] = this.time;

      const finalDmg = calculateMitigatedDamage(
        rawDamage,
        damageType,
        target.stats.armor,
        target.stats.mr,
        target.effects.damageReduction,
      );
      if (target.effects.zedMarkTimer > 0 && target.effects.zedMarkSourceId === attacker.id) {
        target.effects.zedMarkStoredDamage += finalDmg;
      }
      this.dealRawHpDamageToChampion(target, finalDmg, attacker);
      if (attacker.isPlayer || target.isPlayer) {
        this.emitVfx('damage_number', target.pos, damageType === 'true' ? '#ffffff' : damageType === 'magic' ? '#60a5fa' : '#f97316', {
          text: `${Math.round(finalDmg)}`,
          ttl: 0.7,
        });
      }
      return finalDmg;
    }

    if (target.kind === 'minion') {
      const dmg = calculateMitigatedDamage(rawDamage, damageType, target.armor, 0);
      target.hp -= dmg;
      if (target.hp <= 0) {
        target.alive = false;
        attacker.cs += 1;
        attacker.gold += target.goldReward;
        this.distributeXp(target.pos, attacker.team, target.xpReward);
        if (attacker.defId === 'ahri') this.healChampion(attacker, 22);
        if (attacker.isPlayer) {
          this.emitVfx('gold_pop', target.pos, '#fbbf24', { text: `+${target.goldReward}g`, ttl: 0.85 });
          this.emitAudio('gold', target.pos, 0.5);
        }
      }
      return dmg;
    }

    if (target.kind === 'monster') {
      target.aggroTargetId = attacker.id;
      const dmg = calculateMitigatedDamage(rawDamage, damageType, target.armor, target.armor * 0.5);
      target.hp -= dmg;
      if (target.hp <= 0) {
        this.handleMonsterDeath(target, attacker);
      }
      return dmg;
    }

    if (target.kind === 'turret' || target.kind === 'inhibitor' || target.kind === 'nexus') {
      if (!this.isStructureVulnerable(target)) return 0;
      // Backdoor protection if no friendly minions near turret
      let mult = isAutoAttack ? 1.0 : 0.45;
      if (target.kind === 'turret') {
        const hasMinions = this.minions.some(
          (m) => m.alive && m.team === attacker.team && dist(m.pos, target.pos) <= 13.5,
        );
        if (!hasMinions) mult *= 0.35;
      }
      const armor = target.kind === 'turret' ? target.armor : 20;
      const dmg = calculateMitigatedDamage(rawDamage * mult, 'physical', armor, 0);
      target.hp -= dmg;
      if (target.hp <= 0) {
        this.handleStructureDestroyed(target, attacker);
      }
      return dmg;
    }

    return 0;
  }

  private dealRawHpDamageToChampion(target: ChampionEntity, dmg: number, killer: ChampionEntity | null): void {
    let remaining = dmg;

    // Blitzcrank Mana Barrier passive (<30% HP)
    if (
      target.defId === 'blitzcrank' &&
      target.hp / target.stats.maxHp < 0.3 &&
      target.effects.shield <= 0 &&
      target.effects.gaCooldown <= 0
    ) {
      target.effects.shield = target.stats.maxHp * 0.25;
      target.effects.shieldTimer = 4.0;
      target.effects.gaCooldown = 45;
      this.emitVfx('ring_burst', target.pos, '#38bdf8', { radius: 2.5, ttl: 0.5 });
    }

    if (target.effects.shield > 0) {
      const absorbed = Math.min(target.effects.shield, remaining);
      target.effects.shield -= absorbed;
      remaining -= absorbed;
    }

    target.hp -= remaining;
    if (target.hp <= 0) {
      // Guardian Angel revive!
      if (hasItemPassive(target, 'ga') && target.effects.gaCooldown <= 0) {
        target.effects.gaCooldown = 180;
        target.hp = target.stats.maxHp * 0.5;
        target.effects.stunTimer = 1.5;
        this.emitVfx('level_up', target.pos, '#fde68a', { radius: 3.0, ttl: 1.2 });
        return;
      }
      this.handleChampionDeath(target, killer);
    }
  }

  private applyMinionOrTurretDamage(src: CombatEntity | null, target: CombatEntity, rawDamage: number): void {
    if (!target.alive) return;
    if (target.kind === 'champion') {
      const dmg = calculateMitigatedDamage(rawDamage, 'physical', target.stats.armor, target.stats.mr, target.effects.damageReduction);
      // Credit most recent enemy champion contributor if turret/minion gets last hit
      const lastChamp = this.findLastChampionContributor(target);
      this.dealRawHpDamageToChampion(target, dmg, lastChamp);
    } else if (target.kind === 'minion') {
      const dmg = calculateMitigatedDamage(rawDamage, 'physical', target.armor, 0);
      target.hp -= dmg;
      if (target.hp <= 0) {
        target.alive = false;
        const killerTeam: Team = target.team === 'blue' ? 'red' : 'blue';
        this.distributeXp(target.pos, killerTeam, target.xpReward);
      }
    } else if (target.kind === 'turret' || target.kind === 'inhibitor' || target.kind === 'nexus') {
      if (!this.isStructureVulnerable(target)) return;
      target.hp -= rawDamage * 0.75;
      if (target.hp <= 0) {
        this.handleStructureDestroyed(target, null);
      }
    }
  }

  private findLastChampionContributor(victim: ChampionEntity): ChampionEntity | null {
    let bestId: string | null = null;
    let bestTime = -1;
    for (const [id, t] of Object.entries(victim.damageContributors)) {
      if (this.time - t <= 12 && t > bestTime) {
        bestTime = t;
        bestId = id;
      }
    }
    return bestId ? this.champions.find((c) => c.id === bestId) ?? null : null;
  }

  private handleChampionDeath(victim: ChampionEntity, killer: ChampionEntity | null): void {
    victim.alive = false;
    victim.hp = 0;
    victim.deaths += 1;
    victim.killStreak = 0;
    victim.respawnTimer = Math.min(35, 8 + victim.level * 1.4);
    victim.dashState = null;
    victim.recallTimer = 0;
    this.emitVfx('death_burst', victim.pos, victim.team === 'blue' ? '#38bdf8' : '#ef4444', { radius: 3.0, ttl: 0.7 });

    if (killer) {
      killer.kills += 1;
      killer.killStreak += 1;
      killer.multiKillCount = killer.multiKillTimer > 0 ? killer.multiKillCount + 1 : 1;
      killer.multiKillTimer = 10.0;
      this.teamKills[killer.team] += 1;

      const isFirstBlood = !this.firstBloodTaken;
      if (isFirstBlood) this.firstBloodTaken = true;

      const bounty = isFirstBlood ? 400 : 300;
      killer.gold += bounty;
      this.distributeXp(victim.pos, killer.team, 140 + victim.level * 35);
      if (killer.defId === 'ahri') this.healChampion(killer, 95 + killer.level * 12);

      // Assists
      const triggerJinxExcited = (c: ChampionEntity) => {
        if (c.defId === 'jinx') {
          c.effects.speedBoostTimer = Math.max(c.effects.speedBoostTimer, 5.0);
          c.effects.speedBoostAmount = Math.max(c.effects.speedBoostAmount, 0.55);
          c.effects.asBoostTimer = Math.max(c.effects.asBoostTimer, 5.0);
          c.effects.asBoostAmount = Math.max(c.effects.asBoostAmount, 0.55);
          this.emitVfx('ring_burst', c.pos, '#ec4899', { radius: 2.8, ttl: 0.5 });
        }
      };
      triggerJinxExcited(killer);

      for (const [id, t] of Object.entries(victim.damageContributors)) {
        if (id !== killer.id && this.time - t <= 12) {
          const assister = this.champions.find((c) => c.id === id);
          if (assister && assister.team === killer.team) {
            assister.assists += 1;
            assister.gold += 150;
            triggerJinxExcited(assister);
          }
        }
      }

      this.killFeed.unshift({
        id: this.nextId++,
        killerName: killer.cnName,
        killerTeam: killer.team,
        victimName: victim.cnName,
        victimTeam: victim.team,
        time: this.time,
      });
      if (this.killFeed.length > 6) this.killFeed.pop();

      const multiText = getMultiKillText(killer.multiKillCount);
      let spoken: string | undefined;
      if (isFirstBlood) {
        this.pushAnnouncement('FIRST BLOOD! 一血！', `${killer.cnName} 击杀了 ${victim.cnName}`, '#ef4444', 4.0);
        spoken = 'First Blood';
      } else if (multiText) {
        this.pushAnnouncement(multiText, `${killer.cnName} 势不可挡！`, '#f59e0b', 3.8);
        spoken = multiText.split('!')[0];
      } else if (killer.isPlayer || victim.isPlayer) {
        this.pushAnnouncement(
          killer.isPlayer ? `击杀 ${victim.cnName}！(+${bounty}g)` : `你被 ${killer.cnName} 击杀`,
          undefined,
          killer.isPlayer ? '#22c55e' : '#ef4444',
          2.8,
        );
      }
      this.emitAudio('kill', victim.pos, killer.isPlayer || victim.isPlayer ? 0.85 : 0.45, spoken);
    }

    victim.damageContributors = {};
  }

  private handleMonsterDeath(m: MonsterEntity, killer: ChampionEntity): void {
    m.alive = false;
    m.hp = 0;
    m.respawnTimer = m.respawnDuration;
    m.aggroTargetId = null;
    killer.cs += 4;
    killer.gold += m.goldReward;
    this.distributeXp(m.pos, killer.team, m.xpReward);
    this.emitVfx('death_burst', m.pos, '#a855f7', { radius: 3.5, ttl: 0.7 });

    if (m.monsterType === 'blue_buff') {
      killer.effects.blueBuffTimer = 90;
    } else if (m.monsterType === 'red_buff') {
      killer.effects.redBuffTimer = 90;
    } else if (m.monsterType === 'dragon') {
      this.teamDragons[killer.team] += 1;
      for (const ally of this.champions) {
        if (ally.team === killer.team) {
          ally.effects.dragonStacks += 1;
          ally.gold += 100;
          recomputeChampionStats(ally);
        }
      }
      this.pushAnnouncement(
        `${killer.team === 'blue' ? '蓝方' : '红方'}击杀了炼狱亚龙！`,
        '全队攻击力、法术强度与移速永久提升',
        '#f97316',
        4.0,
      );
      this.emitAudio('turret_destroyed', m.pos, 0.8);
    } else if (m.monsterType === 'baron') {
      for (const ally of this.champions) {
        if (ally.team === killer.team) {
          ally.effects.baronBuffTimer = 120;
          ally.gold += 300;
          recomputeChampionStats(ally);
        }
      }
      this.pushAnnouncement(
        `${killer.team === 'blue' ? '蓝方' : '红方'}击杀了纳什男爵！`,
        '全队获得大龙增益（+28 AD / +45 AP）持续 120 秒',
        '#a855f7',
        4.5,
      );
      this.emitAudio('turret_destroyed', m.pos, 0.9);
    }
  }

  private handleStructureDestroyed(
    s: TurretEntity | InhibitorEntity | NexusEntity,
    killer: ChampionEntity | null,
  ): void {
    s.alive = false;
    s.hp = 0;
    this.emitVfx('death_burst', s.pos, '#f59e0b', { radius: 4.5, ttl: 0.9 });
    this.emitAudio('turret_destroyed', s.pos, 0.85);

    const attackerTeam: Team = s.team === 'blue' ? 'red' : 'blue';

    if (s.kind === 'turret') {
      this.teamTurretsDestroyed[attackerTeam] += 1;
      for (const c of this.champions) {
        if (c.team === attackerTeam) c.gold += 150;
      }
      if (killer) killer.gold += s.goldReward;
      this.pushAnnouncement(
        `${s.team === 'blue' ? '蓝方' : '红方'}防御塔已被摧毁！`,
        killer ? `由 ${killer.cnName} 推倒` : '被兵线推倒',
        attackerTeam === 'blue' ? '#38bdf8' : '#ef4444',
        3.5,
      );
    } else if (s.kind === 'inhibitor') {
      s.respawnTimer = 240;
      this.pushAnnouncement(
        `${s.team === 'blue' ? '蓝方' : '红方'}高地水晶被摧毁！`,
        `${attackerTeam === 'blue' ? '蓝方' : '红方'}将在该路召唤超级兵`,
        '#f59e0b',
        4.2,
      );
    } else if (s.kind === 'nexus') {
      this.winner = attackerTeam;
      const playerWon = this.winner === this.config.playerTeam;
      this.pushAnnouncement(
        playerWon ? 'VICTORY! 胜利！' : 'DEFEAT! 失败！',
        playerWon ? '敌方基地主水晶已被摧毁' : '我方基地主水晶已被摧毁',
        playerWon ? '#38bdf8' : '#ef4444',
        999,
      );
      this.emitAudio(playerWon ? 'victory' : 'defeat', s.pos, 1.0);
    }
  }

  // ==================== HELPERS ====================

  isStructureVulnerable(s: TurretEntity | InhibitorEntity | NexusEntity): boolean {
    if (!s.alive) return false;
    if (s.kind === 'turret' && s.tier === 'nexus') {
      // Nexus turrets become vulnerable once ANY allied inhibitor is destroyed
      const anyInhibDown = this.inhibitors.some((i) => i.team === s.team && !i.alive);
      return anyInhibDown;
    }
    for (const reqId of s.requiresDestroyed) {
      const req = this.findEntityById(reqId);
      if (req && req.alive) return false;
    }
    return true;
  }

  isTargetAttackableBy(target: CombatEntity, attackerTeam: Team): boolean {
    if (!target.alive) return false;
    if (target.kind === 'monster') return true;
    if (target.team === attackerTeam) return false;
    if (target.kind === 'turret' || target.kind === 'inhibitor' || target.kind === 'nexus') {
      return this.isStructureVulnerable(target);
    }
    return true;
  }

  getHostileTargets(team: Team, includeStructures = false): CombatEntity[] {
    const out: CombatEntity[] = [];
    for (const c of this.champions) if (c.alive && c.team !== team) out.push(c);
    for (const m of this.minions) if (m.alive && m.team !== team) out.push(m);
    for (const mo of this.monsters) if (mo.alive) out.push(mo);
    if (includeStructures) {
      for (const s of [...this.turrets, ...this.inhibitors, ...this.nexuses]) {
        if (s.alive && s.team !== team && this.isStructureVulnerable(s)) out.push(s);
      }
    }
    return out;
  }

  findNearestAttackableEnemy(champ: ChampionEntity, maxDist: number): CombatEntity | null {
    const candidates = this.getHostileTargets(champ.team, true);
    let best: CombatEntity | null = null;
    let bestScore = Infinity;
    for (const e of candidates) {
      if (e.kind === 'monster' && !e.aggroTargetId) continue; // don't accidentally pull idle monsters on attack-move
      if (e.kind !== 'turret' && e.kind !== 'inhibitor' && e.kind !== 'nexus' && !this.fog.isVisibleTo(e.pos, champ.team)) {
        continue;
      }
      const d = dist(champ.pos, e.pos) - e.radius;
      if (d <= maxDist) {
        const bias = e.kind === 'champion' ? 0 : e.kind === 'minion' ? 1.5 : 3.0;
        if (d + bias < bestScore) {
          bestScore = d + bias;
          best = e;
        }
      }
    }
    return best;
  }

  findEntityById(id: string): CombatEntity | null {
    for (const c of this.champions) if (c.id === id) return c;
    for (const m of this.minions) if (m.id === id) return m;
    for (const t of this.turrets) if (t.id === id) return t;
    for (const i of this.inhibitors) if (i.id === id) return i;
    for (const n of this.nexuses) if (n.id === id) return n;
    for (const mo of this.monsters) if (mo.id === id) return mo;
    return null;
  }

  healChampion(target: ChampionEntity, amount: number): void {
    if (!target.alive || amount <= 0) return;
    target.hp = Math.min(target.stats.maxHp, target.hp + amount);
  }

  private distributeXp(pos: Vec2, team: Team, totalXp: number): void {
    const nearby = this.champions.filter((c) => c.alive && c.team === team && dist(c.pos, pos) <= 22);
    if (nearby.length === 0) return;
    const share = nearby.length === 1 ? totalXp : (totalXp * 1.25) / nearby.length;
    for (const c of nearby) {
      // Thresh passive: absorb fallen souls for permanent Armor + AP
      if (c.defId === 'thresh') {
        c.effects.threshSouls += 1;
      }
      const leveled = grantXp(c, share);
      if (leveled) {
        this.emitVfx('level_up', c.pos, '#facc15', { radius: 2.8, ttl: 0.9 });
        if (c.isPlayer) this.emitAudio('level_up', c.pos, 0.8);
      }
    }
  }

  spawnProjectile(proj: Omit<ProjectileEntity, 'id' | 'traveled' | 'hitIds' | 'alive'>): void {
    this.projectiles.push({
      ...proj,
      id: `proj_${this.nextId++}`,
      traveled: 0,
      hitIds: [],
      alive: true,
    });
  }

  spawnGroundZone(zone: Omit<GroundZoneEntity, 'id' | 'tickAccum' | 'triggered'>): void {
    this.groundZones.push({
      ...zone,
      id: `zone_${this.nextId++}`,
      tickAccum: 0,
      triggered: false,
    });
  }

  spawnWindWall(wall: Omit<WindWallEntity, 'id'>): void {
    this.windWalls.push({ ...wall, id: `ww_${this.nextId++}` });
  }

  spawnTrap(trap: Omit<TrapEntity, 'id' | 'triggered'>): void {
    this.traps.push({ ...trap, id: `trap_${this.nextId++}`, triggered: false });
  }

  emitVfx(
    type: VfxEvent['type'],
    pos: Vec2,
    color: string,
    opts?: { endPos?: Vec2; radius?: number; text?: string; ttl?: number },
  ): void {
    const ttl = opts?.ttl ?? 0.45;
    this.vfxEvents.push({
      id: this.nextId++,
      type,
      pos: { ...pos },
      endPos: opts?.endPos ? { ...opts.endPos } : undefined,
      color,
      radius: opts?.radius,
      text: opts?.text,
      ttl,
      maxTtl: ttl,
    });
  }

  emitAudio(type: AudioEvent['type'], pos?: Vec2, volume = 0.6, announceText?: string): void {
    this.audioQueue.push({ type, pos: pos ? { ...pos } : undefined, volume, announceText });
    if (this.audioQueue.length > 24) this.audioQueue.shift();
  }

  pushAnnouncement(text: string, subtext: string | undefined, color: string, ttl = 3.5): void {
    this.announcements.push({ id: this.nextId++, text, subtext, color, ttl });
    if (this.announcements.length > 3) this.announcements.shift();
  }

  private createAbilityContext(): AbilityContext {
    return {
      now: this.time,
      champions: this.champions,
      getHostileTargets: (t, inc) => this.getHostileTargets(t, inc),
      findEntityById: (id) => this.findEntityById(id),
      applyDamage: (a, tgt, dmg, dt, auto) => this.applyDamage(a, tgt, dmg, dt, auto),
      healChampion: (t, amt) => this.healChampion(t, amt),
      spawnProjectile: (p) => this.spawnProjectile(p),
      spawnGroundZone: (z) => this.spawnGroundZone(z),
      spawnWindWall: (w) => this.spawnWindWall(w),
      spawnTrap: (tr) => this.spawnTrap(tr),
      placeWard: (o, pos, r, d) => this.placeWard(o, pos, r, d),
      emitVfx: (t, pos, col, opts) => this.emitVfx(t, pos, col, opts),
      emitAudio: (t, pos, vol) => this.emitAudio(t, pos, vol),
    };
  }
}
