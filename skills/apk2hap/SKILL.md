# apk2hap

[文档索引](../../docs/README.md) · [English](SKILL.en.md)

**apk2hap 的编排手册**：APK→HAP 源码级迁移按**六层（L1–L6）+ 横切编排面（X）**推进，不是顺序 runbook。每层给出准入、执行、准出、失败回退；子模块契约（输入/输出/退出码）见 [docs/modules.md](../../docs/modules.md) §1–§4，命令真源与参数全集见 [docs/workflow.md](../../docs/workflow.md) 与各 CLI `--help`。没有 golden 对照的转换不予采信；**agent 只做判断，机械动作交给 CLI**。

## 何时用 / 不用
- 用：纯逻辑模块；需要证明「转对了」；上游会反复同步；要把迁移拆成可验收的层。
- 不用：反射/插件化、渲染/手势/动画等跑不出 golden 的模块；UI 只走 L4 骨架 + 人工，不承诺等价。
- 代码行覆盖率 <15% 不做自动转换（只做人写移植），单位与输入范围见下节；`verdict=low` 直接停。

## 15% 门线的口径（写死单位与输入范围）
- **单位是代码行**：门线比 `autoConvertiblePct`，分母是 `totalLoc`（参与统计的总行数），不是文件数；文件级与行级会得出相反结论，禁止用文件比例替代。
- **输入必须收敛**：分母必须是 detect-stack scope 收敛后的结果，即 `port --stages analyze` 或 `analyze-coupling --scoped`（同源，内部把 `scope.modules` / `scope.excluded` 落到 `--include` / `--exclude`）；未带 scope 的独立 `analyze-coupling` 不作为门线依据。
- **冲突以 port 为准**：两个命令跨门线给出相反结论时，以 `port` 的闸门口径为准（已内置 scope 与 fail-closed），并把差异记进报告，不自行挑更好看的数字。

## Token 纪律
1. 先 doctor + 分诊，再 extract-closure；只读闭包内文件，不读整棵源码树。
2. 转写前先 `transcribe-pack` 出任务包，只读 `prompt.md` + 本 skill；不重读源码。
3. 只读任务包 / 报告 / DIFF / `out/port-report.json`；完整日志落 `out/logs/`，按需 grep。
4. 错误定位用 `explain-errors`；只看 `residuals` / `needs-review` / `manual`。
5. L1a analyze 与 L2–L6 的机械段用 `port`，不手工串命令；语义转写一次一个模块。

## 编排原则
- 层间只通过磁盘产物交接（闭包、任务包、golden、报告、HAP），不靠对话记忆；缺产物就是没完成。
- 门禁 fail-closed：能跑没跑（SKIP）与跑失败同罪；不写「已知失败」，不手改日志。
- 一个模块、一个层次、一个写域；跨层不并行改同一棵树。
- 回退必须带产物路径 + 门禁原始输出，让人或下一层能直接复现。

