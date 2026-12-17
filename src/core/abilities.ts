import {
  AbilitySlot,
  ChampionEntity,
  CombatEntity,
  DamageType,
  GroundZoneEntity,
  ProjectileEntity,
  SummonerSpellId,
  TrapEntity,
  Vec2,
  VfxEvent,
  WindWallEntity,
} from './types';
import { CHAMPIONS_BY_ID } from './champions';
import { cooldownWithHaste, isHardCCed, isImmobilized } from './combat';
import { angleBetween, dirBetween, dist, isInCone, pointToSegmentDist } from './math';
import { resolveMapCollision, WALL_OBSTACLES } from './mapData';

export interface AbilityContext {
  now: number;
  champions: ChampionEntity[];
  getHostileTargets: (team: 'blue' | 'red', includeStructures?: boolean) => CombatEntity[];
  findEntityById: (id: string) => CombatEntity | null;
  applyDamage: (
    attacker: ChampionEntity,
    target: CombatEntity,
    rawDamage: number,
    damageType: DamageType,
    isAutoAttack?: boolean,
  ) => number;
  healChampion: (target: ChampionEntity, amount: number) => void;
  spawnProjectile: (proj: Omit<ProjectileEntity, 'id' | 'traveled' | 'hitIds' | 'alive'>) => void;
  spawnGroundZone: (zone: Omit<GroundZoneEntity, 'id' | 'tickAccum' | 'triggered'>) => void;
  spawnWindWall: (wall: Omit<WindWallEntity, 'id'>) => void;
  spawnTrap: (trap: Omit<TrapEntity, 'id' | 'triggered'>) => void;
  placeWard: (owner: ChampionEntity, pos: Vec2, range?: number, duration?: number) => void;
  emitVfx: (
    type: VfxEvent['type'],
    pos: Vec2,
    color: string,
    opts?: { endPos?: Vec2; radius?: number; text?: string; ttl?: number },
  ) => void;
  emitAudio: (
    type: 'ability_cast' | 'ultimate' | 'flash' | 'hit_impact' | 'wind_slash' | 'explosion',
    pos?: Vec2,
    volume?: number,
  ) => void;
}

