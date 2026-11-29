#!/usr/bin/env node
/**
 * run-all-tests.mjs — 聚合跑独立仓子项目的测试（零依赖，Node >= 22）
 *
 * 为什么要有它：拆成多仓之后，根上的 npm test 只覆盖 in-repo 的 workspace 包；tracking=separate
 * 的仓各自登记了 test 命令，却要一个个 cd 进去敲。这个脚本按 projects.json 的对象键顺序串一遍，
 * 只负责「跑 + 汇总 rc 与耗时」，不判断测试内容，也不改任何仓。
 *
 * 它是手动聚合工具：不接 commit 门禁、不改根 package.json 的 scripts、不新增任何依赖。
 *
 * 用法与退出码：
 *   node scripts/run-all-tests.mjs                  人读汇总表；0 全绿 / 1 有失败 / 2 用法或配置错误
 *   node scripts/run-all-tests.mjs --json           机器可读输出 { schema: 1, ran, items }
 *   node scripts/run-all-tests.mjs --timeout 300    单条测试超时秒数（默认 900 秒）
 *   node scripts/run-all-tests.mjs --self-test      在 os.tmpdir() 里用真 git 仓造夹具自证
 */

import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const CONFIG_FILE = 'projects.json'
const CONFIG_SCHEMA = 1
/** 900 秒：比单包平时跑测试的量级宽一档，避免因为慢机器把绿跑成红。 */
const DEFAULT_TIMEOUT_MS = 900000
/** 只留输出尾部：测试可能吐几千行，全留既撑内存也撑上下文。 */
const MAX_OUTPUT = 64 * 1024
/** 已登记的 tracking 取值；别的值说明登记表写错了，显性报错。 */
const TRACKINGS = new Set(['in-repo', 'separate', 'ignored'])

class UsageError extends Error {
  constructor(message) {
    super(message)
    this.name = 'UsageError'
  }
}

// ---------------------------------------------------------------- 配置读取与校验

async function readConfig(root) {
  const file = join(root, CONFIG_FILE)
  let raw
  try {
    raw = await readFile(file, 'utf8')
  } catch {
    throw new UsageError('读不到 ' + CONFIG_FILE + '：' + file)
  }
  let doc
  try {
    doc = JSON.parse(raw)
  } catch (error) {
    throw new UsageError(CONFIG_FILE + ' 不是合法 JSON：' + error.message)
  }
  if (doc === null || typeof doc !== 'object' || Array.isArray(doc)) {
    throw new UsageError(CONFIG_FILE + ' 顶层必须是对象')
  }
  if (doc.schema !== CONFIG_SCHEMA) {
    throw new UsageError(CONFIG_FILE + '.schema 必须为 ' + CONFIG_SCHEMA + '（当前 ' + JSON.stringify(doc.schema ?? null) + '）')
  }
  const projects = doc.projects
  if (projects === null || typeof projects !== 'object' || Array.isArray(projects)) {
    throw new UsageError(CONFIG_FILE + ' 缺少 projects 对象')
  }
  const names = Object.keys(projects)
  if (names.length === 0) throw new UsageError(CONFIG_FILE + '.projects 为空')
  for (const name of names) checkEntry(name, projects[name])
  return { projects }
}

function checkEntry(key, entry) {
  const where = 'projects.' + key
  if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
    throw new UsageError(where + ' 必须是对象')
  }
  if (!TRACKINGS.has(entry.tracking)) {
    throw new UsageError(where + '.tracking 必须是 in-repo|separate|ignored（当前 ' + String(entry.tracking) + '）')
  }
  const path = entry.path
  if (typeof path !== 'string' || path.trim() === '') throw new UsageError(where + '.path 必须是非空字符串')
  if (path.startsWith('/') || path.includes('..')) throw new UsageError(where + '.path 必须是仓内相对路径（当前 ' + path + '）')
  if (entry.test !== undefined && entry.test !== null && typeof entry.test !== 'string') {
    throw new UsageError(where + '.test 必须是字符串或 null')
  }
}

// ---------------------------------------------------------------- 执行与判定

function firstFailureLine(stderr, stdout) {
  const pick = (text) => {
    const lines = String(text === null || text === undefined ? '' : text).split(/\r?\n/)
    for (const line of lines) {
      const trimmed = line.trim()
      if (trimmed !== '') return trimmed
    }
    return ''
  }
  // 失败首行优先取 stderr：绝大多数 node --test / shell 报错都在 stderr，stdout 常是进度噪音。
  return (pick(stderr) || pick(stdout)).slice(0, 200)
}

/**
 * 跑一条测试命令，返回 { rc, ms, tail }。
 * rc=124 表示超时（沿用 shell 的 timeout 约定），rc=125 表示命令根本没起来（目录不存在等），
 * 这两个值不会被误认成「测试自己返回 124/125」以外的语义。
 */
