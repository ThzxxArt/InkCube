import { createHash, randomUUID } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { basename, extname, join, resolve } from 'node:path'
import type { Readable } from 'node:stream'
import JSZip from 'jszip'
import { InkError, MATERIAL_LIMITS } from '@inkcube/contract'
import type {
  ProjectMaterial,
  ProjectMaterialFormat,
  ProjectMaterialImportResult,
  ProjectMaterialKind,
} from '@inkcube/contract'
import { countChars } from '@inkcube/domain'
import { estimateTokens } from './context.js'

/**
 * 开书素材：作者上传的大纲/设定文件。
 *
 * 原件不落盘，只有归一化后的纯文本进入 `materials/`；清单记录名称、类型、
 * 字节数、字数、token 估算与 SHA256。这样蓝图生成与后续审计都能确认模型
 * 实际看到了哪一版素材，同时避免把 docx/PDF 这类二进制原样塞进项目。
 */
export interface MaterialDraft {
  name: string
  kind: ProjectMaterialKind
  format: ProjectMaterialFormat
  bytes: number
  chars: number
  tokens: number
  digest: string
  preview: string
  content: string
}

export interface MaterialSnapshot extends ProjectMaterial {
  content: string
}

export interface MaterialManifestEntry extends ProjectMaterial {
  /** 相对项目根目录的文本文件路径。 */
  file: string
}

export interface MaterialManifest {
  schema: 'inkcube/materials@1'
  updatedAt: string
  files: MaterialManifestEntry[]
}

export const MATERIAL_MANIFEST = 'manifest.json'
export const MATERIALS_DIR = 'materials'

const SUPPORTED_EXTENSIONS = new Set([
  '.txt',
  '.md',
  '.markdown',
  '.json',
  '.yaml',
  '.yml',
  '.docx',
])
const KIND_LABELS: Record<ProjectMaterialKind, string> = {
  outline: '大纲',
  setting: '设定',
  other: '其他资料',
}

export function materialKindLabel(kind: ProjectMaterialKind): string {
  return KIND_LABELS[kind] ?? KIND_LABELS.other
}

export function materialFormatOf(name: string): ProjectMaterialFormat {
  const extension = extname(name).toLowerCase()
  switch (extension) {
    case '.md':
    case '.markdown':
      return 'markdown'
    case '.json':
      return 'json'
    case '.yaml':
    case '.yml':
      return 'yaml'
    case '.docx':
      return 'docx'
    default:
      return 'text'
  }
}

export function normalizeMaterialContent(value: string): string {
  return value
    .replace(/^\uFEFF/u, '')
    .replaceAll('\r\n', '\n')
    .replaceAll('\r', '\n')
    .replaceAll('\u0000', '')
    .replace(/[ \t]+$/gmu, '')
    .replace(/\n{4,}/gu, '\n\n\n')
    .trim()
}

export function detectMaterialKind(name: string, content = ''): ProjectMaterialKind {
  const haystack = `${name}\n${content.slice(0, 4000)}`.toLowerCase()
  if (/大纲|提纲|卷纲|章纲|细纲|outline|synopsis|story\s*beats?|chapter\s+list/u.test(haystack)) {
    return 'outline'
  }
  if (
    /设定|世界观|人物|角色|势力|规则|年表|时间线|百科|setting|world\s*bible|character\s+sheet|lore/u.test(
      haystack,
    )
  ) {
    return 'setting'
  }
  return 'other'
}

export function materialPreview(content: string, limit = 160): string {
  const singleLine = content.replace(/\s+/gu, ' ').trim()
  const chars = [...singleLine]
  return chars.length > limit ? `${chars.slice(0, limit).join('')}…` : singleLine
}

/** 读取 docx 的 word/document.xml 并转为纯文本；不依赖 Office。 */
export async function extractDocxText(data: Uint8Array): Promise<string> {
  let zip: JSZip
  try {
    zip = await JSZip.loadAsync(data)
  } catch (error) {
    throw new InkError('INK_SCHEMA_PARSE_FAILED', 'DOCX 解析失败：文件不是有效的 ZIP 包', error)
  }
  const document = zip.file('word/document.xml')
  if (!document) {
    throw new InkError('INK_SCHEMA_PARSE_FAILED', 'DOCX 缺少 word/document.xml，可能不是 Word 文档')
  }
  // 边解压边按字符上限截断，不能先整体解压成字符串再检查（压缩炸弹会在检查前 OOM）。
  let xml: string
  try {
    xml = await readZipEntryTextLimited(document.nodeStream(), 32_000_000, 128_000_000)
  } catch (error) {
    if (error instanceof InkError) throw error
    throw new InkError('INK_SCHEMA_PARSE_FAILED', 'DOCX 正文解压失败', error)
  }
  return docxXmlToText(xml)
}

