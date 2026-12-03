import type { ProjectSummary } from '@inkcube/contract'

export interface ChapterExport {
  no: number
  title: string
  content: string
}

export interface ExportOptions {
  includeToc?: boolean
  volumeTitle?: string
}

export function toMarkdown(
  project: Pick<ProjectSummary, 'title'>,
  chapters: readonly ChapterExport[],
  options: ExportOptions = {},
): string {
  const lines: string[] = [`# ${project.title}`, '']
  if (options.includeToc ?? true) {
    lines.push('## 目录', '')
    for (const chapter of chapters) {
      lines.push(`- 第${chapter.no}章 ${chapter.title}`)
    }
    lines.push('')
  }

  for (const chapter of chapters) {
    lines.push(`## 第${chapter.no}章 ${chapter.title}`, '', chapter.content.trim(), '')
  }
  return lines.join('\n').trimEnd() + '\n'
}

export function toPlainText(chapters: readonly ChapterExport[]): string {
  return chapters
    .map((chapter) => `第${chapter.no}章 ${chapter.title}\n\n${chapter.content.trim()}`)
    .join('\n\n')
    .trimEnd()
    .concat('\n')
}

export function toInkProjectManifest(project: ProjectSummary): string {
  return JSON.stringify(
    {
      format: 'inkcube/inkproject@1',
      project: {
        id: project.id,
        title: project.title,
        genre: project.genre,
        platform: project.platform,
        stylePack: project.stylePack,
        archivedChapters: project.archivedChapters,
        totalChapters: project.totalChapters,
      },
      exportedAt: new Date().toISOString(),
    },
    null,
    2,
  )
}
