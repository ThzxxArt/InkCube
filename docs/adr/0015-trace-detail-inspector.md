# ADR-0015：轨迹台模型调用检查器

- **状态**：已接受
- **日期**：2026-12-08
- **决策者**：ThzxxArt / InkCube maintainers

## 背景

v0.1.14 的轨迹台只有 run 列表和“点击事件看 JSON”：

1. run 列表缺少 token、成本、耗时，用户无法判断一次调用贵不贵、慢不慢；
2. 模型请求被拆成 system/user/inject 多个事件，用户需要自己在 JSON 里拼出完整输入；
3. 响应文本、推理内容、finishReason、usage 与错误分散在事件里；
4. `context_meta.v2` 只在选中 inject 时显示，且不能看到预算、截断与回源；
5. 没有模型/purpose/温度/输出上限的集中展示，也没有请求/响应复制；
6. run 列表把 P9 事务审计排在模型调用前面，默认打开时看到的是“没有请求”的引擎 run。

结论：轨迹虽然“数据都在”，但对用户仍是黑箱。

## 决策

1. **新增 `trace.detail` 契约**：返回 `TraceRunDetail`：
   - `run`：耗时、tokensIn/Out、cacheHit、cost、状态；
   - `request`：完整消息（role/content/chars/estimatedTokens）、模型、purpose、temperature、maxOutputTokens、stream、thinking、contextMeta、requestHash；
   - `response`：文本、推理、finishReason、responseHash、usage、错误；
   - `events`：原始 append-only 事件。
2. **扩展 run 摘要**：`TraceRunSummary` 增加 projectId、durationMs、tokensIn/Out、cacheHitTokens、costCents；列表可直接展示成本与耗时。
3. **记录增强**：模型调用时记录 purpose、finishReason、usage（含 reasoning/cached）、cacheHitTokens；中止调用标记为 `aborted` 并写入 `INK_RUN_CANCELLED`。
4. **轨迹台重构**：
   - 顶部聚合（模型调用数、成功/失败/运行中、输入/输出/缓存 token、成本）；
   - 筛选（状态、模型/全部/引擎、Agent、章节、关键词）；
   - 左 Run 列表默认优先选中模型 run，并标注“模型/门控/归档”；
   - 右详情五页签：请求 / 响应 / 上下文 / 事件流 / 原始 JSON；
   - 请求与响应均可复制；上下文块可回源；事件 payload 可复制。
5. **报告增强**：导出的 run 报告包含模型参数、完整输入消息、输出/推理、usage、错误与事件表。
6. **兼容性**：不新增数据库列；复用 `run` 表已有 tokens/cost 列。旧 run 的 token/cost 缺省显示 0，`request` 缺失时详情回退事件流。

## 备选方案

1. **仅前端从事件拼装请求**：会重复重建逻辑，容易与 `rebuildRequest` 不一致；否决。
2. **新增大量 run 列（purpose/usage/reasoning）**：需要 schema v3 迁移；本版把 usage 放在 assistant 事件 payload，够用。
3. **默认展示所有 run，不区分模型/引擎**：用户打开轨迹台先看到 P9 事务 run；否决，默认模型调用优先。
4. **只显示原始 JSON**：信息完整但不可读；否决，结构化页签 + 原始 JSON 并存。

## 后果

- 好处：模型输入、输出、参数、上下文与成本可读可复制；排障不再靠猜。
- 代价：`trace.detail` 会返回完整消息，单次 IPC 可能较大；UI 需要滚动与折叠。
- 约束：新增模型调用字段必须同时进入 `TraceRunDetail` 与报告；不得在轨迹中写入密钥；大 payload 不得在事件列表默认全量渲染。
- 测试：run 详情字段、报告内容、E2E 请求/响应/上下文/事件/原始 JSON、真实 Electron trace 页面。

## 回滚方案

移除 `trace.detail`、run 摘要新增字段与轨迹台页签，恢复事件 JSON 详情与旧 run 列表。无数据库迁移。
