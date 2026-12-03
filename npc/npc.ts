import {
  ABILITY_KEYS,
  budgetMax,
  changeFee,
  accumulatePulls,
  emitTargets,
  emitWeight,
  pullTarget,
  evolutionCost,
  zeroAbilities,
  type Abilities,
  type Config,
  createSpecies,
  currentSpecies,
  fillDropper,
  fitsRange,
  habitableRange,
  isCommons,
  predictedFree,
  queueDrop,
  selectSpecies,
  unitCost,
  type Player,
  type Range,
  type Rng,
  type World,
} from '../core';
import { observeSpecies } from './observe';
import { DIRS, DIR_INFO, TEMPLATE_LABEL, isEmitter, isVictory, makeTemplate, type Dir, type TemplateKind } from './templates';
import { FACTORS, WEIGHT_RANGES, type Factor, type NpcState, type NpcType } from './types';

export function npcState(p: Player): NpcState {
  return p.npc as NpcState;
}

function countHabitable(world: World, r: Range, useBase: boolean): number {
  let n = 0;
  for (const row of world.cells)
    for (const c of row) if (fitsRange(r, useBase ? c.baseTemp : c.temp, useBase ? c.baseHumidity : c.humidity)) n++;
  return n;
}

function bestDir(world: World, kind: TemplateKind, useBase: boolean, rng: Rng): Dir {
  let best: Dir[] = [];
  let bestN = -1;
  for (const d of DIRS) {
    const n = countHabitable(world, habitableRange(makeTemplate(kind, d, world.cfg).abilities, world.cfg), useBase);
    if (n > bestN) {
      bestN = n;
      best = [d];
    } else if (n === bestN) best.push(d);
  }
  return rng.pick(best);
}

export function createNpcState(world: World, type: NpcType, rng: Rng): NpcState {
  const weights = {} as Record<Factor, number>;
  for (const f of FACTORS) {
    const [a, b] = WEIGHT_RANGES[type][f];
    weights[f] = rng.range(a, b);
  }
  const kind: TemplateKind = type === 'rusher' ? 'selfsufficient' : 'specialist';
  return {
    type,
    weights,
    rng,
    noiseSeed: Math.floor(rng.next() * 4294967296),
    nextActionTick: rng.int(1, world.cfg.NPC_INTERVAL_MIN),
    primary: { kind, dir: bestDir(world, kind, true, rng) },
    templateSpecies: {},
    spend: {},
    actions: 0,
  };
}

/** 候補の種の設計。型ごとの雛形か、マップを見て作る隙間狙いの新株 */
type Design = {
  key: string;
  kind: TemplateKind | 'niche';
  dir: Dir | null;
  abilities: Abilities;
  evolution: boolean;
  label: string;
};

type Candidate = {
  score: number;
  design: Design;
  role: string;
  x: number;
  y: number;
  n: number;
  fee: number;
  unit: number;
  purpose: Factor;
};

type OppEvo = { threat: number; pop: number; range: Range };

/** セルに住むのに必要な各方向の耐性の段階（0なら不要） */
function neededTolerance(temp: number, humidity: number, cfg: Config): Record<Dir, number> {
  const L = cfg.LEVEL_MAX;
  const W = cfg.WORLD_MAX;
  const lv = (over: number, span: number) => (over > 0 ? Math.ceil((over / span) * L - 1e-9) : 0);
  return {
    hot: lv(temp - cfg.BASE_T_MAX, W - cfg.BASE_T_MAX),
    cold: lv(cfg.BASE_T_MIN - temp, cfg.BASE_T_MIN),
    dry: lv(cfg.BASE_H_MIN - humidity, cfg.BASE_H_MIN),
    wet: lv(humidity - cfg.BASE_H_MAX, W - cfg.BASE_H_MAX),
  };
}

/**
 * 隙間狙いの新株：空きのあるセルを見回し、自分の進化種が住めていない場所に
 * ちょうど住める最小限の耐性（＋余裕1段階）を持つ進化種を設計する。
 */
