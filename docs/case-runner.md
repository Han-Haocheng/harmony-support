# 通用 case runner 契约与迁移设计（task-46）

[文档索引](README.md)

> **状态：契约已实现（task-49：apk2hap-cli/cli/case.ts + 3 个 case.json + apk2hap-cli/tests/case.test.ts 14/14）。** 本文档保留 task-46 的设计决策与迁移表；实现差异见 task-49 回报。
> 目标：用统一入口 `apk2hap-cli/cli/case.ts` + 每个 case 一份 `case.json` 清单，把 `apk2hap-cli/cases/legado`、`apk2hap-cli/cases/js-ts`、`apk2hap-cli/cases/js-ts-yoga` 的「怎么跑、跑什么、期望什么」收敛到一处；**断言不复制**——门禁结论仍由现有 CLI / case 自带 run 脚本给出。
> 现状：`apk2hap-cli/cli/case.ts` 已落盘（task-49）；三个 case 由 `case.json` 统一（见 §4）；§1 的早期三种复跑方式仅作背景。

## 0. 结论

- 采用「**双模式**」：`mode=stages`（清单里逐 stage 调现有 CLI）与 `mode=runner`（整案委托 case 自带 `run.mjs` 或 `acceptance.mjs`，统一参数/报告）。
- 建议：**legado = stages**（链路异构、且已有 `acceptance.mjs` 做发布回归）；**js-ts、js-ts-yoga = runner**（两者都已有带 `--stage g1..g4` 的 `run.mjs`）。
- 不复制断言：`case.json` 只声明「命令、前置、可选性、报告路径」，**不重新实现阈值比较**；stage 的 PASS/FAIL 以被调工具退出码 + 其 JSON 报告为准，case.ts 只做聚合与统一输出。
- 统一报告 schema 沿用 `port.ts` 的形状（`{stages, pass, counts, requested, stoppedEarly, remaining}`），便于 CI 与 `--json` 消费。
- 落地顺序：先写 3 份 `case.json`（零代码可评审）→ 实现 stages 模式 → 实现 runner 模式 → 把 `apk2hap-cli/scripts/acceptance.mjs` 保留为 legado 的发布级回归（case.ts 的 runner/stage 调用它，不取代它）。

## 1. 现状盘点（可复跑）

| 入口 | 当前能力 | 关键参数/输出 |
|---|---|---|
| `apk2hap-cli/cases/legado` | 无 `run.mjs`；`stage-case.mjs` 备外部证据 → `replay.ts` 重放 → `verify-fidelity`；ArkTS 侧由 `acceptance.mjs` 覆盖 | golden 38,826 B / 62 页；closure 22 模块 / 2,898 行；adapt 汇总 43/41/9/9/7；probe 口径 45 模块 / 9 诊断（8 硬 + 1 WARN）或参考 0 |
| `apk2hap-cli/cases/js-ts` | `run.mjs --stage all 或 g1..g4 [--json] [--update] [--sdk] [--hvigor]` | G1 2 scenarios / 7 items、golden 297 B sha `088634ad…`；G2 7/7、2/2；G3 verbatim 46 模块 / 1 ERROR → 修复 0/0；G4 changes 0、diff 0 |
| `apk2hap-cli/cases/js-ts-yoga` | `run.mjs --stage all 或 g1..g4 [--json] [--update] [--restage] [--no-fix] [--g3-record] [--sdk] [--hvigor]` | G1 4 scenarios / 44 items、golden 1,662 B sha `5a6d67ac…`；G2 44/44、4/4；G3 136→0（47 模块）；G4 residual 19、diff 0 |
| `apk2hap-cli/scripts/acceptance.mjs` | legado 发布级回归，阶段 `stage/golden/replay/adapt/arkts-gate` | `--refs/--sdk/--hvigor/--out/--json/--skip-build/--keep`；`<out>/acceptance.json`；exit 0 = 全 PASS（SKIP 不算失败）/1 FAIL/2 用法 |
| `apk2hap-cli/cli/port.ts` | ArkTS 工程阶段机：`analyze/adapt/diff/fidelity/lint/reach/build[/device]` | 报告 `out/port-report.json` = `{stages[{name,status,exitCode,durationMs,summary,logPath,metrics}], pass, counts{pass,warn,fail,skip}, requested, stoppedEarly, remaining}`；exit 0 = 无 FAIL 且无 SKIP；1 = 任一 FAIL/SKIP；2 = 用法 |
| `apk2hap-cli/scripts/stage-case.mjs` | legado 外部证据 staging + sha256 校验 | `--refs/--case/--dest/--check/--json`；JSON `{ok,files,loc,dest,source,mismatches[]}`；exit 0/1/2 |

