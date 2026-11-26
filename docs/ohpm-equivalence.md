# OHPM 等价替换减代码量评估（legado；task-84）

[文档索引](README.md)

> 只分析，不写实现。审计日期：2026-11-10。范围：legado 的 Gradle 依赖、vendored 库、harmony 工程；OHPM 候选通过 registry 元数据核对，未安装/未替换。
> 环境事实：**ohpm CLI 不在 PATH**；harmony/oh-package.json5 的 dependencies/devDependencies 均为空 **{}**。因此本报告不能声称「ohpm install 验证」；候选均标注为 registry 查询结果。

## 0. 结论

1. **OHPM 里能真正减少代码行的，当前只有 vendored epublib**：@ohos/epublib 2.0.5（LGPL-3.0）是 epublib 的 ArkTS 移植，但包/API 与 legado 的 me.ag2s.epublib fork 不同（Book/EpubResource/MediatypeService vs EpubBook/Resource/MediaTypes，且不含 umdlib），只能是 **partial**；可删除 vendored epublib **12,694 M 行**（67 文件）的一部分。
2. **其它候选是「依赖替换」不是「减代码」**：@ohos/zxing、@ohos/svg、@ohos/liveeventbus、@ohos/axios、@ohos/retrofit、@ohos/okio 可替换同名/同类依赖，但 app 使用它们的代码行不会消失，通常还需 adapter，净减行数约 **0**。
3. **大量核心库没有 OHPM 等价包**（查询 404，标 none）：Gson、OkHttp、Room、Jsoup、Glide、Coil、Markwon、Ktor、Protobuf、Commons Text、Koin、icu4j、mobi、webdav、libarchive、Rhino，以及 AndroidX/Compose/Material/Media3/Firebase/biometric/splashscreen 等 Android 专有项。
4. **减量区间**：保守约 **4.1k-4.6k 行**（-1.0~-1.1pt，manual 77.0-77.1%）；进取约 **8.2k-9.2k 行**（-2.0~-2.3pt，manual 75.9-76.1%）。**OHPM 无法把 manual 从 78.13% 拉到 60.7%**；它只是 vendored 杠杆的一部分。
5. **试点 1**：epublib 替换（唯一有行数收益；5-8 人天）；**试点 2**：@ohos/zxing 替换（小、API 近、用于验证半等价替换流程；2-3 人天，净减 0 行）。
6. **换包不等于零成本**：API/行为/性能/许可证/维护/ArkTS 兼容都要验证；本报告不把「换包」当「已迁移」。

## 1. 盘点

### 1.1 Gradle 依赖分组（versions 取自 gradle/libs.versions.toml；app/build.gradle.kts）

**Android 专有（OHPM 无 drop-in；不计入可替换行数）**

| 依赖 | 版本 | 说明 |
|---|---|---|
| Compose train（runtime/ui/foundation/material3 等） | 1.13.0-beta01；material3 1.5.0-beta01；material 1.14.0 | UI 框架；仅能重写为 ArkUI |
| AndroidX activity/fragment/lifecycle/appcompat/recyclerview/viewpager2/constraintlayout/webkit | activity 1.13.0、fragment 1.9.0、lifecycle 2.11.0、appcompat 1.8.0 等 | Android 组件/生命周期/View 体系；无 OHPM 等价 |
| Media3 / media | media3 1.11.0、media 1.8.0 | 播放器/媒体；OHOS AVPlayer/AVSession 重写，不是包 |
| Firebase（analytics/perf） | BOM 34.6.0 | 平台服务；OHOS 用 AGC/HMS 能力 |
| biometric / splashscreen / datastore / palette / profileinstaller / swiperefresh | biometric 1.4.0-alpha07、splashscreen 1.2.0、datastore 1.2.1 等 | 平台/UI 专有 |
| Koin（DI） | 4.2.2 | 遍布 213 文件/92,012 行（M 160/77,646 行）；无 OHPM 等价，属最大结构性依赖 |

