#!/usr/bin/env node
/**
 * 构建 HAP（Linux 无 DevEco）。
 *
 * 用法：
 *   node cli/build-hap.ts --project <harmony-project> [--mode debug|release]
 *        [--sdk <OHOS_BASE_SDK_HOME>] [--hvigor <node_modules 目录>]
 *
 * 环境变量：OHOS_BASE_SDK_HOME / HVIGOR_HOME / NODE_HOME
 */
import { existsSync } from 'node:fs';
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
  console.error('用法：node cli/build-hap.ts --project <harmony-project> [--mode debug|release]');
  process.exit(2);
}

const project = String(args.project);
const mode = String(args.mode ?? 'debug');
const sdk = String(args.sdk ?? process.env.OHOS_BASE_SDK_HOME ?? '');
const hvigorHome = String(args.hvigor ?? process.env.HVIGOR_HOME ?? '');
const hvigorJs = join(hvigorHome, '@ohos/hvigor/bin/hvigor.js');

if (!sdk || !existsSync(join(sdk, '26.0.0/ets'))) {
  console.error('缺少 OpenHarmony SDK（期望 <sdk>/26.0.0/ets）：' + sdk);
  console.error('见 rules/pitfalls.md 的「构建工具链」一节');
  process.exit(2);
}
if (!existsSync(hvigorJs)) {
  console.error('缺少 hvigor：' + hvigorJs);
  process.exit(2);
}

const res = spawnSync(
  process.execPath,
  [hvigorJs, '--mode', 'module', '-p', 'product=default', '-p', 'buildMode=' + mode, 'assembleHap', '--no-daemon'],
  {
    cwd: project,
    stdio: 'inherit',
    env: {
      ...process.env,
      OHOS_BASE_SDK_HOME: sdk,
      NODE_PATH: hvigorHome,
      NODE_HOME: process.env.NODE_HOME ?? '/usr/bin',
    },
  },
);
process.exit(res.status ?? 1);
