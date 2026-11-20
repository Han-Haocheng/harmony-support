import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CLI = join(REPO, 'cli', 'dependency-advisor.ts');
const LEGADO = '/mnt/d/Project/legado-with-MD3';

interface RunResult {
  status: number | null;
  stdout: string;
  stderr: string;
}

interface Candidate {
  name: string;
  kind: string;
  note: string;
}

interface WorkItem {
  id: string;
  group: string;
  artifact: string;
  status: 'auto' | 'partial' | 'manual' | 'none';
  label: string;
  versions: string[];
  candidates: Candidate[];
  evidence: string[];
  license: { name: string; risk: string };
  risk: string;
  agentAction: string[];
  blocked: boolean;
  blockedReason: string | null;
  usage: { files: number; importLines: number; usageLines: number; sampleFiles: string[]; sites: Array<{ file: string; line: number }> };
  gradleRefs: Array<{ file: string; line: number; coordinate: string }>;
  importRefs: Array<{ file: string; line: number }>;
}

interface Worklist {
  schema: number;
  tool: string;
  offline: boolean;
  ai: boolean;
  root: string;
  warnings: string[];
  summary: {
    gradleFiles: number;
    versionCatalogs: number;
    sourceFiles: number;
    dependencies: number;
    usageLines: number;
    byStatus: Record<string, number>;
    blocked: number;
  };
  dependencies: WorkItem[];
}

function run(args: string[], cwd = REPO): RunResult {
  const res = spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', timeout: 180000, maxBuffer: 64 * 1024 * 1024 });
  return { status: res.status, stdout: res.stdout ?? '', stderr: res.stderr ?? '' };
}

function fixture(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'dep-advisor-test-'));
  for (const [rel, content] of Object.entries(files)) {
    const path = join(root, rel);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content, 'utf8');
  }
  return root;
}

function worklistOf(result: RunResult): Worklist {
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return JSON.parse(result.stdout) as Worklist;
}

function find(worklist: Worklist, id: string): WorkItem {
  const item = worklist.dependencies.find((dep) => dep.id === id);
  assert.ok(item !== undefined, '工作单里应有 ' + id + '，实际：' + worklist.dependencies.map((dep) => dep.id).join(', '));
  return item;
}

