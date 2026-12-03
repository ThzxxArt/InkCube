import { spawn } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'

export default async function globalSetup(): Promise<() => void> {
  const child = spawn(process.execPath, ['--import', 'tsx', 'scripts/serve-renderer.ts'], {
    stdio: 'ignore',
    env: { ...process.env, INKCUBE_E2E_PORT: '4173' },
  })
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const response = await fetch('http://127.0.0.1:4173/', { signal: AbortSignal.timeout(1000) })
      if (response.ok) {
        return () => {
          child.kill('SIGTERM')
        }
      }
    } catch {
      // 服务尚未就绪
    }
    await delay(100)
  }
  child.kill('SIGKILL')
  throw new Error('renderer 静态服务未能在 8s 内启动')
}
