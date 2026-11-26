# 其它语言适配器可行性：dart / c-cpp（task-48）

[文档索引](README.md)

> 只分析，不写实现。审计日期：2026-11-10。方法：先查工具链与本地源码，再逐候选读入口/测试/许可，最后映射到现有 js-ts/JVM 流水线。
> 结论：**dart = NO-GO**（无工具链、0 个本地 Dart 模块）；**c-cpp = CONDITIONAL GO**（工具链齐全，唯一可用上游是 Myai，但缺 LICENSE、需先做小模块验证）。
> 依赖前置：task-46 的 case manifest 设计（`docs/case-runner.md`）——新语言落地只需新增 `apk2hap-cli/cases/<lang>-<case>/case.json` + runner/stages，不改 `apk2hap-cli/cli/case.ts`。

## 0. 结论（TL;DR）

| 语言 | 工具链 | 本地可验证模块 | 许可 | 判定 | 建议 |
|---|---|---|---|---|---|
| **dart / flutter** | ❌ 未安装（`dart`/`flutter` 不在 PATH） | ❌ **0 个** `.dart` / `pubspec.yaml`（全 /mnt/d/Project 扫描） | — | **NO-GO** | 不装 SDK、不造样例；等真实 Dart 项目出现再做 |
| **C / C++** | ✅ clang 23.1.4 / gcc 16.2.1 / cmake 4.4.5 / ninja 1.13.2；OHOS native toolchain 也在 | ✅ Myai（C++17，CMake + GoogleTest，编译产物已存在） | ⚠️ Myai 无 LICENSE 文件（作者=用户本人，可声明 MIT/Apache） | **CONDITIONAL GO** | 先让 Myai 声明许可 + 用 Stream codec 小模块跑通；否则不做 |

**推荐顺序**：先把 js-ts 规模化候选（parse-keypress / aur-sync，见 `docs/js-ts-scale-candidates.md`）做完——工具已具备、许可更清晰；c-cpp 仅作为「第二/第三适配器」在 Myai 许可解决后启动。

## 1. 工具链可用性（实测）

```bash
for c in dart flutter clang clang++ gcc g++ cmake ninja make; do printf '%-8s ' "$c"; command -v "$c" >/dev/null 2>&1 && "$c" --version 2>&1 | head -1 || echo 'NOT FOUND'; done
```

| 工具 | 结果 |
|---|---|
| `dart` | **NOT FOUND** |
| `flutter` | **NOT FOUND** |
| `clang` / `clang++` | clang version **23.1.4** |
| `gcc` / `g++` | gcc (GCC) **16.2.1** |
| `cmake` | **4.4.5** |
| `ninja` | **1.13.2** |
| `make` | GNU Make 4.4.1 |
| OHOS native（交叉编译用） | `/mnt/d/Project/legado-with-MD3/.ohos-sdk/linux/26.0.0/native/llvm/bin`（含 `aarch64-unknown-linux-ohos-clang`、sysroot） |
| 设备/模拟器 | `hdc` **NOT FOUND**；Android emulator 37.2.13 可用（与 HarmonyOS 无关）；**无 HarmonyOS 模拟器** → 本任务不涉及真机验证 |

> Dart/Flutter 若要支持，需要先安装 SDK（网络/版本/许可），且当前**没有任何本地 Dart 代码可验证**——见 §2.1。

## 2. 可验证候选

### 2.1 dart：0 个候选（NO-GO 证据）

```bash
# 全 /mnt/d/Project 扫描（排除 node_modules/.git/build/vcpkg_installed/.dart_tool）
find /mnt/d/Project -name node_modules -prune -o -name .git -prune -o -name build -prune \
  -o -name vcpkg_installed -prune -o -name .dart_tool -prune \
  -o -type f -name '*.dart' -print | wc -l        # => 0
find /mnt/d/Project -name pubspec.yaml -not -path '*/build/*' | wc -l   # => 0
```

