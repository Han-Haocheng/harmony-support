# agentSlots 下沉清单：BookHelp（只分析，不实现；task-111）

> 目标：回答「BookHelp 闭包的 451 个 agentSlots 里，哪些可以确定性模板化，哪些必须有界 agent，哪些不可下沉」。
> 输入：真实 BookHelp transcribe-pack 任务 JSON + dependency-advisor / resource-map / ui-skeleton 三份报告。
> 日期：2026-11-11。只分析；本文不改代码、不生成 codemod、不改 README/package/GitHub。

## 0. 结论

1. **基线**：185 文件、403 符号、1,631 条原始风险、451 agentSlots、24 auto、379 agent symbols、453 manualPoints（451 slots + 2 input）；agentLines 16,976，tokenEstimate 55,370。
2. **可新增确定性模板化的槽：101（保守）-126（进取）**，占 451 的 22.4%-27.9%；对应 1,226-2,243 行、13,523-16,167 token（占 55,370 的 24.4%-29.2%）。
3. **Top 类别**：
   - 简单 data class：75 槽 / 967 行 / 11,213 token（**按 token 第一，按槽数第一**）；
   - 常量 object：23 槽 / 1,013 行 / 2,420 token（**按行数第一**）；
   - 注解 import：19 槽 / 20 行 / 1,560 token（**按调用次数/低风险优先**）；
   - 简单 enum / interface 骨架 / 简单 const：4 + 3 + 2 槽，263 行，974 token。
4. **收益区间**：agentSlots 451 → **350（保守）/325（进取）**；agent symbols 379 → **297/272**；manualPoints 453 → **352/327**；agentLines 16,976 → **15,750/14,733**；token 55,370 → **41,847/39,203**。
5. **不可下沉（模板 blocked）**：复杂 data class 60/2,208、object 逻辑 46/5,437、函数逻辑 96/1,169、复杂 class 44/5,106、Room import 18/41、JDK import 35/171、val getter 13/119、复杂 enum 7/198、复杂 interface 6/284、反射/JNI 15 槽（覆盖 1,976 行）。这些仍要 agent/人工。
6. **优先级**：P0 注解 import（低风险快赢）→ P1 简单 data class（token 最大）→ P2 常量 object（行数最大）→ P3 enum/interface/const 小快赢；复杂 data/object/function 只做有界 scaffold，不承诺 auto。
7. **换模板不等于零成本**：data class 的 copy/equals/componentN、注解语义、Room schema、nullability 控制流、JDK API 都要验证；当前 task JSON 缺 golden/harmony-project/SDK，fidelity/lint/reach 需后续补。

## 1. 数据与口径

### 1.1 输入与范围

| 输入 | 范围 | 关键数字 | 用途 |
|---|---|---|---|
| out/review/b16b-a/transcription-task.json | BookHelp 闭包（185 文件） | files 185；symbols 403；risks 1,631；agentSlots 451；auto 24；agent symbols 379；manualPoints 453；agentLines 16,976；tokenEstimate 55,370 | **唯一** slot/行/风险主数据 |
| out/review/b16-dep.json | 整个 legado（2,650 源文件） | 228 Gradle deps；status auto 3 / partial 5 / manual 207 / none 13；blocked 1 | 校准 import/JDK/Room 的不可模板化面 |
| out/review/b16-resource.json | 整个 legado 资源 | strings 14,657；colors 907；drawables 231；manual 422；agentActions 100；conflicts 1；missing 1 | 说明资源工作独立于符号槽；BookHelp 闭包仅 1 个资源文件 |
| out/review/b16-ui-skeleton.out | 3 个真实 UI 页面（About/List/Form） | 节点覆盖 47.8% / 66.7% / 68.8%；v0.5；19 tests | 校准 UI 层：机械骨架可模板化，绘制/复杂状态仍 agent |
| 源文件 | /mnt/d/Project/legado-with-MD3（task JSON 的 source.closureDir 指向外部 .refs/closure-bookhelp） | — | 按 symbol line/endLine 截取源片段做形态判断 |

