# 自动化提升空间评估（task-50；task-54 按 task-51 实测修正）

[文档索引](README.md)

> 只分析，不写实现。审计日期：2026-11-10。范围：`apk2hap-cli/cases/legado`、`apk2hap-cli/cases/js-ts`、`apk2hap-cli/cases/js-ts-yoga` 与本地候选源码；不修改 README/公开 docs/GitHub。
> 方法：复跑 `analyze-coupling`、`reachability-probe` 报告、既有 `apk2hap-cli/cases/*` 证据；对本机 3 个案例的 315 条 ArkTS 违规做规则归一；对 legado 1,524 个 coupled 文件做 API token 频次与行级统计（内联 Node 分析，未落脚本）。
> **修订（2026-11-10，task-54）**：按 task-51 的 `apk2hap-cli/cli/arkts-fix.ts` 实测修正 Top 1——yoga **136→12**（-91.2%，22 处变换）、legado **0 命中**；原「legado 人工点 4→0-2」不成立。
> **修订（2026-11-10，task-59）**：补 task-52 边界拆分实测——2 文件 **+1,670 行**（22→27 文件，2,898→4,568 行，**+57.6%**）；**低 API ≠ 可拆**，改为分诊漏斗 **834→71→35→5**；原 4 个示例均不适合（§2.4）。
> **修订（2026-11-10，task-62）**：口径差已查清——67 = “ViewModel ” 注释误判 4 文件，32 = /ui/ 路径误排 3 文件；正确值 **71/35**；triage-boundary 已实现（§2.4）。

## 0. 结论

1. **口径澄清**：`autoConvertiblePct` 是**平台解耦行占比（分诊上限）**，不是自动转换率，也不是可达/可移植率。legado 的 13.1% 对应 52,839 行「未被 `platformPatterns` 命中」的源码；实际 port 只做了 22 模块 / 2,898 行 / 4 个人工点（约为该上限的 5.5%）。
2. **ArkTS 自动修复（Top 1，按 task-51 实测修正）**：通用工具 `apk2hap-cli/cli/arkts-fix.ts` 只覆盖两类高置信模式（as-const-object→enum、object-type-alias→interface）；实测 **yoga 136→12（-91.2%，22 处变换）**、**legado 0 命中**（adapt-arkts 已覆盖 as-const/enum/type alias 两类模式）。因此**对 legado 的增量是 0，不会把 4 个人工点降到 0-2**。Top 1 的价值在「adapt-arkts 未覆盖的 TS 输入（yoga 类）」；剩 **12 条需案例专用层**：内联对象类型→具名 interface 5、带方法字面量→类 6、unknown 1。
3. **边界拆分（Top 2，task-52 试点完成）**：2 个低 API 文件实测 **+1,670 行**可入口 TS（22→27 文件，2,898→4,568 行，**+57.6%**），Kotlin 真值 golden 逐字段一致。但**「低 API」不是拆分判据**：候选漏斗 **834→71→35→5**（67 = “ViewModel ” 注释误判 4 文件，32 = /ui/ 路径误排 3 文件；已由 triage-boundary 查清）；原 4 个示例（AnalyzeRule/AiToolRepository/ReadBook/MangaReaderViewModel）**均不可拆**。可拆判据是「只被协程打成 coupled + 依赖面窄 + 非 UI」；分诊器已实现，下一步只对 **top 8** 人工转写，预计再 **+2.5k-4k 行**。Compose（13,053 次命中，741 个 UI 文件）仍不适合 shim。
4. **不建议**把「测试→harness」做成通用能力（路径 b）：只有 aur-sync 有 43/43 的纯逻辑断言（可派生），dsh-TUI 只有 CLI 级测试（30 个 `test()`），yoga/legato 没有上游测试；通用收益低。
5. **Top 2**：① **ArkTS 自动修复（已实现，opt-in 接 port）**——yoga 类 136→12、legado 0；剩余 12 条需案例专用层；② **边界拆分（试点完成，+1,670 行/+57.6%）**——**分诊器已实现（task-58，triage-boundary）**；下一步只对 **top 8** 人工转写，真值 harness 模板 **task-60 进行中**；**不做自动转写器**。二者都不需要「改 pattern 让百分比好看」。

## 1. 口径澄清：13.1% 是什么，不是什么

`apk2hap-cli/cli/analyze-coupling.ts` 的实际逻辑（源码 `apk2hap-cli/cli/analyze-coupling.ts` 约 200-250 行）：

