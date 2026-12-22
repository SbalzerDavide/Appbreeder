import { parseArgs } from 'node:util'
import { createKernelClient } from '../lib/kernel/db'
import { guardaRamo } from '../lib/ciclo/guarda'

// Uso: npm run ciclo:guarda -- <id> --cartella <dir in .ciclo/> [--file <proposta.html in .ciclo/>]
// Fotografa la pagina viva del ramo (o la proposta) con i documenti attuali, su desktop e telefono:
// stampa i percorsi delle immagini, da guardare con Read. Non scrive nel DB né nel ramo.

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { cartella: { type: 'string' }, file: { type: 'string' } } })
  const [ramo] = positionals
  if (!ramo || !values.cartella) {
    console.error('Uso: npm run ciclo:guarda -- <id> --cartella <dir in .ciclo/> [--file <file.html in .ciclo/>]')
    return 1
  }
  const db = createKernelClient()
  try {
    for (const f of await guardaRamo({ db, cwd: process.cwd(), ramo, cartella: values.cartella, file: values.file })) console.log(f)
    return 0
  } finally {
    db.close()
  }
}

main().then((c) => process.exit(c), (e) => { console.error(e instanceof Error ? e.message : e); process.exit(1) })
