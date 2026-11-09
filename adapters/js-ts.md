# JavaScript / TypeScript（RN、小程序、Hybrid）

**状态：待接入**（架构已留好，尚未有验证案例）

## 为什么这一类最省事

ArkTS 是 TypeScript 的**受限超集**，所以：

- **不需要语义转写**：源码本身就是 TS，直接进适配阶段
- 只需要处理两件事：
  1. ArkTS 的 7 类语法限制（见 `rules/arkts-restrictions.md`）
  2. 平台 API 替换（DOM / RN 原生模块 → ArkTS kit）

## 分诊

耦合判据（`languages.json` 里的 `js-ts`）：

- `react-native` 的 import / require
- `@tarojs/`（小程序）
- 浏览器 API：`document.*`、`window.location`、`localStorage`、`navigator.*`

## 产 golden

```bash
node harness.mjs > golden.json
```

因为原代码本来就能在 Node 跑，golden 最容易拿——这是这类语言相对 JVM 的优势。

## 转写注意

- 动态特性要拆：`obj[key]` 动态属性、`eval`、`arguments`、`with` 都不被 ArkTS 接受
- 结构类型 → 显式 interface（和 JVM 案例里 `arkts-no-untyped-obj-literals` 同一类问题）
- 三方库依赖要换：`axios` → `@kit.NetworkKit`，`lodash` 的部分函数 → 手写
- 如果原项目是 Vue/React 且 UI 占比高，注意：**UI 仍要重写成 ArkUI**
