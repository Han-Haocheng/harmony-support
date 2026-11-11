#!/usr/bin/env node
/**
 * dependency-advisor —— Android 依赖/API 替换 advisor（离线、确定性、零依赖）。
 *
 * 输入：Gradle 脚本（build.gradle / build.gradle.kts / gradle/libs.versions.toml）与源码 imports。
 * 输出：dependency-worklist.json + dependency-worklist.md —— 按依赖分组，status = auto | partial | manual | none：
 *   auto    可机械替换（删依赖/换声明即可，无业务改写）
 *   partial 部分可替换（系统 API/adapter 覆盖一部分，剩余人工）
 *   manual  需手写（自研/适配层，无现成包）
 *   none    OHPM/ArkTS 无等价（不假装可转）
 * 每项附：Harmony 候选（OHPM/ArkTS/系统 API/自研）、使用面（文件/import/使用行）、证据来源、
 * 许可证与风险。映射只来自内置离线表 + rules/android-equivalence.json，**不联网、不编造**。
 *
 * 用法：
 *   node cli/dependency-advisor.ts --root <android 工程> [--out <dir>] [--json] [--md] [--help]
 *
 * 退出码：0 = 成功；1 = 扫描/写入失败；2 = 用法错误。
 * 确定性：依赖/证据/文件列表全部排序；无时间戳/随机数；源码只读不修改。
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCHEMA_VERSION = 1;
const TOOL = 'dependency-advisor';
const DEFAULT_OUT = join('out', 'dependency-advisor');
const MAX_EVIDENCE_REFS = 5;

type Status = 'auto' | 'partial' | 'manual' | 'none';
type LicenseRisk = 'low' | 'medium' | 'high' | 'unknown';

interface Candidate {
  name: string;
  kind: 'ohpm' | 'arkts' | 'system' | 'self-built' | 'none';
  note: string;
}

interface CatalogEntry {
  id: string;
  groupPrefix?: string;
  aliases?: string[];
  imports: string[];
  status: Status;
  candidates: Candidate[];
  evidence: string[];
  equivalenceKeywords?: string[];
  license: { name: string; risk: LicenseRisk };
  risk: string;
  /** manual：给 agent 的最小待办（确定性文本，不调 AI） */
  manualAction?: string[];
  /** manual：无法转（需先做产品/技术决策），与 agentAction 分开 */
  blocked?: boolean;
  blockedReason?: string;
}

const STATUS_ORDER: Status[] = ['auto', 'partial', 'manual', 'none'];
const STATUS_LABEL: Record<Status, string> = {
  auto: '可机械替换',
  partial: '部分可机械替换',
  manual: '需手写',
  none: '无等价',
};

