# 文档索引 / Documentation index

> 本文件是 **apk2hap-cli** 的细分子索引（原名 `index-apk2hap.md`，2026-11-26 随拆包改名为 `index-apk2hap-cli.md`）；根级文档总入口是 [README.md](README.md)。

根 README 只列入门线索，完整文档都在这里。英文主文件无后缀；英文主文件的中文译本用 `.zh-CN.md`，中文主文件的英文译本用 `.en.md`。内部设计与审计文档只有中文，表中标「—」；中文单语范围还包括 adapters 语言细则、harness 模板、tests fixture 与案例 README。代码块与命令保持原文（英文），不翻译。
The root README only lists entry points; the complete documentation lives here. English source files have no suffix; Chinese translations of English sources use `.zh-CN.md`, and English translations of Chinese sources use `.en.md`. Internal design and audit notes are Chinese-only and marked "—"; the same applies to the per-language adapter notes, harness templates, test fixtures, and case READMEs. Code blocks and commands stay in their source form (English) and are not translated.

## 核心文档 / Core docs

| 文档 / Doc | English | 中文 | 讲什么 / What it covers |
|---|---|---|---|
| 定位 / Positioning | — | [positioning.md](positioning.md) | 项目定位、输入输出、语言适配器、流水线、门禁与不做清单。 / Positioning, inputs/outputs, adapters, pipeline, gates, and non-goals. |
| 架构 / Architecture | [architecture.md](architecture.md) | [architecture.zh-CN.md](architecture.zh-CN.md) | 阶段模型、两段式设计、fail-closed 规则、确定性与边界。 / Stage model, two-phase design, fail-closed rules, determinism, and limits. |
| 工具参考 / Tool reference | [tools.md](tools.md) | [tools.zh-CN.md](tools.zh-CN.md) | 33 个入口的参数、退出码、MCP 与 npm 脚本。 / Flags, exit codes, MCP, and npm scripts for all 33 entrypoints. |
| 流程 / Workflow | [workflow.md](workflow.md) | [workflow.zh-CN.md](workflow.zh-CN.md) | 端到端可执行流程：prepare 与 port 的边界、阶段与门禁的失败处置、人工介入点、签名与装机链。 / Executable end-to-end procedure: prepare/port boundary, stage and gate failure handling, intervention points, signing and install chain. |
| 案例证据 / Case evidence | [cases.md](cases.md) | [cases.zh-CN.md](cases.zh-CN.md) | 三个案例的可复跑证据与许可边界。 / Reproducible evidence and licensing boundaries for the three cases. |
| 迁移路线表 / Migration routes | — | [migration-routes.md](../apk2hap-cli/docs/migration-routes.md) | 八条 APK→HAP 路线的判定口径、交接与验收边界。 / Judgment, handoff, and acceptance boundaries for the eight APK-to-HAP routes. |

## 契约 / Contracts

| 文档 / Doc | English | 中文 | 讲什么 / What it covers |
|---|---|---|---|
| 契约集 / Contracts | — | [exit-codes](contracts/gate-exit-codes.md) · [handoff-pack](../apk2hap-cli/docs/contracts/handoff-pack.md) · [migration-route](../apk2hap-cli/docs/contracts/migration-route.md) · [stack-input](contracts/stack-input.md) · [stack-verdict](contracts/stack-verdict.md) · [translation-policy](contracts/translation-policy.md) | 闸门退出码、交接包、路线注册表、栈判定输入/输出与翻译政策的契约正文与版本。 / Contract texts and versions for gate exit codes, handoff packs, the route registry, stack input/verdict, and translation policy. |

## 设计与分析（内部）/ Design & analysis (internal)

