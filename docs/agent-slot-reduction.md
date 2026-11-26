# agentSlots 下沉清单：BookHelp（只分析，不实现；task-111）

> 目标：回答「BookHelp 闭包的 451 个 agentSlots 里，哪些可以确定性模板化，哪些必须有界 agent，哪些不可下沉」。
> 输入：真实 BookHelp transcribe-pack 任务 JSON + dependency-advisor / resource-map / ui-skeleton 三份报告。
> 日期：2026-11-11。只分析；本文不改代码、不生成 codemod、不改 README/package/GitHub。

## 0. 结论

1. **基线**：185 文件、403 符号、1,631 条原始风险、451 agentSlots、24 auto、379 agent symbols、453 manualPoints（451 slots + 2 input）；agentLines 16,976，tokenEstimate 55,370（输入：closure-bookhelp 子集，18,459 行）。
2. **C1/C4（task-115）**：C4 实际 **7 槽 = enum 4 + const 2 + interface 1**；C1 19；26 个新 auto 条目（101 行/2,319 token）。2 个旧 interface auto 因默认方法体回退 agent（30 行/220 token），净增 **24 槽/71 行/2,099 token**：auto 24→**48**，agentSlots 451→**427**，autoLines 135→**206**，agentLines **16,905**，manualPoints **429**，token **53,271**。
3. **C3 object-const（task-118）**：原桶 23 槽，实际只 **13 槽**（23→13；10 个因嵌套 annotation class/@IntDef 或复杂初始化不 auto，316 行/1,054 token 留 agent）。C3 净增 **13 槽/697 行/1,366 token**：auto 48→**61**，agentSlots 427→**414**（不是 404），autoLines 206→**903**，agentLines 16,905→**16,208**，manualPoints 429→**416**，token 53,271→**51,905**。
4. **C2 data-simple（task-122）**：原桶 75 槽，实际闭包内 data class 槽共 **133 槽**，其中 **47 槽 auto、86 槽留 agent**。C2 净增 **47 槽/377 行/6,405 token**：auto 61→**108**，agentSlots 414→**367**（不是 339），autoLines 903→**1,280**，agentLines 16,208→**15,831**，manualPoints 416→**369**，token 51,905→**45,500**。86 个不 auto 按主因：类体/继承 40、非标量类型 32、参数注解（Room/@ColumnInfo）7、非字面量默认值 7。
5. **Top 类别**：
   - 简单 data class（已落 C2）：**47 / 377 / 6,405**（原桶 75/967/11,213；86 槽不 auto）；
   - 常量 object（已落 C3）：**13 / 697 / 1,366**（原桶 23/1,013/2,420；10 槽不 auto）；
   - 注解 import（已落 C1）：19 / 20 / 1,560（低风险快赢）；
   - enum + const + interface 骨架（已落 C4）：4 + 2 + 1 槽，81 行，759 token。
6. **不可下沉（模板 blocked）**：复杂 data class 60/2,208、object 逻辑 46/5,437、函数逻辑 96/1,169、复杂 class 44/5,106、Room import 18/41、JDK import 35/171、val getter 13/119、复杂 enum 7/198、复杂 interface 6/284、C3 排除的 10 个 object（316 行/1,054 token）、C2 排除的 86 个 data class 槽、反射/JNI 15 槽（覆盖 1,976 行）。这些仍要 agent/人工。
7. **优先级**：C1/C4/C3/C2 已完成；C5 有界 scaffold 已落（284/363 槽生成壳 + `TODO(C5)`，79 槽不生成；auto 108 / agentSlots 363 不变；映射扩表后重算，见第 10 条）。复杂 data/object/function 只做有界 scaffold，不承诺 auto。
8. **口径**：
   - **默认方法体不 auto**：C4 只收纯签名 interface；默认实现体（fun body、属性 getter/setter body）、sealed interface 回退 agent。BaseRssArticle/PrivateUnlockTarget 因此从旧 auto 回到 agent，ReaderTextShaper（纯签名）才 auto；这解释 interface 3→1、C4 9→7、结果 427 而非 423。
   - **嵌套 annotation class/复杂初始化不 auto**：C3 只收纯 const/val 常量 object；@IntDef 嵌套 annotation class 4 个 + 复杂初始化/组合常量 6 个 = 10 槽排除；所以 23→13、427→414（不是 404）。
   - **类体/非标量/参数注解/非字面量默认值不 auto**：C2 只收顶层、无类体、无继承、字段全标量白名单（String/Char/Int/Long/Short/Byte/Float/Double/Boolean 及其可空）、默认值全字面量的 data class；泛型、`{ }` 类体、`@Entity`/`@PrimaryKey`/`@ColumnInfo`/`@SerialName`、`List/Map/Set/Flow/自定义类/枚举/函数类型`、`System.currentTimeMillis()` 等调用与引用前参的默认值一律留 agent。所以 75→47、414→367（不是 339）。
   - **编译期注解按 C1 同口径删除**：`@Keep`/`@Stable`/`@NonNull` 等 C1 allowlist 内的注解不阻断 C2，模板在 target 顶部写 `// 已删除编译期注解：@X`；`@Entity` 等承载 schema/序列化语义的注解仍拒绝。
