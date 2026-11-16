# Engine 3/3 — Esecutore cloud su GitHub Actions — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** un workflow GitHub Actions notturno esegue il ciclo dell'engine via API su utenti reali (DB kernel su Turso) e pubblica le nuove generazioni con commit e push, senza interventi umani.

**Architecture:** un runner Node (`scripts/ciclo-notturno.ts`) chiama direttamente le funzioni deterministiche del piano 2 (`estraiFinestra`, `applicaProposta`, `forka`, `inattivi`, `archivia`) e usa un agente via Claude Agent SDK solo per il passo creativo (digest e proposte, con il prompt `engine/prompt/digest.md`). In CI l'app gira con `next start` contro Turso per l'health check; il deploy pubblico (es. Vercel) parte dal push.

**Tech Stack:** Node 22, TypeScript, `@anthropic-ai/claude-agent-sdk` (unica dipendenza nuova, dell'engine, non dei semi), GitHub Actions, Turso, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-13-engine-semi-html-design.md` (§7.1). Presuppone i piani 1 e 2.

## Global Constraints

- Prima di scrivere codice che usa l'SDK, **caricare la skill `claude-api`** e seguirne model id, parametri e uso dell'Agent SDK.
- Modello da variabile `CLAUDE_MODEL` (default `claude-sonnet-5-5`), registrato in ogni generazione.
- Stesse regole di worktree, branch e commit dei piani 1–2 per lo sviluppo; il **workflow** in CI committa e pubblica da solo (è l'automatismo richiesto), solo su `rami/` e `lineage/`.
- Il workflow non fa nulla (exit 0) se non ci sono rami vivi.
- Segreti: `ANTHROPIC_API_KEY`, `TURSO_KERNEL_URL`, `TURSO_KERNEL_TOKEN`, `SESSION_SECRET`, `INVITE_CODE`, `SONDA_PIN`. Variabili: `CLAUDE_MODEL`.
- Archiviazione su giorni reali: `inattivi(db, { giorni: 7, ora: Date.now() })`.

## Review Focus

1. L'agente non scrive la proposta o la scrive fuori da `LAVORO_DIR` → il ramo salta la notte con motivo nel log, nessuna modifica (test in Task 1).
2. Due esecuzioni sovrapposte (cron + avvio manuale) → la seconda attende o esce (`concurrency` in Task 2).
3. Push rifiutato perché il branch remoto è avanzato → rebase e un solo nuovo tentativo, poi fallimento visibile (Task 2).
4. Errore API a metà notte → i rami già applicati restano registrati, la finestra non viene chiusa e la notte dopo riparte dalla stessa `da` (test in Task 1).
5. Nessun ramo sopra soglia → nessuna chiamata al modello (test in Task 1).

---

### Task 1: Runner notturno via API

**Files:**
- Modify: `package.json` (dipendenza `@anthropic-ai/claude-agent-sdk`; script `"ciclo:notturno": "tsx --env-file-if-exists=.env scripts/ciclo-notturno.ts"`)
- Create: `lib/ciclo/notte.ts`, `lib/ciclo/agente-sdk.ts`, `scripts/ciclo-notturno.ts`
- Test: `tests/ciclo/notte.test.ts`

**Interfaces:**
- Consumes: `estraiFinestra`, `ultimaFinestra`, `chiudiFinestra` (piano 2 Task 2), `applicaProposta` (Task 3), `forka`, `inattivi`, `archivia` (Task 4), `engine/prompt/digest.md`, `DIGEST_SCHEMA` (piano 2 Task 5).
- Produces:
  - `type EseguiAgente = (prompt: string, opz: { cwd: string; modello: string }) => Promise<unknown>` (ritorna il JSON finale dell'agente)
  - `eseguiNotte(db, opz: { progetto; base; modello; ora: number; agente: EseguiAgente; applica?; fork?; }): Promise<{ esiti: { ramo: string; esito: string }[] }>` — sequenza: `inattivi` → `archivia`; finestra `[ultimaFinestra, ora]` → `estraiFinestra` → scrive `.ciclo/notte-<ora>/`; se nessun ramo sopra soglia → `chiudiFinestra` ed esce senza chiamare `agente`; altrimenti un'unica chiamata `agente` con le `Variabili:` di `digest.md`; per ogni ramo con proposta: `applicaProposta`, poi `forka` se richiesto; `chiudiFinestra` solo se `agente` non ha lanciato, dopo applicazioni e fork. Integrità (piano 2, fix finale): `istantanea(progetto)` prima di `agente`, `verifica(progetto, albero)` dopo (`lib/ciclo/integrita.ts`); `initSchema` all'avvio; `applicaProposta`/`forka` con `giorno` se noto e senza `gestisciSegnali` (i segnali li gestisce il runner); schema della risposta da `engine/digest-schema.json`; motivazione del fork da `LAVORO_DIR/<id>/motivazione.txt`.
  - `agenteSdk: EseguiAgente` in `lib/ciclo/agente-sdk.ts` — Agent SDK con strumenti di lettura/scrittura file e Bash limitati a `cwd`, permesso di scrittura solo in `.ciclo/`.

- [ ] **Step 1: test** `tests/ciclo/notte.test.ts` (agente, applica e fork finti; DB di test con il seme di esempio piantato):
  - nessun ramo sopra soglia → `agente` mai chiamato, finestra chiusa;
  - ramo sopra soglia, l'agente scrive `proposta.html`/`changelog.md`/`digest.md` → `applica` chiamato con quei contenuti; con `forkRichiesto` → `fork` chiamato dopo `applica`;
  - l'agente non scrive la proposta → esito `salta: proposta mancante`, `applica` non chiamato;
  - `agente` lancia → `esiti` riporta l'errore e `ultimaFinestra` resta invariata;
  - ramo inattivo da 8 giorni → archiviato prima dell'estrazione.
- [ ] **Step 2:** → FAIL. **Step 3:** implementa `notte.ts`, poi `agente-sdk.ts` (seguendo la skill `claude-api`) e lo script CLI (`--base`, `--modello`). **Step 4:** → PASS; `npx tsc --noEmit` verde.
- [ ] **Step 5: Commit** `feat(ciclo): runner notturno via API` (se autorizzato).

### Task 2: Workflow GitHub Actions

**Files:**
- Create: `.github/workflows/ciclo-notturno.yml`

**Interfaces:**
- Consumes: `npm run ciclo:notturno`.

- [ ] **Step 1:** scrivi il workflow: `on: schedule (cron '0 3 * * *')` + `workflow_dispatch`; `concurrency: { group: ciclo-notturno, cancel-in-progress: false }`; `permissions: contents: write`; passi: checkout, setup-node 22 con cache npm, `npm ci`, `npx playwright install --with-deps chromium`, `npm run build`, avvio `npm start -- -p 3000 &` con i segreti come env, attesa di `/api/health` (max 60 s), `npm run ciclo:notturno -- --base http://localhost:3000 --modello "${{ vars.CLAUDE_MODEL || 'claude-sonnet-5-5' }}"`, poi se `git status --porcelain rami lineage` non è vuoto: `git add rami lineage`, commit `ciclo notturno <data UTC>` come `github-actions[bot]`, `git push` con un solo `git pull --rebase` di ritentativo. Il runner esce 0 senza rami vivi.
- [ ] **Step 2: verifica** con `act` se disponibile, altrimenti `workflow_dispatch` su un fork di prova con un DB Turso di prova (chiedere a Davide le credenziali; non usarle mai fuori dai segreti del repo).
- [ ] **Step 3: Commit** `ci: ciclo notturno su GitHub Actions` (se autorizzato).

### Task 3: Documentazione per sviluppatori (cloud)

**Files:**
- Modify: `README.md`, `.env.example`

- [ ] **Step 1:** README, sezione «Ciclo in cloud»: creare il DB Turso e lanciare `npm run db:init` contro di esso; pubblicare l'app (es. Vercel) con le stesse variabili; impostare segreti e variabile `CLAUDE_MODEL` nel repo; **abilitare le Actions nel fork** (GitHub disattiva i workflow pianificati nei fork); un esperimento gira o in locale o in cloud, mai entrambi; costi indicativi (una chiamata agente per notte con rami sopra soglia).
- [ ] **Step 2:** `.env.example`: aggiungi `SONDA_PIN`, `CLAUDE_MODEL`, `ANTHROPIC_API_KEY` (commentata), `RAMI_DIR`, `LINEAGE_DIR` con i default.
- [ ] **Step 3: Commit** `docs: ciclo notturno in cloud` (se autorizzato).