- 结论：**没有可验证的 Dart/Flutter 模块**；「支持 dart」只能靠造样例或引入外部项目，违反「没有可验证模块就不硬上」。
- 任务卡要求「至少 2 个候选」在 dart 上**不成立**，故直接 **NO-GO**，不进入流水线映射（§3 只给理论缺口，不承诺工作量）。

### 2.2 C/C++：Myai（唯一可用上游，2 个候选模块）

上游：`/mnt/d/Project/Myai`（C++17，CMake + GoogleTest + vcpkg；git remote `Han-Haocheng/myai`；**仓库内无 LICENSE 文件**）。
构建基线（README + 本机产物）：`cmake --preset linux-gcc-debug && cmake --build build/linux-gcc-debug -j8 && ctest --test-dir build/linux-gcc-debug`；已有编译产物与 `compile_commands.json`（23,771 B）。

| 候选 | 路径 | LOC（实测 `wc -l`） | 依赖 | 测试 | 确定性 |
|---|---|---|---|---|---|
| **#1 Stream codec**（推荐先做） | `apk2hap-cli/src/core/stream.cpp` + `include/myai/core/stream.hpp` + `apk2hap-cli/tests/core/stream_test.cpp` | 431 + 134 + 277 = **842** | gtest（测试）；运行时代码仅标准库（`<vector>/<cstdint>` 等） | `StreamTest.*`（实测 5/5 PASS） | **是**：`StreamCodec::encode/decode` 是纯字节协议（`StreamFrame` → bytes → `StreamFrame`），无 I/O、无 RNG |
| **#2 Graph + learning core** | `apk2hap-cli/src/core/graph.cpp` + `include/myai/core/graph.hpp` + `apk2hap-cli/src/core/learning.cpp`（+ node/type） | 795 + 141 + 585 = **1,521**（另有测试/其它头文件） | gtest；核心为标准库，构建整体还依赖 yaml-cpp/nlohmann-json（其他模块用） | `GraphTest.*`/`EngineTest.*` 等：core 实测 **227/227 PASS**；tool 56/56 PASS | **是**（固定输入/快照下）：候选 3 个 `.cpp` 中 grep random/seed 无命中；若头文件间接使用 RNG，需固定 seed |

**测试实跑证据**：

```bash
B=/mnt/d/Project/Myai/build/linux-gcc-debug/tests/core/test_myai_core
$B --gtest_list_tests | head            # 16 suites / 227 tests
$B --gtest_filter='*Stream*:*Graph*'   # 44 tests PASS
$B                                     # [ PASSED ] 227 tests
/mnt/d/Project/Myai/build/linux-gcc-debug/tests/tool/test_myai_tool   # [ PASSED ] 56 tests
```

**#1 的 API 形状（来自 `include/myai/core/stream.hpp`，不是实现）**：

- `enum class StreamType / StreamControl`；`struct VideoPayload/AudioPayload/CharPayload/MousePayload/KeyPayload/ControlPayload`；
- `struct StreamFrame`；`class StreamCodec { static bool encode(const StreamFrame&, std::vector<uint8_t>&, ...); static bool decode(const uint8_t*, size_t, StreamFrame&, ...); static bool decode(const std::vector<uint8_t>&, StreamFrame&, ...); }`；
- `class StreamReader`（流式读取，含 `eof()`）。
- golden harness 设计（见 §3.4）：固定帧集合 → `encode` 成 bytes → 断言 bytes（hex）+ `decode` 回帧 JSON；两次运行逐字节一致。

**许可**：Myai 仓库内 `find -iname '*licen*' -o -iname 'COPYING*'` 为空；git remote 是个人仓库。**启动前必须让作者声明 MIT/Apache-2.0（0.1 天，无代码改动）**，否则「许可清晰」不成立。

**其它本地候选（均不推荐，证据见下）**：

