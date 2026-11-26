import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { apply, buildToolDefinitions, defineToolFromSpec, name, inject } from '../index.js'
import { loadToolsSpec, runTool } from 'apk2hap-plugin-kit'

const pkgRoot = fileURLToPath(new URL('..', import.meta.url))
const spec = loadToolsSpec()
const manifest = JSON.parse(readFileSync(join(pkgRoot, 'dsh-plugin.json'), 'utf8'))

test('插件导出契约：name 与 inject', () => {
  assert.equal(name, 'dsh-apk2hap')
  assert.deepEqual(inject, ['tools'])
  assert.equal(typeof apply, 'function')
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

test('清单路径坏掉时只降级不抛', () => {
  const warnings = []
  const count = apply({ tools: { register: () => () => {} }, logger: { warn: (message) => warnings.push(message) } }, { specPath: '/nonexistent/tools-spec.json' })
  assert.equal(count, 0)
  assert.match(warnings[0], /工具清单加载失败/)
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
