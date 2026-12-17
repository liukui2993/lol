import * as THREE from 'three';
import { FOUNTAINS, LANE_WAYPOINTS, MAP_SIZE, NEXUS_POS } from '../core/mapData';

/**
 * Generates a rich, stylized hand-painted Summoner's Rift ground texture on an offscreen canvas.
 */
export function createRiftGroundTexture(): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const toPx = (v: number) => (v / MAP_SIZE) * size;

  // 1. Rich forest floor base gradient (blue-green southwest to warm-olive northeast)
  const bg = ctx.createLinearGradient(0, size, size, 0);
  bg.addColorStop(0, '#1e3a2f');
  bg.addColorStop(0.5, '#254231');
  bg.addColorStop(1, '#31362a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  // Subtle dappled hand-painted grass brushstrokes
  for (let i = 0; i < 2400; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 4 + Math.random() * 14;
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(62, 112, 74, 0.16)' : 'rgba(22, 42, 30, 0.18)';
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * 0.55, Math.random() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  // 2. Diagonal River (top-left to bottom-right)
  ctx.save();
  ctx.lineCap = 'round';
  // Riverbank dirt
  ctx.strokeStyle = '#3b4a3e';
  ctx.lineWidth = toPx(16.5);
  ctx.beginPath();
  ctx.moveTo(toPx(20), toPx(20));
  ctx.lineTo(toPx(120), toPx(120));
  ctx.stroke();

  // Deep water
  const riverGrad = ctx.createLinearGradient(toPx(20), toPx(20), toPx(120), toPx(120));
  riverGrad.addColorStop(0, '#1a4f66');
  riverGrad.addColorStop(0.5, '#1e6b85');
  riverGrad.addColorStop(1, '#1a556e');
  ctx.strokeStyle = riverGrad;
  ctx.lineWidth = toPx(12.2);
  ctx.beginPath();
  ctx.moveTo(toPx(22), toPx(22));
  ctx.lineTo(toPx(118), toPx(118));
  ctx.stroke();

  // Water shimmer highlights
  ctx.strokeStyle = 'rgba(125, 211, 252, 0.22)';
  ctx.lineWidth = toPx(3.5);
  ctx.setLineDash([18, 22]);
  ctx.beginPath();
  ctx.moveTo(toPx(26), toPx(26));
  ctx.lineTo(toPx(114), toPx(114));
  ctx.stroke();
  ctx.restore();

  // 3. Baron & Dragon Pits
  drawPit(ctx, toPx(47), toPx(46), toPx(8.5), '#31234a', '#a855f7');
  drawPit(ctx, toPx(93), toPx(94), toPx(8.5), '#47251d', '#f97316');

  // 4. Three Lanes (Stone/dirt roads with subtle edge trim)
  const drawLaneRoad = (pts: { x: number; z: number }[]) => {
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // Outer shoulder
    ctx.strokeStyle = '#474337';
    ctx.lineWidth = toPx(12.2);
    ctx.beginPath();
    pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(toPx(p.x), toPx(p.z)) : ctx.lineTo(toPx(p.x), toPx(p.z))));
    ctx.stroke();

    // Main stone path
    ctx.strokeStyle = '#6b6553';
    ctx.lineWidth = toPx(9.4);
    ctx.beginPath();
    pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(toPx(p.x), toPx(p.z)) : ctx.lineTo(toPx(p.x), toPx(p.z))));
    ctx.stroke();

    // Inner bright worn stone center
    ctx.strokeStyle = 'rgba(168, 162, 138, 0.32)';
    ctx.lineWidth = toPx(4.5);
    ctx.beginPath();
    pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(toPx(p.x), toPx(p.z)) : ctx.lineTo(toPx(p.x), toPx(p.z))));
    ctx.stroke();
    ctx.restore();
  };

  drawLaneRoad(LANE_WAYPOINTS.top);
  drawLaneRoad(LANE_WAYPOINTS.mid);
  drawLaneRoad(LANE_WAYPOINTS.bot);

  // 5. Blue & Red Base Plazas
  drawBasePlaza(ctx, toPx(NEXUS_POS.blue.x), toPx(NEXUS_POS.blue.z), toPx(26), '#293e52', '#38bdf8');
  drawBasePlaza(ctx, toPx(NEXUS_POS.red.x), toPx(NEXUS_POS.red.z), toPx(26), '#4a292d', '#f87171');

  // 6. Fountain Rune Circles
  drawFountainCircle(ctx, toPx(FOUNTAINS.blue.pos.x), toPx(FOUNTAINS.blue.pos.z), toPx(FOUNTAINS.blue.radius), '#38bdf8');
  drawFountainCircle(ctx, toPx(FOUNTAINS.red.pos.x), toPx(FOUNTAINS.red.pos.z), toPx(FOUNTAINS.red.radius), '#ef4444');

  // Mid lane center emblem
  ctx.save();
  ctx.strokeStyle = 'rgba(250, 204, 21, 0.25)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(toPx(70), toPx(70), toPx(5.5), 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function drawPit(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  fill: string,
  ring: string,
): void {
  ctx.save();
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = ring;
  ctx.globalAlpha = 0.5;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(x, y, r * 0.72, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function drawBasePlaza(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  fill: string,
  accent: string,
): void {
  ctx.save();
  const g = ctx.createRadialGradient(x, y, r * 0.15, x, y, r);
  g.addColorStop(0, fill);
  g.addColorStop(0.85, '#3b424c');
  g.addColorStop(1, 'rgba(40,48,54,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = accent;
  ctx.globalAlpha = 0.35;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(x, y, r * 0.65, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function drawFountainCircle(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  color: string,
): void {
  ctx.save();
  ctx.fillStyle = 'rgba(15, 23, 42, 0.55)';
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(x, y, r * 0.86, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}
