import { InkError } from '@inkcube/contract'

export type ProjectOperationKind = 'chapter' | 'stage' | 'blueprint' | 'nightrun'

export interface ProjectOperationMeta {
  /** 传给 run.cancel 的操作键，必须与 activeOperationControllers 的 key 一致。 */
  key: string
  chapterNo?: number
  /** 可覆盖默认展示名，例如夜航的“夜航 · 3 章”。 */
  label?: string
}

export interface ActiveProjectOperation {
  kind: ProjectOperationKind
  label: string
  key: string
  chapterNo?: number
  startedAt: number
}

const OPERATION_LABELS: Record<ProjectOperationKind, string> = {
  chapter: '章节生成',
  stage: '阶段任务',
  blueprint: '蓝图生成',
  nightrun: '夜航',
}

/**
 * 同一项目的后台任务运行期间，是否允许保存指定章节的草稿。
 * 夜航会跨章写正文/账本，蓝图会重建章卡，二者一律拒绝；
 * 单章生成/阶段任务只锁本章，其他章节的草稿保存是安全的。
 */
export function allowsDraftSaveWhileActive(
  operation: ActiveProjectOperation | undefined,
  chapterNo: number | undefined,
): boolean {
  if (!operation) return true
  if (operation.kind === 'nightrun' || operation.kind === 'blueprint') return false
  if (operation.chapterNo === undefined || chapterNo === undefined) return false
  return operation.chapterNo !== chapterNo
}

/**
 * 项目级写锁。
 *
 * 旧实现用四个全局布尔值锁住整章生成、人工阶段、蓝图与夜航；只要 A 项目
 * 在生成，切到 B 项目后所有写操作都会被拒绝，切项目也就失去了意义。
 * 项目目录、SQLite 连接与账本写入本来就是按书隔离的，这里把锁收敛到 projectId。
 *
 * 除互斥外，锁还保存取消键与章节号，供渲染层在重载后恢复后台任务状态。
 */
export class ProjectOperationLocks {
  private readonly active = new Map<string, ActiveProjectOperation>()

  begin(
    projectId: string,
    kind: ProjectOperationKind,
    meta: ProjectOperationMeta,
  ): ActiveProjectOperation {
    if (!projectId) {
      throw new InkError('INK_PROJECT_INVALID_FIELD', '项目 ID 不能为空')
    }
    const current = this.active.get(projectId)
    if (current) {
      throw new InkError(
        'INK_PIPE_ALREADY_RUNNING',
        `${current.label}正在运行；请等待完成或先中止，再操作这本书`,
        { projectId, kind: current.kind, key: current.key },
      )
    }
    const operation: ActiveProjectOperation = {
      kind,
      label: meta.label ?? OPERATION_LABELS[kind],
      key: meta.key,
      ...(meta.chapterNo !== undefined ? { chapterNo: meta.chapterNo } : {}),
      startedAt: Date.now(),
    }
    this.active.set(projectId, operation)
    return operation
  }

  end(projectId: string, kind?: ProjectOperationKind): boolean {
    const current = this.active.get(projectId)
    if (!current) return false
    if (kind && current.kind !== kind) return false
    this.active.delete(projectId)
    return true
  }

  get(projectId: string): ActiveProjectOperation | undefined {
    return this.active.get(projectId)
  }

  isBusy(projectId: string): boolean {
    return this.active.has(projectId)
  }

  anyBusy(): boolean {
    return this.active.size > 0
  }

  entries(): Array<{ projectId: string; operation: ActiveProjectOperation }> {
    return [...this.active.entries()].map(([projectId, operation]) => ({ projectId, operation }))
  }

  clear(): void {
    this.active.clear()
  }
}
