import fs from 'node:fs'
import { getDb } from '../lib/kernel/db'
import { applicaProposta } from '../lib/ciclo/applica'
import { pinSonda } from '../lib/ciclo/sonda'

// Uso: npm run ciclo:applica -- <id> --proposta <f> --changelog <f> --digest <f> --base <url> [--modello <m>]
// Stampa l'EsitoApplica in JSON ed esce con 0 anche se la proposta è scartata: è un esito, non
// un guasto. Esce con 1 solo per errori d'uso o guasti inattesi (senza JSON).

const USO =
  'Uso: npm run ciclo:applica -- <id> --proposta <file> --changelog <file> --digest <file> --base <url> [--modello <m>]'
const OPZIONI = ['proposta', 'changelog', 'digest', 'base', 'modello']

function leggiArgomenti(argv: string[]): { id: string; opz: Record<string, string> } | string {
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
  if (posizionali.length !== 1) return 'Serve esattamente un id di ramo.'
  for (const n of ['proposta', 'changelog', 'digest', 'base']) if (!opz[n]) return `Manca --${n}.`
  return { id: posizionali[0], opz }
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
  let propostaHtml: string, changelog: string, digest: string
  try {
    propostaHtml = leggi(args.opz.proposta)
    changelog = leggi(args.opz.changelog)
    digest = leggi(args.opz.digest)
  } catch (e) {
    console.error(`${(e as Error).message}\n${USO}`)
    return 1
  }
  const esito = await applicaProposta(getDb(), {
    id: args.id,
    propostaHtml,
    changelog,
    digest,
    modello: args.opz.modello ?? 'sconosciuto',
    base: args.opz.base,
    invito,
    pin: pinSonda(),
  })
  console.log(JSON.stringify(esito))
  return 0
}

main().then((c) => { process.exitCode = c }, (e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1 })
