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

## Per chi forka: cosa ti serve e dove vanno i segreti

La repo non contiene nessun segreto: `.env.example` ha solo segnaposto e `.env` è ignorato da git.
Chi forka genera i **propri** valori e li mette nel **proprio** ambiente: il file `.env` sul suo
computer, i segreti del suo repo su GitHub, le variabili del suo hosting. Non scrivere mai un
valore vero in un file committato (`.env.example`, README, workflow, codice).

### Tre modi d'uso

| Modo | Per cosa | Ti serve |
|---|---|---|
| **Solo app, in locale** | provare un seme, svilupparlo | Node ≥ 22.9; un'AI che scriva il seme |
| **Ciclo in locale** | far evolvere il seme con utenti simulati | in più: Claude Code con lo strumento Workflow, Chromium di Playwright (sezione «Ciclo in locale») |
| **Ciclo in cloud** | far evolvere il seme con utenti reali | in più: un repo GitHub (il tuo fork), un DB [Turso](https://turso.tech), un hosting per Next.js (es. Vercel), una chiave API Anthropic (sezione «Ciclo in cloud») |

Un esperimento usa **un solo** esecutore del ciclo, locale o cloud, mai entrambi sugli stessi
`rami/` e `lineage/`.

### I segreti e le variabili, uno per uno

**Dove va:** *`.env`* = il file locale (copiato da `.env.example`); *Actions* = Settings → Secrets
and variables → Actions del tuo repo GitHub (scheda *Secrets*, o *Variables* dove indicato);
*Hosting* = le variabili d'ambiente del progetto sull'hosting (su Vercel: Settings → Environment
Variables, ambiente *Production*). Solo il ciclo in cloud usa Actions e Hosting.

| Nome | A cosa serve | Come ottenerlo | `.env` | Actions | Hosting |
|---|---|---|---|---|---|
| `TURSO_KERNEL_URL` | indirizzo del DB del kernel | in locale `file:./local-kernel.db`; in cloud `turso db show <db> --url` (`libsql://…`) | sì | segreto | sì |
| `TURSO_KERNEL_TOKEN` | accesso al DB Turso | in locale vuoto; in cloud `turso db tokens create <db>` | solo con Turso | segreto | sì |
| `SESSION_SECRET` | firma i cookie di sessione e calcola l'identificativo anonimo degli autori (`autore`, `mio`) | `openssl rand -base64 48` | sì | segreto | sì, **stesso valore** di Actions |
| `INVITE_CODE` | codice d'invito che dai alle persone (`/?invite=<codice>`); la sonda dell'health check entra con lo stesso | una stringa che si possa mettere in un link, es. `openssl rand -hex 8` | sì | segreto | sì, **stesso valore** di Actions |
| `ANTHROPIC_API_KEY` | l'agente del digest nel ciclo in cloud | dalla [Claude Console](https://console.anthropic.com) | solo per `ciclo:notturno` in locale | segreto | **no** |
| `SONDA_PIN` | PIN dell'utente sonda `hc_probe` che fa l'health check | da 4 a 12 caratteri, diverso da `9999`, es. `openssl rand -hex 6` | facoltativo (default `9999`, solo con DB locale) | segreto | **no** |
| `ADMIN_TOKEN` | apre `/admin/lineage` | `openssl rand -hex 24` | facoltativo | no | facoltativo |
| `CLAUDE_MODEL` | modello dell'agente del digest | default `claude-sonnet-5-5` | facoltativo | variabile (facoltativa) | no |
| `CICLO_BUDGET_USD` | tetto di spesa API per una notte | default `5` | facoltativo | variabile (facoltativa) | no |
| `CICLO_SEGMENTI_FORK` | su quali caratteristiche demografiche il ciclo può forkare un ramo | elenco tra `sex`, `age_band`, `education`, `profession` (es. `sex`); vuota = tutte; `nessuno` = nessun fork | facoltativo | variabile (facoltativa) | no |
| `RAMI_DIR` / `LINEAGE_DIR` | cartelle dei rami vivi e della lineage | default `./rami` e `./lineage` | facoltativo | no | no |
| `ESPERIMENTO` | l'esperimento attivo: DB, rami, lineage, stato della simulazione e caratteristiche del fork vengono dalla sua cartella | `npm run esperimento -- usa <nome>` (vedi «Più esperimenti»); vuota = come sempre | facoltativo, solo in locale | no | no |
| `ESPERIMENTI_DIR` | dove stanno gli esperimenti | default `./esperimenti`; può essere un'altra repo git | facoltativo, solo in locale | no | no |

`GITHUB_TOKEN` lo fornisce GitHub da solo: il workflow lo usa per il push delle nuove generazioni,
non devi crearlo.

**Da sapere prima di scegliere i valori:**

- **I valori di locale e cloud sono diversi.** Il `.env` del tuo computer punta a un DB locale; in
  cloud usi valori nuovi, generati apposta, e non riusi quelli locali.
- **Non cambiare `SESSION_SECRET` a esperimento avviato.** Disconnette tutti e cambia
  l'identificativo anonimo di ogni autore: un seme che riconosce «i miei» documenti (`mio`,
  `ramo.io()`) smette di riconoscerli. Se deve cambiare (per esempio perché è trapelato), cambialo
  insieme in Actions e nell'hosting.
