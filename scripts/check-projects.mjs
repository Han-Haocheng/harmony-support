#!/usr/bin/env node
/**
 * check-projects.mjs — 子项目登记一致性校验（零依赖，Node >= 22）
 *
 * 三个真源必须互相自洽：
 *   1. projects.json                                机器可读登记
 *   2. git 索引 / git 忽略规则 / 子目录自带的 .git     磁盘事实
 *   3. docs/projects.md 的登记表                      人读登记
 *
 * 断言（五条）：
 *   a) tracking=in-repo：该 path 下的文件必须全部在根仓 git 索引里（git ls-files 非空）；
 *   b) tracking=separate：该 path 必须自成 git 仓（git -C <path> rev-parse --git-dir 成功、输出非空，
 *      且 .git 就在该目录下），根仓索引里不得有该 path 下任何文件，并且必须被根 ignore 规则命中；
 *   c) tracking=separate：remote 必须是 http(s):// 或 git@ 形式的合法仓库地址，
 *      且与子仓实际配置的 origin 一致（git -C <path> remote get-url origin 读出后归一化比对）；
 *   d) tracking=ignored：该 path 必须被根 ignore 规则命中（git check-ignore）；
 *   e) docs/projects.md 登记表的名字集合必须与 projects.json 的键集合完全相等。
 *
 * 用法与退出码：
 *   node scripts/check-projects.mjs             人读清单；0 通过 / 1 断言失败 / 2 用法或配置错误
 *   node scripts/check-projects.mjs --json      机器输出（同上退出码）
 *   node scripts/check-projects.mjs --self-test 自证：内存夹具 + os.tmpdir() 下的真 git 仓夹具
 */

import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const CONFIG_FILE = 'projects.json'
const DOCS_FILE = join('docs', 'projects.md')

const ROLES = new Set(['package', 'packaging', 'design', 'external'])
const KINDS = new Set(['internal', 'external'])
const TRACKINGS = new Set(['in-repo', 'separate', 'ignored'])

/** 用法/配置错误：退出码 2。 */
class UsageError extends Error {
  constructor(message) {
    super(message)
    this.name = 'UsageError'
  }
}

const ASSERTIONS = [
  { id: 'in-repo-tracked', title: 'tracking=in-repo 的目录必须在 git 索引里' },
  { id: 'separate-self-contained', title: 'tracking=separate 必须自成独立仓、根不跟踪、且被忽略' },
  { id: 'separate-remote', title: 'tracking=separate 的 remote 必须合法且等于子仓 origin' },
  { id: 'ignored-rule', title: 'tracking=ignored 的目录必须被 git 忽略' },
  { id: 'docs-names', title: 'docs/projects.md 登记表名字集合 = projects.json 键集合' },
]

// ---------------------------------------------------------------- 配置读取与校验

function readConfig(root) {
  const file = join(root, CONFIG_FILE)
  let raw
  try {
    raw = readFileSync(file, 'utf8')
  } catch {
    throw new UsageError(`读不到 ${CONFIG_FILE}：${file}`)
  }
  let doc
  try {
    doc = JSON.parse(raw)
  } catch (error) {
    throw new UsageError(`${CONFIG_FILE} 不是合法 JSON：${error.message}`)
  }
  const projects = doc?.projects
  if (projects === null || typeof projects !== 'object' || Array.isArray(projects)) {
    throw new UsageError(`${CONFIG_FILE} 缺少 projects 对象`)
  }
  const names = Object.keys(projects)
  if (names.length === 0) throw new UsageError(`${CONFIG_FILE}.projects 为空`)
  for (const name of names) checkEntry(name, projects[name])
  return { schema: doc.schema ?? null, updatedAt: doc.updated_at ?? null, projects }
}

