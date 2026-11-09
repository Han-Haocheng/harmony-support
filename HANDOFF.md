# 交接文档

> 给下一个会话（人或 agent）接手用。先读这份，再读 `README.md` 和 `skills/arkts-port/SKILL.md`。

## 1. 这个项目要解决什么

把**各类源码**迁移到 HarmonyOS（ArkTS）这件事，从"凭感觉重写"变成"有证据的流水线"。

核心主张：**没有 golden 对照的转换不予采信。**
现存的两类资源（AI 规则包、迁移评测基准）都缺这一环——规则包只有提示词，基准只测 agent 不提供转换。

## 2. 当前状态（2026-11-09）

### 工具（全部实测可用）

| 工具 | 作用 | 实测证据 |
|---|---|---|
| `cli/analyze-coupling.ts` | 算可自动覆盖率，决定值不值得做 | legado JVM：2108 文件 / 404,343 行 → **13.1%**；modules/web JS/TS：34 文件 → **83.1%** |
| `cli/verify-fidelity.ts` | 保真度门禁 | legado 案例 **100%（62/62 页）** |
| `cli/lint-arkts.ts` | 常规编译门禁 | harmony 工程 **0 错误** |
| `cli/reachability-probe.ts` | 全量可达门禁（临时副本注入探针） | 自测：无人 import 的文件注入 `as const`，普通构建 0 错误、探针抓到 |
| `cli/build-hap.ts` | 构建 HAP | harmony 工程 BUILD SUCCESSFUL |

### 语言适配器

| 语言 | 状态 | 说明 |
|---|---|---|
| jvm（Kotlin/Java） | ✅ 已验证 | 唯一跑通全流程的语言 |
| js-ts | ⬜ 规划 | 架构已留，未跑真实模块 |
| dart | ⬜ 规划 | 整包迁移应走 flutter_flutter 重编 |
| c-cpp | ⚠️ 受限 | 只建议纯算法库 |
| swift | ⬜ 规划 | |

## 3. 已验证的硬数字（cases/legado）

| 项 | 数值 |
|---|---|
| Kotlin 闭包 | 21 文件 / 约 2,900 行 |
| TS 转写产物 | 22 文件 / 4,925 行 |
| 场景 / 页数 | 16 / 62 |
| **语义保真度** | **100%（62/62 逐字全等）** |
| ArkTS 错误（7 个可达模块） | 135 |
| ArkTS 错误（全量 22 模块可达） | **177** |
| ArkTS 错误（适配后） | **0** |

## 4. 关键决策与理由（别推翻，除非有证据）

| 决策 | 理由 |
|---|---|
| **两段式**：语义转写 → ArkTS 适配 | 语义错误和语法错误混在一起无法定位；分两段后每段有独立验收标准 |
| **必须过 TS 中间层** | TS 能在 Node 跑，才能拿原实现做基准比对；直接产 .ets 就没有可执行的验收 |
| **可达性探针是必需项** | ArkTS 只检查从 entry 可达的模块；实测漏检 42 个错误、8 个文件 |
| **MCP 放最后** | 先把确定性 CLI 做稳，MCP 只做薄包装；否则逻辑分叉成两份 |
| **语言用适配器** | 流水线阶段语言无关，只有三个钩子（耦合正则 / golden 运行 / harness 模板）随语言变 |
| **诚实边界** | 工具必须输出"可自动覆盖率"和"必须人工的部分"，不做全自动的幻觉 |

## 5. 未完成项（按优先级）

1. **`adapt-arkts` codemod**（最高优先）
   177 处错误全是机械的：43 个 `XxxOptions` + 41 个 `XxxPatch` + 9 组类型改名 + 9 处 `as const`。
   做成 codemod 后每次上游同步都能自动跑。规则清单在 `rules/arkts-restrictions.md`。
2. **`extract-closure`**：目前靠手工抽闭包，见 `templates/kotlin-harness/README.md`
3. **第二个语言的适配器验证**：建议选 js-ts（成本最低，ArkTS 是 TS 超集）
4. **MCP server**：薄包装上面 5 个 CLI

## 6. 已知未验证风险

- **真机运行**：只验证到「编译通过 + 分页数据一致」，没有设备跑过
- **ArkUI 渲染层等价**：UI 是重写的，与 Compose 的视觉/交互一致性没测
- **浮点边界**：52 处 `// F32:` 标记在合成场景里一个都没触发，真实字体度量下可能触发
- **其余 4 种语言**：只有架构和模板，没有任何真实模块验证

## 7. 环境依赖

| 项 | 要求 |
|---|---|
| Node | ≥ 22（用原生 TS type stripping，无构建步骤） |
| OpenHarmony SDK | 7.0-Release / API 26，目录必须是 `$OHOS_BASE_SDK_HOME/26.0.0/{ets,js,native,toolchains,previewer}` |
| hvigor | 6.26.x，从 `https://repo.harmonyos.com/npm/` 取 |
| 构建坑 | 见 `rules/pitfalls.md`（SDK 目录、版本号字符串、deviceTypes 无 phone） |

legado 环境里的现成路径：
- SDK：`/mnt/d/Project/legado-with-MD3/.ohos-sdk/linux`
- hvigor：`/mnt/d/Project/legado-with-MD3/.ohos-tools/node_modules`

## 8. 新会话怎么接手

1. 读：`README.md` → `adapters/README.md` → `skills/arkts-port/SKILL.md` → `rules/arkts-restrictions.md`
2. 跑一遍验证环境还在：
   ```bash
   node cli/analyze-coupling.ts --list-langs
   node cli/verify-fidelity.ts --golden cases/legado/golden.json --actual cases/legado/actual.json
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
