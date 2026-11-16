# Experiment Loop — engine

Un engine per far **evolvere da sola una piccola app web**. Un gruppo ristretto di persone
(invitate con un codice) usa uno o più **rami**: pagine HTML nate da un **seme**. Il kernel le
serve, ne registra l'uso — tutto, compreso il testo digitato (escluso il PIN), con consenso
esplicito — e ogni notte un agente legge quella telemetria, riscrive la pagina e, quando i gruppi
di persone divergono, la **forka** in un ramo figlio. L'engine non sa nulla di cosa sia il seme:
ogni seme è una pagina HTML che rispetta un contratto.

## I tre territori

La repo (e ogni suo fork) si divide in tre zone, ognuna con un solo proprietario: così gli
aggiornamenti dell'engine arrivano con un merge dall'upstream senza conflitti.

| Proprietario | Percorsi | Contenuto |
|---|---|---|
| Engine | `app/`, `lib/kernel/`, `engine/`, `public/kernel/`, `middleware.ts`, `scripts/`, `tests/`, `.claude/skills/`, configurazione | kernel (registrazione, lobby, rotta dei rami, API `ramo`, telemetria), contratto del seme, validatore, librerie ammesse |
| Sviluppatore | `semi/<nome>/index.html` | l'originale del tuo seme, che l'engine non tocca mai |
| Agente | `rami/<id>/`, `lineage/<id>/` | le copie vive dei semi e la storia delle loro generazioni |

La repo principale contiene un seme di esempio in `semi/esempio/` ma nessun ramo piantato.
`rami/` e `lineage/` non sono ignorati da git: nel tuo fork li committi quando vuoi conservare
lo stato di un esperimento.

## Dal fork al primo ramo

Richiede Node ≥ 22.9 (per il flag `--env-file-if-exists` usato dai comandi).

1. **Forka la repo** su GitHub e clonala.
   ```bash
   npm install
   cp .env.example .env   # poi personalizza i valori (vedi sotto)
   ```
2. **Fai costruire il seme a un'AI.** Consegnale `engine/CONTRATTO-SEME.md` (è scritto per lei:
   regole, API `ramo`, librerie ammesse con i tag pronti, font, formato del blocco di
   dichiarazione) insieme alla tua idea, e salva il risultato in `semi/<nome>/index.html`.
   `semi/esempio/index.html` è un riferimento piccolo e conforme.
3. **Valida il seme.**
   ```bash
   npm run valida-seme -- semi/<nome>
   ```
   Elenca errori e avvisi con la riga e cosa fare; esce con codice ≠ 0 se ci sono errori.
   Ripassa gli errori all'AI finché non dice «Nessun errore».
4. **Crea lo schema del DB del kernel** (idempotente).
   ```bash
   npm run db:init
   ```
