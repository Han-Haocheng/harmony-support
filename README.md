# arkts-port

把**各类源码**（Kotlin/Java、JS/TS、Dart、C/C++、Swift）迁移到 HarmonyOS（ArkTS/ArkUI）的**可验证**流水线。
目标不是"一键转 HAP"，而是**让每一步转换都有可量化的证据**。

工具与语言无关，语言差异由 `adapters/` 下的适配器提供（见 [adapters/README.md](adapters/README.md)）。

## 为什么需要它

现存的鸿蒙迁移资源只有两类：

- **AI 规则包**（如 `htk007/harmonyos-ai-migration-rules`）：只有 Markdown 提示词，没有工具、没有验证
- **评测基准**（如 `efflora-harmonyos-migration-bench`）：只测 agent，不提供转换能力

GitHub 上 `apk2hap`、`kotlin to arkts`、`arkts transpiler` 的搜索结果都是 **0 个仓库**。
这个项目补的是缺的那一块：**可执行的工具 + 强制验证门禁**。

## 核心结论（来自 cases/legado 实测）

| 项 | 结果 |
|---|---|
| 纯逻辑语义转写保真度 | **100%**（62/62 页，16 场景逐字全等） |
| ArkTS 语法适配 | 135 处错误 → 0，且保真度不退化 |
| 上游可自动覆盖率 | **13%**（2076 文件 / 400,718 行中，87% 直接耦合 Android 框架） |

结论：**逻辑可以转，UI/平台必须写**。工具的价值是把"能转的"转干净、转可验证，把"不能转的"标清楚。

## 支持的语言

| 语言 | 出 golden | 语义转写 | 状态 |
|---|---|---|---|
| **Kotlin / Java（JVM）** | ✅ kotlinc | Kotlin → TS | ✅ **已验证** |
| **JS / TS（RN、小程序、Hybrid）** | ✅ node | 可跳过（ArkTS 是 TS 超集） | ⬜ 待接入 |
| **Dart（Flutter）** | ✅ dart | Dart → TS | ⬜ 待接入 |
| **C / C++（NDK）** | ✅ clang | C → TS | ⚠️ 受限（只建议纯算法库） |
| **Swift（iOS）** | ✅ swiftc | Swift → TS | ⬜ 待接入 |
| C#（Unity） | ❌ | — | 不适用（走 Unity 官方鸿蒙支持） |
| 闭源/混淆 APK | ❌ | — | 不适用（法律风险） |

## 流水线

```
上游源码（任意受支持语言）
   │ ① analyze-coupling   算可自动覆盖率（--lang 选语言），决定值不值得做
   ▼
依赖闭包
   │ ② extract-closure    抽出无平台依赖的最小闭包
   ▼
可执行基准
   │ ③ gen-golden         跑原实现，产出 golden 数据
   ▼
语义转写（AI）
   │ ④ verify-fidelity    Node 重放，逐项比对
   ▼
ArkTS 适配
   │ ⑤ adapt-arkts        codemod 修 7 类规则
   │ ⑥ lint-arkts         隔离副本编译检查
   ▼
HAP
   │ ⑦ build-hap          构建 + 签名
```

**门禁**：③→④ 保真度必须 100% 才继续；⑤→⑥ 必须 0 错误；否则停下修，不允许"大概对"。

## 目录

```
cli/                确定性工具（人、CI、MCP 共用）
adapters/           语言适配器（耦合正则、golden 运行方式）
rules/              ArkTS 限制清单、踩坑、API 映射
skills/arkts-port/  流程化说明（给 agent 用）
cases/              已验证案例的可复现记录
templates/          各类模板（golden harness 等）
```

## 快速开始

```bash
# 0. 看支持哪些语言
node cli/analyze-coupling.ts --list-langs

# 1. 先算值不值得转（不给 --lang 时按扩展名自动识别）
node cli/analyze-coupling.ts --root /path/to/project --lang jvm

# 2. 有 golden 之后做保真度比对
node cli/verify-fidelity.ts --golden cases/legado/golden.json --actual actual.json

# 3. 检查 ArkTS 合规（先跑普通检查，再跑全量可达检查）
node cli/lint-arkts.ts --project /path/to/harmony
node cli/reachability-probe.ts --project /path/to/harmony

# 4. 构建 HAP
node cli/build-hap.ts --project /path/to/harmony
```

需要 Node ≥ 22（用原生 TS type stripping，无构建步骤）。

## 边界（必须读）

- **UI 层不自动**：Compose → ArkUI 是重写，工具只保证逻辑层
- **只有能"跑出 golden"的模块才可信**：不能执行的模块（渲染、手势）不进流水线
- **当前只有 JVM 系有验证案例**；其余语言的适配器是规划态，接口已留好但未跑通真实模块
- **不是所有源码都适合转**：判断标准是「能不能跑出 golden」。跑不起来的（UI、渲染、手势）不进流水线

## 实现状态（诚实清单）

| 工具 | 状态 | 说明 |
|---|---|---|
| `analyze-coupling` | ✅ 可用 | 在 legado 上实测：2108 文件 / 404,343 行，可自动覆盖率 13.1% |
| `verify-fidelity` | ✅ 可用 | 在 legado 案例上实测：62/62 页，100% |
| `build-hap` | ✅ 可用 | Linux 无 DevEco，OpenHarmony SDK 26 + hvigor |
| `lint-arkts` | ✅ 可用 | 跑构建并把 ArkTS 错误按规则分类；**只覆盖从 entry 可达的模块** |
| `reachability-probe` | ✅ 可用 | 在临时副本注入探针，把 src 下全部 .ets 拉进可达图再编译 |
| `extract-closure` | ⬜ 未实现 | 目前靠手工抽（`templates/kotlin-harness/README.md` 有步骤） |
| `gen-golden` | ⬜ 模板 | 每个模块的 harness 都要写，只有模板，没法通用 |
| `adapt-arkts`（codemod） | ⬜ 未实现 | 7 类规则的修法已写进 `rules/`，目前是手工/agent 执行 |
| MCP server | ⬜ 未实现 | 计划薄包装 CLI |

**下一步优先级**：`adapt-arkts` codemod（收益最大，135 处错误可自动修）> `extract-closure`（自动化分诊后的第一步）> MCP。