| 项目 | 语言/规模 | 许可 | 为什么不做 |
|---|---|---|---|
| `/mnt/d/Project/Mylib` | C++，include 292 行 + src 65 行 | 无 LICENSE | 个人练习库；无活动测试（`apk2hap-cli/tests/` 空，`.old/mylib_tests` 已归档）；规模不足以验证适配器 |
| `/mnt/d/Project/netkeeper` | C（`nk-re/harness/probe.c` 等少数文件） | **MIT**（有 LICENSE） | 逆向/网络拨号工具，非纯逻辑模块、无库 API/测试；确定性依赖设备与外部状态 |
| `/mnt/d/Project/GXFP5130-MateBook-Fingerprint` | C（kernel driver + libfprint driver，272 文件） | **GPL-2.0**（`gxfp5130-linux/LICENSE`） | 硬件驱动/设备 I/O；GPL 传染；无可跑 golden；不满足纯逻辑/许可清晰 |
| `/mnt/d/Project/LeetcodeTest` | C/C++，99 行 | 无 LICENSE | 玩具练习（LeetCode + 学生管理 demo），无测试/无库边界 |

> 因此 c-cpp 的「2 个候选」只能是 **Myai 的两个模块**（同一上游）；若要求「2 个不同项目 + 许可清晰」→ 当前本地 **不满足**，应降级为 NO-GO（见 §4）。

## 3. 流水线映射（对照 jvm / js-ts 现状）

现有工具已支持 jvm 与 js-ts 两条语言分支；dart/c-cpp 需要新增分支。**通用部分（verify-fidelity、adapt-arkts、lint/reach/build、case runner）不变**。

### 3.1 工具缺口与最小改动

| 工具 | 现状 | dart 分支（理论） | c-cpp 分支（最小改动） |
|---|---|---|---|
| `extract-closure` | jvm（import/package）、js-ts（ESM import） | `import 'package:x/...'`/`import 'apk2hap-cli/src/x.dart'` 图；无 package 补全 | 用 CMake `compile_commands.json` 解析 `-I/-isystem`，按 `#include "x.h"` 建依赖图；系统头/`<...>`/gtest/nlohmann 记 external；TU(`.c/.cpp`) 为 include，头文件为共享节点；entry 建议为 test TU 或示例 `main.cpp`。Myai 已有 `compile_commands.json` 可直接复用 |
| `pack-context` | jvm 签名、js-ts export 签名 | 无（不做） | 头文件 API 索引：`class/struct/enum` 与函数签名（可用 clang AST dump 或正则；零 Node 依赖不变，允许 spawn 系统 clang）；附 include 图 + 编译 flags；无 F32 惯例 |
| `gen-golden` | jvm `kotlinc/kotlin`，js-ts `node` | `dart run harness.dart` 两次比对（理论） | 编译 harness：`clang++ -std=c++17 -I... harness.cpp 目标源文件... -o harness`，跑两次逐字节比较（复用现有 exit 0/1/2/3/4 语义）；链接 vcpkg 库需要 compile_commands 的 flags/库参数（Myai 用 gtest/yaml-cpp/nlohmann） |
| `verify-fidelity` | ✅ 标量 JSON 比较 | 复用 | 复用（golden/actual 仍是 `[{scenario,results:[{case,value}]}]`） |
| `replay` | 案例自带（TS/Dart 均可） | Dart 侧无需 replay（golden 即原实现） | 语义转写后由 TS/Node 重放（与 js-ts 相同）；C++ 原实现只用于产 golden |
| `adapt-arkts` / `diff-gate` | TS→ArkTS | 复用（先转 TS） | 复用（先转 TS） |
| `lint/reach/build` | ArkTS 工程 | 复用 | 不变 |
| `case.ts`（task-46 契约） | 未实现 | 新增 `apk2hap-cli/cases/dart-*/case.json`（runner/stages） | 新增 `apk2hap-cli/cases/cpp-*/case.json`；建议 `mode=runner`（case 自带 run 脚本）或 stages 调新分支工具 |
| `doctor` | 环境预检 | 可加 dart/flutter 检查 | 可加 clang/cmake/ninja/gtest 检查（可选） |

