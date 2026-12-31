#!/usr/bin/env node
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, extname, join } from 'node:path'
import { parseArgs } from 'node:util'
import {
  DEFAULT_LLM_MAX_RETRIES,
  DEFAULT_LLM_REQUEST_TIMEOUT_MS,
  GENRES,
  PLATFORMS,
  RULEPACK_VERSION,
  STYLE_PACKS,
} from '@inkcube/contract'
import type { LlmReasoningEffort, LlmThinkingMode } from '@inkcube/contract'
import { countChars } from '@inkcube/domain'
import { isUnsafePluginPattern, readProjectExport } from '@inkcube/engine'
import { createProjectBundle, restoreProjectBundle } from '@inkcube/engine'
import { createSubmissionPackage } from '@inkcube/engine'
import { splitManuscript, WorkspaceService } from '@inkcube/engine'
import { exportDocx, exportEpub, toMarkdown, toPlainText } from '@inkcube/export'
import {
  assertRulepackIntegrity,
  configureRulepackRoot,
  inspectRulepackIntegrity,
  lintText,
} from '@inkcube/rules'
import { openDatabase } from '@inkcube/store'
import {
  defaultPrice,
  defaultResourcesDir,
  generateHeadless,
  initHeadlessProject,
  polishHeadless,
} from './headless.js'
import type { HeadlessAuth, HeadlessProviderId } from './headless.js'

function appVersion(): string {
  try {
    const raw = JSON.parse(
      readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'),
    ) as { version?: unknown }
    return typeof raw.version === 'string' ? raw.version : '0.0.0'
  } catch {
    return '0.0.0'
  }
}

const HELP = `InkCube CLI (headless)

用法:
  inkcube schema                 校验 SQLite 迁移（26 表 / 5 索引 / 8 账本）
  inkcube lint <file>            对章节 Markdown 跑确定性机检
  inkcube count <file>           按规则书 §11.1 统计字数
  inkcube init <dir>             初始化一个可写项目（G-A 风格确认）
  inkcube generate <dir>         Headless 生成 P0–P9（支持单章/多章、流式/非流式、思考与 effort）
  inkcube polish <projectRoot>   定点去 AI 味精修（逐字 search/replace 修改对；--apply 落盘）
  inkcube export <projectRoot>   导出整本书（md / txt / docx / epub）
  inkcube import <file>          预览既有稿切分（--commit 落盘）
  inkcube submission <root>      生成平台投稿包（13 项自查）
  inkcube report <projectRoot>   导出审稿报告（Markdown）
  inkcube bundle <projectRoot>   打包 .inkproject（文件 + DB 快照 + manifest）
  inkcube restore <bundle>       还原 .inkproject 到新目录
  inkcube rules                  输出规则包概览
  inkcube version                输出版本

init 选项:
  --title <text>                 书名（默认目录名）
  --genre <text>                 题材（默认 悬疑）
  --platform <id>                fanqie | qidian | qimao | jinjiang | none（默认 fanqie）
  --style <id>                   风格包（默认 cold-suspense；none 表示不指定）
  --chapters <n>                 目标章数（默认 12）
  --words-min <n>                单章最少字数（默认 700）
  --words-max <n>                单章最多字数（默认 1000）
  --budget <yuan>                项目预算（元，默认 30）
  --min-score <n>                P4 评分门槛 90–140（默认 120）
  --author <text>                作者笔名
  --strict                       风格包 strict（P4 风格偏离可升 blocking）

generate 选项:
  --chapter <n>                  起始章号（默认第一个未完成章）
  --chapters <n>                 本次生成章数（默认 1）
  --provider <id>                deepseek | openai | anthropic | opencode（默认 deepseek）
  --base-url <url>               模型端点；缺省按 provider 官方地址
  --models-url <url>             显式模型目录 URL（可选）
  --api-mode <mode>              chat | responses（OpenAI/DeepSeek，默认 chat）
  --opencode-family <family>     openai | openai-responses | anthropic（默认 openai）
  --api-version <text>           Anthropic-Version（默认 2026-10-21）
  --auth <scheme>                bearer | api-key | x-api-key | none（缺省按 provider）
  --api-key-env <name>           从哪个环境变量读取 Key；不提供 --api-key，避免进程列表泄露
  --model <id>                   执笔模型（默认 deepseek-flash）
  --reviewer-model <id>          评审模型（默认同执笔模型）
  --stream                       使用 SSE；缺省为非流式
  --thinking <mode>              auto | off | on | adaptive（默认 auto）
  --effort <level>               default | none | minimal | low | medium | high | xhigh | max
  --budget-tokens <n>            Anthropic 手动思考预算（可选）
  --context <n>                  上下文 token（默认 1048576）
  --max-output <n>               最大输出 token（默认 393216）
  --min-score <n>                评分门槛（默认项目设置）
  --max-revise-rounds <n>        自动修订轮数 0–5（默认 0）
  --budget <yuan>                本次运行预算（元；默认项目剩余预算）
  --price-in/--price-out/--price-cache <cny>  每百万 token 价格（缺省按模型内置表）
  --max-retries <n>              瞬时错误重试次数（默认 ${DEFAULT_LLM_MAX_RETRIES}）
  --timeout <ms>                 单次请求响应头超时（默认 ${DEFAULT_LLM_REQUEST_TIMEOUT_MS}）
  --shelf <path>                 书架索引路径（默认 ~/.inkcube/cli-shelf.json 或 INKCUBE_CLI_SHELF）

polish 选项:
  --chapter <n>                  目标章号（默认下一个未完成章）
  --apply                        应用修改对到草稿（写 revision 并推进 P5）
  --budget <yuan>                本次运行预算（元；缺省项目剩余预算）
  模型选项与 generate 相同（--provider / --base-url / --model / --stream /
  --thinking / --effort / --context / --max-output / --api-key-env 等）

export 选项:
  -o, --out <file>               输出文件；目录则按书名生成
  -f, --format <format>           md | txt | docx | epub（默认按扩展名）
  --no-toc                       不生成目录（md）

submission 选项:
  -o, --out <file>               输出 zip
  --synopsis <file>              简介文本文件
  --tags <a,b,c>                 3–5 个标签
  --update-plan <text>           更新节奏声明
  --copyright <text>             版权声明
  --notes <text>                 AI 参与说明与备注
  --hook-score <0-15>            第 1 章开篇钩子分
  --min-score <n>                黄金三章门槛（默认 120）
  --cover-ok                     封面素材已确认
  --hooks-ok                     完读钩子已抽检
  --forbidden <a,b>              平台禁词
  --sensitive <a,b>              显式敏感标记（SC-06 硬失败）
  --no-ai                        未使用 AI

import 选项:
  --project <root>               目标项目目录
  --commit                       确认切分并落盘
  --chapter-regex <regex>        自定义章节标题正则
  --no-preamble                  不把卷首内容作为前言

全局选项:
  --json                         以 JSON 输出
  -h, --help                     显示帮助
`

