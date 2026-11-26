# UI 语义映射与半自动化矩阵（状态/交互/主题/自绘；task-74）

[文档索引](README.md)

> 只分析，不写实现。审计日期：2026-11-10。对象：legado UI（M 315,932 行中的 UI 221,647 行）。
> 数据来源：docs/ui-headroom.md（419 Compose 文件/131,839 行、API 频次、骨架/状态/复杂三层）、docs/manual-reduction.md（UI M→S 50,468/78,074 组合）、apk2hap-cli/rules/ui-mapping.json（**version 5，sha256 f16f546e23de4069113b723760893144e9a9ab8fc3ac13d505760f40025905bf**）、out/ui-prototype/mapping.md 与 reports（AboutScreen 原型：build SUCCESSFUL、probe 65 模块/0/0、unsigned HAP 安装失败 9568320）、out/ui-prototype-pages2/mapping2.md 与 reports（v0.3 三页 smoke：About/List/Form；build SUCCESSFUL、probe 0/0）、out/review/b11-ui-skeleton.out（v0.3 覆盖率与测试记录，数量以该 artifact 为准）、out/manual-reduction/classified-dump.json（UI M 文件级分类）。
> 口径：本文的「M→S」是行数从 manual 移入 semi-automated 的估算，不等于已验证迁移；UI 没有 Node golden，半自动验收见 §3。

## 0. 结论

1. **能半自动的不是「UI」整体，而是「骨架 + 状态原语 + 少量交互/主题 token」**：UI 221,647 行中，ui-headroom 三层为骨架 40,270（18.2%）、状态/交互 87,688（39.6%）、自定义绘制/动画/手势/WebView/AndroidView 93,689（42.3%）。
2. **语义维度覆盖（可重叠）**：state 触及 161,252 行（72.8%）、interaction 117,591（53.1%）、theme 165,380（74.6%）、custom 81,991（37.0%）。覆盖广不等于可自动——同一个页面同时含状态/主题/交互，主题 token 与资源迁移仍要审计。
3. **M→S 区间（与 manual-reduction 一致，不新增魔法）**：保守 **50,468 行**、进取 **78,074 行**（骨架 60/85% + 状态 30/50%）；其中状态层 26,306/43,844，骨架层 24,162/34,230。custom 层 0；interaction/theme 大多已含在骨架/状态里，不能重复相加。
4. **对 manual 60.7% 目标的增量**：这层映射不额外超过 50,468/78,074；它是「让 UI 杠杆更可信」的细化。仅靠 UI 杠杆：78.13% → 约 65.6%；加上 adapter 11,022 行 → 约 62.9%；要走到 60.7% 还需 agent/vendored/skeleton 的其余部分。
5. **ui-skeleton（apk2hap-cli/rules/ui-mapping.json version 5 / sha f16f546e…）已纳入 safe rules**：Spacer→Blank、size/fillMaxSize→约束、Text 样式、verticalScroll→Scroll、简单 @State、onClick TODO、简单 LazyColumn；LaunchedEffect 仅占位（0.35）。**主题/字符串/图标仍被 excludedRules 排除，必须资源资产审计**；自绘/动画/手势/Sheet/Dialog/WebView 不自动。v0.3 三页节点覆盖 **53.3%→61.1%（+7.8pp）**，但 build/probe 0/0 不等于像素/行为等价。
6. **验证不能 fail-closed**：build+probe 能证明可编译/可达；unsigned HAP 安装失败（实测 errorCode 9568320）且截图截的是设备当前画面——截图不是验证。半自动验收 = 编译/probe + mapping 报告 + 人工清单 + （签名后）启动/截图留档，不承诺像素/行为等价。

## 1. 映射矩阵

**置信度分级**：1:1 机械（≥0.8，语法可直译且语义风险低）；部分语义（0.4-0.7，可生成但要人工核对）；仅人工（<0.4，不自动生成）。

### 1.1 状态（state）

UI M 中覆盖 469 文件 / 161,252 行（72.8%）。频次（UI M 内）：remember 1,842、mutableStateOf 1,210、LaunchedEffect 702、StateFlow 573、collectAsState 280、rememberSaveable 164、DisposableEffect 101、derivedStateOf 75、SideEffect 26、ViewModel 1,026。

