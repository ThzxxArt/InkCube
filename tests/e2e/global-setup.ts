import { spawn } from 'node:child_process'
import { createConnection } from 'node:net'
import { setTimeout as delay } from 'node:timers/promises'

const PORT = 4173

async function portInUse(port: number): Promise<boolean> {
  return await new Promise((resolve) => {
    const socket = createConnection({ port, host: '127.0.0.1' })
    const done = (value: boolean): void => {
      socket.destroy()
      resolve(value)
    }
    socket.setTimeout(300, () => done(false))
    socket.once('connect', () => done(true))
    socket.once('error', () => done(false))
  })
}

export default async function globalSetup(): Promise<() => Promise<void>> {
  if (await portInUse(PORT)) {
    throw new Error(
      `端口 ${PORT} 已被占用，可能残留旧 renderer 服务；请先关闭占用进程再运行 E2E，避免旧构建假绿`,
    )
  }
  const child = spawn(process.execPath, ['--import', 'tsx', 'scripts/serve-renderer.ts'], {
    stdio: 'ignore',
    env: { ...process.env, INKCUBE_E2E_PORT: String(PORT) },
  })
  let exited = false
  let exitInfo = ''
  child.once('exit', (code, signal) => {
    exited = true
    exitInfo = `code=${code ?? 'null'} signal=${signal ?? 'null'}`
  })
  child.once('error', (error) => {
    exited = true
    exitInfo = error.message
  })
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (exited) throw new Error(`renderer 静态服务启动失败：${exitInfo}`)
    try {
      const response = await fetch(`http://127.0.0.1:${PORT}/`, {
        signal: AbortSignal.timeout(1000),
      })
      if (response.ok && response.headers.get('x-inkcube-e2e-server') === '1') {
        return async () => {
          if (exited) return
          child.kill('SIGTERM')
          await Promise.race([
            new Promise<void>((resolve) => child.once('exit', () => resolve())),
            delay(3000),
          ])
          if (!exited) child.kill('SIGKILL')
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
