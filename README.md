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
| ArkTS 语法适配 | 入口可达 135 → 全量可达 **178 原始（硬 177 + 1 条 WARN）** → codemod 后剩 **8 条硬错误（4 个人工点）** → 修完 **0**，保真度不退化 |
| 上游可自动覆盖率 | **13.1%**（**2,108 文件 / 404,343 行**中，87% 直接耦合 Android 框架；旧脚本按 3 个 java root 统计为 2076 / 400,718，同为 13.1%） |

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
   │ ①' doctor            构建前环境预检（SDK/hvigor/版本号/deviceTypes）
   ▼
依赖闭包
   │ ② extract-closure    从 entry 抽最小闭包（耦合文件记 boundary，不深入）
   │ ②' pack-context      生成确定性转写上下文包（签名索引/F32/分片，不带函数体）
   ▼
可执行基准
   │ ③ gen-golden         编译并跑原实现两次，逐字节一致才写 golden
   ▼
语义转写（AI）
   │ ④ verify-fidelity    Node 重放，逐项比对；缺失场景算 FAIL
   ▼
ArkTS 适配
   │ ⑤ adapt-arkts        codemod 修 4 类机械规则，其余进 residual 报告
   │ ⑤' diff-gate         适配只动类型层告警（0=纯类型；3=有 needs-review）
   │ ⑥ explain-errors     错误 → file:line + 源码片段 + 修法锚点
   │ ⑦ lint-arkts         工程内编译检查（0 错误，含 WARN 级 arkts-*）
   │ ⑧ reachability-probe 临时副本全量可达检查
   ▼
HAP
   │ ⑨ build-hap          构建（unsigned HAP，不签名）
   │ ⑩ port               一条命令按序编排门禁 + 日志落盘 + JSON 报告
```

**门禁（fail-closed）**：④ 保真度必须 100%（缺场景算 FAIL）；⑦/⑧ 必须 0 错误，**ERROR 与 WARN 级 arkts-* 规则都计入**；⑨ BUILD SUCCESSFUL。否则停下修，不允许"大概对"。

## 目录

```
cli/                确定性工具（人、CI、MCP 共用）
adapters/           语言适配器（耦合正则、golden 运行方式）
rules/              ArkTS 限制清单、踩坑、API 映射
skills/arkts-port/  固定流程 skill（给 agent 用，只保留判断与命令序列）
cases/              已验证案例的可复现记录
scripts/            案例外部证据 stage/check（GPL 派生代码不入库）
docs/               工具化 backlog 与独立复核报告
templates/          各类模板（golden harness 等）
```

## 快速开始

```bash
# 0. 分诊：看支持语言 / 算可自动覆盖率
node cli/analyze-coupling.ts --list-langs
node cli/analyze-coupling.ts --root /path/to/project --lang jvm

# 1. 构建前预检（环境错一次会烧很多 token）
node cli/doctor.ts --project /path/to/harmony --sdk $OHOS_BASE_SDK_HOME --hvigor $HVIGOR_HOME

# 2. 抽闭包 + 生成转写上下文包
node cli/extract-closure.ts --root /path/to/project --entry path/to/Entry.kt --out ../out/closure/src
node cli/pack-context.ts --closure out/closure --lang jvm --exclude Main.kt --out out/context.md

# 3. 产 golden（已有 Main.kt 时）
node cli/gen-golden.ts --lang jvm --src out/closure --main out/closure/Main.kt --out out/golden

# 4. 案例复现：外部证据就位 + 重放 + 保真门禁
node scripts/stage-case.mjs --refs /path/to/legado-with-MD3/.refs
node cases/legado/replay.ts > actual.json
node cli/verify-fidelity.ts --golden cases/legado/golden.json --actual actual.json

# 5. ArkTS 机械适配 + 只动类型层告警
node cli/adapt-arkts.ts --src out/ts --out out/ets --ets --report out/adapt-report.json
node cli/diff-gate.ts --before out/ts --after out/ets

# 6. 错误定位 + 编译门禁
node cli/explain-errors.ts --log out/logs/lint-arkts.log --root out/ets --max 20
# lint 是干净构建（约 6-7s）；门禁/CI 不要传 --no-clean
node cli/lint-arkts.ts --project /path/to/harmony
node cli/reachability-probe.ts --project /path/to/harmony

