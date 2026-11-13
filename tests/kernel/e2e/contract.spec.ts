import { test, expect, type Page } from '@playwright/test'
import { registra } from './registra'

// Contratto bloccante: ciò che il gate notturno del Piano 2 verificherà a ogni generazione.

// Con 2+ rami vivi la home instrada verso /lobby: il contratto deve sopravvivere
// alla nascita di nuovi rami, quindi dalla lobby si entra nel primo ramo disponibile.
async function enterAliveBranch(page: Page) {
  await page.waitForURL(/\/(b\/[a-z0-9-]+|lobby)$/)
  if (new URL(page.url()).pathname === '/lobby') {
    await page.locator('a[href^="/b/"]').first().click()
  }
  await expect(page).toHaveURL(/\/b\/[a-z0-9-]+$/)
}

test('health risponde ok', async ({ request }) => {
  const res = await request.get('/api/health')
  expect(res.ok()).toBeTruthy()
  expect(await res.json()).toEqual({ ok: true })
})

test('il ramo vivo risponde e carica', async ({ page }) => {
  // registrazione minima per ottenere una sessione + ingresso in un ramo vivo
  await registra(page, 'contract')
  await enterAliveBranch(page)
  await expect(page.getByTestId('esempio-campo')).toBeVisible()
  await expect(page.getByTestId('esempio-lista')).toBeAttached()
})

test('la telemetria è iniettata (beacon presente nel documento)', async ({ page }) => {
  // lo script del kernel deve essere iniettato: verifichiamo che i click producano una richiesta a /api/telemetry
  await registra(page, 'beacon', { sesso: 'F', eta: '45-54', formazione: 'diploma', professione: 'istruzione' })
  await enterAliveBranch(page)

  // Attendiamo la risposta del server al beacon di telemetria: attivarne l'invio
  // mentre la pagina è ancora montata (non su navigazione) rende deterministica la
  // cattura della risposta. Il cliente fa flush automatico al raggiungere 20 eventi
  // in coda, quindi produciamo abbastanza click da superare la soglia.
  const resPromise = page.waitForResponse(
    (res) => res.url().includes('/api/telemetry') && res.request().method() === 'POST'
  )
  for (let i = 0; i < 20; i++) await page.getByTestId('esempio-campo').click()
  const res = await resPromise

  // Il corpo del beacon viaggia come Blob di navigator.sendBeacon e non è ispezionabile
  // lato Playwright, ma il contratto verificabile è la risposta del server: 204 =
  // sequenza di eventi accettata e ingestita in silenzio. Asserzione reale, non vacua.
  expect(res.status()).toBe(204)
})
