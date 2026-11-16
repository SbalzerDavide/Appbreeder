import fs from 'node:fs'
import path from 'node:path'
import { createSdkMcpServer, query, tool, type HookCallback } from '@anthropic-ai/claude-agent-sdk'
import { z } from 'zod/v4'
import { caricaLibrerie, FILE_LIBRERIE_PREDEFINITO } from '../kernel/semi/librerie'
import { validaSeme } from '../kernel/semi/validatore'
import { NOME_SEGRETO, type EseguiAgente } from './notte'

/**
 * L'agente del digest via Claude Agent SDK, per l'esecutore cloud. Legge dati scritti dagli
 * utenti (rischio di prompt injection), quindi lavora con il minimo: niente shell né web, lettura
 * dei file del progetto (mai `.git/` né `.env*`), scrittura solo in `.ciclo/`, uno strumento
 * in-process `valida_seme` (solo su file in `.ciclo/`), un ambiente ridotto a un elenco ammesso di
 * variabili, e un tetto a turni e spesa. Le stesse regole valgono due volte: hook PreToolUse (gira
 * per ogni chiamata) e `canUseTool` (per quelle che chiedono permesso).
 */

export const STRUMENTO_VALIDA = 'mcp__ciclo__valida_seme'
const STRUMENTI = ['Read', 'Glob', 'Grep', 'Write', 'Edit']
const VIETATI = ['Bash', 'WebFetch', 'WebSearch', 'Task', 'NotebookEdit']
/** Strumento interno del CLI con cui l'agente consegna la risposta di `outputFormat`. */
export const STRUMENTO_RISPOSTA = 'StructuredOutput'
/** Variabili che il sottoprocesso dell'agente riceve (tutte le altre restano fuori). */
const AMMESSE = [/^PATH$/, /^HOME$/, /^TMPDIR$/, /^TMP$/, /^TEMP$/, /^LANG$/, /^LC_/, /^NODE_/, /^ANTHROPIC_API_KEY$/, /^ANTHROPIC_BASE_URL$/, /^CLAUDE_/]
export const MAX_TURNI = 60
export const BUDGET_USD_PREDEFINITO = 5

function dentro(base: string, file: string): boolean {
  const rel = path.relative(base, file)
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
}

/** Un file dentro `<cwd>/.ciclo/` (non la cartella stessa). */
function inCiclo(cwd: string, file: string): boolean {
  const ciclo = path.join(cwd, '.ciclo')
  return file !== ciclo && dentro(ciclo, file)
}

/**
 * Un percorso con un segmento `.git` (la cartella di git, con le credenziali del checkout), senza
 * badare alle maiuscole: su macOS `.GIT/config` è lo stesso file.
 */
function inGit(cwd: string, file: string): boolean {
  return path.relative(cwd, file).split(/[\\/]/).some((seg) => seg.toLowerCase() === '.git')
}

/** Un segmento di percorso (o un'alternativa di `{a,b}` in uno schema) che è `.git` o un `.env*`. */
function segmentoSegreto(seg: string): boolean {
  const s = seg.toLowerCase()
  return s === '.git' || s.startsWith('.env')
}

