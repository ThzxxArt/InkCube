#!/usr/bin/env node
/**
 * vue-tsc 目前依赖 TypeScript 的 JS API，而 TypeScript 7 是原生编译器，
 * 不再导出 `typescript/lib/tsc`。这里显式把 vue-tsc 指向 TS 6 的 tsc：
 * - 项目源码与 `tsc --noEmit` 仍使用 TypeScript 7.0.2；
 * - Vue SFC 类型检查使用 TS 6，直到 vue-tsc 支持 TS 7。
 *
 * 该决策记录在 docs/adr/0003-typescript7-and-vue-tsc.md。
 */
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { run } = require('vue-tsc')
const tscPath = require.resolve('@typescript/typescript6/lib/tsc.js')
run(tscPath)
