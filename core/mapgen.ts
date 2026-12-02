import type { Config } from './config';
import { Rng } from './rng';
import { isCommons } from './species';
import type { Cell } from './types';

/** value noise（格子点に乱数を置き、smoothstepで補間）＋細かいオクターブ1つ */
function valueNoise(size: number, scale: number, rng: Rng): number[] {
  const octave = (freq: number) => {
    const n = Math.ceil(size * freq) + 3;
    const lattice: number[] = [];
    for (let i = 0; i < n * n; i++) lattice.push(rng.next());
    const ox = rng.next();
    const oy = rng.next();
    const out: number[] = [];
    const sm = (t: number) => t * t * (3 - 2 * t);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const fx = x * freq + ox;
        const fy = y * freq + oy;
        const ix = Math.floor(fx);
        const iy = Math.floor(fy);
        const tx = sm(fx - ix);
        const ty = sm(fy - iy);
        const v = (i: number, j: number) => lattice[(j % n) * n + (i % n)];
        const a = v(ix, iy) * (1 - tx) + v(ix + 1, iy) * tx;
        const b = v(ix, iy + 1) * (1 - tx) + v(ix + 1, iy + 1) * tx;
        out.push(a * (1 - ty) + b * ty);
      }
    }
    return out;
  };
  const o1 = octave(scale);
  const o2 = octave(scale * 2);
  return o1.map((v, i) => v + 0.35 * o2[i]);
}

/** 順位（0〜1の分位）を返す */
function ranks(values: number[]): number[] {
  const idx = values.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const q = new Array<number>(values.length);
  idx.forEach(([, i], r) => (q[i] = (r + 0.5) / values.length));
  return q;
}

/** 分位 q を値に割り当てる。基本の範囲に入る割合が p になる区分線形の写像 */
function quantileToValue(q: number, p: number, lo: number, hi: number, W: number): number {
  const below = lo;
  const above = W - hi;
  const a = ((1 - p) * below) / Math.max(below + above, 1e-9);
  const b = a + p;
  if (q < a) return (q / a) * lo;
  if (q <= b) return lo + ((q - a) / p) * (hi - lo);
  return hi + ((q - b) / (1 - b)) * above;
}

export type GeneratedMap = { temp: number[]; humidity: number[]; commonsRatio: number };

export function generateMap(cfg: Config, seed: number): GeneratedMap {
  const size = cfg.GRID_SIZE;
  const N = size * size;
  const seedRng = new Rng(seed);
  let best: GeneratedMap | null = null;
  for (let attempt = 0; attempt < 60; attempt++) {
    const tq = ranks(valueNoise(size, cfg.NOISE_SCALE, seedRng.fork()));
    const hq = ranks(valueNoise(size, cfg.NOISE_SCALE, seedRng.fork()));
    for (let pi = 20; pi <= 98; pi++) {
      const p = pi / 100;
      const temp = tq.map((q) => quantileToValue(q, p, cfg.BASE_T_MIN, cfg.BASE_T_MAX, cfg.WORLD_MAX));
      const humidity = hq.map((q) => quantileToValue(q, p, cfg.BASE_H_MIN, cfg.BASE_H_MAX, cfg.WORLD_MAX));
      let c = 0;
      for (let i = 0; i < N; i++) if (isCommons(temp[i], humidity[i], cfg)) c++;
      const ratio = c / N;
      if (!best || Math.abs(ratio - cfg.COMMONS_RATIO) < Math.abs(best.commonsRatio - cfg.COMMONS_RATIO)) {
        best = { temp, humidity, commonsRatio: ratio };
      }
      if (Math.abs(ratio - cfg.COMMONS_RATIO) <= cfg.COMMONS_TOLERANCE) {
        return { temp, humidity, commonsRatio: ratio };
      }
    }
  }
  return best!;
}

export function buildCells(cfg: Config, seed: number): Cell[][] {
  const m = generateMap(cfg, seed);
  const size = cfg.GRID_SIZE;
  const cells: Cell[][] = [];
  for (let y = 0; y < size; y++) {
    const row: Cell[] = [];
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const t = Math.round(m.temp[i] * 10) / 10;
      const h = Math.round(m.humidity[i] * 10) / 10;
      row.push({ x, y, temp: t, humidity: h, baseTemp: t, baseHumidity: h, pop: new Map(), deathFrac: new Map(), birthFrac: 0 });
    }
    cells.push(row);
  }
  return cells;
}