/** 内置离线映射：只放“有依据”的候选；OHPM 没有等价包的写明 none。 */
const CATALOG: CatalogEntry[] = [
  {
    id: 'androidx.room',
    groupPrefix: 'androidx.room',
    aliases: ['androidx.room:room-runtime', 'androidx.room:room-ktx', 'androidx.room:room-compiler'],
    imports: ['androidx.room'],
    status: 'none',
    candidates: [
      { name: '@ohos.data.relationalStore', kind: 'system', note: 'RdbStore / executeSql / querySql 可承接 SQL 访问' },
      { name: '自研 DAO/实体映射层', kind: 'self-built', note: 'Room 注解、KSP 生成代码、Migration 需手写' },
    ],
    evidence: ['OHPM 无 Room 等价包', 'rules/android-equivalence.json 有 RoomDatabase→relationalStore 的 API 级映射'],
    equivalenceKeywords: ['RoomDatabase', '@Entity 字段'],
    license: { name: 'Apache-2.0', risk: 'low' },
    risk: '需重写 DAO/DDL/事务；KSP 生成代码不可直接迁移',
  },
  {
    id: 'com.google.code.gson',
    groupPrefix: 'com.google.code.gson',
    aliases: ['com.google.code.gson:gson'],
    imports: ['com.google.gson'],
    status: 'none',
    candidates: [
      { name: '@ohos.util.json', kind: 'system', note: 'JSON.parse/stringify 可替代大部分 DTO 序列化' },
      { name: '自研序列化适配层', kind: 'self-built', note: 'TypeAdapter/泛型/多态需手写' },
    ],
    evidence: ['OHPM 无 Gson 等价包'],
    license: { name: 'Apache-2.0', risk: 'low' },
    risk: '反射式 TypeAdapter/字段命名策略需手工映射',
  },
  {
    id: 'com.squareup.okhttp3',
    groupPrefix: 'com.squareup.okhttp3',
    aliases: ['com.squareup.okhttp3:okhttp', 'com.squareup.okhttp3:logging-interceptor'],
    imports: ['okhttp3'],
    status: 'none',
    candidates: [
      { name: '@ohos.net.http', kind: 'system', note: 'HTTP 请求/响应可覆盖基础调用' },
      { name: '@ohos.remoteCommunicationKit（rcp）', kind: 'system', note: '新版网络栈，按 SDK 可用性选择' },
      { name: '自研拦截器/连接池适配', kind: 'self-built', note: 'Interceptor/CookieJar/缓存策略需手写' },
    ],
    evidence: ['OHPM 无 OkHttp 等价包'],
    license: { name: 'Apache-2.0', risk: 'low' },
    risk: '拦截器链、连接池、证书校验语义需重新实现或降级',
  },
  {
    id: 'androidx.compose',
    groupPrefix: 'androidx.compose',
    imports: ['androidx.compose'],
    status: 'none',
    candidates: [
      { name: 'ArkUI 声明式 UI', kind: 'arkts', note: '布局/状态/动画按 ArkUI 重写，不能包级替换' },
      { name: '自研组件库', kind: 'self-built', note: '复用设计系统时按项目沉淀' },
    ],
    evidence: ['OHPM 无 Compose 等价包', 'UI 语义重写不在机械替换范围'],
    license: { name: 'Apache-2.0', risk: 'low' },
    risk: 'UI 结构、测量/重组语义不同；必须人工重写并走 UI 门禁',
  },
  {
    id: 'com.google.android.material',
    groupPrefix: 'com.google.android.material',
    imports: ['com.google.android.material'],
    status: 'none',
    candidates: [{ name: 'ArkUI 组件 + 主题', kind: 'arkts', note: 'Material 组件语义按 ArkUI 重写' }],
    evidence: ['OHPM 无 Material Components 等价包'],
    license: { name: 'Apache-2.0', risk: 'low' },
    risk: '组件/主题/动效需重写',
  },
  {
    id: 'androidx.appcompat',
    groupPrefix: 'androidx.appcompat',
    imports: ['androidx.appcompat'],
    status: 'none',
    candidates: [{ name: 'UIAbility + ArkUI', kind: 'arkts', note: 'AppCompatActivity 生命周期改 UIAbility' }],
    evidence: ['OHPM 无 AppCompat 等价包'],
    license: { name: 'Apache-2.0', risk: 'low' },
    risk: 'Activity/Fragment 生命周期与返回栈需重写',
  },
  {
    id: 'androidx.activity',
    groupPrefix: 'androidx.activity',
    imports: ['androidx.activity'],
    status: 'none',
    candidates: [{ name: 'UIAbility', kind: 'arkts', note: 'Activity Result/ViewModel 改 Ability 生命周期与状态管理' }],
    evidence: ['OHPM 无 Activity 等价包'],
    license: { name: 'Apache-2.0', risk: 'low' },
    risk: '结果回调/生命周期需重写',
  },
  {
    id: 'androidx.fragment',
    groupPrefix: 'androidx.fragment',
    imports: ['androidx.fragment'],
    status: 'none',
    candidates: [{ name: 'ArkUI 页面/组件', kind: 'arkts', note: 'Fragment 拆分改页面/自定义组件' }],
    evidence: ['OHPM 无 Fragment 等价包'],
    license: { name: 'Apache-2.0', risk: 'low' },
    risk: 'Fragment 生命周期/事务需重写',
  },
  {
    id: 'androidx.recyclerview',
    groupPrefix: 'androidx.recyclerview',
    imports: ['androidx.recyclerview'],
    status: 'none',
    candidates: [{ name: 'List + LazyForEach', kind: 'arkts', note: 'IDataSource/复用语义按 ArkUI 重写' }],
    evidence: ['OHPM 无 RecyclerView 等价包'],
    license: { name: 'Apache-2.0', risk: 'low' },
    risk: 'Adapter/ViewHolder/复用需重写',
  },
  {
    id: 'androidx.constraintlayout',
    groupPrefix: 'androidx.constraintlayout',
    imports: ['androidx.constraintlayout'],
    status: 'none',
    candidates: [{ name: 'ArkUI 布局（Relative/Stack/Grid）', kind: 'arkts', note: '约束布局按 ArkUI 布局重写' }],
    evidence: ['OHPM 无 ConstraintLayout 等价包'],
    license: { name: 'Apache-2.0', risk: 'low' },
    risk: '约束/比例/链式布局需重写',
  },
  {
    id: 'androidx.swiperefreshlayout',
    groupPrefix: 'androidx.swiperefreshlayout',
    imports: ['androidx.swiperefreshlayout'],
    status: 'none',
    candidates: [{ name: 'Refresh 组件', kind: 'arkts', note: '下拉刷新按 ArkUI 组件重写' }],
    evidence: ['OHPM 无 SwipeRefreshLayout 等价包'],
    license: { name: 'Apache-2.0', risk: 'low' },
    risk: '手势/刷新状态需重写',
  },
  {
    id: 'androidx.lifecycle',
    groupPrefix: 'androidx.lifecycle',
    imports: ['androidx.lifecycle'],
    status: 'partial',
    candidates: [
      { name: 'Ability 生命周期 + 内存状态容器', kind: 'arkts', note: 'ViewModel 状态可映射为页面/Ability 内状态' },
      { name: 'CoroutineRuntime adapter', kind: 'self-built', note: 'viewModelScope 的取消/调度经 adapter 收窄' },
    ],
    evidence: ['OHPM 无 Lifecycle/ViewModel 等价包', '生命周期回调可映射到 Ability/页面生命周期'],
    license: { name: 'Apache-2.0', risk: 'low' },
    risk: 'ViewModel 作用域/保存状态语义需逐处确认',
  },
  {
    id: 'androidx.preference',
    groupPrefix: 'androidx.preference',
    imports: ['androidx.preference'],
    status: 'partial',
    candidates: [
      { name: 'preferences（系统 API）', kind: 'system', note: 'getPreferences/get/put/flush 可覆盖大多数读写' },
      { name: 'SettingsStore adapter', kind: 'self-built', note: '模板见 templates/kotlin-adapters' },
    ],
    evidence: ['rules/android-equivalence.json：SharedPreferences→preferences.getPreferences'],
    equivalenceKeywords: ['SharedPreferences'],
    license: { name: 'Apache-2.0', risk: 'low' },
    risk: 'PreferenceFragment/XML 声明需改代码配置',
  },
  {
    id: 'androidx.datastore',
    groupPrefix: 'androidx.datastore',
    imports: ['androidx.datastore'],
    status: 'partial',
    candidates: [
      { name: 'preferences / relationalStore', kind: 'system', note: '键值/结构化数据分别落 prefs 或 RDB' },
      { name: '自研 DataStore adapter', kind: 'self-built', note: 'Proto/Flow 语义需手工映射' },
    ],
    evidence: ['OHPM 无 DataStore 等价包'],
    license: { name: 'Apache-2.0', risk: 'low' },
    risk: 'Proto 编解码与 Flow 观察需重写',
  },
  {
    id: 'androidx.annotation',
    groupPrefix: 'androidx.annotation',
    imports: ['androidx.annotation'],
    status: 'auto',
    candidates: [{ name: '无需依赖（注解可删除或换 ohos 注解）', kind: 'none', note: '注解无运行时语义' }],
    evidence: ['注解在转写后可删除；不需要 OHPM 包'],
    license: { name: 'Apache-2.0', risk: 'low' },
    risk: '低：仅编译期注解，删除/替换即可',
  },
  {
    id: 'androidx.profileinstaller',
    groupPrefix: 'androidx.profileinstaller',
    imports: ['androidx.profileinstaller'],
    status: 'auto',
    candidates: [{ name: '无需依赖（删除）', kind: 'none', note: 'Android 启动优化，HarmonyOS 无对应依赖' }],
    evidence: ['OHPM 无等价包；转写后无对应代码'],
    license: { name: 'Apache-2.0', risk: 'low' },
    risk: '低：删除依赖与初始化调用',
  },
  {
    id: 'androidx.core',
    groupPrefix: 'androidx.core',
    imports: ['androidx.core'],
    status: 'partial',
    candidates: [
      { name: '系统 API（util/Ability 等）', kind: 'system', note: 'Core 工具类按用途替换' },
      { name: '自研 Kotlin/TS 工具层', kind: 'self-built', note: '与业务无关的小工具可机械翻译' },
    ],
    evidence: ['OHPM 无 Core-KTX 等价包'],
    license: { name: 'Apache-2.0', risk: 'low' },
    risk: '工具类逐个判断；部分可机械替换',
  },
  {
    id: 'org.jetbrains.kotlinx:kotlinx-coroutines',
    aliases: [
      'org.jetbrains.kotlinx:kotlinx-coroutines-core',
      'org.jetbrains.kotlinx:kotlinx-coroutines-android',
      'org.jetbrains.kotlinx:kotlinx-coroutines-test',
    ],
    imports: ['kotlinx.coroutines'],
    status: 'partial',
    candidates: [
      { name: 'CoroutineRuntime adapter', kind: 'self-built', note: 'templates/kotlin-adapters：launch/withContext/async 语义收窄' },
      { name: 'taskpool / 单线程 async', kind: 'system', note: '真实并发语义需人工确认' },
    ],
    evidence: ['与语言无关的协程语义需 adapter；不能包级替换'],
    license: { name: 'Apache-2.0', risk: 'low' },
    risk: '取消/调度/异常传播语义需逐处确认（boundary 语义风险）',
  },
  {
    id: 'org.jetbrains.kotlinx:kotlinx-serialization-json',
    imports: ['kotlinx.serialization'],
    status: 'none',
    candidates: [
      { name: '@ohos.util.json', kind: 'system', note: 'JSON 解析可替代' },
      { name: '自研序列化模型', kind: 'self-built', note: '@Serializable 生成代码需重写' },
    ],
    evidence: ['OHPM 无 kotlinx.serialization 等价包'],
    license: { name: 'Apache-2.0', risk: 'low' },
    risk: '编译器插件生成的序列化器需重写',
  },
  {
    id: 'org.jetbrains.kotlinx:kotlinx-collections-immutable',
    imports: ['kotlinx.collections.immutable'],
    status: 'manual',
    candidates: [{ name: '自研不可变集合包装', kind: 'self-built', note: 'ArkTS 无标准不可变集合，按需封装' }],
    evidence: ['OHPM 无等价包；使用面较窄，可手写替换'],
    license: { name: 'Apache-2.0', risk: 'low' },
    risk: '需手写不可变集合适配',
    manualAction: [
      '把 PersistentList/PersistentMap 等用法替换为普通 Array/Map + 只读约定（按使用点逐处改）',
      '需要结构性共享时，再封装不可变集合工具层（不要逐个类型重写）',
    ],
  },
  {
    id: 'org.jetbrains.kotlin:kotlin-stdlib',
    aliases: ['org.jetbrains.kotlin:kotlin-stdlib', 'org.jetbrains.kotlin:kotlin-stdlib-jdk8'],
    imports: ['kotlin'],
    status: 'auto',
    candidates: [{ name: '无需依赖（转写为 ArkTS 源码）', kind: 'none', note: 'Kotlin 标准库 API 由转写目标语言承接' }],
    evidence: ['源码级迁移后不需要 Kotlin 运行时依赖'],
    license: { name: 'Apache-2.0', risk: 'low' },
    risk: '低：标准库调用随源码转写消失',
  },
  {
    id: 'org.jsoup:jsoup',
    groupPrefix: 'org.jsoup',
    imports: ['org.jsoup'],
    status: 'none',
    candidates: [
      { name: '自研 HTML/XML 解析', kind: 'self-built', note: '无 OHPM 等价包；按使用面手写' },
      { name: '系统 XML 解析（@ohos.xml）', kind: 'system', note: '仅覆盖严格 XML，不覆盖宽松 HTML' },
    ],
    evidence: ['OHPM 无 jsoup 等价包'],
    license: { name: 'MIT', risk: 'low' },
    risk: '选择器/CSS 解析语义需手写',
  },
  {
    id: 'com.google.android.gms',
    groupPrefix: 'com.google.android.gms',
    imports: ['com.google.android.gms'],
    status: 'manual',
    candidates: [],
    evidence: ['OHPM 无 GMS 等价包', 'GMS 为闭源 Google 服务，HarmonyOS 侧无对等 SDK'],
    license: { name: 'proprietary', risk: 'high' },
    risk: 'GMS 能力需替换为 HMS Core/系统 API；不可替换则功能不可迁移',
    blocked: true,
    blockedReason: '闭源服务依赖，无本地等价（不编造替代包）',
    manualAction: [
      '列出实际用到的 GMS 能力（地图/推送/登录/分析/广告）',
      '逐项找 HMS Core/系统 API 替代；找不到则移除该功能并保持 blocked',
    ],
  },
  {
    id: 'com.google.firebase',
    groupPrefix: 'com.google.firebase',
    imports: ['com.google.firebase'],
    status: 'manual',
    candidates: [],
    evidence: ['OHPM 无 Firebase 等价包', 'Firebase 为闭源云服务依赖，HarmonyOS 侧无对等 SDK'],
    license: { name: 'proprietary', risk: 'high' },
    risk: 'Firebase 能力需替换为 HMS Core/自建后端；不可替换则功能不可迁移',
    blocked: true,
    blockedReason: '闭源云服务依赖，无本地等价（不编造替代包）',
    manualAction: [
      '列出实际用到的 Firebase 能力（推送/登录/数据库/分析/崩溃）',
      '逐项找 HMS Core/自建服务替代；找不到则移除该功能并保持 blocked',
    ],
  },
  {
    id: 'junit:junit',
    groupPrefix: 'junit',
    imports: ['junit', 'org.junit'],
    status: 'manual',
    candidates: [{ name: 'ohos 测试框架', kind: 'system', note: '测试代码需按目标测试框架重写；不影响主包' }],
    evidence: ['测试依赖不进入 HAP 运行时'],
    license: { name: 'EPL-1.0', risk: 'medium' },
    risk: '如继续分发测试源码，需复核 EPL 义务',
    manualAction: [
      '主包迁移不需要改测试依赖；先确认测试是否随交付',
      '需要保留测试时，按 ohos 测试框架重写用例（不进入 HAP 运行时）',
    ],
  },
];