**注意**：三份报告的分母与 BookHelp 闭包不同（dependency/resource 是全 legado，UI 是 3 页真实页面），不能把它们的数字加到 451/16,976 上；仅用于校准「哪些类别没有模板化路径」。BookHelp 闭包内 Compose/Canvas/WebView 文件为 0，资源文件 1，因此 UI/resource 不在本清单的 slot 统计内。

### 1.2 统计口径

- **slot**：editPlan.files[].agent 的一项；一行/一个符号片段一个槽；**auto** 是 editPlan.auto（24 项，已有模板，不重复计算）。
- **lineCount**：task JSON 自带的行数；**tokenEstimate**：task JSON 自带估算；**不**用 wc -l 重算，避免口径漂移。
- **原始风险点**：task JSON risks[] 的条目数（1,631，按 file/line/evidence 重复计数）；**槽风险标记**：slot.risks[] 去重后的计数（451 槽合计 698 个标记，含 platform-api 72 个）；两者不可直接相加/对比。
- **主桶（disjoint）**：按 slot.kind + 源片段 + risk IDs 给每个槽分且只分一个桶；所有主桶相加 451/16,976/55,370 对账通过（见 §2.3）。
- **覆盖类别（overlap）**：一个槽可同时命中「nullability + data class + JDK」；覆盖表的槽/行可重叠，不能相加。
- **风险来源**：risk 分类来自 task JSON 的 risks[].id（kotlin-nullability、java-interop 等）；platform-api 只出现在 slot risks（imports 槽），不在 risks[] 的 1,631 里。
- **判定**：auto = 模板可生成且 guard 明确；bounded = 模板只生成 scaffold/签名，方法体/语义交 agent；blocked = 无可信模板，必须人工/agent（与 task JSON 的 blocked=0 不是同一概念，task 的 blocked 指平台阻断）。
- **方法可复跑**：读 task JSON 的 editPlan.agent，按 file/line/endLine 截源，按 kind/risks/apis/结构正则分桶；主桶脚本为分析临时脚本（不入库），数字由 §8 的字段核对。

## 2. 类别统计

### 2.1 符号类别（agent slots）

| 符号 kind | 槽数 | 行数 | token | 说明 |
|---|---:|---:|---:|---|
| class | 179 | 8,281 | 26,278 | 含 135 个顶层 data class（75 简单 + 60 复杂）与 44 个普通类/异常类；另有 16 个 data class 嵌套在 interface/其他槽 |
| object | 69 | 6,450 | 7,327 | 常量 object 23、逻辑 object 46 |
| imports | 72 | 232 | 6,490 | annotation-only 19、Room 18、JDK 35 |
| fun | 96 | 1,169 | 11,416 | Kotlin 扩展函数/业务函数 |
| enum | 11 | 270 | 1,207 | 4 简单、7 带构造/方法/注解 |
| val | 15 | 123 | 1,669 | 2 简单 const、13 getter/lazy |
| interface | 9 | 451 | 983 | 3 纯签名、6 带默认实现/sealed |
| **合计** | **451** | **16,976** | **55,370** | 与 summary 对账 |

> data class 的 151 = 75 简单 + 60 complex + 16 出现在 sealed interface/其他类中的嵌套 data class；后 16 已落 interface-bounded/class 桶，不重复计入主桶。

### 2.2 风险类别（原始风险点）

