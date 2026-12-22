import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { esperimentoAttivo } from '../kernel/esperimento'

/**
 * Integrità del progetto durante il digest (spec §7.2: l'agente notturno scrive solo nella sua
 * cartella di lavoro, `.ciclo/`). Prima del digest si fotografa il working tree come albero git
 * (`istantanea`), dopo si confronta (`verifica`): ogni file cambiato fuori da `.ciclo/` torna
 * com'era nella fotografia, ogni file nuovo viene rimosso.
 *
 * Il confronto è con la fotografia, non con HEAD: in locale `rami/` e `lineage/` evolvono senza
 * commit da una notte all'altra e non vanno toccati. I file ignorati da git (`.env`, DB, `.ciclo/`)
 * restano fuori dal controllo. L'albero si costruisce con un indice temporaneo: l'indice vero
 * (lo staging dello sviluppatore) non cambia.
 *
 * Con un esperimento attivo (`ESPERIMENTO`) che sta in un'altra repo git (`ESPERIMENTI_DIR` fuori
 * dall'engine), la fotografia copre anche quella repo: lì stanno `rami/` e `lineage/`. Un esperimento
 * fuori da git, o in una cartella ignorata, non si può verificare: errore.
 */

type Ambiente = Record<string, string | undefined>

export type Istantanea = {
  /** Albero della repo dell'engine. */
  albero: string
  /** Albero della repo degli esperimenti, se l'esperimento attivo sta in un'altra repo. */
  esperimenti?: string
}

export const ESCLUSI = ['.ciclo']

export type EsitoIntegrita = {
  /** Percorsi (relativi alla radice della repo) cambiati fuori da `.ciclo/` e rimessi a posto. */
  integrita: string[]
  ripristinati: string[]
  rimossi: string[]
}

function git(cwd: string, args: string[], env?: Record<string, string>): string {
  return execFileSync('git', args, {
    cwd, env: { ...process.env, ...env }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 64 * 1024 * 1024,
  })
}

function radice(cwd: string): string {
  return git(cwd, ['rev-parse', '--show-toplevel']).trim()
}

function pathspec(esclusi: string[]): string[] {
  return ['--', '.', ...esclusi.map((e) => `:(exclude)${e}`)]
}

/**
 * Gli esclusi che git non ignora già. Un percorso ignorato resta fuori dall'albero da solo, e nominarlo
 * nel pathspec di `git add` (anche come `:(exclude)`) fa fallire il comando: nella repo vera `.ciclo/`
 * è ignorata ed esiste già quando si scatta la fotografia.
 */
function daEscludere(root: string, esclusi: string[]): string[] {
  return esclusi.filter((e) => {
    try {
      git(root, ['check-ignore', '-q', '--no-index', e])
      return false
    } catch {
      return true
    }
  })
}

/** Albero git del working tree attuale (file tracciati e non tracciati non ignorati, esclusi gli `esclusi`). */
function albero(root: string, tutti: string[]): string {
  const esclusi = daEscludere(root, tutti)
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'integrita-'))
  try {
    const indice = path.join(tmp, 'index')
    // Copia dell'indice vero: la cache degli stat evita di rileggere ogni file.
    const vero = path.resolve(root, git(root, ['rev-parse', '--git-path', 'index']).trim())
    if (fs.existsSync(vero)) fs.copyFileSync(vero, indice)
    const env = { GIT_INDEX_FILE: indice }
    git(root, ['add', '-A', ...pathspec(esclusi)], env)
    return git(root, ['write-tree'], env).trim()
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}

/**
 * La repo git in cui sta la cartella `dir` (o il suo primo antenato esistente). Lancia se non è in
 * una repo o se è ignorata da git: lì la verifica d'integrità non vedrebbe nulla.
 */
