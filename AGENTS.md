# AGENTS.md

`harmony-support` 聚合根仓的约定：面向 AI 协作者与操作者，只写「怎么协作、怎么过门禁、怎么提交」。
根只承担三件事——目标与结构、子项目登记、跨仓对账；**具体代码、测试与提交都在各子仓内完成**。

## 1 项目目标

**为鸿蒙（HarmonyOS / OpenHarmony）软件开发提供支持**：把「环境与工具链、构建签名侧载、APK→HAP 迁移、映射与转写规则、平台与门禁」这几条能力线做成可执行、可验证、可复用的工具。
组织方式是「多仓聚合」：根是聚合仓（**不是 npm workspace**），四个子项目各自独立成 git 仓；根只登记、跑跨仓门禁，不改它们实现、不代跑它们测试。

## 2 多仓清单

根只跟踪 44 个文件（`git ls-files | wc -l`）：`AGENTS.md`、`README.md`、`README.zh-CN.md`、`LICENSE`、`THIRD_PARTY_LICENSES`、`HANDOFF.md`、`package.json`、`projects.json`、`.gitignore`、`docs/`、`scripts/`。

| 仓 | 职责 | 远端 origin | 提交位置 |
|---|---|---|---|
| `harmony-support`（本仓 = 根） | 聚合与登记：目标、`projects.json`、`docs/`、跨仓脚本与根门禁 | https://github.com/Han-Haocheng/harmony-support.git | 本仓根 |
| `apk2hap-cli` | 源码级 APK→HAP 迁移流水线：命令门面 + `src/` 实现域 + 规则/适配器/模板/案例 | https://github.com/Han-Haocheng/apk2hap-cli.git | `apk2hap-cli/` 内 |
| `dsh-apk2hap` | DSH 插件适配层：把工具清单注册成 dsh-plugin，调用全走进程边界 spawn | https://github.com/Han-Haocheng/dsh-apk2hap.git | `dsh-apk2hap/` 内 |
| `archlinux-install` | Arch 下安装 DevEco 的 PKGBUILD 与构建/兼容脚本；AUR 工作副本与推送在 `~/build` | https://github.com/Han-Haocheng/archlinux-install.git | `archlinux-install/` 内 |
| `arkui-kit` | 设计资产：MD3 token→theme→组件三层 ArkTS HAR 模板库（`kit/` 是真源、`demo/` 是消费方），legado-harmony UI 的唯一真源 | https://github.com/Han-Haocheng/arkui-kit.git | `arkui-kit/` 内 |

四个子目录都是 `tracking: separate`：各有自己的 `.git`，根 `.gitignore` 忽略这四条路径，根索引里不得出现它们任何文件；`archlinux-install/` 只在本地暂存，仍不进根仓。
登记真源两份、名字集合必须完全相等：机器可读 [`projects.json`](projects.json) 与人读 [docs/projects.md](docs/projects.md)，由门禁 `projects-sync` 断言。
根 `package.json` 无 `workspaces`、无 `scripts`，因此**根没有聚合测试**：各子仓自测，跨仓串跑用手动脚本 `node scripts/run-all-tests.mjs`。

## 3 跨仓改动怎么切

1. **根建卡**：`flow task add --title <目标> --type …`，标题即目标，写清动哪几个仓与切分顺序。
2. **子仓各自落地**：在对应子仓建子卡 → 改文件 → 跑该仓门禁 → 在该仓 `git commit`。根不 `git add` 子仓路径（被忽略，加了也会被 `staged-files` 判红）。
3. **回根补登记与文档**：`projects.json` / `docs/projects.md` / 根 `AGENTS.md` / `README*`，然后跑 `projects-sync`。
4. **验证**：跨仓一次跑完用 `node scripts/run-all-tests.mjs`；子仓 HEAD 是否停在登记位置用 `node scripts/sync-projects.mjs` 观测。
5. **推送**：各仓分别 `git push`，且只在操作者明确说「推送」时执行。

## 4 台账分层

台账只留本地（已 gitignore），读写入口只有两个：`flow` CLI（`node /mnt/d/Project/project-flow/packages/cli/bin/flow.mjs …`）与 agent 工具的 `flow_*`。**不要手写台账 JSON。**

| 台账 | 位置 | 管什么 |
|---|---|---|
| 全局台账 | 根 `.agents/`（multi 模式，项目名 `harmony-support`） | 目标能力线、子系统登记、跨子仓任务、根门禁 |
| 子仓台账 | 各子仓内 `.agents/`（如 `apk2hap-cli/.agents/`） | 该仓自己的任务、门禁与决策；随仓走，根不代管 |

