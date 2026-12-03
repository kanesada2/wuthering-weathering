import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { Config } from '../../core';
import { Modal } from './modals';
import { play } from './sound';

type Page = { title: string; img?: string; alt?: string; body: ComponentChildren };

function pages(cfg: Config): Page[] {
  const L = cfg.LEVEL_MAX;
  const budget = cfg.BUDGET_MULT * L;
  const evo = cfg.EVOLUTION_COST_MULT * L;
  return [
    {
      title: '目的',
      img: 'howto/bars.jpg',
      alt: '4人分の勝利バー',
      body: (
        <>
          <p>
            <b>進化</b>を持つ自分の種を、マップ全体で <b>{cfg.WIN_THRESHOLD}</b> 匹以上、<b>{cfg.WIN_HOLD_TICKS}</b> 日連続で保てば勝ちです。
          </p>
          <p>
            画面上部のバーは、その連続日数です。目標を一度でも割ると<b>0に戻ります</b>。バーの下の数字は進化種の総数で、相手の分も見えます。目標に近づいた相手や、バーが伸びてきた相手は妨害のしどきです。
          </p>
        </>
      ),
    },
    {
      title: '盤面の見方',
      img: 'howto/board.jpg',
      alt: '総合表示のセル',
      body: (
        <>
          <ul>
            <li>
              <b>左上の三角＝気温</b>（青いほど寒く、赤いほど暑い）
            </li>
            <li>
              <b>右下の三角＝湿度</b>（茶色いほど乾燥、緑青いほど湿潤）
            </li>
            <li>
              <b>下の棒＝構成比</b>。持ち主の色で、セルの定員 {cfg.CELL_CAPACITY} 匹のうち何匹いるか
            </li>
            <li>
              棒の地が<b>明るいセルは好適地</b>（気温・湿度とも基本の範囲内）
            </li>
          </ul>
          <p class="small muted">上のタブで「構成比」「気温」「湿度」だけの表示にも切り替えられます。</p>
        </>
      ),
    },
    {
      title: '住める範囲',
      img: 'howto/temp.jpg',
      alt: '気温表示',
      body: (
        <>
          <p>
            どの種も、気温 {cfg.BASE_T_MIN}〜{cfg.BASE_T_MAX}・湿度 {cfg.BASE_H_MIN}〜{cfg.BASE_H_MAX} の<b>基本の範囲</b>なら住めます。白枠のセルがその範囲内です。
          </p>
          <p>
            範囲を外れたセルには、その方向の<b>耐性</b>がないと住めません。住めない場所の個体は毎日大きく減り、増えることもありません。
          </p>
          <p>住める場所では毎日少しずつ死に、空いたぶんを繁殖で埋めます。満員近くで落ち着き、となりのセルへゆっくり広がっていきます。</p>
        </>
      ),
    },
    {
      title: '種を作る',
      img: 'howto/species.jpg',
      alt: '種の作成画面',
      body: (
        <>
          <p>
            下の「種」ボタンから、8つの能力に段階（0〜{L}）を振って種を作ります。能力の合計は <b>{budget}</b> まで。<b>進化</b>を付けるとそのうち {evo} を使います。
          </p>
          <ul>
            <li>
              <b>耐高温・耐低温・耐乾燥・耐湿潤</b>：住める範囲を外側へ広げる
            </li>
            <li>
              <b>進化</b>：勝利の判定に数えられる。環境には何もしない
            </li>
          </ul>
          <p class="small muted">「住める範囲」の欄に、作る種の住める気温・湿度が出ます。</p>
        </>
      ),
    },
    {
      title: '環境を変える',
      img: 'howto/emitter.jpg',
      alt: '環境変化の能力を振った種',
      body: (
        <>
          <p>
            <b>高温化・低温化・乾燥化・湿潤化</b>を持つ種は、周り {cfg.EMIT_RADIUS} マスの環境を書き換えます。数が多く、レベルが高いほど強く引っ張ります。
          </p>
          <ul>
            <li>
              それぞれの種は、レベルで決まる<b>しきい値</b>へ向かって引っ張ります（画面の「環境変化」欄）。
            </li>
            <li>
              逆向きの種どうしは<b>綱引き</b>になり、数×レベルの強さに応じた中間で釣り合います。
            </li>
            <li>
              <b>耐性 ≧ 環境変化</b>なら、自分の住める範囲の内側で止まって居座る「開拓」になります。
            </li>
            <li>
              <b>耐性 &lt; 環境変化</b>なら、自分の住めない所まで変えて去っていく「自滅開拓」になります。
            </li>
          </ul>
          <p>開拓で自分の進化種の住処を作り、相手の進化種の住処を壊しましょう。</p>
        </>
      ),
    },
    {
      title: 'スポイトに入れる',
      img: 'howto/dropper.jpg',
      alt: 'スポイトの補充画面',
      body: (
        <>
          <p>
            「スポイト」ボタンで、ポイントを払ってアメーバを入れます。1匹あたりのコストは、能力の合計が大きいほど高くなります。
          </p>
          <p>
            ポイントは<b>自分の種が生まれるたび</b>に貯まります。スポイトに入れられるのは1種類だけで、別の種に持ち替えると<b>残りは消えます</b>。
          </p>
        </>
      ),
    },
    {
      title: '落とす',
      img: 'howto/drop.jpg',
      alt: 'ドロップ画面',
      body: (
        <>
          <p>
            セルを<b>タップ</b>すると、落とす数を選べます。上限は、そのセルの次の日の空きの予測です。何回かに分けて別のセルに落とせます。
          </p>
          <p>
            右上の <b>❚❚</b> でいつでもポーズできます。ポーズ中に落とした分は、再開した日に反映されます。画面を開いている間（モーダル表示中）も時間は止まります。
          </p>
        </>
      ),
    },
    {
      title: 'セルの詳細',
      img: 'howto/cell.jpg',
      alt: 'セルの詳細画面',
      body: (
        <>
          <p>
            セルを<b>長押し</b>すると、気温・湿度の数値、もとの値（何も影響がなければ少しずつ戻っていく先）、誰が何匹いるかが見られます。
          </p>
          <p>
            相手の種の能力は見えません。「気温80のセルで増え続けている種は耐高温を持つ」のように、<b>挙動から推理</b>しましょう。
          </p>
        </>
      ),
    },
    {
      title: '勝つためのコツ',
      body: (
        <ul class="tips">
          <li>
            好適地はみんなで取り合うので、それだけでは {cfg.WIN_THRESHOLD} 匹に届きません。<b>誰も住めていない場所</b>に合わせた耐性の新株を作って、空いた土地を押さえましょう。
          </li>
          <li>耐性を1方向に振り切った進化種は、その方向の端の土地を独り占めできます。</li>
          <li>
            開拓種で住処を広げたり、相手の進化種の住める範囲から環境を外したりできます。相手のバーが伸びたら、そのまわりを狙いましょう。
          </li>
          <li>迷ったらポーズ。考えている間は時間が止まります。</li>
        </ul>
      ),
    },
  ];
}

