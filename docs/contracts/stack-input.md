# 输入契约：stack-input

契约版本: 6

> 2026-11-22（Lead 裁决 R1/C1/C2/H2/I1/I2：kind 只描述输入形态、作用域按栈解析；`stacks` 增加 `web`/`cordova`/`ionic`；`scope.excluded[].reason` 扩为四类（补 `not-in-include-closure`/`symlink-skipped`），登记排除优先级与同路径唯一）。依据：out/verify/report.md、out/verify/results.json、apk2hap-cli/docs/migration-routes.md。判定入口已落地；实现侧需接受 `stack-input/6`（此前 `/2` 兼容 `/1`，`/3`–`/5` 已登记）。

## 1. 契约目的

这份边界防止六类错误：

1. **kind 编码技术栈。** 旧设计把「是不是 Android」写进 kind：Flutter/RN/Electron 工程根没有 settings.gradle，就会落进 unknown，进而被强制判不出，四条 external 路线根本选不出来（Lead 裁决 R1）。**kind 只描述输入形态**，栈由 `stacks[]` 单独承载。
2. **把 vendored 代码当自有模块。** legado 的实测陷阱：vendored KMP 源码在 `.refs/miuix-src/miuix-core/commonMain`；按「扫全树（含隐藏目录）」口径，kmp 与 source 各 3 分、分差 0，直接落进 ambiguous（report.md:33）。
3. **把产物目录计入规模。** node_modules、build、.gradle 里的文件不是用户工程量；计入会同时抬高多条路线的分数。
4. **对 APK 读内容假装能判栈。** dex 内平台代码不可见（report.md:11），APK 形态只能靠 zip 条目名做指纹匹配。
5. **作用域不落盘。** 同一仓库换作用域会换结论（report.md:33 的两种口径）；契约要求作用域写成可 diff 的 JSON。
6. **空作用域被当成输入错误。** 无栈证据是「判不了」（退出码 2），不是「输入不合法」；不得用拒绝条件把两者混为一谈。

## 2. 结构定义

### 2.1 kind（三值，只描述形态）

| kind | 判定条件 | 必填证据 | 实测样本 |
|---|---|---|---|
| `source-tree` | 目录输入（非 zip），且至少命中一个栈：settings.gradle(.kts)+AndroidManifest → android；pubspec.yaml 含 `sdk: flutter` → flutter；package.json 含 react-native/expo → rn；package.json 含 electron 或 electron-builder 配置 → electron；Android 壳 + assets/www → webview；index.html 或 vite/webpack/rollup 构建配置且无 electron 依赖 → web（tauri 归 web 的独立细分，由 detect 处理）；`config.xml`(widget) 或 cordova 依赖或 `www/index.html` → cordova；`capacitor.config.*` 或 `@capacitor/*` / `@ionic/*` 依赖 → ionic | `stacks[]` + `scope` | legado-with-MD3（android，include 4 个模块，report.md:6）；lx-music-desktop（electron，report.md:15）；lx-music-rev（web/tauri，report.md:16） |
| `apk` | 输入是 .apk（zip），只读 central directory 条目名 | `apk.entries`、`hasManifest`、`contentHash`、`stacks[]`（按指纹） | 4 个合成 APK 夹具（report.md:49，占位字节，非可运行包） |
| `unknown` | 目录存在，但无任何栈证据：无构建描述符、无框架指纹、无可识别源码根 | `scope.stacks=[]` + 观察到的入口文件列表 | 无真实样本；空目录/随机文件属此类 |

关键约束：**kind 不编码栈**。新增 Flutter/RN/Electron/web 不会新增 kind；多栈命中就是 `source-tree` + `stacks:["flutter","android"]`；web 与 electron 互斥（都由 package.json 依赖区分），tauri 归 web。 另：electron/tauri 命中时不计 cordova/ionic；**cordova 与 ionic 同时命中判 ionic**（Capacitor 是运行时，Cordova 插件可共存）；web 与 cordova/ionic 互斥（WebView 宿主壳优先，否则与 arkweb-host 恒 ambiguous）。

### 2.2 作用域解析（按命中的栈决定）

