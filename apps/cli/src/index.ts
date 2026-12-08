#!/usr/bin/env node
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, extname, join } from 'node:path'
import { parseArgs } from 'node:util'
import { RULEPACK_VERSION } from '@inkcube/contract'
import { countChars } from '@inkcube/domain'
import { readProjectExport } from '@inkcube/engine'
import { createProjectBundle, restoreProjectBundle } from '@inkcube/engine'
import { createSubmissionPackage } from '@inkcube/engine'
import { splitManuscript, WorkspaceService } from '@inkcube/engine'
import { exportDocx, exportEpub, toMarkdown, toPlainText } from '@inkcube/export'
import { assertRulepackIntegrity, inspectRulepackIntegrity, lintText } from '@inkcube/rules'
import { openDatabase } from '@inkcube/store'

function appVersion(): string {
  try {
    const raw = JSON.parse(
      readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'),
    ) as { version?: unknown }
    return typeof raw.version === 'string' ? raw.version : '0.0.0'
  } catch {
    return '0.0.0'
  }
}

const HELP = `InkCube CLI (headless)

用法:
  inkcube schema                 校验 SQLite 迁移（26 表 / 5 索引 / 8 账本）
  inkcube lint <file>            对章节 Markdown 跑确定性机检
  inkcube count <file>           按规则书 §11.1 统计字数
  inkcube export <projectRoot>   导出整本书（md / txt / docx / epub）
  inkcube import <file>          预览既有稿切分（--commit 落盘）
  inkcube submission <root>      生成平台投稿包（13 项自查）
  inkcube report <projectRoot>   导出审稿报告（Markdown）
  inkcube bundle <projectRoot>   打包 .inkproject（文件 + DB 快照 + manifest）
  inkcube restore <bundle>       还原 .inkproject 到新目录
  inkcube rules                  输出规则包概览
  inkcube version                输出版本

export 选项:
  -o, --out <file>               输出文件；目录则按书名生成
  -f, --format <format>           md | txt | docx | epub（默认按扩展名）
  --no-toc                       不生成目录（md）

submission 选项:
  -o, --out <file>               输出 zip
  --synopsis <file>              简介文本文件
  --tags <a,b,c>                 3–5 个标签
  --update-plan <text>           更新节奏声明
  --copyright <text>             版权声明
  --notes <text>                 AI 参与说明与备注
  --hook-score <0-15>            第 1 章开篇钩子分
  --min-score <n>                黄金三章门槛（默认 120）
  --cover-ok                     封面素材已确认
  --hooks-ok                     完读钩子已抽检
  --forbidden <a,b>              平台禁词
  --no-ai                        未使用 AI

import 选项:
  --project <root>               目标项目目录
  --commit                       确认切分并落盘
  --chapter-regex <regex>        自定义章节标题正则
  --no-preamble                  不把卷首内容作为前言

全局选项:
  --json                         以 JSON 输出
  -h, --help                     显示帮助
`

type ExportFormat = 'md' | 'txt' | 'docx' | 'epub'

function formatFromPath(path: string): ExportFormat {
  const extension = extname(path).toLowerCase()
  if (extension === '.md') return 'md'
  if (extension === '.txt') return 'txt'
  if (extension === '.docx') return 'docx'
  if (extension === '.epub') return 'epub'
  throw new Error(`无法从扩展名判断导出格式：${path}；请显式指定 --format`)
}

