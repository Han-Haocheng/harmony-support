/**
 * apk2hap 插件共用件 —— 工具清单（tools-spec.json）的加载与校验。
 *
 * 为什么是 .js 而不是 .ts：本包会被装进 node_modules 供 DSH 宿主 import，而 Node 的
 * 类型擦除对 node_modules 下的文件不生效（实测 ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING，
 * 见 README「为什么是 .js」）。.js + JSDoc 与参考插件 project-flow 同形态，零构建步骤。
 *
 * 本模块只做「读清单 + 验清单 + 把清单翻成宿主能吃的形状」，不认业务语义：
 * 参数联动校验的**规则数据**在清单里（validate），规则如何施加由调用方（mcp-server）实现。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** 清单格式版本；结构不兼容时递增。 */
export const SPEC_VERSION = 1

/** 默认清单路径：本包根下的 tools-spec.json（不依赖 cwd，也不依赖 projects 结构）。 */
export const DEFAULT_SPEC_PATH = fileURLToPath(new URL('../tools-spec.json', import.meta.url))

/** 参数类型白名单；新增类型必须同时改 buildParameters 与 mcp-server 的 schema 生成。 */
export const ARG_TYPES = Object.freeze(['string', 'number', 'boolean', 'strings'])

/** 声明式参数联动校验的规则种类。 */
export const RULE_KINDS = Object.freeze(['require-arg', 'forbid-arg', 'enum-arg'])

/** 工具名形状：小写字母开头，允许小写字母/数字/连字符/下划线（与 MCP 里的工具名同形，如 arkts_query）。 */
export const TOOL_NAME_RE = /^[a-z][a-z0-9_-]*$/

/** 清单自身无效（结构/引用/重复）时抛的错误；与「工具运行失败」区分开。 */
export class SpecError extends Error {
  constructor(message, details) {
    super(message)
    this.name = 'SpecError'
    this.details = Array.isArray(details) ? details : []
  }
}

/**
 * 清单路径优先级：显式 specPath > APK2HAP_TOOLS_SPEC > 包内默认。
 * @param {{ specPath?: string, env?: Record<string, string | undefined> }} [options]
 * @returns {string} 绝对路径
 */
export function resolveSpecPath(options = {}) {
  if (typeof options.specPath === 'string' && options.specPath.trim() !== '') return resolve(options.specPath)
  const env = options.env ?? process.env
  const override = env['APK2HAP_TOOLS_SPEC']
  if (typeof override === 'string' && override.trim() !== '') return resolve(override)
  return DEFAULT_SPEC_PATH
}

/**
 * 读清单，只做 JSON 解析；结构校验交给 validateToolsSpec。
 * @param {{ specPath?: string, env?: Record<string, string | undefined> }} [options]
 * @returns {{ path: string, raw: Record<string, unknown> }}
 */
export function readToolsSpec(options = {}) {
  const path = resolveSpecPath(options)
  let text
  try {
    text = readFileSync(path, 'utf8')
  } catch (error) {
    throw new SpecError('工具清单无法读取：' + path + '（' + (error instanceof Error ? error.message : String(error)) + '）')
  }
  let raw
  try {
    raw = JSON.parse(text)
  } catch (error) {
    throw new SpecError('工具清单不是合法 JSON：' + path + '（' + (error instanceof Error ? error.message : String(error)) + '）')
  }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new SpecError('工具清单根必须是对象：' + path)
  }
  return { path, raw }
}

/**
 * 校验清单结构：格式版本、工具名唯一且合法、每项有 cli 与 args、参数 schema 可用、
 * validate 规则引用存在的参数。返回错误清单（空数组 = 通过），不抛。
 * @param {unknown} raw
 * @returns {string[]}
 */