function nicheDesigns(world: World, free: number[][], myEvoRanges: Range[]): Design[] {
  const cfg = world.cfg;
  const L = cfg.LEVEL_MAX;
  const budget = budgetMax(cfg) - evolutionCost(cfg);
  const byKey = new Map<string, { d: Design; space: number }>();
  for (const row of world.cells) {
    for (const c of row) {
      const f = free[c.y][c.x];
      if (f < cfg.CELL_CAPACITY * cfg.NPC_NICHE_MIN_FREE) continue;
      if (myEvoRanges.some((r) => fitsRange(r, c.temp, c.humidity))) continue;
      const need = neededTolerance(c.temp, c.humidity, cfg);
      const dirs = DIRS.filter((d) => need[d] > 0);
      let total = dirs.reduce((a, d) => a + need[d], 0);
      if (total > budget) continue; // 進化つきでは住めない
      const a = zeroAbilities();
      for (const d of dirs) a[DIR_INFO[d].tol] = need[d];
      // 余った予算で、必要な方向に1段階ずつ余裕を持たせる
      for (const d of dirs) {
        if (total < budget && a[DIR_INFO[d].tol] < L) {
          a[DIR_INFO[d].tol]++;
          total++;
        }
      }
      const key = 'niche:' + ABILITY_KEYS.map((k) => a[k]).join('');
      const label = dirs.length ? `隙間・${dirs.map((d) => DIR_INFO[d].label).join('')}` : '隙間・好適地';
      const e = byKey.get(key);
      if (e) e.space += f;
      else byKey.set(key, { d: { key, kind: 'niche', dir: null, abilities: a, evolution: true, label }, space: f });
    }
  }
  return [...byKey.values()]
    .sort((a, b) => b.space - a.space)
    .slice(0, cfg.NPC_NICHE_MAX_DESIGNS)
    .map((e) => e.d);
}

