# Workflow

> **Two run forms**: published `apk2hap <cmd> …` (npm install; the second `--version` line is the build sha, traceable to a commit) and source-tree dev `node cli/<cmd>.ts …` with identical flags. Commands below use the published form.

[Documentation index](README.md) · [简体中文](workflow.zh-CN.md)

An executable end-to-end procedure: Android sources in, signed and installed HAP out. It names every command with its real arguments, states which steps are mechanical and which require an agent or a human, and gives the next action after every gate failure. Architecture narration lives in [architecture.md](architecture.md); this file is the runbook.

## 1. Scope and prerequisites

| Requirement | Checked by | Notes |
|---|---|---|
| Node >= 22 | `package.json` `engines` | Source tree runs `.ts` via Node type stripping; the published package ships a prebuilt `dist/` built by `scripts/build-dist.mjs` in `prepack` (no bundler, no tsconfig) |
| OpenHarmony SDK with `<sdk>/26.0.0/ets` | `port` stage prereq, `build-hap` | `apk2hap-cli/src/orchestration/port.ts:578` (version constant at `49`), `apk2hap-cli/src/build/build-hap.ts:143` |
| hvigor node_modules containing `@ohos/hvigor/bin/hvigor.js` | `port` stage prereq | `apk2hap-cli/src/orchestration/port.ts:51` |
| HarmonyOS project skeleton (`--project`) with an entry page | `reach` stage prereq | Default `entry/src/main/ets/pages/Index.ets` |
| JDK 17+ `java` and `hap-sign-tool.jar` | `sign-hap` | Jar default `<sdk>/26.0.0/toolchains/lib/hap-sign-tool.jar` |
| AGC debug signing materials: `.p7b` profile, `.p12` keystore, `.cer` cert, key alias, keystore and key passwords | `sign-hap` | The tool never creates or bypasses these |
| Device reachable by `hdc` | `device-test --check` | `hdc tconn <ip:port>` first |

Export the environment once. `port` forwards `OHOS_BASE_SDK_HOME`, `NODE_PATH` (= hvigor dir), and `NODE_HOME` to every child process (`apk2hap-cli/src/orchestration/port.ts:421`), so the explicit `--sdk`/`--hvigor` flags remain the portable form.

```bash
export OHOS_BASE_SDK_HOME="<sdk>"          # must contain 26.0.0/ets
export HVIGOR_HOME="<hvigor>"              # node_modules with @ohos/hvigor
export NODE_HOME="/usr/bin"                # default when unset
export HDC="<sdk>/26.0.0/toolchains/hdc"
export HAP_SIGN_TOOL="<sdk>/26.0.0/toolchains/lib/hap-sign-tool.jar"
```

`port` fixes the SDK version string: a directory without `26.0.0/ets` makes `lint`/`reach`/`build` `SKIP` (`apk2hap-cli/src/orchestration/port.ts:578`), not fail.

## 2. Panorama: the prepare chain and the nine `port` stages

`port` orchestrates CLI entrypoints. It does not implement conversion. Its first stage is `analyze-coupling`; the rest run later tools. The prepare chain is **outside** `port`: no `port` flag produces a closure, a context pack, or a golden file.

**Everything starts with the stack gate.** Before any stage runs, `port` judges the input stack in-process (`apk2hap-cli/src/inventory/detect-stack.ts`, called from `apk2hap-cli/src/orchestration/port.ts:1811`). The input is `--stack-input <dir|apk>` when given, otherwise `--src`; with neither, the gate itself is a usage error. Only a gate exit of 0 (this tool executes the port) reaches the nine stages. Exit 2 (input type unjudgeable), exit 5 (an external route exists: transcription is refused and a handoff pack is written) and exit 6 (nothing migratable) abort the run before stage 1, so no stage runs and no stage log is produced. Artifacts live under `<logs>/stack/` (`input.json`, `verdict.json`, `handoff.json` on exit 5) plus `<logs>/stack-gate.log` and `<logs>/stack-gate.json`; the report gains an optional `stackGate` field. Contracts: `docs/contracts/stack-input.md`, `stack-verdict.md`, `apk2hap-cli/docs/contracts/handoff-pack.md`, `gate-exit-codes.md`. `STAGE_ORDER` and `--stages` semantics are unchanged, and `--skip-stack-gate` is debug-only.

