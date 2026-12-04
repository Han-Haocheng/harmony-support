<p align="center"><a href="README.md">English</a> | <strong>简体中文</strong></p>

<p align="center">
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/license-MIT-263146?style=flat-square"></a>
  <img alt="Node.js >= 22" src="https://img.shields.io/badge/Node.js-%3E%3D22-339933?style=flat-square&logo=nodedotjs&logoColor=white">
  <img alt="Runtime dependencies: 0" src="https://img.shields.io/badge/runtime%20dependencies-0-brightgreen?style=flat-square">
  <img alt="HarmonyOS ArkTS" src="https://img.shields.io/badge/HarmonyOS-ArkTS-0A59F7?style=flat-square">
  <img alt="MCP tools: 17" src="https://img.shields.io/badge/MCP-17%20tools-5c4ee5?style=flat-square">
  <img alt="Status: pre-release" src="https://img.shields.io/badge/status-pre--release-7da1de?style=flat-square">
</p>

# apk2hap

**APK→HAP 源码级迁移流水线：语言适配器 + 可验证门禁。**

apk2hap 不是 APK 反编译或二进制转换工具。输入是**源码**（当前支持 Kotlin/Java 与 JS/TS，更多语言走适配器）；APK 与 HAP 是两端平台的构建产物——APK 是 Android 源工程侧产物，HAP 是 HarmonyOS 目标侧产物。因此这里的「迁移应用」指迁移源码并重新构建，而不是解包/重打包。ArkTS 适配只是流水线中的一个语言适配器，不是产品全部。

流水线让迁移的每一步都可执行、可核验：先编译并运行原实现，产出 golden 基准；再用 TypeScript 语义转写重放并逐项比对；最后适配 ArkTS，通过编译与可达性门禁后才构建 HAP。语义转写仍由人或 agent 完成，机械适配、编排与验证交给工具。

## 仓库布局

`harmony-support` 是聚合仓，用它组织四个独立 git 仓。根只跟踪自己的管理面——44 个文件：`AGENTS.md`、`README*`、`LICENSE`、`THIRD_PARTY_LICENSES`、`HANDOFF.md`、`.gitignore`、`package.json`、`projects.json`、`docs/`、`scripts/`；`apk2hap-cli/`、`dsh-apk2hap/`、`archlinux-install/`、`arkui-kit/` 被根忽略，各自在自己的仓里提交。
登记有两面——机器可读的 [`projects.json`](projects.json) 与人读的 [docs/projects.md](docs/projects.md)，
`node scripts/check-projects.mjs` 保证两者与 git 索引一致。

| 子项目仓 | 职责 | 入口 | 测试（在各自仓根执行） |
|---|---|---|---|
| `apk2hap-cli` | 迁移流水线：命令门面、`src/` 各域实现，以及 `rules/` `adapters/` `templates/` `cases/` | `bin/apk2hap.mjs`、`cli/*.ts` | `node --test tests/` |
| `dsh-apk2hap` | DSH 插件适配层：把工具清单注册成 dsh-plugin，调用一律走进程边界 | `index.js`、`dsh-plugin.json` | `node --test tests/` |
| `arkui-kit` | 设计资产：MD3 token→theme→组件三层 ArkTS HAR 模板库——`kit/` 是真源、`demo/` 是消费方，legado-harmony UI 的唯一真源 | `kit/src/main/ets`、`demo` | —（尚无测试脚手架） |

测试在各自仓根自跑（`cd apk2hap-cli && npm test`）：根没有 `test` 脚本、不代跑子项目测试；要一次跨仓跑完用容器仓的手动聚合 `node scripts/run-all-tests.mjs`。`archlinux-install/` 是容器仓目录下的独立 git 仓（登记为 `tracking: separate`）：根忽略它、不跟踪其文件，AUR 工作副本与推送在 `~/build` 下进行。`arkui-kit/` 同样是独立的设计资产仓；它还没有测试脚手架，跨仓串跑对它无事可做。

## 提供什么

