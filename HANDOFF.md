# apk2hap 交接文档

[文档索引](docs/README.md)

> 项目原名 `arkts-port`；GitHub 仓库已重命名为 `apk2hap`，本地目录可能仍是 `arkts-port`（另有 symlink `apk2hap`）。
> 给下一个会话（人或 agent）接手用。先读这份，再读 `README.md` 和 `apk2hap/skills/apk2hap/SKILL.md`。

## 1. 这个项目要解决什么

把**各类源码**迁移到 HarmonyOS（ArkTS）这件事，从"凭感觉重写"变成"有证据的流水线"。

核心主张：**没有 golden 对照的转换不予采信。**
现存的两类资源（AI 规则包、迁移评测基准）都缺这一环——规则包只有提示词，基准只测 agent 不提供转换。

## 2. 当前状态（2026-11-09）

**方向（用户 2026-11-09 定）**：尽可能把流程变成确定性工具 + 少量固定 SKILL；token 花在一次性工具上，不花在每次 APK 移植的重复重写上。agent 只做判断与例外，机械动作交给 CLI。

### 工具（全部实测可用，23 个入口 = 21 个 apk2hap/cli/*.ts + 2 个脚本）

| 工具 | 作用 | 实测证据 |
|---|---|---|
| `apk2hap/cli/analyze-coupling.ts` | 算可自动覆盖率，决定值不值得做 | legado JVM：2,108 文件 / 404,343 行 → **13.1%**；modules/web JS/TS：34 文件 / 3,057 行 → **6.9%**（.d.ts 8/475、纯数据 2/809 单列；旧口径 83.1% 已废弃） |
| `apk2hap/cli/triage-boundary.ts` | 低 API 文件边界拆分分诊（splittable-candidate/boundary-only/ui/not-worth） | legado 漏斗 834→71→35→5；apk2hap/tests/triage-boundary.test.ts |
| `apk2hap/cli/assess-conversion.ts` | 四类转换占比评估（automated/semi-automated/manual/non-convertible），规则 apk2hap/rules/conversion-share.json | legado 2,095 文件 / 402,965 行；conservative 6.67/12.80/78.01/2.52（默认）；broad 11.81/24.66/60.75/2.78（--profile broad）；--production-only 2,093/402,755；规则 v1.1；apk2hap/tests/assess-conversion.test.ts |
| `apk2hap/cli/doctor.ts` | 环境/工程预检（13 项） | legado 环境 13/13 PASS；空 deviceTypes / 空版本号 / 缺 module.json5 均 FAIL |
| `apk2hap/cli/extract-closure.ts` | 从 entry 抽 JVM/js-ts 依赖闭包 | jvm：21 include / 2,880 行 + 1 boundary，internal 0；js-ts：modules/web souce.ts 3 include / 295 行，external @vueuse/shared，internal 0；alias 开启后 apk2hap/src/api/index.ts include 1→2、external 5→4、internal 0、aliases 2；--out 默认允许 .refs/out/dist/build 安全子目录，其它需 --allow-out-in-root |
| `apk2hap/cli/pack-context.ts` | 生成转写上下文包 | jvm：22 文件 / 2,898 行 → 21,244 B；js-ts：modules/web/src 29 文件 / 2,859 行 / 135 签名（51 顶层 + 84 成员）/ 7,037 B；--no-members 可关；确定性、可分片 |
| `apk2hap/cli/gen-golden.ts` | 编译/运行 + 跑两次稳定性门禁 + 写 golden；--manual-extractions 注入 boundary stub/替换片段；--main 必须在 --src 内 | jvm：legado golden sha256 与案例一致；js-ts：node harness 两次（chapterProgress 297 B）；随机 exit 3、缺 harness exit 4；--manual-extractions（boundary stub/替换，未解析引用 fail-closed） |
| `apk2hap/cli/verify-fidelity.ts` | 保真度门禁 | legado 案例 **100%（62/62 页）**；缺场景 MISSING 算 FAIL；0 可比项 → N/A/NO_ITEMS，不再误报 0%；NO_ITEMS 且场景全等 → PASS |
| `apk2hap/cli/adapt-arkts.ts` | ArkTS 机械适配 codemod | legado：43 Options / 41 Patch / 9 as const / 9 对改名；残留 8 条硬错误（4 个人工点）；规则 3 只改类型位置 |
| `apk2hap/cli/arkts-fix.ts` | 对 adapt-arkts 产物做两类高置信机械修复（as-const-object→enum、object-type-alias→interface） | yoga 136→12（22 处变换，-91.2%）；legado 0 命中；apk2hap/tests/arkts-fix.test.ts 9/9 |
| `apk2hap/cli/ui-skeleton.ts` | UI 主路径是整页模板替换：9 个实测模式（覆盖 96.1%）先组件后模板；本工具只对单个 Compose .kt 生成 ArkTS/ArkUI 骨架与 `manualPoints`（可注入 Harmony 工程副本） | About/List/Form 三页 smoke 节点覆盖 61.1%；build + probe 0/0；apk2hap/tests/ui-skeleton.test.ts 17/17；不承诺整页生成或等价 |
| `apk2hap/cli/diff-gate.ts` | 适配只动类型层告警 | codemod 产物 0 needs-review；人工适配抓到 2 处运行时改动（exit 3） |
| `apk2hap/cli/explain-errors.ts` | 错误 → file:line + 源码 + 修法锚点 | 178 条基线：177 条定位，file="?" 单列 |
| `apk2hap/cli/lint-arkts.ts` | 常规编译门禁 | 干净工程 0 错误；WARN 级 arkts-* 计入；默认 clean（连续两次注入用例均 FAIL，修复前第二次假 PASS） |
| `apk2hap/cli/reachability-probe.ts` | 全量可达门禁（临时副本注入探针） | 参考工程 45 模块 / 0 错误；注入 globalThis 抓到 WARN 假 PASS |
| `apk2hap/cli/build-hap.ts` | 构建 HAP | harmony 工程 BUILD SUCCESSFUL；unsigned HAP（未配置签名） |
| `apk2hap/cli/port.ts` | 一条命令编排 9 阶段门禁（autofix / device 均可选） | 全链 7/7 PASS（已适配产物）；device 阶段真机 check PASS、install+launch+截图 PASS（10.42.0.48:40135，AGC 签名 HAP）；diff WARN；lint/reach FAIL 自动 explain-errors；日志/JSON 报告；autofix 为 opt-in，只影响 diff（appliedToGates=false） |
| `apk2hap/cli/case.ts` | 统一 case runner（stages/runner 双模式，读 `apk2hap/cases/<case>/case.json`） | 3 个 case 统一清单；apk2hap/tests/case.test.ts 14/14；退出码 0/1/2/3 |
| `apk2hap/scripts/stage-case.mjs` | 案例外部证据一键就位/校验 | 22 文件 / 4,925 行；sha256 校验；`apk2hap/cases/legado/ts` 已 gitignore |
| `apk2hap/cli/docs-metrics.ts` | canonical metrics + 文档数字检查 | README/HANDOFF 数字漂移可检测；`--check` 有 mismatch 时 exit 1 |
| `apk2hap/scripts/acceptance.mjs` | 端到端发布回归 | 5 阶段：stage→golden→replay→adapt→arkts-gate；无 SDK 4 PASS+1 SKIP；带 SDK 5/5 PASS（~31s） |
| `apk2hap/cli/device-test.ts` | 真机 check/install/launch/hilog/screenshot | 10.42.0.48:40135 实测 check；Huawei AGC 签名 HAP 已 install+launch；UI 首屏+设置页已验证；未签名 → 9568320；9568276 残留需先 uninstall；不绕过签名 |
| `apk2hap/cli/mcp-server.ts` | MCP 薄包装（JSON-RPC over stdio） | 17 个工具；22 单测；initialize/tools/list/tools/call 手工走通 |

