# Engine 2/3 — Ciclo notturno indipendente dal seme — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** il ciclo notturno (estrazione → digest e proposta → gate e registro → fork → archiviazione) funziona per qualunque seme HTML; la parte deterministica sono comandi npm, la parte creativa sono prompt in `engine/prompt/`, e la skill `simula-giorni` li orchestra in locale.

**Architecture:** l'agente non scrive mai nella repo: produce file in `.ciclo/` (proposta HTML, changelog, digest), poi comandi deterministici (`ciclo:applica`, `ciclo:fork`) validano, installano, verificano e registrano. I dati per il digest arrivano da `ciclo:estrai`, che usa il client libSQL (funziona su file e su Turso), non `sqlite3`. I prompt sono file markdown letti dall'agente: un esecutore passa solo le variabili.

**Tech Stack:** TypeScript (tsx per i CLI), libSQL, Playwright (health check), Vitest; Workflow di Claude Code per l'esecutore locale.

**Spec:** `docs/superpowers/specs/2026-11-13-engine-semi-html-design.md` (§7, §8). Presuppone il piano 1 completato.

## Global Constraints

- Stesse regole di worktree, branch e commit del piano 1 (commit solo se autorizzati da Davide).
- Nessuna nuova dipendenza npm.
- Soglia per ramo: **≥ 3 sessioni attive da ≥ 2 utenti distinti** nella finestra.
- Cap rami vivi: **4**. Archiviazione: **7 giorni** senza sessioni (giorni virtuali in locale, reali in cloud).
- L'utente sonda `hc_probe` è escluso da ogni statistica; PIN da env `SONDA_PIN` (default `9999`).
- I prompt in `engine/` non nominano mai un seme, un colore, un gene o un id di ramo concreto.
- Cartella di lavoro del ciclo: `.ciclo/` (gitignorata nel piano 1).
- Modello registrato in ogni generazione: valore passato con `--modello` (default `claude-sonnet-5-5`).

## Review Focus

1. Proposta HTML che rompe la pagina solo a runtime (eccezione JS al caricamento) → gate fallito, file precedente ripristinato byte per byte (test in Task 3).
2. Server non raggiungibile durante l'health check → gate fallito con motivo leggibile, nessuna generazione registrata (test in Task 3).
3. Fork richiesto con 4 rami vivi → rifiutato senza toccare nulla (test in Task 4).
4. Finestra con migliaia di eventi `input` (uno per battitura) → l'estratto riporta solo l'ultima bozza per sessione e selettore, non tutte (test in Task 2).
5. Due notti consecutive senza nuovi eventi → l'estratto ha `sopraSoglia: false` per tutti e nessuna proposta viene applicata (test in Task 2).

---

### Task 1: Costituzione e prompt dell'engine

**Files:**
- Create: `engine/COSTITUZIONE.md`, `engine/prompt/digest.md`, `engine/prompt/esegui.md`
- Test: `tests/engine/prompt.test.ts`

**Interfaces:**
- Produces: prompt che dichiarano in testa le variabili attese, in un blocco `Variabili:` che l'esecutore compila:
  - `digest.md`: `PROGETTO`, `ESTRATTO_DIR` (cartella di `ciclo:estrai`), `LAVORO_DIR` (dove scrivere le proposte), `GIORNO`. Istruzioni: leggere `riepilogo.json` ed `estratto-<id>.json`, `engine/COSTITUZIONE.md`, `engine/CONTRATTO-SEME.md`, `engine/librerie-ammesse.json`, `rami/<id>/index.html`, gli ultimi 3 changelog in `lineage/<id>/`; per ogni ramo sopra soglia scrivere in `LAVORO_DIR/<id>/` `proposta.html` (file completo), `changelog.md` (osservato / cambio / perché), `digest.md`; se chiede il fork, anche `figlio.html` e `figlio-changelog.md` con la mutazione per il segmento che si stacca. Prima di consegnare, eseguire `npm run valida-seme -- LAVORO_DIR/<id>/proposta.html` (e `figlio.html`) e correggere finché non ci sono errori. Risposta finale in JSON: `{ day, rami: [{ id, sopraSoglia, proposta, forkRichiesto, motivazioneFork, segmento }], riepilogo }` (è il `DIGEST_SCHEMA` di Task 5).
  - `esegui.md`: istruzioni per l'agente esecutore dei comandi deterministici (solo nell'esecutore locale): esegue i comandi ricevuti, non modifica file, riporta lo stdout JSON.
