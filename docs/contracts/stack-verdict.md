# 判定输出契约：stack-verdict

契约版本: 3

> 2026-11-21（Lead 裁决 R1–R4/R6/R7/C3/C4：kind 升 schema 2、双解规则、moduleRoutes 非空、blockers、6 收窄；schema 3 补 `input`/`stacks`/`scope` 与 `handoffPack.limits`）。依据：out/verify/report.md §2–§4、out/verify/results.json。原型 detect2.mjs 已存在；正式入口未落地。

## 1. 契约目的

1. **低置信度不得给结论。** 误判方向代价不对称：判成 kmp 而实为 Android-only 是「死路 ×2」（report.md:44），所以宁可判不出，也不许拿 5 成把握的路线去执行。
2. **residual 必须显式。** 防止「默认全转写」悄悄扩大范围；只有白名单里的模块/成员才进二阶段转写。
3. **模块粒度不可省略。** 项目级结论不能替代模块级结论；`moduleRoutes` 必须逐模块给条目，哪怕条目是 `route=null`。
4. **证据可复算。** 每条结论要能回溯到 file:line 或实测产物。
5. **终局语义精确。** 能自己干（0）、要别人干（5）、本次谁都干不了（6）必须可区分；「部分可做」不得误报成 6。
6. **双解不混。** 「判不了」（`kind=unknown`，2）与「判得了但做不了」（有输入证据、无路线，6）必须用不同输出表达。

## 2. 结构定义

### 2.1 顶层字段

| 字段 | 类型 | 必填 | 语义 |
|---|---|---|---|
| `schemaVersion` | string | 是 | 固定 `"stack-verdict/3"` |
| `kind` | enum | 是 | `source-tree` / `apk` / `unknown`，与 stack-input 一致 |
| `inputRef` | object | 否（与 `input` 二选一，至少一个） | `{path, contentHash}`，指向 stack-input 产物 |
| `input` | object | 否（与 `inputRef` 二选一，至少一个） | 内嵌完整 stack-input 文档（stack-input/3）；与 `inputRef` 指向同一份时必须 contentHash 一致 |
| `stacks` | string[] | 是 | 命中的栈，与 stack-input 一致；下游用于候选与覆盖校验（C3） |
| `scope` | object | 是 | 内嵌 stack-input.scope（resolvedBy/modules/extraRoots/excluded）；`moduleRoutes` 覆盖校验以它为准（C3） |
| `projectRoute` | object | 是 | `{route, confidence, ambiguous: {candidates}, requiresHuman}`；`route` 可为 null |
| `moduleRoutes` | array | 是 | **非空**；每个 in-scope 模块恰好一条（route 可为 null） |
| `residual` | object | 是 | 转写白名单；键必须出现，见 §2.2 |
| `blockers` | array | 是 | `{module, route, reason}`；判定为 cannot-recover 的模块；空数组 = 无阻塞模块，**不允许缺省** |
| `handoffPack` | object\|null | 是 | `{path, schemaVersion, limits: string[]}`；与 `residual` **不互斥**；limits 必填非空（C4） |
| `tiebreak` | object\|null | 是 | 决胜记录 `{ruleId, applied, chosen}` |
| `scores` | object | 否 | 原型分值，仅供审计 |
| `evidence` | array | 是 | 顶层证据摘要 `{type, value, ref}` |
| `notes` | string | 否 | 自由说明；不得承载结论 |

### 2.2 子结构

`projectRoute`：`{route: string|null, confidence: "high"|"medium"|"low", ambiguous: {candidates: Candidate[]}, requiresHuman: boolean}`。`Candidate` = `{route, reason}`；`ambiguous.candidates` 为空才是「无歧义」。

`moduleRoutes[]`：`{module, route: string|null, confidence, ambiguous: {candidates}, requiresHuman, inheritedFromProject: boolean, evidenceRefs: string[]}`。`module` 用 scope 归一后的路径；Flutter/RN/Electron 以项目根单模块 `"."` 表示；APK 以 `"apk"` 表示；`unknown` 也必须给一条 `{module:"." , route:null}`。

