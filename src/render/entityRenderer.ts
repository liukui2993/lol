import * as THREE from 'three';
import { GameEngine } from '../core/gameEngine';
import { MinionEntity, MonsterEntity, Team, Vec2, VfxEvent } from '../core/types';
import { ChampionRig, createChampionRig, updateChampionRig } from './championMesh';
import { modelRegistry } from './modelLoader';

interface SimpleHpEntity {
  group: THREE.Group;
  hpBarFg: THREE.Mesh;
  hpBarBg: THREE.Mesh;
}

interface Particle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
}

export class EntityRenderer {
  private scene: THREE.Scene;
  private championRigs = new Map<string, ChampionRig>();
  private minionMeshes = new Map<string, SimpleHpEntity>();
  private monsterMeshes = new Map<string, SimpleHpEntity>();
  private wardMeshes = new Map<string, THREE.Group>();
  private windWallMeshes = new Map<string, THREE.Mesh>();
  private trapMeshes = new Map<string, THREE.Group>();
  private zedShadowMeshes = new Map<string, THREE.Mesh>();
  private projMeshes = new Map<string, THREE.Mesh>();
  private zoneMeshes = new Map<string, THREE.Mesh>();
  private vfxMeshes = new Map<number, THREE.Object3D>();
  private structureBars = new Map<string, { bg: THREE.Mesh; fg: THREE.Mesh }>();
  private particles: Particle[] = [];
  private rangeRing: THREE.Mesh;
  private elapsed = 0;

  constructor(scene: THREE.Scene, engine: GameEngine, viewerTeam: Team) {
    this.scene = scene;

    // Ground Attack/Skill Range Indicator Ring for player
    this.rangeRing = new THREE.Mesh(
      new THREE.RingGeometry(0.95, 1.0, 64),
      new THREE.MeshBasicMaterial({
        color: '#38bdf8',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.48,
        depthWrite: false,
      }),
    );
    this.rangeRing.rotation.x = -Math.PI / 2;
    this.rangeRing.position.y = 0.19;
    this.rangeRing.visible = false;
    this.scene.add(this.rangeRing);

    for (const c of engine.champions) {
      const rig = createChampionRig(c, viewerTeam);
      this.scene.add(rig.root);
      this.championRigs.set(c.id, rig);
    }
    for (const m of engine.monsters) {
      const vis = this.createMonsterMesh(m);
      this.scene.add(vis.group);
      this.monsterMeshes.set(m.id, vis);
    }
    for (const s of [...engine.turrets, ...engine.inhibitors, ...engine.nexuses]) {
      const bar = this.createWorldHpBar(s.kind === 'nexus' ? 4.8 : 3.4, s.team === viewerTeam ? '#38bdf8' : '#ef4444');
      const y = s.kind === 'turret' ? 8.8 : s.kind === 'nexus' ? 6.6 : 4.8;
      bar.bg.position.set(s.pos.x, y, s.pos.z);
      bar.fg.position.set(s.pos.x, y, s.pos.z + 0.02);
      this.scene.add(bar.bg);
      this.scene.add(bar.fg);
      this.structureBars.set(s.id, bar);
    }
  }

  setRangeIndicator(pos: Vec2 | null, radius: number, color = '#38bdf8'): void {
    if (!pos || radius <= 0) {
      this.rangeRing.visible = false;
      return;
    }
    this.rangeRing.visible = true;
    this.rangeRing.position.set(pos.x, 0.19, pos.z);
    this.rangeRing.scale.setScalar(radius);
    (this.rangeRing.material as THREE.MeshBasicMaterial).color.set(color);
  }

