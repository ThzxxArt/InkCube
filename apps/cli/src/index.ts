#!/usr/bin/env node
import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { RULEPACK_VERSION } from '@inkcube/contract'
import { countChars } from '@inkcube/domain'
import { assertRulepackIntegrity, inspectRulepackIntegrity, lintText } from '@inkcube/rules'
import { openDatabase } from '@inkcube/store'

const HELP = `InkCube CLI (headless)

用法:
  inkcube schema                 校验 SQLite 迁移（24 表 / 4 索引 / 8 账本）
  inkcube lint <file>            对章节 Markdown 跑确定性机检
  inkcube count <file>           按规则书 §11.1 统计字数
  inkcube rules                  输出规则包概览
  inkcube version                输出版本

选项:
  --json                         以 JSON 输出
  -h, --help                     显示帮助
`

function main(): number {
  const { values, positionals } = parseArgs({
    options: {
      json: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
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
      process.stdout.write(`inkcube 0.1.0 (rulepack ${RULEPACK_VERSION})\n`)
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
    default:
      process.stderr.write(`未知命令：${command}\n\n${HELP}`)
      return 2
  }
}

try {
  process.exitCode = main()
} catch (error) {
  const message = error instanceof Error ? error.message : String(error)
  process.stderr.write(`inkcube: ${message}\n`)
  process.exitCode = 1
}