```text
coupled(file) = 文件文本命中该语言的 platformPatterns（jvm 仅一条正则：^s*imports+(android.|androidx.|com.google.android.|dagger.|kotlinx.coroutines)）
autoConvertibleLoc = totalLoc - coupledLoc - dtsLoc - dataOnlyLoc
autoConvertiblePct = round(autoConvertibleLoc*1000/totalLoc)/10
```

因此它是**文件级的「未 import 平台包」行数占比**，不是：
- 不是**逐行**平台解耦率（一个文件只要有一行平台 import，整文件都算 coupled）；
- 不是**语义可转写率**（未 import 平台 ≠ 无平台行为：UI 框架、Node 内置、隐式生命周期、反射都可能绕过 pattern）；
- 不是**自动转换率/可达率**（真正迁移还要 closure、语义转写、ArkTS 门禁）。

| 口径 | 实测值 | 实际发生了什么 |
|---|---|---|
| legado 全仓 triage | 2,108 文件 / 404,343 行；coupled 1,524 / 351,504；**auto 52,839 = 13.1% [low]** | 实际 port：**22 模块 / 2,898 行**（closure），**4 个人工点**；约为 auto 上限的 **5.5%**、全仓的 **0.72%** |
| legado `modules/web` triage | 34 文件 / 3,057 行；auto 212 行 = **6.9%** | 这是 legado 的 Web 子目录，**不是** yoga 所在仓库；不能用它预测 yoga |
| dsh-TUI 全仓 triage | 6,271 文件 / 748,091 行；coupled 92 / 55,430；**auto 611,365 = 81.7% [high]** | 实际 yoga 只选了 `apk2hap-cli/src/native-ts/yoga-layout` 的 **2 文件 / 3,303 行**（在 dsh-TUI 里是极小子集）；81.7% 说明该指标**不能**当作「可迁移量」 |
| yoga 实际案例 | 2 文件 / 3,303 行；136 ERROR → 0/0 | 案例脚本 `apk2hap-cli/cases/js-ts-yoga/arkts-fix.mjs`（13 类变换）修到 0/0；**通用工具 `apk2hap-cli/cli/arkts-fix.ts` 只能到 12**（见 §2.1） |

**四个必须写进口径的限制**：

1. **文件级**：单个平台 import 会把整文件（可能 4k 行）打成 coupled；反之，未 import 的文件也可能有平台行为。
2. **规则是枚举式**：jvm 只匹配 5 个包前缀；漏掉 `android.os.*`？——`android.` 已覆盖；但 `java.io.File`、反射、Kotlin 协程隐式调度不在 import 判定内（协程包已覆盖，`File` 不覆盖）。
3. **不可预测语义难度**：13.1% 里的 52,839 行仍可能是 Compose/状态机/IO 代码；dsh-TUI 81.7% 就是反例。
4. **跨仓库不可比**：legado 13.1%、legado web 6.9%、dsh-TUI 81.7% 三个数各有分母，不能互相解释或相加。

> **建议 KPI**（对外/对内都改用）：closure 实际行数、fidelity 100%（items/scenarios）、ArkTS probe 0 ERROR/0 WARN、diff-gate needs-review 0、**人工点数量**。triage 百分比只作为「值不值得进流水线」的粗筛，并带日期/分母。

## 2. 三条提升路径

### 2.1 (a) ArkTS 错误自动修复

**语料（3 个案例，共 315 条，314 ERROR + 1 WARN）**：

| 规则 | legado（178） | yoga（136） | js-ts（1） | 合计 | 占比 |
|---|---|---|---|---|---|
| `arkts-no-untyped-obj-literals` | 98 | 28 | 0 | **126** | 40.0% |
| `arkts-no-obj-literals-as-types` | 50 | 11 | 1 | **62** | 19.7% |
| `arkts-unique-names` | 18 | 32 | 0 | **50** | 15.9% |
| `arkts-no-type-query` | 0 | 32 | 0 | **32** | 10.2% |
| `arkts-no-as-const` | 9 | 16 | 0 | **25** | 7.9% |
| `arkts-no-aliases-by-index` | 1 | 16 | 0 | **17** | 5.4% |
| `arkts-no-any-unknown` | 1 | 1 | 0 | **2** | 0.6% |
| `arkts-no-globalthis`（WARN） | 1 | 0 | 0 | **1** | 0.3% |

> 数据源：legado `.refs/arkts-adapt-errors-with-full-reachability.json`（178 条，逐条 `code`）；yoga `out/js-ts-yoga/reach-baseline.json`；js-ts `apk2hap-cli/cases/js-ts/README.md` G3。

**yoga 的 13 类修复（`apk2hap-cli/cases/js-ts-yoga/arkts-fix.mjs`，29 个变换实例）**：

