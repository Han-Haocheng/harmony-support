import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  ARG_TYPES,
  DEFAULT_SPEC_PATH,
  STATUS,
  SpecError,
  buildArgv,
  buildParameters,
  defaultCliRoot,
  dshToolName,
  loadToolsSpec,
  readToolsSpec,
  resolveSpecPath,
  runTool,
  runToolByName,
  statusForExitCode,
  toolNames,
  truncateText,
  validateToolsSpec,
} from '../src/index.js'

const cliRoot = defaultCliRoot()
const spec = loadToolsSpec()

test('清单可加载且工具名唯一、顺序稳定', () => {
  assert.equal(spec.specVersion, 1)
  assert.equal(spec.tools.length, 18)
  const names = toolNames(spec)
  assert.equal(new Set(names).size, names.length)
  assert.equal(names[0], 'doctor')
  assert.equal(names[names.length - 1], 'arkts_query')
})

test('每个工具的 cli 文件在 apk2hap-cli 里真实存在', () => {
  assert.equal(existsSync(cliRoot), true, '找不到 apk2hap-cli：' + cliRoot)
  for (const tool of spec.tools) {
    assert.equal(existsSync(join(cliRoot, tool.cli)), true, tool.name + ' → ' + tool.cli)
  }
})

test('每个参数都有 flag/type/description，flag 以 -- 开头且工具内唯一', () => {
  for (const tool of spec.tools) {
    assert.ok(Array.isArray(tool.args) && tool.args.length > 0, tool.name)
    const seen = new Set()
    for (const arg of tool.args) {
      assert.match(arg.flag, /^--/)
      assert.equal(ARG_TYPES.includes(arg.type), true, tool.name + '.' + arg.name)
      assert.equal(typeof arg.description, 'string')
      assert.equal(seen.has(arg.name), false, tool.name + ' 参数重复 ' + arg.name)
      seen.add(arg.name)
    }
  }
})

test('DSH 工具名 = 前缀 + 连字符换下划线，且全局唯一', () => {
  const names = spec.tools.map((tool) => dshToolName(spec, tool))
  assert.equal(new Set(names).size, names.length)
  assert.deepEqual(names.slice(0, 3), ['apk2hap_doctor', 'apk2hap_analyze_coupling', 'apk2hap_extract_closure'])
  for (const name of names) assert.match(name, /^apk2hap_[a-z0-9_]+$/)
  // 规则字符串必须与实现一致（防止只改一处）
  assert.equal(spec.dsh.toolNameRule, "dshName = toolNamePrefix + name.replace(/-/g, '_')")
})

test('buildParameters 生成 JSON Schema：required 与 additionalProperties 就位', () => {
  const doctor = spec.tools.find((tool) => tool.name === 'doctor')
  const schema = buildParameters(doctor)
  assert.equal(schema.type, 'object')
  assert.equal(schema.additionalProperties, false)
  assert.deepEqual(Object.keys(schema.properties).slice(0, 3), ['project', 'sdk', 'hvigor'])
  assert.equal(schema.properties.project.type, 'string')
  assert.equal(schema.properties.json.type, 'boolean')
  assert.equal(schema.required, undefined, 'doctor 没有必填参数')

  const closure = buildParameters(spec.tools.find((tool) => tool.name === 'extract-closure'))
  assert.deepEqual(closure.required, ['root', 'entry'])
  assert.deepEqual(closure.properties.exclude, undefined)

  const pack = buildParameters(spec.tools.find((tool) => tool.name === 'pack-context'))
  assert.deepEqual(pack.properties.exclude, { type: 'array', items: { type: 'string' }, description: '排除 glob，可重复' })

  const top = buildParameters(spec.tools.find((tool) => tool.name === 'analyze-coupling'))
  assert.equal(top.properties.top.type, 'number')
})

test('statusForExitCode 按 gate-exit-codes 契约映射', () => {
  assert.equal(statusForExitCode(0), STATUS.OK)
  assert.equal(statusForExitCode(1), STATUS.FAILURE)
  assert.equal(statusForExitCode(2), STATUS.USAGE)
  assert.equal(statusForExitCode(3), STATUS.TOOL_RESULT)
  assert.equal(statusForExitCode(4), STATUS.TOOL_MISSING)
  assert.equal(statusForExitCode(null), STATUS.IO_ERROR)
  assert.equal(statusForExitCode(7), STATUS.FAILURE)
})

