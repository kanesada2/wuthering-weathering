import { describe, expect, it } from 'vitest';
import {
  createSpecies,
  createWorld,
  fillDropper,
  generateMap,
  isCommons,
  largestRemainder,
  makeConfig,
  predictedFree,
  queueDrop,
  selectSpecies,
  tick,
  unitCost,
  changeFee,
  validateSpecies,
  zeroAbilities,
  type World,
} from './index';

const cfg = makeConfig();

/** 全セルを指定の環境にした世界 */
function flatWorld(temp = 50, hum = 50, overrides = {}): World {
  const base = { BIRTH_RATE: 1, SPREAD_WEIGHT: 0.05, POINTS_PER_BIRTH: 1, REGRESSION_RATE: 0.02, REGRESSION_RATE_REACHED: 0 };
  const w = createWorld({ cfg: makeConfig({ ...base, ...overrides }), seed: 1, humans: [true, false] });
  for (const row of w.cells) for (const c of row) {
    c.temp = c.baseTemp = temp;
    c.humidity = c.baseHumidity = hum;
  }
  return w;
}

function snapshot(w: World) {
  return JSON.stringify({
    tick: w.tick,
    cells: w.cells.map((r) => r.map((c) => [c.temp.toFixed(6), c.humidity.toFixed(6), [...c.pop]])),
    pts: w.players.map((p) => [p.points, p.holdTicks]),
  });
}

describe('species', () => {
  it('予算：進化ありは残り L', () => {
    const a = zeroAbilities();
    a.tolHot = 10;
    expect(validateSpecies(a, true, cfg)).toBeNull();
    a.heat = 1;
    expect(validateSpecies(a, true, cfg)).not.toBeNull();
    expect(validateSpecies({ ...zeroAbilities(), heat: 10, tolHot: 5 }, false, cfg)).toBeNull();
  });
  it('コストと変更料', () => {
    const a = { ...zeroAbilities(), tolHot: 10 };
    expect(unitCost(a, true, cfg)).toBe(16);
    expect(changeFee(null, { abilities: a, evolution: true }, cfg)).toBe(0); // 既定は変更料なし
    expect(changeFee(null, { abilities: a, evolution: true }, makeConfig({ CHANGE_FEE_PER_LEVEL: 5 }))).toBe(75);
  });
});

describe('mapgen', () => {
  it('好適地の割合が目標付近', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const m = generateMap(cfg, seed);
      expect(Math.abs(m.commonsRatio - cfg.COMMONS_RATIO)).toBeLessThanOrEqual(cfg.COMMONS_TOLERANCE + 1e-9);
      const n = m.temp.filter((t, i) => isCommons(t, m.humidity[i], cfg)).length;
      expect(n / 100).toBeCloseTo(m.commonsRatio);
    }
  });
});

