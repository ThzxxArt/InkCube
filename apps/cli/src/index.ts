#!/usr/bin/env node
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, extname, join } from 'node:path'
import { parseArgs } from 'node:util'
import { RULEPACK_VERSION } from '@inkcube/contract'
import { countChars } from '@inkcube/domain'
import { readProjectExport } from '@inkcube/engine'
import { createProjectBundle, restoreProjectBundle } from '@inkcube/engine'
import { exportDocx, exportEpub, toMarkdown, toPlainText } from '@inkcube/export'
import { assertRulepackIntegrity, inspectRulepackIntegrity, lintText } from '@inkcube/rules'
import { openDatabase } from '@inkcube/store'

const HELP = `InkCube CLI (headless)

用法:
  inkcube schema                 校验 SQLite 迁移（26 表 / 5 索引 / 8 账本）
  inkcube lint <file>            对章节 Markdown 跑确定性机检
  inkcube count <file>           按规则书 §11.1 统计字数
  inkcube export <projectRoot>   导出整本书（md / txt / docx / epub）
  inkcube bundle <projectRoot>   打包 .inkproject（文件 + DB 快照 + manifest）
  inkcube restore <bundle>       还原 .inkproject 到新目录
  inkcube rules                  输出规则包概览
  inkcube version                输出版本

export 选项:
  -o, --out <file>               输出文件；目录则按书名生成
  -f, --format <format>           md | txt | docx | epub（默认按扩展名）
  --no-toc                       不生成目录（md）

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

function resolveOutPath(out: string, format: ExportFormat, title: string): string {
  if (!out) return `${title}.${format}`
  try {
    if (statSync(out).isDirectory()) return join(out, `${title}.${format}`)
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
  const target = resolveOutPath(
    out ?? `${data.project.title}.${format}`,
    format,
    data.project.title,
  )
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
      process.stdout.write(`inkcube 0.4.0 (rulepack ${RULEPACK_VERSION})\n`)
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
