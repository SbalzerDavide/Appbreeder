import { parseArgs } from 'node:util'
import { createKernelClient } from '../lib/kernel/db'
import { guardaRamo, rigaFoto } from '../lib/ciclo/guarda'

// Uso: npm run ciclo:guarda -- <id> --cartella <dir in .ciclo/> [--file <proposta.html in .ciclo/>] [--come <utente>]
// Fotografa la pagina viva del ramo (o la proposta) con i documenti attuali, su desktop e telefono:
// come li vedono una persona nuova e quella con più storia (-storia), o solo la persona di --come.
// Stampa le immagini, da guardare con Read, e l'altezza della pagina. Non scrive nel DB né nel ramo.

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { cartella: { type: 'string' }, file: { type: 'string' }, come: { type: 'string' } } })
  const [ramo] = positionals
  if (!ramo || !values.cartella) {
    console.error('Uso: npm run ciclo:guarda -- <id> --cartella <dir in .ciclo/> [--file <file.html in .ciclo/>] [--come <utente>]')
    return 1
  }
  const db = createKernelClient()
  try {
    for (const f of await guardaRamo({ db, cwd: process.cwd(), ramo, cartella: values.cartella, file: values.file, come: values.come })) console.log(rigaFoto(f))
    return 0
  } finally {
    db.close()
  }
}

main().then((c) => process.exit(c), (e) => { console.error(e instanceof Error ? e.message : e); process.exit(1) })
