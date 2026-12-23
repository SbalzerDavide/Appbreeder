// Pre-flight della skill simula-giorni: verifica che il server (next start) risponda, che le
// pagine del kernel si aprano e che ogni ramo vivo abbia il suo seme e si apra senza errori.
// Il server di produzione non compila on-demand e serve i semi da `rami/` a ogni richiesta:
// questo script non riscalda nulla, controlla soltanto prima di spendere token negli agent.
// Uso (dalla radice del progetto): node .claude/skills/simula-giorni/warmup.mjs
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import fs from 'node:fs'
import path from 'node:path'
import { percorsiAttivi } from './percorsi.mjs'

const PROJ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const BASE = process.env.SIM_BASE_URL || 'http://localhost:3000'
const require = createRequire(path.join(PROJ, 'package.json'))
const wait = ms => new Promise(r => setTimeout(r, ms))

// Variabili da .env (l'ambiente del processo ha la precedenza).
const envFile = path.join(PROJ, '.env')
const dotenv = fs.existsSync(envFile) ? fs.readFileSync(envFile, 'utf8') : ''
const env = nome => (process.env[nome] || dotenv.match(new RegExp('^' + nome + '=(.*)$', 'm'))?.[1] || '').trim()
// DB e rami dell'esperimento attivo (o quelli di sempre, senza ESPERIMENTO).
const att = percorsiAttivi(PROJ)
console.log('esperimento: ' + (att.esperimento || 'nessuno (percorsi di sempre)'))

// 1) health (attende fino a 60s)
let healthy = false
let servito = null
for (let i = 0; i < 60 && !healthy; i++) {
  try {
    const r = await fetch(BASE + '/api/health')
    const h = r.ok ? await r.json() : null
    if (h && h.ok === true) { healthy = true; servito = h.esperimento || null }
  } catch {}
  if (!healthy) await wait(1000)
}
if (!healthy) {
  console.error('Il server non risponde con {"ok":true} su ' + BASE + '/api/health.')
  console.error('Se è giù: npm run build && npm start (in background), poi rilancia questo script.')
  process.exit(1)
}
console.log('health ok')
if (servito !== (att.esperimento || null)) {
  console.error('Il server serve l\'esperimento «' + (servito || 'nessuno') + '», il .env «' + (att.esperimento || 'nessuno') + '».')
  console.error('Riavvia il server (npm start; il build non serve), poi rilancia questo script.')
  process.exit(1)
}

// 2) rami vivi dal DB kernel, e il loro seme in rami/<id>/index.html
const invite = env('INVITE_CODE')
if (!invite) { console.error('INVITE_CODE non trovato in .env'); process.exit(1) }
const dbUrl = att.db
if (!dbUrl) { console.error('Nessun DB: imposta ESPERIMENTO (npm run esperimento -- usa <nome>) o TURSO_KERNEL_URL in .env'); process.exit(1) }
const { createClient } = require('@libsql/client')
const db = createClient({ url: dbUrl, authToken: (!att.esperimento && env('TURSO_KERNEL_TOKEN')) || undefined })
const alive = (await db.execute("SELECT id FROM branches WHERE status='alive'")).rows.map(r => String(r.id))
const probeExists = (await db.execute({ sql: 'SELECT 1 FROM users WHERE nickname = ?', args: ['hc_probe'] })).rows.length > 0
if (alive.length === 0) { console.error('Nessun ramo vivo: pianta un seme con npm run semina -- <percorso>.'); process.exit(1) }
const ramiDir = att.rami
for (const id of alive) {
  if (!fs.existsSync(path.join(ramiDir, id, 'index.html'))) {
    console.error('Il ramo vivo «' + id + '» non ha ' + path.join(ramiDir, id, 'index.html'))
    process.exit(1)
  }
}
console.log('rami vivi: ' + alive.join(', '))

// 3) pagine del kernel con il cookie d'invito
const { chromium } = require('playwright')
const b = await chromium.launch()
const c1 = await b.newContext()
const p1 = await c1.newPage()
await p1.goto(BASE + '/?invite=' + invite, { waitUntil: 'networkidle' })
if (!p1.url().includes('/register')) { console.error('L\'invito non porta a /register (url=' + p1.url() + '): INVITE_CODE errato?'); await b.close(); process.exit(1) }
await p1.goto(BASE + '/login', { waitUntil: 'networkidle' })
console.log('/register e /login ok')
await c1.close()

// 4) ogni ramo vivo con la sonda hc_probe (la crea il primo ciclo:applica)
if (probeExists) {
  const c = await b.newContext()
  const p = await c.newPage()
  await p.goto(BASE + '/?invite=' + invite, { waitUntil: 'networkidle' })
  await p.goto(BASE + '/login', { waitUntil: 'networkidle' })
  await p.fill('input[name="nickname"]', 'hc_probe')
  await p.fill('input[name="pin"]', env('SONDA_PIN') || '9999')
  await Promise.all([p.waitForURL(u => !u.pathname.startsWith('/login'), { timeout: 15000 }).catch(() => {}), p.click('button[type="submit"]')])
  // La home reindirizza da sola al ramo: si aspetta che finisca, o la goto sotto viene interrotta.
  await p.waitForLoadState('networkidle').catch(() => {})
  if (p.url().includes('/login')) { console.error('Login della sonda hc_probe fallito (SONDA_PIN?).'); await b.close(); process.exit(1) }
  for (const id of alive) {
    const errors = []
    const onError = e => errors.push(e.message)
    p.on('pageerror', onError)
    await p.goto(BASE + '/b/' + id, { waitUntil: 'networkidle', timeout: 60000 })
    p.off('pageerror', onError)
    const okPage = p.url().includes('/b/' + id) && errors.length === 0
    console.log('/b/' + id + ' →', okPage ? 'ok' : 'PROBLEMA (url=' + p.url() + ', pageerror: ' + (errors.join(' | ') || 'nessuno') + ')')
    if (!okPage) { await b.close(); process.exit(1) }
  }
  await c.close()
} else {
  console.log('sonda hc_probe non ancora creata: rami non aperti nel browser (ok al primissimo uso)')
}
await b.close()
console.log('pre-flight completo: si può lanciare il workflow')
