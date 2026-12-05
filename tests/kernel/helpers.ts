import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { PluginManifest, PluginPermissions } from '@inkcube/contract'
import { createLogger } from '@inkcube/kernel'
import type { PluginContext, PluginModule } from '@inkcube/kernel'

export const logger = createLogger('silent')

export function tempProject(): string {
  return mkdtempSync(join(tmpdir(), 'inkcube-kernel-'))
}

export function writeProjectFile(root: string, path: string, content: string): string {
  const full = join(root, path)
  mkdirSync(dirname(full), { recursive: true })
  writeFileSync(full, content, 'utf8')
  return full
}

export function manifest(
  id = 'ink-plugin-test-01',
  permissions: PluginPermissions = {},
  kind: PluginManifest['kind'] = ['tool'],
): PluginManifest {
  return {
    apiVersion: 'inkcube/v1',
    id,
    name: `测试插件 ${id}`,
    version: '0.1.0',
    kind,
    engines: { inkcube: '>=0.1.0 <2.0.0', node: '>=24.9.0' },
    entry: { host: './index.mjs' },
    permissions,
  }
}

export function toolPlugin(toolName: string): PluginModule {
  return {
    apply(ctx: PluginContext) {
      ctx.registerTool({
        name: toolName,
        title: toolName,
        description: `测试工具 ${toolName}`,
        scopes: [],
        async handler() {
          return { ok: true, value: toolName }
        },
      })
    },
  }
}

export function twentyPlugins(): Array<{ manifest: PluginManifest; module: PluginModule }> {
  return Array.from({ length: 20 }, (_, index) => {
    const suffix = String(index + 1).padStart(2, '0')
    const id = `ink-plugin-test-${suffix}`
    return {
      manifest: {
        ...manifest(id),
        name: `示例插件 ${suffix}`,
        kind: index % 3 === 0 ? ['tool'] : index % 3 === 1 ? ['agent'] : ['gate'],
      },
      module: {
        apply(ctx: PluginContext) {
          if (index % 3 === 0) {
            ctx.registerTool({
              name: `test.tool.${suffix}`,
              title: `工具 ${suffix}`,
              description: '示例工具',
              scopes: [],
              async handler() {
                return { ok: true }
              },
            })
          } else if (index % 3 === 1) {
            ctx.registerAgent({
              id: `test-agent-${suffix}`,
              title: `Agent ${suffix}`,
              modelRole: 'drafter',
              allowedTools: [],
              temperature: 1,
              maxOutputTokens: 100,
              budget: { maxCallsPerChapter: 1, maxTokensPerChapter: 100 },
            })
          } else {
            ctx.registerGate({
              id: `XG-test-${suffix}`,
              title: `Gate ${suffix}`,
              severity: 'advisory',
              order: index,
              appliesTo: ['P3'],
            })
          }
        },
      },
    }
  })
}