| Prepare step | Entrypoint | Input | Output |
|---|---|---|---|
| Triage | `apk2hap-cli/cli/analyze-coupling.ts` | Android source root | Auto-convertible share, verdict |
| Boundary triage | `apk2hap-cli/cli/triage-boundary.ts` | Kotlin source root | Boundary-split candidates, funnel |
| Conversion share | `apk2hap-cli/cli/assess-conversion.ts` | Source root | automated / semi / manual / non-convertible shares |
| Closure | `apk2hap-cli/cli/extract-closure.ts` | `--root`, `--entry`, `--closure-mode` (default `minimal`) | Compilable closure; `coupled` boundaries |
| Context pack | `apk2hap-cli/cli/pack-context.ts` | Closure dir | Markdown pack: file list, signatures, `F32:` markers |
| Golden | `apk2hap-cli/cli/gen-golden.ts` | Closure / harness | `golden.json` (two identical runs; JVM contract: JSON array `[{scenario, pages:[{text}]}]`) |

Boundary rules, verified in code:

- `STAGE_ORDER` is `analyze, adapt, autofix, diff, fidelity, lint, reach, build, device` (`apk2hap-cli/src/orchestration/port.ts:22`). `STAGE_TOOL` maps all nine stages: `analyze`→`analyze-coupling`, `adapt`→`adapt-arkts`, `autofix`→`arkts-fix`, `diff`→`diff-gate`, `fidelity`→`verify-fidelity`, `lint`→`lint-arkts`, `reach`→`reachability-probe`, `build`→`build-hap`, `device`→`device-test` (`apk2hap-cli/src/orchestration/port.ts:36-46`). Only one of them belongs to the prepare chain (`analyze-coupling`); `extract-closure`, `pack-context`, `gen-golden`, and the rest are not in the map.
- `extract-closure`, `pack-context`, `triage-boundary`, `assess-conversion`, and `gen-golden` never run inside `port`. The `fidelity` stage can pass only if `apk2hap-cli/cases/<case>/golden.json` already exists; otherwise the stage is `SKIP` (`apk2hap-cli/src/orchestration/port.ts:554`).
- The single exception is opt-in: with `--transcribe-pack`, `port` runs `transcribe-pack` before the first non-`analyze` stage — in the default sequence that is between `analyze` and `adapt`, and if only `analyze` is selected it runs after the loop (`apk2hap-cli/src/orchestration/port.ts:1630-1638`). It still does not extract the closure; it reuses `--src`/`--adapt-src` as the closure directory.
- The JVM golden contract is enforced: `golden.json` must be the JSON array `[{scenario, pages:[{text}]}]`; on mismatch `gen-golden` exits 1 and prints the expected shape with a minimal example (`goldenContract{expected,example,error}`). `--allow-text` is the escape hatch (writes `golden.txt`, `goldenFormat: text`); the js-ts branch rejects it.
- Stages exchange **files on disk**, never in-memory objects.

| Artifact | Producer | Consumer |
|---|---|---|
| `out/port-report.json` | `port` (`apk2hap-cli/src/orchestration/port.ts:1646`; `writeReport` at `1454`) | Agents, CI, reviewers |
| `out/logs/<stage>.log` | `port` per stage (`apk2hap-cli/src/orchestration/port.ts:1308`) | Error triage, `explain-errors` |
| `out/logs/adapt-report.json` | `adapt-arkts` via `--report` (`apk2hap-cli/src/orchestration/port.ts:1604`) | `port` summary; residual adjudication |
| `out/logs/fidelity-replay.json` | `port` replay of `apk2hap-cli/cases/<case>/replay.ts` (`apk2hap-cli/src/orchestration/port.ts:1603`) | `verify-fidelity --actual` |
| `out/logs/autofix-report.json` | `arkts-fix` via `--report` (`apk2hap-cli/src/orchestration/port.ts:1609`) | `port` summary; fixed-copy decision |
| `out/logs/device-test.log`, `out/logs/device.jpeg` | `device-test` (`apk2hap-cli/src/orchestration/port.ts:1150`) | Device evidence |

## 3. Stage table

