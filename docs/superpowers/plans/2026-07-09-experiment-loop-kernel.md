# Experiment Loop — Piano 1: Kernel & Seme

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Costruire il kernel immutabile dell'esperimento — un'app Next.js su invito che registra utenti con dati demografici, raccoglie telemetria comportamentale in modo app-agnostico, serve il seme (generazione 0) e mostra il registro delle generazioni — deployabile e testabile prima che esista il loop di evoluzione.

**Architecture:** Repo unico Next.js (App Router, TypeScript). Il *kernel* possiede il root layout, il middleware, il modello dati e gli endpoint; la *superficie evolutiva* è la cartella `app/b/<id>/` (per ora solo il seme `rosso`). La telemetria è iniettata dal root layout via un client component che installa listener a livello di `document`, così cattura le interazioni con qualunque markup senza che i rami collaborino. Dati su Turso (libSQL): un DB kernel + un contratto (non ancora usato) per DB-per-ramo. Autenticazione custom cookie-based (nickname + PIN), zero dipendenze di terze parti per il tracking.

**Tech Stack:** Next.js 15 (App Router), TypeScript, React 19, `@libsql/client` (Turso), Node 20+, Vitest + happy-dom (unit), Playwright (e2e/smoke), `tsx` (script). Hashing PIN con `node:crypto` (scrypt), nessuna lib di auth esterna.

## Global Constraints

- **Runtime:** Node 20+. Ogni route/handler che tocca il DB dichiara `export const runtime = 'nodejs'` (libSQL non gira su Edge).
- **Next 15 async APIs:** `cookies()` e `headers()` da `next/headers` sono asincrone — sempre `await cookies()`.
- **libSQL nei test:** mai `url: ':memory:'` (bug noto: i commit non persistono) — usare un file temporaneo `file:${tmpdir}/exp-<uuid>.db` e cancellarlo a fine test.
- **Privacy:** mai memorizzare il contenuto digitato dall'utente. Gli eventi `input` salvano selettore + lunghezza, mai il testo. Demografici solo categorici (liste fisse), mai valori liberi identificanti.
- **UI in italiano.**
- **Nessun tracker di terze parti.** La telemetria è interamente prima parte (kernel → `/api/telemetry` → Turso).
- **Telemetria app-agnostica:** i rami non devono dichiarare eventi né chiamare API; la cattura avviene a livello di `document` dal root layout del kernel.
- **Path del kernel protetti** (contratto che il Piano 2 farà rispettare in CI): l'agente potrà toccare solo `app/b/<id>/`, `lineage/`, `evolution/proposals.json`. Restano intoccabili: `app/(kernel)/`, `app/layout.tsx`, `app/api/`, `middleware.ts`, `lib/kernel/`, `tests/kernel/`, `scripts/`, `evolution/CONSTITUTION.md`, `package.json`, lockfile, `next.config.ts`.
- **Modello dell'agente configurabile** via variabile repo `CLAUDE_MODEL` (default `claude-sonnet-5`) — riguarda il Piano 2, qui solo annotato.
- **Seme minimale:** la pagina del seme deve caricarsi < 3s (nessuna dipendenza pesante).

---

## File Structure

**Config & scaffold**
- `package.json`, `tsconfig.json`, `next.config.ts`, `vitest.config.ts`, `playwright.config.ts`, `.env.example`, `.gitignore`

**Kernel — libreria (`lib/kernel/`)** — logica pura e data-access, testabile in-memory/file
- `schema.ts` — DDL del DB kernel come stringa (`KERNEL_DDL`) + costanti tabelle
- `db.ts` — factory client libSQL, singleton app, `initSchema`, `seedGenesis`
- `ids.ts` — generazione id/token (`node:crypto`)
- `auth.ts` — `hashPin`/`verifyPin` (scrypt)
- `enums.ts` — liste categoriche demografiche + validatori
- `users.ts` — `createUser`, `getUserByNickname`
- `sessions.ts` — data-access sessioni (create/get/touch/setBranch)
- `session-cookie.ts` — glue Next per il cookie di sessione (thin)
- `branches.ts` — query rami vivi, get, generazione corrente
- `branch-db.ts` — contratto `getBranchDb(branchId)` (convenzione env, non ancora usato dal seme)
- `telemetry.ts` — tipi evento, `validateEvent` (con privacy), `insertEvents`
- `telemetry-client.ts` — helper puri lato browser: `buildSelector`, `isProtectedInput`, `throttle`
- `routing.ts` — `resolveRoute` puro (decisione del middleware)
- `invite.ts` — validazione codice invito + costanti cookie

**Kernel — app**
- `app/layout.tsx` — root layout, monta `<TelemetryProvider>`
- `app/globals.css`
- `app/page.tsx` — entry: instrada verso register / lobby / ramo unico
- `app/TelemetryProvider.tsx` — client component (listener globali)
- `app/(kernel)/register/page.tsx` + `actions.ts`
- `app/(kernel)/login/page.tsx` + `actions.ts`
- `app/(kernel)/lobby/page.tsx` + `actions.ts`
- `app/(kernel)/invito/page.tsx` — pagina "serve un invito"
- `app/(kernel)/admin/lineage/page.tsx`
- `app/api/telemetry/route.ts` — ingestione eventi (POST)
- `app/api/health/route.ts` — health check (GET)
- `middleware.ts`

**Superficie evolutiva (seme)**
- `app/b/rosso/page.tsx` — il seme (gen 0): 3 elementi neutri
- `app/b/rosso/seed.module.css`

**Script**
- `scripts/init-db.ts` — inizializza schema + seed su un DB (tsx)

**Test (`tests/kernel/`)**
- `auth.test.ts`, `enums.test.ts`, `ids.test.ts`, `users.test.ts`, `sessions.test.ts`, `branches.test.ts`, `branch-db.test.ts`, `telemetry.test.ts`, `telemetry-client.test.ts`, `routing.test.ts`
- `helpers/testdb.ts` — factory DB su file temporaneo per i test
- `e2e/global-setup.ts`, `e2e/register-and-seed.spec.ts`, `e2e/telemetry.spec.ts`, `e2e/lineage.spec.ts`

---

## Task 1: Scaffold del progetto + health check

**Files:**
- Create: `package.json`, `tsconfig.json`, `next.config.ts`, `.gitignore`, `.env.example`, `vitest.config.ts`, `app/layout.tsx`, `app/globals.css`, `app/page.tsx`, `app/api/health/route.ts`
- Test: `tests/kernel/smoke.test.ts`

**Interfaces:**
- Consumes: niente (task iniziale)
- Produces: progetto avviabile (`npm run dev`), `npm test` funzionante, `GET /api/health` → `{ ok: true }`. Definisce gli script npm usati da tutti i task successivi.

- [ ] **Step 1: Creare `package.json`**

```json
{
  "name": "experiment-loop",
  "version": "0.1.0",
  "private": true,
  "scripts": {
    "dev": "next dev",
    "build": "next build",
    "start": "next start",
    "test": "vitest run",
    "test:watch": "vitest",
    "test:e2e": "playwright test",
    "db:init": "tsx scripts/init-db.ts"
  },
  "dependencies": {
    "next": "^15.1.0",
    "react": "^19.0.0",
    "react-dom": "^19.0.0",
    "@libsql/client": "^0.14.0"
  },
  "devDependencies": {
    "typescript": "^5.6.0",
    "@types/node": "^20.16.0",
    "@types/react": "^19.0.0",
    "@types/react-dom": "^19.0.0",
    "vitest": "^2.1.0",
    "happy-dom": "^15.0.0",
    "@playwright/test": "^1.48.0",
    "tsx": "^4.19.0"
  }
}
```

- [ ] **Step 2: Creare `tsconfig.json`**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["dom", "dom.iterable", "ES2022"],
    "allowJs": true,
    "skipLibCheck": true,
    "strict": true,
    "noEmit": true,
    "esModuleInterop": true,
    "module": "esnext",
    "moduleResolution": "bundler",
    "resolveJsonModule": true,
    "isolatedModules": true,
    "jsx": "preserve",
    "incremental": true,
    "plugins": [{ "name": "next" }],
    "paths": { "@/*": ["./*"] }
  },
  "include": ["next-env.d.ts", "**/*.ts", "**/*.tsx", ".next/types/**/*.ts"],
  "exclude": ["node_modules"]
}
```

- [ ] **Step 3: Creare `next.config.ts`, `.gitignore`, `.env.example`**

`next.config.ts`:
```ts
import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  reactStrictMode: true,
}

export default nextConfig
```

`.gitignore`:
```
node_modules
.next
.env
.env.local
*.db
*.db-*
.test-tmp
playwright-report
test-results
```

`.env.example`:
```
# DB kernel (Turso). In locale/test: file:./local-kernel.db
TURSO_KERNEL_URL=file:./local-kernel.db
TURSO_KERNEL_TOKEN=
# Codice di invito condiviso con la cerchia
INVITE_CODE=cambiami
# Token per la pagina admin lineage
ADMIN_TOKEN=cambiami-admin
```

- [ ] **Step 4: Creare `vitest.config.ts`**

```ts
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/kernel/**/*.test.ts'],
    globals: true,
  },
})
```

- [ ] **Step 5: Creare root layout, globals, entry placeholder e health route**

`app/globals.css`:
```css
:root { color-scheme: light dark; }
* { box-sizing: border-box; }
body { margin: 0; font-family: system-ui, sans-serif; }
```

`app/layout.tsx`:
```tsx
import './globals.css'
import type { ReactNode } from 'react'

export const metadata = { title: 'Esperimento' }

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="it">
      <body>{children}</body>
    </html>
  )
}
```

`app/page.tsx` (placeholder, sostituito nel Task 10):
```tsx
export default function Home() {
  return <main>Esperimento in avvio…</main>
}
```

`app/api/health/route.ts`:
```ts
export const runtime = 'nodejs'

export async function GET() {
  return Response.json({ ok: true })
}
```

- [ ] **Step 6: Scrivere lo smoke test**

`tests/kernel/smoke.test.ts`:
```ts
import { describe, it, expect } from 'vitest'

describe('scaffold', () => {
  it('l\'ambiente di test è vivo', () => {
    expect(1 + 1).toBe(2)
  })
})
```

- [ ] **Step 7: Installare, verificare test e build**

Run:
```bash
npm install
npx playwright install chromium
npm test
```
Expected: lo smoke test passa (1 file, 1 test PASS).

Run:
```bash
npm run build
```
Expected: build Next completa senza errori; `/api/health` compilato come route.

- [ ] **Step 8: Commit**

```bash
git init
git add -A
git commit -m "chore: scaffold Next.js + Vitest + Playwright, health check"
```

---

## Task 2: Schema DB kernel + client + seed genesi

**Files:**
- Create: `lib/kernel/schema.ts`, `lib/kernel/db.ts`, `tests/kernel/helpers/testdb.ts`
- Test: `tests/kernel/db.test.ts`

**Interfaces:**
- Consumes: `@libsql/client`
- Produces:
  - `KERNEL_DDL: string` (schema.ts)
  - `createKernelClient(url?: string, authToken?: string): Client`
  - `getDb(): Client` (singleton, legge env)
  - `initSchema(client: Client): Promise<void>` (crea tabelle idempotente + chiama `seedGenesis`)
  - `seedGenesis(client: Client): Promise<void>` (inserisce ramo `rosso` alive e generazione 0 se assenti)
  - Test helper: `makeTestDb(): Promise<{ client: Client; cleanup: () => void }>`

- [ ] **Step 1: Scrivere il test DB (fallirà)**

`tests/kernel/helpers/testdb.ts`:
```ts
import { createClient, type Client } from '@libsql/client'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { rmSync } from 'node:fs'

