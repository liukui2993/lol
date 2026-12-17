import * as THREE from 'three';
import { BRUSH_ZONES, MAP_SIZE, WALL_OBSTACLES } from '../core/mapData';
import { FOG_GRID_SIZE } from '../core/fogOfWar';
import { GameEngine } from '../core/gameEngine';
import { InhibitorEntity, NexusEntity, Team, TurretEntity } from '../core/types';
import { createRiftGroundTexture } from './textures';

interface StructureVisual {
  group: THREE.Group;
  crystal?: THREE.Object3D;
  ring?: THREE.Object3D;
  laser?: THREE.Line;
  warningRing?: THREE.Mesh;
}

export class RiftScene {
  readonly scene: THREE.Scene;
  readonly groundPlane: THREE.Mesh;

  private fogTexture: THREE.DataTexture;
  private fogPixels: Uint8Array<ArrayBuffer>;
  private turretVisuals = new Map<string, StructureVisual>();
  private inhibVisuals = new Map<string, StructureVisual>();
  private nexusVisuals = new Map<string, StructureVisual>();
  private riverMesh: THREE.Mesh;
  private elapsed = 0;

  constructor(engine: GameEngine) {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#0b1420');
    this.scene.fog = new THREE.FogExp2('#0c1724', 0.0055);

    // 1. Classic warm-sun + cool-sky MOBA lighting
    const hemi = new THREE.HemisphereLight('#a5d8ff', '#1c2b22', 0.95);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight('#fff5db', 1.45);
    sun.position.set(55, 95, 75);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 10;
    sun.shadow.camera.far = 260;
    const d = 90;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.bias = -0.0005;
    this.scene.add(sun);

    const rim = new THREE.DirectionalLight('#60a5fa', 0.4);
    rim.position.set(-40, 45, -50);
    this.scene.add(rim);

    // 2. Ground Plane (140x140 centered at (70, 0, 70))
    const groundTex = createRiftGroundTexture();
    const groundGeo = new THREE.PlaneGeometry(MAP_SIZE, MAP_SIZE);
    const groundMat = new THREE.MeshStandardMaterial({
      map: groundTex,
      roughness: 0.92,
      metalness: 0.05,
    });
    this.groundPlane = new THREE.Mesh(groundGeo, groundMat);
    this.groundPlane.rotation.x = -Math.PI / 2;
    this.groundPlane.position.set(MAP_SIZE / 2, 0, MAP_SIZE / 2);
    this.groundPlane.receiveShadow = true;
    this.scene.add(this.groundPlane);

    // 3. Animated Shimmering River Strip
    const riverGeo = new THREE.PlaneGeometry(11.5, 134);
    const riverMat = new THREE.MeshStandardMaterial({
      color: '#228bb0',
      emissive: '#0e3c52',
      emissiveIntensity: 0.45,
      transparent: true,
      opacity: 0.55,
      roughness: 0.2,
      metalness: 0.35,
    });
    this.riverMesh = new THREE.Mesh(riverGeo, riverMat);
    this.riverMesh.rotation.x = -Math.PI / 2;
    this.riverMesh.rotation.z = Math.PI / 4;
    this.riverMesh.position.set(MAP_SIZE / 2, 0.04, MAP_SIZE / 2);
    this.scene.add(this.riverMesh);

    // 4. Fog of War Smooth Shader Plane
    this.fogPixels = new Uint8Array(FOG_GRID_SIZE * FOG_GRID_SIZE * 4);
    this.fogTexture = new THREE.DataTexture(this.fogPixels, FOG_GRID_SIZE, FOG_GRID_SIZE, THREE.RGBAFormat);
    this.fogTexture.magFilter = THREE.LinearFilter;
    this.fogTexture.minFilter = THREE.LinearFilter;
    this.fogTexture.flipY = false;
    this.fogTexture.needsUpdate = true;

    const fogGeo = new THREE.PlaneGeometry(MAP_SIZE, MAP_SIZE);
    const fogMat = new THREE.MeshBasicMaterial({
      map: this.fogTexture,
      transparent: true,
      depthWrite: false,
    });
    const fogPlane = new THREE.Mesh(fogGeo, fogMat);
    fogPlane.rotation.x = -Math.PI / 2;
    fogPlane.position.set(MAP_SIZE / 2, 0.12, MAP_SIZE / 2);
    this.scene.add(fogPlane);

    // 5. Jungle Walls, Rocks, Trees, & Stealth Brushes
    this.buildWallsAndTrees();
    this.buildBrushes();

    // 6. Structures (Turrets, Inhibitors, Nexuses)
    for (const t of engine.turrets) this.buildTurretMesh(t);
    for (const i of engine.inhibitors) this.buildInhibitorMesh(i);
    for (const n of engine.nexuses) this.buildNexusMesh(n);
  }

