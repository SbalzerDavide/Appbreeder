import fs from 'node:fs'
import path from 'node:path'
import { getDb, initSchema } from '../lib/kernel/db'
import { estraiFinestra } from '../lib/ciclo/estrai'
import { ultimaFinestra } from '../lib/ciclo/finestra'

// Uso: npm run ciclo:estrai -- --out <dir> [--da <ms>|auto] [--a <ms>]
// Scrive <dir>/riepilogo.json ({ da, a, rami, lobby }) e <dir>/estratto-<id>.json, e stampa il
// riepilogo. NON chiude la finestra: a notte finita l'esecutore chiama
// `npm run ciclo:chiudi -- --da <da> --a <a> --esecutore <e>` con i `da` e `a` del riepilogo.
// Rilanciato con gli stessi --da e --a (per esempio dopo un'archiviazione) riscrive la cartella.

const USO = 'Uso: npm run ciclo:estrai -- --out <cartella> [--da <ms>|auto] [--a <ms>]'
const OPZIONI = ['out', 'da', 'a']

function leggiArgomenti(argv: string[]): Record<string, string> | string {
  const opz: Record<string, string> = {}
  for (let i = 0; i < argv.length; i++) {
    const nome = argv[i].startsWith('--') ? argv[i].slice(2) : null
    if (nome === 'chiudi') return '--chiudi non esiste più: la finestra si chiude a notte finita con npm run ciclo:chiudi.'
    if (nome === null || !OPZIONI.includes(nome)) return `Argomento sconosciuto: ${argv[i]}.`
    const valore = argv[++i]
    if (valore === undefined || valore.startsWith('--')) return `Manca il valore di --${nome}.`
    opz[nome] = valore
  }
  if (!opz.out) return 'Manca --out.'
  return opz
}

async function main(): Promise<number> {
  const opz = leggiArgomenti(process.argv.slice(2))
  if (typeof opz === 'string') {
    console.error(`${opz}\n${USO}`)
    return 1
  }
  const db = getDb()
  await initSchema(db) // idempotente: un DB nato prima di `cicli` la riceve qui
  const daArg = opz.da ?? 'auto'
  const da = daArg === 'auto' ? await ultimaFinestra(db) : Number(daArg)
  const a = opz.a !== undefined ? Number(opz.a) : Date.now()
  if (!Number.isFinite(da) || !Number.isFinite(a) || a < da) {
    console.error(`Finestra non valida: da=${daArg}, a=${opz.a ?? 'ora'}.`)
    return 1
  }
  const estratto = await estraiFinestra(db, { da, a })
  const out = opz.out
  fs.mkdirSync(out, { recursive: true })
  // Un'estrazione ripetuta non lascia gli estratti dei rami nel frattempo archiviati.
  for (const f of fs.readdirSync(out)) if (/^estratto-.*\.json$/.test(f)) fs.rmSync(path.join(out, f))
  const riepilogo = {
    da, a,
    rami: estratto.rami.map((r) => ({ id: r.id, sessioni: r.sessioni, utenti: r.utenti, sopraSoglia: r.sopraSoglia })),
    lobby: estratto.lobby,
  }
  fs.writeFileSync(path.join(out, 'riepilogo.json'), JSON.stringify(riepilogo, null, 2))
  for (const r of estratto.rami) {
    fs.writeFileSync(path.join(out, `estratto-${r.id}.json`), JSON.stringify(r, null, 2))
  }
  console.log(JSON.stringify(riepilogo, null, 2))
  return 0
}

main().then((c) => { process.exitCode = c }, (e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1 })