export async function makeTestDb(): Promise<{ client: Client; cleanup: () => void }> {
  const file = join(tmpdir(), `exp-${randomUUID()}.db`)
  const client = createClient({ url: `file:${file}` })
  return {
    client,
    cleanup: () => {
      client.close()
      for (const suffix of ['', '-shm', '-wal']) {
        try { rmSync(`${file}${suffix}`, { force: true }) } catch {}
      }
    },
  }
}
```

`tests/kernel/db.test.ts`:
```ts
import { describe, it, expect, afterEach } from 'vitest'
import { initSchema, seedGenesis } from '@/lib/kernel/db'
import { makeTestDb } from './helpers/testdb'

let teardown: (() => void) | null = null
afterEach(() => { teardown?.(); teardown = null })

describe('schema kernel', () => {
  it('initSchema crea le tabelle attese', async () => {
    const { client, cleanup } = await makeTestDb(); teardown = cleanup
    await initSchema(client)
    const res = await client.execute(
      "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"
    )
    const names = res.rows.map((r) => r.name)
    expect(names).toEqual(
      expect.arrayContaining(['branches', 'events', 'generations', 'sessions', 'users'])
    )
  })

  it('seedGenesis crea il ramo rosso e la generazione 0, idempotente', async () => {
    const { client, cleanup } = await makeTestDb(); teardown = cleanup
    await initSchema(client)
    await seedGenesis(client) // seconda chiamata: non deve duplicare
    const branches = await client.execute('SELECT id, status, current_generation FROM branches')
    expect(branches.rows).toHaveLength(1)
    expect(branches.rows[0].id).toBe('rosso')
    expect(branches.rows[0].status).toBe('alive')
    expect(Number(branches.rows[0].current_generation)).toBe(0)
    const gens = await client.execute('SELECT branch_id, number, model FROM generations')
    expect(gens.rows).toHaveLength(1)
    expect(gens.rows[0].number).toBe(0)
    expect(gens.rows[0].model).toBe('seed')
  })
})
```

- [ ] **Step 2: Eseguire il test — deve fallire**

Run: `npm test -- db.test.ts`
Expected: FAIL con "Cannot find module '@/lib/kernel/db'".

- [ ] **Step 3: Scrivere `schema.ts`**

`lib/kernel/schema.ts`:
```ts
export const KERNEL_DDL = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  nickname TEXT NOT NULL UNIQUE,
  pin_hash TEXT NOT NULL,
  pin_salt TEXT NOT NULL,
  sex TEXT NOT NULL,
  age_band TEXT NOT NULL,
  education TEXT NOT NULL,
  profession TEXT NOT NULL,
  consent_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS branches (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'alive',
  parent_id TEXT,
  born_generation INTEGER NOT NULL DEFAULT 0,
  current_generation INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  archived_at INTEGER
);

CREATE TABLE IF NOT EXISTS generations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  branch_id TEXT NOT NULL,
  number INTEGER NOT NULL,
  model TEXT NOT NULL,
  changelog TEXT,
  metrics_json TEXT,
  screenshot_path TEXT,
  deploy_url TEXT,
  status TEXT NOT NULL DEFAULT 'alive',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  branch_id TEXT,
  generation INTEGER,
  started_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  branch_id TEXT,
  generation INTEGER,
  type TEXT NOT NULL,
  selector TEXT,
  text TEXT,
  x INTEGER,
  y INTEGER,
  path TEXT,
  meta TEXT,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_events_branch_day ON events(branch_id, created_at);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
`
```

- [ ] **Step 4: Scrivere `db.ts`**

`lib/kernel/db.ts`:
```ts
import { createClient, type Client } from '@libsql/client'
import { KERNEL_DDL } from './schema'

let singleton: Client | null = null

export function createKernelClient(url?: string, authToken?: string): Client {
  const resolvedUrl = url ?? process.env.TURSO_KERNEL_URL
  if (!resolvedUrl) throw new Error('TURSO_KERNEL_URL non impostata')
  return createClient({ url: resolvedUrl, authToken: authToken ?? process.env.TURSO_KERNEL_TOKEN })
}

export function getDb(): Client {
  if (!singleton) singleton = createKernelClient()
  return singleton
}

export async function initSchema(client: Client): Promise<void> {
  await client.executeMultiple(KERNEL_DDL)
  await seedGenesis(client)
}

export async function seedGenesis(client: Client): Promise<void> {
  const now = Date.now()
  const existing = await client.execute({
    sql: 'SELECT id FROM branches WHERE id = ?',
    args: ['rosso'],
  })
  if (existing.rows.length > 0) return
  await client.batch(
    [
      {
        sql: `INSERT INTO branches (id, status, parent_id, born_generation, current_generation, created_at)
              VALUES (?, 'alive', NULL, 0, 0, ?)`,
        args: ['rosso', now],
      },
      {
        sql: `INSERT INTO generations (branch_id, number, model, changelog, created_at)
              VALUES (?, 0, 'seed', 'Seme iniziale: 3 elementi neutri.', ?)`,
        args: ['rosso', now],
      },
    ],
    'write'
  )
}
```

- [ ] **Step 5: Eseguire i test — devono passare**

Run: `npm test -- db.test.ts`
Expected: PASS (2 test).

- [ ] **Step 6: Commit**

```bash
git add lib/kernel/schema.ts lib/kernel/db.ts tests/kernel/db.test.ts tests/kernel/helpers/testdb.ts
git commit -m "feat(kernel): schema DB, client libSQL e seed genesi"
```

---

## Task 3: Generazione id/token + hashing PIN

**Files:**
- Create: `lib/kernel/ids.ts`, `lib/kernel/auth.ts`
- Test: `tests/kernel/ids.test.ts`, `tests/kernel/auth.test.ts`

**Interfaces:**
- Consumes: `node:crypto`
- Produces:
  - `newId(): string` (UUID v4)
  - `newToken(): string` (token url-safe, ~32 char)
  - `hashPin(pin: string): { hash: string; salt: string }`
  - `verifyPin(pin: string, hash: string, salt: string): boolean`

- [ ] **Step 1: Scrivere i test (falliranno)**

`tests/kernel/ids.test.ts`:
```ts
import { describe, it, expect } from 'vitest'
import { newId, newToken } from '@/lib/kernel/ids'

describe('ids', () => {
  it('newId genera UUID distinti in formato v4', () => {
    const a = newId(); const b = newId()
    expect(a).not.toBe(b)
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  })
  it('newToken genera token url-safe distinti', () => {
    const a = newToken(); const b = newToken()
    expect(a).not.toBe(b)
    expect(a).toMatch(/^[A-Za-z0-9_-]+$/)
    expect(a.length).toBeGreaterThanOrEqual(24)
  })
})
```

`tests/kernel/auth.test.ts`:
```ts
import { describe, it, expect } from 'vitest'
import { hashPin, verifyPin } from '@/lib/kernel/auth'

describe('auth PIN', () => {
  it('verifyPin accetta il PIN corretto', () => {
    const { hash, salt } = hashPin('1234')
    expect(verifyPin('1234', hash, salt)).toBe(true)
  })
  it('verifyPin rifiuta il PIN sbagliato', () => {
    const { hash, salt } = hashPin('1234')
    expect(verifyPin('0000', hash, salt)).toBe(false)
  })
  it('salt diversi producono hash diversi per lo stesso PIN', () => {
    const a = hashPin('1234'); const b = hashPin('1234')
    expect(a.hash).not.toBe(b.hash)
  })
})
```

- [ ] **Step 2: Eseguire i test — devono fallire**

Run: `npm test -- ids.test.ts auth.test.ts`
Expected: FAIL con "Cannot find module".

- [ ] **Step 3: Implementare `ids.ts` e `auth.ts`**

`lib/kernel/ids.ts`:
```ts
import { randomUUID, randomBytes } from 'node:crypto'

export function newId(): string {
  return randomUUID()
}

export function newToken(): string {
  return randomBytes(24).toString('base64url')
}
```

`lib/kernel/auth.ts`:
```ts
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'

const KEYLEN = 64

export function hashPin(pin: string): { hash: string; salt: string } {
  const salt = randomBytes(16).toString('hex')
  const hash = scryptSync(pin, salt, KEYLEN).toString('hex')
  return { hash, salt }
}

export function verifyPin(pin: string, hash: string, salt: string): boolean {
  const candidate = scryptSync(pin, salt, KEYLEN)
  const known = Buffer.from(hash, 'hex')
  if (candidate.length !== known.length) return false
  return timingSafeEqual(candidate, known)
}
```

- [ ] **Step 4: Eseguire i test — devono passare**

Run: `npm test -- ids.test.ts auth.test.ts`
Expected: PASS (5 test).

- [ ] **Step 5: Commit**

```bash
git add lib/kernel/ids.ts lib/kernel/auth.ts tests/kernel/ids.test.ts tests/kernel/auth.test.ts
git commit -m "feat(kernel): generazione id/token e hashing PIN (scrypt)"
```

---

## Task 4: Enum demografici + utenti

**Files:**
- Create: `lib/kernel/enums.ts`, `lib/kernel/users.ts`
- Test: `tests/kernel/enums.test.ts`, `tests/kernel/users.test.ts`

**Interfaces:**
- Consumes: `getDb`/client libSQL, `newId`, `hashPin`
- Produces:
  - `SEX`, `AGE_BANDS`, `EDUCATION`, `PROFESSION`: `readonly string[]`
  - `isValidDemographics(d: DemographicsInput): boolean`
  - `type DemographicsInput = { sex: string; ageBand: string; education: string; profession: string }`
  - `type NewUser = DemographicsInput & { nickname: string; pin: string }`
  - `createUser(client: Client, u: NewUser): Promise<{ id: string }>` (lancia `NicknameTakenError` se il nickname esiste)
  - `getUserByNickname(client: Client, nickname: string): Promise<UserRow | null>`
  - `type UserRow = { id: string; nickname: string; pin_hash: string; pin_salt: string }`
  - `class NicknameTakenError extends Error`

- [ ] **Step 1: Scrivere i test (falliranno)**

`tests/kernel/enums.test.ts`:
```ts
import { describe, it, expect } from 'vitest'
import { isValidDemographics, SEX, AGE_BANDS } from '@/lib/kernel/enums'

describe('enums demografici', () => {
  it('accetta valori validi', () => {
    expect(isValidDemographics({
      sex: SEX[0], ageBand: AGE_BANDS[0], education: 'diploma', profession: 'studente',
    })).toBe(true)
  })
  it('rifiuta un valore fuori lista', () => {
    expect(isValidDemographics({
      sex: 'xyz', ageBand: AGE_BANDS[0], education: 'diploma', profession: 'studente',
    })).toBe(false)
  })
  it('rifiuta campi mancanti', () => {
    expect(isValidDemographics({ sex: SEX[0], ageBand: '', education: '', profession: '' })).toBe(false)
  })
})
```

`tests/kernel/users.test.ts`:
```ts
import { describe, it, expect, afterEach } from 'vitest'
import { initSchema } from '@/lib/kernel/db'
import { createUser, getUserByNickname, NicknameTakenError } from '@/lib/kernel/users'
import { verifyPin } from '@/lib/kernel/auth'
import { makeTestDb } from './helpers/testdb'

let teardown: (() => void) | null = null
afterEach(() => { teardown?.(); teardown = null })

const base = { sex: 'F', ageBand: '25-34', education: 'laurea triennale', profession: 'studente' }

describe('users', () => {
  it('createUser crea un utente recuperabile con PIN verificabile', async () => {
    const { client, cleanup } = await makeTestDb(); teardown = cleanup
    await initSchema(client)
    const { id } = await createUser(client, { ...base, nickname: 'ada', pin: '1234' })
    expect(id).toBeTruthy()
    const row = await getUserByNickname(client, 'ada')
    expect(row?.nickname).toBe('ada')
    expect(verifyPin('1234', row!.pin_hash, row!.pin_salt)).toBe(true)
  })

  it('nickname duplicato lancia NicknameTakenError', async () => {
    const { client, cleanup } = await makeTestDb(); teardown = cleanup
    await initSchema(client)
    await createUser(client, { ...base, nickname: 'ada', pin: '1234' })
    await expect(createUser(client, { ...base, nickname: 'ada', pin: '9999' }))
      .rejects.toBeInstanceOf(NicknameTakenError)
  })

  it('getUserByNickname ritorna null se assente', async () => {
    const { client, cleanup } = await makeTestDb(); teardown = cleanup
    await initSchema(client)
    expect(await getUserByNickname(client, 'nessuno')).toBeNull()
  })
})
```

