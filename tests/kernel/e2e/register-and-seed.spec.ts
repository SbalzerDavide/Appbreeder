import { test, expect } from '@playwright/test'

test('senza invito si finisce sulla pagina invito', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveURL(/\/invito/)
  // getByText(/invito/i) matcherebbe sia l'h1 sia il paragrafo (strict mode):
  // si punta all'intestazione, che esprime lo stesso intento.
  await expect(page.getByRole('heading', { name: /invito/i })).toBeVisible()
})

test('un cookie di sessione inventato non apre un ramo', async ({ context, page }) => {
  await context.addCookies([{
    name: 'exp_sid',
    value: 'inventato',
    domain: 'localhost',
    path: '/',
  }])
  await page.goto('/b/rosso')
  await expect(page).toHaveURL(/\/invito/)
})

test('registrazione con invito porta alla lobby; la card apre il ramo', async ({ page }) => {
  await page.goto('/?invite=e2e-invito')
  await expect(page).toHaveURL(/\/register/)

  await page.getByLabel('Nickname').fill('ada' + Date.now())
  await page.getByLabel('PIN').fill('1234')
  await page.getByLabel('Sesso').selectOption('F')
  await page.getByLabel('Età').selectOption('25-34')
  await page.getByLabel('Formazione').selectOption('laurea triennale')
  await page.getByLabel('Professione').selectOption('studente')
  await page.getByLabel(/acconsento/i).check()
  await page.getByRole('button', { name: /entra/i }).click()

  // con due rami vivi si atterra sulla lobby: una card per ramo
  await expect(page).toHaveURL(/\/lobby/)
  await expect(page.getByRole('button', { name: /viola/ })).toBeVisible()
  await page.getByRole('button', { name: /rosso/ }).click()
  await expect(page).toHaveURL(/\/b\/rosso/)
})