function runCommand(cwd, command, timeoutMs) {
  return new Promise((done) => {
    const started = process.hrtime.bigint()
    const elapsed = () => Number((process.hrtime.bigint() - started) / 1000000n)
    let stdout = ''
    let stderr = ''
    const child = spawn('sh', ['-c', command], { cwd, stdio: ['ignore', 'pipe', 'pipe'], timeout: timeoutMs })
    child.stdout.on('data', (chunk) => { stdout = (stdout + chunk).slice(-MAX_OUTPUT) })
    child.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-MAX_OUTPUT) })
    child.on('error', (error) => {
      done({ rc: 125, ms: elapsed(), tail: '无法执行：' + String(error && error.message ? error.message : error) })
    })
    child.on('close', (code, signal) => {
      const ms = elapsed()
      if (signal) {
        done({ rc: 124, ms, tail: '超时被杀（' + timeoutMs + 'ms，signal ' + signal + '）' + firstFailureLine(stderr, stdout) })
        return
      }
      done({ rc: code === null ? 125 : code, ms, tail: firstFailureLine(stderr, stdout) })
    })
  })
}

/** 只跑 tracking=separate 且登记了 test 的条目；其余给原因，绝不执行。 */
function skipReason(entry) {
  // tracking 已收敛为三档：in-repo 归本仓 npm 入口，ignored 仅登记不管理，只有 separate 才会真跑。
  // 未知取值在 readConfig 阶段就被当配置错误拒绝，走不到这里，所以不设兜底分支。
  if (entry.tracking === 'in-repo') return 'in-repo，不是独立仓（归本仓 npm test --workspaces）'
  if (entry.tracking === 'ignored') return 'ignored，仅登记不管理（本仓不跑它的测试）'
  if (typeof entry.test !== 'string' || entry.test.trim() === '') return '未登记 test 命令（entry.test 为空）'
  return null
}

export async function runAll(root, options = {}) {
  const timeoutMs = options.timeoutMs || DEFAULT_TIMEOUT_MS
  const { projects } = await readConfig(root)
  const items = []
  const failures = []
  let ran = 0
  // 顺序执行：并行跑测试会互相抢 CPU，耗时与失败原因都不可信。
  for (const name of Object.keys(projects)) {
    const entry = projects[name]
    const reason = skipReason(entry)
    if (reason !== null) {
      items.push({ name, rc: null, ms: 0, tail: 'skipped：' + reason })
      continue
    }
    const outcome = await runCommand(join(root, entry.path), entry.test, timeoutMs)
    ran += 1
    items.push({ name, rc: outcome.rc, ms: outcome.ms, tail: outcome.tail })
    if (outcome.rc !== 0) failures.push(name)
  }
  return {
    exitCode: failures.length > 0 ? 1 : 0,
    result: { schema: 1, ran, items },
  }
}

function pad(text, width) {
  const value = String(text === null || text === undefined ? '-' : text)
  return value.length >= width ? value : value + ' '.repeat(width - value.length)
}

function renderHuman(result, options) {
  const columns = [['name', 24], ['rc', 9], ['耗时 ms', 12], ['失败首行', 40]]
  const lines = []
  lines.push('聚合测试（根：' + options.root + '，单条超时 ' + Math.round(options.timeoutMs / 1000) + ' 秒）')
  lines.push(columns.map((column) => pad(column[0], column[1])).join(''))
  lines.push('-'.repeat(columns.reduce((sum, column) => sum + column[1], 0)))
  for (const item of result.items) {
    const skipped = item.rc === null
    const cells = [item.name, skipped ? 'skipped' : String(item.rc), skipped ? '-' : String(item.ms), item.tail === '' ? '-' : item.tail]
    lines.push(cells.map((cell, index) => pad(cell, columns[index][1])).join(''))
  }
  const passed = result.items.filter((item) => item.rc === 0).length
  const failed = result.items.filter((item) => item.rc !== null && item.rc !== 0).length
  const skippedCount = result.items.filter((item) => item.rc === null).length
  lines.push('')
  lines.push('共 ' + result.items.length + ' 条登记：跑到 ' + result.ran + ' 个（通过 ' + passed + ' / 失败 ' + failed + ' / 跳过 ' + skippedCount + '）')
  lines.push('exit ' + options.exitCode + '（0 全绿；1 有失败；2 用法或配置错误）')
  lines.push('手动聚合工具：不进 commit 门禁，根 npm test 仍是各 workspace 包的既有入口。')
  return lines.join('\n')
}

// ---------------------------------------------------------------- 自证夹具（只写 os.tmpdir）

