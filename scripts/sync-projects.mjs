#!/usr/bin/env node
/**
 * sync-projects.mjs — 按 projects.json 同步独立 git 仓（零依赖，Node >= 22）
 *
 * 为什么要有它：容器仓正从「单仓多包」拆成「多仓 + 聚合工程」。拆完后 tracking=separate 的
 * 子项目目录仍在聚合根里，但仓库是独立的：聚合根不能把它纳入自己的索引，也不能假装它不存在。
 * 本脚本只做一件事——把它们与远端对齐（clone / fetch），并把「本地 HEAD 是否停在登记的位置」
 * 显性化成一张表。它不改 projects.json，也不替你写提交。
 *
 * 三种 tracking 的边界（只有这三档，出现别的取值按配置错误处理，exit 2）：
 *   separate  独立 git 仓，目录在聚合根内；登记了 remote 才 fetch/checkout，没有 remote 只标 skipped；
 *   in-repo   由本仓跟踪，同步由本仓自己完成，这里只标 skipped；
 *   ignored   仅登记不管理，连 git -C 都不进。
 *
 * 用法与退出码：
 *   node scripts/sync-projects.mjs                人读表格；0 全 ok/skipped / 1 有异常 / 2 用法或配置错误
 *   node scripts/sync-projects.mjs --json         机器可读输出 { schema: 1, checked, items }
 *   node scripts/sync-projects.mjs --checkout     额外把 separate 仓 clone/checkout 到 expected_ref
 *   node scripts/sync-projects.mjs --self-test    在 os.tmpdir() 里用真 git 造夹具自证
 *
 * 写盘边界：fetch 只写 .git 里的对象与 refs，不动工作树，所以默认就跑；clone 会新建目录，
 * 因此只在显式 --checkout 时才做——否则目录不存在就只是 missing，交给操作者决定。
 */

import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const CONFIG_FILE = 'projects.json'
const CONFIG_SCHEMA = 1
const GIT_TIMEOUT_MS = 300000

/** 已登记的 tracking 取值。出现别的值说明登记表写错了，要显性报错而不是当 skipped 混过去。 */
const TRACKINGS = new Set(['in-repo', 'separate', 'ignored'])
/** 状态取值是输出契约，渲染与下游都按它判断，不要随手加新值。 */
const STATUSES = ['ok', 'drift', 'missing', 'needs-pin', 'skipped', 'error']
/** 只有这些状态算失败。needs-pin 是「待补登记」，不该让脚本变红。 */
const FAILING = new Set(['drift', 'missing', 'error'])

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
  if (entry.remote !== undefined && entry.remote !== null && typeof entry.remote !== 'string') {
    throw new UsageError(where + '.remote 必须是字符串或 null')
  }
  if (entry.expected_ref !== undefined && entry.expected_ref !== null && typeof entry.expected_ref !== 'string') {
    throw new UsageError(where + '.expected_ref 必须是字符串或 null')
  }
}

// ---------------------------------------------------------------- git 与磁盘事实

/**
 * 跑一次 git 并收集输出。故意不抛异常：这里的失败语义各不相同——fetch 失败是 error，
 * rev-parse 查不到只是「没有这个 ref」，调用点自己决定怎么解释。
 */
function git(args, options = {}) {
  const cwd = options.cwd ?? ROOT
  const timeout = options.timeoutMs ?? GIT_TIMEOUT_MS
  return new Promise((done) => {
    const child = spawn('git', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], timeout })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk) => { stdout += chunk })
    child.stderr.on('data', (chunk) => { stderr += chunk })
    child.on('error', (error) => done({ code: 125, stdout, stderr: String(error && error.message ? error.message : error), signal: null }))
    child.on('close', (code, signal) => done({ code: code === null ? 124 : code, stdout, stderr, signal }))
  })
}

function firstLine(text) {
  const lines = String(text === null || text === undefined ? '' : text).split(/\r?\n/)
  for (const line of lines) {
    const trimmed = line.trim()
    if (trimmed !== '') return trimmed
  }
  return ''
}

