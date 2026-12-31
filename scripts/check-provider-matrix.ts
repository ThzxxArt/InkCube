#!/usr/bin/env node
/**
 * 真实 Provider 场景矩阵：OpenAI Chat / Responses / Anthropic Messages ×
 * 流式/非流式 × 思考关闭/开启（low/high/max）+ 模型输出上限探测
 * （OpenCode Go 128K / DeepSeek 384K）。
 *
 * 仅显式提供真实 Key 时运行；默认不进入 CI。输出不包含密钥与请求正文。
 */
import {
  createAnthropicCompatibleProvider,
  createDeepSeekProvider,
  createOpenCodeProvider,
  type CompletionRequest,
  type CompletionResponse,
  type ProviderTransport,
} from '../packages/providers/src/index.js'

interface Scenario {
  id: string
  stream: boolean
  thinking: CompletionRequest['thinking']
  maxTokens?: number
}

interface MatrixResult {
  family: string
  scenario: string
  stream: boolean
  ok: boolean
  elapsedMs: number
  textChars: number
  reasoningChars: number
  textDeltas: number
  reasoningDeltas: number
  finishReason: string | null
  usage: CompletionResponse['usage'] | null
  error?: string
}

const matrixProvider =
  process.env['INKCUBE_MATRIX_PROVIDER']?.trim() === 'opencode' ? 'opencode' : 'deepseek'
// 按 provider 优先取对应 Key，避免把 DeepSeek Key 发往 OpenCode 端点（或反之）。
const apiKey =
  matrixProvider === 'opencode'
    ? process.env['OPENCODE_API_KEY']?.trim() || process.env['INKCUBE_LLM_API_KEY']?.trim() || ''
    : process.env['DEEPSEEK_API_KEY']?.trim() || process.env['INKCUBE_LLM_API_KEY']?.trim() || ''
if (!apiKey) {
  process.stderr.write(
    matrixProvider === 'opencode'
      ? '缺少 OPENCODE_API_KEY / INKCUBE_LLM_API_KEY；跳过真实矩阵\n'
      : '缺少 DEEPSEEK_API_KEY / INKCUBE_LLM_API_KEY；跳过真实矩阵\n',
  )
  process.exit(2)
}

const model =
  process.env['INKCUBE_MATRIX_MODEL']?.trim() ||
  (matrixProvider === 'opencode' ? 'deepseek-v4.1-flash' : 'deepseek-flash')
const baseUrl =
  process.env['INKCUBE_MATRIX_BASE']?.trim() ||
  (matrixProvider === 'opencode'
    ? 'https://opencode.ai/inference/go/openai/v1'
    : 'https://api.deepseek.com')
const anthropicBase =
  process.env['INKCUBE_MATRIX_ANTHROPIC_BASE']?.trim() ||
  (matrixProvider === 'opencode'
    ? 'https://opencode.ai/inference/go/anthropic/v1'
    : 'https://api.deepseek.com/anthropic')
const maxTokensProbe = Number(
  process.env['INKCUBE_MATRIX_MAX_TOKENS'] ?? (matrixProvider === 'opencode' ? 128_000 : 393_216),
)
const sessionId = process.env['INKCUBE_MATRIX_SESSION']?.trim()
const delayMs = Math.max(0, Number(process.env['INKCUBE_MATRIX_DELAY_MS'] ?? 0) || 0)
const jsonOutput = process.argv.includes('--json')

const scenarios: Scenario[] = []
for (const stream of [false, true]) {
  scenarios.push({
    id: `off/${stream ? 'stream' : 'non-stream'}`,
    stream,
    thinking: { mode: 'off', effort: 'none', budgetTokens: null, display: 'summarized' },
  })
  for (const effort of ['low', 'high', 'max'] as const) {
    scenarios.push({
      id: `on/${effort}/${stream ? 'stream' : 'non-stream'}`,
      stream,
      thinking: { mode: 'on', effort, budgetTokens: null, display: 'summarized' },
    })
  }
}
scenarios.push({
  id: `off/${Math.round(maxTokensProbe / 1000)}k-max-tokens/stream`,
  stream: true,
  maxTokens: maxTokensProbe,
  thinking: { mode: 'off', effort: 'none', budgetTokens: null, display: 'summarized' },
})

