/**
 * High-Precision 3D glTF 2.0 Binary (.glb) Asset Generator
 * Builds sculpted, multi-part PBR 3D models for all 16 champions and 5 Rift structures/bosses
 * and exports genuine binary .glb files into public/models/.
 *
 * Hierarchy conventions (animated by src/render/championMesh.ts at runtime):
 *   Root -> Hips -> Torso -> Head, LeftArm, RightArm (-> WeaponPivot), BackAccessory
 *                -> LeftLeg, RightLeg
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';

// Node.js polyfill for FileReader used by Three.js GLTFExporter binary mode
if (typeof globalThis.FileReader === 'undefined') {
  globalThis.FileReader = class NodeFileReader {
    result = null;
    onloadend = null;
    onerror = null;
    async readAsArrayBuffer(blob) {
      try {
        this.result = await blob.arrayBuffer();
        if (this.onloadend) this.onloadend({ target: this });
      } catch (err) {
        if (this.onerror) this.onerror(err);
      }
    }
    async readAsDataURL(blob) {
      try {
        const buf = Buffer.from(await blob.arrayBuffer());
        this.result = `data:${blob.type || 'application/octet-stream'};base64,${buf.toString('base64')}`;
        if (this.onloadend) this.onloadend({ target: this });
      } catch (err) {
        if (this.onerror) this.onerror(err);
      }
    }
  };
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_CHAMPS = path.resolve(__dirname, '../public/models/champions');
const OUT_STRUCT = path.resolve(__dirname, '../public/models/structures');
fs.mkdirSync(OUT_CHAMPS, { recursive: true });
fs.mkdirSync(OUT_STRUCT, { recursive: true });

const exporter = new GLTFExporter();

function exportGlb(object, outPath) {
  return new Promise((resolve, reject) => {
    exporter.parse(
      object,
      (result) => {
        if (!(result instanceof ArrayBuffer)) {
          reject(new Error(`Expected ArrayBuffer for ${outPath}`));
          return;
        }
        fs.writeFileSync(outPath, Buffer.from(result));
        resolve(result.byteLength);
      },
      (err) => reject(err),
      { binary: true },
    );
  });
}

function matPBR(color, roughness = 0.5, metalness = 0.2, emissive = null, emissiveIntensity = 0.0) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    ...(emissive ? { emissive, emissiveIntensity } : {}),
  });
}

/** Sculpted Lathe chestplate armor */
function createTorsoGeometry(bulk = 1.0) {
  const pts = [
    new THREE.Vector2(0.01, 0.0),
    new THREE.Vector2(0.28 * bulk, 0.04),
    new THREE.Vector2(0.32 * bulk, 0.25),
    new THREE.Vector2(0.36 * bulk, 0.52),
    new THREE.Vector2(0.46 * bulk, 0.82),
    new THREE.Vector2(0.42 * bulk, 0.98),
    new THREE.Vector2(0.22 * bulk, 1.06),
    new THREE.Vector2(0.01, 1.08),
  ];
  return new THREE.LatheGeometry(pts, 16);
}

/** Sculpted armored greave leg */
function createLeg(primary, metal, trim, bulk = 1.0) {
  const g = new THREE.Group();
  const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.15 * bulk, 0.34, 8, 12), primary);
  thigh.position.y = -0.22;
  g.add(thigh);

  const knee = new THREE.Mesh(new THREE.SphereGeometry(0.14 * bulk, 10, 10), trim);
  knee.position.set(0, -0.44, 0.05);
  g.add(knee);

  const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.13 * bulk, 0.16 * bulk, 0.38, 12), metal);
  shin.position.y = -0.66;
  g.add(shin);

  const boot = new THREE.Mesh(new THREE.BoxGeometry(0.26 * bulk, 0.14, 0.42 * bulk), metal);
  boot.position.set(0, -0.86, 0.09);
  g.add(boot);

  return g;
}