`input` / `inputRef`：至少一个。`input.` 内嵌完整 stack-input；`inputRef` 只给路径与 contentHash。两者同时存在时 contentHash 必须一致（同一份输入，禁止两套作用域）。

`stacks` / `scope`：顶层必填，直接复制 stack-input 的 `stacks` 与 `scope`；`moduleRoutes[].module` 必须与 `scope.modules[].name` 对齐（C3）。`scope.excluded[].reason` 的取值与优先级见 stack-input.md §2.6。

`handoffPack.path` 有两个口径，并存是有意的：JSON 里的 `handoffPack.path` 是**相对 cwd** 的路径（机器读、可迁移）；stdout 的 `handoff-pack:` 行是**绝对路径**（人看、可直接复制）。见 apk2hap-cli/docs/contracts/handoff-pack.md §2.1（E3）。

`residual`：

| 字段 | 类型 | 必填 | 语义 |
|---|---|---|---|
| `modules` | string[] | 是（可空） | 进入二阶段转写的模块 |
| `members` | array | 是（可空） | `{module, slotId?, file?, line?, policyId?, reason?}` |
| `reason` | string | 是 | 为什么是这份白名单；必须说明未列入者不转写 |

硬规则：`residual` 键、`modules`、`members` 必须同时出现。`residual: {}`、缺键、或用 `"*"` 通配一律判契约失败。空白名单合法（语义 = 不转写），但 `reason` 必须写明。

`blockers`：`[{module, route, reason}]`。列出 in-scope 模块中判定为 `cannot-recover` 的项（`route` 固定为 `"cannot-recover"`，便于机械检查）。**空数组表示无阻塞模块，不允许缺省**（R9）。与 `residual` 的区别：`residual` 是「要转写的」，`blockers` 是「转写也做不了的」；两者可同时非空。`handoffPack.blocked` 是外部包视角的同类信息，出包时必须与 `blockers` 一致。

### 2.3 低置信度（规则 C，逐层生效）

1. 「判定层」= `projectRoute` 或任一 `moduleRoutes[]` 条目。
2. 某层 `confidence == "low"` **或** `ambiguous.candidates` 非空 ⇒ 该层 `route = null` 且该层 `requiresHuman = true`；不得挑「最接近的路线」。
3. `projectRoute.route == null` ⇒ 所有 `moduleRoutes[].route` 必须为 null（禁止从模块层绕过「判不出」）。
4. **零栈证据**（`kind=unknown` 且无任何指纹）⇒ `projectRoute={route:null, confidence:"low", ambiguous:{candidates:[]}, requiresHuman:true}`，`moduleRoutes` 仍给一条 `{module:"." , route:null}`，退出码 **2**。
5. 歧义判据：首选与次选分差 ≤2 判 ambiguous（report.md:39）；source-translate 与 arkweb-host 并列时按「自有 kt/java 文件数 <30 且存在 web 资产 → arkweb-host，否则 source-translate」决胜（report.md:39），决胜写进 `tiebreak`。
6. 候选里出现 `selectable=false` 的路线（apk2hap-cli/docs/contracts/migration-route.md §2.5）时按「判不出」处理：`route=null`、`requiresHuman=true`，并在 `ambiguous.candidates` 同时列出它与默认可裁决候选。
7. **作用域无法解析**（`kind=source-tree` + android 栈、`settings.gradle(.kts)` 存在但 include 为空，见 stack-input.md §2.2 第 9 条）⇒ `projectRoute={route:null, confidence:"low", ambiguous:{candidates:[]}, requiresHuman:true}`、`moduleRoutes=[]`、`blockers=[]`、reason「android 作用域为空」、退出码 **2**。这是 `moduleRoutes` 非空（§3 第 3 条）的唯一例外：作用域本身无法解析时不给模块条目，也不得用 `["."]` 造一条。

