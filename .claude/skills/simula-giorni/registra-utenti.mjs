// Registra i 10 utenti simulati su un DB kernel nuovo, dal form /register come farebbe una
// persona, e salva il loro profilo Playwright in <sim>/profiles/<nickname>.json (<sim> = .sim-utenti,
// o la cartella sim/ dell'esperimento attivo: npm run esperimento -- attivo).
// Idempotente: salta chi è già nel DB. Nickname e PIN devono coincidere con PERSONAS in
// workflow.js; le demografie sono quelle della tabella in SKILL.md.
// Uso (dalla radice del progetto, server attivo): node .claude/skills/simula-giorni/registra-utenti.mjs
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import fs from 'node:fs'
import path from 'node:path'
import { percorsiAttivi } from './percorsi.mjs'

const PROJ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const BASE = process.env.SIM_BASE_URL || 'http://localhost:3000'
const att = percorsiAttivi(PROJ)
const PROFILI = path.join(att.sim, 'profiles')
const require = createRequire(path.join(PROJ, 'package.json'))

const envFile = path.join(PROJ, '.env')
const dotenv = fs.existsSync(envFile) ? fs.readFileSync(envFile, 'utf8') : ''
const env = nome => (process.env[nome] || dotenv.match(new RegExp('^' + nome + '=(.*)$', 'm'))?.[1] || '').trim()

// nickname, PIN, sex, ageBand, education, profession (valori esatti di lib/kernel/enums.ts)
const UTENTI = [
  ['anna55', '1955', 'F', '55-64', 'licenza media', 'non occupato'],
  ['chiara_p', '5872', 'preferisco non dire', '25-34', 'laurea magistrale', 'impiegato/ufficio'],
  ['fede_nc', '9345', 'altro', '18-24', 'laurea triennale', 'creativo/design'],
  ['giada_z', '2006', 'F', '18-24', 'diploma', 'studente'],
  ['luca_g', '8802', 'M', '35-44', 'diploma', 'tecnico/IT'],
  ['marta_b', '4471', 'F', '25-34', 'laurea magistrale', 'creativo/design'],
  ['piero_k', '7231', 'M', '45-54', 'laurea triennale', 'manager/imprenditore'],
  ['roberto_v', '1948', 'M', '65+', 'licenza media', 'altro'],
  ['silvia_m', '6640', 'F', '35-44', 'laurea magistrale', 'sanità'],
  ['tom_tom', '3141', 'M', '25-34', 'dottorato', 'istruzione'],
]

const invite = env('INVITE_CODE')
const dbUrl = att.db
if (!invite || !dbUrl) { console.error('Servono INVITE_CODE in .env e un DB (ESPERIMENTO o TURSO_KERNEL_URL)'); process.exit(1) }
console.log('esperimento: ' + (att.esperimento || 'nessuno (percorsi di sempre)'))
const { createClient } = require('@libsql/client')
const db = createClient({ url: dbUrl, authToken: (!att.esperimento && env('TURSO_KERNEL_TOKEN')) || undefined })
const esistenti = new Set((await db.execute('SELECT nickname FROM users')).rows.map(r => String(r.nickname)))

fs.mkdirSync(PROFILI, { recursive: true })
const { chromium } = require('playwright')
const b = await chromium.launch()
let errori = 0
for (const [nickname, pin, sex, ageBand, education, profession] of UTENTI) {
  if (esistenti.has(nickname)) { console.log(nickname + ': già registrato'); continue }
  const c = await b.newContext()
  const p = await c.newPage()
  await p.goto(BASE + '/?invite=' + invite, { waitUntil: 'networkidle' })
  if (!p.url().includes('/register')) { console.error(nickname + ': l\'invito non porta a /register (url=' + p.url() + ')'); errori++; await c.close(); continue }
  await p.fill('input[name="nickname"]', nickname)
  await p.fill('input[name="pin"]', pin)
  await p.selectOption('select[name="sex"]', sex)
  await p.selectOption('select[name="ageBand"]', ageBand)
  await p.selectOption('select[name="education"]', education)
  await p.selectOption('select[name="profession"]', profession)
  await p.check('input[name="consent"]')
  await Promise.all([p.waitForURL(u => !u.pathname.startsWith('/register'), { timeout: 15000 }).catch(() => {}), p.click('button[type="submit"]')])
  if (p.url().includes('/register')) {
    console.error(nickname + ': registrazione rifiutata (url=' + p.url() + ')')
    errori++
  } else {
    await p.goto('about:blank')
    await c.storageState({ path: path.join(PROFILI, nickname + '.json') })
    console.log(nickname + ': registrato')
  }
  await c.close()
}
await b.close()
process.exit(errori ? 1 : 0)