async function exists(target) {
  try {
    await stat(target)
    return true
  } catch {
    return false
  }
}

async function isGitRepo(dir) {
  const run = await git(['rev-parse', '--git-dir'], { cwd: dir })
  return run.code === 0
}

/**
 * 把 expected_ref 解析成本地 commit sha。先按字面量找（tag 与完整 sha 很快），
 * 找不到再试 origin/<ref>——fetch 之后远端分支已是本地 ref，这样不必先 checkout 就能比较。
 */
async function resolveExpectedRef(dir, ref) {
  const candidates = [ref, 'origin/' + ref, 'refs/remotes/origin/' + ref]
  for (const candidate of candidates) {
    const run = await git(['rev-parse', '--verify', '--quiet', candidate + '^{commit}'], { cwd: dir })
    if (run.code === 0) return run.stdout.trim()
  }
  return null
}

/**
 * 远端 HEAD 只作提示（本地是否跟上远端），不参与 drift 判定：远端推进不该被算成本地漂移。
 * 优先看 expected_ref 对应的远端分支，其次 origin/HEAD 与两个最常见默认分支。
 */
async function remoteHead(dir, expectedRef) {
  const candidates = []
  if (expectedRef !== null) candidates.push('refs/remotes/origin/' + expectedRef, expectedRef)
  candidates.push('refs/remotes/origin/HEAD', 'refs/remotes/origin/main', 'refs/remotes/origin/master')
  for (const candidate of candidates) {
    const run = await git(['rev-parse', '--short', '--verify', '--quiet', candidate], { cwd: dir })
    if (run.code === 0) return run.stdout.trim()
  }
  return null
}

// ---------------------------------------------------------------- 单条目处理

/**
 * 处理 tracking=separate 的一条登记：clone / fetch 是手段，产出是「本地 HEAD 与登记是否一致」。
 * 不在 --checkout 时写工作树（clone 也算写），这是本脚本与「同步工具」的区别：默认只观测。
 */