- [ ] **Step 2: Eseguire i test — devono fallire**

Run: `npm test -- enums.test.ts users.test.ts`
Expected: FAIL con "Cannot find module".

- [ ] **Step 3: Implementare `enums.ts`**

`lib/kernel/enums.ts`:
```ts
export const SEX = ['F', 'M', 'altro', 'preferisco non dire'] as const
export const AGE_BANDS = ['18-24', '25-34', '35-44', '45-54', '55-64', '65+'] as const
export const EDUCATION = [
  'licenza media', 'diploma', 'laurea triennale', 'laurea magistrale', 'dottorato', 'altro',
] as const
export const PROFESSION = [
  'studente', 'tecnico/IT', 'sanità', 'istruzione', 'commercio/servizi',
  'impiegato/ufficio', 'manuale/artigiano', 'creativo/design',
  'manager/imprenditore', 'non occupato', 'altro',
] as const

export type DemographicsInput = {
  sex: string
  ageBand: string
  education: string
  profession: string
}

export function isValidDemographics(d: DemographicsInput): boolean {
  return (
    (SEX as readonly string[]).includes(d.sex) &&
    (AGE_BANDS as readonly string[]).includes(d.ageBand) &&
    (EDUCATION as readonly string[]).includes(d.education) &&
    (PROFESSION as readonly string[]).includes(d.profession)
  )
}
```

- [ ] **Step 4: Implementare `users.ts`**

`lib/kernel/users.ts`:
```ts
import type { Client } from '@libsql/client'
import { newId } from './ids'
import { hashPin } from './auth'
import type { DemographicsInput } from './enums'

export class NicknameTakenError extends Error {
  constructor(nickname: string) {
    super(`Nickname già in uso: ${nickname}`)
    this.name = 'NicknameTakenError'
  }
}

export type NewUser = DemographicsInput & { nickname: string; pin: string }
export type UserRow = { id: string; nickname: string; pin_hash: string; pin_salt: string }

export async function createUser(client: Client, u: NewUser): Promise<{ id: string }> {
  const existing = await client.execute({
    sql: 'SELECT id FROM users WHERE nickname = ?',
    args: [u.nickname],
  })
  if (existing.rows.length > 0) throw new NicknameTakenError(u.nickname)

  const id = newId()
  const { hash, salt } = hashPin(u.pin)
  const now = Date.now()
  await client.execute({
    sql: `INSERT INTO users
          (id, nickname, pin_hash, pin_salt, sex, age_band, education, profession, consent_at, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [id, u.nickname, hash, salt, u.sex, u.ageBand, u.education, u.profession, now, now],
  })
  return { id }
}

export async function getUserByNickname(client: Client, nickname: string): Promise<UserRow | null> {
  const res = await client.execute({
    sql: 'SELECT id, nickname, pin_hash, pin_salt FROM users WHERE nickname = ?',
    args: [nickname],
  })
  if (res.rows.length === 0) return null
  const r = res.rows[0]
  return {
    id: String(r.id),
    nickname: String(r.nickname),
    pin_hash: String(r.pin_hash),
    pin_salt: String(r.pin_salt),
  }
}
```

- [ ] **Step 5: Eseguire i test — devono passare**

Run: `npm test -- enums.test.ts users.test.ts`
Expected: PASS (6 test).

- [ ] **Step 6: Commit**

```bash
git add lib/kernel/enums.ts lib/kernel/users.ts tests/kernel/enums.test.ts tests/kernel/users.test.ts
git commit -m "feat(kernel): enum demografici e gestione utenti"
```

---

## Task 5: Sessioni (data-access) + cookie glue

**Files:**
- Create: `lib/kernel/sessions.ts`, `lib/kernel/session-cookie.ts`
- Test: `tests/kernel/sessions.test.ts`

**Interfaces:**
- Consumes: client libSQL, `newToken`, `branches` (current_generation)
- Produces:
  - `createSession(client: Client, userId: string): Promise<string>` (ritorna il token)
  - `getSession(client: Client, token: string): Promise<SessionRow | null>`
  - `touchSession(client: Client, token: string): Promise<void>` (aggiorna last_seen_at)
  - `setSessionBranch(client: Client, token: string, branchId: string, generation: number): Promise<void>`
  - `type SessionRow = { id: string; user_id: string; branch_id: string | null; generation: number | null }`
  - `SESSION_COOKIE = 'exp_sid'` (session-cookie.ts)
  - `setSessionCookie(token: string): Promise<void>`
  - `readSessionCookie(): Promise<string | null>`
  - `clearSessionCookie(): Promise<void>`

- [ ] **Step 1: Scrivere il test dei data-access (fallirà)**

`tests/kernel/sessions.test.ts`:
```ts
import { describe, it, expect, afterEach } from 'vitest'
import { initSchema } from '@/lib/kernel/db'
import { createUser } from '@/lib/kernel/users'
import { createSession, getSession, touchSession, setSessionBranch } from '@/lib/kernel/sessions'
import { makeTestDb } from './helpers/testdb'

let teardown: (() => void) | null = null
afterEach(() => { teardown?.(); teardown = null })

const base = { sex: 'M', ageBand: '35-44', education: 'diploma', profession: 'tecnico/IT' }

async function setup() {
  const { client, cleanup } = await makeTestDb()
  await initSchema(client)
  const { id } = await createUser(client, { ...base, nickname: 'turing', pin: '1111' })
  return { client, cleanup, userId: id }
}

describe('sessions', () => {
  it('createSession + getSession recupera la sessione', async () => {
    const { client, cleanup, userId } = await setup(); teardown = cleanup
    const token = await createSession(client, userId)
    const s = await getSession(client, token)
    expect(s?.user_id).toBe(userId)
    expect(s?.branch_id).toBeNull()
  })

  it('setSessionBranch imposta ramo e generazione', async () => {
    const { client, cleanup, userId } = await setup(); teardown = cleanup
    const token = await createSession(client, userId)
    await setSessionBranch(client, token, 'rosso', 0)
    const s = await getSession(client, token)
    expect(s?.branch_id).toBe('rosso')
    expect(s?.generation).toBe(0)
  })

  it('touchSession aggiorna last_seen_at', async () => {
    const { client, cleanup, userId } = await setup(); teardown = cleanup
    const token = await createSession(client, userId)
    const before = await client.execute({ sql: 'SELECT last_seen_at FROM sessions WHERE id = ?', args: [token] })
    await new Promise((r) => setTimeout(r, 5))
    await touchSession(client, token)
    const after = await client.execute({ sql: 'SELECT last_seen_at FROM sessions WHERE id = ?', args: [token] })
    expect(Number(after.rows[0].last_seen_at)).toBeGreaterThanOrEqual(Number(before.rows[0].last_seen_at))
  })

  it('getSession ritorna null per token sconosciuto', async () => {
    const { client, cleanup } = await setup(); teardown = cleanup
    expect(await getSession(client, 'nope')).toBeNull()
  })
})
```

- [ ] **Step 2: Eseguire il test — deve fallire**

Run: `npm test -- sessions.test.ts`
Expected: FAIL con "Cannot find module '@/lib/kernel/sessions'".

- [ ] **Step 3: Implementare `sessions.ts`**

`lib/kernel/sessions.ts`:
```ts
import type { Client } from '@libsql/client'
import { newToken } from './ids'

export type SessionRow = {
  id: string
  user_id: string
  branch_id: string | null
  generation: number | null
}

export async function createSession(client: Client, userId: string): Promise<string> {
  const token = newToken()
  const now = Date.now()
  await client.execute({
    sql: `INSERT INTO sessions (id, user_id, branch_id, generation, started_at, last_seen_at)
          VALUES (?, ?, NULL, NULL, ?, ?)`,
    args: [token, userId, now, now],
  })
  return token
}

export async function getSession(client: Client, token: string): Promise<SessionRow | null> {
  const res = await client.execute({
    sql: 'SELECT id, user_id, branch_id, generation FROM sessions WHERE id = ?',
    args: [token],
  })
  if (res.rows.length === 0) return null
  const r = res.rows[0]
  return {
    id: String(r.id),
    user_id: String(r.user_id),
    branch_id: r.branch_id === null ? null : String(r.branch_id),
    generation: r.generation === null ? null : Number(r.generation),
  }
}

export async function touchSession(client: Client, token: string): Promise<void> {
  await client.execute({
    sql: 'UPDATE sessions SET last_seen_at = ? WHERE id = ?',
    args: [Date.now(), token],
  })
}

export async function setSessionBranch(
  client: Client, token: string, branchId: string, generation: number
): Promise<void> {
  await client.execute({
    sql: 'UPDATE sessions SET branch_id = ?, generation = ? WHERE id = ?',
    args: [branchId, generation, token],
  })
}
```

- [ ] **Step 4: Implementare `session-cookie.ts`**

`lib/kernel/session-cookie.ts`:
```ts
import { cookies } from 'next/headers'

export const SESSION_COOKIE = 'exp_sid'
const MAX_AGE = 60 * 60 * 24 * 365

export async function setSessionCookie(token: string): Promise<void> {
  const c = await cookies()
  c.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: MAX_AGE,
  })
}

export async function readSessionCookie(): Promise<string | null> {
  const c = await cookies()
  return c.get(SESSION_COOKIE)?.value ?? null
}

export async function clearSessionCookie(): Promise<void> {
  const c = await cookies()
  c.delete(SESSION_COOKIE)
}
```

- [ ] **Step 5: Eseguire il test — deve passare**

Run: `npm test -- sessions.test.ts`
Expected: PASS (4 test). (`session-cookie.ts` è glue Next, coperto dai test e2e.)

- [ ] **Step 6: Commit**

```bash
git add lib/kernel/sessions.ts lib/kernel/session-cookie.ts tests/kernel/sessions.test.ts
git commit -m "feat(kernel): sessioni (data-access) e cookie di sessione"
```

---

## Task 6: Query rami + contratto DB-per-ramo

**Files:**
- Create: `lib/kernel/branches.ts`, `lib/kernel/branch-db.ts`
- Test: `tests/kernel/branches.test.ts`, `tests/kernel/branch-db.test.ts`

**Interfaces:**
- Consumes: client libSQL
- Produces:
  - `listAliveBranches(client: Client): Promise<BranchRow[]>`
  - `getBranch(client: Client, id: string): Promise<BranchRow | null>`
  - `type BranchRow = { id: string; status: string; current_generation: number; parent_id: string | null }`
  - `branchDbEnvNames(branchId: string): { urlVar: string; tokenVar: string }`
  - `getBranchDb(branchId: string): Client` (lancia `BranchDbNotProvisionedError` se le env mancano)
  - `class BranchDbNotProvisionedError extends Error`

- [ ] **Step 1: Scrivere i test (falliranno)**

`tests/kernel/branches.test.ts`:
```ts
import { describe, it, expect, afterEach } from 'vitest'
import { initSchema } from '@/lib/kernel/db'
import { listAliveBranches, getBranch } from '@/lib/kernel/branches'
import { makeTestDb } from './helpers/testdb'

let teardown: (() => void) | null = null
afterEach(() => { teardown?.(); teardown = null })

