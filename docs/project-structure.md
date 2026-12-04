# apk2hap 项目结构：文件与功能层次（task-98）

> 项目：**apk2hap**（现为 harmony-support 聚合仓下独立成仓的 `apk2hap-cli/`）。定位：APK→HAP 的源码级流水线，输入 Android 源码，输出 HarmonyOS 源码/工程与证据，不做 APK 反编译/二进制翻译。
> 口径：2026-11-11 10:55。**基线** = git HEAD（项目重命名、phase1 重组前）；**当前快照** = phase1（task-99）迁移中；两者不一致之处以基线清单和本文目标树为准。
> 依据：git HEAD 的 25 个 CLI、当前工作区、task-99 域映射、docs/positioning.md、docs/tools.md。本文只描述结构，不改代码。
> 数字时效（2026-11-21）：本文 §1 的「25 个 CLI」「17 个 MCP 工具」等数字是 2026-11-11 **基线快照的原始数字，保持不改**；**截至 2026-11-21 的当前口径为 32 个入口（30 个 CLI + 2 个 scripts）、18 个 MCP 工具**，以 [tools.md](tools.md) 为准，勿把本文基线数字当作现状。

## 0.0 仓库级结构（2026-12-04 现状）

本文余下部分描述的是 **`apk2hap-cli` 包内部**的文件与功能层次。仓库级结构自 2026-11-29 拆仓后是「聚合仓 + 四个独立仓」，根只跟踪 44 个管理面文件：

| 层 | 路径 | 内容 |
|---|---|---|
| 管理面（聚合仓根） | `AGENTS.md`、`projects.json`、`docs/`、`scripts/`、`package.json`、`README*.md` | 全局约定、子项目登记、跨仓文档、对账与聚合脚本、根元数据（不再声明成员仓、无 `test` 脚本） |
| 独立 git 仓 | `apk2hap-cli/` | 迁移流水线（本文描述的对象）；49 提交 / 933 文件 |
| 独立 git 仓 | `dsh-apk2hap/` | DSH 插件适配层（工具调用走进程边界）；3 提交 / 10 文件 |
| 独立 git 仓 | `archlinux-install/` | deveco-linux-support 的 PKGBUILD 与构建脚本；1 提交 / 41 文件，AUR 工作在 `~/build` |
| 独立 git 仓 | `arkui-kit/` | 设计资产：MD3 token→theme→组件三层 ArkTS HAR 模板库（`kit/` 真源、`demo/` 消费方），legado-harmony UI 的唯一真源；8 提交 / 33 文件 |

- 登记与校验：[`projects.json`](../projects.json) × [`projects.md`](projects.md) × git 索引/忽略规则，由 `node scripts/check-projects.mjs` 断言（门禁 `projects-sync`）；跨仓同步状态用 `node scripts/sync-projects.mjs` 观测。
- **容器仓不跑子项目测试**（根不声明成员仓、无 `test` 脚本）：测试在各自仓根自跑，跨仓一次跑完用 `node scripts/run-all-tests.mjs`；每条登记的测试命令写在各仓的 `projects.json` 条目里。
- 本文表格里的 `apk2hap-cli/...` 前缀都相对容器仓根；在该仓根执行命令时对应去掉该前缀。

## 0. 结论

