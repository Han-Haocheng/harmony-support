# UI 可转换性评估（Compose/XML → ArkUI；task-57）

[文档索引](README.md)

> 只分析，不写实现。审计日期：2026-11-10。对象：legado app/src/main/java/io/legado/app/ui 与 res/layout。
> 口径：不喊「UI 能/不能转」，按 **布局/结构树 → 状态/交互/生命周期 → 自定义布局/绘制/动画/手势 → 验证** 四层分别给证据与比例。
> 关键前提：当前 pipeline 的 fail-closed 依赖 **Node 重放 golden**（gen-golden 两次逐字节一致 + verify-fidelity 100%）；UI 没有这种标量 golden。「能生成骨架」≠「能验证等价」。

## 0. 结论

- **能机械映射的是「布局骨架」的一小部分**：419 个 Compose 文件 / 131,839 行中，**79 个文件（18.9%）/ 6,382 行（4.8%）** 既无复杂绘制/动画/手势/互操作，也无状态；这是最干净的骨架候选。放宽到「无复杂绘制但可有状态」是 **231 文件（55.1%）/ 41,383 行（31.4%）**，但状态、资源、导航仍需人工/半自动。
- **按行看更保守**：直接 UI 调用行（Column/Row/Text/…/Modifier）约 **10,229 行（7.8%）**；加上状态钩子行 2,870 行（2.2%）也只有 **~9.9%**。其余大部分是 Kotlin 业务、lambda、资源与参数，不能靠白名单直译。
- **复杂层占比高**：**188/419 文件（44.9%）/ 90,456 行（68.6%）** 至少含一种复杂特征（Canvas/draw*/动画/手势/AndroidView/WebView/Pager）；**76.9% 文件（93.1% 行）** 含状态/协程/副作用。
- **验证是短板**：device-test 能 check/install/launch/hilog/screenshot，但**没有 UI 树断言、没有像素 golden**；截图受设备/字体/主题/动画影响，不能当 fail-closed。
- **Go/No-Go**：**全量 Compose codemod = NO-GO**（比例低、语义缺口大、无验证）；**单页骨架原型 = 有条件 GO**（建议 AboutScreen.kt，2-3 人天；验收仅 build+probe 0+launch+screenshot，**不承诺像素/行为等价**）。

## 1. 四层口径（先定义再谈比例）

| 层 | 范围 | 当前 pipeline 能否验证 | 机械映射上限 |
|---|---|---|---|
| **L1 布局/结构树** | Column/Row/Box/Text/Image/Button/Lazy*/Scaffold/TopAppBar 及其 Modifier | 部分：probe 只能证明编译通过，不能证明布局树等价 | **高**（白名单直译），但只覆盖 UI 文件的一小部分行 |
| **L2 状态/交互/生命周期** | remember/mutableStateOf/LaunchedEffect/collectAsState/onClick/导航/权限 | 不能：ArkUI 状态模型与 Compose 重组语义不同；无 Node golden | **中低**（@State 可映射，但重组/副作用/取消语义需人工） |
| **L3 自定义布局/绘制/动画/手势** | Canvas/drawBehind/drawWithContent/自定义 Layout/SubcomposeLayout/transition/pointerInput/WebView/Pager | 不能：ArkUI Canvas/动画/手势 API 不同，视觉结果不可自动比较 | **低**（不建议自动化） |
| **L4 验证** | 编译、启动、日志、截图、UI 断言、像素/树对比 | 仅编译/启动/截图冒烟；无 UI 树/像素 golden | —（这是「不能转」的硬约束） |

> 设计原则：L1 可以「生成骨架」；L2 部分可辅助（状态声明/回调重命名）；L3 不做；L4 不承诺等价。

## 2. 扫描数据（legado UI，实测）

### 2.1 规模

