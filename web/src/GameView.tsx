import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  createHistory,
  createSpecies,
  currentSpecies,
  evolutionCounts,
  fillDropper,
  queueDrop,
  recordHistory,
  selectSpecies,
  type Abilities,
  type Config,
  type World,
} from '../../core';
import { advance, createGame, NPC_TYPE_LABEL, npcState, type NpcType } from '../../npc';
import { PLAYER_COLORS, ownSpeciesColor } from './colors';
import { Grid, ownSpeciesIndex, type ViewMode } from './Grid';
import { CellModal, DropModal, DropperModal, EndModal, SpeciesModal, playerName } from './modals';
import { isMuted, play, setMuted } from './sound';

export type GameMode = 'play' | 'watch';

type ModalState =
  | { kind: 'drop'; x: number; y: number }
  | { kind: 'cell'; x: number; y: number }
  | { kind: 'species' }
  | { kind: 'dropper' }
  | { kind: 'end' }
  | { kind: 'help' };

const SPEEDS = [1, 2, 4, 0] as const; // 0 = 最大
type Speed = (typeof SPEEDS)[number];

export function GameView(props: {
  mode: GameMode;
  seed: number;
  cfg: Config;
  types?: (NpcType | null)[];
  onTitle: () => void;
  onAgain: (seed?: number) => void;
}) {
  const { mode, seed, cfg } = props;
  const watch = mode === 'watch';
  const world = useMemo<World>(() => createGame({ seed, cfg, human: !watch, types: props.types }), [seed, cfg, watch]);
  // 終了画面の振り返り用の記録
  const history = useMemo(() => createHistory(world), [world]);
  const human = watch ? null : 0;
  const [, setVer] = useState(0);
  const rerender = () => setVer((v) => v + 1);
  const [paused, setPaused] = useState(false);
  const [modal, setModal] = useState<ModalState | null>(watch ? null : { kind: 'help' });
  const [view, setView] = useState<ViewMode>('all');
  const [speed, setSpeed] = useState<Speed>(1);
  const [muted, setMutedState] = useState(isMuted());
  const [toast, setToast] = useState<{ text: string; id: number } | null>(null);
  const prevProgress = useRef<number[]>(world.players.map(() => 0));

  const showToast = (text: string) => setToast({ text, id: Date.now() + Math.random() });
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2200);
    return () => clearTimeout(t);
  }, [toast]);

  // ---- ティック後の出来事 → 効果音・通知 ----
  const handleEvents = () => {
    const ev = world.lastEvents;
    if (!watch) {
      if (ev.dropsApplied.some((d) => d.playerId !== human)) play('npcDrop');
      if (ev.holdResets.some((r) => r.playerId === human)) {
        play('reset');
        showToast('進化種が目標を割り、維持がリセットされた');
      }
      const ref = ev.refunds.find((r) => r.playerId === human);
      if (ref) {
        play('refund');
        showToast(`入りきらなかった ${ref.count} 匹がスポイトに戻った`);
      }
    }
    world.players.forEach((p, i) => {
      const prog = p.holdTicks / cfg.WIN_HOLD_TICKS;
      const before = prevProgress.current[i];
      if (!watch) {
        if (p.id === human) {
          if (Math.floor(prog * 4) > Math.floor(before * 4) && prog > 0) play('rise');
        } else {
          for (const th of [0.5, 0.8]) {
            if (before < th && prog >= th) {
              play('threat');
              showToast(`${playerName(world, p.id)} の勝利バーが ${Math.round(th * 100)}% を超えた！`);
            }
          }
        }
      }
      prevProgress.current[i] = prog;
    });
    if (world.winner !== null) {
      play(watch || world.winner === human ? 'win' : 'lose');
      setModal({ kind: 'end' });
    }
  };

  const step = () => {
    advance(world);
    recordHistory(world, history);
    handleEvents();
  };

  // ---- ゲームループ（モーダル表示中・ポーズ中・終了後は止まる） ----
  const stopped = paused || modal !== null || world.winner !== null;
  useEffect(() => {
    if (stopped) return;
    if (speed === 0) {
      let raf = 0;
      const loop = () => {
        const t0 = performance.now();
        while (performance.now() - t0 < 12 && world.winner === null) step();
        rerender();
        if (world.winner === null) raf = requestAnimationFrame(loop);
      };
      raf = requestAnimationFrame(loop);
      return () => cancelAnimationFrame(raf);
    }
    const id = setInterval(() => {
      step();
      rerender();
    }, cfg.TICK_MS / speed);
    return () => clearInterval(id);
  }, [stopped, speed, world]);

  // タブを離れたら自動でポーズ
  useEffect(() => {
    const onVis = () => document.hidden && setPaused(true);
    document.addEventListener('visibilitychange', onVis);
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !(e.target instanceof HTMLInputElement)) {
        e.preventDefault();
        togglePause();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('keydown', onKey);
    };
  });

  const togglePause = () => {
    play(paused ? 'resume' : 'pause');
    setPaused(!paused);
  };
  const open = (m: ModalState) => {
    play('open');
    setModal(m);
  };
  const close = () => {
    play('close');
    setModal(null);
  };

  // ---- 人間の操作 ----
  const player = human !== null ? world.players[human] : null;
  const onTap = (x: number, y: number) => {
    if (!player) return open({ kind: 'cell', x, y });
    if (player.dropper.count > 0) return open({ kind: 'drop', x, y });
    play('error');
    showToast(player.dropper.speciesId ? 'スポイトが空です。下のボタンで補充しよう' : 'まず下の「種」ボタンで種を作ろう');
  };
  const doDrop = (x: number, y: number, n: number) => {
    const r = queueDrop(world, human!, x, y, n);
    if (!r.ok) {
      play('error');
      showToast(r.error);
      return;
    }
    play('drop');
    setModal(null);
  };
  const doCreate = (name: string, a: Abilities, evo: boolean) => {
    const r = createSpecies(world, human!, name, a, evo);
    if (!r.ok) return r.error;
    return doSelect(r.value.id, true);
  };
  const doSelect = (id: string, created = false) => {
    const r = selectSpecies(world, human!, id);
    if (!r.ok) return r.error;
    play(created ? 'create' : 'swap');
    const s = world.species.get(id)!;
    showToast(`「${s.name}」に持ち替えた${r.value.fee ? `（変更料 ${r.value.fee} pt）` : ''}`);
    setModal({ kind: 'dropper' });
    return null;
  };
  const doBuy = (n: number) => {
    const r = fillDropper(world, human!, n);
    if (!r.ok) {
      play('error');
      showToast(r.error);
      return;
    }
    play('buy');
    showToast(`${n} 匹をスポイトに入れた（−${r.value} pt）。セルをタップして落とそう`);
    setModal(null);
  };

  const evo = evolutionCounts(world);
  const cur = player ? currentSpecies(world, player.id) : null;
  const curIdx = cur && player ? ownSpeciesIndex(world, player.id).get(cur.id) ?? 0 : 0;

  return (
    <div class="app">
      <header class="top">
        <div class="top-row">
          <span class="day">Day {world.tick}</span>
          {player && <span class="points">{Math.floor(player.points).toLocaleString()} pt</span>}
          {watch && <span class="muted small">seed {seed}</span>}
          <span class="spacer" />
          <button
            class="icon"
            aria-label={muted ? '音を出す' : '消音'}
            onClick={() => {
              setMuted(!muted);
              setMutedState(!muted);
              if (muted) play('click');
            }}
          >
            {muted ? '🔇' : '🔊'}
          </button>
          <button class="icon" aria-label="タイトルへ" onClick={() => (play('click'), props.onTitle())}>
            ⌂
          </button>
          <button class={`icon pause ${paused ? 'on' : ''}`} aria-label={paused ? '再開' : 'ポーズ'} onClick={togglePause}>
            {paused ? '▶' : '❚❚'}
          </button>
        </div>
        <div class="bars">
          {world.players.map((p) => (
            <div class="bar" key={p.id}>
              <div class="bar-label">
                <i class="dot" style={{ background: PLAYER_COLORS[p.id] }} />
                {playerName(world, p.id)}
                {watch && p.npc ? <div class="bar-type muted">{NPC_TYPE_LABEL[npcState(p).type]}</div> : null}
              </div>
              <div class="bar-track">
                <div class="bar-fill" style={{ width: `${(p.holdTicks / cfg.WIN_HOLD_TICKS) * 100}%`, background: PLAYER_COLORS[p.id] }} />
              </div>
              {(p.id === human || watch) && (
                <div class={`bar-sub ${evo[p.id] >= cfg.WIN_THRESHOLD ? 'ok' : ''}`}>
                  進化 {evo[p.id]}/{cfg.WIN_THRESHOLD}
                  {watch && <div>{Math.floor(p.points)} pt</div>}
                </div>
              )}
            </div>
          ))}
        </div>
      </header>

      <nav class="tabs">
        {(
          [
            ['all', '総合'],
            ['comp', '構成比'],
            ['temp', '気温'],
            ['hum', '湿度'],
          ] as const
        ).map(([k, label]) => (
          <button key={k} class={view === k ? 'on' : ''} onClick={() => (play('tab'), setView(k))}>
            {label}
          </button>
        ))}
      </nav>

      {view === 'all' && (
        <div class="legend">
          <span>
            <i class="lg-split" />
            左上＝気温・右下＝湿度
          </span>
          <span>
            <i class="lg-bar" />
            下の棒＝構成比
          </span>
          <span>
            <i class="lg-commons" />
            好適地
          </span>
        </div>
      )}
      <main class="board">
        <Grid world={world} view={view} viewerId={human} onTap={onTap} onLongPress={(x, y) => open({ kind: 'cell', x, y })} />
        {paused && <div class="paused-badge">一時停止中{player ? '（ドロップは再開後に反映）' : ''}</div>}
        {toast && (
          <div class="toast" key={toast.id}>
            {toast.text}
          </div>
        )}
      </main>

      {world.winner !== null ? (
        // 決着後：結果のモーダルを閉じて盤面を眺め、いつでも開き直せる
        <footer class="controls ended">
          <button class="primary" onClick={() => open({ kind: 'end' })}>
            結果を見る
          </button>
          <button onClick={() => (play('click'), props.onAgain())}>{watch ? '新しい試合' : 'もう一度'}</button>
        </footer>
      ) : player ? (
        <footer class="controls">
          <button class="species-btn" onClick={() => open({ kind: 'species' })}>
            <i class="sw" style={{ background: cur ? ownSpeciesColor(curIdx) : '#475569' }} />
            <span>
              <small>種</small>
              <b>{cur ? cur.name : '種を作る'}</b>
            </span>
          </button>
          <button class={`dropper-btn ${player.dropper.count > 0 ? 'full' : ''}`} onClick={() => open({ kind: 'dropper' })}>
            <span class="dropper-icon">💧</span>
            <span>
              <small>スポイト</small>
              <b>{player.dropper.count} 匹</b>
            </span>
          </button>
        </footer>
      ) : (
        <footer class="controls watch">
          <span class="muted small">速度</span>
          {SPEEDS.map((s) => (
            <button key={s} class={speed === s ? 'on' : ''} onClick={() => (play('click'), setSpeed(s))}>
              {s === 0 ? '最大' : `${s}×`}
            </button>
          ))}
          <button onClick={() => (play('click'), props.onAgain())}>新しい試合</button>
        </footer>
      )}

      {modal?.kind === 'help' && (
        <HelpModal
          cfg={cfg}
          onClose={() => {
            play('resume');
            setModal(null);
          }}
        />
      )}
      {modal?.kind === 'drop' && player && (
        <DropModal world={world} playerId={player.id} x={modal.x} y={modal.y} onDrop={(n) => doDrop(modal.x, modal.y, n)} onClose={close} />
      )}
      {modal?.kind === 'cell' && <CellModal world={world} x={modal.x} y={modal.y} viewerId={human} reveal={watch} onClose={close} />}
      {modal?.kind === 'species' && player && (
        <SpeciesModal world={world} playerId={player.id} onCreate={doCreate} onSelect={(id) => doSelect(id)} onClose={close} />
      )}
      {modal?.kind === 'dropper' && player && (
        <DropperModal world={world} playerId={player.id} onBuy={doBuy} onClose={close} onOpenSpecies={() => open({ kind: 'species' })} />
      )}
      {modal?.kind === 'end' && (
        <EndModal
          world={world}
          history={history}
          spectate={watch}
          onAgain={() => (play('click'), props.onAgain())}
          onTitle={() => (play('click'), props.onTitle())}
          onClose={close}
        />
      )}
    </div>
  );
}