1. 迁移前的基线是**25 个 CLI 平铺在 apk2hap-cli/cli/**（24 个域工具 + mcp-server），唯一 TS 内部依赖是 pack-context → extract-closure；测试直接 import apk2hap-cli/cli/extract-closure.ts 的函数。phase1 已把 24 个实现移入 src、cli wrapper 尚未补齐，所以当前快照 apk2hap-cli/cli/ 只剩 2 个文件；目标态仍以 25 个入口为准。
2. 目标是把实现收进 **apk2hap-cli/src/ 的 11 个域**，apk2hap-cli/cli/ 只留**同名薄 wrapper**，命令、参数、--help、退出码、stdout/JSON、npm scripts 全部不变。
3. 功能层次固定为：接口层 → 编排层 → 清单层 → 闭包层 → 黄金层 → 适配层 → 知识层 → UI 层 → 构建/设备层 → 数据/文档层。
4. 依赖方向固定为 wrapper→src、adapters→core、orchestration→各域、knowledge→SDK/rules；禁止循环，禁止 src→cli，数据目录只读。
5. 分两阶段：phase1 迁移 24 个代码 CLI + wrapper（tests 不变）；phase2 迁移 mcp-server 并同步 apk2hap-cli/cases/docs（tool 名不变）。
6. **不做**：不改工具名/命令、不改数据目录、不清洗历史报告、不改门禁逻辑、不引入构建步骤。验收标准是 25/25 映射无遗漏、迁移后测试不变。

## 1. 当前结构

### 1.1 目录职责与文件数

| 目录 | 职责 | 当前文件数（2026-11-11 快照） | 备注 |
|---|---|---:|---|
| apk2hap-cli/cli/ | 接口入口；每个文件一个可执行 CLI | **2** | 基线 HEAD 为 25；24 个实现已移到 src，wrapper 待补 |
| apk2hap-cli/src/ | 目标实现域（phase1 正在建立） | 24 | 10 个域；mcp 未迁（基线 0） |
| apk2hap-cli/scripts/ | 跨 CLI 的 Node 脚本：stage-case、acceptance | 2 | 与 HEAD 相同 |
| apk2hap-cli/cases/ | 语言 case 的 manifest/golden/harness/样例 | 48 | 3 个 case 族：js-ts、js-ts-yoga、legado |
| apk2hap-cli/adapters/ | 语言适配器配置与说明（jvm/js-ts/c-cpp/dart/swift + languages.json） | 8 | 与 HEAD 相同 |
| apk2hap-cli/rules/ | ArkTS/API/UI/占比规则与 JSON 数据（只读知识） | 10 | 与 HEAD 相同 |
| apk2hap-cli/templates/ | harness/adapters 模板（kotlin/js-ts/node/cpp/dart/swift） | 16 | 6 个子目录 |
| apk2hap-cli/skills/ | agent skill 契约（apk2hap-cli/SKILL.md） | 2 | 1 个目录 |
| docs/ | 架构、工具、案例、headroom、定位等文档 | 20 | 含本文；HEAD 18 |
| apk2hap-cli/tests/ | 单元/集成测试与 fixtures | 77 | HEAD 76；fixtures 含 adapt-arkts、extract-closure、mcp |
| out/ | 生成物与证据报告（gitignored） | 30 个目录，约 1.74 万文件 | 不入库，会随运行变化 |
| .refs/ | 外部证据/引用暂存（通过 --refs 指定，禁止入库） | 0（当前不存在） | 按需挂载，只读 |

> 说明：cli 的 25 是基线 HEAD，当前只剩 2；src 当前 24 是 phase1 中间态，不是目标态。其余为 2026-11-11 快照；out/ 会随运行增长。

### 1.2 当前目录树（基线 + 迁移方向）

~~~text
apk2hap-cli/（仓库目录：arkts-port）
├─ apk2hap-cli/cli/                 25 个 CLI（基线；当前仅 big-const.ts、mcp-server.ts）
├─ apk2hap-cli/src/                 目标实现域（当前 10 域 / 24 文件）
├─ apk2hap-cli/scripts/             stage-case.mjs、acceptance.mjs
├─ apk2hap-cli/cases/               js-ts / js-ts-yoga / legado
├─ apk2hap-cli/adapters/            languages.json + jvm/js-ts/c-cpp/dart/swift 说明
├─ apk2hap-cli/rules/               arkts-restrictions、api-mapping、ui-mapping、conversion-share 等
├─ apk2hap-cli/templates/           kotlin/js-ts/node/cpp/dart/swift harness 模板
├─ apk2hap-cli/skills/              apk2hap-cli/SKILL.md、SKILL.en.md
├─ docs/                architecture/tools/cases/positioning/headroom 等
├─ apk2hap-cli/tests/               77 个测试文件 + fixtures
├─ out/                 生成物（gitignored）
├─ .refs/               外部证据（不存在；不入库）
├─ package.json         name=apk2hap, version=0.1.0；scripts 仍指向 apk2hap-cli/cli/
├─ README.md / HANDOFF.md / LICENSE / THIRD_PARTY_LICENSES
└─ .gitignore
~~~

### 1.3 25 个 CLI 清单（基线）

| # | CLI（基线路径） | 作用 | 目标域 / 层 |
|---:|---|---|---|
| 1 | apk2hap-cli/cli/analyze-coupling.ts | 统计平台耦合文件/行、自动可转比例、模块排序 | inventory / 清单层 |
| 2 | apk2hap-cli/cli/triage-boundary.ts | 按平台耦合/依赖面/UI 标记/大小做边界切分候选 | inventory / 清单层 |
| 3 | apk2hap-cli/cli/assess-conversion.ts | A/S/M/N 四占比评估（conservative/broad） | inventory / 清单层 |
| 4 | apk2hap-cli/cli/doctor.ts | SDK/hvigor/build-profile/版本/设备类型等 13 点预检 | build / 构建设备层 |
| 5 | apk2hap-cli/cli/extract-closure.ts | 从 entry 抽取最小依赖闭包，分类 include/coupled/test | closure / 闭包层 |
| 6 | apk2hap-cli/cli/pack-context.ts | 生成确定性 Markdown 上下文包（签名索引、F32、分片） | closure / 闭包层 |
| 7 | apk2hap-cli/cli/gen-golden.ts | 跑原实现两次，逐字节一致才写 golden | golden / 黄金层 |
| 8 | apk2hap-cli/cli/verify-fidelity.ts | golden vs actual 逐项/逐场景比对，100% 才过 | golden / 黄金层 |
| 9 | apk2hap-cli/cli/corpus.ts | 确定性抽样/过滤/双实现差异（sample/filter/diff） | golden / 黄金层 |
| 10 | apk2hap-cli/cli/adapt-arkts.ts | 四类机械 codemod（Options/Patch/as const/改名） | adapters / 适配层 |
| 11 | apk2hap-cli/cli/arkts-fix.ts | 高置信机械修（as const→enum、对象别名→interface） | adapters / 适配层 |
| 12 | apk2hap-cli/cli/lint-arkts.ts | 工程内 hvigor build，统计 ERROR + WARN 级 arkts-* | arkts / 知识层 |
| 13 | apk2hap-cli/cli/reachability-probe.ts | 强制全图可达后编译，抓未 import 的模块 | arkts / 知识层 |
| 14 | apk2hap-cli/cli/arkts-query.ts | SDK API / ArkTS 规则 / Android 映射本地查询 | arkts / 知识层 |
| 15 | apk2hap-cli/cli/explain-errors.ts | hvigor 日志/错误 JSON → 规则、file:line:col、修复锚点 | arkts / 知识层 |
| 16 | apk2hap-cli/cli/diff-gate.ts | 适配前后行级 diff，分类 type-only/import-path/needs-review | arkts / 知识层 |
| 17 | apk2hap-cli/cli/ui-skeleton.ts | 单 Compose 文件 → ArkUI 骨架（apk2hap-cli/rules/ui-mapping.json version 5）；UI 主路径是整页模板替换，见 `apk2hap-cli/rules/ui-arkui-patterns.md` | ui / UI 层 |
| 18 | apk2hap-cli/cli/build-hap.ts | hvigor 构建 HAP，保留完整日志 | build / 构建设备层 |
| 19 | apk2hap-cli/cli/device-test.ts | 设备检查/安装/启动/hilog/截图 | device / 构建设备层 |
| 20 | apk2hap-cli/cli/sign-hap.ts | 本地签名 HAP，可选 install/launch/screenshot | device / 构建设备层 |
| 21 | apk2hap-cli/cli/port.ts | 九阶段门禁编排 analyze→...→device | orchestration / 编排层 |
| 22 | apk2hap-cli/cli/check.ts | 正常 build + 全图 probe + 未编译清单 | orchestration / 编排层 |
| 23 | apk2hap-cli/cli/case.ts | manifest 驱动的 case runner（apk2hap-cli/cases/*/case.json） | orchestration / 编排层 |
| 24 | apk2hap-cli/cli/docs-metrics.ts | 从 case 真值重算规范数字、扫描文档矛盾 | reporting / 数据文档层 |
| 25 | apk2hap-cli/cli/mcp-server.ts | MCP JSON-RPC 薄封装（17 个工具） | mcp / 接口层（phase2 迁） |

