import { test, expect, type Page } from '@playwright/test'

// Contratto bloccante: ciò che il gate notturno del Piano 2 verificherà a ogni generazione.

// Con 2+ rami vivi la home instrada verso /lobby. Le asserzioni che seguono
// verificano il contratto del seme del ROSSO (seed-button), quindi dalla lobby
// si entra esplicitamente in quel ramo: la lobby mescola le card per utente e
// il primo ramo disponibile potrebbe essere un seme diverso.
async function enterAliveBranch(page: Page) {
  await page.waitForURL(/\/(b\/[a-z]+|lobby)/)
  if (new URL(page.url()).pathname === '/lobby') {
    await page.getByRole('button', { name: /rosso/ }).click()
  }
  await expect(page).toHaveURL(/\/b\/rosso/)
}

test('health risponde ok', async ({ request }) => {
  const res = await request.get('/api/health')
  expect(res.ok()).toBeTruthy()
  expect(await res.json()).toEqual({ ok: true })
})

test('il ramo vivo risponde e carica', async ({ page }) => {
  // registrazione minima per ottenere una sessione + ingresso in un ramo vivo
  await page.goto('/?invite=e2e-invito')
  await page.getByLabel('Nickname').fill('contract' + Date.now())
  await page.getByLabel('PIN').fill('1234')
  await page.getByLabel('Sesso').selectOption('altro')
  await page.getByLabel('Età').selectOption('35-44')
  await page.getByLabel('Formazione').selectOption('altro')
  await page.getByLabel('Professione').selectOption('altro')
  await page.getByLabel(/acconsento/i).check()
  await page.getByRole('button', { name: /entra/i }).click()
  await enterAliveBranch(page)
  await expect(page.getByTestId('seed-button')).toBeVisible()
})

test('la telemetria è iniettata (beacon presente nel documento)', async ({ page }) => {
  // il provider globale deve essere montato: verifichiamo che un click produca una richiesta a /api/telemetry
  await page.goto('/?invite=e2e-invito')
  await page.getByLabel('Nickname').fill('beacon' + Date.now())
  await page.getByLabel('PIN').fill('1234')
  await page.getByLabel('Sesso').selectOption('F')
  await page.getByLabel('Età').selectOption('45-54')
  await page.getByLabel('Formazione').selectOption('diploma')
  await page.getByLabel('Professione').selectOption('istruzione')
  await page.getByLabel(/acconsento/i).check()
  await page.getByRole('button', { name: /entra/i }).click()
  await enterAliveBranch(page)

  // Attendiamo la risposta del server al beacon di telemetria: attivarne l'invio
  // mentre la pagina è ancora montata (non su navigazione) rende deterministica la
  // cattura della risposta. Il provider fa flush automatico al raggiungere 20 eventi
  // in coda, quindi produciamo abbastanza click da superare la soglia.
  const resPromise = page.waitForResponse(
    (res) => res.url().includes('/api/telemetry') && res.request().method() === 'POST'
  )
  for (let i = 0; i < 20; i++) await page.getByTestId('seed-button').click()
  const res = await resPromise

  // Il corpo del beacon viaggia come Blob di navigator.sendBeacon e non è ispezionabile
  // lato Playwright, ma il contratto verificabile è la risposta del server: 204 =
  // sequenza di eventi accettata e ingestita in silenzio. Asserzione reale, non vacua.
  expect(res.status()).toBe(204)
})
