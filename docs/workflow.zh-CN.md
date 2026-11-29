# 流程

> **两种运行形态**：发布态 `apk2hap <cmd> …`（npm 安装；`--version` 第二行是构建 sha，可对提交）；源码树开发态等价 `node cli/<cmd>.ts …`（参数不变）。本页命令默认给发布态写法。

[文档索引](README.md) · [English](workflow.md)

一份可直接照跑的端到端流程：Android 源码进，签名并安装好的 HAP 出。每条命令都带真实参数，明确哪些步骤是机械的、哪些必须由 agent 或人完成，并为每个门禁的失败给出下一步动作。架构叙述在 [architecture.zh-CN.md](architecture.zh-CN.md)，本文件是操作手册。

## 1. 适用范围与前置条件

| 前置 | 由谁校验 | 说明 |
|---|---|---|
| Node >= 22 | `package.json` 的 `engines` | CLI 依赖 Node 类型擦除，无构建步骤 |
| OpenHarmony SDK，含 `<sdk>/26.0.0/ets` | `port` 阶段前置、`build-hap` | `apk2hap-cli/src/orchestration/port.ts:578`（版本常量在 `49`）、`apk2hap-cli/src/build/build-hap.ts:143` |
| hvigor node_modules，含 `@ohos/hvigor/bin/hvigor.js` | `port` 阶段前置 | `apk2hap-cli/src/orchestration/port.ts:51` |
| 鸿蒙工程骨架（`--project`）与入口页 | `reach` 阶段前置 | 默认 `entry/src/main/ets/pages/Index.ets` |
| JDK 17+ 的 `java` 与 `hap-sign-tool.jar` | `sign-hap` | jar 默认在 `<sdk>/26.0.0/toolchains/lib/hap-sign-tool.jar` |
| AGC 调试签名材料：`.p7b` profile、`.p12` keystore、`.cer` 证书、密钥别名、keystore 与密钥密码 | `sign-hap` | 工具不创建、不绕过这些材料 |
| 设备可被 `hdc` 发现 | `device-test --check` | 先 `hdc tconn <ip:port>` |

环境导出一次即可。`port` 会把 `OHOS_BASE_SDK_HOME`、`NODE_PATH`（= hvigor 目录）与 `NODE_HOME` 透传给每个子进程（`apk2hap-cli/src/orchestration/port.ts:421`），所以显式 `--sdk`/`--hvigor` 才是可移植写法。

```bash
export OHOS_BASE_SDK_HOME="<sdk>"          # 必须含 26.0.0/ets
export HVIGOR_HOME="<hvigor>"              # 含 @ohos/hvigor 的 node_modules
export NODE_HOME="/usr/bin"                # 未设置时的默认值
export HDC="<sdk>/26.0.0/toolchains/hdc"
export HAP_SIGN_TOOL="<sdk>/26.0.0/toolchains/lib/hap-sign-tool.jar"
```

`port` 钉死了 SDK 版本串：目录里没有 `26.0.0/ets` 时 `lint`/`reach`/`build` 会是 `SKIP`（`apk2hap-cli/src/orchestration/port.ts:578`），而不是失败。

## 2. 全景：prepare 链与 port 九阶段

`port` 只编排 CLI 入口，不实现转换。它的第一个阶段是 `analyze-coupling`，其余阶段调更靠后的工具。prepare 链在 `port` **之外**：没有任何 `port` 参数能产出闭包、上下文包或 golden。