| 风险 ID | 原始风险点 | 含该风险的槽 | 典型模板影响 |
|---|---:|---:|---|
| kotlin-nullability | 718 | 158 | 可空字段/安全调用/!!：模板要显式 null 分支；不能只改类型 |
| java-interop | 214 | 43 | System/Thread/java.*/String.format：需换 @ohos 或自实现；JDK import 35 槽 |
| kotlin-data-class | 188 | 151 | copy/equals/hashCode/componentN：模板只生成字段/构造器，语义要补 |
| kotlin-properties | 96 | 46 | getter/setter、委托、lazy：部分可模板，复杂 getter 仍需 agent |
| kotlin-extension | 73 | 67 | 扩展函数：ArkTS 用普通函数/工具类，签名可模板、body 需 agent |
| kotlin-exceptions | 73 | 20 | 异常类型/传播：可模板类壳，行为需 agent |
| kotlin-sealed-when | 69 | 40 | sealed/when 穷尽性：判别联合 + switch，需人工确认分支 |
| kotlin-default-params | 50 | 31 | 默认参数：ArkTS 支持默认值，但重载解析不同 |
| kotlin-annotations | 30 | 9 | 注解可删/换；@IntDef/@SerialName 语义需处理 |
| kotlin-companion | 29 | 28 | companion 常量/工厂：可模板常量，工厂需 agent |
| kotlin-coroutines | 29 | 7 | suspend/Flow/launch：需 Worker/TaskPool/异步设计，不可语法模板 |
| reflection | 27 | 15 | Class.forName/反射：**blocked**（ArkTS 反射受限） |
| serialization | 24 | 3 | @Serializable/Gson：字段模板可，序列化契约需 agent |
| kotlin-generics | 6 | 6 | 泛型擦除/约束：模板可保留签名，复杂约束需 agent |
| kotlin-varargs | 5 | 2 | varargs：可映射剩余参数，调用点需核对 |

> 1,631 是原始条目；451 个槽的 risks[] 合计 698 个去重标记（platform-api 72 另计）。例如 nullability 原始 718 条，但只有 158 个槽命中。

### 2.3 主桶（disjoint，模板判定）

| 主桶 | 槽 | 行 | token | 槽风险标记 | 判定 | 说明 |
|---|---:|---:|---:|---:|---|---|
| data-simple | 75 | 967 | 11,213 | 108 | **auto** | 顶层 data class，无 body fun/companion，字段为标量/字符串/可空/字面量默认 |
| object-const | 23 | 1,013 | 2,420 | 1 | **auto** | object 仅 const/val 常量；注解/正则另判 |
| import-annotation | 19 | 20 | 1,560 | 19 | **auto** | androidx.annotation/compose.runtime 注解 import（不含 Room/JDK） |
| enum-simple | 4 | 72 | 427 | 0 | **auto** | 无构造/方法/@SerialName 的 enum |
| interface-skeleton | 3 | 167 | 323 | 7 | **auto** | 纯属性/方法签名，无默认实现 |
| const-simple | 2 | 4 | 224 | 0 | **auto** | 顶层 const val 字面量/算术表达式 |
| data-complex | 60 | 2,208 | 9,910 | 149 | **bounded** | body/companion/集合/默认调用的 data class；只生成字段 scaffold |
| object-logic | 46 | 5,437 | 4,907 | 104 | **bounded** | 含 fun/Regex/状态逻辑的 object |
| class-bounded | 22 | 2,967 | 2,635 | 63 | **bounded** | 有方法的普通类 |
| class-fields | 22 | 2,139 | 2,520 | 12 | **bounded** | 异常/字段类；构造器/继承需 agent |
| function-logic | 96 | 1,169 | 11,416 | 134 | **bounded** | 扩展函数/业务函数；签名可模板，body 需 agent |
| enum-complex | 7 | 198 | 780 | 14 | **bounded** | 带构造/方法/companion 的 enum |
| interface-bounded | 6 | 284 | 660 | 17 | **bounded** | sealed interface/默认实现 |
| import-room | 18 | 41 | 1,593 | 18 | **bounded/manual** | Room 注解承载 schema，需 relationalStore 设计 |
| import-jdk | 35 | 171 | 3,337 | 35 | **blocked** | java.*/javax.* import；需平台 API 替换，不是模板 |
| val-getter | 13 | 119 | 1,445 | 17 | **bounded** | 扩展 getter/lazy/委托；2 个简单 const 已归 const-simple |
| typealias | 0 | 0 | 0 | 0 | — | BookHelp 闭包无 typealias；有则 auto 模板 |
| **合计** | **451** | **16,976** | **55,370** | **698** | — | 对账通过 |