describe('tick', () => {
  it('largestRemainder', () => {
    expect(largestRemainder(10, [1, 1, 1])).toEqual([4, 3, 3]);
    expect(largestRemainder(5, [0, 2])).toEqual([0, 5]);
  });

  it('死亡：決定的な端数処理と範囲外の追加減少', () => {
    const w = flatWorld(50, 50, { SPREAD_WEIGHT: 0, BIRTH_RATE: 0 });
    const s = createSpecies(w, 0, 'a', zeroAbilities(), false);
    if (!s.ok) throw new Error();
    const c = w.cells[0][0];
    c.pop.set(s.value.id, 10);
    tick(w); // 10*0.05=0.5 → 0
    expect(c.pop.get(s.value.id)).toBe(10);
    tick(w); // 0.5+0.5=1 → 1
    expect(c.pop.get(s.value.id)).toBe(9);
    const d = w.cells[0][1];
    d.temp = d.baseTemp = 90;
    d.pop.set(s.value.id, 20);
    tick(w); // 20*0.25=5
    expect(d.pop.get(s.value.id)).toBe(15);
  });

  it('ドロップ：空きを上限に比例配分し、余りはスポイトへ', () => {
    const w = flatWorld(50, 50, { BIRTH_RATE: 0 });
    const a = createSpecies(w, 0, 'a', zeroAbilities(), false);
    const b = createSpecies(w, 1, 'b', zeroAbilities(), false);
    if (!a.ok || !b.ok) throw new Error();
    selectSpecies(w, 0, a.value.id);
    selectSpecies(w, 1, b.value.id);
    fillDropper(w, 0, 100);
    fillDropper(w, 1, 100);
    expect(predictedFree(w, 3, 3)).toBe(100);
    expect(queueDrop(w, 0, 3, 3, 60).ok).toBe(true);
    expect(predictedFree(w, 3, 3)).toBe(40);
    expect(queueDrop(w, 1, 3, 3, 41).ok).toBe(false);
    // 直接キューに入れて重なりを作る
    w.dropQueue.push({ playerId: 1, speciesId: b.value.id, x: 3, y: 3, count: 90 });
    w.players[1].dropper.count -= 90;
    tick(w);
    const c = w.cells[3][3];
    expect(c.pop.get(a.value.id)! + c.pop.get(b.value.id)!).toBe(100);
    expect(c.pop.get(a.value.id)).toBe(40); // 100*60/150
    expect(w.players[1].dropper.count).toBe(10 + 30);
  });

  it('繁殖：空きを候補に比例して埋め、ポイントを得る', () => {
    const w = flatWorld(50, 50);
    const a = createSpecies(w, 0, 'a', zeroAbilities(), false);
    if (!a.ok) throw new Error();
    const c = w.cells[5][5];
    c.pop.set(a.value.id, 20);
    const before = w.players[0].points;
    tick(w); // 死亡1、繁殖19（候補19→倍）
    expect(c.pop.get(a.value.id)).toBe(38);
    // 隣は死亡後の 19*0.05=0.95 → 0匹（端数は持ち越し）、次は 36*0.05+0.95=2.75 → 2匹
    expect(w.cells[5][6].pop.get(a.value.id)).toBeUndefined();
    tick(w);
    expect(w.cells[5][6].pop.get(a.value.id)).toBe(2);
    expect(w.players[0].points).toBeGreaterThan(before);
  });

  it('不適合なセルには伝播しない', () => {
    const w = flatWorld(50, 50);
    w.cells[5][6].temp = 90;
    const a = createSpecies(w, 0, 'a', zeroAbilities(), false);
    if (!a.ok) throw new Error();
    w.cells[5][5].pop.set(a.value.id, 100);
    tick(w);
    expect(w.cells[5][6].pop.get(a.value.id)).toBeUndefined();
    expect(w.cells[5][4].pop.get(a.value.id)).toBe(4); // 95*0.05
  });

  it('環境変化：目標値へ強さの割合だけ近づき、距離で弱まる', () => {
    const w = flatWorld(50, 50, { BIRTH_RATE: 0, DEATH_RATE: 0 });
    const a = createSpecies(w, 0, 'h', { ...zeroAbilities(), heat: 10, tolHot: 5 }, false);
    if (!a.ok) throw new Error();
    w.cells[5][5].pop.set(a.value.id, 100);
    tick(w);
    // 強さ 100*10*0.0001 = 0.1、目標値 100（lv10 のしきい値）
    expect(w.cells[5][5].temp).toBeCloseTo(50 + 50 * 0.1);
    expect(w.cells[5][6].temp).toBeCloseTo(50 + 50 * 0.1 * (2 / 3));
    expect(w.cells[5][7].temp).toBeCloseTo(50 + 50 * 0.1 * (1 / 3));
    expect(w.cells[5][8].temp).toBeCloseTo(50);
    expect(w.reached[5][7]).toBe(true);
    expect(w.reached[5][8]).toBe(false);
  });

  it('環境変化：逆向きの引き手は強さ付き平均で釣り合う', () => {
    const w = flatWorld(50, 50, { BIRTH_RATE: 0, DEATH_RATE: 0 });
    const h = createSpecies(w, 0, 'h', { ...zeroAbilities(), heat: 10, tolHot: 5 }, false);
    const c = createSpecies(w, 1, 'c', { ...zeroAbilities(), cool: 5, tolCold: 5 }, false);
    if (!h.ok || !c.ok) throw new Error();
    // 高温化 lv10×50匹（目標100）と 低温化 lv5×100匹（目標20）→ 強さは同じ、平均 60
    w.cells[5][5].pop.set(h.value.id, 50);
    w.cells[5][5].pop.set(c.value.id, 100);
    for (let i = 0; i < 500; i++) tick(w);
    expect(w.cells[5][5].temp).toBeCloseTo(60, 3);
  });

  it('回帰：影響がないセルは基準値へ2%ずつ', () => {
    const w = flatWorld(50, 50);
    w.cells[0][0].temp = 70;
    tick(w);
    expect(w.cells[0][0].temp).toBeCloseTo(70 - 20 * 0.02);
  });

  it('勝利判定：目標以上を連続で保つ', () => {
    const w = flatWorld(50, 50, { WIN_THRESHOLD: 50, WIN_HOLD_TICKS: 3 });
    const a = createSpecies(w, 0, 'e', zeroAbilities(), true);
    if (!a.ok) throw new Error();
    w.cells[0][0].pop.set(a.value.id, 100);
    tick(w);
    tick(w);
    expect(w.players[0].holdTicks).toBe(2);
    tick(w);
    expect(w.winner).toBe(0);
  });

  it('同じシードなら同じ結果', () => {
    const run = () => {
      const w = createWorld({ seed: 42, humans: [true, true] });
      const a = createSpecies(w, 0, 'a', { ...zeroAbilities(), heat: 10, tolHot: 5 }, false);
      const b = createSpecies(w, 1, 'b', { ...zeroAbilities(), tolCold: 5 }, true);
      if (!a.ok || !b.ok) throw new Error();
      selectSpecies(w, 0, a.value.id);
      selectSpecies(w, 1, b.value.id);
      fillDropper(w, 0, 10);
      fillDropper(w, 1, 10);
      queueDrop(w, 0, 2, 2, 10);
      queueDrop(w, 1, 3, 2, 10);
      for (let i = 0; i < 200; i++) tick(w);
      return snapshot(w);
    };
    expect(run()).toBe(run());
  });
});
