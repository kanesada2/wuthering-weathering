import { ABILITY_KEYS, Rng, hashSeed, type Abilities, type Species, type World } from '../core';

export type ObservedSpecies = { id: string; ownerId: number; abilities: Abilities; evolution: boolean };

/**
 * 雑音つきのカンニング。雑音は種ごとに固定の乱数系列（観察ごとに引き直さない）で、
 * 標準偏差は観察ティック数とともに指数的に縮む。
 */
export function observeSpecies(world: World, noiseSeed: number, s: Species): ObservedSpecies {
  const cfg = world.cfg;
  const t = world.presentTicks.get(s.id) ?? 0;
  const decay = Math.exp(-t / cfg.NOISE_DECAY_TICKS);
  const sd = cfg.NOISE_INITIAL * decay;
  const r = new Rng(hashSeed(noiseSeed, s.id));
  const abilities = { ...s.abilities };
  for (const k of ABILITY_KEYS) {
    const z = r.normal();
    abilities[k] = Math.min(cfg.LEVEL_MAX, Math.max(0, Math.round(s.abilities[k] + z * sd)));
  }
  const u = r.next();
  const evolution = u < cfg.EVO_MISREAD_INITIAL * decay ? !s.evolution : s.evolution;
  return { id: s.id, ownerId: s.ownerId, abilities, evolution };
}