| Compose/Android | ArkUI/HarmonyOS | 置信度 | 说明 |
|---|---|---:|---|
| remember { mutableStateOf(x) } | @State x | **0.75（部分）** | 声明可直译；ArkUI 无 Compose 重组，状态写入触发范围/子组件刷新语义不同 |
| mutableStateOf 放在 ViewModel/字段 | @State/@Link/AppStorage | **0.45（部分）** | 需决定提升到页面/父组件/AppStorage；@Link/@Provide/@Consume 是设计选择，不是机械映射 |
| derivedStateOf { } | @Computed / 派生 getter | **0.5（部分）** | 依赖追踪/缓存语义不同；复杂依赖需人工 |
| collectAsState(StateFlow) | @State + @Watch/订阅 | **0.4（部分/人工）** | Flow 生命周期/取消/背压需绑定；不能只改语法 |
| rememberSaveable | AppStorage/PersistentStorage/页面状态 | **0.45（部分）** | 序列化/恢复时机与 ArkUI 持久化不同 |
| SharedPreferences/DataStore（持久化状态） | Preferences/AppStorage/PersistentStorage | **0.5（部分）** | Android 的 key-value/异步流语义与 ArkUI 存储不同；迁移时状态所有权/恢复时机需人工 |
| LaunchedEffect(key) | aboutToAppear / onPageShow | **0.35（人工核对）** | Compose 按 key 重组触发；ArkUI 是生命周期一次/页面显示；取消语义不同 |
| DisposableEffect / SideEffect | aboutToDisappear / onPageHide | **0.25（仅人工）** | 清理时机、副作用顺序需手写 |
| ViewModel（状态/协程） | 页面状态 + AppStorage/自定义 Store | **0.3（仅人工）** | 生命周期/共享范围/依赖注入都要重设计 |
| @State/@Link/@Provide/@Consume 选择 | — | — | 不是 1:1 语法问题，是状态所有权设计；必须人工 |

**结论**：状态「原语」可半自动（remember/mutableStateOf 简单类型）；Flow/ViewModel/Effect 是语义层，不能按正则批量转。

### 1.2 交互（interaction）

UI M 中覆盖 347 文件 / 117,591 行（53.1%）。频次：onClick 2,352、semantics 397、clickable 174、combinedClickable 71、pointerInput 49、detectTapGestures 20、onKeyEvent 14、focusable 12、draggable 10。

| Compose/Android | ArkUI/HarmonyOS | 置信度 | 说明 |
|---|---|---:|---|
| clickable / onClick | .onClick | **0.9（1:1 语法）** | 回调体不生成（留 TODO）；涟漪/焦点/无障碍不同 |
| combinedClickable（长按/双击） | .onClick + gesture 组合 | **0.5（部分）** | 长按/双击需 GestureGroup；优先级/冲突需人工 |
| pointerInput / detectTapGestures | TapGesture / GestureGroup | **0.35（人工核对）** | 坐标系、事件消费、指针数量语义不同 |
| draggable / swipeable | PanGesture / SwipeGesture | **0.3（人工）** | 惯性/回弹/嵌套滚动差异大 |
| focusable / onKeyEvent | .focusable / .onKeyEvent | **0.5（部分）** | 焦点顺序/键盘映射/系统键需核对 |
| semantics / contentDescription | accessibility 属性 | **0.4（部分）** | 需逐控件补无障碍文本；测试口径不同 |
| 无障碍/自动化测试（UiTest） | 无现成等价 | **仅人工** | 本文不承诺；需单独 spike |

### 1.3 主题（theme）

UI M 中覆盖 510 文件 / 165,380 行（74.6%）。频次：stringResource 4,990、colorScheme 1,706、typography 780、MaterialTheme 138、painterResource 16。

