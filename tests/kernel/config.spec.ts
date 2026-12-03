import { describe, expect, it } from 'vitest'
import { InkError } from '@inkcube/contract'
import {
  applyPatch,
  dumpConfig,
  loadConfigDirectory,
  loadConfigFile,
  loadProfileFile,
  parseConfigRows,
  parsePatchRows,
} from '@inkcube/kernel'
import { tempProject, writeProjectFile } from './helpers.js'

describe('config layer', () => {
  it('解析配置行并拒绝重复 id', () => {
    const rows = parseConfigRows([
      { id: 'a', name: 'A' },
      { id: 'b', name: 'B', config: { x: 1 }, disabled: true },
    ])
    expect(rows).toHaveLength(2)
    expect(() =>
      parseConfigRows([
        { id: 'a', name: 'A' },
        { id: 'a', name: 'B' },
      ]),
    ).toThrow(InkError)
  })

  it('patch 整行替换而不是深合并', () => {
    const base = [{ id: 'gate', name: 'Gate', config: { minScore: 120, strict: false } }]
    const patched = applyPatch(base, [{ id: 'gate', name: 'Gate', config: { minScore: 128 } }])
    expect(patched[0]?.config).toEqual({ minScore: 128 })
    expect(patched[0]?.config).not.toHaveProperty('strict')
  })

  it('patch 引用未知 id 时报错', () => {
    expect(() => applyPatch([{ id: 'a', name: 'A' }], [{ id: 'missing', name: 'X' }])).toThrow(
      InkError,
    )
  })

  it('patch 不提供 name/config 时保留原值', () => {
    const patched = applyPatch(
      [{ id: 'a', name: 'A', config: { x: 1 } }],
      [{ id: 'a' }, { id: 'a', disabled: true }],
    )
    expect(patched[0]?.name).toBe('A')
    expect(patched[0]?.config).toEqual({ x: 1 })
    expect(patched[0]?.disabled).toBe(true)
  })

  it('加载目录、patch 与 profiles', () => {
    const root = tempProject()
    writeProjectFile(
      root,
      'inkcube.yml',
      `- id: llm
  name: llm
  config: { model: flash }
- id: gate
  name: gate
  config: { minScore: 120, strict: false }
`,
    )
    writeProjectFile(
      root,
      'inkcube.patch.yml',
      `- id: gate
  config: { minScore: 128 }
`,
    )
    writeProjectFile(
      root,
      'profiles/author.yml',
      `id: author
title: 作者模式
plugins: [llm, gate]
`,
    )
    const config = loadConfigDirectory(root)
    expect(config.patched.find((row) => row.id === 'gate')?.config).toEqual({ minScore: 128 })
    expect(config.profiles.author?.title).toBe('作者模式')
  })

  it('profile 阈值越界与重复 profile 被拒绝', () => {
    const root = tempProject()
    const bad = writeProjectFile(
      root,
      'profiles/bad.yml',
      `id: bad
title: Bad
minScore: 200
`,
    )
    expect(() => loadProfileFile(bad)).toThrow(InkError)

    writeProjectFile(root, 'inkcube.yml', '- id: a\n  name: a\n')
    writeProjectFile(root, 'profiles/a.yml', 'id: same\ntitle: A\n')
    writeProjectFile(root, 'profiles/b.yml', 'id: same\ntitle: B\n')
    expect(() => loadConfigDirectory(root)).toThrow(InkError)
  })

  it('读取单文件与 dump', () => {
    const root = tempProject()
    const file = writeProjectFile(root, 'inkcube.yml', '- id: a\n  name: A\n')
    expect(loadConfigFile(file)[0]?.id).toBe('a')
    expect(dumpConfig([{ id: 'a', name: 'A' }])).toContain('id: a')
  })

  it('读取/解析/校验错误分支', () => {
    expect(() => loadConfigFile('/nonexistent/inkcube.yml')).toThrow(InkError)
    const root = tempProject()
    const broken = writeProjectFile(root, 'broken.yml', 'key: [')
    expect(() => loadConfigFile(broken)).toThrow(InkError)
    expect(() => parseConfigRows([{ id: 1 }])).toThrow(InkError)
    expect(() => parsePatchRows([{ id: 1 }])).toThrow(InkError)
  })

  it('无 patch / 无 profiles / 非 yml 文件', () => {
    const root = tempProject()
    writeProjectFile(root, 'inkcube.yml', '- id: a\n  name: A\n')
    writeProjectFile(root, 'profiles/notes.txt', 'ignore')
    const config = loadConfigDirectory(root)
    expect(config.patched[0]?.id).toBe('a')
    expect(config.profiles).toEqual({})

    const noProfiles = tempProject()
    writeProjectFile(noProfiles, 'inkcube.yml', '- id: b\n  name: B\n')
    expect(loadConfigDirectory(noProfiles).profiles).toEqual({})
  })
})
