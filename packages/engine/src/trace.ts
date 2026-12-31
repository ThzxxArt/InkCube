import { createHash, randomUUID } from 'node:crypto'
import {
  InkError,
  type RunEventKind,
  type TraceMessageSnapshot,
  type TraceRequestSnapshot,
  type TraceResponseSnapshot,
  type TraceRunDetail,
} from '@inkcube/contract'
import type { InkDatabase } from '@inkcube/store'
import { estimateTokens } from './context.js'

export interface TraceRunInput {
  projectId?: string | null
  chapterNo?: number | null
  agentId: string
  stage?: string | null
  model: string
  traceId?: string
}

export interface TraceRun {
  id: string
  projectId: string | null
  chapterNo: number | null
  agentId: string
  stage: string | null
  model: string
  status: string
  startedAt: string
  endedAt: string | null
  durationMs: number | null
  traceId: string
  tokensIn: number
  tokensOut: number
  cacheHitTokens: number
  costCents: number
}

export interface TraceEvent {
  seq: number
  runId: string
  traceId: string
  at: string
  kind: RunEventKind
  payload: unknown
}

export interface ChatMessageSnapshot {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string
}

export interface RequestSnapshot {
  messages: ChatMessageSnapshot[]
  model?: string
  temperature?: number
  maxOutputTokens?: number
  context_meta?: unknown
  stream?: boolean
  thinking?: unknown
  purpose?: string
}

/** 请求快照的稳定键序表示；appendRequest 与 rebuildRequest 必须共用同一序列化口径。 */
function canonicalRequest(request: RequestSnapshot): RequestSnapshot {
  return {
    messages: request.messages.map((message) => ({
      role: message.role,
      content: message.content,
    })),
    ...(request.model !== undefined ? { model: request.model } : {}),
    ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
    ...(request.maxOutputTokens !== undefined ? { maxOutputTokens: request.maxOutputTokens } : {}),
    ...(request.context_meta !== undefined ? { context_meta: request.context_meta } : {}),
    ...(request.stream !== undefined ? { stream: request.stream } : {}),
    ...(request.thinking !== undefined ? { thinking: request.thinking } : {}),
    ...(request.purpose ? { purpose: request.purpose } : {}),
  }
}

export class TraceService {
  constructor(private readonly database: InkDatabase) {}

  startRun(input: TraceRunInput): TraceRun {
    const id = randomUUID()
    const traceId = input.traceId ?? randomUUID()
    const startedAt = new Date().toISOString()
    this.database.db
      .prepare(
        `INSERT INTO run (id, project_id, chapter_no, agent_id, stage, model, status, started_at, trace_id)
         VALUES (?, ?, ?, ?, ?, ?, 'running', ?, ?)`,
      )
      .run(
        id,
        input.projectId ?? null,
        input.chapterNo ?? null,
        input.agentId,
        input.stage ?? null,
        input.model,
        startedAt,
        traceId,
      )
    return {
      id,
      projectId: input.projectId ?? null,
      chapterNo: input.chapterNo ?? null,
      agentId: input.agentId,
      stage: input.stage ?? null,
      model: input.model,
      status: 'running',
      startedAt,
      endedAt: null,
      durationMs: null,
      traceId,
      tokensIn: 0,
      tokensOut: 0,
      cacheHitTokens: 0,
      costCents: 0,
    }
  }

  finishRun(
    runId: string,
    status: 'ok' | 'failed' | 'aborted',
    usage?: { tokensIn?: number; tokensOut?: number; cacheHitTokens?: number; costCents?: number },
  ): void {
    this.database.db
      .prepare(
        `UPDATE run SET status = ?, ended_at = ?, tokens_in = COALESCE(?, tokens_in),
         tokens_out = COALESCE(?, tokens_out), cache_hit_tokens = COALESCE(?, cache_hit_tokens),
         cost_cents = COALESCE(?, cost_cents) WHERE id = ?`,
      )
      .run(
        status,
        new Date().toISOString(),
        usage?.tokensIn ?? null,
        usage?.tokensOut ?? null,
        usage?.cacheHitTokens ?? null,
        usage?.costCents ?? null,
        runId,
      )
  }

  retargetModel(runId: string, model: string): void {
    this.database.db.prepare('UPDATE run SET model = ? WHERE id = ?').run(model, runId)
  }

