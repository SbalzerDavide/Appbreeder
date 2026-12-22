import path from 'node:path'
import {
  attivo, elencoEsperimenti, nessunEsperimento, nuovoEsperimento, usaEsperimento,
} from '../lib/ciclo/esperimenti'
import { dirEsperimenti } from '../lib/kernel/esperimento'

// Esperimenti indipendenti (vedi README, «Più esperimenti»):
//   npm run esperimento -- nuovo <nome> --seme <percorso> [--segmenti <valori>] [--id <ramo>]
//   npm run esperimento -- usa <nome>      scrive ESPERIMENTO=<nome> nel .env
//   npm run esperimento -- nessuno         toglie ESPERIMENTO dal .env
//   npm run esperimento -- elenco          tutti gli esperimenti di ESPERIMENTI_DIR
//   npm run esperimento -- attivo          JSON con i percorsi in uso (DB, rami, lineage, sim, lavoro)
// Esce con 1 sugli errori, con il messaggio su stderr.

const USO = `Uso:
  npm run esperimento -- nuovo <nome> --seme <percorso> [--segmenti <valori>] [--id <ramo>]
  npm run esperimento -- usa <nome>
  npm run esperimento -- nessuno
  npm run esperimento -- elenco
  npm run esperimento -- attivo`

const ENV_FILE = path.resolve(process.cwd(), '.env')

function opzioni(args: string[]): { posizionali: string[]; flag: Record<string, string> } {
  const posizionali: string[] = []
  const flag: Record<string, string> = {}
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a.startsWith('--')) {
      const v = args[i + 1]
      if (v === undefined || v.startsWith('--')) throw new Error(`${a} vuole un valore.\n${USO}`)
      flag[a.slice(2)] = v
      i++
    } else posizionali.push(a)
  }
  return { posizionali, flag }
}

async function main(): Promise<number> {
  const [comando, ...resto] = process.argv.slice(2)
  const { posizionali, flag } = opzioni(resto)
  const ammessi = (...nomi: string[]) => {
    const altri = Object.keys(flag).filter((f) => !nomi.includes(f))
    if (altri.length) throw new Error(`Opzione sconosciuta: --${altri[0]}.\n${USO}`)
  }

  if (comando === 'nuovo' && posizionali.length === 1 && flag.seme) {
    ammessi('seme', 'segmenti', 'id')
    const [nome] = posizionali
    const r = await nuovoEsperimento({ nome, seme: flag.seme, segmenti: flag.segmenti, id: flag.id })
    for (const a of r.avvisi) console.log(`AVVISO: ${a}`)
    console.log(`Esperimento «${nome}» creato in ${r.radice}: ramo «${r.ramo}» alla generazione 0.`)
    console.log(`Per usarlo: npm run esperimento -- usa ${nome}, poi riavvia il server.`)
    return 0
  }
  if (comando === 'usa' && posizionali.length === 1) {
    ammessi()
    const radice = usaEsperimento(posizionali[0], { envFile: ENV_FILE })
    console.log(`ESPERIMENTO=${posizionali[0]} scritto in .env (${radice}).`)
    console.log('Riavvia il server perché serva questo esperimento (npm start; il build non serve).')
    return 0
  }
  if (comando === 'nessuno' && posizionali.length === 0) {
    ammessi()
    nessunEsperimento({ envFile: ENV_FILE })
    console.log('ESPERIMENTO tolto dal .env: valgono TURSO_KERNEL_URL, RAMI_DIR e LINEAGE_DIR. Riavvia il server.')
    return 0
  }
  if (comando === 'elenco' && posizionali.length === 0) {
    ammessi()
    const voci = await elencoEsperimenti()
    if (voci.length === 0) {
      console.log(`Nessun esperimento in ${dirEsperimenti()}. Creane uno: npm run esperimento -- nuovo <nome> --seme <percorso>`)
      return 0
    }
    console.log(`Esperimenti in ${dirEsperimenti()} (* = attivo):`)
    for (const v of voci) {
      const riga = [
        `${v.attivo ? '*' : ' '} ${v.nome}`,
        `giorno ${v.giorno}`,
        `rami vivi: ${v.vivi.join(', ') || 'nessuno'} (su ${v.rami})`,
        `generazioni ${v.generazioni}`,
        `fork: ${v.segmentiFork || 'tutte le caratteristiche'}`,
        `seme: ${v.seme ?? '?'}`,
        `creato ${v.creato || '?'}`,
      ]
      console.log(riga.join(' · ') + (v.errore ? `\n    ERRORE: ${v.errore}` : ''))
    }
    return 0
  }
  if (comando === 'attivo' && posizionali.length === 0) {
    ammessi()
    console.log(JSON.stringify(attivo()))
    return 0
  }
  console.error(USO)
  return 1
}

try {
  process.exitCode = await main()
} catch (e) {
  console.error(e instanceof Error ? e.message : e)
  process.exitCode = 1
}