1. 先按 §2.1 定 kind；`source-tree` 必须先收集 `stacks[]`（可多值）。
2. **按栈解析 scope**；命中多个栈时 scope = 各栈作用域并集，`scope.stacks` 全记。
3. **android**：只认 settings.gradle(.kts) 的 include 声明；归一 `:app`→`app`、`:modules:book`→`modules/book`；禁止文件系统自动发现模块。deny：`.refs`、`node_modules`、`build`、`.gradle`、`vendor`、`third_party`、`Pods` 与任意以 `.` 开头的目录段。
4. **flutter**：`pubspec.yaml` 所在目录 + `lib/` + 该工程的 `ohos/` 目标目录（存在才记）。
5. **rn**：`package.json` 所在目录 + `android/app/src/main/assets` 等实际存在的载体目录（存在才记）。
6. **electron**：`package.json` 所在目录（须含 electron 依赖或 electron-builder 配置）。
7. **webview**：Android scope + `assets/www`。
8. **web**：项目根（`index.html` 或 `vite.config.*`/`webpack.config.*`/`rollup.config.*` 所在目录）+ `dist/` 或 `www/`（存在才记）；`package.json` 含 electron 依赖时不属于 web（tauri 归 web，作为独立细分由 detect 处理）。
9. **兜底**：未命中任何栈 ⇒ `kind=unknown`，`scope.modules` 固定为 `["."]`（单条 `{name:".", path:".", exists:true}`），`resolvedBy:"unknown"`；**`unknown` 不得再用 settings include 兜底成空数组**。旧口径「未命中任何栈时用 Android 默认规则解析 include」只保留给已命中 android 的 `source-tree`。 **仅 `source-tree` 适用**：`kind=apk` 且八栈指纹全未命中时不得走 unknown，固定 `resolvedBy:"apk-default"`、`scope.modules=["apk"]`（C2）。
10. **android 作用域为空 ⇒ 判不出**（不是输入错误，不带 `E_`）：`kind=source-tree` 且命中 android、`settings.gradle(.kts)` 存在而 include 为空 ⇒ `scope.modules=[]`，**不得用 `["."]` 假装知道模块名，也不得回退 `android-default`**，`resolvedBy` 记首个栈名；verdict 侧 `projectRoute.route=null`、`confidence:"low"`、`requiresHuman:true`、`moduleRoutes=[]`、reason「android 作用域为空」、退出码 **2**（见 stack-verdict.md §2.3 第 7 条）。
11. 被跳过的路径逐条记录 `{path, reason}`，不许汇总成一行数字。
12. **APK 路径只读 zip 条目名**，不读条目内容；不执行、不反编译、不解析 dex。
13. **cordova / ionic**：`scope.modules=["."]`；`extraRoots` 取存在的 `www` / `dist`（与 web 一致）。互斥：electron/tauri 命中时不计 cordova/ionic；cordova 与 ionic 同时命中判 **ionic**（Capacitor 是运行时，Cordova 插件可共存）；web 与 cordova/ionic 互斥（WebView 宿主壳优先，否则与 arkweb-host 恒 ambiguous）。
14. **.gitignore 排除**：扫描工具默认读取作用域内 `.gitignore`（含嵌套），命中路径按 §2.6 记入 `excluded`，reason 为 `gitignore:<pattern>`；`--ignore-gitignore` 可关闭（仅诊断用）。

### 2.3 输入产物 JSON

```json
{
  "schemaVersion": "stack-input/6",
  "kind": "source-tree",
  "root": "/mnt/d/Project/legado-with-MD3",
  "stacks": ["android"],
  "sources": [
    { "type": "settings", "path": "settings.gradle", "sha256": "…" },
    { "type": "manifest", "path": "app/src/main/AndroidManifest.xml" }
  ],
  "scope": {
    "resolvedBy": "android",
    "modules": [
      { "name": "app", "path": "app", "exists": true },
      { "name": "modules:book", "path": "modules/book", "exists": true },
      { "name": "modules:rhino", "path": "modules/rhino", "exists": true },
      { "name": "baselineprofile", "path": "baselineprofile", "exists": true }
    ],
    "extraRoots": [],
    "excluded": [
      { "path": ".refs/miuix-src", "reason": "deny-segment:.refs" },
      { "path": "node_modules", "reason": "deny-segment:node_modules" },
      { "path": "generated", "reason": "gitignore:generated/" },
      { "path": "docs", "reason": "not-in-include-closure" },
      { "path": "linked-src", "reason": "symlink-skipped" }
    ]
  },
  "apk": null,
  "options": { "includeVendor": false, "ignoreGitignore": false },
  "contentHash": "sha256:…"
}
```