Each row is what `port` actually spawns. "Failure" is the child's non-zero exit; status is `PASS`/`WARN`/`FAIL`/`SKIP`.

| # | Stage | Command (arguments as spawned) | Input | Output | Failure handling | Failure exit code |
|---|---|---|---|---|---|---|
| 1 | `analyze` | `apk2hap analyze-coupling --root <src> --json [--lang <id>]` | `--src` | Stage log; metrics `files`, `totalLoc`, `autoConvertiblePct`, `verdict` | `SKIP` without `--src`; `FAIL` stops the run unless `--continue` | 1 (any non-zero) |
| 2 | `adapt` | `apk2hap adapt-arkts --src <adapt-src> --out <adapted> --report <logs>/adapt-report.json [--ets] [--fail-on-residual]` | `--adapt-src` or `--src` | `.ts`/`.ets` copy plus `adapt-report.json` | Residual > 0 is `FAIL` (the stage passes `--fail-on-residual` by default); zero files scanned is `FAIL`; `SKIP` when the tool or inputs are missing | 3 with residue, 1 otherwise |
| 3 | `autofix` | `apk2hap arkts-fix --src <adapted> --out <logs>/autofix --json --report <logs>/autofix-report.json` | `--adapted` | Fixed copy plus report | Opt-in; `FAIL` when the stage is enabled and the CLI is absent; 0 transforms still passes | 2 (usage), 1 (failure) |
| 4 | `diff` | `apk2hap diff-gate --before <adapt-src> --after <adapted or fixed> --json` | Both trees | `counts.typeOnly/importPath/needsReview/cannotPair` | Exit 3 is `WARN` and never blocks; `--strict-diff` promotes it to `FAIL`; `SKIP` when inputs are missing | 3 (warn), 1 (read error) |
| 5 | `fidelity` | `apk2hap verify-fidelity --golden <case>/golden.json --actual <actual> --json [--key/--items/--field]` | Golden, plus `--actual`, else replay, else `<case>/actual.json` | Fidelity percentage, missing-scenario count | `FAIL` unless fidelity is 100% **and** no scenario is missing; a missing golden or actual is `SKIP`, not `FAIL` | 1 |
| 6 | `lint` | `apk2hap lint-arkts --project <project> --sdk <sdk> --hvigor <hvigor> --json` | `--project` | Project build plus rule counts | `0 ERROR + 0 WARN-level arkts-*` is required; `SKIP` without project/SDK/hvigor | 1 (2 for prerequisites) |
| 7 | `reach` | `apk2hap reachability-probe --project <project> --src <ets-src> --entry <entry> --sdk <sdk> --hvigor <hvigor> --json` | `--project` | Probe build over all reachable modules | Same counting rule; `SKIP` without prerequisites or entry page | 1 (2 for prerequisites) |
| 8 | `build` | `apk2hap build-hap --project <project> --mode <debug\|release> --sdk <sdk> --hvigor <hvigor>` | `--project` | `BUILD SUCCESSFUL`, full log, unsigned HAP | `FAIL` on build error; `SKIP` without project/SDK/hvigor | 1 (2 for prerequisites) |
| 9 | `device` | `apk2hap device-test --target <ip:port> --json --log <logs>/device-test.log` + `--check` or `--hap/--install/--bundle/--ability/--screenshot` | `--device`; `--signed-hap` for install | JSON report, log, screenshot | Stage exists only with `--device`; check-only without `--signed-hap`; any failed requested step is `FAIL` | 1 (2 for missing `hdc`) |

> Note: if the project's CMake depends on targets injected via `oh_modules` (the probe copy then fails at configure time with `was not found`), add `--include-oh-modules` to the `reach` probe command above.

Rules that hold for the whole table:

- A `FAIL` stops the run and later stages move to `remaining` unless `--continue` is set (`apk2hap-cli/src/orchestration/port.ts:1636`).
- `SKIP` is not a pass. `report.pass` requires no `FAIL`, no `SKIP`, and at least one `PASS`/`WARN` (`apk2hap-cli/src/orchestration/port.ts:1381`). `port` then exits 1, and a run whose only problem is `SKIP` reports `INCOMPLETE`.
- `WARN` only comes from `diff` exit 3. It does not block and does not flip `pass`.