9. **换模板不等于零成本**：data class 的 copy/equals/componentN、注解语义、Room schema、nullability 控制流、JDK API 都要验证。C2 额外产出 `data-class-residual:` warning，列出闭包内 `.copy(`/`componentN` 调用点（本闭包 21 条 warning，含 1 条汇总行），不假装语义等价；当前 task JSON 缺 golden/harmony-project/SDK，fidelity/lint/reach 需后续补。
10. **映射表扩容后的基线重算（2026-11-20）**：`apk2hap-cli/rules/api-mapping.md` 从 12 条映射扩到 **58 条**（symbol 18 / architecture 21 / method 7 / none 12，manualRules 12），其中 architecture 映射把 **4 个 imports 槽**收敛成可映射调用，于是 agent 侧变 **agentSlots 363**（旧 367）、**agentLines 15,798**（旧 15,831）、**manualPoints 365**（旧 369）、**agentSlotTokens 44,947**（旧 45,500）；auto 仍 **108**、blocked 仍 0、模板计数不变（data-class 47 / object-const 13 / import-annotation 19）。scaffold 仍 **284** 槽（class 132 / object 56 / fun 96），`scaffold=null` 由 83 降到 **79**（imports **49** / interface 10 / enum 7 / val 13）。第三代体积（`--rules rules` 相对路径、两次运行逐字节一致）：promptChars **430,708**（同日代码旧映射 433,939）、taskJsonBytes **1,949,908**（旧映射 1,955,609）；sha256 见 §8 末条。**本文数字分五代，勿混用**：**第一代**＝2026-11-11～11-16 旧映射（12 条）各阶段实测及其磁盘产物，即 451/427/414、b20 与 b21-impl 的 367/15,831/45,500，b21-impl 体积 433,547 / 1,942,038（sha 见 §8）；**第二代**＝P1/P2 修复后另行重跑（12 条映射，未存为 `out/review/b21-impl` 产物）的 433,932 / 1,942,364 与 sha `7672a3f0…`/`64352aca…`，只在「P1/P2 修复后实测」语境下成立，不能记到任何磁盘产物名下；**第三代**＝本条 58 条映射重算的 363/15,798/44,947 与 430,708 / 1,949,908；**第四代**＝2026-11-21 三条映射语义复核后的重跑（映射仍 58 条，`SharedPreferences` 改指 `preferences.Preferences`，`java.io.File` 与 `ZipInputStream` 由 measured 降为 inferred，measured 16→14）：计数与第三代完全一致（363/15,798/44,947、365、284/79），体积 430,974 / 1,950,594，sha 见 §8 末条。阶段差值不变；第四代不再是当前口径（见下一条）。
11. **函数类型映射加固后的基线真值（第五代，2026-11-21）**：P3 D1–D3 加固后按同一 BookHelp 185 文件闭包重跑（映射仍 58 条，`--rules rules` 相对路径）：敏感计数与第四代完全一致（auto **108** / agentSlots **363** / agentLines **15,798** / manualPoints **365** / agentSlotTokens **44,947** / scaffold **284**，`scaffold=null` **79**）；体积 promptChars **432,019**（第四代 430,974，**+1,045**）、taskJsonBytes **1,952,763**（1,950,594，**+2,169**）、promptTokens **108,005** / taskJsonTokens **461,878** / totalTokens **152,952**。增量全部来自 **9 个含函数类型签名的 agentSlot** 在 context 末尾追加的 `fn-type:` 提示（lambda 显式标注、接收者改写、Unit 折叠、可空判空、嵌套高阶逐层标注），不动槽位/行数/token 估算，不构成回归；两次运行逐字节相同，sha256 JSON `cd9423e322234d29695bb318e1364c280bb2cd85298046ad46cd8e2b2f8e834a`、prompt `968f0d2f5845e99b96160a654895b47f468924addf7830a57508640c45826c98`（2026-11-21 按同一闭包与 `--rules rules` 重跑实测，`source.rulesDir` = `rules`）。**当前口径以本条与 §8「2026-11-21 函数类型映射加固后重跑」条为准**；前三代与第四代条目保留原样，只作历史。

## 1. 数据与口径

### 1.1 输入与范围