type ExportFormat = 'md' | 'txt' | 'docx' | 'epub'

function formatFromPath(path: string): ExportFormat {
  const extension = extname(path).toLowerCase()
  if (extension === '.md') return 'md'
  if (extension === '.txt') return 'txt'
  if (extension === '.docx') return 'docx'
  if (extension === '.epub') return 'epub'
  throw new Error(`无法从扩展名判断导出格式：${path}；请显式指定 --format`)
}

function safeFilename(value: string, fallback: string): string {
  const cleaned = value
    // 书名是用户输入，不能直接当路径：去掉分隔符/盘符/控制字符。
    .replace(/[\\/:*?"<>|]/gu, '_')
    .replace(/\p{Cc}/gu, '_')
    .replace(/[. ]+$/u, '')
    .trim()
    .slice(0, 120)
  return !cleaned || cleaned === '.' || cleaned === '..' ? fallback : cleaned
}

function resolveOutPath(out: string | undefined, format: ExportFormat, title: string): string {
  const filename = `${safeFilename(title, 'inkcube-export')}.${format}`
  if (!out) return filename
  try {
    if (statSync(out).isDirectory()) return join(out, filename)
  } catch {
    // 输出路径尚不存在：按文件处理
  }
  return out
}

function intOption(
  value: string | undefined,
  label: string,
  fallback: number,
  min: number,
  max: number,
): number {
  if (value === undefined || value === '') return fallback
  const parsed = Number(value)
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(`${label} 必须是 ${min}–${max} 的整数`)
  }
  return parsed
}

function numberOption(
  value: string | undefined,
  label: string,
  fallback: number,
  min: number,
  max: number,
): number {
  if (value === undefined || value === '') return fallback
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
    throw new Error(`${label} 必须在 ${min}–${max} 之间`)
  }
  return parsed
}

