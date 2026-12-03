/**
 * 仅用于 ESLint 进程：把 `require('typescript')` 解析到 TypeScript 6。
 *
 * 原因：typescript-eslint 8.74 会在模块加载时拒绝 TS 7；
 * 而项目源码仍由 TypeScript 7 的 tsc 做类型检查。
 */
const Module = require('node:module')

const originalResolveFilename = Module._resolveFilename

Module._resolveFilename = function resolveFilename(request, parent, isMain, options) {
  if (request === 'typescript') {
    try {
      return require.resolve('@typescript/typescript6/lib/typescript.js')
    } catch {
      // fall through to normal resolution
    }
  }
  return originalResolveFilename.call(this, request, parent, isMain, options)
}
