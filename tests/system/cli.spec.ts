import { spawnSync, type SpawnSyncReturns } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { readProjectExport, WorkspaceService } from '@inkcube/engine'

const repoRoot = process.cwd()
const cliEntry = join(repoRoot, 'apps/cli/src/index.ts')
const cleanText = '# 第1章 标题\n\n（配对）【也配对】'

interface CommandResult {
  status: number | null
  stdout: string
  stderr: string
}

function runCli(args: string[], cwd = repoRoot): CommandResult {
  const result: SpawnSyncReturns<string> = spawnSync(
    process.execPath,
    ['--import', 'tsx', cliEntry, ...args],
    {
      cwd,
      encoding: 'utf8',
      env: { ...process.env, NO_COLOR: '1' },
      timeout: 90_000,
    },
  )
  if (result.error) throw result.error
  return { status: result.status, stdout: result.stdout, stderr: result.stderr }
}

function chapterText(no: number): string {
  const paragraph = (value: string): string => `${value}。`
  return [
    `# 第${no}章 雾港`,
    '',
    paragraph('沈砚沿着码头往前走，雾里只剩一盏昏黄的灯'),
    paragraph('他把账本压在鱼筐底下，数着自己的脚步'),
    paragraph('管事老刁从雾里浮出来，伸手拦住了去路'),
    paragraph('阿棠把一张旧船票塞进他手里，低声说别回头'),
    paragraph('远处传来第一声钟响，码头上的灯一盏接一盏熄灭'),
    paragraph('沈砚贴着墙根往前走，听见身后有人踩碎了积水'),
    paragraph('他握紧账本，决定在天亮以前找到最后一页的答案'),
    paragraph('沈砚继续向前，账本最后一页写着他自己的名字'),
  ].join('\n\n')
}