| 输入 | 范围 | 关键数字 | 用途 |
|---|---|---|---|
| out/review/b16b-a/transcription-task.json | BookHelp 闭包（185 文件，C1/C4 前） | files 185；symbols 403；risks 1,631；agentSlots 451；auto 24；agent symbols 379；manualPoints 453；agentLines 16,976；tokenEstimate 55,370 | 基线 slot/行/风险主数据 |
| out/review/b18-a/transcription-task.json | 同一闭包，C1/C4 后 | auto 48；agent 374；agentSlots 427；autoLines 206；agentLines 16,905；manualPoints 429；token 53,271 | C1/C4 结果；默认方法体回退 2 个旧 interface auto |
| out/review/b19-a/transcription-task.json | 同一闭包，C1/C4/C3 后 | auto 61；agent 361；agentSlots 414；autoLines 903；agentLines 16,208；manualPoints 416；token 51,905 | C3 落地结果；object-const 13/23 |
| out/review/b20-impl/transcription-task.json | 同一闭包，C1/C4/C3/C2 后 | auto 108；agent 314；agentSlots 367；autoLines 1,280；agentLines 15,831；manualPoints 369；token 45,500 | **C2 已落地结果**；data-class 47/133 |
| out/review/b21-impl/transcription-task.json | 同一闭包，C1/C4/C3/C2 + C5 后 | auto 108；agent 314；agentSlots 367；agentLines 15,831；manualPoints 369；token 45,500；scaffold 284/367；promptChars 433,547；taskJsonBytes 1,942,038 | **C5 已落地结果**；计数不变，只增 scaffold 文本（第一代实测值，属该产物自身的真实内容；映射扩表前生成，非当前基线，当前真值见 §0 第 11 条与 §8 第五代条 / B21.8） |
| out/review/b16-dep.json | 整个 legado（2,650 源文件） | 228 Gradle deps；status auto 3 / partial 5 / manual 207 / none 13；blocked 1 | 校准 import/JDK/Room 的不可模板化面 |
| out/review/b16-resource.json | 整个 legado 资源 | strings 14,657；colors 907；drawables 231；manual 422；agentActions 100；conflicts 1；missing 1 | 说明资源工作独立于符号槽；BookHelp 闭包仅 1 个资源文件 |
| out/review/b16-ui-skeleton.out | 3 个真实 UI 页面（About/List/Form） | 节点覆盖 47.8% / 66.7% / 68.8%；v0.5；19 tests | 校准 UI 层：机械骨架可模板化，绘制/复杂状态仍 agent |
| 源文件 | /mnt/d/Project/legado-with-MD3（task JSON 的 source.closureDir 指向外部 .refs/closure-bookhelp） | — | 按 symbol line/endLine 截取源片段做形态判断 |

**注意**：三份报告的分母与 BookHelp 闭包不同（dependency/resource 是全 legado，UI 是 3 页真实页面），不能把它们的数字加到 451/16,976 上；仅用于校准「哪些类别没有模板化路径」。BookHelp 闭包内 Compose/Canvas/WebView 文件为 0，资源文件 1，因此 UI/resource 不在本清单的 slot 统计内。当前实际口径是 2026-11-20 映射扩表后的 363/15,798/44,947（见 §0 第 10 条），b20 的 367/15,831/45,500 属旧映射（12 条）口径；§2 的主桶统计仍以 C1/C4/C3 前 451 为基线，用于说明剩余类别。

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
| data-simple | 75（实际 47） | 967（实际 377） | 11,213（实际 6,405） | 108 | **auto 47/133** | C2 只收顶层无类体/纯标量/字面量默认值；类体/继承 40、非标量 32、参数注解 7、非字面量默认值 7 留 agent |
| object-const | 23（实际 13） | 1,013（实际 697） | 2,420（实际 1,366） | 1 | **auto 13/23** | C3 只收纯常量；@IntDef/复杂初始化 10 槽不 auto |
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
| **合计** | **451** | **16,976** | **55,370** | **698** | — | 对账通过（C1/C4/C3 前基线） |

> 本表是 C1/C4/C3 前的基线分析；实际变化：enum-simple 4、const-simple 2、interface-skeleton **1**（不是 3，2 个旧 interface auto 因默认方法体回退）；object-const 原 23 槽只落 **13**（10 个因嵌套 annotation class/复杂初始化留 agent）；data-simple 原 75 槽只落 **47**（闭包内 133 个 data class 槽，86 个因类体/继承、非标量类型、参数注解、非字面量默认值留 agent）。所以 C1/C4 后 427、C3 后 **414**、C2 后 **367**，不是 404/339。

### 2.4 形态/风险覆盖表（可重叠，不能相加）

