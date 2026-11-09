# 自动化提升空间评估（task-50；task-54 按 task-51 实测修正）

> 只分析，不写实现。审计日期：2026-11-10。范围：`cases/legado`、`cases/js-ts`、`cases/js-ts-yoga` 与本地候选源码；不修改 README/公开 docs/GitHub。
> 方法：复跑 `analyze-coupling`、`reachability-probe` 报告、既有 `cases/*` 证据；对本机 3 个案例的 315 条 ArkTS 违规做规则归一；对 legado 1,524 个 coupled 文件做 API token 频次与行级统计（内联 Node 分析，未落脚本）。
> **修订（2026-11-10，task-54）**：按 task-51 的 `cli/arkts-fix.ts` 实测修正 Top 1——yoga **136→12**（-91.2%，22 处变换）、legado **0 命中**；原「legado 人工点 4→0-2」不成立。

## 0. 结论

1. **口径澄清**：`autoConvertiblePct` 是**平台解耦行占比（分诊上限）**，不是自动转换率，也不是可达/可移植率。legado 的 13.1% 对应 52,839 行「未被 `platformPatterns` 命中」的源码；实际 port 只做了 22 模块 / 2,898 行 / 4 个人工点（约为该上限的 5.5%）。
2. **ArkTS 自动修复（Top 1，按 task-51 实测修正）**：通用工具 `cli/arkts-fix.ts` 只覆盖两类高置信模式（as-const-object→enum、object-type-alias→interface）；实测 **yoga 136→12（-91.2%，22 处变换）**、**legado 0 命中**（adapt-arkts 已覆盖 as-const/enum/type alias 两类模式）。因此**对 legado 的增量是 0，不会把 4 个人工点降到 0-2**。Top 1 的价值在「adapt-arkts 未覆盖的 TS 输入（yoga 类）」；剩 **12 条需案例专用层**：内联对象类型→具名 interface 5、带方法字面量→类 6、unknown 1。
3. **最高覆盖上限**：**按文件边界拆纯逻辑**（路径 c 的「文件级选择」，不是全量 API shim）。legado 有 **328 个低 API 文件（85,193 行）**、**268 个零 API 命中文件**；试点 3-5 个模块就可能把 legado closure 从 2,898 行扩到 5k-10k 行。Compose（13,053 次命中，741 个 UI 文件）不适合 shim。**task-52 边界试点仍在跑（`out/boundary-pilot` 仅有 candidates.json + scan 脚本，尚无结果报告），覆盖结论待其数据，不预先承诺。**
4. **不建议**把「测试→harness」做成通用能力（路径 b）：只有 aur-sync 有 43/43 的纯逻辑断言（可派生），dsh-TUI 只有 CLI 级测试（30 个 `test()`），yoga/legato 没有上游测试；通用收益低。
5. **Top 2**：① **ArkTS 自动修复（已实现，opt-in 接 port）**——yoga 类 136→12、legado 0；剩余 12 条需案例专用层；② **低 API 文件边界拆分试点**（1-2 人天，task-52 进行中，待数据）。二者都不需要「改 pattern 让百分比好看」。

## 1. 口径澄清：13.1% 是什么，不是什么

`cli/analyze-coupling.ts` 的实际逻辑（源码 `cli/analyze-coupling.ts` 约 200-250 行）：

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
| dsh-TUI 全仓 triage | 6,271 文件 / 748,091 行；coupled 92 / 55,430；**auto 611,365 = 81.7% [high]** | 实际 yoga 只选了 `src/native-ts/yoga-layout` 的 **2 文件 / 3,303 行**（在 dsh-TUI 里是极小子集）；81.7% 说明该指标**不能**当作「可迁移量」 |
| yoga 实际案例 | 2 文件 / 3,303 行；136 ERROR → 0/0 | 案例脚本 `cases/js-ts-yoga/arkts-fix.mjs`（13 类变换）修到 0/0；**通用工具 `cli/arkts-fix.ts` 只能到 12**（见 §2.1） |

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

> 数据源：legado `.refs/arkts-adapt-errors-with-full-reachability.json`（178 条，逐条 `code`）；yoga `out/js-ts-yoga/reach-baseline.json`；js-ts `cases/js-ts/README.md` G3。

