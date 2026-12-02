import { makeConfig, type Config } from './config';
import { buildCells } from './mapgen';
import { Rng } from './rng';
import type { Player, World } from './types';

export function emptyEvents(nPlayers: number) {
  return { births: new Array(nPlayers).fill(0), holdResets: [], dropsApplied: [], refunds: [] };
}

export function createWorld(opts: { cfg?: Config; seed: number; humans: boolean[] }): World {
  const cfg = opts.cfg ?? makeConfig();
  const rng = new Rng(opts.seed);
  const mapSeed = Math.floor(rng.next() * 4294967296);
  const cells = buildCells(cfg, mapSeed);
  const players: Player[] = opts.humans.map((isHuman, id) => ({
    id,
    isHuman,
    points: cfg.INITIAL_POINTS,
    dropper: { speciesId: null, count: 0 },
    speciesHistory: [],
    holdTicks: 0,
  }));
  return {
    cfg,
    seed: opts.seed,
    tick: 0,
    cells,
    species: new Map(),
    players,
    rng,
    dropQueue: [],
    presentTicks: new Map(),
    birthsBySpecies: new Map(),
    reached: cells.map((r) => r.map(() => false)),
    winner: null,
    nextSpeciesSeq: 1,
    lastEvents: emptyEvents(players.length),
  };
}

export function forEachCell(world: World, fn: (c: World['cells'][number][number]) => void) {
  for (const row of world.cells) for (const c of row) fn(c);
}

export function cellTotal(c: { pop: Map<string, number> }): number {
  let s = 0;
  for (const v of c.pop.values()) s += v;
  return s;
}

/** プレイヤーごとの進化種の総数 */
export function evolutionCounts(world: World): number[] {
  const out = new Array(world.players.length).fill(0);
  forEachCell(world, (c) => {
    for (const [sid, n] of c.pop) {
      const s = world.species.get(sid)!;
      if (s.evolution) out[s.ownerId] += n;
    }
  });
  return out;
}

/** プレイヤーごとの全個体数 */
export function populationByPlayer(world: World): number[] {
  const out = new Array(world.players.length).fill(0);
  forEachCell(world, (c) => {
    for (const [sid, n] of c.pop) out[world.species.get(sid)!.ownerId] += n;
  });
  return out;
}
