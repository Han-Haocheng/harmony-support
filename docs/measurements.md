# 口径台账 / Measurement ledger

- 同一批脚本在 `closure-bookhelp` 子集与 legado main 全量上，行数差约 32 倍（子集 18,459 行；全量 409,592 行，scope 收敛后 406,535 行），auto 比例差约 54 个百分点（67.6% vs 13.0%）；脱离输入范围直接引用，会得出相反结论。
- 本台账逐个登记指标值、输入范围、采集日期、可复核出处与取代关系；已有文档中的历史数字一律不改写。
- 引用任何数字必须带输入范围；未标范围的引用视为无效。
- 出处列中的 `out/real/*.json` 为本地证据（`out/` 已 gitignore，不入库）；每条均附复现命令，可在同一输入上重跑得到相同数值。仓库内文档引用这些数字时，请连同输入范围一起引用。
- 状态口径：`当前`＝尚无更新测量；`已被取代（新值见同族上行）`＝同指标已有更新值，见本表上方同指标行；`来源未确认`＝给不出可复核出处。

| 指标 | 值 | 输入范围 | 采集日期 | 出处（命令/文件） | 状态 |
|---|---|---|---|---|---|
| files | 2,157 | legado main 分支全量（detect+analyze；analyze 尚未修 scope） | 2026-11-22 | `out/real/legado-main-port-analyze.json`（`"files": 2157`）；命令 `node cli/port.ts --root /mnt/d/Project/legado-with-MD3`（detect+analyze） | 当前 |
| totalLoc | 409,592 | 同上 | 2026-11-22 | 同文件（`"totalLoc": 409592`） | 当前 |
| autoConvertiblePct | 13.0 | 同上 | 2026-11-22 | 同文件（`"autoConvertiblePct": 13`） | 当前 |
| files | 2,123 | legado main 分支全量（analyze scope 修复后；scope = app + modules/book + modules/rhino + baselineProfile） | 2026-11-22 | `out/gate/scope.json`（`analyzeScope`；摘要 `13.1%（2123 文件 / 406535 行）`） | 当前 |
| totalLoc | 406,535 | 同上 | 2026-11-22 | `out/gate/scope.json`（`"totalLoc": 406535`） | 当前 |
| autoConvertiblePct | 13.1 | 同上 | 2026-11-22 | `out/gate/scope.json`（`"autoConvertiblePct": 13.1`） | 当前 |
| files | 2,090 | legado main 分支全量（residual 口径；仅 app + modules/book） | 2026-11-22 | `out/gate/scope.json`（`analyzeScopeResidual`） | 当前 |
| totalLoc | 403,626 | 同上 | 2026-11-22 | 同上（`"totalLoc": 403626`） | 当前 |
| autoConvertiblePct | 12.7 | 同上 | 2026-11-22 | 同上（`"autoConvertiblePct": 12.7`） | 当前 |
| files | 2,729 | harmony/kmp 工作树（含 `harmony/` 移植产物 526 文件）；新值：2,123（见上，scope 修复后） | 未记入文档 | `out/real/legado-port-analyze.json`（`"files": 2729`）；复现 `node cli/port.ts --src /mnt/d/Project/legado-with-MD3 --stages analyze --json`（当时工作树在 harmony/kmp 分支） | 已被取代（scope 修复后不复现；修复后同命令得 2,123/406,535/13.1%） |
| totalLoc | 589,130 | harmony/kmp 工作树（含 `harmony/` 移植产物 526 文件）；新值：406,535（见上，scope 修复后） | 未记入文档 | 同文件（`"totalLoc": 589130`）；复现同上 | 已被取代（scope 修复后不复现；修复后同命令得 2,123/406,535/13.1%） |
| autoConvertiblePct | 36.3 | harmony/kmp 工作树（含 `harmony/` 移植产物 526 文件）；新值：13.1（见上，scope 修复后） | 未记入文档 | 同文件（`"autoConvertiblePct": 36.3`）；复现同上 | 已被取代（scope 修复后不复现；修复后同命令得 2,123/406,535/13.1%） |
| files | 2,108 | legado 全仓（`--root legado-with-MD3`，旧测量）；新值：2,157 / 409,592 / 13.0（见上方 main 全量族） | 2026-11-10（manual-reduction 审计日期） | `docs/review-report.md:157`；`docs/manual-reduction.md:28`；命令见 `docs/review-report.md:42` | 已被取代（新值见同族上行） |
| totalLoc | 404,343 | legado 全仓（`--root legado-with-MD3`，旧测量）；新值：409,592（见上） | 同上 | 同上；`README.md:91`、`docs/cases.md:39` | 已被取代（新值见同族上行） |
| autoConvertiblePct | 13.1 | legado 全仓（`--root legado-with-MD3`，旧测量）；新值：13.0（见上） | 2026-11-10（manual-reduction 审计日期） | `docs/review-report.md:43`（命令输出注释） | 已被取代（新值见同族上行） |
| files | 185 | closure-bookhelp 子集；新值：2,157（见上） | 2026-11-11（review-report B-16/B-20/B-21 复核时间） | `out/real/legado-subset-analyze.json`（`"files": 185`）；复现 `node cli/port.ts --src /mnt/d/Project/legado-with-MD3/.refs/closure-bookhelp --stages analyze --json` | 已被取代（新值见同族上行） |
| 闭包行数 | 18,459 | closure-bookhelp 子集；新值：409,592（见上） | 2026-11-11 | `out/real/legado-subset-analyze.json`（`"totalLoc": 18459`）；复现 `node cli/port.ts --src /mnt/d/Project/legado-with-MD3/.refs/closure-bookhelp --stages analyze --json` | 已被取代（新值见同族上行） |
| autoConvertiblePct | 67.6 | closure-bookhelp 子集；新值：13.0（见上） | 未记入文档 | `out/real/legado-subset-analyze.json`（`"autoConvertiblePct": 67.6`）；复现同上 | 已被取代（新值见同族上行） |
| symbols | 403 | closure-bookhelp 子集；symbols 未在 main 全量复测，该子集族整体已被上方 main 全量取代 | 2026-11-11（review-report B-16/B-20/B-21 复核时间） | `docs/review-report.md:2415`（`symbols403`）；`docs/agent-slot-reduction.md:9` | 已被取代（新值见同族上行） |
| risks | 1,631 | closure-bookhelp 子集；risks 未在 main 全量复测，该子集族整体已被上方 main 全量取代 | 同上 | `docs/review-report.md:2415`（`risks1631`）；`docs/agent-slot-reduction.md:35` | 已被取代（新值见同族上行） |
| platform imports | 15,958 | legado main 全量（detect-stack 实测；deny 集不含 out/dist，较旧值多 16 条） | 2026-11-22 | `out/real/legado-detect.json`（`platformImportCount`）；复现 `node cli/detect-stack.ts --root /mnt/d/Project/legado-with-MD3 --json` | 当前 |
| platform imports | 15,942 | legado（旧测量，范围未记入文档）；新值：15,958（见上） | 未记入文档 | `docs/contracts/stack-verdict.md:87`、`:136`（原引 `results.json:13`，该文件未入库） | 已被取代（新值见同族上行） |
| A 档行数 | 588 | closure-bookhelp 子集（363 槽 / 15,798 行；V1 机械化率测量） | 未记入文档 | `out/verify/REPORT.md:11`；判定脚本 `out/verify/20-classify.mjs` | 当前 |
| A 档行占比 | 3.7% | 同上 | 未记入文档 | `out/verify/REPORT.md:11` | 当前 |
| B 档行数 | 12,680 | 同上 | 未记入文档 | `out/verify/REPORT.md:13` | 当前 |
| B 档行占比 | 80.3% | 同上 | 未记入文档 | `out/verify/REPORT.md:13` | 当前 |
| scannedFiles | 2,584 | legado 全树扫描（`extract-closure --root legado-with-MD3`） | 未记入文档 | 来源未确认：`docs/review-report.md:831` 命令注释；该值是全树扫描计数，与 185 子集和今日 main 两组数均不符；另 `out/real/legado-detect.json` 有同值指标 `kotlinFilesInScope: 2584`，疑为同一计数（未验证） | 来源未确认 |
| autoConvertiblePct | 36.4 | lx-music-rev 单仓（与 legado 无关） | 未记入文档 | `docs/js-ts-scale-candidates.md:38`、`:108` | 当前（与 legado 无关） |
