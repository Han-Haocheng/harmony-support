# dsh-apk2hap

把 [apk2hap-cli](../apk2hap-cli/) 的工具面注册成 DSH 模型工具的插件包。**只做协议适配**：清单 → ToolDefinition → 子进程调用 → 结果文本。

## 什么时候用

- 在 DSH 会话里直接让模型跑 apk2hap 的门禁与转写步骤（预检、耦合分诊、闭包、golden、适配、diff 门禁、lint、可达性、构建、真机、port 编排、验收、ArkTS 查询）。
- 已经装了 apk2hap-cli，但不想再起一个 MCP 服务器时：本插件与 MCP 服务器**共用同一份工具清单**，工具面完全一致。

不适合：需要 MCP 协议本身（其他客户端）、或想绕过版本管理直接在本机改 DSH 配置的场景。

## 工具面

18 个工具，名字 = `apk2hap_` + 清单名（连字符换下划线）：

| DSH 工具名 | 等价的 MCP / CLI 工具 | 说明 |
|---|---|---|
| `apk2hap_doctor` | `doctor` | 环境/工程预检 |
| `apk2hap_analyze_coupling` | `analyze-coupling` | 耦合分诊 |
| `apk2hap_extract_closure` | `extract-closure` | JVM 最小闭包 |
| `apk2hap_pack_context` | `pack-context` | 转写上下文包 |
| `apk2hap_gen_golden` | `gen-golden` | golden + 稳定性门禁 |
| `apk2hap_verify_fidelity` | `verify-fidelity` | 保真度门禁 |
| `apk2hap_adapt_arkts` | `adapt-arkts` | ArkTS 机械适配 |
| `apk2hap_diff_gate` | `diff-gate` | 适配 diff 门禁 |
| `apk2hap_explain_errors` | `explain-errors` | 错误 → 规则/锚点 |
| `apk2hap_lint_arkts` | `lint-arkts` | 工程内构建 + 错误分类 |
| `apk2hap_reachability_probe` | `reachability-probe` | 全量可达性探针 |
| `apk2hap_build_hap` | `build-hap` | 构建 HAP |
| `apk2hap_device_test` | `device-test` | 真机检查/安装/启动 |
| `apk2hap_port` | `port` | 门禁编排器 |
| `apk2hap_docs_metrics` | `docs-metrics` | 文档数字一致性 |
| `apk2hap_stage_case` | `stage-case` | 外部证据入库 + sha256 |
| `apk2hap_acceptance` | `acceptance` | 端到端验收 |
| `apk2hap_arkts_query` | `arkts_query` | 本地 ArkTS/规则/Android 映射查询 |

工具清单的真源随 CLI 走：[`apk2hap-cli/tools-spec.json`](../apk2hap-cli/tools-spec.json)。本包在启动期（模块加载时）通过进程边界跑一次 `apk2hap tools --spec`，把 stdout 当清单读；取不到或 JSON 非法就直接抛错（fail-closed），绝不静默注册 0 个工具。`dsh-plugin.json` 的 `contributes.tools` 由 `node scripts/gen-manifest.mjs` 生成（走同一条取清单路径），`--check` 可校验没有漂移。

## 与 MCP 的关系

`apk2hap-cli/cli/mcp-server.ts` 直接读 `apk2hap-cli/tools-spec.json`；`dsh-apk2hap/index.js` 在启动期跑 `apk2hap tools --spec` 取同一份清单——清单仍只有 CLI 包里那一份，两个面不对它做副本：

| 面 | 入口 | 工具选择 |
|---|---|---|
| MCP（stdio JSON-RPC） | `node apk2hap-cli/cli/mcp-server.ts` | `--allow a,b` 收窄 |
| DSH 插件 | `dsh-apk2hap`（cordis 行） | 配置 `enabledTools` 收窄 |

两者都**不复制业务逻辑**：真正的执行永远是一次 `node <apk2hap-cli>/<cli> …` 子进程。