**一切都从栈判定开始。** 跑任何阶段前，`port` 先在进程内判定输入栈（`apk2hap-cli/src/inventory/detect-stack.ts`，由 `apk2hap-cli/src/orchestration/port.ts:1811` 调用）。判定输入：给了 `--stack-input <dir|apk>` 就用它，否则用 `--src`；两者都没有时，闸门本身即用法错误。只有闸门退出 0（本工具执行转写）才进入九阶段。退出 2（判不出输入类型）、5（存在 external 路线：拒绝转写并写出交接包）与 6（全部不可迁移）都会在阶段 1 之前中止，因此不跑任何阶段、也不产生阶段日志。产物在 `<logs>/stack/`（`input.json`、`verdict.json`，退出 5 时另有 `handoff.json`），外加 `<logs>/stack-gate.log` 与 `<logs>/stack-gate.json`；报告新增可选 `stackGate` 字段。契约：`docs/contracts/stack-input.md`、`stack-verdict.md`、`apk2hap-cli/docs/contracts/handoff-pack.md`、`gate-exit-codes.md`。`STAGE_ORDER` 与 `--stages` 语义未变，`--skip-stack-gate` 仅调试用。

| prepare 步骤 | 入口 | 输入 | 输出 |
|---|---|---|---|
| 分诊 | `apk2hap-cli/cli/analyze-coupling.ts` | Android 源码根 | 可自动转写占比、结论 |
| 边界分诊 | `apk2hap-cli/cli/triage-boundary.ts` | Kotlin 源码根 | 边界拆分候选、漏斗计数 |
| 转换占比 | `apk2hap-cli/cli/assess-conversion.ts` | 源码根 | automated / semi / manual / non-convertible 四类占比 |
| 闭包 | `apk2hap-cli/cli/extract-closure.ts` | `--root`、`--entry`、`--closure-mode`（默认 `minimal`） | 可编译闭包、`coupled` 边界 |
| 上下文包 | `apk2hap-cli/cli/pack-context.ts` | 闭包目录 | Markdown 包：文件清单、签名索引、`F32:` 标记 |
| 基准 | `apk2hap-cli/cli/gen-golden.ts` | 闭包 / harness | `golden.json`（两次运行一致；JVM 契约：`[{scenario, pages:[{text}]}]` JSON 数组） |

代码里可核对的边界规则：

- `STAGE_ORDER` 为 `analyze, adapt, autofix, diff, fidelity, lint, reach, build, device`（`apk2hap-cli/src/orchestration/port.ts:22`）。`STAGE_TOOL` 是完整的九项映射：`analyze`→`analyze-coupling`、`adapt`→`adapt-arkts`、`autofix`→`arkts-fix`、`diff`→`diff-gate`、`fidelity`→`verify-fidelity`、`lint`→`lint-arkts`、`reach`→`reachability-probe`、`build`→`build-hap`、`device`→`device-test`（`apk2hap-cli/src/orchestration/port.ts:36-46`）。其中只有一项属于 prepare 链（`analyze-coupling`）；`extract-closure`、`pack-context`、`gen-golden` 等都不在映射内。
- `extract-closure`、`pack-context`、`triage-boundary`、`assess-conversion`、`gen-golden` 不会在 `port` 内运行。`fidelity` 阶段只有在 `apk2hap-cli/cases/<case>/golden.json` 已存在时才可能通过，否则阶段为 `SKIP`（`apk2hap-cli/src/orchestration/port.ts:554`）。
- 唯一例外是可选开关：给 `--transcribe-pack` 时，`port` 会在第一个非 `analyze` 阶段之前运行 `transcribe-pack`——默认序列里就是 `analyze` 与 `adapt` 之间；若只选 `analyze`，则在循环结束后执行（`apk2hap-cli/src/orchestration/port.ts:1630-1638`）。它仍不抽闭包，而是把 `--src`/`--adapt-src` 当作闭包目录复用。
- JVM golden 契约强制：`golden.json` 必须是 `[{scenario, pages:[{text}]}]` 的 JSON 数组；不符时 `gen-golden` exit 1 并打印期望形状与最小示例（`goldenContract{expected,example,error}`）。`--allow-text` 是逃生口（写 `golden.txt`、`goldenFormat: text`），js-ts 分支拒绝该 flag。
- 阶段之间只通过**磁盘产物**交接，不传内存对象。