describe('branches', () => {
  it('listAliveBranches ritorna solo i rami alive', async () => {
    const { client, cleanup } = await makeTestDb(); teardown = cleanup
    await initSchema(client) // seed: rosso alive
    await client.execute({
      sql: `INSERT INTO branches (id, status, born_generation, current_generation, created_at)
            VALUES ('blu', 'archived', 3, 5, ?)`,
      args: [Date.now()],
    })
    const alive = await listAliveBranches(client)
    expect(alive.map((b) => b.id)).toEqual(['rosso'])
  })

  it('getBranch ritorna il ramo con la generazione corrente', async () => {
    const { client, cleanup } = await makeTestDb(); teardown = cleanup
    await initSchema(client)
    const b = await getBranch(client, 'rosso')
    expect(b?.current_generation).toBe(0)
    expect(await getBranch(client, 'inesistente')).toBeNull()
  })
})
```

`tests/kernel/branch-db.test.ts`:
```ts
import { describe, it, expect, afterEach } from 'vitest'
import { branchDbEnvNames, getBranchDb, BranchDbNotProvisionedError } from '@/lib/kernel/branch-db'

const saved = { ...process.env }
afterEach(() => { process.env = { ...saved } })

describe('branch-db (contratto)', () => {
  it('deriva i nomi delle env var per convenzione', () => {
    expect(branchDbEnvNames('rosso')).toEqual({
      urlVar: 'TURSO_BRANCH_ROSSO_URL',
      tokenVar: 'TURSO_BRANCH_ROSSO_TOKEN',
    })
  })
  it('getBranchDb lancia se le env non sono impostate', () => {
    delete process.env.TURSO_BRANCH_ROSSO_URL
    expect(() => getBranchDb('rosso')).toThrow(BranchDbNotProvisionedError)
  })
  it('getBranchDb costruisce un client quando le env ci sono', () => {
    process.env.TURSO_BRANCH_ROSSO_URL = 'file:./branch-rosso.db'
    const client = getBranchDb('rosso')
    expect(typeof client.execute).toBe('function')
    client.close()
  })
})
```

- [ ] **Step 2: Eseguire i test — devono fallire**

Run: `npm test -- branches.test.ts branch-db.test.ts`
Expected: FAIL con "Cannot find module".

- [ ] **Step 3: Implementare `branches.ts`**

`lib/kernel/branches.ts`:
```ts
import type { Client } from '@libsql/client'

export type BranchRow = {
  id: string
  status: string
  current_generation: number
  parent_id: string | null
}

function toBranch(r: Record<string, unknown>): BranchRow {
  return {
    id: String(r.id),
    status: String(r.status),
    current_generation: Number(r.current_generation),
    parent_id: r.parent_id === null ? null : String(r.parent_id),
  }
}

export async function listAliveBranches(client: Client): Promise<BranchRow[]> {
  const res = await client.execute(
    `SELECT id, status, current_generation, parent_id
     FROM branches WHERE status = 'alive' ORDER BY created_at`
  )
  return res.rows.map((r) => toBranch(r as Record<string, unknown>))
}

export async function getBranch(client: Client, id: string): Promise<BranchRow | null> {
  const res = await client.execute({
    sql: `SELECT id, status, current_generation, parent_id FROM branches WHERE id = ?`,
    args: [id],
  })
  if (res.rows.length === 0) return null
  return toBranch(res.rows[0] as Record<string, unknown>)
}
```

- [ ] **Step 4: Implementare `branch-db.ts`**

`lib/kernel/branch-db.ts`:
```ts
import { createClient, type Client } from '@libsql/client'

export class BranchDbNotProvisionedError extends Error {
  constructor(branchId: string) {
    super(`DB del ramo non provisionato: ${branchId}`)
    this.name = 'BranchDbNotProvisionedError'
  }
}

export function branchDbEnvNames(branchId: string): { urlVar: string; tokenVar: string } {
  const key = branchId.toUpperCase()
  return { urlVar: `TURSO_BRANCH_${key}_URL`, tokenVar: `TURSO_BRANCH_${key}_TOKEN` }
}

export function getBranchDb(branchId: string): Client {
  const { urlVar, tokenVar } = branchDbEnvNames(branchId)
  const url = process.env[urlVar]
  if (!url) throw new BranchDbNotProvisionedError(branchId)
  return createClient({ url, authToken: process.env[tokenVar] })
}
```

- [ ] **Step 5: Eseguire i test — devono passare**

Run: `npm test -- branches.test.ts branch-db.test.ts`
Expected: PASS (5 test).

- [ ] **Step 6: Commit**

```bash
git add lib/kernel/branches.ts lib/kernel/branch-db.ts tests/kernel/branches.test.ts tests/kernel/branch-db.test.ts
git commit -m "feat(kernel): query rami e contratto DB-per-ramo"
```

---

## Task 7: Telemetria lato server (validazione + ingestione)

**Files:**
- Create: `lib/kernel/telemetry.ts`, `app/api/telemetry/route.ts`
- Test: `tests/kernel/telemetry.test.ts`

**Interfaces:**
- Consumes: client libSQL, `newId`, `getDb`, `readSessionCookie`, `getSession`, `touchSession`
- Produces:
  - `EVENT_TYPES = ['pageview','click','input','scroll','heartbeat','error'] as const`
  - `type RawEvent = { type: string; selector?: string; text?: string; x?: number; y?: number; path?: string; meta?: Record<string, unknown> }`
  - `validateEvent(input: unknown): RawEvent | null` (ritorna evento normalizzato o null; per `input` **azzera sempre `text`** e sposta la lunghezza in `meta.len`)
  - `type EventContext = { sessionId: string; userId: string; branchId: string | null; generation: number | null }`
  - `insertEvents(client: Client, ctx: EventContext, events: RawEvent[]): Promise<number>` (ritorna il n. di eventi inseriti)

- [ ] **Step 1: Scrivere il test (fallirà)**

`tests/kernel/telemetry.test.ts`:
```ts
import { describe, it, expect, afterEach } from 'vitest'
import { initSchema } from '@/lib/kernel/db'
import { validateEvent, insertEvents } from '@/lib/kernel/telemetry'
import { makeTestDb } from './helpers/testdb'

let teardown: (() => void) | null = null
afterEach(() => { teardown?.(); teardown = null })

describe('validateEvent', () => {
  it('accetta un click valido', () => {
    const e = validateEvent({ type: 'click', selector: 'button', text: 'ciao', x: 10, y: 20 })
    expect(e).toMatchObject({ type: 'click', selector: 'button', text: 'ciao' })
  })
  it('rifiuta un tipo sconosciuto', () => {
    expect(validateEvent({ type: 'teleport' })).toBeNull()
  })
  it('rifiuta input non-oggetto', () => {
    expect(validateEvent(null)).toBeNull()
    expect(validateEvent('x')).toBeNull()
  })
  it('per gli eventi input azzera il testo e salva solo la lunghezza (privacy)', () => {
    const e = validateEvent({ type: 'input', selector: 'input#a', text: 'segreto' })
    expect(e?.text).toBeNull()
    expect(e?.meta).toMatchObject({ len: 7 })
  })
})

describe('insertEvents', () => {
  it('inserisce eventi validi con il contesto e ignora quelli nulli', async () => {
    const { client, cleanup } = await makeTestDb(); teardown = cleanup
    await initSchema(client)
    const ctx = { sessionId: 's1', userId: 'u1', branchId: 'rosso', generation: 0 }
    const n = await insertEvents(client, ctx, [
      { type: 'pageview', path: '/b/rosso' },
      { type: 'click', selector: 'button', text: 'x' },
    ])
    expect(n).toBe(2)
    const rows = await client.execute('SELECT type, branch_id, generation, user_id FROM events ORDER BY type')
    expect(rows.rows).toHaveLength(2)
    expect(rows.rows[0].branch_id).toBe('rosso')
    expect(rows.rows[0].user_id).toBe('u1')
  })
})
```

- [ ] **Step 2: Eseguire il test — deve fallire**

Run: `npm test -- telemetry.test.ts`
Expected: FAIL con "Cannot find module '@/lib/kernel/telemetry'".

- [ ] **Step 3: Implementare `telemetry.ts`**

`lib/kernel/telemetry.ts`:
```ts
import type { Client } from '@libsql/client'
import { newId } from './ids'

export const EVENT_TYPES = ['pageview', 'click', 'input', 'scroll', 'heartbeat', 'error'] as const
export type EventType = (typeof EVENT_TYPES)[number]

export type RawEvent = {
  type: string
  selector?: string
  text?: string | null
  x?: number
  y?: number
  path?: string
  meta?: Record<string, unknown>
}

export type EventContext = {
  sessionId: string
  userId: string
  branchId: string | null
  generation: number | null
}

const MAX_TEXT = 120

function asNumber(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? Math.trunc(v) : undefined
}

function asString(v: unknown, max: number): string | undefined {
  return typeof v === 'string' ? v.slice(0, max) : undefined
}

export function validateEvent(input: unknown): RawEvent | null {
  if (typeof input !== 'object' || input === null) return null
  const o = input as Record<string, unknown>
  const type = o.type
  if (typeof type !== 'string' || !(EVENT_TYPES as readonly string[]).includes(type)) return null

  const ev: RawEvent = { type }
  const selector = asString(o.selector, 300)
  if (selector) ev.selector = selector
  const path = asString(o.path, 300)
  if (path) ev.path = path
  const x = asNumber(o.x); if (x !== undefined) ev.x = x
  const y = asNumber(o.y); if (y !== undefined) ev.y = y

  const meta = (typeof o.meta === 'object' && o.meta !== null) ? { ...(o.meta as Record<string, unknown>) } : {}

  if (type === 'input') {
    // PRIVACY: mai memorizzare il contenuto digitato.
    const raw = typeof o.text === 'string' ? o.text : ''
    meta.len = raw.length
    ev.text = null
  } else {
    const text = asString(o.text, MAX_TEXT)
    if (text) ev.text = text
  }

  if (Object.keys(meta).length > 0) ev.meta = meta
  return ev
}