## 第 0 步：先判栈（任何转写之前）
`port` 已内置 fail-closed 栈判定闸门：默认以 `--src` 为判定输入（忘传不能变成静默绕过），`--stack-input <dir|apk>` 可覆盖（判 APK 或另一棵树）。判定 0 才进入九阶段；1 / 2 / 5 / 6 原样透出退出码，后续阶段一律不跑。
- 判定 **5**（存在 external 路线，如 flutter / rn / electron / web）：不要在 `port` 里硬转，按打印的 route 与 handoff 包路径去用对应工具链；执行前必须读完 `handoff.json` 的**全部** limits（port 摘要只打印前 3 条，不是全部证据，见 `docs/contracts/handoff-pack.md` §2.4）。
- 判定 **6**（全部模块不可迁移）：明确终止，不写代码、不试图绕过。
- 判定 **2**（无法判定输入）：补输入（`--src` / `--stack-input`）或人工确认候选路线；打印里有 requiresHuman 与 candidates，不要绕过。
- 放行时 stdout 摘要（头行之后）打印 `栈判定通过：route=…（kind=…，confidence=…）`；报告 JSON 的 `stackGate` 字段与 `out/logs/stack-gate.{log,json}` 是判定证据。
- **exit 0 不等于无阻塞**：部分模块 blocked 仍取 0；0 时也必须读 `out/logs/stack-gate.json` 的 `blockers` 与 `out/logs/stack/verdict.json`，逐条登记并交代后续处置；5 / 6 同理，blockers 必须人工可见（`docs/contracts/gate-exit-codes.md` §2.3）。
- 判定必须经 `port` 并落 `out/logs/stack-gate.json`；不要单跑 `detect-stack` 当层位证据。
- `--skip-stack-gate` 仅用于调试（stderr 与摘要都会提示已跳过）；常规流程不得使用。退出码为 0 / 1 / 2 / 5 / 6，优先级 2 > 1 > 5 > 0 > 6：5 先于 6，6 的前提是无 external；契约见 `docs/contracts/gate-exit-codes.md`。

## 当前在哪一层（先判层位）
先看产物在不在，再看门禁过没过；产物缺失就是没进层，不按时间顺序猜。

| 手上的状态 | 层 / 子模块 | 判定依据 |
|---|---|---|
| 栈判定未做 | 第 0 步 | 摘要无「栈判定通过」，或无 `out/logs/stack-gate.json` |
| 环境就绪未知 | 任意层之前（doctor 物理属 L5c，仅作环境预检） | `doctor --json` 有 FAIL 就先修 |
| 只有 Android 源码，无闭包 | L1a | 无分诊报告、无 `closure` |
| 有闭包，无上下文包 | L1b | `context.md` 缺失 |
| 有上下文包，无 golden | L2a | `golden.json` 缺失，或 `gen-golden` 非 0 |
| 有 golden，无任务包 | L2b | `transcription-task.json` 缺失 |
| 任务包已出，`agentSlots` 未写 | L2c | TS 未落盘、`actual.json` 缺失 |
| TS 已齐，`.ets` 未产或残余 >0 | L2d | adapt 报告的 `residuals` 非空 |
| 编译报 Android API 未替换 | L3 | mapping 未命中，或 `blocked` 槽位在列 |
| 编译过但界面是空壳 | L4 | `mapping.md` 里 `manualPoints` 非空 |
| 构建 / 签名 / 装机未过 | L5 | 无 `BUILD SUCCESSFUL`、无签名 HAP、无 device 报告 |
| 门禁全绿但没有等价证据 | L6a | `verify-fidelity` 未跑或非 100% |

## L1 分诊与范围
- **L1a 可行性**（只产报告，不产代码树）：`node cli/analyze-coupling.ts --root <project> --lang <jvm|js-ts|dart|c-cpp|swift> --json`；低 API 文件用 `node cli/triage-boundary.ts --root <dir> --json`；占比用 `node cli/assess-conversion.ts --root <repo> --lang <jvm> --json`；门线数值以 `port --stages analyze`（或同源的 `analyze-coupling --scoped`）为准，未带 scope 的独立 `analyze-coupling` 不得用于门线判断。
- **L1b 闭包与环境**：`node cli/extract-closure.ts --root <project> --entry <file> --out ../out/closure --report ../out/closure.json --json`（`--out` 可落在 `--root` 外，或 `--root` 内的安全子目录 `.refs/`、`out/`、`dist/`、`build/`；其它子目录需 `--allow-out-in-root`，`--force` 等价但会告警），再 `node cli/pack-context.ts --closure ../out/closure --out out/context.md --json`。
- **语言适配器**：`analyze-coupling --list-langs` 先看当前支持的 lang；新增语言按 `adapters/README.md` 的契约接入。
- **准入**：拿到源码根与候选入口；`node cli/doctor.ts --project <harmony> --json` exit 0（WARN 可放行），环境不通不往下走（doctor 物理属 L5c，此处仅作跨层环境预检）。
- **执行**：先分诊判 `verdict`，再抽闭包；只读报告里的 `files/role/boundaries`，不逐个读 `coupled` 文件；上下文包只读 Markdown。
- **准出**：三份分诊报告 + 闭包目录 + `context.md`；`verdict != low`；`coupled` 边界已登记（L2 按边界 stub 处理）。数字以实测为准。
- **失败回退**：`verdict=low` → 停自动转写，改人写移植；闭包越界/断链 → 回 L1b 修正入口或 `--lang`；doctor FAIL → 修环境，不带病进 L2。

