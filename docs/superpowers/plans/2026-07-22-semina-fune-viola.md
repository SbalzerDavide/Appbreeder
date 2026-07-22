# Semina «La fune» sul ramo viola — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Piantare il seme «la fune» su un nuovo ramo `viola` parallelo al `rosso`, con fisica del decadimento testata, innesto nel kernel e test e2e adattati alla lobby a due rami.

**Architecture:** Il seme vive interamente in `app/b/viola/` (page server-rendered `force-dynamic`, server actions, DB di ramo libSQL creato al primo accesso). La fisica (decadimento esponenziale, spinta, confini di mezzanotte) è un modulo puro senza IO, testato con vitest. Il kernel cambia solo in tre punti: genesi per-ramo in `seedGenesis`, una voce colore nella lobby, variabili d'ambiente per il DB del ramo.

**Tech Stack:** Next.js 15 (App Router, server actions), React 19, @libsql/client, vitest, Playwright. Nessuna nuova dipendenza.

**Spec:** `docs/superpowers/specs/2026-07-22-semina-fune-viola-design.md`

## Global Constraints

- **NESSUNA nuova dipendenza npm** (costituzione dell'esperimento).
- **Geni neutri**: nessuna etichetta o testo che dichiari lo scopo del seme; le uniche stringhe sono `aria-label` di accessibilità (`sinistra`, `destra`, `ago`, `striscia dei giorni`).
- Codice, nomi e commenti **in italiano**, nello stile dei file di `app/b/rosso/`.
- Non toccare: `app/b/rosso/`, `middleware.ts`, `lib/kernel/telemetry*`, `.claude/skills/simula-giorni/`.
- Costanti del seme: `PASSO = 4`, `LIMITE = 100`, `EMIVITA_MS = 6 * 60 * 60 * 1000` (emivita 6 ore).
- Contratto testid: `seed-zona-sinistra`, `seed-zona-destra`, `seed-ago`, `seed-giorno-<n>` (n = indice progressivo, 0 = giorno più recente).
- Node ≥ 22.9. Comandi di verifica: `npx tsc --noEmit`, `npm test`, `npm run test:e2e` (quest'ultimo col dev server SPENTO).
- **REGOLA COMMIT (CLAUDE.md globale di Davide):** mai `git commit`/`push`/`merge` di propria iniziativa. I passi «Commit» di questo piano si eseguono SOLO se Davide ha autorizzato esplicitamente i commit per questa esecuzione; altrimenti si salta il passo e si prosegue (il codice resta nel working tree del feature branch).

## File Structure

| File | Ruolo |
|------|-------|
| `app/b/viola/fisica.ts` | Create — costanti e funzioni pure (decadimento, spinta, mezzanotti, percentuale) |
| `app/b/viola/db.ts` | Create — DDL del ramo, client memoizzato, `assicuraStoria` |
| `app/b/viola/actions.ts` | Create — server action `spingi` |
| `app/b/viola/interattivi.tsx` | Create — componente client `Zone` (zone + ago, update ottimistico) |
| `app/b/viola/page.tsx` | Create — pagina del seme (fune sopra la piega, striscia sotto) |
| `app/b/viola/seed.module.css` | Create — stili del seme |
| `lib/kernel/db.ts` | Modify — `seedGenesis` per-ramo (`GENESI = [rosso, viola]`) |
| `app/(kernel)/lobby/page.tsx` | Modify — `COLOR_MAP` + `viola: '#8e44ad'` |
| `vitest.config.ts` | Modify — include `tests/viola/**` |
| `playwright.config.ts` | Modify — env `TURSO_BRANCH_VIOLA_URL` |
| `.env.example`, `.env` | Modify — variabili del ramo viola |
| `tests/viola/fisica.test.ts` | Test — fisica pura |
| `tests/viola/db.test.ts` | Test — `assicuraStoria` |
| `tests/kernel/db.test.ts` | Modify — genesi per-ramo |
| `tests/kernel/e2e/register-and-seed.spec.ts` | Modify — flusso via lobby |
| `tests/kernel/e2e/telemetry.spec.ts` | Modify — helper via lobby |
| `tests/kernel/e2e/fune.spec.ts` | Test — seme viola + propagazione multi-utente |
| `lineage/viola/gen-0/` | Create — changelog, snapshot, screenshot |

---

### Task 1: Feature branch e impianto di configurazione

**Files:**
- Modify: `vitest.config.ts`
- Modify: `playwright.config.ts:15-22`
- Modify: `.env.example:13-16`
- Modify: `.env` (locale, non tracciato)

**Interfaces:**
- Produces: env `TURSO_BRANCH_VIOLA_URL` disponibile in dev e in e2e; vitest raccoglie `tests/viola/**/*.test.ts`.

- [ ] **Step 1: Crea il feature branch**

```bash
git checkout -b semina-fune-viola
```

- [ ] **Step 2: Allarga l'include di vitest**

In `vitest.config.ts` sostituisci la riga `include`:

```ts
    include: ['tests/kernel/**/*.test.ts', 'tests/viola/**/*.test.ts'],
```

- [ ] **Step 3: Aggiungi l'env del ramo viola a playwright**

In `playwright.config.ts`, nel blocco `env` di `webServer`, dopo la riga `TURSO_BRANCH_ROSSO_URL`:

```ts
      TURSO_BRANCH_VIOLA_URL: 'file:./.test-tmp/e2e-branch-viola.db',
```

- [ ] **Step 4: Documenta la variabile in `.env.example`**

Dopo le righe commentate di `TURSO_BRANCH_ROSSO_*` aggiungi:

```
# TURSO_BRANCH_VIOLA_URL=file:./branch-viola.db
# TURSO_BRANCH_VIOLA_TOKEN=
```

- [ ] **Step 5: Aggiungi la variabile reale a `.env`**

Appendi a `.env` (il file esiste già in locale):

```
TURSO_BRANCH_VIOLA_URL=file:./branch-viola.db
```

- [ ] **Step 6: Verifica che nulla si sia rotto**

Run: `npx tsc --noEmit && npm test`
Expected: exit 0, tutti i test esistenti verdi (nessun nuovo test raccolto da `tests/viola/` che ancora non esiste).

- [ ] **Step 7: Commit** *(solo se autorizzato, vedi Global Constraints)*

```bash
git add vitest.config.ts playwright.config.ts .env.example
git commit -m "chore: impianto di configurazione per il ramo viola"
```

---

### Task 2: La fisica della fune (modulo puro, TDD)

**Files:**
- Create: `app/b/viola/fisica.ts`
- Test: `tests/viola/fisica.test.ts`

**Interfaces:**
- Produces: `PASSO: number`, `LIMITE: number`, `EMIVITA_MS: number`; `decadi(valore: number, da: number, a: number): number`; `spinta(valore: number, direzione: -1 | 1): number`; `prossimaMezzanotte(ts: number): number`; `chiaveGiorno(ts: number): string`; `percento(valore: number): string`. Nessun IO: importabile sia lato server sia lato client.

- [ ] **Step 1: Scrivi i test che falliscono**

Create `tests/viola/fisica.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import {
  decadi, spinta, prossimaMezzanotte, chiaveGiorno, percento,
  PASSO, LIMITE, EMIVITA_MS,
} from '@/app/b/viola/fisica'

describe('fisica della fune', () => {
  it('decadi dimezza il valore a ogni emivita', () => {
    expect(decadi(80, 0, EMIVITA_MS)).toBeCloseTo(40)
    expect(decadi(80, 0, 2 * EMIVITA_MS)).toBeCloseTo(20)
    expect(decadi(-60, 0, EMIVITA_MS)).toBeCloseTo(-30)
    expect(decadi(0, 0, EMIVITA_MS)).toBe(0)
  })

  it('decadi non cambia il valore se il tempo non avanza', () => {
    expect(decadi(50, 1000, 1000)).toBe(50)
    expect(decadi(50, 2000, 1000)).toBe(50)
  })

  it('spinta somma PASSO nella direzione e clampa a ±LIMITE', () => {
    expect(spinta(0, 1)).toBe(PASSO)
    expect(spinta(0, -1)).toBe(-PASSO)
    expect(spinta(LIMITE - 1, 1)).toBe(LIMITE)
    expect(spinta(-LIMITE, -1)).toBe(-LIMITE)
  })

  it('prossimaMezzanotte è la prima mezzanotte locale strettamente successiva', () => {
    const meta = new Date(2026, 6, 22, 13, 30).getTime()
    const mezzanotte = prossimaMezzanotte(meta)
    const d = new Date(mezzanotte)
    expect([d.getHours(), d.getMinutes(), d.getSeconds()]).toEqual([0, 0, 0])
    expect(mezzanotte).toBeGreaterThan(meta)
    // da una mezzanotte esatta si passa alla mezzanotte del giorno dopo
    expect(prossimaMezzanotte(mezzanotte)).toBeGreaterThan(mezzanotte)
  })

  it('chiaveGiorno usa il giorno locale in formato YYYY-MM-DD', () => {
    const meta = new Date(2026, 6, 22, 13, 30).getTime()
    expect(chiaveGiorno(meta)).toBe('2026-07-22')
    const mezzanotte = prossimaMezzanotte(meta)
    expect(chiaveGiorno(mezzanotte - 1)).toBe('2026-07-22')
  })

  it('percento mappa [-LIMITE, +LIMITE] su [0%, 100%]', () => {
    expect(percento(0)).toBe('50%')
    expect(percento(-LIMITE)).toBe('0%')
    expect(percento(LIMITE)).toBe('100%')
    expect(percento(PASSO)).toBe('52%')
  })
})
```

- [ ] **Step 2: Verifica che falliscano**

Run: `npm test -- tests/viola/fisica.test.ts`
Expected: FAIL — `Cannot find module '@/app/b/viola/fisica'` (o equivalente).

- [ ] **Step 3: Implementa la fisica**

Create `app/b/viola/fisica.ts`:

```ts
// Fisica della fune: costanti e funzioni pure, senza IO.
// PASSO ed EMIVITA_MS sono le leve pronte per l'amplificazione notturna.

export const PASSO = 4
export const LIMITE = 100
export const EMIVITA_MS = 6 * 60 * 60 * 1000

// Valore decaduto esponenzialmente dall'istante `da` all'istante `a`.
export function decadi(valore: number, da: number, a: number): number {
  if (a <= da) return valore
  return valore * Math.pow(0.5, (a - da) / EMIVITA_MS)
}

// Applica una spinta di ±PASSO, clampata a ±LIMITE.
export function spinta(valore: number, direzione: -1 | 1): number {
  return Math.max(-LIMITE, Math.min(LIMITE, valore + direzione * PASSO))
}

// Prima mezzanotte locale strettamente successiva a ts (robusta ai cambi d'ora).
export function prossimaMezzanotte(ts: number): number {
  const d = new Date(ts)
  d.setHours(24, 0, 0, 0)
  return d.getTime()
}

// Chiave 'YYYY-MM-DD' del giorno locale di ts.
export function chiaveGiorno(ts: number): string {
  const d = new Date(ts)
  const mese = String(d.getMonth() + 1).padStart(2, '0')
  const giorno = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${mese}-${giorno}`
}

// Posizione CSS dell'ago sulla traccia: -LIMITE → 0%, 0 → 50%, +LIMITE → 100%.
export function percento(valore: number): string {
  return `${((valore + LIMITE) / (2 * LIMITE)) * 100}%`
}
```

- [ ] **Step 4: Verifica che passino**

Run: `npm test -- tests/viola/fisica.test.ts`
Expected: PASS (6 test).

- [ ] **Step 5: Commit** *(solo se autorizzato)*

```bash
git add app/b/viola/fisica.ts tests/viola/fisica.test.ts
git commit -m "feat(viola): fisica della fune (decadimento, spinta, mezzanotti)"
```

---

### Task 3: Genesi per-ramo nel kernel (TDD)

**Files:**
- Modify: `lib/kernel/db.ts:22-44`
- Test: `tests/kernel/db.test.ts`

**Interfaces:**
- Consumes: `initSchema(client)` esistente (chiama `seedGenesis`).
- Produces: `seedGenesis(client: Client): Promise<void>` che garantisce l'esistenza dei rami `rosso` e `viola` a gen 0, senza toccare rami già presenti. Firma invariata.

- [ ] **Step 1: Aggiorna i test (falliranno)**

In `tests/kernel/db.test.ts` sostituisci il test `seedGenesis crea il ramo rosso e la generazione 0, idempotente` con questi due:

```ts
  it('seedGenesis crea i rami di genesi (rosso e viola) a gen 0, idempotente', async () => {
    const { client, cleanup } = await makeTestDb(); teardown = cleanup
    await initSchema(client)
    await seedGenesis(client) // seconda chiamata: non deve duplicare
    const branches = await client.execute('SELECT id, status, current_generation FROM branches ORDER BY id')
    expect(branches.rows.map((r) => r.id)).toEqual(['rosso', 'viola'])
    for (const row of branches.rows) {
      expect(row.status).toBe('alive')
      expect(Number(row.current_generation)).toBe(0)
    }
    const gens = await client.execute('SELECT branch_id, number, model FROM generations ORDER BY branch_id')
    expect(gens.rows.map((r) => r.branch_id)).toEqual(['rosso', 'viola'])
    for (const row of gens.rows) {
      expect(row.number).toBe(0)
      expect(row.model).toBe('seed')
    }
  })

  it('seedGenesis aggiunge solo i rami mancanti, senza toccare gli esistenti', async () => {
    const { client, cleanup } = await makeTestDb(); teardown = cleanup
    await initSchema(client)
    // simula il DB reale: rosso avanti di generazioni, viola non ancora nato
    await client.execute("UPDATE branches SET current_generation = 15 WHERE id = 'rosso'")
    await client.execute("DELETE FROM generations WHERE branch_id = 'viola'")
    await client.execute("DELETE FROM branches WHERE id = 'viola'")
    await seedGenesis(client)
    const rosso = await client.execute("SELECT current_generation FROM branches WHERE id = 'rosso'")
    expect(Number(rosso.rows[0].current_generation)).toBe(15)
    const viola = await client.execute("SELECT current_generation FROM branches WHERE id = 'viola'")
    expect(Number(viola.rows[0].current_generation)).toBe(0)
  })
```

- [ ] **Step 2: Verifica che falliscano**

Run: `npm test -- tests/kernel/db.test.ts`
Expected: FAIL — il primo nuovo test trova un solo ramo (`['rosso']`).

- [ ] **Step 3: Implementa la genesi per-ramo**

In `lib/kernel/db.ts` sostituisci l'intera funzione `seedGenesis` con:

```ts
const GENESI = [
  { id: 'rosso', changelog: 'Seme iniziale: 3 elementi neutri.' },
  { id: 'viola', changelog: 'Seme: la fune — due zone, un ago, la striscia dei giorni.' },
]

export async function seedGenesis(client: Client): Promise<void> {
  const now = Date.now()
  for (const seme of GENESI) {
    const existing = await client.execute({
      sql: 'SELECT id FROM branches WHERE id = ?',
      args: [seme.id],
    })
    if (existing.rows.length > 0) continue
    await client.batch(
      [
        {
          sql: `INSERT INTO branches (id, status, parent_id, born_generation, current_generation, created_at)
                VALUES (?, 'alive', NULL, 0, 0, ?)`,
          args: [seme.id, now],
        },
        {
          sql: `INSERT INTO generations (branch_id, number, model, changelog, created_at)
                VALUES (?, 0, 'seed', ?, ?)`,
          args: [seme.id, seme.changelog, now],
        },
      ],
      'write'
    )
  }
}
```

- [ ] **Step 4: Verifica che passino**

Run: `npm test -- tests/kernel/db.test.ts`
Expected: PASS. Poi `npm test` completo: tutti verdi.

- [ ] **Step 5: Commit** *(solo se autorizzato)*

```bash
git add lib/kernel/db.ts tests/kernel/db.test.ts
git commit -m "feat(kernel): genesi per-ramo, nasce il viola a gen 0"
```

---

### Task 4: DB del ramo viola e storia dei giorni (TDD)

**Files:**
- Create: `app/b/viola/db.ts`
- Test: `tests/viola/db.test.ts`

**Interfaces:**
- Consumes: `getBranchDb('viola')` da `@/lib/kernel/branch-db`; `decadi`, `prossimaMezzanotte`, `chiaveGiorno` dal Task 2.
- Produces: `DDL: string` (esportata per i test); `db(): Promise<Client>` (memoizzata, schema al primo accesso, riga `fune` id=1 valore 0); `assicuraStoria(c: Client, adesso: number): Promise<void>`.

- [ ] **Step 1: Scrivi i test che falliscono**

Create `tests/viola/db.test.ts`:

```ts
import { describe, it, expect, afterEach } from 'vitest'
import { DDL, assicuraStoria } from '@/app/b/viola/db'
import { makeTestDb } from '../kernel/helpers/testdb'

let teardown: (() => void) | null = null
afterEach(() => { teardown?.(); teardown = null })

describe('storia della fune', () => {
  it('non scrive nulla se non è passata alcuna mezzanotte', async () => {
    const { client, cleanup } = await makeTestDb(); teardown = cleanup
    await client.executeMultiple(DDL)
    const mezzogiorno = new Date(2026, 0, 10, 12, 0, 0).getTime()
    await client.execute({
      sql: 'INSERT INTO fune (id, valore, aggiornato_a) VALUES (1, 40, ?)',
      args: [mezzogiorno],
    })
    await assicuraStoria(client, mezzogiorno + 60_000)
    const storia = await client.execute('SELECT * FROM fune_storia')
    expect(storia.rows).toHaveLength(0)
  })

  it('ricostruisce tutte le mezzanotti saltate col decadimento, idempotente', async () => {
    const { client, cleanup } = await makeTestDb(); teardown = cleanup
    await client.executeMultiple(DDL)
    // ultima spinta il 10 gennaio alle 18:00 (valore 80); prima visita successiva
    // il 13 gennaio alle 09:00 → vanno registrati i giorni 10, 11 e 12.
    const spintaTs = new Date(2026, 0, 10, 18, 0, 0).getTime()
    const visitaTs = new Date(2026, 0, 13, 9, 0, 0).getTime()
    await client.execute({
      sql: 'INSERT INTO fune (id, valore, aggiornato_a) VALUES (1, 80, ?)',
      args: [spintaTs],
    })
    await assicuraStoria(client, visitaTs)
    await assicuraStoria(client, visitaTs) // idempotente
    const storia = await client.execute('SELECT giorno, valore_finale FROM fune_storia ORDER BY giorno')
    expect(storia.rows.map((r) => r.giorno)).toEqual(['2026-01-10', '2026-01-11', '2026-01-12'])
    // dalle 18:00 alla mezzanotte sono 6 ore = una emivita esatta: 80 → 40
    expect(Number(storia.rows[0].valore_finale)).toBeCloseTo(40)
    // ogni giorno in più sono 24h = 4 emivite: /16 per giorno
    expect(Number(storia.rows[1].valore_finale)).toBeCloseTo(40 / 16)
    expect(Number(storia.rows[2].valore_finale)).toBeCloseTo(40 / 256)
  })

  it('non fa nulla se la fune non esiste ancora', async () => {
    const { client, cleanup } = await makeTestDb(); teardown = cleanup
    await client.executeMultiple(DDL)
    await assicuraStoria(client, Date.now())
    const storia = await client.execute('SELECT * FROM fune_storia')
    expect(storia.rows).toHaveLength(0)
  })
})
```

- [ ] **Step 2: Verifica che falliscano**

Run: `npm test -- tests/viola/db.test.ts`
Expected: FAIL — `Cannot find module '@/app/b/viola/db'`.

- [ ] **Step 3: Implementa il DB del ramo**

Create `app/b/viola/db.ts`:

```ts
import { getBranchDb } from '@/lib/kernel/branch-db'
import type { Client } from '@libsql/client'
import { decadi, prossimaMezzanotte, chiaveGiorno } from './fisica'

// Schema del ramo, creato al primo accesso: il ramo possiede il proprio DB.
// `spinte` è margine sommerso: registrata da subito, non ancora mostrata.
export const DDL = `
CREATE TABLE IF NOT EXISTS fune (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  valore REAL NOT NULL,
  aggiornato_a INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS fune_storia (
  giorno TEXT PRIMARY KEY,
  valore_finale REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS spinte (
  id TEXT PRIMARY KEY,
  direzione INTEGER NOT NULL,
  creato_a INTEGER NOT NULL
);
`

let pronta: Promise<Client> | null = null

export function db(): Promise<Client> {
  if (!pronta) {
    pronta = (async () => {
      const c = getBranchDb('viola')
      await c.executeMultiple(DDL)
      await c.execute({
        sql: 'INSERT OR IGNORE INTO fune (id, valore, aggiornato_a) VALUES (1, 0, ?)',
        args: [Date.now()],
      })
      return c
    })().catch((e) => {
      pronta = null // non memorizzare il fallimento: il provisioning può arrivare dopo
      throw e
    })
  }
  return pronta
}

// Registra pigramente il valore di fine giornata per ogni mezzanotte passata
// dall'ultimo aggiornamento. Va chiamata PRIMA di scrivere una spinta, così
// aggiornato_a precede sempre le mezzanotti da ricostruire e il decadimento
// (deterministico) basta a calcolare ogni valore di confine.
export async function assicuraStoria(c: Client, adesso: number): Promise<void> {
  const r = await c.execute('SELECT valore, aggiornato_a FROM fune WHERE id = 1')
  if (r.rows.length === 0) return
  const valore = Number(r.rows[0].valore)
  const aggiornatoA = Number(r.rows[0].aggiornato_a)
  const righe: { sql: string; args: (string | number)[] }[] = []
  for (let confine = prossimaMezzanotte(aggiornatoA); confine <= adesso; confine = prossimaMezzanotte(confine)) {
    righe.push({
      sql: 'INSERT OR IGNORE INTO fune_storia (giorno, valore_finale) VALUES (?, ?)',
      args: [chiaveGiorno(confine - 1), decadi(valore, aggiornatoA, confine)],
    })
  }
  if (righe.length > 0) await c.batch(righe, 'write')
}
```

- [ ] **Step 4: Verifica che passino**

Run: `npm test -- tests/viola/db.test.ts`
Expected: PASS (3 test).

- [ ] **Step 5: Commit** *(solo se autorizzato)*

```bash
git add app/b/viola/db.ts tests/viola/db.test.ts
git commit -m "feat(viola): DB del ramo e storia pigra dei giorni"
```

---

### Task 5: Il seme visibile (action, componente, pagina, stili)

**Files:**
- Create: `app/b/viola/actions.ts`
- Create: `app/b/viola/interattivi.tsx`
- Create: `app/b/viola/page.tsx`
- Create: `app/b/viola/seed.module.css`

**Interfaces:**
- Consumes: `db()`, `assicuraStoria` (Task 4); `decadi`, `spinta`, `percento`, `PASSO`, `LIMITE` (Task 2).
- Produces: route `/b/viola` funzionante; `spingi(direzione: number): Promise<number>` (ritorna il valore aggiornato); `Zone({ valoreIniziale: number })`.

- [ ] **Step 1: Scrivi la server action**

Create `app/b/viola/actions.ts`:

```ts
'use server'
import { randomUUID } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { db, assicuraStoria } from './db'
import { decadi, spinta } from './fisica'

export async function spingi(direzione: number): Promise<number> {
  const c = await db()
  const adesso = Date.now()
  await assicuraStoria(c, adesso)
  const r = await c.execute('SELECT valore, aggiornato_a FROM fune WHERE id = 1')
  const attuale = decadi(
    Number(r.rows[0]?.valore ?? 0),
    Number(r.rows[0]?.aggiornato_a ?? adesso),
    adesso
  )
  const dir = Math.trunc(Number(direzione))
  if (dir !== 1 && dir !== -1) return attuale
  const nuovo = spinta(attuale, dir)
  await c.batch(
    [
      { sql: 'UPDATE fune SET valore = ?, aggiornato_a = ? WHERE id = 1', args: [nuovo, adesso] },
      { sql: 'INSERT INTO spinte (id, direzione, creato_a) VALUES (?, ?, ?)', args: [randomUUID(), dir, adesso] },
    ],
    'write'
  )
  revalidatePath('/b/viola')
  return nuovo
}
```

- [ ] **Step 2: Scrivi il componente client**

Create `app/b/viola/interattivi.tsx`:

```tsx
'use client'
import { useState, useTransition } from 'react'
import { spingi } from './actions'
import { LIMITE, PASSO, percento } from './fisica'
import styles from './seed.module.css'

// Il gene interattivo: due zone senza etichetta ai lati e l'ago sulla traccia.
// Aggiornamento ottimistico locale, poi la verità arriva dal server (come nel rosso).

export function Zone({ valoreIniziale }: { valoreIniziale: number }) {
  const [valore, setValore] = useState(valoreIniziale)
  const [, avvia] = useTransition()

  function tira(direzione: -1 | 1) {
    setValore((v) => Math.max(-LIMITE, Math.min(LIMITE, v + direzione * PASSO)))
    avvia(async () => setValore(await spingi(direzione)))
  }

  return (
    <div className={styles.fune}>
      <button
        data-testid="seed-zona-sinistra"
        aria-label="sinistra"
        className={styles.zona}
        onClick={() => tira(-1)}
      />
      <div className={styles.traccia}>
        <span
          data-testid="seed-ago"
          aria-label="ago"
          className={styles.ago}
          style={{ left: percento(valore) }}
        />
      </div>
      <button
        data-testid="seed-zona-destra"
        aria-label="destra"
        className={styles.zona}
        onClick={() => tira(1)}
      />
    </div>
  )
}
```

- [ ] **Step 3: Scrivi la pagina**

Create `app/b/viola/page.tsx`:

```tsx
import styles from './seed.module.css'
import { db, assicuraStoria } from './db'
import { decadi, percento } from './fisica'
import { Zone } from './interattivi'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export default async function Seme() {
  const c = await db()
  const adesso = Date.now()
  await assicuraStoria(c, adesso)
  const [fune, storia] = await Promise.all([
    c.execute('SELECT valore, aggiornato_a FROM fune WHERE id = 1'),
    c.execute('SELECT giorno, valore_finale FROM fune_storia ORDER BY giorno DESC LIMIT 60'),
  ])
  const valore = decadi(
    Number(fune.rows[0]?.valore ?? 0),
    Number(fune.rows[0]?.aggiornato_a ?? adesso),
    adesso
  )
  return (
    <main className={styles.pagina}>
      <Zone valoreIniziale={valore} />
      <div className={styles.distanza} aria-hidden="true" />
      {storia.rows.length > 0 && (
        <ol className={styles.striscia} aria-label="striscia dei giorni">
          {storia.rows.map((r, i) => (
            <li key={String(r.giorno)} data-testid={`seed-giorno-${i}`} className={styles.giorno}>
              <span className={styles.punto} style={{ left: percento(Number(r.valore_finale)) }} />
            </li>
          ))}
        </ol>
      )}
    </main>
  )
}
```

- [ ] **Step 4: Scrivi gli stili**

Create `app/b/viola/seed.module.css`:

```css
.pagina { min-height: 100vh; display: flex; flex-direction: column; align-items: center; justify-content: flex-start; gap: 24px; padding: 12vh 24px 20vh; }
.fune { display: flex; align-items: center; gap: 16px; width: min(900px, 94vw); }
.zona { flex: 1; height: 220px; border: 1px solid #bbb; border-radius: 10px; background: #f4f4f4; cursor: pointer; padding: 0; }
.zona:active { background: #e4e4e4; }
.traccia { position: relative; width: min(360px, 40vw); height: 4px; background: #ddd; border-radius: 2px; flex-shrink: 0; }
.ago { position: absolute; top: 50%; transform: translate(-50%, -50%); width: 14px; height: 14px; border-radius: 50%; background: #333; transition: left 0.25s ease; }
.distanza { height: 55vh; }
.striscia { list-style: none; margin: 0; padding: 0; width: min(420px, 90vw); display: flex; flex-direction: column; gap: 10px; }
.giorno { position: relative; height: 4px; background: #eee; border-radius: 2px; }
.punto { position: absolute; top: 50%; transform: translate(-50%, -50%); width: 8px; height: 8px; border-radius: 50%; background: #999; }
```

- [ ] **Step 5: Type-check e test**

Run: `npx tsc --noEmit && npm test`
Expected: exit 0, tutti verdi.

- [ ] **Step 6: Verifica manuale rapida (facoltativa ma raccomandata)**

Run: `npm run dev`, poi nel browser: login → lobby → card `viola` → la pagina mostra due zone, l'ago al centro, nessuna striscia (storia vuota). Un click a destra sposta l'ago. Ferma il dev server al termine.

- [ ] **Step 7: Commit** *(solo se autorizzato)*

```bash
git add app/b/viola/
git commit -m "feat(viola): il seme della fune — zone, ago, striscia"
```

---

### Task 6: La card viola nella lobby

**Files:**
- Modify: `app/(kernel)/lobby/page.tsx:10-15`

**Interfaces:**
- Produces: pallino viola (`#8e44ad`) sulla card del ramo `viola` (altrimenti grigio di fallback).

- [ ] **Step 1: Aggiungi il colore**

In `app/(kernel)/lobby/page.tsx`, nella `COLOR_MAP`, dopo la riga `giallo`:

```ts
  viola: '#8e44ad',
```

- [ ] **Step 2: Type-check**

Run: `npx tsc --noEmit`
Expected: exit 0.

- [ ] **Step 3: Commit** *(solo se autorizzato)*

```bash
git add "app/(kernel)/lobby/page.tsx"
git commit -m "feat(kernel): colore della card viola in lobby"
```

---

### Task 7: E2e — lobby a due rami e seme della fune

**Files:**
- Modify: `tests/kernel/e2e/register-and-seed.spec.ts:22-36`
- Modify: `tests/kernel/e2e/telemetry.spec.ts:4-17`
- Create: `tests/kernel/e2e/fune.spec.ts`

**Interfaces:**
- Consumes: route `/b/viola` (Task 5), genesi a due rami (Task 3), env e2e (Task 1). Con due rami vivi la registrazione atterra su `/lobby`; le card sono `button` il cui accessible name contiene l'id del ramo.
- Produces: suite e2e verde sul mondo a due rami.

- [ ] **Step 1: Adatta il test di registrazione**

In `tests/kernel/e2e/register-and-seed.spec.ts` sostituisci l'intero test `registrazione con invito porta al seme (ramo unico)` con:

```ts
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
```

- [ ] **Step 2: Adatta l'helper della telemetria**

In `tests/kernel/e2e/telemetry.spec.ts`, dentro `registerAndEnter`, sostituisci:

```ts
  await page.getByRole('button', { name: /entra/i }).click()
  await expect(page).toHaveURL(/\/b\/rosso/)
```

con:

```ts
  await page.getByRole('button', { name: /entra/i }).click()
  await expect(page).toHaveURL(/\/lobby/)
  await page.getByRole('button', { name: /rosso/ }).click()
  await expect(page).toHaveURL(/\/b\/rosso/)
```

- [ ] **Step 3: Scrivi l'e2e della fune**

Create `tests/kernel/e2e/fune.spec.ts`:

```ts
import { test, expect } from '@playwright/test'

async function registerAndEnterViola(page: import('@playwright/test').Page, suffix: string) {
  await page.goto('/?invite=e2e-invito')
  await page.getByLabel('Nickname').fill('fun' + suffix + Date.now())
  await page.getByLabel('PIN').fill('1234')
  await page.getByLabel('Sesso').selectOption('F')
  await page.getByLabel('Età').selectOption('18-24')
  await page.getByLabel('Formazione').selectOption('diploma')
  await page.getByLabel('Professione').selectOption('studente')
  await page.getByLabel(/acconsento/i).check()
  await page.getByRole('button', { name: /entra/i }).click()
  await expect(page).toHaveURL(/\/lobby/)
  await page.getByRole('button', { name: /viola/ }).click()
  await expect(page).toHaveURL(/\/b\/viola/)
}

async function posizioneAgo(page: import('@playwright/test').Page): Promise<string> {
  return await page.getByTestId('seed-ago').evaluate((el) => (el as HTMLElement).style.left)
}

test('la fune mostra zone e ago; la spinta si propaga a un altro utente', async ({ browser, page }) => {
  await registerAndEnterViola(page, 'a')
  await expect(page.getByTestId('seed-zona-sinistra')).toBeVisible()
  await expect(page.getByTestId('seed-zona-destra')).toBeVisible()
  await expect(page.getByTestId('seed-ago')).toBeVisible()

  const prima = await posizioneAgo(page)
  await page.getByTestId('seed-zona-destra').click()

  // la spinta è persistita: dopo un reload l'ago non è più dov'era
  await expect
    .poll(async () => {
      await page.reload()
      return await posizioneAgo(page)
    }, { timeout: 10_000 })
    .not.toBe(prima)

  // secondo utente, contesto separato: vede l'ago spostato
  const ctx = await browser.newContext()
  const page2 = await ctx.newPage()
  await registerAndEnterViola(page2, 'b')
  expect(await posizioneAgo(page2)).not.toBe(prima)
  await ctx.close()
})
```

- [ ] **Step 4: Esegui la suite e2e**

Assicurati che il dev server sia SPENTO, poi:

Run: `npm run test:e2e`
Expected: PASS — tutti gli spec (invito, cookie inventato, registrazione→lobby, telemetria, fune). Il webServer di Playwright builda e avvia da solo.

- [ ] **Step 5: Commit** *(solo se autorizzato)*

```bash
git add tests/kernel/e2e/
git commit -m "test(e2e): mondo a due rami e seme della fune"
```

---

### Task 8: Nascita del viola in locale, lineage gen-0, gate finale

**Files:**
- Create: `lineage/viola/gen-0/changelog.md`
- Create: `lineage/viola/gen-0/snapshot/` (copia di `app/b/viola/`)
- Create: `lineage/viola/gen-0/screenshot.png`

**Interfaces:**
- Consumes: tutto il lavoro precedente; `.env` locale con `TURSO_KERNEL_URL=file:./local-kernel.db` e `INVITE_CODE`.
- Produces: ramo `viola` vivo a gen 0 nel DB kernel locale, registro lineage completo.

- [ ] **Step 1: Fai nascere il viola nel DB locale**

Run: `npm run db:init`
Expected output: `Schema inizializzato. Rami vivi: rosso, viola`

- [ ] **Step 2: Verifica che il rosso sia intatto**

Run: `sqlite3 local-kernel.db "SELECT id, status, current_generation FROM branches ORDER BY id"`
Expected: `rosso|alive|<generazione invariata, es. 15>` e `viola|alive|0`. La generazione del rosso deve essere identica a prima del comando (verificala prima con lo stesso SELECT se serve).

- [ ] **Step 3: Scrivi il changelog di genesi**

Create `lineage/viola/gen-0/changelog.md`:

```markdown
# Viola — genesi (semina)

Seme: la fune. Due zone cliccabili senza etichette ai lati opposti; un ago su
una traccia orizzontale che ogni click sposta di ±4 e che il tempo riporta
verso il centro (decadimento esponenziale, emivita 6 ore, calcolato alla
lettura); sotto la piega la striscia dei giorni, una mini-traccia per ogni
giorno passato con la posizione di fine giornata, scritta pigramente alla
prima visita del giorno nuovo. Stato condiviso sul DB di ramo
(`fune`, `fune_storia`, `spinte` — quest'ultima registrata ma non mostrata:
margine sommerso). Nessuno scopo dichiarato: la semantica deve emergere.

Spec: docs/superpowers/specs/2026-07-22-semina-fune-viola-design.md

giorno virtuale 0, modello seed
```

- [ ] **Step 4: Copia lo snapshot**

```bash
mkdir -p lineage/viola/gen-0
cp -R app/b/viola lineage/viola/gen-0/snapshot
```

- [ ] **Step 5: Cattura lo screenshot di gen-0**

Avvia il dev server in una shell separata (`npm run dev`). Scrivi lo script seguente in `<scratchpad>/screenshot-viola.ts` (NON nel repo), sostituendo `<INVITE>` col valore di `INVITE_CODE` in `.env`:

```ts
import { chromium } from '@playwright/test'

async function main() {
  const browser = await chromium.launch()
  const page = await browser.newPage()
  await page.goto('http://localhost:3000/?invite=<INVITE>')
  await page.getByLabel('Nickname').fill('seme_viola_' + Date.now())
  await page.getByLabel('PIN').fill('0000')
  await page.getByLabel('Sesso').selectOption('altro')
  await page.getByLabel('Età').selectOption('25-34')
  await page.getByLabel('Formazione').selectOption('altro')
  await page.getByLabel('Professione').selectOption('altro')
  await page.getByLabel(/acconsento/i).check()
  await page.getByRole('button', { name: /entra/i }).click()
  await page.waitForURL(/\/lobby/)
  await page.getByRole('button', { name: /viola/ }).click()
  await page.waitForURL(/\/b\/viola/)
  await page.screenshot({ path: 'lineage/viola/gen-0/screenshot.png', fullPage: true })
  await browser.close()
}

main().catch((e) => { console.error(e); process.exit(1) })
```

Run (dalla root del progetto): `npx tsx <scratchpad>/screenshot-viola.ts`
Expected: `lineage/viola/gen-0/screenshot.png` creato (due zone e ago al centro). Ferma il dev server al termine.

- [ ] **Step 6: Gate finale completo**

Run, in ordine (dev server spento):

```bash
npx tsc --noEmit
npm test
npm run test:e2e
```

Expected: tutti exit 0 / verdi.

- [ ] **Step 7: Commit del lineage** *(solo se autorizzato)*

```bash
git add lineage/viola/
git commit -m "chore(lineage): genesi del viola — gen 0 della fune"
```

- [ ] **Step 8: Chiusura del branch**

Il feature branch `semina-fune-viola` è completo. Usa la skill superpowers:finishing-a-development-branch per decidere con Davide merge/PR/altro. **Non fare merge di propria iniziativa** (regola commit nelle Global Constraints). Dopo il merge su `main`, la verifica finale umana è: login reale, lobby con due card, spinta sul viola visibile da un secondo browser.