export function npcAct(world: World, player: Player) {
  const st = npcState(player);
  const cfg = world.cfg;
  if (world.tick < st.nextActionTick) return;
  st.nextActionTick = world.tick + st.rng.int(cfg.NPC_INTERVAL_MIN, cfg.NPC_INTERVAL_MAX);

  if (st.type === 'freerider' && !st.primaryAbilities) st.primary.dir = bestDir(world, st.primary.kind, false, st.rng);

  const size = cfg.GRID_SIZE;
  const cap = cfg.CELL_CAPACITY;
  const L = cfg.LEVEL_MAX;
  const R = cfg.EMIT_RADIUS;
  const HR = cfg.NPC_HABITAT_RADIUS;

  // --- 状況の把握 ---
  const free: number[][] = [];
  for (let y = 0; y < size; y++) {
    free.push([]);
    for (let x = 0; x < size; x++) free[y].push(predictedFree(world, x, y));
  }
  const myEvo: number[][] = world.cells.map((r) => r.map(() => 0));
  const myEvoSpecies = new Set<string>();
  const oppEvo: OppEvo[][][] = world.cells.map((r) => r.map(() => []));
  const observed = new Map<string, ReturnType<typeof observeSpecies>>();
  for (const row of world.cells) {
    for (const c of row) {
      for (const [sid, n] of c.pop) {
        const s = world.species.get(sid)!;
        if (s.ownerId === player.id) {
          if (s.evolution) {
            myEvo[c.y][c.x] += n;
            myEvoSpecies.add(sid);
          }
          continue;
        }
        let o = observed.get(sid);
        if (!o) observed.set(sid, (o = observeSpecies(world, st.noiseSeed, s)));
        if (!o.evolution) continue;
        const opp = world.players[s.ownerId];
        const threat = 1 + cfg.THREAT_K * (opp.holdTicks / cfg.WIN_HOLD_TICKS);
        oppEvo[c.y][c.x].push({ threat, pop: n, range: habitableRange(o.abilities, cfg) });
      }
    }
  }
  // 今届いている環境変化の引き手（相手の種は雑音つきの観測で見積もる）
  const pulls = accumulatePulls(world, (s) => {
    if (s.ownerId === player.id) return s.abilities;
    let o = observed.get(s.id);
    if (!o) observed.set(s.id, (o = observeSpecies(world, st.noiseSeed, s)));
    return o.abilities;
  });
  const myProgress = player.holdTicks / cfg.WIN_HOLD_TICKS;
  const mult: Record<Factor, number> = {
    income: 1 + cfg.INCOME_K * Math.max(0, 1 - player.points / cfg.INCOME_POOR_POINTS),
    commons: 1,
    terraform: 1,
    victory: 1,
    interfere: 1, // 相手ごとの脅威倍率は値の中に含める
    defend: 1 + cfg.DEFEND_K * myProgress,
    piggyback: 1,
  };
  const w = st.weights;
  const Rv = habitableRange(st.primaryAbilities ?? makeTemplate(st.primary.kind, st.primary.dir, cfg).abilities, cfg);
  const cur = currentSpecies(world, player.id);

  // --- 候補の設計：型の雛形 ＋ 隙間狙いの新株（全型が検討する） ---
  const designs: Design[] = [];
  for (const kind of ['terraform', 'selfdestruct', 'specialist', 'selfsufficient'] as TemplateKind[])
    for (const dir of DIRS) {
      const t = makeTemplate(kind, dir, cfg);
      designs.push({ key: `${kind}:${dir}`, kind, dir, abilities: t.abilities, evolution: t.evolution, label: `${TEMPLATE_LABEL[kind]}・${DIR_INFO[dir].label}` });
    }
  const myEvoRanges = [...myEvoSpecies].map((sid) => habitableRange(world.species.get(sid)!.abilities, cfg));
  designs.push(...nicheDesigns(world, free, myEvoRanges));

  // --- 候補の生成と点数化 ---
  const cands: Candidate[] = [];
  for (const design of designs) {
    const { kind, dir } = design;
    const range = habitableRange(design.abilities, cfg);
    const unit = unitCost(design.abilities, design.evolution, cfg);
    const fee = changeFee(cur, design, cfg);
    const afford = Math.floor((player.points - fee) / unit);
    if (afford < cfg.NPC_MIN_DROP) continue;
    const info = dir ? DIR_INFO[dir] : null;
    const emitLv = info && kind !== 'niche' && isEmitter(kind) ? design.abilities[info.emit] : 0;
    // 環境変化はそのレベルで決まるしきい値（目標値）へ引っ張る
    const thr = emitTargets(design.abilities, cfg);
    const edge = !info ? 0 : info.axis === 'temp' ? (info.sign > 0 ? thr.tMax : thr.tMin) : info.sign > 0 ? thr.hMax : thr.hMin;
    const feePenalty = fee / 100;
    const victory = design.evolution;

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const c = world.cells[y][x];
        if (!fitsRange(range, c.temp, c.humidity)) continue;
        const n = Math.min(free[y][x], cfg.NPC_MAX_DROP, afford);
        if (n < cfg.NPC_MIN_DROP) continue;
        let nbFree = 0;
        let habitat = 0; // 周囲で住める空きの合計（広がる余地）
        for (let dy = -HR; dy <= HR; dy++)
          for (let dx = -HR; dx <= HR; dx++) {
            const nx = x + dx;
            const ny = y + dy;
            if ((!dx && !dy) || nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
            const nc = world.cells[ny][nx];
            if (!fitsRange(range, nc.temp, nc.humidity)) continue;
            habitat += free[ny][nx];
            if (Math.abs(dx) <= 1 && Math.abs(dy) <= 1) nbFree += free[ny][nx];
          }
        const growth = (free[y][x] + 0.25 * nbFree) / cap;
        const f: Record<Factor, number> = {
          income: growth,
          commons: isCommons(c.temp, c.humidity, cfg) ? free[y][x] / cap : 0,
          terraform: 0,
          victory: victory ? growth * 1.5 + (cfg.NPC_HABITAT_WEIGHT * habitat) / cap : 0,
          interfere: 0,
          defend: 0,
          piggyback: !fitsRange(range, c.baseTemp, c.baseHumidity) ? free[y][x] / cap : 0,
        };
        if (info && emitLv > 0) {
          // 落とした株は空きを埋めるまで増える前提で、加わったときと加わらないときの落ち着く先の差を、今の値に足す
          const grown = Math.max(n, free[y][x]);
          const acc = info.axis === 'temp' ? pulls.T : pulls.H;
          let tf = 0;
          for (let dy = -R; dy <= R; dy++)
            for (let dx = -R; dx <= R; dx++) {
              const nx = x + dx;
              const ny = y + dy;
              if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
              const nc = world.cells[ny][nx];
              const base = info.axis === 'temp' ? nc.baseTemp : nc.baseHumidity;
              const p0 = acc[ny][nx];
              const before = pullTarget(p0, base, pulls.reached[ny][nx] ? cfg.REGRESSION_RATE_REACHED : cfg.REGRESSION_RATE);
              const add = grown * emitLv * emitWeight(cfg, Math.max(Math.abs(dx), Math.abs(dy)));
              const after = pullTarget({ w: p0.w + add, wt: p0.wt + add * edge }, base, cfg.REGRESSION_RATE_REACHED);
              const delta = after - before;
              if (Math.abs(delta) < 1e-9) continue;
              const t0 = nc.temp;
              const h0 = nc.humidity;
              const t1 = info.axis === 'temp' ? Math.min(cfg.WORLD_MAX, Math.max(0, t0 + delta)) : t0;
              const h1 = info.axis === 'humidity' ? Math.min(cfg.WORLD_MAX, Math.max(0, h0 + delta)) : h0;
              const b = fitsRange(Rv, t0, h0);
              const a = fitsRange(Rv, t1, h1);
              tf += Number(a) - Number(b);
              const mine = myEvo[ny][nx];
              if (mine > 0) {
                if (!b && a) f.defend += mine / cap;
                if (b && !a) f.defend -= (2 * mine) / cap;
              }
              for (const o of oppEvo[ny][nx]) {
                if (fitsRange(o.range, t0, h0) && !fitsRange(o.range, t1, h1)) f.interfere += (o.threat * o.pop) / cap;
              }
            }
          f.terraform = tf / 3;
        }
        let score = -feePenalty;
        let bestPart = -Infinity;
        let purpose: Factor = 'income';
        for (const k of FACTORS) {
          const part = w[k] * mult[k] * f[k];
          score += part;
          if (part > bestPart) {
            bestPart = part;
            purpose = k;
          }
        }
        if (score <= 0) continue;
        const role = emitLv > 0 && !victory && purpose === 'interfere' ? 'interfere' : kind;
        cands.push({ score, design, role, x, y, n, fee, unit, purpose });
      }
    }
  }
  if (cands.length === 0) return;

  // --- 温度付きソフトマックス ---
  const max = Math.max(...cands.map((c) => c.score));
  const ws = cands.map((c) => Math.exp((c.score / max - 1) / cfg.NPC_SOFTMAX_TEMP));
  const total = ws.reduce((a, b) => a + b, 0);
  let r = st.rng.next() * total;
  let pick = cands[cands.length - 1];
  for (let i = 0; i < cands.length; i++) {
    r -= ws[i];
    if (r <= 0) {
      pick = cands[i];
      break;
    }
  }
  execute(world, player, st, pick);
}