| 类别 | 槽数 | 覆盖行 | 相关原始风险点 | 模板判定 |
|---|---:|---:|---:|---|
| 枚举 enum | 11 | 270 | 14（complex 槽标记） | 4 auto，7 bounded |
| typealias | 0 | 0 | 0 | 有则 auto；本闭包无 |
| interface 骨架 | 9 | 451 | 24（interface 桶标记） | C1/C4 后 1 auto（ReaderTextShaper），其余 bounded/agent（默认方法体不 auto） |
| const/object 常量 | 15（C3 实际） | 701 | 1 | object 13 auto + const 2 auto；原 object 桶 23，10 个不 auto |
| 注解 annotation | 4（嵌套）+19 import | 130 + 20 | 30 + platform-api 19 | 注解 import auto；@IntDef/@SerialName 需 guard |
| 简单 data class | 75（实际 47） | 967（实际 377） | 108 | auto 47/133；C2 已落 |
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

| 模板 | 槽 | 行 | token | 槽风险标记 | 状态 |
|---|---:|---:|---:|---:|---|
| T1 import-annotation | 19 | 20 | 1,560 | 19 | **已落**（C1） |
| T2 data-simple | 47 | 377 | 6,405 | 108 | **已落**（C2；原 75，86 槽不 auto） |
| T3 enum-simple | 4 | 72 | 427 | 0 | **已落**（C4） |
| T4 interface-skeleton | 1 | 5 | 108 | 7 | **已落**（C4；仅纯签名） |
| T5 object-const | 13 | 697 | 1,366 | 1 | **已落**（C3；原 23，10 不 auto） |
| T6 const-simple | 2 | 4 | 224 | 0 | **已落**（C4） |
| **已落 C1+C4+C3** | **39** | **798** | **3,685** | **27** | 2 个旧 interface auto 回退（30 行/220 token） |
| **已落 +C2（gross）** | **86** | **1,175** | **10,090** | **135** | C2 47 槽/377 行/6,405 token |
| **已落净增** | **84** | **1,145** | **9,870** | — | auto 108 / agentSlots 367 |
| **全部落净增（含已落）** | **84** | **1,145** | **9,870** | — | auto 108 / agentSlots 367（原估 112/1,735/14,678 未达） |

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

**T5 object-const（13 槽 / 697 行 / 1,366 token；原桶 23，已落 C3）**

