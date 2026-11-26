/**
 * apk2hap-plugin-kit 入口：工具清单（唯一真源）+ 运行器。
 *
 * 用法（DSH 插件侧）：
 *   import { loadToolsSpec, buildParameters, dshToolName, runToolByName } from 'apk2hap-plugin-kit'
 */
export {
  SPEC_VERSION,
  DEFAULT_SPEC_PATH,
  ARG_TYPES,
  RULE_KINDS,
  TOOL_NAME_RE,
  SpecError,
  resolveSpecPath,
  readToolsSpec,
  validateToolsSpec,
  loadToolsSpec,
  toolNames,
  findTool,
  dshToolName,
  buildParameters,
} from './spec.js'

export {
  DEFAULT_TIMEOUT_MS,
  DEFAULT_MAX_CHARS,
  STATUS,
  statusForExitCode,
  defaultCliRoot,
  buildArgv,
  truncateText,
  runTool,
  runToolByName,
} from './run.js'