| 变换 | 实例数 | 可泛化性 | 说明 |
|---|---|---|---|
| `enums→enum` | 16 | **高** | 16 组 `const X = {...} as const` + typeof/索引类型 → `export enum`；数值不变，机械可判定 |
| `type X = {...}` → `interface`（Value/Layout/Style/Config/Size） | 5 | **高** | 对象类型别名 → 具名 interface；字段类型直接沿用 |
| 返回类型替换（MeasureFunction→Size、getComputedLayout→ComputedLayout、getYogaCounters→YogaCounters） | 3 | **中** | 需要知道目标类型名；锚点确定性，但类型来源是语义 |
| `Yoga nested→named interfaces` | 1 | **低（案例特定）** | 嵌套对象结构命名 |
| `createConfig → class ConfigImpl` | 1 | **低（语义）** | 把函数改成 class 静态方法，涉及调用点 |
| `YOGA_INSTANCE → class YogaImpl` | 1 | **低（语义）** | const 对象 → class 单例，涉及调用点 |
| `setDirtiedFunc unknown→concrete` | 1 | **中** | 有具体函数类型才可替换 |
| `insert fix interfaces` | 1 | **高** | 插入生成的 interface 声明 |

**legado 的现状**：adapt-arkts 机械完成 43 Options + 41 Patch + 9 as-const + 9 改名（22 文件），残 **9 条**（obj-literals-as-types 6、aliases-by-index 1、any-unknown 1、globalThis WARN 1）→ 4 个人工点修到 0。

**task-51 实测：通用工具 `apk2hap-cli/cli/arkts-fix.ts`（opt-in，不进 adapt-arkts）**：

| 输入 | 规则命中 | 结果 | 说明 |
|---|---|---|---|
| yoga（`out/js-ts-yoga/adapt`） | `as-const-object-to-enum` **16** + `object-type-alias-to-interface` **6** = **22 处变换**（2 文件） | **136 → 12 ERROR（-91.2%）** | 修后 probe：47 模块 / 12 ERROR / 0 WARN；规则 `untyped-obj-literals` 6、`obj-literals-as-types` 5、`any-unknown` 1；报告 `out/accept/arkts-fix-yoga.json`、probe `out/arkts-fix/yoga-probe.json` |
| legado（`out/accept/adapt-ets`） | **0**（rules 为空，22 文件全部 `changed:false`） | **0 命中** | adapt-arkts 已覆盖 as-const/enum/type alias 两类模式；报告 `out/accept/arkts-fix-legado.json` |

**剩余 12 条（yoga）的归属**：内联对象类型→具名 interface **5**、带方法字面量→类 **6**、unknown **1**。这三类都需要案例语义（字段名/方法体/具体类型），**不属于通用工具**，应保留在案例专用层（如 `apk2hap-cli/cases/js-ts-yoga/arkts-fix.mjs` 或人工）。

**收益/工作量修正（替代原 4→0-2 预期）**：

- **收益范围**：通用工具只对「adapt-arkts 未覆盖、且含 as-const-object / object-type-alias 模式的 TS 输入」有效——yoga 类 **136→12（-91.2%）**；legado **增量 0**（0 命中）。**不要**把它当作 legado 4 个人工点的解药。
- **是否接 port（opt-in）判断**：**建议 opt-in、默认关**。理由：legado 0 命中证明对已由 adapt-arkts 处理的输入是 no-op；只有 adapt 后仍残留 `as-const-unpaired`/`inline-object-type` 类问题时才启用。接入前 `--dry-run` + 规则计数（命中 0 直接跳过），修后必须重跑 probe 对比；剩余 12 条仍走案例层。
- **工作量**：工具已在 task-51 实现（`apk2hap-cli/cli/arkts-fix.ts`）；opt-in 接入 port + 3 案例回归约 **0.5-1 人天**（不是原估 3-6 人天）；剩余 12 条的案例专用层另计。
- **风险**：与 adapt-arkts 覆盖面重叠（legado 0 命中）；对 0 命中的输入产生「已修复」错觉；残 12 条是语义问题，不能靠加正则硬修；不会提升 closure/fidelity，只减少 ArkTS 人工点。
- **需要真实案例**：是——yoga 给出 136→12 与残 12 分布；task-52 试点数据待补，但与本路径无直接覆盖关系。

### 2.2 (b) 上游测试 → harness 自动生成

**测试盘点（实测）**：

