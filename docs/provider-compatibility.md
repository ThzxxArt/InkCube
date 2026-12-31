# Provider 真实接口实测矩阵

> 实测日期：2026-12-05（OpenCode Go / DeepSeek 补充实测：2026-12-10；开书素材与风格回归：2026-12-12；v0.1.62 回归：2026-12-15；v0.1.63 回归：2026-12-15；v0.1.64 回归：2026-12-16；v0.1.65 回归：2026-12-16；v0.1.66 回归：2026-12-16；v0.1.67 回归：2026-12-17；v0.1.68 回归：2026-12-17；v0.1.69 回归：2026-12-17；v0.1.70 回归：2026-12-18；v0.1.71 回归：2026-12-27；v0.1.72 回归：2026-12-27）
> 测试网关：`https://apihub.agnes-ai.com/v1`
> 测试模型：`agnes-3.0-flash`、`agnes-2.5-flash`
> 密钥仅用于本次实测，不写入仓库、日志或截图。

## 1. 端点结果

| 接口 | 非流式 | 流式 | 备注 |
| --- | --- | --- | --- |
| `GET /v1/models` | ✅ | — | 返回 12 个模型，包含 `agnes-3.0-flash` / `agnes-2.5-flash` |
| `POST /v1/chat/completions` | ✅ | ✅ | 流式 SSE 最后带 `usage`，以 `[DONE]` 结束 |
| `POST /v1/responses` | ✅ | ✅ | 非流式必须显式发送 `"stream": false`；流式事件为 `response.*` |
| `POST /v1/messages` | ✅ | ✅ | 流式为 Anthropic 事件流，但网关没有发 `message_delta` |

## 2. Thinking / reasoning 的真实行为

### Chat Completions

- `agnes-2.5-flash` 默认思考，`agnes-3.0-flash` 默认不思考。
- `reasoning_effort: "none"` 可以关闭思考，`low/medium/high/max` 可以开启并调节强度。
- `thinking: {type: "disabled"}` 在该网关上被忽略，**不能**只依赖 `thinking` 关闭思考。
- InkCube 的 DeepSeek 风格 Provider 同时发送 `thinking` 与 `reasoning_effort`，因此：
  - 选择“关闭思考” → 实际发送 `reasoning_effort: "none"`，可关闭；
  - 选择“开启思考”且强度默认 → 发送 `reasoning_effort: "high"`，可开启。

### Responses

- 流式 `response.reasoning_text.delta` / `response.output_text.delta` / `response.completed` 均可用。
- 非流式请求如果省略 `stream: false`，网关会返回：
  `{"error":{"message":"invalid character 'd' looking for beginning of value","code":"bad_response_body"}}`
  InkCube 的 Provider 始终显式发送 `"stream": false`，因此可正常使用。
- 该网关会忽略 `reasoning.effort: "none"`：即使请求 none，仍会返回 reasoning item。**Responses 接口无法保证关闭思考**，这是上游行为。

### Messages (Anthropic 兼容)

- 非流式、流式均可用；流式包含 `thinking_delta`。
- `thinking.type: "disabled"` 在该网关上被忽略，仍会思考；`output_config.effort: "none"` 也不会关闭思考。
- 该网关的流式响应缺少 `message_delta`，因此：
  - 可以拿到 `message_start.usage.input_tokens`；
  - 无法拿到准确的 `output_tokens`，InkCube 只能记录为 0，成本会低估。
- 因此 Messages 接口的“非思考模式”和精确成本统计在该网关上**不可保证**。

## 3. InkCube 配置方式

### OpenAI Chat / Responses

设置页选择 `OpenAI 兼容`：

- Base URL：`https://apihub.agnes-ai.com/v1`
- 接口族：Chat Completions 或 Responses
- 执笔 / 评审模型：`agnes-3.0-flash` 或 `agnes-2.5-flash`
- 思考模式：关闭 / 开启 / 自适应
- 推理强度：默认 / none / low / medium / high / max
- 流式响应：可开

### Anthropic Messages

设置页选择 `Anthropic 兼容`：

- Base URL：`https://apihub.agnes-ai.com/v1`
- Anthropic-Version：`2026-10-21`
- 模型：`agnes-3.0-flash` 或 `agnes-2.5-flash`

> 该网关的 Messages 接口会忽略 `thinking.disabled`，所以“关闭思考”在该接口上不保证生效。

## 4. 已验证的协议细节

- SSE 帧解析：`data:`、`event:`、多行 data、CRLF、注释、`[DONE]`
- OpenAI Chat：`delta.content`、`delta.reasoning_content`、最终 `usage`
- OpenAI Responses：`response.output_text.delta`、`response.reasoning_text.delta`、`response.completed`
- Anthropic Messages：`message_start`、`content_block_delta` 的 `thinking_delta` / `text_delta`、`message_stop`
- 错误帧、缺失 usage、非 JSON 心跳、空响应
- 请求字段：DeepSeek `thinking` + `reasoning_effort` / `reasoning.effort`；OpenAI `reasoning_effort` / `reasoning.effort`；Anthropic `thinking` + `output_config.effort`

## 5. OpenCode Go 实测（2026-12-05）

- OpenAI Base URL：`https://opencode.ai/inference/go/openai/v1`
- Anthropic Base URL：`https://opencode.ai/inference/go/anthropic/v1`
- 固定模型：`deepseek-v4.1-flash`、`mimo-v2.6-pro`
- 两个模型上下文：**1M**；最大输出默认按 InkCube 配置设为 **128K**，可在设置页的“上下文与输出上限”覆盖
- 所有请求必须带稳定的 `x-opencode-session: ses_...`

| 接口 | deepseek-v4.1-flash | mimo-v2.6-pro |
| --- | --- | --- |
| OpenAI Chat 非流式 | ✅ | ✅ |
| OpenAI Chat 流式 | ✅ | ✅ |
| OpenAI Responses 非流式 | ✅ | ✅ |
| OpenAI Responses 流式 | ✅ | ✅ |
| Anthropic Messages 非流式 | ✅ | ✅ |
| Anthropic Messages 流式 | ✅ | ✅ |

思考行为：

- `deepseek-v4.1-flash` 支持 `low / high / max` 三档；实测同一提示词的 reasoning token 随档位上升。
- `mimo-v2.6-pro` 只有思考开/关，没有强度分级；传 `low/high/max` 不报错，但不会被当作稳定的三档强度。
- 两个模型在 Chat 中均可用 `reasoning_effort: "none"` 关闭思考。
- `mimo-v2.6-pro` 的请求会在 InkCube 中被标记为“无 effort”；即使界面选择了 effort，也不会把该字段发给 MiMo。

> 以上仅代表 OpenCode Go 在实测日的行为；模型目录中的上下文/输出上限与实际网关可能变化，InkCube 以设置页/能力表为准。

## 6. DeepSeek 官方实测（2026-12-05）

- OpenAI Base URL：`https://api.deepseek.com`
- Anthropic Base URL：`https://api.deepseek.com/anthropic`
- 模型：`deepseek-flash`、`deepseek-v4-pro`
- 真实 `/models`：上下文 **1,048,576**，最大输出 **393,216**，`effort.supported_levels = [low, high, max]`
- 两个模型都支持 Chat Completions / Responses；Anthropic Messages 通过设置页的 **Anthropic 兼容** Provider、Base URL `https://api.deepseek.com/anthropic` 接入（不是 `DeepSeek` Provider 的接口族）

> 下表 Chat/Responses 由 `DeepSeek` Provider 实测；Anthropic Messages 由 `Anthropic 兼容` Provider 指向 `https://api.deepseek.com/anthropic` 实测。

| 接口 | deepseek-flash | deepseek-v4-pro |
| --- | --- | --- |
| OpenAI Chat 非流式 | ✅ | ✅ |
| OpenAI Chat 流式 | ✅ | ✅ |
| OpenAI Responses 非流式 | ✅ | ✅ |
| OpenAI Responses 流式 | ✅ | ✅ |
| Anthropic Messages 非流式 | ✅ | ✅ |
| Anthropic Messages 流式 | ✅ | ✅ |
| `max_tokens = 393216` | ✅ 接受 | ✅ 接受 |

思考行为：

- Chat：`thinking.type` 控制开关，`reasoning_effort = none/low/high/max` 控制强度；`none` 关闭思考。
- Responses：`reasoning.effort = none/low/high/max`；`none` 关闭思考。
- Anthropic Messages：`thinking.type` 优先于 `output_config.effort`；`disabled` 关闭，`low/high/max` 控制强度。
- 实测 `deepseek-flash` 的 reasoning token 随 low → high → max 上升；`deepseek-v4-pro` 也能正常返回各档思考与正文。
- Anthropic 非流式/流式 usage 会返回 `output_tokens_details.thinking_tokens`，InkCube 已映射为 `reasoningTokens`。

真实兼容性问题（已在 InkCube 修正）：

1. **OpenAI Chat 连 DeepSeek 时必须用 `max_tokens`**：DeepSeek 会接受 `max_completion_tokens` 但不生效。实测传 128，实际生成 2902 个 token。InkCube 不按域名硬编码，设置页可把“OpenAI Chat 输出上限字段”显式改为 `max_tokens`。
2. **DeepSeek Anthropic Base 下没有 `/anthropic/models`**：模型目录在根 `https://api.deepseek.com/models`。InkCube 会先试 `/anthropic/models`，404 后自动回退根目录；其他第三方 Anthropic 兼容网关走同一套回退逻辑，也可显式填写模型目录 URL。
3. **推理 token 与正文共享 `max_tokens`**：`deepseek-v4-pro` 在 `reasoning_effort=max` 下，单次推理可稳定用到 4.5K–7K tokens；旧的 4,000/6,000 输出上限会被思考全部吃光，正文为空。InkCube 现在按产物规模计算可见预算，再按强度追加推理地板（max=192K、xhigh=128K、high/medium/default=128K、low=32K、minimal=16K），总预算受模型 393,216 与 Agent `maxOutputTokens` 上限约束；短推理测试仍建议至少 8192 token。该策略已在 1M 上下文 / 384K 输出的真实项目 SIT 中验证。

> 以上为真实 Key 实测；密钥未写入仓库、日志或截图。

### 6.1 v0.1.31 真实回归（2026-12-09）

- 模型：`deepseek-flash`
- OpenAI 兼容：`https://api.deepseek.com`，Chat 流式；单章 P0–P9 真实生成归档，**111 分**，成本 **23 分**，阻断 0。
- 夜航：连续 3 章全部 `done`，得分 **118 / 118 / 115.5**，成本 **76 分**，56 次模型调用，自动修订未触发。
- Anthropic 兼容：`https://api.deepseek.com/anthropic`，Bearer 认证；`/models` 返回 `deepseek-flash` / `deepseek-v4-pro`，Messages 非流式回复“你好”成功。
- 本轮未修改模型 ID、价格表或上下文上限；以上为真实付费调用结果。

## 7. 模型目录与推理能力发现（2026-12-05）

四类 Provider 的“可用模型”都来自实时 `GET /models`，不再写死：

| Provider | 模型目录 | 能力元数据 | 推理强度来源 |
| --- | --- | --- | --- |
| DeepSeek | `GET {baseUrl}/models` | `context_window`、`max_output_tokens`、`effort.supported_levels` | 实时目录；缺失时回退 `models.yaml` |
| OpenAI 兼容 | `GET {baseUrl}/models` | 解析目录返回的 `context_window` / `max_output_tokens` / `capabilities` 等字段 | 实时目录；未返回时回退 `models.yaml` |
| Anthropic | `GET {baseUrl}/models` + `has_more` / `last_id` 自动翻页 | `max_input_tokens`、`max_tokens`、`capabilities.effort`、`capabilities.thinking`、`capabilities.structured_outputs` | 实时目录；缺失时回退 `models.yaml` |
| OpenCode Go | `GET /inference/go/v1/models` | `limit`、`cost`、`capabilities.tools`、`capabilities.structured_output`、`capabilities.reasoning.effort` | 实时目录；缺失时回退 `models.yaml` |

合并规则：

- 实时目录决定模型是否存在、是否支持思考、支持哪些 effort 档位。
- 本地 `models.yaml` 作为默认上限；设置页可为当前执笔/评审模型分别覆盖上下文与最大输出。
- 目录没有返回的能力字段才回退本地配置；未知模型使用保守默认值。
- 请求前按最终能力快照裁剪 `reasoning_effort`：只有“支持思考且有强度分级”的模型才发送档位；只有开/关的模型不发送 `low/high/max`。
- 请求前按最终能力快照裁剪 `max_tokens` / `max_output_tokens`，且不超过该模型的输出上限。

第三方 Anthropic / OpenAI 兼容网关：

- 默认先请求 `{baseUrl}/models`；若返回 404/405，再逐级去掉 `/v1`、`/anthropic`、`/openai` 等协议后缀，回退到父路径与根 `/models`。
- 也可以在设置页填写“模型目录 URL”，显式覆盖自动推导。
- OpenAI Chat 的输出上限字段可在 `auto` / `max_tokens` / `max_completion_tokens` 之间选择；不读取 `max_completion_tokens` 的网关可直接选 `max_tokens`。

Anthropic 的真实 `capabilities.effort` 形如：

```json
{ "supported": true, "low": { "supported": true }, "high": { "supported": true }, "max": { "supported": true } }
```

DeepSeek 的真实模型对象形如：

```json
{ "context_window": 1000000, "max_output_tokens": 384000, "effort": { "supported_levels": ["low", "high", "max"] } }
```

> DeepSeek / Anthropic 的结构来自 2026-12-05 官方 API 文档；OpenCode Go 来自当日真实 Key 实测。OpenAI 官方 `/models` 文档在当日不可访问，因此 OpenAI 只按实际返回字段解析，未返回的能力不猜测，回退本地模型表。DeepSeek 官方端点已在 §6 用真实 Key 实测；OpenAI 官方与 Anthropic 官方端点尚未做补全实测。

## 8. 上下文与输出上限配置（所有 Provider）

设置页新增“上下文与输出上限”，执笔/评审模型分别配置：

- 关闭“自定义”时跟随实时目录/本地 `models.yaml` 的默认值。
- 开启“自定义”后可分别填写上下文长度与最大输出 token；保存前校验 `maxOutput ≤ context`。
- 覆盖值写入 `llm.json` 的 `limits.drafter` / `limits.reviewer`，不修改 `models.yaml`。
- 上下文长度用于任务书装配 `assembleContext.totalTokens`；最大输出同时作为 `reservedOut` 并裁剪每次请求的 `max_tokens` / `max_output_tokens`。
- 轨迹回放、测试连接、夜航流水线与单章生成都使用同一套最终上限。
- “按目录填充”可把当前实时目录值写回两个角色。

> 覆盖值只作用于当前 Provider 配置。切换 Provider 时可重新按目录填充；不确定模型真实上限时建议保持“自定义”关闭。

## 9. 结论边界

- Agnes 网关部分只代表该网关在实测日的行为，不代表 DeepSeek / OpenAI / Anthropic 官方端点。
- DeepSeek 官方端点已用真实 Key 实测 Chat / Responses / Anthropic Messages；OpenAI 官方与 Anthropic 官方仍未用真实 Key 实测。
- 官方端点各自有模型级能力差异，例如部分 GPT-6.1 Sol 不支持 `none/minimal`，部分 Claude 5.5 不接受 `thinking.disabled`。
- 没有真实 Key 的模型/端点不做“已验证”声明；设置页“测试连接”会对当前配置真实发送一次非流式与一次流式补全。

## 10. v0.1.10 模型配置与韧性

### 认证扩展

设置页“认证方式”支持：

| 方式 | 发送的认证头 |
| --- | --- |
| Bearer | `authorization: Bearer <key>`（头名与前缀可覆盖） |
| API Key 头 | `api-key: <key>`；Anthropic Provider 默认 `x-api-key` |
| Anthropic x-api-key | `x-api-key: <key>` |
| 无认证 | 不发送认证头，适用于 Ollama / LM Studio / vLLM / 内网网关 |
| 自定义认证头 | 任意合法头名 + 可选前缀 |

自定义请求头（`headers`）用于租户、路由、灰度等非认证头；认证头、Host、Content-Length、Connection 等由连接层管理。

### 请求韧性

所有 Provider 共用：

- 连接与响应头超时（默认 45 分钟；目录默认 30 秒）；
- 网络错误、408 / 409 / 425 / 429 / 5xx 自动重试（默认 2 次，退避 800ms 起）；
- 429 `Retry-After`（秒或 HTTP 日期，单次上限 15 秒）；
- 401 / 403 / 400 / 404 不重试；
- 用户取消立即中止，不进入重试；
- 流式正文开始后不再受响应头超时截断。

### 测试连接

“测试连接 / 刷新目录”使用当前表单草稿，不保存配置、不写入新 Key。结果拆成：

- 模型目录：是否可读、模型数、耗时；
- 非流式补全：文本是否可用、耗时；
- 流式补全：文本是否可用、耗时。

部分本地网关没有 `/models`，目录检查失败但两端补全成功时仍判定连接可用。

### 模型能力覆盖

`modelOverrides` 支持为任意模型补全或收紧：

- `context` / `maxOutput`
- `supportsThinking` / `reasoningEfforts`
- `supportsTools` / `supportsJson`
- `price.inputPerMTok` / `outputPerMTok` / `cacheHitPerMTok`

优先级：用户覆盖 > 实时 `/models` > 本地 `models.yaml` > 保守默认；随后再应用执笔/评审角色的 `limits`。

### 无认证端点

`auth.scheme = "none"` 时：

- 不要求 API Key；
- `llm.status.configured` 为 true；
- 单章生成、夜航、开书蓝图均可直接调用本地端点；
- 旧 Key 保留在钥匙串，切回 Bearer / api-key 时仍可用。

## 11. v0.1.41 全场景矩阵与温度修复（2026-12-10）

### 11.1 真实矩阵

测试模型：`deepseek-flash`（1,048,576 上下文 / 393,216 最大输出）；测试端点：`https://api.deepseek.com` 与 `https://api.deepseek.com/anthropic`。入口：

```bash
DEEPSEEK_API_KEY=... pnpm check:providers
```

矩阵覆盖 3 个接口族（DeepSeek Chat / DeepSeek Responses / Anthropic Messages）× 流式/非流式 × 思考关闭 / 开启（low、high、max）+ 每族一次 `max_tokens = 393216`，共 **27 个场景全部通过**：

- 非流式请求在提供 `onDelta` 时仍发送 `stream:false`，只回放 1 次聚合正文增量；
- 流式请求真实收到 `reasoning` / `text` 增量；
- 思考关闭时 `reasoning` 与 `reasoningTokens` 均为 0；
- 思考开启时 low/high/max 均可返回正文；短提示下模型可能主动不思考（`reasoningTokens=0`），不能把“没有 reasoning”误判为协议失败；
- 384K `max_tokens` 被三个接口族接受。

### 11.2 真实 P0–P9 场景

通过 `inkcube init` + `inkcube generate`（与桌面同一 `NightChapterPipeline`）实测：

| 接口族 | transport | thinking | 门槛 | 结果 |
| --- | --- | --- | --- | --- |
| DeepSeek Chat | 流式 | max | 120 | 第 1 章 123 分（2 次尝试）、第 2 章 122 分（3 次尝试）归档 |
| DeepSeek Chat | 非流式 | off | 120 | 119.5 分，P4 阻断（差 0.5） |
| DeepSeek Chat | 流式 | low | 120 | 110 分，P4 阻断 |
| DeepSeek Chat | 流式 | high | 120 | 118 分，P4 阻断 |
| DeepSeek Chat | 非流式 | high | 110 | 112.5 分归档 |
| DeepSeek Responses | 流式 | max | 110 | 115 分归档 |
| Anthropic Messages | 流式 | max | 110 | 116 分归档 |

桌面 Electron 真实主链（同一 `createNightModel` / 门控 / 归档事务）：`chat / stream / on / max`，门槛 110 时 111.5 分归档（2 次尝试，约 14.5 分钟，1,048,576 上下文 / 393,216 输出）；同一配置门槛 120 时 113.5 分被 PG-07 阻断并保留草稿。CLI 与桌面使用同一套预算、成本、轨迹与归档语义。

结论：**协议层全场景可用；质量门槛仍按真实评分裁决**。`deepseek-flash` 在 low/high 推理强度下可能达不到 120，这不是 transport 失败；夜航/CLI 会保留草稿并给出分数与阻断码，不会降级归档。

### 11.3 执笔温度 1.4 → 1.0

同一请求、同一模型、关闭思考，只改 temperature：

| temperature | finishReason | 字数 | 结果 |
| ---: | --- | ---: | --- |
| 1.4 | length | 1352 | 尾部退化成连续乱码，且超写 |
| 1.0 | stop | 848 | 连贯，章末钩子完整 |
| 0.8 | stop | 1001 | 连贯，结构完整 |

因此 `resources/agents/drafter.yaml` 与夜航默认执笔温度改为 **1.0**；这是真实模型质量修复，不改变门控阈值。关闭思考时 Provider 仍会发送 temperature，开启思考时按各 Provider 规则省略。

### 11.4 边界

- 以上只代表 `deepseek-flash` 在实测日的行为；不同章节、题材与推理强度会有评分波动。
- `pnpm check:providers` 需要真实付费 Key，默认不进入 CI；无 Key 时返回退出码 2 并提示跳过。
- 密钥只进入进程环境变量，不写入仓库、项目、`llm.json`、轨迹、测试输出或矩阵报告。

## 12. v0.1.42 OpenCode Go 全场景与开书回归（2026-12-10）

### 12.1 真实矩阵

测试模型：`deepseek-v4.1-flash`（OpenCode Go 目录返回 1,000,000 上下文 / 384,000 输出；本版按项目配置以 **128,000 输出上限**验证）。入口：

```bash
OPENCODE_API_KEY=... \
INKCUBE_MATRIX_PROVIDER=opencode \
INKCUBE_MATRIX_MODEL=deepseek-v4.1-flash \
INKCUBE_MATRIX_MAX_TOKENS=128000 \
pnpm check:providers
```

矩阵覆盖 OpenCode Chat / OpenCode Responses / OpenCode Anthropic × 流式/非流式 × 思考 off / on(low/high/max) + 每族一次 128K `max_tokens`，共 **27 个场景全部通过**：

- 所有请求都带稳定 `x-opencode-session`；缺失时网关返回 `MissingSessionID`（400）；
- 非流式在提供 `onDelta` 时仍发送 `stream:false`，只回放 1 次聚合正文增量；
- 流式真实收到 reasoning/text 增量；
- 关闭思考时 reasoning 与 reasoningTokens 均为 0；
- OpenCode Anthropic 的流式 usage 可能不返回 input tokens，成本会按 0 输入保守记录；这是上游行为。

### 12.2 真实开书 P1→P2

`pnpm check:onboarding`，参数对齐真实开书场景：

- 悬疑 / 番茄 / 冷硬悬疑 / 严格模式；
- 600 章、2200–3200 字、7 个作品标签（上限 12）；
- 3 张章卡、6 卷；
- `stream / thinking on / effort max`。

