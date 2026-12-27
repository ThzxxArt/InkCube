import { join } from 'node:path'
import { mkdirSync } from 'node:fs'
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import type { PluginSummary } from '@inkcube/contract'
import {
  TraceService,
  WorkspaceService,
  createDiagnosticBundle,
  type DiagnosticReport,
} from '@inkcube/engine'
import type { InkDatabase } from '@inkcube/store'
import { openDatabase } from '@inkcube/store'
import { tempProject } from '../kernel/helpers.js'

const app = {
  name: 'InkCube',
  version: '0.4.0',
  electron: '45.5.0',
  node: '24.9.0',
  platform: 'linux',
  rulepackVersion: '1.0.5',
  schemaVersion: 2,
}

function setup() {
  const base = tempProject()
  const root = join(base, 'book')
  const service = new WorkspaceService(join(base, 'shelf.json'))
  service.create({
    title: '诊断样书',
    genre: '悬疑',
    platform: 'fanqie',
    stylePack: 'cold-suspense',
    totalChapters: 10,
    wordsMin: 10,
    wordsMax: 2000,
    budgetCents: 3000,
    rootPath: root,
  })
  service.saveDraft(root, 1, '# 第1章 雾\n\n诊断包绝不能包含这段正文。')
  return { service, root }
}

async function reportFrom(buffer: Buffer): Promise<DiagnosticReport> {
  const zip = await JSZip.loadAsync(buffer)
  const text = await zip.file('diagnostic.json')?.async('string')
  return JSON.parse(text ?? '{}') as DiagnosticReport
}

