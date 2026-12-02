import { changeFee, unitCost, validateSpecies } from './species';
import { predictedFree } from './tick';
import type { Abilities, PlayerId, Species, SpeciesId, World } from './types';

export type Result<T = void> = { ok: true; value: T } | { ok: false; error: string };
const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const err = (error: string): Result<never> => ({ ok: false, error });

/** 種を作成して履歴に加える（スポイトへの持ち替えは selectSpecies で行う） */
export function createSpecies(
  world: World,
  playerId: PlayerId,
  name: string,
  abilities: Abilities,
  evolution: boolean,
  role?: string,
): Result<Species> {
  const e = validateSpecies(abilities, evolution, world.cfg);
  if (e) return err(e);
  const id = `s${world.nextSpeciesSeq++}`;
  const s: Species = { id, ownerId: playerId, name: name.trim() || id, abilities: { ...abilities }, evolution, role };
  world.species.set(id, s);
  world.players[playerId].speciesHistory.unshift(s);
  return ok(s);
}

export function currentSpecies(world: World, playerId: PlayerId): Species | null {
  const sid = world.players[playerId].dropper.speciesId;
  return sid ? world.species.get(sid)! : null;
}

/** 持ち替えにかかる変更料（同じ種なら0） */
export function feeToSelect(world: World, playerId: PlayerId, target: Pick<Species, 'abilities' | 'evolution'> & { id?: string }): number {
  const cur = currentSpecies(world, playerId);
  if (cur && target.id && cur.id === target.id) return 0;
  return changeFee(cur, target, world.cfg);
}

/** スポイトの種を持ち替える。変更料を払い、残りは消える */
export function selectSpecies(world: World, playerId: PlayerId, speciesId: SpeciesId): Result<{ fee: number; lost: number }> {
  const p = world.players[playerId];
  const s = world.species.get(speciesId);
  if (!s || s.ownerId !== playerId) return err('その種は選べません');
  if (p.dropper.speciesId === speciesId) return ok({ fee: 0, lost: 0 });
  const fee = feeToSelect(world, playerId, s);
  if (p.points < fee) return err(`ポイントが足りません（変更料 ${fee}）`);
  p.points -= fee;
  const lost = p.dropper.count;
  p.dropper = { speciesId, count: 0 };
  // 最近使った順
  p.speciesHistory = [s, ...p.speciesHistory.filter((x) => x.id !== speciesId)];
  return ok({ fee, lost });
}

/** スポイトにアメーバを入れる（1匹あたりのコスト×匹数を支払う） */
export function fillDropper(world: World, playerId: PlayerId, count: number): Result<number> {
  const p = world.players[playerId];
  const s = currentSpecies(world, playerId);
  if (!s) return err('種が選ばれていません');
  if (!Number.isInteger(count) || count <= 0) return err('匹数が不正です');
  const cost = unitCost(s.abilities, s.evolution, world.cfg) * count;
  if (cost > p.points) return err('ポイントが足りません');
  p.points -= cost;
  p.dropper.count += count;
  return ok(cost);
}

/** スポイトでセルに落とせる上限 */
export function maxDropAt(world: World, playerId: PlayerId, x: number, y: number): number {
  return Math.min(world.players[playerId].dropper.count, predictedFree(world, x, y));
}

/** ドロップをキューに入れる（次のティックの手順2で反映） */
export function queueDrop(world: World, playerId: PlayerId, x: number, y: number, count: number, tag?: string): Result<void> {
  const p = world.players[playerId];
  if (!p.dropper.speciesId) return err('スポイトが空です');
  if (!Number.isInteger(count) || count <= 0) return err('匹数が不正です');
  if (count > maxDropAt(world, playerId, x, y)) return err('空きが足りません');
  p.dropper.count -= count;
  world.dropQueue.push({ playerId, speciesId: p.dropper.speciesId, x, y, count, tag });
  return ok(undefined);
}
