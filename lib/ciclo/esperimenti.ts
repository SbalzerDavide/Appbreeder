import fs from 'node:fs'
import path from 'node:path'
import { createClient } from '@libsql/client'
import { initSchema } from '../kernel/db'
import {
  dirEsperimenti, erroreNome, esperimentoAttivo, FILE_CONFIG, leggiConfig, scriviConfig, urlDb,
  VARIABILI_IN_CONFLITTO, dirLavoro,
} from '../kernel/esperimento'
import { dirLineage, dirRami } from '../kernel/semi/percorsi'
import { semina } from '../kernel/semi/semina'
import { repoDi } from './integrita'
import { segmentiDaValore, segmentiFork, type Caratteristica } from './segmenti'

/**
 * Gestione degli esperimenti (`npm run esperimento`, spec `2026-12-21-esperimenti-design.md`):
 * crearne uno, sceglierlo nel `.env`, elencarli, e dire quali percorsi sono attivi.
 */

type Ambiente = Record<string, string | undefined>

const GITIGNORE = '# DB e stato della simulazione (contiene sessioni): restano fuori da git.\nkernel.db*\nsim/\n.DS_Store\n'

export type OpzioniNuovo = {
  nome: string
  /** Cartella del seme o il suo index.html. */
  seme: string
  /** Caratteristiche del fork, sintassi di CICLO_SEGMENTI_FORK (default: tutte). */
  segmenti?: string
  /** id del primo ramo (default: il primo libero). */
  id?: string
  env?: Ambiente
  /** Data di creazione, `AAAA-MM-GG` (default: oggi). */
  oggi?: string
}

/**
 * Crea `<ESPERIMENTI_DIR>/<nome>/` e ci pianta il seme. Usa solo la cartella nuova: DB e cartelle del
 * `.env` non c'entrano. Se qualcosa fallisce la cartella viene rimossa.
 */
export async function nuovoEsperimento(opz: OpzioniNuovo): Promise<{ radice: string; ramo: string; avvisi: string[] }> {
  const env = opz.env ?? process.env
  const errore = erroreNome(opz.nome)
  if (errore) throw new Error(errore)
  const segmenti = (opz.segmenti ?? '').trim()
  segmentiDaValore(segmenti, '--segmenti')
  const dir = dirEsperimenti(env)
  const radice = path.join(dir, opz.nome)
  if (fs.existsSync(radice)) throw new Error(`L'esperimento «${opz.nome}» esiste già: ${radice}.`)
  repoDi(radice)

  const seme = path.resolve(opz.seme)
  const relativo = path.relative(dir, seme)
  const config = {
    nome: opz.nome,
    creato: opz.oggi ?? new Date().toISOString().slice(0, 10),
    seme: relativo && !relativo.startsWith('..') && !path.isAbsolute(relativo) ? relativo.split(path.sep).join('/') : seme,
    segmentiFork: segmenti,
  }
  try {
    fs.mkdirSync(path.join(radice, 'sim', 'profiles'), { recursive: true })
    fs.mkdirSync(path.join(radice, 'rami'))
    fs.mkdirSync(path.join(radice, 'lineage'))
    fs.writeFileSync(path.join(radice, '.gitignore'), GITIGNORE)
    scriviConfig(radice, config)
    const db = createClient({ url: urlDb(radice) })
    try {
      await initSchema(db)
      const r = await semina(db, {
        percorso: seme, id: opz.id, env: { ESPERIMENTO: opz.nome, ESPERIMENTI_DIR: dir },
      })
      return { radice, ramo: r.id, avvisi: r.avvisi }
    } finally {
      db.close()
    }
  } catch (e) {
    fs.rmSync(radice, { recursive: true, force: true })
    throw e
  }
}

const RIGA_ESPERIMENTO = /^\s*(export\s+)?ESPERIMENTO\s*=.*$/

function righeEnv(envFile: string): string[] {
  if (!fs.existsSync(envFile)) return []
  const testo = fs.readFileSync(envFile, 'utf8')
  const righe = testo.split('\n')
  if (righe[righe.length - 1] === '') righe.pop()
  return righe
}

function scriviEnv(envFile: string, righe: string[]): void {
  fs.writeFileSync(envFile, righe.length ? righe.join('\n') + '\n' : '')
}

/**
 * Sceglie l'esperimento scrivendo `ESPERIMENTO=<nome>` nel `.env`. Si rifiuta, senza cambiare nulla,
 * se l'esperimento non esiste, se non sta in una repo git o se l'ambiente ha variabili in conflitto.
 */
