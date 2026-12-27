import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { createSubmissionPackage, evaluateSubmission, type SubmissionInput } from '@inkcube/engine'

const chapters = [1, 2, 3].map((no) => ({
  no,
  title: `第${no}章 雾`,
  content: `# 第${no}章 雾\n\n雾把码头吃掉了，连灯都只剩一团黄。沈砚向前一步。`,
  score: 130,
}))

function input(overrides: Partial<SubmissionInput> = {}): SubmissionInput {
  return {
    project: {
      title: '雾港档案',
      genre: '悬疑',
      platform: 'fanqie',
      stylePack: 'cold-suspense',
      totalChapters: 10,
    },
    chapters,
    synopsis: '简'.repeat(150),
    tags: ['悬疑', '推理', '都市'],
    updatePlan: '每周更新 3 章',
    copyright: '作者保留全部版权',
    aiAssisted: true,
    notes: '本书使用 AI 辅助润色，最终由作者审核。',
    wordsMin: 10,
    wordsMax: 2000,
    minScore: 120,
    hookScore: 9,
    hooksVerified: true,
    coverCompliant: true,
    forbiddenWords: [],
    sensitiveFlags: [],
    ...overrides,
  }
}

describe('submission package', () => {
  it('13 项自查通过并生成投稿 zip', async () => {
    const value = input()
    const report = evaluateSubmission(value)
    expect(report.checks).toHaveLength(13)
    expect(report.machinePassed).toBe(true)
    expect(report.weightedScore).toBe(19)
    expect(report.passed).toBe(true)
    expect(report.missing).toEqual([])
    const { buffer, report: packaged } = await createSubmissionPackage(value)
    expect(packaged.passed).toBe(true)
    const zip = await JSZip.loadAsync(buffer)
    expect(zip.file('submission.json')).not.toBeNull()
    expect(zip.file('synopsis.txt')).not.toBeNull()
    expect(zip.file('self-check.md')).not.toBeNull()
    expect(zip.file('ai-statement.txt')).not.toBeNull()
    expect(zip.file('chapters/第001章_第1章_雾.txt')).not.toBeNull()
    const metadata = JSON.parse((await zip.file('submission.json')?.async('string')) ?? '{}') as {
      selfCheck: { passed: boolean }
      ai_assisted: boolean
    }
    expect(metadata.selfCheck.passed).toBe(true)
    expect(metadata.ai_assisted).toBe(true)
    const check = await zip.file('self-check.md')?.async('string')
    expect(check).toContain('19/19')
  })

  it('非番茄平台使用空格命名', async () => {
    const { buffer } = await createSubmissionPackage(
      input({
        project: { ...input().project, platform: 'qidian' },
      }),
    )
    const zip = await JSZip.loadAsync(buffer)
    expect(zip.file('chapters/第001章 第1章_雾.txt')).not.toBeNull()
  })

  it('SC-10 允许卷内连续章号，不再要求从第 1 章开始', () => {
    const content = (no: number) => `# 第${no}章 雾\n\n${'字'.repeat(2450)}`
    const report = evaluateSubmission(
      input({
        wordsMin: 2000,
        wordsMax: 3000,
        chapters: [11, 12, 13].map((no) => ({
          no,
          title: `第${no}章 雾`,
          content: content(no),
          score: 130,
        })),
      }),
    )
    expect(report.checks.find((check) => check.id === 'SC-10')?.passed).toBe(true)
    // SC-03 看投稿包前三章（而非硬编码章号 <= 3）。
    expect(report.checks.find((check) => check.id === 'SC-03')?.passed).toBe(true)
  })

  it('SC-09 与门控共用 detectAll：HTML 实体同样阻断排版规范', () => {
    const report = evaluateSubmission(
      input({
        chapters: [
          { ...chapters[0]!, content: '# 第1章 雾\n\n雾&nbsp;里有人。' },
          chapters[1]!,
          chapters[2]!,
        ],
      }),
    )
    const sc09 = report.checks.find((item) => item.id === 'SC-09')
    expect(sc09?.passed).toBe(false)
    expect(sc09?.note).toContain('R-F blocker')
    expect(report.machinePassed).toBe(false)
    expect(report.missing).toContain('SC-09')
  })

  it('机器硬门槛失败时整体不通过', () => {
    const report = evaluateSubmission(
      input({
        chapters: [
          { ...chapters[0]!, content: '# 第1章 雾\n\n**Markdown** 残留。' },
          chapters[1]!,
          chapters[2]!,
        ],
        updatePlan: '',
        forbiddenWords: ['码头'],
        sensitiveFlags: ['未成年'],
      }),
    )
    expect(report.machinePassed).toBe(false)
    expect(report.passed).toBe(false)
    expect(report.missing).toEqual(expect.arrayContaining(['SC-05', 'SC-06', 'SC-07', 'SC-09']))
  })

  it('自动检测 R-X-06 未成年保护并阻断 SC-06，不依赖调用方传 sensitiveFlags', () => {
    const report = evaluateSubmission(
      input({
        chapters: [
          { ...chapters[0]!, content: '# 第1章 雾\n\n未成年少女遭到性侵。' },
          chapters[1]!,
          chapters[2]!,
        ],
        forbiddenWords: undefined,
        sensitiveFlags: undefined,
      }),
    )
    const sc06 = report.checks.find((item) => item.id === 'SC-06')
    expect(sc06?.passed).toBe(false)
    expect(sc06?.note).toContain('R-X-06')
    expect(report.machinePassed).toBe(false)
    expect(report.passed).toBe(false)
  })

  it('R-X-01/R-X-02 自动提示供编辑复核，不阻断投稿自查', () => {
    const report = evaluateSubmission(
      input({
        chapters: [
          { ...chapters[0]!, content: '# 第1章 雾\n\n本书涉及政治与色情元素，但只作背景提及。' },
          chapters[1]!,
          chapters[2]!,
        ],
        forbiddenWords: undefined,
        sensitiveFlags: undefined,
      }),
    )
    const sc06 = report.checks.find((item) => item.id === 'SC-06')
    const sc07 = report.checks.find((item) => item.id === 'SC-07')
    expect(sc06?.passed).toBe(true)
    expect(sc06?.note).toContain('R-X-02')
    expect(sc07?.passed).toBe(true)
    expect(sc07?.note).toContain('R-X-01')
    expect(report.machinePassed).toBe(true)
    expect(report.passed).toBe(true)
  })

  it('模型与 hybrid 项缺失时低于通过线', () => {
    const report = evaluateSubmission(
      input({
        synopsis: '太短',
        tags: ['只有两个', '标签'],
        hookScore: 8,
        hooksVerified: false,
        notes: 'AI 辅助，最终由作者审核。',
        chapters: chapters.map((chapter) => ({ ...chapter, score: 100 })),
      }),
    )
    expect(report.machinePassed).toBe(true)
    expect(report.passed).toBe(false)
    expect(report.weightedScore).toBeLessThan(16)
    expect(report.missing).toEqual(expect.arrayContaining(['SC-01', 'SC-02', 'SC-03', 'SC-11']))
  })

  it('章号不连续、字数越界、缺 AI 声明都会失败', () => {
    const report = evaluateSubmission(
      input({
        chapters: [
          { ...chapters[0]!, no: 1, content: '# 第1章 雾\n\n短。' },
          { ...chapters[1]!, no: 3 },
        ],
        aiAssisted: false,
        notes: '无',
      }),
    )
    expect(report.machinePassed).toBe(false)
    expect(report.missing).toEqual(expect.arrayContaining(['SC-04', 'SC-10', 'SC-13']))
  })

  it('缺省可选项与失败包仍生成可修复的自查报告', async () => {
    const report = evaluateSubmission(
      input({
        minScore: undefined,
        hookScore: undefined,
        forbiddenWords: undefined,
        sensitiveFlags: undefined,
        chapters: [
          {
            no: 1,
            title: '第1章 雾',
            content: '没有标题的正文。',
            score: undefined,
          },
        ],
        tags: ['悬疑', '推理', '都市'],
        hooksVerified: false,
        coverCompliant: false,
        notes: '',
        aiAssisted: false,
      }),
    )
    expect(report.passed).toBe(false)
    expect(report.missing).toEqual(expect.arrayContaining(['SC-03', 'SC-11', 'SC-12', 'SC-13']))
    const missingHook = evaluateSubmission(input({ minScore: undefined, hookScore: undefined }))
    expect(missingHook.checks.find((item) => item.id === 'SC-03')).toMatchObject({
      passed: false,
    })
    const { buffer } = await createSubmissionPackage(
      input({
        minScore: 120,
        hookScore: 9,
        chapters: [{ no: 1, title: '第1章 雾', content: '没有标题的正文。', score: 130 }],
        tags: ['悬疑', '推理', '都市'],
        hooksVerified: false,
        coverCompliant: false,
        notes: '',
        aiAssisted: false,
      }),
    )
    const zip = await JSZip.loadAsync(buffer)
    const selfCheck = await zip.file('self-check.md')?.async('string')
    expect(selfCheck).toContain('未通过')
    expect(selfCheck).toContain('待修复')
    expect(selfCheck).toContain('×')
    const statement = await zip.file('ai-statement.txt')?.async('string')
    expect(statement).toContain('未使用 AI')
    const chapter = await zip.file('chapters/第001章_第1章_雾.txt')?.async('string')
    expect(chapter).toContain('# 第1章 雾')
    const metadata = JSON.parse((await zip.file('submission.json')?.async('string')) ?? '{}') as {
      chapters: Array<{ score: number | null }>
    }
    expect(metadata.chapters[0]?.score).toBe(130)
  })
})
