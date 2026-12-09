import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import vue from '@vitejs/plugin-vue'
import UnoCSS from 'unocss/vite'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import type { Plugin } from 'vite'
import { CONTENT_SECURITY_POLICY } from './security-policy.js'

const cspPlugin: Plugin = {
  name: 'inkcube-csp',
  apply: 'build',
  transformIndexHtml() {
    return [
      {
        tag: 'meta',
        attrs: {
          'http-equiv': 'Content-Security-Policy',
          content: CONTENT_SECURITY_POLICY,
        },
        injectTo: 'head-prepend',
      },
    ]
  },
}

const root = fileURLToPath(new URL('.', import.meta.url))
const rendererRoot = resolve(root, 'src/renderer')

const workspacePackages = [
  '@inkcube/agent',
  '@inkcube/contract',
  '@inkcube/domain',
  '@inkcube/engine',
  '@inkcube/export',
  '@inkcube/kernel',
  '@inkcube/providers',
  '@inkcube/rules',
  '@inkcube/sdk',
  '@inkcube/store',
  '@inkcube/tools',
  '@inkcube/ui',
]

const alias = {
  '@': resolve(rendererRoot, 'src'),
  '@inkcube/contract': resolve(root, '../../packages/contract/src/index.ts'),
  '@inkcube/domain': resolve(root, '../../packages/domain/src/index.ts'),
  '@inkcube/rules': resolve(root, '../../packages/rules/src/index.ts'),
  '@inkcube/store': resolve(root, '../../packages/store/src/index.ts'),
  '@inkcube/engine': resolve(root, '../../packages/engine/src/index.ts'),
  '@inkcube/agent': resolve(root, '../../packages/agent/src/index.ts'),
  '@inkcube/kernel': resolve(root, '../../packages/kernel/src/index.ts'),
  '@inkcube/sdk': resolve(root, '../../packages/sdk/src/index.ts'),
  '@inkcube/providers': resolve(root, '../../packages/providers/src/index.ts'),
  '@inkcube/tools': resolve(root, '../../packages/tools/src/index.ts'),
  '@inkcube/export': resolve(root, '../../packages/export/src/index.ts'),
  '@inkcube/ui/tokens.css': resolve(root, '../../packages/ui/src/tokens.css'),
  '@inkcube/ui': resolve(root, '../../packages/ui/src/index.ts'),
}

export default defineConfig({
  main: {
    resolve: { alias },
    plugins: [externalizeDepsPlugin({ exclude: workspacePackages })],
    build: {
      rollupOptions: {
        input: {
          index: resolve(root, 'src/main/index.ts'),
          runner: resolve(root, '../../packages/kernel/src/sandbox/runner.ts'),
        },
      },
    },
  },
  preload: {
    resolve: { alias },
    plugins: [externalizeDepsPlugin({ exclude: workspacePackages })],
    build: {
      rollupOptions: {
        input: { index: resolve(root, 'src/preload/index.ts') },
        output: {
          format: 'cjs',
          entryFileNames: '[name].cjs',
        },
      },
    },
  },
  renderer: {
    root: rendererRoot,
    resolve: { alias },
    plugins: [vue(), UnoCSS(), cspPlugin],
    build: {
      rollupOptions: {
        input: resolve(rendererRoot, 'index.html'),
      },
    },
  },
})