export function validateToolsSpec(raw) {
  /** @type {string[]} */
  const errors = []
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return ['清单根必须是对象']
  const spec = /** @type {Record<string, any>} */ (raw)
  if (spec['specVersion'] !== SPEC_VERSION) errors.push('specVersion 必须是 ' + SPEC_VERSION + '（当前 ' + JSON.stringify(spec['specVersion']) + '）')
  const tools = spec['tools']
  if (!Array.isArray(tools) || tools.length === 0) {
    errors.push('tools 必须是非空数组')
    return errors
  }
  const seen = new Set()
  tools.forEach((tool, index) => {
    const at = 'tools[' + index + ']'
    if (tool === null || typeof tool !== 'object' || Array.isArray(tool)) {
      errors.push(at + ' 必须是对象')
      return
    }
    const name = tool['name']
    if (typeof name !== 'string' || !TOOL_NAME_RE.test(name)) {
      errors.push(at + '.name 必须是 ' + TOOL_NAME_RE + ' 形状的字符串（当前 ' + JSON.stringify(name) + '）')
    } else if (seen.has(name)) {
      errors.push(at + '.name 重复：' + name)
    } else {
      seen.add(name)
    }
    if (typeof tool['description'] !== 'string' || tool['description'].trim() === '') errors.push(at + '.description 必须是非空字符串')
    const cli = tool['cli']
    if (typeof cli !== 'string' || !(cli.startsWith('cli/') || cli.startsWith('scripts/'))) {
      errors.push(at + '.cli 必须是 cli/<x>.ts 或 scripts/<x>.mjs（当前 ' + JSON.stringify(cli) + '）')
    }
    const args = tool['args']
    if (!Array.isArray(args)) {
      errors.push(at + '.args 必须是数组')
      return
    }
    const argNames = new Set()
    args.forEach((arg, argIndex) => {
      const argAt = at + '.args[' + argIndex + ']'
      if (arg === null || typeof arg !== 'object' || Array.isArray(arg)) {
        errors.push(argAt + ' 必须是对象')
        return
      }
      const argName = arg['name']
      if (typeof argName !== 'string' || argName === '') errors.push(argAt + '.name 必须是非空字符串')
      else if (argNames.has(argName)) errors.push(argAt + '.name 重复：' + argName)
      else argNames.add(argName)
      const flag = arg['flag']
      if (typeof flag !== 'string' || !flag.startsWith('--')) errors.push(argAt + '.flag 必须是 -- 开头的字符串（当前 ' + JSON.stringify(flag) + '）')
      if (!ARG_TYPES.includes(arg['type'])) errors.push(argAt + '.type 必须是 ' + ARG_TYPES.join(' | ') + '（当前 ' + JSON.stringify(arg['type']) + '）')
      if (typeof arg['description'] !== 'string' || arg['description'].trim() === '') errors.push(argAt + '.description 必须是非空字符串')
      if (arg['required'] !== undefined && typeof arg['required'] !== 'boolean') errors.push(argAt + '.required 只能是 boolean')
    })
    if (tool['validate'] === undefined) return
    if (!Array.isArray(tool['validate']) || tool['validate'].length === 0) {
      errors.push(at + '.validate 必须是非空数组（不需要就省略该字段）')
      return
    }
    tool['validate'].forEach((rule, ruleIndex) => {
      const ruleAt = at + '.validate[' + ruleIndex + ']'
      if (rule === null || typeof rule !== 'object' || Array.isArray(rule)) {
        errors.push(ruleAt + ' 必须是对象')
        return
      }
      if (!RULE_KINDS.includes(rule['kind'])) errors.push(ruleAt + '.kind 必须是 ' + RULE_KINDS.join(' | '))
      if (typeof rule['arg'] !== 'string' || !argNames.has(rule['arg'])) errors.push(ruleAt + '.arg 必须引用本工具已声明的参数（当前 ' + JSON.stringify(rule['arg']) + '）')
      if (typeof rule['message'] !== 'string' || rule['message'].trim() === '') errors.push(ruleAt + '.message 必须是非空字符串')
      if (rule['kind'] === 'enum-arg') {
        if (!Array.isArray(rule['values']) || rule['values'].length === 0) errors.push(ruleAt + '.values 必须是非空数组')
        if (rule['allowAbsent'] !== undefined && typeof rule['allowAbsent'] !== 'boolean') errors.push(ruleAt + '.allowAbsent 只能是 boolean')
        return
      }
      const when = rule['when']
      if (when === null || typeof when !== 'object' || Array.isArray(when) || Object.keys(when).length === 0) {
        errors.push(ruleAt + '.when 必须是非空对象（参数名 → 触发值）')
        return
      }
      for (const key of Object.keys(when)) {
        if (!argNames.has(key)) errors.push(ruleAt + '.when 引用了未声明的参数：' + key)
      }
    })
  })
  return errors
}