  update(engine: GameEngine, viewerTeam: Team, dt: number): void {
    this.elapsed += dt;

    // 1. Champions + Zed Shadow Clones
    const activeShadows = new Set<string>();
    for (const c of engine.champions) {
      const rig = this.championRigs.get(c.id);
      if (!rig) continue;
      const visible = c.team === viewerTeam || engine.fog.isVisibleTo(c.pos, viewerTeam);
      updateChampionRig(rig, c, viewerTeam, visible, dt, this.elapsed);

      if (c.defId === 'zed' && c.effects.zedShadowTimer > 0 && c.effects.zedShadowPos) {
        activeShadows.add(c.id);
        let sh = this.zedShadowMeshes.get(c.id);
        if (!sh) {
          sh = new THREE.Mesh(
            new THREE.CapsuleGeometry(0.45, 1.35, 6, 10),
            new THREE.MeshStandardMaterial({
              color: '#09090b',
              emissive: '#dc2626',
              emissiveIntensity: 0.9,
              transparent: true,
              opacity: 0.72,
            }),
          );
          this.scene.add(sh);
          this.zedShadowMeshes.set(c.id, sh);
        }
        sh.position.set(c.effects.zedShadowPos.x, 1.15, c.effects.zedShadowPos.z);
        sh.rotation.y += dt * 3;
      }
    }
    for (const [id, mesh] of this.zedShadowMeshes.entries()) {
      if (!activeShadows.has(id)) {
        this.scene.remove(mesh);
        this.zedShadowMeshes.delete(id);
      }
    }

    // 2. Minions
    const aliveMinionIds = new Set<string>();
    for (const m of engine.minions) {
      if (!m.alive) continue;
      aliveMinionIds.add(m.id);
      let vis = this.minionMeshes.get(m.id);
      if (!vis) {
        vis = this.createMinionMesh(m, viewerTeam);
        this.scene.add(vis.group);
        this.minionMeshes.set(m.id, vis);
      }
      const visible = m.team === viewerTeam || engine.fog.isVisibleTo(m.pos, viewerTeam);
      vis.group.visible = visible;
      if (visible) {
        vis.group.position.set(m.pos.x, 0, m.pos.z);
        vis.group.children[0].rotation.y = m.facing;
        const ratio = Math.max(0.01, m.hp / m.maxHp);
        vis.hpBarFg.scale.x = ratio;
        vis.hpBarFg.position.x = -(1 - ratio) * 0.75;
      }
    }
    for (const [id, vis] of this.minionMeshes.entries()) {
      if (!aliveMinionIds.has(id)) {
        this.scene.remove(vis.group);
        this.minionMeshes.delete(id);
      }
    }

    // 3. Jungle Monsters
    for (const m of engine.monsters) {
      const vis = this.monsterMeshes.get(m.id);
      if (!vis) continue;
      const visible = m.alive && engine.fog.isVisibleTo(m.pos, viewerTeam);
      vis.group.visible = visible;
      if (visible) {
        vis.group.position.set(m.pos.x, 0, m.pos.z);
        vis.group.children[0].rotation.y = m.facing;
        if (m.monsterType === 'dragon') {
          vis.group.children[0].position.y = Math.sin(this.elapsed * 3.5) * 0.35;
        }
        const ratio = Math.max(0.01, m.hp / m.maxHp);
        vis.hpBarFg.scale.x = ratio;
        vis.hpBarFg.position.x = -(1 - ratio) * 1.4;
      }
    }

    // 4. Structure HP bars
    for (const s of [...engine.turrets, ...engine.inhibitors, ...engine.nexuses]) {
      const bar = this.structureBars.get(s.id);
      if (!bar) continue;
      bar.bg.visible = s.alive;
      bar.fg.visible = s.alive;
      if (s.alive) {
        const w = s.kind === 'nexus' ? 4.8 : 3.4;
        const ratio = Math.max(0.01, s.hp / s.maxHp);
        bar.fg.scale.x = ratio;
        bar.fg.position.x = s.pos.x - (1 - ratio) * (w * 0.5);
      }
    }

    // 5. Yasuo Wind Walls!
    const activeWW = new Set<string>();
    for (const ww of engine.windWalls) {
      activeWW.add(ww.id);
      let mesh = this.windWallMeshes.get(ww.id);
      if (!mesh) {
        const len = Math.hypot(ww.b.x - ww.a.x, ww.b.z - ww.a.z);
        mesh = new THREE.Mesh(
          new THREE.BoxGeometry(len, 3.4, 0.32),
          new THREE.MeshStandardMaterial({
            color: '#7dd3fc',
            emissive: '#38bdf8',
            emissiveIntensity: 1.4,
            transparent: true,
            opacity: 0.52,
            depthWrite: false,
          }),
        );
        mesh.position.set(ww.center.x, 1.7, ww.center.z);
        mesh.rotation.y = ww.facing;
        this.scene.add(mesh);
        this.windWallMeshes.set(ww.id, mesh);
      }
      const mat = mesh.material as THREE.MeshStandardMaterial;
      mat.opacity = Math.min(0.55, (ww.remaining / ww.maxDuration) * 0.85);
    }
    for (const [id, mesh] of this.windWallMeshes.entries()) {
      if (!activeWW.has(id)) {
        this.scene.remove(mesh);
        this.windWallMeshes.delete(id);
      }
    }

    // 6. Traps (Jinx Chompers / Thresh Box Pillars)
    const activeTraps = new Set<string>();
    for (const tr of engine.traps) {
      activeTraps.add(tr.id);
      let g = this.trapMeshes.get(tr.id);
      if (!g) {
        g = new THREE.Group();
        if (tr.tag === 'thresh_r') {
          const pillar = new THREE.Mesh(
            new THREE.CylinderGeometry(0.28, 0.35, 3.2, 6),
            new THREE.MeshStandardMaterial({ color: '#10b981', emissive: '#10b981', emissiveIntensity: 1.8 }),
          );
          pillar.position.y = 1.6;
          g.add(pillar);
        } else {
          const bomb = new THREE.Mesh(
            new THREE.OctahedronGeometry(0.52, 0),
            new THREE.MeshStandardMaterial({ color: '#facc15', emissive: '#f97316', emissiveIntensity: 1.5 }),
          );
          bomb.position.y = 0.55;
          g.add(bomb);
        }
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(tr.radius * 0.8, tr.radius, 24),
          new THREE.MeshBasicMaterial({ color: tr.color, side: THREE.DoubleSide, transparent: true, opacity: 0.45, depthWrite: false }),
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 0.16;
        g.add(ring);
        g.position.set(tr.pos.x, 0, tr.pos.z);
        this.scene.add(g);
        this.trapMeshes.set(tr.id, g);
      }
      g.children[0].rotation.y += dt * 4;
    }
    for (const [id, g] of this.trapMeshes.entries()) {
      if (!activeTraps.has(id)) {
        this.scene.remove(g);
        this.trapMeshes.delete(id);
      }
    }

    // 7. Wards
    const activeWards = new Set<string>();
    for (const w of engine.wards) {
      if (w.team !== viewerTeam) continue;
      activeWards.add(w.id);
      let mesh = this.wardMeshes.get(w.id);
      if (!mesh) {
        mesh = new THREE.Group();
        const post = new THREE.Mesh(
          new THREE.CylinderGeometry(0.12, 0.16, 1.35, 6),
          new THREE.MeshStandardMaterial({ color: '#eab308', metalness: 0.7, roughness: 0.3 }),
        );
        post.position.y = 0.68;
        const orb = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.32, 0),
          new THREE.MeshStandardMaterial({ color: '#38bdf8', emissive: '#38bdf8', emissiveIntensity: 1.8 }),
        );
        orb.position.y = 1.55;
        mesh.add(post, orb);
        mesh.position.set(w.pos.x, 0, w.pos.z);
        this.scene.add(mesh);
        this.wardMeshes.set(w.id, mesh);
      }
      mesh.children[1].rotation.y += dt * 3;
    }
    for (const [id, mesh] of this.wardMeshes.entries()) {
      if (!activeWards.has(id)) {
        this.scene.remove(mesh);
        this.wardMeshes.delete(id);
      }
    }

    // 8. Projectiles (distinct glowing silhouettes for Tornado, Shuriken, Rocket, Crescent!)
    const activeProjs = new Set<string>();
    for (const p of engine.projectiles) {
      if (!p.alive) continue;
      activeProjs.add(p.id);
      let mesh = this.projMeshes.get(p.id);
      if (!mesh) {
        let geo: THREE.BufferGeometry;
        if (p.abilityTag === 'ezreal_r') {
          geo = new THREE.TorusGeometry(2.2, 0.35, 8, 18, Math.PI);
        } else if (p.abilityTag === 'yasuo_q3') {
          geo = new THREE.ConeGeometry(1.35, 3.2, 10, 1, true);
        } else if (p.abilityTag === 'jinx_r') {
          geo = new THREE.ConeGeometry(0.95, 2.8, 10);
        } else if (p.abilityTag === 'zed_q') {
          geo = new THREE.OctahedronGeometry(0.72, 0);
        } else if (p.abilityTag === 'ashe_r') {
          geo = new THREE.ConeGeometry(0.85, 2.6, 6);
        } else {
          const r = p.isAutoAttack ? 0.34 : 0.64;
          geo = new THREE.SphereGeometry(r, 10, 10);
        }
        mesh = new THREE.Mesh(
          geo,
          new THREE.MeshStandardMaterial({
            color: p.color,
            emissive: p.color,
            emissiveIntensity: 1.9,
            roughness: 0.15,
            side: THREE.DoubleSide,
          }),
        );
        this.scene.add(mesh);
        this.projMeshes.set(p.id, mesh);
      }
      mesh.visible = p.team === viewerTeam || engine.fog.isVisibleTo(p.pos, viewerTeam);
      mesh.position.set(p.pos.x, p.abilityTag === 'yasuo_q3' ? 1.65 : 1.45, p.pos.z);
      if (p.abilityTag === 'yasuo_q3' || p.abilityTag === 'zed_q') {
        mesh.rotation.y += dt * 16;
      } else {
        mesh.rotation.y = Math.atan2(p.dir.x, p.dir.z);
        if (p.abilityTag === 'jinx_r' || p.abilityTag === 'ashe_r') {
          mesh.rotation.x = Math.PI / 2;
        }
      }
    }
    for (const [id, mesh] of this.projMeshes.entries()) {
      if (!activeProjs.has(id)) {
        this.scene.remove(mesh);
        this.projMeshes.delete(id);
      }
    }

    // 9. Ground Zones
    const activeZones = new Set<string>();
    for (const z of engine.groundZones) {
      activeZones.add(z.id);
      let mesh = this.zoneMeshes.get(z.id);
      if (!mesh) {
        mesh = new THREE.Mesh(
          new THREE.CircleGeometry(z.radius, 36),
          new THREE.MeshBasicMaterial({
            color: z.color,
            transparent: true,
            opacity: 0.42,
            side: THREE.DoubleSide,
            depthWrite: false,
          }),
        );
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.set(z.pos.x, 0.18, z.pos.z);
        this.scene.add(mesh);
        this.zoneMeshes.set(z.id, mesh);
      }
      mesh.scale.setScalar(0.85 + (1 - z.remaining / z.duration) * 0.25);
    }
    for (const [id, mesh] of this.zoneMeshes.entries()) {
      if (!activeZones.has(id)) {
        this.scene.remove(mesh);
        this.zoneMeshes.delete(id);
      }
    }

    // 10. Transient VFX Events + 3D Particle Bursts
    const activeVfx = new Set<number>();
    for (const ev of engine.vfxEvents) {
      activeVfx.add(ev.id);
      let obj = this.vfxMeshes.get(ev.id);
      if (!obj) {
        obj = this.createVfxObject(ev);
        this.scene.add(obj);
        this.vfxMeshes.set(ev.id, obj);
        if (ev.type === 'explosion' || ev.type === 'death_burst' || ev.type === 'hit_spark' || ev.type === 'level_up') {
          this.spawnParticleBurst(ev.pos, ev.color, ev.type === 'explosion' || ev.type === 'death_burst' ? 16 : 7);
        }
      }
      const progress = 1 - ev.ttl / Math.max(0.01, ev.maxTtl);
      this.animateVfxObject(obj, ev, progress);
    }
    for (const [id, obj] of this.vfxMeshes.entries()) {
      if (!activeVfx.has(id)) {
        this.scene.remove(obj);
        this.vfxMeshes.delete(id);
      }
    }

    this.updateParticles(dt);
  }

  private spawnParticleBurst(pos: Vec2, color: string, count: number): void {
    if (this.particles.length > 180) return;
    const geo = new THREE.OctahedronGeometry(0.22, 0);
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1 });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(pos.x, 1.35, pos.z);
      const a = Math.random() * Math.PI * 2;
      const spd = 2.5 + Math.random() * 6.5;
      this.scene.add(mesh);
      this.particles.push({
        mesh,
        vx: Math.cos(a) * spd,
        vy: 3.5 + Math.random() * 5.0,
        vz: Math.sin(a) * spd,
        life: 0.45 + Math.random() * 0.3,
        maxLife: 0.75,
      });
    }
  }

  private updateParticles(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= dt;
      if (pt.life <= 0) {
        this.scene.remove(pt.mesh);
        (pt.mesh.material as THREE.Material).dispose();
        this.particles.splice(i, 1);
        continue;
      }
      pt.vy -= 14 * dt;
      pt.mesh.position.x += pt.vx * dt;
      pt.mesh.position.y = Math.max(0.15, pt.mesh.position.y + pt.vy * dt);
      pt.mesh.position.z += pt.vz * dt;
      pt.mesh.rotation.x += dt * 8;
      pt.mesh.rotation.y += dt * 6;
      const t = pt.life / pt.maxLife;
      pt.mesh.scale.setScalar(Math.max(0.1, t));
      (pt.mesh.material as THREE.MeshBasicMaterial).opacity = t;
    }
  }

  private createMinionMesh(m: MinionEntity, viewerTeam: Team): SimpleHpEntity {
    const group = new THREE.Group();
    const model = new THREE.Group();
    group.add(model);

    const col = m.team === 'blue' ? '#2563eb' : '#dc2626';
    const trim = m.team === 'blue' ? '#93c5fd' : '#fca5a5';
    const mat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.55, metalness: 0.25 });
    const trimMat = new THREE.MeshStandardMaterial({ color: trim, roughness: 0.4, metalness: 0.5 });

    const s = m.minionType === 'super' ? 1.48 : m.minionType === 'cannon' ? 1.2 : 0.9;
    const body =
      m.minionType === 'cannon'
        ? new THREE.Mesh(new THREE.BoxGeometry(1.0 * s, 0.75 * s, 1.35 * s), mat)
        : new THREE.Mesh(new THREE.ConeGeometry(0.55 * s, 1.38 * s, 8), mat);
    body.position.y = 0.7 * s;
    body.castShadow = true;
    model.add(body);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.28 * s, 8, 8), trimMat);
    head.position.y = 1.42 * s;
    model.add(head);

    const bar = this.createWorldHpBar(1.5, m.team === viewerTeam ? '#38bdf8' : '#ef4444');
    bar.bg.position.y = 2.08 * s;
    bar.fg.position.set(0, 2.08 * s, 0.02);
    group.add(bar.bg, bar.fg);

    return { group, hpBarFg: bar.fg, hpBarBg: bar.bg };
  }

  private createMonsterMesh(m: MonsterEntity): SimpleHpEntity {
    const group = new THREE.Group();
    const model = new THREE.Group();
    group.add(model);

    if (m.monsterType === 'dragon' || m.monsterType === 'baron') {
      const glbPath = m.monsterType === 'baron' ? 'structures/baron.glb' : 'structures/dragon.glb';
      modelRegistry
        .instantiate(glbPath)
        .then(({ scene }) => model.add(scene))
        .catch(() => {});
    } else {
      const palette: Record<string, string> = {
        blue_buff: '#38bdf8',
        red_buff: '#ef4444',
        wolves: '#94a3b8',
        raptors: '#f97316',
      };
      const col = palette[m.monsterType] ?? '#eab308';
      const mat = new THREE.MeshStandardMaterial({
        color: col,
        emissive: col,
        emissiveIntensity: 0.35,
        roughness: 0.5,
        flatShading: true,
      });
      const body = new THREE.Mesh(new THREE.DodecahedronGeometry(m.radius * 0.85, 1), mat);
      body.position.y = m.radius * 0.95;
      body.castShadow = true;
      model.add(body);
    }

    const bar = this.createWorldHpBar(2.8, '#f59e0b');
    const barY = m.monsterType === 'baron' ? 7.8 : m.monsterType === 'dragon' ? 5.6 : 3.2;
    bar.bg.position.y = barY;
    bar.fg.position.set(0, barY, 0.02);
    group.add(bar.bg, bar.fg);

    return { group, hpBarFg: bar.fg, hpBarBg: bar.bg };
  }

  private createWorldHpBar(width: number, color: string): { bg: THREE.Mesh; fg: THREE.Mesh } {
    const bg = new THREE.Mesh(
      new THREE.PlaneGeometry(width + 0.12, 0.28),
      new THREE.MeshBasicMaterial({ color: '#090d16', side: THREE.DoubleSide }),
    );
    bg.rotation.x = -0.75;
    const fg = new THREE.Mesh(
      new THREE.PlaneGeometry(width, 0.19),
      new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }),
    );
    fg.rotation.x = -0.75;
    return { bg, fg };
  }

  private createVfxObject(ev: VfxEvent): THREE.Object3D {
    if (ev.type === 'damage_number' || ev.type === 'gold_pop') {
      const canvas = document.createElement('canvas');
      canvas.width = 160;
      canvas.height = 56;
      const ctx = canvas.getContext('2d')!;
      ctx.font = ev.type === 'gold_pop' ? 'bold 28px sans-serif' : 'bold 30px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#000000';
      ctx.fillText(ev.text ?? '', 82, 38);
      ctx.fillStyle = ev.color;
      ctx.fillText(ev.text ?? '', 80, 36);
      const tex = new THREE.CanvasTexture(canvas);
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
      sp.position.set(ev.pos.x, 3.0, ev.pos.z);
      sp.scale.set(2.4, 0.85, 1);
      return sp;
    }

    if ((ev.type === 'laser_beam' || ev.type === 'wind_slash') && ev.endPos) {
      const len = Math.hypot(ev.endPos.x - ev.pos.x, ev.endPos.z - ev.pos.z);
      const r = ev.type === 'laser_beam' ? 0.9 : 0.38;
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(r, r, Math.max(0.5, len), 12),
        new THREE.MeshStandardMaterial({
          color: ev.color,
          emissive: ev.color,
          emissiveIntensity: 2.2,
          transparent: true,
          opacity: 0.92,
        }),
      );
      beam.position.set((ev.pos.x + ev.endPos.x) / 2, 1.5, (ev.pos.z + ev.endPos.z) / 2);
      beam.rotation.z = Math.PI / 2;
      beam.rotation.y = -Math.atan2(ev.endPos.z - ev.pos.z, ev.endPos.x - ev.pos.x);
      return beam;
    }

    if (ev.type === 'hook_chain' && ev.endPos) {
      const geo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(ev.pos.x, 1.4, ev.pos.z),
        new THREE.Vector3(ev.endPos.x, 1.4, ev.endPos.z),
      ]);
      return new THREE.Line(geo, new THREE.LineBasicMaterial({ color: ev.color }));
    }

    if (ev.type === 'sword_drop') {
      const sword = new THREE.Mesh(
        new THREE.ConeGeometry(1.25, 8.2, 6),
        new THREE.MeshStandardMaterial({
          color: ev.color,
          emissive: ev.color,
          emissiveIntensity: 2.2,
          transparent: true,
          opacity: 0.94,
        }),
      );
      sword.rotation.x = Math.PI;
      sword.position.set(ev.pos.x, 8.5, ev.pos.z);
      return sword;
    }

    if (ev.type === 'level_up') {
      const pillar = new THREE.Mesh(
        new THREE.CylinderGeometry(1.55, 1.55, 9.5, 20, 1, true),
        new THREE.MeshBasicMaterial({ color: ev.color, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false }),
      );
      pillar.position.set(ev.pos.x, 4.75, ev.pos.z);
      return pillar;
    }

    const r = ev.radius ?? 2.2;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(r * 0.55, r, 32),
      new THREE.MeshBasicMaterial({ color: ev.color, side: THREE.DoubleSide, transparent: true, opacity: 0.88, depthWrite: false }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(ev.pos.x, 0.22, ev.pos.z);
    return ring;
  }

  private animateVfxObject(obj: THREE.Object3D, ev: VfxEvent, progress: number): void {
    if (ev.type === 'damage_number' || ev.type === 'gold_pop') {
      obj.position.y = 3.0 + progress * 2.4;
      (obj as THREE.Sprite).material.opacity = 1 - progress;
      return;
    }
    if (ev.type === 'sword_drop') {
      obj.position.y = Math.max(3.6, 12.5 - progress * 15);
      ((obj as THREE.Mesh).material as THREE.MeshStandardMaterial).opacity = 1 - progress * 0.8;
      return;
    }
    if (ev.type === 'click_marker') {
      obj.scale.setScalar(1.25 - progress * 0.85);
      ((obj as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 1 - progress;
      return;
    }
    if (
      ev.type === 'ring_burst' ||
      ev.type === 'explosion' ||
      ev.type === 'heal_ring' ||
      ev.type === 'death_burst' ||
      ev.type === 'hit_spark' ||
      ev.type === 'flash_blink' ||
      ev.type === 'recall_complete'
    ) {
      obj.scale.setScalar(0.3 + progress * 1.05);
      ((obj as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.9 * (1 - progress));
      return;
    }
    if (obj instanceof THREE.Mesh && 'opacity' in obj.material) {
      (obj.material as THREE.Material).opacity = Math.max(0, 1 - progress);
    }
  }
}