export function castChampionAbility(
  ctx: AbilityContext,
  caster: ChampionEntity,
  slot: AbilitySlot,
  targetPos: Vec2,
  targetId?: string,
): boolean {
  if (!caster.alive) return false;
  if (isHardCCed(caster.effects) || caster.effects.silenceTimer > 0) return false;

  const def = CHAMPIONS_BY_ID[caster.defId];
  const spec = def.abilities[slot];
  const rank = caster.abilityRanks[slot];
  if (rank <= 0) return false;

  // Special multi-cast windows before standard CD check
  if (caster.defId === 'leesin' && slot === 'Q' && caster.effects.leeQMarkTimer > 0 && caster.effects.leeQTargetId) {
    const marked = ctx.findEntityById(caster.effects.leeQTargetId);
    if (marked && marked.alive && dist(caster.pos, marked.pos) <= 18) {
      caster.effects.leeQMarkTimer = 0;
      caster.effects.leeQTargetId = null;
      caster.recallTimer = 0;
      caster.castAnimTimer = 0.25;
      caster.facing = angleBetween(caster.pos, marked.pos);
      caster.dashState = {
        startPos: { ...caster.pos },
        endPos: { ...marked.pos },
        elapsed: 0,
        duration: 0.24,
        onArrive: 'lee_q2',
        targetId: marked.id,
      };
      triggerLeePassive(caster);
      ctx.emitAudio('ability_cast', caster.pos);
      return true;
    }
  }

  if (caster.defId === 'ahri' && slot === 'R' && caster.effects.ahriRCharges > 0 && caster.effects.ahriRWindowTimer > 0) {
    return executeAhriDash(ctx, caster, targetPos, false);
  }

  // Zed W2: swap positions with living shadow!
  if (caster.defId === 'zed' && slot === 'W' && caster.effects.zedShadowTimer > 0 && caster.effects.zedShadowPos) {
    if (isImmobilized(caster.effects)) return false;
    const oldPos = { ...caster.pos };
    caster.pos = resolveMapCollision(caster.effects.zedShadowPos, caster.radius);
    caster.effects.zedShadowPos = oldPos;
    caster.recallTimer = 0;
    ctx.emitVfx('flash_blink', oldPos, '#ef4444', { endPos: { ...caster.pos }, radius: 2.0, ttl: 0.4 });
    ctx.emitAudio('flash', caster.pos, 0.75);
    return true;
  }

  // Thresh Q2: fly to hooked target!
  if (caster.defId === 'thresh' && slot === 'Q' && caster.effects.threshQMarkTimer > 0 && caster.effects.threshQTargetId) {
    const hooked = ctx.findEntityById(caster.effects.threshQTargetId);
    if (hooked && hooked.alive && dist(caster.pos, hooked.pos) <= 18) {
      caster.effects.threshQMarkTimer = 0;
      caster.effects.threshQTargetId = null;
      caster.recallTimer = 0;
      caster.dashState = {
        startPos: { ...caster.pos },
        endPos: { ...hooked.pos },
        elapsed: 0,
        duration: 0.28,
      };
      ctx.emitVfx('hook_chain', caster.pos, '#10b981', { endPos: { ...hooked.pos }, ttl: 0.35 });
      ctx.emitAudio('ability_cast', caster.pos, 0.75);
      return true;
    }
  }

  // Standard cooldown and mana checks
  if (caster.abilityCooldowns[slot] > 0) return false;
  const manaCost = spec.manaCost[Math.min(rank - 1, spec.manaCost.length - 1)] ?? 0;
  if (caster.stats.maxMana > 0 && caster.mana < manaCost) return false;

  // Root blocks movement abilities
  const isDashAbility =
    (caster.defId === 'leesin' && slot === 'W') ||
    (caster.defId === 'ezreal' && slot === 'E') ||
    (caster.defId === 'ahri' && slot === 'R') ||
    (caster.defId === 'yasuo' && slot === 'E') ||
    (caster.defId === 'vayne' && slot === 'Q') ||
    (caster.defId === 'malphite' && slot === 'R');
  if (isDashAbility && isImmobilized(caster.effects)) return false;

  // Cancel recall on cast
  caster.recallTimer = 0;

  const dir = dirBetween(caster.pos, targetPos);
  const clampedTarget = clampPointInRange(caster.pos, targetPos, spec.range || 10);
  const baseCd = spec.cooldown[Math.min(rank - 1, spec.cooldown.length - 1)] ?? 8;
  const finalCd = cooldownWithHaste(baseCd, caster.stats.abilityHaste);

  const ad = caster.stats.ad;
  const ap = caster.stats.ap;
  const enemies = ctx.getHostileTargets(caster.team, false);

  // Dispatch per champion
  let success = true;

  switch (caster.defId) {
    case 'garen': {
      if (slot === 'Q') {
        caster.effects.slowTimer = 0;
        caster.effects.slowAmount = 0;
        caster.effects.speedBoostTimer = 2.6 + rank * 0.25;
        caster.effects.speedBoostAmount = 0.35;
        caster.effects.garenQBuffTimer = 4.5;
        ctx.emitVfx('ring_burst', caster.pos, '#f59e0b', { radius: 2.6, ttl: 0.35 });
      } else if (slot === 'W') {
        caster.effects.shield = Math.max(caster.effects.shield, 90 + rank * 35 + caster.stats.maxHp * 0.14);
        caster.effects.shieldTimer = 3.2;
        caster.effects.damageReduction = 0.3;
        caster.effects.damageReductionTimer = 3.2;
        ctx.emitVfx('ring_burst', caster.pos, '#fbbf24', { radius: 2.8, ttl: 0.45 });
      } else if (slot === 'E') {
        caster.effects.garenETimer = 3.0;
        ctx.emitVfx('ring_burst', caster.pos, '#60a5fa', { radius: 4.4, ttl: 0.4 });
      } else if (slot === 'R') {
        const target = pickEnemyChampion(ctx, caster, targetPos, targetId, spec.range);
        if (!target) {
          success = false;
          break;
        }
        const missingHp = Math.max(0, target.stats.maxHp - target.hp);
        const dmg = 160 + rank * 130 + missingHp * (0.24 + rank * 0.04);
        ctx.applyDamage(caster, target, dmg, 'true');
        ctx.emitVfx('sword_drop', target.pos, '#fde047', { radius: 3.5, ttl: 0.75 });
        ctx.emitAudio('ultimate', target.pos, 0.9);
      }
      break;
    }

    case 'darius': {
      if (slot === 'Q') {
        const radius = spec.radius ?? 5.2;
        let hitChamp = false;
        for (const e of enemies) {
          const d = dist(caster.pos, e.pos);
          if (d <= radius + e.radius) {
            const outer = d >= radius * 0.45;
            const dmg = (55 + rank * 32 + ad * 1.1) * (outer ? 1.0 : 0.45);
            ctx.applyDamage(caster, e, dmg, 'physical');
            if (e.kind === 'champion' && outer) {
              applyBleed(e, caster.id);
              hitChamp = true;
            }
          }
        }
        if (hitChamp) {
          ctx.healChampion(caster, (caster.stats.maxHp - caster.hp) * 0.15 + 35);
          ctx.emitVfx('heal_ring', caster.pos, '#22c55e', { radius: 2.5, ttl: 0.4 });
        }
        ctx.emitVfx('ring_burst', caster.pos, '#ef4444', { radius, ttl: 0.4 });
      } else if (slot === 'W') {
        const target = pickHostileInRange(enemies, caster.pos, targetPos, targetId, spec.range + 1.5);
        if (!target) {
          success = false;
          break;
        }
        ctx.applyDamage(caster, target, ad * (1.35 + rank * 0.1), 'physical');
        if (target.kind === 'champion') {
          target.effects.slowTimer = 1.5;
          target.effects.slowAmount = 0.65;
          applyBleed(target, caster.id);
        }
        ctx.emitVfx('hit_spark', target.pos, '#b91c1c', { radius: 2.2, ttl: 0.3 });
      } else if (slot === 'E') {
        for (const e of enemies) {
          if (isInCone(caster.pos, dir, e.pos, spec.range + e.radius, 0.65)) {
            const pullPos = resolveMapCollision(
              { x: caster.pos.x + dir.x * 2.1, z: caster.pos.z + dir.z * 2.1 },
              e.radius,
            );
            e.pos = pullPos;
            if (e.kind === 'champion') {
              e.effects.slowTimer = 1.3;
              e.effects.slowAmount = 0.45;
              e.effects.knockupTimer = Math.max(e.effects.knockupTimer, 0.35);
            }
          }
        }
        ctx.emitVfx('hook_chain', caster.pos, '#f87171', {
          endPos: { x: caster.pos.x + dir.x * spec.range, z: caster.pos.z + dir.z * spec.range },
          ttl: 0.35,
        });
      } else if (slot === 'R') {
        const target = pickEnemyChampion(ctx, caster, targetPos, targetId, spec.range);
        if (!target) {
          success = false;
          break;
        }
        const stacks = target.effects.bleedStacks;
        const dmg = (150 + rank * 110 + ad * 0.75) * (1 + stacks * 0.2);
        const wasAlive = target.alive;
        ctx.applyDamage(caster, target, dmg, 'true');
        ctx.emitVfx('sword_drop', target.pos, '#dc2626', { radius: 3.2, ttl: 0.65 });
        ctx.emitAudio('ultimate', target.pos, 0.9);
        // Reset on kill!
        if (wasAlive && !target.alive) {
          caster.abilityCooldowns.R = 0.5;
          success = true;
          caster.mana = Math.max(0, caster.mana - manaCost);
          caster.castAnimTimer = 0.35;
          caster.facing = angleBetween(caster.pos, target.pos);
          return true;
        }
      }
      break;
    }

    case 'leesin': {
      if (slot === 'Q') {
        ctx.spawnProjectile({
          sourceId: caster.id,
          sourceKind: 'champion',
          team: caster.team,
          pos: { ...caster.pos },
          startPos: { ...caster.pos },
          dir,
          speed: 28,
          maxRange: spec.range,
          radius: 1.0,
          color: '#38bdf8',
          damage: 65 + rank * 30 + ad * 0.9,
          damageType: 'physical',
          pierceCount: 0,
          isAutoAttack: false,
          abilityTag: 'lee_q1',
        });
        triggerLeePassive(caster);
      } else if (slot === 'W') {
        const end = resolveMapCollision(clampedTarget, caster.radius);
        caster.dashState = {
          startPos: { ...caster.pos },
          endPos: end,
          elapsed: 0,
          duration: 0.22,
        };
        caster.effects.shield = Math.max(caster.effects.shield, 75 + rank * 40 + ap * 0.5);
        caster.effects.shieldTimer = 2.5;
        triggerLeePassive(caster);
        ctx.emitVfx('ring_burst', caster.pos, '#fbbf24', { radius: 2.2, ttl: 0.3 });
      } else if (slot === 'E') {
        const r = spec.radius ?? 4.8;
        for (const e of enemies) {
          if (dist(caster.pos, e.pos) <= r + e.radius) {
            ctx.applyDamage(caster, e, 55 + rank * 32 + ad * 0.85, 'magic');
            if (e.kind === 'champion') {
              e.effects.slowTimer = 2.0;
              e.effects.slowAmount = 0.4;
            }
          }
        }
        triggerLeePassive(caster);
        ctx.emitVfx('ring_burst', caster.pos, '#f97316', { radius: r, ttl: 0.38 });
      } else if (slot === 'R') {
        const target = pickEnemyChampion(ctx, caster, targetPos, targetId, spec.range);
        if (!target) {
          success = false;
          break;
        }
        const kickDir = dirBetween(caster.pos, target.pos);
        ctx.applyDamage(caster, target, 190 + rank * 145 + ad * 1.35, 'physical');
        const dest = resolveMapCollision(
          { x: target.pos.x + kickDir.x * 9.0, z: target.pos.z + kickDir.z * 9.0 },
          target.radius,
        );
        target.dashState = {
          startPos: { ...target.pos },
          endPos: dest,
          elapsed: 0,
          duration: 0.35,
        };
        target.effects.knockupTimer = Math.max(target.effects.knockupTimer, 0.7);
        triggerLeePassive(caster);
        ctx.emitVfx('ring_burst', target.pos, '#ef4444', { radius: 3.4, ttl: 0.5 });
        ctx.emitAudio('ultimate', target.pos, 0.9);
      }
      break;
    }

    case 'amumu': {
      if (slot === 'Q') {
        ctx.spawnProjectile({
          sourceId: caster.id,
          sourceKind: 'champion',
          team: caster.team,
          pos: { ...caster.pos },
          startPos: { ...caster.pos },
          dir,
          speed: 30,
          maxRange: spec.range,
          radius: 1.05,
          color: '#86efac',
          damage: 75 + rank * 35 + ap * 0.75,
          damageType: 'magic',
          pierceCount: 0,
          isAutoAttack: false,
          abilityTag: 'amumu_q',
        });
      } else if (slot === 'W') {
        caster.effects.amumuWActive = !caster.effects.amumuWActive;
        ctx.emitVfx('ring_burst', caster.pos, '#38bdf8', { radius: 4.2, ttl: 0.35 });
      } else if (slot === 'E') {
        const r = spec.radius ?? 4.4;
        for (const e of enemies) {
          if (dist(caster.pos, e.pos) <= r + e.radius) {
            ctx.applyDamage(caster, e, 65 + rank * 30 + ap * 0.5, 'magic');
          }
        }
        ctx.emitVfx('ring_burst', caster.pos, '#4ade80', { radius: r, ttl: 0.35 });
      } else if (slot === 'R') {
        const r = spec.radius ?? 7.5;
        for (const e of enemies) {
          if (dist(caster.pos, e.pos) <= r + e.radius) {
            ctx.applyDamage(caster, e, 180 + rank * 110 + ap * 0.85, 'magic');
            if (e.kind === 'champion') {
              e.effects.stunTimer = Math.max(e.effects.stunTimer, 1.6);
            }
          }
        }
        ctx.emitVfx('ring_burst', caster.pos, '#facc15', { radius: r, ttl: 0.85 });
        ctx.emitAudio('ultimate', caster.pos, 0.9);
      }
      break;
    }

    case 'ahri': {
      if (slot === 'Q') {
        ctx.spawnProjectile({
          sourceId: caster.id,
          sourceKind: 'champion',
          team: caster.team,
          pos: { ...caster.pos },
          startPos: { ...caster.pos },
          dir,
          speed: 25,
          maxRange: spec.range,
          radius: 1.15,
          color: '#38bdf8',
          damage: 50 + rank * 28 + ap * 0.48,
          damageType: 'magic',
          pierceCount: -1,
          isAutoAttack: false,
          abilityTag: 'ahri_q_out',
        });
      } else if (slot === 'W') {
        caster.effects.speedBoostTimer = 2.0;
        caster.effects.speedBoostAmount = 0.38;
        const nearby = enemies
          .filter((e) => dist(caster.pos, e.pos) <= 9.5)
          .sort((a, b) => (a.kind === 'champion' ? 0 : 1) - (b.kind === 'champion' ? 0 : 1) || dist(caster.pos, a.pos) - dist(caster.pos, b.pos));
        for (let i = 0; i < 3; i++) {
          const tgt = nearby[i % Math.max(1, nearby.length)];
          if (!tgt) break;
          ctx.spawnProjectile({
            sourceId: caster.id,
            sourceKind: 'champion',
            team: caster.team,
            pos: { x: caster.pos.x + Math.cos(i * 2.1) * 1.1, z: caster.pos.z + Math.sin(i * 2.1) * 1.1 },
            startPos: { ...caster.pos },
            dir: dirBetween(caster.pos, tgt.pos),
            speed: 24,
            maxRange: 14,
            radius: 0.7,
            color: '#fb7185',
            homingTargetId: tgt.id,
            damage: 32 + rank * 16 + ap * 0.28,
            damageType: 'magic',
            pierceCount: 0,
            isAutoAttack: false,
            abilityTag: 'ahri_w',
          });
        }
        ctx.emitVfx('ring_burst', caster.pos, '#fb7185', { radius: 2.5, ttl: 0.35 });
      } else if (slot === 'E') {
        ctx.spawnProjectile({
          sourceId: caster.id,
          sourceKind: 'champion',
          team: caster.team,
          pos: { ...caster.pos },
          startPos: { ...caster.pos },
          dir,
          speed: 26,
          maxRange: spec.range,
          radius: 1.0,
          color: '#f472b6',
          damage: 75 + rank * 32 + ap * 0.6,
          damageType: 'magic',
          pierceCount: 0,
          isAutoAttack: false,
          abilityTag: 'ahri_e',
        });
      } else if (slot === 'R') {
        caster.effects.ahriRCharges = 2; // plus this first cast = 3 total dashes
        caster.effects.ahriRWindowTimer = 10;
        executeAhriDash(ctx, caster, targetPos, true);
      }
      break;
    }

    case 'lux': {
      if (slot === 'Q') {
        ctx.spawnProjectile({
          sourceId: caster.id,
          sourceKind: 'champion',
          team: caster.team,
          pos: { ...caster.pos },
          startPos: { ...caster.pos },
          dir,
          speed: 25,
          maxRange: spec.range,
          radius: 1.0,
          color: '#fef08a',
          damage: 80 + rank * 38 + ap * 0.65,
          damageType: 'magic',
          pierceCount: 1, // hits up to 2 targets!
          isAutoAttack: false,
          abilityTag: 'lux_q',
        });
      } else if (slot === 'W') {
        const shieldAmt = 75 + rank * 35 + ap * 0.45;
        for (const ally of ctx.champions) {
          if (ally.alive && ally.team === caster.team && dist(caster.pos, ally.pos) <= 9.5) {
            ally.effects.shield = Math.max(ally.effects.shield, shieldAmt);
            ally.effects.shieldTimer = 3.0;
            ctx.emitVfx('ring_burst', ally.pos, '#e0f2fe', { radius: 2.2, ttl: 0.4 });
          }
        }
      } else if (slot === 'E') {
        ctx.spawnGroundZone({
          sourceId: caster.id,
          team: caster.team,
          pos: clampedTarget,
          radius: spec.radius ?? 4.5,
          remaining: 0.95,
          duration: 0.95,
          tickInterval: 0.3,
          color: '#facc15',
          tag: 'lux_e',
          damage: 75 + rank * 42 + ap * 0.78,
          damageType: 'magic',
        });
      } else if (slot === 'R') {
        const endPos = {
          x: caster.pos.x + dir.x * spec.range,
          z: caster.pos.z + dir.z * spec.range,
        };
        const dmg = 280 + rank * 120 + ap * 1.15;
        for (const e of enemies) {
          if (pointToSegmentDist(e.pos, caster.pos, endPos) <= 2.2 + e.radius) {
            ctx.applyDamage(caster, e, dmg, 'magic');
            if (e.kind === 'champion') {
              e.effects.luxPassiveTimer = 5.0;
            }
          }
        }
        ctx.emitVfx('laser_beam', caster.pos, '#fef9c3', { endPos, radius: 2.2, ttl: 0.65 });
        ctx.emitAudio('ultimate', caster.pos, 0.95);
      }
      break;
    }

    case 'ezreal': {
      if (slot === 'Q') {
        ctx.spawnProjectile({
          sourceId: caster.id,
          sourceKind: 'champion',
          team: caster.team,
          pos: { ...caster.pos },
          startPos: { ...caster.pos },
          dir,
          speed: 35,
          maxRange: spec.range,
          radius: 0.9,
          color: '#38bdf8',
          damage: 35 + rank * 25 + ad * 1.25 + ap * 0.2,
          damageType: 'physical',
          pierceCount: 0,
          isAutoAttack: false,
          abilityTag: 'ezreal_q',
        });
      } else if (slot === 'W') {
        ctx.spawnProjectile({
          sourceId: caster.id,
          sourceKind: 'champion',
          team: caster.team,
          pos: { ...caster.pos },
          startPos: { ...caster.pos },
          dir,
          speed: 28,
          maxRange: spec.range,
          radius: 1.1,
          color: '#facc15',
          damage: 20,
          damageType: 'magic',
          pierceCount: -1,
          isAutoAttack: false,
          abilityTag: 'ezreal_w',
        });
      } else if (slot === 'E') {
        const oldPos = { ...caster.pos };
        caster.pos = resolveMapCollision(clampedTarget, caster.radius);
        ctx.emitVfx('flash_blink', oldPos, '#7dd3fc', { endPos: { ...caster.pos }, radius: 1.8, ttl: 0.35 });
        // Fire homing bolt at nearest enemy
        const nearest = enemies
          .filter((e) => dist(caster.pos, e.pos) <= 10.5)
          .sort((a, b) => (a.kind === 'champion' ? 0 : 1) - (b.kind === 'champion' ? 0 : 1) || dist(caster.pos, a.pos) - dist(caster.pos, b.pos))[0];
        if (nearest) {
          ctx.spawnProjectile({
            sourceId: caster.id,
            sourceKind: 'champion',
            team: caster.team,
            pos: { ...caster.pos },
            startPos: { ...caster.pos },
            dir: dirBetween(caster.pos, nearest.pos),
            speed: 30,
            maxRange: 14,
            radius: 0.8,
            color: '#7dd3fc',
            homingTargetId: nearest.id,
            damage: 80 + rank * 42 + ad * 0.5 + ap * 0.75,
            damageType: 'magic',
            pierceCount: 0,
            isAutoAttack: false,
            abilityTag: 'ezreal_e',
          });
        }
      } else if (slot === 'R') {
        ctx.spawnProjectile({
          sourceId: caster.id,
          sourceKind: 'champion',
          team: caster.team,
          pos: { ...caster.pos },
          startPos: { ...caster.pos },
          dir,
          speed: 32,
          maxRange: spec.range,
          radius: 2.5,
          color: '#fde047',
          damage: 290 + rank * 130 + ad * 1.0 + ap * 0.9,
          damageType: 'magic',
          pierceCount: -1,
          isAutoAttack: false,
          abilityTag: 'ezreal_r',
        });
        ctx.emitAudio('ultimate', caster.pos, 0.9);
      }
      break;
    }

    case 'ashe': {
      if (slot === 'Q') {
        caster.effects.asBoostTimer = 4.2;
        caster.effects.asBoostAmount = 0.4 + rank * 0.08;
        ctx.emitVfx('ring_burst', caster.pos, '#38bdf8', { radius: 2.4, ttl: 0.35 });
      } else if (slot === 'W') {
        const baseAngle = Math.atan2(dir.z, dir.x);
        const count = 7;
        const spread = 0.65;
        for (let i = 0; i < count; i++) {
          const offset = ((i / (count - 1)) - 0.5) * spread;
          const a = baseAngle + offset;
          ctx.spawnProjectile({
            sourceId: caster.id,
            sourceKind: 'champion',
            team: caster.team,
            pos: { ...caster.pos },
            startPos: { ...caster.pos },
            dir: { x: Math.cos(a), z: Math.sin(a) },
            speed: 30,
            maxRange: spec.range,
            radius: 0.75,
            color: '#7dd3fc',
            damage: 30 + rank * 16 + ad * 0.95,
            damageType: 'physical',
            pierceCount: 0,
            isAutoAttack: false,
            abilityTag: 'ashe_w',
          });
        }
      } else if (slot === 'E') {
        ctx.placeWard(caster, clampedTarget, 22, 20);
        ctx.emitVfx('ring_burst', clampedTarget, '#bae6fd', { radius: 5.5, ttl: 0.7 });
      } else if (slot === 'R') {
        ctx.spawnProjectile({
          sourceId: caster.id,
          sourceKind: 'champion',
          team: caster.team,
          pos: { ...caster.pos },
          startPos: { ...caster.pos },
          dir,
          speed: 30,
          maxRange: spec.range,
          radius: 1.8,
          color: '#0ea5e9',
          damage: 220 + rank * 140 + ap * 1.0,
          damageType: 'magic',
          pierceCount: 0,
          isAutoAttack: false,
          abilityTag: 'ashe_r',
        });
        ctx.emitAudio('ultimate', caster.pos, 0.9);
      }
      break;
    }

    case 'blitzcrank': {
      if (slot === 'Q') {
        ctx.spawnProjectile({
          sourceId: caster.id,
          sourceKind: 'champion',
          team: caster.team,
          pos: { ...caster.pos },
          startPos: { ...caster.pos },
          dir,
          speed: 31,
          maxRange: spec.range,
          radius: 1.1,
          color: '#facc15',
          damage: 95 + rank * 48 + ap * 1.0,
          damageType: 'magic',
          pierceCount: 0,
          isAutoAttack: false,
          abilityTag: 'blitz_q',
        });
      } else if (slot === 'W') {
        caster.effects.speedBoostTimer = 4.0;
        caster.effects.speedBoostAmount = 0.4;
        caster.effects.asBoostTimer = 4.0;
        caster.effects.asBoostAmount = 0.45;
        ctx.emitVfx('ring_burst', caster.pos, '#fde047', { radius: 2.6, ttl: 0.35 });
      } else if (slot === 'E') {
        const target = pickHostileInRange(enemies, caster.pos, targetPos, targetId, spec.range + 1.5);
        if (!target) {
          success = false;
          break;
        }
        ctx.applyDamage(caster, target, ad * 1.9 + rank * 15, 'physical');
        if (target.kind === 'champion') {
          target.effects.knockupTimer = Math.max(target.effects.knockupTimer, 1.1);
        }
        ctx.emitVfx('hit_spark', target.pos, '#fb923c', { radius: 2.5, ttl: 0.4 });
      } else if (slot === 'R') {
        const r = spec.radius ?? 6.2;
        for (const e of enemies) {
          if (dist(caster.pos, e.pos) <= r + e.radius) {
            if (e.kind === 'champion') {
              e.effects.shield = 0; // destroys shields like real Blitz R!
              e.effects.silenceTimer = Math.max(e.effects.silenceTimer, 1.25);
            }
            ctx.applyDamage(caster, e, 240 + rank * 120 + ap * 1.0, 'magic');
          }
        }
        ctx.emitVfx('ring_burst', caster.pos, '#38bdf8', { radius: r, ttl: 0.65 });
        ctx.emitAudio('ultimate', caster.pos, 0.9);
      }
      break;
    }

    case 'soraka': {
      if (slot === 'Q') {
        ctx.spawnGroundZone({
          sourceId: caster.id,
          team: caster.team,
          pos: clampedTarget,
          radius: spec.radius ?? 3.6,
          remaining: 0.45,
          duration: 0.45,
          tickInterval: 0.45,
          color: '#fde047',
          tag: 'soraka_q',
          damage: 75 + rank * 35 + ap * 0.45,
          damageType: 'magic',
        });
      } else if (slot === 'W') {
        const ally = ctx.champions
          .filter((c) => c.alive && c.team === caster.team && c.id !== caster.id && dist(caster.pos, c.pos) <= spec.range)
          .sort((a, b) => a.hp / a.stats.maxHp - b.hp / b.stats.maxHp)[0];
        const target = ally ?? caster;
        const healAmt = 100 + rank * 42 + ap * 0.65;
        ctx.healChampion(target, healAmt);
        ctx.emitVfx('heal_ring', target.pos, '#34d399', { radius: 2.6, ttl: 0.55 });
      } else if (slot === 'E') {
        ctx.spawnGroundZone({
          sourceId: caster.id,
          team: caster.team,
          pos: clampedTarget,
          radius: spec.radius ?? 3.8,
          remaining: 1.2,
          duration: 1.2,
          tickInterval: 0.4,
          color: '#c084fc',
          tag: 'soraka_e',
          damage: 70 + rank * 35 + ap * 0.5,
          damageType: 'magic',
        });
      } else if (slot === 'R') {
        for (const ally of ctx.champions) {
          if (ally.alive && ally.team === caster.team) {
            const baseHeal = 175 + rank * 110 + ap * 0.65;
            const bonus = ally.hp / ally.stats.maxHp < 0.4 ? 1.45 : 1.0;
            ctx.healChampion(ally, baseHeal * bonus);
            ctx.emitVfx('heal_ring', ally.pos, '#4ade80', { radius: 3.4, ttl: 0.8 });
          }
        }
        ctx.emitAudio('ultimate', caster.pos, 0.9);
      }
      break;
    }

    case 'yasuo': {
      if (slot === 'Q') {
        const isCrit = Math.random() < caster.stats.critChance;
        const dmg = (35 + rank * 25 + ad * 1.05) * (isCrit ? 1.65 : 1.0);
        if (caster.effects.yasuoQStacks >= 2 && caster.effects.yasuoQTimer > 0) {
          // Q3 Gathering Storm Tornado!
          caster.effects.yasuoQStacks = 0;
          caster.effects.yasuoQTimer = 0;
          ctx.spawnProjectile({
            sourceId: caster.id,
            sourceKind: 'champion',
            team: caster.team,
            pos: { ...caster.pos },
            startPos: { ...caster.pos },
            dir,
            speed: 25,
            maxRange: 14.5,
            radius: 1.5,
            color: '#7dd3fc',
            damage: dmg * 1.15,
            damageType: 'physical',
            pierceCount: -1,
            isAutoAttack: false,
            abilityTag: 'yasuo_q3',
          });
          ctx.emitVfx('wind_slash', caster.pos, '#7dd3fc', { endPos: { x: caster.pos.x + dir.x * 8, z: caster.pos.z + dir.z * 8 }, ttl: 0.45 });
          ctx.emitAudio('wind_slash', caster.pos, 0.85);
        } else {
          // Fast linear thrust!
          const endPos = { x: caster.pos.x + dir.x * spec.range, z: caster.pos.z + dir.z * spec.range };
          let hitAny = false;
          for (const e of enemies) {
            if (pointToSegmentDist(e.pos, caster.pos, endPos) <= 1.2 + e.radius) {
              ctx.applyDamage(caster, e, dmg, 'physical');
              ctx.emitVfx('hit_spark', e.pos, '#38bdf8', { radius: 1.6, ttl: 0.28 });
              hitAny = true;
            }
          }
          if (hitAny) {
            caster.effects.yasuoQStacks = Math.min(2, caster.effects.yasuoQStacks + 1);
            caster.effects.yasuoQTimer = 6.5;
          }
          ctx.emitVfx('wind_slash', caster.pos, '#38bdf8', { endPos, radius: 1.2, ttl: 0.25 });
          ctx.emitAudio('wind_slash', caster.pos, 0.65);
        }
      } else if (slot === 'W') {
        // Real Wind Wall that blocks enemy projectiles!
        const center = { x: caster.pos.x + dir.x * 4.5, z: caster.pos.z + dir.z * 4.5 };
        const perp = { x: -dir.z, z: dir.x };
        const halfLen = 2.6 + rank * 0.45;
        ctx.spawnWindWall({
          team: caster.team,
          ownerId: caster.id,
          center,
          a: { x: center.x - perp.x * halfLen, z: center.z - perp.z * halfLen },
          b: { x: center.x + perp.x * halfLen, z: center.z + perp.z * halfLen },
          facing: Math.atan2(dir.x, dir.z),
          remaining: 3.5,
          maxDuration: 3.5,
        });
        ctx.emitAudio('wind_slash', center, 0.8);
      } else if (slot === 'E') {
        const target = pickHostileInRange(enemies, caster.pos, targetPos, targetId, spec.range + 1.5);
        if (!target) {
          success = false;
          break;
        }
        const dashDir = dirBetween(caster.pos, target.pos);
        const through = resolveMapCollision(
          { x: target.pos.x + dashDir.x * 2.5, z: target.pos.z + dashDir.z * 2.5 },
          caster.radius,
        );
        caster.dashState = {
          startPos: { ...caster.pos },
          endPos: through,
          elapsed: 0,
          duration: 0.2,
        };
        ctx.applyDamage(caster, target, 65 + rank * 22 + ap * 0.6 + ad * 0.25, 'magic');
        ctx.emitVfx('wind_slash', caster.pos, '#60a5fa', { endPos: through, ttl: 0.3 });
      } else if (slot === 'R') {
        // Prefer an airborne enemy champion, or allow casting on a close enemy champion as fallback for responsive play
        const airborne = ctx.champions
          .filter((c) => c.alive && c.team !== caster.team && c.effects.knockupTimer > 0 && dist(caster.pos, c.pos) <= spec.range)
          .sort((a, b) => dist(targetPos, a.pos) - dist(targetPos, b.pos))[0];
        const target = airborne ?? pickEnemyChampion(ctx, caster, targetPos, targetId, 8.5);
        if (!target) {
          success = false;
          break;
        }
        const blinkDest = resolveMapCollision({ x: target.pos.x - dir.x * 1.6, z: target.pos.z - dir.z * 1.6 }, caster.radius);
        ctx.emitVfx('flash_blink', caster.pos, '#38bdf8', { endPos: blinkDest, radius: 2.5, ttl: 0.5 });
        caster.pos = blinkDest;
        // Refresh full Flow shield
        caster.effects.shield = Math.max(caster.effects.shield, 120 + caster.level * 18);
        caster.effects.shieldTimer = 3.0;
        for (const e of ctx.champions) {
          if (e.alive && e.team !== caster.team && dist(target.pos, e.pos) <= 5.5) {
            e.effects.knockupTimer = Math.max(e.effects.knockupTimer, 1.0);
            ctx.applyDamage(caster, e, 220 + rank * 140 + ad * 1.45, 'physical');
            ctx.emitVfx('wind_slash', caster.pos, '#7dd3fc', { endPos: e.pos, ttl: 0.6 });
          }
        }
        ctx.emitAudio('ultimate', target.pos, 0.95);
      }
      break;
    }

    case 'zed': {
      if (slot === 'Q') {
        const fireShuriken = (origin: Vec2) => {
          ctx.spawnProjectile({
            sourceId: caster.id,
            sourceKind: 'champion',
            team: caster.team,
            pos: { ...origin },
            startPos: { ...origin },
            dir: dirBetween(origin, targetPos),
            speed: 32,
            maxRange: spec.range,
            radius: 0.95,
            color: '#ef4444',
            damage: 75 + rank * 35 + ad * 1.05,
            damageType: 'physical',
            pierceCount: -1,
            isAutoAttack: false,
            abilityTag: 'zed_q',
          });
        };
        fireShuriken(caster.pos);
        if (caster.effects.zedShadowTimer > 0 && caster.effects.zedShadowPos) {
          fireShuriken(caster.effects.zedShadowPos);
        }
        ctx.emitAudio('wind_slash', caster.pos, 0.7);
      } else if (slot === 'W') {
        caster.effects.zedShadowPos = resolveMapCollision(clampedTarget, caster.radius);
        caster.effects.zedShadowTimer = 5.0;
        ctx.emitVfx('flash_blink', caster.pos, '#dc2626', { endPos: caster.effects.zedShadowPos, radius: 1.8, ttl: 0.45 });
      } else if (slot === 'E') {
        const slashAt = (origin: Vec2) => {
          const r = spec.radius ?? 4.5;
          for (const e of enemies) {
            if (dist(origin, e.pos) <= r + e.radius) {
              ctx.applyDamage(caster, e, 65 + rank * 26 + ad * 0.72, 'physical');
              if (e.kind === 'champion') {
                e.effects.slowTimer = Math.max(e.effects.slowTimer, 1.5);
                e.effects.slowAmount = Math.max(e.effects.slowAmount, 0.35);
              }
            }
          }
          ctx.emitVfx('ring_burst', origin, '#ef4444', { radius: r, ttl: 0.35 });
        };
        slashAt(caster.pos);
        if (caster.effects.zedShadowTimer > 0 && caster.effects.zedShadowPos) {
          slashAt(caster.effects.zedShadowPos);
        }
      } else if (slot === 'R') {
        const target = pickEnemyChampion(ctx, caster, targetPos, targetId, spec.range);
        if (!target) {
          success = false;
          break;
        }
        // Leave shadow at cast position and blink behind target!
        caster.effects.zedShadowPos = { ...caster.pos };
        caster.effects.zedShadowTimer = 6.0;
        const behind = resolveMapCollision({ x: target.pos.x + dir.x * 1.8, z: target.pos.z + dir.z * 1.8 }, caster.radius);
        ctx.emitVfx('flash_blink', caster.pos, '#b91c1c', { endPos: behind, radius: 2.6, ttl: 0.55 });
        caster.pos = behind;
        target.effects.zedMarkTimer = 2.8;
        target.effects.zedMarkSourceId = caster.id;
        target.effects.zedMarkStoredDamage = 0;
        ctx.applyDamage(caster, target, 90 + rank * 45 + ad * 0.6, 'physical');
        ctx.emitVfx('ring_burst', target.pos, '#dc2626', { radius: 2.8, ttl: 0.65 });
        ctx.emitAudio('ultimate', target.pos, 0.95);
      }
      break;
    }

    case 'jinx': {
      if (slot === 'Q') {
        caster.effects.jinxRocketMode = !caster.effects.jinxRocketMode;
        ctx.emitVfx('ring_burst', caster.pos, caster.effects.jinxRocketMode ? '#f97316' : '#38bdf8', { radius: 2.0, ttl: 0.3 });
      } else if (slot === 'W') {
        ctx.spawnProjectile({
          sourceId: caster.id,
          sourceKind: 'champion',
          team: caster.team,
          pos: { ...caster.pos },
          startPos: { ...caster.pos },
          dir,
          speed: 38,
          maxRange: spec.range,
          radius: 0.9,
          color: '#ec4899',
          damage: 60 + rank * 42 + ad * 1.4,
          damageType: 'physical',
          pierceCount: 0,
          isAutoAttack: false,
          abilityTag: 'jinx_w',
        });
      } else if (slot === 'E') {
        const perp = { x: -dir.z, z: dir.x };
        for (const offset of [-1.9, 0, 1.9]) {
          const p = resolveMapCollision({ x: clampedTarget.x + perp.x * offset, z: clampedTarget.z + perp.z * offset }, 0.8);
          ctx.spawnTrap({
            team: caster.team,
            ownerId: caster.id,
            pos: p,
            radius: 1.65,
            remaining: 5.5,
            armDelay: 0.45,
            tag: 'jinx_e',
            damage: 75 + rank * 45 + ap * 0.9,
            color: '#facc15',
          });
        }
      } else if (slot === 'R') {
        ctx.spawnProjectile({
          sourceId: caster.id,
          sourceKind: 'champion',
          team: caster.team,
          pos: { ...caster.pos },
          startPos: { ...caster.pos },
          dir,
          speed: 34,
          maxRange: spec.range,
          radius: 1.9,
          color: '#f43f5e',
          damage: 280 + rank * 145 + ad * 1.35,
          damageType: 'physical',
          pierceCount: 0,
          isAutoAttack: false,
          abilityTag: 'jinx_r',
        });
        ctx.emitAudio('ultimate', caster.pos, 0.95);
      }
      break;
    }

    case 'vayne': {
      if (slot === 'Q') {
        const dest = resolveMapCollision(clampPointInRange(caster.pos, targetPos, spec.range), caster.radius);
        caster.dashState = {
          startPos: { ...caster.pos },
          endPos: dest,
          elapsed: 0,
          duration: 0.18,
        };
        caster.effects.vayneQBuffTimer = 5.0;
        if (caster.effects.vayneRTimer > 0) {
          caster.effects.vayneStealthTimer = 1.1;
          caster.effects.speedBoostTimer = Math.max(caster.effects.speedBoostTimer, 1.1);
          caster.effects.speedBoostAmount = Math.max(caster.effects.speedBoostAmount, 0.35);
        }
        ctx.emitVfx('flash_blink', caster.pos, '#c084fc', { endPos: dest, radius: 1.6, ttl: 0.3 });
      } else if (slot === 'W') {
        caster.effects.asBoostTimer = 3.5;
        caster.effects.asBoostAmount = 0.25 + rank * 0.06;
        ctx.emitVfx('ring_burst', caster.pos, '#e2e8f0', { radius: 2.2, ttl: 0.35 });
      } else if (slot === 'E') {
        const target = pickHostileInRange(enemies, caster.pos, targetPos, targetId, spec.range + 1.0);
        if (!target) {
          success = false;
          break;
        }
        const pushDir = dirBetween(caster.pos, target.pos);
        const rawEnd = { x: target.pos.x + pushDir.x * 7.2, z: target.pos.z + pushDir.z * 7.2 };
        // Check if knockback collides with any jungle wall -> Wall Condemn Stun!
        let hitWall = rawEnd.x < 3 || rawEnd.x > 137 || rawEnd.z < 3 || rawEnd.z > 137;
        for (const w of WALL_OBSTACLES) {
          if (pointToSegmentDist({ x: w.x, z: w.z }, target.pos, rawEnd) <= w.radius + target.radius + 0.5) {
            hitWall = true;
            break;
          }
        }
        const finalPos = resolveMapCollision(rawEnd, target.radius);
        if (target.kind === 'champion') {
          target.dashState = { startPos: { ...target.pos }, endPos: finalPos, elapsed: 0, duration: 0.25 };
          if (hitWall) target.effects.stunTimer = Math.max(target.effects.stunTimer, 1.5);
        } else {
          target.pos = finalPos;
        }
        const baseDmg = 60 + rank * 35 + ad * 0.55;
        ctx.applyDamage(caster, target, hitWall ? baseDmg * 2.1 : baseDmg, 'physical');
        ctx.emitVfx('hit_spark', finalPos, hitWall ? '#fde047' : '#a855f7', { radius: hitWall ? 3.2 : 1.8, ttl: 0.45 });
      } else if (slot === 'R') {
        caster.effects.vayneRTimer = 10.0;
        caster.effects.speedBoostTimer = Math.max(caster.effects.speedBoostTimer, 3.0);
        caster.effects.speedBoostAmount = Math.max(caster.effects.speedBoostAmount, 0.28);
        ctx.emitVfx('ring_burst', caster.pos, '#7c3aed', { radius: 3.4, ttl: 0.65 });
        ctx.emitAudio('ultimate', caster.pos, 0.9);
      }
      break;
    }

    case 'thresh': {
      if (slot === 'Q') {
        ctx.spawnProjectile({
          sourceId: caster.id,
          sourceKind: 'champion',
          team: caster.team,
          pos: { ...caster.pos },
          startPos: { ...caster.pos },
          dir,
          speed: 30,
          maxRange: spec.range,
          radius: 1.05,
          color: '#10b981',
          damage: 90 + rank * 45 + ap * 0.85,
          damageType: 'magic',
          pierceCount: 0,
          isAutoAttack: false,
          abilityTag: 'thresh_q',
        });
      } else if (slot === 'W') {
        const shieldAmt = 95 + rank * 42 + caster.effects.threshSouls * 3 + ap * 0.5;
        for (const ally of ctx.champions) {
          if (ally.alive && ally.team === caster.team && dist(clampedTarget, ally.pos) <= (spec.radius ?? 5.5)) {
            ally.effects.shield = Math.max(ally.effects.shield, shieldAmt);
            ally.effects.shieldTimer = 3.5;
            ally.effects.speedBoostTimer = Math.max(ally.effects.speedBoostTimer, 2.0);
            ally.effects.speedBoostAmount = Math.max(ally.effects.speedBoostAmount, 0.25);
          }
        }
        ctx.emitVfx('heal_ring', clampedTarget, '#34d399', { radius: 5.5, ttl: 0.7 });
      } else if (slot === 'E') {
        const r = spec.radius ?? 5.8;
        for (const e of enemies) {
          if (dist(caster.pos, e.pos) <= r + e.radius) {
            ctx.applyDamage(caster, e, 75 + rank * 35 + ap * 0.6, 'magic');
            if (e.kind === 'champion') {
              e.effects.slowTimer = Math.max(e.effects.slowTimer, 1.6);
              e.effects.slowAmount = Math.max(e.effects.slowAmount, 0.42);
              e.effects.knockupTimer = Math.max(e.effects.knockupTimer, 0.35);
            }
          }
        }
        ctx.emitVfx('ring_burst', caster.pos, '#6ee7b7', { radius: r, ttl: 0.42 });
      } else if (slot === 'R') {
        // Pentagon Spectral Box walls!
        const r = spec.radius ?? 5.8;
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * Math.PI * 2;
          const p = resolveMapCollision({ x: caster.pos.x + Math.cos(a) * r, z: caster.pos.z + Math.sin(a) * r }, 1.2);
          ctx.spawnTrap({
            team: caster.team,
            ownerId: caster.id,
            pos: p,
            radius: 2.3,
            remaining: 5.0,
            armDelay: 0.15,
            tag: 'thresh_r',
            damage: 240 + rank * 135 + ap * 1.0,
            color: '#10b981',
          });
        }
        ctx.emitVfx('ring_burst', caster.pos, '#10b981', { radius: r, ttl: 0.85 });
        ctx.emitAudio('ultimate', caster.pos, 0.9);
      }
      break;
    }

    case 'malphite': {
      if (slot === 'Q') {
        const target = pickHostileInRange(enemies, caster.pos, targetPos, targetId, spec.range + 1.0);
        if (!target) {
          success = false;
          break;
        }
        ctx.spawnProjectile({
          sourceId: caster.id,
          sourceKind: 'champion',
          team: caster.team,
          pos: { ...caster.pos },
          startPos: { ...caster.pos },
          dir: dirBetween(caster.pos, target.pos),
          speed: 25,
          maxRange: 18,
          radius: 0.9,
          color: '#f97316',
          homingTargetId: target.id,
          damage: 75 + rank * 42 + ap * 0.65,
          damageType: 'magic',
          pierceCount: 0,
          isAutoAttack: false,
          abilityTag: 'malphite_q',
        });
        caster.effects.speedBoostTimer = Math.max(caster.effects.speedBoostTimer, 3.0);
        caster.effects.speedBoostAmount = Math.max(caster.effects.speedBoostAmount, 0.3);
      } else if (slot === 'W') {
        caster.effects.malphiteWTimer = 5.0;
        ctx.emitVfx('ring_burst', caster.pos, '#fb923c', { radius: 2.8, ttl: 0.4 });
      } else if (slot === 'E') {
        const r = spec.radius ?? 5.2;
        const dmg = 70 + rank * 35 + caster.stats.armor * 0.45 + ap * 0.55;
        for (const e of enemies) {
          if (dist(caster.pos, e.pos) <= r + e.radius) {
            ctx.applyDamage(caster, e, dmg, 'magic');
            if (e.kind === 'champion') {
              e.effects.slowTimer = Math.max(e.effects.slowTimer, 2.0);
              e.effects.slowAmount = Math.max(e.effects.slowAmount, 0.3);
            }
          }
        }
        ctx.emitVfx('ring_burst', caster.pos, '#ea580c', { radius: r, ttl: 0.45 });
        ctx.emitAudio('explosion', caster.pos, 0.7);
      } else if (slot === 'R') {
        const dest = resolveMapCollision(clampedTarget, caster.radius);
        caster.dashState = {
          startPos: { ...caster.pos },
          endPos: dest,
          elapsed: 0,
          duration: 0.28,
          onArrive: 'malphite_r',
        };
        ctx.emitAudio('ultimate', dest, 0.95);
      }
      break;
    }
  }

  if (!success) return false;

  caster.mana = Math.max(0, caster.mana - manaCost);
  caster.abilityCooldowns[slot] = finalCd;
  caster.castAnimTimer = 0.28;
  if (spec.targeting !== 'self') {
    caster.facing = angleBetween(caster.pos, targetPos);
  }
  if (slot !== 'R') {
    ctx.emitAudio('ability_cast', caster.pos, 0.65);
  }
  return true;
}

