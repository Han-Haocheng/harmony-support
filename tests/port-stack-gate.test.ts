import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

/**
 * 前置栈判定闸门（L1 detect-stack）的契约测试。
 *
 * 输入解析顺序（Lead 裁决 2026-11-21）：--stack-input（覆盖） > --src（默认） > 都没有 = exit 2。
 * 闸门默认开启，2/5/6 一律在入口 fail-closed，后续阶段一个都不跑；
 * --skip-stack-gate 仅供调试，且 stderr 与 stdout 摘要都必须可见。
 * 既有 tests/port.test.ts 的阶段机制用例在 runPort helper 里统一跳过闸门（不测栈判定）。
 */

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const portPath = join(repoRoot, 'cli', 'port.ts');
const fixtures = join(repoRoot, 'tests', 'fixtures', 'stack-gate');

interface TestHooks {
  after(fn: () => void): void;
}

interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

function makeTmp(t: TestHooks, prefix = 'apk2hap-stack-gate-'): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function runPort(args: string[], cwd: string): RunResult {
  const res = spawnSync(process.execPath, [portPath, ...args], { cwd, encoding: 'utf8' });
  return { code: res.status, stdout: res.stdout ?? '', stderr: res.stderr ?? '' };
}

function readJson(path: string): Record<string, unknown> {
  return JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
}

