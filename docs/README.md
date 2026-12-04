# 文档索引 / Documentation index

> **路径约定**：本文档代码路径均相对 `apk2hap-cli/`，实际运行需先 `cd apk2hap-cli`。
> 仓库级文件（`README.md`、`HANDOFF.md`、`LICENSE`、`THIRD_PARTY_LICENSES`）与 `docs/` 在项目根；
> 例外：迁移路线表与 migration-route / handoff-pack 两份契约随 CLI 走，在 `apk2hap-cli/docs/`（见 §2）；
> 代码、规则、案例、测试在 `apk2hap-cli/`。代码块里的命令示例保持原样，按上面的 `cd` 前提执行。

本仓（harmony-support）是聚合仓：2026-11-26 把 git 元数据、文档与仓库级公共文件提到项目根，2026-11-29 进一步拆仓——
`apk2hap-cli/`、`dsh-apk2hap/`、`archlinux-install/` 各自独立成仓，根只跟踪 44 个管理面文件（`AGENTS.md`、`README*`、`LICENSE`、`THIRD_PARTY_LICENSES`、`HANDOFF.md`、`.gitignore`、`package.json`、`projects.json`、`docs/`、`scripts/`）。
本文档是根级文档的总入口；apk2hap-cli 的中英双语细分索引在 [index-apk2hap-cli.md](index-apk2hap-cli.md)。

## 1 五条能力线

| 线 | 名称 | 要解决的问题 | apk2hap 入口 |
|---|---|---|---|
| L1 | 环境与工具链 | 在 Linux（Arch）上拿到可用的 DevEco Studio / Command Line Tools / OpenHarmony SDK，并自检环境 | `cli/doctor.ts`（`npm run doctor`）→ `src/build/doctor.ts` |
| L2 | 构建签名侧载 | 把 HarmonyOS 工程构建成 HAP、签名、装到真机或模拟器复测 | `cli/build-hap.ts`、`cli/sign-hap.ts`、`cli/device-test.ts` |
| L3 | APK→HAP 迁移 | 判栈 → 抽依赖闭包 → 生成转写任务包 → 换 UI 骨架 → 产出可编译 ArkTS 工程 | `cli/detect-stack.ts`、`cli/extract-closure.ts`、`cli/transcribe-pack.ts`、`cli/ui-skeleton.ts`、`cli/port.ts` |
| L4 | 映射与转写规则 | Android / JVM / JS-TS / Dart / Swift / C-C++ 到 ArkTS·ArkUI 的映射、语言适配、ohpm 等价与工程模板 | `rules/`、`adapters/`、`templates/`、`cli/resource-map.ts`、`cli/adapt-arkts.ts` |
| L5 | 平台与门禁 | 让「迁移做对了」可判定：金样对拍、差分门禁、静态检查、度量与台账 | `cli/verify-fidelity.ts`、`cli/gen-golden.ts`、`cli/diff-gate.ts`、`cli/check.ts`、`cli/lint-arkts.ts`、`tests/` |

`archlinux-install/`（deveco-linux-support 的 PKGBUILD 与构建脚本）是本仓内的独立 git 仓（登记 `tracking: separate`）：
根忽略它、不跟踪它的文件；AUR 工作副本与推送在 `~/build` 下进行，本仓不对它做任何 git 写。

## 2 本轮文档目录

根级仓库文件（不在 `docs/`）：

| 文件 | 内容 |
|---|---|
| [../README.md](../README.md) | 英文主 README：定位、能力、快速上手（apk2hap 原文） |
| [../README.zh-CN.md](../README.zh-CN.md) | 中文 README |
| [../AGENTS.md](../AGENTS.md) | AI 协作者约定：台账、门禁、提交流程 |
| [../HANDOFF.md](../HANDOFF.md) | 交接说明（数字口径与状态） |
| [../LICENSE](../LICENSE) · [../THIRD_PARTY_LICENSES](../THIRD_PARTY_LICENSES) | 许可证与第三方许可 |
| [../projects.json](../projects.json) | 子项目登记（机器可读真源） |
| [../scripts/check-projects.mjs](../scripts/check-projects.mjs) | 子项目登记一致性校验（门禁 `projects-sync`，支持 `--json` / `--self-test`） |
| [../scripts/sync-projects.mjs](../scripts/sync-projects.mjs) | 跨仓同步观测：每个独立仓的 HEAD 是否停在登记位置（只有 `--checkout` 才写盘） |
| [../scripts/run-all-tests.mjs](../scripts/run-all-tests.mjs) | 跨仓测试汇总：只跑登记了 `test` 的独立仓，容器仓自己不跑测试 |
| [../package.json](../package.json) | 容器仓根元数据（不声明成员仓、无 `test` 脚本） |