### 2.4 cannot-recover 与 6 的收窄（R2/R6）

**双解统一规则（与 gate-exit-codes.md §2.3 逐字一致）：**

> 判不了 = `kind=unknown`（零栈证据、无产物）→ route=null、confidence=low、requiresHuman=true、exit 2；有输入证据（`source-tree` 或 `apk`）但无任何可行路线 → route=cannot-recover、exit 6。`kind=apk` 本身即视为有证据（有产物）：五栈指纹均未命中时判 route=cannot-recover、blockers=[{module:"apk", route:"cannot-recover"}]、exit 6。

- `route="cannot-recover"` 是显式结论：`confidence` 可为 high/medium，`requiresHuman` 必须为 true（人工确认放弃或许可结论）。
- **6 只表示「本次运行没有任何可执行部分」**：无 external，且所有 in-scope 模块都不可迁移（无任何 internal 可执行路线）。
- **部分可做不报 6**：存在至少一条可执行 internal 路线时，整体取 **0**，把不可迁移模块写进 `blockers`（非空即必须打印）。
- **blockers 非空但无可执行部分 → 6**；blockers 非空且有可执行部分 → 0（部分交付）。这条与 gate-exit-codes.md §2.3 必须一致。
- 存在 external 路线时整体取 **5**；不可迁移模块同时写进 `blockers` 与交接包的 `blocked`（R6：5 仍优先于 0）。
- `cannot-recover` 与 `route=null` 严格不同：前者「已判定不可迁移」，后者「还判不了」。

### 2.5 完整 JSON 示例

> 结构示例：字段形态为真；`15,942` 与 `as-26219f07` 取自 legado 实测（results.json:13、REPORT.md:60）。本例演示 external + residual + blockers 共存（退出码 5）。

```json
{
  "schemaVersion": "stack-verdict/3",
  "kind": "source-tree",
  "inputRef": { "path": "out/stack/input.json", "contentHash": "sha256:…" },
  "stacks": ["android"],
  "scope": {
    "resolvedBy": "android",
    "modules": [
      { "name": "app", "path": "app", "exists": true },
      { "name": "feature-x", "path": "feature-x", "exists": true },
      { "name": "legacy", "path": "legacy", "exists": true }
    ],
    "extraRoots": [],
    "excluded": []
  },
  "projectRoute": { "route": "source-translate", "confidence": "high", "ambiguous": { "candidates": [] }, "requiresHuman": false },
  "moduleRoutes": [
    { "module": "app", "route": "source-translate", "confidence": "high", "ambiguous": { "candidates": [] },
      "requiresHuman": false, "inheritedFromProject": false, "evidenceRefs": ["out/verify/report.md:6"] },
    { "module": "feature-x", "route": "recompile-flutter", "confidence": "high", "ambiguous": { "candidates": [] },
      "requiresHuman": false, "inheritedFromProject": false, "evidenceRefs": ["out/verify/report.md:13"] },
    { "module": "legacy", "route": "cannot-recover", "confidence": "high", "ambiguous": { "candidates": [] },
      "requiresHuman": true, "inheritedFromProject": false, "evidenceRefs": ["out/verify/report.md:17"] }
  ],
  "residual": {
    "modules": ["app"],
    "members": [
      { "module": "app", "slotId": "as-26219f07", "file": "LocalBookSemanticHtml.kt",
        "line": 21, "policyId": null, "reason": "B 档槽，纳入二阶段转写" }
    ],
    "reason": "默认不转写；feature-x 由外部链路执行，legacy 不可迁移，app 仅白名单成员进入"
  },
  "blockers": [ { "module": "legacy", "route": "cannot-recover", "reason": "无任何可匹配路线" } ],
  "handoffPack": { "path": "out/handoff/handoff.json", "schemaVersion": "handoff-pack/2", "limits": ["本示例只演示字段形态，不代表任何真实路线的承诺。", "外部链路负责 feature-x；本工具只做 app 白名单转写。"] },
  "tiebreak": null,
  "scores": { "source-translate": 4, "recompile-flutter": 3 },
  "evidence": [
    { "type": "platformImportCount", "value": 15942, "ref": "out/verify/results.json:13" },
    { "type": "apkFingerprint", "value": "libflutter.so", "ref": "out/verify/report.md:13" }
  ],
  "notes": "external 与 residual 共存、且存在 blocked 模块；本输入总退出码为 5。"
}
```