interface GradleDependency {
  coordinate: string;
  group: string;
  artifact: string;
  version: string | null;
  file: string;
  line: number;
  kind: 'direct' | 'alias' | 'bundle';
}

interface ImportUse {
  depId: string;
  file: string;
  line: number;
  simpleName: string;
}

interface WorkItem {
  id: string;
  group: string;
  artifact: string;
  status: Status;
  label: string;
  versions: string[];
  candidates: Candidate[];
  evidence: string[];
  license: { name: string; risk: LicenseRisk };
  risk: string;
  /** manual 拆分：agentAction = 最小待办；blocked = 无法转（需先决策） */
  agentAction: string[];
  blocked: boolean;
  blockedReason: string | null;
  usage: {
    files: number;
    importLines: number;
    usageLines: number;
    sampleFiles: string[];
    sites: Array<{ file: string; line: number }>;
  };
  gradleRefs: Array<{ file: string; line: number; coordinate: string }>;
  importRefs: Array<{ file: string; line: number }>;
}

/* ---------------------------------------------------------------- 参数与工具 */

interface Args {
  root: string;
  out: string;
  json: boolean;
  md: boolean;
  help: boolean;
}

const VALUE_OPTS = new Set(['root', 'out']);
const BOOL_OPTS = new Set(['json', 'md', 'help']);

