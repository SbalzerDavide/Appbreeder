import fs from 'node:fs'
import path from 'node:path'
import { chromium } from '@playwright/test'
import { SONDA } from './sonda'
import { ambienteBrowser } from './ambiente'

/**
 * `infrastruttura: true` quando il controllo non è riuscito a girare (server giù, browser
 * assente, invito o login della sonda rifiutati): non dice nulla della proposta.
 */
export type EsitoSalute = { ok: true } | { ok: false; motivo: string; infrastruttura?: boolean }

export type OpzioniSalute = {
  /** Origine del server dell'app, es. `http://localhost:3000`. */
  base: string
  id: string
  /** Dove salvare lo screenshot full page (solo se la salute è ok). */
  screenshot: string
  /** Codice d'invito (`INVITE_CODE` del server). */
  invito: string
  /** PIN della sonda. */
  pin: string
}

const ATTESA_TELEMETRIA_MS = 20_000
const ATTESA_NAVIGAZIONE_MS = 30_000

function primaRiga(e: unknown): string {
  return e instanceof Error ? e.message.split('\n')[0] : String(e)
}

/**
 * Health check del ramo in un browser vero: la sonda `hc_probe` entra con invito e PIN, apre
 * `/b/<id>`, aspetta il load; fallisce su un `pageerror`, su uno stato HTTP non 2xx o se nessuna
 * POST a `/api/telemetry` riceve una risposta 2xx entro 20 s da un click sul body (il cliente del
 * kernel invia la coda ogni 5 s). Se tutto va, salva lo screenshot full page. Non lancia mai.
 */
export async function controllaSalute(opz: OpzioniSalute): Promise<EsitoSalute> {
  const base = opz.base.replace(/\/+$/, '')
  const infra = (motivo: string): EsitoSalute => ({ ok: false, motivo, infrastruttura: true })
  // Fino all'ingresso nel ramo ogni errore è dell'infrastruttura; dopo, solo quelli di rete.
  let fase: 'ingresso' | 'ramo' = 'ingresso'
  let browser: Awaited<ReturnType<typeof chromium.launch>> | null = null
  try {
    // Il seme proposto gira in questo browser: niente segreti nel suo ambiente (vedi ambiente.ts).
    browser = await chromium.launch({ env: ambienteBrowser(process.env) })
    const contesto = await browser.newContext({ viewport: { width: 1280, height: 800 } })
    const page = await contesto.newPage()
    page.setDefaultTimeout(ATTESA_NAVIGAZIONE_MS)
    const errori: string[] = []
    page.on('pageerror', (e) => errori.push(e.message))

    // Ingresso della sonda: l'invito imposta il cookie, poi il login con nickname e PIN.
    await page.goto(`${base}/?invite=${encodeURIComponent(opz.invito)}`)
    await page.goto(`${base}/login`)
    if (new URL(page.url()).pathname !== '/login') {
      return infra(`login della sonda impossibile: /login porta a ${new URL(page.url()).pathname} (invito rifiutato?)`)
    }
    await page.fill('input[name="nickname"]', SONDA)
    await page.fill('input[name="pin"]', opz.pin)
    await page.click('button[type="submit"]')
    await page.waitForURL((u) => u.pathname !== '/login' || u.searchParams.has('err'))
    if (new URL(page.url()).pathname === '/login') {
      return infra('login della sonda fallito: nickname o PIN rifiutati')
    }

    // Dopo il login la home rimanda da sola al ramo (o alla lobby) con una navigazione del cliente:
    // si aspetta che finisca, altrimenti può sostituire la goto qui sotto, che resta senza risposta.
    await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {})

    // Da qui in poi conta solo il ramo: gli errori delle pagine del kernel non sono della proposta.
    fase = 'ramo'
    errori.length = 0
    const atteso = `/b/${opz.id}`
    const vai = () => page.goto(`${base}/b/${encodeURIComponent(opz.id)}`, { waitUntil: 'load' })
    let risposta = await vai()
    if (!risposta) {
      // Una navigazione ancora in corso ha preso il posto di questa: si riprova una volta.
      await page.waitForLoadState('load').catch(() => {})
      errori.length = 0
      risposta = await vai()
    }
    // Senza risposta il controllo non ha visto la pagina: non dice nulla della proposta.
    if (!risposta) return infra(`${atteso} senza risposta (due tentativi)`)
    // Redirect del server (ramo non servito) ≠ navigazione decisa da uno script della proposta.
    const servito = new URL(risposta.url()).pathname
    if (servito !== atteso) return infra(`${atteso} reindirizza a ${servito}: ramo non servito`)
    if (!risposta.ok()) return { ok: false, motivo: `${atteso} risponde ${risposta.status()}` }
    const percorso = new URL(page.url()).pathname
    if (percorso !== atteso) return { ok: false, motivo: `la pagina del ramo naviga via, verso ${percorso}` }
    if (errori.length) return { ok: false, motivo: `pageerror: ${errori[0]}` }

    // Click sintetico sul body stesso (non sui figli): basta al cliente per registrare un
    // evento, senza premere bottoni del seme e scrivere dati a nome della sonda. Conta la
    // risposta, non la sola partenza: un 4xx/5xx vuol dire telemetria persa.
    const telemetria = page
      .waitForResponse(
        (r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/telemetry',
        { timeout: ATTESA_TELEMETRIA_MS }
      )
      .then((r) => r.status(), () => null)
    await page.locator('body').dispatchEvent('click')
    const stato = await telemetria
    if (errori.length) return { ok: false, motivo: `pageerror: ${errori[0]}` }
    if (stato === null) {
      return { ok: false, motivo: `nessuna risposta a una POST su /api/telemetry entro ${ATTESA_TELEMETRIA_MS / 1000} s dal click: il cliente del kernel non gira` }
    }
    if (stato < 200 || stato > 299) return { ok: false, motivo: `telemetria non accettata: ${stato}` }

    await page.evaluate(() => document.fonts.ready.then(() => undefined))
    fs.mkdirSync(path.dirname(opz.screenshot), { recursive: true })
    await page.screenshot({ path: opz.screenshot, fullPage: true })
    return { ok: true }
  } catch (e) {
    const motivo = `health check interrotto: ${primaRiga(e)}`
    if (fase === 'ingresso' || /net::ERR_|ECONNREFUSED|ECONNRESET/.test(motivo)) return infra(motivo)
    return { ok: false, motivo }
  } finally {
    await browser?.close().catch(() => {})
  }
}
