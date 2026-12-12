import { randomUUID } from 'node:crypto'
import { InkError, MATERIAL_LIMITS } from '@inkcube/contract'
import type { MaterialCandidate, ProjectMaterialImportInput } from '@inkcube/contract'
import type { MaterialDraft } from '@inkcube/engine'

interface CachedDraft {
  draft: MaterialDraft
  at: number
}

const TTL_MS = 30 * 60 * 1000

/**
 * 开书向导的素材解析缓存。
 *
 * 完整文本只在主进程内存中短暂保留；渲染进程拿到的是 token 与摘要，不把
 * 大段正文来回通过 IPC 传两遍。保存到项目后仍保留到 TTL，允许用户在创建
 * 项目失败后重试，而不会出现“素材已失效”。
 */
export class MaterialDraftCache {
  private readonly entries = new Map<string, CachedDraft>()

  put(draft: MaterialDraft): MaterialCandidate {
    this.sweep()
    if (this.entries.size >= MATERIAL_LIMITS.maxFiles) {
      throw new InkError(
        'INK_PROJECT_INVALID_FIELD',
        `单次最多选择 ${MATERIAL_LIMITS.maxFiles} 份素材；请先移除不需要的文件`,
      )
    }
    const total = [...this.entries.values()].reduce((sum, entry) => sum + entry.draft.chars, 0)
    if (total + draft.chars > MATERIAL_LIMITS.maxTotalChars) {
      throw new InkError(
        'INK_PROJECT_INVALID_FIELD',
        `本次开书素材合计超过 ${MATERIAL_LIMITS.maxTotalChars} 字上限；请删减后再选`,
      )
    }
    const token = randomUUID()
    this.entries.set(token, { draft, at: Date.now() })
    return {
      token,
      name: draft.name,
      kind: draft.kind,
      format: draft.format,
      bytes: draft.bytes,
      chars: draft.chars,
      tokens: draft.tokens,
      digest: draft.digest,
      preview: draft.preview,
    }
  }

  get(token: string): MaterialDraft {
    this.sweep()
    const entry = this.entries.get(token)
    if (!entry) {
      throw new InkError('INK_PROJECT_INVALID_FIELD', '素材缓存已失效；请重新选择文件后继续开书')
    }
    return entry.draft
  }

  getMany(inputs: readonly ProjectMaterialImportInput[]): MaterialDraft[] {
    if (inputs.length === 0) return []
    if (inputs.length > MATERIAL_LIMITS.maxFiles) {
      throw new InkError(
        'INK_PROJECT_INVALID_FIELD',
        `单次最多保存 ${MATERIAL_LIMITS.maxFiles} 份素材`,
      )
    }
    const seen = new Set<string>()
    const drafts: MaterialDraft[] = []
    for (const input of inputs) {
      if (seen.has(input.token)) continue
      seen.add(input.token)
      const draft = this.get(input.token)
      drafts.push(input.kind ? { ...draft, kind: input.kind } : draft)
    }
    return drafts
  }

  discard(tokens: readonly string[]): void {
    for (const token of tokens) this.entries.delete(token)
  }

  clear(): void {
    this.entries.clear()
  }

  get size(): number {
    this.sweep()
    return this.entries.size
  }

  private sweep(): void {
    const cutoff = Date.now() - TTL_MS
    for (const [token, entry] of this.entries) {
      if (entry.at < cutoff) this.entries.delete(token)
    }
  }
}