## L2 语义转写
- **L2a 准入门槛**：`node cli/gen-golden.ts --lang <jvm|js-ts> --src <closure> --main <Main.kt> --out <dir> --json`（js-ts 用 `--main <harness.mjs>`）。这是 L2 开工的硬前置，工具归属 L6a。
- **已有 golden 的复验**：把 `gen-golden` 重跑到临时 `--out`（如 `out/<case>/golden-recheck`，不覆盖现有 golden），与现有 `golden.json` 比 sha256：一致则放行，不一致说明现有 golden 已失效、须重产并重跑 L2a。
- **L2b 任务包**：`node cli/transcribe-pack.ts --closure <dir> --out out/transcription --golden <golden.json> --json` → `transcription-task.json` + `prompt.md`，含 `editPlan` 的 `auto` / `agent` / `blocked` 分类、`agentSlots`、批次与验收命令。
- **L2c 语义编写**：agent 或人按 `agentSlots` 逐槽写可运行 TS（禁 any/unknown/as const/globalThis，浮点累加点标 `// F32:`），配 `cases/<case>/replay.ts` 产出 `actual.json`；`blocked` 槽位不写。
- **L2d 结构适配**：`node cli/adapt-arkts.ts --src <ts-dir> --out <ets-dir> --ets --report out/logs/adapt-report.json --fail-on-residual`（与 port 同路径）；exit 3 = 有残留，需人工。
- **js-ts 分支**：`--lang js-ts` 时 golden 直接跑 harness，语义转写可跳过，从 adapt → diff → lint/reach/build 直走。
- **术语区分**：`residual`（栈判定白名单：本次会转写的模块）与 `residuals`（adapt 残留文件）同名不同义，按各自报告上下文读。
- **准入**：L1 准出齐；`gen-golden` exit 0 且两次输出一致；exit 4 表示缺 harness，先补 `Main.kt` 或 `harness.mjs` 再回到 L2a。
- **执行**：`transcribe-pack` 出包 → 按 `agentSlots` 写 TS → replay → adapt；`auto` 槽位不改，`blocked` 槽位留给人工并登记。
- **准出**：可运行 TS + `actual.json`；adapt-arkts 无残留（`--fail-on-residual` exit 0，同 modules §4）。`verify-fidelity` 与 `diff-gate` 属 L6a / L6b，不作为 L2 收口；L6 反馈保真差异时按回退处理。
- **失败回退**：L6a 反馈保真差异 → 回 L2c（带 `scenario` key 与 DIFF 项，禁止改 golden 迁就）；adapt exit 3 → 回 L2d 按 `residuals` 手修（`crossfile-type-ref` / `rename-uncertain` 必看）；golden 不稳定 → 回 L6a 修 harness。

