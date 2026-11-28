# 退出码契约：gate-exit-codes

契约版本: 1

> 2026-11-21（Lead 裁决 R2/R6：双解规则、6 收窄为「无任何可执行部分」、优先级 2>1>5>0>6）。依据：本仓库既有 CLI 的退出码实测（apk2hap-cli/src/、apk2hap-cli/cli/、docs/）。本契约只定义判定/路由入口的退出码。

## 1. 契约目的

1. **三种终局必须不解析 JSON 就能区分。** 能自己干（0）、要别人干（5）、本次谁都干不了（6）。若用 2 表示「不可迁移」，会与「输入不合法/判不了」混淆；用 5 表示，会与「外部交接」混淆。
2. **区分「判不了」与「判得了但做不了」。** `kind=unknown`（零栈证据）是 2；有输入证据但无任何可行路线才是 6（R2）。
3. **防止把部分可做误报成终局失败。** 只要还有可执行部分，就取 0 并用 `blockers` 列出不可迁移模块；6 只留给「本次运行没有任何可执行部分」（R6）。
4. **防止复用 3/4。** 3 与 4 已被 adapt-arkts、gen-golden、diff-gate、case 占用，语义各不相同（§2.2）。
5. **防止 0 被当成「没残留」。** 0 只表示「本工具可以执行」，不代表没有残留、没有阻塞；残留看 `residual`，阻塞看 `blockers`。

## 2. 结构定义

### 2.1 五码语义（本入口唯一合法集合）

| 码 | 语义 | 触发条件 | 必须产物 | 消费方动作 |
|---|---|---|---|---|
| `0` | 可翻译，且由本工具执行 | 无 external，且至少一条 internal 可执行路线 | verdict.json + residual + 非空 blockers 时的打印 | 继续执行白名单内的转写；blockers 必须人工可见 |
| `5` | 有 external 路线：外部工具链执行，已产出交接包 | 任一路线（projectRoute 或 moduleRoutes）为 `external` | verdict.json + residual（可空）+ handoff.json（含 `blocked`）+ stdout 原样打印 limits | 执行本工具负责的部分，其余交给外部链路 |
| `6` | 本次运行没有任何可执行部分（terminal） | 无 external，且全部 moduleRoutes 均为 cannot-recover | verdict.json（`blockers` 覆盖全部模块，含 route 与原因） | 停止迁移；人工确认放弃或许可结论 |
| `2` | 输入不合法，或无法判定 | 输入拒绝（stack-input §2.4）、零栈证据（`kind=unknown`）、`route=null`、`confidence=low`、`ambiguous.candidates` 非空 | 无 verdict，或 route=null 的 verdict；必须带 reason | 补输入 / 人工确认；不得重试同一输入 |
| `1` | 执行失败 | 判定已完成，但读写、写包、内部异常 | 错误信息 + 已落盘的部分产物 | 修工具/环境后重跑 |

### 2.2 为什么不能复用 3/4（占用证据）

每个退出码常量只有一处定义：`apk2hap-cli/src/exit-codes.ts`（单一真源、零副作用）。下表「代码证据」只登记常量名与退出码落点；落点的 `文件:行` 仅供参考，以符号（常量名）为准。

