import type { UpdateAssetKind, UpdatePhase } from '@inkcube/contract'

export function formatUpdateBytes(value: number | undefined): string {
  if (!value || !Number.isFinite(value) || value <= 0) return '0 B'
  if (value < 1024) return `${Math.round(value)} B`
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`
  if (value < 1024 * 1024 * 1024) return `${(value / 1024 / 1024).toFixed(1)} MB`
  return `${(value / 1024 / 1024 / 1024).toFixed(2)} GB`
}

export function formatUpdateSpeed(bytesPerSecond: number | undefined): string {
  if (!bytesPerSecond || !Number.isFinite(bytesPerSecond) || bytesPerSecond <= 0) return '—'
  return `${formatUpdateBytes(bytesPerSecond)}/s`
}

export function formatUpdateDate(value: string | undefined): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  const pad = (part: number): string => String(part).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`
}

export function updatePhaseLabel(phase: UpdatePhase): string {
  switch (phase) {
    case 'idle':
      return '等待检查'
    case 'checking':
      return '正在检查更新'
    case 'available':
      return '发现新版本'
    case 'not-available':
      return '已是最新版本'
    case 'unsupported':
      return '需手动更新'
    case 'downloading':
      return '正在下载'
    case 'downloaded':
      return '更新已下载'
    case 'scheduled':
      return '已安排安装'
    case 'error':
      return '检查失败'
  }
}

export function updateAssetKindLabel(kind: UpdateAssetKind): string {
  switch (kind) {
    case 'windows':
      return 'Windows'
    case 'macos':
      return 'macOS'
    case 'linux':
      return 'Linux'
    case 'metadata':
      return '元数据'
    case 'other':
      return '文件'
  }
}

export function updatePlatformLabel(platform: string | undefined): string {
  switch (platform) {
    case 'win32':
      return 'Windows'
    case 'darwin':
      return 'macOS'
    case 'linux':
      return 'Linux'
    default:
      return platform || '当前平台'
  }
}
