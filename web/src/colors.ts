export const PLAYER_COLORS = ['#3b82f6', '#ef4444', '#f59e0b', '#10b981'];
export const PLAYER_COLORS_SOFT = ['#93c5fd', '#fca5a5', '#fcd34d', '#6ee7b7'];

/** 自分の種ごとの濃淡（作成順） */
export function ownSpeciesColor(index: number): string {
  const ls = [52, 72, 38, 62, 30, 82];
  return `hsl(217 85% ${ls[index % ls.length]}%)`;
}
/** 種ごとの模様（濃淡に加えて区別しやすくする） */
export function ownSpeciesPattern(index: number, color: string): string {
  const k = Math.floor(index / 6) % 3;
  if (k === 0) return color;
  if (k === 1) return `repeating-linear-gradient(45deg, ${color} 0 3px, rgba(255,255,255,.35) 3px 5px)`;
  return `radial-gradient(rgba(255,255,255,.45) 1px, ${color} 1.5px) 0 0/5px 5px`;
}

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}
function mix(c1: number[], c2: number[], t: number) {
  return `rgb(${Math.round(lerp(c1[0], c2[0], t))},${Math.round(lerp(c1[1], c2[1], t))},${Math.round(lerp(c1[2], c2[2], t))})`;
}

/** 気温：寒色→中間→暖色 */
export function tempColor(v: number, max: number) {
  const t = v / max;
  const cold = [37, 99, 235];
  const mid = [226, 232, 240];
  const hot = [220, 38, 38];
  return t < 0.5 ? mix(cold, mid, t / 0.5) : mix(mid, hot, (t - 0.5) / 0.5);
}

/** 湿度：乾燥（砂色）→中間→湿潤（青緑） */
export function humColor(v: number, max: number) {
  const t = v / max;
  const dry = [180, 120, 50];
  const mid = [226, 232, 240];
  const wet = [13, 148, 136];
  return t < 0.5 ? mix(dry, mid, t / 0.5) : mix(mid, wet, (t - 0.5) / 0.5);
}
