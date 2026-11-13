import { getDb } from '../lib/kernel/db'
import { semina } from '../lib/kernel/semi/semina'

// Uso: npm run semina -- <cartella-del-seme | file.html> [id]

async function main(): Promise<number> {
  const [percorso, id] = process.argv.slice(2)
  if (!percorso) {
    console.error('Uso: npm run semina -- <cartella-del-seme | percorso/index.html> [id]')
    return 1
  }
  try {
    const r = await semina(getDb(), { percorso, id })
    for (const a of r.avvisi) console.log(`AVVISO: ${a}`)
    console.log(`Seme piantato: ramo «${r.id}» alla generazione 0.`)
    return 0
  } catch (e) {
    console.error((e as Error).message)
    return 1
  }
}

process.exitCode = await main()
