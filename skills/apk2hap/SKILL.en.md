# apk2hap

[Documentation index](../../docs/README.md) · [简体中文](SKILL.md)

**The apk2hap orchestration manual**: source-level APK→HAP migration advances through **six layers (L1–L6) plus a cross-cutting orchestration surface (X)**, not a linear runbook. Every layer states its entry criteria, execution, exit criteria, and failure rollback; the module contracts (inputs/outputs/exit codes) live in [docs/modules.md](../../docs/modules.md) §1–§4, while command truth and the full parameter set live in [docs/workflow.md](../../docs/workflow.md) and each CLI's `--help`. A conversion without a golden comparison is not accepted; **the agent only makes judgments, mechanical actions go to the CLI**.

## When to use / when not to
- Use: pure logic modules; when you must prove "it was converted correctly"; when upstream syncs repeatedly; when the migration must be split into acceptable layers.
- Do not use: reflection/pluginization, rendering/gestures/animation, or other modules that cannot produce a golden; UI only goes through L4 skeletons plus manual work, with no equivalence promised.
- No automatic conversion below 15% code-line coverage (hand-written port only); see the next section for units and input scope; stop when triage returns `verdict=low`.

## The 15% gate: units and input scope
- **Unit is code lines**: the gate compares `autoConvertiblePct`, whose denominator is `totalLoc` (all counted lines), not file counts; file-level and line-level ratios can reach opposite conclusions, so never substitute a file ratio.
- **Input must be scoped**: the denominator must come from the detect-stack scope, i.e. `port --stages analyze` or the same-scope `analyze-coupling --scoped` (it maps `scope.modules` / `scope.excluded` to `--include` / `--exclude`); a standalone `analyze-coupling` run without scope is not gate evidence.
- **On conflict, port wins**: when two commands straddle the gate line in opposite directions, the `port` gate framing is authoritative (it already carries scope and fail-closed), and the discrepancy goes into the report instead of picking the prettier number.

## Token discipline
1. Doctor + triage first, then extract-closure; read only files inside the closure, not the entire source tree.
2. Run `transcribe-pack` before transcription and read only `prompt.md` plus this skill; do not re-read the source.
3. Read only task packs / reports / DIFFs / `out/port-report.json`; full logs go to `out/logs/` and are grepped on demand.
4. Use `explain-errors` to locate errors; look only at `residuals` / `needs-review` / `manual`.
5. Use `port` for the mechanical L1a analyze plus L2–L6 segment instead of chaining commands by hand; transcribe one module at a time.

## Orchestration rules
- Layers hand off only through on-disk artifacts (closure, task pack, golden, report, HAP), never through conversation memory; a missing artifact means the work is not done.
- Gates are fail-closed: a stage that could run but did not (SKIP) is as bad as a failure; never write down a "known failure" and never hand-edit logs.
- One module, one layer, one write scope; never modify the same tree in parallel across layers.
- Every rollback carries the artifact path plus the raw gate output so the next layer or a human can reproduce it directly.

## Step 0: stack verdict first (before any transcription)
`port` now has a fail-closed stack-verdict gate: the default input is `--src` (forgetting it cannot silently bypass the gate), and `--stack-input <dir|apk>` overrides it (to judge an APK or another tree). Only verdict 0 enters the nine stages; 1 / 2 / 5 / 6 propagate their exit code and no later stage runs.
- Verdict **5** (an external route exists, e.g. flutter / rn / electron / web): do not force a conversion inside `port`; use the matching toolchain via the printed route and handoff pack path; read **all** limits in `handoff.json` before executing (the port summary prints only the first three, which is not the full evidence; see `docs/contracts/handoff-pack.md` §2.4).
- Verdict **6** (no module is migratable): terminate explicitly; write no code and do not try to bypass.
- Verdict **2** (the input type cannot be judged): supply the input (`--src` / `--stack-input`) or confirm candidate routes by hand; the output lists requiresHuman and candidates, so never bypass them.
- On pass, the stdout summary prints the stack-verdict line right after the header, carrying route / kind / confidence; the report's `stackGate` field and `out/logs/stack-gate.{log,json}` are the evidence.
- **Exit 0 does not mean no blockers**: some modules can be blocked while the code stays 0; on 0, still read `blockers` in `out/logs/stack-gate.json` and `out/logs/stack/verdict.json`, record each one, and state its follow-up; 5 / 6 work the same way, and blockers must stay human-visible (`docs/contracts/gate-exit-codes.md` §2.3).
- The verdict must come through `port` and land in `out/logs/stack-gate.json`; never run `detect-stack` alone as layer evidence.
- `--skip-stack-gate` is debugging only (both stderr and the summary announce the skip); never use it in a normal run. Codes are 0 / 1 / 2 / 5 / 6 with priority 2 > 1 > 5 > 0 > 6: 5 outranks 6, and 6 requires that no external route exists; see `docs/contracts/gate-exit-codes.md`.

