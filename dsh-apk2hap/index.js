// dsh-apk2hap — Host half.
//
// 只做协议适配：把 apk2hap-cli 列出的工具清单（tools-spec.json，唯一真源随 CLI 走）
// 翻成 DSH 的 ToolDefinition 注册进 ctx.tools，执行时把参数转交给 apk2hap-cli 子进程。
// 本文件不解析 APK/HAP、不判栈、不写产物——业务逻辑一行都不在这里，也不在这里 import
// apk2hap-cli 的 TS 源码：进程边界就是唯一的耦合方式（spawn + argv 数组）。
//
// 清单怎么来：模块加载时（启动期）跑一次 \`apk2hap tools --spec\`，stdout 当 JSON 读
// （src/spec-source.js）。取不到 / JSON 非法时直接抛出（fail-closed），让宿主看到原因，
// 绝不静默注册 0 个工具——那样只会表现为「工具凭空消失」。
//
// 工具名 = 清单 dsh.toolNamePrefix + name.replace(/-/g, '_')，即 apk2hap_doctor /
// apk2hap_analyze_coupling …… 与 MCP 服务器（cli/mcp-server.ts）的同名工具一一对应，
// 加前缀是为了不与宿主既有工具（port、acceptance、check 等）撞名。
//
// 契约（DSH 检出 @deepseek-ai/dsh-tools/lib/types/contracts.d.ts）：
//   ToolDefinition = ToolSchema(name/description/parameters) + output{schema,render} + execute(args, exec)
//   ctx.tools.register(definition) 返回 disposer。不声明 inject 会与服务就绪顺序赛跑，
//   所以这里 export const inject = ['tools']，由 Cordis 等服务就绪后再 apply。

import { runTool } from './src/run.js'
import { acquireToolsSpec } from './src/spec-source.js'
import { buildParameters, dshToolName } from './src/spec.js'

/** 插件名（cordis 行 id 与 manifest 的 id 一致）。 */
export const name = 'dsh-apk2hap'

/** 只依赖工具注册表；没有它的宿主（纯 CLI）不会加载本插件。 */
export const inject = ['tools']

/**
 * 启动期取一次清单（模块加载即执行，进程边界，一次 spawn）。
 * 失败抛 SpecAcquireError（消息含「已尝试」与最后错误）——插件整体加载失败，不降级成 0 个工具。
 */
export const spec = acquireToolsSpec()

/**
 * 统一结果对象的输出 schema：字段随 status 变化，故用宽松 object；
 * 具体给模型看什么由 render 投影成文本。
 */
const OUTPUT_SCHEMA = { type: 'object', additionalProperties: true }

/**
 * 把统一结果对象投影成模型内容：优先用跑出来的文本，其次退化为 JSON。
 * @param {unknown} _args
 * @param {unknown} value
 * @returns {{ type: 'text', text: string }[]}
 */
function renderResult(_args, value) {
  if (value !== null && typeof value === 'object' && typeof /** @type {any} */ (value).text === 'string') {
    return [{ type: 'text', text: /** @type {any} */ (value).text }]
  }
  return [{ type: 'text', text: JSON.stringify(value) }]
}

/**
 * 工具描述里补一句「怎么读结果」，避免模型把 status 非 ok 当成功。
 * @param {Record<string, any>} tool
 * @param {string} cliPackage
 * @returns {string}
 */
function describeTool(tool, cliPackage) {
  return (
    tool.description +
    '（等价命令：node ' + cliPackage + '/' + tool.cli + '。返回对象含 ok/status/exitCode/text；' +
    'status: ok=0 usage=2 failure=1 tool-result=3 tool-missing=4 io-error=启动失败或超时。' +
    '要结构化结果就给 json:true，别回读整份日志。）'
  )
}

/**
 * 把一个清单工具翻成 DSH ToolDefinition（纯函数，便于在宿主外测试）。
 * @param {Record<string, any>} spec
 * @param {Record<string, any>} tool
 * @param {{ cliRoot?: string, cwd?: string, timeoutMs?: number }} [options]
 * @returns {Record<string, any>}
 */