/** Sculpted armored arm with gauntlet & shoulder pauldron */
function createArm(primary, metal, trim, side, bulk = 1.0, oversizedFist = false) {
  const g = new THREE.Group();
  // Layered curved pauldron
  const pauldron = new THREE.Mesh(
    new THREE.SphereGeometry(0.26 * bulk, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.65),
    metal,
  );
  pauldron.position.set(side * 0.06, 0.08, 0);
  pauldron.rotation.z = -side * 0.35;
  g.add(pauldron);

  const pauldronRim = new THREE.Mesh(new THREE.TorusGeometry(0.24 * bulk, 0.035, 8, 18), trim);
  pauldronRim.position.set(side * 0.08, 0.02, 0);
  pauldronRim.rotation.x = Math.PI / 2;
  pauldronRim.rotation.y = side * 0.35;
  g.add(pauldronRim);

  const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.12 * bulk, 0.3, 8, 12), primary);
  upper.position.y = -0.22;
  g.add(upper);

  const forearm = new THREE.Mesh(
    new THREE.CylinderGeometry(0.13 * bulk, 0.11 * bulk, 0.34, 12),
    metal,
  );
  forearm.position.y = -0.52;
  g.add(forearm);

  const fistSize = oversizedFist ? 0.24 * bulk : 0.12 * bulk;
  const fist = new THREE.Mesh(new THREE.DodecahedronGeometry(fistSize, 1), oversizedFist ? trim : metal);
  fist.position.set(0, -0.74, 0.04);
  g.add(fist);

  return g;
}

