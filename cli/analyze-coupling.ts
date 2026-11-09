#!/usr/bin/env node
/**
 * 扫描源码树，统计「无平台依赖」的代码占比 —— 决定值不值得走自动转写流水线。
 *
 * 用法：
 *   node cli/analyze-coupling.ts --root <dir> [--json] [--top 15]
 *
 * 输出：可自动覆盖率（按行数）+ 模块级耦合率 + 纯逻辑文件清单。
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const PLATFORM_PATTERNS: Record<string, RegExp> = {
  android: /^\s*import\s+(android\.|androidx\.|com\.google\.android\.|dagger\.|kotlinx\.coroutines)/m,
};

interface FileStat { rel: string; loc: number; platform: boolean }

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) {
      // 跳过构建产物、IDE、隐藏目录，以及测试源码（测试不进转换流水线）
      if (entry.name.startsWith('.') || ['build', 'node_modules', 'gradle', 'test', 'androidTest', 'ohosTest'].includes(entry.name)) continue;
      walk(p, out);
    } else if (entry.name.endsWith('.kt') || entry.name.endsWith('.java')) {
      out.push(p);
    }
  }
  return out;
}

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
const rootDir = String(args.root ?? process.cwd());
const pattern = PLATFORM_PATTERNS[String(args.platform ?? 'android')];
const topN = Number(args.top ?? 15);

if (!pattern) {
  console.error('未知 platform：' + String(args.platform));
  process.exit(2);
}

const files = walk(rootDir);
if (files.length === 0) {
  console.error('没有找到 .kt/.java 文件：' + rootDir);
  process.exit(2);
}

const stats: FileStat[] = files.map((f) => {
  const src = readFileSync(f, 'utf8');
  return { rel: relative(rootDir, f), loc: src.split('\n').length, platform: pattern.test(src) };
});

const totalLoc = stats.reduce((s, f) => s + f.loc, 0);
const platformLoc = stats.filter((f) => f.platform).reduce((s, f) => s + f.loc, 0);
const pure = stats.filter((f) => !f.platform);

const buckets = new Map<string, { loc: number; platformLoc: number; files: number }>();
for (const f of stats) {
  const parts = f.rel.split(/[\\/]/);
  const idx = parts.indexOf('java');
  const pkg = idx >= 0 ? parts.slice(idx + 1, idx + 6).join('/') : parts.slice(0, 5).join('/');
  const b = buckets.get(pkg) ?? { loc: 0, platformLoc: 0, files: 0 };
  b.loc += f.loc; b.files += 1;
  if (f.platform) b.platformLoc += f.loc;
  buckets.set(pkg, b);
}

const autoRate = (totalLoc - platformLoc) * 100 / totalLoc;
const result = {
  root: rootDir,
  files: files.length,
  totalLoc,
  platformCoupledFiles: stats.length - pure.length,
  platformCoupledLoc: platformLoc,
  autoConvertibleLoc: totalLoc - platformLoc,
  autoConvertiblePct: Math.round(autoRate * 10) / 10,
  verdict: autoRate >= 30 ? 'high' : autoRate >= 15 ? 'medium' : 'low',
  topModules: [...buckets.entries()]
    .sort((a, b) => b[1].loc - a[1].loc)
    .slice(0, topN)
    .map(([pkg, v]) => ({
      pkg,
      loc: v.loc,
      files: v.files,
      couplingPct: Math.round(v.platformLoc * 100 / Math.max(v.loc, 1)),
    })),
  largestPureFiles: pure.sort((a, b) => b.loc - a.loc).slice(0, 20).map((f) => ({ loc: f.loc, path: f.rel })),
};

if (args.json) {
  console.log(JSON.stringify(result, null, 1));
} else {
  console.log('根目录: ' + result.root);
  console.log('文件 ' + result.files + '，总行数 ' + result.totalLoc);
  console.log('耦合平台的文件 ' + result.platformCoupledFiles + '，行数 ' + result.platformCoupledLoc);
  console.log('可自动转写 ' + result.autoConvertibleLoc + ' 行 = ' + result.autoConvertiblePct + '%  [' + result.verdict + ']');
  console.log('');
  console.log('模块级耦合率（前 ' + result.topModules.length + '）：');
  for (const m of result.topModules) {
    console.log('  ' + String(m.loc).padStart(7) + ' 行  耦合 ' + String(m.couplingPct).padStart(3) + '%  ' + m.pkg);
  }
  console.log('');
  console.log('最大的纯逻辑文件（转写候选）：');
  for (const f of result.largestPureFiles.slice(0, 10)) {
    console.log('  ' + String(f.loc).padStart(6) + '  ' + f.path);
  }
}