| 文档 / Doc | English | 中文 | 讲什么 / What it covers |
|---|---|---|---|
| case runner 契约 / Case runner contract | — | [case-runner.md](case-runner.md) | `apk2hap-cli/cli/case.ts` 的清单、双模式与退出码契约。 / Manifest, dual modes, and exit codes for `apk2hap-cli/cli/case.ts`. |
| 语言适配器可行性 / Language adapter study | — | [language-adapters.md](language-adapters.md) | Dart / C-C++ 适配器可行性与 Go/No-Go。 / Feasibility and go/no-go for Dart and C/C++. |
| js-ts 候选分析 / JS-TS candidates | — | [js-ts-candidates.md](js-ts-candidates.md) | legado web 模块的候选与工具缺口。 / Candidates and tooling gaps in the legado web modules. |
| js-ts 规模化候选 / JS-TS scale candidates | — | [js-ts-scale-candidates.md](js-ts-scale-candidates.md) | 规模化候选筛选与 yoga-layout 选型。 / Scale-candidate scan and the yoga-layout selection. |
| 工具化 backlog / Tooling backlog | — | [tooling-backlog.md](tooling-backlog.md) | 工具清单、token 估算与剩余工程。 / Tool inventory, token estimates, and remaining work. |
| 独立复核报告 / Independent review | — | [review-report.md](review-report.md) | 阶段 A 的复跑证据与数字口径复核。 / Re-run evidence and metric audit for phase A. |
| 自动化提升空间 / Automation headroom | — | [automation-headroom.md](automation-headroom.md) | task-50/51/54 的自动化提升空间评估：口径澄清、arkts-fix 实测、边界拆分试点与 Top 2。 / Automation headroom assessment: metric clarifications, measured arkts-fix, boundary-split pilot, and top 2. |
| UI 可转换性 / UI headroom | — | [ui-headroom.md](ui-headroom.md) | Compose/XML → ArkUI 的四层口径、比例证据与 Go/No-Go。 / Four-layer Compose/XML-to-ArkUI convertibility assessment, ratio evidence, and go/no-go. |
| manual 降幅 / Manual reduction | — | [manual-reduction.md](manual-reduction.md) | task-67 的 M 行数拆解、四条杠杆与保守/进取下降区间。 / task-67 breakdown of manual lines, four levers, and conservative/aggressive reduction ranges. |
| UI 语义映射 / UI semantic mapping | — | [ui-semantic-mapping.md](ui-semantic-mapping.md) | task-74 的 UI 语义映射、半自动化矩阵与 M→S 区间。 / task-74 UI semantic mapping, semi-automation matrix, and M-to-S ranges. |
| OHPM 等价替换 / OHPM equivalence | — | [ohpm-equivalence.md](ohpm-equivalence.md) | task-84 的 OHPM 候选核对与减代码量评估（仅 vendored epublib 有净减）。 / task-84 OHPM candidate audit and line-reduction assessment (only vendored epublib nets a reduction). |
| 口径台账 / Measurement ledger | — | [measurements.md](measurements.md) | 各数字族的输入范围、采集日期、出处与取代关系；引用数字必须带范围。 / Scope, date, provenance and supersession for each measurement family; any quoted number must carry its input scope. |

## 支撑文档 / Supporting docs

| 文档 / Doc | English | 中文 | 讲什么 / What it covers |
|---|---|---|---|
| 语言适配器 / Adapters | [README.en.md](../adapters/README.en.md) | [README.md](../adapters/README.md) | 适配器三钩子、支持矩阵与新增语言步骤。 / Three hooks, support matrix, and adding a language. |
| 语言适配器细则 / Adapter details | — | [jvm](../adapters/jvm.md) · [js-ts](../adapters/js-ts.md) · [dart](../adapters/dart.md) · [c-cpp](../adapters/c-cpp.md) · [swift](../adapters/swift.md) | 每种语言的状态、边界与坑。 / Per-language status, boundaries, and pitfalls. |
| ArkTS 限制 / ArkTS restrictions | [arkts-restrictions.en.md](../rules/arkts-restrictions.en.md) | [arkts-restrictions.md](../rules/arkts-restrictions.md) | ArkTS 严格模式限制与 codemod 覆盖范围。 / ArkTS strict-mode rules and codemod coverage. |
| API 映射 / API mapping | [api-mapping.en.md](../rules/api-mapping.en.md) | [api-mapping.md](../rules/api-mapping.md) | 已实测的 Android → HarmonyOS API 映射。 / Measured Android-to-HarmonyOS API mappings. |
| 踩坑清单 / Pitfalls | [pitfalls.en.md](../rules/pitfalls.en.md) | [pitfalls.md](../rules/pitfalls.md) | 构建工具链与类型检查的坑。 / Build-toolchain and type-checking pitfalls. |
| 转换占比规则 / Conversion-share rules | — | [conversion-share.json](../rules/conversion-share.json) | 四类转换占比的规则、v1.1 conservative/broad profile 与版本。 / Rules, v1.1 conservative/broad profiles, and version for the four conversion shares. |
| UI 映射规则 / UI mapping rules | — | [ui-mapping.json](../rules/ui-mapping.json) | UI 骨架白名单、safe/excluded 规则与 version 5 / sha256。 / UI skeleton allowlist, safe/excluded rules, and version 5 / sha256. |
| Agent 流程 / Agent workflow | [SKILL.en.md](../skills/apk2hap-cli/SKILL.en.md) | [SKILL.md](../skills/apk2hap-cli/SKILL.md) | 给 agent 的固定操作流程与 token 纪律。 / Fixed agent procedure and token discipline. |