## L3 平台 API 适配
- **L3a 映射数据**：`rules/api-mapping.md` 是唯一真源；改完用 `node cli/arkts-query.ts --build`（或 `--refresh`）生成 `rules/android-equivalence.json`，生成物带 `sourceSha256` 守卫，手改 JSON 会被覆盖。
- **L3b 映射消费**：`transcribe-pack` 内的 `loadMappings` / `matchMapping` / `detectApis` 把命中写进任务包；`kind` / `automation` 只决定映射状态（`mapped` / `manual`）；`kind=none` 与 `manual-only` 都属人工迁移（`manual`），不是 `blocked`；`blocked` 只来自闭包里的 blocked 文件/槽（如 JNI、动态反射、平台耦合文件、测试源集）。
- **L3c 查询面**：`node cli/arkts-query.ts --android <api>` 查等价符号，`--query <text>` 查 SDK API，`--rule <id>` 查 ArkTS 规则；不联网、不拷 SDK 进仓库。
- **SDK 索引**：`arkts-query --index <dir>` 复用本地索引，`--sdk` 缺省取 `$OHOS_BASE_SDK_HOME`；查不到时先确认索引覆盖版本。
- **准入**：闭包已抽；若要扩映射，先改 md 再重生成 JSON（L3a），确认 `sourceSha256` 与 md 一致后再跑 L2b。
- **执行**：先查再改；`agent` 命中写进 TS，`manual` 命中写进人工清单；同一 API 多处使用按任务包批次处理。
- **准出**：每条命中可追到 `api` + `kind` + `automation` + `note`（规则 id 只存在于任务包的 ArkTS 规则清单，不逐条映射）；`blocked` 槽位全部有人工处置记录；`.ets` 里无遗留 Android 符号。
- **失败回退**：符号不存在或语义存疑 → 回 L3c 查证，仍无则降级为 `manual` 并在 L3a 补映射；`kind` / `automation` 标错 → 回 L3a 修正后重生成、重跑 `transcribe-pack`。

## L4 UI 适配
- **L4a 骨架生成**：`node cli/ui-skeleton.ts --src <one .kt> --out <dir> --json`，单文件 Compose → `<Name>.ets` + `mapping.md`；只接受单文件、白名单组件，产物带 `manualPoints`。
- **L4b 资源与主题（当前零实现）**：主题 / 资源 / 图标 / Sheet / Dialog / 动画 / 手势 / 平台 API 都不在实现范围；只有 `rules/ui-mapping.json` 的 `excludedRules` 与 `manualRules` 记录口径，必须人工补，禁止当作已覆盖。
- **接入工程**：`ui-skeleton --integrate <copy>`（等价 `--out-project`）只写工程副本并加路由，不改上游工程。
- **实测规模**：231 个页面聚成 9 个模式（7 个机械可套、2 个专用不可生成），覆盖 96.1%；未覆盖 9 页属逐页定制，不套模板。
- **先组件、后模板**：页面代码行 56.9% 是调用本项目自定义组件；模板最多覆盖页面行 43.1%，真正由模板生成约 25.6%，其余 17.2% 是逻辑行仍需人写。先套模板会把组件调用内联进骨架，返工放大。
- **实操顺序**：① 按 `rules/ui-component-contracts.md` 重写 Top50 组件（契约 → ArkUI 实现）→ ② 按 `rules/ui-arkui-patterns.md` 的 9 个模式套页面模板（含 slot 与前置依赖字段）→ ③ 补齐 17.2% 逻辑行。模板只生成页面骨架与组件调用点，**不生成组件内部实现**。
- **准入**：模块含 Compose UI；对应逻辑已过 L2（或 UI 不承载语义）；单文件可定位。
- **执行**：先按组件契约重写组件，再套页面模板，最后补齐逻辑行；`mapping.md` 的 `unmapped` / `manualPoints` 逐条处置；生成物未编译，必须过 L5c 门禁。
- **准出**：生成 `<Name>.ets` + `mapping.md` 且 `manualPoints` 列全（同 modules §4）；以下为人工义务，不属于 L4 准出条件：为每条 `manualPoint` 在 `mapping.md` 追加 `### 处置：<组件名>` 小节，写清 采用/替代/放弃 + 理由 + 落地文件:行（mapping.md 重跑会覆盖，故在最后一次生成后回填）；build / lint / reach 移交 L5c / L6b 判定（同 modules §4）。
- **失败回退**：组件不在白名单 → 人工重写并回填规则；需要主题/资源 → 明确标未实现、转人工；骨架编不过 → 先修结构，不扩白名单掩盖。

