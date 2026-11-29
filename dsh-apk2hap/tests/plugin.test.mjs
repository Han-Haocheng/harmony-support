import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { apply, buildToolDefinitions, defineToolFromSpec, inject, name, spec } from '../index.js'
import { runTool } from '../src/run.js'
import { acquireToolsSpec, SpecAcquireError } from '../src/spec-source.js'

const pkgRoot = fileURLToPath(new URL('..', import.meta.url))
const manifest = JSON.parse(readFileSync(join(pkgRoot, 'dsh-plugin.json'), 'utf8'))

/** 临时目录（用例结束删掉，失败也不留垃圾）。 */
function makeTmp(t) {
  const dir = mkdtempSync(join(tmpdir(), 'apk2hap-plugin-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('插件导出契约：name 与 inject', () => {
  assert.equal(name, 'dsh-apk2hap')
  assert.deepEqual(inject, ['tools'])
  assert.equal(typeof apply, 'function')
})

test('清单来自进程边界（apk2hap tools --spec），共 18 个工具', () => {
  assert.equal(spec.tools.length, 18)
  assert.equal(spec.specVersion, 1)
  assert.equal(spec.dsh.pluginId, 'dsh-apk2hap')
  // 来源必须是 CLI 子命令，不是包内文件 / 兄弟包猜路径
  assert.match(spec.source, /tools\.(ts|js) --spec|apk2hap tools --spec/)
})

test('清单 18 个工具全部翻成 ToolDefinition，名字带前缀且唯一', () => {
  const defs = buildToolDefinitions(spec)
  assert.equal(defs.length, 18)
  assert.equal(defs[0].name, 'apk2hap_doctor')
  const names = defs.map((definition) => definition.name)
  assert.equal(new Set(names).size, names.length)
  for (const definition of defs) {
    assert.match(definition.name, /^apk2hap_[a-z0-9_]+$/)
    assert.equal(typeof definition.description, 'string')
    assert.equal(definition.parameters.type, 'object')
    assert.equal(definition.parameters.additionalProperties, false)
    assert.equal(typeof definition.execute, 'function')
    // DSH 契约：output 是必填项（contracts.d.ts ToolDefinition）
    assert.equal(typeof definition.output.render, 'function')
    assert.equal(definition.output.schema.type, 'object')
    assert.equal(definition.isConcurrencySafe, false)
  }
})

test('required 与类型映射沿用清单（不另立口径）', () => {
  const byName = new Map(buildToolDefinitions(spec).map((definition) => [definition.name, definition]))
  assert.deepEqual(byName.get('apk2hap_extract_closure').parameters.required, ['root', 'entry'])
  assert.equal(byName.get('apk2hap_analyze_coupling').parameters.properties.top.type, 'number')
  assert.equal(byName.get('apk2hap_pack_context').parameters.properties.exclude.type, 'array')
  assert.equal(byName.get('apk2hap_doctor').parameters.required, undefined)
})

test('enabledTools 收成子集', () => {
  const defs = buildToolDefinitions(spec, { enabledTools: ['doctor', 'build-hap'] })
  assert.deepEqual(defs.map((definition) => definition.name), ['apk2hap_doctor', 'apk2hap_build_hap'])
})

test('dsh-plugin.json 与清单一致（contributes.tools / id / entry）', () => {
  assert.equal(manifest.$schema, 'urn:dsh-std:community-draft:dsh-plugin:0.15')
  assert.equal(manifest.manifestVersion, '0.15')
  assert.equal(manifest.id, 'dsh-apk2hap')
  assert.equal(manifest.facets.host.entry, 'index.js')
  assert.equal(manifest.facets.host.apiVersion, 'v1alpha1')
  assert.deepEqual(manifest.requires.contracts, [])
  assert.deepEqual(manifest.permissions, [])
  assert.deepEqual(
    manifest.contributes.tools,
    buildToolDefinitions(spec).map((definition) => definition.name),
  )
})

test('伪造 ctx：注册 18 个工具并持有卸载回调', () => {
  const registered = []
  const effects = []
  const warnings = []
  const ctx = {
    tools: { register: (definition) => { registered.push(definition.name); return () => { registered.splice(registered.indexOf(definition.name), 1) } } },
    effect: (fn) => { const disposer = fn(); effects.push(disposer) },
    logger: { warn: (message) => warnings.push(message) },
  }
  const count = apply(ctx, {})
  assert.equal(count, 18)
  assert.equal(registered.length, 18)
  assert.equal(effects.length, 1)
  assert.deepEqual(warnings, [])
  effects[0]()
  assert.equal(registered.length, 0, '卸载后不应留下注册')
})

test('没有 ctx.tools 时只 warn 不抛', () => {
  const warnings = []
  const count = apply({ logger: { warn: (message) => warnings.push(message) } }, {})
  assert.equal(count, 0)
  assert.equal(warnings.length, 1)
  assert.match(warnings[0], /ctx\.tools 不可用/)
})

test('取不到清单时 fail-closed：SpecAcquireError 带候选清单与最后错误', () => {
  assert.throws(
    () => acquireToolsSpec({ env: { ...process.env, APK2HAP_CLI: '/nonexistent/cli/tools.ts' } }),
    (error) => {
      assert.ok(error instanceof SpecAcquireError, '错误类型应是 SpecAcquireError')
      assert.match(error.message, /无法从 apk2hap-cli 取得工具清单/)
      assert.match(error.message, /已尝试：node \/nonexistent\/cli\/tools\.ts --spec/)
      assert.match(error.message, /最后错误：/)
      assert.deepEqual(error.tried, ['node /nonexistent/cli/tools.ts --spec'])
      return true
    },
  )
})

test('清单不是合法 JSON 时 fail-closed（不静默注册 0 个工具）', (t) => {
  const dir = makeTmp(t)
  const fake = join(dir, 'tools.mjs')
  writeFileSync(fake, 'process.stdout.write("这不是 JSON")\n', 'utf8')
  assert.throws(
    () => acquireToolsSpec({ env: { ...process.env, APK2HAP_CLI: fake } }),
    /工具清单不是合法 JSON/,
  )
})

test('启动期失败 → 插件整体加载失败（宿主可见的报错形态）', () => {
  const importer = 'import(' + JSON.stringify(pathToFileURL(join(pkgRoot, 'index.js')).href) + ").then(() => console.log('IMPORTED'))"
  const result = spawnSync(process.execPath, ['-e', importer], {
    env: { ...process.env, APK2HAP_CLI: '/nonexistent/cli/tools.ts' },
    encoding: 'utf8',
  })
  assert.notEqual(result.status, 0, '加载必须失败，不能静默降级')
  assert.doesNotMatch(result.stdout ?? '', /IMPORTED/, '不应完成导入')
  assert.match(result.stderr ?? '', /SpecAcquireError/)
  assert.match(result.stderr ?? '', /无法从 apk2hap-cli 取得工具清单/)
  assert.match(result.stderr ?? '', /已尝试：/)
})

test('manifest 生成脚本走同一条取清单路径：坏 APK2HAP_CLI 时 exit 1 并报原因', () => {
  const result = spawnSync(process.execPath, [join(pkgRoot, 'scripts', 'gen-manifest.mjs'), '--check'], {
    env: { ...process.env, APK2HAP_CLI: '/nonexistent/cli/tools.ts' },
    encoding: 'utf8',
  })
  assert.equal(result.status, 1)
  assert.match(result.stderr ?? '', /无法取得工具清单/)
  assert.match(result.stderr ?? '', /无法从 apk2hap-cli 取得工具清单/)
})

test('端到端：定义执行一次真实 CLI（doctor --help）', async () => {
  const definition = defineToolFromSpec(spec, spec.tools.find((tool) => tool.name === 'doctor'))
  const value = await definition.execute({ help: true }, { signal: undefined })
  assert.equal(value.status, 'ok')
  assert.equal(value.exitCode, 0)
  const blocks = definition.output.render({}, value)
  assert.equal(blocks.length, 1)
  assert.equal(blocks[0].type, 'text')
  assert.ok(blocks[0].text.length > 0)
})

test('端到端：未知参数在到达子进程前就被拒（usage）', async () => {
  const tool = spec.tools.find((entry) => entry.name === 'doctor')
  const result = await runTool(tool, { bogus: true })
  assert.equal(result.status, 'usage')
  assert.match(result.text, /未知参数：bogus/)
})
