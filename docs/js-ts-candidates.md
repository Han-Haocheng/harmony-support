# js-ts 适配器候选模块与工具缺口分析（task-23）

[文档索引](README.md)

> 只分析，不写实现。审计日期：2026-11-09。输入：`/mnt/d/Project/legado-with-MD3/modules/web`。
> 方法：先跑 `analyze-coupling`，再按 import/export 扫描逐文件分类，只读候选文件与 `utils/config/api` 的局部；未读整棵 monorepo。
> 结论先行：**conditional GO**——3 个候选都可写 Node harness，但 modules/web 的「83.1% 可自动转写」不能当作 js-ts 适配器的验证规模：真正可跑 golden 的纯逻辑只有 **139 行（4.6%）**。详见 §5。
>
> **口径更新（2026-11-09 21:30）**：本文 §1-§7 是 task-23 时点快照（旧 analyze 83.1%）；现行 analyze 已把 .d.ts 与纯数据单列，modules/web 为 **34 文件 / 3,057 行 / 可自动 212 行 = 6.9% [low]**（.d.ts 8/475、纯数据 2/809 单列）。最新案例状态见 `apk2hap-cli/cases/js-ts/README.md`（已实现，G1-G4 证据见其 `6.3）。

## 1. 输入数字与口径

`node cli/analyze-coupling.ts --root /mnt/d/Project/legado-with-MD3/modules/web --lang js-ts` 实测：

| 指标 | 值 |
|---|---|
| 文件 | 34 |
| 总行数（analyze 口径） | 3,057 |
| 耦合原平台 | 2 文件 / 517 行（`utils/xboxGamepad.ts` 330、`plugins/jump.js` 187） |
| 可自动转写 | 2,540 行 = **83.1%** [high] |

**行数口径差异（工具发现在先）**：analyze-coupling 用 `src.split('\n').length`，每个文件比物理行多 1；本例物理 `wc -l` 合计 **3,023**，与 3,057 差 34（=文件数）。docs-metrics 用的是「物理行数」，跨工具对账时要标注口径。本文表格用物理行，汇总处同时给两种口径。

**重新分类（物理行，共 3,023）**：

| 类别 | 文件 | 物理行 | 占比 | 说明 |
|---|---|---|---|---|
| 类型声明 `.d.ts` | 8 | 467 | 15.4% | 无运行时代码，analyze 把它算进「可自动转写」 |
| 框架/DOM/构建绑定 | 21 | 1,610 | 53.3% | vue/pinia/vue-router/element-plus/axios/vite/DOM；其中 2 个被 analyze 判为 coupled |
| 纯数据配置 | 2 | 807 | 26.7% | `bookSourceEditConfig` 585 + `rssSourceEditConfig` 222，无函数、无 import，但只是 UI 表单 schema |
| **纯逻辑可执行** | **3** | **139** | **4.6%** | `chapterProgress.ts` 9 + `souce.ts` 75 + `utils.ts` 55 |

**关键判断**：analyze 的 2,540「可自动」= 475(d.ts) + 1,114(Vue/DOM 等未被 platformPatterns 命中的框架文件) + 809(配置) + 142(纯逻辑)。**其中 142/2,540 = 5.6% 才具备 Node harness 条件**。js-ts 的 platformPatterns 只匹配 react-native / @tarojs / 少量 document/window 成员，miss 了 vue/pinia/router/element-plus/axios 与资源 import——这是本次分析最重要的工具缺口之一（§4）。

## 2. 逐文件清单（34 文件）

图例：依赖分类 F=框架(vue/pinia/vue-router/element-plus/axios)、D=DOM/BOM、N=Node 内置、A=资产(css/png/svg/vue)、T=类型专用；确定性 Y/N/NA；harness ✅ 可跑 / ⚠️ 需 shim 或只测部分 / ❌ 不可行。

| 路径 | 物理行 | 导出 API | 依赖 | 确定性 | harness |
|---|---|---|---|---|---|
| env.d.ts | 3 | 无（类型） | T | NA | ❌ |
| eslint.config.mjs | 19 | default | X(eslint) | N（构建配置） | ❌ |
| apk2hap-cli/scripts/chapter-progress.test.mjs | 23 | 无（测试） | N(node:test/fs) + X(typescript) | Y | ⚠️ 现缺 typescript 依赖；Node26 可绕过 |
| apk2hap-cli/scripts/sync.js | 45 | 无 | N(fs/url/process) | N（env-gated fs I/O） | ❌（CI 工具） |
| apk2hap-cli/src/api/api.ts | 229 | `LeagdoApiResponse` 等 8 个 | F(axios) + D(WebSocket/navigator/location) + T | N（网络/WS） | ❌ |
| apk2hap-cli/src/api/axios.ts | 15 | `baseURL_localStorage_key`, default | F(axios) + D(localStorage/location) | N | ❌ |
| apk2hap-cli/src/api/index.ts | 113 | `parseLeagdoHttpUrlWithDefault`, default | F(axios/vue/App.vue/store) + D(location) | N（模块级副作用：createApp/拦截器/setApiEntryPoint） | ❌（纯函数被副作用挡住） |
| apk2hap-cli/src/auto-imports.d.ts | 94 | 无（**79 个隐式全局**） | T + F 类型 | NA | ❌ |
| apk2hap-cli/src/book.d.ts | 109 | `BaseBook`/`Book`/`SeachBook`/`BookProgress`/`BookChapter` | T | NA | ❌ |
| apk2hap-cli/src/components.d.ts | 44 | `GlobalComponents` | T | NA | ❌ |
| apk2hap-cli/src/config/bookSourceEditConfig.ts | 585 | default（表单 schema） | 无 | Y（静态数据） | ⚠️ JSON 快照，无逻辑价值 |
| apk2hap-cli/src/config/rssSourceEditConfig.ts | 222 | default | 无 | Y（静态数据） | ⚠️ 同上 |
| apk2hap-cli/src/config/sourceConfig.d.ts | 18 | `SourceConfig` | T | NA | ❌ |
| apk2hap-cli/src/config/themeConfig.ts | 65 | default | A(18 个 png) | N（Vite 资源 URL） | ❌ |
| apk2hap-cli/src/hooks/loading.ts | 40 | `useLoading` | F(vue/element-plus) + A(css/svg) | N（DOM/样式） | ❌ |
| apk2hap-cli/src/main.ts | 22 | 无 | F(vue/element-plus) + A(css) + D(document/window) | N | ❌ |
| apk2hap-cli/src/pages/bookshelf/main.js | 19 | 无 | F(vue/element-plus) + D(document) | N | ❌ |
| apk2hap-cli/src/pages/source/main.js | 7 | 无 | F(vue/element-plus) | N | ❌ |
| apk2hap-cli/src/plugins/jump.d.ts | 18 | `Options`, default | T + D 类型 | NA | ❌ |
| apk2hap-cli/src/plugins/jump.js | 186 | default | D(window/document/location) | N（手势/DOM） | ❌ |
| apk2hap-cli/src/router/bookRouter.ts | 22 | `bookRoutes`, default | F(vue-router) | Y（静态路由表） | ❌（依赖 vue-router） |
| apk2hap-cli/src/router/index.ts | 15 | default | F + D(document) | N | ❌ |
| apk2hap-cli/src/router/sourceRouter.ts | 23 | `sourceRoutes`, default | F(vue-router) + A(.vue) | N | ❌ |
| apk2hap-cli/src/source.d.ts | 165 | 无（源类型定义） | T | NA | ❌（但作为类型上下文有价值） |
| apk2hap-cli/src/store/bookStore.ts | 199 | `useBookStore` | F(pinia/element-plus) + API | N（状态 + 网络） | ❌ |
| apk2hap-cli/src/store/connectionStore.ts | 24 | `useConnectionStore` | F(pinia) | N | ❌ |
| apk2hap-cli/src/store/index.ts | 6 | default | F(pinia) + L | N | ❌ |
| apk2hap-cli/src/store/sourceStore.ts | 134 | `useSourceStore` | F(pinia) + D(localStorage) + L | N | ❌ |
| **apk2hap-cli/src/utils/chapterProgress.ts** | **9** | `paragraphAtPosition` | 无 | **Y** | **✅（Node26 实测 import OK）** |
| **apk2hap-cli/src/utils/souce.ts** | **75** | 8 个（见 §3） | L(./utils, ../source type) | **Y** | **⚠️ 1 处 import 扩展名 + 小 shim** |
| **apk2hap-cli/src/utils/utils.ts** | **55** | 4 个（见 §3） | X(@vueuse/shared) | 3/4 Y（`dateFormat` 用 `new Date()`） | **⚠️ shim；`dateFormat` 排除或注入时钟** |
| apk2hap-cli/src/utils/xboxGamepad.ts | 329 | `XboxGamepadOptions`, `initXboxGamepad` | D(window/document/navigator) | N（设备输入） | ❌ |
| apk2hap-cli/src/web.d.ts | 16 | `webReadConfig` | T | NA | ❌ |
| vite.config.ts | 75 | default | N(node:url) + X(vite 插件) | N | ❌ |

> 另有 0 个 react-native / @tarojs 引用；本模块是 **Vue 3 + Element Plus + Pinia 的 Web SPA**，不是 RN/小程序工程。

## 3. 排序 Top 3 候选

### #1 `apk2hap-cli/src/utils/chapterProgress.ts`（最强，推荐作为第一例）

- 路径：`/mnt/d/Project/legado-with-MD3/modules/web/src/utils/chapterProgress.ts`（9 行，406 B）。
- 导出：`paragraphAtPosition(paragraphs, position): number`；纯函数、无 import、无 I/O。
- 现成证据：`apk2hap-cli/scripts/chapter-progress.test.mjs` 已有 node:test 用例（空数组、边界 2/7/11/12、emoji/HTML 长度），只是测试本身用 `typescript` 转译（依赖未安装）。
- **建议入口**：直接以 `.ts` 为入口，Node 26 原生 type stripping 可 import（已实测）；`gen-golden --lang js-ts` 工作区已可跑（实测 exit 0，golden.json 已写出）。
- **harness 输入/输出形状**：
  - 输入：`{ "scenarios": [ { "name": "empty", "paragraphs": [], "positions": [0] }, { "name": "bounds", "paragraphs": [{ "start": 0, "endExclusive": 7 }, { "start": 7, "endExclusive": 12 }], "positions": [0, 2, 7, 11, 12, 99] } ] }`
  - 输出：`{ "scenarios": [ { "name": "bounds", "results": [0, 0, 1, 1, 1, 1] } ] }`
  - 语义要点（必须锁进 golden）：`endExclusive > position` 的首个分页；空数组返回 `-1`；超过末页返回最后一个索引。

### #2 `apk2hap-cli/src/utils/souce.ts`（第二例，需 2 行 harness 侧适配）

- 路径：`apk2hap-cli/src/utils/souce.ts`（75 行）。导出：`isInvaildSource`、`getSourceUniqueKey`、`getSourceName`、`isSourceMatches`、`convertSourcesToMap`、`normalizeSource`、`emptyBookSource`、`emptyRssSource`。
- 依赖：`import type ... from '../source'`（类型，Node 擦除）；`from './utils'`（运行时要解析到带扩展名的 `./utils.ts`，且 `utils.ts` 又 import `@vueuse/shared`）。
- **实测**：在副本里把 `./utils` 改成 `./utils.ts`、给 `@vueuse/shared` 写一个 3 行 `formatDate` shim 后，Node 26 直接跑通；两次输出逐字节一致。
- **风险/注意**：`normalizeSource` 原地修改输入 → golden 前先 clone；返回 `Map` 需转 `[...map.entries()]`；`isInvaildSource` 命名与行为相反（返回 true 表示字段齐全）——**golden 锁行为，不锁命名直觉**。
- **harness 输入/输出形状**：
  - 输入：`{ "sources": [ { "bookSourceName": "A", "bookSourceUrl": "u", "bookSourceType": 0 }, { "sourceName": "", "sourceUrl": "r" } ], "searchKeys": ["A", "zz"], "normalizeCases": [ { "a": "", "b": 1, "c": { "d": null, "e": "k" } } ] }`
  - 输出：`{ "invalid": [true,false], "keys": ["u","r"], "names": ["A",""], "matches": [[true,false],[false,false]], "mapKeys": ["u","r"], "normalized": [{ "b": 1, "c": { "e": "k" } }] }`

### #3 `apk2hap-cli/src/utils/utils.ts`（第三例，只测 3/4 个导出）

- 路径：`apk2hap-cli/src/utils/utils.ts`（55 行）。导出：`isNullOrBlank`、`isLegadoUrl`、`validatorHttpUrl`、`dateFormat`。
- 依赖：`@vueuse/shared` 的 `formatDate` 只被 `dateFormat` 使用；无 node_modules → 需 shim。
- **确定性**：前 3 个纯函数确定；`dateFormat` 用 `new Date().getTime()`，**不可作为 golden**（除非 harness 侧注入固定时钟，属代码改动，不建议）。
- **harness 输入/输出形状**：
  - 输入：`{ "blank": [null, "", "  ", "x"], "urls": ["http://a", "data:x", "nope", "x, {"], "httpUrls": [["https://a", ["https:", "http:"]], ["ftp://a", ["https:", "http:"]]] }`
  - 输出：`{ "blank": [true,true,true,false], "legadoUrl": [false,false,true,true], "http": [true,false] }`

### 备选（不算 Top 3）：`apk2hap-cli/src/config/bookSourceEditConfig.ts` + `rssSourceEditConfig.ts`

- 807 行纯数据、无 import、无函数，Node 可 import（default export）。可做「数据快照」用例，验证 codemod/类型层不破坏数据；但它没有算法，**不能证明语义转写能力**，只适合做回归护栏。

### 明确不候选（避免误判）

- `apk2hap-cli/src/api/index.ts` 的 `parseLeagdoHttpUrlWithDefault` 算法上可测，但模块顶层有 `createApp(App)`、`useConnectionStore()`、拦截器、`setApiEntryPoint(...)`、`location.origin` 副作用 → 不抽代码就无法在 Node import。
- `store/*` 依赖 pinia 状态机，`api/*` 依赖 axios/WebSocket，`plugins/jump.js`/`xboxGamepad.ts` 依赖 DOM/设备，`themeConfig` 依赖 Vite 资产，均不满足「固定 JSON 输入输出」。

## 4. 工具缺口矩阵

| 工具 | 现状（实测） | js-ts 最小改动 | 是否可直接复用 | 估工 |
|---|---|---|---|---|
| `extract-closure` | 只支持 jvm；`--lang js-ts` → exit 2「当前只实现 jvm」 | 相对 import 图（`./x` → `x.ts/.tsx/.js/.mjs/index.ts`）+ tsconfig paths 别名（`@/`、`@api`、`@utils/`）+ **把相对 import 规范成带扩展名**（Node ESM 要求）+ 外部包/资源(`.vue/.css/.png`)/`.d.ts` 分类为 boundary/type-only + 识别 79 个 auto-import 隐式全局 | ❌ 需改 | 1-2 天 |
| `pack-context` | ✅ 已支持 js-ts（顶层 + 一层成员；`--no-members` 可关） | `.ts/.js` 的顶层 export 签名索引（正则，无 TS 编译器；零依赖约束下可接受）+ 附 tsconfig paths / package.json 依赖 / auto-import 全局清单 + 可选收录 `.d.ts` 类型定义；无 F32 段 | ❌ 需改 | 1 天 |
| `gen-golden` | **js-ts 已实现并提交（cddb296），2026-11-21 实测 exit 0**：`--lang js-ts --main <harness.mjs 或 .js>`，`node` 跑两次逐字节比较，exit 0/1/2/3/4；缺 harness → exit 4 复制 `apk2hap-cli/templates/node-harness` 骨架；`--out` 必须位于 harness 目录之外 | 无需改代码（实现位于 `apk2hap-cli/src/golden/gen-golden.ts:33`；`apk2hap-cli/cli/gen-golden.ts` 只是薄 wrapper） | ✅ 可直接复用 | 0 |
| `analyze-coupling` | 能跑 js-ts，但只匹配 RN/tarojs/少量 DOM 成员 | 为 js-ts 增加 vue/pinia/vue-router/element-plus/axios/资源 import 的 platformPatterns；并把 `.d.ts` 从「可自动转写」里剔除（或单列 type-only） | ✅ 可用但**口径偏乐观** | 0.5 天 |
| `adapt-arkts` | 可直接处理任意 `.ts`；实测 `apk2hap-cli/src/utils` → 4 文件扫描 / 0 改动 / 3 条 residual（`any`×2、`as const`×1） | 无需改代码（ArkTS 规则级变换）；但 residual 是 ArkTS 语义，Web 代码会有噪声；对 Vue/DOM 平台 API 不负责 | ✅ 可复用 | 0 |
| `lint-arkts` / `reachability-probe` / `build-hap` | 面向 ArkTS 工程（需要 module.json5/entry/SDK/hvigor） | 无 | ✅ 产物阶段可复用；TS harness 阶段不适用 | 0 |
| `stage-case` | 只复制 `arkts-adapt-baseline/{layout,model,style}`（legado 专用） | 案例布局参数化（`--from` 或 case manifest），支持 JS fixture | ⚠️ 需小改 | 0.5 天 |
| `doctor` | 环境预检 | 无 | ✅ 可复用 | 0 |

**结论**：`extract-closure` + `pack-context` 的 js-ts 分支已收口（alias + 成员签名）；`gen-golden` 的 js-ts 支持已提交（cddb296）并经实测跑通（exit 0/3/4 均验证，2026-11-21），adapt/lint/reach/build 可复用。（工具状态采集：2026-11-09 21:30；2026-11-21 复核：上述分支已在 HEAD 提交，`apk2hap-cli/cli/gen-golden.ts` 只是薄 wrapper，`--help` 仍可用于核对 flag。）

## 5. Go / No-Go

**Go（有条件）**：3 个候选都可写 Node harness，#1 还有现成 node:test 用例，满足「第二个适配器验证」的最低条件。工具面已收口：`extract-closure`/`pack-context`/`gen-golden` 的 js-ts 均可用。

**但这不是「83.1% 模块可转写」的 Go**。理由：

1. 真正可跑 golden 的纯逻辑只有 **139 行 / 3,023 物理行（4.6%）**；2,540 的「可自动」里 5.6% 才是 harness-able。
2. 其余 95.4% 是类型声明（467）、UI 表单数据（807）、Vue/pinia/axios/DOM/build 绑定（1,610）；它们没有「固定 JSON 输入输出」，不能进保真门禁。
3. 3 个候选合起来 139 行，规模只有 legado 案例（2,898 行）的 **4.8%**；能验证适配器机制，不能验证「大规模 js-ts 迁移」。

**推荐执行方式（若要 go）**：

- 范围：`apk2hap-cli/src/utils/` 的 3 个纯逻辑文件（`chapterProgress` / `souce` / `utils`），外层目录 analyze 实测 4 文件/472/30.1%（物理 468）。
- 先做 #1（9 行、零依赖、已有测试）→ 再接 #2（import 扩展名 + 小 shim）→ #3（3/4 函数）；每步都能独立完成闭包→上下文→golden→保真。
- 用合成 fixture（不复制 GPL 源码进仓库）；golden 由原实现跑出。
- 若 Lead 需要更大规模的 js-ts 证据：**换一个纯 TS 库/工具模块**（无 DOM/Vue/pinia 依赖），或退一步用 config 数据快照（807 行）做数据级回归；**不建议**把 modules/web 当整包案例。

**No-Go 条件（明确）**：如果要求「用 modules/web 整包验证 js-ts 适配器、并声称覆盖率 83.1%」→ **no-go**，因为 95.4% 的代码无法建立 golden。替代：优先做 `dart` 适配器（整包走 flutter_flutter 重编）或 `c-cpp` 纯算法库；js-ts 只作为「机制验证」小案例。

## 6. 每个候选的可复跑命令（路径均真实存在）

```bash
# 公共前置：模块分诊（34 文件 / 3,057 / 83.1%）
node cli/analyze-coupling.ts --root /mnt/d/Project/legado-with-MD3/modules/web --lang js-ts

# 候选所在目录（4 文件 / 472 行 analyze 口径 / 30.1%）
node cli/analyze-coupling.ts --root /mnt/d/Project/legado-with-MD3/modules/web/src/utils --lang js-ts

# #1 chapterProgress.ts（9 行）：文件存在 + Node 26 直接 import（现即可跑，实测输出 0）
test -f /mnt/d/Project/legado-with-MD3/modules/web/src/utils/chapterProgress.ts
node --input-type=module -e "const m=await import('file:///mnt/d/Project/legado-with-MD3/modules/web/src/utils/chapterProgress.ts');console.log(m.paragraphAtPosition([{start:0,endExclusive:7},{start:7,endExclusive:12}],2))"
# 闭包试跑（现行 extract-closure 已支持 --lang js-ts；chapterProgress → 1 文件/9 行）
node cli/extract-closure.ts --root /mnt/d/Project/legado-with-MD3/modules/web --entry src/utils/chapterProgress.ts --lang js-ts --closure-mode minimal

# #2 souce.ts（75 行）：存在 + 闭包试跑（现行：3 文件 + @vueuse/shared external）
test -f /mnt/d/Project/legado-with-MD3/modules/web/src/utils/souce.ts
node cli/extract-closure.ts --root /mnt/d/Project/legado-with-MD3/modules/web --entry src/utils/souce.ts --lang js-ts --closure-mode minimal

# #3 utils.ts（55 行）：存在 + 闭包试跑（现行：包含 utils.ts + 依赖）
test -f /mnt/d/Project/legado-with-MD3/modules/web/src/utils/utils.ts
node cli/extract-closure.ts --root /mnt/d/Project/legado-with-MD3/modules/web --entry src/utils/utils.ts --lang js-ts --closure-mode minimal

# 现状证据（2026-11-09 收口）：extract-closure/pack-context/gen-golden 均已支持 --lang js-ts；pack-context 命令如下
node cli/pack-context.ts --closure /mnt/d/Project/legado-with-MD3/modules/web/src/utils --lang js-ts
# gen-golden js-ts：缺 --main 时 exit 4 并写骨架；补完场景后重跑（--out 必须在 harness 目录之外）
node cli/gen-golden.ts --lang js-ts --out out/gen-golden/js-ts
node cli/gen-golden.ts --lang js-ts --main out/gen-golden/js-ts/harness.mjs --out out/gen-golden/web

# 现有测试（缺 typescript 依赖会失败；Node 26 可直接 import 绕过）
node --test /mnt/d/Project/legado-with-MD3/modules/web/scripts/chapter-progress.test.mjs

# adapt-arkts 复用现状（4 文件 / 0 改动 / 3 条 residual）
node cli/adapt-arkts.ts --src /mnt/d/Project/legado-with-MD3/modules/web/src/utils --out /tmp/adapt-js --json
```

## 7. 附：本次实测证据摘要

| 证据 | 结果 |
|---|---|
| analyze-coupling modules/web | 34 / 3,057 / 83.1% [high] |
| analyze-coupling apk2hap-cli/src/utils | 4 / 472 / 30.1%（物理 468） |
| Node 26 import `chapterProgress.ts` | 成功，边界用例返回 `0` |
| Node 26 import `utils.ts` | 失败 `ERR_MODULE_NOT_FOUND: @vueuse/shared` |
| Node 26 import `souce.ts` | 失败 `Cannot find module .../utils`（ESM 需要扩展名） |
| 副本 + shim + 扩展名修正后跑 `utils+souce` | 成功；两次输出逐字节一致 |
| `extract-closure` / `pack-context` `--lang js-ts` | ✅ 已支持（alias + 成员签名） |
| `gen-golden --lang js-ts --main <harness.mjs>` | 实测 exit 0（两次逐字节一致，写出 golden.json）；不稳定 harness exit 3；缺 harness exit 4 |
| `adapt-arkts` 处理 `apk2hap-cli/src/utils` | 4 文件 / 0 改动 / 3 residual（souce any、xboxGamepad as const/unknown） |
| 现有 `chapter-progress.test.mjs` | 失败：缺 `typescript` 包（无 node_modules） |
| auto-imports.d.ts 隐式全局 | 79 个（ElMessage/defineStore/computed 等） |