function safeFilename(value: string, fallback: string): string {
  const cleaned = value
    // 书名是用户输入，不能直接当路径：去掉分隔符/盘符/控制字符。
    .replace(/[\\/:*?"<>|]/gu, '_')
    .replace(/\p{Cc}/gu, '_')
    .replace(/[. ]+$/u, '')
    .trim()
    .slice(0, 120)
  return !cleaned || cleaned === '.' || cleaned === '..' ? fallback : cleaned
}

function resolveOutPath(out: string | undefined, format: ExportFormat, title: string): string {
  const filename = `${safeFilename(title, 'inkcube-export')}.${format}`
  if (!out) return filename
  try {
    if (statSync(out).isDirectory()) return join(out, filename)
  } catch {
    // 输出路径尚不存在：按文件处理
  }
  return out
}

async function exportProject(
  root: string,
  out: string | undefined,
  formatInput: string | undefined,
  includeToc: boolean,
): Promise<string> {
  const data = readProjectExport(root)
  const knownExtension = ['.md', '.txt', '.docx', '.epub'].includes(
    extname(out ?? '').toLowerCase(),
  )
  const format =
    (formatInput as ExportFormat | undefined) ??
    (out && knownExtension ? formatFromPath(out) : 'md')
  if (!['md', 'txt', 'docx', 'epub'].includes(format)) {
    throw new Error(`未知导出格式：${format}`)
  }
  const target = resolveOutPath(out, format, data.project.title)
  mkdirSync(dirname(target), { recursive: true })
  switch (format) {
    case 'md':
      writeFileSync(target, toMarkdown(data.project, data.chapters, { includeToc }), 'utf8')
      break
    case 'txt':
      writeFileSync(target, toPlainText(data.chapters), 'utf8')
      break
    case 'docx':
      writeFileSync(target, await exportDocx(data.project, data.chapters))
      break
    case 'epub':
      writeFileSync(target, await exportEpub(data.project, data.chapters))
      break
  }
  return target
}

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({
    options: {
      json: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
      out: { type: 'string', short: 'o' },
      format: { type: 'string', short: 'f' },
      'no-toc': { type: 'boolean', default: false },
      synopsis: { type: 'string' },
      tags: { type: 'string' },
      'update-plan': { type: 'string' },
      copyright: { type: 'string' },
      notes: { type: 'string' },
      'hook-score': { type: 'string' },
      'min-score': { type: 'string' },
      'cover-ok': { type: 'boolean', default: false },
      'hooks-ok': { type: 'boolean', default: false },
      forbidden: { type: 'string' },
      'no-ai': { type: 'boolean', default: false },
      project: { type: 'string' },
      commit: { type: 'boolean', default: false },
      'chapter-regex': { type: 'string' },
      'no-preamble': { type: 'boolean', default: false },
    },
    allowPositionals: true,
  })

  if (values.help || positionals.length === 0) {
    process.stdout.write(HELP)
    return 0
  }

  const [command, ...args] = positionals
  switch (command) {
    case 'version':
      process.stdout.write(`inkcube ${appVersion()} (rulepack ${RULEPACK_VERSION})\n`)
      return 0
    case 'rules': {
      assertRulepackIntegrity()
      const report = inspectRulepackIntegrity()
      if (values.json) process.stdout.write(`${JSON.stringify(report, null, 2)}\n`)
      else {
        process.stdout.write(
          `规则包 ${RULEPACK_VERSION}: ${report.codes} 码（${report.blocking} blocking / ${report.advisory} advisory），${report.dimensions} 维 / ${report.dimensionTotal} 分\n`,
        )
      }
      return 0
    }
    case 'schema': {
      const database = openDatabase()
      const stats = database.assertSchema()
      database.close()
      if (values.json) process.stdout.write(`${JSON.stringify(stats, null, 2)}\n`)
      else
        process.stdout.write(
          `schema OK: ${stats.tables} 表 / ${stats.indexes} 索引 / ${stats.ledgerTables} 账本\n`,
        )
      return 0
    }
    case 'count': {
      const file = args[0]
      if (!file) throw new Error('缺少文件路径')
      const text = readFileSync(file, 'utf8')
      if (values.json)
        process.stdout.write(`${JSON.stringify({ file, chars: countChars(text) })}\n`)
      else process.stdout.write(`${countChars(text)} 字\t${file}\n`)
      return 0
    }
    case 'lint': {
      const file = args[0]
      if (!file) throw new Error('缺少文件路径')
      const text = readFileSync(file, 'utf8')
      const findings = lintText(text)
      if (values.json) process.stdout.write(`${JSON.stringify(findings, null, 2)}\n`)
      else if (findings.length === 0) process.stdout.write(`PASS\t${file}\n`)
      else {
        for (const item of findings) {
          process.stdout.write(`${item.severity.toUpperCase()}\t${item.code}\t${item.message}\n`)
        }
      }
      return findings.some((item) => item.severity === 'blocking') ? 1 : 0
    }
    case 'export': {
      const root = args[0]
      if (!root) throw new Error('缺少项目目录')
      const target = await exportProject(root, values.out, values.format, !values['no-toc'])
      if (values.json)
        process.stdout.write(
          `${JSON.stringify({ project: root, output: target, bytes: statSync(target).size })}\n`,
        )
      else process.stdout.write(`${target}\n`)
      return 0
    }
    case 'bundle': {
      const root = args[0]
      if (!root) throw new Error('缺少项目目录')
      if (!values.out) throw new Error('缺少 --out')
      const manifest = await createProjectBundle(root, values.out)
      if (values.json)
        process.stdout.write(
          `${JSON.stringify({ output: values.out, project: manifest.project, bytes: statSync(values.out).size })}\n`,
        )
      else process.stdout.write(`${values.out}\n`)
      return 0
    }
    case 'submission': {
      const root = args[0]
      if (!root) throw new Error('缺少项目目录')
      if (!values.out) throw new Error('缺少 --out')
      if (!values.synopsis) throw new Error('缺少 --synopsis <file>')
      const data = readProjectExport(root)
      const { buffer, report } = await createSubmissionPackage({
        project: data.project,
        chapters: data.chapters,
        synopsis: readFileSync(values.synopsis, 'utf8'),
        tags: (values.tags ?? '')
          .split(',')
          .map((tag) => tag.trim())
          .filter(Boolean),
        updatePlan: values['update-plan'] ?? '每周更新 3 章',
        copyright: values.copyright ?? '作者保留全部版权',
        aiAssisted: !values['no-ai'],
        notes: values.notes ?? '本书使用 AI 辅助，最终由作者审核。',
        wordsMin: data.settings.wordsMin,
        wordsMax: data.settings.wordsMax,
        minScore: Number(values['min-score'] ?? data.settings.minScore),
        hookScore: Number(values['hook-score'] ?? 0),
        hooksVerified: values['hooks-ok'],
        coverCompliant: values['cover-ok'],
        forbiddenWords: (values.forbidden ?? '')
          .split(',')
          .map((word) => word.trim())
          .filter(Boolean),
      })
      writeFileSync(values.out, buffer)
      if (values.json) {
        process.stdout.write(
          `${JSON.stringify({ output: values.out, passed: report.passed, score: report.weightedScore, missing: report.missing }, null, 2)}\n`,
        )
      } else {
        process.stdout.write(
          `投稿包 ${values.out}：${report.weightedScore}/${report.maxScore}，${report.passed ? '可投稿' : `待修复 ${report.missing.join(', ')}`}\n`,
        )
      }
      return report.passed ? 0 : 1
    }
    case 'import': {
      const file = args[0]
      if (!file) throw new Error('缺少文件路径')
      const pattern = values['chapter-regex'] ? new RegExp(values['chapter-regex'], 'u') : undefined
      const chapters = splitManuscript(readFileSync(file, 'utf8'), {
        headingPattern: pattern,
        includePreamble: !values['no-preamble'],
      })
      if (chapters.length === 0) throw new Error('没有识别到可导入的章节')
      if (values.json) {
        process.stdout.write(`${JSON.stringify({ source: file, chapters }, null, 2)}\n`)
      } else {
        for (const chapter of chapters) {
          process.stdout.write(
            `${String(chapter.startLine).padStart(5)}  ${String(chapter.chars).padStart(6)} 字  ${chapter.title}\n`,
          )
        }
      }
      if (!values.commit) {
        if (!values.json) process.stdout.write('\n预览完成；确认边界后加 --commit 落盘。\n')
        return 0
      }
      if (!values.project) throw new Error('--commit 需要 --project <root>')
      const service = new WorkspaceService(
        join(tmpdir(), `inkcube-import-${process.pid}-${Date.now()}.json`),
      )
      try {
        service.open(values.project)
        const snapshots = service.importChapters(values.project, chapters, basename(file))
        if (!values.json) {
          process.stdout.write(`已导入 ${snapshots.length} 章 → ${values.project}\n`)
        }
      } finally {
        service.closeAll()
      }
      return 0
    }
    case 'report': {
      const root = args[0]
      if (!root) throw new Error('缺少项目目录')
      if (!values.out) throw new Error('缺少 --out')
      const service = new WorkspaceService(
        join(tmpdir(), `inkcube-report-${process.pid}-${Date.now()}.json`),
      )
      try {
        service.open(root)
        const markdown = service.qualityReport(root)
        writeFileSync(values.out, markdown, 'utf8')
        if (values.json) {
          process.stdout.write(
            `${JSON.stringify({ project: root, output: values.out, bytes: Buffer.byteLength(markdown) })}\n`,
          )
        } else {
          process.stdout.write(`${values.out}\n`)
        }
      } finally {
        service.closeAll()
      }
      return 0
    }
    case 'restore': {
      const bundle = args[0]
      if (!bundle) throw new Error('缺少包路径')
      if (!values.out) throw new Error('缺少 --out')
      const summary = await restoreProjectBundle(bundle, values.out)
      if (values.json) process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`)
      else process.stdout.write(`${summary.title} → ${summary.rootPath}\n`)
      return 0
    }
    default:
      process.stderr.write(`未知命令：${command}\n\n${HELP}`)
      return 2
  }
}

try {
  process.exitCode = await main()
} catch (error) {
  const message = error instanceof Error ? error.message : String(error)
  process.stderr.write(`inkcube: ${message}\n`)
  process.exitCode = 1
}