/** Le regole degli strumenti: lettura nel progetto (mai `.env*`), scrittura solo in `.ciclo/`. */
export function permesso(cwd: string, nome: string, input: Record<string, unknown>): { ok: true } | { ok: false; motivo: string } {
  const no = (motivo: string) => ({ ok: false as const, motivo })
  const percorso = (v: unknown) => (typeof v === 'string' && v !== '' ? path.resolve(cwd, v) : null)
  const segreto = (f: string) => /^\.env/i.test(path.basename(f)) || inGit(cwd, f)
  // Il CLI espande `~` e `~/...` nella home: per `path.resolve` sarebbero dentro il progetto.
  for (const campo of ['path', 'file_path', 'pattern'] as const) {
    if (campo === 'pattern' && nome !== 'Glob') continue // il `pattern` di Grep è il testo cercato
    const v = input[campo]
    if (typeof v === 'string' && v.trimStart().startsWith('~')) return no('Niente percorsi con ~: usa percorsi dentro il progetto.')
  }
  switch (nome) {
    case STRUMENTO_RISPOSTA:
      return { ok: true }
    case STRUMENTO_VALIDA: {
      const f = percorso(input.path)
      if (!f || !inCiclo(cwd, f)) return no('valida_seme accetta solo file dentro .ciclo/.')
      return { ok: true }
    }
    case 'Read': {
      const f = percorso(input.file_path)
      if (!f || !dentro(cwd, f)) return no('Puoi leggere solo file dentro il progetto.')
      if (segreto(f)) return no('I file .env e la cartella .git non si leggono.')
      return { ok: true }
    }
    case 'Glob':
    case 'Grep': {
      const f = input.path === undefined ? cwd : percorso(input.path)
      if (!f || !dentro(cwd, f)) return no('Puoi cercare solo dentro il progetto.')
      if (segreto(f)) return no('I file .env e la cartella .git non si leggono.')
      // Il CLI lancia `rg --hidden --glob '!.git' ... --glob <glob>` e in ripgrep vince l'ultimo glob:
      // qualunque `glob` («*», «{.gi?,.gi?/**}», ...) può riaprire .git e i file ignorati come .env.
      // Niente `glob`, la ricerca si restringe con `path`. (`type` non scavalca le esclusioni.)
      if (nome === 'Grep' && input.glob !== undefined) {
        return no('Con Grep non usare il parametro glob: restringi la ricerca con path.')
      }
      // Grep non ha file_path; se arriva, vale come path (difesa in profondità).
      if (nome === 'Grep' && input.file_path !== undefined) {
        const g = percorso(input.file_path)
        if (!g || !dentro(cwd, g)) return no('Puoi cercare solo dentro il progetto.')
        if (segreto(g)) return no('I file .env e la cartella .git non si leggono.')
      }
      if (nome === 'Glob') {
        // Glob elenca solo nomi: lo schema resta nel progetto (assoluto dentro cwd, mai `..`) e
        // nessun suo segmento, né alternativa di `{a,b}`, è `.git` o un `.env*`.
        const schema = input.pattern
        if (typeof schema !== 'string' || schema === '') return no('Glob vuole uno schema.')
        const segmenti = schema.split(/[\\/{},]/)
        if (segmenti.includes('..')) return no('Glob non risale con «..»: resta dentro il progetto.')
        if (path.isAbsolute(schema) && !dentro(cwd, path.resolve(schema))) return no('Puoi cercare solo dentro il progetto.')
        if (segmenti.some(segmentoSegreto)) return no('Glob non cerca dentro .git né i file .env.')
      }
      return { ok: true }
    }
    case 'Write':
    case 'Edit': {
      const f = percorso(input.file_path)
      if (!f || !inCiclo(cwd, f)) {
        return no('Puoi scrivere solo dentro .ciclo/ (LAVORO_DIR).')
      }
      return { ok: true }
    }
    default:
      return no(`Strumento non disponibile in questo ambiente: ${nome}.`)
  }
}

/**
 * L'ambiente del sottoprocesso: solo le variabili dell'elenco ammesso, e tra queste nessun nome da
 * segreto, salvo `ANTHROPIC_API_KEY` che serve al sottoprocesso.
 */
export function ambienteAgente(env: Record<string, string | undefined>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(env)) {
    if (v === undefined || !AMMESSE.some((re) => re.test(k))) continue
    if (k !== 'ANTHROPIC_API_KEY' && NOME_SEGRETO.test(k)) continue
    out[k] = v
  }
  out.CLAUDE_AGENT_SDK_CLIENT_APP = 'experiment-loop/ciclo-notturno'
  return out
}