> 结论：三个 case 已各自能跑；缺的是**统一入口 + 统一报告 + 统一前置/SKIP 语义**，不是再写一套门禁。

## 2. `apk2hap-cli/cli/case.ts` CLI 契约

```bash
node cli/case.ts --case <id|dir> [--stage all|<name>[,<name>...]]
                 [--list] [--json] [--report <path.json>] [--update]
                 [--refs <dir>] [--sdk <p>] [--hvigor <p>] [--device <ip:port>]
                 [--continue] [--timeout <ms>] [--case-arg <arg>]...
```

| 参数 | 语义 |
|---|---|
| `--case <id 或 dir>` | case id 或目录。解析顺序：**绝对路径 → `--cases-dir`/`$APK2HAP_CASES_DIR` → `<cwd>/cases/<v>` → `<cwd>/<v>` → 工具自带 `codeRoot/cases/<v>`**；命中最后一项时 stderr 明示并报 `casesSource="codeRoot"` |
| `--stage <list>` | 默认 `all`；按清单顺序执行子集；名字大小写不敏感，未知 stage → exit 2 |
| `--list` | 列出发现到的 case（id / mode / stages / 是否就绪），不执行；可配 `--json` |
| `--json` | stdout 只输出统一报告 JSON（与 `--report` 内容一致）；日志仍落盘 |
| `--report <path>` | 报告路径，默认 `out/case-report.json` |
| `--update` | 透传给 case 的 runner（仅当清单声明 `runner.updateFlag`）；legado 无更新语义 → exit 2 并提示 |
| `--refs <dir>` | 外部证据根；优先于 `ARKTS_PORT_CASE_REFS` 与清单默认值 |
| `--sdk` / `--hvigor` | 透传；缺省读 `OHOS_BASE_SDK_HOME` / `HVIGOR_HOME`（与 port/build-hap 一致） |
| `--device <ip:port>` | 仅当清单包含 device 类 stage 时生效（预留；当前三 case 不消费；提供但无用 → WARN） |
| `--continue` | FAIL 后继续跑剩余 stage（默认 FAIL 即停）；不改变 SKIP 语义 |
| `--timeout <ms>` | 单 stage 超时（默认 0 = 不超时），超时记 FAIL |
| `--case-arg <arg>` | 透传给 runner 的额外参数（可重复；仅 runner 模式；stages 模式忽略并 WARN）；用于 `--no-fix`/`--restage` 等 case 私有开关 |

**退出码**：

| code | 含义 |
|---|---|
| 0 | 请求的 stage 全 PASS/WARN；SKIP 仅出现在清单 `optional:true` 的 stage |
| 1 | 任一 stage FAIL（含超时、spawn 失败、报告期望不符） |
| 2 | 用法错误 / 清单不存在/非法 / 未知 case 或 stage / `--update` 不被支持 |
| 3 | 无 FAIL，但至少一个**非 optional** stage 因外部前置缺失 SKIP（refs/SDK/hvigor/device 等）→ 「案例不可跑」，不是回归失败 |

**SKIP 语义**（与 port 的「SKIP 不算通过」区分，理由是 case 依赖外部 GPL 证据/SDK，环境缺失不等于代码坏）：

- `optional:true` 的 stage 缺前置 → SKIP，整体仍可 exit 0（如 legado 的 `arkts-gate` 缺 SDK、device stage 无设备）。
- 非 optional stage 缺前置 → SKIP，最终 exit 3（如 legado 缺 `.refs`、js-ts-yoga 缺上游 dsh-TUI）。
- FAIL（命令非 0 且非声明为 SKIP 的退出码）永远 exit 1；`--continue` 只影响是否继续执行。
- 每个 SKIP 必须在报告里带 `reason`（缺什么、怎么补）。

