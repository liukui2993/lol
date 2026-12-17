import * as THREE from 'three';
import { BRUSH_ZONES, FOUNTAINS, MAP_SIZE, NEXUS_POS, WALL_OBSTACLES } from '../core/mapData';
import { FOG_GRID_SIZE } from '../core/fogOfWar';
import { GameEngine } from '../core/gameEngine';
import { InhibitorEntity, NexusEntity, Team, TurretEntity } from '../core/types';
import { createRiftPbrTextures } from './textures';
import { modelRegistry } from './modelLoader';

interface StructureVisual {
  group: THREE.Group;
  crystal?: THREE.Object3D;
  ring?: THREE.Object3D;
  laser?: THREE.Line;
  warningRing?: THREE.Mesh;
}

const RIVER_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const RIVER_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  void main() {
    // Flowing dual-octave water ripples along river length (vUv.y)
    vec2 flow1 = vec2(vUv.x * 5.0, vUv.y * 28.0 - uTime * 1.15);
    vec2 flow2 = vec2(vUv.x * 9.0 + 3.1, vUv.y * 44.0 - uTime * 0.72);
    float n1 = noise(flow1);
    float n2 = noise(flow2);
    float caustics = smoothstep(0.58, 0.92, n1 * 0.6 + n2 * 0.45);

    // Distance from center of river to bank edges (0 center -> 1 shore)
    float edge = abs(vUv.x - 0.5) * 2.0;
    float foam = smoothstep(0.76, 0.98, edge + (n2 - 0.5) * 0.16);
    float alpha = (1.0 - smoothstep(0.84, 1.0, edge)) * 0.82;

    vec3 deepCol = vec3(0.05, 0.25, 0.36);
    vec3 shallowCol = vec3(0.11, 0.50, 0.64);
    vec3 col = mix(deepCol, shallowCol, edge * 0.65 + n1 * 0.25);
    col += vec3(0.45, 0.85, 1.0) * caustics * 0.45;
    col = mix(col, vec3(0.78, 0.94, 1.0), foam * 0.42);

    gl_FragColor = vec4(col, alpha);
  }
