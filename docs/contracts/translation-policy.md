# 翻译政策契约：translation-policy

契约版本: 1

> 2026-11-21（Lead 裁决 R7/R8：补 schemaVersion `translation-policy/1`、百分比补分子）。依据：out/verify/REPORT.md（X 档机械测量，363 槽/15,798 行）、docs/agent-slot-reduction.md（既有口径）。本文件只定义政策，不替项目做决定。

## 1. 契约目的

1. **防止边界 X 被逐槽自由裁量。** 同一项目里两个 agent 对「when 能不能改 switch」给出不同答案，产物就无法统一评审。
2. **防止默认转写。** Lead 决策：默认不转写；只有 residual 里列明的模块/成员才进转写。政策表是「列明」的依据，不是放行开关。
3. **让一次性决定显式。** 每个边界问题必须有默认值、影响面与决定人；不允许「做着看」。
4. **防止把「已决」当「已验证」。** 接受某条政策只改变档位归属，不证明语义等价；等价性仍要 golden/fidelity 证据。

## 2. 结构定义

### 2.1 政策记录字段

| 字段 | 类型 | 必填 | 语义 |
|---|---|---|---|
| `id` | string | 是 | `P1`…`P6`，不复用 |
| `question` | string | 是 | 一句话说明边界问题 |
| `options` | array（≥2） | 是 | 可选做法 |
| `default` | string | 是 | 未裁决时执行的选项；默认值必须等于「不转写」 |
| `impact` | object | 是 | `{direction, slots, lines, refs[]}`；direction 取 `X→A` 或 `A→X`，只写原始命中数 |
| `owner` | string | 是 | 决定人（项目所有者 / 既有口径） |
| `status` | enum | 是 | `accepted`（已有决定）/ `open`（未决） |
| `decisionRef` | string | status=accepted 时必填 | 决策卡或既有文档锚点 |

### 2.2 政策表（v1）

| id | 问题 | 可选项 | 默认值 | 影响（只写原始命中数，增量重算） | 由谁决定 |
|---|---|---|---|---|---|
| **P1** | 编译期注解是否删除（@Entity/@Keep/@IntDef/@Stable/@NonNull 等） | (a) 删除 (b) 保留等价注解 (c) 逐注解分类 | **删除**（既有口径 docs/agent-slot-reduction.md:24） | A1 全体 48 槽/114 行（REPORT.md:26）；其中 16 个 `import androidx.room.Entity`（REPORT.md:85）按现有口径计入 A1；若改为保留 @Entity 语义，这 16 槽不再属 A1，增量需重算 | 已有口径；变更须项目所有者落卡 |
| **P2** | Room schema 是否保留（@Entity/@PrimaryKey/@ColumnInfo 的建表语义） | (a) 放弃 schema，用 ArkTS 自建存储 (b) 保留 schema (c) 逐表决定 | **不保留**（保持 X4，不转写） | X4 4 槽/40 行（REPORT.md:37）具备 X→A 形态；增量需重算 | 项目所有者一次性决定 |
| **P3** | when→switch/查表是否算等价改写 | (a) 算（模板可下放） (b) 不算 (c) 仅无副作用纯分支算 | **不算**（保持 X6） | X6 7 槽/108 行（REPORT.md:39）具备 X→A 形态；增量需重算 | 项目所有者 |
| **P4** | data class 的相等性/copy/componentN/序列化是否必须保真 | (a) 必须逐位保真 (b) 仅被业务使用的成员保真 (c) 不要求 | **必须保真**（保持 X5） | X5 30 槽/327 行（REPORT.md:38）具备 X→A 形态；与 P2 的合计增量需逐条重算，本文不预写 | 项目所有者 |
| **P5** | sealed 运行期类型判断能否用标签/枚举替代 | (a) 能 (b) 不能 (c) 仅封闭枚举集能 | **不能**（保持 X1） | X1 3 槽/19 行（REPORT.md:34）具备 A 形态，需重判；报告未给结论 | 项目所有者 |
| **P6** | 协程/DI/Glide/Rhino 等架构依赖能否替换为 Harmony 等价 API | (a) 允许（映射表驱动） (b) 不允许 (c) 仅无状态调用允许 | **不允许**（保持 X3） | X3 1 槽/65 行（REPORT.md:36）具备 A 形态（推断）；Rhino 属 C3 2 槽/1,139 行（REPORT.md:42）仍阻塞 | 项目所有者 |