| 码 | 占用者 | 代码证据 | 文档证据 | 该码的实际语义 |
|---|---|---|---|---|
| 3 | adapt-arkts | `EXIT_RESIDUAL`（`apk2hap-cli/src/exit-codes.ts`），退出点 `apk2hap-cli/src/adapters/adapt-arkts.ts:2270`（行号仅供参考，以符号为准） | docs/architecture.zh-CN.md:67；docs/tools.zh-CN.md:35 | 残留未清零 |
| 3 | gen-golden | `EXIT_UNSTABLE`（`apk2hap-cli/src/exit-codes.ts`），退出码映射 `apk2hap-cli/src/golden/gen-golden.ts:983-989`（行号仅供参考，以符号为准） | docs/architecture.zh-CN.md:65；docs/tools.zh-CN.md:19 | 两次输出不稳定 |
| 4 | gen-golden | `EXIT_HARNESS`（`apk2hap-cli/src/exit-codes.ts`），退出码映射 `apk2hap-cli/src/golden/gen-golden.ts:983-989`（行号仅供参考，以符号为准） | docs/architecture.zh-CN.md:65；docs/tools.zh-CN.md:19、:28 | 缺 harness（已复制骨架） |
| 3 | diff-gate | `EXIT_NEEDS_REVIEW`（`apk2hap-cli/src/exit-codes.ts`），退出点 `apk2hap-cli/src/arkts/diff-gate.ts:937`（行号仅供参考，以符号为准） | docs/tools.zh-CN.md:38 | 存在 needs-review 警告 |
| 3 | case | `EXIT_NOT_READY`（`apk2hap-cli/src/exit-codes.ts`），聚合退出点 `apk2hap-cli/src/orchestration/case.ts:852`（行号仅供参考，以符号为准） | docs/tools.zh-CN.md:52 | 无 FAIL 但必需 stage 因外部前置 SKIP |

通用约定：`0` 成功、`1` 检查失败或执行错误、`2` 用法错误或缺前置、**`3/4` 表示工具特定结果**（docs/architecture.zh-CN.md:129）。

复用会造成的具体错误：`port` 把子工具的 3 当 WARN 继续跑（docs/tools.zh-CN.md:64）；`case` 已把 3 绑定为 `EXIT_NOT_READY`（定义见 `apk2hap-cli/src/exit-codes.ts`）；`4` 全仓只有 gen-golden 的「缺 harness」一种语义。结论：**本入口永远不得返回 3 或 4**。

### 2.3 判定结果 → 退出码

**双解统一规则（与 stack-verdict.md §2.4 逐字一致）：**

> 判不了 = `kind=unknown`（零栈证据、无产物）→ route=null、confidence=low、requiresHuman=true、exit 2；有输入证据（`source-tree` 或 `apk`）但无任何可行路线 → route=cannot-recover、exit 6。`kind=apk` 本身即视为有证据（有产物）：五栈指纹均未命中时判 route=cannot-recover、blockers=[{module:"apk", route:"cannot-recover"}]、exit 6。

**定论：`route=null` 一律落 exit 2，不进入 6 分支。**

| 判定结果 | 退出码 | 说明 |
|---|---|---|
| 输入拒绝（`E_*`） | 2 | 不产 verdict |
| `kind=unknown`（零栈证据）/ `projectRoute.route=null`：低置信度（low）或 candidates 非空，二者任一即落 2 | 2 | 产 route=null 的 verdict，requiresHuman=true |
| 任一路线 external | 5 | 分段执行：本工具做 residual 内部分，external 模块进交接包；residual 与 handoffPack 同时存在 |
| 无 external，至少一条 internal 可执行 | 0 | 即使有模块判 cannot-recover 也是 0（部分交付）；这些模块进 `blockers`，**非空必须打印** |
| 无 external，且全部 moduleRoutes 均为 cannot-recover | 6 | terminal：不产交接包，`blockers` 覆盖全部模块 |
| 判定完成但写包/IO/内部异常 | 1 | 与路线无关 |

**blockers 与码的关系（R9/R10）：** `blockers` 非空但仍有可执行部分 → **0**（部分交付）；`blockers` 非空且无可执行部分 → **6**。两者都要求打印 blockers，且 `blockers` 键不允许缺省。

### 2.4 优先级（按序判定，先命中先返回）

**最终优先级：2 > 1 > 5 > 0 > 6**（6 在最末位，只有本次什么都做不了时才用）。

