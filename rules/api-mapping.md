# Android → ArkTS API 映射

[文档索引](../docs/README.md) · [English](api-mapping.en.md)

本文件是 `rules/android-equivalence.json` 的唯一真源；JSON 是生成物（schema 2，含 `sourceSha256`），
改完本文件后用 `node cli/arkts-query.ts --build|--refresh` 重新生成，手改 JSON 会被覆盖。

- 一行一条；表格列固定为 `Android | HarmonyOS | kind | automation | note`。
- `HarmonyOS` 列只写纯净符号、kit 路径或架构级目标表达式，**禁止中文散文**；说明文字一律写进 `note`（解析器遇到中文散文直接报错）。
- `kind` 按 **Android 侧形态** 判定，不看目标侧：`symbol`（可导入符号，按 import 路径/simpleName 参与 import 级匹配）/ `method`（调用形态：含 `(` 的条目只在调用点命中，不参与 import 级匹配；若 Android 侧写成裸符号（不含 `(`），仍按 simpleName 参与 import 兜底——这是刻意保留的防御性设计：标错 kind 也不会让可导入符号彻底失去 import 兜底）/ `architecture`（需架构级替换）/ `none`（无对应）。
  - 例：`SharedPreferences` 的 Android 侧是类名 → `symbol`；标成 `method` 会让它丢掉 import 路径级命中、只靠 simpleName 兜底，所以这里必须按 Android 侧形态判。`Charset.forName("GBK")` 的 Android 侧是调用形态 → `method`。
- `automation` 枚举：`measured`（实测验证）/ `inferred`（推断，未经实测）/ `manual-only`（只能人工）。
- `measured` 表示「符号存在」且「语义与形态均已核对」；仅搜到符号不足以标 measured，语义存疑一律标 `inferred`。
- `note` 以 `DEPRECATED:` 开头表示该映射已废弃：解析器置 `deprecated=true` 并去掉该前缀（不新增列）。
- 生成器写出的表不产生 `match` 字段；`match`（`exact` | `regex`）仅供人工临时手写映射时使用，不构成稳定契约。
- `kind=none` 的条目写在「无对应（manual）」节：该节每行同时生成 mapping（`kind=none`、`automation=manual-only`、harmony 记为 `—`）与 `manualRules` 记录。

## 数据

