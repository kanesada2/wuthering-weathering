import type { ComponentChildren } from 'preact';
import { useRef, useState } from 'preact/hooks';
import {
  ABILITY_KEYS,
  ABILITY_LABELS,
  budgetMax,
  budgetUsed,
  cellTotal,
  changeFee,
  currentSpecies,
  emitThresholds,
  habitableRange,
  isCommons,
  maxDropAt,
  unitCost,
  zeroAbilities,
  type Abilities,
  type History,
  type Species,
  type World,
} from '../../core';
import { NPC_TYPE_LABEL, npcState } from '../../npc';
import { PLAYER_COLORS, ownSpeciesColor } from './colors';
import { ownSpeciesIndex } from './Grid';
import { Review } from './Review';
import { play } from './sound';

export function playerName(world: World, id: number, _spectate?: boolean) {
  const p = world.players[id];
  if (p.isHuman) return 'あなた';
  return `NPC${world.players.filter((q) => !q.isHuman).indexOf(p) + 1}`;
}

export function abilityText(s: Pick<Species, 'abilities' | 'evolution'>) {
  const parts = ABILITY_KEYS.filter((k) => s.abilities[k] > 0).map((k) => `${ABILITY_LABELS[k]}${s.abilities[k]}`);
  if (s.evolution) parts.unshift('進化');
  return parts.length ? parts.join(' / ') : '能力なし';
}

const fmt = (v: number) => (Math.round(v * 10) / 10).toString();
const pts = (v: number) => Math.floor(v).toLocaleString();

export function Modal(props: { title: string; onClose?: () => void; children: ComponentChildren; wide?: boolean }) {
  // 背景で押し始めて背景で離したときだけ閉じる。
  // スマホではセルのタップで開いた直後に届く click が背景に当たり、すぐ閉じてしまうため
  const downOnBackdrop = useRef(false);
  return (
    <div
      class="overlay"
      onPointerDown={(e) => (downOnBackdrop.current = e.target === e.currentTarget)}
      onClick={(e) => {
        if (downOnBackdrop.current && e.target === e.currentTarget) props.onClose?.();
        downOnBackdrop.current = false;
      }}
    >
      <div class={`sheet ${props.wide ? 'wide' : ''}`}>
        <header>
          <h2>{props.title}</h2>
          {props.onClose && (
            <button class="x" aria-label="閉じる" onClick={props.onClose}>
              ×
            </button>
          )}
        </header>
        <div class="sheet-body">{props.children}</div>
      </div>
    </div>
  );
}

