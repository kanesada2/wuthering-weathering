import { fits } from './species';
import type { PlayerId, Species, SpeciesId, World } from './types';
import { evolutionCounts } from './world';

/**
 * 振り返り用のマップの状態。長い試合でも軽く済むよう、セルの値を平たい型付き配列で持つ。
 * セルの番号は y * GRID_SIZE + x、持ち主ごとの値は [セル番号 * プレイヤー数 + プレイヤー]。
 */
export type Snapshot = {
  tick: number;
  temp: Float32Array;
  humidity: Float32Array;
  /** 持ち主ごとの全個体数 */
  pop: Uint16Array;
  /** 持ち主ごとの進化種の個体数 */
  evo: Uint16Array;
};

export type HistoryDrop = { tick: number; playerId: PlayerId; speciesId: SpeciesId; x: number; y: number; count: number };

/** 終了画面の振り返りに使う記録。World とは別に持ち、記録しない用途（高速シミュレータ）の負担を増やさない */
export type History = {
  /** 推移グラフの記録間隔（ティック） */
  seriesEvery: number;
  /** マップの記録間隔（ティック） */
  snapshotEvery: number;
  ticks: number[];
  /** [記録点][プレイヤー] 進化種の総数 */
  evo: number[][];
  /** [記録点][プレイヤー] 自分の進化種のどれかが適合するセルの数 */
  habitable: number[][];
  resets: { tick: number; playerId: PlayerId; lost: number }[];
  drops: HistoryDrop[];
  snapshots: Snapshot[];
};

export function createHistory(world: World, opts?: { seriesEvery?: number; snapshotEvery?: number }): History {
  const h: History = {
    seriesEvery: opts?.seriesEvery ?? 5,
    snapshotEvery: opts?.snapshotEvery ?? 10,
    ticks: [],
    evo: [],
    habitable: [],
    resets: [],
    drops: [],
    snapshots: [],
  };
  sampleSeries(world, h);
  h.snapshots.push(takeSnapshot(world));
  return h;
}

/** プレイヤーごとの、自分の進化種（一度でもマップに出たもの）のどれかが適合するセルの数 */
export function habitableCounts(world: World): number[] {
  const byPlayer: Species[][] = world.players.map(() => []);
  for (const s of world.species.values()) if (s.evolution && world.presentTicks.has(s.id)) byPlayer[s.ownerId].push(s);
  const out = world.players.map(() => 0);
  for (const row of world.cells)
    for (const c of row)
      byPlayer.forEach((list, pid) => {
        if (list.some((s) => fits(s, c, world.cfg))) out[pid]++;
      });
  return out;
}

export function takeSnapshot(world: World): Snapshot {
  const n = world.players.length;
  const N = world.cfg.GRID_SIZE * world.cfg.GRID_SIZE;
  const snap: Snapshot = {
    tick: world.tick,
    temp: new Float32Array(N),
    humidity: new Float32Array(N),
    pop: new Uint16Array(N * n),
    evo: new Uint16Array(N * n),
  };
  let k = 0;
  for (const row of world.cells)
    for (const c of row) {
      snap.temp[k] = c.temp;
      snap.humidity[k] = c.humidity;
      for (const [sid, m] of c.pop) {
        const s = world.species.get(sid)!;
        snap.pop[k * n + s.ownerId] += m;
        if (s.evolution) snap.evo[k * n + s.ownerId] += m;
      }
      k++;
    }
  return snap;
}

function sampleSeries(world: World, h: History) {
  h.ticks.push(world.tick);
  h.evo.push(evolutionCounts(world));
  h.habitable.push(habitableCounts(world));
}

/** 1ティック進めた直後に呼ぶ。決着したティックは間隔に関係なく必ず記録する */
export function recordHistory(world: World, h: History) {
  const ev = world.lastEvents;
  for (const r of ev.holdResets) h.resets.push({ tick: world.tick, ...r });
  for (const d of ev.dropsApplied)
    h.drops.push({ tick: world.tick, playerId: d.playerId, speciesId: d.speciesId, x: d.x, y: d.y, count: d.count });
  const end = world.winner !== null;
  if (end || world.tick % h.seriesEvery === 0) sampleSeries(world, h);
  if (end || world.tick % h.snapshotEvery === 0) h.snapshots.push(takeSnapshot(world));
}

/** tick 以前で最も新しいマップの記録 */
export function snapshotAt(h: History, tick: number): Snapshot {
  let lo = 0;
  let hi = h.snapshots.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (h.snapshots[mid].tick <= tick) lo = mid;
    else hi = mid - 1;
  }
  return h.snapshots[lo];
}