### 2.1 语料来源与版本（2026-11-28 起）

外部工程用自家语料时，不必再造「假 code root」；`case.json` 里形如 `cases/<id>/…` 的路径按**命中语料根**解析。

| 项 | 契约 |
|---|---|
| `--case` 解析顺序 | 绝对路径 → `--cases-dir`/`APK2HAP_CASES_DIR` → `<cwd>/cases/<v>` → `<cwd>/<v>` → 工具自带 `codeRoot/cases/<v>` |
| 报告字段 | `--json` 顶层新增 `casesSource`（`explicit|cases-dir|cwd|codeRoot`）与 `caseDir`（绝对路径）——**门禁应断言 `casesSource` 不是 `codeRoot`**，否则可能在跑工具自带同名 case |
| 兜底提示 | 命中 `codeRoot` 时 stderr 打一行「工具自带语料 + 实际路径」；不会静默换源 |
| 未知 case | 报错列出**全部**尝试过的候选路径（按上面的顺序），并提示 `--list` / `--cases-dir` |
| `--cases-dir <dir>` | 覆盖语料根；`case --list --cases-dir <dir> --json` 可列外部语料，条目带 `dir` 绝对路径 |
| `--version` | 两行：`apk2hap-cli <ver> (<路径>)` + `build <gitSha>`（源码树直跑为 `build source（未构建）`；构建时工作树有改动会附「（工作树有改动）」） |

| stage argv 内 `cases/`` 前缀的相对项 | 按 `<casesDir>/<rest>`` → `<codeRoot>/<item>`` 取第一个存在者（`casesDir`` = `--cases-dir``/`$APK2HAP_CASES_DIR``，否则 `dirname(caseDir)``）；都不存在 → 该 stage FAIL（`exitCode:null``，不 spawn），日志列 cwd / --case 目录 / casesDir / codeRoot 四候选 |
| `--version`` / 环境错误 | `APK2HAP_CODE_ROOT`` 等配置错误 → stderr 一行完整原因（含「已尝试」清单）+ **exit 2**，不再 rc=1 空输出 |
| FAIL 摘要 | summary 追加「stderr 末 3 行」与「日志绝对路径」，总长 ≤200，超长先截 stderr 再截路径 |
产物与日志基准：**只读数据**（rules/templates/cases/adapters/skills）随代码包；**运行产物与日志**落调用者 cwd（stages 与 runner 两种模式一致）。
## 3. `case.json` schema（JSON，放在 `apk2hap-cli/cases/<id>/case.json`）

```json
{
  "schemaVersion": 1,
  "id": "js-ts-yoga",
  "title": "yoga-layout js-ts 规模化案例",
  "lang": "js-ts",
  "mode": "runner",
  "upstream": {
    "paths": ["/mnt/d/Project/dsh-TUI/src/native-ts/yoga-layout/"],
    "license": "MIT",
    "inRepo": false,
    "note": "上游外部依赖；缺失时 SKIP（exit 3）"
  },
  "external": {
    "refsEnv": "ARKTS_PORT_CASE_REFS",
    "refsDefault": "/mnt/d/Project/legado-with-MD3/.refs"
  },
  "defaults": {
    "sdkEnv": "OHOS_BASE_SDK_HOME",
    "hvigorEnv": "HVIGOR_HOME",
    "deviceEnv": "ARKTS_PORT_DEVICE"
  },
  "runner": {
    "cmd": ["node", "cases/js-ts-yoga/run.mjs"],
    "jsonFlag": "--json",
    "stageFlag": "--stage",
    "updateFlag": "--update",
    "stages": ["g1", "g2", "g3", "g4"],
    "passthrough": ["--sdk", "--hvigor", "--no-fix", "--g3-record", "--restage"],
    "evidence": "out/js-ts-yoga/evidence.json"
  },
  "expected": {
    "goldenSha256": "5a6d67ac7364d47b660efda0f0dabf8364e69903e5471d22f41505a42c1a59ea",
    "scenarios": 4,
    "items": 44,
    "note": "仅用于 --list/人读摘要；断言以 run.mjs 退出码与 evidence 的 pass 为准"
  }
}
```

stages 模式的清单片段（`mode=stages`）：

