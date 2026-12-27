import { existsSync } from 'node:fs'
import { freemem, release, totalmem } from 'node:os'
import { join } from 'node:path'
import JSZip from 'jszip'
import type { PluginSummary } from '@inkcube/contract'
import { openDatabase } from '@inkcube/store'

export interface DiagnosticAppInfo {
  name: string
  version: string
  electron: string
  node: string
  platform: string
  /** 内置规则包版本；诊断包用于确认门控结论对应的规则集。 */
  rulepackVersion?: string
  /** 当前应用支持的 SQLite schema 版本。 */
  schemaVersion?: number
}

export interface DiagnosticInput {
  app: DiagnosticAppInfo
  plugins: PluginSummary[]
  projectRoot?: string
  /** 最近的运行日志行；写入 logs.txt 前会脱敏。 */
  logs?: string[]
  /** 需要从日志中抹去的绝对路径（userData / 项目根等）。 */
  paths?: string[]
  runtime?: {
    arch?: string
    release?: string
    totalMemory?: number
    freeMemory?: number
  }
}

export interface DiagnosticReport {
  schema: 'inkcube/diagnostic@1'
  generatedAt: string
  app: DiagnosticAppInfo
  runtime: Record<string, unknown>
  plugins: PluginSummary[]
  project: Record<string, unknown> | null
  logs: { lines: number; bytes: number } | null
  database: {
    integrity: string
    tables: Record<string, number>
    recentEvents: Array<{
      seq: number
      runId: string
      kind: string
      at: string
      payloadBytes: number
    }>
  } | null
}

/**
 * 诊断包：版本、插件、DB 完整性、最近 500 条事件元数据、系统信息。
 * 不包含正文、密钥、绝对路径；hash 类的完整性信息保留。
 */
export async function createDiagnosticBundle(input: DiagnosticInput): Promise<Buffer> {
  const report = collectDiagnostic(input)
  const logs = redactLogs(input.logs ?? [], [
    ...(input.paths ?? []),
    ...(input.projectRoot ? [input.projectRoot] : []),
  ])
  const zip = new JSZip()
  zip.file('diagnostic.json', `${JSON.stringify(report, null, 2)}\n`)
  if (logs.length > 0) zip.file('logs.txt', `${logs.join('\n')}\n`)
  zip.file(
    'README.txt',
    [
      'InkCube 诊断包',
      '',
      '本包不包含正文、密钥或绝对路径。',
      'diagnostic.json 记录版本、插件、数据库完整性与最近事件元数据。',
      'logs.txt 是最近运行日志，已抹去 userData / 项目绝对路径、API Key 与 Bearer 令牌。',
      '如需附加失败章节片段，必须由用户显式勾选。',
      '',
    ].join('\n'),
  )
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
}

function pathVariants(path: string): string[] {
  // JSON Lines / JSON 字符串里的 Windows 路径会变成双反斜杠，两个变体都要抹。
  return [...new Set([path, JSON.stringify(path).slice(1, -1)])]
}

function redactPaths(value: string, paths: readonly string[]): string {
  let output = value
  for (const path of paths) {
    for (const variant of pathVariants(path)) {
      output = output.split(variant).join('[path]')
    }
  }
  return output
}

function redactLogs(logs: string[], paths: string[]): string[] {
  const normalizedPaths = paths.filter((path) => path.trim()).sort((a, b) => b.length - a.length)
  return logs.map((line) => redactSecrets(redactPaths(line, normalizedPaths)))
}

function redactSecrets(value: string): string {
  return value
    .replace(/\boc_sk_[A-Za-z0-9_-]{8,}/giu, '[redacted-key]')
    .replace(/\bsk-[A-Za-z0-9_-]{8,}/giu, '[redacted-key]')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/giu, 'Bearer [redacted]')
}

export function collectDiagnostic(input: DiagnosticInput): DiagnosticReport {
  const secretPaths = [...(input.paths ?? []), ...(input.projectRoot ? [input.projectRoot] : [])]
    .filter((path) => path.trim())
    .sort((a, b) => b.length - a.length)
  const report: DiagnosticReport = {
    schema: 'inkcube/diagnostic@1',
    generatedAt: new Date().toISOString(),
    app: input.app,
    runtime: {
      arch: input.runtime?.arch ?? process.arch,
      release: input.runtime?.release ?? release(),
      totalMemory: input.runtime?.totalMemory ?? totalmem(),
      freeMemory: input.runtime?.freeMemory ?? freemem(),
    },
    logs: input.logs?.length
      ? {
          lines: input.logs.length,
          bytes: Buffer.byteLength(input.logs.join('\n'), 'utf8'),
        }
      : null,
    plugins: input.plugins.map((plugin) => {
      const copy = { ...plugin }
      delete copy.path
      if (copy.lastError) {
        copy.lastError = redactValue(copy.lastError, secretPaths) as string
      }
      copy.permissions = redactValue(plugin.permissions, secretPaths) as Record<string, unknown>
      return copy
    }),
    project: null,
    database: null,
  }
  if (!input.projectRoot) return report
  const databasePath = join(input.projectRoot, 'inkcube.db')
  if (!existsSync(databasePath)) return report

  const database = openDatabase({ path: databasePath })
  try {
    const integrity = String(database.db.pragma('integrity_check', { simple: true }))
    const tables = database.db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
      .all() as Array<{ name: string }>
    const counts: Record<string, number> = {}
    for (const table of tables) {
      const row = database.db.prepare(`SELECT count(*) AS count FROM "${table.name}"`).get() as {
        count: number
      }
      counts[table.name] = row.count
    }
    const project = database.db
      .prepare(
        'SELECT id, genre, platform, total_chapters, schema_version, created_at FROM project LIMIT 1',
      )
      .get() as
      | {
          id: string
          genre: string
          platform: string
          total_chapters: number
          schema_version: number
          created_at: string
        }
      | undefined
    const events = database.db
      .prepare(
        `SELECT seq, run_id, kind, at, payload_bytes FROM run_event
         ORDER BY seq DESC LIMIT 500`,
      )
      .all() as Array<{
      seq: number
      run_id: string
      kind: string
      at: string
      payload_bytes: number
    }>
    report.project = project
      ? {
          id: project.id,
          genre: project.genre,
          platform: project.platform,
          totalChapters: project.total_chapters,
          schemaVersion: project.schema_version,
          createdAt: project.created_at,
        }
      : null
    report.database = {
      integrity,
      tables: counts,
      recentEvents: events.reverse().map((event) => ({
        seq: event.seq,
        runId: event.run_id,
        kind: event.kind,
        at: event.at,
        payloadBytes: event.payload_bytes,
      })),
    }
  } finally {
    database.close()
  }
  return report
}

function redactValue(value: unknown, secretPaths: readonly string[] = []): unknown {
  if (typeof value === 'string') {
    return redactSecrets(redactPaths(value, secretPaths))
  }
  if (Array.isArray(value)) return value.map((item) => redactValue(item, secretPaths))
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, item]) => [
        key,
        redactValue(item, secretPaths),
      ]),
    )
  }
  return value
}
