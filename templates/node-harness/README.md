# Node golden harness 模板（JS/TS 源码）

**状态：未验证模板**

```js
// harness.mjs —— 用固定输入驱动目标逻辑，输出 JSON
import { paginate } from '../src/paginate.ts';

const scenarios = [
  { name: 's1', input: { text: '一二三四五六七八九十', width: 40 } },
];

const out = scenarios.map((s) => ({
  scenario: s.name,
  result: paginate(s.input),
}));

console.log(JSON.stringify(out));
```

运行：`node harness.mjs > golden.json`

要点：输入固定、输出稳定（无时间戳/随机/绝对路径）。
