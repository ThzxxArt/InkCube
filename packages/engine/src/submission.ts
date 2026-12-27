import JSZip from 'jszip'
import type { ProjectSummary } from '@inkcube/contract'
import { countChars, formatChapterHeading } from '@inkcube/domain'
import { detectAll } from '@inkcube/rules'

export type SubmissionCheckSource = 'machine' | 'hybrid' | 'model'

export interface SubmissionChapter {
  no: number
  title: string
  content: string
  score?: number | null
}

export interface SubmissionInput {
  project: Pick<ProjectSummary, 'title' | 'genre' | 'platform' | 'stylePack' | 'totalChapters'>
  chapters: SubmissionChapter[]
  synopsis: string
  tags: string[]
  updatePlan: string
  copyright: string
  aiAssisted: boolean
  notes: string
  wordsMin: number
  wordsMax: number
  minScore?: number
  hookScore?: number
  hooksVerified?: boolean
  coverCompliant?: boolean
  forbiddenWords?: string[]
  sensitiveFlags?: string[]
}

export interface SubmissionCheck {
  id: `SC-${string}`
  name: string
  source: SubmissionCheckSource
  weight: number
  passed: boolean
  note: string
}

export interface SubmissionReport {
  checks: SubmissionCheck[]
  weightedScore: number
  maxScore: number
  passed: boolean
  machinePassed: boolean
  missing: string[]
}

export interface SubmissionPackage {
  buffer: Buffer
  report: SubmissionReport
}

const WEIGHT: Record<SubmissionCheckSource, number> = { machine: 1, hybrid: 2, model: 3 }
const MAX_SCORE = 19
const PASS_SCORE = 16

/**
 * 平台投稿包：按 13 项自查生成报告与 zip。
 * machine 项全部通过 + 加权分 ≥16 才判定通过；不代投稿、不规避平台风控。
 */
export async function createSubmissionPackage(input: SubmissionInput): Promise<SubmissionPackage> {
  const report = evaluateSubmission(input)
  const zip = new JSZip()
  zip.file('submission.json', `${JSON.stringify(submissionMetadata(input, report), null, 2)}\n`)
  zip.file('synopsis.txt', `${input.synopsis.trim()}\n`)
  zip.file('ai-statement.txt', aiStatement(input))
  zip.file('self-check.md', selfCheckMarkdown(input, report))
  for (const chapter of input.chapters) {
    const name = chapterFilename(input.project.platform, chapter)
    zip.file(`chapters/${name}`, `${chapterText(chapter).trim()}\n`)
  }
  const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
  return { buffer, report }
}

