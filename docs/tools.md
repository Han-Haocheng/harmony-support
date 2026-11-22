# Tools

[Documentation index](README.md) · [简体中文](tools.zh-CN.md)

The repository exposes **32 entrypoints**: 30 TypeScript CLIs in `cli/` plus 2 Node scripts in `scripts/`. All of them run on Node >= 22 with no runtime dependencies and no build step. Every entrypoint supports `--help`; unknown or malformed options exit 2.

Reports are deterministic JSON. Unless stated otherwise, `--json` writes the report to stdout and `--report <path>` writes the same report to a file. Paths below use placeholders: `<project>` for a HarmonyOS project, `<sdk>` for the OpenHarmony SDK, `<hvigor>` for the hvigor `node_modules` directory, `<refs>` for external case evidence, and `<case>` for a case directory.

## 1. Preparation

| Entrypoint | Purpose | Key flags | Exit codes |
|---|---|---|---|
| `cli/analyze-coupling.ts` | Triage: count source files and lines that are not coupled to the original platform, compute the auto-convertible share, and rank modules. | `--root`, `--lang`, `--top`, `--json`, `--list-langs` | 0 success; 2 usage or no matching files |
| `cli/triage-boundary.ts` | Boundary-splitting triage of Kotlin files into `splittable-candidate`, `boundary-only`, `ui`, and `not-worth` using platform coupling, dependency surface, UI markers, and size; emits funnel counts and top-N candidates. | `--root`, `--json`/`--md`, `--out`, `--min-lines` (default 100), `--top` (default 8) | 0 success; 1 read/write failure; 2 usage |
| `cli/assess-conversion.ts` | Four-share conversion assessment (automated / semi-automated / manual / non-convertible) driven by `rules/conversion-share.json` v1.1; reports `ruleVersion` and `ruleSha256`; evaluates only, never converts. Defaults to the `conservative` profile (6.67 / 12.80 / 78.01 / 2.52); `broad` keeps the older v1.0 basis (11.81 / 24.66 / 60.75 / 2.78); `--production-only` narrows the denominator to 2,093 files / 402,755 lines. | `--root`, `--lang` (`jvm`), `--profile` (`broad` or `conservative`; default `conservative`), `--production-only`, `--json`/`--md`, `--out` | 0 assessment completed; 1 invariant broken (`unclassified` > 0, the four shares do not sum to 100%, `conservative` alignment fails, or `automated` exceeds the `analyze-coupling` auto share under `broad`); 2 usage |
| `cli/doctor.ts` | 13-point preflight: SDK layout, hvigor, `build-profile.json5`, version strings, `runtimeOS`, `deviceTypes`, entry files, `NODE_HOME`, environment alignment, and case data. | `--project`, `--sdk`, `--hvigor`, `--case`, `--json`, `--report` | 0 no FAIL (WARN allowed); 1 FAIL; 2 usage |
| `cli/extract-closure.ts` | Extract a minimal dependency closure from an entry. Classifies `include`, `coupled` boundaries, and `test` files; reports unresolved symbols, removable imports, and aliases. `--lang` accepts `jvm` (default) and `js-ts` (`src/closure/extract-closure.ts:249`); the `cli/` file is a thin wrapper, so grep the `src/` implementation when checking support. | `--root`, `--entry`, `--lang`, `--out`, `--allow-out-in-root`, `--report`, `--json`, `--no-package-complete`, `--no-alias`, `--force`, `--closure-mode` (default `minimal`) | 0 success; 1 unreadable entry; 2 usage |
| `cli/pack-context.ts` | Build a deterministic Markdown context pack: file list, signature index without function bodies, `F32:` markers, and fixed-name shards when over `--max-bytes`. `--lang` accepts `jvm` (default) and `js-ts` (`src/closure/pack-context.ts:37`); the `cli/` file is a thin wrapper around the `src/` implementation. | `--closure`, `--lang`, `--out`, `--max-bytes`, `--exclude`, `--no-members`, `--json`, `--report` | 0 success; 1 read failure; 2 usage |
| `cli/gen-golden.ts` | Compile and run the original implementation twice; write `golden.json` only when both runs are byte-identical. JVM uses `kotlinc`/`kotlin`; JS/TS runs a Node harness. `--manual-extractions` maps boundary symbols to stubs or replacements, copied to `<out>/.src-manual` before compilation; unresolved references fail closed and no golden is written. | `--lang` (`jvm` or `js-ts`), `--src` (JVM), `--main`, `--package`, `--manual-extractions` (JVM), `--out`, `--logs`, `--timeout`, `--json`, `--report` | 0 stable; 1 compile/run failure; 2 usage; 3 unstable output; 4 missing harness |
| `cli/transcribe-pack.ts` | Emit the transcription task package: file/symbol/signature index, Kotlin/Java semantic risks, Android→Harmony API mapping, ArkTS rules, golden scenarios, acceptance commands (fidelity/lint/reach), manual points, token budget, and an `editPlan` (`auto`/`agent`/`blocked` with agent slots and batches). Writes `transcription-task.json` plus `prompt.md`; offline and deterministic. Usage: `node cli/transcribe-pack.ts --closure <dir> --out <dir>`, or `--root <dir> --entry <file>`. | `--closure`, or `--root`+`--entry`, `--lang`, `--out` (default `out/transcription`), `--fidelity-key`, `--golden`, `--rules`, `--sdk`, `--harmony-project`, `--json`/`--md` | 0 success; 1 runtime failure; 2 usage |
| `cli/resource-map.ts` | Map Android manifest and `res` to Harmony: application/activity/service/receiver/provider → abilities/extensionAbilities, `uses-permission` → `requestPermissions`, strings/colors/plurals/string-array/dimens → element JSON; themes/styles are `manual`, drawable/layout are listed only. Writes `resource-map.json` and `REPORT.md`. Unknown attributes, permissions, and intent filters stay `manual` with the original text; the Android project is never written. Usage: `node cli/resource-map.ts --project <android-project> --out <dir>`. | `--project`, `--manifest`, `--res`, `--out` (must not exist or be empty; outside the Android project), `--report`, `--json` | 0 success; 1 read or XML parse failure; 2 usage |
| `cli/dependency-advisor.ts` | Offline dependency/API substitution advisor: scans `build.gradle(.kts)`, `gradle/libs.versions.toml`, `.kt`, and `.java`, then writes a worklist whose `status` is `auto`, `partial`, `manual`, or `none`. Built-in table plus `rules/android-equivalence.json`; no network, no invented mappings, sources read-only. Usage: `node cli/dependency-advisor.ts --root <android-project> --out <dir>`. | `--root`, `--out` (default `out/dependency-advisor`; writes `dependency-worklist.json` and `.md`), `--json`/`--md` | 0 success; 1 scan or write failure; 2 usage |