### 2.4 形态/风险覆盖表（可重叠，不能相加）

| 类别 | 槽数 | 覆盖行 | 相关原始风险点 | 模板判定 |
|---|---:|---:|---:|---|
| 枚举 enum | 11 | 270 | 14（complex 槽标记） | 4 auto，7 bounded |
| typealias | 0 | 0 | 0 | 有则 auto；本闭包无 |
| interface 骨架 | 9 | 451 | 24（interface 桶标记） | 3 auto，6 bounded |
| const/object 常量 | 25 | 1,017 | 1 | object 23 auto + const 2 auto |
| 注解 annotation | 4（嵌套）+19 import | 130 + 20 | 30 + platform-api 19 | 注解 import auto；@IntDef/@SerialName 需 guard |
| 简单 data class | 75 | 967 | 108 | auto |
| 复杂 data class | 60 | 2,208 | 149 | bounded |
| 属性 getter/setter | 13 + 46 risk 槽 | 119 | 96 | bounded（简单字面量可 auto） |
| 字符串模板 | 40 | 5,210 | 0 独立风险 ID（随 null/JDK 计） | 只做表达式映射，不单独 auto 槽 |
| null 检查 | 158 | 10,985 | 718 | 模板内生成显式判空；不算独立 auto |
| when/sealed | 40 | 5,482 | 69 | bounded；需人工分支确认 |
| 集合/协程 | 8 | 2,411 | 29 | bounded/blocked（协程调度） |
| JDK interop | 78 | 6,416 | 214 | blocked/bounded；不能语法模板 |
| 反射/JNI | 15 | 1,976 | 27 | **blocked** |
| 函数逻辑 | 96 | 1,169 | 134 | bounded |
| object 逻辑 | 46 | 5,437 | 104 | bounded |
| 普通 class | 44 | 5,106 | 75 | bounded |
| import/platform | 72 | 232 | platform-api 72 | 19 auto，18 Room，35 JDK |

> 覆盖行是「含该形态的槽的 lineCount 之和」，一个槽可同时出现在多行；例如 stringTemplate 40 槽覆盖 5,210 行，不代表可删 5,210 行。

## 3. 可确定性模板化清单（auto）

### 3.1 收益总表

| 模板 | 槽 | 行 | token | 槽风险标记 | 保守/进取 |
|---|---:|---:|---:|---:|---|
| T1 import-annotation | 19 | 20 | 1,560 | 19 | 保守 |
| T2 data-simple | 75 | 967 | 11,213 | 108 | 保守 |
| T3 enum-simple | 4 | 72 | 427 | 0 | 保守 |
| T4 interface-skeleton | 3 | 167 | 323 | 7 | 保守 |
| T5 object-const | 23 | 1,013 | 2,420 | 1 | 进取 |
| T6 const-simple | 2 | 4 | 224 | 0 | 进取 |
| **保守合计（T1+T2+T3+T4）** | **101** | **1,226** | **13,523** | **134** | — |
| **进取合计（+T5+T6）** | **126** | **2,243** | **16,167** | **135** | — |

### 3.2 模板草案

**T1 import-annotation（19 槽 / 20 行 / 1,560 token）**

~~~text
规则表（按 import 全名 allowlist）：
  androidx.annotation.Keep|NonNull|Nullable|IntDef|Retention|Target  -> 删除 import
  androidx.compose.runtime.Stable|Immutable                          -> 删除 import
  androidx.room.*                                                    -> 不进入本模板（走 T7/Room 设计）
guard：一个 imports 槽的全部 apis 都在 allowlist；任一 Room/JDK api -> residual
输出：剩余 import + 本文件去掉对应注解；不生成 @ohos 注解
验收：无 allowlist import 残留；两次运行字节一致；ArkTS 编译通过
~~~