function checkEntry(key, entry) {
  const where = `projects.${key}`
  if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
    throw new UsageError(`${where} 必须是对象`)
  }
  if (entry.name !== key) throw new UsageError(`${where}.name 必须等于键名（${key}）`)
  if (!ROLES.has(entry.role)) throw new UsageError(`${where}.role 必须是 package|packaging|design|external（当前 ${entry.role}）`)
  if (!KINDS.has(entry.kind)) throw new UsageError(`${where}.kind 必须是 internal|external（当前 ${entry.kind}）`)
  if (!TRACKINGS.has(entry.tracking)) throw new UsageError(`${where}.tracking 必须是 in-repo|separate|ignored（当前 ${entry.tracking}）`)
  const path = entry.path
  if (typeof path !== 'string' || path.trim() === '') throw new UsageError(`${where}.path 必须是非空字符串`)
  if (path.startsWith('/') || path.includes('..')) throw new UsageError(`${where}.path 必须是仓内相对路径（当前 ${path}）`)
  if (entry.summary !== undefined && typeof entry.summary !== 'string') throw new UsageError(`${where}.summary 必须是字符串`)
  for (const list of ['entry', 'docs']) {
    if (entry[list] !== undefined && !Array.isArray(entry[list])) throw new UsageError(`${where}.${list} 必须是数组`)
  }
  if (entry.test !== undefined && entry.test !== null && typeof entry.test !== 'string') {
    throw new UsageError(`${where}.test 必须是字符串或 null`)
  }
}

// ---------------------------------------------------------------- 磁盘事实