**纯库（可查 OHPM 等价/半等价）**

| 依赖 | 版本 | 代码使用（全部文件/行） | M 文件/行 |
|---|---:|---:|---:|
| Gson | 2.14.0 | 65 / 17,297 | 33 / 12,000 |
| OkHttp | 5.5.0 | 52 / 10,157 | 20 / 4,723 |
| Room（runtime/ktx/compiler） | 2.8.5 | 138 / 19,550 | 7 / 4,127 |
| Jsoup / jsoupXpath | 1.16.2 / 2.5.5 | 24 / 8,366 | 14 / 5,822 |
| Glide（含 okhttp/ksp/svg/recyclerview） | 5.0.9 | 19 / 4,139 | 10 / 2,545 |
| ZXing-lite | 3.4.1 | 5 / 1,074 | 4 / 1,065 |
| Protobuf-javalite | 4.26.1 | 0（仅 Gradle 声明） | 0 |
| Commons Text | 1.15.0 | 8 / 3,974 | 5 / 2,664 |
| Markwon | 4.6.2 | 1 / 100 | 1 / 100 |
| Ktor（server） | 3.6.0 | 4 / 474 | 4 / 474 |
| kotlinx.serialization | 1.11.0 | 27 / 5,696 | 12 / 2,668 |
| LiveEventBus | 1.8.14 | 6 / 1,926 | 6 / 1,926 |
| AndroidSVG | Gradle 声明 | 3 / 329 | 3 / 329 |
| Okio | 传递依赖（OkHttp/Glide） | 少量直接 import | — |

**vendored（源码在仓库内，不计 Gradle 远程依赖）**

| 库 | 路径 | M 文件/行（源码） | 说明 |
|---|---|---:|---|
| epublib（me.ag2s fork） | modules/book/src/main/java/me/ag2s/epublib | 67 / **12,694** | EPUB 解析/写入；app 直接使用 2 文件（EpubFile.kt、ExportBookService.kt） |
| umdlib | modules/book/src/main/java/me/ag2s/umdlib | 9 / 1,167 | UMD/MOBI 相关；OHPM epublib 不覆盖 |
| base（modules/book） | modules/book/.../me/ag2s/base | 2 / 119 | 小工具 |
| icu4j | app/src/main/java/io/legado/app/lib/icu4j | 8 / 3,096 | 字符集/文本 |
| mobi | app/src/main/java/io/legado/app/lib/mobi | 34 / 1,683 | MOBI 解析 |
| webdav | app/src/main/java/io/legado/app/lib/webdav | 4 / 586 | WebDAV 客户端 |
| libarchive | Gradle 1.1.6 + native | 1 / 372（使用处） | 解压；OHOS 需 native 替代 |
| Rhino | modules/rhino（1.8.1） | 30 / 7,345（使用处） | 书源 JS 引擎；N0 严格不可转 |

> 行数为本地 conservative 分类（M=314,199，与 315,932 差 -0.55%）；import 统计是「使用该库的文件总 LOC」，不等于可删除行数。

### 1.2 使用面解读

- **Koin 77,646 M 行**：不是「库代码」而是 DI 渗透，换包/删除不会减行；反而需要重写装配。
- **Gson/OkHttp/Room/Jsoup/Glide**：使用文件行数大（4k-12k M），但没有 OHPM 等价包；替换只能改 import/适配，代码行不会减少。
- **真正 vendored 可删**：epublib 12,694、icu4j 3,096、mobi 1,683、webdav 586；其中只有 epublib 有 OHPM 候选。
- **UI/状态/主题/自定义绘制不计入**（按任务要求；它们不因换包减少）。

## 2. OHPM 候选与映射

### 2.1 查询方法与限制

