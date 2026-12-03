# Wuthering Weathering

仕様は [spec.md](spec.md)。

```sh
npm install
npm run dev        # ブラウザ版（ゲーム本体・観戦モード）
npm test           # core / npc のテスト（Vitest）
npm run sim -- --trials 100 --seed 1 --types random --config my.json --out sim-out
npm run build      # dist/games/weathering/ に静的サイトを出力
npm run deploy     # ビルドして Cloudflare Workers へデプロイ（https://create.budou.farm/games/weathering/）
```

- `core/` データモデル・マップ生成・ティック処理・勝利判定・設定（DOM非依存・決定的）
- `npc/` 性格の型・重み・雛形・候補の点数化・雑音つきの観察、`createGame` / `advance`
- `sim/` 高速シミュレータ（JSON: `summary.json`, `trials.json` / CSV: `trials.csv`）
- `web/` Vite + Preact。効果音は WebAudio で合成（音声ファイルなし）

## パラメータの上書き

- シミュレータ：`--config path.json`（`{"WIN_THRESHOLD": 2500}` のような部分JSON）
- ブラウザ：`dist/games/weathering/config.json`（開発時は `web/public/config.json`）を置くと読み込む

## 観戦での再生

シミュレータの試行は `?mode=watch&seed=<seed>`（型を指定した場合は `&types=terraformer,saboteur,random,rusher`）で同じ展開を再生できる。

## 仕様からの調整点

- 仮の初期値のうち `WIN_THRESHOLD` 400→2000、`WIN_HOLD_TICKS` 150→300、`SPREAD_WEIGHT` 0.05→0.01、`POINTS_PER_BIRTH` 1→0.1 に変更（仮値では全試合が約160ティックで終わったため）。
- 追加パラメータ
  - `BIRTH_RATE`（0.3）：繁殖の候補1匹あたりの最大出生数。仕様の「空きを候補に比例して埋める」を、候補数を上限に埋める形で解釈。
  - `EMIT_STOP_AT_THRESHOLD`（1）：環境変化は、そのレベルで決まるしきい値（目標値）へ引っ張る（耐性と同じ式。高温化 lv → `BASE_T_MAX + (WORLD_MAX−BASE_T_MAX)×lv/L`）。届いた全種と基準値の目標値を強さ（個体数×段階×`EMIT_PER_UNIT`×距離の重み）で平均した値へ、強さの合計の割合ずつ近づく（綱引き）。レベルは強さと目標値の両方に効く。耐性 ≧ 環境変化なら住める範囲で居座り、耐性 < 環境変化なら住めない所まで変えて自滅する（自滅開拓）。
  - `EMIT_PER_UNIT` は 0.0001（引っ張り方式での強さ。100匹 lv10 で毎ティック残りの10%）。
  - NPCの開拓・妨害の雛形は「環境変化 0.5L＋耐性 L」（しきい値 80/20 で釣り合う）。自滅開拓は「環境変化 L＋逆方向の耐性 0.5L」。
  - `REGRESSION_RATE_REACHED`（0）：影響が届いているセルの回帰率。0 で仕様の字義どおり。
  - 繁殖の端数はセルごとに累積する（死亡と同じ扱い）。切り捨てだと満員のセル1つから隣へ伝播できない。
  - `CHANGE_FEE_PER_LEVEL` は 0（変更料なし）。新株を自由に作ってシェアを競う方針。
  - 繁殖 `BIRTH_RATE` 0.075・伝播 `SPREAD_WEIGHT` 0.001・回帰は全セル一律 0.005。
- NPCは型ごとの雛形に加え、全型が「隙間狙いの新株」を検討する。空きのあるセルのうち自分の進化種が住めない場所を見回し、ちょうど住める最小限の耐性（＋余裕1段階）を持つ進化種を設計して候補に加える。
  - NPC用：`NPC_PREDICT_SHIFT`, `NPC_MIN_DROP`, `NPC_MAX_DROP`, `NPC_NICHE_MIN_FREE`, `NPC_NICHE_MAX_DESIGNS`, `NPC_HABITAT_RADIUS`, `NPC_HABITAT_WEIGHT`, `INCOME_POOR_POINTS`, `INCOME_K`。
- 終了画面に「振り返り」タブを追加（`core/history.ts` で記録）。進化種の総数の推移（目標線・維持リセットの印・勝者の維持期間）、自分の進化種が住めるセル数の推移、転機の一覧、日付スライダーによるマップ再生（構成比・気温・湿度、直前のドロップ位置）。推移は5日ごと、マップは10日ごとに記録する。