```json
{
  "schemaVersion": 1,
  "id": "legado",
  "mode": "stages",
  "stages": [
    {
      "name": "stage",
      "title": "外部证据就位",
      "argv": ["node", "scripts/stage-case.mjs", "--refs", "${refs}", "--case", "cases/legado", "--json"],
      "optional": false,
      "report": "out/case/legado/stage.json",
      "expect": { "exit": 0, "report": { "files": 22, "loc": 4925 } }
    },
    {
      "name": "replay",
      "title": "重放 62 页",
      "argv": ["node", "cases/legado/replay.ts"],
      "stdoutFile": "out/case/legado/actual.json"
    },
    {
      "name": "fidelity",
      "title": "保真 100%",
      "argv": ["node", "cli/verify-fidelity.ts", "--golden", "cases/legado/golden.json",
               "--actual", "out/case/legado/actual.json", "--json"],
      "optional": false
    }
  ]
}
```

**字段规则**：

| 字段 | 必填 | 说明 |
|---|---|---|
| `schemaVersion` | 是 | 当前 1；未知版本 exit 2 |
| `id` / `title` / `lang` | 是 | id 唯一（=目录名），title 供 `--list` |
| `mode` | 是 | `stages` 或 `runner` |
| `upstream.paths` / `license` / `inRepo` | 是 | 外部依赖与「源码不入库」声明；路径缺失时按 stage 的 optional 决定 SKIP/exit 3 |
| `external.refsEnv/refsDefault` | 否 | legado/yoga 用；优先级：`--refs` > env > 默认 |
| `runner.*` | mode=runner 必填 | cmd/jsonFlag/stageFlag/updateFlag/stages/passthrough/evidence |
| `stages[]` | mode=stages 必填 | 按数组顺序执行；name 唯一 |
| `stages[].argv` | 是 | **数组**，不拼 shell；`${refs}`/`${sdk}`/`${hvigor}`/`${device}` 为替换占位符 |
| `stages[].optional` | 否 | 默认 false；见 §2 SKIP 语义 |
| `stages[].stdoutFile` | 否 | 把 stage stdout 落盘（如 replay → actual.json），不参与断言 |
| `stages[].report` / `reportPath` | 否 | 工具 JSON 报告路径（供摘要/证据引用；不重算断言） |
| `stages[].expect` | 否 | 只允许「退出码 + 工具报告已有字段」的**展示性**期望；不复制阈值。真正判定以工具退出码为准 |
| `expected` | 否 | 展示用；不参与 PASS/FAIL（避免与 run.mjs/acceptance 的断言重复） |

> 「不复制断言」的落地检查：`case.ts` 不实现 100%/0 ERROR/needs-review 0 的判断；它只信任 stage 命令退出码与 runner 的 `pass` 字段。`expected`/`expect` 仅用于人读和 `--list`，与工具报告不一致时**以工具为准**并在摘要标 WARN。

## 4. 两种模式与每个 case 的映射

### 4.1 mode=stages（清单驱动、逐 stage 调现有 CLI）

- 适用：链路异构、需要按 stage 子集调试（legado）、或新 case 还没有自带 run 脚本。
- 行为：按清单顺序 spawn；每 stage 一行 `PASS/WARN/FAIL/SKIP + 关键数字 + 日志路径`；FAIL 默认停止（`--continue` 继续）；报告聚合。
- 断言：stage 命令退出码 + 清单 `expect.exit`；不解析工具输出做二次比较（工具自己的报告字段只用于摘要）。

### 4.2 mode=runner（整案委托）

- 适用：case 自带 `run.mjs`（js-ts、js-ts-yoga）或 `acceptance.mjs`（legado 发布回归）。
- 行为：case.ts 组装参数（`--stage` 映射、`--json`、透传 `--sdk/--hvigor/--update/--case-arg`）→ 执行 → 读取 evidence JSON → 归一化为统一报告。
- 断言：**只信 runner 的 `pass` 与 `gates[].status`**；不重新解析数字。stdout 原样落盘 `out/logs/case-<id>-<stage>.log`，摘要取 `gates[].detail` 的前 N 行。

### 4.3 三个 case 的建议模式