- **ohpm CLI 不在 PATH**；harmony/oh-package.json5 dependencies = {}；未执行 ohpm install。
- 通过 OHPM registry（https://ohpm.openharmony.cn/ohpm/<pkg>）查询；HTTP 404 记为 none。查询日期 2026-11-10；registry 未返回 downloads 字段（null），不编造下载量。
- 候选的 API 覆盖按包 README/index.ets/版本元数据判断，未安装运行。

### 2.2 候选表（实际查询结果）

| OHPM 包 | 版本 | 许可 | 最近更新 | 版本数 | 对应 Android 库 | 等价比 |
|---|---|---|---|---|---|---|
| @ohos/axios | 2.2.15 | MIT | 2026-08-26 | 43 | OkHttp（网络） | **semi**：Axios Promise API，不是 OkHttp API |
| @ohos/retrofit | 2.0.5 | Apache-2.0 | 2026-10-26 | 8 | OkHttp/Retrofit | **semi**：基于 httpclient 的声明式网络 |
| @ohos/okio | 2.0.2 | Apache-2.0 | 2025-06-23 | 4 | Okio | **partial**：Okio API；legado 直接使用少 |
| @ohos/zxing | 2.1.6 | Apache-2.0 | 2026-10-28 | 14 | ZXing | **semi**：二维码/条码编解码；API 需适配 |
| @ohos/epublib | 2.0.5 | **LGPL-3.0** | 2025-04-02 | 4 | vendored epublib | **partial**：Book/EpubResource/MediatypeService，缺 EpubBook/Resource/MediaTypes/umdlib |
| @ohos/svg | 2.2.6 | Apache-2.0 | 2026-10-28 | 19 | AndroidSVG | **semi**：SVG 解析/渲染 |
| @ohos/liveeventbus | 2.1.5 | Apache-2.0 | 2026-10-28 | 11 | LiveEventBus | **semi**：同名库移植 |

### 2.3 none（registry 404；不编造）

| 缺失包 | 对应库 | 影响 |
|---|---|---|
| @ohos/gson | Gson | 无 OHPM JSON 等价；只能保留或换 ArkTS JSON |
| @ohos/okhttp | OkHttp | 无同名包；axios/retrofit 只是网络 API 替代 |
| @ohos/room | Room | 无；OHOS relationalStore 是系统 API，不是 OHPM 包 |
| @ohos/jsoup | Jsoup | 无；HTML 解析需重写/换实现 |
| @ohos/glide、@ohos/coil | Glide/Coil | 无；用 ArkUI Image/ImagePipeline |
| @ohos/markwon、@ohos/ktor、@ohos/protobuf、@ohos/koin | Markwon/Ktor/Protobuf/Koin | 无 |
| @ohos/icu4j、@ohos/mobi、@ohos/webdav、@ohos/libarchive、@ohos/rhino | vendored/依赖 | 无 |
| @ohos/firebase、@ohos/media3、@ohos/exoplayer、@ohos/biometric、@ohos/splashscreen | 平台专有 | 无 |

### 2.4 映射与可减行数

| Android | OHPM | 等价比 | 可删除/减少行 | 说明 |
|---|---|---|---|---|
| vendored epublib（12,694 M） | @ohos/epublib | partial | **保守 5,078（40%）；进取 10,155（80%）** | 删除 vendored 67 文件；app 2 文件需适配；umdlib 1,167 行保留 |
| ZXing（1,065 M） | @ohos/zxing | semi | 0（依赖替换） | 5 文件 API 适配；无 vendored 可删 |
| AndroidSVG（329 M） | @ohos/svg | semi | 0 | 3 文件适配 |
| LiveEventBus（1,926 M） | @ohos/liveeventbus | semi | 0 | 6 文件适配 |
| OkHttp（4,723 M） | @ohos/axios 或 @ohos/retrofit | semi | 0-约 300（适配层） | 网络调用点不改不会减行 |
| Gson（12,000 M） | none | none | 0 | 无等价包 |
| Room（4,127 M） | none | none | 0 | 系统 relationalStore 需重写 |
| Jsoup（5,822 M） | none | none | 0 | 无等价包 |
| Glide（2,545 M） | none | none | 0 | UI 图片管线重写 |
| Koin（77,646 M） | none | none | 0 | DI 渗透；换包不减行 |
| icu4j/mobi/webdav/umdlib | none | none | 0 | 继续 manual |
| 其余 AndroidX/Compose/Material/Media3/Firebase/biometric/splashscreen | none | none | 0 | 不计入（UI/平台） |