**`contentHash` 的材料与可复算边界（E2）：** `material = kind + "\n" + JSON.stringify(stacks) + "\n" + root + "\n" + JSON.stringify(sources)`（`sources` 按 `path` 字典序），`contentHash = "sha256:" + sha256(material)`。加入 `kind`/`stacks`/`root` 的原因：零描述符输入（`kind=unknown`、`sources=[]`）只拼 `sources` 会得到同一个空串哈希，区分不了两次不同输入。

**显式登记：材料含绝对路径 `root`，故跨机器 / 跨挂载点复算不成立；只保证同机器、同路径稳定。** 需要跨机器比对时，改比 `sources[].sha256` 的有序集合，不比 `contentHash`。

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `schemaVersion` | string | 是 | 固定 `"stack-input/6"` |
| `kind` | enum | 是 | §2.1 三值之一 |
| `root` | string | 是 | 输入根绝对路径 |
| `stacks` | string[] | 是 | 命中的栈：`android`/`flutter`/`rn`/`electron`/`webview`/`web`/`cordova`/`ionic`；`unknown` 时为 `[]`；APK 按指纹填 |
| `sources` | array | 是 | `{type, path, sha256?}`；实际读过的描述符与指纹文件 |
| `scope.resolvedBy` | string | 是 | 首栈名（含 `cordova`/`ionic`）；`kind=unknown` 固定 `"unknown"`；`"android-default"` 只用于已命中 android 的 `source-tree` 取模块名；`"apk-default"` 用于 `kind=apk` 且八栈指纹全未命中（C2） |
| `scope.modules` | array | 是 | `{name, path, exists}`；命名按 `kind` 定死：`source-tree` 为命中栈解析出的模块 id 列表（android 用 settings include 名；flutter/rn/electron/webview/web/cordova/ionic 均为 `["."]`）；`apk` 固定 `["apk"]`；`unknown` 固定 `["."]` |
| `scope.extraRoots` | string[] | 是 | 栈特有目录：flutter 的 `lib`/`ohos`、rn 的载体目录、webview 的 `assets/www`、web/cordova/ionic 的 `www`/`dist`（存在才记） |
| `scope.excluded` | array | 是 | `{path, reason}`，逐条、同路径唯一；`reason` 取 `deny-segment:<segment>` / `gitignore:<pattern>` / `not-in-include-closure` / `symlink-skipped`（优先级见 §2.6） |
| `apk` | object\|null | 是 | `{path, entryCount, fingerprints[], hasManifest, contentHash}`；非 APK 为 null |
| `options` | object | 是 | `{includeVendor: boolean, ignoreGitignore: boolean}`；均默认 false；includeVendor 只放宽 vendor/third_party/Pods，ignoreGitignore 仅诊断用 |
| `contentHash` | string | 是 | 对 `kind`/`stacks`/`root`/`sources` 的有序拼接做 sha256；**含绝对路径，跨机器不可复算**（见上） |

### 2.4 拒绝条件

拒绝 = 不产出 verdict，以退出码 2 结束（见 gate-exit-codes.md），并输出 reason code：

| code | 条件 |
|---|---|
| `E_INPUT_MISSING` | 输入路径不存在或不可读 |
| `E_DESCRIPTOR_UNREADABLE` | 命中的构建描述符（settings.gradle / pubspec.yaml / package.json）不可解析 |
| `E_INCLUDE_ESCAPE` | 任一 include 解析后逃出输入根 |
| `E_APK_NOT_ZIP` | .apk 不是 zip，或 central directory 不可读 |
| `E_APK_NO_MANIFEST` | zip 条目里没有 `AndroidManifest.xml` |

明确**不构成**拒绝的情况：