**T2 data-simple（75 槽 / 967 行 / 11,213 token）**

~~~text
guard：顶层 data class；无 body 的 fun/companion/get()/set()；
      字段类型为 String/Int/Long/Float/Double/Boolean/枚举/上述可空；
      默认值为字面量/null；无 List/Map/Set/Flow/Regex/System.currentTimeMillis/Gson；
      本闭包扫描 .copy( 与解构用法为 0（若出现 -> residual/agent）
模板：
  export class <Name> {
    <field>: <type>;            // 可空 -> | null；默认值放构造器
    constructor(<args>) { ... }
  }
不做：equals/hashCode/componentN/copy；如调用点需要，列出 residual，不假装 auto
~~~

**T5 object-const（23 槽 / 1,013 行 / 2,420 token）**

~~~text
guard：object 仅 const val/val 常量；无 fun；不含 Regex( 初始化；
      @IntDef 嵌套 annotation class -> 删除注解，生成 type union/const 注释；
模板：
  export class <ObjectName> {
    static readonly <name>: <type> = <literal>;
  }
  或顶层 export const（若引用点只读）
不做：object 内的函数/委托/companion 工厂；出现即 residual
~~~

**T3 enum-simple（4 槽 / 72 行 / 427 token）**

~~~text
guard：enum entries 只有标识符；无构造参数、无 fun、无 @SerialName；
模板：export enum <Name> { A, B, C }
不做：带构造/方法/注解的 enum（7 槽 -> bounded）
~~~

**T4 interface-skeleton（3 槽 / 167 行 / 323 token）**

~~~text
guard：interface 只有属性/方法签名，无默认 body，无泛型复杂约束；
模板：export interface <Name> { name: string; f(x: T): R; }
不做：sealed interface（6 槽 -> bounded）；默认实现需手写
~~~

**T6 const-simple（2 槽 / 4 行 / 224 token）**

~~~text
guard：顶层 const val，表达式为字面量/算术（含位运算/单位换算）；
模板：export const NAME: number = <folded literal>
不做：集合/entries/lazy/委托/getter（13 槽 -> bounded）
~~~

### 3.3 有界 scaffold（不算 auto）

- T7 data-complex：生成字段/构造器 + 空方法标记，agent 填 copy/companion/默认调用/集合；60 槽/2,208 行。
- T8 object-logic / class-bounded：生成类壳/签名，函数体 agent；68 槽/8,404 行。
- T9 function-logic：生成签名 + 空 body，agent 填逻辑；96 槽/1,169 行。
- T10 import-room / import-jdk：只生成待办清单，不生成 import；18+35 槽/212 行。
- T11 null/when/sealed/collections/coroutines/JDK interop：生成检查清单/类型提示，不自动改控制流。

## 4. 有界 agent / 不可下沉清单

| 类别 | 槽 | 行 | 为什么不能 auto |
|---|---:|---:|---|
| data-complex | 60 | 2,208 | companion/方法/集合/默认调用；copy/equals 语义要设计 |
| object-logic | 46 | 5,437 | Regex 构造、函数、状态；不是纯常量 |
| function-logic | 96 | 1,169 | 扩展函数解析、集合链、空值控制流；签名可模板，body 不可 |
| class-bounded | 22 | 2,967 | 方法/companion/异常传播 |
| class-fields | 22 | 2,139 | 异常/继承/构造器语义 |
| import-room | 18 | 41 | Room 注解 = schema；需 relationalStore/DAO 设计 |
| import-jdk | 35 | 171 | java.*/javax.*；需 @ohos 或自实现，**blocked** |
| val-getter | 13 | 119 | 扩展 getter/lazy/委托；求值时机不同 |
| interface-bounded | 6 | 284 | sealed/默认实现；分支穷尽性 |
| enum-complex | 7 | 198 | 构造参数/方法/companion |
| 反射/JNI | 15 | 1,976 | ArkTS 反射受限；无确定性等价 |
| UI 自绘/WebView/AndroidView | 0（本闭包） | 0 | 本闭包无 Compose；平台层仍 blocked，不能模板化 |
| null/when/coroutines/JDK 横切 | 覆盖 158/40/8/78 | — | 只能有界改写，不能按槽 auto |

**不可下沉的定义**：不存在「输入符号片段 → 输出 ArkTS 片段」的可信总函数，或必须知道调用点/运行时/数据库 schema 才能决定。主桶 325 个槽（451-126）不属于 T1-T6；表中按类别列出时反射等会与其他桶重叠（所以行相加 340 > 325），其中 import-jdk 35、反射 15、Room 18 属 blocked，其余为 bounded agent。

## 5. 收益估算

### 5.1 保守 / 进取

| 指标 | 基线 | 保守（101 槽） | 进取（126 槽） |
|---|---:|---:|---:|
| 新增 auto slots | 0 | 101（22.4%） | 126（27.9%） |
| auto slots 总数（含已有 24） | 24 | 125 | 150 |
| 剩余 agentSlots | 451 | 350 | 325 |
| 剩余 agent symbols（379 起） | 379 | 297 | 272 |
| 被移出 agent 的行 | 0 | 1,226（7.2%） | 2,243（13.2%） |
| 剩余 agentLines | 16,976 | 15,750 | 14,733 |
| 被移出 token | 0 | 13,523（24.4%） | 16,167（29.2%） |
| 剩余 tokenEstimate | 55,370 | 41,847 | 39,203 |
| manualPoints（453） | 453 | 352 | 327 |

### 5.2 口径与敏感性

- token 降幅（24%-29%）显著高于行数降幅（7%-13%），因为每个槽有固定上下文/指令开销；**减少调用次数比减少行数更值钱**。
- 若只落 T2 data-simple（75 槽），约 967 行/11,213 token；若只落 T5 object-const，约 1,013 行/2,420 token。两者是独立收益，不互相依赖。
- data-simple 的 75 槽是「无 body/无复杂类型/无 copy 使用」的强 guard 结果；若后续发现序列化/相等性调用，按 residual 回退，实际可能低于 75。
- 保守不含 object-const/const（因注解/常量 class 形态仍要边界核对）；进取假设 T5/T6 的 25 槽全部通过 guard。
- 不能把 101/126 当成「manual 率降低」：这些槽原本已在 agent 预算里，模板化减少的是 agent 工作量；是否降低最终 manual 率取决于这些槽的产出是否不再需要人工复核。按行数估计，manual 率的直接影响 ≤13.2% 的 agent 部分，不等于整体 78% manual 下降。

## 6. 风险与验证

### 6.1 主要风险

- **data class 语义**：ArkTS 无 data class；不生成 equals/hashCode/componentN/copy。若调用点用相等性/解构/JSON 序列化，模板产物会「编译过但行为不同」→ 必须 residual。
- **注解语义**：@Entity/@PrimaryKey/@IntDef/@SerialName 不是纯编译期装饰；删除会丢 schema/序列化/类型约束。T1 只覆盖注解 import，不覆盖 Room（T10）。
- **nullability**：Kotlin 可空/!!/安全调用到 ArkTS 要显式判空；模板字段可带 | null，但控制流不可模板。
- **常量 object**：@IntDef annotation class、Regex 初始化、companion 工厂不属于 T5；枚举/常量值类型要核对。
- **Room/JDK**：Room 18 槽和 JDK 35 槽是 schema/API 设计，不是文本模板；dependency 报告也显示 228 deps 中仅 3 auto、207 manual。
- **字符串模板/扩展函数**：Kotlin 字符串模板、扩展接收者、集合链在 ArkTS 的运行时/解析不同；只能有界。
- **验证缺口**：当前 task JSON 的 warnings 明确 golden-missing / harmony-project-missing / sdk-missing；fidelity/lint/reach 现在不能直接跑，必须先补 golden/工程/SDK。

### 6.2 验证方式

| 层级 | 手段 | 通过标准 |
|---|---|---|
| 模板单测 | 每模板 3 正例 + 2 反例（guard 拒绝） | 输出稳定、residual 明确、两次运行逐字节一致 |
| 结构 | 与 task JSON symbol/line 对照 | 生成符号数/字段/方法签名完整；无 Kotlin 注解/JDK import 残留 |
| 编译 | ArkTS fixture 工程 lint-arkts | 0 ERROR + 0 WARN 级 arkts-* |
| 可达 | reachability-probe | 0 ERROR/0 WARN；生成文件全部可达 |
| 行为 | gen-golden + verify-fidelity（BookHelp 固定入口/场景） | fidelity 100%，MISSING=0；当前缺 golden，需先补 |
| 计数 | 重新生成 transcription-task.json | agentSlots 451→350/325；新增 auto 101/126；blocked 不增加；token 下降 |
| 回归 | 已有 24 auto + 3 份报告 | 旧 auto 不变；dependency/resource/UI 分类不恶化 |

## 7. 可转 codemod 任务拆分（建议）

1. **C1 import-annotation（P0）**：19 槽/20 行/1,560 token；规则表 + 删除注解；验收 fixture + 无 Room/JDK 误伤 + lint/reach；预计 1-2 人天。
2. **C2 data-simple（P1）**：75 槽/967 行/11,213 token；模板 + guard + copy/equality 扫描；验收 fixture + BookHelp 重新生成 task；预计 4-6 人天（含语义 residual）。
3. **C3 object-const（P2）**：23 槽/1,013 行/2,420 token；@IntDef/annotation class 规则 + 常量 class；验收 fixture + 常量值核对；预计 2-3 人天。
4. **C4 enum/interface/const（P3）**：9 槽/243 行/974 token；三个小模板；预计 1-2 人天。
5. **C5 bounded scaffold（不做 auto）**：data-complex/object-logic/function-logic 只生成壳和 TODO；不计入本清单的 101/126。

## 8. 来源、计数与复跑

- 主数据：out/review/b16b-a/transcription-task.json；summary 字段：
  files 185 / symbols 403 / risks 1631 / agentSlots 451 / auto 24 / agent 379 / blocked 0 / agentLines 16976；slot tokenEstimate 求和 55,370（本文口径）。
- 三份报告：out/review/b16-dep.json（228 deps；auto 3/partial 5/manual 207/none 13/blocked 1）、out/review/b16-resource.json（strings 14657/colors 907/drawables 231/manual 422/agentActions 100/conflicts 1/missing 1）、out/review/b16-ui-skeleton.out（About 47.8%、List 66.7%、Form 68.8%；v0.5）。
- 源片段：/mnt/d/Project/legado-with-MD3/<task.file> line..endLine；closureDir 为外部 .refs/closure-bookhelp（当前仓库无 .refs，按 task JSON 为准）。
- 复跑核心：
  ~~~
  node -e "const j=require('./out/review/b16b-a/transcription-task.json');console.log(j.summary);const s=j.editPlan.files.flatMap(f=>f.agent);console.log(s.length,s.reduce((n,x)=>n+(x.lineCount||0),0),s.reduce((n,x)=>n+(x.tokenEstimate||0),0));"
  node -e "const j=require('./out/review/b16-dep.json');console.log(j.summary)"
  node -e "const j=require('./out/review/b16-resource.json');console.log(j.summary)"
  ~~~
- 口径限制：主桶是启发式分类（kind/源片段/risk IDs），边界槽可能有 ±几槽误差；所有关键数字已按 summary 对账（451/16,976/55,370）。若要作为 codemod 输入，先用 C1/C2 的 fixture 复核分类，再把 residual 回写 task JSON。
- 只分析：本文没有生成/修改任何代码；后续 codemod 需另立任务并遵守 fail-closed 门禁。