test('buildArgv：未知键/缺必填/类型错误/布尔与数组展开', () => {
  const deviceTest = spec.tools.find((tool) => tool.name === 'device-test')
  assert.match(buildArgv(deviceTest, { bogus: 1 }).error, /未知参数：bogus/)
  assert.match(buildArgv(deviceTest, {}).error, /缺少必填参数：target（--target）/)
  assert.match(buildArgv(deviceTest, { target: 1 }).error, /必须是 string/)
  // argv 按清单声明顺序展开（不按调用方给的键序），布尔只出 flag
  assert.deepEqual(
    buildArgv(deviceTest, { target: '127.0.0.1:5555', install: true, hap: 'a.hap' }).argv,
    ['--target', '127.0.0.1:5555', '--hap', 'a.hap', '--install'],
  )
  const pack = buildArgv(spec.tools.find((tool) => tool.name === 'pack-context'), { closure: 'out/c', exclude: ['a/*', 'b/*'] })
  assert.deepEqual(pack.argv, ['--closure', 'out/c', '--exclude', 'a/*', '--exclude', 'b/*'])
  // help=true 时必填参数可以缺
  assert.equal(buildArgv(deviceTest, { help: true }).error, null)
})

test('truncateText 截断并注明截断量', () => {
  const short = truncateText('abc', 10)
  assert.deepEqual(short, { text: 'abc', truncated: false })
  const long = truncateText('x'.repeat(30), 10)
  assert.equal(long.truncated, true)
  assert.match(long.text, /^x{10}\n…（已截断 20 字符/)
})

test('validateToolsSpec 抓重复名、坏 cli、坏 validate 引用', () => {
  const base = JSON.parse(readFileSync(DEFAULT_SPEC_PATH, 'utf8'))
  const dirty = JSON.parse(JSON.stringify(base))
  dirty.tools[1].name = dirty.tools[0].name
  dirty.tools[2].cli = 'bin/x.sh'
  dirty.tools[3].validate = [{ kind: 'nope', arg: 'nope', message: 'x' }]
  const errors = validateToolsSpec(dirty)
  assert.ok(errors.some((error) => error.includes('重复')))
  assert.ok(errors.some((error) => error.includes('cli/<x>.ts')))
  assert.ok(errors.some((error) => error.includes('.kind')))
  assert.ok(errors.some((error) => error.includes('必须引用本工具已声明的参数')))
  assert.equal(validateToolsSpec(base).length, 0)
})

test('readToolsSpec 对缺失/坏 JSON 抛 SpecError', () => {
  const dir = mkdtempSync(join(tmpdir(), 'apk2hap-spec-'))
  assert.throws(() => readToolsSpec({ specPath: join(dir, 'missing.json') }), SpecError)
  const broken = join(dir, 'broken.json')
  writeFileSync(broken, '{oops')
  assert.throws(() => readToolsSpec({ specPath: broken }), SpecError)
  const empty = join(dir, 'empty.json')
  writeFileSync(empty, JSON.stringify({ specVersion: 1, tools: [] }))
  assert.throws(() => loadToolsSpec({ specPath: empty }), /tools 必须是非空数组/)
  assert.equal(resolveSpecPath({ env: { APK2HAP_TOOLS_SPEC: '/tmp/x.json' } }), '/tmp/x.json')
  assert.equal(resolveSpecPath({ env: {} }), DEFAULT_SPEC_PATH)
})

test('真实调用：doctor --help 走通并拿到 exit 0', async () => {
  const doctor = spec.tools.find((tool) => tool.name === 'doctor')
  const result = await runTool(doctor, { help: true })
  assert.equal(result.status, STATUS.OK, result.text)
  assert.equal(result.exitCode, 0)
  assert.equal(result.ok, true)
  assert.equal(result.truncated, false)
  assert.ok(result.text.length > 0)
})

test('真实调用：未知工具名与坏 cliRoot 分别是 usage 与 io-error', async () => {
  const unknown = await runToolByName(spec, 'nope', {})
  assert.equal(unknown.status, STATUS.USAGE)
  assert.match(unknown.text, /未知工具：nope/)

  // 脚本不存在时 node 本身能起来，退出码 1 → failure（不是 io-error）
  const doctor = spec.tools.find((tool) => tool.name === 'doctor')
  const broken = await runTool(doctor, { help: true }, { cliRoot: '/nonexistent-apk2hap-cli' })
  assert.equal(broken.status, STATUS.FAILURE)
  assert.equal(broken.ok, false)
  assert.match(broken.text, /\[exit 1\]/)

  // 超时才是 io-error
  const timedOut = await runTool(doctor, { help: true }, { timeoutMs: 1 })
  assert.equal(timedOut.status, STATUS.IO_ERROR)
  assert.equal(timedOut.timedOut, true)
  assert.match(timedOut.text, /工具调用超时（1ms）/)
})
