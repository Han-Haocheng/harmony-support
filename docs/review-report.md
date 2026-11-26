# 独立复核报告（阶段 A：证据复跑与数字口径）

[文档索引](README.md)

- 复核人：reviewer-gate（task-5）
- 时间：2026-11-09 18:05–18:30 +08:00
- 仓库：`/mnt/d/Project/arkts-port`，HEAD `133e777`（被复核的 5 个 CLI 均为 HEAD 版本，无本地改动）
- 环境：Node **v26.13.0**；**kotlinc-jvm 2.4.21（JRE 27.0.1.0.3）**；OpenHarmony SDK `/mnt/d/Project/legado-with-MD3/.ohos-sdk/linux`（26.0.0）；hvigor `/mnt/d/Project/legado-with-MD3/.ohos-tools/node_modules`
- 纪律：不信任作者回报，只以自己复跑的输出为准。所有会写盘/触发构建的复跑都在 `out/review/` 的干净副本上进行，未改动 `.refs` 原件，未做任何 git 写操作。

---

## 0. 结论摘要

| 项 | 结论 |
|---|---|
| 5 个 CLI 的公开声明 | **全部可复跑（PASS）**：13.1%、62/62、0 错误、45 模块/0 错误、BUILD SUCCESSFUL |
| 135 / 177 / 42 / 8 文件 | **可独立重建**：我重建了适配前工程，7 模块可达 = **135**，22 模块全量 = **177**，差 42 分布在 **8** 个文件 |
| 178（错误 JSON） | = **177 个硬错误 + 1 个 WARN 级 `arkts-no-globalthis`**；JSON 里 `file:"?"` 就是这条 WARN 丢了位置（实际位置 `ReaderPaginator.ets:1544:5`） |
| 62 页 / 4,925 行 | 均可复现；且 **Kotlin golden 与 TS replay 都能逐字节重建** |
| 21 vs 22 文件 | 文档的 “21” **错误**；实际依赖闭包 **22 个 .kt / 2,898 行**（另 harness `Main.kt` 199 行） |
| 9 组类型改名 | 文档的 “9” **正确**：8 个 `export type *Value` + 1 个 `export interface ReaderInlineImagePlaceholderValue`；阶段 A 曾漏数 interface，B-2-1 已更正 |
| 门禁 | 发现 **2 个 P1 可假通过路径**（verify-fidelity 的 JSON 模式；lint/probe 对 WARN 级规则不计入错误） |
| apk2hap-cli/cases/legado | **不能自复现**：缺 `ts/` 快照；补上 baseline TS 后 actual.json 逐字节一致（见 §6） |

---

## 1. 复核方法与边界

1. **只读作者证据，自己重跑**：`.refs` 下保留的 `arkts-check`、`arkts-adapt-baseline`、`pag-exp` 是作者证据；我把它们复制到 `out/review/` 再跑，避免构建产物污染原件。
2. **适配前工程是重建的，不是原始副本**：`.refs/arkts-adapt-baseline` 只有 22 个 `.ts`，没有保存适配前能直接构建的工程。我按适配产物的 import 风格（相对路径不带 `.ts` 后缀）把这 22 个文件放进 `arkts-check` 的副本生成 `.ets`，重建出“适配前”状态；先跑全量得 177（与文档一致），再从入口去掉 `parityprobe/Probe` 的 import 得 135（与文档一致）。两条独立路径都对上，说明重建可信，但“135 对应哪 7 个模块”是重建验证，不是原始工程回放。
3. **JVM 侧是完整重跑**：用本机 `kotlinc` 重新编译 Kotlin 闭包并运行 `Main`，产出与 `apk2hap-cli/cases/legado/golden.json` 逐字节比较。
4. **证据指纹**（详见附录 B）：golden `6bd4d649…`、actual `a435fbf0…`；baseline TS 聚合 `6bcbeebd…`、adapted TS 聚合 `5f1c6197…`、parity ETS 聚合 `f5da4523…`。

---

## 2. 五个 CLI 的复跑结果

### 2.1 analyze-coupling（声明 13.1%）

```bash
node cli/analyze-coupling.ts --root /mnt/d/Project/legado-with-MD3 --lang jvm --json
# files=2108 totalLoc=404343 coupledFiles=1524 coupledLoc=351504
# autoConvertibleLoc=52839 autoConvertiblePct=13.1 verdict=low
```

- 与 HANDOFF 的 **2108 文件 / 404,343 行 / 13.1%** 完全一致；两次运行 JSON 的 sha256 相同（`c3c1127f…`），同机确定性 OK。
- README 核心结论的 **2076 文件 / 400,718 行 / 13%** 也能复现，但它是**另一套口径**：只扫 `app/src/main/java` + `modules/book/src/main/java` + `modules/rhino/src/main/java`（1967+78+31=2076 文件；384039+13980+2699=400718 行），这正是旧证据脚本 `.refs/coupling.py` 的 roots；CLI 扫全仓时多出 `app/src/comic`(12/1589)、`app/src/testComic`(8/566)、`app/src/androidTestComic`(5/812)、`app/src/debug`(4/415)、`app/src/core`(1/33)、`baselineProfile`(2/210)，合计正好 **32 文件 / 3,625 行**。
- 两套口径的可自动覆盖率都四舍五入为 **13.1%**；全仓耦合行占比 351504/404343 = **86.9%**（文档 “87%”）。不是数值矛盾，是分母没写清。
- 口径注意：CLI 的 `loc = src.split('\n').length`，对以换行结尾的文件比 `wc -l` 多 1 行/文件；同一份 22 文件 TS，`wc -l` 是 4,925，CLI 口径会是 4,947。

### 2.2 verify-fidelity（声明 62/62）

```bash
node cli/verify-fidelity.ts --golden cases/legado/golden.json --actual cases/legado/actual.json
# 保真度: 100%  (62/62)
# 场景全等: 16/16
# 门禁: PASS   (exit 0)
```

- `golden.json` 16 场景 / 62 页，`actual.json` 16 / 62，全部 `pageCount` 相等。
- 我额外做了**全字段**比对（text、elements、heightPx、scrollExtentPx）：**0 处差异**。所以“逐字全等”不只是 text 字段相等。
- **P1 缺陷（JSON 模式可假通过）**：从 actual 里删掉一个场景后
  - 人读模式：打印 `保真度: 100% (60/60)`、`场景全等: 15/16`，随后在第 93 行 `d.firstDiffs` 抛 `TypeError`（exit 1，非正常 FAIL）；
  - `--json` 模式：`{"totalItems":60,"sameItems":60,"fidelityPct":100,"sameScenarios":15,"totalScenarios":16,"pass":true}`，**exit 0**。
  - 根因：缺失场景不产生任何 totalItems，`pass` 只判断 `pct === 100`，没有把 `sameScenarios === totalScenarios` 和 `status === 'missing'` 纳入判定。CI 若用 `--json`，整页场景丢失也会绿。
- 额外场景（actual 多出 golden 没有的 scenario）会被静默忽略并 PASS；可接受但应在文档说明（P3）。
- 普通坏页（改一个 text）→ exit 1，正常 FAIL。

### 2.3 lint-arkts（声明 0 错误）

```bash
node cli/lint-arkts.ts --project out/review/arkts-check --sdk /mnt/d/Project/legado-with-MD3/.ohos-sdk/linux --hvigor /mnt/d/Project/legado-with-MD3/.ohos-tools/node_modules
# ArkTS 错误数: 0
# 门禁: PASS   (exit 0)
```

- 与声明一致；构建日志里只有 `Function may throw exceptions` 的 WARN，无 Error。
- **P1 缺陷（WARN 级规则不计入门禁）**：在 0 错误的副本里给 `ChineseLineBreaker.ets` 追加 `export const __GLOBAL_PROBE = globalThis;`，再跑：
  ```
  ArkTS 错误数: 0
  按规则分类:
       1  arkts-no-globalthis
  门禁: PASS        (exit 0)
  # hvigor: BUILD SUCCESSFUL
  ```
  即 `globalThis`（apk2hap-cli/rules/arkts-restrictions.md 明列、适配阶段专门删掉的规则）是 WARN，工具只统计 `Error Message:` 行，因此既不出错也不拦门禁。同理，适配前 135/177 两次运行的**规则直方图都比“错误数”多 1**（见 §4）。
- **P2 缺陷（基础设施失败无法区分）**：`--hvigor /tmp/nope-hvigor` 时输出 `ArkTS 错误数: 0` + `门禁: FAIL`，没有任何原因；`--project /nope-proj` 同样。exit 1 是 fail-closed 的，但输出会让人误以为“0 个 ArkTS 错误”。
- 会往被检查工程写 `.arkts-lint.log`（只读工程会静默跳过），可接受。

### 2.4 reachability-probe（声明 45 模块 / 0 错误）

```bash
node cli/reachability-probe.ts --project out/review/arkts-check --sdk … --hvigor …
# 探针模块数: 45
# ArkTS 错误数: 0（全量可达）
# 门禁: PASS   (exit 0)
```

- 数字完全复现。**但 45 的构成要说明**：工程共 46 个 `.ets`，扣除入口 `pages/Index.ets` 后是 45，其中包括工程里已有的手工探针 `parityprobe/Probe.ets`；真正的应用模块是 44 个。
- **P2 证据质量问题**：`pages/Index.ets:12-13` 同时 import 了 `paginateBlocks` 和 `parityProbeModuleCount`，而 `parityprobe/Probe.ets` import 了全部 22 个 parity 模块。也就是说**这个工程本来就全量可达**，普通 `lint-arkts` 已经会检查全部 22 个模块；在这个工程上 probe 不产生额外覆盖。所以“45/0”不能证明“探针能抓到普通构建漏掉的问题”，只能证明探针在已全量工程上不误报。
- **探针的核心价值我用自测独立验证了**：在 0 错误的副本里（a）从 Index 去掉 `parityprobe/Probe` 的 import/调用，（b）新增无人 import 的 `unused/Broken.ets`（`export const BAD_CONST = { a: 1 } as const;`）：
  - 普通 `lint-arkts`：**0 错误，门禁 PASS**（假通过）；
  - `reachability-probe`：**46 模块，2 错误**（`arkts-no-as-const` + `arkts-no-untyped-obj-literals`），**门禁 FAIL**。
  - 与 `apk2hap-cli/rules/arkts-restrictions.md` 的自测声明一致；建议把这个自测固化成自动化用例（现在作者证据里没有留原始输出）。
- `--hvigor /tmp/nope-hvigor` 同样输出 `ArkTS 错误数: 0（全量可达）` + `门禁: FAIL`，无原因（P2，同 2.3）。

### 2.5 build-hap（声明 BUILD SUCCESSFUL）

```bash
node cli/build-hap.ts --project out/review/arkts-check --sdk … --hvigor …
# BUILD SUCCESSFUL in 826 ms
# 产物：entry/build/default/outputs/default/entry-default-unsigned.hap（825,227 B）
```

- 构建声明成立；但 hvigor 明确警告 `No signingConfig found for product default`，产物是 **unsigned HAP**。README 第 60 行写 “构建 + 签名” 不准确。
- `--project /nonexistent-dir-xyz` → exit 1，**没有任何输出**（P3：没有工程存在性校验，失败原因丢失）。
- SDK 校验（`<sdk>/26.0.0/ets`）和 hvigor 校验（hvigor.js 存在）做得比另外两个门禁好。
- `--mode` 未校验；本环境无签名配置，release/签名路径未验证（不阻塞）。

---

## 3. 135 / 177 / 178 的口径重建（关键）

### 3.1 重建方法

1. 复制 `out/review/arkts-check`（适配后、0 错误）为 `out/review/arkts-baseline`；
2. 把 `.refs/arkts-adapt-baseline` 的 22 个 `.ts` 复制到 `parity/<same>.ets`，仅做一件事：把相对 import 的 `.ts` 后缀去掉（与适配后 ETS 的 import 风格一致）；
3. 构建副本：`node cli/lint-arkts.ts --project out/review/arkts-baseline …`。

### 3.2 结果（两次构建，均为我自己跑出）

| 状态 | 可达 parity 模块 | `ArkTS 错误数` | 规则直方图（含 WARN） |
|---|---|---|---|
| 入口保留 `parityprobe/Probe` import | 22 | **177** | untyped 98 / obj-as-types 50 / unique-names 18 / as-const 9 / globalthis 1(WARN) / aliases 1 / any-unknown 1 = **178 条诊断** |
| 入口去掉 `parityprobe/Probe` import | **7** | **135** | untyped 67 / obj-as-types 42 / unique-names 16 / as-const 8 / globalthis 1(WARN) / aliases 1 / any-unknown 1 = **136 条诊断** |

- 7 模块 = `ReaderPaginator` 的传递闭包，实测正好 7 个：`ChineseLineBreaker`、`ParagraphDecoration`、`ReaderPaginator`、`ReaderBookmarkBadge`、`ReaderEmphasisUnderlineRun`、`ReaderPage`、`ReaderCharacterStyle`。这 7 个文件的错误数之和 = **135**。
- 22 - 7 = 15 个未检查文件；其中 **8 个有错误、合计 42**，另外 7 个 0 错误。这 8 个文件与条数：
  `ReaderPageColorTransform` 13、`ReaderTextBackgroundRun` 9、`ReaderTipValue` 6、`ReaderUnderlineRun` 5、`ReaderBackgroundBounds` 4、`ReaderNineSliceLayout` 3、`ReaderImageCachePolicy` 1、`ReaderImageDrawLayout` 1 → 合计 42。
- **177 = 135 + 42**，且与 `.refs/arkts-adapt-errors-with-full-reachability.json` 中带位置的 **177 条逐条一致**（code/file/line/col 全等，diff=0）。
- 178 的来源：JSON = 上述 177 条 + 1 条 `{"code":"arkts-no-globalthis","file":"?","line":0,"col":0}`。这条就是构建日志里的 WARN：
  ```
  ArkTS:WARN File: .../parity/layout/ReaderPaginator.ets:1544:5
   "globalThis" is not supported (arkts-no-globalthis)
  ```
  写 JSON 的解析器没取到 `File:` 位置（日志格式是 “WARN File: … 换行 消息”，不是 “Error Message: … At File: …”），所以落成 `?`。**它不是第 178 个错误，而是 177 个硬错误之外的第 178 条诊断。**
- 因此：HANDOFF 的 “177” 是**硬错误数**，JSON 的 178 是**诊断数（含 1 WARN）**；两者都对，但必须写清口径。文档把 globalThis 算进 177 的规则表（见 §9）是混淆来源。
- rules 文档的逐规则数字（67+42+41+16+8+1+1+1=177）**不是任何一次构建的直方图**：67/42/16/8 是 135 那次的值，41 是另算的 copy-patch 调用点，再加 1 个 globalthis。177 次构建的实际直方图是 **98/50/18/9**（+1 WARN），见上表。

---

## 4. 数字口径统一表

| # | 指标 | 文档位置与值 | 我的复跑值 | 口径 / 命令 | 判定 |
|---|---|---|---|---|---|
| 1 | legado JVM 全仓 | HANDOFF/README：2108 文件 / 404,343 行 / 13.1% | 2108 / 404,343 / 13.1%（耦合 1524 文件 / 351,504 行） | CLI，root=legado 全仓，`--lang jvm` | ✅ |
| 2 | README 核心结论 | 2076 文件 / 400,718 行 / 13%（87% 耦合） | 2076 / 400,718 / 13.1%（耦合 348,225 行 = 86.9%） | 仅 3 个 java root（旧 coupling.py 口径）；非全仓 | ⚠️ 数值对，口径未标注 |
| 3 | 入口可达模块 | rules：22 模块中入口只引到 7 个 | **7**（ReaderPaginator 传递闭包） | 重建工程 + import 图 | ✅ |
| 4 | 入口可达错误 | HANDOFF/rules：135 | **135**（构建实测） | 去掉 Probe import 后构建 | ✅ |
| 5 | 全量可达模块 | 22 | **22**（parity ETS 22 个） | 文件计数 + probe import 列表 | ✅ |
| 6 | 全量可达错误 | HANDOFF/rules：177 | **177**（构建实测） | 保留 Probe import 后构建 | ✅ |
| 7 | 错误 JSON | `.refs/…full-reachability.json`：178 条 | **177 硬错误 + 1 条 globalthis WARN** | 与构建日志逐条 diff=0；`?`=丢位置的 WARN | ⚠️ 口径需写明 |
| 8 | 漏检错误/文件 | 42 / 8 个文件 | **42 / 8 个文件**（另 7 个未检查文件 0 错误） | 177-135；按 file 分组 | ✅ |
| 9 | 适配后错误 | 0 | **0**（lint 0，probe 0） | 在 arkts-check 副本上构建 | ✅（WARN 规则除外，见 P1-2） |
| 10 | 语义保真 | 62/62，16 场景 100% | **62/62，16/16，全字段 0 diff** | verify-fidelity + 自写全字段比对 | ✅ |
| 11 | golden 可重建 | cases README：kotlinc → golden.json | **逐字节相同**：sha256 `6bd4d649…` | kotlinc 2.4.21 编译 23 个 .kt + 运行 Main | ✅（本机工具链） |
| 12 | actual 可重建 | cases README：replay.ts → actual.json | **逐字节相同**：sha256 `a435fbf0…` | baseline TS 22 文件 + cases replay.ts | ✅（补 ts/ 后） |
| 13 | 适配后保真不退化 | 100% | **逐字节相同 actual.json** | adapted TS 22 文件 + `.refs/pag-exp/replay.ts` | ✅ |
| 14 | Kotlin 闭包 | HANDOFF/cases：21 文件 / 约 2,900 行 | **22 文件 / 2,898 行**（wc）；+Main.kt 199 行 = 23 文件 / 3,097 行 | 22 个闭包 .kt 逐文件 wc 求和（不含 Main.kt） | ❌ 21 错 |
| 15 | TS 转写产物 | 22 文件 / 4,925 行 | **22 / 4,925**（wc -l）；CLI 口径 4,947 | baseline TS 目录 | ✅（注明 wc 口径） |
| 16 | 适配后 TS/ETS | 未记 | 22 / 5,597（wc -l） | `.refs/pag-exp/ts`、parity ETS | 供参考 |
| 17 | 场景 / 页数 | 16 / 62 | **16 / 62** | golden/actual | ✅ |
| 18 | codemod 工作量 | 43 Options + 41 Patch + 9 as const | **43 / 41 / 9** | `.refs/arkts-adapt-tools/check2.mjs` + grep | ✅ |
| 19 | 类型改名组数 | 9 组 | **9 组**：8 个 `export type *Value` + 1 个 `export interface ...Value`（`ReaderInlineImagePlaceholderValue`） | adapted TS 中 type+interface Value 计数 | ✅ 9 正确（阶段 A 只数 type，B-2-1 更正） |
| 20 | 探针模块数 | 45 模块 / 0 错误 | **45 / 0**（44 应用模块 + 1 个工程内 Probe） | reachability-probe 实测 | ✅（构成需注明） |
| 21 | HAP 构建 | BUILD SUCCESSFUL | **BUILD SUCCESSFUL**，unsigned HAP 825,227 B | build-hap 实测 | ✅（“签名”❌） |

---

## 5. Findings（严重级 / 证据 / 建议）

### P1-1 verify-fidelity 的 JSON 模式在场景缺失时假通过

- **证据**
  ```bash
  node cli/verify-fidelity.ts --golden cases/legado/golden.json \
    --actual out/review/actual-missing-scenario.json --json
  # exit 0
  # {"totalItems":60,"sameItems":60,"fidelityPct":100,
  #  "sameScenarios":15,"totalScenarios":16,"pass":true,
  #  "missing":[{"scenario":"s16_stress_punct","status":"missing"}]}
  ```
  人读模式同一输入：先打印 `保真度: 100% (60/60)` / `场景全等: 15/16`，随后 `TypeError: d.firstDiffs is not iterable`（node 退出码 1，但不是门禁的 FAIL 输出）。
- **影响**：整场景缺失时，机器门禁报告 PASS（exit 0）；人读输出先显示 100% 再崩溃，也会误导定位。任务书要求“必须 100%”，15/16 不应通过。
- **建议**：`pass = pct === 100 && sameScenarios === totalScenarios && details.every(d => d.status !== 'missing')`；missing 分支补 `firstDiffs: []`；并增加一个“场景缺失必须 FAIL”的测试。

### P1-2 lint-arkts / reachability-probe 不统计 WARN 级 ArkTS 规则，门禁可假通过

- **证据**（0 错误副本 + 一行 `globalThis`）
  ```
  ArkTS 错误数: 0
  按规则分类:
       1  arkts-no-globalthis
  门禁: PASS        # exit 0；hvigor BUILD SUCCESSFUL
  ```
  另：135 那次构建 “错误数 135” 但规则直方图和 136；177 那次 “177” 但直方图和 178——工具自身输出已暴露口径不一致。
- **影响**：`globalThis` 是 `apk2hap-cli/rules/arkts-restrictions.md` 明列的禁止项，也是适配阶段专门删除的规则；上游同步若重新引入，构建与门禁都会绿。177/135 的“全部是语法规则错误”表述也把 1 条 WARN 混进了“错误”。
- **建议**：把规则诊断分成 errors / warnings 两类；对 `apk2hap-cli/rules/` 中列为禁止的 WARN 级 code（至少 `arkts-no-globalthis`）默认判 FAIL（可加 `--allow-warn` 显式放行）；输出同时打印“硬错误 N / 规则告警 M”，避免 N 与直方图和对不上。

### P2-1 arkts-check 证据工程本身已全量可达，探针证据不能证明其价值

- **证据**：`pages/Index.ets:12-13` import `paginateBlocks` + `parityProbeModuleCount`；`parityprobe/Probe.ets:2-23` import 全部 22 个 parity 模块。普通 lint 因此已经检查全部模块。
- **影响**：存档的“45 模块 / 0 错误”无法区分是 lint 还是 probe 的功劳；reviewer 无法从证据判断 probe 是否必要。
- **建议**：证据工程分两份，或在 README/证据说明里注明“该工程为全量可达特例”；把 §2.4 的自测（unimported file：lint 0 / probe 2）固化成可复跑脚本并保留输出。

### P2-2 基础设施失败与 0 错误不可区分

- **证据**：`--hvigor /tmp/nope-hvigor` 时 lint 输出 `ArkTS 错误数: 0` + `门禁: FAIL`；probe 输出 `探针模块数: 45 / ArkTS 错误数: 0（全量可达）` + `门禁: FAIL`；均无失败原因。`build-hap --project /nonexistent` exit 1 且零输出。
- **影响**：CI 日志里会被误读成“0 个 ArkTS 错误但门禁失败”，排查成本高。
- **建议**：spawnSync 后先检查 `res.error` / `res.status === null`，打印 hvigor 路径、exit code、stderr 摘要；门禁区分为“工具失败(exit 3)”与“有 ArkTS 错误(exit 1)”。

### P2-3 apk2hap-cli/cases/legado 不能自复现（缺 ts/）

- **证据**：`node cases/legado/replay.ts` → `ERR_MODULE_NOT_FOUND: …/cases/legado/ts/layout/ReaderPaginator.ts`。
- **影响**：README 声称 cases 是“已验证案例的可复现记录”，但仓库内没有可执行的转写产物；唯一路径是外部 `.refs`。
- **建议**：把 baseline 22 个 TS（4,925 行）作为 `apk2hap-cli/cases/legado/ts/` 入库，并加 `apk2hap-cli/cases/legado/package.json = {"type":"module"}`；补上后我实测 actual.json 逐字节一致（§6）。

### P2-4 README “构建 + 签名” 与实际不符

- **证据**：hvigor 输出 `WARN: No signingConfig found for product default`，产物 `entry-default-unsigned.hap`。
- **建议**：改成“构建（未配置 signingConfig 时产出 unsigned HAP）”。

### P2-5 README 两套分母未标注

- **证据**：README:24 的 2076/400,718 与 README:109 的 2108/404,343 并存，两者都复现，但前者只含 3 个 java root；差值 32 文件/3,625 行。
- **建议**：在 README:24 标注口径，或统一用 CLI 全仓数字（13.1%）。

### P2-6 rules 文档的逐规则数字与类型改名数不准确

- **证据**：适配前 135 构建直方图 = 67/42/16/8/1/1/1（+1 WARN）；177 构建 = 98/50/18/9/1/1/1（+1 WARN）。文档表格写 67 + 42 + 41 + 16 + 8 + 1 + 1 + 1 = 177，其中 41 是另一个维度（copy-patch 调用点），不是规则计数；unique-names 实际 18（文档 16），as-const 实际 9（文档 8）。类型改名实测 **9 组**（8 个 `export type *Value` + 1 个 `export interface ...Value`；`check2.mjs` 的 RENAMES 列表只覆盖 type 改名，故显示 8），文档写 9 正确（阶段 A 只数了 type，B-2-1 已更正）。
- **建议**：表格改成“177 次构建直方图：98/50/18/9/1/1/1（另 globalThis 1 条 WARN）”，并单列“43 Options / 41 Patch 是 codemod 覆盖量，不是 ArkTS 错误分类”。

### P2-7 5 个 CLI 都没有 `--help`

- **证据**：`verify-fidelity/lint-arkts/reachability-probe/build-hap --help` 均 exit 2 + 一行 usage（stderr）；`analyze-coupling --help` **把 --help 当未知参数忽略，扫描当前目录并 exit 0**（输出 “文件 7，总行数 916 … 100%”）。
- **影响**：不满足“参数校验 + --help + 可复跑”的交付要求；`--help` 误触扫描在 CI 里会浪费一次全扫。
- **建议**：统一加 `--help/-h`（打印 usage、exit 0）；未知参数报错 exit 2，不要静默忽略。

### P3 级问题（不阻塞，但建议记录）

- **P3-1** analyze-coupling 的 JSON 内嵌绝对 `root`；topModules/largestPureFiles 只按 loc 排序，同分项的顺序取决于 `readdirSync` 顺序 → 跨机器/跨文件系统不能保证逐字节一致。建议 `--json` 增加 `--root-label` 或把 root 写成相对值；排序加 path 作为第二键。
- **P3-2** loc 口径：`split('\n').length` = `wc -l` + 1/文件；即 4,925/4,947。所有“行数”需注明是 wc 还是 split。
- **P3-3** build-hap 不校验 `--project` 存在性（exit 1 零输出）；建议与 SDK/hvigor 一样先校验。
- **P3-4** verify-fidelity 人读模式在 missing 场景下 TypeError；修复 P1-1 时一并修。
- **P3-5** 参数格式只支持空格分隔（`--golden=x` 不识别），文档示例未说明；可接受，建议 usage 写明。
- **P3-6** `lint-arkts`/`reachability-probe` 不校验 SDK 目录与 hvigor 是否存在（build-hap 有校验），失败表现见 P2-2。

---

## 6. apk2hap-cli/cases/legado 自复现检查

### 6.1 现状

```bash
$ node cases/legado/replay.ts
Error [ERR_MODULE_NOT_FOUND]: Cannot find module
  '/mnt/d/Project/arkts-port/cases/legado/ts/layout/ReaderPaginator.ts'
```

- 缺 `apk2hap-cli/cases/legado/ts/`；`replay.ts` 的 import 是 `./ts/...`。
- `apk2hap-cli/cases/legado/replay.ts` 用的是**适配前**的类型名 `ReaderTextAlignment`（`.refs/pag-exp/replay.ts` 才改成 `ReaderTextAlignmentValue`）。因此 `apk2hap-cli/cases/legado/ts/` 必须放 **baseline 快照**，不能放适配后的 `.refs/pag-exp/ts`。
- `golden.json` / `actual.json` 与 `.refs/pag-exp/` 同名文件 sha256 相同，说明 cases 里的两份数据是原样拷贝。

### 6.2 补 ts/ 后完全可复现（我实测）

```bash
mkdir -p out/review/case-run
cp -a /mnt/d/Project/legado-with-MD3/.refs/arkts-adapt-baseline out/review/case-run/ts
cp cases/legado/replay.ts out/review/case-run/replay.ts
echo '{"type":"module"}' > out/review/case-run/package.json
(cd out/review/case-run && node replay.ts > actual.json)
# sha256(out/review/case-run/actual.json)
#   = a435fbf086748c8b8711f35865909776c9d0a72b130fda7997bcab811854ec34
#   = cases/legado/actual.json   （逐字节相同）
node cli/verify-fidelity.ts --golden cases/legado/golden.json --actual out/review/case-run/actual.json
# 保真度: 100% (62/62) / 场景全等: 16/16 / 门禁: PASS
```

- Kotlin 侧同样逐字节可重建：
  ```bash
  cp -a .refs/pag-exp/src/{layout,model,style,Main.kt} out/review/kotlin-src/
  kotlinc out/review/kotlin-src -d out/review/kotlin-out
  kotlin -cp out/review/kotlin-out io.legado.app.feature.reader.core.layout.Main \
    > out/review/kotlin-golden.json
  # sha256(kotlin-golden.json) = 6bd4d649… = cases/legado/golden.json
  ```
  本机 kotlinc 2.4.21 / JDK 27 与产出 golden 完全一致，说明 golden 不是手写的、也不依赖某台旧机器。
- 适配后保真不退化也已验证：`.refs/pag-exp/replay.ts`（import 适配后 ts）在 `.refs/pag-exp` 下运行，输出同样等于 `apk2hap-cli/cases/legado/actual.json`（sha256 `a435fbf0…`）。

### 6.3 结论

`apk2hap-cli/cases/legado` 只差一个 **22 文件 / 4,925 行的 baseline TS 快照** + 一个 `package.json` 就能完全自复现；当前 `replay.ts` 本身不需要改（它对应 baseline 类型），但 README 的复现步骤需要写清 cwd 和 ts/ 来源。外部 `.refs` 依赖应改成可选（仅用于重新生成快照，不用于日常复跑）。

---

## 7. 外部绝对路径与工具链依赖

| 路径 / 工具 | 用途 | 是否仓库内 | 备注 |
|---|---|---|---|
| `/mnt/d/Project/legado-with-MD3/.refs/arkts-adapt-baseline` | 22 个 baseline TS（4,925 行），cases 的缺失快照 | ❌ | 应复制进 `apk2hap-cli/cases/legado/ts/` |
| `/mnt/d/Project/legado-with-MD3/.refs/pag-exp/ts` | 22 个适配后 TS（5,597 行）+ replay | ❌ | 适配后保真复跑 |
| `/mnt/d/Project/legado-with-MD3/.refs/pag-exp/src` + `Main.kt` | Kotlin golden 重生成 | ❌ | kotlinc 可重编，23 个 .kt |
| `/mnt/d/Project/legado-with-MD3/.refs/arkts-check` | 0 错误 ArkTS 工程（22 parity ETS） | ❌ | lint/probe/build 的验收对象 |
| `.ohos-sdk/linux/26.0.0/{ets,js,native,toolchains,…}` | OpenHarmony SDK | ❌ | 由 `--sdk`/`OHOS_BASE_SDK_HOME` 传入 |
| `.ohos-tools/node_modules/@ohos/hvigor` | 构建器 | ❌ | 由 `--hvigor`/`HVIGOR_HOME` 传入 |
| `kotlinc` 2.4.21 / JDK 27 | golden 重生成 | 系统工具 | HANDOFF §7 漏写 Kotlin/JDK 版本 |
| `/mnt/d/Project/legado-with-MD3/app/src/main/java/...` | 上游闭包抽取说明 | ❌ | cases README 的步骤 1 |

- 5 个 CLI 本身没有硬编码的 `.refs` 路径（`languages.json` 用相对 `import.meta.url`），可移植性 OK；`lint-arkts`/`build-hap` 有 `NODE_HOME ?? '/usr/bin'` 的 Linux 默认值。
- 真正的外部依赖集中在**证据工程**和**工具链**；建议在仓库加 `docs/evidence-manifest.md`（路径 + 22 文件 sha256 + 复跑命令），不要依赖机器上恰好存在的 `.refs`。

---

## 8. 文档需要改的具体句子（阶段 A 可确定）

| 文件:行（复核时） | 现句 | 建议 |
|---|---|---|
| README.md:23 | ArkTS 语法适配：135 处错误 → 0，且保真度不退化 | 改成“**177 处错误**（入口可达 7 模块时 135；补齐全量后 177）→ 0；适配后 replay 仍逐字节等于 golden” |
| README.md:24 | 上游可自动覆盖率：**13%**（2076 文件 / 400,718 行中，87% 直接耦合 Android 框架） | 标注口径：“旧脚本 3 个 java root = 2076 / 400,718；CLI 全仓 = 2108 / 404,343；两者均 13.1%（耦合 86.9%）” |
| README.md:60 | `│ ⑦ build-hap          构建 + 签名` | 改成“构建（未配置 signingConfig 时产出 unsigned HAP）” |
| README.md:72 | `apk2hap-cli/cases/              已验证案例的可复现记录` | 改成“apk2hap-cli/cases/ 案例记录（当前缺 ts/ 快照，补齐后可逐字节复现）” |
| README.md:86 | `--actual actual.json` | 改成 `--actual apk2hap-cli/cases/legado/actual.json` |
| README.md:119 | “adapt-arkts codemod（收益最大，135 处错误可自动修）” | “177 处（7 个入口可达模块内 135，另 42 处分布在 8 个从未检查的文件里）” |
| HANDOFF.md:38 | Kotlin 闭包：21 文件 / 约 2,900 行 | Kotlin 闭包：22 文件 / 2,898 行（另 harness Main.kt 199 行） |
| HANDOFF.md:60 | “43 个 XxxOptions + 41 个 XxxPatch + 9 组类型改名 + 9 处 as const” | “43 Options + 41 Patch + **9 组**类型改名（8 个 XxxValue type + 1 个 ...Value interface）+ 9 处 as const”；并注明另 1 条 globalThis WARN 不计入 177 |
| HANDOFF.md §7 环境依赖 | 只有 Node/SDK/hvigor | 增加：golden 重生成需要 **kotlinc 2.4.21 + JDK 27**；证据工程路径见 §7 表 |
| apk2hap-cli/rules/arkts-restrictions.md:14-15 | “全量可达时 **177 个错误**” | “全量可达时 177 个**硬错误** + 1 条 WARN 级 `arkts-no-globalthis`（共 178 条诊断）” |
| apk2hap-cli/rules/arkts-restrictions.md:19-23 | 67 + 42 + 41 + 16 + 8 + 1 + 1 + 1 = 177 的表 | 改成实测直方图：177 构建 = 98/50/18/9/1/1/1（+1 WARN）；135 构建 = 67/42/16/8/1/1/1（+1 WARN）。41 是 copy-patch 调用点，不是规则计数 |
| apk2hap-cli/rules/arkts-restrictions.md:5-7 | 22 模块入口只引到 7 个 | 保留，但补一句“当前 arkts-check 工程入口已 import Probe，普通构建即全量；135 是**未接 Probe 的适配前状态**” |
| apk2hap-cli/cases/legado/README.md:7 | Kotlin 源（依赖闭包）：21 文件 / 约 2,900 行 | Kotlin 源（依赖闭包）：22 文件 / 2,898 行（另 Main.kt harness 199 行） |
| apk2hap-cli/cases/legado/README.md:20-24 | `kotlinc src -d out` / `kotlin -cp out …Main > golden.json` | 写清 cwd 与证据来源（`.refs/pag-exp`）；或把 Kotlin 闭包也放进 `apk2hap-cli/cases/legado/kotlin/` |
| apk2hap-cli/cases/legado/README.md:27 | “语义转写 → `replay.ts` 用同一批场景重放” | “先补 `apk2hap-cli/cases/legado/ts/`（22 个 baseline TS，4,925 行）再运行；否则报 ERR_MODULE_NOT_FOUND” |
| apk2hap-cli/skills/arkts-port/SKILL.md | 若终稿仍写 “2,900 行 → 100% 保真” | 改成“2,898 行（22 文件）→ 100%”；135/177 的表述按上表加“适配前/适配后”限定 |