**yoga 的 13 类修复（`cases/js-ts-yoga/arkts-fix.mjs`，29 个变换实例）**：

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

**task-51 实测：通用工具 `cli/arkts-fix.ts`（opt-in，不进 adapt-arkts）**：

| 输入 | 规则命中 | 结果 | 说明 |
|---|---|---|---|
| yoga（`out/js-ts-yoga/adapt`） | `as-const-object-to-enum` **16** + `object-type-alias-to-interface` **6** = **22 处变换**（2 文件） | **136 → 12 ERROR（-91.2%）** | 修后 probe：47 模块 / 12 ERROR / 0 WARN；规则 `untyped-obj-literals` 6、`obj-literals-as-types` 5、`any-unknown` 1；报告 `out/accept/arkts-fix-yoga.json`、probe `out/arkts-fix/yoga-probe.json` |
| legado（`out/accept/adapt-ets`） | **0**（rules 为空，22 文件全部 `changed:false`） | **0 命中** | adapt-arkts 已覆盖 as-const/enum/type alias 两类模式；报告 `out/accept/arkts-fix-legado.json` |

**剩余 12 条（yoga）的归属**：内联对象类型→具名 interface **5**、带方法字面量→类 **6**、unknown **1**。这三类都需要案例语义（字段名/方法体/具体类型），**不属于通用工具**，应保留在案例专用层（如 `cases/js-ts-yoga/arkts-fix.mjs` 或人工）。

**收益/工作量修正（替代原 4→0-2 预期）**：

- **收益范围**：通用工具只对「adapt-arkts 未覆盖、且含 as-const-object / object-type-alias 模式的 TS 输入」有效——yoga 类 **136→12（-91.2%）**；legado **增量 0**（0 命中）。**不要**把它当作 legado 4 个人工点的解药。
- **是否接 port（opt-in）判断**：**建议 opt-in、默认关**。理由：legado 0 命中证明对已由 adapt-arkts 处理的输入是 no-op；只有 adapt 后仍残留 `as-const-unpaired`/`inline-object-type` 类问题时才启用。接入前 `--dry-run` + 规则计数（命中 0 直接跳过），修后必须重跑 probe 对比；剩余 12 条仍走案例层。
- **工作量**：工具已在 task-51 实现（`cli/arkts-fix.ts`）；opt-in 接入 port + 3 案例回归约 **0.5-1 人天**（不是原估 3-6 人天）；剩余 12 条的案例专用层另计。
- **风险**：与 adapt-arkts 覆盖面重叠（legado 0 命中）；对 0 命中的输入产生「已修复」错觉；残 12 条是语义问题，不能靠加正则硬修；不会提升 closure/fidelity，只减少 ArkTS 人工点。
- **需要真实案例**：是——yoga 给出 136→12 与残 12 分布；task-52 试点数据待补，但与本路径无直接覆盖关系。

### 2.2 (b) 上游测试 → harness 自动生成

**测试盘点（实测）**：

| 上游/模块 | 测试资产 | 与迁移模块的关系 | 可派生 harness? |
|---|---|---|---|
| **aur-sync** | `tests/unit.mjs`：**43/43 PASS**（`node tests/unit.mjs`），112 个 assert、491 行（自定义 test/testAsync runner）；另有 e2e 116 项（设备/网络 mock） | 纯函数测试：PKGBUILD 字节往返、版本比较、config、pin、pypi 选择 | **高**：断言就是 input→output，可插桩导出 JSON |
| dsh-TUI | 6 个测试文件（4 个 CLI 级 `cli/test/*.test.mjs`，30 个 `test()`；另 installer/manifest）；**548 个 `scripts/verify-*`** 是集成脚本不是单测 | parse-keypress / yoga **没有单测** | 低：CLI spawn/边界测试，不是纯函数；verify 脚本输出不可直接当 golden |
| project-flow | 62 个测试文件 / **867 个 `test()`** / 26,690 行 | 不是当前迁移目标（TS 工作流/CLI） | 中高，但模块不在候选清单 |
| legado | **0** 个 JVM 单测（`src/test` 0 文件） | 分页算法靠 replay/62 页 golden | 无 |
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
| **低 API 文件**（命中 ≤5 且 ≥100 行） | **328** | **85,193** | ≤5/文件 | 很多是 ViewModel/Repository/Service；可优先拆分 |
| **零 API 命中文件**（仅 import 命中） | **268** | — | 0 | 可能是纯逻辑/数据类，先做样本核对 |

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