结果：约 **253 秒**完成 P1 蓝图 + P2 三张章卡；`plans` 一次返回 3 个，章卡标题与 5 个节拍完整；7 个标签全部保留；G-B 停在待确认。此前同参数会因“章卡必须恰好 3 个”失败，本版已修复。

### 12.3 真实 P0–P9

| 场景 | 结果 |
| --- | --- |
| 第 1 章 `stream / on / max`，门槛 110 | P3 → P4 **122** → 严格风格阻断，保留草稿 |
| 第 2 章 `stream / on / max`，门槛 110 | P3 结构修复 → P4 119.5 → P5 修订 → P4 复审；新增 N-02 blocker 被 PG-08 阻断 |
| 第 3 章 `stream / on / low`，门槛 90 | P4 **111** 分达标；严格模式以 R-S-01/R-S-08 阻断，保留草稿 |
| 第 3 章关闭严格模式后复跑，门槛 90 | **116.5 分 / 2759 字 / 1 次尝试 / 52 分钱归档**，完整 P0–P9 落盘 |

阶段轨迹已能区分 `P3` 初稿、`P4` 评审、`P5` 修订与复审；严格风格阻断不会再让 P4 消失。

### 12.4 边界

- `deepseek-v4.1-flash` 的 reasoning 长度很大（单次初稿可输出 8 万+ token），一次 3000 字章节的 P0–P9 在 `effort max` 下可能需要 **20–40 分钟**；这是推理成本，不是进程卡死。
- 低 effort / 关闭思考可显著缩短反馈时间，适合功能回归；发布前质量验证仍建议至少跑一章 max。
- 网关模型目录可能显示 384K 输出；InkCube 以设置页/能力表的实际覆盖值为准，本次按 128K 验证。
- OpenCode Go 的 `x-opencode-session` 是必需头，CLI、桌面与矩阵脚本都会自动携带；手写 curl 时必须显式发送。

## 13. v0.1.43 真实回归与 R-C-02 修复（2026-12-11）

### 13.1 矩阵默认值

`check:providers` 在 `INKCUBE_MATRIX_PROVIDER=opencode` 时默认：

- 模型：`deepseek-v4.1-flash`；
- 输出上限探测：**128,000**（不再是 384K）；
- 仍支持 `INKCUBE_MATRIX_MODEL` / `INKCUBE_MATRIX_MAX_TOKENS` 显式覆盖。

实测 `deepseek-v4.1-flash`（1M 上下文 / 128K 输出）3 接口族 × 流式/非流式 × 思考 off/low/high/max + 128K 探测：**27/27 通过**。

### 13.2 开书 P1→P2

`stream/on/max` 134 秒完成：3 张章卡、37 个实体、8 个作品标签、`styleStrict: true`，G-B 保持 pending。

### 13.3 P0–P9 实测

| 场景 | 结果 |
| --- | --- |
| `flow-low` 第 1 章 stream/on/low，门槛 100 | 首轮 106 分被 N-02/R-C-07 阻断；自动修订到 112 分后被 R-C-02 误杀；修复后 110.5 分 / 2219 字 / 22 分钱归档 |
| `flow-low` 第 2 章 stream/on/high，门槛 90 | 98 分 / 1739 字 / 35 分钱归档 |
| `flow-off` 第 3 章 非流式/off/none，门槛 90 | 109 分 5 阻断；自动修订 2 轮后 119.5 分 3 阻断，保留草稿 |
| `flow-nonstream` 第 1 章 非流式/off/none | 115.5 分 / 1454 字 / 10 分钱归档 |
| `flow-strict` 第 1 章 stream/on/max 严格模式 | P4 120 分 / 2300 字；R-S-02/07/08 阻断归档 |
| `flow-max` 第 1 章 stream/on/max 非严格 | 124.5 分 / 1948 字 / 56 分钱归档 |
| `flow-interrupt` 60 秒 SIGINT 后复跑 | 从 P2 断点恢复，120 分 / 1306 字 / 12 分钱归档 |

### 13.4 R-C-02 边界

旧实现只检查“已故角色名字是否出现”，真实稿件中的“老周的尸首”“看了看老周”“老周的账本”都会被判人物状态冲突。现在只匹配“名字 + 主动作”（说/走/推/看/想/必须等）；遗体、遗物、死因与追忆不再单独判冲突，由 SEM-01/03 语义检查复核。该修复使同一稿件从 112 分阻断恢复为 110.5 分归档，且新增负例覆盖正常验尸/追忆段落。

## 14. v0.1.44 风格评审、开书门槛与真实回归（2026-12-11）

### 14.1 风格包与 P4 风格评审

- 8 个 `resources/styles/*.yaml` 新增 `guidance`：叙述声音、句法节奏、对话、意象、节奏、感官侧重、明确避免。
- `WorkspaceService.styleProfile()` 读取完整画像；执笔与 reviewer 的 system prompt 会消费定性说明；reviewer 还会收到 `style_measurements` 参考块。
- R-S 不再由机检生成 finding；P4 输出 `styleReview.verdict` 与带中文原因、`anchor.quote` 的 `R-S-*` issue。
- 普通模式下 PG-14 只给 advisory；严格模式把 P4 已确认的风格问题升为 blocking；缺少 `styleReview` 时严格模式阻断、普通模式提醒。
- 风格包插件仍只负责 `quality.column`、`stage.views`、`theme.tokens`，不进入提示词，也不复制指标。

### 14.2 开书评分门槛

`ProjectService.create` 不再硬编码 120；向导第 5 步、CLI `init --min-score`、IPC 与引擎统一接受 90–140。本次真实开书使用 `INKCUBE_ONBOARDING_MIN_SCORE=133`，项目详情回读 133。

### 14.3 风格评审矩阵

| 场景 | 跑偏稿 | 严格模式 | 贴合稿 |
| --- | --- | --- | --- |
| `stream/on/max` | 3 条可定位问题 | 3 blocking | 0 条 R-S，aligned |
| `stream/on/low` | 3 条可定位问题 | 3 blocking | 3 条节奏建议 |
| `non-stream/off/none` | 5 条可定位问题 | 6 blocking | 3 条节奏建议 |
| `non-stream/on/high` | 4 条可定位问题 | 5 blocking | 0 条 R-S，未返回 styleReview |

跑偏稿的 message 已从“22.45 不在 [18,26]”变成可执行中文，例如：“全章平均句长 102.6 字，靠逗号把多个比喻串成一条长句……应拆成 5–12 字短句”，并带逐字引文。

### 14.4 P0–P9 实测

| 项目 / 场景 | 结果 |
| --- | --- |
| `flow144-max` stream/on/max，门槛 110 | 120.5 分 / 2189 字 / 69 分钱归档，styleReview aligned |
| `flow144-low` stream/on/low，门槛 100 | 112.5 分 / 2793 字 / 62 分钱归档，styleReview aligned |
| `flow144-hot` 非流式/off/none，门槛 105 | 112 分 / 2399 字 / 18 分钱归档；P4 verdict deviates，普通模式 advisory |
| `flow144-strict` stream/on/high 古风严格，门槛 110 | 112.5 分 / 2407 字 / 56 分钱归档，styleReview aligned |
| `flow144-hot-strict` stream/on/high 热血玄幻严格，门槛 100 | 118.5 分 / 3037 字 / 47 分钱归档，styleReview aligned |

### 14.5 真实链路额外修复

- P4 reviewer 输出上限 5000 在 `effort=max` 下会被 reasoning 占满；提高到 16K，并保留空输出重试。
- 模型越界评分（如 5 分维度写 7 分）改为夹取到合法区间，不再让整章 P4 失败。
- 模型输出 `item.upsert state: missing` 时旧账本 P7 直接失败；现在支持 `missing`，并归一化 `lost/遗失/失踪/下落不明`。
- 打包插件失败：`runner.js` 与 `out/main/chunks/**` 都必须解包；安装包冒烟强制 `failed=0` 且至少 1 个插件 active（全量随包插件应全部 active）。

## 15. v0.1.45 字数区间合同回归（2026-12-11）

真实 OpenCode Go `deepseek-v4.1-flash`、项目 2200–3200、`stream/on/low`：

- 新章章卡落盘 `wordTarget: 2200–3200`、`wordTargetSource: project`；
- 首轮 P3 2376 字、P4 110.5 分，P6 因 `SEM-02` 保留草稿；
- 第二轮自动修订（P5）后 P4 111 分 / 2725 字 / 67 分钱归档，P4 styleReview `aligned`；
- 证明 P5 修订同样使用项目字数合同与完整风格包，而不是沿用模型缩窄的章卡区间。

## 16. v0.1.47 输出稳定性与长推理回归（2026-12-11）

### 16.1 接口矩阵

OpenCode Go `deepseek-v4.1-flash`、1M 上下文 / 128K 输出，3 接口族 × 流式/非流式 × 思考 off/low/high/max + 128K 探测：**27/27 通过**。

本轮发现并修复 Anthropic 兼容流式的计费盲区：该网关在 `message_start` 返回全 0 usage，直到 `message_delta` 才给出真实 `input_tokens` 与缓存 token；旧实现只读 `output_tokens`，导致成本与预算长期低估。现在按“最新总量”合并输入、缓存读取与缓存创建 token。

### 16.2 结构化输出修复

蓝图 P1/P2、单章 P2、P4 评审、P6 语义、P7 账本与 P8 摘要的 JSON 缺字段/类型错误会在同一次阶段内执行 **1 次定向修复**：回灌校验错误与上一次输出，只要求补齐字段或修正类型，不改变评分、门控与证据规则。修复后仍失败立即阻断，不写坏产物。

真实链路中发现 P4 `machineOverrides` 只给原因不给正文引文的情况；现在缺少原因或引文会触发结构修复，二次仍缺失按 schema 错误阻断，避免用无证据复核放行启发式 blocker。

### 16.3 长推理超时

非流式响应不再套用 SSE 的 2 分钟正文空闲超时。响应头返回后若模型仍在思考，按请求总超时（默认 45 分钟）等待；只有 `text/event-stream` 使用 2 分钟空闲检测，避免 `effort=max` 的长推理被误杀。

### 16.4 P0–P9 实测

| 场景 | 结果 |
| --- | --- |
| `stream/on/low` 900–1400 字，门槛 90 | 首轮 117 分被 SEM-02 人数矛盾阻断；自动修订后 **125 分 / 1231 字 / 24 分钱归档** |
| 非流式/off/none 900–1400 字，门槛 90 | **125 分 / 1409 字 / 13 分钱归档**；修复字数目标内侧缓冲后不再贴上限超写 |
| `stream/on/high` 800–1200 字，门槛 90 | **118 分 / 1023 字 / 31 分钱归档** |
| `stream/on/max` 800–1200 字，门槛 90 | **120.5 分 / 1203 字 / 82 分钱归档** |
| 开书 `stream/on/high`，3 章卡 | 蓝图 + 3 张章卡、8 个标签、严格模式；真实结构化输出通过 |
| 风格评审 `stream/on/high` | 跑偏稿 4 条可定位 R-S、严格模式 5 条 blocking；贴合稿 0 条 R-S、verdict aligned（max 档矩阵与 P0–P9 已通过；连续 max 档长评审时网关可能迟迟不返回响应头） |

## 17. v0.1.48 版本元数据与真实链路回归（2026-12-12）

本版没有修改 Provider 协议、流式解析、思考/effort 映射或计费逻辑；只把桌面、CLI、Provider 与设置页的默认请求策略收敛到 `@inkcube/contract` 的共享常量，并让 `AppInfo`/诊断包读取运行时规则包与 schema 版本。

- Provider 矩阵：OpenCode Go `deepseek-v4.1-flash`，3 接口族（OpenAI Chat / Responses / Anthropic Messages）× 流式/非流式 × 思考 off/low/high/max + 128K 输出探测，**27/27 通过**；
- 开书 `stream/on/high`：蓝图 + 3 张章卡、8 个标签、严格模式，耗时约 152 秒；
- 风格评审 `stream/on/high`：跑偏稿 3 条可定位 R-S、`verdict = deviates`；严格模式 4 条 blocking；贴合稿 0 条 R-S；最后一次贴合稿评审网关以 `length` 结束，未返回 `styleReview.verdict`，本轮不把缺失 verdict 当作通过；
- 新项目 P0–P9 `stream/on/low`，900–1400 字、门槛 90：**122 分 / 1064 字 / 23 分钱归档**；
- 同项目第 2 章非流式/off：118.5 分但被 6 项内容门控阻断，证明分数不会绕过正文/账本证据；
- 自动修订回退场景：最终 118.5 分但较前次回落，`INK_SCORE_REGRESSION` 按 PG-08 阻断，未静默归档。

结论：版本元数据改动不影响 Provider 传输与门控判定；请求默认值仍为 45 分钟总超时、30 秒目录超时、2 次重试与 800ms 退避。

## 18. v0.1.49 开书素材与真实链路回归（2026-12-12）

测试模型：OpenCode Go `deepseek-v4.1-flash`（1,000,000 上下文 / 128,000 输出）。素材夹具：`tests/fixtures/materials/outline.md`（637 字）与 `world-setting.md`（496 字），共 **1133 字 / 1048 tokens**；期望蓝图中出现 **沈雾舟 / 顾潮生 / 鲸油**。

### 18.1 开书素材矩阵

| 场景 | 结果 |
| --- | --- |
| `stream/on/high` | 97 秒；2 份素材 / 1133 字；logline 使用沈雾舟、鲸油雾灯；章卡「借灯 / 还灯 / 灯名」；期望事实 0 缺失 |
| `stream/on/max` | 178 秒；2 份素材 / 1133 字；3 卷 / 23 实体；章卡「借灯 / 还灯 / 灯名」；期望事实 0 缺失 |
| `stream/on/low` | 59 秒；2 份素材 / 1133 字；3 卷 / 17 实体；章卡「借灯 / 还灯 / 灯名」；期望事实 0 缺失 |
| `non-stream/off/low` | 25 秒；2 份素材 / 1133 字；3 卷 / 20 实体；章卡「借灯 / 还灯 / 灯名」；期望事实 0 缺失 |
| `non-stream/on/high` | 101 秒；2 份素材 / 1133 字；6 卷 / 21 实体；章卡「借灯 / 还灯 / 灯名」；期望事实 0 缺失 |

五个场景都从项目 `materials/` 读取素材，P1 与 P2 均完整注入；`BlueprintReport.materials = 2`、`materialChars = 1133`。流式/非流式、思考开/关与 effort low/high/max 均覆盖。

### 18.2 P0–P9 归档

CLI `init` + `generate`，`stream/on/low`，900–1400 字、门槛 90、严格风格：**115 分 / 1315 字 / 41 分钱 / 1 次尝试归档**，`blockingCodes` 为空，章节状态 `done`。说明素材功能没有改变 P0–P9 主链、门控与归档语义。

### 18.3 风格评审

`stream/on/high`：跑偏稿 **27.5 分 / 4 条可定位 R-S / verdict = deviates**；严格模式 **26.5 分 / 2 条 PG-14 blocking**；贴合稿 **114.5 分 / 0 条 R-S / verdict = aligned**。风格包、参考指标与严格模式链路未受素材功能影响。

### 18.4 结论

- 素材全文进入 P1/P2 后，模型能稳定沿用作者命名、章名与硬规则；五个场景均未出现素材事实缺失。
- `effort=max` 的思考耗时明显高于 low（178 秒 vs 59 秒），但输出与章卡仍完整；45 分钟请求超时足够。
- 非流式/关闭思考最快（25 秒），适合批量回归；流式/开启思考更适合长章节。

## 19. v0.1.50 真实模型字数量 QA 矩阵（2026-12-12）

入口：`pnpm check:qa`。模型 OpenCode Go `deepseek-v4.1-flash`，1,000,000 上下文 / 128,000 输出。每个场景独立项目，结果分为归档、干净门控阻断与流水线故障。

### 19.1 首轮 13 场景

| 字数 | 场景 | 结果 |
| --- | --- | --- |
| 600–800 | 非流式/off | 830 字 / 123 分归档 |
| 600–800 | 流式/on/low | 795 字 / 127 分归档 |
| 900–1200 | 流式/on/low（严格） | 954 字 / 123 分，R-S-08 阻断 |
| 900–1200 | 非流式/on/high | 1132 字 / 116 分归档 |
| 1500–1800 | 非流式/off | 1758 字 / 125 分归档 |
| 1500–1800 | 流式/on/high（门槛 120） | 1617 字 / 123 分归档 |
| 2200–3200 | 流式/on/low（门槛 120） | 2992 字 / 126.5 分归档 |
| 2200–3200 | 流式/on/max | 2406 字 / 122 分归档，耗时 1312 秒 |
| 3500–4000 | 流式/on/low | 3934 字 / 118.5 分归档 |
| 3500–4000 | 非流式/on/high | 3845 字 / 125.5 分，R-C-06 阻断 |
| 4800–5200 | 非流式/off | 4897 字 / 120 分归档 |
| 4800–5200 | 流式/on/high | 4818 字 / 117.5 分归档 |
| 900–1200 ×2 | 流式/on/low 连续两章 | 第 1 章 1107 字/123 分归档；第 2 章 1214 字/123 分，R-C-06 + R-C-07 阻断 |

首轮：**10 归档 / 3 干净阻断**。三次阻断都有正文锚点与可行动建议，没有静默归档。

### 19.2 修复后复跑

| 场景 | 结果 |
| --- | --- |
| 900–1200 `stream/on/low` | 1180 字 / 120 分归档 |
| 3500–4000 `non-stream/on/high` | 3855 字 / 116.5 分归档 |
| 900–1200 两章连续 | 1150 字 / 123 分 + 1050 字 / 117 分归档 |
| 3500–4000 `non-stream/on/high` + 2 轮自动修订 | 3890 字 / 124 分归档 |
| 900–1200 严格风格首轮 | 118.75 分，R-S-08/R-S-01 blocking |
| 900–1200 严格风格 + 2 轮自动修订 | 1158 字 / 110 分归档 |

### 19.3 边界场景

| 场景 | 结果 |
| --- | --- |
| 300–500 非流式/off | 首轮 488 字 / 118 分被 R-P-05 阻断；修复预算下限后最终 504 字 / 120 分归档 |
| 8000–9000 非流式/off | 7984 字，R-W-14 阻断（段落数 165 > 80） |

微章修复了 600 token 地板后不再被预算推着超写；8000+ 长章即使字数接近目标，仍可能因段落数超上限被正确阻断。两者都没有崩溃或静默通过。

### 19.4 开书与风格回归

- 开书 10 张章卡（`stream/on/low`、900–1200 字、2 份素材）：10 张章卡、期望事实 0 缺失；
- 开书 50 张章卡（`non-stream/off/low`、600–800 字、10 卷、2 份素材）：50 张章卡、期望事实 0 缺失，9 个 P2 批次全部完成；
- 风格评审 `stream/on/high`：跑偏稿 27.5 分 / 5 条可定位 R-S / deviates；严格模式 33.5 分 / 3 条 PG-14 blocking；贴合稿 124.5 分 / 0 条 R-S / aligned / gatePass true。

### 19.5 结论

- 600–5200 字区间在流式/非流式、思考开/关、effort low/high/max 下均可稳定归档；
- 严格风格可能追加 R-S blocking，2 轮自动修订可恢复；
- 300–500 微章在预算下限修复后可归档（最终 504 字 / 120 分）；首轮仍可能因节拍覆盖不足被 R-P-05 阻断。
- 8000+ 长章容易段落数超限，当前会被 R-W-14 明确阻断，作者需合并段落或拆分章节。
- `effort=max` 长章耗时可达 20+ 分钟，批量回归应优先使用 low 或流式。

## 20. v0.1.51 插件工具桥与 QA 子集（2026-12-13）

真实 OpenCode Go `deepseek-v4.1-flash`、1M 上下文 / 128K 输出：

- Provider 矩阵：3 接口族 × 流式/非流式 × 思考 off/low/high/max + 128K 探测，**27/27 通过**；关闭思考后 reasoning 与 reasoningTokens 均为 0，非流式只回放一次聚合正文增量。
- `check:qa` 选择 5 个场景 / 6 章，**5/5 流水线正确，3 归档 / 2 干净阻断**：

| 场景 | 结果 |
| --- | --- |
| 300–500 非流式/off | 525 字 / 123 分，R-P-05 阻断（GATED） |
| 900–1200 流式/on/low | 1212 字 / 118.5 分归档 |
| 1500–1800 流式/on/high 严格 | 1495 字 / 126.5 分，R-S-08 阻断（GATED） |
| 2200–3200 流式/on/max | 2462 字 / 124 分归档，约 12 分钟 / 83 分钱 |
| 900–1200 两章连续 流式/on/low | 1043 字 / 124.5 分 + 1002 字 / 123 分归档，约 14 分钟 / 88 分钱 |

- 文风雷达对真实 medium 章给出 `RHY-02`（短句占比偏高）与 `RHY-08`（章末钩子偏弱），与 P4 的 `R-S-08` 段落呼吸阻断方向一致；对归档章给出 90–100 分，没有把正常章节误报成风险。
- 开书 `stream/on/low`、900–1200 字、3 张章卡：87 秒完成 P1 蓝图 + P2 章卡，5 拍/章、8 个标签、6 卷、30 个实体，`missingFacts=0`。
- P4 风格评审 `stream/on/high`：跑偏稿 24.5 分 / 4 条可定位 R-S / `deviates`；严格模式 34.5 分 / 4 条 PG-14 blocking；贴合稿 109.5 分 / 0 条 R-S / `aligned` / `gatePass=true`。
- 脚本账面总成本 239 分（约 ¥2.39），实际账单以供应商为准。

## 21. v0.1.52 修订罗盘与自动修订回归（2026-12-13）

真实 OpenCode Go `deepseek-v4.1-flash`、1M 上下文 / 128K 输出：

- Provider 矩阵：3 接口族 × 流式/非流式 × 思考 off/low/high/max + 128K 探测，**27/27 通过**。
- 首轮 QA 子集 5/5 流水线正确，**0 归档 / 5 个干净阻断**：558 字/0 分被 R-W-14；1258 字/124.5 分被 SEM-02；1813 字/130.5 分被 R-S-08；2532 字/125.5 分被 R-C-07 + R-C-06；1044 字/122.5 分被 R-S-02 + R-S-03。阻断都有可行动原因，没有静默归档。
- `INKCUBE_QA_REVISE_ROUNDS=2` 复跑：
  - `medium-1500-high-stream` 2 轮自动修订后 **1634 字 / 120.5 分归档**，约 16 分钟 / 100 分钱；
  - `continuity-900-low-stream-2ch` 第 1 章 **1109 字 / 117.5 分**（2 次尝试）、第 2 章 **1016 字 / 118 分**（1 次尝试）归档，约 16 分钟 / 100 分钱。
