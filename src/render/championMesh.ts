import * as THREE from 'three';
import { ChampionEntity } from '../core/types';
import { CHAMPIONS_BY_ID } from '../core/champions';

export interface ChampionRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  leftArm: THREE.Object3D;
  rightArm: THREE.Object3D;
  leftLeg: THREE.Object3D;
  rightLeg: THREE.Object3D;
  weaponPivot: THREE.Object3D;
  shieldMesh: THREE.Mesh;
  recallBeam: THREE.Mesh;
  spinRing: THREE.Mesh;
  stunHalo: THREE.Mesh;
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

  const primaryMat = new THREE.MeshStandardMaterial({ color: def.primaryColor, roughness: 0.55, metalness: 0.25 });
  const secondaryMat = new THREE.MeshStandardMaterial({ color: def.secondaryColor, roughness: 0.65 });
  const accentMat = new THREE.MeshStandardMaterial({
    color: def.accentColor,
    emissive: def.accentColor,
    emissiveIntensity: 0.45,
    roughness: 0.35,
  });
  const skinMat = new THREE.MeshStandardMaterial({
    color: champ.defId === 'blitzcrank' ? '#eab308' : champ.defId === 'amumu' ? '#86efac' : '#f1c29b',
    roughness: 0.7,
  });

  const scaleFactor =
    champ.defId === 'garen' || champ.defId === 'darius' || champ.defId === 'blitzcrank'
      ? 1.15
      : champ.defId === 'amumu'
        ? 0.86
        : 1.0;
  bodyGroup.scale.setScalar(scaleFactor);

  // Selection ring on ground
  const ringColor = champ.isPlayer ? '#22c55e' : champ.team === playerTeam ? '#38bdf8' : '#ef4444';
  const selectRing = new THREE.Mesh(
    new THREE.RingGeometry(1.05, 1.3, 32),
    new THREE.MeshBasicMaterial({ color: ringColor, side: THREE.DoubleSide, transparent: true, opacity: 0.85 }),
  );
  selectRing.rotation.x = -Math.PI / 2;
  selectRing.position.y = 0.14;
  root.add(selectRing);

  // Legs
  const legGeo = new THREE.CapsuleGeometry(0.18, 0.55, 4, 8);
  const leftLeg = new THREE.Mesh(legGeo, secondaryMat);
  leftLeg.position.set(-0.24, 0.55, 0);
  leftLeg.castShadow = true;
  bodyGroup.add(leftLeg);

  const rightLeg = new THREE.Mesh(legGeo, secondaryMat);
  rightLeg.position.set(0.24, 0.55, 0);
  rightLeg.castShadow = true;
  bodyGroup.add(rightLeg);

  // Torso
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.35, 1.05, 8), primaryMat);
  torso.position.y = 1.4;
  torso.castShadow = true;
  bodyGroup.add(torso);

  // Pauldrons / Shoulders
  const pauldronGeo = new THREE.SphereGeometry(0.28, 8, 8);
  const pL = new THREE.Mesh(pauldronGeo, accentMat);
  pL.position.set(-0.55, 1.78, 0);
  bodyGroup.add(pL);
  const pR = new THREE.Mesh(pauldronGeo, accentMat);
  pR.position.set(0.55, 1.78, 0);
  bodyGroup.add(pR);

  // Head
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.36, 12, 12), skinMat);
  head.position.y = 2.25;
  head.castShadow = true;
  bodyGroup.add(head);

  // Hair / Helmet / Crown detail
  const helm = new THREE.Mesh(new THREE.SphereGeometry(0.39, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.58), primaryMat);
  helm.position.y = 2.28;
  bodyGroup.add(helm);

  // Special Silhouette Features
  if (champ.defId === 'ahri') {
    // 5 fanned white fox tails!
    const tailMat = new THREE.MeshStandardMaterial({ color: '#fff1f2', emissive: '#fbcfe8', emissiveIntensity: 0.25 });
    for (let i = -2; i <= 2; i++) {
      const tail = new THREE.Mesh(new THREE.ConeGeometry(0.18, 1.35, 6), tailMat);
      tail.position.set(i * 0.22, 1.25, -0.58);
      tail.rotation.x = -Math.PI * 0.35;
      tail.rotation.z = -i * 0.26;
      bodyGroup.add(tail);
    }
  } else if (champ.defId === 'garen' || champ.defId === 'darius') {
    // Flowing battle cape
    const cape = new THREE.Mesh(new THREE.BoxGeometry(0.82, 1.15, 0.08), accentMat);
    cape.position.set(0, 1.35, -0.45);
    cape.rotation.x = 0.18;
    bodyGroup.add(cape);
  }

  // Arms
  const armGeo = new THREE.CapsuleGeometry(0.14, 0.58, 4, 8);
  const leftArm = new THREE.Mesh(armGeo, primaryMat);
  leftArm.position.set(-0.56, 1.38, 0);
  bodyGroup.add(leftArm);

  const rightArm = new THREE.Group();
  rightArm.position.set(0.56, 1.68, 0);
  const rightArmMesh = new THREE.Mesh(armGeo, primaryMat);
  rightArmMesh.position.y = -0.32;
  rightArm.add(rightArmMesh);
  bodyGroup.add(rightArm);

  // Weapon attached to right arm pivot
  const weaponPivot = new THREE.Group();
  weaponPivot.position.set(0, -0.58, 0.28);
  rightArm.add(weaponPivot);
  buildWeapon(weaponPivot, def.weaponType, accentMat, secondaryMat);

  // Shield Dome VFX
  const shieldMesh = new THREE.Mesh(
    new THREE.SphereGeometry(1.55, 16, 12),
    new THREE.MeshBasicMaterial({ color: '#bae6fd', transparent: true, opacity: 0.28, wireframe: false }),
  );
  shieldMesh.position.y = 1.4;
  shieldMesh.visible = false;
  root.add(shieldMesh);

  // Recall Light Pillar
  const recallBeam = new THREE.Mesh(
    new THREE.CylinderGeometry(1.25, 1.25, 7.0, 18, 1, true),
    new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.32,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  recallBeam.position.y = 3.5;
  recallBeam.visible = false;
  root.add(recallBeam);

  // Garen E / Amumu W AoE Ring
  const spinRing = new THREE.Mesh(
    new THREE.RingGeometry(1.6, 4.3, 32),
    new THREE.MeshBasicMaterial({
      color: def.accentColor,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  spinRing.rotation.x = -Math.PI / 2;
  spinRing.position.y = 0.6;
  spinRing.visible = false;
  root.add(spinRing);

  // Stun / CC Halo
  const stunHalo = new THREE.Mesh(
    new THREE.TorusGeometry(0.65, 0.08, 6, 16),
    new THREE.MeshBasicMaterial({ color: '#facc15' }),
  );
  stunHalo.rotation.x = Math.PI / 2;
  stunHalo.position.y = 3.15;
  stunHalo.visible = false;
  root.add(stunHalo);

  // Crisp Overhead LOL Health/Mana/Level Sprite
  const hpCanvas = document.createElement('canvas');
  hpCanvas.width = 256;
  hpCanvas.height = 68;
  const hpCtx = hpCanvas.getContext('2d')!;
  const hpTex = new THREE.CanvasTexture(hpCanvas);
  hpTex.colorSpace = THREE.SRGBColorSpace;
  const hpSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: hpTex, transparent: true, depthTest: false }));
  hpSprite.position.y = 3.75;
  hpSprite.scale.set(3.8, 1.0, 1);
  hpSprite.renderOrder = 10;
  root.add(hpSprite);

  return {
    root,
    bodyGroup,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    weaponPivot,
    shieldMesh,
    recallBeam,
    spinRing,
    stunHalo,
    hpSprite,
    hpCanvas,
    hpCtx,
    hpTex,
  };
}