5. **Pianta il seme.**
   ```bash
   npm run semina -- semi/<nome> [id]
   ```
   Valida di nuovo, sceglie un id libero (un colore: `rosso`, `blu`, …, oppure quello indicato),
   copia la pagina in `rami/<id>/index.html`, crea il ramo alla generazione 0 nel DB e la
   genesi in `lineage/<id>/gen-0/`. Per sostituire un seme già piantato si archivia il ramo e se
   ne pianta uno nuovo su un altro id: `npm run ciclo:archivia -- <id> --motivo "<testo>"`
   (cartelle e documenti restano; l'ultimo ramo vivo non si archivia).
6. **Avvia.**
   ```bash
   npm run dev
   ```
   Apri `http://localhost:3000/?invite=<INVITE_CODE>`, registrati ed entri nel ramo (con un solo
   ramo vivo la home porta dritta lì; con più rami passa dalla lobby). Il kernel legge
   `rami/<id>/index.html` dal disco a ogni richiesta: una modifica al file si vede ricaricando,
   senza rebuild.

Il **ciclo notturno** (digest della telemetria, proposta, gate, registro, fork, archiviazione) gira
in locale con la skill `simula-giorni` (giorni virtuali con utenti finti) o in cloud su GitHub
Actions con utenti reali (sezione «Ciclo in cloud»). Il design complessivo è in
`docs/superpowers/specs/2026-11-13-engine-semi-html-design.md`; i piani in
`docs/superpowers/plans/`.

## Come il kernel serve un ramo

- `/b/<id>` verifica la sessione e che il ramo sia vivo, legge `rami/<id>/index.html`, ci inietta
  lo script del kernel (`public/kernel/cliente.js`: telemetria + oggetto `ramo`) e risponde con
  una Content-Security-Policy che ammette solo script inline, il kernel e gli URL esatti di
  `engine/librerie-ammesse.json`.
- Lo stato condiviso del ramo vive nel DB del kernel, nella tabella `documenti`, e il seme lo
  raggiunge solo tramite `ramo.elenca/leggi/crea/aggiorna/incrementa` (API in `app/api/ramo/`).
- La lobby mostra per ogni ramo lo screenshot della generazione corrente, se presente in
  `lineage/<id>/gen-N/`.
- La lista delle librerie si estende solo modificando `engine/librerie-ammesse.json` (URL esatto
  con versione fissata e hash SRI): il validatore e la CSP la leggono da lì.

## Ciclo in locale

In locale la notte la fa la skill di Claude Code `simula-giorni`
(`.claude/skills/simula-giorni/SKILL.md`): simula giorni di attività di 10 utenti finti sui rami
vivi e ogni notte fa girare il ciclo. Si lancia da Claude Code con
`/simula-giorni <giorni> [solo-utenti]`, ad esempio `/simula-giorni 3`.

**Prerequisiti:** Claude Code con lo strumento Workflow; Chromium di Playwright
(`npx playwright install chromium`); `npm run db:init`; un seme piantato; l'app servita in
produzione con `npm run build && npm start` (non `next dev`); la registrazione una tantum degli
utenti finti descritta in SKILL.md. Non serve `ANTHROPIC_API_KEY`: gli agenti girano dentro
Claude Code.

Lo stato e gli estratti stanno in `.sim-utenti/` e `.ciclo/` (entrambe gitignorate); le nuove
generazioni finiscono in `rami/` e `lineage/`, che committi quando vuoi.

Per una notte a mano, i comandi deterministici sono `npm run ciclo:estrai`, `ciclo:applica`,
`ciclo:fork`, `ciclo:archivia`, `ciclo:chiudi`, `ciclo:anteprima` e `ciclo:integrita`. Anche
`npm run ciclo:notturno -- --base http://localhost:3000` funziona in locale, con una vera
`ANTHROPIC_API_KEY`: è lo stesso runner del cloud. Ma un esperimento usa un solo esecutore.
Per `ciclo:notturno` il percorso del progetto deve contenere solo lettere, cifre e `. _ - /`
(niente spazi, lettere accentate, `~`): l'agente del digest accetta solo percorsi così, e
rifiuterebbe i percorsi assoluti del progetto che il prompt gli passa. Dettagli in SKILL.md.

## Ciclo in cloud

Il workflow `.github/workflows/ciclo-notturno.yml` esegue ogni notte (cron `0 3 * * *`, o a mano
con `workflow_dispatch`) una notte del ciclo contro il DB di produzione, e spinge le nuove
generazioni sul branch predefinito.

**Preparazione**

1. **DB Turso.** Crea un database Turso e un token; poi lancia lo schema contro di esso:
   ```bash
   TURSO_KERNEL_URL=libsql://<db>.turso.io TURSO_KERNEL_TOKEN=<token> npm run db:init
   ```
2. **Pianta il seme contro lo stesso DB** e committa lo stato:
   ```bash
   TURSO_KERNEL_URL=... TURSO_KERNEL_TOKEN=... npm run semina -- semi/<nome> [id]
   git add rami lineage && git commit -m "semina <id>" && git push
   ```
3. **Pubblica l'app** (es. Vercel) con le stesse variabili del kernel: `TURSO_KERNEL_URL`,
   `TURSO_KERNEL_TOKEN`, `SESSION_SECRET`, `INVITE_CODE` (e `ADMIN_TOKEN` se vuoi `/admin/lineage`).
   `rami/` e gli screenshot di `lineage/` sono inclusi nel bundle serverless (`next.config.ts`):
   ogni push di nuove generazioni fa ripartire il deploy, ed è così che la versione nuova arriva
   agli utenti.
4. **Segreti del repo** (Settings, Secrets and variables, Actions): `ANTHROPIC_API_KEY`,
   `TURSO_KERNEL_URL`, `TURSO_KERNEL_TOKEN`, `SESSION_SECRET`, `INVITE_CODE`, `SONDA_PIN`.
   **Variabili:** `CLAUDE_MODEL` (default `claude-sonnet-5-5`) e `CICLO_BUDGET_USD` (default 5).
5. **Abilita le Actions.** In un fork GitHub tiene disattivati i workflow pianificati finché non
   li abiliti dalla scheda Actions; inoltre i cron partono solo dal branch predefinito, e il
   workflow gira solo lì (un avvio manuale da un altro branch salta entrambi i job). Dopo
   aver abilitato, lancia una volta a mano «Ciclo notturno» con `workflow_dispatch` dal branch
   predefinito per verificare che tutto funzioni.
6. **Protezione del branch.** Se il branch predefinito è protetto, il push del bot viene
   rifiutato (il `GITHUB_TOKEN` non entra nella lista di consentiti della protezione classica):
   aggiungi `github-actions` come bypass in un ruleset, oppure usa un branch non protetto o un
   token dedicato.

**Un esperimento gira o in locale o in cloud, mai entrambi**: tutti e due scrivono nello stesso
DB e nelle stesse cartelle `rami/` e `lineage/`, e i due esecutori si pesterebbero a vicenda.

**Cosa fa una notte.** Riconcilia i rami con il DB e il disco, archivia i rami fermi da 7 giorni
(mai l'ultimo vivo), estrae la telemetria della finestra, e, se qualche ramo è sopra soglia,
chiama l'agente che scrive il digest e le proposte; per ogni ramo applica la proposta (con health
check in Chromium tramite la sonda) ed eventualmente forka; infine chiude la finestra. In git
finiscono solo le modifiche a `rami/` e `lineage/`, in un commit del bot. Senza rami vivi la
notte esce senza toccare nulla.

**Sicurezza, in breve.** L'agente non ha una shell: legge il progetto (esclusi `.git` e `.env`) e
scrive solo in `.ciclo/`, e riceve solo la chiave API. Il job `notte` ha permesso di sola lettura
ed esporta una patch; il job `pubblica`, l'unico con permesso di scrittura, la riapplica su una
checkout pulita dopo aver ripetuto il gate del diff (solo `rami/` e `lineage/`). I due gate che
eseguono codice proposto dall'agente girano con un ambiente ripulito: `npm test` senza
`TURSO_*`, `ANTHROPIC_*`, `SONDA_PIN`, `INVITE_CODE`, `SESSION_SECRET`, `GITHUB_TOKEN`; Chromium
dell'health check con le sole `PATH`, `HOME`, `TMPDIR`, `LANG`, `LC_*`, `DISPLAY`, `XDG_*`.
**Rischio residuo:** Chromium gira senza la sandbox del sistema operativo (è il default di
Playwright, e su `ubuntu-latest` la sandbox non è garantita), e il server dell'app e il
runner, che hanno i segreti nel loro ambiente, girano con lo stesso utente. Un exploit del
browser in un seme proposto potrebbe quindi leggere quei segreti (DB di produzione, chiave API,
`SESSION_SECRET`) dalla macchina del job; non può però spingere sul repo, perché `notte` ha solo
permesso di lettura.

**Costi indicativi.** Una sola chiamata all'agente per notte, e solo se almeno un ramo è sopra
soglia; il tetto è `CICLO_BUDGET_USD` (default 5 USD) e 60 turni. Le notti tranquille non
costano nulla in API; i minuti di Actions bastano ampiamente nel piano gratuito.

**Utente sonda.** L'health check entra nell'app come `hc_probe`, nickname riservato (la
registrazione pubblica lo rifiuta) ed escluso da ogni statistica. Con un DB remoto `SONDA_PIN`
è obbligatorio e non può essere il default `9999`: senza, la notte fallisce subito.

**Se una notte fallisce.** Il DB di produzione è la verità dell'app, la repo quella del deploy;
una notte scrive prima nel DB (generazioni, fork, finestra chiusa) e poi `pubblica` spinge
`rami/` e `lineage/`. Quindi:

- **`pubblica` fallita** (push rifiutato, conflitto, protezione del branch...): nel DB ci sono
  generazioni che la repo non ha. Sistema la causa, poi apri quel run e usa **«Re-run failed
  jobs»**, che rilancia solo `pubblica` con la stessa patch e lo stesso commit di `notte`; e
  fallo **prima della notte pianificata successiva** (cron `0 3 * * *`, UTC). Dopo, la notte
  seguente ha già riallineato il DB e quella patch non va più pubblicata.
- **Mai «Re-run all jobs» su un run vecchio** (rifarebbe la notte intera, con un'altra chiamata
  all'agente) e **mai avvii manuali da un altro branch** (il workflow li salta, ma il punto è non
  mettere mai contro il DB di produzione una lineage che non è quella pubblicata). Per una notte in
  più lancia un nuovo `workflow_dispatch` dal branch predefinito.
- **`notte` fallita:** non si pubblica nulla. Le generazioni eventualmente già registrate nel DB
  le sistema la notte dopo, come sotto.
- **Se nessuno interviene,** la notte successiva parte con `riconcilia`: il DB torna, ramo per
  ramo, all'ultima generazione pubblicata (righe di `generations` sopra cancellate), i figli di
  fork mai pubblicati vengono annullati con i loro documenti, e `rami/` torna uguale a
  `lineage/`. La finestra di telemetria di quella notte era già chiusa e non viene riletta: le
  proposte di quella notte sono perse, e gli eventi restano nel DB con il numero di una
  generazione che non esiste più. Fino alla notte dopo (circa 24 ore) la lobby, che legge il DB,
  può mostrare il figlio di un fork non pubblicato, che risponde 404 perché il deploy non ha il
  suo `rami/<id>/index.html`.
- **«DB dietro al checkout»:** `riconcilia` si ferma senza toccare nulla se la repo ha una
  generazione più nuova di quella del DB (`lineage/<id>/gen-K/` con K oltre la generazione del
  ramo). Vuol dire DB sbagliato o ripristinato da un backup, o, in locale, una cartella
  `lineage/<id>/gen-K/` orfana di una registrazione interrotta (se non è committata, cancellala).
  Va verificato a mano: la riconciliazione automatica sa solo riportare indietro il DB.
- **`rami/` deriva da `lineage/`:** `rami/<id>/index.html` deve essere uguale a
  `lineage/<id>/gen-N/index.html` della generazione corrente, e `riconcilia` (come
  `ciclo:applica`) annulla ogni modifica fatta a mano al file vivo. Un ramo si cambia solo con
  una nuova generazione.

**Da sapere.**

- In un repo pubblico GitHub disattiva i workflow pianificati dopo 60 giorni senza attività nel
  repo (avvisa per email): riattiva «Ciclo notturno» dalla scheda Actions. Le notti tranquille
  non committano nulla e non contano come attività.
- Il PIN della sonda è salvato hashato alla creazione di `hc_probe` e non viene più aggiornato:
  se cambi il segreto `SONDA_PIN` dopo la prima notte, ogni health check fallisce come
  «infrastruttura» (login della sonda rifiutato) e nessuna proposta passa. Rimetti il PIN di
  prima, oppure riallinea l'hash nel DB con il nuovo PIN (e azzera i tentativi di login falliti):
  ```bash
  TURSO_KERNEL_URL=... TURSO_KERNEL_TOKEN=... SONDA_PIN=<nuovo PIN> npx tsx -e '
  import { getDb } from "./lib/kernel/db"; import { hashPin } from "./lib/kernel/auth"
  const { hash, salt } = hashPin(process.env.SONDA_PIN!)
  getDb().batch([
    { sql: "UPDATE users SET pin_hash = ?, pin_salt = ? WHERE nickname = ?", args: [hash, salt, "hc_probe"] },
    { sql: "DELETE FROM login_attempts WHERE nickname = ?", args: ["hc_probe"] },
  ], "write").then(([r]) => console.log(`sonda aggiornata: ${r.rowsAffected}`))'
  ```
  Non cancellare l'utente `hc_probe`: i suoi eventi passati smetterebbero di essere esclusi
  dalle statistiche.

## Test

```bash
npm test              # unit (vitest)
npm run test:e2e      # end-to-end (playwright: build + server di produzione sulla porta 3100)
npx tsc --noEmit      # type-check
```

Gli e2e lavorano in `.test-tmp/`: il setup globale crea un DB nuovo, pianta `semi/esempio` come
ramo `rosso` (con `RAMI_DIR` e `LINEAGE_DIR` puntati lì) e verifica registrazione, stato
condiviso tra due persone, CSP e telemetria. La porta si cambia con `PLAYWRIGHT_PORT`.

## Variabili d'ambiente

Vedi `.env.example`. Le principali:

- `TURSO_KERNEL_URL` / `TURSO_KERNEL_TOKEN` — DB del kernel (in locale: `file:./local-kernel.db`;
  in cloud un DB Turso).
- `INVITE_CODE` — codice d'invito condiviso con la cerchia.
- `SESSION_SECRET` — segreto lungo e casuale per firmare i cookie di sessione e derivare
  l'identificativo opaco degli autori; cambiarlo invalida tutte le sessioni esistenti.
- `ADMIN_TOKEN` — abilita `/admin/lineage`: la prima visita con `?token=<ADMIN_TOKEN>`
  imposta un cookie httpOnly e rimuove il token dall'URL; le visite successive passano
  con il solo cookie.
- `SONDA_PIN`, `CLAUDE_MODEL`, `ANTHROPIC_API_KEY`, `CICLO_BUDGET_USD` — solo per il ciclo
  notturno (vedi «Ciclo in cloud»).
- `RAMI_DIR` / `LINEAGE_DIR` — facoltative: cartelle dei rami vivi e della lineage (default
  `./rami` e `./lineage`).
