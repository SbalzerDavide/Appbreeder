// Pre-flight della skill simula-giorni: verifica il dev server e riscalda le route
// SEQUENZIALMENTE prima di lanciare gli agent (la compilazione on-demand concorrente
// su .next fredda corrompe il runtime webpack del dev server → "Cannot find module './N.js'").
// Uso (dalla radice del progetto): node .claude/skills/simula-giorni/warmup.mjs
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const PROJ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const BASE = process.env.SIM_BASE_URL || 'http://localhost:3000'
const require = createRequire(path.join(PROJ, 'package.json'))
const wait = ms => new Promise(r => setTimeout(r, ms))

// 1) health (attende fino a 60s)
let healthy = false
for (let i = 0; i < 60 && !healthy; i++) {
  try {
    const r = await fetch(BASE + '/api/health')
    if (r.ok && (await r.text()).includes('"ok":true')) healthy = true
  } catch {}
  if (!healthy) await wait(1000)
}
if (!healthy) {
  console.error('Il server non risponde con {"ok":true} su ' + BASE + '/api/health.')
  console.error('Se è giù: npm run dev (in background). Se risponde 500/HTML (corrotto): kill $(lsof -ti :3000) && rm -rf .next && npm run dev, poi rilancia questo script.')
  process.exit(1)
}
console.log('health ok')

// 2) invito (senza cookie)
await fetch(BASE + '/invito')
console.log('warm /invito')

// 3) register + login con cookie d'invito, poi ogni ramo vivo con la sonda hc_probe
const { chromium } = require('playwright')
const { createClient } = require('@libsql/client')
const db = createClient({ url: 'file:' + path.join(PROJ, 'local-kernel.db') })
const alive = (await db.execute("SELECT id FROM branches WHERE status='alive'")).rows.map(r => String(r.id))
const invite = (process.env.INVITE_CODE || (await import('node:fs')).readFileSync(path.join(PROJ, '.env'), 'utf8').match(/^INVITE_CODE=(.*)$/m)?.[1] || '').trim()
if (!invite) { console.error('INVITE_CODE non trovato in .env'); process.exit(1) }

const b = await chromium.launch()
const c1 = await b.newContext()
const p1 = await c1.newPage()
await p1.goto(BASE + '/?invite=' + invite, { waitUntil: 'networkidle' })
await p1.goto(BASE + '/login', { waitUntil: 'networkidle' })
console.log('warm /register e /login')
await c1.close()

const probe = path.join(PROJ, '.sim-utenti/profiles/hc_probe.json')
const fs = await import('node:fs')
if (fs.existsSync(probe)) {
  for (const id of alive) {
    const c = await b.newContext({ storageState: probe })
    const p = await c.newPage()
    const errors = []
    p.on('pageerror', e => errors.push(e.message))
    await p.goto(BASE + '/b/' + id, { waitUntil: 'networkidle', timeout: 60000 })
    const okPage = p.url().includes('/b/' + id) && errors.length === 0
    console.log('warm /b/' + id + ' →', okPage ? 'ok' : 'PROBLEMA (url=' + p.url() + ', pageerror=' + errors.length + ')')
    await c.close()
    if (!okPage) { await b.close(); process.exit(1) }
  }
} else {
  console.log('profilo hc_probe assente: i rami verranno compilati alla prima visita (ok al primissimo uso)')
}
await b.close()
console.log('pre-flight completo: si può lanciare il workflow')