function buildWeapon(
  pivot: THREE.Object3D,
  type: string,
  accentMat: THREE.Material,
  metalMat: THREE.Material,
): void {
  switch (type) {
    case 'greatsword': {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.85, 0.08), metalMat);
      blade.position.set(0, 0.65, 0.4);
      blade.rotation.x = 0.6;
      pivot.add(blade);
      const guard = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.14, 0.16), accentMat);
      guard.position.set(0, 0.05, 0.1);
      pivot.add(guard);
      break;
    }
    case 'axe': {
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.0, 6), metalMat);
      shaft.position.set(0, 0.55, 0.35);
      shaft.rotation.x = 0.6;
      pivot.add(shaft);
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.68, 0.62), accentMat);
      head.position.set(0, 1.15, 0.72);
      pivot.add(head);
      break;
    }
    case 'staff':
    case 'crescent': {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.1, 6), metalMat);
      pole.position.set(0, 0.6, 0.2);
      pivot.add(pole);
      const tip = new THREE.Mesh(new THREE.OctahedronGeometry(0.26, 0), accentMat);
      tip.position.set(0, 1.7, 0.2);
      pivot.add(tip);
      break;
    }
    case 'orb': {
      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 12), accentMat);
      orb.position.set(0, 0.15, 0.45);
      pivot.add(orb);
      break;
    }
    case 'bow': {
      const bow = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.06, 6, 14, Math.PI * 1.1), accentMat);
      bow.position.set(0, 0.2, 0.35);
      bow.rotation.y = Math.PI / 2;
      pivot.add(bow);
      break;
    }
    case 'steamfist':
    case 'gauntlet': {
      const fist = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.45, 0.55), accentMat);
      fist.position.set(0, -0.05, 0.25);
      pivot.add(fist);
      break;
    }
    default: {
      const glow = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 8), accentMat);
      glow.position.set(0, 0, 0.2);
      pivot.add(glow);
    }
  }
}