### 2.6 实测锚点（数字带分子与来源，R8）

- legado platform imports **15,942**（results.json:13）；report.md:6 另记 app/src 单算 **15,915**、androidx.compose **11,761**。
- B 档占 **80.3%**，即 **12,680 / 15,798** 行（REPORT.md:13、:15）；不是估计值，分子分母都在报告里。
- 真实样本 4/4 单命中；9 个含源码样本中仅 hybrid_android_src 多命中（source 2 vs arkweb 2，report.md:32）。
- 置信度机械规则：high = 首选 ≥4 且分差 ≥3；medium = 首选 ≥3 且分差 ≥2；其余 low（report.md:40）。
- **363 槽 / 15,798 行**是转写任务包规模（REPORT.md:15），不是 verdict 字段。

## 3. 不变约束

1. `schemaVersion` 固定 `"stack-verdict/3"`；major 语义不可改。版本号变更须同步 §2.1 与 §2.5 示例。
2. **命名已定稿**：`projectRoute` 为对象 `{route, confidence, ambiguous, requiresHuman}`；模块层键为 `moduleRoutes[].route`（不得写 `routeId`）；转写白名单为 `residual.modules` / `residual.members`。
3. **`moduleRoutes` 永远非空**（R3）：每个 in-scope 模块一条，route 允许 null；空数组即契约失败。唯一例外是 §2.3 第 7 条的「作用域无法解析」：此时 `moduleRoutes=[]` 且 `projectRoute.route=null`、`requiresHuman=true`、reason 为「android 作用域为空」，其它情形空数组仍判失败。
4. `blockers` 键永远存在（可空数组）；每项必须是 `{module, route:"cannot-recover", reason}`；非空时命令行必须打印其内容，不得只写「有阻塞」。`blockers` 与 `residual` 可同时非空。
5. §2.3 的逐层蕴含式永远成立；项目层 null ⇒ 模块层全 null。
6. `cannot-recover` 不等于 null，`route=null` 也不等于 cannot-recover；两者不得互相替代。
7. **6 的收窄不可放宽**：只有「无 external 且无任何可执行部分」才能返回 6；部分可做必须是 0 + `blockers`。
8. `residual` 三键永远存在；不得改名为 `whitelist`、`transcribe` 等。
9. `handoffPack` 与 `residual` 不互斥；`blockers` 与两者也不互斥。
10. `ambiguous.candidates` 不得被压缩成单一结论；空 candidates 才表示无歧义。
11. `evidenceRefs` 必须能定位到 file:line 或产物路径；禁止不可复算的引用。
12. `confidence` 由判定器计算，调用方不得覆盖。
13. `selectable=false` 的路线只能出现在 `ambiguous.candidates`，不得出现在 route 字段（Lead 裁决 #8）。
14. `input` 与 `inputRef` 至少一个；两者都给时必须 contentHash 一致（C3）。
15. `stacks` 与 `scope` 永远必填，且必须与 `input`/`inputRef` 指向的 stack-input 一致（C3）。
16. `handoffPack` 非 null 时必含 `limits: string[]`（必填非空），内容与包内 `limits[].text` 逐条一致（C4）。
17. 版本规则：删/改字段、改枚举、改 §2.3/§2.4 语义 ⇒ major；只新增可选字段 ⇒ minor 并登记。