| case | 建议模式 | 委托目标 | 参数映射 |
|---|---|---|---|
| `legado` | **stages**（+ 可选 acceptance runner-stage） | 新清单 `apk2hap-cli/cases/legado/case.json`；stage：`stage→replay→fidelity→adapt(可选)→diff(可选)→acceptance(可选)` | `--refs` → 占位符；`--sdk/--hvigor` → acceptance/port；`--update` 不支持（exit 2） |
| `js-ts` | **runner** | `node cases/js-ts/run.mjs` | `--stage g1,g2` ↔ `--stage g1 --stage g2`（或 all）；`--update`/passthrough 透传；evidence `out/js-ts/evidence.json` |
| `js-ts-yoga` | **runner** | `node cases/js-ts-yoga/run.mjs` | 同上 + `--no-fix`/`--g3-record`/`--restage` 走 `--case-arg`；evidence `out/js-ts-yoga/evidence.json` |

> legado 的 `acceptance` stage 供发布回归；日常用 stages 的 `stage/replay/fidelity` 子集即可（秒级），避免每次跑 SDK 构建。

## 5. 迁移表：stage → 命令/断言/期望数字

### 5.1 legado（mode=stages；数字全部来自现有文档/实测）

| stage | 命令（相对仓库根） | 断言（工具退出码） | 期望数字（人读/证据） |
|---|---|---|---|
| `stage` | `node scripts/stage-case.mjs --refs ${refs} --case cases/legado --json` | exit 0 | 22 文件 / 4,925 行；`mismatches=[]` |
| `golden`（可选） | `node cli/gen-golden.ts --lang jvm --src ${refs}/pag-exp/src --main ${refs}/pag-exp/src/Main.kt --out out/case/legado/golden --json` | exit 0 且 golden sha256 = `apk2hap-cli/cases/legado/golden.json` | sha `6bd4d649…`；62 页 |
| `replay` | `node cases/legado/replay.ts > out/case/legado/actual.json` | exit 0 | actual sha `a435fbf0…`（与提交一致） |
| `fidelity` | `node cli/verify-fidelity.ts --golden cases/legado/golden.json --actual out/case/legado/actual.json --json` | exit 0（100%） | 62/62 页；16/16 场景 |
| `adapt`（可选） | `node cli/adapt-arkts.ts --src ${refs}/arkts-adapt-baseline --out out/case/legado/ets --ets --json` | exit 0（`--allow-residuals` 不开） | acceptance 断言 summary 43/41/9/9/7；apk2hap-cli/cases/legado README：43 Options + 41 Patch + 9 as const + 9 对改名；残 8 硬（4 人工点）→ 0 |
| `diff`（可选） | `node cli/diff-gate.ts --before ${refs}/arkts-adapt-baseline --after out/case/legado/ets --json` | exit 0 | needs-review 0 |
| `acceptance`（可选，发布） | `node scripts/acceptance.mjs --refs ${refs} --json` | exit 0（`--skip-build` 时 arkts-gate SKIP；SKIP 不算失败） | stage 22/4,925；golden sha；replay 62/62；adapt 43/41/9/9/7；arkts-gate 45/9 或 0 |

> legado 的 refs/GPL 处理：外部证据不提交；`stage-case` 负责复制 + `--check` sha256 + `.provenance.json`；清单只传 refs 路径，不内嵌证据。

### 5.2 js-ts（mode=runner）

| stage（case.ts） | 委托 | 断言（run.mjs 的 pass/gate 状态） | 期望数字 |
|---|---|---|---|
| `g1` | `node cases/js-ts/run.mjs --stage g1 --json` | G1 PASS | stable/runs=2；2 scenarios / 7 items；golden 297 B，sha `088634ad…` |
| `g2` | `--stage g2` | G2 PASS | 100%（7/7、2/2）；actual 与 golden 逐字节相同 |
| `g3` | `--stage g3` | G3 PASS | lint 假绿 0；verbatim 46 模块 / 1 ERROR；修复后 0/0 |
| `g4` | `--stage g4` | G4 PASS | adapt changes 0；diff needs-review 0 |
| `all` | `--stage all` | 全部 PASS | 实测 exit 0，`pass:true` |

### 5.3 js-ts-yoga（mode=runner）

