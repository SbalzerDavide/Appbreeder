import path from 'node:path'
import { getDb } from '../lib/kernel/db'
import { getBranch } from '../lib/kernel/branches'
import { dirLineage, idValido } from '../lib/kernel/semi/percorsi'
import { controllaSalute } from '../lib/ciclo/salute'
import { assicuraSonda, pinSonda } from '../lib/ciclo/sonda'

// Uso: npm run ciclo:anteprima -- <id> --base <url>
// Health check della generazione corrente e screenshot in lineage/<id>/gen-<corrente>/screenshot.png
// (serve dopo la semina, per la gen 0). Stampa l'EsitoSalute in JSON; esce con 0 anche se la
// salute è negativa, con 1 per errori d'uso o guasti inattesi (senza JSON).

const USO = 'Uso: npm run ciclo:anteprima -- <id> --base <url>'

async function main(): Promise<number> {
  const argv = process.argv.slice(2)
  const i = argv.indexOf('--base')
  const base = i >= 0 ? argv[i + 1] : undefined
  const posizionali = argv.filter((_, j) => j !== i && j !== i + 1)
  if (!base || base.startsWith('--') || posizionali.length !== 1 || posizionali[0].startsWith('--')) {
    console.error(USO)
    return 1
  }
  const id = posizionali[0]
  const invito = process.env.INVITE_CODE
  if (!invito) {
    console.error('INVITE_CODE non impostata: serve alla sonda per entrare nell\'app.')
    return 1
  }
  if (!idValido(id)) {
    console.error(`id non valido: «${id}».\n${USO}`)
    return 1
  }
  const db = getDb()
  const ramo = await getBranch(db, id)
  if (!ramo) {
    console.error(`Il ramo «${id}» non esiste.`)
    return 1
  }
  const pin = pinSonda()
  await assicuraSonda(db, pin)
  const relativa = path.join(id, `gen-${ramo.current_generation}`, 'screenshot.png')
  const esito = await controllaSalute({ base, id, screenshot: path.join(dirLineage(), relativa), invito, pin })
  if (esito.ok) {
    await db.execute({
      sql: 'UPDATE generations SET screenshot_path = ? WHERE branch_id = ? AND number = ?',
      args: [relativa, id, ramo.current_generation],
    })
  }
  console.log(JSON.stringify(esito))
  return 0
}

main().then((c) => { process.exitCode = c }, (e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1 })