| 上游/模块 | 测试资产 | 与迁移模块的关系 | 可派生 harness? |
|---|---|---|---|
| **aur-sync** | `apk2hap-cli/tests/unit.mjs`：**43/43 PASS**（`node tests/unit.mjs`），112 个 assert、491 行（自定义 test/testAsync runner）；另有 e2e 116 项（设备/网络 mock） | 纯函数测试：PKGBUILD 字节往返、版本比较、config、pin、pypi 选择 | **高**：断言就是 input→output，可插桩导出 JSON |
| dsh-TUI | 6 个测试文件（4 个 CLI 级 `apk2hap-cli/cli/test/*.test.mjs`，30 个 `test()`；另 installer/manifest）；**548 个 `apk2hap-cli/scripts/verify-*`** 是集成脚本不是单测 | parse-keypress / yoga **没有单测** | 低：CLI spawn/边界测试，不是纯函数；verify 脚本输出不可直接当 golden |
| project-flow | 62 个测试文件 / **867 个 `test()`** / 26,690 行 | 不是当前迁移目标（TS 工作流/CLI） | 中高，但模块不在候选清单 |
| legado | **0** 个 JVM 单测（`apk2hap-cli/src/test` 0 文件） | 分页算法靠 replay/62 页 golden | 无 |
| yoga | **0** 上游测试 | 案例 golden 自建 | 无 |

**判断**：

- 只有 **aur-sync** 具备「测试即 golden 来源」的现实条件：43 条断言覆盖 PKGBUILD 编辑、版本序、config、pin、pypi；若写一个 `node:test/custom test → JSON` 的插桩器，预计可派生 **25-35 个 golden case**，覆盖其 closure（580 行 / 2 文件）的 **50-70%**；其余 e2e 116 项含假 AUR/网络 mock，不适合当 golden。
- **不能泛化成工具**：dsh-TUI/legado/yoga 没有可用的模块级单测；dsh-TUI 的 548 个 verify 脚本跑的是 CLI/集成路径，不是纯函数输入输出。通用提取器投入（2-3 天）只能服务 aur-sync 一个项目，且 43 条测试的断言粒度是中间值，覆盖不等于 case 覆盖。
- **风险**：测试中的 mock/内部断言会产出「伪 golden」；测试未覆盖的边界仍要靠人；与现有「案例自带 harness」机制重复（case-runner 的 runner 模式已够用）。
- **结论**：**不作为 Top 2**；若启动 aur-sync 案例，可顺手把 43 条测试改造成 harness（0.5-1 天），但不做通用「测试→harness」工具。

### 2.3 (c) Android API shim / 边界拆分

**coupled 文件画像（legado，1,524 文件 / 351,504 行；复刻 `analyze-coupling` 的 jvm pattern 后统计）**：

| 分组 | 文件 | 行数 | API 命中 | 备注 |
|---|---|---|---|---|
| UI（`ui/`） | 741 | 210,934（60%） | **14,185** | Compose 为主；不适合短期 shim |
| 非 UI（data/model/help/utils/service/domain/lib/feature/…） | 783 | 140,570（40%） | ~3,200 | 纯逻辑/边界拆分的主战场 |
| 低 API 文件（token 命中 ≤5 且 ≥100 行） | 328 | 85,193 | ≤5/文件 | **不是拆分判据**（task-52 实测，§2.4）；token 少只说明 API 出现少，不说明依赖面窄 |
| 零 API 命中文件（仅 import 命中） | 268 | — | 0 | 仍需按 import 分类；task-52 真正可拆的是「0 平台 import + internal ≤8 + 非 UI」 |

**API 频次 Top（coupled 文件内出现次数）**：

| API/关键字 | 次数 | 可 shim 性 |
|---|---|---|
| Compose（`androidx.compose` / `@Composable`） | **13,053** | ❌ 短期不可 shim（UI 框架） |
| File | 1,083 | ⚠️ 可包一层 OHOS file API，但语义（路径/权限）重 |
| Flow/StateFlow | 1,026 | ✅ 可映射到 async/Promise/回调（需生命周期语义） |
| Context | 773 | ⚠️ Android 上下文 → OHOS AbilityContext；生命周期/权限风险 |
| Bitmap | 506 | ❌/⚠️ 图像 API 迁移成本高 |
| preferences | 434 | ✅ 可映射到 Preferences/DataStore |
| Intent | 424 | ⚠️ 需 Want/路由映射 |
| Uri | 421 | ⚠️ 需 URI/文件描述符映射 |
| View | 373 | ❌ Compose/View 体系，不建议 |
| Coroutine | 272 | ⚠️ 协程→Promise 需调度/取消语义 |
| Activity / Fragment | 149 / 55 | ❌ 生命周期/导航，需重写 |
| OkHttp / Log / Toast | 139 / 138 / 68 | ✅/⚠️ 可轻量 shim（Log/Toast 简单；OkHttp 用 OHOS http） |
| Room / SharedPreferences / Handler / MediaStore / ContentResolver | 22 / 37 / 33 / 14 / 5 | ⚠️ Room 少量，可逐个映射；MediaStore/ContentResolver 成本高 |

