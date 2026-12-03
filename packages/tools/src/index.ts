import { InkError } from '@inkcube/contract'
import { countChars } from '@inkcube/domain'
import type { ToolContext, ToolDefinition, ToolResult } from '@inkcube/sdk'

export class ToolRegistry {
  private readonly tools = new Map<string, ToolDefinition>()

  register(tool: ToolDefinition): () => void {
    if (this.tools.has(tool.name)) {
      throw new Error(`工具已注册：${tool.name}`)
    }
    this.tools.set(tool.name, tool)
    return () => {
      this.tools.delete(tool.name)
    }
  }

  get(name: string): ToolDefinition | undefined {
    return this.tools.get(name)
  }

  list(): ToolDefinition[] {
    return [...this.tools.values()]
  }

  listFor(allowedTools: readonly string[]): ToolDefinition[] {
    const allowed = new Set(allowedTools)
    return this.list().filter((tool) => allowed.has(tool.name))
  }

  async invoke(name: string, args: unknown, ctx: ToolContext): Promise<ToolResult> {
    const tool = this.tools.get(name)
    if (!tool) {
      return {
        ok: false,
        error: {
          code: 'INK_TOOL_NOT_FOUND',
          message: `工具不存在：${name}`,
          hint: '检查插件是否注册该工具',
        },
      }
    }
    return tool.handler(args, ctx)
  }
}

export function createBuiltinTools(): ToolDefinition[] {
  return [
    {
      name: 'text.countChars',
      title: '统计字数',
      description: '按规则书 §11.1 的统一口径统计正文字数。',
      scopes: ['text:read'],
      idempotent: true,
      async handler(args: unknown): Promise<ToolResult<{ count: number }>> {
        const text = isTextInput(args) ? args.text : ''
        return { ok: true, value: { count: countChars(text) } }
      },
    },
    {
      name: 'chapter.write',
      title: '写入章节',
      description: '受控写入口；必须经 ctx.pipeline 事务执行。',
      scopes: ['pipeline:write'],
      async handler(): Promise<ToolResult> {
        throw new InkError('INK_WRITE_FORBIDDEN', '章节写入必须经 ctx.pipeline 事务执行')
      },
    },
  ]
}

function isTextInput(value: unknown): value is { text: string } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'text' in value &&
    typeof (value as { text: unknown }).text === 'string'
  )
}
