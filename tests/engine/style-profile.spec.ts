import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { InkError, STYLE_PACKS, type StylePackId } from '@inkcube/contract'
import { WorkspaceService } from '@inkcube/engine'
import { detectAll } from '@inkcube/rules'

describe('style pack runtime profile', () => {
  it('从 resources/styles/*.yaml 读取全部 8 个风格包并映射为 R-S 目标', () => {
    const root = mkdtempSync(join(tmpdir(), 'inkcube-style-'))
    const service = new WorkspaceService(join(root, 'shelf.json'), {
      resourcesDir: resolve('resources'),
    })
    try {
      for (const stylePack of STYLE_PACKS.filter((id) => id !== 'none')) {
        const profile = service.styleProfile(stylePack)
        expect(profile.id, stylePack).toBe(stylePack)
        expect(profile.name.length, stylePack).toBeGreaterThan(0)
        expect(profile.metrics.avgSentenceLen, stylePack).toBeDefined()
        expect(profile.metrics.dialogueRatio, stylePack).toBeDefined()
        const targets = service.styleTargets(stylePack)
        expect(targets['R-S-01'], stylePack).toEqual([
          profile.metrics.avgSentenceLen!.min,
          profile.metrics.avgSentenceLen!.max,
        ])
        expect(targets['R-S-08'], stylePack).toEqual([
          profile.metrics.paragraphMedian!.min,
          profile.metrics.paragraphMedian!.max,
        ])
      }
      expect(service.styleProfile('none')).toEqual({
        id: 'none',
        name: '不指定',
        metrics: {},
        tolerance: 0,
      })
      expect(service.styleTargets('none')).toEqual({})
      expect(() => service.styleProfile('missing-style' as StylePackId)).toThrow()
    } finally {
      service.closeAll()
    }
  })

  it('风格 YAML 为标量或指标损坏时安全报错/跳过', () => {
    const root = mkdtempSync(join(tmpdir(), 'inkcube-style-bad-'))
    const resources = join(root, 'resources')
    mkdirSync(join(resources, 'styles'), { recursive: true })
    writeFileSync(join(resources, 'styles/bad.yaml'), 'plain-scalar', 'utf8')
    writeFileSync(
      join(resources, 'styles/partial.yaml'),
      ['name: 局部', 'metrics:', '  bad: 1', '  good: { min: 1, max: 2 }', 'tolerance: 0'].join(
        '\n',
      ),
      'utf8',
    )
    const service = new WorkspaceService(join(root, 'shelf.json'), { resourcesDir: resources })
    try {
      expect(() => service.styleProfile('bad' as StylePackId)).toThrow(InkError)
      expect(service.styleProfile('partial' as StylePackId)).toMatchObject({
        name: '局部',
        metrics: { good: { min: 1, max: 2 } },
        tolerance: 2,
      })
    } finally {
      service.closeAll()
    }
  })

  it('运行时 YAML 目标覆盖内置回退值', () => {
    const root = mkdtempSync(join(tmpdir(), 'inkcube-style-'))
    const service = new WorkspaceService(join(root, 'shelf.json'), {
      resourcesDir: resolve('resources'),
    })
    try {
      const targets = service.styleTargets('hot-xuanhuan')
      expect(targets['R-S-01']).toEqual([20, 30])
      expect(targets['R-S-02']).toEqual([0.12, 0.22])
      expect(targets['R-S-08']).toEqual([50, 90])
      const findings = detectAll('雾把码头吃掉了。', {
        stylePack: 'hot-xuanhuan',
        styleTargets: targets,
      })
      expect(findings.some((finding) => finding.code === 'R-S-01')).toBe(true)
    } finally {
      service.closeAll()
    }
  })
})