- `revision.impact` 在真实 medium 修订数据上运行：draft → 最终正文 87 个段落槽位受影响（broad），上一轮评审 2 条锚点一条已移除、一条在两版中都不存在（RIV-04 锚点失效）；工具正确给出 broad + RIV-04，没有把“改了很多”误报成“已修复”。
- 开书 `stream/on/low` 3 张章卡 76 秒完成、`missingFacts=0`；P4 风格评审 `stream/on/high` 跑偏稿 26.5 分 / 4 条 R-S、严格 28.5 分 / 4 条 blocking、贴合稿 109.5 分 / 0 条 R-S / aligned。

## 22. v0.1.53 完整 15 场景 QA 与回归修复（2026-12-13）

真实 OpenCode Go `deepseek-v4.1-flash`、1M 上下文 / 128K 输出：

- Provider 矩阵：3 接口族 × 流式/非流式 × 思考 off/low/high/max + 128K 探测，**27/27 通过**。
- 完整 15 场景 QA 矩阵：**15/15 流水线正确，9 归档 / 6 干净阻断**，无静默失败。
  - 300–500 / 600–800 / 900–1200 的多组流式、非流式、off/low/high 场景均归档；
  - 2200–3200 流式/on/max 归档 2827 字 / 126 分；
  - 3500–4000 流式/on/low 归档 3726 字 / 116 分；
  - 2200–3200 流式/on/low 严格 3220 字 / 112.5 分被分数门槛 + R-S-02 阻断；
  - 3500–4000 非流式/on/high 3694 字 / 118 分被 SEM-02 阻断；
  - 4800–5200 非流式/off 4717 字被 R-W-14（段落数 130 > 80）阻断；流式/on/high 4941 字 / 130 分被 SEM-02 阻断；
  - 8000–9000 非流式/off 9314 字被 R-W-14 阻断；
  - 两章连续严格 1132 字 / 112 分被 R-S-02 / R-S-04 / R-S-08 阻断。
- 自动修订复跑 `medium-1500-high-stream`：2 轮后 **1767 字 / 123.5 分归档**，约 16 分钟 / 106 分钱。
- P4 风格评审修复后复跑：跑偏稿 29.5 分 / 5 条 R-S / deviates；严格 28.5 分 / 4 条 blocking；贴合稿 **113.5 分 / 0 条 R-S / aligned / gatePass=true**。
- 开书 `stream/on/low` 3 张章卡 91 秒完成、`missingFacts=0`。
- 全矩阵脚本账面成本 733 分（约 ¥7.33），自动修订与风格评审另计；实际账单以供应商为准。

## 23. v0.1.54 指挥台 / 稿件台回归与真实 QA（2026-12-13）

使用 OpenCode Go（`https://opencode.ai/inference/go/openai/v1`）与 `deepseek-v4.1-flash`（1,000,000 上下文 / 128,000 最大输出）。

- Provider 矩阵：OpenAI Chat / OpenAI Responses / Anthropic Messages × 流式/非流式 × 思考 off/low/high/max + 128K 输出探测，**27/27 通过**；关闭思考后 reasoning 与 reasoningTokens 均为 0，非流式只回放一次聚合正文增量。
- 15 场景 QA 矩阵：
  - 300–500 非流式/off：517 字 / 120.5 分，GATED R-P-05；
  - 600–800 非流式/off：830 字 / 110.5 分，GATED R-P-05；
  - 600–800 流式/on/low 严格：789 字 / 119 分，GATED R-S-08 / R-S-02；
  - 900–1200 流式/on/low：1174 字 / 119 分，归档；
  - 900–1200 非流式/on/high：1184 字 / 114 分，GATED R-L-11；
  - 1500–1800 非流式/off：1768 字 / 123 分，归档；
  - 1500–1800 流式/on/high 严格：1585 字 / 125.5 分，归档；
  - 2200–3200 流式/on/low 严格：2565 字 / 119.5 分，GATED INK_SCORE_BELOW_THRESHOLD；
  - 2200–3200 流式/on/max：2664 字 / 118.5 分，归档；
  - 3500–4000 流式/on/low：3836 字 / 125.5 分，归档；
  - 3500–4000 非流式/on/high：3966 字 / 130 分，归档；
  - 4800–5200 非流式/off：4942 字 / 0 分，GATED R-W-14；
  - 4800–5200 流式/on/high：5064 字 / 126 分，归档；
  - 8000–9000 非流式/off：7812 字 / 0 分，GATED R-W-14；
  - 900–1200 两章连续 流式/on/low 严格：第 1 章 1209 字 / 124.5 分归档，第 2 章 920 字 / 119 分，GATED R-S-08；
- 15/15 流水线正确，**7 归档 / 8 干净门控阻断**；脚本账面成本 677 分（约 ¥6.77）。
- 开书 `stream/on/low`、900–1200 字、3 张章卡、3 卷：73 秒完成，25 个实体，`missingFacts=0`，账面 2 分钱。
- P4 风格评审 `stream/on/high`：跑偏稿 29.5 分 / 4 条 R-S / `deviates`；严格 32.5 分 / 3 条 PG-14 blocking；贴合稿 111.5 分 / 0 条 R-S / `aligned`，中文 summary 非空。
- 真实 Electron opt-in（OpenCode provider / chat / stream / thinking on / low）：700–1000 字单章 982 字 / 110 分归档，P0–P9 全部 passed，4.9 分钟 / 14 分钱。

## 24. v0.1.55 v0.1.54 全面回归与真实 QA（2026-12-13）

使用 OpenCode Go（`https://opencode.ai/inference/go/openai/v1`）与 `deepseek-v4.1-flash`（1,000,000 上下文 / 128,000 最大输出）。

- Provider 矩阵：OpenAI Chat / OpenAI Responses / Anthropic Messages × 流式/非流式 × 思考 off/low/high/max + 128K 输出探测，**27/27 通过**。
- 15 场景 QA 矩阵：
  - 300–500 非流式/off：528 字 / 0 分，GATED R-W-14；
  - 600–800 非流式/off：836 字 / 121.5 分，归档；
  - 600–800 流式/on/low：800 字 / 0 分，GATED R-X-03；
  - 900–1200 流式/on/low：1221 字 / 124 分，归档；
  - 900–1200 非流式/on/high：1206 字 / 120.5 分，归档；
  - 1500–1800 非流式/off：1860 字 / 122.5 分，归档；
  - 1500–1800 流式/on/high：1729 字 / 109.5 分，GATED 分数门槛 + R-S-04 / R-S-08；
  - 2200–3200 流式/on/low：2803 字 / 123 分，归档；
  - 2200–3200 流式/on/max：2898 字 / 118 分，归档；
  - 3500–4000 流式/on/low：3954 字 / 0 分，GATED R-W-14；
  - 3500–4000 非流式/on/high：3901 字 / 121.5 分，归档；
  - 4800–5200 非流式/off：4713 字 / 0 分，GATED R-W-14；
  - 4800–5200 流式/on/high：4794 字 / 130.5 分，归档；
  - 8000–9000 非流式/off：8274 字 / 0 分，GATED R-W-14；
  - 900–1200 两章连续 流式/on/low：第 1 章 1230 字 / 122.5 分，GATED R-S-04 / R-S-01 / R-S-08，第 1 章阻断后停止。
- 15/15 流水线正确，**8 归档 / 7 干净门控阻断**，无静默失败；脚本账面成本 664 分（约 ¥6.64）。
- 开书 `stream/on/low`、900–1200 字、3 张章卡、3 卷：184 秒完成，29 个实体，`missingFacts=0`，账面 3 分钱。
- P4 风格评审 `stream/on/high`：跑偏稿 27.5 分 / 3 条 R-S / `deviates`；严格 29.5 分 / 4 条 R-S-01–04 blocking；贴合稿 108.5 分 / 0 条 R-S / `aligned`，中文 summary 非空。
- 真实 Electron opt-in（OpenCode provider / chat / stream / thinking on / low）：指挥台创建项目 → 生成蓝图 → 接受 G-B → 生成第一章闭环通过，9.8 分钟。
- 本轮以回归为主：快速切章、跨项目切换、失败事件、过期事件、蓝图完成时机与稿件台异步结果隔离均有新增 Chromium E2E 或 Vitest 覆盖。

## 25. v0.1.56 提示词缓存、推理成本与结构化输出（2026-12-13）

使用 OpenCode Go（`https://opencode.ai/inference/go/openai/v1`）与 `deepseek-v4.1-flash`（1,000,000 上下文 / 128,000 最大输出）。

### 25.0 Provider 矩阵

`check:providers` **27/27 通过**：OpenAI Chat / OpenAI Responses / Anthropic Messages × 流式/非流式 × 思考 off/low/high/max + 128K 输出探测。关闭思考后 reasoning 与 reasoningTokens 均为 0；非流式只回放一次聚合正文增量；流式 reasoning 增量正常。

额外验证 JSON 模式：三个接口族均接受 `cacheKey` + `jsonMode` 请求，OpenAI Chat / Responses 走 `response_format` / `text.format`，Anthropic 忽略未知结构化字段但仍按提示词返回 JSON。

### 25.1 稳定前缀缓存

`pnpm check:cache` 用同一本书的第 1、2 章构造执笔与评审请求，先断言 system 逐字一致，再发真实请求读取 `usage.cachedTokens`。

| 角色 | system 字符 | 调用 1–2 | 调用 3–6 | 命中率 |
| --- | --- | --- | --- | --- |
| 执笔 | 11,522 | 0 / 7,486；6,912 / 7,523 | 7,424 / 7,486–7,523 | **81.3%** |
| 评审 | 16,583 | 0 / 10,419；0 / 10,456 | 10,368 / 10,419–10,456 | **66.2%** |
| 合计 | — | — | — | **72.5%** |

- `systemIdentical=true`：两章 system 完全一致。
- 稳定前缀单次最高命中 **99.2%**；评审第二次未命中是网关缓存建立延迟，第三至六次均命中。
- 执笔 system 从 v0.1.55 的约 15,290 字符降到 11,522 字符（−25%）。

### 25.2 反过度思考

同一 `standard-2200-max-stream` 场景（2200–3200 字、流式、思考 on、effort max、严格风格）：

| 指标 | v0.1.55 | v0.1.56 | 变化 |
| --- | --- | --- | --- |
| 单章耗时 | 1509 秒 | **428 秒** | **−72%** |
| 账面成本 | 105 分 | **33 分** | **−69%** |
| 正文字数 / 分数 | 2898 / 118 | **2214 / 128** | 归档，分数 +10 |
| 正文 reasoning token | 31,013 | **11,305** | **−64%** |
| 评审 reasoning token | 47,213 | **6,160** | **−87%** |
| 连续性 reasoning token | 6,059 | **468** | **−92%** |

v0.1.56 该场景最终归档，P0–P9 全部执行；成本与耗时下降不是靠跳过门控或删减产物。

### 25.3 结构化输出

- 蓝图、章卡、评审、语义、账本、摘要启用 JSON 输出约束；OpenCode Go 的 OpenAI Chat 接口接受 `response_format: {type:'json_object'}`。
- P2/P4/P6/P7/P8 定向修复关闭思考；本轮 max 场景的结构化阶段没有出现 JSON 解析失败。
- 正文生成与修订保持 Markdown，不受 JSON 模式影响。

### 25.4 15 场景 QA 矩阵

| 场景 | 字数 / 分数 | 结果 |
| --- | --- | --- |
| 300–500 非流式/off | 484 / 117 | 归档 |
| 600–800 非流式/off | 815 / 120 | 归档 |
| 600–800 流式/on/low | 809 / 122.5 | 归档 |
| 900–1200 流式/on/low | 1088 / 119 | 归档 |
| 900–1200 非流式/on/high | 1139 / 124 | 归档 |
| 1500–1800 非流式/off | 1569 / 121.5 | 归档 |
| 1500–1800 流式/on/high | 1757 / 120.5 | 归档 |
| 2200–3200 流式/on/low | 2181 / 124.5 | 归档 |
| 2200–3200 流式/on/max | 2214 / 128 | 归档 |
| 3500–4000 流式/on/low | 3964 / 122 | 归档 |
| 3500–4000 非流式/on/high | 3474 / 132 | 归档 |
| 4800–5200 非流式/off | 5885 / 0 | GATED：R-W-14 |
| 4800–5200 流式/on/high | 4757 / 0 | GATED：R-W-14 |
| 8000–9000 非流式/off | 7319 / 0 | GATED：R-W-14 |
| 900–1200 两章连续 流式/on/low | 第 1 章 1123 / 121；第 2 章 1271 / 0 | 第 1 章归档；第 2 章 GATED：R-W-14 |

15/15 场景全部完成：**15/15 流水线正确，11 归档 / 4 门控阻断**，无静默失败。所有 GATED 都有可行动 blocker 或明确分数原因。

### 25.5 开书与风格评审

- 开书 `stream/on/low`、3 张章卡、6 卷、2200–3200 字：**56 秒**完成 P1 蓝图 + P2 章卡，20 个实体，`missingFacts=[]`（v0.1.55 为 184 秒）。
- P4 风格评审 `stream/on/high`：跑偏稿 **33.5 分 / 4 条可定位 R-S / deviates**；严格模式 **33.5 分 / 3 条 R-S blocking**；贴合稿 **114.5 分 / 0 条 R-S / aligned**。贴合稿平均句长 15.8、段长中位 25.5 偏短，但评审明确认定这是盘问式对话的节奏需要，不再误判偏离。
- 风格评审硬规则：数值不在区间本身不得写成 R-S issue；若理由只能落在数值上，verdict 必须为 aligned。

## 26. v0.1.57 v0.1.56 全面回归（2026-12-14）

使用 OpenCode Go（`https://opencode.ai/inference/go/openai/v1`）与 `deepseek-v4.1-flash`（1,000,000 上下文 / 128,000 最大输出）。

### 26.1 Provider 矩阵

`check:providers` **27/27 通过**：OpenAI Chat / OpenAI Responses / Anthropic Messages × 流式/非流式 × 思考 off/low/high/max + 128K 输出探测。

### 26.2 关键修复

- 蓝图/章卡/世界切片任务句不再拼入不存在的章卡标题。
- 160 段长章可确定性无损归并到 80 段。
- `finishReason=length/max_tokens/max_output_tokens` 贯通引擎；半句截断稿先补完整，连续截断明确失败且不保存半章。
- 中文草稿预算按约 1.4 字/token 折算；截断补完整轮允许超预算，超写压缩轮允许下探；普通章字数修复 4 轮。
- P5 手动修订同样检查 finishReason。

### 26.3 真实回归

- Provider 矩阵 **27/27**。
- `standard-2200-max-stream`：**230 秒 / 26 分 / 2520 字 / 134 分**，归档（v0.1.56：428 秒 / 33 分 / 2214 字 / 128 分）。
- 开书 `stream/on/low`：**65 秒**，20 个实体，`missingFacts=[]`。
- P4 风格评审 `stream/on/high`：跑偏稿 30.5 分 / 3 条 R-S / deviates；严格 26.5 分 / 4 条 blocking；贴合稿 **123.5 分 / 0 条 R-S / aligned**。
- 缓存探针 3 轮：总体 **81.8%**，执笔 81.3%，评审 82.2%，`systemIdentical=true`。
- 默认 Electron 冒烟 **6 通过 + 4 个真实模型 opt-in 跳过**；Chromium E2E **100 通过**。
- QA 矩阵：**15/15 流水线正确，11 归档 / 4 门控阻断**；覆盖 300–8000 字、流式与非流式、思考 off/low/high/max、两章连续。两章连续均归档（892 / 118.5、975 / 126）。
- 4 个阻断：300–500 字 R-W-14、2200–3200 low 分数 112、4800 非流式 R-C-02、8000 非流式 R-W-14；均有可行动原因，无静默截断或伪造归档。

### 26.4 已知内容门控

- 300–500 字微章本轮出现一次 R-W-14 边界门控。
- 2200–3200 流式/on/low 本轮 112 分，低于 120 门槛。
- 4800 字非流式/off 本轮被 R-C-02 连续性门控阻断，字数与结构已通过。

## 27. v0.1.58 v0.1.56 / v0.1.57 多维度深度回归（2026-12-14）

使用 OpenCode Go（`https://opencode.ai/inference/go/openai/v1`）与 `deepseek-v4.1-flash`（1,000,000 上下文 / 128,000 最大输出）。

### 27.1 修复

- 评审 15 维的 `R-W-14` 说明仍要求“至少 2 个场景”，与已取消的 PG-03/R-P-02 场景数强制冲突。现已改为“单场景章节不扣分，真实转场才用 `……`”；规则书计分表同步删除“场景数 <2 → −1.0”。
- 长章补写修复稿被 `max_tokens` 截断时，旧逻辑直接放弃；现在提高预算继续补完整。8000 字 off 场景从 4639 字提升到 **8283 字 / 124 分**。

### 27.2 Provider 矩阵

`check:providers` **27/27 通过**。

### 27.3 QA 矩阵

**9 归档 / 6 门控阻断**，15/15 流水线正确：

- 300–500 off：536 字，R-W-14；
- 600–800 off：1207 字，R-W-14；
- 600–800 low：821 / 113.5 归档；
- 900–1200 low：1225 / 116 归档；
- 900–1200 high：1170 / 125 归档；
- 1500–1800 off：1853 / 122.5 归档；
- 1500–1800 high：1629 / 124 归档；
- 2200–3200 low：3089 / 120 归档；
- 2200–3200 max：2085 / 131，R-S-07 / R-S-08；
- 3500–4000 low：3495 / 121.5 归档；
- 3500–4000 high：3492 / 127.5，R-C-06；
- 4800–5200 off：4666 / 120 归档；
- 4800–5200 high：4619 / 124.5 归档；
- 8000–9000 off：8283 / 124，R-P-05（字数已修复）；
- 两章连续：1037 / 107 归档，958 / 129 仅 R-S-08。

### 27.4 其他

- Vitest **934 / 103**；覆盖率语句 95.18% / 分支 88.90% / 函数 97.41% / 行 96.46%。
- Chromium E2E **100**；Electron **6 通过 + 4 个真实模型 opt-in 跳过**。
- 缓存探针 3 轮 **66.0%**（网关缓存命中率有波动，v0.1.57 同探针 81.8%），`systemIdentical=true`。
- 开书 41 秒，24 个实体，`missingFacts=[]`；P4 风格贴合稿 125.5 / 0 R-S / aligned。

## 28. v0.1.59 去 AI 味 / 反文青病（2026-12-14）

使用 OpenCode Go（`https://opencode.ai/inference/go/openai/v1`）与 `deepseek-v4.1-flash`（1,000,000 上下文 / 128,000 最大输出）。

### 28.1 提示词与人味体检

- 执笔、评审、章卡、蓝图 system 新增人味指南：AI 味十类症状、文青病八类症状、十条人味写法、四组对照改写、七条落笔自检。
- P4/P5 新增 `human_texture_audit`：翻译腔结构、AI/文青套话、空泛大词、比喻密度、句长变异系数、对白毛边、解释性总结、叙述层破折号与连续“了”结尾；明确只作参考，不是门控结论。
- N-25 重写为“作者不得抢在人物前面表演”；新增 N-37 反 AI 腔、N-38 生活毛边（advisory）。
- R-L-13 从单词表改为完整结构模式；R-W-10 增加 R-L-03/07/13 人味扣分，并改为跟随风格包句长目标。
- 修复 P3 初稿误带修订任务书、P5 把 advisory 当必须修复、R-W-10 句长一刀切、R-L-08 只看开头 5 句等流水线缺陷。

### 28.2 人味探针

| 场景 | 字数 / 分数 | 翻译腔 | AI 套话 | 空泛大词 | 句长 CV | 对话占比 / 短对白 |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 冷硬悬疑 1500–1800 流式/on/low | 1475 / 125.5 | 0 | 0 | 0 | 0.63 | 18.9% / 75.9% |
| 都市现实 1500–1800 非流式/on/high | 1872 / 118.5 | 0 | 0 | 0 | 0.65 | 23.3% / 78.3% |
| 甜宠言情 900–1200 流式/on/max | 1068 / 131 | 0 | 0 | 0 | 0.60 | 25.7% / 88.9% |

三章全部归档，均无翻译腔、AI 套话、空泛大词；句长变异系数 0.60–0.65（不是模板化等长句）；短对白占比 76%–89%（对话有停顿、短答与生活毛边）。正文可见具体编号差错、末班车时间、袖口气味、燃气欠费、零钱与搬面粉抵账、房租差额等生活摩擦，而非“命运/灵魂/时代”式总结。

### 28.3 15 场景 QA

| 场景 | 字数 / 分数 | 结果 |
| --- | --- | --- |
| 300–500 非流式/off | 514 / 124.5 | 归档 |
| 600–800 非流式/off | 797 / 116.5 | 归档 |
| 600–800 流式/on/low | 715 / 125 | 归档 |
| 900–1200 流式/on/low | 1197 / 130 | 归档 |
| 900–1200 非流式/on/high | 1260 / 129.5 | 归档 |
| 1500–1800 非流式/off | 1895 / 0 | GATED：R-W-14 |
| 1500–1800 流式/on/high | 1889 / 126.5 | 归档 |
| 2200–3200 流式/on/low | 2573 / 133.5 | 归档 |
| 2200–3200 流式/on/max | 2157 / 125.5 | GATED：R-S-01（严格模式） |
| 3500–4000 流式/on/low | 3599 / 127 | 归档 |
| 3500–4000 非流式/on/high | 3985 / 124.5 | 归档 |
| 4800–5200 非流式/off | 4813 / 129 | 归档 |
| 4800–5200 流式/on/high | 4543 / 124.5 | GATED：N-28（对话格式） |
| 8000–9000 非流式/off | 7901 / 121.5 | GATED：R-P-05 / N-02 / N-29（字数已达标） |
| 900–1200 两章连续 流式/on/low | 第 1 章 1198 / 120.5；第 2 章 1100 / 126.5 | 第 1 章归档；第 2 章 GATED：R-S-02 |

**15/15 流水线正确：10 个场景归档、4 个场景干净门控、1 个两章场景第 1 章归档 / 第 2 章 R-S-02 阻断。**

### 28.4 风格、缓存、开书

- P4 风格评审 `stream/on/high`：跑偏稿 **29.5 分 / deviates / 3 条带定位 R-S**；严格模式 **3 条 PG-14 blocking**；贴合稿 **121 分 / 0 R-S / aligned**。
- 缓存探针 3 轮 **72.8%**，`systemIdentical=true`。
- 开书 85 秒，21 个实体，`missingFacts=[]`（与 QA/风格/人味探针并行，耗时受并发影响）。
- Provider 矩阵 **27/27 通过**。
- Vitest **953 / 104**，覆盖率语句 95.25% / 分支 88.95% / 函数 97.47% / 行 96.53%；Chromium E2E **100**；Electron **6 通过 + 4 个真实模型 opt-in 跳过**。

## 29. v0.1.60 v0.1.59 多维度深度回归（2026-12-14）

使用 OpenCode Go（`https://opencode.ai/inference/go/openai/v1`）与 `deepseek-v4.1-flash`（1,000,000 上下文 / 128,000 最大输出）。