function readZipEntryTextLimited(
  stream: NodeJS.ReadableStream,
  maxChars: number,
  maxBytes: number,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const decoder = new TextDecoder('utf-8')
    let xml = ''
    let bytes = 0
    let settled = false
    const fail = (error: unknown): void => {
      if (settled) return
      settled = true
      try {
        ;(stream as Readable).destroy?.()
      } catch {
        // 忽略销毁失败，保留原始错误。
      }
      reject(error)
    }
    const tooLarge = (): InkError =>
      new InkError('INK_PROJECT_INVALID_FIELD', 'DOCX 正文解压后超过 3200 万字符，请先拆分')
    stream.on('data', (chunk: Buffer | string) => {
      if (settled) return
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      bytes += buffer.length
      if (bytes > maxBytes) {
        fail(tooLarge())
        return
      }
      xml += decoder.decode(buffer, { stream: true })
      if (xml.length > maxChars) fail(tooLarge())
    })
    stream.on('error', (error) => {
      if (!settled) {
        settled = true
        reject(new InkError('INK_SCHEMA_PARSE_FAILED', 'DOCX 正文解压失败', error))
      }
    })
    stream.on('end', () => {
      if (settled) return
      settled = true
      try {
        xml += decoder.decode()
      } catch (error) {
        reject(new InkError('INK_SCHEMA_PARSE_FAILED', 'DOCX 正文解压失败', error))
        return
      }
      if (xml.length > maxChars) reject(tooLarge())
      else resolve(xml)
    })
  })
}

/**
 * 解析一份用户选择的素材。支持 txt/md/json/yaml 与 docx；docx 只读取正文
 * 段落，不执行宏、不读取嵌入对象。主进程 IPC 与测试都调用这个入口。
 */
export async function inspectMaterialFile(name: string, data: Uint8Array): Promise<MaterialDraft> {
  const safeName = basename(name).trim()
  if (!safeName) throw new InkError('INK_PROJECT_INVALID_FIELD', '素材文件名不能为空')
  const extension = extname(safeName).toLowerCase()
  if (!SUPPORTED_EXTENSIONS.has(extension)) {
    throw new InkError(
      'INK_PROJECT_INVALID_FIELD',
      `不支持的素材格式：${extension || '未知'}；请使用 txt / md / json / yaml / docx`,
    )
  }
  if (data.byteLength === 0) {
    throw new InkError('INK_PROJECT_INVALID_FIELD', `素材为空：${safeName}`)
  }
  if (data.byteLength > MATERIAL_LIMITS.maxFileBytes) {
    throw new InkError(
      'INK_PROJECT_INVALID_FIELD',
      `素材过大：${safeName}（${Math.round(data.byteLength / 1024)} KB），单文件上限 ${Math.round(
        MATERIAL_LIMITS.maxFileBytes / 1024 / 1024,
      )} MB`,
    )
  }
  const format = materialFormatOf(safeName)
  const raw = format === 'docx' ? await extractDocxText(data) : decodeText(data)
  const content = normalizeMaterialContent(raw)
  if (!content) {
    throw new InkError('INK_PROJECT_INVALID_FIELD', `素材没有可读取的正文：${safeName}`)
  }
  const chars = countChars(content)
  if (chars <= 0) {
    throw new InkError('INK_PROJECT_INVALID_FIELD', `素材没有有效字符：${safeName}`)
  }
  return {
    name: safeName,
    kind: detectMaterialKind(safeName, content),
    format,
    bytes: data.byteLength,
    chars,
    tokens: estimateTokens(content),
    digest: `sha256:${createHash('sha256').update(content).digest('hex')}`,
    preview: materialPreview(content),
    content,
  }
}

export interface SaveMaterialOptions {
  /**
   * 开书向导使用全量替换：用户移除某份素材后重试时，旧文件必须一起消失，
   * 否则 P1/P2 仍会注入已删除的设定。默认追加/去重，供后续增量导入使用。
   */
  replace?: boolean
}