Notes:

- `extract-closure --out` may stay outside `--root` or inside a safe top-level subdirectory of it (`.refs/`, `out/`, `dist/`, `build/`); any other subdirectory requires `--allow-out-in-root`, and `--force` is equivalent but warns. The tool keeps a manifest and removes stale files it previously wrote; it never deletes unmanaged files.
- `pack-context` output contains no timestamps or absolute paths, so identical inputs produce byte-identical packs.
- `gen-golden --out` and `--logs` must be outside the source root (JVM: `--src`; JS/TS: the directory containing `--main`). `--main` must be inside `--src` (JVM), or the main class lands outside the compilation root. A missing harness produces a scaffold under `templates/` and exit 4.

## 2. Verification and adaptation

| Entrypoint | Purpose | Key flags | Exit codes |
|---|---|---|---|
| `cli/verify-fidelity.ts` | Compare golden and actual arrays item by item and scenario by scenario. A scenario present in golden and absent from actual is `MISSING` and fails. Zero comparable items reports `N/A`/`NO_ITEMS` (JSON `verdict=NO_ITEMS`, `fidelityPct=null`); `NO_ITEMS` with identical scenarios passes, while missing scenarios or structural differences still fail. | `--golden`, `--actual`, `--key`, `--items`, `--field`, `--json` | 0 100% and no missing, or `NO_ITEMS` with identical scenarios; 1 difference, missing scenario, or structural difference; 2 usage |
| `cli/adapt-arkts.ts` | Deterministic ArkTS codemod for four mechanical patterns: constructor options, copy patches, `as const` declarations, and paired type/const renames. Writes residuals rather than unsafe rewrites. | `--src`, `--out`, `--ets`, `--report`, `--json`, `--fail-on-residual` | 0 success (residual may remain); 1 transformation error; 2 usage; 3 residual with `--fail-on-residual` |
| `cli/arkts-fix.ts` | High-confidence mechanical repair of `adapt-arkts --ets` output: `as const` object plus `typeof`/`keyof` alias → `enum`; single object-type alias → `interface`. Non-target code is left untouched; zero transforms is still success. | `--src`, `--out`, `--json`, `--report`, `--dry-run`, `--no-obj-type-alias` | 0 success (zero transforms is still success); 1 rule inconsistency or read/write failure; 2 usage |
| `cli/ui-skeleton.ts` | Generate a mechanical ArkUI skeleton from one Compose file: pick the `@Composable` with the most whitelisted nodes, map a whitelisted set of layouts/controls plus a few modifiers to ArkUI, and write `<Name>.ets` plus `mapping.md`; rules come from `rules/ui-mapping.json` version 5 (sha256 `f16f546e…`). Skeleton only; pixel or behavioral equivalence is not promised. The UI main path is whole-page template replacement (9 measured patterns, component-first then template), see `rules/ui-arkui-patterns.md`. | `--src` (one `.kt`), `--out`, `--integrate`/`--out-project`, `--json`/`--md`, `--dry-run` | 0 success; 1 read/write or parse failure, or no mappable whitelisted component; 2 usage |
| `cli/diff-gate.ts` | Line-level diff between pre- and post-adaptation trees. Classifies hunks as `type-only`, `import-path`, or `needs-review`; zero dependencies. | `--before`, `--after`, `--max`, `--strict`, `--json`, `--report` | 0 no `needs-review`; 3 `needs-review`; 1 with `--strict` or read error; 2 usage |
| `cli/explain-errors.ts` | Turn hvigor logs or error JSON into rule, `file:line:col`, source excerpt, and remediation anchor. Errors without a position are listed separately. | `--log`, `--root`, `--max`, `--rule`, `--json`, `--report` | 0 read success (even with errors); 2 usage or unparsable input |
| `cli/lint-arkts.ts` | In-project hvigor build. Counts ERROR plus WARN-level `arkts-*` violations. Cleans build caches by default to prevent `UP-TO-DATE` false passes. | `--project`, `--sdk`, `--hvigor`, `--json`, `--report`, `--log`, `--log-in-project`, `--no-clean` | 0 no ArkTS errors; 1 errors or build failure; 2 usage or missing prerequisite |
| `cli/reachability-probe.ts` | Copy the project, inject imports so every `.ets` under the source root is reachable, and compile the copy. Counts ERROR plus WARN-level `arkts-*` violations. | `--project`, `--src`, `--entry`, `--sdk`, `--hvigor`, `--json`, `--report`, `--keep` | 0 no ArkTS errors; 1 errors or build failure; 2 usage or missing prerequisite |
| `cli/big-const.ts` | Scan `.ts`/`.ets` for large array, object, and string literals and report bytes, `estimatedHapBytes` (UTF-8 literal size, an approximate upper bound), preview, and suggestion. Scan only; nothing is rewritten. Usage: `node cli/big-const.ts --root <dir> --json`. | `--root`, `--threshold` (default 65536), `--ext` (default `ts,ets`), `--limit` (default 20), `--out`, `--json`/`--md`, `--loader-template` | 0 scan complete; 1 read failure; 2 usage |