function buildWeapon(type, metal, trim, glow) {
  const w = new THREE.Group();
  w.name = 'WeaponMesh';

  switch (type) {
    case 'greatsword': {
      // Sculpted Demacian Greatsword with fuller groove & winged crossguard
      const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.45, 10), trim);
      const pommel = new THREE.Mesh(new THREE.OctahedronGeometry(0.1, 0), glow);
      pommel.position.y = -0.26;
      const guard = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.14, 0.16), trim);
      guard.position.y = 0.24;
      const bladeShape = new THREE.Shape();
      bladeShape.moveTo(-0.15, 0);
      bladeShape.lineTo(-0.18, 1.55);
      bladeShape.lineTo(0, 1.98);
      bladeShape.lineTo(0.18, 1.55);
      bladeShape.lineTo(0.15, 0);
      bladeShape.closePath();
      const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, {
        depth: 0.06,
        bevelEnabled: true,
        bevelThickness: 0.03,
        bevelSize: 0.03,
        bevelSegments: 2,
      });
      bladeGeo.center();
      const blade = new THREE.Mesh(bladeGeo, metal);
      blade.position.y = 1.25;
      const core = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.3, 0.11), glow);
      core.position.y = 1.1;
      w.add(grip, pommel, guard, blade, core);
      w.rotation.x = 0.65;
      break;
    }
    case 'axe': {
      // Noxian Double-Beard Battleaxe
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 2.2, 10), metal);
      shaft.position.y = 0.7;
      const axeShape = new THREE.Shape();
      axeShape.moveTo(0, -0.32);
      axeShape.quadraticCurveTo(0.55, -0.58, 0.72, -0.2);
      axeShape.quadraticCurveTo(0.84, 0.12, 0.62, 0.56);
      axeShape.lineTo(0.05, 0.35);
      axeShape.closePath();
      const headGeo = new THREE.ExtrudeGeometry(axeShape, {
        depth: 0.06,
        bevelEnabled: true,
        bevelThickness: 0.025,
        bevelSize: 0.02,
      });
      const head = new THREE.Mesh(headGeo, metal);
      head.position.set(0.02, 1.48, -0.03);
      const edge = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.72, 0.12), glow);
      edge.position.set(0.68, 1.48, 0);
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.38, 6), trim);
      spike.position.y = 1.98;
      w.add(shaft, head, edge, spike);
      w.rotation.x = 0.62;
      break;
    }
    case 'katana': {
      // Yasuo's long curved wind Katana
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.45, 8), trim);
      const tsuba = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.04, 12), trim);
      tsuba.position.y = 0.24;
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.95, 0.1), metal);
      blade.position.set(0, 1.2, 0.04);
      blade.rotation.x = -0.05;
      const windAura = new THREE.Mesh(new THREE.BoxGeometry(0.07, 1.75, 0.04), glow);
      windAura.position.set(0, 1.2, 0.09);
      w.add(handle, tsuba, blade, windAura);
      w.rotation.x = 0.8;
      break;
    }
    case 'shadowblades': {
      // Zed's twin forearm shuriken-blades
      const bracer = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.3, 10), metal);
      const b1 = new THREE.Mesh(new THREE.ConeGeometry(0.08, 1.05, 4), metal);
      b1.position.set(0.06, 0.52, 0.12);
      const b2 = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.9, 4), glow);
      b2.position.set(-0.06, 0.46, 0.12);
      w.add(bracer, b1, b2);
      w.rotation.x = 1.25;
      break;
    }
    case 'rocketlauncher': {
      // Jinx's Fishbones shark-mouth rocket launcher!
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.22, 1.85, 14), metal);
      tube.rotation.x = Math.PI / 2;
      tube.position.set(0, 0.15, 0.5);
      const mouth = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.26, 0.4, 12), trim);
      mouth.rotation.x = Math.PI / 2;
      mouth.position.set(0, 0.15, 1.42);
      const core = new THREE.Mesh(new THREE.SphereGeometry(0.19, 10, 10), glow);
      core.position.set(0, 0.15, 1.5);
      const fin = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.42, 4), trim);
      fin.position.set(0, 0.44, 0.55);
      fin.rotation.x = -0.35;
      w.add(tube, mouth, core, fin);
      break;
    }
    case 'crossbow': {
      // Vayne's wrist silver-bolt crossbow
      const stock = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.72), metal);
      stock.position.z = 0.28;
      const limb = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.045, 8, 16, Math.PI), trim);
      limb.rotation.x = Math.PI / 2;
      limb.position.set(0, 0.02, 0.48);
      const bolt = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.55, 6), glow);
      bolt.rotation.x = Math.PI / 2;
      bolt.position.set(0, 0.05, 0.55);
      w.add(stock, limb, bolt);
      break;
    }
    case 'scythe': {
      // Thresh's chained spectral scythe + lantern glow
      const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.65, 8), metal);
      chain.position.y = 0.55;
      const hook = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.06, 8, 16, Math.PI * 1.15), glow);
      hook.position.set(0.28, 1.32, 0);
      hook.rotation.z = Math.PI * 0.35;
      w.add(chain, hook);
      w.rotation.x = 0.65;
      break;
    }
    case 'staff':
    case 'crescent': {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 2.25, 10), trim);
      pole.position.y = 0.65;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.045, 8, 18, type === 'crescent' ? Math.PI * 1.35 : Math.PI * 2), trim);
      ring.position.y = 1.9;
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.2, 0), glow);
      gem.position.y = 1.9;
      w.add(pole, ring, gem);
      w.rotation.x = 0.25;
      break;
    }
    case 'orb': {
      const orb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.32, 2), glow);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.03, 8, 24), trim);
      ring.rotation.x = Math.PI * 0.35;
      w.add(orb, ring);
      w.position.set(0, 0.1, 0.45);
      break;
    }
    case 'bow': {
      const arc = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.055, 8, 20, Math.PI * 1.12), glow);
      arc.rotation.y = Math.PI / 2;
      arc.rotation.z = -Math.PI * 0.56;
      const arrow = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.2, 6), metal);
      arrow.rotation.x = Math.PI / 2;
      arrow.position.z = 0.35;
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.24, 5), glow);
      tip.rotation.x = Math.PI / 2;
      tip.position.z = 0.95;
      w.add(arc, arrow, tip);
      break;
    }
    case 'gauntlet':
    case 'steamfist': {
      const housing = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.44, 0.56), trim);
      const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), glow);
      crystal.position.set(0, 0.18, 0.12);
      w.add(housing, crystal);
      break;
    }
    case 'rockfists': {
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.42, 0), metal);
      const vein = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), glow);
      vein.position.y = 0.18;
      w.add(rock, vein);
      break;
    }
    default: {
      const aura = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 1), glow);
      w.add(aura);
    }
  }
  return w;
}