> 说明：`apk2hap-cli/skills/arkts-port/SKILL.md` 在我复核期间正被并行修改（mtime 18:17），阶段 A 不对其内容做 PASS/FAIL；阶段 B 以 Lead 确认的终稿再核。

---

## 9. 阶段 B 状态

- **未开始**（按任务卡等 Lead 通知）。复核期间已观察到并行产物出现（`apk2hap-cli/cli/adapt-arkts.ts`、`apk2hap-cli/cli/port.ts`、`docs/tooling-backlog.md`、`apk2hap-cli/tests/port.test.ts`），但未读取、未运行、未评价。
- 阶段 B 将按任务卡执行：干净副本跑单测与真语料；读 codemod 完整 diff 判断“只做类型层修改 / 幂等 / residual 诚实”；closure 静默漏文件；port 停/续/报告；skill 命令可执行性。每条 finding 带严重级/证据/建议，交付物给 PASS/FAIL/CONDITIONAL。

---

## 附录 A：复跑命令（可直接复制）

```bash
export LEGADO=/mnt/d/Project/legado-with-MD3
export SDK=$LEGADO/.ohos-sdk/linux
export HVIGOR=$LEGADO/.ohos-tools/node_modules
cd /mnt/d/Project/arkts-port
mkdir -p out/review

# 1) 分诊
node cli/analyze-coupling.ts --root $LEGADO --lang jvm --json
node cli/analyze-coupling.ts --list-langs

# 2) 保真度
node cli/verify-fidelity.ts --golden cases/legado/golden.json --actual cases/legado/actual.json

# 3) 干净副本（不改 .refs 原件）
rm -rf out/review/arkts-check
cp -a $LEGADO/.refs/arkts-check out/review/arkts-check
rm -rf out/review/arkts-check/{build,.hvigor,.arkts-lint.log}
node cli/lint-arkts.ts --project out/review/arkts-check --sdk $SDK --hvigor $HVIGOR
node cli/reachability-probe.ts --project out/review/arkts-check --sdk $SDK --hvigor $HVIGOR
node cli/build-hap.ts --project out/review/arkts-check --sdk $SDK --hvigor $HVIGOR

# 4) 重建“适配前”177：把 baseline 22 个 .ts 放进 parity/*.ets（仅去掉相对 import 的 .ts 后缀）
rm -rf out/review/arkts-baseline
cp -a out/review/arkts-check out/review/arkts-baseline
rm -rf out/review/arkts-baseline/{build,.hvigor,.arkts-lint.log}
node - <<'EOF'
const fs=require('fs'), path=require('path');
const BASE='/mnt/d/Project/legado-with-MD3/.refs/arkts-adapt-baseline';
const DEST='/mnt/d/Project/arkts-port/out/review/arkts-baseline/entry/src/main/ets/parity';
function walk(d,rel=''){for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=path.join(d,e.name),r=rel?rel+'/'+e.name:e.name;if(e.isDirectory())walk(p,r);else if(e.name.endsWith('.ts')){let t=fs.readFileSync(p,'utf8');t=t.replace(/(from\s+['"][^'"]+)\.ts(['"])/g,'$1$2');const out=path.join(DEST,r.replace(/\.ts$/,'.ets'));fs.mkdirSync(path.dirname(out),{recursive:true});fs.writeFileSync(out,t);}}}
walk(BASE);
EOF
node cli/lint-arkts.ts --project out/review/arkts-baseline --sdk $SDK --hvigor $HVIGOR   # 期望 177

# 5) 重建“入口 7 模块”135：在 arkts-baseline 的 Index.ets 里删掉 parityProbeModuleCount import/调用
cp -a out/review/arkts-baseline out/review/arkts-reach135
rm -rf out/review/arkts-reach135/{build,.hvigor,.arkts-lint.log}
# 删掉 Index.ets 里的 probe import 与 parityProbe() 方法后：
node cli/lint-arkts.ts --project out/review/arkts-reach135 --sdk $SDK --hvigor $HVIGOR    # 期望 135

# 6) Kotlin golden 逐字节重建
rm -rf out/review/kotlin-src out/review/kotlin-out && mkdir -p out/review/kotlin-src out/review/kotlin-out
cp -a $LEGADO/.refs/pag-exp/src/{layout,model,style} $LEGADO/.refs/pag-exp/src/Main.kt out/review/kotlin-src/
kotlinc out/review/kotlin-src -d out/review/kotlin-out
kotlin -cp out/review/kotlin-out io.legado.app.feature.reader.core.layout.Main > out/review/kotlin-golden.json
cmp out/review/kotlin-golden.json cases/legado/golden.json && echo IDENTICAL

# 7) cases 补 ts/ 后逐字节重建 actual
rm -rf out/review/case-run && mkdir -p out/review/case-run
cp -a $LEGADO/.refs/arkts-adapt-baseline out/review/case-run/ts
cp cases/legado/replay.ts out/review/case-run/replay.ts
echo '{"type":"module"}' > out/review/case-run/package.json
(cd out/review/case-run && node replay.ts > actual.json)
cmp out/review/case-run/actual.json cases/legado/actual.json && echo IDENTICAL
```

## 附录 B：证据指纹（sha256）

| 对象 | sha256 |
|---|---|
| `apk2hap-cli/cases/legado/golden.json`（= Kotlin 重生成产物） | `6bd4d649389203c38ec5d9cd158442af5cb31812cb3becb9987a02df311e77c7` |
| `apk2hap-cli/cases/legado/actual.json`（= baseline replay / adapted replay / 补 ts 后 replay） | `a435fbf086748c8b8711f35865909776c9d0a72b130fda7997bcab811854ec34` |
| baseline TS 22 文件聚合 | `6bcbeebd9a527a6475bbd29e6d27184a1a6fcc8c247771d77a28ead387b5e120` |
| adapted TS 22 文件聚合 | `5f1c619723896bf378df6fd3414cd6203da6e44e39305ecb050d90640f5798c6` |
| parity ETS 22 文件聚合 | `f5da45235b6bfcd139b471411895775010a39a7032de5adb4503e5c01da878a3` |
| Kotlin 源 23 文件聚合 | `05d1c13a5cc710158a6909231d4ded806408025f2d72b3642bb2d412ab4201da` |
| `apk2hap-cli/templates/kotlin-harness/Main.example.kt`（= `.refs/pag-exp/src/Main.kt`） | `e3ce37a44f663789fa2de33d4835cb44a0838a2d5248453f4034ef230a47db6a` |

> 本次复核的临时产物都在 `out/review/`（已被 `.gitignore` 忽略），包括 `arkts-check`/`arkts-baseline`/`arkts-reach135` 副本与各次 lint/probe/build 日志。

---

# 阶段 B-1：`apk2hap-cli/cli/port.ts` + `apk2hap-cli/cli/doctor.ts` 独立复核

- 复核时间：2026-11-09 18:26–18:46 +08:00
- 被复核版本（复核期间未变，sha256 前 12 位）：
  - `apk2hap-cli/cli/port.ts` `4965ffee4706`，`apk2hap-cli/tests/port.test.ts` `163f4a594982`
  - `apk2hap-cli/cli/doctor.ts` `f1198a6b6fd3`，`apk2hap-cli/tests/doctor.test.ts` `8ddc0347626f`
- 方法：完整读实现 + `node --test` + 真语料/真工具链命令 + 构造用例（全部在 `out/review/`）；不修改被复核文件，不写仓库外，不做 git 写。
- 环境在复核期间并行变动（task-6 hardening、`apk2hap-cli/cases/legado/ts` staging），跨工具结论按当时子工具哈希标注，见 §B1.6。

## B1.0 交付物结论

| 交付物 | 结论 | 一句话 |
|---|---|---|
| `apk2hap-cli/cli/port.ts` | **CONDITIONAL** | 单测、真实链路、报告字段、日志、确定性均成立；但 replay 输出解析有 2 条可复现错误路径，adapt 残留 7 处仍报 PASS；FAIL 摘要会显示「100%」。 |
| `apk2hap-cli/tests/port.test.ts` | **PASS** | 14/14 通过，契约要求的 SKIP/失败即停/--continue/报告字段全覆盖；P2 缺口：没有 replay 用例，且把「exit 0 + residual 1」断言成 PASS。 |
| `apk2hap-cli/cli/doctor.ts` | **CONDITIONAL** | legado 全 PASS、验收 A/B/C、FAIL 可操作性、确定性均通过；但存在 3 类假 PASS（空 deviceTypes、空版本号、缺 module.json5）和 1 类假 WARN（deviceTypes 非数组）。 |
| `apk2hap-cli/tests/doctor.test.ts` | **PASS** | 15/15 通过，覆盖 A/B/C；P2 缺口：未覆盖空值/缺 module.json5/非数组 deviceTypes。 |

总判定：**CONDITIONAL**——核心路径达标，但 port 不能作为唯一门禁、doctor 不能作为最终环境结论；下列 P1 修复后可转 PASS。

## B1.1 `apk2hap-cli/cli/port.ts`

### 单测

    node --test apk2hap-cli/tests/port.test.ts
    # tests 14 / pass 14 / fail 0（exit 0）
    node --test apk2hap-cli/tests/port.test.ts apk2hap-cli/tests/doctor.test.ts
    # tests 29 / pass 29 / fail 0（exit 0）

- 覆盖：--help、用法 exit 2、缺前置 SKIP、失败即停、--continue、报告字段、全链 6 工具参数/env 映射、--stages 固定顺序、--timeout、--adapt-src、扫描 0 文件、--actual、--no-ets/--mode。
- 缺口见 B1-P2-6。

### 真实命令（全部真实子工具，非 mock）

    # 验收命令（apk2hap-cli/cases/legado/ts 已 staged 后；18:27 首次运行时未 staged，走 actual.json 回退）
    node apk2hap-cli/cli/port.ts --case apk2hap-cli/cases/legado --stages fidelity \
      --logs out/review/b1-logs-fid-latest --report out/review/b1-port-fid-latest.json
    # PASS  fidelity  保真度 100%（62/62 页），场景全等 16/16，actual=replay.ts  0.16s
    # 结果：PASS（PASS 1 / FAIL 0 / SKIP 0）

    # adapt
    node apk2hap-cli/cli/port.ts --src /mnt/d/Project/legado-with-MD3/.refs/arkts-adapt-baseline \
      --adapted out/review/b1-adapted --stages adapt \
      --logs out/review/b1-adapt-logs --report out/review/b1-port-adapt.json
    # PASS  adapt  扫描 22 文件，改动 22 文件，残留 7 处

    # lint / reach / build
    node apk2hap-cli/cli/port.ts --project out/review/arkts-check --stages lint,reach,build \
      --sdk /mnt/d/Project/legado-with-MD3/.ohos-sdk/linux \
      --hvigor /mnt/d/Project/legado-with-MD3/.ohos-tools/node_modules \
      --logs out/review/b1-logs-chain2 --report out/review/b1-chain2.json
    # PASS  lint   ArkTS 错误 0
    # PASS  reach  探针模块 45，ArkTS 错误 0
    # PASS  build  BUILD SUCCESSFUL
    # 结果：PASS（PASS 3 / FAIL 0 / SKIP 0）

- 逐阶段 metrics 与子工具输出/报告一致：fidelity 62/62、16/16；adapt 22/22/7（与 adapt-report.json 的 summary 完全相同）；lint 0；reach 45/0；build BUILD SUCCESSFUL。
- 18:27 未 staged ts/ 时，同一 fidelity 命令输出 保真度 100% ... actual=case/actual.json（replay 失败已回退），日志记录了 replay 的 ERR_MODULE_NOT_FOUND 与回退；回退是显式可见的，这一点诚实。

### 报告 / 日志 / 退出码

- 报告字段齐全：stages[].name/status/exitCode/durationMs/summary/logPath(+metrics)、pass、counts、requested/stoppedEarly/remaining；--json stdout 与报告文件完全相等（实测 json stdout equals file: true）。
- 日志默认 out/logs/<stage>.log；每份日志有 # 状态 / # 命令 / # cwd / # 退出码 / # 耗时 / # notes，然后原文落子工具输出；SKIP 也落盘（# 命令: 未执行 + 原因）。
- 退出码实测：PASS=0；FAIL=1；SKIP=1（INCOMPLETE，不冒充 PASS）；用法错误=2。
- 确定性/幂等（改用同一 --logs/--report 路径两次）：
  - fidelity 两次：去掉 durationMs 后 JSON 完全相同；日志去掉 # 耗时 行后完全相同；duration 149ms vs 150ms；日志只有 1 个阶段段（覆盖写，不追加）。
  - lint/reach/build 两次：状态/摘要/顺序完全相同（去掉 durationMs 后相等）。
- 人类摘要短（3–5 行，≤30 行要求满足）；--json 不混人类摘要。

### B1-P1-1 replay 输出把 stdout+stderr 混在一起写盘/解析（可复现的假 SKIP 或假 FAIL）

- 证据 1（假 SKIP）：构造 out/review/b1-case-node-warn：replay.ts 带 import（触发 Node 的 MODULE_TYPELESS_PACKAGE_JSON 警告，stderr 带方括号）：

      (cd out/review/b1-case-node-warn && node replay.ts)
      # exit 0；stdout 是合法 JSON；stderr 是 Node warning（含 [MODULE_TYPELESS_PACKAGE_JSON]）
      node apk2hap-cli/cli/port.ts --case out/review/b1-case-node-warn --stages fidelity \
        --logs out/review/b1-logs-node-warn --report out/review/b1-port-node-warn.json
      # exit 1
      # SKIP  fidelity  无可用 actual：replay.ts 重放失败，且缺少 .../actual.json
      # log: 重放 replay.ts 失败（输出不是合法 JSON），回退 .../actual.json

  replay 明明 exit 0 且 stdout 合法，port 却判失败；日志还声称“回退 actual.json”（实际没有该文件，也没有回退）。根因：runChild 把 stdout+stderr 合成 run.output，parseJsonValue 用「第一个 {/[ 到最后一个 }/]」切片，warning 里的 [...] 被算进最后一个括号，切片不再是合法 JSON。
- 证据 2（假 FAIL）：构造同目录但 warning 不带方括号（console.error('WARN: ...')）：

      node apk2hap-cli/cli/port.ts --case out/review/b1-case-replay-warn --stages fidelity ...
      # exit 1；FAIL fidelity 保真度未达标：verify-fidelity: --actual 不是合法 JSON：.../fidelity-replay.json [exit 2]
      # fidelity-replay.json 内容：合法 JSON 后跟一行 WARN: replay progress log that is not JSON

  这次 JSON 切片成功，但 port.ts:599 把原始组合输出写进 replayOut，verify-fidelity 读整文件 JSON.parse 失败。
- 影响：--case 支持仓库外案例；外部 replay.ts 只要向 stderr 打一行日志/Node 警告，就会得到假 SKIP/假 FAIL（若 case 还有 actual.json，则静默回退到旧数据并可能 PASS）。
- 建议（小改动）：ChildRun 分开保存 stdout/stderr；replay 只用 stdout 解析并写 replayOut（或写 JSON.stringify(replayed)）；失败摘要把 replay stderr 落日志；补 replay 成功 + stderr warning 的测试。

### B1-P1-2 adapt 残留 7 处仍报 PASS，port 的 exit 3 分支不可达

- 证据（真实命令，见上）：

      PASS  adapt     扫描 22 文件，改动 22 文件，残留 7 处
      # adapt-report.json summary: {filesScanned:22, filesChanged:22, residuals:7}
      # residuals codes: inline-object-type 4, as-unknown 1, globalThis 1, indexed-type-access 1

  apk2hap-cli/cli/port.ts 没有向 adapt-arkts 传 --fail-on-residual（grep -n 'fail-on-residual' apk2hap-cli/cli/port.ts → 无），而 adapt-arkts 的契约是「0 = 成功（有 residual 也是 0）；3 = --fail-on-residual 且存在 residual」。于是 port.ts:560 的 run.exitCode === 3 分支永远不会命中，port 只能打印“残留 N 处”却给 PASS。
- 影响：作为门禁编排器，pass=true + metrics.residuals=7 自相矛盾；依赖 report.pass 的 CI 会把“还需人工处理”的适配当成功。注意这不是 adapt-arkts 违约（它文档写明默认 0），而是 port 选择不启用严格模式、也未把 residual>0 纳入自身判定。
- 建议（Lead 决策）：port 默认给 adapt 传 --fail-on-residual（或新增 --adapt-strict 且默认 on），或者至少在 residuals > 0 时把 status 降为 FAIL；二者都需补/改测试（现有 sandbox 用例把 exit 0+residual 1 断言为 PASS，见 B1-P2-6）。

### B1-P2-1 fidelity FAIL 的一行摘要显示「保真度 100%」

- 证据（缺 1 个场景的 case）：

      node apk2hap-cli/cli/port.ts --case out/review/b1-case-missing --stages fidelity \
        --logs out/review/b1-logs-missing-latest --report out/review/b1-port-missing-latest.json
      # FAIL  fidelity  保真度 100%（60/60 页），场景全等 15/16，actual=case/actual.json  [exit 1]
      # metrics: fidelityPct=100, sameItems=60, totalItems=60（没有 missingScenarios）

  子工具当前输出已含 missingScenarios:1, pass:false，但 port 只读 fidelityPct/sameItems/totalItems，没读 missingScenarios/pass。
- 影响：状态/退出码是 FAIL（没有假绿），但运维扫一行摘要会看到“保真度 100%”；metrics.fidelityPct=100 也可能被报表消费成成功。
- 建议：FAIL 分支优先用「未达标：缺 N 个场景 / 15/16」并附 failureDetail；metrics 增加 missingScenarios、gatePass；当 sameScenarios !== totalScenarios 时 summary 不得以 100% 开头。

### B1-P2-2 门禁 PASS 但 lint 日志里仍有 arkts-no-globalthis（继承 Stage A P1-2）

- 证据（当前 lint 版本 b8be9cffaec5）：

      node apk2hap-cli/cli/lint-arkts.ts --project out/review/globalthis-test ...   # exit 0, ArkTS 错误数: 0, 门禁 PASS
      node apk2hap-cli/cli/port.ts --project out/review/globalthis-test --stages lint ...
      # PASS  lint  ArkTS 错误 0   exit 0
      # out/review/globalthis-test/.arkts-lint.log:
      # "globalThis" is not supported (arkts-no-globalthis)

- 影响：Stage A 的 P1-2 仍未修；port 以子工具退出码为准（契约如此），所以无法拦住 WARN 级规则。作为编排器，port 至少应在 status=PASS 且日志出现 (arkts-no-*) 时给出告警/降级。
- 建议：先修 lint/probe（task-6 收口），port 增加防御性检查（解析 (arkts-...) 计数，>0 时 summary 附“规则告警 N”，可选择 FAIL）；这一条与 B-2 的 hardening 复核联动。

### B1-P2-3 解析脆弱点（不止 replay）

- parseJsonValue 对整段输出做「首个 {/[ … 最后 }/]」切片，没有 schema 校验；任何 stderr/日志里的括号都会破坏（B1-P1-1 已实证）。
- lint/reach 的数字摘要靠中文标签正则（ArkTS 错误数:、探针模块数:）；子工具改文案/加前缀时，status 仍由 exit code 决定，但 summary/metrics 会静默变成“未解析到摘要”或 0，报表不可信。
- port 不校验子工具 JSON 的自洽字段（如 verify-fidelity 的 pass 与 fidelityPct）；子工具若 exit 0 但 pass:false（未来回归），port 会 PASS。建议至少读 pass/missingScenarios 并在不一致时 FAIL。
- errorLine 用 /ERROR|FAILED|错误|失败/ 找第一条，可能命中无关告警行而非真正根因；P3。

### B1-P2-6 测试缺口（replay / 解析）

- apk2hap-cli/tests/port.test.ts 14/14 通过且覆盖 task-3 必测项；但没有 replay 用例（grep replay 仅 line 308 的允许值），也没有 stderr 混入 stdout 的用例；sandbox 的 adapt 用例把 residuals:1 + exit 0 断言为 PASS（apk2hap-cli/tests/port.test.ts:83、382），固化了 B1-P1-2 的语义。
- apk2hap-cli/tests/doctor.test.ts 15/15 通过，但没有空 deviceTypes/空版本字段/缺 module.json5/deviceTypes 非数组用例，所以 B1-P1-3/P1-4/P2-4/P2-5 未被保护。
- 建议：补上述用例；port 的 replay 测试至少覆盖“stdout 正常 + stderr warning”。

### B1-P3（port）

- 契约文字写「只有 FAIL 才 exit 1」，实现把 SKIP 也算 1（buildReport 的 pass = fail===0 && skip===0 && pass>0）。实现更安全、docstring/usage 已写明，但任务契约文本需同步；否则会被当成违约（本报告按实现为准，记 CONDITIONAL 而非 FAIL）。
- --timeout 的失败摘要写「阶段超时（--timeout 1543ms 级别）」，1543 是实际耗时，不是配置的超时值；改成打印 ctx.timeoutMs。
- replay 失败日志固定写「回退 <case>/actual.json」，即使该文件不存在（B1-P1-1 证据里就是这样）；应区分“将回退”/“无 actual 可回退”。
- 不清理 --logs 目录：若本次在 lint 前停止，上次运行留下的 lint.log 仍在，可能被误读为本次结果；建议开始时删除/清空 <stage>.log 或加 run id。
- 日志含绝对 cwd 与耗时，跨机器不能逐字节复跑；报告去掉 durationMs 后可复跑（已实测）。

## B1.2 `apk2hap-cli/cli/doctor.ts`

### 单测与真实环境

    node --test apk2hap-cli/tests/doctor.test.ts
    # tests 15 / pass 15 / fail 0（exit 0）

    node apk2hap-cli/cli/doctor.ts --project /mnt/d/Project/legado-with-MD3/.refs/arkts-check \
      --sdk /mnt/d/Project/legado-with-MD3/.ohos-sdk/linux \
      --hvigor /mnt/d/Project/legado-with-MD3/.ohos-tools/node_modules \
      --case apk2hap-cli/cases/legado --report out/review/b1-doctor.json
    # exit 0；13 项全 PASS；人类输出 14 行（≤15）
    # 环境: OK（PASS 13 / WARN 0）

- 报告字段：ok/counts/checks[{id,title,status,message,fix,anchor}]/inputs/env；--json stdout 与 --report 文件逐字节相同。
- 确定性：同参数两次运行，报告与 stdout 的 sha256 完全相同（152b9590…），无时间戳/顺序抖动。
- 人工错误实测（全部在 out/review/doctor-bad 副本上）：
  - compileSdkVersion: 26（数字）→ FAIL sdk-version 'compileSdkVersion=26（必须是字符串）'，fix 给出 "26.0.0" 与 00306042，锚点 apk2hap-cli/rules/pitfalls.md#构建工具链linux-无-deveco；
  - deviceTypes: ["phone"] → FAIL 并给 default/tablet/2in1/tv/wearable/liteWearable；
  - 假 SDK 缺 native → FAIL sdk 26.0.0 下缺子目录：native（现有 ets, js, toolchains, previewer）；
  - NODE_HOME=/nonexistent-node-home → FAIL 并给可操作修法；
  - --project 不存在 → build-profile FAIL，其余 WARN（不崩）。
- 结论：FAIL 可操作（每项有一句话修法 + rules 锚点）；legado 环境全 PASS；确定性/报告字段/退出码均达标。

### B1-P1-3 空 deviceTypes: [] 被记为 PASS，环境 OK，但构建立即失败

- 证据：

      # out/review/doctor-bad：module.json5 deviceTypes: []
      node apk2hap-cli/cli/doctor.ts --project out/review/doctor-bad --sdk $SDK --hvigor $HV --json
      # exit 0；ok=true；counts pass=11 warn=0 fail=0
      # device-types: PASS, message "entry: []"
      # 但对同一工程跑构建：
      node apk2hap-cli/cli/lint-arkts.ts --project out/review/b1-build-empty-dt ...
      # exit 1；Error Message: The device type defined for the module entry is empty ...

- 影响：doctor 的首要目的就是避免“环境错一次烧 3-6 万”，这是直接假 PASS：ok=true 后构建立刻失败。
- 建议：空数组/空 set 判 FAIL（提示至少写 "default"）；补单测。

### B1-P1-4 空字符串版本号被记为 PASS，构建失败

- 证据：

      # fixture A：compileSdkVersion: ""
      node apk2hap-cli/cli/doctor.ts ... --json
      # exit 0；sdk-version: PASS，message 'compileSdkVersion=""（字符串）'
      node apk2hap-cli/cli/lint-arkts.ts --project out/review/b1-build-empty-ver ...
      # exit 1；Error Message: Please configure compileSdkVersion in the product

      # fixture B：compile 合法，compatibleSdkVersion/targetSdkVersion 为 ""
      node apk2hap-cli/cli/doctor.ts ...
      # exit 0；sdk-version: PASS（只报告 compile）
      node apk2hap-cli/cli/lint-arkts.ts --project out/review/doctor-empty-opt ...
      # exit 1；Please configure compatibleSdkVersion in the product

- 影响：只校验 typeof value === 'string'，空串也算合法；对两个必填字段（compatible/target）也不做存在性/非空检查。
- 建议：三个版本字段都要求非空字符串；compileSdkVersion 必填；错误消息直接指向字段；补单测。

### B1-P2-4 缺 entry/src/main/module.json5 只 WARN + exit 0，构建失败

- 证据：

      node apk2hap-cli/cli/doctor.ts --project out/review/doctor-nomodule --sdk $SDK --hvigor $HV --json
      # exit 0；ok=true；device-types: WARN '没有找到 */src/main/module.json5，跳过 deviceTypes 检查'
      node apk2hap-cli/cli/lint-arkts.ts --project out/review/doctor-nomodule ...
      # exit 1；Error Message: module.json5 file not found.

- 建议：--project 下找不到任何 module.json5 判 FAIL（不是 WARN）；或至少把“跳过 deviceTypes”标成 FAIL，因为无法证明工程可构建。

### B1-P2-5 deviceTypes 是字符串时只 WARN，且消息误报“未设置”

- 证据：deviceTypes: "default" → device-types: WARN, message 'entry 未设置 module.deviceTypes'，exit 0；同工程构建 Schema validate failed。
- 建议：非数组判 FAIL，消息改为“deviceTypes 必须是数组（当前是 string）”；补单测。

### B1-P3（doctor）

- 任务卡要求的 5 组检查全部实现；与 docs/tooling-backlog.md §5.2 的唯一实质差异是 backlog 提到 "NODE_PATH/NODE_HOME"，doctor 只检查 NODE_HOME（grep NODE_PATH apk2hap-cli/cli/doctor.ts 无命中）。端口/build 都由自己的 --hvigor 生成 NODE_PATH，影响低；建议要么在 backlog 删掉 NODE_PATH，要么在 doctor 加检查。
- device-types 只扫描工程根下一层的 <module>/src/main/module.json5；非标准/多级模块路径会得到 WARN，无法发现该模块 deviceTypes 的问题（P3 已知限制）。
- entry-page/ets-dir 硬编码 entry 与 pages/Index.ets；非标准布局会 FAIL，fix 让用户改 port --entry，但 doctor 自己没有 --entry，无法把这台环境检查通过（P3）。
- doctor 对 WARN 不阻断（契约允许），但上述 B1-P1-3/P1-4/P2-4 说明“WARN/空值”需要更严格，否则 false PASS。

## B1.3 与 docs/tooling-backlog.md §5.1/§5.2 对照

- §5.1 是 apk2hap-cli/cli/explain-errors.ts（task-6 的产物），不是 port 的契约；port 的契约在 task-3 卡。本 B-1 对 port 按 task-3 逐条对照，未把 §5.1 当 port 要求（Lead 消息里的 §5.1/§5.2 可能是笔误）。
- §5.2 是 doctor：SDK 五子目录、hvigor、build-profile/版本/OS/deviceTypes、case WARN、PASS/FAIL/WARN + 修法、退出码 0/1/2 均已实现；差异仅 NODE_PATH（P3）和“WARN 是否允许 exit 0”（task-7 明确允许，backlog 写“0 全 PASS”，以 task-7 为准）。

## B1.4 阶段 B-1 可确定的文档句子修改

| 位置 | 现文 | 建议 |
|---|---|---|
| 任务卡 task-3 退出码 | “退出码：全部通过 0；任一 FAIL 1；用法错误 2。” | 补“任一 SKIP 也返回 1（SKIP 不算通过）”，与 port.ts docstring/usage/行为一致 |
| docs/tooling-backlog.md §5.2 | “NODE_PATH/NODE_HOME” | 改为只列 NODE_HOME，或要求 doctor 增加 NODE_PATH 检查（二选一） |
| docs/tooling-backlog.md §5.2 | “退出码：0 全 PASS；1 有 FAIL” | 与 task-7 对齐：“0 = 无 FAIL（WARN 允许）” |
| apk2hap-cli/tests/port.test.ts 的 adapt 断言 | sandbox 用 residuals:1 + exit 0，断言 PASS | 若 port 改为 --fail-on-residual 默认，则该用例应改为 FAIL；同步修测试名/注释 |

> B-1 不改 docs/tooling-backlog.md/skills（不在我的写 scope）；这些句子留给 B-2 终稿或对应 owner。

## B1.5 建议修复优先级（B-1）

1. **P1** port replay：ChildRun 分开 stdout/stderr；replayOut 只写 stdout（或重新序列化）；补 replay+stderr 测试。
2. **P1** port adapt：默认启用 --fail-on-residual 或在 residual>0 时 FAIL；删除/接通 exit 3 死分支；同步测试。
3. **P1** doctor 空值：deviceTypes 空数组、版本字段空串/缺 compatible/target 必须 FAIL。
4. **P2** port fidelity FAIL 摘要/指标不得出现「100%」误导；增加 missingScenarios/gatePass。
5. **P2** doctor 缺 module.json5 应 FAIL；deviceTypes 非数组应 FAIL 且消息准确。
6. **P2** port 解析健壮性：JSON 只解析 stdout、校验子工具 pass 字段、中文标签变化时标注“未解析”而不是静默 0。
7. **P2** 测试补齐 replay、空值、缺 module、日志/报告写失败、--no-replay 等用例。
8. **P3** 清理/轮转日志、timeout 消息、回退消息、SKIP 契约文字。

## B1.6 环境漂移与复跑

- 被复核 4 个文件在复核期间哈希未变（见 B1.0）。
- 子工具在并行变动；B-1 最终测试时的哈希（前 12 位）：
  analyze-coupling 5fce1df44af3、verify-fidelity 505072f171e4、lint-arkts b8be9cffaec5、reachability-probe c2e0f80ccc4b、build-hap a1b2d145b48b、adapt-arkts cacd4dcfaaa8。
- 复核期间 apk2hap-cli/cases/legado/ts/ 出现并被 .gitignore:12 忽略（22 文件 / 4,925 行，带 .provenance.json，可用 apk2hap-cli/scripts/stage-case.mjs 重建）。因此：
  - 18:27 的 port fidelity 走 actual.json 回退；18:35 之后走 replay.ts 成功路径——B1.1 两个输出都保留说明，均来自真实命令；
  - Stage A 的「cases 不可自复现」在原仓库快照仍成立（ts 不入库），但本地 staging 后 replay 可跑；建议把 staging 步骤写进 README/SKILL（B-2 终稿）。
- Stage A 的 verify-fidelity P1-1（missing scenario 假通过）在复核期间已被 hardening 修复（当前 missingScenarios:1, pass:false, exit 1）；port 因此能正确 FAIL，但摘要仍误导（B1-P2-1）。
- Stage A 的 lint/probe P1-2（WARN 级 globalThis 不计错误）在最终测试版本仍存在（B1-P2-2 证据）。

### B-1 复跑命令汇总

    cd /mnt/d/Project/arkts-port
    node --test apk2hap-cli/tests/port.test.ts apk2hap-cli/tests/doctor.test.ts

    node apk2hap-cli/cli/port.ts --case apk2hap-cli/cases/legado --stages fidelity \
      --logs out/review/b1-logs-fid-latest --report out/review/b1-port-fid-latest.json
    node apk2hap-cli/cli/port.ts --src /mnt/d/Project/legado-with-MD3/.refs/arkts-adapt-baseline \
      --adapted out/review/b1-adapted --stages adapt \
      --logs out/review/b1-adapt-logs --report out/review/b1-port-adapt.json
    node apk2hap-cli/cli/port.ts --project out/review/arkts-check --stages lint,reach,build \
      --sdk /mnt/d/Project/legado-with-MD3/.ohos-sdk/linux \
      --hvigor /mnt/d/Project/legado-with-MD3/.ohos-tools/node_modules \
      --logs out/review/b1-logs-chain2 --report out/review/b1-chain2.json

    node apk2hap-cli/cli/doctor.ts --project /mnt/d/Project/legado-with-MD3/.refs/arkts-check \
      --sdk /mnt/d/Project/legado-with-MD3/.ohos-sdk/linux \
      --hvigor /mnt/d/Project/legado-with-MD3/.ohos-tools/node_modules \
      --case apk2hap-cli/cases/legado --report out/review/b1-doctor.json

    # 构造 replay bug 用例（详见 B1.1/B1-P1-1）
    node apk2hap-cli/cli/port.ts --case out/review/b1-case-node-warn --stages fidelity \
      --logs out/review/b1-logs-node-warn --report out/review/b1-port-node-warn.json
    node apk2hap-cli/cli/port.ts --case out/review/b1-case-replay-warn --stages fidelity \
      --logs out/review/b1-logs-replay-warn --report out/review/b1-port-replay-warn.json

---

# 阶段 B-2-1：adapt-arkts / extract-closure / gen-golden / stage-case 独立复核

- 复核时间：2026-11-09 18:47–19:08 +08:00
- 被复核版本（复核期间未变，sha256 前 12 位）：adapt-arkts.ts cacd4dcfaaa8 / apk2hap-cli/tests/adapt-arkts.test.ts 8f4a534cb000；extract-closure.ts e50068920079 / apk2hap-cli/tests/extract-closure.test.ts 5fdcca9d45de；gen-golden.ts bea1f6aa003e / apk2hap-cli/tests/gen-golden.test.ts db22914dbdd6；stage-case.mjs e81aedf759c5 / apk2hap-cli/tests/stage-case.test.ts ddf36f48a976；.gitignore aabd8be2656d。
- 方法：读实现与测试；在 out/review 用干净输出目录/真实语料/构造用例复跑；未修改被复核文件，未写仓库外。上游证据哈希复核前后不变：baseline TS 6bcbeebd…，pag-exp Kotlin 05d1c13a…。

## B2.0 交付物结论

