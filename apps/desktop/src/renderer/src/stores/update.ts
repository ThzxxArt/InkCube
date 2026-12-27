import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import type {
  UpdateCheckResult,
  UpdateInstallMode,
  UpdatePhase,
  UpdateState,
  UpdateStateEvent,
} from '@inkcube/contract'

function phaseFromStatus(status: UpdateCheckResult['status']): UpdatePhase {
  switch (status) {
    case 'available':
      return 'available'
    case 'not-available':
      return 'not-available'
    case 'unsupported':
      return 'unsupported'
    case 'error':
      return 'error'
  }
}

function stateFromResult(result: UpdateCheckResult, previous?: UpdateState): UpdateState {
  const phase = phaseFromStatus(result.status)
  const release =
    result.release ??
    (phase === 'not-available' || phase === 'error' ? previous?.release : undefined)
  return {
    phase,
    currentVersion: result.currentVersion || previous?.currentVersion || '',
    ...(release ? { release } : {}),
    ...(result.message ? { message: result.message } : {}),
    ...(result.supportMessage ? { supportMessage: result.supportMessage } : {}),
    canAutoUpdate: result.canAutoUpdate ?? previous?.canAutoUpdate ?? false,
    platform: previous?.platform ?? 'unknown',
    ...(result.checkedAt ? { checkedAt: result.checkedAt } : {}),
    ...(result.source ? { source: result.source } : {}),
    busy: previous?.busy ?? false,
  }
}

export const useUpdateStore = defineStore('update', () => {
  const state = ref<UpdateState | null>(null)
  const modalOpen = ref(false)
  const checking = ref(false)
  let unbind: (() => void) | null = null
  let bound = false

  const phase = computed<UpdatePhase>(() => state.value?.phase ?? 'idle')
  const release = computed(() => state.value?.release ?? null)
  const currentVersion = computed(() => state.value?.currentVersion ?? '')
  const canAutoUpdate = computed(() => Boolean(state.value?.canAutoUpdate))
  const busy = computed(() => Boolean(state.value?.busy))
  const progress = computed(() => state.value?.progress ?? null)

  function applyEvent(event: UpdateStateEvent): void {
    state.value = event.state
    if (event.open) modalOpen.value = true
  }

  function bind(): void {
    if (bound || typeof window === 'undefined') return
    const api = window.ink?.app
    if (!api?.onUpdateState) return
    bound = true
    unbind = api.onUpdateState((event) => applyEvent(event))
  }

  function dispose(): void {
    unbind?.()
    unbind = null
    bound = false
  }

  async function load(): Promise<void> {
    if (typeof window === 'undefined' || !window.ink?.app?.updateState) return
    try {
      state.value = await window.ink.app.updateState()
    } catch {
      // 更新状态读取失败不阻塞主界面；用户仍可手动检查更新。
    }
  }

  async function check(): Promise<UpdateCheckResult> {
    if (typeof window === 'undefined' || !window.ink?.app?.checkUpdate) {
      throw new Error('当前环境无法检查更新')
    }
    if (checking.value) throw new Error('正在检查更新，请稍候')
    if (
      state.value?.phase === 'downloading' ||
      state.value?.phase === 'downloaded' ||
      state.value?.phase === 'scheduled'
    ) {
      modalOpen.value = true
      await refresh()
      throw new Error('更新正在下载或等待安装，暂不能重新检查')
    }
    checking.value = true
    const previous = state.value
    modalOpen.value = true
    state.value = {
      phase: 'checking',
      currentVersion: previous?.currentVersion ?? '',
      canAutoUpdate: previous?.canAutoUpdate ?? false,
      platform: previous?.platform ?? 'unknown',
      busy: previous?.busy ?? false,
      ...(previous?.release ? { release: previous.release } : {}),
      message: '正在检查最新版本…',
    }
    try {
      const result = await window.ink.app.checkUpdate()
      state.value = stateFromResult(result, state.value ?? undefined)
      modalOpen.value = true
      return result
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      state.value = {
        ...(state.value ?? {
          currentVersion: previous?.currentVersion ?? '',
          canAutoUpdate: false,
          platform: previous?.platform ?? 'unknown',
        }),
        phase: 'error',
        message: `检查更新失败：${message}`,
        checkedAt: new Date().toISOString(),
      } as UpdateState
      modalOpen.value = true
      throw error
    } finally {
      checking.value = false
    }
  }

  async function download(): Promise<UpdateState | null> {
    if (!window.ink?.app?.downloadUpdate) throw new Error('当前环境无法下载更新')
    const next = await window.ink.app.downloadUpdate()
    if (next) state.value = next
    modalOpen.value = true
    return next
  }

  async function install(mode: UpdateInstallMode): Promise<UpdateState | null> {
    if (!window.ink?.app?.installUpdate) throw new Error('当前环境无法安装更新')
    const next = await window.ink.app.installUpdate(mode)
    if (next) state.value = next
    return next
  }

  async function refresh(): Promise<void> {
    if (!window.ink?.app?.updateState) return
    try {
      state.value = await window.ink.app.updateState()
    } catch {
      // 忽略瞬时读取失败
    }
  }

  function open(): void {
    modalOpen.value = true
  }

  function close(): void {
    modalOpen.value = false
  }

  return {
    state,
    modalOpen,
    checking,
    phase,
    release,
    currentVersion,
    canAutoUpdate,
    busy,
    progress,
    bind,
    dispose,
    load,
    check,
    download,
    install,
    refresh,
    open,
    close,
  }
})
