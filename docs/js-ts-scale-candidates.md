# js-ts 规模化候选 + Go/No-Go（task-35）

[文档索引](README.md)

> 只分析，不写实现。审计日期：2026-11-09。扫描根：`/mnt/d/Project`（排除 `node_modules`/`dist`/`build`/`.git` 等）。
> 方法：先按项目统计 TS/JS 文件 → `analyze-coupling --lang js-ts` → 只读 top 候选的闭包与入口 → Node 26 实测 import/harness 可行性。
> 结论：**GO**。本地找到 3 个可规模化验证的纯逻辑模块（闭包 3,303 / 4,108 / 580 行），不依赖 legado modules/web。

## 0. 结论（TL;DR）

- **GO**：3 个候选都有确定性输入输出、可用 Node harness，规模是 js-ts 机制案例（139 行）的 **4-30 倍**；其中 2 个需把闭包副本里的 `.js` import 改成 `.ts`（1 处 / 4 处），1 个可直接跑。
- **落地状态**：**Top1 yoga-layout 已实现为 `apk2hap-cli/cases/js-ts-yoga`**（G1-G4 PASS；G3 由 `arkts-fix.mjs` 从 136 ERROR 修到 0 ERROR / 0 WARN；`node cases/js-ts-yoga/run.mjs --stage all` 可复跑）——选择路径已被 3.3k 行真实模块验证。剩余推荐顺序：parse-keypress（下一个规模化候选，4,108 行）→ aur-sync（最快、已有 43 条离线测试）。
- **工具面已就绪**：`extract-closure` / `pack-context` / `gen-golden` 的 js-ts 分支**已提交并可用**（提交 `cddb296`；实现位于 `apk2hap-cli/src/closure/extract-closure.ts:249`、`apk2hap-cli/src/closure/pack-context.ts:37`、`apk2hap-cli/src/golden/gen-golden.ts:33`，`apk2hap-cli/cli/` 下只是**薄 wrapper**——核能力请看 `apk2hap-cli/src/`，只 grep `apk2hap-cli/cli/` 会得到 0 命中而误判「能力不存在」）。2026-11-21 实测：`--help` 列出 js-ts；`node cli/extract-closure.ts --lang js-ts --root . --entry cli/extract-closure.ts --json` 与 `node cli/pack-context.ts --lang js-ts --closure cases/js-ts/lib --out <dir> --json` 均 exit 0，输出 `"lang": "js-ts"`。
- **许可**：dsh-TUI 与 project-flow 为 MIT；aur-sync **未声明 LICENSE**（入库/上游化前必须确认）；lx-music 的 `fft.js` 来自 indutny/fft.js（MIT 头）。
- legado `modules/web` 仍是 **no-go 于规模化**（task-23：139 行纯逻辑、4.6%）；本文件给出替代。

## 1. 扫描范围与结果

扫描命令（可复跑，大致复现 §1 表）：

```bash
for d in /mnt/d/Project/*/; do
  n=$(find "$d" -maxdepth 8 \( -name node_modules -o -name dist -o -name build -o -name .git -o -name .next -o -name coverage -o -name .venv -o -name target \) -prune \
        -o -type f \( -name '*.ts' -o -name '*.tsx' -o -name '*.mjs' -o -name '*.cjs' -o -name '*.js' -o -name '*.jsx' \) -print 2>/dev/null | wc -l)
  echo "$n $d"
done | sort -rn
```

各项目 `analyze-coupling --lang js-ts --json` 实测（2026-11-09 22:30）：

| 项目 | 文件 | 行数（analyze 口径） | 耦合 | 可自动 | 判定 |
|---|---|---|---|---|---|
| dsh-TUI | 6,271 | 748,091 | 92 文件 / 55,430 行 | 611,365 行 / **81.7%** | **Top 1/2**（纯模块在 apk2hap-cli/src/ink、apk2hap-cli/src/native-ts） |
| aur-sync | 16 | 4,456 | 2 / 1,352 | 3,104 行 / **69.7%** | **Top 3**（PKGBUILD/版本逻辑） |
| project-flow | 43 | 29,097 | 2 / 6,611 | 22,486 行 / **77.3%** | 备选（fs/状态机重，纯函数子集需筛选） |
| lx-music-desktop | 549 | 54,118 | 111 / 15,731 | 35,394 行 / 65.4% | 淘汰（Electron/DOM 为主；仅 `fft.js` 500 行纯） |
| Script/obsidian-fast-note-sync | 43 | 13,510 | 17 / 6,649 | 6,861 行 / 50.8% | 淘汰（Obsidian API 绑定） |
| lx-music-rev | 105 | 24,667 | 59 / 15,682 | 8,977 行 / 36.4% | 淘汰（Tauri/Rust + DOM） |
| Myai / AndroidStudy / Mylib 等 | — | — | — | — | 淘汰（c-cpp/py 为主，无规模化 TS 逻辑） |