function fail(message: string, code: number): never {
  console.error('dependency-advisor: ' + message);
  process.exit(code);
}

function parseArgs(argv: string[]): Args {
  const args: Args = { root: '.', out: DEFAULT_OUT, json: false, md: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === '-h' || token === '--help') { args.help = true; continue; }
    if (!token.startsWith('--')) fail('无法识别的参数：' + token, 2);
    const eq = token.indexOf('=');
    const key = eq > 2 ? token.slice(2, eq) : token.slice(2);
    const inline = eq > 2 ? token.slice(eq + 1) : null;
    if (BOOL_OPTS.has(key)) {
      if (inline !== null) fail('参数 --' + key + ' 是开关，不能带取值', 2);
      if (key === 'json') args.json = true;
      else if (key === 'md') args.md = true;
      else args.help = true;
      continue;
    }
    if (!VALUE_OPTS.has(key)) fail('未知参数：--' + key, 2);
    let value: string;
    if (inline !== null) {
      value = inline;
    } else {
      const next = argv[i + 1];
      if (next === undefined || next === '' || next.startsWith('--')) fail('参数 --' + key + ' 缺少取值', 2);
      value = next;
      i++;
    }
    if (key === 'root') args.root = value;
    else args.out = value;
  }
  if (args.json && args.md) fail('--json 与 --md 不能同时使用（stdout 只能给一种格式）', 2);
  return args;
}

const SKIP_DIRS = new Set(['build', '.git', '.gradle', '.idea', 'node_modules', 'out', '.refs', '.dsh-ops', 'dist', 'target', '.cxx', '.hvigor']);

function walkFiles(root: string, accept: (name: string) => boolean): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue;
        walk(path);
        continue;
      }
      if (entry.isFile() && accept(entry.name)) out.push(path);
    }
  };
  walk(root);
  out.sort();
  return out;
}

function relOf(root: string, path: string): string {
  return relative(root, path).split(sep).join('/');
}

function readText(path: string): string | null {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return null;
  }
}

/* ---------------------------------------------------------------- Gradle / version catalog 解析 */

const GRADLE_CONFIGS = [
  'implementation', 'api', 'compileOnly', 'runtimeOnly', 'kapt', 'ksp', 'classpath',
  'testImplementation', 'androidTestImplementation', 'debugImplementation', 'releaseImplementation',
  'coreLibraryDesugaring',
];

interface LibEntry {
  coordinate: string;
  version: string | null;
}

interface VersionCatalog {
  libraries: Map<string, LibEntry>;
  bundles: Map<string, string[]>;
}

function accessorOf(key: string): string {
  return 'libs.' + key.replace(/-/g, '.');
}

function parseVersions(text: string): Map<string, string> {
  const versions = new Map<string, string>();
  let section = '';
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) continue;
    const heading = /^\[([^\]]+)\]$/.exec(line);
    if (heading !== null) { section = heading[1].trim(); continue; }
    if (section !== 'versions') continue;
    const match = /^([A-Za-z0-9_.-]+)\s*=\s*["']([^"']+)["']/.exec(line);
    if (match !== null) versions.set(match[1], match[2]);
  }
  return versions;
}

