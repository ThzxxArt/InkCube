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