export async function insertEvents(
  client: Client, ctx: EventContext, events: RawEvent[]
): Promise<number> {
  const valid = events.map(validateEvent).filter((e): e is RawEvent => e !== null)
  if (valid.length === 0) return 0
  const now = Date.now()
  await client.batch(
    valid.map((e) => ({
      sql: `INSERT INTO events
            (id, session_id, user_id, branch_id, generation, type, selector, text, x, y, path, meta, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        newId(), ctx.sessionId, ctx.userId, ctx.branchId, ctx.generation,
        e.type, e.selector ?? null, e.text ?? null,
        e.x ?? null, e.y ?? null, e.path ?? null,
        e.meta ? JSON.stringify(e.meta) : null, now,
      ],
    })),
    'write'
  )
  return valid.length
}
```

- [ ] **Step 4: Implementare l'endpoint `/api/telemetry`**

`app/api/telemetry/route.ts`:
```ts
import { getDb } from '@/lib/kernel/db'
import { readSessionCookie } from '@/lib/kernel/session-cookie'
import { getSession, touchSession } from '@/lib/kernel/sessions'
import { insertEvents } from '@/lib/kernel/telemetry'

export const runtime = 'nodejs'

export async function POST(req: Request) {
  const token = await readSessionCookie()
  if (!token) return new Response(null, { status: 204 }) // niente sessione: silenzioso

  const db = getDb()
  const session = await getSession(db, token)
  if (!session) return new Response(null, { status: 204 })

  let body: unknown
  try { body = await req.json() } catch { return new Response(null, { status: 400 }) }
  const events = (typeof body === 'object' && body !== null && Array.isArray((body as { events?: unknown }).events))
    ? (body as { events: unknown[] }).events
    : []

  await insertEvents(db, {
    sessionId: session.id,
    userId: session.user_id,
    branchId: session.branch_id,
    generation: session.generation,
  }, events as never[])

  await touchSession(db, token)
  return new Response(null, { status: 204 })
}
```

- [ ] **Step 5: Eseguire il test — deve passare**

Run: `npm test -- telemetry.test.ts`
Expected: PASS (6 test).

- [ ] **Step 6: Commit**

```bash
git add lib/kernel/telemetry.ts app/api/telemetry/route.ts tests/kernel/telemetry.test.ts
git commit -m "feat(kernel): telemetria server con validazione, privacy e ingestione"
```

---

## Task 8: Telemetria lato client (provider + helper puri)

**Files:**
- Create: `lib/kernel/telemetry-client.ts`, `app/TelemetryProvider.tsx`
- Modify: `app/layout.tsx` (montare `<TelemetryProvider>`)
- Test: `tests/kernel/telemetry-client.test.ts`

**Interfaces:**
- Consumes: helper puri; POST verso `/api/telemetry`
- Produces:
  - `buildSelector(el: Element): string` (path CSS breve, max 5 antenati, preferisce `#id`)
  - `isProtectedInput(el: Element): boolean` (true per `input[type=password]`, `[data-private]`)
  - `throttle<T extends (...a: never[]) => void>(fn: T, ms: number): T`
  - `<TelemetryProvider>` client component (nessun prop) montato nel root layout

- [ ] **Step 1: Configurare Vitest per l'ambiente DOM su questo file + scrivere il test (fallirà)**

`tests/kernel/telemetry-client.test.ts`:
```ts
// @vitest-environment happy-dom
import { describe, it, expect, vi } from 'vitest'
import { buildSelector, isProtectedInput, throttle } from '@/lib/kernel/telemetry-client'

describe('buildSelector', () => {
  it('usa l\'id quando presente', () => {
    document.body.innerHTML = '<div><button id="go">vai</button></div>'
    const el = document.getElementById('go')!
    expect(buildSelector(el)).toContain('#go')
  })
  it('genera un path con tag e nth-of-type senza id', () => {
    document.body.innerHTML = '<section><p>a</p><p>b</p></section>'
    const second = document.querySelectorAll('p')[1]
    const sel = buildSelector(second)
    expect(sel).toMatch(/p:nth-of-type\(2\)/)
  })
})

describe('isProtectedInput', () => {
  it('protegge i campi password e quelli marcati data-private', () => {
    document.body.innerHTML = '<input type="password" id="p"><input id="n"><input id="d" data-private>'
    expect(isProtectedInput(document.getElementById('p')!)).toBe(true)
    expect(isProtectedInput(document.getElementById('d')!)).toBe(true)
    expect(isProtectedInput(document.getElementById('n')!)).toBe(false)
  })
})

describe('throttle', () => {
  it('esegue al più una volta entro la finestra', () => {
    vi.useFakeTimers()
    const spy = vi.fn()
    const t = throttle(spy, 100)
    t(); t(); t()
    expect(spy).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(120)
    t()
    expect(spy).toHaveBeenCalledTimes(2)
    vi.useRealTimers()
  })
})
```

- [ ] **Step 2: Eseguire il test — deve fallire**

Run: `npm test -- telemetry-client.test.ts`
Expected: FAIL con "Cannot find module '@/lib/kernel/telemetry-client'".

- [ ] **Step 3: Implementare `telemetry-client.ts`**

`lib/kernel/telemetry-client.ts`:
```ts
export function isProtectedInput(el: Element): boolean {
  if (el instanceof HTMLInputElement && el.type === 'password') return true
  if (el.closest('[data-private]')) return true
  return false
}

export function buildSelector(el: Element): string {
  const parts: string[] = []
  let node: Element | null = el
  let depth = 0
  while (node && depth < 5 && node.tagName.toLowerCase() !== 'body') {
    if (node.id) {
      parts.unshift(`#${node.id}`)
      break
    }
    const tag = node.tagName.toLowerCase()
    const parent = node.parentElement
    if (parent) {
      const sameTag = Array.from(parent.children).filter((c) => c.tagName === node!.tagName)
      if (sameTag.length > 1) {
        const idx = sameTag.indexOf(node) + 1
        parts.unshift(`${tag}:nth-of-type(${idx})`)
      } else {
        parts.unshift(tag)
      }
    } else {
      parts.unshift(tag)
    }
    node = parent
    depth++
  }
  return parts.join(' > ')
}

export function throttle<T extends (...args: never[]) => void>(fn: T, ms: number): T {
  let last = 0
  let timer: ReturnType<typeof setTimeout> | null = null
  return ((...args: never[]) => {
    const now = Date.now()
    const remaining = ms - (now - last)
    if (remaining <= 0) {
      last = now
      fn(...args)
    } else if (!timer) {
      timer = setTimeout(() => {
        last = Date.now()
        timer = null
        fn(...args)
      }, remaining)
    }
  }) as T
}
```

- [ ] **Step 4: Implementare `TelemetryProvider.tsx`**

`app/TelemetryProvider.tsx`:
```tsx
'use client'
import { useEffect } from 'react'
import { buildSelector, isProtectedInput, throttle } from '@/lib/kernel/telemetry-client'

type Ev = { type: string; selector?: string; text?: string; x?: number; y?: number; path?: string }

export default function TelemetryProvider() {
  useEffect(() => {
    let queue: Ev[] = []
    const path = () => window.location.pathname

    const flush = () => {
      if (queue.length === 0) return
      const payload = JSON.stringify({ events: queue })
      queue = []
      const blob = new Blob([payload], { type: 'application/json' })
      if (navigator.sendBeacon) navigator.sendBeacon('/api/telemetry', blob)
      else fetch('/api/telemetry', { method: 'POST', body: payload, keepalive: true })
    }
    const push = (e: Ev) => { queue.push({ ...e, path: path() }); if (queue.length >= 20) flush() }

    push({ type: 'pageview' })

    const onClick = (ev: MouseEvent) => {
      const t = ev.target as Element | null
      if (!t) return
      push({
        type: 'click',
        selector: buildSelector(t),
        text: (t.textContent ?? '').trim().slice(0, 120),
        x: Math.trunc(ev.clientX),
        y: Math.trunc(ev.clientY),
      })
    }
    const onInput = (ev: Event) => {
      const t = ev.target as Element | null
      if (!t || isProtectedInput(t)) return
      const len = (t as HTMLInputElement).value?.length ?? 0
      push({ type: 'input', selector: buildSelector(t), text: String(len) })
    }
    const onScroll = throttle(() => {
      const depth = Math.round(
        (window.scrollY / Math.max(1, document.body.scrollHeight - window.innerHeight)) * 100
      )
      push({ type: 'scroll', text: String(isFinite(depth) ? depth : 0) })
    }, 1000)
    const onError = (ev: ErrorEvent) => push({ type: 'error', text: ev.message?.slice(0, 120) })
    const heartbeat = setInterval(() => push({ type: 'heartbeat' }), 15000)

    document.addEventListener('click', onClick, true)
    document.addEventListener('input', onInput, true)
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('error', onError)
    document.addEventListener('visibilitychange', () => { if (document.hidden) flush() })
    window.addEventListener('pagehide', flush)

    return () => {
      clearInterval(heartbeat)
      document.removeEventListener('click', onClick, true)
      document.removeEventListener('input', onInput, true)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('error', onError)
      flush()
    }
  }, [])

  return null
}
```

- [ ] **Step 5: Montare il provider nel root layout**

Modificare `app/layout.tsx`:
```tsx
import './globals.css'
import type { ReactNode } from 'react'
import TelemetryProvider from './TelemetryProvider'

export const metadata = { title: 'Esperimento' }

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="it">
      <body>
        <TelemetryProvider />
        {children}
      </body>
    </html>
  )
}
```

- [ ] **Step 6: Eseguire il test e la build**

Run: `npm test -- telemetry-client.test.ts`
Expected: PASS (5 test).

Run: `npm run build`
Expected: build OK (TelemetryProvider è client component valido).

- [ ] **Step 7: Commit**

```bash
git add lib/kernel/telemetry-client.ts app/TelemetryProvider.tsx app/layout.tsx tests/kernel/telemetry-client.test.ts
git commit -m "feat(kernel): telemetria client app-agnostica via root layout"
```

---

## Task 9: Middleware (invito, sessione, admin) + routing puro

**Files:**
- Create: `lib/kernel/invite.ts`, `lib/kernel/routing.ts`, `middleware.ts`
- Test: `tests/kernel/routing.test.ts`

**Interfaces:**
- Consumes: `NextRequest`/`NextResponse` (solo in middleware.ts)
- Produces:
  - `INVITE_COOKIE = 'exp_invited'` (invite.ts)
  - `isValidInvite(code: string | null): boolean` (confronta con `process.env.INVITE_CODE`)
  - `type RouteCtx = { path: string; hasSession: boolean; hasInvite: boolean; inviteParam: string | null; adminToken: string | null }`
  - `type RouteDecision = { action: 'allow' } | { action: 'redirect'; to: string } | { action: 'setInviteAndRedirect'; to: string } | { action: 'deny'; status: number }`
  - `resolveRoute(ctx: RouteCtx): RouteDecision` (funzione pura, testata)

- [ ] **Step 1: Scrivere il test del routing puro (fallirà)**

`tests/kernel/routing.test.ts`:
```ts
import { describe, it, expect, afterEach } from 'vitest'
import { resolveRoute } from '@/lib/kernel/routing'
import { isValidInvite } from '@/lib/kernel/invite'

const saved = { ...process.env }
afterEach(() => { process.env = { ...saved } })

const ctx = (over: Partial<Parameters<typeof resolveRoute>[0]>) => ({
  path: '/', hasSession: false, hasInvite: false, inviteParam: null, adminToken: null, ...over,
})

describe('isValidInvite', () => {
  it('confronta con INVITE_CODE', () => {
    process.env.INVITE_CODE = 'apri-sesamo'
    expect(isValidInvite('apri-sesamo')).toBe(true)
    expect(isValidInvite('altro')).toBe(false)
    expect(isValidInvite(null)).toBe(false)
  })
})

describe('resolveRoute', () => {
  it('con sessione lascia passare le pagine normali', () => {
    expect(resolveRoute(ctx({ path: '/b/rosso', hasSession: true }))).toEqual({ action: 'allow' })
  })
  it('senza sessione né invito, verso una pagina protetta → redirect a /invito', () => {
    expect(resolveRoute(ctx({ path: '/b/rosso' }))).toEqual({ action: 'redirect', to: '/invito' })
  })
  it('parametro invito valido → set cookie e redirect a /register', () => {
    process.env.INVITE_CODE = 'ok'
    expect(resolveRoute(ctx({ path: '/', inviteParam: 'ok' })))
      .toEqual({ action: 'setInviteAndRedirect', to: '/register' })
  })
  it('con invito ma senza sessione, /register è permessa', () => {
    expect(resolveRoute(ctx({ path: '/register', hasInvite: true }))).toEqual({ action: 'allow' })
  })
  it('senza invito, /register → redirect a /invito', () => {
    expect(resolveRoute(ctx({ path: '/register' }))).toEqual({ action: 'redirect', to: '/invito' })
  })
  it('/invito è sempre pubblica', () => {
    expect(resolveRoute(ctx({ path: '/invito' }))).toEqual({ action: 'allow' })
  })
  it('admin senza token → deny 401', () => {
    process.env.ADMIN_TOKEN = 'segreto'
    expect(resolveRoute(ctx({ path: '/admin/lineage', hasSession: true }))).toEqual({ action: 'deny', status: 401 })
  })
  it('admin con token corretto → allow', () => {
    process.env.ADMIN_TOKEN = 'segreto'
    expect(resolveRoute(ctx({ path: '/admin/lineage', hasSession: true, adminToken: 'segreto' }))).toEqual({ action: 'allow' })
  })
})
```

- [ ] **Step 2: Eseguire il test — deve fallire**

Run: `npm test -- routing.test.ts`
Expected: FAIL con "Cannot find module".

- [ ] **Step 3: Implementare `invite.ts`**

`lib/kernel/invite.ts`:
```ts
export const INVITE_COOKIE = 'exp_invited'

export function isValidInvite(code: string | null): boolean {
  const expected = process.env.INVITE_CODE
  if (!expected || !code) return false
  return code === expected
}
```

- [ ] **Step 4: Implementare `routing.ts`**

`lib/kernel/routing.ts`:
```ts
import { isValidInvite } from './invite'

export type RouteCtx = {
  path: string
  hasSession: boolean
  hasInvite: boolean
  inviteParam: string | null
  adminToken: string | null
}