### 29.1 修复

- **PG-14 严格模式误杀**：`styleReview.verdict=aligned` 时 R-S issue 只保留 advisory；只有 deviates/缺失/unknown 才允许升级 blocking。标准 2200–3200 max 与两章连续第 2 章的误杀消失。
- **issue 正文/severity 矛盾**：正文写“覆盖率达标 / 不判 blocking / 仅记录核对结论”时，severity 降为 advisory。
- **多说话人对白同段**：执笔输出契约要求对话换人另起自然段；4800–5200 high 不再出现 N-28。

### 29.2 定向复测

| 场景 | v0.1.59 | v0.1.60 |
| --- | --- | --- |
| 标准 2200–3200 max | 2157 / 125.5，R-S-01 阻断 | **2918 / 122 归档** |
| 两章连续 | 第 2 章 1100 / 126.5，R-S-02 阻断 | **1231 / 122.5 + 1070 / 121，两章归档** |
| 8000–9000 off | 7901 / 121.5，R-P-05/N-02/N-29 | **7589 / 124.5 归档** |
| 4800–5200 high | 4543 / 124.5，N-28 | 5197 / 122.5，SEM-02（真实有窗/无窗矛盾） |
| 1500–1800 off | 1895 / 0，R-W-14 | 2037 / 0，R-W-14（真实超字数） |

### 29.3 15 场景全矩阵

| 场景 | 字数 / 分数 | 结果 |
| --- | --- | --- |
| 300–500 非流式/off | 622 / 0 | GATED：R-W-14 |
| 600–800 非流式/off | 1062 / 0 | GATED：R-W-14 |
| 600–800 流式/on/low | 757 / 118 | 归档 |
| 900–1200 流式/on/low | 1214 / 118 | 归档 |
| 900–1200 非流式/on/high | 1061 / 126.5 | 归档 |
| 1500–1800 非流式/off | 1920 / 0 | GATED：R-W-14 |
| 1500–1800 流式/on/high | 1562 / 124.5 | 归档 |
| 2200–3200 流式/on/low | 2091 / 115.5 | GATED：分数不足 + R-S-08 |
| 2200–3200 流式/on/max | 2918 / 122 | 归档 |
| 3500–4000 流式/on/low | 3399 / 126 | 归档 |
| 3500–4000 非流式/on/high | 3396 / 123 | 归档 |
| 4800–5200 非流式/off | 4647 / 121 | 归档 |
| 4800–5200 流式/on/high | 5197 / 122.5 | GATED：SEM-02（有窗/无窗矛盾） |
| 8000–9000 非流式/off | 7589 / 124.5 | 归档 |
| 900–1200 两章连续 流式/on/low | 1231 / 122.5；1070 / 121 | 两章归档 |

**15/15 流水线正确：10 个场景归档、5 个场景干净门控。** 没有静默截断或伪造归档。

### 29.4 人味、风格、缓存与开书

- 人味探针：冷硬悬疑 **1743 / 125**、都市现实 **1831 / 119** 归档；甜宠言情 1373 / 0 被 R-W-14 字数门控，但三章翻译腔 / AI 套话 / 空泛大词均为 0，句长 CV 0.64–0.66。
- P4 风格评审：跑偏稿 **28.5 / deviates / 3 条带定位 R-S**；严格模式 3 条 PG-14 blocking；贴合稿 **128 / 0 R-S / aligned**。
- 缓存探针 3 轮 **82.0%**，`systemIdentical=true`。
- 开书 **128 秒**，31 个实体，`missingFacts=[]`（与 QA/风格/人味探针并行，耗时受并发影响）。
- Provider 矩阵 **27/27 通过**。
- Vitest **956 / 104**，覆盖率语句 95.26% / 分支 88.96% / 函数 97.47% / 行 96.53%；Chromium E2E **100**；Electron **6 通过 + 4 个 opt-in 跳过**。

## 30. v0.1.61 v0.1.56–v0.1.60 五版组合回归（2026-12-14）

使用 OpenCode Go 与 `deepseek-v4.1-flash`（1,000,000 上下文 / 128,000 最大输出）。

### 30.1 修复

- **thinking off 字数修复空转**：初稿仍尊重关闭思考；字数/结构修复轮固定 `on/low`，JSON 修复仍 off。300–500 off 从 622 字门控变为 519 / 120 归档；600–800 off 从 1062 字门控变为 765 / 125.5 归档；1500–1800 off 从 1920 字门控变为 1697 / 117.5 归档。
- **平台合规放宽**：R-X-01/02 从 blocking 降为 advisory，R-X-03/06 仍 blocking；自伤词按上下文判断。规则包 1.1.1，blocking 26 / advisory 41。
- **2000–4999 超写修复**：修复轮从 4 提到 6，目标从 90% 收紧到 85%；标准 2200–3200 low 从 3979 字门控变为 2984 / 124 归档。
- 保留 v0.1.60 的严格风格门控、severity 一致性、对话分段修复。

### 30.2 15 场景全矩阵

| 场景 | 字数 / 分数 | 结果 |
| --- | --- | --- |
| 300–500 非流式/off | 512 / 112 | 归档 |
| 600–800 非流式/off | 788 / 127.5 | 归档 |
| 600–800 流式/on/low | 815 / 122 | 归档 |
| 900–1200 流式/on/low | 1256 / 121.5 | 归档 |
| 900–1200 非流式/on/high | 1245 / 119.5 | 归档 |
| 1500–1800 非流式/off | 1718 / 127.5 | 归档 |
| 1500–1800 流式/on/high | 1666 / 126.5 | 归档 |
| 2200–3200 流式/on/low | 2984 / 124 | 归档 |
| 2200–3200 流式/on/max | 3188 / 127.5 | 归档 |
| 3500–4000 流式/on/low | 3910 / 133.5 | 归档 |
| 3500–4000 非流式/on/high | 3633 / 122.5 | 归档 |
| 4800–5200 非流式/off | 4887 / 124.5 | 归档 |
| 4800–5200 流式/on/high | 5104 / 127 | 归档 |
| 8000–9000 非流式/off | 7865 / 128 | 归档 |
| 900–1200 两章连续 流式/on/low | 1124 / 128；1069 / 120.5 | 两章归档 |

**15/15 流水线正确，15 个场景全部归档，0 个门控阻断。** 最近 5 个版本里第一次全矩阵干净通过。

### 30.3 其他

- Provider 矩阵 **27/27**；P4 风格评审跑偏稿 26.5 / deviates / 4 条定位，严格 1 条 PG-14 blocking，贴合稿 111.5 / 0 R-S / aligned。
- 人味探针三章全部归档：冷硬悬疑 1504 / 124.5、都市现实 1848 / 122、甜宠言情 957 / 125.5；翻译腔 / AI 套话 / 空泛大词均为 0。
- 缓存探针 3 轮 **82.1%**，`systemIdentical=true`；开书 91 秒，21 个实体，`missingFacts=[]`。
- Vitest **957 / 104**，覆盖率语句 95.26% / 分支 88.98% / 函数 97.46% / 行 96.53%；Chromium E2E **100**；Electron **6 通过 + 4 个 opt-in 跳过**。

## 31. v0.1.62 导出/投稿/OpenCode 设置与全场景回归（2026-12-15）

使用 OpenCode Go（`https://opencode.ai/inference/go/openai/v1`）与 `deepseek-v4.1-flash`（1,000,000 上下文 / 128,000 最大输出）；密钥仅作为进程环境变量传入。

### 31.1 修复与测试范围

- 书架导出弹框改为直接展示 5 张格式选择卡（含 `.inkproject` 整包），不再使用会被 `overflow: hidden` 弹框裁切的 `n-select`；Chromium E2E 断言语义/功能与导出参数。
- 投稿包自动检测 R-X-06（SC-06 阻断）与 R-X-01/R-X-02（供编辑复核提示）；规则书 §9.4 与附录 B 文档同步。
- 设置页 OpenCode 接口族联动官方 Go Base URL（保留自定义网关与非 Go 路径），OpenCode Chat 展示并透传 `maxTokensField`。
- 设定集可选字段保护、物品 `missing`、禁止绕过归档事务进入 `done`、复制项目继承严格风格、修订标题归一化与 `.inkproject` 排除 `exports/` 均已补回归。
- Vitest **965 / 104**，覆盖率语句 95.32% / 分支 89.04% / 函数 97.42% / 行 96.60%；Chromium E2E **100**；Electron **6 通过 + 4 个 opt-in 跳过**。

### 31.2 Provider 矩阵与专项探针

- Provider 矩阵：OpenAI Chat / OpenAI Responses / Anthropic Messages × 流式/非流式 × 思考 off/low/high/max + 128K 输出探测，**27/27 通过**；关闭思考后 reasoning 与 reasoningTokens 均为 0，非流式只回放一次聚合正文增量。
- P4 风格评审 `stream/on/high`：跑偏稿 **26.5 分 / deviates / 4 条带定位 R-S**；严格模式 **31.5 分 / 1 条 PG-14 blocking（R-S-04）**；贴合稿 **120 分 / 0 R-S / aligned / gatePass=true**。
- 缓存探针 3 轮 **73.2%**（drafter 82.5% / reviewer 66.6%），`systemIdentical=true`。
- 开书 `stream/on/max`：**80 秒**，3 张章卡 / 6 卷 / 23 个实体，2 份素材 1133 字 / 1048 tokens，`missingFacts=[]`。
- 人味探针三章全部归档：冷硬悬疑 1782 / 123、都市现实 1825 / 120、甜宠言情 1087 / 118.5；翻译腔 / AI 套话 / 空泛大词均为 0。

### 31.3 15 场景 QA

| 场景 | 字数 / 分数 | 结果 |
| --- | --- | --- |
| 300–500 非流式/off | 395 / 107.5 | GATED：分数不足 + R-P-05 |
| 600–800 非流式/off | 824 / 108.5 | GATED：R-C-06 / R-P-05 / N-02 / N-20 |
| 600–800 流式/on/low（严格） | 702 / 118.5 | GATED：R-L-12 |
| 900–1200 流式/on/low | 930 / 127.5 | 归档 |
| 900–1200 非流式/on/high | 888 / 127 | 归档 |
| 1500–1800 非流式/off | 1552 / 128.5 | 归档 |
| 1500–1800 流式/on/high（严格） | 1688 / 123.5 | 归档 |
| 2200–3200 流式/on/low（严格） | 2351 / 129.5 | 归档 |
| 2200–3200 流式/on/max（严格） | 2479 / 124 | 归档 |
| 3500–4000 流式/on/low | 3361 / 127.5 | 归档 |
| 3500–4000 非流式/on/high | 3953 / 121 | 归档 |
| 4800–5200 非流式/off | 4804 / 117 | 归档 |
| 4800–5200 流式/on/high | 4805 / 126.5 | GATED：N-28（对话格式） |
| 8000–9000 非流式/off | 7891 / 123.5 | 归档 |
| 900–1200 两章连续 流式/on/low（严格） | 第 1 章 1245 / 127.75；第 2 章 1196 / 124.5 | 两章归档 |

**15/15 流水线正确：11 归档 / 4 门控阻断；0 个流水线故障。** 所有门控阻断均有可行动原因，无静默失败或伪造归档。

## 32. v0.1.63 规则包断言、对账与预算边界回归（2026-12-15）

使用 OpenCode Go（`https://opencode.ai/inference/go/openai/v1`）与 `deepseek-v4.1-flash`（1,000,000 上下文 / 128,000 最大输出）；密钥仅作为进程环境变量传入。

### 32.1 Provider 矩阵与专项探针

- Provider 矩阵：OpenAI Chat / OpenAI Responses / Anthropic Messages × 流式/非流式 × 思考 off/low/high/max + 128K 输出探测，**27/27 通过**（首轮 1 次 IPv6 连接超时后复跑全绿）；关闭思考后 reasoning 与 reasoningTokens 均为 0，非流式只回放一次聚合正文增量。
- P4 风格评审 `stream/on/high`：跑偏稿 **30.5 分 / deviates / 3 条带定位 R-S**；严格模式 **3 条 PG-14 blocking（R-S-01/02/04）**；贴合稿 **121.5 分 / 0 R-S / aligned / gatePass=true**；`promptHasGuidance` 与 `promptHasReferenceMetrics` 均为 true。
- 缓存探针 3 轮 **73.2%**（drafter 82.5% / reviewer 66.6%），`systemIdentical=true`。
- 开书 `stream/on/max`（无素材）：**177 秒**，3 张章卡 / 6 卷 / 30 个实体，`missingFacts=[]`；开书带 2 份作者素材：**162 秒**，3 张章卡（各 5 拍）/ 6 卷 / 22 个实体，素材 1133 字 / 1048 tokens，`missingFacts=[]`（已核对「第十盏灯 / 鲸油 / 沈雾舟」）。
- 人味探针三项人味指标均为 0：
  - 冷硬悬疑 `1500–1800 stream/on/low`：**1645 字 / 128.5 分 / 归档**，句长 CV 0.50，对话 11.0%；
  - 都市现实 `1500–1800 non-stream/on/high`：**1545 字 / 126.5 分**，句长 CV 0.68，对话 11.7%，因模型输出触发 N-28 对话格式门控而 `paused`（人味体检无严重风险）；
  - 甜宠言情 `900–1200 stream/on/max`：**1080 字 / 125.5 分 / 归档**，句长 CV 0.67，对话 21.5%。

### 32.2 15 场景 QA 矩阵

| 场景 | 字数 / 分数 | 结果 |
| --- | --- | --- |
| 300–500 非流式/off | 505 / 112 | 归档 |
| 600–800 非流式/off | 664 / 109.5 | GATED：INK_SCORE_BELOW_THRESHOLD + R-P-05 |
| 600–800 流式/on/low（严格） | 710 / 122.5 | 归档 |
| 900–1200 流式/on/low | 1159 / 118.5 | 归档 |
| 900–1200 非流式/on/high | 974 / 120 | 归档 |
| 1500–1800 非流式/off | 1564 / 125.5 | GATED：R-C-11 |
| 1500–1800 流式/on/high（严格） | 0 / 0 | GATED：P8 摘要卡缺字段「钩子」 |
| 2200–3200 流式/on/low（严格） | 2086 / 129 | 归档 |
| 2200–3200 流式/on/max（严格） | 2534 / 126 | 归档 |
| 3500–4000 流式/on/low | 3488 / 134 | 归档 |
| 3500–4000 非流式/on/high | 3458 / 124 | 归档 |
| 4800–5200 非流式/off | 4552 / 122.5 | 归档 |
| 4800–5200 流式/on/high | 4562 / 125 | 归档 |
| 8000–9000 非流式/off | 8346 / 126 | GATED：R-C-06 ×2 |
| 900–1200 两章连续 流式/on/low（严格） | 第 1 章 1251 / 121 | GATED：SEM-02（第 2 章未开始） |

**15/15 流水线正确：10 归档 / 5 个可行动阻断或暂停，0 个静默失败或伪造归档。** 自动修订轮次 `INKCUBE_QA_REVISE_ROUNDS=0`，所有场景只跑首轮；脚本账面成本约 433 分（约 ¥4.33），实际账单以供应商为准。`medium-1500-high-stream` 的暂停原因是模型 P8 摘要卡缺少「钩子」字段，属于可行动的结构化输出失败，没有归档或掩盖。

### 32.3 测试与边界

- Vitest **974 / 105**，覆盖率语句 95.27% / 分支 88.84% / 函数 97.38% / 行 96.57%；Chromium E2E **100**；Electron **6 通过 + 4 个 opt-in 跳过**。
- 真实 Electron opt-in：`opencode/chat/stream/on/low` 单章回归通过，811 字 / 126 分，P0–P9 全通过并归档，成本 14 分，耗时约 5.4 分钟。
- 本次真实链路回归同时验证：投稿包 SC-09 与 `detectAll` 同口径、结构化对账差异、轨迹回放预算硬闸与导出项目锁不改变既有生成流水线与归档口径。

## 33. v0.1.64 去 AI 味调研落地与全场景回归（2026-12-16）

使用 OpenCode Go（`https://opencode.ai/inference/go/openai/v1`）与 `deepseek-v4.1-flash`（1,000,000 上下文 / 128,000 最大输出）；密钥仅作为进程环境变量传入。

### 33.1 Provider 矩阵与专项探针

- Provider 矩阵：OpenAI Chat / OpenAI Responses / Anthropic Messages × 流式/非流式 × 思考 off/low/high/max + 128K 输出探测，**27/27 通过**；非流式均只回放 1 次聚合正文增量，关闭思考后 reasoning 与 reasoningTokens 均为 0（上游 OpenCode 在部分接口/family 下忽略 low 思考参数的既有行为保持不变）。
- P4 风格评审 `stream/on/high`：跑偏稿 **36.5 分 / deviates / 4 条带定位 R-S**；严格模式 **31.5 分 / 3 条 PG-14 blocking（R-S-01/02/04）**；贴合稿 **121 分 / 0 R-S / aligned / gatePass=true**；`promptHasGuidance` 与 `promptHasReferenceMetrics` 均为 true。
- 缓存探针 3 轮 **82.2%**（drafter 82.4% / reviewer 82.1%），`systemIdentical=true`。
- 定点去 AI 味精修探针 `pnpm check:polish`（AI 味浓稿 → humanizer 逐字 search/replace → 应用写入 revision）**3/3 通过**：

| 场景 | 修改数 | 套话 | 翻译腔 | 上帝视角 | 弱化副词（/千字） | 空泛大词（/千字） | 事实缺失 | 应用 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| `stream/on/low` | 7 | 21→2 | 4→0 | 3→0 | 10.4→0.0 | 8.3→0.0 | 0 | 通过 |
| `non-stream/on/high` | 7 | 21→2 | 4→0 | 3→0 | 10.4→0.0 | 8.3→0.0 | 0 | 通过 |
| `non-stream/off` | 9 | 21→2 | 4→0 | 3→0 | 10.4→0.0 | 8.3→0.0 | 0 | 通过 |

- 人味探针 `pnpm check:human`（4 场景，覆盖流式/非流式、思考开/关与 low/high/max）全部无严重风险信号：

| 场景 | 字数 / 分数 | 状态 | 翻译腔 | AI 套话 | 空泛大词（/千字） | 弱化副词（/千字） | 上帝视角 | 句长 CV | 对话占比 |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 冷硬悬疑 1500–1800 流式/on/low | 1460 / 130.75 | 归档 | 0 | 0 | 0.0 | 0.7 | 0 | 0.48 | 7.3% |
| 都市现实 1500–1800 非流式/on/high | 1692 / 122.5 | 归档 | 0 | 0 | 0.0 | 0.0 | 0 | 0.62 | 25.1% |
| 甜宠言情 900–1200 流式/on/max | 1144 / 130.5 | paused（R-C-07） | 0 | 0 | 0.0 | 0.0 | 0 | 0.52 | 27.7% |
| 冷硬悬疑 900–1200 非流式/off | 1146 / 127.5 | 归档 | 0 | 0 | 0.0 | 0.0 | 0 | 0.70 | 34.6% |

短句占比分别为 5.2% / 10.9% / 10.3% / 14.3%，最长连续短句 ≤1；甜宠言情因模型输出触发真实 `R-C-07` 门控暂停，非人味风险，未伪造归档。

- 开书 `stream/on/max`（无素材）：**186 秒**，3 张章卡（各 5 拍）/ 6 卷 / 24 个实体，`missingFacts=[]`。
- 开书 `stream/on/max`（带 2 份作者素材 `world-setting.md` / `outline.md`）：**198 秒**，3 张章卡（各 5 拍）/ 6 卷 / 27 个实体，素材 1133 字 / 1048 tokens，`missingFacts=[]`（已核对「第十盏灯 / 鲸油 / 沈雾舟」）。

### 33.2 15 场景 QA 矩阵

| 场景 | 字数 / 分数 | 结果 |
| --- | --- | --- |
| 300–500 非流式/off | 446 / 115.5 | GATED：N-02 |
| 600–800 非流式/off | 774 / 120.5 | GATED：R-P-05 |
| 600–800 流式/on/low（严格） | 695 / 118.5 | 归档 |
| 900–1200 流式/on/low | 1000 / 125.5 | 归档 |
| 900–1200 非流式/on/high | 1073 / 138 | 归档 |
| 1500–1800 非流式/off | 1638 / 128.5 | GATED：R-C-11 |
| 1500–1800 流式/on/high（严格） | 1773 / 127.5 | 归档 |
| 2200–3200 流式/on/low（严格） | 2429 / 118 | GATED：INK_SCORE_BELOW_THRESHOLD |
| 2200–3200 流式/on/max（严格） | 2455 / 139 | 归档 |
| 3500–4000 流式/on/low | 3487 / 127.5 | GATED：SEM-02 |
| 3500–4000 非流式/on/high | 3320 / 127.5 | 归档 |
| 4800–5200 非流式/off | 4616 / 129 | 归档 |
| 4800–5200 流式/on/high | 4617 / 135.5 | 归档 |
| 8000–9000 非流式/off | 7500 / 0 | GATED：R-W-14 |
| 900–1200 两章连续 流式/on/low（严格） | 第 1 章 1191 / 124.5；第 2 章 1050 / 128.5 | 两章归档 |

**15/15 流水线正确：9 归档 / 6 个可行动门控阻断，0 个流水线故障或静默失败。** 本次 `INKCUBE_QA_REVISE_ROUNDS=0`，仅测首轮；脚本账面成本约 **497 分（约 ¥4.97）**，脚本累计耗时约 104.9 分钟。阻断原因分别是 N-02 角色知识边界、R-P-05 节拍覆盖、R-C-11 未登记核心实体、分数 118 低于门槛 120、SEM-02 空间矛盾与 R-W-14 长章字数不足；没有放行或伪造归档。

### 33.3 测试与边界

- Vitest **991 / 106**，覆盖率语句 95.37% / 分支 88.99% / 函数 97.50% / 行 96.66%；Chromium E2E **101**；Electron **6 通过 + 4 个 opt-in 跳过**（获得干净 test-results 后复跑）。
- 真实 Electron opt-in：`opencode/chat/stream/on/low` 单章回归通过，1010 字 / 122.5 分，P0–P9 全通过并归档，成本 15 分，耗时约 6.1 分钟；P4 给出 1 条带定位 N-37 advisory（未阻断归档）。
- 人味体检 2.0 与定点精修全部保持参考/建议语义：不改变 67 码、15 门控、15 维 150 分与规则包 `1.1.1`；真实模型回归同时验证“不编造原文没有的事实/道具”的 preservation-first 约束。

## 34. v0.1.65 定点去 AI 味精修深度加固与全场景回归（2026-12-16）

使用 OpenCode Go（`https://opencode.ai/inference/go/openai/v1`）与 `deepseek-v4.1-flash`（1,000,000 上下文 / 128,000 最大输出）；密钥仅作为进程环境变量传入。

### 34.1 Provider 矩阵与专项探针