export function castSummonerSpell(
  ctx: AbilityContext,
  caster: ChampionEntity,
  index: 0 | 1,
  targetPos: Vec2,
  targetId?: string,
): boolean {
  if (!caster.alive) return false;
  if (caster.summonerCooldowns[index] > 0) return false;
  const spell: SummonerSpellId = caster.summonerSpells[index];

  if (spell === 'flash') {
    if (isImmobilized(caster.effects)) return false;
    const oldPos = { ...caster.pos };
    const dest = resolveMapCollision(clampPointInRange(caster.pos, targetPos, 8.8), caster.radius);
    caster.pos = dest;
    caster.recallTimer = 0;
    caster.summonerCooldowns[index] = 120;
    ctx.emitVfx('flash_blink', oldPos, '#fde047', { endPos: { ...dest }, radius: 2.2, ttl: 0.45 });
    ctx.emitAudio('flash', dest, 0.8);
    return true;
  }

  if (spell === 'heal') {
    const healAmt = 110 + caster.level * 18;
    ctx.healChampion(caster, healAmt);
    caster.effects.speedBoostTimer = Math.max(caster.effects.speedBoostTimer, 1.5);
    caster.effects.speedBoostAmount = Math.max(caster.effects.speedBoostAmount, 0.3);
    ctx.emitVfx('heal_ring', caster.pos, '#4ade80', { radius: 3.0, ttl: 0.55 });
    const ally = ctx.champions
      .filter((c) => c.alive && c.team === caster.team && c.id !== caster.id && dist(caster.pos, c.pos) <= 10)
      .sort((a, b) => a.hp / a.stats.maxHp - b.hp / b.stats.maxHp)[0];
    if (ally) {
      ctx.healChampion(ally, healAmt);
      ctx.emitVfx('heal_ring', ally.pos, '#4ade80', { radius: 3.0, ttl: 0.55 });
    }
    caster.summonerCooldowns[index] = 95;
    ctx.emitAudio('ability_cast', caster.pos, 0.75);
    return true;
  }

  if (spell === 'ignite') {
    const target = pickEnemyChampion(ctx, caster, targetPos, targetId, 9.5);
    if (!target) return false;
    target.effects.igniteTimer = 5.0;
    target.effects.igniteSourceId = caster.id;
    caster.summonerCooldowns[index] = 85;
    ctx.emitVfx('hit_spark', target.pos, '#f97316', { radius: 2.2, ttl: 0.5 });
    ctx.emitAudio('ability_cast', target.pos, 0.75);
    return true;
  }

  return false;
}

