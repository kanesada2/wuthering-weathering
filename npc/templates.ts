import { type Abilities, type AbilityKey, type Config, zeroAbilities } from '../core';

export type Dir = 'hot' | 'cold' | 'dry' | 'wet';
export const DIRS: Dir[] = ['hot', 'cold', 'dry', 'wet'];

export const DIR_INFO: Record<
  Dir,
  { tol: AbilityKey; emit: AbilityKey; axis: 'temp' | 'humidity'; sign: 1 | -1; opposite: Dir; label: string }
> = {
  hot: { tol: 'tolHot', emit: 'heat', axis: 'temp', sign: 1, opposite: 'cold', label: '高温' },
  cold: { tol: 'tolCold', emit: 'cool', axis: 'temp', sign: -1, opposite: 'hot', label: '低温' },
  dry: { tol: 'tolDry', emit: 'dry', axis: 'humidity', sign: -1, opposite: 'wet', label: '乾燥' },
  wet: { tol: 'tolWet', emit: 'wet', axis: 'humidity', sign: 1, opposite: 'dry', label: '湿潤' },
};

export type TemplateKind = 'terraform' | 'selfdestruct' | 'specialist' | 'selfsufficient' | 'interfere';
export const TEMPLATE_LABEL: Record<TemplateKind, string> = {
  terraform: '開拓',
  selfdestruct: '自滅開拓',
  specialist: '特化勝利',
  selfsufficient: '自給勝利',
  interfere: '妨害',
};

export type Template = { kind: TemplateKind; dir: Dir; abilities: Abilities; evolution: boolean };

export function makeTemplate(kind: TemplateKind, dir: Dir, cfg: Config): Template {
  const L = cfg.LEVEL_MAX;
  const half = Math.floor(L / 2);
  const d = DIR_INFO[dir];
  const a = zeroAbilities();
  let evolution = false;
  switch (kind) {
    case 'terraform':
    case 'interfere': {
      // サーモスタット型：耐性 ≧ 環境変化 にして、しきい値（耐性の内側）で止まり釣り合う。
      // 環境変化を半分（しきい値 80/20）に抑え、角のセルを予算内の新株（耐性5＋5＋進化）で住める範囲に残す
      const budget = Math.floor(cfg.BUDGET_MULT * L);
      a[d.emit] = half;
      a[d.tol] = Math.min(L, budget - half);
      break;
    }
    case 'selfdestruct':
      // 耐性 < 環境変化 なので、自分の住める範囲を越えて押し続け、変えた後に自分で去る
      a[d.emit] = L;
      a[DIR_INFO[d.opposite].tol] = half;
      break;
    case 'specialist':
      evolution = true;
      a[d.tol] = L;
      break;
    case 'selfsufficient':
      evolution = true;
      a[d.tol] = half;
      a[d.emit] = half;
      break;
  }
  return { kind, dir, abilities: a, evolution };
}

export const isEmitter = (k: TemplateKind) => k !== 'specialist';
export const isVictory = (k: TemplateKind) => k === 'specialist' || k === 'selfsufficient';