**行级潜力（启发式，上界）**：在 1,524 个 coupled 文件中，剔除 import/注释/空行后、且不含上述 API token 的行共 **265,625 行 = coupled 的 75.6%**。这是**上界**：函数体/调用点跨行，API 行被剔除后剩余行不一定独立可编译。**现实估计按 task-52 修正**：不再用 328 个低 API 文件推算；分诊后 **35** 个窄依赖候选（**6,436 行**）里按 top 8 投入，预计再 **+2.5k-4k 行**（§2.4）。
**原样本（已证伪）**：`AnalyzeRule.kt`、`AiToolRepository.kt`、`ReadBook.kt`、`MangaReaderViewModel.kt` 4 个示例经 task-52 实测**均不可拆**，原因见 §2.4。

**shim 经济学**：

- **Compose/View/Activity 不做**：13k+ 次命中、741 个 UI 文件，shim 等于重写 UI 框架，与「纯算法迁移」目标不符。
- **File/Context/preferences/Log/Flow** 可按需做**窄接口 shim**（每个 0.5-2 天），只覆盖被选模块实际调用的方法；不要做全量 API 适配层。
- **Room/MediaStore/ContentResolver** 命中少但语义重；建议模块级替换/隔离，不做通用 shim。
- **边界拆分优先于 shim**：先用分诊器（平台 import 分类 + internal 依赖数 + UI 标记）从 834 个 coupled 文件收敛到 **top 8** 候选，再跑 closure/golden；只有被选模块真正 import 的 API 才做 shim。

**收益/工作量/风险（task-52 实测修正）**：

- 实测：2 个文件完成「纯逻辑 + 平台 adapter」拆分，新增可入口 **1,670 行**（A 1,028 + B 642），legado closure 22→27 文件 / 2,898→4,568 行（**+57.6%**）；A golden 4,339 B/18 字段逐字段一致；B 13/13 快照 + 13/13 事件 + 36 调用（1 处合法顺序差）。
- 工具化：**分诊器已实现（task-58）**；**真值 harness 模板 task-60 进行中**；top 8 人工转写约 **4 人天**（0.5 天/文件），预计再 +2.5k-4k 行；**不做自动转写器**（35 个约 17-18 人天，通用性低）。
- 风险：2 文件样本小；真值用内存 Fake/单线程调度，未验证真实线程竞争与 Room/Preferences 持久化；B 有 1 处合法调用顺序差；低 API ≠ 可拆；拆分产物只做 golden 等价，未做 UI/阅读器集成。

### 2.4 task-52 边界拆分试点（已完成，2026-11-10）

**方法**：从 legado coupled 文件里按「平台 import 分类 + internal 依赖数 + UI 标记」分诊；对选中文件只删 Android 专属实现、保留纯逻辑；用本机 kotlinc 编译 Kotlin 纯逻辑得到真值 golden，再与 TS 转写逐字段比对；最后跑 extract-closure/pack-context/adapt-arkts 看 pipeline 前后可入口行数。

**漏斗（jvm，coupled 且 ≥100 行；`--root app/src/main`，min-lines 100）**：

| 阶段 | 文件 | 行数 | 说明 |
|---|---|---|---|
| coupled 且 ≥100 行 | **834** | 306,489 | platformPatterns 判定 |
| 0 个平台 import（只被 kotlinx.coroutines 打成 coupled） | **71** | 22,526 | 正确值；旧 67 是 scan-candidates.mjs 把 **4 个只在注释/KDoc 提及 “ViewModel ”** 的文件误判为 UI（ProgressManager/CastAssignmentStore/ReadBook/ReaderSession） |
| 依赖面窄（internal ≤8）且非 UI | **35** | **6,436** | 正确值；旧 32 是 aggregate.mjs 把 **/ui/ 路径**当 UI，多排除 3 个纯逻辑文件（WholeBookPageCoordinator 416/int 0、ReadBookmarkDelegate 187/int 6、ReadRecordAliasDelegate 104/int 8） |
| 其中 0 个 internal import | **5** | 1,069 | 最干净 |

**分类计数（triage-boundary，`--root app/src/main`，min-lines 100）**：splittable-candidate **35**、boundary-only **272**、ui **491**、not-worth **36**（合计 834）。整仓 `--root /mnt/d/Project/legado-with-MD3`：**850→73→37→7**（candidate 37 / boundary-only 285 / ui 492 / not-worth 36）——仓库根含 modules/rhino、baselineProfile 与测试源集，数字变大；生产分诊应指向 `app/src/main`。