async function fixtureGit(cwd, args) {
  const outcome = await new Promise((done) => {
    const child = spawn('git', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] })
    let stderr = ''
    child.stderr.on('data', (chunk) => { stderr += chunk })
    child.on('error', (error) => done({ code: 125, stderr: String(error && error.message ? error.message : error) }))
    child.on('close', (code) => done({ code: code === null ? 125 : code, stderr }))
  })
  if (outcome.code !== 0) throw new Error('夹具 git ' + args.join(' ') + ' 失败：' + (firstFailureLine(outcome.stderr, '') || 'exit ' + outcome.code))
}

async function exists(target) {
  try {
    await stat(target)
    return true
  } catch {
    return false
  }
}

function fixtureEntry(fields) {
  return {
    name: fields.name,
    role: fields.role || 'package',
    kind: fields.kind || 'internal',
    tracking: fields.tracking,
    path: fields.path,
    test: fields.test === undefined ? null : fields.test,
  }
}

async function writeProjects(root, projects) {
  await writeFile(join(root, CONFIG_FILE), JSON.stringify({ schema: CONFIG_SCHEMA, projects }, null, 2) + '\n')
}

export async function selfTest() {
  const checks = []
  const tempDirs = []
  const check = (description, actual, expected) => {
    checks.push({ description, ok: JSON.stringify(actual) === JSON.stringify(expected), actual, expected })
  }
  const row = (result, name) => {
    const item = result.items.find((candidate) => candidate.name === name)
    return item === undefined ? { rc: '(缺条目)', ms: 0, tail: '' } : item
  }
  try {
    const base = await mkdtemp(join(tmpdir(), 'run-all-tests-selftest-'))
    tempDirs.push(base)
    for (const name of ['pass-repo', 'fail-repo', 'slow-repo', 'skip-repo']) {
      const dir = join(base, name)
      await mkdir(dir)
      await fixtureGit(dir, ['init', '-b', 'main'])
    }
    await writeFile(join(base, 'pass-repo', 'marker.txt'), 'ok\n')

    // 场景一：全绿 + skipped 不执行（in-repo 与 ignored 各一条，命令会落 marker，跑了就露）
    await writeProjects(base, {
      'pass-repo': fixtureEntry({ name: 'pass-repo', tracking: 'separate', path: 'pass-repo', test: 'test -f marker.txt' }),
      'skip-repo': fixtureEntry({ name: 'skip-repo', tracking: 'in-repo', path: 'skip-repo', test: 'touch ran-marker' }),
      'ignored-one': fixtureEntry({ name: 'ignored-one', tracking: 'ignored', path: 'skip-repo', test: 'touch ran-marker' }),
    })
    const green = await runAll(base, { timeoutMs: 5000 })
    check('全绿：退出码 0', green.exitCode, 0)
    check('全绿：ran 只计真正执行的条目', green.result.ran, 1)
    check('全绿：测试命令在该仓目录下执行（cwd 正确）', row(green.result, 'pass-repo').rc, 0)
    check('skipped：in-repo 条目不执行（marker 未生成）', await exists(join(base, 'skip-repo', 'ran-marker')), false)
    check('skipped：条目 rc 为 null 并附原因', row(green.result, 'skip-repo').rc, null)
    check('skipped：ignored 仅登记不管理（rc 仍为 null）', row(green.result, 'ignored-one').rc, null)

    // 场景二：失败透传 rc 与失败首行
    await writeProjects(base, {
      'pass-repo': fixtureEntry({ name: 'pass-repo', tracking: 'separate', path: 'pass-repo', test: 'test -f marker.txt' }),
      'fail-repo': fixtureEntry({ name: 'fail-repo', tracking: 'separate', path: 'fail-repo', test: 'echo boom >&2; exit 3' }),
    })
    const red = await runAll(base, { timeoutMs: 5000 })
    check('失败：退出码 1', red.exitCode, 1)
    check('失败：rc 透传子进程退出码', row(red.result, 'fail-repo').rc, 3)
    check('失败：tail 取 stderr 首行', row(red.result, 'fail-repo').tail, 'boom')

    // 场景三：超时按 124 记，且不挂在测试自己的 rc 上
    await writeProjects(base, {
      'slow-repo': fixtureEntry({ name: 'slow-repo', tracking: 'separate', path: 'slow-repo', test: 'sleep 5' }),
    })
    const slow = await runAll(base, { timeoutMs: 1000 })
    check('超时：rc 记为 124（shell timeout 约定）', row(slow.result, 'slow-repo').rc, 124)
    check('超时：退出码 1', slow.exitCode, 1)

    // 场景四：参数解析拒绝未知参数与非法超时
    let unknownRejected = false
    try { parseArgs(['--nope']) } catch (error) { unknownRejected = error instanceof UsageError }
    check('用法：未知参数抛 UsageError（rc 2 路径）', unknownRejected, true)
    let zeroRejected = false
    try { parseArgs(['--timeout', '0']) } catch (error) { zeroRejected = error instanceof UsageError }
    check('用法：--timeout 0 被拒', zeroRejected, true)

    // 场景五：未知 tracking 取值必须当配置错误抛出（入口层统一转 exit 2），不能静默走 skipped
    await writeProjects(base, {
      'odd-repo': fixtureEntry({ name: 'odd-repo', tracking: 'submodule', path: 'pass-repo', test: 'true' }),
    })
    let badError = null
    try {
      await runAll(base, { timeoutMs: 5000 })
    } catch (error) {
      badError = error
    }
    check('未知 tracking 取值按配置错误抛出（入口层转 exit 2），不静默 skipped', badError !== null && badError.name === 'UsageError', true)
    check('配置错误消息列出允许的三档 in-repo|separate|ignored', badError !== null && /in-repo\|separate\|ignored/.test(badError.message), true)
  } catch (error) {
    check('夹具构造/清理失败：' + String(error && error.message ? error.message : error), false, true)
  } finally {
    for (const dir of tempDirs) await rm(dir, { recursive: true, force: true })
  }
  const failed = checks.filter((item) => !item.ok)
  const lines = checks.map((item) => (item.ok ? 'PASS  ' : 'FAIL  ') + item.description + (item.ok ? '' : '（期望 ' + JSON.stringify(item.expected) + '，实得 ' + JSON.stringify(item.actual) + '）'))
  lines.push('')
  lines.push('self-test ' + (checks.length - failed.length) + '/' + checks.length + ' passed')
  return { ok: failed.length === 0, text: lines.join('\n') }
}