## Which layer am I in? (locate first)
Check whether the artifact exists first, then whether the gate passed; a missing artifact means the layer was never entered, so do not guess from chronological order.

| State at hand | Layer / submodule | How to tell |
|---|---|---|
| Stack verdict not run | Step 0 | No pass line in the summary, or no `out/logs/stack-gate.json` |
| Environment readiness unknown | Before any layer (doctor physically belongs to L5c; used only as a cross-layer precheck) | `doctor --json` reports FAIL: fix it first |
| Only Android source, no closure | L1a | No triage report, no `closure` |
| Closure present, no context pack | L1b | `context.md` missing |
| Context pack present, no golden | L2a | `golden.json` missing, or `gen-golden` non-zero |
| Golden present, no task pack | L2b | `transcription-task.json` missing |
| Task pack produced, `agentSlots` unwritten | L2c | TS not on disk, `actual.json` missing |
| TS complete, `.ets` missing or residuals > 0 | L2d | adapt report `residuals` non-empty |
| Compile complains about unconverted Android APIs | L3 | Mapping miss, or `blocked` slots still listed |
| Compiles but the UI is a shell | L4 | `manualPoints` non-empty in `mapping.md` |
| Build / signing / install not passing | L5 | No `BUILD SUCCESSFUL`, no signed HAP, no device report |
| All gates green but no equivalence evidence | L6a | `verify-fidelity` never run, or not 100% |

## L1 Triage and scope
- **L1a Feasibility** (reports only, no code tree): `node cli/analyze-coupling.ts --root <project> --lang <jvm|js-ts|dart|c-cpp|swift> --json`; low-API files via `node cli/triage-boundary.ts --root <dir> --json`; shares via `node cli/assess-conversion.ts --root <repo> --lang <jvm> --json`; gate numbers come from `port --stages analyze` (or the same-scope `analyze-coupling --scoped`), and a standalone `analyze-coupling` run without scope must never drive the gate decision.
- **L1b Closure and environment**: `node cli/extract-closure.ts --root <project> --entry <file> --out ../out/closure --report ../out/closure.json --json` (`--out` may be outside `--root`, or inside one of the safe subdirectories `.refs/`, `out/`, `dist/`, `build/`; any other subdirectory needs `--allow-out-in-root`, which `--force` mirrors with a warning), then `node cli/pack-context.ts --closure ../out/closure --out out/context.md --json`.
- **Language adapters**: check supported langs with `analyze-coupling --list-langs`; add a new language against the contract in `adapters/README.md`.
- **Entry criteria**: source root and candidate entries identified; `node cli/doctor.ts --project <harmony> --json` exits 0 (WARN may pass); do not proceed on an unhealthy environment (doctor physically belongs to L5c and is used here only as a cross-layer precheck).
- **Execution**: triage the `verdict` first, then extract the closure; read only `files/role/boundaries` from the report and never read `coupled` files one by one; read only the Markdown context pack.
- **Exit criteria**: three triage reports + closure directory + `context.md`; `verdict != low`; `coupled` boundaries recorded (L2 handles them as boundary stubs). Numbers are measured, not asserted.
- **Failure rollback**: `verdict=low` → stop automatic transcription and port by hand; closure out of bounds or broken link → back to L1b to fix the entry or `--lang`; doctor FAIL → fix the environment before entering L2.