- **Non cambiare `SONDA_PIN` dopo la prima notte** senza riallineare il DB: vedi «Da sapere» in
  fondo a «Ciclo in cloud».
- **Cambiare `INVITE_CODE`** invalida i link d'invito già distribuiti; chi è già registrato entra
  comunque con nickname e PIN. Cambialo insieme in Actions e nell'hosting.
- **Chiave API e PIN della sonda restano su GitHub**: l'hosting non ne ha bisogno, e meno posti
  hanno un segreto, meno posti possono perderlo.
- Il job che esegue il codice proposto dall'agente ha accesso ai segreti di Actions (vedi
  «Sicurezza, in breve»): usa un DB Turso e una chiave API **dedicati a questo esperimento**, e
  imposta un limite di spesa anche sulla Console di Anthropic.

### Restare aggiornati con l'engine

Engine, sviluppatore e agente scrivono in cartelle diverse (vedi «I tre territori»), quindi gli
aggiornamenti della repo originale arrivano con un merge:

```bash
git remote add upstream <URL della repo originale>   # una volta sola
git fetch upstream
git merge upstream/main
```

Non modificare i file dell'engine nel tuo fork se vuoi che il merge resti senza conflitti: il tuo
lavoro sta in `semi/<nome>/`, quello dell'agente in `rami/` e `lineage/`.

## Dal fork al primo ramo

Richiede Node ≥ 22.9 (per il flag `--env-file-if-exists` usato dai comandi).

1. **Forka la repo** su GitHub e clonala.
   ```bash
   npm install
   cp .env.example .env   # poi personalizza i valori (vedi «Per chi forka»)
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
generazioni finiscono in `rami/` e `lineage/`, che committi quando vuoi. Con un esperimento attivo
(«Più esperimenti») stato, rami e lineage stanno nella sua cartella e gli estratti in
`.ciclo/<nome>/`.

Per una notte a mano, i comandi deterministici sono `npm run ciclo:estrai`, `ciclo:applica`,
`ciclo:fork`, `ciclo:archivia`, `ciclo:chiudi`, `ciclo:storico`, `ciclo:anteprima`, `ciclo:guarda` e `ciclo:integrita`. Anche
`npm run ciclo:notturno -- --base http://localhost:3000` funziona in locale, con una vera
`ANTHROPIC_API_KEY`: è lo stesso runner del cloud. Ma un esperimento usa un solo esecutore.
Per `ciclo:notturno` il percorso del progetto deve contenere solo lettere, cifre e `. _ - /`
(niente spazi, lettere accentate, `~`): l'agente del digest accetta solo percorsi così, e
rifiuterebbe i percorsi assoluti del progetto che il prompt gli passa. Dettagli in SKILL.md.

## Lo schermo dell'agente notturno

La telemetria non vede il disordine: una pagina che si riempie fino a non leggersi più non
produce errori né rage click. Per questo l'agente notturno **guarda lo schermo** due volte per
ogni ramo sopra soglia: prima di decidere, la pagina viva con tutti i documenti condivisi di oggi;
dopo aver scritto la proposta, la proposta con gli stessi documenti, per correggerla se si legge
peggio. Ogni volta su desktop (1280×800) e telefono (390×844).

Ogni pagina è vista da una persona nuova e da quella con più documenti nel ramo (`-storia`), perché
ciò che un seme mostra solo a chi ha già lasciato qualcosa altrimenti non si vedrebbe.

