# Engine indipendente dai semi — semi HTML

**Data:** 2026-11-13
**Stato:** proposta, da approvare
**Autore:** Davide Sbalzer + Claude

## 1. Intento

Oggi la repo è insieme l'engine (kernel + ciclo notturno) e due esperimenti concreti (muro e
tela, scritti in React dentro Next.js). Engine e semi sono intrecciati: i semi hanno il proprio id
scritto nel codice, il fork copia cartelle che puntano al DB del padre, il prompt dell'agente e le
personas simulate citano geni di semi specifici.

L'obiettivo è che **la repo principale contenga solo l'engine**, così altri sviluppatori possano
forkarla, piantare il proprio seme e vederlo evolvere. L'engine deve analizzare l'interazione
degli utenti con un seme **qualunque**, proporre e applicare modifiche ed eventualmente forkare,
senza sapere nulla di cosa il seme sia.

Per rendere questo possibile il seme diventa una cosa semplice e uniforme: **una pagina HTML con il
suo JavaScript**, senza compilazione e senza dipendenze npm. Si suppone che nessuno la scriva a
mano: la costruisce un'AI a cui si consegna il contratto del seme (§5).

## 2. Obiettivi, non obiettivi, anti-obiettivi

**Obiettivi**
- Un seme è un `index.html` autonomo; l'engine lo serve, lo misura, lo fa evolvere, lo forka.
- Un unico contratto del seme, leggibile da un'AI, e un validatore deterministico che lo applica
  sia alla semina sia a ogni mutazione notturna.
- Il fork funziona per qualunque seme: copia la pagina e lo stato condiviso, e il figlio nasce con
  una prima mutazione rivolta al segmento di utenti che si è staccato.
- Il ciclo notturno ha un nucleo unico e due esecutori: la skill di Claude Code in locale (con utenti
  simulati) e un'esecuzione automatica su GitHub Actions via API (con utenti reali).
- Tutto automatico: nessuna approvazione umana dentro il ciclo.

**Non obiettivi (per ora)**
- Semi con passo di compilazione o framework (React, Vue, Svelte, Angular, Vite…).
- Semina da URL git esterno (strada «C»): prevista come evoluzione, non in questo lavoro.
- Utenti simulati in cloud.
- Portare i semi esistenti (muro, tela, peso, staffetta) nel nuovo formato: non interessano.
- Accesso pubblico senza invito (spec del 2026-07-24): resta separato.

**Anti-obiettivi** (fallimento anche se tutto «funziona»)
- Un agente notturno che può introdurre codice di terzi non vagliato nel browser degli utenti.
- Un seme che deve conoscere il proprio nome o il proprio colore per funzionare.
- Un fork che condivide lo stato col padre.
- Uno sviluppatore che, per piantare il suo seme, deve toccare file dell'engine.

## 3. I tre territori

La repo (e ogni suo fork) si divide in tre territori con un solo proprietario ciascuno:

| Proprietario | Path | Contenuto |
|---|---|---|
| Engine (repo principale) | `app/` (kernel), `lib/kernel/`, `engine/`, `middleware.ts`, `tests/`, `scripts/`, `.claude/skills/`, `.github/`, config | kernel, ciclo notturno, contratto, validatore, librerie ammesse |
| Sviluppatore | `semi/<nome>/` | l'originale del suo seme, mai toccato dall'engine |
| Agente | `rami/<id>/`, `lineage/<id>/` | le copie vive dei semi e la loro storia |

Modello di distribuzione (strada «A»): lo sviluppatore forka la repo principale su GitHub, mette il
suo seme in `semi/<nome>/` e lo pianta con un comando (§9). Gli aggiornamenti dell'engine arrivano
con merge dall'upstream senza conflitti, perché engine, sviluppatore e agente scrivono in path
disgiunti. La repo principale contiene un seme di esempio in `semi/esempio/` ma **nessun ramo
piantato**.

## 4. Il kernel serve i semi

### 4.1 Rotta del ramo

`/b/<id>` non è più una cartella Next.js per ramo ma una rotta del kernel che:
1. verifica sessione (middleware, come oggi) e ramo `alive` (come fa oggi `app/b/layout.tsx`);
   aggiorna `sessions.branch_id/generation` come oggi;
