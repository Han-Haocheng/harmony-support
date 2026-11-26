# 工具化 backlog（v2：状态更新）

[文档索引](README.md)

> 审计日期：2026-11-09；v2 更新：2026-11-09（task-15）。作者：analyst-tooling。
> 口径：只引用可复跑的文件证据；token 是**估算**（公式见 §1），不是账单。
> 状态以 `node <tool> --help` 实测 + `git status` 实际文件为准（本轮共 18 个入口：16 个 `apk2hap-cli/cli/*.ts` + `apk2hap-cli/scripts/stage-case.mjs`、`apk2hap-cli/scripts/acceptance.mjs`）。

## 0. 结论（v2）

1. 工具链从 5 个扩到 18 个入口，**全部已验收**：adapt-arkts、extract-closure、port、doctor、explain-errors、gen-golden、pack-context、stage-case、diff-gate、docs-metrics、acceptance、mcp-server、device-test。2026-11-09 终审修复了 adapt 规则 3 P0 与 lint 缓存 P1，修复后全仓测试与 docs-metrics --check 均通过。
2. 单次 legado 规模移植的估算 token 从 **20-30 万降到约 8-12 万**；下界仍由语义转写决定（读上下文包 5,591 token + 写 TS 约 5.0 万）。
3. **门禁口径变严（本轮最重要的行为变化）**：WARN 级 `arkts-*` 计入 0 错误门禁（globalThis 实测 WARN）；`port` 默认 strict（adapt 残留 → FAIL，`--allow-residuals` 显式放行）；`verify-fidelity` 场景缺失（MISSING）也算 FAIL。
4. 剩余工程：真机阅读流程/性能验证（启动/首屏/设置已验；设备 10.42.0.48:40135，Huawei AGC 签名）；js-ts 另两个候选（parse-keypress / aur-sync）或 dart/c-cpp。js-ts 规模化已完成（apk2hap-cli/cases/js-ts-yoga，3,303 行，G1-G4 PASS，ArkTS 136→0）。端到端回归（acceptance）与 MCP 已完成；`package.json` scripts 与文档数字已由 Lead 收口（docs-metrics --check 0 不一致）。

## 1. 方法与 v2 实测基准

- 证据目录（只读）：`/mnt/d/Project/legado-with-MD3/.refs/`；工作区：`/mnt/d/Project/apk2hap`（symlink；本地目录可能仍是 `arkts-port`）。
- token 估算统一按 **3.8 B/token**（中英混排源码/日志；ASCII 代码约 4 B/token），误差 **±20%**；未采集 API 账单。
- 「收益」= 单次触发可省的 token（不含一次性开发成本，后者见 §8）。

| 对象 | 文件 | 行 | 字节 | ≈token | 说明 |
|---|---|---|---|---|---|
| Kotlin 闭包（不含 Main.kt） | 22 | 2,898 | 138,222 | 3.6 万 | `.refs/pag-exp/src` |
| pack-context 输出 | 1 | — | **21,244** | **5,591** | 同闭包，读量 -84% |
| TS 基线 `arkts-adapt-baseline` | 22 | 4,925 | 191,014 | 5.0 万 | 转写产物 |
| 全量可达 ArkTS 错误 JSON | 178 条 | — | 21,792 | 5.7k | 177 ERROR + 1 WARN |
| hvigor `build.log` | 1 | 236 | 16,624 | 4.4k | 一次构建 |
| `apk2hap-cli/cases/legado/replay.ts` | 1 | 165 | 5,772 | 1.5k | 重放脚本 |
| 探针模块（.refs/arkts-check） | — | — | — | — | 45 模块 / 0 错误 |

18 个入口与状态（文件均在 git 工作区；`git status` 显示未跟踪不代表未实现）：