## 4. Manual and agent intervention points

Mechanical steps are CLI calls. Of the eleven intervention points below, nine cannot be mechanized; the other two (#10, #11) are CLI calls that still need materials from a person or a human reading of the evidence.

| # | Point | Input artifact | Expected output | Verification |
|---|---|---|---|---|
| 1 | Module go/no-go | `analyze` metrics | Proceed, or stop and port by hand | `verdict=low` does not stop the project; admission is per-slice ROI (`autoLines ≥ setupCost`, `closureFiles ≤ 20`) — see `apk2hap-cli/skills/apk2hap-cli/references/decision-rules.md`; project-level coverage is background distribution, not a stop condition |
| 2 | Golden harness and scenarios | `<out>/Main.kt` or `<out>/harness.mjs` scaffold from `gen-golden` exit 4 | Scenarios covering empty, full, long, and multi-segment input | `gen-golden` exits 0 twice with identical output |
| 3 | Replay adapter | `apk2hap-cli/cases/<case>/replay.ts` | Deterministic JSON on stdout | `verify-fidelity` 100% with the `replay.ts` actual source |
| 4 | Semantic transcription | `out/transcription/transcription-task.json`, `editPlan.agentSlots` | TypeScript for each `agent` slot; `blocked` slots untouched | Fidelity 100%; no `blocked` symbol transcribed |
| 5 | Boundary stubs | `coupled` files plus boundary symbols | `--manual-extractions` JSON (`boundarySymbols`, `stubs`, `replacements`) | `gen-golden` compiles and writes a golden; unresolved references fail closed |
| 6 | Residuals | `out/logs/adapt-report.json` `residuals` | Manual fix, or justified `--allow-residuals` | Re-run `adapt`; residual count 0, or the exception is recorded |
| 7 | `needs-review` hunks | `diff` stage metrics and JSON | Human confirmation that runtime was not altered | `diff-gate` exit 0, or a reviewed `WARN` without `--strict-diff` |
| 8 | UI page templates | 9-pattern whole-page templates + `ui-skeleton` `<Name>.ets` + `mapping.md` `manualPoints` | Rewrite components first, then apply page templates, then fill logic lines | `lint`/`reach`/`build` clean; behavior not provable by fidelity |
| 9 | Dependencies and resources | `dependency-worklist.json` (`manual`/`none`), `resource-map.json` `manual[]` | Replacement or hand-written adapter | Build resolves; no fabricated mapping left |
| 10 | Signing materials | AGC debug profile, keystore, cert | Signed HAP | `sign-hap` exit 0 and the artifact hash |
| 11 | Device evidence | Installed HAP | Launch plus screenshot | `device-test` JSON: `checkOk`, `installStatus`, `launchStatus`, `screenshotStatus` |

## 5. Gate matrix

| Command | What it checks | Pass criterion | Failure meaning | Next step |
|---|---|---|---|---|
| `doctor` | SDK layout, hvigor, profile, entry files, case data | No `FAIL` (`WARN` allowed) | Environment is not runnable | Fix the failing check before any other gate; `WARN` may proceed |
| `analyze-coupling --root <src>` | Platform coupling share | Analysis completes | Path or language is wrong | Verify `--root` and `--lang`; if the verdict is low, stop automatable work |
| `gen-golden` | Two byte-identical runs | Exit 0 | Exit 3: non-deterministic output; exit 4: no harness; exit 1: compile/run error | Exit 3: remove timestamps/randomness/paths; exit 4: write the harness in step 2 of §4; exit 1: read the compile error |
| `verify-fidelity` | Item and scenario equality | 100% and no missing scenario | Behavior differs, or a golden scenario was never replayed | Read only the differing items; fix the transcription; never edit the golden to match |
| `adapt-arkts --fail-on-residual` | Mechanical codemod safety | 0 residuals | Exit 3: unhandled construct remains | Fix residuals by hand (§4 #6); then re-run fidelity before the ArkTS gates |
| `arkts-fix` | High-confidence repairs | Exit 0 | Rule inconsistency or unreadable input | Inspect `autofix-report.json`; disable `--autofix` if the copy cannot be trusted |
| `diff-gate` | Changes stay type-level | No `needs-review` | Exit 3: runtime lines may have changed, or files appeared/disappeared | Review each hunk; keep exit 3 a `WARN` only when the runtime is provably unchanged |
| `lint-arkts` | Entry-reachable compile | 0 ERROR and 0 WARN-level `arkts-*` | Exit 1: rule or compile violation | Run `explain-errors` on the log, fix the listed `file:line`, then re-run (it cleans caches) |
| `reachability-probe` | All modules compile | Same counting rule | Exit 1: an unimported file is broken | Fix the extra errors that a normal build never reports |
| `build-hap` | HAP assembly | `BUILD SUCCESSFUL` | Exit 1: compile or packaging error | Read the build log tail; check `apk2hap-cli/rules/pitfalls.md` for toolchain issues |
| `port` | The whole sequence | No `FAIL` and no `SKIP` | Exit 1 for any `FAIL`/`SKIP`; 2 usage or unjudgeable stack input; 5 external route (handoff pack written); 6 nothing migratable | Read `out/port-report.json`: fix the first `FAIL`, or supply the missing prerequisite behind each `SKIP` |
| `sign-hap` | Local signing | Exit 0 | Exit 2: missing material or jar; exit 1: signing failure | Fix the named input; never substitute a self-signed cert for a device profile |
| `device-test` | Install, launch, screenshot | All requested steps succeed | Exit 1: device or install failure; 2: missing `hdc` | Map the install error code (§7); `check-only` without a signed HAP proves only connectivity |

Two counting rules are easy to get wrong: `lint-arkts` and `reachability-probe` count ERROR **plus** WARN-level `arkts-*` (`apk2hap-cli/src/arkts/lint-arkts.ts:304`, `:308`), and `--strict` (on `diff-gate`) is a different flag from `--strict-diff` (on `port`). `port` never passes `--strict`; it classifies exit 3 itself (`apk2hap-cli/src/orchestration/port.ts:735`).

## 6. Runbook: zero to an installed HAP

Steps marked **MANUAL** require an agent or a human. Everything else is a CLI call whose exit code is the truth.

```bash
# 0. Environment (once per shell)
export OHOS_BASE_SDK_HOME="<sdk>"
export HVIGOR_HOME="<hvigor>"
export NODE_HOME="/usr/bin"
export HDC="<sdk>/26.0.0/toolchains/hdc"
export HAP_SIGN_TOOL="<sdk>/26.0.0/toolchains/lib/hap-sign-tool.jar"

# 1. Preflight — do not run gates on a broken environment
apk2hap doctor --project <project> --sdk "$OHOS_BASE_SDK_HOME" --hvigor "$HVIGOR_HOME" --case cases/legado

# 2. Triage — decide whether automation is worth it at all
apk2hap analyze-coupling --list-langs
apk2hap analyze-coupling --root <android-src> --lang jvm --json --top 15
```

**MANUAL #1:** `verdict=low` does not stop the whole project; decide per slice by ROI (`autoLines ≥ setupCost`, `closureFiles ≤ 20`; `setupCost = harnessLines + 20×stubCount + 15×manualPointCount`) which slices are transcribed and which stay manual — see `apk2hap-cli/skills/apk2hap-cli/references/decision-rules.md`. Project-level coverage (e.g. legado 13.1% low) is background, not a stop condition.

```bash
# 3. Closure and context pack
apk2hap extract-closure --root <android-src> \
  --entry app/src/main/java/.../Main.kt --lang jvm \
  --out out/closure --report out/closure.json --json --closure-mode minimal
apk2hap pack-context --closure out/closure --lang jvm \
  --out out/context.md --json --report out/context.json
```

```bash
# 4. Golden — compile and run the original twice
apk2hap gen-golden --lang jvm --src out/closure --main out/closure/Main.kt \
  --out out/golden --json --report out/golden-report.json
# exit 4 means the harness scaffold was copied and no golden was written
```

**MANUAL #2:** write the harness scenarios (empty, full, long, multi-segment). **MANUAL #5:** for `coupled` symbols, provide `--manual-extractions <json>` and re-run step 4.

```bash
# 5. Semantic transcription: agent fills the edit plan's agentSlots, then produce actual.json
apk2hap transcribe-pack --closure out/closure --lang jvm --out out/transcription --json
node cases/<case>/replay.ts > out/actual.json          # MANUAL #3: write replay.ts first

# 6. Fidelity — iterate until 100%
apk2hap verify-fidelity --golden out/golden/golden.json --actual out/actual.json \
  --key scenario --items pages --field text --json
```

**MANUAL #4:** transcribe one `agent` slot per batch; never touch `blocked`. Re-run step 6 after every edit.

```bash
# 7. ArkTS adaptation, optional repair, and the type-level diff gate
apk2hap adapt-arkts --src <ts-dir> --out out/adapted --ets \
  --report out/logs/adapt-report.json --fail-on-residual --json
apk2hap arkts-fix --src out/adapted --out out/fixed --json --report out/logs/autofix-report.json
apk2hap diff-gate --before <ts-dir> --after out/fixed --json --report out/diff.json

# 8. ArkTS gates and build (0 ERROR + 0 WARN-level arkts-*)
apk2hap lint-arkts --project <project> --sdk "$OHOS_BASE_SDK_HOME" --hvigor "$HVIGOR_HOME" --json
apk2hap reachability-probe --project <project> --src entry/src/main/ets \
  --entry pages/Index.ets --sdk "$OHOS_BASE_SDK_HOME" --hvigor "$HVIGOR_HOME" --json
apk2hap build-hap --project <project> --mode debug \
  --sdk "$OHOS_BASE_SDK_HOME" --hvigor "$HVIGOR_HOME" --log out/logs/build-hap.log

# Locate the unsigned HAP (the build log does not always print the path)
grep -oE '[^ ]+\.hap' out/logs/build-hap.log | sort -u
find <project> -name '*.hap' -newermt '-10 minutes'
```

```bash
# 9. Sign with AGC debug materials — MANUAL #10 supplies the files and passwords
apk2hap sign-hap --hap <unsigned.hap> \
  --profile <profile.p7b> --keystore <keystore.p12> \
  --keystore-password env:KS_PASS --key-alias <alias> --key-password env:KEY_PASS \
  --cert <app.cer> --out out/signed/app-signed.hap \
  --tool "$HAP_SIGN_TOOL" --java <jdk17-java> \
  --install --hdc "$HDC" --bundle <bundleName> \
  --launch --ability EntryAbility --screenshot out/device.jpeg --json

# 10. Or verify the device step separately
apk2hap device-test --target <ip:port> --check --hdc "$HDC"
apk2hap device-test --target <ip:port> --hap out/signed/app-signed.hap --install \
  --bundle <bundleName> --ability EntryAbility \
  --screenshot out/device.jpeg --json --log out/logs/device-test.log
```

```bash
# 11. Re-run everything through one machine, with every artifact on disk
apk2hap port --project <project> --src <src-root> --adapt-src <ts-dir> --adapted out/adapted \
  --case cases/<case> --sdk "$OHOS_BASE_SDK_HOME" --hvigor "$HVIGOR_HOME" \
  --stages all --autofix --report out/port-report.json \
  --device <ip:port> --signed-hap out/signed/app-signed.hap --bundle <bundleName> --ability EntryAbility
```

**Progress rollup (L6c):** `apk2hap progress --project <project> --analyze <analyze.json> --pack <transcription-task.json> --case cases/<case> --fidelity <fidelity.json>` joins existing analyze/pack/case/fidelity artifacts only — it never rescans source. Structural coverage and fidelity are shown side by side, and a case without a golden/closure sha declaration is reported `unpaired` (mismatched sha → `stale`), never counted.

When only the compilation side is repeatable, use `--stages lint,reach,build`. The order never changes and a subset cannot reorder it (`apk2hap-cli/src/orchestration/port.ts:306`).

## 7. Common failures and remediation

| Message or symptom | Cause | Action |
|---|---|---|
| Stage `SKIP`: "no `--src`", "no `--adapted`", "no `--project`" | The prerequisite flag is absent, so the stage never ran | Supply the flag; `SKIP` still exits 1, so a green run needs every selected stage to execute |
| `SKIP`: "SDK layout incomplete (expected `<sdk>/26.0.0/ets`)" | Wrong SDK root or a non-26 SDK | Point `--sdk` at the directory that contains `26.0.0/ets` |
| `SKIP`: "missing hvigor entry" | `--hvigor` is not the `node_modules` directory | Point it at the tree containing `@ohos/hvigor/bin/hvigor.js` |
| `SKIP`: "no `golden.json`" / "no actual: neither `actual.json` nor `replay.ts`" | Fidelity has nothing to compare | Produce the golden (§6 step 4) and either `actual.json` or `replay.ts` |
| `adapt` `FAIL`: "scan of 0 `.ts`/`.ets` files" | `--src` points at Kotlin/Java, not the TS transcript | Pass the transcript directory via `--adapt-src` |
| `adapt` `FAIL` with residual count and exit 3 | The codemod left constructs it will not rewrite | Fix the residuals; `--allow-residuals` is a recorded exception, never a default |
| `diff` `WARN`: `needs-review > 0` | Lines that may change runtime behavior | Review each hunk; only then decide whether `--strict-diff` stays off |
| `gen-golden` exit 3 | Two runs differ | Remove timestamps, random seeds, absolute paths, and unstable ordering from the harness |
| `gen-golden` exit 4 | No harness exists | Write the scaffold it copied (`Main.kt` or `harness.mjs`) and re-run |
| `lint`/`reach` `FAIL` with 0 ERROR but WARN rules | WARN-level `arkts-*` counts as a violation | Fix the named rule; do not argue the level |
| Second `lint` run passes after a first failure | hvigor `UP-TO-DATE` reused caches | Not applicable by default: the gate cleans `.hvigor/cache` and module `build` (`--no-clean` is debugging-only) |
| `port` exit 1 with verdict `INCOMPLETE` | At least one `SKIP`, no `FAIL` | Fill the prerequisites; `SKIP` is not acceptance |
| `--signed-hap` without `--bundle` (exit 2) | Install/launch inputs are incomplete | Add `--bundle`; device flags also require `--device` |
| `--stages device` without `--device` (exit 2) | The stage is opt-in | Add `--device <ip:port>` or drop the stage |
| Install error 9568320 | HAP is unsigned | Sign it with `sign-hap` |
| Install error 9568257 | Profile not trusted by the device | Use an AGC debug profile registered for this device UDID |
| Install error 9568258 | `deviceTypes` mismatch | Align `module.json5` `deviceTypes` with the device |
| Install error 9568276 | Stale install record | Uninstall first, then reinstall; do not rename the bundle |
| `sign-hap` exit 2: no `hap-sign-tool.jar` / no `java` | Toolchain incomplete | Pass `--tool` and `--java` (JDK 17+) explicitly |
| Signing failed with a credential error | Wrong alias or password | Re-check `env:` variable names; passwords are never printed |

## 8. Relation to other documents

| Topic | Document |
|---|---|
| Stage model, two-phase design, fail-closed invariants, reachability rationale, limits | [architecture.md](architecture.md) |
| Flags and exit codes for every entrypoint | [tools.md](tools.md) |
| Case evidence, numbers, licensing boundaries | [cases.md](cases.md), `apk2hap-cli/cases/*/README.md` |
| `apk2hap-cli/cli/case.ts` manifest and dual-mode contract | [case-runner.md](case-runner.md) |
| Per-language adapter status and pitfalls | [language-adapters.md](language-adapters.md), `apk2hap-cli/adapters/*.md` |
| Build-toolchain and type-checking pitfalls | `apk2hap-cli/rules/pitfalls.md` |
| ArkTS restrictions and codemod coverage | `apk2hap-cli/rules/arkts-restrictions.md` |
| Agent operating procedure and token discipline | `apk2hap-cli/skills/apk2hap-cli/SKILL.md` |

What is unique here: the prepare/port boundary stated as a rule, the artifact handoff table, the intervention-point table, the gate failure-to-next-step column, the runbook, and the full signing chain from unsigned HAP to installed app.

Documentation status: the nine CLI entrypoints that used to be absent from [tools.md](tools.md) — `sign-hap`, `check`, `transcribe-pack`, `resource-map`, `dependency-advisor`, `arkts-query`, `corpus`, `ai-touch`, `big-const` — now have entries there (added 2026-11-21), including `transcribe-pack`, which is used in this runbook. `node cli/<tool>.ts --help` remains the authority for current flags.