**行级潜力（启发式，上界）**：在 1,524 个 coupled 文件中，剔除 import/注释/空行后、且不含上述 API token 的行共 **265,625 行 = coupled 的 75.6%**。这是**上界**：函数体/调用点跨行，API 行被剔除后剩余行不一定独立可编译。**现实估计**：按文件选择 + 函数级拆分，可覆盖 coupled 的 **10-20%（35k-70k 行）**；当前 legado closure 仅 2,898 行，提升空间 **10-20 倍**（若模块选得准）。
**样本**：`AnalyzeRule.kt` 983 行 / API 命中 0、`AiToolRepository.kt` 1,248 行 / 0、`ReadBook.kt` 2,197 行 / 15、`MangaReaderViewModel.kt` 1,516 行 / 4——这些文件逻辑密度高，是边界拆分首选。

**shim 经济学**：

- **Compose/View/Activity 不做**：13k+ 次命中、741 个 UI 文件，shim 等于重写 UI 框架，与「纯算法迁移」目标不符。
- **File/Context/preferences/Log/Flow** 可按需做**窄接口 shim**（每个 0.5-2 天），只覆盖被选模块实际调用的方法；不要做全量 API 适配层。
- **Room/MediaStore/ContentResolver** 命中少但语义重；建议模块级替换/隔离，不做通用 shim。
- **边界拆分优先于 shim**：先用 268 个零 API 文件 + 328 个低 API 文件做「文件选择 + 函数切分」，跑 closure/golden；只有被选模块真正 import 的 API 才做 shim。

**收益/工作量/风险**：

- 试点 3-5 个低 API 模块：**1-2 人天**（分析 + closure + harness 骨架）；若成功，legado closure 可从 2,898 行扩到 5k-10k 行。
- 风险：Kotlin 协程/Flow 生命周期、Android Context 权限、文件 IO 语义、Compose 状态；拆出的「纯逻辑」可能仍依赖类字段/单例；需要逐模块人工审查（预期每模块 0.5-1 人天）。
- **需要真实案例**：是——必须选具体文件（如 AnalyzeRule/AiToolRepository）跑通 closure→golden→fidelity，不能只看 token 统计。

## 3. 收益 / 工作量 / 风险总表

| 路径 | 预期收益 | 工作量 | 风险 | 需要真实案例 | 结论 |
|---|---|---|---|---|---|
| **a) ArkTS 自动修复（opt-in）** | **yoga 类 TS 输入 136→12（-91.2%，22 变换）；legado 0 命中、增量 0**；剩余 12 需案例层 | **0.5-1 人天**（工具已实现，接 port+回归） | 与 adapt-arkts 重叠；0 命中易误判；残 12 语义 | 是（yoga；legado 已证明 no-op） | **Top 1（有条件）** |
| b) 测试→harness 通用化 | aur-sync 可派生 25-35 golden；覆盖率有限 | 2-3 人天（且仅 1 项目） | mock/内部断言伪 golden；无通用性 | 是（aur-sync） | 不做通用工具 |
| **c) 边界拆分（文件级 + 窄 shim）** | coupled 10-20% 可拆（35k-70k 行）；closure 可 2-3 倍 | 试点 **1-2 人天**；每模块 0.5-1 人天 | 生命周期/权限/协程语义；拆分后仍耦合 | 是（选 3-5 模块） | **Top 2** |
| c') 全量 API shim | 覆盖 UI/框架 | 数月 | Compose 不可行；语义漂移 | 是 | 不做 |

**Top 2 推荐**：
1. **ArkTS 自动修复（opt-in）**（确定但范围有限：yoga 类 136→12；legado 0；剩余 12 需案例层）。
2. **低 API 文件边界拆分试点**（覆盖上限最高；先 3-5 个模块，不做全量 shim；task-52 待数据）。

## 4. 给 Lead 的「下一步做什么」