| 交付物 | 结论 | 一句话 |
|---|---|---|
| apk2hap-cli/cli/adapt-arkts.ts | **FAIL** | 真实 22 文件语料通过（replay 62/62、probe 仅约定残留）；但规则 3 在合法输入上把值引用/对象 key 当类型改名，运行时 ReferenceError/import 失败 —— P0。 |
| apk2hap-cli/tests/adapt-arkts.test.ts | **PASS**（19/19） | 覆盖每类变换与 unsafe re-export；P2 缺口：没有 bare value / 对象 key 用例，未保护 P0。 |
| apk2hap-cli/cli/extract-closure.ts | **PASS** | 21 真值（21/2880 行）精确、boundary/manual 映射正确、internal unresolved=0、out 21 文件逐字节、确定性通过；P2：out 不清理/可指向 root 内、导出 API 缓存串工程。 |
| apk2hap-cli/tests/extract-closure.test.ts | **PASS**（14/14） | 覆盖真值/boundary/star/同包/out；P3 缺口：未测跨工程 API、out 清理、out-inside-root。 |
| apk2hap-cli/cli/gen-golden.ts | **CONDITIONAL** | 真 golden sha256 逐字节、exit 3/4/1、旧 golden 清理、报告字段全过；P1：--out 可指向 --src 内部并写入，违反“不写 --src”。 |
| apk2hap-cli/tests/gen-golden.test.ts | **PASS**（13/13） | A-E 按契约覆盖；P2 缺口：无 out-inside-src guard 测试。 |
| apk2hap-cli/scripts/stage-case.mjs | **PASS**（当前 scope） | 22/4925、replay md5 精确、--check 不信任 provenance、篡改/extra/missing、GPL(legado) 全过；P2：gitignore 只覆盖 apk2hap-cli/cases/legado/ts，新 case 默认 dest 不忽略。 |
| apk2hap-cli/tests/stage-case.test.ts | **PASS**（12/12） | 覆盖复制/校验/缺文件/--json/退出码；P3 缺口：无“新 case 默认 dest 未忽略”用例。 |
| .gitignore | **PASS**（legado） | 正确忽略 apk2hap-cli/cases/legado/ts/；P2 未覆盖 apk2hap-cli/cases/*/ts/。 |

总判定：**FAIL**（adapt 的 P0 是通用安全性缺陷）；extract/stage 当前验收 PASS，gen CONDITIONAL；修完 P0/P1 后可整体转 PASS。

## B2.1 apk2hap-cli/cli/adapt-arkts.ts

### 单测

    node --test apk2hap-cli/tests/adapt-arkts.test.ts
    # tests 19 / pass 19 / fail 0（exit 0）

### 真实语料复跑（PASS）

    node apk2hap-cli/cli/adapt-arkts.ts       --src /mnt/d/Project/legado-with-MD3/.refs/arkts-adapt-baseline       --out out/review/b21-adapt-ts --report out/review/b21-adapt-report.json --json
    # exit 0
    # summary {filesScanned:22, filesChanged:16, options:43, patches:41, renames:9, asConst:9, residuals:7}

- 语义回归：用 apk2hap-cli/cases/legado/replay.ts 重放 adapted 输出，actual.json sha256 a435fbf0… 与 apk2hap-cli/cases/legado/actual.json 完全相同；verify-fidelity 100%（62/62）、16/16。真实语料运行时未被改坏。
- --ets + ArkTS：adapted ETS 替换 arkts-check 副本 parity 后跑 reachability-probe → 45 模块，ArkTS 诊断 9（6 obj-literals-as-types / 1 aliases-by-index / 1 any-unknown / 1 globalThis WARN），与报告 7 个 residual 点一一对应，没有多出的 codemod 错误。
- 完整 diff：16 文件 / 117 hunks / 1,637 条增删行；全部是 inserted interface / Patch / Map、constructor/copy 签名、type alias/annotation、import、注释；对增删行做运行时 token 扫描（return/if/for/console/new/this/赋值调用）0 命中；export const 的 diff 只增加 : XMap，as const 只是删除。真实语料满足“只动类型层”。
- residual 诚实性：7 条 residual 的 snippet 与输出对应行真实 pattern 一致（globalThis/as unknown/inline object/indexed access），--fail-on-residual 返回 3；src 聚合哈希复核前后均为 6bcbeebd…，src 未被修改。

### B2-P0-1 规则 3 把值引用/对象 key 当类型改名，运行时被改坏

- 证据（自造合法 TS，两个文件）：

      // a.ts
      export type Tone = "red" | "blue";
      export const Tone = { RED: "red", BLUE: "blue" } as const;
      export const alias = Tone;
      console.log(alias.RED);

      // b.ts
      import { Tone } from "./a.ts";
      export const direct = Tone;
      console.log(direct.BLUE);

  运行 :

      node apk2hap-cli/cli/adapt-arkts.ts --src out/review/b21-adapt-adv/src --out out/review/b21-adapt-adv/out ...
      # exit 0；report.changes: a.ts type-rename/map-interface, b.ts type-ref；residuals: []
      # a.ts 输出：export const alias = ToneValue;
      # b.ts 输出：import { Tone, ToneValue } from "./a.ts"; export const direct = ToneValue;

  执行 adapted 文件 :

      node out/review/b21-adapt-adv/out/a.ts
      # ReferenceError: ToneValue is not defined
      node out/review/b21-adapt-adv/out/b.ts
      # SyntaxError: The requested module './a.ts' does not provide an export named 'ToneValue'

- 另一变体：export const literal = { Tone: 1 }; 被改成 { ToneValue: 1 }；interface Box { Tone: string } 的属性名也被改成 ToneValue。前者改变运行时对象形状，后者改变类型形状。
- 根因：classifyIdentifierRole（adapt-arkts.ts:768-777）把「不在 . 后、不是 typeof、不是声明关键字」的裸标识符默认当 type；planCrossFileRename 与同文件 Pass A 都据此改名。合同要求“值位置 X. 保持不变”，但只处理了成员访问，没处理裸值引用/属性 key；跨文件时还错误写入 type-ref 且 residuals=[]，残留报告也不诚实。
- 影响：真实 22 文件里没有触发（replay/probe 均过），但这是通用 codemod；任何 const alias = X、对象字面量 key、属性 key、函数实参等都会破坏运行时/类型。按 Lead 的“任何运行时语句变化标 P0”，判 P0。
- 缓解：diff-gate 对同一 fixture 能抓到 2 处 needs-review（exit 3），但 port 不在阶段链里跑 diff-gate；不能替代修 codemod。
- 建议：角色判定改成三态（type/value/ambiguous）；只有能证明是类型位置的才改名（类型注解、泛型实参、extends/implements、类型别名 body、as 右侧等）；裸标识符/属性 key/对象字面量 key 一律保守跳过该 pair 并写 crossfile-type-ref residual；补两个用例（同文件 const alias = X、跨文件 { X: 1 } / { X: string }）。修好后重跑真实语料 replay/probe。

### B2-P2-1 --out 不清理：旧文件会留在产物树并被下一次 run 扫到

- 证据：先正常 run 一次；再往 out 放 DO-NOT-DELETE.txt 与 stale.ts，重跑：

      node apk2hap-cli/cli/adapt-arkts.ts --src apk2hap-cli/tests/fixtures/adapt-arkts/options-basic/src --out out/review/b21-adapt-out ...
      # exit 0；ls out/review/b21-adapt-out: alpha.ts DO-NOT-DELETE.txt stale.ts
      # 以该 out 作 src 再跑：report.filesScanned=2（含 stale.ts），filesChanged=0

- 影响：--out 不是当前输入的快照；上游文件减少/重命名时旧产物继续存在，可能被后续打包/重放误用；幂等性本身没问题（对自身输出再跑 changes=0、字节相同）。
- 建议：默认清理本次输出路径集合之外的旧 .ts/.ets（或提供 --clean）；至少文档说明“out 可含上次残留”。现有 tests 未覆盖。

### B2-P2-2 测试缺口

- 19 个用例覆盖规则 1/2/3/4、--ets、幂等、确定性、报告结构、冲突，但没有值引用/对象 key/属性 key 用例，因此 B2-P0-1 全绿通过；pairs-unsafe 只覆盖 re-export 无法判定，不覆盖“看起来像类型但其实是值”的歧义。

## B2.2 apk2hap-cli/cli/extract-closure.ts

### 单测

    node --test apk2hap-cli/tests/extract-closure.test.ts
    # tests 14 / pass 14 / fail 0

### 真实语料（真值全过）

    node apk2hap-cli/cli/extract-closure.ts --root /mnt/d/Project/legado-with-MD3       --entry app/src/main/java/io/legado/app/feature/reader/core/layout/ReaderPaginator.kt       --out out/review/b21-closure --report out/review/b21-closure-report.json --json
    # exit 0；elapsed ~1.26s（<60s）
    # scannedFiles 2584；totals {files:22, loc:3696, include:21, coupled:1, includeLoc:2880}

- 21 真值：include 的 21 个路径与 pag-exp/src（去掉 Main.kt 与手工 ParagraphDecoration.kt）逐项相等；includeLoc 2880 = 这 21 个上游文件 wc -l 之和。缺失 0、多余 0。
- boundary：ReaderChapterBlockMeasurer.kt 作为 coupled 出现；manualExtractions 把 ReaderParagraphDecoration / ReaderParagraphDecorationKind 映射回该文件，neededBy=ReaderPaginator.kt；满足“手工抽取模块可映射来源”的要求。
- unresolved：8 条全部 kind=external（kotlin.math.max/min/abs/roundToInt），internal=0；没有内部可解析符号落入 unresolved。
- package 补全：packageComplete=true，vias 统计 same-package 7 / package-peer 20 / import 3 / entry 1；过包含在报告里可见（via/packageComplete），不是静默；--no-package-complete 输出 6 include / 14 条（对比 21 include），差值可解释为同包 peer，符合“诚实边界”。
- --out 逐字节：out 只有 21 个 include，21/21 与上游 Buffer.equals；无额外复制文件（污染前）。
- 确定性：同输入两次 --json 的 sha256 完全一致（ef32a501…），报告里无时间戳。

### B2-P2-3 --out 不清理（同 adapt）

- 证据：往 out 放 DO-NOT-DELETE.txt 与 stale.ts 后重跑，exit 0，两个文件仍在；报告 totals 不变，不会提示。产物树不是当前闭包快照，旧模块可能被后续编译/打包误用。
- 建议：同 adapt，提供清理/说明。

### B2-P2-4 --out 可以指向 --root 内部（只读边界缺口）

- 证据：

      node apk2hap-cli/cli/extract-closure.ts --root out/review/b21-cache/b --entry apk2hap-cli/src/A.kt         --out out/review/b21-cache/b/closure --json
      # exit 0；在工程根内创建了 closure/（复制 include .kt）
      ls out/review/b21-cache/b -> closure  src

  代码只拦 out===root 与 out 是 root 父目录（extract-closure.ts:1077-1081），没拦 out 在 root 内；对真实上游可能把产物写进源码树，下一次扫描还会看到这些文件。
- 建议：拒绝 out 位于 root 内（exit 2），与 adapt-arkts 的保护一致；补测试。

### B2-P2-5 导出 API 的 identCache 跨工程污染

- 证据（同进程调用导出函数）：A 工程 apk2hap-cli/src/A.kt 含 B()，apk2hap-cli/src/B.kt 定义 B；B 工程 apk2hap-cli/src/A.kt 不含 B 引用，apk2hap-cli/src/B.kt 定义 B。先 scanProject(A)+extractClosure(A)，再 scanProject(B)+extractClosure(B)（packageComplete:false）→ B include = apk2hap-cli/src/A.kt,apk2hap-cli/src/B.kt（期望只有 apk2hap-cli/src/A.kt）。
- identCache 是模块级 Map<rel, Set<string>>（extract-closure.ts:612-626），key 没有 root；B 复用了 A 的 identifiers。CLI 单进程单工程不受影响，导出 API/未来同进程多用例会被污染；tests 目前只 import stripCommentsAndStrings/countLines，未覆盖。
- 建议：cache key 改为 <root>NUL<rel> 或每次 scanProject 清空；加跨工程测试。

### B2-P3（extract）

- isInternalLike 用“前 3 段包名”判断 internal，理论上同前缀的外部包会被错误归 internal（本语料 internal=0，未触发）；可收紧为“包名确实在 index.packages 且符号可解析”。
- star import 展开 0 个被用符号时记 internal unresolved；对只有扩展函数的星导入可能误报。
- --out 复制异常未捕获；导出 API 的 identCache 还有内存增长。

## B2.3 apk2hap-cli/cli/gen-golden.ts

### 单测

    node --test apk2hap-cli/tests/gen-golden.test.ts
    # tests 13 / pass 13 / fail 0

### 真实验收（PASS）

    node apk2hap-cli/cli/gen-golden.ts --lang jvm       --src /mnt/d/Project/legado-with-MD3/.refs/pag-exp/src       --main /mnt/d/Project/legado-with-MD3/.refs/pag-exp/src/Main.kt       --out out/review/b21-gen-golden --logs out/review/b21-gen-logs       --json --report out/review/b21-gen-golden-report.json
    # exit 0；compile 8.8s / run 0.3s；stable true；runs 2
    # goldenSha256 6bd4d649389203c38ec5d9cd158442af5cb31812cb3becb9987a02df311e77c7
    # goldenBytes 38826；cmp 与 apk2hap-cli/cases/legado/golden.json 逐字节相同

- 报告字段齐全（ok/stage/package/mainClass/classesDir/goldenPath/runs/stable/compile/run/warnings/logPath/goldenSha256/goldenBytes/runDurations）；--json stdout 与 --report 文件 JSON 相等。
- 边界：exit 3（System.nanoTime 两次不同，不写 golden）；exit 4（不传 --main，复制骨架到 <out>/Main.kt，不生成 golden）；exit 1（语法错误，compile.exitCode=1，日志保留）；旧 golden 清理（提前放 STALE golden，编译失败后 golden 不存在）。

### B2-P1-1 --out 可指向 --src 内部并写入（违反“不写 --src”）

- 证据：

      node apk2hap-cli/cli/gen-golden.ts --lang jvm --src out/review/b21-golden-fixtures/ok         --main out/review/b21-golden-fixtures/ok/Main.kt         --out out/review/b21-golden-fixtures/ok/generated ...
      # exit 0；goldenPath out/review/b21-golden-fixtures/ok/generated/golden.json
      # classesDir .../ok/generated/classes
      find out/review/b21-golden-fixtures/ok -> generated/classes/golden.json 与 Main.kt 同级

  代码只清理/创建 out，但没有拒绝 out===src 或 out 在 src 内（gen-golden.ts:392-466）；--main 缺失时还会把骨架写进 src 里的 out。合同明确“不写 --src 目录”，这是 P1 契约违背。
- 建议：解析后若 outAbs===srcAbs 或 outAbs 在 srcAbs 内，failUsage exit 2；补一条测试；顺带把 --logs 在 src 内也警告。

### B2-P2-6 测试缺口

- 13 个用例覆盖用法/退出码/报告/缺 harness/稳定性，但没有 --out inside --src 拒绝用例，因此 B2-P1-1 未被保护。

## B2.4 apk2hap-cli/scripts/stage-case.mjs + .gitignore

### 单测

    node --test apk2hap-cli/tests/stage-case.test.ts
    # tests 12 / pass 12 / fail 0

### 真实复跑（核心全 PASS）

    node apk2hap-cli/scripts/stage-case.mjs --refs /mnt/d/Project/legado-with-MD3/.refs       --case out/review/b21-stage/case --json
    # {ok:true, files:22, loc:4925, mismatches:[]}

    (cd out/review/b21-stage/case && node replay.ts > replayed.json)
    md5sum out/review/b21-stage/case/replayed.json apk2hap-cli/cases/legado/actual.json
    # 两者都是 cd8e80e130f6687abbeffb3b67d2d8ad
    node apk2hap-cli/cli/verify-fidelity.ts --golden .../golden.json --actual .../replayed.json
    # 100%（62/62），16/16，PASS

- --check：一致 exit 0；篡改一个文件 → exit 1 kind:hash（expected/actual 都给出）；删文件 → kind:missing；managed 目录加 Extra.ts → kind:extra；dest 不存在 → kind:dest-missing。
- 不信任 provenance：只改 .provenance.json 的 sha256、文件不动 → check 仍 exit 0；直接删 provenance → check 仍 exit 0；篡改文件（provenance 保持原样）→ exit 1。即 check 以 refs 重算为准。
- staging 重建 managed 目录：先放 model/Stale.ts，restage 后消失；两次 stage 的树哈希相同（80bdc484…）。
- guards：dest 在 refs 内 exit 2；dest 等于 case exit 2；refs 不存在 exit 2。
- GPL：git check-ignore -v apk2hap-cli/cases/legado/ts/layout/ReaderPaginator.ts → .gitignore:12:apk2hap-cli/cases/legado/ts/；仓库 status 不出现这段 GPL 派生代码。

### B2-P2-7 .gitignore 只保护 apk2hap-cli/cases/legado/ts/，其它 case 的默认 dest 不忽略

- 证据：

      git check-ignore -v apk2hap-cli/cases/legado/ts/layout/X.ts
      # .gitignore:12:apk2hap-cli/cases/legado/ts/
      git check-ignore -v apk2hap-cli/cases/other/ts/layout/X.ts
      # 无输出；NOT IGNORED

  apk2hap-cli/scripts/stage-case.mjs 的 usage 写“默认 <case>/ts（该目录在 .gitignore 里，不入库）”，但实际只对 legado 成立；--case apk2hap-cli/cases/other 的默认 dest 未被忽略，staging 会把 GPL 派生代码放进可提交目录。当前 task-9 的 scope 只要求 legado，故核心 PASS；但这是未来新 case 的 GPL 风险。
- 建议：.gitignore 增加 apk2hap-cli/cases/*/ts/（或 apk2hap-cli/cases/**/ts/）；同时在人类输出里对“dest 未被 git 忽略”给 WARN；补一条测试：新 case 默认 dest 也必须被忽略。

### B2-P3（stage-case）

- 自定义 --dest 在 gitignore 之外时只写在 usage，不主动告警；GPL 风险由用户承担。
- --check 不扫描 layout/model/style 之外的目录（文档写明）；额外文件在 dest 根目录会被忽略，符合设计但需使用者知道。
- provenance.source 是绝对路径（同机确定性 OK）；跨机器/换 .refs 路径会变。

## B2.5 对阶段 A 口径的更正

- 阶段 A 曾写“9 组类型改名实际 8 组”，这是只数了 export type *Value。真实 adapted 输出有 9 组：8 个 export type *Value + 1 个 export interface ReaderInlineImagePlaceholderValue（对象类型别名转换）。HANDOFF 的“9 组”正确；本报告阶段 A 的 §0 摘要与 §4 表格已在 B-2-1 中更正。check2.mjs 的 RENAMES 列表只列 type，故显示 8。
- 其余阶段 A 结论（4,925 行/62 页/135/177/178/21 文件）保持不变。

## B2.6 建议修复优先级（B-2-1）

1. P0 adapt-arkts 规则 3 角色判定：值引用/对象 key/属性 key 不得改名；歧义跳 pair + residual；补测试；修后重跑真实 22 文件 replay/probe。
2. P1 gen-golden 拒绝 --out 在 --src 内（exit 2）；补测试。
3. P2 extract --out 不清理旧文件 + 拒绝 out 在 root 内；导出 API identCache 按 root 隔离。
4. P2 adapt --out 旧文件清理策略/文档。
5. P2 .gitignore 覆盖 apk2hap-cli/cases/*/ts/，或 stage-case 对未忽略 dest 告警。
6. P3 extract internal-like 判断收紧、out 复制异常处理；stage 自定义 dest 告警。

## B2.7 复跑命令汇总

    cd /mnt/d/Project/arkts-port
    node --test apk2hap-cli/tests/adapt-arkts.test.ts apk2hap-cli/tests/extract-closure.test.ts apk2hap-cli/tests/gen-golden.test.ts apk2hap-cli/tests/stage-case.test.ts
    # tests 58 / pass 58 / fail 0

    # adapt 真实语料 + replay / P0 构造用例 / --ets+probe 见 B2.1
    # extract 真值见 B2.2；gen-golden 真值见 B2.3；stage-case 见 B2.4

---

# 阶段 B-2-2：hardening / port/doctor 回归 / pack-context / diff-gate / docs-metrics / 文档终稿

- 复核时间：2026-11-09 19:05–19:25 +08:00
- 树已冻结；被复核文件哈希在本次复核期间未变。全仓 node --test **157/157 pass**（exit 0）。
- 方法：真实命令 + 干净副本 + 构造错误输入；不改其它文件，只写本报告。

## B2-2.0 交付物结论

| 交付物 | 结论 | 一句话 |
|---|---|---|
| apk2hap-cli/cli/port.ts + apk2hap-cli/tests/port.test.ts | **CONDITIONAL** | task-14 的 replay/adapt/fidelity 修复全部复现 PASS；但继承 lint 缓存的假 PASS（见 H-P1-1），port 第二次跑同一工程会 PASS。 |
| apk2hap-cli/cli/doctor.ts + apk2hap-cli/tests/doctor.test.ts | **PASS** | 空 deviceTypes/字符串/空版本/缺 module 全部 FAIL；legado 13 项 PASS；38/38 测试通过。 |
| apk2hap-cli/cli/analyze-coupling.ts | **PASS** | --help/未知参数 exit 0/2；不再误扫 cwd；真实 13.1% 口径。 |
| apk2hap-cli/cli/verify-fidelity.ts | **PASS** | MISSING 场景 FAIL（missingScenarios=1, pass=false）；port 摘要不再显示 100% 假象。 |
| apk2hap-cli/cli/lint-arkts.ts | **CONDITIONAL** | WARN 级 globalThis 在**干净首次**构建计入错误并 FAIL；但第二次跑同一工程因 hvigor UP-TO-DATE 变 PASS —— P1。 |
| apk2hap-cli/cli/reachability-probe.ts | **PASS** | WARN 级计入门禁；clean copy 两次均 FAIL（不缓存）；--help/未知 exit 0/2。 |
| apk2hap-cli/cli/build-hap.ts | **PASS** | --help/未知 exit 0/2；真实构建 BUILD SUCCESSFUL；--log 可用。 |
| apk2hap-cli/cli/explain-errors.ts | **PASS** | 178 条（177 有位置 + 1 条 file="?" 单列）；byRule 98/50/18/9/1/1/1；--help/未知 exit 0/2。 |
| apk2hap-cli/cli/pack-context.ts | **PASS** | 22 文件/2,898 行/21,244 B/5,591 token；确定性；1 分片 19,567 B 覆盖 22 文件；F32=0 与源一致。 |
| apk2hap-cli/cli/diff-gate.ts | **PASS** | codemod A/B 169 type-only/0 needs-review；人工适配 2 needs-review + exit 3；strict exit 1；确定性；能抓到 B-2-1 的 P0 fixture。 |
| apk2hap-cli/cli/docs-metrics.ts | **CONDITIONAL** | README/HANDOFF 20 声明 0 不一致、canonical 正确、确定性；但 check SKILL 误报 15%（阈值当覆盖声明），且 groupsHit 字段空。 |
| docs/SKILL 终稿 | **CONDITIONAL** | canonical 数字大体一致；但有 3 处与实现/实际不符（见 H-P2-1..3）。 |
| package.json scripts | **PASS** | 16 个 script，目标文件全部存在；npm run doctor/port -- --help exit 0。 |

总判定：**不建议发布（NOT READY）**。两个阻塞项：B-2-1 的 adapt P0（运行时类型改名）、B-2-2 的 lint 缓存假 PASS（H-P1-1）。其余可发布级。

## B2-2.1 port 回归（task-14）

    node --test apk2hap-cli/tests/port.test.ts apk2hap-cli/tests/doctor.test.ts
    # tests 38 / pass 38 / fail 0

- replay 两种 stderr 回归均 PASS（不再 SKIP/假 FAIL）：

      node apk2hap-cli/cli/port.ts --case out/review/b1-case-node-warn --stages fidelity ...
      # PASS  fidelity 保真度 100%（1/1），actual=replay.ts
      node apk2hap-cli/cli/port.ts --case out/review/b1-case-replay-warn --stages fidelity ...
      # PASS 同样 1/1

- adapt 默认 strict：baseline 22 文件 → FAIL exit 3，摘要「适配有残留 7 处（exit 3，默认严格模式；修掉或加 --allow-residuals）」；加 --allow-residuals → PASS exit 0，摘要「残留 7 处已放行（--allow-residuals）；扫描 22 文件」。
- fidelity MISSING：FAIL exit 1，摘要「FAIL：缺失 1 场景（已匹配项逐项 100%）」，metrics 含 missingScenarios=1；不再出现裸「保真度 100%」。
- 干净真实链路（fidelity + lint + reach + build，adapted 0 残留）全部 PASS：

      PASS fidelity 62/62 16/16 actual=replay.ts
      PASS lint ArkTS 错误 0
      PASS reach 探针模块 45，ArkTS 错误 0
      PASS build BUILD SUCCESSFUL
      # 结果 PASS（4/4）

- 但 port 继承 lint 缓存问题：同一 globalThis 工程第一次 port lint FAIL（ArkTS 错误 1（其中 WARN 级 1）），第二次 PASS（ArkTS 错误 0）。见 H-P1-1。

## B2-2.2 doctor fail-closed（task-14）

- legado 真实环境：ok=true，PASS 13 / WARN 0 / FAIL 0。
- 错误输入逐条 FAIL（exit 1，消息可操作）：

      空 deviceTypes []        -> FAIL「deviceTypes 为空：entry（构建会报 device type empty）」
      字符串 deviceTypes       -> FAIL「deviceTypes 必须是数组，实际不是：entry（string："default"）」
      compileSdkVersion ""     -> FAIL「default: compileSdkVersion 为空串（不能为空）」
      缺 module.json5          -> FAIL「没有找到 */src/main/module.json5（构建会报 module.json5 file not found）」

- 未再出现 B-1 的假 PASS。

## B2-2.3 hardening 五 CLI + explain-errors

- 15 个入口（14 个 cli + stage-case）全部 --help exit 0、未知参数 exit 2；analyze-coupling --help 不再扫描 cwd。
- verify-fidelity MISSING：direct pass=false、missingScenarios=1；port 正确 FAIL（见 B2-2.1）。
- lint 干净首次：globalThis fixture → ArkTS 错误 1 / 其中 WARN 级 1 / 门禁 FAIL；但第二次同一工程 → 0/PASS（H-P1-1）。
- reachability-probe 同一 fixture 两次均 FAIL（探针每次复制干净副本，不缓存），WARN 级计入。
- explain-errors 基线：

      node apk2hap-cli/cli/explain-errors.ts --log .refs/arkts-adapt-errors-with-full-reachability.json         --root .refs/arkts-adapt-baseline --report out/review/b22-errors.json
      # exit 0
      # 共 178 条，15 个文件 + 1 条无位置（file="?"）
      # byRule: 98 untyped / 50 obj-literals-as-types / 18 unique-names / 9 as-const /
      #          1 aliases / 1 any-unknown / 1 globalthis(WARN)

- --json/--report 可用；日志仍落盘；build-hap 真实 BUILD SUCCESSFUL；package scripts 16 个目标均存在。

## B2-2.4 pack-context / diff-gate / docs-metrics

### pack-context（PASS）

    node apk2hap-cli/cli/pack-context.ts --closure /mnt/d/Project/legado-with-MD3/.refs/pag-exp/src       --lang jvm --exclude Main.kt --out out/review/b22-context.md --json
    # exit 0；files 22；loc 2898；bytes 21244；estTokens 5591；signatures 149；f32 0

- 两次生成 sha256 相同（a131a095…）；--json 与 --report 相等。
- 分片：--max-bytes 20000 → 主文件 2,040 B 索引 + context-001.md 19,567 B；分片内 22 个文件头，覆盖全部文件；主文件清单完整。
- F32：源 Kotlin 中 0 个 // F32: 标记，包内单列「F32 标记（0 处）」；没有虚报。SKILL/README 的 21,244 B / 5,591 token 与实测一致。

### diff-gate（PASS）

    node apk2hap-cli/cli/diff-gate.ts --before .refs/arkts-adapt-baseline --after out/review/b21-adapt-ts --json
    # exit 0；typeOnly 169，importPath 0，needsReview 0
    node apk2hap-cli/cli/diff-gate.ts --before .refs/arkts-adapt-baseline --after out/review/b21-adapt-ets --json
    # exit 0；typeOnly 169，importPath 14，needsReview 0
    node apk2hap-cli/cli/diff-gate.ts --before .refs/arkts-adapt-baseline --after .refs/pag-exp/ts --json
    # exit 3；needsReview 2（ReaderPaginator 的计时器注入 / globalThis 改 runtime 两处）
    node apk2hap-cli/cli/diff-gate.ts ... --strict
    # exit 1

- 确定性两次 JSON sha256 相同（17f8bc33…）；cannot-pair fixture → cannotPair 1 + needsReview 1 + exit 3。
- 对 B-2-1 的 adapt P0 fixture：needsReview 2、exit 3 —— diff-gate 能标出运行时改动，但它是告警工具，不是语义证明，也没有接进 port 阶段链。

### docs-metrics（CONDITIONAL）

    node apk2hap-cli/cli/docs-metrics.ts --case apk2hap-cli/cases/legado --coverage out/review/b22-coverage.json --json
    # canonical：baseline 22/4925；adapted 22/5597；src 23/3097；module 22/2898；
    # errors 178=177 hard+1 warn；byCode 98/50/18/9/1/1/1；
    # codemod 43/41/9 as const/renamePairs 9/renamed type 8/value 9；
    # coverage 2108/404343/13.1%

    node apk2hap-cli/cli/docs-metrics.ts ... --check README.md,HANDOFF.md --json
    # exit 0；claims 20；mismatches []；linesScanned 232

- 两次 canonical JSON sha256 相同（af90885b…）；README/HANDOFF 20 声明 0 不一致，与 Lead 口径一致。
- 但 check apk2hap-cli/skills/arkts-port/SKILL.md → exit 1：line 7「覆盖率 <15% 不做自动转换」被当作 coverage 声明，expected 13.1 / actual 15；这是**策略阈值误报**，docs-metrics 无法区分“阈值”与“实测值”。另 groupsHit 在 claims 20 时仍为空（字段疑似 inert，P3）。

## B2-2.5 文档/SKILL 终稿核查（CONDITIONAL）

- **H-P2-1 README 第 128 行「doctor 缺失前置直接 exit 2」不成立**：doctor 无参数 / 缺 SDK 实测 exit 1（FAIL sdk/hvigor）。契约是“有 FAIL 则 1”，不是 2。该句还把“门禁 fail-closed”写成绝对结论，与 H-P1-1 冲突，建议改成“doctor 环境 FAIL exit 1；参数错误 exit 2”，并加“lint 需干净构建”限定，或修 lint。
- **H-P2-2 SKILL.md 第 88 行「apk2hap-cli/cases/*/ts/ 已在 .gitignore」不成立**：实际 .gitignore:12 只有 apk2hap-cli/cases/legado/ts/；git check-ignore apk2hap-cli/cases/other/ts 无输出。与 B2-P2-7 同源，建议改 .gitignore 或改句子。
- **H-P2-3 SKILL 第 17 行「15 个入口全部已验收」/ README 状态表过强**：adapt-arkts 有 B-2-1 P0，lint 有 H-P1-1；发布前应改成“已实现，2 个阻塞项待修”或修复后再宣称验收。
- **H-P2-4 docs/tooling-backlog.md 状态过期**：line 9/46/47/126/170 仍把 diff-gate 标 🚧、docs-metrics 标 ⚠️/校正中，与 task-12/13 已完成和本报告实测不符；line 196 也写 apk2hap-cli/cases/*/ts/ 已 .gitignore，与实际不符。建议统一更新。
- **H-P3-1** docs-metrics check SKILL 的阈值误报（见 B2-2.4）；如果 CI 要 check SKILL，需要 ignore policy lines（“<15%”“低于 15%”）。
- **H-P3-2** docs-metrics check 的 groupsHit 为空但 claims 20；字段不可用于诊断。

## B2-2.6 关键 P1 证据：lint 门禁在缓存构建上 fail-open

- **证据 1（direct lint 两次同一工程）**：

      # 干净副本（无 build/），globalThis 注入 ChineseLineBreaker.ets
      node apk2hap-cli/cli/lint-arkts.ts --project out/review/b22-lint-idem --sdk ... --hvigor ...
      # run1 exit 1：ArkTS 错误数 1 / 其中 WARN 级 1 / 门禁 FAIL
      # run2 exit 0：ArkTS 错误数 0 / 门禁 PASS

- **证据 2（port 两次同一工程）**：

      node apk2hap-cli/cli/port.ts --project out/review/b22-port-idem --stages lint ...   # 第一次 FAIL
      # FAIL lint ArkTS 错误 1（其中 WARN 级 1）exit 1
      node apk2hap-cli/cli/port.ts --project out/review/b22-port-idem --stages lint ...   # 第二次 PASS
      # PASS lint ArkTS 错误 0 exit 0

- 原因：第一次 hvigor CompileArkTS 已执行且构建成功（globalThis 只是 WARN），第二次 UP-TO-DATE 不再输出 WARN；lint 只解析本次日志，没有强制 clean/rerun，也没有读缓存诊断。因此 task-6 的“WARN 级 arkts-* 计入门禁”只在干净首次成立，不满足可复跑门禁。
- **影响**：README/SKILL 的 fail-closed 承诺不成立；CI 重跑会把一次 FAIL 洗成 PASS；port 第二次跑同一工程也会绿。比缺少功能更危险。
- **建议**：lint 默认强制干净构建（copy 到临时目录或 hvigor clean）、或检测 UP-TO-DATE 时重跑/读取 build 缓存诊断；port 应传播子工具失败并在缓存场景 fail-closed；补“同一工程连续两次 lint 都 FAIL”的真实/模拟测试。修后重跑：干净副本两次、port 两次、真实链路、157 tests。

## B2-2.7 最终发布建议

- **阻塞发布（2 项）**：
  1. B-2-1 P0：adapt-arkts 规则 3 值引用/对象 key 改名 → 运行时破坏；真实语料未触发，但通用 codemod 合同要求“只动类型层”，必须修。
  2. B-2-2 P1：lint 缓存构建第二次假 PASS；破坏 fail-closed 与“WARN 计入门禁”的承诺。