describe('headless CLI 全命令真实链路', { timeout: 120_000 }, () => {
  let tempRoot = ''
  let shelfPath = ''
  let bookRoot = ''
  let importRoot = ''
  let workspace: WorkspaceService

  beforeAll(async () => {
    tempRoot = mkdtempSync(join(tmpdir(), 'inkcube-cli-system-'))
    shelfPath = join(tempRoot, 'shelf.json')
    bookRoot = join(tempRoot, 'book')
    importRoot = join(tempRoot, 'import-book')
    workspace = new WorkspaceService(shelfPath, {
      resourcesDir: join(repoRoot, 'resources'),
    })
    workspace.create({
      title: '雾港档案',
      genre: '悬疑',
      platform: 'fanqie',
      stylePack: 'cold-suspense',
      totalChapters: 12,
      wordsMin: 120,
      wordsMax: 3000,
      budgetCents: 3000,
      rootPath: bookRoot,
    })
    workspace.confirmStyle(bookRoot)
    for (let no = 1; no <= 4; no += 1) {
      workspace.saveDraft(bookRoot, no, chapterText(no))
    }
    for (let no = 1; no <= 3; no += 1) {
      await workspace.archive(bookRoot, no, `第${no}章 雾港`, chapterText(no), 128)
    }
    workspace.create({
      title: '导入测试书',
      genre: '悬疑',
      platform: 'fanqie',
      stylePack: 'cold-suspense',
      totalChapters: 12,
      wordsMin: 120,
      wordsMax: 3000,
      budgetCents: 3000,
      rootPath: importRoot,
    })
    workspace.closeAll()
    writeFileSync(join(tempRoot, 'clean.txt'), cleanText, 'utf8')
    writeFileSync(
      join(tempRoot, 'import.txt'),
      ['第一章 雾', '雾里有人。', '', '第二章 灯', '灯灭了。'].join('\n'),
      'utf8',
    )
    writeFileSync(
      join(tempRoot, 'synopsis.txt'),
      '雾港的巡夜人沈砚替人跑码头，却在账本最后一页看见自己的名字。他必须在码头公会封锁全城之前，查清妹妹失踪与这本账的关系，同时面对管事老刁的追捕和阿棠隐瞒多年的旧船票真相。'.repeat(
        2,
      ),
      'utf8',
    )
  }, 180_000)

  afterAll(() => {
    workspace.closeAll()
    rmSync(tempRoot, { recursive: true, force: true })
  })

  it('version / rules / schema 返回真实版本与规则包状态', () => {
    const version = runCli(['version'])
    expect(version.status).toBe(0)
    expect(version.stdout).toMatch(/inkcube \d+\.\d+\.\d+/u)
    expect(version.stdout).toContain('rulepack')

    const rules = runCli(['rules', '--json'])
    expect(rules.status).toBe(0)
    const report = JSON.parse(rules.stdout) as {
      codes: number
      blocking: number
      advisory: number
      dimensions: number
    }
    expect(report.codes).toBe(67)
    expect(report.blocking + report.advisory).toBeGreaterThan(0)

    const schema = runCli(['schema', '--json'])
    expect(schema.status).toBe(0)
    expect(JSON.parse(schema.stdout)).toMatchObject({
      tables: 26,
      indexes: 5,
      ledgerTables: 8,
    })
  })

  it('count / lint 对文件做确定性检查', () => {
    const count = runCli(['count', join(tempRoot, 'clean.txt'), '--json'])
    expect(count.status).toBe(0)
    const counted = JSON.parse(count.stdout) as { file: string; chars: number }
    expect(counted.chars).toBeGreaterThan(0)

    const lint = runCli(['lint', join(tempRoot, 'clean.txt')])
    expect(lint.status).toBe(0)
    expect(lint.stdout).toContain('PASS')
  })

  it('lint 初始化规则包并识别规则包词表中的 AI 自述语', () => {
    const file = join(tempRoot, 'ai-phrase.txt')
    writeFileSync(file, '# 第1章 测试\n\n作为人工智能我无法继续。\n', 'utf8')
    const lint = runCli(['lint', file])
    expect(lint.status).toBe(1)
    expect(lint.stdout).toContain('R-L-01')
  })

  it('export 生成 md / txt / docx / epub 四种真实文件', { timeout: 90_000 }, () => {
    const outputs = [
      ['md', 'book.md'],
      ['txt', 'book.txt'],
      ['docx', 'book.docx'],
      ['epub', 'book.epub'],
    ] as const
    for (const [format, filename] of outputs) {
      const target = join(tempRoot, filename)
      const result = runCli(['export', bookRoot, '--format', format, '--out', target, '--json'])
      expect(result.status, `${format}: ${result.stderr}`).toBe(0)
      const payload = JSON.parse(result.stdout) as { output: string; bytes: number }
      expect(payload.output).toBe(target)
      expect(payload.bytes).toBe(statSync(target).size)
      expect(payload.bytes).toBeGreaterThan(0)
      const head = readFileSync(target).subarray(0, 2).toString('utf8')
      if (format === 'docx' || format === 'epub') expect(head).toBe('PK')
    }
    expect(readFileSync(join(tempRoot, 'book.md'), 'utf8')).toContain('雾港档案')
    expect(readFileSync(join(tempRoot, 'book.txt'), 'utf8')).toContain('账本最后一页')
  })

  it('export 不把书名当路径，恶意标题不能逃出输出目录', () => {
    const escapeRoot = join(tempRoot, 'escape-book')
    workspace.create({
      title: '../escape',
      genre: '悬疑',
      platform: 'fanqie',
      stylePack: 'cold-suspense',
      totalChapters: 3,
      wordsMin: 120,
      wordsMax: 3000,
      budgetCents: 3000,
      rootPath: escapeRoot,
    })
    workspace.confirmStyle(escapeRoot)
    workspace.saveDraft(escapeRoot, 1, chapterText(1))
    const out = join(tempRoot, 'escape-out')
    mkdirSync(out, { recursive: true })
    const result = runCli(['export', escapeRoot, '--format', 'md', '--out', out, '--json'])
    expect(result.status, result.stderr).toBe(0)
    const payload = JSON.parse(result.stdout) as { output: string }
    expect(payload.output.startsWith(out)).toBe(true)
    expect(existsSync(payload.output)).toBe(true)
    expect(existsSync(join(tempRoot, 'escape.md'))).toBe(false)
  })

  it('import 预览后 commit 真实落盘，并追加到既有项目', () => {
    const preview = runCli(['import', join(tempRoot, 'import.txt'), '--json'])
    expect(preview.status).toBe(0)
    const parsed = JSON.parse(preview.stdout) as {
      chapters: Array<{ title: string; content: string }>
    }
    expect(parsed.chapters).toHaveLength(2)
    expect(parsed.chapters[0]!.title).toBe('第一章 雾')

    const commit = runCli([
      'import',
      join(tempRoot, 'import.txt'),
      '--project',
      importRoot,
      '--commit',
    ])
    expect(commit.status, commit.stderr).toBe(0)
    expect(commit.stdout).toContain('已导入 2 章')
    const exported = readProjectExport(importRoot)
    expect(exported.chapters.map((chapter) => chapter.no)).toEqual([1, 2])
    expect(exported.chapters[0]!.content).toContain('雾里有人')

    const second = runCli([
      'import',
      join(tempRoot, 'import.txt'),
      '--project',
      importRoot,
      '--commit',
      '--json',
    ])
    expect(second.status, second.stderr).toBe(0)
    expect(readProjectExport(importRoot).chapters.map((chapter) => chapter.no)).toEqual([
      1, 2, 3, 4,
    ])
  })

  it('report 输出真实审稿报告', () => {
    const out = join(tempRoot, 'report.md')
    const result = runCli(['report', bookRoot, '--out', out, '--json'])
    expect(result.status, result.stderr).toBe(0)
    const report = readFileSync(out, 'utf8')
    expect(report).toContain('雾港档案')
    expect(report.length).toBeGreaterThan(100)
  })

  it('bundle / restore 往返保留项目、章节与数据库', () => {
    const bundle = join(tempRoot, 'book.inkproject')
    const created = runCli(['bundle', bookRoot, '--out', bundle, '--json'])
    expect(created.status, created.stderr).toBe(0)
    expect(existsSync(bundle)).toBe(true)
    expect(statSync(bundle).size).toBeGreaterThan(0)

    const restoredRoot = join(tempRoot, 'restored')
    const restored = runCli(['restore', bundle, '--out', restoredRoot, '--json'])
    expect(restored.status, restored.stderr).toBe(0)
    const summary = JSON.parse(restored.stdout) as { title: string; rootPath: string }
    expect(summary.title).toBe('雾港档案')
    expect(summary.rootPath).toBe(restoredRoot)
    const original = readProjectExport(bookRoot)
    const data = readProjectExport(restoredRoot)
    expect(data.project.id).not.toBe(original.project.id)
    expect(data.chapters).toHaveLength(4)
    expect(data.chapters[0]!.score).toBe(128)
  })

  it('submission 生成可通过的投稿包与 13 项自查', () => {
    const out = join(tempRoot, 'submission.zip')
    const result = runCli([
      'submission',
      bookRoot,
      '--out',
      out,
      '--synopsis',
      join(tempRoot, 'synopsis.txt'),
      '--tags',
      '悬疑,雾港,长篇',
      '--update-plan',
      '每周更新 3 章',
      '--copyright',
      '作者保留全部版权',
      '--notes',
      '本书使用 AI 辅助，最终由作者审核。',
      '--hook-score',
      '12',
      '--cover-ok',
      '--hooks-ok',
      '--json',
    ])
    expect(result.status, `${result.stderr}\n${result.stdout}`).toBe(0)
    const report = JSON.parse(result.stdout) as {
      passed: boolean
      score: number
      output: string
      missing: string[]
    }
    expect(report.passed).toBe(true)
    expect(report.missing).toEqual([])
    expect(report.score).toBe(19)
    expect(readFileSync(out).subarray(0, 2).toString('utf8')).toBe('PK')
  })

  it('lint / submission 失败路径返回非零并给出可操作原因', () => {
    const blocked = join(tempRoot, 'blocked.txt')
    writeFileSync(blocked, '# 第1章 标题\n\n作为 AI 我不能继续写。', 'utf8')
    const lint = runCli(['lint', blocked])
    expect(lint.status).toBe(1)
    expect(lint.stdout).toContain('R-L-01')

    const out = join(tempRoot, 'submission-failed.zip')
    const submission = runCli([
      'submission',
      bookRoot,
      '--out',
      out,
      '--synopsis',
      join(tempRoot, 'synopsis.txt'),
      '--tags',
      '悬疑,雾港,长篇',
      '--json',
    ])
    expect(submission.status).toBe(1)
    const report = JSON.parse(submission.stdout) as { passed: boolean; missing: string[] }
    expect(report.passed).toBe(false)
    expect(report.missing).toEqual(expect.arrayContaining(['SC-03', 'SC-11', 'SC-12']))
    expect(readFileSync(out).subarray(0, 2).toString('utf8')).toBe('PK')
  })

  it('非法用法返回非零退出码且不写坏文件', () => {
    const unknown = runCli(['not-a-command'])
    expect(unknown.status).toBe(2)
    expect(unknown.stderr).toContain('未知命令')

    const missingRoot = runCli(['export', join(tempRoot, 'missing')])
    expect(missingRoot.status).toBe(1)
    expect(missingRoot.stderr).toContain('inkcube:')

    const missingOut = runCli(['bundle', bookRoot])
    expect(missingOut.status).toBe(1)
    expect(missingOut.stderr).toContain('缺少 --out')
  })
})