> **big-const.ts**：2026-11-11 新增的扫描器（大数组/对象/字符串），不属于上述 25 个既有 CLI，也不在 task-99 的域映射内；暂留 apk2hap-cli/cli/，目标可归 reporting 或 tooling，需单独决策。当前 apk2hap-cli/cli/ 实际 2 个文件就是它 + mcp-server.ts。

### 1.4 当前依赖事实

- 25 个 CLI 都平铺在 apk2hap-cli/cli/；**唯一 TS 内部 import** 是 pack-context.ts → ./extract-closure.ts（复用签名/语言配置/JS mask 函数）。
- **apk2hap-cli/tests/extract-closure.test.ts 直接 import ../cli/extract-closure.ts** 的 stripCommentsAndStrings、countLines、scanProject、extractClosure。
- port/check/mcp-server 对其它工具是**子进程调用**，不是 TS import；因此移动实现、保留同名 wrapper 不会改变调用契约。
- 数据目录只被读取；生成物统一写 out/（gitignored），外部证据通过 --refs 传入，不写入仓库。

## 2. 目标结构

### 2.1 目标树

~~~text
apk2hap-cli/（仓库目录可继续叫 arkts-port）
├─ apk2hap-cli/cli/                          # 兼容入口层：同名薄 wrapper + 少量未迁工具
│  ├─ <24 个既有工具>.ts         # phase1：只做参数透传/调用 src，不含业务逻辑
│  ├─ mcp-server.ts              # phase1 暂留；phase2 变 wrapper
│  └─ big-const.ts               # 新增工具，暂留；归属待定
├─ apk2hap-cli/src/
│  ├─ inventory/                 # 清单/分诊/占比
│  ├─ closure/                   # 依赖闭包/上下文包
│  ├─ golden/                    # golden/corpus/fidelity
│  ├─ apk2hap-cli/adapters/                  # 语言 codemod（arkts 起步，未来 c-cpp）
│  ├─ arkts/                     # ArkTS 知识/门禁/查询
│  ├─ ui/                        # Compose→ArkUI 骨架
│  ├─ build/                     # doctor/build-hap
│  ├─ device/                    # device-test/sign-hap
│  ├─ orchestration/             # port/check/case
│  ├─ reporting/                 # docs-metrics
│  └─ mcp/                       # phase2：MCP server 实现
├─ apk2hap-cli/cases/                        # 只读：case manifest/golden/harness
├─ apk2hap-cli/adapters/                     # 只读：语言适配器配置/说明
├─ apk2hap-cli/rules/                        # 只读：ArkTS/API/UI/占比规则与 JSON
├─ apk2hap-cli/templates/                    # 只读：harness/adapters 模板
├─ apk2hap-cli/skills/                       # 只读：agent skill 契约
├─ docs/                         # 只读：架构/工具/案例/定位文档
├─ apk2hap-cli/tests/                        # 测试与 fixtures（迁移期间不改断言）
├─ apk2hap-cli/scripts/                      # stage-case、acceptance
├─ out/                          # 可写生成物/证据（gitignored）
└─ .refs/                        # 可选外部证据（只读、不入库）
~~~

