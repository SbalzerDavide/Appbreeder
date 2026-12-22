// Percorsi in uso per la skill simula-giorni: quelli dell'esperimento attivo (ESPERIMENTO nel .env)
// o quelli di sempre. Unica fonte: `npm run esperimento -- attivo` (lib/ciclo/esperimenti.ts).
import { execFileSync } from 'node:child_process'
import path from 'node:path'

/** { esperimento, radice, db, rami, lineage, sim, lavoro, segmentiFork }; esce con 1 se fallisce. */
export function percorsiAttivi(PROJ) {
  try {
    const out = execFileSync(path.join(PROJ, 'node_modules/.bin/tsx'),
      ['--env-file-if-exists=.env', 'scripts/esperimento.ts', 'attivo'],
      { cwd: PROJ, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    return JSON.parse(out)
  } catch (e) {
    console.error('npm run esperimento -- attivo fallito: ' + (e.stderr || e.message || e).toString().trim())
    process.exit(1)
  }
}