1. 输入不合法 → 2。
2. 无法判定（`kind=unknown`（零栈证据）/ low / candidates 非空） → 2。
3. 执行/产物写入异常 → 1。
4. 任一路线 external → 5（即使同时存在 cannot-recover：外部链路仍要交接，包内 `blocked` 列不可迁移模块）。
5. 无 external，但至少一条 internal 可执行 → 0（`blockers` 非空时必须打印）。
6. 无 external，且无任何可执行部分 → 6。

解释：6 在最末位，因为它是「本次什么都做不了」的终局；只要还有能做的，就必须报 0 并把做不了的列进 `blockers`。5 优先于 0 与 6，因为外部链路仍需要交接包。

### 2.5 与 case / port 的兼容

- `case.json` 的 `expect.exit` 允许集合为 {0,1,2,5,6}；不得出现 3/4。
- `port` 日志中本入口的 `# 退出码:` 行只能是 0/1/2/5/6。

## 3. 不变约束

1. 0/5/6/2/1 的语义不可改；0 永远不等于「零残留/零阻塞」，6 永远不等于「执行失败」。
2. 本入口永不返回 3/4；没有例外。
3. **6 不可放宽**：只有「无 external 且无任何可执行部分」才是 6；部分可做必须是 0 + `blockers`。
4. **6 不可用于「部分 blocked」**：项目 high + 某模块 cannot-recover 属于部分可做，必须 0。
5. `route=null` 只能对应 2，不能对应 0/5/6。
6. 6 不给交接包；5 必须给交接包（含 `blocked`）；两者不得互换产物。
7. 5 与 6 不得同时出现：有 external 就是 5，不存在「6 优先」。
8. 版本规则：改任一码语义或优先级 ⇒ major；新增 reason code（不改码义）⇒ minor。

## 4. 校验方式

1. 契约测试（每项一个夹具，断言进程退出码）：
   - 合法 source 输入 → 0；
   - external 路线 → 5，且 handoff.json 存在、verdict 同时含 residual 与 handoffPack、limits 行数一致；
   - 全 blocked、无 external → 6，且没有 handoff.json，`blockers.length == moduleRoutes.length`；
   - 部分 blocked、有 internal 可执行 → 0，且 `blockers` 非空并出现在 stdout；
   - `kind=unknown`（零栈证据，空目录）→ 2，且不产可执行 verdict；
   - low / candidates 非空 → 2；
   - 只读输出目录 / 磁盘满 → 1；
   - 全部夹具断言 `code` 不属于 {3,4}。
2. 源码守卫：`git grep -nE "EXIT_[A-Z_]+ *= *(3|4)" -- cli src` 只允许命中 `apk2hap-cli/src/exit-codes.ts`，且命中的常量名必须在 §2.2 登记；命中其它文件、或出现 §2.2 未登记的 3/4 常量，即失败。
3. 文档守卫：docs/contracts 下不得出现「3 = 交接」「6 = 失败」之类改写语义。
4. 集成守卫：case.json 的 `expect.exit` 只允许 {0,1,2,5,6}；port 日志不出现本入口的 3/4。
5. 双解守卫：同一份 kind=unknown 输入必须返回 2 而不是 6；同一份全 blocked 输入必须返回 6 而不是 2。

## 5. 已知未覆盖

1. **定论（R6/R10）：** 任一模块 cannot-recover 但存在其他可执行模块 → **0** 并在 `blockers` 列出该模块；无 external 且全部 moduleRoutes 均为 cannot-recover → **6**。本契约不再保留「模块级 cannot-recover 是推导规则」的旧口径。若未来出现 external 之外的执行方式，0/6 边界需重审。
2. 信号中断 / 超时未定义；建议按 1 处理，但未写入硬约束。
3. 部分成功（部分产物已写、部分失败）没有专门码；当前按 1 且有部分产物。
4. 3/4 的占用清单只覆盖本仓库当前 CLI；未来新增工具若占用新码，本表需同步复核。
5. 6 的 `blockers` 打印格式未定（只要求可读、逐条、含 module 与 reason）。
