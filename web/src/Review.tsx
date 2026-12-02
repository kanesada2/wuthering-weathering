import { useEffect, useRef, useState } from 'preact/hooks';
import { snapshotAt, type History, type Snapshot, type World } from '../../core';
import { PLAYER_COLORS, PLAYER_COLORS_SOFT, humColor, tempColor } from './colors';
import { abilityText, playerName } from './modals';
import { play } from './sound';

type MapView = 'comp' | 'temp' | 'hum';
/** ドロップを数える期間：直前N日、または開始から */
type DropWindow = number | 'all';

/** ticks（昇順）のうち tick 以前で最も新しい位置 */
function indexAt(ticks: number[], tick: number) {
  let lo = 0;
  let hi = ticks.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ticks[mid] <= tick) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** 終了画面の「振り返り」：推移グラフ2つ＋転機の一覧＋マップ再生（カーソルを共有） */
export function Review({ world, history }: { world: World; history: History }) {
  const cfg = world.cfg;
  const end = world.tick;
  const [cursor, setCursor] = useState(end);
  const [view, setView] = useState<MapView>('comp');
  const [playing, setPlaying] = useState(false);
  const [win, setWin] = useState<DropWindow>(history.snapshotEvery);
  const [selCell, setSelCell] = useState<number | null>(null);
  const [selSpecies, setSelSpecies] = useState<string | null>(null);
  const cursorRef = useRef(cursor);
  cursorRef.current = cursor;

  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => {
      const next = Math.min(end, cursorRef.current + history.snapshotEvery);
      setCursor(next);
      if (next >= end) setPlaying(false);
    }, 70);
    return () => clearInterval(id);
  }, [playing]);

  const seek = (t: number) => {
    setPlaying(false);
    // マップの記録点にそろえ、グラフ・マップ・ドロップ一覧の日付を一致させる
    const e = history.snapshotEvery;
    const c = Math.max(0, Math.min(end, Math.round(t)));
    setCursor(c >= end ? end : Math.floor(c / e) * e);
  };
  const togglePlay = () => {
    play('click');
    if (!playing && cursor >= end) setCursor(0);
    setPlaying(!playing);
  };

  const names = world.players.map((p) => playerName(world, p.id));
  const winner = world.winner;
  const holdStart = winner !== null ? Math.max(0, end - cfg.WIN_HOLD_TICKS + 1) : null;

  // 転機：大きく失ったリセット（上位）と、勝者が最後の維持を始めた日
  const bigResets = [...history.resets]
    .filter((r) => r.lost >= Math.max(10, cfg.WIN_HOLD_TICKS * 0.05))
    .sort((a, b) => b.lost - a.lost)
    .slice(0, 6);
  const turns: { tick: number; pid: number; text: string }[] = bigResets.map((r) => ({
    tick: r.tick,
    pid: r.playerId,
    text: `${names[r.playerId]}の進化種が目標を割り、維持 ${r.lost} 日がリセット`,
  }));
  if (winner !== null && holdStart !== null)
    turns.push({ tick: holdStart, pid: winner, text: `${names[winner]}が目標を越え、勝利までの維持を開始` });
  turns.sort((a, b) => a.tick - b.tick);

  const i = indexAt(history.ticks, cursor);
  const evoMax = Math.max(cfg.WIN_THRESHOLD * 1.15, ...history.evo.map((r) => Math.max(...r)) ) * 1.04;
  const cellsN = cfg.GRID_SIZE * cfg.GRID_SIZE;

  // マップ再生：その日のマップと、期間内のドロップ
  const snap = snapshotAt(history, cursor);
  const from = win === 'all' ? -1 : snap.tick - win;
  const size = cfg.GRID_SIZE;
  const inWindow = history.drops.filter((d) => d.tick > from && d.tick <= snap.tick);
  const droppedCells = new Map<number, Set<number>>();
  for (const d of inWindow) {
    const k = d.y * size + d.x;
    if (!droppedCells.has(k)) droppedCells.set(k, new Set());
    droppedCells.get(k)!.add(d.playerId);
  }
  // 株ごとにまとめる（セルを選んでいればそのセルだけ）
  const rowsById = new Map<
    string,
    { speciesId: string; playerId: number; count: number; times: number; cells: Set<number>; first: number; last: number }
  >();
  for (const d of inWindow) {
    const k = d.y * size + d.x;
    if (selCell !== null && k !== selCell) continue;
    let r = rowsById.get(d.speciesId);
    if (!r) rowsById.set(d.speciesId, (r = { speciesId: d.speciesId, playerId: d.playerId, count: 0, times: 0, cells: new Set(), first: d.tick, last: d.tick }));
    r.count += d.count;
    r.times++;
    r.cells.add(k);
    r.last = d.tick;
  }
  const dropRows = [...rowsById.values()].sort((a, b) => a.playerId - b.playerId || b.count - a.count);
  const hiCells = new Set<number>();
  if (selSpecies !== null) for (const d of inWindow) if (d.speciesId === selSpecies) hiCells.add(d.y * size + d.x);

  return (
    <div class="review">
      <Chart
        title="進化種の総数"
        ticks={history.ticks}
        series={history.evo}
        names={names}
        yMax={evoMax}
        end={end}
        cursor={cursor}
        onSeek={seek}
        threshold={cfg.WIN_THRESHOLD}
        band={holdStart !== null ? [holdStart, end] : null}
        markers={history.resets.map((r) => ({ tick: r.tick, pid: r.playerId, big: bigResets.includes(r) }))}
      />
      <Readout names={names} values={history.evo[i]} highlight={(v) => v >= cfg.WIN_THRESHOLD} />
      <p class="small muted chart-note">破線＝目標 {cfg.WIN_THRESHOLD}、▼＝維持のリセット、緑の帯＝勝者が勝利を決めた維持期間。</p>

      <Chart
        title={`住めるセル数（自分の進化種が適合するセル / ${cellsN}）`}
        ticks={history.ticks}
        series={history.habitable}
        names={names}
        yMax={cellsN}
        end={end}
        cursor={cursor}
        onSeek={seek}
        threshold={null}
        band={holdStart !== null ? [holdStart, end] : null}
        markers={[]}
      />
      <Readout names={names} values={history.habitable[i]} />
      <p class="small muted chart-note">
        開拓が通ると増え、妨害が通ると減る。グラフをなぞると下のマップがその日に移る。
      </p>

      {turns.length > 0 && (
        <>
          <h3>転機</h3>
          <ul class="turns">
            {turns.map((t) => (
              <li key={`${t.tick}-${t.pid}-${t.text}`}>
                <button class={cursor === t.tick ? 'on' : ''} onClick={() => (play('click'), seek(t.tick))}>
                  <i class="dot" style={{ background: PLAYER_COLORS[t.pid] }} />
                  <b>Day {t.tick}</b>
                  <span>{t.text}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      <h3>マップ再生</h3>
      <div class="replay-controls">
        <button class="icon" aria-label={playing ? '停止' : '再生'} onClick={togglePlay}>
          {playing ? '❚❚' : '▶'}
        </button>
        <input
          type="range"
          min={0}
          max={end}
          step={1}
          value={cursor}
          aria-label="日付"
          onInput={(e) => seek(Number((e.target as HTMLInputElement).value))}
        />
        <span class="replay-day">Day {cursor}</span>
      </div>
      <div class="tabs small-tabs">
        {(
          [
            ['comp', '構成比'],
            ['temp', '気温'],
            ['hum', '湿度'],
          ] as const
        ).map(([k, label]) => (
          <button key={k} class={view === k ? 'on' : ''} onClick={() => (play('tab'), setView(k))}>
            {label}
          </button>
        ))}
      </div>
      <div class="chips">
        <span class="small muted">ドロップ</span>
        {([history.snapshotEvery, 100, 'all'] as DropWindow[]).map((w) => (
          <button key={String(w)} class={win === w ? 'on' : ''} onClick={() => (play('click'), setWin(w))}>
            {w === 'all' ? '開始から' : `直前${w}日`}
          </button>
        ))}
      </div>
      <ReplayMap
        world={world}
        snap={snap}
        view={view}
        dropped={droppedCells}
        selCell={selCell}
        hiCells={hiCells}
        onSelect={(k) => (play('click'), setSelCell(selCell === k ? null : k))}
      />
      <p class="small muted chart-note">
        {view === 'comp' ? '濃い色＝進化種、薄い色＝それ以外。' : '白枠＝基本の範囲内。'}
        右上の点＝期間内にその色のプレイヤーがドロップしたセル。セルをタップすると詳細。
      </p>
      {selCell !== null && (
        <CellInfo world={world} snap={snap} k={selCell} names={names} onClose={() => (play('click'), setSelCell(null))} />
      )}
      <h4 class="drops-title">
        {selCell !== null ? `このセルへのドロップ` : 'ドロップした株'}
        <span class="muted small">
          {' '}
          Day {Math.max(0, from + 1)}〜{snap.tick}
        </span>
      </h4>
      {dropRows.length === 0 ? (
        <p class="small muted">この期間のドロップはありません。</p>
      ) : (
        <ul class="drop-list">
          {dropRows.map((r) => {
            const sp = world.species.get(r.speciesId)!;
            return (
              <li key={r.speciesId}>
                <button
                  class={selSpecies === r.speciesId ? 'on' : ''}
                  onClick={() => (play('click'), setSelSpecies(selSpecies === r.speciesId ? null : r.speciesId))}
                >
                  <span class="drop-head">
                    <i class="dot" style={{ background: PLAYER_COLORS[r.playerId] }} />
                    {names[r.playerId]}
                    <b>{sp.name}</b>
                    <span class="drop-count">
                      {r.count}匹{selCell === null ? `・${r.cells.size}セル` : ''}・{r.times}回
                    </span>
                  </span>
                  <span class="small muted">
                    {abilityText(sp)} ・ Day {r.first}
                    {r.last !== r.first ? `〜${r.last}` : ''}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {selSpecies !== null && dropRows.some((r) => r.speciesId === selSpecies) && (
        <p class="small muted chart-note">選んだ株を落としたセルを、マップ上で枠囲みしています。</p>
      )}
    </div>
  );
}

// ---------------- 推移グラフ ----------------
const W = 340;
const H = 150;
const PAD = { l: 34, r: 46, t: 10, b: 20 };

function Chart(props: {
  title: string;
  ticks: number[];
  series: number[][];
  names: string[];
  yMax: number;
  end: number;
  cursor: number;
  onSeek: (t: number) => void;
  threshold: number | null;
  band: [number, number] | null;
  markers: { tick: number; pid: number; big: boolean }[];
}) {
  const { ticks, series, yMax, end } = props;
  const svgRef = useRef<SVGSVGElement>(null);
  const dragging = useRef(false);
  const pw = W - PAD.l - PAD.r;
  const ph = H - PAD.t - PAD.b;
  const xs = (t: number) => PAD.l + (end > 0 ? (t / end) * pw : 0);
  const ys = (v: number) => PAD.t + ph - (v / yMax) * ph;
  const nP = series[0]?.length ?? 0;

  const seekFrom = (e: PointerEvent) => {
    const svg = svgRef.current;
    if (!svg) return;
    const r = svg.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W;
    props.onSeek(((x - PAD.l) / pw) * end);
  };

  const paths = Array.from({ length: nP }, (_, p) =>
    ticks.map((t, k) => `${k ? 'L' : 'M'}${xs(t).toFixed(1)},${ys(series[k][p]).toFixed(1)}`).join(''),
  );

  // 線の右端に名前を直接書く（重なりは上下に押し広げる）
  const last = series[series.length - 1] ?? [];
  const labels = Array.from({ length: nP }, (_, p) => ({ p, y: ys(last[p] ?? 0) })).sort((a, b) => a.y - b.y);
  for (let k = 1; k < labels.length; k++) if (labels[k].y - labels[k - 1].y < 11) labels[k].y = labels[k - 1].y + 11;
  const overflow = (labels[labels.length - 1]?.y ?? 0) - (PAD.t + ph + 4);
  if (overflow > 0) labels.forEach((l) => (l.y -= overflow));

  // 目盛りはきりのよい値（1・2・5 × 10^n）で2〜4本
  const raw = yMax / 3;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 5, 10].map((m) => m * mag).find((v) => v >= raw)!;
  const yTicks: number[] = [];
  for (let v = 0; v <= yMax; v += step)
    if (props.threshold === null || Math.abs(ys(v) - ys(props.threshold)) > 10) yTicks.push(v);
  const xTicks = [0, Math.round(end / 2), end];

  return (
    <figure class="chart">
      <figcaption>{props.title}</figcaption>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={props.title}
        onPointerDown={(e) => {
          dragging.current = true;
          (e.currentTarget as SVGSVGElement).setPointerCapture(e.pointerId);
          seekFrom(e);
        }}
        onPointerMove={(e) => dragging.current && seekFrom(e)}
        onPointerUp={() => (dragging.current = false)}
        onPointerCancel={() => (dragging.current = false)}
      >
        {props.band && (
          <g>
            <rect class="band" x={xs(props.band[0])} y={PAD.t} width={Math.max(1, xs(props.band[1]) - xs(props.band[0]))} height={ph} />
          </g>
        )}
        {yTicks.map((v) => (
          <g key={`y${v}`}>
            <line class="grid-line" x1={PAD.l} x2={PAD.l + pw} y1={ys(v)} y2={ys(v)} />
            <text class="axis" x={PAD.l - 4} y={ys(v) + 3} text-anchor="end">
              {v}
            </text>
          </g>
        ))}
        {xTicks.map((t, k) => (
          <text key={`x${k}`} class="axis" x={xs(t)} y={H - 6} text-anchor={k === 0 ? 'start' : k === 2 ? 'end' : 'middle'}>
            Day {t}
          </text>
        ))}
        {props.threshold !== null && (
          <g>
            <line class="threshold" x1={PAD.l} x2={PAD.l + pw} y1={ys(props.threshold)} y2={ys(props.threshold)} />
            <text class="axis" x={PAD.l - 4} y={ys(props.threshold) + 3} text-anchor="end">
              {props.threshold}
            </text>
          </g>
        )}
        {paths.map((d, p) => (
          <path key={p} d={d} fill="none" stroke={PLAYER_COLORS[p]} stroke-width={2} stroke-linejoin="round" stroke-linecap="round" />
        ))}
        {props.markers.map((m, k) => {
          const v = series[indexAt(ticks, m.tick - 1)]?.[m.pid] ?? 0;
          const x = xs(m.tick);
          const y = ys(v) - 6;
          const s = m.big ? 5 : 3.5;
          return (
            <path
              key={k}
              class="marker"
              d={`M${x - s},${y - s}L${x + s},${y - s}L${x},${y + s * 0.6}Z`}
              fill={PLAYER_COLORS[m.pid]}
            />
          );
        })}
        <line class="cursor" x1={xs(props.cursor)} x2={xs(props.cursor)} y1={PAD.t} y2={PAD.t + ph} />
        {labels.map((l) => (
          <text key={l.p} class="series-label" x={PAD.l + pw + 4} y={l.y + 3}>
            {props.names[l.p]}
          </text>
        ))}
        {/* 操作しやすいよう、プロット全体を当たり判定にする */}
        <rect x={0} y={0} width={W} height={H} fill="transparent" />
      </svg>
    </figure>
  );
}

/** カーソル位置の値（凡例を兼ねる） */
function Readout(props: { names: string[]; values: number[]; highlight?: (v: number) => boolean }) {
  return (
    <div class="readout">
      {props.values.map((v, p) => (
        <span key={p} class={props.highlight?.(v) ? 'ok' : ''}>
          <i class="dot" style={{ background: PLAYER_COLORS[p] }} />
          {props.names[p]} <b>{Math.round(v)}</b>
        </span>
      ))}
    </div>
  );
}

// ---------------- マップ再生 ----------------
function ReplayMap(props: {
  world: World;
  snap: Snapshot;
  view: MapView;
  dropped: Map<number, Set<number>>;
  selCell: number | null;
  hiCells: Set<number>;
  onSelect: (k: number) => void;
}) {
  const { world, snap, view } = props;
  const cfg = world.cfg;
  const size = cfg.GRID_SIZE;
  const cap = cfg.CELL_CAPACITY;
  return (
    <div class="replay-grid" style={{ gridTemplateColumns: `repeat(${size}, 1fr)` }}>
      {Array.from(snap.temp, (_, k) => {
        const nP = world.players.length;
        const temp = snap.temp[k];
        const humidity = snap.humidity[k];
        const pop = Array.from({ length: nP }, (_, p) => snap.pop[k * nP + p]);
        const evo = Array.from({ length: nP }, (_, p) => snap.evo[k * nP + p]);
        const inT = temp >= cfg.BASE_T_MIN && temp <= cfg.BASE_T_MAX;
        const inH = humidity >= cfg.BASE_H_MIN && humidity <= cfg.BASE_H_MAX;
        let body;
        if (view === 'comp') {
          body = (
            <div class={`r-stack ${inT && inH ? 'commons' : ''}`}>
              {pop.map((n, p) =>
                n > 0 ? (
                  <div key={p} class="r-owner" style={{ height: `${(n / cap) * 100}%` }}>
                    {n - evo[p] > 0 && <div style={{ flex: n - evo[p], background: PLAYER_COLORS_SOFT[p], opacity: 0.55 }} />}
                    {evo[p] > 0 && <div style={{ flex: evo[p], background: PLAYER_COLORS[p] }} />}
                  </div>
                ) : null,
              )}
            </div>
          );
        } else {
          const v = view === 'temp' ? temp : humidity;
          const inRange = view === 'temp' ? inT : inH;
          body = (
            <div
              class={`r-env ${inRange ? 'in-range' : ''}`}
              style={{ background: view === 'temp' ? tempColor(v, cfg.WORLD_MAX) : humColor(v, cfg.WORLD_MAX) }}
            >
              {Math.round(v)}
            </div>
          );
        }
        const ds = props.dropped.get(k);
        const cls = `r-cell ${props.selCell === k ? 'sel' : ''} ${props.hiCells.has(k) ? 'hi' : ''}`;
        return (
          <div key={k} class={cls} onClick={() => props.onSelect(k)}>
            {body}
            {ds && (
              <span class="r-drops">
                {[...ds].map((p) => (
                  <i key={p} style={{ background: PLAYER_COLORS[p] }} />
                ))}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** 選んだセルのその日の状態 */
function CellInfo(props: { world: World; snap: Snapshot; k: number; names: string[]; onClose: () => void }) {
  const { world, snap, k } = props;
  const size = world.cfg.GRID_SIZE;
  const nP = world.players.length;
  const rows = world.players
    .map((p) => ({ p: p.id, n: snap.pop[k * nP + p.id], e: snap.evo[k * nP + p.id] }))
    .filter((r) => r.n > 0);
  const total = rows.reduce((a, r) => a + r.n, 0);
  return (
    <div class="cell-info">
      <div class="cell-info-head">
        <b>
          セル ({(k % size) + 1}, {Math.floor(k / size) + 1})
        </b>
        <span class="small">
          気温 {Math.round(snap.temp[k])}・湿度 {Math.round(snap.humidity[k])}・{total}/{world.cfg.CELL_CAPACITY}匹
        </span>
        <button class="x" aria-label="選択を解除" onClick={props.onClose}>
          ×
        </button>
      </div>
      {rows.length === 0 ? (
        <span class="small muted">誰も住んでいない</span>
      ) : (
        <div class="readout">
          {rows.map((r) => (
            <span key={r.p}>
              <i class="dot" style={{ background: PLAYER_COLORS[r.p] }} />
              {props.names[r.p]} <b>{r.n}</b>（進化 {r.e}）
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