const CHAMPION_SPECS = [
  { id: 'garen', primary: '#1d4ed8', secondary: '#cbd5e1', trim: '#f59e0b', glow: '#fde047', skin: '#f1c29b', weapon: 'greatsword', bulk: 1.2, accessory: 'cape', headStyle: 'demacia' },
  { id: 'darius', primary: '#7f1d1d', secondary: '#374151', trim: '#991b1b', glow: '#ef4444', skin: '#e8b692', weapon: 'axe', bulk: 1.24, accessory: 'cape', headStyle: 'spikes' },
  { id: 'leesin', primary: '#b45309', secondary: '#fef3c7', trim: '#dc2626', glow: '#fb923c', skin: '#e8b990', weapon: 'fists', bulk: 1.0, accessory: 'scarf', headStyle: 'blindfold' },
  { id: 'amumu', primary: '#15803d', secondary: '#bef264', trim: '#4ade80', glow: '#38bdf8', skin: '#86efac', weapon: 'bandages', bulk: 0.85, accessory: 'bandages', headStyle: 'mummy' },
  { id: 'ahri', primary: '#be123c', secondary: '#fff1f2', trim: '#f59e0b', glow: '#38bdf8', skin: '#fde2cf', weapon: 'orb', bulk: 0.92, accessory: 'ninetails', headStyle: 'foxears' },
  { id: 'lux', primary: '#eab308', secondary: '#f8fafc', trim: '#facc15', glow: '#fef08a', skin: '#fde2cf', weapon: 'staff', bulk: 0.92, accessory: 'cape', headStyle: 'tiara' },
  { id: 'ezreal', primary: '#0284c7', secondary: '#e2e8f0', trim: '#facc15', glow: '#38bdf8', skin: '#f5cba7', weapon: 'gauntlet', bulk: 0.96, accessory: 'scarf', headStyle: 'spikyhair' },
  { id: 'ashe', primary: '#1e3a8a', secondary: '#e0f2fe', trim: '#93c5fd', glow: '#38bdf8', skin: '#f8d9c4', weapon: 'bow', bulk: 0.94, accessory: 'cape', headStyle: 'hood' },
  { id: 'blitzcrank', primary: '#ca8a04', secondary: '#1e293b', trim: '#facc15', glow: '#38bdf8', skin: '#eab308', weapon: 'steamfist', bulk: 1.32, accessory: 'steamvents', headStyle: 'robot' },
  { id: 'soraka', primary: '#7e22ce', secondary: '#fef9c3', trim: '#f59e0b', glow: '#34d399', skin: '#d8b4fe', weapon: 'crescent', bulk: 0.92, accessory: 'cape', headStyle: 'horn' },
  // 6 NEW CHAMPIONS!
  { id: 'yasuo', primary: '#1e40af', secondary: '#1e293b', trim: '#94a3b8', glow: '#38bdf8', skin: '#ebbfa0', weapon: 'katana', bulk: 1.02, accessory: 'windponytail', headStyle: 'ronin' },
  { id: 'zed', primary: '#18181b', secondary: '#450a0a', trim: '#94a3b8', glow: '#ef4444', skin: '#27272a', weapon: 'shadowblades', bulk: 1.05, accessory: 'shadowshuriken', headStyle: 'ninjahelm' },
  { id: 'jinx', primary: '#db2777', secondary: '#1e293b', trim: '#facc15', glow: '#38bdf8', skin: '#fde2cf', weapon: 'rocketlauncher', bulk: 0.9, accessory: 'twinbraids', headStyle: 'jinx' },
  { id: 'vayne', primary: '#312e81', secondary: '#111827', trim: '#e2e8f0', glow: '#a855f7', skin: '#f3cfb6', weapon: 'crossbow', bulk: 0.94, accessory: 'cape', headStyle: 'goggles' },
  { id: 'thresh', primary: '#064e3b', secondary: '#111827', trim: '#34d399', glow: '#10b981', skin: '#10b981', weapon: 'scythe', bulk: 1.15, accessory: 'lantern', headStyle: 'skullflame' },
  { id: 'malphite', primary: '#44403c', secondary: '#292524', trim: '#78716c', glow: '#f97316', skin: '#57534e', weapon: 'rockfists', bulk: 1.48, accessory: 'mountainback', headStyle: 'golem' },
];