分工：根台账排「做什么、先做谁、跨仓怎么切」；子仓台账排「本仓内部怎么落地」。

## 5 门禁

根台账 9 条 project 级（`release` 关闭）+ 3 条 global；实际值以 `flow gate list` / `flow gate show <id> --json` 输出为准。

| id | 阶段 | 跑什么 |
|---|---|---|
| `precommit` | commit | 10 步：`git diff --cached --check`、`check decisions`、`task archive`、`desc build && check description`、`gate card-format --warn-only`、`gate docs-sync --warn-only`、`gate staged-scope --warn-only`、`gate decision-trailer`、`node apk2hap-cli/scripts/self-check.mjs`、`node --test apk2hap-cli/tests/float-contract.test.ts` |
| `staged-files` | commit | `flow check staged --allow …`：暂存区只能落在允许前缀内，子仓文件不进根 |
| `projects-sync` | commit | `node scripts/check-projects.mjs`：登记 ↔ 索引/忽略规则 ↔ 子仓 origin ↔ `docs/projects.md` 四方一致 |
| `pack-install` | manual | `node apk2hap-cli/scripts/pack-install-check.mjs`：安装形态自检 |
| `semantic-diff` | manual | `node apk2hap-cli/scripts/semantic-diff.mjs --class whitespace --out apk2hap-cli/out/semantic-diff` |
| `semantic-scan` | manual | `node apk2hap-cli/scripts/semantic-scan.mjs --root apk2hap-cli/cases --root apk2hap-cli/templates --json` |
| `tests-fast` | manual | `node apk2hap-cli/scripts/tests-fast.mjs --run`：作用域测试，**仅内循环**，不构成「已验」 |
| `session-open` | manual | 会话心跳检查 |
| `release` | release | 占位（未定义发布基线标记，保持关闭） |

global 三条：`global-runtime`（Node 可用）、`global-git`（Git 可用）、`global-worktree`（处于 Git 工作树内）。

**门禁口径提醒**：`staged-files` 的允许前缀是拆仓前留下的口径（含 `apk2hap-cli/…` 等子仓路径，且不含根 `AGENTS.md`/`projects.json`/`scripts`/`LICENSE`）。提交前先 `gate show staged-files --json` 核对实际值；被挡时按台账改门禁定义，不要 `--no-verify` 绕过。

常用命令（在根执行）：

```bash
node /mnt/d/Project/project-flow/packages/cli/bin/flow.mjs gate run precommit
node /mnt/d/Project/project-flow/packages/cli/bin/flow.mjs gate run projects-sync
node scripts/check-projects.mjs            # 人读清单；0 通过 / 1 断言失败 / 2 用法或配置错误
node scripts/check-projects.mjs --json     # 机器输出；--self-test 自证
node scripts/run-all-tests.mjs             # 跨仓串跑；--json / --timeout <秒> / --self-test
```

## 6 提交流程

1. **先建卡**，标题即目标；跨仓改动在根台账建卡。
2. **按片提交**：一个提交只动同一片（`docs/`、`scripts/`、`projects.json`、根级管理文件），用 pathspec 提交，不混装；子仓改动在它自己的仓里提交。
3. **门禁绿**：提交前跑 `precommit`、`staged-files`、`projects-sync`；红了先修，不写「已知失败」。
4. **改了登记就重跑**：动 `projects.json`、`docs/projects.md` 或新增/改名子仓后必须重跑 `projects-sync`。
5. **验收留痕**：卡进 `queued-review` 前补齐可执行 acceptance（`cmd:` / `gate:`），`flow task verify <id>` 过一遍。
6. **推送**：`git push` 只在操作者明确说「推送」时执行；推不动就留本地等，不重试、不绕行。

`gate install-hook` 可把 commit 阶段门禁绑到 git pre-commit；本仓默认不装，由操作者显式开启。

## 7 禁止事项

- 不把 `.agents/`、`out/`、`.dsh-ops/`、`.migration/` 提交进库；四个子仓目录根一律不跟踪。
- 不在同一提交里混入与任务无关的格式化、重命名或跨仓改动。
- 不以「稍后补」绕过失败门禁；确需绕过走 `flow decision` 台账并写明影响面。
- 不手改门禁日志、心跳记录或台账 JSON 来制造绿色。
- 不在根门禁里改子仓门禁定义（各自台账归各自仓），也不以根跑一次子仓测试替代子仓自己的门禁。