## 安装（需要用户自己批准，本包不自动安装）

本包**不接受**自动安装：不写 `~/.dsh`、不改 profile、不重启宿主。人工步骤：

1. 让 workspace 链接生效（在仓库根跑一次 `npm install`，会建 `node_modules/dsh-apk2hap` 软链；本包已不依赖任何共享包）；
2. 把本包登记进 DSH profile 的 bundle 层（宿主侧的 `plugin_manager` 安装 / profile 的 `bundles` 列表），由用户确认后执行；
3. 宿主按 `package.json` 的 `dsh.bundle.patch` 读 [cordis.patch.yml](cordis.patch.yml)，插入 `dsh-apk2hap` 这一行；
4. 重载后 `apk2hap_*` 出现在工具列表。

注意：本包没有 `workspace:*` 依赖，装到工作区**之外**的 profile（`npm i <目录>`）时不会顺带带上 `apk2hap-cli`。调用链必须能解析到 CLI，否则**启动期取清单就失败、插件整体不加载**（fail-closed，不会降级成 0 个工具）。指向办法：设 `APK2HAP_CLI=/path/to/apk2hap-cli/cli/tools.ts`（或 `dist/cli/tools.js`、分发器 `apk2hap.mjs`），或者让 `apk2hap` 出现在 `PATH` 上。

**当前状态（2026-11-26）**：已就绪、**未安装进宿主**——用户决定暂不安装（决策 D-20261126-04 → not-now）。本仓全程没有执行任何安装动作，也没有写 `~/.dsh`。

## 配置

| 键 | 默认 | 说明 |
|---|---|---|
| `cliRoot` | `APK2HAP_CLI_ROOT` 或同级 `../apk2hap-cli` | apk2hap-cli 包根（`cli/` 所在目录） |
| `cwd` | 宿主进程 cwd | 子进程工作目录 |
| `timeoutMs` | `600000` | 单次调用超时 |
| `enabledTools` | 全部 | 只注册这些清单名（如 `["doctor","build-hap"]`） |

清单入口不在配置表里，由环境变量决定：设了 `APK2HAP_CLI` 就**只用它**指向的 CLI 入口（`cli/tools.ts`、`dist/cli/tools.js` 或分发器 `apk2hap.mjs`），不再回退；不设时先试同级 workspace 的 `../apk2hap-cli/cli/tools.ts`，再退 `PATH` 上的 `apk2hap`。

## 结果语义

每次调用返回统一结果对象（`ok/status/exitCode/text/truncated/durationMs/argv`），`status` 按 `docs/contracts/gate-exit-codes.md` 映射：`ok`(0) / `failure`(1) / `usage`(2) / `tool-result`(3) / `tool-missing`(4) / `io-error`(启动失败、超时、被信号杀)。模型看到的是 `text`（stdout 优先，非 ok 时补 `[stderr]` 与 `[exit N]`，超过 12000 字符截断）。

## 关于 `dsh-plugin.json`

字段集照参考插件 `project-flow` 的 `urn:dsh-std:community-draft:dsh-plugin:0.15` 草稿写（`$schema/manifestVersion/id/name/version/facets.host/requires/permissions/contributes/subscriptions/license`）。

**本机 DSH 检出（`/usr/lib/node_modules/@deepseek-ai/dsh`）里没有任何代码读 `dsh-plugin.json`**（`grep -rl 'dsh-plugin.json' ` 无命中）；真正生效的是 `package.json` 的 `dsh.bundle.patch` → `cordis.patch.yml` 挂载行 + 入口模块导出的 `apply(ctx)`。所以本文件目前是**声明性元数据**，不改变加载行为；`contributes.tools` 仍由生成脚本保证与清单一致。

## 测试

```sh
cd dsh-apk2hap && npm test        # 静态：定义生成、manifest 一致、伪造 ctx 注册与卸载
```