async function runFamily(family: string, provider: ProviderTransport): Promise<MatrixResult[]> {
  const results: MatrixResult[] = []
  for (const scenario of scenarios) {
    if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs))
    let textDeltas = 0
    let reasoningDeltas = 0
    const started = Date.now()
    try {
      const response = await provider.complete({
        model,
        messages: [{ role: 'user', content: '只回复两个字：可用。不要解释。' }],
        maxTokens: scenario.maxTokens ?? 32_768,
        temperature: 0.2,
        stream: scenario.stream,
        thinking: scenario.thinking,
        // 非流式也挂 onDelta：必须仍然聚合为一次 text，不能偷偷切到 SSE。
        onDelta: (event) => {
          if (event.type === 'text') textDeltas += 1
          else reasoningDeltas += 1
        },
      })
      const ok = response.text.trim().length > 0
      if (!ok) throw new Error('模型未返回可用文本')
      if (!scenario.stream && textDeltas !== 1) {
        throw new Error(`非流式应只回放 1 次聚合正文增量，实际 ${textDeltas} 次`)
      }
      if (scenario.stream && textDeltas < 1) {
        throw new Error('流式未收到正文增量')
      }
      if (scenario.thinking?.mode === 'off' && (response.reasoning?.length ?? 0) > 0) {
        throw new Error('关闭思考后仍返回 reasoning 内容')
      }
      if (scenario.thinking?.mode === 'off' && (response.usage?.reasoningTokens ?? 0) > 0) {
        throw new Error('关闭思考后 reasoningTokens > 0')
      }
      if (response.usage && response.usage.promptTokens <= 0) {
        throw new Error('usage.promptTokens 未返回；成本与预算会失真')
      }
      results.push({
        family,
        scenario: scenario.id,
        stream: scenario.stream,
        ok: true,
        elapsedMs: Date.now() - started,
        textChars: response.text.length,
        reasoningChars: response.reasoning?.length ?? 0,
        textDeltas,
        reasoningDeltas,
        finishReason: response.finishReason,
        usage: response.usage ?? null,
      })
    } catch (error) {
      results.push({
        family,
        scenario: scenario.id,
        stream: scenario.stream,
        ok: false,
        elapsedMs: Date.now() - started,
        textChars: 0,
        reasoningChars: 0,
        textDeltas,
        reasoningDeltas,
        finishReason: null,
        usage: null,
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }
  return results
}

async function main(): Promise<number> {
  const common = {
    apiKey,
    requestPolicy: {
      timeoutMs: 600_000,
      catalogTimeoutMs: 30_000,
      maxRetries: Math.max(0, Number(process.env['INKCUBE_MATRIX_RETRIES'] ?? 2) || 0),
      retryDelayMs: 1200,
    },
  }
  const families: Array<[string, ProviderTransport]> =
    matrixProvider === 'opencode'
      ? [
          [
            'opencode-chat',
            createOpenCodeProvider({
              ...common,
              baseUrl,
              family: 'openai',
              ...(sessionId ? { sessionId } : {}),
            }),
          ],
          [
            'opencode-responses',
            createOpenCodeProvider({
              ...common,
              baseUrl,
              family: 'openai-responses',
              ...(sessionId ? { sessionId } : {}),
            }),
          ],
          [
            'opencode-anthropic',
            createOpenCodeProvider({
              ...common,
              baseUrl: anthropicBase,
              family: 'anthropic',
              ...(sessionId ? { sessionId } : {}),
            }),
          ],
        ]
      : [
          ['deepseek-chat', createDeepSeekProvider({ ...common, baseUrl, mode: 'chat' })],
          ['deepseek-responses', createDeepSeekProvider({ ...common, baseUrl, mode: 'responses' })],
          [
            'anthropic-messages',
            createAnthropicCompatibleProvider({
              ...common,
              baseUrl: anthropicBase,
              apiVersion: '2026-10-21',
              authScheme: 'bearer',
            }),
          ],
        ]
  const results: MatrixResult[] = []
  for (const [family, provider] of families) {
    results.push(...(await runFamily(family, provider)))
  }
  const failed = results.filter((result) => !result.ok)
  if (jsonOutput) {
    process.stdout.write(
      `${JSON.stringify(
        {
          model,
          baseUrl,
          anthropicBase,
          total: results.length,
          passed: results.length - failed.length,
          failed: failed.length,
          results,
        },
        null,
        2,
      )}\n`,
    )
  } else {
    for (const result of results) {
      const usage = result.usage
        ? ` in=${result.usage.promptTokens} out=${result.usage.completionTokens} reasoning=${result.usage.reasoningTokens ?? 0}`
        : ''
      process.stdout.write(
        `[${result.ok ? 'OK' : 'FAIL'}] ${result.family} · ${result.scenario} · ${result.elapsedMs}ms · text=${result.textChars} reasoning=${result.reasoningChars} deltas=${result.textDeltas}/${result.reasoningDeltas}${usage}${result.error ? ` · ${result.error}` : ''}\n`,
      )
    }
    process.stdout.write(`\n矩阵：${results.length - failed.length}/${results.length} 通过\n`)
  }
  return failed.length === 0 ? 0 : 1
}

main().then(
  (code) => {
    process.exitCode = code
  },
  (error) => {
    process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`)
    process.exitCode = 1
  },
)