  append(runId: string, kind: RunEventKind, payload: unknown): TraceEvent {
    const run = this.getRun(runId)
    if (!run) throw new InkError('INK_PROJECT_NOT_FOUND', `run 不存在：${runId}`)
    const at = new Date().toISOString()
    const result = this.database.db
      .prepare(
        `INSERT INTO run_event (run_id, trace_id, at, kind, payload_json, payload_bytes)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        runId,
        run.traceId,
        at,
        kind,
        JSON.stringify(payload),
        Buffer.byteLength(JSON.stringify(payload)),
      )
    return {
      seq: Number(result.lastInsertRowid),
      runId,
      traceId: run.traceId,
      at,
      kind,
      payload,
    }
  }

  appendRequest(runId: string, request: RequestSnapshot): TraceEvent {
    const canonical = canonicalRequest(request)
    for (const message of canonical.messages) {
      this.append(runId, message.role, { content: message.content })
    }
    return this.append(runId, 'inject', {
      kind: 'request',
      ...(canonical.model !== undefined ? { model: canonical.model } : {}),
      ...(canonical.temperature !== undefined ? { temperature: canonical.temperature } : {}),
      ...(canonical.maxOutputTokens !== undefined
        ? { maxOutputTokens: canonical.maxOutputTokens }
        : {}),
      ...(canonical.context_meta !== undefined ? { context_meta: canonical.context_meta } : {}),
      ...(canonical.stream !== undefined ? { stream: canonical.stream } : {}),
      ...(canonical.thinking !== undefined ? { thinking: canonical.thinking } : {}),
      ...(canonical.purpose ? { purpose: canonical.purpose } : {}),
      requestHash: hash(JSON.stringify(canonical)),
    })
  }

  since(seq: number): TraceEvent[] {
    const rows = this.database.db
      .prepare('SELECT * FROM run_event WHERE seq > ? ORDER BY seq LIMIT 1000')
      .all(seq) as Array<{
      seq: number
      run_id: string
      trace_id: string
      at: string
      kind: RunEventKind
      payload_json: string
    }>
    return rows.map((row) => ({
      seq: row.seq,
      runId: row.run_id,
      traceId: row.trace_id,
      at: row.at,
      kind: row.kind,
      payload: JSON.parse(row.payload_json) as unknown,
    }))
  }

  getRun(runId: string): TraceRun | undefined {
    const row = this.database.db.prepare('SELECT * FROM run WHERE id = ?').get(runId) as
      RunRow | undefined
    return row ? rowToRun(row) : undefined
  }

  listRuns(projectId?: string): TraceRun[] {
    const rows = (
      projectId
        ? this.database.db
            .prepare('SELECT * FROM run WHERE project_id = ? ORDER BY started_at DESC')
            .all(projectId)
        : this.database.db.prepare('SELECT * FROM run ORDER BY started_at DESC').all()
    ) as RunRow[]
    return rows.map(rowToRun)
  }

  events(runId: string): TraceEvent[] {
    return this.eventsFor(runId)
  }

  rebuildRequest(runId: string): RequestSnapshot {
    const events = this.eventsFor(runId)
    const requestIndex = events.findLastIndex(
      (event) =>
        event.kind === 'inject' && (event.payload as { kind?: string })?.kind === 'request',
    )
    const scoped = requestIndex >= 0 ? events.slice(0, requestIndex + 1) : events
    const messages: ChatMessageSnapshot[] = []
    for (const event of scoped) {
      if (
        event.kind === 'system' ||
        event.kind === 'user' ||
        event.kind === 'assistant' ||
        event.kind === 'tool'
      ) {
        const content = (event.payload as { content?: string } | undefined)?.content
        // 空字符串消息也属于原请求的一部分；丢弃会让重建 hash 与 appendRequest 不一致。
        if (typeof content === 'string') messages.push({ role: event.kind, content })
      }
    }
    const requestEvent =
      requestIndex >= 0
        ? events[requestIndex]
        : scoped.filter((event) => event.kind === 'inject').at(-1)
    const meta = requestEvent?.payload as
      | {
          model?: string
          temperature?: number
          maxOutputTokens?: number
          context_meta?: unknown
          stream?: boolean
          thinking?: unknown
          purpose?: string
        }
      | undefined
    return {
      messages,
      model: meta?.model,
      temperature: meta?.temperature,
      maxOutputTokens: meta?.maxOutputTokens,
      ...(meta?.context_meta !== undefined ? { context_meta: meta.context_meta } : {}),
      ...(meta?.stream !== undefined ? { stream: meta.stream } : {}),
      ...(meta?.thinking !== undefined ? { thinking: meta.thinking } : {}),
      ...(meta?.purpose ? { purpose: meta.purpose } : {}),
    }
  }

  detail(runId: string): TraceRunDetail {
    const run = this.getRun(runId)
    if (!run) throw new InkError('INK_PROJECT_NOT_FOUND', `run 不存在：${runId}`)
    const events = this.eventsFor(runId)
    const requestIndex = events.findLastIndex(
      (event) =>
        event.kind === 'inject' && (event.payload as { kind?: string })?.kind === 'request',
    )
    const request = requestIndex >= 0 ? requestDetail(events.slice(0, requestIndex + 1)) : null
    const response = responseDetail(events)
    return { run, request, response, events }
  }

  report(runId: string): string {
    const detail = this.detail(runId)
    const { run, request, response, events } = detail
    const lines = [
      `# InkCube Run 报告`,
      '',
      `- runId：${run.id}`,
      `- traceId：${run.traceId}`,
      `- agent：${run.agentId}`,
      `- stage：${run.stage ?? '—'}`,
      `- chapter：${run.chapterNo ?? '—'}`,
      `- model：${run.model}`,
      `- status：${run.status}`,
      `- startedAt：${run.startedAt}`,
      `- endedAt：${run.endedAt ?? '—'}`,
      `- durationMs：${run.durationMs ?? '—'}`,
      `- tokensIn：${run.tokensIn}`,
      `- tokensOut：${run.tokensOut}`,
      `- cacheHitTokens：${run.cacheHitTokens}`,
      `- costCents：${run.costCents}`,
      `- events：${events.length}`,
      '',
    ]
    if (request) {
      lines.push(
        '## 模型调用',
        '',
        `- purpose：${request.purpose ?? '—'}`,
        `- model：${request.model ?? run.model}`,
        `- temperature：${request.temperature ?? '—'}`,
        `- maxOutputTokens：${request.maxOutputTokens ?? '—'}`,
        `- stream：${request.stream === undefined ? '—' : String(request.stream)}`,
        `- inputChars：${request.inputChars}`,
        `- estimatedTokens：${request.estimatedTokens}`,
        `- requestHash：${request.requestHash ?? '—'}`,
        '',
        '### 输入消息',
        '',
      )
      for (const message of request.messages) {
        lines.push(
          `#### ${message.role}`,
          '',
          '~~~text',
          message.content,
          '~~~',
          '',
          `- chars：${message.chars} · estimatedTokens：${message.estimatedTokens}`,
          '',
        )
      }
      const meta = asRecord(request.contextMeta)
      if (meta) {
        const included = Array.isArray(meta.included) ? meta.included.length : 0
        const dropped = Array.isArray(meta.dropped) ? meta.dropped.length : 0
        const truncated = Array.isArray(meta.truncated) ? meta.truncated.length : 0
        lines.push(
          '### 上下文装配',
          '',
          `- included：${included}`,
          `- dropped：${dropped}`,
          `- truncated：${truncated}`,
          '',
        )
      }
    }
    if (response) {
      lines.push(
        '### 输出',
        '',
        '~~~text',
        response.text || '（空）',
        '~~~',
        '',
        `- finishReason：${response.finishReason ?? '—'}`,
        `- outputChars：${response.outputChars}`,
        `- responseHash：${response.responseHash ?? '—'}`,
      )
      const usage = response.usage
      if (usage) {
        lines.push(
          `- usage：prompt ${usage.promptTokens ?? '—'} / completion ${usage.completionTokens ?? '—'} / reasoning ${usage.reasoningTokens ?? '—'} / cached ${usage.cachedTokens ?? '—'}`,
        )
      }
      if (response.reasoning) {
        lines.push('', '#### 推理内容', '', '~~~text', response.reasoning, '~~~')
      }
      if (response.error) {
        lines.push(
          '',
          '### 错误',
          '',
          `- message：${response.error.message}`,
          `- code：${response.error.code ?? '—'}`,
        )
      }
      lines.push('')
    }
    lines.push('## 事件流', '', '| seq | at | kind | payload |', '| --- | --- | --- | --- |')
    for (const event of events) {
      const payload = JSON.stringify(event.payload).replaceAll('|', '\\|').slice(0, 600)
      lines.push(`| ${event.seq} | ${event.at} | ${event.kind} | ${payload} |`)
    }
    lines.push('')
    return lines.join('\n')
  }