/** 保存素材到项目 `materials/`；相同摘要去重，返回项目内稳定 ID。 */
export function saveMaterialDrafts(
  root: string,
  drafts: readonly MaterialDraft[],
  options: SaveMaterialOptions = {},
): ProjectMaterialImportResult {
  const directory = join(root, MATERIALS_DIR)
  const manifest = options.replace ? emptyMaterialManifest() : readMaterialManifest(root)
  const byDigest = new Map(manifest.files.map((entry) => [entry.digest, entry]))
  // 追加素材也必须受项目累计文件数/总字数约束；只看本批会突破上限并让开书
  // 在 BlueprintPipeline.generate 才因上下文溢出失败。
  const plannedDigests = new Set(byDigest.keys())
  let addedFiles = 0
  let addedChars = 0
  for (const draft of drafts) {
    if (plannedDigests.has(draft.digest)) continue
    plannedDigests.add(draft.digest)
    addedFiles += 1
    addedChars += draft.chars
  }
  const totalFiles = manifest.files.length + addedFiles
  const totalChars = manifest.files.reduce((sum, entry) => sum + entry.chars, 0) + addedChars
  if (totalFiles > MATERIAL_LIMITS.maxFiles) {
    throw new InkError(
      'INK_PROJECT_INVALID_FIELD',
      `素材最多保存 ${MATERIAL_LIMITS.maxFiles} 份（当前已有 ${manifest.files.length} 份）`,
    )
  }
  if (totalChars > MATERIAL_LIMITS.maxTotalChars) {
    throw new InkError(
      'INK_PROJECT_INVALID_FIELD',
      `素材合计 ${totalChars} 字，超过 ${MATERIAL_LIMITS.maxTotalChars} 字上限；请删减后再保存`,
    )
  }
  // 全量替换先写入临时目录，全部写完后再与旧目录原子换位；校验或写入失败都不丢旧素材。
  const targetDirectory = options.replace ? join(root, `.materials-${randomUUID()}.tmp`) : directory
  mkdirSync(targetDirectory, { recursive: true })
  const saved: ProjectMaterial[] = []
  try {
    let nextNo = nextMaterialNo(manifest.files)
    for (const draft of drafts) {
      const existing = byDigest.get(draft.digest)
      if (existing) {
        saved.push(toProjectMaterial(existing))
        continue
      }
      const id = `mat-${String(nextNo).padStart(3, '0')}`
      nextNo += 1
      const stem = safeStem(draft.name)
      const file = `${id}-${stem}.txt`
      const absolute = join(targetDirectory, file)
      writeFileSync(absolute, `${draft.content}\n`, 'utf8')
      const entry: MaterialManifestEntry = {
        id,
        name: draft.name,
        kind: draft.kind,
        format: draft.format,
        chars: draft.chars,
        tokens: draft.tokens,
        digest: draft.digest,
        importedAt: new Date().toISOString(),
        preview: draft.preview,
        file: `${MATERIALS_DIR}/${file}`,
      }
      manifest.files.push(entry)
      byDigest.set(entry.digest, entry)
      saved.push(toProjectMaterial(entry))
    }
    manifest.updatedAt = new Date().toISOString()
    if (options.replace) {
      writeManifestFile(targetDirectory, manifest)
      swapMaterialDirectory(root, directory, targetDirectory)
    } else {
      writeMaterialManifest(root, manifest)
    }
  } catch (error) {
    if (options.replace) rmSync(targetDirectory, { recursive: true, force: true })
    throw error
  }
  return {
    files: saved,
    totalChars: manifest.files.reduce((sum, entry) => sum + entry.chars, 0),
    totalTokens: manifest.files.reduce((sum, entry) => sum + entry.tokens, 0),
  }
}