function gateOf(report: Record<string, unknown>): Record<string, unknown> {
  const gate = report.stackGate;
  assert.ok(gate !== null && typeof gate === 'object', '报告应包含 stackGate 字段');
  return gate as Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// 默认判 --src：5（存在 external 路线）→ 拒绝执行转写阶段
// ---------------------------------------------------------------------------

test('栈判定闸门（默认 --src）：flutter 输入 → exit 5，且不进入任何转写阶段', (t) => {
  const dir = makeTmp(t);
  const res = runPort([
    '--src', join(fixtures, 'flutter'),
    '--stages', 'adapt',
    '--adapted', 'out/adapted',
  ], dir);

  assert.equal(res.code, 5, '应透出判定器的 5：\n' + res.stdout + res.stderr);
  assert.match(res.stderr, /存在 external 路线（exit 5），port 拒绝执行转写阶段/);
  assert.match(res.stderr, /route: recompile-flutter/);
  assert.match(res.stderr, /handoff-pack: .*handoff\.json/);
  assert.match(res.stderr, /limits: /);
  assert.match(res.stderr, /后续阶段一律不执行/);

  // 转写阶段一个都没跑：既没有阶段日志，也没有阶段执行摘要
  assert.equal(existsSync(join(dir, 'out', 'logs', 'adapt.log')), false, '不得生成 adapt 阶段日志');
  assert.equal(existsSync(join(dir, 'out', 'adapted')), false, '不得创建 adapt 输出目录');
  assert.doesNotMatch(res.stdout, /^(PASS|WARN|FAIL|SKIP)\s+adapt/m, '不得出现 adapt 阶段执行记录');

  // 报告落盘：0 个阶段 + stackGate 结论 + 交接包产物
  const report = readJson(join(dir, 'out', 'port-report.json'));
  assert.equal(report.pass, false);
  assert.deepEqual(report.stages, []);
  assert.equal(report.stoppedEarly, true);
  assert.deepEqual(report.remaining, ['adapt']);
  const gate = gateOf(report);
  assert.equal(gate.exitCode, 5);
  assert.equal(gate.route, 'recompile-flutter');
  assert.equal(gate.inputSource, '--src');
  assert.ok(String(gate.handoffPath).endsWith('handoff.json'));
  assert.equal(existsSync(join(dir, 'out', 'logs', 'stack', 'handoff.json')), true);
  assert.equal(existsSync(join(dir, 'out', 'logs', 'stack', 'verdict.json')), true);
  assert.equal(existsSync(join(dir, 'out', 'logs', 'stack-gate.log')), true);
});

// ---------------------------------------------------------------------------
// 默认判 --src：2（判不了输入类型）→ 打印 requiresHuman/candidates 并 exit 2
// ---------------------------------------------------------------------------

test('栈判定闸门（默认 --src）：空目录 → exit 2，打印 requiresHuman 与 candidates', (t) => {
  const dir = makeTmp(t);
  const empty = join(dir, 'empty-input');
  mkdirSync(empty);
  const res = runPort(['--src', empty, '--stages', 'analyze'], dir);

  assert.equal(res.code, 2, '应透出判定器的 2：\n' + res.stdout + res.stderr);
  assert.match(res.stderr, /无法判定输入类型（exit 2）/);
  assert.match(res.stderr, /requiresHuman: true/);
  assert.match(res.stderr, /candidates: \(none\)/);
  assert.equal(existsSync(join(dir, 'out', 'logs', 'analyze.log')), false, '不得执行 analyze');

  const report = readJson(join(dir, 'out', 'port-report.json'));
  assert.deepEqual(report.stages, []);
  const gate = gateOf(report);
  assert.equal(gate.exitCode, 2);
  assert.equal(gate.kind, 'unknown');
  assert.equal(gate.requiresHuman, true);
  assert.equal(gate.inputSource, '--src');
});

// ---------------------------------------------------------------------------
// 默认判 --src：0（本工具执行）→ 放行，原有阶段照常跑
// ---------------------------------------------------------------------------

test('栈判定闸门（默认 --src）：android 最小夹具 → 放行并继续原有阶段', (t) => {
  const dir = makeTmp(t);
  const res = runPort([
    '--src', join(fixtures, 'android'),
    '--stages', 'analyze',
  ], dir);

  assert.notEqual(res.code, 2, '闸门不得拒绝：\n' + res.stdout + res.stderr);
  assert.notEqual(res.code, 5);
  assert.notEqual(res.code, 6);
  // 放行时 stdout 摘要必须保留可检索的通过行
  assert.match(res.stdout, /栈判定通过：route=source-translate（kind=source-tree，confidence=medium/);
  assert.match(res.stdout, /analyze/, '放行后应继续跑 analyze 阶段');

  const report = readJson(join(dir, 'out', 'port-report.json'));
  const gate = gateOf(report);
  assert.equal(gate.exitCode, 0);
  assert.equal(gate.pass, true);
  assert.equal(gate.route, 'source-translate');
  assert.equal(gate.inputSource, '--src');
  const stages = report.stages as Array<Record<string, unknown>>;
  assert.deepEqual(stages.map((stage) => stage.name), ['analyze']);
});

// ---------------------------------------------------------------------------
// 没有任何可判输入（既无 --src 也无 --stack-input）→ 输入不合法 exit 2
// ---------------------------------------------------------------------------

test('栈判定闸门：缺 --src/--stack-input → 输入不合法 exit 2', (t) => {
  const dir = makeTmp(t);
  const res = runPort(['--stages', 'fidelity'], dir);

  assert.equal(res.code, 2, '缺少判定输入应按输入不合法处理：\n' + res.stdout + res.stderr);
  assert.match(res.stderr, /输入不合法（exit 2）/);
  assert.match(res.stderr, /缺少 --src\/--stack-input/);
  assert.equal(existsSync(join(dir, 'out', 'logs', 'fidelity.log')), false, '不得执行 fidelity');

  const report = readJson(join(dir, 'out', 'port-report.json'));
  assert.deepEqual(report.stages, []);
  const gate = gateOf(report);
  assert.equal(gate.exitCode, 2);
  assert.equal(gate.inputSource, null);
});

// ---------------------------------------------------------------------------
// --stack-input 覆盖 --src（用于判 APK 或另一个工程树）
// ---------------------------------------------------------------------------

test('栈判定闸门：--stack-input 覆盖 --src（--src 是 TS 目录时仍能判出 flutter）', (t) => {
  const dir = makeTmp(t);
  const tsDir = join(dir, 'ts-src');
  mkdirSync(tsDir);
  writeFileSync(join(tsDir, 'a.ts'), 'export const a = 1;\n', 'utf8');
  const res = runPort([
    '--src', tsDir,
    '--stack-input', join(fixtures, 'flutter'),
    '--stages', 'adapt',
    '--adapted', 'out/adapted',
  ], dir);

  assert.equal(res.code, 5, '覆盖输入应判成 flutter（external）：\n' + res.stdout + res.stderr);
  assert.match(res.stderr, /route: recompile-flutter/);
  const report = readJson(join(dir, 'out', 'port-report.json'));
  const gate = gateOf(report);
  assert.equal(gate.exitCode, 5);
  assert.equal(gate.inputSource, '--stack-input');
});

// ---------------------------------------------------------------------------
// --skip-stack-gate：显式跳过，stderr 与 stdout 摘要都可见
// ---------------------------------------------------------------------------

test('--skip-stack-gate：闸门被跳过且日志可见（同一 flutter 输入不再 exit 5）', (t) => {
  const dir = makeTmp(t);
  const res = runPort([
    '--src', join(fixtures, 'flutter'),
    '--skip-stack-gate',
    '--stages', 'fidelity',
  ], dir);

  assert.notEqual(res.code, 5, '跳过闸门后不应再被 external 拦下：\n' + res.stdout + res.stderr);
  assert.match(res.stderr, /已跳过栈判定闸门/);
  assert.match(res.stdout, /已跳过栈判定闸门/);
  assert.equal(existsSync(join(dir, 'out', 'logs', 'stack-gate.log')), false, '跳过后不写闸门产物');
  assert.equal(existsSync(join(dir, 'out', 'logs', 'fidelity.log')), true, '跳过后应照常跑阶段');

  const report = readJson(join(dir, 'out', 'port-report.json'));
  assert.equal('stackGate' in report, false, '闸门未执行时报告不写 stackGate 字段');
});
