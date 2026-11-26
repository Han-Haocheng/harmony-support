# 降低 manual 比率：M 315,932 行拆解与四条杠杆（task-67）

[文档索引](README.md)

> 只分析，不写实现。审计日期：2026-11-10。目标：把「manual 78.13%」拆成可行动子类，量化四条杠杆，给保守/进取两档下降区间与 Top 2；不修改代码/README/公开 docs/GitHub。
> 口径：strict conservative，分母 404,343 行（输入：legado 全仓，2,108 文件）；M=315,932 行（78.13%），其中 UI 221,647（M 的 70.2%）、非 UI 94,285（29.8%）。
> 方法：权威总数取 apk2hap-cli/rules/conversion-share.json conservative.reference（独立严格口径转录）；本地按 conservative 规则重跑一次分类（M=314,199，-1,733 行/-0.55% vs 参考），再用文件级/文本级分类拆子类，并按 315,932/221,647/94,285 校准行数。校准后子类行数误差估计 ±5-8%；文件数为本地分类原始值，仅作规模参考。

## 0. 结论

1. **单靠 UI 不够，但 UI 仍是最大头**：UI 221,647 行（70.2%）；即使把 UI 骨架+状态全部高效处理，保守档也只能降约 5.0 万行（-12.5pt），其余 17.2 万行 UI（自定义绘制/动画/手势/WebView/AndroidView）仍是 manual。
2. **非 UI 94,285 行不是「只剩边角」**：service/lifecycle 胶水 6,715、vendored 库 29,556、reader/media/network 引擎 41,681、复杂纯逻辑 16,333；靠可复用 adapter 可把约 1.1 万行（保守）M→S，并不改变 UI 的本质难度。
3. **组合目标**：
   - 保守：M 315,932 → **约 245,500 行（manual 60.7%，-17.4pt）**，置信度 0.55；
   - 进取：M 315,932 → **约 197,800 行（manual 48.9%，-29.2pt）**，置信度 0.35。
   - 区间：保守 **59-62%**、进取 **47-51%**；两者都不含「像素/行为等价」的验证承诺——这里的「下降」是行数移出 M，不是已验收迁移。
4. **Top 2**：① **UI 骨架+状态 codemod 试点**（8-12 人天；保守约 -5.0 万行，最大绝对收益）；② **可复用 Android adapter 套件**（6-10 人天；约 1.1-1.9 万 M→S，外加 1.3-2.5 万 S→A）。
5. **不建议先做**：通用 agent 自动转写（16-32 人天换 0.7-1.5 万行）、vendored 库大规模替换（回报不确定，且容易用「移出分母」伪装下降）。

## 1. 基线（strict conservative）

| 类别 | 文件 | 行数 | 占比 | 说明 |
|---|---:|---:|---:|---|
| A automated | 385 | 27,577 | 6.82% | 纯逻辑/数据，静态能力上限（不表示已验证） |
| S semi-automated | 423 | 50,571 | 12.51% | 有界边界；**不是已实现半自动** |
| **M manual** | **1,235** | **315,932** | **78.13%** | 本报告拆解对象 |
| N non-convertible | 65 | 10,263 | 2.54% | Rhino/JNI/Cronet/libarchive 等 |
| 合计 | 2,108 | 404,343 | 100% | 不含 XML |

> UI 221,647 / 非 UI 94,285 为任务卡给定的 strict 拆分；本报告所有子类行数按此校准。

## 2. M 315,932 行拆解

### 2.1 UI 221,647 行（M 的 70.2%）

**按类型**（文件=本地原始分类；行=校准）：

| 类型 | 文件 | 行数 | 占 UI | 备注 |
|---|---:|---:|---:|---|
| Compose（@Composable） | 452 | 126,004 | 56.8% | 含页面/组件/sheet；状态与自定义绘制大量混在 |
| View / 自定义 View | 296 | 38,746 | 17.5% | XML/ViewBinding/onDraw/onMeasure |
| ViewModel | 106 | 34,626 | 15.6% | 状态/协程/Flow，与 UI 生命周期绑定 |
| Activity | 23 | 9,656 | 4.4% | 入口/生命周期/权限 |
| Dialog | 36 | 7,514 | 3.4% | 系统对话框/自定义 sheet |
| Adapter | 9 | 2,702 | 1.2% | RecyclerView/ListAdapter |
| Fragment | 18 | 2,399 | 1.1% | 少量遗留 |
| **合计** | **940** | **221,647** | **100%** | 类型有重叠（按优先级归类） |