1. **批准 (a) 为 opt-in（默认关）**：`cli/arkts-fix.ts` 已在 task-51 实现，建议接 port 时只作为 adapt 后的可选修复层；验收：yoga 136→12、legado 0 不回归、0 命中自动跳过、probe 前后对比；剩余 12 条交给案例专用层。预计 **0.5-1 人天**（不是 3-6）。
2. **批准 (c) 试点**：选 3-5 个低 API 文件（建议 `AnalyzeRule.kt` 983/0、`AiToolRepository.kt` 1,248/0、`ReadBook.kt` 2,197/15 + 一个 utils 文件）跑「stage→closure→harness→golden→fidelity→adapt→probe」，实测可拆行数与人工点；1-2 人天。若 pilot 成功再扩到 10 个模块。**task-52 边界试点仍在跑，覆盖结论待其数据（当前 out/boundary-pilot 只有候选扫描，无结果报告）。**
3. **不启动 (b) 通用工具**；若 aur-sync 案例立项，顺手把 43 条测试改成 harness（0.5-1 天）。
4. **口径整改**：对外只把 13.1%/6.9%/81.7% 标为「triage 上限（含日期/分母）」；KPI 用实际 closure 行数、fidelity、probe 0/0、人工点数。**不为了让百分比好看去改 `platformPatterns`**——那会把 triage 变成自欺（dsh-TUI 81.7% 已说明该指标不可当交付量）。

## 5. 明确不做

- 不为提升 `autoConvertiblePct` 放宽/收紧 `platformPatterns`（指标只用于分诊，改动会让历史数字不可比）。
- 不做 Compose/View/Activity 的全量 shim，不把 UI 代码当「纯逻辑」迁移。
- 不做通用「测试→harness」提取器（只有 aur-sync 一个项目有可用单测）。
- 不把 class 提取（ConfigImpl/YogaImpl）自动化——那是语义改写，保留人工/案例脚本。
- 不把剩余 12 条（内联对象类型 5、带方法字面量→类 6、unknown 1）硬塞进通用工具；它们是案例语义，交给案例专用层。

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

# 测试资产（§2.2）
cd /mnt/d/Project/aur-sync && node tests/unit.mjs        # PASS=43 FAIL=0
find /mnt/d/Project/dsh-TUI/cli/test -name '*.test.mjs' | wc -l   # 4（另 2 个）
grep -c 'test(' /mnt/d/Project/dsh-TUI/cli/test/*.test.mjs         # 30 个 test()
find /mnt/d/Project/legado-with-MD3 -path '*src/test*' -name '*Test.*' | wc -l  # 0

# coupling / API 统计（§2.3；本次内联 Node：复刻 jvm.platformPatterns，逐文件统计 token 与行）
# 关键数字：coupled 1524/351504；UI 741/210934（14,185 hits）；非 UI 783/140570；
#           low-API(≤5,≥100行) 328/85193；零 API 268；potential lines 265,625（75.6% 上界）
```

**证据文件**：`out/js-ts-yoga/reach-baseline.json`、`out/js-ts-yoga/fix.json`、`out/accept/arkts-fix-yoga.json`、`out/accept/arkts-fix-legado.json`、`out/arkts-fix/yoga-probe.json`、`/mnt/d/Project/legado-with-MD3/.refs/arkts-adapt-errors-with-full-reachability.json`、`cases/legado/README.md`、`cases/js-ts-yoga/README.md`、`cases/js-ts/README.md`。

## 7. 风险与边界

- **统计启发式**：§2.3 的 API 频次与行级潜力是 token 正则 + 行过滤，不是编译级分析；「potential lines」是上界，需 pilot 修正。
- **跨仓库口径**：legado 13.1%（全仓）、legado web 6.9%、dsh-TUI 81.7% 不能相加/互推。
- **人工点定义**：yoga 的 `arkts-fix.mjs` 是案例脚本（13 类变换）；通用工具 `cli/arkts-fix.ts` 只到 136→12，剩余 12 条仍需案例专用层。legado 的 4 个人工点是历史门禁口径，**通用工具对其增量为 0**，不能声称会降到 0-2。
- **task-52 待数据**：边界拆分试点（`out/boundary-pilot`）尚未产出结果；本文 §2.3 的 10-20% 覆盖估计仍是基于 token 统计的推算，pilot 数据出来前不冻结为结论。
- **不写实现**：本文只给设计与估算；工具体积/接口以任务卡为准，不在本文件承诺代码。