export function updateChampionRig(
  rig: ChampionRig,
  champ: ChampionEntity,
  playerTeam: 'blue' | 'red',
  visible: boolean,
  dt: number,
): void {
  rig.root.visible = champ.alive && visible;
  if (!champ.alive || !visible) return;

  rig.root.position.set(champ.pos.x, 0, champ.pos.z);

  // Spin rapidly during Garen E!
  if (champ.effects.garenETimer > 0) {
    rig.bodyGroup.rotation.y += dt * 18;
  } else {
    rig.bodyGroup.rotation.y = champ.facing;
  }

  // Knockup hop!
  rig.bodyGroup.position.y = champ.effects.knockupTimer > 0 ? Math.sin(champ.effects.knockupTimer * Math.PI * 2) * 1.6 + 0.8 : 0;

  // Walk / attack / cast animations
  const isMoving = champ.command.type === 'move' || champ.command.type === 'attack_move' || champ.dashState !== null;
  const swing = isMoving ? Math.sin(champ.walkCycle) * 0.55 : 0;
  rig.leftLeg.rotation.x = swing;
  rig.rightLeg.rotation.x = -swing;
  rig.leftArm.rotation.x = -swing * 0.7;

  if (champ.attackAnimTimer > 0) {
    rig.rightArm.rotation.x = -1.6 + (1 - champ.attackAnimTimer / 0.25) * 2.1;
  } else if (champ.castAnimTimer > 0) {
    rig.rightArm.rotation.x = -1.4;
    rig.leftArm.rotation.x = -1.2;
  } else {
    rig.rightArm.rotation.x = swing * 0.7;
  }

  // Status VFX overlays
  rig.shieldMesh.visible = champ.effects.shield > 1;
  rig.recallBeam.visible = champ.recallTimer > 0;
  if (rig.recallBeam.visible) rig.recallBeam.rotation.y += dt * 4;

  const spinActive = champ.effects.garenETimer > 0 || champ.effects.amumuWActive;
  rig.spinRing.visible = spinActive;
  if (spinActive) rig.spinRing.rotation.z += dt * 8;

  const cced =
    champ.effects.stunTimer > 0 ||
    champ.effects.rootTimer > 0 ||
    champ.effects.charmTimer > 0 ||
    champ.effects.silenceTimer > 0;
  rig.stunHalo.visible = cced;
  if (cced) rig.stunHalo.rotation.z += dt * 5;

  // Draw crisp overhead LOL health/mana bar
  drawChampionOverheadBar(rig, champ, playerTeam);
}

function drawChampionOverheadBar(rig: ChampionRig, champ: ChampionEntity, playerTeam: 'blue' | 'red'): void {
  const ctx = rig.hpCtx;
  const w = rig.hpCanvas.width;
  const h = rig.hpCanvas.height;
  ctx.clearRect(0, 0, w, h);

  // Champion Chinese name + status label
  ctx.font = 'bold 16px "Segoe UI", "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#0f172a';
  ctx.fillText(champ.cnName, w / 2 + 1, 17);
  ctx.fillStyle = champ.isPlayer ? '#fde047' : '#f8fafc';
  ctx.fillText(champ.cnName, w / 2, 16);

  // Bar background frame
  const bx = 42;
  const by = 24;
  const bw = 196;
  const bh = 18;
  ctx.fillStyle = 'rgba(10, 15, 25, 0.92)';
  ctx.fillRect(bx - 2, by - 2, bw + 4, bh + 12);

  // Level Badge
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(10, by - 2, 30, bh + 12);
  ctx.strokeStyle = '#c89b3c';
  ctx.lineWidth = 2;
  ctx.strokeRect(10, by - 2, 30, bh + 12);
  ctx.fillStyle = '#fef3c7';
  ctx.font = 'bold 16px sans-serif';
  ctx.fillText(String(champ.level), 25, by + 18);

  // HP fill
  const hpRatio = Math.max(0, Math.min(1, champ.hp / Math.max(1, champ.stats.maxHp)));
  ctx.fillStyle = champ.isPlayer ? '#22c55e' : champ.team === playerTeam ? '#38bdf8' : '#ef4444';
  ctx.fillRect(bx, by, bw * hpRatio, bh);

  // Shield overlay bar
  if (champ.effects.shield > 0) {
    const shRatio = Math.min(1, champ.effects.shield / Math.max(1, champ.stats.maxHp));
    ctx.fillStyle = 'rgba(248, 250, 252, 0.85)';
    ctx.fillRect(bx + Math.max(0, bw * hpRatio - bw * shRatio * 0.5), by, Math.min(bw, bw * shRatio), bh);
  }

  // LOL HP tick marks (every 200 HP)
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  const ticks = Math.floor(champ.stats.maxHp / 200);
  for (let i = 1; i < ticks; i++) {
    const tx = bx + ((i * 200) / champ.stats.maxHp) * bw;
    ctx.fillRect(tx, by, 1.5, bh);
  }

  // Mana bar
  if (champ.stats.maxMana > 0) {
    const mpRatio = Math.max(0, Math.min(1, champ.mana / champ.stats.maxMana));
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(bx, by + bh + 2, bw, 6);
    ctx.fillStyle = '#3b82f6';
    ctx.fillRect(bx, by + bh + 2, bw * mpRatio, 6);
  }

  // Recall progress text
  if (champ.recallTimer > 0) {
    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 13px sans-serif';
    ctx.fillText(`回城中 ${champ.recallTimer.toFixed(1)}s`, w / 2, 65);
  }

  rig.hpTex.needsUpdate = true;
}
