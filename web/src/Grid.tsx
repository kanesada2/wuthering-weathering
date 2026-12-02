import { useRef } from 'preact/hooks';
import { cellTotal, isCommons, type World } from '../../core';
import { PLAYER_COLORS, humColor, ownSpeciesColor, ownSpeciesPattern, tempColor } from './colors';

export type ViewMode = 'all' | 'comp' | 'temp' | 'hum';

/** 自分の種の色の番号（作成順） */
export function ownSpeciesIndex(world: World, playerId: number): Map<string, number> {
  const list = [...world.players[playerId].speciesHistory].sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)));
  return new Map(list.map((s, i) => [s.id, i]));
}

type Props = {
  world: World;
  view: ViewMode;
  viewerId: number | null;
  onTap: (x: number, y: number) => void;
  onLongPress: (x: number, y: number) => void;
};

const LONG_MS = 420;

export function Grid({ world, view, viewerId, onTap, onLongPress }: Props) {
  const cfg = world.cfg;
  const cap = cfg.CELL_CAPACITY;
  const press = useRef<{ x: number; y: number; timer: number; fired: boolean; sx: number; sy: number } | null>(null);
  const ownIdx = viewerId !== null ? ownSpeciesIndex(world, viewerId) : new Map<string, number>();
  const queued = new Map<number, number>();
  if (viewerId !== null)
    for (const d of world.dropQueue)
      if (d.playerId === viewerId) queued.set(d.y * cfg.GRID_SIZE + d.x, (queued.get(d.y * cfg.GRID_SIZE + d.x) ?? 0) + d.count);

  const cellAt = (e: PointerEvent) => {
    const el = (e.target as HTMLElement).closest('[data-xy]') as HTMLElement | null;
    if (!el) return null;
    const [x, y] = el.dataset.xy!.split(',').map(Number);
    return { x, y };
  };
  const onDown = (e: PointerEvent) => {
    const c = cellAt(e);
    if (!c) return;
    const p = { ...c, fired: false, sx: e.clientX, sy: e.clientY, timer: 0 };
    p.timer = window.setTimeout(() => {
      p.fired = true;
      onLongPress(c.x, c.y);
    }, LONG_MS);
    press.current = p;
  };
  const cancel = () => {
    if (press.current) clearTimeout(press.current.timer);
    press.current = null;
  };
  const onMove = (e: PointerEvent) => {
    const p = press.current;
    if (p && Math.hypot(e.clientX - p.sx, e.clientY - p.sy) > 12) cancel();
  };
  const onUp = (e: PointerEvent) => {
    const p = press.current;
    if (!p) return;
    clearTimeout(p.timer);
    press.current = null;
    if (p.fired) return;
    const c = cellAt(e);
    if (c && c.x === p.x && c.y === p.y) onTap(c.x, c.y);
  };

  return (
    <div
      class="grid"
      style={{ gridTemplateColumns: `repeat(${cfg.GRID_SIZE}, 1fr)` }}
      onPointerDown={onDown}
      onPointerUp={onUp}
      onPointerMove={onMove}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
      onContextMenu={(e) => e.preventDefault()}
    >
      {world.cells.flat().map((c) => {
        const commons = isCommons(c.temp, c.humidity, cfg);
        const q = queued.get(c.y * cfg.GRID_SIZE + c.x);
        let body;
        // 構成比：持ち主ごとに並べる。自分の種は種ごと、相手は持ち主ごとにまとめる
        const segs: { key: string; h: number; bg: string }[] = [];
        if (view === 'comp' || view === 'all') {
          const byOwner = world.players.map(() => 0);
          const mine: [string, number][] = [];
          for (const [sid, n] of c.pop) {
            const s = world.species.get(sid)!;
            if (s.ownerId === viewerId) mine.push([sid, n]);
            else byOwner[s.ownerId] += n;
          }
          mine.sort((a, b) => (ownIdx.get(a[0]) ?? 0) - (ownIdx.get(b[0]) ?? 0));
          for (const [sid, n] of mine) {
            const i = ownIdx.get(sid) ?? 0;
            segs.push({ key: sid, h: n / cap, bg: ownSpeciesPattern(i, ownSpeciesColor(i)) });
          }
          byOwner.forEach((n, pid) => n > 0 && segs.push({ key: `p${pid}`, h: n / cap, bg: PLAYER_COLORS[pid] }));
        }
        if (view === 'all') {
          // 総合：左上の三角＝気温、右下の三角＝湿度、下部の横棒＝構成比
          const tc = tempColor(c.temp, cfg.WORLD_MAX);
          const hc = humColor(c.humidity, cfg.WORLD_MAX);
          body = (
            <div
              class={`split ${commons ? 'commons' : ''}`}
              style={{ background: `linear-gradient(135deg, ${tc} calc(50% - 0.6px), rgba(15,23,42,.45) 50%, ${hc} calc(50% + 0.6px))` }}
            >
              <span class="t">{Math.round(c.temp)}</span>
              <span class="h">{Math.round(c.humidity)}</span>
              <div class="hbar">
                {segs.map((s) => (
                  <div key={s.key} style={{ width: `${s.h * 100}%`, background: s.bg }} />
                ))}
              </div>
            </div>
          );
        } else if (view === 'comp') {
          body = (
            <div class="stack">
              {segs.map((s) => (
                <div key={s.key} style={{ height: `${s.h * 100}%`, background: s.bg }} />
              ))}
            </div>
          );
        } else {
          const v = view === 'temp' ? c.temp : c.humidity;
          const inRange =
            view === 'temp' ? c.temp >= cfg.BASE_T_MIN && c.temp <= cfg.BASE_T_MAX : c.humidity >= cfg.BASE_H_MIN && c.humidity <= cfg.BASE_H_MAX;
          const total = cellTotal(c);
          body = (
            <div
              class={`env ${inRange ? 'in-range' : ''}`}
              style={{ background: view === 'temp' ? tempColor(v, cfg.WORLD_MAX) : humColor(v, cfg.WORLD_MAX) }}
            >
              <span>{Math.round(v)}</span>
              {total > 0 && <i class="popbar" style={{ width: `${(total / cap) * 100}%` }} />}
            </div>
          );
        }
        return (
          <div key={`${c.x},${c.y}`} class={`cell ${view === 'comp' && commons ? 'commons' : ''}`} data-xy={`${c.x},${c.y}`}>
            {body}
            {q ? <b class="queued">+{q}</b> : null}
          </div>
        );
      })}
    </div>
  );
}