function parseVersionCatalog(text: string): VersionCatalog {
  const versions = parseVersions(text);
  const libraries = new Map<string, LibEntry>();
  const bundles = new Map<string, string[]>();
  let section = '';
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) continue;
    const heading = /^\[([^\]]+)\]$/.exec(line);
    if (heading !== null) { section = heading[1].trim(); continue; }
    if (section === 'libraries') {
      const match = /^([A-Za-z0-9_.-]+)\s*=\s*(.+)$/.exec(line);
      if (match === null) continue;
      const key = match[1];
      const value = match[2].trim();
      const simple = /^["']([^"']+)["']$/.exec(value);
      if (simple !== null) {
        libraries.set(accessorOf(key), splitCoordinate(simple[1]));
        continue;
      }
      const moduleMatch = /module\s*=\s*["']([^"']+)["']/.exec(value);
      if (moduleMatch !== null) {
        const versionRef = /version(?:\.ref)?\s*=\s*["']([^"']+)["']/.exec(value);
        const parts = moduleMatch[1].split(':');
        libraries.set(accessorOf(key), {
          coordinate: parts.length >= 2 ? parts[0] + ':' + parts[1] : moduleMatch[1],
          version: versionRef === null ? null : (versions.get(versionRef[1]) ?? versionRef[1]),
        });
        continue;
      }
      const groupMatch = /group\s*=\s*["']([^"']+)["']/.exec(value);
      const nameMatch = /name\s*=\s*["']([^"']+)["']/.exec(value);
      if (groupMatch !== null && nameMatch !== null) {
        const versionRef = /version(?:\.ref)?\s*=\s*["']([^"']+)["']/.exec(value);
        libraries.set(accessorOf(key), {
          coordinate: groupMatch[1] + ':' + nameMatch[1],
          version: versionRef === null ? null : (versions.get(versionRef[1]) ?? versionRef[1]),
        });
      }
      continue;
    }
    if (section === 'bundles') {
      const match = /^([A-Za-z0-9_.-]+)\s*=\s*\[(.*)\]$/.exec(line);
      if (match === null) continue;
      const names = match[2].split(',').map((item) => item.trim().replace(/^["']|["']$/g, '')).filter((item) => item !== '');
      bundles.set('libs.bundles.' + match[1].replace(/-/g, '.'), names);
    }
  }
  return { libraries, bundles };
}

function splitCoordinate(value: string): LibEntry {
  const parts = value.split(':');
  if (parts.length >= 3) return { coordinate: parts[0] + ':' + parts[1], version: parts.slice(2).join(':') };
  if (parts.length === 2) return { coordinate: parts[0] + ':' + parts[1], version: null };
  return { coordinate: value, version: null };
}

function parseGradleFile(rel: string, text: string, catalog: VersionCatalog): GradleDependency[] {
  const deps: GradleDependency[] = [];
  const configs = GRADLE_CONFIGS.join('|');
  const direct = new RegExp('\\b(?:' + configs + ')\\s*[\\(\\s]\\s*[\'"]([^\'"]+)[\'"]', 'g');
  let match = direct.exec(text);
  while (match !== null) {
    const parsed = splitCoordinate(match[1]);
    if (parsed.coordinate.includes(':')) {
      deps.push({ ...parsed, group: parsed.coordinate.split(':')[0], artifact: parsed.coordinate.split(':')[1], file: rel, line: lineOfText(text, match.index), kind: 'direct' });
    }
    match = direct.exec(text);
  }
  const alias = /\blibs\.([A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)*)/g;
  match = alias.exec(text);
  while (match !== null) {
    const accessor = 'libs.' + match[1];
    const lineStart = text.lastIndexOf('\n', match.index) + 1;
    const lineEnd = text.indexOf('\n', match.index);
    const lineText = text.slice(lineStart, lineEnd < 0 ? text.length : lineEnd);
    if (match[1].startsWith('plugins.') || match[1].startsWith('versions.')) { match = alias.exec(text); continue; }
    if (!new RegExp('\\b(?:' + configs + ')\\b').test(lineText)) { match = alias.exec(text); continue; }
    const line = lineOfText(text, match.index);
    const lib = catalog.libraries.get(accessor);
    if (lib !== undefined) {
      deps.push({ coordinate: lib.coordinate, group: lib.coordinate.split(':')[0], artifact: lib.coordinate.split(':')[1], version: lib.version, file: rel, line, kind: 'alias' });
    } else {
      const bundle = catalog.bundles.get(accessor);
      if (bundle !== undefined) {
        for (const name of bundle) {
          const item = catalog.libraries.get('libs.' + name.replace(/-/g, '.'));
          if (item === undefined) continue;
          deps.push({ coordinate: item.coordinate, group: item.coordinate.split(':')[0], artifact: item.coordinate.split(':')[1], version: item.version, file: rel, line, kind: 'bundle' });
        }
      } else {
        deps.push({ coordinate: 'unresolved:' + accessor, group: 'unresolved', artifact: accessor, version: null, file: rel, line, kind: 'alias' });
      }
    }
    match = alias.exec(text);
  }
  return deps;
}

function lineOfText(text: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i++) if (text.charCodeAt(i) === 10) line++;
  return line;
}

/* ---------------------------------------------------------------- 目录匹配与源码 import 扫描 */

function matchCatalog(form: string, isImport: boolean): CatalogEntry | null {
  const lower = form.toLowerCase();
  const group = lower.split(':')[0];
  let best: CatalogEntry | null = null;
  let bestLen = -1;
  for (const entry of CATALOG) {
    const prefixes: string[] = [];
    if (isImport) {
      prefixes.push(...entry.imports);
    } else {
      if (entry.groupPrefix !== undefined) prefixes.push(entry.groupPrefix);
      if (entry.id.includes(':')) prefixes.push(entry.id);
      if (entry.aliases !== undefined) prefixes.push(...entry.aliases);
    }
    for (const prefix of prefixes) {
      const p = prefix.toLowerCase();
      const hit = isImport
        ? lower === p || lower.startsWith(p + '.')
        : p.includes(':')
          ? lower === p || lower.startsWith(p + ':')
          : group === p || group.startsWith(p + '.');
      if (hit && p.length > bestLen) { best = entry; bestLen = p.length; }
    }
  }
  return best;
}

interface SourceImport {
  dep: CatalogEntry | null;
  prefix: string;
  file: string;
  line: number;
  simpleName: string;
}

const JDK_ROOTS = new Set(['java', 'javax', 'dalvik']);

function unknownImportPrefix(segments: string[]): string {
  if (segments[0] === 'android') return segments.length >= 3 ? 'android.' + segments[1] : 'android';
  if (segments[0] === 'androidx') return segments.length >= 3 ? 'androidx.' + segments[1] : 'androidx';
  if (segments.length >= 4) return segments.slice(0, 3).join('.');
  return segments.slice(0, Math.max(1, segments.length - 1)).join('.');
}

function isOwnImport(fqn: string, ownPackages: string[]): boolean {
  for (const pkg of ownPackages) {
    if (fqn === pkg || fqn.startsWith(pkg + '.')) return true;
  }
  return false;
}

function scanImports(root: string, files: string[]): { imports: SourceImport[]; filesScanned: number; ownPackages: number } {
  const texts = new Map<string, string[]>();
  const ownPackages = new Set<string>();
  for (const path of files) {
    const text = readText(path);
    if (text === null) continue;
    const lines = text.split('\n');
    texts.set(path, lines);
    for (const line of lines) {
      const match = /^\s*package\s+([A-Za-z_][\w.]*)\s*;?/.exec(line);
      if (match !== null) ownPackages.add(match[1]);
    }
  }
  const own = Array.from(ownPackages).sort();
  const imports: SourceImport[] = [];
  for (const path of files) {
    const lines = texts.get(path);
    if (lines === undefined) continue;
    const rel = relOf(root, path);
    for (let i = 0; i < lines.length; i++) {
      const match = /^\s*import\s+(?:static\s+)?([A-Za-z_][\w.]*)\s*;?/.exec(lines[i]);
      if (match === null) continue;
      const fqn = match[1];
      const segments = fqn.split('.');
      if (JDK_ROOTS.has(segments[0])) continue;
      if (isOwnImport(fqn, own)) continue;
      const simpleName = segments[segments.length - 1];
      const entry = matchCatalog(fqn, true);
      const prefix = entry !== null ? (entry.imports[0] ?? segments.slice(0, 2).join('.')) : unknownImportPrefix(segments);
      imports.push({ dep: entry, prefix, file: rel, line: i + 1, simpleName });
    }
  }
  return { imports, filesScanned: files.length, ownPackages: own.length };
}