## L5 工程与构建
- **L5a 依赖与资源**：`node cli/dependency-advisor.ts --root <android> --out out/dependency-advisor --json` 出四档工作单（`auto` / `partial` / `manual` / `none`）；`node cli/resource-map.ts --project <android> --out out/resource-map --json` 出 manifest 片段与 string/color 等元素 JSON，`manual[]` 需人工。
- **L5b 工程装配**：`module.json5` 目前只有 `resource-map` 产出的片段；`app.json5` 与 `oh-package.json5` 在 `src/` 下没有任何生成代码（`app.json5` 只被 doctor 校验存在性）；装配是人工步骤，产物必须可解析。
- **L5c 构建签名装机**：`doctor` → `build-hap` → `sign-hap` → `device-test`；签名参数见 `node cli/sign-hap.ts --help`，`--install` / `--launch` 可直连设备。
- **release 口径**：`build-hap --mode release` 与 debug 走同一套门禁，但签名材料与 profile 不同，不共用一个 HAP。
- **准入**：`.ets` 已过 L2/L4；SDK 与 hvigor 就绪（`doctor` 无 FAIL）；签名材料（p7b / p12 / cer / alias / 密码环境变量）齐。
- **执行**：先跑 advisor 与 resource-map 清工作单，再装配工程，最后构建；构建日志落盘，只看尾部与错误行。`entry/oh_modules` 与 `harmony/cmp` 的 ohpm 依赖不补，L6b 的 lint/reach/build 会红在 CMake `find_package(compose)`——那是依赖缺失，不是构建配置问题。
- **准出**：`BUILD SUCCESSFUL`；签名 HAP 可安装；`device-test` 的 check / install / launch / screenshot 有 JSON 证据；`manual` / `none` 全部处置。
- **失败回退**：依赖 `none` → 手写适配器并回填工作单；构建失败 → `explain-errors` 定位后回 L2d/L3；签名失败 → 补材料，不绕过签名；装机错误码按 workflow §7 处置。

## L6 行为验证
- **L6a 行为等价**：`gen-golden` 产 golden，`node cli/verify-fidelity.ts --golden <g.json> --actual <a.json> --json` 比对，`corpus` 做采样/过滤/差异（`node cli/corpus.ts sample|filter|diff`）。这是「转对了」的唯一证据。
- **L6b 编译可接受性**：`diff-gate`（只告警类型层漂移）、`lint-arkts`、`reachability-probe`、`check`（build + 全图可达一条命令）；只证「能编译、能装」，不等于等价。
- **L6c 证据与审计**：`explain-errors`（错误→规则/位置/修法）、`docs-metrics`（从真值重算 canonical 数字）、`ai-touch`（统计 auto/agent/blocked 行数）、`case`（按 stage 复跑案例）。
- **证伪边界**：L6b 全绿只说明能编译能装；行为等价必须由 L6a 的 fidelity 单独证明，两者不可互替。
- **准入**：L2–L5 产物齐（TS / ETS / golden / actual / 工程）；`golden.json` 与 `replay.ts` 在 `cases/<case>/`。
- **执行**：先 L6a 再 L6b；先把等价证明跑绿，再谈编译；`lint` 默认每次干净构建（门禁禁用 `--no-clean`），`reachability-probe` 没有该开关、每次在工程副本里全量探针。
- **准出**：fidelity 100% 且无 MISSING；lint 0 ERROR + 0 WARN 级 `arkts-*`；全量可达 0；build 成功；证据可复算（sha256 / 条数 / 错误数）。
- **失败回退**：fidelity → 回 L2c（带 scenario 与 DIFF）；lint/reach → `explain-errors` 后回 L2d 或 L3；构建 → 回 L5c；L6b 绿不得反推 L6a 通过。

