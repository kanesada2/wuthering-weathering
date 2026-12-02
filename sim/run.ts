import { makeConfig, type Config, type World } from '../core';
import { advance, createGame, NPC_TYPES, npcState, type NpcType } from '../npc';

export type TrialResult = {
  trial: number;
  seed: number;
  types: NpcType[];
  winner: number | null;
  winnerType: NpcType | null;
  winnerComposition: string | null;
  ticks: number;
  stalemate: boolean;
  interfereSpend: number[];
  interfereIncome: number[];
  totalSpend: number[];
  resetsByInterference: number;
  ticksLostByInterference: number;
  resetsTotal: number;
};

/** 各プレイヤーの進化種がいるセル（プレイヤー→セル番号の集合） */
function evoCells(world: World): Set<number>[] {
  const size = world.cfg.GRID_SIZE;
  const out = world.players.map(() => new Set<number>());
  for (const row of world.cells)
    for (const c of row)
      for (const sid of c.pop.keys()) {
        const s = world.species.get(sid)!;
        if (s.evolution) out[s.ownerId].add(c.y * size + c.x);
      }
  return out;
}

/** セル k の周囲 EMIT_RADIUS に、playerId 以外の妨害種がいるか */
function interferenceNear(world: World, playerId: number, cells: Set<number>): boolean {
  const size = world.cfg.GRID_SIZE;
  const R = world.cfg.EMIT_RADIUS;
  for (const k of cells) {
    const x = k % size;
    const y = Math.floor(k / size);
    for (let dy = -R; dy <= R; dy++)
      for (let dx = -R; dx <= R; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
        for (const sid of world.cells[ny][nx].pop.keys()) {
          const s = world.species.get(sid)!;
          if (s.ownerId !== playerId && s.role === 'interfere') return true;
        }
      }
  }
  return false;
}

export function runTrial(trial: number, seed: number, cfg: Config, types?: (NpcType | null)[]): TrialResult {
  const world = createGame({ seed, cfg, human: false, types: types ?? undefined });
  let prevEvo = evoCells(world);
  let resetsByInterference = 0;
  let ticksLost = 0;
  let resetsTotal = 0;
  while (world.winner === null && world.tick < cfg.SIM_MAX_TICKS) {
    advance(world);
    const ev = world.lastEvents;
    for (const r of ev.holdResets) {
      resetsTotal++;
      if (interferenceNear(world, r.playerId, prevEvo[r.playerId])) {
        resetsByInterference++;
        ticksLost += r.lost;
      }
    }
    if (world.players.some((p) => p.holdTicks > 0) || ev.holdResets.length) prevEvo = evoCells(world);
  }
  const ptypes = world.players.map((p) => npcState(p).type);
  const interfereIncome = world.players.map(() => 0);
  for (const [sid, n] of world.birthsBySpecies) {
    const s = world.species.get(sid)!;
    if (s.role === 'interfere') interfereIncome[s.ownerId] += n * cfg.POINTS_PER_BIRTH;
  }
  let composition: string | null = null;
  if (world.winner !== null) {
    const byRole: Record<string, number> = {};
    for (const row of world.cells)
      for (const c of row)
        for (const [sid, n] of c.pop) {
          const s = world.species.get(sid)!;
          if (s.ownerId === world.winner && s.evolution) byRole[s.role ?? '?'] = (byRole[s.role ?? '?'] ?? 0) + n;
        }
    composition = Object.entries(byRole).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  }
  return {
    trial,
    seed,
    types: ptypes,
    winner: world.winner,
    winnerType: world.winner !== null ? ptypes[world.winner] : null,
    winnerComposition: composition,
    ticks: world.tick,
    stalemate: world.winner === null,
    interfereSpend: world.players.map((p) => npcState(p).spend.interfere ?? 0),
    interfereIncome,
    totalSpend: world.players.map((p) => Object.values(npcState(p).spend).reduce((a, b) => a + b, 0)),
    resetsByInterference,
    ticksLostByInterference: ticksLost,
    resetsTotal,
  };
}

export function summarize(results: TrialResult[]) {
  const byType: Record<string, { games: number; wins: number; winRate: number }> = {};
  for (const t of NPC_TYPES) byType[t] = { games: 0, wins: 0, winRate: 0 };
  for (const r of results) {
    r.types.forEach((t) => byType[t].games++);
    if (r.winnerType) byType[r.winnerType].wins++;
  }
  for (const v of Object.values(byType)) v.winRate = v.games ? v.wins / v.games : 0;

  const finished = results.filter((r) => !r.stalemate).map((r) => r.ticks).sort((a, b) => a - b);
  const q = (p: number) => (finished.length ? finished[Math.min(finished.length - 1, Math.floor(p * finished.length))] : null);
  const buckets: Record<string, number> = {};
  const bw = 500;
  for (const t of finished) {
    const b = `${Math.floor(t / bw) * bw}-${Math.floor(t / bw) * bw + bw - 1}`;
    buckets[b] = (buckets[b] ?? 0) + 1;
  }
  const comp: Record<string, number> = {};
  for (const r of results) if (r.winnerComposition) comp[r.winnerComposition] = (comp[r.winnerComposition] ?? 0) + 1;
  const sum = (f: (r: TrialResult) => number) => results.reduce((a, r) => a + f(r), 0);
  const decided = results.length - results.filter((r) => r.stalemate).length;

  return {
    trials: results.length,
    stalemateRate: results.filter((r) => r.stalemate).length / Math.max(1, results.length),
    winRateByType: byType,
    gameLength: { min: finished[0] ?? null, p25: q(0.25), median: q(0.5), p75: q(0.75), max: finished.at(-1) ?? null, histogram: buckets },
    interference: {
      spend: sum((r) => r.interfereSpend.reduce((a, b) => a + b, 0)),
      income: sum((r) => r.interfereIncome.reduce((a, b) => a + b, 0)),
      shareOfTotalSpend: sum((r) => r.interfereSpend.reduce((a, b) => a + b, 0)) / Math.max(1, sum((r) => r.totalSpend.reduce((a, b) => a + b, 0))),
      holdResets: sum((r) => r.resetsByInterference),
      holdResetsTotal: sum((r) => r.resetsTotal),
      ticksLost: sum((r) => r.ticksLostByInterference),
    },
    winsByVictoryComposition: Object.fromEntries(
      Object.entries(comp).map(([k, v]) => [k, { wins: v, shareOfDecided: v / Math.max(1, decided) }]),
    ),
  };
}

export { makeConfig };