Le fotografie le fa `npm run ciclo:guarda -- <id> --cartella <dir in .ciclo/> [--file <proposta.html>] [--come <utente>]`
(in cloud, lo strumento `guarda` dell'agente). La pagina gira in un Chromium senza server e senza
login, con un `ramo` finto in memoria che legge una copia dei documenti: non scrive nel DB, non
manda telemetria, non tocca il ramo. Le immagini restano in `.ciclo/…/<id>/schermo-*.png`. La
costituzione tratta una pagina illeggibile come una frustrazione da correggere (priorità (a)).

## La storia del ramo per l'agente

Oltre ai dati della notte (`estratto-<id>.json`), `ciclo:estrai` scrive `storia-<id>.json`: notti,
elementi, persone, gruppi e documenti dalla nascita del ramo. In una notte passano poche persone, e
una differenza tra gruppi (quindi un fork) si può vedere solo sommando le notti. L'agente legge anche
`lineage/<id>/STORICO.md`.

## Lo storico di ogni ramo

A fine notte, dopo la chiusura della finestra, entrambi gli esecutori lanciano `ciclo:storico`, che
riscrive da capo due file per ogni ramo con una lineage:

- `lineage/<id>/STORICO.md`, da leggere: una riga per notte (sessioni, persone, gruppi, esito) e una
  scheda per generazione;
- `lineage/<id>/storico.json`, gli stessi dati per analizzarli.

Per ogni notte: sessioni e persone, se il ramo era sopra soglia, le persone per gruppo (secondo
`CICLO_SEGMENTI_FORK`) e l'esito: generazione, scartata, guasto, fork, fork annullato,
archiviazione, oppure sotto soglia. Per ogni generazione: il tipo (genesi, nascita da fork,
nessuna modifica, correzione, amplificazione, modifica), le leve cambiate con valore vecchio e
nuovo, le librerie, le righe aggiunte e tolte, il motivo dal changelog e l'uso (sessioni, persone,
gruppi, eventi). L'uso di ogni generazione va anche in `generations.metrics_json`.

Lo storico si ricostruisce ogni volta da lineage, DB e telemetria, quindi resta giusto dopo una
notte interrotta o una riconciliazione, e si può rigenerare a mano con `npm run ciclo:storico`.
L'agente notturno non lo legge. Il tipo di una generazione viene dalla priorità scritta nel
changelog dall'agente (`(a)` correzione, `(b)` amplificazione): se manca, è «modifica».

## Su cosa si forka

Il ciclo forka un ramo solo quando due gruppi di persone, distinti per una caratteristica
demografica, usano o chiedono cose incompatibili (`engine/COSTITUZIONE.md` §4). Le caratteristiche
sono quelle raccolte alla registrazione: `sex`, `age_band`, `education`, `profession`.

`CICLO_SEGMENTI_FORK` sceglie quali contano per il tuo esperimento (con `ESPERIMENTO` impostata il
valore sta invece in `segmentiFork` di `esperimento.json`, stessa sintassi):

| Valore | Effetto |
|---|---|
| vuota o non impostata | tutte e quattro |
| `sex` | solo il sesso |
| `sex,education` | sesso e istruzione |
| `nessuno` | nessun fork: i rami evolvono soltanto |

Le caratteristiche spente non arrivano nemmeno all'agente notturno (nei dati della notte la
demografia di ogni persona ha solo i campi attivi), e il comando di fork rifiuta un segmento che le
nomina. Un valore sconosciuto blocca l'estrazione con un errore, così non si scopre a esperimento
finito. Con pochi utenti (per esempio le 10 personas di `simula-giorni`) conviene tenerne attiva
una sola: con tutte e quattro quasi ogni persona è un gruppo a sé.

Ogni gruppo confrontato deve contare almeno 2 persone distinte: è una regola per l'agente, scritta
nella costituzione, non un controllo automatico.

## Più esperimenti

Per provare più semi senza che si mescolino, ognuno vive in un **esperimento**: una cartella con
tutto il suo stato, che si sceglie con una variabile e si riprende quando si vuole.

```
<ESPERIMENTI_DIR>/<nome>/
  esperimento.json   seme di partenza, data, caratteristiche del fork (segmentiFork)
  .gitignore         tiene fuori da git kernel.db e sim/
  kernel.db          DB del kernel: utenti, telemetria, generazioni
  rami/  lineage/    pagine vive e storia (STORICO.md compreso)
  sim/               giorno virtuale e profili delle personas di simula-giorni
```

`ESPERIMENTI_DIR` di default è `./esperimenti`, dentro questa repo. Per tenere gli esperimenti
**separati dall'engine** mettila su un'altra cartella e fanne una repo git:

```bash
mkdir ../miei-esperimenti && git -C ../miei-esperimenti init
echo ".DS_Store" > ../miei-esperimenti/.gitignore   # file di sistema, fuori da git
echo "ESPERIMENTI_DIR=../miei-esperimenti" >> .env
mkdir ../miei-esperimenti/semi    # i tuoi semi, accanto agli esperimenti
```

La repo dell'engine resta pulita e la aggiorni senza toccare i tuoi dati; la repo esperimenti ha la
sua storia (semi, lineage, storici). Un esperimento deve stare in una repo git e in una cartella che
git non ignora: la verifica d'integrità del digest fotografa anche quella repo, così l'agente
notturno non può modificare rami e lineage fuori dai controlli.

**I comandi:**

