// 从工具清单重新生成 dsh-plugin.json 的 contributes.tools（防手改漂移）。
// 用法：node scripts/gen-manifest.mjs [--check]
//   --check：只比对不写盘，不一致 exit 1（测试与门禁用）。
// 清单来源与运行时完全一致：进程边界跑一次 \`apk2hap tools --spec\`（src/spec-source.js）；
// 取不到清单就报错 exit 1——不生成残缺 manifest，也不回落到手写名单。
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { acquireToolsSpec } from '../src/spec-source.js'

const here = fileURLToPath(new URL('.', import.meta.url))
const manifestPath = join(here, '..', 'dsh-plugin.json')

/**
 * 清单 → dsh-plugin.json 内容（字段集与参考插件 project-flow 的 0.15 草稿一致）。
 * @param {Record<string, any>} spec
 * @returns {Record<string, any>}
 */
export function buildManifest(spec) {
  const prefix = typeof spec.dsh.toolNamePrefix === 'string' ? spec.dsh.toolNamePrefix : ''
  return {
    $schema: 'urn:dsh-std:community-draft:dsh-plugin:0.15',
    manifestVersion: '0.15',
    id: spec.dsh.pluginId,
    name: 'apk2hap',
    version: '0.1.0',
    description: '把 apk2hap-cli 的工具注册成模型工具（apk2hap_*）：源码级 APK→HAP 迁移流水线的门禁、转写与真机步骤。只做协议适配，业务在 CLI 子进程。',
    facets: { host: { entry: 'index.js', apiVersion: 'v1alpha1' } },
    requires: { contracts: [] },
    permissions: [],
    contributes: { tools: spec.tools.map((tool) => prefix + String(tool.name).replace(/-/g, '_')) },
    subscriptions: [],
    license: 'MIT',
  }
}

let spec
try {
  spec = acquireToolsSpec()
} catch (error) {
  console.error(
    'gen-manifest: 无法取得工具清单，拒绝生成 dsh-plugin.json。' +
      (error instanceof Error ? error.message : String(error)),
  )
  process.exit(1)
}

const text = JSON.stringify(buildManifest(spec), null, 2) + '\n'
if (process.argv.includes('--check')) {
  const current = readFileSync(manifestPath, 'utf8')
  if (current !== text) {
    console.error('dsh-plugin.json 与工具清单不一致：跑 node scripts/gen-manifest.mjs 重新生成')
    process.exit(1)
  }
  console.log('dsh-plugin.json 与工具清单一致（' + spec.tools.length + ' 个工具）')
} else {
  writeFileSync(manifestPath, text)
  console.log('已写 dsh-plugin.json：' + spec.tools.length + ' 个工具')
}