六条覆盖当前 X 档的边界问题（X1–X6）。「由谁决定」不是逐槽的 agent，而是项目所有者的一次性决定；agent 只能引用政策 id，不能改写政策。

### 2.3 政策与 residual 白名单的关系

1. 默认值 = **不转写**；residual 只能列已裁决为「接受」的模块/成员（Lead 决策 #2）。
2. 未裁决的政策一律按默认值执行；某成员触及 P1–P6 任一问题时，`residual.members[].policyId` 必须指向该政策。
3. 政策从默认改为接受，必须由 owner 落决策（flow 决策卡），`policyVersion` 加 1，并重算影响；不得在任务内顺手改。
4. 接受不改变「已验证」状态：只改档位归属，不改等价性结论；等价仍需 golden/fidelity 证据。

### 2.4 档位基线与重算要求

原始档位基线（可复算，REPORT.md:11–15）：A 100 槽/588 行；X 44 槽/494 行；B 203 槽/12,680 行（占 **80.3% = 12,680/15,798**）；C 16 槽/2,036 行；合计 363 槽/15,798 行。

政策落表后可把部分 X 归入 A，**具体增量需按政策逐条重算**，本文不预写聚合值。契约正文禁止出现「A 变成 N 槽 / N 行」这类推算；只允许引用原始档位与 A1–A8、X1–X6 的命中数。

## 3. 不变约束

1. **默认不转写不可改**（Lead 决策 #2）；改动必须升 major 并附新决策。
2. 每条政策必须有 `owner` 与 `default`，不得留空；默认值只能是「不转写」方向。
3. **禁止槽级覆盖**：agent 不得在单个槽上就地决定 P3 算等价、P2 不保留 schema 等；只能引用已 accepted 的政策 id。
4. `id` 不复用；`status` 变更只能追加历史，不得覆盖旧状态。
5. 任何 accepted 政策必须保留「未验证」标注，直到有 golden/fidelity 证据；不得把档位改写写成语义等价。
6. **不写聚合推算值**：政策影响面只引用原始命中数；聚合增量必须由重算产出并单独留档，不得写进本契约。
7. 版本规则：改默认值、删政策、改影响结论 ⇒ major；新增政策（P7…）⇒ minor。

## 4. 校验方式

1. 表结构：§2.2 每行六列（id/问题/可选项/默认值/影响/决定人）均非空；`options` ≥2。
2. 引用闭包：verdict 的 `residual.members[].policyId` 若非 null，必须命中 {P1…P6}。
3. accepted 政策必须有 `decisionRef`；没有即契约失败（open 政策允许缺）。
4. 默认一致性：某政策默认值为「不转写」时，residual 不得包含仅因该政策才可转写的槽。
5. 聚合值守卫：契约正文搜索「变 … 槽」类句式应为 0 命中；影响列只允许出现原始命中数与「需重算」。
6. 影响数字可追溯：每条 impact 的 refs 必须指向 REPORT.md 的具体行。
7. 版本闸：`policyVersion` 单调递增，且每次 +1 都有一条决策记录。
8. 与 translation 实现联检：转写器遇到未 accepted 的 P 类槽必须停在 X，不得自动改写。

## 5. 已知未覆盖

1. **X2 为 0 槽**（REPORT.md:35），没有样本验证「未落表的协程/DI/UI/存储调用」这条边界。
2. **B 档内部机械残余未测**（REPORT.md:90）：大槽内部的纯 getter 等未单独计入，政策表不覆盖。
3. **切语句/去注释是启发式**（REPORT.md:92），槽数可能有 ± 偏差；政策影响面基于当前 363 槽口径。
4. **A4 的 Regex 常量语义差异未验**（REPORT.md:86）：`\p{...}`/RegexOption 在 ArkTS 侧是否等价，本表未列政策。
5. **21 条 data-class-residual warning 未逐条定级**（docs/agent-slot-reduction.md:25）；P4 接受后仍需逐条验证 copy/componentN。
6. **政策只覆盖 X 档**：UI/资源槽不在本表；BookHelp 闭包内 Compose/Canvas/WebView 为 0、资源文件 1（docs/agent-slot-reduction.md:45），换闭包需重算。
7. 影响数字全部基于一份闭包（363 槽/15,798 行），不能外推到其它工程。
8. 没有政策到 `apk2hap-cli/rules/` 的机器可读映射；本任务不允许改 apk2hap-cli/rules/，落地需另开卡。