  assertInvariant(runId: string): void {
    const request = this.rebuildRequest(runId)
    const events = this.eventsFor(runId)
    // 空输出重试成功等事件也走 inject，但只有 kind === 'request' 才是请求快照。
    const requestEvent = events
      .filter(
        (event) =>
          event.kind === 'inject' && (event.payload as { kind?: string })?.kind === 'request',
      )
      .at(-1)
    const storedHash = (requestEvent?.payload as { requestHash?: string } | undefined)?.requestHash
    if (!storedHash) {
      // 归档/门控等引擎事务 run 不包含模型请求，INV-TRACE 不适用。
      const hasModelEvent = events.some((event) =>
        ['system', 'user', 'assistant', 'reasoning', 'tool'].includes(event.kind),
      )
      if (!hasModelEvent) return
      throw new InkError('INK_SCHEMA_DIGEST_MISMATCH', '缺少请求快照')
    }
    if (storedHash !== hash(JSON.stringify(canonicalRequest(request)))) {
      throw new InkError('INK_SCHEMA_DIGEST_MISMATCH', 'INV-TRACE 重建请求不一致')
    }
  }

  replay(runId: string): string {
    const run = this.getRun(runId)
    if (!run) throw new InkError('INK_PROJECT_NOT_FOUND', `run 不存在：${runId}`)
    const next = this.startRun({
      projectId: run.projectId,
      chapterNo: run.chapterNo,
      agentId: run.agentId,
      stage: run.stage,
      model: run.model,
    })
    for (const event of this.eventsFor(runId)) {
      this.append(next.id, event.kind, event.payload)
    }
    return next.id
  }

