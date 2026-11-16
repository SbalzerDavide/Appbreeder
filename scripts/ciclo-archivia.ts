import { getDb } from '../lib/kernel/db'
import { archivia, inattivi } from '../lib/ciclo/archivia'

// Uso: npm run ciclo:archivia -- <id> --motivo <testo>
//      npm run ciclo:archivia -- --inattivi <giorni>
// Stampa un JSON ed esce con 0; con 1 per errori d'uso o se il ramo non si può archiviare
// (inesistente, non vivo, o ultimo ramo vivo: l'esperimento non resta mai senza rami).

const USO = 'Uso: npm run ciclo:archivia -- <id> --motivo <testo> | --inattivi <giorni>'

async function main(): Promise<number> {
  const argv = process.argv.slice(2)
  const db = getDb()
  if (argv[0] === '--inattivi') {
    const giorni = Number(argv[1])
    if (argv.length !== 2 || !Number.isFinite(giorni) || giorni <= 0) {
      console.error(`--inattivi vuole un numero di giorni positivo.\n${USO}`)
      return 1
    }
    const ids = await inattivi(db, { giorni, ora: Date.now() })
    const archiviati: string[] = []
    const errori: Record<string, string> = {}
    for (const id of ids) {
      try {
        await archivia(db, id, `Nessuna sessione negli ultimi ${giorni} giorni.`)
        archiviati.push(id)
      } catch (e) {
        errori[id] = e instanceof Error ? e.message : String(e)
      }
    }
    console.log(JSON.stringify(Object.keys(errori).length ? { archiviati, errori } : { archiviati }))
    return 0
  }
  const [id, flag, motivo] = argv
  if (argv.length !== 3 || !id || id.startsWith('--') || flag !== '--motivo' || !motivo || motivo.startsWith('--')) {
    console.error(`Argomenti non validi.\n${USO}`)
    return 1
  }
  try {
    await archivia(db, id, motivo)
  } catch (e) {
    console.error(`${(e as Error).message}\n${USO}`)
    return 1
  }
  console.log(JSON.stringify({ archiviati: [id] }))
  return 0
}

main().then((c) => { process.exitCode = c }, (e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1 })
