# Android → ArkTS API 映射

[文档索引](../docs/README.md) · [English](api-mapping.en.md)

本文件是 `rules/android-equivalence.json` 的唯一真源；JSON 是生成物（schema 2，含 `sourceSha256`），
改完本文件后用 `node cli/arkts-query.ts --build|--refresh` 重新生成，手改 JSON 会被覆盖。

- 一行一条；表格列固定为 `Android | HarmonyOS | kind | automation | note`。
- `HarmonyOS` 列只写纯净符号、kit 路径或架构级目标表达式，**禁止中文散文**；说明文字一律写进 `note`（解析器遇到中文散文直接报错）。
- `kind` 按 **Android 侧形态** 判定，不看目标侧：`symbol`（可导入符号，按 import 路径/simpleName 参与 import 级匹配）/ `method`（调用形态：含 `(` 的条目只在调用点命中，不参与 import 级匹配；若 Android 侧写成裸符号（不含 `(`），仍按 simpleName 参与 import 兜底——这是刻意保留的防御性设计：标错 kind 也不会让可导入符号彻底失去 import 兜底）/ `architecture`（需架构级替换）/ `none`（无对应）。
  - 例：`SharedPreferences` 的 Android 侧是类名 → `symbol`；标成 `method` 会让它丢掉 import 路径级命中、只靠 simpleName 兜底，所以这里必须按 Android 侧形态判。`Charset.forName("GBK")` 的 Android 侧是调用形态 → `method`。
- `automation` 枚举：`measured`（实测验证）/ `inferred`（推断，未经实测）/ `manual-only`（只能人工）。
- `note` 以 `DEPRECATED:` 开头表示该映射已废弃：解析器置 `deprecated=true` 并去掉该前缀（不新增列）。
- 生成器写出的表不产生 `match` 字段；`match`（`exact` | `regex`）仅供人工临时手写映射时使用，不构成稳定契约。
- `kind=none` 的条目写在「无对应（manual）」节：该节每行同时生成 mapping（`kind=none`、`automation=manual-only`、harmony 记为 `—`）与 `manualRules` 记录。

## 数据

| Android | HarmonyOS | kind | automation | note |
|---|---|---|---|---|
| `RoomDatabase` | `relationalStore.RdbStore` | symbol | measured | 用 `executeSql/querySql` 的 Promise 版最省事 |
| `@Entity` 字段 | `CREATE TABLE DDL` | architecture | inferred | Room 实体可脚本转 SQL，字段类型/索引仍需人工核对 |
| `SharedPreferences` | `preferences.getPreferences` | symbol | measured | 记得 `flush()` |
| `java.io.File` | `fileIo` | symbol | measured | 来自 `@kit.CoreFileKit`；kit 导出名是 `fileIo`，不是 `fs` |
| `ZipInputStream` | `zlib.decompressFile` | symbol | measured | 只能整包解压 |
| `XmlPullParser` | `xml.XmlPullParser` | symbol | measured | 来自 `@kit.ArkTS`；见 pitfalls |
| `Charset.forName("GBK")` | `util.TextDecoder.create` | method | inferred | 入参是 `Uint8Array`，编码名以参数传入（如 `'gbk'`），替换需人工确认 |
| `Activity` | `UIAbility` | symbol | measured | 还需 `windowStage.loadContent` 与生命周期改造 |
| `Intent` 跳转 | `Navigation + NavPathStack` | architecture | measured | `router` 已废弃 |
| Compose `LazyColumn` | `List + LazyForEach + IDataSource` | architecture | measured | 大数据量必须用 LazyForEach |

## 无对应（manual）

以下条目无直接对应：`kind=none`、`automation=manual-only`，harmony 记为 `—`，原因记在本节，并同步进 `manualRules`。

| Android | 原因 |
|---|---|
| `ContentProvider` / `MediaStore` | 无直接对应，需 picker + 沙箱复制 |
| Compose `Text` | 声明式但布局/测量模型不同，**不能自动转** |
