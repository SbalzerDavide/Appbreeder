# Engine 1/3 — Kernel per semi HTML — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** il kernel serve semi fatti di un solo `index.html`, ci inietta telemetria e oggetto `ramo`, li valida contro il contratto e li pianta con un comando; la repo non contiene più semi React né DB per ramo.

**Architecture:** `/b/<id>` diventa una route handler che legge `rami/<id>/index.html` dal disco, inietta configurazione + `/kernel/cliente.js` e risponde con una CSP derivata da `engine/librerie-ammesse.json`. Lo stato condiviso vive nella tabella `documenti` del DB kernel, esposta da `/api/ramo/<id>/...`. Un validatore puro (`lib/kernel/semi/validatore.ts`) applica il contratto ed è riusato da semina e (piano 2) dal gate notturno.

**Tech Stack:** Next.js 15 App Router, TypeScript, libSQL (`@libsql/client`), Vitest + happy-dom, Playwright. Nessuna nuova dipendenza.

**Spec:** `docs/superpowers/specs/2026-11-13-engine-semi-html-design.md` (§3, §4, §5, §6, §9, §10, §11, §13).

## Global Constraints

- Si lavora in un **git worktree** `../experiment_loop-engine` sul branch nuovo `engine-semi-html` creato da `main`. Il working tree di `semina-fune-viola` in `experiment_loop/` non si tocca mai (è l'archivio degli esperimenti, con modifiche non committate).
- **Commit:** i passi «Commit» si eseguono solo se Davide ha autorizzato esplicitamente i commit su `engine-semi-html` all'avvio dell'esecuzione; altrimenti si salta il passo e si elencano i file a fine task. Mai push, merge o tag.
- Nessuna nuova dipendenza npm in questo piano.
- Id di ramo: regex `^[a-z0-9-]{1,32}$`. Collezione: `^[a-z0-9_-]{1,40}$`. Id documento: `^[A-Za-z0-9_-]{1,64}$`. Nome campo per `incrementa`: `^[A-Za-z0-9_]{1,40}$`.
- Seme: un solo file `index.html`, massimo **200 000 byte**; avviso oltre 100 000.
- Documento: JSON serializzato massimo **16 384 byte**; massimo **10 000** documenti per collezione; `elenca` limite default **100**, massimo **500**.
- Percorsi configurabili da env: `RAMI_DIR` (default `./rami`), `LINEAGE_DIR` (default `./lineage`). Gli e2e usano `.test-tmp/rami` e `.test-tmp/lineage`.
- Telemetria: registra tutto, compreso il testo digitato (input max 2000 caratteri, click max 120); escluse solo le `input[type=password]`.
- UI e messaggi in italiano.
- Autore opaco: `autore = HMAC-SHA256(SESSION_SECRET, "autore:" + user_id)` in base64url, primi 16 caratteri. **Deviazione dalla spec §4.2 (per utente, non per ramo):** così un fork conserva `mio` e le regole «uno a testa» sui documenti copiati.

## Review Focus

1. Seme senza `<head>` o con `<!doctype>` maiuscolo/minuscolo → l'iniezione avviene comunque prima del primo `<script>` del seme (test in Task 7).
2. `id` di ramo con `..`, `/` o maiuscole nella URL → 404, mai lettura fuori da `RAMI_DIR` (test in Task 7).
3. Due `incrementa` concorrenti sullo stesso campo → somma esatta (test in Task 4).
4. URL di libreria ammessa ma senza `integrity` o con `integrity` diverso → errore del validatore (test in Task 3).
5. Nessun ramo vivo dopo il clone → la home mostra «Nessun ramo piantato» invece di un redirect in loop (test in Task 2).

---

### Task 1: Worktree, branch e porting del lavoro del 12–13/11

**Files:**
- Create (worktree): `../experiment_loop-engine/`
- Copy da `experiment_loop/` (working tree di `semina-fune-viola`) a `experiment_loop-engine/`: `lib/kernel/telemetry.ts`, `tests/kernel/telemetry.test.ts`, `app/(kernel)/register/page.tsx`, `tests/kernel/e2e/telemetry.spec.ts`, `docs/superpowers/specs/2026-11-13-engine-semi-html-design.md`, `docs/superpowers/plans/2026-11-13-engine-*.md`
- Modify: `README.md` (frase sulla telemetria, come nel working tree d'origine), `docs/superpowers/specs/2026-07-09-experiment-loop-design.md` (nota del 2026-11-12, copiata dall'origine)

**Interfaces:**
- Produces: worktree su `engine-semi-html` con `npm test` verde.

- [ ] **Step 1:** `git worktree add ../experiment_loop-engine -b engine-semi-html main` (dalla radice di `experiment_loop/`). Verifica: `git -C ../experiment_loop-engine branch --show-current` → `engine-semi-html`.
- [ ] **Step 2:** `cd ../experiment_loop-engine && npm install`. Crea `.env` copiandolo da `.env.example` con `SESSION_SECRET`, `ADMIN_TOKEN`, `INVITE_CODE` nuovi e `TURSO_KERNEL_URL=file:./local-kernel.db` (DB nuovo; non copiare il DB vecchio).
- [ ] **Step 3:** copia i file elencati sopra (le differenze rispetto a `main` sono solo il lavoro del 12–13/11: `git -C ../experiment_loop diff main -- <file>` per controllo).
- [ ] **Step 4:** `npm test` → tutti verdi; `npx tsc --noEmit` → exit 0. (`tests/kernel/telemetry-client.test.ts` resta quello di `main` finché Task 6 non lo sostituisce.)
- [ ] **Step 5: Commit** `chore: porta telemetria con testo e design dell'engine` (se autorizzato).

### Task 2: Via il seme React e i DB per ramo; home senza rami

**Files:**
- Delete: `app/b/rosso/`, `app/b/layout.tsx`, `lib/kernel/branch-db.ts`, `tests/kernel/branch-db.test.ts`
- Modify: `lib/kernel/db.ts` (rimuovi `seedGenesis`; `initSchema` crea solo lo schema), `tests/kernel/db.test.ts` (nessun ramo dopo `initSchema`), `app/page.tsx`, `playwright.config.ts` (via `TURSO_BRANCH_ROSSO_URL`), `.env.example` (via la sezione `TURSO_BRANCH_*`; testo «crea lo schema» senza «ramo seme»), `scripts/init-db.ts` se cita il seme
- Create: `lib/kernel/home.ts`
- Test: `tests/kernel/home.test.ts`

**Interfaces:**
- Produces: `destinazioneHome(rami: BranchRow[]): { tipo: 'vuoto' } | { tipo: 'ramo'; id: string } | { tipo: 'lobby' }` in `lib/kernel/home.ts`.

- [ ] **Step 1: test** `tests/kernel/home.test.ts`:
```ts
expect(destinazioneHome([])).toEqual({ tipo: 'vuoto' })
expect(destinazioneHome([ramo('blu')])).toEqual({ tipo: 'ramo', id: 'blu' })
expect(destinazioneHome([ramo('blu'), ramo('verde')])).toEqual({ tipo: 'lobby' })
```
e in `tests/kernel/db.test.ts`: dopo `initSchema`, `SELECT count(*) FROM branches` → 0.
- [ ] **Step 2:** `npx vitest run tests/kernel/home.test.ts tests/kernel/db.test.ts` → FAIL.
- [ ] **Step 3:** implementa `destinazioneHome`; `app/page.tsx` la usa: `vuoto` → rende `<main><h1>Nessun ramo piantato</h1><p>Pianta un seme con <code>npm run semina</code>.</p></main>`; `ramo` → `setSessionBranch` + `redirect('/b/<id>')`; `lobby` → `redirect('/lobby')`. Rimuovi `seedGenesis` ed elimina i file elencati.
- [ ] **Step 4:** `npm test` e `npx tsc --noEmit` → verdi (gli e2e si riallineano in Task 10).
- [ ] **Step 5: Commit** `refactor(kernel): niente semi React né DB per ramo` (se autorizzato).

### Task 3: Risorse ammesse, CSP e validatore del contratto

**Files:**
- Create: `engine/librerie-ammesse.json`, `lib/kernel/semi/librerie.ts`, `lib/kernel/semi/csp.ts`, `lib/kernel/semi/validatore.ts`, `scripts/valida-seme.ts`, `public/kernel/font.css`, `public/kernel/font/*.woff2`
- Modify: `package.json` (script `"valida-seme": "tsx scripts/valida-seme.ts"`)
- Test: `tests/kernel/semi/csp.test.ts`, `tests/kernel/semi/validatore.test.ts`

**Interfaces:**
- Produces:
  - `type Libreria = { nome: string; uso: string; url: string; tipo: 'script' | 'module' | 'style'; sri: string }`
  - `caricaLibrerie(file?: string): Libreria[]` (default `engine/librerie-ammesse.json`)
  - `RISORSE_KERNEL = ['/kernel/font.css']` (unici path relativi ammessi in `src`/`href`)
  - `costruisciCsp(librerie: Libreria[]): string`
  - `type Dichiarazione = { nome: string; descrizione: string; leve: { nome: string; valore: unknown; significato: string }[]; librerie: string[] }`
  - `validaSeme(html: string, librerie: Libreria[]): { errori: string[]; avvisi: string[]; dichiarazione: Dichiarazione | null }`
  - CLI: `npm run valida-seme -- <percorso-cartella-o-file>` → stampa errori/avvisi, exit 1 se ci sono errori.

- [ ] **Step 1: compila `engine/librerie-ammesse.json`** con: Chart.js 4.4.x (`dist/chart.umd.min.js` o `chart.umd.js`), D3 7.x (`dist/d3.min.js`), three.js (build ES module `build/three.module.min.js`, `tipo: 'module'`), p5.js 1.x (`lib/p5.min.js`), matter-js 0.19.x (`build/matter.min.js`), Tone.js 14.x (`build/Tone.js`), GSAP 3.12.x (`dist/gsap.min.js`), marked (build UMD). Tutti da `https://cdn.jsdelivr.net/npm/<pkg>@<versione esatta>/...`. Per ciascuno verifica che l'URL risponda 200 e calcola l'hash: `curl -sL <url> | openssl dgst -sha384 -binary | openssl base64 -A` → `sri: "sha384-<hash>"`.
- [ ] **Step 2: font**: scarica tre font OFL in woff2 (un sans, un serif, un mono; per esempio Inter, Literata, JetBrains Mono, pesi 400 e 700) in `public/kernel/font/`; `public/kernel/font.css` dichiara le `@font-face` con `src: url('/kernel/font/<file>.woff2')` e famiglie `'Engine Sans'`, `'Engine Serif'`, `'Engine Mono'`.
- [ ] **Step 3: test** `tests/kernel/semi/csp.test.ts`:
```ts
const csp = costruisciCsp([lib('https://cdn.jsdelivr.net/npm/a@1.0.0/a.js', 'script'), lib('https://cdn.jsdelivr.net/npm/b@2.0.0/b.css', 'style')])
expect(csp).toContain("default-src 'none'")
expect(csp).toContain("script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net/npm/a@1.0.0/a.js")
expect(csp).toContain("style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net/npm/b@2.0.0/b.css")
expect(csp).toContain("connect-src 'self'")
expect(csp).toContain("img-src 'self' data: blob:")
expect(csp).toContain("font-src 'self' data:")
expect(csp).toContain("frame-src 'none'")
expect(csp).toContain("base-uri 'none'")
```
(`module` va in `script-src`; aggiungi anche `media-src 'self' data: blob:`, `worker-src 'self' blob:`, `form-action 'self'`.)
- [ ] **Step 4: test** `tests/kernel/semi/validatore.test.ts`, un caso per regola, su un seme minimo valido costruito da un helper `seme({ corpo, dichiarazione })`:
  - seme minimo valido → `errori` vuoto, `dichiarazione.nome` letto;
  - oltre 200 000 byte → errore che contiene `200000`;
  - blocco `<script type="application/json" id="seme">` assente o JSON invalido o senza `nome`/`descrizione`/`leve`/`librerie` → errore;
  - `librerie` con URL fuori lista → errore; URL in lista ma usato in `<script src>` senza `integrity` o con `integrity` diverso dallo `sri` → errore; con `integrity` giusto e `crossorigin="anonymous"` → ok;
  - un `https://…` qualunque nel file che non sia una libreria dichiarata → errore; `http://www.w3.org/2000/svg`, `http://www.w3.org/1999/xlink`, `http://www.w3.org/1999/xhtml` → ok;
  - `src`/`href` relativi diversi da `/kernel/font.css`, `#…`, `data:`, `blob:` → errore; `//host/…` → errore;
  - `localStorage`, `sessionStorage`, `indexedDB`, `document.cookie` → errore ciascuno;
  - `fetch(`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `import(` , `navigator.sendBeacon`, `/api/` → errore ciascuno;
  - stringa `/b/` nel file → errore (il seme non conosce il proprio percorso);
  - nessun uso di `ramo.` → avviso (nessuno stato condiviso); oltre 100 000 byte → avviso.
- [ ] **Step 5:** `npx vitest run tests/kernel/semi` → FAIL.
- [ ] **Step 6:** implementa `librerie.ts`, `csp.ts`, `validatore.ts` (scansione con espressioni regolari sul testo; i messaggi d'errore sono frasi italiane autosufficienti, pensate per essere lette da un'AI), `scripts/valida-seme.ts`; aggiungi lo script npm. Estendi `vitest.config.ts` `include` a `tests/**/*.test.ts`.
- [ ] **Step 7:** `npx vitest run tests/kernel/semi` → PASS; `npm test` verde.
- [ ] **Step 8: Commit** `feat(engine): librerie ammesse, CSP e validatore del seme` (se autorizzato).

### Task 4: Documenti del ramo

**Files:**
- Modify: `lib/kernel/schema.ts` (tabella `documenti`)
- Create: `lib/kernel/documenti.ts`, `lib/kernel/autore.ts`
- Test: `tests/kernel/documenti.test.ts`, `tests/kernel/autore.test.ts`

**Interfaces:**
- Produces:
  - DDL: `documenti(ramo TEXT NOT NULL, collezione TEXT NOT NULL, id TEXT NOT NULL, dati TEXT NOT NULL, autore_utente TEXT NOT NULL, creato_a INTEGER NOT NULL, modificato_da_utente TEXT, modificato_a INTEGER, PRIMARY KEY (ramo, collezione, id))` + indice `(ramo, collezione, creato_a)`.
  - `autoreOpaco(userId: string): Promise<string>`
  - `type Documento = { id: string; dati: Record<string, unknown>; autore: string; mio: boolean; creato_a: number; modificato_da: string | null; modificato_a: number | null }`
  - `class ErroreDocumenti extends Error { codice: 'non_valido' | 'esiste' | 'non_trovato' | 'troppo_grande' | 'pieno' }`
  - `creaDocumento(db, { ramo, collezione, userId, dati, id? }): Promise<Documento>`
  - `leggiDocumento(db, { ramo, collezione, id, userId }): Promise<Documento | null>`
  - `aggiornaDocumento(db, { ramo, collezione, id, userId, campi }): Promise<Documento>` (merge superficiale dei campi)
  - `incrementaCampo(db, { ramo, collezione, id, userId, campo, delta }): Promise<Documento>`
  - `elencaDocumenti(db, { ramo, collezione, userId, limite?, ordine?: 'creato_a' | '-creato_a', dopo?: number }): Promise<Documento[]>`
  - `copiaDocumenti(db, padre: string, figlio: string): Promise<number>`

- [ ] **Step 1: test** `tests/kernel/autore.test.ts`: stesso `userId` → stesso valore di 16 caratteri `[A-Za-z0-9_-]`; utenti diversi → valori diversi; cambiando `SESSION_SECRET` cambia.
- [ ] **Step 2: test** `tests/kernel/documenti.test.ts` (DB da `makeTestDb()` + `initSchema`):
  - `creaDocumento` senza id genera un id; `autore` = `autoreOpaco(userId)`; `mio` true per chi crea, false letto da un altro utente;
  - `creaDocumento` con id esistente → `ErroreDocumenti` codice `esiste`;
  - `aggiornaDocumento` da un altro utente: unisce i campi (`{a:1,b:2}` + `{b:3}` → `{a:1,b:3}`), `autore` invariato, `modificato_da` = autore opaco di chi aggiorna;
  - `aggiornaDocumento` su id assente → `non_trovato`;
  - `incrementaCampo` su documento assente lo crea con `{campo: delta}`; 50 chiamate concorrenti con `Promise.all` di delta 1 → valore 50;
  - dati oltre 16 384 byte → `troppo_grande`; collezione o id fuori regex → `non_valido`; 10 001° documento → `pieno` (testalo abbassando il limite tramite parametro opzionale `limiti` della funzione, non creando 10 000 righe);
  - `elencaDocumenti` ordina per `creato_a` crescente di default, `-creato_a` decrescente, rispetta `limite` (massimo 500) e `dopo`;
  - isolamento: documenti del ramo `a` non compaiono elencando il ramo `b`;
  - `copiaDocumenti('a','b')` copia tutte le righe di `a` mantenendo `autore_utente` e timestamp; ritorna il numero di righe.
- [ ] **Step 3:** `npx vitest run tests/kernel/documenti.test.ts tests/kernel/autore.test.ts` → FAIL.
- [ ] **Step 4:** implementa. `incrementaCampo` in un solo statement: `INSERT … ON CONFLICT(ramo, collezione, id) DO UPDATE SET dati = json_set(dati, '$.' || ?, coalesce(json_extract(dati, '$.' || ?), 0) + ?)`, con il campo validato dalla regex prima di comporlo.
- [ ] **Step 5:** test → PASS; `npm test` verde.
- [ ] **Step 6: Commit** `feat(kernel): documenti condivisi del ramo` (se autorizzato).

### Task 5: API `ramo`

**Files:**
- Create: `lib/kernel/api-ramo.ts`, `app/api/ramo/[id]/[collezione]/route.ts`, `app/api/ramo/[id]/[collezione]/[doc]/route.ts`, `app/api/ramo/[id]/[collezione]/[doc]/incrementa/route.ts`
- Test: `tests/kernel/api-ramo.test.ts`

**Interfaces:**
- Consumes: Task 4 (tutte le funzioni documenti), `getBranch`, `getSession`/cookie di sessione.
- Produces: `gestisciApiRamo(db, richiesta: { metodo: 'GET' | 'POST' | 'PATCH'; ramo: string; collezione: string; doc?: string; azione?: 'incrementa'; corpo?: unknown; query?: URLSearchParams; userId: string | null }): Promise<{ stato: number; corpo: unknown }>`. Contratto HTTP:
  - `GET /api/ramo/<id>/<collezione>?limite&ordine&dopo` → 200 `{ documenti: Documento[] }`
  - `POST /api/ramo/<id>/<collezione>` corpo `{ dati, id? }` → 201 `{ documento }`
  - `GET /api/ramo/<id>/<collezione>/<doc>` → 200 `{ documento }` | 404
  - `PATCH /api/ramo/<id>/<collezione>/<doc>` corpo `{ campi }` → 200 `{ documento }`
  - `POST /api/ramo/<id>/<collezione>/<doc>/incrementa` corpo `{ campo, delta }` → 200 `{ documento }`
  - errori: senza sessione 401; ramo inesistente o non `alive` 404; `ErroreDocumenti` → `non_valido`/`troppo_grande` 400, `esiste` 409, `non_trovato` 404, `pieno` 413; corpo `{ errore: codice }`. Nessun metodo DELETE (405).

- [ ] **Step 1: test** `tests/kernel/api-ramo.test.ts` su `gestisciApiRamo` con DB di test: un caso per ogni riga del contratto sopra, più `delta` non numerico → 400 e ramo `archived` → 404.
- [ ] **Step 2:** → FAIL.
- [ ] **Step 3:** implementa `gestisciApiRamo`; le route sono adattatori sottili (leggono sessione dal cookie, `params`, corpo JSON) che chiamano `gestisciApiRamo` e rispondono con `NextResponse.json`. Le route di `/api/*` restano dietro il middleware esistente.
- [ ] **Step 4:** → PASS; `npx tsc --noEmit` verde.
- [ ] **Step 5: Commit** `feat(kernel): API documenti del ramo` (se autorizzato).

### Task 6: Cliente iniettato (telemetria + `ramo`) unico per kernel e semi

**Files:**
- Create: `public/kernel/cliente.js`
- Delete: `app/TelemetryProvider.tsx`, `lib/kernel/telemetry-client.ts`
- Modify: `app/layout.tsx` (carica `/kernel/cliente.js` al posto del provider)
- Test: `tests/kernel/cliente.test.ts` (sostituisce `tests/kernel/telemetry-client.test.ts`, che si elimina)

**Interfaces:**
- Consumes: contratto HTTP di Task 5; endpoint `/api/telemetry` esistente.
- Produces: script classico (nessun `import`/`export`) che definisce `globalThis.Esperimento` con `buildSelector(el)`, `clickText(el)`, `inputText(el)`, `isProtectedInput(el)`, `throttle(fn, ms)`, `deliverTelemetry(payload, endpoint?)`, `creaOggettoRamo(config, fetchImpl?)`, `avvia()`. Se `globalThis.__ESPERIMENTO_NO_AVVIO` non è vero chiama `avvia()`. `avvia()`:
  - installa la telemetria (stesse regole e stessi eventi del `TelemetryProvider` + `telemetry-client.ts` portati in Task 1; pageview al caricamento e a ogni `history.pushState/replaceState/popstate`);
  - se esiste `globalThis.__ESPERIMENTO` (`{ ramo: string, io: string }`, iniettato dal kernel solo sulle pagine dei rami) definisce `globalThis.ramo = creaOggettoRamo(__ESPERIMENTO)`.
- `ramo` (API pubblica del contratto): `elenca(collezione, { limite?, ordine?, dopo? }?) → Promise<Documento[]>`, `leggi(collezione, id) → Promise<Documento | null>`, `crea(collezione, dati, id?) → Promise<Documento>`, `aggiorna(collezione, id, campi) → Promise<Documento>`, `incrementa(collezione, id, campo, delta = 1) → Promise<Documento>`, `io() → string`, `locale.get(chiave) → unknown`, `locale.set(chiave, valore)`, `locale.remove(chiave)`. Gli errori HTTP diventano `Error` con `.codice` = `errore` del corpo. `locale` usa `localStorage` con prefisso `ramo:<id>:` e valori JSON.

- [ ] **Step 1: test** `tests/kernel/cliente.test.ts` (`// @vitest-environment happy-dom`, `globalThis.__ESPERIMENTO_NO_AVVIO = true` prima di `await import('../../public/kernel/cliente.js')`): porta tutti i casi di `tests/kernel/telemetry-client.test.ts` della versione del 12/11 (`clickText`, `isProtectedInput`, `inputText`, `buildSelector`, `throttle`, `deliverTelemetry`) su `globalThis.Esperimento`, più:
  - `creaOggettoRamo({ramo:'blu', io:'abc'}, fetchFinto).crea('voci', {t:'x'})` chiama `POST /api/ramo/blu/voci` con corpo `{"dati":{"t":"x"}}`;
  - `incrementa('punti','p1','n')` chiama `POST /api/ramo/blu/punti/p1/incrementa` con `{"campo":"n","delta":1}`;
  - risposta 409 `{errore:'esiste'}` → la promessa rifiuta con `codice === 'esiste'`;
  - `io()` → `'abc'`; `locale.set('k', {a:1})` scrive `localStorage['ramo:blu:k']` = `'{"a":1}'` e `locale.get('k')` → `{a:1}`.
- [ ] **Step 2:** → FAIL.
- [ ] **Step 3:** scrivi `public/kernel/cliente.js` (ES2020, nessuna dipendenza); aggiorna `app/layout.tsx` con `<script src="/kernel/cliente.js" defer />`; elimina provider, `telemetry-client.ts` e il vecchio test.
- [ ] **Step 4:** `npm test`, `npx tsc --noEmit` → verdi.
- [ ] **Step 5: Commit** `feat(kernel): cliente unico per telemetria e oggetto ramo` (se autorizzato).

### Task 7: Rotta del ramo

**Files:**
- Create: `lib/kernel/semi/percorsi.ts`, `lib/kernel/semi/servi-ramo.ts`, `app/b/[id]/route.ts`
- Modify: `next.config.ts` (`outputFileTracingIncludes: { '/b/[id]': ['./rami/**/*'] }`)
- Test: `tests/kernel/semi/servi-ramo.test.ts`

**Interfaces:**
- Consumes: `costruisciCsp`, `caricaLibrerie` (Task 3), `autoreOpaco` (Task 4), `getBranch`, `setSessionBranch`, `requireSession`.
- Produces:
  - `dirRami(): string` (`process.env.RAMI_DIR ?? './rami'`, assoluto), `dirLineage(): string` (`LINEAGE_DIR ?? './lineage'`), `idValido(id: string): boolean`
  - `iniettaKernel(html: string, config: { ramo: string; io: string }): string`
  - `leggiSeme(id: string): Promise<string | null>`

- [ ] **Step 1: test** `tests/kernel/semi/servi-ramo.test.ts`:
  - `iniettaKernel` su `<!doctype html><html><head><title>x</title></head><body><script>1</script></body></html>` → la stringa `window.__ESPERIMENTO={"ramo":"blu","io":"abc"}` e `<script src="/kernel/cliente.js"></script>` compaiono subito dopo `<head>` e prima di `<title>`;
  - senza `<head>` → iniettati prima del primo `<script`; senza `<head>` né `<script>` → all'inizio del documento dopo un eventuale `<!doctype …>` (insensibile alle maiuscole);
  - `</script>` dentro i valori di config viene neutralizzato (serializza con `<` → `<`);
  - `idValido`: `blu`, `ramo-3` ok; `../x`, `Blu`, `a/b`, stringa di 33 caratteri → false;
  - `leggiSeme` con `RAMI_DIR` temporanea: legge `rami/blu/index.html`; id non valido o file assente → `null`.
- [ ] **Step 2:** → FAIL.
- [ ] **Step 3:** implementa; `app/b/[id]/route.ts` `GET`: `requireSession()`; `idValido` e `getBranch(...).status === 'alive'` altrimenti `redirect('/lobby')`; `setSessionBranch` se cambia; `leggiSeme` (`null` → 404 «Seme non trovato»); risposta HTML con `iniettaKernel(html, { ramo: id, io: await autoreOpaco(session.user_id) })` e header `Content-Type: text/html; charset=utf-8`, `Content-Security-Policy: costruisciCsp(caricaLibrerie())`, `Cache-Control: no-store`.
- [ ] **Step 4:** → PASS; `npm test`, `npx tsc --noEmit` verdi.
- [ ] **Step 5: Commit** `feat(kernel): il kernel serve i semi HTML` (se autorizzato).

### Task 8: Semina

**Files:**
- Create: `lib/kernel/semi/semina.ts`, `lib/kernel/semi/id-ramo.ts`, `scripts/semina.ts`
- Modify: `package.json` (`"semina": "tsx --env-file-if-exists=.env scripts/semina.ts"`), `lib/kernel/branches.ts` (aggiungi `creaRamo`)
- Test: `tests/kernel/semi/semina.test.ts`

**Interfaces:**
- Consumes: `validaSeme`, `caricaLibrerie`, `dirRami`, `dirLineage`.
- Produces:
  - `POOL_ID = ['rosso','blu','verde','giallo','viola','arancio','azzurro','rosa','grigio','marrone']`
  - `prossimoId(db): Promise<string>` → primo id del pool mai usato in `branches` (qualunque stato), poi `ramo-<n>`
  - `creaRamo(db, { id, parentId: string | null, generazione: number }): Promise<void>` (riga `branches` alive con `born_generation` = `current_generation` = `generazione`)
  - `semina(db, { percorso: string; id?: string }): Promise<{ id: string; avvisi: string[] }>` — lancia `Error` con gli errori del validatore uniti da `\n` se il seme non è valido, o se `id` esiste già
  - CLI: `npm run semina -- <percorso> [id]`

- [ ] **Step 1: test** `tests/kernel/semi/semina.test.ts` (DB di test, `RAMI_DIR`/`LINEAGE_DIR` temporanee, seme valido scritto nel test):
  - `semina` senza id → `id === 'rosso'`; seconda semina → `'blu'`; con un ramo `rosso` archiviato il prossimo resta `'blu'`;
  - crea `RAMI_DIR/<id>/index.html` identico al seme, riga `branches` alive a gen 0, riga `generations` numero 0 con `model = 'seed'` e changelog `Seme «<nome>»: <descrizione>`, cartella `LINEAGE_DIR/<id>/gen-0/` con `index.html` e `changelog.md`;
  - seme non valido → rifiuta con messaggio che contiene l'errore del validatore e non crea nulla;
  - `id` già esistente → rifiuta;
  - `percorso` può essere la cartella (`semi/x`) o il file (`semi/x/index.html`).
  (Lo screenshot di gen 0 non lo fa la semina, che non ha un server: lo produce `npm run ciclo:anteprima` del piano 2, Task 3. Fino ad allora la lobby mostra il riquadro «anteprima».)
- [ ] **Step 2:** → FAIL.
- [ ] **Step 3:** implementa (`semina` esegue `initSchema` sul DB prima di scrivere, così il comando funziona su DB nuovo).
- [ ] **Step 4:** → PASS.
- [ ] **Step 5: Commit** `feat(engine): comando di semina` (se autorizzato).

### Task 9: Lobby con anteprime e link diretti

**Files:**
- Modify: `app/(kernel)/lobby/page.tsx`
- Delete: `app/(kernel)/lobby/actions.ts`
- Create: `app/api/anteprima/[id]/route.ts`, `lib/kernel/semi/anteprima.ts`
- Test: `tests/kernel/semi/anteprima.test.ts`

**Interfaces:**
- Consumes: `dirLineage`, `idValido`, `getBranch`.
- Produces: `percorsoAnteprima(id: string, generazione: number): string | null` → il path di `LINEAGE_DIR/<id>/gen-<g>/screenshot.png` se esiste, altrimenti quello della generazione più alta ≤ g che ne ha uno, altrimenti `null`.

- [ ] **Step 1: test** su `percorsoAnteprima` con lineage temporanea: esiste per gen 2 → path gen 2; manca per gen 3 ma esiste per gen 1 → path gen 1; nessuno → `null`; id non valido → `null`.
- [ ] **Step 2:** → FAIL.
- [ ] **Step 3:** implementa; la route (`GET`, richiede sessione) risponde `image/png` o 404. Lobby: ogni card è un `<a href="/b/<id>">` (navigazione completa, perché `/b/<id>` non è una pagina React) con `<img src="/api/anteprima/<id>?g=<gen>" alt="">` se `percorsoAnteprima` non è `null`, altrimenti il riquadro «anteprima» di oggi. `COLOR_MAP` copre tutto `POOL_ID`.
- [ ] **Step 4:** → PASS; `npx tsc --noEmit` verde.
- [ ] **Step 5: Commit** `feat(kernel): lobby con anteprime dei rami` (se autorizzato).

### Task 10: Contratto, seme di esempio, e2e e README

**Files:**
- Create: `engine/CONTRATTO-SEME.md`, `semi/esempio/index.html`, `tests/kernel/e2e/seme-html.spec.ts`
- Modify: `tests/kernel/e2e/global-setup.ts`, `tests/kernel/e2e/contract.spec.ts`, `tests/kernel/e2e/register-and-seed.spec.ts`, `tests/kernel/e2e/telemetry.spec.ts`, `playwright.config.ts` (env `RAMI_DIR=./.test-tmp/rami`, `LINEAGE_DIR=./.test-tmp/lineage`), `README.md`, `.gitignore` (aggiungi `/.ciclo/`; togli `/lineage/` dall'ignore: nei fork rami e lineage si committano)
- Test: e2e

**Interfaces:**
- Consumes: tutto il piano.
- Produces: `engine/CONTRATTO-SEME.md`, documento autosufficiente da consegnare a un'AI, con: le regole 1–8 della spec §5 alla lettera; l'API `ramo` di Task 6 con semantica (spec §4.2); le librerie da `engine/librerie-ammesse.json` (nome, uso, tag `<script>` pronto con `integrity` e `crossorigin`); i font (`<link rel="stylesheet" href="/kernel/font.css">` e le tre famiglie); il formato del blocco di dichiarazione con un esempio; il comando `npm run valida-seme`.

- [ ] **Step 1:** scrivi `engine/CONTRATTO-SEME.md`.
- [ ] **Step 2:** scrivi `semi/esempio/index.html`: piccolo, conforme, nessuna libreria esterna, almeno una leva dichiarata; usa `ramo.crea` + `ramo.elenca` (un contenuto condiviso che si accumula, con un campo di testo) e `ramo.incrementa` (un contatore condiviso); attributi `data-testid`: `esempio-campo`, `esempio-invia`, `esempio-lista`, `esempio-contatore`. Verifica: `npm run valida-seme -- semi/esempio` → nessun errore.
- [ ] **Step 3:** `global-setup.ts`: dopo `initSchema`, pianta `semi/esempio` con `semina(...)` usando le dir di `.test-tmp`.
- [ ] **Step 4: e2e** `seme-html.spec.ts`:
  - utente A scrive «ciao dal test» in `esempio-campo` e invia; utente B (altro contesto) entra e vede il testo in `esempio-lista`;
  - A clicca `esempio-contatore` due volte, B ricarica e vede il valore aumentato di 2;
  - la risposta di `/b/<id>` ha header `content-security-policy` che contiene `default-src 'none'`;
  - uno script esterno non ammesso aggiunto dal test via `page.addScriptTag({ url: 'https://example.com/x.js' })` fallisce (CSP) e non esegue;
  - telemetria: evento `input` con `text = 'ciao dal test'` sul ramo; nessun evento `input` con `text = '1234'` su `/register`.
  Aggiorna `contract.spec.ts`, `register-and-seed.spec.ts`, `telemetry.spec.ts`: al posto dei `data-testid` del muro usano quelli del seme di esempio.
- [ ] **Step 5:** `npm run test:e2e` → tutti verdi; `npm test` e `npx tsc --noEmit` verdi.
- [ ] **Step 6:** README: riscrivi per sviluppatori (cos'è l'engine; tre territori; fork della repo → seme in `semi/<nome>/` costruito da un'AI con `engine/CONTRATTO-SEME.md` → `npm run valida-seme` → `npm run db:init` → `npm run semina` → `npm run dev`); rimanda al piano 2 per il ciclo notturno.
- [ ] **Step 7: Commit** `feat(engine): contratto, seme di esempio, e2e` (se autorizzato).
