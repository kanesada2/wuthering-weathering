import { Rng, createWorld, hashSeed, tick, type Config, type World } from '../core';
import { createNpcState, npcAct } from './npc';
import { NPC_TYPES, type NpcType } from './types';

export type GameOptions = {
  seed: number;
  cfg?: Config;
  /** 人間がプレイヤー0として参加するか */
  human: boolean;
  /** NPCの型（未指定の枠はシードからランダム） */
  types?: (NpcType | null | undefined)[];
};

/** ゲーム（本体・高速シミュレータ・観戦モード共通）の世界を作る */
export function createGame(opts: GameOptions): World {
  const n = 4;
  const humans = Array.from({ length: n }, (_, i) => opts.human && i === 0);
  const world = createWorld({ cfg: opts.cfg, seed: opts.seed, humans });
  const rng = new Rng(hashSeed(opts.seed, 'npc'));
  let ti = 0;
  for (const p of world.players) {
    if (p.isHuman) continue;
    const t = opts.types?.[ti++] ?? rng.pick(NPC_TYPES);
    p.npc = createNpcState(world, t, rng.fork());
  }
  return world;
}

/** 1ティック進める（手順1〜6のあとに手順7：NPCの行動） */
export function advance(world: World) {
  tick(world);
  if (world.winner !== null) return;
  for (const p of world.players) if (p.npc) npcAct(world, p);
}
