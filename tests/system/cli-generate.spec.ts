import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { WorkspaceService } from '@inkcube/engine'
import { openDatabase } from '@inkcube/store'

const repoRoot = process.cwd()
const cliEntry = join(repoRoot, 'apps/cli/src/index.ts')

const DRAFT_BODY = [
  '雾把码头吃掉了，连灯都只剩一团黄。',
  '沈砚想要找到账本，却听见身后有人喊他。',
  '阿棠从雾里走出来，把一张旧船票塞进他手里。',
  '目标一：混入码头。',
  '目标二：找到账本。',
  '目标三：与管事对峙。',
  '目标四：拿到账本。',
  '……',
  '目标五：离开雾港。',
  '管事老刁拦住了路，沈砚必须做出选择。',
  '沈砚向前一步，雾更浓了。',
  '他听见铁链拖过石板的声音。',
  '账本最后一页写着他自己的名字。',
  '他忽然明白，这本账不是记货的。',
]

const PLAN = {
  title: '雾港来客',
  pov: '沈砚',
  goal: '找到账本',
  obstacle: '管事阻拦',
  beats: [
    { goal: '目标一', obstacle: '盘查', turn: '掩护' },
    { goal: '目标二', obstacle: '管事', turn: '引开' },
    { goal: '目标三', obstacle: '对峙', turn: '断电' },
    { goal: '目标四', obstacle: '账本', turn: '拿到' },
    { goal: '目标五', obstacle: '雾', turn: '离开' },
  ],
  hook: '账本最后一页写着他自己的名字。',
  wordTarget: { min: 120, max: 400 },
}

const REVIEW = {
  scores: {
    'R-W-01': 15,
    'R-W-02': 15,
    'R-W-03': 15,
    'R-W-04': 15,
    'R-W-05': 15,
    'R-W-06': 15,
    'R-W-07': 10,
    'R-W-08': 8,
    'R-W-09': 10,
    'R-W-10': 6,
    'R-W-11': 6,
    'R-W-12': 5,
    'R-W-13': 6,
    'R-W-14': 5,
    'R-W-15': 4,
  },
  issues: [],
  proofs: [
    { kind: 'opening', quote: '雾把码头吃掉了，连灯都只剩一团黄。' },
    { kind: 'turn', quote: '沈砚想要找到账本，却听见身后有人喊他。' },
    { kind: 'ending', quote: '账本最后一页写着他自己的名字。' },
  ],
  styleReview: {
    verdict: 'aligned',
    summary: '冷硬悬疑风格贴合：短句、物证与试探性对话保持克制。',
  },
}

const SEMANTIC = {
  semantic: ['SEM-01', 'SEM-02', 'SEM-03', 'SEM-04', 'SEM-05'].map((id) => ({
    id,
    pass: true,
    note: '',
    quote: '雾把码头吃掉了，连灯都只剩一团黄。',
  })),
}

const SUMMARY = {
  summary: {
    主线推进: '沈砚拿到账本',
    场景: '雾港码头',
    cast: ['沈砚', '阿棠'],
    道具变动: '账本出现',
    时间跨度: '一夜',
    伏笔动作: '名字首次出现',
    情绪曲线: '紧张',
    钩子: '账本最后一页写着他自己的名字。',
    风险: '老刁追来',
    下章接口: '沈砚离开码头',
  },
  handoff: { nextChapter: 2, openThreads: ['账本名字'], notes: '继续追查' },
}

function replyFor(system: string): string {
  if (system.includes('人味编辑')) {
    return JSON.stringify({
      edits: [
        {
          category: 'ai-cliche',
          before: '沈砚向前一步，雾更浓了。',
          after: '沈砚向前一步。雾压下来。',
          reason: '拆开机械短句，保留原动作与雾的变化',
        },
      ],
    })
  }
  if (system.includes('章卡策划')) return JSON.stringify(PLAN)
  if (system.includes('评审官')) return JSON.stringify(REVIEW)
  if (system.includes('连续性审稿员')) return JSON.stringify(SEMANTIC)
  if (system.includes('账本整理员')) return JSON.stringify({ delta: [] })
  if (system.includes('归档整理员')) return JSON.stringify(SUMMARY)
  const chapterNo = Number(/第\s*(\d+)\s*章/u.exec(system)?.[1] ?? 1)
  return [`# 第${chapterNo}章 雾港来客`, '', ...DRAFT_BODY.flatMap((line) => [line, ''])].join('\n')
}

interface CommandResult {
  status: number | null
  stdout: string
  stderr: string
}