| 产物 | 生产者 | 消费者 |
|---|---|---|
| `out/port-report.json` | `port`（`apk2hap-cli/src/orchestration/port.ts:1646`；`writeReport` 在 `1454`） | agent、CI、复核者 |
| `out/logs/<stage>.log` | `port` 每阶段一份（`apk2hap-cli/src/orchestration/port.ts:1308`） | 错误定位、`explain-errors` |
| `out/logs/adapt-report.json` | `adapt-arkts` 的 `--report`（`apk2hap-cli/src/orchestration/port.ts:1604`） | `port` 摘要、残留裁决 |
| `out/logs/fidelity-replay.json` | `port` 重放 `apk2hap-cli/cases/<case>/replay.ts`（`apk2hap-cli/src/orchestration/port.ts:1603`） | `verify-fidelity --actual` |
| `out/logs/autofix-report.json` | `arkts-fix` 的 `--report`（`apk2hap-cli/src/orchestration/port.ts:1609`） | `port` 摘要、fixed 目录取舍 |
| `out/logs/device-test.log`、`out/logs/device.jpeg` | `device-test`（`apk2hap-cli/src/orchestration/port.ts:1150`） | 真机证据 |

## 3. 阶段表

每行是 `port` 实际 spawn 的命令。「失败」指子工具非 0 退出；状态为 `PASS`/`WARN`/`FAIL`/`SKIP`。

| # | 阶段 | 命令（实际参数） | 输入 | 输出 | 失败处理 | 失败退出码 |
|---|---|---|---|---|---|---|
| 1 | `analyze` | `apk2hap analyze-coupling --root <src> --json [--lang <id>]` | `--src` | 阶段日志；metrics `files`、`totalLoc`、`autoConvertiblePct`、`verdict` | 无 `--src` → `SKIP`；`FAIL` 默认立即停止（`--continue` 才继续） | 1（任意非 0） |
| 2 | `adapt` | `apk2hap adapt-arkts --src <adapt-src> --out <adapted> --report <logs>/adapt-report.json [--ets] [--fail-on-residual]` | `--adapt-src` 或 `--src` | `.ts`/`.ets` 副本 + `adapt-report.json` | 残留 > 0 即 `FAIL`（阶段默认传 `--fail-on-residual`）；扫描 0 文件也 `FAIL`；工具或输入缺失 → `SKIP` | 有残留 3，其余 1 |
| 3 | `autofix` | `apk2hap arkts-fix --src <adapted> --out <logs>/autofix --json --report <logs>/autofix-report.json` | `--adapted` | 修复副本 + 报告 | 默认关闭；开启但缺 CLI → `FAIL`；0 处修复仍算通过 | 2（用法）、1（失败） |
| 4 | `diff` | `apk2hap diff-gate --before <adapt-src> --after <adapted 或 fixed> --json` | 两棵目录树 | `counts.typeOnly/importPath/needsReview/cannotPair` | exit 3 为 `WARN`，不阻断；`--strict-diff` 才升为 `FAIL`；输入缺失 → `SKIP` | 3（告警）、1（读取错误） |
| 5 | `fidelity` | `apk2hap verify-fidelity --golden <case>/golden.json --actual <actual> --json [--key/--items/--field]` | golden，加 `--actual`，否则 replay，否则 `<case>/actual.json` | 保真度、缺失场景数 | 不足 100% 或有缺失场景即 `FAIL`；缺 golden 或缺 actual → `SKIP` | 1 |
| 6 | `lint` | `apk2hap lint-arkts --project <project> --sdk <sdk> --hvigor <hvigor> --json` | `--project` | 工程构建 + 规则计数 | 必须 0 ERROR 且 0 WARN 级 `arkts-*`；缺工程/SDK/hvigor → `SKIP` | 1（前置缺失为 2） |
| 7 | `reach` | `apk2hap reachability-probe --project <project> --src <ets-src> --entry <entry> --sdk <sdk> --hvigor <hvigor> --json` | `--project` | 全量可达探针构建 | 同一计数口径；缺前置或入口页 → `SKIP` | 1（前置缺失为 2） |
| 8 | `build` | `apk2hap build-hap --project <project> --mode <debug\|release> --sdk <sdk> --hvigor <hvigor>` | `--project` | `BUILD SUCCESSFUL`、完整日志、未签名 HAP | 构建错误 → `FAIL`；缺前置 → `SKIP` | 1（前置缺失为 2） |
| 9 | `device` | `apk2hap device-test --target <ip:port> --json --log <logs>/device-test.log` + `--check` 或 `--hap/--install/--bundle/--ability/--screenshot` | `--device`；安装还需 `--signed-hap` | JSON 报告、日志、截图 | 只有给 `--device` 才有该阶段；无 `--signed-hap` 只做 check；任一请求步骤失败即 `FAIL` | 1（缺 `hdc` 为 2） |

