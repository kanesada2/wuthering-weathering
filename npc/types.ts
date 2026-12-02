import { Rng, type Abilities } from '../core';
import type { Dir, TemplateKind } from './templates';

export type NpcType = 'terraformer' | 'saboteur' | 'freerider' | 'rusher';
export const NPC_TYPES: NpcType[] = ['terraformer', 'saboteur', 'freerider', 'rusher'];
export const NPC_TYPE_LABEL: Record<NpcType, string> = {
  terraformer: '開拓重視',
  saboteur: '妨害重視',
  freerider: '便乗型',
  rusher: '自給型で急ぐ',
};

export const FACTORS = ['income', 'commons', 'terraform', 'victory', 'interfere', 'defend', 'piggyback'] as const;
export type Factor = (typeof FACTORS)[number];
export type Weights = Record<Factor, number>;

/** 型ごとの重みの範囲 [min, max] */
export const WEIGHT_RANGES: Record<NpcType, Record<Factor, [number, number]>> = {
  terraformer: {
    income: [0.3, 0.6], commons: [0.2, 0.4], terraform: [0.9, 1.3], victory: [0.8, 1.2],
    interfere: [0.1, 0.3], defend: [0.8, 1.2], piggyback: [0.1, 0.3],
  },
  saboteur: {
    income: [0.7, 1.0], commons: [0.3, 0.5], terraform: [0.2, 0.4], victory: [0.6, 0.9],
    interfere: [1.0, 1.4], defend: [0.3, 0.6], piggyback: [0.1, 0.3],
  },
  freerider: {
    income: [0.4, 0.7], commons: [0.3, 0.5], terraform: [0.1, 0.3], victory: [0.8, 1.2],
    interfere: [0.2, 0.4], defend: [0.3, 0.6], piggyback: [1.0, 1.4],
  },
  rusher: {
    income: [0.3, 0.6], commons: [1.0, 1.4], terraform: [0.1, 0.3], victory: [1.0, 1.4],
    interfere: [0.1, 0.3], defend: [0.4, 0.7], piggyback: [0.2, 0.4],
  },
};

export type NpcState = {
  type: NpcType;
  weights: Weights;
  rng: Rng;
  noiseSeed: number;
  nextActionTick: number;
  /** 主に狙う勝利種 */
  primary: { kind: TemplateKind; dir: Dir };
  /** 主に狙う勝利種の能力（隙間狙いの新株を含む）。未設定なら primary の雛形 */
  primaryAbilities?: Abilities;
  /** 雛形ごとに作成済みの種 */
  templateSpecies: Record<string, string>;
  /** 役割ごとの支出 */
  spend: Record<string, number>;
  actions: number;
};
