# 定位 / Positioning

[文档索引](README.md) · 项目：`apk2hap`（原名 `arkts-port`，GitHub 仓库已重命名）

## 定位

`apk2hap` 是**APK→HAP 的源码级流程化迁移工具**：把 Android 源码模块迁移到 HarmonyOS 源码/工程，用可执行的证据链与 fail-closed 门禁取代「凭感觉重写」。它面向多语言（Kotlin/Java、JS/TS 起步，后续按语言适配器扩展），ArkTS 适配只是其中一个语言适配器。

一句话：**输入源码，输出源码 + 证据；APK/HAP 是两端构建产物，不是输入包。**

## 输入输出

| | 内容 |
|---|---|
| 输入 | Android 源码（Kotlin/Java、JS/TS；可编译、无 Play Services 等不可替代依赖的模块）；上游工程与 SDK/工具链 |
| 中间产物 | TypeScript 语义转写（可运行、可重放）+ golden/actual 基准数据 |
| 输出 | HarmonyOS 源码/工程、ArkTS 适配产物、构建出的 HAP；以及可审计报告（coupling/closure/context/golden/fidelity/adapt/diff/lint/reach/build） |
| 不是输入 | APK 包、DEX、反编译产物；`apk2hap` 不做解包/反编译/二进制翻译 |

> APK 是 Android 源工程侧的构建产物；HAP 是 HarmonyOS 目标侧的构建产物。迁移对象是**源码**，构建产物由两端各自的工具链生成。

## 语言适配器

每个语言适配器负责「源码 → TypeScript 语义转写 → ArkTS 适配」中的语言相关部分，共享同一套编排与门禁：

- `jvm`：Kotlin/Java（`apk2hap-cli/adapters/jvm.md`，`apk2hap-cli/adapters/languages.json`）
- `js-ts`：JavaScript/TypeScript（`apk2hap-cli/adapters/languages.json`）
- 新增语言：在 `apk2hap-cli/adapters/languages.json` 注册扩展名/平台模式/harness 模板，补 harness 与规则；工具名保持 `arkts-*`（语言层），项目名是 `apk2hap`（流程层）。

## 流水线

```text
上游源码
  准备（每模块一次）：analyze-coupling → triage-boundary → extract-closure → pack-context → gen-golden
  语义转写：TypeScript 实现 → verify-fidelity（100% 项/场景一致）
  迁移：port [analyze → adapt → autofix* → diff → fidelity → lint → reach → build → device*]
  门禁：probe/lint/fidelity/diff 全绿，残留显式 waiver；device 显式启用
```

工具入口：`apk2hap-cli/cli/*.ts` 直接跑（Node >= 22，零运行时依赖）；`apk2hap-cli/cli/port.ts` 是固定顺序的编排器；MCP 暴露同一批 CLI。

## 门禁

- **没有 golden 就没有结论**：`gen-golden` 跑原实现两次逐字节一致才写基准；`verify-fidelity` 要求 100% 项与场景一致。
- **fail-closed**：WARN 级 `arkts-*` 计入错误；缺失场景 FAIL；adapt residual 默认 FAIL（显式 waiver 除外）；probe 全量可达。
- **diff-gate 是警告不是证明**：needs-review 需要人工确认，不静默通过。
- **构建门禁**：`build-hap` 产出 HAP；真机阶段必须显式 `--device`/`--signed-hap`。

## 不做清单

- 不做 APK 反编译、DEX→ArkTS 二进制翻译、资源包还原；不把 APK 当输入。
- 不承诺「一键迁移」或像素/行为完全等价；语义改写仍由人或 agent 完成。
- 不自动做 UI（Compose→ArkUI 重写）、反射/插件化、渲染/手势/动画等跑不出 golden 的模块。
- 不处理签名/上架/商店发布；不内置第三方源码（vendored 库走许可证与替换决策）。
- 不复制门禁逻辑到 MCP；不在工具里偷偷跳过失败检查。

## 边界

- **输入边界**：源码需可编译、依赖可替换（Android SDK/Room/OkHttp 等经 adapter 收窄）；不可编译的模块先人工降依赖。
- **证据边界**：golden 只覆盖 fixture 场景（输入/输出逐项），不证明真实并发/字体度量/设备行为。
- **语言边界**：ArkTS 严格模式限制（`apk2hap-cli/rules/arkts-restrictions.md`）由 codemod + 人工 residual 处理；不保证跨文件类型语义自动闭合。
- **性能边界**：适配器/模板降低边界成本，不解决业务逻辑改写与 UI 语义差异。
- **许可边界**：上游源码不入库；外部证据经 stage + sha256 校验；使用前逐个确认 vendored 库许可证。