/**
 * 効果音。音声ファイルを使わず WebAudio でその場で合成する（配信サイズ0・ライセンス不要）。
 */
export type SoundName =
  | 'click'
  | 'open'
  | 'close'
  | 'drop'
  | 'npcDrop'
  | 'buy'
  | 'create'
  | 'swap'
  | 'pause'
  | 'resume'
  | 'error'
  | 'refund'
  | 'reset'
  | 'rise'
  | 'threat'
  | 'win'
  | 'lose'
  | 'tab';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let muted = (() => {
  try {
    return localStorage.getItem('ww-muted') === '1';
  } catch {
    return false;
  }
})();
const lastPlayed = new Map<SoundName, number>();

function ac(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!ctx) {
    const C = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!C) return null;
    ctx = new C();
    master = ctx.createGain();
    master.gain.value = 0.5;
    master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

/** 最初のユーザー操作で AudioContext を起こす（モバイルの自動再生制限対策） */
export function unlockAudio() {
  ac();
}

export function isMuted() {
  return muted;
}
export function setMuted(m: boolean) {
  muted = m;
  try {
    localStorage.setItem('ww-muted', m ? '1' : '0');
  } catch {
    /* noop */
  }
}

type ToneOpts = {
  type?: OscillatorType;
  freq: number;
  to?: number;
  start?: number;
  dur: number;
  vol?: number;
  attack?: number;
};

function tone(c: AudioContext, o: ToneOpts) {
  const t0 = c.currentTime + (o.start ?? 0);
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = o.type ?? 'sine';
  osc.frequency.setValueAtTime(o.freq, t0);
  if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t0 + o.dur);
  const v = o.vol ?? 0.3;
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(v, t0 + (o.attack ?? 0.008));
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + o.dur);
  osc.connect(g).connect(master!);
  osc.start(t0);
  osc.stop(t0 + o.dur + 0.05);
}

function noise(c: AudioContext, o: { start?: number; dur: number; vol?: number; freq?: number; q?: number; to?: number }) {
  const t0 = c.currentTime + (o.start ?? 0);
  const len = Math.ceil(c.sampleRate * o.dur);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const src = c.createBufferSource();
  src.buffer = buf;
  const f = c.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.setValueAtTime(o.freq ?? 1200, t0);
  if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, t0 + o.dur);
  f.Q.value = o.q ?? 1;
  const g = c.createGain();
  g.gain.setValueAtTime(o.vol ?? 0.3, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + o.dur);
  src.connect(f).connect(g).connect(master!);
  src.start(t0);
}

const MIN_GAP: Partial<Record<SoundName, number>> = { npcDrop: 120, click: 30, threat: 1500, reset: 300 };

export function play(name: SoundName) {
  if (muted) return;
  const c = ac();
  if (!c || !master) return;
  const now = performance.now();
  const gap = MIN_GAP[name] ?? 40;
  if (now - (lastPlayed.get(name) ?? -1e9) < gap) return;
  lastPlayed.set(name, now);

  switch (name) {
    case 'click':
      tone(c, { type: 'triangle', freq: 880, to: 660, dur: 0.05, vol: 0.12 });
      break;
    case 'tab':
      tone(c, { type: 'triangle', freq: 600, to: 900, dur: 0.06, vol: 0.12 });
      break;
    case 'open':
      tone(c, { type: 'sine', freq: 420, to: 720, dur: 0.12, vol: 0.15 });
      break;
    case 'close':
      tone(c, { type: 'sine', freq: 640, to: 380, dur: 0.1, vol: 0.12 });
      break;
    case 'drop': {
      // ぷるんと落ちる水滴
      tone(c, { type: 'sine', freq: 900, to: 180, dur: 0.18, vol: 0.35 });
      tone(c, { type: 'sine', freq: 320, to: 520, start: 0.09, dur: 0.12, vol: 0.18 });
      noise(c, { dur: 0.08, vol: 0.06, freq: 2500, q: 2 });
      break;
    }
    case 'npcDrop':
      tone(c, { type: 'sine', freq: 520, to: 200, dur: 0.1, vol: 0.06 });
      break;
    case 'buy':
      // チャリン
      tone(c, { type: 'square', freq: 988, dur: 0.08, vol: 0.08 });
      tone(c, { type: 'square', freq: 1319, start: 0.07, dur: 0.22, vol: 0.08 });
      break;
    case 'create':
      // 生まれる：上昇アルペジオ
      [523, 659, 784, 1047].forEach((f, i) => tone(c, { type: 'triangle', freq: f, start: i * 0.07, dur: 0.25, vol: 0.16 }));
      tone(c, { type: 'sine', freq: 200, to: 400, dur: 0.35, vol: 0.12 });
      break;
    case 'swap':
      noise(c, { dur: 0.22, vol: 0.15, freq: 400, to: 3000, q: 3 });
      tone(c, { type: 'sine', freq: 300, to: 600, dur: 0.18, vol: 0.12 });
      break;
    case 'pause':
      tone(c, { type: 'triangle', freq: 660, dur: 0.08, vol: 0.15 });
      tone(c, { type: 'triangle', freq: 440, start: 0.08, dur: 0.12, vol: 0.15 });
      break;
    case 'resume':
      tone(c, { type: 'triangle', freq: 440, dur: 0.08, vol: 0.15 });
      tone(c, { type: 'triangle', freq: 660, start: 0.08, dur: 0.12, vol: 0.15 });
      break;
    case 'error':
      tone(c, { type: 'sawtooth', freq: 160, dur: 0.12, vol: 0.12 });
      tone(c, { type: 'sawtooth', freq: 120, start: 0.12, dur: 0.18, vol: 0.12 });
      break;
    case 'refund':
      tone(c, { type: 'sine', freq: 500, to: 800, dur: 0.12, vol: 0.12 });
      break;
    case 'reset':
      // 維持がリセット：しぼむ音
      tone(c, { type: 'sawtooth', freq: 440, to: 110, dur: 0.5, vol: 0.12 });
      tone(c, { type: 'sine', freq: 330, to: 80, dur: 0.5, vol: 0.15 });
      break;
    case 'rise':
      tone(c, { type: 'triangle', freq: 660, to: 990, dur: 0.18, vol: 0.14 });
      tone(c, { type: 'triangle', freq: 990, start: 0.12, dur: 0.2, vol: 0.12 });
      break;
    case 'threat':
      // 相手の勝利が近い：警報
      [0, 0.2].forEach((s) => tone(c, { type: 'square', freq: 740, to: 560, start: s, dur: 0.16, vol: 0.07 }));
      break;
    case 'win': {
      const seq = [523, 659, 784, 1047, 784, 1047, 1319];
      seq.forEach((f, i) => tone(c, { type: 'triangle', freq: f, start: i * 0.11, dur: i === seq.length - 1 ? 0.8 : 0.16, vol: 0.18 }));
      seq.forEach((f, i) => tone(c, { type: 'sine', freq: f / 2, start: i * 0.11, dur: 0.16, vol: 0.1 }));
      break;
    }
    case 'lose':
      [392, 370, 349, 262].forEach((f, i) =>
        tone(c, { type: 'triangle', freq: f, start: i * 0.25, dur: i === 3 ? 0.9 : 0.24, vol: 0.16 }),
      );
      break;
  }
}