> 说明：analyze 的 LOC 是 `split(换行).length`（每文件 +1），与 `wc -l` 相差「文件数」；本文件候选 LOC 均用 `wc -l`，并在 §7 标注。扫描只用于定位；结论基于逐候选闭包实测。

## 2. Top 3 候选

### 2.1 #1 dsh-TUI `apk2hap-cli/src/native-ts/yoga-layout/`（最大、最纯；✅ 已实现）

**实现状态（2026-11-10）**：已落地为 `apk2hap-cli/cases/js-ts-yoga`——`node cases/js-ts-yoga/run.mjs --stage all` 实测 **G1-G4 PASS**（4 场景/44 items、保真 100%、diff 0 needs-review）；G3 由 `arkts-fix.mjs` 把 adapt 产物从 **136 ERROR 修到 0 ERROR / 0 WARN**（probe exit 0；`--no-fix`/`--g3-record` 可复现 136 基线）。数字与命令见 `apk2hap-cli/cases/js-ts-yoga/README.md`。

- 路径：`/mnt/d/Project/dsh-TUI/src/native-ts/yoga-layout/index.ts` + `enums.ts`。
- LOC：3,104 + 199 = **3,303**（closure 实测 2 文件 / 3,303）。
- 导出：`Node`、`loadYoga`、`YOGA_INSTANCE`、`Yoga`、`Config`、`Size`、enums（`Align`/`FlexDirection`/`Justify`/`Edge`…）。
- 依赖：仅本地 `./enums.js`；无 DOM / RN / 框架 / Node 内置。
- 确定性：**是**。纯数值布局；yoga 逻辑自带像素取整，输出为整数 → 可逐值比较。
- harness 形状（需把结果拍平成标量，verify-fidelity 只比较单个字段）：
  - 输入：`[{ "scenario": "s1", "tree": { "style": { "width": 100, "height": 50 }, "children": [ { "style": { "width": 40, "height": 20 } } ] } }]`
  - 输出：`[{ "scenario": "s1", "results": [ { "case": "node0.x", "value": 0 }, { "case": "node0.w", "value": 100 }, { "case": "node1.w", "value": 40 }, ... ] }]`
  - 运行：`node cases/<case>/harness/yoga.mjs`（Node 26 直接 import `.ts`，实测）。
- 一行复跑：
  ```bash
  node cli/extract-closure.ts --root /mnt/d/Project/dsh-TUI --entry src/native-ts/yoga-layout/index.ts --lang js-ts --json --closure-mode minimal
  ```
  实测：`totals {"files":2,"loc":3303,"include":2,"coupled":0}`，`unresolved: []`。
- 实测证据：复制 2 文件 + 把 `'./enums.js'` 改成 `'./enums.ts'` 后，Node 26 跑通：root 100×50、child 40×20，**两次输出逐字节一致**；`pack-context --lang js-ts` → **7,443 B / 1,959 token**（源 104,779 B，-92.9%，签名 203）。
- 风险/许可：1 处 import 扩展名需重写（`extract-closure --out` 原样保留 `.js` 说明符，实测）；是 Meta yoga 的 **TS 移植**（上游 MIT），golden 锁「当前移植行为」，不证明与上游 C++ 逐值一致；ArkTS 限制已实测：adapt residual 19 → `arkts-fix.mjs` → probe **0/0**（详见 `apk2hap-cli/cases/js-ts-yoga/README.md` §5）。

### 2.2 #2 dsh-TUI `apk2hap-cli/src/ink/parse-keypress.ts`（终端输入解析器）

- 路径：`apk2hap-cli/src/ink/parse-keypress.ts` + `termio/{ansi,csi,tokenize}.ts`。
- LOC：3,217 + 87 + 444 + 360 = **4,108**（closure 实测 4 文件 / 4,108）。
- 导出：`parseMultipleKeypresses`、`INITIAL_STATE`、`nonAlphanumericKeys`、`KeyParseState`、`ParsedKey`/`ParsedResponse` 等。
- 依赖：`node:buffer`、`node:url` + 本地 termio 三文件；无 DOM / 框架。
- 确定性：**是**（输入 chunk 序列 → 事件数组 + 新状态；实测两次一致）。
- harness 形状：
  - 输入：`[{ "scenario": "keys", "chunks": ["a", "\u001b[A", "\u001b[13;2u"] }]`（chunk 依次传入，状态接力）。
  - 输出：`[{ "scenario": "keys", "results": [ { "case": "c0.name", "value": "a" }, { "case": "c1.name", "value": "up" }, { "case": "c2.shift", "value": true }, ... ] }]`；只序列化稳定字段（`name/sequence/ctrl/shift/meta/source`、`state.mode/incomplete/pasteBuffer`），**不要**序列化 `_tokenizer` 内部对象。