2. legge `rami/<id>/index.html` **dal disco a ogni richiesta** (nessuna build per ramo);
3. inietta nel documento lo script del kernel (§4.2) prima di qualunque script del seme;
4. risponde con un header **Content-Security-Policy** derivato dalle librerie ammesse (§6):
   script e stili solo inline o dagli URL esatti della lista, `connect-src 'self'`, immagini
   `'self' data: blob:`, nessun frame. La CSP è l'applicazione a runtime di ciò che il validatore
   controlla staticamente.

Conseguenza utile: in locale una mutazione è visibile appena il file è scritto, senza rebuild né
riavvio del server (il supervisore con `rebuild.flag` non serve più per i rami).

### 4.2 Script iniettato: telemetria + `ramo`

Il kernel inietta uno script vanilla che fornisce:

- **Telemetria**, con le stesse regole di oggi (registra tutto, compreso il testo digitato; escluse
  solo le password). Pageview, click, input, scroll, heartbeat, errori.
- **L'oggetto globale `ramo`**, l'unico canale del seme verso il server:
  - `ramo.elenca(collezione, opzioni?)`, `ramo.leggi(collezione, id)`,
    `ramo.crea(collezione, dati)`, `ramo.aggiorna(collezione, id, dati)` — stato condiviso tra
    tutti gli utenti del ramo, documenti JSON;
  - ogni documento restituito porta `autore` (identificativo opaco e stabile dell'utente *per quel
    ramo*, non il nickname) e `mio` (booleano), così un seme può implementare regole come «una
    spinta per persona» o «un turno a testa»;
  - `ramo.locale.get/set/remove` — stato individuale del browser, chiavi automaticamente separate
    per ramo (sostituisce l'uso diretto di `localStorage`).
- Il seme non conosce mai il proprio id: l'oggetto `ramo` lo ricava dal percorso.

Nessuna cancellazione di documenti né di collezioni nell'API: la memoria del ramo cresce soltanto
(un seme che vuole «nascondere» qualcosa lo marca nei dati).

**Semantica dell'API** (scelta di Claude; è parte del contratto, quindi stabile):
- `crea(collezione, dati, id?)`: `autore` = chi crea, immutabile. Con `id` esplicito la creazione
  fallisce se l'id esiste già: è il mattone per le regole «uno a testa» (per esempio `id` =
  identificativo dell'utente, che `ramo.io()` restituisce).
- `aggiorna(collezione, id, campi)`: **chiunque** nel ramo può aggiornare qualunque documento
  (lo stato è condiviso: celle, contatori, voti). Unisce i campi, non sostituisce il documento;
  `autore` non cambia, `modificato_da` e `modificato_a` sì. Concorrenza: l'ultima scrittura vince,
  campo per campo.
- `incrementa(collezione, id, campo, delta)`: incremento atomico lato server, per contatori e
  punteggi senza perdite sotto scritture concorrenti (crea il documento se manca).
- Un seme che vuole che solo l'autore modifichi un documento lo fa rispettare nella propria
  interfaccia; l'API non lo impone.

### 4.3 Dove vive lo stato condiviso

Nel **DB del kernel**, in una tabella di documenti per ramo (ramo, collezione, id, dati JSON,
autore, timestamp). Scelta di Claude: un solo DB funziona identico in locale (file) e in cloud
(Turso), il fork è una copia di righe, nessun DB da provisionare per ramo. Il confine
kernel/ramo resta: il ramo non ha codice server e tocca i dati solo tramite l'API, che verifica
sessione e ramo vivo. Limiti anti-abuso (dimensione documento, documenti per collezione,
frequenza di scrittura) a cura del builder.

Il codice di supporto ai DB per ramo di oggi (`lib/kernel/branch-db.ts`, variabili
`TURSO_BRANCH_*`) viene rimosso.

### 4.4 Lobby, registro, admin

La lobby oggi mostra un segnaposto «anteprima»: con questo lavoro mostra davvero lo screenshot
della generazione corrente di ogni ramo (servito dal kernel a partire da `lineage/<id>/gen-N/`),
come prevedeva il design originale. `/admin/lineage` mostra la storia come oggi. La mappa colori
della lobby resta per id. Rendere visitabili dal vivo le generazioni passate resta fuori scopo.

## 5. Il contratto del seme

Un documento, `engine/CONTRATTO-SEME.md`, scritto per essere consegnato all'AI che costruisce un
seme e allo stesso tempo incluso nel prompt dell'agente notturno. Regole:

1. **Un solo file**: `semi/<nome>/index.html`, con JavaScript e CSS inline. Dimensione massima
   (valore iniziale a cura del builder, nell'ordine di 200 KB).
2. **Blocco di dichiarazione** in testa al file, in un `<script type="application/json"
   id="seme">`, con: nome, una riga di descrizione, le **leve** (costanti che l'agente può
   muovere, con significato e valore iniziale), le **librerie** usate (URL esatti dalla lista).
   L'agente lo mantiene aggiornato.
3. **Risorse esterne**: solo gli URL esatti presenti in `engine/librerie-ammesse.json`. Nessun
   altro indirizzo assoluto in `src`, `href`, `fetch`, `import()`, `WebSocket`, CSS `url()`.
4. **Stato**: condiviso solo tramite `ramo.*`; individuale solo tramite `ramo.locale.*`. Niente
   `localStorage`/`sessionStorage`/`indexedDB`/cookie diretti.
5. **Niente tracking proprio**: la telemetria la fa il kernel.
6. **Il seme non conosce il proprio nome**: nessun riferimento al proprio id, colore o percorso.
7. **Primo contatto senza attrito** (lezione di quattro semi): ogni elemento che sembra
   cliccabile risponde al click; bersagli ampi; ritmi a evento, non a orologio; almeno un
   elemento che accumula contenuto condiviso dalla prima sessione.
8. Comprensibile senza istruzioni; pagina utilizzabile in < 3 s.

Le regole 1–6 sono verificate dal **validatore** (`npm run valida-seme <percorso>`), che esce con
codice ≠ 0 e un elenco di violazioni leggibili da un'AI. Le regole 7–8 sono linee guida (il
validatore può segnalare euristiche come avvisi, non come errori).

## 6. Librerie ammesse

`engine/librerie-ammesse.json`: per ogni voce nome, uso, URL esatto con versione fissata, hash di
integrità (SRI). **URL esatti, non domini**: jsDelivr e unpkg servono l'intero registro npm, quindi
un dominio ammesso equivarrebbe a qualunque pacchetto.

Lista iniziale: Chart.js, D3, three.js, p5.js, matter.js, Tone.js, GSAP, marked. Versioni e
hash da fissare all'implementazione, verificandoli. Fuori di proposito: librerie che scaricano
contenuti da server esterni in modo continuo (mappe).

**Caratteri** (scelta di Claude, cambia la lista approvata): Google Fonts esce dalla lista, perché
il suo CSS cambia a seconda del browser (nessun hash fissabile) e scarica i font da URL non fissi;
ammetterlo vorrebbe dire ammettere un dominio. Al suo posto l'engine ospita in `public/` una
piccola scelta di font liberi (per esempio un sans, un serif, un mono), servita da `'self'` ed
elencata nel contratto.

Uso: l'AI che costruisce il seme e l'agente notturno possono usare **qualsiasi** voce della lista,
in automatico, senza approvazioni; il validatore (e la CSP) rifiutano tutto il resto. La lista si
estende solo modificando il file nella repo principale.

## 7. Il ciclo notturno

### 7.1 Nucleo ed esecutori

Il ciclo si separa in:

- **Nucleo** (`engine/`): i prompt (digest, proposta, applicazione, mutazione del figlio), la
  costituzione, il contratto, la lista librerie, e script deterministici per: semina, fork,
  archiviazione, registrazione della generazione, gate.
- **Esecutore locale**: la skill `simula-giorni` di Claude Code, che continua a includere gli
  utenti simulati (personas per tratti) e usa il nucleo per digest/proposta/applicazione.
- **Esecutore cloud**: un workflow GitHub Actions notturno che chiama il modello via API (Claude
  Agent SDK o Claude Code headless: scelta del builder), lavora sulla telemetria di utenti reali
  dell'app pubblicata (DB kernel su Turso) e pubblica la nuova generazione con commit e push sul
  repo (deploy automatico, per esempio Vercel). Modello configurabile da variabile di repo.

I prompt non nominano mai un seme, un colore o un gene specifico.

**Un esperimento, un esecutore** (scelta di Claude): un esperimento gira o in locale (utenti
simulati, DB kernel in un file, che fa da sandbox) o in cloud (utenti reali, Turso), mai entrambi
sugli stessi `rami/` e `lineage/`, perché i due DB numererebbero le generazioni in modo
indipendente. In locale `rami/` e `lineage/` si committano solo quando lo sviluppatore lo chiede.
Il workflow cloud non fa nulla se non ci sono rami vivi (come nella repo principale); nei fork va
abilitato a mano, perché GitHub disattiva i workflow pianificati nei fork: il README lo spiega.

**Dati attuali:** oggi non esiste una produzione (nessun deploy, nessun Turso): tutti i dati sono
nel `local-kernel.db` locale, utenti simulati più l'account di Davide. Il nuovo engine parte da un
DB nuovo; nessuna migrazione dal vecchio.

### 7.2 Una notte, per ogni ramo vivo

1. **Digest** (solo lettura): telemetria della finestra (con i testi digitati), documenti del ramo
   (cosa è cresciuto, cosa è registrato ma non mostrato), blocco di dichiarazione del seme (leve e
   librerie), changelog recenti. Soglia invariata (≥ 3 sessioni da ≥ 2 utenti).
2. **Proposta**: secondo la costituzione attuale (frustrazione → gene premiato → nessuna modifica
   motivata), estesa con: i testi come segnale di prima classe; la possibilità di aggiungere una
   libreria della lista; il rispetto del contratto. Contenuto completo del nuovo `index.html`.
3. **Applicazione e gate**, in ordine, ognuno bloccante:
   - diff solo dentro `rami/<id>/` e `lineage/<id>/`;
   - validatore del contratto sul nuovo `index.html`;
   - test del kernel (`npm test`);
   - health check: la pagina si carica, nessun errore JS, la telemetria parte; screenshot.

   Gate fallito → generazione scartata con motivo, ramo invariato (come oggi).
4. **Registro**: `lineage/<id>/gen-N/` con digest, changelog, `index.html`, screenshot; riga in
   `generations`.

**Ordine di una notte** (contratto comune ai due esecutori): archiviazione dei rami inattivi (mai
l'ultimo vivo) → estrazione della finestra (che non la chiude) → digest e proposte, tra una
fotografia e una verifica d'integrità del progetto (l'agente scrive solo in `.ciclo/`; il resto
torna com'era) → per ramo applicazione e fork → chiusura della finestra in `cicli`. Una notte
interrotta prima della chiusura lascia la finestra aperta e la notte dopo la rilegge. Prima di
provare una proposta, il file vivo `rami/<id>/index.html` viene riallineato alla generazione
registrata in `lineage/<id>/gen-N/` se differisce. Le notti senza generazione lasciano comunque
memoria in `lineage/<id>/`: `scartate/` (proposte rifiutate), `notti/` (guasti d'infrastruttura),
`fork-annullati/` (nel padre).

### 7.3 Fork

1. Il digest chiede il fork indicando la divergenza osservata **e il segmento** che si stacca
   (comportamento o testi incompatibili tra gruppi demografici).
2. La pipeline lo concede se ci sono slot (cap 4 rami vivi) e un id libero. Gli id dei fork non
   riusano mai id già usati, nemmeno di rami archiviati.
3. Script deterministico di fork: copia `rami/<padre>/` in `rami/<figlio>/`, copia i documenti del
   ramo, crea la riga `branches` con `parent_id`, crea `lineage/<figlio>/`.
4. L'agente scrive per il figlio **una prima mutazione rivolta al segmento che si è staccato**,
   che passa dagli stessi gate di §7.2.
5. Gate falliti sulla mutazione del figlio → il fork viene annullato (copia e righe rimosse); il
   padre resta com'è. Scelta di Claude: un figlio identico al padre non ha senso nel modello scelto.
6. Il padre, quella notte, evolve normalmente con la propria proposta.

### 7.4 Archiviazione

Invariata: ramo senza sessioni da 7 giorni → `archived`, slot liberato; `rami/<id>/` e documenti
restano per consultazione.

## 8. Personas e simulazione locale

Già fatto il 2026-11-13: personas descritte per tratti (ritmo, propensione, reazione all'attrito,
lobby), senza geni di semi specifici. Vanno solo adattate alla nuova struttura dei path.

## 9. Semina

`npm run semina <percorso-seme> [id]`:
1. esegue il validatore;
2. sceglie l'id (colore libero se non indicato), copia `index.html` in `rami/<id>/`;
3. crea il ramo a gen 0 nel DB del kernel e `lineage/<id>/gen-0/` con changelog di genesi tratto
   dal blocco di dichiarazione e screenshot.

Rimpiazzare un seme già piantato è archiviare il ramo vecchio e piantare su un id nuovo. La strada
«C» (`semina <url-git>`) si aggiungerà accettando un URL al posto del percorso.

## 10. La repo principale dopo il lavoro

Esce dalla repo principale tutto ciò che è esperimento: `app/b/rosso`, `app/b/viola`, `vivaio/`,
`lineage/`, `lineage-archivio-*`, `tests/viola`, `tests/vivaio`, `docs/recap/`, i DB locali.
Restano le spec storiche in `docs/superpowers/specs/` come documentazione.
Entra: `engine/` (contratto, librerie, prompt, script), `semi/esempio/index.html`, il README per
sviluppatori (fork → seme → semina → simulazione o cloud).

Il lavoro si fa su un **branch git nuovo** dedicato, non su `main` né su `semina-fune-viola`.

## 11. Test

- Unit: validatore (un caso per ogni regola), API `ramo` (permessi, autore opaco, nessuna
  cancellazione, limiti), iniezione dello script, CSP generata dalla lista, script di semina e di
  fork (copia documenti, id mai riusati, annullamento), telemetria come oggi.
- E2E: semina del seme di esempio, registrazione → lobby → ramo, scrittura e lettura condivisa tra
  due utenti, telemetria con testo, CSP che blocca uno script non ammesso.
- Il seme di esempio deve passare il validatore ed è il bersaglio del contratto e2e.

## 12. Lasciato al builder

- Forma esatta della tabella documenti e dei limiti anti-abuso; paginazione di `ramo.elenca`.
- Come produrre lo script iniettato a partire dal codice di telemetria esistente (riuso del
  modulo testato).
- Agent SDK o Claude Code headless per l'esecutore cloud; struttura del workflow GitHub Actions e
  dei segreti; come il deploy riceve le nuove generazioni.
- Dimensione massima del seme e altre soglie numeriche.
- Contenuto del seme di esempio (piccolo, conforme al contratto, che usi `ramo` e accumuli
  contenuto condiviso).

## 13. Prima di cominciare

**Decisione di Davide:** il branch nuovo parte da `main`, non da `semina-fune-viola`.
`semina-fune-viola` e il suo working tree non committato restano intatti, come archivio degli
esperimenti; nessuno lo committa senza che Davide lo chieda.

`main` contiene già kernel, hardening (sessioni firmate, rate limit, privacy) e ciclo
`simula-giorni`; non contiene la genesi per ramo né il lavoro del 2026-11-12/13. Dal working tree
di `semina-fune-viola` si riportano a mano solo le modifiche dell'engine:
- telemetria che registra il testo (`lib/kernel/telemetry*.ts`, `app/TelemetryProvider.tsx`) con i
  relativi test unitari ed e2e;
- testo del consenso in `app/(kernel)/register/page.tsx`;
- in `workflow.js`: testi nel digest e nella costituzione, personas per tratti, rimozione del
  vincolo «DB non disponibile», `npm test` nel Gate 1 (commit `e793ebe`). Queste parti vanno poi
  riscritte comunque per il nucleo di §7;
- la nota del 2026-11-12 nella spec di design del 2026-07-09.

Nulla del viola, della fune, della tela, del vivaio o del lineage viene portato.
