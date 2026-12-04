# 子项目登记表 / Sub-project registry

本仓 `harmony-support` 是「为鸿蒙开发提供支持」的聚合仓：根只装目标、能力线、子项目登记与跨仓对账，
具体代码、规则、案例在四个独立 git 仓里，各自的门禁、测试与提交在各自仓内完成。

## 1 三方真源

| 真源 | 位置 | 作用 | 谁读它 |
|---|---|---|---|
| 机器可读登记 | [`projects.json`](../projects.json) | 名称、类型、路径、跟踪方式、测试命令、文档入口的唯一真源 | `scripts/check-projects.mjs`、门禁 `projects-sync` |
| 人读登记 | 本文件的 §2 登记表 | 让读者不打开 JSON 也能看到现状 | 人 |
| 磁盘事实 | `git ls-files` / `git check-ignore` / `git rev-parse --git-dir` / `git remote get-url origin` | 证明登记与仓库实际状态（含子仓远端）一致 | `scripts/check-projects.mjs` |

一致性由 `node scripts/check-projects.mjs` 断言（五件事：in-repo 在索引里、separate 自成独立仓且根不跟踪、separate 的 `remote` 合法且等于子仓 `origin`、ignored 被忽略、本表名字集合等于 `projects.json` 键集合）。
名字集合必须**完全相等**：多一个、少一个、写重复名字都会让 `projects-sync` 门禁失败。

## 2 登记表

| 名字 | 类型 | 路径 | 职责 | 入口 | 测试 | 状态 |
|---|---|---|---|---|---|---|
| `apk2hap-cli` | 独立 git 仓 · 迁移流水线（separate） | `apk2hap-cli/` | 源码级 APK→HAP 迁移流水线：命令门面、11 域实现、规则/模板/案例数据 | `bin/apk2hap.mjs`、`cli/` | `node --test tests/`（在该仓根自跑） | active |
| `archlinux-install` | 独立仓 · Arch 打包脚本（AUR 推送在 `~/build`） | `archlinux-install/` | 只保存 Arch 下安装 DevEco 所需 PKGBUILD 与构建/兼容脚本；AUR 工作副本与推送在 `~/build` 下进行，不在本仓 | `deveco-*/PKGBUILD` | 不在此登记（属该项目自身职责） | active |
| `arkui-kit` | 设计资产 · ArkTS HAR 模板库（separate 独立仓） | `arkui-kit/` | MD3 token→theme→组件三层模板库，legado-harmony UI 的唯一真源；`demo/` 为消费方 | `kit/src/main/ets`、`demo` | —（尚无测试脚手架） | active |
| `dsh-apk2hap` | 独立 git 仓 · DSH 插件（separate） | `dsh-apk2hap/` | DSH 插件适配层：把 apk2hap-cli 的 18 个工具注册成 dsh-plugin，全部走进程边界 spawn，业务逻辑不在此包 | `index.js`、`dsh-plugin.json` | `node --test tests/`（在该仓根自跑） | active；已就绪、未安装进宿主（用户 2026-11-26 决定暂不安装） |

跟踪方式三档（对应 `projects.json` 的 `tracking`）：
`in-repo` = 文件进本仓 git 索引，根直接跟踪；`separate` = 该路径自成一个独立 git 仓，根只登记、不跟踪它的任何文件，且根 `.gitignore` 必须忽略该路径；`ignored` = 外部项目，仅登记，不跟踪、不代管。当前四项全是 `separate`，其中 `arkui-kit` 的 `role` 是 `design`；`in-repo` 与 `ignored` 两档保留语义、暂无条目。

**容器仓不跑子项目测试**：根 `package.json` 不再声明成员仓、也没有 `test` 脚本，测试在各子项目仓根自跑；要一次跨仓跑完，用容器仓的手动聚合脚本 `node scripts/run-all-tests.mjs`。跨仓 HEAD 是否停在登记位置，用 `node scripts/sync-projects.mjs` 观测。

## 3 登记规矩

1. **新增子项目**：先建目录并 `git init` 成独立仓（带 `package.json`），再同时改三处——`projects.json` 加条目（`tracking: separate`）、本文件 §2 加一行、根 `.gitignore` 加忽略规则；
   名字必须与 `projects.json` 的键、与登记表第一列逐字一致（大小写与连字符都算）。
2. **外部项目**：`tracking` 写 `ignored`，并在 `.gitignore` 里保留忽略规则；忽略规则失效时 `projects-sync` 会失败。
3. **独立仓**：`tracking` 写 `separate`，目录内必须自己 `git init` 过（有自己的 `.git`），根 `.gitignore` 保留该路径的忽略规则；
   根索引里一旦出现该路径下的文件，`projects-sync` 立刻失败。`remote` 必须是 `http(s)://` 或 `git@` 形式的仓库地址，
   且与子仓 `git remote get-url origin` 的实际值一致（两种写法归一化后比对；空串、`null`、相对路径、与 origin 不一致都判红）。
4. **改名**：只改登记与目录会立刻红；改名的正确顺序是「目录改名（含其独立仓）+ `projects.json` + 本表 + 根 `.gitignore` 规则」同一提交完成。
5. **测试命令**：写可在该仓根直接执行的命令；不写「跑一次要人守」的命令，也不写依赖个人机器环境的命令。
6. **本表只写可核对的事实**：路径、命令、状态；不写计划、承诺与耗时。

## 4 相关文档

- [../AGENTS.md](../AGENTS.md)：全局约定（门禁、提交流程、禁止事项）
- [../README.md](../README.md)：仓库定位与包布局
- [README.md](README.md)：文档索引
- [project-structure.md](project-structure.md)：目录与功能层次