> 注：若工程 CMake 依赖 `oh_modules` 注入的 target（探针副本会在配置阶段报 `was not found`），在上方 `reach` 的探针命令上加 `--include-oh-modules`。

整表通用规则：

- `FAIL` 会停止运行，后续阶段进入 `remaining`，除非给了 `--continue`（`apk2hap-cli/src/orchestration/port.ts:1636`）。
- `SKIP` 不算通过。`report.pass` 要求无 `FAIL`、无 `SKIP`，且至少有一个 `PASS`/`WARN`（`apk2hap-cli/src/orchestration/port.ts:1381`）；此时 `port` 退出 1，只有 `SKIP` 的运行为 `INCOMPLETE`。
- `WARN` 只来自 `diff` 的 exit 3，不阻断，也不改变 `pass`。

## 4. 人工 / agent 介入点

机械步骤都是 CLI 调用。下面十一处介入点里，九处无法机械化；另两处（#10、#11）虽是 CLI 调用，但仍需人提供材料或由人判读证据。

| # | 介入点 | 输入产物 | 期望产出 | 验证方式 |
|---|---|---|---|---|
| 1 | 模块 Go/No-Go | `analyze` 的 metrics | 继续，或停手改为人工移植 | `verdict` 为 `low` 不等于停；准入按切片级 ROI（`autoLines ≥ setupCost`、`closureFiles ≤ 20`），口径见 `apk2hap-cli/skills/apk2hap-cli/references/decision-rules.md`；工程级覆盖率只作背景分布，不是停止条件 |
| 2 | golden harness 与场景 | `gen-golden` exit 4 复制出的 `<out>/Main.kt` 或 `<out>/harness.mjs` 骨架 | 覆盖空/满/超长/多段的场景 | `gen-golden` 连续两次 exit 0 且输出一致 |
| 3 | 重放适配器 | `apk2hap-cli/cases/<case>/replay.ts` | stdout 上的确定性 JSON | `verify-fidelity` 在 actual 来源为 `replay.ts` 时 100% |
| 4 | 语义转写 | `out/transcription/transcription-task.json` 的 `editPlan.agentSlots` | 每个 `agent` 槽的 TypeScript；`blocked` 槽不动 | 保真度 100%；没有转写 `blocked` 符号 |
| 5 | boundary 打桩 | `coupled` 文件与边界符号 | `--manual-extractions` JSON（`boundarySymbols`、`stubs`、`replacements`） | `gen-golden` 能编译并写出 golden；未解析引用会 fail-closed |
| 6 | 残留裁决 | `out/logs/adapt-report.json` 的 `residuals` | 手工修掉，或有理由的 `--allow-residuals` | 重跑 `adapt`；残留为 0，或例外已记录 |
| 7 | `needs-review` 变更块 | `diff` 阶段 metrics 与 JSON | 人工确认运行时未被改动 | `diff-gate` exit 0，或经复核的 `WARN` 且不加 `--strict-diff` |
| 8 | UI 整页模板 | 9 模式整页模板 + `ui-skeleton` 的 `<Name>.ets` 与 `mapping.md` 的 `manualPoints` | 先重写组件，再套页面模板，最后补齐逻辑行 | `lint`/`reach`/`build` 全绿；行为等价不由保真度证明 |
| 9 | 依赖与资源替换 | `dependency-worklist.json` 的 `manual`/`none`、`resource-map.json` 的 `manual[]` | 替换或手写适配层 | 构建能解析；不留下伪造映射 |
| 10 | 签名材料 | AGC 调试 profile、keystore、证书 | 已签名 HAP | `sign-hap` exit 0 与产物哈希 |
| 11 | 设备证据 | 已安装的 HAP | 启动成功与截图 | `device-test` JSON 的 `checkOk`、`installStatus`、`launchStatus`、`screenshotStatus` |