export type RouteDecision =
  | { action: 'allow' }
  | { action: 'redirect'; to: string }
  | { action: 'setInviteAndRedirect'; to: string }
  | { action: 'deny'; status: number }

export function resolveRoute(ctx: RouteCtx): RouteDecision {
  // 1. Admin: richiede token dedicato.
  if (ctx.path.startsWith('/admin')) {
    const expected = process.env.ADMIN_TOKEN
    if (!expected || ctx.adminToken !== expected) return { action: 'deny', status: 401 }
    return { action: 'allow' }
  }

  // 2. Pagina pubblica dell'invito.
  if (ctx.path === '/invito') return { action: 'allow' }

  // 3. Parametro invito valido in query → memorizzalo e manda a registrazione.
  if (!ctx.hasSession && isValidInvite(ctx.inviteParam)) {
    return { action: 'setInviteAndRedirect', to: '/register' }
  }

  // 4. Con sessione attiva: tutto permesso.
  if (ctx.hasSession) return { action: 'allow' }

  // 5. Senza sessione: register/login richiedono l'invito già acquisito.
  if (ctx.path === '/register' || ctx.path === '/login') {
    return ctx.hasInvite ? { action: 'allow' } : { action: 'redirect', to: '/invito' }
  }

  // 6. Qualsiasi altra pagina senza sessione → invito.
  return { action: 'redirect', to: '/invito' }
}
```

- [ ] **Step 5: Implementare `middleware.ts`**

`middleware.ts`:
```ts
import { NextRequest, NextResponse } from 'next/server'
import { resolveRoute } from '@/lib/kernel/routing'
import { SESSION_COOKIE } from '@/lib/kernel/session-cookie'
import { INVITE_COOKIE } from '@/lib/kernel/invite'

export function middleware(req: NextRequest) {
  const { pathname, searchParams } = req.nextUrl
  const decision = resolveRoute({
    path: pathname,
    hasSession: Boolean(req.cookies.get(SESSION_COOKIE)?.value),
    hasInvite: Boolean(req.cookies.get(INVITE_COOKIE)?.value),
    inviteParam: searchParams.get('invite'),
    adminToken: searchParams.get('token'),
  })

  switch (decision.action) {
    case 'allow':
      return NextResponse.next()
    case 'redirect': {
      const url = req.nextUrl.clone(); url.pathname = decision.to; url.search = ''
      return NextResponse.redirect(url)
    }
    case 'setInviteAndRedirect': {
      const url = req.nextUrl.clone(); url.pathname = decision.to; url.search = ''
      const res = NextResponse.redirect(url)
      res.cookies.set(INVITE_COOKIE, '1', { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 60 * 60 * 24 * 30 })
      return res
    }
    case 'deny':
      return new NextResponse('Non autorizzato', { status: decision.status })
  }
}

export const config = {
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico|telemetry).*)'],
}
```

- [ ] **Step 6: Eseguire i test — devono passare**

Run: `npm test -- routing.test.ts`
Expected: PASS (10 test).

- [ ] **Step 7: Commit**

```bash
git add lib/kernel/invite.ts lib/kernel/routing.ts middleware.ts tests/kernel/routing.test.ts
git commit -m "feat(kernel): middleware invito/sessione/admin con routing puro testato"
```

---

## Task 10: Flusso registrazione + login + entry point

**Files:**
- Create: `app/(kernel)/invito/page.tsx`, `app/(kernel)/register/page.tsx`, `app/(kernel)/register/actions.ts`, `app/(kernel)/login/page.tsx`, `app/(kernel)/login/actions.ts`
- Modify: `app/page.tsx` (entry: instrada verso ramo unico o lobby)
- Test: `tests/kernel/e2e/global-setup.ts`, `playwright.config.ts`, `tests/kernel/e2e/register-and-seed.spec.ts`

**Interfaces:**
- Consumes: `getDb`, `createUser`, `getUserByNickname`, `verifyPin`, `createSession`, `setSessionCookie`, `readSessionCookie`, `getSession`, `listAliveBranches`, `setSessionBranch`, `isValidDemographics`, enum
- Produces:
  - Server action `register(formData: FormData): Promise<void>` (redirect a `/`)
  - Server action `login(formData: FormData): Promise<void>` (redirect a `/`)
  - `app/page.tsx`: se non loggato → `/invito`; se 1 ramo alive → `setSessionBranch` + redirect a `/b/<id>`; se >1 → `/lobby`

- [ ] **Step 1: Configurare Playwright + global setup**

`playwright.config.ts`:
```ts
import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests/kernel/e2e',
  globalSetup: './tests/kernel/e2e/global-setup.ts',
  timeout: 30000,
  use: { baseURL: 'http://localhost:3000' },
  webServer: {
    command: 'npm run build && npm run start',
    url: 'http://localhost:3000/api/health',
    timeout: 120000,
    reuseExistingServer: false,
    env: {
      TURSO_KERNEL_URL: 'file:./.test-tmp/e2e-kernel.db',
      INVITE_CODE: 'e2e-invito',
      ADMIN_TOKEN: 'e2e-admin',
      NODE_ENV: 'production',
    },
  },
})
```

`tests/kernel/e2e/global-setup.ts`:
```ts
import { createClient } from '@libsql/client'
import { mkdirSync, rmSync } from 'node:fs'
import { initSchema } from '../../../lib/kernel/db'

export default async function globalSetup() {
  rmSync('./.test-tmp', { recursive: true, force: true })
  mkdirSync('./.test-tmp', { recursive: true })
  const client = createClient({ url: 'file:./.test-tmp/e2e-kernel.db' })
  await initSchema(client)
  client.close()
}
```

- [ ] **Step 2: Scrivere il test e2e (fallirà)**

`tests/kernel/e2e/register-and-seed.spec.ts`:
```ts
import { test, expect } from '@playwright/test'

test('senza invito si finisce sulla pagina invito', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveURL(/\/invito/)
  await expect(page.getByText(/invito/i)).toBeVisible()
})

test('registrazione con invito porta al seme (ramo unico)', async ({ page }) => {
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

  await expect(page).toHaveURL(/\/b\/rosso/)
})
```

- [ ] **Step 3: Eseguire il test — deve fallire**

Run: `npm run test:e2e -- register-and-seed`
Expected: FAIL (le pagine `/invito`, `/register` e il seme non esistono ancora).

- [ ] **Step 4: Implementare la pagina invito**

`app/(kernel)/invito/page.tsx`:
```tsx
export default function InvitoPage() {
  return (
    <main style={{ maxWidth: 520, margin: '10vh auto', padding: 24 }}>
      <h1>Serve un invito</h1>
      <p>
        Questo è un esperimento privato: l&apos;app si evolve da sola in base a come viene usata.
        Per partecipare ti serve il link di invito che ti è stato condiviso.
      </p>
    </main>
  )
}
```

- [ ] **Step 5: Implementare registrazione (pagina + action)**

`app/(kernel)/register/page.tsx`:
```tsx
import { register } from './actions'
import { SEX, AGE_BANDS, EDUCATION, PROFESSION } from '@/lib/kernel/enums'

