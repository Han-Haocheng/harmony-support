/**
 * dsh-apk2hap —— 工具清单的获取端（进程边界，启动期一次）。
 *
 * 真源在 apk2hap-cli 包内（<cli 包根>/tools-spec.json）。本包不 import CLI 源码、不猜目录：
 * 用 spawnSync 跑一次 \`apk2hap tools --spec\`，把 stdout 当 JSON 读。
 *
 * 取清单的命令按优先级尝试（第一条成功即止）：
 *   1. env APK2HAP_CLI：CLI 入口路径（cli/tools.ts 或 dist/cli/tools.js，也接受分发器 apk2hap.mjs）；
 *   2. 聚合布局的同级包：../apk2hap-cli/cli/tools.ts（用当前 node 跑）；
 *   3. PATH 上的 apk2hap 可执行文件：\`apk2hap tools --spec\`。
 *
 * 失败策略是 fail-closed：拿不到、非 0 退出、stdout 不是合法 JSON、清单结构校验不过，
 * 一律抛 SpecAcquireError（消息带「已尝试」清单与最后错误），绝不静默注册 0 个工具。
 */
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { loadToolsSpecFromText, SpecError } from './spec.js'

/** 本包根（dsh-apk2hap/）。 */
export const PKG_ROOT = fileURLToPath(new URL('..', import.meta.url))

/** 单次取清单的超时：够 node 冷启动 + 读 32KB JSON，又不至于把宿主卡死。 */
export const DEFAULT_TIMEOUT_MS = 30000

/** 取不到或取到坏清单时抛的错误；宿主在加载插件时看到的就是这条消息。 */
export class SpecAcquireError extends Error {
  constructor(message, tried) {
    super(message)
    this.name = 'SpecAcquireError'
    this.tried = Array.isArray(tried) ? tried : []
  }
}

/**
 * CLI 入口 → 调用形态：tools 门面直接 \`--spec\`；分发器（apk2hap.mjs / apk2hap）走 \`tools --spec\`。
 * @param {string} entry CLI 入口路径
 * @param {Record<string, string | undefined>} [env]
 * @returns {{ command: string, args: string[], label: string }}
 */
export function cliInvocation(entry, env = process.env) {
  const file = resolve(entry)
  const label = file + ' tools --spec'
  if (/^tools\.(ts|js|mjs)$/.test(basename(file))) {
    return { command: process.execPath, args: [file, '--spec'], label: 'node ' + file + ' --spec', env: env }
  }
  return { command: process.execPath, args: [file, 'tools', '--spec'], label: 'node ' + label, env: env }
}

/**
 * 候选调用：设了 APK2HAP_CLI 就只试它（覆盖而不是追加，避免环境变量被静默绕过）；
 * 否则先试同级聚合布局，再退 PATH。
 * @param {Record<string, string | undefined>} [env]
 * @returns {Array<{ command: string, args: string[], label: string, env: Record<string, string | undefined> }>}
 */
export function specCandidates(env = process.env) {
  const override = env['APK2HAP_CLI']
  if (typeof override === 'string' && override.trim() !== '') return [cliInvocation(override.trim(), env)]
  const candidates = []
  const sibling = resolve(PKG_ROOT, '..', 'apk2hap-cli', 'cli', 'tools.ts')
  if (existsSync(sibling)) candidates.push(cliInvocation(sibling, env))
  candidates.push({ command: 'apk2hap', args: ['tools', '--spec'], label: 'apk2hap tools --spec（PATH）', env: env })
  return candidates
}

/** stderr 只留前 400 字符（失败消息要短，但必须能定位）。 */
function brief(text) {
  const trimmed = typeof text === 'string' ? text.trim() : ''
  return trimmed.length <= 400 ? trimmed : trimmed.slice(0, 400) + '…'
}

/**
 * 取清单：按候选顺序 spawn，成功即返回归一后的 spec；全部失败抛 SpecAcquireError。
 * @param {{ env?: Record<string, string | undefined>, cwd?: string, timeoutMs?: number }} [options]
 */
export function acquireToolsSpec(options = {}) {
  const env = options.env === undefined ? process.env : options.env
  const cwd = typeof options.cwd === 'string' && options.cwd !== '' ? options.cwd : process.cwd()
  const timeoutMs =
    typeof options.timeoutMs === 'number' && Number.isInteger(options.timeoutMs) && options.timeoutMs > 0
      ? options.timeoutMs
      : DEFAULT_TIMEOUT_MS
  const tried = []
  let lastError = ''
  for (const invocation of specCandidates(env)) {
    tried.push(invocation.label)
    const result = spawnSync(invocation.command, invocation.args, {
      cwd: cwd,
      env: invocation.env,
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
      timeout: timeoutMs,
    })
    if (result.error !== undefined && result.error !== null) {
      lastError = String(result.error.message ?? result.error)
      continue
    }
    if (result.status !== 0) {
      lastError = 'exit ' + String(result.status) + (brief(result.stderr) === '' ? '' : '：' + brief(result.stderr))
      continue
    }
    try {
      return loadToolsSpecFromText(result.stdout, { source: invocation.label })
    } catch (error) {
      lastError = error instanceof SpecError ? error.message : error instanceof Error ? error.message : String(error)
      continue
    }
  }
  throw new SpecAcquireError(
    'dsh-apk2hap: 无法从 apk2hap-cli 取得工具清单（apk2hap tools --spec）。' +
      '已尝试：' + (tried.length === 0 ? '<无候选>' : tried.join(' → ')) + '；' +
      '最后错误：' + (lastError === '' ? '<无输出>' : lastError) + '。' +
      '修法：装好 apk2hap-cli（或用 APK2HAP_CLI 指向它的 cli/tools.ts）。',
    tried,
  )
}