## 5. 门禁矩阵

| 命令 | 检查什么 | 判定标准 | 失败含义 | 失败后下一步 |
|---|---|---|---|---|
| `doctor` | SDK 布局、hvigor、工程配置、入口文件、案例数据 | 无 `FAIL`（`WARN` 允许） | 环境不可用 | 先修失败项再跑其他门禁；`WARN` 可继续 |
| `analyze-coupling --root <src>` | 平台耦合占比 | 分析完成 | 路径或语言给错 | 核对 `--root` 与 `--lang`；结论低就停自动路线 |
| `gen-golden` | 两次运行逐字节一致 | exit 0 | exit 3 输出不稳定；exit 4 缺 harness；exit 1 编译/运行失败 | exit 3 去掉时间戳/随机/路径；exit 4 按 §4 第 2 条写 harness；exit 1 读编译错误 |
| `verify-fidelity` | 逐项与逐场景一致 | 100% 且无缺失场景 | 行为不一致，或有 golden 场景从未重放 | 只读有差异的 item 修转写；禁止改 golden 迁就实现 |
| `adapt-arkts --fail-on-residual` | codemod 安全性 | 残留 0 | exit 3：仍有未处理的构造 | 按 §4 第 6 条人工修残留；之后先重跑保真度再进 ArkTS 门禁 |
| `arkts-fix` | 高置信机械修复 | exit 0 | 规则不一致或输入不可读 | 看 `autofix-report.json`；副本不可信就去掉 `--autofix` |
| `diff-gate` | 改动只落在类型层 | 无 `needs-review` | exit 3：可能改到运行时代码，或有文件增删 | 逐块复核；仅在能证明运行时未变时保留 `WARN` |
| `lint-arkts` | 入口可达编译 | 0 ERROR 且 0 WARN 级 `arkts-*` | exit 1：规则或编译违规 | 用 `explain-errors` 处理日志，按给出的 `file:line` 修完重跑（会清缓存） |
| `reachability-probe` | 全量模块编译 | 同一计数口径 | exit 1：未被 import 的文件也有错 | 修掉普通构建看不到的那批错误 |
| `build-hap` | HAP 打包 | `BUILD SUCCESSFUL` | exit 1：编译或打包错误 | 读构建日志尾部；工具链问题查 `apk2hap-cli/rules/pitfalls.md` |
| `port` | 全序列 | 无 `FAIL` 且无 `SKIP` | 任一 `FAIL`/`SKIP` 退出 1；用法错误或栈判定判不出输入 2；存在 external 路线 5（已写交接包）；全部不可迁移 6 | 读 `out/port-report.json`：先修第一个 `FAIL`，或为每个 `SKIP` 补前置 |
| `sign-hap` | 本地签名 | exit 0 | exit 2 缺材料或 jar；exit 1 签名失败 | 补齐被点名的输入；不要用自签证书替代设备 profile |
| `device-test` | 安装、启动、截图 | 所有请求步骤成功 | exit 1 设备或安装失败；2 缺 `hdc` | 按 §7 的安装错误码处理；无签名 HAP 时 check-only 只证明连通性 |