**按可行动层次**（互斥）：

| 层次 | 文件 | 行数 | 占 UI | 判断 |
|---|---:|---:|---:|---|
| 骨架可映射（无状态/无复杂绘制） | 343 | **40,270** | 18.2% | 白名单 codemod 的主战场 |
| 状态/交互可半自动 | 379 | **87,688** | 39.6% | @State/aboutToAppear/onClick 映射，仍需逐页语义 |
| 自定义绘制/动画/手势/WebView/AndroidView | 218 | **93,689** | 42.3% | 不做自动等价；最多人工重写 |
| **合计** | **940** | **221,647** | **100%** | |

### 2.2 非 UI 94,285 行（M 的 29.8%）

| 子类 | 文件 | 行数 | 占非 UI | 内容 |
|---|---:|---:|---:|---|
| service/lifecycle/Receiver/Provider 胶水 | 15 | **6,715** | 7.1% | 后台服务、通知、生命周期编排 |
| vendored 库移植 | 144 | **29,556** | 31.3% | epublib/icu4j/mobi/webdav 等 |
| reader/media/network 引擎 | 112 | **41,681** | 44.2% | 阅读器模型、朗读/媒体、网络/仓库/API |
| 复杂纯逻辑（非 UI、非引擎） | 54 | **16,333** | 17.3% | 规则/解析/算法/工具；boundary pilot 的目标类 |
| **合计** | **325** | **94,285** | **100%** | |

**vendored 细分**（行数校准到 29,556）：

| 库 | 文件 | 行数 | 占 vendored | 处理判断 |
|---|---:|---:|---:|---|
| modules/book（epublib） | 78 | 20,387 | 69.0% | EPUB 解析；ArkTS 无现成等价，短期 manual/移植 |
| icu4j | 8 | 4,515 | 15.3% | 字符集/文本；ArkTS 内置能力只覆盖部分，需替换验证 |
| mobi | 34 | 2,454 | 8.3% | MOBI 解析；无现成 ArkTS 库，倾向保留/移植 |
| webdav | 4 | 855 | 2.9% | 小；可替换/重写 |
| 其他（permission/theme/dialogs/cronet/aliyun） | 20 | 1,345 | 4.6% | 多为薄封装；cronet 属 N0 边界，不按普通 M 处理 |

### 2.3 不可动 / 不应动

- **N 10,263 行**（Rhino/JNI/Cronet/libarchive）不在本报告杠杆内；不被任何「替换」话术覆盖。
- **UI 复杂层 93,689 行**（自定义绘制/动画/手势/WebView/AndroidView）不应 automated；最多人工重写，且没有像素等价验证。
- **vendored 剩余**：即使替换，epublib/mobi 的 22,841 行短期仍以 manual 为主；不能把「宣布 out of scope」当成 manual 下降。
- **验证成本不可省**：UI 没有 Node golden；编译+probe+启动+截图只能证明「能装/能起/能截」，不能证明「界面正确」。

## 3. 四条杠杆（M → S/A）

### a) UI 骨架 codemod + 状态映射

- **可影响**：骨架 40,270 行（343 文件）+ 状态层 87,688 行（379 文件）；复杂层 93,689 行不纳入。
- **保守**：骨架 60%（24,162）+ 状态 30%（26,306）= **50,468 行**移出 M。
- **进取**：骨架 85%（34,230）+ 状态 50%（43,844）= **78,074 行**。
- **假设**：白名单布局（Column/Row/Box/Text/Image/Button/Lazy*/Scaffold/TopAppBar/Modifier）+ 状态映射（@State/aboutToAppear/onClick/Flow→订阅）能覆盖；每页仍要人工核对。
- **成本**：codemod + 状态模板 + 3-5 页试点 **8-12 人天**；验收 = build-hap + probe 0 ERROR/0 WARN + install/launch + 截图留档；**不承诺像素/行为等价**。
- **风险**：Compose 重组语义与 ArkUI 状态观察不同；Scaffold/导航/主题/资源不在白名单；复杂层无法自动。

