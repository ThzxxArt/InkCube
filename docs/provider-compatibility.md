# Provider 真实接口实测矩阵

> 实测日期：2026-12-05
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
- 两个模型上下文：**1M**；最大输出按 InkCube 配置固定为 **128K**（不采用目录里的 384K/131072 差异）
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

## 6. 结论边界

- 以上只代表该网关在实测日的行为，不代表 DeepSeek / OpenAI / Anthropic 官方端点。
- 官方端点各自有模型级能力差异，例如部分 GPT-6.1 Sol 不支持 `none/minimal`，部分 Claude 5.5 不接受 `thinking.disabled`。
- 没有真实 Key 的模型/端点不做“已验证”声明；设置页“测试连接”会对当前配置真实发送一次非流式与一次流式补全。