- Provider 矩阵：OpenAI Chat / OpenAI Responses / Anthropic Messages × 流式/非流式 × 思考 off/low/high/max + 128K 输出探测，**27/27 通过**。
- P4 风格评审 `stream/on/high`：跑偏稿 **29.5 分 / deviates**；严格模式 **30.5 分 / 4 条 R-S-01~04（PG-14 blocking）**；贴合稿 **121.5 分 / aligned / gatePass=true**；`promptHasGuidance` 与 `promptHasReferenceMetrics` 均为 true。
- 缓存探针 3 轮 **81.1%**（drafter 80.4% / reviewer 81.6%），`systemIdentical=true`。
- 开书 `stream/on/max`（无素材）：**170 秒**，3 张章卡（各 5 拍）/ 6 卷 / 27 个实体，`missingFacts=[]`。
- 开书 `stream/on/max`（带 2 份作者素材 `world-setting.md` / `outline.md`）：**239 秒**，3 张章卡（各 5 拍）/ 6 卷 / 27 个实体，素材 1133 字 / 1048 tokens，`missingFacts=[]`（核对「第十盏灯 / 鲸油 / 沈雾舟」）。
- 定点去 AI 味精修探针 `pnpm check:polish` 扩至 **5 场景**并 **5/5 通过**：

| 场景 | 修改数 / 拒绝 | 套话 | 翻译腔 | 上帝视角 | 弱化副词（/千字） | 空泛大词（/千字） | 事实缺失 | 应用 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| `stream/on/low` | 6 / 2（删 `0713`、空条目） | 21→8 | 4→0 | 3→2 | 10.4→0.0 | 8.3→5.8 | 0 | 通过 |
| `non-stream/on/high` | 7 / 1（空条目） | 21→5 | 4→3 | 3→0 | 10.4→0.0 | 8.3→0.0 | 0 | 通过 |
| `stream/on/max` | 7 / 1（空条目） | 21→6 | 4→0 | 3→0 | 10.4→0.0 | 8.3→6.1 | 0 | 通过 |
| `stream/off` | 7 / 0 | 21→3 | 4→0 | 3→0 | 10.4→0.0 | 8.3→0.0 | 0 | 通过 |
| `non-stream/off` | 9 / 1（空条目） | 21→5 | 4→0 | 3→0 | 10.4→0.0 | 8.3→7.0 | 0 | 通过 |

`stream/on/low` 中模型确实提出删除唯一编号 `0713`，被确定性事实守卫拒绝（`rejectedReasons` 记录 `修改删除了不可丢失的数字/编号：0713`），最终正文无事实缺失；其余空条目被“修改前/后文本不能为空”拒绝。

- 人味探针 `pnpm check:human`（4 场景）全部 `severe=false`、`failures=[]`，无严重人味风险信号：

| 场景 | 字数 / 分数 | 状态 | 翻译腔 | AI 套话 | 空泛大词（/千字） | 弱化副词（/千字） | 上帝视角 | 短句占比 / 连续短句 | 句长 CV | 对话占比 |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | --- | ---: | ---: |
| 冷硬悬疑 1500–1800 流式/on/low | 1686 / 124.5 | 归档 | 0 | 0 | 0.0 | 0.6 | 0 | 19.7% / 2 | 0.71 | 20.7% |
| 都市现实 1500–1800 非流式/on/high | 0 / 0 | paused（P8 摘要卡缺字段「下章接口」） | 0 | 0 | 0.0 | 0.0 | 0 | 0% / 0 | 0.68 | 28.5% |
| 甜宠言情 900–1200 流式/on/max | 1103 / 127 | paused（N-02 知识边界） | 0 | 0 | 0.0 | 0.0 | 0 | 25.6% / 2 | 0.66 | 30.7% |
| 冷硬悬疑 900–1200 非流式/off | 1194 / 126.5 | 归档 | 0 | 0 | 0.0 | 0.0 | 0 | 14.6% / 2 | 0.73 | 16.1% |

都市现实场景已生成正文与 P4 评审，但 P8 摘要卡缺字段触发可行动暂停（夜航记录 0 字/0 分），未伪造归档；甜宠言情触发真实 N-02 角色知识边界阻塞。两者均为流水线/门控结果，不是人味体检严重风险。

### 34.2 15 场景 QA 矩阵

| 场景 | 字数 / 分数 | 结果 |
| --- | --- | --- |
| 300–500 非流式/off | 426 / 113.5 | 归档 |
| 600–800 非流式/off | 840 / 118 | 归档 |
| 600–800 流式/on/low（严格） | 726 / 118.5 | 归档 |
| 900–1200 流式/on/low | 999 / 128 | GATED：R-C-07 |
| 900–1200 非流式/on/high | 1150 / 127 | GATED：R-C-05 |
| 1500–1800 非流式/off | 1594 / 122.5 | 归档 |
| 1500–1800 流式/on/high（严格） | 1636 / 134.5 | 归档 |
| 2200–3200 流式/on/low（严格） | 2543 / 129.5 | 归档 |
| 2200–3200 流式/on/max（严格） | 2388 / 131.5 | 归档 |
| 3500–4000 流式/on/low | 3523 / 118.5 | GATED：N-04、N-20 |
| 3500–4000 非流式/on/high | 3230 / 0 | GATED：R-W-14（未进入 P4） |
| 4800–5200 非流式/off | 4693 / 121.5 | GATED：R-C-06、N-02 |
| 4800–5200 流式/on/high | 5088 / 129.5 | 归档 |
| 8000–9000 非流式/off | 7644 / 120 | 归档 |
| 900–1200 两章连续 流式/on/low（严格） | 第 1 章 1236 / 124；第 2 章 1029 / 119.5 | 两章归档 |

**15/15 流水线正确：10 归档 / 5 个可行动门控阻断，0 个流水线故障或静默失败。** 本次 `INKCUBE_QA_REVISE_ROUNDS=0`，仅测首轮；脚本账面成本约 **470 分（约 ¥4.70）**，15 场景累计耗时约 **77.8 分钟**。阻断原因分别是 R-C-07 物品状态、R-C-05 连续性、N-04/N-20 叙事规则、R-W-14 字数不足未进入 P4、R-C-06 时间线与 N-02 角色知识边界；没有放行或伪造归档。

### 34.3 测试与边界

- Vitest **996 / 106**，覆盖率语句 95.39% / 分支 89.06% / 函数 97.45% / 行 96.67%；Chromium E2E **101**；Electron **7 通过 + 4 个真实模型 opt-in 跳过**（新增本地兼容模型去 AI 味精修 IPC 主链回归）。
- 真实 Electron opt-in：`opencode/chat/stream/on/low` 单章回归在最终构建上通过，**760 字 / 131.5 分**，P0–P9 全通过并归档，成本 **13 分**，耗时约 3.5 分钟，无 blocking、P4 issues 为空。
- 定点精修确定性守卫在真实 `check:polish` 中拦截了删除 `0713` 的模型提议；规则包、67 码、15 门控、15 维 150 分与 `1.1.1` 全程未变。

## 35. v0.1.66 应用更新中心与真实模型回归（2026-12-16）

v0.1.66 不新增模型调用路径，重点验证应用检查/更新中心与 Release 描述安全渲染，并复跑真实付费模型全矩阵。使用 OpenCode Go（`https://opencode.ai/inference/go/openai/v1`）与 `deepseek-v4.1-flash`（1,000,000 上下文 / 128,000 最大输出）；密钥仅作为进程环境变量传入。

### 35.1 更新中心与 Release 描述

- 真实 GitHub Releases API 校验：发布前 `GET /repos/ThzxxArt/InkCube/releases/latest` 返回 **v0.1.65**（9 个发布资产、正文 7209 字符）；`parseReleasePayload()` 解析成功，`renderReleaseNotes()` 输出 19129 字符受控 HTML（3 张表格、16 个标题、无未转义 `<script>`）。
- 真实 Electron 更新中心主链（`tests/electron/update.spec.ts`）：通过 `INKCUBE_UPDATE_FEED_URL` 指向本机 HTTP Release feed，点击“检查更新”后打开更新中心并渲染 Release 标题/引用/表格/代码块/任务项，原始 `<script>` 文本被转义且不执行；替换 `dialog.showMessageBox` 断言更新流程 **0 次原生弹框调用**；非法 `installUpdate` 参数被 IPC 校验拒绝；1024×900 视口下弹框左右安全边距 ≥16px、宽度 ≤960px、无横向溢出。
- E2E 更新中心交互：4 项功能回归（Release 描述富文本/XSS/链接拦截、下载进度 43%/速度/下载完成/忙碌时禁用立即重启与安装调用、不支持平台说明与手动下载、主进程事件全局打开弹框）+ 2 张视觉基线（更新中心弹框、设置页应用更新面板）。
- 测试规模：Vitest **1006 / 107**，覆盖率语句 95.39% / 分支 89.06% / 函数 97.45% / 行 96.67%；Chromium E2E **107**（72 交互 + 14 验收 + 4 更新中心 + 17 视觉基线）；Electron **8 通过 + 4 个真实模型 opt-in 跳过**。

### 35.2 Provider 矩阵与专项探针

- Provider 矩阵：OpenAI Chat / OpenAI Responses / Anthropic Messages × 流式/非流式 × 思考 off/low/high/max + 128K 输出探测，**27/27 通过**。
- P4 风格评审 `stream/on/high`：跑偏稿 **31.5 分 / deviates**；严格模式 **30.5 分 / 2 条 R-S-01/02（PG-14 blocking）**；贴合稿 **126.5 分 / aligned / gatePass=true**；`promptHasGuidance` 与 `promptHasReferenceMetrics` 均为 true。
- 缓存探针 3 轮 **81.8%**（drafter 82.2% / reviewer 81.6%），`systemIdentical=true`。
- 开书 `stream/on/max`（无素材）：**113 秒**，3 张章卡（各 5 拍）/ 6 卷 / 27 个实体，`missingFacts=[]`。
- 开书 `stream/on/max`（带 2 份作者素材 `world-setting.md` / `outline.md`）：**608 秒**，3 张章卡（各 5 拍）/ 6 卷 / 27 个实体，素材 1133 字 / 1048 tokens，`missingFacts=[]`（核对「第十盏灯 / 鲸油 / 沈雾舟」）。
- 定点去 AI 味精修探针 `pnpm check:polish` **5/5 通过**：

| 场景 | 修改数 / 拒绝 | 套话 | 翻译腔 | 上帝视角 | 弱化副词（/千字） | 空泛大词（/千字） | 事实缺失 | 应用 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| `stream/on/low` | 5 / 0 | 21→3 | 4→0 | 3→0 | 10.4→0.0 | 8.3→0.0 | 0 | 通过 |
| `non-stream/on/high` | 7 / 0 | 21→2 | 4→0 | 3→0 | 10.4→0.0 | 8.3→0.0 | 0 | 通过 |
| `stream/on/max` | 7 / 0 | 21→3 | 4→0 | 3→0 | 10.4→0.0 | 8.3→0.0 | 0 | 通过 |
| `stream/off` | 9 / 1（空条目） | 21→5 | 4→0 | 3→0 | 10.4→0.0 | 8.3→6.8 | 0 | 通过 |
| `non-stream/off` | 7 / 0 | 21→4 | 4→0 | 3→0 | 10.4→0.0 | 8.3→0.0 | 0 | 通过 |

- 人味探针 `pnpm check:human`（4 场景）：

4 场景全部 `severe=false`、`failures=[]`，无严重人味风险信号并全部归档：

| 场景 | 字数 / 分数 | 状态 | 翻译腔 | AI 套话 | 空泛大词（/千字） | 弱化副词（/千字） | 上帝视角 | 短句占比 / 连续短句 | 句长 CV | 对话占比 |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | --- | ---: | ---: |
| 冷硬悬疑 1500–1800 流式/on/low | 1810 / 119 | 归档 | 0 | 0 | 0.0 | 0.0 | 0 | 10.0% / 3 | 0.52 | 12.4% |
| 都市现实 1500–1800 非流式/on/high | 1771 / 126 | 归档 | 0 | 0 | 0.0 | 0.0 | 0 | 22.7% / 3 | 0.66 | 36.4% |
| 甜宠言情 900–1200 流式/on/max | 1037 / 126.5 | 归档 | 0 | 0 | 0.0 | 0.0 | 0 | 9.1% / 1 | 0.58 | 21.4% |
| 冷硬悬疑 900–1200 非流式/off | 902 / 118 | 归档 | 0 | 0 | 0.0 | 0.0 | 0 | 16.7% / 2 | 0.57 | 12.3% |

### 35.3 15 场景 QA 矩阵

| 场景 | 字数 / 分数 | 结果 |
| --- | --- | --- |
| 300–500 非流式/off | 489 / 102.5 | GATED：INK_SCORE_BELOW_THRESHOLD、R-P-01 |
| 600–800 非流式/off | 765 / 120.5 | 归档 |
| 600–800 流式/on/low（严格） | 827 / 119 | 归档 |
| 900–1200 流式/on/low | 1135 / 128 | 归档 |
| 900–1200 非流式/on/high | 902 / 130 | 归档 |
| 1500–1800 非流式/off | 1546 / 115.5 | GATED：R-C-05、R-P-05、N-02 |
| 1500–1800 流式/on/high（严格） | 1675 / 131.5 | 归档 |
| 2200–3200 流式/on/low（严格） | 2076 / 126 | 归档 |
| 2200–3200 流式/on/max（严格） | 2511 / 130.5 | 归档 |
| 3500–4000 流式/on/low | 3355 / 129.5 | 归档 |
| 3500–4000 非流式/on/high | 3943 / 125 | 归档 |
| 4800–5200 非流式/off | 4881 / 125 | 归档 |
| 4800–5200 流式/on/high | 4906 / 127.5 | 归档 |
| 8000–9000 非流式/off | 7403 / 0 | GATED：R-W-14（未进入 P4） |
| 900–1200 两章连续 流式/on/low（严格） | 第 1 章 1162 / 120；第 2 章 1032 / 127 | 两章归档 |

**15/15 流水线正确：12 归档 / 3 个可行动门控阻断，0 个流水线故障或静默失败。** 本次 `INKCUBE_QA_REVISE_ROUNDS=0`，仅测首轮；脚本账面成本约 **540 分（约 ¥5.40）**，15 场景累计耗时约 **82.7 分钟**。阻断原因分别是 PG-07 分数门控 + R-P-01、R-C-05/R-P-05/N-02、R-W-14 长章字数不足未进入 P4；没有放行或伪造归档。

### 35.4 真实 Electron opt-in

- `opencode/chat/stream/on/low` 单章回归通过：**936 字 / 118.5 分**，P0–P9 全通过并归档，成本 **12 分**，耗时约 **3.3 分钟**，无 blocking；P4 给出 2 条 advisory（R-P-05 节拍覆盖提醒、R-P-10 情绪曲线偏平），未阻断归档。
- 规则包、67 码、15 门控、15 维 150 分与 `1.1.1` 全程未变；更新中心不涉及模型调用与数据库迁移。

## 36. v0.1.67 阶段守卫、账本 delta 解析与真实模型回归（2026-12-17）

v0.1.67 不新增模型调用路径，重点修复 P7 账本 delta 解析期校验与 P5 修订后阶段绕过，并复跑真实付费模型矩阵与专项探针。使用 OpenCode Go（`https://opencode.ai/inference/go/openai/v1`）与 `deepseek-v4.1-flash`（1,000,000 上下文 / 128,000 最大输出）；密钥仅作为进程环境变量传入，不写入仓库、文档、日志或截图。

### 36.1 阶段守卫与账本解析修复

- 新增共享 `packages/engine/src/ledger-delta.ts`：`timeline.add` 必须含非空 `storyTime`（兼容 `story_time` 别名）与 `summary`；七类 op 必填字段/枚举与未知 op 在解析期校验，夜航与人工 P7 同步经 `parseWithRepair()` 做一次定向修复，二次仍非法不写账本、不推进阶段。
- `WorkspaceService.assertReviewFreshAndPassing()` / `assertP7Passed()` / `assertP8Finalized()` / `assertStageAdvanceAllowed()` 统一要求 P4 评审非空 `subjectHash` 绑定当前正文、P4/P5 门控通过、P6 检查、P7 delta 与门控、P8 final 与门控；`transitionStage` / `submitStage` / `check/semanticCheck` / `syncLedger` / `finalize` / `archiveChapter` 全部复用。
- 稿件台与指挥台在 P5 阶段高亮“评审 P4”并提示先重新评审 P4，禁用不满足前置的 P6/P7/P8 按钮；指挥台隐藏可绕过的“转到 P6/P7/…”按钮并显示 P5 回归提示；E2E 与单元测试覆盖修复回归。

### 36.2 Provider 矩阵与专项探针

- Provider 矩阵：OpenAI Chat / OpenAI Responses / Anthropic Messages × 流式/非流式 × 思考 off/low/high/max + 128K 输出探测，**27/27 通过**。
- P4 风格评审 `stream/on/max`：跑偏稿 **30.5 分 / deviates / 4 条定位 R-S**；严格模式 **28.5 分 / 3 条 R-S-01/02/04（PG-14 blocking）**；贴合稿 **117 分 / aligned / 0 条 R-S / gatePass=true**；`promptHasGuidance` 与 `promptHasReferenceMetrics` 均为 true。
- 缓存探针 3 轮 **82.3%**（drafter 82.2% / reviewer 82.3%），`systemIdentical=true`。
- 开书 `stream/on/max`（无素材）：**156 秒**，3 张章卡（各 5 拍）/ 6 卷 / 29 个实体，成本 2 分，`missingFacts=[]`。
- 开书 `stream/on/max`（带 2 份作者素材 `world-setting.md` / `outline.md`）：**182 秒**，3 张章卡（各 5 拍）/ 6 卷 / 26 个实体，素材 2 份 / 1133 字 / 1048 tokens，`missingFacts=[]`（已核对「第十盏灯 / 鲸油 / 沈雾舟」），成本 2 分。
- 定点去 AI 味精修探针 `pnpm check:polish` **5/5 通过**：

| 场景 | 修改数 / 拒绝 | 套话 | 翻译腔 | 上帝视角 | 弱化副词（/千字） | 空泛大词（/千字） | 事实缺失 | 应用 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| `stream/on/low` | 6 / 0 | 21→2 | 4→0 | 3→0 | 10.4→0.0 | 8.3→0.0 | 0 | 通过 |
| `non-stream/on/high` | 7 / 0 | 21→1 | 4→0 | 3→0 | 10.4→0.0 | 8.3→0.0 | 0 | 通过 |
| `stream/on/max` | 10 / 0 | 21→1 | 4→0 | 3→0 | 10.4→0.0 | 8.3→0.0 | 0 | 通过 |
| `stream/off` | 7 / 0 | 21→3 | 4→0 | 3→0 | 10.4→0.0 | 8.3→0.0 | 0 | 通过 |
| `non-stream/off` | 7 / 0 | 21→2 | 4→0 | 3→0 | 10.4→0.0 | 8.3→0.0 | 0 | 通过 |

- 人味探针 `pnpm check:human`（4 场景）全部 `severe=false`、`failures=[]`，无严重人味风险信号；**2 归档 / 2 因真实门控暂停**：

| 场景 | 字数 / 分数 | 状态 | 翻译腔 | AI 套话 | 空泛大词（/千字） | 弱化副词（/千字） | 上帝视角 | 短句占比 / 连续短句 | 句长 CV | 对话占比 |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | --- | ---: | ---: |
| 冷硬悬疑 1500–1800 流式/on/low | 1728 / 125 | 归档 | 0 | 0 | 0.0 | 0.0 | 0 | 13.8% / 2 | 0.69 | 10.9% |
| 都市现实 1500–1800 非流式/on/high | 1599 / 0 | paused（R-X-03，未进入 P4） | 0 | 0 | 0.0 | 0.0 | 0 | 4.3% / 1 | 0.58 | 23.4% |
| 甜宠言情 900–1200 流式/on/max | 1215 / 125.5 | paused（SEM-02） | 0 | 0 | 0.0 | 0.0 | 0 | 5.0% / 1 | 0.51 | 27.2% |
| 冷硬悬疑 900–1200 非流式/off | 1181 / 122.5 | 归档 | 0 | 0 | 0.0 | 0.0 | 0 | 10.3% / 2 | 0.70 | 32.5% |

两个暂停场景均为模型正文触发真实门控（R-X-03 平台合规、SEM-02 空间矛盾），并非人味体检严重风险；未伪造归档。

### 36.3 15 场景 QA 矩阵

| 场景 | 字数 / 分数 | 结果 |
| --- | --- | --- |
| 300–500 非流式/off | 490 / 102.5 | GATED：INK_SCORE_BELOW_THRESHOLD、N-02 |
| 600–800 非流式/off | 673 / 104.5 | GATED：INK_SCORE_BELOW_THRESHOLD、R-P-05、N-02、N-21、N-18 |
| 600–800 流式/on/low（严格） | 588 / 126 | 归档 |
| 900–1200 流式/on/low | 1200 / 113.5 | 归档 |
| 900–1200 非流式/on/high | 1147 / 133.5 | GATED：N-02 |
| 1500–1800 非流式/off | 1580 / 121 | GATED：R-P-05 |
| 1500–1800 流式/on/high（严格） | 1603 / 119.5 | GATED：INK_SCORE_BELOW_THRESHOLD |
| 2200–3200 流式/on/low（严格） | 2202 / 115 | GATED：INK_SCORE_BELOW_THRESHOLD |
| 2200–3200 流式/on/max（严格） | 2182 / 139 | 归档 |
| 3500–4000 流式/on/low | 3536 / 126 | 归档 |
| 3500–4000 非流式/on/high | 3740 / 132.5 | GATED：N-20 |
| 4800–5200 非流式/off | 5068 / 121 | 归档 |
| 4800–5200 流式/on/high | 4752 / 128 | 归档 |
| 8000–9000 非流式/off | 8302 / 115 | GATED：R-C-06 |
| 900–1200 两章连续 流式/on/low（严格） | 第 1 章 1232 / 132；第 2 章 1061 / 127.5 | 两章归档 |

**15/15 流水线正确：7 归档 / 8 个可行动门控阻断，0 个流水线故障或伪造归档。** 本次 `INKCUBE_QA_REVISE_ROUNDS=0`，只跑首轮；脚本账面成本约 **451 分（约 ¥4.51）**，15 场景累计耗时约 **82.3 分钟**。阻断原因包括分数门槛（4 个场景）、N-02 角色知识边界、R-P-05 节拍覆盖、N-20 叙事规则、N-21/N-18 组合与 R-C-06 时间线；所有阻断均保留真实原因与产物。

### 36.4 测试与真实 Electron opt-in

- 测试规模：Vitest **1019 / 108**，覆盖率语句 95.47% / 分支 89.13% / 函数 97.47% / 行 96.75%；Chromium E2E **107**；Electron **8 通过 + 4 个真实模型 opt-in 跳过**。
- 真实 Electron opt-in：`opencode/chat/stream/on/low` 单章回归在最终构建上通过，**853 字 / 122.5 分**，P0–P9 全通过并归档，成本 **14 分**，耗时约 **3.9 分钟**，无 blocking，P4 issues 为空。
- 规则包、67 码、15 门控、15 维 150 分与 `1.1.1` 全程未变；无数据库迁移。

