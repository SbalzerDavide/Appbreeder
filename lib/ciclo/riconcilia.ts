import fs from 'node:fs'
import path from 'node:path'
import type { Client } from '@libsql/client'
import { listAliveBranches } from '../kernel/branches'
import { dirLineage, dirRami, idValido } from '../kernel/semi/percorsi'
import { annullaFork } from './fork'
import { ultimaFinestra } from './finestra'

export type AzioneRiconcilia =
  | { ramo: string; azione: 'rollback'; da: number; a: number }
  | { ramo: string; azione: 'riallineato'; generazione: number }
  | { ramo: string; azione: 'fork annullato'; motivo: string }
  | { ramo: string; azione: 'non riconciliabile'; motivo: string }

/** Generazioni `≤ max` con `lineage/<id>/gen-<N>/index.html` nel checkout, la più alta. */
function piuAltaPresente(id: string, max: number): number | null {
  const dir = path.join(dirLineage(), id)
  if (!fs.existsSync(dir)) return null
  let alta: number | null = null
  for (const nome of fs.readdirSync(dir)) {
    const m = /^gen-(\d+)$/.exec(nome)
    if (!m) continue
    const n = Number(m[1])
    if (n > max || (alta !== null && n <= alta)) continue
    if (fs.existsSync(path.join(dir, nome, 'index.html'))) alta = n
  }
  return alta
}

/**
 * Riallinea il DB al checkout all'inizio di una notte. In cloud una notte registra le generazioni
 * nel DB (Turso) e poi le pubblica con commit e push: se il push fallisce il DB resta avanti
 * rispetto alla repo. Per ogni ramo vivo alla generazione N:
 *
 * - figlio di fork senza `rami/<id>/index.html`, o senza alcuna generazione nella lineage (il
 *   fork non è mai stato pubblicato): annullato con `annullaFork` (che cancella anche i suoi
 *   documenti) solo se è nato dopo l'ultima finestra chiusa, cioè nella notte il cui push può
 *   essere fallito; un figlio più vecchio è un'anomalia del checkout, non un push fallito: resta
 *   com'è ed è segnalato;
 * - `lineage/<id>/gen-N/index.html` assente: il DB torna alla generazione più alta presente
 *   (righe `generations` sopra cancellate, `current_generation` aggiornata) e `rami/<id>/index.html`
 *   torna quella della lineage;
 * - generazione presente ma file vivo diverso (applicazione interrotta): il file vivo torna
 *   quello della lineage;
 * - ramo radice senza alcuna generazione nella lineage: lasciato com'è e segnalato.
 *
 * Con rami vivi, `rami/` e `lineage/` devono esistere: se mancano (checkout sbagliato, RAMI_DIR o
 * LINEAGE_DIR errati) lancia un errore invece di riconciliare contro una cartella vuota.
 *
 * Riconcilia solo un DB avanti rispetto al checkout (il caso del push fallito). Se per un ramo vivo
 * il checkout ha `lineage/<id>/gen-K/index.html` con K maggiore della generazione del DB, il DB è
 * indietro: DB ripristinato da un backup o sbagliato, oppure checkout più recente di quello che il
 * DB ha visto, o una cartella orfana di una registrazione interrotta. Non lo ripara: lancia un
 * errore prima di qualunque scrittura, per tutti i rami.
 */
export async function riconcilia(db: Client): Promise<AzioneRiconcilia[]> {
  const azioni: AzioneRiconcilia[] = []
  const vivi = await listAliveBranches(db)
  if (vivi.length === 0) return azioni
  for (const dir of [dirRami(), dirLineage()]) {
    if (!fs.existsSync(dir)) throw new Error(`Cartella mancante: ${dir}. Riconciliazione impossibile con rami vivi nel DB.`)
  }
  const dietro: string[] = []
  for (const ramo of vivi) {
    if (!idValido(ramo.id)) continue
    const K = piuAltaPresente(ramo.id, Infinity)
    if (K !== null && K > ramo.current_generation) {
      dietro.push(`${ramo.id} è alla generazione ${ramo.current_generation} nel DB ma esiste ${path.join('lineage', ramo.id, `gen-${K}`, 'index.html')}`)
    }
  }
  if (dietro.length) {
    throw new Error(
      `DB dietro al checkout: ${dietro.join('; ')}. Il DB non corrisponde a questo checkout (DB ` +
      'ripristinato o sbagliato, oppure cartella orfana di una registrazione interrotta): nessuna ' +
      'modifica fatta, va verificato a mano.'
    )
  }

  const ultima = await ultimaFinestra(db)
  for (const ramo of vivi) {
    const id = ramo.id
    if (!idValido(id)) continue
    const N = ramo.current_generation
    const viva = path.join(dirRami(), id, 'index.html')
    const G = piuAltaPresente(id, N)

    if (ramo.parent_id !== null && (!fs.existsSync(viva) || G === null)) {
      const motivo = !fs.existsSync(viva)
        ? `figlio di ${ramo.parent_id} senza ${path.join('rami', id, 'index.html')} nel checkout`
        : `figlio di ${ramo.parent_id} senza generazioni nella lineage: fork mai pubblicato`
      const r = await db.execute({ sql: 'SELECT created_at FROM branches WHERE id = ?', args: [id] })
      const nato = Number(r.rows[0]?.created_at ?? 0)
      if (nato > ultima) {
        await annullaFork(db, id)
        azioni.push({ ramo: id, azione: 'fork annullato', motivo })
      } else {
        azioni.push({ ramo: id, azione: 'non riconciliabile', motivo: `${motivo}, ma è nato prima dell'ultima finestra chiusa: lasciato com'è` })
      }
      continue
    }
    if (G === null) {
      azioni.push({ ramo: id, azione: 'non riconciliabile', motivo: `nessuna generazione ≤ ${N} in ${path.join('lineage', id)}` })
      continue
    }

    const atteso = fs.readFileSync(path.join(dirLineage(), id, `gen-${G}`, 'index.html'))
    const attuale = fs.existsSync(viva) ? fs.readFileSync(viva) : null
    const scriviViva = () => {
      fs.mkdirSync(path.dirname(viva), { recursive: true })
      fs.writeFileSync(viva, atteso)
    }
    if (G < N) {
      await db.batch(
        [
          { sql: 'DELETE FROM generations WHERE branch_id = ? AND number > ?', args: [id, G] },
          { sql: 'UPDATE branches SET current_generation = ? WHERE id = ?', args: [G, id] },
        ],
        'write'
      )
      if (!attuale || !attuale.equals(atteso)) scriviViva()
      azioni.push({ ramo: id, azione: 'rollback', da: N, a: G })
    } else if (!attuale || !attuale.equals(atteso)) {
      scriviViva()
      azioni.push({ ramo: id, azione: 'riallineato', generazione: G })
    }
  }
  return azioni
}
