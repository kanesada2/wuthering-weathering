import { emitThresholds, fits } from './species';
import type { Config } from './config';
import type { Abilities, Cell, DropOrder, Species, SpeciesId, World } from './types';
import { cellTotal, emptyEvents, evolutionCounts, forEachCell } from './world';

/** そのティックの手順1で死ぬ数（種ごと）。ドロップ上限の予測にも使う */
export function deathsFor(world: World, c: Cell): Map<SpeciesId, { kill: number; frac: number }> {
  const cfg = world.cfg;
  const out = new Map<SpeciesId, { kill: number; frac: number }>();
  for (const [sid, n] of c.pop) {
    const s = world.species.get(sid)!;
    const rate = cfg.DEATH_RATE + (fits(s, c, cfg) ? 0 : cfg.OUT_OF_RANGE_DECAY);
    const d = n * rate + (c.deathFrac.get(sid) ?? 0);
    const kill = Math.min(n, Math.floor(d));
    out.set(sid, { kill, frac: d - Math.floor(d) });
  }
  return out;
}

/** 次のティックでの空きの予測値（死亡数の予測＋現在の空き−キュー済みのドロップ） */
export function predictedFree(world: World, x: number, y: number): number {
  const c = world.cells[y][x];
  let deaths = 0;
  for (const v of deathsFor(world, c).values()) deaths += v.kill;
  let queued = 0;
  for (const d of world.dropQueue) if (d.x === x && d.y === y) queued += d.count;
  return Math.max(0, world.cfg.CELL_CAPACITY - cellTotal(c) + deaths - queued);
}

/** 最大剰余法で total を weights に比例配分する（同点は並び順で決定的に） */
export function largestRemainder(total: number, weights: number[]): number[] {
  const W = weights.reduce((a, b) => a + b, 0);
  if (W <= 0 || total <= 0) return weights.map(() => 0);
  const raw = weights.map((w) => (total * w) / W);
  const out = raw.map(Math.floor);
  let rest = total - out.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => [r - Math.floor(r), i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = 0; k < order.length && rest > 0; k++, rest--) out[order[k][1]]++;
  return out;
}

function stepDeath(world: World) {
  forEachCell(world, (c) => {
    const deaths = deathsFor(world, c);
    for (const [sid, { kill, frac }] of deaths) {
      const n = c.pop.get(sid)! - kill;
      if (n <= 0) {
        c.pop.delete(sid);
        c.deathFrac.delete(sid);
      } else {
        c.pop.set(sid, n);
        c.deathFrac.set(sid, frac);
      }
    }
  });
}

function stepDrops(world: World) {
  const ev = world.lastEvents;
  const byCell = new Map<number, DropOrder[]>();
  const size = world.cfg.GRID_SIZE;
  for (const d of world.dropQueue) {
    const k = d.y * size + d.x;
    if (!byCell.has(k)) byCell.set(k, []);
    byCell.get(k)!.push(d);
  }
  world.dropQueue = [];
  for (const [k, orders] of byCell) {
    const c = world.cells[Math.floor(k / size)][k % size];
    const free = Math.max(0, world.cfg.CELL_CAPACITY - cellTotal(c));
    const want = orders.reduce((a, o) => a + o.count, 0);
    const alloc = want <= free ? orders.map((o) => o.count) : largestRemainder(free, orders.map((o) => o.count));
    orders.forEach((o, i) => {
      const n = alloc[i];
      if (n > 0) {
        c.pop.set(o.speciesId, (c.pop.get(o.speciesId) ?? 0) + n);
        ev.dropsApplied.push({ ...o, count: n });
      }
      const rest = o.count - n;
      if (rest > 0) {
        // 入りきらなかった分はスポイトに戻す（同じ種を持っているか、空のときだけ）
        const p = world.players[o.playerId];
        if (p.dropper.speciesId === o.speciesId || p.dropper.count === 0) {
          p.dropper.speciesId = o.speciesId;
          p.dropper.count += rest;
        }
        ev.refunds.push({ playerId: o.playerId, count: rest });
      }
    });
  }
}

