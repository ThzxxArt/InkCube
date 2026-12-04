export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface CompletionRequest {
  model: string
  messages: ChatMessage[]
  temperature?: number
  maxTokens?: number
  signal?: AbortSignal
}

export interface CompletionResponse {
  text: string
  finishReason: string | null
  usage?: {
    promptTokens: number
    completionTokens: number
    totalTokens: number
  }
}

export interface ProviderTransport {
  listModels(): Promise<string[]>
  complete(request: CompletionRequest): Promise<CompletionResponse>
}

export interface BaseProviderOptions {
  apiKey: string
  baseUrl?: string
  fetchImpl?: typeof fetch
  headers?: Record<string, string>
}

export function trimBaseUrl(value: string): string {
  return value.replace(/\/+$/u, '')
}

export function modelIds(payload: unknown): string[] {
  const data = (payload as { data?: unknown }).data
  if (!Array.isArray(data)) return []
  return data
    .map((item) =>
      item && typeof item === 'object' ? String((item as { id?: unknown }).id ?? '') : '',
    )
    .filter((id) => id.length > 0)
}