function HelpModal(props: { cfg: Config; onClose: () => void }) {
  const { cfg } = props;
  return (
    <div class="overlay">
      <div class="sheet">
        <header>
          <h2>遊び方</h2>
        </header>
        <div class="sheet-body help">
          <p>
            <b>進化</b>を持つ自分の種を、マップ全体で <b>{cfg.WIN_THRESHOLD}</b> 匹以上 <b>{cfg.WIN_HOLD_TICKS}</b> 日連続で保てば勝ち。
          </p>
          <ol>
            <li>「種」ボタンで能力を振って種を作る（予算内で耐性・環境変化・進化）。</li>
            <li>「スポイト」でポイントを払ってアメーバを入れる。</li>
            <li>セルを<b>タップ</b>して落とす。<b>長押し</b>でセルの詳細。</li>
          </ol>
          <p class="small muted">
            気温・湿度が基本の範囲（{cfg.BASE_T_MIN}〜{cfg.BASE_T_MAX}）を外れたセルには耐性がないと住めません。
            高温化などの能力を持つ種は周りの環境を書き換えます。開拓で住処を広げ、相手の勝利種を妨害しよう。
            相手の能力は見えません。挙動から推理しよう。
          </p>
          <button class="primary big" onClick={props.onClose}>
            はじめる
          </button>
        </div>
      </div>
    </div>
  );
}
