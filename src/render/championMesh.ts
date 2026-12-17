import * as THREE from 'three';
import { ChampionEntity } from '../core/types';
import { CHAMPIONS_BY_ID } from '../core/champions';
import { modelRegistry } from './modelLoader';

export interface ChampionRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  hips?: THREE.Object3D;
  torso?: THREE.Object3D;
  leftArm?: THREE.Object3D;
  rightArm?: THREE.Object3D;
  leftLeg?: THREE.Object3D;
  rightLeg?: THREE.Object3D;
  backAccessory?: THREE.Object3D;
  mixer?: THREE.AnimationMixer;
  shieldMesh: THREE.Mesh;
  recallBeam: THREE.Mesh;
  spinRing: THREE.Mesh;
  stunHalo: THREE.Mesh;
  zedMarkMesh: THREE.Mesh;
  tornadoAura: THREE.Mesh;
  hpSprite: THREE.Sprite;
  hpCanvas: HTMLCanvasElement;
  hpCtx: CanvasRenderingContext2D;
  hpTex: THREE.CanvasTexture;
}

export function createChampionRig(champ: ChampionEntity, playerTeam: 'blue' | 'red'): ChampionRig {
  const def = CHAMPIONS_BY_ID[champ.defId];
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  // Team selection ring on ground
  const ringColor = champ.isPlayer ? '#22c55e' : champ.team === playerTeam ? '#38bdf8' : '#ef4444';
  const selectRing = new THREE.Mesh(
    new THREE.RingGeometry(1.08, 1.34, 36),
    new THREE.MeshBasicMaterial({ color: ringColor, side: THREE.DoubleSide, transparent: true, opacity: 0.9, depthWrite: false }),
  );
  selectRing.rotation.x = -Math.PI / 2;
  selectRing.position.y = 0.14;
  root.add(selectRing);

  // Shield Dome VFX
  const shieldMesh = new THREE.Mesh(
    new THREE.SphereGeometry(1.65, 20, 14),
    new THREE.MeshBasicMaterial({ color: '#bae6fd', transparent: true, opacity: 0.28, depthWrite: false }),
  );
  shieldMesh.position.y = 1.45;
  shieldMesh.visible = false;
  root.add(shieldMesh);

  // Recall Light Pillar
  const recallBeam = new THREE.Mesh(
    new THREE.CylinderGeometry(1.3, 1.3, 7.6, 20, 1, true),
    new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.36,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  recallBeam.position.y = 3.8;
  recallBeam.visible = false;
  root.add(recallBeam);

  // AoE spin / aura ring (Garen E, Amumu W, Malphite W)
  const spinRing = new THREE.Mesh(
    new THREE.RingGeometry(1.5, 4.4, 36),
    new THREE.MeshBasicMaterial({
      color: def.accentColor,
      transparent: true,
      opacity: 0.5,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  spinRing.rotation.x = -Math.PI / 2;
  spinRing.position.y = 0.55;
  spinRing.visible = false;
  root.add(spinRing);

  // CC / Stun Halo
  const stunHalo = new THREE.Mesh(
    new THREE.TorusGeometry(0.7, 0.08, 8, 20),
    new THREE.MeshBasicMaterial({ color: '#facc15' }),
  );
  stunHalo.rotation.x = Math.PI / 2;
  stunHalo.position.y = 3.3;
  stunHalo.visible = false;
  root.add(stunHalo);

  // Zed Death Mark floating crimson shuriken
  const zedMarkMesh = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.45, 0),
    new THREE.MeshBasicMaterial({ color: '#ef4444' }),
  );
  zedMarkMesh.position.y = 3.55;
  zedMarkMesh.visible = false;
  root.add(zedMarkMesh);

  // Yasuo Q3 Tornado Ready swirling wind ring
  const tornadoAura = new THREE.Mesh(
    new THREE.TorusGeometry(1.45, 0.09, 8, 28),
    new THREE.MeshBasicMaterial({ color: '#7dd3fc', transparent: true, opacity: 0.8 }),
  );
  tornadoAura.rotation.x = Math.PI / 2;
  tornadoAura.position.y = 1.1;
  tornadoAura.visible = false;
  root.add(tornadoAura);

  // Crisp Overhead LOL Health/Mana/Level Sprite
  const hpCanvas = document.createElement('canvas');
  hpCanvas.width = 256;
  hpCanvas.height = 68;
  const hpCtx = hpCanvas.getContext('2d')!;
  const hpTex = new THREE.CanvasTexture(hpCanvas);
  hpTex.colorSpace = THREE.SRGBColorSpace;
  const hpSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: hpTex, transparent: true, depthTest: false }));
  hpSprite.position.y = 3.95;
  hpSprite.scale.set(3.9, 1.04, 1);
  hpSprite.renderOrder = 10;
  root.add(hpSprite);

  const rig: ChampionRig = {
    root,
    bodyGroup,
    shieldMesh,
    recallBeam,
    spinRing,
    stunHalo,
    zedMarkMesh,
    tornadoAura,
    hpSprite,
    hpCanvas,
    hpCtx,
    hpTex,
  };

  // Load the high-precision binary .glb model via GLTFLoader!
  modelRegistry
    .instantiate(`champions/${champ.defId}.glb`)
    .then(({ scene, animations }) => {
      bodyGroup.add(scene);
      rig.hips = scene.getObjectByName('Hips');
      rig.torso = scene.getObjectByName('Torso');
      rig.leftArm = scene.getObjectByName('LeftArm');
      rig.rightArm = scene.getObjectByName('RightArm');
      rig.leftLeg = scene.getObjectByName('LeftLeg');
      rig.rightLeg = scene.getObjectByName('RightLeg');
      rig.backAccessory = scene.getObjectByName('BackAccessory');

      // If an external custom .glb includes baked skeletal animations, auto-play via AnimationMixer!
      if (animations.length > 0) {
        rig.mixer = new THREE.AnimationMixer(scene);
        rig.mixer.clipAction(animations[0]).play();
      }
    })
    .catch((err) => {
      console.warn(`Failed to load GLB for ${champ.defId}, using fallback silhouette:`, err);
      const fallback = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.45, 1.2, 6, 10),
        new THREE.MeshStandardMaterial({ color: def.primaryColor }),
      );
      fallback.position.y = 1.1;
      bodyGroup.add(fallback);
    });

  return rig;
}