### 2.2 src 域职责

| 域 | 职责 | 规划实现文件 | 代表 CLI |
|---|---|---:|---|
| apk2hap-cli/src/inventory/ | 源码清单、边界分诊、四占比评估 | 3 | analyze-coupling、triage-boundary、assess-conversion |
| apk2hap-cli/src/closure/ | 依赖闭包、确定性上下文包 | 2 | extract-closure、pack-context |
| apk2hap-cli/src/golden/ | 原实现基准、抽样/差异、fidelity | 3 | gen-golden、corpus、verify-fidelity |
| apk2hap-cli/src/adapters/ | 语言相关机械适配（ArkTS 先行；c-cpp 后续） | 2 | adapt-arkts、arkts-fix |
| apk2hap-cli/src/arkts/ | ArkTS 查询/规则/错误/门禁 | 5 | lint-arkts、reachability-probe、arkts-query、explain-errors、diff-gate |
| apk2hap-cli/src/ui/ | Compose→ArkUI 骨架生成 | 1 | ui-skeleton |
| apk2hap-cli/src/build/ | 预检与 HAP 构建 | 2 | doctor、build-hap |
| apk2hap-cli/src/device/ | 真机测试与签名 | 2 | device-test、sign-hap |
| apk2hap-cli/src/orchestration/ | 固定顺序编排/case 执行 | 3 | port、check、case |
| apk2hap-cli/src/reporting/ | 规范数字与报告 | 1 | docs-metrics |
| apk2hap-cli/src/mcp/ | MCP 接口实现（phase2） | 1 | mcp-server |