## 37. v0.1.68 更新中心 HTML Release Notes 兼容与真实模型回归（2026-12-17）

v0.1.68 不新增模型调用路径，修复 GitHub API 限流/不可达时 `electron-updater` 回退 `releases.atom` HTML 发布说明无法带样式渲染的问题，并复跑真实付费模型矩阵与专项探针。使用 OpenCode Go（`https://opencode.ai/inference/go/openai/v1`）与 `deepseek-v4.1-flash`（1,000,000 上下文 / 128,000 最大输出）；密钥仅作为进程环境变量传入，不写入仓库、文档、日志或截图。

### 37.1 更新中心与 HTML 安全渲染

- 根因：GitHub Releases API 在当前网络被限流（HTTP 403）后回退 `electron-updater`，其 `releases.atom` 的 `<content type="html">` 是 GitHub 渲染后的 HTML；旧渲染器按 Markdown 解析并转义，显示无格式文本。
- 新增 `apps/desktop/src/renderer/src/utils/release-notes-html.ts`：白名单字符串解析器，支持标题/引用/列表与任务项/表格对齐/代码块/行内格式/安全链接/图片说明；丢弃脚本/样式/iframe/svg 等内容标签、忽略事件与未知属性、实体解码后转义、拒绝 `javascript:`/`data:`、远端图片仅显示文字。`renderReleaseNotes()` 自动识别 Markdown/HTML；`releaseNotesExcerpt()` 提取 HTML 纯文本。
- 元数据：`parseReleasePayload()` 兼容 `body_html`；`notesFromUpdateInfo()` 保留 `electron-updater` HTML `releaseNotes`，数组场景以 `<h3>` 拼接版本标题。
- 真实 GitHub Atom 条目（v0.1.67，13,604 字符 HTML）输入渲染器后输出 22,878 字符受控 HTML：1 个 h1 / 6 个 h2 / 7 个 h3 / 3 张表格 27 行 / 143 个行内代码，原始转义 HTML 标签 0、`<script` 0；设置摘要为正常中文文本。
- 回归：`tests/renderer/release-notes.spec.ts`、`tests/desktop/updater.spec.ts`、`tests/e2e/update.spec.ts` 与 `tests/electron/update.spec.ts` 覆盖 HTML 渲染、实体、XSS/危险协议/远程图片过滤、设置摘要、本地 feed 真实 Electron 主链；Chromium E2E 全量 **108 通过**（2.1 分钟，含新增 HTML 发布说明交互回归）。

### 37.2 Provider 矩阵与专项探针

- Provider 矩阵：OpenAI Chat / OpenAI Responses / Anthropic Messages × 流式/非流式 × 思考 off/low/high/max + 128K 输出探测，**27/27 通过**。
- P4 风格评审 `stream/on/max`：跑偏稿 **36.5 分 / deviates / 4 条定位 R-S**；严格模式 **30.5 分 / 4 条 R-S-01~04（PG-14 blocking）**；贴合稿 **126 分 / aligned / 0 条 R-S / gatePass=true**；`promptHasGuidance` 与 `promptHasReferenceMetrics` 均为 true。
- 缓存探针 3 轮 **81.1%**（drafter 80.4% / reviewer 81.6%），`systemIdentical=true`。
- 开书 `stream/on/max`（无素材）：**132 秒**，3 张章卡（各 5 拍）/ 6 卷 / 26 个实体，成本 2 分，`missingFacts=[]`。
- 开书 `stream/on/max`（带 2 份作者素材 `world-setting.md` / `outline.md`）：**95 秒**，3 张章卡（各 5 拍）/ 6 卷 / 23 个实体，素材 2 份 / 1133 字 / 1048 tokens，`missingFacts=[]`（已核对「第十盏灯 / 鲸油 / 沈雾舟」），成本 2 分。
- 定点去 AI 味精修探针 `pnpm check:polish` **5/5 通过**：

| 场景 | 修改数 / 拒绝 | 套话 | 翻译腔 | 上帝视角 | 弱化副词（/千字） | 空泛大词（/千字） | 事实缺失 | 应用 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| `stream/on/low` | 6 / 0 | 21→4 | 4→0 | 3→0 | 10.4→0.0 | 8.3→0.0 | 0 | 通过 |
| `non-stream/on/high` | 9 / 0 | 21→0 | 4→0 | 3→0 | 10.4→0.0 | 8.3→0.0 | 0 | 通过 |
| `stream/on/max` | 7 / 0 | 21→1 | 4→0 | 3→0 | 10.4→0.0 | 8.3→0.0 | 0 | 通过 |
| `stream/off` | 6 / 1（空条目） | 21→7 | 4→0 | 3→0 | 10.4→0.0 | 8.3→6.4 | 0 | 通过 |
| `non-stream/off` | 8 / 0 | 21→3 | 4→0 | 3→0 | 10.4→0.0 | 8.3→0.0 | 0 | 通过 |

- 人味探针 `pnpm check:human`（4 场景）全部 `severe=false`、`failures=[]`，无严重人味风险信号，且 **4/4 归档**：

| 场景 | 字数 / 分数 | 状态 | 翻译腔 | AI 套话 | 空泛大词（/千字） | 弱化副词（/千字） | 上帝视角 | 短句占比 / 连续短句 | 句长 CV | 对话占比 |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | --- | ---: | ---: |
| 冷硬悬疑 1500–1800 流式/on/low | 1708 / 125.5 | 归档 | 0 | 0 | 0.0 | 0.0 | 0 | 17.7% / 2 | 0.59 | 15.5% |
| 都市现实 1500–1800 非流式/on/high | 1884 / 129 | 归档 | 0 | 0 | 0.0 | 0.0 | 0 | 14.0% / 2 | 0.60 | 32.9% |
| 甜宠言情 900–1200 流式/on/max | 1030 / 127.5 | 归档 | 0 | 0 | 0.0 | 0.0 | 0 | 8.3% / 1 | 0.62 | 20.3% |
| 冷硬悬疑 900–1200 非流式/off | 1030 / 117.5 | 归档 | 0 | 0 | 0.0 | 0.0 | 0 | 17.1% / 2 | 0.60 | 15.8% |

### 37.3 15 场景 QA 矩阵

| 场景 | 字数 / 分数 | 结果 |
| --- | --- | --- |
| 300–500 非流式/off | 523 / 116 | GATED：R-P-05 |
| 600–800 非流式/off | 748 / 107.5 | GATED：INK_SCORE_BELOW_THRESHOLD |
| 600–800 流式/on/low（严格） | 708 / 122.5 | GATED：N-02 |
| 900–1200 流式/on/low | 1236 / 125 | 归档 |
| 900–1200 非流式/on/high | 924 / 130 | 归档 |
| 1500–1800 非流式/off | 1497 / 112 | GATED：R-P-05 |
| 1500–1800 流式/on/high（严格） | 1818 / 131 | GATED：SEM-02 |
| 2200–3200 流式/on/low（严格） | 2178 / 128 | 归档 |
| 2200–3200 流式/on/max（严格） | 2684 / 134.5 | 归档 |
| 3500–4000 流式/on/low | 3324 / 127 | 归档 |
| 3500–4000 非流式/on/high | 3465 / 131.5 | 归档 |
| 4800–5200 非流式/off | 4732 / 123.5 | GATED：R-C-06、R-C-05 |
| 4800–5200 流式/on/high | 4831 / 127.5 | 归档 |
| 8000–9000 非流式/off | 7216 / 0 | GATED：R-W-14（未进入 P4） |
| 900–1200 两章连续 流式/on/low（严格） | 第 1 章 1087 / 128.5；第 2 章 1041 / 128.5 | 两章归档 |

**15/15 流水线正确：8 归档 / 7 个可行动门控阻断，0 个流水线故障或伪造归档。** 本次 `INKCUBE_QA_REVISE_ROUNDS=0`，只跑首轮；脚本账面成本约 **525 分（约 ¥5.25）**，15 场景累计耗时约 **102.0 分钟**。阻断原因包括 R-P-05（2 个场景）、分数门槛、N-02、SEM-02、R-C-06/R-C-05 与 R-W-14；所有阻断均保留真实原因与产物。

### 37.4 测试与真实 Electron opt-in

- 测试规模：Vitest **1023 / 108**，覆盖率语句 95.47% / 分支 89.13% / 函数 97.47% / 行 96.75%；Chromium E2E **108 通过**；Electron **9 通过 + 4 个真实模型 opt-in 跳过**（1.8 分钟）。
- 真实 Electron opt-in：`opencode/chat/stream/on/low` 单章回归在最终构建上通过，**977 字 / 124.5 分**，P0–P9 全通过并归档，成本 **18 分**，耗时约 **3.8 分钟**，无 blocking code；P4 给出 1 条 advisory（R-L-12 多字，未阻断归档）。
- 规则包、67 码、15 门控、15 维 150 分与 `1.1.1` 全程未变；无数据库迁移。

## 38. v0.1.69 伏笔到期/逾期闭环与真实模型回归（2026-12-17）

v0.1.69 不新增模型调用路径，统一伏笔到期/逾期口径、显式注入本章到期/已逾期/已回收清单，并在 P8 摘要/交接增加 FS 编号硬约束，同时复跑真实付费模型矩阵、专项探针与新增伏笔焦点探针。使用 OpenCode Go（`https://opencode.ai/inference/go/openai/v1`）与 `deepseek-v4.1-flash`（1,000,000 上下文 / 128,000 最大输出）；密钥仅作为进程环境变量传入，不写入仓库、文档、日志或截图。

### 38.1 伏笔口径与上下文焦点

- 新增 `packages/domain/src/foreshadow.ts`：`plannedPayoff` 绝对计划回收章（缺省埋设章 + 30 章窗口），`planted/advanced` 未回收且到期章 < 当前章为逾期；R-P-12、指挥台、活跃线索、连续性审计、审稿报告共用同一 helper。
- `role-context.ts` 向 outliner / drafter / reviewer / continuity / archivist（ledger 与 summary）注入 required `foreshadow_focus` 块（本章到期 / 已逾期未回收 / 本章已回收 + 分角色动作要求）；P7 仍仅依据正文明确变化输出 `foreshadow.upsert`。
- P8 解析期使用 `missingForeshadowSummaryCodes` 要求摘要/交接出现对应 FS 编号，缺失由 `parseWithRepair` 做一次定向修复；二次仍缺失拒绝且不落盘；PG-13 在 P8/P9 再次校验。
- 新增真实模型探针 `pnpm check:foreshadow`（`scripts/check-foreshadow-focus.ts`）：

| 场景 | 第 1 章 | 第 2 章 | 焦点校验 |
| --- | --- | --- | --- |
| `stream/on/low` | 967 字 / 124 分 / 归档 / 26 分 | 1125 字 / 122 分 / 归档 / 32 分 | `summary.伏笔动作` 与 handoff 同时点名逾期 FS-001 与到期 FS-002；FS-002 由 P7 标 paid（paidChapter=2），FS-001 保持 advanced 并写入 openThreads；`failures=[]`，约 9.8 分钟 |
| `non-stream/on/high` | 1034 字 / 114.5 分 / 归档 / 25 分 | 1251 字 / 134 分 / 归档 / 46 分 | `summary.伏笔动作` 与 handoff 同时点名逾期 FS-001 与到期 FS-002；模型据正文只作 advanced 推进、不虚报 paid；`failures=[]`，约 11.1 分钟 |

### 38.2 Provider 矩阵与专项探针

- Provider 矩阵：OpenAI Chat / OpenAI Responses / Anthropic Messages × 流式/非流式 × 思考 off/low/high/max + 128K 输出探测，**27/27 通过**。
- P4 风格评审 `stream/on/max`：跑偏稿 **32.5 分 / deviates / 4 条定位 R-S**；严格模式 **29.5 分 / 4 条 R-S-01~04（PG-14 blocking）**；贴合稿 **127 分 / aligned / 0 条 R-S / gatePass=true**；`promptHasGuidance` 与 `promptHasReferenceMetrics` 均为 true。
- 缓存探针 3 轮 **81.9%**（drafter 82.3% / reviewer 81.6%），`systemIdentical=true`。
- 开书 `stream/on/max`（无素材）：**125 秒**，3 张章卡（各 5 拍）/ 6 卷 / 19 个实体，成本 2 分，`missingFacts=[]`。
- 开书 `stream/on/max`（带 2 份作者素材 `world-setting.md` / `outline.md`）：**256 秒**，3 张章卡（各 5 拍）/ 6 卷 / 24 个实体，素材 2 份 / 1133 字 / 1048 tokens，`missingFacts=[]`（已核对「第十盏灯 / 鲸油 / 沈雾舟」），成本 2 分。
- 定点去 AI 味精修探针 `pnpm check:polish` **5/5 通过**：

| 场景 | 修改数 / 拒绝 | 套话 | 翻译腔 | 上帝视角 | 弱化副词（/千字） | 空泛大词（/千字） | 事实缺失 | 应用 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| `stream/on/low` | 10 / 0 | 21→1 | 4→0 | 3→0 | 10.4→0.0 | 8.3→0.0 | 0 | 通过 |
| `non-stream/on/high` | 7 / 1（删 `0713`） | 21→3 | 4→0 | 3→2 | 10.4→0.0 | 8.3→0.0 | 0 | 通过 |
| `stream/on/max` | 7 / 1（空条目） | 21→7 | 4→0 | 3→0 | 10.4→0.0 | 8.3→6.1 | 0 | 通过 |
| `stream/off` | 4 / 2（删 `0713`、空条目） | 21→10 | 4→0 | 3→2 | 10.4→0.0 | 8.3→5.6 | 0 | 通过 |
| `non-stream/off` | 4 / 2（删 `0713`、空条目） | 21→10 | 4→0 | 3→2 | 10.4→0.0 | 8.3→5.6 | 0 | 通过 |

- 人味探针 `pnpm check:human`（4 场景）全部 `severe=false`、`failures=[]`，无严重人味风险信号；**3 归档 / 1 因真实门控暂停**：

| 场景 | 字数 / 分数 | 状态 | 翻译腔 | AI 套话 | 空泛大词（/千字） | 弱化副词（/千字） | 上帝视角 | 短句占比 / 连续短句 | 句长 CV | 对话占比 |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | --- | ---: | ---: |
| 冷硬悬疑 1500–1800 流式/on/low | 1515 / 131 | 归档 | 0 | 0 | 0.0 | 0.7 | 0 | 15.9% / 2 | 0.71 | 27.6% |
| 都市现实 1500–1800 非流式/on/high | 1537 / 131.5 | 归档 | 0 | 0 | 0.0 | 0.0 | 0 | 11.9% / 2 | 0.63 | 25.6% |
| 甜宠言情 900–1200 流式/on/max | 1150 / 129.5 | 归档 | 0 | 0 | 0.0 | 0.0 | 0 | 15.4% / 1 | 0.65 | 30.0% |
| 冷硬悬疑 900–1200 非流式/off | 1229 / 112.5 | paused（R-P-05、N-02、N-03） | 0 | 0 | 0.0 | 0.0 | 0 | 11.5% / 1 | 0.55 | 2.8% |

暂停场景为模型正文触发真实内容门控（R-P-05、N-02、N-03），并非人味体检严重风险；未伪造归档。

### 38.3 15 场景 QA 矩阵

| 场景 | 字数 / 分数 | 结果 |
| --- | --- | --- |
| 300–500 非流式/off | 428 / 110.5 | GATED：INK_SCORE_BELOW_THRESHOLD、R-P-05 |
| 600–800 非流式/off | 747 / 127.5 | 归档 |
| 600–800 流式/on/low（严格） | 762 / 123.5 | 归档 |
| 900–1200 流式/on/low | 1206 / 116 | GATED：N-02 |
| 900–1200 非流式/on/high | 1158 / 132.5 | 归档 |
| 1500–1800 非流式/off | 1836 / 126.5 | 归档 |
| 1500–1800 流式/on/high（严格） | 1556 / 135 | 归档 |
| 2200–3200 流式/on/low（严格） | 2612 / 128 | 归档 |
| 2200–3200 流式/on/max（严格） | 2428 / 124.5 | 归档 |
| 3500–4000 流式/on/low | 4013 / 127.5 | GATED：N-28、R-F-03 |
| 3500–4000 非流式/on/high | 3793 / 133.5 | 归档 |
| 4800–5200 非流式/off | 4553 / 125.5 | 归档 |
| 4800–5200 流式/on/high | 5048 / 119.5 | 归档 |
| 8000–9000 非流式/off | 8114 / 129 | 归档 |
| 900–1200 两章连续 流式/on/low（严格） | 第 1 章 989 / 130.5；第 2 章 1178 / 134.5 | 两章归档 |

**15/15 流水线正确：12 归档 / 3 个可行动门控阻断，0 个流水线故障或伪造归档。** 本次 `INKCUBE_QA_REVISE_ROUNDS=0`，只跑首轮；脚本账面成本约 **508 分（约 ¥5.08）**，15 场景累计耗时约 **75.5 分钟**。阻断原因包括微章分数/节拍覆盖（INK_SCORE_BELOW_THRESHOLD、R-P-05）、N-02 角色知识边界与 N-28/R-F-03；所有阻断均保留真实原因与产物。

### 38.4 测试与真实 Electron opt-in

- 测试规模：Vitest **1034 / 109**，覆盖率语句 95.52% / 分支 89.26% / 函数 97.55% / 行 96.79%；Chromium E2E **108 通过**；Electron **9 通过 + 4 个真实模型 opt-in 跳过**（1.8 分钟）。
- 真实 Electron opt-in：`opencode/chat/stream/on/low` 单章回归在最终构建上通过，**947 字 / 118.5 分**，P0–P9 全通过并归档，成本 **12 分**，耗时约 **1.5 分钟**，无 blocking code；P4 给出 1 条 advisory（R-P-10 情绪曲线偏平，未阻断归档）。
- 规则包、67 码、15 门控、15 维 150 分与 `1.1.1` 全程未变；无数据库迁移。

## 39. v0.1.70 深度回归修复：归档交接格式化与夜航人工闸门（2026-12-18）

v0.1.70 针对 v0.1.69 做多维度回归测试并修复归档抽查弹框、夜航人工闸门与伏笔边界问题，同时复跑真实付费模型 Provider 矩阵、专项探针、夜航闸门探针与真实 Electron opt-in。使用 OpenCode Go（`https://opencode.ai/inference/go/openai/v1`）与 `deepseek-v4.1-flash`（1,000,000 上下文 / 128,000 最大输出）；密钥仅作为进程环境变量传入，不写入仓库、文档、日志或截图。

### 39.1 代码修复与回归

- **G-C 抽查弹框**：新增共享 `CheckpointSampleModal.vue` 与 `json-display.ts`；摘要卡数组渲染为列表、嵌套对象以 2 空格缩进 JSON 展示；交接卡展示字段化内容与“交接 JSON（格式化）”代码块（可滚动、可复制）。指挥台、单章流水线与夜航控制台共用。
- **夜航人工闸门**：`NightRunReport` / `HeadlessGenerateReport` 新增可选 `pauseReason`；`NightRunService` 对 `INK_GATE_BLOCKED`（G-C/G-B）、`INK_COST_BUDGET_EXCEEDED`、`INK_RUN_CANCELLED` / `AbortError` 一律立即挂起，即使 `onError=skip` 也不得继续空转；夜航控制台显示待确认章节与剩余章数，通过 G-C 后可继续剩余章数。
- **伏笔与报告边界**：P8 FS 编号独立 token 匹配（`FS-1` 不被 `FS-10` 冒充）并兼容数组/对象“伏笔动作”；P7 `foreshadow.upsert` 编号大写归一；审稿报告存在逾期伏笔时结论明确提示。
- **新增夜航 G-C 真实探针** `pnpm check:nightrun-gate`（`scripts/check-nightrun-checkpoint.ts`）：验证第 1 章归档触发 G-C 挂起、未通过前零成本零轨迹阻断、人工通过后从第 2 章续跑归档并再次挂起；若第 2 章正文触发真实质量门控，则记录 `resumedQualityGated` 并验证 G-C 已放行。

### 39.2 Provider 矩阵与专项探针

- Provider 矩阵：OpenAI Chat / OpenAI Responses / Anthropic Messages × 流式/非流式 × 思考 off/low/high/max + 128K 输出探测，**27/27 通过**（首次并发运行遇到 OpenCode Anthropic 端点 429 限流，错峰重跑全部通过）。
- P4 风格评审 `stream/on/max`：跑偏稿 **28.5 分 / deviates / 4 条定位 R-S**；严格模式 **30.5 分 / 4 条 R-S-01~04（PG-14 blocking）**；贴合稿 **132 分 / aligned / 0 条 R-S / gatePass=true**；`promptHasGuidance` 与 `promptHasReferenceMetrics` 均为 true。
- 缓存探针 3 轮 **81.1%**（drafter 80.6% / reviewer 81.5%），`systemIdentical=true`。
- 开书 `stream/on/max`（无素材）：**179 秒**，3 张章卡（各 5 拍）/ 6 卷 / 20 个实体，成本 2 分，`missingFacts=[]`。
- 开书 `stream/on/max`（带 2 份作者素材 `world-setting.md` / `outline.md`）：**141 秒**，3 张章卡（各 5 拍）/ 6 卷 / 22 个实体，素材 2 份 / 1133 字 / 1048 tokens，`missingFacts=[]`（已核对「第十盏灯 / 鲸油 / 沈雾舟」），成本 2 分。
- 定点去 AI 味精修探针 `pnpm check:polish` **5/5 通过**：

| 场景 | 修改数 / 拒绝 | 套话 | 翻译腔 | 上帝视角 | 弱化副词（/千字） | 空泛大词（/千字） | 事实缺失 | 应用 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| `stream/on/low` | 7 / 0 | 21→1 | 4→0 | 3→0 | 10.4→0.0 | 8.3→0.0 | 0 | 通过 |
| `non-stream/on/high` | 6 / 1（删 `0713`） | 21→4 | 4→0 | 3→2 | 10.4→0.0 | 8.3→0.0 | 0 | 通过 |
| `stream/on/max` | 7 / 0 | 21→1 | 4→0 | 3→0 | 10.4→0.0 | 8.3→0.0 | 0 | 通过 |
| `stream/off` | 7 / 0 | 21→3 | 4→0 | 3→0 | 10.4→0.0 | 8.3→0.0 | 0 | 通过 |
| `non-stream/off` | 8 / 0 | 21→2 | 4→0 | 3→0 | 10.4→0.0 | 8.3→0.0 | 0 | 通过 |

- 人味探针 `pnpm check:human`（4 场景）全部 `severe=false`、`failures=[]`，无严重人味风险信号；**3 归档 / 1 因真实门控暂停**：

