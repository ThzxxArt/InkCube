import { createHash, randomUUID } from 'node:crypto'
import { InkError, type RunEventKind } from '@inkcube/contract'
import type { InkDatabase } from '@inkcube/store'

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
  traceId: string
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
      traceId,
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
    for (const message of request.messages) {
      this.append(runId, message.role, { content: message.content })
    }
    return this.append(runId, 'inject', {
      kind: 'request',
      model: request.model,
      temperature: request.temperature,
      maxOutputTokens: request.maxOutputTokens,
      context_meta: request.context_meta,
      stream: request.stream,
      thinking: request.thinking,
      requestHash: hash(JSON.stringify(request)),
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
      | {
          id: string
          project_id: string | null
          chapter_no: number | null
          agent_id: string
          stage: string | null
          model: string
          status: string
          started_at: string
          ended_at: string | null
          trace_id: string
        }
      | undefined
    return row ? rowToRun(row) : undefined
  }

  listRuns(projectId?: string): TraceRun[] {
    const rows = (
      projectId
        ? this.database.db
            .prepare('SELECT * FROM run WHERE project_id = ? ORDER BY started_at DESC')
            .all(projectId)
        : this.database.db.prepare('SELECT * FROM run ORDER BY started_at DESC').all()
    ) as Array<{
      id: string
      project_id: string | null
      chapter_no: number | null
      agent_id: string
      stage: string | null
      model: string
      status: string
      started_at: string
      ended_at: string | null
      trace_id: string
    }>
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
        if (content) messages.push({ role: event.kind, content })
      }
    }
    const requestEvent = scoped.filter((event) => event.kind === 'inject').at(-1)
    const meta = requestEvent?.payload as
      | {
          model?: string
          temperature?: number
          maxOutputTokens?: number
          context_meta?: unknown
          stream?: boolean
          thinking?: unknown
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
    }
  }

  report(runId: string): string {
    const run = this.getRun(runId)
    if (!run) throw new InkError('INK_PROJECT_NOT_FOUND', `run 不存在：${runId}`)
    const events = this.events(runId)
    const lines = [
      `# InkCube Run 报告`,
      '',
      `- runId：${run.id}`,
      `- traceId：${run.traceId}`,
      `- agent：${run.agentId}`,
      `- stage：${run.stage ?? '—'}`,
      `- model：${run.model}`,
      `- status：${run.status}`,
      `- startedAt：${run.startedAt}`,
      `- endedAt：${run.endedAt ?? '—'}`,
      `- events：${events.length}`,
      '',
      '## 事件流',
      '',
      '| seq | at | kind | payload |',
      '| --- | --- | --- | --- |',
    ]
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
    const requestEvent = events.filter((event) => event.kind === 'inject').at(-1)
    const storedHash = (requestEvent?.payload as { requestHash?: string } | undefined)?.requestHash
    if (!storedHash) {
      // 归档/门控等引擎事务 run 不包含模型请求，INV-TRACE 不适用。
      const hasModelEvent = events.some((event) =>
        ['system', 'user', 'assistant', 'reasoning', 'tool'].includes(event.kind),
      )
      if (!hasModelEvent) return
      throw new InkError('INK_SCHEMA_DIGEST_MISMATCH', '缺少请求快照')
    }
    if (storedHash !== hash(JSON.stringify(request))) {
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

function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

function rowToRun(row: {
  id: string
  project_id: string | null
  chapter_no: number | null
  agent_id: string
  stage: string | null
  model: string
  status: string
  started_at: string
  ended_at: string | null
  trace_id: string
}): TraceRun {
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
    traceId: row.trace_id,
  }
}
