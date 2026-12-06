import type { ModelActivity } from '@inkcube/contract'

export interface ModelDeltaEvent {
  type: 'text' | 'reasoning'
  text: string
}

export const MODEL_PURPOSE_LABEL: Record<string, string> = {
  blueprint: '生成蓝图',
  plans: '生成章卡',
  world: '生成世界观',
  plan: '生成章卡',
  draft: '撰写正文',
  review: '评审与机检',
  semantic: '语义一致性校验',
  ledger: '同步八类账本',
  summary: '摘要与交接',
  revise: '修订正文',
}

export type ModelActivitySender = (activity: ModelActivity) => void

/**
 * 把模型活动以低频事件推给界面。
 *
 * - 推理内容不展示原文，只上报字符数；
 * - 正文只保留尾部片段做预览；
 * - 120ms 节流，避免 IPC 被 token 流淹没；
 * - 渲染层仍会用本地时钟继续走秒，模型短暂静默时界面不会“冻住”。
 */
export class ModelActivityReporter {
  private readonly startedAt: number
  private textChars = 0
  private reasoningChars = 0
  private tail = ''
  private stageText = ''
  private lastSentAt = Number.NEGATIVE_INFINITY
  private finished = false
  private currentChapterNo: number | undefined

  constructor(
    private readonly scope: ModelActivity['scope'],
    private readonly projectId: string,
    chapterNo: number | undefined,
    private readonly send: ModelActivitySender,
    private readonly now: () => number = Date.now,
  ) {
    this.currentChapterNo = chapterNo
    this.startedAt = now()
  }

  setChapter(chapterNo: number): void {
    this.currentChapterNo = chapterNo
  }

  callStart(purpose: string): void {
    const label = MODEL_PURPOSE_LABEL[purpose] ?? '调用模型'
    this.emit('stage', true, `正在${label}…`, true)
  }

  stage(message: string): void {
    this.emit('stage', true, message, true)
  }

  delta(event: ModelDeltaEvent): void {
    if (event.type === 'text') {
      this.textChars += event.text.length
      this.tail = (this.tail + event.text).slice(-280)
    } else {
      this.reasoningChars += event.text.length
    }
    this.emit(event.type, true, undefined, false)
  }

  end(message: string): void {
    if (this.finished) return
    this.finished = true
    this.emit('done', false, message, true)
  }

  fail(message: string): void {
    if (this.finished) return
    this.finished = true
    this.emit('error', false, message, true)
  }

  private emit(
    kind: ModelActivity['kind'],
    active: boolean,
    message?: string,
    force = false,
  ): void {
    if (message && (kind === 'stage' || kind === 'done' || kind === 'error')) {
      this.stageText = message
    }
    const now = this.now()
    if (!force && now - this.lastSentAt < 120) return
    this.lastSentAt = now
    const payload: ModelActivity = {
      scope: this.scope,
      projectId: this.projectId,
      ...(this.currentChapterNo !== undefined ? { chapterNo: this.currentChapterNo } : {}),
      active,
      kind,
      stage: this.stageText,
      ...(message ? { message } : {}),
      ...(this.tail && (kind === 'text' || kind === 'done' || kind === 'error')
        ? { textTail: this.tail }
        : {}),
      textChars: this.textChars,
      reasoningChars: this.reasoningChars,
      elapsedMs: now - this.startedAt,
    }
    this.send(payload)
  }
}
