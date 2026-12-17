import { Team, Vec2 } from './types';
import { getBrushAt, MAP_SIZE } from './mapData';
import { clamp, distSq } from './math';

export const FOG_GRID_SIZE = 70; // 2 world units per cell

export interface VisionSource {
  pos: Vec2;
  range: number;
  team: Team;
  brushId: string | null;
}

export class FogOfWar {
  readonly size = FOG_GRID_SIZE;
  private grids: Record<Team, Uint8Array>;
  private sources: Record<Team, VisionSource[]>;

  constructor() {
    this.grids = {
      blue: new Uint8Array(this.size * this.size),
      red: new Uint8Array(this.size * this.size),
    };
    this.sources = { blue: [], red: [] };
  }

  update(allSources: VisionSource[]): void {
    this.grids.blue.fill(0);
    this.grids.red.fill(0);
    this.sources.blue = [];
    this.sources.red = [];

    const cellScale = MAP_SIZE / this.size;

    for (const src of allSources) {
      this.sources[src.team].push(src);
      const grid = this.grids[src.team];
      const cx = src.pos.x / cellScale;
      const cz = src.pos.z / cellScale;
      const rCells = Math.ceil(src.range / cellScale);
      const rSq = (src.range / cellScale) * (src.range / cellScale);

      const minX = Math.max(0, Math.floor(cx - rCells));
      const maxX = Math.min(this.size - 1, Math.ceil(cx + rCells));
      const minZ = Math.max(0, Math.floor(cz - rCells));
      const maxZ = Math.min(this.size - 1, Math.ceil(cz + rCells));

      for (let gz = minZ; gz <= maxZ; gz++) {
        const dz = gz + 0.5 - cz;
        for (let gx = minX; gx <= maxX; gx++) {
          const dx = gx + 0.5 - cx;
          if (dx * dx + dz * dz <= rSq) {
            grid[gz * this.size + gx] = 1;
          }
        }
      }
    }
  }

  getGrid(team: Team): Uint8Array {
    return this.grids[team];
  }

  /** Whether a world point is visible to `observerTeam` (respecting bush stealth) */
  isVisibleTo(pos: Vec2, observerTeam: Team): boolean {
    const brush = getBrushAt(pos);
    if (brush) {
      // To see inside a brush, observer must have a vision source inside the same brush
      for (const s of this.sources[observerTeam]) {
        if (s.brushId === brush.id && distSq(s.pos, pos) <= s.range * s.range) {
          return true;
        }
      }
      return false;
    }

    const cellScale = MAP_SIZE / this.size;
    const gx = clamp(Math.floor(pos.x / cellScale), 0, this.size - 1);
    const gz = clamp(Math.floor(pos.z / cellScale), 0, this.size - 1);
    return this.grids[observerTeam][gz * this.size + gx] === 1;
  }
}