export function updateChampionRig(
  rig: ChampionRig,
  champ: ChampionEntity,
  playerTeam: 'blue' | 'red',
  visible: boolean,
  dt: number,
  elapsed: number,
): void {
  // Vayne Final Hour stealth hides her from enemy team!
  const stealthedFromViewer = champ.effects.vayneStealthTimer > 0 && champ.team !== playerTeam;
  rig.root.visible = champ.alive && visible && !stealthedFromViewer;
  if (!rig.root.visible) return;

  rig.root.position.set(champ.pos.x, 0, champ.pos.z);

  if (rig.mixer) {
    rig.mixer.update(dt);
  }

  // Spin rapidly during Garen E!
  if (champ.effects.garenETimer > 0) {
    rig.bodyGroup.rotation.y += dt * 19;
  } else {
    rig.bodyGroup.rotation.y = champ.facing;
  }

  // Knockup parabolic hop!
  rig.bodyGroup.position.y =
    champ.effects.knockupTimer > 0 ? Math.abs(Math.sin(champ.effects.knockupTimer * Math.PI * 2.2)) * 2.1 + 0.5 : 0;

  // Multi-joint procedural animation on .glb hierarchy
  const isMoving = champ.command.type === 'move' || champ.command.type === 'attack_move' || champ.dashState !== null;
  const swing = isMoving ? Math.sin(champ.walkCycle) * 0.62 : 0;

  if (rig.hips) {
    rig.hips.position.y = 0.94 + (isMoving ? Math.abs(Math.sin(champ.walkCycle)) * 0.08 : Math.sin(elapsed * 2.8) * 0.025);
  }
  if (rig.torso) {
    rig.torso.rotation.x = isMoving ? 0.12 : 0;
  }
  if (rig.leftLeg) rig.leftLeg.rotation.x = swing;
  if (rig.rightLeg) rig.rightLeg.rotation.x = -swing;
  if (rig.leftArm) {
    rig.leftArm.rotation.x = champ.castAnimTimer > 0 ? -1.3 : -swing * 0.75;
  }
  if (rig.rightArm) {
    if (champ.attackAnimTimer > 0) {
      const p = 1 - champ.attackAnimTimer / 0.25;
      rig.rightArm.rotation.x = -1.75 + Math.sin(p * Math.PI) * 2.4;
    } else if (champ.castAnimTimer > 0) {
      rig.rightArm.rotation.x = -1.45;
    } else {
      rig.rightArm.rotation.x = swing * 0.75;
    }
  }
  if (rig.backAccessory) {
    rig.backAccessory.rotation.x = isMoving ? 0.25 + Math.sin(elapsed * 9) * 0.08 : Math.sin(elapsed * 2.5) * 0.05;
  }

  // Status VFX overlays
  rig.shieldMesh.visible = champ.effects.shield > 1;
  rig.recallBeam.visible = champ.recallTimer > 0;
  if (rig.recallBeam.visible) rig.recallBeam.rotation.y += dt * 4.5;

  const spinActive = champ.effects.garenETimer > 0 || champ.effects.amumuWActive || champ.effects.malphiteWTimer > 0;
  rig.spinRing.visible = spinActive;
  if (spinActive) rig.spinRing.rotation.z += dt * 9;

  const cced =
    champ.effects.stunTimer > 0 ||
    champ.effects.rootTimer > 0 ||
    champ.effects.charmTimer > 0 ||
    champ.effects.silenceTimer > 0;
  rig.stunHalo.visible = cced;
  if (cced) rig.stunHalo.rotation.z += dt * 6;

  rig.zedMarkMesh.visible = champ.effects.zedMarkTimer > 0;
  if (rig.zedMarkMesh.visible) {
    rig.zedMarkMesh.rotation.y += dt * 8;
    rig.zedMarkMesh.scale.setScalar(1 + Math.sin(elapsed * 14) * 0.22);
  }

  rig.tornadoAura.visible = champ.defId === 'yasuo' && champ.effects.yasuoQStacks >= 2 && champ.effects.yasuoQTimer > 0;
  if (rig.tornadoAura.visible) {
    rig.tornadoAura.rotation.z += dt * 10;
    rig.tornadoAura.position.y = 0.8 + Math.sin(elapsed * 8) * 0.35;
  }

  drawChampionOverheadBar(rig, champ, playerTeam);
}