export function readMaterialManifest(root: string): MaterialManifest {
  const path = join(root, MATERIALS_DIR, MATERIAL_MANIFEST)
  if (!existsSync(path)) {
    return emptyMaterialManifest()
  }
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'))
  } catch (error) {
    throw new InkError(
      'INK_SCHEMA_PARSE_FAILED',
      '素材清单 materials/manifest.json 解析失败',
      error,
    )
  }
  if (!raw || typeof raw !== 'object') {
    throw new InkError('INK_SCHEMA_PARSE_FAILED', '素材清单结构非法')
  }
  const record = raw as { schema?: unknown; updatedAt?: unknown; files?: unknown }
  if (record.schema !== 'inkcube/materials@1' || !Array.isArray(record.files)) {
    throw new InkError('INK_SCHEMA_VERSION_UNSUPPORTED', '不支持的素材清单格式')
  }
  const files = record.files.map((item, index): MaterialManifestEntry => {
    if (!item || typeof item !== 'object') {
      throw new InkError('INK_SCHEMA_PARSE_FAILED', `素材清单第 ${index + 1} 项非法`)
    }
    const entry = item as Record<string, unknown>
    const id = String(entry.id ?? '').trim()
    const name = String(entry.name ?? '').trim()
    const file = normalizeMaterialRelative(String(entry.file ?? '').trim())
    const digest = String(entry.digest ?? '').trim()
    if (!id || !name || !file || !digest) {
      throw new InkError('INK_SCHEMA_FIELD_MISSING', `素材清单第 ${index + 1} 项缺字段`)
    }
    const kind =
      entry.kind === 'outline' || entry.kind === 'setting' || entry.kind === 'other'
        ? entry.kind
        : 'other'
    const format =
      entry.format === 'markdown' ||
      entry.format === 'json' ||
      entry.format === 'yaml' ||
      entry.format === 'docx' ||
      entry.format === 'text'
        ? entry.format
        : 'text'
    return {
      id,
      name,
      kind,
      format,
      chars: finitePositiveInteger(entry.chars),
      tokens: finitePositiveInteger(entry.tokens),
      digest,
      importedAt:
        typeof entry.importedAt === 'string' ? entry.importedAt : new Date(0).toISOString(),
      preview: typeof entry.preview === 'string' ? entry.preview : '',
      file,
    }
  })
  return {
    schema: 'inkcube/materials@1',
    updatedAt: typeof record.updatedAt === 'string' ? record.updatedAt : new Date(0).toISOString(),
    files,
  }
}

export function listProjectMaterials(root: string): ProjectMaterial[] {
  return readMaterialManifest(root).files.map(toProjectMaterial)
}

/** 读取素材全文；生成蓝图与章节提示词时使用。 */
export function loadProjectMaterials(root: string): MaterialSnapshot[] {
  const manifest = readMaterialManifest(root)
  return manifest.files.map((entry) => {
    const path = safeMaterialPath(root, entry.file)
    if (!existsSync(path)) {
      throw new InkError('INK_SCHEMA_DIGEST_MISMATCH', `素材文件缺失：${entry.file}`)
    }
    const content = normalizeMaterialContent(readFileSync(path, 'utf8'))
    const digest = `sha256:${createHash('sha256').update(content).digest('hex')}`
    if (digest !== entry.digest) {
      throw new InkError('INK_SCHEMA_DIGEST_MISMATCH', `素材内容与清单摘要不一致：${entry.name}`)
    }
    // 清单里的 chars/tokens 只作展示快照；真正注入时按实际文本重算，
    // 防止手工改清单绕过上下文预算。
    return {
      ...toProjectMaterial(entry),
      chars: countChars(content),
      tokens: estimateTokens(content),
      content,
    }
  })
}

function emptyMaterialManifest(): MaterialManifest {
  return { schema: 'inkcube/materials@1', updatedAt: new Date(0).toISOString(), files: [] }
}

function normalizeMaterialRelative(file: string): string {
  const normalized = file.replaceAll('\\', '/')
  if (
    normalized.startsWith('/') ||
    /^[a-z]:\//iu.test(normalized) ||
    normalized.split('/').includes('..') ||
    !normalized.startsWith(`${MATERIALS_DIR}/`)
  ) {
    throw new InkError('INK_PATH_OUT_OF_SCOPE', `素材清单路径非法：${file}`)
  }
  return normalized
}

function safeMaterialPath(root: string, file: string): string {
  const relative = normalizeMaterialRelative(file)
  // normalizeMaterialRelative 已拒绝绝对路径、盘符与 `..`；这里再按解析后的
  // 真实路径拼接，避免不同平台的路径分隔符差异。
  return resolve(root, relative)
}

function writeMaterialManifest(root: string, manifest: MaterialManifest): void {
  writeManifestFile(join(root, MATERIALS_DIR), manifest)
}

