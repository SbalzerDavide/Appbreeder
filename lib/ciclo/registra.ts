import fs from 'node:fs'
import path from 'node:path'
import type { Client } from '@libsql/client'
import { getBranch } from '../kernel/branches'
import { dirLineage, idValido } from '../kernel/semi/percorsi'
import { intestazione } from './memoria'

export type NuovaGenerazione = {
  id: string
  html: string
  changelog: string
  digest: string
  modello: string
  /** Screenshot già scattato (file PNG): viene copiato nella lineage. */
  screenshot: string
  /** Momento della notte (default: adesso), nell'intestazione di changelog.md e digest.md. */
  quando?: Date
  /** Giorno dell'esperimento, se l'esecutore lo conosce. */
  giorno?: number
}

/**
 * Registra la generazione N+1 del ramo: cartella `lineage/<id>/gen-<N+1>/` (index.html,
 * changelog.md con la riga finale `modello <m>`, digest.md, screenshot.png; changelog e digest
 * aprono con `quando: <ISO>` e, se noto, `giorno: <N>`), riga in
 * `generations` e `branches.current_generation` = N+1. Prima i file, poi il DB in una sola
 * transazione; se il DB fallisce la cartella viene rimossa: mai una generazione a metà.
 * Una cartella `gen-<N+1>/` orfana (nessuna riga in `generations`: resto di un processo ucciso
 * tra i file e il DB) viene rimossa e la registrazione prosegue.
 * Non tocca `rami/<id>/index.html`, che è compito di chi applica la proposta.
 * `screenshot_path` è relativo a LINEAGE_DIR.
 */
export async function registraGenerazione(db: Client, g: NuovaGenerazione): Promise<number> {
  if (!idValido(g.id)) throw new Error(`id non valido: «${g.id}».`)
  const ramo = await getBranch(db, g.id)
  if (!ramo) throw new Error(`Il ramo «${g.id}» non esiste.`)
  if (!fs.existsSync(g.screenshot)) throw new Error(`Screenshot mancante: ${g.screenshot}.`)

  const numero = ramo.current_generation + 1
  const relativa = path.join(g.id, `gen-${numero}`)
  const dir = path.join(dirLineage(), relativa)
  if (fs.existsSync(dir)) {
    const riga = await db.execute({
      sql: 'SELECT 1 FROM generations WHERE branch_id = ? AND number = ?',
      args: [g.id, numero],
    })
    if (riga.rows.length > 0) {
      throw new Error(`La generazione ${numero} di «${g.id}» è già registrata ma il ramo è alla ${ramo.current_generation}.`)
    }
    // Orfana: i file sono stati scritti, il DB no. Non è mai stata una generazione.
    console.error(`Cartella orfana ${dir} (nessuna riga in generations): rimossa.`)
    fs.rmSync(dir, { recursive: true, force: true })
  }

  const changelog = g.changelog.trim()
  const testa = intestazione(g.quando ?? new Date(), g.giorno).map((r) => r.slice(2)).join('\n') + '\n\n'
  try {
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'index.html'), g.html)
    fs.writeFileSync(path.join(dir, 'changelog.md'), `${testa}${changelog}\n\nmodello ${g.modello}\n`)
    fs.writeFileSync(path.join(dir, 'digest.md'), `${testa}${g.digest.trim()}\n`)
    fs.copyFileSync(g.screenshot, path.join(dir, 'screenshot.png'))

    await db.batch(
      [
        {
          sql: `INSERT INTO generations (branch_id, number, model, changelog, metrics_json, screenshot_path, status, created_at)
                VALUES (?, ?, ?, ?, NULL, ?, 'alive', ?)`,
          args: [g.id, numero, g.modello, changelog, path.join(relativa, 'screenshot.png'), Date.now()],
        },
        // Due registri concorrenti della stessa N+1 si fermano sul vincolo UNIQUE(branch_id, number).
        { sql: `UPDATE branches SET current_generation = ? WHERE id = ?`, args: [numero, g.id] },
      ],
      'write'
    )
  } catch (e) {
    fs.rmSync(dir, { recursive: true, force: true })
    throw e
  }
  return numero
}