The codemod's two rename-related rules are deliberately narrow: rule 3 only rewrites type positions, and cross-file renames are accepted only through `import type` when every use is a type position. Anything else becomes a residual.

## 3. Orchestration, build, and device

| Entrypoint | Purpose | Key flags | Exit codes |
|---|---|---|---|
| `cli/build-hap.ts` | Build a HAP through hvigor, keep the full log on disk, and print a short summary. The reference project produces an unsigned HAP because it has no signing configuration. | `--project`, `--mode` (`debug` or `release`), `--sdk`, `--hvigor`, `--log` | 0 `BUILD SUCCESSFUL`; 1 build failure; 2 usage or missing prerequisite |
| `cli/port.ts` | Run the nine-stage gate machine: `analyze → adapt → autofix → diff → fidelity → lint → reach → build → device`. Before stage 1 an L1 stack gate runs in-process (fail-closed, `src/inventory/detect-stack.ts`) and judges `--src` by default or `--stack-input <dir|apk>`; with neither it is a usage error. Gate artifacts: `<logs>/stack/{input,verdict,handoff}.json` and `<logs>/stack-gate.{log,json}`, with an optional `stackGate` report field. `autofix` is opt-in via `--autofix`; the fixed copy only feeds `diff`, while `lint`/`reach`/`build` still use `--project`. Fixed order, per-stage summary, logs, JSON report. Stops on FAIL unless `--continue`. | `--project`, `--case`, `--src`, `--stack-input`, `--skip-stack-gate`, `--adapted`, `--actual`, `--fidelity-key`, `--fidelity-items`, `--fidelity-field`, `--sdk`, `--hvigor`, `--stages`, `--autofix`, `--no-autofix`, `--arkts-fix-out`, `--report`, `--device`, `--signed-hap`, `--bundle`, `--ability`, `--hdc`, `--json`, `--continue`, `--strict-diff` | 0 no FAIL and no SKIP; 1 any FAIL or SKIP; 2 usage, or the stack gate cannot judge the input type (no `--src`/`--stack-input`); 5 the stack gate found an external route (transcription refused; handoff pack written); 6 nothing migratable (run refused) |
| `cli/case.ts` | Manifest-driven case runner: discovers `cases/*/case.json`, runs the declared stages or the case's own runner, and aggregates the existing gate results. | `--case`, `--stage`, `--list`, `--json`, `--report`, `--update`, `--refs`, `--sdk`, `--hvigor`, `--device`, `--continue`, `--timeout`, `--case-arg` | 0 all PASS/WARN (optional SKIP allowed); 1 FAIL; 2 usage; 3 required stage SKIP without FAIL |
| `cli/device-test.ts` | Check a device, install and launch a signed HAP, collect hilog, and take a screenshot. Installation failures are mapped to documented error codes and AGC fixes; signing is never bypassed. | `--target`, `--check`, `--hap`, `--install`, `--bundle`, `--ability`, `--screenshot`, `--hilog-filter`, `--json`, `--report`, `--log`, `--timeout`, `--hdc` | 0 all requested steps succeed; 1 any failure or timeout; 2 usage or missing `hdc` |
| `cli/check.ts` | One command: a normal `build-hap` plus a forced full-graph `reachability-probe`, printing `sourceFiles`, `entryReachable`, and `unreachable`. PASS requires both; normal build PASS with probe FAIL is a false green and FAILs, and normal build FAIL with probe PASS still FAILs. An `UP-TO-DATE` normal build is reported as a warning and the probe is authoritative. Usage: `node cli/check.ts --project <project> --sdk <sdk> --hvigor <hvigor>`. | `--project`, `--sdk`, `--hvigor`, `--src` (default `entry/src/main/ets`), `--entry` (default `pages/Index.ets`), `--timeout` (default 0 = no timeout), `--json`, `--report` (outside the project) | 0 PASS; 1 FAIL (build/probe failure or timeout); 2 usage or missing prerequisite |
| `cli/sign-hap.ts` | Sign a HAP locally with the SDK `hap-sign-tool.jar`, verify the artifact, then optionally `hdc` install, launch, and screenshot. Signing material is caller-supplied; AGC login, profile creation, and UDID registration are not automated, and signing is never bypassed. Passwords are best read via `env:VAR` and are replaced with `***` in tool output. Usage: `node cli/sign-hap.ts --hap <unsigned.hap> --profile <signed.p7b> --keystore <key.p12> --keystore-password env:VAR --key-alias <alias> --key-password env:VAR --cert <app.cer> --out <signed.hap>`. | `--hap`, `--profile`, `--keystore`, `--keystore-password`, `--key-alias`, `--key-password`, `--cert`, `--out`, `--tool`, `--java`, `--sign-alg` (default `SHA256withECDSA`), `--compatible-version` (default 9), `--install`/`--hdc`/`--bundle`, `--launch`/`--ability`, `--screenshot`, `--json`, `--report` | 0 signing and every requested step succeeded; 1 signing/install/launch/screenshot failure; 2 usage or missing prerequisite (including a missing jar or java) |