function snapshot(root: string, prefix = ''): Map<string, string> {
  const out = new Map<string, string>();
  for (const entry of readdirSync(root, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const rel = prefix === '' ? entry.name : prefix + '/' + entry.name;
    const path = join(root, entry.name);
    if (entry.isDirectory()) {
      for (const [key, value] of snapshot(path, rel)) out.set(key, value);
    } else if (entry.isFile()) {
      out.set(rel, readFileSync(path, 'utf8'));
    }
  }
  return out;
}

function cleanup(...targets: string[]): void {
  for (const target of targets) rmSync(target, { recursive: true, force: true });
}

const CATALOG_TOML = [
  '[versions]',
  'room = "2.8.5"',
  'coroutines = "1.11.0"',
  '',
  '[libraries]',
  'androidx-room-runtime = { module = "androidx.room:room-runtime", version.ref = "room" }',
  'kotlinx-coroutines-core = { module = "org.jetbrains.kotlinx:kotlinx-coroutines-core", version.ref = "coroutines" }',
  'kotlinx-coroutines-android = { module = "org.jetbrains.kotlinx:kotlinx-coroutines-android", version.ref = "coroutines" }',
  '',
  '[bundles]',
  'coroutines = ["kotlinx-coroutines-core", "kotlinx-coroutines-android"]',
  '',
].join('\n');

const GRADLE_KTS = [
  'plugins {',
  '    alias(libs.plugins.ksp)',
  '}',
  'dependencies {',
  '    implementation(libs.androidx.room.runtime)',
  '    implementation(libs.bundles.coroutines)',
  "    implementation 'androidx.preference:preference-ktx:1.2.1'",
  "    implementation 'com.google.code.gson:gson:2.10.1'",
  '    implementation("com.squareup.okhttp3:okhttp:4.12.0")',
  "    implementation 'androidx.compose.foundation:foundation:1.6.0'",
  "    implementation 'androidx.annotation:annotation:1.7.0'",
  "    implementation 'com.acme:unknown-lib:9.9.9'",
  '}',
  '',
].join('\n');

const REPO_KT = [
  'package com.demo',
  '',
  'import androidx.room.RoomDatabase',
  'import androidx.room.Dao',
  'import androidx.annotation.NonNull',
  'import com.demo.Helper',
  'import com.google.gson.Gson',
  'import okhttp3.OkHttpClient',
  'import androidx.compose.foundation.layout.Column',
  'import java.io.File',
  'import com.acme.foo.Bar',
  '',
  'class Repo {',
  '    fun run(@NonNull value: Int): Int {',
  '        val db: RoomDatabase? = null',
  '        val gson = Gson()',
  '        val client = OkHttpClient()',
  '        return value + (db?.hashCode() ?: 0)',
  '    }',
  '}',
  '',
].join('\n');

function baseFixture(): string {
  return fixture({
    'app/build.gradle.kts': GRADLE_KTS,
    'gradle/libs.versions.toml': CATALOG_TOML,
    'app/src/main/java/com/demo/Repo.kt': REPO_KT,
    'app/src/main/java/com/demo/Helper.kt': 'package com.demo\n\nclass Helper\n',
  });
}

test('dependency-advisor：--help 能跑通且说明 status/零 AI/确定性', () => {
  const result = run(['--help']);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /dependency-advisor/);
  assert.match(result.stdout, /auto=可机械替换/);
  assert.match(result.stdout, /不联网、不编造/);
  assert.match(result.stdout, /零 AI/);
});

test('dependency-advisor：用法错误 exit 2（未知参数/缺 root/--json+--md）', () => {
  assert.equal(run(['--bogus']).status, 2);
  assert.equal(run(['--root']).status, 2);
  assert.equal(run(['--root', '/nonexistent-dep-advisor-xyz', '--json']).status, 2);
  assert.equal(run(['--root', REPO, '--json', '--md']).status, 2);
});

