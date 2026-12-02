/**
 * 高速シミュレータ（NPC4体の自動対戦）
 *
 *   npm run sim -- --trials 100 --seed 1 --types random --config my.json --out sim-out
 *   --types は random、または terraformer,saboteur,freerider,rusher のようにカンマ区切り（random を混ぜてもよい）
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeConfig } from '../core';
import { NPC_TYPES, type NpcType } from '../npc';
import { runTrial, summarize, type TrialResult } from './run';

function parseArgs(argv: string[]) {
  const out: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const [k, v] = a.slice(2).split('=');
      out[k] = v ?? (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : 'true');
    }
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const trials = Number(args.trials ?? 20);
const seed0 = Number(args.seed ?? 1);
const outDir = args.out ?? 'sim-out';
const overrides = args.config ? JSON.parse(readFileSync(args.config, 'utf8')) : {};
if (args['max-ticks']) overrides.SIM_MAX_TICKS = Number(args['max-ticks']);
const cfg = makeConfig(overrides);

let types: (NpcType | null)[] | undefined;
if (args.types && args.types !== 'random') {
  types = args.types.split(',').map((t) => {
    if (t === 'random') return null;
    if (!NPC_TYPES.includes(t as NpcType)) throw new Error(`unknown type: ${t} (use ${NPC_TYPES.join('|')})`);
    return t as NpcType;
  });
}

const results: TrialResult[] = [];
const t0 = Date.now();
for (let i = 0; i < trials; i++) {
  const seed = seed0 + i;
  const r = runTrial(i, seed, cfg, types);
  results.push(r);
  const w = r.winner === null ? 'stalemate' : `P${r.winner} ${r.winnerType} (${r.winnerComposition})`;
  console.log(`#${i} seed=${seed} [${r.types.join(',')}] ticks=${r.ticks} → ${w}`);
}
const summary = { config: cfg, elapsedMs: Date.now() - t0, ...summarize(results) };

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'summary.json'), JSON.stringify(summary, null, 2));
writeFileSync(join(outDir, 'trials.json'), JSON.stringify(results, null, 2));
const header = [
  'trial', 'seed', 'types', 'winner', 'winnerType', 'winnerComposition', 'ticks', 'stalemate',
  'interfereSpend', 'interfereIncome', 'resetsByInterference', 'ticksLostByInterference', 'resetsTotal',
];
const rows = results.map((r) =>
  [
    r.trial, r.seed, r.types.join('|'), r.winner ?? '', r.winnerType ?? '', r.winnerComposition ?? '', r.ticks, r.stalemate,
    r.interfereSpend.join('|'), r.interfereIncome.join('|'), r.resetsByInterference, r.ticksLostByInterference, r.resetsTotal,
  ].join(','),
);
writeFileSync(join(outDir, 'trials.csv'), [header.join(','), ...rows].join('\n') + '\n');

const { config: _c, ...printable } = summary;
console.log(JSON.stringify(printable, null, 2));
console.log(`→ ${outDir}/summary.json, trials.json, trials.csv`);
console.log(`観戦モードで再生: ?mode=watch&seed=<seed>${types ? `&types=${args.types}` : ''}`);