**triage-boundary 工具入口（task-58 已实现）**：

```bash
node cli/triage-boundary.ts --root /mnt/d/Project/legado-with-MD3/app/src/main --json --top 8
node cli/triage-boundary.ts --root /mnt/d/Project/legado-with-MD3 --json          # 整仓：850→73→37→7
```

- 分类：splittable-candidate / boundary-only / ui / not-worth；`--min-lines`（默认 100）、`--top`（默认 8）、`--md`/`--out` 可选。
- `--root` **必须是生产源集**（如 `app/src/main`）；指向仓库根会把其他模块/测试源集算进漏斗（见上）。
- 输出路径相对 root、无时间戳/绝对路径，同输入两次逐字节相同；`legacyPathUi`/`legacyScanUi` 字段保留旧口径对照（32=35-3、67=71-4）。

**本批 top 8（triage-boundary 实测）**：DefaultMangaReaderSession 447、WholeBookPageCoordinator 416、BookCastStore 371、RegexCastRuleStore 317、Coroutine 254、BgmSceneStore 243、BookImageFileStore 223、BookSourceRepository 216（top 8 合计 **2,487 行**；A/B 即 top 1/2）。

**两个试点（实测）**：

| 试点 | 上游文件（LOC） | TS 纯逻辑（闭包） | adapter + harness | 保真结果 |
|---|---|---|---|---|
| A | WholeBookPageCoordinator.kt（416） | 1,028 行 / 3 文件 | 382 行 | golden 4,339 B / 18 顶层字段逐字段一致；2 场景；两次逐字节相同 |
| B | DefaultMangaReaderSession.kt（447） | 642 行 / 2 文件 | 277 行 | 13/13 快照、13/13 事件、36 条 gateway 调用同集合；1 处合法顺序差；两次一致 |

**pipeline 前后**：

| 项 | 拆分前 | 拆分后 |
|---|---|---|
| closure 文件 / 行 | 22 / 2,898 | **27 / 4,568（+57.6%）** |
| 新增可入口 | — | **+1,670 行**（A 1,028 + B 642） |
| A 子链 | 原文件是 boundary，0 行进 include | js-ts closure 3 文件/1,028 行；pack 5 文件/1,410 行/8,956 B/212 签名；adapt 0 改动、1 residual |
| B 子链 | 原文件 coupled，不能进 jvm closure | js-ts closure 2 文件/642 行；pack 4 文件/919 行/6,147 B/141 签名；adapt 0 改动、4 residual |

**结论**：**低 API ≠ 可拆**。可拆判据是「平台耦合只有协程 + 依赖面窄 + 非 UI」；token 命中只说明 API 出现少，不说明依赖面窄。

**4 个原示例为什么不能拆（REPORT §6）**：

| 文件 | 行数 | 依赖面 | 判定 |
|---|---|---|---|
| AnalyzeRule.kt | 982 | Android 2；internal 29；Rhino/jsoup 等 12 外部库；adapter 面 30+ | 不可拆：核心价值在宿主 JS/HTML 执行，纯逻辑只剩调度壳 |
| AiToolRepository.kt | 1,247 | 0 Android；internal 24（DAO/实体/网关）；16 suspend 网络/DB | 不可拆：数据依赖，无可独立运行的纯算法 |
| ReadBook.kt | 2,196 | 0 Android；17 coroutines；internal 75 | 不可拆：生命周期编排/胶水，不是纯逻辑 |
| MangaReaderViewModel.kt | 1,515 | 4 Android + 2 Compose；ViewModel/StateFlow/DAO | 不可拆：UI 状态机与生命周期绑定 |

> 限制：2 文件样本小；真值用内存 Fake/单线程调度，未验证真实线程竞争与持久化语义；B 的 1 处顺序差是合法交错；只做 golden 等价，未做 UI/阅读器集成。
## 3. 收益 / 工作量 / 风险总表

