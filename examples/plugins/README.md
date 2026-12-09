# 20 个示例插件

M0 出口标准要求 **20 个示例插件装卸零残留**。本目录提供 20 个真实 `plugin.yaml`，覆盖规则书 §12.1 的 10 个 `kind`：

| kind | 数量 | 示例 |
| --- | --- | --- |
| `provider:llm` | 2 | 01, 02 |
| `provider:store` | 1 | 03 |
| `tool` | 3 | 04–06 |
| `agent` | 3 | 07–09 |
| `gate` | 2 | 10, 11 |
| `rulepack` | 2 | 12, 13 |
| `stage` | 2 | 14, 15 |
| `ui` | 2 | 16, 17 |
| `exporter` | 2 | 18, 19 |
| `theme` | 1 | 20 |

所有插件共用 `shared/entry.ts`，通过 `config.defaults` 决定注册哪个贡献点。这样 20 个清单都是真实可解析、可装载的，而不是空目录占位。

> 注意：`provider:llm` / `provider:store` 两个示例当前只覆盖**清单与装载契约**；SDK 尚未提供 Provider 运行时注册 API，它们不会改变宿主实际使用的模型或存储。

校验：

```bash
pnpm check:contract   # 20 个清单 + 8 agent + 10 brief + 8 style + 67 码
pnpm test            # tests/kernel/loader.spec.ts 覆盖 20 × 3 轮装卸零残留
```
