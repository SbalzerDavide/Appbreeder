import fs from 'node:fs'
import { getDb } from '../lib/kernel/db'
import { forka } from '../lib/ciclo/fork'
import { pinSonda } from '../lib/ciclo/sonda'

// Uso: npm run ciclo:fork -- <padre> --figlio <f> --changelog <f> --digest <f>
//        (--motivazione-file <f> | --motivazione <testo>) [--segmento <testo>] --base <url>
//        [--modello <m>] [--giorno <n>]
// La motivazione arriva di preferenza da file (testo libero del digest: niente quoting di shell).
// Stampa l'EsitoFork in JSON ed esce con 0 anche se il fork non nasce. Esce con 1 per errori d'uso.

const USO =
  'Uso: npm run ciclo:fork -- <padre> --figlio <file> --changelog <file> --digest <file> ' +
  '(--motivazione-file <file> | --motivazione <testo>) [--segmento <testo>] --base <url> [--modello <m>] [--giorno <n>]'
const OPZIONI = ['figlio', 'changelog', 'digest', 'motivazione', 'motivazione-file', 'segmento', 'base', 'modello', 'giorno']

function leggiArgomenti(argv: string[]): { padre: string; opz: Record<string, string> } | string {
  const opz: Record<string, string> = {}
  const posizionali: string[] = []
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a.startsWith('--')) {
      const nome = a.slice(2)
      if (!OPZIONI.includes(nome)) return `Opzione sconosciuta: ${a}.`
      const valore = argv[++i]
      if (valore === undefined || valore.startsWith('--')) return `Manca il valore di ${a}.`
      opz[nome] = valore
    } else posizionali.push(a)
  }
  if (posizionali.length !== 1) return 'Serve esattamente un id di ramo padre.'
  for (const n of ['figlio', 'changelog', 'digest', 'base']) if (!opz[n]) return `Manca --${n}.`
  if (!opz.motivazione === !opz['motivazione-file']) return 'Serve una sola tra --motivazione-file e --motivazione.'
  if (opz.giorno !== undefined && !/^\d+$/.test(opz.giorno)) return '--giorno vuole un intero.'
  return { padre: posizionali[0], opz }
}

async function main(): Promise<number> {
  const args = leggiArgomenti(process.argv.slice(2))
  if (typeof args === 'string') {
    console.error(`${args}\n${USO}`)
    return 1
  }
  const invito = process.env.INVITE_CODE
  if (!invito) {
    console.error('INVITE_CODE non impostata: serve alla sonda per entrare nell\'app.')
    return 1
  }
  const leggi = (f: string) => {
    if (!fs.existsSync(f)) throw new Error(`File non trovato: ${f}`)
    return fs.readFileSync(f, 'utf8')
  }
  let figlioHtml: string, changelog: string, digest: string, motivazione: string
  try {
    figlioHtml = leggi(args.opz.figlio)
    changelog = leggi(args.opz.changelog)
    digest = leggi(args.opz.digest)
    motivazione = args.opz['motivazione-file'] ? leggi(args.opz['motivazione-file']) : args.opz.motivazione
  } catch (e) {
    console.error(`${(e as Error).message}\n${USO}`)
    return 1
  }
  const esito = await forka(getDb(), {
    padre: args.padre,
    figlioHtml,
    changelog,
    digest,
    motivazione,
    segmento: args.opz.segmento,
    giorno: args.opz.giorno === undefined ? undefined : Number(args.opz.giorno),
    modello: args.opz.modello ?? 'sconosciuto',
    base: args.opz.base,
    invito,
    pin: pinSonda(),
    gestisciSegnali: true,
  })
  console.log(JSON.stringify(esito))
  return 0
}

main().then((c) => { process.exitCode = c }, (e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1 })
