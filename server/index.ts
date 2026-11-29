import { app } from './app'
import { initBunRuntime } from './bunDb'
import { runDueRoutines } from './services/automations'

const config = initBunRuntime()
console.log(`ROOKAR API running at http://localhost:${config.port}`)

if (config.nodeEnv !== 'test') {
  setInterval(() => {
    void runDueRoutines().catch((error) => console.error('[routines] tick failed', error))
  }, 60_000)
}

export default {
  port: config.port,
  idleTimeout: 120,
  fetch: app.fetch,
}