export function usaEsperimento(nome: string, { envFile, env = process.env }: { envFile: string; env?: Ambiente }): string {
  const errore = erroreNome(nome)
  if (errore) throw new Error(errore)
  const radice = path.join(dirEsperimenti(env), nome)
  if (!fs.existsSync(path.join(radice, FILE_CONFIG))) {
    throw new Error(`L'esperimento «${nome}» non esiste in ${dirEsperimenti(env)}.`)
  }
  repoDi(radice)
  const conflitti = VARIABILI_IN_CONFLITTO.filter((v) => (env[v] ?? '').trim() !== '')
  if (conflitti.length > 0) {
    throw new Error(
      `Prima togli (o lascia vuote) ${conflitti.join(', ')} nel .env: con un esperimento attivo DB, ` +
      `cartelle e caratteristiche del fork le decide l'esperimento. Niente è stato cambiato.`,
    )
  }
  // La prima riga ESPERIMENTO diventa quella nuova, le altre spariscono; se non c'è si aggiunge.
  const nuova = `ESPERIMENTO=${nome}`
  const righe: string[] = []
  let messa = false
  for (const r of righeEnv(envFile)) {
    if (!RIGA_ESPERIMENTO.test(r)) righe.push(r)
    else if (!messa) { righe.push(nuova); messa = true }
  }
  if (!messa) righe.push(nuova)
  scriviEnv(envFile, righe)
  return radice
}

/** Toglie `ESPERIMENTO` dal `.env`: si torna alle variabili di sempre. */
export function nessunEsperimento({ envFile }: { envFile: string }): void {
  if (!fs.existsSync(envFile)) return
  scriviEnv(envFile, righeEnv(envFile).filter((r) => !RIGA_ESPERIMENTO.test(r)))
}

export type VoceElenco = {
  nome: string
  attivo: boolean
  creato: string
  seme: string | null
  segmentiFork: string
  /** Ultimo giorno virtuale registrato dalla simulazione (0 se non è mai partita). */
  giorno: number
  /** Rami in totale, rami vivi e somma delle generazioni correnti. */
  rami: number
  vivi: string[]
  generazioni: number
  errore?: string
}

/** Gli esperimenti di ESPERIMENTI_DIR (le cartelle con `esperimento.json`), in ordine di nome. */
export async function elencoEsperimenti(env: Ambiente = process.env): Promise<VoceElenco[]> {
  const dir = dirEsperimenti(env)
  if (!fs.existsSync(dir)) return []
  const attivoNome = (env.ESPERIMENTO ?? '').trim()
  const nomi = fs.readdirSync(dir).filter((n) => fs.existsSync(path.join(dir, n, FILE_CONFIG))).sort()
  const out: VoceElenco[] = []
  for (const nome of nomi) {
    const radice = path.join(dir, nome)
    const voce: VoceElenco = {
      nome, attivo: nome === attivoNome, creato: '', seme: null, segmentiFork: '', giorno: 0, rami: 0, vivi: [], generazioni: 0,
    }
    try {
      const c = leggiConfig(radice)
      Object.assign(voce, { creato: c.creato, seme: c.seme, segmentiFork: c.segmentiFork })
      const stato = path.join(radice, 'sim', 'state.json')
      if (fs.existsSync(stato)) {
        const day = JSON.parse(fs.readFileSync(stato, 'utf8')).day
        if (Number.isInteger(day)) voce.giorno = day
      }
      if (fs.existsSync(path.join(radice, 'kernel.db'))) {
        const db = createClient({ url: urlDb(radice) })
        try {
          const righe = (await db.execute('SELECT id, status, current_generation FROM branches ORDER BY id')).rows
          voce.rami = righe.length
          voce.vivi = righe.filter((r) => r.status === 'alive').map((r) => String(r.id))
          voce.generazioni = righe.reduce((s, r) => s + Number(r.current_generation), 0)
        } finally {
          db.close()
        }
      }
    } catch (e) {
      voce.errore = e instanceof Error ? e.message : String(e)
    }
    out.push(voce)
  }
  return out
}

export type Attivo = {
  esperimento: string | null
  radice: string | null
  /** URL del DB del kernel (null senza esperimento e senza TURSO_KERNEL_URL). */
  db: string | null
  rami: string
  lineage: string
  /** Stato della simulazione: state.json e profiles/. */
  sim: string
  /** Cartella di lavoro delle notti, relativa alla radice dell'engine. */
  lavoro: string
  segmentiFork: Caratteristica[]
}

/** I percorsi in uso con questo ambiente: quelli dell'esperimento attivo, o quelli di sempre. */
export function attivo(env: Ambiente = process.env): Attivo {
  const e = esperimentoAttivo(env)
  return {
    esperimento: e?.nome ?? null,
    radice: e?.radice ?? null,
    db: e ? urlDb(e.radice) : (env.TURSO_KERNEL_URL ?? '').trim() || null,
    rami: dirRami(env),
    lineage: dirLineage(env),
    sim: e ? path.join(e.radice, 'sim') : path.resolve(process.cwd(), '.sim-utenti'),
    lavoro: dirLavoro(env),
    segmentiFork: segmentiFork(env),
  }
}