### 3.2 golden 怎么跑

- **C/C++**：`clang++`（或 CMake target）编译 harness → 进程 stdout JSON → 跑两次逐字节比较。Myai 已有构建树与 `compile_commands.json`，不需要重新 configure；golden 的输入（StreamFrame/图快照）由 harness 内固定 fixture 构造。
- **Dart**：`dart run harness.dart`（或 `dart test`）两次比较——但本机无 SDK、无候选，不实施。

### 3.3 harness 的确定性要求

- C/C++：避免 `rand()`/时间/地址/未初始化内存进入输出；Myai 候选模块 `grep random\|seed` 无命中，stream/graph 可用固定输入。graph 快照需固定 `save()` 路径或完全不落盘（只测内存 API）。
- Dart（理论）：`Random(seed)` 固定、无 `DateTime.now()`。

### 3.4 候选 #1 的 JSON 形状（示意，不写实现）

```json
[
  { "scenario": "video-frame", "results": [
      { "case": "encode.hex", "value": "0100..." },
      { "case": "decode.type", "value": "Video" },
      { "case": "decode.seq", "value": 7 } ] },
  { "scenario": "bad-magic", "results": [
      { "case": "decode.ok", "value": false },
      { "case": "decode.error", "value": "bad_magic" } ] }
]
```

> `StreamCodec::encode/decode` 的输出是 bytes/struct，harness 拍平成字符串/数字（hex 或 JSON 字段）；`verify-fidelity --items results --field value` 可直接复用。

## 4. Go / No-Go、工作量与推荐顺序

| 项 | 结论 |
|---|---|
| **dart** | **NO-GO**：无工具链（`dart`/`flutter` NOT FOUND）、0 个 `.dart`/pubspec、要求「2 个候选」不满足。装机+引入外部项目不能算「本地可验证」。 |
| **c-cpp** | **CONDITIONAL GO**：工具链齐全、Myai 有两个纯模块且测试实跑通过（227/227 core、56/56 tool、Stream 5/5），但（a）Myai 无 LICENSE（须先声明）、（b）需新增 closure/context/golden 三条 C/C++ 分支、（c）语义转写 C++→TS 有指针/UB 风险。 |
| **更推荐** | 先完成 js-ts 候选（parse-keypress 4,108 行 / aur-sync 580 行；工具已现成，见 `docs/js-ts-scale-candidates.md`）。c-cpp 作为第三适配器，用 Myai stream 小模块做机制验证即可。 |

**工作量估算（c-cpp 首个 case）**：

| 工作 | 估时 |
|---|---|
| extract-closure C/C++（compile_commands + include 图 + external 分类） | 2-3 天 |
| pack-context C/C++（头文件签名/Include 图） | 1-2 天 |
| gen-golden C/C++（clang++ 编译 + 两次比对 + vcpkg 链接 flags） | 1-2 天 |
| case（case.json + harness + run/stages + 期望数字） | 1-2 天 |
| 语义转写 Myai stream（代理执行，C++→TS） | 1-3 天（模块小、无指针所有权） |
| **合计** | **约 6-12 人天**（不含许可声明 0.1 天） |

**推荐顺序**：
1. Myai 作者声明 MIT/Apache（0.1 天）；
2. 用 **Stream codec**（842 行、5 个测试、无 RNG）做 c-cpp 机制 case；
3. 成功后再评估 Graph/learning（1,521 行，状态/快照复杂）；
4. dart 仅在出现真实 Dart 项目且安装 SDK 后再评估；
5. 与 js-ts 候选并行时，优先 js-ts（工具零改动）。

## 5. 明确不做