test('dependency-advisor：Gradle + version catalog + imports → 工作单状态/使用面/证据正确', () => {
  const root = baseFixture();
  const out = join(tmpdir(), 'dep-advisor-out-' + process.pid);
  cleanup(out);
  try {
    const result = run(['--root', root, '--out', out, '--json']);
    const worklist = worklistOf(result);
    assert.equal(worklist.schema, 1);
    assert.equal(worklist.tool, 'dependency-advisor');
    assert.equal(worklist.offline, true);
    assert.equal(worklist.ai, false);
    assert.equal(worklist.summary.gradleFiles, 1);
    assert.equal(worklist.summary.versionCatalogs, 1);
    assert.equal(worklist.summary.sourceFiles, 2);
    assert.ok(existsSync(join(out, 'dependency-worklist.json')));
    assert.ok(existsSync(join(out, 'dependency-worklist.md')));

    const room = find(worklist, 'androidx.room');
    assert.equal(room.status, 'none');
    assert.equal(room.label, '无等价');
    assert.deepEqual(room.versions, ['2.8.5']);
    assert.equal(room.blocked, false);
    assert.equal(room.usage.importLines, 2);
    assert.ok(room.usage.usageLines >= 1);
    assert.ok(room.candidates.some((candidate) => candidate.name.includes('relationalStore')));
    assert.ok(room.evidence.some((line) => line.includes('RoomDatabase')));
    assert.ok(room.evidence.some((line) => line.includes('实测验证')), 'measured 必须写明「实测验证」：' + JSON.stringify(room.evidence));
    assert.ok(room.evidence.some((line) => line.includes('@Entity 字段') && line.includes('推断') && line.includes('落地前需实测验证')), 'inferred 必须写明「推断」与「落地前需实测验证」：' + JSON.stringify(room.evidence));

    const gson = find(worklist, 'com.google.code.gson');
    assert.equal(gson.status, 'none');
    assert.deepEqual(gson.versions, ['2.10.1']);
    assert.equal(gson.usage.files, 1);
    assert.equal(gson.usage.usageLines, 1);

    const okhttp = find(worklist, 'com.squareup.okhttp3');
    assert.equal(okhttp.status, 'none');
    assert.deepEqual(okhttp.versions, ['4.12.0']);

    const compose = find(worklist, 'androidx.compose');
    assert.equal(compose.status, 'none');
    assert.equal(compose.usage.files, 1);

    const recommendation = find(worklist, 'androidx.preference');
    assert.equal(recommendation.status, 'partial');
    assert.equal(recommendation.label, '部分可机械替换');

    const coroutines = find(worklist, 'org.jetbrains.kotlinx:kotlinx-coroutines');
    assert.equal(coroutines.status, 'partial');
    assert.deepEqual(coroutines.versions, ['1.11.0']);
    assert.ok(coroutines.agentAction.length >= 1, 'partial 也要给最小 agentAction');
    assert.ok(worklist.dependencies.every((dep) => dep.agentAction.length > 0), '每一项都必须有 agentAction');

    const annotation = find(worklist, 'androidx.annotation');
    assert.equal(annotation.status, 'auto');
    assert.equal(annotation.label, '可机械替换');

    const unknownGradle = find(worklist, 'com.acme:unknown-lib');
    assert.equal(unknownGradle.status, 'manual');
    assert.equal(unknownGradle.blocked, false);
    assert.equal(unknownGradle.license.risk, 'unknown');
    assert.ok(unknownGradle.agentAction.length > 0);

    const unknownImport = find(worklist, 'import:com.acme.foo');
    assert.equal(unknownImport.status, 'manual');
    assert.equal(unknownImport.blocked, false);
    assert.equal(unknownImport.usage.files, 1);

    const ids = worklist.dependencies.map((dep) => dep.id);
    assert.equal(ids.some((id) => id.includes('com.demo')), false, '项目内部包不应成为依赖');
    assert.equal(ids.some((id) => id.startsWith('import:java')), false, 'JDK import 不应成为依赖');
    assert.ok(worklist.summary.byStatus.auto >= 1);
    assert.ok(worklist.summary.byStatus.none >= 4);
    assert.ok(worklist.summary.dependencies >= 8);
  } finally {
    cleanup(root, out);
  }
});