MCP 已实现（薄包装，只转发现有 CLI）。

### 语言适配器

| 语言 | 状态 | 说明 |
|---|---|---|
| jvm（Kotlin/Java） | ✅ 已验证 | 唯一跑通全流程的语言 |
| js-ts | ✅ 机制 + 规模化 | 工具侧 jvm+js-ts；apk2hap/cases/js-ts（9 行）+ apk2hap/cases/js-ts-yoga（3,303 行 MIT）G1-G4 PASS，ArkTS 136→0；剩余 parse-keypress/aur-sync 候选 |
| dart | ⬜ 规划 | 整包迁移应走 flutter_flutter 重编 |
| c-cpp | ⚠️ 受限 | 只建议纯算法库 |
| swift | ⬜ 规划 | |

## 3. 已验证的硬数字（apk2hap/cases/legado）

| 项 | 数值 |
|---|---|
| Kotlin 闭包 | **22 模块 / 2,898 行**（21 个上游文件 + 手工抽取 ParagraphDecoration.kt） |
| 含 harness 的源码 | 23 文件 / 3,097 行（另 Main.kt 199 行） |
| TS 语义转写产物 | 22 文件 / **4,925 行** |
| ArkTS 适配产物 | 22 文件 / **5,597 行**（类型层新增） |
| 场景 / 页数 | 16 / 62 |
| **语义保真度** | **100%（62/62 逐字全等）** |
| ArkTS 错误（入口 7 模块可达） | 135 |
| ArkTS 错误（全量 22 模块可达） | **178 原始 = 硬 177 + 1 条 WARN**（多出 42 条分布在 8 个未检查文件） |
| codemod 自动量 | 43 XxxOptions + 41 XxxPatch + 9 处 as const + 9 对同名 type+const（9 个 XxxValue 声明：8 type + 1 interface） |
| codemod 后残留 | **8 条硬错误（4 个人工点）** → 人工修完 **0** |
| 构建 | BUILD SUCCESSFUL，**unsigned HAP**（未配置 signingConfig） |

