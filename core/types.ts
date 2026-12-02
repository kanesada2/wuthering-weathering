import type { Config } from './config';
import type { Rng } from './rng';

export type PlayerId = number;
export type SpeciesId = string;

export const ABILITY_KEYS = ['tolHot', 'tolCold', 'tolDry', 'tolWet', 'heat', 'cool', 'dry', 'wet'] as const;
export type AbilityKey = (typeof ABILITY_KEYS)[number];
export type Abilities = Record<AbilityKey, number>;

export type Species = {
  id: SpeciesId;
  ownerId: PlayerId;
  name: string;
  abilities: Abilities;
  evolution: boolean;
  /** NPCが付ける役割タグ（集計用。人間には見せない） */
  role?: string;
};

export type Cell = {
  x: number;
  y: number;
  temp: number;
  humidity: number;
  baseTemp: number;
  baseHumidity: number;
  pop: Map<SpeciesId, number>;
  /** 死亡の端数の累積（種ごと） */
  deathFrac: Map<SpeciesId, number>;
  /** 繁殖の端数の累積（セルごと）。伝播のわずかな候補も数ティックかけて1匹になる */
  birthFrac: number;
};

export type Dropper = { speciesId: SpeciesId | null; count: number };

export type Player = {
  id: PlayerId;
  isHuman: boolean;
  points: number;
  dropper: Dropper;
  speciesHistory: Species[];
  holdTicks: number;
  npc?: unknown;
};

export type DropOrder = {
  playerId: PlayerId;
  speciesId: SpeciesId;
  x: number;
  y: number;
  count: number;
  tag?: string;
};

/** ティック内で起きた出来事（効果音・集計用） */
export type TickEvents = {
  births: number[]; // プレイヤーごと
  holdResets: { playerId: PlayerId; lost: number }[];
  dropsApplied: DropOrder[];
  refunds: { playerId: PlayerId; count: number }[];
};

export type World = {
  cfg: Config;
  seed: number;
  tick: number;
  cells: Cell[][]; // cells[y][x]
  species: Map<SpeciesId, Species>;
  players: Player[];
  rng: Rng;
  dropQueue: DropOrder[];
  /** 種がマップ上に存在した累計ティック数（NPCの観察ティック数） */
  presentTicks: Map<SpeciesId, number>;
  /** 種ごとの累計出生数 */
  birthsBySpecies: Map<SpeciesId, number>;
  /** 直近ティックで環境の影響が届いたセル */
  reached: boolean[][];
  winner: PlayerId | null;
  nextSpeciesSeq: number;
  lastEvents: TickEvents;
};
