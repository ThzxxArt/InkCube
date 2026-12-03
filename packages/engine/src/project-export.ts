import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { ProjectSummary } from '@inkcube/contract'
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
      .prepare('SELECT no, title, score FROM chapter WHERE project_id = ? ORDER BY no')
      .all(project.id) as Array<{ no: number; title: string; score: number | null }>
    const chapters = rows.map((row) => {
      const path = join(root, 'chapters', `chapter-${String(row.no).padStart(3, '0')}.md`)
      return {
        no: row.no,
        title: extractChapterTitle(`# ${row.title}`, row.title),
        content: existsSync(path) ? stripChapterHeading(readFileSync(path, 'utf8')) : '',
        score: row.score,
      }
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