  private buildWallsAndTrees(): void {
    const rockMat = new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.9, flatShading: true });
    const darkRockMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.95, flatShading: true });
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#5c3d2e', roughness: 0.9 });
    const leafMat1 = new THREE.MeshStandardMaterial({ color: '#1e5631', roughness: 0.85, flatShading: true });
    const leafMat2 = new THREE.MeshStandardMaterial({ color: '#2b6e3f', roughness: 0.85, flatShading: true });

    for (const w of WALL_OBSTACLES) {
      const group = new THREE.Group();
      group.position.set(w.x, 0, w.z);

      // Base cliff boulder
      const mainRock = new THREE.Mesh(new THREE.DodecahedronGeometry(w.radius * 0.92, 1), rockMat);
      mainRock.scale.set(1.0, w.height / (w.radius * 1.35), 1.0);
      mainRock.position.y = w.height * 0.35;
      mainRock.castShadow = true;
      mainRock.receiveShadow = true;
      group.add(mainRock);

      // Flanking boulders
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + w.x * 0.1;
        const sub = new THREE.Mesh(new THREE.DodecahedronGeometry(w.radius * 0.45, 0), darkRockMat);
        sub.position.set(Math.cos(a) * w.radius * 0.58, w.height * 0.18, Math.sin(a) * w.radius * 0.58);
        sub.castShadow = true;
        group.add(sub);
      }

      // 2 stylized pine trees atop each cliff
      for (let t = 0; t < 2; t++) {
        const angle = t * 2.6 + w.z * 0.1;
        const tx = Math.cos(angle) * w.radius * 0.35;
        const tz = Math.sin(angle) * w.radius * 0.35;
        const treeY = w.height * 0.65;

        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.42, 1.8, 6), trunkMat);
        trunk.position.set(tx, treeY + 0.7, tz);
        group.add(trunk);

        const cone1 = new THREE.Mesh(new THREE.ConeGeometry(1.7, 3.0, 7), t === 0 ? leafMat1 : leafMat2);
        cone1.position.set(tx, treeY + 2.4, tz);
        cone1.castShadow = true;
        group.add(cone1);

        const cone2 = new THREE.Mesh(new THREE.ConeGeometry(1.2, 2.3, 7), leafMat2);
        cone2.position.set(tx, treeY + 3.8, tz);
        cone2.castShadow = true;
        group.add(cone2);
      }

      this.scene.add(group);
    }
  }

  private buildBrushes(): void {
    const bladeMat = new THREE.MeshStandardMaterial({
      color: '#2e7d47',
      emissive: '#0e2e19',
      emissiveIntensity: 0.25,
      roughness: 0.85,
      flatShading: true,
    });
    const tipMat = new THREE.MeshStandardMaterial({
      color: '#4caf68',
      roughness: 0.8,
      flatShading: true,
    });

    for (const b of BRUSH_ZONES) {
      const group = new THREE.Group();
      group.position.set(b.x, 0, b.z);
      const count = 16;
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 + (i % 3) * 0.2;
        const distScale = 0.25 + ((i * 37) % 100) / 145;
        const gx = Math.cos(a) * b.rx * distScale;
        const gz = Math.sin(a) * b.rz * distScale;
        const h = 1.15 + (i % 4) * 0.25;
        const tuft = new THREE.Mesh(new THREE.ConeGeometry(0.65, h, 5), i % 3 === 0 ? tipMat : bladeMat);
        tuft.position.set(gx, h * 0.48, gz);
        tuft.rotation.y = a;
        group.add(tuft);
      }
      this.scene.add(group);
    }
  }

  private buildTurretMesh(t: TurretEntity): void {
    const group = new THREE.Group();
    group.position.set(t.pos.x, 0, t.pos.z);

    const teamColor = t.team === 'blue' ? '#38bdf8' : '#ef4444';
    const stoneMat = new THREE.MeshStandardMaterial({
      color: t.team === 'blue' ? '#64748b' : '#57464b',
      roughness: 0.75,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: t.team === 'blue' ? '#1d4ed8' : '#991b1b',
      metalness: 0.4,
      roughness: 0.45,
    });
    const crystalMat = new THREE.MeshStandardMaterial({
      color: teamColor,
      emissive: teamColor,
      emissiveIntensity: 1.4,
      roughness: 0.15,
    });

    const base = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.6, 1.2, 8), stoneMat);
    base.position.y = 0.6;
    base.castShadow = true;
    base.receiveShadow = true;
    group.add(base);

    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.75, 4.4, 8), stoneMat);
    pillar.position.y = 3.2;
    pillar.castShadow = true;
    group.add(pillar);

    const collar = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 1.3, 0.9, 8), trimMat);
    collar.position.y = 5.5;
    group.add(collar);

    const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(1.05, 0), crystalMat);
    crystal.position.y = 6.9;
    group.add(crystal);

    // Subtle enemy range warning circle (shown when player approaches!)
    const ringGeo = new THREE.RingGeometry(t.attackRange - 0.18, t.attackRange, 64);
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#ef4444',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
    });
    const warningRing = new THREE.Mesh(ringGeo, ringMat);
    warningRing.rotation.x = -Math.PI / 2;
    warningRing.position.y = 0.16;
    group.add(warningRing);

    // Target lock laser line (in world coordinates attached to scene)
    const laserGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
    const laserMat = new THREE.LineBasicMaterial({ color: teamColor, transparent: true, opacity: 0.85 });
    const laser = new THREE.Line(laserGeo, laserMat);
    laser.visible = false;
    this.scene.add(laser);

    this.scene.add(group);
    this.turretVisuals.set(t.id, { group, crystal, laser, warningRing });
  }

  private buildInhibitorMesh(inh: InhibitorEntity): void {
    const group = new THREE.Group();
    group.position.set(inh.pos.x, 0, inh.pos.z);

    const col = inh.team === 'blue' ? '#38bdf8' : '#ef4444';
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(2.1, 2.5, 0.9, 6),
      new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.7 }),
    );
    base.position.y = 0.45;
    base.castShadow = true;
    group.add(base);

    const crystal = new THREE.Mesh(
      new THREE.OctahedronGeometry(1.35, 0),
      new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 1.2, roughness: 0.2 }),
    );
    crystal.position.y = 2.5;
    group.add(crystal);

    this.scene.add(group);
    this.inhibVisuals.set(inh.id, { group, crystal });
  }

  private buildNexusMesh(nex: NexusEntity): void {
    const group = new THREE.Group();
    group.position.set(nex.pos.x, 0, nex.pos.z);

    const col = nex.team === 'blue' ? '#38bdf8' : '#ef4444';
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(3.2, 3.8, 1.2, 8),
      new THREE.MeshStandardMaterial({ color: '#334155', metalness: 0.35, roughness: 0.55 }),
    );
    base.position.y = 0.6;
    base.castShadow = true;
    group.add(base);

    const crystal = new THREE.Mesh(
      new THREE.OctahedronGeometry(2.1, 0),
      new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 1.6, roughness: 0.15 }),
    );
    crystal.position.y = 3.6;
    group.add(crystal);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(2.8, 0.16, 10, 32),
      new THREE.MeshStandardMaterial({ color: '#fbbf24', emissive: '#f59e0b', emissiveIntensity: 0.7 }),
    );
    ring.position.y = 3.6;
    ring.rotation.x = Math.PI * 0.35;
    group.add(ring);

    this.scene.add(group);
    this.nexusVisuals.set(nex.id, { group, crystal, ring });
  }

  update(engine: GameEngine, viewerTeam: Team, dt: number): void {
    this.elapsed += dt;

    // Gentle river shimmer
    const rMat = this.riverMesh.material as THREE.MeshStandardMaterial;
    rMat.emissiveIntensity = 0.38 + Math.sin(this.elapsed * 2.2) * 0.12;

    // Update Fog of War texture
    const grid = engine.fog.getGrid(viewerTeam);
    for (let i = 0; i < grid.length; i++) {
      const visible = grid[i] === 1;
      const idx = i * 4;
      this.fogPixels[idx] = 6;
      this.fogPixels[idx + 1] = 12;
      this.fogPixels[idx + 2] = 22;
      this.fogPixels[idx + 3] = visible ? 0 : 148;
    }
    this.fogTexture.needsUpdate = true;

    const player = engine.getPlayer();

    // Update Turrets (crystals, laser beams, player range warnings)
    for (const t of engine.turrets) {
      const vis = this.turretVisuals.get(t.id);
      if (!vis) continue;
      vis.group.visible = t.alive;
      if (!t.alive) {
        if (vis.laser) vis.laser.visible = false;
        continue;
      }
      if (vis.crystal) {
        vis.crystal.rotation.y += dt * 1.4;
        vis.crystal.position.y = 6.9 + Math.sin(this.elapsed * 3 + t.pos.x) * 0.18;
      }
      if (vis.warningRing) {
        const mat = vis.warningRing.material as THREE.MeshBasicMaterial;
        if (t.team !== viewerTeam && player.alive) {
          const d = Math.hypot(player.pos.x - t.pos.x, player.pos.z - t.pos.z);
          if (d < t.attackRange + 5) {
            mat.opacity = t.targetId === player.id ? 0.65 : 0.25;
            mat.color.set(t.targetId === player.id ? '#ff2222' : '#fbbf24');
          } else {
            mat.opacity = 0;
          }
        } else {
          mat.opacity = 0;
        }
      }
      if (vis.laser) {
        const target = t.targetId ? engine.findEntityById(t.targetId) : null;
        if (target && target.alive) {
          vis.laser.visible = true;
          const posAttr = vis.laser.geometry.getAttribute('position') as THREE.BufferAttribute;
          posAttr.setXYZ(0, t.pos.x, 6.9, t.pos.z);
          posAttr.setXYZ(1, target.pos.x, 1.5, target.pos.z);
          posAttr.needsUpdate = true;
        } else {
          vis.laser.visible = false;
        }
      }
    }

    // Update Inhibitors
    for (const inh of engine.inhibitors) {
      const vis = this.inhibVisuals.get(inh.id);
      if (!vis) continue;
      if (vis.crystal) {
        vis.crystal.visible = inh.alive;
        vis.crystal.rotation.y += dt * 1.6;
        vis.crystal.position.y = 2.5 + Math.sin(this.elapsed * 2.5) * 0.22;
      }
    }

    // Update Nexuses
    for (const nex of engine.nexuses) {
      const vis = this.nexusVisuals.get(nex.id);
      if (!vis) continue;
      if (vis.crystal) {
        vis.crystal.visible = nex.alive;
        vis.crystal.rotation.y += dt * 1.1;
        vis.crystal.position.y = 3.6 + Math.sin(this.elapsed * 2.0) * 0.28;
      }
      if (vis.ring) {
        vis.ring.visible = nex.alive;
        vis.ring.rotation.z += dt * 1.4;
      }
    }
  }
}