- **不为「支持语言」造样例**：dart 没有本地模块就不装 SDK、不写 demo 当案例。
- 不做 **GXFP5130 驱动**（GPL-2.0 + 硬件 I/O + 无 golden）；不做 **netkeeper**（MIT 但逆向工具/无库 API）。
- 不做 **C++ 自动语义转写**：C→TS 由 agent 逐行转写（指针/内存/UB 风险），工具只负责 closure/context/golden/门禁。
- 不声称「已支持 dart/c-cpp」：在 `apk2hap-cli/adapters/languages.json` 里保持 planned/restricted，直到有真实 case 通过 G1-G4。

## 6. 复跑命令与证据

```bash
# 工具链（§1）
command -v dart || echo 'dart NOT FOUND'
command -v flutter || echo 'flutter NOT FOUND'
clang --version | head -1; cmake --version | head -1; ninja --version

# dart 候选 = 0（§2.1）
find /mnt/d/Project -name node_modules -prune -o -name .git -prune -o -name build -prune -o -name .dart_tool -prune -o -type f -name '*.dart' -print | wc -l   # 0
find /mnt/d/Project -name pubspec.yaml -not -path '*/build/*' | wc -l                                                                                            # 0

# Myai 候选 + 测试（§2.2）
wc -l /mnt/d/Project/Myai/src/core/stream.cpp /mnt/d/Project/Myai/include/myai/core/stream.hpp /mnt/d/Project/Myai/tests/core/stream_test.cpp
/mnt/d/Project/Myai/build/linux-gcc-debug/tests/core/test_myai_core --gtest_filter='*Stream*:*Graph*'   # 44 PASS
/mnt/d/Project/Myai/build/linux-gcc-debug/tests/core/test_myai_core                                    # 227 PASS
/mnt/d/Project/Myai/build/linux-gcc-debug/tests/tool/test_myai_tool                                    # 56 PASS
ls -la /mnt/d/Project/Myai/compile_commands.json
find /mnt/d/Project/Myai -maxdepth 2 -iname '*licen*' -o -iname 'COPYING*'                              # 空 => 无 LICENSE

# 其它候选的许可/边界
head -2 /mnt/d/Project/netkeeper/LICENSE          # MIT
head -2 /mnt/d/Project/GXFP5130-MateBook-Fingerprint/gxfp5130-linux/LICENSE   # GPL-2.0
find /mnt/d/Project/Mylib/tests -type f           # 空（活动测试缺失）
```

## 7. 风险、许可与边界

- **许可**：Myai 无 LICENSE（最高优先级，须作者声明）；GXFP 是 GPL-2.0（传染，排除）；netkeeper MIT 但非模块；Mylib/Leetcode 无许可。外部 GPL 派生内容不得入库（同 `apk2hap-cli/cases/legado` 的 refs 纪律）。
- **构建可复现性**：Myai 依赖 vcpkg（gtest/yaml-cpp/nlohmann-json）与 CMake preset；CI 需要 vcpkg bootstrap 或 vendored 依赖缓存，成本高于 js-ts（Node 零依赖）。
- **语义风险**：C++ → TS 的指针/所有权/UB 是真实风险；Stream codec 是纯 POD/枚举，风险最低；Graph/learning 有状态与快照，建议后置。
- **ArkTS 侧**：与 js-ts 相同——转写后过 adapt-arkts/lint/reach；C++ 的整数宽度（`uint64_t`/位运算）与 Kotlin `Long` 类似，需要 `BigInt`/精确语义检查（写进未来 case 的风险清单）。
- **工具时效**：`extract-closure`/`pack-context`/`gen-golden` 的 js-ts 分支是近期新增（工作区 `M`）；c-cpp 分支尚不存在（本文件为设计，不是承诺）。
- **不做**：不把 `/mnt/d/Project/Myai` 源码复制进仓库；不把 Myai 的 vcpkg_installed 纳入 case；不声称 c-cpp 已支持。
