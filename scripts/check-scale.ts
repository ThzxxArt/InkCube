import { openDatabase } from '@inkcube/store'

const CHAPTERS = 600
const ITERATIONS = 200
const database = openDatabase()

try {
  const insert = database.db.prepare(
    `INSERT INTO pipeline_state (project_id, chapter_no, stage, score, blocking_count, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  )
  database.transaction(() => {
    for (let chapter = 1; chapter <= CHAPTERS; chapter += 1) {
      // 所有章节均为待处理 P4，确保基准查询真实命中 600 行而不是只扫 1 行。
      insert.run('scale-project', chapter, 'P4', 128, 0, Date.now())
    }
  })

  const query = database.db.prepare(
    'SELECT * FROM pipeline_state WHERE project_id = ? AND stage = ? ORDER BY chapter_no LIMIT 200',
  )
  const matched = query.all('scale-project', 'P4')
  if (matched.length !== 200) {
    throw new Error(`基准查询应返回 200 行，实际 ${matched.length}`)
  }
  const samples: number[] = []
  for (let index = 0; index < ITERATIONS; index += 1) {
    const start = performance.now()
    query.all('scale-project', 'P4')
    samples.push(performance.now() - start)
  }

  samples.sort((a, b) => a - b)
  const p95 = samples[Math.floor(samples.length * 0.95)] ?? 0
  console.log(`scale ${CHAPTERS} chapters · status p95 ${p95.toFixed(3)}ms (NFR-PERF-03: ≤ 20ms)`)
  if (p95 > 20) throw new Error(`p95 ${p95.toFixed(3)}ms 超过 20ms`)
} finally {
  database.close()
}