- 一行复跑：
  ```bash
  node cli/extract-closure.ts --root /mnt/d/Project/dsh-TUI --entry src/ink/parse-keypress.ts --lang js-ts --json --closure-mode minimal
  ```
  实测：4 文件 / 4,108；`unresolved: buffer,node:url`（Node 内置，可接受）。
- 实测证据：4 文件 + 4 处 `.js`→`.ts` 重写后跑通：`'a'`→a、`'\u001b[A'`→up、`'\u001b[13;2u'`→return+shift；两次输出一致；`pack-context` → **5,087 B / 1,339 token**（源 163,305 B，-96.9%，签名 133）。
- 风险：4 处 import 重写；golden 锁「当前实现」的终端协议边缘行为；控制字符需 JSON 转义；只用 Node 内置，无 node_modules 也可跑（实测）。

### 2.3 #3 aur-sync `lib/pkgbuild.mjs` + `lib/util.mjs`（最快的落地项）

- 路径：`/mnt/d/Project/aur-sync/lib/pkgbuild.mjs` + `lib/util.mjs`。
- LOC：306 + 274 = **580**（closure 实测 2 文件 / 580；工程 16 文件 / 4,456，auto 69.7%）。
- 导出：`parsePkgbuild`、`Pkgbuild`、`literalVersionWarnings`；`compareVersions`、`normalizeTag`、`isVcsPkgver`、`vcsShaFromPkgver`、`EXIT`/`ToolError` 等。
- 依赖：Node 内置（`child_process/crypto/fs/os/path`）；模块加载不联网。
- 确定性：**是**；项目自带离线测试 `apk2hap-cli/tests/unit.mjs`（PKGBUILD 偏移编辑 + 版本排序）**43/43 PASS**（实测）。
- harness 形状：
  - 输入：`[{ "scenario": "pkgbuild", "text": "pkgname=demo\npkgver=1.2.3-1\n...", "versionPairs": [["1.2.3","1.2.4"], ["1.10","1.9"]] }]`
  - 输出：解析字段（`pkgname/pkgver/pkgrel/arch…`）、`roundTripEqual`、比较结果 `-1/0/1`、`literalVersionWarnings` 数量；全部标量。
- 一行复跑：
  ```bash
  cd /mnt/d/Project/aur-sync && node tests/unit.mjs
  ```
  实测：`unit: PASS=43 FAIL=0`；另外 Node 直接 import 实测：`parsePkgbuild` 返回 `{text,fields,arrays}`，`compareVersions('1.2.3','1.2.4')=-1`、`('1.10','1.9')=1`，`normalizeTag('v1.2.3','v')='1.2.3'`；closure 2 文件/580；`pack-context` → **2,345 B / 617 token**（源 18,899 B，-87.6%）。
- 风险/许可：项目**无 LICENSE 文件/声明**（入库或对外发布前必须确认授权；fixtures 建议全部合成）；`util.mjs` 含 `spawnSync/fs` 导出，harness 只调纯函数，不触发外部命令。

## 3. 备选与淘汰

| 候选 | 数字 | 结论 |
|---|---|---|
| project-flow（MIT，Node 内置） | 43 文件 / 29,097 行；auto 77.3%；`node --test test/core.test.mjs` **123/123 PASS** | **runner-up**：无框架依赖、测试厚；但核心是 fs/状态机 + CLI，纯函数子集（`lib/checks.mjs`/`util.mjs`/`paths.mjs`/`veto.mjs`）需人工筛选；适合做「fixture 项目目录 + CLI」集成式 golden |
| lx-music-desktop `fft.js` | 500 行；无 import；上游 indutny/fft.js（MIT） | 备选：纯 FFT、确定性、零预处理；但只单文件，规模小 |
| Script/obsidian-fast-note-sync | 43 / 13,510；auto 50.8% | 淘汰：Obsidian API/DOM 绑定 |
| lx-music-rev | 105 / 24,667；auto 36.4% | 淘汰：Tauri/Rust + DOM |
| IntelligentQuestionBank/frontend、xdm/translation-generator、tauri-app | 12-41 文件，20.4%-37.5% | 淘汰：Electron/React 壳，无纯逻辑规模 |
| legado `modules/web` | 34 / 3,057；4.6% 纯逻辑（task-23） | 淘汰：规模化 no-go（已有结论） |

