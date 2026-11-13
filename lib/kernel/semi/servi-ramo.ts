import fs from 'node:fs/promises'
import path from 'node:path'
import { dirRami, idValido } from './percorsi'

/**
 * Inietta il cliente del kernel nell'HTML del seme: dopo `<head>`, altrimenti prima del primo
 * `<script`, altrimenti all'inizio (dopo un eventuale doctype). Lo script del cliente non è
 * defer/async: gira prima degli script del seme.
 */
export function iniettaKernel(html: string, config: { ramo: string; io: string }): string {
  const json = JSON.stringify({ ramo: config.ramo, io: config.io }).replace(/</g, '\\u003c')
  const tag = `<script>window.__ESPERIMENTO=${json}</script><script src="/kernel/cliente.js"></script>`
  const head = /<head(\s[^>]*)?>/i.exec(html)
  if (head) {
    const i = head.index + head[0].length
    return html.slice(0, i) + tag + html.slice(i)
  }
  const script = /<script/i.exec(html)
  if (script) return html.slice(0, script.index) + tag + html.slice(script.index)
  const doctype = /^\s*<!doctype[^>]*>/i.exec(html)
  const i = doctype ? doctype[0].length : 0
  return html.slice(0, i) + tag + html.slice(i)
}

/** Legge `rami/<id>/index.html`; `null` se l'id non è valido o il file manca. Non esce mai da RAMI_DIR. */
export async function leggiSeme(id: string): Promise<string | null> {
  if (!idValido(id)) return null
  try {
    return await fs.readFile(path.join(dirRami(), id, 'index.html'), 'utf8')
  } catch {
    return null
  }
}