## L2 Semantic transcription
- **L2a Entry bar**: `node cli/gen-golden.ts --lang <jvm|js-ts> --src <closure> --main <Main.kt> --out <dir> --json` (for js-ts use `--main <harness.mjs>`). This is the hard prerequisite for starting L2; the tool belongs to L6a.
- **Revalidating an existing golden**: rerun `gen-golden` into a temporary `--out` (for example `out/<case>/golden-recheck`, so the existing golden is not overwritten) and compare its sha256 with the existing `golden.json`: a match lets the layer proceed, a mismatch means the golden is stale and must be regenerated through L2a.
- **L2b Task pack**: `node cli/transcribe-pack.ts --closure <dir> --out out/transcription --golden <golden.json> --json` → `transcription-task.json` + `prompt.md`, carrying `editPlan` (`auto` / `agent` / `blocked` classification, `agentSlots`, batches) and the acceptance commands.
- **L2c Semantic writing**: the agent or a human writes runnable TS slot by slot from `agentSlots` (no any/unknown/as const/globalThis; mark floating-point accumulation points with `// F32:`), with `cases/<case>/replay.ts` producing `actual.json`; never write `blocked` slots.
- **L2d Structural adaptation**: `node cli/adapt-arkts.ts --src <ts-dir> --out <ets-dir> --ets --report out/logs/adapt-report.json --fail-on-residual` (same path as port); exit 3 = residuals remain and need human work.
- **js-ts branch**: with `--lang js-ts` the golden runs the harness directly, semantic transcription can be skipped, and the path goes adapt → diff → lint/reach/build.
- **Terminology**: `residual` (the stack-verdict whitelist: modules this run will convert) and `residuals` (files the adapt codemod left behind) are different things with similar names; read each in its own report context.
- **Entry criteria**: L1 exit criteria met; `gen-golden` exits 0 twice with identical output; exit 4 means the harness is missing, so write `Main.kt` or `harness.mjs` first and return to L2a.
- **Execution**: `transcribe-pack` → write TS from `agentSlots` → replay → adapt; do not touch `auto` slots and leave `blocked` slots to a human with a recorded note.
- **Exit criteria**: runnable TS + `actual.json`; adapt-arkts has no residuals (`--fail-on-residual` exits 0, per modules §4). `verify-fidelity` and `diff-gate` belong to L6a / L6b and are not L2 closure; when L6 reports a fidelity difference, handle it as a rollback.
- **Failure rollback**: L6a reports a fidelity difference → back to L2c (with the `scenario` key and the DIFF items; never edit the golden to match); adapt exit 3 → back to L2d and fix per `residuals` (`crossfile-type-ref` / `rename-uncertain` always need a look); unstable golden → back to L6a and fix the harness.

