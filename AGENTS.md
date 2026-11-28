# AGENTS.md

本仓 `harmony-support` 的全局约定：面向 AI 协作者与操作者，只写「怎么协作、怎么过门禁、怎么提交」。
具体架构与工具说明在 `docs/`；每个 workspace 包的自有约定在各自目录的 `AGENTS.md`（如 [apk2hap-cli/AGENTS.md](apk2hap-cli/AGENTS.md)）。

## 1 项目目标

**为鸿蒙（HarmonyOS / OpenHarmony）软件开发提供支持**：把「环境与工具链、构建签名侧载、APK→HAP 迁移、映射与转写规则、平台与门禁」这几条能力线做成可执行、可验证、可复用的工具，
以 npm workspace 容器仓的方式把多个包与外部项目组织在一起。

根只承担三件事：目标与结构、子项目登记、跨包门禁。**具体工作在各包工作区完成**，根不改包内实现。

## 2 workspace 包清单

| 包 | 职责 | 入口 | 测试命令（包内执行） |
|---|---|---|---|
| `apk2hap-cli` | 源码级 APK→HAP 迁移流水线：命令门面 + 11 域实现 + 规则/适配器/模板/案例 | `bin/apk2hap.mjs`（子命令分发）、`cli/*.ts`（每个文件一个 CLI） | `node --test tests/` |
| `apk2hap-plugin-kit` | 插件适配共享层：`tools-spec.json` 是工具清单的唯一真源，`src/` 提供 spawn 调用器、超时与退出码映射 | `src/index.js`、`src/spec.js`、`src/run.js` | `node --test tests/` |
| `dsh-apk2hap` | DSH 插件适配层：把工具清单注册成 dsh-plugin，全部走进程边界 spawn，业务逻辑不在此包 | `index.js`、`dsh-plugin.json` | `node --test tests/` |

根统一入口：`npm test --workspaces --if-present`（依次跑三包的 `npm test`）。
登记真源是 [`projects.json`](projects.json)（机器可读）与 [docs/projects.md](docs/projects.md)（人读），两者名字集合必须相等，由门禁 `projects-sync` 断言。

外部项目 `archlinux-install/`（deveco-linux-support 的 AUR 工作副本）只是暂存于本目录，**不属本仓**：被忽略、不提交、不改动。

## 3 台账分层

台账只留本地（已 gitignore），读写入口只有两个：`flow` CLI（`node /mnt/d/Project/project-flow/packages/cli/bin/flow.mjs …`）与 agent 工具的 `flow_*`。
**不要手写台账 JSON。**

| 台账 | 位置 | 管什么 |
|---|---|---|
| 全局台账 | 根 `.agents/`（multi 模式，项目名 `harmony-support`） | 目标能力线、子系统登记、跨子项目任务、全局门禁、创建子项目的流程 |
| 子项目台账 | 各包内 `.agents/`（如 `apk2hap-cli/.agents/`） | 该包自己的任务、门禁与决策；随包走，根不代管 |

分工：根台账排「做什么、先做谁、跨包怎么切」；子项目台账排「本包内部怎么落地」。跨包改动在根建卡，落地在各自工作区建子卡。

## 4 门禁

| id | 阶段 | 跑什么 | 作用 |
|---|---|---|---|
| `precommit` | commit | `git diff --cached --check` + `flow check decisions` / `task archive` / `check description` / 卡片格式 + `self-check`（假绿自检）+ `float-contract` 表新鲜度 | 空白字符、阻塞决策、任务归档、描述漂移、两类假绿 |
| `tests` | commit | `npm test --workspaces --if-present` | 三个包的测试全绿 |
| `staged-files` | commit | `flow check staged --allow …` | 暂存区只能落在白名单顶层路径（`docs`、`scripts`、`projects.json`、三包、根级管理文件） |
| `projects-sync` | commit | `node scripts/check-projects.mjs` | 登记 ↔ git 索引/忽略规则 ↔ `docs/projects.md` 三方一致 |
| `session-open` | manual | 会话心跳检查 | 开工前确认会话在岗 |
| `release` | release | 占位（未定义发布基线标记，保持关闭） | 发布门禁预留 |
| `tests-fast` | manual | `node apk2hap-cli/scripts/tests-fast.mjs --run` | 作用域测试，**仅内循环**：命中 fixtures/cases/templates/scripts/bin/package.json 自动升级全量；不构成「已验」 |
| `semantic-scan` | manual | `node apk2hap-cli/scripts/semantic-scan.mjs --root … --json` | 上游风险调用点清单（6 类），审计用，不进提交判据 |
| `pack-install` | manual | `node apk2hap-cli/scripts/pack-install-check.mjs` | 安装形态自检：pack → 装临时前缀 → 断言 `--list` 条目与源码树一致、三个 `--help` rc=0、描述不退化、真实 case 两阶段 PASS、产物与日志落 cwd、安装目录不被写脏 |

常用命令：

```bash
node /mnt/d/Project/project-flow/packages/cli/bin/flow.mjs gate run precommit
node /mnt/d/Project/project-flow/packages/cli/bin/flow.mjs gate run tests
node /mnt/d/Project/project-flow/packages/cli/bin/flow.mjs gate run projects-sync
node /mnt/d/Project/project-flow/packages/cli/bin/flow.mjs status --json | head -5
```

自检脚本：

```bash
node scripts/check-projects.mjs            # 人读清单，0 通过 / 1 断言失败 / 2 用法或配置错误
node scripts/check-projects.mjs --json     # 机器输出
node scripts/check-projects.mjs --self-test # 自证：多一个 / 少一个 / 忽略规则失效 / 索引为空
```

`gate install-hook` 可把 commit 阶段门禁绑到 git pre-commit；本仓默认不装，由操作者显式开启。

## 5 提交流程

1. **先建卡**：`flow task add --title <目标> --type feat|fix|docs|refactor|test|chore`，标题即目标；跨包改动在根台账建卡。
2. **按包切片**：一个提交只动同一片（`apk2hap-cli/`、`apk2hap-plugin-kit/`、`dsh-apk2hap/`、`docs/`、`scripts/`），用 pathspec 提交，不混装。
3. **门禁绿**：提交前跑 `precommit`、`tests`、`projects-sync`；红了先修，不写「已知失败」。
4. **改了登记就重跑**：动 `projects.json`、`docs/projects.md` 或新增/改名包目录后，必须重跑 `projects-sync`。
5. **验收留痕**：卡进 `queued-review` 前补齐可执行 acceptance（`cmd:` / `gate:` 条目），`flow task verify <id>` 过一遍。
6. **推送**：`git push` 只在操作者明确说「推送」时执行；推不动就留在本地等，不重试、不绕行。

## 6 禁止事项

- 不把 `.agents/`、`out/`、`.dsh-ops/`、`.migration/`、`archlinux-install/` 提交进库。
- 不在同一提交里混入与任务无关的格式化、重命名或跨包改动。
- 不以「稍后补」绕过失败门禁；确需绕过要走 `flow decision` 台账并写明影响面。
- 不手改门禁日志、心跳记录或台账 JSON 来制造绿色。
- 不在根门禁里直接改子项目门禁定义（各自台账归各自工作区）。