function buildChampionGlbScene(spec) {
  const root = new THREE.Group();
  root.name = `Champ_${spec.id}`;

  const primary = matPBR(spec.primary, 0.52, 0.25);
  const secondary = matPBR(spec.secondary, 0.58, 0.35);
  const trim = matPBR(spec.trim, 0.32, 0.72);
  const glow = matPBR(spec.glow, 0.2, 0.1, spec.glow, 1.35);
  const skin = matPBR(spec.skin, 0.65, 0.05);

  const hips = new THREE.Group();
  hips.name = 'Hips';
  hips.position.y = 0.94;
  root.add(hips);

  // Legs
  const leftLeg = createLeg(primary, secondary, trim, spec.bulk);
  leftLeg.name = 'LeftLeg';
  leftLeg.position.set(-0.22 * spec.bulk, 0, 0);
  hips.add(leftLeg);

  const rightLeg = createLeg(primary, secondary, trim, spec.bulk);
  rightLeg.name = 'RightLeg';
  rightLeg.position.set(0.22 * spec.bulk, 0, 0);
  hips.add(rightLeg);

  // Belt / Waist sash
  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.35 * spec.bulk, 0.37 * spec.bulk, 0.18, 14), trim);
  belt.position.y = 0.06;
  hips.add(belt);
  const buckle = new THREE.Mesh(new THREE.OctahedronGeometry(0.12, 0), glow);
  buckle.position.set(0, 0.06, 0.36 * spec.bulk);
  hips.add(buckle);

  // Torso
  const torso = new THREE.Group();
  torso.name = 'Torso';
  torso.position.y = 0.1;
  hips.add(torso);

  const chest = new THREE.Mesh(createTorsoGeometry(spec.bulk), primary);
  torso.add(chest);

  // Chest crest armor plate
  const chestPlate = new THREE.Mesh(new THREE.BoxGeometry(0.44 * spec.bulk, 0.42, 0.18), trim);
  chestPlate.position.set(0, 0.64, 0.32 * spec.bulk);
  torso.add(chestPlate);
  const chestGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), glow);
  chestGem.position.set(0, 0.66, 0.42 * spec.bulk);
  torso.add(chestGem);

  // Head
  const head = new THREE.Group();
  head.name = 'Head';
  head.position.y = 1.24;
  torso.add(head);

  const skull = new THREE.Mesh(
    spec.headStyle === 'golem' ? new THREE.DodecahedronGeometry(0.42, 0) : new THREE.SphereGeometry(0.32, 16, 14),
    skin,
  );
  head.add(skull);

  // Glowing eyes
  const eyeGeo = new THREE.SphereGeometry(0.055, 8, 8);
  const eyeL = new THREE.Mesh(eyeGeo, glow);
  eyeL.position.set(-0.11, 0.04, 0.28);
  const eyeR = new THREE.Mesh(eyeGeo, glow);
  eyeR.position.set(0.11, 0.04, 0.28);
  head.add(eyeL, eyeR);

  // Signature headgear / hair
  if (spec.headStyle === 'foxears') {
    const earGeo = new THREE.ConeGeometry(0.12, 0.34, 6);
    const eL = new THREE.Mesh(earGeo, primary);
    eL.position.set(-0.2, 0.32, 0);
    eL.rotation.z = 0.28;
    const eR = new THREE.Mesh(earGeo, primary);
    eR.position.set(0.2, 0.32, 0);
    eR.rotation.z = -0.28;
    head.add(eL, eR);
  } else if (spec.headStyle === 'ninjahelm' || spec.headStyle === 'spikes') {
    const helm = new THREE.Mesh(new THREE.SphereGeometry(0.36, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.65), secondary);
    const hornL = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.42, 6), trim);
    hornL.position.set(-0.26, 0.26, 0.05);
    hornL.rotation.z = 0.55;
    const hornR = hornL.clone();
    hornR.position.x = 0.26;
    hornR.rotation.z = -0.55;
    head.add(helm, hornL, hornR);
  } else if (spec.headStyle === 'tiara' || spec.headStyle === 'horn') {
    const crown = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.045, 8, 18), trim);
    crown.rotation.x = Math.PI / 2;
    crown.position.y = 0.22;
    const spire = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.36, 6), glow);
    spire.position.set(0, 0.38, 0.22);
    spire.rotation.x = 0.25;
    head.add(crown, spire);
  } else if (spec.headStyle === 'skullflame') {
    for (let i = 0; i < 5; i++) {
      const fl = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.46, 5), glow);
      fl.position.set((i - 2) * 0.1, 0.38 + (i % 2) * 0.08, -0.04);
      head.add(fl);
    }
  } else if (spec.headStyle === 'goggles') {
    const gog = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.13, 0.18), glow);
    gog.position.set(0, 0.05, 0.27);
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.35, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.6), secondary);
    head.add(gog, hair);
  } else {
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.35, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.6), primary);
    cap.position.y = 0.04;
    head.add(cap);
  }

  // Arms
  const oversized = spec.weapon === 'steamfist' || spec.weapon === 'rockfists';
  const leftArm = createArm(primary, secondary, trim, -1, spec.bulk, oversized);
  leftArm.name = 'LeftArm';
  leftArm.position.set(-0.5 * spec.bulk, 0.9, 0);
  torso.add(leftArm);

  const rightArm = createArm(primary, secondary, trim, 1, spec.bulk, oversized);
  rightArm.name = 'RightArm';
  rightArm.position.set(0.5 * spec.bulk, 0.9, 0);
  torso.add(rightArm);

  // Weapon Pivot on Right Hand
  const weaponPivot = new THREE.Group();
  weaponPivot.name = 'WeaponPivot';
  weaponPivot.position.set(0, -0.74, 0.14);
  weaponPivot.add(buildWeapon(spec.weapon, secondary, trim, glow));
  rightArm.add(weaponPivot);

  // Back Accessory (Nine Tails, Cape, Twin Braids, Shadow Shuriken, Lantern, Mountain Spikes, Wind Ponytail)
  const backAcc = new THREE.Group();
  backAcc.name = 'BackAccessory';
  backAcc.position.set(0, 0.85, -0.36 * spec.bulk);
  torso.add(backAcc);

  if (spec.accessory === 'ninetails') {
    const tailMat = matPBR('#fff1f2', 0.4, 0.05, '#fbcfe8', 0.35);
    for (let i = -4; i <= 4; i++) {
      const tail = new THREE.Mesh(new THREE.ConeGeometry(0.15, 1.55, 8), tailMat);
      tail.position.set(i * 0.14, -0.15 + Math.abs(i) * 0.04, -0.25);
      tail.rotation.x = -Math.PI * 0.38;
      tail.rotation.z = -i * 0.19;
      backAcc.add(tail);
    }
  } else if (spec.accessory === 'twinbraids') {
    const braidMat = matPBR('#38bdf8', 0.45, 0.1, '#0284c7', 0.25);
    for (const side of [-1, 1]) {
      const b = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 1.65, 6, 10), braidMat);
      b.position.set(side * 0.22, -0.55, -0.15);
      b.rotation.z = side * 0.18;
      b.rotation.x = -0.2;
      backAcc.add(b);
    }
  } else if (spec.accessory === 'shadowshuriken') {
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.08, 10), trim);
    hub.rotation.x = Math.PI / 2;
    backAcc.add(hub);
    for (let i = 0; i < 4; i++) {
      const blade = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.65, 4), trim);
      const a = (i / 4) * Math.PI * 2;
      blade.position.set(Math.cos(a) * 0.35, Math.sin(a) * 0.35, 0);
      blade.rotation.z = a - Math.PI / 2;
      backAcc.add(blade);
    }
  } else if (spec.accessory === 'mountainback') {
    for (let i = -1; i <= 1; i++) {
      const crag = new THREE.Mesh(new THREE.ConeGeometry(0.45, 1.25, 6), primary);
      crag.position.set(i * 0.35, 0.35 - Math.abs(i) * 0.15, -0.18);
      crag.rotation.x = -0.35;
      backAcc.add(crag);
    }
  } else if (spec.accessory === 'lantern') {
    const cage = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.2, 0.52, 6), trim);
    const soul = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), glow);
    cage.position.set(-0.55, -0.45, 0.35);
    soul.position.copy(cage.position);
    backAcc.add(cage, soul);
  } else if (spec.accessory === 'windponytail') {
    const hair = new THREE.Mesh(new THREE.ConeGeometry(0.2, 1.25, 8), secondary);
    hair.position.set(0, 0.32, -0.2);
    hair.rotation.x = -1.1;
    backAcc.add(hair);
  } else if (spec.accessory === 'steamvents') {
    for (const side of [-1, 1]) {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.15, 0.72, 10), secondary);
      pipe.position.set(side * 0.32, 0.25, -0.15);
      pipe.rotation.x = -0.22;
      backAcc.add(pipe);
    }
  } else {
    // Flowing layered battle cape
    const cape = new THREE.Mesh(new THREE.BoxGeometry(0.86 * spec.bulk, 1.32, 0.08), trim);
    cape.position.set(0, -0.52, -0.06);
    cape.rotation.x = 0.2;
    backAcc.add(cape);
  }

  return root;
}

