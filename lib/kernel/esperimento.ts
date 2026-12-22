import fs from 'node:fs'
import path from 'node:path'

/**
 * Esperimenti indipendenti (spec `2026-12-21-esperimenti-design.md`). Con `ESPERIMENTO=<nome>` tutto
 * lo stato di una prova sta in `<ESPERIMENTI_DIR>/<nome>/`: DB (`kernel.db`), `rami/`, `lineage/`,
 * stato della simulazione (`sim/`) e caratteristiche del fork (`esperimento.json`). Senza
 * `ESPERIMENTO` valgono le variabili di sempre (`TURSO_KERNEL_URL`, `RAMI_DIR`, `LINEAGE_DIR`,
 * `CICLO_SEGMENTI_FORK`).
 *
 * Nessuna dipendenza dal resto del kernel: lo usano `percorsi.ts`, `db.ts` e `segmenti.ts`.
 */

type Ambiente = Record<string, string | undefined>

export const FILE_CONFIG = 'esperimento.json'
export const DIR_ESPERIMENTI_PREDEFINITA = './esperimenti'
/** Variabili che con un esperimento attivo decide l'esperimento: impostarle è un errore. */
export const VARIABILI_IN_CONFLITTO = ['TURSO_KERNEL_URL', 'RAMI_DIR', 'LINEAGE_DIR', 'CICLO_SEGMENTI_FORK'] as const
/** Nomi che non possono essere esperimenti (`semi/` è la cartella suggerita per i semi). */
const RISERVATI = ['semi']
const NOME = /^[a-z0-9][a-z0-9-]{0,31}$/

export type ConfigEsperimento = {
  nome: string
  /** Data di creazione, `AAAA-MM-GG`. */
  creato: string
  /** Il seme piantato alla creazione, come percorso relativo a ESPERIMENTI_DIR se ci sta dentro. */
  seme: string | null
  /** Stessa sintassi di CICLO_SEGMENTI_FORK: vuoto = tutte, `nessuno`, `sex`, `sex,education`. */
  segmentiFork: string
}

export type Esperimento = { nome: string; radice: string; config: ConfigEsperimento }

function valore(env: Ambiente, nome: string): string {
  return (env[nome] ?? '').trim()
}

/** Il motivo per cui `nome` non è un nome di esperimento valido, o null se lo è. */
export function erroreNome(nome: string): string | null {
  if (!NOME.test(nome)) {
    return `ESPERIMENTO: nome non valido «${nome}» (minuscole, cifre e trattini, 1-32 caratteri, ` +
      `iniziale lettera o cifra).`
  }
  if (RISERVATI.includes(nome)) return `ESPERIMENTO: «${nome}» è un nome riservato.`
  return null
}

/** La cartella degli esperimenti, assoluta. */
export function dirEsperimenti(env: Ambiente = process.env): string {
  return path.resolve(process.cwd(), valore(env, 'ESPERIMENTI_DIR') || DIR_ESPERIMENTI_PREDEFINITA)
}

export function leggiConfig(radice: string): ConfigEsperimento {
  const file = path.join(radice, FILE_CONFIG)
  let grezzo: unknown
  try {
    grezzo = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (e) {
    throw new Error(`${file}: non leggibile come JSON (${e instanceof Error ? e.message : e}).`)
  }
  const o = (grezzo && typeof grezzo === 'object' ? grezzo : {}) as Record<string, unknown>
  const testo = (x: unknown) => (typeof x === 'string' ? x : '')
  return {
    nome: testo(o.nome) || path.basename(radice),
    creato: testo(o.creato),
    seme: typeof o.seme === 'string' && o.seme ? o.seme : null,
    segmentiFork: testo(o.segmentiFork),
  }
}

export function scriviConfig(radice: string, config: ConfigEsperimento): void {
  fs.writeFileSync(path.join(radice, FILE_CONFIG), JSON.stringify(config, null, 2) + '\n')
}

/**
 * L'esperimento scelto con `ESPERIMENTO`, o null se non ce n'è uno. Lancia se il nome non è valido,
 * se una variabile in conflitto è impostata (pezzi di due prove mescolati) o se l'esperimento non
 * esiste.
 */
export function esperimentoAttivo(env: Ambiente = process.env): Esperimento | null {
  const nome = valore(env, 'ESPERIMENTO')
  if (!nome) return null
  const errore = erroreNome(nome)
  if (errore) throw new Error(errore)
  const impostate = VARIABILI_IN_CONFLITTO.filter((v) => valore(env, v) !== '')
  if (impostate.length > 0) {
    throw new Error(
      `ESPERIMENTO=${nome}: togli ${impostate.join(', ')} dal .env (o dall'ambiente). Con un esperimento ` +
      `attivo DB, cartelle e caratteristiche del fork le decide l'esperimento.`,
    )
  }
  const radice = path.join(dirEsperimenti(env), nome)
  if (!fs.existsSync(path.join(radice, FILE_CONFIG))) {
    throw new Error(
      `L'esperimento «${nome}» non esiste in ${dirEsperimenti(env)}: crealo con ` +
      `npm run esperimento -- nuovo ${nome} --seme <percorso>.`,
    )
  }
  return { nome, radice, config: leggiConfig(radice) }
}

/** URL libSQL del DB di un esperimento. */
export function urlDb(radice: string): string {
  return 'file:' + path.join(radice, 'kernel.db')
}

/**
 * Cartella di lavoro delle notti, relativa alla radice dell'engine (l'unica in cui l'agente del
 * digest può scrivere): `.ciclo/<nome>` con un esperimento, `.ciclo` senza.
 */
export function dirLavoro(env: Ambiente = process.env): string {
  const e = esperimentoAttivo(env)
  return e ? path.posix.join('.ciclo', e.nome) : '.ciclo'
}
