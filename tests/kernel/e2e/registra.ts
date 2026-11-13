import { expect, type Page } from '@playwright/test'
import { createClient } from '@libsql/client'

// Il seme di esempio piantato da global-setup.ts: unico ramo vivo, quindi la home ci porta dritti.
export const RAMO = 'rosso'
export const E2E_DB = 'file:./.test-tmp/e2e-kernel.db'

export type Profilo = { sesso: string; eta: string; formazione: string; professione: string }

const PREDEFINITO: Profilo = { sesso: 'altro', eta: '35-44', formazione: 'altro', professione: 'altro' }

/** Nickname unico anche tra worker paralleli (massimo 24 caratteri). */
export function nickname(prefisso: string): string {
  return (prefisso + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)).slice(0, 24)
}

/** Registrazione con invito; si ferma dove porta la home (il ramo, se è l'unico vivo). */
export async function registra(page: Page, prefisso: string, profilo: Profilo = PREDEFINITO): Promise<string> {
  const nick = nickname(prefisso)
  await page.goto('/?invite=e2e-invito')
  await expect(page).toHaveURL(/\/register/)
  await page.getByLabel('Nickname').fill(nick)
  await page.getByLabel('PIN').fill('1234')
  await page.getByLabel('Sesso').selectOption(profilo.sesso)
  await page.getByLabel('Età').selectOption(profilo.eta)
  await page.getByLabel('Formazione').selectOption(profilo.formazione)
  await page.getByLabel('Professione').selectOption(profilo.professione)
  await page.getByLabel(/acconsento/i).check()
  await page.getByRole('button', { name: /entra/i }).click()
  return nick
}

/** Registrazione e ingresso nel ramo del seme di esempio, pronto all'uso. */
export async function registraEdEntra(page: Page, prefisso: string, profilo?: Profilo): Promise<string> {
  const nick = await registra(page, prefisso, profilo)
  await expect(page).toHaveURL(new RegExp(`/b/${RAMO}$`))
  await expect(page.getByTestId('esempio-campo')).toBeVisible()
  return nick
}

/**
 * Lettura dal DB del kernel mentre il server ci scrive: con SQLite in file una lettura può
 * trovare il database bloccato (SQLITE_BUSY). Riprova per qualche secondo prima di arrendersi.
 */
export async function interroga(sql: string, args: (string | number)[] = []) {
  const client = createClient({ url: E2E_DB })
  try {
    for (let tentativo = 0; ; tentativo++) {
      try {
        return (await client.execute({ sql, args })).rows
      } catch (e) {
        if (tentativo >= 50 || !/SQLITE_BUSY|database is locked/.test(String(e))) throw e
        await new Promise((r) => setTimeout(r, 100))
      }
    }
  } finally {
    client.close()
  }
}