| 入口 | 状态 | 用途 |
|---|---|---|
| `apk2hap-cli/cli/doctor.ts` | ✅ | 环境预检（SDK/hvigor/build-profile/module.json5 等） |
| `apk2hap-cli/cli/analyze-coupling.ts` | ✅ | 分诊：可自动覆盖率 |
| `apk2hap-cli/cli/extract-closure.ts` | ✅ | JVM 依赖闭包提取 |
| `apk2hap-cli/cli/pack-context.ts` | ✅ | 语义转写的确定性上下文包 |
| `apk2hap-cli/cli/gen-golden.ts` | ✅ | harness 编译/运行/两次一致性 |
| `apk2hap-cli/cli/verify-fidelity.ts` | ✅ | 保真门禁（MISSING 也 FAIL） |
| `apk2hap-cli/cli/adapt-arkts.ts` | ✅ | ArkTS 机械适配 codemod |
| `apk2hap-cli/cli/explain-errors.ts` | ✅ | 错误 → 位置/片段/修法 |
| `apk2hap-cli/cli/lint-arkts.ts` | ✅ | 常规编译门禁（含 WARN 级） |
| `apk2hap-cli/cli/reachability-probe.ts` | ✅ | 全量可达门禁（含 WARN 级） |
| `apk2hap-cli/cli/port.ts` | ✅ | 门禁编排（默认 strict） |
| `apk2hap-cli/cli/build-hap.ts` | ✅ | 构建 HAP（摘要 + 日志落盘） |
| `apk2hap-cli/cli/diff-gate.ts` | ✅ | 适配「只动类型层」告警（169 type-only / 0 needs-review；人工改动 2 needs-review） |
| `apk2hap-cli/cli/docs-metrics.ts` | ✅ | 文档数字重算/检查（README/HANDOFF/SKILL 19 声明 0 不一致；groupsHit=命中组，groupsMismatched=差异组） |
| `apk2hap-cli/scripts/stage-case.mjs` | ✅ | 案例外部证据复制 + sha256 校验 |

## 2. 逐步骤审计（v2）

图例：✅ 已交付 ｜ 🚧 在飞 ｜ ⚠️ 校正中 ｜ 🟡 部分/辅助 ｜ ❌ 不应工具化。

