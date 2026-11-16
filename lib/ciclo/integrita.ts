import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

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
 */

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

/** Albero git del working tree attuale (file tracciati e non tracciati non ignorati, esclusi gli `esclusi`). */
function albero(root: string, esclusi: string[]): string {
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

/** Fotografia del working tree di `cwd` (la sua repo git): l'hash dell'albero. */
export function istantanea(cwd: string, esclusi: string[] = ESCLUSI): { albero: string } {
  return { albero: albero(radice(cwd), esclusi) }
}

/** Rimette il working tree com'era nella fotografia `prima`, fuori dagli `esclusi`. */
export function verifica(cwd: string, prima: string, esclusi: string[] = ESCLUSI): EsitoIntegrita {
  const root = radice(cwd)
  const dopo = albero(root, esclusi)
  const esito: EsitoIntegrita = { integrita: [], ripristinati: [], rimossi: [] }
  if (dopo === prima) return esito
  const righe = git(root, ['diff-tree', '-r', '--no-renames', '--name-status', '-z', prima, dopo, ...pathspec(esclusi)])
    .split('\0')
  for (let i = 0; i + 1 < righe.length; i += 2) {
    const stato = righe[i]
    const file = righe[i + 1]
    if (!stato || !file) continue
    esito.integrita.push(file)
    if (stato === 'A') {
      fs.rmSync(path.join(root, file), { force: true })
      esito.rimossi.push(file)
      // Cartelle rimaste vuote dopo la rimozione.
      for (let d = path.dirname(path.join(root, file)); d.startsWith(root + path.sep); d = path.dirname(d)) {
        try { fs.rmdirSync(d) } catch { break }
      }
    } else {
      // M, D, T: il contenuto della fotografia torna nel working tree (l'indice non cambia).
      git(root, ['restore', `--source=${prima}`, '--worktree', '--', `:(literal)${file}`])
      esito.ripristinati.push(file)
    }
  }
  return esito
}