两条最容易搞错的计数口径：`lint-arkts` 与 `reachability-probe` 统计的是 ERROR **加上** WARN 级 `arkts-*`（`apk2hap-cli/src/arkts/lint-arkts.ts:304`、`:308`）；`--strict`（`diff-gate` 自己的）与 `--strict-diff`（`port` 的）是两个不同参数。`port` 从不传 `--strict`，它自己判定 exit 3（`apk2hap-cli/src/orchestration/port.ts:735`）。

## 6. 完整 runbook：从零到可安装 HAP

标 **MANUAL** 的步骤需要 agent 或人。其余都是 CLI 调用，退出码即结论。

```bash
# 0. 环境（每个 shell 一次）
export OHOS_BASE_SDK_HOME="<sdk>"
export HVIGOR_HOME="<hvigor>"
export NODE_HOME="/usr/bin"
export HDC="<sdk>/26.0.0/toolchains/hdc"
export HAP_SIGN_TOOL="<sdk>/26.0.0/toolchains/lib/hap-sign-tool.jar"

# 1. 环境预检——环境不健康就不要跑门禁
apk2hap doctor --project <project> --sdk "$OHOS_BASE_SDK_HOME" --hvigor "$HVIGOR_HOME" --case cases/legado

# 2. 分诊——先决定值不值得自动化
apk2hap analyze-coupling --list-langs
apk2hap analyze-coupling --root <android-src> --lang jvm --json --top 15
```

**MANUAL #1：** `verdict` 为 `low` 不等于停整个工程；按切片级 ROI（`autoLines ≥ setupCost`、`closureFiles ≤ 20`；`setupCost = harnessLines + 20×stubCount + 15×manualPointCount`）决定哪些切片转写、哪些留人工，口径见 `apk2hap-cli/skills/apk2hap-cli/references/decision-rules.md`；工程级覆盖率（如 legado 13.1% low）是背景分布，不是停止条件。

```bash
# 3. 抽闭包与上下文包
apk2hap extract-closure --root <android-src> \
  --entry app/src/main/java/.../Main.kt --lang jvm \
  --out out/closure --report out/closure.json --json --closure-mode minimal
apk2hap pack-context --closure out/closure --lang jvm \
  --out out/context.md --json --report out/context.json
```

```bash
# 4. 产 golden——编译并运行原实现两次
apk2hap gen-golden --lang jvm --src out/closure --main out/closure/Main.kt \
  --out out/golden --json --report out/golden-report.json
# exit 4 表示只复制了 harness 骨架，没有写出 golden
```

**MANUAL #2：** 写 harness 场景（空/满/超长/多段）。**MANUAL #5：** 对 `coupled` 符号提供 `--manual-extractions <json>` 后重跑第 4 步。

```bash
# 5. 语义转写：agent 填 edit plan 的 agentSlots，再产出 actual.json
apk2hap transcribe-pack --closure out/closure --lang jvm --out out/transcription --json
node cases/<case>/replay.ts > out/actual.json          # MANUAL #3：先写 replay.ts

# 6. 保真度——迭代到 100%
apk2hap verify-fidelity --golden out/golden/golden.json --actual out/actual.json \
  --key scenario --items pages --field text --json
```

**MANUAL #4：** 一批转写一个 `agent` 槽；`blocked` 一律不动。每次修改后重跑第 6 步。

```bash
# 7. ArkTS 机械适配、可选修复、类型层 diff 门禁
apk2hap adapt-arkts --src <ts-dir> --out out/adapted --ets \
  --report out/logs/adapt-report.json --fail-on-residual --json
apk2hap arkts-fix --src out/adapted --out out/fixed --json --report out/logs/autofix-report.json
apk2hap diff-gate --before <ts-dir> --after out/fixed --json --report out/diff.json

# 8. ArkTS 门禁与构建（0 ERROR 且 0 WARN 级 arkts-*）
apk2hap lint-arkts --project <project> --sdk "$OHOS_BASE_SDK_HOME" --hvigor "$HVIGOR_HOME" --json
apk2hap reachability-probe --project <project> --src entry/src/main/ets \
  --entry pages/Index.ets --sdk "$OHOS_BASE_SDK_HOME" --hvigor "$HVIGOR_HOME" --json
apk2hap build-hap --project <project> --mode debug \
  --sdk "$OHOS_BASE_SDK_HOME" --hvigor "$HVIGOR_HOME" --log out/logs/build-hap.log

# 定位未签名 HAP（构建日志不一定打印路径）
grep -oE '[^ ]+\.hap' out/logs/build-hap.log | sort -u
find <project> -name '*.hap' -newermt '-10 minutes'
```