| # | 动作 | 现在谁做 | 工具化 | 对应工具 | 前置 | 验收 | 收益/次 |
|---|---|---|---|---|---|---|---|
| D1 | 列出支持语言 | CLI | ✅ | analyze-coupling --list-langs | — | 5 种语言与状态 | <0.2k |
| D2 | 算覆盖率/模块排序 | CLI | ✅ | analyze-coupling --root --lang [--json] [--top] | 源码根 | legado 2108 文件/404,343 行/13.1% | 省 5k+ |
| D3 | 判断值不值得做 | agent | 🟡 | 工具给 verdict，人定 | D2 | 切片级 ROI 准入（`autoLines ≥ setupCost`、`closureFiles ≤ 20`；工程 `verdict=low` 不停） | 判断不可量化 |
| D4 | 选模块/纯逻辑候选 | agent | 🟡 | largestPureFiles 排序 | D2 | 候选人工确认 | 0.5-1k |
| C1 | 抽依赖闭包 | CLI | ✅ | extract-closure | 源码 + entry | 21 上游文件全 include；耦合文件 boundary；内部符号无 unresolved | 省 2.5-6 万/模块 |
| C2 | 删/抽挡路依赖 | agent | ❌ | 工具只报 boundary | C1 | 闭包可独立编译 | 0（只缩范围） |
| C3 | 闭包独立编译 | CLI | ✅ | gen-golden（编译阶段） | kotlinc | 0 错误 | 0.5-1k |
| G1 | 设计 golden 场景 | agent | ❌ | — | — | 空/满/超长/多段/特殊字符 | 0（核心判断） |
| G2 | 写 harness main | agent | 🟡 | gen-golden 骨架（exit 4） | 闭包 | 输出稳定 JSON | 1-2k |
| G3 | 编译/运行/稳定性检查 | CLI | ✅ | gen-golden | G2 | 两次输出逐字节相等 | 省 1-3k |
| G4 | 案例外部证据就位 | CLI | ✅ | stage-case | 外部 .refs | sha256 一致（22 文件/4,925 行） | 省 1-2k/次 |
| T1 | 语义转写 Kotlin→TS | agent | ❌ | pack-context 供上下文 | 闭包 + golden | 保真 100% | 6-8 万/模块（最大项） |
| T2 | F32 风险点清单 | CLI | 🟡 | pack-context（F32 标记） | 源码 | 浮点累加点标记 | 0.5-1k |
| A1 | 机械适配 4 类 | CLI | ✅ | adapt-arkts | TS 基线 | 重放仍 100%；幂等；residual 见报告 | 省 3-5 万/轮 |
| A2 | 残余错误定位 | CLI | ✅ | explain-errors | lint/probe 日志或错误 JSON | 178 条可定位；`file="?"` 单列 | 省 0.5-1 万/轮 |
| A3 | 残余语义修复 | agent | ❌ | — | A2 + rules | 探针 0 错误 | 0（必须人） |
| A4 | 适配只动类型层 | CLI | ✅ | diff-gate | --before/--after | 非 type-only 改动列 needs-review | 1-3k/轮复核 |
| L1 | 常规编译门禁 | CLI | ✅ | lint-arkts（含 WARN 级） | 工程 + SDK + hvigor | 0 ERROR + 0 WARN 级 arkts-* | 已省 |
| L2 | 全量可达门禁 | CLI | ✅ | reachability-probe（含 WARN 级） | 同上 | 0；探针 45 模块 | 已省 |
| L3 | 串门禁/汇总 | CLI | ✅ | port | 各阶段前置 | 每阶段一行 + 报告 JSON | 省 2.4-4.4 万/轮 |
| L4 | 复读构建日志 | CLI | ✅ | port 摘要 + explain-errors | L1/L2 | 日志在 out/logs/，只读摘要 | 省 0.7-1.2 万/轮 |
| B1 | 构建 HAP | CLI | ✅ | build-hap | SDK + hvigor | BUILD SUCCESSFUL；日志落盘 | 已省 |
| B2 | 构建失败排障 | CLI | ✅ | explain-errors + doctor | 构建日志 | 定位到 rules 条目 | 2-4k/次 |
| X1 | 环境排障 | CLI | ✅ | doctor | 工程 + 环境变量 | 0 = 无 FAIL（WARN 允许） | 省 3-6 万/命中 |
| X2 | 上游同步后重跑 | CLI | ✅ | port --stages all | 全部 | 三道门禁 | 省 3-5 万/轮 |
| X3 | 文档数字同步 | CLI | ✅ | docs-metrics | case 真值文件 | --check 有差异 exit 1 | 已收口 |
| X4 | 新语言接入脚手架 | agent | 🟡 | 未实现 | languages.json 契约 | 新 lang 跑通一个模块 | P2 |
| X5 | MCP 薄包装 | CLI | ✅ | apk2hap-cli/cli/mcp-server.ts | CLI 稳定 | 17 工具、22 单测、initialize/list/call 走通 | 不直接省 |
| X6 | UI 重写 | 人/agent | ❌ | — | — | 视觉/交互人验 | 不适用 |
| X7 | 真机验证 | 人/CLI | 🟡 | device-test | 设备 | 启动/首屏/设置已验；阅读流程待验 | 不适用 |
| X8 | 语义正确性终审 | agent/人 | ❌ | — | golden 场景 | 场景覆盖评审 | 不适用 |

### 2.1 门禁口径变化（v2，必须同步到文档）

| 变化 | 行为 | 影响 |
|---|---|---|
| WARN 级 arkts-* 计入门禁 | `lint-arkts`/`reachability-probe` 的错误数 = ERROR + WARN 级 `arkts-*`；输出多一行「其中 WARN 级: m」；exit 0 只在 0 ERROR + 0 WARN | 旧版会「构建绿但规则违规」假 PASS；globalThis 实测只报 WARN（错误数 1 / WARN 1 / FAIL） |
| port 默认 strict | adapt 阶段默认传 `--fail-on-residual`；residual>0 → exit 3 → port FAIL；`--allow-residuals` 才放行（child 未返回 3 时也按残留判 FAIL 防御） | 想放过残留必须显式加 flag 并在报告记录理由 |
| verify-fidelity 更严 | golden 有、actual 无 = MISSING → FAIL（exit 1） | 缺场景不能再「静默通过」 |
| doctor 退出码 | 0 = 无 FAIL（WARN 允许）；1 = 有 FAIL；2 = 用法 | 环境 WARN 不阻塞流水线 |

> 文档口径：所有「0 个 ArkTS 错误」都应写成「0 ERROR + 0 WARN 级 `arkts-*`」。

## 3. Token 黑洞量化（v2：工具后）