- `COSTITUZIONE.md`: il testo della costituzione attuale (priorità a/b/c, geni premiati, testi come segnale di prima classe, fork per divergenza con segmento, divieto di dark pattern, comprensibile senza istruzioni, < 3 s, changelog onesto), riscritto senza riferimenti a semi, più: «il seme deve restare valido secondo `engine/CONTRATTO-SEME.md`; puoi usare qualunque libreria di `engine/librerie-ammesse.json`; lo stato condiviso cresce soltanto; puoi far riaffiorare documenti già registrati». Fonte del testo: `digestPrompt` in `../experiment_loop/.claude/skills/simula-giorni/workflow.js` (versione del 13/11).

- [ ] **Step 1: test** `tests/engine/prompt.test.ts`: i tre file esistono; `digest.md` contiene `Variabili:` e i nomi `PROGETTO`, `ESTRATTO_DIR`, `LAVORO_DIR`, `GIORNO`; nessuno dei tre contiene (case-insensitive) `muro`, `tela`, `fune`, `mattonell`, `rosso`, `viola`, `seed-`, `NON e disponibile`.
- [ ] **Step 2:** → FAIL. **Step 3:** scrivi i file. **Step 4:** → PASS.
- [ ] **Step 5: Commit** `feat(engine): costituzione e prompt indipendenti dal seme` (se autorizzato).

### Task 2: Estrattore della finestra

**Files:**
- Modify: `lib/kernel/schema.ts` (tabella `cicli(id INTEGER PRIMARY KEY AUTOINCREMENT, da INTEGER NOT NULL, a INTEGER NOT NULL, esecutore TEXT NOT NULL, eseguito_a INTEGER NOT NULL)`)
- Create: `lib/ciclo/estrai.ts`, `lib/ciclo/finestra.ts`, `scripts/ciclo-estrai.ts`
- Modify: `package.json` (`"ciclo:estrai": "tsx --env-file-if-exists=.env scripts/ciclo-estrai.ts"`)
- Test: `tests/ciclo/estrai.test.ts`