`port` also accepts these extension flags: `--allow-residuals`, `--no-ets`, `--no-replay`, `--no-explain`, `--explain-max`, `--logs`, `--mode`, `--ets-src`, `--entry`, `--lang`, `--timeout`, `--adapt-src`, `--fidelity-key`, `--fidelity-items`, `--fidelity-field`, `--device-timeout`, `--stack-input`, and `--skip-stack-gate`. `--stack-input <dir|apk>` overrides the stack-gate input (the default is `--src`); `--skip-stack-gate` skips the gate for debugging only, and the gate is on by default. The three fidelity flags pass through to `verify-fidelity`'s `--key`, `--items`, and `--field`. See `node cli/port.ts --help` for their exact semantics.

Practical notes:

- Without `--device` and `--autofix`, `port` runs seven stages; `--autofix` adds the opt-in autofix stage. The device stage exists only when `--device <host:port>` is provided.
- `autofix` only affects `diff`: it never edits `--project`, so a repaired fixed copy changes the `diff` input, not what `lint`, `reach`, or `build` compile. The stage is `SKIP` when `--adapted` is absent or its directory does not exist, and `FAIL` when `--autofix` is enabled but `cli/arkts-fix.ts` is missing.
- Without `--signed-hap`, the device stage is check-only. Install and launch require `--signed-hap` and `--bundle`.
- A `diff` warning (exit 3) is recorded as `WARN` and does not block later stages. `--strict-diff` promotes it to `FAIL`.
- `lint` and `reach` failures automatically trigger `explain-errors`. The diagnostic is informational; it does not change the stage status.
- Common device-install error codes surface as actionable messages: 9568320 (signature), 9568257, and 9568258. Error 9568276 usually means a stale installation record; uninstall first, then reinstall, rather than changing the bundle name.