  fork(runId: string, atSeq: number): string {
    const run = this.getRun(runId)
    if (!run) throw new InkError('INK_PROJECT_NOT_FOUND', `run 不存在：${runId}`)
    const next = this.startRun({
      projectId: run.projectId,
      chapterNo: run.chapterNo,
      agentId: run.agentId,
      stage: run.stage,
      model: run.model,
    })
    for (const event of this.eventsFor(runId).filter((item) => item.seq <= atSeq)) {
      this.append(next.id, event.kind, event.payload)
    }
    return next.id
  }

  assertSequence(): void {
    // 必须检查全表；since(0) 有 1000 条上限，无法覆盖 10 万事件的长跑项目。
    const events = this.database.db
      .prepare('SELECT seq FROM run_event ORDER BY seq')
      .all() as Array<{ seq: number }>
    for (let index = 1; index < events.length; index += 1) {
      const previous = events[index - 1]
      const current = events[index]
      if (previous && current && current.seq !== previous.seq + 1) {
        throw new InkError('INK_SCHEMA_DIGEST_MISMATCH', 'INV-SEQ 事件序列断洞')
      }
    }
  }

  private eventsFor(runId: string): TraceEvent[] {
    const rows = this.database.db
      .prepare('SELECT * FROM run_event WHERE run_id = ? ORDER BY seq')
      .all(runId) as Array<{
      seq: number
      run_id: string
      trace_id: string
      at: string
      kind: RunEventKind
      payload_json: string
    }>
    return rows.map((row) => ({
      seq: row.seq,
      runId: row.run_id,
      traceId: row.trace_id,
      at: row.at,
      kind: row.kind,
      payload: JSON.parse(row.payload_json) as unknown,
    }))
  }
}

