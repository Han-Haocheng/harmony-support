# ArkTS 严格模式限制清单

实测来源：把 4,925 行 TypeScript（Kotlin 分页算法转写产物）丢进 ArkTS 编译器，得到 **135 个错误**。
全部是**语法规则**，没有一条是逻辑错误。

| 规则 | 实测数量 | 含义 | 修法 |
|---|---|---|---|
| `arkts-no-untyped-obj-literals` | 67 | 对象字面量必须对应显式声明的 class/interface | 把内联对象类型抽成 `interface` |
| `arkts-no-obj-literals-as-types` | 42 | 不能用内联对象类型做参数类型 | 同上，构造器参数改为具名 interface |
| `arkts-unique-names` | 16 | 类型名与值名不能同名 | `type X` + `const X` → 类型改名 `XValue` |
| `arkts-no-as-const` | 8 | 禁止 `as const` | 删掉，需要字面量类型处显式标注 |
| `arkts-no-globalthis` | 1 | 禁止 `globalThis` | 改模块级变量 |
| `arkts-no-any-unknown` | 1 | 禁止 `unknown` | 换具体类型 |
| `arkts-no-aliases-by-index` | 1 | 禁止按索引取类型别名 | 显式声明 |

## 转写时就应该避开的 Kotlin 惯用法

| Kotlin | ArkTS 写法 | 说明 |
|---|---|---|
| `data class` | `class` + readonly 字段 + 手写 `copy(patch)` | ArkTS 无 data class |
| `sealed interface` | 判别联合 + `readonly kind` | 不要用 `instanceof` |
| `enum class` | 真 `enum`（ArkTS 支持）或 const 对象 + 类型别名（改名） | 注意 unique-names |
| 扩展函数 | 普通函数或类方法 | ArkTS 无扩展函数 |
| `List<T>` / `Sequence` | 数组 / 显式循环 | 标准库差异 |
| 协程 / Flow | async/await + 回调 | 并发模型不同 |
| `Float`（32 位） | number（64 位） | **精度差异会改变数值结果**，见 pitfalls |
