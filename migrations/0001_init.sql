-- InkCube schema v1
-- 权威定义见 docs/InkCube-架构书.md §9.2。
-- 26 张表 + 5 个显式索引；8 张 ledger_* 表与规则书 §14 的 8 账本一一对应。
-- 迁移纪律：forward-only；失败整事务回滚；禁止静默降级写。

PRAGMA journal_mode=WAL;
PRAGMA foreign_keys=ON;
PRAGMA synchronous=NORMAL;

CREATE TABLE project (
  id            TEXT PRIMARY KEY,
  title         TEXT NOT NULL,
  genre         TEXT NOT NULL,              -- 12 类之一
  platform      TEXT NOT NULL,              -- fanqie|qidian|qimao|jinjiang|none
  style_pack    TEXT NOT NULL,              -- 开书一次性
  quotes        TEXT NOT NULL DEFAULT 'ascii',
  words_min     INTEGER NOT NULL,
  words_max     INTEGER NOT NULL,
  total_chapters INTEGER NOT NULL,
  min_score     INTEGER NOT NULL DEFAULT 120,
  budget_cents  INTEGER NOT NULL DEFAULT 3000,
  root_path     TEXT NOT NULL UNIQUE,
  created_at    TEXT NOT NULL,
  schema_version INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE chapter (
  project_id  TEXT NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  no          INTEGER NOT NULL,
  title       TEXT NOT NULL,
  status      TEXT NOT NULL,               -- idle|P0..P9|done
  word_count  INTEGER NOT NULL DEFAULT 0,
  score       INTEGER,
  content_hash TEXT,
  archived_at TEXT,
  PRIMARY KEY (project_id, no)
);

CREATE TABLE revision (                -- 每次正文写入的历史（不可变）
  id          TEXT PRIMARY KEY,
  project_id  TEXT NOT NULL,
  chapter_no  INTEGER NOT NULL,
  kind        TEXT NOT NULL,           -- draft|revise|patch|reopen|rollback
  content     TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  parent_hash TEXT,
  created_at  TEXT NOT NULL,
  actor       TEXT NOT NULL            -- agent:reviewer|human:me|engine
);

CREATE TABLE gate_result (
  id          TEXT PRIMARY KEY,
  project_id  TEXT NOT NULL,
  chapter_no  INTEGER NOT NULL,
  stage       TEXT NOT NULL,
  rulepack_version TEXT NOT NULL,
  pass        INTEGER NOT NULL,
  blocking_json TEXT NOT NULL,         -- GateFinding[]
  advisory_json TEXT NOT NULL,
  evaluated_at TEXT NOT NULL
);

CREATE TABLE ledger_entity (          -- 人物/地点/势力/设定规则
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL,
  kind TEXT NOT NULL, name TEXT NOT NULL,
  aliases_json TEXT, fields_json TEXT NOT NULL,
  locked_json TEXT,                   -- 锁定细节（不可漂移）
  first_chapter INTEGER, status TEXT,
  version INTEGER NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX ux_entity ON ledger_entity(project_id, kind, name);

CREATE TABLE ledger_foreshadow (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL,
  code TEXT NOT NULL,                 -- FS-001
  title TEXT NOT NULL, planted_chapter INTEGER NOT NULL,
  planned_payoff INTEGER, paid_chapter INTEGER,
  state TEXT NOT NULL,                -- planted|advanced|paid|abandoned
  weight INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE ledger_timeline (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL,
  seq INTEGER NOT NULL, story_time TEXT NOT NULL,   -- 故事内时间（可排序字符串）
  chapter_no INTEGER NOT NULL, summary TEXT NOT NULL,
  location TEXT, cast_json TEXT
);

CREATE TABLE run (
  id TEXT PRIMARY KEY, project_id TEXT, chapter_no INTEGER,
  agent_id TEXT NOT NULL, stage TEXT,
  model TEXT NOT NULL, status TEXT NOT NULL,        -- running|ok|failed|aborted
  started_at TEXT NOT NULL, ended_at TEXT,
  tokens_in INTEGER, tokens_out INTEGER, cache_hit_tokens INTEGER,
  cost_cents INTEGER, trace_id TEXT NOT NULL
);

CREATE TABLE run_event (              -- append-only，绝不 UPDATE/DELETE
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL REFERENCES run(id) ON DELETE CASCADE,
  trace_id TEXT NOT NULL,
  at TEXT NOT NULL,
  kind TEXT NOT NULL,                 -- system|user|assistant|reasoning|tool|inject|gate|tx|error
  payload_json TEXT NOT NULL,
  payload_bytes INTEGER NOT NULL
);
CREATE INDEX ix_event_run ON run_event(run_id, seq);

CREATE TABLE artifact (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL, chapter_no INTEGER,
  kind TEXT NOT NULL,                 -- plan_world|plan_chapter|draft|review|check|final|summary|handoff
  path TEXT, content_hash TEXT NOT NULL,
  json TEXT, created_at TEXT NOT NULL
);

CREATE TABLE journal (                -- 事务审计投影（真相见 journal.jsonl）
  txid TEXT PRIMARY KEY, project_id TEXT NOT NULL,
  kind TEXT NOT NULL, state TEXT NOT NULL,   -- pending|committed|rolled_back
  manifest_json TEXT NOT NULL, at TEXT NOT NULL, note TEXT
);

CREATE TABLE plugin (                -- 插件安装记录
  id TEXT NOT NULL, version TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1, kind_json TEXT,
  permissions_json TEXT, installed_at TEXT, source TEXT,
  status TEXT NOT NULL DEFAULT 'active',  -- active|disabled|failed
  last_error TEXT, PRIMARY KEY (id, version)
);

CREATE TABLE plugin_audit (          -- 跨权限调用审计（保留 30 天）
  id TEXT PRIMARY KEY, plugin_id TEXT NOT NULL,
  scope TEXT NOT NULL, target TEXT,
  result TEXT NOT NULL,                 -- allowed|denied|error
  at TEXT NOT NULL
);
CREATE INDEX ix_audit_plugin_at ON plugin_audit(plugin_id, at);

CREATE TABLE cost_ledger (
  id TEXT PRIMARY KEY, project_id TEXT, day TEXT NOT NULL,
  agent_id TEXT, model TEXT,
  tokens_in INTEGER NOT NULL, tokens_out INTEGER NOT NULL,
  cache_hit_tokens INTEGER NOT NULL, cost_cents INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE model_capability (        -- 探测结果，按日失效
  model_id TEXT PRIMARY KEY, context_len INTEGER, max_output INTEGER,
  supports_tools INTEGER, supports_json INTEGER, supports_thinking INTEGER,
  price_in_cents_per_mtok INTEGER, price_out_cents_per_mtok INTEGER,
  probed_at TEXT NOT NULL
);

CREATE TABLE machine_score (           -- 机检覆盖模型自评的证据
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL, chapter_no INTEGER NOT NULL,
  dimension TEXT NOT NULL,             -- R-W-01..15（机检 08/10/13/14/15）
  max INTEGER NOT NULL, deduction INTEGER NOT NULL, effective INTEGER NOT NULL,
  hits_json TEXT NOT NULL
);

-- 以下 5 张账本表与《规则书》§14 的 8 账本一一对应（此处只节选关键列，其余同 ledger_entity 的项目/章节/evidence 前缀）
CREATE TABLE ledger_faction (          -- 账本 4 势力关系
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL, chapter_no INTEGER NOT NULL,
  a TEXT NOT NULL, b TEXT NOT NULL, relation TEXT NOT NULL, since INTEGER NOT NULL,
  evidence TEXT
);
CREATE TABLE ledger_power (            -- 账本 5 能力体系
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL, chapter_no INTEGER NOT NULL,
  owner TEXT NOT NULL, name TEXT NOT NULL, level TEXT, cost TEXT, limits TEXT,
  evidence TEXT
);
CREATE TABLE ledger_item (             -- 账本 6 物品
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL, chapter_no INTEGER NOT NULL,
  name TEXT NOT NULL, owner TEXT, state TEXT NOT NULL,   -- holding | destroyed | transferred
  evidence TEXT
);
CREATE TABLE ledger_address (          -- 账本 7 称谓
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL, chapter_no INTEGER NOT NULL,
  from_entity TEXT NOT NULL, to_entity TEXT NOT NULL, term TEXT NOT NULL, context TEXT,
  evidence TEXT
);
CREATE TABLE ledger_taboo (            -- 账本 8 禁忌（人工/P1 维护，非 P7 生成）
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL, scope TEXT NOT NULL,
  rule TEXT NOT NULL, penalty TEXT
);

CREATE TABLE plugin_state (            -- 插件自有 KV（权限 db.write 的唯一合法目标表）
  plugin_id TEXT NOT NULL, project_id TEXT, key TEXT NOT NULL, value_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL, PRIMARY KEY (plugin_id, project_id, key)
);
CREATE TABLE ui_registry (             -- UI 贡献点注册表（§11.2）
  id TEXT PRIMARY KEY, plugin_id TEXT NOT NULL, slot TEXT NOT NULL,
  payload_json TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE idem_key (                -- IPC/提交去重（保留 10 分钟，§11.1、FR-PIPE-03）
  key TEXT PRIMARY KEY, caller TEXT NOT NULL, result_json TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX ix_idem_created ON idem_key(created_at);

CREATE TABLE pipeline_state (          -- `status` 物化投影（NFR-PERF-03：p95 ≤ 20ms，不扫正文）
  project_id TEXT NOT NULL, chapter_no INTEGER NOT NULL,
  stage TEXT NOT NULL, score INTEGER, blocking_count INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL, PRIMARY KEY (project_id, chapter_no)
);
CREATE INDEX ix_pstate_stage ON pipeline_state(project_id, stage);

CREATE TABLE archive_digest (          -- 归档幂等（架构书 §8.4）
  project_id TEXT NOT NULL, chapter_no INTEGER NOT NULL,
  content_hash TEXT NOT NULL, txid TEXT NOT NULL, created_at TEXT NOT NULL,
  PRIMARY KEY (project_id, chapter_no, content_hash)
);