export function defineToolFromSpec(spec, tool, options = {}) {
  return {
    name: dshToolName(spec, tool),
    description: describeTool(tool, spec.cli === undefined ? 'apk2hap-cli' : spec.cli.package),
    parameters: buildParameters(tool),
    output: { schema: OUTPUT_SCHEMA, render: renderResult },
    // 多个工具可能写同一个 out/ 目录（port/acceptance/lint 都写），不让它们并行跑。
    isConcurrencySafe: false,
    async execute(args, exec) {
      return await runTool(tool, args === undefined || args === null ? {} : args, {
        cliRoot: options.cliRoot,
        cwd: options.cwd,
        timeoutMs: options.timeoutMs,
        signal: exec === undefined || exec === null ? undefined : exec.signal,
      })
    },
  }
}

/**
 * 清单 → 全部 ToolDefinition（可用 enabledTools 取子集）。
 * @param {Record<string, any>} spec
 * @param {{ cliRoot?: string, cwd?: string, timeoutMs?: number, enabledTools?: string[] }} [options]
 * @returns {Record<string, any>[]}
 */
export function buildToolDefinitions(spec, options = {}) {
  const enabled = Array.isArray(options.enabledTools) && options.enabledTools.length > 0 ? new Set(options.enabledTools) : null
  const tools = enabled === null ? spec.tools : spec.tools.filter((tool) => enabled.has(tool.name))
  return tools.map((tool) => defineToolFromSpec(spec, tool, options))
}

/**
 * 配置归一：只认这几个键；未知键忽略（宿主配置里可能有别的字段）。
 * @param {Record<string, any>} config
 * @returns {Record<string, any>}
 */
function normalizeOptions(config) {
  const source = config !== null && typeof config === 'object' ? config : {}
  const options = {}
  if (typeof source.cliRoot === 'string' && source.cliRoot !== '') options.cliRoot = source.cliRoot
  if (typeof source.cwd === 'string' && source.cwd !== '') options.cwd = source.cwd
  if (typeof source.timeoutMs === 'number' && Number.isInteger(source.timeoutMs) && source.timeoutMs > 0) options.timeoutMs = source.timeoutMs
  if (Array.isArray(source.enabledTools) && source.enabledTools.length > 0) options.enabledTools = source.enabledTools.map(String)
  return options
}

/**
 * 插件入口：清单已在模块加载期取得（失败则本函数根本不会被执行）。
 * 单个工具注册失败只记 warn、跳过该工具，不把异常抛进宿主。
 * @param {Record<string, any>} ctx cordis 上下文
 * @param {Record<string, any>} [config]
 * @returns {number} 注册成功的工具数（测试用；宿主忽略返回值）
 */
export function apply(ctx, config) {
  const options = normalizeOptions(config)
  const warn = (message) => {
    try {
      if (ctx !== null && ctx !== undefined && ctx.logger !== undefined && typeof ctx.logger.warn === 'function') ctx.logger.warn('dsh-apk2hap: ' + message)
    } catch {
      // 日志是尽力而为，不影响注册
    }
  }
  if (ctx === null || ctx === undefined || ctx.tools === undefined || typeof ctx.tools.register !== 'function') {
    warn('ctx.tools 不可用，跳过注册')
    return 0
  }
  const disposers = []
  for (const tool of buildToolDefinitions(spec, options)) {
    try {
      const dispose = ctx.tools.register(tool)
      if (typeof dispose === 'function') disposers.push(dispose)
    } catch (error) {
      warn('注册 ' + tool.name + ' 失败：' + (error instanceof Error ? error.message : String(error)))
    }
  }
  if (typeof ctx.effect === 'function' && disposers.length > 0) {
    try {
      ctx.effect(() => () => {
        for (const dispose of disposers) {
          try {
            dispose()
          } catch {
            // 卸载路径不能抛
          }
        }
      })
    } catch (error) {
      warn('注销回调注册失败：' + (error instanceof Error ? error.message : String(error)))
    }
  }
  return disposers.length
}