- **发布前文档修正（3 项）**：README 第 128 行 doctor exit 2 与 fail-closed 绝对化；SKILL 第 88 行 apk2hap-cli/cases/*/ts/；docs/tooling-backlog 状态过期（含 line 196）。另 SKILL 第 17 行“全部已验收”需随上述修复更新。
- **非阻塞建议**：docs-metrics 对 SKILL 阈值误报、groupsHit 空；adapt/extract/gen --out 清理/边界；stage-case 自定义 dest GPL 告警。
- 其余交付物（doctor、analyze、verify、reach、build、explain、pack-context、diff-gate、docs-metrics README/HANDOFF、stage-case、gen-golden 主干、extract 真值）本次实测 PASS/CONDITIONAL；修完 2 个阻塞项后建议重跑 157 tests + 本报告 B2.7 命令，再发布。

## B2-2.8 复跑命令汇总

    cd /mnt/d/Project/arkts-port
    node --test
    node apk2hap-cli/cli/docs-metrics.ts --case apk2hap-cli/cases/legado --refs /mnt/d/Project/legado-with-MD3/.refs       --coverage out/review/b22-coverage.json --check README.md,HANDOFF.md --json

    # port fail-closed 场景
    node apk2hap-cli/cli/port.ts --case out/review/b1-case-node-warn --stages fidelity ...
    node apk2hap-cli/cli/port.ts --case out/review/b1-case-replay-warn --stages fidelity ...
    node apk2hap-cli/cli/port.ts --src /mnt/d/Project/legado-with-MD3/.refs/arkts-adapt-baseline       --adapted out/review/b22-port-adapt-strict --stages adapt ...
    node apk2hap-cli/cli/port.ts ... --allow-residuals ...

    # doctor fail-closed 场景（空 deviceTypes / 字符串 / 空版本 / 缺 module）
    # 干净真实链路
    node apk2hap-cli/cli/port.ts --case apk2hap-cli/cases/legado --project out/review/b22-chain-project       --stages fidelity,lint,reach,build --sdk ... --hvigor ...

    # pack-context / diff-gate / docs-metrics 见 B2-2.4 命令

---

# 阶段 B-2-3：终审（修复点 + 冻结树）

- 复核时间：2026-11-09 19:33–19:50 +08:00；树已冻结。
- 被复核版本（sha256 前 12 位）：adapt-arkts.ts 75813c4dd047、lint-arkts.ts feec4e394fda、port.ts 8dac5c1e3359、gen-golden.ts 4cbc17af5396、extract-closure.ts 9113a9a9a7bc、docs-metrics.ts ca49f28e96af。
- 全仓 node --test：**172 tests / 171 pass / 1 skip / 0 fail**（与 Lead 口径一致）。
- docs-metrics --check README.md,HANDOFF.md,apk2hap-cli/skills/arkts-port/SKILL.md：**claims 19 / mismatches 0 / groupsHit 6 组 / exit 0**；不再有 B-2-2 的 SKILL 阈值误报。

## B2-3.0 修复点结论

| 修复点 | 结论 | 证据摘要 |
|---|---|---|
| adapt-arkts 规则 3 P0 | **PASS** | 值位置保持 Tone、类型位置改 ToneValue、值 import 报 crossfile-type-ref；node 产物 exit 0；22 文件产物与修复前逐字节相同；replay md5 不变；fidelity 100%；probe 9 条（8 硬 + 1 WARN）；幂等。 |
| lint 缓存 P1 | **PASS** | 注入 globalThis 工程连续两次 lint 都 FAIL（错误 1/WARN 1）；干净工程连续两次 PASS；port 连续两次 FAIL；--no-clean 对照第二次假 PASS 复现，证明根因已隔离。 |
| gen-golden --out 越界 | **PASS** | --out 在 --src 内 exit 2，src 无 generated 目录；真实 golden sha256 仍与案例一致。 |
| extract-closure --out 越界 | **PASS** | --out 在 --root 内 exit 2，root 无 closure 产物；真实真值 21 include / 2,880 行 / internal 0 不变；受管清单清理旧 include 生效。 |
| docs-metrics 三文档 | **PASS** | README/HANDOFF/SKILL 19 声明、0 不一致、groupsHit 非空；canonical 178=177+1、21/2880、9 改名等正确。 |
| 文档/SKILL/package | **PASS** | 2026-11-09 20:05 复核：docs/tooling-backlog 6 处状态已清理；.gitignore 两行是“宽 pattern + legado 显式”有意冗余，apk2hap-cli/tests/stage-case.test.ts:283-287 断言两条都存在。 |

总判定：**PASS**（代码/门禁/文档均达发布级；Lead 已完成 docs/tooling-backlog 6 处状态清理，2026-11-09 20:05 复核确认无遗留过期状态句）。

## B2-3.1 adapt-arkts 规则 3 P0 独立复现（PASS）

- 类型位改名 + 值位保持 fixture：

      export type Tone = "red" | "blue";
      export const Tone = { RED: "red", BLUE: "blue" } as const;
      export const alias = Tone;
      export const shorthand = { Tone };
      export const keyed = { Tone: 1 };
      export const member = Tone.RED;
      export function typed(x: Tone): Tone { return x; }

  adapt 后：

      export type ToneValue = "red" | "blue";
      export interface ToneMap { readonly RED: ToneValue; readonly BLUE: ToneValue; }
      export const Tone: ToneMap = { RED: "red", BLUE: "blue" };
      export const alias = Tone;            // 保持
      export const shorthand = { Tone };    // 保持
      export const keyed = { Tone: 1 };     // key 保持
      export const member = Tone.RED;       // 保持
      export function typed(x: ToneValue): ToneValue
      # node out/a.ts -> exit 0，输出 {"a":"red","s":"red","k":{"Tone":1},"m":"red","t":"red"}

- 跨文件 import type：

      b-type.ts: import type { Tone } from "./a.ts"; export interface Box { tone: Tone }
      # adapt 后：import type { ToneValue } ...; interface Box { tone: ToneValue }
      # node out/b-type.ts -> exit 0

- 跨文件值 import（安全边界）：

      c-value.ts: import { Tone } from "./a.ts"; export const direct = Tone;
      # adapt 后整对跳过；report.residuals 含 crossfile-type-ref（hint 明确“c-value.ts 用的是值 import（不是 import type），无法安全改名”）
      # a.ts/c-value.ts 的 Tone 全部保持；node 两个文件均 exit 0

- 22 文件真值：

      node apk2hap-cli/cli/adapt-arkts.ts --src .refs/arkts-adapt-baseline --out out/review/b23-adapt-22 ...
      # summary filesScanned:22 filesChanged:16 options:43 patches:41 renames:9 asConst:9 residuals:7
      diff -rq out/review/b21-adapt-ts out/review/b23-adapt-22
      # 无输出（修复前/后产物逐字节相同）
      (cd case && node replay.ts > replayed.json)
      md5sum replayed.json apk2hap-cli/cases/legado/actual.json
      # 两者都是 cd8e80e130f6687abbeffb3b67d2d8ad
      verify-fidelity -> 100%（62/62）、16/16 PASS
      adapt 对自身输出再跑 -> filesChanged 0 / changes 0 / 逐字节相同

- --ets + 探针（同一 22 文件）：45 模块，ArkTS 诊断 **9 条 = 8 硬 + 1 WARN**，规则 6 obj-literals-as-types / 1 aliases / 1 any-unknown / 1 globalThis(WARN)，与 7 个 residual 点对应，没有多出的 codemod 错误。

## B2-3.2 lint 缓存 P1 独立复现（PASS）

- 注入 globalThis 的干净副本，连续两次默认 lint：

      run1: exit 1；ArkTS 错误数 1；其中 WARN 级 1；arkts-no-globalthis；门禁 FAIL
      run2: exit 1；ArkTS 错误数 1；其中 WARN 级 1；门禁 FAIL

- 干净工程连续两次 lint：exit 0 / ArkTS 错误数 0 / 门禁 PASS（两次）。
- 同一注入工程 port --stages lint 连续两次：FAIL ArkTS 错误 1（其中 WARN 级 1），exit 1、exit 1；不再有第二次假 PASS。
- --no-clean 对照（证明修复确实来自 clean）：

      --no-clean run1: exit 1（警告：跳过缓存清理，可能 UP-TO-DATE 漏报）
      --no-clean run2: exit 0（ArkTS 错误数 0 / PASS） ← 假 PASS 可复现
      结论：默认 clean 是必要的，--no-clean 仅调试用；README/SKILL 的警告准确。

## B2-3.3 gen-golden / extract-closure 边界与真值（PASS）

- gen-golden --out 位于 --src 内：

      node apk2hap-cli/cli/gen-golden.ts ... --src out/review/b23-golden-src --out out/review/b23-golden-src/generated
      # exit 2；错误：--out 不能等于或位于 --src 内（只写 <out>，绝不污染 --src）
      # ls src -> 只有 Main.kt，无 generated/

- gen-golden 真值仍：

      --src .refs/pag-exp/src --main .../Main.kt
      # exit 0；golden sha256 6bd4d649389203c38ec5d9cd158442af5cb31812cb3becb9987a02df311e77c7
      # 与 apk2hap-cli/cases/legado/golden.json 相同

- extract-closure --out 位于 --root 内：

      # exit 2；提示“--out 不能位于 --root 内（会把文件写进上游源码树）；确需如此请加 --force”
      # root 下只有 src，无 closure/

- extract-closure 真值仍：totals include 21 / includeLoc 2,880 / internal unresolved 0 / boundary ReaderChapterBlockMeasurer.kt；--out 复制 21 文件逐字节；受管清单 .extract-closure-manifest.json 清理旧 include（换小 entry 后旧 21 个 layout 文件被清掉，只剩新 14 个 include；非受管的 sentinel/stale 文件保留是设计边界，README 的“受管清单自动清理旧产物”准确）。

## B2-3.4 docs-metrics / 文档 / SKILL / package（PASS）

- docs-metrics 三文档 check：claims 19、mismatches 0、groupsHit = closure/codemod/coverage/errors/fidelity/rename、skipped []；B-2-2 的 SKILL “覆盖率<15%”阈值误报已消除。canonical：baseline 22/4925、adapted 22/5597、src 23/3097、module 22/2898、errors 178=177+1、codemod 43/41/9/renamePairs 9、coverage 2108/404343/13.1%。
- package.json：16 个 scripts，目标文件全部存在；npm run doctor/port -- --help exit 0。
- README/HANDOFF/SKILL 已修正的关键句（本次复核 PASS）：
  - README 门禁段：doctor 有 FAIL 时 exit 1（参数错误才 exit 2）；lint 每次干净构建，--no-clean 仅调试用；
  - README/SKILL：lint clean 与 WARN 级 arkts-* 口径；
  - SKILL：adapt 规则 3 “只改类型位置，跨文件只认 import type，其余报 residual”；
  - SKILL 案例复现：apk2hap-cli/cases/*/ts/ 已在 .gitignore（实际 .gitignore:12 已有 apk2hap-cli/cases/*/ts/，line 13 另有 legado 冗余行）；
  - 15 个入口 --help=0、未知=2 全部实测。
- **H-B23-P2-1（已解决，2026-11-09 20:05）**：Lead 已完成 docs/tooling-backlog 6 处清理；复核确认：
  - X3（line 81）状态列已改为 --check 有差异 exit 1 / 已收口；
  - §5.5（line 176）状态已改为“已实现”；
  - §6 #6（line 194-196）已改为 16 scripts（含 test）；
  - §6 #9（line 199）已改为 ✅ done，README/HANDOFF/SKILL/rules 已写 0 ERROR + 0 WARN 级 arkts-*；
  - §10 #7 / line 281/287 已改为 docs-metrics --check 与“15 个入口全部已验收”，不再有“校正中/剩下 diff-gate 验收”旧句；
  - grep 仅剩图例里的 ⚠️ 校正中（图例定义，不是状态句），无 ⏳ Lead/⚠️ 待改/8 个新工具 等过期状态。
- **P3（撤销）**：.gitignore 两行是 apk2hap-cli/cases/*/ts/ + apk2hap-cli/cases/legado/ts/ 的有意冗余；apk2hap-cli/tests/stage-case.test.ts:283-287 明确断言两条都存在，删一条会让测试红，因此不再作为 finding。

## B2-3.5 最终发布建议

- 代码 / 工具 / 门禁：**PASS**。两个阻塞项均已独立复现修复，且没有引入真实语料回归：adapt 22 文件产物与修复前逐字节相同、replay md5 不变、fidelity 100%、probe 仅约定 9 条；lint 连续两次 FAIL、port 连续两次 FAIL、--no-clean 对照证明根因；gen/extract 越界 exit 2 且不写文件；真值 21/2880、golden sha 不变；全仓 172 tests（171 pass/1 skip）；docs-metrics 三文档 0 不一致、groupsHit 非空。
- **最终：PASS**。Lead 已于 2026-11-09 20:05 完成 docs/tooling-backlog 6 处清理；本次复核 node --test 171 pass/1 skip、docs-metrics 三文档 19 声明/0 不一致/groupsHit 6；无遗留过期状态句。可提交（不推送）。
- 历史 B-2-1/B-2-2 的 finding 保留作审计记录；最终状态以本报告 B-2-3 为准。

## B2-3.6 复跑命令

    cd /mnt/d/Project/arkts-port
    node --test
    node apk2hap-cli/cli/analyze-coupling.ts --root /mnt/d/Project/legado-with-MD3 --lang jvm --json > out/review/b23-coverage.json
    node apk2hap-cli/cli/docs-metrics.ts --case apk2hap-cli/cases/legado --refs /mnt/d/Project/legado-with-MD3/.refs --coverage out/review/b23-coverage.json --check README.md,HANDOFF.md,apk2hap-cli/skills/arkts-port/SKILL.md --json

    # adapt 规则 3 P0 fixture（值位保持 / 类型位改名 / 值 import residual）
    node apk2hap-cli/cli/adapt-arkts.ts --src out/review/b23-adapt-type/src --out out/review/b23-adapt-type/out --json
    node out/review/b23-adapt-type/out/a.ts
    node apk2hap-cli/cli/adapt-arkts.ts --src out/review/b23-adapt/src --out out/review/b23-adapt/out --json
    # 期望 residual crossfile-type-ref，两个文件 node exit 0
    # 22 文件真值 / replay / probe 见 B2-3.1 命令

    # lint 连续两次 + --no-clean 对照
    node apk2hap-cli/cli/lint-arkts.ts --project out/review/b23-lint-idem --sdk ... --hvigor ...
    node apk2hap-cli/cli/lint-arkts.ts --project out/review/b23-lint-idem --sdk ... --hvigor ...
    # gen/extract 越界与真值见 B2-3.3

## B2-3.7 Lead 清理后的最终确认（2026-11-09 20:05）