function NumberPicker(props: { value: number; min: number; max: number; onChange: (v: number) => void; presets?: [string, number][] }) {
  const { value, min, max, onChange } = props;
  const set = (v: number) => {
    play('click');
    onChange(Math.max(min, Math.min(max, v)));
  };
  return (
    <div class="picker">
      <div class="picker-row">
        <button onClick={() => set(value - 10)} disabled={value <= min}>
          −10
        </button>
        <button onClick={() => set(value - 1)} disabled={value <= min}>
          −
        </button>
        <output>{value}</output>
        <button onClick={() => set(value + 1)} disabled={value >= max}>
          ＋
        </button>
        <button onClick={() => set(value + 10)} disabled={value >= max}>
          ＋10
        </button>
      </div>
      <input type="range" min={min} max={max} value={value} onInput={(e) => onChange(Number((e.target as HTMLInputElement).value))} />
      {props.presets && (
        <div class="presets">
          {props.presets.map(([label, v]) => (
            <button key={label} onClick={() => set(v)}>
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------- ドロップ ----------------
export function DropModal(props: { world: World; playerId: number; x: number; y: number; onDrop: (n: number) => void; onClose: () => void }) {
  const { world, playerId, x, y } = props;
  const max = maxDropAt(world, playerId, x, y);
  const [n, setN] = useState(max);
  const s = currentSpecies(world, playerId)!;
  const c = world.cells[y][x];
  const fit = fitsText(world, s, c);
  return (
    <Modal title={`(${x + 1}, ${y + 1}) に落とす`} onClose={props.onClose}>
      <p class="muted">
        {s.name}（スポイト残り {world.players[playerId].dropper.count} 匹）・気温 {fmt(c.temp)} / 湿度 {fmt(c.humidity)}
      </p>
      {!fit && <p class="warn">⚠ この種はこのセルの環境に適合しません。落とすと減っていきます。</p>}
      {max <= 0 ? (
        <p class="warn">このセルには空きがありません。</p>
      ) : (
        <>
          <NumberPicker
            value={n}
            min={1}
            max={max}
            onChange={setN}
            presets={[
              ['1', 1],
              ['¼', Math.max(1, Math.round(max / 4))],
              ['½', Math.max(1, Math.round(max / 2))],
              ['最大', max],
            ]}
          />
          <p class="muted small">上限 {max}（次のティックの空きの予測とスポイトの残数の小さい方）</p>
          <button class="primary big" onClick={() => props.onDrop(n)}>
            {n} 匹を落とす
          </button>
        </>
      )}
    </Modal>
  );
}

function fitsText(world: World, s: Species, c: { temp: number; humidity: number }) {
  const r = habitableRange(s.abilities, world.cfg);
  return c.temp >= r.tMin && c.temp <= r.tMax && c.humidity >= r.hMin && c.humidity <= r.hMax;
}

// ---------------- セルの詳細 ----------------
export function CellModal(props: { world: World; x: number; y: number; viewerId: number | null; reveal: boolean; onClose: () => void }) {
  const { world, x, y, viewerId, reveal } = props;
  const c = world.cells[y][x];
  const cfg = world.cfg;
  const total = cellTotal(c);
  const ownIdx = viewerId !== null ? ownSpeciesIndex(world, viewerId) : new Map();
  const mine: [Species, number][] = [];
  const others = world.players.map(() => 0);
  const all: [Species, number][] = [];
  for (const [sid, n] of c.pop) {
    const s = world.species.get(sid)!;
    all.push([s, n]);
    if (s.ownerId === viewerId) mine.push([s, n]);
    else others[s.ownerId] += n;
  }
  return (
    <Modal title={`セル (${x + 1}, ${y + 1})`} onClose={props.onClose}>
      <table class="kv">
        <tbody>
          <tr>
            <th>気温</th>
            <td>
              {fmt(c.temp)} <span class="muted">（基準 {fmt(c.baseTemp)}）</span>
            </td>
          </tr>
          <tr>
            <th>湿度</th>
            <td>
              {fmt(c.humidity)} <span class="muted">（基準 {fmt(c.baseHumidity)}）</span>
            </td>
          </tr>
          <tr>
            <th>区分</th>
            <td>
              {isCommons(c.temp, c.humidity, cfg) ? '好適地（基本の範囲内）' : '基本の範囲外'}
              {world.reached[y][x] ? ' ・ 環境の影響あり' : ''}
            </td>
          </tr>
          <tr>
            <th>個体数</th>
            <td>
              {total} / {cfg.CELL_CAPACITY}
            </td>
          </tr>
        </tbody>
      </table>
      <h3>居住構成</h3>
      {total === 0 && <p class="muted">誰もいません</p>}
      <ul class="pop-list">
        {reveal
          ? all
              .sort((a, b) => a[0].ownerId - b[0].ownerId || b[1] - a[1])
              .map(([s, n]) => (
                <li key={s.id}>
                  <i class="sw" style={{ background: PLAYER_COLORS[s.ownerId] }} />
                  <div>
                    <b>{s.name}</b> <span class="muted">{playerName(world, s.ownerId, true)}</span>
                    <div class="small muted">{abilityText(s)}</div>
                  </div>
                  <span class="n">{n}</span>
                </li>
              ))
          : [
              ...mine.map(([s, n]) => (
                <li key={s.id}>
                  <i class="sw" style={{ background: ownSpeciesColor(ownIdx.get(s.id) ?? 0) }} />
                  <div>
                    <b>{s.name}</b>
                    <div class="small muted">
                      {abilityText(s)} {fitsText(world, s, c) ? '' : '・不適合'}
                    </div>
                  </div>
                  <span class="n">{n}</span>
                </li>
              )),
              ...others.map((n, pid) =>
                n > 0 ? (
                  <li key={`p${pid}`}>
                    <i class="sw" style={{ background: PLAYER_COLORS[pid] }} />
                    <div>
                      <b>{playerName(world, pid, false)}</b>
                      <div class="small muted">能力は不明（挙動から推理しよう）</div>
                    </div>
                    <span class="n">{n}</span>
                  </li>
                ) : null,
              ),
            ]}
      </ul>
    </Modal>
  );
}

// ---------------- 種（新規作成・履歴） ----------------
export function SpeciesModal(props: {
  world: World;
  playerId: number;
  onCreate: (name: string, a: Abilities, evo: boolean) => string | null;
  onSelect: (id: string) => string | null;
  onClose: () => void;
}) {
  const { world, playerId } = props;
  const cfg = world.cfg;
  const L = cfg.LEVEL_MAX;
  const p = world.players[playerId];
  const cur = currentSpecies(world, playerId);
  const [tab, setTab] = useState<'new' | 'history'>(p.speciesHistory.length ? 'history' : 'new');
  const [name, setName] = useState('');
  const [ab, setAb] = useState<Abilities>(cur ? { ...cur.abilities } : zeroAbilities());
  const [evo, setEvo] = useState(cur ? cur.evolution : true);
  const [confirm, setConfirm] = useState<null | { text: string; run: () => void }>(null);
  const [error, setError] = useState<string | null>(null);
  const used = budgetUsed(ab, evo, cfg);
  const maxB = budgetMax(cfg);
  const over = used > maxB + 1e-9;
  const fee = changeFee(cur, { abilities: ab, evolution: evo }, cfg);
  const unit = unitCost(ab, evo, cfg);
  const leftover = p.dropper.count;
  const r = habitableRange(ab, cfg);
  const thr = emitThresholds(ab, cfg);
  const emits = (
    [
      ['heat', '気温', thr.tMax, 'まで上げる', ab.tolHot],
      ['cool', '気温', thr.tMin, 'まで下げる', ab.tolCold],
      ['wet', '湿度', thr.hMax, 'まで上げる', ab.tolWet],
      ['dry', '湿度', thr.hMin, 'まで下げる', ab.tolDry],
    ] as const
  ).filter(([k]) => ab[k] > 0);

  const guard = (fee: number, run: () => void) => {
    if (leftover > 0 || fee > 0) {
      play('open');
      const lines = [];
      if (fee > 0) lines.push(`変更料 ${fee} pt を支払います。`);
      if (leftover > 0) lines.push(`スポイトの残り ${leftover} 匹は消えます（返金なし）。`);
      setConfirm({ text: lines.join('\n'), run });
    } else run();
  };
  const doRun = (f: () => string | null) => {
    const e = f();
    if (e) {
      play('error');
      setError(e);
      setConfirm(null);
    }
  };

  const setLv = (k: keyof Abilities, v: number) => {
    play('click');
    setAb({ ...ab, [k]: Math.max(0, Math.min(L, v)) });
  };

  if (confirm)
    return (
      <Modal title="持ち替えの確認" onClose={() => setConfirm(null)}>
        <p style={{ whiteSpace: 'pre-line' }}>{confirm.text}</p>
        <div class="row">
          <button onClick={() => (play('close'), setConfirm(null))}>やめる</button>
          <button class="primary" onClick={confirm.run}>
            持ち替える
          </button>
        </div>
      </Modal>
    );

  return (
    <Modal title="種" onClose={props.onClose} wide>
      <div class="tabs small-tabs">
        <button class={tab === 'new' ? 'on' : ''} onClick={() => (play('tab'), setTab('new'))}>
          新規作成
        </button>
        <button class={tab === 'history' ? 'on' : ''} onClick={() => (play('tab'), setTab('history'))}>
          履歴（{p.speciesHistory.length}）
        </button>
      </div>
      {error && <p class="warn">{error}</p>}
      {tab === 'new' ? (
        <div class="create">
          <input class="name" placeholder="種の名前" maxLength={16} value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} />
          <label class="evo">
            <input type="checkbox" checked={evo} onChange={(e) => (play('click'), setEvo((e.target as HTMLInputElement).checked))} />
            <span>
              <b>進化</b>（勝利判定の対象・予算 {cfg.EVOLUTION_COST_MULT * L} を消費）
            </span>
          </label>
          <div class="abilities">
            {ABILITY_KEYS.map((k) => (
              <div class="ab" key={k}>
                <span class="ab-name">{ABILITY_LABELS[k]}</span>
                <button onClick={() => setLv(k, ab[k] - 1)} disabled={ab[k] <= 0}>
                  −
                </button>
                <span class="pips">
                  {Array.from({ length: L }, (_, i) => (
                    <i key={i} class={i < ab[k] ? 'on' : ''} onClick={() => setLv(k, ab[k] === i + 1 ? i : i + 1)} />
                  ))}
                </span>
                <button onClick={() => setLv(k, ab[k] + 1)} disabled={ab[k] >= L}>
                  ＋
                </button>
                <span class="lv">{ab[k]}</span>
              </div>
            ))}
          </div>
          <div class="budget">
            <div class="budget-bar">
              <i style={{ width: `${Math.min(100, (used / maxB) * 100)}%` }} class={over ? 'over' : ''} />
            </div>
            <span class={over ? 'warn' : ''}>
              予算 {used} / {maxB}（残り {fmt(maxB - used)}）
            </span>
          </div>
          <table class="kv small">
            <tbody>
              <tr>
                <th>住める範囲</th>
                <td>
                  気温 {fmt(r.tMin)}〜{fmt(r.tMax)} / 湿度 {fmt(r.hMin)}〜{fmt(r.hMax)}
                </td>
              </tr>
              {emits.length > 0 && (
                <tr>
                  <th>環境変化</th>
                  <td>
                    {emits.map(([k, axis, v, verb, tol]) => (
                      <div key={k}>
                        {axis}を {fmt(v)} {verb}
                        {ab[k] > tol && <span class="warn">（耐性を越える → 自滅）</span>}
                      </div>
                    ))}
                  </td>
                </tr>
              )}
              <tr>
                <th>1匹あたり</th>
                <td>{unit} pt</td>
              </tr>
              {cfg.CHANGE_FEE_PER_LEVEL > 0 ? (
                <tr>
                  <th>変更料</th>
                  <td>
                    {fee} pt <span class="muted">（所持 {pts(p.points)} pt）</span>
                  </td>
                </tr>
              ) : (
                <tr>
                  <th>所持</th>
                  <td>{pts(p.points)} pt</td>
                </tr>
              )}
            </tbody>
          </table>
          <button
            class="primary big"
            disabled={over || fee > p.points}
            onClick={() => guard(fee, () => doRun(() => props.onCreate(name, ab, evo)))}
          >
            作成して持ち替える
          </button>
        </div>
      ) : (
        <ul class="history">
          {p.speciesHistory.length === 0 && <p class="muted">まだ種を作っていません</p>}
          {p.speciesHistory.map((s) => {
            const isCur = cur?.id === s.id;
            const f = isCur ? 0 : changeFee(cur, s, cfg);
            const idx = ownSpeciesIndex(world, playerId).get(s.id) ?? 0;
            return (
              <li key={s.id} class={isCur ? 'cur' : ''}>
                <button
                  disabled={isCur || f > p.points}
                  onClick={() => guard(f, () => doRun(() => props.onSelect(s.id)))}
                >
                  <i class="sw" style={{ background: ownSpeciesColor(idx) }} />
                  <div>
                    <b>{s.name}</b>
                    <div class="small muted">{abilityText(s)}</div>
                  </div>
                  <div class="fee">
                    {isCur ? '使用中' : f > 0 ? `変更料 ${f}` : '持ち替え'}
                    <div class="small muted">{unitCost(s.abilities, s.evolution, cfg)} pt/匹</div>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Modal>
  );
}

// ---------------- スポイト ----------------
export function DropperModal(props: { world: World; playerId: number; onBuy: (n: number) => void; onClose: () => void; onOpenSpecies: () => void }) {
  const { world, playerId } = props;
  const p = world.players[playerId];
  const s = currentSpecies(world, playerId);
  const [n, setN] = useState(20);
  if (!s)
    return (
      <Modal title="スポイト" onClose={props.onClose}>
        <p>まず種を作って持ち替えましょう。</p>
        <button class="primary big" onClick={props.onOpenSpecies}>
          種を作る
        </button>
      </Modal>
    );
  const unit = unitCost(s.abilities, s.evolution, world.cfg);
  const max = Math.floor(p.points / unit);
  return (
    <Modal title="スポイトに入れる" onClose={props.onClose}>
      <p>
        <b>{s.name}</b> <span class="muted">（{abilityText(s)}）</span>
      </p>
      <p class="muted">
        いまの残り {p.dropper.count} 匹 ・ 1匹 {unit} pt ・ 所持 {pts(p.points)} pt
      </p>
      {max <= 0 ? (
        <p class="warn">ポイントが足りません。繁殖でポイントを貯めましょう。</p>
      ) : (
        <>
          <NumberPicker
            value={Math.max(1, Math.min(n, max))}
            min={1}
            max={max}
            onChange={setN}
            presets={[
              ['10', Math.min(10, max)],
              ['30', Math.min(30, max)],
              ['100', Math.min(100, max)],
              ['最大', max],
            ]}
          />
          <button class="primary big" onClick={() => props.onBuy(Math.max(1, Math.min(n, max)))}>
            {Math.max(1, Math.min(n, max))} 匹を {Math.max(1, Math.min(n, max)) * unit} pt で入れる
          </button>
        </>
      )}
    </Modal>
  );
}

// ---------------- 終了画面 ----------------
export function EndModal(props: {
  world: World;
  history: History;
  spectate: boolean;
  onAgain: () => void;
  onTitle: () => void;
  onClose: () => void;
}) {
  const { world, spectate } = props;
  const [tab, setTab] = useState<'review' | 'species'>('review');
  const w = world.winner!;
  const human = world.players.find((p) => p.isHuman);
  const title = spectate ? `${playerName(world, w, true)} の勝利` : human && human.id === w ? '勝利！' : '敗北…';
  return (
    <Modal title={title} wide onClose={props.onClose}>
      <p>
        Day {world.tick} ・ 勝者：
        <b style={{ color: PLAYER_COLORS[w] }}>
          {playerName(world, w, spectate)}
          {world.players[w].npc ? `（${NPC_TYPE_LABEL[npcState(world.players[w]).type]}）` : ''}
        </b>
      </p>
      <div class="tabs small-tabs">
        <button class={tab === 'review' ? 'on' : ''} onClick={() => (play('tab'), setTab('review'))}>
          振り返り
        </button>
        <button class={tab === 'species' ? 'on' : ''} onClick={() => (play('tab'), setTab('species'))}>
          全プレイヤーの種
        </button>
      </div>
      {tab === 'review' && <Review world={world} history={props.history} />}
      {tab === 'species' && world.players.map((p) => (
        <div key={p.id} class="reveal">
          <h4 style={{ color: PLAYER_COLORS[p.id] }}>
            {playerName(world, p.id, spectate)} {p.npc ? <span class="muted">{NPC_TYPE_LABEL[npcState(p).type]}</span> : null}
            {p.id === w ? ' 👑' : ''}
          </h4>
          <ul class="small">
            {p.speciesHistory.length === 0 && <li class="muted">なし</li>}
            {p.speciesHistory.map((s) => (
              <li key={s.id}>
                <b>{s.name}</b> — {abilityText(s)}
              </li>
            ))}
          </ul>
        </div>
      ))}
      <div class="row">
        <button onClick={props.onTitle}>タイトルへ</button>
        <button class="primary" onClick={props.onAgain}>
          もう一度
        </button>
      </div>
    </Modal>
  );
}