## 案例与交接 / Cases and handoff

| 文档 / Doc | English | 中文 | 讲什么 / What it covers |
|---|---|---|---|
| 交接文档 / Handoff | — | [HANDOFF.md](../HANDOFF.md) | 当前状态、决策、未完成项与新会话接手步骤。 / Status, decisions, open items, and how to pick up the work. |
| legado 案例 / legado case | — | [legado/README.md](../cases/legado/README.md) | JVM 全链案例的范围、命令与硬数字。 / Scope, commands, and hard numbers for the JVM case. |
| js-ts 机制案例 / js-ts case | — | [js-ts/README.md](../cases/js-ts/README.md) | 9 行函数的 G1-G4 机制验证。 / G1-G4 mechanism check on a 9-line function. |
| js-ts 规模化案例 / js-ts-yoga case | — | [js-ts-yoga/README.md](../cases/js-ts-yoga/README.md) | 3,303 行 yoga-layout 的规模化验证。 / Scale validation on the 3,303-line yoga-layout port. |
| harness 模板 / Harness templates | — | [kotlin](../templates/kotlin-harness/README.md) · [kotlin-adapters](../templates/kotlin-adapters/README.md) · [node](../templates/node-harness/README.md) · [dart](../templates/dart-harness/README.md) · [cpp](../templates/cpp-harness/README.md) · [swift](../templates/swift-harness/README.md) | 每种语言的 golden harness 模板；kotlin-adapters 为 Kotlin/TS 边界拆分 adapter 套件。 / Golden-harness templates per language; kotlin-adapters is the Kotlin/TS boundary-split adapter kit. |
| 测试 fixture / Test fixtures | — | [extract-closure/README.md](../tests/fixtures/extract-closure/README.md) | extract-closure 的自造 fixture 说明。 / Self-contained fixtures for extract-closure. |

## 许可 / Licensing

| 文档 / Doc | English | 中文 | 讲什么 / What it covers |
|---|---|---|---|
| MIT 许可证 / MIT license | [LICENSE](../LICENSE) | [LICENSE](../LICENSE) | 本仓库的 MIT 许可与版权声明。 / MIT license and copyright notice for this repository. |
| 第三方许可 / Third-party licenses | [THIRD_PARTY_LICENSES](../THIRD_PARTY_LICENSES) | [THIRD_PARTY_LICENSES](../THIRD_PARTY_LICENSES) | 外部案例源码的许可证与再分发边界。 / Licenses and redistribution boundaries for external case sources. |

## 快速入口 / Quick links

- English README: [README.md](../README.md) · 中文说明: [README.zh-CN.md](../README.zh-CN.md)
- 工具与 npm 脚本 / Tools and npm scripts: [tools.md](tools.md) · [tools.zh-CN.md](tools.zh-CN.md)
- 案例 / Cases: [apk2hap-cli/cases/](../cases/) · 规则 / Rules: [apk2hap-cli/rules/](../rules/) · 模板 / Templates: [apk2hap-cli/templates/](../templates/) · 适配器 / Adapters: [apk2hap-cli/adapters/](../adapters/)