function buildTurretGlb() {
  const g = new THREE.Group();
  g.name = 'RiftTurret';
  const stone = matPBR('#5c6b7c', 0.78, 0.18);
  const darkStone = matPBR('#334155', 0.85, 0.22);
  const gold = matPBR('#c89b3c', 0.32, 0.75);

  // Octagonal stepped plinth
  const base1 = new THREE.Mesh(new THREE.CylinderGeometry(2.55, 2.95, 0.7, 8), darkStone);
  base1.position.y = 0.35;
  const base2 = new THREE.Mesh(new THREE.CylinderGeometry(2.15, 2.45, 0.75, 8), stone);
  base2.position.y = 1.05;

  // Tapered fluted obelisk column
  const col = new THREE.Mesh(new THREE.CylinderGeometry(1.18, 1.85, 4.3, 8), stone);
  col.position.y = 3.5;

  // Four buttress fins
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.45, 3.6, 0.95), darkStone);
    fin.position.set(Math.cos(a) * 1.45, 2.5, Math.sin(a) * 1.45);
    fin.rotation.y = -a;
    g.add(fin);
  }

  // Ornate gilded crown cradle
  const crown = new THREE.Mesh(new THREE.CylinderGeometry(1.88, 1.32, 0.95, 8), gold);
  crown.position.y = 5.85;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.65, 0.14, 10, 24), gold);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 6.35;

  g.add(base1, base2, col, crown, ring);
  return g;
}

