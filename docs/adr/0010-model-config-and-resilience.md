# ADR-0010：模型配置的扩展边界与请求韧性

- **状态**：已接受
- **日期**：2026-12-07
- **决策者**：ThzxxArt / InkCube maintainers

## 背景

v0.1.9 前，模型设置页只有单一活动 Provider 与一列长表单：

1. 认证方式写死在 Provider 内，Azure `api-key`、自建 `x-api-key`、无认证本地端点无法配置。
2. 自定义请求头只能通过 SDK/测试传入，设置页不可见。
3. Provider 的 `fetch` 没有超时与重试；429/5xx/网络抖动会让单章生成直接停住。
4. “测试连接”先 `save()`，会顺手写项目预算、外观与插件源。
5. 目录缺少元数据的自定义/本地模型使用 1M 上下文 / 384K 输出的大值兜底，避免默认预算先卡死流水线；真实模型上限仍由探测/配置覆盖，模型较小需在设置页下调。
6. UI 把连接、角色、思考、目录混在一列，难以定位问题。

## 决策

1. **单活动配置 + 显式认证扩展**：保留单 Provider 配置，不引入多套 Profile / 项目级切换；新增 `auth.scheme`（bearer/api-key/x-api-key/none/custom）与 `auth.header` / `auth.prefix`。自定义请求头只允许非认证/非传输头，认证头走 `auth`。
2. **请求策略由宿主统一注入**：Provider 接受可选 `requestPolicy`（timeoutMs/catalogTimeoutMs/maxRetries/retryDelayMs）。`fetchWithRetry` 只重试网络错误、408/409/425/429/5xx；401/403/400/404 立即返回；超时只覆盖连接与响应头，流式正文由用户 signal 控制。Provider 直接调用不传策略时保持“不重试、不超时”的纯传输语义。
3. **草稿测试不落盘**：`llm.test(request?)` / `llm.probe(request?)` 接受完整草稿配置与临时 Key，只返回结果；`llm.save` 仍是唯一持久化入口。目录探测快照按 provider + baseUrl 绑定，草稿探测可落盘但保存前不会被使用。
4. **模型能力覆盖优先于目录**：`modelOverrides` 可补全/收紧任意模型的上下文、输出、思考、工具、JSON、推理强度与价格；合并顺序为“用户覆盖 → 实时目录 → 本地 models.yaml → 保守默认”，随后再应用角色级 limits。
5. **无认证即无需 Key**：`auth.scheme = none` 时 `llmConfigured()` 返回 true；所有模型调用入口用 `requireLlmApiKey()` 统一判断，避免 12 处重复逻辑各写一套。
6. **设置页四区**：连接与认证 / 角色与模型 / 请求与容错 / 模型目录；测试结果拆成目录、非流式、流式三段并显示耗时。

## 备选方案

1. **多套 Profile + 项目级切换**：自由性最高，但需要多密钥作用域、迁移与 UI 复杂度；本版先保留单活动配置，认证/请求头/覆盖已能覆盖大多数网关。后续可作为独立版本。
2. **在 Provider 内硬编码超时/重试**：测试与 SDK 调用会被隐式改变；否决。策略必须由宿主显式注入。
3. **测试连接先保存再测**：会污染设置且无法测试未保存草稿；否决。
4. **重试所有错误**：401/400 重试只会重复计费并延迟反馈；否决。
5. **把模型覆盖写回 models.yaml**：会修改全局资源且难以撤销；否决，覆盖只存 `llm.json`。

## 后果

- 好处：网关兼容性、无认证本地端点、瞬时故障恢复、测试无副作用、能力补全均可在一个页面完成。
- 代价：设置页状态更多，需要明确“测试不保存 / 保存才生效”的文案；自定义请求头明文存储，必须提示不要放密钥。
- 约束：新增 Provider 必须接入 `fetchWithRetry` 与 `resolveAuthHeaders`；新增模型调用入口必须走 `requireLlmApiKey()`；新增持久化字段必须同时更新 `loadLlmSettings` / `validateLlmSettings` / IPC schema。
- 测试：Provider 韧性、LLM 配置 round-trip、模型覆盖合并、无认证判定、设置页 E2E 均覆盖。

## 回滚方案

移除 `auth` / `headers` / `request` / `modelOverrides` 字段与设置页四区，恢复单列面板；Provider 恢复直接 `fetch`；`llm.test/probe` 恢复无参并先保存；`llmConfigured` 恢复只看 Key。回滚后必须重跑 Provider 韧性、LLM 配置与设置页 E2E。
