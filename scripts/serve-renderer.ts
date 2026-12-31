import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, normalize, resolve } from 'node:path'

const root = resolve('apps/desktop/out/renderer')
const port = Number(process.env['INKCUBE_E2E_PORT'] ?? 4173)
const mime: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
}

if (!existsSync(join(root, 'index.html'))) {
  process.stderr.write('renderer 未构建：请先执行 pnpm build\n')
  process.exit(1)
}

createServer((request, response) => {
  let requested: string
  try {
    const url = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`)
    requested = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.(\/|\\|$))+/u, '')
  } catch {
    response.statusCode = 400
    response.end('bad request')
    return
  }
  let path = join(root, requested)
  if (!path.startsWith(root)) path = root
  if (!existsSync(path) || statSync(path).isDirectory()) path = join(root, 'index.html')
  response.setHeader('x-inkcube-e2e-server', '1')
  response.setHeader('content-type', mime[extname(path)] ?? 'application/octet-stream')
  response.setHeader('cache-control', 'no-store')
  createReadStream(path).pipe(response)
}).listen(port, '127.0.0.1', () => {
  process.stdout.write(`InkCube renderer: http://127.0.0.1:${port}\n`)
})