- **零依赖的确定性 CLI。** 23 个入口（21 个 `apk2hap-cli/cli/*.ts` + 2 个脚本）、20 个 npm 脚本，Node >= 22 直接运行 TypeScript，无构建步骤、无运行时依赖。
- **没有 golden 就没有结论。** `gen-golden` 跑原实现两次，逐字节一致才写基准；`verify-fidelity` 要求 100% 项与场景一致。
- **两段式转换。** 先把 Kotlin/Java 或 JS/TS 表示为可运行的 TypeScript，再适配 ArkTS；可执行的中间层是行为比对的前提。
- **fail-closed 门禁。** WARN 级 `arkts-*` 计入错误；缺失保真场景判 FAIL；适配残留默认 FAIL；lint 每次干净构建，避免缓存造成假通过。
- **可达性靠实测，不靠假设。** `reachability-probe` 把全部源文件拉进工程临时副本。legado 案例中，入口可达 lint 只看到 135 条错误；
  全量可达为 178 条（硬 177 + 1 条 WARN），其中 42 条分布在 8 个 lint 未检查的文件里。
- **可复现案例。** 外部证据经 stage 与 sha256 校验；第三方源码不入库，仓库只提交 harness、golden/actual 数据与案例脚本。
- **面向 agent 的接口。** 17 个 MCP 工具通过 JSON-RPC 2.0 stdio 暴露同一批 CLI，不复制门禁逻辑。

## 流水线

```text
上游源码（Kotlin/Java、JS/TS）
  │ 准备（每个模块一次）
  │ analyze-coupling → extract-closure → pack-context → gen-golden
  │ TypeScript 语义转写 → verify-fidelity（必须 100%）
  ▼
port — 9 个阶段，固定顺序（autofix 可选）
  analyze → adapt → autofix* → diff → fidelity → lint → reach → build → device*
  （* autofix 需 --autofix；device 需 --device；安装还需已签名 HAP）
  ▼
未签名 HAP，或已签名 HAP 安装并启动
```

`doctor` 在构建前检查 SDK、hvigor 与工程元数据。`port` 默认失败即停（`--continue` 可继续），每阶段一行摘要、日志落盘、输出 JSON 报告。

## 快速开始

无需安装：克隆仓库后用 Node >= 22 直接运行。

```bash
node cli/analyze-coupling.ts --list-langs
node cli/doctor.ts --project <project> --sdk <sdk> --hvigor <hvigor>

# 分诊、抽闭包、生成确定性上下文包
node cli/analyze-coupling.ts --root <project> --lang jvm
node cli/extract-closure.ts --root <project> --entry <entry.kt> --out out/closure --closure-mode minimal
node cli/pack-context.ts --closure out/closure --exclude Main.kt --out out/context.md

# 产出并校验 golden
node cli/gen-golden.ts --lang jvm --src out/closure --main out/closure/Main.kt --out out/golden
node cli/verify-fidelity.ts --golden out/golden/golden.json --actual out/actual.json

# 适配 ArkTS 并跑门禁
node cli/adapt-arkts.ts --src <case>/ts --out out/ets --ets --report out/adapt.json
node cli/diff-gate.ts --before <case>/ts --after out/ets
node cli/port.ts --project <project> --case <case> --stages all --report out/report.json
```

真机阶段必须显式启用：

```bash
node cli/port.ts --device <device>:<port> --signed-hap <signed.hap> \
  --bundle <bundle> --ability EntryAbility --stages device
```

## 工具

所有工具都支持 `--help`；完整参数、报告字段与退出码见 [docs/tools.zh-CN.md](docs/tools.zh-CN.md)。

- **分诊与环境：** `analyze-coupling`、`triage-boundary`、`assess-conversion`、`doctor`。
- **闭包与上下文：** `extract-closure`、`pack-context`。
- **基准与保真：** `gen-golden`、`verify-fidelity`。
- **适配与诊断：** `adapt-arkts`、`arkts-fix`、`ui-skeleton`、`diff-gate`、`explain-errors`。
- **门禁与构建：** `lint-arkts`、`reachability-probe`、`build-hap`、`port`。
- **证据与真机：** `case`、`docs-metrics`、`device-test`、`stage-case`、`acceptance`。
- **Agent 接口：** `mcp-server`（17 个工具）。

## 案例

legado 的上游 triage 覆盖 2,108 文件 / 404,343 行，其中 13.1% 可自动转换。