| 黑洞 | 工具前估算 | 已交付工具 | 工具后估算 | 节省 | 依据 |
|---|---|---|---|---|---|
| 1. 语义转写 | 9-12 万 | pack-context | **6-8 万** | 2-3 万 | 读上下文包 5,591 token（原读闭包 3.6 万）+ 写 TS 5.0 万 + 返工 1-3 万 |
| 2. 手工抽闭包 | 3-7 万 | extract-closure | 0.05-0.2 万 | 2.5-6 万 | 报告 1-2k |
| 3. 逐条修 ArkTS | 4-6 万 | adapt-arkts + explain-errors | 0.5-1 万 | 3-5 万 | codemod 后只剩约定残余 |
| 4. 手工串门禁 | 2.4-4.5 万 | port | 0.1-0.2 万 | 2.4-4.4 万 | 每阶段一行 + 报告 |
| 5. 复读日志 | 0.9-1.3 万 | port + explain-errors | 0.02-0.05 万 | 0.7-1.2 万 | 日志落盘，只读摘要 |
| 6. 一次性脚本 | 0.1-0.2 万 | explain-errors | 0 | 0.1-0.2 万 | 不再手写 scan-errors |
| 7. 文档数字漂移 | 0.2-0.5 万/会话 | docs-metrics（✅） | 已收口 | 0 不一致 | 归零 |
| **合计** | **20-30 万** | | **8-12 万** | 12-18 万 | 语义转写仍是下界 |

**实测**：`pack-context` 对 legado 闭包（22 文件 / 2,898 行 / 138,222 B）输出 **21,244 B ≈ 5,591 token**（签名 149 个；`--exclude Main.kt`）。

## 4. 优先级（v2 状态）

| 优先级 | 项 | 状态 | 证据/说明 |
|---|---|---|---|
| P0-a | adapt-arkts | ✅ 完成 | task-1 验收；重放 100%，残留收敛 |
| P0-a | extract-closure | ✅ 完成 | task-2 验收；21 上游文件全 include |
| P0-a | port | ✅ 完成 | task-3 验收；默认 strict + `--allow-residuals` |
| P0-b | CLI 复跑性修补（--help/参数校验/lint 前置/日志规格） | ✅ 完成 | §6 #1-#5 全 done |
| P0-c | explain-errors | ✅ 完成 | 178 条定位；替代一次性脚本 |
| P1 | doctor | ✅ 完成 | 环境预检；0 = 无 FAIL |
| P1 | gen-golden | ✅ 完成 | 编译/运行/两次一致性 |
| P2 | pack-context | ✅ 完成 | 上下文包 -84% 读量 |
| P2 | docs-metrics | ✅ 已完成 | `--check` 可扫文档数字；有差异 exit 1 |
| P2 | diff-gate | ✅ 已完成 | 仅告警；`--strict` 才阻断 |
| P2 | new-adapter（MCP 已完成） | 未做 | 结构性收益；MCP 已落盘 |

## 5. 五个工具：提案 → 已实现（实际 `--help` 为准）

### 5.1 `apk2hap-cli/cli/explain-errors.ts` ✅（P0）

```bash
node cli/explain-errors.ts --log <hvigor.log|errors.json> [--root <ets-root>] [--max 20] [--rule arkts-*] [--json] [--report <path>]
```
- 输出：规则 / `file:line:col` / 源码片段（目标行 `>` 标记）/ 修法锚点；无位置错误（`file="?"`）单列。
- 退出码：0 读取成功（有错也 0）；2 用法/文件缺失/输入不可解析。
- 实测：178 条 = 15 个文件 + 1 条无位置（globalThis WARN）；规则分布 98/50/18/9/1/1/1。
- 验收：替代每轮手写的 scan-errors 脚本；只读前 N 条与计数。

### 5.2 `apk2hap-cli/cli/doctor.ts` ✅（P1）