## 4. 工具缺口与最小改动

| 环节 | 当前工作区实测（2026-11-09） | 对三候选的影响 |
|---|---|---|
| `extract-closure --lang js-ts` | ✅ 可用（exit 0）；相对 import 解析含「精确→补扩展名→.js/.ts 互换→index.*」；`--out` **原样复制**，不重写 `.js` 说明符 | yoga 需改 1 处、parse-keypress 4 处；aur-sync 0 处 |
| `pack-context --lang js-ts` | ✅ 可用（三候选均实测 exit 0） | 无需改 |
| `gen-golden --lang js-ts` | ✅ 可用（`--main`，两次逐字节比较；`--out` 需在 harness 目录外） | 无需改 |
| `adapt-arkts` / `lint-arkts` / `reachability-probe` / `build-hap` | ✅ 可复用（产物阶段） | ArkTS residual 是本轮规模化观测点 |
| `diff-gate` | ✅ 可用（默认 WARN，`--strict` 才阻断） | 可选 |

最小预处理（不改上游源码，只改闭包副本）：

1. 闭包复制后，把相对 import 的 `.js` 说明符改成 `.ts`（yoga 1 处、parse-keypress 4 处；`sed` 级别改动，需记入案例 README）。
2. Node 需 ≥26：本地实测 **v26.13.0**；dsh-TUI 自身用 `moduleResolution: bundler` + `tsx`，直接 `node` import 会报 `Cannot find module ... .js`（已实测）——这正是第 1 步存在的原因。
3. 长期方案：给 `extract-closure --out` 增加 `--rewrite-relative-ext`（或在 js-ts 闭包里默认重写），则三候选都可零手工预处理。

## 5. Go / No-Go

**GO**（有条件）：

- 三个候选都满足「纯逻辑 + 确定性输入输出 + 可写/运行 Node harness」；规模 580-4,108 行，是 js-ts 机制案例（139 行）的 4.2-29.6 倍。
- 都有现实可用的 golden 来源：yoga/parse-keypress 用当前实现自产；aur-sync 有现成 43 条离线断言。
- **yoga 已从候选变成已实现案例**（§2.1）：证明「纯 TS 模块 → closure → golden → adapt → fix → probe 0/0」在 3.3k 行规模可复跑。
- 条件：接受「闭包副本 1-4 处 import 扩展名重写」（或先补工具 `--rewrite-relative-ext`）；aur-sync 先确认 LICENSE。

**推荐顺序**：

1. **parse-keypress**：下一个规模化候选（4,108 行、4 处重写）；覆盖终端协议输入，场景丰富。
2. **aur-sync**：最快出结果（无 import 重写、43/43 现有测试、580 行）；用于快速扩展第二个模块。
3. **yoga-layout**：✅ 已完成，实现为 `apk2hap-cli/cases/js-ts-yoga`（3,303 行、1 处重写；G1-G4 PASS、G3 136→0）。

**No-Go 条件（明确）**：

- 若要求「零预处理」→ 只有 aur-sync 满足，但它许可未声明；此时应改选 lx-music `fft.js`（500 行、零预处理、上游 MIT）或先补 `--rewrite-relative-ext`。
- 若要求「许可无歧义」→ 排除 aur-sync；dsh-TUI（MIT）两候选仍可用。
- 若两者都要求，则本地**没有**规模化 js-ts 候选 → 回到 legado modules/web 就是 no-go，应改为自建合成 fixture 或优先做 dart/c-cpp 适配器。

## 6. 复跑命令（全部实测）