## X 横切：编排与接口
`port` 是 L1a analyze 与 L2–L6 的唯一集成器，只跑九阶段（`STAGE_ORDER` 在 `src/orchestration/port.ts:23`）：analyze → adapt → autofix → diff → fidelity → lint → reach → build → device。prepare 链（triage / boundary / assess / closure / context / golden 六步）在它外面（同 modules §5），`port` 不产闭包、不产 golden。
`SKIP` 不算过：`report.pass` 要求无 FAIL、无 SKIP、至少一个 PASS/WARN；只有 diff 的 exit 3 算 WARN。默认 strict：adapt 残留即 FAIL，`--allow-residuals` 是唯一放行开关（只收布尔、无理由入参）：放行理由写进任务/报告，属人工义务，工具不校验。
入口 fail-closed：`port` 先做栈判定（默认判 `--src`，`--stack-input` 覆盖）；非 0 时先写报告再按原退出码结束，没有任何阶段执行，阶段级 SKIP 讨论不适用。
归属补充：`--transcribe-pack` 是唯一 opt-in 的 prepare 例外（analyze 后、adapt 前，复用 `--src` / `--adapt-src` 当闭包目录）；`big-const` 属 X（只报不改），`arkts-fix` 是 L2d 配套修复器、由 `port` 的 autofix 阶段调用。
其余接口：`case.ts` 按 stage 复跑案例（`--list` 先看清单）；`mcp-server.ts` 暴露工具面；`scripts/acceptance.mjs` 发布回归，`scripts/stage-case.mjs` 落地外部证据（`--check` 校验 sha256）。
发布回归跑 `node scripts/acceptance.mjs --refs <refs> [--sdk <p> --hvigor <p>]`：对阶段产物与 sha256 做硬断言，无 SDK 自动 SKIP arkts-gate；证据变了就 FAIL。

## 必须人介入的点（给产物名与位置）
| 介入点 | 产物名与位置 | 判定 |
|---|---|---|
| 模块做不做 | 分诊报告的 `verdict` | <15% 停 |
| 场景设计 / harness | `cases/<case>/harness/`、`<out>/Main.kt` | `gen-golden` exit 0 两次一致 |
| 语义转写 | `out/transcription/transcription-task.json` 的 `agentSlots` | fidelity 100%，`blocked` 未动 |
| 边界 stub | `--manual-extractions` JSON | golden 可编译 |
| 残留与 needs-review | `out/logs/adapt-report.json`、diff 报告 | `residuals=0` 或已记录例外 |
| UI 骨架之后 | `<Name>.ets` + `mapping.md` 的 `manualPoints` | lint/reach/build 绿，行为不承诺 |
| 依赖与资源 | `dependency-worklist.json`、`resource-map.json` 的 `manual[]` | 无未处置项 |
| 签名材料与装机 | AGC profile、keystore、cert | `sign-hap` exit 0，device 证据齐 |

## 三道门禁
| 门禁 | 通过条件 | 不通过退回 |
|---|---|---|
| 保真（L6a） | 100%，逐项全等，MISSING 也算 FAIL | 回 L2c，按 DIFF 定位，禁止改 golden |
| ArkTS（L6b） | lint 0 + 全量可达 0，**含 WARN 级 `arkts-*`** | `explain-errors` 后回 L2d / L3，禁止改语义 |
| 构建（L5c） | `BUILD SUCCESSFUL` + 可安装 | 回 L5c，查 `rules/pitfalls.md` |