- **空作用域**（`stacks=[]`，即 `kind=unknown`）→ 判不出，退出码 2，reason 不带 `E_` 前缀；`unknown` 的 `scope.modules` 固定 `["."]`，不随 include 为空而变化。
- 有 settings 但没有任何 Android 插件 → 仍是 `source-tree`（按栈解析），由 verdict 判路线。
- 目录里只有 `.refs/` 之类被跳过的内容 → 判不出（不是输入错误）。

### 2.5 多栈与 APK 指纹的裁决

1. 多栈命中：scope 取并集；`stacks` 全记；verdict 侧若两栈各自指向不同路线，按 ambiguous 处理（stack-verdict.md §2.3）。
2. APK 指纹只用于**定栈或推翻**源码侧结论：例如 APK 含 `libflutter.so` 而源码侧判 android，按冲突记入 ambiguous，不得取其一了事。
3. 指纹只能证明「是哪个框架」，不能证明「能重编」；可重编性写进该路线的 `unverified`。

### 2.6 排除来源与 `excluded[].reason`（schema 6）

1. 扫描工具默认读取作用域内的 `.gitignore`，命中的路径写入 `scope.excluded`，`reason` 为 `gitignore:<pattern>`；`pattern` 是该 `.gitignore` 中的**原始模式串**（例如 `generated/`，不做归一化）。
2. **优先级（先命中者胜）**：deny 段集合与隐藏目录 → `.gitignore` → include 闭包（`not-in-include-closure`）→ 符号链接（`symlink-skipped`）。同一路径在 `excluded` 中只出现一条；已被前序来源排除的路径不再记后续原因。
3. gitignore 规则遵循 git 语义的**最小实现**：注释/空行忽略；尾部 `/` 仅匹配目录；前导 `/` 锚定该 `.gitignore` 所在目录；`*` 不跨目录；`**` 跨目录；`!` 取反；嵌套 `.gitignore` **深层优先**。
4. 默认开启；`--ignore-gitignore` 仅用于诊断，关闭后 `excluded` 不含任何 `gitignore:*` 条目，其余行为与引入前一致。
5. 不可读或格式异常的 `.gitignore` **不报错**：降级为无规则，并留一条 warning（不影响退出码）。
6. `not-in-include-closure`：源码树内但不在 settings.gradle(.kts) include 闭包内的目录（android 多模块工程特有；无 settings 文件时不产生该 reason）。
7. `symlink-skipped`：符号链接不跟随（防止目录环与越界），链接目标不进入 scope。

`excluded[].reason` 的完整取值（四类）：

- `deny-segment:<segment>`：deny 段集合或隐藏目录命中，segment 为原始目录段名（如 `.refs`、`node_modules`、`.git`）；
- `gitignore:<pattern>`：`.gitignore` 命中的原始模式串，不归一化（如 `generated/`）；
- `not-in-include-closure`：源码树内但不在 settings.gradle include 闭包内（android 多模块工程特有）；
- `symlink-skipped`：符号链接不跟随（防环与越界）。

新增第五类 reason 属破坏性变更，必须升 major。`not-in-include-closure` 与 `symlink-skipped` 在引入 gitignore 前已一直产出，本版补齐登记。

## 3. 不变约束

1. `kind` 三值与语义不可增删改；新增输入形态必须升 major。
2. **kind 永远不编码技术栈**；栈只出现在 `stacks[]`。新增 Flutter/RN/Electron/web/cordova/ionic 不得改 kind 枚举。
3. 作用域必须按命中的栈解析；Android 默认规则只在**未命中任何栈**时作为兜底，不得作为其它栈的默认。
4. deny 集合是下限：可以新增（升 minor 并登记），不得删除或静默忽略；`vendor`/`third_party`/`Pods` 的默认 deny 不得回退。
5. `--include-vendor` 默认必须为关；不得通过配置文件、环境变量改成默认开，也不得让开关放行隐藏目录与 `.refs` 等永久 deny 项。
6. APK 只读条目名不可改；一旦允许读内容，指纹判定就不可复算。
7. `scope`、`excluded`、`contentHash` 三个字段永远必填；缺一即契约失败。
8. 输入契约永不产出路线结论；kind/stacks 与 verdict 严格分离。
9. 版本规则：删字段、改名、改 kind 语义、改作用域解析规则 ⇒ major；只新增可选字段或新增 deny 项 ⇒ minor。
10. `stacks` 枚举固定为 `android`/`flutter`/`rn`/`electron`/`webview`/`web`/`cordova`/`ionic`；`kind=apk` 且八栈指纹全未命中时 `resolvedBy="apk-default"`，不得判 `unknown`（C2）。
11. cordova/ionic 互斥不可放宽：electron/tauri 命中时不计 cordova/ionic；cordova 与 ionic 同时命中必须判 **ionic**；web 与 cordova/ionic 互斥（H2）。
12. `.gitignore` 排除默认开启；`--ignore-gitignore` 只能用于诊断，不得成为默认值，也不得改变 deny/隐藏目录的优先级。
13. 同一路径在 `excluded` 中只允许一条记录，先命中者胜；deny/隐藏目录命中后不得再记 gitignore/include-closure/symlink；`.gitignore` 不可读时只能降级 warning，不得报错或改变退出码。
14. 排除优先级固定为 deny/隐藏目录 → gitignore → include 闭包 → symlink，不得调换；`not-in-include-closure` 只在 android 栈且 settings 文件存在时产生（I2）。

