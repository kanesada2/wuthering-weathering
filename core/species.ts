import type { Config } from './config';
import { ABILITY_KEYS, type Abilities, type Cell, type Species } from './types';

export function zeroAbilities(): Abilities {
  return { tolHot: 0, tolCold: 0, tolDry: 0, tolWet: 0, heat: 0, cool: 0, dry: 0, wet: 0 };
}

export function abilitySum(a: Abilities): number {
  let s = 0;
  for (const k of ABILITY_KEYS) s += a[k];
  return s;
}

export function evolutionCost(cfg: Config): number {
  return cfg.EVOLUTION_COST_MULT * cfg.LEVEL_MAX;
}

export function budgetMax(cfg: Config): number {
  return cfg.BUDGET_MULT * cfg.LEVEL_MAX;
}

/** 予算の使用量（能力の合計＋進化分） */
export function budgetUsed(a: Abilities, evolution: boolean, cfg: Config): number {
  return abilitySum(a) + (evolution ? evolutionCost(cfg) : 0);
}

export function validateSpecies(a: Abilities, evolution: boolean, cfg: Config): string | null {
  for (const k of ABILITY_KEYS) {
    const v = a[k];
    if (!Number.isInteger(v) || v < 0 || v > cfg.LEVEL_MAX) return `${k} は 0〜${cfg.LEVEL_MAX} の整数`;
  }
  if (budgetUsed(a, evolution, cfg) > budgetMax(cfg) + 1e-9) return '予算オーバー';
  return null;
}

/** 1匹あたりのコスト */
export function unitCost(a: Abilities, evolution: boolean, cfg: Config): number {
  return Math.ceil((cfg.BASE_COST_PER_UNIT + budgetUsed(a, evolution, cfg)) * cfg.COST_PER_LEVEL);
}

/** 2つの種の差分（段階差の絶対値の合計＋進化の付け外し） */
export function speciesDiff(
  a: { abilities: Abilities; evolution: boolean } | null,
  b: { abilities: Abilities; evolution: boolean },
  cfg: Config,
): number {
  const aa = a?.abilities ?? zeroAbilities();
  const ae = a?.evolution ?? false;
  let d = 0;
  for (const k of ABILITY_KEYS) d += Math.abs(aa[k] - b.abilities[k]);
  if (ae !== b.evolution) d += evolutionCost(cfg);
  return d;
}

export function changeFee(
  a: { abilities: Abilities; evolution: boolean } | null,
  b: { abilities: Abilities; evolution: boolean },
  cfg: Config,
): number {
  return Math.ceil(speciesDiff(a, b, cfg) * cfg.CHANGE_FEE_PER_LEVEL);
}

export type Range = { tMin: number; tMax: number; hMin: number; hMax: number };

export function habitableRange(a: Abilities, cfg: Config): Range {
  const L = cfg.LEVEL_MAX;
  const W = cfg.WORLD_MAX;
  return {
    tMax: cfg.BASE_T_MAX + ((W - cfg.BASE_T_MAX) * a.tolHot) / L,
    tMin: cfg.BASE_T_MIN - (cfg.BASE_T_MIN * a.tolCold) / L,
    hMax: cfg.BASE_H_MAX + ((W - cfg.BASE_H_MAX) * a.tolWet) / L,
    hMin: cfg.BASE_H_MIN - (cfg.BASE_H_MIN * a.tolDry) / L,
  };
}

/** 環境変化の止まる位置（しきい値）。レベルを耐性と同じ式で値に換算する */
export function emitThresholds(a: Abilities, cfg: Config): Range {
  return habitableRange({ ...a, tolHot: a.heat, tolCold: a.cool, tolDry: a.dry, tolWet: a.wet }, cfg);
}

/** 耐性を越えて環境を変える方向（自滅する方向）があるか */
export function selfDestructs(a: Abilities): boolean {
  return a.heat > a.tolHot || a.cool > a.tolCold || a.dry > a.tolDry || a.wet > a.tolWet;
}

export function fitsRange(r: Range, temp: number, humidity: number): boolean {
  return temp >= r.tMin && temp <= r.tMax && humidity >= r.hMin && humidity <= r.hMax;
}

export function fits(s: Species, cell: Pick<Cell, 'temp' | 'humidity'>, cfg: Config): boolean {
  return fitsRange(habitableRange(s.abilities, cfg), cell.temp, cell.humidity);
}

export function isCommons(temp: number, humidity: number, cfg: Config): boolean {
  return temp >= cfg.BASE_T_MIN && temp <= cfg.BASE_T_MAX && humidity >= cfg.BASE_H_MIN && humidity <= cfg.BASE_H_MAX;
}

export const ABILITY_LABELS: Record<string, string> = {
  tolHot: '耐高温',
  tolCold: '耐低温',
  tolDry: '耐乾燥',
  tolWet: '耐湿潤',
  heat: '高温化',
  cool: '低温化',
  dry: '乾燥化',
  wet: '湿潤化',
};
