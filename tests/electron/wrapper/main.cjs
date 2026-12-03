/* eslint-disable @typescript-eslint/no-require-imports */
const { appendFileSync } = require('node:fs')
const { join } = require('node:path')

function log(message) {
  const path = process.env.INKCUBE_SMOKE_LOG
  if (!path) return
  try {
    appendFileSync(path, `${new Date().toISOString()} ${message}\n`)
  } catch {
    // ignore smoke logging failures
  }
}

log(`wrapper loaded argv=${process.argv.join(' ')}`)
const entry = join(__dirname, '../../../apps/desktop/out/main/index.js')
import(entry)
  .then(() => log('main imported'))
  .catch((error) => {
    log(`main import failed: ${error && error.stack ? error.stack : String(error)}`)
    const { app } = require('electron')
    app.quit()
  })