// ---------------------------------------------------------------- 入口

export function parseArgs(argv) {
  const options = { json: false, selfTest: false, help: false, timeoutMs: DEFAULT_TIMEOUT_MS }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--json') options.json = true
    else if (arg === '--self-test') options.selfTest = true
    else if (arg === '--help' || arg === '-h') options.help = true
    else if (arg === '--timeout') {
      const value = argv[index + 1]
      index += 1
      if (value === undefined) throw new UsageError('--timeout 后面要跟秒数（正整数）')
      if (!/^[1-9][0-9]*$/.test(value)) throw new UsageError('--timeout 必须是正整数秒（当前 ' + value + '）')
      options.timeoutMs = Number(value) * 1000
    } else throw new UsageError('未知参数：' + arg + '（可用：--json / --timeout <秒> / --self-test / --help）')
  }
  if (options.selfTest && (options.json || options.timeoutMs !== DEFAULT_TIMEOUT_MS)) {
    throw new UsageError('--self-test 只验证执行与汇总逻辑，不接受 --json / --timeout')
  }
  return options
}

const USAGE = [
  '用法：node scripts/run-all-tests.mjs [--timeout <秒>] [--json | --self-test | --help]',
  '',
  '  --timeout <秒>  单条测试的超时秒数（默认 900）',
  '  --json          输出机器可读对象 { schema: 1, ran, items }',
  '  --self-test     在 os.tmpdir() 用真 git 仓夹具自证 全绿 / 失败 / 超时 / skipped',
  '  --help, -h      显示本帮助',
  '',
  '退出码：0 全绿；1 有失败；2 用法错误或 projects.json 解析失败',
  '只跑 tracking=separate 且登记了 test 的条目；其余标 skipped 并给原因，不执行。',
].join('\n')

async function main(argv) {
  const options = parseArgs(argv)
  if (options.help) {
    console.log(USAGE)
    return 0
  }
  if (options.selfTest) {
    const outcome = await selfTest()
    console.log(outcome.text)
    return outcome.ok ? 0 : 1
  }
  const outcome = await runAll(ROOT, { timeoutMs: options.timeoutMs })
  if (options.json) console.log(JSON.stringify(outcome.result, null, 2))
  else console.log(renderHuman(outcome.result, { root: ROOT, timeoutMs: options.timeoutMs, exitCode: outcome.exitCode }))
  return outcome.exitCode
}

const invokedDirectly = process.argv[1] === fileURLToPath(import.meta.url)
if (invokedDirectly) {
  main(process.argv.slice(2))
    .then((code) => { process.exitCode = code })
    .catch((error) => {
      if (error instanceof UsageError) {
        console.error('用法/配置错误：' + error.message)
        console.error('提示：node scripts/run-all-tests.mjs --help')
      } else {
        console.error('内部错误：' + (error && error.stack ? error.stack : String(error)))
      }
      process.exitCode = 2
    })
}
