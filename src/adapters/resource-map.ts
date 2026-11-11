#!/usr/bin/env node
/**
 * resource-map —— Android 资源 / Manifest / 权限 / Ability 映射（保守，不伪造）。
 *
 * 输入 Android 工程：
 *   <project>/AndroidManifest.xml 或 <project>/app/src/main/AndroidManifest.xml
 *   <project>/res 或 <project>/app/src/main/res
 * 输出：
 *   - resource-map.json（完整映射/人工清单/冲突/缺失）
 *   - REPORT.md
 *   - 可选 Harmony 片段：module.json5.fragment、resources/<qualifier>/element/string.json|color.json
 *
 * 只写显式 --out（目录必须不存在或为空）；绝不写 Android 输入工程。
 * 退出码：0 = 成功；1 = 读取/XML 解析失败；2 = 用法错误。
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const TOOL_VERSION = '1.0.0';
const EXIT_OK = 0;
const EXIT_READ = 1;
const EXIT_USAGE = 2;

const USAGE = [
  '用法：',
  '  node cli/resource-map.ts --project <android-project> [--manifest <file>] [--res <dir>]',
  '       [--out <dir>] [--report <path.json>] [--json] [--help]',
  '',
  '输入 AndroidManifest.xml / res；输出 resource-map.json + REPORT.md（--out），可选 Harmony 片段。',
  '映射：application/activity/service/receiver/provider → abilities/extensionAbilities；uses-permission → requestPermissions；',
  'strings/colors → element JSON；themes/styles → manual；drawable/layout 只列清单不自动映射。',
  '保守：未知属性/权限/Intent filter 标 manual 并保留原文；不伪造 srcEntry/权限映射；不写 Android 工程。',
  '',
  '参数：',
  '  --project <dir>    Android 工程根（自动找 AndroidManifest.xml / res 或 app/src/main 下）',
  '  --manifest <file> 显式 Manifest（相对 cwd 或绝对）',
  '  --res <dir>       显式 res 目录（相对 cwd 或绝对）',
  '  --out <dir>        写映射报告与 Harmony 片段（目录必须不存在或为空；不得位于 Android 工程内）',
  '  --report <path>    额外写 JSON 报告',
  '  --json             stdout 输出完整 JSON',
  '  --help, -h         显示本帮助',
  '',
  '退出码：0 = 成功；1 = 读取/XML 解析失败；2 = 用法错误',
].join('\n');

interface RawCli {
  [key: string]: string | boolean;
}

interface XmlNode {
  tag: string;
  attrs: Record<string, string>;
  children: XmlNode[];
  text: string;
  line: number;
  raw: string;
}

interface ManualItem {
  kind: string;
  source: string;
  reason: string;
  raw?: string;
}

interface ConflictItem {
  kind: string;
  qualifier: string;
  name: string;
  reason: string;
  action: string;
  values: string[];
}

interface AbilityItem {
  name: string;
  kind: 'activity' | 'service' | 'receiver' | 'provider';
  androidName: string;
  exported?: boolean;
  enabled?: boolean;
  label?: string;
  icon?: string;
  skills: Array<{ entities?: string[]; actions?: string[] }>;
  srcEntry: null;
  srcEntryStatus: 'manual';
  unknownAttributes: Array<{ name: string; value: string }>;
  raw: string;
}

interface ResourceEntry {
  name: string;
  value: string;
  file: string;
  line: number;
  manual?: boolean;
  note?: string;
}

interface ResourceBucket {
  qualifier: string;
  values: ResourceEntry[];
  conflicts: ConflictItem[];
}

interface MapReport {
  tool: string;
  version: string;
  project: string;
  manifest: string;
  res: string;
  summary: Record<string, number>;
  module: {
    requestPermissions: Array<{ name: string; source: string }>;
    abilities: AbilityItem[];
    extensionAbilities: AbilityItem[];
    application: Record<string, unknown> | null;
    mainElement: string | null;
    notes: string[];
  };
  resources: {
    strings: ResourceBucket[];
    colors: ResourceBucket[];
  };
  manual: ManualItem[];
  conflicts: ConflictItem[];
  missing: string[];
  agentActions: AgentAction[];
  unsupported: {
    drawables: string[];
    layouts: string[];
    mipmaps: string[];
    others: string[];
  };
}

class ReadFailure extends Error {}

const VALUE_OPTS = new Set(['project', 'manifest', 'res', 'out', 'report']);
const BOOL_OPTS = new Set(['json', 'help']);
const MANIFEST_ATTRS = new Set(['android:name', 'android:exported', 'android:enabled', 'android:label', 'android:icon']);
const COMPONENT_KNOWN_ATTRS = new Set([
  'android:name', 'android:exported', 'android:enabled', 'android:label', 'android:icon',
]);
const PERMISSION_MAP: Record<string, string> = {
  'android.permission.INTERNET': 'ohos.permission.INTERNET',
  'android.permission.ACCESS_NETWORK_STATE': 'ohos.permission.GET_NETWORK_INFO',
  'android.permission.ACCESS_WIFI_STATE': 'ohos.permission.GET_WIFI_INFO',
  'android.permission.CAMERA': 'ohos.permission.CAMERA',
  'android.permission.RECORD_AUDIO': 'ohos.permission.MICROPHONE',
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function failUsage(message: string): never {
  console.error('resource-map: ' + message);
  console.error('用法见：node cli/resource-map.ts --help');
  process.exit(EXIT_USAGE);
}

function parseArgs(argv: string[]): RawCli {
  const raw: RawCli = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === '-h' || token === '--help') { raw.help = true; continue; }
    if (!token.startsWith('--')) failUsage('无法识别的参数：' + token);
    const eq = token.indexOf('=');
    if (eq > 2) {
      const key = token.slice(2, eq);
      const value = token.slice(eq + 1);
      if (!VALUE_OPTS.has(key)) failUsage('未知参数：--' + key);
      if (value === '') failUsage('参数 --' + key + ' 不能为空');
      raw[key] = value;
      continue;
    }
    const key = token.slice(2);
    if (BOOL_OPTS.has(key)) { raw[key] = true; continue; }
    if (!VALUE_OPTS.has(key)) failUsage('未知参数：--' + key);
    const next = argv[i + 1];
    if (next === undefined || next === '' || next.startsWith('--')) failUsage('参数 --' + key + ' 缺少取值');
    raw[key] = next;
    i++;
  }
  return raw;
}

function optional(raw: RawCli, key: string): string | null {
  const value = raw[key];
  return typeof value === 'string' ? value : null;
}

function isDirectory(path: string): boolean {
  try { return statSync(path).isDirectory(); } catch { return false; }
}

function isFile(path: string): boolean {
  try { return statSync(path).isFile(); } catch { return false; }
}

function isWithin(child: string, parent: string): boolean {
  if (child === parent) return true;
  const prefix = parent.endsWith(sep) ? parent : parent + sep;
  return child.startsWith(prefix);
}

function relPath(cwd: string, path: string): string {
  const rel = relative(cwd, path);
  if (rel === '' || rel.startsWith('..') || rel.startsWith('/')) return path.split(sep).join('/');
  return rel.split(sep).join('/');
}

function decodeEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#([0-9]+);/g, (_m, dec: string) => String.fromCodePoint(Number.parseInt(dec, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function countNewlines(text: string, start: number, end: number): number {
  let count = 0;
  for (let i = start; i < end && i < text.length; i++) if (text[i] === '\n') count++;
  return count;
}

function parseXml(text: string, file: string): XmlNode {
  const stack: XmlNode[] = [];
  let root: XmlNode | null = null;
  let i = 0;
  let line = 1;
  const appendText = (value: string): void => {
    if (stack.length > 0) stack[stack.length - 1].text += value;
  };
  while (i < text.length) {
    const lt = text.indexOf('<', i);
    if (lt < 0) {
      appendText(decodeEntities(text.slice(i)));
      break;
    }
    if (lt > i) {
      const chunk = text.slice(i, lt);
      appendText(decodeEntities(chunk));
      line += countNewlines(text, i, lt);
    }
    if (text.startsWith('<!--', lt)) {
      const end = text.indexOf('-->', lt + 4);
      if (end < 0) throw new ReadFailure('XML 注释未闭合：' + file);
      line += countNewlines(text, lt, end + 3);
      i = end + 3;
      continue;
    }
    if (text.startsWith('<![CDATA[', lt)) {
      const end = text.indexOf(']]>', lt + 9);
      if (end < 0) throw new ReadFailure('CDATA 未闭合：' + file);
      appendText(text.slice(lt + 9, end));
      line += countNewlines(text, lt, end + 3);
      i = end + 3;
      continue;
    }
    if (text.startsWith('<?', lt)) {
      const end = text.indexOf('?>', lt + 2);
      if (end < 0) throw new ReadFailure('XML 处理指令未闭合：' + file);
      line += countNewlines(text, lt, end + 2);
      i = end + 2;
      continue;
    }
    if (text.startsWith('<!', lt)) {
      const end = text.indexOf('>', lt + 2);
      if (end < 0) throw new ReadFailure('XML 声明未闭合：' + file);
      line += countNewlines(text, lt, end + 1);
      i = end + 1;
      continue;
    }
    const end = text.indexOf('>', lt + 1);
    if (end < 0) throw new ReadFailure('XML 标签未闭合：' + file);
    const raw = text.slice(lt, end + 1);
    const tagLine = line;
    line += countNewlines(text, lt, end + 1);
    if (raw.startsWith('</')) {
      const name = raw.slice(2, -1).trim();
      const node = stack.pop();
      if (node === undefined || node.tag !== name) throw new ReadFailure('XML 闭合标签不匹配：' + name + ' @' + file + ':' + tagLine);
      i = end + 1;
      continue;
    }
    const selfClosing = raw.endsWith('/>');
    const body = raw.slice(1, selfClosing ? -2 : -1).trim();
    const nameMatch = /^([A-Za-z_][A-Za-z0-9_.:-]*)/.exec(body);
    if (nameMatch === null) throw new ReadFailure('XML 标签名非法 @' + file + ':' + tagLine);
    const tag = nameMatch[1];
    const attrs: Record<string, string> = {};
    const attrRegex = /([A-Za-z_][A-Za-z0-9_.:-]*)\s*=\s*("([^"]*)"|'([^']*)')/g;
    for (const match of body.matchAll(attrRegex)) attrs[match[1]] = decodeEntities(match[3] ?? match[4] ?? '');
    const node: XmlNode = { tag, attrs, children: [], text: '', line: tagLine, raw };
    if (stack.length > 0) stack[stack.length - 1].children.push(node);
    else if (root === null) root = node;
    else throw new ReadFailure('XML 存在多个根节点 @' + file + ':' + tagLine);
    if (!selfClosing) stack.push(node);
    i = end + 1;
  }
  if (stack.length > 0) throw new ReadFailure('XML 标签未闭合：' + stack[stack.length - 1].tag + ' @' + file);
  if (root === null) throw new ReadFailure('XML 没有根节点：' + file);
  return root;
}

function findChild(node: XmlNode, tag: string): XmlNode | null {
  return node.children.find((child) => child.tag === tag) ?? null;
}

function childrenOf(node: XmlNode, tag: string): XmlNode[] {
  return node.children.filter((child) => child.tag === tag);
}

function flattenXmlText(node: XmlNode): string {
  let text = node.text;
  for (const child of node.children) text += flattenXmlText(child);
  return text;
}

function unescapeAndroidString(value: string): string {
  return value
    .replace(/\\n/g, '\n')
    .replace(/\\t/g, '\t')
    .replace(/\\r/g, '\r')
    .replace(/\\(['"\\])/g, '$1')
    .replace(/\\u([0-9a-fA-F]{4})/g, (_m, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)));
}

function mapResourceRef(value: string): string | null {
  const match = /^@(string|color|drawable|mipmap)\/([A-Za-z0-9_.]+)$/.exec(value.trim());
  if (match === null) return null;
  if (match[1] === 'string') return '$string:' + match[2];
  if (match[1] === 'color') return '$color:' + match[2];
  return '$media:' + match[2];
}

function componentKind(tag: string): AbilityItem['kind'] | null {
  if (tag === 'activity' || tag === 'activity-alias') return 'activity';
  if (tag === 'service') return 'service';
  if (tag === 'receiver') return 'receiver';
  if (tag === 'provider') return 'provider';
  return null;
}

function simpleComponentName(androidName: string, fallback: string): string {
  const cleaned = androidName.trim();
  if (cleaned === '') return fallback;
  const withoutLeadingDot = cleaned.startsWith('.') ? cleaned.slice(1) : cleaned;
  const segments = withoutLeadingDot.split('.');
  const last = segments[segments.length - 1];
  return last === '' ? fallback : last;
}

function mapSkills(component: XmlNode, manual: ManualItem[], agentActions: AgentAction[]): Array<{ entities?: string[]; actions?: string[] }> {
  const skills: Array<{ entities?: string[]; actions?: string[] }> = [];
  for (const filter of childrenOf(component, 'intent-filter')) {
    const actions = childrenOf(filter, 'action').map((node) => node.attrs['android:name'] ?? '').filter((value) => value !== '');
    const categories = childrenOf(filter, 'category').map((node) => node.attrs['android:name'] ?? '').filter((value) => value !== '');
    const isLauncher = actions.includes('android.intent.action.MAIN') && categories.includes('android.intent.category.LAUNCHER');
    if (isLauncher) {
      skills.push({ entities: ['entity.system.home'], actions: ['action.system.home'] });
      const extraActions = actions.filter((value) => value !== 'android.intent.action.MAIN');
      const extraCategories = categories.filter((value) => value !== 'android.intent.category.LAUNCHER');
      if (extraActions.length > 0 || extraCategories.length > 0) {
        const source = component.attrs['android:name'] ?? component.tag;
        manual.push({
          kind: 'intent-filter-extra',
          source,
          reason: 'launcher filter 的额外 action/category 无确定 Harmony skills 映射：' +
            [...extraActions, ...extraCategories].join(', '),
          raw: filter.raw,
        });
      }
      continue;
    }
    manual.push({
      kind: 'intent-filter',
      source: component.attrs['android:name'] ?? component.tag,
      reason: '非 MAIN/LAUNCHER 的 intent-filter 需 agent 映射到 skills：actions=[' + actions.join(', ') +
        '] categories=[' + categories.join(', ') + ']',
      raw: filter.raw,
    });
    agentActions.push({
      id: 'intent-filter:' + (component.attrs['android:name'] ?? component.tag) + ':' + actions.join('|') + ':' + categories.join('|'),
      action: 'map-intent-filter-to-skills',
      reason: '无确定 Harmony skills 映射',
      source: filter.raw,
    });
  }
  return skills;
}

interface ManifestResult {
  module: MapReport['module'];
  manual: ManualItem[];
  conflicts: ConflictItem[];
  agentActions: AgentAction[];
  summary: Record<string, number>;
  missing: string[];
}

function mapManifest(manifest: XmlNode, manifestRel: string): ManifestResult {
  const manual: ManualItem[] = [];
  const conflicts: ConflictItem[] = [];
  const agentActions: AgentAction[] = [];
  const abilities: AbilityItem[] = [];
  const extensionAbilities: AbilityItem[] = [];
  const requestPermissions: Array<{ name: string; source: string }> = [];
  const missing: string[] = [];
  const pkg = manifest.attrs['package'] ?? '';
  if (pkg === '') {
    missing.push('manifest 没有 package 属性：srcEntry/类名映射需 agent 确认');
    agentActions.push({
      id: 'manifest:package',
      action: 'confirm-android-package',
      reason: 'Manifest 没有 package 属性，无法确定类全名与 ArkTS 目录',
    });
  }
  const application = findChild(manifest, 'application');
  let applicationOut: Record<string, unknown> | null = null;
  if (application === null) {
    missing.push('Manifest 缺少 <application>');
  } else {
    const appName = application.attrs['android:name'] ?? '';
    const appLabelRaw = application.attrs['android:label'];
    const appIconRaw = application.attrs['android:icon'];
    const appLabel = appLabelRaw === undefined ? null : mapResourceRef(appLabelRaw);
    const appIcon = appIconRaw === undefined ? null : mapResourceRef(appIconRaw);
    applicationOut = {
      androidName: appName,
      name: simpleComponentName(appName, 'App'),
      label: appLabel,
      icon: appIcon,
    };
    if (appLabelRaw !== undefined && appLabel === null) {
      manual.push({ kind: 'application-label', source: 'application', reason: 'label 无法自动映射：' + appLabelRaw, raw: application.raw });
      agentActions.push({
        id: 'application-label',
        action: 'map-application-label',
        reason: 'Application label 不是 @string 引用或无法映射',
        source: application.raw,
      });
    }
    if (appIconRaw !== undefined && appIcon === null) {
      manual.push({ kind: 'application-icon', source: 'application', reason: 'icon 无法自动映射：' + appIconRaw, raw: application.raw });
      agentActions.push({
        id: 'application-icon',
        action: 'map-application-icon',
        reason: 'Application icon 不是 @mipmap/@drawable 引用或无法映射',
        source: application.raw,
      });
    }
    for (const [name, value] of Object.entries(application.attrs)) {
      if (name === 'android:name' || name === 'android:label' || name === 'android:icon') continue;
      manual.push({
        kind: 'application-attribute',
        source: 'application',
        reason: 'application 属性无确定 module.json5 映射：' + name + '=' + value,
        raw: application.raw,
      });
    }
    agentActions.push({
      id: 'application:' + (appName === '' ? 'App' : appName),
      action: 'map-application-to-entry-ability-stage',
      reason: 'Android Application 类需 agent 决定映射到 EntryAbility/AbilityStage 或删除',
    });
  }

  for (const permissionNode of childrenOf(manifest, 'uses-permission')) {
    const androidName = permissionNode.attrs['android:name'] ?? '';
    if (androidName === '') {
      manual.push({ kind: 'permission', source: 'uses-permission', reason: 'uses-permission 缺少 android:name', raw: permissionNode.raw });
      continue;
    }
    const mapped = PERMISSION_MAP[androidName];
    if (mapped !== undefined) {
      if (!requestPermissions.some((entry) => entry.name === mapped)) {
        requestPermissions.push({ name: mapped, source: androidName });
      }
      const unknownAttrs = Object.keys(permissionNode.attrs).filter((name) => name !== 'android:name');
      for (const attr of unknownAttrs) {
        manual.push({
          kind: 'permission-attribute',
          source: androidName,
          reason: '权限属性无确定映射：' + attr + '=' + permissionNode.attrs[attr],
          raw: permissionNode.raw,
        });
      }
      if (unknownAttrs.length > 0) {
        agentActions.push({
          id: 'permission-attr:' + androidName,
          action: 'decide-permission-attributes',
          reason: '权限含 maxSdkVersion 等属性，需 agent 决定是否保留/条件申请',
          source: permissionNode.raw,
        });
      }
      continue;
    }
    manual.push({
      kind: 'permission',
      source: androidName,
      reason: '无确定 OHOS 权限映射（不猜）',
      raw: permissionNode.raw,
    });
    agentActions.push({
      id: 'permission:' + androidName,
      action: 'confirm-ohos-permission',
      reason: '无确定 OHOS 权限映射',
      source: permissionNode.raw,
    });
  }

  for (const featureNode of childrenOf(manifest, 'uses-feature')) {
    manual.push({
      kind: 'uses-feature',
      source: featureNode.attrs['android:name'] ?? 'uses-feature',
      reason: 'uses-feature 需 agent 判断 deviceTypes/能力声明',
      raw: featureNode.raw,
    });
    agentActions.push({
      id: 'uses-feature:' + (featureNode.attrs['android:name'] ?? 'unknown'),
      action: 'decide-device-feature',
      reason: 'Android uses-feature 无直接 module.json5 deviceTypes 映射',
      source: featureNode.raw,
    });
  }

  const launcherCandidates: Array<{ name: string; enabled: boolean }> = [];
  if (application !== null) {
    for (const component of application.children) {
      const kind = componentKind(component.tag);
      if (kind === null) continue;
      const androidName = component.attrs['android:name'] ?? '';
      const name = simpleComponentName(androidName, component.tag + abilities.length);
      const exportedRaw = component.attrs['android:exported'];
      const exported = exportedRaw === undefined ? undefined : exportedRaw === 'true';
      const enabledRaw = component.attrs['android:enabled'];
      const enabled = enabledRaw === undefined ? undefined : enabledRaw === 'true';
      const labelRaw = component.attrs['android:label'];
      const iconRaw = component.attrs['android:icon'];
      const label = labelRaw === undefined ? undefined : (mapResourceRef(labelRaw) ?? undefined);
      const icon = iconRaw === undefined ? undefined : (mapResourceRef(iconRaw) ?? undefined);
      if (labelRaw !== undefined && label === undefined) {
        manual.push({ kind: kind + '-label', source: androidName, reason: 'label 引用无法自动映射：' + labelRaw, raw: component.raw });
      }
      if (iconRaw !== undefined && icon === undefined) {
        manual.push({ kind: kind + '-icon', source: androidName, reason: 'icon 引用无法自动映射：' + iconRaw, raw: component.raw });
      }
      const unknownAttributes: Array<{ name: string; value: string }> = [];
      for (const [attr, value] of Object.entries(component.attrs)) {
        if (COMPONENT_KNOWN_ATTRS.has(attr)) continue;
        unknownAttributes.push({ name: attr, value });
        manual.push({
          kind: kind + '-attribute',
          source: name,
          reason: '属性无确定 Harmony abilities 映射：' + attr + '=' + value,
          raw: component.raw,
        });
        agentActions.push({
          id: 'attribute:' + attr,
          action: 'decide-component-attribute',
          reason: '属性无确定 module.json5 映射：' + attr,
          source: component.raw,
        });
      }
      for (const meta of childrenOf(component, 'meta-data')) {
        manual.push({
          kind: kind + '-meta-data',
          source: name,
          reason: 'meta-data 无确定映射：' + (meta.attrs['android:name'] ?? '') +
            '=' + (meta.attrs['android:value'] ?? meta.attrs['android:resource'] ?? ''),
          raw: meta.raw,
        });
      }
      const skills = mapSkills(component, manual, agentActions);
      const isLauncher = skills.some((skill) => (skill.entities ?? []).includes('entity.system.home'));
      if (isLauncher) launcherCandidates.push({ name, enabled: enabled !== false });
      const item: AbilityItem = {
        name,
        kind,
        androidName,
        exported,
        enabled,
        label,
        icon,
        skills,
        srcEntry: null,
        srcEntryStatus: 'manual',
        unknownAttributes,
        raw: component.raw,
      };
      if (kind === 'activity') {
        if (abilities.some((entry) => entry.name === name)) {
          conflicts.push({
            kind: 'ability-name',
            qualifier: '',
            name,
            reason: '多个 activity 映射到同一 name',
            action: 'kept-first-skip-duplicate',
            values: [androidName],
          });
          continue;
        }
        abilities.push(item);
        agentActions.push({
          id: 'srcEntry:' + name,
          action: 'fill-ability-srcEntry',
          reason: '无法从 Android 类名确定性推导 ArkTS 文件路径',
          target: 'module.json5 ability ' + name,
        });
      } else {
        extensionAbilities.push(item);
        manual.push({
          kind: 'extension-ability',
          source: name,
          reason: 'Android ' + kind + ' 需 agent 选择 Harmony ' + kind + ' ExtensionAbility 类型/生命周期',
          raw: component.raw,
        });
        agentActions.push({
          id: 'extension:' + kind + ':' + name,
          action: 'choose-extension-ability-type',
          reason: 'Android ' + kind + ' → Harmony ExtensionAbility 类型需人工判定',
          target: name,
        });
      }
    }
  }

  const launcherNames = launcherCandidates.map((candidate) => candidate.name);
  const enabledLaunchers = launcherCandidates.filter((candidate) => candidate.enabled);
  let mainElement: string | null = null;
  if (enabledLaunchers.length === 1) {
    mainElement = enabledLaunchers[0].name;
    if (launcherCandidates.length > 1) {
      conflicts.push({
        kind: 'launcher',
        qualifier: '',
        name: launcherNames.join(','),
        reason: '多个 MAIN/LAUNCHER activity（其中已启用的只有 1 个）',
        action: 'mainElement=唯一 enabled launcher；disabled 变体需 agent 判定',
        values: launcherNames,
      });
      agentActions.push({
        id: 'launcher:disabled-variants',
        action: 'decide-disabled-launcher-variants',
        reason: '存在多个 launcher 变体，已选唯一 enabled 的 ' + mainElement,
        source: launcherNames.join(', '),
      });
    }
  } else if (enabledLaunchers.length > 1) {
    mainElement = enabledLaunchers[0].name;
    conflicts.push({
      kind: 'launcher',
      qualifier: '',
      name: enabledLaunchers.map((candidate) => candidate.name).join(','),
      reason: '多个 enabled MAIN/LAUNCHER activity；Harmony mainElement 只能一个',
      action: 'mainElement=first enabled，其余需 agent 判定',
      values: enabledLaunchers.map((candidate) => candidate.name),
    });
    agentActions.push({
      id: 'launcher:multiple',
      action: 'choose-main-element',
      reason: '多个 enabled launcher activity，需 agent 选择 Harmony mainElement',
      source: enabledLaunchers.map((candidate) => candidate.name).join(', '),
    });
  } else if (launcherNames.length > 0) {
    missing.push('MAIN/LAUNCHER activity 全部 enabled=false，module.mainElement 需 agent 指定');
    agentActions.push({
      id: 'launcher:all-disabled',
      action: 'choose-main-element',
      reason: 'launcher activity 全部 disabled，需 agent 指定/启用',
      source: launcherNames.join(', '),
    });
  } else {
    missing.push('没有 MAIN/LAUNCHER activity，module.mainElement 需 agent 指定');
    agentActions.push({
      id: 'launcher:missing',
      action: 'choose-main-element',
      reason: '未找到 MAIN/LAUNCHER activity',
    });
  }

  agentActions.push({
    id: 'module:identity',
    action: 'confirm-module-name-type',
    reason: 'Android Manifest 无 module.name/module.type 对应字段，生成时用默认 entry/entry，需 agent 按目标工程确认',
  });
  return {
    module: {
      requestPermissions,
      abilities,
      extensionAbilities,
      application: applicationOut,
      mainElement,
      notes: [
        'module.name 默认 entry（Android 无对应字段，需 agent 按目标工程确认）',
        'srcEntry 不从 Android 类名猜测；见 agentActions fill-ability-srcEntry',
        'service/receiver/provider 只列为 extensionAbilities 候选，类型需 agent 判定',
      ],
    },
    manual,
    conflicts,
    agentActions,
    summary: {
      activities: abilities.length,
      services: extensionAbilities.filter((item) => item.kind === 'service').length,
      receivers: extensionAbilities.filter((item) => item.kind === 'receiver').length,
      providers: extensionAbilities.filter((item) => item.kind === 'provider').length,
      permissions: requestPermissions.length,
    },
    missing,
  };
}

interface AgentAction {
  id: string;
  action: string;
  reason: string;
  source?: string;
  target?: string;
  count?: number;
}

interface ResourceResult {
  strings: ResourceBucket[];
  colors: ResourceBucket[];
  manual: ManualItem[];
  conflicts: ConflictItem[];
  agentActions: AgentAction[];
  unsupported: MapReport['unsupported'];
  missing: string[];
  summary: Record<string, number>;
}

function qualifierFor(valuesDirName: string): { qualifier: string | null; reason?: string } {
  if (valuesDirName === 'values') return { qualifier: 'base' };
  const match = /^values-([a-z]{2})(?:-r([A-Z]{2}))?$/.exec(valuesDirName);
  if (match !== null) return { qualifier: match[2] === undefined ? match[1] : match[1] + '_' + match[2] };
  return { qualifier: null, reason: '资源 qualifier 无确定 Harmony 目录映射：' + valuesDirName };
}

function listFilesSorted(dir: string, out: string[]): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) listFilesSorted(full, out);
    else if (entry.isFile()) out.push(full);
  }
}

function parseStringEntry(node: XmlNode, file: string, manual: ManualItem[]): ResourceEntry | null {
  const name = node.attrs['name'] ?? '';
  if (name === '') {
    manual.push({ kind: 'string', source: file, reason: 'string 缺少 name，跳过', raw: node.raw });
    return null;
  }
  let value = unescapeAndroidString(flattenXmlText(node));
  if (node.children.length > 0) {
    manual.push({
      kind: 'string-formatting',
      source: name,
      reason: 'string 含嵌套标签（XML/HTML 格式），仅取纯文本，格式需 agent 处理',
      raw: node.raw,
    });
  }
  if (node.attrs['formatted'] !== undefined || node.attrs['translatable'] !== undefined) {
    manual.push({
      kind: 'string-attribute',
      source: name,
      reason: 'string 含 formatted/translatable 属性，Harmony string.json 需 agent 决定等价写法',
      raw: node.raw,
    });
  }
  const ref = /^@string\/([A-Za-z0-9_.]+)$/.exec(value.trim());
  if (ref !== null) value = '$string:' + ref[1];
  else if (value.trim().startsWith('@')) {
    manual.push({ kind: 'string-reference', source: name, reason: '无法自动映射的字符串引用：' + value, raw: node.raw });
    return null;
  }
  return { name, value, file, line: node.line };
}

function parseColorEntry(node: XmlNode, file: string, manual: ManualItem[]): ResourceEntry | null {
  const name = node.attrs['name'] ?? '';
  if (name === '') {
    manual.push({ kind: 'color', source: file, reason: 'color 缺少 name，跳过', raw: node.raw });
    return null;
  }
  const rawValue = flattenXmlText(node).trim();
  const ref = /^@color\/([A-Za-z0-9_.]+)$/.exec(rawValue);
  if (ref !== null) return { name, value: '$color:' + ref[1], file, line: node.line };
  if (!/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(rawValue)) {
    manual.push({ kind: 'color-value', source: name, reason: '颜色值无法确定映射：' + rawValue, raw: node.raw });
    return null;
  }
  return { name, value: rawValue, file, line: node.line };
}

function scanResources(resAbs: string, project: string, cwd: string): ResourceResult {
  const strings: ResourceBucket[] = [];
  const colors: ResourceBucket[] = [];
  const manual: ManualItem[] = [];
  const conflicts: ConflictItem[] = [];
  const agentActions: AgentAction[] = [];
  const unsupported: MapReport['unsupported'] = { drawables: [], layouts: [], mipmaps: [], others: [] };
  const missing: string[] = [];
  if (!isDirectory(resAbs)) {
    missing.push('res 目录不存在：' + relPath(cwd, resAbs));
    agentActions.push({ id: 'res:missing', action: 'locate-android-res', reason: '输入工程没有 res 目录' });
    return {
      strings, colors, manual, conflicts, agentActions, unsupported, missing,
      summary: { strings: 0, colors: 0, themes: 0, styles: 0, drawables: 0, layouts: 0, mipmaps: 0 },
    };
  }
  const valuesDirs = readdirSync(resAbs, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name.startsWith('values'))
    .map((entry) => entry.name)
    .sort();
  for (const valuesDir of valuesDirs) {
    const qualifierInfo = qualifierFor(valuesDir);
    if (qualifierInfo.qualifier === null) {
      manual.push({
        kind: 'resource-dir',
        source: valuesDir,
        reason: qualifierInfo.reason ?? '无确定 qualifier 映射',
      });
      agentActions.push({
        id: 'resource-dir:' + valuesDir,
        action: 'map-resource-qualifier',
        reason: qualifierInfo.reason ?? '无确定 Harmony qualifier',
      });
      continue;
    }
    const qualifier = qualifierInfo.qualifier;
    const stringBucket: ResourceBucket = { qualifier, values: [], conflicts: [] };
    const colorBucket: ResourceBucket = { qualifier, values: [], conflicts: [] };
    const dirAbs = join(resAbs, valuesDir);
    const files = readdirSync(dirAbs, { withFileTypes: true })
      .filter((entry) => entry.isFile() && extname(entry.name) === '.xml')
      .map((entry) => entry.name)
      .sort();
    for (const fileName of files) {
      const fileAbs = join(dirAbs, fileName);
      const fileRel = relPath(project, fileAbs);
      const document = parseXml(readFileSync(fileAbs, 'utf8'), fileRel);
      if (document.tag !== 'resources') {
        manual.push({ kind: 'values-file', source: fileRel, reason: '根节点不是 <resources>，跳过' });
        continue;
      }
      for (const node of document.children) {
        if (node.tag === 'string') {
          const entry = parseStringEntry(node, fileRel, manual);
          if (entry === null) continue;
          const existing = stringBucket.values.find((item) => item.name === entry.name);
          if (existing !== undefined) {
            const conflict: ConflictItem = {
              kind: 'string',
              qualifier,
              name: entry.name,
              reason: '同一 qualifier 下 string 重名',
              action: 'kept-first-skip-later',
              values: [existing.file, entry.file],
            };
            conflicts.push(conflict);
            stringBucket.conflicts.push(conflict);
            continue;
          }
          stringBucket.values.push(entry);
          continue;
        }
        if (node.tag === 'color') {
          const entry = parseColorEntry(node, fileRel, manual);
          if (entry === null) continue;
          const existing = colorBucket.values.find((item) => item.name === entry.name);
          if (existing !== undefined) {
            const conflict: ConflictItem = {
              kind: 'color',
              qualifier,
              name: entry.name,
              reason: '同一 qualifier 下 color 重名',
              action: 'kept-first-skip-later',
              values: [existing.file, entry.file],
            };
            conflicts.push(conflict);
            colorBucket.conflicts.push(conflict);
            continue;
          }
          colorBucket.values.push(entry);
          continue;
        }
        if (node.tag === 'style') {
          const styleName = node.attrs['name'] ?? '(unnamed)';
          const isTheme = /Theme/i.test(styleName) || node.attrs['parent']?.includes('Theme') === true;
          manual.push({
            kind: isTheme ? 'theme' : 'style',
            source: styleName,
            reason: 'Android ' + (isTheme ? 'theme' : 'style') + ' 无确定 Harmony 主题映射，需 agent 手工处理',
            raw: node.raw,
          });
          continue;
        }
        manual.push({
          kind: 'resource-type',
          source: node.tag + ':' + (node.attrs['name'] ?? ''),
          reason: '资源类型 ' + node.tag + ' 未自动映射（不在 strings/colors 范围）',
          raw: node.raw,
        });
        agentActions.push({
          id: 'resource-type:' + node.tag,
          action: 'map-resource-type',
          reason: '资源类型 ' + node.tag + ' 不在 strings/colors 自动映射范围',
          source: node.raw,
        });
      }
    }
    stringBucket.values.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    colorBucket.values.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    if (stringBucket.values.length > 0) strings.push(stringBucket);
    if (colorBucket.values.length > 0) colors.push(colorBucket);
  }

  const dirs = readdirSync(resAbs, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
  for (const dirName of dirs) {
    if (dirName.startsWith('values')) continue;
    const dirAbs = join(resAbs, dirName);
    const files: string[] = [];
    listFilesSorted(dirAbs, files);
    files.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const relFiles = files.map((file) => relPath(project, file));
    if (dirName.startsWith('drawable')) unsupported.drawables.push(...relFiles);
    else if (dirName.startsWith('layout')) unsupported.layouts.push(...relFiles);
    else if (dirName.startsWith('mipmap')) unsupported.mipmaps.push(...relFiles);
    else unsupported.others.push(...relFiles);
    if (files.length > 0) {
      agentActions.push({
        id: 'resource-dir:' + dirName,
        action: 'map-unsupported-resource-dir',
        reason: '仅列出清单，不自动映射：' + dirName + '（' + files.length + ' 个文件）',
      });
    }
  }
  const formattingCount = manual.filter((item) => item.kind === 'string-formatting').length;
  if (formattingCount > 0) {
    agentActions.push({
      id: 'string-formatting',
      action: 'resolve-string-formatting',
      reason: '有 ' + formattingCount + ' 个 string 含嵌套标签，已取纯文本，格式需 agent 处理',
    });
  }
  const stringAttrCount = manual.filter((item) => item.kind === 'string-attribute').length;
  if (stringAttrCount > 0) {
    agentActions.push({
      id: 'string-attributes',
      action: 'decide-string-attributes',
      reason: '有 ' + stringAttrCount + ' 个 string 含 formatted/translatable 属性，需 agent 决定等价写法',
    });
  }
  const themeCount = manual.filter((item) => item.kind === 'theme').length;
  const styleCount = manual.filter((item) => item.kind === 'style').length;
  if (themeCount + styleCount > 0) {
    agentActions.push({
      id: 'theme-or-style',
      action: 'map-theme-or-style',
      reason: 'Android themes/styles 共 ' + (themeCount + styleCount) + ' 个，需 agent 手工映射，不能用 AI 猜',
    });
  }
  return {
    strings,
    colors,
    manual,
    conflicts,
    agentActions,
    unsupported,
    missing,
    summary: {
      strings: strings.reduce((sum, bucket) => sum + bucket.values.length, 0),
      colors: colors.reduce((sum, bucket) => sum + bucket.values.length, 0),
      themes: themeCount,
      styles: styleCount,
      drawables: unsupported.drawables.length,
      layouts: unsupported.layouts.length,
      mipmaps: unsupported.mipmaps.length,
    },
  };
}

function minimizeAgentActions(actions: AgentAction[]): AgentAction[] {
  const merged = new Map<string, AgentAction>();
  for (const action of actions) {
    const existing = merged.get(action.id);
    if (existing !== undefined) {
      existing.count = (existing.count ?? 1) + 1;
      continue;
    }
    merged.set(action.id, { ...action, count: 1 });
  }
  return [...merged.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

function buildReport(projectAbs: string, manifestAbs: string, resAbs: string, cwd: string, manifestRel: string): MapReport {
  const manifestText = readFileSync(manifestAbs, 'utf8');
  const manifestNode = parseXml(manifestText, manifestRel);
  const manifestResult = mapManifest(manifestNode, manifestRel);
  const resourceResult = scanResources(resAbs, projectAbs, cwd);
  const agentActions = minimizeAgentActions([...manifestResult.agentActions, ...resourceResult.agentActions]);
  const manual = [...manifestResult.manual, ...resourceResult.manual];
  const conflicts = [...manifestResult.conflicts, ...resourceResult.conflicts];
  const missing = [...manifestResult.missing, ...resourceResult.missing];
  const manualPermissions = manual.filter((item) => item.kind === 'permission').length;
  const summary: Record<string, number> = {
    ...manifestResult.summary,
    ...resourceResult.summary,
    permissionsMapped: manifestResult.module.requestPermissions.length,
    permissionsManual: manualPermissions,
    abilities: manifestResult.module.abilities.length,
    extensionAbilities: manifestResult.module.extensionAbilities.length,
    manual: manual.length,
    conflicts: conflicts.length,
    missing: missing.length,
    agentActions: agentActions.length,
  };
  return {
    tool: 'resource-map',
    version: TOOL_VERSION,
    project: relPath(cwd, projectAbs),
    manifest: relPath(cwd, manifestAbs),
    res: relPath(cwd, resAbs),
    summary,
    module: manifestResult.module,
    resources: { strings: resourceResult.strings, colors: resourceResult.colors },
    manual,
    conflicts,
    missing,
    agentActions,
    unsupported: resourceResult.unsupported,
  };
}

function renderMarkdown(report: MapReport): string {
  const lines: string[] = [];
  lines.push('# Android → Harmony 资源/Manifest 映射报告');
  lines.push('');
  lines.push('- project: ' + report.project);
  lines.push('- manifest: ' + report.manifest);
  lines.push('- res: ' + report.res);
  lines.push('- version: ' + report.version + '（纯确定性，无 AI）');
  lines.push('');
  lines.push('## 汇总');
  lines.push('');
  lines.push('| 项 | 数量 |');
  lines.push('|---|---:|');
  for (const key of Object.keys(report.summary).sort()) lines.push('| ' + key + ' | ' + report.summary[key] + ' |');
  lines.push('');
  lines.push('## 可直接生成');
  lines.push('');
  lines.push('- requestPermissions: ' + report.module.requestPermissions.length + ' 条');
  lines.push('- abilities（activity）: ' + report.module.abilities.length + ' 条；mainElement=' + (report.module.mainElement ?? '(none)'));
  lines.push('- string.json 条目: ' + report.summary.strings + '；color.json 条目: ' + report.summary.colors);
  lines.push('');
  lines.push('## agentActions（最小待办）');
  lines.push('');
  lines.push('| id | action | reason | 次数 |');
  lines.push('|---|---|---|---:|');
  for (const action of report.agentActions) {
    lines.push('| ' + action.id.replace(/\|/g, '\\|') + ' | ' + action.action + ' | ' +
      action.reason.replace(/\|/g, '\\|') + ' | ' + (action.count ?? 1) + ' |');
  }
  lines.push('');
  lines.push('## manual（不可自动映射，保留原文）');
  lines.push('');
  lines.push('| kind | source | reason |');
  lines.push('|---|---|---|');
  for (const item of report.manual) {
    lines.push('| ' + item.kind + ' | ' + String(item.source).replace(/\|/g, '\\|') + ' | ' +
      item.reason.replace(/\|/g, '\\|') + ' |');
  }
  lines.push('');
  if (report.conflicts.length > 0) {
    lines.push('## 冲突');
    lines.push('');
    lines.push('| kind | name | qualifier | reason | action |');
    lines.push('|---|---|---|---|---|');
    for (const conflict of report.conflicts) {
      lines.push('| ' + conflict.kind + ' | ' + conflict.name + ' | ' + conflict.qualifier + ' | ' +
        conflict.reason.replace(/\|/g, '\\|') + ' | ' + conflict.action + ' |');
    }
    lines.push('');
  }
  if (report.missing.length > 0) {
    lines.push('## 缺失');
    lines.push('');
    for (const item of report.missing) lines.push('- ' + item);
    lines.push('');
  }
  lines.push('## 未自动映射的资源清单');
  lines.push('');
  lines.push('- drawables: ' + report.unsupported.drawables.length);
  lines.push('- layouts: ' + report.unsupported.layouts.length);
  lines.push('- mipmaps: ' + report.unsupported.mipmaps.length);
  lines.push('- others: ' + report.unsupported.others.length);
  lines.push('');
  lines.push('说明：只写显式 --out；srcEntry、主题、drawable/layout 等未确定项不伪造，见 agentActions/manual。');
  lines.push('');
  return lines.join('\n');
}

function moduleForOutput(report: MapReport): Record<string, unknown> {
  const abilities = report.module.abilities.map((ability) => {
    const entry: Record<string, unknown> = { name: ability.name };
    if (ability.exported !== undefined) entry.exported = ability.exported;
    if (ability.label !== undefined) entry.label = ability.label;
    if (ability.icon !== undefined) entry.icon = ability.icon;
    if (ability.skills.length > 0) entry.skills = ability.skills;
    return entry;
  });
  const module: Record<string, unknown> = {
    name: 'entry',
    type: 'entry',
    deviceTypes: ['default'],
    requestPermissions: report.module.requestPermissions.map((entry) => ({ name: entry.name })),
    abilities,
  };
  if (report.module.mainElement !== null) module.mainElement = report.module.mainElement;
  return { module };
}

function writeOutputs(outDir: string, report: MapReport): string[] {
  const written: string[] = [];
  mkdirSync(outDir, { recursive: true });
  const reportPath = join(outDir, 'resource-map.json');
  writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
  written.push(relPath(process.cwd(), reportPath));
  const mdPath = join(outDir, 'REPORT.md');
  writeFileSync(mdPath, renderMarkdown(report), 'utf8');
  written.push(relPath(process.cwd(), mdPath));
  const modulePath = join(outDir, 'module.json5');
  writeFileSync(modulePath, JSON.stringify(moduleForOutput(report), null, 2) + '\n', 'utf8');
  written.push(relPath(process.cwd(), modulePath));
  for (const bucket of report.resources.strings) {
    const dir = join(outDir, 'resources', bucket.qualifier, 'element');
    mkdirSync(dir, { recursive: true });
    const path = join(dir, 'string.json');
    writeFileSync(path, JSON.stringify(bucket.values.map((entry) => ({ name: entry.name, value: entry.value })), null, 2) + '\n', 'utf8');
    written.push(relPath(process.cwd(), path));
  }
  for (const bucket of report.resources.colors) {
    const dir = join(outDir, 'resources', bucket.qualifier, 'element');
    mkdirSync(dir, { recursive: true });
    const path = join(dir, 'color.json');
    writeFileSync(path, JSON.stringify(bucket.values.map((entry) => ({ name: entry.name, value: entry.value })), null, 2) + '\n', 'utf8');
    written.push(relPath(process.cwd(), path));
  }
  return written.sort();
}

function main(): void {
  const raw = parseArgs(process.argv.slice(2));
  if (raw.help === true) { console.log(USAGE); process.exit(0); }
  const cwd = process.cwd();
  const projectArg = optional(raw, 'project');
  if (projectArg === null) failUsage('缺少 --project（Android 工程根）');
  const projectAbs = resolve(cwd, projectArg);
  if (!isDirectory(projectAbs)) failUsage('--project 目录不存在：' + projectArg);

  const manifestArg = optional(raw, 'manifest');
  const manifestCandidates = manifestArg !== null
    ? [resolve(cwd, manifestArg)]
    : [join(projectAbs, 'AndroidManifest.xml'), join(projectAbs, 'app', 'src', 'main', 'AndroidManifest.xml')];
  const manifestAbs = manifestCandidates.find((candidate) => isFile(candidate));
  if (manifestAbs === undefined) failUsage('找不到 AndroidManifest.xml（--manifest 或 project/app/src/main/AndroidManifest.xml）');

  const resArg = optional(raw, 'res');
  const resCandidates = resArg !== null
    ? [resolve(cwd, resArg)]
    : [join(projectAbs, 'res'), join(projectAbs, 'app', 'src', 'main', 'res')];
  const resAbs = resCandidates.find((candidate) => isDirectory(candidate)) ?? resCandidates[0];

  const outArg = optional(raw, 'out');
  const outDir = outArg === null ? null : resolve(cwd, outArg);
  if (outDir !== null) {
    if (isWithin(outDir, projectAbs)) failUsage('--out 不能位于 Android 工程内（不写目标工程）：' + outArg);
    if (existsSync(outDir)) {
      if (!isDirectory(outDir)) failUsage('--out 已存在且不是目录：' + outArg);
      if (readdirSync(outDir).length > 0) failUsage('--out 目录必须不存在或为空，拒绝覆盖：' + outArg);
    }
  }
  const reportArg = optional(raw, 'report');
  const reportPath = reportArg === null ? null : resolve(cwd, reportArg);
  if (reportPath !== null && isWithin(reportPath, projectAbs)) failUsage('--report 不能写入 Android 工程内：' + reportArg);

  let report: MapReport;
  try {
    report = buildReport(projectAbs, manifestAbs, resAbs, cwd, relPath(cwd, manifestAbs));
  } catch (error) {
    console.error('resource-map: 读取/解析失败：' + errorMessage(error));
    process.exitCode = EXIT_READ;
    return;
  }

  let written: string[] = [];
  if (outDir !== null) {
    try {
      written = writeOutputs(outDir, report);
    } catch (error) {
      console.error('resource-map: 写出失败：' + errorMessage(error));
      process.exitCode = EXIT_READ;
      return;
    }
  }
  if (reportPath !== null) {
    try {
      mkdirSync(dirname(reportPath), { recursive: true });
      writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
    } catch (error) {
      console.error('resource-map: 写 --report 失败：' + errorMessage(error));
      process.exitCode = EXIT_READ;
      return;
    }
  }

  if (raw.json === true) {
    process.stdout.write(JSON.stringify(report, null, 2) + '\n');
    return;
  }
  const lines: string[] = [];
  lines.push('resource-map  project=' + report.project);
  lines.push('  manifest=' + report.manifest + '  res=' + report.res);
  lines.push('components  activities=' + report.summary.activities + ' services=' + report.summary.services +
    ' receivers=' + report.summary.receivers + ' providers=' + report.summary.providers);
  lines.push('permissions mapped=' + report.summary.permissionsMapped + ' manual=' + report.summary.permissionsManual);
  lines.push('resources   strings=' + report.summary.strings + ' colors=' + report.summary.colors +
    ' themes/manual=' + (report.summary.themes + report.summary.styles) +
    ' drawables=' + report.summary.drawables + ' layouts=' + report.summary.layouts);
  lines.push('agentActions=' + report.agentActions.length + '  manual=' + report.manual.length +
    '  conflicts=' + report.conflicts.length + '  missing=' + report.missing.length);
  for (const action of report.agentActions.slice(0, 8)) lines.push('  TODO  ' + action.action + '  ' + action.id);
  if (report.agentActions.length > 8) lines.push('  ... 还有 ' + (report.agentActions.length - 8) + ' 条 agentActions');
  if (written.length > 0) lines.push('输出  ' + written.join(', '));
  else lines.push('输出  （未写文件；加 --out <空目录> 生成 module.json5/string.json/color.json）');
  lines.push('说明  纯确定性映射；未知属性/权限/主题见 agentActions/manual，不伪造。');
  console.log(lines.join('\n'));
}

main();