function runCli(args: string[], env: NodeJS.ProcessEnv): Promise<CommandResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--import', 'tsx', cliEntry, ...args], {
      cwd: repoRoot,
      env: { ...process.env, ...env, NO_COLOR: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let stdout = ''
    let stderr = ''
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => (stdout += chunk))
    child.stderr.on('data', (chunk: string) => (stderr += chunk))
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      reject(new Error(`CLI 超时：${args.join(' ')}\n${stderr}`))
    }, 120_000)
    child.on('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    child.on('close', (status) => {
      clearTimeout(timer)
      resolve({ status, stdout, stderr })
    })
  })
}

describe('headless CLI 生成 P0–P9', { timeout: 180_000 }, () => {
  let tempRoot = ''
  let bookRoot = ''
  let shelfPath = ''
  let baseUrl = ''
  let server: ReturnType<typeof createServer>
  const requests: Array<{ stream: boolean; system: string }> = []

  beforeAll(async () => {
    tempRoot = mkdtempSync(join(tmpdir(), 'inkcube-cli-generate-'))
    bookRoot = join(tempRoot, 'book')
    shelfPath = join(tempRoot, 'shelf.json')
    server = createServer((request, response) => {
      if (request.method !== 'POST') {
        response.writeHead(404)
        response.end()
        return
      }
      let body = ''
      request.on('data', (chunk) => (body += chunk))
      request.on('end', () => {
        const payload = JSON.parse(body) as {
          stream?: boolean
          messages?: Array<{ role: string; content: string }>
        }
        const system = payload.messages?.find((message) => message.role === 'system')?.content ?? ''
        const content = replyFor(system)
        requests.push({ stream: payload.stream === true, system })
        if (payload.stream === true) {
          response.writeHead(200, {
            'content-type': 'text/event-stream',
            'cache-control': 'no-cache',
            connection: 'keep-alive',
          })
          for (const chunk of content.match(/[\s\S]{1,80}/gu) ?? [content]) {
            response.write(
              `data: ${JSON.stringify({ choices: [{ delta: { content: chunk }, finish_reason: null }] })}\n\n`,
            )
          }
          response.write(
            `data: ${JSON.stringify({
              choices: [{ delta: {}, finish_reason: 'stop' }],
              usage: { prompt_tokens: 120, completion_tokens: 80, total_tokens: 200 },
            })}\n\n`,
          )
          response.end('data: [DONE]\n\n')
          return
        }
        response.writeHead(200, { 'content-type': 'application/json' })
        response.end(
          JSON.stringify({
            choices: [{ message: { content }, finish_reason: 'stop' }],
            usage: { prompt_tokens: 120, completion_tokens: 80, total_tokens: 200 },
          }),
        )
      })
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    const port = typeof address === 'object' && address ? address.port : 0
    baseUrl = `http://127.0.0.1:${port}/v1`
  })

  afterAll(() => {
    server.close()
    rmSync(tempRoot, { recursive: true, force: true })
  })

  it('init 创建项目并确认 G-A', async () => {
    const result = await runCli(
      [
        'init',
        bookRoot,
        '--title',
        'CLI 生成测试',
        '--genre',
        '悬疑',
        '--platform',
        'fanqie',
        '--style',
        'cold-suspense',
        '--chapters',
        '5',
        '--words-min',
        '120',
        '--words-max',
        '400',
        '--budget',
        '5',
        '--json',
      ],
      { INKCUBE_CLI_SHELF: shelfPath },
    )
    expect(result.status, result.stderr).toBe(0)
    const payload = JSON.parse(result.stdout) as { title: string; strict: boolean }
    expect(payload.title).toBe('CLI 生成测试')
    expect(payload.strict).toBe(false)
    expect(existsSync(join(bookRoot, 'inkcube.db'))).toBe(true)
    expect(existsSync(join(bookRoot, 'state', 'style-gate.yaml'))).toBe(true)
  })

  it('非流式生成第 1 章并归档', async () => {
    requests.length = 0
    const result = await runCli(
      [
        'generate',
        bookRoot,
        '--provider',
        'openai',
        '--base-url',
        baseUrl,
        '--model',
        'fake-model',
        '--reviewer-model',
        'fake-model',
        '--auth',
        'none',
        '--min-score',
        '90',
        '--chapters',
        '1',
        '--shelf',
        shelfPath,
        '--json',
      ],
      {},
    )
    expect(result.status, result.stderr).toBe(0)
    const payload = JSON.parse(result.stdout) as {
      completed: number
      transport: string
      records: Array<{ status: string; score: number }>
      chapters: Array<{ status: string; stage: string }>
    }
    expect(payload.completed).toBe(1)
    expect(payload.transport).toBe('non-stream')
    expect(payload.records[0]?.status).toBe('done')
    expect(payload.chapters[0]?.status).toBe('done')
    expect(payload.chapters[0]?.stage).toBe('done')
    expect(requests.length).toBeGreaterThanOrEqual(5)
    expect(requests.every((entry) => entry.stream === false)).toBe(true)
    expect(readFileSync(join(bookRoot, 'chapters', 'chapter-001.md'), 'utf8')).toContain('雾港来客')
  })

  it('流式 + 思考 low 生成第 2 章并归档', async () => {
    requests.length = 0
    const result = await runCli(
      [
        'generate',
        bookRoot,
        '--provider',
        'openai',
        '--base-url',
        baseUrl,
        '--model',
        'fake-model',
        '--auth',
        'none',
        '--stream',
        '--thinking',
        'on',
        '--effort',
        'low',
        '--min-score',
        '90',
        '--chapters',
        '1',
        '--json',
      ],
      { INKCUBE_CLI_SHELF: shelfPath },
    )
    expect(result.status, result.stderr).toBe(0)
    const payload = JSON.parse(result.stdout) as {
      completed: number
      transport: string
      records: Array<{ status: string }>
      chapters: Array<{ status: string }>
      projectCostCents: number
    }
    expect(payload.completed).toBe(1)
    expect(payload.transport).toBe('stream')
    expect(payload.records[0]?.status).toBe('done')
    expect(payload.chapters[0]?.status).toBe('done')
    expect(requests.length).toBeGreaterThanOrEqual(5)
    expect(requests.every((entry) => entry.stream === true)).toBe(true)
    expect(readFileSync(join(bookRoot, 'chapters', 'chapter-002.md'), 'utf8')).toContain('雾港来客')
    expect(payload.projectCostCents).toBeGreaterThan(0)
  })

  it('一次 generate --chapters 2 连续归档两章', async () => {
    requests.length = 0
    const result = await runCli(
      [
        'generate',
        bookRoot,
        '--provider',
        'openai',
        '--base-url',
        baseUrl,
        '--model',
        'fake-model',
        '--auth',
        'none',
        '--stream',
        '--thinking',
        'on',
        '--effort',
        'high',
        '--min-score',
        '90',
        '--chapters',
        '2',
        '--json',
      ],
      { INKCUBE_CLI_SHELF: shelfPath },
    )
    expect(result.status, result.stderr).toBe(0)
    const payload = JSON.parse(result.stdout) as {
      completed: number
      startChapter: number
      chapters: Array<{ chapterNo: number; status: string }>
    }
    expect(payload.completed).toBe(2)
    expect(payload.startChapter).toBe(3)
    expect(payload.chapters.map((entry) => entry.chapterNo)).toEqual([3, 4])
    expect(payload.chapters.every((entry) => entry.status === 'done')).toBe(true)
    expect(existsSync(join(bookRoot, 'chapters', 'chapter-003.md'))).toBe(true)
    expect(existsSync(join(bookRoot, 'chapters', 'chapter-004.md'))).toBe(true)
  })

  it('运行记录、成本与章节状态真实落库', () => {
    const database = openDatabase({ path: join(bookRoot, 'inkcube.db') })
    try {
      const runs = database.db.prepare('SELECT COUNT(*) AS count FROM run').get() as {
        count: number
      }
      const costs = database.db.prepare('SELECT COUNT(*) AS count FROM cost_ledger').get() as {
        count: number
      }
      const chapters = database.db
        .prepare('SELECT no, status FROM chapter ORDER BY no')
        .all() as Array<{ no: number; status: string }>
      expect(runs.count).toBeGreaterThanOrEqual(20)
      expect(costs.count).toBeGreaterThanOrEqual(20)
      expect(chapters.slice(0, 4)).toEqual([
        { no: 1, status: 'done' },
        { no: 2, status: 'done' },
        { no: 3, status: 'done' },
        { no: 4, status: 'done' },
      ])
    } finally {
      database.close()
    }
  })

  it('polish 生成逐字修改对，--apply 后落盘并推进 P5', async () => {
    const polishRoot = join(tempRoot, 'polish-book')
    const init = await runCli(
      [
        'init',
        polishRoot,
        '--title',
        'CLI 精修测试',
        '--genre',
        '悬疑',
        '--style',
        'cold-suspense',
        '--words-min',
        '20',
        '--words-max',
        '500',
        '--shelf',
        shelfPath,
      ],
      {},
    )
    expect(init.status, init.stderr).toBe(0)
    const service = new WorkspaceService(shelfPath)
    try {
      service.open(polishRoot)
      service.saveDraft(
        polishRoot,
        1,
        '# 第1章 雾\n\n沈砚向前一步，雾更浓了。\n\n账本最后一页写着他自己的名字。',
      )
    } finally {
      service.closeAll()
    }
    requests.length = 0
    const preview = await runCli(
      [
        'polish',
        polishRoot,
        '--chapter',
        '1',
        '--provider',
        'openai',
        '--base-url',
        baseUrl,
        '--model',
        'fake-model',
        '--auth',
        'none',
        '--shelf',
        shelfPath,
        '--json',
      ],
      {},
    )
    expect(preview.status, preview.stderr).toBe(0)
    const previewPayload = JSON.parse(preview.stdout) as {
      applied: boolean
      edits: Array<{ before: string; after: string }>
      costCents: number
    }
    expect(previewPayload.applied).toBe(false)
    expect(previewPayload.edits).toHaveLength(1)
    expect(previewPayload.edits[0]?.after).toBe('沈砚向前一步。雾压下来。')
    expect(readFileSync(join(polishRoot, 'chapters', 'chapter-001.md'), 'utf8')).toContain(
      '雾更浓了',
    )
    expect(requests.length).toBe(1)
    expect(requests[0]?.stream).toBe(false)
    const applied = await runCli(
      [
        'polish',
        polishRoot,
        '--chapter',
        '1',
        '--provider',
        'openai',
        '--base-url',
        baseUrl,
        '--model',
        'fake-model',
        '--auth',
        'none',
        '--stream',
        '--thinking',
        'on',
        '--effort',
        'low',
        '--apply',
        '--shelf',
        shelfPath,
        '--json',
      ],
      {},
    )
    expect(applied.status, applied.stderr).toBe(0)
    const appliedPayload = JSON.parse(applied.stdout) as { applied: boolean }
    expect(appliedPayload.applied).toBe(true)
    expect(readFileSync(join(polishRoot, 'chapters', 'chapter-001.md'), 'utf8')).toContain(
      '雾压下来',
    )
    expect(requests[requests.length - 1]?.stream).toBe(true)
    const inspect = new WorkspaceService(shelfPath)
    try {
      inspect.open(polishRoot)
      expect(inspect.pipelineStatus(polishRoot, 1).stage).toBe('P5')
    } finally {
      inspect.closeAll()
    }
  })

  it('polish 缺少 Key 时给出可行动错误且不产生调用', async () => {
    const result = await runCli(['polish', bookRoot, '--provider', 'deepseek'], {
      INKCUBE_CLI_SHELF: shelfPath,
      DEEPSEEK_API_KEY: '',
      INKCUBE_LLM_API_KEY: '',
    })
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('未找到 API Key')
  })

  it('polish 项目预算耗尽时在模型调用前拒绝，且忽略 --budget 非法值', async () => {
    const exhaustedRoot = join(tempRoot, 'polish-exhausted')
    const init = await runCli(
      [
        'init',
        exhaustedRoot,
        '--title',
        'CLI 精修预算测试',
        '--genre',
        '悬疑',
        '--style',
        'cold-suspense',
        '--words-min',
        '20',
        '--words-max',
        '500',
        '--budget',
        '0.01',
        '--shelf',
        shelfPath,
      ],
      {},
    )
    expect(init.status, init.stderr).toBe(0)
    const service = new WorkspaceService(shelfPath)
    try {
      service.open(exhaustedRoot)
      service.saveDraft(exhaustedRoot, 1, '# 第1章 雾\n\n他走了。\n')
      service.recordCost(exhaustedRoot, {
        agentId: 'drafter',
        model: 'fake-model',
        tokensIn: 1,
        tokensOut: 1,
        costCents: 1,
      })
    } finally {
      service.closeAll()
    }
    requests.length = 0
    const result = await runCli(
      [
        'polish',
        exhaustedRoot,
        '--chapter',
        '1',
        '--provider',
        'openai',
        '--base-url',
        baseUrl,
        '--model',
        'fake-model',
        '--auth',
        'none',
        '--budget',
        '0.01',
        '--shelf',
        shelfPath,
        '--json',
      ],
      {},
    )
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('项目预算已耗尽')
    expect(requests).toHaveLength(0)
    const invalid = await runCli(
      [
        'polish',
        exhaustedRoot,
        '--provider',
        'openai',
        '--base-url',
        baseUrl,
        '--model',
        'fake-model',
        '--auth',
        'none',
        '--budget',
        '0',
        '--shelf',
        shelfPath,
      ],
      {},
    )
    expect(invalid.status).not.toBe(0)
    expect(invalid.stderr).toContain('运行预算')
    expect(requests).toHaveLength(0)
  })

  it('缺少 Key 时给出可行动错误且不产生调用', async () => {
    const result = await runCli(
      ['generate', bookRoot, '--provider', 'deepseek', '--model', 'deepseek-flash'],
      { INKCUBE_CLI_SHELF: shelfPath, DEEPSEEK_API_KEY: '', INKCUBE_LLM_API_KEY: '' },
    )
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('未找到 API Key')
  })
})