function drawChampionOverheadBar(rig: ChampionRig, champ: ChampionEntity, playerTeam: 'blue' | 'red'): void {
  const ctx = rig.hpCtx;
  const w = rig.hpCanvas.width;
  const h = rig.hpCanvas.height;
  ctx.clearRect(0, 0, w, h);

  ctx.font = 'bold 16px "Segoe UI", "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#070b14';
  ctx.fillText(champ.cnName, w / 2 + 1, 17);
  ctx.fillStyle = champ.isPlayer ? '#fde047' : '#f8fafc';
  ctx.fillText(champ.cnName, w / 2, 16);

  const bx = 42;
  const by = 24;
  const bw = 196;
  const bh = 18;
  ctx.fillStyle = 'rgba(7, 12, 22, 0.94)';
  ctx.fillRect(bx - 2, by - 2, bw + 4, bh + 12);

  // Level Badge
  ctx.fillStyle = '#091428';
  ctx.fillRect(10, by - 2, 30, bh + 12);
  ctx.strokeStyle = '#c89b3c';
  ctx.lineWidth = 2;
  ctx.strokeRect(10, by - 2, 30, bh + 12);
  ctx.fillStyle = '#fef3c7';
  ctx.font = 'bold 16px sans-serif';
  ctx.fillText(String(champ.level), 25, by + 18);

  const hpRatio = Math.max(0, Math.min(1, champ.hp / Math.max(1, champ.stats.maxHp)));
  ctx.fillStyle = champ.isPlayer ? '#22c55e' : champ.team === playerTeam ? '#38bdf8' : '#ef4444';
  ctx.fillRect(bx, by, bw * hpRatio, bh);

  if (champ.effects.shield > 0) {
    const shRatio = Math.min(1, champ.effects.shield / Math.max(1, champ.stats.maxHp));
    ctx.fillStyle = 'rgba(248, 250, 252, 0.88)';
    ctx.fillRect(bx + Math.max(0, bw * hpRatio - bw * shRatio * 0.5), by, Math.min(bw, bw * shRatio), bh);
  }

  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  const ticks = Math.floor(champ.stats.maxHp / 200);
  for (let i = 1; i < ticks; i++) {
    const tx = bx + ((i * 200) / champ.stats.maxHp) * bw;
    ctx.fillRect(tx, by, 1.5, bh);
  }

  if (champ.stats.maxMana > 0) {
    const mpRatio = Math.max(0, Math.min(1, champ.mana / champ.stats.maxMana));
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(bx, by + bh + 2, bw, 6);
    ctx.fillStyle = '#3b82f6';
    ctx.fillRect(bx, by + bh + 2, bw * mpRatio, 6);
  }

  if (champ.recallTimer > 0) {
    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 13px sans-serif';
    ctx.fillText(`回城中 ${champ.recallTimer.toFixed(1)}s`, w / 2, 65);
  }

  rig.hpTex.needsUpdate = true;
}