> **可删除行只有 vendored epublib**：依赖替换（zxing/svg/liveeventbus/axios/retrofit/okio）不会删除 app 代码；UI/状态/主题/自定义绘制按要求不计。

## 3. 减量估算

**基线**：M 315,932 / 404,343 = 78.13%；UI 221,647（70.2%），非 UI 94,285（29.8%；输入：legado 全仓，2,108 文件，同 manual-reduction 口径）。

| 方案 | 毛减（删 vendored） | 新增 adapter/改写 | 净减 | 新 M | manual |
|---|---:|---:|---:|---:|---:|
| 保守（epublib 40%） | 5,078 | 500-1,000 | **4,078-4,578** | 311,354-311,854 | **77.0-77.1%**（-1.0~-1.1pt） |
| 进取（epublib 80%） | 10,155 | 1,000-2,000 | **8,155-9,155** | 306,777-307,777 | **75.9-76.1%**（-2.0~-2.3pt） |

- **依赖替换（zxing/svg/liveeventbus/axios/retrofit/okio）净减 0 行**：只减少依赖项/维护面，不减少 app 代码；如果新增 adapter，净减可能为负。
- 与 docs/manual-reduction.md 的 vendored 杠杆（保守 1,478、进取 5,911）相比，OHPM epublib 在保守档更优（约 +2.6k），但仍属同一杠杆；**不要与 60.7% 组合方案重复相加**。
- 即使 epublib 100% 删除（12,694 行），manual 也只到 75.0%；OHPM 单独无法接近 60.7%。
- **结论**：OHPM 是「局部优化」，不是整体 manual 下降的主路径；主路径仍是 UI 骨架/状态 + adapter + agent 转写。

## 4. 试点（1-2 个）

### 试点 1：vendored epublib → @ohos/epublib（高价值）

- **范围**：modules/book epublib 67 文件/12,694 M 行 + app 的 EpubFile.kt / ExportBookService.kt；umdlib/base 保留。
- **工作**：API 适配（Book/EpubResource/MediatypeService 与 EpubBook/Resource/MediaTypes 的差异）、资源/GlobalContext、EPUB 读写回归；约 **5-8 人天**。
- **验收**：build-hap SUCCESSFUL；probe 0 ERROR/0 WARN；EPUB 真值 harness（固定 EPUB 的 metadata/spine/TOC/资源字段逐字段对比，至少 3 个样本）；替换前后行数差；许可证/NOTICE 更新。
- **不承诺**：所有 EPUB 边缘格式、性能、DRM；不把删除行数当已验证。

### 试点 2：ZXing → @ohos/zxing（半等价流程验证）

- **范围**：4-5 个使用 ZXing 的文件（1,065 M 行）；二维码/条码编解码。
- **工作**：API 适配 + QR 回归 harness；约 **2-3 人天**；净减 **0 行**（依赖替换）。
- **验收**：build+probe 0/0；同一图片解码结果一致、编码输出可被原实现解码；错误/空图用例；行数不变作为预期。
- **价值**：验证「OHPM 半等价替换」的流程与风险，不贡献行数下降；若团队只要行数，试点 2 可跳过。

> 不选 OkHttp/Gson/Jsoup/Room/Glide 做试点：没有 OHPM 等价包（none）；用 axios/retrofit 替换 OkHttp 只是网络层改写，工作量大且不减少代码行。

## 5. 风险与边界

