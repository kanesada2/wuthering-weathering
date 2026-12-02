import { describe, expect, it } from 'vitest';
import { createSpecies, makeConfig, populationByPlayer, tick, zeroAbilities } from '../core';
import { advance, createGame, makeTemplate, observeSpecies } from './index';

describe('npc', () => {
  it('同じシードのNPC対戦は同じ結果になる', () => {
    const run = () => {
      const w = createGame({ seed: 7, human: false });
      for (let i = 0; i < 600; i++) advance(w);
      return JSON.stringify([w.tick, w.winner, populationByPlayer(w), w.players.map((p) => [p.points, p.holdTicks])]);
    };
    expect(run()).toBe(run());
  });

  it('NPCは行動し、個体を増やす', () => {
    const w = createGame({ seed: 3, human: false });
    for (let i = 0; i < 300; i++) advance(w);
    expect(populationByPlayer(w).reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
  });

  it('観察の雑音：固定系列で、長く居座るほど真の値に近づく', () => {
    const w = createGame({ seed: 1, human: false });
    const s = createSpecies(w, 0, 'x', { ...zeroAbilities(), tolHot: 5 }, true);
    if (!s.ok) throw new Error();
    const a = observeSpecies(w, 123, s.value);
    expect(observeSpecies(w, 123, s.value)).toEqual(a);
    w.presentTicks.set(s.value.id, 5000);
    const b = observeSpecies(w, 123, s.value);
    expect(b.abilities).toEqual(s.value.abilities);
    expect(b.evolution).toBe(true);
  });

  it('開拓種（耐性 ≧ 環境変化）はしきい値で釣り合い、全滅しない（サーモスタット）', () => {
    const w = createGame({ seed: 1, human: false, cfg: makeConfig({ NPC_INTERVAL_MIN: 99999, NPC_INTERVAL_MAX: 99999 }) });
    for (const row of w.cells) for (const c of row) (c.temp = c.baseTemp = 50), (c.humidity = c.baseHumidity = 50);
    const t = makeTemplate('terraform', 'cold', w.cfg);
    const s = createSpecies(w, 0, 'cool', t.abilities, false);
    if (!s.ok) throw new Error();
    w.cells[5][5].pop.set(s.value.id, 50);
    for (let i = 0; i < 1000; i++) tick(w);
    const c = w.cells[5][5];
    expect(c.pop.get(s.value.id)).toBeGreaterThanOrEqual(95); // 満員近くで高止まり
    // 低温化5 → しきい値 20 で止まる（耐低温10 の下端 0 より内側）。弱い回帰のぶんわずかに上で釣り合う
    expect(c.temp).toBeGreaterThanOrEqual(20);
    expect(c.temp).toBeLessThan(21);
    // 周囲にも伝播して満員になる
    expect(w.cells[5][6].pop.get(s.value.id)).toBeGreaterThanOrEqual(95);
  });

  it('環境変化はしきい値で止まり、個体数が振動しない', () => {
    const w = createGame({ seed: 1, human: false, cfg: makeConfig({ NPC_INTERVAL_MIN: 99999, NPC_INTERVAL_MAX: 99999 }) });
    for (const row of w.cells) for (const c of row) (c.temp = c.baseTemp = 50), (c.humidity = c.baseHumidity = 50);
    const s = createSpecies(w, 0, 'heat', makeTemplate('terraform', 'hot', w.cfg).abilities, false);
    if (!s.ok) throw new Error();
    w.cells[5][5].pop.set(s.value.id, 100);
    for (let i = 0; i < 300; i++) tick(w);
    const seen: number[] = [];
    for (let i = 0; i < 100; i++) {
      tick(w);
      seen.push(w.cells[5][5].pop.get(s.value.id) ?? 0);
      expect(w.cells[5][5].temp).toBeLessThanOrEqual(80 + 1e-9); // 高温化5 → 80
    }
    expect(Math.max(...seen) - Math.min(...seen)).toBeLessThanOrEqual(5);
  });

  it('耐性 < 環境変化 なら耐性を越えて押し続けて自滅し、環境は変わったまま残る', () => {
    const w = createGame({ seed: 1, human: false, cfg: makeConfig({ NPC_INTERVAL_MIN: 99999, NPC_INTERVAL_MAX: 99999 }) });
    for (const row of w.cells) for (const c of row) (c.temp = c.baseTemp = 30), (c.humidity = c.baseHumidity = 50);
    // 高温化10＋耐低温5：住めるのは気温 20〜60、しきい値は 100
    const s = createSpecies(w, 0, 'sd', makeTemplate('selfdestruct', 'hot', w.cfg).abilities, false);
    if (!s.ok) throw new Error();
    w.cells[5][5].pop.set(s.value.id, 100);
    let maxT = 0;
    for (let i = 0; i < 300; i++) {
      tick(w);
      maxT = Math.max(maxT, w.cells[5][5].temp);
    }
    expect(maxT).toBeGreaterThan(60); // 自分の耐性の上端を越えた
    expect(w.cells[5][5].pop.get(s.value.id) ?? 0).toBe(0); // 去った
    expect(w.cells[5][5].temp).toBeGreaterThan(35); // 回帰は弱いので、基準値 30 へはゆっくり戻る
  });
});