/* ---------------------------------------------------------------- 等价映射与工作单组装 */

const BT = String.fromCharCode(96);

interface EquivalenceRow {
  android: string;
  harmony: string;
  note: string;
  source: string;
}

interface Worklist {
  schema: number;
  tool: string;
  offline: boolean;
  ai: boolean;
  root: string;
  summary: {
    gradleFiles: number;
    versionCatalogs: number;
    sourceFiles: number;
    dependencies: number;
    usageLines: number;
    byStatus: Record<Status, number>;
    blocked: number;
  };
  dependencies: WorkItem[];
}

function loadEquivalence(): EquivalenceRow[] {
  try {
    const path = fileURLToPath(new URL('../../rules/android-equivalence.json', import.meta.url));
    if (!existsSync(path)) return [];
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as { mappings?: Array<Record<string, unknown>> };
    const rows: EquivalenceRow[] = [];
    for (const mapping of parsed.mappings ?? []) {
      if (typeof mapping.android !== 'string' || typeof mapping.harmony !== 'string') continue;
      rows.push({
        android: mapping.android,
        harmony: mapping.harmony,
        note: typeof mapping.note === 'string' ? mapping.note : '',
        source: typeof mapping.source === 'string' ? mapping.source : 'api-mapping.md',
      });
    }
    return rows;
  } catch {
    return [];
  }
}

function splitId(id: string): { group: string; artifact: string } {
  if (id.startsWith('import:')) return { group: id.slice(7), artifact: '*' };
  const index = id.indexOf(':');
  if (index < 0) return { group: id, artifact: '*' };
  return { group: id.slice(0, index), artifact: id.slice(index + 1) };
}

function emptyUsage(): WorkItem['usage'] {
  return { files: 0, importLines: 0, usageLines: 0, sampleFiles: [], sites: [] };
}

function ensureWork(items: Map<string, WorkItem>, id: string, entry: CatalogEntry | null): WorkItem {
  const existing = items.get(id);
  if (existing !== undefined) return existing;
  const parts = splitId(id);
  const item: WorkItem = entry !== null
    ? {
        id: entry.id,
        group: splitId(entry.id).group,
        artifact: splitId(entry.id).artifact,
        status: entry.status,
        label: STATUS_LABEL[entry.status],
        versions: [],
        candidates: entry.candidates.map((candidate) => ({ ...candidate })),
        evidence: entry.evidence.slice(),
        license: { ...entry.license },
        risk: entry.risk,
        agentAction: entry.status === 'manual' ? (entry.manualAction ? entry.manualAction.slice() : ['按使用点手写替换（当前无更细的离线方案）']) : [],
        blocked: entry.blocked === true,
        blockedReason: entry.blockedReason ?? null,
        usage: emptyUsage(),
        gradleRefs: [],
        importRefs: [],
      }
    : {
        id,
        group: parts.group,
        artifact: parts.artifact,
        status: 'manual',
        label: STATUS_LABEL.manual,
        versions: [],
        candidates: [],
        evidence: [id.startsWith('import:') ? '源码 import 未收录（离线映射无此依赖）' : 'Gradle 坐标未收录（离线映射无此依赖）'],
        license: { name: 'unknown', risk: 'unknown' },
        risk: '无法从离线映射判定替换路径；需人工评估是否可转',
        agentAction: ['确认该依赖能否用系统 API/自研替代；无等价则改判 none 并排除出机械替换'],
        blocked: false,
        blockedReason: null,
        usage: emptyUsage(),
        gradleRefs: [],
        importRefs: [],
      };
  items.set(id, item);
  return item;
}

function resolveCatalogForGradle(dep: GradleDependency): CatalogEntry | null {
  if (dep.coordinate.startsWith('unresolved:')) return null;
  return matchCatalog(dep.coordinate, false);
}

function resolveCatalogForImport(prefix: string): CatalogEntry | null {
  return matchCatalog(prefix, true);
}

function addEquivalenceEvidence(item: WorkItem, entry: CatalogEntry | null, rows: EquivalenceRow[]): void {
  if (entry === null || entry.equivalenceKeywords === undefined) return;
  for (const row of rows) {
    const hit = entry.equivalenceKeywords.some((keyword) => row.android === keyword || row.android.includes(keyword));
    if (!hit) continue;
    const text = 'rules/android-equivalence.json：' + row.android + ' → ' + row.harmony + (row.note === '' ? '' : '（' + row.note + '）');
    if (!item.evidence.includes(text)) item.evidence.push(text);
  }
}

