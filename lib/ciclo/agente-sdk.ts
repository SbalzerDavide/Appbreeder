import fs from 'node:fs'
import path from 'node:path'
import { createSdkMcpServer, query, tool, type HookCallback } from '@anthropic-ai/claude-agent-sdk'
import { z } from 'zod/v4'
import { caricaLibrerie, FILE_LIBRERIE_PREDEFINITO } from '../kernel/semi/librerie'
import { validaSeme } from '../kernel/semi/validatore'
import type { EseguiAgente } from './notte'

/**
 * L'agente del digest via Claude Agent SDK, per l'esecutore cloud. Legge dati scritti dagli
 * utenti (rischio di prompt injection), quindi lavora con il minimo: niente shell né web, lettura
 * dei file del progetto, scrittura solo in `.ciclo/`, uno strumento in-process `valida_seme`, e un
 * ambiente senza i segreti del kernel. Le stesse regole valgono due volte: hook PreToolUse (gira
 * per ogni chiamata) e `canUseTool` (per quelle che chiedono permesso).
 */

export const STRUMENTO_VALIDA = 'mcp__ciclo__valida_seme'
const STRUMENTI = ['Read', 'Glob', 'Grep', 'Write', 'Edit']
const VIETATI = ['Bash', 'WebFetch', 'WebSearch', 'Task', 'NotebookEdit']
/** Variabili che il sottoprocesso dell'agente non riceve. */
const SEGRETI = [/^TURSO_/, /^SESSION_SECRET$/, /^INVITE_CODE$/, /^SONDA_PIN$/, /^GITHUB_TOKEN$/, /^GH_TOKEN$/, /^ACTIONS_/]

function dentro(base: string, file: string): boolean {
  const rel = path.relative(base, file)
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
}

/** Le regole degli strumenti: lettura nel progetto (mai `.env*`), scrittura solo in `.ciclo/`. */
export function permesso(cwd: string, nome: string, input: Record<string, unknown>): { ok: true } | { ok: false; motivo: string } {
  const no = (motivo: string) => ({ ok: false as const, motivo })
  const percorso = (v: unknown) => (typeof v === 'string' && v !== '' ? path.resolve(cwd, v) : null)
  const segreto = (f: string) => /^\.env/.test(path.basename(f))
  switch (nome) {
    case STRUMENTO_VALIDA:
      return { ok: true }
    case 'Read': {
      const f = percorso(input.file_path)
      if (!f || !dentro(cwd, f)) return no('Puoi leggere solo file dentro il progetto.')
      if (segreto(f)) return no('I file .env non si leggono.')
      return { ok: true }
    }
    case 'Glob':
    case 'Grep': {
      const f = input.path === undefined ? cwd : percorso(input.path)
      if (!f || !dentro(cwd, f)) return no('Puoi cercare solo dentro il progetto.')
      if (segreto(f)) return no('I file .env non si leggono.')
      return { ok: true }
    }
    case 'Write':
    case 'Edit': {
      const f = percorso(input.file_path)
      if (!f || !dentro(path.join(cwd, '.ciclo'), f) || f === path.join(cwd, '.ciclo')) {
        return no('Puoi scrivere solo dentro .ciclo/ (LAVORO_DIR).')
      }
      return { ok: true }
    }
    default:
      return no(`Strumento non disponibile in questo ambiente: ${nome}.`)
  }
}

/** `env` senza i segreti del kernel (resta la chiave dell'API, che serve al sottoprocesso). */
export function ambienteAgente(env: Record<string, string | undefined>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(env)) {
    if (v !== undefined && !SEGRETI.some((re) => re.test(k))) out[k] = v
  }
  out.CLAUDE_AGENT_SDK_CLIENT_APP = 'experiment-loop/ciclo-notturno'
  return out
}

/** Stesso testo di `npm run valida-seme`, per un file dentro `cwd`. */
export function esitoValidaSeme(cwd: string, file: string): { testo: string; errore: boolean } {
  const f = path.resolve(cwd, file)
  if (!dentro(cwd, f)) return { testo: `ERRORE: ${file} è fuori dal progetto.`, errore: true }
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

export const agenteSdk: EseguiAgente = async (prompt, { cwd, modello }) => {
  const schema = JSON.parse(fs.readFileSync(path.join(cwd, 'engine', 'digest-schema.json'), 'utf8'))
  const ciclo = createSdkMcpServer({
    name: 'ciclo',
    tools: [
      tool(
        'valida_seme',
        'Valida un file HTML proposto con il validatore del contratto dei semi (come `npm run valida-seme`). ' +
          'Restituisce le righe ERRORE: e AVVISO:, poi «Nessun errore» se il file è valido.',
        { path: z.string().describe('Percorso del file HTML, relativo alla radice del progetto o assoluto.') },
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