function writeManifestFile(directory: string, manifest: MaterialManifest): void {
  mkdirSync(directory, { recursive: true })
  const path = join(directory, MATERIAL_MANIFEST)
  const temporary = join(directory, `.${MATERIAL_MANIFEST}.${randomUUID()}.tmp`)
  try {
    writeFileSync(temporary, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
    try {
      renameSync(temporary, path)
    } catch {
      // Windows 上目标已存在时 rename 可能失败；回退为覆盖复制。
      writeFileSync(path, readFileSync(temporary))
      rmSync(temporary, { force: true })
    }
  } finally {
    if (existsSync(temporary)) rmSync(temporary, { force: true })
  }
}

function swapMaterialDirectory(root: string, directory: string, staging: string): void {
  const backup = join(root, `.materials-old-${randomUUID()}.tmp`)
  const hadOld = existsSync(directory)
  try {
    if (hadOld) renameSync(directory, backup)
    renameSync(staging, directory)
  } catch (error) {
    if (hadOld && existsSync(backup) && !existsSync(directory)) {
      try {
        renameSync(backup, directory)
      } catch {
        // 回滚失败也继续抛出原始错误，避免掩盖根因。
      }
    }
    throw error
  }
  if (hadOld) rmSync(backup, { recursive: true, force: true })
}

function toProjectMaterial(entry: MaterialManifestEntry): ProjectMaterial {
  return {
    id: entry.id,
    name: entry.name,
    kind: entry.kind,
    format: entry.format,
    chars: entry.chars,
    tokens: entry.tokens,
    digest: entry.digest,
    importedAt: entry.importedAt,
    preview: entry.preview,
  }
}

function nextMaterialNo(files: readonly MaterialManifestEntry[]): number {
  let max = 0
  for (const entry of files) {
    const match = /^mat-(\d+)$/u.exec(entry.id)
    if (match?.[1]) max = Math.max(max, Number(match[1]))
  }
  return max + 1
}

function safeStem(name: string): string {
  const stem = name
    .slice(0, name.length - extname(name).length)
    .replace(/[^\p{L}\p{N}_-]+/gu, '-')
    .replace(/^-+|-+$/gu, '')
    .slice(0, 60)
  return stem || 'material'
}

function finitePositiveInteger(value: unknown): number {
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? Math.round(number) : 0
}

function decodeText(data: Uint8Array): string {
  if (data.length >= 3 && data[0] === 0xef && data[1] === 0xbb && data[2] === 0xbf) {
    return new TextDecoder('utf-8').decode(data.subarray(3))
  }
  if (data.length >= 2 && data[0] === 0xff && data[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(data.subarray(2))
  }
  if (data.length >= 2 && data[0] === 0xfe && data[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(data.subarray(2))
  }
  const utf8 = new TextDecoder('utf-8').decode(data)
  const replacement = (utf8.match(/\uFFFD/gu) ?? []).length
  // 中文旧稿常见 GBK/GB18030。UTF-8 解码出现大量替换字符时再尝试一次，
  // 不用单字符判断，避免正常文本里的 U+FFFD 造成误判。
  if (replacement > 0 && replacement / Math.max(1, [...utf8].length) > 0.005) {
    try {
      return new TextDecoder('gb18030').decode(data)
    } catch {
      // 运行环境没有完整 ICU 时保留 UTF-8 结果，由用户转码后重试。
    }
  }
  return utf8
}

function docxXmlToText(xml: string): string {
  const withBreaks = xml
    .replace(/<w:tab\b[^>]*\/>/gu, '\t')
    .replace(/<w:br\b[^>]*\/>/gu, '\n')
    .replace(/<\/w:p>/gu, '\n')
    .replace(/<w:instrText\b[^>]*>[\s\S]*?<\/w:instrText>/gu, '')
    .replace(/<[^>]+>/gu, '')
  return decodeXmlEntities(withBreaks)
}

function decodeXmlEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/giu, (_, hex: string) => safeCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/gu, (_, decimal: string) => safeCodePoint(Number(decimal)))
    .replace(/&lt;/gu, '<')
    .replace(/&gt;/gu, '>')
    .replace(/&quot;/gu, '"')
    .replace(/&apos;/gu, "'")
    .replace(/&amp;/gu, '&')
}

function safeCodePoint(value: number): string {
  if (!Number.isInteger(value) || value < 0 || value > 0x10ffff) return ''
  return String.fromCodePoint(value)
}

/** 诊断/测试用：列出目录中的素材文件名，不读取内容。 */
export function materialFilesOnDisk(root: string): string[] {
  const directory = join(root, MATERIALS_DIR)
  if (!existsSync(directory)) return []
  return readdirSync(directory).sort()
}