## 4. 关键决策与理由（别推翻，除非有证据）

| 决策 | 理由 |
|---|---|
| **两段式**：语义转写 → ArkTS 适配 | 语义错误和语法错误混在一起无法定位；分两段后每段有独立验收标准 |
| **必须过 TS 中间层** | TS 能在 Node 跑，才能拿原实现做基准比对；直接产 .ets 就没有可执行的验收 |
| **可达性探针是必需项** | ArkTS 只检查从 entry 可达的模块；实测漏检 42 个错误、8 个文件 |
| **MCP 放最后** | 先把确定性 CLI 做稳，MCP 只做薄包装；否则逻辑分叉成两份 |
| **语言用适配器** | 流水线阶段语言无关，只有三个钩子（耦合正则 / golden 运行 / harness 模板）随语言变 |
| **诚实边界** | 工具必须输出"可自动覆盖率"和"必须人工的部分"，不做全自动的幻觉 |
| **机械适配做成 codemod** | 177 硬错误中绝大多数是 4 类机械变换；每次上游同步重跑即可，不再逐条人工修 |
| **适配只动类型层要有自动证据** | diff-gate 把改动分为 type-only / import-path / needs-review；人工运行时改动必须被标出 |
| **门禁 fail-closed** | WARN 级 arkts-* 也计入 0 错误；port 的 adapt 默认 strict；verify-fidelity 缺场景算 FAIL；doctor 缺前置 exit 2 |
| **案例外部证据 stage，不入库 GPL 派生代码** | apk2hap/scripts/stage-case.mjs 从外部 .refs 复制 22 文件并校验 sha256；仓库保持干净 |

## 5. 未完成项（按优先级）

1. **端到端回归已固化**：`apk2hap/scripts/acceptance.mjs`（5 阶段、无 SDK 自动 SKIP、带 SDK 全链 5/5 PASS）；后续只需在发布前跑一次
2. **第二个语言的适配器验证**：js-ts 工具侧已支持；机制案例 `apk2hap/cases/js-ts` 与规模化案例 `apk2hap/cases/js-ts-yoga`（3,303 行 MIT）均 G1-G4 PASS，后者 ArkTS 136→0；modules/web 仍 6.9%，不作为规模化证据；下一候选 parse-keypress/aur-sync
3. **diff-gate 接入 port**：目前适配后手动跑；可选做成 port 的 WARN 阶段（exit 3 记 WARN，不 FAIL）
4. ~~MCP server~~ ✅ 已完成（`apk2hap/cli/mcp-server.ts`，22 单测）
5. **真机运行 / ArkUI 渲染等价**：启动/首屏/设置导航已真机验证；阅读流程、性能、渲染等价仍需人验