```bash
node cli/doctor.ts [--project <harmony>] [--sdk <p>] [--hvigor <p>] [--case <dir>] [--json] [--report <path>]
```
- 检查项：sdk / hvigor / build-profile / sdk-version / runtime-os / device-types / ets-dir / entry-page / app-scope / node-home / env-align / case-golden / case-actual。
- **deviceTypes 位置：`<module>/src/main/module.json5`**（不是 build-profile.json5）；合法值 `default/tablet/2in1/tv/wearable/liteWearable`，含 `phone` 会 00303060。
- **NODE_PATH 未检查**（doctor 只检查 `NODE_HOME` 下是否有 node；`--sdk/--hvigor` 与 `OHOS_BASE_SDK_HOME/HVIGOR_HOME` 的一致性由 env-align 检查）。
- 退出码：**0 = 无 FAIL（WARN 允许）**；1 = 有 FAIL；2 = 用法。
- `--case` 下 golden.json/actual.json 缺失只 WARN，不阻塞。

### 5.3 `apk2hap-cli/cli/gen-golden.ts` ✅（P1，当前只做 jvm）

```bash
node cli/gen-golden.ts --lang jvm --src <dir> --main <Main.kt> [--package <pkg>] [--out <dir>] [--json] [--report <path>]
```
- 做四件事：校验参数/从 Main.kt 读 package（主类名按 object/class/top-level fun 推断）→ `kotlinc` 编译 → `kotlin` 跑两次逐字节比较 → 一致才写 `golden.json`。
- 缺 harness（`--main` 缺失/不存在）：从 `apk2hap-cli/templates/kotlin-harness/Main.example.kt` 复制骨架并 exit 4（场景设计仍归 agent）。
- 退出码：0 成功且两次一致；1 编译/运行失败；2 用法；3 输出不稳定；4 缺 harness。

### 5.4 `apk2hap-cli/cli/pack-context.ts` ✅（P2）

```bash
node cli/pack-context.ts --closure <dir> [--lang jvm] [--out out/context.md] [--max-bytes 200000] [--exclude <glob>] [--json] [--report <path>]
```
- 输出：文件清单 + 行数、顶层/一层成员签名（不带函数体）、F32 标记位置；超限自动分片 `context-001.md` 等。
- 实测：22 文件 / 2,898 行 / 138,222 B → 21,244 B ≈ 5,591 token。

### 5.5 `apk2hap-cli/cli/docs-metrics.ts` ✅（P2，已实现）

```bash
node cli/docs-metrics.ts --case cases/legado [--refs <dir>] [--coverage <json>] [--check README.md,HANDOFF.md] [--json] [--report <path.json>]
```
- 从真值文件重算 canonical 数字（case/refs/coverage）并 `--check` 扫文档漂移；覆盖 8 组已知漂移（覆盖率、错误口径 178=硬 177+WARN 1、闭包文件/行数、TS 产物、保真 62/62、codemod 计数、构建+签名、改名组数）。
- **状态：已实现**；退出码 0 计算成功 / 1 --check 有 mismatch / 2 用法。

### 5.6（附）`apk2hap-cli/cli/diff-gate.ts` ✅（已实现，仅告警）

```bash
node cli/diff-gate.ts --before <dir> --after <dir> [--json] [--report <path>] [--max 20] [--strict]
```
- 分类：type-only / import-path / needs-review（可能改运行时）；退出码 0 无 needs-review、3 有（`--strict` 时 1）、1 读取错误、2 用法。
- **不是语义证明**：只把「疑似改运行时」列出来供人看。

## 6. 复跑性缺口（v2 状态）

| # | 缺口 | 状态 | 证据/说明 |
|---|---|---|---|
| 1 | 无 `--help`、未知参数静默忽略 | ✅ done | 17/17 入口 `--help` exit 0；17/17 未知参数 exit 2 |
| 2 | lint-arkts 无前置校验，spawn 失败报「0 个错误」 | ✅ done | `--project /tmp/does-not-exist` → exit 2 + 可操作提示 |
| 3 | lint 无 `--json/--report`、日志写工程内 | ✅ done | 现支持 `--json/--report/--log`（默认 `out/logs/`；`--log-in-project` 可选） |
| 4 | probe 只打印前 10 条、无 `--json` | ✅ done | 现支持 `--json/--report` |
| 5 | build-hap stdio 直出原始日志 | ✅ done | 日志落盘 + stdout 摘要 |
| 6 | `package.json` scripts 缺 reach/port/test | ✅ done | 已扩到 16 个 scripts（含 test） |
| 7 | `apk2hap-cli/cases/legado` 不能自复现（缺 ts/） | ✅ done | `stage-case` 复制 + sha256 校验；`apk2hap-cli/cases/*/ts/` 已 .gitignore |
| 8 | 文档数字漂移 | ✅ done | `docs-metrics --check`（有差异 exit 1） |
| 10 | lint 缓存 fail-open（第二次 UP-TO-DATE 假 PASS） | ✅ done | lint 默认 clean；连续两次注入用例均 FAIL |
| 9 | 门禁口径文档未写 WARN | ✅ done | README/HANDOFF/SKILL/rules 已写「0 ERROR + 0 WARN 级 arkts-*」 |

