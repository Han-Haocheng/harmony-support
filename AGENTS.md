# AGENTS.md

本仓 `harmony-support` 的全局约定：面向 AI 协作者与操作者，只写「怎么协作、怎么过门禁、怎么提交」。
具体架构与工具说明在 `docs/`；各子项目仓的自有约定在各自仓根的 `AGENTS.md`（如 [apk2hap-cli/AGENTS.md](apk2hap-cli/AGENTS.md)）。

## 1 项目目标

**为鸿蒙（HarmonyOS / OpenHarmony）软件开发提供支持**：把「环境与工具链、构建签名侧载、APK→HAP 迁移、映射与转写规则、平台与门禁」这几条能力线做成可执行、可验证、可复用的工具，
以「多仓 + 聚合仓」的方式组织多个独立子项目仓：代码与提交留在各仓内，容器仓只管登记、跨仓对账与文档。

根只承担三件事：目标与结构、子项目登记、跨仓对账。**具体工作在各子项目仓里完成**，根不改子仓实现、也不代跑它们的测试。

## 2 子项目仓清单

| 子项目仓 | 职责 | 入口 | 测试命令（在各自仓根执行） |
|---|---|---|---|
| `apk2hap-cli` | 源码级 APK→HAP 迁移流水线：命令门面 + 11 域实现 + 规则/适配器/模板/案例 | `bin/apk2hap.mjs`（子命令分发）、`cli/*.ts`（每个文件一个 CLI） | `node --test tests/` |
| `dsh-apk2hap` | DSH 插件适配层：把工具清单注册成 dsh-plugin，全部走进程边界 spawn，业务逻辑不在此包 | `index.js`、`dsh-plugin.json` | `node --test tests/` |

三个子项目都是**独立 git 仓**（`projects.json` 里 `tracking` 全为 `separate`）：根只登记、不跟踪它们的任何文件。测试在各自仓根自跑（如 `cd apk2hap-cli && npm test`），根没有 `test` 脚本、不代跑子项目测试；要一次跨仓跑完，用容器仓的手动聚合脚本 `node scripts/run-all-tests.mjs`。
登记真源是 [`projects.json`](projects.json)（机器可读）与 [docs/projects.md](docs/projects.md)（人读），两者名字集合必须相等，由门禁 `projects-sync` 断言。

`archlinux-install/` 只放 Arch 打包所需的 PKGBUILD 与构建/兼容脚本；AUR 工作副本与推送在 `~/build` 下进行，不在本仓操作。

## 3 台账分层

台账只留本地（已 gitignore），读写入口只有两个：`flow` CLI（`node /mnt/d/Project/project-flow/packages/cli/bin/flow.mjs …`）与 agent 工具的 `flow_*`。
**不要手写台账 JSON。**

| 台账 | 位置 | 管什么 |
|---|---|---|
| 全局台账 | 根 `.agents/`（multi 模式，项目名 `harmony-support`） | 目标能力线、子系统登记、跨子项目任务、全局门禁、创建子项目的流程 |
| 子项目台账 | 各子项目仓内 `.agents/`（如 `apk2hap-cli/.agents/`） | 该仓自己的任务、门禁与决策；随仓走，根不代管 |

分工：根台账排「做什么、先做谁、跨仓怎么切」；子项目台账排「本仓内部怎么落地」。跨仓改动在容器仓建卡，落地在各自子仓建子卡。

## 4 门禁

| id | 阶段 | 跑什么 | 作用 |
|---|---|---|---|
| `precommit` | commit | `git diff --cached --check` + `flow check decisions` / `task archive` / `check description` / 卡片格式 + `self-check`（假绿自检）+ `float-contract` 表新鲜度 | 空白字符、阻塞决策、任务归档、描述漂移、两类假绿 |
| `staged-files` | commit | `flow check staged --allow …` | 暂存区只能落在容器仓的管理面路径（`docs`、`scripts`、`projects.json`、根级管理文件）；子项目仓各自提交，不混进根 |
| `projects-sync` | commit | `node scripts/check-projects.mjs` | 登记 ↔ git 索引/忽略规则 ↔ 子仓 origin ↔ `docs/projects.md` 四方一致 |
| `session-open` | manual | 会话心跳检查 | 开工前确认会话在岗 |
| `release` | release | 占位（未定义发布基线标记，保持关闭） | 发布门禁预留 |
| `tests-fast` | manual | `node apk2hap-cli/scripts/tests-fast.mjs --run` | 作用域测试，**仅内循环**：命中 fixtures/cases/templates/scripts/bin/package.json 自动升级全量；不构成「已验」 |
| `semantic-scan` | manual | `node apk2hap-cli/scripts/semantic-scan.mjs --root … --json` | 上游风险调用点清单（6 类），审计用，不进提交判据 |
| `pack-install` | manual | `node apk2hap-cli/scripts/pack-install-check.mjs` | 安装形态自检：pack → 装临时前缀 → 断言 `--list` 条目与源码树一致、三个 `--help` rc=0、描述不退化、真实 case 两阶段 PASS、产物与日志落 cwd、安装目录不被写脏 |

**容器仓不跑子项目测试**：`tests` 门禁已从容器仓台账删除，测试归各子项目仓自己跑；跨仓汇总用 `node scripts/run-all-tests.mjs`（手动）。

常用命令：

```bash
node /mnt/d/Project/project-flow/packages/cli/bin/flow.mjs gate run precommit
node /mnt/d/Project/project-flow/packages/cli/bin/flow.mjs gate run projects-sync
node /mnt/d/Project/project-flow/packages/cli/bin/flow.mjs status --json | head -5
```

自检脚本：

```bash
node scripts/check-projects.mjs            # 人读清单，0 通过 / 1 断言失败 / 2 用法或配置错误
node scripts/check-projects.mjs --json     # 机器输出
node scripts/check-projects.mjs --self-test # 自证：11 个夹具（多/少一个、忽略失效、索引为空、缺 .git、根跟踪、remote 非法、remote 不一致、无 origin、git@ 等价）
```

`gate install-hook` 可把 commit 阶段门禁绑到 git pre-commit；本仓默认不装，由操作者显式开启。

## 5 提交流程

1. **先建卡**：`flow task add --title <目标> --type feat|fix|docs|refactor|test|chore`，标题即目标；跨仓改动在根台账建卡。
2. **按片提交**：一个提交只动同一片（`docs/`、`scripts/`、`projects.json`、根级管理文件），用 pathspec 提交，不混装；子项目改动在它自己的仓里提交，不进容器仓。
3. **门禁绿**：提交前跑 `precommit`、`projects-sync`；红了先修，不写「已知失败」。
4. **改了登记就重跑**：动 `projects.json`、`docs/projects.md` 或新增/改名子项目仓后，必须重跑 `projects-sync`。
5. **验收留痕**：卡进 `queued-review` 前补齐可执行 acceptance（`cmd:` / `gate:` 条目），`flow task verify <id>` 过一遍。
6. **推送**：`git push` 只在操作者明确说「推送」时执行；推不动就留在本地等，不重试、不绕行。

## 6 禁止事项

- 不把 `.agents/`、`out/`、`.dsh-ops/`、`.migration/`、`archlinux-install/` 提交进库（`archlinux-install/` 是独立仓，根不跟踪它的文件）。
- 不在同一提交里混入与任务无关的格式化、重命名或跨仓改动。
- 不以「稍后补」绕过失败门禁；确需绕过要走 `flow decision` 台账并写明影响面。
- 不手改门禁日志、心跳记录或台账 JSON 来制造绿色。
- 不在根门禁里直接改子项目门禁定义（各自台账归各自工作区）。