function stepBirth(world: World) {
  const cfg = world.cfg;
  const size = cfg.GRID_SIZE;
  const ev = world.lastEvents;
  const births: { c: Cell; sid: SpeciesId; n: number }[] = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const c = world.cells[y][x];
      const free = cfg.CELL_CAPACITY - cellTotal(c);
      if (free <= 0) {
        c.birthFrac = 0;
        continue;
      }
      const cand = new Map<SpeciesId, number>();
      const add = (sid: SpeciesId, w: number) => cand.set(sid, (cand.get(sid) ?? 0) + w);
      for (const [sid, n] of c.pop) add(sid, n);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
          for (const [sid, n] of world.cells[ny][nx].pop) add(sid, n * cfg.SPREAD_WEIGHT);
        }
      }
      const ids: SpeciesId[] = [];
      const ws: number[] = [];
      for (const [sid, w] of [...cand].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
        if (!fits(world.species.get(sid)!, c, cfg)) continue;
        ids.push(sid);
        ws.push(w * cfg.BIRTH_RATE);
      }
      const W = ws.reduce((a, b) => a + b, 0);
      if (W <= 0) {
        c.birthFrac = 0;
        continue;
      }
      // 端数は決定的に累積し、1を超えたら1匹（死亡と同じ扱い）
      const acc = W + c.birthFrac;
      const total = Math.min(free, Math.floor(acc + 1e-9));
      c.birthFrac = total < free ? acc - total : 0;
      const alloc = largestRemainder(total, ws);
      ids.forEach((sid, i) => alloc[i] > 0 && births.push({ c, sid, n: alloc[i] }));
    }
  }
  for (const b of births) {
    b.c.pop.set(b.sid, (b.c.pop.get(b.sid) ?? 0) + b.n);
    const owner = world.species.get(b.sid)!.ownerId;
    world.players[owner].points += b.n * cfg.POINTS_PER_BIRTH;
    ev.births[owner] += b.n;
    world.birthsBySpecies.set(b.sid, (world.birthsBySpecies.get(b.sid) ?? 0) + b.n);
  }
}

/** 環境変化の引き手の集計：強さの合計 w と、強さ×目標値の合計 wt */
export type Pull = { w: number; wt: number };

/** 種の能力から、軸と向きごとの目標値（しきい値）を返す */
export function emitTargets(a: Abilities, cfg: Config) {
  const W = cfg.WORLD_MAX;
  return cfg.EMIT_STOP_AT_THRESHOLD > 0 ? emitThresholds(a, cfg) : { tMin: 0, tMax: W, hMin: 0, hMax: W };
}

/** 発生源から距離 d のセルへの、1匹・1段階あたりの強さ */
export function emitWeight(cfg: Config, d: number): number {
  return cfg.EMIT_PER_UNIT * (1 - d / (cfg.EMIT_RADIUS + 1));
}

/**
 * 全セルの引き手を集計する。abilitiesOf を差し替えると、観測した（雑音つきの）能力で見積もれる
 */