async function inspectSeparate(root, name, entry, options) {
  const expectedRef = typeof entry.expected_ref === 'string' && entry.expected_ref.trim() !== '' ? entry.expected_ref.trim() : null
  const item = {
    name,
    tracking: entry.tracking,
    path: entry.path,
    localHead: null,
    expectedRef,
    remoteHead: null,
    status: 'error',
    detail: '',
  }
  const notes = []
  const done = (status, detail) => {
    item.status = status
    item.detail = notes.concat(detail === '' ? [] : [detail]).join('；')
    return item
  }

  const remote = typeof entry.remote === 'string' ? entry.remote.trim() : ''
  if (remote === '') {
    // 没有 remote 就没有可同步的远端：那是「独立仓但根不跟踪」，不是失败——标 skipped 并写明原因，别当成配置错误变红。
    return done('skipped', '登记为 separate 但没有 remote，无可 clone/fetch；根不跟踪它的文件，补 remote 后才参与同步')
  }

  const dir = join(root, entry.path)
  const present = await exists(dir)
  if (!present) {
    if (!options.checkout) return done('missing', '目录不存在（未传 --checkout 不克隆，避免擅自写盘）')
    const clone = await git(['clone', remote, entry.path], { cwd: root })
    if (clone.code !== 0) return done('error', 'git clone 失败：' + (firstLine(clone.stderr) || 'exit ' + clone.code))
    notes.push('已 clone')
  } else if (!(await isGitRepo(dir))) {
    // 目录在但不是独立仓：可能是拆仓拆了一半，也可能是同名普通目录。两种都不该由脚本替你删。
    return done('error', '目录存在但不是 git 仓（确认后手工处理，脚本不动它）')
  } else {
    const fetch = await git(['fetch', '--all', '--prune', '--quiet'], { cwd: dir })
    if (fetch.code !== 0) return done('error', 'git fetch 失败：' + (firstLine(fetch.stderr) || 'exit ' + fetch.code))
  }

  const headFull = await git(['rev-parse', '--verify', '--quiet', 'HEAD'], { cwd: dir })
  item.remoteHead = await remoteHead(dir, expectedRef)
  if (headFull.code !== 0) {
    return done('error', '仓库没有可用的 HEAD 提交（空仓），无法判定是否停在 expected_ref')
  }
  item.localHead = headFull.stdout.trim().slice(0, 7)

  if (expectedRef === null) {
    // 没有 expected_ref 就没有「应停在哪」的依据：不 checkout、不报错，只提示补登记。
    return done('needs-pin', '未登记 expected_ref，不 checkout（补齐后可用 --checkout 对齐）')
  }

  if (options.checkout) {
    const pin = await git(['checkout', expectedRef], { cwd: dir })
    if (pin.code !== 0) return done('error', 'git checkout ' + expectedRef + ' 失败：' + (firstLine(pin.stderr) || 'exit ' + pin.code))
    const pinned = await git(['rev-parse', 'HEAD'], { cwd: dir })
    if (pinned.code === 0) item.localHead = pinned.stdout.trim().slice(0, 7)
    notes.push('已 checkout 到 ' + expectedRef)
  }

  const resolved = await resolveExpectedRef(dir, expectedRef)
  if (resolved === null) {
    return done('drift', '本地解析不到 expected_ref（' + expectedRef + '），本地 HEAD ' + item.localHead)
  }
  const current = await git(['rev-parse', 'HEAD'], { cwd: dir })
  const currentFull = current.code === 0 ? current.stdout.trim() : ''
  if (currentFull === resolved) return done('ok', '本地 HEAD 与 expected_ref 一致')
  return done('drift', '本地 HEAD ' + item.localHead + ' 与 expected_ref ' + expectedRef + '（' + resolved.slice(0, 7) + '）不符，需 --checkout 对齐')
}

/** tracking 不是 separate 的条目：脚本只解释为什么不碰它，绝不 git -C 进去。 */
function skipItem(name, entry) {
  const reason = entry.tracking === 'in-repo' ? '由本仓跟踪' : 'ignored，仅登记不管理，本仓不跟踪'
  const expectedRef = typeof entry.expected_ref === 'string' && entry.expected_ref.trim() !== '' ? entry.expected_ref.trim() : null
  return { name, tracking: entry.tracking, path: entry.path, localHead: null, expectedRef, remoteHead: null, status: 'skipped', detail: reason }
}

// ---------------------------------------------------------------- 真实运行

export async function run(root, options = {}) {
  const checkout = options.checkout === true
  const { projects } = await readConfig(root)
  const items = []
  // 顺序执行：多个仓同时 fetch 会把失败原因搅在一起，也容易撞上远端限流。
  for (const name of Object.keys(projects)) {
    const entry = projects[name]
    items.push(entry.tracking === 'separate' ? await inspectSeparate(root, name, entry, { checkout }) : skipItem(name, entry))
  }
  const failed = items.filter((item) => FAILING.has(item.status))
  return {
    exitCode: failed.length > 0 ? 1 : 0,
    result: { schema: 1, checked: items.length, items },
  }
}

function pad(text, width) {
  const value = String(text === null || text === undefined ? '-' : text)
  return value.length >= width ? value : value + ' '.repeat(width - value.length)
}