function requestDetail(events: TraceEvent[]): TraceRequestSnapshot {
  const requestEvent = events.filter((event) => event.kind === 'inject').at(-1)
  const payload = asRecord(requestEvent?.payload)
  const messages: TraceMessageSnapshot[] = []
  for (const event of events) {
    if (
      event.kind !== 'system' &&
      event.kind !== 'user' &&
      event.kind !== 'assistant' &&
      event.kind !== 'tool'
    ) {
      continue
    }
    const content = asString(asRecord(event.payload)?.content)
    if (!content) continue
    messages.push({
      role: event.kind,
      content,
      chars: content.length,
      estimatedTokens: estimateTokens(content),
    })
  }
  return {
    messages,
    ...(asString(payload?.model) ? { model: asString(payload?.model) } : {}),
    ...(asNumber(payload?.temperature) !== undefined
      ? { temperature: asNumber(payload?.temperature) }
      : {}),
    ...(asNumber(payload?.maxOutputTokens) !== undefined
      ? { maxOutputTokens: asNumber(payload?.maxOutputTokens) }
      : {}),
    ...(typeof payload?.stream === 'boolean' ? { stream: payload.stream } : {}),
    ...(payload?.thinking !== undefined ? { thinking: payload.thinking } : {}),
    ...(asString(payload?.purpose) ? { purpose: asString(payload?.purpose) } : {}),
    ...(payload?.context_meta !== undefined ? { contextMeta: payload.context_meta } : {}),
    ...(asString(payload?.requestHash) ? { requestHash: asString(payload?.requestHash) } : {}),
    inputChars: messages.reduce((sum, message) => sum + message.chars, 0),
    estimatedTokens: messages.reduce((sum, message) => sum + message.estimatedTokens, 0),
  }
}

function responseDetail(events: TraceEvent[]): TraceResponseSnapshot | null {
  const assistant = events.filter((event) => event.kind === 'assistant').at(-1)
  const error = events.filter((event) => event.kind === 'error').at(-1)
  if (!assistant && !error) return null
  const payload = asRecord(assistant?.payload)
  const errorPayload = asRecord(error?.payload)
  const text = asString(payload?.content)
  const reasoning = asString(payload?.reasoning)
  const finishReason = asString(payload?.finishReason)
  const usage = usageDetail(payload?.usage)
  return {
    text,
    reasoning,
    ...(finishReason ? { finishReason } : {}),
    responseHash: hash(JSON.stringify({ text, reasoning, finishReason })),
    ...(usage ? { usage } : {}),
    ...(errorPayload
      ? {
          error: {
            message: asString(errorPayload.message) || '模型调用失败',
            ...(asString(errorPayload.code) ? { code: asString(errorPayload.code) } : {}),
            ...(errorPayload.details !== undefined ? { details: errorPayload.details } : {}),
          },
        }
      : {}),
    outputChars: text.length,
    reasoningChars: reasoning.length,
  }
}

function usageDetail(value: unknown): TraceResponseSnapshot['usage'] | undefined {
  const usage = asRecord(value)
  if (!usage) return undefined
  const promptTokens = asNumber(usage.promptTokens)
  const completionTokens = asNumber(usage.completionTokens)
  const totalTokens = asNumber(usage.totalTokens)
  const reasoningTokens = asNumber(usage.reasoningTokens)
  const cachedTokens = asNumber(usage.cachedTokens)
  if (
    promptTokens === undefined &&
    completionTokens === undefined &&
    totalTokens === undefined &&
    reasoningTokens === undefined &&
    cachedTokens === undefined
  ) {
    return undefined
  }
  return {
    ...(promptTokens !== undefined ? { promptTokens } : {}),
    ...(completionTokens !== undefined ? { completionTokens } : {}),
    ...(totalTokens !== undefined ? { totalTokens } : {}),
    ...(reasoningTokens !== undefined ? { reasoningTokens } : {}),
    ...(cachedTokens !== undefined ? { cachedTokens } : {}),
  }
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function asNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

interface RunRow {
  id: string
  project_id: string | null
  chapter_no: number | null
  agent_id: string
  stage: string | null
  model: string
  status: string
  started_at: string
  ended_at: string | null
  tokens_in: number | null
  tokens_out: number | null
  cache_hit_tokens: number | null
  cost_cents: number | null
  trace_id: string
}

function rowToRun(row: RunRow): TraceRun {
  const started = Date.parse(row.started_at)
  const ended = row.ended_at ? Date.parse(row.ended_at) : null
  return {
    id: row.id,
    projectId: row.project_id,
    chapterNo: row.chapter_no,
    agentId: row.agent_id,
    stage: row.stage,
    model: row.model,
    status: row.status,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    durationMs:
      ended !== null && Number.isFinite(started) && Number.isFinite(ended)
        ? Math.max(0, ended - started)
        : null,
    traceId: row.trace_id,
    tokensIn: row.tokens_in ?? 0,
    tokensOut: row.tokens_out ?? 0,
    cacheHitTokens: row.cache_hit_tokens ?? 0,
    costCents: row.cost_cents ?? 0,
  }
}