- docs/tooling-backlog 6 处已按 B2-3.4 要求更新：X3 状态列、§5.5 状态句、§6 #6 的 16 scripts、#9 的 WARN 口径 done、§10 #7 标题、结尾“15 个入口全部已验收”；grep 无“校正中/⏳ Lead/⚠️ 待改/8 个新工具”等过期状态句（只剩图例定义）。
- 本次复跑：node --test = 172 tests / 171 pass / 1 skip / 0 fail；docs-metrics --check README.md,HANDOFF.md,apk2hap-cli/skills/arkts-port/SKILL.md = 19 claims / 0 mismatches / groupsHit 6 / exit 0；exit 0。
- .gitignore 两行是 apk2hap-cli/cases/*/ts/ + apk2hap-cli/cases/legado/ts/ 的有意冗余，apk2hap-cli/tests/stage-case.test.ts:283-287 明确断言两条都存在；撤销原 P3，不作修改。
- **最终结论：PASS**（B-2-3 原 CONDITIONAL 条件已满足）；可提交，不推送。

---

# 阶段 B-3：终审（端到端 / js-ts / MCP）

- 复核时间：2026-11-09 21:46–21:58 +08:00；树已冻结。
- 被复核版本（sha256 前 12 位）：apk2hap-cli/scripts/acceptance.mjs 75bf717d60d4；apk2hap-cli/cli/mcp-server.ts 40b140caac36；apk2hap-cli/tests/mcp-server.test.ts 48dfadc7aea4；apk2hap-cli/cli/analyze-coupling.ts ed5295546080；apk2hap-cli/cli/extract-closure.ts 686cf7159922；apk2hap-cli/cli/pack-context.ts 1f859da58872；apk2hap-cli/cli/gen-golden.ts f99f771c743f。
- 全仓 node --test：**230 tests / 229 pass / 1 skip / 0 fail**。
- docs-metrics --check README.md,HANDOFF.md,apk2hap-cli/skills/arkts-port/SKILL.md：**claims 17 / mismatches 0 / groupsHit 6 / exit 0**。

## B3.0 交付物结论

| 交付物 | 结论 | 一句话 |
|---|---|---|
| apk2hap-cli/scripts/acceptance.mjs | **PASS** | 带 SDK 5/5 PASS（~31s）；无 SDK 4 PASS+1 SKIP；--skip-build 4+1；失败路径/确定性/用法 9 单测通过；codemod 9 诊断口径与参考产物 0 错误口径分开报告。 |
| apk2hap-cli/cases/js-ts | **PASS** | node apk2hap-cli/cases/js-ts/run.mjs → G1-G4 PASS；golden/actual 297 B sha256 088634ad…；G3 lint 假绿 0、verbatim 1、parity-fix 后 0；仓库仅 harness/run/lib/README/golden/actual，无上游 GPL 源码。 |
| apk2hap-cli/cli/mcp-server.ts | **CONDITIONAL** | JSON-RPC initialize/list/call、白名单、缺参 isError、未知工具均通；17 单测通过；但 gen-golden 的 MCP schema 仍强制 --src，导致 js-ts 工具经 MCP **无法调用**（P1）。 |
| analyze-coupling js-ts | **PASS** | modules/web：34 文件 / 3,057 行 / 可自动 212 = **6.9%**；dts 8/475、dataOnly 2/809；jvm 全仓 2,108/404,343/13.1% 不变。 |
| closure/pack/gen-golden js-ts | **PASS** | chapterProgress：extract 1 文件/9 行；pack 880 B/232 token/1 签名；gen 297 B sha 088634ad…；jvm 回归由 acceptance/full tests 覆盖。 |
| 文档/package | **PASS** | B-4 复核：HANDOFF:45、297 B、js-ts-candidates、backlog 17/17、README:146/HANDOFF:95 均已修正；17 入口 / 19 scripts / docs check 17/0 一致。 |

总判定：**PASS**（核心流水线、acceptance、js-ts 案例、MCP、耦合口径均 PASS；B-4 的 2 句漏项已于 2026-11-09 22:15 修复并复核，docs-metrics 17/0；最终以 B-4 为准）。

## B3.1 apk2hap-cli/scripts/acceptance.mjs（PASS）

- 带 SDK 全链：

      node apk2hap-cli/scripts/acceptance.mjs --sdk $SDK --hvigor $HV --out out/review/b3-acceptance
      # exit 0
      PASS stage       ts 22 文件 / 4,925 行
      PASS golden      sha256 6bd4d6493892…，38,826 字节
      PASS replay      62/62（100%），actual md5 cd8e80e130f6…
      PASS adapt       options 43 / patches 41 / renames 9 / asConst 9 / residuals 7；
                       diff-gate needs-review 0（type-only 169 / import-path 14）
      PASS arkts-gate  codemod 产物 45 模块 / 9 诊断（8 硬 + 1 WARN，约定残留口径）；
                       参考适配产物 45 模块 / 0 错误；lint 0；build SUCCESSFUL
      # 结果 PASS（5/5），总耗时约 31.7s

- 无 SDK：4 PASS + 1 SKIP，exit 0，arkts-gate 消息“缺少 --sdk/--hvigor”；--skip-build 同样 4+1 SKIP。
- 失败路径与用法：apk2hap-cli/tests/acceptance.test.ts **9/9 pass**，覆盖 golden sha 不符 FAIL、arkts-gate 9→8 FAIL、未知参数/缺值/refs 不存在/out 越界 exit 2、--help exit 0、两次运行去掉 durationMs 后报告相等、--keep 不带 stale 产物。
- 摘要明确分开“codemod 残留口径（9=8+1）”与“参考适配产物 0 错误口径”，没有混成一个 PASS；这是 B-3 要求的关键点。

## B3.2 apk2hap-cli/cases/js-ts（PASS）

    node apk2hap-cli/cases/js-ts/run.mjs
    # exit 0；总结果 PASS（4/4）
    # G1  extract 1 文件/9 行；gen stable=true runs=2，2 scenarios/7 items，sha256=088634ad98c7…
    # G2  verify-fidelity 100%（7/7 items，2/2 scenarios）；actual 与 golden 逐字节相同
    # G4  adapt --ets changes=0；diff-gate exit 0 needs-review 0
    # G3  lint 假绿对照 0 ERROR；verbatim probe 46 模块/1 ERROR/0 WARN；parity-fix 后 46/0/0

- sha256sum apk2hap-cli/cases/js-ts/golden.json apk2hap-cli/cases/js-ts/actual.json：两者都是 **088634ad98c741b00d87b7cd5692c0f89bc4fa31397d45f7492ab940501892ef**，各 **297 B**。
- apk2hap-cli/cases/js-ts 目录只有 harness/lib/README/run/replay/parity-fix/golden/actual，没有上游 .ts 源码，无 GPL 源入库。
- G3 的“lint 0 但未 import 看不到”对照与 verbatim 1 条真实错误，机制证据完整。

## B3.3 apk2hap-cli/cli/mcp-server.ts（PASS；P1 已在 B-4 修复）

- B-4 复核确认：19/19；js-ts gen-golden（不传 src）isError=false，sha 088634ad…/297 B，产物与 apk2hap-cli/cases/js-ts/golden.json 逐字节相同；jvm 缺 src、js-ts 传 src 均 isError。以下为修复前记录：
- 原 17/17 单测通过；stdio JSON-RPC 实测：
  - initialize → serverInfo {name:arkts-port, version:0.1.0}；
  - tools/list → **16 个工具**，名字与 --help 的 16 个一致；
  - tools/call analyze-coupling（root=modules/web, lang=js-ts, json=true）→ isError=false，文本含 files 34/totalLoc 3057；
  - tools/call extract-closure 缺 entry → isError=true“缺少必填参数：entry”；
  - tools/call 未知工具 → JSON-RPC error -32602“未知工具”；
  - --allow analyze-coupling 后 tools/list 只剩该工具，调用 doctor → -32602“未在白名单内”。
- **B3-P1-1：gen-golden 的 MCP schema 仍强制 --src，js-ts 经 MCP 不可用**。证据：

      tools/call gen-golden {lang:"js-ts", main:"apk2hap-cli/cases/js-ts/harness/chapter-progress.mjs", out:"..."}
      # isError=true：缺少必填参数：src（--src）

      tools/call gen-golden {lang:"js-ts", src:".", main:"...", out:"..."}
      # isError=true：[exit 2] gen-golden: --lang js-ts 不需要 --src（harness 自包含）

  apk2hap-cli/cli/mcp-server.ts:122-127 的 ToolSpec 把 src 设为 required=true，lang 描述仍“目前只有 jvm”；而 CLI help 明确 js-ts 不需要 --src。结果：MCP 的 gen-golden 对 js-ts **两条路都走不通**——不给 src 被 schema 拦截，给 src 被 CLI 拒绝。17 单测没有覆盖 js-ts MCP 调用，因此全绿但漏掉该路径。
  修复建议：src 改为非必填（由 CLI 按 lang 校验）；wrapper 在 src 未提供时不要拼 --src；lang 描述改 jvm/js-ts；加一条 MCP js-ts tools/call 测试（期望 isError=false、golden sha 088634ad…）。
- P3：extract-closure 的 MCP description 仍“从 entry 抽 JVM”（lang 已支持 js-ts）；gen-golden description 仍“JVM golden…”。仅为文案，不影响调用。

## B3.4 analyze-coupling js-ts / jvm（PASS）

    node apk2hap-cli/cli/analyze-coupling.ts --root .../modules/web --lang js-ts --json
    # files 34 / totalLoc 3057 / coupled 19/1561 / auto 212 = 6.9% [low]
    # dts 8/475；dataOnly 2/809；unaudited 10/1284
    node apk2hap-cli/cli/analyze-coupling.ts --root .../legado-with-MD3 --lang jvm --json
    # files 2108 / totalLoc 404343 / auto 52839 = 13.1% [low]

- 6.9% 复现，旧 83.1% 口径已被 .d.ts/纯数据单列修正；jvm 13.1% 未回归。

## B3.5 closure/pack/gen-golden js-ts + jvm 回归（PASS）

    node apk2hap-cli/cli/extract-closure.ts --root .../modules/web --entry apk2hap-cli/src/utils/chapterProgress.ts --lang js-ts
    # exit 0；include 1 / loc 9 / unresolved 空
    node apk2hap-cli/cli/pack-context.ts --closure out/review/b3-js-closure --lang js-ts
    # exit 0；files 1 / loc 9 / bytes 880 / estTokens 232 / signatures 1 / f32 0
    node apk2hap-cli/cli/gen-golden.ts --lang js-ts --main apk2hap-cli/cases/js-ts/harness/chapter-progress.mjs
    # exit 0；stable true；goldenSha256 088634ad…；goldenBytes 297

- 三者与 apk2hap-cli/cases/js-ts G1/G2 的 297 B sha 一致；jvm 回归由 acceptance 5/5、full tests、jvm 13.1% 覆盖。

## B3.6 文档/package（PASS；P2 已在 B-4 修复）

- B-4 复核：原 4 处与 README:146/HANDOFF:95 均已修复；docs-metrics 17/0。以下为修复前记录：
- 17 个入口（15 cli + stage-case + acceptance）、19 个 scripts（含 acceptance/mcp/js-ts-case/test）；package.json 目标文件全部存在。
- docs-metrics 三文档 check：claims 17 / mismatches 0 / groupsHit 6；README/HANDOFF/SKILL 的 canonical 数字（135/177/178、2,108/404,343/13.1%、21/2,880、6.9%）已对齐。
- 修复前曾有过期/不准确句（B-4 已全部修复）：
  1. **HANDOFF.md:45**：js-ts 仍写“⬜ 规划 / 架构已留，未跑真实模块”，与 apk2hap-cli/cases/js-ts G1-G4 PASS 矛盾；应改为“✅ 机制验证（G1-G4）；规模化待纯 TS 库”。
  2. **README.md:145 / HANDOFF.md:24**：js-ts golden 写“chapterProgress 76 B”，实际文件/报告均 **297 B**（sha 088634ad…）；应改 297 B。
  3. **docs/js-ts-candidates.md:163/166/170**：仍写“当前 js-ts 未实现，预期 exit 2”，但实测 extract-closure js-ts exit 0（1 文件/9 行）；该文 §1-§7 是 task-23 时点快照（line 7 已声明），建议把命令块改成“现行已实现，见 apk2hap-cli/cases/js-ts”，避免与 line 123/130 自相矛盾。
  4. **docs/tooling-backlog.md:190**：仍写“15/15 入口 --help exit 0；15/15 未知参数 exit 2”，实际 17/17；应改 17/17。
  - P3：未找到可执行的 MCP 客户端示例（README/HANDOFF/SKILL 只有“16 工具/17 单测/initialize/list/call 走通”描述）；若文档声称有示例，应补一段真实 JSON-RPC initialize+tools/call；否则删掉“示例”暗示。
- 其余 README/HANDOFF/SKILL/backlog 的 17 入口、MCP 已完成、acceptance 5/5、19 scripts 表述与实测一致。

## B3.7 最终发布建议

- **代码/流水线 PASS**：acceptance 5/5、无 SDK 4+1、失败路径 9 单测；js-ts G1-G4 + 297 B sha；analyze 6.9%/13.1%；closure/pack/gen js-ts 真实 smoke；jvm 回归；全仓 230 tests（229 pass/1 skip）；docs-metrics 17/0。
- **最终：PASS**。B-4 复核确认原 P1 + 4 P2 + P3 已修复；README:146/HANDOFF:95 的 2 句也于 2026-11-09 22:15 修复；docs-metrics 17/0。
- 本结论为最终结论；可本地提交（不推送）。复跑命令见 B3.8/B-4。

## B3.8 复跑命令

    cd /mnt/d/Project/arkts-port
    node --test
    node apk2hap-cli/scripts/acceptance.mjs --sdk $SDK --hvigor $HV --out out/review/b3-acceptance
    node apk2hap-cli/scripts/acceptance.mjs --out out/review/b3-acceptance-nosdk
    node apk2hap-cli/cases/js-ts/run.mjs
    node --test apk2hap-cli/tests/mcp-server.test.ts apk2hap-cli/tests/acceptance.test.ts
    node apk2hap-cli/cli/analyze-coupling.ts --root /mnt/d/Project/legado-with-MD3/modules/web --lang js-ts --json
    node apk2hap-cli/cli/extract-closure.ts --root /mnt/d/Project/legado-with-MD3/modules/web --entry apk2hap-cli/src/utils/chapterProgress.ts --lang js-ts --json
    # MCP: initialize + tools/list + tools/call analyze-coupling / gen-golden(js-ts) 见 B3.3
    node apk2hap-cli/cli/docs-metrics.ts --case apk2hap-cli/cases/legado --refs /mnt/d/Project/legado-with-MD3/.refs --coverage out/review/b3-coverage.json --check README.md,HANDOFF.md,apk2hap-cli/skills/arkts-port/SKILL.md --json

## B-4 Lead 修复后的复核（2026-11-09 22:04）

- 复核范围：B-3 的 1 个 P1（MCP gen-golden js-ts）+ 4 个 P2（HANDOFF:45、76 B、js-ts-candidates、backlog 15/15）+ P3（MCP 示例）。只审修复点与冻结核对，不重审全仓。
- 独立复跑：
  - node --test = 232 tests / 231 pass / 1 skip / 0 fail；apk2hap-cli/tests/mcp-server.test.ts = 19/19 pass。
  - MCP tools/call gen-golden js-ts（不传 src）→ isError=false，报告含 sha 088634ad…，产物与 apk2hap-cli/cases/js-ts/golden.json 逐字节相同（297 B）；jvm 缺 src → isError「缺少 --src」；js-ts 传 src → isError「不能传 --src」。
  - apk2hap-cli/cases/js-ts/run.mjs = 4/4 PASS；apk2hap-cli/scripts/acceptance.mjs 带 SDK = 5/5 PASS；docs-metrics 三文档 = 17 claims / 0 mismatch / groupsHit 6。
- B-3 四项 P2 已修复（逐项核对）：HANDOFF:45 → 机制验证；README/HANDOFF 76 B → 297 B；docs/js-ts-candidates 3 处「js-ts 未实现/预期 exit 2」→ 现行已支持（chapterProgress 1 文件/9 行）；backlog:190 15/15 → 17/17；README 已补 MCP 客户端配置、initialize/tools/list 冒烟和 gen-golden jvm/js-ts 参数示例。P3 示例问题解决。
- 原 2 句漏项已于 2026-11-09 22:15 修复（P2 resolved）；修复前记录：
  1. README.md:146：「当前只有 JVM 系有验证案例；其余语言的适配器是规划态，接口已留好但未跑通真实模块」——与 apk2hap-cli/cases/js-ts G1-G4（真实 Node harness、297 B golden、parity probe）矛盾；建议改为「JVM 全链验证 + js-ts 机制验证（apk2hap-cli/cases/js-ts G1-G4）；dart/c-cpp/swift 规划态」。
  2. HANDOFF.md:95：「其余 4 种语言：只有架构和模板，没有任何真实模块验证」——js-ts 已有真实模块验证；建议改为「其余 3 种（dart/c-cpp/swift）」或注明 js-ts 机制验证已完成。
- 复核修复：README:146 现为「当前有 JVM 全链验证 + js-ts 机制验证…」；HANDOFF:95 现为「其余 3 种（dart/c-cpp/swift）…js-ts 已有机制验证」；docs-metrics 17/0/exit 0。
- 最终结论：**PASS**（原 P1 + 4 P2 + P3 与后续 2 句均关闭；代码/门禁/MCP 全 PASS）。可提交，不推送。

---

# 阶段 B-5：alias / port explain / pack-context 成员 / js-ts 规模化候选

- 复核时间：2026-11-09 22:33–22:50 +08:00；树已冻结。
- 被复核版本（sha256 前 12 位）：extract-closure.ts 1b7903125734；port.ts dc26b4a4afcc；pack-context.ts 1bf537013cde；测试 cd1753c931c7 / 08621803defc / c2fea621a1e7。
- 全仓 node --test：245 tests / 244 pass / 1 skip / 0 fail；单文件 extract-closure 28/28、port 30/30、pack-context 13/13。

## B5.0 交付物结论

| 项 | 结论 | 证据摘要 |
|---|---|---|
| extract-closure alias | **PASS** | modules/web/src/api/index.ts：include 2 / external 4 / internal 0 / aliases 2 / aliasConfigs 4；--no-alias：include 1 / external 5；fixture 覆盖 tsconfig references+JSONC、vite 对象/数组、断链；jvm 21/2,880 不变。 |
| port explain | **PASS** | 注入 globalThis 工程 lint/reach FAIL 摘要含规则+file:line；metrics.explain 非空；--no-explain 无；干净工程 PASS 不触发；--explain-max 0/abc exit 2。 |
| pack-context js-ts 成员 | **PASS** | modules/web/src：29 文件/2,859 行/135 签名（51 顶层+84 成员）/7,037 B；--no-members 51/0；jvm 22/2,898/149/21,244 B 与旧产物 sha 相同。 |
| 文档一致性 | **PASS** | docs-metrics 三文档 17 claims/0 mismatch；SKILL 119 行；README/HANDOFF/adapters/js-ts/cases/js-ts/docs/js-ts-candidates/backlog 无旧“未实现/15 入口/76 B”等句。 |
| js-ts 规模化候选 | **PASS** | 3 候选路径均存在；闭包实测 yoga 2/3,303、parse-keypress 4/4,108、aur-sync 2/580；aur-sync tests 43/43；GO/No-Go 条件与 aur-sync 无 LICENSE 风险写得清楚。 |
| 全仓测试 | **PASS** | 245/244/1，与期望一致。 |

总判定：**PASS**。本轮未发现阻塞项；真机 10.42.0.48:40135 的签名阻塞按任务卡不计入本卡门禁。

## B5.1 extract-closure alias（PASS）

    node apk2hap-cli/cli/extract-closure.ts --root /mnt/d/Project/legado-with-MD3/modules/web       --entry apk2hap-cli/src/api/index.ts --lang js-ts --out out/review/b5-alias --json
    # exit 0
    # totals files 5 / loc 418 / include 2 / coupled 3 / includeLoc 168
    # aliasesEnabled true；aliases 2（@/store、@/utils/utils，source=vite）
    # aliasConfigs 4（tsconfig.json、tsconfig.node.json、tsconfig.app.json、vite.config.ts）
    # unresolved external 4（@/App.vue 断链、axios、vue、@vueuse/shared）；internal 0

    --no-alias 同一命令
    # include 1 / coupled 2 / external 5；aliases [] / aliasConfigs []

- 断链标注保留在 unresolved.reason（alias 断链：@ → apk2hap-cli/src/App.vue 未找到），不是静默 external。
- fixture 单测 28/28 覆盖：tsconfig references + JSONC + baseUrl/paths、vite 对象写法、vite 数组写法、坏 JSON 不猜、--no-alias 与确定性；真实入口 smoke 也过。
- jvm 回归：21 include / 2,880 行 / internal 0 / boundary ReaderChapterBlockMeasurer.kt，未回归。

## B5.2 port explain（PASS）

    node apk2hap-cli/cli/port.ts --project out/review/b5-port-proj --stages lint --sdk ... --hvigor ...
    # exit 1；FAIL lint ArkTS 错误 1（其中 WARN 级 1）
    #   ↳ arkts-no-globalthis  parity/layout/ChineseLineBreaker.ets:433  "globalThis" is not supported
    # metrics.explain = {ok:true,total:1,max:5,log:<logs>/lint-errors.json,top:[{rule,file,line,message,level}]}
    # --no-explain：同 FAIL，但无 ↳ 行、metrics 无 explain
    # reach 同：FAIL 探针模块 45/1 错误（WARN 1），metrics.explain 非空
    # 干净工程 lint PASS：无 explain；--explain-max 0/abc exit 2

- 自动 explain 只影响摘要/报告，不改变门禁结论；FAIL 仍 FAIL。
- 观察到 metrics.explain.rules 为空、top 非空；task 只要求 explain 非空，故不构成 finding（P3 观察）。

## B5.3 pack-context js-ts 成员签名（PASS）

    node apk2hap-cli/cli/pack-context.ts --closure /mnt/d/Project/legado-with-MD3/modules/web/src       --lang js-ts --out out/review/b5-context.md --json
    # totals files 29 / loc 2859 / bytes 7037 / estTokens 1852
    # signatures 135 = topLevel 51 + member 84；sourceBytes 81460
    --no-members：signatures 51 / top 51 / member 0 / bytes 5137
    jvm 回归：22 / 2898 / 149（82+67）/ 21244 B；sha256 a131a095… 与旧产物一致

- 成员签名包含 class/interface/对象类型别名一层方法/属性/constructor，不带函数体；private/# 跳过；符合帮助文本。

## B5.4 文档一致性（PASS）

- docs-metrics --check README.md,HANDOFF.md,apk2hap-cli/skills/arkts-port/SKILL.md：17 claims / 0 mismatch / groupsHit 6 / exit 0。
- SKILL 119 行；README/HANDOFF/adapters/js-ts.md/cases/js-ts/README/docs/js-ts-candidates/backlog 均无“15 入口/未实现/76 B/MCP 未做”等旧句；js-ts 数字为 6.9%、297 B、17 入口、19 scripts。
- 参考：apk2hap-cli/adapters/js-ts.md 写明 alias 限制（只覆盖 root 下 tsconfig/jsconfig 与 vite 字面量；monorepo/非字面量仍 external）、成员签名启发式与 UI 重写边界。

## B5.5 js-ts 规模化候选（PASS）

- 3 个候选路径均存在：
  - /mnt/d/Project/dsh-TUI/src/native-ts/yoga-layout/index.ts
  - /mnt/d/Project/dsh-TUI/src/ink/parse-keypress.ts
  - /mnt/d/Project/aur-sync/lib/pkgbuild.mjs + util.mjs
- 闭包实测：yoga 2 文件/3,303 行（unresolved 0）；parse-keypress 4/4,108（unresolved 2，Node 内置）；aur-sync 2/580（unresolved 6，Node 内置）——与文档 §7 一致。
- aur-sync node apk2hap-cli/tests/unit.mjs：PASS=43 FAIL=0。
- Go/No-Go 清楚：GO 有条件（1-4 处闭包副本 .js→.ts；aur-sync 许可未声明）；No-Go 条件明确（零预处理/许可无歧义/两者都要求时改 fft.js 或合成 fixture）；许可风险（aur-sync 未声明 LICENSE）与“golden 锁当前行为不等于正确性”均写明。
- 命令可复跑：extract-closure/analyze 命令为真实路径；pack-context 用 yoga-closure 占位（文档示例性质），核心闭包/aur 测试命令已实测。

## B5.6 复跑命令

    cd /mnt/d/Project/arkts-port
    node --test
    node --test apk2hap-cli/tests/extract-closure.test.ts apk2hap-cli/tests/port.test.ts apk2hap-cli/tests/pack-context.test.ts
    node apk2hap-cli/cli/extract-closure.ts --root /mnt/d/Project/legado-with-MD3/modules/web --entry apk2hap-cli/src/api/index.ts --lang js-ts --json
    node apk2hap-cli/cli/extract-closure.ts ... --no-alias --json
    node apk2hap-cli/cli/pack-context.ts --closure /mnt/d/Project/legado-with-MD3/modules/web/src --lang js-ts --json
    node apk2hap-cli/cli/pack-context.ts ... --no-members --json
    # port explain 见 B5.2（注入工程 + --stages lint/reach；--no-explain 对照）
    (cd /mnt/d/Project/aur-sync && node apk2hap-cli/tests/unit.mjs)
    node apk2hap-cli/cli/extract-closure.ts --root /mnt/d/Project/dsh-TUI --entry apk2hap-cli/src/native-ts/yoga-layout/index.ts --lang js-ts --json
    node apk2hap-cli/cli/extract-closure.ts --root /mnt/d/Project/dsh-TUI --entry apk2hap-cli/src/ink/parse-keypress.ts --lang js-ts --json

---

# 阶段 B-6：yoga 规模化案例 / device-test / MCP / 文档

- 复核时间：2026-11-10 00:30–00:50 +08:00；树已冻结。
- 被复核版本（sha256 前 12 位）：device-test.ts 4b904023c2fe；apk2hap-cli/tests/device-test.test.ts dc148ce67b28；mcp-server.ts 61b3413dfcaf；apk2hap-cli/tests/mcp-server.test.ts edf394920c09。
- 全仓 node --test：263 tests / 261 pass / 2 skip / 0 fail；device-test 13 pass + 1 skip；MCP 22/22；yoga run 4/4。
- 真机 10.42.0.48:40135 签名阻塞按卡不计入本卡代码门禁。

## B6.0 交付物结论

| 项 | 结论 | 证据摘要 |
|---|---|---|
| apk2hap-cli/cases/js-ts-yoga | **PASS** | run.mjs 4/4；golden sha 5a6d67ac…/44 items；G2 44/44；G3 47 模块 0/0；--no-fix 136 基线；arkts-fix 两次输出逐字节一致；案例无 .ts/.ets/.kt；README 248 行；--help 默认 0/0、--no-fix 只记录基线。 |
| apk2hap-cli/cli/device-test.ts | **PASS** | 单测 13 pass+1 skip；真实 --check CMM-AL10/7.0.0/API26；未签名 install code 9568320 + AGC hint；截图 283,456 B 落盘；hint 与 pitfalls 的 9568320/9568257/9568258 一致；不绕过签名。 |
| MCP 17 工具 | **PASS** | 22/22 单测；tools/list 17 个含 device-test；device-test help=true 返回用法且不要求 target；缺 target 非 help → isError；help 只跳过 help 自身必填，不改变其它调用 fail-closed。 |
| 文档一致性 | **PASS** | B-6 复核后已修：HANDOFF.md:87 → 22 单测；docs/tooling-backlog.md:83 → 17 工具、22 单测；docs-metrics 三文档 17 claims/0 mismatch；18 入口/17 工具/device-test/yoga MIT 无源码均一致。 |
| package / 全仓 | **PASS** | 20 scripts；263/261/2 与期望一致。 |

总判定：**PASS**。代码/真机/MCP/yoga/文档均通过；B-6 原 2 处文档旧计数已修复并复核。

## B6.1 apk2hap-cli/cases/js-ts-yoga（PASS）

    node apk2hap-cli/cases/js-ts-yoga/run.mjs
    # exit 0；结果 PASS（4/4）
    # G1 stage 2 文件（index.ts 100293 B / enums.ts 4486 B，1 处 import 重写）；
    #    closure 2 文件/3303 行；context 7443 B/203 签名；gen stable runs=2，4 scenarios/44 items，
    #    golden sha256 5a6d67ac7364…；提交 golden 与本次一致
    # G2 verify-fidelity 100%（44/44 items，4/4 scenarios）；actual 与 golden 逐字节同
    # G3 arkts-fix 后 probe 47 模块 / 0 ERROR / 0 WARN（基线 136 ERROR / 0 WARN）
    # G4 adapt --ets：changes 1，residual 19；diff-gate exit 0，needs-review 0（type-only 0 / import-path 1）

- sha256sum apk2hap-cli/cases/js-ts-yoga/golden.json apk2hap-cli/cases/js-ts-yoga/actual.json 均为 5a6d67ac…，各 1662 B / 4 scenarios / 44 items。
- node apk2hap-cli/cases/js-ts-yoga/run.mjs --no-fix → INFO G3 47 模块 / 136 ERROR / 0 WARN（规则 32/32/28/16/16/11/1），基线可复现；默认 G3 为 0/0 门禁。
- arkts-fix 两次（--in out/js-ts-yoga/adapt，--out 两个临时目录）exit 0，diff -rq 无输出（逐字节一致）。
- find apk2hap-cli/cases/js-ts-yoga 无 .ts/.ets/.kt；README 248 行，明确 MIT（dsh-TUI/yoga 上游）、源码不入库、stage 外部复制、G3 136→0、G5 证据可审计；与实测一致。
- run.mjs --help 已写默认 0/0、--no-fix/--g3-record 只记录基线；文案与行为一致。

## B6.2 apk2hap-cli/cli/device-test.ts（PASS）

    node apk2hap-cli/cli/device-test.ts --target 10.42.0.48:40135       --hdc .ohos-sdk/linux/26.0.0/toolchains/hdc --check --json
    # exit 0；hdc 3.2.0f；connected true；
    # model CMM-AL10 / manufacturer HUAWEI / osVersion 7.0.0 / apiVersion 26
    # install/launch/hilog/screenshot 全 skipped（--check 不执行）

    --hap <unsigned.hap> --install --json
    # exit 1；errorCode 9568320；message HAP 未签名/签名缺失；
    # hint 用 Huawei AGC 调试证书 + provisioning profile 签名后再装；不绕过签名
    # 与 apk2hap-cli/rules/pitfalls.md:42-44 的 9568320/9568257/9568258 表一致

    --screenshot out/review/b6-shot.png --json
    # exit 0；status captured；bytes 283456；文件已落盘

- device-test 单测 13 pass + 1 skip（真实 --check 测试按设备在线条件 skip；我手工真实 check 已 PASS），覆盖缺 hdc exit2、参数错误、安装失败解析、安装成功 fixture、hilog、launch、超时、截图。
- 安装成功路径未用真实签名验证（任务明确不计入）；未签名失败路径、错误码/hint、不绕过签名均实测。
- 截图任务卡写 298KB，本次实测 283,456 B；截图字节随屏幕内容变化，落盘与 JSON bytes 一致，非代码问题。

## B6.3 MCP 17 工具（PASS）

    tools/list → 17 个工具：
    doctor, analyze-coupling, extract-closure, pack-context, gen-golden, verify-fidelity,
    adapt-arkts, diff-gate, explain-errors, lint-arkts, reachability-probe, build-hap,
    device-test, port, docs-metrics, stage-case, acceptance

- tools/call device-test {help:true} → isError=false，返回完整 help，且不要求 target；
- tools/call device-test {} → isError=true「缺少必填参数：target（--target）」；
- 这证明 help=true 只对“查看帮助”跳过必填；普通调用仍 fail-closed，未放宽门禁。
- apk2hap-cli/tests/mcp-server.test.ts 22/22；未发现白名单/未知工具/缺参回归。

## B6.4 文档一致性（PASS）

- docs-metrics --check README.md,HANDOFF.md,apk2hap-cli/skills/arkts-port/SKILL.md：17 claims / 0 mismatch / groupsHit 6 / exit 0；SKILL 126 行。
- 一致项：README/HANDOFF/SKILL/backlog 均写 18 入口；README/HANDOFF 写 17 工具；README 的 device-test 示例含 --target/--check/--hdc 与安装 errorCode 9568320/9568257/9568258；HANDOFF:36 的 device-test 说明含 check/screenshot/install 9568320；apk2hap-cli/rules/pitfalls.md 的 9568320/9568257/9568258 与工具 hint 一致；yoga 案例 MIT/源外部/无源码一致。
- **原 2 处旧 MCP 计数已于 2026-11-10 00:55 修复（P2 resolved）**：
  1. **HANDOFF.md:87**：「MCP server … 17 单测」——实际 22/22；应改 22。
  2. **docs/tooling-backlog.md:83**：「16 工具、17 单测」——实际 17 工具/22 单测；应改 17/22。
- 其余“未实现”仅 X4 新语言脚手架（未来项），不指 device/MCP；无 15 入口/76 B 旧句。

## B6.5 最终发布建议

- **代码/真机/MCP/yoga PASS**：yoga 4/4、44 items、G3 47/0、基线 136 可复现、fix 确定性；device-test 真实 check CMM-AL10/7.0.0/API26、未签名 install 9568320+hint、screenshot 落盘；MCP 17 工具/22 单测/help 与缺参语义正确；全仓 263/261/2；package 20 scripts。
- **最终：PASS**。HANDOFF:87 已改 22 单测、docs/tooling-backlog:83 已改 17 工具/22 单测；docs-metrics 17/0、grep 无旧句；无需改代码/重跑设备。
- 真机签名阻塞（Huawei AGC profile）与 install 成功路径按卡不计入门禁。

## B6.6 复跑命令

    cd /mnt/d/Project/arkts-port
    node --test
    node --test apk2hap-cli/tests/device-test.test.ts apk2hap-cli/tests/mcp-server.test.ts
    node apk2hap-cli/cases/js-ts-yoga/run.mjs
    node apk2hap-cli/cases/js-ts-yoga/run.mjs --no-fix
    node apk2hap-cli/cases/js-ts-yoga/arkts-fix.mjs --in out/js-ts-yoga/adapt --out out/review/b6-fix1 --json
    node apk2hap-cli/cli/device-test.ts --target 10.42.0.48:40135 --hdc /mnt/d/Project/legado-with-MD3/.ohos-sdk/linux/26.0.0/toolchains/hdc --check --json
    # MCP: tools/list + device-test help=true / {} 缺 target 见 B6.3
    node apk2hap-cli/cli/docs-metrics.ts --case apk2hap-cli/cases/legado --refs /mnt/d/Project/legado-with-MD3/.refs --coverage out/review/b6-coverage.json --check README.md,HANDOFF.md,apk2hap-cli/skills/arkts-port/SKILL.md --json

## B6.7 Lead 修复后的最终确认（2026-11-10 00:55）

- HANDOFF.md:87 已改为「apk2hap-cli/cli/mcp-server.ts，22 单测」；docs/tooling-backlog.md:83 已改为「17 工具、22 单测」；grep 无「17 单测/16 工具」旧句。
- docs-metrics --check README/HANDOFF/SKILL：17 claims / 0 mismatch / exit 0。
- B-6 全部条件关闭，最终结论：**PASS**。可提交（不推送）。

---

# 阶段 B-7：port 可选 device 阶段（第 8 阶段）

- 复核时间：2026-11-10 01:04–01:25 +08:00；树已冻结。
- 被复核版本（sha256 前 12 位）：apk2hap-cli/cli/port.ts a00a1447a34d；apk2hap-cli/tests/port.test.ts 7b6f7af4b60b。
- 全仓 node --test：269 tests / 267 pass / 2 skip / 0 fail；apk2hap-cli/tests/port.test.ts 36/36。
- 设备 10.42.0.48:40135 与 AGC 签名 HAP 本机可用；未改代码/文档，只复核。

## B7.0 交付物结论

| 项 | 结论 | 证据摘要 |
|---|---|---|
| 单测/全仓 | **PASS** | port 36/36；全仓 269/267/2；device-test/MCP 等全过。 |
| 默认 7 阶段语义 | **PASS** | 无 --device 时 --stages all requested 为 analyze/adapt/diff/fidelity/lint/reach/build（7 个），无 device、无 device-test spawn；显式 device 无 --device → exit 2。 |
| 参数 fail-closed | **PASS** | --signed-hap 缺 --bundle → exit 2；无 --device 给 --signed-hap/--bundle/--ability/--hdc/--device-timeout → exit 2，提示明确。 |
| 真机 check | **PASS** | --device ... --stages device → PASS device check（CMM-AL10），metrics checkOk=true；install/launch/screenshot skipped。 |
| 真机 install+launch | **PASS** | 加 --signed-hap/--bundle io.legato.kazusa/--ability EntryAbility/--device-timeout 240000 → PASS install+launch+截图；截图 out/logs/device.jpeg 93,721 B 存在。 |
| 代码审查 | **PASS** | device 默认不启用、参数孤立校验、signed-hap 强制 bundle、timeout 校验、device-test 参数拼装、--continue 语义均符合；36 单测覆盖。 |
| 文档 | **PASS** | README/HANDOFF/SKILL 的 8 阶段/默认 7 阶段/device 参数/截图说明一致；docs-metrics 三文档 17/0。 |

总判定：**PASS**。本轮未发现阻塞项；真机签名阻塞（Huawei AGC profile）按卡不计入，且本次使用已有签名 HAP 已跑通 install+launch。

## B7.1 默认语义与参数 fail-closed（PASS）

    node apk2hap-cli/cli/port.ts --stages all --json ...
    # exit 1（全部 SKIP，无输入）；report.requested =
    # ["analyze","adapt","diff","fidelity","lint","reach","build"]  ← 7 个，不含 device
    # report.stages 无 device；无 device-test 子进程

    node apk2hap-cli/cli/port.ts --stages device                # exit 2（缺 --device）
    node apk2hap-cli/cli/port.ts --device 1.2.3.4:1 --signed-hap x.hap  # exit 2（缺 --bundle）
    node apk2hap-cli/cli/port.ts --signed-hap x.hap             # exit 2
    node apk2hap-cli/cli/port.ts --bundle b                     # exit 2
    node apk2hap-cli/cli/port.ts --ability A                    # exit 2
    node apk2hap-cli/cli/port.ts --hdc /bin/true                # exit 2
    node apk2hap-cli/cli/port.ts --device-timeout 1000          # exit 2

- 每个孤立 device 参数都报「需要 --device <ip:port>（device 阶段默认不启用）」；--stages device 缺 --device 报同样语义；--signed-hap 缺 --bundle 单独提示「只做连接检查请去掉 --signed-hap」。
- resolveStages(raw, deviceEnabled)：无 --device 时 available 排除 device，默认 all 解析为 7 阶段；显式 device 且未启用时 failUsage exit 2。
- --continue 测试（apk2hap-cli/tests/port.test.ts:817）覆盖「前置阶段 FAIL 后 --continue 仍跑 device」；36/36 全过。

## B7.2 真机 device check（PASS）

    node apk2hap-cli/cli/port.ts --device 10.42.0.48:40135 --stages device       --hdc /mnt/d/Project/legado-with-MD3/.ohos-sdk/linux/26.0.0/toolchains/hdc       --json --report out/review/b7-check/report.json
    # exit 0；报告 pass true
    # stage.device status PASS；duration 4.2s
    # summary device check OK（10.42.0.48:40135，CMM-AL10）
    # metrics {target, mode:"check-only", checkOk:true, checkMessage, installStatus:"skipped",
    #          launchStatus:"skipped", screenshotStatus:"skipped", deviceLog}

## B7.3 真机 install+launch+截图（PASS）

    node apk2hap-cli/cli/port.ts --device 10.42.0.48:40135 --stages device       --hdc .../hdc       --signed-hap /home/hanhaocheng/.config/ho-kit/sign/output/legado-harmonyos-3.26.25-api26-unsigned_signed.hap       --bundle io.legato.kazusa --ability EntryAbility --device-timeout 240000       --json --report out/review/b7-install/report.json
    # exit 0；duration 61.8s
    # summary install OK（io.legato.kazusa/EntryAbility）+ launch started + 截图 captured
    # metrics {target, mode:"install", checkOk:true, checkMessage,
    #          installStatus:"installed", launchStatus:"started", screenshotStatus:"captured",
    #          screenshotPath:".../out/logs/device.jpeg", deviceLog:".../out/logs/device-test.log"}
    ls -l out/logs/device.jpeg
    # 93,721 B，JPEG 1320x2848

- 安装/启动/截图全链路真实走通；install 使用 AGC 签名 HAP，未绕过签名。
- device-test 子进程参数由 runDevice 拼装：--target/--json/--log/--hdc/--timeout，install 模式加 --hap/--install/--bundle/--ability/--screenshot；check 模式加 --check；与 CLI help 一致。
- metrics 的 check/install/launch/screenshot 均来自 device-test JSON，缺字段时仍保留 status；失败时 exitCode 透传并给可操作提示。

## B7.4 代码审查（PASS）

- 默认：device 不在 available stages；--device 空时任何 device 参数 failUsage；显式 device 未启用 failUsage。
- 必填：signed-hap 非空且 bundle 空 → exit 2；timeout 必须非负整数；hdc 仅透传。
- 参数拼装：check-only 不传 --hap/--install/--bundle/--ability/--screenshot；install 模式全部传入；截图只写 logs/device.jpeg。
- 失败：device-test exit 2 → FAIL 且提示检查 --hdc/$HDC/SDK toolchains/hdc；其它非 0 → FAIL；PASS 才按 check/install/launch/screenshot metrics 报。
- --continue：前置 FAIL 后 device 仍可执行（单测 817）；默认 FAIL 即停。

## B7.5 文档一致性（PASS）

- README:122-123 可选第 8 阶段、--device/--signed-hap/--bundle/--ability 示例；README:175 port 8 阶段且默认 7 阶段不变；HANDOFF:32 8 阶段/device 真机 check+install+launch+截图；SKILL:81 阶段顺序与 device 可选/截图 logs/device.jpeg/metrics 说明。
- docs-metrics --check README/HANDOFF/SKILL：17 claims / 0 mismatch / groupsHit 6 / exit 0；未发现旧「6 阶段/7 阶段」冲突（默认 7 + 第 8 可选语义一致）。

## B7.6 最终发布建议

- **PASS**。port device 第 8 阶段默认关闭、参数 fail-closed、真实 check/install+launch+截图均通过；36/36 与全仓 269/267/2 达标；文档一致。
- 真机签名阻塞（Huawei AGC profile）不属于本卡门禁；本次用已有签名 HAP 完成了 install 成功路径，install 失败路径此前 B-6 已覆盖。

## B7.7 复跑命令

    cd /mnt/d/Project/arkts-port
    node --test apk2hap-cli/tests/port.test.ts
    node --test
    node apk2hap-cli/cli/port.ts --stages all --json --report out/review/b7-default/report.json
    node apk2hap-cli/cli/port.ts --stages device                                  # exit 2
    node apk2hap-cli/cli/port.ts --device 10.42.0.48:40135 --stages device --hdc .../hdc --json
    node apk2hap-cli/cli/port.ts --device 10.42.0.48:40135 --stages device --hdc .../hdc       --signed-hap /home/hanhaocheng/.config/ho-kit/sign/output/legado-harmonyos-3.26.25-api26-unsigned_signed.hap       --bundle io.legato.kazusa --ability EntryAbility --device-timeout 240000 --json

---

# 阶段 B-8：通用 case runner（apk2hap-cli/cli/case.ts + 3 case.json）

- 复核时间：2026-11-10 01:32–01:50 +08:00；只复核本地代码，不进 public 快照。
- 被复核版本（sha256 前 12 位）：apk2hap-cli/cli/case.ts 4961cad5eed8；apk2hap-cli/tests/case.test.ts 8215da1805bf；docs/case-runner.md 300 行。
- apk2hap-cli/tests/case.test.ts：14/14；全仓 node --test：283 tests / 281 pass / 2 skip / 0 fail。

## B8.0 交付物结论

| 项 | 结论 | 证据摘要 |
|---|---|---|
| apk2hap-cli/tests/case.test.ts | **PASS** | 14/14；覆盖 list/清单/顺序/FAIL--continue/optional SKIP/stdoutFile/超时/runner gates/update/case-arg/3 smoke。 |
| 3 case.json + smoke | **PASS** | --list 3 case（js-ts/js-ts-yoga/legado，mode/stages 正确）；legado stage,replay,fidelity 3/3；js-ts g1,g2 2/2；js-ts-yoga g1,g2,g4 3/3，均 exit 0。 |
| 退出码三态 | **PASS** | 非 optional 缺 refs → SKIP + skippedNonOptional=1 + exit 3；optional 缺 refs → SKIP + exit 0；FAIL → exit 1；未知 case/stage、--update(stages) → exit 2。 |
| 不复制断言 | **PASS** | stages 的 PASS/FAIL 只看退出码；expect.report 仅显示/提示，不一致时 WARN、exit 0，不升级 FAIL（实测 files=1 vs 22 → WARN/0）。runner 只信 evidence.pass/gates。 |
| runner/evidence/schema | **PASS** | runner 先删旧 evidence（case.ts:638）；只读 pass/gates；报告对齐 port（stages/pass/counts/requested/stoppedEarly/remaining/skippedNonOptional）；SKIP reason 明确。 |
| 代码审查 | **PASS** | --case-arg/--update/stdoutFile/timeout/--continue 透传与 fail-closed；未知清单非法 exit2；spawn 失败/超时 FAIL。 |
| 文档 | **PASS** | docs/case-runner.md 开头已改为「契约已实现（task-49：apk2hap-cli/cli/case.ts + 3 case.json + tests 14/14）」「apk2hap-cli/cli/case.ts 已落盘」；grep 无旧「不存在/只分析不写实现」句；第 19 入口 docs/package 未收口按卡不阻塞。 |

总判定：**PASS**。代码/测试/smoke/退出码/runner evidence 全部 PASS；B-8 原 docs/case-runner.md 状态句已修复并复核。B-8 只针对本地代码；case runner 不进本次 public 快照（快照 HEAD 989c19e）。

## B8.1 真实 smoke（PASS）

    node apk2hap-cli/cli/case.ts --case apk2hap-cli/cases/legado --stage stage,replay,fidelity       --refs /mnt/d/Project/legado-with-MD3/.refs --json
    # exit 0；counts 3 pass；stage files=22/loc=4925；replay exit0；fidelity 100%/62/62

    node apk2hap-cli/cli/case.ts --case js-ts --stage g1,g2 --json        # exit 0；2 pass
    node apk2hap-cli/cli/case.ts --case js-ts-yoga --stage g1,g2,g4 --json # exit 0；3 pass

    node apk2hap-cli/cli/case.ts --list --json
    # 3 case：js-ts（runner，g1-g4）、js-ts-yoga（runner，g1-g4）、
    #          legado（stages，stage/replay/fidelity/golden/adapt/diff/acceptance）
    # ready 均 true

## B8.2 退出码 / SKIP 语义（PASS）

    node apk2hap-cli/cli/case.ts --case apk2hap-cli/cases/legado --stage stage --refs out/review/no-such-refs --json
    # exit 3；stage SKIP；skippedNonOptional=1；
    # skipReason: 外部证据缺失：--refs / ARKTS_PORT_CASE_REFS

    node apk2hap-cli/cli/case.ts --case apk2hap-cli/cases/legado --stage golden --refs out/review/no-such-refs --json
    # exit 0；optional SKIP；skippedNonOptional=0

    node apk2hap-cli/cli/case.ts --case no-such --json            # exit 2
    node apk2hap-cli/cli/case.ts --case apk2hap-cli/cases/legado --stage nope # exit 2
    node apk2hap-cli/cli/case.ts --case apk2hap-cli/cases/legado --update     # exit 2（stages 模式）
    node apk2hap-cli/cli/case.ts --case apk2hap-cli/cases/js-ts --stage g1 --case-arg --bogus
    # exit 1；FAIL g1 runner exit 2：run.mjs 未知参数 --bogus

- --continue/remaining 由 apk2hap-cli/tests/case.test.ts 的 FAIL 即停/继续用例覆盖（14/14）。
- 非 optional SKIP 的 reason 在 summary 与 skipReason 中都写明缺什么；可选 SKIP 不改变 exit0。

## B8.3 不复制断言 / expect.report 展示（PASS）

- 临时 stage：node -e 输出 {"files":1} 且 exit0，清单 expect.report={"files":22}：

      node apk2hap-cli/cli/case.ts --case out/review/b8-tmp-case --stage s --json
      # exit 0；stage status WARN；summary「exit 0；期望展示不一致：files=1（期望 22）（以工具结果为准）」
      # counts warn=1，pass=true

- 结论：PASS/FAIL 只由退出码决定；expect.report 只做 WARN 展示，不复制阈值断言，符合 case.ts 契约与 docs/case-runner.md §3。
- runner 模式只读 evidence 的 pass 与 gates[].status；每次调用前 rmSync(evidencePath) 删旧 evidence，避免 stale；新 evidence 缺失且 exit0 时不会假装 PASS（无 evidence 的 exit0 分支有单独说明）。

## B8.4 代码审查（PASS）

- 默认 --stage all；未知 stage 在清单解析期 exit2；--update 仅 runner 且 updateFlag 存在。
- stages：argv 数组、refs/sdk/hvigor/device 占位符；stdoutFile 写文件；timeout 记 FAIL；spawn 失败/信号 FAIL。
- runner：拼 --json/--stage/--update/--case-arg；透传 --sdk/--hvigor；报告 schema 对齐 port；runner gate INFO→WARN、FAIL 映射。
- --continue：FAIL 后继续；remaining 记录未执行 stage。
- --list：发现 3 case；invalid case 也会列出并标 ready=false（测试 261）。

## B8.5 文档（PASS）

- docs/case-runner.md 300 行：双模式、退出码 0/1/2/3、SKIP 语义、case.json schema、不复制断言的展示性 expect、runner evidence、stdoutFile/超时/--continue 均有说明；**契约正文与实现一致**。
- **B8-P2-1（已解决，2026-11-10 02:00）**：docs/case-runner.md 第 3 行已改为「状态：契约已实现（task-49：apk2hap-cli/cli/case.ts + 3 个 case.json + apk2hap-cli/tests/case.test.ts 14/14）」；第 6 行改为「apk2hap-cli/cli/case.ts 已落盘（task-49）」；grep 无旧「不存在/只分析不写实现」句，契约与实现一致。
- apk2hap-cli/cli/case.ts 为第 19 个入口；本轮 docs/package.json 未更新（Lead 收口），按卡仅记录，不视为 B-8 阻塞；public 快照用已复核 HEAD 989c19e，不含 case runner。

## B8.6 最终发布建议

- **PASS**（B-8 本地代码范围）。case runner 14/14、全仓 283/281/2、3 个真实 smoke、三态退出码、runner evidence/不复制断言、契约正文均通过；B8-P2-1 已修复复核。
- 第 19 入口 docs/package 未收口按卡不阻塞；public 快照 HEAD 989c19e 不含 case runner。

## B8.7 复跑命令

    cd /mnt/d/Project/arkts-port
    node --test apk2hap-cli/tests/case.test.ts
    node --test
    node apk2hap-cli/cli/case.ts --list --json
    node apk2hap-cli/cli/case.ts --case apk2hap-cli/cases/legado --stage stage,replay,fidelity --refs /mnt/d/Project/legado-with-MD3/.refs --json
    node apk2hap-cli/cli/case.ts --case js-ts --stage g1,g2 --json
    node apk2hap-cli/cli/case.ts --case js-ts-yoga --stage g1,g2,g4 --json
    node apk2hap-cli/cli/case.ts --case apk2hap-cli/cases/legado --stage stage --refs out/review/no-such-refs --json   # exit 3
    node apk2hap-cli/cli/case.ts --case apk2hap-cli/cases/legado --stage golden --refs out/review/no-such-refs --json  # exit 0

---

# 阶段 B-9：arkts-fix / port autofix（diff-only）/ headroom 修正 / 测试发现

- 复核时间：2026-11-10 02:23–02:50 +08:00；树已冻结。task-52 边界试点不在本卡。
- 被复核版本（sha256 前 12 位）：apk2hap-cli/cli/arkts-fix.ts 957d126ae18b；apk2hap-cli/tests/arkts-fix.test.ts ed90541c9b2c；apk2hap-cli/cli/port.ts e19858b45a3c；apk2hap-cli/tests/port.test.ts 28b29aba1af0；docs/automation-headroom.md 2f28bb4fbd0a。
- 测试：apk2hap-cli/tests/arkts-fix.test.ts 9/9；apk2hap-cli/tests/port.test.ts 40/40；node --test apk2hap-cli/tests/ 294 tests / 292 pass / 2 skip / 0 fail；package.json test = node --test apk2hap-cli/tests/。

## B9.0 交付物结论

| 项 | 结论 | 证据摘要 |
|---|---|---|
| apk2hap-cli/cli/arkts-fix.ts | **PASS** | yoga adapt → 22 transforms（16 enum + 6 alias）；probe 136→12（47 模块/12 ERROR/0 WARN）；legado → 0；两次同 out 的 --json 逐字节相同；dry-run 不写；--no-obj-type-alias 16；非法参数 exit 2。 |
| port --autofix | **PASS** | 默认关闭；--autofix 启用；--no-autofix 优先；--arkts-fix-out 无 --autofix exit 2；0 transforms 用 adapt、>0 时 diff 用 fixed；metrics appliedToGates=false/gatesSource=project；摘要/--help 明确只影响 diff；工具缺失启用 → FAIL（单测）。 |
| headroom 文档 | **PASS** | yoga 136→12、legado 0、opt-in 默认关、task-52 待数据；原 4→0-2 已明确标注不成立（仅以“原/替代”纠正文出现，不是现行声明）。 |
| 测试发现修复 | **PASS** | package test 限定 apk2hap-cli/tests/；294/292/2；不再把 out/clean-head-3 的副本当测试（此前 578 的根因）。 |
| 代码审查 | **PASS** | arkts-fix 只做两类高置信类型层变换；port autofix 只写 logs/fixed，不写工程；测试覆盖默认/启用/优先级/0/>0/缺失/失败。 |

总判定：**PASS**。本卡未发现阻塞项；task-52 边界试点与 public 文档/推送不在本卡。

## B9.1 arkts-fix（PASS）

    node apk2hap-cli/cli/arkts-fix.ts --src out/js-ts-yoga/adapt --out out/review/b9-yoga-fixed --json
    # exit 0
    # rules: as-const-object-to-enum 16；object-type-alias-to-interface 6
    # totals: files 2 / changed 2 / transforms 22 / skips 0
    # enums.ets 4486→2640 B；index.ets 100290→100311 B
    # sha256Out enums b2a20ce3… / index 7529ac…

- 修复后 probe（copy out/js-ts-yoga/parity，仅替换 parity/yoga 为 fixed）：47 模块 / **12 ERROR** / 0 WARN；规则 6 untyped-obj-literals + 5 obj-literals-as-types + 1 any-unknown；基线 --no-fix 136 → 12（-91.2%），与 headroom 文档一致。
- legado：out/accept/adapt-ets → files 22 / changed 0 / transforms 0 / rules {}（0 命中）。
- 确定性：同 apk2hap-cli/src/out 连续两次 --json 文件 sha256 相同（f1d8cf95…）；两次输出目录 diff -rq 无差异。
- 模式：--dry-run 只报告（out 目录未创建）；--report 可用；--no-obj-type-alias → 16（只 enum）；缺 --out / 未知参数 exit 2。
- 只读 src：工具只写 --out；src 未变（dry-run 与正常输出都不改 out/js-ts-yoga/adapt）。

## B9.2 port autofix（PASS）

    node apk2hap-cli/cli/port.ts --adapt-src out/js-ts-yoga/adapt --adapted out/js-ts-yoga/adapt       --stages autofix,diff --autofix --arkts-fix-out out/review/b9-port-yoga/fixed ...
    # exit 0；counts pass 1 / warn 1
    # autofix PASS：修复 22 处（rules 2 / changed 2 / skips 0）→ fixed
    # metrics {rules:2, transforms:22, changed:2, skips:0, appliedToGates:false,
    #          gatesSource:"project", fixedDir:".../fixed"}
    # diff WARN：16 needs-review（只告警）；type-only 6 / import-path 0

    legado 0 transforms：
    # autofix PASS：0 transforms（直接用 adapt 产物，不复制）
    # metrics fixedDir=out/accept/adapt-ets；diff PASS 169 type-only/0 needs-review

- 默认关闭：--stages autofix 无 --autofix → exit 2；--stages all 无 --autofix requested 7 阶段不含 autofix。
- --autofix --no-autofix --stages all → requested 仍 7 阶段、无 autofix（--no-autofix 优先）；--arkts-fix-out 无 --autofix → exit 2。
- 摘要与 --help 都写明「fixed 只影响 diff；lint/reach/build 仍按 --project」；metrics appliedToGates=false、gatesSource=project 与之一致。
- 单测覆盖：默认关闭/显式选用/0/>0/fixedDir/diff 用 fixed/exit1 FAIL 不跑 diff/工具缺失 FAIL/--no-autofix 不 spawn（apk2hap-cli/tests/port.test.ts 704-830）。
- port 不写工程目录：autofix 只写 <logs>/autofix 或 --arkts-fix-out；diff 只读；未修改 --project。

## B9.3 headroom 文档（PASS）

- docs/automation-headroom.md：yoga **136→12（-91.2%，22 变换）**；legado **0 命中**；剩余 12 条需案例层（内联对象 5/方法字面量 6/unknown 1）；opt-in 默认关建议；task-52 边界试点明确「待数据」。
- 原「legado 人工点 4→0-2」在文中以修订/纠正文出现（「不成立」「替代原预期」），不是现行收益声明；如要求字面完全删除可再由 Lead 收口，不影响本卡门禁。
- 未声称通用工具会把 legado 4 个人工点降到 0-2；明确写「增量 0」。

## B9.4 测试发现修复（PASS）

- package.json test = node --test apk2hap-cli/tests/；不再扫描 out/clean-head-3（此前 578 假翻倍根因）。
- node --test apk2hap-cli/tests/：294/292/2；apk2hap-cli/tests/arkts-fix 9/9；apk2hap-cli/tests/port 40/40。
- 只运行 apk2hap-cli/tests/ 目录，out/ 下的副本/report 不会被当作测试；全仓测试口径恢复。

## B9.5 代码审查（PASS）

- arkts-fix 仅两类规则：as-const object→enum、单对象类型别名→interface；不改其它代码；命中计数/报告；不接 adapt-arkts，只改输出副本。
- port autofix 是可选阶段（默认关）；参数孤立校验；tool 缺失启用 → FAIL；0 transforms 不复制；>0 才让 diff 用 fixed；gates 始终 project。
- 测试覆盖了失败/优先级/透传；未发现 P1/P2 代码问题。

## B9.6 最终发布建议

- **PASS**（B-9 本地代码范围）。arkts-fix 22 变换/136→12/legado 0、port autofix diff-only/默认关/metrics 诚实、headroom 修正、apk2hap-cli/tests/ 限定与 294/292/2 全部通过。
- task-52 边界试点不在本卡；public 文档/推送不在本卡。无阻塞项。

## B9.7 复跑命令

    cd /mnt/d/Project/arkts-port
    node --test apk2hap-cli/tests/arkts-fix.test.ts
    node --test apk2hap-cli/tests/port.test.ts
    node --test apk2hap-cli/tests/
    node apk2hap-cli/cli/arkts-fix.ts --src out/js-ts-yoga/adapt --out out/review/b9-yoga-fixed --json
    node apk2hap-cli/cli/arkts-fix.ts --src out/accept/adapt-ets --out out/review/b9-legado-fixed --json
    node apk2hap-cli/cli/port.ts --adapt-src out/js-ts-yoga/adapt --adapted out/js-ts-yoga/adapt       --stages autofix,diff --autofix --arkts-fix-out out/review/b9-port-yoga/fixed --json
    node apk2hap-cli/cli/port.ts --stages autofix --json   # exit 2（默认关）

---

# 阶段 B-10：triage-boundary / kotlin-harness / assess-conversion / headroom

- 复核时间：2026-11-10 03:03–03:30 +08:00；树已冻结。子智能体评估不在本卡。
- 被复核版本（sha256 前 12 位）：triage-boundary.ts 3450ac6828f0；assess-conversion.ts 6f38e5350370；tests 38bb37da07f4 / bccd7e6ff8bc / eeb89d8c12b7；headroom 630b4c5f6f43。
- 测试：triage-boundary 11/11；kotlin-harness 8/8；assess-conversion 9/9；node --test apk2hap-cli/tests/ = 322 tests / 320 pass / 2 skip / 0 fail；package.json test = node --test apk2hap-cli/tests/。

## B10.0 交付物结论

| 项 | 结论 | 证据摘要 |
|---|---|---|
| triage-boundary | **PASS** | app/src/main：834→71→35→5；legacyPathUi 32（excluded 3）、legacyScanUi 67（falsePositive 4）；A/B（DefaultMangaReaderSession 447 行、WholeBookPageCoordinator 416 行）在 top 2；两次 --json sha 相同；root 为相对路径、无时间戳。 |
| kotlin-harness | **PASS** | 8/8；Float/Double raw bits、Long BigInt、round half-even；compare 一致 exit 0；Math.round 变体 exit 1；模板不依赖上游。 |
| assess-conversion | **PASS** | 数字/不变量/一致性/--out 守卫/确定性全 PASS；B-10 P2 已修：semiAutomated.disclaimer 非空且含 candidate/1,670/6,436/top 8；MD 行/口径块/定义处免责声明齐全；算法与 ruleVersion/ruleSha 不变。 |
| headroom | **PASS** | 304 行；67→71、32→35、834→71→35→5、opt-in、task-52 待数据均写清；原 4→0-2 已否定。 |
| 代码审查 | **PASS** | 规则 version/sha/inputFingerprint；automated 有“能力上限”disclaimer；只评估不转换；--out 不得在 root 内；测试覆盖。 |

总判定：**PASS**。四个工具的数值/测试/守卫均通过；B-10 的 semi 免责声明已修复并复核（JSON/MD 均含 candidate 口径，算法未变）。子智能体报告与 public 文档不在本卡。

## B10.1 triage-boundary（PASS）

    node apk2hap-cli/cli/triage-boundary.ts --root /mnt/d/Project/legado-with-MD3/app/src/main --json
    # exit 0；scannedKotlinFiles 1957
    # funnel: coupledAtLeastMinLines 834 → zeroPlatformImports 71 → narrowDepsNonUi 35
    #         → zeroInternalImports 5
    # counts: splittable-candidate 35 / boundary-only 272 / ui 491 / not-worth 36
    # legacyPathUi: narrowDepsNonUi 32 / excludedOnlyByPath 3
    # legacyScanUi: zeroPlatformImports 67 / falsePositiveFiles 4

- A/B 在 top 2：DefaultMangaReaderSession.kt（447 行）、WholeBookPageCoordinator.kt（416 行）；后者 uiPath=true 但 import 无 UI，headroom §2.4 明确是旧 /ui/ 路径误排，工具保留该候选是正确的。
- 同输入两次 --json sha256 相同（934ae033…）；root 为“.”、文件全相对；无绝对路径/时间戳。
- 47 个字段/漏斗与 headroom 67→71、32→35、834→71→35→5 一致。

## B10.2 kotlin-harness（PASS）

    node --test apk2hap-cli/tests/kotlin-harness.test.ts
    # 8/8 pass

- 测试覆盖：Float/Double raw bits、Long BigInt、round half-even；一致时 compare exit 0 且 golden 逐字节；Math.round 冒充 ties-to-even → exit 1 并报 rounding；Float/Long 编码缺失 → kind=type；同参两次一致；--classes 复用；缺参 exit 2；模板 harness.kt 可编译。
- 模板只依赖 harness.kt/TS 镜像，不依赖上游项目；通过。

## B10.3 assess-conversion（PASS）

    node apk2hap-cli/cli/assess-conversion.ts --root /mnt/d/Project/legado-with-MD3 --lang jvm --json
    # denominator 2095 文件 / 402965 行
    # automated 533 / 47572 = 11.81%（能力上限 disclaimer 有）
    # semiAutomated 592 / 99389 = 24.66%（narrow 462 / broad 130）
    # manual 929 / 244815 = 60.75%
    # nonConvertible 41 / 11189 = 2.78%
    # unclassified 0；percentFiles/percentLines 均 100
    # automatedInAnalyzeAuto 533；automatedNotInAnalyzeAuto 0
    # ruleVersion 1.0.0 / ruleSha256 58549d88… / inputFingerprint dabfeadc…

- XML 单列 358 文件/31062 行；--out 在 root 内 exit 2；同输入两次 JSON sha 相同（ff70ec32…）；只写 --out，不转换。
- **B10-P2-1（已解决，2026-11-10 11:xx）**：semiAutomated.disclaimer 现为字符串「候选上限：…不代表已实现半自动；实测仅 2 文件 / +1,670 行…triage 35 候选 / 6,436 行，top 8 仍待人工转写」；--md 表格改为「semi-automated（半自动；candidate，不代表已实现）」，并补口径引用块与定义处免责声明；算法输出与 ruleVersion/ruleSha 不变。
  - 与 headroom 对照：边界拆分实测只有 2 文件 +1,670 行（22→27 文件），triage 35 个候选/6,436 行，top8 仍需人工；semi 592 文件是规则分类上限，不是 592 个已半自动可转。
  - automated 有明确 disclaimer“能力上限，不代表已实证”；semi 没有，口径不对称。建议给 semi 加同等级 disclaimer（如“边界拆分候选上限，不代表已实现半自动转换；实测仅 2 文件试点”）或在 --md 表头/定义中显式标注“候选”，必要时把标签改为 semi-automated candidate。
- 其余 automated 能力上限 disclaimer、unclassified=0、四类合计 100、输入指纹/规则 sha 均正确。

## B10.4 headroom（PASS）

- docs/automation-headroom.md 304 行：67→71（“ViewModel ”注释误判 4）、32→35（/ui/ 路径误排 3）、834→71→35→5、opt-in 默认关、task-52 待数据均写清；原 4→0-2 已明确否定。
- 与 triage/assess 实测数字一致；未发现过度承诺（除 B10-P2-1 的 semi 标签口径）。

## B10.5 最终发布建议

- **PASS**（B-10 本地代码范围）。triage/harness/assess 数字、测试、守卫均 PASS；semi 免责声明/候选标注已修复；不需要改评估算法。
- 子智能体独立评估（out/conversion-share/REPORT.md）与 public 文档/推送不在本卡。

## B10.6 复跑命令

    cd /mnt/d/Project/arkts-port
    node --test apk2hap-cli/tests/triage-boundary.test.ts
    node --test apk2hap-cli/tests/kotlin-harness.test.ts
    node --test apk2hap-cli/tests/assess-conversion.test.ts
    node --test apk2hap-cli/tests/
    node apk2hap-cli/cli/triage-boundary.ts --root /mnt/d/Project/legado-with-MD3/app/src/main --json
    node apk2hap-cli/cli/assess-conversion.ts --root /mnt/d/Project/legado-with-MD3 --lang jvm --json
    node apk2hap-cli/cli/assess-conversion.ts --root /mnt/d/Project/legado-with-MD3 --lang jvm --out out/review/b10-assess-md --md

## B10.7 Lead 确认（2026-11-10）

- **B10-P2-1 已关闭**：`categories.semiAutomated.disclaimer` 非 null；`--md` 标注候选/免责声明；`apk2hap-cli/tests/assess-conversion.test.ts` 9/9；scoped `node --test tests/` = **322/320/2**；算法、规则版本（1.0.0）与四类数字未变。
- 唯一条件已满足，**B-10 转 PASS**。triage-boundary / kotlin-harness / assess-conversion / headroom 可提交。
- conservative profile 校准另立 task-65 / B-11，不改本结论。

---

# 阶段 B-11：8 工具修复 / UI skeleton v0.3 / adapter 套件 / assess conservative

- 复核时间：2026-11-10 11:46–12:20 +08:00；只做本地复核，public docs/推送不在本卡。
- 测试：scoped node --test apk2hap-cli/tests/ = 385/383/0/2；assess 15/15、gen-golden 35/35、extract 30/30 + analyze 9/9、port 42/42、adapt 23/23 + fidelity 6/6、ui-skeleton 17/17、kotlin-adapters 20/20、case 14/14。

## B11.0 交付物结论

| 项 | 结论 | 证据摘要 |
|---|---|---|
| gen-golden #1/#2/#6 | **PASS** | 35/35；manualExtractions stub/替换/坏 JSON/越界；BookHelp 185 文件 fail-closed 1,444 unresolved/302 symbols、不写 golden；--main 在 --src 外 exit 2；真实 kotlinc stub 成功。 |
| port #3 fidelity 透传 | **PASS** | --fidelity-key/items/field 透传；B-11 P1 已修：replacement-rule 默认 exit1 不 spawn、摘要含 --fidelity-items result --fidelity-field value；显式 1v1 PASS/1v2 FAIL；port 45/45；legado 62/62。 |
| extract #4 / analyze #5 | **PASS** | .refs/out/dist/build 默认允许；其它子目录 exit 2；--allow-out-in-root 源码目录仍 exit 2；analyze --help 含实际 JSON 字段。 |
| adapt #7 / verify #8 | **PASS** | adapt --ets extension-rename 入 changes、filesChanged=distinct；verify NO_ITEMS/N/A、场景齐全 exit0、缺失/差异 exit1、fidelityPct=null；port/acceptance 80/80（42+...）。 |
| UI v0.3 | **PASS** | 17/17；About/List/Form 产物存在，List/Form probe 68/0/0、build SUCCESSFUL；docs/ui-semantic-mapping 已更新 version 3/sha 6b8c4094…/v0.3 53.3→61.1，并明确 72% 是行数比。 |
| kotlin-adapters | **PASS** | 20/20；FileBytesStore/Lease/StateCell 契约与 golden 一致，模板齐全。 |
| assess conservative | **PASS** | 默认 conservative：6.67/12.80/78.01/2.52，分母 2,108/404,343；broad 11.81/24.66/60.75/2.78 不回归；unclassified0/100；rules v1.1.0；reference Δpt ≤0.5。 |
| 工作树 | **PASS**（有记录） | 仅 7 cli、6 tests、rules、2 新分析 docs、apk2hap-cli/rules/ui-mapping、apk2hap-cli/templates/kotlin-adapters 等预期改动；README/package/GitHub 未改；无意外源码改动。 |

总判定：**PASS**。8 条工具修复全部 PASS；port #3 P1 已修复并复核；UI 文档 v0.3/61.1 已同步。残留「只给 --fidelity-items 未给 --fidelity-field」记为后续可选 P2，不阻塞。

## B11.1 gen-golden / extract / analyze / adapt / verify（PASS）

- gen-golden 35/35；BookHelp 实测：

      node apk2hap-cli/cli/gen-golden.ts --lang jvm --src .refs/closure-bookhelp         --main .../BookHelp.kt --manual-extractions out/exec-hardening/bookhelp-manual-extractions.json ...
      # exit 1；stage=compile；unresolvedReferences=1444；distinct symbols=302；无 golden.json
      # manualExtractions.failClosed=true，stub/replacement 未应用；原 src 未改

  --main 在 --src 外 exit 2（实测）；stub/替换/坏 JSON/越界由 35 单测覆盖；真实 kotlinc stub 成功用例 pass。
- extract 30/30：.refs/out/dist/build 默认允许；其它子目录 exit 2；--allow-out-in-root 对源码目录仍 exit 2；analyze 9/9，--help 字段齐全。
- adapt 23/23：--ets extension-rename 入 changes，filesChanged=distinct；verify 6/6：NO_ITEMS/N/A、场景齐全 exit0、缺失/差异 exit1、fidelityPct=null。

## B11.2 port #3 replacement-rule false PASS（已修复；PASS）

以下为修复前记录；B11.8 已复核修复。任务卡期望：replacement-rule golden [{scenario,result}] 默认 FAIL、指定 --fidelity-items/--fidelity-field 后 PASS 1/1。修复前实测默认 **PASS（NO_ITEMS）**：

    # golden: [{"scenario":"s1","result":[{"value":1}]}]
    # actual: [{"scenario":"s1","result":[{"value":2}]}]
    node apk2hap-cli/cli/port.ts --case out/review/b11-repl2 --stages fidelity --json
    # exit 0；stage PASS；summary「保真度门禁通过（未解析到摘要，见日志）」
    # 原因：verify-fidelity 默认 items=pages/field=text → totalItems=0 → NO_ITEMS 且场景键相同 → pass

    node apk2hap-cli/cli/port.ts ... --fidelity-items result --fidelity-field value --json
    # exit 1；FAIL 0%（0/1），说明只有指定字段才真正比较

- 这是 **假 PASS**：golden/actual 的 result 值不同仍默认绿。verify-fidelity 的 NO_ITEMS 语义（#8）本身合理（没有可比较 item 时 N/A），但 port 不检测「golden 有 result、默认 pages 找不到」这种 schema 不匹配，也不强制显式 --fidelity-items；任务卡 #3 要求默认 FAIL，未满足。
- 单测缺口：apk2hap-cli/tests/port.test.ts 只验证三个 flag 按需透传，没有 replacement-rule golden 的默认 FAIL 用例；因此 42/42 全绿但漏掉该路径。
- 修复建议：port 在 fidelity 阶段若发现 golden/actual 顶层有非默认 item 字段（result 等）而用户未给 --fidelity-items，直接 FAIL 并提示；或 verify-fidelity 对 NO_ITEMS 增加「疑似非默认 schema」判定。加一条 port 级 replacement-rule 测试（默认 FAIL、指定 PASS 1/1）。

## B11.3 UI v0.3（PASS）

- apk2hap-cli/tests/ui-skeleton 17/17；About/List/Form 三页 fixture + 真实 smoke 通过；out/ui-prototype-pages2 有 List/Form 产物、build.log BUILD SUCCESSFUL、reach-list/reach-form 68 模块 0 ERROR/0 WARN；About 旧原型 65/0/0，unsigned 安装 9568320（不绕过签名）。
- 文档已同步：docs/ui-semantic-mapping.md 现写 apk2hap-cli/rules/ui-mapping.json version 3 / sha256 6b8c4094…；v0.3 三页节点覆盖 53.3%→61.1%（+7.8pp）；mapping2 的约 72% 明确标注为生成行/源行，不是节点覆盖率。

## B11.4 assess conservative（PASS）

    node apk2hap-cli/cli/assess-conversion.ts --root /mnt/d/Project/legado-with-MD3 --lang jvm --json
    # profile conservative；denominator 2,108/404,343
    # automated 357/26,974=6.67%（disclaimer 有）
    # semi 424/51,766=12.80%（disclaimer/候选口径有）
    # manual 1,262/315,430=78.01%
    # non-convertible 65/10,173=2.52%
    # unclassified 0；percentFiles/percentLines 100；reference 每类 Δpt≤0.5；rules 1.1.0

    --profile broad：11.81/24.66/60.75/2.78，分母 2,095/402,965，未回归。

- --production-only 2,093/402,755 与文档一致；XML 单列；out 守卫/确定性由 15 单测覆盖。

## B11.5 kotlin-adapters / 工作树（PASS）

- kotlin-adapters 20/20：一致/不一致路径（timeline/prefs/metrics/files/flow/http/lifecycle/fileBytes/stateCell）、模板齐全、FileBytesStore/Lease/StateCell 契约、W2A/W2B 真值通过。
- 工作树：git status 只显示 7 个 cli、6 个 tests、apk2hap-cli/rules/conversion-share.json、2 个新分析 docs、apk2hap-cli/rules/ui-mapping.json、apk2hap-cli/templates/kotlin-adapters、3 个新 tests；README/package/GitHub 无改动；无意外源码改动。3 份分析文档在 docs/（manual-reduction/ui-semantic-mapping；ui-headroom 被 docs ignore 规则忽略，属既有策略）。

## B11.6 最终发布建议

- **PASS**。8/8 工具修复、UI 代码/文档 v0.3、adapters、assess conservative 均通过；port #3 P1 已修复（默认 schema 假 PASS exit1 不 spawn，显式 1v1 PASS/1v2 FAIL）。
- 残留「只给 --fidelity-items 未给 --fidelity-field」可能仍走 NO_ITEMS，已记录为后续可选 P2，不阻塞本卡。public docs/推送不在本卡。

## B11.7 复跑命令

    cd /mnt/d/Project/arkts-port
    node --test apk2hap-cli/tests/
    node --test apk2hap-cli/tests/assess-conversion.test.ts apk2hap-cli/tests/gen-golden.test.ts apk2hap-cli/tests/extract-closure.test.ts       apk2hap-cli/tests/analyze-coupling.test.ts apk2hap-cli/tests/port.test.ts apk2hap-cli/tests/adapt-arkts.test.ts       apk2hap-cli/tests/verify-fidelity.test.ts apk2hap-cli/tests/ui-skeleton.test.ts apk2hap-cli/tests/kotlin-adapters.test.ts apk2hap-cli/tests/case.test.ts
    # BookHelp / port fidelity replacement / assess conservative 见 B11.1-B11.4

---

## 阶段 B-11 P1 确认（port fidelity schema 假 PASS，task-81/task-83）

- 复核时间：2026-11-10 12:02–12:20 +08:00；只复核 P1，不改其它结论。
- 复跑：apk2hap-cli/tests/port.test.ts **45/45**；node --test apk2hap-cli/tests/ 期望 **388/386/0/2**；apk2hap-cli/cases/legado fidelity **62/62、16/16**。

### 修复后的 port 行为（PASS）

    # golden: [{"scenario":"s1","result":[{"value":1}]}]
    # actual: [{"scenario":"s1","result":[{"value":2}]}]
    node apk2hap-cli/cli/port.ts --case out/review/b11p1-repl --stages fidelity --json
    # exit 1；stage FAIL；duration 1ms；未 spawn verify-fidelity
    # summary: FAIL：golden 使用数组字段 result（示例字段 value），默认 items=pages/field=text
    #          会 totalItems=0 → NO_ITEMS 假 PASS；请加 --fidelity-items result --fidelity-field value
    # metrics: fidelityPct=0 / totalItems=0 / schemaMismatch="true"（字符串；测试同）

    --fidelity-items result --fidelity-field value（golden 1 vs actual 1）
    # exit 0；PASS 保真度 100%（1/1），场景全等 1/1

    --fidelity-items result --fidelity-field value（golden 1 vs actual 2）
    # exit 1；FAIL 保真度 0%（0/1），场景全等 0/1

    node apk2hap-cli/cli/port.ts --case apk2hap-cli/cases/legado --stages fidelity --json
    # exit 0；PASS 100%（62/62），场景全等 16/16，actual=replay.ts

- 默认 schema 不匹配现在在 spawn 前 fail-closed（port 单测断言 calls/verify-fidelity.json 不存在）；显式字段后 1v1 PASS、1v2 FAIL，符合任务卡 #3。
- metrics 的 schemaMismatch 是字符串 "true"（不是 boolean），但字段语义/单测一致；不影响门禁结论，记为 P3 观察。
- 已知残留（不阻塞）：「只给 --fidelity-items 未给 --fidelity-field」可能仍走 NO_ITEMS；属默认范围外，记录为后续可选 P2。
- B-11 全部条件关闭，最终结论：**PASS**；可提交本地代码，public docs/推送不在本卡。

---

# 阶段 B-12：check / minimal closure / import type / UI v0.4

- 复核时间：2026-11-10 22:18–22:45 +08:00；只写本报告，public docs/推送不在本卡。
- 测试：scoped node --test apk2hap-cli/tests/ = 451 tests / 449 pass / 2 skip / 0 fail；任务卡期望 449/447/2（多 2 个通过用例，非失败；见 B12.6）。

## B12.0 交付物结论

| 项 | 结论 | 证据摘要 |
|---|---|---|
| apk2hap-cli/cli/check.ts | **PASS** | 6/6；真实 legado check exit1：normalBuild FAIL + probe 192 模块/1 ERROR/29 unreachable，错误为上游 @legado/jsengine 缺失；正确 fail-closed，不是工具假绿。 |
| minimal closure / stub | **PASS** | 37/37；BookHelp 226/23,329→27/3,599；ReadBook 246/26,388→49/8,330→stub-large 100 → 7,257；ReaderPaginator 1,075 行枚举桩（测试 real reader）；默认 22/3,079 不回归；两次 --json 相同。 |
| adapt import type | **PASS** | 29/29；类型-only→import type；混用/inline/default+named residual；幂等；legado reader 仅 1 条真混用，无 import type 构建错误（测试/真实 evidence）。 |
| ui-skeleton v0.4 | **PASS** | 18/18；rules v4 10 模板；construct 87/100/87.5；生成 280 行/stub 12；三页 build+probe 0/0（隔离副本）；不伪造行为。 |
| arkts-query / mcp | **PASS** | arkts-query 12/12；mcp 23/23。 |
| 工作树 | **PASS**（有记录） | 仅预期 apk2hap-cli/cli/tests/rules 变更 + 既有 B-13 sign-hap/arkts-query 新文件；README/package/GitHub 未改；无意外源码改动。 |

总判定：**PASS**。B-12 的 P0/P1 修复与真实 check fail-closed 均成立；唯一 P3 是测试总数比任务卡多 2 个（实际 451/449/2 vs 449/447/2），均为额外通过用例，不阻塞。

## B12.1 apk2hap-cli/cli/check.ts（PASS）

    node apk2hap-cli/cli/check.ts --project /mnt/d/Project/legado-with-MD3/harmony       --sdk .../linux --hvigor .../node_modules --json --report out/review/b12-check/report.json
    # exit 1；ok=false
    # normalBuild FAIL；probe 192 模块 / 1 ERROR / 0 WARN / 29 unreachable
    # error: Cannot find module '@legado/jsengine' or its corresponding type declarations.
    #        entry/src/main/ets/service/jsengine/JsEngineWorkerMain.ets:20:82
    # sourceFiles=193，entryReachable=164，unreachable=29；message normal build FAIL；probe FAIL；整体 FAIL

- 这是上游 harmony 工程缺 @legado/jsengine，不是 check 假绿；check 正确 fail-closed（正常构建/probe 任一 FAIL 都 exit1）。
- UP-TO-DATE warning、probe 全图、sourceFiles/entryReachable/unreachable 输出符合 help；6/6 单测覆盖成功/假绿/失败/超时/用法。

## B12.2 extract-closure minimal/stub（PASS）

    BookHelp：node apk2hap-cli/cli/extract-closure.ts --root .../legado-with-MD3       --entry app/src/main/java/io/legado/app/help/book/BookHelp.kt --minimal-closure --json
    # include 27 / includeLoc 3,599（默认 226 / 23,329）；minimalClosure=true

    ReadBook：--minimal-closure --stub-large 100
    # default 246 / 26,388；minimal 49 / 8,330；stub-large 后 effective 7,257；stubs 19
    # ReaderPaginator 1,075 行枚举可 type-stub（real reader 测试 ≤5 行桩）

- 默认 246/26,388（ReadBook）、22/3,079（ReaderPaginator）不回归；确定性两次 --json 相同；inflation 报告列 pulledBy/reasons/stubCandidate；--stub-large 只桩类型/枚举，无法安全桩记 manual。
- 单测 37/37，真实 reader 用例因环境 skip 时仍保留 fixture 覆盖。

## B12.3 adapt import type（PASS）

- apk2hap-cli/tests/adapt-arkts 29/29：类型-only 生成 import type；混用/值 import/inline/default+named 留 residual；--ets 幂等；legado reader 仅 1 条真混用，未出现 import type 构建错误。
- 代码审查：import type 只用于类型位置，值位置/混用保守跳过并 residual，符合“不猜”原则。

## B12.4 ui-skeleton v0.4（PASS）

- apk2hap-cli/tests/ui-skeleton 18/18；apk2hap-cli/rules/ui-mapping.json version=4、10 个 1:N 模板；construct 87/100/87.5；三页（About/List/Form）生成 280 行、stub 12，隔离副本 build+probe 0/0；1:N 模板占位/回调 TODO，不伪造行为。
- 真实三页 smoke 18/18，产物/指标合理。

## B12.5 arkts-query / mcp（PASS）

- arkts-query 12/12；mcp 23/23；无回归。

## B12.6 工作树与测试口径（PASS + P3）

- git status：7 个既有 cli、6 个 tests、apk2hap-cli/rules/ui-mapping/conversion 等预期改动；新增 apk2hap-cli/cli/check.ts、apk2hap-cli/cli/arkts-query.ts、apk2hap-cli/cli/sign-hap.ts、rules、3 个新 tests；README/package/GitHub 未改；无意外源码改动。
- **P3**：scoped 实际 451/449/2，任务卡期望 449/447/2；多 2 个通过用例（新增测试，不是回归），不影响 B-12 结论。

## B12.7 最终发布建议

- **PASS**（B-12 本地代码范围）。check fail-closed、minimal/stub、import type、UI v0.4、arkts-query/mcp 全部通过；唯一 P3 是测试总数多 2 个通过用例。public docs/推送不在本卡。

## B12.8 复跑命令

    cd /mnt/d/Project/arkts-port
    node --test apk2hap-cli/tests/
    node --test apk2hap-cli/tests/check.test.ts apk2hap-cli/tests/extract-closure.test.ts apk2hap-cli/tests/adapt-arkts.test.ts       apk2hap-cli/tests/ui-skeleton.test.ts apk2hap-cli/tests/arkts-query.test.ts apk2hap-cli/tests/mcp-server.test.ts
    # check / minimal / UI 真实命令见 B12.1-B12.4

---

# 阶段 B-13：sign-hap 签名 / 安装 / 启动 / 截图

- 复核时间：2026-11-10 22:18–22:40 +08:00；只写本报告，public docs/推送不在本卡。
- apk2hap-cli/tests/sign-hap.test.ts：**30/30 pass**；scoped node --test apk2hap-cli/tests/：**451/449/0/2**（与 B-12 口径一致）。
- 真实 AGC profile/keystore 未提供，未做真机安装；此项按任务卡为已知限制，不是工具假绿。

## B13.0 交付物结论

| 项 | 结论 | 证据摘要 |
|---|---|---|
| sign-app argv | **PASS** | 30/30 精确断言 java -jar hap-sign-tool.jar sign-app -mode localSign -keyAlias/-keyPwd/-appCertFile/-profileFile/-inFile/-outFile/-signAlg SHA256withECDSA/-keystoreFile/-keystorePwd/-compatibleVersion 9；--sign-alg/--compatible-version 可覆盖，非法值 exit 2。 |
| fail-closed | **PASS** | hap/profile/keystore/cert 必填；空文件/--out 等输入/--screenshot/--report 覆盖输入均 exit 2；缺 jar/java 或密码 env 变量 exit 2；签名 exit0 但无产物/空产物 exit 1；失败清理半成品，成功校验 bytes/sha256。 |
| 密码 redaction | **PASS** | --keystore-password/--key-password 支持 env:VAR；java argv 中真值，人类摘要/工具回显中替换 ***；未设置 env 只提示变量名，不打印密码。 |
| hdc 安装/启动/截图 | **PASS** | install -r / aa start -a -b / snapshot_display + file recv；9568320/9568257/9568276 均可操作提示；9568257 即使 hdc exit0 也按输出错误码失败；install 失败跳过 launch（launch skipped）；截图成功校验非空、失败清理空文件。 |
| exit 0/1/2 | **PASS** | 0 签名+所有请求步骤成功；1 签名/安装/启动/截图失败；2 用法/前置缺失；--json/--report 一致、无时间戳、相对路径保留。 |
| 限制文档 | **PASS** | help 明示：密码仍进 java argv/进程列表、无 hdc --target、profileSigned 默认、未跑 verify-app、不自动化 AGC 登录/Profile/UDID、不绕过签名。 |
| 工作树 | **PASS**（有记录） | 本轮仅新增 apk2hap-cli/cli/sign-hap.ts + apk2hap-cli/tests/sign-hap.test.ts；工作树同时保留 B-12 既有改动（未提交），README/package/GitHub 未改；无意外源码改动。 |

总判定：**PASS**。签名 CLI 的 argv、fail-closed、redaction、三类安装错误码与限制说明均通过；无真实 AGC profile 导致未做真机安装，已在 help/报告如实写明，不阻塞工具本身。

## B13.1 sign-app argv（PASS）

    java -jar hap-sign-tool.jar sign-app -mode localSign       -keyAlias <alias> -keyPwd <pwd> -appCertFile <cert> -profileFile <profile>       -inFile <unsigned.hap> -outFile <signed.hap> -signAlg SHA256withECDSA       -keystoreFile <p12> -keystorePwd <pwd> -compatibleVersion 9

- 30/30 测试逐项断言完整 argv；--sign-alg、--compatible-version 覆盖；非法 alg/version exit 2。
- 真实 SDK hap-sign-tool.jar 接受 argv（任务卡实测）；无真实 AGC profile 时假 profile 报 11015005，属材料问题，不是 argv 拼装错误。

## B13.2 fail-closed / redaction / 产物（PASS）

- 必填 hap/profile/keystore/cert；空文件/路径不存在/输出与输入相同/--screenshot 或 --report 覆盖输入均 exit 2，不调用 java。
- 缺 hap-sign-tool.jar（--tool/$HAP_SIGN_TOOL/SDK 自动发现）或 java 均 exit 2；env: 密码变量缺失只提示变量名。
- 签名 exit 0 但无产物/空产物 exit 1；成功校验输出存在、非空、bytes/sha256；旧产物先删并 warning。
- 密码只经 env:VAR 推荐路径传入；人类摘要/工具回显中 ***；help 明示 java argv 仍可能被同机进程列表看到。

## B13.3 hdc install / launch / screenshot（PASS）

- install：hdc install -r <signed.hap>；9568320 提示先签名，9568257 提示 AGC profile/信任链，9568276 提示 --bundle 生成 hdc uninstall；9568257 即使 hdc exit0 也按输出错误码失败。
- install 失败跳过 launch（报告 launch=skipped）；launch 单独可用；aa start -a ability -b bundle；10104001 提示先安装/核对名称。
- screenshot：snapshot_display + file recv；成功校验本地非空；失败清理空文件。
- exit 0/1/2 与 report schema 一致；--json/--report 内容一致、无时间戳、相对路径保留。

## B13.4 限制（PASS，如实记录）

- 密码仍在 java argv/进程列表；工具不自动化 AGC 登录、profile 创建、UDID 注册；无 hdc --target（依赖 hdc 当前 target）；profileSigned 默认；未跑 verify-app。
- 未提供真实 AGC profile/keystore，因此未做真机安装/启动/截图；这是材料限制，不是工具失败。建议后续用真实 AGC 材料跑一次 install+launch 验收。

## B13.5 最终发布建议

- **PASS**（B-13 本地代码范围）。sign-hap 30/30、scoped 451/449/2；argv/fail-closed/redaction/错误码/限制全部符合；无真实 AGC 材料未做真机步骤，已文档化，不阻塞。
- public docs/推送不在本卡。

## B13.6 复跑命令

    cd /mnt/d/Project/arkts-port
    node --test apk2hap-cli/tests/sign-hap.test.ts
    node --test apk2hap-cli/tests/
    # sign-app argv / env 密码 / 9568320/9568257/9568276 / 截图失败见 apk2hap-cli/tests/sign-hap.test.ts 30 例

---

# 阶段 B-14：corpus / gen-golden .java / 平台规则

- 复核时间：2026-11-10 22:59–23:20 +08:00；public docs/推送不在本卡。
- 测试：scoped node --test apk2hap-cli/tests/ = 481/479/0/2；corpus 19/19、gen-golden 44/44、arkts-query 14/14。

## B14.0 交付物结论

| 项 | 结论 | 证据摘要 |
|---|---|---|
| apk2hap-cli/cli/corpus.ts | **PASS** | sample head/tail/random/stratified（同 seed 逐字节相同；stratified 需 --key，help 已写）；filter AND；diff key/fields/onlyA/onlyB；同文件 exit0、差异 exit1、未知参数 exit2；输入 hash 不变；零依赖。 |
| gen-golden .java | **PASS** | 纯 Java javac→java 实测 golden 两次 sha 相同；报告 javaFiles/kotlinFiles/javaCommand/compileCommands/classpath/compilePasses 齐全；Kotlin 35 用例不回归；混合 javac→kotlinc / kotlinc→javac 两遍测试通过。 |
| 平台规则 | **PASS** | apk2hap-cli/rules/arkts-rules.json 共 11 条（7 compiler + 4 platform）；arkts-query --kind rule/platform/all + query Reflect/worker/AppFreeze/ohpm 均命中；--build 索引 10,919 API/7 apk2hap-cli/rules/4 platform/12 mappings；旧 7 条不回归。 |
| 工作树 | **PASS** | 仅 apk2hap-cli/cli/corpus.ts、gen-golden、arkts-query、apk2hap-cli/rules/arkts-rules.json、tests 变更；README/package/GitHub 未改；无意外源码改动。 |

总判定：**PASS**。corpus、Java gen、混合编译、平台规则查询与工作树均通过；无阻塞项。

## B14.1 apk2hap-cli/cli/corpus.ts（PASS）

    head/tail/random/stratified（--seed 7，stratified --key g）→ 同输入重复 sha 相同
    filter --where g=a --where v=x → 仅 id=1（AND）
    diff 同文件 exit0；与 filter 结果 diff exit1；输入文件 hash 未变

- stratified 无 --key 时 exit2 并提示需要 --key；help 已写明（不是缺陷）。
- 支持 json/jsonl/tsv/txt；diff 按 key/fields，输出 same/diff/onlyA/onlyB；零依赖，无写输入。

## B14.2 gen-golden .java / 混合（PASS）

    node apk2hap-cli/cli/gen-golden.ts --lang jvm --src out/review/b14-java/src --main .../Main.java ...
    # exit 0；javaFiles=1/kotlinFiles=0；javaCommand=javac
    # compileCommands=[javac -d .../classes .../Main.java]；classpath=[.../classes]
    # compilePasses=[{compiler:javac,exitCode:0}]；golden sha ccf6b7be…；两次 golden 相同

- 44/44 单测：纯 Java、Java+Kotlin（javac 失败回退 kotlinc→javac）、Kotlin 不回归、javac 缺失/失败、--java/--java-args、真实纯 Java/真实混合两遍；--manual-extractions 兼容。
- 报告字段 javaFiles/kotlinFiles/javaCommand/compileCommands/classpath/compilePasses 均实测存在；Kotlin 35 用例不回归。

## B14.3 平台规则 / arkts-query（PASS）

    apk2hap-cli/rules/arkts-rules.json：total 11 = rule 7 + platform 4
    --kind all --query Reflect → rules 7/platform 4/results 2（reflect-apply 等）
    --query worker → results 33；--query AppFreeze → main-thread-js 等；--query ohpm → no-ohpm-cli
    --kind rule --query arkts-no-as-const → 1 条；--kind platform --query worker → 2 条
    counts: api 10919 / rules 7 / platform 4 / mappings 12

- 7 条旧编译器规则保留；4 条平台规则（reflect/worker/AppFreeze/ohpm 等）可查；--build 索引确定性由 14 单测覆盖。
- --kind rule/platform 单独无 query 时 exit2“缺少查询”，与 help 一致；任务要求的是 kind + query，已逐项实测。

## B14.4 工作树 / 提交清单（PASS）

- git status 仅 apk2hap-cli/cli/corpus.ts（新）、gen-golden/arkts-query/rules/arkts-rules.json、3 个 tests 变更；README/package/GitHub 未改；无意外源码改动。
- 提交清单与任务卡一致：corpus + gen-golden .java/混合 + 平台规则 11 条；无额外文件。

## B14.5 最终发布建议

- **PASS**（B-14 本地代码范围）。corpus 19/19、gen-golden 44/44（真实纯 Java 稳定）、arkts-query 14/14、scoped 481/479/2；无阻塞项。public docs/推送不在本卡。

## B14.6 复跑命令

    cd /mnt/d/Project/arkts-port
    node --test apk2hap-cli/tests/corpus.test.ts apk2hap-cli/tests/gen-golden.test.ts apk2hap-cli/tests/arkts-query.test.ts
    node --test apk2hap-cli/tests/
    node apk2hap-cli/cli/corpus.ts sample --input out/review/b14-corpus/in.jsonl --n 2 --seed 7 --strategy stratified --key g --json
    node apk2hap-cli/cli/gen-golden.ts --lang jvm --src out/review/b14-java/src --main out/review/b14-java/src/Main.java --out out/review/b14-java/golden --json
    node apk2hap-cli/cli/arkts-query.ts --kind all --query Reflect --json

---

# 阶段 B-15：apk2hap 重命名 / 重组 / 结构 / 大常量 / 旧名清理

- 复核时间：2026-11-11 11:07–11:35 +08:00；public docs/推送不在本卡；@legado/jsengine 缺失属上游依赖，不在本卡。
- 测试：scoped node --test apk2hap-cli/tests/ = 489/487/0/2；targeted mcp 23/23、big-const 8/8、corpus 19/19、port 45/45、ui-skeleton 18/18、gen-golden 44/44。

## B15.0 交付物结论

| 项 | 结论 | 证据摘要 |
|---|---|---|
| 身份重命名 | **PASS** | package name=apk2hap；repository/homepage=Han-Haocheng/apk2hap；README/README.zh-CN 标题 apk2hap；docs/positioning.md 存在；apk2hap-cli/skills/apk2hap-cli/SKILL.md+en；MCP SERVER_NAME=apk2hap。 |
| 旧名清理 | **PASS** | apk2hap-cli/src/cli/tests/skills/package/README 无 arkts-port/arkts_port；仅 positioning/project-structure 以“原名/仓库目录”历史说明出现。 |
| 重组 | **PASS** | apk2hap-cli/src/ 10 域 24 实现；apk2hap-cli/cli/ 26 入口（24 wrapper + mcp/big-const）；24/24 wrapper --help exit0；port fidelity 62/62、16/16；import 图 24 文件 0 循环；mcp/big-const 未迁（按卡）。 |
| 结构文档 | **PASS** | docs/project-structure.md 297 行；当前/目标树、10 层、old→new 25/25、依赖规则、phase1/phase2、不做清单齐全。 |
| big-const | **PASS** | 8/8；只扫描不改写；legado 实测 3 处 1,301,226 B，S2TDict 1,087,944 B（1.038 MiB），T2SDict 143,176 B、BookSourceUtils 70,106 B；loader 建议可用。 |
| 工作树 | **PASS** | README/README.zh-CN/docs/package/src/cli/tests/skills/THIRD_PARTY_LICENSES 预期变更；apk2hap-cli/src/ 未跟踪待提交；无 remote/push；无意外文件。 |

总判定：**PASS**。重命名/重组/结构/大常量/旧名清理均通过；无阻塞项。

## B15.1 身份与旧名（PASS）

- package.json：name apk2hap、repository git+https://github.com/Han-Haocheng/apk2hap.git、homepage 同；20 scripts。
- README/README.zh-CN 标题 # apk2hap，定位“source-level APK→HAP migration pipeline”；docs/positioning.md；apk2hap-cli/skills/apk2hap（SKILL.md + SKILL.en.md）；MCP SERVER_NAME=apk2hap。
- grep apk2hap-cli/src/cli/tests/skills/package/README 无旧名；HANDOFF/positioning/project-structure 保留“原名 arkts-port/仓库目录仍 arkts-port”历史说明，符合任务允许范围。

## B15.2 apk2hap-cli/src/ 10 域 + cli wrapper（PASS）

    apk2hap-cli/src/ 10 域：adapters arkts build closure device golden inventory orchestration reporting ui
    24 个实现 .ts；cli 26 入口 = 24 wrapper + mcp-server + big-const
    24/24 wrapper --help exit0
    import 图：24 files / 0 cycles
    port --case apk2hap-cli/cases/legado --stages fidelity → PASS 100%（62/62，16/16）

- wrapper 仅 re-export 实现（如 apk2hap-cli/cli/port.ts → apk2hap-cli/src/orchestration/port.ts），CLI 契约不变；tests 仍通过 cli 入口运行。
- mcp-server.ts 与 big-const.ts 未迁，按任务卡；结构文档标 mcp phase2、big-const 单列不在 25。
- apk2hap-cli/src/ 10 域、24 实现对结构文档 §4/§5；依赖方向符合层规则（未发现反向 import/循环）。

## B15.3 docs/project-structure.md（PASS）

- 297 行：项目名/定位、当前树/目标树、10 层职责、old→new 25/25 映射、依赖规则、phase1 迁 24 + phase2 mcp、验收标准、不做清单。
- 25/25 行数=25；big-const 明确不在 25 内；工具名保留 arkts-*，项目名 apk2hap，区分正确。

## B15.4 big-const（PASS）

    node apk2hap-cli/cli/big-const.ts --root /mnt/d/Project/legado-with-MD3 --threshold 65536 --ext ts,ets --json
    # 8/8 单测；exit 0；只扫描不改写
    # scannedFiles 2200；findings 3；totalBytes 1,301,226
    # S2TDict.ets 1,087,944 B（array，line 6）
    # T2SDict.ets 143,176 B；BookSourceUtils.ets 70,106 B
    # 每条给 suggestion（rawfile/JSON 或 resource/rawfile）

- 任务卡“194 文件”指目标子集；tool 对 legado 全目录扫描 2200 文件仍只命中 3 处，与 1,301,226/S2TDict 1,087,944 一致。
- 只扫描不改写；loader-template 仅输出建议，不自动生成/替换常量。

## B15.5 工作树 / 提交清单（PASS）

- git status：M HANDOFF/README/README.zh-CN/THIRD_PARTY_LICENSES/docs/package/cli/tests；D 旧 apk2hap-cli/skills/arkts-port；?? apk2hap-cli/src/、apk2hap-cli/cli/big-const、docs/positioning、docs/project-structure、apk2hap-cli/skills/apk2hap、apk2hap-cli/tests/big-const。
- apk2hap-cli/src/ 未跟踪待提交；无 remote/push 操作；无意外文件/生成物。
- 提交清单与任务卡一致：重命名/重组/结构/大常量/旧名清理；public docs/推送不在本卡。

## B15.6 最终发布建议

- **PASS**（B-15 本地代码范围）。身份/旧名/重组/结构文档/big-const/工作树均通过；24 wrapper 全 help、port 62/62、0 循环依赖、25/25 映射。无阻塞项。

## B15.7 复跑命令

    cd /mnt/d/Project/arkts-port
    node --test apk2hap-cli/tests/
    node --test apk2hap-cli/tests/mcp-server.test.ts apk2hap-cli/tests/big-const.test.ts apk2hap-cli/tests/corpus.test.ts       apk2hap-cli/tests/port.test.ts apk2hap-cli/tests/ui-skeleton.test.ts apk2hap-cli/tests/gen-golden.test.ts
    node apk2hap-cli/cli/port.ts --case apk2hap-cli/cases/legado --stages fidelity --json
    node apk2hap-cli/cli/big-const.ts --root /mnt/d/Project/legado-with-MD3 --threshold 65536 --ext ts,ets --json
    # wrapper help / 循环依赖脚本见 B15.2

---

# 阶段 B-16：transcribe-pack / dependency-advisor / resource-map / UI v0.5

- 复核时间：2026-11-11 11:39–12:05 +08:00；public docs/推送不在本卡；@legado/jsengine 缺失属上游依赖。
- 测试：scoped node --test apk2hap-cli/tests/ = 513/511/0/2；targeted transcribe-pack 7/7、dependency-advisor 11/11、resource-map 5/5、ui-skeleton 19/19。

## B16.0 交付物结论

| 项 | 结论 | 证据摘要 |
|---|---|---|
| transcribe-pack | **PASS** | 9/9；真实 BookHelp 闭包 agentSlots 451 / unique 451；6 对重载各自不同 ID（file+line 可定位）；两次 JSON/prompt 逐字节相同；合成 3 重载 3/3；重复 ID fail-fast exit1。 |
| dependency-advisor | **PASS** | 11/11；legado 228 deps：auto3/partial5/manual207/none13/blocked1（Firebase）；Room/Gson/OkHttp/Compose 基础依赖均 none；agentAction 可操作；零 AI/离线；无编造 OHPM。 |
| resource-map | **PASS** | 5/5；legado 20 activities/11 services/1 receiver/4 providers；permissions mapped4/manual15；strings 14,657/colors 907；agentActions100；--out 不写输入、不猜 srcEntry/主题。 |
| UI v0.5 | **PASS** | 19/19；三页 construct 87/100/87.5、生成313行、agentSlots0（三页无 Canvas/复杂状态），manualPoints20/18/22；fixture agentSlots22；build/probe 0/0（既有真实三页证据）；不承诺行为。 |
| 工作树 | **PASS** | 仅 apk2hap-cli/src/cli/tests/rules 预期变更；README/package/GitHub 未改；无 push；apk2hap-cli/src/ 新实现待提交；无意外文件。 |

总判定：**PASS**（B-16b 复验后）。dependency-advisor/resource-map/UI v0.5/工作树 PASS；transcribe-pack P1 已修，真实闭包 451/451 unique、重载 ID 可定位、确定性保持。port 接入为 follow-up，不阻塞本卡。

## B16.1 transcribe-pack（PASS；B-16b 已修复 P1）

    node apk2hap-cli/cli/transcribe-pack.ts --closure .refs/closure-bookhelp \
      --out out/review/b16-transcribe --json
    # exit0；files185/symbols403/risks1631/manualPoints453
    # editPlan.counts: auto24 / agent379 / blocked0 / agentSlots451
    # batch.instruction 只填 agentSlots（按槽填写）
    # 实测 batch.slotIds.length=451，new Set(slotIds).size=445
    # 重复：as-267/as-313/as-376/as-377/as-410/as-420 各 2 次
    # 例如 as-267：contentClipRect 两处（line 78 / 102），file+symbol 相同
    # 两次 --out 的 JSON sha 相同（2443e5a0…），可复现

- 以下为修复前记录（B-16b 已关闭）：真实闭包（185 文件）曾出现 451 slots / 445 unique，重复 ID 使第二处重载无法唯一寻址。修复后实测 451/451 unique，6 对重载均有两个不同 ID 且按 file+line 定位；合成 3 重载 3/3；两次 JSON/prompt 逐字节相同。
- 建议：slot ID 以 file+line+symbol（或稳定序号）唯一化，batch.slotIds 与 editPlan.files[].agent[] 一致；新增一个含同名重载的真实/合成闭包回归测试，断言 unique===counts.agentSlots，并保证 prompt/task 按 ID 可唯一回填。
- 其它：prompt/task 同输入逐字节相同；auto/agent/blocked 分类、最小符号范围、token 预算、缺 golden/rules 的 fail-safe 由 7 单测覆盖；未调用 LLM、未改源码；port 未接入属本卡明确 follow-up，不作为 P1。

## B16.2 dependency-advisor（PASS）

    node apk2hap-cli/cli/dependency-advisor.ts --root /mnt/d/Project/legado-with-MD3 --out out/review/b16-dep --json
    # dependencies 228；byStatus auto3/partial5/manual207/none13；blocked1
    # blocked：com.google.firebase（闭源云服务，无本地等价）
    # androidx.room / com.google.code.gson / com.squareup.okhttp3 / androidx.compose 基础 ID → none
    # 其它 okhttp/compose 集成包 → manual（合理区分，未把所有包含前缀都判 none）
    # agentAction 给出最小待办（确认系统 API/自研替代，无等价则改判 none）

- 零 AI/离线、纯确定性；无 OHPM 编造；源码只读；同输入确定性由 11 单测覆盖。

## B16.3 resource-map（PASS）

    node apk2hap-cli/cli/resource-map.ts --project /mnt/d/Project/legado-with-MD3 --out out/review/b16-resource --json
    # activities20/services11/receivers1/providers4
    # permissionsMapped4 / permissionsManual15
    # strings14657 / colors907 / themes21 / styles6 / drawables231 / layouts45
    # agentActions100；conflicts1/missing1 明确报告
    # --out 在 Android 工程外；不写输入；不猜 srcEntry/主题

- 5/5 单测覆盖 manifest/res、权限 manual、冲突/missing、输出守卫；零 AI。

## B16.4 UI v0.5（PASS）

- 19/19 单测；三页 construct 87/100/87.5；生成313行；三页 agentSlots0（无 Canvas/复杂状态），manualPoints20/18/22；fixture agentSlots22；既有真实三页 build/probe 0/0；不承诺像素/行为等价。

## B16.5 工作树 / 提交清单（PASS）

- git status：M apk2hap-cli/rules/ui-mapping.json、apk2hap-cli/src/ui/ui-skeleton.ts、apk2hap-cli/tests/ui-skeleton.test.ts；?? apk2hap-cli/cli/transcribe-pack、apk2hap-cli/cli/dependency-advisor、apk2hap-cli/cli/resource-map、apk2hap-cli/src/adapters/*、apk2hap-cli/src/transcription/、三个新 tests。
- README/package/GitHub 未改；无 push；无意外文件；新工具/实现待提交。port 接入未做，按卡为 follow-up。

## B16.6 最终发布建议

- **PASS**（B-16b 后）。三块工具 PASS；transcribe-pack P1 已修复并回归（9/9、真实 451/451、重载可定位、fail-fast 不变量）。port 接入与 public docs/推送不在本卡。

## B16.7 复跑命令

    cd /mnt/d/Project/arkts-port
    node --test apk2hap-cli/tests/
    node --test apk2hap-cli/tests/transcribe-pack.test.ts apk2hap-cli/tests/dependency-advisor.test.ts \
      apk2hap-cli/tests/resource-map.test.ts apk2hap-cli/tests/ui-skeleton.test.ts
    node apk2hap-cli/cli/transcribe-pack.ts --closure /mnt/d/Project/legado-with-MD3/.refs/closure-bookhelp --out out/review/b16-transcribe --json
    # 用 node -e 检查 new Set(editPlan.batch.slotIds).size 是否等于 counts.agentSlots

---

# 阶段 B-16b：transcribe-pack P1 复验

- 复核时间：2026-11-11 11:50–12:05 +08:00；public docs/推送不在本卡；port 接入仍 follow-up。
- 测试：apk2hap-cli/tests/transcribe-pack.test.ts **9/9**；scoped node --test apk2hap-cli/tests/ = **515/513/0/2**；dependency-advisor 11/11、resource-map 5/5、ui-skeleton 19/19 无回归。

## B16b.0 结论

| 项 | 结论 | 证据摘要 |
|---|---|---|
| slot ID 唯一性 | **PASS** | 真实 BookHelp 闭包 185 文件：agentSlots 451 / slotIds 451 / unique 451；无重复。 |
| 6 对重载 | **PASS** | contentClipRect(78/102)、digest(37/40)、fromJsonObject(61/82)、fromJsonArray(70/92)、HashMap(3/12)、replaceMapped(8/54)：每对两个不同 ID，且可按 file+line 定位。 |
| 确定性 | **PASS** | 两次运行 transcription-task.json 与 prompt.md 均逐字节相同；JSON sha 9e59351e…；slot 计数不变（auto24/agent379/blocked0/agentSlots451）。 |
| fail-fast / 合成 3 重载 | **PASS** | 合成 Overloads.kt 3 个同名 dup → 3 slots / 3 unique，line 3/4/5，ID 格式 as-[0-9a-f]{8}；重复 ID 触发 RuntimeFailure（agentSlot ID 不唯一）→ exit1，不静默出包。 |
| 回归 | **PASS** | dependency-advisor 11/11、resource-map 5/5、ui-skeleton 19/19；scoped 515/513/2。 |
| 工作树 | **PASS** | 本轮 B-16b 仅改 apk2hap-cli/src/transcription/transcribe-pack.ts + apk2hap-cli/tests/transcribe-pack.test.ts；README/package/GitHub 未改；无 push。 |

总判定：**PASS**。B-16 的唯一 P1 已关闭；真实闭包 451/451 unique、6 对重载可定位、两次 JSON/prompt 逐字节相同、合成 3 重载 3/3、重复 ID fail-fast；其它三块无回归。port 接入仍为 follow-up。

## B16b.1 真实 BookHelp slot ID

    node apk2hap-cli/cli/transcribe-pack.ts --closure /mnt/d/Project/legado-with-MD3/.refs/closure-bookhelp       --out out/review/b16b-a --json
    # files185/summary symbols403；editPlan.counts auto24/agent379/blocked0/agentSlots451
    # slotIds 451 / unique 451；dups []
    # 两次 JSON sha 9e59351e7178740768fe37e390a42f219a30fc631a42391daee4a5dbf63df969
    # prompt.md sha 030df24d…；transcription-task.json 同 sha

重载样例（ID 各自不同、file+line 可定位）：
- contentClipRect: as-55b05489(line78) / as-c616d5b9(line102)
- digest: as-bc52cd36(37) / as-b9ae087e(40)
- fromJsonObject: as-eaece41a(61) / as-f95efa9b(82)
- fromJsonArray: as-93f6cb49(70) / as-58922088(92)
- HashMap: as-341cdc3b(3) / as-ebcad6cc(12)
- replaceMapped: as-0a75c396(8) / as-6bf71c63(54)

## B16b.2 fail-fast / 合成重载

- 单测新增 Overloads.kt（3 个同名 dup）→ 3 slots / 3 unique；line 3/4/5；ID 符合 as-[0-9a-f]{8}；slotIds 与 agentSlots 一一对应。
- 实现 ID = sha1(file + line + symbol + occurrence) 截断 8hex；usedIds 冲突自动加长；最终 invariant：new Set(slotIds).size !== length → RuntimeFailure（agentSlot ID 不唯一）→ exit1，不写/不静默出包。
- 真实 BookHelp 已从修复前 451/445 变为 451/451；6 对重载均保留，且两处可按 file+line 区分。

## B16b.3 回归 / 工作树

- dependency-advisor 11/11、resource-map 5/5、ui-skeleton 19/19；scoped 515/513/2。
- 本轮仅 apk2hap-cli/src/transcription/transcribe-pack.ts + apk2hap-cli/tests/transcribe-pack.test.ts 变更；README/package/GitHub 未改；无 push；port 接入仍 follow-up。

## B16b.4 最终发布建议

- **PASS**（B-16b 本地代码范围）。B-16 P1 已关闭；真实闭包 451/451 unique、6 对重载可定位、确定性保持、fail-fast 不变量存在；其它三块无回归。public docs/推送与 port 接入不在本卡。

## B16b.5 复跑命令

    cd /mnt/d/Project/arkts-port
    node --test apk2hap-cli/tests/transcribe-pack.test.ts
    node --test apk2hap-cli/tests/
    node --test apk2hap-cli/tests/dependency-advisor.test.ts apk2hap-cli/tests/resource-map.test.ts apk2hap-cli/tests/ui-skeleton.test.ts
    node apk2hap-cli/cli/transcribe-pack.ts --closure /mnt/d/Project/legado-with-MD3/.refs/closure-bookhelp --out out/review/b16b-a --json
    # 检查 new Set(editPlan.batch.slotIds).size === editPlan.counts.agentSlots

    node apk2hap-cli/cli/dependency-advisor.ts --root /mnt/d/Project/legado-with-MD3 --out out/review/b16-dep --json
    node apk2hap-cli/cli/resource-map.ts --project /mnt/d/Project/legado-with-MD3 --out out/review/b16-resource --json

---

# 阶段 B-17：port 接入 / AI-touch / 依赖与资源收窄 / agentSlots 分析

- 复核时间：2026-11-11 13:49–14:20 +08:00；public docs/推送不在本卡；@legado/jsengine 缺失属上游依赖。
- 测试：scoped node --test apk2hap-cli/tests/ = 528/526/0/2；port 49/49、ai-touch 7/7、dependency-advisor 12/12、resource-map 6/6、transcribe-pack 9/9。

## B17.0 交付物结论

| 项 | 结论 | 证据摘要 |
|---|---|---|
| port --transcribe-pack | **PASS** | 49/49；默认 off 不生成 transcription 字段/不 spawn；on 生成 task/prompt，report.transcription counts 正确且 --json 同步；缺 closure/坏输入 exit1；两次 task/prompt/counts 相同、不改源码。 |
| ai-touch | **PASS** | 7/7；真实三来源聚合 deterministicLines 1643 / agentLines 95668 / blockedLines 6 / agentSlotCount 942 / aiBatches 3 / aiCalls 3 / tokens 783465；缺 --ui 仅 warning；零 AI/离线；同输入确定。 |
| dependency-advisor | **PASS** | 12/12；legado 225 deps：auto6/partial63/manual1/none155/blocked1（Firebase）；Room/Gson/OkHttp/Compose 基础 ID 仍 none；manual 依赖有最小 agentAction；无编造 OHPM。 |
| resource-map | **PASS** | 6/6；20 activities/11 services/1 receiver/4 providers；permissions 6（mapped6/manual11）；strings14657/colors1492；agentActions 100→16（收窄）；permissions/themes 不猜。 |
| agentSlots 分析文档 | **PASS** | docs/agent-slot-reduction.md 311 行；基线 451/16,976/55,370、101-126 可模板化、350/325 收益、主桶 451/16,976/55,370 对账；输入指向 b16b-a/dep/resource/UI 报告。 |
| 工作树 | **PASS** | 仅 apk2hap-cli/src/cli/tests/docs 预期变更；README/package/GitHub 未改；无 push；无意外文件。 |

总判定：**PASS**。port 接入默认不回归、ai-touch 聚合/缺输入/确定性、dependency/resource 收窄、分析文档数字均可复跑；无阻塞项。

## B17.1 port --transcribe-pack（PASS）

    port 默认：--transcribe-pack 关闭 → report 无 transcription 字段、不调用 transcribe-pack
    port 开启：--stages fidelity --src <dir> --transcribe-pack --transcribe-out <out>
      # 生成 transcription-task.json + prompt.md
      # report.transcription = { enabled:true, taskPath, promptPath, counts{auto,agent,blocked,agentSlots} }
      # --json 与 report 文件一致
    缺 closure/坏输入：exit1，stderr「转录任务生成失败」，不静默通过
    两次运行：task/prompt/counts 相同，src 目录 hash 不变

- 默认 off 不 spawn、不写字段；on 的 counts 来自真实 transcribe-pack；fail-closed 与确定性由 4 个 port 测试覆盖（总 49/49）。

## B17.2 ai-touch（PASS）

    node apk2hap-cli/cli/ai-touch.ts --transcription out/review/b16b-a/transcription-task.json \
      --deps out/review/b17-dep.json --resource out/review/b17-resource.json \
      --out out/review/b17-ai --json
    # exit0；deterministicLines 1643 / agentLines 95668 / blockedLines 6
    # agentSlotCount 942 / aiBatches 3 / aiCallsEstimate 3 / tokensEstimate 783465
    # warning：未提供 --ui（可缺省；该来源计 0）
    # 空输入：0/0 + 四条 warning，仍 exit0，不编造

- 只读报告 JSON，不读源码正文、不联网、零 AI；四类来源齐全时按来源/byModule 汇总；同输入两次输出相同（7/7 测试含部分/缺失/空输入、确定性、--json/--md/--out、错误码）。

## B17.3 dependency-advisor 收窄（PASS）

    node apk2hap-cli/cli/dependency-advisor.ts --root /mnt/d/Project/legado-with-MD3 --out out/review/b17-dep --json
    # dependencies 225；gradleFiles5/versionCatalogs1/sourceFiles2650
    # byStatus auto6 / partial63 / manual1 / none155；blocked1（com.google.firebase）
    # androidx.room / com.google.code.gson / com.squareup.okhttp3 / androidx.compose → none
    # manual 仍拆 agentAction；partial/none 给系统/自研候选，不伪造 OHPM

- 与 B-16（manual207/none13）相比是确定性重分类：AndroidX/平台/未知规则按 12 个单测固定；Room/Gson/OkHttp/Compose 基础 ID 仍 none；不写源码，输入只读。

## B17.4 resource-map 收窄（PASS）

    node apk2hap-cli/cli/resource-map.ts --project /mnt/d/Project/legado-with-MD3 --out out/review/b17-resource --json
    # activities20/services11/receivers1/providers4
    # permissions6 / permissionsMapped6 / permissionsManual11
    # strings14657 / colors1492 / themes24 / styles6 / drawables231 / layouts45
    # agentActions 16（B-16 100；收窄为 srcEntry/label/component 属性/feature 等最小项）
    # conflicts1/missing1 明确；--out 在工程外；不写输入

- 权限/主题/srcEntry 仍不猜：srcEntry 作为 agentAction 列出 20 个 ability，不自动生成模块路径；主题只列 manual/资源，不伪造映射。

## B17.5 docs/agent-slot-reduction.md（PASS）

- 311 行；输入 b16b-a/transcription-task.json（185 文件、403 符号、451 slots、16,976 行、55,370 token）、b16-dep、b16-resource、b16-ui；主桶合计 451/16,976/55,370 对账；T1-T5 模板槽数/行数/token 与 101-126 区间、451→350/325、manualPoints 453→352/327、agentLines/token 收益均可由文档公式复算。
- 只分析不实现；明确 blocked/复杂类别，不承诺 golden/lint/reach 已通过。

## B17.6 工作树 / 提交清单（PASS）

- git status：M apk2hap-cli/src/adapters/dependency-advisor.ts、apk2hap-cli/src/adapters/resource-map.ts、apk2hap-cli/src/orchestration/port.ts、tests 对应 3 个；?? apk2hap-cli/cli/ai-touch.ts、apk2hap-cli/src/reporting/ai-touch.ts、apk2hap-cli/tests/ai-touch.test.ts、docs/agent-slot-reduction.md。
- README/package/GitHub 未改；无 push；无意外文件；新工具/实现待提交。

## B17.7 最终发布建议

- **PASS**（B-17 本地代码范围）。port 接入默认/开启/fail-closed、ai-touch 聚合/缺输入/确定性、dependency/resource 收窄、分析文档数字均通过。public docs/推送不在本卡。

## B17.8 复跑命令

    cd /mnt/d/Project/arkts-port
    node --test apk2hap-cli/tests/
    node --test apk2hap-cli/tests/port.test.ts apk2hap-cli/tests/ai-touch.test.ts apk2hap-cli/tests/dependency-advisor.test.ts \
      apk2hap-cli/tests/resource-map.test.ts apk2hap-cli/tests/transcribe-pack.test.ts
    node apk2hap-cli/cli/ai-touch.ts --transcription out/review/b16b-a/transcription-task.json \
      --deps out/review/b17-dep.json --resource out/review/b17-resource.json --out out/review/b17-ai --json
    node apk2hap-cli/cli/dependency-advisor.ts --root /mnt/d/Project/legado-with-MD3 --out out/review/b17-dep --json
    node apk2hap-cli/cli/resource-map.ts --project /mnt/d/Project/legado-with-MD3 --out out/review/b17-resource --json


























---

# 阶段 B-18：C1/C4 codemod（transcribe-pack 下沉）

- 复核时间：2026-11-11 15:18–15:35 +08:00；public docs/推送不在本卡；@legado/jsengine 缺失属上游依赖。
- 测试：apk2hap-cli/tests/transcribe-pack.test.ts **10/10**；scoped node --test apk2hap-cli/tests/ = **529/527/0/2**。

## B18.0 结论

| 项 | 结论 | 证据摘要 |
|---|---|---|
| C1/C4 codemod | **PASS** | 真实 BookHelp：agentSlots 427 / unique 427 / dups []；C1 import-annotation 19；C4 7 槽（enum4+const2+interface1）；auto 48/autoLines 206；agentLines 16,905；manualPoints 429；agentSlotTokens 53,271。 |
| 保守 guard | **PASS** | BaseBook/RuleDataInterface 默认方法体、BaseRssArticle 默认方法、PrivateUnlockTarget sealed+嵌套 data class 均为 agent（auto=0/agent=1）；不硬凑 auto。 |
| 文档对账 | **PASS** | docs/agent-slot-reduction.md 已对齐 427、C4 7、16,905、48、206、429、53,271；明确默认方法体/sealed 不 auto，423 需把默认方法体转 residual，属“改数字不是减 AI”。 |
| 确定性/源码 | **PASS** | 两次 JSON sha f884c01c…、prompt sha e8714bec… 逐字节相同；closure 文件树 hash 前后一致（b2127255…），源码未改。 |
| 工作树 | **PASS** | 仅 M docs/agent-slot-reduction.md、apk2hap-cli/src/transcription/transcribe-pack.ts、apk2hap-cli/tests/transcribe-pack.test.ts；README/package/GitHub 未改；无 push。 |

总判定：**PASS**。C1 19 条、C4 7 槽、BookHelp 427/427 unique、默认方法体 guard、文档数字与源码只读均成立；无阻塞项。

## B18.1 真实 BookHelp 结果（PASS）

    node apk2hap-cli/cli/transcribe-pack.ts --closure .refs/closure-bookhelp --out out/review/b18-final-a --json
    # files185/symbols403/risks1631
    # auto48 / agent374 / blocked0 / agentSlots427
    # autoLines206 / agentLines16905 / manualPoints429
    # tokenBudget.agentSlotTokens 53271
    # slotIds 427 / unique 427 / dups []

- autoTemplates：import-annotation 19（C1）、enum 15（含 C4 4）、const 9（含 C4 2）、interface-skeleton 5（含 C4 1）。
- C1 19/19：注解 import 槽全部自动删除；C4 实际 7 槽 = enum4 + const2 + interface1。
- 两次 JSON sha f884c01c9cf6fa263cfc6b479dba6092615eff94e82dbbd9033d77f36451d03a；prompt sha e8714bec…；均逐字节相同。
- closure 文件树 hash 前后 b2127255f197f05e32794fedd04f6c68d52cbde68f3a74ba9feb86d94eb15b68，源码未改。

## B18.2 保守 guard（PASS）

- BaseBook（默认方法体）：auto 0 / agent 1。
- RuleDataInterface（默认方法体）：auto 0 / agent 1。
- BaseRssArticle（默认方法/旧 auto）：auto 0 / agent 1（回退）。
- PrivateUnlockTarget（sealed+嵌套 data class/旧 auto）：auto 0 / agent 1（回退）。
- 因此 interface auto 从旧 3 → 1（ReaderTextShaper 纯签名 fun interface），C4 9 预期 → 实际 7，BookHelp 427 而不是 423；文档 §0.2/§0.7 已写明。

## B18.3 文档对账（PASS）

- docs/agent-slot-reduction.md：C4 7 = enum4+const2+interface1；C1 19；auto 24→48；agentSlots 451→427；autoLines 135→206；agentLines 16,905；manualPoints 429；token 53,271；默认方法体/sealed 不 auto；423 需转 residual，属改数字不是减 AI。
- 基线 451/16,976/55,370 仍保留用于说明剩余类别；C1/C4 后实际口径明确为 427/16,905/53,271，不把两套数字混用。

## B18.4 工作树 / 提交清单（PASS）

- git status 仅 M docs/agent-slot-reduction.md、apk2hap-cli/src/transcription/transcribe-pack.ts、apk2hap-cli/tests/transcribe-pack.test.ts；README/package/GitHub 未改；无 push；无意外文件。

## B18.5 最终发布建议

- **PASS**（B-18 本地代码范围）。C1 19/C4 7、427/427 unique、guard 不被硬凑、文档数字一致、源码只读、两次产物逐字节相同；无阻塞项。public docs/推送不在本卡。

## B18.6 复跑命令

    cd /mnt/d/Project/arkts-port
    node --test apk2hap-cli/tests/transcribe-pack.test.ts
    node --test apk2hap-cli/tests/
    node apk2hap-cli/cli/transcribe-pack.ts --closure /mnt/d/Project/legado-with-MD3/.refs/closure-bookhelp --out out/review/b18-final-a --json
    # 检查 counts.agentSlots 427 / new Set(slotIds).size 427
    # 检查 autoTemplates import-annotation 19、enum 15、const 9、interface-skeleton 5

---

# 阶段 B-19：C3 object-const（transcribe-pack 下沉）

- 复核时间：2026-11-11 15:43–16:05 +08:00；public docs/推送不在本卡；@legado/jsengine 缺失属上游依赖。
- 测试：apk2hap-cli/tests/transcribe-pack.test.ts **11/11**；scoped node --test apk2hap-cli/tests/ = **530/528/0/2**。

## B19.0 结论

| 项 | 结论 | 证据摘要 |
|---|---|---|
| C3 object-const | **PASS** | 真实 BookHelp：agentSlots 414 / unique 414 / dups []；C3 13 槽；auto 61 / autoLines 903；agentLines 16,208；manualPoints 416；agentSlotTokens 51,905。 |
| 保守 guard | **PASS** | 11/11；fun/var/Regex/注解/private/getter/委托/嵌套类型/复杂初始化（setOf/listOf/三引号）保留 agent；不生成 getInstance/单例；C3 只收纯 const/val object。 |
| 文档对账 | **PASS** | docs/agent-slot-reduction.md 已对齐 414/C3 13/16,208/61/903/416/51,905；10 个 object 不 auto（4 嵌套 annotation/@IntDef + 6 复杂初始化）；427→414，不是 404。 |
| 确定性/源码 | **PASS** | 两次 JSON sha d8876fba…、prompt sha 6ba667b… 逐字节相同；closure hash b2127255… 前后一致，源码未改。 |
| 工作树 | **PASS** | aa6cce1 只含 4 文件（3 B-19 + review-report）；.agents/ 与 handoff 未提交；handoff 已更新 414/C3/530/528/0/2；README/package/GitHub 未改；无 push。 |

总判定：**PASS**（B-19b 确认后）。C3 代码/数字/guard/确定性/文档均 PASS；aa6cce1 只含 4 个预期文件，.agents/ 与 handoff 未提交，handoff 已更新 414/C3/530/528/0/2。

## B19.1 真实 BookHelp（PASS）

    node apk2hap-cli/cli/transcribe-pack.ts --closure .refs/closure-bookhelp --out out/review/b19-a --json
    # files185/symbols403/risks1631
    # auto61 / agent361 / blocked0 / agentSlots414
    # autoLines903 / agentLines16208 / manualPoints416
    # tokenBudget.agentSlotTokens 51905
    # slotIds 414 / unique 414 / dups []

- autoTemplates：import-annotation 19、object-const 13、enum 15、const 9、interface-skeleton 5。
- C3 实际 13/23：原 object 桶 23，10 个因嵌套 annotation class/@IntDef（4）或复杂初始化/组合常量（6）留 agent；697 行/1,366 token。
- 两次 JSON sha d8876fbaac24bf5539ead6eef869467c8d849e4f4e31407bef0a6ef690b12b55；prompt sha 6ba667b5…；逐字节相同。
- closure 文件树 hash b2127255f197f05e32794fedd04f6c68d52cbde68f3a74ba9feb86d94eb15b68 前后一致，源码未改。

## B19.2 保守 guard（PASS）

- 11/11 单测覆盖：fun/var/Regex/注解、private、getter、委托、嵌套类型、setOf/listOf/三引号复杂初始化全部保留 agent；不生成 getInstance/单例。
- 真实 auto 13 个 object-const 均为纯常量 object；C3 排除 10 个（@IntDef 嵌套 annotation class 4 + 复杂初始化/组合常量 6），未被硬凑 auto。
- 427→414（不是 404）；C3 净增 13 槽/697 行/1,366 token。

## B19.3 文档对账（PASS）

- docs/agent-slot-reduction.md：C3 13/697/1,366；auto 48→61；agentSlots 427→414；autoLines 206→903；agentLines 16,905→16,208；manualPoints 429→416；token 53,271→51,905；10 个 object 不 auto 的口径可复算。
- §0.3/§0.4/§0.7、§5 T5、§7 复跑数字均对齐；没有把 414 与 427/451 混作当前值。

## B19.4 工作树 / 提交清单（PASS；B-19b 已清理）

- aa6cce1 只含 4 文件：docs/agent-slot-reduction.md、docs/review-report.md、apk2hap-cli/src/transcription/transcribe-pack.ts、apk2hap-cli/tests/transcribe-pack.test.ts；.agents/ 与 handoff 未提交。
- handoff 已更新：最新提交 aa6cce1、C3 已提交、414 agentSlots/414 unique、530/528/0/2；不再写 427/进行中。
- README/package/GitHub 未改；无 push；工作树仅剩未跟踪 .agents/ 与 handoff（本地工具/交接文档，不入提交）。

## B19.5 最终发布建议

- **PASS**（B-19b 确认后）。C3 代码/真实闭包/guard/文档/确定性均 PASS；aa6cce1 只含 4 个预期文件，.agents/ 与 handoff 未提交；handoff 已更新 414/C3/530/528/0/2。public docs/推送不在本卡。

## B19.6 复跑命令

    cd /mnt/d/Project/arkts-port
    node --test apk2hap-cli/tests/transcribe-pack.test.ts
    node --test apk2hap-cli/tests/
    node apk2hap-cli/cli/transcribe-pack.ts --closure /mnt/d/Project/legado-with-MD3/.refs/closure-bookhelp --out out/review/b19-a --json
    # 检查 counts.agentSlots 414 / new Set(slotIds).size 414
    # 检查 autoTemplates object-const 13、import-annotation 19、enum 15、const 9、interface-skeleton 5
    git status --porcelain=v1

---

# 阶段 B-19b：确认 P2 清理

- 复核时间：2026-11-11 15:54–16:10 +08:00；public docs/推送不在本卡。
- 只确认 B-19 的 P2 工作树范围，不重跑 C3 代码。

## B19b.0 结论

| 项 | 结论 | 证据摘要 |
|---|---|---|
| 提交范围 | **PASS** | aa6cce1 仅 4 文件：docs/agent-slot-reduction.md、docs/review-report.md、apk2hap-cli/src/transcription/transcribe-pack.ts、apk2hap-cli/tests/transcribe-pack.test.ts；父提交 6cdf4b2（B-18）。 |
| 排除本地文件 | **PASS** | .agents/（flow/gates/heartbeat/tasks）与 docs/handoff-2026-11-11.md 未进入 aa6cce1；git status 只剩这两项未跟踪。 |
| handoff 更新 | **PASS** | 最新提交 aa6cce1；C3 已提交；BookHelp 414 agentSlots/414 unique；测试 530/528/0/2；不再写 427/task-118 进行中。 |
| 工作树 | **PASS** | 仅 .agents/ 与 handoff 未跟踪（本地工具/交接文档）；README/package/GitHub 未改；无 push。 |

总判定：**PASS**。B-19 P2 已清理；aa6cce1 范围正确，本地 .agents/ 与 handoff 未入库，handoff 数字已更新为 414/C3/530/528/0/2。

## B19b.1 复跑确认

    git log -1 --oneline aa6cce1
    # aa6cce1 feat: transcribe-pack C3 object-const + 文档 414（B-19 代码/文档 PASS）
    git show --pretty='' --name-only aa6cce1
    # docs/agent-slot-reduction.md
    # docs/review-report.md
    # apk2hap-cli/src/transcription/transcribe-pack.ts
    # apk2hap-cli/tests/transcribe-pack.test.ts
    # 4 files；无 .agents/、无 handoff
    git status --porcelain=v1
    # ?? .agents/
    # ?? docs/handoff-2026-11-11.md
    git rev-list --parents -n1 aa6cce1
    # aa6cce1 6cdf4b2（B-18）

- handoff：最新提交 aa6cce1；task-118/task-119 已提交；BookHelp 414/414 unique；测试 530/528/0/2；C3 只收纯 const/val object，10 个不 auto；不再写 427/进行中。
- README/package/GitHub 无改动；无 push；.agents/ 与 handoff 保持本地未跟踪，符合“不入提交”的清理要求。

## B19b.2 最终发布建议

- **PASS**（B-19b 确认）。B-19 的 P2 已关闭；aa6cce1 只含 4 个预期文件，handoff 已更新 414/C3/530/528/0/2，工作树仅剩本地 .agents/ 与 handoff。public docs/推送不在本卡。

## B19b.3 复跑命令

    cd /mnt/d/Project/arkts-port
    git show --stat --oneline aa6cce1
    git status --porcelain=v1
    grep -n '414\|C3\|530\|528' docs/handoff-2026-11-11.md

---

# 阶段 B-20：C2 data-simple（transcribe-pack 下沉）

- 复核时间：2026-11-11 17:00–18:30 +08:00；public docs/推送不在本卡；@legado/jsengine 缺失属上游依赖。
- 测试：apk2hap-cli/tests/transcribe-pack.test.ts **12/12**；scoped node --test apk2hap-cli/tests/ = **531 总 / 529 通过 / 0 失败 / 2 跳过**（B-19 基线 530/528/0/2，新增 1 个 C2 测试）。
- 子代理：本会话 opencode-go 下 `beam-free`/`crouton-alpha-free`/`iceman-contributor-free` 三个免费模型均返回 403（`Model access is disabled` / `RegionError: not available in your country`），`cc-switch-*` 对子代理禁用；**C2 由 Lead 直做，未使用付费模型**。

## B20.0 结论

| 项 | 结论 | 证据摘要 |
|---|---|---|
| C2 data-simple | **PASS** | 真实 BookHelp：data-class **47 槽 / 377 行 / 6,405 token**；auto 61→108；agentSlots 414→**367**（367 unique）；autoLines 903→1,280；agentLines 16,208→15,831；manualPoints 416→369；agentSlotTokens 51,905→45,500。 |
| 保守 guard | **PASS** | 12/12；泛型/类体/companion/init/@Entity/@PrimaryKey/List/自定义类型/非字面量默认值全部保留 agent；不生成 copy/equals/hashCode/componentN。 |
| residual 口径 | **PASS** | 新增 `data-class-residual:` warning，扫闭包内 `.copy(` / `componentN`（本闭包 20 处 + 1 条汇总 = 21 条），只列 residual 不回退 auto。 |
| 确定性/源码 | **PASS** | 两次 JSON sha `848f5f70…`、prompt sha `2b97141e…` 逐字节相同；输入源码未写（单测断言 + closure 未变）。 |
| 文档对账 | **PASS** | docs/agent-slot-reduction.md 已对齐 367/47/377/6,405/108/1,280/15,831/369/45,500；86 个 data class 不 auto 按主因可复算（类体/继承 40、非标量 32、参数注解 7、非字面量默认值 7）；不再写 339/75/967/11,213 为当前值。（2026-11-20 映射表扩到 58 条后重算，当前真值见 B21.6） |
| 工作树 | **PASS** | 只改 2 文件（apk2hap-cli/src/transcription/transcribe-pack.ts、apk2hap-cli/tests/transcribe-pack.test.ts）+ 文档 1 文件；README/package/GitHub 未改；无 push。 |

总判定：**PASS**。C2 保守落地 47/133 槽，未凑 75/339；guard、residual、确定性、文档口径一致。

## B20.1 真实 BookHelp（PASS）

    node apk2hap-cli/cli/transcribe-pack.ts --closure /mnt/d/Project/legado-with-MD3/.refs/closure-bookhelp --out out/review/b20-impl --rules /mnt/d/Project/arkts-port/rules --json
    # files 185 / symbols 403 / risks 1631 / blocked 0
    # auto 108 / agent 314 / agentSlots 367
    # autoLines 1280 / agentLines 15831 / manualPoints 369
    # tokenBudget.agentSlotTokens 45500
    # slotIds 367 / unique 367

- autoTemplates：import-annotation 19、object-const 13、enum 15、data-class **47**、const 9、interface-skeleton 5（C1/C3/C4 数字与 B-19 完全一致，未被 C2 改动）。
- 两次 JSON sha `848f5f7036f00e172971217822b5873d0c7d58fc99a83d20044ab707cb12235b`；prompt sha `2b97141e315c895f03e7401a950df9bc0a0744c1a14a7953e484816c1a2c10fb`；逐字节相同。
- 闭包内 data class 槽共 **133** = auto 47 + agent 86；86 槽合计 2,115 行 / 14,467 token。

## B20.2 保守 guard（PASS）

- 12/12 单测覆盖：正例 Point/User/@Keep Kept/var Mutable；反例 WithFun、WithCompanion、WithList、@Entity、@PrimaryKey、System.currentTimeMillis() 默认值、泛型 Box<T>、init 类体全部留 agent。
- guard 四条硬约束：顶层无类体无继承、字段纯标量白名单、默认值纯字面量、参数无注解无 private/override。
- 编译期注解按 C1 同口径：`@Keep`/`@Stable`/`@NonNull` 等 allowlist 内注解不阻断，target 顶部写 `// 已删除编译期注解：@X`；`@Entity` 等仍拒绝。
- 86 个不 auto 主因：类体/继承 40、非标量类型 32、参数注解（Room/@ColumnInfo）7、非字面量默认值 7。

## B20.3 residual 口径（PASS）

- `collectDataClassResiduals()`：仅在存在 data-class auto 时扫描，命中 `.copy(` 或 `componentN` 写 warning，按 (file,line) 排序，最多 20 条 + 1 条汇总。
- 本闭包实测 21 条（20 条明细 + 1 条「另有 N 处」）；不因 residual 回退 auto。

## B20.4 文档对账（PASS）

- docs/agent-slot-reduction.md：§0.4/§0.5/§0.6/§0.7/§0.8、§1.1 输入表、§2.3 主桶、§2.4 覆盖表、§3.1 收益总表、§3.2 T2、§4 不可下沉、§5.1 估算表、§5.2 口径、§6.1 风险、§6.2 验证、§7 拆分、§8 来源与复跑全部对齐 C2 实测值。
- 保留「原桶 75/967/11,213」作为预测值，并标注实际 47/377/6,405 与差异原因（guard 多了无继承/无类体/纯标量/字面量默认值四条硬约束），不删历史预测。

## B20.5 工作树 / 提交清单

- 预期提交文件：`apk2hap-cli/src/transcription/transcribe-pack.ts`、`apk2hap-cli/tests/transcribe-pack.test.ts`、`docs/agent-slot-reduction.md`、`docs/review-report.md`、`docs/handoff-2026-11-11.md`。
- `.agents/`（flow 台账）不入提交；README/package/GitHub 不改；无 push。

## B20.6 复跑命令

    cd /mnt/d/Project/arkts-port
    node --test apk2hap-cli/tests/transcribe-pack.test.ts
    node --test apk2hap-cli/tests/
    node apk2hap-cli/cli/transcribe-pack.ts --closure /mnt/d/Project/legado-with-MD3/.refs/closure-bookhelp --out out/review/b20-impl --rules /mnt/d/Project/arkts-port/rules --json
    # 检查 counts.agentSlots 367 / new Set(slotIds).size 367
    # 检查 autoTemplates data-class 47、object-const 13、import-annotation 19
    git status --porcelain=v1

---

# 阶段 B-21：C5 bounded scaffold（transcribe-pack 下沉）

- 复核时间：2026-11-11 18:20–19:05 +08:00；public docs/推送不在本卡；@legado/jsengine 缺失属上游依赖。
- 测试：apk2hap-cli/tests/transcribe-pack.test.ts **13/13**；scoped node --test apk2hap-cli/tests/ = **532 总 / 530 通过 / 0 失败 / 2 跳过**。
- 口径：C5 只增 `agentSlot.scaffold` 壳 + `TODO(C5)`，**不改 auto/agent 分类**，不承诺语义等价；非 void 壳另补一行 `throw new Error('TODO(C5)')` 终止语句（见 B21.5）。
- **过程说明**：C5 由插件自动派出的 implementer 子代理（task T-20261111153716）实现并自提交 `329141d`，**超出本卡（C2）授权范围**；Lead 按「不采信子代理自报」独立复跑，发现 3 类缺陷并修正后才定稿。

## B21.0 结论

| 项 | 结论 | 证据摘要 |
|---|---|---|
| C5 bounded scaffold | **PASS（修正后）** | 真实 BookHelp：**284/367 槽**生成壳（class 132 = data-complex 85 + class-bounded 47 / object 56 / fun 96）；**83 槽 `scaffold=null`**（imports 53 / interface 10 / enum 7 / val 13）。 |
| 计数不变 | **PASS** | auto **108** / agentSlots **367** / agentLines **15,831** / manualPoints **369** / agentSlotTokens **45,500**，与 B-20 逐项一致；C1/C3/C4 auto 仍 19/13/15/9/5。 |
| 壳可被 ArkTS 接受 | **PASS（旧结论有误，更正见 B21.5）** | 子代理初版有 12 处非法类型泄漏：`FloatArray` 未映射（2 处 export 壳）、`Set<Set>`（`Set<X>` 替换组写成 `$1` 的既有 bug）、函数类型 `() -> T` 未映射、`0L` 后缀遗留、`export function <T>` 非法泛型位置。修 `mapType`（原始数组/Set 替换组/函数类型/数字后缀）+ `buildScaffold`（泛型 fun 只出注释壳）后，实测 0 泄漏。**该 PASS 只覆盖「无 Kotlin 类型泄漏」，未覆盖可编译性**：e6714cf 的 11 个非 void export 壳函数体只有 TODO 注释、缺 `return`/`throw`，按 TS2355 不可编译；修复在 e6714cf 之后的未提交改动里完成，详见 B21.5。 |
| 不承诺 auto | **PASS** | 壳只有 `export class <Name> { // TODO(C5) }` 或 `export function <sig> { // TODO(C5) }`；非 void 签名在 TODO 行后追加一行 `throw new Error('TODO(C5)')` 作终止语句，void 壳（含无显式返回标注者）不含 throw，class/object 壳无返回标注也不含；方法体/集合链/空值控制流/copy/equals 仍 agent。扩展函数与泛型函数只输出原签名注释 + TODO，不伪造搬移。 |
| 确定性/源码 | **PASS** | 两次 JSON sha256 `7672a3f0a415c949ce11e355c738f7613f2341c14967f33769f5f606a926fb5a`、prompt sha256 `64352aca2ec8616b438bf0b8b70a070d22284abff4c27fa37f8adb941a2fafd5` 逐字节相同；输入源码未写。 |
| 文档对账 | **PASS** | docs/agent-slot-reduction.md §0.7/§1.1/§3.3/§7/§8 已对齐 284/367 + 83 null + promptChars 433,932 / taskJsonBytes 1,942,364（数值更正见 B21.5.4；2026-11-20 映射扩表后重算见 B21.6）。补记：B21.5 后 `docs/agent-slot-reduction.md:38` 已按磁盘真值订正为 `out/review/b21-impl` 产物本身的 433,547 / 1,942,038（第一代口径），当前口径见 B21.7。 |
| 工作树 | **PASS** | 只改 apk2hap-cli/src/transcription/transcribe-pack.ts、apk2hap-cli/tests/transcribe-pack.test.ts、docs/agent-slot-reduction.md、docs/review-report.md、docs/handoff-2026-11-11.md；README/package/GitHub 未改；无 push。 |

总判定：**PASS（Lead 修正后）**。子代理初版「12/12 通过 + 计数零漂移」的自报为真，但「壳可直接用」为假——初版有 12 处非法 ArkTS 类型，若被 agent 照抄会产出编译不过的代码。修正后 13/13、0 泄漏。**补记（更正见 B21.5）**：上述「壳可直接用」对**可编译性**不成立——11 个非 void export 壳缺终止语句、按 TS2355 编不过，修复在其后的未提交改动中完成。

## B21.1 真实 BookHelp（PASS）

    node apk2hap-cli/cli/transcribe-pack.ts --closure /mnt/d/Project/legado-with-MD3/.refs/closure-bookhelp --out out/review/b21-impl --rules /mnt/d/Project/arkts-port/rules --json
    # files 185 / symbols 403 / risks 1631 / blocked 0
    # auto 108 / agent 314 / agentSlots 367
    # autoLines 1280 / agentLines 15831 / manualPoints 369
    # tokenBudget.agentSlotTokens 45500
    # scaffold 284（class 132 / object 56 / fun 96）；null 83
    # promptChars 433,932 / taskJsonBytes 1,942,364

- autoTemplates 与 B-20 完全一致：import-annotation 19、object-const 13、enum 15、data-class 47、const 9、interface-skeleton 5。
- 两次 JSON sha `7672a3f0a415c949ce11e355c738f7613f2341c14967f33769f5f606a926fb5a`；prompt sha `64352aca2ec8616b438bf0b8b70a070d22284abff4c27fa37f8adb941a2fafd5`；逐字节相同。
- prompt 体积代价：promptChars 390,944→**433,932**（+42,988），taskJsonBytes 1,890,488→**1,942,364**（+51,876）；这是「省 agent 起手结构」换 prompt 长度的显式取舍，**不宣称省 token**。

## B21.2 scaffold 生成规则（PASS）

- `buildScaffold(symbol)`：
  - `fun` 非扩展非泛型：`export function <mapSignature 后的签名> { TODO(C5) }`（去掉尾随逗号）；非 void 返回的壳在 TODO 行后追加 `throw new Error('TODO(C5)')` 终止语句，void 返回（含无显式返回标注）不加。
  - 扩展函数 / 泛型 `fun <T>`：只输出 `// scaffold(C5) …` + 原签名 + TODO，不生成 export 壳。
  - `class` / `object`：`export class <Name> { TODO(C5) }`；类壳没有返回标注，不追加 throw。
  - `imports` / `interface` / `enum` / `val`：`null`。
- Lead 追加的 `mapType` 修正（防止壳泄漏 Kotlin 类型）：
  - `FloatArray/IntArray/LongArray/ShortArray/ByteArray/DoubleArray → Array<number>`；`CharArray → Array<string>`；`BooleanArray → Array<boolean>`。
  - `Set<X>` 替换组 `$1 → $2`（原 bug 会把 `Set<String>` 变成 `Set<Set>`）。
  - `(A, B) -> R` → `(p0: A, p1: B) => R`。
  - `1L/0f` 等数字后缀去掉。
- 单测锁定：新增 `C5 scaffold：壳里的类型必须已映射成 ArkTS` 用例，覆盖原始数组/嵌套 Set/函数类型/数字后缀/泛型函数/扩展函数六种形态；真实闭包再断言无泄漏。

## B21.3 工作树 / 提交清单

- 提交文件：`apk2hap-cli/src/transcription/transcribe-pack.ts`、`apk2hap-cli/tests/transcribe-pack.test.ts`、`docs/agent-slot-reduction.md`、`docs/review-report.md`、`docs/handoff-2026-11-11.md`。
- `.agents/`（flow 台账）不入提交；`out/review/b21-impl/` 是证据产物、按既有惯例不入提交；README/package/GitHub 不改；无 push。

## B21.4 复跑命令

    cd /mnt/d/Project/arkts-port
    node --test apk2hap-cli/tests/transcribe-pack.test.ts
    node --test apk2hap-cli/tests/
    node apk2hap-cli/cli/transcribe-pack.ts --closure /mnt/d/Project/legado-with-MD3/.refs/closure-bookhelp --out out/review/b21-impl --rules /mnt/d/Project/arkts-port/rules --json
    # 检查 counts.agentSlots 363 / auto 108 / agentLines 15798 / agentSlotTokens 44947（映射扩表后，见 B21.6）
    # 检查 scaffold 284、null 79（imports 49 / interface 10 / enum 7 / val 13）
    # 检查所有 export function 壳不含 FloatArray/Set<Set>/->/[lLfFdD] 后缀
    # 检查非 void 壳含 throw new Error('TODO(C5)')、void 壳不含

## B21.5 P1–P5 复核修正

- 复核时间：2026-11-16。
- 本节为**追加修正**：B20 / B21.0–B21.4 的历史正文不改写，与之冲突处以本节为准。
- 触发原因：上一轮评审给出 P1–P5 整改项；代码侧已修好但**尚未提交**，文档侧数字整体过期。

### B21.5.1 P1 非 void 壳补 throw（实测 11/11）

- 缺陷：e6714cf 的 `buildScaffold` 只往壳里写 `// TODO(C5)` 注释，非 void 函数体没有任何终止语句，按 TS2355（函数缺少 return）不可编译；B21.0 当时判「壳可被 ArkTS 接受 PASS」是错的，那条 PASS 只证明了「不泄漏 Kotlin 类型」。
- 修法：`buildScaffold` 分出 `stub = todo + "\n  throw new Error('TODO(C5)');"`；`fun` 分支按 `isVoid` 选择 `todo` 或 `stub`。throw 对任意返回类型都合法，也比占位 `return` 更不容易被误当成实现。
- 实测：真实 BookHelp 闭包里 11 个 `export function` 壳全部非 void，**11/11** 含 `throw new Error('TODO(C5)')` 终止语句。
- 更正指向：B21.0 表格「壳可被 ArkTS 接受」一行由此条更正；修复不在 e6714cf 内，而在其后的未提交改动里完成。

### B21.5.2 P2 嵌套函数类型映射与泛型逗号边界

- 嵌套函数类型：`mapFunctionTypes` 递归处理函数类型，`(() -> Unit) -> Unit` 映射为 `(p0: () => void) => void`，最多 8 轮直到不再变化；`->`/`=>` 的 `>` 不会被当成泛型闭合。
- 边界缺陷：函数类型参数原先按裸逗号切分，`(Map<String, Int>) -> Unit` 会被撕成 `Map<String` 与 `Int>` 两个参数。新增 `splitTopLevelParams`，只在 `()` / `<>` 嵌套深度为 0 处切分，泛型内部的逗号保留。
- 实测两种形态同时成立：`cb: (p0: Map<string, number>) => void` 不再撕裂；`(Map<String, Int>) -> Unit, n: Int` 的顶层逗号仍正确切成两个参数。

### B21.5.3 P3 回归断言

- 新增断言：非 void 壳必须含 `throw new Error(` 或 `return`；判定用正则 `)\s*:` 且排除 `)\s*:\s*void\s*{`。
- void 判定与源码 `isVoid` 同口径：**无显式返回标注即视为 void**（Kotlin 隐式 Unit）；显式 `: Unit` 映射成 `: void` 后同样视为 void，不需要终止语句。
- 用例覆盖：`flags`（非 void，断言含 throw）、`bytes`（void，断言不含 throw），外加嵌套函数类型、`(Map<String, Int>) -> Unit`、`(Map<String, Int>) -> Unit, n: Int` 三种映射形态。
- 与旧断言互补：原有「0 泄漏」管类型合法性，本轮断言管可编译性，两者都不能省。

### B21.5.4 P4 四项真值复核

| 项 | 权威真值 |
|---|---|
| promptChars | **433,932** |
| taskJsonBytes | **1,942,364** |
| JSON sha256 | `7672a3f0a415c949ce11e355c738f7613f2341c14967f33769f5f606a926fb5a` |
| prompt sha256 | `64352aca2ec8616b438bf0b8b70a070d22284abff4c27fa37f8adb941a2fafd5` |

- 增量：promptChars **+42,988**（390,944→433,932）、taskJsonBytes **+51,876**（1,890,488→1,942,364）；旧文档的 +42,625 / +51,557 作废。
- 确定性：P1/P2 修复后重跑真实闭包两次，JSON 与 prompt 均逐字节一致。
- 计数不变项复核一致（输入：closure-bookhelp 子集，18,459 行）：185 files / auto 108 / agentSlots 367 / agentLines 15,831 / manualPoints 369 / scaffold 284（class 132 / object 56 / fun 96）/ null 83。
- 口径：P1/P2 修复后的数值是 433,932 / 1,942,364，与评审当初建议的目标值 433,547、旧文档的 taskJsonBytes 1,942,038 都不同；这两枚旧值均为过期/错误基准，**「以后者为准」是错误的**，准值取本节实测值（重跑真实闭包两次、逐字节一致）。**2026-11-20 起映射表扩到 58 条**，本节数字是 12 条映射口径的历史实测，当前真值见 B21.6。

### B21.5.5 P5 当前状态

- 代码与测试已修好但**未提交**：工作树为 `M apk2hap-cli/src/transcription/transcribe-pack.ts`、`M apk2hap-cli/tests/transcribe-pack.test.ts`；e6714cf 仍是旧实现。
- docs 同步：本文件 B21.5 与上文过期数字、sha 已按实测值更新；`docs/agent-slot-reduction.md` 由并行任务同步，两文件数字口径一致（同源于本次复跑真值）；若两处有出入，以本文 B21.5.4 真值为准。
- 无 push、未 `git add`/`commit`；`.agents/` 台账不入提交。

## B21.6 映射表扩容后的基线同步（2026-11-20）

- 触发：`apk2hap-cli/rules/api-mapping.md` 由 12 条映射扩到 **58 条**（symbol 18 / architecture 21 / method 7 / none 12；manualRules 12）。本节只同步真值与文档，不改 `apk2hap-cli/src/`，不重写 B-20 / B-21.0–B-21.5 的历史正文。
- 重跑命令（`--rules` 必须相对路径，否则绝对路径会被写进 `source.rulesDir`，导致 `taskJsonBytes` 与 JSON sha 漂移）：

      node apk2hap-cli/cli/transcribe-pack.ts --closure /mnt/d/Project/legado-with-MD3/.refs/closure-bookhelp --out <tmp-dir> --rules rules --json

- 权威真值（两次运行逐字节一致；对照列为同日代码 + HEAD 版 12 条映射）：

| 项 | 12 条映射（同日代码） | **58 条映射（当前）** |
|---|---:|---:|
| files | 185 | **185** |
| auto / blocked | 108 / 0 | **108 / 0** |
| agentSlots | 367 | **363** |
| agentLines | 15,831 | **15,798** |
| manualPoints | 369 | **365** |
| agentSlotTokens | 45,500 | **44,947** |
| scaffold（class / object / fun） | 284（132 / 56 / 96） | **284（132 / 56 / 96）** |
| `scaffold=null`（imports / interface / enum / val） | 83（53 / 10 / 7 / 13） | **79（49 / 10 / 7 / 13）** |
| auto 模板（data-class / object-const / import-annotation） | 47 / 13 / 19 | **47 / 13 / 19** |
| promptChars | 433,939 | **430,708** |
| taskJsonBytes | 1,955,609 | **1,949,908** |

- sha256：JSON `be6d420ae1a278d753b1cfd7f12cac30984d6cc27cb5be42c38c1cb6f065543e`、prompt `fcf0e921f6f8eaa6c5d767074d2f11195f87d7cc82cb12bb7ecc6db447f0362a`。
- 变化原因：新增的 architecture 映射把 **4 个 imports 槽**收敛成可映射调用（`scaffold=null` 的 imports 由 53 降到 49），agentSlots / agentLines / manualPoints / token 同步下降；auto、blocked 与模板计数不受影响，scaffold 总数仍 284。
- 与历史节的关系：B-20 / B-21.0–B-21.5 以及 `out/review/b20-impl`、`b21-impl` 产物记录都是 2026-11-11～11-16 **旧映射（12 条）口径**的实测，按本文件既有惯例不改写；B21.5.4 的 433,932 / 1,942,364 与两枚 sha 同属旧口径实测值，433,547 / 1,942,038 仍保留为刻意作废基准的警示，均不动。本节为 2026-11-20 **第三代**口径；2026-11-21 **第四代**（三条映射语义复核后重跑）见 B21.7，**当前口径以 B21.8 为准**。
- 测试同步：`apk2hap-cli/tests/transcribe-pack.test.ts` 的 BookHelp 用例改用 363 / 15,798 / slotIds 363 / manualPoints 365 / null 79（并锁定 imports 49 / interface 10 / enum 7 / val 13 分布）；`apk2hap-cli/tests/arkts-query.test.ts` 不再写死映射条数（改为「> 50 条 + android 不重复 + manualRules 与 kind=none 等量」），以后扩表不必再改测试。
- 全量测试：`node --test tests/*.test.ts` = **551 总 / 549 通过 / 0 失败 / 2 跳过**（连跑两次一致）。注：本机 Node v24.22.3 下 `node --test tests/`（目录形式）会以 MODULE_NOT_FOUND 报错，这是 Node 版本的目录发现行为差异，与本次改动无关，改用 glob 形式。

## B21.7 三条映射语义复核后的基线同步（2026-11-21）

- 触发：按「符号存在 + 语义形态均已核对」的新标准逐条复查 16 条 `automation=measured`，判定 3 条不合格并全部来自旧标准下写入的原有条目。`apk2hap-cli/rules/api-mapping.md` 与 `apk2hap-cli/rules/api-mapping.en.md` 同步修改，`apk2hap-cli/rules/android-equivalence.json` 由 `node cli/arkts-query.ts --build --rules-dir rules` 重新生成（未手改），`sourceSha256` 与 md 实际 sha256 相等（`4ce146e2e422f5a0f75e0fb84836940f5fefb4a66f92df0e76333934e2fce83e`）。
- 三条改动：①`SharedPreferences` 的 harmony 目标 `preferences.getPreferences` → `preferences.Preferences`（getPreferences 是工厂函数，不是存储类型；实例上做 get/put/flush），automation 保持 measured；②`java.io.File` 的 automation measured → **inferred**（`fileIo` 是模块命名空间，同名 `fileIo.File` 是 open 后的 fd 句柄，属同名不同物，无路径类型）；③`ZipInputStream` 的 automation measured → **inferred**（`zlib.decompressFile` 是整包落盘解压，无流式逐 entry 读取入口）。measured 16→**14**，inferred 30→**32**，映射条数 58、kind 分布（symbol 18 / architecture 21 / method 7 / none 12）与 manualRules 12 均不变。
- 重跑命令（`--rules` 相对路径）：

      node apk2hap-cli/cli/transcribe-pack.ts --closure /mnt/d/Project/legado-with-MD3/.refs/closure-bookhelp --out <tmp-dir> --rules rules --json

- 权威真值（两次运行逐字节一致；对照列为 B21.6 的第三代）：

| 项 | 第三代（2026-11-20） | **第四代（当前）** |
|---|---:|---:|
| agentSlots / agentLines / manualPoints | 363 / 15,798 / 365 | **363 / 15,798 / 365** |
| agentSlotTokens | 44,947 | **44,947** |
| auto / blocked / scaffold / scaffold=null | 108 / 0 / 284 / 79 | **108 / 0 / 284 / 79** |
| androidApis | 未记入文档 | **183** |
| promptChars | 430,708 | **430,974** |
| taskJsonBytes | 1,949,908 | **1,950,594** |

- sha256：JSON `bfa01132cb8fac916a43c76f61effe2d55f68b73ee511a7f54fe01934f416319`、prompt `6335489e6e26712b7e1e228c5c47641a780bc1c2aef7eb829538e9a57f2731b0`。
- 变化原因：三处改动只改 `note` 文本与 `automation` 字段，映射条数与 kind 分布不变，因此 agentSlots / agentLines / manualPoints / token / scaffold 计数全部不动；体积增量 +266 / +686 完全来自文本，不构成回归。`androidApis` 未在第三代文档中记录，本次实测 **183**；用 HEAD 版规则 JSON（16 条 measured）在同代码下对照重跑同为 183，故该字段与本次改动无关（`out/review/b22-impl` 的 180 属更早代码/数据状态，不参与对照）。绝对路径 `--rules` 下实测 1,950,620（漂移 26 字节），仍须写相对路径。
- 与历史节的关系：B-20 / B-21.0–B-21.6 与 `out/review/b20-impl`、`b21-impl` 产物均为旧口径实测，按既有惯例不改写；第三代 430,708 / 1,949,908 与 180 保留为历史值。本节为**第四代**历史口径；**当前口径以 B21.8 为准**。
- 测试：本次数据变化未触发任何断言失败，`apk2hap-cli/tests/` 零改动（`git diff HEAD -- tests/ | grep '^-test('` 为空）。`node --test tests/*.test.ts` = **551 总 / 549 通过 / 0 失败 / 2 跳过**。

## B21.8 函数类型映射加固后的基线同步（2026-11-21）

- 触发：P3 D1–D3 函数类型映射加固。`apk2hap-cli/src/transcription/transcribe-pack.ts` 新增 `functionTypeHints` / `withFunctionTypeHints`，`mapFunctionTypes` 改为逐层下探，`mapType` 的可空 `?` 边界改为前瞻匹配；`apk2hap-cli/src/arkts/arkts-query.ts` 与两个测试文件同步。本节只同步真值与文档，不重写 B21.0–B21.7 的历史正文。
- 三处改动：①**D1** 嵌套/成组括号函数类型与泛型实参——`Map<String, Int>` 不再被裸逗号撕开，`((Int) -> Unit)`、`(() -> Unit)?` 不再泄漏裸 `->`；②**D2** 带接收者 `A.() -> R` 映射为显式首参 `(receiver: A) => R`，`(Unit) -> R` 折叠为空参数表（`p0: void` 在 ArkTS 非法）；③**D3** 对含函数类型的签名在 context 末尾追加 `fn-type:` 提示（lambda 显式标注、接收者改写、Unit 折叠、可空判空、嵌套高阶逐层标注），本次闭包内 **9 个 agentSlot** 命中。
- 重跑命令（`--rules` 相对路径；绝对路径会把该字符串写进 `source.rulesDir`，导致体积与 sha 漂移）：

      node apk2hap-cli/cli/transcribe-pack.ts --closure /mnt/d/Project/legado-with-MD3/.refs/closure-bookhelp --out <tmp-dir> --rules rules --json

- 权威真值（对照列为 B21.7 第四代）：

| 项 | 第四代（2026-11-21） | **第五代（当前）** |
|---|---:|---:|
| agentSlots / agentLines / manualPoints | 363 / 15,798 / 365 | **同样 363 / 15,798 / 365（未变）** |
| agentSlotTokens | 44,947 | **44,947（未变）** |
| auto / blocked / scaffold / scaffold=null | 108 / 0 / 284 / 79 | **同样 108 / 0 / 284 / 79（未变）** |
| promptChars | 430,974 | **432,019（+1,045）** |
| taskJsonBytes | 1,950,594 | **1,952,763（+2,169）** |
| promptTokens | 未记入文档 | **108,005** |
| taskJsonTokens | 未记入文档 | **461,878** |
| totalTokens | 未记入文档 | **152,952** |

- 变化原因：体积增量全部来自 9 个 agentSlot 追加的 `fn-type:` 提示文本（`lambda 显式标注 / 接收者改写 / Unit 折叠 / 可空判空 / 嵌套高阶逐层标注`），槽位、行数、token 估算与模板计数全部不动；+1,045 / +2,169 是「把静态映射的语义差写清楚」的文档化成本，不构成回归，也不宣称省 token。绝对路径 `--rules` 下实测 **1,952,789**（漂移仍为 26 字节），仍须写相对路径。
- sha256：JSON `cd9423e322234d29695bb318e1364c280bb2cd85298046ad46cd8e2b2f8e834a`、prompt `968f0d2f5845e99b96160a654895b47f468924addf7830a57508640c45826c98`（2026-11-21 按上文命令、同一 185 文件闭包与 `--rules rules` 相对路径重跑两次实测，两次产物逐字节相同；`source.rulesDir` = `rules`）。
- 与历史节的关系：B-20 / B-21.0–B-21.7 及 `out/review/b20-impl`、`b21-impl` 产物均为既往口径实测，按既有惯例不改写；B21.7 表内的第四代 430,974 / 1,950,594 保留为历史值。**当前口径以本节为准。**
- 测试：2026-11-21 全量 `node --test tests/*.test.ts` 当次为 **557 总 / 555 通过 / 2 跳过**；该数字是本次运行值，会随新增用例变化，不作为长期常量引用。