function renderHuman(result, options) {
  const columns = [['name', 24], ['tracking', 11], ['local HEAD', 13], ['expected_ref', 24], ['remote HEAD', 13], ['状态', 10]]
  const lines = []
  lines.push('projects.json 同步（根：' + options.root + '，模式：' + (options.checkout ? '--checkout（会 clone/checkout）' : '只 fetch（不写工作树）') + '）')
  lines.push(columns.map((column) => pad(column[0], column[1])).join(''))
  lines.push('-'.repeat(columns.reduce((sum, column) => sum + column[1], 0)))
  for (const item of result.items) {
    const cells = [item.name, item.tracking, item.localHead, item.expectedRef, item.remoteHead, item.status]
    lines.push(cells.map((cell, index) => pad(cell, columns[index][1])).join(''))
    if (item.detail !== '') lines.push('    ' + item.detail)
  }
  const counts = new Map(STATUSES.map((status) => [status, 0]))
  for (const item of result.items) counts.set(item.status, (counts.get(item.status) || 0) + 1)
  const summary = STATUSES.filter((status) => (counts.get(status) || 0) > 0).map((status) => status + ' ' + counts.get(status)).join(' / ')
  lines.push('')
  lines.push('共 ' + result.checked + ' 条登记：' + summary)
  lines.push('exit ' + options.exitCode + '（0 全 ok/skipped；1 存在 drift/missing/error；2 用法或配置错误）')
  if ((counts.get('skipped') || 0) > 0) lines.push('skipped 的条目各有 owner：in-repo 归本仓索引，ignored 只是登记，separate 缺 remote 则无远端可同步；脚本只在 separate 登记了 remote 时才进它的 git。')
  return lines.join('\n')
}

// ---------------------------------------------------------------- 自证夹具（只写 os.tmpdir）

async function fixtureGit(cwd, args) {
  const run = await git(args, { cwd })
  if (run.code !== 0) {
    throw new Error('夹具 git ' + args.join(' ') + ' 失败：' + (firstLine(run.stderr) || 'exit ' + run.code))
  }
  return run
}

/** 造一个带一个提交的裸仓（充当 remote），返回其默认分支 HEAD sha。 */
async function makeRemote(base) {
  const remoteDir = join(base, 'remote.git')
  await fixtureGit(base, ['init', '--bare', remoteDir])
  const seed = join(base, 'seed')
  await mkdir(seed)
  await fixtureGit(seed, ['init', '-b', 'main'])
  await writeFile(join(seed, 'README.md'), 'fixture\n')
  await fixtureGit(seed, ['add', '-A'])
  await fixtureGit(seed, ['-c', 'user.name=self-test', '-c', 'user.email=self-test@example.invalid', 'commit', '--quiet', '-m', 'init'])
  const head = (await fixtureGit(seed, ['rev-parse', 'HEAD'])).stdout.trim()
  await fixtureGit(seed, ['push', '--quiet', remoteDir, 'HEAD:refs/heads/main'])
  await fixtureGit(remoteDir, ['symbolic-ref', 'HEAD', 'refs/heads/main'])
  return { remoteDir, head }
}

async function cloneInto(base, remoteDir, name) {
  await fixtureGit(base, ['clone', '--quiet', remoteDir, name])
  return join(base, name)
}

async function commitLocal(dir, message) {
  await writeFile(join(dir, 'local.txt'), 'local\n')
  await fixtureGit(dir, ['add', '-A'])
  await fixtureGit(dir, ['-c', 'user.name=self-test', '-c', 'user.email=self-test@example.invalid', 'commit', '--quiet', '-m', message])
}

function fixtureEntry(fields) {
  return {
    name: fields.name,
    role: fields.role || 'package',
    kind: fields.kind || 'internal',
    tracking: fields.tracking,
    path: fields.path,
    remote: fields.remote === undefined ? null : fields.remote,
    expected_ref: fields.expected_ref === undefined ? null : fields.expected_ref,
    test: null,
  }
}

async function writeProjects(root, projects) {
  await writeFile(join(root, CONFIG_FILE), JSON.stringify({ schema: CONFIG_SCHEMA, projects }, null, 2) + '\n')
}

function statusOf(result, name) {
  const item = result.items.find((candidate) => candidate.name === name)
  return item === undefined ? '(缺条目)' : item.status
}

