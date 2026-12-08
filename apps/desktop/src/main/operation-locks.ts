import { InkError } from '@inkcube/contract'

export type ProjectOperationKind = 'chapter' | 'stage' | 'blueprint' | 'nightrun'

export interface ActiveProjectOperation {
  kind: ProjectOperationKind
  label: string
  startedAt: number
}

const OPERATION_LABELS: Record<ProjectOperationKind, string> = {
  chapter: '章节生成',
  stage: '阶段任务',
  blueprint: '蓝图生成',
  nightrun: '夜航',
}

/**
 * 项目级写锁。
 *
 * 旧实现用四个全局布尔值锁住整章生成、人工阶段、蓝图与夜航；只要 A 项目
 * 在生成，切到 B 项目后所有写操作都会被拒绝，切项目也就失去了意义。
 * 项目目录、SQLite 连接与账本写入本来就是按书隔离的，这里把锁收敛到 projectId。
 */
export class ProjectOperationLocks {
  private readonly active = new Map<string, ActiveProjectOperation>()

  begin(projectId: string, kind: ProjectOperationKind): ActiveProjectOperation {
    if (!projectId) {
      throw new InkError('INK_PROJECT_INVALID_FIELD', '项目 ID 不能为空')
    }
    const current = this.active.get(projectId)
    if (current) {
      throw new InkError(
        'INK_PIPE_ALREADY_RUNNING',
        `${current.label}正在运行；请等待完成或先中止，再操作这本书`,
        { projectId, kind: current.kind },
      )
    }
    const operation: ActiveProjectOperation = {
      kind,
      label: OPERATION_LABELS[kind],
      startedAt: Date.now(),
    }
    this.active.set(projectId, operation)
    return operation
  }

  end(projectId: string, kind?: ProjectOperationKind): void {
    const current = this.active.get(projectId)
    if (!current) return
    if (kind && current.kind !== kind) return
    this.active.delete(projectId)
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
