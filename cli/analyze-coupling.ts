#!/usr/bin/env node
/**
 * 分诊：扫描源码树，统计「未耦合原平台」的代码占比 —— 决定值不值得走自动转写流水线。
 * 语言通过 adapters/languages.json 配置，工具本身与语言无关。
 *
 * 用法：
 *   node cli/analyze-coupling.ts --root <dir> [--lang jvm|js-ts|dart|c-cpp|swift] [--json] [--top 15]
 *   node cli/analyze-coupling.ts --list-langs
 *
 * 不给 --lang 时按扩展名自动识别（混合工程会按文件各自归属统计）。
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

interface LangConfig {
  name: string;
  extensions: string[];
  platformPatterns: string[];
  goldenRunner: string;
  harnessTemplate: string;
  semanticStage: string;
  status: string;
  note?: string;
}

const configPath = fileURLToPath(new URL('../adapters/languages.json', import.meta.url));
const LANGS = JSON.parse(readFileSync(configPath, 'utf8')) as Record<string, LangConfig>;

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

if (args['list-langs']) {
  for (const [id, cfg] of Object.entries(LANGS)) {
    console.log(id.padEnd(8) + cfg.status.padEnd(11) + cfg.name);
    console.log('         转写: ' + cfg.semanticStage + '  |  golden: ' + cfg.goldenRunner);
  }
  process.exit(0);
}

const rootDir = String(args.root ?? process.cwd());
const onlyLang = args.lang === undefined ? null : String(args.lang);
if (onlyLang !== null && !LANGS[onlyLang]) {
  console.error('未知语言：' + onlyLang + '（可用：' + Object.keys(LANGS).join(', ') + '）');
  process.exit(2);
}

// 扩展名 → 语言 id
const extToLang = new Map<string, string>();
for (const [id, cfg] of Object.entries(LANGS)) {
  if (onlyLang !== null && id !== onlyLang) continue;
  for (const ext of cfg.extensions) extToLang.set(ext, id);
}

const SKIP_DIRS = new Set(['build', 'node_modules', 'gradle', '.git', '.gradle', '.idea', 'oh_modules', '.hvigor', 'test', 'androidTest', 'ohosTest', '__tests__', 'dist', 'out']);
const patternCache = new Map<string, RegExp[]>();
function patternsOf(lang: string): RegExp[] {
  let p = patternCache.get(lang);
  if (!p) {
    p = LANGS[lang].platformPatterns.map((s) => new RegExp(s, 'm'));
    patternCache.set(lang, p);
  }
  return p;
}

interface Row { rel: string; lang: string; loc: number; coupled: boolean }
const rows: Row[] = [];

function walk(dir: string): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const p = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      walk(p);
      continue;
    }
    const lang = extToLang.get(extname(entry.name));
    if (!lang) continue;
    const src = readFileSync(p, 'utf8');
    const coupled = patternsOf(lang).some((re) => re.test(src));
    rows.push({ rel: relative(rootDir, p), lang, loc: src.split('\n').length, coupled });
  }
}

walk(rootDir);
if (rows.length === 0) {
  console.error('没有匹配到任何源文件：' + rootDir + '（检查 --lang 或 adapters/languages.json）');
  process.exit(2);
}

function summarize(filter: (r: Row) => boolean) {
  const list = rows.filter(filter);
  const totalLoc = list.reduce((s, r) => s + r.loc, 0);
  const coupledLoc = list.filter((r) => r.coupled).reduce((s, r) => s + r.loc, 0);
  const pct = totalLoc === 0 ? 0 : Math.round((totalLoc - coupledLoc) * 1000 / totalLoc) / 10;
  return {
    files: list.length,
    totalLoc,
    coupledFiles: list.filter((r) => r.coupled).length,
    coupledLoc,
    autoConvertibleLoc: totalLoc - coupledLoc,
    autoConvertiblePct: pct,
    verdict: pct >= 30 ? 'high' : pct >= 15 ? 'medium' : 'low',
  };
}

const langsPresent = [...new Set(rows.map((r) => r.lang))];
const overall = summarize(() => true);
const perLang = langsPresent.map((lang) => ({ lang, name: LANGS[lang].name, ...summarize((r) => r.lang === lang) }));

const buckets = new Map<string, { loc: number; coupledLoc: number; files: number }>();
for (const r of rows) {
  const parts = r.rel.split(/[\\/]/);
  const cut = parts.findIndex((s) => ['java', 'src', 'lib', 'app'].includes(s));
  const pkg = (cut >= 0 ? parts.slice(cut + 1, cut + 5) : parts.slice(0, 4)).join('/');
  const b = buckets.get(pkg) ?? { loc: 0, coupledLoc: 0, files: 0 };
  b.loc += r.loc; b.files += 1;
  if (r.coupled) b.coupledLoc += r.loc;
  buckets.set(pkg, b);
}

const result = {
  root: rootDir,
  languages: langsPresent,
  ...overall,
  perLanguage: perLang,
  topModules: [...buckets.entries()]
    .sort((a, b) => b[1].loc - a[1].loc)
    .slice(0, Number(args.top ?? 15))
    .map(([pkg, v]) => ({ pkg, loc: v.loc, files: v.files, couplingPct: Math.round(v.coupledLoc * 100 / Math.max(v.loc, 1)) })),
  largestPureFiles: rows.filter((r) => !r.coupled).sort((a, b) => b.loc - a.loc).slice(0, 20).map((r) => ({ loc: r.loc, path: r.rel, lang: r.lang })),
};

if (args.json) {
  console.log(JSON.stringify(result, null, 1));
  process.exit(0);
}

console.log('根目录: ' + result.root);
console.log('语言: ' + result.languages.map((l) => l + '(' + LANGS[l].status + ')').join(', '));
console.log('文件 ' + result.files + '，总行数 ' + result.totalLoc);
console.log('耦合原平台 ' + result.coupledFiles + ' 个文件 / ' + result.coupledLoc + ' 行');
console.log('可自动转写 ' + result.autoConvertibleLoc + ' 行 = ' + result.autoConvertiblePct + '%  [' + result.verdict + ']');
if (perLang.length > 1) {
  console.log('');
  console.log('按语言：');
  for (const p of perLang) console.log('  ' + p.lang.padEnd(7) + p.autoConvertiblePct + '%   ' + p.files + ' 文件 / ' + p.totalLoc + ' 行');
}
console.log('');
console.log('模块级耦合率（前 ' + result.topModules.length + '）：');
for (const m of result.topModules) {
  console.log('  ' + String(m.loc).padStart(7) + ' 行  耦合 ' + String(m.couplingPct).padStart(3) + '%  ' + m.pkg);
}
console.log('');
console.log('最大的纯逻辑文件（转写候选）：');
for (const f of result.largestPureFiles.slice(0, 10)) {
  console.log('  ' + String(f.loc).padStart(6) + '  [' + f.lang + '] ' + f.path);
}
