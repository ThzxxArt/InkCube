import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const eslintEntry = dirname(require.resolve('eslint'))
const eslintBin = join(eslintEntry, '..', 'bin', 'eslint.js')
const hook = fileURLToPath(new URL('./alias-typescript6.cjs', import.meta.url))

const result = spawnSync(
  process.execPath,
  ['--require', hook, eslintBin, '.', ...process.argv.slice(2)],
  {
    stdio: 'inherit',
  },
)

process.exit(result.status ?? 1)
