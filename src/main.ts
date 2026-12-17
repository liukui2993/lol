import * as THREE from 'three';
import './ui/styles.css';
import { AbilitySlot, CombatEntity, MatchConfig, Vec2 } from './core/types';
import { GameEngine } from './core/gameEngine';
import { updateBots } from './ai/botController';
import { RiftScene } from './render/riftScene';
import { EntityRenderer } from './render/entityRenderer';
import { CameraController } from './render/cameraController';
import { SoundEngine } from './audio/soundEngine';
import { renderChampionSelect } from './ui/champSelect';
import { GameHud } from './ui/hud';
import { Minimap } from './ui/minimap';
import { dist } from './core/math';

const appRoot = document.getElementById('app')!;
const sound = new SoundEngine();

let activeCleanup: (() => void) | null = null;

function showChampionSelect(): void {
  if (activeCleanup) {
    activeCleanup();
    activeCleanup = null;
  }
  renderChampionSelect(appRoot, (cfg) => startMatch(cfg));
}

function startMatch(config: MatchConfig): void {
  if (activeCleanup) {
    activeCleanup();
    activeCleanup = null;
  }
  sound.unlock();
  appRoot.innerHTML = '';

  const container = document.createElement('div');
  container.className = 'game-container';
  appRoot.appendChild(container);

  // 1. Core Simulation Engine + 5v5 Autonomous Bot AI
  const engine = new GameEngine(config, updateBots);
  const player = engine.getPlayer();

  // 2. Three.js Renderer
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.domElement.className = 'webgl-canvas';
  container.appendChild(renderer.domElement);

  const rift = new RiftScene(engine);
  const entities = new EntityRenderer(rift.scene, engine, config.playerTeam);
  const camCtrl = new CameraController(window.innerWidth / Math.max(1, window.innerHeight), player.pos);

  // 3. UI HUD & Interactive Minimap
  const hud = new GameHud(container, engine, {
    onLevelAbility: (slot) => {
      engine.levelUpAbility(engine.getPlayer(), slot);
      hud.update(true);
    },
    onCastAbilityClick: (slot) => {
      const p = engine.getPlayer();
      engine.castAbility(p, slot, lastMouseWorld);
    },
    onCastSummonerClick: (idx) => {
      const p = engine.getPlayer();
      engine.castSummoner(p, idx, lastMouseWorld);
    },
    onRecallClick: () => {
      engine.startRecall(engine.getPlayer());
    },
    onToggleCameraLock: () => {
      camCtrl.locked = !camCtrl.locked;
      hud.setCameraLocked(camCtrl.locked);
    },
    onToggleMute: () => {
      sound.muted = !sound.muted;
      hud.setMuted(sound.muted);
    },
    onPlayAgain: () => showChampionSelect(),
  });

  const minimap = new Minimap(
    hud.minimapHost,
    (worldPos) => {
      camCtrl.locked = false;
      hud.setCameraLocked(false);
      camCtrl.jumpTo(worldPos);
    },
    (worldPos) => {
      engine.issueMove(engine.getPlayer(), worldPos, true);
    },
  );

  // 4. LOL Authentic Mouse & Keyboard Controls
  let lastMouseWorld: Vec2 = { ...player.pos };
  let attackMoveMode = false;

  const pickHostileAt = (worldPos: Vec2): CombatEntity | null => {
    const p = engine.getPlayer();
    const candidates = engine.getHostileTargets(p.team, true);
    let best: CombatEntity | null = null;
    let bestD = 3.2; // generous click radius
    for (const c of candidates) {
      if (c.kind !== 'turret' && c.kind !== 'inhibitor' && c.kind !== 'nexus' && !engine.fog.isVisibleTo(c.pos, p.team)) {
        continue;
      }
      const d = dist(worldPos, c.pos) - c.radius * 0.7;
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
    return best;
  };

  const onContextMenu = (e: MouseEvent) => e.preventDefault();

  const onMouseMove = (e: MouseEvent) => {
    camCtrl.onMouseMove(e.clientX, e.clientY, window.innerWidth, window.innerHeight);
    lastMouseWorld = camCtrl.screenToWorld(e.clientX, e.clientY, renderer.domElement.getBoundingClientRect());
  };

  const onMouseDown = (e: MouseEvent) => {
    sound.unlock();
    if (hud.shopOpen) return;
    const worldPos = camCtrl.screenToWorld(e.clientX, e.clientY, renderer.domElement.getBoundingClientRect());
    lastMouseWorld = worldPos;
    const p = engine.getPlayer();

    if (e.button === 0 && attackMoveMode) {
      attackMoveMode = false;
      renderer.domElement.style.cursor = 'default';
      const hovered = pickHostileAt(worldPos);
      if (hovered) engine.issueAttackTarget(p, hovered.id, true);
      else engine.issueAttackMove(p, worldPos, true);
      return;
    }

    if (e.button === 2) {
      attackMoveMode = false;
      renderer.domElement.style.cursor = 'default';
      const hovered = pickHostileAt(worldPos);
      if (hovered) {
        engine.issueAttackTarget(p, hovered.id, true);
      } else {
        engine.issueMove(p, worldPos, true);
      }
    }
  };

  const onWheel = (e: WheelEvent) => {
    if (!hud.shopOpen) camCtrl.onWheel(e.deltaY);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    sound.unlock();
    const key = e.key.toLowerCase();
    const p = engine.getPlayer();

    if (key === 'tab') {
      e.preventDefault();
      hud.setScoreboardOpen(true);
      return;
    }
    if (key === 'p') {
      hud.toggleShop();
      return;
    }
    if (key === 'escape') {
      if (hud.shopOpen) hud.toggleShop();
      attackMoveMode = false;
      renderer.domElement.style.cursor = 'default';
      return;
    }
    if (key === ' ') {
      e.preventDefault();
      camCtrl.spaceHeld = true;
      return;
    }
    if (key === 'y') {
      camCtrl.locked = !camCtrl.locked;
      hud.setCameraLocked(camCtrl.locked);
      return;
    }

    if (hud.shopOpen) return;

    // Ctrl + Q/W/E/R quick level-up
    if (e.ctrlKey && (key === 'q' || key === 'w' || key === 'e' || key === 'r')) {
      e.preventDefault();
      engine.levelUpAbility(p, key.toUpperCase() as AbilitySlot);
      hud.update(true);
      return;
    }

    if (key === 'q' || key === 'w' || key === 'e' || key === 'r') {
      const hovered = pickHostileAt(lastMouseWorld);
      engine.castAbility(p, key.toUpperCase() as AbilitySlot, lastMouseWorld, hovered?.id);
    } else if (key === 'd') {
      const hovered = pickHostileAt(lastMouseWorld);
      engine.castSummoner(p, 0, lastMouseWorld, hovered?.id);
    } else if (key === 'f') {
      const hovered = pickHostileAt(lastMouseWorld);
      engine.castSummoner(p, 1, lastMouseWorld, hovered?.id);
    } else if (key === 'b') {
      engine.startRecall(p);
    } else if (key === 's') {
      engine.issueStop(p);
    } else if (key === '4') {
      engine.placeTrinketWard(p, lastMouseWorld);
    } else if (key === 'a') {
      attackMoveMode = true;
      renderer.domElement.style.cursor = 'crosshair';
    }
  };

  const onKeyUp = (e: KeyboardEvent) => {
    const key = e.key.toLowerCase();
    if (key === 'tab') {
      hud.setScoreboardOpen(false);
    } else if (key === ' ') {
      camCtrl.spaceHeld = false;
    }
  };

  const onResize = () => {
    renderer.setSize(window.innerWidth, window.innerHeight);
    camCtrl.onResize(window.innerWidth, window.innerHeight);
  };

  renderer.domElement.addEventListener('contextmenu', onContextMenu);
  renderer.domElement.addEventListener('mousedown', onMouseDown);
  window.addEventListener('mousemove', onMouseMove);
  window.addEventListener('wheel', onWheel, { passive: true });
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('resize', onResize);

  // 5. 60fps Game Loop
  let rafId = 0;
  let lastTime = performance.now();

  const tick = (now: number) => {
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;

    engine.step(dt);

    // Drain audio queue
    if (engine.audioQueue.length > 0) {
      sound.playBatch(engine.audioQueue.splice(0), camCtrl.target);
    }

    camCtrl.update(engine.getPlayer().pos, dt);
    rift.update(engine, config.playerTeam, dt);
    entities.update(engine, config.playerTeam, dt);
    renderer.render(rift.scene, camCtrl.camera);
    minimap.render(engine, camCtrl, config.playerTeam);
    hud.update();

    rafId = requestAnimationFrame(tick);
  };
  rafId = requestAnimationFrame(tick);

  activeCleanup = () => {
    cancelAnimationFrame(rafId);
    renderer.domElement.removeEventListener('contextmenu', onContextMenu);
    renderer.domElement.removeEventListener('mousedown', onMouseDown);
    window.removeEventListener('mousemove', onMouseMove);
    window.removeEventListener('wheel', onWheel);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('resize', onResize);
    renderer.dispose();
  };
}

showChampionSelect();
