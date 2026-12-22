import fs from 'node:fs'
import path from 'node:path'
import type { Client } from '@libsql/client'
import { initSchema } from '../db'
import { creaRamo, getBranch } from '../branches'
import { caricaLibrerie } from './librerie'
import { validaSeme } from './validatore'
import { dirLineage, dirRami, idValido } from './percorsi'
import { prossimoId } from './id-ramo'

/**
 * Pianta un seme HTML validato come nuovo ramo alla generazione 0. `env` decide le cartelle
 * (`rami/`, `lineage/`): di default l'ambiente del processo.
 */
export async function semina(
  db: Client,
  { percorso, id, env = process.env }: { percorso: string; id?: string; env?: Record<string, string | undefined> }
): Promise<{ id: string; avvisi: string[] }> {
  const rami = dirRami(env)
  const lineage = dirLineage(env)
  let file = path.resolve(percorso)
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html')
  if (!fs.existsSync(file)) throw new Error(`File non trovato: ${file}. Un seme è una cartella che contiene un solo index.html.`)
  const html = fs.readFileSync(file, 'utf8')

  const { errori, avvisi, dichiarazione } = validaSeme(html, caricaLibrerie())
  if (errori.length || !dichiarazione) throw new Error(errori.join('\n') || 'Seme non valido.')
  if (id !== undefined && !idValido(id)) {
    throw new Error(`id non valido: «${id}» (ammessi minuscole, cifre e trattini, 1-32 caratteri).`)
  }

  await initSchema(db)
  const idRamo = id ?? (await prossimoId(db))
  if (await getBranch(db, idRamo)) throw new Error(`Il ramo «${idRamo}» esiste già.`)

  const dirViva = path.join(rami, idRamo)
  const dirGen0 = path.join(lineage, idRamo, 'gen-0')
  if (fs.existsSync(dirViva) || fs.existsSync(path.join(lineage, idRamo))) {
    throw new Error(`Esistono già file per il ramo «${idRamo}»: ${dirViva} o ${path.join(lineage, idRamo)}.`)
  }

  const changelog = `Seme «${dichiarazione.nome}»: ${dichiarazione.descrizione}`
  const pulisci = () => {
    fs.rmSync(dirViva, { recursive: true, force: true })
    fs.rmSync(path.join(lineage, idRamo), { recursive: true, force: true })
  }
  try {
    fs.mkdirSync(dirViva, { recursive: true })
    fs.writeFileSync(path.join(dirViva, 'index.html'), html)
    fs.mkdirSync(dirGen0, { recursive: true })
    fs.writeFileSync(path.join(dirGen0, 'index.html'), html)
    fs.writeFileSync(path.join(dirGen0, 'changelog.md'), changelog + '\n')
    await creaRamo(db, { id: idRamo, parentId: null, generazione: 0 })
    try {
      await db.execute({
        sql: `INSERT INTO generations (branch_id, number, model, changelog, created_at) VALUES (?, 0, 'seed', ?, ?)`,
        args: [idRamo, changelog, Date.now()],
      })
    } catch (e) {
      await db.execute({ sql: `DELETE FROM branches WHERE id = ?`, args: [idRamo] }).catch(() => {})
      throw e
    }
  } catch (e) {
    pulisci()
    throw e
  }
  return { id: idRamo, avvisi }
}