`;

export class RiftScene {
  readonly scene: THREE.Scene;
  readonly groundPlane: THREE.Mesh;

  private fogTexture: THREE.DataTexture;
  private fogPixels: Uint8Array<ArrayBuffer>;
  private turretVisuals = new Map<string, StructureVisual>();
  private inhibVisuals = new Map<string, StructureVisual>();
  private nexusVisuals = new Map<string, StructureVisual>();
  private riverUniforms: { uTime: { value: number } };
  private brushGroups: THREE.Group[] = [];
  private torchLights: THREE.PointLight[] = [];
  private fireflies!: THREE.Points;
  private fireflyBase!: Float32Array;
  private elapsed = 0;

  constructor(engine: GameEngine) {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#08101c');
    this.scene.fog = new THREE.FogExp2('#091321', 0.0042);

    // 1. Cinematic 3-point MOBA lighting (warm sun + turquoise sky bounce + cool rim)
    const hemi = new THREE.HemisphereLight('#bae6fd', '#1a2d24', 0.95);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight('#fff4d6', 1.65);
    sun.position.set(55, 98, 78);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 12;
    sun.shadow.camera.far = 270;
    const d = 92;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.bias = -0.00045;
    this.scene.add(sun);

    const rim = new THREE.DirectionalLight('#38bdf8', 0.52);
    rim.position.set(-48, 42, -55);
    this.scene.add(rim);

    // 2. 2048x2048 PBR Terrain Plane
    const pbr = createRiftPbrTextures();
    const groundGeo = new THREE.PlaneGeometry(MAP_SIZE, MAP_SIZE);
    const groundMat = new THREE.MeshStandardMaterial({
      map: pbr.map,
      bumpMap: pbr.bumpMap,
      bumpScale: 0.24,
      roughnessMap: pbr.roughnessMap,
      roughness: 0.92,
      metalness: 0.08,
    });
    this.groundPlane = new THREE.Mesh(groundGeo, groundMat);
    this.groundPlane.rotation.x = -Math.PI / 2;
    this.groundPlane.position.set(MAP_SIZE / 2, 0, MAP_SIZE / 2);
    this.groundPlane.receiveShadow = true;
    this.scene.add(this.groundPlane);

    // 3. Custom GLSL Flowing Animated River Shader
    this.riverUniforms = { uTime: { value: 0 } };
    const riverGeo = new THREE.PlaneGeometry(13.2, 140, 1, 1);
    const riverMat = new THREE.ShaderMaterial({
      vertexShader: RIVER_VERTEX_SHADER,
      fragmentShader: RIVER_FRAGMENT_SHADER,
      uniforms: this.riverUniforms,
      transparent: true,
      depthWrite: false,
    });
    const riverMesh = new THREE.Mesh(riverGeo, riverMat);
    riverMesh.rotation.x = -Math.PI / 2;
    riverMesh.rotation.z = Math.PI / 4;
    riverMesh.position.set(MAP_SIZE / 2, 0.06, MAP_SIZE / 2);
    this.scene.add(riverMesh);

    // 4. Smooth Fog of War Overlay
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
    fogPlane.position.set(MAP_SIZE / 2, 0.13, MAP_SIZE / 2);
    this.scene.add(fogPlane);

    // 5. Cliffs, Stylized Pine/Oak Trees, Base Gates, Glowing Rune Torches, Bushes, & Fireflies
    this.buildWallsAndTrees();
    this.buildBaseLandmarksAndTorches();
    this.buildBrushes();
    this.buildAmbientFireflies();

    // 6. Structures loaded from genuine .glb models!
    for (const t of engine.turrets) this.buildTurretMesh(t);
    for (const i of engine.inhibitors) this.buildInhibitorMesh(i);
    for (const n of engine.nexuses) this.buildNexusMesh(n);
  }

  private buildWallsAndTrees(): void {
    const rockMat = new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.88, metalness: 0.1, flatShading: true });
    const mossCapMat = new THREE.MeshStandardMaterial({ color: '#27593a', roughness: 0.9, flatShading: true });
    const darkRockMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.92, flatShading: true });
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#5c3b28', roughness: 0.92 });
    const leafMat1 = new THREE.MeshStandardMaterial({ color: '#1b5e35', roughness: 0.82, flatShading: true });
    const leafMat2 = new THREE.MeshStandardMaterial({ color: '#2e7d47', roughness: 0.8, flatShading: true });

    for (const w of WALL_OBSTACLES) {
      const group = new THREE.Group();
      group.position.set(w.x, 0, w.z);

      const mainRock = new THREE.Mesh(new THREE.DodecahedronGeometry(w.radius * 0.94, 1), rockMat);
      mainRock.scale.set(1.0, w.height / (w.radius * 1.28), 1.0);
      mainRock.position.y = w.height * 0.36;
      mainRock.castShadow = true;
      mainRock.receiveShadow = true;
      group.add(mainRock);

      // Mossy rock cap on cliff top
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(w.radius * 0.62, w.radius * 0.78, 0.45, 9), mossCapMat);
      cap.position.y = w.height * 0.68;
      cap.receiveShadow = true;
      group.add(cap);

      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + w.x * 0.13;
        const sub = new THREE.Mesh(new THREE.DodecahedronGeometry(w.radius * 0.42, 0), darkRockMat);
        sub.position.set(Math.cos(a) * w.radius * 0.62, w.height * 0.19, Math.sin(a) * w.radius * 0.62);
        sub.castShadow = true;
        group.add(sub);
      }

      // 3 layered trees per cliff
      for (let t = 0; t < 3; t++) {
        const angle = t * 2.1 + w.z * 0.09;
        const tx = Math.cos(angle) * w.radius * 0.34;
        const tz = Math.sin(angle) * w.radius * 0.34;
        const treeY = w.height * 0.72;

        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.38, 1.9, 7), trunkMat);
        trunk.position.set(tx, treeY + 0.75, tz);
        group.add(trunk);

        const c1 = new THREE.Mesh(new THREE.ConeGeometry(1.75, 2.8, 7), t % 2 === 0 ? leafMat1 : leafMat2);
        c1.position.set(tx, treeY + 2.3, tz);
        c1.castShadow = true;
        group.add(c1);

        const c2 = new THREE.Mesh(new THREE.ConeGeometry(1.3, 2.4, 7), leafMat2);
        c2.position.set(tx, treeY + 3.65, tz);
        c2.castShadow = true;
        group.add(c2);

        const c3 = new THREE.Mesh(new THREE.ConeGeometry(0.75, 1.7, 7), leafMat1);
        c3.position.set(tx, treeY + 4.8, tz);
        group.add(c3);
      }

      this.scene.add(group);
    }
  }

  private buildBaseLandmarksAndTorches(): void {
    const stoneMat = new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.72, metalness: 0.25 });
    const goldMat = new THREE.MeshStandardMaterial({ color: '#c89b3c', roughness: 0.32, metalness: 0.78 });

    // Fountain Healing Pillars + Warm Base Torches
    const torchPositions: { x: number; z: number; color: string }[] = [
      { x: FOUNTAINS.blue.pos.x, z: FOUNTAINS.blue.pos.z, color: '#38bdf8' },
      { x: NEXUS_POS.blue.x + 12, z: NEXUS_POS.blue.z - 12, color: '#38bdf8' },
      { x: FOUNTAINS.red.pos.x, z: FOUNTAINS.red.pos.z, color: '#ef4444' },
      { x: NEXUS_POS.red.x - 12, z: NEXUS_POS.red.z + 12, color: '#ef4444' },
      { x: 47, z: 46, color: '#a855f7' }, // Baron Pit glow
      { x: 93, z: 94, color: '#f97316' }, // Dragon Pit glow
    ];

    for (const tp of torchPositions) {
      const light = new THREE.PointLight(tp.color, 2.6, 26, 1.5);
      light.position.set(tp.x, 4.5, tp.z);
      this.scene.add(light);
      this.torchLights.push(light);
    }

    // Iconic Base Gate Obelisks flanking Blue & Red Mid entrances
    const obelisks = [
      { x: 35, z: 112, col: '#38bdf8' },
      { x: 27, z: 104, col: '#38bdf8' },
      { x: 105, z: 28, col: '#ef4444' },
      { x: 113, z: 36, col: '#ef4444' },
    ];
    for (const ob of obelisks) {
      const g = new THREE.Group();
      g.position.set(ob.x, 0, ob.z);
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 1.0, 5.2, 6), stoneMat);
      col.position.y = 2.6;
      col.castShadow = true;
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 0.7, 0.6, 6), goldMat);
      cap.position.y = 5.3;
      const flame = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.62, 0),
        new THREE.MeshStandardMaterial({ color: ob.col, emissive: ob.col, emissiveIntensity: 1.8 }),
      );
      flame.position.y = 6.2;
      g.add(col, cap, flame);
      this.scene.add(g);
    }
  }

  private buildBrushes(): void {
    const bladeMat = new THREE.MeshStandardMaterial({
      color: '#2d8248',
      emissive: '#0c2c17',
      emissiveIntensity: 0.25,
      roughness: 0.8,
      flatShading: true,
    });
    const tipMat = new THREE.MeshStandardMaterial({
      color: '#52bd72',
      roughness: 0.75,
      flatShading: true,
    });

    for (const b of BRUSH_ZONES) {
      const group = new THREE.Group();
      group.position.set(b.x, 0, b.z);
      const count = 22;
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 + (i % 3) * 0.2;
        const distScale = 0.2 + ((i * 37) % 100) / 135;
        const gx = Math.cos(a) * b.rx * distScale;
        const gz = Math.sin(a) * b.rz * distScale;
        const h = 1.25 + (i % 4) * 0.28;
        const tuft = new THREE.Mesh(new THREE.ConeGeometry(0.62, h, 5), i % 3 === 0 ? tipMat : bladeMat);
        tuft.position.set(gx, h * 0.48, gz);
        tuft.rotation.y = a;
        group.add(tuft);
      }
      this.scene.add(group);
      this.brushGroups.push(group);
    }
  }

  private buildAmbientFireflies(): void {
    const count = 160;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    this.fireflyBase = new Float32Array(count * 3);

    for (let i = 0; i < count; i++) {
      const x = 14 + Math.random() * 112;
      const y = 1.4 + Math.random() * 4.2;
      const z = 14 + Math.random() * 112;
      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z;
      this.fireflyBase[i * 3] = x;
      this.fireflyBase[i * 3 + 1] = y;
      this.fireflyBase[i * 3 + 2] = z;

      const c = new THREE.Color(i % 3 === 0 ? '#fde047' : i % 3 === 1 ? '#7dd3fc' : '#a7f3d0');
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mat = new THREE.PointsMaterial({
      size: 0.42,
      vertexColors: true,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.fireflies = new THREE.Points(geo, mat);
    this.scene.add(this.fireflies);
  }

  private buildTurretMesh(t: TurretEntity): void {
    const group = new THREE.Group();
    group.position.set(t.pos.x, 0, t.pos.z);

    const teamColor = t.team === 'blue' ? '#38bdf8' : '#ef4444';
    const crystalMat = new THREE.MeshStandardMaterial({
      color: teamColor,
      emissive: teamColor,
      emissiveIntensity: 1.9,
      roughness: 0.12,
    });

    // Load sculpted .glb turret pedestal asynchronously!
    modelRegistry
      .instantiate('structures/turret.glb')
      .then(({ scene }) => {
        group.add(scene);
      })
      .catch(() => {
        const fallback = new THREE.Mesh(
          new THREE.CylinderGeometry(1.3, 2.2, 5.6, 8),
          new THREE.MeshStandardMaterial({ color: '#475569' }),
        );
        fallback.position.y = 2.8;
        group.add(fallback);
      });

    const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(1.12, 0), crystalMat);
    crystal.position.y = 7.25;
    group.add(crystal);

    const ringGeo = new THREE.RingGeometry(t.attackRange - 0.22, t.attackRange, 64);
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

    const laserGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
    const laserMat = new THREE.LineBasicMaterial({ color: teamColor, transparent: true, opacity: 0.92 });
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

    modelRegistry
      .instantiate('structures/inhibitor.glb')
      .then(({ scene }) => group.add(scene))
      .catch(() => {});

    const crystal = new THREE.Mesh(
      new THREE.OctahedronGeometry(1.42, 0),
      new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 1.7, roughness: 0.18 }),
    );
    crystal.position.y = 2.65;
    group.add(crystal);

    this.scene.add(group);
    this.inhibVisuals.set(inh.id, { group, crystal });
  }

  private buildNexusMesh(nex: NexusEntity): void {
    const group = new THREE.Group();
    group.position.set(nex.pos.x, 0, nex.pos.z);
    const col = nex.team === 'blue' ? '#38bdf8' : '#ef4444';

    modelRegistry
      .instantiate('structures/nexus.glb')
      .then(({ scene }) => group.add(scene))
      .catch(() => {});

    const crystal = new THREE.Mesh(
      new THREE.OctahedronGeometry(2.15, 0),
      new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 2.1, roughness: 0.12 }),
    );
    crystal.position.y = 3.85;
    group.add(crystal);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(2.95, 0.17, 10, 32),
      new THREE.MeshStandardMaterial({ color: '#fde047', emissive: '#f59e0b', emissiveIntensity: 1.15 }),
    );
    ring.position.y = 3.85;
    ring.rotation.x = Math.PI * 0.35;
    group.add(ring);

    this.scene.add(group);
    this.nexusVisuals.set(nex.id, { group, crystal, ring });
  }

  update(engine: GameEngine, viewerTeam: Team, dt: number): void {
    this.elapsed += dt;
    this.riverUniforms.uTime.value = this.elapsed;

    // Gentle wind sway on stealth grass bushes
    for (let i = 0; i < this.brushGroups.length; i++) {
      this.brushGroups[i].rotation.z = Math.sin(this.elapsed * 1.8 + i) * 0.045;
    }

    // Subtle torch flicker
    for (let i = 0; i < this.torchLights.length; i++) {
      this.torchLights[i].intensity = 2.4 + Math.sin(this.elapsed * 4.5 + i * 1.7) * 0.35;
    }

    // Floating ambient jungle fireflies
    const posAttr = this.fireflies.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < posAttr.count; i++) {
      const bx = this.fireflyBase[i * 3];
      const by = this.fireflyBase[i * 3 + 1];
      const bz = this.fireflyBase[i * 3 + 2];
      posAttr.setXYZ(
        i,
        bx + Math.sin(this.elapsed * 0.7 + i) * 1.4,
        by + Math.sin(this.elapsed * 1.4 + i * 0.5) * 0.55,
        bz + Math.cos(this.elapsed * 0.65 + i) * 1.4,
      );
    }
    posAttr.needsUpdate = true;

    // Soft-feathered Fog of War (3x3 box blur for smooth vision edges!)
    const grid = engine.fog.getGrid(viewerTeam);
    const sz = FOG_GRID_SIZE;
    for (let gz = 0; gz < sz; gz++) {
      for (let gx = 0; gx < sz; gx++) {
        let sum = 0;
        let cnt = 0;
        for (let dz = -1; dz <= 1; dz++) {
          const nz = gz + dz;
          if (nz < 0 || nz >= sz) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const nx = gx + dx;
            if (nx < 0 || nx >= sz) continue;
            sum += grid[nz * sz + nx];
            cnt++;
          }
        }
        const vis = sum / cnt;
        const idx = (gz * sz + gx) * 4;
        this.fogPixels[idx] = 6;
        this.fogPixels[idx + 1] = 14;
        this.fogPixels[idx + 2] = 28;
        this.fogPixels[idx + 3] = Math.round((1 - vis) * 145);
      }
    }
    this.fogTexture.needsUpdate = true;

    const player = engine.getPlayer();

    for (const t of engine.turrets) {
      const vis = this.turretVisuals.get(t.id);
      if (!vis) continue;
      vis.group.visible = t.alive;
      if (!t.alive) {
        if (vis.laser) vis.laser.visible = false;
        continue;
      }
      if (vis.crystal) {
        vis.crystal.rotation.y += dt * 1.6;
        vis.crystal.position.y = 7.25 + Math.sin(this.elapsed * 3 + t.pos.x) * 0.2;
      }
      if (vis.warningRing) {
        const mat = vis.warningRing.material as THREE.MeshBasicMaterial;
        if (t.team !== viewerTeam && player.alive) {
          const d = Math.hypot(player.pos.x - t.pos.x, player.pos.z - t.pos.z);
          if (d < t.attackRange + 5.5) {
            mat.opacity = t.targetId === player.id ? 0.72 : 0.28;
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
          const lPos = vis.laser.geometry.getAttribute('position') as THREE.BufferAttribute;
          lPos.setXYZ(0, t.pos.x, 7.25, t.pos.z);
          lPos.setXYZ(1, target.pos.x, 1.5, target.pos.z);
          lPos.needsUpdate = true;
        } else {
          vis.laser.visible = false;
        }
      }
    }

    for (const inh of engine.inhibitors) {
      const vis = this.inhibVisuals.get(inh.id);
      if (!vis) continue;
      if (vis.crystal) {
        vis.crystal.visible = inh.alive;
        vis.crystal.rotation.y += dt * 1.8;
        vis.crystal.position.y = 2.65 + Math.sin(this.elapsed * 2.6) * 0.24;
      }
    }

    for (const nex of engine.nexuses) {
      const vis = this.nexusVisuals.get(nex.id);
      if (!vis) continue;
      if (vis.crystal) {
        vis.crystal.visible = nex.alive;
        vis.crystal.rotation.y += dt * 1.25;
        vis.crystal.position.y = 3.85 + Math.sin(this.elapsed * 2.1) * 0.3;
      }
      if (vis.ring) {
        vis.ring.visible = nex.alive;
        vis.ring.rotation.z += dt * 1.5;
      }
    }
  }
}
