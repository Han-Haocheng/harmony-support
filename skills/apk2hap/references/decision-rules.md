# 判定与门线细则

适用范围：判断「能不能自动转、要不要继续、门禁是否通过」时先读本文件；命令参数见 [commands.md](commands.md)，分层契约见 [docs/modules.md](../../docs/modules.md)。

## 15% 门线（单位与输入范围）
以下三条为本项目裁决口径，术语不可改写（既定口径）。
- **单位是代码行**：门线比 `autoConvertiblePct`，分母是 `totalLoc`（参与统计的总行数），不是文件数；文件级与行级会得出相反结论，禁止用文件比例替代。
- **输入必须收敛**：分母必须是 detect-stack scope 收敛后的结果，即 `port --stages analyze` 或 `analyze-coupling --scoped`（同源，内部把 `scope.modules` / `scope.excluded` 落到 `--include` / `--exclude`）；未带 scope 的独立 `analyze-coupling` 不作为门线依据。
- **冲突以 port 为准**：两个命令跨门线给出相反结论时，以 `port` 的闸门口径为准（已内置 scope 与 fail-closed），并把差异记进报告，不自行挑更好看的数字。

## 退出码
- 0 可继续；1 执行/产物写入失败；2 判不了（route=null / candidates 非空）；5 有 external 路线；6 无 external 且全部不可迁移。
- 优先级 **2>1>5>0>6**；5 先于 6；6 的前提是无 external；SKIP 不算通过，`report.pass` 要求无 FAIL、无 SKIP、至少一个 PASS/WARN。
- **0 不等于无阻塞**：部分模块 blocked 仍取 0，必须读 `blockers` 与 `out/logs/stack/verdict.json`，逐条登记并交代后续处置；5/6 的 blockers 也必须人工可见（`docs/contracts/gate-exit-codes.md` §2.3）。
- 2：补 `--src` / `--stack-input` 或人工确认候选路线；打印含 requiresHuman 与 candidates，不得绕过。
- 5：按打印的 route 与 handoff 包路径交接，执行前读完 `handoff.json` 全部 limits（port 摘要只打印前 3 条，见 `docs/contracts/handoff-pack.md` §2.4）；不要在 `port` 里硬转。
- 6：明确终止，不写代码、不试图绕过。
- `--skip-stack-gate` 仅调试（stderr 与摘要提示已跳过），常规流程不得使用。

## 映射与槽位
- 映射命中 ≠ 自动完成：`kind` / `automation` 只决定 mapped / manual。
- `kind=none` 与 `manual-only` 都归 manual；`architecture` 保留人工槽；它们都不是 `blocked`。
- `blocked` 只来自闭包里的 blocked 文件/槽（JNI、动态反射、平台耦合文件、测试源集）。
- `residual`（栈判定白名单模块）≠ `residuals`（adapt 残留文件），按各自报告上下文读。

## golden 与 UI
- 无 golden 不采信；已有 golden 重跑临时 `--out` 比 sha256，不一致视为失效、重产。`gen-golden` exit 4 = 缺 harness；exit 3 = 两次输出不同。
- UI 先组件后模板；模板只给页面骨架与调用点，不生成组件内部实现；先套模板会把组件调用内联进骨架、返工放大。
- L6b 编译/可达全绿不能反推 L6a 等价；行为等价只由 fidelity 100% 且无 MISSING 证明。
