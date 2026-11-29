/**
 * dsh-apk2hap 运行端 —— 调用 apk2hap-cli 的唯一入口（从 apk2hap-plugin-kit 并入本包）。
 *
 * 约定（与 apk2hap-cli/cli/mcp-server.ts 的 callTool 逐条对齐，不再另立语义）：
 *   - argv 数组直传，绝不拼 shell；cwd 由调用方给，缺省为 process.cwd()；
 *   - 退出码按 docs/contracts/gate-exit-codes.md 映射：0=ok 1=failure 2=usage
 *     3=tool-result（工具特定结果：residual/unstable/needs-review/not-ready）
 *     4=tool-missing（缺 harness 等外部前置）；启动失败/超时/被信号杀 = io-error；
 *   - stdout 优先、为空才用 stderr；非 ok 时补 [stderr] 与 [exit N]；
 *   - 文本按 maxChars 截断并注明截断量（完整输出看 CLI 日志，不回读）。
 */
import { spawn } from 'node:child_process'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** 单次调用默认超时（10 分钟，与 mcp-server 默认一致）。 */
export const DEFAULT_TIMEOUT_MS = 600000

/** 返回文本默认上限（字符，与 mcp-server 的 MAX_TEXT_CHARS 一致）。 */
export const DEFAULT_MAX_CHARS = 12000

/** 统一结果状态。 */
export const STATUS = Object.freeze({
  OK: 'ok',
  USAGE: 'usage',
  FAILURE: 'failure',
  TOOL_RESULT: 'tool-result',
  TOOL_MISSING: 'tool-missing',
  IO_ERROR: 'io-error',
})

const EXIT_STATUS = new Map([
  [0, STATUS.OK],
  [1, STATUS.FAILURE],
  [2, STATUS.USAGE],
  [3, STATUS.TOOL_RESULT],
  [4, STATUS.TOOL_MISSING],
])

/**
 * 退出码 → 状态。未列出的正数码按 failure 处理（不猜语义）；
 * null/undefined（被信号杀、未拿到退出码）按 io-error。
 * @param {number | null | undefined} code
 * @returns {string}
 */
export function statusForExitCode(code) {
  if (code === null || code === undefined) return STATUS.IO_ERROR
  return EXIT_STATUS.get(code) ?? STATUS.FAILURE
}

/**
 * apk2hap-cli 包根：APK2HAP_CLI_ROOT > 同级 workspace 目录（本包 ../.. → 项目根/apk2hap-cli）。
 * @returns {string}
 */
export function defaultCliRoot() {
  const env = process.env['APK2HAP_CLI_ROOT']
  if (typeof env === 'string' && env.trim() !== '') return resolve(env.trim())
  return fileURLToPath(new URL('../../apk2hap-cli/', import.meta.url))
}

/**
 * 参数对象 → CLI argv（不含 node 与脚本路径）。类型/必填/未知键的判定与 mcp-server 相同。
 * @param {Record<string, any>} tool
 * @param {Record<string, unknown>} args
 * @returns {{ argv: string[], error: string | null }}
 */
export function buildArgv(tool, args) {
  const input = args === undefined || args === null ? {} : args
  if (typeof input !== 'object' || Array.isArray(input)) return { argv: [], error: '工具参数必须是对象' }
  const known = new Set(tool.args.map((arg) => arg.name))
  const unknown = Object.keys(input).filter((key) => !known.has(key))
  if (unknown.length > 0) {
    return { argv: [], error: '未知参数：' + unknown.join(', ') + '（' + tool.name + ' 支持：' + tool.args.map((arg) => arg.name).join(', ') + '）' }
  }
  const helpRequested = input['help'] === true
  /** @type {string[]} */
  const argv = []
  /** @type {string[]} */
  const missing = []
  for (const arg of tool.args) {
    const value = input[arg.name]
    if (arg.required === true && !helpRequested && (value === undefined || value === null)) {
      missing.push(arg.name + '（' + arg.flag + '）')
      continue
    }
    if (value === undefined || value === null) continue
    if (arg.type === 'boolean') {
      if (typeof value !== 'boolean') return { argv: [], error: '参数 ' + arg.name + ' 必须是 boolean' }
      if (value === true) argv.push(arg.flag)
      continue
    }
    if (arg.type === 'number') {
      if (typeof value !== 'number' || !Number.isFinite(value)) return { argv: [], error: '参数 ' + arg.name + ' 必须是 number' }
      argv.push(arg.flag, String(value))
      continue
    }
    if (arg.type === 'strings') {
      if (!Array.isArray(value) || value.some((entry) => typeof entry !== 'string')) return { argv: [], error: '参数 ' + arg.name + ' 必须是 string 数组' }
      for (const entry of value) argv.push(arg.flag, String(entry))
      continue
    }
    if (typeof value !== 'string') return { argv: [], error: '参数 ' + arg.name + ' 必须是 string' }
    argv.push(arg.flag, value)
  }
  if (missing.length > 0) return { argv: [], error: '缺少必填参数：' + missing.join(', ') }
  return { argv, error: null }
}

/**
 * 截断文本并注明截断量。
 * @param {string} text
 * @param {number} maxChars
 * @returns {{ text: string, truncated: boolean }}
 */
export function truncateText(text, maxChars) {
  if (typeof maxChars !== 'number' || !Number.isFinite(maxChars) || maxChars <= 0 || text.length <= maxChars) {
    return { text, truncated: false }
  }
  return {
    text: text.slice(0, maxChars) + '\n…（已截断 ' + (text.length - maxChars) + ' 字符；完整输出见 CLI 日志）',
    truncated: true,
  }
}