## L3 Platform API adaptation
- **L3a Mapping data**: `rules/api-mapping.md` is the single source of truth; after editing it, regenerate `rules/android-equivalence.json` with `node cli/arkts-query.ts --build` (or `--refresh`); the generated file carries a `sourceSha256` guard, so hand-editing the JSON gets overwritten.
- **L3b Mapping consumption**: inside `transcribe-pack`, `loadMappings` / `matchMapping` / `detectApis` write hits into the task pack; `kind` / `automation` only decide the mapping status (`mapped` / `manual`); `kind=none` and `manual-only` are both manual migration (`manual`), not `blocked`; `blocked` comes only from blocked files/slots in the closure (JNI, dynamic reflection, platform-coupled files, test source sets).
- **L3c Query surface**: `node cli/arkts-query.ts --android <api>` finds the equivalent symbol, `--query <text>` searches SDK APIs, `--rule <id>` looks up ArkTS rules; offline, with no SDK copied into the repo.
- **SDK index**: `arkts-query --index <dir>` reuses a local index and `--sdk` defaults to `$OHOS_BASE_SDK_HOME`; when a lookup misses, first confirm the index covers that version.
- **Entry criteria**: the closure exists; to extend mappings, edit the md first and regenerate the JSON (L3a), confirm `sourceSha256` matches the md, then rerun L2b.
- **Execution**: query before editing; write `agent` hits into the TS and `manual` hits into the manual list; handle repeated uses of one API in task-pack batches.
- **Exit criteria**: every hit traces to `api` + `kind` + `automation` + `note` (rule ids exist only in the task pack's ArkTS rule list, not mapped per hit); every `blocked` slot has a recorded human disposition; no Android symbols remain in the `.ets` tree.
- **Failure rollback**: symbol missing or semantics doubtful → back to L3c to verify, then downgrade to `manual` and add the mapping in L3a; wrong `kind` / `automation` → back to L3a, regenerate, and rerun `transcribe-pack`.

## L4 UI adaptation
- **L4a Skeleton generation**: `node cli/ui-skeleton.ts --src <one .kt> --out <dir> --json` turns a single-file Compose screen into `<Name>.ets` + `mapping.md`; only single files and allowlisted components are accepted, and the output carries `manualPoints`.
- **L4b Resources and themes (currently zero implementation)**: themes / resources / icons / Sheet / Dialog / animation / gestures / platform APIs are all out of scope; only `excludedRules` and `manualRules` in `rules/ui-mapping.json` record the policy, so a human must fill them in — never present them as covered.
- **Integrating into the project**: `ui-skeleton --integrate <copy>` (equivalent to `--out-project`) writes only to the project copy and adds routing; the upstream project is untouched.
- **Measured scale**: 231 pages cluster into 9 patterns (7 mechanically templateable, 2 bespoke and non-generatable) covering 96.1% of pages; the remaining 9 pages are bespoke and get no template.
- **Components first, templates second**: 56.9% of page code lines are calls to this project's own components; templates can cover at most 43.1% of page lines, actually generate about 25.6%, and the remaining 17.2% are logic lines a human still writes. Templating first inlines component calls into the skeleton and multiplies rework.
- **Working order**: (1) rewrite the Top50 components from `rules/ui-component-contracts.md` (contract → ArkUI implementation); (2) apply the 9 page patterns in `rules/ui-arkui-patterns.md` (slot and prerequisite fields included); (3) fill the 17.2% logic lines. Templates generate only the page skeleton and component call sites, **never component internals**.
- **Entry criteria**: the module contains Compose UI; the corresponding logic has passed L2 (or the UI carries no semantics); the single file can be located.
- **Execution**: rewrite the components from their contracts first, then apply page templates, then fill the logic lines; dispose of `unmapped` / `manualPoints` in `mapping.md` item by item; the output is not compiled, so it must pass L5c.
- **Exit criteria**: `<Name>.ets` + `mapping.md` produced with all `manualPoints` listed (per modules §4); the following is a human obligation, not an L4 exit condition: append one `### Disposition: <Component>` section per `manualPoint` in `mapping.md`, stating adopt/replace/drop + reason + landing file:line (mapping.md is regenerated and overwritten, so backfill after the final run); build / lint / reach move to L5c / L6b (per modules §4).
- **Failure rollback**: a component outside the allowlist → rewrite by hand and backfill the rules; needing themes/resources → mark as unimplemented and hand over; skeleton does not compile → fix the structure instead of widening the allowlist.

## L5 Engineering and build
- **L5a Dependencies and resources**: `node cli/dependency-advisor.ts --root <android> --out out/dependency-advisor --json` produces a four-grade worklist (`auto` / `partial` / `manual` / `none`); `node cli/resource-map.ts --project <android> --out out/resource-map --json` produces manifest fragments plus element JSON for string/color, and `manual[]` needs a human.
- **L5b Project assembly**: `module.json5` only has a fragment emitted by `resource-map`; `app.json5` and `oh-package.json5` have no generation code anywhere under `src/` (`app.json5` is only existence-checked by doctor); assembly is a manual step and the output must parse.
- **L5c Build, signing, install**: `doctor` → `build-hap` → `sign-hap` → `device-test`; signing parameters are in `node cli/sign-hap.ts --help`, and `--install` / `--launch` talk to the device directly.
- **Release framing**: `build-hap --mode release` goes through the same gates as debug, but signing material and profile differ, so never share one HAP between them.
- **Entry criteria**: `.ets` passed L2/L4; SDK and hvigor are ready (`doctor` reports no FAIL); signing material (p7b / p12 / cer / alias / password env vars) is present.
- **Execution**: run the advisor and resource-map to clear the worklist, assemble the project, then build; send the build log to disk and read only its tail and error lines. Without the ohpm dependencies for `entry/oh_modules` and `harmony/cmp`, L6b lint/reach/build will fail inside CMake at `find_package(compose)` — a missing dependency, not a build-configuration problem.
- **Exit criteria**: `BUILD SUCCESSFUL`; the signed HAP installs; `device-test` produces JSON evidence for check / install / launch / screenshot; every `manual` / `none` item is disposed of.
- **Failure rollback**: dependency `none` → write an adapter by hand and backfill the worklist; build failure → locate with `explain-errors` and return to L2d/L3; signing failure → supply the material and never bypass signing; map install error codes per workflow §7.

## L6 Behavior verification
- **L6a Behavioral equivalence**: `gen-golden` produces the golden, `node cli/verify-fidelity.ts --golden <g.json> --actual <a.json> --json` compares it, and `corpus` does sampling/filtering/diffing (`node cli/corpus.ts sample|filter|diff`). This is the only evidence that the conversion is correct.
- **L6b Compile acceptability**: `diff-gate` (type-level drift only, WARN), `lint-arkts`, `reachability-probe`, and `check` (build + full-graph reachability in one command); this only proves "compiles and installs", not equivalence.
- **L6c Evidence and audit**: `explain-errors` (error → rule/location/fix anchor), `docs-metrics` (recomputes canonical numbers from truth files), `ai-touch` (counts auto/agent/blocked lines), `case` (reruns a case stage by stage).
- **Falsification boundary**: fully green L6b only means it compiles and installs; behavioral equivalence must be proven separately by L6a fidelity, and neither substitutes for the other.
- **Entry criteria**: L2–L5 artifacts all exist (TS / ETS / golden / actual / project); `golden.json` and `replay.ts` are in `cases/<case>/`.
- **Execution**: run L6a before L6b; make equivalence green before discussing compilation; `lint` does a clean build every run (gates must not use `--no-clean`), while `reachability-probe` has no such switch and probes the full graph in a project copy each time.
- **Exit criteria**: fidelity 100% with no MISSING; lint 0 ERROR + 0 WARN-level `arkts-*`; full reachability 0; build succeeds; evidence is recomputable (sha256 / counts / error counts).
- **Failure rollback**: fidelity → back to L2c (with scenario and DIFF); lint/reach → run `explain-errors`, then back to L2d or L3; build → back to L5c; green L6b never implies L6a passed.

## X Cross-cutting: orchestration and interfaces
`port` is the only integrator for L1a analyze plus L2–L6 and runs nine stages only (`STAGE_ORDER` at `src/orchestration/port.ts:23`): analyze → adapt → autofix → diff → fidelity → lint → reach → build → device. The prepare chain (triage / boundary / assess / closure / context / golden, six steps) sits outside it (per modules §5); `port` produces neither a closure nor a golden.
`SKIP` is not a pass: `report.pass` requires no FAIL, no SKIP, and at least one PASS/WARN; only diff exit 3 counts as WARN. Strict is the default: adapt residuals are FAIL, and `--allow-residuals` is the only waiver switch (boolean only, no reason argument): recording the reason in the task/report is a human obligation, not something the tool checks.
Fail-closed entry: `port` runs the stack verdict first (default `--src`, overridable with `--stack-input`); on non-zero it writes the report and exits with the original code before any stage runs, so stage-level SKIP semantics do not apply.
Ownership: `--transcribe-pack` is the only opt-in prepare exception (after analyze, before adapt, reusing `--src` / `--adapt-src` as the closure directory); `big-const` belongs to X (reports only, changes nothing), and `arkts-fix` is the L2d companion repairer called by `port`'s autofix stage.
Other interfaces: `case.ts` reruns a case by stage (`--list` shows the inventory); `mcp-server.ts` exposes the tool surface; `scripts/acceptance.mjs` is the release regression, and `scripts/stage-case.mjs` stages external evidence (`--check` verifies sha256).
Release regression runs `node scripts/acceptance.mjs --refs <refs> [--sdk <p> --hvigor <p>]`: it hard-asserts stage artifacts and sha256, auto-SKIPs arkts-gate without an SDK, and FAILs when the evidence changed.

## Mandatory human intervention points (artifact + location)
| Point | Artifact and location | Decision |
|---|---|---|
| Whether to port the module | Triage report `verdict` | <15% → stop |
| Scenario design / harness | `cases/<case>/harness/`, `<out>/Main.kt` | `gen-golden` exit 0 twice, identical |
| Semantic transcription | `agentSlots` in `out/transcription/transcription-task.json` | fidelity 100%, `blocked` untouched |
| Boundary stubs | `--manual-extractions` JSON | golden compiles |
| Residuals and needs-review | `out/logs/adapt-report.json`, diff report | `residuals=0` or a recorded exception |
| After the UI skeleton | `<Name>.ets` + `manualPoints` in `mapping.md` | lint/reach/build green, behavior not promised |
| Dependencies and resources | `dependency-worklist.json`, `manual[]` in `resource-map.json` | no item left undisposed |
| Signing material and install | AGC profile, keystore, cert | `sign-hap` exit 0 and device evidence complete |

## Three gates
| Gate | Pass condition | Rollback on failure |
|---|---|---|
| Fidelity (L6a) | 100%, every item equal; MISSING also counts as FAIL | Back to L2c, locate by DIFF, never edit the golden |
| ArkTS (L6b) | lint 0 + full reachability 0, **including WARN-level `arkts-*`** | Run `explain-errors`, then back to L2d / L3; never change semantics |
| Build (L5c) | `BUILD SUCCESSFUL` + installable | Back to L5c and check `rules/pitfalls.md` |

## Common failures
| Symptom | Cause | Action |
|---|---|---|
| `port` reports SKIP | A prerequisite flag is missing, so the stage never ran | Supply the flag; SKIP still exits 1 and is not a pass |
| SDK layout incomplete | `--sdk` is not the root containing `26.0.0/ets` | Point it at the correct SDK root |
| adapt FAIL: scan of 0 files | `--adapt-src` points at Kotlin/Java | Point it at the TS transcript directory |
| adapt exit 3 | The codemod left constructs it will not rewrite | Fix the residuals; `--allow-residuals` is a recorded exception only |
| `gen-golden` exit 3 | Two runs differ | Remove timestamps / randomness / absolute paths / unstable ordering |
| `gen-golden` exit 4 | No harness exists | Write `Main.kt` or `harness.mjs`, then rerun |
| fidelity reports MISSING | replay never covered a scenario | Add the replay scenario; do not edit the golden |
| lint/reach 0 ERROR but WARN | WARN-level `arkts-*` is also a violation | Fix the rule named by `explain-errors` |
| The second lint suddenly passes | hvigor reused its cache | Gates use a clean build; `--no-clean` is forbidden |
| Install errors 9568320 / 9568257 / 9568258 | Unsigned / profile not trusted / deviceTypes mismatch | Sign, switch to an AGC profile, align deviceTypes |
| `sign-hap` exit 2 | hap-sign-tool.jar or java is missing | Supply `--tool` and `--java` explicitly (JDK 17+) |
| `port` reports INCOMPLETE | At least one SKIP and no FAIL | Fill the prerequisites behind each SKIP; never accept it |
| `ui-skeleton` cannot find components | Not a single file, or no mappable `@Composable` | Hand over for a manual rewrite; do not widen the allowlist |
| The task pack still has `blocked` slots | An equivalent symbol is missing | Back to L3 to add the mapping, or implement by hand with a record |
| `--stages device` without `--device` | device is opt-in | Add `--device <ip:port>` or drop the stage |
| `--signed-hap` without `--bundle` | Install/launch inputs are incomplete | Add `--bundle`, and `--device` as well |

## New case checklist
0. Stack verdict and environment: `node cli/port.ts --src <project> --stages analyze` must exit 0 (the summary carries the pass line); `doctor --json` reports no FAIL (doctor physically belongs to L5c and is a precheck only); handle 2 / 5 / 6 per Step 0 and run the remaining steps only after verdict 0; take the entrypoint inventory from `ls cli` as measured.
1. Triage: `node cli/analyze-coupling.ts --root <project> --lang <id> --scoped --json`; for low-API share also run `triage-boundary`.
2. Closure: `extract-closure --out out/<case>/closure --report out/<case>/closure.json` (`--out` outside `--root`, or inside a safe subdirectory of `--root`).
3. Context: `pack-context --closure out/<case>/closure --out out/<case>/context.md --json`.
4. Harness and golden: `gen-golden --lang <id> --main cases/<case>/harness/<name>.mjs --out out/<case>/golden` (add `--src` for jvm).
5. Task pack and transcript: `transcribe-pack --closure out/<case>/closure --out out/<case>/transcription --golden out/<case>/golden/golden.json --json`, then write TS from `agentSlots`.
6. Replay and fidelity: `cases/<case>/replay.ts > out/<case>/actual.json`, and `verify-fidelity` must be 100%.
7. adapt and diff: `adapt-arkts --src <TS directory produced by L2c> --out out/<case>/adapt --ets --report out/logs/adapt-report.json --fail-on-residual` (the actual path comes from the L2c artifacts); `diff-gate --before <the same TS directory> --after out/<case>/adapt --json`; bring `residuals` to zero.
8. Project gates: `lint-arkts` + `reachability-probe` (or `check`) at 0 ERROR / 0 WARN, and `build-hap` succeeds.
9. Write to disk: `cases/<case>/README.md` with scope / commands / expected numbers / sha256 + `harness/` + `replay.*` + `golden.json`; stage external evidence with `stage-case`, logs into `out/` (gitignored).