| 路径 | 预期收益 | 工作量 | 风险 | 需要真实案例 | 结论 |
|---|---|---|---|---|---|
| **a) ArkTS 自动修复（opt-in）** | **yoga 类 TS 输入 136→12（-91.2%，22 变换）；legado 0 命中、增量 0**；剩余 12 需案例层 | **0.5-1 人天**（工具已实现，接 port+回归） | 与 adapt-arkts 重叠；0 命中易误判；残 12 语义 | 是（yoga；legado 已证明 no-op） | **Top 1（有条件）** |
| b) 测试→harness 通用化 | aur-sync 可派生 25-35 golden；覆盖率有限 | 2-3 人天（且仅 1 项目） | mock/内部断言伪 golden；无通用性 | 是（aur-sync） | 不做通用工具 |
| **c) 边界拆分（分诊 + 窄 adapter）** | 实测 2 文件 +1,670 行（2,898→4,568，+57.6%）；**35 候选/top 8** 预计再 +2.5k-4k 行 | **分诊器已实现**（task-58）；top 8 人工转写约 **4 人天**（0.5 天/文件）；harness 模板 task-60 另计 | 低 API≠可拆；线程/dispatcher 语义；样本小；自动转写 ROI 低 | 是（试点已完成） | **Top 2（试点完成；分诊器 task-58；harness 模板 task-60）** |
| c') 全量 API shim | 覆盖 UI/框架 | 数月 | Compose 不可行；语义漂移 | 是 | 不做 |

**Top 2 推荐**：
1. **ArkTS 自动修复（opt-in）**（确定但范围有限：yoga 类 136→12；legado 0；剩余 12 需案例层）。
2. **边界拆分（试点完成，+1,670 行/+57.6%）**——分诊器已实现（task-58）；按 **834→71→35→5** 收敛，下一步只对 **top 8** 人工转写（预计再 +2.5k-4k 行），harness 模板 task-60 进行中，不做自动转写器。

## 4. 给 Lead 的「下一步做什么」

1. **批准 (a) 为 opt-in（默认关）**：`apk2hap-cli/cli/arkts-fix.ts` 已在 task-51 实现，建议接 port 时只作为 adapt 后的可选修复层；验收：yoga 136→12、legado 0 不回归、0 命中自动跳过、probe 前后对比；剩余 12 条交给案例专用层。预计 **0.5-1 人天**（不是 3-6）。
2. **批准 (c) 下一步**：task-52 已用 2 文件验证 **+1,670 行/+57.6%** 与 Kotlin 真值 golden；**分诊器已实现（task-58，apk2hap-cli/cli/triage-boundary.ts）**，正确漏斗 **834→71→35→5**（67/32 已查清，见 §2.4）。下一步只对 **top 8** 人工转写（8 × 0.5 人天 ≈ **4 人天**，预计再 +2.5k-4k 行）；**真值 harness 模板 task-60 进行中**；**不做自动转写器**（35 个约 17-18 人天、通用性低）。
3. **不启动 (b) 通用工具**；若 aur-sync 案例立项，顺手把 43 条测试改成 harness（0.5-1 天）。
4. **口径整改**：对外只把 13.1%/6.9%/81.7% 标为「triage 上限（含日期/分母）」；KPI 用实际 closure 行数、fidelity、probe 0/0、人工点数。**不为了让百分比好看去改 `platformPatterns`**——那会把 triage 变成自欺（dsh-TUI 81.7% 已说明该指标不可当交付量）。

## 5. 明确不做

- 不为提升 `autoConvertiblePct` 放宽/收紧 `platformPatterns`（指标只用于分诊，改动会让历史数字不可比）。
- 不做 Compose/View/Activity 的全量 shim，不把 UI 代码当「纯逻辑」迁移。
- 不做通用「测试→harness」提取器（只有 aur-sync 一个项目有可用单测）。
- 不把 class 提取（ConfigImpl/YogaImpl）自动化——那是语义改写，保留人工/案例脚本。
- 不把剩余 12 条（内联对象类型 5、带方法字面量→类 6、unknown 1）硬塞进通用工具；它们是案例语义，交给案例专用层。
- 不做自动转写器（Kotlin→TS 的语义逐处判断不可压缩；task-52 实测 0.5 人天/文件，35 个约 17-18 人天）；分诊器已实现（task-58），harness 模板 task-60 进行中。

## 6. 复跑命令与证据