/**
 * 跑一个工具（异步 spawn，可被 signal 取消）。
 * @param {Record<string, any>} tool 清单里的工具项
 * @param {Record<string, unknown>} args 模型给的参数
 * @param {{ cliRoot?: string, cwd?: string, timeoutMs?: number, maxChars?: number, env?: Record<string, string | undefined>, signal?: AbortSignal }} [options]
 * @returns {Promise<Record<string, any>>} 统一结果对象
 */
export async function runTool(tool, args, options = {}) {
  const cliRoot = typeof options.cliRoot === 'string' && options.cliRoot !== '' ? resolve(options.cliRoot) : defaultCliRoot()
  const cwd = typeof options.cwd === 'string' && options.cwd !== '' ? resolve(options.cwd) : process.cwd()
  const timeoutMs = typeof options.timeoutMs === 'number' && Number.isInteger(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : DEFAULT_TIMEOUT_MS
  const maxChars = typeof options.maxChars === 'number' && options.maxChars > 0 ? options.maxChars : DEFAULT_MAX_CHARS
  const built = buildArgv(tool, args)
  if (built.error !== null) {
    return { tool: tool.name, ok: false, status: STATUS.USAGE, exitCode: 2, timedOut: false, aborted: false, durationMs: 0, stdout: '', stderr: '', text: built.error, truncated: false, argv: [] }
  }
  const scriptPath = resolve(cliRoot, tool.cli)
  const startedAt = Date.now()

  return await new Promise((resolvePromise) => {
    let settled = false
    /** @type {import('node:child_process').ChildProcess | null} */
    let child = null
    let timedOut = false
    let aborted = false
    let spawnError = null
    /** @type {string} */
    let stdout = ''
    /** @type {string} */
    let stderr = ''
    const finish = (exitCode, exitSignal) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (options.signal !== undefined && typeof options.signal.removeEventListener === 'function') options.signal.removeEventListener('abort', onAbort)
      const status = spawnError !== null || timedOut || aborted ? STATUS.IO_ERROR : statusForExitCode(exitCode)
      let text = stdout.trim()
      if (text === '') text = stderr.trim()
      if (timedOut) text = '工具调用超时（' + timeoutMs + 'ms）：' + (stderr.trim() || stdout.trim())
      else if (spawnError !== null) text = '无法启动 CLI：' + spawnError
      else if (status !== STATUS.OK) {
        if (stderr.trim() !== '' && text !== stderr.trim()) text += '\n[stderr]\n' + stderr.trim()
        text += '\n[exit ' + String(exitCode) + ']'
      }
      const clipped = truncateText(text, maxChars)
      resolvePromise({
        tool: tool.name,
        ok: status === STATUS.OK,
        status,
        exitCode: exitCode === null || exitCode === undefined ? null : exitCode,
        signal: exitSignal ?? null,
        timedOut,
        aborted,
        durationMs: Date.now() - startedAt,
        cli: tool.cli,
        cwd,
        argv: built.argv,
        stdout: '',
        stderr: '',
        stdoutBytes: stdout.length,
        stderrBytes: stderr.length,
        text: clipped.text,
        truncated: clipped.truncated,
        ...(spawnError !== null ? { error: spawnError } : {}),
      })
    }
    const kill = () => {
      if (child !== null && child.exitCode === null && child.signalCode === null) {
        try { child.kill('SIGKILL') } catch { /* 已退出 */ }
      }
    }
    const onAbort = () => { aborted = true; kill() }
    const timer = setTimeout(() => { timedOut = true; kill() }, timeoutMs)
    try {
      child = spawn(process.execPath, [scriptPath, ...built.argv], { cwd, env: options.env === undefined ? process.env : { ...process.env, ...options.env }, stdio: ['ignore', 'pipe', 'pipe'] })
    } catch (error) {
      spawnError = error instanceof Error ? error.message : String(error)
      finish(null, null)
      return
    }
    child.stdout?.setEncoding('utf8')
    child.stderr?.setEncoding('utf8')
    child.stdout?.on('data', (chunk) => { stdout += chunk })
    child.stderr?.on('data', (chunk) => { stderr += chunk })
    child.on('error', (error) => { spawnError = error instanceof Error ? error.message : String(error); finish(null, null) })
    child.on('close', (code, signal) => finish(code, signal))
    if (options.signal !== undefined && typeof options.signal.addEventListener === 'function') {
      if (options.signal.aborted) onAbort()
      else options.signal.addEventListener('abort', onAbort, { once: true })
    }
  })
}

/**
 * 按工具名跑（清单是唯一真源，所以宿主只需传名字）。
 * @param {{ tools: ReadonlyArray<Record<string, any>> }} spec
 * @param {string} name 清单里的工具名（不是 DSH 前缀名）
 * @param {Record<string, unknown>} args
 * @param {Parameters<typeof runTool>[2]} [options]
 * @returns {Promise<Record<string, any>>}
 */
export async function runToolByName(spec, name, args, options = {}) {
  const tool = spec.tools.find((entry) => entry.name === name)
  if (tool === undefined) {
    return {
      tool: name,
      ok: false,
      status: STATUS.USAGE,
      exitCode: 2,
      timedOut: false,
      aborted: false,
      durationMs: 0,
      stdout: '',
      stderr: '',
      text: '未知工具：' + name + '（清单内：' + spec.tools.map((entry) => entry.name).join(', ') + '）',
      truncated: false,
      argv: [],
    }
  }
  return await runTool(tool, args, options)
}