`docs/` 正文（按用途分四组）：

- **登记与治理**：[projects.md](projects.md)（子项目登记表与三方真源规则）、[../AGENTS.md](../AGENTS.md)（全局约定）
- **定位与架构**：[positioning.md](positioning.md)、[architecture.md](architecture.md) / [architecture.zh-CN.md](architecture.zh-CN.md)、[project-structure.md](project-structure.md)
- **流程与工具**：[workflow.md](workflow.md) / [workflow.zh-CN.md](workflow.zh-CN.md)、[tools.md](tools.md) / [tools.zh-CN.md](tools.zh-CN.md)、[case-runner.md](case-runner.md)、[migration-routes.md](../apk2hap-cli/docs/migration-routes.md)、[cases.md](cases.md) / [cases.zh-CN.md](cases.zh-CN.md)
- **契约**：[contracts/](contracts/)（gate-exit-codes、stack-input、stack-verdict、translation-policy）＋随包走 [apk2hap-cli/docs/contracts/](../apk2hap-cli/docs/contracts/)（migration-route、handoff-pack）
- **设计与分析（内部，中文）**：[modules.md](modules.md)、[measurements.md](measurements.md)、[review-report.md](review-report.md)、[tooling-backlog.md](tooling-backlog.md)、[language-adapters.md](language-adapters.md)、[ui-semantic-mapping.md](ui-semantic-mapping.md)、[ohpm-equivalence.md](ohpm-equivalence.md)、[js-ts-candidates.md](js-ts-candidates.md)、[js-ts-scale-candidates.md](js-ts-scale-candidates.md)、[manual-reduction.md](manual-reduction.md)、[agent-slot-reduction.md](agent-slot-reduction.md)、[ui-headroom.md](ui-headroom.md)、[automation-headroom.md](automation-headroom.md)

数据文件：[module-domain.json](module-domain.json)（模块-域映射，被 `cli/docs-metrics.ts` 等读取）。
细分的「英文 / 中文译本」对照表在 [index-apk2hap-cli.md](index-apk2hap-cli.md)（apk2hap-cli 细分索引；原名 index-apk2hap.md）。

## 3 子项目登记

登记真源是机器可读的 [`../projects.json`](../projects.json) 与人读的 [projects.md](projects.md)；
两者名字集合必须相等，由 `node scripts/check-projects.mjs`（门禁 `projects-sync`）断言。本表只是摘要，字段以登记文件为准。

| 项目 | 类型 | 位置 | 职责 | 测试 |
|---|---|---|---|---|
| `apk2hap-cli` | 独立 git 仓（separate） | `apk2hap-cli/` | 迁移流水线：命令门面 + 11 域实现 + 规则/模板/案例 | `node --test tests/`（仓根自跑） |
| `dsh-apk2hap` | 独立 git 仓（separate） | `dsh-apk2hap/` | DSH 插件适配层（18 个工具走进程边界） | `node --test tests/`（仓根自跑） |
| `archlinux-install` | 独立 git 仓（separate） | `archlinux-install/` | deveco-linux-support 的 PKGBUILD 与构建脚本；根不跟踪其内容，AUR 工作副本与推送在 `~/build` | 不在此登记 |
| `arkui-kit` | 独立 git 仓（separate，`role=design`） | `arkui-kit/` | 设计资产：MD3 token→theme→组件三层 ArkTS HAR 模板库（`kit/` 真源、`demo/` 消费方），legado-harmony UI 的唯一真源 | —（尚无测试脚手架） |

四项 `tracking` 全为 `separate`（`arkui-kit` 的 `role` 是 `design`）；容器仓不跑子项目测试，只做登记、跨仓对账与文档。

新增或改名子项目的两处更新（`projects.json` + `docs/projects.md`）与三方校验规则见 [projects.md](projects.md) 与 [../AGENTS.md](../AGENTS.md)。