/** Stesso testo di `npm run valida-seme`, per un file dentro `<cwd>/.ciclo/`. */
export function esitoValidaSeme(cwd: string, file: string): { testo: string; errore: boolean } {
  const f = path.resolve(cwd, file)
  if (!inCiclo(cwd, f) || inGit(cwd, f)) return { testo: `ERRORE: ${file} non è dentro .ciclo/: valida solo i file che hai scritto.`, errore: true }
  if (!fs.existsSync(f) || !fs.statSync(f).isFile()) return { testo: `ERRORE: file non trovato: ${file}.`, errore: true }
  const { errori, avvisi, dichiarazione } = validaSeme(fs.readFileSync(f, 'utf8'), caricaLibrerie(path.join(cwd, FILE_LIBRERIE_PREDEFINITO)))
  const righe = [`Seme: ${path.relative(cwd, f)}${dichiarazione ? ` — «${dichiarazione.nome}»` : ''}`]
  for (const e of errori) righe.push(`ERRORE: ${e}`)
  for (const a of avvisi) righe.push(`AVVISO: ${a}`)
  righe.push('', errori.length
    ? `${errori.length} errori, ${avvisi.length} avvisi: il seme non rispetta il contratto (engine/CONTRATTO-SEME.md). Correggi gli errori e rilancia.`
    : `Nessun errore${avvisi.length ? `, ${avvisi.length} avvisi` : ''}: il seme rispetta il contratto.`)
  return { testo: righe.join('\n'), errore: errori.length > 0 }
}

/** Tetto di spesa di una notte: `CICLO_BUDGET_USD` se è un numero positivo, altrimenti 5 USD. */
export function budgetUsd(v: string | undefined): number {
  const n = Number(v)
  return v !== undefined && v.trim() !== '' && Number.isFinite(n) && n > 0 ? n : BUDGET_USD_PREDEFINITO
}

export const agenteSdk: EseguiAgente = async (prompt, { cwd, modello }) => {
  const schema = JSON.parse(fs.readFileSync(path.join(cwd, 'engine', 'digest-schema.json'), 'utf8'))
  const ciclo = createSdkMcpServer({
    name: 'ciclo',
    tools: [
      tool(
        'valida_seme',
        'Valida un file HTML proposto con il validatore del contratto dei semi (come `npm run valida-seme`). ' +
          'Restituisce le righe ERRORE: e AVVISO:, poi «Nessun errore» se il file è valido. Solo file dentro .ciclo/.',
        { path: z.string().describe('Percorso del file HTML dentro .ciclo/, relativo alla radice del progetto o assoluto.') },
        async ({ path: file }) => {
          const { testo, errore } = esitoValidaSeme(cwd, file)
          return { content: [{ type: 'text', text: testo }], isError: errore }
        },
      ),
    ],
  })
  const controlla: HookCallback = async (input) => {
    if (input.hook_event_name !== 'PreToolUse') return {}
    const p = permesso(cwd, input.tool_name, (input.tool_input ?? {}) as Record<string, unknown>)
    if (p.ok) return {}
    return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: p.motivo } }
  }

  const sessione = query({
    prompt,
    options: {
      cwd,
      model: modello,
      effort: 'high',
      tools: STRUMENTI,
      disallowedTools: VIETATI,
      mcpServers: { ciclo },
      strictMcpConfig: true,
      settingSources: [],
      permissionMode: 'default',
      canUseTool: async (nome, input) => {
        const p = permesso(cwd, nome, input)
        return p.ok ? { behavior: 'allow', updatedInput: input } : { behavior: 'deny', message: p.motivo }
      },
      hooks: { PreToolUse: [{ hooks: [controlla], onFailure: 'block' }] },
      outputFormat: { type: 'json_schema', schema },
      persistSession: false,
      maxTurns: MAX_TURNI,
      maxBudgetUsd: budgetUsd(process.env.CICLO_BUDGET_USD),
      env: ambienteAgente(process.env),
      stderr: (d) => process.stderr.write(d),
    },
  })

  for await (const m of sessione) {
    if (m.type === 'assistant') {
      for (const b of m.message.content) if (b.type === 'tool_use') console.error(`[agente] ${b.name}`)
    } else if (m.type === 'result') {
      console.error(`[agente] ${m.subtype}, ${m.num_turns} turni, costo stimato ${m.total_cost_usd.toFixed(2)} USD`)
      if (m.subtype !== 'success') throw new Error(`agente terminato con ${m.subtype}`)
      // «success» con is_error: il turno è finito su un errore dell'API, il testo è l'errore.
      if (m.is_error) throw new Error(`agente terminato con un errore: ${m.result.slice(0, 500)}`)
      if (m.structured_output !== undefined) return m.structured_output
      try {
        return JSON.parse(m.result)
      } catch {
        throw new Error(`agente senza risposta strutturata: ${m.result.slice(0, 500)}`)
      }
    }
  }
  throw new Error('agente terminato senza risultato')
}