## 4. Evidence and interfaces

| Entrypoint | Purpose | Key flags | Exit codes |
|---|---|---|---|
| `cli/docs-metrics.ts` | Recompute canonical numbers from case truth files and scan documents for contradictory claims. Covers fidelity, closure, transcript/adaptation sizes, error counts, codemod counts, build/signing, and coverage. | `--case`, `--refs`, `--coverage`, `--check`, `--json`, `--report` | 0 success or no mismatch; 1 `--check` mismatch; 2 usage or read failure |
| `cli/arkts-query.ts` | Local query over SDK APIs, ArkTS rules, platform limits, and Android→Harmony mappings; builds a gitignored index under `out/arkts-index` when missing. `--project` guards versions by comparing the project `compileSdkVersion` with the SDK `platformVersion`. Usage: `node cli/arkts-query.ts --sdk <sdk> --query relationalStore --kind api --json`. | `--sdk`, `--index` (default `out/arkts-index`), `--build`/`--refresh`, `--project`, `--query`, `--kind` (`api`/`rule`/`android`/`platform`/`all`), `--module`, `--android`, `--rule`, `--limit` (default 20, max 200), `--rules-dir`, `--json`, `--report` | 0 query succeeded (zero hits included); 1 index or parse failure; 2 usage or SDK/project version mismatch |
| `cli/corpus.ts` | Deterministic corpus utility with three subcommands: `sample` (head/tail/random reservoir with `--seed`, or stratified by `--key`), `filter` (repeatable `--where field=value` or `field~substring`, all ANDed), and `diff` (align by `--key` or record index; reports `same`/`diff`/`onlyA`/`onlyB`). Input formats: `jsonl`, `json`, `tsv`, `txt`. Usage: `node cli/corpus.ts sample --input <file> --n 50 --strategy random --seed 7`. | `sample --input --n --seed --strategy --key --out --format --json`/`--md`; `filter --input --where… --out --format`; `diff --a --b --key --fields --out` | 0 success or identical diff; 1 diff differences or runtime failure; 2 usage |
| `cli/ai-touch.ts` | Turn `transcribe-pack`, `dependency-advisor`, `resource-map`, and `ui-mapping` reports into an AI-touch estimate: `deterministicLines`, `agentLines`, `blockedLines`, `agentSlotCount`, `aiBatches`, `aiCallsEstimate`, and `tokensEstimate`, grouped by source and module. Reads report JSON only, never source text; no network, no AI; a missing input warns instead of failing. Usage: `node cli/ai-touch.ts --transcription <task.json> --deps <worklist.json> --out <dir>`. | `--transcription`, `--deps`, `--resource`, `--ui` (all repeatable), `--out` (writes `ai-touch.json` and `ai-touch.md`), `--json`/`--md` | 0 success (warnings allowed); 1 read or JSON parse failure; 2 usage |
| `cli/mcp-server.ts` | MCP server over JSON-RPC 2.0 on stdio. Thin wrappers around the existing CLIs; no gate logic is reimplemented. | `--cwd`, `--allow`, `--timeout` | Long-running stdio server; protocol errors are JSON-RPC errors |
| `scripts/stage-case.mjs` | Copy external case evidence into `<case>/ts` and verify sha256. Writes a deterministic `.provenance.json`; GPL-derived sources are never committed. | `--refs`, `--case`, `--dest`, `--check`, `--json` | 0 success or matching check; 1 mismatch; 2 usage |
| `scripts/acceptance.mjs` | Five-stage release regression: `stage → golden → replay → adapt → arkts-gate`. Without SDK/hvigor, `arkts-gate` is skipped; skip is not a failure. | `--refs`, `--sdk`, `--hvigor`, `--out`, `--json`, `--skip-build`, `--keep` | 0 all PASS (SKIP allowed); 1 any FAIL; 2 usage |

