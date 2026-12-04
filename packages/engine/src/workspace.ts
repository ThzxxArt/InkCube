import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { InkError, RULEPACK_VERSION } from '@inkcube/contract'
import type {
  BriefInfo,
  BlueprintGateStatus,
  ChapterPlanInput,
  ChapterRevisionSummary,
  ChapterSnapshotFile,
  CheckpointSettings,
  CheckpointStatus,
  CheckpointSample,
  CreateProjectInput,
  ForeshadowLedgerRow,
  GateReport,
  LedgerConflict,
  OutlineRow,
  PipelineStage,
  ProjectSummary,
  ReviewDetail,
  Stage,
  WorldEntity,
  WorldEntityInput,
} from '@inkcube/contract'
import {
  assertLegalTransition,
  countChars,
  computeScore,
  extractChapterTitle,
  STAGE_INDEX,
} from '@inkcube/domain'
import { detectAll, type LedgerSnapshot } from '@inkcube/rules'
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml'
import { ArchiveService } from './archive.js'
import { CostService, type CostBudgets } from './cost.js'
import { evaluateGates, type GateReview } from './gates.js'
import type { RawChapter } from './import.js'
import type { NightRunReport } from './nightrun.js'
import { buildQualityReport, type QualityReportIssue } from './quality-report.js'
import { scoreMachine } from './scoring.js'
import { searchProject, type SearchHit } from './search.js'
import { ProjectService, type ProjectHandle } from './project.js'
import { TraceService, type TraceEvent, type TraceRun } from './trace.js'

export interface ChapterSnapshot {
  projectId: string
  chapterNo: number
  title: string
  text: string
  status: string
  wordCount: number
  score: number | null
  contentHash: string | null
}

export interface QualityRow {
  chapterNo: number
  title: string
  status: string
  wordCount: number
  score: number | null
  blockingCount: number
}

export interface ProjectSettings {
  wordsMin: number
  wordsMax: number
  minScore: number
  budgetCents: number
}

export interface LedgerDeltaOperation {
  op:
    | 'entity.upsert'
    | 'item.upsert'
    | 'foreshadow.upsert'
    | 'timeline.add'
    | 'faction.upsert'
    | 'power.upsert'
    | 'address.upsert'
  [key: string]: unknown
}

export interface LedgerDeltaResult {
  entities: number
  items: number
  foreshadows: number
  timeline: number
  factions: number
  powers: number
  addresses: number
  deltaPath: string
}

export class WorkspaceService {
  private readonly handles = new Map<string, ProjectHandle>()
  private readonly projects = new ProjectService()
  private readonly resourcesDir: string

  constructor(
    private readonly shelfPath: string,
    options: { resourcesDir?: string } = {},
  ) {
    this.resourcesDir = options.resourcesDir ?? resolve('resources')
    mkdirSync(dirname(shelfPath), { recursive: true })
  }

  list(): ProjectSummary[] {
    return this.shelfRoots()
      .map((root) => {
        try {
          return this.projects.summary(root)
        } catch (error) {
          console.error(
            `[inkcube] project list skipped: ${root}: ${
              error instanceof Error ? (error.stack ?? error.message) : String(error)
            }`,
          )
          return null
        }
      })
      .filter((item): item is ProjectSummary => item !== null)
  }

  create(input: CreateProjectInput): ProjectSummary {
    const handle = this.projects.create(input)
    this.handles.set(handle.rootPath, handle)
    this.register(handle.rootPath)
    return this.projects.summary(handle.rootPath)
  }

  open(rootPathInput: string): ProjectSummary {
    const { root } = this.handleFor(rootPathInput)
    return this.projects.summary(root)
  }
  close(rootPathInput: string): void {
    const root = resolve(rootPathInput)
    const handle = this.handles.get(root)
    if (handle) {
      handle.close()
      this.handles.delete(root)
    }
  }

  closeAll(): void {
    for (const root of [...this.handles.keys()]) this.close(root)
  }

  rootFor(projectId: string): string | undefined {
    return this.shelfRoots().find((root) => {
      try {
        return this.projects.summary(root).id === projectId
      } catch {
        return false
      }
    })
  }

  openByProjectId(projectId: string): string {
    const root = this.rootFor(projectId)
    if (!root) throw new InkError('INK_PROJECT_NOT_FOUND', `项目不存在：${projectId}`)
    this.handleFor(root)
    return root
  }

  readChapter(rootPathInput: string, chapterNo: number): ChapterSnapshot {
    const { root, handle } = this.handleFor(rootPathInput)
    const row = handle.database.db
      .prepare(
        'SELECT title, status, word_count, score, content_hash FROM chapter WHERE project_id = ? AND no = ?',
      )
      .get(handle.id, chapterNo) as
      | {
          title: string
          status: string
          word_count: number
          score: number | null
          content_hash: string | null
        }
      | undefined
    const path = join(root, 'chapters', `chapter-${String(chapterNo).padStart(3, '0')}.md`)
    return {
      projectId: handle.id,
      chapterNo,
      title: row?.title ?? `第${chapterNo}章`,
      text: existsSync(path) ? readFileSync(path, 'utf8') : '',
      status: row?.status ?? 'idle',
      wordCount: row?.word_count ?? 0,
      score: row?.score ?? null,
      contentHash: row?.content_hash ?? null,
    }
  }

