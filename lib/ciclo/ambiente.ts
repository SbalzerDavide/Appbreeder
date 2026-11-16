/**
 * Ambienti ripuliti per i processi figli dei gate di una proposta. Entrambi eseguono codice scritto
 * dall'agente (che legge testi degli utenti): il seme proposto gira in Chromium durante l'health
 * check, e `npm test` gira con la proposta installata. Nessuno dei due deve vedere i segreti
 * dell'esecutore (DB di produzione, chiave API, PIN della sonda, invito, token).
 */

type Ambiente = Record<string, string | undefined>

/** Nomi di segreto, anche dentro un nome altrimenti ammesso (es. `LC_PASSWORD`, `XDG_TOKEN`). */
const NOME_SEGRETO = /TOKEN|SECRET|KEY|PASSWORD|PIN|TURSO/i

const AMMESSE_BROWSER = [/^PATH$/, /^HOME$/, /^TMPDIR$/, /^LANG$/, /^LC_\w+$/, /^DISPLAY$/, /^XDG_\w+$/]

/**
 * L'ambiente di Chromium nell'health check: solo PATH, HOME, TMPDIR, LANG, LC_*, DISPLAY e XDG_*,
 * e tra queste nessun nome da segreto.
 */
export function ambienteBrowser(env: Ambiente): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(env)) {
    if (v === undefined || !AMMESSE_BROWSER.some((re) => re.test(k)) || NOME_SEGRETO.test(k)) continue
    out[k] = v
  }
  return out
}

const ESCLUSE_TEST = [
  /^TURSO_/, /^ANTHROPIC_/, /^SONDA_PIN$/, /^INVITE_CODE$/, /^SESSION_SECRET$/, /^GITHUB_TOKEN$/,
  /^ADMIN_TOKEN$/, /^CICLO_PUSH_TOKEN$/,
]

/**
 * L'ambiente di `npm test` nel gate: quello del processo senza i segreti dell'esecutore. I test
 * usano DB temporanei propri; senza `TURSO_KERNEL_URL` un test che apre il DB predefinito non può
 * arrivare a quello di produzione.
 */
export function ambienteTest(env: Ambiente): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(env)) {
    if (v === undefined || ESCLUSE_TEST.some((re) => re.test(k))) continue
    out[k] = v
  }
  return out
}