export async function selfTest() {
  const checks = []
  const tempDirs = []
  const check = (description, actual, expected) => {
    checks.push({ description, ok: JSON.stringify(actual) === JSON.stringify(expected), actual, expected })
  }
  try {
    // 夹具一：一份登记同时覆盖 ok / drift / needs-pin / missing / separate 缺 remote（skipped）/ skipped
    const base = await mkdtemp(join(tmpdir(), 'sync-projects-selftest-'))
    tempDirs.push(base)
    const { remoteDir, head } = await makeRemote(base)
    await cloneInto(base, remoteDir, 'ok-repo')
    const driftDir = await cloneInto(base, remoteDir, 'drift-repo')
    await commitLocal(driftDir, 'local drift')
    await cloneInto(base, remoteDir, 'pin-repo')
    await writeProjects(base, {
      'in-repo-one': fixtureEntry({ name: 'in-repo-one', tracking: 'in-repo', path: 'in-repo-one' }),
      'ok-repo': fixtureEntry({ name: 'ok-repo', tracking: 'separate', path: 'ok-repo', remote: remoteDir, expected_ref: head }),
      'drift-repo': fixtureEntry({ name: 'drift-repo', tracking: 'separate', path: 'drift-repo', remote: remoteDir, expected_ref: head }),
      'pin-repo': fixtureEntry({ name: 'pin-repo', tracking: 'separate', path: 'pin-repo', remote: remoteDir }),
      'ghost-repo': fixtureEntry({ name: 'ghost-repo', tracking: 'separate', path: 'ghost-repo', remote: remoteDir, expected_ref: head }),
      'no-remote': fixtureEntry({ name: 'no-remote', tracking: 'separate', path: 'ok-repo' }),
      'ignored-one': fixtureEntry({ name: 'ignored-one', tracking: 'ignored', path: 'ignored-one' }),
    })

    const dry = await run(base)
    check('ok：本地 HEAD 与 expected_ref 一致', statusOf(dry.result, 'ok-repo'), 'ok')
    check('drift：本地多一个提交，HEAD 离开登记位置', statusOf(dry.result, 'drift-repo'), 'drift')
    check('needs-pin：separate 缺 expected_ref，不 checkout 也不报错', statusOf(dry.result, 'pin-repo'), 'needs-pin')
    check('missing：目录不存在且未传 --checkout（不克隆）', statusOf(dry.result, 'ghost-repo'), 'missing')
    check('skipped：separate 缺 remote，无远端可同步而不是报错', statusOf(dry.result, 'no-remote'), 'skipped')
    check('skipped：in-repo 不归本脚本管', statusOf(dry.result, 'in-repo-one'), 'skipped')
    check('skipped：ignored 仅登记不管理', statusOf(dry.result, 'ignored-one'), 'skipped')
    check('整体退出码为 1（drift/missing 才是失败来源，缺 remote 不算）', dry.exitCode, 1)
    check('checked 计数等于登记条目数', dry.result.checked, 7)
    check('默认模式不克隆：missing 目录仍然不存在', await exists(join(base, 'ghost-repo')), false)

    // 夹具二：--checkout——missing 的仓 clone 后 checkout 到位转 ok；drift 的仓对齐后转 ok
    const pinned = await run(base, { checkout: true })
    check('--checkout：missing 目录 clone 后转 ok', statusOf(pinned.result, 'ghost-repo'), 'ok')
    check('--checkout：drift 仓 checkout 到 expected_ref 后转 ok', statusOf(pinned.result, 'drift-repo'), 'ok')
    check('--checkout：缺 expected_ref 仍然 needs-pin', statusOf(pinned.result, 'pin-repo'), 'needs-pin')
    check('--checkout：缺 remote 的条目仍 skipped（不 clone）', statusOf(pinned.result, 'no-remote'), 'skipped')

    // 夹具三：干净场景——只有 ok/skipped/needs-pin 时退出码 0（needs-pin 不算失败）
    const cleanBase = await mkdtemp(join(tmpdir(), 'sync-projects-clean-'))
    tempDirs.push(cleanBase)
    await writeProjects(cleanBase, {
      'ok-repo': fixtureEntry({ name: 'ok-repo', tracking: 'separate', path: 'ok-repo', remote: remoteDir, expected_ref: head }),
      'pin-repo': fixtureEntry({ name: 'pin-repo', tracking: 'separate', path: 'pin-repo', remote: remoteDir }),
      'in-repo-one': fixtureEntry({ name: 'in-repo-one', tracking: 'in-repo', path: 'in-repo-one' }),
    })
    const clean = await run(cleanBase, { checkout: true })
    check('干净场景全部 ok/skipped/needs-pin 时退出码 0', clean.exitCode, 0)
    check('干净场景：clone 出来的仓停在 expected_ref', statusOf(clean.result, 'ok-repo'), 'ok')

    // 夹具四：未知 tracking 取值必须当配置错误抛出（入口层统一转成 exit 2），不能静默按 skipped 混过去
    const badBase = await mkdtemp(join(tmpdir(), 'sync-projects-bad-tracking-'))
    tempDirs.push(badBase)
    await writeProjects(badBase, {
      'submodule-one': fixtureEntry({ name: 'submodule-one', tracking: 'submodule', path: 'submodule-one' }),
    })
    let badError = null
    try {
      await run(badBase)
    } catch (error) {
      badError = error
    }
    check('未知 tracking 取值按配置错误抛出（入口层转 exit 2），不静默 skipped', badError !== null && badError.name === 'UsageError', true)
    check('配置错误消息列出允许的三档 in-repo|separate|ignored', badError !== null && /in-repo\|separate\|ignored/.test(badError.message), true)
  } catch (error) {
    // 夹具自己坏了也要算一次失败，而不是把异常吞成「内部错误」糊过去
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
  const options = { json: false, checkout: false, selfTest: false, help: false }
  for (const arg of argv) {
    if (arg === '--json') options.json = true
    else if (arg === '--checkout') options.checkout = true
    else if (arg === '--self-test') options.selfTest = true
    else if (arg === '--help' || arg === '-h') options.help = true
    else throw new UsageError('未知参数：' + arg + '（可用：--json / --checkout / --self-test / --help）')
  }
  if (options.selfTest && (options.json || options.checkout)) {
    throw new UsageError('--self-test 只验证判定逻辑，不接受 --json / --checkout')
  }
  return options
}

const USAGE = [
  '用法：node scripts/sync-projects.mjs [--checkout] [--json | --self-test | --help]',
  '',
  '  --checkout   separate 仓目录缺失时 clone、并按 expected_ref checkout（唯一会写仓库工作树的模式）',
  '  --json       输出机器可读对象 { schema: 1, checked, items }',
  '  --self-test  在 os.tmpdir() 用真 git 夹具自证 ok / drift / missing / needs-pin / skipped（含 separate 缺 remote）',
  '  --help, -h   显示本帮助',
  '',
  '退出码：0 全 ok/skipped；1 存在 drift/missing/error；2 用法错误或 projects.json 解析失败',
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
  const outcome = await run(ROOT, { checkout: options.checkout })
  if (options.json) console.log(JSON.stringify(outcome.result, null, 2))
  else console.log(renderHuman(outcome.result, { root: ROOT, checkout: options.checkout, exitCode: outcome.exitCode }))
  return outcome.exitCode
}

const invokedDirectly = process.argv[1] === fileURLToPath(import.meta.url)
if (invokedDirectly) {
  main(process.argv.slice(2))
    .then((code) => { process.exitCode = code })
    .catch((error) => {
      if (error instanceof UsageError) {
        console.error('用法/配置错误：' + error.message)
        console.error('提示：node scripts/sync-projects.mjs --help')
      } else {
        console.error('内部错误：' + (error && error.stack ? error.stack : String(error)))
      }
      process.exitCode = 2
    })
}