function executeAhriDash(
  ctx: AbilityContext,
  caster: ChampionEntity,
  targetPos: Vec2,
  isFirstCast: boolean,
): boolean {
  if (isImmobilized(caster.effects)) return false;
  if (!isFirstCast) {
    caster.effects.ahriRCharges -= 1;
  }
  const dest = resolveMapCollision(clampPointInRange(caster.pos, targetPos, 7.2), caster.radius);
  caster.dashState = {
    startPos: { ...caster.pos },
    endPos: dest,
    elapsed: 0,
    duration: 0.24,
  };
  caster.facing = angleBetween(caster.pos, dest);
  caster.castAnimTimer = 0.25;
  const rank = caster.abilityRanks.R;
  const enemies = ctx
    .getHostileTargets(caster.team, false)
    .filter((e) => dist(dest, e.pos) <= 10.5)
    .sort((a, b) => (a.kind === 'champion' ? 0 : 1) - (b.kind === 'champion' ? 0 : 1) || dist(dest, a.pos) - dist(dest, b.pos))
    .slice(0, 3);
  for (const e of enemies) {
    ctx.spawnProjectile({
      sourceId: caster.id,
      sourceKind: 'champion',
      team: caster.team,
      pos: { ...dest },
      startPos: { ...dest },
      dir: dirBetween(dest, e.pos),
      speed: 26,
      maxRange: 14,
      radius: 0.75,
      color: '#818cf8',
      homingTargetId: e.id,
      damage: 65 + rank * 35 + caster.stats.ap * 0.35,
      damageType: 'magic',
      pierceCount: 0,
      isAutoAttack: false,
      abilityTag: 'ahri_r',
    });
  }
  ctx.emitVfx('flash_blink', caster.pos, '#818cf8', { endPos: dest, radius: 2.2, ttl: 0.4 });
  ctx.emitAudio('ultimate', dest, 0.8);
  return true;
}