```bash
# 扫描（§1）
for d in /mnt/d/Project/*/; do n=$(find "$d" -maxdepth 8 \( -name node_modules -o -name dist -o -name build -o -name .git \) -prune -o -type f \( -name '*.ts' -o -name '*.tsx' -o -name '*.mjs' -o -name '*.cjs' -o -name '*.js' -o -name '*.jsx' \) -print 2>/dev/null | wc -l); echo "$n $d"; done | sort -rn | head

# 分诊（§1 表）
node cli/analyze-coupling.ts --root /mnt/d/Project/dsh-TUI --lang js-ts
node cli/analyze-coupling.ts --root /mnt/d/Project/aur-sync --lang js-ts
node cli/analyze-coupling.ts --root /mnt/d/Project/project-flow --lang js-ts

# #1 yoga：闭包 2 文件/3,303；pack-context
node cli/extract-closure.ts --root /mnt/d/Project/dsh-TUI --entry src/native-ts/yoga-layout/index.ts --lang js-ts --json --closure-mode minimal
node cli/pack-context.ts --closure <yoga-closure> --lang js-ts --out out/<case>/context.md --json

# #2 parse-keypress：闭包 4 文件/4,108
node cli/extract-closure.ts --root /mnt/d/Project/dsh-TUI --entry src/ink/parse-keypress.ts --lang js-ts --json --closure-mode minimal

# #3 aur-sync：现有离线测试 + 闭包 2 文件/580
cd /mnt/d/Project/aur-sync && node tests/unit.mjs
node cli/extract-closure.ts --root /mnt/d/Project/aur-sync --entry lib/pkgbuild.mjs --lang js-ts --json --closure-mode minimal

# 确定性 demo（Node 26；闭包副本已改成 .ts 说明符）
node --input-type=module -e "const m=await import('file://<closure>/index.ts'); const y=await m.loadYoga(); const r=y.Node.create(); r.setWidth(100); r.setHeight(50); const c=y.Node.create(); c.setWidth(40); c.setHeight(20); r.insertChild(c,0); r.calculateLayout(undefined,undefined); console.log(JSON.stringify({root:{w:r.layout.width,h:r.layout.height},child:{w:c.layout.width,h:c.layout.height}}))"
node --input-type=module -e "const m=await import('file://<closure>/parse-keypress.ts'); let st=m.INITIAL_STATE; for (const s of ['a','\u001b[A']) { const [ev,ns]=m.parseMultipleKeypresses(st,s); st=ns; console.log(ev.map(e=>e.name).join(',')) }"
```

## 7. 证据摘要

| 项 | yoga-layout | parse-keypress | aur-sync |
|---|---|---|---|
| 闭包（extract-closure 实测） | 2 文件 / 3,303 行 | 4 文件 / 4,108 行 | 2 文件 / 580 行 |
| pack-context（js-ts） | 7,443 B / 1,959 token | 5,087 B / 1,339 token | 2,345 B / 617 token |
| 源字节 / 压缩率 | 104,779 B / -92.9% | 163,305 B / -96.9% | 18,899 B / -87.6% |
| 两次运行一致 | ✅ 实测 | ✅ 实测 | ✅（既有测试 43/43） |
| import 重写数 | 1 | 4 | 0 |
| 现有测试 | 无（本项目） | 无（本项目） | `apk2hap-cli/tests/unit.mjs` 43/43 PASS |
| 许可 | dsh-TUI MIT | dsh-TUI MIT | 未声明 |
| 框架/DOM 依赖 | 无 | 无 | 无（Node 内置） |
| 实现状态 | ✅ `apk2hap-cli/cases/js-ts-yoga`（G1-G4 PASS；G3 136→0） | 未实现 | 未实现 |

> 数字口径：LOC 为 `wc -l` 物理行；analyze-coupling 的 LOC 每文件 +1（§1 表）。token 按 3.8 B/token 估算，±20%，非账单。

## 8. 风险与边界

- **golden 锁「当前实现行为」**，不等于「正确性」：yoga 是 C++ 引擎的 TS 移植，parse-keypress 锁终端协议边缘行为；迁移验收是「行为不变」，不是「与上游一致」。
- **1-4 处 import 重写**是闭包副本预处理，必须写进案例 README（可复跑）；长期应固化到工具（`--rewrite-relative-ext`）。
- **aur-sync 无 LICENSE**：对外分发/入库其代码或派生 fixture 前需确认；建议 harness 用合成 PKGBUILD（不复制真实上游内容）。
- **未读整棵项目**：只读候选闭包与 package/README；project-flow 等备选未做完整纯函数筛选。
- **工具状态**：上述 js-ts 分支已在 HEAD 提交（实现锚点同上：`apk2hap-cli/src/closure/extract-closure.ts:249`、`apk2hap-cli/src/closure/pack-context.ts:37`、`apk2hap-cli/src/golden/gen-golden.ts:33`），工作区无未提交改动；`apk2hap-cli/cli/` 只是薄 wrapper，复跑前看 `--help` 即可确认。
- **不做**：本文件不实现 harness、不改 cli、不声称 ArkTS 迁移已通过（那是下一阶段案例的任务）。
