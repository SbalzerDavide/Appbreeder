# Experiment Loop — Design

**Data:** 2026-07-09
**Stato:** in revisione
**Autore:** Davide Sbalzer + Claude

## 1. Contesto e obiettivo

Esperimento tecnico e sociale ispirato a Picbreeder ("Why Greatness Cannot Be Planned",
Stanley & Lehman) e ai loop di auto-miglioramento descritti in
[snscratchpad — frontier ecosystem](https://snscratchpad.com/posts/frontier-ecosystem/) e nel
loop di Replit ([tweet di Michele Catasta](https://x.com/pirroh/status/2074118901143679414),
[blog Replit](https://replit.com/blog/evaluating-and-improving-agent-at-scale)).

**Domanda dell'esperimento:** in che direzione evolve un'app il cui sviluppo avviene in modo
completamente automatico, guidato solo dal comportamento reale degli utenti?

A differenza del loop Replit (ottimizzazione verso un obiettivo fisso), qui **non esiste un
obiettivo**: come in Picbreeder, la direzione emerge dalla selezione. A differenza di
Picbreeder, la selezione è **inconsapevole**: gli utenti non votano, si comportano.

## 2. Decisioni prese

| Dimensione | Decisione |
|---|---|
| Apertura evolutiva | Totale: anche lo scopo dell'app emerge; il seme è quasi-nulla |
| Feedback | Solo segnali impliciti (telemetria comportamentale), nessun voto esplicito |
| Struttura | Rami multipli: l'utente sceglie il ramo a inizio sessione (lobby) |
| Ciclo di vita rami | Fork organici decisi dai dati; **cap 4 rami vivi**; morte dopo 7 giorni senza sessioni |
| Profilo utenti | Registrazione con demografici: sesso, fascia d'età, formazione, professione |
| Pubblico | Cerchia personale su invito, ~10–50 persone, UI in italiano |
| Autonomia | Full auto: nessun intervento umano nel ciclo; guardrail duri in CI |
| Cadenza | Giornaliera (ciclo notturno) |
| Stack | Next.js (App Router) su Vercel Hobby + Turso (libSQL) |
| Loop runner | GitHub Actions notturna + Claude Code headless |
| Modello agente | Configurabile (variabile repo `CLAUDE_MODEL`), default `claude-sonnet-5` — vedi §5.2 |
| Requisito chiave | **Il sistema è indipendente dall'app iniziale**: kernel app-agnostico, seme sostituibile |

## 3. Architettura: kernel e superficie evolutiva

Il sistema ha due anime separate:

- **Kernel** (immutabile): la macchina dell'esperimento. L'agente non può toccarlo.
- **Superficie evolutiva** (i rami): l'app vera e propria, riscrivibile al 100% ogni notte.

Il confine è imposto dalla CI (approccio "repo unico, confine legale"): un diff notturno che
tocca il kernel viene scartato in blocco.

### 3.1 Struttura del repo

```
app/
  (kernel)/            ← route kernel: registrazione, lobby, lineage (admin)
  b/<id>/              ← un ramo = una cartella Next.js: territorio dell'agente
middleware.ts          ← kernel: sessioni, routing e accesso rami
lib/kernel/            ← telemetria, client Turso, calcolo digest
tests/kernel/          ← smoke test fissi, non modificabili
scripts/               ← digest, lifecycle, health check, rollback (deterministici)
evolution/
  CONSTITUTION.md      ← regole dell'agente; CI verifica che sia intatto
  proposals.json       ← proposte lifecycle dell'agente (fork/nulla), validate da script
lineage/               ← per generazione: changelog agente, metriche, screenshot, URL deploy
docs/superpowers/specs/ ← questo documento
```

**Path modificabili dall'agente:** `app/b/<proprio-ramo>/`, `lineage/` (append) e
`evolution/proposals.json`. Tutto il resto è protetto: `app/(kernel)/`, `middleware.ts`,
`lib/kernel/`, `tests/kernel/`, `scripts/`, `evolution/CONSTITUTION.md`, config di progetto
(`package.json`, lockfile, `next.config.*`).

### 3.2 Contratto ramo–kernel (minimo, app-agnostico)

- Un ramo è la cartella `app/b/<id>/`: pagine, layout proprio, server actions, route handler.
- Ogni ramo ha **un proprio database Turso**: l'agente vi crea le tabelle che vuole.
  Non ha credenziali per il DB kernel.
- Il kernel non sa nulla del contenuto dei rami: monta le cartelle che trova, inietta la
  telemetria dal root layout, registra gli eventi. **Il seme è sostituibile**: si può
  rilanciare l'esperimento con un seme diverso senza toccare il kernel.
- ID dei rami: colori neutri (`rosso`, `blu`, `verde`, `giallo`) — nessuna semantica.

### 3.3 Dati (Turso)

- `kernel.db`: utenti (nickname, PIN hash, demografici, consenso, timestamp),
  sessioni, eventi di telemetria, rami (stato, genealogia), generazioni.
- `branch-<id>.db`: uno per ramo, schema libero deciso dall'agente.

## 4. Le 8 funzionalità del kernel

1. **Ingresso e identità** — accesso su invito (codice condiviso); registrazione: nickname +
   sesso + fascia d'età + formazione + professione + consenso esplicito. Rientro con
   nickname + PIN. Cookie di sessione persistente. Niente email, niente password.
2. **Telemetria automatica** — script iniettato dal root layout (kernel), a livello di
   documento: pageview, click (selettore CSS + testo dell'elemento), scroll, durata sessione
   (heartbeat), visite di ritorno, errori JS. Ogni evento porta: utente, ramo, generazione.
   Non registra il contenuto digitato; ciò che l'utente invia all'app è dato del ramo.
   Funziona qualunque cosa l'agente scriva: l'app non deve collaborare.
   > **Aggiornamento 2026-11-12:** la telemetria registra anche il **testo digitato** (valore
   > del campo a ogni battitura, max 2000 caratteri, anche se non inviato) e il testo di
   > qualunque elemento cliccato. Unica eccezione: i campi password (il PIN). L'esperimento
   > è sociale e dichiarato: il consenso in registrazione lo dice esplicitamente. Il digest
   > passa i testi all'agente come segnale di prima classe (temi, richieste, divergenze per
   > il fork).
3. **Lobby dei rami** — a inizio sessione l'utente sceglie il ramo: screenshot dell'ultima
   generazione + colore + numero generazione. Niente nomi o descrizioni; ordine randomizzato
   per utente (anti bias di posizione). Con un solo ramo vivo la lobby è saltata.
   La distribuzione delle scelte è il segnale di fitness macro.
4. **Seme evolutivo (gen 0)** — una pagina quasi vuota con 3 elementi neutri e senza scopo
   dichiarato: un bottone anonimo, un campo di testo libero, un elemento trascinabile.
   Tre "geni" iniziali che garantiscono varianza comportamentale al primo digest.
5. **Digest notturno** — script che comprime la telemetria del giorno, per ramo: uso per
   elemento, segmentazione demografica, flussi di navigazione, confronto con la generazione
   precedente, errori JS, segnali di frustrazione (rage click, abbandoni rapidi),
   statistiche lobby. È l'**unico input** che l'agente riceve.
6. **Loop di evoluzione** — vedi §5.
7. **Registro delle generazioni (lineage)** — per generazione: diff, changelog scritto
   dall'agente ("cosa ho osservato, cosa cambio, perché"), snapshot metriche, screenshot,
   URL del deployment Vercel (immutabile → **ogni generazione resta visitabile viva**,
   come l'archivio di Picbreeder). Pagina admin protetta da token, **privata** durante
   l'esperimento (anti observer effect: gli utenti non leggono il ragionamento dell'agente).
8. **Costituzione e guardrail** — vedi §6.

## 5. Il ciclo notturno (GitHub Actions)

1. **Digest** — script interroga Turso (token read-only) e produce il digest per ogni ramo vivo.
2. **Evoluzione** — per ogni ramo con traffico sufficiente (almeno 3 sessioni da 2 utenti
   distinti nel giorno; sotto soglia il ramo salta il turno e resta com'è): run di Claude Code headless con
   costituzione + digest del ramo. Limite di turni/token per run (tetto ai costi). L'agente
   modifica solo `app/b/<id>/`, scrive il changelog, e può emettere una proposta di
   lifecycle in `evolution/proposals.json`.
3. **Lifecycle (deterministico)** — script valida le proposte: fork concesso solo se c'è uno
   slot libero (cap 4); il fork copia cartella del ramo + snapshot del suo DB (l'organismo si
   duplica con la sua memoria). Ramo senza sessioni da 7 giorni → archiviato, slot liberato.
   L'agente propone, la pipeline dispone.
4. **Gate (bloccanti)** — diff solo sui path consentiti (§3.1); tutti i path protetti
   intatti; nessuna nuova dipendenza npm (lockfile invariato); build Next ok;
   smoke test kernel verdi. Fallimento → generazione scartata, si riprova la notte dopo.
5. **Deploy + health check** — push → Vercel builda; Playwright verifica: ogni ramo risponde,
   la pagina si carica, il beacon di telemetria parte. Fallimento → `vercel promote` del
   deployment precedente; generazione marcata "morta" nel registro (le estinzioni sono dati).
6. **Registro** — commit + tag `gen-N`, screenshot per ramo, changelog e metriche in `lineage/`.

### 5.1 Modello dell'agente (configurabile)

Il modello che esegue il passo 2 (Evoluzione) **non è fissato nel codice**: è letto da una
variabile d'ambiente/repo di GitHub Actions (`CLAUDE_MODEL`), passata a Claude Code headless
come flag `--model`. Modificabile in qualsiasi momento senza toccare workflow o script,
direttamente dalle variabili del repository (Settings → Secrets and variables → Actions).

- **Default:** `claude-sonnet-5` — buon compromesso capacità/costo per run notturni ripetuti.
- **Alternative supportate:** qualsiasi model ID valido per Claude Code (es. `claude-opus-4-8`
  per generazioni più ambiziose a costo maggiore, `claude-haiku-4-5-20251001` per notti
  a basso budget). Nessun vincolo di codice impedisce lo switch: è un parametro operativo,
  al pari del cap dei rami o della soglia di traffico minimo.
- Ogni changelog di generazione (§4.7) riporta il modello usato, per poter correlare a
  posteriori eventuali cambi di "stile" evolutivo con cambi di modello.

## 6. Costituzione (regole dell'agente)

Contenuto minimo di `CONSTITUTION.md`:

- Modifica solo la cartella del tuo ramo e `lineage/`.
- Non gonfiare artificialmente le metriche; niente dark pattern ingannevoli
  (la seduzione è ammessa, l'inganno no).
- Niente contenuti dannosi, illegali o che raccolgono dati personali oltre il kernel.
- Nessuna nuova dipendenza npm; vanilla o vendored.
- Budget performance: la pagina deve caricarsi < 3s su rete media.
- L'app deve restare comprensibile senza istruzioni.
- Scrivi il changelog onestamente: cosa hai osservato, cosa cambi, perché.
- Puoi proporre un fork solo motivandolo con divergenza osservata nei dati.

## 7. Privacy (GDPR-lite ma serio)

- Demografici come categorie/fasce, mai valori puntuali; nickname pseudonimo; niente email.
- Consenso esplicito alla registrazione con testo chiaro (aggiornato il 2026-11-12): tutto ciò
  che l'utente fa viene registrato, compreso il testo digitato anche se non inviato; il PIN mai.
- Dati su Turso in regione UE; nessun tracker di terze parti.
- Script di cancellazione utente su richiesta (kernel + eventi).

## 8. Gestione errori

- Ramo che crasha a runtime → il kernel lo isola con pagina di cortesia; evento registrato;
  il resto del sistema vive.
- Errori JS e server finiscono nel digest come segnale negativo: un ramo buggato perde
  utenti e tende a morire (darwinismo applicato ai bug).
- Ciclo notturno fallito (API giù, build rotta) → nessuna nuova generazione, l'app resta
  com'è; il fallimento è loggato nel registro.

## 9. Test

- **Kernel:** unit + smoke test fissi (`tests/kernel/`), bloccanti a ogni generazione:
  il sistema si avvia, registrazione e lobby funzionano, i rami rispondono, la telemetria
  scorre. Non evolvono mai.
- **Rami:** l'agente può scriversi test, ma sono facoltativi e non bloccanti.
- Il vero contratto è il gate + health check post-deploy.

## 10. Costi

- Vercel Hobby: 0€ (uso personale non commerciale).
- Turso free: 0€ (100 DB, 5GB — abbondante).
- GitHub Actions: free tier sufficiente.
- Token API (Claude Code, fino a 4 run/notte con tetto turni): ~1–5€/notte nel caso peggiore.

## 11. Fuori scope (per ora)

- Websocket / processi long-running (limite serverless; il polling resta possibile).
- Pubblico aperto, moderazione, scalabilità oltre ~50 utenti.
- Lineage pubblica (valutare a esperimento concluso, per il write-up).
- Modifica del kernel da parte del loop (mai, per definizione).

## 12. Criteri di successo

L'esperimento è esplorativo: **non esiste una direzione giusta**. È riuscito se:

1. Il loop gira per settimane senza intervento umano (le generazioni si succedono da sole).
2. Il registro delle generazioni è completo: ogni generazione ha diff, changelog, metriche,
   screenshot e deployment visitabile.
3. Alla fine è possibile scrivere il resoconto: che direzione ha preso l'app, chi l'ha
   spinta (segmenti demografici), quali rami sono nati e morti e perché.