function gitTrackedCount(root, rel) {
  let out
  try {
    out = execFileSync('git', ['ls-files', '-z', '--', rel], {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
  } catch (error) {
    throw new UsageError(`git ls-files 失败（${rel}）：${error.message}`)
  }
  return out.split('\0').filter(Boolean).length
}

function gitIgnoreRule(root, rel) {
  const run = spawnSync('git', ['check-ignore', '-v', '--', rel], { cwd: root, encoding: 'utf8' })
  if (run.error) throw new UsageError(`git check-ignore 无法执行：${run.error.message}`)
  if (run.status === 0) {
    const line = String(run.stdout || '').split('\n')[0]
    const rule = line.split('\t')[0] ?? ''
    return { ignored: true, rule }
  }
  if (run.status === 1) return { ignored: false, rule: '' }
  throw new UsageError(`git check-ignore 失败（${rel}）：${String(run.stderr || '').trim() || `exit ${run.status}`}`)
}

/**
 * 判定某个 path 是否「自成一个 git 仓」。
 *
 * 只看 rev-parse 的 rc 不够：path 若是上级仓的普通子目录，git -C <path> rev-parse --git-dir
 * 同样 rc 0 并输出上级仓的 .git（绝对路径）。所以额外要求 .git 就在该目录下，
 * 才能真正区分「自己的仓」与「继承自上级仓」。
 */
function gitRepoAt(root, rel) {
  const abs = join(root, rel)
  if (!existsSync(abs)) return { exists: false, isRepo: false, gitDir: '' }
  const run = spawnSync('git', ['-C', abs, 'rev-parse', '--git-dir'], { encoding: 'utf8' })
  if (run.error) throw new UsageError(`git rev-parse 无法执行（${rel}）：${run.error.message}`)
  const gitDir = String(run.stdout || '').trim()
  if (run.status !== 0 || gitDir === '') return { exists: true, isRepo: false, gitDir: '' }
  return { exists: true, isRepo: existsSync(join(abs, '.git')), gitDir }
}

/** 读子仓自己配置的 origin。读不到是判红素材而不是用法错误，所以返回原因、不抛错。 */
function gitOriginUrl(root, rel) {
  const abs = join(root, rel)
  if (!existsSync(abs)) return { origin: null, error: `目录不存在（${rel}）` }
  const result = spawnSync('git', ['-C', abs, 'remote', 'get-url', 'origin'], { encoding: 'utf8' })
  if (result.error) throw new UsageError(`git remote get-url 无法执行（${rel}）：${result.error.message}`)
  if (result.status !== 0) {
    const hint = String(result.stderr || '').trim().split('\n')[0]
    return { origin: null, error: `git -C ${rel} remote get-url origin 退出 ${result.status}${hint ? `（${hint}）` : ''}` }
  }
  const origin = String(result.stdout || '').trim()
  if (origin === '') return { origin: null, error: `git -C ${rel} remote get-url origin 输出为空` }
  return { origin, error: '' }
}

// ---------------------------------------------------------------- docs 登记表解析

function splitRow(line) {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '')
  return trimmed.split('|').map((cell) => cell.trim())
}

function normalizeCell(cell) {
  return String(cell ?? '')
    .replace(/`/g, '')
    .replace(/\*\*/g, '')
    .trim()
}

/**
 * 取「首列为 名字 / name / 项目」的 Markdown 表格第一列，跳过表头与分隔行。
 * 只认第一张这样的表：docs/projects.md 的登记表就是契约对象。
 */
function parseDocNames(text) {
  const names = []
  let inTable = false
  for (const line of text.split(/\r?\n/)) {
    const isRow = line.trim().startsWith('|')
    if (!isRow) {
      if (inTable) break
      continue
    }
    const cells = splitRow(line)
    if (!inTable) {
      if (/^(名字|名称|name|项目)$/i.test(normalizeCell(cells[0]))) inTable = true
      continue
    }
    if (/^:?-{2,}:?$/.test(String(cells[0] ?? '').replace(/\s/g, ''))) continue
    const name = normalizeCell(cells[0])
    if (name !== '') names.push(name)
  }
  return names
}

function readDocNames(root) {
  const file = join(root, DOCS_FILE)
  let raw
  try {
    raw = readFileSync(file, 'utf8')
  } catch {
    throw new UsageError(`读不到 ${DOCS_FILE}：${file}`)
  }
  const names = parseDocNames(raw)
  if (names.length === 0) {
    throw new UsageError(`${DOCS_FILE} 里找不到首列为「名字」的登记表`)
  }
  return names
}

// ---------------------------------------------------------------- 纯判定（自证入口）

/** separate 条目的逐个失败原因，必须能一眼看出是缺 .git / 根索引有文件 / ignore 未命中。 */
function describeSeparate(entry, repo, count, hit) {
  const problems = []
  if (!repo.exists) {
    problems.push(`目录不存在：${entry.path}`)
  } else if (!repo.isRepo) {
    problems.push(
      repo.gitDir
        ? `缺 .git：${entry.path} 不是独立仓（rev-parse 得到 ${repo.gitDir}，来自上级仓）`
        : `缺 .git：${entry.path} 不是 git 仓（rev-parse 失败）`,
    )
  }
  if (count > 0) problems.push(`根索引里有 ${count} 个文件（separate 只登记、不跟踪，应全部移出根索引）`)
  if (hit.ignored !== true) problems.push(`ignore 未命中：根 .gitignore 没有命中 ${entry.path} 的规则`)
  if (problems.length > 0) return { ok: false, detail: problems.join('；') }
  return { ok: true, detail: `独立仓（${entry.path}/.git）；根索引 0 个文件；被忽略${hit.rule ? `（${hit.rule}）` : ''}` }
}

// ---------------------------------------------------------------- remote 归一化与比对

/** 把 http(s):// / git@host:path / ssh://[user@]host/path 拆成 scheme + host + rest；别的写法返回 null。 */
function matchRemote(text) {
  let matched = /^(https?):\/\/([^/\s]+)\/(.+)$/.exec(text)
  if (matched !== null) return { scheme: matched[1], host: matched[2], rest: matched[3] }
  matched = /^git@([^:/\s]+):(.+)$/.exec(text)
  if (matched !== null) return { scheme: 'git@', host: matched[1], rest: matched[2] }
  matched = /^ssh:\/\/(?:[^@/\s]+@)?([^/\s]+)\/(.+)$/.exec(text)
  if (matched !== null) return { scheme: 'ssh', host: matched[1], rest: matched[2] }
  return null
}

/**
 * 归一化 remote 用于比对：host 小写（域名大小写不敏感），path 逐字保留（owner/repo 大小写算差异），
 * 去掉结尾的 / 与 .git。null / 空串 / 相对路径一律判格式非法。
 */
function parseRemote(raw) {
  if (raw === null || raw === undefined) return { ok: false, reason: 'remote 为 null（应为仓库地址字符串）' }
  if (typeof raw !== 'string') return { ok: false, reason: `remote 不是字符串（当前 ${typeof raw}）` }
  const text = raw.trim()
  if (text === '') return { ok: false, reason: 'remote 为空串' }
  const matched = matchRemote(text)
  if (matched === null) {
    return { ok: false, reason: `remote 既不是 http(s):// 也不是 git@ 形式（当前 ${text}），疑似相对路径或裸字符串` }
  }
  const segments = matched.rest.replace(/\/+$/, '').split('/').filter(Boolean)
  if (segments.length < 2) return { ok: false, reason: `remote 缺少 owner/repo 两段路径（当前 ${text}）` }
  const host = matched.host.toLowerCase()
  const path = segments.join('/').replace(/\.git$/, '')
  return { ok: true, scheme: matched.scheme, host, path, canonical: `${host}/${path}`, raw: text }
}

/** separate 条目的 remote 判定：格式非法 / 子仓没有 origin / 与 origin 不一致，三种原因分开写清。 */
function describeRemote(entry, fact) {
  const registered = parseRemote(entry.remote)
  const origin = fact ?? { origin: null, error: '未采集到子仓 origin' }
  const problems = []
  if (!registered.ok) problems.push(`格式非法：${registered.reason}`)
  if (origin.origin === null || origin.origin === undefined) {
    problems.push(`子仓没有 origin：${origin.error || '未采集到 origin'}`)
  } else {
    const actual = parseRemote(origin.origin)
    if (!actual.ok) {
      problems.push(`子仓 origin 格式非法：${actual.reason}`)
    } else if (registered.ok && registered.canonical !== actual.canonical) {
      problems.push(
        `与子仓 origin 不一致（登记 ${registered.raw} / 实际 ${actual.raw}；归一化后 登记 ${registered.canonical} / 实际 ${actual.canonical}）`,
      )
    }
  }
  if (problems.length > 0) return { ok: false, detail: problems.join('；') }
  const actual = parseRemote(origin.origin)
  const same = registered.raw === actual.raw
  const schemeNote = registered.scheme === actual.scheme ? '' : `；归一化：登记 ${registered.scheme} 写法 → 实际 ${actual.scheme} 写法`
  return { ok: true, detail: `remote ${registered.raw} 与子仓 origin ${same ? '逐字一致' : '归一化后等价'}${schemeNote}` }
}

/**
 * 三方对账的纯函数：不碰磁盘，夹具可直接构造。
 * tracked:  Map<name, number>                          根仓索引里该 path 下的文件数
 * ignored:  Map<name, {ignored, rule}>                 根 ignore 规则命中情况
 * separate: Map<name, {exists, isRepo, gitDir}>        path 是否自成 git 仓
 * remotes:  Map<name, {origin, error}>                 子仓 git remote get-url origin 的结果
 * docNames: string[]
 */
export function evaluate({ projects, tracked, ignored, separate, remotes, docNames }) {
  const names = Object.keys(projects)
  const factOf = (map, name, fallback) => (map instanceof Map ? map.get(name) : undefined) ?? fallback

  const rowsInRepo = names
    .filter((name) => projects[name].tracking === 'in-repo')
    .map((name) => {
      const count = factOf(tracked, name, 0)
      return {
        name,
        path: projects[name].path,
        ok: count > 0,
        detail: count > 0 ? `git 索引 ${count} 个文件` : '目录下没有任何文件在 git 索引里',
      }
    })

  const rowsSeparate = names
    .filter((name) => projects[name].tracking === 'separate')
    .map((name) => {
      const entry = projects[name]
      const repo = factOf(separate, name, { exists: false, isRepo: false, gitDir: '' })
      const count = factOf(tracked, name, 0)
      const hit = factOf(ignored, name, { ignored: false, rule: '' })
      const verdict = describeSeparate(entry, repo, count, hit)
      return { name, path: entry.path, ok: verdict.ok, detail: verdict.detail }
    })

  const rowsRemote = names
    .filter((name) => projects[name].tracking === 'separate')
    .map((name) => {
      const entry = projects[name]
      const fact = factOf(remotes, name, { origin: null, error: '未采集到子仓 origin' })
      const verdict = describeRemote(entry, fact)
      return { name, path: entry.path, ok: verdict.ok, detail: verdict.detail }
    })

  const rowsIgnored = names
    .filter((name) => projects[name].tracking === 'ignored')
    .map((name) => {
      const hit = factOf(ignored, name, { ignored: false, rule: '' })
      return {
        name,
        path: projects[name].path,
        ok: hit.ignored === true,
        detail: hit.ignored === true ? `被忽略${hit.rule ? `（${hit.rule}）` : ''}` : '未被任何 git 忽略规则命中',
      }
    })

  const keys = new Set(names)
  const docs = new Set(docNames)
  const missing = [...keys].filter((name) => !docs.has(name)).sort()
  const extra = [...docs].filter((name) => !keys.has(name)).sort()
  const duplicated = [...new Set(docNames.filter((name, index) => docNames.indexOf(name) !== index))].sort()
  const docsOk = missing.length === 0 && extra.length === 0 && duplicated.length === 0

  return {
    assertions: [
      {
        id: ASSERTIONS[0].id,
        title: ASSERTIONS[0].title,
        ok: rowsInRepo.every((row) => row.ok),
        items: rowsInRepo,
      },
      {
        id: ASSERTIONS[1].id,
        title: ASSERTIONS[1].title,
        ok: rowsSeparate.every((row) => row.ok),
        items: rowsSeparate,
      },
      {
        id: ASSERTIONS[2].id,
        title: ASSERTIONS[2].title,
        ok: rowsRemote.every((row) => row.ok),
        items: rowsRemote,
      },
      {
        id: ASSERTIONS[3].id,
        title: ASSERTIONS[3].title,
        ok: rowsIgnored.every((row) => row.ok),
        items: rowsIgnored,
      },
      {
        id: ASSERTIONS[4].id,
        title: ASSERTIONS[4].title,
        ok: docsOk,
        missing,
        extra,
        duplicated,
        keys: [...keys].sort(),
        docs: [...docs].sort(),
      },
    ],
  }
}

// ---------------------------------------------------------------- 真实运行

function collectFacts(root, projects) {
  const tracked = new Map()
  const ignored = new Map()
  const separate = new Map()
  const remotes = new Map()
  for (const name of Object.keys(projects)) {
    const entry = projects[name]
    if (entry.tracking === 'in-repo') {
      tracked.set(name, gitTrackedCount(root, entry.path))
    } else if (entry.tracking === 'separate') {
      tracked.set(name, gitTrackedCount(root, entry.path))
      separate.set(name, gitRepoAt(root, entry.path))
      ignored.set(name, gitIgnoreRule(root, entry.path))
      remotes.set(name, gitOriginUrl(root, entry.path))
    } else {
      ignored.set(name, gitIgnoreRule(root, entry.path))
    }
  }
  return { tracked, ignored, separate, remotes }
}

function run(root) {
  const { schema, updatedAt, projects } = readConfig(root)
  const names = Object.keys(projects)
  const { tracked, ignored, separate, remotes } = collectFacts(root, projects)
  const docNames = readDocNames(root)
  const { assertions } = evaluate({ projects, tracked, ignored, separate, remotes, docNames })
  return {
    schema,
    updatedAt,
    root,
    projects: names.map((name) => ({
      name,
      role: projects[name].role,
      kind: projects[name].kind,
      path: projects[name].path,
      tracking: projects[name].tracking,
      remote: projects[name].remote ?? null,
    })),
    assertions,
    ok: assertions.every((assertion) => assertion.ok),
  }
}

function renderHuman(result) {
  const lines = []
  lines.push(`projects.json 一致性校验（根：${result.root}）`)
  lines.push(`登记 ${result.projects.length} 个子项目：${result.projects.map((p) => `${p.name}[${p.tracking}]`).join('、')}`)
  lines.push('')
  result.assertions.forEach((assertion, index) => {
    lines.push(`[${index + 1}/${result.assertions.length}] ${assertion.title}  ${assertion.ok ? 'OK' : 'FAIL'}`)
    if (assertion.items) {
      for (const row of assertion.items) {
        lines.push(`  ${row.ok ? 'ok  ' : 'fail'} ${row.name.padEnd(22)} ${row.detail}`)
      }
      if (assertion.items.length === 0) lines.push('  （本仓无此类条目）')
    } else {
      lines.push(`  projects.json：${assertion.keys.join(', ')}`)
      lines.push(`  docs/projects.md：${assertion.docs.join(', ')}`)
      if (assertion.missing.length > 0) lines.push(`  缺（json 有、docs 没有）：${assertion.missing.join(', ')}`)
      if (assertion.extra.length > 0) lines.push(`  多（docs 有、json 没有）：${assertion.extra.join(', ')}`)
      if (assertion.duplicated.length > 0) lines.push(`  重复：${assertion.duplicated.join(', ')}`)
    }
    lines.push('')
  })
  const passed = result.assertions.filter((assertion) => assertion.ok).length
  lines.push(`结果 ${result.ok ? '通过' : '失败'}：${passed}/${result.assertions.length} 条断言通过（exit ${result.ok ? 0 : 1}）`)
  return lines.join('\n')
}

// ---------------------------------------------------------------- 自证

const FIXTURE_BASE = {
  name: '',
  role: 'package',
  kind: 'internal',
  path: 'pkg',
  tracking: 'in-repo',
  summary: 'self-test fixture',
}

function fixtureProjects(overrides = {}) {
  return {
    alpha: { ...FIXTURE_BASE, name: 'alpha', path: 'alpha' },
    beta: { ...FIXTURE_BASE, name: 'beta', path: 'beta', role: 'external', kind: 'external', tracking: 'ignored' },
    ...overrides,
  }
}

const FIXTURE_SEP_ENTRY = {
  name: 'sep',
  role: 'packaging',
  kind: 'internal',
  path: 'sep',
  tracking: 'separate',
  summary: 'self-test fixture: separate 条目',
  entry: ['deveco-*/PKGBUILD'],
  test: null,
  docs: ['sep/README.md'],
  remote: null,
  status: 'active',
}

const FIXTURE_DOCS = [
  '# fixture',
  '',
  '| 名字 | 类型 | 路径 |',
  '|---|---|---|',
  '| `sep` | 独立仓 | `sep/` |',
  '',
].join('\n')

/** 在 os.tmpdir() 下造一个真 git 仓夹具根：根仓 + sep 子目录，可选 sep 自带 .git / 根索引跟踪 / 自带 origin。 */
function makeRepoFixture({ withOwnGit, rootIndexTracks, origin = null, rootOrigin = null, remote = null }) {
  const dir = mkdtempSync(join(tmpdir(), 'check-projects-'))
  const git = (cwd, args) => {
    const result = spawnSync('git', args, { cwd, encoding: 'utf8' })
    if (result.error) throw new UsageError(`自证夹具 git ${args.join(' ')} 无法执行：${result.error.message}`)
    if (result.status !== 0) {
      throw new UsageError(`自证夹具 git ${args.join(' ')} 失败：${String(result.stderr || '').trim() || `exit ${result.status}`}`)
    }
    return String(result.stdout || '')
  }
  git(dir, ['init', '-q'])
  if (rootOrigin !== null) git(dir, ['remote', 'add', 'origin', rootOrigin])
  mkdirSync(join(dir, 'sep'), { recursive: true })
  mkdirSync(join(dir, dirname(DOCS_FILE)), { recursive: true })
  writeFileSync(join(dir, 'sep', 'a.txt'), 'fixture\n')
  writeFileSync(join(dir, '.gitignore'), '/sep/\n')
  writeFileSync(
    join(dir, CONFIG_FILE),
    JSON.stringify(
      { schema: 1, updated_at: 'self-test', note: 'fixture', projects: { sep: { ...FIXTURE_SEP_ENTRY, remote } } },
      null,
      2,
    ),
  )
  writeFileSync(join(dir, DOCS_FILE), FIXTURE_DOCS)
  if (rootIndexTracks) git(dir, ['add', '-f', join('sep', 'a.txt')])
  if (withOwnGit) git(join(dir, 'sep'), ['init', '-q'])
  if (origin !== null) git(join(dir, 'sep'), ['remote', 'add', 'origin', origin])
  return dir
}

/** 内存夹具：纯 evaluate 输入，覆盖基线 / 多一个 / 少一个 / 忽略失效 / 索引为空。 */
function memoryCases() {
  const projects = fixtureProjects()
  const okTracked = new Map([['alpha', 3]])
  const okIgnored = new Map([['beta', { ignored: true, rule: '.gitignore:1:/beta/' }]])
  const noneSeparate = new Map()
  return [
    {
      name: '基线：三方一致时全部通过',
      input: { projects, tracked: okTracked, ignored: okIgnored, separate: noneSeparate, docNames: ['alpha', 'beta'] },
      expect: { failed: [] },
    },
    {
      name: '多一个：docs 出现 json 里没有的名字',
      input: { projects, tracked: okTracked, ignored: okIgnored, separate: noneSeparate, docNames: ['alpha', 'beta', 'gamma'] },
      expect: { failed: ['docs-names'], extra: ['gamma'] },
    },
    {
      name: '少一个：docs 漏登记 json 里的名字',
      input: { projects, tracked: okTracked, ignored: okIgnored, separate: noneSeparate, docNames: ['alpha'] },
      expect: { failed: ['docs-names'], missing: ['beta'] },
    },
    {
      name: '忽略规则失效：ignored 路径未被 git 命中',
      input: {
        projects,
        tracked: okTracked,
        ignored: new Map([['beta', { ignored: false, rule: '' }]]),
        separate: noneSeparate,
        docNames: ['alpha', 'beta'],
      },
      expect: { failed: ['ignored-rule'] },
    },
    {
      name: '索引为空：in-repo 路径没有文件在 git 里',
      input: { projects, tracked: new Map([['alpha', 0]]), ignored: okIgnored, separate: noneSeparate, docNames: ['alpha', 'beta'] },
      expect: { failed: ['in-repo-tracked'] },
    },
    {
      name: '判红：separate 的 remote 为 null 或空串',
      inputs: [null, ''].map((remote) => ({
        projects: { sep: { ...FIXTURE_SEP_ENTRY, remote } },
        tracked: new Map([['sep', 0]]),
        ignored: new Map([['sep', { ignored: true, rule: '.gitignore:2:/sep/' }]]),
        separate: new Map([['sep', { exists: true, isRepo: true, gitDir: '.git' }]]),
        remotes: new Map([['sep', { origin: 'https://example.com/han/sep.git', error: '' }]]),
        docNames: ['sep'],
      })),
      expect: { failed: ['separate-remote'] },
    },
  ]
}

/** 真 git 仓夹具：separate 的自成仓 / 根索引 / remote 三类判据，另加一条 remote 等价写法的绿线。 */
function repoCases() {
  return [
    {
      name: '判红①：separate 指向一个没有 .git 的目录',
      options: {
        withOwnGit: false,
        rootIndexTracks: false,
        rootOrigin: 'https://example.com/han/sep.git',
        remote: 'https://example.com/han/sep.git',
      },
      assertionId: 'separate-self-contained',
      expectReason: '缺 .git',
    },
    {
      name: '判红②：separate 对应的路径被根索引跟踪',
      options: {
        withOwnGit: true,
        rootIndexTracks: true,
        origin: 'https://example.com/han/sep.git',
        remote: 'https://example.com/han/sep.git',
      },
      assertionId: 'separate-self-contained',
      expectReason: '根索引里有',
    },
    {
      name: '判红③：登记 remote 与子仓 origin 不一致',
      options: {
        withOwnGit: true,
        rootIndexTracks: false,
        origin: 'https://example.com/han/sep.git',
        remote: 'https://example.com/han/sep-other.git',
      },
      assertionId: 'separate-remote',
      expectReason: '与子仓 origin 不一致',
    },
    {
      name: '判红④：子仓没有 origin',
      options: { withOwnGit: true, rootIndexTracks: false, remote: 'https://example.com/han/sep.git' },
      assertionId: 'separate-remote',
      expectReason: '子仓没有 origin',
    },
    {
      name: '绿线：登记 git@ 写法与子仓 https origin 归一化后等价',
      options: {
        withOwnGit: true,
        rootIndexTracks: false,
        origin: 'https://example.com/han/sep.git',
        remote: 'git@example.com:han/sep.git',
      },
      assertionId: 'separate-remote',
      expectOk: true,
      expectReason: '归一化后等价',
    },
  ]
}

function selfTest() {
  let failures = 0
  const lines = []

  for (const testCase of memoryCases()) {
    const variants = testCase.inputs ?? [testCase.input]
    const expected = [...testCase.expect.failed].sort()
    let checked = true
    let observed = ''
    for (const input of variants) {
      const { assertions } = evaluate(input)
      const failed = assertions.filter((assertion) => !assertion.ok).map((assertion) => assertion.id).sort()
      const docs = assertions.find((assertion) => assertion.id === 'docs-names')
      observed = `期望失败断言 [${expected.join(',') || '无'}] 实得 [${failed.join(',') || '无'}]（${variants.length} 个变体）`
      const ok =
        failed.join(',') === expected.join(',') &&
        (testCase.expect.extra === undefined || docs.extra.join(',') === testCase.expect.extra.join(',')) &&
        (testCase.expect.missing === undefined || docs.missing.join(',') === testCase.expect.missing.join(','))
      if (!ok) {
        checked = false
        break
      }
    }
    if (!checked) failures += 1
    lines.push(`${checked ? 'PASS' : 'FAIL'}  ${testCase.name}`)
    lines.push(`      ${observed}`)
  }

  for (const testCase of repoCases()) {
    let dir = null
    let checked = false
    let observed = ''
    const target = testCase.assertionId ?? 'separate-self-contained'
    const wantOk = testCase.expectOk === true
    try {
      dir = makeRepoFixture(testCase.options)
      const result = run(dir)
      const assertion = result.assertions.find((item) => item.id === target)
      const others = result.assertions.filter((item) => item.id !== target && !item.ok).map((item) => item.id)
      const detail = assertion?.items?.[0]?.detail ?? ''
      observed = `${target}=${assertion?.ok ? 'ok' : 'fail'}；原因「${detail}」`
      checked =
        assertion !== undefined &&
        assertion.ok === wantOk &&
        others.length === 0 &&
        detail.includes(testCase.expectReason)
    } catch (error) {
      observed = `夹具异常：${error.message}`
    } finally {
      if (dir !== null) rmSync(dir, { recursive: true, force: true })
    }
    if (!checked) failures += 1
    lines.push(`${checked ? 'PASS' : 'FAIL'}  ${testCase.name}`)
    lines.push(`      期望 ${target} ${wantOk ? '绿' : '红'}且原因含「${testCase.expectReason}」；实得 ${observed}`)
  }

  const total = memoryCases().length + repoCases().length
  lines.push('')
  lines.push(`自证 ${failures === 0 ? '通过' : '失败'}：${total - failures}/${total} 个夹具符合预期（exit ${failures === 0 ? 0 : 1}）`)
  return { ok: failures === 0, text: lines.join('\n') }
}

// ---------------------------------------------------------------- 入口

function main(argv) {
  const flags = new Set(argv)
  for (const flag of flags) {
    if (!['--json', '--self-test', '--help', '-h'].includes(flag)) {
      throw new UsageError(`未知参数：${flag}（可用：--json / --self-test / --help）`)
    }
  }
  if (flags.has('--help') || flags.has('-h')) {
    console.log('用法：node scripts/check-projects.mjs [--json | --self-test]')
    console.log('  退出码：0 通过 / 1 断言失败 / 2 用法或配置错误')
    return 0
  }
  if (flags.has('--self-test')) {
    const { ok, text } = selfTest()
    console.log(text)
    return ok ? 0 : 1
  }
  const result = run(ROOT)
  if (flags.has('--json')) console.log(JSON.stringify(result, null, 2))
  else console.log(renderHuman(result))
  return result.ok ? 0 : 1
}

const invokedDirectly = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (invokedDirectly) {
  try {
    process.exitCode = main(process.argv.slice(2))
  } catch (error) {
    if (error instanceof UsageError) {
      console.error(`配置/用法错误：${error.message}`)
      process.exitCode = 2
    } else {
      console.error(`内部错误：${error.stack || error.message}`)
      process.exitCode = 2
    }
  }
}