```bash
# 口径（§1）
node cli/analyze-coupling.ts --root /mnt/d/Project/legado-with-MD3 --lang jvm --json
#   => coupledFiles 1524, coupledLoc 351504, autoConvertibleLoc 52839, autoConvertiblePct 13.1
node cli/analyze-coupling.ts --root /mnt/d/Project/dsh-TUI --lang js-ts --json
#   => autoConvertiblePct 81.7（反例：不能当迁移量）

# 178 条 legado 规则分布（§2.1）
node -e "const a=JSON.parse(require('fs').readFileSync('/mnt/d/Project/legado-with-MD3/.refs/arkts-adapt-errors-with-full-reachability.json','utf8'));const m={};for(const e of a)m[e.code]=(m[e.code]||0)+1;console.log(a.length,m)"

# yoga 136 规则 + 修复记录
node -e "const j=JSON.parse(require('fs').readFileSync('out/js-ts-yoga/reach-baseline.json','utf8'));console.log(j.arktsErrors,j.rules)"
node -e "const j=JSON.parse(require('fs').readFileSync('out/js-ts-yoga/fix.json','utf8'));console.log(j.files.map(f=>f.path+' '+f.transforms.length))"

# task-51 通用修复实测（§2.1 修正）
node cli/arkts-fix.ts --src out/js-ts-yoga/adapt --out out/accept/arkts-fix-yoga --json --report out/accept/arkts-fix-yoga.json
#   => rules: as-const-object-to-enum 16, object-type-alias-to-interface 6; totals.transforms 22
node cli/arkts-fix.ts --src out/accept/adapt-ets --out out/accept/arkts-fix-legado --json --report out/accept/arkts-fix-legado.json
#   => rules {}; 22 文件 changed:false（legado 0 命中）
node -e "const j=JSON.parse(require('fs').readFileSync('out/arkts-fix/yoga-probe.json','utf8'));console.log(j.probeModules,j.arktsErrors,j.rules)"   # 47 12 {untyped:6,objtypes:5,any:1}

# task-58 分诊（§2.4）
node cli/triage-boundary.ts --root /mnt/d/Project/legado-with-MD3/app/src/main --json --top 8
#   => 834→71→35→5；counts: candidate 35 / boundary-only 272 / ui 491 / not-worth 36
node cli/triage-boundary.ts --root /mnt/d/Project/legado-with-MD3 --json
#   => 整仓 850→73→37→7（含其他模块/测试源集）

# task-52 边界试点（§2.4）
cd out/boundary-pilot && ./a-pageestimate/run.sh && ./b-manga-session/run.sh
node scan-candidates.mjs   # 候选扫描 → candidates.json
node analyze-files.mjs     # 文件度量 → analysis.json
node aggregate.mjs         # 漏斗统计
node build-numbers.mjs     # 汇总 → numbers.json
# 证据：REPORT.md、numbers.json、analysis.json、candidates.json、pipeline-before-readbook.json

# 测试资产（§2.2）
cd /mnt/d/Project/aur-sync && node tests/unit.mjs        # PASS=43 FAIL=0
find /mnt/d/Project/dsh-TUI/cli/test -name '*.test.mjs' | wc -l   # 4（另 2 个）
grep -c 'test(' /mnt/d/Project/dsh-TUI/cli/test/*.test.mjs         # 30 个 test()
find /mnt/d/Project/legado-with-MD3 -path '*src/test*' -name '*Test.*' | wc -l  # 0

# coupling / API 统计（§2.3；本次内联 Node：复刻 jvm.platformPatterns，逐文件统计 token 与行）
# 关键数字：coupled 1524/351504；UI 741/210934（14,185 hits）；非 UI 783/140570；
#           low-API(≤5,≥100行) 328/85193；零 API 268；potential lines 265,625（75.6% 上界；仅 token 统计，不是拆分判据，见 §2.4）
```

**证据文件**：`out/js-ts-yoga/reach-baseline.json`、`out/js-ts-yoga/fix.json`、`out/accept/arkts-fix-yoga.json`、`out/accept/arkts-fix-legado.json`、`out/arkts-fix/yoga-probe.json`、`/mnt/d/Project/legado-with-MD3/.refs/arkts-adapt-errors-with-full-reachability.json`、`apk2hap-cli/cases/legado/README.md`、`apk2hap-cli/cases/js-ts-yoga/README.md`、`apk2hap-cli/cases/js-ts/README.md`。

## 7. 风险与边界

- **统计启发式**：§2.3 的 API 频次与行级潜力是 token 正则 + 行过滤，不是编译级分析；「potential lines」是上界，需 pilot 修正。
- **跨仓库口径**：legado 13.1%（全仓）、legado web 6.9%、dsh-TUI 81.7% 不能相加/互推。
- **人工点定义**：yoga 的 `arkts-fix.mjs` 是案例脚本（13 类变换）；通用工具 `apk2hap-cli/cli/arkts-fix.ts` 只到 136→12，剩余 12 条仍需案例专用层。legado 的 4 个人工点是历史门禁口径，**通用工具对其增量为 0**，不能声称会降到 0-2。
- **低 API 口径**：token 命中不是拆分判据；正确漏斗 **834→71→35→5**（67=“ViewModel ” 注释误判 4 文件、32=/ui/ 路径误排 3 文件，已由 triage-boundary 查清）；`--root` 用生产源集 `app/src/main`（整仓 850→73→37→7）；样本仅 2 文件，35 个候选未逐个验证。
- **不写实现**：本文只给设计与估算；工具体积/接口以任务卡为准，不在本文件承诺代码。