  saveDraft(
    rootPathInput: string,
    chapterNo: number,
    text: string,
    actor = 'human:editor',
  ): ChapterSnapshot {
    const { root, handle } = this.handleFor(rootPathInput)
    const path = join(root, 'chapters', `chapter-${String(chapterNo).padStart(3, '0')}.md`)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, text, 'utf8')
    const hash = sha256(text)
    const title = extractChapterTitle(text, `第${chapterNo}章`)
    handle.database.transaction(() => {
      handle.database.db
        .prepare(
          `INSERT INTO chapter (project_id, no, title, status, word_count, score, content_hash, archived_at)
           VALUES (?, ?, ?, 'P3', ?, NULL, ?, NULL)
           ON CONFLICT(project_id, no) DO UPDATE SET
             title = excluded.title, status = 'P3', word_count = excluded.word_count,
             content_hash = excluded.content_hash, archived_at = NULL`,
        )
        .run(handle.id, chapterNo, title, countChars(text), hash)
      handle.database.db
        .prepare(
          `INSERT INTO revision (id, project_id, chapter_no, kind, content, content_hash, parent_hash, created_at, actor)
           VALUES (?, ?, ?, 'draft', ?, ?, NULL, ?, ?)`,
        )
        .run(randomUUID(), handle.id, chapterNo, text, hash, new Date().toISOString(), actor)
    })
    return this.readChapter(root, chapterNo)
  }

  status(rootPathInput: string, chapterNo: number): ChapterSnapshot {
    return this.readChapter(rootPathInput, chapterNo)
  }

  revisions(rootPathInput: string, chapterNo: number): ChapterRevisionSummary[] {
    const { handle } = this.handleFor(rootPathInput)
    const rows = handle.database.db
      .prepare(
        `SELECT id, kind, actor, created_at, content_hash, substr(content, 1, 160) AS preview
         FROM revision WHERE project_id = ? AND chapter_no = ?
         ORDER BY created_at DESC, rowid DESC`,
      )
      .all(handle.id, chapterNo) as Array<{
      id: string
      kind: string
      actor: string
      created_at: string
      content_hash: string
      preview: string
    }>
    return rows.map((row) => ({
      id: row.id,
      kind: row.kind,
      actor: row.actor,
      createdAt: row.created_at,
      contentHash: row.content_hash,
      preview: row.preview.replace(/\s+/gu, ' ').trim(),
    }))
  }

  snapshotRevision(
    rootPathInput: string,
    chapterNo: number,
    revisionId: string,
    name: string,
  ): ChapterSnapshotFile {
    const { root, handle } = this.handleFor(rootPathInput)
    const row = handle.database.db
      .prepare('SELECT content FROM revision WHERE id = ? AND project_id = ? AND chapter_no = ?')
      .get(revisionId, handle.id, chapterNo) as { content: string } | undefined
    if (!row) throw new InkError('INK_PROJECT_NOT_FOUND', '修订版本不存在')
    const safeName =
      name
        .trim()
        .replace(/[^\p{L}\p{N}_-]+/gu, '-')
        .replace(/^-+|-+$/gu, '')
        .slice(0, 40) || 'snapshot'
    const createdAt = new Date().toISOString()
    const filename = `ch${padded(chapterNo)}-${safeName}-${Date.now()}.md`
    const path = join(root, 'snapshots', filename)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, row.content, 'utf8')
    return { name: filename, path, createdAt }
  }

  brief(rootPathInput: string, stage: PipelineStage): BriefInfo {
    const { root } = this.handleFor(rootPathInput)
    const project = this.projects.summary(root)
    const path = join(this.resourcesDir, 'briefs', `${stage}.yaml`)
    if (!existsSync(path)) {
      throw new InkError('INK_BRIEF_STALE', `任务书模板不存在：${stage}`)
    }
    const parsed = parseYaml(readFileSync(path, 'utf8')) as Record<string, unknown> | null
    if (!parsed || typeof parsed !== 'object') {
      throw new InkError('INK_BRIEF_STALE', `任务书模板损坏：${stage}`)
    }
    const { digest: _digest, ...briefTemplate } = parsed
    const rulepackVersion = RULEPACK_VERSION
    const stylePack = project.stylePack
    const projectSeed = `${project.id}:${project.title}`
    const digest = `sha256:${sha256(
      JSON.stringify({ briefTemplate, rulepackVersion, stylePack, projectSeed }),
    )}`
    return {
      stage,
      role: String(briefTemplate.role ?? ''),
      objective: String(briefTemplate.objective ?? ''),
      digest,
      rulepackVersion,
      stylePack,
    }
  }

  pipelineStatus(
    rootPathInput: string,
    chapterNo: number,
  ): {
    stage: string
    score: number | null
    blockingCount: number
    updatedAt: string
  } {
    const { handle } = this.handleFor(rootPathInput)
    const row = handle.database.db
      .prepare(
        'SELECT stage, score, blocking_count, updated_at FROM pipeline_state WHERE project_id = ? AND chapter_no = ?',
      )
      .get(handle.id, chapterNo) as
      | { stage: string; score: number | null; blocking_count: number; updated_at: number }
      | undefined
    if (row) {
      return {
        stage: row.stage,
        score: row.score,
        blockingCount: row.blocking_count,
        updatedAt: new Date(row.updated_at).toISOString(),
      }
    }
    const chapter = this.readChapter(rootPathInput, chapterNo)
    return {
      stage: chapter.status,
      score: chapter.score,
      blockingCount: 0,
      updatedAt: new Date().toISOString(),
    }
  }

  transitionStage(
    rootPathInput: string,
    chapterNo: number,
    to: Stage,
    reason?: string,
  ): {
    stage: Stage
    updatedAt: string
  } {
    const checkpoint = this.checkpointStatus(rootPathInput)
    if (checkpoint.pending) {
      throw new InkError(
        'INK_GATE_BLOCKED',
        `G-C 待确认：第 ${checkpoint.chapterNo ?? '?'} 章归档抽查未通过`,
      )
    }
    const { handle } = this.handleFor(rootPathInput)
    const current = this.pipelineStatus(rootPathInput, chapterNo).stage as Stage
    assertLegalTransition(current, to)
    const crossRollback = STAGE_INDEX[current] - STAGE_INDEX[to] > 1
    if (
      (to === 'idle' || (current === 'done' && to === 'P3') || crossRollback) &&
      !reason?.trim()
    ) {
      throw new InkError('INK_STAGE_ILLEGAL_TRANSITION', '该阶段迁移必须填写 reason', {
        from: current,
        to,
      })
    }
    const now = Date.now()
    handle.database.transaction(() => {
      handle.database.db
        .prepare(
          `INSERT INTO pipeline_state (project_id, chapter_no, stage, score, blocking_count, updated_at)
           VALUES (?, ?, ?, NULL, 0, ?)
           ON CONFLICT(project_id, chapter_no) DO UPDATE SET
             stage = excluded.stage, updated_at = excluded.updated_at`,
        )
        .run(handle.id, chapterNo, to, now)
      if (to !== 'idle') {
        handle.database.db
          .prepare('UPDATE chapter SET status = ? WHERE project_id = ? AND no = ?')
          .run(to, handle.id, chapterNo)
      }
    })
    return { stage: to, updatedAt: new Date(now).toISOString() }
  }

  submitStage(
    rootPathInput: string,
    chapterNo: number,
    stage: PipelineStage,
    textInput?: string,
    idemKey?: string,
    briefDigest?: string,
  ): GateReport {
    if (briefDigest !== undefined) {
      const expected = this.brief(rootPathInput, stage)
      if (expected.digest !== briefDigest) {
        throw new InkError('INK_BRIEF_STALE', '任务书 digest 不匹配，请重新领取', {
          expected: expected.digest,
          actual: briefDigest,
        })
      }
    }
    const checkpoint = this.checkpointStatus(rootPathInput)
    if (checkpoint.pending) {
      throw new InkError(
        'INK_GATE_BLOCKED',
        `G-C 待确认：第 ${checkpoint.chapterNo ?? '?'} 章归档抽查未通过`,
      )
    }
    if ((stage === 'P1' || stage === 'P2') && this.blueprintGate(rootPathInput).pending) {
      throw new InkError('INK_GATE_BLOCKED', 'G-B 蓝图待确认，请先在指挥台接受蓝图')
    }
    const { root, handle } = this.handleFor(rootPathInput)
    if (idemKey) {
      const cached = handle.database.db
        .prepare('SELECT result_json FROM idem_key WHERE key = ?')
        .get(idemKey) as { result_json: string | null } | undefined
      if (cached?.result_json) {
        return { ...(JSON.parse(cached.result_json) as GateReport), idempotent: true }
      }
    }
    const project = this.projects.summary(root)
    const settings = this.projectSettings(root)
    const chapter = this.readChapter(root, chapterNo)
    const text = textInput ?? chapter.text
    const subjectHash = sha256(text)
    const reviewRaw = this.readReview(root, chapterNo)
    const review = toGateReview(reviewRaw, subjectHash)
    const plan = this.readChapterPlan(root, chapterNo)
    const summaryCard = readYamlObject(join(root, 'summary', `ch${padded(chapterNo)}.card.yaml`))
    const handoff = readYamlObject(join(root, 'handoff', `ch${padded(chapterNo)}.yaml`))
    const checkRaw = readYamlObject(join(root, 'checks', `ch${padded(chapterNo)}.check.yaml`))
    const semantic = Array.isArray(checkRaw?.semantic)
      ? checkRaw.semantic
          .filter(
            (item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object',
          )
          .map((item) => ({
            id: String(item.id ?? 'SEM-00'),
            pass: Boolean(item.pass),
            note: typeof item.note === 'string' ? item.note : undefined,
          }))
      : []
    const machine = scoreMachine(text, {
      genre: project.genre,
      wordsMin: settings.wordsMin,
      wordsMax: settings.wordsMax,
    })
    const artifact = (schema: string): { schema: string; hash: string } => ({
      schema,
      hash: subjectHash,
    })
    const report = evaluateGates({
      stage,
      chapterNo,
      projectId: project.id,
      text,
      project: {
        genre: project.genre,
        platform: project.platform,
        stylePack: project.stylePack,
        wordsMin: settings.wordsMin,
        wordsMax: settings.wordsMax,
        totalChapters: project.totalChapters,
        minScore: settings.minScore,
        budgetCents: settings.budgetCents,
        rootPath: project.rootPath,
        schemaVersion: 1,
      },
      plan: plan ?? undefined,
      review,
      check: {
        subjectHash,
        machine: {
          hits: machine.hits.map((hit) => ({
            code: hit.code,
            severity: 'advisory',
            count: 1,
          })),
        },
        semantic,
      },
      artifacts: {
        project: artifact('inkcube/project@1'),
        world_plan: artifact('inkcube/world-plan@1'),
        chapter_plan: plan ? artifact('inkcube/chapter-plan@1') : undefined,
        draft: artifact('inkcube/draft@1'),
        review: review ? artifact('inkcube/review@1') : undefined,
        check: artifact('inkcube/check@1'),
        ledger: artifact('inkcube/ledger@1'),
        final: artifact('inkcube/final@1'),
        summary: summaryCard ? artifact('inkcube/summary@1') : undefined,
        handoff: handoff ? artifact('inkcube/handoff@1') : undefined,
      },
      summaryCard: summaryCard ?? undefined,
      handoff: handoff ?? undefined,
      ledger: this.ledgerSnapshot(root),
      prevChapterText: chapterNo > 1 ? this.readChapter(root, chapterNo - 1).text : undefined,
      rounds: 0,
      maxReviseRounds: 3,
      stylePack: project.stylePack,
      minScore: settings.minScore,
      rulepackVersion: RULEPACK_VERSION,
      subjectHash,
    })
    const now = Date.now()
    handle.database.transaction(() => {
      handle.database.db
        .prepare(
          `INSERT INTO gate_result
           (id, project_id, chapter_no, stage, rulepack_version, pass, blocking_json, advisory_json, evaluated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          randomUUID(),
          project.id,
          chapterNo,
          stage,
          report.rulepackVersion,
          report.pass ? 1 : 0,
          JSON.stringify(report.blocking),
          JSON.stringify(report.advisory),
          report.evaluatedAt,
        )
      handle.database.db
        .prepare(
          `INSERT INTO pipeline_state (project_id, chapter_no, stage, score, blocking_count, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(project_id, chapter_no) DO UPDATE SET
             stage = excluded.stage, score = excluded.score,
             blocking_count = excluded.blocking_count, updated_at = excluded.updated_at`,
        )
        .run(
          project.id,
          chapterNo,
          stage,
          review?.scores ? computeScore(chapterNo, review.scores).total : chapter.score,
          report.blocking.length,
          now,
        )
      if (idemKey) {
        handle.database.db
          .prepare(
            `INSERT INTO idem_key (key, caller, result_json, created_at)
             VALUES (?, ?, ?, ?)
             ON CONFLICT(key) DO UPDATE SET result_json = excluded.result_json, created_at = excluded.created_at`,
          )
          .run(idemKey, `pipeline.submit:${stage}:${chapterNo}`, JSON.stringify(report), now)
      }
    })
    return { ...report, idempotent: false }
  }

  quality(rootPathInput: string): QualityRow[] {
    const { handle } = this.handleFor(rootPathInput)
    const rows = handle.database.db
      .prepare(
        `SELECT c.no, c.title, c.status, c.word_count, c.score, COALESCE(p.blocking_count, 0) AS blocking_count
         FROM chapter c LEFT JOIN pipeline_state p ON p.project_id = c.project_id AND p.chapter_no = c.no
         WHERE c.project_id = ? ORDER BY c.no`,
      )
      .all(handle.id) as Array<{
      no: number
      title: string
      status: string
      word_count: number
      score: number | null
      blocking_count: number
    }>
    return rows.map((row) => ({
      chapterNo: row.no,
      title: row.title,
      status: row.status,
      wordCount: row.word_count,
      score: row.score,
      blockingCount: row.blocking_count,
    }))
  }

  outline(rootPathInput: string): OutlineRow[] {
    const { root } = this.handleFor(rootPathInput)
    return this.quality(root).map((row) => {
      const planPath = join(root, 'plans', `ch${padded(row.chapterNo)}.chapter.yaml`)
      let beats = 0
      if (existsSync(planPath)) {
        try {
          const plan = parseYaml(readFileSync(planPath, 'utf8')) as {
            beats?: unknown[]
          } | null
          beats = Array.isArray(plan?.beats) ? plan.beats.length : 0
        } catch {
          beats = 0
        }
      }
      return {
        chapterNo: row.chapterNo,
        title: row.title,
        status: row.status,
        wordCount: row.wordCount,
        score: row.score,
        beats,
      }
    })
  }

  entities(rootPathInput: string): WorldEntity[] {
    const { handle } = this.handleFor(rootPathInput)
    const rows = handle.database.db
      .prepare(
        `SELECT id, kind, name, aliases_json, fields_json, locked_json, first_chapter, status
         FROM ledger_entity WHERE project_id = ? ORDER BY kind, name`,
      )
      .all(handle.id) as Array<{
      id: string
      kind: string
      name: string
      aliases_json: string | null
      fields_json: string
      locked_json: string | null
      first_chapter: number | null
      status: string | null
    }>
    return rows.map((row) => {
      const fields = parseJsonObject(row.fields_json)
      return {
        id: row.id,
        kind: row.kind,
        name: row.name,
        aliases: parseStringArray(row.aliases_json),
        summary: typeof fields.summary === 'string' ? fields.summary : '',
        locked: describeLocked(parseJsonValue(row.locked_json)),
        firstChapter: row.first_chapter,
        status: row.status ?? 'active',
      }
    })
  }

  ledgerSnapshot(rootPathInput: string): LedgerSnapshot {
    const { handle } = this.handleFor(rootPathInput)
    const db = handle.database.db
    const entities = (
      db
        .prepare(
          `SELECT name, aliases_json, locked_json, status
           FROM ledger_entity WHERE project_id = ? ORDER BY kind, name`,
        )
        .all(handle.id) as Array<{
        name: string
        aliases_json: string | null
        locked_json: string | null
        status: string | null
      }>
    ).map((row) => ({
      name: row.name,
      aliases: parseStringArray(row.aliases_json),
      locked: parseLockedRecord(row.locked_json),
      status: row.status ?? 'active',
    }))
    const foreshadows = (
      db
        .prepare(
          `SELECT code, title, state, planted_chapter, planned_payoff
           FROM ledger_foreshadow WHERE project_id = ? ORDER BY code`,
        )
        .all(handle.id) as Array<{
        code: string
        title: string
        state: string
        planted_chapter: number
        planned_payoff: number | null
      }>
    ).map((row) => ({
      code: row.code,
      title: row.title,
      state: row.state,
      plantedChapter: row.planted_chapter,
      plannedPayoff: row.planned_payoff ?? undefined,
    }))
    const timeline = (
      db
        .prepare(
          `SELECT chapter_no, story_time, location, cast_json
           FROM ledger_timeline WHERE project_id = ? ORDER BY seq`,
        )
        .all(handle.id) as Array<{
        chapter_no: number
        story_time: string
        location: string | null
        cast_json: string | null
      }>
    ).map((row) => ({
      chapterNo: row.chapter_no,
      storyTime: row.story_time,
      location: row.location ?? undefined,
      cast: parseStringArray(row.cast_json),
    }))
    const items = (
      db
        .prepare(
          'SELECT name, owner, state, chapter_no FROM ledger_item WHERE project_id = ? ORDER BY name',
        )
        .all(handle.id) as Array<{
        name: string
        owner: string | null
        state: string
        chapter_no: number
      }>
    ).map((row) => ({
      name: row.name,
      owner: row.owner ?? undefined,
      state: row.state,
      chapterNo: row.chapter_no,
    }))
    const powers = (
      db
        .prepare(
          'SELECT owner, name, level FROM ledger_power WHERE project_id = ? ORDER BY owner, name',
        )
        .all(handle.id) as Array<{ owner: string; name: string; level: string | null }>
    ).map((row) => ({ owner: row.owner, name: row.name, level: row.level ?? undefined }))
    const factions = (
      db
        .prepare(
          'SELECT a, b, relation, since FROM ledger_faction WHERE project_id = ? ORDER BY a, b',
        )
        .all(handle.id) as Array<{ a: string; b: string; relation: string; since: number }>
    ).map((row) => ({ a: row.a, b: row.b, relation: row.relation, since: row.since }))
    const addresses = (
      db
        .prepare(
          'SELECT from_entity, to_entity, term FROM ledger_address WHERE project_id = ? ORDER BY from_entity, to_entity, term',
        )
        .all(handle.id) as Array<{ from_entity: string; to_entity: string; term: string }>
    ).map((row) => ({ from: row.from_entity, to: row.to_entity, term: row.term }))
    const taboos = (
      db
        .prepare('SELECT rule FROM ledger_taboo WHERE project_id = ? ORDER BY rule')
        .all(handle.id) as Array<{ rule: string }>
    ).map((row) => ({ rule: row.rule }))
    return {
      entities,
      foreshadows,
      timeline,
      items,
      powers,
      factions,
      addresses,
      taboos,
    }
  }

  reconcileLedger(rootPathInput: string, chapterNo: number): LedgerConflict[] {
    const { root } = this.handleFor(rootPathInput)
    const chapter = this.readChapter(root, chapterNo)
    if (!chapter.text.trim()) return []
    const plan = this.readChapterPlan(root, chapterNo)
    return detectAll(chapter.text, {
      chapterNo,
      ledger: this.ledgerSnapshot(root),
      plan: plan ?? undefined,
    })
      .filter((finding) => finding.code.startsWith('R-C-'))
      .map((finding) => ({
        chapterNo,
        code: finding.code,
        severity: finding.severity,
        message: finding.message,
        quote: finding.quote,
      }))
  }

  involvedEntities(rootPathInput: string, chapterNo: number): WorldEntity[] {
    const { root } = this.handleFor(rootPathInput)
    const text = this.readChapter(root, chapterNo).text
    if (!text.trim()) return []
    return this.entities(root).filter(
      (entity) =>
        text.includes(entity.name) ||
        entity.aliases.some((alias) => alias.length > 0 && text.includes(alias)),
    )
  }

  foreshadows(rootPathInput: string): ForeshadowLedgerRow[] {
    const { handle } = this.handleFor(rootPathInput)
    const rows = handle.database.db
      .prepare(
        `SELECT code, title, state, planted_chapter, planned_payoff, paid_chapter, weight
         FROM ledger_foreshadow WHERE project_id = ? ORDER BY code`,
      )
      .all(handle.id) as Array<{
      code: string
      title: string
      state: string
      planted_chapter: number
      planned_payoff: number | null
      paid_chapter: number | null
      weight: number
    }>
    return rows.map((row) => ({
      code: row.code,
      title: row.title,
      state: row.state,
      plantedChapter: row.planted_chapter,
      plannedPayoff: row.planned_payoff,
      paidChapter: row.paid_chapter,
      weight: row.weight,
    }))
  }

  saveEntity(rootPathInput: string, input: WorldEntityInput): WorldEntity {
    const { handle } = this.handleFor(rootPathInput)
    const kind = input.kind.trim()
    const name = input.name.trim()
    if (!kind || !name) {
      throw new InkError('INK_PROJECT_INVALID_FIELD', '实体 kind/name 不能为空')
    }
    const existing = (
      input.id
        ? handle.database.db
            .prepare('SELECT id, fields_json FROM ledger_entity WHERE project_id = ? AND id = ?')
            .get(handle.id, input.id)
        : handle.database.db
            .prepare(
              'SELECT id, fields_json FROM ledger_entity WHERE project_id = ? AND kind = ? AND name = ?',
            )
            .get(handle.id, kind, name)
    ) as { id: string; fields_json: string } | undefined
    const id = existing?.id ?? input.id ?? randomUUID()
    const fields = { ...parseJsonObject(existing?.fields_json ?? '{}'), summary: input.summary }
    const locked = input.locked?.trim() ? JSON.stringify(input.locked.trim()) : null
    if (existing) {
      handle.database.db
        .prepare(
          `UPDATE ledger_entity SET kind = ?, name = ?, aliases_json = ?, fields_json = ?,
             locked_json = ?, first_chapter = ?, status = ?, version = version + 1
           WHERE project_id = ? AND id = ?`,
        )
        .run(
          kind,
          name,
          JSON.stringify(input.aliases.filter(Boolean)),
          JSON.stringify(fields),
          locked,
          input.firstChapter ?? null,
          input.status ?? 'active',
          handle.id,
          id,
        )
    } else {
      handle.database.db
        .prepare(
          `INSERT INTO ledger_entity
           (id, project_id, kind, name, aliases_json, fields_json, locked_json, first_chapter, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          handle.id,
          kind,
          name,
          JSON.stringify(input.aliases.filter(Boolean)),
          JSON.stringify(fields),
          locked,
          input.firstChapter ?? null,
          input.status ?? 'active',
        )
    }
    const entity = {
      id,
      kind,
      name,
      aliases: input.aliases.filter(Boolean),
      summary: input.summary,
      locked: input.locked?.trim() || null,
      firstChapter: input.firstChapter ?? null,
      status: input.status ?? 'active',
    }
    return entity
  }

  reviewDetail(rootPathInput: string, chapterNo: number): ReviewDetail | null {
    const { root } = this.handleFor(rootPathInput)
    const path = join(root, 'reviews', `ch${padded(chapterNo)}.review.yaml`)
    if (!existsSync(path)) return null
    try {
      const raw = parseYaml(readFileSync(path, 'utf8')) as
        { scores?: Record<string, { score?: number }> } | undefined
      if (!raw?.scores) return null
      const values = Object.fromEntries(
        Object.entries(raw.scores).map(([id, value]) => [id, value.score ?? 0]),
      )
      const score = computeScore(chapterNo, values)
      return {
        chapterNo,
        total: score.total,
        groupA: score.groupA,
        groupB: score.groupB,
        groupC: score.groupC,
        machineTotal: score.machineTotal,
        dimensions: score.dimensions,
      }
    } catch {
      return null
    }
  }

  async archive(
    rootPathInput: string,
    chapterNo: number,
    title: string,
    text: string,
    score?: number,
  ) {
    const { root, handle } = this.handleFor(rootPathInput)
    const checkpoint = this.checkpointStatus(root)
    if (checkpoint.pending) {
      throw new InkError(
        'INK_GATE_BLOCKED',
        `G-C 待确认：第 ${checkpoint.chapterNo ?? '?'} 章归档抽查未通过`,
      )
    }
    const receipt = await new ArchiveService(root, handle.database).archive({
      projectId: handle.id,
      chapterNo,
      title,
      content: text,
      score,
    })
    this.maybeCreateCheckpoint(root, chapterNo)
    return receipt
  }

  async archiveChapter(rootPathInput: string, chapterNo: number) {
    const { root } = this.handleFor(rootPathInput)
    const chapter = this.readChapter(root, chapterNo)
    if (!chapter.text.trim()) {
      throw new InkError('INK_GATE_BLOCKED', '空章节不得归档')
    }
    const report = this.submitStage(root, chapterNo, 'P9', chapter.text)
    if (!report.pass) {
      throw new InkError(
        'INK_GATE_BLOCKED',
        `P9 门控未通过：${report.blocking.map((finding) => finding.code).join(', ')}`,
        report,
      )
    }
    const receipt = await this.archive(
      root,
      chapterNo,
      chapter.title,
      chapter.text,
      chapter.score ?? undefined,
    )
    this.markStage(root, chapterNo, 'done')
    return receipt
  }

  runs(rootPathInput: string): TraceRun[] {
    const { handle } = this.handleFor(rootPathInput)
    return new TraceService(handle.database).listRuns(handle.id)
  }

  events(rootPathInput: string, runId: string): TraceEvent[] {
    const { handle } = this.handleFor(rootPathInput)
    return new TraceService(handle.database).events(runId)
  }

  replay(rootPathInput: string, runId: string): string {
    const { handle } = this.handleFor(rootPathInput)
    return new TraceService(handle.database).replay(runId)
  }

  fork(rootPathInput: string, runId: string, atSeq: number): string {
    const { handle } = this.handleFor(rootPathInput)
    return new TraceService(handle.database).fork(runId, atSeq)
  }

  traceReport(rootPathInput: string, runId: string): string {
    const { handle } = this.handleFor(rootPathInput)
    return new TraceService(handle.database).report(runId)
  }

  projectSettings(rootPathInput: string): ProjectSettings {
    const { handle } = this.handleFor(rootPathInput)
    const row = handle.database.db
      .prepare('SELECT words_min, words_max, min_score, budget_cents FROM project WHERE id = ?')
      .get(handle.id) as
      { words_min: number; words_max: number; min_score: number; budget_cents: number } | undefined
    if (!row) throw new InkError('INK_PROJECT_NOT_FOUND', `项目不存在：${handle.id}`)
    return {
      wordsMin: row.words_min,
      wordsMax: row.words_max,
      minScore: row.min_score,
      budgetCents: row.budget_cents,
    }
  }

  checkpointSettings(rootPathInput: string): CheckpointSettings {
    const { root } = this.handleFor(rootPathInput)
    const raw = readYamlObject(join(root, 'state', 'checkpoint-settings.yaml'))
    const enabled = typeof raw?.enabled === 'boolean' ? raw.enabled : true
    const rawEvery = Number(raw?.every ?? 10)
    const every = Number.isInteger(rawEvery) && rawEvery >= 1 && rawEvery <= 100 ? rawEvery : 10
    return { enabled, every }
  }

  saveCheckpointSettings(rootPathInput: string, settings: CheckpointSettings): CheckpointSettings {
    const { root } = this.handleFor(rootPathInput)
    if (!Number.isInteger(settings.every) || settings.every < 1 || settings.every > 100) {
      throw new InkError('INK_PROJECT_INVALID_FIELD', 'G-C 间隔必须是 1–100 的整数')
    }
    this.writeYaml(root, 'state', 'checkpoint-settings.yaml', {
      schema: 'inkcube/checkpoint-settings@1',
      enabled: settings.enabled,
      every: settings.every,
    })
    return { enabled: settings.enabled, every: settings.every }
  }

  checkpointStatus(rootPathInput: string): CheckpointStatus {
    const { root, handle } = this.handleFor(rootPathInput)
    const settings = this.checkpointSettings(root)
    const archivedChapters = this.archivedCount(handle)
    const raw = readYamlObject(join(root, 'state', 'checkpoint.yaml'))
    const pending = settings.enabled && Boolean(raw) && typeof raw?.passedAt !== 'string'
    return {
      ...settings,
      pending,
      chapterNo: typeof raw?.chapterNo === 'number' ? raw.chapterNo : null,
      archivedChapters,
      createdAt: typeof raw?.createdAt === 'string' ? raw.createdAt : undefined,
      passedAt: typeof raw?.passedAt === 'string' ? raw.passedAt : undefined,
      note: typeof raw?.note === 'string' ? raw.note : undefined,
    }
  }

  passCheckpoint(rootPathInput: string, note?: string): CheckpointStatus {
    const { root } = this.handleFor(rootPathInput)
    const current = this.checkpointStatus(root)
    if (!current.pending) return current
    const raw = readYamlObject(join(root, 'state', 'checkpoint.yaml')) ?? {}
    this.writeYaml(root, 'state', 'checkpoint.yaml', {
      schema: 'inkcube/checkpoint@1',
      chapterNo: raw.chapterNo ?? current.chapterNo ?? 0,
      archivedChapters: raw.archivedChapters ?? current.archivedChapters,
      createdAt: raw.createdAt ?? new Date().toISOString(),
      passedAt: new Date().toISOString(),
      note: note?.trim() || String(raw.note ?? ''),
    })
    return this.checkpointStatus(root)
  }

  checkpointSample(rootPathInput: string, chapterNo: number): CheckpointSample {
    const { root, handle } = this.handleFor(rootPathInput)
    const chapter = this.readChapter(root, chapterNo)
    const summary = readYamlObject(join(root, 'summary', `ch${padded(chapterNo)}.card.yaml`))
    const handoff = readYamlObject(join(root, 'handoff', `ch${padded(chapterNo)}.yaml`))
    const counts = handle.database.db
      .prepare(
        `SELECT
           (SELECT COUNT(*) FROM ledger_entity WHERE project_id = ?) AS entities,
           (SELECT COUNT(*) FROM ledger_foreshadow WHERE project_id = ?) AS foreshadows,
           (SELECT COUNT(*) FROM ledger_timeline WHERE project_id = ?) AS timeline,
           (SELECT COUNT(*) FROM ledger_item WHERE project_id = ?) AS items`,
      )
      .get(handle.id, handle.id, handle.id, handle.id) as {
      entities: number
      foreshadows: number
      timeline: number
      items: number
    }
    const gateRow = handle.database.db
      .prepare(
        `SELECT pass, blocking_json, advisory_json FROM gate_result
         WHERE project_id = ? AND chapter_no = ?
         ORDER BY evaluated_at DESC LIMIT 1`,
      )
      .get(handle.id, chapterNo) as
      { pass: number; blocking_json: string; advisory_json: string } | undefined
    const countJson = (value: string): number => {
      const parsed = parseJsonValue(value)
      return Array.isArray(parsed) ? parsed.length : 0
    }
    return {
      chapterNo,
      title: chapter.title,
      status: chapter.status,
      score: chapter.score,
      wordCount: chapter.wordCount,
      summary,
      handoff,
      entities: counts.entities,
      foreshadows: counts.foreshadows,
      timeline: counts.timeline,
      items: counts.items,
      gate: gateRow
        ? {
            pass: Boolean(gateRow.pass),
            blocking: countJson(gateRow.blocking_json),
            advisory: countJson(gateRow.advisory_json),
          }
        : null,
    }
  }

  private archivedCount(handle: ProjectHandle): number {
    const row = handle.database.db
      .prepare("SELECT COUNT(*) AS count FROM chapter WHERE project_id = ? AND status = 'done'")
      .get(handle.id) as { count: number }
    return row.count
  }

  private maybeCreateCheckpoint(root: string, chapterNo: number): void {
    const settings = this.checkpointSettings(root)
    if (!settings.enabled) return
    const { handle } = this.handleFor(root)
    const archivedChapters = this.archivedCount(handle)
    if (archivedChapters === 0 || archivedChapters % settings.every !== 0) return
    this.writeYaml(root, 'state', 'checkpoint.yaml', {
      schema: 'inkcube/checkpoint@1',
      chapterNo,
      archivedChapters,
      createdAt: new Date().toISOString(),
      passedAt: null,
    })
  }

  costService(rootPathInput: string, budgets: CostBudgets): CostService {
    const { handle } = this.handleFor(rootPathInput)
    return new CostService(handle.database, budgets)
  }

  search(rootPathInput: string, query: string, limit = 30): SearchHit[] {
    const { root } = this.handleFor(rootPathInput)
    return searchProject(root, query, { limit })
  }

  qualityReport(rootPathInput: string): string {
    const { root } = this.handleFor(rootPathInput)
    const project = this.projects.summary(root)
    const rows = this.quality(root)
    const details = Object.fromEntries(
      rows.map((row) => [row.chapterNo, this.reviewDetail(root, row.chapterNo)]),
    )
    const issues: QualityReportIssue[] = []
    for (const row of rows) {
      const review = this.readReview(root, row.chapterNo)
      const items = Array.isArray(review?.issues) ? review.issues : []
      for (const item of items) {
        if (!item || typeof item !== 'object') continue
        const issue = item as { code?: unknown; severity?: unknown; message?: unknown }
        issues.push({
          chapterNo: row.chapterNo,
          code: String(issue.code ?? 'R-X-00'),
          severity: String(issue.severity ?? 'advisory'),
          message: String(issue.message ?? ''),
        })
      }
    }
    return buildQualityReport({
      project,
      rows,
      details,
      issues,
      minScore: this.projectSettings(root).minScore,
    })
  }

  /**
   * 项目级数据库备份：VACUUM INTO 生成一致性快照，保留最近 retain 份。
   * 正文文件仍在 chapters/，备份目录由调用方决定（默认 backups/）。
   */
  backup(rootPathInput: string, destinationDir?: string, retain = 5): string {
    const { root, handle } = this.handleFor(rootPathInput)
    const dir = destinationDir ?? join(root, 'backups')
    mkdirSync(dir, { recursive: true })
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const target = join(dir, `inkcube-${stamp}-${randomUUID().slice(0, 8)}.db`)
    handle.database.db.prepare('VACUUM INTO ?').run(target)
    if (retain > 0) {
      const backups = readdirSync(dir)
        .filter((name) => /^inkcube-.*\.db$/u.test(name))
        .sort()
      for (const name of backups.slice(0, Math.max(0, backups.length - retain))) {
        rmSync(join(dir, name), { force: true })
      }
    }
    return target
  }

  savePlan(rootPathInput: string, chapterNo: number, plan: Record<string, unknown>): string {
    const { root } = this.handleFor(rootPathInput)
    return this.writeYaml(root, 'plans', `ch${padded(chapterNo)}.chapter.yaml`, plan)
  }

  readChapterPlan(rootPathInput: string, chapterNo: number): ChapterPlanInput | null {
    const { root } = this.handleFor(rootPathInput)
    const path = join(root, 'plans', `ch${padded(chapterNo)}.chapter.yaml`)
    if (!existsSync(path)) return null
    try {
      const raw = parseYaml(readFileSync(path, 'utf8')) as Partial<ChapterPlanInput> | null
      if (!raw || typeof raw !== 'object') return null
      return {
        title: String(raw.title ?? ''),
        pov: String(raw.pov ?? ''),
        goal: String(raw.goal ?? ''),
        obstacle: String(raw.obstacle ?? ''),
        hook: String(raw.hook ?? ''),
        beats: Array.isArray(raw.beats)
          ? raw.beats.map((beat) => ({
              goal: String(beat.goal ?? ''),
              obstacle: String(beat.obstacle ?? ''),
              turn: String(beat.turn ?? ''),
            }))
          : [],
        wordTarget:
          raw.wordTarget &&
          typeof raw.wordTarget === 'object' &&
          typeof raw.wordTarget.min === 'number' &&
          typeof raw.wordTarget.max === 'number'
            ? { min: raw.wordTarget.min, max: raw.wordTarget.max }
            : undefined,
      }
    } catch {
      return null
    }
  }

  saveChapterPlan(rootPathInput: string, chapterNo: number, plan: ChapterPlanInput): void {
    if (!plan.title.trim()) throw new InkError('INK_PROJECT_INVALID_FIELD', '章卡标题不能为空')
    if (plan.beats.length < 5 || plan.beats.length > 8) {
      throw new InkError('INK_PROJECT_INVALID_FIELD', '章卡节拍必须 5–8 个')
    }
    if (
      plan.beats.some((beat) => !beat.goal.trim() || !beat.obstacle.trim() || !beat.turn.trim())
    ) {
      throw new InkError('INK_PROJECT_INVALID_FIELD', '节拍 goal/obstacle/turn 不能为空')
    }
    this.savePlan(rootPathInput, chapterNo, {
      title: plan.title.trim(),
      pov: plan.pov?.trim() ?? '',
      goal: plan.goal?.trim() ?? '',
      obstacle: plan.obstacle?.trim() ?? '',
      hook: plan.hook?.trim() ?? '',
      beats: plan.beats.map((beat) => ({
        goal: beat.goal.trim(),
        obstacle: beat.obstacle.trim(),
        turn: beat.turn.trim(),
      })),
      wordTarget: plan.wordTarget ?? { min: 2600, max: 3400 },
    })
  }

  saveNightRunReport(rootPathInput: string, report: NightRunReport): string {
    const { root } = this.handleFor(rootPathInput)
    const path = join(
      root,
      'state',
      `nightrun-${new Date().toISOString().replace(/[:.]/g, '-')}.json`,
    )
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
    return path
  }

  saveWorldPlan(rootPathInput: string, chapterNo: number, plan: Record<string, unknown>): string {
    const { root } = this.handleFor(rootPathInput)
    return this.writeYaml(root, 'plans', `ch${padded(chapterNo)}.world.yaml`, plan)
  }

  saveCheck(rootPathInput: string, chapterNo: number, check: Record<string, unknown>): string {
    const { root } = this.handleFor(rootPathInput)
    return this.writeYaml(root, 'checks', `ch${padded(chapterNo)}.check.yaml`, check)
  }

  saveBlueprint(rootPathInput: string, blueprint: Record<string, unknown>): string {
    const { root } = this.handleFor(rootPathInput)
    return this.writeYaml(root, 'outline', 'blueprint.yaml', blueprint)
  }

  blueprintGate(rootPathInput: string): BlueprintGateStatus {
    const { root } = this.handleFor(rootPathInput)
    const blueprintPath = join(root, 'outline', 'blueprint.yaml')
    if (!existsSync(blueprintPath)) return { exists: false, pending: false }
    const digest = `sha256:${sha256(readFileSync(blueprintPath, 'utf8'))}`
    const accepted = readYamlObject(join(root, 'state', 'blueprint-gate.yaml'))
    return {
      exists: true,
      pending: accepted?.digest !== digest,
      digest,
      acceptedAt: typeof accepted?.acceptedAt === 'string' ? accepted.acceptedAt : undefined,
    }
  }

  confirmBlueprint(rootPathInput: string): BlueprintGateStatus {
    const { root } = this.handleFor(rootPathInput)
    const status = this.blueprintGate(root)
    if (!status.exists) {
      throw new InkError('INK_GATE_BLOCKED', '蓝图尚未生成，无法通过 G-B')
    }
    this.writeYaml(root, 'state', 'blueprint-gate.yaml', {
      schema: 'inkcube/g-b@1',
      digest: status.digest,
      acceptedAt: new Date().toISOString(),
    })
    return this.blueprintGate(root)
  }

  savePlannedChapter(rootPathInput: string, chapterNo: number, title: string): void {
    const { handle } = this.handleFor(rootPathInput)
    const now = Date.now()
    handle.database.transaction(() => {
      handle.database.db
        .prepare(
          `INSERT INTO chapter (project_id, no, title, status, word_count, score, content_hash, archived_at)
           VALUES (?, ?, ?, 'P2', 0, NULL, NULL, NULL)
           ON CONFLICT(project_id, no) DO UPDATE SET
             title = excluded.title,
             status = CASE WHEN chapter.status = 'idle' THEN 'P2' ELSE chapter.status END`,
        )
        .run(handle.id, chapterNo, title)
      handle.database.db
        .prepare(
          `INSERT INTO pipeline_state (project_id, chapter_no, stage, score, blocking_count, updated_at)
           VALUES (?, ?, 'P2', NULL, 0, ?)
           ON CONFLICT(project_id, chapter_no) DO UPDATE SET
             stage = CASE WHEN pipeline_state.stage = 'idle' THEN 'P2' ELSE pipeline_state.stage END,
             updated_at = excluded.updated_at`,
        )
        .run(handle.id, chapterNo, now)
    })
  }

  markStage(rootPathInput: string, chapterNo: number, stage: string): void {
    const { handle } = this.handleFor(rootPathInput)
    const now = Date.now()
    handle.database.transaction(() => {
      handle.database.db
        .prepare(
          `INSERT INTO pipeline_state (project_id, chapter_no, stage, score, blocking_count, updated_at)
           VALUES (?, ?, ?, NULL, 0, ?)
           ON CONFLICT(project_id, chapter_no) DO UPDATE SET
             stage = excluded.stage, updated_at = excluded.updated_at`,
        )
        .run(handle.id, chapterNo, stage, now)
      handle.database.db
        .prepare('UPDATE chapter SET status = ? WHERE project_id = ? AND no = ?')
        .run(stage, handle.id, chapterNo)
    })
  }

  applyLedgerDelta(
    rootPathInput: string,
    chapterNo: number,
    operations: readonly LedgerDeltaOperation[],
  ): LedgerDeltaResult {
    const { root, handle } = this.handleFor(rootPathInput)
    const result = {
      entities: 0,
      items: 0,
      foreshadows: 0,
      timeline: 0,
      factions: 0,
      powers: 0,
      addresses: 0,
    }
    const now = new Date().toISOString()
    handle.database.transaction(() => {
      for (const operation of operations) {
        switch (operation.op) {
          case 'entity.upsert': {
            const kind = String(operation.kind ?? '').trim()
            const name = String(operation.name ?? '').trim()
            if (!kind || !name) {
              throw new InkError('INK_DELTA_LEDGER_INCONSISTENT', 'entity.upsert 缺 kind/name')
            }
            const existing = handle.database.db
              .prepare(
                'SELECT id, fields_json FROM ledger_entity WHERE project_id = ? AND kind = ? AND name = ?',
              )
              .get(handle.id, kind, name) as { id: string; fields_json: string } | undefined
            const fields = {
              ...parseJsonObject(existing?.fields_json ?? '{}'),
              summary: String(operation.summary ?? ''),
            }
            const locked =
              typeof operation.locked === 'string' && operation.locked.trim()
                ? JSON.stringify(operation.locked.trim())
                : null
            if (existing) {
              handle.database.db
                .prepare(
                  `UPDATE ledger_entity SET fields_json = ?, locked_json = COALESCE(?, locked_json),
                     status = ?, version = version + 1 WHERE id = ?`,
                )
                .run(
                  JSON.stringify(fields),
                  locked,
                  String(operation.status ?? 'active'),
                  existing.id,
                )
            } else {
              handle.database.db
                .prepare(
                  `INSERT INTO ledger_entity
                   (id, project_id, kind, name, aliases_json, fields_json, locked_json, first_chapter, status)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                )
                .run(
                  randomUUID(),
                  handle.id,
                  kind,
                  name,
                  JSON.stringify(
                    Array.isArray(operation.aliases) ? operation.aliases.map(String) : [],
                  ),
                  JSON.stringify(fields),
                  locked,
                  chapterNo,
                  String(operation.status ?? 'active'),
                )
            }
            result.entities += 1
            break
          }
          case 'item.upsert': {
            const name = String(operation.name ?? '').trim()
            const state = String(operation.state ?? 'holding')
            if (!name || !['holding', 'destroyed', 'transferred'].includes(state)) {
              throw new InkError('INK_DELTA_LEDGER_INCONSISTENT', 'item.upsert 参数非法')
            }
            const existing = handle.database.db
              .prepare('SELECT id FROM ledger_item WHERE project_id = ? AND name = ?')
              .get(handle.id, name) as { id: string } | undefined
            if (existing) {
              handle.database.db
                .prepare('UPDATE ledger_item SET owner = ?, state = ?, evidence = ? WHERE id = ?')
                .run(
                  String(operation.owner ?? ''),
                  state,
                  String(operation.evidence ?? ''),
                  existing.id,
                )
            } else {
              handle.database.db
                .prepare(
                  `INSERT INTO ledger_item (id, project_id, chapter_no, name, owner, state, evidence)
                   VALUES (?, ?, ?, ?, ?, ?, ?)`,
                )
                .run(
                  randomUUID(),
                  handle.id,
                  chapterNo,
                  name,
                  String(operation.owner ?? ''),
                  state,
                  String(operation.evidence ?? ''),
                )
            }
            result.items += 1
            break
          }
          case 'foreshadow.upsert': {
            const code = String(operation.code ?? '').trim()
            const title = String(operation.title ?? '').trim()
            if (!code || !title) {
              throw new InkError('INK_DELTA_LEDGER_INCONSISTENT', 'foreshadow.upsert 缺 code/title')
            }
            const state = String(operation.state ?? 'advanced')
            if (!['planted', 'advanced', 'paid', 'abandoned'].includes(state)) {
              throw new InkError('INK_DELTA_LEDGER_INCONSISTENT', 'foreshadow state 非法')
            }
            const existing = handle.database.db
              .prepare('SELECT id FROM ledger_foreshadow WHERE project_id = ? AND code = ?')
              .get(handle.id, code) as { id: string } | undefined
            if (existing) {
              handle.database.db
                .prepare(
                  'UPDATE ledger_foreshadow SET title = ?, state = ?, paid_chapter = ? WHERE id = ?',
                )
                .run(title, state, state === 'paid' ? chapterNo : null, existing.id)
            } else {
              handle.database.db
                .prepare(
                  `INSERT INTO ledger_foreshadow
                   (id, project_id, code, title, planted_chapter, planned_payoff, paid_chapter, state, weight)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                )
                .run(
                  randomUUID(),
                  handle.id,
                  code,
                  title,
                  Number(operation.plantedChapter ?? chapterNo),
                  Number(operation.plannedPayoff ?? 0) || null,
                  state === 'paid' ? chapterNo : null,
                  state,
                  Number(operation.weight ?? 1),
                )
            }
            result.foreshadows += 1
            break
          }
          case 'timeline.add': {
            const summary = String(operation.summary ?? '').trim()
            const storyTime = String(operation.storyTime ?? '').trim()
            if (!summary || !storyTime) {
              throw new InkError(
                'INK_DELTA_LEDGER_INCONSISTENT',
                'timeline.add 缺 summary/storyTime',
              )
            }
            const seq = (
              handle.database.db
                .prepare(
                  'SELECT COALESCE(MAX(seq), 0) AS seq FROM ledger_timeline WHERE project_id = ?',
                )
                .get(handle.id) as { seq: number }
            ).seq
            handle.database.db
              .prepare(
                `INSERT INTO ledger_timeline
                 (id, project_id, seq, story_time, chapter_no, summary, location, cast_json)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
              )
              .run(
                randomUUID(),
                handle.id,
                seq + 1,
                storyTime,
                chapterNo,
                summary,
                String(operation.location ?? ''),
                JSON.stringify(Array.isArray(operation.cast) ? operation.cast.map(String) : []),
              )
            result.timeline += 1
            break
          }
          case 'faction.upsert': {
            const a = String(operation.a ?? '').trim()
            const b = String(operation.b ?? '').trim()
            const relation = String(operation.relation ?? '').trim()
            if (!a || !b || !relation) {
              throw new InkError('INK_DELTA_LEDGER_INCONSISTENT', 'faction.upsert 缺 a/b/relation')
            }
            const existing = handle.database.db
              .prepare('SELECT id FROM ledger_faction WHERE project_id = ? AND a = ? AND b = ?')
              .get(handle.id, a, b) as { id: string } | undefined
            if (existing) {
              handle.database.db
                .prepare(
                  'UPDATE ledger_faction SET relation = ?, since = ?, evidence = ? WHERE id = ?',
                )
                .run(
                  relation,
                  Number(operation.since ?? chapterNo),
                  String(operation.evidence ?? ''),
                  existing.id,
                )
            } else {
              handle.database.db
                .prepare(
                  `INSERT INTO ledger_faction
                   (id, project_id, chapter_no, a, b, relation, since, evidence)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
                )
                .run(
                  randomUUID(),
                  handle.id,
                  chapterNo,
                  a,
                  b,
                  relation,
                  Number(operation.since ?? chapterNo),
                  String(operation.evidence ?? ''),
                )
            }
            result.factions += 1
            break
          }
          case 'power.upsert': {
            const owner = String(operation.owner ?? '').trim()
            const name = String(operation.name ?? '').trim()
            if (!owner || !name) {
              throw new InkError('INK_DELTA_LEDGER_INCONSISTENT', 'power.upsert 缺 owner/name')
            }
            const existing = handle.database.db
              .prepare(
                'SELECT id FROM ledger_power WHERE project_id = ? AND owner = ? AND name = ?',
              )
              .get(handle.id, owner, name) as { id: string } | undefined
            if (existing) {
              handle.database.db
                .prepare(
                  'UPDATE ledger_power SET level = ?, cost = ?, limits = ?, evidence = ? WHERE id = ?',
                )
                .run(
                  String(operation.level ?? ''),
                  String(operation.cost ?? ''),
                  String(operation.limits ?? ''),
                  String(operation.evidence ?? ''),
                  existing.id,
                )
            } else {
              handle.database.db
                .prepare(
                  `INSERT INTO ledger_power
                   (id, project_id, chapter_no, owner, name, level, cost, limits, evidence)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                )
                .run(
                  randomUUID(),
                  handle.id,
                  chapterNo,
                  owner,
                  name,
                  String(operation.level ?? ''),
                  String(operation.cost ?? ''),
                  String(operation.limits ?? ''),
                  String(operation.evidence ?? ''),
                )
            }
            result.powers += 1
            break
          }
          case 'address.upsert': {
            const fromEntity = String(operation.from ?? '').trim()
            const toEntity = String(operation.to ?? '').trim()
            const term = String(operation.term ?? '').trim()
            if (!fromEntity || !toEntity || !term) {
              throw new InkError('INK_DELTA_LEDGER_INCONSISTENT', 'address.upsert 缺 from/to/term')
            }
            const existing = handle.database.db
              .prepare(
                'SELECT id FROM ledger_address WHERE project_id = ? AND from_entity = ? AND to_entity = ? AND term = ?',
              )
              .get(handle.id, fromEntity, toEntity, term) as { id: string } | undefined
            if (existing) {
              handle.database.db
                .prepare('UPDATE ledger_address SET context = ?, evidence = ? WHERE id = ?')
                .run(String(operation.context ?? ''), String(operation.evidence ?? ''), existing.id)
            } else {
              handle.database.db
                .prepare(
                  `INSERT INTO ledger_address
                   (id, project_id, chapter_no, from_entity, to_entity, term, context, evidence)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
                )
                .run(
                  randomUUID(),
                  handle.id,
                  chapterNo,
                  fromEntity,
                  toEntity,
                  term,
                  String(operation.context ?? ''),
                  String(operation.evidence ?? ''),
                )
            }
            result.addresses += 1
            break
          }
          default:
            throw new InkError(
              'INK_DELTA_LEDGER_INCONSISTENT',
              `未知账本操作：${String(operation.op)}`,
            )
        }
      }
    })
    const deltaPath = this.writeYaml(root, 'ledger', `ch${padded(chapterNo)}.delta.yaml`, {
      schema: 'inkcube/ledger-delta@1',
      chapter: chapterNo,
      appliedAt: now,
      delta: operations,
    })
    return { ...result, deltaPath }
  }

  /**
   * 导入既有稿：逐章落盘为 P3 草稿，revision actor 标记 human:import，
   * 并写 state/import.json + ledger 待复核文件，提醒后续模型辅助对账。
   */
  importChapters(
    rootPathInput: string,
    chapters: readonly RawChapter[],
    source = 'import',
  ): ChapterSnapshot[] {
    if (chapters.length === 0) {
      throw new InkError('INK_PROJECT_INVALID_FIELD', '没有可导入的章节')
    }
    const { root } = this.handleFor(rootPathInput)
    const snapshots = chapters.map((chapter, index) => {
      const title = importHeading(chapter.title, index + 1)
      return this.saveDraft(
        root,
        index + 1,
        `# ${title}\n\n${chapter.content}`.trimEnd(),
        'human:import',
      )
    })
    mkdirSync(join(root, 'state'), { recursive: true })
    mkdirSync(join(root, 'ledger'), { recursive: true })
    writeFileSync(
      join(root, 'state', 'import.json'),
      JSON.stringify(
        {
          schema: 'inkcube/import@1',
          source,
          importedAt: new Date().toISOString(),
          needsReview: true,
          chapters: snapshots.map((chapter) => ({
            no: chapter.chapterNo,
            title: chapter.title,
            words: chapter.wordCount,
          })),
        },
        null,
        2,
      ),
      'utf8',
    )
    writeFileSync(
      join(root, 'ledger', 'import-pending.yaml'),
      stringifyYaml({
        schema: 'inkcube/ledger-import@1',
        needsReview: true,
        entities: [],
        note: '导入稿实体/时间线待模型辅助抽取与人工复核',
      }),
      'utf8',
    )
    return snapshots
  }

  saveReview(rootPathInput: string, chapterNo: number, review: Record<string, unknown>): string {
    const { root } = this.handleFor(rootPathInput)
    return this.writeYaml(root, 'reviews', `ch${padded(chapterNo)}.review.yaml`, review)
  }

  saveSummary(
    rootPathInput: string,
    chapterNo: number,
    summary: Record<string, unknown>,
    handoff: Record<string, unknown>,
  ): { summaryPath: string; handoffPath: string } {
    const { root } = this.handleFor(rootPathInput)
    return {
      summaryPath: this.writeYaml(root, 'summary', `ch${padded(chapterNo)}.card.yaml`, summary),
      handoffPath: this.writeYaml(root, 'handoff', `ch${padded(chapterNo)}.yaml`, handoff),
    }
  }

  saveFinal(rootPathInput: string, chapterNo: number, final: Record<string, unknown>): string {
    const { root } = this.handleFor(rootPathInput)
    return this.writeYaml(root, 'reviews', `ch${padded(chapterNo)}.final.yaml`, final)
  }

  readReview(rootPathInput: string, chapterNo: number): Record<string, unknown> | null {
    const { root } = this.handleFor(rootPathInput)
    const path = join(root, 'reviews', `ch${padded(chapterNo)}.review.yaml`)
    if (!existsSync(path)) return null
    try {
      const value = parseYaml(readFileSync(path, 'utf8')) as unknown
      return value && typeof value === 'object' ? (value as Record<string, unknown>) : null
    } catch {
      return null
    }
  }

  private writeYaml(
    root: string,
    directory: string,
    filename: string,
    value: Record<string, unknown>,
  ): string {
    const path = join(root, directory, filename)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, stringifyYaml(value), 'utf8')
    return path
  }

  private handleFor(rootPathInput: string): { root: string; handle: ProjectHandle } {
    const root = resolve(rootPathInput)
    let handle = this.handles.get(root)
    if (!handle) {
      handle = this.projects.open(root)
      this.handles.set(root, handle)
      this.register(root)
    }
    return { root, handle }
  }

  private register(rootPath: string): void {
    const roots = this.shelfRoots()
    if (!roots.includes(rootPath)) {
      roots.push(rootPath)
      writeFileSync(this.shelfPath, JSON.stringify(roots, null, 2), 'utf8')
    }
  }

  private shelfRoots(): string[] {
    if (!existsSync(this.shelfPath)) return []
    try {
      const value = JSON.parse(readFileSync(this.shelfPath, 'utf8')) as unknown
      return Array.isArray(value)
        ? value.filter((item): item is string => typeof item === 'string')
        : []
    } catch {
      return []
    }
  }
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

function padded(chapterNo: number): string {
  return String(chapterNo).padStart(3, '0')
}

function importHeading(title: string, chapterNo: number): string {
  const trimmed = title.trim() || `第${chapterNo}章`
  if (/^(?:第[0-9一二三四五六七八九十百千零两]+章|楔子|序章|尾声|后记|番外|前言)/u.test(trimmed)) {
    return trimmed
  }
  return `第${chapterNo}章 ${trimmed}`
}

function parseJsonValue(value: string | null): unknown {
  if (!value) return null
  try {
    return JSON.parse(value) as unknown
  } catch {
    return null
  }
}

function parseJsonObject(value: string | null): Record<string, unknown> {
  const parsed = parseJsonValue(value)
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : {}
}

function parseStringArray(value: string | null): string[] {
  const parsed = parseJsonValue(value)
  return Array.isArray(parsed)
    ? parsed.filter((item): item is string => typeof item === 'string')
    : []
}

function describeLocked(value: unknown): string | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'string') return value
  if (Array.isArray(value)) return value.map(String).join('、')
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

function parseLockedRecord(raw: string | null): Record<string, string> | undefined {
  const value = parseJsonValue(raw)
  if (value === null || value === undefined) return undefined
  if (typeof value === 'object' && !Array.isArray(value)) {
    const record = Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, item]) => [
        key,
        typeof item === 'string' ? item : String(item),
      ]),
    )
    if (Object.keys(record).length === 1 && typeof record.detail === 'string') {
      return classifyLocked(record.detail)
    }
    return record
  }
  if (typeof value === 'string') return classifyLocked(value)
  return classifyLocked(String(value))
}