| Compose/Android | ArkUI/HarmonyOS | 置信度 | 说明 |
|---|---|---:|---|
| MaterialTheme.colorScheme.* | 资源 token / $r('app.color.*') | **0.5（部分）** | 需 token 表 + 主题层级；硬编码会把暗色/多主题做死 |
| MaterialTheme.typography.* | 资源 font/fontSize token | **0.5（部分）** | 字体族/行高/字重映射；系统字体差异 |
| stringResource(R.string.x) | $r('app.string.x') | **0.8（1:1，前提）** | **前提：资源已导入/资产审计**；否则只能静态化 + TODO |
| painterResource(R.drawable.x) | $r('app.media.x') | **0.6（部分）** | 需把 drawable 转成工程媒体资源；矢量化/密度差异 |
| 深色/多主题（isSystemInDarkTheme、Miuix/Material 分支） | 资源限定符/主题切换 | **0.3（人工）** | 主题分支选择、颜色回退、动态换肤都要人工 |
| 图标（Icon/AppIcons） | SymbolGlyph/媒体资源 | **0.4（部分）** | 图标库/字形/尺寸不一致；原型只能用文字占位 |

**结论**：主题不是「找等价 API」而是「资源 + token 表 + 主题分支」三件事；没有资产审计时，safe rule 只能生成静态 TODO，不能算 M→S。

### 1.4 自绘 / 布局（custom）