- **API 不兼容**：epublib fork 类名/结构不同，OHPM 包缺 umdlib；适配器本身可能新增 1-2k 行，抵消部分减量。
- **行为/格式**：EPUB 解析对损坏文件/编码/DRM/多卷的边界行为必须用真值 harness 验证；不能只看编译。
- **许可证**：@ohos/epublib 是 **LGPL-3.0**；legado 是 GPL-3.0，兼容性与分发义务需法务确认，本文不作法律结论；其他候选 Apache-2.0/MIT 较简单，但仍需 NOTICE。
- **维护/版本**：OHPM 包版本少（epublib 4 个版本、最近更新 2025-04；zxing 14 个、2026-10）、无下载量数据；供应链与长期维护风险高于成熟 Android 库。
- **ArkTS 兼容**：HAR 的 API/类型/线程/资源访问方式与 Kotlin/Java 不同；ohpm CLI 不在本机，未做安装验证。
- **性能**：epublib OHPM 为 ArkTS 移植，解析大 EPUB 的内存/耗时未测；zxing 编码/解码性能未测。
- **不计入**：UI/状态/主题/自定义绘制（换包不减这些行）；Koin/Gson/Room/Jsoup/OkHttp 等无包项。
- **口径**：行数为本地 conservative M 分类（M=314,199，-0.55%），替换后净减是估算，不是验收结果。

## 6. 复跑与证据

~~~bash
# 环境：ohpm CLI 不在 PATH；harmony 依赖为空
command -v ohpm || echo 'ohpm NOT FOUND'
cat /mnt/d/Project/legado-with-MD3/harmony/oh-package.json5

# Gradle 依赖
grep -n 'implementation\|api\|ksp' /mnt/d/Project/legado-with-MD3/app/build.gradle.kts | head -120
grep -n '^\[versions\]' -A 120 /mnt/d/Project/legado-with-MD3/gradle/libs.versions.toml

# OHPM registry（200=存在；404=none；示例）
curl -sS -m 20 'https://ohpm.openharmony.cn/ohpm/%40ohos%2Fepublib' | head -c 400
curl -sS -m 20 'https://ohpm.openharmony.cn/ohpm/%40ohos%2Fzxing' | head -c 400
curl -sS -m 20 -o /dev/null -w '%{http_code}\n' 'https://ohpm.openharmony.cn/ohpm/%40ohos%2Fgson'   # 404

# 使用面（import 计数）
grep -rh '^import .*com.google.gson' /mnt/d/Project/legado-with-MD3/app /mnt/d/Project/legado-with-MD3/modules --include='*.kt' --include='*.java' | wc -l
~~~

**证据**：out/ohpm/epublib.har（@ohos/epublib 2.0.5，已解包检查 index.ets/README）、out/ohpm/zxing.har；apk2hap-cli/rules/conversion-share.json（M 口径）；out/manual-reduction/classified-dump.json（M 文件/行）；docs/manual-reduction.md（vendored 杠杆）。

## 7. 附件：查询记录摘要

| 包 | HTTP | 版本 | 许可 | 更新时间 |
|---|---|---:|---|---|
| @ohos/axios | 200 | 2.2.15 | MIT | 2026-08-26 |
| @ohos/retrofit | 200 | 2.0.5 | Apache-2.0 | 2026-10-26 |
| @ohos/okio | 200 | 2.0.2 | Apache-2.0 | 2025-06-23 |
| @ohos/zxing | 200 | 2.1.6 | Apache-2.0 | 2026-10-28 |
| @ohos/epublib | 200 | 2.0.5 | LGPL-3.0 | 2025-04-02 |
| @ohos/svg | 200 | 2.2.6 | Apache-2.0 | 2026-10-28 |
| @ohos/liveeventbus | 200 | 2.1.5 | Apache-2.0 | 2026-10-28 |
| @ohos/gson 等 | 404 | — | — | — |