function triggerLeePassive(caster: ChampionEntity): void {
  caster.effects.asBoostTimer = 3.0;
  caster.effects.asBoostAmount = 0.4;
}

export function applyBleed(target: ChampionEntity, sourceId: string): void {
  target.effects.bleedStacks = Math.min(5, target.effects.bleedStacks + 1);
  target.effects.bleedTimer = 5.0;
  target.effects.bleedSourceId = sourceId;
}

function clampPointInRange(origin: Vec2, target: Vec2, maxRange: number): Vec2 {
  const d = dist(origin, target);
  if (d <= maxRange || d < 1e-4) return { ...target };
  const dir = dirBetween(origin, target);
  return { x: origin.x + dir.x * maxRange, z: origin.z + dir.z * maxRange };
}

function pickEnemyChampion(
  ctx: AbilityContext,
  caster: ChampionEntity,
  targetPos: Vec2,
  targetId: string | undefined,
  range: number,
): ChampionEntity | null {
  if (targetId) {
    const found = ctx.champions.find((c) => c.id === targetId && c.alive && c.team !== caster.team);
    if (found && dist(caster.pos, found.pos) <= range + found.radius) return found;
  }
  const inRange = ctx.champions.filter(
    (c) => c.alive && c.team !== caster.team && dist(caster.pos, c.pos) <= range + c.radius + 1.0,
  );
  if (inRange.length === 0) return null;
  inRange.sort((a, b) => dist(targetPos, a.pos) - dist(targetPos, b.pos));
  return inRange[0];
}

function pickHostileInRange(
  enemies: CombatEntity[],
  origin: Vec2,
  targetPos: Vec2,
  targetId: string | undefined,
  range: number,
): CombatEntity | null {
  if (targetId) {
    const found = enemies.find((e) => e.id === targetId && e.alive);
    if (found && dist(origin, found.pos) <= range + found.radius) return found;
  }
  const inRange = enemies.filter((e) => e.alive && dist(origin, e.pos) <= range + e.radius);
  if (inRange.length === 0) return null;
  inRange.sort((a, b) => dist(targetPos, a.pos) - dist(targetPos, b.pos));
  return inRange[0];
}