# 7. 构建 / 一条命令跑门禁
node cli/build-hap.ts --project /path/to/harmony
node cli/port.ts --project /path/to/harmony --case cases/legado --stages all --report out/report.json
```

需要 Node ≥ 22（用原生 TS type stripping，无构建步骤；当前验证 26.13.0）。

## 边界（必须读）

- **UI 层不自动**：Compose → ArkUI 是重写，工具只保证逻辑层
- **只有能"跑出 golden"的模块才可信**：不能执行的模块（渲染、手势）不进流水线
- **当前只有 JVM 系有验证案例**；其余语言的适配器是规划态，接口已留好但未跑通真实模块
- **不是所有源码都适合转**：判断标准是「能不能跑出 golden」。跑不起来的（UI、渲染、手势）不进流水线
- **门禁是 fail-closed 的**：WARN 级 arkts-* 计入 0 错误门禁；port 的 adapt 阶段默认 strict（残留 >0 即 FAIL，--allow-residuals 才放行）；doctor 有 FAIL 时 exit 1（参数错误才是 exit 2）；lint 每次强制干净构建（约 6-7s，--no-clean 仅调试用，不保证门禁）
- **适配只改类型层有自动证据**：diff-gate 对 codemod 产物要求 0 条 needs-review；人工运行时改动会被标出

## 实现状态（诚实清单）

| 工具 | 状态 | 说明 |
|---|---|---|
| `analyze-coupling` | ✅ 可用 | legado：2,108 文件 / 404,343 行 / 13.1%；JSON 输出确定性 |
| `doctor` | ✅ 可用 | 13 项预检（SDK 五子目录、hvigor、版本号字符串、runtimeOS、deviceTypes、NODE_HOME、case 文件）；空值/缺 module.json5 fail-closed |
| `extract-closure` | ✅ 可用 | legado：21 include / 2,880 行 + 1 boundary（ReaderChapterBlockMeasurer.kt）；internal unresolved 0；--out 必须在 --root 外，受管清单自动清理旧产物 |
| `pack-context` | ✅ 可用 | legado 闭包 22 文件 / 2,898 行 → 21,244 B ≈ 5,591 tokens（源码 138,222 B）；确定性、可分片 |
| `gen-golden` | ✅ 可用（jvm） | 编译 + 跑两次稳定性门禁；legado golden 与案例 sha256 一致 |
| `verify-fidelity` | ✅ 可用 | 62/62 页、16/16 场景；缺失场景 MISSING 算 FAIL |
| `adapt-arkts` | ✅ 可用 | 4 类机械变换：43 Options / 41 Patch / 9 as const / 9 对改名；legado 全量可达只剩 8 条硬错误（4 个人工点）；规则 3 只改类型位置，跨文件只认 import type，其余报 residual |
| `diff-gate` | ✅ 可用 | codemod 产物 169 个 type-only hunk / 0 needs-review；人工适配抓到 2 处运行时改动（exit 3） |
| `explain-errors` | ✅ 可用 | 178 条基线：177 条定位到源码 ±2 行，file="?" 单列；支持 hvigor 日志 |
| `lint-arkts` | ✅ 可用 | 工程内构建；0 错误；WARN 级 arkts-* 计入；只覆盖 entry 可达；每次默认干净构建（清 .hvigor/cache 与模块 build，约 6-7s，防 UP-TO-DATE 假 PASS；--no-clean 仅调试用） |
| `reachability-probe` | ✅ 可用 | 临时副本全量可达；参考工程 45 模块 / 0 错误；注入 globalThis 抓到 WARN 假 PASS |
| `build-hap` | ✅ 可用 | Linux 无 DevEco；OpenHarmony SDK 26 + hvigor；产出 unsigned HAP（未配置签名）；摘要 + 日志 |
| `port` | ✅ 可用 | 6 阶段编排：每阶段一行摘要、日志落盘、JSON 报告；失败即停/--continue；adapt 默认 strict |
| `stage-case` | ✅ 可用 | 从外部 .refs 一键就位 22 文件 / 4,925 行；sha256 校验；GPL 派生代码不入库 |
| `docs-metrics` | ✅ 可用 | 从真值文件重算 canonical metrics；--check 检查 README/HANDOFF 数字漂移 |
| MCP server | ⬜ 未实现 | 计划薄包装 CLI（最后一步） |

**下一步优先级**：第二个语言适配器（建议 js-ts，成本最低）→ 端到端回归（`node --test` 已覆盖 156 项）→ MCP。