function oneOf<T extends string>(
  value: string | undefined,
  allowed: readonly T[],
  fallback: T,
  label: string,
): T {
  if (value === undefined || value === '') return fallback
  if (!allowed.includes(value as T)) {
    throw new Error(`${label} 非法：${value}；可选 ${allowed.join(' / ')}`)
  }
  return value as T
}

const THINKING_MODES: readonly LlmThinkingMode[] = ['auto', 'off', 'on', 'adaptive']
const REASONING_EFFORTS: readonly LlmReasoningEffort[] = [
  'default',
  'none',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
]
const PROVIDERS: readonly HeadlessProviderId[] = ['deepseek', 'openai', 'anthropic', 'opencode']
const AUTH_SCHEMES: readonly HeadlessAuth[] = ['bearer', 'api-key', 'x-api-key', 'none']

function defaultBaseUrl(provider: HeadlessProviderId): string {
  if (provider === 'deepseek') return 'https://api.deepseek.com'
  if (provider === 'openai') return 'https://api.openai.com/v1'
  if (provider === 'opencode') return 'https://opencode.ai/inference/go/openai/v1'
  return 'https://api.anthropic.com/v1'
}

function defaultAuth(provider: HeadlessProviderId): HeadlessAuth {
  return provider === 'anthropic' ? 'x-api-key' : 'bearer'
}

function openCodeBaseUrl(family: 'openai' | 'openai-responses' | 'anthropic'): string {
  return family === 'anthropic'
    ? 'https://opencode.ai/inference/go/anthropic/v1'
    : 'https://opencode.ai/inference/go/openai/v1'
}

function apiKeyFromEnv(envName: string | undefined, provider: HeadlessProviderId): string {
  if (envName?.trim()) {
    return process.env[envName.trim()]?.trim() ?? ''
  }
  const generic = process.env['INKCUBE_LLM_API_KEY']?.trim()
  if (generic) return generic
  if (provider === 'deepseek') return process.env['DEEPSEEK_API_KEY']?.trim() ?? ''
  if (provider === 'opencode') return process.env['OPENCODE_API_KEY']?.trim() ?? ''
  return ''
}