UI M 中覆盖 204 文件 / 81,991 行（37.0%）。频次：WebView 363、Path 148、Layout( 114、Canvas 51、AndroidView 23、drawBehind 23、drawWithContent 21、SubcomposeLayout 4。

| Compose/Android | ArkUI/HarmonyOS | 置信度 | 说明 |
|---|---|---:|---|
| Canvas / drawBehind / drawWithContent | Canvas / Path / Shape / onDraw | **0.15（仅人工）** | DrawScope、坐标/密度、裁剪、性能模型不同；无像素等价 |
| Path（绘制路径） | Path | **0.25（仅人工）** | 路径 API 近似但绘制上下文/填充规则不同 |
| SubcomposeLayout / 自定义 Layout / Layout( | 自定义布局/measure | **0.1（仅人工）** | 测量/放置协议不同；没有 1:1 |
| WebView | Web 组件 | **0.15（仅人工）** | JS 桥/生命周期/权限/手势差异大 |
| AndroidView 互操作 | XComponent/嵌入 | **0.1（仅人工）** | 无通用等价 |
| 动画（animate*AsState/AnimatedVisibility/transition） | animateTo/显隐过渡 | **0.2（仅人工）** | 曲线/插值/布局动画模型不同 |
| 手势（复杂 pointerInput） | GestureGroup | **0.2（仅人工）** | 事件语义/消费/冲突 |
| Scaffold/TopAppBar/Sheet/Dialog 复合 | 手写 Column/Row/自定义组件 | **0.3（部分）** | 只能生成近似占位；行为/安全区/返回栈需人工 |

**结论**：custom 层 93,689 行（ui-headroom 口径）不做自动等价；最多人工重写，且验证只能到「编译/启动/截图 + 人工清单」。

## 2. UI 221,647 行的分层与 M→S 区间

### 2.1 三层（互斥，来自 ui-headroom）

| 层 | 行数 | 占 UI | M→S 保守 | M→S 进取 | 置信度依据 |
|---|---:|---:|---:|---:|---|
| 骨架（无状态/无复杂绘制） | 40,270 | 18.2% | 24,162（60%） | 34,230（85%） | 白名单直译；仍需 build/probe |
| 状态/交互（可半自动） | 87,688 | 39.6% | 26,306（30%） | 43,844（50%） | 状态原语可映射，Effect/Flow/ViewModel 需人工 |
| 自定义绘制/动画/手势/WebView/AndroidView | 93,689 | 42.3% | 0 | 0 | 不做自动等价 |
| **合计** | **221,647** | **100%** | **50,468** | **78,074** | 与 manual-reduction 一致 |

### 2.2 语义维度覆盖（可重叠，不能相加）

| 维度 | 覆盖文件 | 覆盖行 | 占 UI | 主要 API | M→S 归属 |
|---|---:|---:|---:|---|---|
| state | 469 | 161,252 | 72.8% | remember/mutableStateOf/LaunchedEffect/collectAsState/ViewModel/StateFlow | 主要贡献 26,306/43,844（状态层） |
| interaction | 347 | 117,591 | 53.1% | onClick/clickable/pointerInput/semantics | 大部分已含在骨架/状态；单独最多约 4,667/7,001（interaction-only 互斥行 9,334 的 50/75%），不额外加总 |
| theme | 510 | 165,380 | 74.6% | stringResource/colorScheme/typography/MaterialTheme | 已含在骨架/状态；无资产审计不增加 M→S |
| custom | 204 | 81,991 | 37.0% | Canvas/Path/Layout/WebView/AndroidView | 0（不做自动） |

> 解释：一个页面可以同时被 state/theme/interaction 命中，所以覆盖行相加会超过 221,647；M→S 总量以 §2.1 三层为准。interaction-only 行（9,334）是保守估计里未单独计入的部分，进取档若启用简单交互映射，可再多约 4.7k，但会与骨架/状态重叠，不重复计。

### 2.3 为什么不是更高/更低

- **不能更高**：状态 87,688 行里，真正的「简单原语」只是一部分；Effect/Flow/ViewModel 占相当比例（ViewModel 1,026 次、StateFlow 573 次），且 ArkUI 生命周期语义不同；custom 93,689 行无 1:1。
- **不能更低**：骨架 40,270 行是明确的布局/文本/修饰符，已有 AboutScreen 原型实证（182 行、probe 0/0）；状态原语的机械部分也真实存在。
- **主题的杠杆被高估**：theme 覆盖 74.6% 的 UI 行，但多数是「页面上用了 MaterialTheme/stringResource」；真正可自动的是资源 key 已存在的 stringResource/颜色 token，缺资产审计时只能静态化。

## 3. 验证：为什么不能 fail-closed，半自动验收标准

### 3.1 现有证据（AboutScreen 原型，out/ui-prototype）

- build-hap：**BUILD SUCCESSFUL**（logs/build.log）。
- reachability-probe：**65 模块 / 0 ERROR / 0 WARN / pass=true**（reports/reach.json）。
- 安装：unsigned HAP **install 失败，errorCode 9568320（缺签名）**；launch skipped；device-test 截的图是设备当前画面，**不是原型页面**（device/about.jpeg，102,214 B）。
- 行数：About.ets 182 行 vs 原 AboutScreen.kt 298 行（Material 主体约 153 行；Miuix/Overlays 未覆盖）。

### 3.2 验证分层

| 层 | 手段 | 能证明 | 不能证明 |
|---|---|---|---|
| T0 编译 | build-hap | 语法/API/依赖可用 | 布局/行为正确 |
| T1 探针 | reachability-probe 0/0 | 全量可达 + ArkTS 规则通过 | 语义/运行时 |
| T2 启动 | 签名 HAP + device-test install/launch/hilog | 能装、能起、不崩 | 页面内容/交互 |
| T3 截图 | device-test screenshot + 人工清单 | 有图留档 | 不是像素/行为等价；unsigned 装不上就截不到 |
| T4 UI 自动化 | UiTest/无障碍树 | 未来可能 | 未接入/未验证；本文不承诺 |

### 3.3 半自动验收标准（建议）

1. build-hap SUCCESSFUL；probe **0 ERROR / 0 WARN**。
2. mapping.md 必含：mapped 组件数、unmapped/stub 数、manualPoints 清单（主题/资源/Sheet/平台动作）、每条 TODO 的源行号。
3. 签名 HAP 后 install+launch 成功；hilog 无 fatal/exception。
4. 截图 + 人工检查清单：关键文案、主要控件、空态/错误态可见。
5. **不承诺**：像素对齐、动画/手势/无障碍等价、真实平台动作（OpenUrl/CheckUpdate 等）。
6. 对每个页面记录人工点数量（类似 ArkTS 的 manual points），作为 M→S 的行数证据，而不是「生成了就算迁移」。

## 4. apk2hap-cli/cli/ui-skeleton 的 safe rules（apk2hap-cli/rules/ui-mapping.json version 5）

当前 **version 5（sha256 f16f546e23de4069113b723760893144e9a9ab8fc3ac13d505760f40025905bf）**：组件 Column/Row/Box/Stack/Scroll/List/LazyColumn/ListItem/Divider/Spacer/Text/AppText/Image/TextInput/AppTextField/TextArea/Toggle/AdaptiveSwitch/Button/FilledTonalIconButton/SmallPlainButton/TopBarActionButton/AppFloatingActionButton/AppScaffold/AppModalBottomSheet/SplicedColumnGroup/TopBar/AppTopBar；Modifier fillMaxWidth/fillMaxSize/padding/width/height/weight/clickable/onClick/onChange；未识别组件生成 @Builder stub（Text 占位）。safeRules 共 8 条（spacer/size/text/verticalScroll/state/onClick/lazyItems/launchedEffect，id 与置信度已对 `apk2hap-cli/rules/ui-mapping.json:59-99` 核对，自 v3 起未变），excludedRules 6 条（资源、主题、动画/手势/Canvas/自定义 Layout、Sheet/Dialog/WebView/AndroidView、ViewModel/导航）。v3→v5 的其它增量（`templates`/`themeTokens`/`gestures`/`canvas`/`lifecycle` 等键）本文未逐项复核，属未核实。

### 4.1 safe rules（已实现 #1-4、#7-10；#5-6 仍待资产审计）

| # | 规则 | 置信度 | 前提/条件 | 产出 |
|---|---|---:|---|---|
| 1 | Spacer → Blank | 0.9 | 无其他副作用 | Blank() + 尺寸 |
| 2 | Modifier.size/fillMaxSize/heightIn/widthIn 子集 → width/height/constraintSize | 0.85 | 数值/百分比可解析 | 尺寸属性 |
| 3 | Text(fontSize/fontColor/fontWeight/textAlign) → Text 属性 | 0.9 | 字面量或已解析 token | 文本样式 |
| 4 | verticalScroll(rememberScrollState()) → Scroll | 0.8 | 单层滚动 | Scroll(){Column} |
| 5 | stringResource(R.string.x) → $r('app.string.x') | 0.8 | **资源 key 已存在（资产审计）** | 资源引用 |
| 6 | Image(painterResource) → $r('app.media.x') | 0.6 | 资源已导入且尺寸可知 | 图片 |
| 7 | remember { mutableStateOf<Boolean/String/Int> } → @State | 0.7 | 仅简单本地状态、无 Flow/Effect | @State |
| 8 | onClick lambda → .onClick(() => { /* TODO */ }) | 0.9（语法） | 回调体不生成 | 交互占位 |
| 9 | LazyColumn + 简单 items → List/ForEach | 0.6 | item 内容在白名单；否则标 manual | List 骨架 |
| 10 | LaunchedEffect(Unit) → aboutToAppear 占位 | 0.35 | **不自动语义**，只生成 TODO | 生命周期占位 |

> 在 version 5 下 #1-4、#7-10 的实现证据仍取自 out/review/b11-ui-skeleton.out（测试数量以该 artifact 与实测为准，本文不写死）；**#5-6（stringResource/Image）仍在 excludedRules，需资源资产审计后另立规则**；LaunchedEffect 只生成 TODO，不自动语义。

### 4.2 必须 manual（不加入 safe rules）

- Scaffold/TopAppBar/Sheet/Dialog/复合组件（SettingItem/TextCard/SelectionItemCard）——stub/近似占位，不算迁移。
- 主题分支（Miuix vs Material）、暗色/多主题、颜色/typography token、图标库。
- 资源/字符串/图片导入：需资产审计 + 许可证核对。
- 动画/手势/WebView/AndroidView/Canvas/自定义 Layout/SubcomposeLayout。
- ViewModel/StateFlow/LaunchedEffect 的取消与重组语义；导航/权限/平台 Intent 动作。
- 任何像素/行为等价承诺。

### 4.3 v0.3 三页覆盖率与 72% 口径澄清

| 页 | v0.2 节点覆盖 | v0.3 节点覆盖 | v0.3 节点/总数 | v0.3 生成行/源行 |
|---|---:|---:|---:|---:|
| AboutScreen | 45.5% | **47.8%** | 11/23 | 298→69 |
| List（BrowseSourcesPage） | 50.0% | **66.7%** | 2/3 | 44→38 |
| Form（HighlightTagRuleEditSheet） | 64.3% | **68.8%** | 11/16 | 177→67 |
| 三页平均 | **53.3%** | **61.1%（+7.8pp）** | — | — |

- 覆盖率口径：**白名单节点被映射数 / 源页面节点总数**；三页平均 = 各页节点覆盖率的算术平均（53.3%→61.1%），不是按行数加权。
- build+probe：三页均 build-hap SUCCESSFUL、reachability-probe **0 ERROR / 0 WARN**（List/Form 各 68 模块）。
- **mapping2 的「约 72%」不是节点覆盖率**：它是 v0.2 三页「生成行/源行」= (182+82+108)/(298+44+177) = 372/519 ≈ 71.7%；生成行含注释/静态示例数据，且 List 页 44→82 行会超过 100%，因此**不能当覆盖率**。v0.2 单页 About 的节点覆盖是 **45.5%**，v0.3 才到 47.8%。
- 结论：对外只引用节点覆盖率（45.5/47.8、50/66.7、64.3/68.8、53.3/61.1）；72% 只能标注为「生成行/源行」，不得与覆盖率混用。

### 4.4 ui-skeleton 输出契约（已有，建议强化）

- 输入：单个 Compose .kt；输出：Name.ets + mapping.md。
- mapping.md 必须列出：mapped、unmapped、stubCosts、manualPoints（含源行号）、未迁移资源/主题/文案。
- 门禁：build-hap + probe 0/0；不通过不进入下一层。
- 不做：自动替换上游页面、自动签名/安装、像素比较。

## 5. 对 manual 60.7% 目标的增量

| 项 | 保守 | 进取 |
|---|---:|---:|
| UI 骨架+状态（本文细化） | 50,468 | 78,074 |
| 其中 state 层 | 26,306 | 43,844 |
| 其中骨架层 | 24,162 | 34,230 |
| 折算 manual 下降 | -12.5pt | -19.3pt |
| 加 adapter M→S（manual-reduction §3b） | 11,022 | 19,289 |
| 合计（仅这两项） | 61,490（-15.2pt，约 62.9%） | 97,363（-24.1pt，约 54.0%） |
| 目标 60.7% 还差 | 约 2.2pt（agent/vendored/skeleton 其余） | 已低于目标，但置信度低 |

> 本文的语义矩阵不产生「超过 50,468/78,074」的新增；它把 UI 杠杆拆到可执行规则，并给出哪些不能算。要达到 60.7%，还需要 manual-reduction 里的其余杠杆（agent 7,435 + vendored 1,478 等）。

## 6. 复跑与证据

- UI 分层：docs/ui-headroom.md（419 Compose/131,839 行；骨架/状态/复杂）。
- M 拆解与杠杆：docs/manual-reduction.md（UI 221,647；50,468/78,074）。
- safe rules：apk2hap-cli/rules/ui-mapping.json（**version 5；sha256 f16f546e23de4069113b723760893144e9a9ab8fc3ac13d505760f40025905bf**）；v0.3 三页覆盖 53.3%→61.1%（out/review/b11-ui-skeleton.out）；v0.2 三页行数比 72% 见 out/ui-prototype-pages2/mapping2.md（非节点覆盖率）。
- 原型（v0.2）：out/ui-prototype/mapping.md、reports/reach.json、logs/build.log、reports/device.json（unsigned 安装失败 9568320）；三页（v0.3）：out/ui-prototype-pages2/mapping2.md、reports/reach-list.json、reports/reach-form.json、logs/build.log、reports/device.json（同样 9568320）。
- 文件级分类：out/manual-reduction/classified-dump.json（UI M 940 文件/249,547 行，按 221,647 校准）。
- 频次/覆盖统计：本报告按 UI M 文件文本统计（grep 级正则），可复跑：对每个 UI M 文件统计 dims 正则并汇总；结果见 §1/§2 数字。
- 说明：out/conversion-share 已清理，权威值取自 apk2hap-cli/rules/conversion-share.json conservative.reference；本报告未改代码/README/公开 docs。

## 7. 风险与边界

- **语义差异**：状态观察/重组、Effect 生命周期、Flow 取消、焦点/手势/无障碍都不是语法映射；置信度低的部分必须人工。
- **资源与主题**：stringResource/painterResource 只有在资源资产审计后才可 1:1；否则静态化会破坏暗色/多语言。
- **验证缺口**：UI 无 Node golden；unsigned HAP 装不上；截图不是等价证明；UiTest 未接入。
- **样本**：AboutScreen 单页原型 182 行；其他页面类型（列表/表单/详情）未验证，规则需 2-3 页灰度。
- **不写实现**：本文只给矩阵、区间、safe rules 与验收标准；ui-skeleton 的代码改动不在本任务。