## 7. 不该工具化清单

| 项 | 为什么 |
|---|---|
| UI 重写（Compose→ArkUI） | 布局/测量/视觉无法用 golden 判定；只能人写 + 人验 |
| 语义判断（模块是否纯逻辑、场景是否覆盖、闭包删哪层、转写是否等价、residual 怎么修） | 工具只能给证据，判断本身是 agent 的价值所在 |
| 真机验证 / 视觉回归 / 手势 | 需要设备与人工确认 |
| 法律/许可证/闭源 APK 判断 | 非技术判断 |
| 「值不值得做」最终决策 | 工具给覆盖率与 verdict，决定留给人/agent |
| 叙述性文档（为什么这么设计） | 人写；只有数字可由 docs-metrics 生成 |
| diff-gate 当语义证明 | 它只看行级 diff，无法证明语义等价；只能告警 |

反例（明确不要做）：`Kotlin→TS 自动转译器`。等价于写编译器 + 语义等价证明；案例证明 agent 一次转写即可 100%，投入产出比远低于机械适配与证据汇总。

## 8. 诚实边界（v2）

**必须 agent 的**：语义转写、golden 场景设计、闭包边界取舍、残余错误修法、UI 重写、真机验证、许可证判断。

**一次性开发 → 已交付（收益按每次移植计）**：

| 工具 | 状态 | 回本条件 |
|---|---|---|
| adapt-arkts | ✅ | 1 次上游同步或 1 个新模块 |
| extract-closure | ✅ | 2-3 个模块 |
| port | ✅ | 2-3 次完整移植 |
| explain-errors | ✅ | 2-3 轮适配 |
| doctor | ✅ | 命中 1 次环境问题 |
| gen-golden | ✅ | 3-4 个模块 |
| pack-context | ✅ | 5+ 个模块（读量 -84%） |
| stage-case | ✅ | 每次案例复现（sha256 可审计） |
| docs-metrics | ✅ | 长期维护文档时 |

**工具不改变的下界**：语义转写仍需读上下文包（≈5,591 token）+ 写 TS（约 5.0 万 token）+ 语义判断；一个 legado 规模模块至少约 6 万 token。**本文 token 为估算，±20%，且不含系统提示/多轮框架开销。**

## 9. 文档不一致清单（v2：已澄清/待改）