function buildWorklist(rootAbs: string, rootDisplay: string): Worklist {
  const gradlePaths = walkFiles(rootAbs, (name) => name === 'build.gradle' || name === 'build.gradle.kts');
  const tomlPaths = walkFiles(rootAbs, (name) => name === 'libs.versions.toml');
  const sourcePaths = walkFiles(rootAbs, (name) => name.endsWith('.kt') || name.endsWith('.java'));
  const catalog: VersionCatalog = { libraries: new Map(), bundles: new Map() };
  for (const toml of tomlPaths) {
    const text = readText(toml);
    if (text === null) continue;
    const parsed = parseVersionCatalog(text);
    for (const [key, value] of parsed.libraries) catalog.libraries.set(key, value);
    for (const [key, value] of parsed.bundles) catalog.bundles.set(key, value);
  }
  const gradleDeps: GradleDependency[] = [];
  for (const path of gradlePaths) {
    const text = readText(path);
    if (text === null) continue;
    gradleDeps.push(...parseGradleFile(relOf(rootAbs, path), text, catalog));
  }
  const imports = scanImports(rootAbs, sourcePaths).imports;
  const equivalence = loadEquivalence();
  const items = new Map<string, WorkItem>();

  for (const dep of gradleDeps) {
    const entry = resolveCatalogForGradle(dep);
    const id = entry !== null ? entry.id : dep.coordinate;
    const item = ensureWork(items, id, entry);
    if (dep.version !== null && !item.versions.includes(dep.version)) item.versions.push(dep.version);
    item.gradleRefs.push({ file: dep.file, line: dep.line, coordinate: dep.coordinate });
    if (dep.coordinate.startsWith('unresolved:')) {
      item.blocked = true;
      item.blockedReason = 'Gradle version catalog alias 未解析（libs.versions.toml 缺少该 alias）';
      item.evidence.push('Gradle 引用了未解析的 alias：' + dep.coordinate);
    }
  }

  const importNames = new Map<string, Map<string, Set<string>>>();
  for (const imp of imports) {
    const entry = imp.dep ?? resolveCatalogForImport(imp.prefix);
    const id = entry !== null ? entry.id : 'import:' + imp.prefix;
    const item = ensureWork(items, id, entry);
    if (entry === null && item.evidence.length === 1) {
      if (imp.prefix.startsWith('android.')) {
        item.evidence = ['Android 平台 API（不是 Gradle 依赖），走源码级 API 映射'];
        item.agentAction = ['按 rules/android-equivalence.json / adapters 做源码级 API 映射，不按包机械替换'];
        item.risk = '平台 API 需逐类映射；无 OHPM 包可换';
      } else if (imp.prefix.startsWith('androidx.')) {
        item.agentAction = ['检索 OHPM/ArkTS 是否有该 AndroidX 库替代；无等价则改判 none 并人工重写'];
        item.risk = 'AndroidX 未收录库：先确认替代路径，再决定 none/manual';
      } else {
        item.agentAction = ['确认 import 来源：项目内部包/平台 API/第三方库；第三方库检索 OHPM 后登记结论（无等价→none）'];
      }
    }
    item.importRefs.push({ file: imp.file, line: imp.line });
    item.usage.importLines++;
    let byFile = importNames.get(id);
    if (byFile === undefined) { byFile = new Map(); importNames.set(id, byFile); }
    let names = byFile.get(imp.file);
    if (names === undefined) { names = new Set(); byFile.set(imp.file, names); }
    names.add(imp.simpleName);
  }

  const fileLines = new Map<string, string[]>();
  const linesOf = (file: string): string[] => {
    let lines = fileLines.get(file);
    if (lines !== undefined) return lines;
    const text = readText(join(rootAbs, file));
    lines = text === null ? [] : text.split('\n');
    fileLines.set(file, lines);
    return lines;
  };
  for (const [id, byFile] of importNames) {
    const item = items.get(id);
    if (item === undefined) continue;
    const files: string[] = [];
    for (const [file, names] of byFile) {
      files.push(file);
      const lines = linesOf(file);
      const patterns = Array.from(names).sort().map((name) => new RegExp('\\b' + name.replace(/[.*+?^\${}()|[\]\\]/g, '\\$&') + '\\b'));
      for (let i = 0; i < lines.length; i++) {
        if (/^\s*import\s/.test(lines[i])) continue;
        let hit = false;
        for (const pattern of patterns) if (pattern.test(lines[i])) { hit = true; break; }
        if (!hit) continue;
        item.usage.usageLines++;
        if (item.usage.sites.length < 20) item.usage.sites.push({ file, line: i + 1 });
      }
    }
    item.usage.files = files.length;
    item.usage.sampleFiles = files.sort().slice(0, 5);
  }

  const list = Array.from(items.values());
  for (const item of list) {
    const direct = matchCatalog(item.id, false);
    const entry = direct !== null ? direct : matchCatalog(item.id.replace(/^import:/, ''), true);
    if (entry !== null) addEquivalenceEvidence(item, entry, equivalence);
    item.gradleRefs.sort((a, b) => (a.file !== b.file ? (a.file < b.file ? -1 : 1) : a.line - b.line));
    item.importRefs.sort((a, b) => (a.file !== b.file ? (a.file < b.file ? -1 : 1) : a.line - b.line));
    item.usage.sites.sort((a, b) => (a.file !== b.file ? (a.file < b.file ? -1 : 1) : a.line - b.line));
    item.versions.sort();
  }
  list.sort((a, b) => {
    const sa = STATUS_ORDER.indexOf(a.status);
    const sb = STATUS_ORDER.indexOf(b.status);
    if (sa !== sb) return sa - sb;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  const byStatus: Record<Status, number> = { auto: 0, partial: 0, manual: 0, none: 0 };
  let usageLines = 0;
  let blocked = 0;
  for (const item of list) {
    byStatus[item.status]++;
    usageLines += item.usage.usageLines;
    if (item.blocked) blocked++;
    if (item.status === 'manual' && item.agentAction.length === 0) {
      item.agentAction.push('按使用点手写替换（' + item.usage.files + ' 文件 / ' + item.usage.importLines + ' import 行 / ' + item.usage.usageLines + ' 使用行）');
    }
  }
  return {
    schema: SCHEMA_VERSION,
    tool: TOOL,
    offline: true,
    ai: false,
    root: rootDisplay,
    summary: {
      gradleFiles: gradlePaths.length,
      versionCatalogs: tomlPaths.length,
      sourceFiles: sourcePaths.length,
      dependencies: list.length,
      usageLines,
      byStatus,
      blocked,
    },
    dependencies: list,
  };
}

/* ---------------------------------------------------------------- 输出 */

function candidateText(candidate: Candidate): string {
  return BT + candidate.name + BT + '（' + candidate.kind + '）' + (candidate.note === '' ? '' : '：' + candidate.note);
}

function renderMarkdown(worklist: Worklist): string {
  const lines: string[] = [];
  lines.push('# 依赖/API 替换工作单');
  lines.push('');
  lines.push('> 由 ' + BT + 'dependency-advisor' + BT + ' 离线生成（纯确定性、零 AI、不联网）。status 语义：**auto** 可机械替换 / **partial** 部分可替换 / **manual** 需手写 / **none** OHPM 无等价。');
  lines.push('> manual 已拆成 ' + BT + 'agentAction' + BT + '（最小待办）与 ' + BT + 'blocked' + BT + '（无法转，需先决策）；每项都带使用点/行数，供 agent 批量处理。');
  lines.push('');
  lines.push('## 汇总');
  lines.push('');
  lines.push('| 指标 | 值 |');
  lines.push('|---|---|');
  lines.push('| 扫描根 | ' + BT + worklist.root + BT + ' |');
  lines.push('| Gradle 文件 | ' + worklist.summary.gradleFiles + ' |');
  lines.push('| version catalog | ' + worklist.summary.versionCatalogs + ' |');
  lines.push('| 源码文件 | ' + worklist.summary.sourceFiles + ' |');
  lines.push('| 依赖数 | ' + worklist.summary.dependencies + ' |');
  lines.push('| auto / partial / manual / none | ' + worklist.summary.byStatus.auto + ' / ' + worklist.summary.byStatus.partial + ' / ' + worklist.summary.byStatus.manual + ' / ' + worklist.summary.byStatus.none + ' |');
  lines.push('| blocked（manual 中无法转） | ' + worklist.summary.blocked + ' |');
  lines.push('| 使用行合计 | ' + worklist.summary.usageLines + ' |');
  lines.push('');
  for (const status of STATUS_ORDER) {
    const group = worklist.dependencies.filter((item) => item.status === status);
    if (group.length === 0) continue;
    lines.push('## ' + STATUS_LABEL[status] + '（' + status + '）');
    lines.push('');
    for (const item of group) {
      lines.push('### ' + BT + item.id + BT + (item.versions.length > 0 ? '  ' + item.versions.join(', ') : ''));
      lines.push('');
      lines.push('- 使用面：' + item.usage.files + ' 文件 / ' + item.usage.importLines + ' import 行 / ' + item.usage.usageLines + ' 使用行');
      if (item.usage.sites.length > 0) {
        const sites = item.usage.sites.slice(0, 8).map((site) => BT + site.file + ':' + site.line + BT).join('、');
        lines.push('- 使用点（前 8）：' + sites);
      }
      if (item.candidates.length > 0) lines.push('- Harmony 候选：' + item.candidates.map(candidateText).join('；'));
      if (item.evidence.length > 0) lines.push('- 证据：' + item.evidence.join('；'));
      lines.push('- 许可证：' + item.license.name + '（风险 ' + item.license.risk + '）');
      if (item.risk !== '') lines.push('- 迁移风险：' + item.risk);
      if (status === 'manual') {
        lines.push('- agentAction（最小待办）：');
        for (const action of item.agentAction) lines.push('  - ' + action);
        lines.push('- blocked：' + (item.blocked ? '是' : '否') + (item.blockedReason === null ? '' : '（' + item.blockedReason + '）'));
      }
      if (item.gradleRefs.length > 0) {
        const refs = item.gradleRefs.slice(0, 3).map((ref) => BT + ref.file + ':' + ref.line + BT).join('、');
        lines.push('- Gradle 声明：' + refs);
      }
      lines.push('');
    }
  }
  const legal = worklist.dependencies.filter((item) => item.license.risk === 'high' || item.license.risk === 'unknown');
  if (legal.length > 0) {
    lines.push('## 需法务/许可证确认（license risk）');
    lines.push('');
    for (const item of legal) {
      lines.push('- ' + BT + item.id + BT + '：' + item.license.name + '（' + item.license.risk + '）' + (item.blocked ? '，且 blocked' : ''));
    }
    lines.push('');
  }
  return lines.join('\n') + '\n';
}

function renderHuman(worklist: Worklist): string {
  const lines: string[] = [];
  lines.push('依赖/API 替换工作单：' + worklist.root);
  lines.push('Gradle ' + worklist.summary.gradleFiles + ' · 源码 ' + worklist.summary.sourceFiles + ' · 依赖 ' + worklist.summary.dependencies +
    '（auto ' + worklist.summary.byStatus.auto + ' / partial ' + worklist.summary.byStatus.partial +
    ' / manual ' + worklist.summary.byStatus.manual + ' / none ' + worklist.summary.byStatus.none + '，blocked ' + worklist.summary.blocked + '）');
  const shown = worklist.dependencies.slice(0, 30);
  for (const item of shown) {
    const usage = item.usage.files + 'f/' + item.usage.importLines + 'i/' + item.usage.usageLines + 'u';
    lines.push('  [' + item.status + '] ' + item.id + (item.blocked ? ' (blocked)' : '') + '  ' + usage +
      (item.candidates.length > 0 ? '  → ' + item.candidates[0].name : ''));
  }
  if (worklist.dependencies.length > shown.length) lines.push('  … 其余 ' + (worklist.dependencies.length - shown.length) + ' 项见工作单文件');
  lines.push('输出：见 --out 目录（dependency-worklist.json / dependency-worklist.md）');
  return lines.join('\n') + '\n';
}

const USAGE = [
  'dependency-advisor —— Android 依赖/API 替换 advisor（离线、纯确定性、零 AI）',
  '',
  '用法：node cli/dependency-advisor.ts --root <android 工程> [--out <dir>] [--json|--md] [--help]',
  '',
  '  --root <dir>   要扫描的 Android 工程根目录（build.gradle/.kts、gradle/libs.versions.toml、.kt/.java）',
  '  --out <dir>    输出目录，默认 out/dependency-advisor；写 dependency-worklist.json 与 .md',
  '  --json         stdout 只输出 JSON（工作单仍写入 --out）',
  '  --md           stdout 只输出 Markdown（工作单仍写入 --out）',
  '  --help         显示本帮助，exit 0',
  '',
  'status：auto=可机械替换，partial=部分可替换，manual=需手写（拆 agentAction/blocked），none=OHPM 无等价。',
  '映射来源：内置离线表 + rules/android-equivalence.json；不联网、不编造；源码只读。',
  '确定性：依赖/证据/使用点排序，无时间戳/随机数；同一输入两次运行输出逐字节相同。',
  '退出码：0 成功；1 扫描/写入失败；2 用法错误。',
].join('\n');

function main(argv: string[]): void {
  const args = parseArgs(argv);
  if (args.help) { process.stdout.write(USAGE + '\n'); return; }
  const rootAbs = resolve(args.root);
  let isDir = false;
  try {
    isDir = statSync(rootAbs).isDirectory();
  } catch {
    fail('root 不存在：' + args.root, 2);
  }
  if (!isDir) fail('root 不是目录：' + args.root, 2);
  const worklist = buildWorklist(rootAbs, args.root);
  const outDir = resolve(args.out);
  mkdirSync(outDir, { recursive: true });
  const jsonText = JSON.stringify(worklist, null, 2) + '\n';
  const mdText = renderMarkdown(worklist);
  writeFileSync(join(outDir, 'dependency-worklist.json'), jsonText, 'utf8');
  writeFileSync(join(outDir, 'dependency-worklist.md'), mdText, 'utf8');
  if (args.json) process.stdout.write(jsonText);
  else if (args.md) process.stdout.write(mdText);
  else process.stdout.write(renderHuman(worklist));
}

try {
  main(process.argv.slice(2));
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error('dependency-advisor: ' + message);
  process.exit(1);
}