| 项 | 数量 |
|---|---|
| ui/ Kotlin 文件 / 行数 | **803 文件 / 213,726 行**（含非 UI 逻辑） |
| 含 @Composable 的文件 / 行数 | **419 文件 / 131,839 行**；1,483 个 @Composable 函数 |
| *Screen.kt / *Route*.kt / *Activity.kt | 94 / 22 / 10 |
| res/layout/*.xml | **45 个**（另有 res 下 xml 349） |
| XML 标签 Top | TextView 40、LinearLayout 33、MaterialButton 16、MaterialCardView 15、ConstraintLayout 12、ImageView 10、FrameLayout 9、LoadingIndicator 6、RecyclerView 4、Toolbar 4 |

### 2.2 组件与 Modifier 频次（Compose 文件内出现次数）

| 组件/API | 次数 | 组件/API | 次数 |
|---|---|---|---|
| Modifier（前缀） | 4,746 | Text( | 1,084 |
| remember | 2,934 | Button( | 792 |
| @Composable | 1,483 | Navigation（含自定义） | 399 |
| mutableStateOf | 1,101 | TopAppBar | 355 |
| Column( | 626 | LazyColumn | 246 |
| Row( | 582 | LazyRow | 53 |
| Box( | 487 | Scaffold( | 86 |
| Image( | 157 | collectAsState | 260 |
| LaunchedEffect | 655 | rememberCoroutineScope | 126 |

**Modifier Top**：fillMaxWidth 427、padding 290、height 280、weight 240、fillMaxSize 204、size 173、width 130、nestedScroll 57、animateItem 22、semantics 18、clickable 15、combinedClickable 14。

**资源/主题**：stringResource 4,655、MaterialTheme 136、painterResource 14、Toast 242、onClick 2,261。→ 文案/主题/图标资源是直译之外的大头。

### 2.3 复杂度与状态（按文件/行，含重叠）

| 类别 | 命中文件 | 文件% | 命中行 | 行% |
|---|---|---|---|---|
| 状态/副作用（remember/mutableStateOf/LaunchedEffect/collectAsState/rememberCoroutineScope/DisposableEffect） | **322** | **76.9%** | 122,721 | 93.1% |
| 交互（onClick/clickable/combinedClickable/onValueChange/onCheckedChange/onDismiss 等） | 319 | 76.1% | 118,987 | 90.3% |
| 动画（animate*AsState/AnimatedVisibility/updateTransition/Animatable/tween/spring） | 112 | 26.7% | 61,779 | 46.9% |
| 自定义绘制（Canvas/drawBehind/drawWithContent/graphicsLayer/Path/DrawScope） | 50 | 11.9% | 31,853 | 24.2% |
| Pager/复杂滚动（Pager/rememberPagerState/LazyListState/nestedScroll） | 112 | 26.7% | 59,528 | 45.2% |
| 互操作（AndroidView/WebView/ComposeView） | 22 | 5.3% | 13,536 | 10.3% |
| 手势（pointerInput/detectTapGestures/detectDragGestures/swipeable） | 13 | 3.1% | 9,629 | 7.3% |
| **复杂并集**（上述动画/绘制/Pager/互操作/手势任一） | **188** | **44.9%** | 90,456 | 68.6% |
| **严格骨架**（无复杂并集、且无状态/副作用） | **79** | **18.9%** | **6,382** | **4.8%** |

> 计数为 grep -rho/正则统计，类别可重叠，不能相加；「行」是文件 LOC 的并集，不是精确到语句。
> 行数口径：本表与 §2.4 用 Node split('\n') 统计（每文件比 wc -l 多 1 行；803 文件则多 803 行）；百分比在同一口径内计算。

### 2.4 行级白名单比例（Compose 文件，去空行/import/注释后）

| 行类型 | 行数 | 占 Compose LOC |
|---|---|---|
| 直接 UI 调用/Modifier 行（Column/Row/Box/Text/…） | **10,229** | **7.8%** |
| 状态/副作用钩子行（remember/mutableStateOf/LaunchedEffect/…） | 2,870 | 2.2% |
| 自定义绘制/动画/手势/互操作/Pager 行 | 879 | 0.7% |
| 其余（Kotlin 业务、参数、资源、lambda、控制流等） | 91,428 | 69.4% |
| 空行/import/注释（未计入） | — | ~20% |

> 解释：**7.8%** 是「直接写 UI 的行」占比，不是「可自动完成迁移」的比例；一行 UI 调用背后可能依赖状态/资源/回调。**79 文件 / 6,382 行**（§2.3）是更可操作的「干净骨架」上限。

### 2.5 简单页面候选

| 文件 | LOC | 特征 | 备注 |
|---|---|---|---|
| ui/about/AboutScreen.kt | 298 | Scaffold + TopAppBar + Button/Icon/Image；4 remember、2 mutableStateOf、2 LaunchedEffect；**无** Canvas/动画/手势/WebView/AndroidView | 推荐原型：结构完整、无复杂层；需处理版本信息/资源/导航 |
| ui/about/CrashReportScreen.kt | 115 | 文本/长文展示 | 更简单，但业务价值低 |
| ui/config/readConfig/ReadConfigRouteScreen.kt | 36 | 路由/参数 | 依赖整个设置页体系，不适合独立原型 |
| ui/dialog/* / XML dialog_*.xml | 45 个 XML | TextView/LinearLayout/Button | 适合做 XML→ArkUI 的对照样例（非整页） |

## 3. 映射表（候选，不是承诺）

| Compose / XML | ArkUI 候选 | 1:1? | 不能 1:1 的原因 |
|---|---|---|---|
| Column / Row | Column / Row | ✅ 基本 | 对齐/weight/嵌套滚动细节需逐项对 |
| Box | Stack | ⚠️ 近似 | z-order/对齐/裁剪语义不同 |
| Text / Image / Icon | Text / Image / SymbolGlyph | ✅ 基本 | 字体/图标资源、换行/省略、富文本需另处理 |
| Button / IconButton | Button | ✅ 基本 | 主题/水波纹/最小尺寸差异 |
| LazyColumn / LazyRow | List + LazyForEach | ⚠️ 需改造 | Compose 的 item key/状态恢复/嵌套滚动无直接等价 |
| Scaffold / TopAppBar | Navigation / Tabs / 自定义 Column | ⚠️ 需改造 | ArkUI 无 Compose Scaffold 同构；标题栏/返回/安全区需重写 |
| Navigation（自定义 Navigation/Route） | Navigation / Router | ❌ 非 1:1 | 路由表/参数/返回栈/动画语义不同；本项目无 NavHost |
| remember / mutableStateOf | @State / AppStorage | ⚠️ 半自动 | 重组 vs 状态观察模型不同；跨组件提升需重构 |
| LaunchedEffect / DisposableEffect | aboutToAppear / aboutToDisappear | ⚠️ 半自动 | 协程取消/重组触发时机不同 |
| collectAsState（Flow） | @State + 订阅/事件 | ❌ 非 1:1 | 需引入状态容器/生命周期绑定 |
| Modifier.padding/width/weight | .padding/.width/.layoutWeight | ✅ 基本 | 约束/百分比/最小最大尺寸语义需核对 |
| clickable / onClick | .onClick | ✅ 基本 | 无障碍/焦点/手势冲突需补 |
| animate*AsState / AnimatedVisibility | animateTo / 显隐过渡 | ❌ 非 1:1 | 动画曲线/插值/布局动画模型不同 |
| Canvas / drawBehind / 自定义 Layout | Canvas / Shape / onDraw | ❌ 非 1:1 | 绘制 API、坐标/密度、性能模型不同 |
| Pager / HorizontalPager | Swiper | ⚠️ 近似 | 页面状态/预加载/手势回调不同 |
| WebView | Web 组件 | ⚠️ 近似 | JS 桥、生命周期、权限、手势差异大 |
| AndroidView | XComponent/嵌入 | ❌ 无等价 | 原生 View 互操作在 ArkUI 无通用映射 |
| XML LinearLayout/FrameLayout | Column/Row/Stack | ✅ 基本 | layout_weight/margin/gravity 需转换 |
| XML ConstraintLayout | RelativeContainer | ⚠️ 近似 | 约束/链/比例模型不同 |
| XML TextView/ImageView/EditText/RecyclerView | Text/Image/TextInput/List | ✅ 基本 | 属性/样式/数据绑定需重写 |
| XML styles/themes/include/merge | ArkUI 资源/自定义组件 | ❌ 非 1:1 | 主题继承/资源限定符/布局复用机制不同 |

## 4. 验证方案（UI 没有 Node golden）

### 4.1 现有能力

| 能力 | 现状 | 能覆盖 |
|---|---|---|
| reachability-probe | 编译期 ArkTS 探针 | **只能证明编译/可达**；不证明布局/行为 |
| build-hap | 构建产物 | 编译成功 |
| device-test | check/install/launch/hilog/screenshot；hdc 来自 SDK toolchains（实测 /mnt/d/.../.ohos-sdk/linux/26.0.0/toolchains/hdc）；证据设备 CMM-AL10 / HarmonyOS 7.0.0 / API 26 | 连接、安装、启动、日志、**截图冒烟**（实测截图 298,255 B；hilog 1,677 行） |
| gen-golden/verify-fidelity | 标量 JSON 两次一致 | **不适用于 UI**：渲染没有标量输出 |

**device-test 能覆盖什么**：应用能装、能起、进程不崩（hilog 无 fatal/exception）、能截到图。
**不能覆盖什么**：组件树/布局/文本位置/交互结果/动画/无障碍；没有「截图黄金值」的稳定语义。

### 4.2 建议的验证分层（不降低标准，也不假装等价）

| 层 | 手段 | 门禁? | 成本/稳定性 |
|---|---|---|---|
| T0 编译 | build-hap + reachability-probe（0 ERROR / 0 WARN） | ✅ fail-closed | 低；与现有 ArkTS 门禁一致 |
| T1 启动 | device-test --install/--bundle + hilog 过滤 error/exception | ✅ 冒烟 | 中；需真机/IP |
| T2 截图 | device-test --screenshot 存证 + 人工/检查清单（关键文案/控件可见） | ⚠️ 非阻断 | 低；设备/字体/主题差异 |
| T3 视觉 hash | 固定设备/主题/分辨率下的截图 hash 或感知哈希 | ❌ 不建议作为门禁 | 高 flakiness（状态栏/时间/动画/字体） |
| T4 UI 自动化 | OHOS UiTest/无障碍树断言 | ❌ 未验证/未接入 | 高；需单独 spike，本文不承诺 |

**CI 可行性**：T0 可进 CI；T1/T2 需固定真机（当前设备 CMM-AL10 通过 hdc 连接），每次约几十秒到分钟级；T3 不建议；T4 无现成设施。

## 5. Go / No-Go 与单页原型

### 5.1 决策

| 选项 | 结论 | 理由 |
|---|---|---|
| 全量 Compose→ArkUI codemod | **NO-GO（当前）** | 44.9% 文件/68.6% 行含复杂特征；76.9% 含状态；白名单骨架仅 18.9% 文件/4.8% 行；映射非 1:1；无 fail-closed 验证 |
| XML→ArkUI 小样例 | **GO（可选）** | 45 个 layout，TextView/LinearLayout/Button 为主；但体量小、非主路径 |
| **单页骨架原型** | **有条件 GO** | 只在需要 demo/验证映射表时做；2-3 人天；验收仅编译+probe+启动+截图 |

### 5.2 原型范围（建议 AboutScreen.kt）

- **范围**：只做静态布局骨架 + 版本/标题文本 + 2-3 个按钮；不接真实路由/设置/网络；不迁动画/自定义绘制（该页本来也没有）。
- **不承诺**：像素等价、交互行为等价、无障碍/焦点等价、深色/多语言完整。
- **工作量估算**：

| 工作 | 估时 |
|---|---|
| 读页面/资源，列组件树与 Modifier 映射 | 0.5 天 |
| ArkTS 骨架（Scaffold/TopAppBar/Button/Icon/Image + 状态占位） | 1 天 |
| 编译/probe 修复（ArkTS 规则） | 0.5-1 天 |
| 真机 install/launch/截图、hilog 检查 | 0.5 天 |
| **合计** | **2.5-3 人天** |

- **验收**：build-hap SUCCESSFUL；probe **0 ERROR / 0 WARN**；device-test install+launch 成功、无 fatal 日志；截图留档，关键文案可见（人工核对）。**不**以「截图与 Android 一致」为验收。
- **是否值得**：若目标是「证明 UI 可做骨架 + 建立映射表/流程」，**值得**（2-3 人天可控）；若目标是「UI 批量迁移/替换 Compose」，**不值得**（比例与验证都不支持）。

## 6. 明确不做

- 不做全量 Compose runtime / 重组 / 状态容器 / 导航框架的等价迁移。
- 不做自定义绘制（Canvas/DrawScope/自定义 Layout/SubcomposeLayout）与动画/手势的等价保证。
- 不做 WebView/Pager/AndroidView 的行为等价承诺。
- 不把「能生成骨架」写成「UI 可转换」；不用截图 hash/人工看一眼替代 fail-closed 验证。
- 不为「UI 也能转」降低 ArkTS 门禁或 fidelity 标准。

## 7. 复跑命令与证据

~~~bash
R=/mnt/d/Project/legado-with-MD3; U=$R/app/src/main/java/io/legado/app/ui

# 规模
find $U -name '*.kt' | wc -l                                      # 803
find $U -name '*.kt' -print0 | xargs -0 cat | wc -l               # 213726
grep -rl '@Composable' $U --include='*.kt' | wc -l                # 419
grep -rl '@Composable' $U --include='*.kt' -Z | xargs -0 cat | wc -l  # 131839
find $R/app/src/main/res/layout -name '*.xml' | wc -l             # 45

# 组件/Modifier 频次
for t in '@Composable' 'Column(' 'Row(' 'Box(' 'Text(' 'Image(' 'Button(' 'LazyColumn' 'Scaffold(' 'TopAppBar' 'remember' 'mutableStateOf' 'LaunchedEffect' 'collectAsState' 'Modifier'; do echo "$(grep -rho "$t" $U --include='*.kt' | wc -l) $t"; done
# 复杂度
for t in 'Canvas(' 'drawBehind' 'drawWithContent' 'pointerInput' 'detectTapGestures' 'animate' 'AnimatedVisibility' 'AndroidView' 'WebView' 'Pager' 'LazyListState'; do echo "$(grep -rho "$t" $U --include='*.kt' | wc -l) $t"; done

# 设备证据（现有）
node apk2hap-cli/cli/device-test.ts --target <ip:port> --check        # CMM-AL10 / HarmonyOS 7.0.0 / API 26
# 截图：out/accept/device-shot3.jpeg（298,255 B）；报告 out/accept/device-shot3.json
# 安装/启动证据：out/accept/legado-install.json、out/accept/device-check3.json

# 原型验收（未来）
node apk2hap-cli/cli/build-hap.ts --project <harmony-project> --json
node apk2hap-cli/cli/reachability-probe.ts --project <harmony-project> --sdk ... --hvigor ... --json   # 0 ERROR/0 WARN
node apk2hap-cli/cli/device-test.ts --target <ip:port> --hap <signed.hap> --install --bundle io.legato.kazusa --ability EntryAbility --screenshot out/ui-proto.jpeg --json
~~~

**证据文件**：out/accept/device-check3.json、out/accept/device-shot3.json、out/accept/legado-install.json、out/accept/device-shot3.jpeg；UI 数字来自本机 grep/wc 与内联 Node 分类（未落脚本）。

## 8. 风险与边界

- **统计口径**：组件/Modifier/复杂度均为正则计数，可能把注释/字符串/多行参数算入；§2.3 的「命中行」是文件 LOC 并集，不是精确语句数。
- **Compose 版本/扩展函数**：项目可能使用自定义 Composable 包装（如 Miuix 主题），实际可映射性低于白名单计数。
- **状态/协程语义**：Flow/StateFlow/collectAsState 与 ArkUI @State 的观察/取消模型不同；LaunchedEffect 的「重组触发」无法直接对应 aboutToAppear。
- **验证不可等价**：没有 UI 树/像素 golden；device-test 只证明「能装/能起/能截」，不是「界面正确」。
- **跨设备**：截图依赖设备型号/分辨率/主题/字体/动画开关；固定设备的冒烟也不等于跨设备正确。
- **不写实现**：本文只给评估与原型范围；未改任何代码/README/公开 docs。