function buildNexusGlb() {
  const g = new THREE.Group();
  g.name = 'RiftNexus';
  const stone = matPBR('#334155', 0.65, 0.35);
  const gold = matPBR('#d4a33a', 0.28, 0.8);

  const dais = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 4.1, 1.1, 8), stone);
  dais.position.y = 0.55;
  const trimRing = new THREE.Mesh(new THREE.TorusGeometry(3.55, 0.18, 10, 32), gold);
  trimRing.rotation.x = Math.PI / 2;
  trimRing.position.y = 1.15;

  // 4 curved golden pillars cradling the core
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.55, 3.4, 0.72), gold);
    pillar.position.set(Math.cos(a) * 2.55, 2.35, Math.sin(a) * 2.55);
    pillar.rotation.y = -a;
    pillar.rotation.z = 0.18;
    g.add(pillar);
  }

  g.add(dais, trimRing);
  return g;
}

function buildInhibitorGlb() {
  const g = new THREE.Group();
  g.name = 'RiftInhibitor';
  const stone = matPBR('#475569', 0.72, 0.28);
  const gold = matPBR('#c89b3c', 0.35, 0.72);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(2.15, 2.65, 0.95, 6), stone);
  base.position.y = 0.48;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(2.2, 0.14, 8, 6), gold);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.98;
  g.add(base, rim);
  return g;
}