### b) 可复用 Android adapter 套件

- **目标 adapter**：CoroutineRuntime、Room/RDB、prefs/DataStore、file/Uri、Flow/StateFlow、OkHttp/网络、Ability/lifecycle。
- **M→S**：保守 **11,022 行**（service 40% + 引擎边界 40%）；进取 **19,289 行**（service 70% + 引擎边界 70%）。
- **S→A（等价收益，不减少 M）**：S 50,571 行中，保守 25%（**12,643**）、进取 50%（**25,286**）可变成「带 adapter 的自动边界」，减少每文件边界工作量。
- **成本**：adapter API + 契约测试 + 2 个真实文件/族试点 **6-10 人天**；验收 = adapter 单测 + boundary pilot 0.5 人天/文件 + probe 0。
- **风险**：生命周期/线程/调度语义（boundary B 的 1 处合法顺序差）；Room/Flow 状态观察差异；adapter 只降低边界成本，不解决业务改写。

### c) 复杂纯逻辑：agent 转写 + 真值 harness

- **可影响**：复杂纯逻辑 16,333 + 引擎纯逻辑半边 20,840 = **37,173 行**（约 160 文件，按 0.5 人天/文件估算）。
- **保守**：20% = **7,435 行**（约 32 文件，16 人天）；**进取**：40% = **14,869 行**（约 64 文件，32 人天）。
- **依据**：task-52 boundary pilot 2 文件 +1,670 行、90-93% 纯逻辑、真值 golden 逐字段一致；**但样本仅 2 个**。
- **成本**：0.5 人天/文件（含转写+adapter+harness+比对）；真值 harness 模板 task-60 进行中可把搭架成本再降。
- **风险**：语义易错点（Float/Long/round/coroutine 取消）；thread/dispatcher 语义未验证；不能批量自动转写。

### d) vendored 库：替换 / 剔除 / 继续 manual

- **总量**：29,556 行（epublib 20,387、icu4j 4,515、mobi 2,454、webdav 855、其他 1,345）。
- **保守**：只替换 webdav/部分 icu4j，**约 1,478 行（5%）**移出 M。
- **进取**：证明 ArkTS/JS 等价库后替换 icu4j/webdav + 部分 epublib，**约 5,911 行（20%）**。
- **成本**：每个库 3-6 人天（选型/替换/回归）；epublib/mobi 无现成 ArkTS 等价，替换不确定。
- **不做**：不把 vendored 目录直接「移出分母」；不声称替换=迁移验证。

## 4. 组合方案

| 杠杆 | 保守（行） | 进取（行） | 依据 |
|---|---:|---:|---|
| a UI 骨架 | 24,162 | 34,230 | 骨架 60%/85% |
| a UI 状态 | 26,306 | 43,844 | 状态 30%/50% |
| b adapter M→S | 11,022 | 19,289 | service 40/70% + 引擎边界 40/70% |
| c agent 转写 | 7,435 | 14,869 | 可影响 37,173 行的 20%/40% |
| d vendored 替换 | 1,478 | 5,911 | 5%/20% |
| **合计移出 M** | **70,403** | **118,143** | |
| **剩余 M** | **245,529** | **197,789** | |
| **manual 比率** | **60.7%** | **48.9%** | 分母 404,343 |
| **下降** | **-17.4pt** | **-29.2pt** | |
| **置信度** | **0.55** | **0.35** | 区间 59-62% / 47-51% |

> 注意：这是「行数移出 M」的估算，不等于「已验证迁移」。每类仍需 compile/probe/启动/截图（UI）或 fidelity/harness（非 UI）验收；没有 golden 的部分不能按 100% 计。

**为什么不是更低**：UI 复杂层 93,689 + vendored 剩余 23,645-28,078 + service/引擎/逻辑剩余 = 约 19.8-24.6 万行；即使进取档，M 仍有约 48.9%。**为什么不是更高**：UI 骨架/状态占比 57.8%，是最大可动块；adapter 再提供 1.1-1.9 万行。