| stage（case.ts） | 委托 | 断言 | 期望数字 |
|---|---|---|---|
| `g1` | `node cases/js-ts-yoga/run.mjs --stage g1 --json` | G1 PASS | 4 scenarios / 44 items；golden 1,662 B sha `5a6d67ac…`；context 7,443 B/203 签名 |
| `g2` | `--stage g2` | G2 PASS | 44/44、4/4；actual 与 golden 逐字节相同 |
| `g3` | `--stage g3` | G3 PASS（默认修复层） | 136 → 0 ERROR / 0 WARN（47 模块）；`--no-fix`/`--g3-record` → 136 基线 |
| `g4` | `--stage g4` | G4 PASS | residual 19；diff needs-review 0 |
| `all` | `--stage all` | 全部 PASS | 实测 exit 0，`pass:true`（4/4 PASS） |

> js-ts/yoga 的 `stage.mjs`、`harness/*.mjs`、`replay.mjs` 由各自 `run.mjs` 编排；case.ts **不重复调用**这些内部步骤，避免双份断言。

## 6. 与 port / acceptance / stage-case 的边界

| 工具 | 职责 | 与 case.ts 的关系 |
|---|---|---|
| `apk2hap-cli/cli/port.ts` | 对**一个 ArkTS 工程**跑 analyze/adapt/diff/fidelity/lint/reach/build/device | case.ts 可在 stages 模式下把 port 当 stage（legado 的 ArkTS 侧）；case.ts 不重新实现 port 的阶段逻辑 |
| `apk2hap-cli/scripts/acceptance.mjs` | legado **发布级**硬断言（精确 sha/计数/构建） | legado 的可选 `acceptance` stage（runner-stage）；case.ts 只转发退出码与 `acceptance.json`，不复制其断言 |
| `apk2hap-cli/scripts/stage-case.mjs` | legado 外部证据 staging/校验 | legado 的 `stage` stage；case.ts 只传 `--refs/--case` |
| 各 case `run.mjs` | case 自己的 G1-G4 断言与证据 JSON | runner 模式的唯一委托目标；case.ts 只做参数/报告归一化 |
| `apk2hap-cli/cli/doctor.ts` | 环境预检 | 可选公共 stage（清单按需加，不在 case.ts 内隐式插入） |

**不越界规则**：case.ts 不包含任何「100%/0 ERROR/needs-review=0」的判断代码；出现新阈值时改对应 run.mjs/工具，而不是改 case.ts。

## 7. 统一报告 schema（`out/case-report.json`）

```json
{
  "schemaVersion": 1,
  "case": "js-ts-yoga",
  "mode": "runner",
  "requested": ["g1", "g2", "g3", "g4"],
  "stages": [
    {
      "name": "g1",
      "title": "golden 稳定",
      "status": "PASS",
      "exitCode": 0,
      "durationMs": 4120,
      "summary": "stable=true, runs=2, 4 scenarios / 44 items, sha256=5a6d67ac…",
      "metrics": { "scenarios": 4, "items": 44 },
      "logPath": "out/logs/case-js-ts-yoga-g1.log",
      "reportPath": "out/js-ts-yoga/evidence.json"
    }
  ],
  "pass": true,
  "counts": { "pass": 4, "warn": 0, "fail": 0, "skip": 0 },
  "stoppedEarly": false,
  "remaining": []
}
```

- 字段与 `port.ts` 报告对齐（`stages[].name/status/exitCode/durationMs/summary/logPath/metrics`、`pass/counts/requested/stoppedEarly/remaining`），便于 CI 复用解析器。
- runner 模式：evidence 的 `pass` 决定整体；`gates[]` 逐项映射为 stages（gate 名作 stage 名，`INFO` → WARN 或 SKIP 按清单声明）。
- `--json` 时 stdout 只有该 JSON；人类模式每 stage 一行 + 尾部汇总（同 port 风格）。

## 8. 测试计划（不写实现，验收清单）

