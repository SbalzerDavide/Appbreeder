import fs from 'node:fs'
import path from 'node:path'
import { chromium } from '@playwright/test'
import { SONDA } from './sonda'

export type EsitoSalute = { ok: true } | { ok: false; motivo: string }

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

/**
 * Health check del ramo in un browser vero: la sonda `hc_probe` entra con invito e PIN, apre
 * `/b/<id>`, aspetta il load; fallisce su un `pageerror` o se nessuna POST a `/api/telemetry`
 * parte entro 20 s da un click sul body (il cliente del kernel invia la coda ogni 5 s). Se tutto
 * va, salva lo screenshot full page. Qualunque errore (server giù, browser assente) diventa
 * `{ ok: false, motivo }`.
 */
export async function controllaSalute(opz: OpzioniSalute): Promise<EsitoSalute> {
  const base = opz.base.replace(/\/+$/, '')
  let browser: Awaited<ReturnType<typeof chromium.launch>> | null = null
  try {
    browser = await chromium.launch()
    const contesto = await browser.newContext({ viewport: { width: 1280, height: 800 } })
    const page = await contesto.newPage()
    page.setDefaultTimeout(ATTESA_NAVIGAZIONE_MS)
    const errori: string[] = []
    page.on('pageerror', (e) => errori.push(e.message))

    // Ingresso della sonda: l'invito imposta il cookie, poi il login con nickname e PIN.
    await page.goto(`${base}/?invite=${encodeURIComponent(opz.invito)}`)
    await page.goto(`${base}/login`)
    if (new URL(page.url()).pathname !== '/login') {
      return { ok: false, motivo: `login della sonda impossibile: /login porta a ${new URL(page.url()).pathname} (invito rifiutato?)` }
    }
    await page.fill('input[name="nickname"]', SONDA)
    await page.fill('input[name="pin"]', opz.pin)
    await page.click('button[type="submit"]')
    await page.waitForURL((u) => u.pathname !== '/login' || u.searchParams.has('err'))
    if (new URL(page.url()).pathname === '/login') {
      return { ok: false, motivo: 'login della sonda fallito: nickname o PIN rifiutati' }
    }

    // Da qui in poi conta solo il ramo: gli errori delle pagine del kernel non sono della proposta.
    errori.length = 0
    const risposta = await page.goto(`${base}/b/${encodeURIComponent(opz.id)}`, { waitUntil: 'load' })
    const percorso = new URL(page.url()).pathname
    if (percorso !== `/b/${opz.id}`) {
      return { ok: false, motivo: `/b/${opz.id} reindirizza a ${percorso}: ramo non servito` }
    }
    if (!risposta || !risposta.ok()) {
      return { ok: false, motivo: `/b/${opz.id} risponde ${risposta ? risposta.status() : 'senza risposta'}` }
    }
    if (errori.length) return { ok: false, motivo: `pageerror: ${errori[0]}` }

    // Click sintetico sul body stesso (non sui figli): basta al cliente per registrare un
    // evento, senza premere bottoni del seme e scrivere dati a nome della sonda.
    const telemetria = page
      .waitForRequest(
        (r) => r.method() === 'POST' && new URL(r.url()).pathname === '/api/telemetry',
        { timeout: ATTESA_TELEMETRIA_MS }
      )
      .then(() => true, () => false)
    await page.locator('body').dispatchEvent('click')
    const inviata = await telemetria
    if (errori.length) return { ok: false, motivo: `pageerror: ${errori[0]}` }
    if (!inviata) {
      return { ok: false, motivo: `nessuna POST a /api/telemetry entro ${ATTESA_TELEMETRIA_MS / 1000} s dal click: il cliente del kernel non gira` }
    }

    await page.evaluate(() => document.fonts.ready.then(() => undefined))
    fs.mkdirSync(path.dirname(opz.screenshot), { recursive: true })
    await page.screenshot({ path: opz.screenshot, fullPage: true })
    return { ok: true }
  } catch (e) {
    return { ok: false, motivo: `health check interrotto: ${e instanceof Error ? e.message.split('\n')[0] : String(e)}` }
  } finally {
    await browser?.close().catch(() => {})
  }
}