function execute(world: World, player: Player, st: NpcState, c: Candidate) {
  const d = c.design;
  const key = `${c.role}:${d.key}`;
  let sid = st.templateSpecies[key];
  if (!sid) {
    const label = c.role === 'interfere' && d.dir ? `${TEMPLATE_LABEL.interfere}・${DIR_INFO[d.dir].label}` : d.label;
    const res = createSpecies(world, player.id, label, d.abilities, d.evolution, c.role);
    if (!res.ok) return;
    sid = st.templateSpecies[key] = res.value.id;
  }
  const before = player.points;
  const sel = selectSpecies(world, player.id, sid);
  if (!sel.ok) return;
  // 変更料の後に買える数を再確認し、落とす分だけ入れる
  const n = Math.min(c.n, Math.floor(player.points / c.unit));
  if (n <= 0) return;
  if (!fillDropper(world, player.id, n).ok) return;
  queueDrop(world, player.id, c.x, c.y, n, `${c.role}:${d.dir ?? '-'}:${c.purpose}`);
  st.spend[c.role] = (st.spend[c.role] ?? 0) + (before - player.points);
  st.actions++;
  if (d.evolution) {
    // 主に狙う勝利種を更新（開拓の評価に使う）
    st.primaryAbilities = { ...d.abilities };
    if (d.kind !== 'niche' && d.dir) st.primary = { kind: d.kind, dir: d.dir };
  }
}