| 场景 | 字数 / 分数 | 状态 | 翻译腔 | AI 套话 | 空泛大词（/千字） | 弱化副词（/千字） | 上帝视角 | 短句占比 / 连续短句 | 句长 CV | 对话占比 |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | --- | ---: | ---: |
| 冷硬悬疑 1500–1800 流式/on/low | 1634 / 119 | 归档 | 0 | 0 | 0.0 | 0.0 | 0 | 12.5% / 2 | 0.61 | 9.4% |
| 都市现实 1500–1800 非流式/on/high | 1596 / 128.5 | 归档 | 0 | 0 | 0.0 | 0.0 | 0 | 11.9% / 1 | 0.67 | 25.6% |
| 甜宠言情 900–1200 流式/on/max | 1161 / 128 | 归档 | 0 | 0 | 0.0 | 0.0 | 0 | 14.3% / 1 | 0.61 | 20.3% |
| 冷硬悬疑 900–1200 非流式/off | 1018 / 124.5 | paused（R-P-05、N-02） | 0 | 0 | 0.0 | 0.0 | 0 | 3.4% / 1 | 0.53 | 28.7% |

暂停场景为模型正文触发真实内容门控（R-P-05、N-02），并非人味体检严重风险；未伪造归档。
- 伏笔焦点探针 `pnpm check:foreshadow`：

| 场景 | 第 1 章 | 第 2 章 | 焦点校验 |
| --- | --- | --- | --- |
| `stream/on/low` | 1001 字 / 122 分 / 归档 / 28 分 | 910 字 / 133.5 分 / 归档 / 37 分 | `summary.伏笔动作` 与 handoff 同时点名逾期 FS-001 与到期 FS-002；FS-002 由 P7 标 paid（paidChapter=2），FS-001 保持 advanced 并写入 openThreads；`failures=[]`，约 11.3 分钟 |
| `non-stream/on/high` | 1216 字 / 127 分 / 归档 / 30 分 | 938 字 / 128.8 分 / 归档 / 35 分 | `summary.伏笔动作` 与 handoff 同时点名逾期 FS-001 与到期 FS-002；模型据正文只作 advanced 推进、不虚报 paid；`failures=[]`，约 7.4 分钟 |
- 夜航 G-C 闸门探针 `pnpm check:nightrun-gate`：

| 场景 | 第 1 章 → G-C | 未通过 G-C 再启动 | 通过后续跑第 2 章 | 结果 |
| --- | --- | --- | --- | --- |
| `stream/on/low` | 121 分 / 归档 / 37 分；`paused=true, pauseReason=checkpoint` | `completed=0`、成本 0、无新增轨迹、`error=G-C 待确认：第 1 章归档抽查未通过` | 125.5 分 / 归档 / 36 分；再次 `pauseReason=checkpoint`；摘要 11 字段 / 交接 4 字段 | 通过，约 12.2 分钟，`failures=[]` |
| `non-stream/off` | 116.5 分 / 归档 / 17 分；`pauseReason=checkpoint` | 同上（零成本阻断） | 真实正文触发质量门控（131 分，`R-C-07` + `N-20` 2 项 blocking，19 分），G-C 已放行并记录 `resumedQualityGated` | 通过（G-C 挂起/阻断/放行断言全部通过，`failures=[]`，约 2.7 分钟） |

### 39.3 15 场景 QA 矩阵

| 场景 | 字数 / 分数 | 结果 |
| --- | --- | --- |
| 300–500 非流式/off | 454 / 127.5 | 归档 |
| 600–800 非流式/off | 731 / 115.5 | 归档 |
| 600–800 流式/on/low（严格） | 633 / 126.5 | 归档 |
| 900–1200 流式/on/low | 1127 / 125 | 归档 |
| 900–1200 非流式/on/high | 1072 / 124.5 | 归档 |
| 1500–1800 非流式/off | 1477 / 114 | GATED：R-L-12、N-02、N-29 |
| 1500–1800 流式/on/high（严格） | 1478 / 127.25 | 归档 |
| 2200–3200 流式/on/low（严格） | 2608 / 126.5 | 归档 |
| 2200–3200 流式/on/max（严格） | 2729 / 131.5 | 归档 |
| 3500–4000 流式/on/low | 3468 / 121 | 归档 |
| 3500–4000 非流式/on/high | 3708 / 127 | 归档 |
| 4800–5200 非流式/off | 5227 / 114.5 | 归档 |
| 4800–5200 流式/on/high | 4621 / 125 | GATED：R-C-07 |
| 8000–9000 非流式/off | 7643 / 112.5 | GATED：R-C-06、R-C-07、R-C-11、N-02、N-29 |
| 900–1200 两章连续 流式/on/low（严格） | 第 1 章 883 / 121；第 2 章 1140 / 122.5 | 两章归档 |

**15/15 流水线正确：12 归档 / 3 个可行动门控阻断，0 个流水线故障或伪造归档。** 本次 `INKCUBE_QA_REVISE_ROUNDS=0`，只跑首轮；脚本账面成本约 **506 分（约 ¥5.06）**，15 场景累计耗时约 **73.8 分钟**。阻断原因包括 R-L-12/N-02/N-29、R-C-07 与多重连续性/知识边界/禁项；所有阻断均保留真实原因与产物。

### 39.4 测试与真实 Electron opt-in

- 测试规模：Vitest **1044 / 110**，覆盖率语句 95.48% / 分支 89.34% / 函数 97.55% / 行 96.76%；Chromium E2E **109 通过**（2.1 分钟；73 交互 + 14 验收 + 5 更新中心 + 17 视觉基线）；Electron **9 通过 + 4 个真实模型 opt-in 跳过**（1.7 分钟）。
- 真实 Electron opt-in（`opencode/chat/stream/on/low`，4/4 通过，约 35.7 分钟）：
  - 单章回归：785 字 / 118.5 分，P0–P9 全通过并归档，成本 12 分，无 blocking code，1 条 R-S-08 advisory。
  - 指挥台闭环：真实生成蓝图与章卡 → 接受 G-B → 从指挥台生成第 1 章并显示结果卡，通过。
  - 夜航连续 3 章：3/3 归档，得分 128 / 126.5 / 129.5，成本 53 分，`skipped=0, paused=false`。
- 规则包、67 码、15 门控、15 维 150 分与 `1.1.1` 全程未变；无数据库迁移。

## 40. v0.1.71 全面代码审查：安全边界、流水线状态与渲染层竞态（2026-12-27）

v0.1.71 对渲染层、规则/领域/Provider、引擎流水线与持久化、内核/插件 SDK、桌面主进程/CLI 做全量只读审查并修复发现的问题，同时复跑真实付费模型 Provider 矩阵、专项探针、QA 矩阵、夜航 G-C 闸门探针与真实 Electron opt-in。使用 OpenCode Go（`https://opencode.ai/inference/go/openai/v1`）与 `deepseek-v4.1-flash`（1,000,000 上下文 / 128,000 最大输出）；密钥仅作为进程环境变量传入，不写入仓库、文档、日志或截图。

### 40.1 代码修复与回归

- **安全边界**：`PathGuard` 缺显式 `pluginRoot` 时拒绝 `$plugin`；`fs.write` 拒绝否定 glob 及首段可匹配 `chapters`/`ledger` 的字符类/花括号/大小写模式；清单签名载荷仅排除 `trust.signature`，覆盖 `checksum`/`packageChecksum`/`publicKey`/`keyId`，`seal`/`sign` 流程与文档同步；渲染工具桥要求安装记录 `verifiedOfficial`；keychain 支持 `.bak` 回退与原子写入；导入路径白名单支持目录树并校验项目/导出/恢复；沙箱先构造 broker 再 fork、失败即 kill、日志分级、初始化密钥列表、模块 cache-bust 重载。
- **流水线与持久化**：夜航拒绝/跳过已归档章并在结算后复核预算；预算耗尽/取消/人工闸门硬停止不被 catch 或 `onError=skip` 吞掉；P6 豁免以最新 P6 `gate_result` 为准；归档幂等校验章节 `done` 与全部文件；项目锁陈旧认领原子改名；复制保留 `minScore`、导入跳过空白规划章、回退清理旧分数/门控/机检覆盖；SC-03 取投稿包前三章；导出跳过空章；蓝图修复失败累计并重抛致命错误；Ledger delta 拒绝空状态与新伏笔终态；素材累计限制、市场超时 body、`repairJson` 字符串感知、摘要定向修复与不可信素材边界转义。
- **规则/Provider**：`R-W-14` 在 `lintText`/`evaluateTextGates` 为 blocking；`R-F-01` 容忍标题前空行；`R-X-06` 收窄到具体性/暴力词组；`R-C-03` 修复左右眼/年龄误判；`R-C-04` 按技能名所在句邻近匹配并解析中文/阿拉伯数字等级（保守未登记能力检测）；`R-C-06` 同章内跳过且支持 `HH:MM` 与日期；`R-C-07` 覆盖 destroyed/transferred/missing 并做否定匹配；规则包扩展词表/阈值合并与 `exemptions`/`mutex` 执行；`resolveAnchor` 偏移优先与同段重复就近匹配；`splitParagraphTexts` 支持 CRLF；Provider 非流式响应体总超时、OpenAI `mode=off` 始终发 temperature。
- **桌面/CLI/渲染层**：`llmSave` 密钥失败回滚；`createStageModel` 的 `modelOverride` 同时作用于 drafter/reviewer；回放纳入项目锁/写通道/预算裁剪；更新检查在下载/已下载/待安装阶段返回忙碌并禁用按钮；macOS `will-quit` 清理；修复 IPv6 `[::1]`；IPC `exact()` 写回解析值；headless 统一资源目录、OpenCode 价格、调用级预算与失败成本；稿件台/插件视图/质量台/轨迹台/设定集/书架导入/设置/夜航/模型设置/更新中心补齐上下文令牌、切项目重置、旧响应丢弃、防重复提交、本地时间展示、非法章号重定向与 query 消费。

### 40.2 Provider 矩阵与专项探针

- Provider 矩阵：OpenAI Chat / OpenAI Responses / Anthropic Messages × 流式/非流式 × 思考 off/low/high/max + 128K 输出探测，**27/27 通过**。
- P4 风格评审 `stream/on/max`：跑偏稿 **36.5 分 / deviates / 4 条定位 R-S**；严格模式 **33.5 分 / 4 条 R-S-01~04（PG-14 blocking）/ gatePass=false**；贴合稿 **114.5 分 / aligned / 0 条 R-S / gatePass=true**；`promptHasGuidance=true`、`promptHasReferenceMetrics=true`。
- 缓存探针 3 轮 **87.9%**（drafter 91.1% / reviewer 85.6%），两侧 `systemIdentical=true`，`ok=true`。
- 开书 `stream/on/max`（无素材）：**111 秒**，3 张章卡（各 5 拍）/ 6 卷 / 28 个实体，`missingFacts=[]`，成本 2 分。
- 开书 `stream/on/max`（带 2 份作者素材 `world-setting.md` / `outline.md`）：**108 秒**，3 张章卡（各 5 拍）/ 6 卷 / 25 个实体，素材 2 份 / 1133 字 / 1048 tokens，`missingFacts=[]`（已核对「沈雾舟 / 顾潮生 / 鲸油」），成本 2 分。
- 定点去 AI 味精修探针 `pnpm check:polish` **5/5 通过**（首次 `stream/on/low` 模型返回空 before/after 修改对，重跑全部通过）：

| 场景 | 修改数 / 拒绝 | 套话 | 翻译腔 | 上帝视角 | 弱化副词（/千字） | 空泛大词（/千字） | 事实缺失 | 应用 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| `stream/on/low` | 7 / 0 | 21→2 | 4→0 | 3→0 | 10.4→0.0 | 8.3→0.0 | 0 | 通过 |
| `non-stream/on/high` | 8 / 0 | 21→1 | 4→0 | 3→0 | 10.4→0.0 | 8.3→0.0 | 0 | 通过 |
| `stream/on/max` | 10 / 0 | 21→2 | 4→0 | 3→0 | 10.4→0.0 | 8.3→0.0 | 0 | 通过 |
| `stream/off` | 7 / 0 | 21→2 | 4→0 | 3→0 | 10.4→0.0 | 8.3→0.0 | 0 | 通过 |
| `non-stream/off` | 7 / 0 | 21→3 | 4→0 | 3→0 | 10.4→0.0 | 8.3→0.0 | 0 | 通过 |

- 人味探针 `pnpm check:human`（4 场景）全部 `severe=false`、`failures=[]`，无严重人味风险信号；**3 归档 / 1 因真实门控暂停**：

| 场景 | 字数 / 分数 | 状态 | 翻译腔 | AI 套话 | 空泛大词（/千字） | 弱化副词（/千字） | 上帝视角 | 短句占比 / 连续短句 | 句长 CV | 对话占比 |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | --- | ---: | ---: |
| 冷硬悬疑 1500–1800 流式/on/low | 1853 / 124 | 归档 | 0 | 0 | 0.0 | 0.0 | 0 | 19.7% / 3 | 0.70 | 27.9% |
| 都市现实 1500–1800 非流式/on/high | 1543 / 130.5 | 归档 | 0 | 0 | 0.0 | 0.7 | 0 | 16.3% / 2 | 0.66 | 27.2% |
| 甜宠言情 900–1200 流式/on/max | 1098 / 130 | 归档 | 0 | 0 | 0.0 | 0.0 | 0 | 5.9% / 1 | 0.61 | 26.7% |
| 冷硬悬疑 900–1200 非流式/off | 955 / 115.5 | paused（R-P-05、N-02、N-19） | 0 | 0 | 0.0 | 1.1 | 0 | 9.4% / 2 | 0.59 | 11.0% |

暂停场景为模型正文触发真实内容门控（节拍覆盖 R-P-05、知识边界 N-02、N-19），并非人味体检严重风险；未伪造归档。
- 伏笔焦点探针 `pnpm check:foreshadow`：

| 场景 | 第 1 章 | 第 2 章 | 焦点校验 |
| --- | --- | --- | --- |
| `stream/on/low` | 1141 字 / 127.5 分 / 归档 / 16 分 | 1093 字 / 128.5 分 / 归档 / 23 分 | `summary.伏笔动作` 与 handoff 同时点名逾期 FS-001 与到期 FS-002，`mentionedOverdue=true`、`mentionedDue=true`；两条均由 P7 标 paid（paidChapter=2），FS-03 亦按正文回收；`failures=[]`，约 5.6 分钟 |
| `non-stream/on/high` | 1057 字 / 123.5 分 / 归档 / 16 分 | 1042 字 / 124.5 分 / 归档 / 21 分 | 模型在摘要与 handoff 点名逾期 FS-001 与到期 FS-002，`mentionedOverdue=true`、`mentionedDue=true`，但据正文只标 advanced、不虚报 paid；`failures=[]`，约 5.2 分钟 |

- 夜航 G-C 闸门探针 `pnpm check:nightrun-gate`：

| 场景 | 第 1 章 → G-C | 未通过 G-C 再启动 | 通过后续跑第 2 章 | 结果 |
| --- | --- | --- | --- | --- |
| `stream/on/low` | 130 分 / 归档 / 10 分；`paused=true, pauseReason=checkpoint` | `completed=0`、成本 0、无新增轨迹、`error=G-C 待确认：第 1 章归档抽查未通过` | 125 分 / 归档 / 21 分；再次 `pauseReason=checkpoint`；摘要 11 字段 / 交接 4 字段 | 通过，约 4.6 分钟，`failures=[]` |
| `non-stream/off` | 123.5 分 / 归档 / 7 分；`paused=true, pauseReason=checkpoint` | `completed=0`、成本 0、无新增轨迹、`error=G-C 待确认：第 1 章归档抽查未通过` | 124.5 分 / 归档 / 10 分；再次 `pauseReason=checkpoint`；摘要 11 字段 / 交接 4 字段 | 通过，约 1.4 分钟，`failures=[]`（首次运行模型两次返回缺 hook 的章卡导致 P2 修复失败，重跑通过） |

### 40.3 15 场景 QA 矩阵

| 场景 | 字数 / 分数 | 结果 |
| --- | --- | --- |
| 300–500 非流式/off | 453 / 126.5 | 归档 |
| 600–800 非流式/off | 791 / 126.5 | GATED：R-C-07、R-C-05、N-02 |
| 600–800 流式/on/low（严格） | 742 / 125.5 | 归档 |
| 900–1200 流式/on/low | 1075 / 122.5 | 归档 |
| 900–1200 非流式/on/high | 1525 / 0 | GATED：R-W-14（字数越界） |
| 1500–1800 非流式/off | 1514 / 125.5 | 归档 |
| 1500–1800 流式/on/high（严格） | 1622 / 125.5 | 归档 |
| 2200–3200 流式/on/low（严格） | 2366 / 118.5 | GATED：INK_SCORE_BELOW_THRESHOLD |
| 2200–3200 流式/on/max（严格） | 2642 / 134.5 | 归档 |
| 3500–4000 流式/on/low | 3581 / 120 | GATED：SEM-02 |
| 3500–4000 非流式/on/high | 3576 / 127 | 归档 |
| 4800–5200 非流式/off | 4885 / 125.5 | GATED：R-C-07 |
| 4800–5200 流式/on/high | 4725 / 123 | 归档 |
| 8000–9000 非流式/off | 8146 / 128 | GATED：R-P-05 |
| 900–1200 两章连续 流式/on/low（严格） | 第 1 章 1199 / 118.5；第 2 章 1190 / 125.5 | 两章归档 |

**15/15 流水线正确：9 归档 / 6 个可行动门控阻断，0 个流水线故障或伪造归档。** 本次 `INKCUBE_QA_REVISE_ROUNDS=0`，只跑首轮；脚本账面成本约 **304 分（约 ¥3.04）**，15 场景累计耗时约 **49.0 分钟**。6 个阻断分别来自连续性/知识边界（R-C-07、R-C-05、N-02）、字数越界（R-W-14，与 PG-03 阻断口径一致）、严格模式分数 118.5 低于门槛 120、语义连续性（SEM-02）、物品冲突（R-C-07）与节拍覆盖（R-P-05）；所有阻断均保留真实原因与产物。

### 40.4 测试与真实 Electron opt-in

- 测试规模：Vitest **1087 / 111**，覆盖率语句 95.48% / 分支 89.72% / 函数 97.59% / 行 96.66%；Chromium E2E **110 通过**（2.1 分钟；73 交互 + 15 验收 + 5 更新中心 + 17 视觉基线）；Electron **9 通过 + 4 个真实模型 opt-in 跳过**（2.2 分钟）。
- 真实 Electron opt-in：- 真实 Electron opt-in：`opencode/chat/stream/on/low` **4/4 通过**（约 16.3 分钟）：
  - 单章回归：922 字 / 121.5 分，P0–P9 全通过并归档，成本 13 分，无 blocking code，1 条 R-C-06 advisory。
  - 指挥台闭环：真实生成蓝图与章卡 → 接受 G-B → 从指挥台生成第 1 章并显示结果卡，通过。
  - 夜航连续 3 章：3/3 归档，得分 125.5 / 123 / 125，成本 36 分，`skipped=0, paused=false`，质量台 3 章 done。
  - 夜航中断续跑：第 3 章中断后 `completed=2, paused=true`（第 3 章成本 1 分，总成本 28 分）；重启后从第 3 章续跑并归档（128.5 分 / 954 字 / 11 分），最终三章 125 / 127.5 / 128.5 全部 done，成本 39 分。
- 规则包、67 码、15 门控、15 维 150 分与 `1.1.1` 全程未变；无数据库迁移。

## 41. v0.1.72 全面代码审查：安全边界、事务一致性与加载守卫（2026-12-27）

v0.1.72 继续对内核/插件安全、桌面主进程/CLI、引擎流水线与持久化、规则/领域/Provider、渲染层异步竞态做全量只读审查并修复发现的问题，同时复跑真实付费模型 Provider 矩阵、专项探针、QA 矩阵、夜航 G-C 闸门探针与真实 Electron opt-in。使用 OpenCode Go（`https://opencode.ai/inference/go/openai/v1`）与 `deepseek-v4.1-flash`（1,000,000 上下文 / 128,000 最大输出）；密钥仅作为进程环境变量传入，不写入仓库、文档、日志或截图。

### 41.1 代码修复与回归

- **安全边界**：`PathGuard.resolve` 对真实路径再次封锁 `chapters`/`ledger`；`fs.write` 拒绝 `!` 否定/extglob、首段通配/花括号拆段；清单入口 containment 按真实路径校验并拒绝符号链接入口/`plugin.yaml`；keychain 持久化前验证主文件可解密、仅健康时滚动 `.bak`、`set`/`delete` 失败回滚并与内存一致；沙箱超时/卸载 `SIGKILL` 强杀、runner 强制退出；tools/agent/kernel/沙箱参数校验统一严格 `=== true`（SDK 新增 `toolArgsPass`）；桌面内部导航与 `file:` 兜底页精确比较协议/host/路径，导入路径对不存在目标逐段 realpath 防符号链接逃逸；备份目录允许列表与重启授权、下载流式上限/总超时、回放失败 usage 记账/输入成本预算/取消接线/`maxChapter`、`limitForModel` 应用 `modelOverrides`、`llmSave` 回滚 `.bak`、导入正则防 ReDoS；`PermissionBroker` 失败读取路径取消响应体。
- **流水线与持久化**：素材全量替换先校验后原子 staging 换位，DOCX 流式解压限长；归档备份原子 staging、rollback 仅使用完整备份、untouched 恢复同步回退 chapter/pipeline/gate/machine、拒绝 `files` 覆盖正文；`restoreRevision` 清理基线与修订轮次、`transitionStage` 事务清理门控/机检、P4 复审清理旧 P5 门控；蓝图 P2 全成功后才落盘；夜航 `maxChapter` 上限、跳过分支 `shouldPause`/预算检查与陈旧 delta 按当前 `subjectHash` 重写；`ChapterStageService` 模型调用前拒绝已归档/非法阶段；bundle zip 清单/条目/总量上限、GitHub 市场流式字节上限；`trace` 请求事件按 `kind=request` 定位并保留空内容重建；`scoring` R-W-10 分子排除标题；`diagnostic` 对插件 `lastError`/`permissions` 全路径脱敏；`context` 不可信标题转义支持缩进/Tab；`human-polish` 专名边界相交校验；`model-json` 多起点对象优先、尾逗号与孤立反斜杠解析。
- **规则/领域/Provider/导出/插件**：`R-C-11` 说话人识别（排除旁白“他低声说道”、支持四字姓名）；`R-C-07` 分句局部否定并去掉裸 `无/没/空`；`R-C-03` 仅属性/状态断言判相反眼漂移；`R-C-04` 等级单位/邻近绑定；`R-F-07` CRLF 连续空行；`R-L-11` 场景分隔重置且需多个第三人称主语；`R-P-10` 情绪强度归一化方差；`R-P-11` 跳过视角描述词与句占比校验；`style-metrics`/`human-texture` 排除场景分隔符；`rulepack-runtime` 校验并合并 `exemptions`/`mutex`；锚点段落 diff 保留 CRLF/尾随空格并支持部分接受；共享 `AI_PHRASES`/`SUMMARY_PHRASES`；SSE 混合 CRLF/LF/CR 与跨 chunk 正确分帧；OpenAI Responses 累积多个 `output_text.done`/`reasoning done`；EPUB 过滤 XML 非法控制字符并统一 OPF/NCX `bookId`；CLI `lint` 初始化规则包并传递 reviewer 独立价格；`ink-gatepack-webnovel` 附加词按转义长度截断并重新 `plugin:seal`。
- **渲染层**：`ManuscriptView` 增加 `ready` 与上下文编辑/保存守卫；`SettingsView` + `ModelSettingsPanel` 加载完成前禁保存、表单预览同步全局 store，设置 store 增加独立持久化基线避免部分更新落盘未保存预览；`NightRunPanel` 跨项目旧报告/抽查响应令牌与 `reportProjectId` 隔离；`PipelineBoard` 动作上下文快照/token、切换重置、执行中禁改章；`App.vue`/`CommandPalette`/`ProjectSwitcher` 增加 IME/可编辑/模态框快捷键保护；`ShelfView` 导入快照与失败重试复用项目；`TraceView` verify/poll 令牌不覆盖用户选 run；`CommandView` `dataReady` 守卫；`QualityView` 切项目重置投稿表单/令牌；`PluginsView` 列表/日志令牌；`ProseRadarView` 读章失效旧分析。

