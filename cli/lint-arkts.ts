#!/usr/bin/env node
/**
 * ArkTS 合规门禁：在项目里跑一次构建，把 ArkTS 错误按规则分类。
 *
 * 用法：
 *   node cli/lint-arkts.ts --project <harmony-project> [--sdk <path>] [--hvigor <path>]
 *
 * 退出码：0 = 0 个 ArkTS 错误；1 = 有错误。
 */
import { existsSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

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
if (!args.project) {
  console.error('用法：node cli/lint-arkts.ts --project <harmony-project>');
  process.exit(2);
}

const project = String(args.project);
const sdk = String(args.sdk ?? process.env.OHOS_BASE_SDK_HOME ?? '');
const hvigorHome = String(args.hvigor ?? process.env.HVIGOR_HOME ?? '');
const hvigorJs = join(hvigorHome, '@ohos/hvigor/bin/hvigor.js');
const logPath = join(project, '.arkts-lint.log');

const res = spawnSync(
  process.execPath,
  [hvigorJs, '--mode', 'module', '-p', 'product=default', '-p', 'buildMode=debug', 'assembleHap', '--no-daemon'],
  {
    cwd: project,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, OHOS_BASE_SDK_HOME: sdk, NODE_PATH: hvigorHome, NODE_HOME: process.env.NODE_HOME ?? '/usr/bin' },
  },
);

const log = (res.stdout ?? '') + (res.stderr ?? '');
try { writeFileSync(logPath, log, 'utf8'); } catch { /* 只读工程时忽略 */ }

const rules = new Map<string, number>();
for (const m of log.matchAll(/\((arkts-[a-z-]+)\)/g)) {
  rules.set(m[1], (rules.get(m[1]) ?? 0) + 1);
}
const messages = [...log.matchAll(/Error Message: (.+?)(?: At File: (.+?))?$/gm)].map((m) => ({
  message: m[1].trim(),
  file: m[2]?.trim() ?? '',
}));
const total = messages.length;
const ok = res.status === 0 && total === 0;

console.log('ArkTS 错误数: ' + total);
if (rules.size > 0) {
  console.log('按规则分类:');
  for (const [rule, count] of [...rules.entries()].sort((a, b) => b[1] - a[1])) {
    console.log('  ' + String(count).padStart(4) + '  ' + rule);
  }
  console.log('');
  console.log('修法见 rules/arkts-restrictions.md');
}
if (!ok) {
  console.log('');
  console.log('前 5 条错误：');
  for (const m of messages.slice(0, 5)) console.log('  ' + m.message + (m.file ? '  @ ' + m.file : ''));
}
console.log(ok ? '门禁: PASS' : '门禁: FAIL');
process.exit(ok ? 0 : 1);