1. **fixture manifest + fake CLI**（放 `apk2hap-cli/tests/fixtures/case-runner/`）：
   - `manifest-stages.json`：3 stages，其中 1 个 `optional`；`fake-cli.mjs` 按参数返回 exit 0/1/3 与 JSON 报告。
   - `manifest-runner.json` + `fake-run.mjs`：输出 `{case,pass,gates:[{gate,status,detail}]}`，含 PASS/FAIL/INFO 三种。
   - 用例：清单解析/校验失败 exit 2；`--list` 输出稳定；stage 顺序与子集；FAIL 即停（remaining 正确）；`--continue` 继续；optional SKIP → exit 0；非 optional SKIP → exit 3；未知 case/stage → exit 2；`--update` 不支持 → exit 2；报告 schema 快照（无时间戳/绝对路径）。
2. **runner 归一化**：fake evidence 的 `pass:false` → 整体 exit 1；`gates` 状态映射正确；`--case-arg` 透传（fake 断言收到）；stdout JSON 可 parse。
3. **3 个真实 smoke**（CI 可选/分标签）：
   - `node cli/case.ts --case js-ts --stage g1,g2 --json` → exit 0，G1/G2 数字同 §5.2（上游路径存在时）。
   - `node cli/case.ts --case js-ts-yoga --stage g1,g2,g4 --json` → exit 0（不跑 probe，秒级）；全量 `--stage all` 含 G3 probe（约 40s）。
   - `node cli/case.ts --case legado --stage stage,replay,fidelity --refs /mnt/d/Project/legado-with-MD3/.refs --json` → exit 0；缺 refs 时 exit 3（SKIP，不是 FAIL）。
   - `node cli/case.ts --list` → 三个 case 均出现，mode/stage 正确。

## 9. 风险与对策

| 风险 | 表现 | 对策 |
|---|---|---|
| **断言重复** | case.json 的 `expect` 与 run.mjs/acceptance 的阈值漂移，出现两份真相 | 清单不写阈值；`expect` 仅展示；判定统一用退出码/runner `pass`；评审规则写进 CONTRIBUTING/README |
| **SKIP vs FAIL** | 缺 refs/SDK 被当成回归失败，或反之掩盖失败 | 三态：optional SKIP→0；非 optional SKIP→3；FAIL→1；报告带 reason；与 port 的 SKIP=1 语义差异写进文档与 CI 说明 |
| **legado 复杂链** | 外部 GPL 证据、stage-case、acceptance、port 多处交叉 | legado 固定 stages 顺序；默认只跑 stage/replay/fidelity；acceptance 作为发布可选 stage；refs 只传路径不落库 |
| **跨平台路径** | Windows 反斜杠、`file://`、node 路径不一致 | 清单 argv 用数组不拼 shell；路径占位符统一 `/`；Node 用 `process.execPath`；不在清单里写 shell 重定向（用 `stdoutFile`） |
| **耗时/超时** | probe/build/acceptance 数十秒到数分钟 | `--timeout` 单 stage；CI 分标签（g1/g2 快、g3/build 慢）；默认 all 时打日志路径 |
| **清单发现** | `apk2hap-cli/cases/*/case.json` 缺失/非法导致 CI 半跑 | `--list` 显式报告 invalid；缺清单的 case 不参与 all；未知版本 exit 2 |
| **update 误用** | 开发时 `--update` 把坏 golden 同步进仓库 | 仅在 runner 支持时透传；`--update` 后提示「已写 apk2hap-cli/cases/…，需 git diff 复核」；CI 禁止 `--update` |

## 10. 落地步骤（建议）

1. Phase 0：写 `apk2hap-cli/cases/legado/case.json`、`apk2hap-cli/cases/js-ts/case.json`、`apk2hap-cli/cases/js-ts-yoga/case.json`（零代码，评审契约）。
2. Phase 1：实现 `apk2hap-cli/cli/case.ts` stages 模式 + `--list` + 报告（先让 legado 跑通 stage/replay/fidelity）。
3. Phase 2：实现 runner 模式（js-ts、js-ts-yoga），统一参数映射与报告归一化。
4. Phase 3：CI 接入 `node cli/case.ts --case all --json`（或逐 case）；`acceptance.mjs` 保留为 legado 发布回归，由 case 的 `acceptance` stage 调用。
5. 新语言（task-48）：新 case 只需 `case.json` + 一个 `run.mjs`（或复用 stages 清单），无需改 `apk2hap-cli/cli/case.ts`。
