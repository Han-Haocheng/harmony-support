# arkts-port

把 Android 源码迁移到 HarmonyOS 的可验证流水线。**核心纪律：没有 golden 对照的转换不予采信。**

## 什么时候用

- 要把一个 Android/Kotlin 工程的**纯逻辑部分**迁到鸿蒙
- 需要向别人证明"转对了"，而不是"看起来对"
- 上游还在演进，需要反复同步

## 什么时候不要用

- UI 层迁移（Compose → ArkUI）：本流水线不覆盖，必须人写
- 依赖反射/动态加载的模块（Rhino、插件化）：ArkTS 禁止，转不了
- 不能执行、没有确定输入输出的模块（渲染、手势、动画）

## 流程

### 第 0 步：分诊（必做，5 分钟）

```bash
node cli/analyze-coupling.ts --list-langs                    # 支持哪些语言
node cli/analyze-coupling.ts --root <project> --lang <id>    # 算覆盖率
```

输出"可自动覆盖率"。**低于 15% 就不要投入**——UI 才是大头，逻辑转完应用也跑不起来。

语言不在支持矩阵里？先写适配器：`adapters/languages.json` 加一节 + `templates/<lang>-harness/`，
再拿一个真实模块跑通全流程，结果写进 `cases/`。

### 第 1 步：抽闭包

选定一个模块，抽出它依赖的最小文件集。判据：**这些文件能独立编译、独立运行**。
参考 `templates/kotlin-harness/`：把闭包放进一个无 Android 依赖的目录，用 `kotlinc` 单独编译。

### 第 2 步：产 golden

写一个 harness（`main`）驱动目标逻辑，输入固定场景，输出 JSON。
**这一步是整个流水线的地基**：拿不到 golden 就没有验收标准，后面的工作全是盲转。

### 第 3 步：语义转写

把闭包 Kotlin → TypeScript。要求写进 prompt：

- 算法语义逐行等价，循环边界/早退条件/比较运算符都不许"优化"
- 禁止 `any`（ArkTS 也禁）
- 保留类名方法名，便于逐行对照
- 浮点累加点标 `// F32:`
- 用可擦除语法（便于 Node 直接跑）

### 第 4 步：保真度门禁

```bash
node cli/verify-fidelity.ts --golden golden.json --actual actual.json
```

**必须 100%**。不到 100% 就回到第 3 步修，不要进下一步。

### 第 5 步：ArkTS 适配

按 `rules/arkts-restrictions.md` 的 7 类规则修。修完**必须重跑第 4 步**，确认保真度没退化。

### 第 6 步：编译门禁（两步都要过）

```bash
node cli/lint-arkts.ts --project <harmony-project>          # 常规构建
node cli/reachability-probe.ts --project <harmony-project>   # 全量可达（临时副本，不污染工程）
```

**必须 0 错误**。第二步不能省：ArkTS 只检查从 entry 可达的模块，
实测 22 个模块里入口只引到 7 个，漏检了 42 个错误。

### 第 7 步：构建

```bash
node cli/build-hap.ts --project <harmony-project>
```

## 门禁速查

| 阶段 | 通过条件 | 不通过怎么办 |
|---|---|---|
| 分诊 | 可自动覆盖率 ≥ 15% | 放弃自动转换，只做人写移植 |
| golden | 能跑出稳定 JSON | 换模块，或先补可执行测试 |
| 保真度 | **100%** | 回第 3 步，按 diff 逐页定位 |
| ArkTS | **0 错误** | 按规则清单修，禁止改语义 |
| 构建 | BUILD SUCCESSFUL | 查 pitfalls.md |

## 语言适配器

| 语言 | 状态 | 备注 |
|---|---|---|
| jvm（Kotlin/Java） | ✅ 已验证 | 2,900 行 → 100% 保真 |
| js-ts（RN/小程序/Hybrid） | ⬜ 待接入 | ArkTS 是 TS 超集，可跳过语义转写 |
| dart（Flutter） | ⬜ 待接入 | 整包迁移优先用 flutter_flutter 重编 |
| c-cpp（NDK） | ⚠️ 受限 | 只建议纯算法库 |
| swift（iOS） | ⬜ 待接入 | |

详见 `adapters/README.md`。

## 已验证案例

`cases/legado/`：Kotlin 分页算法 2,900 行 → TS 4,925 行 → ArkTS，62/62 页逐字全等，编译 0 错误。
