import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const readVersion = (path: string): string => {
  const value = JSON.parse(readFileSync(resolve(root, path), 'utf8')) as { version?: unknown }
  return typeof value.version === 'string' ? value.version : ''
}

const rootVersion = readVersion('package.json')
const desktopVersion = readVersion('apps/desktop/package.json')
const failures: string[] = []
if (!rootVersion || !desktopVersion) failures.push('package.json 缺少 version')
if (rootVersion !== desktopVersion) {
  failures.push(`根版本 ${rootVersion} 与桌面版本 ${desktopVersion} 不一致`)
}
const releaseNote = `docs/release/v${rootVersion}.md`
if (!existsSync(resolve(root, releaseNote))) {
  failures.push(`缺少发布说明：${releaseNote}`)
} else {
  const note = readFileSync(resolve(root, releaseNote), 'utf8')
  if (!note.includes(`v${rootVersion}`)) {
    failures.push(`${releaseNote} 未包含版本号 v${rootVersion}`)
  }
  if (note.trim().length < 800 || !/^##\s+\d+\./mu.test(note)) {
    failures.push(`${releaseNote} 内容过短或缺少结构化章节，疑似占位说明`)
  }
  if (/待补|TODO|TBD|PLACEHOLDER|见文末|占位/iu.test(note)) {
    failures.push(`${releaseNote} 含占位/待补文本`)
  }
}
if (rootVersion) {
  const changelog = readFileSync(resolve(root, 'CHANGELOG.md'), 'utf8')
  if (!new RegExp(`^## \\[${rootVersion.replaceAll('.', '\\.')}\\]`, 'mu').test(changelog)) {
    failures.push(`CHANGELOG.md 顶部缺少 [${rootVersion}] 条目`)
  }
  const readme = readFileSync(resolve(root, 'README.md'), 'utf8')
  if (!readme.includes(`version-${rootVersion}`)) {
    failures.push(`README.md 版本徽标未同步 ${rootVersion}`)
  }
  if (!readme.includes(`当前版本 **${rootVersion}**`)) {
    failures.push(`README.md 当前版本未同步 ${rootVersion}`)
  }
  const docsReadme = readFileSync(resolve(root, 'docs/README.md'), 'utf8')
  if (!docsReadme.includes(`与 ${rootVersion} 实现对齐`)) {
    failures.push(`docs/README.md 实现对齐版本未同步 ${rootVersion}`)
  }
}
if (process.env['GITHUB_REF_TYPE'] === 'tag') {
  const tag = process.env['GITHUB_REF_NAME'] ?? ''
  if (tag !== `v${rootVersion}`) {
    failures.push(`tag ${tag} 与 package version ${rootVersion} 不一致`)
  }
}

if (failures.length > 0) {
  for (const failure of failures) console.error(`[FAIL] ${failure}`)
  throw new Error('发布一致性检查失败')
}
console.log(`release OK: v${rootVersion} / ${releaseNote}`)
