# case: legado 分页算法

## 结论

| 指标 | 数值 |
|---|---|
| Kotlin 源（依赖闭包） | 21 文件 / 约 2,900 行 |
| TypeScript 转写产物 | 22 文件 / 4,925 行 |
| 场景 | 16 个（中文/英文/标点/双栏/缩进/居中/字间距/空行/长正文压力） |
| 基准页数 | 62 页 |
| **语义保真度** | **100%（62/62 页逐字全等）** |
| ArkTS 编译错误（初版，7 个可达模块） | 135 处，7 类规则 |
| ArkTS 编译错误（全量 22 模块可达） | **177 处**（多出 42 处分布在 8 个未检查文件） |
| ArkTS 编译错误（适配后，全量可达） | **0**，且保真度仍 100% |

## 复现步骤

1. 在 legado 仓库抽闭包：
   `app/src/main/java/io/legado/app/feature/reader/core/{layout,model,style}`
   删掉 `ReaderChapterBlockMeasurer.kt`（依赖协程 + source/cast 包），把 `ReaderParagraphDecoration` 等类型抽成独立小文件。
2. 编译并产基准：
   ```bash
   kotlinc src -d out
   kotlin -cp out io.legado.app.feature.reader.core.layout.Main > golden.json
   ```
   见 `templates/kotlin-harness/Main.example.kt`。
3. 语义转写 → `replay.ts` 用同一批场景重放，输出 `actual.json`。
4. 门禁：
   ```bash
   node cli/verify-fidelity.ts --golden cases/legado/golden.json --actual cases/legado/actual.json
   ```

## 关键发现

- 语义转写**一次到位**，没有靠多轮修；说明纯算法类 Kotlin 的转写质量很高
- 卡点全在 **ArkTS 语法规则**（7 类、全量 177 处），与逻辑无关
- **可达性陷阱**：按 135 的清单只修可达模块，会漏掉 8 个文件、42 个错误；门禁必须用 `reachability-probe`
- 52 处 `// F32:` 浮点风险点在本批场景中**一个都没触发**，但真实字体度量下仍可能触发

## 上游信息

- 仓库：HapeLee/legado-with-MD3（Android，GPL-3.0）
- 目标：HarmonyOS 7 / API 26 / OpenHarmony SDK
