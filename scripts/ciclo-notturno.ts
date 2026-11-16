import { getDb, initSchema } from '../lib/kernel/db'
import { listAliveBranches } from '../lib/kernel/branches'
import { avvisoDigest, eseguiNotte, ripristinaInCorso } from '../lib/ciclo/notte'
import { agenteSdk } from '../lib/ciclo/agente-sdk'
import { pinSonda } from '../lib/ciclo/sonda'

// Uso: npm run ciclo:notturno -- --base <url> [--modello <m>]
// Esecutore cloud: una notte del ciclo nella cartella corrente (radice della repo), con l'agente
// del digest via Claude Agent SDK. Modello: --modello, poi CLAUDE_MODEL, poi claude-sonnet-5-5.
// Stampa il riepilogo della notte in JSON ed esce con 0, anche se l'agente fallisce (la finestra
// resta aperta e la notte dopo la rilegge, e su stderr va un `::warning::` per GitHub Actions);
// con 0 e senza fare nulla se non ci sono rami vivi; con 1 per errori d'uso o guasti (DB,
// riconciliazione, estrazione, chiusura della finestra).

const USO = 'Uso: npm run ciclo:notturno -- --base <url> [--modello <m>]'
const SEGNALI = { SIGINT: 130, SIGTERM: 143, SIGHUP: 129 } as const

function leggiArgomenti(argv: string[]): { base: string; modello?: string } | string {
  const opz: Record<string, string> = {}
  for (let i = 0; i < argv.length; i++) {
    const nome = argv[i].startsWith('--') ? argv[i].slice(2) : null
    if (nome !== 'base' && nome !== 'modello') return `Argomento sconosciuto: ${argv[i]}.`
    const valore = argv[++i]
    if (valore === undefined || valore.startsWith('--')) return `Manca il valore di --${nome}.`
    opz[nome] = valore
  }
  if (!opz.base) return 'Manca --base.'
  return { base: opz.base, modello: opz.modello }
}

async function main(): Promise<number> {
  const args = leggiArgomenti(process.argv.slice(2))
  if (typeof args === 'string') {
    console.error(`${args}\n${USO}`)
    return 1
  }
  const modello = args.modello || process.env.CLAUDE_MODEL || 'claude-sonnet-5-5'
  const db = getDb()
  await initSchema(db)
  if ((await listAliveBranches(db)).length === 0) {
    console.log(JSON.stringify({ vivi: 0, esiti: [] }))
    return 0
  }
  const invito = process.env.INVITE_CODE
  if (!invito) {
    console.error('INVITE_CODE non impostata: serve alla sonda per entrare nell\'app.')
    return 1
  }
  const pin = pinSonda()

  // applicaProposta gira senza gestori di segnale: un'interruzione mentre una proposta è
  // installata rimette qui il file vivo originale.
  for (const [segnale, codice] of Object.entries(SEGNALI)) {
    process.once(segnale, () => {
      const file = ripristinaInCorso()
      if (file) console.error(`Interrotto: ${file} ripristinato.`)
      process.exit(codice)
    })
  }

  const esito = await eseguiNotte(db, {
    progetto: process.cwd(), base: args.base, modello, ora: Date.now(), agente: agenteSdk, invito, pin,
  })
  console.log(JSON.stringify(esito, null, 2))
  // Su stderr: lo stdout è solo il JSON. GitHub Actions legge i comandi da entrambi.
  const avviso = avvisoDigest(esito)
  if (avviso) console.error(avviso)
  return 0
}

main().then((c) => { process.exitCode = c }, (e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1 })