### 41.2 Provider 矩阵与专项探针

- Provider 矩阵：OpenAI Chat / OpenAI Responses / Anthropic Messages × 流式/非流式 × 思考 off/low/high/max + 128K 输出探测，**27/27 通过**。
- P4 风格评审 `stream/on/max`：跑偏稿 **29.5 分 / deviates / 3 条定位 R-S**；严格模式 **33.5 分 / 4 条 R-S-01~04（PG-14 blocking）/ gatePass=false**；贴合稿 **120 分 / aligned / 0 条 R-S / gatePass=true**；`promptHasGuidance=true`、`promptHasReferenceMetrics=true`。
- 缓存探针 3 轮 **88.5%**（drafter 92.7% / reviewer 85.6%），两侧 `systemIdentical=true`，`ok=true`。
- 开书 `stream/on/max`（无素材）：**82 秒**，3 张章卡（各 5 拍）/ 6 卷 / 25 个实体，`missingFacts=[]`，成本 2 分；带 2 份作者素材（`world-setting.md` / `outline.md`）：**55 秒**，3 张章卡（各 5 拍）/ 6 卷 / 26 个实体，素材 2 份 / 1133 字 / 1048 tokens，`missingFacts=[]`（核对「沈雾舟 / 顾潮生 / 鲸油」），成本 2 分。
- 定点去 AI 味精修探针 `pnpm check:polish` **5/5 通过**（均 `applied=true`、`factsMissing=[]`、`failures=[]`）：`stream/on/low` 9 修改/套话 21→2；`non-stream/on/high` 6/套话 21→7（空泛大词 8.3→6.2）；`stream/on/max` 10/套话 21→1；`stream/off` 8/套话 21→2；`non-stream/off` 6/套话 21→6（空泛大词 8.3→6.6）；其中 `non-stream/on/high` 与 `non-stream/off` 各有 1 条空修改对被告知拒绝，翻译腔 4→0、上帝视角 3→0、弱化副词 10.4→0.0/千字。
- 人味探针 `pnpm check:human` 4 场景全部 `severe=false`、`failures=[]`、**4 归档**：冷硬悬疑 1500–1800/流式/on/low 1737 字 / 136.5 分；都市现实 1500–1800/非流式/on/high 1803 字 / 133 分；甜宠言情 900–1200/流式/on/max 1054 字 / 128.5 分；冷硬悬疑 900–1200/非流式/off 1237 字 / 116 分；四份均无翻译腔/AI 套话/空泛大词/弱化副词/上帝视角信号。
- 伏笔焦点探针 `pnpm check:foreshadow`：`stream/on/low` 第 1 章 1246 字 / 117.5 分（25 分）、第 2 章 932 字 / 115 分（22 分）均归档，约 8.0 分钟，`mentionedOverdue=true`、`mentionedDue=true`，FS-002 按正文标 paid（paidChapter=2）、FS-001 保持 advanced；`non-stream/on/high` 首次运行第 2 章正文触发真实质量门控（R-C-07×3、SEM-02，碎纸机位置前后矛盾）未归档、未伪造归档，重跑第 1 章 1163 字 / 129.5 分（15 分）、第 2 章 921 字 / 110.5 分（14 分）均归档，约 5.4 分钟，两条伏笔均标 advanced、`mentionedOverdue=true`、`mentionedDue=true`，`failures=[]`。
- 夜航 G-C 闸门探针 `pnpm check:nightrun-gate`：`stream/on/low` 通过（约 2.9 分钟）：第 1 章 126.5 分 / 12 分归档后 `pauseReason=checkpoint`，未通过 G-C 再启动零成本零轨迹阻断，通过后续跑第 2 章 125.5 分 / 12 分归档并再次挂起，摘要 11 字段 / 交接 4 字段，`failures=[]`；`non-stream/off` 通过（约 1.6 分钟）：第 1 章 121 分 / 8 分归档后挂起、未通过 G-C 阻断，通过后续跑第 2 章 122.5 分 / 11 分但正文触发真实内容门控（R-C-07、R-C-05、N-02、R-P-05），按 `pauseReason=quality` 挂起、未伪造归档，`failures=[]`。

### 41.3 15 场景 QA 矩阵

| 场景 | 字数 / 分数 | 结果 |
| --- | --- | --- |
| `micro-300-off-nonstream` | 421 / 119.5 | 归档 |
| `tiny-600-off-nonstream` | 807 / 104 | GATED：INK_SCORE_BELOW_THRESHOLD、R-P-05 |
| `tiny-600-low-stream` | 647 / 121.5 | 归档 |
| `short-900-low-stream` | 1204 / 124.5 | 归档 |
| `short-900-high-nonstream` | 1112 / 120.5 | 归档 |
| `medium-1500-off-nonstream` | 1623 / 127.5 | GATED：N-02×2、N-29、R-P-05 |
| `medium-1500-high-stream` | 1847 / 132.5 | 归档 |
| `standard-2200-low-stream` | 2590 / 131 | 归档 |
| `standard-2200-max-stream` | 2425 / 132.5 | 归档 |
| `long-3500-low-stream` | 3371 / 126 | 归档 |
| `long-3500-high-nonstream` | 3523 / 122.5 | GATED：N-20 |
| `extralong-4800-off-nonstream` | 5217 / 128 | 归档 |
| `extralong-4800-high-stream` | 5226 / 139.5 | GATED：SEM-02 |
| `huge-8000-off-nonstream` | 7704 / 116 | GATED：R-P-05 |
| `continuity-900-low-stream-2ch` | 第 1 章 1219 / 127；第 2 章 896 / 130 | 两章归档 |

**15/15 流水线正确：10 归档 / 5 个可行动门控阻断，0 个流水线故障或伪造归档。** `INKCUBE_QA_REVISE_ROUNDS=0`，只跑首轮；脚本账面成本约 **254 分（约 ¥2.54）**，15 场景累计耗时约 **41.3 分钟**；所有阻断均保留真实原因与产物，没有为凑归档数放行。

### 41.4 测试与真实 Electron opt-in

- 测试规模：Vitest **1133 / 111**，覆盖率语句 95.3% / 分支 89.62% / 函数 97.25% / 行 96.59%；Chromium E2E **110 通过**（2.1 分钟；73 交互 + 15 验收 + 5 更新中心 + 17 视觉基线）；Electron **9 通过 + 4 个真实模型 opt-in 跳过**（1.7 分钟）。
- 真实 Electron opt-in：`opencode/chat/stream/auto/low` **4/4 通过**（19.5 分钟）：
  - 指挥台闭环：真实生成蓝图与章卡 → 接受 G-B → 从指挥台生成第 1 章并显示结果卡，通过。
  - 单章回归：131 分 / 1050 字，P0–P9 全通过并归档，成本 8 分，无 blocking code，1 条 R-P-11 advisory（机检命中已由 P4 评审复核为误报）。
  - 夜航连续 3 章：3/3 归档，得分 130.5 / 133.5 / 127，成本 34 分，`completed=3, skipped=0, paused=false`，质量台 3 章 done，62 条轨迹。
  - 夜航中断续跑：第 3 章中断后 `completed=2, paused=true`（第 3 章已发生成本 1 分，总成本 22 分）；重启后从第 3 章续跑并归档（127.5 分 / 925 字 / 22 分），最终三章 113.5 / 130 / 127.5 全部 done，成本 44 分。
- 规则包、67 码（26 blocking / 41 advisory）、15 门控、15 维 150 分与 `1.1.1` 全程未变；无数据库迁移；内置插件 12 个、智能体 YAML 8 个。

## 42. v0.1.73 全链路审查修复：Provider 终态、门控前置与跨项目隔离（2026-12-31）

v0.1.73 继续对内核/桌面主进程、引擎流水线与持久化、规则/风格/插件、Provider/Agent/SDK/导出、真实模型探针与测试 CI/文档做全量只读审查并逐项修复，同时用真实付费模型复跑 Provider 矩阵、专项探针、QA 矩阵、夜航 G-C 闸门与真实 Electron opt-in。使用 OpenCode Go（OpenAI Base `https://opencode.ai/inference/go/openai/v1`、Anthropic Base `/go/anthropic/v1`）与 `deepseek-v4.1-flash`（1,000,000 上下文 / 128,000 最大输出）；密钥仅作为进程环境变量传入，不写入仓库、文档、日志或截图。

### 42.1 代码修复与回归

- **Provider/SDK/Agent/导出**：流式缺少 `[DONE]`/`finish_reason`/`message_stop`/`response.completed` 且已有正文时抛 `INK_LLM_UNAVAILABLE`，不再把半截响应当成功；2xx 非 JSON 响应包装为 `InkError`；`400/413/422` 上下文超限映射 `INK_LLM_CONTEXT_OVERFLOW`、`401/403` 映射 `INK_LLM_AUTH_FAILED`；流式请求收到非 SSE JSON 时回退解析；Anthropic 目录翻页保留原始查询参数并更新 `after_id`；目录缺缓存价回退本地价格、`effort.supported=false` 不推断支持思考、`mergeModelCatalog` 字段级补缓存价；SDK 运行时入口公开导出 `toolArgsPass`；`AgentRuntime` 执行 `maxCallsPerChapter` 上限、共享预算取 `min(shared, agent.maxTokens)`、dispatch 失败中止兄弟并发、保留业务 `InkError` 并将非 InkError 映射为 `INK_PLUGIN_CRASHED`；EPUB `dcterms:modified` 去除毫秒。
- **引擎流水线/持久化**：人工阶段入口 `suggest/review/worldPlan/semantic/finalize/syncLedger/check/humanPolish` 在模型调用前统一做 G-C/G-B 预检，蓝图生成前检查 G-C；`ChapterStageService` 构造支持 `contextTokens`，`scoreMachine` 补齐 `platform`/`genre`/`stylePack`/`styleTargets`；`submitStage` 拒绝已归档章与非法回退；P4 评审只在 P4 阶段重算机检并保存 review；`clearRevisionRounds` 同步删除 `.bak`，手工 `saveDraft` 清空轮次而 `revise` 保留累计，`restore`/`transition` 同步清理；`qualityReport` 逾期按 `nextChapterNo`；`archive` 恢复路径 upsert `archive_digest`；`nightrun` 循环入口与跳过 done 分支补 `shouldPause`/预算检查；`import` 标题截断 200、最多 2000 章、单章 5M 字符上限；`estimateTokens` 对 CJK 标点/全角符号按保守 token 计；store 迁移要求 v1..`SCHEMA_VERSION` 文件齐全且最终 `user_version` 达标；`anchor` 跨段重复引文按段距与原偏移就近重定位；`model-json` 空 `handoff` 进入结构化修复；`trace` 请求快照统一 canonical 序列化 hash；`countParagraphs` 剥离标题行，`scoreMachine` 消费规则包 `avgSentenceLen`/`repeatNgram`/`paragraphMax`；PG-03 长段使用规则包 `paragraphMax`，PG-07 回退 `runtime.thresholds.minScore`。
- **规则/领域**：`R-C-11` 动作+说道说话人识别；`R-C-03` 相反眼直接属性/状态绑定与年龄连接词扩展；`R-C-04` 同名能力按 owner 绑定；`R-C-06` 夜间跨午夜不误报倒退；`R-C-10` 禁忌关键词触发并抑制规则复述；`R-X-03` 排除水果苹果并补品牌上下文/名人列表；`R-X-06` 同句共现并排除保护法语境；`R-F-02` 补数字/十六进制实体；`R-F-10` 补书名号/尖括号/引号括号与中英括号混用；`R-F-12` 扩展不可见控制符；`R-L-12` 移除“做作”并加混淆对模式；标题后无空行首段在规则/风格/人味统计中不再丢失；共享修辞标记排除“好像/画像/偶像”；`lintText` 共享括号/段落/扩展 HTML/控制符检查；规则包空词表显式禁用、扩展词表追加合并去重与 `wordLists` 标记、空词表不回退、`hasUnsafeRegexPattern` 覆盖嵌套量词/花括号量词/反向引用；`exemptions.allow` 与 `codes.exempt` 统一消费。
- **桌面/CLI/安全/渲染层**：打包态移除 `cwd` 的模型配置/内置市场/插件路径/SDK 源码候选并优先资源目录；插件归档校验声明大小并按条目流式累计上限（200MB）；`createKernel` 使用真实 `SecretService`；项目创建/复制/示例/恢复拒绝目标落入插件安装目录；插件下载手动处理重定向（最多 3 跳，每跳校验 HTTPS 或本地白名单地址）；插件安装串行化，权限审批移至 staging 校验之后并失败恢复旧 approvals；`closePluginRuntime` 异步等待 dispose（8s 兜底），`before-quit` 阻止一次并清理后再退出，devMode 切换等待旧内核关闭；轨迹回放超预算检查前移到成功记账之前；`PathGuard.resolve` 对真实祖先/目标路径再次执行 glob 权限校验；`llmSave` 连续持久化让 `.bak` 同步当前 Key 并清理跨 Provider 旧 Key；CLI import 做正则安全校验与 20MB 大小限制；`SettingsView` 切项目重置加载状态/`loadedProjectId`、加载前/切换中禁保存并校验 token，`App.vue` 全局快捷键尊重 IME/keyCode 229/可编辑元素/模态框，`ManuscriptView` 快捷键与阶段按钮守卫/切章重置/路由 token/卸载防护/轮询泄漏修复，`QualityView` 移除硬编码简介并补加载/错误/重试与键盘无障碍，`WorldbookView`/`CommandView`/`TraceView` 操作 token 与 busy/finally 隔离，`PipelineBoard` 本地时间，`PluginsView` 加载/错误/重试与 `[::1]` 校验，`ProseRadarView` 改文清旧分析，`GateStrip`/`ModelActivity`/`ShelfView` 补键盘入口/focus/计时与 `aria-live`。
- **探针/CI/文档**：`check-provider-matrix` 支持合法 `--json` 输出、延迟与重试；缓存探针默认 3 轮并逐轮验证第 2 章跨章命中；风格/精修/开书/人味/伏笔/夜航探针统一 `defaultResourcesDir()`、CNY 价格与缓存成本、补齐归档/字段/标签/卷数/门禁/点名断言；QA 与夜航脚本严格区分真实质量门控挂起与流水线异常；`check-scale` 以 600 章真实 P4 负载并断言查询返回 200 行；`check-release` 校验版本/CHANGELOG/README/发布说明结构与占位词；CI 安装包 artifact 缺失即失败、Release 收集校验重名与必需资产集合、缺发布说明不再回退 CHANGELOG；E2E 全局 setup 固定端口/防残留服务/清理，`serve-renderer` 对畸形 URL 返回 400，Electron 真实 spec 按 provider 解析 Key 并在启动失败时关闭 app。

### 42.2 Provider 矩阵、缓存、风格、开书、精修与人味

- Provider 矩阵：OpenAI Chat / OpenAI Responses / Anthropic Messages × 流式/非流式 × 思考 off/low/high/max + 128K 输出探测，**27/27 通过**。
- P4 风格评审 `stream/on/max`：跑偏稿 **37.5 分 / deviates / 4 条定位 R-S**（`locatedIssues=4`）；严格模式 **27.5 分 / 3 条 R-S-01/02/04（PG-14 blocking）/ gatePass=false**；贴合稿 **132 分 / aligned / 0 条 R-S / gatePass=true**；`promptHasGuidance=true`、`promptHasReferenceMetrics=true`；三段成本 5 / 7 / 9 分。
- 缓存探针 3 轮 **81.1%**（drafter 80.6% / reviewer 81.5%），两侧 `systemIdentical=true`，逐轮验证第 2 章 `cachedTokens>0`，`ok=true`。
- 开书 `stream/on/max`（无素材）：**52 秒**，3 张章卡（各 5 拍）/ 6 卷 / 22 个实体 / 8 个标签，严格模式生效，`missingFacts=[]`，G-B 待确认，成本 6 分。
- 开书 `stream/on/max`（带 2 份作者素材 `world-setting.md` / `outline.md`）：**49 秒**，3 张章卡（各 5 拍）/ 6 卷 / 21 个实体，素材 2 份 / 312 字 / 316 tokens，`missingFacts=[]`（核对「沈雾舟 / 顾潮生 / 鲸油」），严格模式生效，G-B 待确认，成本 5 分。
- 定点去 AI 味精修探针 `pnpm check:polish` **5/5 通过**（均 `applied=true`、`rejected=0`、`factsMissing=[]`、`failures=[]`）：`stream/on/low` 9 修改 / 套话 21→1（3 分）；`non-stream/on/high` 7 修改 / 套话 21→2（3 分）；`stream/on/max` 10 修改 / 套话 21→1（7 分）；`stream/off` 6 修改 / 套话 21→4（2 分）；`non-stream/off` 7 修改 / 套话 21→4（2 分）；翻译腔 4→0、上帝视角 3→0、弱化副词 10.4→0.0/千字。
- 人味探针 `pnpm check:human` 4 场景全部 `severe=false`、`failures=[]`、**4 归档**：冷硬悬疑 1500–1800/流式/on/low 1543 字 / 131 分；都市现实 1500–1800/非流式/on/high 1466 字 / 127 分；甜宠言情 900–1200/流式/on/max 1085 字 / 124.5 分；冷硬悬疑 900–1200/非流式/off 1234 字 / 121 分；四份均无翻译腔/AI 套话/空泛大词/弱化副词/上帝视角信号。
- 伏笔焦点探针 `pnpm check:foreshadow`：`stream/on/low` 第 1 章 1244 字 / 121.5 分（14 分）、第 2 章 1224 字 / 132 分（15 分）均归档（214 秒），`mentionedOverdue=true`、`mentionedDue=true`，FS-002 保持 planted（plannedPayoff=2）、FS-001 保持 advanced，`failures=[]`；`non-stream/on/high` 第 1 章 876 字 / 129 分（14 分）、第 2 章 983 字 / 121.5 分（24 分）均归档（278 秒），`mentionedOverdue=true`、`mentionedDue=true`，FS-002 标 paid（paidChapter=2）、FS-001 保持 advanced，`failures=[]`。
- 夜航 G-C 闸门探针 `pnpm check:nightrun-gate`：`stream/on/low` 通过（249 秒）：第 1 章 119.5 分 / 12 分归档后 `pauseReason=checkpoint`，未通过 G-C 再启动在循环入口零成本零轨迹阻断，通过后续跑第 2 章 134 分 / 14 分归档并再次挂起，摘要 11 字段 / 交接 4 字段（含 `subjectHash`），`failures=[]`；`non-stream/off` 通过（87 秒）：第 1 章 128.5 分 / 10 分归档后挂起、未通过 G-C 阻断，通过后续跑第 2 章 130 分 / 9 分归档并再次挂起，摘要 11 字段 / 交接 4 字段，`failures=[]`。重跑中两次模型首章触发真实质量门控未到 G-C 时脚本按真实失败退出且未伪造归档，重跑后通过并适配循环入口无 `error` 暂停行为。

### 42.3 15 场景 QA 矩阵

| 场景 | 字数 / 分数 | 结果 |
| --- | --- | --- |
| `micro-300-off-nonstream` | 436 / 124.5 | GATED：N-02 |
| `tiny-600-off-nonstream` | 792 / 118.5 | GATED：R-P-05、N-02、N-20 |
| `tiny-600-low-stream` | 726 / 130.5 | 归档 |
| `short-900-low-stream` | 1215 / 117 | 归档 |
| `short-900-high-nonstream` | 974 / 119 | GATED：N-19 |
| `medium-1500-off-nonstream` | 1490 / 113 | GATED：N-02 |
| `medium-1500-high-stream` | 1475 / 124.5 | 归档 |
| `standard-2200-low-stream` | 2677 / 136.5 | 归档 |
| `standard-2200-max-stream` | 2631 / 128.5 | 归档 |
| `long-3500-low-stream` | 3513 / 122 | 归档 |
| `long-3500-high-nonstream` | 3423 / 133 | GATED：R-C-06 |
| `extralong-4800-off-nonstream` | 4949 / 122.5 | 归档 |
| `extralong-4800-high-stream` | 4946 / 131 | 归档 |
| `huge-8000-off-nonstream` | 7884 / 105.5 | GATED：R-C-07 |
| `continuity-900-low-stream-2ch` | 第 1 章 1055 / 127.5；第 2 章 1133 / 125.25 | 第 1 章归档；第 2 章 GATED：R-C-06、N-02 |

**15/15 流水线正确：8 归档 / 7 个可行动质量门控阻断，0 个流水线故障或伪造归档。** `INKCUBE_QA_REVISE_ROUNDS=0`，只跑首轮；脚本账面成本约 **242 分（约 ¥2.42）**，15 场景累计耗时约 **35.6 分钟**；所有阻断均保留真实原因与产物，没有为凑归档数放行。

### 42.4 真实 Electron opt-in

- 真实 Electron opt-in `opencode/chat/stream/on/low` **4/4 通过**（19.5 分钟）：指挥台闭环真实生成蓝图与章卡 → 接受 G-B → 从指挥台生成第 1 章并显示结果卡通过；单章回归 124.5 分 / 884 字，P0–P9 全通过并归档，成本 15 分，无 blocking code，2 条 advisory（R-L-04、R-P-10）；夜航连续 3 章 3/3 归档（122.5 / 131 / 129.5 分，成本 48 分，`skipped=0, paused=false`，质量台 3 章 done，59 条轨迹）；夜航中断续跑第 2 章完成后中断（`completed=2, paused=true`，第 3 章已发生成本 2 分、总成本 30 分），重启后从第 3 章续跑归档（125.5 分 / 782 字 / 10 分），最终三章 126 / 123.5 / 125.5 全部 done，成本 40 分。