export function evaluateSubmission(input: SubmissionInput): SubmissionReport {
  // SC-09 与门控共用同一套机检口径：detectAll 覆盖 HTML 实体等
  // lintText 子集之外但属于 R-F blocking 的格式问题，避免投稿包假绿。
  const findings = input.chapters.flatMap((chapter) =>
    detectAll(chapterText(chapter), { platform: input.project.platform }).map((finding) => ({
      ...finding,
      chapterNo: chapter.no,
    })),
  )
  const minScore = input.minScore ?? 120
  // SC-03 按投稿包内的前三章判断，与 SC-10 允许卷内非第 1 章起连续编号保持一致。
  const firstThree = input.chapters.slice(0, 3)
  const firstThreePass =
    firstThree.length === 3 && firstThree.every((chapter) => (chapter.score ?? -1) >= minScore)
  const titleLength = countChars(input.project.title)
  const tagsValid = input.tags.length >= 3 && input.tags.length <= 5
  const sequential =
    input.chapters.length > 0 &&
    input.chapters.every(
      (chapter, index) => index === 0 || chapter.no === input.chapters[index - 1]!.no + 1,
    )
  const forbidden = (input.forbiddenWords ?? []).filter((word) =>
    input.chapters.some((chapter) => word && chapter.content.includes(word)),
  )
  const explicitSensitive = input.sensitiveFlags ?? []
  const compliance = input.chapters.flatMap((chapter) =>
    detectAll(chapterText(chapter), { platform: input.project.platform })
      .filter((finding) => /^R-X-(01|02|06)$/u.test(finding.code))
      .map((finding) => ({ ...finding, chapterNo: chapter.no })),
  )
  const rx06 = compliance.filter((finding) => finding.code === 'R-X-06')
  const rx02 = compliance.filter((finding) => finding.code === 'R-X-02')
  const rx01 = compliance.filter((finding) => finding.code === 'R-X-01')
  const chapterList = (items: Array<{ chapterNo: number }>): string =>
    [...new Set(items.map((item) => item.chapterNo))].sort((left, right) => left - right).join('、')
  const sensitivePassed = explicitSensitive.length === 0 && rx06.length === 0
  const sensitiveNote =
    explicitSensitive.length > 0
      ? explicitSensitive.join('、')
      : rx06.length > 0
        ? `检测到 R-X-06（第 ${chapterList(rx06)} 章）`
        : rx02.length > 0
          ? `无 R-X-06；R-X-02 提示第 ${chapterList(rx02)} 章，供编辑复核`
          : '无标记'
  const forbiddenPassed = forbidden.length === 0
  const forbiddenNote =
    forbidden.length > 0
      ? `命中：${forbidden.join('、')}`
      : rx01.length > 0
        ? `R-X-01 提示第 ${chapterList(rx01)} 章，供编辑复核`
        : '未命中'
  const formatBlockers = findings.filter(
    (finding) => finding.code.startsWith('R-F-') && finding.severity === 'blocking',
  )
  const checks: SubmissionCheck[] = [
    check(
      'SC-01',
      '书名与标签',
      'hybrid',
      titleLength <= 20 && tagsValid,
      `书名 ${titleLength} 字，标签 ${input.tags.length} 个`,
    ),
    check(
      'SC-02',
      '简介/导语',
      'model',
      countChars(input.synopsis) >= 150 && countChars(input.synopsis) <= 300,
      `${countChars(input.synopsis)} 字（目标 150–300）`,
    ),
    check(
      'SC-03',
      '黄金三章',
      'hybrid',
      firstThreePass && (input.hookScore ?? 0) >= 9,
      firstThreePass ? `第 1 章开篇钩子 ${input.hookScore ?? 0}/15` : '前三章分数不足',
    ),
    check(
      'SC-04',
      '章节字数',
      'machine',
      input.chapters.length > 0 &&
        input.chapters.every((chapter) => {
          const chars = countChars(chapter.content)
          return chars >= input.wordsMin && chars <= input.wordsMax
        }),
      `${input.wordsMin}–${input.wordsMax} 字`,
    ),
    check('SC-05', '更新节奏声明', 'machine', input.updatePlan.trim().length > 0, input.updatePlan),
    check('SC-06', '敏感内容', 'machine', sensitivePassed, sensitiveNote),
    check('SC-07', '平台禁词', 'machine', forbiddenPassed, forbiddenNote),
    check(
      'SC-08',
      '版权与 AI 声明',
      'machine',
      input.copyright.trim().length > 0 && typeof input.aiAssisted === 'boolean',
      input.aiAssisted ? 'AI 参与：是' : 'AI 参与：否',
    ),
    check(
      'SC-09',
      '排版规范',
      'machine',
      formatBlockers.length === 0,
      formatBlockers.length === 0 ? 'R-F blocker 为 0' : `${formatBlockers.length} 个 R-F blocker`,
    ),
    check(
      'SC-10',
      '目录与卷结构',
      'machine',
      sequential,
      sequential ? `1–${input.chapters.length} 章连续` : '章号缺失/跳号/重号',
    ),
    check(
      'SC-11',
      '完读钩子',
      'model',
      input.hooksVerified === true,
      input.hooksVerified ? '抽检通过' : '未完成模型抽检',
    ),
    check(
      'SC-12',
      '封面与素材',
      'machine',
      input.coverCompliant === true,
      input.coverCompliant ? '符合平台要求' : '未确认封面素材',
    ),
    check(
      'SC-13',
      '免责与备注',
      'machine',
      input.notes.trim().length > 0 && /(AI|人工智能)/iu.test(input.notes),
      input.notes.trim() || '缺少 AI 参与说明',
    ),
  ]
  const weightedScore = checks.reduce(
    (sum, item) => sum + (item.passed ? WEIGHT[item.source] : 0),
    0,
  )
  const machinePassed = checks
    .filter((item) => item.source === 'machine')
    .every((item) => item.passed)
  return {
    checks,
    weightedScore,
    maxScore: MAX_SCORE,
    passed: machinePassed && weightedScore >= PASS_SCORE,
    machinePassed,
    missing: checks.filter((item) => !item.passed).map((item) => item.id),
  }
}

