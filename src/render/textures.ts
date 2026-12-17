import * as THREE from 'three';
import { FOUNTAINS, LANE_WAYPOINTS, MAP_SIZE, NEXUS_POS } from '../core/mapData';

export interface RiftPbrTextures {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

/**
 * Generates 2048x2048 stylized hand-painted PBR texture maps (Diffuse + Bump + Roughness)
 * for Summoner's Rift with cobblestone lanes, gilded trim, volcanic Dragon pit, Void Baron pit,
 * inlaid Fountain runes, and organic forest floor shading.
 */
export function createRiftPbrTextures(): RiftPbrTextures {
  const size = 2048;
  const toPx = (v: number) => (v / MAP_SIZE) * size;

  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = size;
  diffCanvas.height = size;
  const ctx = diffCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;

  // Deterministic PRNG for rich organic terrain detail
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // 1. Base Forest Floor (Blue-side cool emerald -> Red-side warm autumn-moss)
  const bg = ctx.createLinearGradient(0, size, size, 0);
  bg.addColorStop(0, '#18362c');
  bg.addColorStop(0.45, '#1f4232');
  bg.addColorStop(0.75, '#2b3e2b');
  bg.addColorStop(1, '#333425');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  bCtx.fillStyle = '#707070';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#dcdcdc';
  rCtx.fillRect(0, 0, size, size);

  // Hand-painted mossy foliage strokes & terrain dappling
  for (let i = 0; i < 6500; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const rx = 6 + rand() * 24;
    const ry = rx * (0.4 + rand() * 0.4);
    const a = rand() * Math.PI;
    const bright = rand() > 0.48;
    ctx.fillStyle = bright
      ? `rgba(${56 + Math.floor(rand() * 28)}, ${115 + Math.floor(rand() * 34)}, ${68 + Math.floor(rand() * 24)}, 0.16)`
      : `rgba(14, 32, 22, 0.2)`;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, a, 0, Math.PI * 2);
    ctx.fill();

    if (i % 3 === 0) {
      bCtx.fillStyle = bright ? 'rgba(155,155,155,0.18)' : 'rgba(85,85,85,0.2)';
      bCtx.beginPath();
      bCtx.ellipse(x, y, rx * 0.7, ry * 0.7, a, 0, Math.PI * 2);
      bCtx.fill();
    }
  }

  // 2. Diagonal River Bed & Pebble Shorelines (underneath GLSL water plane)
  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#3c4a3c';
  ctx.lineWidth = toPx(18.5);
  ctx.beginPath();
  ctx.moveTo(toPx(18), toPx(18));
  ctx.lineTo(toPx(122), toPx(122));
  ctx.stroke();

  ctx.strokeStyle = '#0e3345';
  ctx.lineWidth = toPx(13.5);
  ctx.beginPath();
  ctx.moveTo(toPx(20), toPx(20));
  ctx.lineTo(toPx(120), toPx(120));
  ctx.stroke();
  ctx.restore();

  // Lower roughness along river bed
  rCtx.save();
  rCtx.lineCap = 'round';
  rCtx.strokeStyle = '#383838';
  rCtx.lineWidth = toPx(14);
  rCtx.beginPath();
  rCtx.moveTo(toPx(20), toPx(20));
  rCtx.lineTo(toPx(120), toPx(120));
  rCtx.stroke();
  rCtx.restore();

  // 3. Detailed Baron Void Pit & Dragon Volcanic Pit
  drawEpicPit(ctx, bCtx, toPx(47), toPx(46), toPx(9.4), '#221138', '#a855f7', '#d8b4fe', rand);
  drawEpicPit(ctx, bCtx, toPx(93), toPx(94), toPx(9.4), '#3b1810', '#f97316', '#fde047', rand);

