import { getDb, initSchema } from '../lib/kernel/db'
import { scriviStorico } from '../lib/ciclo/storico'

// Uso: npm run ciclo:storico
// Rigenera da capo `lineage/<id>/STORICO.md` e `lineage/<id>/storico.json` per ogni ramo che ha
// una lineage, e `generations.metrics_json`. Gli esecutori lo lanciano a fine notte, dopo la
// chiusura della finestra; si può lanciare a mano quando si vuole. Le caratteristiche dei gruppi
// sono quelle di CICLO_SEGMENTI_FORK. Stampa { rami: [...] } ed esce con 0; con 1 per errori.

async function main(): Promise<number> {
  if (process.argv.length > 2) {
    console.error('ciclo:storico non accetta argomenti.\nUso: npm run ciclo:storico')
    return 1
  }
  const db = getDb()
  await initSchema(db)
  console.log(JSON.stringify(await scriviStorico(db)))
  return 0
}

main().then((c) => process.exit(c), (e) => {
  console.error(e instanceof Error ? e.message : String(e))
  process.exit(1)
})