export function HowToModal(props: { cfg: Config; onClose: () => void }) {
  const list = pages(props.cfg);
  const [i, setI] = useState(0);
  const go = (n: number) => {
    if (n < 0 || n >= list.length) return;
    play('tab');
    setI(n);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') go(i + 1);
      else if (e.key === 'ArrowLeft') go(i - 1);
      else if (e.key === 'Escape') props.onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  const pg = list[i];
  const last = i === list.length - 1;
  return (
    <Modal title={`あそびかた ${i + 1}/${list.length}`} onClose={props.onClose} wide>
      <div class="howto">
        <h3>{pg.title}</h3>
        {pg.img && (
          <div class="howto-img">
            <img src={pg.img} alt={pg.alt ?? ''} loading="lazy" />
          </div>
        )}
        <div class="howto-body">{pg.body}</div>
      </div>
      <nav class="howto-nav">
        <button onClick={() => go(i - 1)} disabled={i === 0}>
          ← 前へ
        </button>
        <span class="dots">
          {list.map((_, k) => (
            <i key={k} class={k === i ? 'on' : ''} onClick={() => go(k)} />
          ))}
        </span>
        {last ? (
          <button class="primary" onClick={props.onClose}>
            とじる
          </button>
        ) : (
          <button class="primary" onClick={() => go(i + 1)}>
            次へ →
          </button>
        )}
      </nav>
    </Modal>
  );
}
