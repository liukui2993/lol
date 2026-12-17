import { GameEngine } from '../core/gameEngine';
import { LANE_WAYPOINTS, MAP_SIZE } from '../core/mapData';
import { FOG_GRID_SIZE } from '../core/fogOfWar';
import { Team, Vec2 } from '../core/types';
import { CameraController } from '../render/cameraController';

export class Minimap {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private size = 204;
  private dragging = false;

  constructor(
    container: HTMLElement,
    private onJumpCamera: (pos: Vec2) => void,
    private onRightClickMove: (pos: Vec2) => void,
  ) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.size;
    this.canvas.height = this.size;
    this.ctx = this.canvas.getContext('2d')!;
    container.appendChild(this.canvas);

    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    this.canvas.addEventListener('mousedown', (e) => {
      e.stopPropagation();
      const pos = this.eventToWorld(e);
      if (e.button === 0) {
        this.dragging = true;
        this.onJumpCamera(pos);
      } else if (e.button === 2) {
        this.onRightClickMove(pos);
      }
    });
    window.addEventListener('mousemove', (e) => {
      if (!this.dragging) return;
      this.onJumpCamera(this.eventToWorld(e));
    });
    window.addEventListener('mouseup', () => {
      this.dragging = false;
    });
  }

  private eventToWorld(e: MouseEvent): Vec2 {
    const rect = this.canvas.getBoundingClientRect();
    const u = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const v = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    return { x: u * MAP_SIZE, z: v * MAP_SIZE };
  }

  render(engine: GameEngine, cameraCtrl: CameraController, viewerTeam: Team): void {
    const ctx = this.ctx;
    const s = this.size;
    const toPx = (v: number) => (v / MAP_SIZE) * s;

    // 1. Background terrain
    ctx.fillStyle = '#142921';
    ctx.fillRect(0, 0, s, s);

    // River
    ctx.strokeStyle = '#1b6380';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(toPx(22), toPx(22));
    ctx.lineTo(toPx(118), toPx(118));
    ctx.stroke();

    // Lanes
    ctx.strokeStyle = '#5c5748';
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const lane of Object.values(LANE_WAYPOINTS)) {
      ctx.beginPath();
      lane.forEach((p, idx) => (idx === 0 ? ctx.moveTo(toPx(p.x), toPx(p.z)) : ctx.lineTo(toPx(p.x), toPx(p.z))));
      ctx.stroke();
    }

    // Fog of War overlay on minimap
    const grid = engine.fog.getGrid(viewerTeam);
    const cellPx = s / FOG_GRID_SIZE;
    ctx.fillStyle = 'rgba(4, 10, 18, 0.56)';
    for (let gz = 0; gz < FOG_GRID_SIZE; gz += 2) {
      for (let gx = 0; gx < FOG_GRID_SIZE; gx += 2) {
        if (grid[gz * FOG_GRID_SIZE + gx] === 0) {
          ctx.fillRect(gx * cellPx, gz * cellPx, cellPx * 2.1, cellPx * 2.1);
        }
      }
    }

    // Monsters (Dragon & Baron icons)
    for (const m of engine.monsters) {
      if (!m.alive) continue;
      if (m.monsterType === 'dragon' || m.monsterType === 'baron') {
        ctx.fillStyle = m.monsterType === 'baron' ? '#c084fc' : '#fb923c';
        ctx.beginPath();
        ctx.arc(toPx(m.pos.x), toPx(m.pos.z), 4.2, 0, Math.PI * 2);
        ctx.fill();
      } else if (engine.fog.isVisibleTo(m.pos, viewerTeam)) {
        ctx.fillStyle = '#eab308';
        ctx.fillRect(toPx(m.pos.x) - 1.5, toPx(m.pos.z) - 1.5, 3, 3);
      }
    }

    // Structures
    for (const t of engine.turrets) {
      if (!t.alive) continue;
      ctx.fillStyle = t.team === 'blue' ? '#38bdf8' : '#ef4444';
      ctx.fillRect(toPx(t.pos.x) - 2.5, toPx(t.pos.z) - 2.5, 5, 5);
    }
    for (const n of engine.nexuses) {
      if (!n.alive) continue;
      ctx.fillStyle = n.team === 'blue' ? '#7dd3fc' : '#fca5a5';
      ctx.beginPath();
      ctx.arc(toPx(n.pos.x), toPx(n.pos.z), 5.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Minions
    for (const m of engine.minions) {
      if (!m.alive) continue;
      if (m.team !== viewerTeam && !engine.fog.isVisibleTo(m.pos, viewerTeam)) continue;
      ctx.fillStyle = m.team === 'blue' ? '#93c5fd' : '#fca5a5';
      ctx.fillRect(toPx(m.pos.x) - 1.2, toPx(m.pos.z) - 1.2, 2.4, 2.4);
    }

    // Wards
    for (const w of engine.wards) {
      if (w.team !== viewerTeam) continue;
      ctx.fillStyle = '#4ade80';
      ctx.beginPath();
      ctx.arc(toPx(w.pos.x), toPx(w.pos.z), 2.3, 0, Math.PI * 2);
      ctx.fill();
    }

    // Champions
    for (const c of engine.champions) {
      if (!c.alive) continue;
      if (c.team !== viewerTeam && !engine.fog.isVisibleTo(c.pos, viewerTeam)) continue;
      const px = toPx(c.pos.x);
      const py = toPx(c.pos.z);
      ctx.fillStyle = c.isPlayer ? '#fde047' : c.team === 'blue' ? '#38bdf8' : '#ef4444';
      ctx.beginPath();
      ctx.arc(px, py, c.isPlayer ? 5.2 : 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#07101d';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // Camera viewport box
    const camX = toPx(cameraCtrl.target.x);
    const camY = toPx(cameraCtrl.target.z);
    const boxW = 36;
    const boxH = 24;
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(camX - boxW / 2, camY - boxH / 2, boxW, boxH);
  }
}