function classifyLocked(value: string): Record<string, string> {
  if (value.includes('左眼') || value.includes('右眼') || value.includes('眼睛')) {
    return { eye: value }
  }
  if (value.includes('岁')) return { age: value }
  if (value.includes('身份')) return { identity: value }
  return { detail: value }
}

function readYamlObject(path: string): Record<string, unknown> | null {
  if (!existsSync(path)) return null
  try {
    const value = parseYaml(readFileSync(path, 'utf8')) as unknown
    return value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

function toGateReview(
  raw: Record<string, unknown> | null,
  subjectHash: string,
): GateReview | undefined {
  if (!raw) return undefined
  const rawScores = raw.scores
  const scores =
    rawScores && typeof rawScores === 'object' && !Array.isArray(rawScores)
      ? Object.fromEntries(
          Object.entries(rawScores as Record<string, unknown>)
            .map(([id, value]) => {
              if (typeof value === 'number') return [id, value] as const
              if (
                value &&
                typeof value === 'object' &&
                typeof (value as { score?: unknown }).score === 'number'
              ) {
                return [id, (value as { score: number }).score] as const
              }
              return null
            })
            .filter((entry): entry is readonly [string, number] => entry !== null),
        )
      : undefined
  const issues = Array.isArray(raw.issues)
    ? raw.issues
        .filter(
          (item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object',
        )
        .map((item) => ({
          code: String(item.code ?? 'R-X-00'),
          severity: (item.severity === 'blocking' || item.severity === 'report'
            ? item.severity
            : 'advisory') as 'blocking' | 'advisory' | 'report',
          anchor:
            item.anchor && typeof item.anchor === 'object'
              ? { quote: String((item.anchor as { quote?: unknown }).quote ?? '') }
              : undefined,
        }))
    : []
  const proofs = Array.isArray(raw.proofs)
    ? raw.proofs
        .filter(
          (item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object',
        )
        .map((item) => ({
          kind: String(item.kind ?? 'quote'),
          quote: String(item.quote ?? ''),
        }))
    : []
  return {
    subjectHash: typeof raw.subjectHash === 'string' ? raw.subjectHash : subjectHash,
    scores,
    issues,
    proofs,
  }
}