function check(
  id: `SC-${string}`,
  name: string,
  source: SubmissionCheckSource,
  passed: boolean,
  note: string,
): SubmissionCheck {
  return { id, name, source, weight: WEIGHT[source], passed, note }
}

function submissionMetadata(input: SubmissionInput, report: SubmissionReport): unknown {
  return {
    format: 'inkcube/submission@1',
    generatedAt: new Date().toISOString(),
    project: {
      title: input.project.title,
      genre: input.project.genre,
      platform: input.project.platform,
      stylePack: input.project.stylePack,
      totalChapters: input.project.totalChapters,
    },
    synopsis: input.synopsis,
    tags: input.tags,
    updatePlan: input.updatePlan,
    copyright: input.copyright,
    ai_assisted: input.aiAssisted,
    notes: input.notes,
    chapters: input.chapters.map((chapter) => ({
      no: chapter.no,
      title: chapter.title,
      words: countChars(chapter.content),
      score: chapter.score ?? null,
      file: chapterFilename(input.project.platform, chapter),
    })),
    selfCheck: report,
  }
}

function selfCheckMarkdown(input: SubmissionInput, report: SubmissionReport): string {
  const lines = [
    `# ${input.project.title} · 投稿自查`,
    '',
    `- 目标平台：${input.project.platform}`,
    `- 加权得分：${report.weightedScore}/${report.maxScore}（通过线 ${PASS_SCORE}）`,
    `- 机器硬门槛：${report.machinePassed ? '通过' : '未通过'}`,
    `- 结论：${report.passed ? '可投稿' : '待修复'}`,
    '',
    '| 编号 | 自查项 | 来源 | 权重 | 结果 | 说明 |',
    '| --- | --- | --- | --- | --- | --- |',
    ...report.checks.map(
      (item) =>
        `| ${item.id} | ${item.name} | ${item.source} | ${item.weight} | ${item.passed ? '√' : '×'} | ${item.note} |`,
    ),
    '',
  ]
  return lines.join('\n')
}

function aiStatement(input: SubmissionInput): string {
  return [
    `《${input.project.title}》AI 参与说明`,
    '',
    input.aiAssisted
      ? '本书在创作过程中使用了 AI 辅助（构思、润色或校对）。所有最终文本由作者审核并承担责任。'
      : '本书未使用 AI 生成正文。',
    '',
    `版权声明：${input.copyright}`,
    '',
    input.notes,
    '',
  ].join('\n')
}

function chapterFilename(platform: ProjectSummary['platform'], chapter: SubmissionChapter): string {
  const safe = chapter.title.replace(/[\\/:*?"<>|\s]+/gu, '_').slice(0, 40)
  const prefix = String(chapter.no).padStart(3, '0')
  if (platform === 'fanqie') return `第${prefix}章_${safe}.txt`
  return `第${prefix}章 ${safe}.txt`
}

function chapterText(chapter: SubmissionChapter): string {
  const value = chapter.content.trimStart()
  if (value.startsWith('# ')) return chapter.content
  return `# ${formatChapterHeading(chapter.no, chapter.title)}\n\n${chapter.content}`
}