```bash
# 9. 用 AGC 调试材料签名——MANUAL #10 提供文件与密码
apk2hap sign-hap --hap <unsigned.hap> \
  --profile <profile.p7b> --keystore <keystore.p12> \
  --keystore-password env:KS_PASS --key-alias <alias> --key-password env:KEY_PASS \
  --cert <app.cer> --out out/signed/app-signed.hap \
  --tool "$HAP_SIGN_TOOL" --java <jdk17-java> \
  --install --hdc "$HDC" --bundle <bundleName> \
  --launch --ability EntryAbility --screenshot out/device.jpeg --json

# 10. 或单独验证真机步骤
apk2hap device-test --target <ip:port> --check --hdc "$HDC"
apk2hap device-test --target <ip:port> --hap out/signed/app-signed.hap --install \
  --bundle <bundleName> --ability EntryAbility \
  --screenshot out/device.jpeg --json --log out/logs/device-test.log
```

```bash
# 11. 用一台机器重跑全流程，所有产物落盘
apk2hap port --project <project> --src <src-root> --adapt-src <ts-dir> --adapted out/adapted \
  --case cases/<case> --sdk "$OHOS_BASE_SDK_HOME" --hvigor "$HVIGOR_HOME" \
  --stages all --autofix --report out/port-report.json \
  --device <ip:port> --signed-hap out/signed/app-signed.hap --bundle <bundleName> --ability EntryAbility
```

**进度汇总（L6c）：** `apk2hap progress --project <project> --analyze <analyze.json> --pack <transcription-task.json> --case cases/<case> --fidelity <fidelity.json>` 只 join 已有的 analyze / pack / case / fidelity 产物，不重新扫源码。结构覆盖与等价覆盖（fidelity）并排输出；缺 golden / 闭包 sha 声明的案例判 `unpaired`（sha 不一致判 `stale`），不计入统计。

只关心可重复的编译侧时用 `--stages lint,reach,build`。顺序固定，子集不能重排顺序（`apk2hap-cli/src/orchestration/port.ts:306`）。

## 7. 常见失败与处置