## 4. 校验方式

1. `jq -e 'has("residual") and (.residual|has("modules")) and (.residual|has("members")) and has("blockers") and (.blockers|type=="array") and (.blockers|all(has("module") and has("route") and has("reason")))' v.json`
2. `jq -e '(.moduleRoutes|length)>0 or ((.moduleRoutes|length)==0 and .projectRoute.route==null and .projectRoute.requiresHuman==true)' v.json`（R3；后半支只用于 §2.3 第 7 条「作用域无法解析」，其它情形空数组仍失败）。
3. `jq -e '([.projectRoute] + .moduleRoutes) | all(if ((.confidence=="low") or ((.ambiguous.candidates|length)>0)) then (.route==null and .requiresHuman==true) else true end)' v.json
4. `jq -e 'if .projectRoute.route==null then ([.moduleRoutes[].route]|all(.==null)) else true end' v.json
5. route 闭包：`.projectRoute.route?, .moduleRoutes[].route?` 去 null 后必须是注册表 10 个 id 的子集。
6. 模块覆盖：`moduleRoutes[].module` 集合与 `scope.modules[].name` 集合相等；多出或缺失都报错（作用域无法解析时两侧同时为空，且 verdict 必须 `route=null` + `requiresHuman=true`）。
7. 双解：`kind=="unknown"` ⇒ `projectRoute.route==null` 且 exit 2；非 unknown（`source-tree`/`apk` 均有输入证据）且全部 route=cannot-recover 且无 external ⇒ exit 6；部分可执行 ⇒ exit 0 且 `blockers` 非空时必须出现在 stdout。
8. 6 的守卫：exit 6 时，`blockers.length` 必须等于 `moduleRoutes.length`，且每项 route 均为 `cannot-recover`。
9. 回归夹具：vendored 陷阱（不得出 kmp）、hybrid 2v2（ambiguous + route null）、Flutter 指纹（recompile-flutter）、空目录（unknown + exit 2）、全 blocked（exit 6）、部分可做（exit 0 + blockers 打印）。
10. `jq -e 'has("stacks") and has("scope") and (has("input") or has("inputRef"))' v.json`（C3）。
11. `jq -e 'if .handoffPack != null then ((.handoffPack.limits|type=="array") and ((.handoffPack.limits|length)>0)) else true end' v.json`；并把每条 limit 与 handoff.json 的 `limits[].text` 逐条比对（C4）。

## 5. 已知未覆盖

1. **分数门槛来自原型**（report.md:37–40），只在 4 个真实样本 + 9 个合成夹具上验证；真实 Flutter/RN 工程与真实 APK 未验证（report.md:54a）。
2. **模块级门槛未标定**：项目级 high/medium 规则下推到模块会过严或过松；本契约只要求「每模块一条」，不规定阈值。
3. **多栈冲突策略**依赖 stack-input.md §2.5，无实测样本；候选列表生成器尚未实现。
4. **blockers 打印未实现**：契约要求非空即打印，但打印格式与位置（stdout 前几行）未定。
5. **6 的判定依赖「可执行部分」定义**：本契约以「存在 internal 路线」为可执行；若未来出现 external 之外的执行方式，需重审。
6. `evidenceRefs` 指向的 file:line 会随仓库演进漂移；目前没有自动失效检查。
7. 没有 JSON Schema 文件落地；§4 的断言需在实现时转成测试。
8. kmp 两级路线的「UI 是否也可复用」量化判据未定义（report.md:54b）。
9. 命名以本契约为准；apk2hap-cli/docs/migration-routes.md 的路线记录需改用同一对象形态（`projectRoute.route=null`；不得把整个 `projectRoute` 置 null）。
10. **`input` 内嵌与 `inputRef` 的一致性未实现**：契约要求 contentHash 一致，但当前实现只写 `inputRef`（C3）；两者并存时的产物比对需补测试。