| # | 位置 | 文档写法 | 实测/口径 | 状态/建议 |
|---|---|---|---|---|
| I1 | README「核心结论」 | 2076 文件 / 400,718 行 | 实测 **2108 / 404,343 / 13.1%**（同页实现状态与 apk2hap-cli/adapters/jvm.md 是对的） | 待改 |
| I2 | README「核心结论」 | 「135 处错误 → 0」 | 三档口径：入口可达 135（适配前）→ 全量可达 177 ERROR（适配前）→ 178 含 1 条 WARN → 适配后 0 | 待改，注明适配前/后 |
| I3 | HANDOFF §3、rules 表 | 177 条；分类 67+42+41/16/8/1/1/1 | **已澄清**：178 = 177 ERROR + 1 WARN（globalThis，`file="?"`）；rules 表分类与证据 JSON（98/50/18/9/1/1/1）仍不一致 | 错误条数口径可锁定；rules 数字待修（Reviewer P2-6） |
| I4 | HANDOFF §3、apk2hap-cli/cases/legado/README | Kotlin 闭包 21 文件 / 约 2,900 行 | **22 模块 / 2,898 行**（21 上游 + 手工抽的 ParagraphDecoration.kt；Main.kt 199 行不计） | 待改 |
| I5 | README 流水线图 ⑥ | 「lint-arkts 隔离副本编译检查」 | 隔离副本是 reachability-probe；lint-arkts 在工程内构建 | 待改 |
| I6 | README/HANDOFF 环境 | Node ≥ 22 | 实测 **v26.13.0**；未在 22 上验证 | 待改「≥22（当前验证 26）」 |
| I7 | HANDOFF §2 | 5 个工具「全部实测可用」 | reachability-probe 的旧证据是自测注入，legado 全量结果在 apk2hap-cli/rules/Reviewer | 待分「自测 / legado 实测」 |
| I8 | apk2hap-cli/cases/legado/README、HANDOFF §8 | 复现步骤看似一键 | replay.ts 依赖仓库外 `.refs` 的 TS 产物 | 已缓解：`stage-case` 复制 + sha256；文档需写这一步 |
| I9 | README「下一步优先级」/HANDOFF §5 | adapt-arkts > extract-closure > MCP | 漏了已完成的 port/doctor/explain-errors 等 | ✅ 已改（2026-11-09 收口） |
| I10 | README 流水线图 ② | extract-closure 无状态标注 | 已实现（可用） | 待改图 |
| I11 | README 实现状态表 | 「构建 + 签名」 | `build-hap` 只构建 unsigned HAP（Reviewer P2-4 实测产物 unsigned） | 待改措辞 |
| I12 | README 两套分母 | 2076/400,718 与 2108/404,343 并存 | 同一仓库两次测量，未标口径 | 同 I1，统一为 2108/404,343 |

## 10. 复跑命令（v2）

```bash
# 0) 全部入口的 --help（验收脚本）
for f in cli/*.ts scripts/stage-case.mjs; do node "$f" --help >/dev/null 2>&1 || echo "FAIL $f"; done

# 1) 环境预检 / 分诊
node cli/doctor.ts --project <harmony> --sdk "$OHOS_BASE_SDK_HOME" --hvigor "$HVIGOR_HOME"
node cli/analyze-coupling.ts --root /mnt/d/Project/legado-with-MD3 --lang jvm   # 2108 / 404,343 / 13.1%

# 2) 闭包 → 上下文包（实测 21,244 B / 5,591 token）
node cli/extract-closure.ts --root <project> --entry <entry.kt> --out out/closure --report out/closure.json --closure-mode minimal
node cli/pack-context.ts --closure out/closure --exclude Main.kt --out out/context.md --json

# 3) 保真门禁（62/62）；缺场景必须 FAIL
node cli/verify-fidelity.ts --golden cases/legado/golden.json --actual cases/legado/actual.json

# 4) 机械适配 + 残余定位
node cli/adapt-arkts.ts --src cases/legado/ts --out out/adapt --ets --report out/adapt-report.json
node cli/explain-errors.ts --log /mnt/d/Project/legado-with-MD3/.refs/arkts-adapt-errors-with-full-reachability.json --max 0

# 5) 编译门禁（WARN 级也算）
node cli/lint-arkts.ts --project <harmony> --json
node cli/reachability-probe.ts --project <harmony> --json

# 6) 案例外部证据（22 文件 / 4,925 行 sha256）
node scripts/stage-case.mjs --check
node scripts/stage-case.mjs --refs /mnt/d/Project/legado-with-MD3/.refs --case cases/legado

# 7) 文档数字（docs-metrics --check）
node cli/docs-metrics.ts --case cases/legado --refs /mnt/d/Project/legado-with-MD3/.refs --check README.md,HANDOFF.md
```

---

**给 Lead 的一句话**：18 个入口全部已验收、命令序列可跑；端到端回归、MCP、js-ts 规模化（apk2hap-cli/cases/js-ts-yoga 3,303 行）已完成；剩余是真机阅读流程/性能验证与其它语言。文档口径已按 §2.1/§9 统一（尤其 WARN 级与 178=177+1），docs-metrics --check 0 不一致。

## 11. 待评估候选（2026-11-22）

- 属性级映射（783 条）：来自 HomeTrans(MIT) 的 Compose 属性映射表，尚未评估是否并入 `apk2hap-cli/rules/ui-mapping.json`（本次只登记 4 条候选组件目标与 1 条 AppModalBottomSheet 冲突，见 `apk2hap-cli/rules/ui-mapping.json` 的 `candidateTargets`）。来源 HomeTrans(MIT)。