| 现象或信息 | 原因 | 处置 |
|---|---|---|
| 阶段 `SKIP`：「缺少 `--src`」「缺少 `--adapted`」「缺少 `--project`」 | 前置参数缺失，阶段根本没跑 | 补参数；`SKIP` 仍然退出 1，绿色运行要求每个选中阶段都真的执行过 |
| `SKIP`：「SDK 目录不完整（期望 `<sdk>/26.0.0/ets`）」 | SDK 根指错，或不是 26 版 | 把 `--sdk` 指到含 `26.0.0/ets` 的目录 |
| `SKIP`：「缺少 hvigor 入口」 | `--hvigor` 不是 `node_modules` 目录 | 指到含 `@ohos/hvigor/bin/hvigor.js` 的那棵目录树 |
| `SKIP`：「缺少 `<case>/golden.json`」「缺少 actual：没有 actual.json，也没有 replay.ts」 | 保真度没有可比数据 | 按 §6 第 4 步产 golden，并给出 `actual.json` 或 `replay.ts` |
| `adapt` `FAIL`：「扫描 0 个 `.ts`/`.ets` 文件」 | `--src` 指向了 Kotlin/Java，不是 TS 转写产物 | 用 `--adapt-src` 指向转写目录 |
| `adapt` `FAIL` 并带残留数与 exit 3 | codemod 拒绝重写的构造仍存在 | 人工修残留；`--allow-residuals` 只能作为记录在案的例外，不能当默认 |
| `diff` `WARN`：`needs-review > 0` | 可能改动运行时行为的行 | 逐块复核后再决定是否保持 `--strict-diff` 关闭 |
| `gen-golden` exit 3 | 两次运行不一致 | 去掉 harness 里的时间戳、随机种子、绝对路径与不稳定排序 |
| `gen-golden` exit 4 | 没有 harness | 写它复制出的骨架（`Main.kt` 或 `harness.mjs`）后重跑 |
| `lint`/`reach` `FAIL` 但 ERROR 为 0，只有 WARN 规则 | WARN 级 `arkts-*` 也计违规 | 修被点名的规则；不要按级别争辩 |
| 第一次 `lint` 失败、第二次通过 | hvigor `UP-TO-DATE` 复用了缓存 | 默认不会发生：门禁每次清 `.hvigor/cache` 与模块 `build`（`--no-clean` 仅供调试） |
| `port` 退出 1，结论 `INCOMPLETE` | 至少一个 `SKIP`，没有 `FAIL` | 补齐前置；`SKIP` 不是验收 |
| `--signed-hap` 缺 `--bundle`（exit 2） | 安装/启动输入不全 | 补 `--bundle`；device 相关参数还必须给 `--device` |
| `--stages device` 但没给 `--device`（exit 2） | 该阶段是可选开关 | 补 `--device <ip:port>` 或去掉该阶段 |
| 安装错误 9568320 | HAP 未签名 | 用 `sign-hap` 签名 |
| 安装错误 9568257 | 设备不信任该 profile | 换 AGC 调试 profile，并把本机 UDID 注册进去 |
| 安装错误 9568258 | `deviceTypes` 不匹配 | 让 `module.json5` 的 `deviceTypes` 与设备一致 |
| 安装错误 9568276 | 残留安装记录 | 先卸载再装，不要改 bundle 名 |
| `sign-hap` exit 2：找不到 `hap-sign-tool.jar` / `java` | 工具链不全 | 显式传 `--tool` 与 `--java`（JDK 17+） |
| 签名失败并报凭据错误 | 别名或密码不对 | 核对 `env:` 变量名；密码不会被打印 |

## 8. 与其它文档的关系

| 主题 | 文档 |
|---|---|
| 阶段模型、两段式设计、fail-closed 不变量、可达性理由、限制 | [architecture.zh-CN.md](architecture.zh-CN.md) |
| 每个入口的参数与退出码 | [tools.zh-CN.md](tools.zh-CN.md) |
| 案例证据、数字、许可边界 | [cases.zh-CN.md](cases.zh-CN.md)、`apk2hap-cli/cases/*/README.md` |
| `apk2hap-cli/cli/case.ts` 清单与双模式契约 | [case-runner.md](case-runner.md) |
| 各语言适配器状态与坑 | [language-adapters.md](language-adapters.md)、`apk2hap-cli/adapters/*.md` |
| 构建工具链与类型检查的坑 | `apk2hap-cli/rules/pitfalls.md` |
| ArkTS 限制与 codemod 覆盖范围 | `apk2hap-cli/rules/arkts-restrictions.md` |
| agent 操作流程与 token 纪律 | `apk2hap-cli/skills/apk2hap-cli/SKILL.md` |

本文件独有：把 prepare 与 port 的边界写成规则、产物交接表、介入点表、门禁「失败后下一步」一列、runbook，以及从未签名 HAP 到安装运行的完整签名链。

已知文档缺口（本次不修）：9 个 CLI 入口不在 [tools.zh-CN.md](tools.zh-CN.md) 里——`sign-hap`、`check`、`transcribe-pack`、`resource-map`、`dependency-advisor`、`arkts-query`、`corpus`、`ai-touch`、`big-const`——而本 runbook 用到了 `transcribe-pack`。它们的当前参数以 `node cli/<tool>.ts --help` 为准。