export default function RegisterPage({ searchParams }: { searchParams: { err?: string } }) {
  return (
    <main style={{ maxWidth: 520, margin: '6vh auto', padding: 24 }}>
      <h1>Partecipa all&apos;esperimento</h1>
      {searchParams.err && <p style={{ color: 'crimson' }}>{decodeURIComponent(searchParams.err)}</p>}
      <form action={register} style={{ display: 'grid', gap: 12 }}>
        <label>Nickname<input name="nickname" required minLength={2} maxLength={24} /></label>
        <label>PIN<input name="pin" type="password" required minLength={4} maxLength={12} /></label>
        <label>Sesso
          <select name="sex" required defaultValue="">
            <option value="" disabled>—</option>
            {SEX.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <label>Età
          <select name="ageBand" required defaultValue="">
            <option value="" disabled>—</option>
            {AGE_BANDS.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <label>Formazione
          <select name="education" required defaultValue="">
            <option value="" disabled>—</option>
            {EDUCATION.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <label>Professione
          <select name="profession" required defaultValue="">
            <option value="" disabled>—</option>
            {PROFESSION.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <label style={{ display: 'flex', gap: 8 }}>
          <input name="consent" type="checkbox" required />
          <span>Acconsento: i miei click e le mie sessioni alimentano un esperimento di evoluzione automatica dell&apos;app.</span>
        </label>
        <button type="submit">Entra</button>
      </form>
      <p style={{ marginTop: 16 }}>Già registrato? <a href="/login">Rientra</a></p>
    </main>
  )
}
```

`app/(kernel)/register/actions.ts`:
```ts
'use server'
import { redirect } from 'next/navigation'
import { getDb } from '@/lib/kernel/db'
import { createUser, NicknameTakenError } from '@/lib/kernel/users'
import { createSession } from '@/lib/kernel/sessions'
import { setSessionCookie } from '@/lib/kernel/session-cookie'
import { isValidDemographics } from '@/lib/kernel/enums'

export async function register(formData: FormData): Promise<void> {
  const nickname = String(formData.get('nickname') ?? '').trim()
  const pin = String(formData.get('pin') ?? '')
  const demo = {
    sex: String(formData.get('sex') ?? ''),
    ageBand: String(formData.get('ageBand') ?? ''),
    education: String(formData.get('education') ?? ''),
    profession: String(formData.get('profession') ?? ''),
  }
  const consent = formData.get('consent')

  if (nickname.length < 2 || pin.length < 4 || !consent || !isValidDemographics(demo)) {
    redirect('/register?err=' + encodeURIComponent('Dati non validi o consenso mancante.'))
  }

  const db = getDb()
  try {
    const { id } = await createUser(db, { ...demo, nickname, pin })
    const token = await createSession(db, id)
    await setSessionCookie(token)
  } catch (e) {
    if (e instanceof NicknameTakenError) {
      redirect('/register?err=' + encodeURIComponent('Nickname già in uso.'))
    }
    throw e
  }
  redirect('/')
}
```

- [ ] **Step 6: Implementare login (pagina + action)**

`app/(kernel)/login/page.tsx`:
```tsx
import { login } from './actions'

export default function LoginPage({ searchParams }: { searchParams: { err?: string } }) {
  return (
    <main style={{ maxWidth: 420, margin: '10vh auto', padding: 24 }}>
      <h1>Rientra</h1>
      {searchParams.err && <p style={{ color: 'crimson' }}>{decodeURIComponent(searchParams.err)}</p>}
      <form action={login} style={{ display: 'grid', gap: 12 }}>
        <label>Nickname<input name="nickname" required /></label>
        <label>PIN<input name="pin" type="password" required /></label>
        <button type="submit">Entra</button>
      </form>
    </main>
  )
}
```

`app/(kernel)/login/actions.ts`:
```ts
'use server'
import { redirect } from 'next/navigation'
import { getDb } from '@/lib/kernel/db'
import { getUserByNickname } from '@/lib/kernel/users'
import { verifyPin } from '@/lib/kernel/auth'
import { createSession } from '@/lib/kernel/sessions'
import { setSessionCookie } from '@/lib/kernel/session-cookie'

export async function login(formData: FormData): Promise<void> {
  const nickname = String(formData.get('nickname') ?? '').trim()
  const pin = String(formData.get('pin') ?? '')
  const db = getDb()
  const user = await getUserByNickname(db, nickname)
  if (!user || !verifyPin(pin, user.pin_hash, user.pin_salt)) {
    redirect('/login?err=' + encodeURIComponent('Nickname o PIN errati.'))
  }
  const token = await createSession(db, user!.id)
  await setSessionCookie(token)
  redirect('/')
}
```

- [ ] **Step 7: Implementare l'entry point `app/page.tsx`**

`app/page.tsx`:
```tsx
import { redirect } from 'next/navigation'
import { getDb } from '@/lib/kernel/db'
import { readSessionCookie } from '@/lib/kernel/session-cookie'
import { getSession, setSessionBranch } from '@/lib/kernel/sessions'
import { listAliveBranches } from '@/lib/kernel/branches'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export default async function Home() {
  const token = await readSessionCookie()
  if (!token) redirect('/invito')

  const db = getDb()
  const session = await getSession(db, token!)
  if (!session) redirect('/invito')

  const alive = await listAliveBranches(db)
  if (alive.length === 0) redirect('/invito')

  if (alive.length === 1) {
    const b = alive[0]
    await setSessionBranch(db, token!, b.id, b.current_generation)
    redirect(`/b/${b.id}`)
  }

  redirect('/lobby')
}
```

- [ ] **Step 8: Eseguire il test — deve passare (dopo che esiste il seme? No: crea prima uno stub del seme)**

Nota: il redirect finale è a `/b/rosso`, che viene creato nel Task 12. Per rendere questo task testabile in isolamento, creare uno stub minimo del seme ora e sostituirlo nel Task 12.

Creare `app/b/rosso/page.tsx` (stub):
```tsx
export default function SeedStub() {
  return <main data-testid="seed">seme</main>
}
```

Run: `npm run test:e2e -- register-and-seed`
Expected: PASS (2 test): senza invito → `/invito`; con invito + form → `/b/rosso`.

- [ ] **Step 9: Commit**

```bash
git add "app/(kernel)" app/page.tsx app/b/rosso/page.tsx playwright.config.ts tests/kernel/e2e
git commit -m "feat(kernel): registrazione, login, entry point e stub seme"
```

---

## Task 11: Lobby con ordine randomizzato per utente

**Files:**
- Create: `lib/kernel/lobby.ts`, `app/(kernel)/lobby/page.tsx`, `app/(kernel)/lobby/actions.ts`
- Test: `tests/kernel/lobby.test.ts`

**Interfaces:**
- Consumes: `listAliveBranches`, `getBranch`, `setSessionBranch`, `getDb`, session cookie
- Produces:
  - `shuffleForUser<T>(items: T[], seed: string): T[]` (permutazione deterministica per `seed`, stabile)
  - Server action `chooseBranch(formData: FormData): Promise<void>` (legge `branchId`, imposta ramo sulla sessione, redirect `/b/<id>`)
  - `app/(kernel)/lobby/page.tsx`: mostra i rami alive (colore + numero generazione + screenshot placeholder) in ordine `shuffleForUser`

- [ ] **Step 1: Scrivere il test dello shuffle (fallirà)**

`tests/kernel/lobby.test.ts`:
```ts
import { describe, it, expect } from 'vitest'
import { shuffleForUser } from '@/lib/kernel/lobby'

describe('shuffleForUser', () => {
  const items = ['rosso', 'blu', 'verde', 'giallo']

  it('è deterministico per lo stesso seed', () => {
    expect(shuffleForUser(items, 'utente-1')).toEqual(shuffleForUser(items, 'utente-1'))
  })
  it('produce una permutazione (stessi elementi)', () => {
    const out = shuffleForUser(items, 'utente-1')
    expect([...out].sort()).toEqual([...items].sort())
    expect(out).toHaveLength(items.length)
  })
  it('seed diversi possono dare ordini diversi', () => {
    const a = shuffleForUser(items, 'utente-1')
    const b = shuffleForUser(items, 'utente-2')
    // almeno uno dei due seed non produce l'ordine identitario
    const identity = JSON.stringify(items)
    expect(JSON.stringify(a) !== identity || JSON.stringify(b) !== identity).toBe(true)
  })
  it('non muta l\'array in ingresso', () => {
    const copy = [...items]
    shuffleForUser(items, 'x')
    expect(items).toEqual(copy)
  })
})
```

- [ ] **Step 2: Eseguire il test — deve fallire**

Run: `npm test -- lobby.test.ts`
Expected: FAIL con "Cannot find module '@/lib/kernel/lobby'".

- [ ] **Step 3: Implementare `lobby.ts`**

`lib/kernel/lobby.ts`:
```ts
import { createHash } from 'node:crypto'

// Permutazione deterministica: ordina per hash(seed + item).
export function shuffleForUser<T>(items: T[], seed: string): T[] {
  return items
    .map((item, i) => {
      const h = createHash('sha256').update(`${seed}:${i}:${JSON.stringify(item)}`).digest('hex')
      return { item, key: h }
    })
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
    .map((x) => x.item)
}
```

- [ ] **Step 4: Implementare lobby (pagina + action)**

`app/(kernel)/lobby/actions.ts`:
```ts
'use server'
import { redirect } from 'next/navigation'
import { getDb } from '@/lib/kernel/db'
import { readSessionCookie } from '@/lib/kernel/session-cookie'
import { getSession, setSessionBranch } from '@/lib/kernel/sessions'
import { getBranch } from '@/lib/kernel/branches'

export async function chooseBranch(formData: FormData): Promise<void> {
  const branchId = String(formData.get('branchId') ?? '')
  const token = await readSessionCookie()
  if (!token) redirect('/invito')
  const db = getDb()
  const session = await getSession(db, token!)
  if (!session) redirect('/invito')
  const branch = await getBranch(db, branchId)
  if (!branch || branch.status !== 'alive') redirect('/lobby')
  await setSessionBranch(db, token!, branch!.id, branch!.current_generation)
  redirect(`/b/${branch!.id}`)
}
```

`app/(kernel)/lobby/page.tsx`:
```tsx
import { getDb } from '@/lib/kernel/db'
import { readSessionCookie } from '@/lib/kernel/session-cookie'
import { getSession } from '@/lib/kernel/sessions'
import { listAliveBranches } from '@/lib/kernel/branches'
import { shuffleForUser } from '@/lib/kernel/lobby'
import { chooseBranch } from './actions'
import { redirect } from 'next/navigation'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export default async function LobbyPage() {
  const token = await readSessionCookie()
  if (!token) redirect('/invito')
  const db = getDb()
  const session = await getSession(db, token!)
  if (!session) redirect('/invito')

  const branches = shuffleForUser(await listAliveBranches(db), session!.user_id)

  return (
    <main style={{ maxWidth: 720, margin: '6vh auto', padding: 24 }}>
      <h1>Scegli</h1>
      <p>Entra in una delle versioni. Non ci sono descrizioni: scegli come preferisci.</p>
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
        {branches.map((b) => (
          <form action={chooseBranch} key={b.id}>
            <input type="hidden" name="branchId" value={b.id} />
            <button type="submit" style={{ width: 200, height: 160, cursor: 'pointer' }}>
              <span style={{ display: 'block', fontWeight: 600 }}>{b.id}</span>
              <span style={{ display: 'block', opacity: 0.6 }}>gen {b.current_generation}</span>
            </button>
          </form>
        ))}
      </div>
    </main>
  )
}
```

- [ ] **Step 5: Eseguire il test — deve passare**

Run: `npm test -- lobby.test.ts`
Expected: PASS (4 test).

- [ ] **Step 6: Commit**

```bash
git add lib/kernel/lobby.ts "app/(kernel)/lobby" tests/kernel/lobby.test.ts
git commit -m "feat(kernel): lobby con ordine randomizzato per utente"
```

---

## Task 12: Il seme (generazione 0)

**Files:**
- Modify: `app/b/rosso/page.tsx` (sostituisce lo stub)
- Create: `app/b/rosso/seed.module.css`
- Test: `tests/kernel/e2e/telemetry.spec.ts`

**Interfaces:**
- Consumes: nulla (il seme è la prima superficie evolutiva; genera solo interazioni)
- Produces: pagina `/b/rosso` con 3 elementi neutri (bottone anonimo, campo di testo libero, elemento trascinabile) che generano telemetria via il provider globale.

- [ ] **Step 1: Scrivere il test e2e della telemetria (fallirà se il seme è ancora lo stub)**

`tests/kernel/e2e/telemetry.spec.ts`:
```ts
import { test, expect } from '@playwright/test'
import { createClient } from '@libsql/client'

async function registerAndEnter(page: import('@playwright/test').Page) {
  const nick = 'tel' + Date.now()
  await page.goto('/?invite=e2e-invito')
  await page.getByLabel('Nickname').fill(nick)
  await page.getByLabel('PIN').fill('1234')
  await page.getByLabel('Sesso').selectOption('M')
  await page.getByLabel('Età').selectOption('25-34')
  await page.getByLabel('Formazione').selectOption('diploma')
  await page.getByLabel('Professione').selectOption('tecnico/IT')
  await page.getByLabel(/acconsento/i).check()
  await page.getByRole('button', { name: /entra/i }).click()
  await expect(page).toHaveURL(/\/b\/rosso/)
  return nick
}

test('il seme mostra i 3 elementi e la telemetria arriva nel DB', async ({ page }) => {
  await registerAndEnter(page)

  await expect(page.getByTestId('seed-button')).toBeVisible()
  await expect(page.getByTestId('seed-input')).toBeVisible()
  await expect(page.getByTestId('seed-draggable')).toBeVisible()

  await page.getByTestId('seed-button').click()
  await page.getByTestId('seed-input').fill('qualcosa')

  // forza il flush della coda telemetria uscendo dalla pagina
  await page.goto('/api/health')
  await page.waitForTimeout(500)

  const client = createClient({ url: 'file:./.test-tmp/e2e-kernel.db' })
  const res = await client.execute(
    "SELECT type, branch_id, text FROM events WHERE type IN ('click','input') ORDER BY created_at DESC LIMIT 10"
  )
  client.close()

  const types = res.rows.map((r) => r.type)
  expect(types).toContain('click')
  expect(types).toContain('input')
  // PRIVACY: nessun evento input deve contenere il testo digitato
  const inputRow = res.rows.find((r) => r.type === 'input')
  expect(inputRow?.text).not.toBe('qualcosa')
})
```

- [ ] **Step 2: Eseguire il test — deve fallire**

Run: `npm run test:e2e -- telemetry`
Expected: FAIL (lo stub non ha `seed-button`/`seed-input`/`seed-draggable`).

- [ ] **Step 3: Implementare il seme**

`app/b/rosso/seed.module.css`:
```css
.wrap { min-height: 100vh; display: grid; place-content: center; gap: 24px; }
.btn { padding: 12px 20px; font-size: 16px; }
.field { padding: 10px; font-size: 16px; width: 260px; }
.drag { width: 80px; height: 80px; background: #ccc; border-radius: 12px; touch-action: none; }
```

`app/b/rosso/page.tsx`:
```tsx
'use client'
import { useRef, useState } from 'react'
import styles from './seed.module.css'

export default function Seed() {
  const [pos, setPos] = useState({ x: 0, y: 0 })
  const dragging = useRef(false)

  return (
    <main className={styles.wrap}>
      <button data-testid="seed-button" className={styles.btn}>·</button>
      <input data-testid="seed-input" className={styles.field} aria-label="campo" />
      <div
        data-testid="seed-draggable"
        className={styles.drag}
        style={{ transform: `translate(${pos.x}px, ${pos.y}px)` }}
        onPointerDown={(e) => { dragging.current = true; (e.target as Element).setPointerCapture(e.pointerId) }}
        onPointerMove={(e) => { if (dragging.current) setPos((p) => ({ x: p.x + e.movementX, y: p.y + e.movementY })) }}
        onPointerUp={() => { dragging.current = false }}
      />
    </main>
  )
}
```

Nota: il seme non dichiara telemetria — è il `<TelemetryProvider>` del root layout (Task 8) a catturarne click/input/drag. Questo verifica il requisito di app-agnosticità.

- [ ] **Step 4: Eseguire il test — deve passare**

Run: `npm run test:e2e -- telemetry`
Expected: PASS: i 3 elementi sono visibili; nel DB compaiono eventi `click` e `input`; nessun evento `input` contiene "qualcosa".

- [ ] **Step 5: Commit**

```bash
git add app/b/rosso/page.tsx app/b/rosso/seed.module.css tests/kernel/e2e/telemetry.spec.ts
git commit -m "feat(seed): generazione 0 con 3 elementi neutri, telemetria app-agnostica"
```

---

## Task 13: Vista admin del registro (lineage)

**Files:**
- Create: `app/(kernel)/admin/lineage/page.tsx`, `lib/kernel/generations.ts`
- Test: `tests/kernel/generations.test.ts`, `tests/kernel/e2e/lineage.spec.ts`

**Interfaces:**
- Consumes: client libSQL
- Produces:
  - `listGenerations(client: Client): Promise<GenerationRow[]>` (join implicito con branches non necessario; ordina per created_at desc)
  - `type GenerationRow = { id: number; branch_id: string; number: number; model: string; changelog: string | null; deploy_url: string | null; status: string; created_at: number }`
  - Pagina `/admin/lineage` protetta dal middleware (token), mostra la tabella delle generazioni

- [ ] **Step 1: Scrivere il test dei data-access (fallirà)**

`tests/kernel/generations.test.ts`:
```ts
import { describe, it, expect, afterEach } from 'vitest'
import { initSchema } from '@/lib/kernel/db'
import { listGenerations } from '@/lib/kernel/generations'
import { makeTestDb } from './helpers/testdb'

let teardown: (() => void) | null = null
afterEach(() => { teardown?.(); teardown = null })

describe('generations', () => {
  it('listGenerations ritorna la generazione 0 del seme', async () => {
    const { client, cleanup } = await makeTestDb(); teardown = cleanup
    await initSchema(client)
    const gens = await listGenerations(client)
    expect(gens).toHaveLength(1)
    expect(gens[0]).toMatchObject({ branch_id: 'rosso', number: 0, model: 'seed', status: 'alive' })
  })
})
```

- [ ] **Step 2: Eseguire il test — deve fallire**

Run: `npm test -- generations.test.ts`
Expected: FAIL con "Cannot find module '@/lib/kernel/generations'".

- [ ] **Step 3: Implementare `generations.ts`**

`lib/kernel/generations.ts`:
```ts
import type { Client } from '@libsql/client'

export type GenerationRow = {
  id: number
  branch_id: string
  number: number
  model: string
  changelog: string | null
  deploy_url: string | null
  status: string
  created_at: number
}

export async function listGenerations(client: Client): Promise<GenerationRow[]> {
  const res = await client.execute(
    `SELECT id, branch_id, number, model, changelog, deploy_url, status, created_at
     FROM generations ORDER BY created_at DESC, id DESC`
  )
  return res.rows.map((r) => ({
    id: Number(r.id),
    branch_id: String(r.branch_id),
    number: Number(r.number),
    model: String(r.model),
    changelog: r.changelog === null ? null : String(r.changelog),
    deploy_url: r.deploy_url === null ? null : String(r.deploy_url),
    status: String(r.status),
    created_at: Number(r.created_at),
  }))
}
```

- [ ] **Step 4: Implementare la pagina admin**

`app/(kernel)/admin/lineage/page.tsx`:
```tsx
import { getDb } from '@/lib/kernel/db'
import { listGenerations } from '@/lib/kernel/generations'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export default async function LineagePage() {
  const gens = await listGenerations(getDb())
  return (
    <main style={{ maxWidth: 900, margin: '4vh auto', padding: 24 }}>
      <h1>Registro delle generazioni</h1>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead>
          <tr>
            {['Ramo', 'Gen', 'Modello', 'Stato', 'Changelog', 'Deploy'].map((h) => (
              <th key={h} style={{ textAlign: 'left', borderBottom: '1px solid #999', padding: 6 }}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {gens.map((g) => (
            <tr key={g.id}>
              <td style={{ padding: 6 }}>{g.branch_id}</td>
              <td style={{ padding: 6 }}>{g.number}</td>
              <td style={{ padding: 6 }}>{g.model}</td>
              <td style={{ padding: 6 }}>{g.status}</td>
              <td style={{ padding: 6 }}>{g.changelog}</td>
              <td style={{ padding: 6 }}>{g.deploy_url ? <a href={g.deploy_url}>apri</a> : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  )
}
```

- [ ] **Step 5: Scrivere e lanciare il test e2e del gate admin**

`tests/kernel/e2e/lineage.spec.ts`:
```ts
import { test, expect } from '@playwright/test'

test('lineage senza token è negata', async ({ page }) => {
  const res = await page.goto('/admin/lineage')
  expect(res?.status()).toBe(401)
})

test('lineage con token mostra la generazione 0', async ({ page }) => {
  await page.goto('/admin/lineage?token=e2e-admin')
  await expect(page.getByRole('heading', { name: /registro/i })).toBeVisible()
  await expect(page.getByText('rosso')).toBeVisible()
  await expect(page.getByText('seed')).toBeVisible()
})
```

Run: `npm test -- generations.test.ts && npm run test:e2e -- lineage`
Expected: unit PASS (1 test); e2e PASS (2 test): 401 senza token, tabella con `rosso`/`seed` con token.

- [ ] **Step 6: Commit**

```bash
git add lib/kernel/generations.ts "app/(kernel)/admin" tests/kernel/generations.test.ts tests/kernel/e2e/lineage.spec.ts
git commit -m "feat(kernel): registro generazioni e vista admin protetta"
```

---

## Task 14: Script init-db + suite smoke completa (contratto per il Piano 2)

**Files:**
- Create: `scripts/init-db.ts`, `tests/kernel/e2e/contract.spec.ts`
- Test: la suite e2e completa

**Interfaces:**
- Consumes: `createKernelClient`, `initSchema`
- Produces:
  - `npm run db:init` — inizializza schema + seed sul DB puntato da `TURSO_KERNEL_URL` (usato in produzione una tantum e prima del deploy)
  - Suite smoke `contract.spec.ts`: boot, health, registrazione, ingresso seme, telemetria persistita — è il contratto bloccante su cui il Piano 2 (gate notturno) farà affidamento.

- [ ] **Step 1: Implementare `scripts/init-db.ts`**

`scripts/init-db.ts`:
```ts
import { createKernelClient, initSchema } from '../lib/kernel/db'

async function main() {
  const client = createKernelClient()
  await initSchema(client)
  const branches = await client.execute("SELECT id FROM branches WHERE status='alive'")
  console.log('Schema inizializzato. Rami vivi:', branches.rows.map((r) => r.id).join(', '))
  client.close()
}

main().catch((e) => { console.error(e); process.exit(1) })
```

- [ ] **Step 2: Verificare lo script su un DB temporaneo**

Run:
```bash
TURSO_KERNEL_URL="file:./.test-tmp/init-check.db" npm run db:init
```
Expected: stampa "Schema inizializzato. Rami vivi: rosso".

- [ ] **Step 3: Scrivere la smoke suite di contratto**

`tests/kernel/e2e/contract.spec.ts`:
```ts
import { test, expect } from '@playwright/test'

// Contratto bloccante: ciò che il gate notturno del Piano 2 verificherà a ogni generazione.

test('health risponde ok', async ({ request }) => {
  const res = await request.get('/api/health')
  expect(res.ok()).toBeTruthy()
  expect(await res.json()).toEqual({ ok: true })
})

test('il ramo vivo risponde e carica', async ({ page }) => {
  // registrazione minima per ottenere una sessione + ingresso ramo unico
  await page.goto('/?invite=e2e-invito')
  await page.getByLabel('Nickname').fill('contract' + Date.now())
  await page.getByLabel('PIN').fill('1234')
  await page.getByLabel('Sesso').selectOption('altro')
  await page.getByLabel('Età').selectOption('35-44')
  await page.getByLabel('Formazione').selectOption('altro')
  await page.getByLabel('Professione').selectOption('altro')
  await page.getByLabel(/acconsento/i).check()
  await page.getByRole('button', { name: /entra/i }).click()
  await expect(page).toHaveURL(/\/b\/rosso/)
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
  await expect(page).toHaveURL(/\/b\/rosso/)

  const req = page.waitForRequest('**/api/telemetry')
  await page.getByTestId('seed-button').click({ clickCount: 20 })
  await page.goto('/api/health') // forza flush su pagehide
  expect(await req).toBeTruthy()
})
```

- [ ] **Step 4: Eseguire l'intera suite (unit + e2e)**

Run:
```bash
npm test
npm run test:e2e
```
Expected:
- Unit: tutti i file `tests/kernel/*.test.ts` PASS.
- E2e: `register-and-seed`, `telemetry`, `lineage`, `contract` PASS.

- [ ] **Step 5: Commit**

```bash
git add scripts/init-db.ts tests/kernel/e2e/contract.spec.ts
git commit -m "feat(kernel): script init-db e smoke suite di contratto"
```

---

## Deploy (manuale, fuori dai task TDD)

Dopo il Task 14, per portare il kernel live (prerequisito del Piano 2):

1. Creare un DB Turso in regione UE: `turso db create experiment-kernel --location fra`. Recuperare URL e token (`turso db show`, `turso db tokens create`).
2. Inizializzare lo schema in remoto: `TURSO_KERNEL_URL=<url> TURSO_KERNEL_TOKEN=<token> npm run db:init`.
3. Importare il repo su Vercel; impostare le env `TURSO_KERNEL_URL`, `TURSO_KERNEL_TOKEN`, `INVITE_CODE`, `ADMIN_TOKEN` (Production). Deploy.
4. Verificare: `/api/health` → `{ ok: true }`; aprire `/?invite=<INVITE_CODE>`, registrarsi, interagire col seme; controllare `/admin/lineage?token=<ADMIN_TOKEN>`.
5. Condividere il link di invito con la cerchia.

---

## Self-Review

**Copertura spec (§ del design):**
- §4.1 Ingresso e identità → Task 4 (utenti/enum), Task 5 (sessioni), Task 10 (registrazione/login). ✔
- §4.2 Telemetria automatica → Task 7 (server) + Task 8 (client, app-agnostica) + privacy (input senza testo). ✔
- §4.3 Lobby → Task 11 (shuffle per utente, skip con 1 ramo via `app/page.tsx`). ✔
- §4.4 Seme gen 0 → Task 12 (3 elementi neutri). ✔
- §4.5 Digest → **Piano 2** (fuori scope: nessun task qui, corretto). ✔
- §4.6 Loop → **Piano 2**. ✔
- §4.7 Registro generazioni → Task 2 (tabella + gen 0) + Task 13 (vista admin). ✔
- §4.8 Costituzione → **Piano 2** (il file e il gate vivono nel loop). ✔
- §3 Kernel/rami, contratto DB-per-ramo → Task 6 (`branch-db.ts`), struttura `app/b/<id>`. ✔
- §7 Privacy → Task 7 (input content mai salvato, test dedicato), enum categorici (Task 4), consenso (Task 10). ✔
- §8 Errori → gestione nickname duplicato (Task 4/10); errori JS catturati come evento (Task 8). Isolamento crash del ramo: parziale — Next mostra la propria error boundary; l'isolamento con "pagina di cortesia" dedicata è rimandato al Piano 2 (dove i rami diventano dinamici). Annotato, non un placeholder.
- §9 Test → smoke di contratto (Task 14) come contratto bloccante per il Piano 2. ✔
- §5.1 Modello configurabile → Piano 2 (annotato nei Global Constraints). ✔

**Scansione placeholder:** nessun "TODO"/"TBD"; ogni step di codice mostra il codice completo; nessun riferimento a funzioni non definite.

**Consistenza tipi:** `Client` da `@libsql/client` ovunque; `SESSION_COOKIE`/`INVITE_COOKIE` coerenti tra `session-cookie.ts`/`invite.ts`/`middleware.ts`; `RouteCtx`/`RouteDecision` coerenti tra `routing.ts`/`middleware.ts`/test; `EventContext` coerente tra `telemetry.ts` e la route; `setSessionBranch(client, token, branchId, generation)` usata con la stessa firma in `page.tsx`, `lobby/actions.ts`, test.

**Scope:** un solo piano coeso (il kernel + il seme), interamente testabile e deployabile senza il loop. Il loop è il Piano 2.
