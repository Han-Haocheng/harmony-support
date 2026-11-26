# 模块契约：六层 + 横切「编排与接口」

本文件是模块边界的单一真源，供人和 agent 共同查证：每层负责什么、不负责什么、入口在哪、产物被谁共用、缺什么。
架构叙事见 [architecture.md](architecture.md)，运行手册见 [workflow.md](workflow.md)，CLI 逐参数见 [tools.md](tools.md)；本文件只做边界，不重复它们。

约定：

- 数字核实日期 2026-11-21（仓库 HEAD 的代码与既有文档）；来源写在括号里。
- 状态三级：**已实现**（代码可跑且被测试覆盖）、**仅接口**（有 CLI 或只有数据文件，缺关键实现）、**空白**（没有实现）。
- 不确定的数字写「未核实」，不写估值。
- 层内子模块用 L1a / L1b 编号；横切不占层号，记为 X。

## 1. 模块总表

| 层/子模块 | 职责一句话 | 入口 CLI | 实现落点 file:line | 输入 | 输出 | 门禁 |
|---|---|---|---|---|---|---|
| L1a 可行性判断 | 统计平台耦合、切边界候选、四档占比，只出报告 | apk2hap-cli/cli/analyze-coupling.ts / triage-boundary.ts / assess-conversion.ts | apk2hap-cli/src/inventory/analyze-coupling.ts:115（入口，help 后首条执行语句）；triage-boundary.ts:536；assess-conversion.ts:1388（ruleVersion 见 :1042） | Android/JVM 源码树 | JSON/Markdown 报告 | 无强制门禁；assess-conversion 自校验失败退出 1 |
| L1b 闭包与环境准备 | 从 entry 抽最小可编译子树，再打包成确定性上下文 | apk2hap-cli/cli/extract-closure.ts / pack-context.ts | apk2hap-cli/src/closure/extract-closure.ts:2397（extractClosure :1541）；pack-context.ts:1107（buildPack :892） | 源码树 + entry | 闭包目录（include/coupled/test 分类）；prompt 用 Markdown 包 | 无强制门禁 |
| L2a 准入门槛 | 先证明原实现可重复运行，否则 L2 不开工 | apk2hap-cli/cli/gen-golden.ts（物理属 L6a） | apk2hap-cli/src/golden/gen-golden.ts:896；EXIT_HARNESS 常量 :31 | 闭包 + harness | golden.json（两次逐字节一致才写） | 硬前置：exit 4 = 缺 harness，先补 harness |
| L2b 转写任务包 | 把源码切成 auto / agent / blocked 槽，生成任务 JSON 与 prompt | apk2hap-cli/cli/transcribe-pack.ts | apk2hap-cli/src/transcription/transcribe-pack.ts:1983（buildTranscribePack :1556；renderPromptMd :1801） | 闭包目录 + rules | transcription-task.json + prompt.md | 无独立门禁；被 port --transcribe-pack 可选调用 |
| L2c 语义编写 | 由 agent 或人按 agentSlots 写出可运行 TS，并用 replay 产出 actual | 无 CLI（agent/人工作业） | apk2hap-cli/cases/legado/replay.ts（手写）；port 只负责调用（port.ts:1603） | transcription-task.json + prompt.md | 可运行 TS；actual.json | L6a verify-fidelity 100% |
| L2d 结构适配 | 四类机械 codemod，把 TS 改成 .ets，残留只报不改 | apk2hap-cli/cli/adapt-arkts.ts（配套 apk2hap-cli/cli/arkts-fix.ts） | apk2hap-cli/src/adapters/adapt-arkts.ts:2099（EXIT_RESIDUAL :69）；arkts-fix.ts:362 | TS 树 | .ets 树 + adapt-report.json | exit 3 = 有残留（--fail-on-residual） |
| L3a 符号映射数据 | md 是唯一真源，JSON 是生成物并带 sourceSha256 守卫 | apk2hap-cli/cli/arkts-query.ts --build/--refresh | apk2hap-cli/src/arkts/arkts-query.ts:666（构造 bundle）、:688（verifyMappingSourceSha） | apk2hap-cli/rules/api-mapping.md | apk2hap-cli/rules/android-equivalence.json（schema 2） | 生成/查询侧哈希不一致即失败（android-mapping-stale）；消费侧只告警 |
| L3b 符号映射消费 | 读映射，按 import/调用点匹配，落到 mapped/manual/unmapped | apk2hap-cli/cli/transcribe-pack.ts | transcribe-pack.ts:458 loadMappings；:582 matchMapping；:734 detectApis；:720 classifyMapping | android-equivalence.json | editPlan.api（三档状态）+ manualPoints | 无独立门禁；unmapped 进入人工/agent 面 |
| L3c API 查询面 | 命令行查 Android→Harmony 等价、ArkTS 规则、平台限制 | apk2hap-cli/cli/arkts-query.ts | apk2hap-cli/src/arkts/arkts-query.ts:1005（main）；用法 :16-17、:55-56 | apk2hap-cli/rules/*.md、SDK 元数据 | 查询结果 JSON/Markdown | 查询失败按 fail() 退出 2 |
| L4a 整页模板替换（先组件后模板） | UI 层按 9 个实测模式（覆盖 96.1% 页面）整页替换；`ui-skeleton` 只对单个 Compose `.kt` 出结构骨架与 manualPoints | `apk2hap-cli/rules/ui-arkui-patterns.md`（9 模式）、`apk2hap-cli/rules/ui-component-contracts.md`（Top50 组件）、apk2hap-cli/cli/ui-skeleton.ts | apk2hap-cli/src/ui/ui-skeleton.ts:1141（main）；写文件 :1176-1177 | 一个 .kt/.ets 源文件 + 组件契约 | 整页 ArkUI（按模式）+ 组件实现 + <Name>.ets + mapping.md（manualPoints） | 生成物须过 lint/reach/build；不承诺像素/行为等价 |
| L4b 资源与主题 | stringResource/painterResource/theme token 的自动映射 | **无** | 只有 apk2hap-cli/rules/ui-mapping.json:101 excludedRules；ui-skeleton.ts:704 / :843 / :846-847 只写 manualPoints、TODO 注释与占位常量（不猜值） | — | — | 空白 |
| L5a 依赖与资源替换 | Gradle 依赖四档建议；Manifest/strings/colors 生成片段 | apk2hap-cli/cli/dependency-advisor.ts / resource-map.ts | apk2hap-cli/src/adapters/dependency-advisor.ts:1433（Status 类型 :29）；resource-map.ts:1560，写盘 :1506 | gradle 文件、Android 资源目录 | worklist.json / resource-map.json + resources 片段 | 无强制门禁 |
| L5b 工程装配 | module.json5 / app.json5 / oh-package.json5 的完整生成 | **无完整生成器** | 只有 module.json5 片段：resource-map.ts:1515；校验侧 doctor.ts:697、:929 | 上一步片段 | module.json5 片段（非完整工程） | doctor 只校验已有工程 |
| L5c 构建签名装机 | 环境预检、构建 HAP、本地签名、真机检查与安装 | apk2hap-cli/cli/doctor.ts / build-hap.ts / sign-hap.ts / device-test.ts | apk2hap-cli/src/build/doctor.ts:1158（main）；apk2hap-cli/src/device/sign-hap.ts:669（main）；apk2hap-cli/src/device/device-test.ts:782（main）；build-hap.ts:143（SDK 目录校验，不是入口：build-hap 是顶层脚本、无 main） | HarmonyOS 工程 + SDK + hvigor | 构建日志、HAP、设备报告 | BUILD SUCCESSFUL；doctor 无 FAIL；签名不绕过 |
| L6a 行为等价 | 证明「转对了」：golden 稳定、逐项/逐场景 100%、语料抽样 | apk2hap-cli/cli/gen-golden.ts / verify-fidelity.ts / corpus.ts | gen-golden.ts:896；verify-fidelity.ts:108（入口）；corpus.ts:9（用法） | 原实现 + harness；actual | golden.json；fidelity 报告；corpus 差异 | 100% 且无 MISSING；NO_ITEMS 仅在场景一致时通过 |
| L6b 编译可接受性 | 只证「能编译能装」：diff 分级、规则计数、全图可达 | apk2hap-cli/cli/diff-gate.ts / lint-arkts.ts / reachability-probe.ts / check.ts | diff-gate.ts:917（EXIT_NEEDS_REVIEW :59）；lint-arkts.ts:240（入口）；reachability-probe.ts:200（入口）；orchestration/check.ts:329（入口） | 适配前后树、工程 | 差异分级；ERROR+WARN 计数；未编译清单 | 0 ERROR + 0 WARN 级 arkts-*；diff exit 3 仅告警 |
| L6c 证据与审计 | 错误解释、规范数字重算、AI 介入面统计、case 聚合 | apk2hap-cli/cli/explain-errors.ts / docs-metrics.ts / ai-touch.ts / case.ts | explain-errors.ts:349（入口）；docs-metrics.ts:968（8 组规则 :531）；ai-touch.ts:527；case.ts:767 | hvigor 日志、case 真值、各报告 JSON | 诊断、docs-metrics.json、ai-touch.json、case 报告 | docs-metrics --check 有 mismatch 即 exit 1 |
| X 编排与接口 | 阶段机与对外接口；不实现转换 | apk2hap-cli/cli/port.ts / mcp-server.ts / apk2hap-cli/scripts/* | port.ts:1468（main），STAGE_ORDER :22；apk2hap-cli/cli/mcp-server.ts（18 工具，:349 arkts_query）；apk2hap-cli/scripts/stage-case.mjs、acceptance.mjs | 上述各层 CLI 与产物 | out/port-report.json、MCP 响应、发布回归报告 | port 无 FAIL 且无 SKIP；SKIP 不是通过 |

> 行号口径：表中「入口 :NN」统一指 help 分支之后的**首条真正执行语句**，不是 parseArgs 调用行，也不是 help 自身的 exit 行；读者跳到该行即可看到实际做了什么。

> 规格外但存在的两个工具，归属已定：**apk2hap-cli/cli/arkts-fix.ts** 是 L2d（结构适配）的配套修复环节，port 的 autofix 阶段调用它；**apk2hap-cli/cli/big-const.ts** 是通用重构工具（大常量表外置扫描，只扫描不改写），归 X 横切工具、**不属任何单层**。二者不在原六层清单里，但本文件按上述归属计入，不再等待裁决。

## 2. 六层分述

### L1 分诊与范围

- 职责边界：在写任何代码前回答两个问题——这个模块值不值得转（L1a），要被转的那棵最小子树是什么（L1b）。
- L1a 只产报告，不产代码树：analyze-coupling 统计文件/行/自动可转比例；triage-boundary 判「低 API ≠ 可拆」；assess-conversion 给 A/S/M/N 四档占比。
- L1b 产可编译子树：extract-closure 把文件分为 include / coupled 边界 / test，并报未解析符号；pack-context 生成无时间戳、逐字节可复现的 Markdown 包。
- 不负责：语义判断、API 等价、UI、工程装配、构建。L1 的产物是决策与输入，不是可交付代码。
- 关键实现：apk2hap-cli/src/inventory/*（三个报告器）、apk2hap-cli/src/closure/*（闭包 + 打包）；两者互不调用。
- 完成度：analyze-coupling 全仓口径 2,108 文件 / 404,343 行 / 可自动 13.1%（docs/review-report.md:1077）；triage-boundary 漏斗 834→71→35→5（docs/automation-headroom.md:237）；assess-conversion conservative 6.67 / 12.80 / 78.01 / 2.52（docs/review-report.md:2017；明细 :2060-2063）。
- 已知缺口：assess-conversion 只支持 --lang jvm；triage-boundary 只扫 .kt；非相对导入的别名解析只实现了 tsconfig/jsconfig 的 baseUrl+paths 与 vite 的 resolve.alias 两级，其它解析器语义（如 package.json imports/exports）未在文档中承诺（apk2hap-cli/adapters/js-ts.md 的 alias 限制；转述见 docs/review-report.md:1507）。
- 边界风险：L1a 的「13.1% 可自动」是 import 级启发式，不是转换验证结论；把它当承诺会高估 L2。

### L2 语义转写

- 职责边界：把原实现翻译成能在 Node 下跑的 TypeScript，再机械适配成 .ets；语义正确性由 L6a 的 golden 判定。
- L2a 是硬前置而非步骤：gen-golden 物理属于 L6a，但 L2 开工前必须已拿到 golden.json；缺 harness 时它 exit 4，此时 L2 一律不得开工。
- L2b 不写代码，只切任务：输出 transcription-task.json + prompt.md，把每个符号归入 auto / agent / blocked 槽，并给出 agentSlots。
- L2c 是唯一没有 CLI 的环节：agent 或人按 agentSlots 写 TS，再用手写 replay.ts 产出 actual.json；工具不生成语义体。
- L2d 只做四类机械改写（constructor options、copy patch、as const、成对改名），跨文件改名仅限 import type 且全部是类型位置。
- 不负责：API 语义替换（L3）、UI（L4）、工程装配（L5）、构建（L5c）；也不负责判定 golden 是否成立（L6a）。
- 关键实现：transcribe-pack.ts:1556 / :1801；adapt-arkts.ts:2099；scaffold 只生成「壳」（buildScaffold :1328），不生成函数体。
- 完成度（legado closure-bookhelp 子集实测，18,459 行，58 条映射口径）：185 文件、auto 108、agentSlots 363、agentLines 15,798、manualPoints 365、blocked 0（docs/review-report.md:3012-3021）。
- 缺口：语义体 100% 依赖 agent/人（15,798 行）；scaffold=null 79 槽（imports 49 / interface 10 / enum 7 / val 13）；blocked=0 只是任务包分类，风险表里 Room 18 槽与 JDK 35 槽仍标 blocked 语义。
- 复跑陷阱：--rules 必须写相对路径 rules，绝对路径会写进 task JSON 的 source.rulesDir 造成字节漂移（docs/agent-slot-reduction.md:346）。

### L3 平台 API 适配

- 职责边界：提供 Android → HarmonyOS 的符号/架构映射知识与查询面，并让转写任务包使用同一份数据。
- L3a 数据流是单向的：apk2hap-cli/rules/api-mapping.md 是唯一真源，apk2hap-cli/rules/android-equivalence.json 是生成物；手改 JSON 会被 --build/--refresh 覆盖。
- 守卫在生成/查询侧是硬失败：JSON 里的 sourceSha256 必须等于当前 md 的 sha256，否则报 android-mapping-stale（arkts-query.ts:688 verifyMappingSourceSha）。
- 消费侧只有软告警：transcribe-pack 也做同一哈希比对，但不一致时只提示「规则可能过期」，不阻断任务包生成（transcribe-pack.ts:446、:530），过期映射会被继续使用。
- L3b 消费侧有三档 automation（measured / inferred / manual-only）与三档命中状态（mapped / manual / unmapped）；unmapped 不猜，直接进 editPlan 的人工/agent 面。
- import 级识别只看 5 个前缀：android、androidx、com.google.android、com.android、com.huawei（transcribe-pack.ts:738）；其余平台符号只能靠调用点或人工。
- 不负责：替代实现本身（L2c 写代码）、UI 组件映射（L4）、依赖坐标替换（L5a）。
- 关键实现：arkts-query.ts:666/:688（生成与校验）；transcribe-pack.ts:458/:582/:734/:720（消费）；查询面 --android/--query/--rule（:55-56）。
- 完成度：58 条映射（symbol 18 / architecture 21 / method 7 / none 12）+ manualRules 12，生成物 20,064 字节。
- 未核实：任务规格提到「真实 import 覆盖约 1.3%」，该数字源自**仓库外的平台 import 频次抽样**（12 条映射对应约 200 次平台 import 命中，分母约 14,826 次平台 import）；仓库内没有对应测量脚本、无法从代码复现，故标未核实，不改成确定值。
- 缺口：21 条 architecture 与 7 条 method 无法机械替换；映射总量远小于真实 Android API 面；消费侧哈希只告警，过期映射可静默进入任务包。

### L4 UI 适配

- 职责边界：UI 层走整页模板替换——9 个实测模式（覆盖 96.1%）按「先重写组件、再套页面模板」落地；`ui-skeleton` 只对单个 Compose .kt 生成结构骨架，把不能机械映射的点写成 mapping.md 的 manualPoints，不承诺整页生成。
- 输入限制是硬的：一次一个 .kt 文件，--out 必须在 --src 之外；不处理跨文件组件、导航、状态提升。
- `ui-skeleton` 已实现：白名单布局/控件/修饰符 + 少量 safe rules，输出 <Name>.ets 与 mapping.md，mapping 里给出未映射项与主题 token；产物是单文件结构骨架，不承担整页模板。
- 完成度：apk2hap-cli/rules/ui-mapping.json 的 components 表 28 个键，其中 unmappedKnown 18 个（apk2hap-cli/rules/ui-mapping.json:331-350），即 28 个已知组件里 18 个没有映射。
- 文档数字：三页原型节点覆盖 53.3% → 61.1%（+7.8pp，docs/review-report.md:2054）；这只说明节点被生成，不代表像素/行为等价。
- L4b 是空白：stringResource、painterResource、主题/token 被列进 excludedRules（apk2hap-cli/rules/ui-mapping.json:101-108），代码只在 ui-skeleton.ts:704 / :843 / :846-847 写 manualPoints、TODO 注释与占位常量（不猜值），没有资源或主题生成器。
- 不负责：自绘/动画/手势/Sheet/Dialog/WebView/AndroidView（文档明确不自动）、资源资产审计、像素级还原。
- 缺口：28 中 18 未映射；主题与字符串/图标全部人工；无多文件与页面级组合；v3 文档与当前 version 5 已漂移（见 §7）。

### L5 工程与构建

- 职责边界：把转换结果落进一个能构建、能签名、能装机的 HarmonyOS 工程；不负责语义与 UI 正确性。
- L5a 只给建议与片段：dependency-advisor 输出 auto / partial / manual / none 四档 worklist（Status 类型 :29），resource-map 生成 Manifest 权限、string.json、color.json 片段。
- L5a 实测面（legado）：228 个 Gradle 依赖 —— auto 3 / partial 5 / manual 207 / none 13 / blocked 1；资源侧 strings 14,657、colors 907、drawables 231、manual 422（docs/agent-slot-reduction.md:335）。
- L5b 现状：没有完整工程生成器。resource-map 写出的是 module.json5 **片段**（resource-map.ts:1515），app.json5 与 oh-package.json5 在 apk2hap-cli/src/ 下没有任何生成代码，apk2hap-cli/templates/ 只有 harness 模板，没有工程骨架。
- L5c 已实现：doctor 做 13 点预检；build-hap 出 BUILD SUCCESSFUL 但不签名；sign-hap 用调用方提供的 AGC 材料本地签名；device-test 做检查/安装/启动/hilog/截图。
- 不负责：创建签名材料、AGC 登录、profile/UDID 注册（sign-hap 头注释 :16-19 明确不做），也不负责修复工程配置错误（doctor 只报）。
- 完成度：L5a 已实现；L5b 仅片段级；L5c 已实现但依赖外部 SDK/AGC。
- 缺口：无 app.json5/oh-package.json5 生成器；构建产物默认 unsigned，安装报 9568320；ohpm CLI 不在 PATH，oh-package.json5 依赖为空，无法声称 ohpm install 验证（docs/ohpm-equivalence.md:6）。

### L6 行为验证

- 职责边界：分成两件不能互相替代的事——证「转对了」（L6a）与证「能编译能装」（L6b），再由 L6c 把证据变成可复查的数字。
- L6a：gen-golden 跑两遍原实现、逐字节一致才写 golden；verify-fidelity 逐项 + 逐场景，golden 有而 actual 缺 = MISSING 直接失败；corpus 做确定性抽样/过滤/双实现差异。
- L6a 的关键限制：golden 覆盖的是场景，未覆盖分支与错误路径不被证明（docs/architecture.md:161）；.ets 不能在 Node 下重放，行为等价只在 TS 侧成立（:162）。
- L6b：diff-gate 把行级差异分为 type-only / import-path / needs-review，exit 3 默认只告警、不是语义证明；lint-arkts 与 reachability-probe 统计 ERROR + WARN 级 arkts-*。
- L6b 的可达性教训：legado 入口可达 7 模块 135 个错误，全 22 模块 178 个（177 硬 + 1 WARN），多出的 42 个（= 177 硬错误 − 135）落在入口不可达文件里（docs/architecture.md:89-92）。
- check.ts 是「正常 build + 全图 probe + 未编译清单」的合成命令；它不复制 build/probe 逻辑，只做聚合（check.ts:6-9）。
- L6c：explain-errors 把 hvigor 日志变成规则 + file:line:col + 修复锚点；docs-metrics 从 case 真值重算规范数字并用 --check 扫文档矛盾（8 组规则，docs-metrics.ts:531）；ai-touch 只读四类报告算 AI 介入面；case.ts 聚合 case.json 声明的阶段；进度汇总用 `progress` join analyze / pack / case / fidelity 产物（缺 sha 声明的案例判 `unpaired`，sha 不一致判 `stale`，均不进统计）。
- 不负责：L6b 不证明等价，L6a 不证明编译；两者都过也不等于产品正确。
- 缺口：diff-gate 是词法分级；lint/reach 依赖 hvigor 日志格式；F32 标记 52 处但合成场景未触发（docs/architecture.md:163）。

## 3. 共用产物与耦合点

| 产物 | 生产方 | 消费方 | 错一处的连带影响 |
|---|---|---|---|
| apk2hap-cli/rules/api-mapping.md → apk2hap-cli/rules/android-equivalence.json | L3a（arkts-query --build） | L3b（transcribe-pack）、L3c（查询）、L2b（任务包 editPlan） | md 改了不重建 JSON：生成侧报 stale，消费侧只告警；JSON 手改被覆盖；映射错一条，L2b 的槽分类与 manualPoints 全部连带漂移 |
| 闭包目录（include/coupled/test） | L1b（extract-closure） | L2b（切任务）、L2d（适配输入）、L6a（golden 来源） | 闭包多/少一个文件：golden 与 actual 覆盖面变化，fidelity 可能变成 NO_ITEMS 或 MISSING |
| transcription-task.json + prompt.md | L2b | L2c（agent/人作业）、ai-touch（L6c 统计） | 槽分类错：agent 写错目标；字节漂移会让 ai-touch 与历史数字不可比 |
| apk2hap-cli/cases/<case>/golden.json | L6a | L2a 前置、port fidelity 阶段 | golden 不成立（两次不一致）时 L2 全部结论失去基准 |
| apk2hap-cli/cases/<case>/actual.json 或 replay.ts 产物 | L2c / port（port.ts:1603） | L6a verify-fidelity | actual 缺条目被记 MISSING；replay 改了口径会让历史对比失效 |
| 适配前后两棵树 | L2d（adapt-arkts / arkts-fix） | L6b diff-gate、L5c lint/reach/build | 树错位让 diff 把机械改动误判成 needs-review，或漏掉真风险 |
| 工程骨架（module.json5 / app.json5 / oh-package.json5） | L5b（当前仅片段） | L5c 构建/签名/装机、L6b 编译门禁 | 骨架不完整时 L5c 全部 SKIP；doctor 的 13 点预检只能报错不能补 |
| apk2hap-cli/rules/ui-mapping.json | L4a（读取） | L4a 生成、mapping.md、ai-touch（ui 来源） | 规则改版不重算 sha：mapping.md 与文档数字对不上；excludedRules 变动会改变人工面统计 |
| out/port-report.json | X（port.ts:1646 写） | L6c 审计、CI、评审 | 报告结构变会打断所有下游消费方；SKIP 语义写错会把不完整当通过 |
| docs 里的规范数字 | L6c（docs-metrics） | 全仓库文档 | 数字漂移只能靠 --check 的 8 组已知规则发现；规则外的手写数字不会被检测 |

## 4. 层间准入与准出契约

| 层 | 进入条件（准入） | 完成判据（准出） | 不满足时的行为 |
|---|---|---|---|
| L1 | 有可读的 Android/JVM 源码根 | 报告产出且给出 go/no-go 与闭包目录 | 无强制门禁；报告缺失则 L2 无输入 |
| L2 | golden.json 已存在且稳定（L2a，exit 0）；闭包与上下文包已就绪 | 可运行 TS + actual.json；adapt-arkts 无残留（--fail-on-residual 时 exit 0） | 缺 harness：gen-golden exit 4，L2 不开工；有残留：adapt exit 3 |
| L3 | apk2hap-cli/rules/api-mapping.md 与生成的 JSON 的 sourceSha256 一致 | 任务包里的 API 命中落到 mapped / manual / unmapped，无「猜」的替换 | sha 不一致：android-mapping-stale 失败；unmapped 如实进入人工面 |
| L4 | 单个 Compose 文件，--out 在 --src 之外 | 生成 .ets + mapping.md，manualPoints 列全不可映射项 | 无白名单组件可映射：exit 1；不承诺像素等价 |
| L5 | 已有可构建的 HarmonyOS 工程骨架；SDK 26.0.0/ets 与 hvigor 就位 | doctor 无 FAIL；build-hap 出 BUILD SUCCESSFUL；需要装机时 sign-hap + device-test 成功 | 前置缺失：相关阶段 SKIP（SKIP 不是通过）；unsigned HAP 安装报 9568320 |
| L6 | 有 golden、actual、适配前后树、可构建工程 | L6a 100% 且无 MISSING；L6b 0 ERROR + 0 WARN 级；L6c 报告可复查 | fidelity 差异 exit 1；lint/reach 有诊断 exit 1；docs-metrics --check mismatch exit 1 |
| X | 上述层产物在磁盘上可用 | port 无 FAIL 且无 SKIP（WARN 允许）；case 聚合一致 | 任一 FAIL 停止后续阶段（--continue 除外）；任一 SKIP 整体 exit 1 |

跨层硬约束（代码里的事实，不是建议）：

- 阶段间只通过磁盘文件交换，不传内存对象（docs/workflow.md:49）。
- SKIP 不等于通过：port 的 pass 条件要求无 FAIL、无 SKIP、且至少一个 PASS/WARN（port.ts:1381）。
- WARN 只有一个来源：diff-gate exit 3（docs/workflow.md:80）。

## 5. 横切「编排与接口」

X 不占层号，因为它不生产也不验证任何转换产物；它只决定谁在什么时候被调用，以及外部怎么进来。

- **port 是唯一集成器**：STAGE_ORDER 在 apk2hap-cli/src/orchestration/port.ts:22，固定九阶段 analyze → adapt → autofix → diff → fidelity → lint → reach → build → device；--stages 只能选子集，不能改顺序。
- port 不是层，也不是转换器：它 spawn 各层 CLI，自己不实现分析、适配或构建（docs/workflow.md:33）。
- **prepare 链在 port 之外**：triage / boundary / assess / closure / context / golden 六步不被 port 串起来；除 analyze 外，extract-closure、pack-context、triage-boundary、assess-conversion、gen-golden 都不会在 port 内运行（docs/workflow.md:47）。
- 唯一例外是显式 opt-in：--transcribe-pack 会在 analyze 之后、adapt 之前调用 L2b（port.ts:1630；默认关闭）。
- case.ts 是另一个聚合器，不是第二个 port：它读 apk2hap-cli/cases/*/case.json，按 stages 或 runner 模式调用既有 CLI，不复制阈值比较（docs/case-runner.md:11-13）。
- mcp-server.ts 是薄封装：18 个工具（apk2hap-cli/cli/mcp-server.ts:65-349），每个工具只转调同名 CLI，不复制门禁逻辑；apk2hap-cli/src/mcp/ 目录尚不存在，MCP 实现仍在 apk2hap-cli/cli/。
- apk2hap-cli/scripts/*：stage-case.mjs 做外部证据 staging + sha256 校验；acceptance.mjs 做发布级五段回归；二者都在 port 之外。
- 归属已定（不属六层规格）：big-const.ts 是通用重构工具（大常量外置扫描，只报不改），归 X、不属任何单层；arkts-fix.ts 是 L2d 的配套修复器，由 port 的 autofix 阶段调用。

## 6. 完成度总表

| 模块 | 量化指标 | 数值 | 状态 | 来源 |
|---|---|---|---|---|
| L1a | 全仓可自动比例 | 13.1%（2,108 文件 / 404,343 行） | 已实现 | docs/review-report.md:1077 |
| L1a | 边界分诊漏斗 | 834 → 71 → 35 → 5 | 已实现 | docs/automation-headroom.md:237 |
| L1a | 四档占比（conservative） | 6.67 / 12.80 / 78.01 / 2.52 | 已实现 | docs/review-report.md:2017 |
| L1b | legado 闭包规模 | 22 模块 / 2,898 行 | 已实现 | docs/case-runner.md:21 |
| L1b | 上下文包样例 | 5 文件 / 1,410 行 / 8,956 B / 212 签名 | 已实现 | docs/automation-headroom.md:206 |
| L2a | 稳定 golden 规模 | 38,826 B / 62 页 | 已实现 | docs/case-runner.md:21 |
| L2b | 任务包分类 | auto 108 / agentSlots 363 / blocked 0 / manualPoints 365 | 已实现 | docs/review-report.md:3015-3018 |
| L2b | 体积 | promptChars 430,708 / taskJsonBytes 1,949,908 | 已实现 | docs/review-report.md:3023-3024 |
| L2c | 需人工/agent 写的行数 | 15,798 行（agentLines） | 无自动化实现 | docs/review-report.md:3017 |
| L2d | codemod 规模（legado） | 43 Options / 41 Patch / 9 as const / 9 renamePairs | 已实现 | docs/review-report.md:1251 |
| L3a | 映射条数 | 58（symbol 18 / architecture 21 / method 7 / none 12）+ manualRules 12 | 已实现 | apk2hap-cli/rules/android-equivalence.json；文档同口径 |
| L3b | import 识别前缀 | 5 个 | 已实现（窄） | transcribe-pack.ts:738 |
| L3b | 真实 import 覆盖 | 规格称约 1.3%（外部抽样：约 200 / 14,826） | 未核实 | 仓库外抽样估算，无测量脚本 |
| L4a | 组件映射 | 28 个键中 18 个 unmappedKnown | 已实现（部分） | apk2hap-cli/rules/ui-mapping.json:331-350 |
| L4a | 三页节点覆盖 | 53.3% → 61.1% | 已实现 | docs/review-report.md:2054 |
| L4b | 资源/主题自动映射 | 0（仅 excludedRules + TODO） | 空白 | apk2hap-cli/rules/ui-mapping.json:101 |
| L5a | 依赖四档 | auto 3 / partial 5 / manual 207 / none 13（共 228） | 已实现 | docs/agent-slot-reduction.md:335 |
| L5a | 资源面 | strings 14,657 / colors 907 / drawables 231 / manual 422 | 已实现 | 同上 |
| L5b | 完整工程生成器 | 0（仅 module.json5 片段） | 仅接口 | resource-map.ts:1515；src 无 app.json5/oh-package 生成 |
| L5c | 预检项 | 13 点 | 已实现 | docs/tools.md:16 |
| L5c | 签名 | 依赖外部 AGC 材料，不自动化 | 已实现（外部依赖） | apk2hap-cli/src/device/sign-hap.ts:16-19 |
| L6a | ArkTS 侧行为重放 | 0（.ets 不能在 Node 重放） | 空白（设计如此） | docs/architecture.md:162 |
| L6b | 可达性差异 | 入口 7 模块 135 → 全 22 模块 178（177+1） | 已实现 | docs/architecture.md:89-92 |
| L6c | 文档漂移检测规则 | 8 组 | 已实现 | docs-metrics.ts:531 |
| X | port 阶段数 | 9（默认 7，autofix/device 需显式开启） | 已实现 | port.ts:22；docs/workflow.md:33、:60（阶段表） |
| X | MCP 工具数 | 18 | 已实现 | apk2hap-cli/cli/mcp-server.ts:65-349 |
| 全仓 | CLI 数 | 30 | 已实现 | apk2hap-cli/cli/ 目录实际文件数；25 条基线映射见 docs/project-structure.md:201-229；与 docs/tools.md:5 的 23 已漂移 |
| 全仓 | 测试 | 33 个测试文件；551 总 / 549 通过 / 0 失败 / 2 跳过（2026-11-20） | 已实现 | docs/review-report.md:3030 |

## 7. 已知缺口清单（按影响面排序）

| # | 缺口 | 层 | 影响 | 状态 |
|---:|---|---|---|---|
| 1 | 映射表只覆盖 58 条，import 级只认 5 个前缀；消费侧哈希过期只告警；「真实 import 覆盖」没有可复算口径 | L3 | 新项目里绝大多数平台符号会落到 unmapped/manual，自动化上限被低估或高估都无法判断；改过 md 却忘记重生成时，旧映射仍会被静默使用 | 部分实现 |
| 2 | 资源与主题零自动化：28 组件中 18 未映射，stringResource/painterResource/theme token 全部排除 | L4 | 任何真实页面都要人工补资源与主题，UI 层不能独立交付 | 空白 |
| 3 | 无完整工程生成器：app.json5、oh-package.json5 没有生成代码，module.json5 只有片段 | L5b | 换一个目标工程必须手工搭骨架，L5c 全部门禁在缺骨架时只能 SKIP | 仅接口 |
| 4 | 语义体无自动生成：15,798 行、363 个 agent 槽必须 agent/人写；blocked 语义风险仍在 | L2 | 转写成本与正确性取决于人/agent，流水线无法端到端无人 | 设计如此 |
| 5 | 签名依赖外部 AGC 材料，构建默认 unsigned | L5c | 无签名材料的机器只能到「构建成功」，装不了机；9568320 需人工补材料 | 外部依赖 |
| 6 | 编译门禁不等于行为等价：.ets 不能重放，diff-gate 只是词法分级 | L6b | 全绿也只证明能编译、改动类型安全，不证明运行结果一致 | 设计如此 |
| 7 | golden 只覆盖场景，F32 的 52 处标记未在合成场景触发 | L6a | 未覆盖分支与浮点行为没有被证明，fidelity 100% 是场景级结论 | 部分实现 |
| 8 | 文档数字漂移：tools.md 写 23 入口/17 MCP 工具，实际 30 CLI/18 工具；ui-mapping 文档写 v3，实际 version 5 | X / 文档 | 人和 agent 会按过期数字做判断；docs-metrics 只检测 8 组已知数字，检测不到入口数与版本号。tools.md 的补齐已有卡 **T-20261120113343** 在跟；ui-mapping 版本号属同类文档修正，不动代码 | 部分实现（有卡在跟） |
| 9 | MCP 实现仍在 apk2hap-cli/cli/，apk2hap-cli/src/mcp/ 不存在 | X | 与 project-structure 的 phase2 目标不一致；重构时 MCP 是唯一没有 src 落点的入口 | 仅接口 |

## 8. 与其它文档的关系

- [workflow.md](workflow.md)：讲**怎么跑**——每条命令的真实参数、每个门禁失败后的下一步、人工/agent 介入点。本文件不重复命令细节。
- [architecture.md](architecture.md)：讲**架构与不变量**——两阶段转换、fail-closed 契约、可达性为何是一等要求、局限与效度威胁。本文件只引用其结论做边界判断。
- [tools.md](tools.md)：讲**每个 CLI 的契约**——参数、退出码、报告字段。本文件只标「入口是谁」，不抄参数表。
- [project-structure.md](project-structure.md)：讲**目录与域映射**（cli → src 的 25 条迁移表与依赖规则）。本文件的层划分与它的「域」不是一一对应，层是交付阶段，域是代码归属。
- [agent-slot-reduction.md](agent-slot-reduction.md) 与 [review-report.md](review-report.md)：L2/L3 数字的真值来源，含口径分代说明；引用本文件的数字前先看这两处的口径。
- [ui-semantic-mapping.md](ui-semantic-mapping.md) / [ui-headroom.md](ui-headroom.md)：L4 的映射矩阵与杠杆估算；本文件只取「28 / 18 / 53.3→61.1」三个可复查数字。
- [case-runner.md](case-runner.md) / [cases.md](cases.md)：L6c case 聚合契约与三类 case 的真值。
- [manual-reduction.md](manual-reduction.md) / [automation-headroom.md](automation-headroom.md)：manual 面与自动化上限的分析；层内「为什么不做」的论证在那里，不在本文件。
- 本文件不新增任何数字：§1/§2/§6 的数字全部来自代码常量或上述文档，改了代码或文档要同步改这里，并用 docs-metrics --check 复验。
