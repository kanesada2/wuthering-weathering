import { useEffect, useState } from 'preact/hooks';
import { makeConfig, type Config } from '../../core';
import { NPC_TYPES, NPC_TYPE_LABEL, type NpcType } from '../../npc';
import { GameView, type GameMode } from './GameView';
import { HowToModal } from './HowTo';
import { play, unlockAudio } from './sound';

type Screen = { kind: 'title' } | { kind: GameMode; seed: number; types?: (NpcType | null)[] };

const randomSeed = () => Math.floor(Math.random() * 1_000_000);

function parseTypes(s: string | null): (NpcType | null)[] | undefined {
  if (!s) return undefined;
  return s.split(',').map((t) => (NPC_TYPES.includes(t as NpcType) ? (t as NpcType) : null));
}

function initialScreen(): Screen {
  const q = new URLSearchParams(location.search);
  const mode = q.get('mode');
  const seed = q.get('seed');
  if (mode === 'watch' || mode === 'play')
    return { kind: mode, seed: seed ? Number(seed) : randomSeed(), types: parseTypes(q.get('types')) };
  return { kind: 'title' };
}

function syncUrl(s: Screen) {
  const q = new URLSearchParams();
  if (s.kind !== 'title') {
    q.set('mode', s.kind);
    if (s.kind === 'watch') {
      q.set('seed', String(s.seed));
      if (s.types) q.set('types', s.types.map((t) => t ?? 'random').join(','));
    }
  }
  const qs = q.toString();
  history.replaceState(null, '', qs ? `?${qs}` : location.pathname);
}

export function App() {
  const [cfg, setCfg] = useState<Config | null>(null);
  const [screen, setScreen] = useState<Screen>(initialScreen);

  // 任意の config.json（同じ階層）でパラメータを上書きできる
  useEffect(() => {
    fetch('./config.json')
      .then((r) => (r.ok ? r.json() : {}))
      .catch(() => ({}))
      .then((o) => setCfg(makeConfig(o && typeof o === 'object' ? o : {})));
  }, []);
  useEffect(() => syncUrl(screen), [screen]);

  if (!cfg) return <div class="loading">…</div>;
  if (screen.kind === 'title') return <Title cfg={cfg} onStart={(s) => (unlockAudio(), play('create'), setScreen(s))} />;
  return (
    <GameView
      key={`${screen.kind}-${screen.seed}`}
      mode={screen.kind}
      seed={screen.seed}
      types={screen.types}
      cfg={cfg}
      onTitle={() => setScreen({ kind: 'title' })}
      onAgain={(seed) => setScreen({ ...screen, seed: seed ?? randomSeed() })}
    />
  );
}

function Title(props: { cfg: Config; onStart: (s: Screen) => void }) {
  const [howto, setHowto] = useState(false);
  const [seed, setSeed] = useState('');
  const [types, setTypes] = useState<(NpcType | null)[]>([null, null, null, null]);
  const [showWatch, setShowWatch] = useState(false);
  return (
    <div class="title" onPointerDown={unlockAudio}>
      <div class="title-art" aria-hidden="true">
        {Array.from({ length: 36 }, (_, i) => (
          <i key={i} style={{ animationDelay: `${(i * 0.37) % 3}s`, background: ['#3b82f6', '#ef4444', '#f59e0b', '#10b981'][(i * 7) % 4] }} />
        ))}
      </div>
      <h1>
        Wuthering
        <br />
        Weathering
      </h1>
      <p class="tagline">気温と湿度を書き換え、進化するアメーバで大地を制せ。</p>
      <div class="title-buttons">
        <button class="primary big" onClick={() => props.onStart({ kind: 'play', seed: randomSeed() })}>
          ゲーム開始
        </button>
        <button class="big" onClick={() => (unlockAudio(), play('open'), setHowto(true))}>
          あそびかた
        </button>
        <button class="big" onClick={() => (play('click'), setShowWatch(!showWatch))}>
          観戦
        </button>
      </div>
      {showWatch && (
        <div class="watch-setup">
          <label>
            シード
            <input inputMode="numeric" placeholder="ランダム" value={seed} onInput={(e) => setSeed((e.target as HTMLInputElement).value)} />
          </label>
          {types.map((t, i) => (
            <label key={i}>
              NPC{i + 1}
              <select
                value={t ?? 'random'}
                onChange={(e) => {
                  const v = (e.target as HTMLSelectElement).value;
                  const next = [...types];
                  next[i] = v === 'random' ? null : (v as NpcType);
                  setTypes(next);
                }}
              >
                <option value="random">ランダム</option>
                {NPC_TYPES.map((k) => (
                  <option key={k} value={k}>
                    {NPC_TYPE_LABEL[k]}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <button
            class="primary"
            onClick={() =>
              props.onStart({
                kind: 'watch',
                seed: seed.trim() ? Number(seed) : randomSeed(),
                types: types.some((t) => t) ? types : undefined,
              })
            }
          >
            観戦をはじめる
          </button>
          <p class="small muted">シミュレータの試行は、同じシードと型を指定すると同じ展開で再生できます。</p>
        </div>
      )}
      {howto && (
        <HowToModal
          cfg={props.cfg}
          onClose={() => {
            play('close');
            setHowto(false);
          }}
        />
      )}
    </div>
  );
}
