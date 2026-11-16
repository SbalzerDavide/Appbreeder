import { test, expect } from '@playwright/test'
import { RAMO, registra } from './registra'

test('senza invito si finisce sulla pagina invito', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveURL(/\/invito/)
  // getByText(/invito/i) matcherebbe sia l'h1 sia il paragrafo (strict mode):
  // si punta all'intestazione, che esprime lo stesso intento.
  await expect(page.getByRole('heading', { name: /invito/i })).toBeVisible()
})

test('gli asset pubblici del kernel si servono anche senza sessione', async ({ request }) => {
  for (const percorso of ['/kernel/cliente.js', '/kernel/font.css']) {
    const res = await request.get(percorso, { maxRedirects: 0 })
    expect(res.status(), percorso).toBe(200)
  }
})

test('un cookie di sessione inventato non apre un ramo', async ({ context, page }) => {
  await context.addCookies([{
    name: 'exp_sid',
    value: 'inventato',
    domain: 'localhost',
    path: '/',
  }])
  await page.goto(`/b/${RAMO}`)
  await expect(page).toHaveURL(/\/invito/)
})

test('registrazione con invito porta al seme (ramo unico)', async ({ page }) => {
  await registra(page, 'ada', { sesso: 'F', eta: '25-34', formazione: 'laurea triennale', professione: 'studente' })

  await expect(page).toHaveURL(new RegExp(`/b/${RAMO}$`))
  await expect(page.getByTestId('esempio-campo')).toBeVisible()
  await expect(page.getByTestId('esempio-invia')).toBeVisible()
  await expect(page.getByTestId('esempio-contatore')).toBeVisible()
})

test('il nickname della sonda dell\'health check non si può registrare', async ({ page }) => {
  await page.goto('/?invite=e2e-invito')
  await expect(page).toHaveURL(/\/register/)
  await page.getByLabel('Nickname').fill('hc_probe')
  await page.getByLabel('PIN').fill('1234')
  await page.getByLabel('Sesso').selectOption('altro')
  await page.getByLabel('Età').selectOption('35-44')
  await page.getByLabel('Formazione').selectOption('altro')
  await page.getByLabel('Professione').selectOption('altro')
  await page.getByLabel(/acconsento/i).check()
  await page.getByRole('button', { name: /entra/i }).click()
  await expect(page).toHaveURL(/\/register\?err=/)
  await expect(page.getByText('Nickname non disponibile, scegline un altro.')).toBeVisible()
})