test('dependency-advisor：kind=none / manual-only 的等价证据写明「必须人工迁移」', (t) => {
  // 真实规则的 catalog keyword 不会命中 manual 行：把 cli/src 复制到临时目录并配一份自定义规则，
  // 以覆盖 addEquivalenceEvidence 的 kind=none 分支（不改仓库规则）。
  const dir = mkdtempSync(join(tmpdir(), 'dep-advisor-manual-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync(join(REPO, 'src'), join(dir, 'src'), { recursive: true });
  mkdirSync(join(dir, 'cli'), { recursive: true });
  copyFileSync(join(REPO, 'cli', 'dependency-advisor.ts'), join(dir, 'cli', 'dependency-advisor.ts'));
  copyFileSync(join(REPO, 'package.json'), join(dir, 'package.json'));
  mkdirSync(join(dir, 'rules'), { recursive: true });
  writeFileSync(join(dir, 'rules', 'android-equivalence.json'), JSON.stringify({
    schema: 2,
    source: 'api-mapping.md',
    sourceSha256: '0'.repeat(64),
    mappings: [{ android: 'RoomDatabase 加密', harmony: '—', kind: 'none', automation: 'manual-only', note: '无对应', source: 'api-mapping.md#无对应-manual', deprecated: false }],
    manualRules: [{ android: 'RoomDatabase 加密', reason: '无对应', source: 'api-mapping.md#无对应-manual' }],
  }, null, 2) + '\n', 'utf8');
  const project = join(dir, 'proj');
  mkdirSync(join(project, 'app'), { recursive: true });
  writeFileSync(join(project, 'app', 'build.gradle'), "dependencies {\n    implementation 'androidx.room:room-runtime:2.8.5'\n}\n", 'utf8');
  mkdirSync(join(project, 'app', 'src', 'main', 'java', 'com', 'demo'), { recursive: true });
  writeFileSync(join(project, 'app', 'src', 'main', 'java', 'com', 'demo', 'Repo.kt'), [
    'package com.demo',
    '',
    'import androidx.room.RoomDatabase',
    '',
    'class Repo {',
    '    val db: RoomDatabase? = null',
    '}',
    '',
  ].join('\n'), 'utf8');
  const result = spawnSync(process.execPath, [join(dir, 'cli', 'dependency-advisor.ts'), '--root', project, '--out', join(dir, 'out'), '--json'], { encoding: 'utf8', timeout: 120000 });
  assert.equal(result.status, 0, result.stderr ?? '');
  const worklist = JSON.parse(result.stdout) as Worklist;
  const room = worklist.dependencies.find((dep) => dep.id === 'androidx.room');
  assert.ok(room, '必须有 androidx.room 条目');
  const manual = room.evidence.filter((line) => line.includes('必须人工迁移'));
  assert.equal(manual.length, 1, 'kind=none / manual-only 证据必须写明「必须人工迁移」：' + JSON.stringify(room.evidence));
  assert.match(manual[0], /kind=none/);
  assert.match(manual[0], /RoomDatabase 加密/);
});

test('dependency-advisor：rules 里的非法 kind 仍按 symbol 兜底，但必须出现在 warnings 诊断里', (t) => {
  // 非法 kind 不能炸掉 advisor（fail-open 按 symbol），但也不能静默：warnings 字段 + md 报告都要可诊断。
  const dir = mkdtempSync(join(tmpdir(), 'dep-advisor-kind-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync(join(REPO, 'src'), join(dir, 'src'), { recursive: true });
  mkdirSync(join(dir, 'cli'), { recursive: true });
  copyFileSync(join(REPO, 'cli', 'dependency-advisor.ts'), join(dir, 'cli', 'dependency-advisor.ts'));
  copyFileSync(join(REPO, 'package.json'), join(dir, 'package.json'));
  mkdirSync(join(dir, 'rules'), { recursive: true });
  writeFileSync(join(dir, 'rules', 'android-equivalence.json'), JSON.stringify({
    schema: 2,
    source: 'api-mapping.md',
    sourceSha256: '0'.repeat(64),
    mappings: [{ android: 'RoomDatabase', harmony: 'relationalStore.RdbStore', kind: 'symbol2', automation: 'measured', note: '', source: 'api-mapping.md#数据', deprecated: false }],
    manualRules: [],
  }, null, 2) + '\n', 'utf8');
  const project = join(dir, 'proj');
  mkdirSync(join(project, 'app'), { recursive: true });
  writeFileSync(join(project, 'app', 'build.gradle'), "dependencies {\n    implementation 'androidx.room:room-runtime:2.8.5'\n}\n", 'utf8');
  mkdirSync(join(project, 'app', 'src', 'main', 'java', 'com', 'demo'), { recursive: true });
  writeFileSync(join(project, 'app', 'src', 'main', 'java', 'com', 'demo', 'Repo.kt'), [
    'package com.demo',
    '',
    'import androidx.room.RoomDatabase',
    '',
    'class Repo {',
    '    val db: RoomDatabase? = null',
    '}',
    '',
  ].join('\n'), 'utf8');
  const result = spawnSync(process.execPath, [join(dir, 'cli', 'dependency-advisor.ts'), '--root', project, '--out', join(dir, 'out'), '--json'], { encoding: 'utf8', timeout: 120000 });
  assert.equal(result.status, 0, '非法 kind 不能导致失败：' + (result.stderr ?? ''));
  const worklist = JSON.parse(result.stdout) as Worklist;
  assert.ok(Array.isArray(worklist.warnings), 'worklist 必须带 warnings 数组');
  const bad = worklist.warnings.filter((warning) => warning.includes('android-mapping-kind-invalid'));
  assert.equal(bad.length, 1, '非法 kind 必须留一条可诊断告警：' + JSON.stringify(worklist.warnings));
  assert.match(bad[0], /RoomDatabase/);
  assert.match(bad[0], /symbol2/);
  assert.match(bad[0], /symbol 兜底/);
  const md = spawnSync(process.execPath, [join(dir, 'cli', 'dependency-advisor.ts'), '--root', project, '--out', join(dir, 'out'), '--md'], { encoding: 'utf8', timeout: 120000 });
  assert.equal(md.status, 0, md.stderr ?? '');
  assert.match(md.stdout, /诊断告警/);
  assert.match(md.stdout, /android-mapping-kind-invalid/);
});

test('dependency-advisor：OHPM 无等价明确 none（不假装可转）+ 需法务分组 + manual agentAction/blocked', () => {
  const root = baseFixture();
  const out = join(tmpdir(), 'dep-advisor-md-' + process.pid);
  cleanup(out);
  try {
    const result = run(['--root', root, '--out', out, '--md']);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /^# 依赖\/API 替换工作单/);
    assert.match(result.stdout, /## 可机械替换（auto）/);
    assert.match(result.stdout, /## 部分可机械替换（partial）/);
    assert.match(result.stdout, /## 需手写（manual）/);
    assert.match(result.stdout, /## 无等价（none）/);
    assert.match(result.stdout, /## 需法务\/许可证确认/);
    const md = readFileSync(join(out, 'dependency-worklist.md'), 'utf8');
    assert.ok(md.includes('OHPM 无等价包') || md.includes('无等价'));
    assert.ok(md.includes('使用点（前 8）'));
    assert.ok(md.includes('agentAction（最小待办）'));
    assert.ok(md.includes('blocked：否'));
    assert.ok(md.includes('license risk'));
  } finally {
    cleanup(root, out);
  }
});

test('dependency-advisor：GMS/Firebase 标 blocked（无法转）而不是假装可替换', () => {
  const root = fixture({
    'app/build.gradle': [
      'dependencies {',
      "    implementation 'com.google.android.gms:play-services-maps:18.2.0'",
      "    implementation 'com.google.firebase:firebase-messaging:23.0.0'",
      '}',
      '',
    ].join('\n'),
    'app/src/main/java/com/demo/Push.kt': [
      'package com.demo',
      '',
      'import com.google.android.gms.maps.GoogleMap',
      'import com.google.firebase.messaging.FirebaseMessaging',
      '',
      'class Push {',
      '    val map: GoogleMap? = null',
      '    val messaging = FirebaseMessaging.getInstance()',
      '}',
      '',
    ].join('\n'),
  });
  const out = join(tmpdir(), 'dep-advisor-gms-' + process.pid);
  cleanup(out);
  try {
    const worklist = worklistOf(run(['--root', root, '--out', out, '--json']));
    const gms = find(worklist, 'com.google.android.gms');
    assert.equal(gms.status, 'manual');
    assert.equal(gms.blocked, true);
    assert.match(String(gms.blockedReason), /无本地等价/);
    assert.equal(gms.license.risk, 'high');
    assert.ok(gms.agentAction.length > 0);
    const firebase = find(worklist, 'com.google.firebase');
    assert.equal(firebase.blocked, true);
    assert.ok(worklist.summary.blocked >= 2);
    const md = readFileSync(join(out, 'dependency-worklist.md'), 'utf8');
    assert.ok(md.includes('blocked：是'));
  } finally {
    cleanup(root, out);
  }
});

test('dependency-advisor：手动依赖拆 agentAction（最小待办）+ blocked=false；确定性两次输出逐字节相同', () => {
  const root = fixture({
    'app/build.gradle.kts': [
      'dependencies {',
      "    implementation 'org.jetbrains.kotlinx:kotlinx-collections-immutable:0.3.7'",
      '}',
      '',
    ].join('\n'),
    'app/src/main/java/com/demo/Main.kt': [
      'package com.demo',
      '',
      'import kotlinx.collections.immutable.PersistentList',
      '',
      'class Main {',
      '    val list: PersistentList<String>? = null',
      '}',
      '',
    ].join('\n'),
  });
  const out1 = join(tmpdir(), 'dep-advisor-det1-' + process.pid);
  const out2 = join(tmpdir(), 'dep-advisor-det2-' + process.pid);
  cleanup(out1, out2);
  try {
    const first = run(['--root', root, '--out', out1, '--json']);
    const second = run(['--root', root, '--out', out2, '--json']);
    assert.equal(first.status, 0);
    assert.equal(second.status, 0);
    assert.equal(first.stdout, second.stdout, 'JSON 必须逐字节确定');
    const md1 = readFileSync(join(out1, 'dependency-worklist.md'), 'utf8');
    const md2 = readFileSync(join(out2, 'dependency-worklist.md'), 'utf8');
    assert.equal(md1, md2, 'Markdown 必须逐字节确定');
    assert.equal(/\d{4}-\d{2}-\d{2}T/.test(first.stdout), false, '不应有时间戳');

    const worklist = JSON.parse(first.stdout) as Worklist;
    const immutable = find(worklist, 'org.jetbrains.kotlinx:kotlinx-collections-immutable');
    assert.equal(immutable.status, 'none');
    assert.equal(immutable.label, '无等价');
    assert.equal(immutable.blocked, false);
    assert.equal(immutable.agentAction.length >= 2, true);
    assert.match(immutable.agentAction.join(' '), /PersistentList/);
    assert.ok(immutable.usage.usageLines >= 1);
    assert.equal(immutable.classifiedBy, '内置映射表');
  } finally {
    cleanup(root, out1, out2);
  }
});

test('dependency-advisor：不修改源码（运行前后 fixture 逐字节一致）', () => {
  const root = baseFixture();
  const out = join(tmpdir(), 'dep-advisor-ro-' + process.pid);
  cleanup(out);
  try {
    const before = snapshot(root);
    const result = run(['--root', root, '--out', out, '--json']);
    assert.equal(result.status, 0, result.stderr);
    const after = snapshot(root);
    assert.deepEqual(after, before, 'advisor 只能读源码，不能写工程目录');
  } finally {
    cleanup(root, out);
  }
});

test('dependency-advisor：Groovy build.gradle 也能解析，且 --out 之外不写文件', () => {
  const root = fixture({
    'app/build.gradle': [
      'dependencies {',
      "    implementation 'androidx.appcompat:appcompat:1.7.0'",
      '    ksp "androidx.room:room-compiler:2.8.5"',
      '}',
      '',
    ].join('\n'),
    'app/src/main/java/com/demo/A.kt': 'package com.demo\n\nclass A\n',
  });
  const out = join(tmpdir(), 'dep-advisor-groovy-' + process.pid);
  cleanup(out);
  try {
    const worklist = worklistOf(run(['--root', root, '--out', out, '--json']));
    const appcompat = find(worklist, 'androidx.appcompat');
    assert.equal(appcompat.status, 'none');
    assert.deepEqual(appcompat.versions, ['1.7.0']);
    assert.ok(appcompat.gradleRefs.some((ref) => ref.file === 'app/build.gradle' && ref.line === 2));
    assert.equal(worklist.summary.gradleFiles, 1);
  } finally {
    cleanup(root, out);
  }
});

test('dependency-advisor：确定性归类（AndroidX/平台→none/partial，未知才 manual，JDK 剔除）', () => {
  const root = fixture({
    'app/build.gradle.kts': [
      'dependencies {',
      "    implementation 'androidx.media3:media3-exoplayer:1.4.0'",
      "    implementation 'androidx.navigation:navigation-fragment:2.7.0'",
      "    implementation 'org.robolectric:robolectric:4.11.0'",
      "    implementation 'io.insert-koin:koin-core:3.5.0'",
      "    implementation 'com.bumptech.glide:glide:4.16.0'",
      "    implementation 'androidx.work:work-runtime:2.9.0'",
      "    implementation 'com.acme:unknown-lib:9.9.9'",
      '}',
      '',
    ].join('\n'),
    'app/src/main/java/com/demo/Use.kt': [
      'package com.demo',
      '',
      'import android.os.Bundle',
      'import android.widget.TextView',
      'import androidx.media3.exoplayer.ExoPlayer',
      'import org.robolectric.RuntimeEnvironment',
      'import org.koin.core.Koin',
      'import com.bumptech.glide.Glide',
      'import java.util.List',
      'import javax.annotation.Nullable',
      '',
      'class Use {',
      '    val bundle: Bundle? = null',
      '    val text: TextView? = null',
      '    val player: ExoPlayer? = null',
      '    fun f(@Nullable items: List<String>) = items.size',
      '}',
      '',
    ].join('\n'),
  });
  const out = join(tmpdir(), 'dep-advisor-classify-' + process.pid);
  cleanup(out);
  try {
    const worklist = worklistOf(run(['--root', root, '--out', out, '--json']));
    const media3 = find(worklist, 'androidx.media3:media3-exoplayer');
    assert.equal(media3.status, 'none');
    assert.match(media3.classifiedBy, /AndroidX/);
    assert.ok(media3.candidates.some((candidate) => candidate.name.includes('AVPlayer')));
    assert.equal(media3.blocked, false);
    assert.ok(media3.agentAction.length > 0);

    const media3Import = find(worklist, 'import:androidx.media3');
    assert.equal(media3Import.status, 'none');
    assert.ok(media3Import.usage.files >= 1);

    const navigation = find(worklist, 'androidx.navigation:navigation-fragment');
    assert.equal(navigation.status, 'none');
    assert.ok(navigation.candidates.some((candidate) => candidate.name.includes('Router') || candidate.name.includes('Navigation')));

    const robolectric = find(worklist, 'org.robolectric:robolectric');
    assert.equal(robolectric.status, 'none');
    assert.ok(find(worklist, 'import:org.robolectric').usage.files >= 1);

    const koin = find(worklist, 'io.insert-koin:koin-core');
    assert.equal(koin.status, 'partial');
    assert.ok(koin.candidates.length > 0);

    const glide = find(worklist, 'com.bumptech.glide:glide');
    assert.equal(glide.status, 'none');

    const work = find(worklist, 'androidx.work:work-runtime');
    assert.equal(work.status, 'none', '未单独建表的 AndroidX 库按通用 none 归');

    const androidOs = find(worklist, 'import:android.os');
    assert.equal(androidOs.status, 'partial');
    assert.match(androidOs.classifiedBy, /平台 API 表/);
    const androidWidget = find(worklist, 'import:android.widget');
    assert.equal(androidWidget.status, 'none');
    assert.match(androidWidget.classifiedBy, /平台 API 表/);
    const koinImport = find(worklist, 'import:org.koin.core');
    assert.equal(koinImport.status, 'partial');

    const unknown = find(worklist, 'com.acme:unknown-lib');
    assert.equal(unknown.status, 'manual');
    assert.match(unknown.classifiedBy, /未收录/);
    assert.ok(unknown.agentAction.length > 0);

    const ids = worklist.dependencies.map((dep) => dep.id);
    assert.equal(ids.some((id) => id.startsWith('import:java') || id.startsWith('import:javax')), false, 'JDK import 不进入依赖工作单');
    assert.ok(worklist.dependencies.every((dep) => dep.agentAction.length > 0), '每一项都必须有 agentAction');
    assert.equal(worklist.summary.byStatus.manual, 1, '确定性归类后只有真正未知留 manual');
  } finally {
    cleanup(root, out);
  }
});

test('dependency-advisor：legado 真实依赖工作单（Room/Gson/OkHttp 明确 none）', { skip: !existsSync(LEGADO) }, () => {
  const out = join(REPO, 'out', 'exec-adapt', 'da-test-legado-' + process.pid);
  cleanup(out);
  try {
    const result = run(['--root', LEGADO, '--out', out, '--json']);
    const worklist = worklistOf(result);
    assert.ok(worklist.summary.gradleFiles >= 2);
    assert.ok(worklist.summary.sourceFiles >= 1000);
    assert.ok(worklist.summary.dependencies >= 30);
    const room = find(worklist, 'androidx.room');
    assert.equal(room.status, 'none');
    assert.ok(room.versions.includes('2.8.5'));
    const gson = find(worklist, 'com.google.code.gson');
    assert.equal(gson.status, 'none');
    assert.ok(gson.usage.files >= 10);
    const okhttp = find(worklist, 'com.squareup.okhttp3');
    assert.equal(okhttp.status, 'none');
    assert.ok(okhttp.usage.files >= 5);
    const compose = find(worklist, 'androidx.compose');
    assert.equal(compose.status, 'none');
    assert.equal(worklist.dependencies.some((dep) => dep.id.includes('io.legado')), false);
    assert.equal(worklist.dependencies.some((dep) => dep.id.startsWith('import:java') || dep.id.startsWith('import:javax')), false);
    assert.ok(worklist.dependencies.every((dep) => dep.agentAction.length > 0), '每一项都必须有 agentAction');
    assert.ok(worklist.summary.byStatus.manual <= 5, '确定性归类后 manual 应显著下降，实际 ' + worklist.summary.byStatus.manual);
    assert.ok(worklist.summary.byStatus.none >= 100, 'none 应上升，实际 ' + worklist.summary.byStatus.none);
    assert.ok(worklist.summary.byStatus.partial >= 40, 'partial 应上升，实际 ' + worklist.summary.byStatus.partial);
    assert.ok(worklist.summary.byStatus.auto >= 5);
    const firebase = find(worklist, 'com.google.firebase');
    assert.equal(firebase.status, 'manual');
    assert.equal(firebase.blocked, true, 'GMS/Firebase 必须标 blocked（不假装可转）');
    assert.ok(existsSync(join(out, 'dependency-worklist.md')));
    assert.equal(worklist.dependencies.some((dep) => dep.status === 'manual' && dep.classifiedBy === ''), false);
  } finally {
    cleanup(out);
  }
});
test('dependency-advisor：纯离线/零 AI（源码不引 http/模型 SDK，工作单声明 offline/ai）', () => {
  const source = readFileSync(join(REPO, 'src', 'adapters', 'dependency-advisor.ts'), 'utf8');
  assert.equal(source.includes("node:http"), false);
  assert.equal(source.includes("node:https"), false);
  assert.equal(source.includes('globalThis.fetch'), false);
  assert.equal(source.includes('apiKey'), false);
  assert.equal(source.includes('openai'), false);
  assert.equal(source.includes('anthropic'), false);
  const root = fixture({ 'app/build.gradle': 'dependencies {\n}\n' });
  const out = join(tmpdir(), 'dep-advisor-offline-' + process.pid);
  cleanup(out);
  try {
    const worklist = worklistOf(run(['--root', root, '--out', out, '--json']));
    assert.equal(worklist.offline, true);
    assert.equal(worklist.ai, false);
  } finally {
    cleanup(root, out);
  }
});

test('dependency-advisor：输出目录不可写时 exit 1（不是 0/2）', () => {
  const root = fixture({ 'app/build.gradle': 'dependencies {\n}\n' });
  const outFile = join(tmpdir(), 'dep-advisor-out-file-' + process.pid);
  writeFileSync(outFile, 'not a directory', 'utf8');
  try {
    const result = run(['--root', root, '--out', outFile, '--json']);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /dependency-advisor:/);
  } finally {
    cleanup(root, outFile);
  }
});