| Android | HarmonyOS | kind | automation | note |
|---|---|---|---|---|
| `RoomDatabase` | `relationalStore.RdbStore` | symbol | measured | 用 `executeSql/querySql` 的 Promise 版最省事 |
| `@Entity` 字段 | `CREATE TABLE DDL` | architecture | inferred | Room 实体可脚本转 SQL，字段类型/索引仍需人工核对 |
| `SharedPreferences` | `preferences.Preferences` | symbol | measured | 经 `getPreferences(context, name)` 获取 `Preferences` 实例，实例上做 `get`/`put`/`flush` |
| `java.io.File` | `fileIo` | symbol | inferred | 无路径类型：路径改用 string，文件/目录操作走 `fileIo.*` 模块函数；`fileIo.File` 是 open 后的文件句柄（持 fd），不是路径对象 |
| `ZipInputStream` | `zlib.decompressFile` | symbol | inferred | 只能整包解压落盘，不能流式逐 entry 读取；需要逐条处理须另写解压逻辑 |
| `XmlPullParser` | `xml.XmlPullParser` | symbol | measured | 来自 `@kit.ArkTS`；见 pitfalls |
| `Charset.forName("GBK")` | `util.TextDecoder.create` | method | inferred | 入参是 `Uint8Array`，编码名以参数传入（如 `'gbk'`），替换需人工确认 |
| `Activity` | `UIAbility` | symbol | measured | 还需 `windowStage.loadContent` 与生命周期改造 |
| `Intent` 跳转 | `Navigation + NavPathStack` | architecture | measured | `router` 已废弃 |
| Compose `LazyColumn` | `List + LazyForEach + IDataSource` | architecture | measured | 大数据量必须用 LazyForEach |
| `okhttp3.OkHttpClient` | `rcp.createSession` | architecture | measured | 客户端实例改 RCP 会话；单次请求可用 http.createHttp |
| `okhttp3.Request` | `http.HttpRequestOptions` | architecture | measured | 请求对象拆为选项 method/header/readTimeout/extraData |
| `okhttp3.Response` | `http.HttpResponse` | architecture | inferred | 响应取 result/responseCode/header/cookies |
| `okhttp3.Interceptor` | `rcp.Interceptor` | architecture | inferred | 实现 intercept()，经 createSession 的 interceptors 注入 |
| `java.net.HttpURLConnection` | `http.createHttp` | architecture | inferred | createHttp() 是模块级工厂、返回请求对象，非实例方法；再调 request(url, options) |
| `okhttp3.ConnectionPool` | `rcp.ConnectionConfiguration` | architecture | inferred | 连接池语义在 ConnectionConfiguration，不在 createSession |
| `android.webkit.WebView` | `webview.WebviewController` | architecture | measured | Web({src, controller}) 组件 + 控制器 |
| `android.webkit.WebSettings` | `Web` | architecture | inferred | 对应 Web 组件属性 javaScriptAccess/domStorageAccess/fileAccess，非 controller 方法 |
| `android.webkit.JavascriptInterface` | `registerJavaScriptProxy` | method | inferred | registerJavaScriptProxy(obj, name, methodList, asyncMethodList)；文档标注该接口已废弃 |
| `com.google.gson.JsonParser` | `JSON.parse` | method | measured | parse(text, reviver?, options?) |
| `com.google.gson.Gson` | `JSON` | architecture | measured | fromJson/toJson 改 JSON.parse/JSON.stringify |
| `java.io.InputStream` | `fileIo.readSync(fd, buffer)` | method | inferred | openSync 得 fd 后读入 ArrayBuffer |
| `java.io.FileOutputStream` | `fileIo.writeSync(fd, buffer)` | method | inferred | 用 fileIo.OpenMode 打开后写入 fd |
| `android.os.Environment` | `Environment` | symbol | inferred | @kit.CoreFileKit；getUserDownloadDir/getUserDesktopDir 仅 2in1 13+/tablet 26+，手机不可用；无外部存储与 mkdirs，路径应改 context.filesDir/cacheDir |
| `androidx.documentfile.provider.DocumentFile` | `fileIo` | architecture | inferred | 对 picker 返回 URI 直接用 fileIo；目录遍历改 fileIo.listFile（入参形态待复核） |
| `androidx.datastore.core.DataStore` | `preferences` | architecture | inferred | DataStore 持久化模型 ↔ preferences；注意 Preferences 快照类型不可直接对应 |
| `android.net.Uri` | `uri.URI` | architecture | inferred | uri.URI 按 RFC3986 解析并提供 scheme/path 属性；picker 返回 string URI，fileUri 做路径互转 |
| `android.content.Context` | `common.UIAbilityContext` | architecture | inferred | 页面内用 getContext()/getHostContext()；filesDir/cacheDir 由它提供 |
| `androidx.activity.result.contract.ActivityResultContracts` | `picker` | architecture | inferred | 无 ActivityResult 契约机制；选文件直接调 DocumentViewPicker（1:N，import 级替换不足，需人工拆分） |
| `androidx.activity.compose.rememberLauncherForActivityResult` | `picker` | architecture | inferred | Compose 无等价 launcher，改为直接 await picker 接口并处理返回数组 |
| `ContextCompat.checkSelfPermission` | `abilityAccessCtrl.checkAccessToken(tokenID, permissionName)` | method | inferred | 返回 Promise<GrantStatus>；tokenID 需经 bundleManager.getBundleInfoForSelf 取得 |
| `ActivityCompat.requestPermissions` | `abilityAccessCtrl.requestPermissionsFromUser(context, permissionList)` | method | inferred | 返回 Promise<PermissionRequestResult>；权限须先在 module.json5 声明 |
| `@Insert` | `relationalStore.RdbStore.insert` | architecture | inferred | 注解生成的插入方法改 insert(table, values, conflict?) 命令式调用 |
| `@PrimaryKey` | `CREATE TABLE DDL` | architecture | inferred | 建表 SQL 写 ID INTEGER PRIMARY KEY AUTOINCREMENT，经 executeSql 执行 |
| `@Index` | `CREATE INDEX DDL` | architecture | inferred | 索引改手写 SQL；普通表 CREATE INDEX 语法未逐字确认 |
| `OnConflictStrategy` | `relationalStore.ConflictResolution` | symbol | inferred | 仅名称可对应，数值不对应（Room REPLACE=1 vs 鸿蒙 ON_CONFLICT_REPLACE=5），需按语义重选 |
| `Bitmap` | `image.PixelMap` | symbol | inferred | 像素数据接口（interface）；用完调 release() |
| `BitmapFactory` | `image.createImageSource` | symbol | inferred | decodeFile/decodeStream 改 createImageSource(src).createPixelMap(opts) |
| `Canvas` | `drawing.Canvas` | symbol | measured | 离屏 new drawing.Canvas(pixelmap)；界面绘制走 CanvasRenderingContext2D |
| `Paint` | `drawing.Pen` | symbol | inferred | 描边用 Pen、填充用 Brush，需按用途拆分 |
| `Color` | `common2D.Color` | symbol | inferred | 结构体 {alpha,red,green,blue}；无 parseColor/argb 静态方法；不接受字符串 |
| `Rect` | `common2D.Rect` | symbol | measured | {left,top,right,bottom}，单位 px |
| `RectF` | `common2D.Rect` | symbol | measured | 浮点矩形，同一类型 |
| `Typeface` | `drawing.Typeface` | symbol | inferred | 经 drawing.Font.setTypeface(typeface) 生效 |
| `Drawable` | `DrawableDescriptor` | symbol | inferred | 仅资源型描述符，非可绘制基类；动态 Drawable 需改 PixelMap |
| `util.Base64` | `util.Base64Helper` | symbol | inferred | encodeToString/decodeSync；NO_WRAP/URL_SAFE 无对应参数，按 Type 人工选型 |

