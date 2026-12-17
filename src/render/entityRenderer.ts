import * as THREE from 'three';
import { GameEngine } from '../core/gameEngine';
import { MinionEntity, MonsterEntity, Team, VfxEvent } from '../core/types';
import { ChampionRig, createChampionRig, updateChampionRig } from './championMesh';

interface SimpleHpEntity {
  group: THREE.Group;
  hpBarFg: THREE.Mesh;
  hpBarBg: THREE.Mesh;
}

export class EntityRenderer {
  private scene: THREE.Scene;
  private championRigs = new Map<string, ChampionRig>();
  private minionMeshes = new Map<string, SimpleHpEntity>();
  private monsterMeshes = new Map<string, SimpleHpEntity>();
  private wardMeshes = new Map<string, THREE.Group>();
  private projMeshes = new Map<string, THREE.Mesh>();
  private zoneMeshes = new Map<string, THREE.Mesh>();
  private vfxMeshes = new Map<number, THREE.Object3D>();
  private structureBars = new Map<string, { bg: THREE.Mesh; fg: THREE.Mesh }>();

  constructor(scene: THREE.Scene, engine: GameEngine, viewerTeam: Team) {
    this.scene = scene;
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
      const y = s.kind === 'turret' ? 8.4 : s.kind === 'nexus' ? 6.4 : 4.6;
      bar.bg.position.set(s.pos.x, y, s.pos.z);
      bar.fg.position.set(s.pos.x, y, s.pos.z + 0.02);
      this.scene.add(bar.bg);
      this.scene.add(bar.fg);
      this.structureBars.set(s.id, bar);
    }
  }

  update(engine: GameEngine, viewerTeam: Team, dt: number): void {
    // 1. Champions
    for (const c of engine.champions) {
      const rig = this.championRigs.get(c.id);
      if (!rig) continue;
      const visible = c.team === viewerTeam || engine.fog.isVisibleTo(c.pos, viewerTeam);
      updateChampionRig(rig, c, viewerTeam, visible, dt);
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

    // 5. Wards
    const activeWards = new Set<string>();
    for (const w of engine.wards) {
      if (w.team !== viewerTeam) continue;
      activeWards.add(w.id);
      let mesh = this.wardMeshes.get(w.id);
      if (!mesh) {
        mesh = new THREE.Group();
        const post = new THREE.Mesh(
          new THREE.CylinderGeometry(0.12, 0.16, 1.3, 6),
          new THREE.MeshStandardMaterial({ color: '#eab308' }),
        );
        post.position.y = 0.65;
        const orb = new THREE.Mesh(
          new THREE.SphereGeometry(0.28, 8, 8),
          new THREE.MeshBasicMaterial({ color: '#38bdf8' }),
        );
        orb.position.y = 1.45;
        mesh.add(post, orb);
        mesh.position.set(w.pos.x, 0, w.pos.z);
        this.scene.add(mesh);
        this.wardMeshes.set(w.id, mesh);
      }
    }
    for (const [id, mesh] of this.wardMeshes.entries()) {
      if (!activeWards.has(id)) {
        this.scene.remove(mesh);
        this.wardMeshes.delete(id);
      }
    }

    // 6. Projectiles
    const activeProjs = new Set<string>();
    for (const p of engine.projectiles) {
      if (!p.alive) continue;
      activeProjs.add(p.id);
      let mesh = this.projMeshes.get(p.id);
      if (!mesh) {
        const size = p.abilityTag === 'ezreal_r' ? 2.1 : p.abilityTag === 'ashe_r' ? 1.4 : p.isAutoAttack ? 0.35 : 0.65;
        const geo =
          p.abilityTag === 'ezreal_r'
            ? new THREE.TorusGeometry(size, 0.32, 8, 16, Math.PI)
            : new THREE.SphereGeometry(size, 10, 10);
        mesh = new THREE.Mesh(
          geo,
          new THREE.MeshBasicMaterial({ color: p.color }),
        );
        this.scene.add(mesh);
        this.projMeshes.set(p.id, mesh);
      }
      mesh.visible = p.team === viewerTeam || engine.fog.isVisibleTo(p.pos, viewerTeam);
      mesh.position.set(p.pos.x, 1.45, p.pos.z);
      mesh.rotation.y = Math.atan2(p.dir.x, p.dir.z);
    }
    for (const [id, mesh] of this.projMeshes.entries()) {
      if (!activeProjs.has(id)) {
        this.scene.remove(mesh);
        this.projMeshes.delete(id);
      }
    }

    // 7. Ground Zones (Lux E, Soraka Q/E)
    const activeZones = new Set<string>();
    for (const z of engine.groundZones) {
      activeZones.add(z.id);
      let mesh = this.zoneMeshes.get(z.id);
      if (!mesh) {
        mesh = new THREE.Mesh(
          new THREE.CircleGeometry(z.radius, 32),
          new THREE.MeshBasicMaterial({
            color: z.color,
            transparent: true,
            opacity: 0.38,
            side: THREE.DoubleSide,
            depthWrite: false,
          }),
        );
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.set(z.pos.x, 0.18, z.pos.z);
        this.scene.add(mesh);
        this.zoneMeshes.set(z.id, mesh);
      }
      const pulse = 0.85 + (1 - z.remaining / z.duration) * 0.25;
      mesh.scale.setScalar(pulse);
    }
    for (const [id, mesh] of this.zoneMeshes.entries()) {
      if (!activeZones.has(id)) {
        this.scene.remove(mesh);
        this.zoneMeshes.delete(id);
      }
    }

    // 8. Transient VFX Events
    const activeVfx = new Set<number>();
    for (const ev of engine.vfxEvents) {
      activeVfx.add(ev.id);
      let obj = this.vfxMeshes.get(ev.id);
      if (!obj) {
        obj = this.createVfxObject(ev);
        this.scene.add(obj);
        this.vfxMeshes.set(ev.id, obj);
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
  }

  private createMinionMesh(m: MinionEntity, viewerTeam: Team): SimpleHpEntity {
    const group = new THREE.Group();
    const model = new THREE.Group();
    group.add(model);

    const col = m.team === 'blue' ? '#2563eb' : '#dc2626';
    const trim = m.team === 'blue' ? '#93c5fd' : '#fca5a5';
    const mat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.6 });
    const trimMat = new THREE.MeshStandardMaterial({ color: trim, roughness: 0.5 });

    const s = m.minionType === 'super' ? 1.45 : m.minionType === 'cannon' ? 1.2 : 0.9;
    const body =
      m.minionType === 'cannon'
        ? new THREE.Mesh(new THREE.BoxGeometry(1.0 * s, 0.75 * s, 1.3 * s), mat)
        : new THREE.Mesh(new THREE.ConeGeometry(0.55 * s, 1.35 * s, 7), mat);
    body.position.y = 0.7 * s;
    body.castShadow = true;
    model.add(body);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.28 * s, 8, 8), trimMat);
    head.position.y = 1.4 * s;
    model.add(head);

    const bar = this.createWorldHpBar(1.5, m.team === viewerTeam ? '#38bdf8' : '#ef4444');
    bar.bg.position.y = 2.05 * s;
    bar.fg.position.set(0, 2.05 * s, 0.02);
    group.add(bar.bg, bar.fg);

    return { group, hpBarFg: bar.fg, hpBarBg: bar.bg };
  }

  private createMonsterMesh(m: MonsterEntity): SimpleHpEntity {
    const group = new THREE.Group();
    const model = new THREE.Group();
    group.add(model);

    const palette: Record<MonsterEntity['monsterType'], string> = {
      blue_buff: '#38bdf8',
      red_buff: '#ef4444',
      wolves: '#94a3b8',
      raptors: '#f97316',
      dragon: '#ea580c',
      baron: '#9333ea',
    };
    const col = palette[m.monsterType];
    const mat = new THREE.MeshStandardMaterial({
      color: col,
      emissive: col,
      emissiveIntensity: m.monsterType === 'baron' || m.monsterType === 'dragon' ? 0.45 : 0.2,
      roughness: 0.55,
      flatShading: true,
    });

    if (m.monsterType === 'baron') {
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.7, 5.2, 8), mat);
      neck.position.y = 2.6;
      neck.castShadow = true;
      model.add(neck);
      const jaw = new THREE.Mesh(new THREE.DodecahedronGeometry(1.6, 0), mat);
      jaw.position.set(0, 5.4, 0.6);
      model.add(jaw);
    } else if (m.monsterType === 'dragon') {
      const torso = new THREE.Mesh(new THREE.DodecahedronGeometry(1.8, 0), mat);
      torso.position.y = 2.4;
      torso.castShadow = true;
      model.add(torso);
      const wingL = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.16, 1.6), mat);
      wingL.position.set(-2.2, 3.0, -0.3);
      wingL.rotation.z = 0.35;
      const wingR = wingL.clone();
      wingR.position.x = 2.2;
      wingR.rotation.z = -0.35;
      model.add(wingL, wingR);
    } else {
      const body = new THREE.Mesh(new THREE.DodecahedronGeometry(m.radius * 0.85, 0), mat);
      body.position.y = m.radius * 0.95;
      body.castShadow = true;
      model.add(body);
    }

    const bar = this.createWorldHpBar(2.8, '#f59e0b');
    const barY = m.monsterType === 'baron' ? 7.6 : m.monsterType === 'dragon' ? 5.2 : 3.2;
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

    if (ev.type === 'laser_beam' && ev.endPos) {
      const len = Math.hypot(ev.endPos.x - ev.pos.x, ev.endPos.z - ev.pos.z);
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.85, 0.85, len, 12),
        new THREE.MeshBasicMaterial({ color: ev.color, transparent: true, opacity: 0.92 }),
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
        new THREE.ConeGeometry(1.15, 7.5, 6),
        new THREE.MeshBasicMaterial({ color: ev.color, transparent: true, opacity: 0.92 }),
      );
      sword.rotation.x = Math.PI;
      sword.position.set(ev.pos.x, 8.0, ev.pos.z);
      return sword;
    }

    if (ev.type === 'level_up') {
      const pillar = new THREE.Mesh(
        new THREE.CylinderGeometry(1.5, 1.5, 9, 18, 1, true),
        new THREE.MeshBasicMaterial({ color: ev.color, transparent: true, opacity: 0.55, side: THREE.DoubleSide }),
      );
      pillar.position.set(ev.pos.x, 4.5, ev.pos.z);
      return pillar;
    }

    // Default expanding ring / spark / click marker
    const r = ev.radius ?? 2.2;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(r * 0.65, r, 28),
      new THREE.MeshBasicMaterial({ color: ev.color, side: THREE.DoubleSide, transparent: true, opacity: 0.85, depthWrite: false }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(ev.pos.x, 0.22, ev.pos.z);
    return ring;
  }

  private animateVfxObject(obj: THREE.Object3D, ev: VfxEvent, progress: number): void {
    if (ev.type === 'damage_number' || ev.type === 'gold_pop') {
      obj.position.y = 3.0 + progress * 2.4;
      const mat = (obj as THREE.Sprite).material;
      mat.opacity = 1 - progress;
      return;
    }
    if (ev.type === 'sword_drop') {
      obj.position.y = Math.max(3.6, 12 - progress * 14);
      const mat = (obj as THREE.Mesh).material as THREE.MeshBasicMaterial;
      mat.opacity = 1 - progress * 0.8;
      return;
    }
    if (ev.type === 'click_marker') {
      obj.scale.setScalar(1.2 - progress * 0.85);
      const mat = (obj as THREE.Mesh).material as THREE.MeshBasicMaterial;
      mat.opacity = 1 - progress;
      return;
    }
    if (ev.type === 'ring_burst' || ev.type === 'heal_ring' || ev.type === 'death_burst' || ev.type === 'hit_spark' || ev.type === 'flash_blink' || ev.type === 'recall_complete') {
      obj.scale.setScalar(0.35 + progress * 0.95);
      const mat = (obj as THREE.Mesh).material as THREE.MeshBasicMaterial;
      mat.opacity = Math.max(0, 0.85 * (1 - progress));
      return;
    }
    if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshBasicMaterial) {
      obj.material.opacity = Math.max(0, 1 - progress);
    }
  }
}
