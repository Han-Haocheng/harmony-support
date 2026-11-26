#!/usr/bin/env node
/**
 * check-projects.mjs — 子项目登记一致性校验（零依赖，Node >= 22）
 *
 * 三个真源必须互相自洽：
 *   1. projects.json                            机器可读登记
 *   2. git 索引 / git 忽略规则                    磁盘事实
 *   3. docs/projects.md 的登记表                  人读登记
 *
 * 断言：
 *   a) 每个 tracking=in-repo 的 path，其目录下必须有文件在 git 索引里；
 *   b) 每个 tracking=ignored 的 path，必须被 git check-ignore 命中；
 *   c) docs/projects.md 登记表里的名字集合必须与 projects.json 的键集合完全相等。
 *
 * 用法与退出码：
 *   node scripts/check-projects.mjs            人读清单；0 通过 / 1 断言失败 / 2 用法或配置错误
 *   node scripts/check-projects.mjs --json     机器输出（同上退出码）
 *   node scripts/check-projects.mjs --self-test 自证：用内存夹具覆盖「多一个 / 少一个 / 忽略规则失效」
 */

import { execFileSync, spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const CONFIG_FILE = 'projects.json'
const DOCS_FILE = join('docs', 'projects.md')

const ROLES = new Set(['package', 'external'])
const KINDS = new Set(['internal', 'external'])
const TRACKINGS = new Set(['in-repo', 'ignored'])

/** 用法/配置错误：退出码 2。 */
class UsageError extends Error {
  constructor(message) {
    super(message)
    this.name = 'UsageError'
  }
}

const ASSERTIONS = [
  { id: 'in-repo-tracked', title: 'tracking=in-repo 的目录必须在 git 索引里' },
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
  if (!ROLES.has(entry.role)) throw new UsageError(`${where}.role 必须是 package|external（当前 ${entry.role}）`)
  if (!KINDS.has(entry.kind)) throw new UsageError(`${where}.kind 必须是 internal|external（当前 ${entry.kind}）`)
  if (!TRACKINGS.has(entry.tracking)) throw new UsageError(`${where}.tracking 必须是 in-repo|ignored（当前 ${entry.tracking}）`)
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

/**
 * 三方对账的纯函数：不碰磁盘，夹具可直接构造。
 * tracked: Map<name, number>；ignored: Map<name, {ignored: boolean, rule: string}>；docNames: string[]
 */
export function evaluate({ projects, tracked, ignored, docNames }) {
  const names = Object.keys(projects)

  const rowsTracked = names
    .filter((name) => projects[name].tracking === 'in-repo')
    .map((name) => {
      const count = tracked.get(name) ?? 0
      return {
        name,
        path: projects[name].path,
        ok: count > 0,
        detail: count > 0 ? `git 索引 ${count} 个文件` : '目录下没有任何文件在 git 索引里',
      }
    })
  const rowsIgnored = names
    .filter((name) => projects[name].tracking === 'ignored')
    .map((name) => {
      const hit = ignored.get(name) ?? { ignored: false, rule: '' }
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
        ok: rowsTracked.every((row) => row.ok),
        items: rowsTracked,
      },
      {
        id: ASSERTIONS[1].id,
        title: ASSERTIONS[1].title,
        ok: rowsIgnored.every((row) => row.ok),
        items: rowsIgnored,
      },
      {
        id: ASSERTIONS[2].id,
        title: ASSERTIONS[2].title,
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

function run(root) {
  const { schema, updatedAt, projects } = readConfig(root)
  const names = Object.keys(projects)
  const tracked = new Map()
  const ignored = new Map()
  for (const name of names) {
    const entry = projects[name]
    if (entry.tracking === 'in-repo') tracked.set(name, gitTrackedCount(root, entry.path))
    else ignored.set(name, gitIgnoreRule(root, entry.path))
  }
  const docNames = readDocNames(root)
  const { assertions } = evaluate({ projects, tracked, ignored, docNames })
  return {
    schema,
    updatedAt,
    root,
    projects: names.map((name) => ({
      name,
      role: projects[name].role,
      path: projects[name].path,
      tracking: projects[name].tracking,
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

function selfTest() {
  const projects = fixtureProjects()
  const okTracked = new Map([['alpha', 3]])
  const okIgnored = new Map([['beta', { ignored: true, rule: '.gitignore:1:/beta/' }]])
  const cases = [
    {
      name: '基线：三方一致时全部通过',
      input: { projects, tracked: okTracked, ignored: okIgnored, docNames: ['alpha', 'beta'] },
      expect: { ok: true, failed: [] },
    },
    {
      name: '多一个：docs 出现 json 里没有的名字',
      input: { projects, tracked: okTracked, ignored: okIgnored, docNames: ['alpha', 'beta', 'gamma'] },
      expect: { ok: false, failed: ['docs-names'], extra: ['gamma'] },
    },
    {
      name: '少一个：docs 漏登记 json 里的名字',
      input: { projects, tracked: okTracked, ignored: okIgnored, docNames: ['alpha'] },
      expect: { ok: false, failed: ['docs-names'], missing: ['beta'] },
    },
    {
      name: '忽略规则失效：ignored 路径未被 git 命中',
      input: { projects, tracked: okTracked, ignored: new Map([['beta', { ignored: false, rule: '' }]]), docNames: ['alpha', 'beta'] },
      expect: { ok: false, failed: ['ignored-rule'] },
    },
    {
      name: '索引为空：in-repo 路径没有文件在 git 里',
      input: { projects, tracked: new Map([['alpha', 0]]), ignored: okIgnored, docNames: ['alpha', 'beta'] },
      expect: { ok: false, failed: ['in-repo-tracked'] },
    },
  ]

  let failures = 0
  const lines = []
  for (const testCase of cases) {
    const { assertions } = evaluate(testCase.input)
    const failed = assertions.filter((assertion) => !assertion.ok).map((assertion) => assertion.id).sort()
    const expected = [...testCase.expect.failed].sort()
    const docs = assertions.find((assertion) => assertion.id === 'docs-names')
    const checked =
      failed.join(',') === expected.join(',') &&
      (testCase.expect.extra === undefined || docs.extra.join(',') === testCase.expect.extra.join(',')) &&
      (testCase.expect.missing === undefined || docs.missing.join(',') === testCase.expect.missing.join(','))
    if (!checked) failures += 1
    lines.push(`${checked ? 'PASS' : 'FAIL'}  ${testCase.name}`)
    lines.push(`      期望失败断言 [${expected.join(',') || '无'}] 实得 [${failed.join(',') || '无'}]`)
  }
  lines.push('')
  lines.push(`自证 ${failures === 0 ? '通过' : '失败'}：${cases.length - failures}/${cases.length} 个夹具符合预期（exit ${failures === 0 ? 0 : 1}）`)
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
