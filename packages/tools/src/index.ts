import { InkError } from '@inkcube/contract'
import { countChars } from '@inkcube/domain'
import { toolArgsPass } from '@inkcube/sdk'
import type { ToolContext, ToolDefinition, ToolResult } from '@inkcube/sdk'

export class ToolRegistry {
  private readonly tools = new Map<string, ToolDefinition>()

  register(tool: ToolDefinition): () => void {
    if (this.tools.has(tool.name)) {
      throw new Error(`工具已注册：${tool.name}`)
    }
    this.tools.set(tool.name, tool)
    return () => {
      // 只注销自己注册的那个定义；旧 disposer 不能误删后来注册的同名新工具。
      if (this.tools.get(tool.name) === tool) this.tools.delete(tool.name)
    }
  }

  get(name: string): ToolDefinition | undefined {
    return this.tools.get(name)
  }

  list(): ToolDefinition[] {
    return [...this.tools.values()]
  }

  listFor(allowedTools: readonly string[]): ToolDefinition[] {
    if (allowedTools.includes('*')) return this.list()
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
    if (tool.validate) {
      try {
        if (!toolArgsPass(tool, args)) {
          return {
            ok: false,
            error: {
              code: 'INK_SCHEMA_FIELD_MISSING',
              message: `工具参数不符合 schema：${name}`,
              hint: '修正参数后重试',
            },
          }
        }
      } catch (error) {
        return {
          ok: false,
          error: {
            code: 'INK_SCHEMA_FIELD_MISSING',
            message: error instanceof Error ? error.message : `工具参数不符合 schema：${name}`,
            hint: '修正参数后重试',
          },
        }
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