function buildDragonGlb() {
  const g = new THREE.Group();
  g.name = 'InfernalDrake';
  const scale = matPBR('#9a3412', 0.55, 0.25, '#7c2d12', 0.35);
  const magma = matPBR('#fb923c', 0.25, 0.1, '#f97316', 1.4);

  const body = new THREE.Mesh(new THREE.DodecahedronGeometry(1.75, 1), scale);
  body.scale.set(1.0, 0.85, 1.35);
  body.position.y = 2.4;
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.82, 1.9, 10), scale);
  neck.position.set(0, 3.4, 1.45);
  neck.rotation.x = 0.55;
  const head = new THREE.Mesh(new THREE.ConeGeometry(0.68, 1.55, 7), scale);
  head.position.set(0, 4.15, 2.35);
  head.rotation.x = Math.PI * 0.45;
  const crest = new THREE.Mesh(new THREE.OctahedronGeometry(0.45, 0), magma);
  crest.position.set(0, 2.6, 0.4);
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.55, 3.2, 8), scale);
  tail.position.set(0, 1.75, -2.55);
  tail.rotation.x = -Math.PI * 0.42;

  for (const side of [-1, 1]) {
    const wing = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.14, 1.85), scale);
    wing.position.set(side * 2.45, 3.1, -0.2);
    wing.rotation.z = -side * 0.32;
    const wingTrim = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.08, 0.28), magma);
    wingTrim.position.set(side * 2.45, 3.18, 0.6);
    wingTrim.rotation.z = -side * 0.32;
    g.add(wing, wingTrim);
  }
  g.add(body, neck, head, crest, tail);
  return g;
}

function buildBaronGlb() {
  const g = new THREE.Group();
  g.name = 'BaronNashor';
  const carapace = matPBR('#3b0764', 0.42, 0.4, '#581c87', 0.45);
  const voidGlow = matPBR('#d8b4fe', 0.18, 0.1, '#a855f7', 1.6);

  // Coiled massive Void serpent torso
  const baseCoil = new THREE.Mesh(new THREE.TorusGeometry(1.7, 0.72, 12, 20), carapace);
  baseCoil.rotation.x = Math.PI / 2;
  baseCoil.position.y = 0.85;
  const spire = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.65, 4.8, 12), carapace);
  spire.position.y = 2.85;
  const head = new THREE.Mesh(new THREE.DodecahedronGeometry(1.5, 1), carapace);
  head.position.set(0, 5.4, 0.45);

  // Side void heads & glowing eyes
  for (const side of [-1, 1]) {
    const subHead = new THREE.Mesh(new THREE.DodecahedronGeometry(0.75, 0), carapace);
    subHead.position.set(side * 1.45, 4.35, 0.55);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.24, 8, 8), voidGlow);
    eye.position.set(side * 0.52, 5.55, 1.55);
    g.add(subHead, eye);
  }
  // Dorsal spines
  for (let i = 0; i < 5; i++) {
    const spine = new THREE.Mesh(new THREE.ConeGeometry(0.28, 1.15, 6), voidGlow);
    spine.position.set(0, 1.8 + i * 0.9, -1.25);
    spine.rotation.x = -0.7;
    g.add(spine);
  }

  g.add(baseCoil, spire, head);
  return g;
}

async function main() {
  let totalBytes = 0;
  for (const spec of CHAMPION_SPECS) {
    const obj = buildChampionGlbScene(spec);
    const outPath = path.join(OUT_CHAMPS, `${spec.id}.glb`);
    const bytes = await exportGlb(obj, outPath);
    totalBytes += bytes;
    console.log(`Exported champion GLB: ${spec.id}.glb (${(bytes / 1024).toFixed(1)} KB)`);
  }

  const structures = [
    ['turret', buildTurretGlb()],
    ['nexus', buildNexusGlb()],
    ['inhibitor', buildInhibitorGlb()],
    ['dragon', buildDragonGlb()],
    ['baron', buildBaronGlb()],
  ];

  for (const [name, obj] of structures) {
    const outPath = path.join(OUT_STRUCT, `${name}.glb`);
    const bytes = await exportGlb(obj, outPath);
    totalBytes += bytes;
    console.log(`Exported structure GLB: ${name}.glb (${(bytes / 1024).toFixed(1)} KB)`);
  }

  console.log(`\nDone! Exported ${CHAMPION_SPECS.length + structures.length} high-precision .glb models (${(totalBytes / 1024).toFixed(1)} KB total).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
