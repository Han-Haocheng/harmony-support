# apk2hap-plugin-kit

apk2hap 的**插件共用件**：把「apk2hap-cli 有哪些工具、怎么调、结果怎么读」收敛到一处，供 MCP 服务器与 DSH 插件共用。

## 内容

| 文件 | 职责 |
|---|---|
| `tools-spec.json` | **唯一真源**：18 个工具的 name / description / cli / args，以及 `gen-golden` 的参数联动校验规则（声明式数据）。改工具面只改这里 |
| `src/spec.js` | 读清单 + 结构性校验（工具名唯一与形状、cli 路径、args schema、validate 规则引用）+ 生成 JSON Schema 参数 + DSH 工具名派生 |
| `src/run.js` | 调 CLI：argv 数组直传（不拼 shell）、超时、退出码 → 统一状态、stdout/stderr 组装、按上限截断 |
| `src/index.js` | 上面两者的再导出 |

零运行时依赖，只用 node 内置模块。

## 用法

```js
import { loadToolsSpec, buildParameters, dshToolName, runTool } from 'apk2hap-plugin-kit'

const spec = loadToolsSpec()          // 校验失败抛 SpecError，不静默兜底
const tool = spec.tools[0]
buildParameters(tool)                 // → JSON Schema（MCP inputSchema 与 DSH parameters 共用）
dshToolName(spec, tool)               // → 'apk2hap_analyze_coupling'
await runTool(tool, { json: true })   // → { ok, status, exitCode, text, truncated, ... }
```

## 退出码 → 状态

按 `docs/contracts/gate-exit-codes.md`：

| 退出码 | status | 含义 |
|---|---|---|
| 0 | `ok` | 命令成功 |
| 1 | `failure` | 检查失败 / 执行错误 |
| 2 | `usage` | 用法错误、输入不合法、缺前置 |
| 3 | `tool-result` | 工具特定结果（residual / unstable / needs-review / not-ready） |
| 4 | `tool-missing` | 缺 harness 等外部前置 |
| 启动失败 / 超时 / 被信号杀 | `io-error` | 进程层失败 |

## 解析顺序

- 清单：`APK2HAP_TOOLS_SPEC` > 包内 `tools-spec.json`
- CLI 包根：`APK2HAP_CLI_ROOT` > 同级 workspace 目录 `../apk2hap-cli`

## 为什么是 `.js` 不是 `.ts`

本包要被装进 `node_modules` 让 DSH 宿主 import。Node 的类型擦除对 `node_modules` 下的文件不生效，实测：

```
ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING: Stripping types is currently unsupported
for files under node_modules, for ".../node_modules/_tsprobe2/index.ts"
```

所以本包发 `.js`（JSDoc 保留类型），与参考插件 `project-flow` 同形态，也没有构建步骤。

## 测试

```sh
cd apk2hap-plugin-kit && npm test
```
