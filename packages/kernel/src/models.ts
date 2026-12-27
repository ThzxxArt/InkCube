import { readFileSync } from 'node:fs'
import { parse as parseYaml } from 'yaml'
import { z } from 'zod'
import { InkError } from '@inkcube/contract'
import type { ModelCapability, ModelsConfig } from '@inkcube/contract'

const effortSchema = z.enum(['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'])

const modelSchema = z
  .object({
    id: z.string().min(1),
    context: z.number().int().positive(),
    maxOutput: z.number().int().positive(),
    supportsTools: z.boolean(),
    supportsJson: z.boolean(),
    supportsThinking: z.boolean(),
    reasoningEfforts: z.array(effortSchema).optional(),
    price: z
      .object({
        inputPerMTok: z.number().nonnegative(),
        outputPerMTok: z.number().nonnegative(),
        cacheHitPerMTok: z.number().nonnegative(),
      })
      .strict(),
  })
  .strict()

const configSchema = z
  .object({
    schema: z.literal('inkcube/models@1'),
    defaults: z.record(z.string(), z.string()),
    models: z.array(modelSchema).min(1),
    priceCurrency: z.enum(['CNY', 'USD']).optional(),
  })
  .strict()

export function parseModelsConfig(raw: unknown, source = 'models.yaml'): ModelsConfig {
  const parsed = configSchema.safeParse(raw)
  if (!parsed.success) {
    throw new InkError('INK_SCHEMA_PARSE_FAILED', `${source} 校验失败`, parsed.error.issues)
  }
  const ids = new Set<string>()
  for (const model of parsed.data.models) {
    if (ids.has(model.id)) {
      throw new InkError('INK_SCHEMA_PARSE_FAILED', `${source} 模型 id 重复：${model.id}`)
    }
    if (model.maxOutput > model.context) {
      throw new InkError(
        'INK_SCHEMA_PARSE_FAILED',
        `${source} 模型 ${model.id} maxOutput 大于 context`,
      )
    }
    ids.add(model.id)
  }
  for (const [role, id] of Object.entries(parsed.data.defaults)) {
    if (!ids.has(id)) {
      throw new InkError('INK_SCHEMA_PARSE_FAILED', `${source} 角色 ${role} 引用了未知模型 ${id}`)
    }
  }
  return parsed.data as ModelsConfig
}

export function loadModelsConfig(path: string): ModelsConfig {
  let source: string
  try {
    source = readFileSync(path, 'utf8')
  } catch (error) {
    throw new InkError('INK_SCHEMA_PARSE_FAILED', `无法读取模型配置：${path}`, error)
  }
  let parsedYaml: unknown
  try {
    parsedYaml = parseYaml(source)
  } catch (error) {
    throw new InkError('INK_SCHEMA_PARSE_FAILED', `模型配置 YAML 解析失败：${path}`, error)
  }
  return parseModelsConfig(parsedYaml, path)
}

export function resolveModel(role: string, config: ModelsConfig): ModelCapability {
  const id = config.defaults[role]
  if (!id) throw new InkError('INK_COST_ESTIMATE_UNAVAILABLE', `角色未映射模型：${role}`)
  const model = config.models.find((item) => item.id === id)
  if (!model) throw new InkError('INK_COST_ESTIMATE_UNAVAILABLE', `模型不存在：${id}`)
  return model
}
