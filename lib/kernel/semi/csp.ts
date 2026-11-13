import type { Libreria } from './librerie'

// Un valore che contiene spazi, ';', ',', virgolette o jolly potrebbe aggiungere direttive o sorgenti.
const SORGENTE_SICURA = /^https:\/\/[^\s;,'"`*]+$/

/**
 * Content-Security-Policy per la pagina di un ramo: applicazione a runtime del contratto del seme.
 * Script e stili solo inline, da 'self' (kernel) o dagli URL esatti delle librerie ammesse;
 * rete solo verso 'self'; nessun frame, nessun plugin, nessun eval.
 *
 * `blob:` in script-src serve agli AudioWorklet di Tone.js (moduli creati da Blob): non aggiunge
 * capacità rispetto a 'unsafe-inline', perché un blob è codice scritto dalla pagina stessa.
 */
export function costruisciCsp(librerie: Libreria[]): string {
  for (const l of librerie) {
    if (!SORGENTE_SICURA.test(l.url)) throw new Error(`URL di libreria non utilizzabile in una CSP: ${JSON.stringify(l.url)}`)
  }
  const script = librerie.filter((l) => l.tipo === 'script' || l.tipo === 'module').map((l) => l.url)
  const stili = librerie.filter((l) => l.tipo === 'style').map((l) => l.url)
  return [
    "default-src 'none'",
    ["script-src 'self' 'unsafe-inline'", ...script, 'blob:'].join(' '),
    ["style-src 'self' 'unsafe-inline'", ...stili].join(' '),
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "media-src 'self' data: blob:",
    "worker-src 'self' blob:",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'self'",
  ].join('; ')
}