| 案例 | 范围 | 证据 |
|---|---|---|
| [`apk2hap-cli/cases/legado`](apk2hap-cli/cases/legado/README.md) | JVM（Kotlin）分页算法，上游为 GPL-3.0 Android 工程；源码外部。 | 闭包 22 文件 / 2,898 行；TS 22 文件 / 4,925 行；ArkTS 22 文件 / 5,597 行；保真 62/62 页（100%）；178 条 → 8 条残留（4 个人工点）→ 0；未签名 HAP 可构建。 |
| [`apk2hap-cli/cases/js-ts`](apk2hap-cli/cases/js-ts/README.md) | JS/TS 机制验证，9 行函数；源码外部。 | G1-G4 PASS；golden 297 B；2 组输入 / 7 项；逐项一致（7/7，100%）；1 条预期 ArkTS 错误经 2 行类型抽取修复。 |
| [`apk2hap-cli/cases/js-ts-yoga`](apk2hap-cli/cases/js-ts-yoga/README.md) | 3,303 行 MIT yoga-layout TypeScript 移植；源码外部。 | G1-G4 PASS；golden 1,662 B；4 组输入 / 44 项；逐项一致（44/44，100%）；ArkTS 在 47 模块探针上 136 → 0。 |

[apk2hap-cli/cases/](apk2hap-cli/cases/) 下的案例 README 均为中文；上表是同一证据的中文概要。

## 文档

| 文档 | 内容 |
|---|---|
| [docs/README.md](docs/README.md) | 文档索引：面向读者与 agent 的入口。 |
| [docs/architecture.zh-CN.md](docs/architecture.zh-CN.md) | 阶段模型、两段式设计、fail-closed 规则、确定性与边界。 |
| [docs/tools.zh-CN.md](docs/tools.zh-CN.md) | 完整工具表、参数、退出码、MCP、npm 脚本。 |
| [docs/cases.zh-CN.md](docs/cases.zh-CN.md) | 案例证据、复跑命令与许可边界。 |
| [apk2hap-cli/adapters/README.md](apk2hap-cli/adapters/README.md) | 语言适配器契约与支持语言。 |
| [apk2hap-cli/rules/arkts-restrictions.md](apk2hap-cli/rules/arkts-restrictions.md) | ArkTS 限制与 codemod 规则。 |
| [apk2hap-cli/skills/apk2hap/SKILL.md](apk2hap-cli/skills/apk2hap/SKILL.md) | 给 agent 的固定操作流程。 |

## 状态与边界

- 需要 Node >= 22（已在 26.13.0 验证）；CLI 无运行时依赖。
- 23 个入口（21 个 `apk2hap-cli/cli/*.ts` + 2 个脚本）、20 个 npm 脚本、17 个 MCP 工具；测试在 `apk2hap-cli/` 里跑 `npm test`（条目数随套件变化，不在此写死），其中 2 项为环境跳过（缺设备/SDK）；`docs-metrics --check` 报 0 不一致。
- JVM legado 跑通全链；JS/TS 有机制案例（`apk2hap-cli/cases/js-ts`）与 3.3k 行规模化案例（`apk2hap-cli/cases/js-ts-yoga`）；Dart、C/C++、Swift 只有适配器契约，未跑通真实模块；C/C++ 仅建议纯算法库。
- 只处理能产出可运行 golden 的模块；UI 层走整页模板替换：9 个实测模式（覆盖 96.1% 页面）按先组件后模板的顺序落地。`ui-skeleton` 只对单个 Compose `.kt` 出结构骨架与 `manualPoints`，不承诺整页生成，也不承诺布局、手势与渲染等价。
- ArkTS 侧只做编译门禁；语义等价在 TypeScript 侧证明。真机阶段验证安装、启动与界面，不验证渲染等价。
- `build-hap` 默认产出未签名 HAP；真机安装的签名在外部完成，使用 Huawei AGC debug profile。
- 真机证据：CMM-AL10、HarmonyOS 7、API 26；已签名 HAP 已安装、启动，并通过 `apk2hap-cli/cli/device-test.ts` 验证 UI 与设置页。

## 许可证

[MIT](LICENSE) © 2026 Han-Haocheng。第三方案例源码不入库：GPL-3.0 派生的 legado TypeScript 转写产物与 MIT 的 yoga 源码均保留在外部，通过路径或环境变量引用。案例只提交 harness、golden/actual 数据与案例脚本。完整边界见 [THIRD_PARTY_LICENSES](THIRD_PARTY_LICENSES)；再分发任何派生内容前，请先核对上游许可证。
