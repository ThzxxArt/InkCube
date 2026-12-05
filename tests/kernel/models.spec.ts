import { describe, expect, it } from 'vitest'
import { InkError } from '@inkcube/contract'
import { loadModelsConfig, parseModelsConfig, resolveModel } from '@inkcube/kernel'
import { tempProject, writeProjectFile } from './helpers.js'

const raw = {
  schema: 'inkcube/models@1' as const,
  defaults: { drafter: 'flash', reviewer: 'pro' },
  models: [
    {
      id: 'flash',
      context: 1000,
      maxOutput: 200,
      supportsTools: true,
      supportsJson: true,
      supportsThinking: false,
      price: { inputPerMTok: 1, outputPerMTok: 2, cacheHitPerMTok: 0.5 },
    },
    {
      id: 'pro',
      context: 2000,
      maxOutput: 400,
      supportsTools: true,
      supportsJson: true,
      supportsThinking: true,
      reasoningEfforts: ['low', 'high'],
      price: { inputPerMTok: 3, outputPerMTok: 6, cacheHitPerMTok: 1 },
    },
  ],
}

describe('models config (SET-01)', () => {
  it('解析并解析角色映射', () => {
    const config = parseModelsConfig(raw)
    expect(resolveModel('drafter', config).id).toBe('flash')
    expect(resolveModel('reviewer', config).maxOutput).toBe(400)
    expect(resolveModel('reviewer', config).reasoningEfforts).toEqual(['low', 'high'])
  })

  it('重复 id / maxOutput 越界 / 未知角色', () => {
    expect(() => parseModelsConfig({ ...raw, models: [raw.models[0], raw.models[0]] })).toThrow(
      InkError,
    )
    expect(() =>
      parseModelsConfig({
        ...raw,
        models: [{ ...raw.models[0], maxOutput: 2000 }],
      }),
    ).toThrow(InkError)
    expect(() => parseModelsConfig({ ...raw, defaults: { drafter: 'missing' } })).toThrow(InkError)
  })

  it('非法 schema 与未知 role 解析', () => {
    expect(() => parseModelsConfig({ ...raw, schema: 'bad' })).toThrow(InkError)
    const config = parseModelsConfig(raw)
    expect(() => resolveModel('missing', config)).toThrow(InkError)
  })

  it('从文件加载 / 缺失文件', () => {
    const root = tempProject()
    const file = writeProjectFile(root, 'models.yaml', JSON.stringify(raw))
    expect(loadModelsConfig(file).models).toHaveLength(2)
    expect(() => loadModelsConfig('/nonexistent/models.yaml')).toThrow(InkError)
  })
})
