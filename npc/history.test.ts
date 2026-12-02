import { describe, expect, it } from 'vitest';
import { createHistory, evolutionCounts, habitableCounts, recordHistory, snapshotAt } from '../core';
import { advance, createGame } from './game';

describe('history', () => {
  it('NPC4体の試合を最後まで記録できる', () => {
    const world = createGame({ seed: 1, human: false });
    const h = createHistory(world);
    while (world.winner === null && world.tick < 20000) {
      advance(world);
      recordHistory(world, h);
    }
    expect(world.winner).not.toBeNull();
    // 決着したティックは必ず記録される
    expect(h.ticks[h.ticks.length - 1]).toBe(world.tick);
    expect(h.snapshots[h.snapshots.length - 1].tick).toBe(world.tick);
    expect(h.evo[h.evo.length - 1]).toEqual(evolutionCounts(world));
    expect(h.habitable[h.habitable.length - 1]).toEqual(habitableCounts(world));
    // 勝者は最後に目標を上回っている
    expect(h.evo[h.evo.length - 1][world.winner!]).toBeGreaterThanOrEqual(world.cfg.WIN_THRESHOLD);
    expect(h.drops.length).toBeGreaterThan(0);
    // 記録点は単調増加
    for (let i = 1; i < h.ticks.length; i++) expect(h.ticks[i]).toBeGreaterThan(h.ticks[i - 1]);
    // マップの記録の取り出し
    expect(snapshotAt(h, 0).tick).toBe(0);
    expect(snapshotAt(h, 15).tick).toBe(10);
    expect(snapshotAt(h, world.tick).tick).toBe(world.tick);
    const snap = snapshotAt(h, world.tick);
    const nP = world.players.length;
    let total = 0;
    for (let k = 0; k < snap.temp.length; k++) total += snap.evo[k * nP + world.winner!];
    expect(snap.temp[0]).toBeCloseTo(world.cells[0][0].temp, 3);
    expect(total).toBe(evolutionCounts(world)[world.winner!]);
  }, 30000); // 1試合を最後まで回すので既定の5秒では足りないことがある
});