## 4. 校验方式

1. 骨架：`schemaVersion=="stack-input/6"`、`kind ∈ {source-tree, apk, unknown}`、`stacks` 与 `scope` 存在、`contentHash` 非空。
2. 形态一致：`kind=source-tree ⇒ stacks.length ≥ 1`；`kind=unknown ⇒ stacks.length == 0`；`kind=apk ⇒ apk != null`。
3. 解析规则：`scope.resolvedBy` 只能是 `stacks[0]`、`"unknown"`（`kind=unknown`）、`"android-default"`（仅已命中 android 的 `source-tree`）、`"apk-default"`（仅 `kind=apk` 且 `stacks=[]`）；`kind=unknown` 时不得出现栈名，也不得出现 `android-default`/`apk-default`。
4. 路径守卫（对 `modules[].path` 与 `extraRoots[]` 一起检查）：
```bash
node -e 'const j=require("./out/stack/input.json");const deny=new Set([".refs","node_modules","build",".gradle"]);const ps=[...j.scope.modules.map(m=>m.path),...j.scope.extraRoots];const bad=ps.filter(p=>p.split("/").some(s=>deny.has(s)||s.startsWith(".")));if(bad.length){console.error("deny hit",bad);process.exit(1)}'
```
5. Android 双向一致：`modules[].name` 集合 == 重新解析 settings 得到的 include 集合；目录缺失记 `exists:false`；include 为空时按 §2.2 第 10 条判不出（两侧同为空且 verdict 必须 `route=null`），不得用 `["."]` 凑数。
6. 覆盖开关：`includeVendor=false` 时模块与 extraRoots 不得出现 vendor/third_party/Pods；为 true 时可纳入但隐藏目录仍不得出现，`excluded` 逐条记录原因。
7. APK：`unzip -l` 可列且含 `AndroidManifest.xml`；只允许列名，禁止 `unzip -p`。
8. 拒绝路径：为每个 E_* 造夹具，断言退出码 2 且磁盘无 verdict.json；空目录夹具不得命中任何 E_*（应落 unknown）。
9. 栈枚举守卫：`stacks` 必须是 {android, flutter, rn, electron, webview, web, cordova, ionic} 的子集；`web` 与 `electron` 不得同时命中（tauri 允许，归 web）；cordova/ionic 与 electron/tauri 不得同时命中，web 与 cordova/ionic 不得同时命中，cordova 与 ionic 同时命中时 `stacks` 只保留 `ionic`（H2）。
10. `excluded[].reason` 枚举守卫：只允许 `deny-segment:<segment>`、`gitignore:<pattern>`、精确值 `not-in-include-closure`、精确值 `symlink-skipped` 四类；出现其它值即契约失败。
11. 去重：`excluded[].path` 不得重复；同一路径出现两条（如同时有 deny 与 gitignore）即失败（§2.6 第 2 条）。
12. 优先级：构造同一目录同时命中 deny、gitignore、include-closure、symlink 的夹具，断言只留最高优先级一条；顺序为 deny → gitignore → include-closure → symlink。
13. 开关：`options.ignoreGitignore=true` 时 `excluded` 不得含任何 `gitignore:*`；为 false 且仓库有 `.gitignore` 时，命中项必须出现。
14. include-closure：android 栈且 settings 文件存在时，源码树内未出现在 include 的目录必须记 `not-in-include-closure`；非 android 或无 settings 时不得出现该 reason。
15. symlink：符号链接不得被跟随进入 scope（不得出现链接目标内的路径）；被跳过的链接记 `symlink-skipped`。