/**
 * 读 + 验 + 归一。任何结构问题抛 SpecError（带 errors 明细），不做静默兜底。
 * @param {{ specPath?: string, env?: Record<string, string | undefined> }} [options]
 * @returns {{ path: string, specVersion: number, mcp: Record<string, any>, dsh: Record<string, any>, tools: ReadonlyArray<Record<string, any>> }}
 */
export function loadToolsSpec(options = {}) {
  const { path, raw } = readToolsSpec(options)
  const errors = validateToolsSpec(raw)
  if (errors.length > 0) throw new SpecError('工具清单校验失败：' + path + '\n- ' + errors.join('\n- '), errors)
  const spec = /** @type {Record<string, any>} */ (raw)
  return Object.freeze({
    path,
    specVersion: spec['specVersion'],
    mcp: Object.freeze({ ...(spec['mcp'] ?? {}) }),
    dsh: Object.freeze({ ...(spec['dsh'] ?? {}) }),
    tools: Object.freeze(spec['tools'].map((tool) => Object.freeze({ ...tool, args: Object.freeze(tool['args']) }))),
  })
}

/**
 * 工具名集合（保持清单顺序）。
 * @param {{ tools: ReadonlyArray<Record<string, any>> }} spec
 * @returns {string[]}
 */
export function toolNames(spec) {
  return spec.tools.map((tool) => tool.name)
}

/**
 * 按名取工具；找不到返回 undefined（调用方决定报错方式）。
 * @param {{ tools: ReadonlyArray<Record<string, any>> }} spec
 * @param {string} name
 * @returns {Record<string, any> | undefined}
 */
export function findTool(spec, name) {
  return spec.tools.find((tool) => tool.name === name)
}

/**
 * 该工具在 DSH 宿主里的工具名：前缀 + name，连字符换下划线。
 * 规则写死在清单的 dsh.toolNameRule 里，这里必须与它一致。
 * @param {{ dsh: Record<string, any> }} spec
 * @param {Record<string, any>} tool
 * @returns {string}
 */
export function dshToolName(spec, tool) {
  const prefix = typeof spec.dsh['toolNamePrefix'] === 'string' ? spec.dsh['toolNamePrefix'] : ''
  return prefix + String(tool.name).replace(/-/g, '_')
}

/**
 * 由清单生成 JSON Schema 参数对象（DSH ToolDefinition.parameters 与 MCP inputSchema 共用同一映射）。
 * @param {Record<string, any>} tool
 * @returns {{ type: 'object', properties: Record<string, unknown>, required?: string[], additionalProperties: false }}
 */
export function buildParameters(tool) {
  /** @type {Record<string, unknown>} */
  const properties = {}
  /** @type {string[]} */
  const required = []
  for (const arg of tool.args) {
    if (arg.type === 'boolean') properties[arg.name] = { type: 'boolean', description: arg.description }
    else if (arg.type === 'number') properties[arg.name] = { type: 'number', description: arg.description }
    else if (arg.type === 'strings') properties[arg.name] = { type: 'array', items: { type: 'string' }, description: arg.description }
    else properties[arg.name] = { type: 'string', description: arg.description }
    if (arg.required === true) required.push(arg.name)
  }
  const schema = { type: 'object', properties: properties, additionalProperties: false }
  if (required.length > 0) schema.required = required
  return schema
}