async function exportProject(
  root: string,
  out: string | undefined,
  formatInput: string | undefined,
  includeToc: boolean,
): Promise<string> {
  const data = readProjectExport(root)
  const knownExtension = ['.md', '.txt', '.docx', '.epub'].includes(
    extname(out ?? '').toLowerCase(),
  )
  const format =
    (formatInput as ExportFormat | undefined) ??
    (out && knownExtension ? formatFromPath(out) : 'md')
  if (!['md', 'txt', 'docx', 'epub'].includes(format)) {
    throw new Error(`未知导出格式：${format}`)
  }
  const target = resolveOutPath(out, format, data.project.title)
  mkdirSync(dirname(target), { recursive: true })
  switch (format) {
    case 'md':
      writeFileSync(target, toMarkdown(data.project, data.chapters, { includeToc }), 'utf8')
      break
    case 'txt':
      writeFileSync(target, toPlainText(data.chapters), 'utf8')
      break
    case 'docx':
      writeFileSync(target, await exportDocx(data.project, data.chapters))
      break
    case 'epub':
      writeFileSync(target, await exportEpub(data.project, data.chapters))
      break
  }
  return target
}

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({
    options: {
      json: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
      out: { type: 'string', short: 'o' },
      format: { type: 'string', short: 'f' },
      'no-toc': { type: 'boolean', default: false },
      synopsis: { type: 'string' },
      tags: { type: 'string' },
      'update-plan': { type: 'string' },
      copyright: { type: 'string' },
      notes: { type: 'string' },
      'hook-score': { type: 'string' },
      'min-score': { type: 'string' },
      'cover-ok': { type: 'boolean', default: false },
      'hooks-ok': { type: 'boolean', default: false },
      forbidden: { type: 'string' },
      sensitive: { type: 'string' },
      'no-ai': { type: 'boolean', default: false },
      project: { type: 'string' },
      commit: { type: 'boolean', default: false },
      'chapter-regex': { type: 'string' },
      'no-preamble': { type: 'boolean', default: false },
      title: { type: 'string' },
      genre: { type: 'string' },
      platform: { type: 'string' },
      style: { type: 'string' },
      chapters: { type: 'string' },
      'words-min': { type: 'string' },
      'words-max': { type: 'string' },
      budget: { type: 'string' },
      author: { type: 'string' },
      strict: { type: 'boolean', default: false },
      chapter: { type: 'string' },
      provider: { type: 'string' },
      'base-url': { type: 'string' },
      'models-url': { type: 'string' },
      'api-mode': { type: 'string' },
      'opencode-family': { type: 'string' },
      'api-version': { type: 'string' },
      auth: { type: 'string' },
      'api-key-env': { type: 'string' },
      model: { type: 'string' },
      'reviewer-model': { type: 'string' },
      stream: { type: 'boolean', default: false },
      thinking: { type: 'string' },
      effort: { type: 'string' },
      'budget-tokens': { type: 'string' },
      context: { type: 'string' },
      'max-output': { type: 'string' },
      'max-revise-rounds': { type: 'string' },
      'price-in': { type: 'string' },
      'price-out': { type: 'string' },
      'price-cache': { type: 'string' },
      'max-retries': { type: 'string' },
      timeout: { type: 'string' },
      shelf: { type: 'string' },
      apply: { type: 'boolean', default: false },
    },
    allowPositionals: true,
  })

  if (values.help || positionals.length === 0) {
    process.stdout.write(HELP)
    return 0
  }

  const [command, ...args] = positionals
  switch (command) {
    case 'version':
      process.stdout.write(`inkcube ${appVersion()} (rulepack ${RULEPACK_VERSION})\n`)
      return 0
    case 'init': {
      const root = args[0]
      if (!root) throw new Error('缺少项目目录')
      const genre = oneOf(values.genre, GENRES, '悬疑', '题材')
      const platform = oneOf(values.platform, PLATFORMS, 'fanqie', '平台')
      const stylePack = oneOf(values.style, STYLE_PACKS, 'cold-suspense', '风格包')
      const result = initHeadlessProject({
        rootPath: root,
        title: values.title?.trim() || basename(root),
        genre,
        platform,
        stylePack,
        totalChapters: intOption(values.chapters, '目标章数', 12, 1, 2000),
        wordsMin: intOption(values['words-min'], '单章最少字数', 700, 1, 60_000),
        wordsMax: intOption(values['words-max'], '单章最多字数', 1000, 1, 60_000),
        minScore: intOption(values['min-score'], '评分门槛', 120, 90, 140),
        budgetCents: Math.round(numberOption(values.budget, '项目预算', 30, 0.01, 1_000_000) * 100),
        ...(values.author?.trim() ? { author: values.author.trim() } : {}),
        strict: values.strict === true,
        ...(values.shelf?.trim() ? { shelfPath: values.shelf.trim() } : {}),
      })
      if (values.json) process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
      else {
        process.stdout.write(
          `已创建 ${result.title} → ${result.rootPath}\n风格包 ${result.stylePack}（G-A 已确认${result.strict ? '，strict' : ''}）\n`,
        )
      }
      return 0
    }
    case 'generate': {
      const root = args[0]
      if (!root) throw new Error('缺少项目目录')
      const provider = oneOf(values.provider, PROVIDERS, 'deepseek', 'Provider')
      const auth = oneOf(values.auth, AUTH_SCHEMES, defaultAuth(provider), '认证方式')
      const opencodeFamily = oneOf(
        values['opencode-family'],
        ['openai', 'openai-responses', 'anthropic'] as const,
        'openai',
        'OpenCode 接口族',
      )
      const model = values.model?.trim() || 'deepseek-flash'
      const reviewerModel = values['reviewer-model']?.trim() || model
      const thinkingMode = oneOf(values.thinking, THINKING_MODES, 'auto', '思考模式')
      const effort = oneOf(values.effort, REASONING_EFFORTS, 'default', '推理强度')
      const apiKey = auth === 'none' ? '' : apiKeyFromEnv(values['api-key-env'], provider)
      if (auth !== 'none' && !apiKey) {
        throw new Error(
          `未找到 API Key：请设置 ${
            values['api-key-env']?.trim() ||
            (provider === 'deepseek'
              ? 'INKCUBE_LLM_API_KEY 或 DEEPSEEK_API_KEY'
              : provider === 'opencode'
                ? 'INKCUBE_LLM_API_KEY 或 OPENCODE_API_KEY'
                : 'INKCUBE_LLM_API_KEY')
          } 环境变量`,
        )
      }
      const price = defaultPrice(model)
      const reviewerDefaultPrice = defaultPrice(reviewerModel)
      const result = await generateHeadless(root, {
        provider,
        baseUrl:
          values['base-url']?.trim() ||
          (provider === 'opencode' ? openCodeBaseUrl(opencodeFamily) : defaultBaseUrl(provider)),
        ...(values['models-url']?.trim() ? { modelsUrl: values['models-url'].trim() } : {}),
        apiKey,
        apiMode:
          provider === 'opencode'
            ? opencodeFamily === 'openai-responses'
              ? 'responses'
              : 'chat'
            : oneOf(values['api-mode'], ['chat', 'responses'] as const, 'chat', '接口族'),
        ...(provider === 'opencode' ? { opencodeFamily } : {}),
        apiVersion: values['api-version']?.trim() || '2026-10-21',
        auth,
        model,
        reviewerModel,
        stream: values.stream === true,
        ...(values.shelf?.trim() ? { shelfPath: values.shelf.trim() } : {}),
        thinking: {
          mode: thinkingMode,
          effort,
          budgetTokens:
            values['budget-tokens'] !== undefined
              ? intOption(values['budget-tokens'], '思考预算', 0, 1024, 1_000_000)
              : null,
          display: 'summarized',
        },
        context: intOption(values.context, '上下文', 1_048_576, 1, 10_000_000),
        maxOutput: intOption(values['max-output'], '最大输出', 393_216, 1, 10_000_000),
        price: {
          inputPerMTok: numberOption(values['price-in'], '输入价格', price.inputPerMTok, 0, 1e6),
          outputPerMTok: numberOption(values['price-out'], '输出价格', price.outputPerMTok, 0, 1e6),
          cacheHitPerMTok: numberOption(
            values['price-cache'],
            '缓存价格',
            price.cacheHitPerMTok,
            0,
            1e6,
          ),
        },
        reviewerPrice: {
          inputPerMTok: numberOption(
            values['price-in'],
            '评审输入价格',
            reviewerDefaultPrice.inputPerMTok,
            0,
            1e6,
          ),
          outputPerMTok: numberOption(
            values['price-out'],
            '评审输出价格',
            reviewerDefaultPrice.outputPerMTok,
            0,
            1e6,
          ),
          cacheHitPerMTok: numberOption(
            values['price-cache'],
            '评审缓存价格',
            reviewerDefaultPrice.cacheHitPerMTok,
            0,
            1e6,
          ),
        },
        maxRetries: intOption(values['max-retries'], '重试次数', DEFAULT_LLM_MAX_RETRIES, 0, 5),
        timeoutMs: intOption(
          values.timeout,
          '请求超时',
          DEFAULT_LLM_REQUEST_TIMEOUT_MS,
          5000,
          3_600_000,
        ),
        ...(values.chapter !== undefined
          ? { chapter: intOption(values.chapter, '起始章号', 1, 1, 100_000) }
          : {}),
        chapters: intOption(values.chapters, '生成章数', 1, 1, 2000),
        ...(values.budget !== undefined
          ? {
              budgetCents: Math.round(numberOption(values.budget, '运行预算', 30, 0.01, 1e6) * 100),
            }
          : {}),
        ...(values['min-score'] !== undefined
          ? { minScore: intOption(values['min-score'], '评分门槛', 120, 90, 140) }
          : {}),
        maxReviseRounds: intOption(values['max-revise-rounds'], '自动修订轮数', 0, 0, 5),
        onProgress: (message) => {
          if (!values.json) process.stderr.write(`${message}\n`)
        },
      })
      if (values.json) {
        process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
      } else {
        for (const record of result.records) {
          const label =
            record.status === 'done' ? '已归档' : record.status === 'paused' ? '已挂起' : '已跳过'
          process.stdout.write(
            `第 ${record.chapterNo} 章 ${label} · ${record.score} 分 · ${record.words} 字 · ¥${(record.costCents / 100).toFixed(2)}\n`,
          )
        }
        process.stdout.write(
          `完成 ${result.completed}/${result.chaptersRequested} 章 · 本次 ¥${(result.costCents / 100).toFixed(2)} · 项目累计 ¥${(result.projectCostCents / 100).toFixed(2)}\n`,
        )
        if (result.error) process.stderr.write(`${result.error}\n`)
      }
      return result.completed === result.chaptersRequested && !result.paused ? 0 : 1
    }
    case 'polish': {
      const root = args[0]
      if (!root) throw new Error('缺少项目目录')
      const provider = oneOf(values.provider, PROVIDERS, 'deepseek', 'Provider')
      const auth = oneOf(values.auth, AUTH_SCHEMES, defaultAuth(provider), '认证方式')
      const opencodeFamily = oneOf(
        values['opencode-family'],
        ['openai', 'openai-responses', 'anthropic'] as const,
        'openai',
        'OpenCode 接口族',
      )
      const model = values.model?.trim() || 'deepseek-flash'
      const thinkingMode = oneOf(values.thinking, THINKING_MODES, 'auto', '思考模式')
      const effort = oneOf(values.effort, REASONING_EFFORTS, 'default', '推理强度')
      const apiKey = auth === 'none' ? '' : apiKeyFromEnv(values['api-key-env'], provider)
      if (auth !== 'none' && !apiKey) {
        throw new Error(
          `未找到 API Key：请设置 ${
            values['api-key-env']?.trim() ||
            (provider === 'deepseek'
              ? 'INKCUBE_LLM_API_KEY 或 DEEPSEEK_API_KEY'
              : provider === 'opencode'
                ? 'INKCUBE_LLM_API_KEY 或 OPENCODE_API_KEY'
                : 'INKCUBE_LLM_API_KEY')
          } 环境变量`,
        )
      }
      const price = defaultPrice(model)
      const result = await polishHeadless(root, {
        provider,
        baseUrl:
          values['base-url']?.trim() ||
          (provider === 'opencode' ? openCodeBaseUrl(opencodeFamily) : defaultBaseUrl(provider)),
        ...(values['models-url']?.trim() ? { modelsUrl: values['models-url'].trim() } : {}),
        apiKey,
        apiMode:
          provider === 'opencode'
            ? opencodeFamily === 'openai-responses'
              ? 'responses'
              : 'chat'
            : oneOf(values['api-mode'], ['chat', 'responses'] as const, 'chat', '接口族'),
        ...(provider === 'opencode' ? { opencodeFamily } : {}),
        apiVersion: values['api-version']?.trim() || '2026-10-21',
        auth,
        model,
        reviewerModel: model,
        stream: values.stream === true,
        ...(values.shelf?.trim() ? { shelfPath: values.shelf.trim() } : {}),
        thinking: {
          mode: thinkingMode,
          effort,
          budgetTokens:
            values['budget-tokens'] !== undefined
              ? intOption(values['budget-tokens'], '思考预算', 0, 1024, 1_000_000)
              : null,
          display: 'summarized',
        },
        context: intOption(values.context, '上下文', 1_048_576, 1, 10_000_000),
        maxOutput: intOption(values['max-output'], '最大输出', 393_216, 1, 10_000_000),
        price: {
          inputPerMTok: numberOption(values['price-in'], '输入价格', price.inputPerMTok, 0, 1e6),
          outputPerMTok: numberOption(values['price-out'], '输出价格', price.outputPerMTok, 0, 1e6),
          cacheHitPerMTok: numberOption(
            values['price-cache'],
            '缓存价格',
            price.cacheHitPerMTok,
            0,
            1e6,
          ),
        },
        maxRetries: intOption(values['max-retries'], '重试次数', DEFAULT_LLM_MAX_RETRIES, 0, 5),
        timeoutMs: intOption(
          values.timeout,
          '请求超时',
          DEFAULT_LLM_REQUEST_TIMEOUT_MS,
          5000,
          3_600_000,
        ),
        ...(values.chapter !== undefined
          ? { chapter: intOption(values.chapter, '章号', 1, 1, 100_000) }
          : {}),
        ...(values.budget !== undefined
          ? {
              budgetCents: Math.round(numberOption(values.budget, '运行预算', 30, 0.01, 1e6) * 100),
            }
          : {}),
        apply: values.apply === true,
        onProgress: (message) => {
          if (!values.json) process.stderr.write(`${message}\n`)
        },
      })
      if (values.json) {
        process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
      } else {
        for (const edit of result.edits) {
          process.stdout.write(
            `[${edit.category}] ${edit.reason}\n  - ${edit.before}\n  + ${edit.after}\n`,
          )
        }
        for (const rejected of result.rejected) {
          process.stdout.write(`[忽略] ${rejected.reason}：${rejected.before}\n`)
        }
        process.stdout.write(
          `第 ${result.chapterNo} 章：${result.edits.length} 处修改 · 套话 ${result.before.aiCliche}→${result.after.aiCliche} · 翻译腔 ${result.before.translationese}→${result.after.translationese} · 空泛大词 ${result.before.abstractDensity}→${result.after.abstractDensity}/千字 · 弱化副词 ${result.before.weakModifierDensity}→${result.after.weakModifierDensity}/千字 · 上帝视角 ${result.before.omniscient}→${result.after.omniscient} · 三连排比 ${result.before.parallel}→${result.after.parallel} · ${
            result.applied
              ? '已应用'
              : result.edits.length > 0
                ? '未落盘（加 --apply 应用）'
                : '正文未改动'
          }\n`,
        )
      }
      return 0
    }
    case 'rules': {
      assertRulepackIntegrity()
      const report = inspectRulepackIntegrity()
      if (values.json) process.stdout.write(`${JSON.stringify(report, null, 2)}\n`)
      else {
        process.stdout.write(
          `规则包 ${RULEPACK_VERSION}: ${report.codes} 码（${report.blocking} blocking / ${report.advisory} advisory），${report.dimensions} 维 / ${report.dimensionTotal} 分\n`,
        )
      }
      return 0
    }
    case 'schema': {
      const database = openDatabase()
      const stats = database.assertSchema()
      database.close()
      if (values.json) process.stdout.write(`${JSON.stringify(stats, null, 2)}\n`)
      else
        process.stdout.write(
          `schema OK: ${stats.tables} 表 / ${stats.indexes} 索引 / ${stats.ledgerTables} 账本\n`,
        )
      return 0
    }
    case 'count': {
      const file = args[0]
      if (!file) throw new Error('缺少文件路径')
      const text = readFileSync(file, 'utf8')
      if (values.json)
        process.stdout.write(`${JSON.stringify({ file, chars: countChars(text) })}\n`)
      else process.stdout.write(`${countChars(text)} 字\t${file}\n`)
      return 0
    }
    case 'lint': {
      const file = args[0]
      if (!file) throw new Error('缺少文件路径')
      configureRulepackRoot(join(defaultResourcesDir(), 'rulepacks'))
      const text = readFileSync(file, 'utf8')
      const findings = lintText(text)
      if (values.json) process.stdout.write(`${JSON.stringify(findings, null, 2)}\n`)
      else if (findings.length === 0) process.stdout.write(`PASS\t${file}\n`)
      else {
        for (const item of findings) {
          process.stdout.write(`${item.severity.toUpperCase()}\t${item.code}\t${item.message}\n`)
        }
      }
      return findings.some((item) => item.severity === 'blocking') ? 1 : 0
    }
    case 'export': {
      const root = args[0]
      if (!root) throw new Error('缺少项目目录')
      const target = await exportProject(root, values.out, values.format, !values['no-toc'])
      if (values.json)
        process.stdout.write(
          `${JSON.stringify({ project: root, output: target, bytes: statSync(target).size })}\n`,
        )
      else process.stdout.write(`${target}\n`)
      return 0
    }
    case 'bundle': {
      const root = args[0]
      if (!root) throw new Error('缺少项目目录')
      if (!values.out) throw new Error('缺少 --out')
      const manifest = await createProjectBundle(root, values.out)
      if (values.json)
        process.stdout.write(
          `${JSON.stringify({ output: values.out, project: manifest.project, bytes: statSync(values.out).size })}\n`,
        )
      else process.stdout.write(`${values.out}\n`)
      return 0
    }
    case 'submission': {
      const root = args[0]
      if (!root) throw new Error('缺少项目目录')
      if (!values.out) throw new Error('缺少 --out')
      if (!values.synopsis) throw new Error('缺少 --synopsis <file>')
      const data = readProjectExport(root)
      const { buffer, report } = await createSubmissionPackage({
        project: data.project,
        chapters: data.chapters,
        synopsis: readFileSync(values.synopsis, 'utf8'),
        tags: (values.tags ?? '')
          .split(',')
          .map((tag) => tag.trim())
          .filter(Boolean),
        updatePlan: values['update-plan'] ?? '每周更新 3 章',
        copyright: values.copyright ?? '作者保留全部版权',
        aiAssisted: !values['no-ai'],
        notes: values.notes ?? '本书使用 AI 辅助，最终由作者审核。',
        wordsMin: data.settings.wordsMin,
        wordsMax: data.settings.wordsMax,
        minScore: Number(values['min-score'] ?? data.settings.minScore),
        hookScore: Number(values['hook-score'] ?? 0),
        hooksVerified: values['hooks-ok'],
        coverCompliant: values['cover-ok'],
        forbiddenWords: (values.forbidden ?? '')
          .split(',')
          .map((word) => word.trim())
          .filter(Boolean),
        sensitiveFlags: (values.sensitive ?? '')
          .split(',')
          .map((flag) => flag.trim())
          .filter(Boolean),
      })
      writeFileSync(values.out, buffer)
      if (values.json) {
        process.stdout.write(
          `${JSON.stringify({ output: values.out, passed: report.passed, score: report.weightedScore, missing: report.missing }, null, 2)}\n`,
        )
      } else {
        process.stdout.write(
          `投稿包 ${values.out}：${report.weightedScore}/${report.maxScore}，${report.passed ? '可投稿' : `待修复 ${report.missing.join(', ')}`}\n`,
        )
      }
      return report.passed ? 0 : 1
    }
    case 'import': {
      const file = args[0]
      if (!file) throw new Error('缺少文件路径')
      if (statSync(file).size > 20 * 1024 * 1024) {
        throw new Error('导入文件超过 20MB，请先拆分')
      }
      const rawPattern = values['chapter-regex']
      if (rawPattern && (rawPattern.length > 500 || isUnsafePluginPattern(rawPattern))) {
        throw new Error('章节标题正则过于复杂或存在嵌套量词回溯风险，请简化后重试')
      }
      const pattern = rawPattern ? new RegExp(rawPattern, 'u') : undefined
      const chapters = splitManuscript(readFileSync(file, 'utf8'), {
        headingPattern: pattern,
        includePreamble: !values['no-preamble'],
      })
      if (chapters.length === 0) throw new Error('没有识别到可导入的章节')
      if (values.json) {
        process.stdout.write(`${JSON.stringify({ source: file, chapters }, null, 2)}\n`)
      } else {
        for (const chapter of chapters) {
          process.stdout.write(
            `${String(chapter.startLine).padStart(5)}  ${String(chapter.chars).padStart(6)} 字  ${chapter.title}\n`,
          )
        }
      }
      if (!values.commit) {
        if (!values.json) process.stdout.write('\n预览完成；确认边界后加 --commit 落盘。\n')
        return 0
      }
      if (!values.project) throw new Error('--commit 需要 --project <root>')
      const temporaryShelf = join(tmpdir(), `inkcube-import-${process.pid}-${Date.now()}.json`)
      const service = new WorkspaceService(temporaryShelf, {
        resourcesDir: defaultResourcesDir(),
      })
      try {
        service.open(values.project)
        const snapshots = service.importChapters(values.project, chapters, basename(file))
        if (!values.json) {
          process.stdout.write(`已导入 ${snapshots.length} 章 → ${values.project}\n`)
        }
      } finally {
        service.closeAll()
        rmSync(temporaryShelf, { force: true })
        rmSync(`${temporaryShelf}.bak`, { force: true })
      }
      return 0
    }
    case 'report': {
      const root = args[0]
      if (!root) throw new Error('缺少项目目录')
      if (!values.out) throw new Error('缺少 --out')
      const temporaryShelf = join(tmpdir(), `inkcube-report-${process.pid}-${Date.now()}.json`)
      const service = new WorkspaceService(temporaryShelf, {
        resourcesDir: defaultResourcesDir(),
      })
      try {
        service.open(root)
        const markdown = service.qualityReport(root)
        writeFileSync(values.out, markdown, 'utf8')
        if (values.json) {
          process.stdout.write(
            `${JSON.stringify({ project: root, output: values.out, bytes: Buffer.byteLength(markdown) })}\n`,
          )
        } else {
          process.stdout.write(`${values.out}\n`)
        }
      } finally {
        service.closeAll()
        rmSync(temporaryShelf, { force: true })
        rmSync(`${temporaryShelf}.bak`, { force: true })
      }
      return 0
    }
    case 'restore': {
      const bundle = args[0]
      if (!bundle) throw new Error('缺少包路径')
      if (!values.out) throw new Error('缺少 --out')
      const summary = await restoreProjectBundle(bundle, values.out)
      if (values.json) process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`)
      else process.stdout.write(`${summary.title} → ${summary.rootPath}\n`)
      return 0
    }
    default:
      process.stderr.write(`未知命令：${command}\n\n${HELP}`)
      return 2
  }
}

try {
  process.exitCode = await main()
} catch (error) {
  const message = error instanceof Error ? error.message : String(error)
  process.stderr.write(`inkcube: ${message}\n`)
  process.exitCode = 1
}