> **core（共享契约）**：目标规则里的 core 指与语言无关的共享类型/错误/路径/hash/语言配置。phase1 不强制新建 apk2hap-cli/src/core/，可先由 closure/golden 的公共导出承载；phase2 若需要再上收为 apk2hap-cli/src/core/（不新增业务域）。

### 2.3 数据目录契约

- apk2hap-cli/cases/、apk2hap-cli/adapters/、apk2hap-cli/rules/、apk2hap-cli/templates/、apk2hap-cli/skills/、docs/：**只读**；工具只能读，不能回写。
- out/：唯一常规写入区；每次运行产生报告/日志/临时工程，gitignored。
- .refs/：外部证据目录，只读；由 --refs 指向，禁止复制 GPL 源码入库。
- apk2hap-cli/tests/：测试与 fixture，迁移期间不改断言/不改 import 语义（wrapper 需 re-export）。

## 3. 功能层次

| 层 | 工具 | 主要输入/输出 | 允许依赖 |
|---|---|---|---|
| 接口层 | apk2hap-cli/cli/*、mcp-server、skills | 参数/JSON-RPC → 调用下游 | 可调用所有层；wrapper 只调 src |
| 编排层 | port、check、case | case/project → 阶段状态/报告 | inventory/closure/golden/adapters/arkts/ui/build/device/reporting |
| 清单层 | analyze-coupling、triage-boundary、assess-conversion | 源码 → 清单/分诊/占比 | 只读源码 + rules |
| 闭包层 | extract-closure、pack-context | entry/源码 → 闭包/context | 清单层结果、语言配置 |
| 黄金层 | gen-golden、corpus、verify-fidelity | 源码/harness → golden/actual/fidelity | 闭包层、templates、语言工具链 |
| 适配层 | adapt-arkts、arkts-fix；未来 c-cpp | TS/ArkTS → 适配产物/residual | core、rules |
| 知识层 | arkts-query、lint-arkts、reachability-probe、explain-errors、diff-gate | SDK/log/源码 → 规则/错误/门禁 | SDK、rules；只读 |
| UI 层 | ui-skeleton | Compose → ArkUI 骨架 | apk2hap-cli/rules/ui-mapping.json、core |
| 构建/设备层 | doctor、build-hap、device-test、sign-hap | 工程/SDK/设备 → build/安装/截图 | SDK、工程、out；不依赖 UI/adapters |
| 数据/文档层 | rules、adapters、templates、cases、skills、docs、out、scripts、docs-metrics | 知识/证据 → 报告 | 只读数据；reporting 写 out |

调用链（phase1 保持）：
~~~text
skill / MCP / 人工
      ↓
apk2hap-cli/cli/<name>.ts（wrapper，保持契约）
      ↓
apk2hap-cli/src/<domain>/<name>.ts（实现）
      ↓
数据目录（只读）/ out（可写）/ SDK/工程

orchestration/port|check|case
      ↓ 允许 import 域 API；phase1 也可继续 spawn cli wrapper 保持行为
  各域实现
~~~

## 4. 依赖方向规则

1. **wrapper → src**：apk2hap-cli/cli/ 只做入口/参数透传/退出码映射；禁止 wrapper 承载业务逻辑，禁止 src import cli。
2. **adapters → core**：适配层只依赖共享契约/工具（phase1 由 closure/golden 公共导出承担，phase2 可上收 apk2hap-cli/src/core）；禁止 adapters → ui/build/device/orchestration。
3. **orchestration → 所有域**：port/check/case 是唯一允许跨域编排的层；优先 import 域 API，phase1 允许子进程调 cli wrapper 以保持行为。
4. **knowledge → SDK/rules**：arkts 层只读 SDK 与 rules，不写数据目录；查询/门禁不改工程源码。
5. **禁止循环**：任何 src 域之间不得形成 A→B→A；phase1 用 import 扫描/测试守住（目标脚本 apk2hap-cli/scripts/check-imports.mjs，未实现前人工检查）。
6. **数据目录只读**：apk2hap-cli/cases/adapters/rules/templates/skills/docs 不可写；写入统一到 out/ 或调用方显式 --out。
7. **UI 只依赖 apk2hap-cli/rules/core**：ui 不依赖 orchestration/build/device；生成物由调用方写入 out/或工程副本。
8. **build/device 只依赖 SDK/工程/out**：不 import UI/adapters；device 的签名材料由调用方提供，不自动 AGC。
9. **mcp 薄封装**：MCP 只调 cli wrapper/src API，不复制门禁逻辑；工具名/JSON-RPC 错误语义保持不变。
10. **数据/文档层不反向依赖代码**：docs/rules 等不被 src import；tests 可以 import；归 tests 的事不放进 src。

## 5. old → new 映射与兼容策略

### 5.1 映射表（25/25）

| # | 旧入口 | 新实现 | 域 | 层 | 阶段 |
|---:|---|---|---|---|---|
| 1 | apk2hap-cli/cli/analyze-coupling.ts | apk2hap-cli/src/inventory/analyze-coupling.ts | inventory | 清单 | phase1 |
| 2 | apk2hap-cli/cli/triage-boundary.ts | apk2hap-cli/src/inventory/triage-boundary.ts | inventory | 清单 | phase1 |
| 3 | apk2hap-cli/cli/assess-conversion.ts | apk2hap-cli/src/inventory/assess-conversion.ts | inventory | 清单 | phase1 |
| 4 | apk2hap-cli/cli/extract-closure.ts | apk2hap-cli/src/closure/extract-closure.ts | closure | 闭包 | phase1 |
| 5 | apk2hap-cli/cli/pack-context.ts | apk2hap-cli/src/closure/pack-context.ts | closure | 闭包 | phase1 |
| 6 | apk2hap-cli/cli/gen-golden.ts | apk2hap-cli/src/golden/gen-golden.ts | golden | 黄金 | phase1 |
| 7 | apk2hap-cli/cli/verify-fidelity.ts | apk2hap-cli/src/golden/verify-fidelity.ts | golden | 黄金 | phase1 |
| 8 | apk2hap-cli/cli/corpus.ts | apk2hap-cli/src/golden/corpus.ts | golden | 黄金 | phase1 |
| 9 | apk2hap-cli/cli/adapt-arkts.ts | apk2hap-cli/src/adapters/adapt-arkts.ts | adapters | 适配 | phase1 |
| 10 | apk2hap-cli/cli/arkts-fix.ts | apk2hap-cli/src/adapters/arkts-fix.ts | adapters | 适配 | phase1 |
| 11 | apk2hap-cli/cli/lint-arkts.ts | apk2hap-cli/src/arkts/lint-arkts.ts | arkts | 知识 | phase1 |
| 12 | apk2hap-cli/cli/reachability-probe.ts | apk2hap-cli/src/arkts/reachability-probe.ts | arkts | 知识 | phase1 |
| 13 | apk2hap-cli/cli/arkts-query.ts | apk2hap-cli/src/arkts/arkts-query.ts | arkts | 知识 | phase1 |
| 14 | apk2hap-cli/cli/explain-errors.ts | apk2hap-cli/src/arkts/explain-errors.ts | arkts | 知识 | phase1 |
| 15 | apk2hap-cli/cli/diff-gate.ts | apk2hap-cli/src/arkts/diff-gate.ts | arkts | 知识 | phase1 |
| 16 | apk2hap-cli/cli/ui-skeleton.ts | apk2hap-cli/src/ui/ui-skeleton.ts | ui | UI | phase1 |
| 17 | apk2hap-cli/cli/doctor.ts | apk2hap-cli/src/build/doctor.ts | build | 构建设备 | phase1 |
| 18 | apk2hap-cli/cli/build-hap.ts | apk2hap-cli/src/build/build-hap.ts | build | 构建设备 | phase1 |
| 19 | apk2hap-cli/cli/device-test.ts | apk2hap-cli/src/device/device-test.ts | device | 构建设备 | phase1 |
| 20 | apk2hap-cli/cli/sign-hap.ts | apk2hap-cli/src/device/sign-hap.ts | device | 构建设备 | phase1 |
| 21 | apk2hap-cli/cli/port.ts | apk2hap-cli/src/orchestration/port.ts | orchestration | 编排 | phase1 |
| 22 | apk2hap-cli/cli/check.ts | apk2hap-cli/src/orchestration/check.ts | orchestration | 编排 | phase1 |
| 23 | apk2hap-cli/cli/case.ts | apk2hap-cli/src/orchestration/case.ts | orchestration | 编排 | phase1 |
| 24 | apk2hap-cli/cli/docs-metrics.ts | apk2hap-cli/src/reporting/docs-metrics.ts | reporting | 数据文档 | phase1 |
| 25 | apk2hap-cli/cli/mcp-server.ts | apk2hap-cli/src/mcp/mcp-server.ts | mcp | 接口 | phase2 |

- 25/25 全部有目标；phase1 迁 24 个，mcp 留到 phase2（task-99 明确不改 mcp-server.ts）。
- big-const.ts 是新增工具，不在 25 内；暂留 apk2hap-cli/cli/，待定 reporting/tooling，不阻塞本映射。
- 工具名不变：仍叫 arkts-*（语言层工具名），项目名才是 apk2hap（流程层）；不改 npm 包名命令。

### 5.2 兼容策略

- **命令/路径**：继续用 node apk2hap-cli/cli/<name>.ts ...；24 个 wrapper 与旧文件同名同路径。
- **参数/--help**：flag 名称、默认值、帮助文本语义不变；wrapper 不得偷偷新增必填参数。
- **退出码**：完全保持（0 成功/1 失败/2 用法/3 特定语义等）；wrapper 只透传。
- **stdout/JSON**：JSON 字段、--report 内容、人类摘要格式不变；不因迁移加时间戳/绝对路径。
- **npm scripts**：package.json 的 20 个 scripts 不改（仍指向 apk2hap-cli/cli/）；test 仍为 node --test apk2hap-cli/tests/。
- **MCP**：17 个工具名、JSON-RPC 错误语义、--allow/--timeout 不变；phase2 只换实现位置。
- **测试 import**：apk2hap-cli/tests/extract-closure.test.ts 继续 import ../cli/extract-closure.ts；wrapper 必须 re-export stripCommentsAndStrings、countLines、scanProject、extractClosure，并用 main guard 保证 import 不跑 CLI。
- **数据/文档**：apk2hap-cli/cases/rules/templates/docs 路径与链接不变；不搬数据目录、不改 case manifest 格式。
- **跨文件 import**：pack-context 的 ./extract-closure.ts → ../closure/extract-closure.ts；其余跨工具关系保持子进程调用。
- **big-const/mcp**：phase1 不动；big-const 未纳入域映射，mcp 的 wrapper 在 phase2 补。

## 6. 分阶段迁移

### phase1：代码 wrapper（task-99）

1. 建 apk2hap-cli/src/{inventory,closure,golden,adapters,arkts,ui,build,device,orchestration,reporting}/，按 §5.1 迁移 24 个实现文件（保留文件名）。
2. apk2hap-cli/cli/<name>.ts 改薄 wrapper：调用 src 导出入口，保持参数/--help/退出码/stdout；extract-closure wrapper 额外 re-export 测试函数。
3. 更新 pack-context 的 import 到 ../closure/extract-closure.ts；tests 的 import 路径保持不变（由 wrapper 兼容）。
4. 每个 CLI 做 --help + 至少一个真实/夹具 smoke；node --test apk2hap-cli/tests/ 全绿（断言不改）。
5. 依赖检查：无 src→cli、无域间循环、无数据目录写入；git diff 只含 apk2hap-cli/src/cli/tests（本任务范围）。
6. 退出标准：24 个 wrapper 可用、25/25 映射无遗漏、tests 与迁移前同数量同断言、无循环依赖。

### phase2：mcp / cases / docs

1. mcp-server 实现迁 apk2hap-cli/src/mcp/，apk2hap-cli/cli/mcp-server.ts 变 wrapper；MCP 工具名/协议/错误码不变。
2. 同步 cases、docs、skills 中的入口描述与路径示例；工具命令仍写 apk2hap-cli/cli/<name>.ts（wrapper 长期保留）。
3. 视需要决定 big-const 的域归属（reporting/tooling）；不在 phase1 强迁。
4. 可选：把 orchestration 对子进程的依赖逐步改为域 API；行为/退出码仍需回归。
5. 退出标准：MCP 17 工具冒烟通过；文档无旧实现路径；cases 可跑；测试仍全绿。

### 不做清单

- 不改任何工具名/命令（apk2hap-cli/cli/<name>.ts 长期存在）。
- 不搬 apk2hap-cli/cases/rules/templates/adapters/skills/docs 数据目录，不改其格式。
- 不清洗/归档 out/ 历史报告；不把生成物入库。
- 不重写门禁逻辑、不改退出码/JSON 契约。
- 不引入 npm 依赖、构建步骤、monorepo 工具或路径别名。
- phase1 不迁 mcp-server、不迁 big-const、不改 README/公开 docs/GitHub。
- 不为「结构好看」拆过度抽象；core 只在确有共享契约时再上收。

## 7. 验收

### 7.1 文档验收

- 读者不看代码即可回答：25 个 CLI 各属哪个域/层、目标树长什么样、依赖允许/禁止什么、旧命令为何仍可用。
- 25/25 映射无遗漏（§5.1 行数=25；big-const 明确列为不在 25 内）。
- 当前/目标差异有明确说明：apk2hap-cli/cli/src 两列是迁移中快照，不是目标态。

### 7.2 迁移验收（phase1）

- 24 个 wrapper 的 node apk2hap-cli/cli/<name>.ts --help 成功；至少一个真实/夹具子命令与迁移前输出一致。
- apk2hap-cli/tests/ 全绿，测试数量/断言与迁移前相同；apk2hap-cli/tests/extract-closure.test.ts 的 import 不需改动。
- import 检查：pack-context→../closure/extract-closure.ts；无 src→cli；无域间循环。
- 数据目录未被写；git status 只含 apk2hap-cli/src/cli/tests（phase1 scope）。
- 抽样命令：git ls-tree -r --name-only HEAD apk2hap-cli/cli/（基线 25）；node --test apk2hap-cli/tests/；node apk2hap-cli/cli/port.ts --help；node apk2hap-cli/cli/extract-closure.ts --help。

### 7.3 验收口径

- 「测试不变」= 不改断言、不删测试、不把失败改成 skip；结构迁移不应改变任何门禁结果。
- 「映射无遗漏」= 25 个基线 CLI 全部有目标实现+域+层+阶段；新增工具单列，不混入 25。
- 「可独立看懂」= 本文不依赖某次聊天/某个临时分支；目标树与规则可直接作为 task-99/phase2 的实施依据。
