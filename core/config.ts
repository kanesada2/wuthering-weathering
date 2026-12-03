/** すべての調整用パラメータ。値は仮置き（spec.md「設定パラメータ一覧」）。 */
export const DEFAULT_CONFIG = {
  GRID_SIZE: 10,
  WORLD_MAX: 100,
  BASE_T_MIN: 40,
  BASE_T_MAX: 60,
  BASE_H_MIN: 40,
  BASE_H_MAX: 60,
  COMMONS_RATIO: 0.3,
  COMMONS_TOLERANCE: 0.05,
  NOISE_SCALE: 0.35,
  LEVEL_MAX: 10,
  BUDGET_MULT: 1.5,
  EVOLUTION_COST_MULT: 0.5,
  CELL_CAPACITY: 100,
  TICK_MS: 200,
  DEATH_RATE: 0.05,
  OUT_OF_RANGE_DECAY: 0.2,
  SPREAD_WEIGHT: 0.001, // 仕様の仮値 0.05 から調整
  /** 繁殖の候補1匹あたりの最大出生数（仕様に明記なし。1＝候補数ぶんまで空きを埋める） */
  BIRTH_RATE: 0.075,
  /** 環境変化の引き手の強さ（1匹・1段階あたり）。毎ティック、目標値の強さ付き平均へ強さの合計の割合だけ近づく */
  EMIT_PER_UNIT: 0.0001,
  EMIT_RADIUS: 2,
  /** 影響のないセルの基準値への回帰率 */
  REGRESSION_RATE: 0.005,
  /** 影響が届いているセルの回帰率。REGRESSION_RATE と同じ値で全セル平等。0 で仕様どおり「影響が届いたセルは回帰しない」 */
  REGRESSION_RATE_REACHED: 0.005,
  /**
   * 1 なら環境変化は、その能力のレベルで決まるしきい値（目標値）へ引っ張る（耐性と同じ式。高温化 lv → BASE_T_MAX + (WORLD_MAX−BASE_T_MAX)×lv/L）。
   * 耐性 ≧ 環境変化なら耐性の内側で止まって釣り合い、耐性 < 環境変化なら耐性を越えて押し続けて自滅する。0 なら目標値は 0 / WORLD_MAX。
   */
  EMIT_STOP_AT_THRESHOLD: 1,
  BASE_COST_PER_UNIT: 1,
  COST_PER_LEVEL: 1,
  /** 変更料の差分1段階あたりのポイント。0 で変更料なし（新株を自由に作ってシェアを競う） */
  CHANGE_FEE_PER_LEVEL: 0,
  POINTS_PER_BIRTH: 0.1, // 仕様の仮値 1 から調整（ポイントは小数で保持し、表示は切り捨て）
  INITIAL_POINTS: 300,
  WIN_THRESHOLD: 2000, // 仕様の仮値 400 から調整（好適地の分け前 ≒ 750 を上回る水準）
  WIN_HOLD_TICKS: 300, // 仕様の仮値 150 から調整
  NPC_INTERVAL_MIN: 10,
  NPC_INTERVAL_MAX: 40,
  NPC_SOFTMAX_TEMP: 0.2,
  THREAT_K: 2,
  DEFEND_K: 2,
  /** 所持ポイントがこれ未満だと収入の倍率が上がる */
  INCOME_POOR_POINTS: 300,
  INCOME_K: 1,
  /** NPCが候補評価で想定する、開拓種1体分（段階L）の環境の移動量 */
  NPC_PREDICT_SHIFT: 30,
  /** NPCが1回のドロップで落とす最小・最大数 */
  NPC_MIN_DROP: 5,
  NPC_MAX_DROP: 40,
  /** 隙間狙いの新株を設計する種にするセルの、空きの割合の下限 */
  NPC_NICHE_MIN_FREE: 0.2,
  /** 1回の検討で作る隙間狙いの新株の設計数の上限 */
  NPC_NICHE_MAX_DESIGNS: 24,
  /** 勝利種の候補を評価するとき、周囲の住める空きを見る距離と重み */
  NPC_HABITAT_RADIUS: 3,
  NPC_HABITAT_WEIGHT: 0.05,
  NOISE_INITIAL: 4,
  EVO_MISREAD_INITIAL: 0.4,
  NOISE_DECAY_TICKS: 100,
  SIM_MAX_TICKS: 20000,
};

export type Config = typeof DEFAULT_CONFIG;

export function makeConfig(overrides: Partial<Config> = {}): Config {
  const cfg = { ...DEFAULT_CONFIG };
  for (const [k, v] of Object.entries(overrides)) {
    if (k in cfg && typeof v === 'number') (cfg as Record<string, number>)[k] = v;
  }
  return cfg;
}