## 常见失败处置
| 症状 | 原因 | 处置 |
|---|---|---|
| `port` 报 SKIP | 缺前置 flag，阶段没跑 | 补参数；SKIP 仍 exit 1，不算过 |
| SDK layout incomplete | `--sdk` 不是含 `26.0.0/ets` 的根 | 指向正确 SDK 根 |
| adapt FAIL: scan of 0 files | `--adapt-src` 指向了 Kotlin/Java | 指向 TS 转录目录 |
| adapt exit 3 | codemod 留下不处理的结构 | 手修 residual；`--allow-residuals` 只作记录例外 |
| `gen-golden` exit 3 | 两次运行输出不同 | 去掉时间戳 / 随机 / 绝对路径 / 不稳定排序 |
| `gen-golden` exit 4 | 没有 harness | 先写 `Main.kt` 或 `harness.mjs` 再重跑 |
| fidelity 有 MISSING | replay 没覆盖某 scenario | 补 replay 场景，不改 golden |
| lint/reach 0 ERROR 但 WARN | WARN 级 `arkts-*` 也算违规 | 按 `explain-errors` 给的规则修 |
| 第二次 lint 突然 PASS | hvigor 复用了缓存 | 门禁用干净构建，禁用 `--no-clean` |
| 装机 9568320 / 9568257 / 9568258 | 未签名 / profile 不受信 / deviceTypes 不配 | 签名、换 AGC profile、对齐 deviceTypes |
| `sign-hap` exit 2 | 缺 hap-sign-tool.jar 或 java | 显式补 `--tool` 与 `--java`（JDK 17+） |
| `port` 报 INCOMPLETE | 至少一个 SKIP、没有 FAIL | 补齐 SKIP 的前置，不能当验收 |
| `ui-skeleton` 报找不到组件 | 非单文件或无可映射 `@Composable` | 转人工重写，不扩白名单 |
| 任务包仍有 `blocked` | 等价符号缺失 | 回 L3 补映射，或人工实现并登记 |
| `--stages device` 但无 `--device` | device 是 opt-in 阶段 | 加 `--device <ip:port>` 或去掉该 stage |
| `--signed-hap` 无 `--bundle` | 安装/启动输入不全 | 补 `--bundle`，且需同时给 `--device` |

## 新案例落盘清单
0. 判栈与环境：`node cli/port.ts --src <project> --stages analyze` 必须 exit 0（摘要含「栈判定通过」）；`doctor --json` 无 FAIL（doctor 物理属 L5c，仅作环境预检）；2 / 5 / 6 按「第 0 步」处置，其余步骤只在判定为 0 后执行；入口清单以 `ls cli` 实测为准。
1. 分诊：`node cli/analyze-coupling.ts --root <project> --lang <id> --scoped --json`；低 API 再跑 `triage-boundary`。
2. 闭包：`extract-closure --out out/<case>/closure --report out/<case>/closure.json`（`--out` 在 `--root` 外，或落在 `--root` 内的安全子目录）。
3. 上下文：`pack-context --closure out/<case>/closure --out out/<case>/context.md --json`。
4. harness 与 golden：`gen-golden --lang <id> --main cases/<case>/harness/<name>.mjs --out out/<case>/golden`（jvm 加 `--src`）。
5. 任务包与转写：`transcribe-pack --closure out/<case>/closure --out out/<case>/transcription --golden out/<case>/golden/golden.json --json`，按 `agentSlots` 写 TS。
6. replay 与保真：`cases/<case>/replay.ts > out/<case>/actual.json`，`verify-fidelity` 必须 100%。
7. adapt 与 diff：`adapt-arkts --src <L2c 产出的 TS 目录> --out out/<case>/adapt --ets --report out/logs/adapt-report.json --fail-on-residual`（实际路径由 L2c 产物决定）；`diff-gate --before <同一 TS 目录> --after out/<case>/adapt --json`；`residuals` 归零。
8. 工程门禁：`lint-arkts` + `reachability-probe`（或 `check`）0 ERROR / 0 WARN，`build-hap` 成功。
9. 落盘：`cases/<case>/README.md` 写范围 / 命令 / 期望数字 / sha256 + `harness/` + `replay.*` + `golden.json`；外部证据用 `stage-case`，日志进 `out/`（gitignored）。
