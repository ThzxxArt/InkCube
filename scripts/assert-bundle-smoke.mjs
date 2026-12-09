import { readFileSync } from 'node:fs'

const path = process.argv[2]
if (!path) {
  console.error('用法：node scripts/assert-bundle-smoke.mjs <result.json>')
  process.exit(1)
}
let result
try {
  result = JSON.parse(readFileSync(path, 'utf8'))
} catch (error) {
  console.error(`无法读取 bundle smoke 结果：${path}`, error)
  process.exit(1)
}
if (!result || result.ok !== true) {
  console.error('bundle smoke 失败：', result)
  process.exit(1)
}
console.log(
  `bundle smoke ok: title=${result.title} files=${result.files} databaseHash=${result.databaseHash}`,
)
