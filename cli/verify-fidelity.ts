#!/usr/bin/env node
/**
 * 保真度门禁：比对「原实现产出的 golden」与「转写实现重放的结果」。
 *
 * 用法：
 *   node cli/verify-fidelity.ts --golden golden.json --actual actual.json [--json]
 *   node cli/verify-fidelity.ts ... --key scenario --items pages --field text
 *
 * 默认形状（cases/legado 使用）：[{ scenario, pageCount, pages: [{ text, ... }] }]
 * 退出码：0 = 100% 一致；1 = 有差异。
 */
import { readFileSync } from 'node:fs';

function parseArgs(argv: string[]): Record<string, string | boolean> {
  const args: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const key = a.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) args[key] = true;
    else { args[key] = next; i++; }
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
if (!args.golden || !args.actual) {
  console.error('用法：node cli/verify-fidelity.ts --golden <a.json> --actual <b.json>');
  process.exit(2);
}

const keyField = String(args.key ?? 'scenario');
const itemsField = String(args.items ?? 'pages');
const compareField = String(args.field ?? 'text');

const golden = JSON.parse(readFileSync(String(args.golden), 'utf8')) as Record<string, unknown>[];
const actual = JSON.parse(readFileSync(String(args.actual), 'utf8')) as Record<string, unknown>[];
const actualByKey = new Map(actual.map((s) => [String(s[keyField]), s]));

let totalItems = 0;
let sameItems = 0;
let sameScenarios = 0;
const details: Record<string, unknown>[] = [];

for (const g of golden) {
  const key = String(g[keyField]);
  const a = actualByKey.get(key);
  if (!a) { details.push({ scenario: key, status: 'missing' }); continue; }
  const gItems = (g[itemsField] as Record<string, unknown>[]) ?? [];
  const aItems = (a[itemsField] as Record<string, unknown>[]) ?? [];
  const n = Math.max(gItems.length, aItems.length);
  let same = 0;
  const diffs: Record<string, unknown>[] = [];
  for (let i = 0; i < n; i++) {
    totalItems++;
    const gv = gItems[i]?.[compareField];
    const av = aItems[i]?.[compareField];
    if (gv !== undefined && av !== undefined && gv === av) { same++; sameItems++; }
    else diffs.push({ index: i, expected: gv ?? '<none>', actual: av ?? '<none>' });
  }
  if (gItems.length === aItems.length && diffs.length === 0) sameScenarios++;
  details.push({
    scenario: key,
    expectedItems: gItems.length,
    actualItems: aItems.length,
    sameItems: same,
    countMatch: gItems.length === aItems.length,
    firstDiffs: diffs.slice(0, 3),
  });
}

const pct = totalItems === 0 ? 0 : sameItems * 100 / totalItems;
const result = {
  totalItems,
  sameItems,
  fidelityPct: Math.round(pct * 100) / 100,
  sameScenarios,
  totalScenarios: golden.length,
  pass: pct === 100,
  details,
};

if (args.json) {
  console.log(JSON.stringify(result, null, 1));
} else {
  console.log('保真度: ' + result.fidelityPct + '%  (' + result.sameItems + '/' + result.totalItems + ')');
  console.log('场景全等: ' + result.sameScenarios + '/' + result.totalScenarios);
  for (const d of details) {
    const ok = d.countMatch && (d.firstDiffs as unknown[]).length === 0;
    if (!ok) {
      console.log('  DIFF ' + String(d.scenario) + '  ' + d.actualItems + '/' + d.expectedItems + ' 一致 ' + d.sameItems);
      for (const dd of (d.firstDiffs as Record<string, unknown>[])) {
        console.log('      #' + dd.index + ' expected=' + JSON.stringify(dd.expected).slice(0, 60) +
          ' actual=' + JSON.stringify(dd.actual).slice(0, 60));
      }
    }
  }
  console.log(result.pass ? '门禁: PASS' : '门禁: FAIL（必须 100%）');
}

process.exit(result.pass ? 0 : 1);
