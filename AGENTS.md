# AGENTS.md

面向本项目 AI 协作者的最小约定：任务与门禁都走 `.agents/flow/` 台账，代码改动按任务切片提交。
本文件只写流程；架构与工具说明见 `docs/`。

## 1 项目定位

- 仓库 `apk2hap`：源码级 APK→HAP 迁移流水线，Node >= 22，零运行时依赖，无构建步骤。
- 入口分工：`apk2hap/cli/*.ts` 是命令行门面，`apk2hap/src/**` 是实现，`apk2hap/tests/*.test.ts` 是 `node --test` 套件，`apk2hap/rules/` 是规则数据，`apk2hap/cases/` 是复现案例夹具，`apk2hap/skills/` 与 `docs/` 是交付文档。
- 外部证据（`out/`、`apk2hap/cases/*/ts/`）不入库；二阶段转写产物只在本地保留。

## 2 台账

台账在 `.agents/`（已 gitignore，只留本地）：

| 目录 | 内容 |
|---|---|
| `.agents/flow/flow.json` | 流程契约（schema 2，项目名 `arkts-port`） |
| `.agents/tasks/` | 任务记录 `T-YYYYMMDDHHMMSS` |
| `.agents/decisions/` | 决策卡；阻塞决策命中暂存文件时门禁失败 |
| `.agents/gates/` | 门禁定义 |
| `.agents/flow/logs/` | 门禁运行记录 |

读写入口只有两个：`flow` CLI（`node /mnt/d/Project/project-flow/bin/flow.mjs …`）与 agent 工具 `flow_*`。
不要手写台账 JSON。

## 3 门禁

| id | 阶段 | 作用 |
|---|---|---|
| `precommit` | commit | 空白字符、决策阻塞、任务归档、描述漂移 |
| `tests` | commit | `npm test --silent -- --test-timeout=60000`（耗时以实测为准，不在文档里追写死数字） |
| `staged-files` | commit | 暂存区必须落在允许路径前缀内 |
| `session-open` | manual | 要求会话心跳活跃 |
| `release` | release | 占位：未定义发布基线标记，保持关闭 |

为什么 tests 门禁不直接写 `node --test`：

- project-flow 在 `lib/gates/records.mjs:385` 硬编码：工作区改动全为 `.md` 时，「重」步骤整步跳过，本次运行仍记 `ok=true`；而 T 卡 done 前置只看最近一次 tests 的 `ok=true`，一次空跳就能满足「刚测过」。
- 绕开方式：步骤命令不出现 `node` 与 `--test` 连写的字面量，改走 `npm test`（`package.json` 的 `scripts.test` 即 `node --test tests/`，语义不变）。
- 维护注意一：任何 `flow gate update` 或重写 steps 的路径都会把它打回，并可能把 `timeoutSeconds` 重置为 600；改完必须用 `flow gate show tests --json` 核对命令与 900。
- 维护注意二：这是绕上游硬编码的变通，不是设计；上游修好后应改回直白写法。

跑门禁：

```bash
node /mnt/d/Project/project-flow/bin/flow.mjs gate run precommit
node /mnt/d/Project/project-flow/bin/flow.mjs gate run tests
node /mnt/d/Project/project-flow/bin/flow.mjs doctor --json
```

`gate install-hook` 可把 commit 阶段门禁绑到 git pre-commit，本项目默认不装，由操作者显式开启。

## 4 提交流程

1. 先建任务：`flow task add --title <目标> --type feat|fix|docs|refactor|test|chore`，标题即目标。
2. 按文件路径切片：一个提交只动同一片（`apk2hap/src/`、`apk2hap/cli/`、`apk2hap/tests/`、`docs/`、`apk2hap/rules/`），用 pathspec 提交。
3. 提交前跑 `precommit` 与 `tests` 到绿；红了先修，不写「已知失败」。
4. 任务进入 `queued-review` 前补齐 acceptance，`task verify` 过一遍。
5. `git push` 只在操作者明确要求时执行；推不动就留本地。

## 5 禁止事项

- 不把 `.agents/`、`out/`、`.dsh-ops/` 提交进库。
- 不在同一提交里混入与任务无关的格式化或重命名。
- 不以「稍后补」为理由绕过失败门禁；绕过要走 `flow decision` 台账并写明影响面。
- 不手改门禁日志与心跳记录来制造绿色。
