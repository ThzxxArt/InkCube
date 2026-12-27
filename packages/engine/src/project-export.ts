import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { InkError, type ProjectSummary } from '@inkcube/contract'
import { extractChapterTitle, stripChapterHeading } from '@inkcube/domain'
import { openDatabase } from '@inkcube/store'
import { ProjectService } from './project.js'

export interface ProjectChapterData {
  no: number
  title: string
  content: string
  score: number | null
}

export interface ProjectExportData {
  project: ProjectSummary
  settings: {
    wordsMin: number
    wordsMax: number
    minScore: number
    budgetCents: number
  }
  chapters: ProjectChapterData[]
}

/**
 * 读取一个可导出的项目快照：项目元信息来自 SQLite，正文来自 chapters/*.md。
 * 使用独立只读连接，不占用项目锁，因此 CLI 可在桌面端打开项目时导出。
 */
export function readProjectExport(rootPathInput: string): ProjectExportData {
  const root = resolve(rootPathInput)
  const project = new ProjectService().summary(root)
  const database = openDatabase({ path: join(root, 'inkcube.db') })
  try {
    const settings = database.db
      .prepare('SELECT words_min, words_max, min_score, budget_cents FROM project WHERE id = ?')
      .get(project.id) as {
      words_min: number
      words_max: number
      min_score: number
      budget_cents: number
    }
    const rows = database.db
      .prepare(
        'SELECT no, title, score, content_hash FROM chapter WHERE project_id = ? ORDER BY no',
      )
      .all(project.id) as Array<{
      no: number
      title: string
      score: number | null
      content_hash: string | null
    }>
    const chapters = rows.flatMap((row) => {
      const path = join(root, 'chapters', `chapter-${String(row.no).padStart(3, '0')}.md`)
      const exists = existsSync(path)
      // 已写入过的章节必须有正文文件且 hash 一致；静默导出空串会丢章。
      if (row.content_hash) {
        if (!exists) {
          throw new InkError('INK_SCHEMA_DIGEST_MISMATCH', `第 ${row.no} 章正文文件缺失，无法导出`)
        }
        const raw = readFileSync(path, 'utf8')
        const digest = createHash('sha256').update(raw).digest('hex')
        if (digest !== row.content_hash) {
          throw new InkError(
            'INK_SCHEMA_DIGEST_MISMATCH',
            `第 ${row.no} 章正文与索引 hash 不一致，请先恢复或重新保存`,
          )
        }
        const content = stripChapterHeading(raw)
        if (!content.trim()) return []
        return [
          {
            no: row.no,
            title: extractChapterTitle(`# ${row.title}`, row.title),
            content,
            score: row.score,
          },
        ]
      }
      // 蓝图/章卡阶段会预建 chapter 行；没有正文的空章不应进入导出与投稿包。
      if (!exists) return []
      const content = stripChapterHeading(readFileSync(path, 'utf8'))
      if (!content.trim()) return []
      return [
        {
          no: row.no,
          title: extractChapterTitle(`# ${row.title}`, row.title),
          content,
          score: row.score,
        },
      ]
    })
    return {
      project,
      settings: {
        wordsMin: settings.words_min,
        wordsMax: settings.words_max,
        minScore: settings.min_score,
        budgetCents: settings.budget_cents,
      },
      chapters,
    }
  } finally {
    database.close()
  }
}