## 5. Top 2 下一步（工具/试点）

| # | 动作 | 影响 | 工作量 | 验收指标 |
|---|---|---|---:|---|
| 1 | **UI 骨架+状态 codemod 试点**：选 3-5 页（优先骨架 40,270 行里的页面），做白名单映射 + 状态模板；不做复杂层 | 保守 -5.0 万行（-12.5pt）；若只完成骨架 60%，-6.0pt | **8-12 人天** | build-hap SUCCESSFUL；probe **0 ERROR/0 WARN**；install/launch 成功；截图留档；抽样页人工核对关键文案；**不承诺像素等价** |
| 2 | **Android adapter 套件**：Coroutine/Room/prefs/file/Uri/Flow/OkHttp/Ability，配契约测试与 2 文件/族试点 | M→S 1.1-1.9 万行；S→A 1.3-2.5 万行 | **6-10 人天** | adapter 单测全过；boundary pilot 2 文件 +1,000 行级；probe 0；不新增 residual 语义漂移 |

**Top 1 理由**：绝对收益最大（5.0-7.8 万行），且已有 ui-headroom 的骨架/状态分类和 probe/build/device 验证链。  
**Top 2 理由**：非 UI 的唯一规模化杠杆，成本低，S→A 还能改善 automated 占比。  
**暂不选**：agent 转写（16-32 人天换 0.7-1.5 万行；先等 task-60 harness 模板）、vendored 替换（回报不确定）。

## 6. 明确不做

- 不把「移出分母」当 manual 下降（vendored/测试/生成代码不算杠杆）。
- 不自动转写 UI 复杂层（Canvas/自定义 Layout/动画/手势/WebView/AndroidView）。
- 不承诺像素/交互等价；截图 hash 不作为门禁。
- 不把 S 当「已完成半自动」；S 只是边界候选（12.51% 是候选上限）。
- 不在本报告写实现；所有试点仍需按 case 的 probe/fidelity/harness 验收。

## 7. 数据与复跑

- 权威参考：apk2hap-cli/rules/conversion-share.json → conservative.reference（A 385/27,577、S 423/50,571、M 1,235/315,932、N 65/10,263）。
- 本地重跑证据（scratch，不入库）：out/manual-reduction/conservative-report.json（M=314,199，-0.55%）、classified-dump.json（1,265 个 M 文件的分类标签）；子类行数按 315,932/221,647/94,285 校准。
- UI 统计：docs/ui-headroom.md（419 Compose 文件/131,839 行；骨架 18.9%/4.8% 等）。
- 边界试点：out/boundary-pilot/REPORT.md + numbers.json（2 文件 +1,670 行；A 4,339 B/18 字段；B 13/13 状态+事件）。
- 分诊：apk2hap-cli/cli/triage-boundary.ts（task-58；生产源集 834→71→35→5）。
- 复跑命令（只读）：node apk2hap-cli/cli/triage-boundary.ts --root /mnt/d/Project/legado-with-MD3/app/src/main --json --top 8；node apk2hap-cli/cases/js-ts-yoga/run.mjs --stage all；node -e 读取 rules.conversion-share.json 的 conservative.reference。
- 说明：仓库当前 out/conversion-share 已被清理，assess-conversion 在本地有 options 传递问题（不影响本报告的参考值；子类用本地临时重跑）。

## 8. 风险与边界

- **行数校准误差**：子类按比例校准到权威总数，±5-8%；文件数为本地分类原始值，不能与参考文件数相加。
- **UI 类型重叠**：Compose 文件可能是 ViewModel/Activity；按优先级归类，类型表不能当互斥文件数。
- **「移出 M」≠「已验证」**：UI 无 Node golden；adapter/agent 需 harness 与 probe；报告不把估算当完成。
- **样本小**：boundary pilot 仅 2 文件；agent 转写的成功率/成本区间宽（0.5 人天/文件 ±50%）。
- **语义风险**：协程取消/调度、Flow 状态、Float/Long 精度、vendored 库许可证（epublib/icu4j/mobi 等许可证需逐个确认）。
- **不写实现**：本文只给拆解与方案；Top 2 落地需另立任务与验收。
