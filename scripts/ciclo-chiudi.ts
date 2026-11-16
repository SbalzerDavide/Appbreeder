import { getDb, initSchema } from '../lib/kernel/db'
import { chiudiFinestra } from '../lib/ciclo/finestra'

// Uso: npm run ciclo:chiudi -- --da <ms> --a <ms> --esecutore <nome>
// Chiude in `cicli` la finestra estratta da `ciclo:estrai` (i suoi `da` e `a`), a notte finita.
// Stampa { chiusa, da, a } (chiusa: false se era già chiusa) ed esce con 0; con 1 per errori.

const USO = 'Uso: npm run ciclo:chiudi -- --da <ms> --a <ms> --esecutore <nome>'

async function main(): Promise<number> {
  const argv = process.argv.slice(2)
  const opz: Record<string, string> = {}
  for (let i = 0; i < argv.length; i += 2) {
    const nome = argv[i]?.startsWith('--') ? argv[i].slice(2) : ''
    const valore = argv[i + 1]
    if (!['da', 'a', 'esecutore'].includes(nome) || valore === undefined || valore.startsWith('--')) {
      console.error(`Argomenti non validi.\n${USO}`)
      return 1
    }
    opz[nome] = valore
  }
  const da = Number(opz.da)
  const a = Number(opz.a)
  if (opz.da === undefined || opz.a === undefined || !opz.esecutore || !Number.isFinite(da) || !Number.isFinite(a) || a < da) {
    console.error(`Finestra o esecutore non validi.\n${USO}`)
    return 1
  }
  const db = getDb()
  await initSchema(db)
  const { chiusa } = await chiudiFinestra(db, { da, a, esecutore: opz.esecutore })
  console.log(JSON.stringify({ chiusa, da, a }))
  return 0
}

main().then((c) => { process.exitCode = c }, (e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1 })
