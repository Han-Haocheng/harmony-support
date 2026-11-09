#!/usr/bin/env node
/**
 * 全量可达性检查：ArkTS 只对「从 entry 可达」的模块做类型检查，
 * 直接构建会漏掉没人 import 的文件。本工具在**临时副本**上注入探针，
 * 把 src 下所有 .ets 拉进可达图再编译，因此不会污染原工程。
 *
 * 用法：
 *   node cli/reachability-probe.ts --project <harmony-project> [--src entry/src/main/ets]
 *        [--entry pages/Index.ets] [--sdk <path>] [--hvigor <path>] [--keep]
 *
 * 退出码：0 = 0 个 ArkTS 错误；1 = 有错误。
 */
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, relative, dirname, sep } from 'node:path';
import { tmpdir } from 'node:os';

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

function walkEts(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walkEts(p, out);
    else if (e.name.endsWith('.ets')) out.push(p);
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
if (!args.project) {
  console.error('用法：node cli/reachability-probe.ts --project <harmony-project>');
  process.exit(2);
}

const project = String(args.project);
const srcRel = String(args.src ?? 'entry/src/main/ets');
const entryRel = String(args.entry ?? 'pages/Index.ets');
const sdk = String(args.sdk ?? process.env.OHOS_BASE_SDK_HOME ?? '');
const hvigorHome = String(args.hvigor ?? process.env.HVIGOR_HOME ?? '');
const srcDir = join(project, srcRel);
const entryPage = join(srcDir, entryRel);

if (!existsSync(srcDir) || !existsSync(entryPage)) {
  console.error('找不到源目录或入口页：' + srcDir + ' / ' + entryPage);
  process.exit(2);
}

// 1) 复制到临时目录（排除构建产物与依赖）
const work = join(tmpdir(), 'arkts-probe-' + process.pid);
rmSync(work, { recursive: true, force: true });
cpSync(project, work, {
  recursive: true,
  filter: (src) => {
    const name = src.split(sep).pop() ?? '';
    return !['build', '.hvigor', 'node_modules', 'oh_modules', '.git', '.idea'].includes(name);
  },
});

// 2) 生成探针：侧效应 import 全部 .ets
const probeDir = join(work, srcRel, '__reachability__');
mkdirSync(probeDir, { recursive: true });
const modules = walkEts(join(work, srcRel)).filter((f) => !f.includes('__reachability__') && f !== join(work, srcRel, entryRel));
const imports = modules.map((f) => {
  const rel = relative(probeDir, f).split(sep).join('/').replace(/\.ets$/, '');
  return "import '" + (rel.startsWith('.') ? rel : './' + rel) + "';";
});
writeFileSync(join(probeDir, 'Probe.ets'), [
  '// 由 arkts-port/cli/reachability-probe.ts 自动生成，仅用于把全部模块拉进可达图',
  ...imports,
  'export const REACHABILITY_PROBE = true;',
  '',
].join('\n'), 'utf8');

// 3) 让探针本身可达
const entryWork = join(work, srcRel, entryRel);
// 必须插到文件最前面：ArkTS 要求 import 在所有语句之前
writeFileSync(entryWork, "import '../__reachability__/Probe';\n" + readFileSync(entryWork, 'utf8'), 'utf8');

// 4) 在副本里构建
const hvigorJs = join(hvigorHome, '@ohos/hvigor/bin/hvigor.js');
const res = spawnSync(
  process.execPath,
  [hvigorJs, '--mode', 'module', '-p', 'product=default', '-p', 'buildMode=debug', 'assembleHap', '--no-daemon'],
  {
    cwd: work,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, OHOS_BASE_SDK_HOME: sdk, NODE_PATH: hvigorHome, NODE_HOME: process.env.NODE_HOME ?? '/usr/bin' },
  },
);
const log = (res.stdout ?? '') + (res.stderr ?? '');

// 5) 报告
const rules = new Map<string, number>();
for (const m of log.matchAll(/\((arkts-[a-z-]+)\)/g)) rules.set(m[1], (rules.get(m[1]) ?? 0) + 1);
const messages = [...log.matchAll(/Error Message: (.+?)(?: At File: (.+?))?$/gm)].map((m) => ({
  message: m[1].trim(),
  file: (m[2] ?? '').trim().replace(work, '<project>'),
}));
const total = messages.length;
const ok = res.status === 0 && total === 0;

console.log('探针模块数: ' + modules.length);
console.log('ArkTS 错误数: ' + total + (total === 0 ? '（全量可达）' : ''));
for (const [rule, count] of [...rules.entries()].sort((a, b) => b[1] - a[1])) {
  console.log('  ' + String(count).padStart(4) + '  ' + rule);
}
if (!ok) {
  console.log('');
  console.log('前 10 条：');
  for (const m of messages.slice(0, 10)) console.log('  ' + m.message + (m.file ? '  @ ' + m.file : ''));
}
console.log(ok ? '门禁: PASS' : '门禁: FAIL');

if (args.keep) console.log('副本保留在: ' + work);
else rmSync(work, { recursive: true, force: true });
process.exit(ok ? 0 : 1);