  // 4. Cobblestone Lanes with Carved Stone Curbs & Mossy Cracks
  const drawDetailedLane = (pts: { x: number; z: number }[]) => {
    const strokePath = (c: CanvasRenderingContext2D, color: string, width: number) => {
      c.save();
      c.lineJoin = 'round';
      c.lineCap = 'round';
      c.strokeStyle = color;
      c.lineWidth = width;
      c.beginPath();
      pts.forEach((p, idx) => (idx === 0 ? c.moveTo(toPx(p.x), toPx(p.z)) : c.lineTo(toPx(p.x), toPx(p.z))));
      c.stroke();
      c.restore();
    };

    // Dirt verge
    strokePath(ctx, '#383b2e', toPx(13.6));
    // Stone curb border
    strokePath(ctx, '#4b473a', toPx(11.4));
    // Warm worn flagstone road
    strokePath(ctx, '#736c58', toPx(9.6));
    // Center bright limestone sheen
    strokePath(ctx, 'rgba(186, 178, 152, 0.32)', toPx(5.2));

    // Bump + Roughness for lanes (smoother carved stone!)
    strokePath(bCtx, '#b0b0b0', toPx(10.0));
    strokePath(rCtx, '#9a9a9a', toPx(9.8));

    // Individual carved stone paver lines along each segment
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const segLen = Math.hypot(b.x - a.x, b.z - a.z);
      const steps = Math.max(4, Math.floor(segLen / 1.4));
      const dx = (b.x - a.x) / segLen;
      const dz = (b.z - a.z) / segLen;
      const px = -dz;
      const pz = dx;

      for (let s = 0; s < steps; s++) {
        const t = s / steps;
        const cx = a.x + (b.x - a.x) * t;
        const cz = a.z + (b.z - a.z) * t;
        const x1 = toPx(cx - px * 4.5);
        const y1 = toPx(cz - pz * 4.5);
        const x2 = toPx(cx + px * 4.5);
        const y2 = toPx(cz + pz * 4.5);

        ctx.strokeStyle = 'rgba(38, 34, 26, 0.25)';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();

        bCtx.strokeStyle = 'rgba(40, 40, 40, 0.45)';
        bCtx.lineWidth = 3;
        bCtx.beginPath();
        bCtx.moveTo(x1, y1);
        bCtx.lineTo(x2, y2);
        bCtx.stroke();
      }
    }
  };

  drawDetailedLane(LANE_WAYPOINTS.top);
  drawDetailedLane(LANE_WAYPOINTS.mid);
  drawDetailedLane(LANE_WAYPOINTS.bot);

  // 5. Blue & Red Grand Marble/Obsidian Base Plazas with Arcane Trim
  drawBasePlaza(ctx, bCtx, rCtx, toPx(NEXUS_POS.blue.x), toPx(NEXUS_POS.blue.z), toPx(27.5), '#243c54', '#38bdf8', '#c89b3c');
  drawBasePlaza(ctx, bCtx, rCtx, toPx(NEXUS_POS.red.x), toPx(NEXUS_POS.red.z), toPx(27.5), '#4a2328', '#ef4444', '#c89b3c');

  // 6. Ornate Fountain Rune Sigils
  drawFountainSigil(ctx, toPx(FOUNTAINS.blue.pos.x), toPx(FOUNTAINS.blue.pos.z), toPx(FOUNTAINS.blue.radius), '#38bdf8');
  drawFountainSigil(ctx, toPx(FOUNTAINS.red.pos.x), toPx(FOUNTAINS.red.pos.z), toPx(FOUNTAINS.red.radius), '#ef4444');

  // 7. Mid-Lane Ancient Sun Dial Emblem
  ctx.save();
  const mx = toPx(70);
  const my = toPx(70);
  ctx.strokeStyle = 'rgba(200, 155, 60, 0.45)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(mx, my, toPx(5.2), 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.28)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(mx, my, toPx(3.6), 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  const map = new THREE.CanvasTexture(diffCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 16;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.anisotropy = 8;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.anisotropy = 8;

  return { map, bumpMap, roughnessMap };
}

function drawEpicPit(
  ctx: CanvasRenderingContext2D,
  bCtx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  fill: string,
  ring: string,
  crack: string,
  rand: () => number,
): void {
  ctx.save();
  const g = ctx.createRadialGradient(x, y, r * 0.1, x, y, r);
  g.addColorStop(0, fill);
  g.addColorStop(0.78, '#1f2326');
  g.addColorStop(1, 'rgba(28, 36, 30, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();

  // Glowing ground fissures
  ctx.strokeStyle = crack;
  ctx.globalAlpha = 0.45;
  ctx.lineWidth = 3;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + rand() * 0.3;
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(a) * r * 0.18, y + Math.sin(a) * r * 0.18);
    ctx.lineTo(x + Math.cos(a + 0.15) * r * 0.55, y + Math.sin(a + 0.15) * r * 0.55);
    ctx.lineTo(x + Math.cos(a - 0.1) * r * 0.8, y + Math.sin(a - 0.1) * r * 0.8);
    ctx.stroke();
  }

  ctx.strokeStyle = ring;
  ctx.globalAlpha = 0.65;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(x, y, r * 0.72, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  bCtx.fillStyle = '#404040';
  bCtx.beginPath();
  bCtx.arc(x, y, r * 0.75, 0, Math.PI * 2);
  bCtx.fill();
}

function drawBasePlaza(
  ctx: CanvasRenderingContext2D,
  bCtx: CanvasRenderingContext2D,
  rCtx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  fill: string,
  accent: string,
  gold: string,
): void {
  ctx.save();
  const g = ctx.createRadialGradient(x, y, r * 0.15, x, y, r);
  g.addColorStop(0, fill);
  g.addColorStop(0.82, '#3d4550');
  g.addColorStop(1, 'rgba(40,48,54,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();

  // Concentric marble rings + radial inlays
  ctx.strokeStyle = gold;
  ctx.globalAlpha = 0.42;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(x, y, r * 0.72, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = accent;
  ctx.globalAlpha = 0.35;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(x, y, r * 0.45, 0, Math.PI * 2);
  ctx.stroke();

  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ctx.strokeStyle = 'rgba(200, 155, 60, 0.25)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(a) * r * 0.25, y + Math.sin(a) * r * 0.25);
    ctx.lineTo(x + Math.cos(a) * r * 0.72, y + Math.sin(a) * r * 0.72);
    ctx.stroke();
  }
  ctx.restore();

  bCtx.fillStyle = '#c2c2c2';
  bCtx.beginPath();
  bCtx.arc(x, y, r * 0.75, 0, Math.PI * 2);
  bCtx.fill();

  rCtx.fillStyle = '#707070';
  rCtx.beginPath();
  rCtx.arc(x, y, r * 0.75, 0, Math.PI * 2);
  rCtx.fill();
}

function drawFountainSigil(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  color: string,
): void {
  ctx.save();
  ctx.fillStyle = 'rgba(10, 18, 34, 0.72)';
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = color;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(x, y, r * 0.88, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = '#c89b3c';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(x, y, r * 0.64, 0, Math.PI * 2);
  ctx.stroke();

  // 6-point hextech rune star inside fountain
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.65;
  ctx.lineWidth = 3;
  for (let pass = 0; pass < 2; pass++) {
    ctx.beginPath();
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + pass * (Math.PI / 3);
      const px = x + Math.cos(a) * r * 0.62;
      const py = y + Math.sin(a) * r * 0.62;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
  }
  ctx.restore();
}