**Interfaces:**
- Consumes: `validaSeme` (per leggere la dichiarazione), `dirRami`, `dirLineage`.
- Produces:
  - `ultimaFinestra(db): Promise<number>` (`a` dell'ultimo ciclo, o 0) e `chiudiFinestra(db, { da, a, esecutore }): Promise<void>`
  - `estraiFinestra(db, { da: number; a: number }): Promise<Estratto>` con
    `Estratto = { da, a, rami: EstrattoRamo[], lobby: Record<string, number> }` e
    `EstrattoRamo = { id, generazione, sessioni, utenti, sopraSoglia, ultimaSessione: number | null, dichiarazione, click: { selettore, testo, n, utenti }[], bozze: { sessione, utente, selettore, testo, len }[], scroll: { sessione, max }[], durate: { sessione, ms }[], errori: { testo, n }[], frustrazione: { rageClick: { selettore, sessione }[], sessioniBrevi: number }, demografia: Record<utente, { sex, age_band, education, profession }>, documenti: { collezione, totale, nuovi, campi: string[], ultimi: unknown[] }[] }`
  - CLI: `npm run ciclo:estrai -- --out <dir> [--da <ms>|auto] [--a <ms>] [--chiudi <esecutore>]` scrive `<dir>/riepilogo.json` (`{ da, a, rami: [{ id, sessioni, utenti, sopraSoglia }] }`) e `<dir>/estratto-<id>.json`; con `--chiudi` registra la finestra in `cicli`.

- [ ] **Step 1: test** `tests/ciclo/estrai.test.ts` (DB di test con utenti, eventi e documenti inseriti dal test):
  - 3 sessioni da 2 utenti → `sopraSoglia: true`; 3 sessioni da 1 utente → false; eventi fuori finestra ignorati; `hc_probe` escluso da tutto;
  - 400 eventi `input` sulla stessa sessione e selettore → una sola voce in `bozze`, con il testo dell'ultimo evento (per `client_ts`, poi `seq`);
  - ≥ 5 click sullo stesso selettore entro 5 s nella stessa sessione → una voce in `rageClick`; sessione con durata < 15 s conta in `sessioniBrevi`;
  - `documenti`: totale e `nuovi` (creati nella finestra) per collezione, `ultimi` al massimo 20;
  - `lobby`: per ogni ramo, sessioni in cui il primo pageview su `/b/<id>` segue un pageview su `/lobby`;
  - `ultimaFinestra` → 0 su DB nuovo; dopo `chiudiFinestra({da:1,a:5,…})` → 5.
- [ ] **Step 2:** → FAIL. **Step 3:** implementa (query libSQL, aggregazioni in TS). **Step 4:** → PASS.
- [ ] **Step 5: Commit** `feat(ciclo): estrattore della finestra` (se autorizzato).

### Task 3: Gate, applicazione e registro

**Files:**
- Create: `lib/ciclo/salute.ts`, `lib/ciclo/registra.ts`, `lib/ciclo/applica.ts`, `lib/ciclo/sonda.ts`, `scripts/ciclo-applica.ts`
- Create: `scripts/ciclo-anteprima.ts`
- Modify: `package.json` (`"ciclo:applica": "tsx --env-file-if-exists=.env scripts/ciclo-applica.ts"`, `"ciclo:anteprima": "tsx --env-file-if-exists=.env scripts/ciclo-anteprima.ts"`)
- Test: `tests/ciclo/applica.test.ts`, `tests/ciclo/registra.test.ts`

**Interfaces:**
- Consumes: `validaSeme`, `caricaLibrerie`, `dirRami`, `dirLineage`, `getBranch`, `createUser` del kernel (per la sonda).
- Produces:
  - `assicuraSonda(db): Promise<void>` (crea `hc_probe` con `SONDA_PIN` se manca)
  - `type EsitoSalute = { ok: true } | { ok: false; motivo: string }`
  - `controllaSalute(opz: { base: string; id: string; screenshot: string; invito: string; pin: string }): Promise<EsitoSalute>` — Playwright: login della sonda, apre `/b/<id>`, attende il load, fallisce su `pageerror` o se nessuna POST a `/api/telemetry` parte entro 20 s dopo un click sul body, salva lo screenshot full page.
  - `registraGenerazione(db, { id, html, changelog, digest, modello, screenshot }): Promise<number>` → nuova generazione N+1: riga `generations`, `branches.current_generation`, `lineage/<id>/gen-<N+1>/` con `index.html`, `changelog.md` (+ riga finale `modello <modello>`), `digest.md`, `screenshot.png`
  - `type EsitoApplica = { applicata: true; generazione: number } | { applicata: false; motivo: string }`
  - `applicaProposta(db, opz: { id; propostaHtml; changelog; digest; modello; base; invito; pin; eseguiTest?: () => Promise<boolean>; salute?: typeof controllaSalute }): Promise<EsitoApplica>` — ordine: ramo vivo → `validaSeme` (errori → motivo con gli errori) → backup `index.html` → scrittura → `eseguiTest` (default: `npm test`, exit 0) → `salute` → registro. Qualunque fallimento dopo la scrittura ripristina il backup e scrive `lineage/<id>/gen-<N+1>-scartata.md` col motivo.
  - CLI: `npm run ciclo:applica -- <id> --proposta <f> --changelog <f> --digest <f> --base <url> [--modello <m>]` stampa `EsitoApplica` in JSON; `invito` da `INVITE_CODE`, `pin` da `SONDA_PIN`.
  - CLI: `npm run ciclo:anteprima -- <id> --base <url>` → `controllaSalute` sulla generazione corrente e screenshot in `lineage/<id>/gen-<corrente>/screenshot.png` (serve dopo la semina, per la gen 0); stampa `EsitoSalute` in JSON.

- [ ] **Step 1: test** `tests/ciclo/registra.test.ts`: dopo `registraGenerazione` su ramo a gen 0 → ritorna 1, `current_generation` = 1, riga `generations` con `model`, file di lineage presenti e `changelog.md` termina con `modello <m>`.
- [ ] **Step 2: test** `tests/ciclo/applica.test.ts` (salute e test iniettati come finti):
  - proposta valida, test ok, salute ok → `{ applicata: true, generazione: 1 }`, `rami/<id>/index.html` = proposta;
  - proposta con `localStorage` → `applicata: false`, motivo contiene `localStorage`, file invariato, nessuna generazione;
  - test falliti → ripristino byte per byte e file `gen-1-scartata.md`;
  - salute `{ ok: false, motivo: 'pageerror: x' }` → ripristino, motivo contiene `pageerror`;
  - salute che lancia (server giù) → `applicata: false` con motivo, ripristino;
  - ramo archiviato o inesistente → `applicata: false` senza scrivere nulla.
- [ ] **Step 3:** → FAIL. **Step 4:** implementa. **Step 5:** → PASS.
- [ ] **Step 6: verifica manuale di `controllaSalute`**: con il seme di esempio piantato e `npm run build && npm start` attivo, `npm run ciclo:applica -- <id> --proposta semi/esempio/index.html --changelog <f> --digest <f> --base http://localhost:3000` → `{"applicata":true,…}` e screenshot non vuoto in `lineage/<id>/gen-1/`.
- [ ] **Step 7: Commit** `feat(ciclo): gate, applicazione e registro` (se autorizzato).

### Task 4: Fork e archiviazione

**Files:**
- Create: `lib/ciclo/fork.ts`, `lib/ciclo/archivia.ts`, `scripts/ciclo-fork.ts`, `scripts/ciclo-archivia.ts`
- Modify: `package.json` (`ciclo:fork`, `ciclo:archivia`)
- Test: `tests/ciclo/fork.test.ts`, `tests/ciclo/archivia.test.ts`

**Interfaces:**
- Consumes: `prossimoId`, `creaRamo`, `copiaDocumenti`, `applicaProposta`, `listAliveBranches`.
- Produces:
  - `type EsitoFork = { nato: true; figlio: string; generazione: number } | { nato: false; motivo: string }`
  - `forka(db, opz: { padre; figlioHtml; changelog; digest; motivazione; modello; base; invito; pin; applica?: typeof applicaProposta }): Promise<EsitoFork>` — rifiuta se rami vivi ≥ 4; id = `prossimoId`; copia `rami/<padre>/` in `rami/<figlio>/`, `copiaDocumenti`, `creaRamo({ parentId: padre, generazione: padre.current_generation })`, scrive `lineage/<figlio>/ORIGINE.md` (padre, generazione, motivazione); poi `applica` sul figlio con `figlioHtml`. Se l'applicazione fallisce → `annullaFork`.
  - `annullaFork(db, figlio): Promise<void>` — rimuove `rami/<figlio>/`, documenti, righe `branches` e `generations` del figlio, `lineage/<figlio>/`.
  - `archivia(db, id, motivo): Promise<void>` — `status='archived'`, `archived_at`, `lineage/<id>/ARCHIVIATO.md`.
  - `inattivi(db, { giorni: number; ora: number }): Promise<string[]>` — rami vivi senza sessioni (eventi su `/b/<id>`, `hc_probe` escluso) negli ultimi `giorni` giorni reali.
  - CLI: `ciclo:fork -- <padre> --figlio <f> --changelog <f> --digest <f> --motivazione <testo> --base <url>` → `EsitoFork` JSON; `ciclo:archivia -- <id> --motivo <testo>` oppure `ciclo:archivia -- --inattivi 7`.

- [ ] **Step 1: test** `tests/ciclo/fork.test.ts` (applica finta):
  - padre `rosso` con 3 documenti → figlio `blu` vivo con `parent_id='rosso'`, 3 documenti copiati, `rami/blu/index.html` = `figlioHtml`, `ORIGINE.md` presente;
  - 4 rami vivi → `nato: false`, nessun file né riga creati;
  - applica fallita → `nato: false`, nessuna traccia del figlio (dir, documenti, righe, lineage); il padre invariato;
  - un fork annullato non consuma l'id: il fork successivo riceve lo stesso id.
- [ ] **Step 2: test** `tests/ciclo/archivia.test.ts`: `archivia` aggiorna stato e scrive il file; `inattivi` restituisce solo i rami senza eventi negli ultimi 7 giorni, ignorando `hc_probe`.
- [ ] **Step 3:** → FAIL. **Step 4:** implementa. **Step 5:** → PASS.
- [ ] **Step 6: Commit** `feat(ciclo): fork con mutazione del figlio e archiviazione` (se autorizzato).

### Task 5: Esecutore locale — `simula-giorni`

**Files:**
- Modify: `.claude/skills/simula-giorni/workflow.js`, `.claude/skills/simula-giorni/SKILL.md`, `.claude/skills/simula-giorni/warmup.mjs` (se cita `/b/rosso`)
- Test: verifica di sintassi + corsa breve

**Interfaces:**
- Consumes: `engine/prompt/digest.md`, `engine/prompt/esegui.md`, i CLI `ciclo:estrai`, `ciclo:applica`, `ciclo:fork`, `ciclo:archivia`.
- Produces: `DIGEST_SCHEMA` = `{ day, rami: [{ id, sopraSoglia, proposta: boolean, forkRichiesto: boolean, motivazioneFork: string | null, segmento: string | null }], riepilogo }`.

- [ ] **Step 1:** porta in `workflow.js` il blocco `PERSONAS` per tratti da `../experiment_loop/.claude/skills/simula-giorni/workflow.js` (versione del 13/11). Nella `RECIPE`: la lobby ha card-link (`a[href^="/b/"]`), non form; nessuna menzione di dev server con hot reload (il server è `next start`; le mutazioni dei semi sono visibili senza riavvio).
- [ ] **Step 2:** riscrivi il giro notturno di ogni giorno:
  1. agente esecutore (`esegui.md`, effort low): `npm run ciclo:estrai -- --out .ciclo/giorno-<N> --da auto --chiudi locale` → riepilogo JSON;
  2. se nessun ramo è sopra soglia: registra «salta» per tutti e passa all'archiviazione;
  3. agente digest (effort high) con `Variabili:` compilate e l'istruzione «leggi ed esegui `engine/prompt/digest.md`» → `DIGEST_SCHEMA`;
  4. per ogni ramo con `proposta: true`: agente esecutore lancia `npm run ciclo:applica -- <id> --proposta .ciclo/giorno-<N>/<id>/proposta.html --changelog … --digest … --base <BASE>`; se `forkRichiesto`: poi `npm run ciclo:fork -- <id> --figlio …/figlio.html --changelog …/figlio-changelog.md --digest … --motivazione "<motivazione> — segmento: <segmento>" --base <BASE>`;
  5. archiviazione su giorni virtuali (`state.json.branchLastActive`, invariata) tramite `npm run ciclo:archivia -- <id> --motivo "7 giorni virtuali senza sessioni"`;
  6. timeline con esiti (`gen N`, `scartata: motivo`, `fork in X`, `fork annullato: motivo`, `salta`, `archiviato`).
  Rimuovi `COLOR_POOL`, `applyPrompt`, le query `sqlite3` e ogni riferimento a `rebuild.flag`, supervisore, `/b/rosso`.
- [ ] **Step 3:** SKILL.md: pre-flight = `npm run build && npm start` (in background) + `warmup.mjs`; nessun supervisore; `.sim-utenti/state.json` conserva solo `day` e `branchLastActive` (la finestra è in `cicli`); i 10 utenti vanno registrati una volta se il DB è nuovo (procedura con i dati demografici di `PERSONAS` e la tabella in SKILL.md).
- [ ] **Step 4: verifica sintassi** `node -e "const s=require('fs').readFileSync('.claude/skills/simula-giorni/workflow.js','utf8').replace(/^export const meta/m,'const meta'); new (Object.getPrototypeOf(async function(){}).constructor)(s); console.log('OK')"` → `OK`.
- [ ] **Step 5: corsa breve** (chiedere a Davide prima di lanciarla: consuma token): seme di esempio piantato, `/simula-giorni 2`; atteso: timeline con 2 giorni, almeno un'estrazione registrata in `cicli`, nessun errore di esecuzione; se un ramo supera la soglia, una generazione applicata o scartata con motivo.
- [ ] **Step 6: Commit** `feat(simula-giorni): esecutore locale sul nucleo dell'engine` (se autorizzato).