```bash
npm run esperimento -- nuovo tavolo --seme ../miei-esperimenti/semi/tavolo --segmenti sex
npm run esperimento -- usa tavolo     # scrive ESPERIMENTO=tavolo nel .env
npm run esperimento -- elenco         # tutti: giorno virtuale, rami vivi, generazioni, fork, seme
npm run esperimento -- attivo         # i percorsi in uso, in JSON
npm run esperimento -- nessuno        # toglie ESPERIMENTO: si torna a TURSO_KERNEL_URL, RAMI_DIR, LINEAGE_DIR
```

`nuovo` valida il seme, crea la cartella, inizializza il DB e pianta il seme (opzioni: `--segmenti`
con la sintassi di `CICLO_SEGMENTI_FORK`, default tutte; `--id` per il primo ramo). Non attiva
l'esperimento. Le caratteristiche del fork si cambiano poi in `esperimento.json`.

**Passare a un esperimento, o riprenderlo:**

1. `npm run esperimento -- usa <nome>`;
2. riavvia il server (`npm start`; il build non serve);
3. la prima volta, registra le personas (ogni esperimento ha il suo DB): `registra-utenti.mjs`, vedi
   SKILL.md;
4. `/simula-giorni <giorni>`: riparte dal giorno virtuale in cui l'esperimento era rimasto.

Con `ESPERIMENTO` impostata, `TURSO_KERNEL_URL`, `RAMI_DIR`, `LINEAGE_DIR` e `CICLO_SEGMENTI_FORK`
devono essere vuote o assenti: le decide l'esperimento, e l'engine si rifiuta di mescolare i pezzi
di due prove (`usa` le elenca e non cambia nulla). Il pre-flight della skill si ferma se il server
serve un esperimento diverso da quello del `.env`. Le notti di un esperimento lavorano in
`.ciclo/<nome>/`.

Una simulazione alla volta: due esperimenti condividono il server e la porta. Gli esperimenti sono
**solo per il ciclo in locale**: il ciclo in cloud usa un solo esperimento, senza `ESPERIMENTO`, con
`rami/` e `lineage/` nella repo dell'engine.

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
   `TURSO_KERNEL_TOKEN`, `SESSION_SECRET`, `INVITE_CODE` (e `ADMIN_TOKEN` se vuoi `/admin/lineage`),
   con gli stessi valori che metterai nei segreti del repo al punto 4. `ANTHROPIC_API_KEY` e
   `SONDA_PIN` non vanno nell'hosting.
   `rami/` e gli screenshot di `lineage/` sono inclusi nel bundle serverless (`next.config.ts`):
   ogni push di nuove generazioni fa ripartire il deploy, ed è così che la versione nuova arriva
   agli utenti.
4. **Segreti del repo** (Settings, Secrets and variables, Actions): `ANTHROPIC_API_KEY`,
   `TURSO_KERNEL_URL`, `TURSO_KERNEL_TOKEN`, `SESSION_SECRET`, `INVITE_CODE`, `SONDA_PIN`.
   **Variabili:** `CLAUDE_MODEL` (default `claude-sonnet-5-5`), `CICLO_BUDGET_USD` (default 5) e
   `CICLO_SEGMENTI_FORK` (default: tutte le caratteristiche; vedi «Su cosa si forka»).
   Come generarli e quali valori devono coincidere con l'hosting: tabella in «Per chi forka».
5. **Abilita le Actions, solo dopo aver impostato i segreti.** Senza segreti il workflow non
   salta la notte: fallisce, ogni notte. In un fork GitHub tiene disattivati i workflow
   pianificati finché non li abiliti dalla scheda Actions; inoltre i cron partono solo dal
   branch predefinito, e il workflow gira solo lì (un avvio manuale da un altro branch salta entrambi i job). Dopo
   aver abilitato, lancia una volta a mano «Ciclo notturno» con `workflow_dispatch` dal branch
   predefinito per verificare che tutto funzioni. Se il repo sta in un'organizzazione che
   limita i permessi del `GITHUB_TOKEN`, il job `pubblica` (che chiede `contents: write`) non
   riesce a spingere: va consentito nelle impostazioni dell'organizzazione.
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

L'elenco completo, con cosa fa ogni variabile, come generarla e dove metterla (`.env`, segreti di
GitHub Actions, hosting), è la tabella in «Per chi forka». Il punto di partenza per il file locale
è `.env.example`.

`ADMIN_TOKEN` abilita `/admin/lineage`: la prima visita con `?token=<ADMIN_TOKEN>` imposta un
cookie httpOnly e rimuove il token dall'URL; le visite successive passano con il solo cookie.

Solo per lo sviluppo: `PLAYWRIGHT_PORT` (porta degli e2e, default 3100) e `SIM_BASE_URL`
(indirizzo dell'app per gli script della skill `simula-giorni`, default `http://localhost:3000`).
