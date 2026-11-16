import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

// Lo schema della risposta del digest vive in engine/digest-schema.json (lo usa l'esecutore
// cloud); lo script Workflow della skill locale non può importare file e ne tiene una copia
// letterale: qui si verifica che le due copie coincidano.

const radice = path.resolve(__dirname, '..', '..')

function letteraleDelWorkflow(): unknown {
  const testo = fs.readFileSync(path.join(radice, '.claude', 'skills', 'simula-giorni', 'workflow.js'), 'utf8')
  const inizio = testo.indexOf('const DIGEST_SCHEMA = {')
  expect(inizio, 'DIGEST_SCHEMA non trovato in workflow.js').toBeGreaterThanOrEqual(0)
  // Dalla prima graffa fino a quella che la chiude.
  const da = testo.indexOf('{', inizio)
  let profondita = 0
  let fine = -1
  for (let i = da; i < testo.length; i++) {
    if (testo[i] === '{') profondita++
    else if (testo[i] === '}' && --profondita === 0) { fine = i + 1; break }
  }
  expect(fine).toBeGreaterThan(da)
  return new Function(`return (${testo.slice(da, fine)})`)()
}

describe('DIGEST_SCHEMA', () => {
  it('engine/digest-schema.json e la copia in workflow.js coincidono', () => {
    const json = JSON.parse(fs.readFileSync(path.join(radice, 'engine', 'digest-schema.json'), 'utf8'))
    expect(letteraleDelWorkflow()).toEqual(json)
  })

  it('descrive i campi della risposta di engine/prompt/digest.md', () => {
    const json = JSON.parse(fs.readFileSync(path.join(radice, 'engine', 'digest-schema.json'), 'utf8'))
    expect(json.required).toEqual(['day', 'rami', 'riepilogo'])
    expect(json.properties.rami.items.required).toEqual(['id', 'sopraSoglia', 'proposta', 'forkRichiesto', 'motivazioneFork', 'segmento'])
    const prompt = fs.readFileSync(path.join(radice, 'engine', 'prompt', 'digest.md'), 'utf8')
    for (const campo of json.properties.rami.items.required) expect(prompt).toContain(`"${campo}"`)
  })
})