`docs-metrics` checks eight groups of known drift, including the 178 = 177 hard + 1 WARN error split and the codemod counts. It exits 1 on any mismatch.

## 5. MCP server

`cli/mcp-server.ts` implements JSON-RPC 2.0 over stdio: one JSON object per line. It supports `initialize`, `notifications/initialized`, `ping`, `tools/list`, and `tools/call`.

It exposes 18 tools:

```text
doctor, analyze-coupling, extract-closure, pack-context, gen-golden,
verify-fidelity, adapt-arkts, diff-gate, explain-errors, lint-arkts,
reachability-probe, build-hap, device-test, port, docs-metrics,
stage-case, acceptance, arkts_query
```

`arkts_query` keeps an underscore because MCP tool names are matched verbatim; it wraps `cli/arkts-query.ts`. The other tools use the CLI's hyphenated name.

Client configuration:

```json
{"mcpServers":{"apk2hap":{"command":"node","args":["cli/mcp-server.ts","--cwd","<repo>"]}}}
```

Error semantics: an unknown tool returns JSON-RPC `-32602`; a missing required parameter, a non-zero CLI exit, or a timeout returns `result.isError = true` with the CLI's exit code appended as `[exit N]`. `--allow` limits the exposed subset, and `--timeout` sets the per-call timeout in milliseconds.

## 6. npm scripts

There are 20 scripts. None of them requires `npm install`.

```text
coupling      doctor        closure       context       gen-golden
fidelity      adapt         diff-gate     explain       lint
reach         build         port          stage         acceptance
mcp           js-ts-case    device-test   docs-metrics  test
```

`js-ts-case` runs `cases/js-ts/run.mjs`. `stage` and `acceptance` map to the two scripts above. `test` runs the Node test suite via `node --test tests/` (scoped to `tests/` so copies under `out/` are not discovered). The rest map one-to-one to `cli/<name>.ts`. Fourteen CLIs have no npm alias and must be invoked directly: `case`, `triage-boundary`, `assess-conversion`, `arkts-fix`, `ui-skeleton`, `sign-hap`, `check`, `transcribe-pack`, `resource-map`, `dependency-advisor`, `arkts-query`, `corpus`, `ai-touch`, and `big-const`.

## 7. Conventions

- **Determinism:** stable ordering; no timestamps or absolute paths in reports; byte-identical outputs for identical inputs.
- **Logs:** stage logs default to `out/logs/`. Build logs contain the full hvigor output; stdout keeps only the summary.
- **JSON:** `--json` means stdout is valid JSON only. `--report` writes the same object to a file.
- **Dependencies:** zero. Node >= 22 strips TypeScript types directly; there is no compilation step.