## 5. 已知未覆盖

1. **Flutter/RN/Electron scope 未在真实工程上验证**：本机无真实 Flutter/RN 工程，也无 .apk（report.md:5、:54a）；规则按 pubspec/package.json 的存在性写成。
2. **`ohos/` 目标目录命名未验证**：不同 Flutter-OHOS 工具链可能用 `ohos/` 之外的目录名（如 `harmony/`），需一手证据后放宽。
3. **RN 载体目录未验证**：`android/app/src/main/assets` 只是最常见形态；新架构产物路径未核。
4. settings.gradle.kts、`project(":x").projectDir=...`、composite build（`includeBuild`）未覆盖。
5. **多栈无真实样本**：源码侧 + APK 指纹冲突的裁决规则未实测。
6. **`--include-vendor` 未实测**：默认 deny 已含 vendor 三目录，但开关真实使用未跑过；纳入后规模需人工确认。
7. **文件计数口径不一**：report.md:6 记「kt/java 文件 >4,000」，results.json:14 记 `kt_files_in_modules`=2,582；契约只要求落盘，不规定阈值。
8. 符号链接、大小写不敏感文件系统、超长路径未定义；实现未落地，§4 检查目前只能人工执行。
9. **`web` 栈未实测**：本机无纯 web / Tauri 工程；`index.html` + vite/webpack 的判据按 report.md:16 的形态写成，tauri 依赖与 `src-tauri` 的细分未验证。
10. **`contentHash` 不可跨机器复算**：材料含绝对 `root`，只保证同机同路径稳定；跨机器比对请用 `sources[].sha256` 集合（E2）。
11. **monorepo 深层 Cordova 工程不识别**：实现只认工程根 `config.xml(widget)`；嵌套在子目录的 Cordova 工程、以及 `platforms/ohos/` 内的 `config.xml` 不识别（H2）。
12. **`.gitignore` 为最小实现**：只读工程内 `.gitignore`（含嵌套），不读 global excludes、`.git/info/exclude` 与子模块规则；大小写敏感、`!` 取反与嵌套优先的真实工程行为未实测（schema 5 新增，未跑真实仓库回归）。
13. **`skippedDirs` 与 `excluded` 是两套字段**：assess 的 `skippedDirs` 与 detect 的 `excluded` 来源、语义不同；本契约只约束 `excluded`，两者是否合并未定（I2）。

## 变更记录

| 版本 | 日期 | 变更 | 触发 |
|---|---|---|---|
| 1 | 2026-11-21 | 初版：kind=android-source/android-apk/mixed/unknown；作用域只认 settings include | — |
| 2 | 2026-11-21 | kind 改为 source-tree/apk/unknown，只描述输入形态；作用域按栈解析 | Lead R1 |
| 3 | 2026-11-21 | stacks 增加 `web`；`resolvedBy` 增加 `apk-default` | Lead C1/C2 |
| 3（v3.1） | 2026-11-21 | 明确 `contentHash` 材料（kind/stacks/root/sources）与「含绝对路径、跨机器不可复算」 | 否（语义澄清） |
| 4 | 2026-11-21 | `stacks` 新增 `cordova`/`ionic` 两栈与作用域、互斥规则；`resolvedBy` 取栈名；APK 指纹仅辅助（H2） | **是（枚举新增取值，破坏性，升 4）** |
| 5 | 2026-11-22 | `scope.excluded[].reason` 新增 `gitignore:<pattern>`；登记排除优先级、git 语义最小实现、`--ignore-gitignore`、不可读降级（I1） | **是（枚举新增取值，破坏性，升 5）** |
| 6 | 2026-11-22 | `excluded[].reason` 扩为四类（补 `not-in-include-closure` / `symlink-skipped`），登记优先级 deny→gitignore→include-closure→symlink、同路径一条（I2） | **是（枚举扩权，破坏性，升 6）** |