## 6. 已知未验证风险

- **真机运行**：已在 CMM-AL10 / HarmonyOS 7 / API 26 上 install+launch，首屏（我的）与设置（高级）截图正常；阅读流程/性能未验；hilog 有 ImageSource/Plugin 非致命错误
- **ArkUI 渲染层等价**：UI 是重写的，与 Compose 的视觉/交互一致性没测
- **浮点边界**：52 处 `// F32:` 标记在 TS 转写产物里，合成场景一个都没触发；真实字体度量下可能触发
- **codemod 是轻量词法实现**：不覆盖模板字面量内部、嵌套对象类型、re-export/namespace import 的跨文件改名（这些进 residual，宁可不改坏）
- **其余 3 种语言（dart / c-cpp / swift）**：只有架构和模板，没有任何真实模块验证；js-ts 已有机制 + 规模化验证（apk2hap/cases/js-ts、apk2hap/cases/js-ts-yoga）
- **WARN 级 arkts-* 解析依赖 hvigor 日志格式**：升级 hvigor 时需同步 lint/probe/explain 三处解析

## 7. 环境依赖

| 项 | 要求 |
|---|---|
| Node | ≥ 22（用原生 TS type stripping，无构建步骤）；当前验证 **26.13.0** |
| Kotlin | kotlinc / kotlin（gen-golden 用）；当前验证 **2.4.21** |
| OpenHarmony SDK | 7.0-Release / API 26，目录必须是 `$OHOS_BASE_SDK_HOME/26.0.0/{ets,js,native,toolchains,previewer}` |
| hvigor | 6.26.x，从 `https://repo.harmonyos.com/npm/` 取 |
| 构建坑 | 见 `apk2hap/rules/pitfalls.md`（SDK 目录、版本号字符串、deviceTypes 无 phone） |

legado 环境里的现成路径：
- SDK：`/mnt/d/Project/legado-with-MD3/.ohos-sdk/linux`
- hvigor：`/mnt/d/Project/legado-with-MD3/.ohos-tools/node_modules`
- 案例外部证据：`/mnt/d/Project/legado-with-MD3/.refs`

## 8. 新会话怎么接手

1. 读：`README.md` → `apk2hap/adapters/README.md` → `apk2hap/skills/apk2hap/SKILL.md` → `apk2hap/rules/arkts-restrictions.md`
2. 跑一遍验证环境还在：
   ```bash
   node cli/doctor.ts --project /mnt/d/Project/legado-with-MD3/.refs/arkts-check \
     --sdk /mnt/d/Project/legado-with-MD3/.ohos-sdk/linux \
     --hvigor /mnt/d/Project/legado-with-MD3/.ohos-tools/node_modules
   node cli/analyze-coupling.ts --list-langs
   node scripts/stage-case.mjs --refs /mnt/d/Project/legado-with-MD3/.refs
   node cases/legado/replay.ts > out/actual.json
   node cli/verify-fidelity.ts --golden cases/legado/golden.json --actual out/actual.json
   node --test
   ```
3. 从第 5 节的优先级 1 开始做

## 9. 相关外部资源

| 资源 | 用途 |
|---|---|
| `hbxs0571/legado-with-md3-harmonyos` | 同一项目的鸿蒙重写（GPL-3.0），移植时的参考实现 |
| `wip3l/harmony-book-source-engine` | 鸿蒙书源解析内核（GPL-3.0），CSS/XPath/JSONPath/@js + QuickJS |
| `htk007/harmonyos-ai-migration-rules` | AI 规则包（只有提示词，无工具） |
| `efflora-harmonyos-migration-bench` | 迁移评测基准（只测 agent） |
| `skip.dev` | Swift→Android 的商业转译产品，验证了"转译+原生产物"这个模式 |

## 10. 固定命令速查

完整命令序列、token 纪律与三道门禁见 `apk2hap/skills/apk2hap/SKILL.md`。不要在这里复制第二份，避免漂移。
