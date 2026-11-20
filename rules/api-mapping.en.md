# Android → ArkTS API mapping

[Documentation index](../docs/README.md) · [简体中文](api-mapping.md)

> English reference only. The generator reads `rules/api-mapping.md` exclusively; editing this file does **not** change `rules/android-equivalence.json`.
`rules/api-mapping.md` is the single source of truth (generated JSON, schema 2, with `sourceSha256`); rerun `node cli/arkts-query.ts --build|--refresh` after editing that file.

- One mapping per row; columns are fixed as `Android | HarmonyOS | kind | automation | note`.
- The `HarmonyOS` column holds only a bare symbol, a kit path, or an architecture-level target expression — **no prose**; put explanations in `note` (the parser rejects prose there).
- `kind` describes the **Android-side shape**, not the target side: `symbol` (importable symbol, matched at import level by import path/simpleName) / `method` (call form: entries containing `(` match only at call sites and never at import level; if the Android side is written as a bare symbol without `(`, it still participates in the simpleName fallback at import level — deliberate defensive behaviour so a weak mapping never hides an importable symbol) / `architecture` (needs an architecture-level replacement) / `none` (no counterpart).
  - Example: the Android side of `SharedPreferences` is a class name → `symbol`; tagging it `method` would lose the import-path hit and leave only the simpleName fallback, so the Android-side shape decides. The Android side of `Charset.forName("GBK")` is a call form → `method`.
- `automation` enum: `measured` (verified by real runs) / `inferred` (inferred, not measured) / `manual-only` (manual work only).
- A `note` starting with `DEPRECATED:` marks a deprecated mapping: the parser sets `deprecated=true` and strips the prefix (no extra column).
- Tables produced by the generator carry no `match` field; `match` (`exact` | `regex`) is for hand-written temporary mappings only and is not a stable contract.
- Rows with `kind=none` live in the "No counterpart (manual)" section: each row generates both a mapping (`kind=none`, `automation=manual-only`, harmony recorded as `—`) and a `manualRules` entry.

## Data

| Android | HarmonyOS | kind | automation | note |
|---|---|---|---|---|
| `RoomDatabase` | `relationalStore.RdbStore` | symbol | measured | The Promise forms of `executeSql/querySql` are the least trouble |
| `@Entity` fields | `CREATE TABLE DDL` | architecture | inferred | Room entities can be scripted into SQL; field types and indexes still need manual review |
| `SharedPreferences` | `preferences.getPreferences` | symbol | measured | Remember `flush()` |
| `java.io.File` | `fileIo` | symbol | measured | From `@kit.CoreFileKit`; the kit export name is `fileIo`, not `fs` |
| `ZipInputStream` | `zlib.decompressFile` | symbol | measured | Can only decompress a whole archive |
| `XmlPullParser` | `xml.XmlPullParser` | symbol | measured | From `@kit.ArkTS`; see pitfalls |
| `Charset.forName("GBK")` | `util.TextDecoder.create` | method | inferred | The argument is a `Uint8Array` and the charset name is passed as a parameter (e.g. `'gbk'`), so replacement needs manual confirmation |
| `Activity` | `UIAbility` | symbol | measured | Also needs `windowStage.loadContent` and lifecycle rework |
| `Intent` navigation | `Navigation + NavPathStack` | architecture | measured | `router` is deprecated |
| Compose `LazyColumn` | `List + LazyForEach + IDataSource` | architecture | measured | Large data sets must use LazyForEach |

## No counterpart (manual)

No direct counterpart: these rows are `kind=none` / `automation=manual-only`, harmony is recorded as `—`, the reason is stated here and mirrored into `manualRules`.

| Android | Reason |
|---|---|
| `ContentProvider` / `MediaStore` | No direct equivalent; use a picker + sandbox copy |
| Compose `Text` | Declarative, but the layout/measure model differs — **cannot be auto-converted** |
