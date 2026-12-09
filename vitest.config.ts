import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const resolvePath = (path: string) => fileURLToPath(new URL(path, import.meta.url))

export default defineConfig({
  resolve: {
    alias: {
      '@inkcube/contract': resolvePath('./packages/contract/src/index.ts'),
      '@inkcube/domain': resolvePath('./packages/domain/src/index.ts'),
      '@inkcube/rules': resolvePath('./packages/rules/src/index.ts'),
      '@inkcube/store': resolvePath('./packages/store/src/index.ts'),
      '@inkcube/engine': resolvePath('./packages/engine/src/index.ts'),
      '@inkcube/agent': resolvePath('./packages/agent/src/index.ts'),
      '@inkcube/kernel': resolvePath('./packages/kernel/src/index.ts'),
      '@inkcube/sdk': resolvePath('./packages/sdk/src/index.ts'),
      '@inkcube/providers': resolvePath('./packages/providers/src/index.ts'),
      '@inkcube/tools': resolvePath('./packages/tools/src/index.ts'),
      '@inkcube/export': resolvePath('./packages/export/src/index.ts'),
      '@inkcube/ui': resolvePath('./packages/ui/src/index.ts'),
    },
  },
  test: {
    include: ['tests/**/*.spec.ts'],
    exclude: ['tests/e2e/**', 'tests/electron/**', 'node_modules/**'],
    environment: 'node',
    // macOS/Windows 共享 runner 在并发构建时偶发 5s 默认超时；
    // 长事务/沙箱用例本身有界，提高到 15s 只会减少假失败。
    testTimeout: 15_000,
    hookTimeout: 15_000,
    reporters: ['default'],
    coverage: {
      provider: 'v8',
      include: ['packages/**/src/**/*.ts'],
      // runner.ts 是子进程入口，父进程 V8 无法采集；其核心 SandboxContext 已单测。
      exclude: ['**/*.d.ts', '**/sandbox/runner.ts'],
      thresholds: {
        perFile: true,
        statements: 85,
        branches: 85,
        functions: 85,
        lines: 85,
      },
    },
  },
})
