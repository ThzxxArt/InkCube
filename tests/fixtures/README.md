# 测试夹具

## 当前状态

当前版本的 `tests/fixtures/` 只有本说明文件与 `materials/` 开书素材样本；门控、导入、归档、bundle 等夹具都在对应 `tests/**/*.spec.ts` 中内联构造，不依赖本目录的静态文件。

| 夹具 | 实际位置 |
| --- | --- |
| 开书大纲/设定素材 | `tests/fixtures/materials/outline.md`、`world-setting.md` |
| 15 门控 × 4 类（60 条） | `tests/gates/gates.spec.ts` 的 `fixtures` 数组 |
| 归档崩溃/恢复分类 | `tests/engine/archive.spec.ts` |
| bundle 大文件/流式/篡改 | `tests/engine/bundle.spec.ts` |
| 600 章性能 | `scripts/check-scale.ts`（内存 SQLite 生成） |
| 20 个示例插件装卸 | `tests/kernel/loader.spec.ts` |
| Chromium E2E / 视觉 | `tests/e2e/` |
| Electron 页面基线 | `tests/electron/pages.spec.ts-snapshots/` |

## 门控夹具口径（规则书 §18.1）

- 每条门控固定 **4 条**：通过 / blocking / 边界 /（advisory 或第二边界）。
- 仅 **PG-11、PG-14** 有 advisory 分支；其余门控第 4 条用**第二边界**补足。
- 合计 `15 × 4 = 60`。
- 正例必须是真实风格文本，不得用占位符；blocking 例必须精确命中目标门控且不误触其它 blocker。

> 早期文档描述的 `chapters/`、`gates/`、`plugins/`、`projects/` 静态目录尚未落地；新增夹具请优先就近放在对应测试文件，确需共享样本再建目录并更新本表。