export function repoDi(dir: string): string {
  let esistente = path.resolve(dir)
  while (!fs.existsSync(esistente) && path.dirname(esistente) !== esistente) esistente = path.dirname(esistente)
  let root: string
  try {
    root = radice(esistente)
  } catch {
    throw new Error(
      `${dir} non sta in una repo git: fai git init nella cartella degli esperimenti (ESPERIMENTI_DIR). ` +
      `Serve alla verifica d'integrità del digest e a conservarne la storia.`,
    )
  }
  try {
    git(root, ['check-ignore', '-q', '--no-index', path.resolve(dir)])
  } catch {
    return root // check-ignore esce con 1 se il percorso non è ignorato
  }
  throw new Error(`${dir} è ignorata da git: un esperimento deve stare in una cartella che git vede.`)
}

/** La repo dell'esperimento attivo, se è diversa da quella dell'engine (`root`). */
function repoEsperimenti(root: string, env: Ambiente): string | null {
  const e = esperimentoAttivo(env)
  if (!e) return null
  const r = repoDi(e.radice)
  return path.resolve(r) === path.resolve(root) ? null : r
}

/** Fotografia del working tree di `cwd` (la sua repo git) e, se serve, della repo degli esperimenti. */
export function istantanea(cwd: string, esclusi: string[] = ESCLUSI, env: Ambiente = process.env): Istantanea {
  const root = radice(cwd)
  const esp = repoEsperimenti(root, env)
  const out: Istantanea = { albero: albero(root, esclusi) }
  if (esp) out.esperimenti = albero(esp, [])
  return out
}

/**
 * Rimette il working tree com'era nella fotografia `prima`, fuori dagli `esclusi`, e la repo degli
 * esperimenti com'era in `prima.esperimenti`. I percorsi dell'esito sono relativi alla radice
 * dell'engine, assoluti per una repo degli esperimenti che sta fuori.
 */
export function verifica(
  cwd: string, prima: string | Istantanea, esclusi: string[] = ESCLUSI, env: Ambiente = process.env,
): EsitoIntegrita {
  const root = radice(cwd)
  const p: Istantanea = typeof prima === 'string' ? { albero: prima } : prima
  const esp = repoEsperimenti(root, env)
  if (esp && !p.esperimenti) {
    throw new Error(`Manca la fotografia della repo degli esperimenti (${esp}): verifica <albero> <albero-esperimenti>.`)
  }
  const esito = ripristina(root, p.albero, esclusi, root)
  if (esp && p.esperimenti) {
    const altro = ripristina(esp, p.esperimenti, [], root)
    esito.integrita.push(...altro.integrita)
    esito.ripristinati.push(...altro.ripristinati)
    esito.rimossi.push(...altro.rimossi)
  }
  return esito
}

function ripristina(root: string, prima: string, tutti: string[], base: string): EsitoIntegrita {
  const dopo = albero(root, tutti)
  const esclusi = daEscludere(root, tutti)
  const esito: EsitoIntegrita = { integrita: [], ripristinati: [], rimossi: [] }
  if (dopo === prima) return esito
  // Relativo alla radice dell'engine; assoluto per la repo degli esperimenti, se sta fuori.
  const mostra = (file: string) => {
    const assoluto = path.join(root, file)
    const rel = path.relative(base, assoluto)
    return (rel.startsWith('..') ? assoluto : rel).split(path.sep).join('/')
  }
  const righe = git(root, ['diff-tree', '-r', '--no-renames', '--name-status', '-z', prima, dopo, ...pathspec(esclusi)])
    .split('\0')
  for (let i = 0; i + 1 < righe.length; i += 2) {
    const stato = righe[i]
    const file = righe[i + 1]
    if (!stato || !file) continue
    esito.integrita.push(mostra(file))
    if (stato === 'A') {
      fs.rmSync(path.join(root, file), { force: true })
      esito.rimossi.push(mostra(file))
      // Cartelle rimaste vuote dopo la rimozione.
      for (let d = path.dirname(path.join(root, file)); d.startsWith(root + path.sep); d = path.dirname(d)) {
        try { fs.rmdirSync(d) } catch { break }
      }
    } else {
      // M, D, T: il contenuto della fotografia torna nel working tree (l'indice non cambia).
      git(root, ['restore', `--source=${prima}`, '--worktree', '--', `:(literal)${file}`])
      esito.ripristinati.push(mostra(file))
    }
  }
  return esito
}