export function accumulatePulls(world: World, abilitiesOf: (s: Species) => Abilities = (s) => s.abilities) {
  const cfg = world.cfg;
  const size = cfg.GRID_SIZE;
  const R = cfg.EMIT_RADIUS;
  const mk = (): Pull => ({ w: 0, wt: 0 });
  const T: Pull[][] = world.cells.map((r) => r.map(mk));
  const H: Pull[][] = world.cells.map((r) => r.map(mk));
  const reached = world.cells.map((r) => r.map(() => false));
  const pull = (acc: Pull, w: number, target: number) => {
    acc.w += w;
    acc.wt += w * target;
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      for (const [sid, n] of world.cells[y][x].pop) {
        const a = abilitiesOf(world.species.get(sid)!);
        if (a.heat + a.cool + a.wet + a.dry === 0) continue;
        const r = emitTargets(a, cfg);
        for (let dy = -R; dy <= R; dy++) {
          for (let dx = -R; dx <= R; dx++) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
            const w = n * emitWeight(cfg, Math.max(Math.abs(dx), Math.abs(dy)));
            if (a.heat) pull(T[ny][nx], a.heat * w, r.tMax);
            if (a.cool) pull(T[ny][nx], a.cool * w, r.tMin);
            if (a.wet) pull(H[ny][nx], a.wet * w, r.hMax);
            if (a.dry) pull(H[ny][nx], a.dry * w, r.hMin);
            reached[ny][nx] = true;
          }
        }
      }
    }
  }
  return { T, H, reached };
}

/** 基準値も強さ reg の引き手として加えたときの、目標値の強さ付き平均（引き手が変わらなければここに落ち着く） */
export function pullTarget(acc: Pull, base: number, reg: number): number {
  const w = acc.w + reg;
  return w > 0 ? (acc.wt + reg * base) / w : base;
}

/**
 * 手順4・5：環境の変化と基準値への回帰
 *
 * 環境を変える種はそれぞれ、自分のしきい値（目標値）へセルを引っ張る。強さ＝個体数×段階×EMIT_PER_UNIT×距離の重み。
 * 基準値も強さ REGRESSION_RATE(_REACHED) の引き手として加わる。毎ティック、目標値の強さ付き平均へ
 * 「強さの合計」の割合（最大1）だけ近づく。綱引きの結果、値は強さで重み付けした目標値の平均に落ち着く。
 */
function stepEnvironment(world: World) {
  const cfg = world.cfg;
  const size = cfg.GRID_SIZE;
  const W = cfg.WORLD_MAX;
  const { T, H, reached } = accumulatePulls(world);
  const settle = (v: number, acc: Pull, base: number, reg: number) => {
    const w = acc.w + reg;
    if (w <= 0) return v;
    return Math.min(W, Math.max(0, v + (pullTarget(acc, base, reg) - v) * Math.min(1, w)));
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const c = world.cells[y][x];
      const reg = reached[y][x] ? cfg.REGRESSION_RATE_REACHED : cfg.REGRESSION_RATE;
      c.temp = settle(c.temp, T[y][x], c.baseTemp, reg);
      c.humidity = settle(c.humidity, H[y][x], c.baseHumidity, reg);
    }
  }
  world.reached = reached;
}

function stepVictory(world: World) {
  const cfg = world.cfg;
  const counts = evolutionCounts(world);
  const reachedWin: number[] = [];
  for (const p of world.players) {
    if (counts[p.id] >= cfg.WIN_THRESHOLD) {
      p.holdTicks++;
      if (p.holdTicks >= cfg.WIN_HOLD_TICKS) reachedWin.push(p.id);
    } else {
      if (p.holdTicks > 0) world.lastEvents.holdResets.push({ playerId: p.id, lost: p.holdTicks });
      p.holdTicks = 0;
    }
  }
  if (reachedWin.length > 0) {
    reachedWin.sort((a, b) => counts[b] - counts[a] || a - b);
    world.winner = reachedWin[0];
  }
}

/** 1ティック分（手順1〜6）を進める。手順7（NPC）は呼び出し側で行う */
export function tick(world: World) {
  if (world.winner !== null) return;
  world.lastEvents = emptyEvents(world.players.length);
  world.tick++;
  stepDeath(world);
  stepDrops(world);
  stepBirth(world);
  stepEnvironment(world);
  const present = new Set<SpeciesId>();
  forEachCell(world, (c) => c.pop.forEach((_, sid) => present.add(sid)));
  for (const sid of present) world.presentTicks.set(sid, (world.presentTicks.get(sid) ?? 0) + 1);
  stepVictory(world);
}