describe('diagnostic bundle', () => {
  it('包含版本、插件、DB 完整性与事件元数据，不含正文和绝对路径', async () => {
    const { service, root } = setup()
    try {
      const handle = (
        service as unknown as { handles: Map<string, { database: InkDatabase }> }
      ).handles.get(root)
      if (!handle) throw new Error('handle missing')
      const trace = new TraceService(handle.database)
      const run = trace.startRun({
        projectId: service.list()[0]?.id,
        agentId: 'drafter',
        model: 'm',
      })
      trace.append(run.id, 'assistant', { content: '敏感正文不应出现' })
      const plugins: PluginSummary[] = [
        {
          id: 'demo',
          name: 'Demo',
          version: '0.1.0',
          kinds: ['tool'],
          enabled: true,
          status: 'active',
          permissions: { fs: { read: [join(root, 'chapters')] } },
        },
      ]
      const buffer = await createDiagnosticBundle({ app, plugins, projectRoot: root })
      const report = await reportFrom(buffer)
      expect(report.schema).toBe('inkcube/diagnostic@1')
      expect(report.app.version).toBe('0.4.0')
      expect(report.app.rulepackVersion).toBe('1.0.5')
      expect(report.app.schemaVersion).toBe(2)
      expect(report.database?.integrity).toBe('ok')
      expect(report.database?.tables.project).toBe(1)
      expect(report.database?.recentEvents).toHaveLength(1)
      expect(report.database?.recentEvents[0]?.payloadBytes).toBeGreaterThan(0)
      expect(JSON.stringify(report)).not.toContain('诊断包绝不能包含这段正文')
      expect(JSON.stringify(report)).not.toContain(root)
      expect(JSON.stringify(report)).not.toContain('敏感正文不应出现')
      await expect(
        (await JSZip.loadAsync(buffer)).file('README.txt')?.async('string'),
      ).resolves.toContain('不包含正文')
    } finally {
      service.closeAll()
    }
  })

  it('诊断包附带最近日志并脱敏路径与密钥', async () => {
    const base = tempProject()
    const root = join(base, 'book')
    const buffer = await createDiagnosticBundle({
      app,
      plugins: [],
      paths: [base],
      logs: [
        JSON.stringify({ msg: `project at ${root}`, level: 'info' }),
        JSON.stringify({ msg: 'key sk-abcdefghijklmnop', level: 'warn' }),
        JSON.stringify({ msg: 'key oc_sk_abcdefghijklmnop_qrstuv', level: 'warn' }),
        JSON.stringify({ msg: 'auth Bearer abc.def-123', level: 'error' }),
      ],
    })
    const zip = await JSZip.loadAsync(buffer)
    const logs = await zip.file('logs.txt')?.async('string')
    expect(logs).toContain('[path]')
    expect(logs).not.toContain(root)
    expect(logs).not.toContain('sk-abcdefghijklmnop')
    expect(logs).not.toContain('oc_sk_abcdefghijklmnop_qrstuv')
    expect(logs).not.toContain('Bearer abc.def-123')
    const report = await reportFrom(buffer)
    expect(report.logs?.lines).toBe(4)
    expect(report.logs?.bytes).toBeGreaterThan(0)
    const windowsBuffer = await createDiagnosticBundle({
      app,
      plugins: [],
      paths: ['C:\\Users\\demo'],
      logs: [JSON.stringify({ msg: 'project at C:\\Users\\demo\\book' })],
    })
    const windowsLogs = await (
      await JSZip.loadAsync(windowsBuffer)
    )
      .file('logs.txt')!
      .async('string')
    expect(windowsLogs).toContain('[path]')
    expect(windowsLogs).not.toContain('C:\\\\Users\\\\demo')
  })

  it('插件 lastError 与 permissions 中的绝对路径同样按 paths 脱敏', async () => {
    const base = tempProject()
    const root = join(base, 'book')
    mkdirSync(root, { recursive: true })
    const userData = join(base, 'userData')
    const buffer = await createDiagnosticBundle({
      app,
      paths: [userData],
      projectRoot: root,
      plugins: [
        {
          id: 'leaky',
          name: 'Leaky',
          version: '0.1.0',
          kinds: ['tool'],
          enabled: true,
          status: 'failed',
          lastError: `load failed at ${join(userData, 'plugins/leaky/src/index.ts')}`,
          permissions: { fs: { read: [join(userData, 'plugins/leaky/assets')] } },
        },
      ],
    })
    const report = await reportFrom(buffer)
    const json = JSON.stringify(report)
    expect(json).not.toContain(userData)
    expect(json).toContain('[path]')
    // JSON.stringify 会把 Windows 路径的反斜杠转义成两个反斜杠，先归一化 JSON 转义再断言。
    const normalized = json.split(String.fromCharCode(92, 92)).join('/')
    expect(normalized).toContain('plugins/leaky/src/index.ts')
  })

  it('没有项目目录或数据库时仍生成基础诊断', async () => {
    const base = tempProject()
    const report = await (async () => {
      const buffer = await createDiagnosticBundle({
        app,
        plugins: [
          {
            id: 'no-project',
            name: 'No project',
            version: '0.1.0',
            kinds: ['tool'],
            enabled: true,
            status: 'active',
            permissions: { fs: { read: [join(base, 'x')] }, count: 1, empty: null },
          },
        ],
        projectRoot: join(base, 'missing'),
        runtime: { arch: 'x64', release: 'test', totalMemory: 1, freeMemory: 2 },
      })
      return reportFrom(buffer)
    })()
    expect(report.database).toBeNull()
    expect(report.project).toBeNull()
    expect(report.runtime.arch).toBe('x64')
  })

  it('无 projectRoot 时保留插件原始权限值；空库 project 为 null', async () => {
    const base = tempProject()
    const plain = await (async () => {
      const buffer = await createDiagnosticBundle({
        app,
        plugins: [
          {
            id: 'plain',
            name: 'Plain',
            version: '0.1.0',
            kinds: ['tool'],
            enabled: true,
            status: 'active',
            permissions: { fs: { read: ['/literal'] }, flag: true },
          },
        ],
      })
      return reportFrom(buffer)
    })()
    expect(JSON.stringify(plain)).toContain('/literal')

    const emptyRoot = join(base, 'empty')
    mkdirSync(emptyRoot, { recursive: true })
    const database = openDatabase({ path: join(emptyRoot, 'inkcube.db') })
    database.close()
    const empty = await (async () => {
      const buffer = await createDiagnosticBundle({ app, plugins: [], projectRoot: emptyRoot })
      return reportFrom(buffer)
    })()
    expect(empty.project).toBeNull()
    expect(empty.database?.integrity).toBe('ok')
  })
})