## 无对应（manual）

以下条目无直接对应：`kind=none`、`automation=manual-only`，harmony 记为 `—`，原因记在本节，并同步进 `manualRules`。

| Android | 原因 |
|---|---|
| `ContentProvider` / `MediaStore` | 无直接对应，需 picker + 沙箱复制 |
| Compose `Text` | 声明式但布局/测量模型不同，**不能自动转** |
| `com.google.gson.annotations.SerializedName` | 标准 ArkTS 无注解字段名绑定，字段需手工对齐 |
| `kotlinx.serialization` | 无 @Serializable 编译器插件；TurboTrans 为三方库 |
| `android.provider.DocumentsContract` | 无 SAF 契约/查询 API；picker 直接返回 URI 字符串，无树形查询接口 |
| `@Dao` | 无注解处理器/DAO 生成；接口方法逐条改写为 RdbStore 调用 |
| `@Query` | 无注解；SQL 字符串直接传 query/querySql，参数绑定人工改写 |
| `@ColumnInfo` | 无列元数据注解；列名对齐需人工，读取用 ResultSet 列索引 |
| `com.google.gson.JsonObject` | Gson JsonObject 无对应类；解析结果用 interface/Record 承载，取值需人工改写 |
| `okhttp3.MediaType.toMediaType` | 媒体类型降级为 Content-Type 头字符串，无 MediaType 类型 |
| `okhttp3.RequestBody.toRequestBody` | 请求体内容走 extraData，无 RequestBody 类型 |
| `org.json.JSONObject` | 可变 DOM 无对应；JSON 命名空间只有 parse/stringify/has/remove |