~~~text
guard：object 仅 const val/val 字面量或简单常量表达式；无 fun；不含 Regex( 初始化；
      **无嵌套 annotation class/@IntDef**；无复杂初始化/组合常量；
模板：
  export class <ObjectName> {
    static readonly <name>: <type> = <literal>;
  }
  或顶层 export const（若引用点只读）
不做：@IntDef 嵌套 annotation class（BookSourceType/BookType/PageAnim/SourceType 4 个）、
      复杂初始化/组合常量（RuleSubType/AiProtocol/AiPromptTemplate/AiProviderPresets/
      TranslationConstants/CastSyntaxHolder 6 个）；共 10 槽 316 行/1,054 token 留 agent。
~~~

**T3 enum-simple（4 槽 / 72 行 / 427 token）**

~~~text
guard：enum entries 只有标识符；无构造参数、无 fun、无 @SerialName；
模板：export enum <Name> { A, B, C }
不做：带构造/方法/注解的 enum（7 槽 -> bounded）
~~~

**T4 interface-skeleton（1 槽 / 5 行 / 108 token；已落）**

~~~text
guard：interface 只有属性/方法**签名**，无默认实现体，无复杂泛型约束；
      默认方法体（fun ... { ... }）、属性 getter/setter body、sealed interface 一律不 auto；
模板：export interface <Name> { name: string; f(x: T): R; }
不做：sealed interface（6 槽 -> bounded）；默认实现需手写；2 个旧 auto interface（BaseRssArticle/PrivateUnlockTarget）因此回退 agent。
~~~

**T6 const-simple（2 槽 / 4 行 / 224 token）**

~~~text
guard：顶层 const val，表达式为字面量/算术（含位运算/单位换算）；
模板：export const NAME: number = <folded literal>
不做：集合/entries/lazy/委托/getter（13 槽 -> bounded）
~~~

### 3.3 有界 scaffold（不算 auto；C5 已落）

C5 在任务包里为每个 agentSlot 增加 `scaffold` 字段（`null` 表示不生成壳），**不改变 auto/agentSlots 计数**（仍 108/363；映射扩表后重算，见 §0 第 10 条），也**不承诺语义等价**：壳里只有签名/类名 + `// TODO(C5)`；非 void 的壳另追加一行 `throw new Error('TODO(C5)')` 作为终止语句，void 壳不含。方法体、集合链、空值控制流、`copy`/`equals` 仍由 agent 填。prompt.md 对应槽下多出 `- scaffold（C5，只生成壳，不算 auto）` 段。

- T7 data-complex：**85 槽/2,109 行/14,349 token 全部生成 `export class <Name> { TODO(C5) }` 壳**，agent 填字段/构造器/copy/companion/默认调用/集合。
- T8 object-logic：**56 槽/5,753 行/5,961 token 全部生成类壳**；函数体、Regex、状态逻辑仍 agent。
- T8b class-bounded：**47 槽/5,795 行/5,524 token 全部生成类壳**；方法/companion/异常传播仍 agent。
- T9 function-logic：**96 槽/1,169 行/11,416 token 全部为 agent 槽，其中 85 个只出注释壳、11 个出可编译壳**。85 个注释壳按 `buildScaffold` 的分支归属拆分：50 个命中扩展分支；34 个因 `private`/`internal`/`inline` 等修饰符前缀整体回退（其中 20 个语义上仍是扩展函数）；1 个因泛型签名回退。语义视角另计：85 个注释壳中有接收者 70、无接收者 15。另 11 个输出可编译的 `export function <name>(...): T { ... }` 壳，非 void 壳追加一行 `throw new Error('TODO(C5)')` 作为终止语句，void 壳不含。评审曾给的「53 扩展 + 32 回退」按任何自然定义都无法复现，本文不采用该口径。
- **合计 284/363 槽生成壳**；剩余 **79 槽 scaffold=null**：imports 49（映射扩表后由 53 降为 49，4 个 imports 槽收敛成可映射调用；imports 槽本来就不是单个符号，生成壳无意义）、interface 10（既有 `interface-skeleton` auto 已覆盖纯签名，其余是 sealed/默认实现，壳会掩盖语义）、enum 7（复杂 enum 构造/方法链）、val 13（getter/委托求值时机）。
- T10 import-room / import-jdk：只生成待办清单，不生成 import；18+35 槽/212 行。
- T11 null/when/sealed/collections/coroutines/JDK interop：生成检查清单/类型提示，不自动改控制流。
- 计数影响：`editPlan.counts` 与 `summary` 不变（auto 108 / agentSlots 363 / agentLines 15,798 / token 44,947；映射扩表后重算）；`tokenBudget.promptChars` **432,019**、`taskJsonBytes` **1,952,763**（2026-11-21 第五代，函数类型映射加固后重跑；同 58 条映射、`--rules rules`；第四代 430,974 / 1,950,594，第三代 430,708 / 1,949,908）。C5 落地当时（2026-11-11，12 条映射，即 b21-impl 磁盘产物）实测 promptChars 390,944→**433,547**（+42,603）、taskJsonBytes 1,890,488→**1,942,038**（+51,550）；P1/P2 修复后另行重跑（未存为该产物）的 433,932 / 1,942,364（+42,988 / +51,876）属第二代口径，不与磁盘产物混用；映射扩表后绝对值已被本节新值取代，跨口径不再直接相减（同日代码在 12 条映射下为 433,939 / 1,955,609）。这是"省 agent 起手结构"换 prompt 长度的显式取舍，不再宣称省 token。注：评审最初给出的 promptChars 目标值是加入 `throw` 终止语句之前的中间值，不是基线，已作废；本文以 **432,019 / 1,952,763** 为准（2026-11-21 第五代重跑）。

## 4. 有界 agent / 不可下沉清单

| 类别 | 槽 | 行 | 为什么不能 auto |
|---|---:|---:|---|
| data-complex | 60 | 2,208 | companion/方法/集合/默认调用；copy/equals 语义要设计 |
| object-logic | 46 | 5,437 | Regex 构造、函数、状态；不是纯常量 |
| C3 排除的 object | 10 | 316 | 嵌套 annotation class/@IntDef（4）或复杂初始化/组合常量（6）；不 auto |
| C2 排除的 data class | 86 | 2,115 | 类体/继承 40、非标量类型 32、参数注解（Room/@ColumnInfo）7、非字面量默认值 7；copy/equals 语义要设计 |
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

**不可下沉的定义**：不存在「输入符号片段 → 输出 ArkTS 片段」的可信总函数，或必须知道调用点/运行时/数据库 schema 才能决定。C1/C4/C3/C2 后 agentSlots **363**（映射扩表后重算，旧映射口径 367）；其中 C2 已落 47 槽，剩 86 个 data class 槽仍要 agent。表中类别可与其他桶重叠，不能直接相加；其中 import-jdk 35、反射 15、Room 18 属 blocked，其余为 bounded agent。

## 5. 收益估算

### 5.1 保守 / 进取

| 指标 | 基线 | 已落 C1/C4/C3 | 已落 +C2（实际） |
|---|---:|---:|---:|
| 净增 auto slots | 0 | **37**（8.2%） | **84**（18.6%） |
| auto slots 总数 | 24 | **61** | **108** |
| 剩余 agentSlots | 451 | **414** | **367** |
| 剩余 agent symbols（379 起） | 379 | **361** | **314** |
| autoLines | 135 | **903** | **1,280** |
| 被移出 agent 的行 | 0 | **768**（4.5%） | **1,145**（6.7%） |
| 剩余 agentLines | 16,976 | **16,208** | **15,831** |
| 被移出 token | 0 | **3,465**（6.3%） | **9,870**（17.8%） |
| 剩余 tokenEstimate | 55,370 | **51,905** | **45,500** |
| manualPoints（453） | 453 | **416** | **369** |

> 本表是 2026-11-11 旧映射（12 条）口径的阶段实测；映射扩到 58 条后终点为 **363/15,798/44,947**（见 §0 第 10 条）。旧口径各阶段数字与当前口径终点不可跨口径相减；净增 auto 仍 84。

### 5.2 口径与敏感性

- **C1/C4/C3 的降幅仍小**：净 37 槽/768 行/3,465 token（行 4.5%、token 6.3%）。其中 C1 是 1 行 import 槽、C4 只有 7 槽、C3 只有 13/23 槽；主要价值是省调用上下文和证明 guard。
- **C3 保守口径**：object-const 原桶 23，实际 13；10 个不 auto（4 个 @IntDef 嵌套 annotation class + 6 个复杂初始化/组合常量），316 行/1,054 token 留 agent。所以 C3 不是 23/1,013/2,420，而是 **13/697/1,366**，427→414 而不是 404。
- **C2 保守口径**：data-simple 原桶估 75，实际闭包内 data class 槽 **133**，只落 **47**；86 个不 auto（类体/继承 40、非标量类型 32、参数注解 7、非字面量默认值 7）。所以 C2 不是 75/967/11,213，而是 **47/377/6,405**，414→367 而不是 339。与预估差 28 槽/590 行/4,808 token，原因是原桶「简单 data class」用了较松的启发式，实做 guard 多了「无继承/无类体/纯标量/字面量默认值」四条硬约束。
- **data-simple 的 token 效率仍最高**：47 槽/377 行/6,405 token，token/槽 = 136，高于 C3 的 105 和 C4 的 108；每个 data class 都有独立指令/签名上下文。
- data-simple 的 47 槽是「无 body/无复杂类型/无继承/字面量默认值」的强 guard 结果；闭包内 `.copy(`/`componentN` 调用点已作为 `data-class-residual:` warning 列出（20 处 + 1 条汇总），不假装语义等价，也不因此回退 auto。
- 不能把 84 当成「manual 率降低」：这些槽原本已在 agent 预算里，模板化减少的是 agent 工作量；是否降低最终 manual 率取决于这些槽的产出是否不再需要人工复核。

## 6. 风险与验证

### 6.1 主要风险

- **data class 语义**：ArkTS 无 data class；不生成 equals/hashCode/componentN/copy。若调用点用相等性/解构/JSON 序列化，模板产物会「编译过但行为不同」→ 必须 residual。C2 已实现该口径：`data-class-residual:` warning 列出闭包内 `.copy(`/`componentN` 调用点（本闭包 20 处 + 1 条汇总），不回退 auto、不假装语义等价。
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
| 计数 | 重新生成 transcription-task.json | C2 后 **363**（映射扩表后重算；表中 414 等中间阶段值是旧映射口径，不与 363 相减）；净增 auto 37→**84**；blocked 不增加；token 下降（旧口径 45,500 → 当前 44,947） |
| 回归 | 已有 24 auto + 3 份报告 | 旧 auto 不变；dependency/resource/UI 分类不恶化 |

## 7. 可转 codemod 任务拆分（建议）

1. **C1 import-annotation（已完成）**：19 槽/20 行/1,560 token；规则表 + 删除注解；已随 C4 落地，agentSlots 451→427 的一部分。
2. **C2 data-simple（已完成，task-122）**：原桶估 75，实际 **47 槽/377 行/6,405 token**；86 个 data class 槽不 auto（类体/继承 40、非标量类型 32、参数注解 7、非字面量默认值 7）；净增 47/377/6,405，agentSlots 414→**367**。模板只生成字段+构造器，不生成 copy/equals/componentN；闭包内 `.copy(`/`componentN` 调用点以 `data-class-residual:` warning 列出（20 处 + 1 条汇总），不假装 auto。
3. **C3 object-const（已完成）**：原桶 23，实际 **13 槽/697 行/1,366 token**；10 个 @IntDef/复杂初始化不 auto；净增 13/697/1,366，agentSlots 427→414。
4. **C4 enum/interface/const（已完成）**：**7 槽/81 行/759 token**（enum4/const2/interface1）；默认方法体不 auto；2 个旧 interface auto 回退，净增 24 槽/71 行/2,099 token。
5. **C5 bounded scaffold（已完成，不做 auto）**：284/363 槽生成 `scaffold` 壳（data-complex 85、object-logic 56、class-bounded 47、function-logic 96），79 槽为 `scaffold=null`（imports 49、interface 10、enum 7、val 13）；壳只含签名/类名 + `// TODO(C5)`（非 void 壳另追加一行 `throw new Error('TODO(C5)')` 作为终止语句，void 壳不含），不计入 C1/C4/C3/C2 的净 84 槽，auto 108 / agentSlots 363 不变（映射扩表后重算）。

## 8. 来源、计数与复跑

- 基线主数据：out/review/b16b-a/transcription-task.json；summary：files 185 / symbols 403 / risks 1631 / agentSlots 451 / auto 24 / agent 379 / blocked 0 / agentLines 16976；slot tokenEstimate 求和 55,370。
- C1/C4 中间结果：out/review/b18-a/transcription-task.json；summary：auto **48** / agent **374** / agentSlots **427** / autoLines **206** / agentLines **16,905** / manualPoints **429**；agent tokenEstimate 求和 **53,271**。C1/C4 26 个新 auto 条目（101 行/2,319 token），2 个旧 interface auto 回退（30 行/220 token），净 24/71/2,099。
- C3 已落结果：out/review/b19-a/transcription-task.json；summary：auto **61** / agent **361** / agentSlots **414** / autoLines **903** / agentLines **16,208** / manualPoints **416**；agent tokenEstimate 求和 **51,905**。C3 13 个新 auto 条目（697 行/1,366 token）；原 object 桶 23，10 个（316 行/1,054 token）留 agent。
- C2 已落结果：out/review/b20-impl/transcription-task.json；summary：auto **108** / agent **314** / agentSlots **367** / autoLines **1,280** / agentLines **15,831** / manualPoints **369**；agent tokenEstimate 求和 **45,500**。C2 47 个新 auto 条目（377 行/6,405 token）；闭包内 data class 槽 133，86 个（2,115 行/14,467 token）留 agent。
- C5 已落结果（**第一代**实测，就是该磁盘产物本身）：out/review/b21-impl/transcription-task.json；summary 与 b20 **完全一致**（auto **108** / agent **314** / agentSlots **367** / autoLines **1,280** / agentLines **15,831** / manualPoints **369** / agent tokenEstimate 求和 **45,500**）；新增 284 条 `agentSlot.scaffold`（data-complex 85 / object-logic 56 / class-bounded 47 / function-logic 96），83 条为 `null`（imports 53 / interface 10 / enum 7 / val 13）；promptChars 390,944→**433,547**（+42,603）、taskJsonBytes 1,890,488→**1,942,038**（+51,550）；该产物 sha256 JSON `de6adb2e2193ec1f5a0545a6be0b75c597e855b18eb69e1c912239b0bd295936`、prompt `772b3de9425301b8c40d8e64372bb07afd552e6deb72db849eaaa01193455700`（2026-11-20 按磁盘重算，取代此前版本）。P1/P2 修复后曾另跑一次（12 条映射，未存为该产物）得 promptChars **433,932** / taskJsonBytes **1,942,364**、sha256 JSON `7672a3f0…` / prompt `64352aca…`，那是**第二代**实测值，只在「P1/P2 修复后重跑」语境下成立，不得记到 b21-impl 产物名下；映射扩表后的**第三代**见下一条。
- 2026-11-20 映射扩表重算（apk2hap-cli/rules/api-mapping.md 12→58 条，`--rules rules`）：summary：files 185 / symbols 403 / risks 1631 / auto **108** / agent **314** / blocked 0 / agentSlots **363** / autoLines **1,280** / agentLines **15,798** / manualPoints **365**；agent tokenEstimate 求和 **44,947**；scaffold **284**（class 132 = data-complex 85 + class-bounded 47 / object 56 / fun 96），`scaffold=null` **79**（imports **49** / interface 10 / enum 7 / val 13）；promptChars **430,708**、taskJsonBytes **1,949,908**；两次运行 sha256 JSON `be6d420ae1a278d753b1cfd7f12cac30984d6cc27cb5be42c38c1cb6f065543e`、prompt `fcf0e921f6f8eaa6c5d767074d2f11195f87d7cc82cb12bb7ecc6db447f0362a` 逐字节相同。对照（同日代码、旧映射 12 条）：agentSlots 367→363、agentLines 15,831→15,798、manualPoints 369→365、agentSlotTokens 45,500→44,947、promptChars 433,939→430,708、taskJsonBytes 1,955,609→1,949,908；2026-11-21 **第四代**复核重跑见下一条。
- 2026-11-21 三条映射语义复核重跑（**第四代**；规则表仍 58 条，`SharedPreferences` target 改为 `preferences.Preferences`，`java.io.File` 与 `ZipInputStream` 由 measured 降为 inferred，故 measured 16→**14**；`--rules rules` 相对路径）：summary 与第三代完全一致（files 185 / symbols 403 / risks 1631 / auto **108** / agent **314** / blocked 0 / agentSlots **363** / autoLines **1,280** / agentLines **15,798** / manualPoints **365**；agent tokenEstimate 求和 **44,947**；androidApis **183**；scaffold **284**，`scaffold=null` **79**）；体积 promptChars **430,974**（第三代 430,708，+266）、taskJsonBytes **1,950,594**（第三代 1,949,908，+686），增量全部来自三条 note 文本与 automation 字段，计数不受影响；两次运行 sha256 JSON `bfa01132cb8fac916a43c76f61effe2d55f68b73ee511a7f54fe01934f416319`、prompt `6335489e6e26712b7e1e228c5c47641a780bc1c2aef7eb829538e9a57f2731b0` 逐字节相同。
- 2026-11-21 函数类型映射加固后重跑（**第五代**；P3 D1–D3：嵌套/成组括号函数类型与泛型实参解析、带接收者与 Unit 折叠、可空函数类型判定，规则表仍 58 条、`--rules rules` 相对路径）：summary 与第四代完全一致（files 185 / symbols 403 / risks 1631 / auto **108** / agent **314** / blocked 0 / agentSlots **363** / autoLines **1,280** / agentLines **15,798** / manualPoints **365**；agent tokenEstimate 求和 **44,947**；scaffold **284**，`scaffold=null` **79**）；体积 promptChars **432,019**（第四代 430,974，+1,045）、taskJsonBytes **1,952,763**（1,950,594，+2,169），promptTokens **108,005** / taskJsonTokens **461,878** / totalTokens **152,952**；增量全部来自 9 个 agentSlot 追加的 `fn-type:` 提示文本，计数不受影响。两次运行逐字节相同，sha256 JSON `cd9423e322234d29695bb318e1364c280bb2cd85298046ad46cd8e2b2f8e834a`、prompt `968f0d2f5845e99b96160a654895b47f468924addf7830a57508640c45826c98`（2026-11-21 按同命令、同一 185 文件闭包与 `--rules rules` 相对路径重跑实测；`source.rulesDir` = `rules`）。
- 三份报告：out/review/b16-dep.json（228 deps；auto 3/partial 5/manual 207/none 13/blocked 1）、out/review/b16-resource.json（strings 14657/colors 907/drawables 231/manual 422/agentActions 100/conflicts 1/missing 1）、out/review/b16-ui-skeleton.out（About 47.8%、List 66.7%、Form 68.8%；v0.5）。
- 源片段：/mnt/d/Project/legado-with-MD3/<task.file> line..endLine；closureDir 为外部 .refs/closure-bookhelp（当前仓库无 .refs，按 task JSON 为准）。
- 复跑核心：
  ~~~
  node -e "const j=require('./out/review/b16b-a/transcription-task.json');console.log(j.summary);const s=j.editPlan.files.flatMap(f=>f.agent);console.log(s.length,s.reduce((n,x)=>n+(x.lineCount||0),0),s.reduce((n,x)=>n+(x.tokenEstimate||0),0));"
  node -e "const j=require('./out/review/b18-a/transcription-task.json');console.log(j.summary)"
  node -e "const j=require('./out/review/b19-a/transcription-task.json');console.log(j.summary)"
  node -e "const j=require('./out/review/b20-impl/transcription-task.json');console.log(j.summary)"
  node -e "const j=require('./out/review/b16-dep.json');console.log(j.summary)"
  node -e "const j=require('./out/review/b16-resource.json');console.log(j.summary)"
  ~~~
- 复跑陷阱：重跑真实闭包时 `--rules` **必须写相对路径 `--rules rules`**；若写成绝对路径，该字符串会被原样写进转录任务 JSON 的 `source.rulesDir`，导致 `taskJsonBytes` 与 JSON sha 漂移（2026-11-21 第五代实测绝对路径 **1,952,789**、正确相对路径 **1,952,763**，仍差 26 字节；第四代 1,950,620 / 1,950,594；2026-11-20 第三代对应 1,949,934 / 1,949,908；旧映射口径为 1,942,390 / 1,942,364，后者即 P1/P2 修复后重跑值；b21-impl 磁盘产物本身为 1,942,038），极易被误判成代码回归。
- 口径限制：主桶是启发式分类（kind/源片段/risk IDs），边界槽可能有 ±几槽误差；关键数字已按 summary 对账（基线 451/16,976/55,370；C1/C4 后 427/16,905/53,271；C3 后 414/16,208/51,905；C2 后 367/15,831/45,500，以上均为旧映射口径；2026-11-20 映射扩表后重算为 363/15,798/44,947）。若要作为 codemod 输入，先用 C1/C3/C2 的 fixture 复核分类，再把 residual 回写 task JSON。
- 只分析：本文没有生成/修改任何代码；后续 codemod 需另立任务并遵守 fail-closed 门禁。
